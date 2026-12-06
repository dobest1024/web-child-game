// 中国象棋大师 (xiangqi-master) — 檀木画布渲染与教学/对战交互控制器
import {
  COLS,
  ROWS,
  RED,
  BLACK,
  PIECE_RULES,
  createInitialBoard,
  cloneBoard,
  oppositeSide,
  getPieceLabel,
  findKing,
  isInCheck,
  getLegalMoves,
  getLegalMovesForSquare,
  applyMove,
  getGameStatus,
  chooseAiMove,
  explainIllegalAttempt,
  formatXiangqiMove,
  countMaterial,
  sanitizeProgress,
} from './engine.js';
import { LESSONS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:xiangqi-master';

// 画布逻辑尺寸（9:10 黄金比例，含周边留白与路数标记）
const CANVAS_W = 540;
const CANVAS_H = 600;
const MARGIN_X = 46;
const MARGIN_Y = 56;
const CELL_W = (CANVAS_W - MARGIN_X * 2) / (COLS - 1); // 56
const CELL_H = (CANVAS_H - MARGIN_Y * 2) / (ROWS - 1); // ~54.22
const PIECE_RADIUS = Math.min(CELL_W, CELL_H) * 0.43;

const RED_NUM_LABELS = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_NUM_LABELS = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];

const STAR_POINTS = [
  [2, 1], [2, 7],
  [7, 1], [7, 7],
  [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
  [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
];

const DIFF_NAMES = {
  1: '入门萌新',
  2: '进阶棋手',
  3: '聪明大师',
};

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

// DOM 元素缓存
const el = {
  canvas: document.getElementById('board-canvas'),
  progressBadge: document.getElementById('progress-badge'),
  winsBadge: document.getElementById('wins-badge'),
  btnMute: document.getElementById('btn-mute'),
  tabLessons: document.getElementById('tab-lessons'),
  tabBattle: document.getElementById('tab-battle'),
  turnDisc: document.getElementById('turn-disc'),
  turnText: document.getElementById('turn-text'),
  checkPill: document.getElementById('check-pill'),
  stepBadge: document.getElementById('step-badge'),
  btnUndo: document.getElementById('btn-undo'),
  btnHint: document.getElementById('btn-hint'),
  btnRestart: document.getElementById('btn-restart'),
  btnSpeak: document.getElementById('btn-speak'),
  lessonPanel: document.getElementById('lesson-panel'),
  lessonGrid: document.getElementById('lesson-grid'),
  lessonCategory: document.getElementById('lesson-category'),
  lessonBudget: document.getElementById('lesson-budget'),
  lessonTitle: document.getElementById('lesson-title'),
  lessonGoal: document.getElementById('lesson-goal'),
  lessonFeedback: document.getElementById('lesson-feedback'),
  explainCard: document.getElementById('explain-card'),
  explainText: document.getElementById('explain-text'),
  btnNextLesson: document.getElementById('btn-next-lesson'),
  btnGoBattle: document.getElementById('btn-go-battle'),
  battlePanel: document.getElementById('battle-panel'),
  btnVsAi: document.getElementById('btn-vs-ai'),
  btnVsLocal: document.getElementById('btn-vs-local'),
  difficultyBlock: document.getElementById('difficulty-block'),
  cardRed: document.getElementById('card-red'),
  cardBlack: document.getElementById('card-black'),
  redName: document.getElementById('red-name'),
  blackName: document.getElementById('black-name'),
  redCount: document.getElementById('red-count'),
  blackCount: document.getElementById('black-count'),
  redCaptured: document.getElementById('red-captured'),
  blackCaptured: document.getElementById('black-captured'),
  battleFeedback: document.getElementById('battle-feedback'),
  moveCountLabel: document.getElementById('move-count-label'),
  moveLog: document.getElementById('move-log'),
  cheatList: document.getElementById('cheat-list'),
  resultModal: document.getElementById('result-modal'),
  modalClose: document.getElementById('modal-close'),
  modalEmblem: document.getElementById('modal-emblem'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnModalLessons: document.getElementById('btn-modal-lessons'),
};

const ctx = el.canvas.getContext('2d');

// 持久化进度
function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return sanitizeProgress(raw ? JSON.parse(raw) : null, LESSONS.length);
  } catch {
    return sanitizeProgress(null, LESSONS.length);
  }
}

function saveProgress(prog) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
  } catch {
    // 忽略隐私模式存储限制
  }
}

// 核心状态
const state = {
  mode: 'lessons', // 'lessons' | 'battle'
  progress: loadProgress(),
  lessonIndex: 0,
  battleType: 'ai', // 'ai' | 'local'
  difficulty: 2,
  board: createInitialBoard(),
  turn: RED,
  selected: null, // [r, c] | null
  legalMovesForSelected: [],
  lastMove: null, // { from, to, piece, captured }
  hintMove: null, // { from, to } | null
  history: [], // 悔棋栈
  moveRecords: [], // 对战棋谱记录
  capturedByRed: [],
  capturedByBlack: [],
  redMovesInLesson: 0,
  lessonSolved: false,
  gameOver: false,
  winner: null, // RED | BLACK | null
  aiThinking: false,
  aiTimer: null,
  sessionToken: 0, // 防止切换关卡/模式时旧异步回调串味
  // 动画与视觉状态
  anim: null, // { piece, from, to, start, duration }
  illegalFlash: null, // { r, c, until }
  cursor: [7, 4],
  keyboardActive: false,
  rafId: null,
};

sound.setMuted(state.progress.muted);

// 坐标转换工具
function boardToCanvas(r, c) {
  return {
    x: MARGIN_X + c * CELL_W,
    y: MARGIN_Y + r * CELL_H,
  };
}

function clientToBoard(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  const lx = ((clientX - rect.left) / rect.width) * CANVAS_W;
  const ly = ((clientY - rect.top) / rect.height) * CANVAS_H;
  const c = Math.round((lx - MARGIN_X) / CELL_W);
  const r = Math.round((ly - MARGIN_Y) / CELL_H);
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  const center = boardToCanvas(r, c);
  const dist = Math.hypot(lx - center.x, ly - center.y);
  if (dist > Math.max(CELL_W, CELL_H) * 0.56) return null;
  return [r, c];
}

// 预渲染静物棋盘底图（含檀木纹理、九宫斜线、楚河汉界与星花），大幅提升渲染速度与质感
let cachedBoardBg = null;

function buildBoardBackground() {
  const off = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  off.width = CANVAS_W * dpr;
  off.height = CANVAS_H * dpr;
  const g = off.getContext('2d');
  g.scale(dpr, dpr);

  // 暖木渐变底色
  const grad = g.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  grad.addColorStop(0, '#f2d39c');
  grad.addColorStop(0.5, '#e8be7d');
  grad.addColorStop(1, '#d9a45b');
  g.fillStyle = grad;
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // 细腻自然木纹（确定性波形，无闪烁）
  g.save();
  g.strokeStyle = 'rgba(130, 74, 28, 0.065)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 38; i++) {
    const baseY = (i + 0.5) * (CANVAS_H / 38);
    g.beginPath();
    for (let x = 0; x <= CANVAS_W; x += 24) {
      const wave = Math.sin(x * 0.014 + i * 0.7) * 3.2 + Math.cos(x * 0.031 - i * 0.35) * 1.4;
      if (x === 0) g.moveTo(x, baseY + wave);
      else g.lineTo(x, baseY + wave);
    }
    g.stroke();
  }
  g.restore();

  // 柔和暗角质感
  const vig = g.createRadialGradient(
    CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.25,
    CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.72,
  );
  vig.addColorStop(0, 'rgba(255, 245, 224, 0.14)');
  vig.addColorStop(1, 'rgba(92, 47, 16, 0.14)');
  g.fillStyle = vig;
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const left = MARGIN_X;
  const right = MARGIN_X + (COLS - 1) * CELL_W;
  const top = MARGIN_Y;
  const bottom = MARGIN_Y + (ROWS - 1) * CELL_H;
  const riverTop = MARGIN_Y + 4 * CELL_H;
  const riverBottom = MARGIN_Y + 5 * CELL_H;

  // 外双边框
  g.strokeStyle = '#5c3317';
  g.lineWidth = 3;
  g.strokeRect(left - 7, top - 7, right - left + 14, bottom - top + 14);
  g.lineWidth = 1.5;
  g.strokeRect(left, top, right - left, bottom - top);

  // 10 条横线
  g.strokeStyle = '#5c3317';
  g.lineWidth = 1.35;
  for (let r = 0; r < ROWS; r++) {
    const y = MARGIN_Y + r * CELL_H;
    g.beginPath();
    g.moveTo(left, y);
    g.lineTo(right, y);
    g.stroke();
  }

  // 9 条竖线（中间 7 条在楚河汉界处断开）
  for (let c = 0; c < COLS; c++) {
    const x = MARGIN_X + c * CELL_W;
    if (c === 0 || c === COLS - 1) {
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, bottom);
      g.stroke();
    } else {
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, riverTop);
      g.moveTo(x, riverBottom);
      g.lineTo(x, bottom);
      g.stroke();
    }
  }

  // 上下九宫斜线
  const drawDiag = (r1, c1, r2, c2) => {
    const p1 = boardToCanvas(r1, c1);
    const p2 = boardToCanvas(r2, c2);
    g.beginPath();
    g.moveTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.stroke();
  };
  drawDiag(0, 3, 2, 5);
  drawDiag(0, 5, 2, 3);
  drawDiag(7, 3, 9, 5);
  drawDiag(7, 5, 9, 3);

  // 炮位 / 兵位十字星花
  const gap = 4.5;
  const arm = 9;
  g.lineWidth = 1.35;
  for (const [r, c] of STAR_POINTS) {
    const { x, y } = boardToCanvas(r, c);
    const drawCorner = (sx, sy) => {
      g.beginPath();
      g.moveTo(x + sx * (gap + arm), y + sy * gap);
      g.lineTo(x + sx * gap, y + sy * gap);
      g.lineTo(x + sx * gap, y + sy * (gap + arm));
      g.stroke();
    };
    if (c > 0) {
      drawCorner(-1, -1);
      drawCorner(-1, 1);
    }
    if (c < COLS - 1) {
      drawCorner(1, -1);
      drawCorner(1, 1);
    }
  }

  // 楚河 · 汉界书法题字
  const riverMidY = (riverTop + riverBottom) / 2;
  g.save();
  g.fillStyle = 'rgba(92, 47, 16, 0.72)';
  g.font = 'bold 28px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "SimSun", Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('楚  河', left + (right - left) * 0.27, riverMidY + 1);
  g.fillText('汉  界', left + (right - left) * 0.73, riverMidY + 1);
  g.restore();

  // 顶部与底部传统路数坐标
  g.save();
  g.fillStyle = 'rgba(92, 47, 16, 0.72)';
  g.font = '700 12px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let c = 0; c < COLS; c++) {
    const x = MARGIN_X + c * CELL_W;
    g.fillText(BLACK_NUM_LABELS[c], x, top - 38);
    g.fillText(RED_NUM_LABELS[c], x, bottom + 38);
  }
  g.restore();

  cachedBoardBg = off;
}

function setupCanvasDpr() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  el.canvas.width = CANVAS_W * dpr;
  el.canvas.height = CANVAS_H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildBoardBackground();
}

// 绘制立体雕刻木质棋子
function drawPiece(piece, x, y, options = {}) {
  const { selected = false, scale = 1, checked = false, pulse = 0 } = options;
  const isRed = piece[0] === RED;
  const label = getPieceLabel(piece);
  const r = PIECE_RADIUS * scale;

  ctx.save();
  ctx.translate(x, y);

  // 被将军时的红光脉冲光环
  if (checked) {
    const auraR = r + 5 + pulse * 4;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(220, 38, 38, ${0.24 + pulse * 0.16})`;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();
  }

  // 选中金环
  if (selected) {
    ctx.beginPath();
    ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#d97706';
    ctx.stroke();
  }

  // 棋子底部阴影（选中略微抬起）
  const lift = selected ? 3.5 : 0;
  ctx.beginPath();
  ctx.arc(0, 3.5 + lift * 0.6, r, 0, Math.PI * 2);
  ctx.fillStyle = selected ? 'rgba(56, 26, 8, 0.36)' : 'rgba(56, 26, 8, 0.28)';
  ctx.fill();

  ctx.translate(0, -lift);

  // 棋子外缘立体木边
  const rimGrad = ctx.createLinearGradient(-r, -r, r, r);
  rimGrad.addColorStop(0, '#f4d9a6');
  rimGrad.addColorStop(0.55, '#d6a461');
  rimGrad.addColorStop(1, '#8c5525');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = rimGrad;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#6f3e19';
  ctx.stroke();

  // 棋面象牙木内圆
  const faceR = r * 0.88;
  const faceGrad = ctx.createRadialGradient(-faceR * 0.32, -faceR * 0.35, faceR * 0.1, 0, 0, faceR);
  faceGrad.addColorStop(0, '#fffcf3');
  faceGrad.addColorStop(0.68, '#f9e6c1');
  faceGrad.addColorStop(1, '#e6c289');
  ctx.beginPath();
  ctx.arc(0, 0, faceR, 0, Math.PI * 2);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // 双圈雕刻凹线
  const ink = isRed ? '#b91c1c' : '#18242c';
  ctx.beginPath();
  ctx.arc(0, 0, faceR * 0.87, 0, Math.PI * 2);
  ctx.lineWidth = 1.65;
  ctx.strokeStyle = ink;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, faceR * 0.77, 0, Math.PI * 2);
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = isRed ? 'rgba(185, 28, 28, 0.42)' : 'rgba(24, 36, 44, 0.36)';
  ctx.stroke();

  // 书法楷体棋字（带轻微雕刻浮雕投影）
  ctx.font = `900 ${Math.round(r * 1.08)}px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "SimSun", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.fillText(label, 0.7, 1.4);
  ctx.fillStyle = ink;
  ctx.fillText(label, 0, 0.5);

  // 被将军角标
  if (checked) {
    ctx.beginPath();
    ctx.arc(r * 0.72, -r * 0.72, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('将', r * 0.72, -r * 0.72 + 0.5);
  }

  ctx.restore();
}

// 绘制柔和走子轨迹或提示箭头
function drawArrow(from, to, style = 'trail', pulse = 0) {
  const p1 = boardToCanvas(from[0], from[1]);
  const p2 = boardToCanvas(to[0], to[1]);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const ux = dx / len;
  const uy = dy / len;
  const startOffset = style === 'hint' ? PIECE_RADIUS * 0.55 : PIECE_RADIUS * 0.35;
  const endOffset = style === 'hint' ? PIECE_RADIUS * 0.62 : PIECE_RADIUS * 0.55;
  const sx = p1.x + ux * startOffset;
  const sy = p1.y + uy * startOffset;
  const ex = p2.x - ux * endOffset;
  const ey = p2.y - uy * endOffset;

  ctx.save();
  if (style === 'hint') {
    ctx.strokeStyle = `rgba(217, 119, 6, ${0.78 + pulse * 0.2})`;
    ctx.fillStyle = `rgba(217, 119, 6, ${0.85 + pulse * 0.15})`;
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.setLineDash([8, 6]);
  } else {
    ctx.strokeStyle = 'rgba(180, 118, 30, 0.42)';
    ctx.fillStyle = 'rgba(180, 118, 30, 0.52)';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
  }

  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);

  // 箭头头部
  const headLen = style === 'hint' ? 14 : 10;
  const angle = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(ex + ux * 4, ey + uy * 4);
  ctx.lineTo(ex - headLen * Math.cos(angle - Math.PI / 6), ey - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(ex - headLen * Math.cos(angle + Math.PI / 6), ey - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();

  if (style === 'hint') {
    // 起点与终点发光提示圈
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, PIECE_RADIUS + 4 + pulse * 2.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(p2.x, p2.y, PIECE_RADIUS * 0.85 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCornerBrackets(r, c, color = '#b45309') {
  const { x, y } = boardToCanvas(r, c);
  const d = PIECE_RADIUS * 0.98;
  const arm = 7;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  const corners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (const [sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + sx * d, y + sy * (d - arm));
    ctx.lineTo(x + sx * d, y + sy * d);
    ctx.lineTo(x + sx * (d - arm), y + sy * d);
    ctx.stroke();
  }
  ctx.restore();
}

function renderBoard(now = performance.now()) {
  if (!cachedBoardBg) buildBoardBackground();
  ctx.drawImage(cachedBoardBg, 0, 0, CANVAS_W, CANVAS_H);

  const pulse = prefersReducedMotion() ? 0.5 : (Math.sin(now * 0.0065) + 1) * 0.5;

  // 1. 上一步标记与柔光轨迹箭头
  if (state.lastMove) {
    drawCornerBrackets(state.lastMove.from[0], state.lastMove.from[1], 'rgba(180, 118, 30, 0.72)');
    drawCornerBrackets(state.lastMove.to[0], state.lastMove.to[1], '#b45309');
    drawArrow(state.lastMove.from, state.lastMove.to, 'trail', pulse);
  }

  // 2. 键盘焦点光标
  if (state.keyboardActive && state.cursor) {
    const { x, y } = boardToCanvas(state.cursor[0], state.cursor[1]);
    ctx.save();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x - PIECE_RADIUS - 3, y - PIECE_RADIUS - 3, (PIECE_RADIUS + 3) * 2, (PIECE_RADIUS + 3) * 2);
    ctx.restore();
  }

  // 3. 棋子绘制（跳过正在滑动动画中的目标格）
  const redChecked = isInCheck(state.board, RED);
  const blackChecked = isInCheck(state.board, BLACK);
  const redKingPos = redChecked ? findKing(state.board, RED) : null;
  const blackKingPos = blackChecked ? findKing(state.board, BLACK) : null;

  let animActive = false;
  let animPos = null;
  if (state.anim) {
    const t = Math.min(1, (now - state.anim.start) / state.anim.duration);
    if (t < 1) {
      animActive = true;
      const ease = 1 - Math.pow(1 - t, 3);
      const p1 = boardToCanvas(state.anim.from[0], state.anim.from[1]);
      const p2 = boardToCanvas(state.anim.to[0], state.anim.to[1]);
      animPos = {
        x: p1.x + (p2.x - p1.x) * ease,
        y: p1.y + (p2.y - p1.y) * ease,
      };
    } else {
      state.anim = null;
    }
  }

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = state.board[r][c];
      if (!piece) continue;
      if (animActive && state.anim.to[0] === r && state.anim.to[1] === c) continue;
      const { x, y } = boardToCanvas(r, c);
      const isSelected = Boolean(state.selected && state.selected[0] === r && state.selected[1] === c);
      const isChecked =
        Boolean(redKingPos && redKingPos.r === r && redKingPos.c === c) ||
        Boolean(blackKingPos && blackKingPos.r === r && blackKingPos.c === c);
      drawPiece(piece, x, y, {
        selected: isSelected,
        scale: isSelected ? 1.07 : 1,
        checked: isChecked,
        pulse,
      });
    }
  }

  // 绘制滑动中的棋子（置顶）
  if (animActive && animPos) {
    drawPiece(state.anim.piece, animPos.x, animPos.y, { scale: 1.06 });
  }

  // 4. 选中棋子的所有合法落点（绿色发光圆点 / 吃子标靶环）
  if (state.selected && state.legalMovesForSelected.length > 0) {
    for (const mv of state.legalMovesForSelected) {
      const [tr, tc] = mv.to;
      const { x, y } = boardToCanvas(tr, tc);
      const hasEnemy = state.board[tr][tc] !== null;
      ctx.save();
      if (hasEnemy) {
        // 吃子靶心环
        ctx.beginPath();
        ctx.arc(x, y, PIECE_RADIUS + 3.5, 0, Math.PI * 2);
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#16a34a';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, PIECE_RADIUS + 3.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(22, 163, 74, 0.16)';
        ctx.fill();
      } else {
        // 空格发光绿点
        ctx.beginPath();
        ctx.arc(x, y, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(22, 163, 74, 0.24)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = '#15803d';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#dcfce7';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 5. 提示金色箭头（置于棋子之上便于看清）
  if (state.hintMove) {
    drawArrow(state.hintMove.from, state.hintMove.to, 'hint', pulse);
  }

  // 6. 非法落点短暂红色叉号提醒
  let flashActive = false;
  if (state.illegalFlash && now < state.illegalFlash.until) {
    flashActive = true;
    const { x, y } = boardToCanvas(state.illegalFlash.r, state.illegalFlash.c);
    ctx.save();
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 10);
    ctx.lineTo(x + 10, y + 10);
    ctx.moveTo(x + 10, y - 10);
    ctx.lineTo(x - 10, y + 10);
    ctx.stroke();
    ctx.restore();
  } else {
    state.illegalFlash = null;
  }

  const needsLoop = animActive || flashActive || (!prefersReducedMotion() && (Boolean(state.hintMove) || redChecked || blackChecked));
  if (needsLoop) {
    state.rafId = requestAnimationFrame(renderBoard);
  } else {
    state.rafId = null;
  }
}

function scheduleRender() {
  if (state.rafId !== null) cancelAnimationFrame(state.rafId);
  state.rafId = requestAnimationFrame(renderBoard);
}

// 清理异步 AI 定时器
function clearPendingAi() {
  if (state.aiTimer !== null) {
    clearTimeout(state.aiTimer);
    state.aiTimer = null;
  }
  state.aiThinking = false;
}

// 更新反馈栏
function setFeedback(text, tone = 'normal') {
  const box = state.mode === 'lessons' ? el.lessonFeedback : el.battleFeedback;
  box.textContent = text;
  box.className = 'feedback-box';
  if (tone === 'warn') box.classList.add('warn');
  if (tone === 'success') box.classList.add('success');
}

// 渲染顶部进度统计与按钮状态
function updateHeaderAndControls() {
  el.progressBadge.textContent = `🎓 ${state.progress.completedLessons.length} / ${LESSONS.length} 关`;
  el.winsBadge.textContent = `🏆 ${state.progress.aiWins} 胜`;
  el.btnMute.textContent = sound.muted ? '🔇 静音' : '🔊 声音';
  el.btnUndo.disabled = state.history.length === 0 || state.aiThinking;

  // 状态条
  const isRedTurn = state.turn === RED;
  el.turnDisc.textContent = isRedTurn ? '帅' : '将';
  el.turnDisc.classList.toggle('black', !isRedTurn);

  if (state.mode === 'lessons') {
    const lesson = LESSONS[state.lessonIndex];
    if (state.lessonSolved) {
      el.turnText.textContent = '🎉 本关已通关！';
    } else if (state.aiThinking) {
      el.turnText.textContent = '黑方应招中...';
    } else {
      el.turnText.textContent = '红方出手 · 破解残局';
    }
    el.stepBadge.textContent = `已走 ${state.redMovesInLesson} / ${lesson.maxMoves} 步`;
  } else {
    if (state.gameOver) {
      el.turnText.textContent = state.winner === RED ? '🏆 红方获胜' : '🏆 黑方获胜';
    } else if (state.aiThinking) {
      el.turnText.textContent = `🤖 黑方（${DIFF_NAMES[state.difficulty]}）思考中...`;
    } else {
      el.turnText.textContent = isRedTurn ? '轮到红方出手' : '轮到黑方出手';
    }
    const round = Math.floor(state.moveRecords.length / 2) + 1;
    el.stepBadge.textContent = `第 ${round} 回合`;
  }

  const inCheck = !state.gameOver && isInCheck(state.board, state.turn);
  el.checkPill.hidden = !inCheck;
}

// 渲染 8 关目录（全部开放点击）
function renderLessonGrid() {
  el.lessonGrid.innerHTML = '';
  const solvedSet = new Set(state.progress.completedLessons);

  LESSONS.forEach((lesson, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lesson-pill';
    if (idx === state.lessonIndex) btn.classList.add('active');
    if (solvedSet.has(lesson.id)) btn.classList.add('solved');
    btn.setAttribute('aria-current', idx === state.lessonIndex ? 'true' : 'false');

    const label = document.createElement('span');
    label.className = 'lesson-pill-label';
    label.textContent = `${lesson.id}. ${lesson.shortTitle}`;

    const mark = document.createElement('span');
    mark.className = 'lesson-pill-mark';
    mark.textContent = solvedSet.has(lesson.id) ? '✓' : '';

    btn.append(label, mark);
    btn.addEventListener('click', () => {
      sound.playSelect();
      loadLesson(idx, true);
    });
    el.lessonGrid.appendChild(btn);
  });
}

// 渲染对战面板数据
function updateBattlePanel() {
  el.btnVsAi.classList.toggle('active', state.battleType === 'ai');
  el.btnVsLocal.classList.toggle('active', state.battleType === 'local');
  el.difficultyBlock.hidden = state.battleType !== 'ai';

  document.querySelectorAll('#difficulty-block [data-diff]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.diff) === state.difficulty);
  });

  el.redName.textContent = state.battleType === 'ai' ? '红方 · 小棋手' : '红方 · 玩家一';
  el.blackName.textContent =
    state.battleType === 'ai' ? `黑方 · ${DIFF_NAMES[state.difficulty]}` : '黑方 · 玩家二';

  const mat = countMaterial(state.board);
  el.redCount.textContent = `剩余 ${mat.redCount} 子`;
  el.blackCount.textContent = `剩余 ${mat.blackCount} 子`;

  el.cardRed.classList.toggle('active', !state.gameOver && state.turn === RED);
  el.cardBlack.classList.toggle('active', !state.gameOver && state.turn === BLACK);

  // 吃子展示
  const renderCaptured = (container, pieces) => {
    container.innerHTML = '';
    for (const p of pieces) {
      const span = document.createElement('span');
      span.className = `cap-chip ${p[0] === RED ? 'red' : 'black'}`;
      span.textContent = getPieceLabel(p);
      container.appendChild(span);
    }
  };
  renderCaptured(el.redCaptured, state.capturedByRed);
  renderCaptured(el.blackCaptured, state.capturedByBlack);

  // 棋谱记录
  el.moveCountLabel.textContent = `共 ${state.moveRecords.length} 步`;
  el.moveLog.innerHTML = '';
  state.moveRecords.forEach((rec, i) => {
    const li = document.createElement('li');
    li.className = `move-log-item ${rec.side === RED ? 'red-mv' : 'black-mv'}`;
    const num = Math.floor(i / 2) + 1;
    li.textContent = rec.side === RED ? `${num}. ${rec.text}` : `${rec.text}`;
    el.moveLog.appendChild(li);
  });
  el.moveLog.scrollTop = el.moveLog.scrollHeight;
}

// 渲染棋子口诀速查卡
function renderCheatSheet() {
  el.cheatList.innerHTML = '';
  for (const item of PIECE_RULES) {
    const row = document.createElement('div');
    row.className = 'cheat-item';

    const badges = document.createElement('div');
    badges.className = 'cheat-badges';
    const redTok = document.createElement('span');
    redTok.className = 'cheat-token red';
    redTok.textContent = item.red;
    const blackTok = document.createElement('span');
    blackTok.className = 'cheat-token black';
    blackTok.textContent = item.black;
    badges.append(redTok, blackTok);

    const text = document.createElement('span');
    text.className = 'cheat-rhyme';
    text.textContent = item.rhyme;

    row.append(badges, text);
    el.cheatList.appendChild(row);
  }
}

// 切换模式
function switchMode(newMode, announce = true) {
  clearPendingAi();
  state.sessionToken++;
  state.mode = newMode;
  el.resultModal.hidden = true;

  el.tabLessons.classList.toggle('active', newMode === 'lessons');
  el.tabLessons.setAttribute('aria-selected', newMode === 'lessons' ? 'true' : 'false');
  el.tabBattle.classList.toggle('active', newMode === 'battle');
  el.tabBattle.setAttribute('aria-selected', newMode === 'battle' ? 'true' : 'false');

  el.lessonPanel.hidden = newMode !== 'lessons';
  el.battlePanel.hidden = newMode !== 'battle';

  if (newMode === 'lessons') {
    loadLesson(state.lessonIndex, announce);
  } else {
    startBattleGame(announce);
  }
}

// 加载指定教学关卡
function loadLesson(index, announce = false) {
  clearPendingAi();
  state.sessionToken++;
  state.lessonIndex = Math.max(0, Math.min(LESSONS.length - 1, index));
  const lesson = LESSONS[state.lessonIndex];

  state.board = lesson.createBoard();
  state.turn = lesson.setup.turn || RED;
  state.selected = null;
  state.legalMovesForSelected = [];
  state.lastMove = null;
  state.hintMove = null;
  state.history = [];
  state.redMovesInLesson = 0;
  state.lessonSolved = false;
  state.gameOver = false;
  state.winner = null;
  state.anim = null;
  state.cursor = lesson.hintMove ? [...lesson.hintMove.from] : [7, 4];

  el.lessonCategory.textContent = lesson.category;
  el.lessonBudget.textContent = `目标：${lesson.maxMoves} 步通关`;
  el.lessonTitle.textContent = lesson.title;
  el.lessonGoal.textContent = lesson.goal;
  el.explainCard.hidden = true;

  setFeedback('点击红方棋子查看绿色合法落点，完成本关目标吧！');
  renderLessonGrid();
  updateHeaderAndControls();
  scheduleRender();

  if (announce) {
    sound.speak(lesson.voiceKey, `${lesson.title}。${lesson.goal}`);
  }
}

// 开启新对战局
function startBattleGame(announce = false) {
  clearPendingAi();
  state.sessionToken++;
  state.board = createInitialBoard();
  state.turn = RED;
  state.selected = null;
  state.legalMovesForSelected = [];
  state.lastMove = null;
  state.hintMove = null;
  state.history = [];
  state.moveRecords = [];
  state.capturedByRed = [];
  state.capturedByBlack = [];
  state.gameOver = false;
  state.winner = null;
  state.anim = null;
  state.cursor = [7, 7];
  el.resultModal.hidden = true;

  const intro = state.battleType === 'ai'
    ? `红方先手！挑战「${DIFF_NAMES[state.difficulty]}」电脑棋手，试试炮二平五吧！`
    : '双人同屏对战开始！红方先走，黑方后走，请轮流落子！';
  setFeedback(intro);

  updateBattlePanel();
  updateHeaderAndControls();
  scheduleRender();

  if (announce) {
    sound.speak('battle_start');
  }
}

// 保存当前状态到悔棋栈
function pushHistory() {
  state.history.push({
    board: cloneBoard(state.board),
    turn: state.turn,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    redMovesInLesson: state.redMovesInLesson,
    lessonSolved: state.lessonSolved,
    moveRecords: state.moveRecords.slice(),
    capturedByRed: state.capturedByRed.slice(),
    capturedByBlack: state.capturedByBlack.slice(),
  });
}

// 执行一步合法走法（教学 & 对战共用核心）
function executeMove(move, isAiMove = false) {
  const prevBoard = state.board;
  const notation = formatXiangqiMove(prevBoard, move);
  const movingSide = move.piece[0];

  if (!isAiMove) {
    pushHistory();
  }

  state.board = applyMove(prevBoard, move);
  state.lastMove = move;
  state.selected = null;
  state.legalMovesForSelected = [];
  state.hintMove = null;
  state.cursor = [...move.to];

  if (!prefersReducedMotion()) {
    state.anim = {
      piece: move.piece,
      from: [...move.from],
      to: [...move.to],
      start: performance.now(),
      duration: 185,
    };
  }

  if (state.mode === 'battle') {
    state.moveRecords.push({ side: movingSide, text: notation });
    if (move.captured) {
      if (movingSide === RED) state.capturedByRed.push(move.captured);
      else state.capturedByBlack.push(move.captured);
    }
  } else if (movingSide === RED) {
    state.redMovesInLesson++;
  }

  const nextSide = oppositeSide(movingSide);
  state.turn = nextSide;

  const status = getGameStatus(state.board, nextSide);

  // 播放对应落子 / 吃子 / 将军音效
  if (status === 'check' || status === 'checkmate') {
    sound.playCheck();
  } else if (move.captured) {
    sound.playCapture();
  } else {
    sound.playMove();
  }

  if (state.mode === 'lessons') {
    handleLessonPostMove(movingSide, status, notation);
  } else {
    handleBattlePostMove(movingSide, status, notation, move.captured);
  }

  updateHeaderAndControls();
  scheduleRender();
}

// 教学模式落子后判定
function handleLessonPostMove(movingSide, status, notation) {
  const lesson = LESSONS[state.lessonIndex];
  const won = lesson.checkWin({
    board: state.board,
    redMoves: state.redMovesInLesson,
    lastMove: state.lastMove,
  });

  if (won) {
    state.lessonSolved = true;
    state.gameOver = true;
    if (!state.progress.completedLessons.includes(lesson.id)) {
      state.progress.completedLessons = [...state.progress.completedLessons, lesson.id].sort((a, b) => a - b);
      saveProgress(state.progress);
    }
    renderLessonGrid();
    el.explainText.textContent = lesson.explain;
    el.explainCard.hidden = false;
    const isLast = state.lessonIndex >= LESSONS.length - 1;
    el.btnNextLesson.hidden = isLast;
    el.btnGoBattle.hidden = !isLast;
    setFeedback(`太棒了！「${notation}」完美达成目标！快看看下方妙招解析！`, 'success');
    sound.playWin();
    sound.speak('lesson_win');
    return;
  }

  // 多步关卡：轮到黑方时自动走唯一/最优应招
  if (movingSide === RED && state.redMovesInLesson < lesson.maxMoves) {
    const blackLegal = getLegalMoves(state.board, BLACK);
    if (blackLegal.length > 0) {
      state.aiThinking = true;
      setFeedback(`好棋「${notation}」！黑方被迫应招，准备下一步绝杀！`);
      const token = state.sessionToken;
      state.aiTimer = setTimeout(() => {
        if (token !== state.sessionToken) return;
        state.aiThinking = false;
        state.aiTimer = null;
        const reply = blackLegal.length === 1 ? blackLegal[0] : chooseAiMove(state.board, BLACK, 2);
        if (reply) {
          executeMove(reply, true);
          setFeedback('黑方退将啦！现在走第二步，一举将死黑将吧！');
        }
      }, prefersReducedMotion() ? 60 : 380);
      return;
    }
  }

  // 步数用完仍未通关，引导悔棋或查看提示
  if (movingSide === RED && state.redMovesInLesson >= lesson.maxMoves) {
    setFeedback(
      `走了「${notation}」，还差一点点就达成目标啦！点「↩️ 悔棋」或「💡 走法提示」再试一次吧！`,
      'warn',
    );
    sound.playIllegal();
  } else if (movingSide === BLACK && status === 'check') {
    sound.speak('check');
  }
}

// 对战模式落子后判定与 AI 调度
function handleBattlePostMove(movingSide, status, notation, captured) {
  updateBattlePanel();

  if (status === 'checkmate' || status === 'stalemate') {
    state.gameOver = true;
    state.winner = movingSide;
    const reason = status === 'checkmate' ? '将死绝杀' : '困毙绝杀（无子可动）';
    const winnerLabel = movingSide === RED ? '红方' : '黑方';

    if (state.battleType === 'ai' && movingSide === RED) {
      state.progress.aiWins += 1;
      if (state.difficulty > state.progress.bestDifficulty) {
        state.progress.bestDifficulty = state.difficulty;
      }
      saveProgress(state.progress);
    } else if (state.battleType === 'local') {
      state.progress.localGames += 1;
      saveProgress(state.progress);
    }

    setFeedback(`🏆 ${winnerLabel}以「${notation}」完成${reason}！`, 'success');
    sound.playWin();
    sound.speak(movingSide === RED ? 'red_win' : 'black_win');
    openResultModal(movingSide, reason, notation);
    return;
  }

  const sideName = movingSide === RED ? '红方' : '黑方';
  if (status === 'check') {
    setFeedback(`⚠️ ${sideName}走出「${notation}」—— 将军！请赶紧解将！`, 'warn');
    sound.speak('check');
  } else if (captured) {
    setFeedback(`💥 ${sideName}走出「${notation}」，吃掉${getPieceLabel(captured)}！`);
    if (movingSide === RED || state.battleType === 'local') {
      sound.speak('capture');
    }
  } else {
    setFeedback(`${sideName}走出「${notation}」，轮到${state.turn === RED ? '红方' : '黑方'}思考。`);
  }

  // 人机模式轮到黑方 AI 思考落子
  if (state.battleType === 'ai' && state.turn === BLACK && !state.gameOver) {
    state.aiThinking = true;
    updateHeaderAndControls();
    const token = state.sessionToken;
    const delay = prefersReducedMotion() ? 60 : 320;
    state.aiTimer = setTimeout(() => {
      if (token !== state.sessionToken) return;
      state.aiThinking = false;
      state.aiTimer = null;
      const aiMove = chooseAiMove(state.board, BLACK, state.difficulty);
      if (aiMove) {
        executeMove(aiMove, true);
      } else {
        updateHeaderAndControls();
      }
    }, delay);
  }
}

function openResultModal(winnerSide, reason, lastNotation) {
  const isRed = winnerSide === RED;
  el.modalEmblem.textContent = isRed ? '🏆' : '⚔️';
  el.modalTitle.textContent = isRed ? '红方绝杀获胜！' : '黑方获胜！';
  el.modalDesc.textContent = `终局妙手「${lastNotation}」，以${reason}结束对局（共 ${state.moveRecords.length} 步）。`;
  el.resultModal.hidden = false;
}

// 处理棋盘某交叉点交互（点击或回车/空格共用）
function handleSquareActivate(r, c) {
  if (state.aiThinking || state.gameOver) return;
  if (state.mode === 'lessons' && state.turn !== RED) return;
  if (state.mode === 'battle' && state.battleType === 'ai' && state.turn !== RED) return;

  state.cursor = [r, c];
  const clickedPiece = state.board[r][c];

  // 如果已选中一颗棋子，优先尝试落子到 (r, c)
  if (state.selected) {
    const [sr, sc] = state.selected;
    if (sr === r && sc === c) {
      state.selected = null;
      state.legalMovesForSelected = [];
      scheduleRender();
      return;
    }

    const matched = state.legalMovesForSelected.find((m) => m.to[0] === r && m.to[1] === c);
    if (matched) {
      executeMove(matched, false);
      return;
    }

    // 点到己方另一颗棋子 -> 平滑切换选中
    if (clickedPiece && clickedPiece[0] === state.turn) {
      selectSquare(r, c);
      return;
    }

    // 点到非法落点 -> 友好教学解释
    const reason = explainIllegalAttempt(state.board, state.selected, [r, c], state.turn);
    setFeedback(reason, 'warn');
    sound.playIllegal();
    state.illegalFlash = { r, c, until: performance.now() + 450 };
    scheduleRender();
    return;
  }

  // 未选中时，只能选当前回合方的棋子
  if (clickedPiece && clickedPiece[0] === state.turn) {
    selectSquare(r, c);
  } else if (clickedPiece) {
    setFeedback(`现在轮到${state.turn === RED ? '红方' : '黑方'}走子哦，请点击${state.turn === RED ? '红字' : '黑字'}棋子！`, 'warn');
    sound.playIllegal();
  }
}

function selectSquare(r, c) {
  const piece = state.board[r][c];
  if (!piece || piece[0] !== state.turn) return;
  const moves = getLegalMovesForSquare(state.board, r, c, state.turn);
  state.selected = [r, c];
  state.legalMovesForSelected = moves;
  sound.playSelect();

  const label = getPieceLabel(piece);
  if (moves.length === 0) {
    setFeedback(`「${label}」当前被限制没有合法落点（可能被蹩马腿、塞象眼，或移动会导致被将军/将帅照面）。`, 'warn');
  } else if (state.mode === 'lessons') {
    setFeedback(`已选中红「${label}」，共有 ${moves.length} 个绿色合法落点，点选目标落子吧！`);
  }
  scheduleRender();
}

// 悔棋
function handleUndo() {
  if (state.aiThinking || state.history.length === 0) return;
  clearPendingAi();
  const snap = state.history.pop();
  state.board = snap.board;
  state.turn = snap.turn;
  state.lastMove = snap.lastMove;
  state.redMovesInLesson = snap.redMovesInLesson;
  state.lessonSolved = snap.lessonSolved;
  state.moveRecords = snap.moveRecords;
  state.capturedByRed = snap.capturedByRed;
  state.capturedByBlack = snap.capturedByBlack;
  state.selected = null;
  state.legalMovesForSelected = [];
  state.hintMove = null;
  state.gameOver = false;
  state.winner = null;
  state.anim = null;
  el.explainCard.hidden = !state.lessonSolved;
  el.resultModal.hidden = true;

  sound.playUndo();
  sound.speak('undo');
  setFeedback('已悔棋回到上一步，仔细观察棋盘再出手吧！');
  if (state.mode === 'battle') updateBattlePanel();
  updateHeaderAndControls();
  scheduleRender();
}

// 走法提示
function handleHint() {
  if (state.aiThinking || state.gameOver) return;

  if (state.mode === 'lessons') {
    const lesson = LESSONS[state.lessonIndex];
    const hint = typeof lesson.getHintMove === 'function' ? lesson.getHintMove(state.board) : lesson.hintMove;
    // 确保提示步在当前盘面合法；若玩家走歪导致不合法，提醒悔棋或重开
    const legal = getLegalMoves(state.board, RED);
    const valid = hint && legal.some(
      (m) => m.from[0] === hint.from[0] && m.from[1] === hint.from[1] && m.to[0] === hint.to[0] && m.to[1] === hint.to[1],
    );
    if (valid) {
      state.hintMove = hint;
      selectSquare(hint.from[0], hint.from[1]);
      setFeedback(`💡 提示：${lesson.hint}`);
      sound.playHint();
      sound.speak('hint', lesson.hint);
    } else {
      setFeedback('当前棋形已经变化，点「🔄 重开」或「↩️ 悔棋」回到原局再看提示吧！', 'warn');
      sound.playHint();
    }
    scheduleRender();
    return;
  }

  // 对战模式：由 AI 引擎推算一步妙手作为提示
  const suggested = chooseAiMove(state.board, state.turn, 2);
  if (!suggested) return;
  state.hintMove = { from: [...suggested.from], to: [...suggested.to] };
  selectSquare(suggested.from[0], suggested.from[1]);
  const note = formatXiangqiMove(state.board, suggested);
  setFeedback(`💡 推荐好棋：「${note}」，顺着金色箭头走试试看！`);
  sound.playHint();
  sound.speak('hint');
  scheduleRender();
}

// 朗读当前信息
function handleSpeak() {
  if (state.mode === 'lessons') {
    const lesson = LESSONS[state.lessonIndex];
    const text = state.lessonSolved ? lesson.explain : `${lesson.title}。${lesson.goal}`;
    sound.speak(state.lessonSolved ? 'lesson_win' : lesson.voiceKey, text);
  } else {
    const text = el.battleFeedback.textContent || '轮到红方出手！';
    sound.speak('', text);
  }
}

// 事件绑定
function bindEvents() {
  el.canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.keyboardActive = false;
    el.canvas.focus({ preventScroll: true });
    const coord = clientToBoard(e.clientX, e.clientY);
    if (coord) {
      handleSquareActivate(coord[0], coord[1]);
    }
  });

  // 键盘无障碍支持：方向键、Enter/Space、Z 悔棋、H 提示、R 重开
  document.addEventListener('keydown', (e) => {
    if (!el.resultModal.hidden) {
      if (e.key === 'Escape') el.resultModal.hidden = true;
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isButtonFocused = activeTag === 'BUTTON' || activeTag === 'A' || activeTag === 'SUMMARY';

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      state.keyboardActive = true;
      const [r, c] = state.cursor;
      if (e.key === 'ArrowUp') state.cursor = [Math.max(0, r - 1), c];
      if (e.key === 'ArrowDown') state.cursor = [Math.min(ROWS - 1, r + 1), c];
      if (e.key === 'ArrowLeft') state.cursor = [r, Math.max(0, c - 1)];
      if (e.key === 'ArrowRight') state.cursor = [r, Math.min(COLS - 1, c + 1)];
      scheduleRender();
      return;
    }

    if ((e.key === 'Enter' || e.key === ' ') && !isButtonFocused) {
      e.preventDefault();
      state.keyboardActive = true;
      handleSquareActivate(state.cursor[0], state.cursor[1]);
      return;
    }

    if (e.key === 'z' || e.key === 'Z') {
      if (!e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleUndo();
      }
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      handleHint();
    } else if (e.key === 'r' || e.key === 'R') {
      if (!e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (state.mode === 'lessons') loadLesson(state.lessonIndex, false);
        else startBattleGame(false);
      }
    }
  });

  el.tabLessons.addEventListener('click', () => {
    if (state.mode !== 'lessons') {
      sound.playSelect();
      switchMode('lessons', true);
    }
  });

  el.tabBattle.addEventListener('click', () => {
    if (state.mode !== 'battle') {
      sound.playSelect();
      switchMode('battle', true);
    }
  });

  el.btnUndo.addEventListener('click', handleUndo);
  el.btnHint.addEventListener('click', handleHint);
  el.btnSpeak.addEventListener('click', handleSpeak);
  el.btnRestart.addEventListener('click', () => {
    sound.playSelect();
    if (state.mode === 'lessons') loadLesson(state.lessonIndex, false);
    else startBattleGame(false);
  });

  el.btnMute.addEventListener('click', () => {
    const muted = sound.toggleMute();
    state.progress.muted = muted;
    saveProgress(state.progress);
    updateHeaderAndControls();
  });

  el.btnNextLesson.addEventListener('click', () => {
    sound.playSelect();
    loadLesson(state.lessonIndex + 1, true);
  });

  el.btnGoBattle.addEventListener('click', () => {
    sound.playSelect();
    switchMode('battle', true);
  });

  el.btnVsAi.addEventListener('click', () => {
    sound.playSelect();
    state.battleType = 'ai';
    startBattleGame(false);
  });

  el.btnVsLocal.addEventListener('click', () => {
    sound.playSelect();
    state.battleType = 'local';
    startBattleGame(false);
  });

  document.querySelectorAll('#difficulty-block [data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playSelect();
      state.difficulty = Number(btn.dataset.diff);
      startBattleGame(false);
    });
  });

  el.modalClose.addEventListener('click', () => {
    el.resultModal.hidden = true;
  });
  el.btnPlayAgain.addEventListener('click', () => {
    sound.playSelect();
    startBattleGame(false);
  });
  el.btnModalLessons.addEventListener('click', () => {
    sound.playSelect();
    switchMode('lessons', false);
  });

  window.addEventListener('resize', () => {
    setupCanvasDpr();
    scheduleRender();
  });
}

// 初始化启动
function init() {
  setupCanvasDpr();
  renderCheatSheet();
  bindEvents();
  loadLesson(0, false);
}

init();
