// 杠杆与滑轮实验室 (lever-pulley-lab) - 实时物理画布、交互控制与关卡管理
import {
  BEAM_MIN_POS,
  BEAM_MAX_POS,
  LEVER_TYPE_INFO,
  PULLEY_CONFIGS,
  evaluateLever,
  evaluatePulley,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:lever-pulley-lab';
const W = 660;
const H = 400;

// 杠杆木杆画布几何常量
const BEAM_LEFT_X = 80;
const BEAM_STEP = 50; // 10 格共 500px (80..580)
const FULCRUM_Y = 206;
const TABLE_Y = 330;

// 滑轮树屋画布几何常量
const PULLEY_BEAM_Y = 58;
const GROUND_BASKET_Y = 322;
const TOP_BASKET_Y = 186;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function fmtNum(n, digits = 1) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-4) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(digits);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function cloneWeights(weights) {
  return (weights || []).map((w) => ({ ...w }));
}

class LeverPulleyLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.sandboxActive = false;
    this.sandboxSubMode = 'lever'; // 'lever' | 'pulley'
    this.levelIdx = 0;

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showOverlay = true;
    this.selectedTrayMass = 4;
    this.selectedPeg = 8;
    this.nextWeightSeq = 1;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 实时实验状态
    this.lab = {
      mode: 'lever',
      fulcrumPos: 5,
      weights: [],
      pulleyType: 'fixed',
      loadN: 12,
      liftHeightM: 0,
      targetLiftM: 2,
      maxScaleN: 10,
      animal: 'panda',
      selectedChoice: '',
    };

    // 动画与拖拽状态
    this.currentTiltDeg = 0;
    this.wasBalanced = false;
    this.ropeOffset = 0;
    this.wheelAngle = 0;
    this.lastLiftM = 0;
    this.autoHoistTarget = null;
    this.overloadShake = 0;
    this.confetti = [];
    this.hoverPeg = null;
    this.hoverWeightId = null;
    this.hoverFulcrum = false;
    this.dragging = null;
    this.hitWeights = []; // 每帧缓存可交互钩码矩形
    this.scaleHandleRect = null; // 滑轮弹簧测力计拉手区域

    this.time = 0;
    this.lastFrame = 0;
    this.lastHoistSfx = 0;
    this.rafId = null;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0);
    this.startLoop();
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
        // 隐私模式下忽略存储异常
      }
    }
  }

  currentLevel() {
    return LEVELS[this.levelIdx] || LEVELS[0];
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elOverlayToggle = document.getElementById('overlay-toggle-btn');
    this.elPillPrimary = document.getElementById('pill-primary');
    this.elPillSecondary = document.getElementById('pill-secondary');
    this.elPillTertiary = document.getElementById('pill-tertiary');

    this.elPanelTitle = document.getElementById('panel-title');
    this.elShortcutTip = document.getElementById('shortcut-tip');

    // 杠杆控件
    this.elLeverControls = document.getElementById('lever-controls');
    this.elCtrlFulcrum = document.getElementById('ctrl-fulcrum');
    this.elFulcrumVal = document.getElementById('fulcrum-value');
    this.elFulcrumSlider = document.getElementById('fulcrum-slider');
    this.elFulcrumDec = document.getElementById('fulcrum-dec');
    this.elFulcrumInc = document.getElementById('fulcrum-inc');

    this.elCtrlTray = document.getElementById('ctrl-tray');
    this.elWeightCountBadge = document.getElementById('weight-count-badge');
    this.elTrayButtons = document.getElementById('tray-buttons');
    this.elSelectedPegLabel = document.getElementById('selected-peg-label');
    this.elHangSelectedBtn = document.getElementById('hang-selected-btn');
    this.elUndoWeightBtn = document.getElementById('undo-weight-btn');
    this.elClearWeightsBtn = document.getElementById('clear-weights-btn');

    // 滑轮控件
    this.elPulleyControls = document.getElementById('pulley-controls');
    this.elPulleySegmentsBadge = document.getElementById('pulley-segments-badge');
    this.elPulleyList = document.getElementById('pulley-list');

    this.elCtrlSandboxLoad = document.getElementById('ctrl-sandbox-load');
    this.elLoadVal = document.getElementById('load-value');
    this.elLoadSlider = document.getElementById('load-slider');
    this.elLoadDec = document.getElementById('load-dec');
    this.elLoadInc = document.getElementById('load-inc');
    this.elAnimalPresets = document.getElementById('animal-presets');

    this.elHoistVal = document.getElementById('hoist-value');
    this.elHoistSlider = document.getElementById('hoist-slider');
    this.elHoistDown = document.getElementById('hoist-down');
    this.elHoistUp = document.getElementById('hoist-up');
    this.elHoistFullBtn = document.getElementById('hoist-full-btn');
    this.elHoistResetBtn = document.getElementById('hoist-reset-btn');
    this.elScaleStatus = document.getElementById('scale-status');

    // 选择题与通用操作
    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elCardToggleBtn = document.getElementById('card-toggle-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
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
      const text = this.sandboxActive ? SANDBOX_MODE.description : this.currentLevel().question;
      sound.speak(null, text);
    });

    this.elOverlayToggle.addEventListener('click', () => {
      sound.playClick();
      this.showOverlay = !this.showOverlay;
      this.elOverlayToggle.classList.toggle('active', this.showOverlay);
      this.elOverlayToggle.setAttribute('aria-pressed', String(this.showOverlay));
      this.elOverlayToggle.textContent = this.showOverlay
        ? '📐 力矩与公式标注：开'
        : '📐 力矩与公式标注：关';
      this.renderCanvas();
    });

    // 支点控制
    this.elFulcrumSlider.addEventListener('input', () => {
      this.setFulcrum(Number(this.elFulcrumSlider.value));
    });
    this.elFulcrumDec.addEventListener('click', () => {
      this.setFulcrum(this.lab.fulcrumPos - 1);
    });
    this.elFulcrumInc.addEventListener('click', () => {
      this.setFulcrum(this.lab.fulcrumPos + 1);
    });

    // 砝码盘与刻度快捷按钮
    this.elTrayButtons.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mass]');
      if (!btn) return;
      sound.playClick();
      this.selectedTrayMass = Number(btn.dataset.mass);
      this.renderTrayButtons();
    });

    this.elHangSelectedBtn.addEventListener('click', () => {
      this.hangWeightAt(this.selectedPeg, this.selectedTrayMass);
    });
    this.elUndoWeightBtn.addEventListener('click', () => {
      this.removeLastUserWeight();
    });
    this.elClearWeightsBtn.addEventListener('click', () => {
      this.clearUserWeights();
    });

    // 滑轮选择
    this.elPulleyList.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pulley]');
      if (!card) return;
      this.setPulleyType(card.dataset.pulley);
    });

    // 沙盒重物控制
    this.elLoadSlider.addEventListener('input', () => {
      this.setSandboxLoad(Number(this.elLoadSlider.value));
    });
    this.elLoadDec.addEventListener('click', () => {
      sound.playClick();
      this.setSandboxLoad(this.lab.loadN - 2);
    });
    this.elLoadInc.addEventListener('click', () => {
      sound.playClick();
      this.setSandboxLoad(this.lab.loadN + 2);
    });
    this.elAnimalPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-animal]');
      if (!btn) return;
      sound.playClick();
      this.lab.animal = btn.dataset.animal;
      this.setSandboxLoad(Number(btn.dataset.load));
    });

    // 弹簧测力计起吊控制
    this.elHoistSlider.addEventListener('input', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(Number(this.elHoistSlider.value), true);
    });
    this.elHoistDown.addEventListener('click', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(this.lab.liftHeightM - 0.5, true);
    });
    this.elHoistUp.addEventListener('click', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(this.lab.liftHeightM + 0.5, true);
    });
    this.elHoistFullBtn.addEventListener('click', () => {
      this.triggerAutoHoist(this.lab.targetLiftM);
    });
    this.elHoistResetBtn.addEventListener('click', () => {
      this.autoHoistTarget = null;
      sound.playClick();
      this.setLiftHeight(0, false);
    });

    // 科学规律选项
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.renderChoiceList();
    });

    // 验证、提示、原理卡、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.verifyMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elCardToggleBtn.addEventListener('click', () => this.toggleSandboxCard());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.sandboxActive) {
        this.loadSandbox(this.sandboxSubMode);
      } else {
        this.loadLevel(this.levelIdx);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.sandboxActive) {
        this.elScienceCard.hidden = true;
        return;
      }
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.loadSandbox('lever');
      }
    });

    // Canvas 指针交互（挂钩码、拖拽支点/钩码、拖拽弹簧测力计）
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onCanvasPointerUp(e));
    window.addEventListener('pointercancel', (e) => this.onCanvasPointerUp(e));

    // 键盘支持
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  getActiveConfig() {
    if (this.sandboxActive) {
      return this.sandboxSubMode === 'lever'
        ? SANDBOX_MODE.leverDefault
        : SANDBOX_MODE.pulleyDefault;
    }
    return this.currentLevel();
  }

  loadLevel(idx) {
    this.sandboxActive = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = this.currentLevel();

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.autoHoistTarget = null;
    this.confetti = [];
    this.dragging = null;

    if (level.mode === 'lever') {
      this.lab = {
        mode: 'lever',
        fulcrumPos: level.initialState.fulcrumPos,
        weights: cloneWeights(level.initialState.weights),
        pulleyType: 'fixed',
        loadN: 12,
        liftHeightM: 0,
        targetLiftM: 2,
        maxScaleN: 10,
        animal: 'panda',
        selectedChoice: level.initialState.selectedChoice || '',
      };
      this.selectedTrayMass = level.tray && level.tray.length > 0 ? level.tray[0] : 2;
      this.selectedPeg = clamp(this.lab.fulcrumPos + 3, BEAM_MIN_POS, BEAM_MAX_POS);
      const ev = evaluateLever(this.lab);
      this.currentTiltDeg = ev.tiltAngleDeg;
      this.wasBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;
    } else {
      this.lab = {
        mode: 'pulley',
        fulcrumPos: 5,
        weights: [],
        pulleyType: level.initialState.pulleyType,
        loadN: level.initialState.loadN,
        liftHeightM: level.initialState.liftHeightM || 0,
        targetLiftM: level.targetLiftM || 2,
        maxScaleN: level.maxScaleN || 10,
        animal: level.animal || 'panda',
        selectedChoice: level.initialState.selectedChoice || '',
      };
      this.lastLiftM = this.lab.liftHeightM;
    }

    this.elScienceCard.hidden = true;
    this.setFeedback(
      level.mode === 'lever'
        ? (level.tray.length > 0
          ? '先在右侧选好钩码重量，再点击木杆刻度挂上；点击已挂钩码可取下！'
          : '拖动金色三角形支点或滑动支点调节条，寻找平衡位置吧！')
        : '切换滑轮装置对比拉力与方向，再拖动测力计或滑块把吊篮拉上树屋！',
      '',
    );

    this.syncAllUI();
  }

  loadSandbox(subMode = 'lever') {
    this.sandboxActive = true;
    this.sandboxSubMode = subMode === 'pulley' ? 'pulley' : 'lever';
    this.solved = false;
    this.autoHoistTarget = null;
    this.confetti = [];
    this.dragging = null;

    if (this.sandboxSubMode === 'lever') {
      const def = SANDBOX_MODE.leverDefault;
      this.lab = {
        mode: 'lever',
        fulcrumPos: def.fulcrumPos,
        weights: cloneWeights(def.weights),
        pulleyType: 'block2',
        loadN: 12,
        liftHeightM: 0,
        targetLiftM: 3,
        maxScaleN: 36,
        animal: 'panda',
        selectedChoice: '',
      };
      this.selectedTrayMass = 4;
      this.selectedPeg = 8;
      const ev = evaluateLever(this.lab);
      this.currentTiltDeg = ev.tiltAngleDeg;
      this.wasBalanced = ev.balanced;
    } else {
      const def = SANDBOX_MODE.pulleyDefault;
      this.lab = {
        mode: 'pulley',
        fulcrumPos: 5,
        weights: [],
        pulleyType: def.pulleyType,
        loadN: def.loadN,
        liftHeightM: 0,
        targetLiftM: def.targetLiftM,
        maxScaleN: def.maxScaleN,
        animal: def.animal,
        selectedChoice: '',
      };
      this.lastLiftM = 0;
    }

    this.elScienceCard.hidden = true;
    this.setFeedback(
      this.sandboxSubMode === 'lever'
        ? '🧪 自由杠杆台：点击木杆任意左右刻度挂钩码，点钩码可取下，拖动支点观察省力/等臂/费力变化！'
        : '🧪 自由滑轮台：自由切换 5 种滑轮组合和重物，拉动测力计验证“拉力 × 拉绳距离 = 物重 × 上升高度”！',
      '',
    );

    this.syncAllUI();
  }

  // ==================== 导航与 UI 同步 ====================

  syncAllUI() {
    this.renderStarsHeader();
    this.renderChapterStrip();
    this.renderLevelStrip();

    const cfg = this.getActiveConfig();
    const isLever = this.lab.mode === 'lever';

    // 题目栏
    if (this.sandboxActive) {
      this.elQuestion.textContent = SANDBOX_MODE.description;
      this.elLevelTag.textContent = this.sandboxSubMode === 'lever' ? '🧪 自由杠杆' : '🧪 自由滑轮';
      this.elLevelTag.classList.add('sandbox');
    } else {
      this.elQuestion.textContent = `${cfg.title}：${cfg.question}`;
      this.elLevelTag.textContent = `第 ${cfg.id} / ${LEVELS.length} 关`;
      this.elLevelTag.classList.remove('sandbox');
    }

    // 面板标题与快捷键提示
    this.elPanelTitle.textContent = isLever ? '🎛️ 杠杆实验调节台' : '🎛️ 滑轮树屋控制台';
    this.elShortcutTip.textContent = isLever
      ? '←/→ 选刻度 · 空格挂码 · [/] 移支点 · Enter 验证'
      : '1–5 换滑轮 · ↑/↓ 拉绳 · Enter 验证';

    // 显示对应控制组
    this.elLeverControls.hidden = !isLever;
    this.elPulleyControls.hidden = isLever;

    // 按钮可见性
    this.elSubmitBtn.hidden = this.sandboxActive;
    this.elHintBtn.hidden = this.sandboxActive;
    this.elCardToggleBtn.hidden = !(this.sandboxActive || this.solved);

    if (isLever) {
      const canMoveFulcrum = Boolean(cfg.allowMoveFulcrum);
      this.elCtrlFulcrum.hidden = !canMoveFulcrum;
      if (canMoveFulcrum) {
        const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
        this.elFulcrumSlider.min = String(fMin);
        this.elFulcrumSlider.max = String(fMax);
        this.elFulcrumSlider.value = String(this.lab.fulcrumPos);
        this.elFulcrumVal.textContent = `刻度 ${this.lab.fulcrumPos}`;
      }

      const hasTray = Array.isArray(cfg.tray) && cfg.tray.length > 0;
      this.elCtrlTray.hidden = !hasTray;
      if (hasTray) {
        this.renderTrayButtons();
        this.updatePegReadout();
      }
    } else {
      this.elCtrlSandboxLoad.hidden = !this.sandboxActive;
      if (this.sandboxActive) {
        this.elLoadSlider.value = String(this.lab.loadN);
        this.elLoadVal.textContent = `${this.lab.loadN} N`;
      }
      this.elHoistSlider.max = String(this.lab.targetLiftM);
      this.elHoistSlider.value = String(this.lab.liftHeightM);
      this.renderPulleyList();
      this.updatePulleyReadouts();
    }

    // 科学规律选择题
    const hasChoices = !this.sandboxActive && Array.isArray(cfg.choices) && cfg.choices.length > 0;
    this.elCtrlChoice.hidden = !hasChoices;
    if (hasChoices) {
      this.renderChoiceList();
    }

    this.updateStatusPills();
    this.renderCanvas();
  }

  renderStarsHeader() {
    const earned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${earned} / ${LEVELS.length * 3}`;
  }

  renderChapterStrip() {
    const activeChap = this.sandboxActive ? -1 : this.currentLevel().chapter;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChap === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.sandboxActive ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.loadSandbox(this.sandboxSubMode);
    });
    this.elChapterStrip.appendChild(sbBtn);
  }

  renderLevelStrip() {
    this.elLevelStrip.innerHTML = '';

    if (this.sandboxActive) {
      const modes = [
        { id: 'lever', title: '⚖️ 自由杠杆台', sub: '移支点 · 挂钩码 · 算力矩' },
        { id: 'pulley', title: '🎡 自由滑轮台', sub: '5 种滑轮 · 测拉力 · 看功守恒' },
      ];
      for (const m of modes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lv-pill sandbox-sub${this.sandboxSubMode === m.id ? ' active' : ''}`;
        btn.innerHTML = `<span class="lv-num">${m.title}</span><span class="lv-stars">${m.sub}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.loadSandbox(m.id);
        });
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    const activeChap = this.currentLevel().chapter;
    const chapLevels = LEVELS.filter((lv) => lv.chapter === activeChap);

    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const starStr = stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">${lv.id}. ${lv.title}</span><span class="lv-stars">${starStr}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderTrayButtons() {
    const cfg = this.getActiveConfig();
    const tray = cfg.tray || [];
    this.elTrayButtons.innerHTML = '';

    for (const mass of tray) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.mass = String(mass);
      btn.className = `weight-btn${this.selectedTrayMass === mass ? ' active' : ''}`;
      btn.innerHTML = `<span class="weight-icon">⚖️</span><span class="weight-mass">${mass} N</span>`;
      this.elTrayButtons.appendChild(btn);
    }

    const userCount = this.lab.weights.filter((w) => !w.fixed).length;
    const maxW = cfg.maxUserWeights;
    this.elWeightCountBadge.textContent = !this.sandboxActive && maxW
      ? `已挂 ${userCount} / ${maxW} 个`
      : `已挂 ${userCount} 个`;
  }

  updatePegReadout() {
    const delta = this.selectedPeg - this.lab.fulcrumPos;
    let sideText = '正中支点（力臂 0）';
    if (delta < 0) sideText = `左 ${Math.abs(delta)} 格`;
    else if (delta > 0) sideText = `右 ${delta} 格`;
    this.elSelectedPegLabel.textContent = `聚焦刻度：${this.selectedPeg}（${sideText}）`;
  }

  renderPulleyList() {
    const cfg = this.getActiveConfig();
    const list = cfg.availablePulleys || ['fixed', 'movable', 'block2', 'block3', 'block4'];
    this.elPulleyList.innerHTML = '';

    for (const id of list) {
      const p = PULLEY_CONFIGS[id];
      if (!p) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pulley = p.id;
      btn.className = `pulley-card${this.lab.pulleyType === p.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.pulleyType === p.id));
      const dirTag = p.directionChanged ? '⬇ 向下拉' : '⬆ 向上拉';
      btn.innerHTML = `
        <div class="pulley-card-top"><span>${p.icon} ${p.shortName}</span><span>${p.ropeSegments}股绳</span></div>
        <div class="pulley-card-sub">${dirTag}</div>
      `;
      this.elPulleyList.appendChild(btn);
    }

    const activeCfg = PULLEY_CONFIGS[this.lab.pulleyType] || PULLEY_CONFIGS.fixed;
    this.elPulleySegmentsBadge.textContent = `${activeCfg.ropeSegments} 股绳承重`;
  }

  updatePulleyReadouts() {
    const ev = evaluatePulley(this.lab);
    const maxN = this.lab.maxScaleN;
    const overloaded = !this.sandboxActive && ev.pullForceN > maxN + 1e-4;

    this.elHoistSlider.value = String(this.lab.liftHeightM);
    this.elHoistVal.textContent = `${this.lab.liftHeightM.toFixed(1)} / ${this.lab.targetLiftM.toFixed(1)} m`;
    this.elHoistVal.className = `ctrl-val ${overloaded ? 'danger-val' : 'green-val'}`;

    this.elScaleStatus.className = `scale-status${overloaded ? ' overload' : ''}`;
    if (overloaded) {
      this.elScaleStatus.innerHTML = `⚠️ 弹簧测力计超量程！当前需要 <strong>${fmtNum(ev.pullForceN)} N</strong>（量程上限 ${fmtNum(maxN)} N），请换更省力的滑轮！`;
    } else if (this.sandboxActive) {
      this.elScaleStatus.innerHTML = `拉力 <strong>${fmtNum(ev.pullForceN)} N</strong> · 拉绳 <strong>${fmtNum(ev.pullDistanceM)} m</strong> · 做功 <strong>${fmtNum(ev.workJ)} J</strong>`;
    } else {
      const dirStr = ev.directionChanged ? '向下拉（地面顺手）' : '向上拉（需在上方）';
      this.elScaleStatus.innerHTML = `测力计读数：<strong>${fmtNum(ev.pullForceN)} N</strong> / ${fmtNum(maxN)} N · 方向：${dirStr}`;
    }
  }

  renderChoiceList() {
    const level = this.currentLevel();
    this.elChoiceList.innerHTML = '';
    for (const c of level.choices || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.choice = c.id;
      btn.className = `choice-btn${this.lab.selectedChoice === c.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === c.id));
      btn.innerHTML = `<span class="choice-tag">${c.label}</span><span>${c.text}</span>`;
      this.elChoiceList.appendChild(btn);
    }
  }

  updateStatusPills() {
    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      const typeInfo = LEVER_TYPE_INFO[ev.leverType];
      const realBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;

      this.elPillPrimary.textContent = realBalanced
        ? '✨ 杠杆水平平衡！'
        : (ev.netTorque < 0 ? '↙️ 左侧力矩更大' : '↘️ 右侧力矩更大');
      this.elPillPrimary.className = `status-pill${realBalanced ? ' balanced' : ''}`;

      this.elPillSecondary.textContent = `左力矩 ${fmtNum(ev.leftTorque)} · 右力矩 ${fmtNum(ev.rightTorque)}`;
      this.elPillSecondary.className = 'status-pill muted-pill';

      this.elPillTertiary.hidden = false;
      this.elPillTertiary.textContent = `${typeInfo.badge} · 省力 ${fmtNum(ev.mechanicalAdvantage, 2)}×`;
      this.elPillTertiary.className = 'status-pill accent-pill';
    } else {
      const ev = evaluatePulley(this.lab);
      const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;

      this.elPillPrimary.textContent = overloaded
        ? `⚠️ 拉力 ${fmtNum(ev.pullForceN)}N 超量程`
        : `📏 测力计拉力：${fmtNum(ev.pullForceN)} N`;
      this.elPillPrimary.className = `status-pill${overloaded ? ' overload' : (ev.liftHeightM >= this.lab.targetLiftM ? ' balanced' : '')}`;

      this.elPillSecondary.textContent = `上升 ${ev.liftHeightM.toFixed(1)}m · 拉绳 ${fmtNum(ev.pullDistanceM)}m`;
      this.elPillSecondary.className = 'status-pill muted-pill';

      this.elPillTertiary.hidden = false;
      this.elPillTertiary.textContent = `功 F×s = ${fmtNum(ev.workJ)} J`;
      this.elPillTertiary.className = 'status-pill accent-pill';
    }
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  // ==================== 实验操作动作 ====================

  setFulcrum(pos) {
    const cfg = this.getActiveConfig();
    if (!cfg.allowMoveFulcrum) return;
    const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
    const nextPos = clamp(Math.round(pos), fMin, fMax);
    if (nextPos === this.lab.fulcrumPos) return;

    this.lab.fulcrumPos = nextPos;
    this.elFulcrumSlider.value = String(nextPos);
    this.elFulcrumVal.textContent = `刻度 ${nextPos}`;
    sound.playFulcrumSlide();
    this.onLeverChanged();
  }

  hangWeightAt(pos, massN) {
    const cfg = this.getActiveConfig();
    if (this.lab.mode !== 'lever') return;
    if (!this.sandboxActive && (!cfg.tray || cfg.tray.length === 0)) {
      this.setFeedback('本关钩码位置固定，请拖动或调节金色三角形支点！', 'warn');
      return;
    }

    const peg = clamp(Math.round(pos), BEAM_MIN_POS, BEAM_MAX_POS);
    this.selectedPeg = peg;
    this.updatePegReadout();

    if (peg === this.lab.fulcrumPos) {
      sound.playWrong();
      this.setFeedback('挂在支点正上方时力臂为 0，不会产生转动效果！请挂在支点左右两侧的刻度上。', 'warn');
      return;
    }

    const userWeights = this.lab.weights.filter((w) => !w.fixed);
    if (!this.sandboxActive && cfg.maxUserWeights && userWeights.length >= cfg.maxUserWeights) {
      if (cfg.maxUserWeights === 1) {
        // 单砝码关卡自动替换旧钩码，操作更丝滑！
        this.lab.weights = this.lab.weights.filter((w) => w.fixed);
      } else {
        sound.playWrong();
        this.setFeedback(`本关最多挂 ${cfg.maxUserWeights} 个钩码！点击已挂钩码可先取下再重新摆放。`, 'warn');
        return;
      }
    }

    // 每个刻度最多叠挂 4 个钩码防止超出桌面
    const stacked = this.lab.weights.filter((w) => w.pos === peg).length;
    if (stacked >= 4) {
      sound.playWrong();
      this.setFeedback('这个刻度已经挂满 4 个钩码啦，换个刻度挂吧！', 'warn');
      return;
    }

    const role = this.sandboxActive
      ? (peg < this.lab.fulcrumPos ? 'load' : 'effort')
      : 'effort';

    this.lab.weights.push({
      id: `u-${this.nextWeightSeq++}`,
      pos: peg,
      massN,
      role,
      fixed: false,
      label: `${massN}N`,
    });

    sound.playWeightClink(massN);
    this.onLeverChanged();
  }

  removeWeightById(id) {
    const idx = this.lab.weights.findIndex((w) => w.id === id && !w.fixed);
    if (idx < 0) return;
    this.lab.weights.splice(idx, 1);
    sound.playWeightRemove();
    this.onLeverChanged();
  }

  removeLastUserWeight() {
    for (let i = this.lab.weights.length - 1; i >= 0; i--) {
      if (!this.lab.weights[i].fixed) {
        this.lab.weights.splice(i, 1);
        sound.playWeightRemove();
        this.onLeverChanged();
        return;
      }
    }
    this.setFeedback('还没有可以取下的自挂钩码哦。', '');
  }

  clearUserWeights() {
    const before = this.lab.weights.length;
    this.lab.weights = this.lab.weights.filter((w) => w.fixed);
    if (this.lab.weights.length !== before) {
      sound.playWeightRemove();
      this.onLeverChanged();
    }
  }

  onLeverChanged() {
    const ev = evaluateLever(this.lab);
    const nowBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;
    if (nowBalanced && !this.wasBalanced) {
      sound.playBalanceChime();
      this.setFeedback('✨ 叮咚！杠杆完美水平平衡啦！检查杠杆类型或点击「验证实验结果」吧！', 'ok');
    } else if (!nowBalanced) {
      sound.playWoodCreak(ev.netTorque);
    }
    this.wasBalanced = nowBalanced;
    this.renderTrayButtons();
    this.updatePegReadout();
    this.updateStatusPills();
    this.renderCanvas();
  }

  setPulleyType(typeId) {
    if (!PULLEY_CONFIGS[typeId]) return;
    if (this.lab.pulleyType === typeId) return;
    this.autoHoistTarget = null;
    this.lab.pulleyType = typeId;
    this.lab.liftHeightM = 0;
    this.lastLiftM = 0;

    const cfg = PULLEY_CONFIGS[typeId];
    sound.playPulleyRatchet(cfg.ropeSegments);
    this.renderPulleyList();
    this.updatePulleyReadouts();
    this.updateStatusPills();

    const ev = evaluatePulley(this.lab);
    if (!this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4) {
      this.overloadShake = 0.45;
      sound.playOverloadBuzz();
      this.setFeedback(
        `切换到「${cfg.name}」：需要 ${fmtNum(ev.pullForceN)}N 拉力，超过了测力计 ${fmtNum(this.lab.maxScaleN)}N 量程！`,
        'err',
      );
    } else {
      this.setFeedback(`已切换为「${cfg.name}」（${cfg.ropeSegments} 股承重绳，拉力 ${fmtNum(ev.pullForceN)}N）。拉动弹簧测力计起吊吧！`, '');
    }
    this.renderCanvas();
  }

  setSandboxLoad(loadN) {
    const clamped = clamp(Math.round(loadN / 2) * 2, 4, 36);
    this.lab.loadN = clamped;
    this.elLoadSlider.value = String(clamped);
    this.elLoadVal.textContent = `${clamped} N`;
    this.updatePulleyReadouts();
    this.updateStatusPills();
    this.renderCanvas();
  }

  setLiftHeight(nextHeightM, playSfx = false) {
    const ev = evaluatePulley(this.lab);
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;

    if (overloaded && nextHeightM > 0.15) {
      this.lab.liftHeightM = 0.12;
      this.overloadShake = 0.5;
      if (playSfx) {
        sound.playOverloadBuzz();
        sound.speak('pulley_overload');
      }
      this.setFeedback(
        `⚠️ 测力计爆表拉不动啦！当前需要 ${fmtNum(ev.pullForceN)}N，超过量程 ${fmtNum(this.lab.maxScaleN)}N，请先换更省力的滑轮！`,
        'err',
      );
      this.updatePulleyReadouts();
      this.updateStatusPills();
      this.renderCanvas();
      return;
    }

    const clamped = Math.round(clamp(nextHeightM, 0, this.lab.targetLiftM) * 20) / 20;
    const delta = clamped - this.lab.liftHeightM;
    this.lab.liftHeightM = clamped;

    if (Math.abs(delta) > 1e-4) {
      const ropeDelta = delta * ev.ropeSegments;
      this.ropeOffset += ropeDelta * 46;
      this.wheelAngle += ropeDelta * 2.4;

      const now = performance.now();
      if (playSfx && now - this.lastHoistSfx > 120) {
        sound.playRopeHoist(clamped / Math.max(0.1, this.lab.targetLiftM));
        this.lastHoistSfx = now;
      }
    }

    this.lastLiftM = clamped;
    this.updatePulleyReadouts();
    this.updateStatusPills();
    this.renderCanvas();
  }

  triggerAutoHoist(targetM) {
    const ev = evaluatePulley(this.lab);
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;
    if (overloaded) {
      this.setLiftHeight(0.5, true);
      return;
    }
    if (this.reducedMotion) {
      this.setLiftHeight(targetM, true);
      return;
    }
    this.autoHoistTarget = clamp(targetM, 0, this.lab.targetLiftM);
  }

  // ==================== 验证、提示与原理卡 ====================

  verifyMission() {
    if (this.sandboxActive) return;
    const level = this.currentLevel();
    const res = evaluateMission(this.lab, level);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      sound.speak('wrong');
      this.setFeedback(`❌ ${res.feedback}`, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(level.id, stars);
    this.renderStarsHeader();
    this.renderLevelStrip();

    sound.playWin();
    sound.speak('win');
    this.spawnConfetti();

    const starText = '⭐'.repeat(stars);
    this.setFeedback(`🎉 ${res.feedback} 获得 ${starText}！`, 'ok');

    this.elCardToggleBtn.hidden = false;
    this.showScienceCard(level.scienceCard, this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入 🧪 自由实验台');
  }

  showHint() {
    if (this.sandboxActive) return;
    this.hintsUsed += 1;
    const level = this.currentLevel();
    sound.playHint();
    sound.speak('hint', level.hint);
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  }

  showScienceCard(card, nextLabel = '收起原理卡') {
    if (!card) return;
    this.elScienceTitle.textContent = card.title;
    this.elScienceBody.textContent = card.body;
    this.elScienceFormula.textContent = card.formula;
    this.elNextBtn.textContent = nextLabel;
    this.elScienceCard.hidden = false;
  }

  toggleSandboxCard() {
    sound.playClick();
    if (!this.elScienceCard.hidden) {
      this.elScienceCard.hidden = true;
      return;
    }
    if (!this.sandboxActive) {
      const level = this.currentLevel();
      this.showScienceCard(level.scienceCard, this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入 🧪 自由实验台');
      return;
    }
    if (this.sandboxSubMode === 'lever') {
      const ev = evaluateLever(this.lab);
      const info = LEVER_TYPE_INFO[ev.leverType];
      this.showScienceCard({
        title: `当前装置：${info.name}（${info.rule}）`,
        body: `${info.summary} 常见工具：${info.examples}。试着移动支点，观察同一套重物如何在省力、等臂、费力之间转换！`,
        formula: '杠杆平衡条件：动力 × 动力臂 = 阻力 × 阻力臂',
      }, '收起原理卡');
    } else {
      const cfg = PULLEY_CONFIGS[this.lab.pulleyType];
      this.showScienceCard({
        title: `当前装置：${cfg.name}（${cfg.ropeSegments} 股承重绳）`,
        body: `${cfg.summary} 无论使用哪种理想滑轮组合，省了多少倍的力，拉绳距离就多出多少倍！`,
        formula: `${cfg.rule} · 功守恒：F × s = G × h`,
      }, '收起原理卡');
    }
  }

  spawnConfetti() {
    if (this.reducedMotion) return;
    const colors = ['#f59e0b', '#22c55e', '#0ea5e9', '#ef4444', '#a855f7'];
    this.confetti = [];
    for (let i = 0; i < 42; i++) {
      const angle = (Math.PI * 2 * i) / 42 + Math.random() * 0.25;
      const speed = 90 + Math.random() * 170;
      this.confetti.push({
        x: W * 0.5,
        y: H * 0.38,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 90,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        life: 1.6 + Math.random() * 0.6,
      });
    }
  }

  // ==================== 指针与键盘交互 ====================

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  getFulcrumX() {
    return BEAM_LEFT_X + this.lab.fulcrumPos * BEAM_STEP;
  }

  getPegWorldPos(notch) {
    const fx = this.getFulcrumX();
    const rad = (this.currentTiltDeg * Math.PI) / 180;
    const dx = (notch - this.lab.fulcrumPos) * BEAM_STEP;
    const dy = 10;
    return {
      x: fx + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: FULCRUM_Y + dx * Math.sin(rad) + dy * Math.cos(rad),
    };
  }

  findNearestPeg(x, y, maxDist = 34) {
    let best = null;
    let bestDist = maxDist;
    for (let i = BEAM_MIN_POS; i <= BEAM_MAX_POS; i++) {
      const p = this.getPegWorldPos(i);
      const d = Math.hypot(x - p.x, y - (p.y - 8));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  hitTestFulcrum(x, y) {
    const fx = this.getFulcrumX();
    return Math.abs(x - fx) <= 34 && y >= FULCRUM_Y + 4 && y <= TABLE_Y + 8;
  }

  onCanvasPointerDown(e) {
    const { x, y } = this.getCanvasCoords(e);

    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();

      // 1. 优先命中可移动支点
      if (cfg.allowMoveFulcrum && this.hitTestFulcrum(x, y)) {
        this.dragging = { type: 'fulcrum' };
        this.canvas.setPointerCapture?.(e.pointerId);
        return;
      }

      // 2. 命中可移动/可移除的用户钩码
      for (let i = this.hitWeights.length - 1; i >= 0; i--) {
        const hw = this.hitWeights[i];
        if (!hw.fixed && x >= hw.x && x <= hw.x + hw.w && y >= hw.y && y <= hw.y + hw.h) {
          this.dragging = {
            type: 'weight',
            weightId: hw.id,
            startX: x,
            startY: y,
            moved: false,
          };
          this.canvas.setPointerCapture?.(e.pointerId);
          return;
        }
      }

      // 3. 命中木杆刻度挂上当前选中的钩码
      const peg = this.findNearestPeg(x, y, 36);
      if (peg !== null) {
        this.hangWeightAt(peg, this.selectedTrayMass);
      }
      return;
    }

    // 滑轮模式：点击或拖动弹簧测力计拉动起吊
    if (this.scaleHandleRect) {
      const r = this.scaleHandleRect;
      if (x >= r.x - 18 && x <= r.x + r.w + 18 && y >= r.y - 24 && y <= r.y + r.h + 24) {
        this.autoHoistTarget = null;
        this.dragging = {
          type: 'scale',
          startY: y,
          startLiftM: this.lab.liftHeightM,
        };
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    }
  }

  onCanvasPointerMove(e) {
    const { x, y } = this.getCanvasCoords(e);

    if (this.dragging) {
      if (this.dragging.type === 'fulcrum') {
        const notch = Math.round((x - BEAM_LEFT_X) / BEAM_STEP);
        this.setFulcrum(notch);
        return;
      }
      if (this.dragging.type === 'weight') {
        if (Math.hypot(x - this.dragging.startX, y - this.dragging.startY) > 10) {
          this.dragging.moved = true;
          const peg = this.findNearestPeg(x, y, 42);
          this.hoverPeg = peg;
        }
        return;
      }
      if (this.dragging.type === 'scale') {
        const cfg = PULLEY_CONFIGS[this.lab.pulleyType];
        const dy = y - this.dragging.startY;
        // 向下拉（fixed/block*）时 dy > 0 使吊篮上升；向上拉（movable）时 dy < 0 使吊篮上升
        const dirSign = cfg.pullDir === 'down' ? 1 : -1;
        const nextLift = this.dragging.startLiftM + (dy * dirSign) / 68;
        this.setLiftHeight(nextLift, true);
        return;
      }
    }

    // 悬停高亮反馈
    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();
      this.hoverFulcrum = Boolean(cfg.allowMoveFulcrum && this.hitTestFulcrum(x, y));
      this.hoverWeightId = null;
      for (let i = this.hitWeights.length - 1; i >= 0; i--) {
        const hw = this.hitWeights[i];
        if (!hw.fixed && x >= hw.x && x <= hw.x + hw.w && y >= hw.y && y <= hw.y + hw.h) {
          this.hoverWeightId = hw.id;
          break;
        }
      }
      this.hoverPeg = !this.hoverFulcrum && !this.hoverWeightId ? this.findNearestPeg(x, y, 32) : null;
      this.canvas.style.cursor = (this.hoverFulcrum || this.hoverWeightId || this.hoverPeg !== null)
        ? 'pointer'
        : 'default';
    } else if (this.scaleHandleRect) {
      const r = this.scaleHandleRect;
      const overScale = x >= r.x - 14 && x <= r.x + r.w + 14 && y >= r.y - 18 && y <= r.y + r.h + 18;
      this.canvas.style.cursor = overScale ? 'ns-resize' : 'default';
    }
  }

  onCanvasPointerUp(e) {
    if (!this.dragging) return;
    const drag = this.dragging;
    this.dragging = null;

    if (drag.type === 'weight') {
      if (!drag.moved) {
        this.removeWeightById(drag.weightId);
      } else {
        const { x, y } = this.getCanvasCoords(e);
        const targetPeg = this.findNearestPeg(x, y, 46);
        const w = this.lab.weights.find((item) => item.id === drag.weightId && !item.fixed);
        if (w && targetPeg !== null && targetPeg !== this.lab.fulcrumPos) {
          const stacked = this.lab.weights.filter((item) => item.pos === targetPeg && item.id !== w.id).length;
          if (stacked < 4) {
            w.pos = targetPeg;
            if (this.sandboxActive) {
              w.role = targetPeg < this.lab.fulcrumPos ? 'load' : 'effort';
            }
            this.selectedPeg = targetPeg;
            sound.playWeightClink(w.massN);
            this.onLeverChanged();
          }
        }
      }
      this.hoverPeg = null;
    }
  }

  onKeyDown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.solved && !this.sandboxActive && this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else if (!this.sandboxActive) {
        this.verifyMission();
      }
      return;
    }

    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();
      const fulcrumOnly = Boolean(cfg.allowMoveFulcrum && (!cfg.tray || cfg.tray.length === 0));

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (fulcrumOnly) {
          this.setFulcrum(this.lab.fulcrumPos - 1);
        } else {
          this.selectedPeg = clamp(this.selectedPeg - 1, BEAM_MIN_POS, BEAM_MAX_POS);
          this.updatePegReadout();
          this.renderCanvas();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (fulcrumOnly) {
          this.setFulcrum(this.lab.fulcrumPos + 1);
        } else {
          this.selectedPeg = clamp(this.selectedPeg + 1, BEAM_MIN_POS, BEAM_MAX_POS);
          this.updatePegReadout();
          this.renderCanvas();
        }
      } else if (e.key === '[') {
        e.preventDefault();
        this.setFulcrum(this.lab.fulcrumPos - 1);
      } else if (e.key === ']') {
        e.preventDefault();
        this.setFulcrum(this.lab.fulcrumPos + 1);
      } else if (e.key === ' ' || e.code === 'Space') {
        if (!fulcrumOnly) {
          e.preventDefault();
          this.hangWeightAt(this.selectedPeg, this.selectedTrayMass);
        }
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        this.removeLastUserWeight();
      }
    } else {
      const cfg = this.getActiveConfig();
      const list = cfg.availablePulleys || ['fixed', 'movable', 'block2', 'block3', 'block4'];
      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        if (list[idx]) {
          e.preventDefault();
          this.setPulleyType(list[idx]);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.autoHoistTarget = null;
        this.setLiftHeight(this.lab.liftHeightM + 0.25, true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        this.autoHoistTarget = null;
        this.setLiftHeight(this.lab.liftHeightM - 0.25, true);
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        this.triggerAutoHoist(this.lab.liftHeightM < this.lab.targetLiftM ? this.lab.targetLiftM : 0);
      }
    }
  }

  // ==================== 动画主循环 ====================

  startLoop() {
    const tick = (ts) => {
      const dt = this.lastFrame ? Math.min(0.05, (ts - this.lastFrame) / 1000) : 0.016;
      this.lastFrame = ts;
      this.time += dt;

      // 杠杆平滑阻尼倾角动画
      if (this.lab.mode === 'lever') {
        const ev = evaluateLever(this.lab);
        if (this.reducedMotion) {
          this.currentTiltDeg = ev.tiltAngleDeg;
        } else {
          this.currentTiltDeg += (ev.tiltAngleDeg - this.currentTiltDeg) * Math.min(1, dt * 10);
          if (Math.abs(ev.tiltAngleDeg - this.currentTiltDeg) < 0.03) {
            this.currentTiltDeg = ev.tiltAngleDeg;
          }
        }
      } else {
        // 滑轮一键匀速起吊动画
        if (this.autoHoistTarget !== null) {
          const diff = this.autoHoistTarget - this.lab.liftHeightM;
          if (Math.abs(diff) <= 0.04) {
            this.setLiftHeight(this.autoHoistTarget, true);
            this.autoHoistTarget = null;
          } else {
            const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.45);
            this.setLiftHeight(this.lab.liftHeightM + step, true);
          }
        }
        if (this.overloadShake > 0) {
          this.overloadShake = Math.max(0, this.overloadShake - dt);
        }
      }

      // 庆祝礼花粒子更新
      if (this.confetti.length > 0) {
        for (const p of this.confetti) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 320 * dt;
          p.rot += p.vrot * dt;
          p.life -= dt;
        }
        this.confetti = this.confetti.filter((p) => p.life > 0);
      }

      this.renderCanvas();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  // ==================== Canvas 绘制总调度 ====================

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    if (this.lab.mode === 'lever') {
      this.drawLeverWorkbench(ctx);
    } else {
      this.drawPulleyTreehouse(ctx);
    }

    // 绘制通关礼花
    for (const p of this.confetti) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
  }

  // ==================== 杠杆实验台绘制 ====================

  drawLeverWorkbench(ctx) {
    const cfg = this.getActiveConfig();
    const ev = evaluateLever(this.lab);
    const fx = this.getFulcrumX();
    const rad = (this.currentTiltDeg * Math.PI) / 180;
    const isRealBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;

    // 1. 阳光木工实验室背景
    const bg = ctx.createLinearGradient(0, 0, 0, TABLE_Y);
    if (cfg.scene === 'fishingRod') {
      bg.addColorStop(0, '#e0f2fe');
      bg.addColorStop(1, '#f0f9ff');
    } else if (cfg.scene === 'rockPry') {
      bg.addColorStop(0, '#fef9c3');
      bg.addColorStop(1, '#ecfccb');
    } else {
      bg.addColorStop(0, '#fffdf5');
      bg.addColorStop(1, '#fef3c7');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 浅色工程网格线
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.06)';
    ctx.lineWidth = 1;
    for (let gx = 30; gx < W; gx += 50) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, TABLE_Y);
      ctx.stroke();
    }
    for (let gy = 36; gy < TABLE_Y; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }

    // 场景装饰（钓鱼河面 / 草地 / 天平背景柱）
    if (cfg.scene === 'fishingRod') {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(0, TABLE_Y - 14, 210, 20);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const wx = 20 + i * 44 + (this.reducedMotion ? 0 : Math.sin(this.time * 2 + i) * 5);
        ctx.beginPath();
        ctx.arc(wx, TABLE_Y - 4, 14, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    }

    // 2. 橡木实验台面
    const tableGrad = ctx.createLinearGradient(0, TABLE_Y, 0, H);
    tableGrad.addColorStop(0, '#d97706');
    tableGrad.addColorStop(0.14, '#b45309');
    tableGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = tableGrad;
    ctx.fillRect(0, TABLE_Y, W, H - TABLE_Y);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(0, TABLE_Y, W, 4);

    // 支点移动滑轨（若允许移动支点）
    if (cfg.allowMoveFulcrum) {
      const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
      const rx1 = BEAM_LEFT_X + fMin * BEAM_STEP;
      const rx2 = BEAM_LEFT_X + fMax * BEAM_STEP;
      ctx.fillStyle = '#451a03';
      roundRectPath(ctx, rx1 - 16, TABLE_Y + 12, rx2 - rx1 + 32, 12, 6);
      ctx.fill();
      for (let i = fMin; i <= fMax; i++) {
        const tx = BEAM_LEFT_X + i * BEAM_STEP;
        ctx.fillStyle = i === this.lab.fulcrumPos ? '#fde047' : '#d97706';
        ctx.beginPath();
        ctx.arc(tx, TABLE_Y + 18, i === this.lab.fulcrumPos ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 顶部信息角标（左力矩 / 杠杆类型 / 右力矩）
    this.drawLeverHUD(ctx, ev, isRealBalanced);

    // 4. 实时力矩弧线与力臂标注（在木杆上方）
    if (this.showOverlay) {
      this.drawTorqueOverlay(ctx, ev, fx, isRealBalanced);
    }

    // 5. 金色三角形支点
    this.drawFulcrum(ctx, fx, cfg.allowMoveFulcrum);

    // 6. 旋转的刻度木杆与钉扣
    this.drawLeverBeam(ctx, fx, rad, isRealBalanced);

    // 7. 垂直悬挂的所有钩码（计算命中框用于点击/拖拽）
    this.drawHangingWeights(ctx, fx, rad);

    // 8. 底部快捷提示文字
    ctx.fillStyle = 'rgba(255, 251, 235, 0.92)';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    const footerMsg = cfg.allowMoveFulcrum && (!cfg.tray || cfg.tray.length === 0)
      ? '👆 左右拖动金色三角形支点，观察阻力臂与动力臂变化！'
      : '👆 点击木杆任意刻度挂上选定钩码 · 点击已挂钩码可取下或拖动换位';
    ctx.fillText(footerMsg, W * 0.5, H - 14);
  }

  drawLeverHUD(ctx, ev, isRealBalanced) {
    // 左侧阻力矩胶囊
    ctx.fillStyle = 'rgba(255, 247, 237, 0.95)';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 16, 14, 186, 44, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c2410c';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('左侧（阻力侧）力矩', 28, 31);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`${fmtNum(ev.leftTorque)} N·格`, 28, 50);

    // 中央杠杆类型胶囊
    const info = LEVER_TYPE_INFO[ev.leverType];
    ctx.fillStyle = isRealBalanced ? '#dcfce7' : 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = isRealBalanced ? '#22c55e' : '#94a3b8';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 220, 14, 220, 44, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isRealBalanced ? '#166534' : '#0f172a';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isRealBalanced ? `✨ 水平平衡 · ${info.name}` : `${info.badge}（${info.rule}）`,
      330,
      33,
    );
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(
      `阻力臂 ${fmtNum(ev.loadArm)} 格 · 动力臂 ${fmtNum(ev.effortArm)} 格 · 省力 ${fmtNum(ev.mechanicalAdvantage, 2)}×`,
      330,
      50,
    );

    // 右侧动力矩胶囊
    ctx.fillStyle = 'rgba(240, 249, 255, 0.95)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 458, 14, 186, 44, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('右侧（动力侧）力矩', 632, 31);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`${fmtNum(ev.rightTorque)} N·格`, 632, 50);
  }

  drawTorqueOverlay(ctx, ev, fx, isRealBalanced) {
    // 绘制绕支点的左右力矩方向弧线
    const arcR = 46;
    if (ev.leftTorque > 0) {
      ctx.save();
      ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#ea580c';
      ctx.lineWidth = clamp(2 + ev.leftTorque * 0.14, 2.5, 5.5);
      ctx.beginPath();
      ctx.arc(fx, FULCRUM_Y, arcR, Math.PI * 0.78, Math.PI * 1.24);
      ctx.stroke();
      // 逆时针箭头（朝左下）
      const ax = fx + Math.cos(Math.PI * 0.78) * arcR;
      const ay = FULCRUM_Y + Math.sin(Math.PI * 0.78) * arcR;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 7, ay - 6);
      ctx.lineTo(ax + 4, ay - 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (ev.rightTorque > 0) {
      ctx.save();
      ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#0284c7';
      ctx.lineWidth = clamp(2 + ev.rightTorque * 0.14, 2.5, 5.5);
      ctx.beginPath();
      ctx.arc(fx, FULCRUM_Y, arcR, -Math.PI * 0.24, Math.PI * 0.22);
      ctx.stroke();
      // 顺时针箭头（朝右下）
      const ax = fx + Math.cos(Math.PI * 0.22) * arcR;
      const ay = FULCRUM_Y + Math.sin(Math.PI * 0.22) * arcR;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 7, ay - 6);
      ctx.lineTo(ax - 4, ay - 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 绘制左右有效力臂标尺（在木杆上方 y = 96）
    const dimY = 96;
    const leftWeights = this.lab.weights.filter((w) => w.pos < this.lab.fulcrumPos);
    const rightWeights = this.lab.weights.filter((w) => w.pos > this.lab.fulcrumPos);

    if (leftWeights.length > 0) {
      const avgLeftPos = this.lab.fulcrumPos - ev.loadArm;
      const lx = BEAM_LEFT_X + avgLeftPos * BEAM_STEP;
      this.drawArmBracket(ctx, lx, fx, dimY, '#ea580c', `阻力臂 ${fmtNum(ev.loadArm)} 格`);
    }
    if (rightWeights.length > 0) {
      const avgRightPos = this.lab.fulcrumPos + ev.effortArm;
      const rx = BEAM_LEFT_X + avgRightPos * BEAM_STEP;
      this.drawArmBracket(ctx, fx, rx, dimY, '#0284c7', `动力臂 ${fmtNum(ev.effortArm)} 格`);
    }
  }

  drawArmBracket(ctx, x1, x2, y, color, label) {
    if (Math.abs(x2 - x1) < 12) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y + 6);
    ctx.lineTo(x1, y - 4);
    ctx.lineTo(x2, y - 4);
    ctx.lineTo(x2, y + 6);
    ctx.stroke();
    ctx.setLineDash([]);

    const mid = (x1 + x2) * 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    const textW = Math.max(78, label.length * 10 + 10);
    roundRectPath(ctx, mid - textW / 2, y - 22, textW, 18, 9);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, mid, y - 9);
    ctx.restore();
  }

  drawFulcrum(ctx, fx, movable) {
    ctx.save();
    // 底座阴影
    ctx.fillStyle = 'rgba(69, 26, 3, 0.22)';
    ctx.beginPath();
    ctx.ellipse(fx, TABLE_Y + 2, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 金色三角支点主体
    const triGrad = ctx.createLinearGradient(fx - 26, FULCRUM_Y + 8, fx + 26, TABLE_Y);
    triGrad.addColorStop(0, this.hoverFulcrum ? '#fde047' : '#fbbf24');
    triGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = triGrad;
    ctx.strokeStyle = this.hoverFulcrum || this.dragging?.type === 'fulcrum' ? '#7c2d12' : '#92400e';
    ctx.lineWidth = this.hoverFulcrum ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(fx, FULCRUM_Y + 6);
    ctx.lineTo(fx - 28, TABLE_Y);
    ctx.lineTo(fx + 28, TABLE_Y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 支点底座文字与拖动提示
    ctx.fillStyle = '#fffbeb';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('支点', fx, TABLE_Y - 26);

    if (movable) {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('◀ 拖动 ▶', fx, TABLE_Y - 10);
    }
    ctx.restore();
  }

  drawLeverBeam(ctx, fx, rad, isRealBalanced) {
    ctx.save();
    ctx.translate(fx, FULCRUM_Y);
    ctx.rotate(rad);

    const leftLocal = (BEAM_MIN_POS - this.lab.fulcrumPos) * BEAM_STEP - 22;
    const rightLocal = (BEAM_MAX_POS - this.lab.fulcrumPos) * BEAM_STEP + 22;
    const barW = rightLocal - leftLocal;

    // 木杆投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    roundRectPath(ctx, leftLocal, -5, barW, 24, 10);
    ctx.fill();

    // 橡木杠杆主体
    const wood = ctx.createLinearGradient(0, -11, 0, 11);
    wood.addColorStop(0, '#fcd34d');
    wood.addColorStop(0.48, '#d97706');
    wood.addColorStop(1, '#92400e');
    ctx.fillStyle = wood;
    ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#78350f';
    ctx.lineWidth = isRealBalanced ? 3 : 2;
    roundRectPath(ctx, leftLocal, -11, barW, 22, 10);
    ctx.fill();
    ctx.stroke();

    // 刻度钉与数字标号 (0..10)
    const cfg = this.getActiveConfig();
    const showPegFocus = this.sandboxActive || (Array.isArray(cfg.tray) && cfg.tray.length > 0);
    for (let i = BEAM_MIN_POS; i <= BEAM_MAX_POS; i++) {
      const lx = (i - this.lab.fulcrumPos) * BEAM_STEP;
      const isFulcrum = i === this.lab.fulcrumPos;
      const isSelected = showPegFocus && (i === this.selectedPeg || i === this.hoverPeg);

      // 悬停/聚焦刻度光圈
      if (isSelected && !isFulcrum) {
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(lx, 0, 15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 下方挂钩小环
      if (!isFulcrum) {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lx, 13, 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 刻度圆点与序号
      ctx.fillStyle = isFulcrum ? '#22c55e' : (isSelected ? '#0284c7' : '#fffbeb');
      ctx.beginPath();
      ctx.arc(lx, 0, isFulcrum ? 8.5 : 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isFulcrum ? '#14532d' : '#78350f';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isFulcrum || isSelected ? '#ffffff' : '#78350f';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i), lx, 3.5);

      // 显示距支点格数小标（仅当开启标注且非支点）
      if (this.showOverlay && !isFulcrum) {
        const dist = Math.abs(i - this.lab.fulcrumPos);
        ctx.fillStyle = 'rgba(71, 85, 105, 0.72)';
        ctx.font = 'bold 9.5px sans-serif';
        ctx.fillText(`${dist}`, lx, -15);
      }
    }

    // 水平气泡仪（位于支点正上方）
    ctx.fillStyle = isRealBalanced ? '#dcfce7' : '#f1f5f9';
    ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#64748b';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, -24, -27, 48, 12, 6);
    ctx.fill();
    ctx.stroke();
    const bubbleOffset = clamp(-this.currentTiltDeg * 0.9, -15, 15);
    ctx.fillStyle = isRealBalanced ? '#22c55e' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(bubbleOffset, -21, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // 中心铜轴销
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  drawHangingWeights(ctx, fx, rad) {
    this.hitWeights = [];
    // 按刻度分组垂直叠挂
    const byPos = new Map();
    for (const w of this.lab.weights) {
      if (!byPos.has(w.pos)) byPos.set(w.pos, []);
      byPos.get(w.pos).push(w);
    }

    for (const [pos, group] of byPos.entries()) {
      const anchor = this.getPegWorldPos(pos);
      let curY = anchor.y + 4;

      for (const w of group) {
        const isSpecial = Boolean(w.icon);
        const boxW = isSpecial ? 52 : clamp(32 + w.massN * 1.6, 34, 48);
        const boxH = isSpecial ? 42 : clamp(28 + w.massN * 1.1, 30, 40);

        // 吊绳与金属挂钩
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(anchor.x, curY - 4);
        ctx.lineTo(anchor.x, curY + 8);
        ctx.stroke();

        const topY = curY + 8;
        const leftX = anchor.x - boxW / 2;

        if (w.icon === 'rock') {
          this.drawRockWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'chest') {
          this.drawChestWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'basket') {
          this.drawBasketWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'cap') {
          this.drawCapWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'fish') {
          this.drawFishWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else {
          this.drawStandardWeight(ctx, leftX, topY, boxW, boxH, w);
        }

        // 记录命中框
        this.hitWeights.push({
          id: w.id,
          fixed: Boolean(w.fixed),
          x: leftX,
          y: topY,
          w: boxW,
          h: boxH,
        });

        // 悬停可取下标记
        if (!w.fixed && this.hoverWeightId === w.id) {
          ctx.fillStyle = '#dc2626';
          ctx.beginPath();
          ctx.arc(leftX + boxW - 2, topY + 2, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('✕', leftX + boxW - 2, topY + 5.5);
        }

        curY = topY + boxH + 4;
      }

      // 在该组最下方显示单个力矩乘式（若开启标注）
      if (this.showOverlay && pos !== this.lab.fulcrumPos) {
        const arm = Math.abs(pos - this.lab.fulcrumPos);
        const totalMass = group.reduce((s, item) => s + item.massN, 0);
        const t = totalMass * arm;
        const badgeY = Math.min(TABLE_Y - 12, curY + 12);
        const text = `${fmtNum(totalMass)}×${arm}=${fmtNum(t)}`;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        roundRectPath(ctx, anchor.x - 32, badgeY - 11, 64, 16, 8);
        ctx.fill();
        ctx.fillStyle = pos < this.lab.fulcrumPos ? '#c2410c' : '#0369a1';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(text, anchor.x, badgeY + 1);
      }
    }
  }

  drawStandardWeight(ctx, x, y, w, h, item) {
    const isLoad = item.role ? item.role === 'load' : Boolean(item.fixed);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    if (isLoad) {
      g.addColorStop(0, '#fb923c');
      g.addColorStop(1, '#c2410c');
    } else {
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(1, '#0369a1');
    }
    ctx.fillStyle = g;
    ctx.strokeStyle = isLoad ? '#7c2d12' : '#0c4a6e';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    // 顶部金属环装饰
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 5, y + 4, w - 10, 4);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, x + w / 2, y + h / 2 + 5);
  }

  drawRockWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, y + 10);
    ctx.lineTo(cx - 10, y);
    ctx.lineTo(cx + 14, y + 3);
    ctx.lineTo(cx + 25, y + 16);
    ctx.lineTo(cx + 20, y + h);
    ctx.lineTo(cx - 18, y + h);
    ctx.lineTo(cx - 26, y + 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(cx - 10, y + 4);
    ctx.lineTo(cx + 10, y + 7);
    ctx.lineTo(cx + 4, y + 16);
    ctx.lineTo(cx - 14, y + 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 10);
  }

  drawChestWeight(ctx, cx, y, w, h, item) {
    const x = cx - w / 2;
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x, y + 14, w, 6);
    ctx.fillRect(cx - 5, y + 11, 10, 12);

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 6);
  }

  drawBasketWeight(ctx, cx, y, w, h, item) {
    // 红苹果
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx - 10, y + 9, 8, 0, Math.PI * 2);
    ctx.arc(cx + 9, y + 9, 8, 0, Math.PI * 2);
    ctx.arc(cx, y + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    // 编织果篮
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 24, y + 12);
    ctx.lineTo(cx + 24, y + 12);
    ctx.lineTo(cx + 18, y + h);
    ctx.lineTo(cx - 18, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 8);
  }

  drawCapWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#fca5a5';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h / 2 + 4);
  }

  drawFishWeight(ctx, cx, y, w, h, item) {
    // 蓝色卡通小鱼
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx - 3, y + h / 2, 20, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 鱼尾
    ctx.beginPath();
    ctx.moveTo(cx + 15, y + h / 2);
    ctx.lineTo(cx + 26, y + h / 2 - 10);
    ctx.lineTo(cx + 26, y + h / 2 + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 13, y + h / 2 - 3, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx - 14, y + h / 2 - 3, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx + 1, y + h / 2 + 4);
  }

  // ==================== 滑轮树屋升降机绘制 ====================

  drawPulleyTreehouse(ctx) {
    const ev = evaluatePulley(this.lab);
    const liftFrac = clamp(this.lab.liftHeightM / Math.max(0.1, this.lab.targetLiftM), 0, 1);
    const basketY = GROUND_BASKET_Y - liftFrac * (GROUND_BASKET_Y - TOP_BASKET_Y);
    const basketTop = basketY - 22;
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;
    const reachedTop = liftFrac >= 0.99;

    // 1. 森林晴空背景
    const sky = ctx.createLinearGradient(0, 0, 0, 344);
    sky.addColorStop(0, '#bae6fd');
    sky.addColorStop(0.6, '#e0f2fe');
    sky.addColorStop(1, '#fef9c3');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // 飘动白云
    const cloudDrift = this.reducedMotion ? 0 : (this.time * 8) % 80;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    this.drawCloud(ctx, 210 + cloudDrift * 0.4, 34, 0.85);
    this.drawCloud(ctx, 455 - cloudDrift * 0.3, 44, 0.72);

    // 远山与草地
    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.ellipse(360, 355, 290, 48, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    const grass = ctx.createLinearGradient(0, 342, 0, H);
    grass.addColorStop(0, '#4ade80');
    grass.addColorStop(1, '#15803d');
    ctx.fillStyle = grass;
    ctx.fillRect(0, 342, W, H - 342);

    // 2. 左侧大树干与温馨树屋
    this.drawTreehouse(ctx, reachedTop, liftFrac);

    // 3. 顶部木质起吊横梁（按滑轮类型精确收尾，避免遮挡向上拉的测力计）
    const beamWidth = ev.pulleyType === 'movable' ? 186 : 248;
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 88, PULLEY_BEAM_Y - 12, beamWidth, 16, 6);
    ctx.fill();
    ctx.stroke();
    // 梁下斜撑
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(106, PULLEY_BEAM_Y + 46);
    ctx.lineTo(156, PULLEY_BEAM_Y + 4);
    ctx.stroke();

    // 4. 高度标尺（位于树屋右侧边缘 x = 186）
    this.drawHeightRuler(ctx, liftFrac, basketY);

    // 5. 绘制对应类型的滑轮、绳索动画与弹簧测力计
    this.drawPulleyRigAndScale(ctx, ev, basketTop, liftFrac, overloaded);

    // 6. 动物吊篮
    this.drawAnimalBasket(ctx, 250, basketY, ev.loadN, reachedTop);

    // 7. 右侧实时力学仪表板（拉力 / 拉绳距离 / 功守恒）
    this.drawPulleyTelemetry(ctx, ev, overloaded);
  }

  drawCloud(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.arc(18, -5, 22, 0, Math.PI * 2);
    ctx.arc(38, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawTreehouse(ctx, reachedTop, liftFrac) {
    // 树干
    ctx.fillStyle = '#78350f';
    ctx.fillRect(28, 86, 74, 266);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(42, 86, 22, 266);

    // 树冠绿叶
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(46, 76, 48, 0, Math.PI * 2);
    ctx.arc(98, 60, 44, 0, Math.PI * 2);
    ctx.arc(20, 122, 34, 0, Math.PI * 2);
    ctx.fill();

    // 树屋平台（与 TOP_BASKET_Y 对齐）
    const platY = TOP_BASKET_Y + 26;
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 16, platY, 152, 16, 6);
    ctx.fill();
    ctx.stroke();

    // 树屋木屋主体
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, 28, platY - 78, 108, 78, 8);
    ctx.fill();
    ctx.stroke();

    // 红色三角屋顶
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(18, platY - 74);
    ctx.lineTo(82, platY - 122);
    ctx.lineTo(146, platY - 74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 圆窗与小旗子
    ctx.fillStyle = reachedTop ? '#fde047' : '#bae6fd';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(82, platY - 40, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 树屋牌匾
    ctx.fillStyle = reachedTop ? '#16a34a' : '#b45309';
    roundRectPath(ctx, 34, platY + 20, 118, 22, 11);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      reachedTop ? '🎉 到达树屋啦！' : `🏠 树屋目标 ${this.lab.targetLiftM.toFixed(0)}m`,
      93,
      platY + 35,
    );
  }

  drawHeightRuler(ctx, liftFrac, basketY) {
    const rx = 186;
    const y0 = GROUND_BASKET_Y + 22;
    const y1 = TOP_BASKET_Y + 22;

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, y0);
    ctx.lineTo(rx, y1);
    ctx.stroke();

    // 上升进度高亮线
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rx, y0);
    ctx.lineTo(rx, basketY + 22);
    ctx.stroke();

    const steps = Math.round(this.lab.targetLiftM);
    for (let i = 0; i <= steps; i++) {
      const ty = y0 - (i / steps) * (y0 - y1);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rx - 5, ty);
      ctx.lineTo(rx + 5, ty);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${i}m`, rx - 8, ty + 4);
    }
  }

  drawRopeSegment(ctx, x1, y1, x2, y2, dirSign = 1, badgeNum = null) {
    ctx.save();
    // 麻绳底色
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // 随起吊移动的亮色麻绳纹理虚线
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -this.ropeOffset * dirSign;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 承重绳股数圆标 ① ② ③ ④
    if (badgeNum && this.showOverlay) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(badgeNum), mx, my + 3.5);
    }
    ctx.restore();
  }

  drawPulleyWheel(ctx, cx, cy, r, spinDir = 1, isFixed = true) {
    ctx.save();
    // 支架挂片
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    if (isFixed) {
      ctx.beginPath();
      ctx.moveTo(cx, PULLEY_BEAM_Y + 4);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    }

    // 金属滑轮外槽
    ctx.fillStyle = isFixed ? '#cbd5e1' : '#fcd34d';
    ctx.strokeStyle = isFixed ? '#334155' : '#92400e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 旋转轮辐
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.wheelAngle * spinDir);
    ctx.strokeStyle = isFixed ? '#475569' : '#b45309';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3));
      ctx.lineTo(-Math.cos(a) * (r - 3), -Math.sin(a) * (r - 3));
      ctx.stroke();
    }
    ctx.restore();

    // 中心轴销
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawPulleyRigAndScale(ctx, ev, basketTop, liftFrac, overloaded) {
    const type = ev.pulleyType;
    const shakeX = this.overloadShake > 0 && !this.reducedMotion
      ? Math.sin(this.time * 55) * 4 * this.overloadShake
      : 0;

    let freeStartX = 294;
    let freeStartY = 88;
    let scaleX = 418 + shakeX;
    let scaleY = 172 + liftFrac * 96; // 向下拉动时测力计位置随拉绳下移

    if (type === 'fixed') {
      const wx = 272;
      const wy = 88;
      const r = 22;
      this.drawRopeSegment(ctx, 250, basketTop, 250, wy, 1, 1);
      freeStartX = wx + r;
      freeStartY = wy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null);
      this.drawPulleyWheel(ctx, wx, wy, r, 1, true);
    } else if (type === 'movable') {
      const my = basketTop - 26;
      const r = 20;
      scaleX = 342 + shakeX;
      scaleY = 152 - liftFrac * 102; // 向上拉动时测力计随绳上移，位于横梁右侧开阔天空
      // 左端固定在横梁上
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(230, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 230, PULLEY_BEAM_Y + 4, 230, my, -1, 1);
      this.drawRopeSegment(ctx, 270, my, scaleX, scaleY + 82, 1, 2);
      // 动滑轮连杆到吊篮
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      this.drawPulleyWheel(ctx, 250, my, r, -1, false);
    } else if (type === 'block2') {
      const fy = 86;
      const my = basketTop - 26;
      const r = 18;
      // 绳头固定在横梁左侧
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(232, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 232, PULLEY_BEAM_Y + 4, 232, my, -1, 1);
      this.drawRopeSegment(ctx, 268, my, 268, fy, 1, 2);
      freeStartX = 286 + r;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      this.drawPulleyWheel(ctx, 286, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 250, my, r, -1, false);
    } else if (type === 'block3') {
      const fy = 86;
      const my = basketTop - 28;
      const r = 15;
      // 动滑轮顶部横担（用于绳头锚定与连接吊篮）
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(220, my - 16);
      ctx.lineTo(260, my - 16);
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      // 3 股承重绳：① 动轮横担→定1左；② 定1右→动轮左；③ 动轮右→定2左；自由端→定2右向下
      this.drawRopeSegment(ctx, 224, my - 16, 224, fy, 1, 1);
      this.drawRopeSegment(ctx, 250, fy, 245, my, -1, 2);
      this.drawRopeSegment(ctx, 275, my, 275, fy, 1, 3);
      freeStartX = 305;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null);
      this.drawPulleyWheel(ctx, 239, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 290, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 260, my, r, -1, false);
    } else {
      // block4: 2 定 + 2 动，4 股承重绳
      const fy = 86;
      const my = basketTop - 26;
      const r = 14;
      // 底部双动滑轮连接横杆
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(228, my);
      ctx.lineTo(272, my);
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      // 绳头固定在横梁左侧 x=214
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(214, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 214, PULLEY_BEAM_Y + 4, 214, my, -1, 1);
      this.drawRopeSegment(ctx, 242, my, 234, fy, 1, 2);
      this.drawRopeSegment(ctx, 262, fy, 258, my, -1, 3);
      this.drawRopeSegment(ctx, 286, my, 282, fy, 1, 4);
      freeStartX = 310;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null);
      this.drawPulleyWheel(ctx, 248, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 296, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 228, my, r, -1, false);
      this.drawPulleyWheel(ctx, 272, my, r, -1, false);
    }

    // 绘制可拖拽的弹簧测力计
    this.drawSpringScale(ctx, scaleX, scaleY, ev, overloaded);
  }

  drawSpringScale(ctx, cx, topY, ev, overloaded) {
    const bodyW = 54;
    const bodyH = 82;
    const x = cx - bodyW / 2;
    const y = topY;
    const maxN = Math.max(1, this.lab.maxScaleN);
    const ratio = clamp(ev.pullForceN / maxN, 0, 1.15);

    ctx.save();
    // 顶部挂环与底部挂钩
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, y - 5, 5, 0, Math.PI * 2);
    ctx.stroke();

    // 测力计外壳
    ctx.fillStyle = overloaded ? '#fef2f2' : '#ffffff';
    ctx.strokeStyle = overloaded ? '#dc2626' : '#0284c7';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, x, y, bodyW, bodyH, 10);
    ctx.fill();
    ctx.stroke();

    // 刻度线（右侧）
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    for (let i = 0; i <= 5; i++) {
      const ty = y + 10 + i * 8.5;
      ctx.beginPath();
      ctx.moveTo(x + bodyW - 12, ty);
      ctx.lineTo(x + bodyW - 5, ty);
      ctx.stroke();
    }

    // 弹簧线圈（根据拉力伸缩）
    const springLen = 12 + Math.min(1, ratio) * 32;
    ctx.strokeStyle = overloaded ? '#dc2626' : '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const coils = 6;
    for (let i = 0; i <= coils; i++) {
      const py = y + 8 + (i / coils) * springLen;
      const px = cx - 4 + (i === 0 || i === coils ? 0 : (i % 2 === 0 ? -6 : 6));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 红色指针
    const ptrY = y + 10 + Math.min(1, ratio) * 42;
    ctx.fillStyle = overloaded ? '#dc2626' : '#ef4444';
    ctx.fillRect(x + 6, ptrY - 2, bodyW - 18, 4);

    // 底部内嵌数字读数窗
    ctx.fillStyle = overloaded ? '#dc2626' : '#0369a1';
    roundRectPath(ctx, x + 4, y + bodyH - 22, bodyW - 8, 18, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(ev.pullForceN)} N`, cx, y + bodyH - 9);

    // 方向提示与可拖动提示（避开绳索连接端）
    ctx.fillStyle = overloaded ? '#b91c1c' : '#1e293b';
    ctx.font = 'bold 11px sans-serif';
    const dirLabel = overloaded
      ? '⚠️ 超量程！'
      : (ev.pullDir === 'down' ? '⬇ 向下拉动' : '⬆ 向上拉动');
    const labelY = ev.pullDir === 'down' ? y + bodyH + 15 : y - 14;
    ctx.fillText(dirLabel, cx, labelY);

    // 记录测力计交互区域
    this.scaleHandleRect = { x: x - 6, y: y - 14, w: bodyW + 12, h: bodyH + 30 };
    ctx.restore();
  }

  drawAnimalBasket(ctx, cx, cy, loadN, reachedTop) {
    ctx.save();
    // 吊篮提绳
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx - 26, cy + 4);
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx + 26, cy + 4);
    ctx.stroke();

    // 动物角色
    const bounce = reachedTop && !this.reducedMotion ? Math.sin(this.time * 7) * 3 : 0;
    const ay = cy - 4 + bounce;

    if (this.lab.animal === 'squirrel') {
      // 小松鼠与松果
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(cx - 12, ay + 2, 10, 0, Math.PI * 2);
      ctx.arc(cx + 12, ay + 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.arc(cx, ay - 6, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(cx - 5, ay - 8, 2.3, 0, Math.PI * 2);
      ctx.arc(cx + 5, ay - 8, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.lab.animal === 'elephant') {
      // 蓝灰小象宝宝
      const earFlap = !this.reducedMotion ? Math.sin(this.time * 5) * 2.5 : 0;
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.ellipse(cx - 20, ay - 6 + earFlap, 11, 14, -0.2, 0, Math.PI * 2);
      ctx.ellipse(cx + 20, ay - 6 + earFlap, 11, 14, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#93c5fd';
      ctx.beginPath();
      ctx.arc(cx, ay - 6, 18, 0, Math.PI * 2);
      ctx.fill();
      // 小象长鼻子
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, ay - 1);
      ctx.quadraticCurveTo(cx + 4, ay + 12, cx + 13, ay + 6);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(cx - 6, ay - 9, 2.5, 0, Math.PI * 2);
      ctx.arc(cx + 6, ay - 9, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 熊猫 / 胖熊猫（附绿竹子）
      const scale = this.lab.animal === 'bigPanda' ? 1.16 : 1;
      ctx.save();
      ctx.translate(cx, ay - 5);
      ctx.scale(scale, scale);
      // 竹子
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(15, 10);
      ctx.lineTo(22, -16);
      ctx.stroke();
      // 黑耳朵
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-12, -13, 6.5, 0, Math.PI * 2);
      ctx.arc(12, -13, 6.5, 0, Math.PI * 2);
      ctx.fill();
      // 白脸
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 黑眼圈与亮眼
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(-6, -2, 4.2, 5.2, -0.25, 0, Math.PI * 2);
      ctx.ellipse(6, -2, 4.2, 5.2, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-6, -3, 1.4, 0, Math.PI * 2);
      ctx.arc(6, -3, 1.4, 0, Math.PI * 2);
      ctx.fill();
      // 鼻嘴
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(0, 3, 2.8, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 编织木篮
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy + 4);
    ctx.lineTo(cx + 34, cy + 4);
    ctx.lineTo(cx + 26, cy + 32);
    ctx.lineTo(cx - 26, cy + 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`重 ${fmtNum(loadN)} N`, cx, cy + 23);
    ctx.restore();
  }

  drawPulleyTelemetry(ctx, ev, overloaded) {
    const x = 492;
    const y = 18;
    const w = 156;
    const h = 308;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = overloaded ? '#fca5a5' : '#93c5fd';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`📊 ${ev.name}仪表`, x + w / 2, y + 24);

    const rows = [
      { label: '物重 G', value: `${fmtNum(ev.loadN)} N`, color: '#b45309' },
      { label: '承重绳股数 n', value: `${ev.ropeSegments} 股`, color: '#0369a1' },
      {
        label: '弹簧拉力 F',
        value: `${fmtNum(ev.pullForceN)} N`,
        color: overloaded ? '#dc2626' : '#15803d',
      },
      { label: '上升高度 h', value: `${ev.liftHeightM.toFixed(1)} m`, color: '#15803d' },
      { label: '拉绳距离 s', value: `${fmtNum(ev.pullDistanceM)} m`, color: '#7c3aed' },
    ];

    let ry = y + 46;
    for (const row of rows) {
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, x + 10, ry, w - 20, 34, 8);
      ctx.fill();

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(row.label, x + 18, ry + 14);

      ctx.fillStyle = row.color;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(row.value, x + w - 18, ry + 27);
      ry += 40;
    }

    // 底部机械功守恒对比条
    ctx.fillStyle = '#eff6ff';
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x + 10, ry + 4, w - 20, 48, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e3a8a';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('能量（功）守恒验证', x + w / 2, ry + 20);
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(`F×s = ${fmtNum(ev.pullWorkJ)}J · G×h = ${fmtNum(ev.workJ)}J`, x + w / 2, ry + 40);

    ctx.restore();
  }
}

new LeverPulleyLabGame();
