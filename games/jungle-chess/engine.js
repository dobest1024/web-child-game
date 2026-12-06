// 森林斗兽棋 (Jungle Chess / Dou Shou Qi) - 纯规则引擎与 AI 模块（零 DOM 依赖）

export const COLS = 7;
export const ROWS = 9;

export const RED = 'red';
export const BLUE = 'blue';

export const TERRAIN = Object.freeze({
  LAND: 'land',
  RIVER: 'river',
  TRAP: 'trap',
  DEN: 'den',
});

export const DENS = Object.freeze({
  [BLUE]: Object.freeze({ r: 0, c: 3 }),
  [RED]: Object.freeze({ r: 8, c: 3 }),
});

export const TRAPS = Object.freeze({
  [BLUE]: Object.freeze([
    Object.freeze({ r: 0, c: 2 }),
    Object.freeze({ r: 0, c: 4 }),
    Object.freeze({ r: 1, c: 3 }),
  ]),
  [RED]: Object.freeze([
    Object.freeze({ r: 8, c: 2 }),
    Object.freeze({ r: 8, c: 4 }),
    Object.freeze({ r: 7, c: 3 }),
  ]),
});

export const ANIMALS = Object.freeze({
  8: Object.freeze({
    rank: 8,
    id: 'elephant',
    name: '大象',
    short: '象',
    canSwim: false,
    canJump: false,
    baseValue: 1000,
    ruleNote: '丛林最强力士，能吃除小鼠外的所有动物，但怕小老鼠！',
  }),
  7: Object.freeze({
    rank: 7,
    id: 'lion',
    name: '狮子',
    short: '狮',
    canSwim: false,
    canJump: true,
    baseValue: 860,
    ruleNote: '百兽之王，能一步跳过小河（河中无小鼠挡路时）！',
  }),
  6: Object.freeze({
    rank: 6,
    id: 'tiger',
    name: '老虎',
    short: '虎',
    canSwim: false,
    canJump: true,
    baseValue: 680,
    ruleNote: '山林猛将，同样能飞跃小河突袭对岸！',
  }),
  5: Object.freeze({
    rank: 5,
    id: 'leopard',
    name: '猎豹',
    short: '豹',
    canSwim: false,
    canJump: false,
    baseValue: 430,
    ruleNote: '敏捷强攻手，压制狼、狗、猫、鼠！',
  }),
  4: Object.freeze({
    rank: 4,
    id: 'wolf',
    name: '灰狼',
    short: '狼',
    canSwim: false,
    canJump: false,
    baseValue: 320,
    ruleNote: '中坚战力，守卫桥头和兽穴的好帮手！',
  }),
  3: Object.freeze({
    rank: 3,
    id: 'dog',
    name: '小狗',
    short: '狗',
    canSwim: false,
    canJump: false,
    baseValue: 240,
    ruleNote: '忠诚卫士，能吃猫和鼠，也能守陷阱反杀强敌！',
  }),
  2: Object.freeze({
    rank: 2,
    id: 'cat',
    name: '小猫',
    short: '猫',
    canSwim: false,
    canJump: false,
    baseValue: 170,
    ruleNote: '灵巧捕鼠小能手，专克对方小老鼠！',
  }),
  1: Object.freeze({
    rank: 1,
    id: 'rat',
    name: '小鼠',
    short: '鼠',
    canSwim: true,
    canJump: false,
    baseValue: 260,
    ruleNote: '全能奇兵：唯一会游泳、能逆袭大象、还能游进河道拦狮虎！',
  }),
});

export const ANIMAL_LIST = Object.freeze([8, 7, 6, 5, 4, 3, 2, 1].map((rank) => ANIMALS[rank]));

export const DIRECTIONS = Object.freeze([
  Object.freeze([-1, 0]),
  Object.freeze([1, 0]),
  Object.freeze([0, -1]),
  Object.freeze([0, 1]),
]);

// 标准 7×9 斗兽棋初始开局布阵（蓝方在上方 0..2 行，红方在下方 6..8 行，180° 中心对称）
export const INITIAL_SETUP = Object.freeze([
  // 蓝队（上方）
  Object.freeze({ r: 0, c: 0, side: BLUE, rank: 7 }), // 狮
  Object.freeze({ r: 0, c: 6, side: BLUE, rank: 6 }), // 虎
  Object.freeze({ r: 1, c: 1, side: BLUE, rank: 3 }), // 狗
  Object.freeze({ r: 1, c: 5, side: BLUE, rank: 2 }), // 猫
  Object.freeze({ r: 2, c: 0, side: BLUE, rank: 1 }), // 鼠
  Object.freeze({ r: 2, c: 2, side: BLUE, rank: 5 }), // 豹
  Object.freeze({ r: 2, c: 4, side: BLUE, rank: 4 }), // 狼
  Object.freeze({ r: 2, c: 6, side: BLUE, rank: 8 }), // 象
  // 红队（下方）
  Object.freeze({ r: 8, c: 6, side: RED, rank: 7 }),  // 狮
  Object.freeze({ r: 8, c: 0, side: RED, rank: 6 }),  // 虎
  Object.freeze({ r: 7, c: 5, side: RED, rank: 3 }),  // 狗
  Object.freeze({ r: 7, c: 1, side: RED, rank: 2 }),  // 猫
  Object.freeze({ r: 6, c: 6, side: RED, rank: 1 }),  // 鼠
  Object.freeze({ r: 6, c: 4, side: RED, rank: 5 }),  // 豹
  Object.freeze({ r: 6, c: 2, side: RED, rank: 4 }),  // 狼
  Object.freeze({ r: 6, c: 0, side: RED, rank: 8 }),  // 象
]);

export function opponent(side) {
  return side === RED ? BLUE : RED;
}

export function inBounds(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

export function isRiver(r, c) {
  return r >= 3 && r <= 5 && ((c >= 1 && c <= 2) || (c >= 4 && c <= 5));
}

export function getDenOwner(r, c) {
  if (r === DENS[BLUE].r && c === DENS[BLUE].c) return BLUE;
  if (r === DENS[RED].r && c === DENS[RED].c) return RED;
  return null;
}

export function getTrapOwner(r, c) {
  for (const pos of TRAPS[BLUE]) {
    if (pos.r === r && pos.c === c) return BLUE;
  }
  for (const pos of TRAPS[RED]) {
    if (pos.r === r && pos.c === c) return RED;
  }
  return null;
}

export function getTerrain(r, c) {
  const denOwner = getDenOwner(r, c);
  if (denOwner) return { type: TERRAIN.DEN, owner: denOwner };
  const trapOwner = getTrapOwner(r, c);
  if (trapOwner) return { type: TERRAIN.TRAP, owner: trapOwner };
  if (isRiver(r, c)) return { type: TERRAIN.RIVER, owner: null };
  return { type: TERRAIN.LAND, owner: null };
}

export function getAnimal(rank) {
  return ANIMALS[rank] || null;
}

export function createEmptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { side: cell.side, rank: cell.rank } : null)));
}

export function createCustomState(pieces, turn = RED) {
  const board = createEmptyBoard();
  for (const item of pieces || []) {
    if (inBounds(item.r, item.c) && ANIMALS[item.rank] && (item.side === RED || item.side === BLUE)) {
      board[item.r][item.c] = { side: item.side, rank: item.rank };
    }
  }
  return {
    board,
    turn: turn === BLUE ? BLUE : RED,
    moveCount: 0,
    lastMove: null,
    lastMoveBySide: { [RED]: null, [BLUE]: null },
    captured: { [RED]: [], [BLUE]: [] },
  };
}

export function createInitialState() {
  return createCustomState(INITIAL_SETUP, RED);
}

/**
 * 计算防守方在目标格的有效等级：若敌方棋子站在攻方的陷阱里，有效等级降为 0。
 */
export function getEffectiveDefenderRank(defender, toR, toC, attackerSide) {
  if (!defender) return 0;
  if (getTrapOwner(toR, toC) === attackerSide && defender.side !== attackerSide) {
    return 0;
  }
  return defender.rank;
}

/**
 * 判定攻方棋子从 (fromR, fromC) 是否能吃掉位于 (toR, toC) 的防守方棋子
 */
export function canCapture(attacker, defender, fromR, fromC, toR, toC) {
  if (!attacker || !defender) return false;
  if (attacker.side === defender.side) return false;

  // 经典水陆规则：河里的小鼠不能直接吃岸上任何动物（包括大象和岸上小鼠），岸上小鼠也不能吃河里小鼠；河中鼠互吃允许
  const fromWater = isRiver(fromR, fromC);
  const toWater = isRiver(toR, toC);
  if (fromWater !== toWater) return false;

  // 陷阱规则：敌方棋子站在我方陷阱内，有效等级为 0，我方任何动物都能吃掉它
  if (getTrapOwner(toR, toC) === attacker.side) return true;

  // 经典特例：鼠吃象，象不能吃鼠
  if (attacker.rank === 1 && defender.rank === 8) return true;
  if (attacker.rank === 8 && defender.rank === 1) return false;

  return attacker.rank >= defender.rank;
}

/**
 * 获取单个位置 (r, c) 上棋子的全部合法走法
 */
export function getPieceLegalMoves(state, r, c) {
  if (!inBounds(r, c)) return [];
  const piece = state.board[r][c];
  if (!piece) return [];

  const moves = [];
  const animal = ANIMALS[piece.rank];
  const fromWater = isRiver(r, c);
  const oppSide = opponent(piece.side);

  for (const [dr, dc] of DIRECTIONS) {
    let nr = r + dr;
    let nc = c + dc;
    if (!inBounds(nr, nc)) continue;

    let isJump = false;
    let jumpedTiles = [];

    if (isRiver(nr, nc)) {
      if (animal.canSwim) {
        // 小鼠可直接进河游泳
      } else if (animal.canJump) {
        // 狮虎跳河：检查整条河道上是否有任何小鼠挡路
        let blocked = false;
        while (inBounds(nr, nc) && isRiver(nr, nc)) {
          if (state.board[nr][nc] !== null) {
            blocked = true;
            break;
          }
          jumpedTiles.push({ r: nr, c: nc });
          nr += dr;
          nc += dc;
        }
        if (blocked || !inBounds(nr, nc) || jumpedTiles.length === 0) continue;
        isJump = true;
      } else {
        // 其余动物不能入河也不能跳河
        continue;
      }
    }

    // 不能进入己方兽穴
    if (getDenOwner(nr, nc) === piece.side) continue;

    const target = state.board[nr][nc];
    if (target) {
      if (!canCapture(piece, target, r, c, nr, nc)) continue;
    }

    const toWater = isRiver(nr, nc);
    const trapCapture = Boolean(target && getTrapOwner(nr, nc) === piece.side);
    const ratKillsElephant = Boolean(target && piece.rank === 1 && target.rank === 8 && !trapCapture);
    const winsDen = getDenOwner(nr, nc) === oppSide;

    moves.push({
      from: { r, c },
      to: { r: nr, c: nc },
      piece: { side: piece.side, rank: piece.rank },
      captured: target ? { side: target.side, rank: target.rank } : null,
      isJump,
      jumpedTiles,
      intoWater: !fromWater && toWater,
      outOfWater: fromWater && !toWater,
      trapCapture,
      ratKillsElephant,
      winsDen,
    });
  }

  return moves;
}

/**
 * 获取指定阵营（默认当前回合方）的全部合法走法
 */
export function getLegalMoves(state, side = state.turn) {
  const moves = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = state.board[r][c];
      if (piece && piece.side === side) {
        const pieceMoves = getPieceLegalMoves(state, r, c);
        for (const m of pieceMoves) moves.push(m);
      }
    }
  }
  return moves;
}

/**
 * 纯函数不可变落子：验证合法性并返回新局面（不合法返回 null）
 */
export function applyMove(state, move) {
  if (!state || !move || !move.from || !move.to) return null;
  const { r: fr, c: fc } = move.from;
  const { r: tr, c: tc } = move.to;
  if (!inBounds(fr, fc) || !inBounds(tr, tc)) return null;

  const piece = state.board[fr][fc];
  if (!piece || piece.side !== state.turn) return null;

  const legal = getPieceLegalMoves(state, fr, fc);
  const matched = legal.find((m) => m.to.r === tr && m.to.c === tc);
  if (!matched) return null;

  const nextBoard = cloneBoard(state.board);
  nextBoard[fr][fc] = null;
  nextBoard[tr][tc] = { side: piece.side, rank: piece.rank };

  const nextCaptured = {
    [RED]: [...(state.captured?.[RED] || [])],
    [BLUE]: [...(state.captured?.[BLUE] || [])],
  };
  if (matched.captured) {
    nextCaptured[piece.side].push(matched.captured.rank);
  }

  const prevBySide = state.lastMoveBySide || { [RED]: null, [BLUE]: null };
  return {
    board: nextBoard,
    turn: opponent(state.turn),
    moveCount: (state.moveCount || 0) + 1,
    lastMove: matched,
    lastMoveBySide: {
      [RED]: piece.side === RED ? matched : prevBySide[RED],
      [BLUE]: piece.side === BLUE ? matched : prevBySide[BLUE],
    },
    captured: nextCaptured,
  };
}

export function countPieces(board) {
  let red = 0;
  let blue = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (cell) {
        if (cell.side === RED) red++;
        else if (cell.side === BLUE) blue++;
      }
    }
  }
  return { [RED]: red, [BLUE]: blue, total: red + blue };
}

/**
 * 判定胜负状态：攻占对方兽穴 / 消灭对方全部动物 / 对方无合法棋步
 */
export function getGameStatus(state) {
  const blueDenPiece = state.board[DENS[BLUE].r][DENS[BLUE].c];
  if (blueDenPiece && blueDenPiece.side === RED) {
    return { over: true, winner: RED, reason: 'den' };
  }
  const redDenPiece = state.board[DENS[RED].r][DENS[RED].c];
  if (redDenPiece && redDenPiece.side === BLUE) {
    return { over: true, winner: BLUE, reason: 'den' };
  }

  const counts = countPieces(state.board);
  if (counts[BLUE] === 0 && counts[RED] > 0) {
    return { over: true, winner: RED, reason: 'eliminated' };
  }
  if (counts[RED] === 0 && counts[BLUE] > 0) {
    return { over: true, winner: BLUE, reason: 'eliminated' };
  }
  if (counts[RED] === 0 && counts[BLUE] === 0) {
    return { over: true, winner: null, reason: 'empty' };
  }

  const currentMoves = getLegalMoves(state, state.turn);
  if (currentMoves.length === 0) {
    return { over: true, winner: opponent(state.turn), reason: 'no_moves' };
  }

  return { over: false, winner: null, reason: null };
}

// ---------- AI 评估与搜索（3 档难度：1 萌新 / 2 进阶 / 3 高手 < 150ms） ----------

function manhattan(r1, c1, r2, c2) {
  return Math.abs(r1 - r2) + Math.abs(c1 - c2);
}

function isAdjacentToRiver(r, c) {
  for (const [dr, dc] of DIRECTIONS) {
    if (inBounds(r + dr, c + dc) && isRiver(r + dr, c + dc)) return true;
  }
  return false;
}

function getPieceValue(rank, enemyHasElephant) {
  if (rank === 1) return enemyHasElephant ? 360 : 155;
  return ANIMALS[rank].baseValue;
}

export function evaluateState(state, aiSide, ply = 0) {
  // 快速终局检查（避免在叶节点重复调用完整 getLegalMoves）
  const oppSide = opponent(aiSide);
  const oppDen = DENS[oppSide];
  const myDen = DENS[aiSide];

  const pieceInOppDen = state.board[oppDen.r][oppDen.c];
  if (pieceInOppDen && pieceInOppDen.side === aiSide) return 100000 - ply * 120;
  const pieceInMyDen = state.board[myDen.r][myDen.c];
  if (pieceInMyDen && pieceInMyDen.side === oppSide) return -100000 + ply * 120;

  let myCount = 0;
  let oppCount = 0;
  let myHasElephant = false;
  let oppHasElephant = false;
  let oppElephantPos = null;
  let myElephantPos = null;

  const myPieces = [];
  const oppPieces = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = state.board[r][c];
      if (!p) continue;
      if (p.side === aiSide) {
        myCount++;
        if (p.rank === 8) {
          myHasElephant = true;
          myElephantPos = { r, c };
        }
        myPieces.push({ r, c, rank: p.rank });
      } else {
        oppCount++;
        if (p.rank === 8) {
          oppHasElephant = true;
          oppElephantPos = { r, c };
        }
        oppPieces.push({ r, c, rank: p.rank });
      }
    }
  }

  if (oppCount === 0) return 95000 - ply * 120;
  if (myCount === 0) return -95000 + ply * 120;

  let score = 0;
  let myMinDistToOppDen = 20;
  let oppMinDistToMyDen = 20;
  let myDefendersNearDen = 0;
  let oppDefendersNearDen = 0;

  for (const p of myPieces) {
    const val = getPieceValue(p.rank, oppHasElephant);
    score += val;

    const dOppDen = manhattan(p.r, p.c, oppDen.r, oppDen.c);
    if (dOppDen < myMinDistToOppDen) myMinDistToOppDen = dOppDen;

    const dMyDen = manhattan(p.r, p.c, myDen.r, myDen.c);
    if (dMyDen <= 2) myDefendersNearDen++;

    // 推进靠近敌方兽穴奖励（强子与小鼠推进更值钱）
    const advanceScale = p.rank >= 6 ? 18 : p.rank >= 4 ? 14 : 11;
    score += (11 - dOppDen) * advanceScale;

    // 紧贴敌方兽穴（踩在敌方陷阱里）威胁极大，但如果旁边有敌方子则会挨打
    if (dOppDen === 1) {
      let threatened = false;
      for (const [dr, dc] of DIRECTIONS) {
        const nr = p.r + dr;
        const nc = p.c + dc;
        if (inBounds(nr, nc) && state.board[nr][nc]?.side === oppSide) {
          threatened = true;
          break;
        }
      }
      score += threatened ? -val * 0.35 : 520;
    } else if (dOppDen === 2) {
      score += 120;
    }

    // 狮虎贴河跳河威慑
    if ((p.rank === 7 || p.rank === 6) && isAdjacentToRiver(p.r, p.c)) {
      score += 32;
    }

    // 小鼠河道控制与追击敌方大象
    if (p.rank === 1) {
      if (isRiver(p.r, p.c)) score += 26;
      if (oppElephantPos) {
        const dEle = manhattan(p.r, p.c, oppElephantPos.r, oppElephantPos.c);
        score += (10 - Math.min(10, dEle)) * 10;
      }
    }
  }

  for (const p of oppPieces) {
    const val = getPieceValue(p.rank, myHasElephant);
    score -= val;

    const dMyDen = manhattan(p.r, p.c, myDen.r, myDen.c);
    if (dMyDen < oppMinDistToMyDen) oppMinDistToMyDen = dMyDen;

    const dOppDen = manhattan(p.r, p.c, oppDen.r, oppDen.c);
    if (dOppDen <= 2) oppDefendersNearDen++;

    const advanceScale = p.rank >= 6 ? 18 : p.rank >= 4 ? 14 : 11;
    score -= (11 - dMyDen) * advanceScale;

    if (dMyDen === 1) {
      let threatened = false;
      for (const [dr, dc] of DIRECTIONS) {
        const nr = p.r + dr;
        const nc = p.c + dc;
        if (inBounds(nr, nc) && state.board[nr][nc]?.side === aiSide) {
          threatened = true;
          break;
        }
      }
      score -= threatened ? -val * 0.35 : 540;
    } else if (dMyDen === 2) {
      score -= 130;
    }

    if ((p.rank === 7 || p.rank === 6) && isAdjacentToRiver(p.r, p.c)) {
      score -= 32;
    }

    if (p.rank === 1) {
      if (isRiver(p.r, p.c)) score -= 26;
      if (myElephantPos) {
        const dEle = manhattan(p.r, p.c, myElephantPos.r, myElephantPos.c);
        score -= (10 - Math.min(10, dEle)) * 10;
      }
    }
  }

  // 兽穴危险警戒与陷阱防守协同
  if (oppMinDistToMyDen <= 3 && myDefendersNearDen > 0) {
    score += Math.min(myDefendersNearDen, 2) * 55;
  } else if (oppMinDistToMyDen <= 2 && myDefendersNearDen === 0) {
    score -= 320;
  }

  if (myMinDistToOppDen <= 3 && oppDefendersNearDen > 0) {
    score -= Math.min(oppDefendersNearDen, 2) * 45;
  }

  return score;
}

function scoreMoveForOrdering(move, oppDen) {
  let s = 0;
  if (move.winsDen) return 100000;
  if (move.captured) {
    s += 10000 + ANIMALS[move.captured.rank].baseValue * 10 - move.piece.rank * 20;
    if (move.trapCapture) s += 2000;
    if (move.ratKillsElephant) s += 3000;
  }
  if (move.isJump) s += 350;
  const distAfter = manhattan(move.to.r, move.to.c, oppDen.r, oppDen.c);
  const distBefore = manhattan(move.from.r, move.from.c, oppDen.r, oppDen.c);
  s += (distBefore - distAfter) * 60 + (11 - distAfter) * 18;
  return s;
}

function normalizeDifficulty(difficulty) {
  if (difficulty === 1 || difficulty === 'easy') return 1;
  if (difficulty === 3 || difficulty === 'hard') return 3;
  return 2;
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * AI 选步：支持 3 档难度
 * - 1 (萌新): 优先抓住直接进兽穴和简单吃子，并带有童趣随机性
 * - 2 (进阶): 2 层极小极大（Alpha-Beta 剪枝），兼顾兽穴推进、安全吃子、陷阱防守与跳河
 * - 3 (高手): 3 层迭代加深 Alpha-Beta 搜索（附 120ms 时间预算保护，保证 < 150ms）
 */
export function chooseAiMove(state, difficulty = 2) {
  const legalMoves = getLegalMoves(state, state.turn);
  if (legalMoves.length === 0) return null;
  if (legalMoves.length === 1) return legalMoves[0];

  const level = normalizeDifficulty(difficulty);
  const aiSide = state.turn;
  const oppDen = DENS[opponent(aiSide)];

  // 所有难度只要一步能直接攻占兽穴，立刻拿下！
  const instantWin = legalMoves.find((m) => m.winsDen);
  if (instantWin) return instantWin;

  // 难度 1：萌新 AI（轻量启发 + 温和随机，让小朋友开心上手）
  if (level === 1) {
    const scored = legalMoves.map((move) => {
      const next = applyMove(state, move);
      let val = evaluateState(next, aiSide, 1) * 0.15;
      if (move.captured) val += 140 + move.captured.rank * 15;
      if (move.isJump) val += 45;
      // 加入一定随机波动，让萌新 AI 不会步步最优
      val += (Math.random() - 0.5) * 320;
      return { move, val };
    });
    scored.sort((a, b) => b.val - a.val);
    const poolSize = Math.min(3, scored.length);
    return scored[Math.floor(Math.random() * poolSize)].move;
  }

  // 对根节点走法按战术优先级排序以大幅提升 Alpha-Beta 剪枝率
  const orderedRootMoves = [...legalMoves].sort(
    (a, b) => scoreMoveForOrdering(b, oppDen) - scoreMoveForOrdering(a, oppDen),
  );

  // 搜索器（带时间预算保护）
  const startTime = nowMs();
  const timeBudgetMs = level === 3 ? 115 : 80;
  let nodes = 0;
  let aborted = false;

  function alphaBeta(nodeState, depth, alpha, beta, maximizing, ply) {
    nodes++;
    if ((nodes & 127) === 0 && nowMs() - startTime > timeBudgetMs) {
      aborted = true;
      return 0;
    }

    // 终局快速检测
    const myDen = DENS[aiSide];
    const pOppDen = nodeState.board[oppDen.r][oppDen.c];
    if (pOppDen && pOppDen.side === aiSide) return 100000 - ply * 120;
    const pMyDen = nodeState.board[myDen.r][myDen.c];
    if (pMyDen && pMyDen.side !== aiSide) return -100000 + ply * 120;

    if (depth === 0) {
      return evaluateState(nodeState, aiSide, ply);
    }

    const moves = getLegalMoves(nodeState, nodeState.turn);
    if (moves.length === 0) {
      return maximizing ? -95000 + ply * 120 : 95000 - ply * 120;
    }

    const sideOppDen = DENS[opponent(nodeState.turn)];
    if (depth >= 2) {
      moves.sort((a, b) => scoreMoveForOrdering(b, sideOppDen) - scoreMoveForOrdering(a, sideOppDen));
    }

    if (maximizing) {
      let best = -Infinity;
      for (const m of moves) {
        const next = applyMove(nodeState, m);
        const val = alphaBeta(next, depth - 1, alpha, beta, false, ply + 1);
        if (aborted) return 0;
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    }

    let best = Infinity;
    for (const m of moves) {
      const next = applyMove(nodeState, m);
      const val = alphaBeta(next, depth - 1, alpha, beta, true, ply + 1);
      if (aborted) return 0;
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function searchRoot(targetDepth, candidateMoves) {
    let bestMove = candidateMoves[0];
    let bestScore = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;
    const scoredList = [];

    for (const m of candidateMoves) {
      const next = applyMove(state, m);
      const rawScore = alphaBeta(next, targetDepth - 1, alpha, beta, false, 1);
      if (aborted) return null;

      // 轻微抑制己方无意义往返重复步
      let score = rawScore;
      const myPrevMove = state.lastMoveBySide?.[aiSide];
      if (
        myPrevMove &&
        !m.captured &&
        m.from.r === myPrevMove.to.r &&
        m.from.c === myPrevMove.to.c &&
        m.to.r === myPrevMove.from.r &&
        m.to.c === myPrevMove.from.c
      ) {
        score -= 45;
      }

      scoredList.push({ move: m, score });
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
      if (bestScore > alpha) alpha = bestScore;
    }

    scoredList.sort((a, b) => b.score - a.score);
    return { bestMove, bestScore, orderedMoves: scoredList.map((x) => x.move) };
  }

  // 先跑 2 层（进阶难度终点；高手难度作为迭代加深热启动排序与保底）
  const depth2Result = searchRoot(2, orderedRootMoves);
  if (!depth2Result) return orderedRootMoves[0];
  if (level === 2 || depth2Result.bestScore >= 90000) {
    return depth2Result.bestMove;
  }

  // 难度 3：3 层 Alpha-Beta 搜索（用 2 层结果排序，大幅剪枝并在预算内安全完成）
  const depth3Result = searchRoot(3, depth2Result.orderedMoves);
  if (depth3Result) {
    return depth3Result.bestMove;
  }
  return depth2Result.bestMove;
}

/**
 * 清洗并规范化本地存储的闯关与战绩进度
 */
export function sanitizeProgress(raw, totalLessons = 7) {
  const maxLesson = Number.isInteger(totalLessons) && totalLessons > 0 ? totalLessons : 7;
  const completedLessons = [];
  let aiWins = 0;
  let aiLosses = 0;
  let pvpGames = 0;

  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (Array.isArray(raw.completedLessons)) {
      const seen = new Set();
      for (const item of raw.completedLessons) {
        const id = Number(item);
        if (Number.isInteger(id) && id >= 1 && id <= maxLesson && !seen.has(id)) {
          seen.add(id);
          completedLessons.push(id);
        }
      }
      completedLessons.sort((a, b) => a - b);
    }

    if (typeof raw.aiWins === 'number' && Number.isFinite(raw.aiWins) && raw.aiWins >= 0) {
      aiWins = Math.floor(raw.aiWins);
    }
    if (typeof raw.aiLosses === 'number' && Number.isFinite(raw.aiLosses) && raw.aiLosses >= 0) {
      aiLosses = Math.floor(raw.aiLosses);
    }
    if (typeof raw.pvpGames === 'number' && Number.isFinite(raw.pvpGames) && raw.pvpGames >= 0) {
      pvpGames = Math.floor(raw.pvpGames);
    }
  }

  return {
    completedLessons,
    aiWins,
    aiLosses,
    pvpGames,
  };
}
