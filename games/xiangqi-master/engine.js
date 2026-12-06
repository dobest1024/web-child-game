// 中国象棋大师 (xiangqi-master) — 纯规则与 AI 引擎（零 DOM 依赖）

export const COLS = 9;
export const ROWS = 10;
export const RED = 'r';
export const BLACK = 'b';

export const PIECE_TYPES = ['K', 'A', 'B', 'N', 'R', 'C', 'P'];

export const PIECE_LABELS = {
  rK: '帅',
  rA: '仕',
  rB: '相',
  rN: '马',
  rR: '车',
  rC: '炮',
  rP: '兵',
  bK: '将',
  bA: '士',
  bB: '象',
  bN: '马',
  bR: '车',
  bC: '炮',
  bP: '卒',
};

export const PIECE_RULES = [
  { type: 'K', red: '帅', black: '将', rhyme: '九宫直走一格，将帅不能照面' },
  { type: 'A', red: '仕', black: '士', rhyme: '九宫之内斜走一格，贴身护驾' },
  { type: 'B', red: '相', black: '象', rhyme: '田字对角不过河，中间有子塞象眼' },
  { type: 'N', red: '马', black: '马', rhyme: '日字跳跃威力大，紧贴直格蹩马腿' },
  { type: 'R', red: '车', black: '车', rhyme: '横竖直线任驰骋，一车十子寒' },
  { type: 'C', red: '炮', black: '炮', rhyme: '走子像车无阻挡，吃子隔山打一子' },
  { type: 'P', red: '兵', black: '卒', rhyme: '未过河只前进，过河可前左或右' },
];

export const PIECE_VALUES = {
  K: 10000,
  R: 900,
  C: 460,
  N: 410,
  A: 210,
  B: 200,
  P: 110,
};

// 从红方视角定义（第 0 行在顶部黑方底线，第 9 行在底部红方底线）；黑方评估时上下镜像 (9 - r)
const PST_RED = {
  K: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 1, 5, 1, 0, 0, 0],
    [0, 0, 0, -4, 4, -4, 0, 0, 0],
    [0, 0, 0, 8, 16, 8, 0, 0, 0],
  ],
  A: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 6, 0, 6, 0, 0, 0],
    [0, 0, 0, 0, 22, 0, 0, 0, 0],
    [0, 0, 0, 10, 0, 10, 0, 0, 0],
  ],
  B: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 12, 0, 0, 0, 12, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-4, 0, 0, 0, 22, 0, 0, 0, -4],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 10, 0, 0, 0, 10, 0, 0],
  ],
  N: [
    [4, 8, 16, 12, 4, 12, 16, 8, 4],
    [4, 10, 28, 16, 8, 16, 28, 10, 4],
    [12, 14, 18, 22, 20, 22, 18, 14, 12],
    [8, 20, 18, 24, 24, 24, 18, 20, 8],
    [6, 16, 18, 20, 22, 20, 18, 16, 6],
    [4, 12, 16, 18, 16, 18, 16, 12, 4],
    [2, 10, 14, 14, 14, 14, 14, 10, 2],
    [2, 8, 12, 10, 10, 10, 12, 8, 2],
    [0, 4, 8, 6, 4, 6, 8, 4, 0],
    [-8, -2, 4, 2, 0, 2, 4, -2, -8],
  ],
  R: [
    [14, 14, 12, 18, 16, 18, 12, 14, 14],
    [16, 20, 18, 24, 26, 24, 18, 20, 16],
    [12, 14, 12, 18, 18, 18, 12, 14, 12],
    [12, 18, 16, 22, 22, 22, 16, 18, 12],
    [12, 16, 14, 20, 20, 20, 14, 16, 12],
    [12, 14, 12, 18, 18, 18, 12, 14, 12],
    [6, 10, 8, 14, 14, 14, 8, 10, 6],
    [4, 8, 6, 12, 12, 12, 6, 8, 4],
    [8, 10, 8, 14, 12, 14, 8, 10, 8],
    [-4, 8, 6, 14, 10, 14, 6, 8, -4],
  ],
  C: [
    [6, 4, 0, -6, -8, -6, 0, 4, 6],
    [2, 4, 2, -2, -6, -2, 2, 4, 2],
    [4, 6, 6, 4, 8, 4, 6, 6, 4],
    [2, 4, 6, 8, 14, 8, 6, 4, 2],
    [0, 2, 4, 6, 12, 6, 4, 2, 0],
    [0, 0, 4, 6, 10, 6, 4, 0, 0],
    [0, 2, 4, 6, 10, 6, 4, 2, 0],
    [4, 6, 8, 10, 22, 10, 8, 6, 4],
    [2, 4, 4, 6, 12, 6, 4, 4, 2],
    [0, 0, 2, 4, 6, 4, 2, 0, 0],
  ],
  P: [
    [6, 10, 14, 16, 18, 16, 14, 10, 6],
    [18, 36, 52, 66, 74, 66, 52, 36, 18],
    [16, 32, 46, 58, 66, 58, 46, 32, 16],
    [12, 24, 34, 42, 48, 42, 34, 24, 12],
    [8, 14, 20, 24, 28, 24, 20, 14, 8],
    [2, 0, 6, 0, 10, 0, 6, 0, 2],
    [0, 0, 2, 0, 6, 0, 2, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
};

// 棋子移动方向表
const ORTHO_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const DIAG_DIRS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

// 马的 8 个跳跃偏移：[dr, dc, legDr, legDc]
const KNIGHT_MOVES = [
  [-2, -1, -1, 0],
  [-2, 1, -1, 0],
  [2, -1, 1, 0],
  [2, 1, 1, 0],
  [-1, -2, 0, -1],
  [1, -2, 0, -1],
  [-1, 2, 0, 1],
  [1, 2, 0, 1],
];

// 从被攻击点反查敌马位置：[knightDr, knightDc, legDrFromTarget, legDcFromTarget]
const KNIGHT_ATTACKERS = [
  [-2, -1, -1, -1],
  [-2, 1, -1, 1],
  [2, -1, 1, -1],
  [2, 1, 1, 1],
  [-1, -2, -1, -1],
  [1, -2, 1, -1],
  [-1, 2, -1, 1],
  [1, 2, 1, 1],
];

const ELEPHANT_MOVES = [
  [-2, -2, -1, -1],
  [-2, 2, -1, 1],
  [2, -2, 1, -1],
  [2, 2, 1, 1],
];

export function oppositeSide(side) {
  return side === RED ? BLACK : RED;
}

export function pieceSide(piece) {
  return piece ? piece[0] : null;
}

export function pieceType(piece) {
  return piece ? piece[1] : null;
}

export function getPieceLabel(piece) {
  return piece ? PIECE_LABELS[piece] || '' : '';
}

export function isValidCoord(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

export function isInPalace(r, c, side) {
  if (c < 3 || c > 5) return false;
  return side === RED ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
}

export function isOnHomeSide(r, side) {
  return side === RED ? r >= 5 : r <= 4;
}

export function hasCrossedRiver(r, side) {
  return side === RED ? r <= 4 : r >= 5;
}

export function createEmptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export function createBoardFromList(pieces) {
  const board = createEmptyBoard();
  for (const item of pieces) {
    const { r, c, piece } = item;
    if (isValidCoord(r, c)) {
      board[r][c] = piece;
    }
  }
  return board;
}

export function createInitialBoard() {
  return [
    ['bR', 'bN', 'bB', 'bA', 'bK', 'bA', 'bB', 'bN', 'bR'],
    [null, null, null, null, null, null, null, null, null],
    [null, 'bC', null, null, null, null, null, 'bC', null],
    ['bP', null, 'bP', null, 'bP', null, 'bP', null, 'bP'],
    [null, null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null, null],
    ['rP', null, 'rP', null, 'rP', null, 'rP', null, 'rP'],
    [null, 'rC', null, null, null, null, null, 'rC', null],
    [null, null, null, null, null, null, null, null, null],
    ['rR', 'rN', 'rB', 'rA', 'rK', 'rA', 'rB', 'rN', 'rR'],
  ];
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function findKing(board, side) {
  const target = side === RED ? 'rK' : 'bK';
  const rStart = side === RED ? 7 : 0;
  const rEnd = side === RED ? 9 : 2;
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = 3; c <= 5; c++) {
      if (board[r][c] === target) return { r, c };
    }
  }
  // 兜底全盘查找（防止自定义残局测试）
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] === target) return { r, c };
    }
  }
  return null;
}

/**
 * 判断红帅与黑将是否在同一列且中间无任何棋子（将帅照面）
 */
export function areKingsFacing(board) {
  const rk = findKing(board, RED);
  const bk = findKing(board, BLACK);
  if (!rk || !bk || rk.c !== bk.c) return false;
  const c = rk.c;
  const minR = Math.min(rk.r, bk.r);
  const maxR = Math.max(rk.r, bk.r);
  for (let r = minR + 1; r < maxR; r++) {
    if (board[r][c] !== null) return false;
  }
  return true;
}

/**
 * 内部高速判断 side 方的帅/将是否被对方将军（从将帅位置向外反扫，O(1)）
 * 注：将帅直接照面也视为被对方老将攻击
 */
export function isInCheck(board, side) {
  const king = findKing(board, side);
  if (!king) return false;
  const opp = oppositeSide(side);
  const { r: kr, c: kc } = king;

  // 1. 四个直线方向：第 1 个子若是敌车（或竖线上的敌将）则将军；隔 1 个炮架后的第 2 个子若是敌炮则将军
  const oppR = `${opp}R`;
  const oppC = `${opp}C`;
  const oppK = `${opp}K`;

  for (const [dr, dc] of ORTHO_DIRS) {
    let nr = kr + dr;
    let nc = kc + dc;
    let screened = false;
    while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
      const p = board[nr][nc];
      if (p !== null) {
        if (!screened) {
          if (p === oppR) return true;
          if (dc === 0 && p === oppK) return true;
          screened = true;
        } else {
          if (p === oppC) return true;
          break;
        }
      }
      nr += dr;
      nc += dc;
    }
  }

  // 2. 敌马将军（需检查敌马对应的马腿为空）
  const oppN = `${opp}N`;
  for (const [kdr, kdc, ldr, ldc] of KNIGHT_ATTACKERS) {
    const nr = kr + kdr;
    const nc = kc + kdc;
    if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && board[nr][nc] === oppN) {
      if (board[kr + ldr][kc + ldc] === null) return true;
    }
  }

  // 3. 敌兵/卒将军
  const oppP = `${opp}P`;
  // 敌方前进方向打到我方老将：红帅受上方黑卒攻击 (kr - 1, kc)；黑将受下方红兵攻击 (kr + 1, kc)
  const pawnFrontR = side === RED ? kr - 1 : kr + 1;
  if (pawnFrontR >= 0 && pawnFrontR < ROWS && board[pawnFrontR][kc] === oppP) {
    return true;
  }
  // 敌兵已过河时可横向将军（老将始终在己方九宫，站在同行的敌兵必已过河）
  if (kc - 1 >= 0 && board[kr][kc - 1] === oppP && hasCrossedRiver(kr, opp)) {
    return true;
  }
  if (kc + 1 < COLS && board[kr][kc + 1] === oppP && hasCrossedRiver(kr, opp)) {
    return true;
  }

  return false;
}

/**
 * 生成单个棋子在 (r, c) 处的伪合法走法（不校验自杀/将帅照面）
 */
export function getPiecePseudoMoves(board, r, c) {
  const piece = board[r][c];
  if (!piece) return [];
  const side = piece[0];
  const type = piece[1];
  const moves = [];

  const pushIfTargetValid = (tr, tc) => {
    if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) return;
    const target = board[tr][tc];
    if (target === null || target[0] !== side) {
      moves.push({
        from: [r, c],
        to: [tr, tc],
        piece,
        captured: target,
      });
    }
  };

  if (type === 'K') {
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (isInPalace(nr, nc, side)) {
        pushIfTargetValid(nr, nc);
      }
    }
    return moves;
  }

  if (type === 'A') {
    for (const [dr, dc] of DIAG_DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (isInPalace(nr, nc, side)) {
        pushIfTargetValid(nr, nc);
      }
    }
    return moves;
  }

  if (type === 'B') {
    for (const [dr, dc, er, ec] of ELEPHANT_MOVES) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
      if (!isOnHomeSide(nr, side)) continue;
      if (board[r + er][c + ec] !== null) continue; // 塞象眼
      pushIfTargetValid(nr, nc);
    }
    return moves;
  }

  if (type === 'N') {
    for (const [dr, dc, lr, lc] of KNIGHT_MOVES) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
      if (board[r + lr][c + lc] !== null) continue; // 蹩马腿
      pushIfTargetValid(nr, nc);
    }
    return moves;
  }

  if (type === 'R') {
    for (const [dr, dc] of ORTHO_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
        const target = board[nr][nc];
        if (target === null) {
          moves.push({ from: [r, c], to: [nr, nc], piece, captured: null });
        } else {
          if (target[0] !== side) {
            moves.push({ from: [r, c], to: [nr, nc], piece, captured: target });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return moves;
  }

  if (type === 'C') {
    for (const [dr, dc] of ORTHO_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      let jumped = false;
      while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
        const target = board[nr][nc];
        if (!jumped) {
          if (target === null) {
            moves.push({ from: [r, c], to: [nr, nc], piece, captured: null });
          } else {
            jumped = true; // 遇到炮架
          }
        } else if (target !== null) {
          if (target[0] !== side) {
            moves.push({ from: [r, c], to: [nr, nc], piece, captured: target });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return moves;
  }

  if (type === 'P') {
    const forwardDr = side === RED ? -1 : 1;
    pushIfTargetValid(r + forwardDr, c);
    if (hasCrossedRiver(r, side)) {
      pushIfTargetValid(r, c - 1);
      pushIfTargetValid(r, c + 1);
    }
    return moves;
  }

  return moves;
}

/**
 * 生成 side 方全部伪合法走法
 */
export function getPseudoMoves(board, side) {
  const moves = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = board[r][c];
      if (p !== null && p[0] === side) {
        const pieceMoves = getPiecePseudoMoves(board, r, c);
        for (let i = 0; i < pieceMoves.length; i++) {
          moves.push(pieceMoves[i]);
        }
      }
    }
  }
  return moves;
}

/**
 * 纯函数不可变落子，返回新棋盘
 */
export function applyMove(board, move) {
  const next = cloneBoard(board);
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  next[tr][tc] = next[fr][fc];
  next[fr][fc] = null;
  return next;
}

/**
 * 校验某步伪合法走法是否合法（走完后己方未被将军且将帅不照面）
 */
function isPseudoMoveLegal(board, move, side) {
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const moved = board[fr][fc];
  const captured = board[tr][tc];
  board[tr][tc] = moved;
  board[fr][fc] = null;
  const illegal = isInCheck(board, side) || areKingsFacing(board);
  board[fr][fc] = moved;
  board[tr][tc] = captured;
  return !illegal;
}

/**
 * 生成 side 方所有严格合法走法（过滤自杀与将帅照面）
 */
export function getLegalMoves(board, side) {
  const pseudo = getPseudoMoves(board, side);
  const legal = [];
  // 使用局部可恢复原地校验避免反复 cloneBoard 带来的 GC 开销（调用结束后 board 完全不变）
  for (let i = 0; i < pseudo.length; i++) {
    const mv = pseudo[i];
    if (isPseudoMoveLegal(board, mv, side)) {
      legal.push(mv);
    }
  }
  return legal;
}

export function getLegalMovesForSquare(board, r, c, side) {
  const p = board[r]?.[c];
  if (!p || p[0] !== side) return [];
  const pseudo = getPiecePseudoMoves(board, r, c);
  const legal = [];
  for (let i = 0; i < pseudo.length; i++) {
    if (isPseudoMoveLegal(board, pseudo[i], side)) {
      legal.push(pseudo[i]);
    }
  }
  return legal;
}

/**
 * 局面状态：'playing' | 'check' | 'checkmate' | 'stalemate'
 */
export function getGameStatus(board, turn) {
  const inCheck = isInCheck(board, turn);
  const legal = getLegalMoves(board, turn);
  if (legal.length === 0) {
    return inCheck ? 'checkmate' : 'stalemate';
  }
  return inCheck ? 'check' : 'playing';
}

/**
 * 判断为什么某次点击是无效走法（给小学玩家友好提示）
 */
export function explainIllegalAttempt(board, from, to, side) {
  const [fr, fc] = from;
  const [tr, tc] = to;
  const piece = board[fr]?.[fc];
  if (!piece || piece[0] !== side) return '请先点击自己的棋子哦！';
  const type = piece[1];

  // 先检查是否属于伪合法但被将/照面过滤
  const pseudo = getPiecePseudoMoves(board, fr, fc);
  const matchedPseudo = pseudo.find((m) => m.to[0] === tr && m.to[1] === tc);
  if (matchedPseudo) {
    const next = applyMove(board, matchedPseudo);
    if (areKingsFacing(next)) {
      return '不能这样走哦！红帅和黑将会直接照面（将帅不能照面）！';
    }
    if (isInCheck(next, side)) {
      return '这样走会让老将处于被将军的危险中，快先保护帅府吧！';
    }
  }

  if (type === 'N') {
    const dr = tr - fr;
    const dc = tc - fc;
    if ((Math.abs(dr) === 2 && Math.abs(dc) === 1) || (Math.abs(dr) === 1 && Math.abs(dc) === 2)) {
      const lr = fr + (Math.abs(dr) === 2 ? Math.sign(dr) : 0);
      const lc = fc + (Math.abs(dc) === 2 ? Math.sign(dc) : 0);
      if (board[lr]?.[lc]) {
        return '这里被棋子「蹩马腿」啦！马走日字时，紧贴直格不能有棋子挡路哦！';
      }
    }
    return '马要走「日」字（先直走一格再斜走一格），点击绿色圆点就能跳过去！';
  }

  if (type === 'B') {
    const dr = tr - fr;
    const dc = tc - fc;
    if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
      if (!isOnHomeSide(tr, side)) {
        return '相/象不能过楚河汉界，只能守在自己半边哦！';
      }
      if (board[fr + dr / 2]?.[fc + dc / 2]) {
        return '中间有棋子「塞象眼」啦，飞不过去哦！';
      }
    }
    return '相/象只能走「田」字对角且不能过河！';
  }

  if (type === 'C') {
    if (fr === tr || fc === tc) {
      const target = board[tr]?.[tc];
      if (target && target[0] !== side) {
        return '炮吃子必须「隔山打子」——中间要恰好隔着 1 个棋子当炮架哦！';
      }
    }
    return '炮走直线，平时像车一样移动，吃子时必须隔 1 个炮架！';
  }

  if (type === 'P') {
    const forwardDr = side === RED ? -1 : 1;
    if ((tr - fr) * forwardDr < 0) {
      return '小兵/小卒勇往直前，永远不能后退哦！';
    }
    if (!hasCrossedRiver(fr, side) && tr === fr) {
      return '小兵还没过河，只能向前直走一格，过河以后才能左右横走！';
    }
  }

  if (type === 'K' || type === 'A') {
    if (!isInPalace(tr, tc, side)) {
      return '帅/将和仕/士只能在九宫格里面活动哦！';
    }
  }

  return '这一步不符合走法规则，可以点击亮起的绿色圆点落子哦！';
}

/**
 * 局面静态评估（从 side 视角返回分数，正数代表 side 占优）
 */
export function evaluateBoard(board, side) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    const row = board[r];
    for (let c = 0; c < COLS; c++) {
      const p = row[c];
      if (p === null) continue;
      const pSide = p[0];
      const pType = p[1];
      const pstRow = pSide === RED ? r : 9 - r;
      const val = PIECE_VALUES[pType] + PST_RED[pType][pstRow][c];
      if (pSide === RED) {
        score += val;
      } else {
        score -= val;
      }
    }
  }
  return side === RED ? score : -score;
}

const MATE_SCORE = 100000;

function scoreMoveOrder(move) {
  let s = 0;
  if (move.captured) {
    const victim = PIECE_VALUES[move.captured[1]] || 0;
    const attacker = PIECE_VALUES[move.piece[1]] || 0;
    s += 10000 + victim * 10 - attacker;
  }
  const pstRow = move.piece[0] === RED ? move.to[0] : 9 - move.to[0];
  const fromRow = move.piece[0] === RED ? move.from[0] : 9 - move.from[0];
  s += PST_RED[move.piece[1]][pstRow][move.to[1]] - PST_RED[move.piece[1]][fromRow][move.from[1]];
  return s;
}

function normalizeDifficulty(difficulty) {
  if (difficulty === 'easy' || difficulty === 1) return 1;
  if (difficulty === 'medium' || difficulty === 2) return 2;
  if (difficulty === 'hard' || difficulty === 3) return 3;
  return 2;
}

function quiesce(board, alpha, beta, side, qDepth, ctx) {
  const standPat = evaluateBoard(board, side);
  if (qDepth <= 0) return standPat;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const captures = getLegalMoves(board, side).filter((m) => m.captured !== null);
  if (captures.length === 0) return alpha;
  captures.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

  const opp = oppositeSide(side);
  for (let i = 0; i < captures.length; i++) {
    if (ctx.deadline && (i & 3) === 0 && Date.now() > ctx.deadline) {
      ctx.aborted = true;
      return alpha;
    }
    const mv = captures[i];
    const [fr, fc] = mv.from;
    const [tr, tc] = mv.to;
    const moved = board[fr][fc];
    const captured = board[tr][tc];
    board[tr][tc] = moved;
    board[fr][fc] = null;

    const score = -quiesce(board, -beta, -alpha, opp, qDepth - 1, ctx);

    board[fr][fc] = moved;
    board[tr][tc] = captured;

    if (ctx.aborted) return alpha;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function searchAlphaBeta(board, depth, alpha, beta, side, ctx) {
  if (ctx.deadline && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  if (depth === 0) {
    return quiesce(board, alpha, beta, side, ctx.qDepth || 0, ctx);
  }

  const moves = getLegalMoves(board, side);
  if (moves.length === 0) {
    // 象棋中将死和困毙皆判负
    return -MATE_SCORE - depth * 100;
  }

  if (depth >= 2) {
    moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));
  }

  const opp = oppositeSide(side);
  let best = -Infinity;

  for (let i = 0; i < moves.length; i++) {
    if (ctx.deadline && (i & 3) === 0 && Date.now() > ctx.deadline) {
      ctx.aborted = true;
      return best === -Infinity ? 0 : best;
    }
    const mv = moves[i];
    const [fr, fc] = mv.from;
    const [tr, tc] = mv.to;
    const moved = board[fr][fc];
    const captured = board[tr][tc];
    board[tr][tc] = moved;
    board[fr][fc] = null;

    const val = -searchAlphaBeta(board, depth - 1, -beta, -alpha, opp, ctx);

    board[fr][fc] = moved;
    board[tr][tc] = captured;

    if (ctx.aborted) return best === -Infinity ? 0 : best;
    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  return best === -Infinity ? evaluateBoard(board, side) : best;
}

/**
 * 检测某个格子的棋子在当前局面下是否可能被对方更便宜或无损吃掉（1 步粗筛，用于难度 1 避开低级送子）
 */
function maxImmediateRecaptureLoss(board, targetR, targetC, mySide) {
  const opp = oppositeSide(mySide);
  const myPiece = board[targetR][targetC];
  if (!myPiece) return 0;
  const myVal = PIECE_VALUES[myPiece[1]] || 0;
  const oppMoves = getLegalMoves(board, opp);
  let worst = 0;
  for (let i = 0; i < oppMoves.length; i++) {
    const om = oppMoves[i];
    if (om.to[0] === targetR && om.to[1] === targetC) {
      if (myVal > worst) worst = myVal;
    }
  }
  return worst;
}

/**
 * 选择 AI 落子（严格合法；3 个难度均能瞬间发现一步绝杀）
 * @param {Array<Array<string|null>>} board
 * @param {'r'|'b'} side
 * @param {1|2|3|'easy'|'medium'|'hard'} difficulty
 */
export function chooseAiMove(board, side, difficulty = 2) {
  const workBoard = cloneBoard(board);
  const legalMoves = getLegalMoves(workBoard, side);
  if (legalMoves.length === 0) return null;
  if (legalMoves.length === 1) return legalMoves[0];

  const level = normalizeDifficulty(difficulty);
  const opp = oppositeSide(side);

  // 所有难度先快速检查「一步绝杀（将死/困毙）」，绝不错过一步杀棋
  for (let i = 0; i < legalMoves.length; i++) {
    const mv = legalMoves[i];
    const [fr, fc] = mv.from;
    const [tr, tc] = mv.to;
    const moved = workBoard[fr][fc];
    const captured = workBoard[tr][tc];
    workBoard[tr][tc] = moved;
    workBoard[fr][fc] = null;
    const oppMoves = getLegalMoves(workBoard, opp);
    workBoard[fr][fc] = moved;
    workBoard[tr][tc] = captured;
    if (oppMoves.length === 0) {
      return mv;
    }
  }

  if (level === 1) {
    // 难度 1：入门萌新 — 偏好安全吃子与位置发展，避开明显白送大子，带适度随机性
    let bestScore = -Infinity;
    let bestMove = legalMoves[0];
    for (let i = 0; i < legalMoves.length; i++) {
      const mv = legalMoves[i];
      const [fr, fc] = mv.from;
      const [tr, tc] = mv.to;
      const moved = workBoard[fr][fc];
      const captured = workBoard[tr][tc];
      workBoard[tr][tc] = moved;
      workBoard[fr][fc] = null;

      let score = evaluateBoard(workBoard, side);
      if (captured) {
        score += (PIECE_VALUES[captured[1]] || 0) * 0.4;
      }
      if (isInCheck(workBoard, opp)) {
        score += 35;
      }
      const recaptureLoss = maxImmediateRecaptureLoss(workBoard, tr, tc, side);
      const gained = captured ? PIECE_VALUES[captured[1]] || 0 : 0;
      if (recaptureLoss > gained + 50) {
        score -= (recaptureLoss - gained) * 0.75;
      }
      // 轻度随机扰动，让入门对局更生动可胜
      score += (Math.random() - 0.5) * 48;

      workBoard[fr][fc] = moved;
      workBoard[tr][tc] = captured;

      if (score > bestScore) {
        bestScore = score;
        bestMove = mv;
      }
    }
    return bestMove;
  }

  // 难度 2（2-ply）与 难度 3（3-ply alpha-beta + 走法排序 + 120ms 预算保护）
  const depth = level === 3 ? 3 : 2;
  const deadline = level === 3 ? Date.now() + 120 : 0;
  legalMoves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

  let bestMove = legalMoves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (let i = 0; i < legalMoves.length; i++) {
    if (deadline && i > 0 && Date.now() > deadline) {
      break;
    }
    const mv = legalMoves[i];
    const [fr, fc] = mv.from;
    const [tr, tc] = mv.to;
    const moved = workBoard[fr][fc];
    const captured = workBoard[tr][tc];
    workBoard[tr][tc] = moved;
    workBoard[fr][fc] = null;

    const searchCtx = { deadline: i === 0 ? 0 : deadline, aborted: false, qDepth: level === 2 ? 2 : 1 };
    let val = -searchAlphaBeta(workBoard, depth - 1, -beta, -alpha, opp, searchCtx);
    // 将军微弱加分，使进攻更具象棋韵味
    if (!searchCtx.aborted && isInCheck(workBoard, opp) && Math.abs(val) < MATE_SCORE / 2) {
      val += 18;
    }

    workBoard[fr][fc] = moved;
    workBoard[tr][tc] = captured;

    if (searchCtx.aborted) break;
    if (val > bestScore) {
      bestScore = val;
      bestMove = mv;
    }
    if (val > alpha) {
      alpha = val;
    }
  }

  return bestMove;
}

const RED_FILES = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_FILES = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const RED_STEPS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const BLACK_STEPS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * 将一步走法格式化为中国象棋标准中文记谱（如「炮二平五」「马8进7」）
 */
export function formatXiangqiMove(board, move) {
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  const piece = move.piece || board[fr]?.[fc];
  if (!piece) return '';
  const side = piece[0];
  const type = piece[1];
  const label = getPieceLabel(piece);
  const files = side === RED ? RED_FILES : BLACK_FILES;
  const steps = side === RED ? RED_STEPS : BLACK_STEPS;
  const fromFile = files[fc];
  const toFile = files[tc];

  if (fr === tr) {
    return `${label}${fromFile}平${toFile}`;
  }
  const movingForward = side === RED ? tr < fr : tr > fr;
  const dirChar = movingForward ? '进' : '退';
  // 直线棋子（车、炮、兵、帅）用进退步数，斜线棋子（马、象、士）用目标路数
  const isLinear = type === 'R' || type === 'C' || type === 'P' || type === 'K';
  const dest = isLinear ? steps[Math.abs(tr - fr)] : toFile;
  return `${label}${fromFile}${dirChar}${dest}`;
}

export function countMaterial(board) {
  let red = 0;
  let black = 0;
  let redCount = 0;
  let blackCount = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      const val = p[1] === 'K' ? 0 : PIECE_VALUES[p[1]] || 0;
      if (p[0] === RED) {
        red += val;
        redCount++;
      } else {
        black += val;
        blackCount++;
      }
    }
  }
  return { red, black, redCount, blackCount };
}

/**
 * 清洗并规范化本地保存进度
 */
export function sanitizeProgress(raw, totalLessons = 8) {
  const total = typeof totalLessons === 'number' && totalLessons > 0 ? Math.floor(totalLessons) : 8;
  const fallback = {
    completedLessons: [],
    aiWins: 0,
    localGames: 0,
    bestDifficulty: 1,
    muted: false,
  };
  if (!raw || typeof raw !== 'object') return fallback;

  const completedSet = new Set();
  if (Array.isArray(raw.completedLessons)) {
    for (const id of raw.completedLessons) {
      const n = Number(id);
      if (Number.isInteger(n) && n >= 1 && n <= total) {
        completedSet.add(n);
      }
    }
  }

  const aiWins = typeof raw.aiWins === 'number' && Number.isFinite(raw.aiWins) && raw.aiWins >= 0
    ? Math.floor(raw.aiWins)
    : 0;
  const localGames = typeof raw.localGames === 'number' && Number.isFinite(raw.localGames) && raw.localGames >= 0
    ? Math.floor(raw.localGames)
    : 0;
  const bestDifficulty = [1, 2, 3].includes(raw.bestDifficulty) ? raw.bestDifficulty : 1;
  const muted = Boolean(raw.muted);

  return {
    completedLessons: [...completedSet].sort((a, b) => a - b),
    aiWins,
    localGames,
    bestDifficulty,
    muted,
  };
}
