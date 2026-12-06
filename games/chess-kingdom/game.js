// 国际象棋王国 (chess-kingdom) - 翡翠奶白画布渲染、互动教学与实战对战控制器
import {
  WHITE,
  BLACK,
  BOARD_SIZE,
  PIECE_NAMES,
  createInitialState,
  coordsToSquare,
  squareToCoords,
  isInCheck,
  getLegalMoves,
  applyMove,
  getGameStatus,
  chooseAiMove,
  sanitizeProgress,
  formatMoveText,
  getCapturedAndAdvantage,
  findKing,
} from './engine.js';
import { LESSONS, PIECE_GUIDE, createLessonState, getLessonHintMove } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:chess-kingdom';
const AI_TITLES = {
  1: '🌱 萌新电脑',
  2: '⚔️ 进阶骑士',
  3: '👑 王国大师',
};

const REDUCED_MOTION_MQ = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

function prefersReducedMotion() {
  return Boolean(REDUCED_MOTION_MQ && REDUCED_MOTION_MQ.matches);
}

// ============================================================
// 存档读写 (localStorage: lpi:chess-kingdom)
// ============================================================

function loadProgress() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeProgress(null, LESSONS.length);
    return sanitizeProgress(JSON.parse(raw), LESSONS.length);
  } catch {
    return sanitizeProgress(null, LESSONS.length);
  }
}

function saveProgress(progress) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // 忽略隐私模式写入失败
  }
}

// ============================================================
// 自定义高对比度矢量棋子绘图（Canvas 2D + 同款内联 SVG）
// ============================================================

function tracePieceShape(ctx, type) {
  // 统一归一化到 100x100 坐标系
  if (type === 'P') {
    // 小兵：圆头 + 领环 + 流畅底座
    ctx.beginPath();
    ctx.arc(50, 29, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(35, 45);
    ctx.quadraticCurveTo(50, 40, 65, 45);
    ctx.quadraticCurveTo(64, 51, 58, 52);
    ctx.quadraticCurveTo(64, 66, 73, 77);
    ctx.lineTo(76, 86);
    ctx.lineTo(24, 86);
    ctx.lineTo(27, 77);
    ctx.quadraticCurveTo(36, 66, 42, 52);
    ctx.quadraticCurveTo(36, 51, 35, 45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (type === 'R') {
    // 车：三齿城堡塔楼 + 砖石腰带 + 底座
    ctx.beginPath();
    ctx.moveTo(24, 17);
    ctx.lineTo(35, 17);
    ctx.lineTo(35, 25);
    ctx.lineTo(44, 25);
    ctx.lineTo(44, 17);
    ctx.lineTo(56, 17);
    ctx.lineTo(56, 25);
    ctx.lineTo(65, 25);
    ctx.lineTo(65, 17);
    ctx.lineTo(76, 17);
    ctx.lineTo(76, 36);
    ctx.lineTo(67, 43);
    ctx.lineTo(68, 71);
    ctx.lineTo(76, 78);
    ctx.lineTo(78, 86);
    ctx.lineTo(22, 86);
    ctx.lineTo(24, 78);
    ctx.lineTo(32, 71);
    ctx.lineTo(33, 43);
    ctx.lineTo(24, 36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (type === 'N') {
    // 马：昂首英勇骑士骏马侧影
    ctx.beginPath();
    ctx.moveTo(25, 86);
    ctx.lineTo(76, 86);
    ctx.lineTo(74, 77);
    ctx.quadraticCurveTo(78, 54, 68, 34);
    ctx.quadraticCurveTo(62, 20, 48, 17);
    ctx.lineTo(42, 11);
    ctx.lineTo(38, 20);
    ctx.quadraticCurveTo(28, 25, 21, 39);
    ctx.quadraticCurveTo(18, 45, 23, 49);
    ctx.quadraticCurveTo(29, 52, 37, 46);
    ctx.quadraticCurveTo(43, 44, 46, 48);
    ctx.quadraticCurveTo(37, 58, 31, 74);
    ctx.lineTo(25, 86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (type === 'B') {
    // 象：尖顶主教冠 + 顶部圆珠 + 斜切口 + 领环
    ctx.beginPath();
    ctx.arc(50, 15, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(50, 21);
    ctx.bezierCurveTo(69, 31, 71, 51, 61, 63);
    ctx.lineTo(67, 73);
    ctx.lineTo(76, 78);
    ctx.lineTo(77, 86);
    ctx.lineTo(23, 86);
    ctx.lineTo(24, 78);
    ctx.lineTo(33, 73);
    ctx.lineTo(39, 63);
    ctx.bezierCurveTo(29, 51, 31, 31, 50, 21);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return;
  }

  if (type === 'Q') {
    // 皇后：五尖皇冠 + 五颗顶珠 + 优雅裙身
    ctx.beginPath();
    ctx.moveTo(23, 86);
    ctx.lineTo(77, 86);
    ctx.lineTo(74, 76);
    ctx.lineTo(68, 69);
    ctx.lineTo(81, 34);
    ctx.lineTo(67, 50);
    ctx.lineTo(66, 24);
    ctx.lineTo(57, 47);
    ctx.lineTo(50, 21);
    ctx.lineTo(43, 47);
    ctx.lineTo(34, 24);
    ctx.lineTo(33, 50);
    ctx.lineTo(19, 34);
    ctx.lineTo(32, 69);
    ctx.lineTo(26, 76);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const pearls = [
      [18, 30], [33, 20], [50, 17], [67, 20], [82, 30],
    ];
    for (const [px, py] of pearls) {
      ctx.beginPath();
      ctx.arc(px, py, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }

  if (type === 'K') {
    // 国王：无缝皇家十字王冠 + 圆拱双瓣王体 + 双层宽底座
    ctx.beginPath();
    ctx.moveTo(46.5, 8.5);
    ctx.lineTo(53.5, 8.5);
    ctx.lineTo(53.5, 14);
    ctx.lineTo(60, 14);
    ctx.lineTo(60, 20.5);
    ctx.lineTo(53.5, 20.5);
    ctx.lineTo(53.5, 29);
    ctx.lineTo(46.5, 29);
    ctx.lineTo(46.5, 20.5);
    ctx.lineTo(40, 20.5);
    ctx.lineTo(40, 14);
    ctx.lineTo(46.5, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(23, 86);
    ctx.lineTo(77, 86);
    ctx.lineTo(74, 76);
    ctx.lineTo(68, 69);
    ctx.bezierCurveTo(83, 56, 82, 34, 65, 30);
    ctx.quadraticCurveTo(56, 28, 50, 36);
    ctx.quadraticCurveTo(44, 28, 35, 30);
    ctx.bezierCurveTo(18, 34, 17, 56, 32, 69);
    ctx.lineTo(26, 76);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawPieceDetails(ctx, piece) {
  const isWhite = piece.color === WHITE;
  const trim = isWhite ? '#8b5e28' : '#e2e8f0';
  const accent = isWhite ? '#c99335' : '#f5c85c';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 底座装饰横线
  ctx.strokeStyle = trim;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(28, 78);
  ctx.lineTo(72, 78);
  ctx.stroke();

  if (piece.type === 'R') {
    ctx.beginPath();
    ctx.moveTo(32, 43);
    ctx.lineTo(68, 43);
    ctx.moveTo(32, 70);
    ctx.lineTo(68, 70);
    ctx.stroke();
  } else if (piece.type === 'B') {
    // 主教冠斜切口 + 十字亮线
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(43, 47);
    ctx.lineTo(59, 34);
    ctx.stroke();

    ctx.strokeStyle = trim;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(38, 63);
    ctx.lineTo(62, 63);
    ctx.stroke();
  } else if (piece.type === 'N') {
    // 骑士眼眸与鬃毛高光
    ctx.fillStyle = isWhite ? '#2b1c10' : '#f8fafc';
    ctx.beginPath();
    ctx.arc(36.5, 31.5, 2.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(54, 24);
    ctx.quadraticCurveTo(66, 38, 65, 65);
    ctx.stroke();
  } else if (piece.type === 'Q') {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(32, 69);
    ctx.quadraticCurveTo(50, 64, 68, 69);
    ctx.stroke();
  } else if (piece.type === 'K') {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(50, 37);
    ctx.lineTo(50, 66);
    ctx.moveTo(32, 68);
    ctx.quadraticCurveTo(50, 63, 68, 68);
    ctx.stroke();
  } else if (piece.type === 'P') {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(38, 49);
    ctx.quadraticCurveTo(50, 46, 62, 49);
    ctx.stroke();
  }

  ctx.restore();
}

function drawVectorPiece(ctx, piece, cx, cy, sqSize, scale = 1, lifted = false) {
  const isWhite = piece.color === WHITE;
  const drawSize = sqSize * 0.88 * scale;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(drawSize / 100, drawSize / 100);
  ctx.translate(-50, -50);

  // 柔和立体投影
  ctx.save();
  ctx.shadowColor = lifted ? 'rgba(15, 28, 20, 0.45)' : 'rgba(15, 28, 20, 0.30)';
  ctx.shadowBlur = lifted ? 14 : 6;
  ctx.shadowOffsetY = lifted ? 9 : 4;

  // 为黑棋加一圈微妙浅金描边轮廓，确保在深翡翠格上依然极其锐利
  if (!isWhite) {
    ctx.strokeStyle = 'rgba(255, 248, 224, 0.45)';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#0f172a';
    tracePieceShape(ctx, piece.type);
  }

  const grad = ctx.createLinearGradient(20, 12, 80, 88);
  if (isWhite) {
    grad.addColorStop(0, '#fffef9');
    grad.addColorStop(0.55, '#f4ebd4');
    grad.addColorStop(1, '#d8c59e');
  } else {
    grad.addColorStop(0, '#4f627a');
    grad.addColorStop(0.42, '#223044');
    grad.addColorStop(1, '#0c1322');
  }

  ctx.fillStyle = grad;
  ctx.strokeStyle = isWhite ? '#2f1e11' : '#050912';
  ctx.lineWidth = 3.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePieceShape(ctx, piece.type);
  ctx.restore();

  drawPieceDetails(ctx, piece);
  ctx.restore();
}

function pieceSvgMarkup(type, color = WHITE) {
  const isWhite = color === WHITE;
  const fill = isWhite ? '#f8f0dc' : '#1e293b';
  const stroke = isWhite ? '#3b2412' : '#0b1120';
  const accent = isWhite ? '#c99335' : '#f5c85c';

  let body = '';
  if (type === 'P') {
    body = `
      <circle cx="50" cy="29" r="13.5" fill="${fill}" stroke="${stroke}" stroke-width="4"/>
      <path d="M35 45 Q50 40 65 45 Q64 51 58 52 Q64 66 73 77 L76 86 L24 86 L27 77 Q36 66 42 52 Q36 51 35 45 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <line x1="28" y1="78" x2="72" y2="78" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    `;
  } else if (type === 'R') {
    body = `
      <path d="M24 17 H35 V25 H44 V17 H56 V25 H65 V17 H76 V36 L67 43 L68 71 L76 78 L78 86 H22 L24 78 L32 71 L33 43 L24 36 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <line x1="32" y1="43" x2="68" y2="43" stroke="${accent}" stroke-width="3"/>
      <line x1="28" y1="78" x2="72" y2="78" stroke="${accent}" stroke-width="3"/>
    `;
  } else if (type === 'N') {
    body = `
      <path d="M25 86 H76 L74 77 Q78 54 68 34 Q62 20 48 17 L42 11 L38 20 Q28 25 21 39 Q18 45 23 49 Q29 52 37 46 Q43 44 46 48 Q37 58 31 74 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="36.5" cy="31.5" r="3" fill="${isWhite ? '#2b1c10' : '#f8fafc'}"/>
      <path d="M54 24 Q66 38 65 65" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    `;
  } else if (type === 'B') {
    body = `
      <circle cx="50" cy="15" r="6.5" fill="${fill}" stroke="${stroke}" stroke-width="4"/>
      <path d="M50 21 C69 31 71 51 61 63 L67 73 L76 78 L77 86 H23 L24 78 L33 73 L39 63 C29 51 31 31 50 21 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <line x1="43" y1="47" x2="59" y2="34" stroke="${accent}" stroke-width="3.5" stroke-linecap="round"/>
      <line x1="28" y1="78" x2="72" y2="78" stroke="${accent}" stroke-width="3"/>
    `;
  } else if (type === 'Q') {
    body = `
      <path d="M23 86 H77 L74 76 L68 69 L81 34 L67 50 L66 24 L57 47 L50 21 L43 47 L34 24 L33 50 L19 34 L32 69 L26 76 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="18" cy="30" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <circle cx="33" cy="20" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <circle cx="50" cy="17" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <circle cx="67" cy="20" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <circle cx="82" cy="30" r="4.3" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <path d="M32 69 Q50 64 68 69" fill="none" stroke="${accent}" stroke-width="3"/>
    `;
  } else if (type === 'K') {
    body = `
      <path d="M46.5 8.5 H53.5 V14 H60 V20.5 H53.5 V29 H46.5 V20.5 H40 V14 H46.5 Z" fill="${fill}" stroke="${stroke}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M23 86 H77 L74 76 L68 69 C83 56 82 34 65 30 Q56 28 50 36 Q44 28 35 30 C18 34 17 56 32 69 L26 76 Z" fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
      <line x1="50" y1="37" x2="50" y2="66" stroke="${accent}" stroke-width="3"/>
      <path d="M32 68 Q50 63 68 68" fill="none" stroke="${accent}" stroke-width="3"/>
    `;
  }

  return `<svg viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
}

// ============================================================
// DOM 引用
// ============================================================

const els = {
  progressBadge: document.getElementById('progress-badge'),
  muteBtn: document.getElementById('mute-btn'),
  tabLessons: document.getElementById('tab-lessons'),
  tabBattle: document.getElementById('tab-battle'),
  battlePlayersBar: document.getElementById('battle-players-bar'),
  cardBlack: document.getElementById('card-black'),
  cardWhite: document.getElementById('card-white'),
  blackName: document.getElementById('black-name'),
  whiteName: document.getElementById('white-name'),
  blackCaptured: document.getElementById('black-captured'),
  whiteCaptured: document.getElementById('white-captured'),
  blackAdv: document.getElementById('black-adv'),
  whiteAdv: document.getElementById('white-adv'),
  statusBanner: document.getElementById('status-banner'),
  flipBtn: document.getElementById('flip-btn'),
  boardShell: document.getElementById('board-shell'),
  canvas: document.getElementById('chess-canvas'),
  undoBtn: document.getElementById('undo-btn'),
  hintBtn: document.getElementById('hint-btn'),
  restartBtn: document.getElementById('restart-btn'),
  speakBtn: document.getElementById('speak-btn'),
  lessonPanel: document.getElementById('lesson-panel'),
  lessonCounter: document.getElementById('lesson-counter'),
  lessonGrid: document.getElementById('lesson-grid'),
  lessonBadge: document.getElementById('lesson-badge'),
  lessonTitle: document.getElementById('lesson-title'),
  lessonGoal: document.getElementById('lesson-goal'),
  coachFeedback: document.getElementById('coach-feedback'),
  lessonWinCard: document.getElementById('lesson-win-card'),
  lessonExplain: document.getElementById('lesson-explain'),
  nextLessonBtn: document.getElementById('next-lesson-btn'),
  battlePanel: document.getElementById('battle-panel'),
  battleStatsBadge: document.getElementById('battle-stats-badge'),
  vsAiBtn: document.getElementById('vs-ai-btn'),
  vsPvpBtn: document.getElementById('vs-pvp-btn'),
  aiDiffGroup: document.getElementById('ai-diff-group'),
  diffBtns: [...document.querySelectorAll('.diff-btn')],
  battleFeedback: document.getElementById('battle-feedback'),
  moveHistoryList: document.getElementById('move-history-list'),
  pieceGuideList: document.getElementById('piece-guide-list'),
  promoModal: document.getElementById('promo-modal'),
  promoOptions: document.getElementById('promo-options'),
  promoCancelBtn: document.getElementById('promo-cancel-btn'),
  gameoverModal: document.getElementById('gameover-modal'),
  gameoverTitle: document.getElementById('gameover-title'),
  gameoverDesc: document.getElementById('gameover-desc'),
  gameoverRematchBtn: document.getElementById('gameover-rematch-btn'),
  gameoverReviewBtn: document.getElementById('gameover-review-btn'),
};

const ctx = els.canvas.getContext('2d');

// ============================================================
// 应用状态
// ============================================================

const progress = loadProgress();
sound.setMuted(progress.muted);

const app = {
  mode: 'lessons', // 'lessons' | 'battle'
  lessonIndex: 0,
  lessonSolved: false,
  battleOpponent: 'ai', // 'ai' | 'pvp'
  aiDifficulty: progress.preferredDifficulty || 1,
  flipped: false,

  state: createLessonState(LESSONS[0]),
  undoStack: [],
  moveLog: [],

  selected: null, // { r, c }
  legalForSelected: [],
  hintArrow: null, // { from: {r, c}, to: {r, c} }
  pendingPromotion: null, // { from, to, color }
  busy: false, // AI 思考或教学自动应答中
  pendingTimer: null,

  // 键盘导航光标
  cursor: { r: 6, c: 4 },
  showCursor: false,

  // 指针拖拽状态
  drag: null, // { from, piece, startX, startY, curX, curY, active }

  // 棋子滑动动画与粒子特效
  animations: [], // [{ piece, from, to, start, duration }]
  particles: [],
  boardMetrics: { cssSize: 540, margin: 24, sqSize: 61.5 },
  lastSpokenText: '',
};

function clearPendingTimer() {
  if (app.pendingTimer) {
    window.clearTimeout(app.pendingTimer);
    app.pendingTimer = null;
  }
  app.busy = false;
}

function getCurrentLesson() {
  return LESSONS[app.lessonIndex];
}

function canHumanMoveCurrentSide() {
  if (app.busy || app.pendingPromotion) return false;
  if (app.mode === 'lessons') {
    return !app.lessonSolved && app.state.turn === WHITE;
  }
  const status = getGameStatus(app.state);
  if (status === 'checkmate' || status === 'stalemate' || status === 'draw') {
    return false;
  }
  if (app.battleOpponent === 'ai') {
    return app.state.turn === WHITE;
  }
  return true;
}

// ============================================================
// 画布尺寸与坐标转换
// ============================================================

function resizeCanvas() {
  const rect = els.canvas.getBoundingClientRect();
  const side = rect.height > 0 ? Math.min(rect.width, rect.height) : rect.width;
  const cssSize = Math.max(240, Math.floor(side || 540));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  els.canvas.width = Math.round(cssSize * dpr);
  els.canvas.height = Math.round(cssSize * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const margin = Math.round(cssSize * 0.052);
  const sqSize = (cssSize - margin * 2) / BOARD_SIZE;
  app.boardMetrics = { cssSize, margin, sqSize };
  renderBoard();
}

function boardToPixelCenter(r, c) {
  const { margin, sqSize } = app.boardMetrics;
  const vr = app.flipped ? 7 - r : r;
  const vc = app.flipped ? 7 - c : c;
  return {
    x: margin + (vc + 0.5) * sqSize,
    y: margin + (vr + 0.5) * sqSize,
  };
}

function clientToBoard(clientX, clientY) {
  const rect = els.canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const { margin, sqSize } = app.boardMetrics;
  const vc = Math.floor((x - margin) / sqSize);
  const vr = Math.floor((y - margin) / sqSize);
  if (vr < 0 || vr >= BOARD_SIZE || vc < 0 || vc >= BOARD_SIZE) return null;
  return {
    r: app.flipped ? 7 - vr : vr,
    c: app.flipped ? 7 - vc : vc,
    x,
    y,
  };
}

// ============================================================
// 动画与粒子
// ============================================================

function spawnSparkles(r, c, color = '#f59e0b', count = 14) {
  if (prefersReducedMotion()) return;
  const center = boardToPixelCenter(r, c);
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const speed = 1.4 + Math.random() * 2.8;
    app.particles.push({
      x: center.x,
      y: center.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.8,
      size: 2.5 + Math.random() * 3.5,
      alpha: 1,
      color: i % 2 === 0 ? color : '#fef08a',
    });
  }
}

function triggerMoveAnimation(move, skipSlide = false) {
  if (prefersReducedMotion() || skipSlide || !move) return;
  const now = performance.now();
  const duration = 175;
  const destPiece = { color: move.piece.color, type: move.promotion || move.piece.type };
  app.animations.push({
    piece: destPiece,
    from: { ...move.from },
    to: { ...move.to },
    start: now,
    duration,
  });
  if (move.castling === 'K') {
    app.animations.push({
      piece: { color: move.piece.color, type: 'R' },
      from: { r: move.from.r, c: 7 },
      to: { r: move.from.r, c: 5 },
      start: now,
      duration: 210,
    });
  } else if (move.castling === 'Q') {
    app.animations.push({
      piece: { color: move.piece.color, type: 'R' },
      from: { r: move.from.r, c: 0 },
      to: { r: move.from.r, c: 3 },
      start: now,
      duration: 210,
    });
  }
}

// ============================================================
// 翡翠奶白故事书棋盘 Canvas 渲染循环
// ============================================================

function drawHintArrow(from, to, pulse) {
  const p1 = boardToPixelCenter(from.r, from.c);
  const p2 = boardToPixelCenter(to.r, to.c);
  const { sqSize } = app.boardMetrics;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return;

  const angle = Math.atan2(dy, dx);
  const headLen = sqSize * 0.34;
  const shorten = sqSize * 0.16;
  const endX = p2.x - Math.cos(angle) * shorten;
  const endY = p2.y - Math.sin(angle) * shorten;
  const shaftEndX = endX - Math.cos(angle) * (headLen * 0.72);
  const shaftEndY = endY - Math.sin(angle) * (headLen * 0.72);

  ctx.save();
  ctx.globalAlpha = 0.82 + 0.14 * pulse;

  // 起点与终点发光圈
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(p2.x, p2.y, sqSize * (0.37 + 0.03 * pulse), 0, Math.PI * 2);
  ctx.stroke();

  // 箭身
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.92)';
  ctx.lineWidth = Math.max(7, sqSize * 0.15);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  // 箭头
  ctx.fillStyle = '#fbbf24';
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(endX, endY);
  ctx.lineTo(
    endX - headLen * Math.cos(angle - Math.PI / 6),
    endY - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    endX - headLen * Math.cos(angle + Math.PI / 6),
    endY - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function renderBoard(now = performance.now()) {
  const { cssSize, margin, sqSize } = app.boardMetrics;
  const boardPx = sqSize * BOARD_SIZE;
  const reduced = prefersReducedMotion();
  const pulse = reduced ? 0.5 : (Math.sin(now / 260) + 1) / 2;

  ctx.clearRect(0, 0, cssSize, cssSize);

  // 1. 核桃木外框与鎏金内边
  const frameGrad = ctx.createLinearGradient(0, 0, cssSize, cssSize);
  frameGrad.addColorStop(0, '#6a472a');
  frameGrad.addColorStop(1, '#442b16');
  ctx.fillStyle = frameGrad;
  ctx.fillRect(0, 0, cssSize, cssSize);

  ctx.strokeStyle = '#dfb563';
  ctx.lineWidth = 2;
  ctx.strokeRect(margin - 1.5, margin - 1.5, boardPx + 3, boardPx + 3);

  // 2. 绘制 8x8 翡翠奶白格
  const lastMove = app.state.lastMove;
  const checkedSide = isInCheck(app.state, app.state.turn) ? app.state.turn : null;
  const checkedKing = checkedSide ? findKing(app.state.board, checkedSide) : null;
  const lesson = app.mode === 'lessons' ? getCurrentLesson() : null;
  const targetSet = new Set(lesson && !app.lessonSolved ? lesson.targetSquares || [] : []);

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const vr = app.flipped ? 7 - r : r;
      const vc = app.flipped ? 7 - c : c;
      const x = margin + vc * sqSize;
      const y = margin + vr * sqSize;
      const isLight = (r + c) % 2 === 0;

      ctx.fillStyle = isLight ? '#f6ecd6' : '#4f8f66';
      ctx.fillRect(x, y, sqSize + 0.4, sqSize + 0.4);

      // 上一步走棋暖金高亮
      if (
        lastMove &&
        ((lastMove.from.r === r && lastMove.from.c === c) ||
          (lastMove.to.r === r && lastMove.to.c === c))
      ) {
        ctx.fillStyle = isLight ? 'rgba(245, 197, 66, 0.48)' : 'rgba(250, 204, 21, 0.38)';
        ctx.fillRect(x, y, sqSize, sqSize);
      }

      // 教学目标发光框
      const sqName = coordsToSquare(r, c);
      if (targetSet.has(sqName)) {
        ctx.save();
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.55 + 0.35 * pulse})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 3, y + 3, sqSize - 6, sqSize - 6);
        ctx.restore();
      }

      // 选中格高亮
      if (app.selected && app.selected.r === r && app.selected.c === c) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.42)';
        ctx.fillRect(x, y, sqSize, sqSize);
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, sqSize - 3, sqSize - 3);
      }

      // 国王被将军红光警示
      if (checkedKing && checkedKing.r === r && checkedKing.c === c) {
        const cx = x + sqSize / 2;
        const cy = y + sqSize / 2;
        const rad = ctx.createRadialGradient(cx, cy, sqSize * 0.08, cx, cy, sqSize * 0.56);
        rad.addColorStop(0, `rgba(239, 68, 68, ${0.85 - 0.15 * pulse})`);
        rad.addColorStop(0.65, `rgba(220, 38, 38, ${0.48 + 0.18 * pulse})`);
        rad.addColorStop(1, 'rgba(220, 38, 38, 0)');
        ctx.fillStyle = rad;
        ctx.fillRect(x, y, sqSize, sqSize);
      }
    }
  }

  // 3. 边缘代数坐标 (a–h, 1–8)
  ctx.save();
  ctx.fillStyle = '#f5dfb3';
  ctx.font = `800 ${Math.max(10, Math.round(margin * 0.52))}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < BOARD_SIZE; i++) {
    const fileIdx = app.flipped ? 7 - i : i;
    const rankNum = app.flipped ? i + 1 : 8 - i;
    const fileChar = String.fromCharCode(97 + fileIdx);
    const fx = margin + (i + 0.5) * sqSize;
    const fy = margin + boardPx + margin * 0.5;
    ctx.fillText(fileChar, fx, fy);

    const rx = margin * 0.5;
    const ry = margin + (i + 0.5) * sqSize;
    ctx.fillText(String(rankNum), rx, ry);
  }
  ctx.restore();

  // 4. 合法走法提示（空位绿金圆点 / 吃子珊瑚环 / 王车易位双金环）
  const seenTargets = new Set();
  for (const move of app.legalForSelected) {
    const key = `${move.to.r},${move.to.c}`;
    if (seenTargets.has(key)) continue;
    seenTargets.add(key);

    const center = boardToPixelCenter(move.to.r, move.to.c);
    if (move.captured) {
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = Math.max(4, sqSize * 0.08);
      ctx.beginPath();
      ctx.arc(center.x, center.y, sqSize * 0.43, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(254, 240, 138, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(center.x, center.y, sqSize * 0.43, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (move.castling) {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.beginPath();
      ctx.arc(center.x, center.y, sqSize * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(center.x, center.y, sqSize * 0.34, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#92400e';
      ctx.font = `900 ${Math.round(sqSize * 0.24)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('易位', center.x, center.y);
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 83, 45, 0.42)';
      ctx.beginPath();
      ctx.arc(center.x, center.y, sqSize * 0.165, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. 收集正在滑动动画的目标格（避免绘制重复静止棋子）
  const activeAnims = [];
  const animatingDestKeys = new Set();
  for (const anim of app.animations) {
    const t = Math.min(1, (now - anim.start) / anim.duration);
    if (t < 1) {
      activeAnims.push({ anim, t });
      animatingDestKeys.add(`${anim.to.r},${anim.to.c}`);
    }
  }
  app.animations = activeAnims.map((item) => item.anim);

  // 6. 绘制静止棋子
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = app.state.board[r][c];
      if (!piece) continue;
      if (animatingDestKeys.has(`${r},${c}`)) continue;
      if (app.drag && app.drag.active && app.drag.from.r === r && app.drag.from.c === c) continue;

      const center = boardToPixelCenter(r, c);
      drawVectorPiece(ctx, piece, center.x, center.y, sqSize, 1, false);
    }
  }

  // 7. 绘制滑动动画中的棋子
  for (const { anim, t } of activeAnims) {
    const ease = 1 - (1 - t) ** 3;
    const p1 = boardToPixelCenter(anim.from.r, anim.from.c);
    const p2 = boardToPixelCenter(anim.to.r, anim.to.c);
    const x = p1.x + (p2.x - p1.x) * ease;
    const y = p1.y + (p2.y - p1.y) * ease;
    drawVectorPiece(ctx, anim.piece, x, y, sqSize, 1.04, true);
  }

  // 8. 提示箭头
  if (app.hintArrow) {
    drawHintArrow(app.hintArrow.from, app.hintArrow.to, pulse);
  }

  // 9. 键盘聚焦光标框
  if (app.showCursor) {
    const vr = app.flipped ? 7 - app.cursor.r : app.cursor.r;
    const vc = app.flipped ? 7 - app.cursor.c : app.cursor.c;
    const x = margin + vc * sqSize;
    const y = margin + vr * sqSize;
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x + 2, y + 2, sqSize - 4, sqSize - 4);
    ctx.restore();
  }

  // 10. 拖拽中浮空棋子
  if (app.drag && app.drag.active) {
    drawVectorPiece(ctx, app.drag.piece, app.drag.curX, app.drag.curY, sqSize, 1.15, true);
  }

  // 11. 粒子特效
  if (app.particles.length > 0) {
    const nextParticles = [];
    for (const p of app.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.alpha -= 0.028;
      if (p.alpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        nextParticles.push(p);
      }
    }
    app.particles = nextParticles;
  }
}

function tickFrame(now) {
  const needsLivePulse =
    !prefersReducedMotion() &&
    (app.animations.length > 0 ||
      app.particles.length > 0 ||
      Boolean(app.hintArrow) ||
      isInCheck(app.state, app.state.turn) ||
      (app.mode === 'lessons' && !app.lessonSolved));

  if (needsLivePulse) {
    renderBoard(now);
  }
  window.requestAnimationFrame(tickFrame);
}

// ============================================================
// UI 同步与反馈
// ============================================================

function setCoachFeedback(text, tone = 'normal') {
  app.lastSpokenText = text;
  const target = app.mode === 'lessons' ? els.coachFeedback : els.battleFeedback;
  target.textContent = text;
  target.className = 'coach-box';
  if (tone !== 'normal') target.classList.add(tone);
}

function updateProgressBadge() {
  els.progressBadge.textContent = `⭐ ${progress.completedLessons.length} / ${LESSONS.length} 课`;
  const totalAiWins = (progress.aiWins[1] || 0) + (progress.aiWins[2] || 0) + (progress.aiWins[3] || 0);
  els.battleStatsBadge.textContent = `人机胜场 ${totalAiWins}`;
}

function updateMuteButton() {
  els.muteBtn.textContent = sound.muted ? '🔇 静音' : '🔊 声音';
  els.muteBtn.setAttribute('aria-pressed', String(sound.muted));
}

function renderLessonGrid() {
  const doneSet = new Set(progress.completedLessons);
  els.lessonGrid.innerHTML = '';
  LESSONS.forEach((lesson, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lesson-chip';
    if (idx === app.lessonIndex) btn.classList.add('active');
    if (doneSet.has(lesson.id)) btn.classList.add('done');
    btn.innerHTML = `
      <span class="lesson-num">${doneSet.has(lesson.id) ? '✓' : lesson.id}</span>
      <span class="lesson-chip-label">${lesson.shortTitle}</span>
    `;
    btn.addEventListener('click', () => {
      sound.playSelect();
      startLesson(idx);
    });
    els.lessonGrid.appendChild(btn);
  });
}

function renderPieceGuide() {
  els.pieceGuideList.innerHTML = '';
  for (const item of PIECE_GUIDE) {
    const row = document.createElement('div');
    row.className = 'guide-row';
    row.innerHTML = `
      <div class="guide-icon">${pieceSvgMarkup(item.type, WHITE)}</div>
      <div class="guide-text"><strong>${item.name}</strong>${item.rule}</div>
    `;
    els.pieceGuideList.appendChild(row);
  }
}

function renderMoveHistory() {
  els.moveHistoryList.innerHTML = '';
  if (app.moveLog.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-hist';
    li.textContent = '还没有落子，白棋先走第一步吧！';
    els.moveHistoryList.appendChild(li);
    return;
  }

  for (let i = 0; i < app.moveLog.length; i += 2) {
    const turnNum = Math.floor(i / 2) + 1;
    const wText = app.moveLog[i] || '';
    const bText = app.moveLog[i + 1] || '';
    const li = document.createElement('li');
    li.innerHTML = `<span>${turnNum}. ${wText}</span><span>${bText}</span>`;
    els.moveHistoryList.appendChild(li);
  }
  els.moveHistoryList.scrollTop = els.moveHistoryList.scrollHeight;
}

function renderBattlePlayersBar() {
  const isBattle = app.mode === 'battle';
  els.battlePlayersBar.hidden = !isBattle;
  els.flipBtn.hidden = !isBattle;
  if (!isBattle) return;

  const status = getGameStatus(app.state);
  const inCheck = status === 'check' || status === 'checkmate';

  els.blackName.textContent = app.battleOpponent === 'ai'
    ? `${AI_TITLES[app.aiDifficulty]} (黑)`
    : '👤 玩家 2 (黑)';
  els.whiteName.textContent = app.battleOpponent === 'ai'
    ? '👑 小棋手 (白)'
    : '👑 玩家 1 (白)';

  els.cardWhite.classList.toggle('active', app.state.turn === WHITE && status !== 'checkmate' && status !== 'stalemate' && status !== 'draw');
  els.cardBlack.classList.toggle('active', app.state.turn === BLACK && status !== 'checkmate' && status !== 'stalemate' && status !== 'draw');
  els.cardWhite.classList.toggle('in-check', inCheck && app.state.turn === WHITE);
  els.cardBlack.classList.toggle('in-check', inCheck && app.state.turn === BLACK);

  const { capturedByWhite, capturedByBlack, whiteAdvantage } = getCapturedAndAdvantage(app.state.board);
  els.whiteCaptured.innerHTML = capturedByWhite
    .map((p) => `<span class="captured-mini" title="已吃黑${PIECE_NAMES[p.type]}">${pieceSvgMarkup(p.type, BLACK)}</span>`)
    .join('');
  els.blackCaptured.innerHTML = capturedByBlack
    .map((p) => `<span class="captured-mini" title="已吃白${PIECE_NAMES[p.type]}">${pieceSvgMarkup(p.type, WHITE)}</span>`)
    .join('');

  if (whiteAdvantage > 0) {
    els.whiteAdv.hidden = false;
    els.whiteAdv.textContent = `+${whiteAdvantage}`;
    els.blackAdv.hidden = true;
  } else if (whiteAdvantage < 0) {
    els.blackAdv.hidden = false;
    els.blackAdv.textContent = `+${Math.abs(whiteAdvantage)}`;
    els.whiteAdv.hidden = true;
  } else {
    els.whiteAdv.hidden = true;
    els.blackAdv.hidden = true;
  }
}

function updateStatusBanner() {
  els.statusBanner.className = 'status-banner';

  if (app.mode === 'lessons') {
    const lesson = getCurrentLesson();
    if (app.lessonSolved) {
      els.statusBanner.classList.add('victory');
      els.statusBanner.textContent = `🏆 ${lesson.title} · 已通关！`;
    } else if (app.busy) {
      els.statusBanner.textContent = '♟️ 黑棋正在应招...';
    } else {
      els.statusBanner.textContent = `🎓 ${lesson.title} · 轮到白棋行动`;
    }
    return;
  }

  const status = getGameStatus(app.state);
  const sideText = app.state.turn === WHITE ? '白棋' : (app.battleOpponent === 'ai' ? '电脑黑棋' : '黑棋');

  if (status === 'checkmate') {
    const winner = app.state.turn === WHITE ? '黑棋' : '白棋';
    els.statusBanner.classList.add('victory');
    els.statusBanner.textContent = `👑 将死！${winner} 赢得胜利！`;
  } else if (status === 'stalemate') {
    els.statusBanner.classList.add('victory');
    els.statusBanner.textContent = '🤝 逼和！双方握手言和';
  } else if (status === 'draw') {
    els.statusBanner.classList.add('victory');
    els.statusBanner.textContent = '🤝 和棋！棋逢对手';
  } else if (status === 'check') {
    els.statusBanner.classList.add('alert');
    els.statusBanner.textContent = app.busy
      ? '⚠️ 将军！电脑正在思考解将...'
      : `⚠️ 将军！${sideText} 必须立刻保护国王！`;
  } else if (app.busy) {
    els.statusBanner.textContent = `🤖 ${AI_TITLES[app.aiDifficulty]} 正在思考...`;
  } else {
    els.statusBanner.textContent = `⚔️ 轮到 ${sideText} 走棋`;
  }
}

function syncUI() {
  const isLessons = app.mode === 'lessons';
  els.tabLessons.classList.toggle('active', isLessons);
  els.tabLessons.setAttribute('aria-selected', String(isLessons));
  els.tabBattle.classList.toggle('active', !isLessons);
  els.tabBattle.setAttribute('aria-selected', String(!isLessons));

  els.lessonPanel.hidden = !isLessons;
  els.battlePanel.hidden = isLessons;

  if (isLessons) {
    const lesson = getCurrentLesson();
    els.lessonCounter.textContent = `第 ${lesson.id} / ${LESSONS.length} 课`;
    els.lessonBadge.textContent = lesson.badge;
    els.lessonTitle.textContent = lesson.title;
    els.lessonGoal.textContent = lesson.goalText;
    els.lessonWinCard.hidden = !app.lessonSolved;
    if (app.lessonSolved) {
      els.lessonExplain.textContent = lesson.explain;
      els.nextLessonBtn.textContent = app.lessonIndex < LESSONS.length - 1
        ? '下一课 ➔'
        : '⚔️ 进入实战对战！';
    }
    renderLessonGrid();
  } else {
    els.vsAiBtn.classList.toggle('active', app.battleOpponent === 'ai');
    els.vsPvpBtn.classList.toggle('active', app.battleOpponent === 'pvp');
    els.aiDiffGroup.hidden = app.battleOpponent !== 'ai';
    els.diffBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.diff) === app.aiDifficulty);
    });
    renderMoveHistory();
  }

  els.undoBtn.disabled = app.undoStack.length === 0;
  els.hintBtn.disabled = (isLessons && app.lessonSolved) || app.busy;

  renderBattlePlayersBar();
  updateStatusBanner();
  updateProgressBadge();
  updateMuteButton();
  renderBoard();
}

// ============================================================
// 教学模式与对战模式切换 & 初始化
// ============================================================

function closeModals() {
  els.promoModal.hidden = true;
  els.gameoverModal.hidden = true;
  app.pendingPromotion = null;
}

function startLesson(index) {
  clearPendingTimer();
  closeModals();
  app.mode = 'lessons';
  app.lessonIndex = Math.max(0, Math.min(LESSONS.length - 1, index));
  app.lessonSolved = false;
  app.flipped = false;
  const lesson = getCurrentLesson();
  app.state = createLessonState(lesson);
  app.undoStack = [];
  app.moveLog = [];
  app.selected = null;
  app.legalForSelected = [];
  app.hintArrow = null;
  app.animations = [];
  app.particles = [];
  const startCursor = squareToCoords(lesson.sampleMoves?.[0]?.from);
  app.cursor = startCursor || { r: 6, c: 4 };

  setCoachFeedback(`🎯 ${lesson.goalText}`, 'normal');
  syncUI();
}

function startBattle(opponent = app.battleOpponent, difficulty = app.aiDifficulty) {
  clearPendingTimer();
  closeModals();
  app.mode = 'battle';
  app.battleOpponent = opponent;
  app.aiDifficulty = difficulty;
  progress.preferredDifficulty = difficulty;
  saveProgress(progress);

  app.state = createInitialState();
  app.undoStack = [];
  app.moveLog = [];
  app.selected = null;
  app.legalForSelected = [];
  app.hintArrow = null;
  app.animations = [];
  app.particles = [];
  app.cursor = { r: 6, c: 4 };

  const intro = opponent === 'ai'
    ? `🤖 对手是 ${AI_TITLES[difficulty]}！白棋先行，点击任意白棋开始你的开局吧！`
    : '👥 双人同屏对弈开始！白棋先行，双方轮流在棋盘上落子。';
  setCoachFeedback(intro, 'normal');
  syncUI();
}

// ============================================================
// 升变弹窗
// ============================================================

function openPromotionModal(from, to, color) {
  app.pendingPromotion = { from, to, color };
  const choices = [
    { type: 'Q', label: '皇后', sub: '9分 · 最强全能 (1)' },
    { type: 'R', label: '车', sub: '5分 · 直线猛将 (2)' },
    { type: 'B', label: '象', sub: '3分 · 斜线奇兵 (3)' },
    { type: 'N', label: '马', sub: '3分 · 越子骑士 (4)' },
  ];

  els.promoOptions.innerHTML = '';
  for (const ch of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'promo-btn';
    btn.innerHTML = `
      <span class="promo-svg">${pieceSvgMarkup(ch.type, color)}</span>
      <span class="promo-label">${ch.label}</span>
      <span class="promo-sub">${ch.sub}</span>
    `;
    btn.addEventListener('click', () => choosePromotion(ch.type));
    els.promoOptions.appendChild(btn);
  }
  els.promoModal.hidden = false;
}

function choosePromotion(promoType) {
  if (!app.pendingPromotion) return;
  const { from, to } = app.pendingPromotion;
  app.pendingPromotion = null;
  els.promoModal.hidden = true;
  executeMove({ from, to, promotion: promoType }, false);
}

// ============================================================
// 落子执行：音效、教学判定、AI 应答与对局结算
// ============================================================

function playMoveFeedbackAudio(move, nextStatus) {
  if (nextStatus === 'checkmate') {
    sound.playWin();
  } else if (move.promotion) {
    sound.playPromotion();
  } else if (move.castling) {
    sound.playCastling();
  } else if (nextStatus === 'check') {
    sound.playCheck();
  } else if (move.captured) {
    sound.playCapture();
  } else {
    sound.playMove();
  }
}

function handleLessonPostMove(prevState, move) {
  const lesson = getCurrentLesson();
  const result = lesson.evaluate(app.state, move);

  if (result.status === 'won') {
    app.lessonSolved = true;
    if (!progress.completedLessons.includes(lesson.id)) {
      progress.completedLessons.push(lesson.id);
      progress.completedLessons.sort((a, b) => a - b);
      saveProgress(progress);
    }
    spawnSparkles(move.to.r, move.to.c, '#f59e0b', 22);
    if (move.promotion) {
      sound.playPromotion();
    } else if (move.castling) {
      sound.playCastling();
    } else {
      sound.playWin();
    }
    sound.speak(lesson.voiceKey || 'win', result.message);
    setCoachFeedback(`🎉 ${result.message}`, 'success');
    syncUI();
    return;
  }

  if (result.status === 'continue' && result.replyMove) {
    playMoveFeedbackAudio(move, getGameStatus(app.state));
    spawnSparkles(move.to.r, move.to.c, '#f59e0b', 12);
    setCoachFeedback(`✨ ${result.message}`, 'success');
    if (result.voiceKey) sound.speak(result.voiceKey);
    app.busy = true;
    syncUI();

    const delay = prefersReducedMotion() ? 160 : 480;
    app.pendingTimer = window.setTimeout(() => {
      app.pendingTimer = null;
      app.busy = false;
      const replyNext = applyMove(app.state, result.replyMove);
      if (replyNext) {
        app.state = replyNext;
        triggerMoveAnimation(replyNext.lastMove, false);
        sound.playMove();
      }
      syncUI();
    }, delay);
    return;
  }

  // status === 'retry'：友好提示并自动退回这一步，让小朋友立刻再试！
  sound.playWrong();
  sound.speak('wrong');
  setCoachFeedback(`💡 ${result.message}`, 'warn');
  app.busy = true;
  syncUI();

  const revertDelay = prefersReducedMotion() ? 280 : 720;
  app.pendingTimer = window.setTimeout(() => {
    app.pendingTimer = null;
    app.busy = false;
    app.state = prevState;
    if (app.undoStack.length > 0) app.undoStack.pop();
    syncUI();
  }, revertDelay);
}

function handleBattlePostMove(move) {
  const status = getGameStatus(app.state);
  playMoveFeedbackAudio(move, status);

  if (move.promotion) {
    spawnSparkles(move.to.r, move.to.c, '#f59e0b', 18);
    if (status !== 'checkmate') sound.speak('promotion');
  } else if (move.castling) {
    spawnSparkles(move.to.r, move.to.c, '#38bdf8', 14);
    sound.speak('castling');
  } else if (move.captured) {
    spawnSparkles(move.to.r, move.to.c, '#fb7185', 10);
  }

  if (status === 'checkmate') {
    const winner = app.state.turn === WHITE ? BLACK : WHITE;
    const kingPos = findKing(app.state.board, app.state.turn);
    if (kingPos) spawnSparkles(kingPos.r, kingPos.c, '#f59e0b', 26);
    sound.speak('checkmate');

    let title = '🏆 将死！对局结束';
    let desc = '';
    if (app.battleOpponent === 'ai') {
      if (winner === WHITE) {
        progress.aiWins[app.aiDifficulty] = (progress.aiWins[app.aiDifficulty] || 0) + 1;
        saveProgress(progress);
        title = '👑 完美将死！你赢了！';
        desc = `太厉害了！你战胜了 ${AI_TITLES[app.aiDifficulty]}，真是小小国际象棋大师！`;
      } else {
        title = '🤖 电脑完成将死';
        desc = `${AI_TITLES[app.aiDifficulty]} 这一局略胜一筹！点“再战一局”或者试试悔棋复盘吧！`;
      }
    } else {
      progress.pvpGames = (progress.pvpGames || 0) + 1;
      saveProgress(progress);
      title = winner === WHITE ? '👑 白棋（玩家 1）将死获胜！' : '👑 黑棋（玩家 2）将死获胜！';
      desc = '精彩的双人同屏对决！要不要再来一局？';
    }

    setCoachFeedback(desc, winner === WHITE ? 'success' : 'warn');
    syncUI();
    els.gameoverTitle.textContent = title;
    els.gameoverDesc.textContent = desc;
    els.gameoverModal.hidden = false;
    return;
  }

  if (status === 'stalemate' || status === 'draw') {
    const isStale = status === 'stalemate';
    const title = isStale ? '🤝 逼和！平局' : '🤝 和棋！平局';
    const desc = isStale
      ? '轮到行棋的一方未被将军却无路可走，按照国际象棋规则判为逼和！'
      : '双方子力不足以将死对方，或达到重复/50步规则，本局握手言和！';
    setCoachFeedback(desc, 'warn');
    syncUI();
    els.gameoverTitle.textContent = title;
    els.gameoverDesc.textContent = desc;
    els.gameoverModal.hidden = false;
    return;
  }

  if (status === 'check') {
    sound.speak('check');
    setCoachFeedback(`⚠️ 将军！${formatMoveText(move)} 正在威胁对方国王！`, 'danger');
  } else {
    setCoachFeedback(`♟️ 上一步：${formatMoveText(move)}`, 'normal');
  }

  syncUI();

  // 如果轮到电脑（黑棋），延迟一小会儿让 AI 思考并走棋
  if (app.battleOpponent === 'ai' && app.state.turn === BLACK) {
    app.busy = true;
    updateStatusBanner();
    const delay = prefersReducedMotion() ? 90 : 340;
    app.pendingTimer = window.setTimeout(() => {
      app.pendingTimer = null;
      app.busy = false;
      const aiMove = chooseAiMove(app.state, app.aiDifficulty);
      if (aiMove) {
        executeMove(aiMove, false, true);
      } else {
        syncUI();
      }
    }, delay);
  }
}

function executeMove(moveInput, skipSlide = false, isAiMove = false) {
  const prevState = app.state;
  const nextState = applyMove(prevState, moveInput);
  if (!nextState) return false;

  app.undoStack.push({
    state: prevState,
    moveLogLen: app.moveLog.length,
  });

  app.state = nextState;
  app.selected = null;
  app.legalForSelected = [];
  app.hintArrow = null;
  app.moveLog.push(formatMoveText(nextState.lastMove));

  triggerMoveAnimation(nextState.lastMove, skipSlide);

  if (app.mode === 'lessons') {
    if (!isAiMove) {
      handleLessonPostMove(prevState, nextState.lastMove);
    }
  } else {
    handleBattlePostMove(nextState.lastMove);
  }

  return true;
}

// ============================================================
// 棋盘交互逻辑（点击选子、拖放走棋、升变判定）
// ============================================================

function selectSquare(r, c) {
  const piece = app.state.board[r][c];
  if (piece && piece.color === app.state.turn) {
    app.selected = { r, c };
    app.legalForSelected = getLegalMoves(app.state, { r, c });
    sound.playSelect();
    renderBoard();
    return true;
  }
  app.selected = null;
  app.legalForSelected = [];
  renderBoard();
  return false;
}

function tryMoveFromSelection(toR, toC, skipSlide = false) {
  if (!app.selected) return false;
  const matching = app.legalForSelected.filter((m) => m.to.r === toR && m.to.c === toC);
  if (matching.length === 0) return false;

  // 若包含升变，弹出升变选择框
  if (matching.some((m) => m.promotion)) {
    const piece = app.state.board[app.selected.r][app.selected.c];
    openPromotionModal({ ...app.selected }, { r: toR, c: toC }, piece.color);
    return true;
  }

  return executeMove(matching[0], skipSlide);
}

function handleSquareActivate(r, c) {
  if (!canHumanMoveCurrentSide()) return;
  sound.init();

  if (app.selected) {
    if (app.selected.r === r && app.selected.c === c) {
      app.selected = null;
      app.legalForSelected = [];
      renderBoard();
      return;
    }
    if (tryMoveFromSelection(r, c, false)) {
      return;
    }
  }

  selectSquare(r, c);
}

// 指针事件：兼容点击 + 拖拽
els.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if (!canHumanMoveCurrentSide()) return;
  sound.init();
  app.showCursor = false;

  const hit = clientToBoard(e.clientX, e.clientY);
  if (!hit) return;

  // 若已选中棋子并点在合法落点上，立刻落子
  if (app.selected && app.legalForSelected.some((m) => m.to.r === hit.r && m.to.c === hit.c)) {
    tryMoveFromSelection(hit.r, hit.c, false);
    return;
  }

  const piece = app.state.board[hit.r][hit.c];
  if (piece && piece.color === app.state.turn) {
    const alreadySame = app.selected && app.selected.r === hit.r && app.selected.c === hit.c;
    app.selected = { r: hit.r, c: hit.c };
    app.legalForSelected = getLegalMoves(app.state, { r: hit.r, c: hit.c });
    sound.playSelect();
    app.drag = {
      from: { r: hit.r, c: hit.c },
      piece: { ...piece },
      startX: hit.x,
      startY: hit.y,
      curX: hit.x,
      curY: hit.y,
      active: false,
      wasAlreadySelected: alreadySame,
    };
    try {
      els.canvas.setPointerCapture(e.pointerId);
    } catch {
      // 忽略不支持指针捕获
    }
    renderBoard();
  } else {
    app.selected = null;
    app.legalForSelected = [];
    renderBoard();
  }
});

els.canvas.addEventListener('pointermove', (e) => {
  if (!app.drag) return;
  const rect = els.canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  app.drag.curX = x;
  app.drag.curY = y;
  if (!app.drag.active && Math.hypot(x - app.drag.startX, y - app.drag.startY) > 7) {
    app.drag.active = true;
  }
  if (app.drag.active) {
    renderBoard();
  }
});

function finishDrag(e) {
  if (!app.drag) return;
  const drag = app.drag;
  app.drag = null;

  if (drag.active) {
    const hit = clientToBoard(e.clientX, e.clientY);
    if (hit && (hit.r !== drag.from.r || hit.c !== drag.from.c)) {
      app.selected = drag.from;
      app.legalForSelected = getLegalMoves(app.state, drag.from);
      if (tryMoveFromSelection(hit.r, hit.c, true)) {
        return;
      }
    }
  } else if (drag.wasAlreadySelected) {
    // 单击已选中的同一棋子时取消选中
    app.selected = null;
    app.legalForSelected = [];
  }
  renderBoard();
}

els.canvas.addEventListener('pointerup', finishDrag);
els.canvas.addEventListener('pointercancel', () => {
  app.drag = null;
  renderBoard();
});

// ============================================================
// 悔棋 / 提示 / 重开 / 朗读 / 快捷键
// ============================================================

function handleUndo() {
  if (app.undoStack.length === 0) return;
  clearPendingTimer();
  closeModals();
  sound.playSelect();

  // 人机模式下一次回退两步（AI 的应答 + 玩家的上一手），直接回到玩家回合
  let stepsToPop = 1;
  if (app.mode === 'battle' && app.battleOpponent === 'ai' && app.state.turn === WHITE && app.undoStack.length >= 2) {
    stepsToPop = 2;
  }

  let snap = null;
  for (let i = 0; i < stepsToPop && app.undoStack.length > 0; i++) {
    snap = app.undoStack.pop();
  }
  if (!snap) return;

  app.state = snap.state;
  app.moveLog.length = snap.moveLogLen;
  app.selected = null;
  app.legalForSelected = [];
  app.hintArrow = null;
  if (app.mode === 'lessons') {
    app.lessonSolved = false;
    setCoachFeedback(`↩️ 已悔棋！重新思考一下：${getCurrentLesson().goalText}`, 'normal');
  } else {
    setCoachFeedback('↩️ 已悔棋，换一步更妙的走法试试吧！', 'normal');
  }
  syncUI();
}

function handleHint() {
  if (app.busy) return;
  sound.init();
  sound.playHint();

  if (app.mode === 'lessons') {
    if (app.lessonSolved) return;
    const lesson = getCurrentLesson();
    const move = getLessonHintMove(lesson, app.state);
    if (move) {
      app.hintArrow = { from: { ...move.from }, to: { ...move.to } };
      app.selected = { ...move.from };
      app.legalForSelected = getLegalMoves(app.state, move.from);
    }
    setCoachFeedback(`💡 小提示：${lesson.hint}`, 'warn');
    sound.speak('hint', lesson.hint);
    renderBoard();
    return;
  }

  const status = getGameStatus(app.state);
  if (status === 'checkmate' || status === 'stalemate' || status === 'draw') return;
  const best = chooseAiMove(app.state, 2);
  if (!best) return;
  app.hintArrow = { from: { ...best.from }, to: { ...best.to } };
  app.selected = { ...best.from };
  app.legalForSelected = getLegalMoves(app.state, best.from);
  const tip = `💡 推荐走法：${formatMoveText(best)}`;
  setCoachFeedback(tip, 'warn');
  sound.speak('hint', tip);
  renderBoard();
}

function handleRestart() {
  sound.playSelect();
  if (app.mode === 'lessons') {
    startLesson(app.lessonIndex);
  } else {
    startBattle(app.battleOpponent, app.aiDifficulty);
  }
}

function handleSpeak() {
  sound.init();
  if (sound.muted) {
    sound.setMuted(false);
    progress.muted = false;
    saveProgress(progress);
    updateMuteButton();
  }
  if (app.mode === 'lessons') {
    const lesson = getCurrentLesson();
    const text = app.lessonSolved ? lesson.explain : `${lesson.title}。${lesson.goalText}`;
    sound.speak(null, text);
  } else {
    const text = els.statusBanner.textContent || app.lastSpokenText || '轮到你走棋啦！';
    sound.speak(null, text);
  }
}

// ============================================================
// 事件绑定
// ============================================================

els.tabLessons.addEventListener('click', () => {
  sound.playSelect();
  startLesson(app.lessonIndex);
});

els.tabBattle.addEventListener('click', () => {
  sound.playSelect();
  startBattle(app.battleOpponent, app.aiDifficulty);
  sound.speak('battle_start');
});

els.vsAiBtn.addEventListener('click', () => {
  sound.playSelect();
  startBattle('ai', app.aiDifficulty);
});

els.vsPvpBtn.addEventListener('click', () => {
  sound.playSelect();
  startBattle('pvp', app.aiDifficulty);
});

els.diffBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playSelect();
    const diff = Number(btn.dataset.diff);
    startBattle('ai', diff);
  });
});

els.flipBtn.addEventListener('click', () => {
  sound.playSelect();
  app.flipped = !app.flipped;
  renderBoard();
});

els.undoBtn.addEventListener('click', handleUndo);
els.hintBtn.addEventListener('click', handleHint);
els.restartBtn.addEventListener('click', handleRestart);
els.speakBtn.addEventListener('click', handleSpeak);

els.muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  progress.muted = muted;
  saveProgress(progress);
  updateMuteButton();
  if (!muted) sound.playSelect();
});

els.nextLessonBtn.addEventListener('click', () => {
  sound.playSelect();
  if (app.lessonIndex < LESSONS.length - 1) {
    startLesson(app.lessonIndex + 1);
  } else {
    startBattle('ai', app.aiDifficulty);
  }
});

els.promoCancelBtn.addEventListener('click', () => {
  sound.playSelect();
  closeModals();
  renderBoard();
});

els.gameoverRematchBtn.addEventListener('click', () => {
  sound.playSelect();
  startBattle(app.battleOpponent, app.aiDifficulty);
});

els.gameoverReviewBtn.addEventListener('click', () => {
  sound.playSelect();
  els.gameoverModal.hidden = true;
});

// 键盘完整支持（方向键 + Enter/Space + Z 悔棋 + H 提示 + 1-4 升变）
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  // 升变弹窗快捷键
  if (!els.promoModal.hidden) {
    if (e.key === '1') choosePromotion('Q');
    else if (e.key === '2') choosePromotion('R');
    else if (e.key === '3') choosePromotion('B');
    else if (e.key === '4') choosePromotion('N');
    else if (e.key === 'Escape') {
      closeModals();
      renderBoard();
    }
    return;
  }

  if (!els.gameoverModal.hidden) {
    if (e.key === 'Escape') {
      els.gameoverModal.hidden = true;
    }
    return;
  }

  const tag = document.activeElement?.tagName;
  const onInteractiveControl = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY';

  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    app.showCursor = true;
    const dir = app.flipped ? -1 : 1;
    if (e.key === 'ArrowUp') app.cursor.r = Math.max(0, Math.min(7, app.cursor.r - dir));
    if (e.key === 'ArrowDown') app.cursor.r = Math.max(0, Math.min(7, app.cursor.r + dir));
    if (e.key === 'ArrowLeft') app.cursor.c = Math.max(0, Math.min(7, app.cursor.c - dir));
    if (e.key === 'ArrowRight') app.cursor.c = Math.max(0, Math.min(7, app.cursor.c + dir));
    renderBoard();
    return;
  }

  if ((e.key === 'Enter' || e.key === ' ') && (!onInteractiveControl || document.activeElement === els.canvas)) {
    if (app.showCursor) {
      e.preventDefault();
      handleSquareActivate(app.cursor.r, app.cursor.c);
    }
    return;
  }

  if (e.key === 'Escape') {
    app.selected = null;
    app.legalForSelected = [];
    app.hintArrow = null;
    renderBoard();
    return;
  }

  if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault();
    handleUndo();
    return;
  }

  if (e.key === 'h' || e.key === 'H') {
    e.preventDefault();
    handleHint();
  }
});

// 响应式画布监听
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(els.boardShell);
} else {
  window.addEventListener('resize', resizeCanvas);
}

// ============================================================
// 启动初始化
// ============================================================

renderPieceGuide();
startLesson(0);
resizeCanvas();
window.requestAnimationFrame(tickFrame);
