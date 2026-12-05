// 溶解、分离与净水实验室 (dissolve-filter-lab) - 60fps 实时化学实验画布与交互控制
import {
  GRAMS_PER_SPOON,
  DEFAULT_WATER_ML,
  MAX_SPOONS,
  SUBSTANCES,
  SEPARATION_TOOLS,
  PURIFIER_MATERIALS,
  computeDissolveRate,
  createMixtureState,
  applySeparationStep,
  evaluatePurifierLayers,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:dissolve-filter-lab';
const W = 640;
const H = 380;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function tempDescription(tempC) {
  if (tempC <= 20) return '冷水';
  if (tempC <= 35) return '常温';
  if (tempC <= 55) return '温水';
  return '热水';
}

class DissolveFilterLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showLabels = true;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 60fps 动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      dissolveProgress: 0, // 0..1 当前杯中溶质溶解动画进度
      ribbonSeed: 0,
      stirAngle: 0,
      crushPulse: 0,
      pourSplash: 0,
      sepAction: null, // 'magnet' | 'addWater' | 'filter' | 'evaporate'
      sepTimer: 0,
      purifyProgress: 0, // 0..1 污水逐层下渗进度
      purifyRunning: false,
      cupFill: 0,
    };
    this.particles = [];

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src = {}) {
    const mix = createMixtureState(src.mixture || {});
    return {
      mode: src.mode || 'dissolve',
      substanceId: src.substanceId || 'salt',
      tempC: Number.isFinite(Number(src.tempC)) ? Number(src.tempC) : 20,
      stirring: Boolean(src.stirring),
      crushed: Boolean(src.crushed),
      spoons: Number.isFinite(Number(src.spoons)) ? Number(src.spoons) : 0,
      waterMl: Number.isFinite(Number(src.waterMl)) ? Number(src.waterMl) : DEFAULT_WATER_ML,
      testedSubstances: Array.isArray(src.testedSubstances) ? [...src.testedSubstances] : [],
      maxSpoonsBySubstance: src.maxSpoonsBySubstance && typeof src.maxSpoonsBySubstance === 'object'
        ? { ...src.maxSpoonsBySubstance }
        : {},
      mixture: mix,
      purifierLayers: Array.isArray(src.purifierLayers) ? [...src.purifierLayers] : [],
      purifierWaterType: src.purifierWaterType || 'coloredMud',
      testedPurify: Boolean(src.testedPurify),
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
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

    this.elLabelToggle = document.getElementById('label-toggle-btn');
    this.elBadgePrimary = document.getElementById('badge-primary');
    this.elBadgeSecondary = document.getElementById('badge-secondary');
    this.elBadgeTertiary = document.getElementById('badge-tertiary');

    // 控件组
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');

    this.elCtrlSubstances = document.getElementById('ctrl-substances');
    this.elSubstanceGrid = document.getElementById('substance-grid');
    this.elClearBeakerBtn = document.getElementById('clear-beaker-btn');

    this.elCtrlSpoons = document.getElementById('ctrl-spoons');
    this.elSpoonValue = document.getElementById('spoon-value');
    this.elSpoonAddBtn = document.getElementById('spoon-add-btn');
    this.elSpoonResetBtn = document.getElementById('spoon-reset-btn');
    this.elSatFill = document.getElementById('sat-fill');
    this.elSatLeftLabel = document.getElementById('sat-left-label');
    this.elSatRightLabel = document.getElementById('sat-right-label');

    this.elCtrlTemp = document.getElementById('ctrl-temp');
    this.elTempValue = document.getElementById('temp-value');
    this.elTempSlider = document.getElementById('temp-slider');
    this.elTempDec = document.getElementById('temp-dec');
    this.elTempInc = document.getElementById('temp-inc');

    this.elCtrlAccelerate = document.getElementById('ctrl-accelerate');
    this.elSpeedValue = document.getElementById('speed-value');
    this.elStirToggleBtn = document.getElementById('stir-toggle-btn');
    this.elStirStateTag = document.getElementById('stir-state-tag');
    this.elCrushToggleBtn = document.getElementById('crush-toggle-btn');
    this.elCrushStateTag = document.getElementById('crush-state-tag');

    this.elCtrlSepMix = document.getElementById('ctrl-separate-mix');
    this.elMixPresetAllBtn = document.getElementById('mix-preset-all-btn');
    this.elCtrlSepTools = document.getElementById('ctrl-separate-tools');
    this.elSepToolGrid = document.getElementById('sep-tool-grid');
    this.elSepResetBtn = document.getElementById('sep-reset-btn');
    this.elSepStepsBar = document.getElementById('sep-steps-bar');

    this.elCtrlPurifier = document.getElementById('ctrl-purifier');
    this.elPurifierPalette = document.getElementById('purifier-palette');
    this.elPurifierClearBtn = document.getElementById('purifier-clear-btn');
    this.elPurifierWaterRow = document.getElementById('purifier-water-row');
    this.elWaterMuddyBtn = document.getElementById('water-muddy-btn');
    this.elWaterColoredBtn = document.getElementById('water-colored-btn');
    this.elPurifierCountVal = document.getElementById('purifier-count-val');
    this.elPurifierStack = document.getElementById('purifier-stack');
    this.elPurifyPourBtn = document.getElementById('purify-pour-btn');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleK1 = document.getElementById('tele-k1');
    this.elTeleV1 = document.getElementById('tele-v1');
    this.elTeleK2 = document.getElementById('tele-k2');
    this.elTeleV2 = document.getElementById('tele-v2');
    this.elTeleK3 = document.getElementById('tele-k3');
    this.elTeleV3 = document.getElementById('tele-v3');
    this.elTeleK4 = document.getElementById('tele-k4');
    this.elTeleV4 = document.getElementById('tele-v4');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHelperRow = document.querySelector('.helper-row');
    this.elHintBtn = document.getElementById('hint-btn');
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
      const cfg = this.currentConfig();
      sound.speak(this.isSandbox ? 'sandbox' : null, cfg.question);
    });

    this.elLabelToggle.addEventListener('click', () => {
      sound.playClick();
      this.showLabels = !this.showLabels;
      this.elLabelToggle.classList.toggle('active', this.showLabels);
      this.elLabelToggle.setAttribute('aria-pressed', String(this.showLabels));
      this.elLabelToggle.textContent = this.showLabels ? '🔍 科学标注：开' : '🔍 科学标注：关';
    });

    // 自由实验台三联切换
    this.elCtrlSandboxBench.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bench]');
      if (!btn) return;
      sound.playClick();
      this.switchSandboxBench(btn.dataset.bench);
    });

    // 试剂托盘点击
    this.elSubstanceGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sub]');
      if (!btn) return;
      this.selectSubstance(btn.dataset.sub);
    });

    this.elClearBeakerBtn.addEventListener('click', () => {
      sound.playPourSplash();
      this.lab.spoons = 0;
      this.anim.dissolveProgress = 0;
      this.particles = [];
      this.syncUI();
      this.setFeedback('已换上一杯全新的纯净清水，快挑一种物质投进去观察吧！', '');
    });

    // 加勺与清杯
    this.elSpoonAddBtn.addEventListener('click', () => this.addSpoon());
    this.elSpoonResetBtn.addEventListener('click', () => {
      sound.playPourSplash();
      this.lab.spoons = 0;
      this.anim.dissolveProgress = 0;
      this.particles = [];
      this.syncUI();
      this.setFeedback('换上了一杯新清水！可以重新一勺勺投放对比啦。', '');
    });

    // 水温调节
    this.elTempSlider.addEventListener('input', () => {
      this.setTemp(Number(this.elTempSlider.value), true);
    });
    this.elTempDec.addEventListener('click', () => this.setTemp(this.lab.tempC - 10, false));
    this.elTempInc.addEventListener('click', () => this.setTemp(this.lab.tempC + 10, false));

    // 搅拌与碾碎开关
    this.elStirToggleBtn.addEventListener('click', () => this.toggleStirring());
    this.elCrushToggleBtn.addEventListener('click', () => this.toggleCrushed());

    // 沙盒混合物原料配置
    this.elCtrlSepMix.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mix-part]');
      if (!btn) return;
      sound.playClick();
      const part = btn.dataset.mixPart;
      const m = this.lab.mixture;
      const nextFlags = {
        iron: m.iron || m.recovered.iron,
        sand: m.sand || m.recovered.sand,
        salt: m.salt || m.recovered.salt,
      };
      nextFlags[part] = !nextFlags[part];
      if (!nextFlags.iron && !nextFlags.sand && !nextFlags.salt) {
        nextFlags[part] = true;
      }
      this.lab.mixture = createMixtureState({ ...nextFlags, water: false });
      this.anim.sepAction = null;
      this.anim.sepTimer = 0;
      this.syncUI();
      this.setFeedback('已重新配好干燥混合物，试试按科学顺序分离它们吧！', '');
    });

    this.elMixPresetAllBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.mixture = createMixtureState({ iron: true, sand: true, salt: true, water: false });
      this.anim.sepAction = null;
      this.anim.sepTimer = 0;
      this.syncUI();
      this.setFeedback('已放入铁屑 + 细沙 + 食盐三合一混合物！', '');
    });

    // 混合物分离工具点击
    this.elSepToolGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tool]');
      if (!btn) return;
      this.runSeparationTool(btn.dataset.tool);
    });

    this.elSepResetBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      const initMix = this.isSandbox
        ? { iron: true, sand: true, salt: true, water: false }
        : cfg.initialState.mixture;
      this.lab.mixture = createMixtureState(initMix);
      this.anim.sepAction = null;
      this.anim.sepTimer = 0;
      this.particles = [];
      this.syncUI();
      this.setFeedback('混合物已还原到初始状态，再试一次正确的分离顺序吧！', '');
    });

    // 净水瓶滤材添加与顺序调整
    this.elPurifierPalette.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mat]');
      if (!btn) return;
      this.togglePurifierMaterial(btn.dataset.mat);
    });

    this.elPurifierStack.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-stack-act]');
      if (!btn) return;
      const act = btn.dataset.stackAct;
      const idx = Number(btn.dataset.idx);
      this.editPurifierStack(act, idx);
    });

    this.elPurifierClearBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.purifierLayers = [];
      this.lab.testedPurify = false;
      this.anim.purifyProgress = 0;
      this.anim.purifyRunning = false;
      this.anim.cupFill = 0;
      this.syncUI();
      this.setFeedback('净水瓶已清空，点击上方滤材由上到下重新组装吧！', '');
    });

    this.elWaterMuddyBtn.addEventListener('click', () => this.setPurifierWaterType('muddy'));
    this.elWaterColoredBtn.addEventListener('click', () => this.setPurifierWaterType('coloredMud'));
    this.elPurifyPourBtn.addEventListener('click', () => this.runPurifyTest());

    // 科学结论选择题
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.syncUI();
    });

    // 提交、提示、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.checkMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => this.resetCurrent());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.enterSandbox();
      }
    });

    // 键盘快捷操作
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'ArrowLeft' && !this.elCtrlTemp.hidden) {
        e.preventDefault();
        this.setTemp(this.lab.tempC - 5, false);
      } else if (e.key === 'ArrowRight' && !this.elCtrlTemp.hidden) {
        e.preventDefault();
        this.setTemp(this.lab.tempC + 5, false);
      } else if ((e.key === 's' || e.key === 'S') && !this.elCtrlAccelerate.hidden) {
        e.preventDefault();
        this.toggleStirring();
      } else if ((e.key === 'c' || e.key === 'C') && !this.elCtrlAccelerate.hidden) {
        e.preventDefault();
        this.toggleCrushed();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        this.elLabelToggle.click();
      } else if (e.key === 'Enter' && !this.isSandbox) {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault();
        this.checkMission();
      }
    });
  }

  // ================= 关卡与沙盒切换 =================

  renderNavigation() {
    const earned = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.elTotalStars.textContent = `⭐ ${earned} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
        sound.speak(`chapter_${ch.id}`);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox();
    });
    this.elChapterStrip.appendChild(sbBtn);

    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'sandbox-preset-btn';
        pBtn.textContent = preset.label;
        pBtn.addEventListener('click', () => {
          sound.playClick();
          this.applySandboxPreset(preset);
        });
        this.elLevelStrip.appendChild(pBtn);
      }
      return;
    }

    const chLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      pill.innerHTML = `
        <span class="lv-num">第${lv.id}关 · ${lv.title}</span>
        <span class="lv-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>
      `;
      pill.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  loadLevel(idx, playVoice = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const lv = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.lab = this.cloneState(lv.initialState);
    this.resetAnimForMode();
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.elQuestion.textContent = lv.question;
    this.elLevelTag.textContent = `第 ${lv.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.remove('sandbox');

    this.renderNavigation();
    this.syncUI();
    this.setFeedback('观察实验台初始状态，动手操作仪器并记录科学现象，完成后点击“验证实验结果”！', '');
    if (playVoice) {
      sound.speak(`chapter_${lv.chapter}`);
    }
  }

  enterSandbox() {
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.resetAnimForMode();

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.elQuestion.textContent = SANDBOX_MODE.question;
    this.elLevelTag.textContent = '🧪 自由实验台';
    this.elLevelTag.classList.add('sandbox');

    this.renderNavigation();
    this.syncUI();
    this.setFeedback('欢迎来到自由实验台！切换上方三个实验台或点击预设按钮，尽情探索溶解、分离与净水奥秘吧！', 'ok');
    sound.speak('sandbox');
  }

  switchSandboxBench(bench) {
    this.lab.mode = bench;
    this.resetAnimForMode();
    this.syncUI();
    const tips = {
      dissolve: '已切换到【溶解烧杯台】：试试投放高锰酸钾、方糖、小苏打或食用油，并调节水温、搅拌与碾碎！',
      separate: '已切换到【混合物分离台】：勾选想混合的原料，按科学顺序用磁铁、清水、漏斗和酒精灯分离！',
      purifier: '已切换到【多层净水瓶】：自由增删调整滤材顺序，点“倒入污水测试”观察清澈度与除味变化！',
    };
    this.setFeedback(tips[bench] || '', '');
  }

  applySandboxPreset(preset) {
    const st = preset.state || {};
    if (st.mode) this.lab.mode = st.mode;
    if (st.substanceId) this.lab.substanceId = st.substanceId;
    if (st.tempC !== undefined) this.lab.tempC = st.tempC;
    if (st.stirring !== undefined) this.lab.stirring = st.stirring;
    if (st.crushed !== undefined) this.lab.crushed = st.crushed;
    if (st.spoons !== undefined) this.lab.spoons = st.spoons;
    if (st.mixture) this.lab.mixture = createMixtureState(st.mixture);
    if (Array.isArray(st.purifierLayers)) this.lab.purifierLayers = [...st.purifierLayers];
    if (st.purifierWaterType) this.lab.purifierWaterType = st.purifierWaterType;
    if (st.testedPurify !== undefined) this.lab.testedPurify = st.testedPurify;

    this.resetAnimForMode();
    if (this.lab.mode === 'dissolve') {
      sound.playPourSplash();
      this.spawnDissolveBurst(this.lab.substanceId);
    } else if (this.lab.mode === 'purifier' && this.lab.testedPurify) {
      sound.playFilterDrip();
      this.anim.purifyRunning = true;
      this.anim.purifyProgress = 0.05;
      this.anim.cupFill = 0;
    }
    this.syncUI();
    this.setFeedback(preset.tip || '已加载沙盒实验预设！', 'ok');
  }

  resetAnimForMode() {
    this.particles = [];
    this.anim.dissolveProgress = this.lab.spoons > 0 ? 0.15 : 0;
    this.anim.ribbonSeed = Math.random() * 10;
    this.anim.pourSplash = 0;
    this.anim.sepAction = null;
    this.anim.sepTimer = 0;
    this.anim.purifyProgress = this.lab.testedPurify ? 1 : 0;
    this.anim.purifyRunning = false;
    this.anim.cupFill = this.lab.testedPurify ? 1 : 0;
    if (this.lab.mode === 'dissolve' && this.lab.spoons > 0) {
      this.spawnDissolveBurst(this.lab.substanceId);
    }
  }

  resetCurrent() {
    sound.playClick();
    if (this.isSandbox) {
      this.enterSandbox();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  // ================= 实验室交互操作 =================

  selectSubstance(subId) {
    if (!SUBSTANCES[subId]) return;
    sound.playPourSplash();
    const switching = this.lab.substanceId !== subId;
    this.lab.substanceId = subId;
    if (switching || this.lab.spoons === 0) {
      this.lab.spoons = 1;
    }
    if (!this.lab.testedSubstances.includes(subId)) {
      this.lab.testedSubstances.push(subId);
    }
    this.lab.maxSpoonsBySubstance[subId] = Math.max(
      Number(this.lab.maxSpoonsBySubstance[subId]) || 0,
      this.lab.spoons,
    );
    this.anim.dissolveProgress = 0;
    this.anim.pourSplash = 1;
    this.anim.ribbonSeed = Math.random() * 20;
    this.particles = [];
    this.spawnDissolveBurst(subId);
    this.syncUI();

    const sub = SUBSTANCES[subId];
    const snap = computeLabSnapshot(this.lab).dissolve;
    if (sub.soluble) {
      this.setFeedback(`已投入 ${sub.emoji} ${sub.name}：${snap.appearanceLabel}！仔细观察水中扩散过程。`, 'ok');
    } else {
      this.setFeedback(`已投入 ${sub.emoji} ${sub.name}：${snap.appearanceLabel}！它没有真正溶解哦。`, 'warn');
    }
  }

  addSpoon() {
    if (this.lab.spoons >= MAX_SPOONS) {
      sound.playWrong();
      this.setFeedback('烧杯里已经加满 12 勺啦，可以点“倒空换清水”重新测试哦！', 'warn');
      return;
    }
    sound.playPourSplash();
    this.lab.spoons += 1;
    const id = this.lab.substanceId;
    if (!this.lab.testedSubstances.includes(id)) {
      this.lab.testedSubstances.push(id);
    }
    this.lab.maxSpoonsBySubstance[id] = Math.max(
      Number(this.lab.maxSpoonsBySubstance[id]) || 0,
      this.lab.spoons,
    );
    this.anim.pourSplash = 1;
    this.anim.dissolveProgress = Math.min(this.anim.dissolveProgress, 0.35);
    this.spawnDissolveBurst(id);
    this.syncUI();

    const sub = SUBSTANCES[id];
    const d = computeLabSnapshot(this.lab).dissolve;
    if (d.hasBottomCrystals) {
      sound.speak('saturated');
      this.setFeedback(
        `已加入 ${this.lab.spoons} 勺 ${sub.name}（${d.addedGrams} g）：溶液已达到饱和！多余的 ${d.remainingUndissolvedG} g 晶体沉在杯底不再溶解啦！`,
        'warn',
      );
    } else if (d.saturated) {
      this.setFeedback(
        `已加入 ${this.lab.spoons} 勺 ${sub.name}（${d.addedGrams} g）：刚好达到饱和临界点！再加一勺看看杯底会出现什么！`,
        'ok',
      );
    } else {
      this.setFeedback(
        `已加入第 ${this.lab.spoons} 勺 ${sub.name}（共 ${d.addedGrams} g），全部均匀溶解在清水中！`,
        'ok',
      );
    }
  }

  setTemp(val, silent = false) {
    const next = clamp(Math.round(val / 5) * 5, 10, 90);
    if (next === this.lab.tempC) return;
    this.lab.tempC = next;
    if (!silent) sound.playClick();
    if (this.lab.spoons > 0) {
      this.anim.dissolveProgress = 0.08;
    }
    this.syncUI();
    const d = computeLabSnapshot(this.lab).dissolve;
    if (d.soluble) {
      this.setFeedback(
        `水温已调至 ${next}°C（${tempDescription(next)}），溶解速率变为 ${d.ratePerSec} g/s，预计 ${d.dissolveSeconds} 秒溶完！`,
        '',
      );
    }
  }

  toggleStirring() {
    this.lab.stirring = !this.lab.stirring;
    if (this.lab.stirring) {
      sound.playSpoonStir();
    } else {
      sound.playClick();
    }
    if (this.lab.spoons > 0) this.anim.dissolveProgress = 0.08;
    this.syncUI();
    const d = computeLabSnapshot(this.lab).dissolve;
    this.setFeedback(
      this.lab.stirring
        ? `玻璃棒开始旋转搅拌！水流漩涡加快扩散，溶解速率提升到 ${d.ratePerSec} g/s！`
        : '已停止玻璃棒搅拌，水面逐渐恢复平静。',
      this.lab.stirring ? 'ok' : '',
    );
  }

  toggleCrushed() {
    this.lab.crushed = !this.lab.crushed;
    if (this.lab.crushed) {
      sound.playMortarCrush();
      this.anim.crushPulse = 1;
    } else {
      sound.playClick();
    }
    if (this.lab.spoons > 0) {
      this.anim.dissolveProgress = 0.08;
      this.spawnDissolveBurst(this.lab.substanceId);
    }
    this.syncUI();
    const d = computeLabSnapshot(this.lab).dissolve;
    this.setFeedback(
      this.lab.crushed
        ? `已在研钵中碾成细粉！固体与水的接触面积大增，溶解速率提升至 ${d.ratePerSec} g/s！`
        : '已换回完整大块固体。',
      this.lab.crushed ? 'ok' : '',
    );
  }

  runSeparationTool(toolId) {
    const res = applySeparationStep(this.lab.mixture, toolId);
    if (!res.ok) {
      sound.playWrong();
      this.setFeedback(`⚠️ ${res.message}`, 'err');
      return;
    }

    this.lab.mixture = res.state;
    this.anim.sepAction = toolId;
    this.anim.sepTimer = 2.4;

    if (toolId === 'magnet') sound.playMagnetClick();
    else if (toolId === 'addWater') sound.playPourSplash();
    else if (toolId === 'filter') sound.playFilterDrip();
    else if (toolId === 'evaporate') sound.playEvaporateSizzle();

    this.spawnSeparationParticles(toolId);
    this.syncUI();
    this.setFeedback(`✅ ${res.message}`, 'ok');
  }

  togglePurifierMaterial(matId) {
    if (!PURIFIER_MATERIALS[matId]) return;
    sound.playClick();
    const idx = this.lab.purifierLayers.indexOf(matId);
    if (idx >= 0) {
      this.lab.purifierLayers.splice(idx, 1);
    } else {
      this.lab.purifierLayers.push(matId);
    }
    this.lab.testedPurify = false;
    this.anim.purifyRunning = false;
    this.anim.purifyProgress = 0;
    this.anim.cupFill = 0;
    this.syncUI();
    const mat = PURIFIER_MATERIALS[matId];
    this.setFeedback(
      idx >= 0
        ? `已从净水瓶取出 ${mat.emoji} ${mat.name}。`
        : `已装入 ${mat.emoji} ${mat.name}（${mat.role}），装好后记得点击“倒入污水测试”！`,
      '',
    );
  }

  editPurifierStack(act, idx) {
    const arr = this.lab.purifierLayers;
    if (idx < 0 || idx >= arr.length) return;
    sound.playClick();
    if (act === 'up' && idx > 0) {
      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
    } else if (act === 'down' && idx < arr.length - 1) {
      [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
    } else if (act === 'del') {
      arr.splice(idx, 1);
    }
    this.lab.testedPurify = false;
    this.anim.purifyRunning = false;
    this.anim.purifyProgress = 0;
    this.anim.cupFill = 0;
    this.syncUI();
  }

  setPurifierWaterType(type) {
    sound.playClick();
    this.lab.purifierWaterType = type;
    this.lab.testedPurify = false;
    this.anim.purifyRunning = false;
    this.anim.purifyProgress = 0;
    this.anim.cupFill = 0;
    this.syncUI();
  }

  runPurifyTest() {
    sound.playPourSplash();
    setTimeout(() => sound.playFilterDrip(), 240);
    this.lab.testedPurify = true;
    this.anim.purifyRunning = true;
    this.anim.purifyProgress = this.reducedMotion ? 1 : 0.02;
    this.anim.cupFill = this.reducedMotion ? 1 : 0;
    this.syncUI();

    const p = evaluatePurifierLayers(this.lab.purifierLayers);
    const tone = p.clarityPct >= 95 && p.odorRemoved
      ? 'ok'
      : (p.clogged || p.charcoalLeak || p.clarityPct < 55 ? 'err' : 'warn');
    if (p.clarityPct >= 95 && p.odorRemoved) {
      sound.speak('purify_clear');
    }
    this.setFeedback(`💧 过滤测试完成（清澈度 ${p.clarityPct}%）：${p.diagnosis}`, tone);
  }

  // ================= 验证关卡与提示 =================

  checkMission() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, lv);
    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(lv.id, stars);
      this.renderNavigation();
      sound.playWin();
      sound.speak('win');
      this.setFeedback(`🎉 ${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

      this.elScienceTitle.textContent = lv.scienceCard.title;
      this.elScienceBody.textContent = lv.scienceCard.body;
      this.elScienceFormula.textContent = lv.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入自由实验台 🧪';
      this.elScienceCard.hidden = false;
      this.elScienceCard.scrollIntoView({ behavior: this.reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      sound.speak('wrong');
      this.setFeedback(`🔎 ${res.feedback}`, 'err');
    }
  }

  showHint() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    sound.speak('hint', lv.hint);
    this.setFeedback(`💡 科学提示：${lv.hint}`, 'warn');
  }

  setFeedback(msg, tone = '') {
    this.elFeedback.textContent = msg;
    this.elFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  // ================= UI 状态同步 =================

  syncUI() {
    const cfg = this.currentConfig();
    const mode = this.lab.mode;
    const controls = new Set(cfg.controls || []);
    const snap = computeLabSnapshot(this.lab);

    // 1. 沙盒实验台选择器
    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    if (this.isSandbox) {
      const benchNames = { dissolve: '溶解烧杯台', separate: '混合物分离台', purifier: '多层净水瓶' };
      this.elSandboxBenchVal.textContent = benchNames[mode] || '溶解烧杯台';
      this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bench === mode);
      });
    }

    // 2. 控制组显隐
    const showDissolve = mode === 'dissolve';
    const showSeparate = mode === 'separate';
    const showPurifier = mode === 'purifier';

    this.elCtrlSubstances.hidden = !(showDissolve && (this.isSandbox || controls.has('substanceTray')));
    this.elCtrlSpoons.hidden = !(showDissolve && (this.isSandbox || controls.has('spoonAdder')));
    this.elCtrlTemp.hidden = !(showDissolve && (this.isSandbox || controls.has('tempSlider')));
    this.elCtrlAccelerate.hidden = !(showDissolve && (this.isSandbox || controls.has('stirToggle') || controls.has('crushToggle')));

    this.elCtrlSepMix.hidden = !(showSeparate && this.isSandbox);
    this.elCtrlSepTools.hidden = !(showSeparate && (this.isSandbox || controls.has('separateTools')));

    this.elCtrlPurifier.hidden = !(showPurifier && (this.isSandbox || controls.has('purifierBuilder')));
    this.elPurifierWaterRow.hidden = !(showPurifier && this.isSandbox);

    const hasChoices = !this.isSandbox && controls.has('choice') && Array.isArray(cfg.choices);
    this.elCtrlChoice.hidden = !hasChoices;
    this.elSandboxTele.hidden = !this.isSandbox;

    // 3. 更新各控件内容
    if (!this.elCtrlSubstances.hidden) {
      const subs = this.isSandbox ? SANDBOX_MODE.availableSubstances : (cfg.availableSubstances || []);
      this.elSubstanceGrid.innerHTML = '';
      for (const id of subs) {
        const s = SUBSTANCES[id];
        if (!s) continue;
        const active = this.lab.substanceId === id && this.lab.spoons > 0;
        const tested = this.lab.testedSubstances.includes(id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `substance-btn${active ? ' active' : ''}`;
        btn.dataset.sub = id;
        btn.innerHTML = `
          <span class="sub-emoji">${s.emoji}</span>
          <span>${s.name}</span>
          ${tested ? '<span class="sub-tested">✓</span>' : ''}
        `;
        this.elSubstanceGrid.appendChild(btn);
      }
    }

    if (!this.elCtrlSpoons.hidden) {
      const d = snap.dissolve;
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      this.elSpoonValue.textContent = `已加 ${this.lab.spoons} 勺 · ${d.addedGrams} g`;
      this.elSpoonAddBtn.textContent = `🥄 加一勺${sub.name} (+${GRAMS_PER_SPOON} g)`;
      const pct = d.soluble ? d.saturationPct : (this.lab.spoons > 0 ? 100 : 0);
      this.elSatFill.style.width = `${pct}%`;
      this.elSatLeftLabel.textContent = d.soluble
        ? (d.hasBottomCrystals ? `杯底晶体 ${d.remainingUndissolvedG} g` : `已溶解 ${d.dissolvedG} g`)
        : '该物质不溶于水';
      this.elSatRightLabel.textContent = d.soluble
        ? `溶解度上限 ${d.maxSolubleG} g`
        : '无法溶解';
    }

    if (!this.elCtrlTemp.hidden) {
      this.elTempSlider.value = String(this.lab.tempC);
      this.elTempValue.textContent = `${this.lab.tempC}°C（${tempDescription(this.lab.tempC)}）`;
    }

    if (!this.elCtrlAccelerate.hidden) {
      const d = snap.dissolve;
      this.elSpeedValue.textContent = d.soluble && d.addedGrams > 0
        ? `预计 ${d.dissolveSeconds} 秒 · ${d.ratePerSec} g/s`
        : (d.soluble ? `速率 ${d.ratePerSec} g/s` : '不溶解');

      this.elStirToggleBtn.hidden = !this.isSandbox && !controls.has('stirToggle');
      this.elCrushToggleBtn.hidden = !this.isSandbox && !controls.has('crushToggle');
      const togglePair = this.elCtrlAccelerate.querySelector('.toggle-pair');
      if (togglePair) {
        togglePair.classList.toggle('single', this.elStirToggleBtn.hidden !== this.elCrushToggleBtn.hidden);
      }

      this.elStirToggleBtn.classList.toggle('active', this.lab.stirring);
      this.elStirToggleBtn.setAttribute('aria-pressed', String(this.lab.stirring));
      this.elStirStateTag.textContent = this.lab.stirring ? '搅拌中' : '未搅拌';

      this.elCrushToggleBtn.classList.toggle('active', this.lab.crushed);
      this.elCrushToggleBtn.setAttribute('aria-pressed', String(this.lab.crushed));
      this.elCrushStateTag.textContent = this.lab.crushed ? '已碾成细粉' : '整块固体';
    }

    if (!this.elCtrlSepMix.hidden) {
      const m = this.lab.mixture;
      const hasIron = m.iron || m.recovered.iron;
      const hasSand = m.sand || m.recovered.sand;
      const hasSalt = m.salt || m.recovered.salt;
      this.elCtrlSepMix.querySelector('[data-mix-part="iron"]').classList.toggle('active', hasIron);
      this.elCtrlSepMix.querySelector('[data-mix-part="sand"]').classList.toggle('active', hasSand);
      this.elCtrlSepMix.querySelector('[data-mix-part="salt"]').classList.toggle('active', hasSalt);
    }

    if (!this.elCtrlSepTools.hidden) {
      const tools = this.isSandbox ? SANDBOX_MODE.availableTools : (cfg.availableTools || []);
      const doneSteps = this.lab.mixture.steps || [];
      this.elSepToolGrid.innerHTML = '';
      for (const tid of tools) {
        const t = SEPARATION_TOOLS[tid];
        if (!t) continue;
        const done = doneSteps.includes(tid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sep-tool-btn${done ? ' done' : ''}`;
        btn.dataset.tool = tid;
        btn.innerHTML = `
          <span class="sep-tool-head">${t.emoji} ${t.name}${done ? ' ✓' : ''}</span>
          <span class="sep-tool-desc">${t.desc}</span>
        `;
        this.elSepToolGrid.appendChild(btn);
      }
      if (doneSteps.length === 0) {
        this.elSepStepsBar.textContent = '已执行步骤：尚未开始（按科学顺序点击上方仪器）';
      } else {
        const names = doneSteps.map((id) => `${SEPARATION_TOOLS[id].emoji}${SEPARATION_TOOLS[id].shortName}`);
        this.elSepStepsBar.textContent = `已执行步骤：${names.join(' ➔ ')}`;
      }
    }

    if (!this.elCtrlPurifier.hidden) {
      const mats = this.isSandbox ? SANDBOX_MODE.availableMaterials : (cfg.availableMaterials || []);
      this.elPurifierPalette.innerHTML = '';
      for (const mid of mats) {
        const m = PURIFIER_MATERIALS[mid];
        if (!m) continue;
        const inUse = this.lab.purifierLayers.includes(mid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `mat-chip-btn${inUse ? ' in-use' : ''}`;
        btn.dataset.mat = mid;
        btn.textContent = `${m.emoji} ${m.name}${inUse ? ' ✓' : ' +'}`;
        this.elPurifierPalette.appendChild(btn);
      }

      this.elWaterMuddyBtn.classList.toggle('active', this.lab.purifierWaterType === 'muddy');
      this.elWaterColoredBtn.classList.toggle('active', this.lab.purifierWaterType !== 'muddy');

      this.elPurifierCountVal.textContent = `已装 ${this.lab.purifierLayers.length} 层`;
      this.elPurifierStack.innerHTML = '';
      if (this.lab.purifierLayers.length === 0) {
        this.elPurifierStack.innerHTML = '<div class="stack-empty">净水瓶空空如也，点击上方滤材逐层装入吧！</div>';
      } else {
        this.lab.purifierLayers.forEach((mid, i) => {
          const m = PURIFIER_MATERIALS[mid];
          const row = document.createElement('div');
          row.className = 'stack-row';
          row.innerHTML = `
            <div class="stack-info">
              <span class="stack-idx">第${i + 1}层${i === 0 ? '·顶' : (i === this.lab.purifierLayers.length - 1 ? '·底' : '')}</span>
              <span class="stack-name">${m.emoji} ${m.name}</span>
            </div>
            <div class="stack-actions">
              <button type="button" class="stack-act-btn" data-stack-act="up" data-idx="${i}" ${i === 0 ? 'disabled' : ''} aria-label="上移一层">↑</button>
              <button type="button" class="stack-act-btn" data-stack-act="down" data-idx="${i}" ${i === this.lab.purifierLayers.length - 1 ? 'disabled' : ''} aria-label="下移一层">↓</button>
              <button type="button" class="stack-act-btn del" data-stack-act="del" data-idx="${i}" aria-label="移除该层">✕</button>
            </div>
          `;
          this.elPurifierStack.appendChild(row);
        });
      }
    }

    if (hasChoices) {
      this.elChoiceList.innerHTML = '';
      for (const c of cfg.choices) {
        const active = this.lab.selectedChoice === c.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `choice-btn${active ? ' active' : ''}`;
        btn.dataset.choice = c.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(active));
        btn.innerHTML = `
          <span class="choice-tag">${c.label}</span>
          <span>${c.text}</span>
        `;
        this.elChoiceList.appendChild(btn);
      }
    }

    // 4. 更新舞台下方实时状态徽章与沙盒数据面板
    this.syncStageBadges(snap);
  }

  syncStageBadges(snap) {
    const mode = this.lab.mode;
    if (mode === 'dissolve') {
      const d = snap.dissolve;
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      this.elBadgePrimary.textContent = d.addedGrams > 0 ? `${sub.emoji} ${d.appearanceLabel}` : '💧 纯净清水';
      this.elBadgePrimary.className = `status-pill ${d.addedGrams === 0 ? 'state-info' : (d.soluble ? (d.hasBottomCrystals ? 'state-warn' : 'state-ok') : 'state-warn')}`;
      this.elBadgeSecondary.textContent = `🌡️ ${d.tempC}°C · ${d.stirring ? '搅拌中' : '静置'}`;
      this.elBadgeTertiary.textContent = d.soluble && d.addedGrams > 0
        ? `⚡ ${d.dissolveSeconds} 秒溶完`
        : (d.addedGrams > 0 ? '🚫 不会溶解' : '💧 100 mL 水');

      if (this.isSandbox) {
        this.elTeleK1.textContent = '溶解速率';
        this.elTeleV1.textContent = d.soluble ? `${d.ratePerSec} g/s` : '0 g/s（不溶）';
        this.elTeleK2.textContent = '预计溶完';
        this.elTeleV2.textContent = d.soluble && d.addedGrams > 0 ? `${d.dissolveSeconds} 秒` : (d.soluble ? '0 秒' : '无法溶解');
        this.elTeleK3.textContent = '溶解度上限';
        this.elTeleV3.textContent = d.soluble ? `${d.maxSolubleG} g / 100mL` : '0 g';
        this.elTeleK4.textContent = '杯底未溶固体';
        this.elTeleV4.textContent = `${d.remainingUndissolvedG} g`;
      }
    } else if (mode === 'separate') {
      const m = snap.mixture;
      const parts = [];
      if (m.iron) parts.push('铁屑');
      if (m.sand) parts.push('细沙');
      if (m.salt) parts.push(m.water ? '盐水' : '食盐');
      const recCount = [m.recovered.iron, m.recovered.sand, m.recovered.salt].filter(Boolean).length;

      this.elBadgePrimary.textContent = parts.length > 0 ? `🧪 烧杯含：${parts.join(' + ')}` : '✨ 混合物已全部分离！';
      this.elBadgePrimary.className = `status-pill ${parts.length === 0 ? 'state-ok' : 'state-violet'}`;
      this.elBadgeSecondary.textContent = `🏺 标本瓶已收集 ${recCount} 种`;
      this.elBadgeTertiary.textContent = `📋 已完成 ${m.steps.length} 步`;

      if (this.isSandbox) {
        this.elTeleK1.textContent = '铁屑状态';
        this.elTeleV1.textContent = m.recovered.iron ? '✅ 已磁吸收集' : (m.iron ? '混在容器中' : '未放入');
        this.elTeleK2.textContent = '细沙状态';
        this.elTeleV2.textContent = m.recovered.sand ? '✅ 已滤纸分离' : (m.sand ? '混在容器中' : '未放入');
        this.elTeleK3.textContent = '食盐状态';
        this.elTeleV3.textContent = m.recovered.salt ? '✅ 已蒸发结晶' : (m.salt ? (m.water ? '溶解于盐水' : '固态混合') : '未放入');
        this.elTeleK4.textContent = '执行步骤数';
        this.elTeleV4.textContent = `${m.steps.length} 步`;
      }
    } else {
      const p = snap.purifier;
      this.elBadgePrimary.textContent = this.lab.testedPurify
        ? `💧 清澈度 ${p.clarityPct}%`
        : `🧱 已装 ${p.layers.length} 层滤材`;
      this.elBadgePrimary.className = `status-pill ${!this.lab.testedPurify ? 'state-info' : (p.clarityPct >= 95 ? 'state-ok' : (p.clogged ? 'state-warn' : 'state-teal'))}`;
      this.elBadgeSecondary.textContent = this.lab.testedPurify
        ? `🪨 泥沙拦截 ${p.mudRemovedPct}%`
        : '点击“倒入污水测试”';
      this.elBadgeTertiary.textContent = this.lab.purifierWaterType === 'muddy'
        ? (p.coarseToFine ? '✅ 粗→细合理' : '⚠️ 检查层次')
        : (p.odorRemoved ? '✨ 色素异味已除' : '🌫️ 仍有色素异味');

      if (this.isSandbox) {
        this.elTeleK1.textContent = '出水水质清澈度';
        this.elTeleV1.textContent = `${p.clarityPct}%`;
        this.elTeleK2.textContent = '泥沙截留率';
        this.elTeleV2.textContent = `${p.mudRemovedPct}%`;
        this.elTeleK3.textContent = '除色除异味';
        this.elTeleV3.textContent = p.odorRemoved ? '✅ 活性炭生效' : '❌ 未去除';
        this.elTeleK4.textContent = '层次健康度';
        this.elTeleV4.textContent = p.clogged ? '⚠️ 倒序堵塞' : (p.charcoalLeak ? '⚠️ 漏炭粉' : (p.coarseToFine ? '✅ 从粗到细' : '⏳ 待完善'));
      }
    }
  }

  // ================= 粒子系统 =================

  spawnDissolveBurst(subId) {
    const sub = SUBSTANCES[subId] || SUBSTANCES.salt;
    const count = subId === 'kmno4' ? 22 : 28;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: subId,
        x: 320 + (Math.random() - 0.5) * 86,
        y: 120 + Math.random() * 24,
        vx: (Math.random() - 0.5) * 28,
        vy: 30 + Math.random() * 55,
        r: subId === 'oil' ? (4 + Math.random() * 4) : (this.lab.crushed ? 1.8 : 2.8 + Math.random() * 1.8),
        color: sub.color,
        life: 0,
        maxLife: 1.8 + Math.random() * 1.6,
      });
    }
  }

  spawnSeparationParticles(toolId) {
    this.particles = [];
    for (let i = 0; i < 24; i++) {
      this.particles.push({
        kind: toolId,
        x: 245 + (Math.random() - 0.5) * 90,
        y: 250 + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 30,
        vy: toolId === 'magnet' ? -(70 + Math.random() * 60) : (toolId === 'evaporate' ? -(35 + Math.random() * 30) : (40 + Math.random() * 45)),
        r: 2.5 + Math.random() * 2,
        life: 0,
        maxLife: 1.6 + Math.random() * 0.9,
      });
    }
  }

  // ================= 60fps 动画循环与 Canvas 渲染 =================

  startLoop() {
    const tick = (ts) => {
      if (!this.lastFrame) this.lastFrame = ts;
      const dt = Math.min(0.05, (ts - this.lastFrame) / 1000);
      this.lastFrame = ts;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    const speedMult = this.reducedMotion ? 0.25 : 1;
    this.time += dt * speedMult;

    // 溶解场景动画推进
    if (this.lab.mode === 'dissolve') {
      const d = computeLabSnapshot(this.lab).dissolve;
      if (this.lab.spoons > 0) {
        if (d.soluble) {
          const animDuration = clamp(d.dissolveSeconds * 0.28, 0.45, 4.5);
          this.anim.dissolveProgress = Math.min(1, this.anim.dissolveProgress + dt / animDuration);
        } else {
          this.anim.dissolveProgress = Math.min(1, this.anim.dissolveProgress + dt * 0.65);
        }
      } else {
        this.anim.dissolveProgress = 0;
      }
      if (this.lab.stirring && !this.reducedMotion) {
        this.anim.stirAngle += dt * 7.2;
      }
      this.anim.pourSplash = Math.max(0, this.anim.pourSplash - dt * 1.8);
      this.anim.crushPulse = Math.max(0, this.anim.crushPulse - dt * 2.2);
    }

    // 分离场景仪器动画
    if (this.anim.sepTimer > 0) {
      this.anim.sepTimer = Math.max(0, this.anim.sepTimer - dt);
      if (this.anim.sepTimer === 0) {
        this.anim.sepAction = null;
      }
    }

    // 净水场景渗流动画
    if (this.lab.mode === 'purifier' && this.anim.purifyRunning) {
      const p = evaluatePurifierLayers(this.lab.purifierLayers);
      const flowSpeed = p.clogged ? 0.24 : 0.48;
      this.anim.purifyProgress = Math.min(1, this.anim.purifyProgress + dt * flowSpeed);
      if (this.anim.purifyProgress > 0.35) {
        this.anim.cupFill = Math.min(1, (this.anim.purifyProgress - 0.35) / 0.65);
      }
      if (this.anim.purifyProgress >= 1) {
        this.anim.purifyRunning = false;
      }
    }

    // 更新通用粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'oil') {
        pt.y += pt.vy * dt;
        if (pt.y > 168) pt.vy = -Math.abs(pt.vy) * 0.7;
        pt.y = Math.max(148, Math.min(190, pt.y));
        pt.x += Math.sin(this.time * 5 + i) * 14 * dt;
      } else if (pt.kind === 'sand' || pt.kind === 'salt' || pt.kind === 'sugar' || pt.kind === 'bakingSoda' || pt.kind === 'kmno4') {
        pt.x += (pt.vx + (this.lab.stirring ? Math.cos(this.time * 8 + i) * 55 : 0)) * dt;
        pt.y += pt.vy * dt;
        pt.x = clamp(pt.x, 245, 395);
        pt.y = Math.min(308, pt.y);
      } else {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    this.drawLabBackdrop(ctx);

    if (this.lab.mode === 'dissolve') {
      this.renderDissolveScene(ctx);
    } else if (this.lab.mode === 'separate') {
      this.renderSeparateScene(ctx);
    } else {
      this.renderPurifierScene(ctx);
    }
  }

  drawLabBackdrop(ctx) {
    // 实验室墙面渐变
    const wall = ctx.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, '#ecfeff');
    wall.addColorStop(0.75, '#f8fafc');
    wall.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, W, H);

    // 淡雅实验室瓷砖网格
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 316);
      ctx.stroke();
    }
    for (let y = 40; y < 316; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 实验桌台面
    const bench = ctx.createLinearGradient(0, 316, 0, H);
    bench.addColorStop(0, '#cbd5e1');
    bench.addColorStop(0.14, '#e2e8f0');
    bench.addColorStop(1, '#94a3b8');
    ctx.fillStyle = bench;
    ctx.fillRect(0, 316, W, H - 316);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.fillRect(0, 316, W, 3);
  }

  // ================= 场景 1：溶解烧杯实验台 =================

  renderDissolveScene(ctx) {
    const snap = computeLabSnapshot(this.lab);
    const d = snap.dissolve;
    const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
    const prog = this.anim.dissolveProgress;

    // 1. 左侧实时速率与溶解度仪表卡
    this.drawDissolveHud(ctx, d, sub);

    // 2. 中央玻璃烧杯几何
    const bx = 225;
    const by = 92;
    const bw = 190;
    const bh = 224;
    const waterTopY = 148;
    const waterBottomY = by + bh - 8;
    const waterH = waterBottomY - waterTopY;

    // 桌底投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(bx + bw / 2, by + bh + 3, bw * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 烧杯内部剪切区
    ctx.save();
    roundRectPath(ctx, bx + 5, by + 5, bw - 10, bh - 10, 14);
    ctx.clip();

    // 水体底色（根据物质类型与溶解进度渐变）
    let topCol = 'rgba(125, 211, 252, 0.42)';
    let botCol = 'rgba(14, 165, 233, 0.56)';

    if (d.addedGrams > 0) {
      if (sub.id === 'kmno4') {
        const tint = 0.18 + prog * 0.62;
        topCol = `rgba(192, 132, 252, ${tint * 0.85})`;
        botCol = `rgba(107, 33, 168, ${tint})`;
      } else if (sub.id === 'flour') {
        const cloud = 0.25 + prog * 0.6;
        topCol = `rgba(241, 245, 249, ${cloud})`;
        botCol = `rgba(226, 232, 240, ${cloud + 0.1})`;
      } else if (sub.id === 'sugar') {
        topCol = 'rgba(186, 230, 253, 0.46)';
        botCol = 'rgba(56, 189, 248, 0.52)';
      }
    }

    const liqGrad = ctx.createLinearGradient(0, waterTopY, 0, waterBottomY);
    liqGrad.addColorStop(0, topCol);
    liqGrad.addColorStop(1, botCol);
    ctx.fillStyle = liqGrad;

    // 液面波纹（搅拌时形成中心凹陷漩涡）
    ctx.beginPath();
    ctx.moveTo(bx, waterBottomY + 12);
    ctx.lineTo(bx, waterTopY);
    const segs = 24;
    for (let i = 0; i <= segs; i++) {
      const ratio = i / segs;
      const px = bx + ratio * bw;
      const vortexDip = this.lab.stirring ? Math.sin(ratio * Math.PI) * 10 : 0;
      const wave = Math.sin(this.time * (this.lab.stirring ? 9 : 3) + ratio * Math.PI * 3)
        * (this.lab.stirring ? 3.5 : (1.5 + this.anim.pourSplash * 4));
      ctx.lineTo(px, waterTopY + vortexDip + wave);
    }
    ctx.lineTo(bx + bw, waterBottomY + 12);
    ctx.closePath();
    ctx.fill();

    // 高锰酸钾专属：流动的紫红扩散丝带！
    if (d.addedGrams > 0 && sub.id === 'kmno4') {
      const ribbonCount = 5;
      for (let r = 0; r < ribbonCount; r++) {
        const rx = bx + 42 + r * 26 + Math.sin(this.time * 1.4 + r + this.anim.ribbonSeed) * 14;
        ctx.save();
        ctx.strokeStyle = `rgba(147, 51, 234, ${0.72 - prog * 0.25})`;
        ctx.lineWidth = 7 + Math.sin(this.time * 2 + r) * 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const startY = waterTopY + 12 + r * 6;
        const endY = lerp(startY + 25, waterBottomY - 6, Math.min(1, prog * 1.3));
        ctx.moveTo(rx, startY);
        for (let y = startY; y <= endY; y += 12) {
          const swirl = this.lab.stirring ? Math.sin(y * 0.08 + this.time * 10 + r) * 26 : Math.sin(y * 0.05 + this.time * 2.5 + r * 1.7) * 14;
          ctx.lineTo(rx + swirl, y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 食用油专属：漂浮在液面的金黄色油层
    if (d.addedGrams > 0 && sub.id === 'oil') {
      const oilH = Math.min(34, 14 + this.lab.spoons * 4);
      const oilGrad = ctx.createLinearGradient(0, waterTopY - 4, 0, waterTopY + oilH);
      oilGrad.addColorStop(0, 'rgba(253, 224, 71, 0.92)');
      oilGrad.addColorStop(1, 'rgba(217, 119, 6, 0.88)');
      ctx.fillStyle = oilGrad;
      ctx.fillRect(bx, waterTopY - 2, bw, oilH);

      // 油滴光泽
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (let i = 0; i < 6; i++) {
        const ox = bx + 26 + i * 28 + Math.sin(this.time * 2 + i) * 3;
        ctx.beginPath();
        ctx.ellipse(ox, waterTopY + oilH * 0.45, 9, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 面粉专属：悬浊液漂浮白雾微粒
    if (d.addedGrams > 0 && sub.id === 'flour') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      for (let i = 0; i < 42; i++) {
        const fx = bx + 16 + ((i * 37 + this.time * (this.lab.stirring ? 60 : 12)) % (bw - 32));
        const fy = waterTopY + 14 + ((i * 29 + Math.sin(this.time * 1.8 + i) * 14 + 200) % (waterH - 22));
        ctx.beginPath();
        ctx.arc(fx, fy, 2.2 + (i % 3) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 细沙专属：沉在杯底的金色泥沙层
    if (d.addedGrams > 0 && sub.id === 'sand') {
      const sandH = Math.min(44, 14 + this.lab.spoons * 5);
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(bx, waterBottomY + 10);
      ctx.lineTo(bx, waterBottomY - sandH * 0.6);
      ctx.quadraticCurveTo(bx + bw / 2, waterBottomY - sandH * 1.35, bx + bw, waterBottomY - sandH * 0.55);
      ctx.lineTo(bx + bw, waterBottomY + 10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fef3c7';
      for (let i = 0; i < 28; i++) {
        const sx = bx + 18 + (i * 19) % (bw - 36);
        const sy = waterBottomY - 4 - (i * 7) % Math.max(6, Math.floor(sandH * 0.75));
        ctx.fillRect(sx, sy, 2.5, 2.5);
      }
    }

    // 方糖/盐/小苏打：溶解过程中的未溶块体 或 饱和析出晶体堆！
    if (d.addedGrams > 0 && d.soluble) {
      if (prog < 0.96 && !d.hasBottomCrystals) {
        const shrink = 1 - prog;
        if (sub.id === 'sugar' && !this.lab.crushed) {
          // 整块方糖逐渐缩小
          const sz = Math.max(6, 28 * shrink);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.5;
          roundRectPath(ctx, bx + bw / 2 - sz / 2, waterBottomY - sz - 3, sz, sz, 4);
          ctx.fill();
          ctx.stroke();
        } else {
          // 细粉/晶体在水中逐渐化开
          ctx.fillStyle = sub.id === 'kmno4' ? 'rgba(88, 28, 135, 0.85)' : 'rgba(255, 255, 255, 0.88)';
          const n = Math.ceil(18 * shrink);
          for (let i = 0; i < n; i++) {
            const cx = bx + 52 + ((i * 23 + this.time * (this.lab.stirring ? 80 : 8)) % (bw - 104));
            const cy = waterBottomY - 6 - (i * 9) % 26;
            ctx.fillRect(cx, cy, 3.5, 3.5);
          }
        }
      }

      // 饱和析出杯底晶体堆（即使溶完依然闪闪留在杯底！）
      if (d.hasBottomCrystals) {
        const moundH = Math.min(36, 10 + d.remainingUndissolvedG * 1.15);
        ctx.fillStyle = sub.id === 'kmno4' ? '#581c87' : '#ffffff';
        ctx.beginPath();
        ctx.moveTo(bx + 20, waterBottomY + 4);
        ctx.quadraticCurveTo(bx + bw / 2, waterBottomY - moundH * 1.6, bx + bw - 20, waterBottomY + 4);
        ctx.closePath();
        ctx.fill();

        // 晶体闪烁星光
        ctx.fillStyle = sub.id === 'kmno4' ? '#e9d5ff' : '#bae6fd';
        for (let i = 0; i < 16; i++) {
          const cx = bx + 38 + (i * 15) % (bw - 76);
          const cy = waterBottomY - 4 - (i * 5) % Math.max(5, Math.floor(moundH * 0.85));
          const sparkle = 2 + Math.sin(this.time * 6 + i) * 1.2;
          ctx.fillRect(cx, cy, sparkle, sparkle);
        }
      }
    }

    // 旋转玻璃棒与漩涡流线
    if (this.lab.stirring) {
      const rodOffsetX = Math.sin(this.anim.stirAngle) * 34;
      const rodTopX = bx + bw / 2 + rodOffsetX * 0.6 + 18;
      const rodBotX = bx + bw / 2 + rodOffsetX;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rodTopX, by - 22);
      ctx.lineTo(rodBotX, waterBottomY - 12);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(14, 116, 144, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 水中旋转漩涡圈
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      for (let w = 0; w < 3; w++) {
        const wy = waterTopY + 34 + w * 40;
        const wr = 54 - w * 10;
        ctx.beginPath();
        ctx.ellipse(bx + bw / 2, wy, wr, 7, 0, this.anim.stirAngle + w, this.anim.stirAngle + w + Math.PI * 1.2);
        ctx.stroke();
      }
    }

    // 自由落体微粒
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color || '#ffffff';
      ctx.globalAlpha = Math.max(0.15, 1 - pt.life / pt.maxLife);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 热水蒸汽丝缕
    if (this.lab.tempC >= 55) {
      const intensity = (this.lab.tempC - 50) / 40;
      ctx.save();
      ctx.strokeStyle = `rgba(148, 163, 184, ${0.22 + intensity * 0.35})`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let s = 0; s < 4; s++) {
        const sx = bx + 44 + s * 34;
        const phase = (this.time * 1.6 + s * 0.9) % 1;
        const sy = by + 16 - phase * 48;
        ctx.beginPath();
        ctx.moveTo(sx, sy + 28);
        ctx.quadraticCurveTo(sx + Math.sin(this.time * 4 + s) * 10, sy + 14, sx - Math.sin(this.time * 4 + s) * 8, sy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 玻璃烧杯外框、高光与 mL 刻度线
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    roundRectPath(ctx, bx, by, bw, bh, 16);
    ctx.stroke();

    // 烧杯口宽边
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    roundRectPath(ctx, bx - 6, by - 4, bw + 12, 10, 5);
    ctx.fill();
    ctx.stroke();

    // 玻璃竖向高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    roundRectPath(ctx, bx + 12, by + 18, 10, bh - 36, 5);
    ctx.fill();

    // 刻度线 (20 ~ 100 mL)
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'right';
    for (let ml = 20; ml <= 100; ml += 20) {
      const ty = waterBottomY - (ml / 100) * waterH;
      ctx.beginPath();
      ctx.moveTo(bx + bw - 22, ty);
      ctx.lineTo(bx + bw - 7, ty);
      ctx.stroke();
      ctx.fillText(`${ml}mL`, bx + bw - 26, ty + 3);
    }

    // 3. 右侧温度计 + 研钵展示区
    this.drawThermometer(ctx, 456, 72, this.lab.tempC);
    this.drawMortarStation(ctx, 514, 210, sub, this.lab.crushed);

    // 4. 科学现象漂浮标注
    if (this.showLabels && d.addedGrams > 0) {
      const tagText = d.hasBottomCrystals
        ? '💎 已饱和 · 杯底晶体不再溶解'
        : (d.soluble ? `✨ ${d.appearanceLabel}` : `🔍 ${d.appearanceLabel}`);
      this.drawCalloutPill(ctx, bx + bw / 2, 54, tagText, d.soluble && !d.hasBottomCrystals ? '#0e7490' : '#c2410c');
    }
  }

  drawDissolveHud(ctx, d, sub) {
    // 左侧实验数据小黑板
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 18, 66, 174, 236, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#155e75';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📊 溶解监测仪', 30, 89);

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`物质：${sub.emoji} ${sub.name}`, 30, 114);
    ctx.fillText(`投放：${d.addedGrams} g（${this.lab.spoons} 勺）`, 30, 136);
    ctx.fillText(`速率：${d.soluble ? `${d.ratePerSec} g/s` : '0（不溶解）'}`, 30, 158);
    ctx.fillText(`用时：${d.soluble && d.addedGrams > 0 ? `${d.dissolveSeconds} 秒` : (d.soluble ? '--' : '无法溶解')}`, 30, 180);

    // 溶解度进度条
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(d.soluble ? `溶解度饱和条 (上限 ${d.maxSolubleG}g)` : '溶解度：不溶于水', 30, 206);

    roundRectPath(ctx, 30, 214, 150, 12, 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();

    const fillW = d.soluble ? Math.round((d.saturationPct / 100) * 150) : 0;
    if (fillW > 0) {
      roundRectPath(ctx, 30, 214, fillW, 12, 6);
      ctx.fillStyle = d.hasBottomCrystals ? '#ea580c' : '#0891b2';
      ctx.fill();
    }

    // 加速法宝状态徽章
    const tags = [
      { on: this.lab.tempC >= 55, label: '🔥 热水' },
      { on: this.lab.stirring, label: '🌀 搅拌' },
      { on: this.lab.crushed, label: '🥣 碾碎' },
    ];
    tags.forEach((tg, i) => {
      const tx = 30 + i * 51;
      roundRectPath(ctx, tx, 240, 47, 24, 8);
      ctx.fillStyle = tg.on ? '#7c3aed' : '#f1f5f9';
      ctx.fill();
      ctx.fillStyle = tg.on ? '#ffffff' : '#94a3b8';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tg.label, tx + 23.5, 256);
    });

    // 状态摘要
    ctx.textAlign = 'left';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = d.hasBottomCrystals ? '#c2410c' : '#0f766e';
    const note = d.addedGrams === 0
      ? '请从右侧托盘投入物质'
      : (d.hasBottomCrystals ? `杯底析出 ${d.remainingUndissolvedG} g 晶体` : (d.soluble ? '均匀分散，无沉淀' : '不溶解，颗粒清晰可见'));
    ctx.fillText(note, 30, 286);
    ctx.restore();
  }

  drawThermometer(ctx, x, y, tempC) {
    ctx.save();
    // 玻璃外管
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, 22, 166, 11);
    ctx.fill();
    ctx.stroke();

    // 液柱高度
    const ratio = clamp((tempC - 5) / 95, 0.05, 1);
    const colH = ratio * 136;
    const mercuryColor = tempC >= 55 ? '#ef4444' : (tempC >= 35 ? '#f97316' : '#0284c7');
    ctx.fillStyle = mercuryColor;
    roundRectPath(ctx, x + 6, y + 148 - colH, 10, colH + 14, 5);
    ctx.fill();

    // 底部红色玻璃球
    ctx.beginPath();
    ctx.arc(x + 11, y + 170, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 温度读数标签
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}°C`, x + 11, y - 8);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = mercuryColor;
    ctx.fillText(tempDescription(tempC), x + 11, y + 202);
    ctx.restore();
  }

  drawMortarStation(ctx, x, y, sub, crushed) {
    ctx.save();
    // 卡片底板
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = crushed ? '#a78bfa' : '#cbd5e1';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, 108, 94, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🥣 固体形态', x + 54, y + 18);

    // 陶瓷研钵碗
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x + 54, y + 48, 28, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (crushed) {
      // 细粉堆
      ctx.fillStyle = sub.id === 'kmno4' ? '#7e22ce' : '#ffffff';
      for (let i = 0; i < 18; i++) {
        const px = x + 36 + (i * 11) % 36;
        const py = y + 44 + (i * 5) % 10;
        ctx.fillRect(px, py, 2.5, 2.5);
      }
      // 研杵轻捣
      const bob = Math.sin(this.time * 8) * (this.anim.crushPulse > 0 ? 4 : 1);
      ctx.strokeStyle = '#7c3aed';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 74, y + 24 + bob);
      ctx.lineTo(x + 56, y + 46 + bob);
      ctx.stroke();
    } else {
      // 完整方块
      ctx.fillStyle = sub.id === 'kmno4' ? '#6b21a8' : '#ffffff';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, x + 42, y + 32, 24, 20, 4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = crushed ? '#6d28d9' : '#64748b';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillText(crushed ? '已碾碎·表面积大' : '整块·接触面小', x + 54, y + 86);
    ctx.restore();
  }

  // ================= 场景 2：混合物分离实验台 =================

  renderSeparateScene(ctx) {
    const m = this.lab.mixture;
    const action = this.anim.sepAction;
    const animProg = action ? clamp(1 - this.anim.sepTimer / 2.4, 0, 1) : 1;

    // 标题提示条
    if (this.showLabels) {
      const stageMsg = action === 'magnet'
        ? '🧲 磁铁正在吸出干燥铁屑！'
        : action === 'addWater'
          ? '💧 加水溶解食盐，细沙保持不溶！'
          : action === 'filter'
            ? '⏳ 滤纸截留细沙，澄清盐水滴落烧杯！'
            : action === 'evaporate'
              ? '🔥 酒精灯加热蒸发水分，析出雪白食盐晶体！'
              : (m.recovered.salt && !m.water && !m.sand && !m.iron
                ? '🎉 所有纯净物已精准分离完成！'
                : '🔬 观察烧杯内混合物，选择合适的分离仪器！');
      this.drawCalloutPill(ctx, 245, 36, stageMsg, action ? '#6d28d9' : '#0e7490');
    }

    // 依据当前分离阶段渲染主实验装置（左中区域 x: 30..430）
    if (action === 'filter') {
      this.drawFilterApparatus(ctx, animProg, m);
    } else if (action === 'evaporate' || (m.recovered.salt && !m.water && !m.sand && !m.iron && m.steps.includes('evaporate'))) {
      this.drawEvaporateApparatus(ctx, action === 'evaporate' ? animProg : 1, m);
    } else {
      this.drawMainMixtureBeaker(ctx, m, action, animProg);
    }

    // 右侧 3 个玻璃标本瓶
    const cfg = this.currentConfig();
    const showIronJar = this.isSandbox || (cfg.initialState?.mixture?.iron) || m.iron || m.recovered.iron;
    const showSandJar = this.isSandbox || (cfg.initialState?.mixture?.sand) || m.sand || m.recovered.sand;
    const showSaltJar = true;

    this.drawSpecimenJar(ctx, 472, 56, '🧲 铁屑', '#334155', '#64748b', m.recovered.iron, !showIronJar);
    this.drawSpecimenJar(ctx, 472, 148, '🏖️ 细沙', '#d97706', '#fbbf24', m.recovered.sand, !showSandJar);
    this.drawSpecimenJar(ctx, 472, 240, '🧂 食盐', '#ffffff', '#bae6fd', m.recovered.salt, !showSaltJar);
  }

  drawMainMixtureBeaker(ctx, m, action, animProg) {
    const bx = 138;
    const by = 112;
    const bw = 200;
    const bh = 202;
    const bottomY = by + bh - 8;

    // 投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(bx + bw / 2, by + bh + 4, bw * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, bx + 5, by + 5, bw - 10, bh - 10, 14);
    ctx.clip();

    // 如有水，绘制透明清水/盐水层
    if (m.water) {
      const fillRatio = action === 'addWater' ? clamp(animProg * 1.4, 0.1, 1) : 1;
      const waterH = 128 * fillRatio;
      const topY = bottomY - waterH;
      const wg = ctx.createLinearGradient(0, topY, 0, bottomY);
      wg.addColorStop(0, 'rgba(125, 211, 252, 0.45)');
      wg.addColorStop(1, 'rgba(14, 165, 233, 0.58)');
      ctx.fillStyle = wg;
      ctx.fillRect(bx, topY, bw, waterH + 10);

      // 水面光泽
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 8, topY + 2);
      ctx.lineTo(bx + bw - 8, topY + 2);
      ctx.stroke();

      // 溶解后的微粒提示
      if (m.salt) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        for (let i = 0; i < 16; i++) {
          const sx = bx + 24 + ((i * 29 + this.time * 14) % (bw - 48));
          const sy = topY + 18 + (i * 19) % Math.max(20, waterH - 26);
          ctx.beginPath();
          ctx.arc(sx, sy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 底部固体堆（细沙 + 未溶食盐 + 铁屑）
    const hasSolidPile = m.sand || (m.salt && !m.water) || m.iron;
    if (hasSolidPile) {
      // 细沙底堆
      if (m.sand) {
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.moveTo(bx + 12, bottomY + 4);
        ctx.quadraticCurveTo(bx + bw / 2, bottomY - 46, bx + bw - 12, bottomY + 4);
        ctx.closePath();
        ctx.fill();
      }
      // 干食盐白色晶体颗粒
      if (m.salt && !m.water) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        for (let i = 0; i < 34; i++) {
          const sx = bx + 28 + (i * 17) % (bw - 56);
          const sy = bottomY - 6 - (i * 11) % 26;
          ctx.fillRect(sx, sy, 4.5, 4.5);
        }
      }
      // 铁屑（深灰金属针状微粒）
      if (m.iron) {
        ctx.fillStyle = '#1e293b';
        for (let i = 0; i < 30; i++) {
          const ix = bx + 32 + (i * 23) % (bw - 64);
          const iy = bottomY - 8 - (i * 13) % 28;
          ctx.fillRect(ix, iy, 5, 2.2);
        }
      }
    }
    ctx.restore();

    // 烧杯外框
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    roundRectPath(ctx, bx, by, bw, bh, 16);
    ctx.stroke();

    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    roundRectPath(ctx, bx - 6, by - 4, bw + 12, 10, 5);
    ctx.fill();
    ctx.stroke();

    // 正在磁铁吸附铁屑动画
    if (action === 'magnet') {
      const my = lerp(160, 86, animProg);
      this.drawHorseshoeMagnet(ctx, bx + bw / 2, my);
      // 飞向磁铁的铁屑粒子
      ctx.fillStyle = '#0f172a';
      for (let i = 0; i < 16; i++) {
        const px = bx + bw / 2 + Math.sin(i * 2.1) * 32 * (1 - animProg * 0.6);
        const py = lerp(bottomY - 18, my + 34, clamp(animProg * 1.4 - (i % 4) * 0.1, 0, 1));
        ctx.fillRect(px, py, 5, 2.5);
      }
    }

    // 正在倒水动画
    if (action === 'addWater' && animProg < 0.85) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx + bw - 10, 68);
      ctx.quadraticCurveTo(bx + bw / 2 + 12, 92, bx + bw / 2, bottomY - 40);
      ctx.stroke();
      ctx.restore();
    }

    // 标注当前烧杯内物质标签
    if (this.showLabels) {
      const desc = [];
      if (m.iron) desc.push('🧲 铁屑');
      if (m.sand) desc.push('🏖️ 细沙');
      if (m.salt && m.water) desc.push('💧 澄清盐水');
      else if (m.salt) desc.push('🧂 食盐颗粒');
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(desc.length > 0 ? `烧杯内：${desc.join(' + ')}` : '空烧杯', bx + bw / 2, by + bh + 24);
    }
  }

  drawHorseshoeMagnet(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    // U 型磁铁本体
    ctx.lineWidth = 14;
    ctx.lineCap = 'butt';
    // 左半红 N 极
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-26, 26);
    ctx.stroke();
    // 右半蓝 S 极
    ctx.strokeStyle = '#2563eb';
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI * 1.5, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(26, 26);
    ctx.stroke();
    // 磁极银头
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-33, 24, 14, 9);
    ctx.fillRect(19, 24, 14, 9);

    // 磁力线弧波
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 34, 24 + Math.sin(this.time * 12) * 3, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  drawFilterApparatus(ctx, animProg) {
    // 铁架台立柱
    ctx.fillStyle = '#475569';
    ctx.fillRect(114, 72, 8, 244);
    ctx.fillRect(88, 308, 72, 10);
    ctx.fillRect(122, 140, 74, 7);

    // 玻璃漏斗与白色锥形滤纸
    const fx = 248;
    const fy = 104;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fx - 64, fy);
    ctx.lineTo(fx + 64, fy);
    ctx.lineTo(fx + 10, fy + 82);
    ctx.lineTo(fx - 10, fy + 82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 漏斗颈管
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.fillRect(fx - 7, fy + 82, 14, 42);
    ctx.strokeRect(fx - 7, fy + 82, 14, 42);

    // 滤纸内截留的金色细沙
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(fx - 34, fy + 38);
    ctx.lineTo(fx + 34, fy + 38);
    ctx.lineTo(fx + 8, fy + 78);
    ctx.lineTo(fx - 8, fy + 78);
    ctx.closePath();
    ctx.fill();

    // 滴落的透明盐水滴
    const dropY = fy + 126 + ((this.time * 95) % 62);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(fx, dropY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // 下方接收烧杯
    const bx = fx - 58;
    const by = 224;
    const bw = 116;
    const bh = 90;
    const fillH = clamp(animProg * 62, 12, 62);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.fillRect(bx + 4, by + bh - 4 - fillH, bw - 8, fillH);

    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 3;
    roundRectPath(ctx, bx, by, bw, bh, 10);
    ctx.stroke();

    if (this.showLabels) {
      ctx.fillStyle = '#b45309';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('← 滤纸拦下细沙', fx + 66, fy + 52);
      ctx.fillStyle = '#0369a1';
      ctx.fillText('← 澄清盐水穿过滤纸', fx + 64, by + 56);
    }
  }

  drawEvaporateApparatus(ctx, animProg) {
    const cx = 246;

    // 三脚架
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 72, 314);
    ctx.lineTo(cx - 48, 212);
    ctx.lineTo(cx + 48, 212);
    ctx.lineTo(cx + 72, 314);
    ctx.stroke();

    // 石棉网横杠
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 60, 210);
    ctx.lineTo(cx + 60, 210);
    ctx.stroke();

    // 酒精灯灯座
    ctx.fillStyle = '#e0f2fe';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 34, 314);
    ctx.lineTo(cx - 24, 264);
    ctx.lineTo(cx + 24, 264);
    ctx.lineTo(cx + 34, 314);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 灯芯与跳动的蓝橙酒精火焰
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 6, 252, 12, 12);

    if (animProg < 0.98) {
      const flicker = Math.sin(this.time * 18) * 3;
      // 外焰橙黄
      ctx.fillStyle = 'rgba(249, 115, 22, 0.9)';
      ctx.beginPath();
      ctx.moveTo(cx - 14, 252);
      ctx.quadraticCurveTo(cx - 12, 224, cx + flicker * 0.4, 212 + flicker);
      ctx.quadraticCurveTo(cx + 12, 224, cx + 14, 252);
      ctx.closePath();
      ctx.fill();
      // 内焰浅蓝
      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.beginPath();
      ctx.moveTo(cx - 7, 252);
      ctx.quadraticCurveTo(cx, 226, cx + 7, 252);
      ctx.closePath();
      ctx.fill();
    }

    // 瓷蒸发皿
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, 174, 62, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 蒸发皿中逐渐减少的盐水与逐渐析出的雪白食盐晶体
    const waterLeft = Math.max(0, 1 - animProg * 1.15);
    if (waterLeft > 0) {
      ctx.fillStyle = `rgba(56, 189, 248, ${0.5 * waterLeft})`;
      ctx.beginPath();
      ctx.ellipse(cx, 198, 46 * waterLeft + 8, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 雪白食盐晶体层
    const crystalAmt = clamp((animProg - 0.2) / 0.8, 0, 1);
    if (crystalAmt > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      const n = Math.floor(28 * crystalAmt);
      for (let i = 0; i < n; i++) {
        const kx = cx - 36 + (i * 13) % 72;
        const ky = 196 + Math.sin(i * 2.3) * 8;
        ctx.fillRect(kx, ky, 5, 5);
        ctx.strokeRect(kx, ky, 5, 5);
      }
    }

    // 向上飘散的水蒸气
    if (animProg < 0.98) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let s = 0; s < 5; s++) {
        const sx = cx - 36 + s * 18;
        const ph = (this.time * 1.8 + s * 0.7) % 1;
        const sy = 172 - ph * 84;
        ctx.beginPath();
        ctx.moveTo(sx, sy + 24);
        ctx.quadraticCurveTo(sx + Math.sin(this.time * 5 + s) * 8, sy + 12, sx, sy);
        ctx.stroke();
      }
    }

    if (this.showLabels) {
      ctx.fillStyle = '#0e7490';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(crystalAmt >= 0.9 ? '✨ 蒸发皿中析出雪白食盐晶体！' : '💨 水变成水蒸气散去，食盐留下来', cx, 110);
    }
  }

  drawSpecimenJar(ctx, x, y, title, fillCol, strokeCol, filled, dimmed) {
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.36;

    // 卡片外框
    ctx.fillStyle = filled ? '#f0fdf4' : 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = filled ? '#22c55e' : '#cbd5e1';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, 146, 78, 12);
    ctx.fill();
    ctx.stroke();

    // 迷你玻璃瓶
    const jx = x + 16;
    const jy = y + 16;
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    roundRectPath(ctx, jx, jy + 8, 36, 42, 7);
    ctx.fill();
    ctx.stroke();

    // 瓶塞
    ctx.fillStyle = '#92400e';
    roundRectPath(ctx, jx + 7, jy, 22, 9, 3);
    ctx.fill();

    // 已分离物质填充
    if (filled) {
      ctx.fillStyle = fillCol;
      roundRectPath(ctx, jx + 3, jy + 26, 30, 21, 4);
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title, x + 62, y + 34);

    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillStyle = filled ? '#15803d' : '#64748b';
    ctx.fillText(filled ? '✅ 已纯净收集' : (dimmed ? '本关无此项' : '⏳ 待分离'), x + 62, y + 56);
    ctx.restore();
  }

  // ================= 场景 3：野外多层净水瓶实验台 =================

  renderPurifierScene(ctx) {
    const p = evaluatePurifierLayers(this.lab.purifierLayers);
    const waterType = this.lab.purifierWaterType;
    const hasDye = waterType !== 'muddy';
    const flowProg = this.lab.testedPurify ? this.anim.purifyProgress : 0;

    // 瓶身几何（倒置透明切面塑料瓶）
    const cx = 248;
    const topY = 58;
    const bottleW = 148;
    const bodyH = 166;
    const neckTopY = topY + bodyH;
    const neckBotY = neckTopY + 34;

    // 支架夹子（从左侧稳稳托住瓶颈，不遮挡上方滤层标注）
    ctx.fillStyle = '#64748b';
    ctx.fillRect(46, 70, 8, 246);
    ctx.fillRect(24, 308, 62, 10);
    ctx.fillRect(54, neckTopY + 12, cx - 16 - 54, 7);

    // 顶层待滤污水槽（瓶身上部预留 34px）
    const mudTopY = topY + 6;
    const layerAreaTop = topY + 36;
    const layerAreaH = bodyH - 36;

    // 绘制透明瓶身裁剪路径
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - bottleW / 2, topY);
    ctx.lineTo(cx + bottleW / 2, topY);
    ctx.lineTo(cx + bottleW / 2, neckTopY);
    ctx.lineTo(cx + 16, neckBotY);
    ctx.lineTo(cx - 16, neckBotY);
    ctx.lineTo(cx - bottleW / 2, neckTopY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.fill();
    ctx.clip();

    // 上部待滤污水池
    const dirtyCol = hasDye ? 'rgba(92, 54, 48, 0.88)' : 'rgba(146, 98, 46, 0.84)';
    ctx.fillStyle = dirtyCol;
    const mudH = this.lab.testedPurify ? (p.clogged ? 34 : lerp(32, 16, flowProg)) : 28;
    ctx.fillRect(cx - bottleW / 2, layerAreaTop - mudH, bottleW, mudH + 4);

    // 浑水悬浮泥粒
    ctx.fillStyle = '#451a03';
    for (let i = 0; i < 12; i++) {
      ctx.fillRect(cx - 60 + (i * 19) % 120, layerAreaTop - mudH + 6 + (i * 7) % 16, 4, 2.5);
    }

    // 绘制逐层装填的滤材
    const layers = p.layers;
    if (layers.length > 0) {
      const slotH = (layerAreaH + 22) / layers.length;
      layers.forEach((matId, idx) => {
        const ly = layerAreaTop + idx * slotH;
        const lh = slotH + 1;
        this.drawFilterMaterialTexture(ctx, matId, cx - bottleW / 2, ly, bottleW, lh);
      });
    }

    // 渗流中的透明水流脉冲
    if (this.lab.testedPurify && flowProg > 0 && flowProg < 1) {
      const wetY = layerAreaTop + flowProg * (layerAreaH + 26);
      const wg = ctx.createLinearGradient(0, layerAreaTop, 0, wetY);
      wg.addColorStop(0, 'rgba(146, 98, 46, 0.42)');
      wg.addColorStop(1, p.clarityPct >= 80 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(180, 120, 60, 0.42)');
      ctx.fillStyle = wg;
      ctx.fillRect(cx - bottleW / 2, layerAreaTop, bottleW, wetY - layerAreaTop);
    }

    ctx.restore();

    // 瓶身清晰透明玻璃外框 + 高光
    ctx.strokeStyle = '#0891b2';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - bottleW / 2, topY);
    ctx.lineTo(cx - bottleW / 2, neckTopY);
    ctx.lineTo(cx - 16, neckBotY);
    ctx.lineTo(cx - 16, neckBotY + 12);
    ctx.moveTo(cx + bottleW / 2, topY);
    ctx.lineTo(cx + bottleW / 2, neckTopY);
    ctx.lineTo(cx + 16, neckBotY);
    ctx.lineTo(cx + 16, neckBotY + 12);
    ctx.stroke();

    // 瓶口高光弧
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, topY, bottleW / 2, 7, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 有色异味污水的顶层怪味波浪线
    if (hasDye) {
      ctx.strokeStyle = 'rgba(132, 204, 22, 0.75)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const sx = cx - 26 + i * 26;
        ctx.beginPath();
        ctx.moveTo(sx, topY - 4);
        ctx.quadraticCurveTo(sx + Math.sin(this.time * 4 + i) * 7, topY - 16, sx, topY - 28);
        ctx.stroke();
      }
    }

    // 左侧各滤层清晰标注
    if (this.showLabels && layers.length > 0) {
      const slotH = (layerAreaH + 22) / layers.length;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      layers.forEach((matId, idx) => {
        const mat = PURIFIER_MATERIALS[matId];
        const midY = layerAreaTop + (idx + 0.5) * slotH;
        ctx.fillStyle = '#0f172a';
        ctx.fillText(`${idx + 1}. ${mat.shortName}`, cx - bottleW / 2 - 12, midY + 4);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - bottleW / 2 - 8, midY);
        ctx.lineTo(cx - bottleW / 2, midY);
        ctx.stroke();
      });
    }

    // 滴水动画 + 下方接水透明玻璃杯
    const cupX = cx - 44;
    const cupY = 278;
    const cupW = 88;
    const cupH = 44;

    const outColor = this.getPurifiedWaterColor(p, hasDye);

    if (this.lab.testedPurify && flowProg > 0.25) {
      const dripY = neckBotY + 12 + ((this.time * (p.clogged ? 42 : 110)) % 36);
      ctx.fillStyle = outColor;
      ctx.beginPath();
      ctx.arc(cx, dripY, p.clogged ? 3 : 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 接水杯液面
    if (this.lab.testedPurify && this.anim.cupFill > 0) {
      const fh = 32 * this.anim.cupFill;
      ctx.fillStyle = outColor;
      roundRectPath(ctx, cupX + 3, cupY + cupH - 3 - fh, cupW - 6, fh, 5);
      ctx.fill();

      // 若炭粉漏出，杯底画黑点
      if (p.charcoalLeak) {
        ctx.fillStyle = '#0f172a';
        for (let i = 0; i < 10; i++) {
          ctx.fillRect(cupX + 12 + (i * 7) % 64, cupY + cupH - 8 - (i % 4) * 2, 2.5, 2.5);
        }
      }
      // 若异味未去除（有色污水且未除味），接水杯上方画小怪味波
      if (hasDye && !p.odorRemoved) {
        ctx.strokeStyle = 'rgba(161, 98, 7, 0.7)';
        ctx.lineWidth = 1.8;
        for (let i = 0; i < 2; i++) {
          const ox = cx - 12 + i * 24;
          ctx.beginPath();
          ctx.moveTo(ox, cupY - 2);
          ctx.quadraticCurveTo(ox + Math.sin(this.time * 4 + i) * 5, cupY - 12, ox, cupY - 20);
          ctx.stroke();
        }
      }
      // 100% 清澈闪光星星
      if (p.clarityPct >= 95 && (!hasDye || p.odorRemoved)) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✨', cx + 22, cupY + 16);
      }
    }

    // 接水杯玻璃轮廓
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.8;
    roundRectPath(ctx, cupX, cupY, cupW, cupH, 8);
    ctx.stroke();

    // 右侧净水水质分析仪表板
    this.drawPurifierHud(ctx, p, hasDye);

    // 顶部堵塞或漏炭警告
    if (this.showLabels && this.lab.testedPurify) {
      if (p.clogged) {
        this.drawCalloutPill(ctx, cx, 28, '⚠️ 顺序颠倒导致上层堵塞！', '#dc2626');
      } else if (p.charcoalLeak) {
        this.drawCalloutPill(ctx, cx, 28, '⚠️ 底部缺脱脂棉，黑炭粉漏出！', '#c2410c');
      } else if (p.clarityPct === 100 && p.odorRemoved) {
        this.drawCalloutPill(ctx, cx, 28, '✨ 完美 100% 清澈净水（饮用前仍需煮沸）', '#0f766e');
      }
    }
  }

  getPurifiedWaterColor(p, hasDye) {
    if (p.layers.length === 0) return hasDye ? 'rgba(92, 54, 48, 0.9)' : 'rgba(146, 98, 46, 0.88)';
    if (p.clarityPct >= 95 && (!hasDye || p.odorRemoved)) {
      return 'rgba(56, 189, 248, 0.62)'; // 晶莹清澈蓝水
    }
    if (!hasDye && p.mudRemovedPct >= 95 && p.coarseToFine) {
      return 'rgba(56, 189, 248, 0.62)'; // 仅泥沙浑水已被 4 层物理滤净
    }
    if (hasDye && !p.odorRemoved && p.mudRemovedPct >= 80) {
      return 'rgba(168, 85, 247, 0.45)'; // 泥没了但色素还在！
    }
    const t = clamp(p.clarityPct / 100, 0, 1);
    const r = Math.round(lerp(146, 96, t));
    const g = Math.round(lerp(98, 178, t));
    const b = Math.round(lerp(46, 224, t));
    return `rgba(${r}, ${g}, ${b}, 0.72)`;
  }

  drawFilterMaterialTexture(ctx, matId, x, y, w, h) {
    const mat = PURIFIER_MATERIALS[matId];
    if (!mat) return;

    ctx.fillStyle = mat.color;
    ctx.fillRect(x, y, w, h);

    if (matId === 'pebbles') {
      // 圆润小鹅卵石纹理
      const cols = 6;
      const rows = Math.max(2, Math.floor(h / 14));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = x + 14 + c * (w / cols) + (r % 2) * 8;
          const py = y + 8 + r * (h / rows);
          ctx.fillStyle = (r + c) % 2 === 0 ? '#94a3b8' : '#64748b';
          ctx.beginPath();
          ctx.ellipse(px, py, 10, 6.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.beginPath();
          ctx.ellipse(px - 3, py - 2, 3, 1.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (matId === 'coarseSand') {
      ctx.fillStyle = '#92400e';
      for (let i = 0; i < 42; i++) {
        const px = x + (i * 23) % w;
        const py = y + (i * 11) % Math.max(8, h);
        ctx.fillRect(px, py, 3.5, 3.5);
      }
    } else if (matId === 'fineSand') {
      ctx.fillStyle = '#fef3c7';
      for (let i = 0; i < 65; i++) {
        const px = x + (i * 17) % w;
        const py = y + (i * 7) % Math.max(8, h);
        ctx.fillRect(px, py, 2, 2);
      }
    } else if (matId === 'charcoal') {
      ctx.fillStyle = '#334155';
      for (let i = 0; i < 24; i++) {
        const px = x + 6 + (i * 29) % (w - 12);
        const py = y + 4 + (i * 13) % Math.max(8, h - 8);
        ctx.fillRect(px, py, 8, 5);
      }
    } else if (matId === 'cotton') {
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 12; i++) {
        ctx.beginPath();
        ctx.arc(x + 12 + i * (w / 11), y + h * 0.5, 11, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 分层细线
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();
  }

  drawPurifierHud(ctx, p, hasDye) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 412, 58, 206, 252, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#115e59';
    ctx.font = '900 13.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('💧 出水水质检测仪', 426, 84);

    // 清澈度大数值
    const shownClarity = this.lab.testedPurify ? p.clarityPct : 0;
    ctx.fillStyle = shownClarity >= 95 ? '#0f766e' : (shownClarity >= 60 ? '#0284c7' : '#c2410c');
    ctx.font = '900 28px sans-serif';
    ctx.fillText(`${shownClarity}%`, 426, 122);

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(this.lab.testedPurify ? '综合清澈度' : '等待倒入污水测试', 506, 118);

    // 清澈度条
    roundRectPath(ctx, 426, 134, 178, 12, 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    if (shownClarity > 0) {
      roundRectPath(ctx, 426, 134, Math.round((shownClarity / 100) * 178), 12, 6);
      ctx.fillStyle = shownClarity >= 95 ? '#14b8a6' : (shownClarity >= 65 ? '#38bdf8' : '#f97316');
      ctx.fill();
    }

    // 三项子指标
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = '#334155';
    ctx.fillText(`🪨 泥沙拦截：${this.lab.testedPurify ? `${p.mudRemovedPct}%` : '--'}`, 426, 174);

    const odorTxt = !hasDye
      ? '本关仅测泥沙'
      : (!this.lab.testedPurify ? '待测' : (p.odorRemoved ? '✅ 已除色除味' : '❌ 仍有色素异味'));
    ctx.fillStyle = hasDye && this.lab.testedPurify && !p.odorRemoved ? '#c2410c' : '#0f766e';
    ctx.fillText(`⬛ 除色除味：${odorTxt}`, 426, 198);

    const orderTxt = p.layers.length === 0
      ? '未装入滤材'
      : (p.clogged ? '❌ 倒序易堵塞' : (p.charcoalLeak ? '❌ 底部缺脱脂棉' : (p.coarseToFine ? '✅ 粗→细合理' : '⚠️ 待继续完善')));
    ctx.fillStyle = p.clogged || p.charcoalLeak ? '#dc2626' : '#0369a1';
    ctx.fillText(`📐 滤层结构：${orderTxt}`, 426, 222);

    // 安全提示贴士
    roundRectPath(ctx, 424, 242, 182, 54, 10);
    ctx.fillStyle = '#f0fdfa';
    ctx.fill();
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#115e59';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('🏕️ 户外净水贴士：', 434, 260);
    ctx.fillStyle = '#334155';
    ctx.font = '10.5px sans-serif';
    ctx.fillText('过滤能去泥沙与异味，', 434, 276);
    ctx.fillText('必须煮沸杀菌后才可饮用！', 434, 290);
    ctx.restore();
  }

  drawCalloutPill(ctx, cx, cy, text, bg = '#0e7490') {
    ctx.save();
    ctx.font = '800 12px sans-serif';
    const w = Math.min(400, ctx.measureText(text).width + 26);
    roundRectPath(ctx, cx - w / 2, cy - 14, w, 28, 14);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy + 4);
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__dissolveLab = new DissolveFilterLabGame();
});
