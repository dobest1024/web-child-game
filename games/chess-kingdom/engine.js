// 国际象棋王国 (chess-kingdom) - 纯 ES 模块 8x8 国际象棋核心引擎（零 DOM 依赖）

export const WHITE = 'w';
export const BLACK = 'b';
export const BOARD_SIZE = 8;
export const PIECE_TYPES = ['K', 'Q', 'R', 'B', 'N', 'P'];
export const PROMOTION_TYPES = ['Q', 'R', 'B', 'N'];

export const PIECE_NAMES = {
  K: '国王',
  Q: '皇后',
  R: '车',
  B: '象',
  N: '马',
  P: '兵',
};

export const PIECE_VALUES = {
  P: 100,
  N: 320,
  B: 330,
  R: 500,
  Q: 900,
  K: 20000,
};

// Piece-Square Tables（从白棋视角，r=0 为第 8 行底线，r=7 为第 1 行己方底线）
const PST = {
  P: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [12, 12, 22, 32, 32, 22, 12, 12],
    [6, 6, 12, 26, 26, 12, 6, 6],
    [0, 0, 4, 22, 22, 4, 0, 0],
    [4, -4, -8, 2, 2, -8, -4, 4],
    [4, 10, 10, -20, -20, 10, 10, 4],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  N: [
    [-45, -35, -25, -25, -25, -25, -35, -45],
    [-35, -15, 0, 5, 5, 0, -15, -35],
    [-25, 4, 14, 18, 18, 14, 4, -25],
    [-25, 6, 18, 24, 24, 18, 6, -25],
    [-25, 2, 16, 22, 22, 16, 2, -25],
    [-25, 6, 12, 16, 16, 12, 6, -25],
    [-35, -15, 0, 4, 4, 0, -15, -35],
    [-45, -35, -25, -25, -25, -25, -35, -45],
  ],
  B: [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 4, 8, 12, 12, 8, 4, -10],
    [-10, 6, 10, 14, 14, 10, 6, -10],
    [-10, 2, 12, 14, 14, 12, 2, -10],
    [-10, 10, 10, 12, 12, 10, 10, -10],
    [-10, 6, 0, 0, 0, 0, 6, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
  ],
  R: [
    [0, 0, 2, 6, 6, 2, 0, 0],
    [6, 12, 12, 12, 12, 12, 12, 6],
    [-4, 0, 0, 0, 0, 0, 0, -4],
    [-4, 0, 0, 0, 0, 0, 0, -4],
    [-4, 0, 0, 0, 0, 0, 0, -4],
    [-4, 0, 0, 0, 0, 0, 0, -4],
    [-4, 0, 0, 0, 0, 0, 0, -4],
    [0, 0, 4, 8, 8, 4, 0, 0],
  ],
  Q: [
    [-20, -10, -10, -4, -4, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 6, 6, 6, 6, 0, -10],
    [-4, 0, 6, 8, 8, 6, 0, -4],
    [0, 0, 6, 8, 8, 6, 0, -4],
    [-10, 4, 6, 6, 6, 6, 0, -10],
    [-10, 0, 4, 0, 0, 0, 0, -10],
    [-20, -10, -10, -4, -4, -10, -10, -20],
  ],
  K: [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [16, 18, 0, 0, 0, 0, 18, 16],
    [18, 28, 12, 0, 0, 10, 30, 18],
  ],
  K_END: [
    [-40, -30, -20, -15, -15, -20, -30, -40],
    [-25, -10, 0, 5, 5, 0, -10, -25],
    [-20, 0, 15, 22, 22, 15, 0, -20],
    [-15, 5, 22, 30, 30, 22, 5, -15],
    [-15, 5, 22, 30, 30, 22, 5, -15],
    [-20, 0, 15, 22, 22, 15, 0, -20],
    [-25, -10, 0, 5, 5, 0, -10, -25],
    [-40, -25, -20, -15, -15, -20, -25, -40],
  ],
};

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const QUEEN_DIRS = [...ROOK_DIRS, ...BISHOP_DIRS];

export function oppositeColor(color) {
  return color === WHITE ? BLACK : WHITE;
}

export function isValidCoord(r, c) {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function squareToCoords(square) {
  if (typeof square === 'object' && square !== null && typeof square.r === 'number' && typeof square.c === 'number') {
    return { r: square.r, c: square.c };
  }
  if (typeof square !== 'string' || square.length !== 2) return null;
  const c = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  const r = 8 - rank;
  if (!Number.isInteger(r) || !isValidCoord(r, c)) return null;
  return { r, c };
}

export function coordsToSquare(r, c) {
  if (!isValidCoord(r, c)) return '';
  return String.fromCharCode(97 + c) + String(8 - r);
}

export function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
}

export function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { color: cell.color, type: cell.type } : null)));
}

export function getPositionKey(board, turn, castling, enPassant) {
  let out = '';
  for (let r = 0; r < BOARD_SIZE; r++) {
    let empty = 0;
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (!cell) {
        empty++;
      } else {
        if (empty > 0) {
          out += empty;
          empty = 0;
        }
        out += cell.color === WHITE ? cell.type : cell.type.toLowerCase();
      }
    }
    if (empty > 0) out += empty;
    if (r < 7) out += '/';
  }
  const cRights = `${castling.wK ? 'K' : ''}${castling.wQ ? 'Q' : ''}${castling.bK ? 'k' : ''}${castling.bQ ? 'q' : ''}` || '-';
  const ep = enPassant ? coordsToSquare(enPassant.r, enPassant.c) : '-';
  return `${out} ${turn} ${cRights} ${ep}`;
}

export function createInitialState() {
  const board = createEmptyBoard();
  const backRank = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let c = 0; c < BOARD_SIZE; c++) {
    board[0][c] = { color: BLACK, type: backRank[c] };
    board[1][c] = { color: BLACK, type: 'P' };
    board[6][c] = { color: WHITE, type: 'P' };
    board[7][c] = { color: WHITE, type: backRank[c] };
  }
  const castling = { wK: true, wQ: true, bK: true, bQ: true };
  const key = getPositionKey(board, WHITE, castling, null);
  return {
    board,
    turn: WHITE,
    castling,
    enPassant: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    lastMove: null,
    positionCounts: { [key]: 1 },
  };
}

/**
 * 构建自定义棋局状态（用于教学关卡与单元测试）
 * @param {object} config
 * @param {Array<{sq?:string, r?:number, c?:number, color:'w'|'b', type:'K'|'Q'|'R'|'B'|'N'|'P'}>} config.pieces
 */
export function createCustomState({
  pieces = [],
  turn = WHITE,
  castling = { wK: false, wQ: false, bK: false, bQ: false },
  enPassant = null,
  halfmoveClock = 0,
  fullmoveNumber = 1,
} = {}) {
  const board = createEmptyBoard();
  for (const item of pieces) {
    const pos = item.sq ? squareToCoords(item.sq) : { r: item.r, c: item.c };
    if (!pos || !isValidCoord(pos.r, pos.c)) continue;
    board[pos.r][pos.c] = { color: item.color, type: item.type };
  }
  const normCastling = {
    wK: Boolean(castling?.wK),
    wQ: Boolean(castling?.wQ),
    bK: Boolean(castling?.bK),
    bQ: Boolean(castling?.bQ),
  };
  const normEp = enPassant ? squareToCoords(enPassant) : null;
  const key = getPositionKey(board, turn, normCastling, normEp);
  return {
    board,
    turn,
    castling: normCastling,
    enPassant: normEp,
    halfmoveClock,
    fullmoveNumber,
    lastMove: null,
    positionCounts: { [key]: 1 },
  };
}

export function cloneState(state) {
  return {
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    enPassant: state.enPassant ? { ...state.enPassant } : null,
    halfmoveClock: state.halfmoveClock,
    fullmoveNumber: state.fullmoveNumber,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    positionCounts: state.positionCounts ? { ...state.positionCounts } : {},
  };
}

export function findKing(board, color) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (cell && cell.color === color && cell.type === 'K') {
        return { r, c };
      }
    }
  }
  return null;
}

/**
 * 判断棋盘上 (r, c) 是否被 byColor 方棋子攻击
 */
export function isSquareAttacked(boardOrState, r, c, byColor) {
  const board = Array.isArray(boardOrState) ? boardOrState : boardOrState.board;
  if (!isValidCoord(r, c)) return false;

  // 1. 兵攻击：白兵向上 (r-1) 攻击，所以反查下方 (r+1)；黑兵向下 (r+1) 攻击，所以反查上方 (r-1)
  const pawnSourceRow = byColor === WHITE ? r + 1 : r - 1;
  if (pawnSourceRow >= 0 && pawnSourceRow < BOARD_SIZE) {
    for (const dc of [-1, 1]) {
      const pc = c + dc;
      if (pc >= 0 && pc < BOARD_SIZE) {
        const p = board[pawnSourceRow][pc];
        if (p && p.color === byColor && p.type === 'P') return true;
      }
    }
  }

  // 2. 马攻击
  for (const [dr, dc] of KNIGHT_OFFSETS) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'N') return true;
    }
  }

  // 3. 国王攻击（周围 8 格）
  for (const [dr, dc] of KING_OFFSETS) {
    const kr = r + dr;
    const kc = c + dc;
    if (kr >= 0 && kr < BOARD_SIZE && kc >= 0 && kc < BOARD_SIZE) {
      const p = board[kr][kc];
      if (p && p.color === byColor && p.type === 'K') return true;
    }
  }

  // 4. 直线攻击：车 / 皇后
  for (const [dr, dc] of ROOK_DIRS) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'R' || p.type === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // 5. 斜线攻击：象 / 皇后
  for (const [dr, dc] of BISHOP_DIRS) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'B' || p.type === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isInCheck(stateOrBoard, color) {
  const isBoard = Array.isArray(stateOrBoard);
  const board = isBoard ? stateOrBoard : stateOrBoard.board;
  const targetColor = color || (isBoard ? WHITE : stateOrBoard.turn);
  const king = findKing(board, targetColor);
  if (!king) return false;
  return isSquareAttacked(board, king.r, king.c, oppositeColor(targetColor));
}

function applyMoveToBoardInPlace(board, move) {
  const { from, to, piece, promotion, castling, enPassant } = move;
  board[from.r][from.c] = null;
  if (enPassant) {
    board[from.r][to.c] = null;
  }
  if (castling === 'K') {
    const rook = board[from.r][7];
    board[from.r][7] = null;
    board[from.r][5] = rook;
  } else if (castling === 'Q') {
    const rook = board[from.r][0];
    board[from.r][0] = null;
    board[from.r][3] = rook;
  }
  board[to.r][to.c] = {
    color: piece.color,
    type: promotion || piece.type,
  };
}

function generatePseudoLegalMoves(state, color = state.turn) {
  const { board, castling, enPassant } = state;
  const opp = oppositeColor(color);
  const moves = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== color) continue;

      if (piece.type === 'P') {
        const dir = color === WHITE ? -1 : 1;
        const startRank = color === WHITE ? 6 : 1;
        const promoRank = color === WHITE ? 0 : 7;
        const nr = r + dir;

        // 向前走 1 格
        if (isValidCoord(nr, c) && !board[nr][c]) {
          if (nr === promoRank) {
            for (const promo of PROMOTION_TYPES) {
              moves.push({
                from: { r, c },
                to: { r: nr, c },
                piece: { ...piece },
                captured: null,
                promotion: promo,
                castling: null,
                enPassant: false,
              });
            }
          } else {
            moves.push({
              from: { r, c },
              to: { r: nr, c },
              piece: { ...piece },
              captured: null,
              promotion: null,
              castling: null,
              enPassant: false,
            });
            // 起始行向前冲 2 格
            const nr2 = r + dir * 2;
            if (r === startRank && !board[nr2][c]) {
              moves.push({
                from: { r, c },
                to: { r: nr2, c },
                piece: { ...piece },
                captured: null,
                promotion: null,
                castling: null,
                enPassant: false,
              });
            }
          }
        }

        // 斜向吃子 & 吃过路兵
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!isValidCoord(nr, nc)) continue;
          const target = board[nr][nc];
          if (target && target.color === opp) {
            if (nr === promoRank) {
              for (const promo of PROMOTION_TYPES) {
                moves.push({
                  from: { r, c },
                  to: { r: nr, c: nc },
                  piece: { ...piece },
                  captured: { ...target },
                  promotion: promo,
                  castling: null,
                  enPassant: false,
                });
              }
            } else {
              moves.push({
                from: { r, c },
                to: { r: nr, c: nc },
                piece: { ...piece },
                captured: { ...target },
                promotion: null,
                castling: null,
                enPassant: false,
              });
            }
          } else if (enPassant && enPassant.r === nr && enPassant.c === nc) {
            const epVictim = board[r][nc];
            if (epVictim && epVictim.color === opp && epVictim.type === 'P') {
              moves.push({
                from: { r, c },
                to: { r: nr, c: nc },
                piece: { ...piece },
                captured: { ...epVictim },
                promotion: null,
                castling: null,
                enPassant: true,
              });
            }
          }
        }
      } else if (piece.type === 'N') {
        for (const [dr, dc] of KNIGHT_OFFSETS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!isValidCoord(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color === opp) {
            moves.push({
              from: { r, c },
              to: { r: nr, c: nc },
              piece: { ...piece },
              captured: target ? { ...target } : null,
              promotion: null,
              castling: null,
              enPassant: false,
            });
          }
        }
      } else if (piece.type === 'B' || piece.type === 'R' || piece.type === 'Q') {
        const dirs = piece.type === 'B' ? BISHOP_DIRS : piece.type === 'R' ? ROOK_DIRS : QUEEN_DIRS;
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
            const target = board[nr][nc];
            if (!target) {
              moves.push({
                from: { r, c },
                to: { r: nr, c: nc },
                piece: { ...piece },
                captured: null,
                promotion: null,
                castling: null,
                enPassant: false,
              });
            } else {
              if (target.color === opp) {
                moves.push({
                  from: { r, c },
                  to: { r: nr, c: nc },
                  piece: { ...piece },
                  captured: { ...target },
                  promotion: null,
                  castling: null,
                  enPassant: false,
                });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (piece.type === 'K') {
        for (const [dr, dc] of KING_OFFSETS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!isValidCoord(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color === opp) {
            moves.push({
              from: { r, c },
              to: { r: nr, c: nc },
              piece: { ...piece },
              captured: target ? { ...target } : null,
              promotion: null,
              castling: null,
              enPassant: false,
            });
          }
        }

        // 王车易位（短易位 K & 长易位 Q）
        const homeRow = color === WHITE ? 7 : 0;
        if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
          const canK = color === WHITE ? castling.wK : castling.bK;
          const rookK = board[homeRow][7];
          if (
            canK &&
            rookK && rookK.color === color && rookK.type === 'R' &&
            !board[homeRow][5] && !board[homeRow][6] &&
            !isSquareAttacked(board, homeRow, 5, opp) &&
            !isSquareAttacked(board, homeRow, 6, opp)
          ) {
            moves.push({
              from: { r: homeRow, c: 4 },
              to: { r: homeRow, c: 6 },
              piece: { ...piece },
              captured: null,
              promotion: null,
              castling: 'K',
              enPassant: false,
            });
          }

          const canQ = color === WHITE ? castling.wQ : castling.bQ;
          const rookQ = board[homeRow][0];
          if (
            canQ &&
            rookQ && rookQ.color === color && rookQ.type === 'R' &&
            !board[homeRow][1] && !board[homeRow][2] && !board[homeRow][3] &&
            !isSquareAttacked(board, homeRow, 3, opp) &&
            !isSquareAttacked(board, homeRow, 2, opp)
          ) {
            moves.push({
              from: { r: homeRow, c: 4 },
              to: { r: homeRow, c: 2 },
              piece: { ...piece },
              captured: null,
              promotion: null,
              castling: 'Q',
              enPassant: false,
            });
          }
        }
      }
    }
  }

  return moves;
}

/**
 * 获取当前轮次方所有严格合法走法（过滤送王/未解将）
 * 可选传入 fromFilter（坐标或代数格如 'e2'）只返回该格棋子的合法走法
 */
export function getLegalMoves(state, fromFilter = null) {
  const color = state.turn;
  const opp = oppositeColor(color);
  const filterPos = fromFilter ? squareToCoords(fromFilter) : null;
  const board = state.board;
  const kingPos = findKing(board, color);
  const pseudo = generatePseudoLegalMoves(state, color);
  const legal = [];

  for (const move of pseudo) {
    const { from, to, piece, promotion, castling, enPassant } = move;
    if (filterPos && (from.r !== filterPos.r || from.c !== filterPos.c)) {
      continue;
    }

    const savedFrom = board[from.r][from.c];
    const savedTo = board[to.r][to.c];
    let savedEp = null;
    let savedRook = null;
    let rookFromC = -1;
    let rookToC = -1;

    board[from.r][from.c] = null;
    if (enPassant) {
      savedEp = board[from.r][to.c];
      board[from.r][to.c] = null;
    }
    if (castling === 'K') {
      rookFromC = 7;
      rookToC = 5;
      savedRook = board[from.r][7];
      board[from.r][7] = null;
      board[from.r][5] = savedRook;
    } else if (castling === 'Q') {
      rookFromC = 0;
      rookToC = 3;
      savedRook = board[from.r][0];
      board[from.r][0] = null;
      board[from.r][3] = savedRook;
    }
    board[to.r][to.c] = promotion ? { color: piece.color, type: promotion } : savedFrom;

    let safe = true;
    if (kingPos) {
      const kr = piece.type === 'K' ? to.r : kingPos.r;
      const kc = piece.type === 'K' ? to.c : kingPos.c;
      safe = !isSquareAttacked(board, kr, kc, opp);
    }

    board[from.r][from.c] = savedFrom;
    board[to.r][to.c] = savedTo;
    if (enPassant) {
      board[from.r][to.c] = savedEp;
    }
    if (rookFromC !== -1) {
      board[from.r][rookFromC] = savedRook;
      board[from.r][rookToC] = null;
    }

    if (safe) {
      legal.push(move);
    }
  }

  return legal;
}

function applyVerifiedMove(state, move, trackPositionCounts = true) {
  const nextBoard = cloneBoard(state.board);
  applyMoveToBoardInPlace(nextBoard, move);

  const nextCastling = { ...state.castling };
  const { from, to, piece } = move;

  if (piece.type === 'K') {
    if (piece.color === WHITE) {
      nextCastling.wK = false;
      nextCastling.wQ = false;
    } else {
      nextCastling.bK = false;
      nextCastling.bQ = false;
    }
  }
  if (from.r === 7 && from.c === 7) nextCastling.wK = false;
  if (from.r === 7 && from.c === 0) nextCastling.wQ = false;
  if (from.r === 0 && from.c === 7) nextCastling.bK = false;
  if (from.r === 0 && from.c === 0) nextCastling.bQ = false;
  if (to.r === 7 && to.c === 7) nextCastling.wK = false;
  if (to.r === 7 && to.c === 0) nextCastling.wQ = false;
  if (to.r === 0 && to.c === 7) nextCastling.bK = false;
  if (to.r === 0 && to.c === 0) nextCastling.bQ = false;

  let nextEnPassant = null;
  if (piece.type === 'P' && Math.abs(to.r - from.r) === 2) {
    nextEnPassant = { r: (from.r + to.r) / 2, c: from.c };
  }

  const nextTurn = oppositeColor(state.turn);
  const nextHalfmove = piece.type === 'P' || move.captured ? 0 : state.halfmoveClock + 1;
  const nextFullmove = state.turn === BLACK ? state.fullmoveNumber + 1 : state.fullmoveNumber;

  let nextCounts = state.positionCounts || {};
  if (trackPositionCounts) {
    const key = getPositionKey(nextBoard, nextTurn, nextCastling, nextEnPassant);
    nextCounts = { ...nextCounts, [key]: (nextCounts[key] || 0) + 1 };
  }

  return {
    board: nextBoard,
    turn: nextTurn,
    castling: nextCastling,
    enPassant: nextEnPassant,
    halfmoveClock: nextHalfmove,
    fullmoveNumber: nextFullmove,
    lastMove: {
      from: { ...from },
      to: { ...to },
      piece: { ...piece },
      captured: move.captured ? { ...move.captured } : null,
      promotion: move.promotion || null,
      castling: move.castling || null,
      enPassant: Boolean(move.enPassant),
    },
    positionCounts: nextCounts,
  };
}

/**
 * 纯函数不可变落子：支持传入 getLegalMoves 返回的对象，或简写 { from: 'e2', to: 'e4', promotion?: 'Q' }
 * 若走法不合法，返回 null
 */
export function applyMove(state, moveInput) {
  if (!state || !moveInput) return null;
  const from = squareToCoords(moveInput.from);
  const to = squareToCoords(moveInput.to);
  if (!from || !to) return null;

  const legal = getLegalMoves(state, from);
  const targetPromo = moveInput.promotion || null;
  const matched = legal.find((m) =>
    m.to.r === to.r &&
    m.to.c === to.c &&
    (m.promotion ? m.promotion === (targetPromo || 'Q') : !targetPromo)
  );
  if (!matched) return null;

  return applyVerifiedMove(state, matched, true);
}

export function isInsufficientMaterial(board) {
  const pieces = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c];
      if (!cell || cell.type === 'K') continue;
      if (cell.type === 'P' || cell.type === 'R' || cell.type === 'Q') return false;
      pieces.push({ ...cell, squareColor: (r + c) % 2 });
    }
  }
  if (pieces.length === 0) return true; // K vs K
  if (pieces.length === 1) return true; // K+B vs K 或 K+N vs K
  if (pieces.length === 2) {
    // 双方各一个同色格象
    const [a, b] = pieces;
    if (a.type === 'B' && b.type === 'B' && a.color !== b.color && a.squareColor === b.squareColor) {
      return true;
    }
  }
  return false;
}

/**
 * 返回对局状态：'playing' | 'check' | 'checkmate' | 'stalemate' | 'draw'
 */
export function getGameStatus(state) {
  const legalMoves = getLegalMoves(state);
  const inCheck = isInCheck(state, state.turn);

  if (legalMoves.length === 0) {
    return inCheck ? 'checkmate' : 'stalemate';
  }

  if (state.halfmoveClock >= 100 || isInsufficientMaterial(state.board)) {
    return 'draw';
  }

  if (state.positionCounts) {
    const key = getPositionKey(state.board, state.turn, state.castling, state.enPassant);
    if ((state.positionCounts[key] || 0) >= 3) {
      return 'draw';
    }
  }

  return inCheck ? 'check' : 'playing';
}

export function formatMoveText(move) {
  if (!move) return '';
  const side = move.piece.color === WHITE ? '白' : '黑';
  if (move.castling === 'K') return `${side} 王车短易位 (O-O)`;
  if (move.castling === 'Q') return `${side} 王车长易位 (O-O-O)`;
  const fromSq = coordsToSquare(move.from.r, move.from.c);
  const toSq = coordsToSquare(move.to.r, move.to.c);
  const name = PIECE_NAMES[move.piece.type];
  const cap = move.captured ? '×' : '→';
  const promo = move.promotion ? ` 升变${PIECE_NAMES[move.promotion]}` : '';
  const ep = move.enPassant ? ' (过路兵)' : '';
  return `${side} ${name} ${fromSq}${cap}${toSq}${promo}${ep}`;
}

export function getCapturedAndAdvantage(board) {
  const startCounts = { Q: 1, R: 2, B: 2, N: 2, P: 8 };
  const cur = {
    w: { Q: 0, R: 0, B: 0, N: 0, P: 0 },
    b: { Q: 0, R: 0, B: 0, N: 0, P: 0 },
  };
  let wMat = 0;
  let bMat = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.type === 'K') continue;
      cur[p.color][p.type]++;
      if (p.color === WHITE) wMat += PIECE_VALUES[p.type];
      else bMat += PIECE_VALUES[p.type];
    }
  }

  const capturedByWhite = [];
  const capturedByBlack = [];
  for (const type of ['Q', 'R', 'B', 'N', 'P']) {
    const missingB = Math.max(0, startCounts[type] - cur.b[type]);
    for (let i = 0; i < missingB; i++) capturedByWhite.push({ color: BLACK, type });
    const missingW = Math.max(0, startCounts[type] - cur.w[type]);
    for (let i = 0; i < missingW; i++) capturedByBlack.push({ color: WHITE, type });
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: Math.round((wMat - bMat) / 100),
  };
}

// ============================================================
// AI 评估与 3 档搜索（1 萌新 / 2 进阶 / 3 大师）
// ============================================================

export function evaluateBoard(state) {
  const { board } = state;
  let whiteMat = 0;
  let blackMat = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.type === 'K') continue;
      if (p.color === WHITE) {
        whiteMat += PIECE_VALUES[p.type];
        if (p.type === 'B') whiteBishops++;
      } else {
        blackMat += PIECE_VALUES[p.type];
        if (p.type === 'B') blackBishops++;
      }
    }
  }

  const isEndgame = whiteMat + blackMat <= 2600;
  let score = (whiteMat - blackMat);
  if (whiteBishops >= 2) score += 25;
  if (blackBishops >= 2) score -= 25;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) continue;
      const tableKey = p.type === 'K' && isEndgame ? 'K_END' : p.type;
      const table = PST[tableKey];
      if (p.color === WHITE) {
        score += table[r][c];
      } else {
        score -= table[7 - r][c];
      }
    }
  }

  return score;
}

function scoreMoveForOrdering(move) {
  let score = 0;
  if (move.captured) {
    // MVV-LVA：优先用小子吃大子
    score += 10 * PIECE_VALUES[move.captured.type] - PIECE_VALUES[move.piece.type];
  }
  if (move.promotion) {
    score += PIECE_VALUES[move.promotion] + 500;
  }
  if (move.castling) {
    score += 180;
  }
  // 中心格微微优先
  const centerDist = Math.abs(move.to.r - 3.5) + Math.abs(move.to.c - 3.5);
  score += Math.round((7 - centerDist) * 4);
  return score;
}

function orderMoves(moves) {
  return [...moves].sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));
}

const MATE_SCORE = 100000;

function alphabeta(state, depth, alpha, beta, maximizingWhite, ply, deadline = Infinity) {
  if (depth <= 0) {
    if (isInCheck(state, state.turn) && getLegalMoves(state).length === 0) {
      return maximizingWhite ? -MATE_SCORE + ply : MATE_SCORE - ply;
    }
    return evaluateBoard(state);
  }

  const legal = getLegalMoves(state);
  if (legal.length === 0) {
    if (isInCheck(state, state.turn)) {
      return maximizingWhite ? -MATE_SCORE + ply : MATE_SCORE - ply;
    }
    return 0; // 逼和
  }

  const ordered = orderMoves(legal);

  if (maximizingWhite) {
    let best = -Infinity;
    for (const move of ordered) {
      const next = applyVerifiedMove(state, move, false);
      const val = Date.now() > deadline
        ? evaluateBoard(next)
        : alphabeta(next, depth - 1, alpha, beta, false, ply + 1, deadline);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of ordered) {
    const next = applyVerifiedMove(state, move, false);
    const val = Date.now() > deadline
      ? evaluateBoard(next)
      : alphabeta(next, depth - 1, alpha, beta, true, ply + 1, deadline);
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function normalizeDifficulty(difficulty) {
  if (difficulty === 'easy' || difficulty === 1) return 1;
  if (difficulty === 'hard' || difficulty === 3) return 3;
  return 2;
}

/**
 * 3 档国际象棋 AI：
 * 1 萌新：一步杀检测 + 安全吃子与将军意识 + 轻微趣味随机
 * 2 进阶：2-ply Minimax + Alpha-Beta + 棋子位置分表 (PST)
 * 3 大师：3-ply Alpha-Beta + MVV-LVA 走法排序（平均 < 50ms，稳定 < 150ms）
 */
export function chooseAiMove(state, difficulty = 2) {
  const legal = getLegalMoves(state);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];

  const level = normalizeDifficulty(difficulty);
  const myColor = state.turn;
  const oppColor = oppositeColor(myColor);
  const maximizingWhite = myColor === WHITE;

  // 所有难度先检查“一招将死”（Mate in 1），保证绝不错过杀棋
  for (const move of legal) {
    const next = applyVerifiedMove(state, move, false);
    if (isInCheck(next, oppColor) && getLegalMoves(next).length === 0) {
      return move;
    }
  }

  if (level === 1) {
    // 萌新档：关注安全吃子、将军、保护被攻击棋子，带少量随机性方便小朋友取胜
    let bestScore = -Infinity;
    const scored = [];
    for (const move of legal) {
      const next = applyVerifiedMove(state, move, false);
      let s = 0;

      // 吃子奖励
      if (move.captured) {
        s += PIECE_VALUES[move.captured.type] * 1.1;
      }
      // 升变优先变后
      if (move.promotion) {
        s += PIECE_VALUES[move.promotion] * 0.9;
      }
      // 王车易位奖励
      if (move.castling) {
        s += 90;
      }
      // 将军意识
      if (isInCheck(next, oppColor)) {
        s += 75;
      }
      // 如果起跳格原本被攻击，逃离危险加分
      if (isSquareAttacked(state.board, move.from.r, move.from.c, oppColor)) {
        s += PIECE_VALUES[move.piece.type] * 0.45;
      }
      // 如果落点被敌方攻击且己方未保护，扣除送子风险
      const attacked = isSquareAttacked(next.board, move.to.r, move.to.c, oppColor);
      const defended = isSquareAttacked(next.board, move.to.r, move.to.c, myColor);
      if (attacked) {
        const pieceVal = PIECE_VALUES[move.promotion || move.piece.type];
        s -= defended ? pieceVal * 0.55 : pieceVal * 0.95;
      }
      // 轻微位置倾向 + 随机性
      const centerBonus = (7 - (Math.abs(move.to.r - 3.5) + Math.abs(move.to.c - 3.5))) * 6;
      s += centerBonus + (Math.random() * 45 - 22.5);

      if (s > bestScore) bestScore = s;
      scored.push({ move, score: s });
    }

    // 在接近最优的走法中择优，避免呆板
    const topBand = scored.filter((item) => item.score >= bestScore - 35);
    return topBand[Math.floor(Math.random() * topBand.length)].move;
  }

  // 2 进阶 -> 2-ply；3 大师 -> 3-ply
  const searchDepth = level === 3 ? 3 : 2;
  const deadline = level === 3 ? Date.now() + 115 : Infinity;
  const ordered = orderMoves(legal);
  let bestMove = ordered[0];
  let bestVal = maximizingWhite ? -Infinity : Infinity;
  let alpha = -Infinity;
  let beta = Infinity;

  for (const move of ordered) {
    const next = applyVerifiedMove(state, move, false);
    const val = alphabeta(next, searchDepth - 1, alpha, beta, !maximizingWhite, 1, deadline);

    if (maximizingWhite) {
      if (val > bestVal) {
        bestVal = val;
        bestMove = move;
      }
      if (bestVal > alpha) alpha = bestVal;
    } else {
      if (val < bestVal) {
        bestVal = val;
        bestMove = move;
      }
      if (bestVal < beta) beta = bestVal;
    }
  }

  return bestMove;
}

// ============================================================
// 存档进度清洗
// ============================================================

export function sanitizeProgress(raw, totalLessons = 8) {
  const safeTotal = Number.isInteger(totalLessons) && totalLessons > 0 ? totalLessons : 8;
  const fallback = {
    completedLessons: [],
    aiWins: { 1: 0, 2: 0, 3: 0 },
    pvpGames: 0,
    preferredDifficulty: 1,
    muted: false,
  };

  if (!raw || typeof raw !== 'object') return fallback;

  const seen = new Set();
  const completedLessons = [];
  if (Array.isArray(raw.completedLessons)) {
    for (const id of raw.completedLessons) {
      const n = Number(id);
      if (Number.isInteger(n) && n >= 1 && n <= safeTotal && !seen.has(n)) {
        seen.add(n);
        completedLessons.push(n);
      }
    }
    completedLessons.sort((a, b) => a - b);
  }

  const rawWins = raw.aiWins && typeof raw.aiWins === 'object' ? raw.aiWins : {};
  const cleanCount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const diffNum = Number(raw.preferredDifficulty);
  const preferredDifficulty = diffNum === 1 || diffNum === 2 || diffNum === 3 ? diffNum : 1;

  return {
    completedLessons,
    aiWins: {
      1: cleanCount(rawWins[1]),
      2: cleanCount(rawWins[2]),
      3: cleanCount(rawWins[3]),
    },
    pvpGames: cleanCount(raw.pvpGames),
    preferredDifficulty,
    muted: Boolean(raw.muted),
  };
}
