// 对称织锦与像素画坊 (mosaic-weaver) - HiDPI 织机画布渲染、拖拽连涂、3×3 壁纸平铺与装裱导出主控
import {
  GRID_SIZES,
  SYMMETRY_MODES,
  TILE_SHAPES,
  PALETTES,
  createEmptyGrid,
  cloneGrid,
  cellsEqual,
  rotateTriCW,
  getSymmetricTargets,
  applySymmetryStroke,
  computeAxisDistance,
  evaluateBlueprint,
  colToLetter,
  formatCoord,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:mosaic-weaver:v1';
const LOGICAL_SIZE = 520;
const GRID_ORIGIN_X = 30;
const GRID_ORIGIN_Y = 30;
const GRID_DRAW_SIZE = 480; // 480 可同时被 8(60)、10(48)、12(40) 整除，像素级零模糊！

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawMosaicCell(ctx, x, y, cellSize, cell, alpha = 1) {
  if (!cell) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const pad = Math.max(1.5, cellSize * 0.06);
  const inner = cellSize - pad * 2;
  const ix = x + pad;
  const iy = y + pad;
  const radius = Math.max(4, cellSize * 0.16);

  if (cell.shape === 'pixel') {
    roundedRectPath(ctx, ix, iy, inner, inner, radius);
    ctx.fillStyle = cell.color;
    ctx.fill();

    // 瓷釉左上高光
    roundedRectPath(
      ctx,
      ix + inner * 0.1,
      iy + inner * 0.09,
      inner * 0.8,
      inner * 0.26,
      radius * 0.6,
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    roundedRectPath(ctx, ix, iy, inner, inner, radius);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (cell.shape === 'diamond') {
    // 浅瓷底衬
    roundedRectPath(ctx, ix, iy, inner, inner, radius * 0.75);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
    ctx.fill();

    const cx = x + cellSize / 2;
    const cy = y + cellSize / 2;
    const half = inner * 0.48;

    ctx.beginPath();
    ctx.moveTo(cx, cy - half);
    ctx.lineTo(cx + half, cy);
    ctx.lineTo(cx, cy + half);
    ctx.lineTo(cx - half, cy);
    ctx.closePath();
    ctx.fillStyle = cell.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // 菱形内刻面高光
    const innerHalf = half * 0.52;
    ctx.beginPath();
    ctx.moveTo(cx, cy - innerHalf);
    ctx.lineTo(cx + innerHalf, cy);
    ctx.lineTo(cx, cy + innerHalf);
    ctx.lineTo(cx - innerHalf, cy);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fill();
  } else if (cell.shape === 'tri') {
    // 双色斜切三角拼块：先铺副色底衬，再绘主色直角三角形
    roundedRectPath(ctx, ix, iy, inner, inner, radius * 0.55);
    ctx.save();
    ctx.clip();

    ctx.fillStyle = cell.bgColor || '#EFF6FF';
    ctx.fillRect(ix, iy, inner, inner);

    ctx.beginPath();
    const rot = ((cell.rot || 0) % 4 + 4) % 4;
    if (rot === 0) {
      // ◢ 右下角
      ctx.moveTo(ix + inner, iy);
      ctx.lineTo(ix + inner, iy + inner);
      ctx.lineTo(ix, iy + inner);
    } else if (rot === 1) {
      // ◣ 左下角
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + inner, iy + inner);
      ctx.lineTo(ix, iy + inner);
    } else if (rot === 2) {
      // ◤ 左上角
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + inner, iy);
      ctx.lineTo(ix, iy + inner);
    } else {
      // ◥ 右上角
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + inner, iy);
      ctx.lineTo(ix + inner, iy + inner);
    }
    ctx.closePath();
    ctx.fillStyle = cell.color;
    ctx.fill();

    // 斜切金丝釉线
    ctx.beginPath();
    if (rot === 0 || rot === 2) {
      ctx.moveTo(ix + inner, iy);
      ctx.lineTo(ix, iy + inner);
    } else {
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + inner, iy + inner);
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();

    roundedRectPath(ctx, ix, iy, inner, inner, radius * 0.55);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.restore();
}

class MosaicWeaverGame {
  constructor() {
    this.progress = this.loadProgress();
    this.mode = 'challenge'; // 'challenge' | 'studio'
    this.levelIdx = 0;
    this.level = LEVELS[0];

    // 当前画布状态
    this.gridSize = 8;
    this.grid = createEmptyGrid(8);
    this.lockedSet = new Set();
    this.undoStack = [];

    // 自由画坊独立持久画布缓存
    this.studioState = {
      size: 10,
      symmetry: 'kaleidoscope',
      paletteId: 'porcelain',
      grid: createEmptyGrid(10),
      undoStack: [],
    };

    // 画笔与色盘状态
    this.paletteId = 'neon';
    this.colorIdx = 0;
    this.shape = 'pixel';
    this.triRot = 0;
    this.tool = 'brush'; // 'brush' | 'picker' | 'eraser'

    // 关卡辅助与判分状态
    this.showBlueprint = true;
    this.wrongChecks = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.highlightedCipherRow = -1;
    this.errorFlashCells = [];
    this.errorFlashTimer = null;

    // 指针与键盘光标状态
    this.hoverCell = null;
    this.cursor = { r: 0, c: 0 };
    this.keyboardActive = false;
    this.dragging = false;
    this.strokeBaseGrid = null;
    this.strokeChangedCount = 0;
    this.dragMovedCell = false;
    this.downCellKey = null;

    // 弹窗状态
    this.modalType = 'wallpaper'; // 'wallpaper' | 'framed'
    this.showWallpaperSeams = true;

    this.bindDOM();
    this.setupCanvases();
    this.bindEvents();
    this.loadLevel(0, false);
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LEVELS.length);
    } catch {
      return {};
    }
  }

  saveProgress(levelId, stars) {
    const prev = this.progress[levelId] || 0;
    if (stars > prev) {
      this.progress[levelId] = stars;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
      } catch {
        // 隐私模式忽略存储异常
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elStudioConfigBar = document.getElementById('studio-config-bar');
    this.elStudioSizeBtns = document.getElementById('studio-size-btns');
    this.elStudioSymBtns = document.getElementById('studio-sym-btns');
    this.elStudioInspireBtn = document.getElementById('studio-inspire-btn');

    this.elMascot = document.getElementById('mascot-badge');
    this.elPrompt = document.getElementById('prompt-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elModeTag = document.getElementById('mode-tag');
    this.canvas = document.getElementById('mosaic-canvas');
    this.elAxisReadout = document.getElementById('axis-readout');
    this.elBlueprintBtn = document.getElementById('blueprint-btn');

    this.elChallengePanel = document.getElementById('challenge-panel');
    this.targetCanvas = document.getElementById('target-canvas');
    this.elTargetCaption = document.getElementById('target-caption');
    this.elProgressPct = document.getElementById('progress-pct');
    this.elProgressBar = document.getElementById('progress-bar');
    this.elProgressDetail = document.getElementById('progress-detail');
    this.elWrongPill = document.getElementById('wrong-pill');

    this.elCipherPanel = document.getElementById('cipher-panel');
    this.elCipherList = document.getElementById('cipher-list');

    this.elStudioPanel = document.getElementById('studio-panel');
    this.elStudioTileCount = document.getElementById('studio-tile-count');
    this.elStudioPreviewBtn = document.getElementById('studio-preview-btn');
    this.elStudioExportBtn = document.getElementById('studio-export-btn');

    this.elPaletteLockTag = document.getElementById('palette-lock-tag');
    this.elPaletteTabs = document.getElementById('palette-tabs');
    this.elColorSwatches = document.getElementById('color-swatches');

    this.elShapeButtons = document.getElementById('shape-buttons');
    this.elTriRotateBar = document.getElementById('tri-rotate-bar');
    this.elTriOrientBtns = document.getElementById('tri-orient-btns');
    this.elRotateBtn = document.getElementById('rotate-btn');

    this.elToolBrush = document.getElementById('tool-brush');
    this.elToolPicker = document.getElementById('tool-picker');
    this.elToolEraser = document.getElementById('tool-eraser');
    this.elUndoBtn = document.getElementById('undo-btn');
    this.elClearBtn = document.getElementById('clear-btn');

    this.elChallengeActions = document.getElementById('challenge-actions');
    this.elCheckBtn = document.getElementById('check-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elErrorBtn = document.getElementById('error-btn');
    this.elLevelWallpaperBtn = document.getElementById('level-wallpaper-btn');

    this.elFeedback = document.getElementById('feedback-box');
    this.elNextBar = document.getElementById('next-bar');
    this.elEarnedStars = document.getElementById('earned-stars');
    this.elNextBtn = document.getElementById('next-btn');

    this.elModal = document.getElementById('preview-modal');
    this.elModalTitle = document.getElementById('modal-title');
    this.elModalDesc = document.getElementById('modal-desc');
    this.modalCanvas = document.getElementById('modal-canvas');
    this.elModalCloseBtn = document.getElementById('modal-close-btn');
    this.elModalSeamBtn = document.getElementById('modal-seam-btn');
    this.elModalDownloadBtn = document.getElementById('modal-download-btn');
  }

  setupCanvases() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.ctx = this.canvas.getContext('2d');
    this.canvas.width = LOGICAL_SIZE * this.dpr;
    this.canvas.height = LOGICAL_SIZE * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.targetCtx = this.targetCanvas.getContext('2d');
    this.targetCanvas.width = 108 * this.dpr;
    this.targetCanvas.height = 108 * this.dpr;
    this.targetCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.modalCtx = this.modalCanvas.getContext('2d');
  }

  get activePalette() {
    return PALETTES[this.paletteId] || PALETTES.porcelain;
  }

  get activeColorHex() {
    const colors = this.activePalette.colors;
    return colors[this.colorIdx]?.hex || colors[0].hex;
  }

  get activeBrushSymmetry() {
    if (this.mode === 'studio') return this.studioState.symmetry;
    return this.level.brushMode;
  }

  get activeAxisVisual() {
    if (this.mode === 'studio') return this.studioState.symmetry;
    return this.level.symmetryAxis;
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.mode === 'studio') {
        sound.speak('studio', this.elPrompt.textContent);
      } else {
        const chap = CHAPTERS.find((c) => c.id === this.level.chapter);
        sound.speak(chap ? chap.voiceKey : 'ch1', this.level.prompt);
      }
    });

    this.elBlueprintBtn.addEventListener('click', () => {
      sound.playClick();
      this.showBlueprint = !this.showBlueprint;
      this.updateBlueprintBtn();
      this.renderCanvas();
    });

    this.elRotateBtn.addEventListener('click', () => {
      this.rotateTriangle(1);
    });

    this.elToolBrush.addEventListener('click', () => this.setTool('brush'));
    this.elToolPicker.addEventListener('click', () => this.setTool('picker'));
    this.elToolEraser.addEventListener('click', () => this.setTool('eraser'));
    this.elUndoBtn.addEventListener('click', () => this.undo());
    this.elClearBtn.addEventListener('click', () => this.clearUnlocked(true));

    this.elCheckBtn.addEventListener('click', () => this.checkChallenge());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elErrorBtn.addEventListener('click', () => this.highlightErrors());
    this.elLevelWallpaperBtn.addEventListener('click', () =>
      this.openWallpaperModal(),
    );

    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx + 1 < LEVELS.length) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.enterStudioMode(true);
      }
    });

    this.elStudioInspireBtn.addEventListener('click', () =>
      this.generateStudioInspiration(),
    );
    this.elStudioPreviewBtn.addEventListener('click', () =>
      this.openWallpaperModal(),
    );
    this.elStudioExportBtn.addEventListener('click', () =>
      this.openFramedExportModal(true),
    );

    this.elModalCloseBtn.addEventListener('click', () => this.closeModal());
    this.elModal.addEventListener('click', (e) => {
      if (e.target === this.elModal) this.closeModal();
    });
    this.elModalSeamBtn.addEventListener('click', () => {
      sound.playClick();
      this.showWallpaperSeams = !this.showWallpaperSeams;
      this.elModalSeamBtn.textContent = this.showWallpaperSeams
        ? '✨ 分隔金线：开'
        : '✨ 分隔金线：关';
      this.renderWallpaperCanvas();
    });
    this.elModalDownloadBtn.addEventListener('click', () => {
      sound.playClick();
      this.downloadModalCanvas();
    });

    // 画布 Pointer 触摸/鼠标拖拽连续涂色
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
        return;
      }
      const cell = this.pointerToCell(e);
      if (!cell) return;
      e.preventDefault();
      this.keyboardActive = false;
      this.cursor = { r: cell.r, c: cell.c };
      this.hoverCell = cell;
      this.canvas.setPointerCapture?.(e.pointerId);

      if (this.tool === 'picker') {
        this.pickCellAttributes(cell.r, cell.c);
        return;
      }

      const key = `${cell.r},${cell.c}`;
      if (this.lockedSet.has(key)) {
        sound.playLocked();
        this.setFeedback(
          'warn',
          '这格是固定好的起点基石（带金色小圆点），不用修改它哦！',
        );
        this.renderCanvas();
        return;
      }

      this.dragging = true;
      this.strokeBaseGrid = cloneGrid(this.grid);
      this.strokeChangedCount = 0;
      this.dragMovedCell = false;
      this.downCellKey = key;

      // 若点击处已有同色三角块且是画笔，单击原地顺时针旋转它
      const existing = this.grid[cell.r][cell.c];
      if (
        this.tool === 'brush' &&
        this.shape === 'tri' &&
        existing &&
        existing.shape === 'tri' &&
        existing.color === this.activeColorHex
      ) {
        this.triRot = rotateTriCW(existing.rot, 1);
        this.renderShapeControls();
      }

      this.paintAtCell(cell.r, cell.c, true);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const cell = this.pointerToCell(e);
      const prevKey = this.hoverCell
        ? `${this.hoverCell.r},${this.hoverCell.c}`
        : null;
      const nextKey = cell ? `${cell.r},${cell.c}` : null;

      if (prevKey !== nextKey) {
        this.hoverCell = cell;
        this.updateAxisReadout(cell);
        if (this.dragging && cell) {
          if (nextKey !== this.downCellKey) {
            this.dragMovedCell = true;
          }
          this.paintAtCell(cell.r, cell.c, false);
        } else {
          this.renderCanvas();
        }
      }
    });

    const finishStroke = () => {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.strokeChangedCount > 0 && this.strokeBaseGrid) {
        this.pushUndo(this.strokeBaseGrid);
      }
      this.strokeBaseGrid = null;
      this.checkAutoWin();
    };

    this.canvas.addEventListener('pointerup', finishStroke);
    this.canvas.addEventListener('pointercancel', finishStroke);
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.dragging) {
        this.hoverCell = null;
        this.updateAxisReadout(null);
        this.renderCanvas();
      }
    });

    // 全键盘无障碍操控
    window.addEventListener('keydown', (e) => {
      if (this.elModal.style.display !== 'none') {
        if (e.key === 'Escape') this.closeModal();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key;
      if (k >= '1' && k <= '6') {
        const idx = Number(k) - 1;
        if (idx < this.activePalette.colors.length) {
          sound.playClick();
          this.colorIdx = idx;
          this.setTool('brush');
          this.renderSwatches();
          this.renderCanvas();
        }
        return;
      }

      if (k === 'r' || k === 'R' || k === 'e' || k === 'E') {
        if (this.isShapeAllowed('tri')) {
          this.shape = 'tri';
          this.rotateTriangle(1);
        }
        return;
      }
      if (k === 'q' || k === 'Q') {
        if (this.isShapeAllowed('tri')) {
          this.shape = 'tri';
          this.rotateTriangle(-1);
        }
        return;
      }
      if (k === 'z' || k === 'Z') {
        this.undo();
        return;
      }
      if (k === 'b' || k === 'B') {
        this.setTool('brush');
        return;
      }
      if (k === 'x' || k === 'X') {
        this.setTool('eraser');
        return;
      }

      // 方向键与空格仅在画布聚焦或已激活键盘模式时拦截滚动
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(
          k,
        )
      ) {
        if (
          document.activeElement !== this.canvas &&
          !this.keyboardActive &&
          document.activeElement?.tagName === 'BUTTON' &&
          (k === ' ' || k === 'Enter')
        ) {
          return;
        }
        e.preventDefault();
        this.keyboardActive = true;
        if (k === 'ArrowUp') {
          this.cursor.r = (this.cursor.r - 1 + this.gridSize) % this.gridSize;
        } else if (k === 'ArrowDown') {
          this.cursor.r = (this.cursor.r + 1) % this.gridSize;
        } else if (k === 'ArrowLeft') {
          this.cursor.c = (this.cursor.c - 1 + this.gridSize) % this.gridSize;
        } else if (k === 'ArrowRight') {
          this.cursor.c = (this.cursor.c + 1) % this.gridSize;
        } else if (k === ' ' || k === 'Enter') {
          if (this.tool === 'picker') {
            this.pickCellAttributes(this.cursor.r, this.cursor.c);
          } else {
            const snap = cloneGrid(this.grid);
            const changed = this.paintAtCell(this.cursor.r, this.cursor.c, true);
            if (changed > 0) {
              this.pushUndo(snap);
              this.checkAutoWin();
            }
          }
        }
        this.updateAxisReadout(this.cursor);
        this.renderCanvas();
      }
    });
  }

  isShapeAllowed(shapeId) {
    if (this.mode === 'studio') return true;
    return this.level.allowedShapes.includes(shapeId);
  }

  rotateTriangle(delta = 1) {
    if (!this.isShapeAllowed('tri')) return;
    sound.playRotate();
    this.shape = 'tri';
    this.setTool('brush', false);
    this.triRot = rotateTriCW(this.triRot, delta);
    this.renderShapeControls();
    this.renderCanvas();
  }

  setTool(toolName, playSfx = true) {
    if (playSfx) sound.playClick();
    this.tool = toolName;
    this.elToolBrush.classList.toggle('active', toolName === 'brush');
    this.elToolPicker.classList.toggle('active', toolName === 'picker');
    this.elToolEraser.classList.toggle('active', toolName === 'eraser');
    this.renderCanvas();
  }

  pushUndo(prevGrid) {
    this.undoStack.push(prevGrid);
    if (this.undoStack.length > 35) this.undoStack.shift();
    if (this.mode === 'studio') {
      this.studioState.undoStack = this.undoStack;
    }
  }

  undo() {
    if (this.undoStack.length === 0) {
      sound.playLocked();
      this.setFeedback('warn', '目前没有可以撤销的上一笔啦！');
      return;
    }
    sound.playErase();
    this.grid = this.undoStack.pop();
    if (this.mode === 'studio') {
      this.studioState.grid = this.grid;
    }
    this.clearErrorFlash();
    this.updateMetricsUI();
    this.renderCanvas();
    this.setFeedback('', '已撤销上一笔操作。');
  }

  clearUnlocked(announce = true) {
    let hasUnlockedTile = false;
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        if (!this.lockedSet.has(`${r},${c}`) && this.grid[r][c]) {
          hasUnlockedTile = true;
        }
      }
    }
    if (!hasUnlockedTile) {
      if (announce) this.setFeedback('', '画布已经是干净的初始状态啦！');
      return;
    }

    this.pushUndo(cloneGrid(this.grid));
    const next = cloneGrid(this.grid);
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        if (!this.lockedSet.has(`${r},${c}`)) {
          next[r][c] = null;
        }
      }
    }
    this.grid = next;
    if (this.mode === 'studio') {
      this.studioState.grid = this.grid;
    }
    this.clearErrorFlash();
    if (announce) {
      sound.playErase();
      this.setFeedback('', '已清空未锁定的花砖，重新开始创作吧！');
    }
    this.updateMetricsUI();
    this.renderCanvas();
  }

  pickCellAttributes(r, c) {
    const cell = this.grid[r]?.[c];
    if (!cell) {
      sound.playLocked();
      this.setFeedback('warn', '空格子没有颜色可吸取哦，请点击有花砖的格子！');
      return;
    }
    sound.playEyedropper();
    // 在色盘中查找对应颜色
    for (const [pid, pal] of Object.entries(PALETTES)) {
      const idx = pal.colors.findIndex((item) => item.hex === cell.color);
      if (idx !== -1 && (this.mode === 'studio' || pid === this.level.paletteId)) {
        this.paletteId = pid;
        this.colorIdx = idx;
        break;
      }
    }
    if (this.isShapeAllowed(cell.shape)) {
      this.shape = cell.shape;
      if (cell.shape === 'tri') {
        this.triRot = cell.rot || 0;
      }
    }
    this.setTool('brush', false);
    this.renderPaletteTabs();
    this.renderSwatches();
    this.renderShapeControls();
    this.setFeedback(
      'ok',
      `💧 已吸取 ${formatCoord(r, c)} 的花砖颜色与形状，已自动切回画笔！`,
    );
  }

  paintAtCell(r, c, playAudio = true) {
    this.clearErrorFlash();
    const sym = this.activeBrushSymmetry;
    const tile =
      this.tool === 'eraser'
        ? null
        : {
            color: this.activeColorHex,
            bgColor: this.activePalette.defaultBgTint,
            shape: this.shape,
            rot: this.shape === 'tri' ? this.triRot : 0,
          };

    const res = applySymmetryStroke(
      this.grid,
      r,
      c,
      tile,
      sym,
      this.lockedSet,
    );
    if (res.changed.length > 0) {
      this.grid = res.grid;
      if (this.mode === 'studio') {
        this.studioState.grid = this.grid;
      }
      this.strokeChangedCount += res.changed.length;
      if (playAudio || res.changed.length > 0) {
        if (this.tool === 'eraser') {
          sound.playErase();
        } else {
          sound.playPaint(res.changed.length);
        }
      }
      this.updateMetricsUI();
      this.renderCanvas();
    }
    return res.changed.length;
  }

  loadLevel(idx, announceVoice = true) {
    const prevChapter = this.level?.chapter;
    this.mode = 'challenge';
    this.levelIdx = idx;
    this.level = LEVELS[idx];
    this.gridSize = this.level.size;
    this.grid = cloneGrid(this.level.presetGrid);
    this.lockedSet = new Set(this.level.lockedKeys);
    this.undoStack = [];

    this.paletteId = this.level.paletteId;
    this.colorIdx = 0;
    this.shape = this.level.allowedShapes.includes('tri') && this.level.id === 8
      ? 'tri'
      : 'pixel';
    this.triRot = 0;
    this.setTool('brush', false);

    this.showBlueprint = Boolean(this.level.showBlueprintDefault);
    this.wrongChecks = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.highlightedCipherRow = -1;
    this.cursor = { r: Math.floor(this.gridSize / 2), c: Math.floor(this.gridSize / 2) };
    this.clearErrorFlash();

    this.syncModePanels();
    this.renderNavigation();
    this.renderPaletteTabs();
    this.renderSwatches();
    this.renderShapeControls();
    this.renderCipherClues();
    this.renderTargetThumbnail();
    this.updateBlueprintBtn();
    this.updateMetricsUI();
    this.updateAxisReadout(null);
    this.renderCanvas();

    this.elNextBar.style.display = 'none';
    this.setFeedback('', this.level.prompt);

    if (announceVoice) {
      if (this.level.chapter !== prevChapter) {
        const chap = CHAPTERS.find((c) => c.id === this.level.chapter);
        if (chap) sound.speak(chap.voiceKey, chap.desc);
      }
    }
  }

  enterStudioMode(announceVoice = true) {
    this.mode = 'studio';
    this.gridSize = this.studioState.size;
    this.grid = this.studioState.grid;
    this.undoStack = this.studioState.undoStack;
    this.lockedSet = new Set();
    this.paletteId = this.studioState.paletteId;
    this.colorIdx = 0;
    this.setTool('brush', false);
    this.clearErrorFlash();

    // 若自由画坊初次进入还是空白，自动生成一朵雅致青花初绽花心作为迎宾起点
    if (this.countPaintedCells() === 0) {
      this.seedStarterMandala();
    }

    this.syncModePanels();
    this.renderNavigation();
    this.renderStudioConfigBar();
    this.renderPaletteTabs();
    this.renderSwatches();
    this.renderShapeControls();
    this.updateMetricsUI();
    this.updateAxisReadout(null);
    this.renderCanvas();

    const studioPrompt =
      '自由万花筒画坊：随心切换网格、4 种魔法对称轴、3 种花砖与 4 套色盘，一键预览 3×3 织锦壁纸或装裱保存 PNG！';
    this.setFeedback('ok', studioPrompt);
    if (announceVoice) {
      sound.speak('studio', studioPrompt);
    }
  }

  seedStarterMandala() {
    const pal = PALETTES[this.studioState.paletteId];
    const half = this.gridSize / 2 - 1;
    let g = createEmptyGrid(this.gridSize);
    g = applySymmetryStroke(
      g,
      half,
      half,
      { color: pal.colors[5].hex, shape: 'diamond', rot: 0 },
      'kaleidoscope',
    ).grid;
    g = applySymmetryStroke(
      g,
      half - 1,
      half,
      { color: pal.colors[1].hex, shape: 'pixel', rot: 0 },
      'kaleidoscope',
    ).grid;
    this.grid = g;
    this.studioState.grid = g;
  }

  generateStudioInspiration() {
    sound.playWin();
    this.pushUndo(cloneGrid(this.grid));
    const size = this.gridSize;
    const half = size / 2;
    const pal = this.activePalette;
    const sym =
      this.studioState.symmetry === 'none'
        ? 'kaleidoscope'
        : this.studioState.symmetry;
    this.studioState.symmetry = sym;

    let g = createEmptyGrid(size);
    const shapes = ['pixel', 'diamond', 'tri'];
    const strokeCount = 6;
    for (let i = 0; i < strokeCount; i++) {
      const r = Math.floor(Math.random() * half);
      const c = r + Math.floor(Math.random() * (half - r));
      const cObj = pal.colors[(i * 2 + Math.floor(Math.random() * 3)) % pal.colors.length];
      const sh = shapes[i % shapes.length];
      const rot = Math.floor(Math.random() * 4);
      g = applySymmetryStroke(
        g,
        r,
        c,
        {
          color: cObj.hex,
          bgColor: pal.defaultBgTint,
          shape: sh,
          rot,
        },
        sym,
      ).grid;
    }

    this.grid = g;
    this.studioState.grid = g;
    this.renderStudioConfigBar();
    this.updateMetricsUI();
    this.renderCanvas();
    this.setFeedback(
      'ok',
      '✨ 已为你织出一朵随机灵感纹样！继续添砖修改，或点击「3×3 织锦壁纸预览」欣赏吧！',
    );
  }

  syncModePanels() {
    const isStudio = this.mode === 'studio';
    this.elLevelStrip.style.display = isStudio ? 'none' : 'grid';
    this.elStudioConfigBar.style.display = isStudio ? 'flex' : 'none';
    this.elChallengePanel.style.display = isStudio ? 'none' : 'flex';
    this.elChallengeActions.style.display = isStudio ? 'none' : 'flex';
    this.elStudioPanel.style.display = isStudio ? 'flex' : 'none';
    this.elCipherPanel.style.display =
      !isStudio && this.level.isCipher ? 'flex' : 'none';
    this.elBlueprintBtn.style.display =
      isStudio || this.level.isCipher ? 'none' : 'inline-block';

    if (isStudio) {
      const symMeta = SYMMETRY_MODES[this.studioState.symmetry];
      this.elMascot.textContent = '🎨';
      this.elPrompt.textContent =
        '自由万花筒画坊：自由创作对称瓷砖与曼陀罗花纹，装裱导出专属画作！';
      this.elModeTag.textContent = `${symMeta.icon} ${symMeta.shortName} · ${this.gridSize}×${this.gridSize}`;
      this.elPaletteLockTag.textContent = '4 套色盘自由切换';
    } else {
      const axisMeta = SYMMETRY_MODES[this.level.symmetryAxis];
      this.elMascot.textContent = this.level.mascot;
      this.elPrompt.textContent = this.level.prompt;
      const badgeLabel = this.level.isCipher
        ? '🗺️ 坐标密码'
        : `${axisMeta.icon} ${axisMeta.shortName}`;
      this.elModeTag.textContent = `第 ${this.level.id}/12 关 · ${badgeLabel} · ${this.gridSize}×${this.gridSize}`;
      this.elPaletteLockTag.textContent = `本关色盘：${this.activePalette.name}`;
      this.elNextBar.style.display = this.solved ? 'flex' : 'none';
    }
  }

  renderNavigation() {
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    this.elChapterStrip.innerHTML = '';
    for (const chap of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive =
        this.mode === 'challenge' && this.level.chapter === chap.id;
      btn.className = `chap-btn${isActive ? ' active' : ''}`;
      btn.style.setProperty('--cc', chap.color);
      btn.textContent = `${chap.icon} 第${chap.id}章 · ${chap.shortTitle}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
        if (firstIdx !== -1) this.loadLevel(firstIdx, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const studioBtn = document.createElement('button');
    studioBtn.type = 'button';
    studioBtn.className = `chap-btn studio-tab${this.mode === 'studio' ? ' active' : ''}`;
    studioBtn.textContent = '🎨 自由万花筒画坊';
    studioBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterStudioMode(true);
    });
    this.elChapterStrip.appendChild(studioBtn);

    if (this.mode === 'challenge') {
      this.elLevelStrip.innerHTML = '';
      const chapLevels = LEVELS.filter(
        (lv) => lv.chapter === this.level.chapter,
      );
      for (const lv of chapLevels) {
        const idx = LEVELS.indexOf(lv);
        const stars = this.progress[lv.id] || 0;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}${stars > 0 ? ' solved' : ''}`;
        const starText =
          stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
        pill.innerHTML = `
          <span class="lv-num">${lv.mascot} 第 ${lv.id} 关</span>
          <span class="lv-title">${lv.title}</span>
          <span class="lv-stars">${starText}</span>
        `;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(idx, false);
        });
        this.elLevelStrip.appendChild(pill);
      }
    }
  }

  renderStudioConfigBar() {
    this.elStudioSizeBtns.innerHTML = '';
    for (const sz of GRID_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `seg-btn${this.studioState.size === sz ? ' active' : ''}`;
      b.textContent = `${sz}×${sz}`;
      b.addEventListener('click', () => {
        if (this.studioState.size === sz) return;
        sound.playClick();
        this.studioState.size = sz;
        this.studioState.grid = createEmptyGrid(sz);
        this.studioState.undoStack = [];
        this.gridSize = sz;
        this.grid = this.studioState.grid;
        this.undoStack = this.studioState.undoStack;
        this.seedStarterMandala();
        this.syncModePanels();
        this.renderStudioConfigBar();
        this.updateMetricsUI();
        this.renderCanvas();
      });
      this.elStudioSizeBtns.appendChild(b);
    }

    this.elStudioSymBtns.innerHTML = '';
    const studioModes = ['mirror_v', 'mirror_h', 'quad', 'kaleidoscope', 'none'];
    for (const mid of studioModes) {
      const m = SYMMETRY_MODES[mid];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `seg-btn${this.studioState.symmetry === mid ? ' active' : ''}`;
      b.textContent = `${m.icon} ${m.shortName}`;
      b.addEventListener('click', () => {
        sound.playClick();
        this.studioState.symmetry = mid;
        this.syncModePanels();
        this.renderStudioConfigBar();
        this.updateAxisReadout(null);
        this.renderCanvas();
      });
      this.elStudioSymBtns.appendChild(b);
    }
  }

  renderPaletteTabs() {
    this.elPaletteTabs.innerHTML = '';
    for (const pal of Object.values(PALETTES)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = this.paletteId === pal.id;
      const locked = this.mode === 'challenge' && pal.id !== this.level.paletteId;
      btn.className = `pal-tab${active ? ' active' : ''}`;
      btn.disabled = locked;
      btn.textContent = `${pal.icon} ${pal.name.slice(0, 4)}`;
      btn.title = pal.name;
      btn.addEventListener('click', () => {
        if (locked) return;
        sound.playClick();
        this.paletteId = pal.id;
        if (this.mode === 'studio') this.studioState.paletteId = pal.id;
        this.colorIdx = 0;
        this.renderPaletteTabs();
        this.renderSwatches();
        this.renderCanvas();
      });
      this.elPaletteTabs.appendChild(btn);
    }
  }

  renderSwatches() {
    this.elColorSwatches.innerHTML = '';
    this.activePalette.colors.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = this.tool === 'brush' && this.colorIdx === idx;
      btn.className = `swatch-btn${active ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="swatch-chip" style="background:${c.hex};"></span>
        <span class="swatch-name">${c.name}</span>
        <span class="swatch-key">${idx + 1}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.colorIdx = idx;
        this.setTool('brush', false);
        this.renderSwatches();
        this.renderCanvas();
      });
      this.elColorSwatches.appendChild(btn);
    });
  }

  renderShapeControls() {
    this.elShapeButtons.innerHTML = '';
    for (const sh of Object.values(TILE_SHAPES)) {
      const allowed = this.isShapeAllowed(sh.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `shape-btn${this.shape === sh.id ? ' active' : ''}`;
      btn.disabled = !allowed;
      btn.textContent = `${sh.icon} ${sh.shortName}`;
      btn.addEventListener('click', () => {
        if (!allowed) return;
        sound.playClick();
        this.shape = sh.id;
        this.setTool('brush', false);
        this.renderShapeControls();
        this.renderCanvas();
      });
      this.elShapeButtons.appendChild(btn);
    }

    const showTriBar = this.isShapeAllowed('tri') && this.shape === 'tri';
    this.elTriRotateBar.style.display = showTriBar ? 'flex' : 'none';
    if (showTriBar) {
      this.elTriOrientBtns.innerHTML = '';
      TILE_SHAPES.tri.rotGlyphs.forEach((glyph, rIdx) => {
        const ob = document.createElement('button');
        ob.type = 'button';
        ob.className = `orient-btn${this.triRot === rIdx ? ' active' : ''}`;
        ob.textContent = glyph;
        ob.title = `三角朝向 ${glyph}`;
        ob.addEventListener('click', () => {
          sound.playRotate();
          this.triRot = rIdx;
          this.setTool('brush', false);
          this.renderShapeControls();
          this.renderCanvas();
        });
        this.elTriOrientBtns.appendChild(ob);
      });
    }
  }

  renderCipherClues() {
    this.elCipherList.innerHTML = '';
    if (this.mode !== 'challenge' || !this.level.isCipher || !this.level.cipherRows) {
      return;
    }

    for (const rowObj of this.level.cipherRows) {
      if (rowObj.runs.length === 0) continue;
      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = `cipher-row-btn${this.highlightedCipherRow === rowObj.row ? ' active' : ''}`;

      const chipsHtml = rowObj.runs
        .map(
          (run) => `
          <span class="cipher-chip">
            <i class="cipher-dot" style="background:${run.colorHex};"></i>
            <b>${run.coordLabel}</b>(${run.colorIndex}号)
          </span>
        `,
        )
        .join('');

      rowBtn.innerHTML = `<span class="cipher-row-tag">${rowObj.rowLabel}</span>${chipsHtml}`;
      rowBtn.addEventListener('click', () => {
        sound.playClick();
        this.highlightedCipherRow =
          this.highlightedCipherRow === rowObj.row ? -1 : rowObj.row;
        // 顺手切到该行首个颜色方便涂色
        const firstColorIdx = rowObj.runs[0].colorIndex - 1;
        if (firstColorIdx >= 0) {
          this.colorIdx = firstColorIdx;
          this.setTool('brush', false);
          this.renderSwatches();
        }
        this.renderCipherClues();
        this.renderCanvas();
      });
      this.elCipherList.appendChild(rowBtn);
    }
  }

  renderTargetThumbnail() {
    if (this.mode !== 'challenge') return;
    const ctx = this.targetCtx;
    const W = 108;
    ctx.clearRect(0, 0, W, W);

    // 第 12 关未解开前展示神秘问号锦囊，解开后揭晓完整小恐龙
    if (this.level.isCipher && !this.solved) {
      ctx.fillStyle = '#FFFBEB';
      ctx.fillRect(0, 0, W, W);
      ctx.fillStyle = '#D97706';
      ctx.font = '900 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('❓', W / 2, W / 2 - 8);
      ctx.font = '800 11px sans-serif';
      ctx.fillStyle = '#92400E';
      ctx.fillText('涂满揭晓萌宠', W / 2, W / 2 + 24);
      this.elTargetCaption.textContent = '神秘密码画';
      return;
    }

    this.elTargetCaption.textContent = this.level.isCipher
      ? this.level.revealTitle
      : '目标对称图谱';

    ctx.fillStyle = '#F8FBFF';
    ctx.fillRect(0, 0, W, W);

    const pad = 6;
    const cellSz = (W - pad * 2) / this.gridSize;
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const cell = this.level.targetGrid[r][c];
        if (cell) {
          drawMosaicCell(
            ctx,
            pad + c * cellSz,
            pad + r * cellSz,
            cellSz,
            cell,
            1,
          );
        }
      }
    }

    // 缩略图对称轴金丝
    ctx.save();
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.55)';
    ctx.lineWidth = 1.2;
    const mid = W / 2;
    const ax = this.level.symmetryAxis;
    if (ax === 'mirror_v' || ax === 'quad' || ax === 'kaleidoscope') {
      ctx.beginPath();
      ctx.moveTo(mid, 4);
      ctx.lineTo(mid, W - 4);
      ctx.stroke();
    }
    if (ax === 'mirror_h' || ax === 'quad' || ax === 'kaleidoscope') {
      ctx.beginPath();
      ctx.moveTo(4, mid);
      ctx.lineTo(W - 4, mid);
      ctx.stroke();
    }
    ctx.restore();
  }

  updateBlueprintBtn() {
    this.elBlueprintBtn.textContent = this.showBlueprint
      ? '👁️ 底图描红：开'
      : '👁️ 底图描红：关';
    this.elBlueprintBtn.classList.toggle('active', this.showBlueprint);
  }

  countPaintedCells() {
    let n = 0;
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        if (this.grid[r]?.[c]) n++;
      }
    }
    return n;
  }

  updateMetricsUI() {
    if (this.mode === 'studio') {
      this.elStudioTileCount.textContent = `🎨 当前已织 ${this.countPaintedCells()} 枚彩砖`;
      return;
    }

    const report = evaluateBlueprint(this.grid, this.level.targetGrid);
    this.elProgressPct.textContent = `${report.progressPct}%`;
    this.elProgressBar.style.width = `${report.progressPct}%`;
    this.elProgressDetail.textContent = `已织对 ${report.matched} / ${report.totalTarget} 格`;

    if (report.wrongCells.length === 0) {
      this.elWrongPill.className = 'wrong-pill clean';
      this.elWrongPill.textContent = '✨ 零错格';
    } else {
      this.elWrongPill.className = 'wrong-pill warn';
      this.elWrongPill.textContent = `⚠️ ${report.wrongCells.length} 格待调整`;
    }
  }

  updateAxisReadout(cell) {
    const axis = this.activeAxisVisual;
    if (!cell) {
      const meta = SYMMETRY_MODES[axis];
      this.elAxisReadout.textContent = `${meta.icon} ${meta.name}：${meta.desc}`;
      return;
    }

    const coord = formatCoord(cell.r, cell.c);
    if (axis === 'mirror_v') {
      const d = computeAxisDistance(cell.r, cell.c, this.gridSize, 'mirror_v');
      const twin = formatCoord(d.mirrorR, d.mirrorC);
      this.elAxisReadout.textContent = `🪞 当前 ${coord}（距金色中轴第 ${d.colDist} 格） ↔ 对称格 ${twin}（距中轴第 ${d.colDist} 格）`;
    } else if (axis === 'mirror_h') {
      const d = computeAxisDistance(cell.r, cell.c, this.gridSize, 'mirror_h');
      const twin = formatCoord(d.mirrorR, d.mirrorC);
      this.elAxisReadout.textContent = `🌊 当前 ${coord}（距水面第 ${d.rowDist} 格） ↕ 倒影格 ${twin}（距水面第 ${d.rowDist} 格）`;
    } else if (axis === 'quad') {
      const targets = getSymmetricTargets(cell.r, cell.c, this.gridSize, 'quad', this.triRot);
      this.elAxisReadout.textContent = `❄️ 四向十字联动：落笔 ${coord} → 四象限同步点亮 ${targets.length} 格`;
    } else if (axis === 'kaleidoscope') {
      const targets = getSymmetricTargets(
        cell.r,
        cell.c,
        this.gridSize,
        'kaleidoscope',
        this.triRot,
      );
      this.elAxisReadout.textContent = `🔮 八向万花筒联动：落笔 ${coord} → 旋转镜像同步绽放 ${targets.length} 格`;
    } else {
      this.elAxisReadout.textContent = `🗺️ 当前坐标：${colToLetter(cell.c)} 列 · 第 ${cell.r + 1} 行（${coord}）`;
    }
  }

  checkAutoWin() {
    if (this.mode !== 'challenge' || this.solved) return;
    const report = evaluateBlueprint(this.grid, this.level.targetGrid);
    if (report.perfect) {
      this.completeLevel();
    }
  }

  checkChallenge() {
    if (this.mode !== 'challenge') return;
    const report = evaluateBlueprint(this.grid, this.level.targetGrid);
    if (report.perfect) {
      this.completeLevel();
      return;
    }

    this.wrongChecks++;
    if (report.wrongCells.length > 0) {
      sound.playWrong();
      this.triggerErrorFlash(report.wrongCells);
      const first = report.wrongCells[0];
      const coord = formatCoord(first.r, first.c);
      let tip = `发现 ${report.wrongCells.length} 格需要调整（例如 ${coord}），已用柔和玫红框标出啦！`;
      if (first.reason === 'wrong_shape') {
        tip = `在 ${coord} 等位置花砖形状不对哦（注意区分「🟩 圆角块」与「💎 菱形」），看玫红框改一下吧！`;
      } else if (first.reason === 'wrong_rot') {
        tip = `在 ${coord} 等位置「◢ 三角拼块」斜面方向反啦，点它旋转一下就能拼合！`;
      }
      this.setFeedback('err', tip);
      sound.speak('check_wrong', tip);
    } else {
      sound.playHint();
      const sample = report.missingCells[0];
      const msg = `目前零错格超稳！还差 ${report.missingCells.length} 格没涂完（比如 ${formatCoord(sample.r, sample.c)}），继续加油！`;
      this.setFeedback('warn', msg);
      sound.speak('check_almost', msg);
    }
  }

  completeLevel() {
    this.solved = true;
    const stars = calculateStars(this.wrongChecks, this.hintsUsed);
    this.saveProgress(this.level.id, stars);
    this.clearErrorFlash();

    sound.playWin();
    this.renderNavigation();
    this.renderTargetThumbnail();
    this.updateMetricsUI();
    this.renderCanvas();

    const starStr = '⭐'.repeat(stars);
    this.elEarnedStars.textContent = starStr;
    this.elNextBtn.textContent =
      this.levelIdx + 1 < LEVELS.length
        ? '下一关'
        : '进入自由万花筒画坊';
    this.elNextBar.style.display = 'flex';

    if (this.level.isCipher) {
      const msg = `🎉 密码破译成功！神秘图案揭晓：${this.level.revealTitle}！获得 ${starStr}！`;
      this.setFeedback('ok', msg);
      sound.speak('win_cipher', msg);
    } else if (stars === 3) {
      const msg = `🎉 完美织锦！《${this.level.title}》丝毫不差，荣获满星 ${starStr}！`;
      this.setFeedback('ok', msg);
      sound.speak('win_3star', msg);
    } else {
      const msg = `🎉 太棒啦！《${this.level.title}》检验通过，获得 ${starStr}！`;
      this.setFeedback('ok', msg);
      sound.speak('win', msg);
    }
  }

  showHint() {
    if (this.mode !== 'challenge') return;
    this.hintsUsed++;
    sound.playHint();
    if (!this.level.isCipher && !this.showBlueprint) {
      this.showBlueprint = true;
      this.updateBlueprintBtn();
      this.renderCanvas();
    }
    const hintMsg = `💡 织锦秘籍：${this.level.hint}`;
    this.setFeedback('warn', hintMsg);
    sound.speak('hint', this.level.hint);
  }

  highlightErrors() {
    if (this.mode !== 'challenge') return;
    const report = evaluateBlueprint(this.grid, this.level.targetGrid);
    if (report.wrongCells.length === 0) {
      sound.playClick();
      this.setFeedback(
        'ok',
        `✨ 检查完毕：目前已画的 ${report.matched} 格全部正确，没有任何错格！`,
      );
      return;
    }
    sound.playWrong();
    this.triggerErrorFlash(report.wrongCells);
    this.setFeedback(
      'warn',
      `🔍 已在画布上标出 ${report.wrongCells.length} 处颜色、形状或多涂的格子，用橡皮或新颜色修正吧！`,
    );
  }

  triggerErrorFlash(wrongCells) {
    this.clearErrorFlash();
    this.errorFlashCells = wrongCells;
    this.renderCanvas();
    this.errorFlashTimer = setTimeout(() => {
      this.errorFlashCells = [];
      this.renderCanvas();
    }, 3600);
  }

  clearErrorFlash() {
    if (this.errorFlashTimer) {
      clearTimeout(this.errorFlashTimer);
      this.errorFlashTimer = null;
    }
    this.errorFlashCells = [];
  }

  setFeedback(kind, text) {
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
    this.elFeedback.textContent = text;
  }

  pointerToCell(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const lx = ((e.clientX - rect.left) / rect.width) * LOGICAL_SIZE;
    const ly = ((e.clientY - rect.top) / rect.height) * LOGICAL_SIZE;
    const cellSz = GRID_DRAW_SIZE / this.gridSize;
    const c = Math.floor((lx - GRID_ORIGIN_X) / cellSz);
    const r = Math.floor((ly - GRID_ORIGIN_Y) / cellSz);
    if (r < 0 || r >= this.gridSize || c < 0 || c >= this.gridSize) return null;
    return { r, c };
  }

  // ==================== 主画布渲染 ====================
  renderCanvas() {
    const ctx = this.ctx;
    const N = this.gridSize;
    const cellSz = GRID_DRAW_SIZE / N;

    ctx.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    // 1. 宣纸青花底板
    roundedRectPath(
      ctx,
      GRID_ORIGIN_X,
      GRID_ORIGIN_Y,
      GRID_DRAW_SIZE,
      GRID_DRAW_SIZE,
      10,
    );
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    // 2. 顶部列字母 A..L 与左侧行号 1..N 坐标标尺
    ctx.font = '800 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      const cx = GRID_ORIGIN_X + (i + 0.5) * cellSz;
      const cy = GRID_ORIGIN_Y + (i + 0.5) * cellSz;
      const colActive = this.hoverCell?.c === i || (this.keyboardActive && this.cursor.c === i);
      const rowActive =
        this.hoverCell?.r === i ||
        (this.keyboardActive && this.cursor.r === i) ||
        this.highlightedCipherRow === i;

      ctx.fillStyle = colActive ? '#1D4ED8' : '#64748B';
      ctx.fillText(colToLetter(i), cx, GRID_ORIGIN_Y - 14);

      ctx.fillStyle = rowActive ? '#1D4ED8' : '#64748B';
      ctx.fillText(String(i + 1), GRID_ORIGIN_X - 15, cy);
    }

    // 第 12 关选中密码行柔和底光
    if (
      this.mode === 'challenge' &&
      this.level.isCipher &&
      this.highlightedCipherRow >= 0 &&
      this.highlightedCipherRow < N
    ) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.42)';
      ctx.fillRect(
        GRID_ORIGIN_X,
        GRID_ORIGIN_Y + this.highlightedCipherRow * cellSz,
        GRID_DRAW_SIZE,
        cellSz,
      );
    }

    // 3. 棋盘细格线与底图描红 / 密码色号引导
    const colorOrderMap = new Map();
    this.activePalette.colors.forEach((cObj, idx) =>
      colorOrderMap.set(cObj.hex, idx + 1),
    );

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const x = GRID_ORIGIN_X + c * cellSz;
        const y = GRID_ORIGIN_Y + r * cellSz;

        // 偶奇微差瓷格底纹
        if ((r + c) % 2 === 1) {
          ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
          ctx.fillRect(x, y, cellSz, cellSz);
        }

        const painted = this.grid[r][c];
        const target =
          this.mode === 'challenge' ? this.level.targetGrid[r][c] : null;

        // 底图描红（第 1-11 关开启时）
        if (!painted && target && this.showBlueprint && !this.level.isCipher) {
          drawMosaicCell(ctx, x, y, cellSz, target, 0.24);
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = target.color;
          ctx.globalAlpha = 0.55;
          ctx.strokeRect(x + 4, y + 4, cellSz - 8, cellSz - 8);
          ctx.restore();
        }

        // 第 12 关密码画：格内温和色号数字引导（不剧透色彩，辅助低年级快速定位）
        if (!painted && target && this.mode === 'challenge' && this.level.isCipher) {
          const num = colorOrderMap.get(target.color) || 1;
          ctx.save();
          ctx.beginPath();
          ctx.arc(
            x + cellSz / 2,
            y + cellSz / 2,
            Math.max(9, cellSz * 0.23),
            0,
            Math.PI * 2,
          );
          ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
          ctx.fill();
          ctx.strokeStyle = '#CBD5E1';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#475569';
          ctx.font = '800 12px "PingFang SC", sans-serif';
          ctx.fillText(String(num), x + cellSz / 2, y + cellSz / 2 + 0.5);
          ctx.restore();
        }

        // 4. 玩家已绘制或预设花砖
        if (painted) {
          drawMosaicCell(ctx, x, y, cellSz, painted, 1);
          if (this.lockedSet.has(`${r},${c}`)) {
            // 预设锁定格右上角小金钉标记
            ctx.beginPath();
            ctx.arc(x + cellSz - 7, y + 7, 2.4, 0, Math.PI * 2);
            ctx.fillStyle = '#F59E0B';
            ctx.fill();
          }
        }

        // 细瓷砖缝线
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cellSz, cellSz);
      }
    }

    // 5. 悬停 / 键盘光标的实时多向对称联动幽灵预览
    const activePointer = this.keyboardActive ? this.cursor : this.hoverCell;
    if (activePointer && !this.solved) {
      const sym = this.activeBrushSymmetry;
      const previewTargets = getSymmetricTargets(
        activePointer.r,
        activePointer.c,
        N,
        sym,
        this.triRot,
      );

      for (const pt of previewTargets) {
        const px = GRID_ORIGIN_X + pt.c * cellSz;
        const py = GRID_ORIGIN_Y + pt.r * cellSz;
        const locked = this.lockedSet.has(`${pt.r},${pt.c}`);

        if (!locked && this.tool === 'brush') {
          drawMosaicCell(
            ctx,
            px,
            py,
            cellSz,
            {
              color: this.activeColorHex,
              bgColor: this.activePalette.defaultBgTint,
              shape: this.shape,
              rot: this.shape === 'tri' ? pt.rot : 0,
            },
            0.42,
          );
        }

        ctx.save();
        ctx.strokeStyle =
          this.tool === 'eraser' ? '#E11D48' : '#F59E0B';
        ctx.lineWidth = 2.2;
        roundedRectPath(ctx, px + 2, py + 2, cellSz - 4, cellSz - 4, 6);
        ctx.stroke();
        ctx.restore();
      }

      // 手动镜像补全关卡（第 2、4、5 关）：绘制跨对称轴等距连线标尺！
      if (
        this.mode === 'challenge' &&
        this.level.brushMode === 'none' &&
        (this.level.symmetryAxis === 'mirror_v' ||
          this.level.symmetryAxis === 'mirror_h')
      ) {
        this.drawDistanceBridge(ctx, activePointer.r, activePointer.c, cellSz);
      }
    }

    // 6. 查错格温和玫红框提示
    if (this.errorFlashCells.length > 0) {
      ctx.save();
      for (const err of this.errorFlashCells) {
        const ex = GRID_ORIGIN_X + err.c * cellSz;
        const ey = GRID_ORIGIN_Y + err.r * cellSz;
        roundedRectPath(ctx, ex + 2, ey + 2, cellSz - 4, cellSz - 4, 6);
        ctx.strokeStyle = '#E11D48';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. 发光金色魔法对称轴
    this.drawSymmetryAxes(ctx);

    // 外框描边
    roundedRectPath(
      ctx,
      GRID_ORIGIN_X,
      GRID_ORIGIN_Y,
      GRID_DRAW_SIZE,
      GRID_DRAW_SIZE,
      10,
    );
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawDistanceBridge(ctx, r, c, cellSz) {
    const axis = this.level.symmetryAxis;
    const dist = computeAxisDistance(r, c, this.gridSize, axis);
    const x1 = GRID_ORIGIN_X + (c + 0.5) * cellSz;
    const y1 = GRID_ORIGIN_Y + (r + 0.5) * cellSz;
    const x2 = GRID_ORIGIN_X + (dist.mirrorC + 0.5) * cellSz;
    const y2 = GRID_ORIGIN_Y + (dist.mirrorR + 0.5) * cellSz;

    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // 对侧参考格金色圆环
    const tx = GRID_ORIGIN_X + dist.mirrorC * cellSz;
    const ty = GRID_ORIGIN_Y + dist.mirrorR * cellSz;
    ctx.setLineDash([]);
    roundedRectPath(ctx, tx + 3, ty + 3, cellSz - 6, cellSz - 6, 6);
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  drawSymmetryAxes(ctx) {
    const axis = this.activeAxisVisual;
    if (!axis || axis === 'none') return;

    const midX = GRID_ORIGIN_X + GRID_DRAW_SIZE / 2;
    const midY = GRID_ORIGIN_Y + GRID_DRAW_SIZE / 2;
    const x0 = GRID_ORIGIN_X;
    const y0 = GRID_ORIGIN_Y;
    const x1 = GRID_ORIGIN_X + GRID_DRAW_SIZE;
    const y1 = GRID_ORIGIN_Y + GRID_DRAW_SIZE;

    ctx.save();

    // 万花筒先画两条 45° 对角金丝线
    if (axis === 'kaleidoscope') {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.68)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.moveTo(x1, y0);
      ctx.lineTo(x0, y1);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 竖直发光黄金对称轴
    if (axis === 'mirror_v' || axis === 'quad' || axis === 'kaleidoscope') {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(midX, y0);
      ctx.lineTo(midX, y1);
      ctx.stroke();

      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(midX, y0 - 3);
      ctx.lineTo(midX, y1 + 3);
      ctx.stroke();
    }

    // 水平波光/黄金对称轴
    if (axis === 'mirror_h' || axis === 'quad' || axis === 'kaleidoscope') {
      const glow =
        axis === 'mirror_h'
          ? 'rgba(14, 165, 233, 0.34)'
          : 'rgba(251, 191, 36, 0.38)';
      const core = axis === 'mirror_h' ? '#0284C7' : '#D97706';

      ctx.strokeStyle = glow;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x0, midY);
      ctx.lineTo(x1, midY);
      ctx.stroke();

      ctx.strokeStyle = core;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0 - 3, midY);
      ctx.lineTo(x1 + 3, midY);
      ctx.stroke();
    }

    // 中心宝相金星枢纽
    if (axis === 'quad' || axis === 'kaleidoscope') {
      ctx.beginPath();
      ctx.arc(midX, midY, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#F59E0B';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();
  }

  // ==================== 3×3 织锦壁纸预览 & 装裱导出 PNG ====================
  openWallpaperModal() {
    this.modalType = 'wallpaper';
    sound.playClick();
    this.elModalTitle.textContent = '🧱 3×3 织锦壁纸平铺预览';
    this.elModalDesc.textContent =
      '将你的对称花砖 3×3 连续无缝拼接，一块小图案立刻变成整面东方瓷砖锦缎墙！';
    this.elModalSeamBtn.style.display = 'inline-block';
    this.elModalDownloadBtn.textContent = '💾 下载 3×3 壁纸 PNG';
    this.renderWallpaperCanvas();
    this.elModal.style.display = 'flex';
    sound.speak('wallpaper', this.elModalDesc.textContent);
  }

  renderWallpaperCanvas() {
    const W = 540;
    this.modalCanvas.width = W * this.dpr;
    this.modalCanvas.height = W * this.dpr;
    const ctx = this.modalCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    ctx.fillStyle = '#F8FBFF';
    ctx.fillRect(0, 0, W, W);

    const tileBlock = W / 3;
    const cellSz = tileBlock / this.gridSize;

    for (let tr = 0; tr < 3; tr++) {
      for (let tc = 0; tc < 3; tc++) {
        const ox = tc * tileBlock;
        const oy = tr * tileBlock;
        for (let r = 0; r < this.gridSize; r++) {
          for (let c = 0; c < this.gridSize; c++) {
            const cell = this.grid[r][c];
            if (cell) {
              drawMosaicCell(
                ctx,
                ox + c * cellSz,
                oy + r * cellSz,
                cellSz,
                cell,
                1,
              );
            }
          }
        }
      }
    }

    if (this.showWallpaperSeams) {
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.55)';
      ctx.lineWidth = 2;
      for (let i = 1; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(i * tileBlock, 0);
        ctx.lineTo(i * tileBlock, W);
        ctx.moveTo(0, i * tileBlock);
        ctx.lineTo(W, i * tileBlock);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#1E3A8A';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, W - 4, W - 4);
  }

  openFramedExportModal(autoDownload = true) {
    this.modalType = 'framed';
    sound.playWin();
    this.elModalTitle.textContent = '📸 锦缎画框装裱作品';
    this.elModalDesc.textContent =
      '已为你的原创对称织锦装裱青花描金画框，点击下方按钮即可随时保存高清 PNG 图片！';
    this.elModalSeamBtn.style.display = 'none';
    this.elModalDownloadBtn.textContent = '💾 保存装裱画作 PNG';
    this.renderFramedArtworkCanvas();
    this.elModal.style.display = 'flex';
    sound.speak('export_png', this.elModalDesc.textContent);

    if (autoDownload && !prefersReducedMotion()) {
      this.downloadModalCanvas();
    }
  }

  renderFramedArtworkCanvas() {
    const W = 540;
    const H = 620;
    this.modalCanvas.width = W * this.dpr;
    this.modalCanvas.height = H * this.dpr;
    const ctx = this.modalCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. 青花锦缎外裱底色
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#1E3A8A');
    grad.addColorStop(1, '#172554');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 双道描金外框
    roundedRectPath(ctx, 14, 14, W - 28, H - 28, 16);
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 2. 内层宣纸画芯卡纸
    roundedRectPath(ctx, 28, 28, W - 56, H - 56, 12);
    ctx.fillStyle = '#FFFEF9';
    ctx.fill();

    // 3. 绘制居中高清马赛克作品
    const artSize = 432;
    const artX = (W - artSize) / 2;
    const artY = 54;
    const cellSz = artSize / this.gridSize;

    ctx.fillStyle = '#F8FBFF';
    ctx.fillRect(artX, artY, artSize, artSize);

    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const x = artX + c * cellSz;
        const y = artY + r * cellSz;
        if ((r + c) % 2 === 1) {
          ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
          ctx.fillRect(x, y, cellSz, cellSz);
        }
        if (this.grid[r][c]) {
          drawMosaicCell(ctx, x, y, cellSz, this.grid[r][c], 1);
        }
      }
    }

    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 2;
    ctx.strokeRect(artX, artY, artSize, artSize);

    // 4. 画芯题跋与朱砂小印章
    const symMeta = SYMMETRY_MODES[this.activeAxisVisual];
    const titleStr =
      this.mode === 'studio'
        ? '对称织锦与像素画坊 · 原创锦缎'
        : `对称织锦画坊 · 《${this.level.title}》`;
    const subStr = `${symMeta.name} · ${this.gridSize}×${this.gridSize} · ${this.activePalette.name}`;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#172554';
    ctx.font = '900 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(titleStr, artX, artY + artSize + 38);

    ctx.fillStyle = '#64748B';
    ctx.font = '700 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(subStr, artX, artY + artSize + 64);

    // 朱文印章「小画师」
    const sealSz = 50;
    const sealX = artX + artSize - sealSz;
    const sealY = artY + artSize + 22;
    roundedRectPath(ctx, sealX, sealY, sealSz, sealSz, 6);
    ctx.fillStyle = '#DC2626';
    ctx.fill();
    ctx.strokeStyle = '#FEF2F2';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sealX + 4, sealY + 4, sealSz - 8, sealSz - 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('织锦', sealX + sealSz / 2, sealY + 18);
    ctx.fillText('画师', sealX + sealSz / 2, sealY + 34);
  }

  downloadModalCanvas() {
    try {
      const dataUrl = this.modalCanvas.toDataURL('image/png');
      const link = document.createElement('a');
      const suffix = this.modalType === 'wallpaper' ? '3x3-wallpaper' : 'framed';
      link.download = `mosaic-weaver-${suffix}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      // 受限环境忽略自动触发异常
    }
  }

  closeModal() {
    sound.playClick();
    this.elModal.style.display = 'none';
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new MosaicWeaverGame();
});
