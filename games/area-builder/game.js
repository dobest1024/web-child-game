// 面积周长小建筑师 (area-builder) - 蓝图画布渲染、交互与教学主控
import {
  createEmptyGrid,
  cellsToGrid,
  analyzeGrid,
  orderPerimeterEdges,
  checkMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:area-builder';
const CANVAS_W = 600;
const CANVAS_H = 420;

function cellKey(r, c) {
  return `${r},${c}`;
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

class AreaBuilderGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.level = LEVELS[0];
    this.grid = [];
    this.blockedSet = new Set();
    this.presetSet = new Set();

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showDemo = false;

    // 交互状态
    this.hoverCell = null;
    this.cursor = { r: 0, c: 0 };
    this.keyboardActive = false;
    this.dragging = false;
    this.dragAction = 1; // 1 = 铺草坪, 0 = 收起草坪
    this.lastDragKey = null;
    this.flashCell = null;
    this.flashTimer = null;

    // 巡检栅栏动画状态
    this.walkEdges = [];
    this.walkCount = -1; // -1 = 未巡检，>=0 表示已巡检前 walkCount 段
    this.walkTimer = null;

    // 网格布局缓存
    this.layout = { cellSize: 56, originX: 60, originY: 42 };

    this.bindDOM();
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
        // 隐私模式下忽略存储失败
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elMascot = document.getElementById('mascot-badge');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('grid-canvas');
    this.ctx = this.canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = CANVAS_W * dpr;
    this.canvas.height = CANVAS_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.elWalkCounter = document.getElementById('walk-counter');
    this.elWalkBtn = document.getElementById('walk-btn');

    this.elAreaMeter = document.getElementById('area-meter');
    this.elAreaBadge = document.getElementById('area-badge');
    this.elAreaNow = document.getElementById('area-now');
    this.elAreaTarget = document.getElementById('area-target');
    this.elAreaBar = document.getElementById('area-bar');
    this.elAreaNote = document.getElementById('area-note');

    this.elPerimMeter = document.getElementById('perimeter-meter');
    this.elPerimBadge = document.getElementById('perim-badge');
    this.elPerimNow = document.getElementById('perim-now');
    this.elPerimTarget = document.getElementById('perim-target');
    this.elPerimBar = document.getElementById('perim-bar');
    this.elPerimNote = document.getElementById('perim-note');

    this.elConnStatus = document.getElementById('conn-status');
    this.elCheckBtn = document.getElementById('check-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elDemoBtn = document.getElementById('demo-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');
    this.elNextBar = document.getElementById('next-bar');
    this.elEarnedStars = document.getElementById('earned-stars');
    this.elNextBtn = document.getElementById('next-btn');
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.announceLevel();
    });

    this.elCheckBtn.addEventListener('click', () => this.submitMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elDemoBtn.addEventListener('click', () => this.toggleDemo());
    this.elResetBtn.addEventListener('click', () => this.resetGrid(true));
    this.elWalkBtn.addEventListener('click', () => this.startFenceWalk());

    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    });

    // Pointer 拖拽与点击铺砖
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      const cell = this.pointerToCell(e);
      if (!cell) return;
      this.keyboardActive = false;
      this.cursor = { r: cell.r, c: cell.c };
      this.stopFenceWalk();
      this.canvas.setPointerCapture?.(e.pointerId);

      const key = cellKey(cell.r, cell.c);
      if (this.blockedSet.has(key)) {
        this.triggerCellFeedback(cell.r, cell.c, '蓝色的水塘障碍格不能铺草坪哦，绕开它吧！');
        return;
      }
      if (this.presetSet.has(key)) {
        this.triggerCellFeedback(cell.r, cell.c, '金色格子是固定好的起点地基，不能拆掉哦！');
        return;
      }

      const nextVal = this.grid[cell.r][cell.c] ? 0 : 1;
      this.dragging = true;
      this.dragAction = nextVal;
      this.lastDragKey = key;
      this.applyCellValue(cell.r, cell.c, nextVal);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const cell = this.pointerToCell(e);
      const prevHover = this.hoverCell;
      this.hoverCell = cell;
      if (this.dragging && cell) {
        const key = cellKey(cell.r, cell.c);
        if (key !== this.lastDragKey) {
          this.lastDragKey = key;
          if (!this.blockedSet.has(key) && !this.presetSet.has(key)) {
            this.applyCellValue(cell.r, cell.c, this.dragAction);
          }
        }
      } else if (
        (prevHover?.r !== cell?.r || prevHover?.c !== cell?.c)
      ) {
        this.render();
      }
    });

    const endDrag = () => {
      this.dragging = false;
      this.lastDragKey = null;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverCell = null;
      this.render();
    });

    // 键盘导航：方向键移动光标，Space/Enter 切换方格，R 重置
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const isControlFocused = tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'INPUT';

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.keyboardActive = true;
        this.canvas.focus({ preventScroll: true });
        this.stopFenceWalk();
        const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        this.cursor.r = Math.max(0, Math.min(this.level.rows - 1, this.cursor.r + dr));
        this.cursor.c = Math.max(0, Math.min(this.level.cols - 1, this.cursor.c + dc));
        this.render();
        return;
      }

      if ((e.key === ' ' || e.key === 'Enter') && !isControlFocused) {
        e.preventDefault();
        this.keyboardActive = true;
        this.stopFenceWalk();
        const { r, c } = this.cursor;
        const key = cellKey(r, c);
        if (this.blockedSet.has(key)) {
          this.triggerCellFeedback(r, c, '这里是蓝色水塘障碍格，不能铺草坪哦！');
          return;
        }
        if (this.presetSet.has(key)) {
          this.triggerCellFeedback(r, c, '这里是固定地基，不能拆掉哦！');
          return;
        }
        const nextVal = this.grid[r][c] ? 0 : 1;
        this.applyCellValue(r, c, nextVal);
        return;
      }

      if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        this.resetGrid(true);
      }
    });
  }

  pointerToCell(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    const { originX, originY, cellSize } = this.layout;
    const c = Math.floor((x - originX) / cellSize);
    const r = Math.floor((y - originY) / cellSize);
    if (r < 0 || r >= this.level.rows || c < 0 || c >= this.level.cols) return null;
    return { r, c };
  }

  triggerCellFeedback(r, c, msg) {
    sound.playBlocked();
    this.flashCell = { r, c };
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.flashCell = null;
      this.render();
    }, 320);
    this.elFeedback.className = 'feedback-box warn';
    this.elFeedback.textContent = msg;
    this.render();
  }

  applyCellValue(r, c, val) {
    if (this.grid[r][c] === val) return;
    this.grid[r][c] = val;
    if (val) {
      sound.playPlace();
    } else {
      sound.playRemove();
    }
    this.updateMeters();
    this.render();
  }

  computeGridLayout() {
    const padX = 52;
    const padTop = 44;
    const padBottom = 30;
    const availW = CANVAS_W - padX * 2;
    const availH = CANVAS_H - padTop - padBottom;
    const cellSize = Math.floor(Math.min(availW / this.level.cols, availH / this.level.rows));
    const gridW = cellSize * this.level.cols;
    const gridH = cellSize * this.level.rows;
    this.layout = {
      cellSize,
      originX: Math.round((CANVAS_W - gridW) / 2),
      originY: Math.round(padTop + (availH - gridH) / 2),
      gridW,
      gridH,
    };
  }

  loadLevel(idx, announce = false) {
    this.stopFenceWalk();
    sound.stopVoice();
    this.levelIdx = idx;
    this.level = LEVELS[idx];
    this.blockedSet = new Set((this.level.blocked || []).map(([r, c]) => cellKey(r, c)));
    this.presetSet = new Set((this.level.preset || []).map(([r, c]) => cellKey(r, c)));

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showDemo = false;
    this.hoverCell = null;
    this.cursor = {
      r: Math.floor(this.level.rows / 2),
      c: Math.floor(this.level.cols / 2),
    };

    this.computeGridLayout();
    this.resetGrid(false);

    this.elMascot.textContent = this.level.mascot || '🏡';
    this.elQuestion.textContent = this.level.question;
    this.elLevelTag.textContent = `第 ${this.level.id} / ${LEVELS.length} 关`;
    this.elDemoBtn.classList.remove('active');
    this.elDemoBtn.textContent = '✨ 演示解法';
    this.elNextBar.style.display = 'none';
    this.elFeedback.className = 'feedback-box';
    this.elFeedback.textContent =
      '点击或拖拽方格铺草坪，看看实时面积和外圈发光栅栏周长的变化！';

    this.renderNavigation();
    this.updateStarBadge();
    this.updateMeters();
    this.render();

    if (announce) this.announceLevel();
  }

  resetGrid(withSound = false) {
    this.stopFenceWalk();
    if (withSound) sound.playClick();
    this.grid = createEmptyGrid(this.level.rows, this.level.cols);
    for (const [r, c] of this.level.preset || []) {
      if (r >= 0 && r < this.level.rows && c >= 0 && c < this.level.cols) {
        this.grid[r][c] = 1;
      }
    }
    this.updateMeters();
    this.render();
  }

  announceLevel() {
    if (!this.level) return;
    sound.speak(`ch${this.level.chapter}`, this.level.question);
  }

  renderNavigation() {
    const activeChapter = this.level.chapter;
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${ch.id === activeChapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name} (${ch.range[0]}–${ch.range[1]})`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, false);
      });
      this.elChapterStrip.appendChild(btn);
    }

    this.elLevelStrip.innerHTML = '';
    const chapLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}${stars > 0 ? ' solved' : ''}`;
      btn.innerHTML = `
        <span class="lv-num">${lv.mascot} 第 ${lv.id} 关</span>
        <span class="lv-title">${lv.title}</span>
        <span class="lv-stars">${stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆'}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  updateMeters() {
    const metrics = analyzeGrid(this.grid);
    const { area, perimeter, isConnected, componentCount } = metrics;
    const tArea = this.level.targetArea;
    const tPerim = this.level.targetPerimeter;

    // 面积仪表
    this.elAreaNow.textContent = String(area);
    this.elAreaMeter.classList.remove('met', 'over');
    this.elAreaBar.classList.remove('over');
    if (Number.isInteger(tArea)) {
      this.elAreaTarget.textContent = `目标 ${tArea}`;
      const pct = Math.min(100, Math.round((area / Math.max(1, tArea)) * 100));
      this.elAreaBar.style.width = `${pct}%`;
      if (area === tArea) {
        this.elAreaMeter.classList.add('met');
        this.elAreaBadge.className = 'meter-badge ok';
        this.elAreaBadge.textContent = '刚好达标 ✓';
        this.elAreaNote.textContent = `正好铺满 ${tArea} 个小草坪格！`;
      } else if (area > tArea) {
        this.elAreaMeter.classList.add('over');
        this.elAreaBar.classList.add('over');
        this.elAreaBadge.className = 'meter-badge warn';
        this.elAreaBadge.textContent = `多了 ${area - tArea} 格`;
        this.elAreaNote.textContent = `去掉 ${area - tArea} 格试试看`;
      } else {
        this.elAreaBadge.className = 'meter-badge';
        this.elAreaBadge.textContent = `还差 ${tArea - area} 格`;
        this.elAreaNote.textContent = `再铺 ${tArea - area} 个相邻草坪格`;
      }
    } else {
      this.elAreaTarget.textContent = '自由';
      this.elAreaBar.style.width = `${Math.min(100, area * 8)}%`;
      this.elAreaBadge.className = 'meter-badge info';
      this.elAreaBadge.textContent = '自由观察';
      this.elAreaNote.textContent = area > 0 ? `已铺 ${area} 格，本关专注周长` : '先铺些草坪观察周长变化';
    }

    // 周长仪表
    this.elPerimNow.textContent = String(perimeter);
    this.elPerimMeter.classList.remove('met', 'over');
    this.elPerimBar.classList.remove('over');
    if (Number.isInteger(tPerim)) {
      this.elPerimTarget.textContent = `目标 ${tPerim}`;
      const pct = Math.min(100, Math.round((perimeter / Math.max(1, tPerim)) * 100));
      this.elPerimBar.style.width = `${pct}%`;
      if (perimeter === tPerim) {
        this.elPerimMeter.classList.add('met');
        this.elPerimBadge.className = 'meter-badge ok';
        this.elPerimBadge.textContent = '刚好达标 ✓';
        this.elPerimNote.textContent = `栅栏总长正好是 ${tPerim} 段！`;
      } else if (perimeter > tPerim) {
        this.elPerimMeter.classList.add('over');
        this.elPerimBar.classList.add('over');
        this.elPerimBadge.className = 'meter-badge warn';
        this.elPerimBadge.textContent = `多了 ${perimeter - tPerim} 段`;
        this.elPerimNote.textContent = '把格子靠紧成块，重合边会减少周长';
      } else {
        this.elPerimBadge.className = 'meter-badge';
        this.elPerimBadge.textContent = `还差 ${tPerim - perimeter} 段`;
        this.elPerimNote.textContent = '加格或把形状拉细长，周长会变大';
      }
    } else {
      this.elPerimTarget.textContent = '自由';
      this.elPerimBar.style.width = `${Math.min(100, perimeter * 5)}%`;
      this.elPerimBadge.className = 'meter-badge info';
      this.elPerimBadge.textContent = '实时观察';
      this.elPerimNote.textContent = perimeter > 0 ? `外圈共有 ${perimeter} 段发光栅栏` : '外露栅栏总段数会实时显示';
    }

    // 连通状态
    if (area === 0) {
      this.elConnStatus.className = 'conn-status';
      this.elConnStatus.textContent = '🔗 连通状态：点击左侧格子开始建造家园';
    } else if (isConnected) {
      this.elConnStatus.className = 'conn-status ok';
      this.elConnStatus.textContent = '🔗 连通状态：所有草坪连成一整片家园 ✓';
    } else {
      this.elConnStatus.className = 'conn-status warn';
      this.elConnStatus.textContent = `⚠️ 连通状态：分成了 ${componentCount} 块，请上下左右连在一起！`;
    }

    this.elWalkBtn.disabled = area === 0;
  }

  submitMission() {
    const res = checkMission(this.grid, this.level);
    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(this.level.id, stars);
      sound.playWin();

      const voiceKey = stars === 3 ? 'win_3star' : 'win';
      sound.speak(voiceKey, `太棒了！面积是 ${res.area}，周长是 ${res.perimeter}！${this.level.explain}`);

      this.elFeedback.className = 'feedback-box ok';
      this.elFeedback.textContent = `🎉 验收通过！面积 = ${res.area}，周长 = ${res.perimeter}。${this.level.explain}`;
      this.elEarnedStars.textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
      this.elNextBar.style.display = 'flex';
      this.elNextBtn.textContent = this.levelIdx === LEVELS.length - 1 ? '回到第 1 关 ↻' : '下一关 ➔';

      this.renderNavigation();
      this.updateStarBadge();
      this.startFenceWalk();
    } else {
      this.wrongAttempts++;
      sound.playWrong();
      this.elFeedback.className = 'feedback-box err';
      this.elFeedback.textContent = `💡 ${res.message}`;

      if (res.reason === 'disconnected') {
        sound.speak('disconnected', res.message);
      } else if (res.reason === 'area') {
        sound.speak('wrong_area', res.message);
      } else if (res.reason === 'perimeter') {
        sound.speak('wrong_perimeter', res.message);
      } else if (res.reason === 'both') {
        sound.speak('wrong_both', res.message);
      }
      this.render();
    }
  }

  showHint() {
    this.hintsUsed++;
    sound.playHint();
    this.elFeedback.className = 'feedback-box warn';
    this.elFeedback.textContent = `💡 建筑小秘籍：${this.level.hint}`;
    sound.speak('hint', this.level.hint);
  }

  toggleDemo() {
    this.showDemo = !this.showDemo;
    if (this.showDemo) {
      this.hintsUsed++;
      sound.playHint();
      this.elDemoBtn.classList.add('active');
      this.elDemoBtn.textContent = '🙈 隐藏解法';
      this.elFeedback.className = 'feedback-box warn';
      this.elFeedback.textContent =
        '✨ 蓝色虚线已标出一种参考方案！你可以照着拼出它，也可以创造自己独特的通关造型！';
      sound.speak('demo', '蓝色虚线就是一种参考设计图，照着观察它的面积和周长吧！');
    } else {
      sound.playClick();
      this.elDemoBtn.classList.remove('active');
      this.elDemoBtn.textContent = '✨ 演示解法';
    }
    this.render();
  }

  stopFenceWalk() {
    if (this.walkTimer) {
      clearInterval(this.walkTimer);
      this.walkTimer = null;
    }
    this.walkEdges = [];
    this.walkCount = -1;
    this.elWalkCounter.textContent = '';
  }

  startFenceWalk() {
    this.stopFenceWalk();
    const metrics = analyzeGrid(this.grid);
    if (metrics.edges.length === 0) return;

    this.walkEdges = orderPerimeterEdges(metrics.edges);
    if (prefersReducedMotion()) {
      this.walkCount = this.walkEdges.length;
      this.elWalkCounter.textContent = `🚧 周长总计：${this.walkEdges.length} 段`;
      this.render();
      return;
    }

    this.walkCount = 0;
    const stepMs = Math.max(120, Math.min(260, Math.round(2400 / this.walkEdges.length)));
    const tick = () => {
      if (this.walkCount >= this.walkEdges.length) {
        clearInterval(this.walkTimer);
        this.walkTimer = null;
        this.elWalkCounter.textContent = `🚧 巡检完毕：共 ${this.walkEdges.length} 段`;
        return;
      }
      this.walkCount++;
      sound.playFenceStep(this.walkCount - 1);
      this.elWalkCounter.textContent = `🚧 数栅栏：${this.walkCount} / ${this.walkEdges.length}`;
      this.render();
    };
    tick();
    this.walkTimer = setInterval(tick, stepMs);
  }

  // ===== Canvas 建筑蓝图绘制 =====
  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    const { rows, cols } = this.level;
    const { originX, originY, cellSize, gridW, gridH } = this.layout;
    const metrics = analyzeGrid(this.grid);
    const demoGrid = this.showDemo ? cellsToGrid(rows, cols, this.level.sampleSolution) : null;

    // 1. 柔和蓝图工作台背景
    const bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bgGrad.addColorStop(0, '#fdfdf9');
    bgGrad.addColorStop(1, '#f0f9ff');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 细微图纸背景点阵
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    for (let x = 16; x < CANVAS_W; x += 24) {
      for (let y = 16; y < CANVAS_H; y += 24) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    // 2. 网格标尺刻度（帮助直观看出宽×高与单位长度 1）
    ctx.fillStyle = '#64748b';
    ctx.font = '700 12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < cols; c++) {
      ctx.fillText(String(c + 1), originX + c * cellSize + cellSize / 2, originY - 26);
    }
    for (let r = 0; r < rows; r++) {
      ctx.fillText(String(r + 1), originX - 26, originY + r * cellSize + cellSize / 2);
    }

    // 蓝图板底衬阴影
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(originX - 4, originY - 4, gridW + 8, gridH + 8, 12);
    ctx.fill();
    ctx.restore();

    // 识别孤立分散的副区块（若不连通）
    const disconnectedSecondary = new Set();
    if (metrics.componentCount > 1) {
      const sorted = metrics.components.slice().sort((a, b) => b.length - a.length);
      for (let i = 1; i < sorted.length; i++) {
        for (const [r, c] of sorted[i]) {
          disconnectedSecondary.add(cellKey(r, c));
        }
      }
    }

    // 3. 绘制所有格子
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = originX + c * cellSize;
        const y = originY + r * cellSize;
        const key = cellKey(r, c);
        const isBlocked = this.blockedSet.has(key);
        const isPreset = this.presetSet.has(key);
        const isFilled = Boolean(this.grid[r][c]);
        const isHover = this.hoverCell && this.hoverCell.r === r && this.hoverCell.c === c;
        const isFlash = this.flashCell && this.flashCell.r === r && this.flashCell.c === c;

        // 格子底层
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#f1f5f9';
        ctx.fillRect(x, y, cellSize, cellSize);

        if (isBlocked) {
          this.drawPondCell(ctx, x, y, cellSize, isFlash);
        } else if (isFilled) {
          const warnIsolated = disconnectedSecondary.has(key);
          this.drawGrassCell(ctx, r, c, x, y, cellSize, isPreset, warnIsolated, isFlash);
        } else if (isHover) {
          ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
          ctx.fillRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
        }

        // 演示解法蓝色虚线蓝图引导
        if (demoGrid && demoGrid[r][c]) {
          ctx.save();
          ctx.fillStyle = isFilled ? 'rgba(14, 165, 233, 0.08)' : 'rgba(14, 165, 233, 0.17)';
          ctx.fillRect(x + 4, y + 4, cellSize - 8, cellSize - 8);
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(x + 5, y + 5, cellSize - 10, cellSize - 10);
          ctx.restore();
        }

        // 细网格分隔线（已铺草坪且相邻也铺了草坪时淡化内缝，强化“内部边不算周长”）
        ctx.strokeStyle = isFilled ? 'rgba(21, 128, 61, 0.22)' : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1);
      }
    }

    // 外框
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(originX, originY, gridW, gridH);

    // 4. 绘制发光周长栅栏与单位刻度
    this.drawGlowingPerimeter(ctx, metrics);

    // 5. 巡检栅栏逐段高亮 & 动物巡逻标记
    if (this.walkCount > 0 && this.walkEdges.length > 0) {
      this.drawFenceWalkOverlay(ctx);
    }

    // 6. 键盘导航焦点框
    if (this.keyboardActive) {
      const fx = originX + this.cursor.c * cellSize;
      const fy = originY + this.cursor.r * cellSize;
      ctx.save();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(fx + 3, fy + 3, cellSize - 6, cellSize - 6);
      ctx.restore();
    }
  }

  drawPondCell(ctx, x, y, size, isFlash) {
    const pad = 2;
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    grad.addColorStop(0, isFlash ? '#fb7185' : '#7dd3fc');
    grad.addColorStop(1, isFlash ? '#e11d48' : '#0284c7');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x + pad, y + pad, size - pad * 2, size - pad * 2, 8);
    ctx.fill();

    // 水波纹线条
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + size * 0.24, y + size * 0.38);
    ctx.quadraticCurveTo(x + size * 0.38, y + size * 0.3, x + size * 0.52, y + size * 0.38);
    ctx.moveTo(x + size * 0.42, y + size * 0.66);
    ctx.quadraticCurveTo(x + size * 0.58, y + size * 0.58, x + size * 0.74, y + size * 0.66);
    ctx.stroke();

    // 小荷叶点缀
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(x + size * 0.72, y + size * 0.32, size * 0.1, 0.3, Math.PI * 1.9);
    ctx.lineTo(x + size * 0.72, y + size * 0.32);
    ctx.fill();
  }

  drawGrassCell(ctx, r, c, x, y, size, isPreset, warnIsolated, isFlash) {
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    if (isPreset) {
      grad.addColorStop(0, isFlash ? '#fde047' : '#86efac');
      grad.addColorStop(1, '#22c55e');
    } else if (warnIsolated) {
      grad.addColorStop(0, '#fca5a5');
      grad.addColorStop(1, '#f87171');
    } else {
      grad.addColorStop(0, '#4ade80');
      grad.addColorStop(1, '#16a34a');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);

    // 柔和阳光高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(x + 3, y + 3, size - 6, Math.max(6, size * 0.2));

    // 小草芽装饰（基于行列稳定分布）
    ctx.strokeStyle = 'rgba(20, 83, 45, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    const gx = x + size * 0.28;
    const gy = y + size * 0.68;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx - 3, gy - 7);
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + 3, gy - 6);
    ctx.stroke();

    // 固定地基标识（金色木框与小钉子）
    if (isPreset) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 4, y + 4, size - 8, size - 8);

      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, Math.max(8, size * 0.19), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#b45309';
      ctx.font = `900 ${Math.max(11, Math.round(size * 0.25))}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('固', x + size / 2, y + size / 2 + 0.5);
    } else if (warnIsolated) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(12, Math.round(size * 0.28))}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', x + size / 2, y + size / 2);
    } else {
      // 淡雅面积单位“1”水印
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.font = `800 ${Math.max(11, Math.round(size * 0.24))}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1', x + size / 2, y + size / 2);
    }
  }

  drawGlowingPerimeter(ctx, metrics) {
    const { originX, originY, cellSize } = this.layout;
    const { edges, perimeter } = metrics;
    if (edges.length === 0) return;

    const perimMet =
      Number.isInteger(this.level.targetPerimeter) && perimeter === this.level.targetPerimeter;
    const glowColor = perimMet ? 'rgba(22, 163, 74, 0.65)' : 'rgba(245, 158, 11, 0.72)';
    const railColor = perimMet ? '#15803d' : '#f59e0b';
    const coreColor = perimMet ? '#bbf7d0' : '#fef3c7';

    // 1) 发光外晕 + 栅栏主轨
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = railColor;
    ctx.lineWidth = 6.5;

    for (const e of edges) {
      const px1 = originX + e.x1 * cellSize;
      const py1 = originY + e.y1 * cellSize;
      const px2 = originX + e.x2 * cellSize;
      const py2 = originY + e.y2 * cellSize;
      ctx.beginPath();
      ctx.moveTo(px1, py1);
      ctx.lineTo(px2, py2);
      ctx.stroke();
    }
    ctx.restore();

    // 2) 高亮内芯 + 每一段的中点单位刻度缺口
    ctx.save();
    ctx.lineCap = 'round';
    const postPoints = new Set();

    for (const e of edges) {
      const px1 = originX + e.x1 * cellSize;
      const py1 = originY + e.y1 * cellSize;
      const px2 = originX + e.x2 * cellSize;
      const py2 = originY + e.y2 * cellSize;

      ctx.strokeStyle = coreColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(px1, py1);
      ctx.lineTo(px2, py2);
      ctx.stroke();

      // 单位长度中点刻度线（清晰区分每一段长度=1）
      const mx = (px1 + px2) / 2;
      const my = (py1 + py2) / 2;
      const isHoriz = py1 === py2;
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (isHoriz) {
        ctx.moveTo(mx, my - 4.5);
        ctx.lineTo(mx, my + 4.5);
      } else {
        ctx.moveTo(mx - 4.5, my);
        ctx.lineTo(mx + 4.5, my);
      }
      ctx.stroke();

      postPoints.add(`${px1},${py1}`);
      postPoints.add(`${px2},${py2}`);
    }

    // 3) 栅栏顶点木桩
    for (const pt of postPoints) {
      const [px, py] = pt.split(',').map(Number);
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(px, py, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawFenceWalkOverlay(ctx) {
    const { originX, originY, cellSize } = this.layout;
    const count = Math.min(this.walkCount, this.walkEdges.length);

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const e = this.walkEdges[i];
      const px1 = originX + e.x1 * cellSize;
      const py1 = originY + e.y1 * cellSize;
      const px2 = originX + e.x2 * cellSize;
      const py2 = originY + e.y2 * cellSize;
      const isCurrent = i === count - 1;

      // 高亮已巡检的栅栏段
      ctx.strokeStyle = isCurrent ? '#ef4444' : '#fb923c';
      ctx.lineWidth = isCurrent ? 8 : 6;
      ctx.beginPath();
      ctx.moveTo(px1, py1);
      ctx.lineTo(px2, py2);
      ctx.stroke();

      // 在栅栏外侧一点绘制序号圆标 1, 2, 3...
      const mx = (px1 + px2) / 2;
      const my = (py1 + py2) / 2;
      let ox = 0;
      let oy = 0;
      if (e.side === 'top') oy = -12;
      else if (e.side === 'bottom') oy = 12;
      else if (e.side === 'left') ox = -12;
      else if (e.side === 'right') ox = 12;

      const bx = Math.max(12, Math.min(CANVAS_W - 12, mx + ox));
      const by = Math.max(12, Math.min(CANVAS_H - 12, my + oy));

      ctx.fillStyle = isCurrent ? '#dc2626' : '#f97316';
      ctx.beginPath();
      ctx.arc(bx, by, isCurrent ? 10 : 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${i + 1 >= 10 ? 9.5 : 10.5}px -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), bx, by + 0.5);

      // 当前步伐显示小动物巡逻员
      if (isCurrent && this.walkCount <= this.walkEdges.length) {
        ctx.font = '20px sans-serif';
        ctx.fillText(this.level.mascot || '🐰', mx, my - 2);
      }
    }
    ctx.restore();
  }
}

new AreaBuilderGame();
