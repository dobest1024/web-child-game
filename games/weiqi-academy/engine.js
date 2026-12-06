// 围棋小博士 (weiqi-academy) - 纯 ES 模块 9×9 围棋规则引擎、中国数子计分与 AI
export const SIZE = 9;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export const STAR_POINTS = [
  [2, 2],
  [2, 6],
  [4, 4],
  [6, 2],
  [6, 6],
];

const DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const DIAGS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function inBounds(r, c, size = SIZE) {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < size && c >= 0 && c < size;
}

export function opponent(color) {
  return color === BLACK ? WHITE : BLACK;
}

export function createEmptyBoard(size = SIZE) {
  return Array.from({ length: size }, () => Array(size).fill(EMPTY));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function boardKey(board) {
  return board.map((row) => row.join('')).join('/');
}

export function createGameState(options = {}) {
  const size = options.size ?? SIZE;
  const board = options.board ? cloneBoard(options.board) : createEmptyBoard(size);
  return {
    size,
    board,
    turn: options.turn ?? BLACK,
    captures: {
      [BLACK]: options.captures?.[BLACK] ?? 0,
      [WHITE]: options.captures?.[WHITE] ?? 0,
    },
    prevBoardKey: options.prevBoardKey ?? null,
    koPoint: options.koPoint ? { r: options.koPoint.r, c: options.koPoint.c } : null,
    consecutivePasses: options.consecutivePasses ?? 0,
    lastMove: options.lastMove ?? null,
    moveCount: options.moveCount ?? 0,
    gameOver: Boolean(options.gameOver),
    winner: options.winner ?? null,
    winReason: options.winReason ?? null,
    mode: options.mode ?? 'standard', // 'standard' | 'capture' | 'lesson'
    captureTarget: options.captureTarget ?? 3,
    komi: options.komi ?? 5.5,
  };
}

export function cloneGameState(state) {
  return {
    ...state,
    board: cloneBoard(state.board),
    captures: {
      [BLACK]: state.captures[BLACK],
      [WHITE]: state.captures[WHITE],
    },
    koPoint: state.koPoint ? { r: state.koPoint.r, c: state.koPoint.c } : null,
    lastMove: state.lastMove
      ? {
          ...state.lastMove,
          captured: state.lastMove.captured ? state.lastMove.captured.map((pt) => ({ ...pt })) : [],
        }
      : null,
  };
}

/**
 * Flood-fill the connected group at (r, c), returning exact unique stone & liberty coordinates.
 */
export function getGroup(board, r, c) {
  const size = board.length;
  if (!inBounds(r, c, size)) return null;
  const color = board[r][c];
  if (color === EMPTY) return null;

  const visited = new Uint8Array(size * size);
  const libertySeen = new Uint8Array(size * size);
  const stones = [];
  const liberties = [];
  const queue = [[r, c]];
  visited[r * size + c] = 1;

  for (let head = 0; head < queue.length; head++) {
    const [cr, cc] = queue[head];
    stones.push({ r: cr, c: cc });

    for (const [dr, dc] of DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (!inBounds(nr, nc, size)) continue;
      const idx = nr * size + nc;
      const val = board[nr][nc];
      if (val === EMPTY) {
        if (!libertySeen[idx]) {
          libertySeen[idx] = 1;
          liberties.push({ r: nr, c: nc });
        }
      } else if (val === color && !visited[idx]) {
        visited[idx] = 1;
        queue.push([nr, nc]);
      }
    }
  }

  return { color, stones, liberties };
}

/**
 * Return all stone groups on the board along with a quick cell -> group lookup matrix.
 */
export function getAllGroups(board) {
  const size = board.length;
  const seen = new Uint8Array(size * size);
  const groups = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (board[r][c] !== EMPTY && !seen[idx]) {
        const group = getGroup(board, r, c);
        groups.push(group);
        for (const s of group.stones) {
          seen[s.r * size + s.c] = 1;
        }
      }
    }
  }
  return groups;
}

/**
 * Validate and execute a Go move at (r, c).
 * Enforces capture, suicide prohibition (禁着点), and simple Ko (打劫禁手).
 */
export function playMove(state, r, c) {
  const size = state.size ?? state.board.length;
  if (state.gameOver) {
    return { ok: false, reason: 'game_over', message: '本局已经结束啦！' };
  }
  if (!inBounds(r, c, size)) {
    return { ok: false, reason: 'out_of_bounds', message: '坐标超出棋盘范围。' };
  }
  if (state.board[r][c] !== EMPTY) {
    return { ok: false, reason: 'occupied', message: '这里已经有棋子了，换一个空交叉点吧！' };
  }

  const color = state.turn;
  const opp = opponent(color);
  const nextBoard = cloneBoard(state.board);
  nextBoard[r][c] = color;

  // 1. Capture adjacent opponent groups with 0 liberties
  const captured = [];
  const capturedSet = new Set();
  for (const [dr, dc] of DIRS) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc, size) || nextBoard[nr][nc] !== opp) continue;
    const key = nr * size + nc;
    if (capturedSet.has(key)) continue;
    const grp = getGroup(nextBoard, nr, nc);
    if (grp && grp.liberties.length === 0) {
      for (const s of grp.stones) {
        const skey = s.r * size + s.c;
        if (!capturedSet.has(skey)) {
          capturedSet.add(skey);
          captured.push(s);
        }
      }
    }
  }

  for (const s of captured) {
    nextBoard[s.r][s.c] = EMPTY;
  }

  // 2. Suicide prohibition (禁着点): forbidden if own group has 0 liberties after captures
  const ownGroup = getGroup(nextBoard, r, c);
  if (!ownGroup || ownGroup.liberties.length === 0) {
    return {
      ok: false,
      reason: 'suicide',
      message: '这里是禁着点！落子后自己没有气，又不能提掉对方，不能下在这里哦。',
    };
  }

  // 3. Simple Ko rule (打劫禁手): cannot immediately recreate the previous board state
  const nextKey = boardKey(nextBoard);
  if (state.prevBoardKey !== null && nextKey === state.prevBoardKey) {
    return {
      ok: false,
      reason: 'ko',
      message: '打劫禁手！不能立刻提回造成重复局面，请先下在别处找劫材哦。',
    };
  }
  if (state.koPoint && state.koPoint.r === r && state.koPoint.c === c && state.prevBoardKey === null) {
    return {
      ok: false,
      reason: 'ko',
      message: '打劫禁手！不能立刻提回造成重复局面，请先下在别处找劫材哦。',
    };
  }

  // Determine if this move creates a simple Ko point for the next turn
  let koPoint = null;
  if (captured.length === 1 && ownGroup.stones.length === 1 && ownGroup.liberties.length === 1) {
    const cap = captured[0];
    if (ownGroup.liberties[0].r === cap.r && ownGroup.liberties[0].c === cap.c) {
      koPoint = { r: cap.r, c: cap.c };
    }
  }

  // Detect opponent groups newly placed in atari (1 liberty) for UI/audio feedback
  const atariGroups = [];
  const atariSeen = new Set();
  for (const [dr, dc] of DIRS) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc, size) || nextBoard[nr][nc] !== opp) continue;
    const grp = getGroup(nextBoard, nr, nc);
    if (grp && grp.liberties.length === 1) {
      const id = grp.stones.map((s) => s.r * size + s.c).sort((a, b) => a - b)[0];
      if (!atariSeen.has(id)) {
        atariSeen.add(id);
        atariGroups.push(grp);
      }
    }
  }

  const nextCaptures = {
    [BLACK]: state.captures[BLACK] + (color === BLACK ? captured.length : 0),
    [WHITE]: state.captures[WHITE] + (color === WHITE ? captured.length : 0),
  };

  let gameOver = false;
  let winner = null;
  let winReason = null;
  if (state.mode === 'capture' && nextCaptures[color] >= (state.captureTarget ?? 3)) {
    gameOver = true;
    winner = color;
    winReason = 'capture';
  }

  const nextState = {
    ...state,
    board: nextBoard,
    turn: opp,
    captures: nextCaptures,
    prevBoardKey: boardKey(state.board),
    koPoint,
    consecutivePasses: 0,
    lastMove: { r, c, color, pass: false, captured },
    moveCount: state.moveCount + 1,
    gameOver,
    winner,
    winReason,
  };

  return {
    ok: true,
    state: nextState,
    captured,
    ownLiberties: ownGroup.liberties.length,
    atariGroups,
  };
}

/**
 * Pass the current turn. Two consecutive passes end the game and score it.
 */
export function passTurn(state) {
  if (state.gameOver) {
    return { ok: false, reason: 'game_over', message: '本局已经结束啦！' };
  }
  const color = state.turn;
  const opp = opponent(color);
  const consecutivePasses = state.consecutivePasses + 1;
  let gameOver = false;
  let winner = null;
  let winReason = null;
  let score = null;

  if (consecutivePasses >= 2) {
    gameOver = true;
    if (state.mode === 'capture') {
      const bCap = state.captures[BLACK];
      const wCap = state.captures[WHITE];
      winner = bCap > wCap ? BLACK : wCap > bCap ? WHITE : 0;
      winReason = 'pass_capture';
    } else {
      score = scoreBoard(state.board, state.komi ?? 5.5);
      winner = score.winner;
      winReason = 'score';
    }
  }

  const nextState = {
    ...state,
    board: cloneBoard(state.board),
    turn: opp,
    captures: { ...state.captures },
    prevBoardKey: null,
    koPoint: null,
    consecutivePasses,
    lastMove: { r: -1, c: -1, color, pass: true, captured: [] },
    moveCount: state.moveCount + 1,
    gameOver,
    winner,
    winReason,
  };

  return { ok: true, state: nextState, score };
}

export function isLegalMove(state, r, c) {
  return playMove(state, r, c).ok;
}

export function getLegalMoves(state) {
  if (state.gameOver) return [];
  const size = state.size ?? state.board.length;
  const moves = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (state.board[r][c] === EMPTY && playMove(state, r, c).ok) {
        moves.push({ r, c });
      }
    }
  }
  return moves;
}

/**
 * Chinese Area Scoring (中国规则数子法):
 * Stones on board + strictly enclosed empty regions + komi for White.
 */
export function scoreBoard(board, komi = 5.5) {
  const size = board.length;
  let blackStones = 0;
  let whiteStones = 0;
  let blackTerritory = 0;
  let whiteTerritory = 0;
  const territoryMap = createEmptyBoard(size);
  const visited = new Uint8Array(size * size);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = board[r][c];
      if (v === BLACK) blackStones++;
      else if (v === WHITE) whiteStones++;
    }
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const idx = r * size + c;
      if (board[r][c] !== EMPTY || visited[idx]) continue;

      const region = [];
      let touchesBlack = false;
      let touchesWhite = false;
      const queue = [[r, c]];
      visited[idx] = 1;

      for (let head = 0; head < queue.length; head++) {
        const [cr, cc] = queue[head];
        region.push({ r: cr, c: cc });

        for (const [dr, dc] of DIRS) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (!inBounds(nr, nc, size)) continue;
          const nval = board[nr][nc];
          if (nval === BLACK) {
            touchesBlack = true;
          } else if (nval === WHITE) {
            touchesWhite = true;
          } else {
            const nidx = nr * size + nc;
            if (!visited[nidx]) {
              visited[nidx] = 1;
              queue.push([nr, nc]);
            }
          }
        }
      }

      if (touchesBlack && !touchesWhite) {
        blackTerritory += region.length;
        for (const pt of region) {
          territoryMap[pt.r][pt.c] = BLACK;
        }
      } else if (touchesWhite && !touchesBlack) {
        whiteTerritory += region.length;
        for (const pt of region) {
          territoryMap[pt.r][pt.c] = WHITE;
        }
      }
    }
  }

  const blackTotal = blackStones + blackTerritory;
  const whiteTotal = whiteStones + whiteTerritory + komi;
  const winner = blackTotal > whiteTotal ? BLACK : whiteTotal > blackTotal ? WHITE : 0;

  return {
    blackStones,
    whiteStones,
    blackTerritory,
    whiteTerritory,
    komi,
    blackTotal,
    whiteTotal,
    territoryMap,
    winner,
  };
}

/**
 * True-eye heuristic: checks if empty point (r, c) is a real eye of `color`
 * that AI should avoid filling unnecessarily.
 */
export function isTrueEye(board, r, c, color) {
  const size = board.length;
  if (!inBounds(r, c, size) || board[r][c] !== EMPTY) return false;
  const opp = opponent(color);

  // All orthogonal neighbors must belong to `color`
  for (const [dr, dc] of DIRS) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc, size) && board[nr][nc] !== color) {
      return false;
    }
  }

  // Diagonal check: on edge/corner, 0 opponent diagonals allowed; interior, at most 1
  let inBoundsDiags = 0;
  let oppDiags = 0;
  for (const [dr, dc] of DIAGS) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc, size)) {
      inBoundsDiags++;
      if (board[nr][nc] === opp) oppDiags++;
    }
  }

  if (inBoundsDiags < 4) {
    return oppDiags === 0;
  }
  return oppDiags <= 1;
}

function normalizeDifficulty(difficulty) {
  if (difficulty === 2 || difficulty === '2' || difficulty === 'hard' || difficulty === 'medium') return 2;
  return 1;
}

function isStarPoint(r, c) {
  return STAR_POINTS.some(([sr, sc]) => sr === r && sc === c);
}

/**
 * Evaluate and choose an AI move for Battle modes ('capture' or 'standard').
 * Returns `{ r, c }` for a move or `null` when AI decides to Pass.
 */
export function chooseAiMove(state, difficulty = 1, mode = state.mode) {
  if (state.gameOver) return null;
  const diff = normalizeDifficulty(difficulty);
  const gameMode = mode || state.mode || 'standard';
  const size = state.size ?? state.board.length;
  const color = state.turn;
  const opp = opponent(color);
  const board = state.board;

  const groupsBefore = getAllGroups(board);
  const ownAtariLibMap = new Map(); // libertyKey -> max saved stones
  const oppAtariGroupsBefore = new Set();
  const oppTwoLibMap = new Map(); // libertyKey -> total threatened opp stones
  const ownTwoLibMap = new Map(); // libertyKey -> total own stones with 2 libs

  for (const g of groupsBefore) {
    const gid = g.stones[0].r * size + g.stones[0].c;
    if (g.color === color) {
      if (g.liberties.length === 1) {
        const lib = g.liberties[0];
        const k = lib.r * size + lib.c;
        ownAtariLibMap.set(k, (ownAtariLibMap.get(k) || 0) + g.stones.length);
      } else if (g.liberties.length === 2) {
        for (const lib of g.liberties) {
          const k = lib.r * size + lib.c;
          ownTwoLibMap.set(k, (ownTwoLibMap.get(k) || 0) + g.stones.length);
        }
      }
    } else {
      if (g.liberties.length === 1) {
        oppAtariGroupsBefore.add(gid);
      } else if (g.liberties.length === 2) {
        for (const lib of g.liberties) {
          const k = lib.r * size + lib.c;
          oppTwoLibMap.set(k, (oppTwoLibMap.get(k) || 0) + g.stones.length);
        }
      }
    }
  }

  const candidates = [];
  const captureTarget = state.captureTarget ?? 3;
  const curCaptures = state.captures[color] ?? 0;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c] !== EMPTY) continue;
      const res = playMove(state, r, c);
      if (!res.ok) continue;

      const nextBoard = res.state.board;
      const capturedCount = res.captured.length;
      const ownGrpAfter = getGroup(nextBoard, r, c);
      const myLibs = ownGrpAfter.liberties.length;
      const mySize = ownGrpAfter.stones.length;
      const cellKey = r * size + c;

      let score = 0;
      const fillingOwnEye = capturedCount === 0 && isTrueEye(board, r, c, color);
      const isSelfAtari = myLibs === 1 && capturedCount === 0;

      // 1. Immediate win in Capture Go
      if (gameMode === 'capture' && curCaptures + capturedCount >= captureTarget) {
        score += 100000 + capturedCount * 1000;
      } else if (capturedCount > 0) {
        // Capturing opponent stones
        score += (gameMode === 'capture' ? 520 : 340) + capturedCount * (gameMode === 'capture' ? 280 : 180);
      }

      // 2. Saving own group in atari
      const savedStones = ownAtariLibMap.get(cellKey) || 0;
      if (savedStones > 0) {
        if (myLibs >= 2) {
          const baseSave = gameMode === 'capture' ? 380 : 260;
          score += diff === 2 ? baseSave + savedStones * 110 : baseSave * 0.45 + savedStones * 45;
        } else if (capturedCount === 0) {
          // Extending an atari group that STILL has 1 liberty is usually throwing away more stones
          score -= 140 + savedStones * 40;
        }
      }

      // 3. Putting opponent groups into atari (including double atari!)
      const newAtariCount = res.atariGroups.length;
      let newAtariStones = 0;
      for (const ag of res.atariGroups) {
        newAtariStones += ag.stones.length;
      }
      if (newAtariCount > 0 && !isSelfAtari) {
        const atariMult = gameMode === 'capture' ? 155 : 95;
        score += (diff === 2 ? atariMult : atariMult * 0.6) * newAtariStones;
        if (newAtariCount >= 2) {
          score += diff === 2 ? 190 : 80; // Double atari bonus!
        }
      }

      // 4. Threatening 2-liberty opponent groups & strengthening 2-liberty own groups (Diff 2)
      if (diff === 2 && !isSelfAtari) {
        const oppThreat = oppTwoLibMap.get(cellKey) || 0;
        if (oppThreat > 0) {
          score += (gameMode === 'capture' ? 42 : 24) * Math.min(oppThreat, 4);
        }
        const ownSupport = ownTwoLibMap.get(cellKey) || 0;
        if (ownSupport > 0 && myLibs >= 3) {
          score += (gameMode === 'capture' ? 48 : 30) * Math.min(ownSupport, 4);
        }
      }

      // 5. Avoid self-atari (check if it's a deliberate snapback before penalizing)
      if (isSelfAtari) {
        let isSnapback = false;
        if (diff === 2 && res.atariGroups.length > 0) {
          // Check if opponent capturing our stone leaves opponent in atari with >= 2 stones
          const oppCapLib = ownGrpAfter.liberties[0];
          const oppReply = playMove(res.state, oppCapLib.r, oppCapLib.c);
          if (oppReply.ok && oppReply.captured.length === 1) {
            const oppAfter = getGroup(oppReply.state.board, oppCapLib.r, oppCapLib.c);
            if (oppAfter && oppAfter.liberties.length === 1 && oppAfter.stones.length >= 2) {
              isSnapback = true;
            }
          }
        }
        if (isSnapback) {
          score += 360;
        } else {
          score -= 320 + mySize * 70;
        }
      }

      // 6. Never fill own true eyes
      if (fillingOwnEye) {
        score -= 700;
      }

      // 7. Positional & influence heuristics
      let adjOwn = 0;
      let adjOpp = 0;
      let nearAny = 0;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc, size)) continue;
        if (board[nr][nc] === color) adjOwn++;
        else if (board[nr][nc] === opp) adjOpp++;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc, size) && board[nr][nc] !== EMPTY) {
            nearAny++;
          }
        }
      }

      const distEdge = Math.min(r, c, size - 1 - r, size - 1 - c);

      if (gameMode === 'standard') {
        if (state.moveCount < 18) {
          if (isStarPoint(r, c)) score += diff === 2 ? 42 : 24;
          else if (distEdge === 2 || distEdge === 3) score += diff === 2 ? 26 : 14;
          else if (distEdge === 1) score += 6;
          else if (distEdge === 0 && adjOpp === 0 && capturedCount === 0) score -= 28;
        } else {
          if (distEdge >= 1 && distEdge <= 3) score += 10;
          else if (distEdge === 0 && adjOpp === 0 && adjOwn === 0) score -= 24;
        }
      } else {
        // Capture mode favors active center fighting
        const centerDist = Math.abs(r - 4) + Math.abs(c - 4);
        score += Math.max(0, 16 - centerDist * 2.2);
        if (adjOpp > 0 && !isSelfAtari) score += 22 * adjOpp;
      }

      if (nearAny > 0 && !fillingOwnEye && !isSelfAtari) {
        score += Math.min(20, nearAny * 5);
      }

      // Healthy liberty preference
      if (!fillingOwnEye && !isSelfAtari) {
        score += Math.min(4, myLibs) * (diff === 2 ? 9 : 5);
      }

      // Avoid clumping tightly into a solid useless block (empty triangle / solid 2x2)
      if (adjOwn >= 3 && adjOpp === 0 && capturedCount === 0 && savedStones === 0) {
        score -= 45;
      }

      // Don't throw stones into opponent's completely sealed eyes
      if (capturedCount === 0 && isTrueEye(board, r, c, opp)) {
        score -= 420;
      }

      candidates.push({ r, c, score, capturedCount, savedStones, isSelfAtari, fillingOwnEye });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // Decide when to PASS cleanly in standard Go
  if (gameMode === 'standard') {
    if (best.score < -120) {
      return null;
    }
    if (state.consecutivePasses >= 1 && best.capturedCount === 0 && best.savedStones === 0 && best.score < 32) {
      return null;
    }
  } else {
    // In capture mode, only pass if every remaining move fills own eye and captures nothing
    if (best.fillingOwnEye && best.capturedCount === 0) {
      return null;
    }
  }

  // Difficulty 1: always take immediate captures, otherwise pick lightly from top reasonable moves
  if (diff === 1) {
    if (best.capturedCount > 0 || best.score >= 300) {
      const topCaptures = candidates.filter((m) => m.score >= best.score - 20);
      const chosen = topCaptures[Math.floor(Math.random() * topCaptures.length)];
      return { r: chosen.r, c: chosen.c };
    }
    const pool = candidates.filter((m) => !m.isSelfAtari && !m.fillingOwnEye && m.score >= best.score - 28).slice(0, 4);
    if (pool.length > 0) {
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      return { r: chosen.r, c: chosen.c };
    }
    return { r: best.r, c: best.c };
  }

  // Difficulty 2: pick among ties at the very top
  const top = candidates.filter((m) => m.score >= best.score - 6).slice(0, 3);
  const chosen = top[Math.floor(Math.random() * top.length)];
  return { r: chosen.r, c: chosen.c };
}

/**
 * Sanitize persisted progress from localStorage.
 * Supports both structured `{ lessons, captureWins, standardWins }` and flat lesson maps `{ 1: 3 }`.
 */
export function sanitizeProgress(raw, totalLessons = 8) {
  const clean = {
    lessons: {},
    captureWins: 0,
    standardWins: 0,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }

  const lessonSource =
    raw.lessons && typeof raw.lessons === 'object' && !Array.isArray(raw.lessons) ? raw.lessons : raw;

  for (const [k, v] of Object.entries(lessonSource)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id < 1 || id > totalLessons) continue;
    const stars = Number(v);
    if (!Number.isFinite(stars) || stars < 1) continue;
    clean.lessons[id] = Math.min(3, Math.floor(stars));
  }

  const capWins = Number(raw.captureWins);
  if (Number.isFinite(capWins) && capWins > 0) {
    clean.captureWins = Math.floor(capWins);
  }
  const stdWins = Number(raw.standardWins);
  if (Number.isFinite(stdWins) && stdWins > 0) {
    clean.standardWins = Math.floor(stdWins);
  }

  return clean;
}
