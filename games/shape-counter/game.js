// 立体图形侦探 (shape-counter) - 视图渲染与交互主控
import {
  solveLevel,
  checkAnswer,
  calculateStars,
  sanitizeProgress,
  SHAPE_LABELS,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:shape-counter';
const W = 600;
const H = 360;

function shadeHex(hex, factor) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function questionVoiceKey(level) {
  if (level.kind === 'cubeStack') return 'q_cubeStack';
  if (level.kind === 'solidMix') return 'q_solid';
  if (level.kind === 'gridSquares') return 'q_square';
  if (level.kind === 'gridRects') return 'q_rect';
  if (level.kind === 'triangleComposite') return 'q_triangle';
  if (level.target === 'circle') return 'q_circle';
  if (level.target === 'square') return 'q_square';
  if (level.target === 'rect') return 'q_rect';
  if (level.target === 'triangle') return 'q_triangle';
  return null;
}

class ShapeCounterGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.inputStr = '';
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    // 3D 与动画复盘状态
    this.xray = false;
    this.layerFilter = 0; // 0 = 全部层
    this.replayIndex = -1; // -1 = 未播放复盘；>=0 表示高亮至第 replayIndex 项
    this.replayTimer = null;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0);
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
        // 隐私模式下忽略写入失败
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elPrevLevelBtn = document.getElementById('prev-level-btn');
    this.elNextLevelBtn = document.getElementById('next-level-btn');
    this.elJumpInput = document.getElementById('jump-input');
    this.elJumpBtn = document.getElementById('jump-btn');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');
    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elCubeTools = document.getElementById('cube-tools');
    this.elXrayBtn = document.getElementById('xray-btn');
    this.elLayerSelect = document.getElementById('layer-select');
    this.elReplayBtn = document.getElementById('replay-btn');
    this.elReplayCounter = document.getElementById('replay-counter');
    this.elAnswerDisplay = document.getElementById('answer-display');
    this.elKeypad = document.getElementById('keypad');
    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elFeedback = document.getElementById('feedback-box');
    this.elNextBar = document.getElementById('next-bar');
    this.elNextBtn = document.getElementById('next-btn');

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    this.elKeypad.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-key]');
      if (!btn) return;
      this.handleKey(btn.dataset.key);
    });

    this.elSubmitBtn.addEventListener('click', () => this.submitAnswer());

    this.elHintBtn.addEventListener('click', () => this.showHint());

    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    });

    this.elXrayBtn.addEventListener('click', () => {
      sound.playClick();
      this.xray = !this.xray;
      this.elXrayBtn.classList.toggle('active', this.xray);
      if (this.xray) sound.speak('xray', '打开 X 光透视啦，看看藏在里面的支撑方块吧！');
      this.render();
    });

    this.elLayerSelect.addEventListener('change', (e) => {
      sound.playClick();
      this.layerFilter = Number(e.target.value) || 0;
      this.render();
    });

    this.elReplayBtn.addEventListener('click', () => {
      this.startReplayAnimation();
    });

    if (this.elPrevLevelBtn) {
      this.elPrevLevelBtn.addEventListener('click', () => {
        if (this.levelIdx <= 0) return;
        sound.playClick();
        this.loadLevel(this.levelIdx - 1, true);
      });
    }

    if (this.elNextLevelBtn) {
      this.elNextLevelBtn.addEventListener('click', () => {
        if (this.levelIdx >= LEVELS.length - 1) return;
        sound.playClick();
        this.loadLevel(this.levelIdx + 1, true);
      });
    }

    const performJump = () => {
      if (!this.elJumpInput) return;
      const n = parseInt(this.elJumpInput.value, 10);
      if (!Number.isInteger(n) || n < 1 || n > LEVELS.length) {
        sound.playWrong();
        this.elFeedback.className = 'feedback-box warn';
        this.elFeedback.textContent = `请输入 1 到 ${LEVELS.length} 之间的题号哦！`;
        return;
      }
      sound.playClick();
      this.elJumpInput.value = '';
      this.elJumpInput.blur();
      this.loadLevel(n - 1, true);
    };

    if (this.elJumpBtn) {
      this.elJumpBtn.addEventListener('click', performJump);
    }

    if (this.elJumpInput) {
      this.elJumpInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          performJump();
        }
      });
    }

    window.addEventListener('keydown', (e) => {
      if (
        e.target &&
        (e.target.tagName === 'INPUT' ||
          e.target.tagName === 'SELECT' ||
          e.target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.key >= '0' && e.key <= '9') {
        this.handleKey(e.key);
      } else if (e.key === 'Backspace') {
        this.handleKey('back');
      } else if (e.key === 'Escape') {
        this.handleKey('clear');
      } else if (e.key === 'Enter') {
        if (this.solved) {
          const nextIdx = (this.levelIdx + 1) % LEVELS.length;
          this.loadLevel(nextIdx, true);
        } else {
          this.submitAnswer();
        }
      }
    });
  }

  handleKey(key) {
    if (this.solved) return;
    sound.playClick();
    this.elAnswerDisplay.classList.remove('wrong', 'correct');
    if (key === 'clear') {
      this.inputStr = '';
    } else if (key === 'back') {
      this.inputStr = this.inputStr.slice(0, -1);
    } else if (this.inputStr.length < 2) {
      this.inputStr = this.inputStr === '0' ? key : this.inputStr + key;
    }
    this.elAnswerDisplay.textContent = this.inputStr || '?';
  }

  stopReplay() {
    if (this.replayTimer) {
      clearInterval(this.replayTimer);
      this.replayTimer = null;
    }
    this.replayIndex = -1;
    this.elReplayCounter.textContent = '';
  }

  announceLevel() {
    if (!this.level) return;
    sound.speak(questionVoiceKey(this.level), this.level.question);
  }

  loadLevel(idx, announce = false) {
    this.stopReplay();
    sound.stopVoice();
    this.levelIdx = idx;
    this.level = LEVELS[idx];
    this.solution = solveLevel(this.level);
    this.inputStr = '';
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.xray = false;
    this.layerFilter = 0;

    this.elQuestion.textContent = this.level.question;
    this.elLevelTag.textContent = `第 ${this.level.id} / ${LEVELS.length} 关 · ${this.level.title}`;
    this.elAnswerDisplay.textContent = '?';
    this.elAnswerDisplay.classList.remove('wrong', 'correct');
    this.elFeedback.className = 'feedback-box';
    this.elFeedback.textContent = '仔细观察图形，别漏掉重叠或藏在后面的部分哦！';
    this.elNextBar.style.display = 'none';
    this.elReplayBtn.style.display = 'none';
    this.elXrayBtn.classList.remove('active');

    // 配置立体方块辅助工具
    if (this.level.kind === 'cubeStack') {
      this.elCubeTools.style.display = 'flex';
      const opts = ['<option value="0">全部层</option>'];
      for (let l = 1; l <= this.solution.maxLayer; l++) {
        opts.push(`<option value="${l}">只看第 ${l} 层</option>`);
      }
      this.elLayerSelect.innerHTML = opts.join('');
      this.elLayerSelect.value = '0';
    } else {
      this.elCubeTools.style.display = 'none';
    }

    this.renderNavigation();
    this.updateStarBadge();
    this.render();
    if (announce) this.announceLevel();
  }

  renderNavigation() {
    const activeChapter = this.level.chapter;
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.className = `chap-btn${ch.id === activeChapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.shortName || ch.name} ${ch.range[0]}–${ch.range[1]}`;
      btn.title = `${ch.name}（第 ${ch.range[0]}–${ch.range[1]} 题）`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(ch.range[0] - 1, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    if (this.elPrevLevelBtn) {
      this.elPrevLevelBtn.disabled = this.levelIdx <= 0;
    }
    if (this.elNextLevelBtn) {
      this.elNextLevelBtn.disabled = this.levelIdx >= LEVELS.length - 1;
    }
    if (this.elJumpInput) {
      this.elJumpInput.max = String(LEVELS.length);
      this.elJumpInput.placeholder = String(this.level.id);
    }

    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((l) => l.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const st = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      const classes = ['lv-pill'];
      if (st > 0) classes.push('solved');
      if (lv.id === this.level.id) classes.push('active');
      btn.className = classes.join(' ');
      btn.innerHTML = `
        <span class="lv-num">${lv.id}</span>
        <span class="lv-stars">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span>
      `;
      btn.title = `第 ${lv.id} 题 · ${lv.title}`;
      btn.setAttribute('aria-label', `第 ${lv.id} 题 ${lv.title}`);
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(lv.id - 1, true);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  showHint() {
    sound.playHint();
    this.hintsUsed++;
    this.elFeedback.className = 'feedback-box warn';
    let extra = '';
    if (this.level.kind === 'cubeStack' && this.solution.hiddenCount > 0) {
      extra = `（提示：可以点左下角“👁️ X光透视”或“分层查看”看看藏在里面的 ${this.solution.hiddenCount} 块哦！）`;
    }
    this.elFeedback.textContent = `💡 侦探提示：${this.level.hint}${extra}`;
  }

  submitAnswer() {
    if (this.solved) return;
    if (!this.inputStr) {
      sound.playWrong();
      this.elFeedback.className = 'feedback-box warn';
      this.elFeedback.textContent = '请先用数字键盘输入你数出来的个数！';
      return;
    }

    const expected = this.solution.answer;
    if (checkAnswer(this.inputStr, expected)) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(this.level.id, stars);
      this.updateStarBadge();
      this.renderNavigation();

      sound.playWin();
      const winKey = `win_${(this.level.id % 3) + 1}`;
      sound.speak(winKey, '答对啦！你真棒！');
      this.elAnswerDisplay.classList.add('correct');
      this.elFeedback.className = 'feedback-box ok';
      this.elFeedback.textContent = `🎉 答对啦！${'⭐'.repeat(stars)} ${this.level.explain}`;
      this.elNextBar.style.display = 'flex';
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '重温第 1 关 ↻';
      this.elReplayBtn.style.display = 'inline-block';
      this.startReplayAnimation();
    } else {
      this.wrongAttempts++;
      sound.playWrong();
      this.elAnswerDisplay.classList.remove('wrong');
      void this.elAnswerDisplay.offsetWidth;
      this.elAnswerDisplay.classList.add('wrong');
      const guess = Number(this.inputStr);
      const isLow = guess < expected;
      sound.speak(isLow ? 'wrong_low' : 'wrong_high');
      const clue = isLow ? '数少了一点点哦，再找找有没有藏起来或拼成的大图形！' : '稍微数多了一点点，再仔细核对一遍哦！';
      this.elFeedback.className = 'feedback-box warn';
      this.elFeedback.textContent = `🤔 还差一点点！${clue}`;
      this.inputStr = '';
      setTimeout(() => {
        if (!this.solved && !this.inputStr) this.elAnswerDisplay.textContent = '?';
      }, 650);
    }
  }

  startReplayAnimation() {
    this.stopReplay();
    const total = this.solution.items.length;
    if (!total) return;
    this.replayIndex = 0;
    this.render();
    sound.playCountStep(0);
    this.elReplayCounter.textContent = `🔎 逐个核对：1 / ${total}`;

    const stepMs = total > 35 ? 140 : total > 20 ? 180 : total > 10 ? 280 : 440;
    this.replayTimer = setInterval(() => {
      this.replayIndex++;
      if (this.replayIndex >= total) {
        clearInterval(this.replayTimer);
        this.replayTimer = null;
        this.replayIndex = total - 1;
        this.elReplayCounter.textContent = `✅ 全部数完：共 ${total} 个！`;
        this.render();
        return;
      }
      sound.playCountStep(this.replayIndex);
      this.elReplayCounter.textContent = `🔎 逐个核对：${this.replayIndex + 1} / ${total}`;
      this.render();
    }, stepMs);
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    // 淡淡的建筑方格草图底纹
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 24; x < W; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 24; y < H; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    switch (this.level.kind) {
      case 'overlap2d':
        this.renderOverlap2D(ctx);
        break;
      case 'gridSquares':
      case 'gridRects':
        this.renderGridComposite(ctx);
        break;
      case 'triangleComposite':
        this.renderTriangleComposite(ctx);
        break;
      case 'cubeStack':
        this.renderCubeStack(ctx);
        break;
      case 'solidMix':
        this.renderSolidMix(ctx);
        break;
    }
  }

  drawBadge(ctx, x, y, num, active = false, compact = false) {
    ctx.save();
    const radius = compact ? (active ? 13 : 9.5) : (active ? 15 : 12);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#f59e0b' : '#0284c7';
    ctx.fill();
    ctx.lineWidth = compact ? 2 : 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    const fontSize = compact ? (active ? 12 : 10) : (active ? 14 : 12);
    ctx.font = `900 ${fontSize}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), x, y + 1);
    ctx.restore();
  }

  draw2DShape(ctx, s, alpha, lineWidth, strokeColor = null) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    ctx.strokeStyle = strokeColor || shadeHex(s.color, 0.72);
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (s.type === 'circle') {
      ctx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
    } else if (s.type === 'square') {
      ctx.rect(s.x, s.y, s.size, s.size);
    } else if (s.type === 'rect') {
      ctx.rect(s.x, s.y, s.w, s.h);
    } else if (s.type === 'triangle') {
      ctx.moveTo(s.points[0][0], s.points[0][1]);
      ctx.lineTo(s.points[1][0], s.points[1][1]);
      ctx.lineTo(s.points[2][0], s.points[2][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.globalAlpha = Math.min(1, alpha + 0.45);
    ctx.stroke();
    ctx.restore();
  }

  shapeCenter(s) {
    if (s.type === 'circle') return [s.cx, s.cy];
    if (s.type === 'square') return [s.x + s.size / 2, s.y + s.size / 2];
    if (s.type === 'rect') return [s.x + s.w / 2, s.y + s.h / 2];
    if (s.type === 'triangle') {
      return [
        (s.points[0][0] + s.points[1][0] + s.points[2][0]) / 3,
        (s.points[0][1] + s.points[1][1] + s.points[2][1]) / 3,
      ];
    }
    return [W / 2, H / 2];
  }

  renderOverlap2D(ctx) {
    const matched = this.solution.items;
    const replaying = this.replayIndex >= 0;

    for (const s of this.level.shapes) {
      const mIdx = matched.indexOf(s);
      if (!replaying) {
        this.draw2DShape(ctx, s, 0.36, 4);
      } else if (mIdx === -1) {
        this.draw2DShape(ctx, s, 0.1, 2);
      } else if (mIdx <= this.replayIndex) {
        const isCurrent = mIdx === this.replayIndex;
        this.draw2DShape(ctx, s, isCurrent ? 0.62 : 0.42, isCurrent ? 6 : 4, isCurrent ? '#f59e0b' : null);
      } else {
        this.draw2DShape(ctx, s, 0.22, 3);
      }
    }

    if (replaying) {
      for (let i = 0; i <= this.replayIndex && i < matched.length; i++) {
        const [cx, cy] = this.shapeCenter(matched[i]);
        this.drawBadge(ctx, cx, cy, i + 1, i === this.replayIndex);
      }
    }
  }

  renderGridComposite(ctx) {
    const { rows, cols, mask } = this.level;
    const maxW = W - 60;
    const maxH = H - 50;
    let cellW;
    let cellH;
    if (this.level.cellW || this.level.cellH) {
      cellW = this.level.cellW || 92;
      cellH = this.level.cellH || cellW;
      const scale = Math.min(1, maxW / (cols * cellW), maxH / (rows * cellH));
      cellW = Math.floor(cellW * scale);
      cellH = Math.floor(cellH * scale);
    } else {
      const side = Math.min(92, Math.floor(maxW / cols), Math.floor(maxH / rows));
      cellW = side;
      cellH = side;
    }
    const gridW = cols * cellW;
    const gridH = rows * cellH;
    const ox = (W - gridW) / 2;
    const oy = (H - gridH) / 2;

    // 绘制基础方格
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (mask && !mask[r][c]) continue;
        const x = ox + c * cellW;
        const y = oy + r * cellH;
        ctx.fillStyle = '#fffbeb';
        ctx.fillRect(x, y, cellW, cellH);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(x, y, cellW, cellH);
      }
    }

    // 复盘时高亮当前正在数的组合矩形/正方形
    if (this.replayIndex >= 0 && this.replayIndex < this.solution.items.length) {
      const item = this.solution.items[this.replayIndex];
      const x = ox + item.c * cellW;
      const y = oy + item.r * cellH;
      const w = item.w * cellW;
      const h = item.h * cellH;

      ctx.save();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
      ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 6;
      ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
      ctx.restore();

      const tag = `${item.w}×${item.h}`;
      this.drawBadge(ctx, x + w / 2, y + h / 2 - 12, this.replayIndex + 1, true);
      ctx.save();
      ctx.fillStyle = '#9a3412';
      ctx.font = '800 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tag, x + w / 2, y + h / 2 + 14);
      ctx.restore();
    }
  }

  renderTriangleComposite(ctx) {
    const outer = this.level.outer;
    ctx.save();
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(outer[0][0], outer[0][1]);
    ctx.lineTo(outer[1][0], outer[1][1]);
    ctx.lineTo(outer[2][0], outer[2][1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 画内部所有小三角形边
    for (const tri of this.level.triangles) {
      ctx.beginPath();
      ctx.moveTo(tri.points[0][0], tri.points[0][1]);
      ctx.lineTo(tri.points[1][0], tri.points[1][1]);
      ctx.lineTo(tri.points[2][0], tri.points[2][1]);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    if (this.replayIndex >= 0 && this.replayIndex < this.solution.items.length) {
      const tri = this.solution.items[this.replayIndex];
      ctx.save();
      ctx.fillStyle = tri.color;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(tri.points[0][0], tri.points[0][1]);
      ctx.lineTo(tri.points[1][0], tri.points[1][1]);
      ctx.lineTo(tri.points[2][0], tri.points[2][1]);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();

      const cx = (tri.points[0][0] + tri.points[1][0] + tri.points[2][0]) / 3;
      const cy = (tri.points[0][1] + tri.points[1][1] + tri.points[2][1]) / 3;
      this.drawBadge(ctx, cx, cy, this.replayIndex + 1, true);
    }
  }

  renderCubeStack(ctx) {
    const heights = this.level.heights;
    const rows = heights.length;
    const cols = heights[0].length;
    let tw = 46; // 半菱形宽
    let th = 24; // 半菱形高
    let ch = 42; // 立方体竖直高度

    const measureBounds = (twVal, thVal, chVal) => {
      const ix = (r, c) => (c - r) * twVal;
      const iy = (r, c, z) => (c + r) * thVal - z * chVal;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = heights[r][c] || 0;
          const x = ix(r, c);
          const yBot = iy(r, c, 0) + thVal + chVal;
          const yTop = h > 0 ? iy(r, c, h - 1) - thVal : iy(r, c, 0) + chVal - thVal;
          minX = Math.min(minX, x - twVal);
          maxX = Math.max(maxX, x + twVal);
          minY = Math.min(minY, yTop);
          maxY = Math.max(maxY, yBot);
        }
      }
      return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
    };

    let bounds = measureBounds(tw, th, ch);
    const maxW = W - 44;
    const maxH = H - 44;
    const scale = Math.min(1, maxW / bounds.width, maxH / bounds.height);
    if (scale < 1) {
      tw *= scale;
      th *= scale;
      ch *= scale;
      bounds = measureBounds(tw, th, ch);
    }

    // 自动居中投影原点，确保任意 3×4 / 4×4 四层堆叠都有清晰安全边距
    const isoX = (r, c) => (c - r) * tw;
    const isoY = (r, c, z) => (c + r) * th - z * ch;
    const ox = W / 2 - (bounds.minX + bounds.maxX) / 2;
    const oy = H / 2 - (bounds.minY + bounds.maxY) / 2;

    // 绘制淡色地板网格投影
    ctx.save();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = ox + isoX(r, c);
        const y = oy + isoY(r, c, 0) + ch;
        ctx.beginPath();
        ctx.moveTo(x, y - th);
        ctx.lineTo(x + tw, y);
        ctx.lineTo(x, y + th);
        ctx.lineTo(x - tw, y);
        ctx.closePath();
        ctx.fillStyle = (heights[r][c] || 0) > 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(226, 232, 240, 0.25)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    ctx.restore();

    const layerColors = ['#38bdf8', '#4ade80', '#fbbf24', '#f472b6'];
    const cubes = this.solution.items;
    const replaying = this.replayIndex >= 0;

    // 复盘时按层从下往上顺序编号
    const orderedForReplay = cubes.slice().sort((a, b) => a.layer - b.layer || a.r - b.r || a.c - b.c);

    for (const cb of cubes) {
      const x = ox + isoX(cb.r, cb.c);
      const y = oy + isoY(cb.r, cb.c, cb.z);
      const replayPos = orderedForReplay.indexOf(cb);
      const isLayerHidden = this.layerFilter > 0 && cb.layer !== this.layerFilter;
      const baseColor = cb.hidden && this.xray ? '#f59e0b' : layerColors[(cb.layer - 1) % layerColors.length];

      let alpha = 1;
      if (isLayerHidden) alpha = 0.12;
      else if (this.xray && !cb.hidden) alpha = 0.34;
      else if (replaying && replayPos > this.replayIndex) alpha = 0.28;

      const isCurrent = replaying && replayPos === this.replayIndex;
      this.drawIsoCube(ctx, x, y, tw, th, ch, baseColor, alpha, isCurrent, cb.hidden && this.xray);
    }

    // 标注隐藏方块或复盘序号
    if (this.xray && !replaying) {
      const labelFontSize = Math.max(10, Math.round(13 * scale));
      const hiddenLabel = cubes.filter((cb) => cb.hidden).length > 6 ? '藏' : '藏在下面!';
      for (const cb of cubes) {
        if (!cb.hidden) continue;
        const x = ox + isoX(cb.r, cb.c);
        const y = oy + isoY(cb.r, cb.c, cb.z);
        ctx.save();
        ctx.fillStyle = '#9a3412';
        ctx.font = `900 ${labelFontSize}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(hiddenLabel, x, y + 4);
        ctx.restore();
      }
    }

    if (replaying) {
      const compact = scale < 0.9 || orderedForReplay.length > 18;
      for (let i = 0; i <= this.replayIndex && i < orderedForReplay.length; i++) {
        const cb = orderedForReplay[i];
        const x = ox + isoX(cb.r, cb.c);
        const y = oy + isoY(cb.r, cb.c, cb.z);
        this.drawBadge(ctx, x, y + 2, i + 1, i === this.replayIndex, compact);
      }
    }
  }

  drawIsoCube(ctx, x, y, tw, th, ch, color, alpha, highlight, dashed) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    ctx.lineWidth = highlight ? 3.5 : 2;
    ctx.strokeStyle = highlight ? '#ea580c' : '#1e293b';
    if (dashed) ctx.setLineDash([5, 3]);

    // 顶面
    ctx.beginPath();
    ctx.moveTo(x, y - th);
    ctx.lineTo(x + tw, y);
    ctx.lineTo(x, y + th);
    ctx.lineTo(x - tw, y);
    ctx.closePath();
    ctx.fillStyle = shadeHex(color, 1.15);
    ctx.fill();
    ctx.stroke();

    // 左面
    ctx.beginPath();
    ctx.moveTo(x - tw, y);
    ctx.lineTo(x, y + th);
    ctx.lineTo(x, y + th + ch);
    ctx.lineTo(x - tw, y + ch);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();

    // 右面
    ctx.beginPath();
    ctx.moveTo(x + tw, y);
    ctx.lineTo(x, y + th);
    ctx.lineTo(x, y + th + ch);
    ctx.lineTo(x + tw, y + ch);
    ctx.closePath();
    ctx.fillStyle = shadeHex(color, 0.78);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  renderSolidMix(ctx) {
    const matched = this.solution.items;
    const replaying = this.replayIndex >= 0;

    // 画桌面地平线
    ctx.save();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.beginPath();
    ctx.ellipse(W / 2, 306, 245, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (const s of this.level.solids) {
      const mIdx = matched.indexOf(s);
      let alpha = 1;
      let highlight = false;
      if (replaying) {
        if (mIdx === -1) alpha = 0.22;
        else if (mIdx === this.replayIndex) highlight = true;
        else if (mIdx > this.replayIndex) alpha = 0.55;
      }
      this.drawSolid3D(ctx, s, alpha, highlight);
    }

    if (replaying) {
      for (let i = 0; i <= this.replayIndex && i < matched.length; i++) {
        const s = matched[i];
        this.drawBadge(ctx, s.x, s.y - 6, i + 1, i === this.replayIndex);
      }
    }
  }

  drawSolid3D(ctx, s, alpha, highlight) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    ctx.lineWidth = highlight ? 4.5 : 2.5;
    ctx.strokeStyle = highlight ? '#ea580c' : '#1e293b';

    if (s.type === 'cube' || s.type === 'cuboid') {
      const w = s.type === 'cube' ? s.size : s.w;
      const h = s.type === 'cube' ? s.size : s.h;
      const d = s.type === 'cube' ? s.size * 0.42 : (s.d || 32) * 0.6;
      const dx = d * 0.75;
      const dy = -d * 0.55;
      const x0 = s.x - w / 2;
      const y0 = s.y - h / 2;

      // 顶面
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + dx, y0 + dy);
      ctx.lineTo(x0 + w + dx, y0 + dy);
      ctx.lineTo(x0 + w, y0);
      ctx.closePath();
      ctx.fillStyle = shadeHex(s.color, 1.18);
      ctx.fill();
      ctx.stroke();

      // 右侧面
      ctx.beginPath();
      ctx.moveTo(x0 + w, y0);
      ctx.lineTo(x0 + w + dx, y0 + dy);
      ctx.lineTo(x0 + w + dx, y0 + h + dy);
      ctx.lineTo(x0 + w, y0 + h);
      ctx.closePath();
      ctx.fillStyle = shadeHex(s.color, 0.76);
      ctx.fill();
      ctx.stroke();

      // 正面
      ctx.beginPath();
      ctx.rect(x0, y0, w, h);
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.stroke();
    } else if (s.type === 'cylinder') {
      const { x, y, r, h } = s;
      const ry = Math.max(7, r * 0.36);
      const topY = y - h / 2;
      const botY = y + h / 2;

      const grad = ctx.createLinearGradient(x - r, y, x + r, y);
      grad.addColorStop(0, shadeHex(s.color, 0.85));
      grad.addColorStop(0.35, shadeHex(s.color, 1.15));
      grad.addColorStop(1, shadeHex(s.color, 0.72));

      ctx.beginPath();
      ctx.moveTo(x - r, topY);
      ctx.lineTo(x - r, botY);
      ctx.ellipse(x, botY, r, ry, 0, Math.PI, 0, true);
      ctx.lineTo(x + r, topY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.stroke();

      // 顶圆
      ctx.beginPath();
      ctx.ellipse(x, topY, r, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = shadeHex(s.color, 1.2);
      ctx.fill();
      ctx.stroke();
    } else if (s.type === 'sphere') {
      const { x, y, r } = s;
      const grad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, shadeHex(s.color, 1.1));
      grad.addColorStop(1, shadeHex(s.color, 0.68));
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.stroke();
    } else if (s.type === 'cone') {
      const { x, y, r, h } = s;
      const ry = Math.max(7, r * 0.34);
      const botY = y + h / 2;
      const tipY = y - h / 2;

      const grad = ctx.createLinearGradient(x - r, y, x + r, y);
      grad.addColorStop(0, shadeHex(s.color, 0.88));
      grad.addColorStop(0.35, shadeHex(s.color, 1.18));
      grad.addColorStop(1, shadeHex(s.color, 0.72));

      ctx.beginPath();
      ctx.moveTo(x, tipY);
      ctx.lineTo(x + r, botY);
      ctx.ellipse(x, botY, r, ry, 0, 0, Math.PI);
      ctx.lineTo(x, tipY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ShapeCounterGame();
});
