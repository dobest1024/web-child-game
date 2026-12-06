// 溶解、分离与净水实验室 (dissolve-filter-lab) - Pro 化学虚拟实验台（溶解度曲线 / 微观解离 / 水质探针 / 纸层析）
import {
  GRAMS_PER_SPOON,
  DEFAULT_WATER_ML,
  MAX_SPOONS,
  SUBSTANCES,
  SEPARATION_TOOLS,
  PURIFIER_MATERIALS,
  CHROMATOGRAPHY_INKS,
  computeDissolveRate,
  computeSolubilityGramsPer100mL,
  computeSolubilityCurvePoints,
  computeCoolingCrystals,
  computeWaterQualityMetrics,
  computeChromatographyBands,
  createMixtureState,
  applySeparationStep,
  evaluatePurifierLayers,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:dissolve-filter-lab';
const W = 640;
const H = 380;

// 溶解烧杯几何常量
const BEAKER = {
  x: 225,
  y: 92,
  w: 190,
  h: 224,
  waterTopY: 148,
  waterBottomY: 308,
};

// 纸层析滤纸条几何常量
const CHROM = {
  tankX: 148,
  tankY: 64,
  tankW: 214,
  tankH: 252,
  stripX: 216,
  stripW: 78,
  stripTopY: 78,
  stripBotY: 304,
  baselineY: 276,
  travelH: 172, // 0..100 mm
  solventTopY: 286,
};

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

function createInitialMicroMolecules() {
  const water = [];
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.4;
    const rad = 14 + (i * 19) % 42;
    water.push({
      x: Math.cos(angle) * rad,
      y: -12 + Math.sin(angle) * (rad * 0.72),
      vx: (Math.cos(i * 1.7) * 28),
      vy: (Math.sin(i * 2.3) * 24),
      rot: i * 0.8,
      vrot: (i % 2 === 0 ? 1 : -1) * (1.2 + (i % 4) * 0.4),
    });
  }
  const ions = [];
  for (let i = 0; i < 16; i++) {
    ions.push({
      x: -34 + (i % 8) * 9.5,
      y: 26 + Math.floor(i / 8) * 11,
      vx: Math.cos(i * 2.1) * 18,
      vy: -12 - (i % 3) * 6,
      charge: i % 2 === 0 ? '+' : '-',
      phase: i * 0.9,
    });
  }
  return { water, ions };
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
    this.showMicroscope = false;
    this.curveMode = 'salt_kno3';
    this.operatingTrail = [];
    this.chromRevealed = false;
    this.probeRefreshAccum = 0;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 60fps 动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      dissolveProgress: 0,
      ribbonSeed: 0,
      stirAngle: 0,
      crushPulse: 0,
      pourSplash: 0,
      sepAction: null,
      sepTimer: 0,
      purifyProgress: 0,
      purifyRunning: false,
      cupFill: 0,
      coolingPulse: 0,
      coolingSnow: [],
    };
    this.particles = [];
    this.micro = createInitialMicroMolecules();

    // 画布内直接左右拖动搅拌状态
    this.stirDrag = {
      active: false,
      pointerId: null,
      lastX: 0,
      energy: 0,
      totalDist: 0,
      lastSoundAt: 0,
      rodOffset: 0,
    };

    this.workbench = null;
    this.timeCtrl = null;
    this.solubilityChart = null;
    this.notebook = null;
    this.predictGate = null;
    this.probe = null;

    this.bindDOM();
    this.initLabKit();
    this.bindEvents();
    this.loadLevel(0, false);
    this.renderGuideScienceCards();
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
      chromInkId: src.chromInkId || 'blackMarker',
      chromProgress: Number.isFinite(Number(src.chromProgress)) ? Number(src.chromProgress) : 0,
      chromRunning: Boolean(src.chromRunning),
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
    this.renderGuideScienceCards();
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
    this.elDragHint = document.getElementById('canvas-drag-hint');

    // OLED 5 格精密读数条
    this.elOledK = [1, 2, 3, 4, 5].map((i) => document.getElementById(`oled-k${i}`));
    this.elOledV = [1, 2, 3, 4, 5].map((i) => document.getElementById(`oled-v${i}`));

    this.elLabelToggle = document.getElementById('label-toggle-btn');
    this.elMicroToggle = document.getElementById('micro-toggle-btn');
    this.elBadgePrimary = document.getElementById('badge-primary');
    this.elBadgeSecondary = document.getElementById('badge-secondary');
    this.elBadgeTertiary = document.getElementById('badge-tertiary');

    // Lab-Kit 挂载容器
    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');
    this.elSolubilityChartMount = document.getElementById('solubility-chart-mount');
    this.elSolubilityZoneBanner = document.getElementById('solubility-zone-banner');
    this.elNotebookMount = document.getElementById('data-notebook-mount');
    this.elCurveModeGroup = document.getElementById('curve-mode-group');

    // Tab 3 指南元素
    this.elGuideOpenMicroBtn = document.getElementById('guide-open-micro-btn');
    this.elGuideOpenChromBtn = document.getElementById('guide-open-chrom-btn');
    this.elGuideScienceList = document.getElementById('guide-science-list');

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
    this.elCoolingQuickRow = document.getElementById('cooling-quick-row');
    this.elQuickHeatBtn = document.getElementById('quick-heat-btn');
    this.elQuickCoolBtn = document.getElementById('quick-cool-btn');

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

    // 纸层析实验台控件
    this.elCtrlChrom = document.getElementById('ctrl-chromatography');
    this.elChromFrontVal = document.getElementById('chrom-front-val');
    this.elChromInkGrid = document.getElementById('chrom-ink-grid');
    this.elChromStartBtn = document.getElementById('chrom-start-btn');
    this.elChromResetBtn = document.getElementById('chrom-reset-btn');
    this.elChromBandList = document.getElementById('chrom-band-list');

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

  initLabKit() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'CHM-02',
      discipline: '溶液与分离提纯',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        defaultTab: 'control',
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        labels: {
          control: '🎛️ 实验操控',
          data: '📊 溶解度曲线与记录',
          guide: '📖 微观溶解与层析',
        },
        onTabChange: (tabId) => {
          sound.playClick();
          if (tabId === 'data') {
            this.updateSolubilityChart();
            this.solubilityChart?.render();
          } else if (tabId === 'guide') {
            this.renderGuideScienceCards();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 30,
      allowSnapshot: true,
      snapshotLabel: '定格对比曲线',
      allowProbeToggle: true,
      probeLabel: 'TDS/浊度水质笔',
      onChange: () => {
        sound.playClick();
      },
      onStep: (dt) => {
        this.update(dt * 3, true);
        this.render();
      },
      onSnapshot: (active) => {
        sound.playClick();
        if (active) {
          const pinId = this.pickCurveSeriesForPin();
          const pinName = pinId === 'kno3'
            ? '硝酸钾(定格参考)'
            : (pinId === 'sugar' ? '白糖(定格参考)' : '食盐 NaCl(定格参考)');
          this.solubilityChart?.pinGhost(pinId, pinName);
          this.setFeedback(`📌 已定格「${pinName}」虚线参考曲线！可切到「📊 溶解度曲线与记录」对比不同溶质。`, 'ok');
        } else {
          this.solubilityChart?.clearGhost();
          this.setFeedback('已清除定格参考曲线。', '');
        }
      },
      onProbeToggle: (active) => {
        sound.playClick();
        this.probe?.setEnabled(active);
        if (active) {
          this.probe?.refresh();
          const tip = this.lab.mode === 'purifier'
            ? '🔍 TDS/浊度水质笔已开启！拖进顶层污水 → 各滤层 → 出水杯，观察浊度 NTU 逐级下降！'
            : (this.lab.mode === 'chromatography'
              ? '🔍 水质/Rf 探针已开启！沿着滤纸条上下拖动即可精准读取各色素色带的 Rf 比移值！'
              : '🔍 TDS/浊度水质笔已开启！拖动笔尖进入烧杯液面、油层或杯底沉淀实时采样！');
          this.setFeedback(tip, 'ok');
        }
      },
    });

    this.solubilityChart = createLiveChart(this.elSolubilityChartMount, {
      title: '温度 T vs 溶解度对比曲线',
      xLabel: '水温 T',
      yLabel: '溶解度',
      xUnit: '℃',
      yUnit: 'g/100mL',
      type: 'line',
      height: 205,
      xRange: [0, 100],
      yRange: [0, 260],
      series: [
        { id: 'salt', label: '食盐 NaCl', color: '#0284c7' },
        { id: 'kno3', label: '硝酸钾 KNO₃', color: '#7c3aed' },
        { id: 'sugar', label: '白糖 蔗糖', color: '#d97706' },
        { id: 'operating', label: '当前烧杯点', color: '#dc2626' },
      ],
      onClear: () => {
        this.operatingTrail = [];
        this.timeCtrl?.setSnapshotActive(false);
        setTimeout(() => this.updateSolubilityChart(), 0);
      },
    });

    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '🧪 溶液与水质实验记录本',
      labTitle: '溶解、分离与净水实验室 (CHM-02)',
      columns: [
        { key: 'setup', label: '溶质/装置' },
        { key: 'temp', label: '水温', unit: '℃' },
        { key: 'amount', label: '已溶/滤后' },
        { key: 'quality', label: 'TDS/浊度' },
        { key: 'state', label: '状态/现象' },
      ],
      onRecord: () => {
        sound.playClick();
        const sample = this.captureNotebookSample();
        setTimeout(() => {
          this.workbench?.setDataBadge(this.notebook?.getRows().length || 0);
        }, 0);
        this.setFeedback(`📝 已记录本组数据（${sample.setup} · ${sample.quality}），可点 📌 设为 A 组对比！`, 'ok');
        return sample;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    const recordBtn = this.notebook?.element?.querySelector('.lk-nb-btn.primary');
    if (recordBtn) {
      recordBtn.textContent = '＋ 记录本组溶液数据';
    }

    this.predictGate = createPredictGate(this.elPredictMount, {
      onLock: () => sound.playClick(),
    });

    this.probe = createCanvasProbe(this.canvas, {
      label: 'TDS/浊度水质笔',
      style: 'tds',
      defaultPos: { nx: 0.50, ny: 0.58 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });
  }

  pickCurveSeriesForPin() {
    if (this.curveMode === 'salt_sugar') {
      return this.lab.substanceId === 'sugar' ? 'sugar' : 'salt';
    }
    if (this.lab.substanceId === 'kno3') return 'kno3';
    return 'salt';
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

    this.elMicroToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleMicroscope();
    });

    // Tab 2 曲线模式切换
    this.elCurveModeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-curve-mode]');
      if (!btn) return;
      sound.playClick();
      this.curveMode = btn.dataset.curveMode;
      this.elCurveModeGroup.querySelectorAll('[data-curve-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.curveMode === this.curveMode);
      });
      this.updateSolubilityChart();
    });

    // Tab 3 快捷跳转按钮
    this.elGuideOpenMicroBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.lab.mode !== 'dissolve') {
        if (!this.isSandbox) this.enterSandbox();
        this.switchSandboxBench('dissolve');
      }
      this.toggleMicroscope(true);
      this.workbench?.setTab('control');
    });

    this.elGuideOpenChromBtn.addEventListener('click', () => {
      sound.playClick();
      if (!this.isSandbox) this.enterSandbox();
      this.switchSandboxBench('chromatography');
      this.workbench?.setTab('control');
    });

    // 自由实验台四联切换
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
      this.anim.coolingPulse = 0;
      this.anim.coolingSnow = [];
      this.particles = [];
      this.operatingTrail = [];
      this.syncUI();
      this.setFeedback('已换上一杯全新的纯净清水，快挑一种物质投进去观察吧！', '');
    });

    // 加勺与清杯
    this.elSpoonAddBtn.addEventListener('click', () => this.addSpoon());
    this.elSpoonResetBtn.addEventListener('click', () => {
      sound.playPourSplash();
      this.lab.spoons = 0;
      this.anim.dissolveProgress = 0;
      this.anim.coolingPulse = 0;
      this.anim.coolingSnow = [];
      this.particles = [];
      this.operatingTrail = [];
      this.syncUI();
      this.setFeedback('换上了一杯新清水！可以重新一勺勺投放对比啦。', '');
    });

    // 水温调节 + 快捷升温/降温析晶
    this.elTempSlider.addEventListener('input', () => {
      this.setTemp(Number(this.elTempSlider.value), true);
    });
    this.elTempDec.addEventListener('click', () => this.setTemp(this.lab.tempC - 10, false));
    this.elTempInc.addEventListener('click', () => this.setTemp(this.lab.tempC + 10, false));
    this.elQuickHeatBtn.addEventListener('click', () => this.setTemp(80, false));
    this.elQuickCoolBtn.addEventListener('click', () => this.setTemp(15, false));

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

    // 纸层析实验台交互
    this.elChromInkGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ink]');
      if (!btn) return;
      sound.playClick();
      this.selectChromInk(btn.dataset.ink);
    });

    this.elChromStartBtn.addEventListener('click', () => {
      sound.playPourSplash();
      if (this.lab.chromProgress >= 0.99) {
        this.lab.chromProgress = 0.02;
        this.chromRevealed = false;
      }
      this.lab.chromRunning = !this.lab.chromRunning;
      if (this.lab.chromRunning && this.lab.chromProgress < 0.02) {
        this.lab.chromProgress = 0.02;
      }
      this.syncUI();
      const ink = CHROMATOGRAPHY_INKS[this.lab.chromInkId];
      this.setFeedback(
        this.lab.chromRunning
          ? `💧 滤纸条已浸入展开剂！观察「${ink.name}」的墨点随毛细水流上升并分离成彩虹色带！`
          : '⏸ 已暂停层析攀升，可以打开 🔍 探针测量每条色带的 Rf 值。',
        'ok',
      );
    });

    this.elChromResetBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.chromProgress = 0;
      this.lab.chromRunning = false;
      this.chromRevealed = false;
      this.syncUI();
      this.setFeedback('已换上一张全新的干滤纸条并重新点样，点击开始层析吧！', '');
    });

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

    // 直接画布交互：在烧杯内左右拖动玻璃棒搅拌
    this.bindCanvasDirectStirring();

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
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        this.toggleMicroscope();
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

  bindCanvasDirectStirring() {
    const toLogical = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0 };
      return {
        x: ((e.clientX - rect.left) / rect.width) * W,
        y: ((e.clientY - rect.top) / rect.height) * H,
      };
    };

    const inBeaker = (pt) => (
      pt.x >= BEAKER.x - 4
      && pt.x <= BEAKER.x + BEAKER.w + 4
      && pt.y >= BEAKER.y + 10
      && pt.y <= BEAKER.y + BEAKER.h
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.lab.mode !== 'dissolve') return;
      const pt = toLogical(e);
      if (!inBeaker(pt)) return;
      e.preventDefault();
      this.stirDrag.active = true;
      this.stirDrag.pointerId = e.pointerId;
      this.stirDrag.lastX = pt.x;
      this.stirDrag.totalDist = 0;
      this.stirDrag.rodOffset = clamp(pt.x - (BEAKER.x + BEAKER.w / 2), -56, 56);
      this.canvas.style.cursor = 'grabbing';
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.lab.mode !== 'dissolve') {
        this.canvas.style.cursor = 'default';
        return;
      }
      const pt = toLogical(e);
      if (!this.stirDrag.active) {
        this.canvas.style.cursor = inBeaker(pt) ? 'grab' : 'default';
        return;
      }
      if (this.stirDrag.pointerId !== e.pointerId) return;
      e.preventDefault();
      const dx = pt.x - this.stirDrag.lastX;
      this.stirDrag.lastX = pt.x;
      const move = Math.abs(dx);
      if (move < 0.4) return;

      this.stirDrag.totalDist += move;
      this.stirDrag.energy = clamp(this.stirDrag.energy + move * 0.032, 0, 1.8);
      this.stirDrag.rodOffset = clamp(pt.x - (BEAKER.x + BEAKER.w / 2), -58, 58);
      this.anim.stirAngle += dx * 0.085;

      // 生成漩涡微粒加速感
      if (this.particles.length < 70 && Math.random() < 0.45) {
        const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
        this.particles.push({
          kind: this.lab.substanceId,
          x: clamp(pt.x + (Math.random() - 0.5) * 24, BEAKER.x + 16, BEAKER.x + BEAKER.w - 16),
          y: clamp(pt.y + (Math.random() - 0.5) * 24, BEAKER.waterTopY + 12, BEAKER.waterBottomY - 10),
          vx: dx * 3.2 + (Math.random() - 0.5) * 30,
          vy: (Math.random() - 0.5) * 26,
          r: 2.2,
          color: this.lab.spoons > 0 ? sub.color : 'rgba(255,255,255,0.8)',
          life: 0,
          maxLife: 0.9,
        });
      }

      const now = performance.now();
      if (now - this.stirDrag.lastSoundAt > 440 && move > 3) {
        this.stirDrag.lastSoundAt = now;
        sound.playSpoonStir();
      }

      // 连续大幅搅拌自动激活玻璃棒搅拌开关（若当前关卡或沙盒支持搅拌）
      const controls = new Set(this.currentConfig().controls || []);
      const canToggleStir = this.isSandbox || controls.has('stirToggle');
      if (canToggleStir && !this.lab.stirring && this.stirDrag.totalDist >= 68) {
        this.lab.stirring = true;
        this.syncUI();
        this.setFeedback('✋ 手动搅拌已启动玻璃棒漩涡，溶质扩散速度明显加快！', 'ok');
      }
    });

    const endStir = (e) => {
      if (!this.stirDrag.active || this.stirDrag.pointerId !== e.pointerId) return;
      this.stirDrag.active = false;
      this.stirDrag.pointerId = null;
      this.canvas.style.cursor = 'grab';
      this.canvas.releasePointerCapture?.(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', endStir);
    this.canvas.addEventListener('pointercancel', endStir);
  }

  toggleMicroscope(forceState) {
    this.showMicroscope = typeof forceState === 'boolean' ? forceState : !this.showMicroscope;
    this.elMicroToggle.classList.toggle('active', this.showMicroscope);
    this.elMicroToggle.setAttribute('aria-pressed', String(this.showMicroscope));
    this.elMicroToggle.textContent = this.showMicroscope ? '🔬 微观溶解视角：开' : '🔬 微观溶解视角：关';
    if (this.showMicroscope && this.lab.mode === 'dissolve') {
      this.setFeedback('🔬 已开启微观晶体解离放大镜！观察 H₂O 水分子如何撞击晶格并包裹拉出离子/分子！', 'ok');
    }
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

  syncPredictQuestion() {
    if (!this.predictGate) return;
    const key = this.isSandbox ? `sandbox_${this.lab.mode}` : LEVELS[this.levelIdx].id;
    const q = POE_PREDICTIONS[key] || POE_PREDICTIONS.sandbox_dissolve;
    this.predictGate.setQuestion(q);
  }

  loadLevel(idx, playVoice = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const lv = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.operatingTrail = [];
    this.chromRevealed = false;

    this.lab = this.cloneState(lv.initialState);
    this.resetAnimForMode();
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.elQuestion.textContent = lv.question;
    this.elLevelTag.textContent = `第 ${lv.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.remove('sandbox');

    if (this.lab.substanceId === 'sugar') {
      this.curveMode = 'salt_sugar';
    } else {
      this.curveMode = 'salt_kno3';
    }

    this.renderNavigation();
    this.syncPredictQuestion();
    this.syncUI();
    this.setFeedback('观察实验台初始状态，动手操作仪器并记录科学现象，完成后点击“验证实验结果”！', '');
    if (playVoice) {
      sound.speak(`chapter_${lv.chapter}`);
    }
  }

  enterSandbox() {
    this.isSandbox = true;
    this.solved = false;
    this.operatingTrail = [];
    this.chromRevealed = false;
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
    this.syncPredictQuestion();
    this.syncUI();
    this.setFeedback('欢迎来到自由实验台！可自由切换溶解烧杯、混合物分离、多层净水瓶与纸层析分离实验台！', 'ok');
    sound.speak('sandbox');
  }

  switchSandboxBench(bench) {
    this.lab.mode = bench;
    this.chromRevealed = false;
    this.resetAnimForMode();
    this.syncPredictQuestion();
    this.syncUI();
    const tips = {
      dissolve: '已切换到【溶解烧杯台】：试试投放硝酸钾、高锰酸钾、方糖或食盐，拖玻璃棒搅拌或开微观视角！',
      separate: '已切换到【混合物分离台】：勾选原料，按科学顺序用磁铁、清水、漏斗和酒精灯分离！',
      purifier: '已切换到【多层净水瓶】：组装滤层并通水测试，打开 🔍 水质笔可逐层测 NTU 浊度！',
      chromatography: '已切换到【纸层析色素分离台】：选择墨水点样并浸入展开剂，看单色墨点自动拆解成彩虹色带与 Rf 刻度！',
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
    if (st.chromInkId) this.lab.chromInkId = st.chromInkId;
    if (st.chromProgress !== undefined) this.lab.chromProgress = st.chromProgress;
    if (st.chromRunning !== undefined) this.lab.chromRunning = st.chromRunning;

    this.operatingTrail = [];
    this.chromRevealed = false;
    if (this.lab.substanceId === 'sugar') this.curveMode = 'salt_sugar';
    else if (this.lab.substanceId === 'kno3') this.curveMode = 'salt_kno3';

    this.resetAnimForMode();
    if (this.lab.mode === 'dissolve') {
      sound.playPourSplash();
      this.spawnDissolveBurst(this.lab.substanceId);
      if (preset.id === 'kno3_crystal') {
        this.toggleMicroscope(true);
      }
    } else if (this.lab.mode === 'purifier' && this.lab.testedPurify) {
      sound.playFilterDrip();
      this.anim.purifyRunning = true;
      this.anim.purifyProgress = 0.05;
      this.anim.cupFill = 0;
    } else if (this.lab.mode === 'chromatography') {
      sound.playPourSplash();
    }
    this.syncPredictQuestion();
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
    this.anim.coolingPulse = 0;
    this.anim.coolingSnow = [];
    if (this.lab.mode === 'dissolve' && this.lab.spoons > 0) {
      this.spawnDissolveBurst(this.lab.substanceId);
      this.recordOperatingPoint();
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

  recordOperatingPoint() {
    if (this.lab.mode !== 'dissolve') return;
    const d = computeLabSnapshot(this.lab).dissolve;
    const pt = { x: this.lab.tempC, y: d.addedGrams };
    const last = this.operatingTrail[this.operatingTrail.length - 1];
    if (!last || last.x !== pt.x || last.y !== pt.y) {
      this.operatingTrail.push(pt);
      if (this.operatingTrail.length > 24) {
        this.operatingTrail.shift();
      }
    }
  }

  selectSubstance(subId) {
    if (!SUBSTANCES[subId]) return;
    sound.playPourSplash();
    const switching = this.lab.substanceId !== subId;
    this.lab.substanceId = subId;
    if (switching || this.lab.spoons === 0) {
      this.lab.spoons = subId === 'kno3' && this.lab.tempC >= 60 ? 10 : 1;
    }
    if (!this.lab.testedSubstances.includes(subId)) {
      this.lab.testedSubstances.push(subId);
    }
    this.lab.maxSpoonsBySubstance[subId] = Math.max(
      Number(this.lab.maxSpoonsBySubstance[subId]) || 0,
      this.lab.spoons,
    );
    if (subId === 'sugar') this.curveMode = 'salt_sugar';
    else if (subId === 'kno3') this.curveMode = 'salt_kno3';

    this.operatingTrail = [];
    this.anim.dissolveProgress = 0;
    this.anim.pourSplash = 1;
    this.anim.coolingPulse = 0;
    this.anim.coolingSnow = [];
    this.anim.ribbonSeed = Math.random() * 20;
    this.particles = [];
    this.spawnDissolveBurst(subId);
    this.recordOperatingPoint();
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
    this.recordOperatingPoint();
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
    const prevTemp = this.lab.tempC;
    const next = clamp(Math.round(val / 5) * 5, 10, 90);
    if (next === prevTemp) return;
    this.lab.tempC = next;
    if (!silent) sound.playClick();

    const d = computeLabSnapshot(this.lab).dissolve;
    const coolResult = next < prevTemp && d.soluble && d.addedGrams > 0
      ? computeCoolingCrystals({
        soluteId: this.lab.substanceId,
        startTempC: prevTemp,
        endTempC: next,
        dissolvedGrams: d.addedGrams,
        waterMl: this.lab.waterMl,
      })
      : null;

    if (coolResult && coolResult.supersaturated && coolResult.precipitatedGrams > 0) {
      this.anim.coolingPulse = 1.6;
      this.spawnCoolingCrystalSnow(Math.min(34, 10 + Math.round(coolResult.precipitatedGrams * 0.6)));
      if (!silent) sound.playHint();
      if (this.isSandbox && this.lab.substanceId === 'kno3') {
        this.predictGate?.reveal('kno3_lots');
      }
    } else if (this.lab.spoons > 0) {
      this.anim.dissolveProgress = 0.08;
    }

    this.recordOperatingPoint();
    this.syncUI();

    if (coolResult && coolResult.supersaturated && coolResult.precipitatedGrams > 0) {
      const sub = SUBSTANCES[this.lab.substanceId];
      this.setFeedback(
        `❄️ 降温过饱和析晶！${sub.name}在 ${next}°C 溶解度降至 ${d.maxSolubleG} g/100mL，杯底析出 ${d.remainingUndissolvedG} g 闪亮晶体！`,
        'ok',
      );
    } else if (d.soluble) {
      this.setFeedback(
        `水温已调至 ${next}°C（${tempDescription(next)}），溶解速率变为 ${d.ratePerSec} g/s，溶解上限 ${d.maxSolubleG} g/100mL！`,
        '',
      );
    }
  }

  spawnCoolingCrystalSnow(count = 20) {
    for (let i = 0; i < count; i++) {
      this.anim.coolingSnow.push({
        x: BEAKER.x + 22 + Math.random() * (BEAKER.w - 44),
        y: BEAKER.waterTopY + 14 + Math.random() * 80,
        vy: 18 + Math.random() * 28,
        vx: (Math.random() - 0.5) * 14,
        rot: Math.random() * Math.PI,
        size: 3 + Math.random() * 3.5,
        life: 0,
        maxLife: 2.2 + Math.random() * 1.4,
      });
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

    if (this.isSandbox && toolId === 'filter' && res.state.salt && res.state.water) {
      this.predictGate?.reveal('salt_high_tds');
    }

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
      if (this.isSandbox) this.predictGate?.reveal('ntu_and_tds');
    }
    this.setFeedback(`💧 过滤测试完成（清澈度 ${p.clarityPct}%）：${p.diagnosis}`, tone);
  }

  selectChromInk(inkId) {
    if (!CHROMATOGRAPHY_INKS[inkId]) return;
    this.lab.chromInkId = inkId;
    this.lab.chromProgress = 0;
    this.lab.chromRunning = false;
    this.chromRevealed = false;
    this.syncUI();
    const ink = CHROMATOGRAPHY_INKS[inkId];
    this.setFeedback(`已点样「${ink.emoji} ${ink.name}」：${ink.desc}，点击“浸入展开剂开始层析”！`, '');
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
      this.predictGate?.reveal();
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

  // ================= 探针采样、溶解度曲线与记录本 =================

  sampleProbeAt(nx, ny) {
    const cx = nx * W;
    const cy = ny * H;
    const mode = this.lab.mode;

    if (mode === 'dissolve') {
      const inLiq = cx >= BEAKER.x + 4 && cx <= BEAKER.x + BEAKER.w - 4
        && cy >= BEAKER.waterTopY - 4 && cy <= BEAKER.waterBottomY + 4;
      if (!inLiq) {
        return { valueText: '空气 · 待测', subText: '拖入烧杯液面或杯底实时检测', accent: '#94a3b8' };
      }
      const d = computeLabSnapshot(this.lab).dissolve;
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      let zone = 'liquid';
      if (sub.id === 'oil' && d.addedGrams > 0 && cy <= BEAKER.waterTopY + Math.min(34, 14 + this.lab.spoons * 4)) {
        zone = 'oilLayer';
      } else if (cy >= BEAKER.waterBottomY - 34 && (d.hasBottomCrystals || sub.id === 'sand')) {
        zone = 'sediment';
      }
      const q = computeWaterQualityMetrics({
        mode: 'dissolve',
        zone,
        substanceId: this.lab.substanceId,
        tempC: this.lab.tempC,
        addedGrams: d.addedGrams,
        dissolvedG: d.dissolvedG,
        waterMl: this.lab.waterMl,
      });
      return {
        valueText: `TDS ${q.tdsPpm} ppm · ${q.turbidityNtu} NTU`,
        subText: `${q.zoneLabel} | 浓度 ${q.concentrationPct}% · ${q.rating}`,
        accent: q.accent,
      };
    }

    if (mode === 'purifier') {
      const bottleCx = 248;
      const bottleHalf = 74;
      const layers = this.lab.purifierLayers;
      let zone = 'air';
      let stageIndex = null;

      if (cx >= bottleCx - bottleHalf && cx <= bottleCx + bottleHalf && cy >= 56 && cy < 94) {
        zone = 'rawTop';
      } else if (cx >= bottleCx - bottleHalf && cx <= bottleCx + bottleHalf && cy >= 94 && cy <= 252 && layers.length > 0) {
        zone = 'layer';
        stageIndex = clamp(Math.floor(((cy - 94) / 158) * layers.length), 0, layers.length - 1);
      } else if (cx >= bottleCx - 50 && cx <= bottleCx + 50 && cy >= 254 && cy <= 328) {
        zone = 'outlet';
      }

      if (zone === 'air') {
        return { valueText: '空气 · 待测', subText: '拖入顶层污水/各滤层/底部出水杯', accent: '#94a3b8' };
      }

      const q = computeWaterQualityMetrics({
        mode: 'purifier',
        zone,
        stageIndex,
        purifierLayers: layers,
        purifierWaterType: this.lab.purifierWaterType,
        testedPurify: this.lab.testedPurify,
      });
      return {
        valueText: `TDS ${q.tdsPpm} ppm · ${q.turbidityNtu} NTU`,
        subText: `${q.zoneLabel} · 评级：${q.rating}`,
        accent: q.accent,
      };
    }

    if (mode === 'separate') {
      const inVessel = cx >= 130 && cx <= 350 && cy >= 110 && cy <= 320;
      if (!inVessel) {
        return { valueText: '空气 · 待测', subText: '拖入烧杯或滤液杯中测 TDS/浊度', accent: '#94a3b8' };
      }
      const q = computeWaterQualityMetrics({
        mode: 'separate',
        zone: 'liquid',
        mixture: this.lab.mixture,
      });
      return {
        valueText: `TDS ${q.tdsPpm} ppm · ${q.turbidityNtu} NTU`,
        subText: `${q.zoneLabel} | 浓度 ${q.concentrationPct}% · ${q.rating}`,
        accent: q.accent,
      };
    }

    // chromatography 模式
    const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
    const inSolvent = cx >= CHROM.tankX && cx <= CHROM.tankX + CHROM.tankW && cy >= CHROM.solventTopY && cy <= CHROM.tankY + CHROM.tankH;
    if (inSolvent) {
      const q = computeWaterQualityMetrics({ mode: 'chromatography', zone: 'solvent' });
      return {
        valueText: `TDS ${q.tdsPpm} ppm · ${q.turbidityNtu} NTU`,
        subText: `展开剂液池 · ${q.rating}`,
        accent: q.accent,
      };
    }
    const inStrip = cx >= CHROM.stripX - 18 && cx <= CHROM.stripX + CHROM.stripW + 18 && cy >= CHROM.stripTopY && cy <= CHROM.baselineY + 10;
    if (inStrip) {
      const heightNorm = clamp((CHROM.baselineY - cy) / CHROM.travelH, 0, 1);
      const heightMm = Number((heightNorm * 100).toFixed(1));
      let nearest = null;
      let bestDist = 0.085;
      for (const b of chrom.bands) {
        const dist = Math.abs(heightNorm - b.positionNorm);
        if (dist < bestDist && chrom.progress >= 0.08) {
          bestDist = dist;
          nearest = b;
        }
      }
      if (nearest) {
        return {
          valueText: `${nearest.name} · Rf = ${nearest.measuredRf.toFixed(2)}`,
          subText: `爬升 ${nearest.distanceMm} mm / 前沿 ${chrom.solventFrontMm} mm`,
          accent: nearest.color,
        };
      }
      const localRf = chrom.solventFrontMm >= 1 ? Math.min(1, heightMm / chrom.solventFrontMm) : 0;
      return {
        valueText: `高度 ${heightMm} mm · Rf ${localRf.toFixed(2)}`,
        subText: `溶剂前沿 ${chrom.solventFrontMm} mm · 移至色带可识色`,
        accent: '#38bdf8',
      };
    }
    return { valueText: '空气 · 待测', subText: '拖至滤纸条读 Rf 值，或入展开剂测水质', accent: '#94a3b8' };
  }

  updateSolubilityChart() {
    if (!this.solubilityChart) return;
    const saltPts = computeSolubilityCurvePoints('salt', 5);
    const kno3Pts = computeSolubilityCurvePoints('kno3', 5);
    const sugarPts = computeSolubilityCurvePoints('sugar', 5);
    const d = computeLabSnapshot(this.lab).dissolve;

    const opPts = this.lab.mode === 'dissolve'
      ? (this.operatingTrail.length > 0 ? this.operatingTrail : [{ x: this.lab.tempC, y: d.addedGrams }])
      : [{ x: 20, y: 36 }];

    let maxY = 260;
    if (this.curveMode === 'salt_kno3') {
      maxY = Math.max(260, Math.ceil((d.addedGrams + 30) / 20) * 20);
      this.solubilityChart.setBounds([0, 100], [0, maxY]);
      this.solubilityChart.setSeriesData('salt', saltPts);
      this.solubilityChart.setSeriesData('kno3', kno3Pts);
      this.solubilityChart.setSeriesData('sugar', []);
      this.solubilityChart.setSeriesData('operating', opPts);
    } else if (this.curveMode === 'salt_sugar') {
      maxY = 480;
      this.solubilityChart.setBounds([0, 100], [0, maxY]);
      this.solubilityChart.setSeriesData('salt', saltPts);
      this.solubilityChart.setSeriesData('kno3', []);
      this.solubilityChart.setSeriesData('sugar', sugarPts);
      this.solubilityChart.setSeriesData('operating', opPts);
    } else {
      maxY = 480;
      this.solubilityChart.setBounds([0, 100], [0, maxY]);
      this.solubilityChart.setSeriesData('salt', saltPts);
      this.solubilityChart.setSeriesData('kno3', kno3Pts);
      this.solubilityChart.setSeriesData('sugar', sugarPts);
      this.solubilityChart.setSeriesData('operating', opPts);
    }

    // 更新过饱和区域诊断条
    if (this.elSolubilityZoneBanner) {
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      if (this.lab.mode !== 'dissolve') {
        this.elSolubilityZoneBanner.className = 'solubility-zone-banner';
        this.elSolubilityZoneBanner.textContent = '📊 曲线对照：食盐 NaCl 曲线平缓适合蒸发结晶；硝酸钾 KNO₃ 曲线陡峭适合冷却结晶。';
      } else if (!d.soluble) {
        this.elSolubilityZoneBanner.className = 'solubility-zone-banner insoluble';
        this.elSolubilityZoneBanner.textContent = `🚫 ${sub.emoji} ${sub.name} 不溶于水（溶解度 = 0 g/100mL），不会溶解在水中。`;
      } else if (d.hasBottomCrystals) {
        this.elSolubilityZoneBanner.className = 'solubility-zone-banner supersat';
        this.elSolubilityZoneBanner.textContent = `❄️ 过饱和析晶区！当前 (${this.lab.tempC}°C, ${d.addedGrams} g) 超过上限 ${d.maxSolubleG} g/100mL，杯底析出 ${d.remainingUndissolvedG} g 晶体！`;
      } else {
        const roomLeft = Number((d.maxSolubleG - d.dissolvedG).toFixed(1));
        this.elSolubilityZoneBanner.className = 'solubility-zone-banner';
        this.elSolubilityZoneBanner.textContent = `🟢 未饱和区：当前 ${sub.name} (${this.lab.tempC}°C, ${d.addedGrams} g) 位于曲线下方，还可再溶解 ${roomLeft} g。`;
      }
    }
  }

  captureNotebookSample() {
    const snap = computeLabSnapshot(this.lab);
    if (this.lab.mode === 'dissolve') {
      const d = snap.dissolve;
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      const q = computeWaterQualityMetrics({
        mode: 'dissolve',
        zone: 'liquid',
        substanceId: this.lab.substanceId,
        tempC: this.lab.tempC,
        addedGrams: d.addedGrams,
        dissolvedG: d.dissolvedG,
        waterMl: this.lab.waterMl,
      });
      return {
        setup: `${sub.emoji}${sub.name}`,
        temp: this.lab.tempC,
        amount: d.soluble ? `${d.dissolvedG}/${d.addedGrams}g` : `0/${d.addedGrams}g`,
        quality: `${q.tdsPpm}ppm / ${q.turbidityNtu}NTU`,
        state: d.hasBottomCrystals ? `过饱和析晶 ${d.remainingUndissolvedG}g` : (d.soluble ? `${q.rating}·未饱和` : q.rating),
      };
    }
    if (this.lab.mode === 'purifier') {
      const p = snap.purifier;
      const q = computeWaterQualityMetrics({
        mode: 'purifier',
        zone: 'outlet',
        purifierLayers: this.lab.purifierLayers,
        purifierWaterType: this.lab.purifierWaterType,
        testedPurify: this.lab.testedPurify,
      });
      return {
        setup: `净水(${p.layers.length}层)`,
        temp: 20,
        amount: `清澈 ${p.clarityPct}%`,
        quality: `${q.tdsPpm}ppm / ${q.turbidityNtu}NTU`,
        state: `${q.rating}${p.odorRemoved ? '·除味' : '·未除味'}`,
      };
    }
    if (this.lab.mode === 'separate') {
      const m = snap.mixture;
      const q = computeWaterQualityMetrics({ mode: 'separate', zone: 'liquid', mixture: m });
      const rec = [m.recovered.iron && '铁', m.recovered.sand && '沙', m.recovered.salt && '盐'].filter(Boolean).join('+');
      return {
        setup: `分离(${m.steps.length}步)`,
        temp: m.steps.includes('evaporate') ? 100 : 20,
        amount: rec ? `已收:${rec}` : '分离中',
        quality: `${q.tdsPpm}ppm / ${q.turbidityNtu}NTU`,
        state: q.zoneLabel,
      };
    }
    const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
    const topBand = chrom.bands[0];
    return {
      setup: `层析·${chrom.inkName}`,
      temp: 20,
      amount: `前沿 ${chrom.solventFrontMm}mm`,
      quality: `${chrom.bands.length}色带`,
      state: topBand ? `顶带${topBand.name} Rf=${topBand.measuredRf.toFixed(2)}` : '待展开',
    };
  }

  buildNotebookSummary(rows) {
    if (!rows.length) return '暂未记录实验数据，先点击「＋ 记录本组溶液数据」采集多组温度或滤层数据吧！';
    const pinned = rows.find((r) => r._pinned);
    const pinNote = pinned ? `对比基准 A 组为【${pinned.setup} · ${pinned.temp}℃ · ${pinned.quality}】。` : '';
    return `共记录 ${rows.length} 组化学与水质实验数据。${pinNote}通过对比水温与溶解上限、TDS 与浊度 NTU，可以清晰区分真溶液、悬浊液、过饱和析晶以及多级过滤净水的定量规律。`;
  }

  renderGuideScienceCards() {
    if (!this.elGuideScienceList) return;
    const unlocked = LEVELS.filter((lv) => Number(this.progress[lv.id]) > 0);
    this.workbench?.setGuideBadge(unlocked.length);
    this.elGuideScienceList.innerHTML = '';
    if (unlocked.length === 0) {
      this.elGuideScienceList.innerHTML = '<div class="guide-empty">完成任意关卡后，对应的科学原理卡将自动收录在这里，随时复盘对比！</div>';
      return;
    }
    for (const lv of unlocked) {
      const card = document.createElement('div');
      card.className = 'guide-sci-item';
      card.innerHTML = `
        <strong>第${lv.id}关 · ${lv.scienceCard.title}</strong>
        <p>${lv.scienceCard.body}</p>
        <code>${lv.scienceCard.formula}</code>
      `;
      this.elGuideScienceList.appendChild(card);
    }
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
      const benchNames = {
        dissolve: '溶解烧杯台',
        separate: '混合物分离台',
        purifier: '多层净水瓶',
        chromatography: '纸层析色素分离台',
      };
      this.elSandboxBenchVal.textContent = benchNames[mode] || '溶解烧杯台';
      this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bench === mode);
      });
    }

    // 画布顶部互动提示与微观视角按钮显隐
    this.elMicroToggle.hidden = mode !== 'dissolve';
    if (this.elDragHint) {
      if (mode === 'dissolve') {
        this.elDragHint.hidden = false;
        this.elDragHint.textContent = '✋ 可在烧杯内左右拖动玻璃棒直接搅拌';
      } else if (mode === 'purifier') {
        this.elDragHint.hidden = false;
        this.elDragHint.textContent = '🔍 开启下方水质笔，可逐层测出浊度 NTU 下降';
      } else if (mode === 'chromatography') {
        this.elDragHint.hidden = false;
        this.elDragHint.textContent = '📏 开启探针沿滤纸条拖动，读取各色带 Rf 值';
      } else {
        this.elDragHint.hidden = true;
      }
    }

    // 2. 控制组显隐
    const showDissolve = mode === 'dissolve';
    const showSeparate = mode === 'separate';
    const showPurifier = mode === 'purifier';
    const showChrom = mode === 'chromatography';

    this.elCtrlSubstances.hidden = !(showDissolve && (this.isSandbox || controls.has('substanceTray')));
    this.elCtrlSpoons.hidden = !(showDissolve && (this.isSandbox || controls.has('spoonAdder')));
    this.elCtrlTemp.hidden = !(showDissolve && (this.isSandbox || controls.has('tempSlider')));
    this.elCoolingQuickRow.hidden = !(showDissolve && this.isSandbox);
    this.elCtrlAccelerate.hidden = !(showDissolve && (this.isSandbox || controls.has('stirToggle') || controls.has('crushToggle')));

    this.elCtrlSepMix.hidden = !(showSeparate && this.isSandbox);
    this.elCtrlSepTools.hidden = !(showSeparate && (this.isSandbox || controls.has('separateTools')));

    this.elCtrlPurifier.hidden = !(showPurifier && (this.isSandbox || controls.has('purifierBuilder')));
    this.elPurifierWaterRow.hidden = !(showPurifier && this.isSandbox);

    this.elCtrlChrom.hidden = !showChrom;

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

    if (!this.elCtrlChrom.hidden) {
      this.syncChromControls();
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

    // 同步曲线模式按钮激活态
    this.elCurveModeGroup.querySelectorAll('[data-curve-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.curveMode === this.curveMode);
    });

    // 4. 更新舞台 OLED 仪表条、状态徽章、溶解度曲线与探针
    this.syncOledBar(snap);
    this.syncStageBadges(snap);
    this.updateSolubilityChart();
    if (this.probe?.isEnabled()) {
      this.probe.refresh();
    }
  }

  syncChromControls() {
    const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
    this.elChromFrontVal.textContent = `前沿 ${chrom.solventFrontMm.toFixed(1)} mm`;
    this.elChromInkGrid.querySelectorAll('[data-ink]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ink === this.lab.chromInkId);
    });
    this.elChromStartBtn.textContent = this.lab.chromRunning
      ? '⏸ 暂停层析攀升'
      : (this.lab.chromProgress >= 0.99 ? '🔁 重新展开新纸条' : '💧 浸入展开剂开始层析');

    this.elChromBandList.innerHTML = '';
    for (const b of chrom.bands) {
      const row = document.createElement('div');
      row.className = 'chrom-band-row';
      row.innerHTML = `
        <span class="chrom-band-left">
          <span class="chrom-swatch" style="background:${b.color}"></span>
          <span>${b.name}</span>
        </span>
        <span class="chrom-rf-val">${b.distanceMm.toFixed(1)} mm · Rf ${chrom.progress >= 0.04 ? b.measuredRf.toFixed(2) : '--'}</span>
      `;
      this.elChromBandList.appendChild(row);
    }
  }

  syncOledBar(snap) {
    const mode = this.lab.mode;
    const setTile = (idx, k, v, cls) => {
      this.elOledK[idx].textContent = k;
      this.elOledV[idx].textContent = v;
      this.elOledV[idx].className = `oled-v ${cls}`;
    };

    if (mode === 'dissolve') {
      const d = snap.dissolve;
      const q = computeWaterQualityMetrics({
        mode: 'dissolve',
        zone: 'liquid',
        substanceId: this.lab.substanceId,
        tempC: this.lab.tempC,
        addedGrams: d.addedGrams,
        dissolvedG: d.dissolvedG,
        waterMl: this.lab.waterMl,
      });
      setTile(0, '🌡️ 水温', `${d.tempC.toFixed(1)} ℃`, d.tempC >= 55 ? 'orange' : 'amber');
      setTile(1, '⚖️ 已溶质量', `${d.dissolvedG.toFixed(1)} g`, d.hasBottomCrystals ? 'orange' : 'cyan');
      setTile(2, '📈 溶解上限', d.soluble ? `${d.maxSolubleG.toFixed(1)} g/100mL` : '0.0 g/100mL', 'teal');
      setTile(3, '💧 TDS', `${q.tdsPpm} ppm`, q.tdsPpm > 1000 ? 'purple' : 'blue');
      setTile(4, '🌫️ 浊度', `${q.turbidityNtu.toFixed(1)} NTU`, q.turbidityNtu >= 60 ? 'red' : (q.turbidityNtu >= 12 ? 'amber' : 'green'));
    } else if (mode === 'purifier') {
      const p = snap.purifier;
      const q = computeWaterQualityMetrics({
        mode: 'purifier',
        zone: this.lab.testedPurify ? 'outlet' : 'rawTop',
        purifierLayers: this.lab.purifierLayers,
        purifierWaterType: this.lab.purifierWaterType,
        testedPurify: this.lab.testedPurify,
      });
      setTile(0, '🌡️ 水温', '20.0 ℃', 'amber');
      setTile(1, '✨ 清澈度', `${this.lab.testedPurify ? p.clarityPct : 0}%`, p.clarityPct >= 95 ? 'green' : 'cyan');
      setTile(2, '🪨 泥沙拦截', `${this.lab.testedPurify ? p.mudRemovedPct : 0}%`, 'teal');
      setTile(3, '💧 出水 TDS', `${q.tdsPpm} ppm`, 'blue');
      setTile(4, '🌫️ 出水浊度', `${q.turbidityNtu.toFixed(1)} NTU`, q.turbidityNtu >= 60 ? 'red' : (q.turbidityNtu >= 12 ? 'amber' : 'green'));
    } else if (mode === 'separate') {
      const m = snap.mixture;
      const q = computeWaterQualityMetrics({ mode: 'separate', zone: 'liquid', mixture: m });
      const rec = [m.recovered.iron, m.recovered.sand, m.recovered.salt].filter(Boolean).length;
      setTile(0, '🌡️ 装置温度', m.steps.includes('evaporate') ? '100.0 ℃' : '20.0 ℃', m.steps.includes('evaporate') ? 'orange' : 'amber');
      setTile(1, '🏺 已分离', `${rec} / 3 种`, 'cyan');
      setTile(2, '🧪 盐浓度', `${q.concentrationPct.toFixed(1)} %`, 'teal');
      setTile(3, '💧 TDS', `${q.tdsPpm} ppm`, q.tdsPpm > 1000 ? 'purple' : 'blue');
      setTile(4, '🌫️ 浊度', `${q.turbidityNtu.toFixed(1)} NTU`, q.turbidityNtu >= 60 ? 'red' : 'green');
    } else {
      const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
      const top = chrom.bands[0];
      setTile(0, '🌡️ 室温', '20.0 ℃', 'amber');
      setTile(1, '📏 溶剂前沿', `${chrom.solventFrontMm.toFixed(1)} mm`, 'cyan');
      setTile(2, '🌈 分离色带', `${chrom.bands.length} 条`, 'purple');
      setTile(3, '🎯 最高 Rf', chrom.progress >= 0.04 && top ? top.measuredRf.toFixed(2) : '--', 'teal');
      setTile(4, '💧 展开剂浊度', '0.6 NTU', 'green');
    }
  }

  syncStageBadges(snap) {
    const mode = this.lab.mode;
    if (mode === 'dissolve') {
      const d = snap.dissolve;
      const sub = SUBSTANCES[this.lab.substanceId] || SUBSTANCES.salt;
      this.elBadgePrimary.textContent = d.addedGrams > 0 ? `${sub.emoji} ${d.appearanceLabel}` : '💧 纯净清水';
      this.elBadgePrimary.className = `status-pill ${d.addedGrams === 0 ? 'state-info' : (d.soluble ? (d.hasBottomCrystals ? 'state-warn' : 'state-ok') : 'state-warn')}`;
      this.elBadgeSecondary.textContent = `🌡️ ${d.tempC}°C · ${d.stirring || this.stirDrag.energy > 0.1 ? '搅拌中' : '静置'}`;
      this.elBadgeTertiary.textContent = d.soluble && d.addedGrams > 0
        ? `⚡ ${d.dissolveSeconds} 秒溶完`
        : (d.addedGrams > 0 ? '🚫 不会溶解' : '💧 100 mL 水');

      if (this.isSandbox) {
        this.elTeleK1.textContent = '溶解速率';
        this.elTeleV1.textContent = d.soluble ? `${d.ratePerSec} g/s` : '0 g/s（不溶）';
        this.elTeleK2.textContent = '预计溶完';
        this.elTeleV2.textContent = d.soluble && d.addedGrams > 0 ? `${d.dissolveSeconds} 秒` : (d.soluble ? '0 秒' : '无法溶解');
        this.elTeleK3.textContent = '溶解度上限';
        this.elTeleV3.textContent = d.soluble ? `${d.maxSolubleG} g/100mL` : '0 g';
        this.elTeleK4.textContent = '杯底析出晶体';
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
    } else if (mode === 'purifier') {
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
    } else {
      const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
      this.elBadgePrimary.textContent = `${chrom.inkEmoji} ${chrom.inkName}`;
      this.elBadgePrimary.className = `status-pill ${chrom.separated ? 'state-ok' : 'state-violet'}`;
      this.elBadgeSecondary.textContent = `📏 前沿 ${chrom.solventFrontMm.toFixed(1)} mm`;
      this.elBadgeTertiary.textContent = chrom.separated ? `🌈 已分离 ${chrom.bands.length} 条色带` : '💧 等待展开剂毛细爬升';

      if (this.isSandbox) {
        this.elTeleK1.textContent = '点样色素';
        this.elTeleV1.textContent = chrom.inkName;
        this.elTeleK2.textContent = '溶剂前沿';
        this.elTeleV2.textContent = `${chrom.solventFrontMm.toFixed(1)} mm`;
        this.elTeleK3.textContent = '分离色带数';
        this.elTeleV3.textContent = `${chrom.bands.length} 种色素`;
        this.elTeleK4.textContent = '最高 Rf 色带';
        this.elTeleV4.textContent = chrom.progress >= 0.04 ? `${chrom.bands[0].name} (${chrom.bands[0].rf})` : '未开始';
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
      const rawDt = Math.min(0.05, (ts - this.lastFrame) / 1000);
      this.lastFrame = ts;
      const dt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (dt > 0) {
        this.update(dt, false);
      }
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt, isManualStep = false) {
    const speedMult = this.reducedMotion && !isManualStep ? 0.35 : 1;
    const effDt = dt * speedMult;
    this.time += effDt;

    // 衰减手动拖拽搅拌能量
    if (!this.stirDrag.active) {
      this.stirDrag.energy = Math.max(0, this.stirDrag.energy - dt * 1.4);
    }

    // 溶解场景动画推进
    if (this.lab.mode === 'dissolve') {
      const d = computeLabSnapshot(this.lab).dissolve;
      const manualBoost = 1 + this.stirDrag.energy * 1.5;
      if (this.lab.spoons > 0) {
        if (d.soluble) {
          const animDuration = clamp(d.dissolveSeconds * 0.28, 0.45, 4.5);
          this.anim.dissolveProgress = Math.min(1, this.anim.dissolveProgress + (effDt * manualBoost) / animDuration);
        } else {
          this.anim.dissolveProgress = Math.min(1, this.anim.dissolveProgress + effDt * 0.65);
        }
      } else {
        this.anim.dissolveProgress = 0;
      }
      if ((this.lab.stirring || this.stirDrag.energy > 0.08) && !this.reducedMotion) {
        this.anim.stirAngle += effDt * (this.lab.stirring ? 7.2 : 4.2 * this.stirDrag.energy);
      }
      this.anim.pourSplash = Math.max(0, this.anim.pourSplash - effDt * 1.8);
      this.anim.crushPulse = Math.max(0, this.anim.crushPulse - effDt * 2.2);
      this.anim.coolingPulse = Math.max(0, this.anim.coolingPulse - effDt * 0.7);

      // 降温析晶飘雪粒子
      for (let i = this.anim.coolingSnow.length - 1; i >= 0; i--) {
        const c = this.anim.coolingSnow[i];
        c.life += effDt;
        c.x = clamp(c.x + c.vx * effDt + Math.sin(this.time * 4 + i) * 6 * effDt, BEAKER.x + 14, BEAKER.x + BEAKER.w - 14);
        c.y = Math.min(BEAKER.waterBottomY - 4, c.y + c.vy * effDt);
        c.rot += effDt * 2.2;
        if (c.life >= c.maxLife) {
          this.anim.coolingSnow.splice(i, 1);
        }
      }

      // 更新微观放大镜里的 H2O 分子与溶质离子运动
      if (this.showMicroscope) {
        this.updateMicroMolecules(effDt, d);
      }
    }

    // 分离场景仪器动画
    if (this.anim.sepTimer > 0) {
      this.anim.sepTimer = Math.max(0, this.anim.sepTimer - effDt);
      if (this.anim.sepTimer === 0) {
        this.anim.sepAction = null;
      }
    }

    // 净水场景渗流动画
    if (this.lab.mode === 'purifier' && this.anim.purifyRunning) {
      const p = evaluatePurifierLayers(this.lab.purifierLayers);
      const flowSpeed = p.clogged ? 0.24 : 0.48;
      this.anim.purifyProgress = Math.min(1, this.anim.purifyProgress + effDt * flowSpeed);
      if (this.anim.purifyProgress > 0.35) {
        this.anim.cupFill = Math.min(1, (this.anim.purifyProgress - 0.35) / 0.65);
      }
      if (this.anim.purifyProgress >= 1) {
        this.anim.purifyRunning = false;
      }
    }

    // 纸层析毛细攀升动画
    if (this.lab.mode === 'chromatography' && this.lab.chromRunning) {
      const prevProg = this.lab.chromProgress;
      this.lab.chromProgress = Math.min(1, this.lab.chromProgress + effDt * 0.14);
      if (Math.floor(this.lab.chromProgress * 40) !== Math.floor(prevProg * 40)) {
        const snap = computeLabSnapshot(this.lab);
        this.syncChromControls();
        this.syncOledBar(snap);
        this.syncStageBadges(snap);
      }
      if (!this.chromRevealed && this.lab.chromProgress >= 0.48) {
        this.chromRevealed = true;
        this.predictGate?.reveal('rainbow_bands');
      }
      if (this.lab.chromProgress >= 1) {
        this.lab.chromRunning = false;
        sound.playWin();
        const chrom = computeChromatographyBands(this.lab.chromInkId, 1);
        this.syncUI();
        this.setFeedback(
          `🌈 纸层析展开完成！「${chrom.inkName}」成功分离出 ${chrom.bands.length} 条鲜明色带，可拖动 🔍 探针核对每条色带的 Rf 值！`,
          'ok',
        );
      }
    }

    // 更新通用粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += effDt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'oil') {
        pt.y += pt.vy * effDt;
        if (pt.y > 168) pt.vy = -Math.abs(pt.vy) * 0.7;
        pt.y = Math.max(148, Math.min(190, pt.y));
        pt.x += Math.sin(this.time * 5 + i) * 14 * effDt;
      } else if (['sand', 'salt', 'sugar', 'kno3', 'bakingSoda', 'kmno4'].includes(pt.kind)) {
        const swirlForce = (this.lab.stirring ? 55 : 0) + this.stirDrag.energy * 48;
        pt.x += (pt.vx + (swirlForce > 0 ? Math.cos(this.time * 8 + i) * swirlForce : 0)) * effDt;
        pt.y += pt.vy * effDt;
        pt.x = clamp(pt.x, 245, 395);
        pt.y = Math.min(308, pt.y);
      } else {
        pt.x += pt.vx * effDt;
        pt.y += pt.vy * effDt;
      }
    }

    // 实时刷新探针读数（节流 ~12Hz）
    if (this.probe?.isEnabled()) {
      this.probeRefreshAccum += dt;
      if (this.probeRefreshAccum >= 0.08) {
        this.probeRefreshAccum = 0;
        this.probe.refresh();
      }
    }
  }

  updateMicroMolecules(dt, d) {
    const thermal = 0.55 + (this.lab.tempC / 90) * 1.9 + (this.lab.stirring ? 0.9 : 0) + this.stirDrag.energy * 0.8;
    const rLimit = 54;

    for (const m of this.micro.water) {
      m.x += m.vx * thermal * dt;
      m.y += m.vy * thermal * dt;
      m.rot += m.vrot * thermal * dt;
      const dist = Math.hypot(m.x, m.y);
      if (dist > rLimit) {
        const nx = m.x / dist;
        const ny = m.y / dist;
        m.x = nx * rLimit;
        m.y = ny * rLimit;
        const dot = m.vx * nx + m.vy * ny;
        m.vx -= 2 * dot * nx;
        m.vy -= 2 * dot * ny;
      }
    }

    // 溶质离子在溶解时向上飘散，在过饱和析晶时向下回归晶格
    const dissolveFrac = d.soluble && d.addedGrams > 0
      ? clamp((d.dissolvedG / Math.max(1, d.addedGrams)) * this.anim.dissolveProgress, 0, 1)
      : 0;
    const freeCount = Math.round(this.micro.ions.length * dissolveFrac);

    this.micro.ions.forEach((ion, idx) => {
      const latticeX = -32 + (idx % 8) * 9.2;
      const latticeY = 30 + Math.floor(idx / 8) * 10;
      if (idx < freeCount && d.soluble) {
        // 已水合解离的离子在液相中热运动
        ion.x += (ion.vx * thermal + Math.cos(this.time * 3 + ion.phase) * 14) * dt;
        ion.y += (ion.vy * thermal * 0.7 + Math.sin(this.time * 2.5 + ion.phase) * 12) * dt;
        const dist = Math.hypot(ion.x, ion.y);
        if (dist > 46) {
          ion.x *= 46 / dist;
          ion.y *= 46 / dist;
          ion.vx = -ion.vx;
          ion.vy = -ion.vy;
        }
        if (ion.y > 22) ion.vy = -Math.abs(ion.vy);
      } else {
        // 未溶或降温析晶：回归底部晶格排列
        const pull = this.anim.coolingPulse > 0 ? 4.2 : 2.8;
        ion.x = lerp(ion.x, latticeX, clamp(dt * pull, 0, 1));
        ion.y = lerp(ion.y, latticeY, clamp(dt * pull, 0, 1));
      }
    });
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    this.drawLabBackdrop(ctx);

    if (this.lab.mode === 'dissolve') {
      this.renderDissolveScene(ctx);
    } else if (this.lab.mode === 'separate') {
      this.renderSeparateScene(ctx);
    } else if (this.lab.mode === 'purifier') {
      this.renderPurifierScene(ctx);
    } else {
      this.renderChromatographyScene(ctx);
    }
  }

  drawLabBackdrop(ctx) {
    const wall = ctx.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, '#f1f6fc');
    wall.addColorStop(0.75, '#f8fafc');
    wall.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, W, H);

    // 淡雅实验室工程网格
    ctx.strokeStyle = 'rgba(23, 52, 92, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 32; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 316);
      ctx.stroke();
    }
    for (let y = 32; y < 316; y += 32) {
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

    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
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
    const bx = BEAKER.x;
    const by = BEAKER.y;
    const bw = BEAKER.w;
    const bh = BEAKER.h;
    const waterTopY = BEAKER.waterTopY;
    const waterBottomY = BEAKER.waterBottomY;
    const waterH = waterBottomY - waterTopY;
    const isStirringVisual = this.lab.stirring || this.stirDrag.active || this.stirDrag.energy > 0.08;

    // 桌底投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(bx + bw / 2, by + bh + 3, bw * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 烧杯内部剪切区
    ctx.save();
    roundRectPath(ctx, bx + 5, by + 5, bw - 10, bh - 10, 14);
    ctx.clip();

    // 水体底色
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
      } else if (sub.id === 'kno3') {
        topCol = 'rgba(165, 243, 252, 0.45)';
        botCol = 'rgba(14, 116, 144, 0.48)';
      }
    }

    const liqGrad = ctx.createLinearGradient(0, waterTopY, 0, waterBottomY);
    liqGrad.addColorStop(0, topCol);
    liqGrad.addColorStop(1, botCol);
    ctx.fillStyle = liqGrad;

    // 液面波纹（搅拌或手动拖拽时形成漩涡）
    ctx.beginPath();
    ctx.moveTo(bx, waterBottomY + 12);
    ctx.lineTo(bx, waterTopY);
    const segs = 24;
    for (let i = 0; i <= segs; i++) {
      const ratio = i / segs;
      const px = bx + ratio * bw;
      const vortexDip = isStirringVisual ? Math.sin(ratio * Math.PI) * (this.lab.stirring ? 10 : 8 * clamp(this.stirDrag.energy, 0.3, 1.2)) : 0;
      const wave = Math.sin(this.time * (isStirringVisual ? 9 : 3) + ratio * Math.PI * 3)
        * (isStirringVisual ? 3.5 : (1.5 + this.anim.pourSplash * 4));
      ctx.lineTo(px, waterTopY + vortexDip + wave);
    }
    ctx.lineTo(bx + bw, waterBottomY + 12);
    ctx.closePath();
    ctx.fill();

    // 高锰酸钾专属：流动紫红扩散丝带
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
          const swirl = isStirringVisual ? Math.sin(y * 0.08 + this.time * 10 + r) * 26 : Math.sin(y * 0.05 + this.time * 2.5 + r * 1.7) * 14;
          ctx.lineTo(rx + swirl, y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 食用油专属：漂浮油层
    if (d.addedGrams > 0 && sub.id === 'oil') {
      const oilH = Math.min(34, 14 + this.lab.spoons * 4);
      const oilGrad = ctx.createLinearGradient(0, waterTopY - 4, 0, waterTopY + oilH);
      oilGrad.addColorStop(0, 'rgba(253, 224, 71, 0.92)');
      oilGrad.addColorStop(1, 'rgba(217, 119, 6, 0.88)');
      ctx.fillStyle = oilGrad;
      ctx.fillRect(bx, waterTopY - 2, bw, oilH);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (let i = 0; i < 6; i++) {
        const ox = bx + 26 + i * 28 + Math.sin(this.time * 2 + i) * 3;
        ctx.beginPath();
        ctx.ellipse(ox, waterTopY + oilH * 0.45, 9, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 面粉专属：悬浊液漂浮白雾
    if (d.addedGrams > 0 && sub.id === 'flour') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      for (let i = 0; i < 42; i++) {
        const fx = bx + 16 + ((i * 37 + this.time * (isStirringVisual ? 60 : 12)) % (bw - 32));
        const fy = waterTopY + 14 + ((i * 29 + Math.sin(this.time * 1.8 + i) * 14 + 200) % (waterH - 22));
        ctx.beginPath();
        ctx.arc(fx, fy, 2.2 + (i % 3) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 细沙专属：沉底泥沙层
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

    // 可溶物质：溶解中固体 + 饱和/冷却析出闪亮晶体
    if (d.addedGrams > 0 && d.soluble) {
      if (prog < 0.96 && !d.hasBottomCrystals) {
        const shrink = 1 - prog;
        if (sub.id === 'sugar' && !this.lab.crushed) {
          const sz = Math.max(6, 28 * shrink);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.5;
          roundRectPath(ctx, bx + bw / 2 - sz / 2, waterBottomY - sz - 3, sz, sz, 4);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = sub.id === 'kmno4' ? 'rgba(88, 28, 135, 0.85)' : 'rgba(255, 255, 255, 0.88)';
          const n = Math.ceil(18 * shrink);
          for (let i = 0; i < n; i++) {
            const cx = bx + 52 + ((i * 23 + this.time * (isStirringVisual ? 80 : 8)) % (bw - 104));
            const cy = waterBottomY - 6 - (i * 9) % 26;
            ctx.fillRect(cx, cy, 3.5, 3.5);
          }
        }
      }

      // 饱和/降温析出晶体堆
      if (d.hasBottomCrystals) {
        const moundH = Math.min(44, 12 + d.remainingUndissolvedG * 0.95);
        ctx.fillStyle = sub.id === 'kmno4' ? '#581c87' : (sub.id === 'kno3' ? '#e0f2fe' : '#ffffff');
        ctx.beginPath();
        ctx.moveTo(bx + 18, waterBottomY + 4);
        ctx.quadraticCurveTo(bx + bw / 2, waterBottomY - moundH * 1.55, bx + bw - 18, waterBottomY + 4);
        ctx.closePath();
        ctx.fill();

        // 硝酸钾长针状晶体簇特效！
        if (sub.id === 'kno3') {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          const needles = Math.min(18, 6 + Math.floor(d.remainingUndissolvedG / 2.5));
          for (let n = 0; n < needles; n++) {
            const nx0 = bx + 32 + ((n * 19) % (bw - 64));
            const ny0 = waterBottomY - 2;
            const len = 10 + (n % 4) * 5 + Math.min(12, d.remainingUndissolvedG * 0.35);
            const ang = -Math.PI / 2 + ((n % 5) - 2) * 0.24;
            ctx.beginPath();
            ctx.moveTo(nx0, ny0);
            ctx.lineTo(nx0 + Math.cos(ang) * len, ny0 + Math.sin(ang) * len);
            ctx.stroke();
          }
        }

        // 晶体闪烁星光
        ctx.fillStyle = sub.id === 'kmno4' ? '#e9d5ff' : '#38bdf8';
        for (let i = 0; i < 18; i++) {
          const cx = bx + 34 + (i * 15) % (bw - 68);
          const cy = waterBottomY - 4 - (i * 5) % Math.max(6, Math.floor(moundH * 0.85));
          const sparkle = 2 + Math.sin(this.time * 6 + i) * 1.3;
          ctx.fillRect(cx, cy, sparkle, sparkle);
        }
      }
    }

    // 降温析晶飘落晶体雪花
    for (const c of this.anim.coolingSnow) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1;
      ctx.fillRect(-c.size / 2, -c.size / 2, c.size, c.size);
      ctx.strokeRect(-c.size / 2, -c.size / 2, c.size, c.size);
      ctx.restore();
    }

    // 玻璃棒与漩涡流线（支持开关自动搅拌 OR 手动左右拖动搅拌）
    if (isStirringVisual) {
      const rodOffsetX = this.stirDrag.active
        ? this.stirDrag.rodOffset
        : Math.sin(this.anim.stirAngle) * 34;
      const rodTopX = bx + bw / 2 + rodOffsetX * 0.6 + 18;
      const rodBotX = bx + bw / 2 + rodOffsetX;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rodTopX, by - 22);
      ctx.lineTo(rodBotX, waterBottomY - 12);
      ctx.stroke();

      ctx.strokeStyle = this.stirDrag.active ? 'rgba(245, 158, 11, 0.78)' : 'rgba(14, 116, 144, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 水中旋转漩涡圈
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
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

    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    roundRectPath(ctx, bx - 6, by - 4, bw + 12, 10, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    roundRectPath(ctx, bx + 12, by + 18, 10, bh - 36, 5);
    ctx.fill();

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
    this.drawThermometer(ctx, 444, 72, this.lab.tempC);
    this.drawMortarStation(ctx, 514, 210, sub, this.lab.crushed);

    // 4. 新功能①：微观晶体解离放大镜圆窗 (右上空白区 x:488..624, y:48..184)
    if (this.showMicroscope) {
      this.drawMicroscopeInset(ctx, 554, 118, 63, d, sub);
    }

    // 5. 科学现象漂浮标注
    if (this.showLabels && d.addedGrams > 0) {
      const tagText = this.stirDrag.active
        ? '✋ 正在直接搅拌烧杯！加快分子扩散'
        : (d.hasBottomCrystals
          ? `💎 过饱和析晶 · 杯底留存 ${d.remainingUndissolvedG} g 晶体`
          : (d.soluble ? `✨ ${d.appearanceLabel}` : `🔍 ${d.appearanceLabel}`));
      this.drawCalloutPill(ctx, bx + bw / 2, 46, tagText, d.soluble && !d.hasBottomCrystals ? '#0e7490' : '#c2410c');
    }
  }

  drawMicroscopeInset(ctx, cx, cy, r, d, sub) {
    ctx.save();
    // 从烧杯晶格区连到放大镜的虚线引线
    const srcX = BEAKER.x + BEAKER.w - 34;
    const srcY = BEAKER.waterBottomY - 22;
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(srcX, srcY);
    ctx.lineTo(cx - r * 0.78, cy + r * 0.56);
    ctx.moveTo(srcX, srcY - 12);
    ctx.lineTo(cx - r * 0.74, cy - r * 0.45);
    ctx.stroke();
    ctx.setLineDash([]);

    // 烧杯内取样光圈
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(srcX, srcY - 6, 9, 0, Math.PI * 2);
    ctx.stroke();

    // 外圈发光阴影与圆底
    ctx.shadowColor = 'rgba(15, 28, 46, 0.35)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#071426';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 圆形视场剪切
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
    ctx.clip();

    // 背景径向光晕与刻度同心圆
    const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    bg.addColorStop(0, '#0f294a');
    bg.addColorStop(1, '#050d1a');
    ctx.fillStyle = bg;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (const gr of [20, 40]) {
      ctx.beginPath();
      ctx.arc(cx, cy, gr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 1. 绘制水分子 H2O（红色氧原子 + 两个白色氢原子）
    for (const m of this.micro.water) {
      const mx = cx + m.x;
      const my = cy + m.y;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(m.rot);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(3.4, -2.5, 1.9, 0, Math.PI * 2);
      ctx.arc(3.4, 2.5, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. 绘制溶质微观结构
    if (d.addedGrams > 0) {
      if (sub.id === 'oil') {
        // 疏水油滴在顶部抱团排斥水分子
        ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 1.4;
        for (let i = 0; i < 6; i++) {
          const ox = cx - 32 + i * 13 + Math.sin(this.time * 2 + i) * 2;
          const oy = cy - 30 + (i % 2) * 7;
          ctx.beginPath();
          ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (!d.soluble) {
        // 细沙 / 面粉：完整大团簇不解离
        ctx.fillStyle = sub.id === 'sand' ? '#d97706' : '#fef3c7';
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 8; i++) {
          const sx = cx - 28 + (i % 4) * 18;
          const sy = cy + 20 + Math.floor(i / 4) * 14;
          ctx.beginPath();
          ctx.arc(sx, sy, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // 可溶晶体解离与水合壳 / 降温重新结晶
        const isMolecular = sub.id === 'sugar';
        const posCol = sub.id === 'kmno4' ? '#c084fc' : (sub.id === 'kno3' ? '#38bdf8' : '#818cf8');
        const negCol = sub.id === 'kmno4' ? '#9333ea' : (sub.id === 'kno3' ? '#fbbf24' : '#34d399');

        for (const ion of this.micro.ions) {
          const ix = cx + ion.x;
          const iy = cy + ion.y;
          const isFree = ion.y < 22;

          // 若离子已游离于水中，画一圈淡青色水合壳光环
          if (isFree) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(ix, iy, isMolecular ? 7.5 : 6.2, 0, Math.PI * 2);
            ctx.stroke();
          }

          if (isMolecular) {
            // 蔗糖六边形分子
            ctx.fillStyle = '#fde68a';
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (k / 6) * Math.PI * 2;
              const px = ix + Math.cos(a) * 4.5;
              const py = iy + Math.sin(a) * 4.5;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillStyle = ion.charge === '+' ? posCol : negCol;
            ctx.beginPath();
            ctx.arc(ix, iy, ion.charge === '+' ? 3.8 : 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#071426';
            ctx.font = '900 7px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(ion.charge, ix, iy + 2.5);
          }
        }
      }
    }

    // 底部状态微标签（短文本确保在圆弦内完整显示不裁切）
    ctx.fillStyle = 'rgba(7, 13, 24, 0.82)';
    ctx.fillRect(cx - r, cy + r - 19, r * 2, 19);
    ctx.fillStyle = d.hasBottomCrystals ? '#fbbf24' : '#7dd3fc';
    ctx.font = '800 9.5px sans-serif';
    ctx.textAlign = 'center';
    const microNote = d.addedGrams === 0
      ? 'H₂O 热运动'
      : (d.hasBottomCrystals
        ? '过饱和析晶'
        : (d.soluble ? '水合解离中' : '颗粒不解离'));
    ctx.fillText(microNote, cx, cy + r - 7);

    ctx.restore(); // 结束圆形剪切

    // 显微镜金属边框
    ctx.strokeStyle = d.hasBottomCrystals ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // 顶部徽章
    roundRectPath(ctx, cx - 50, cy - r - 15, 100, 18, 9);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '800 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔬 微观视角 ×10⁷', cx, cy - r - 3);

    // 底部微图例
    const ionTag = sub.id === 'sugar' ? '⬡ 蔗糖' : (sub.id === 'kno3' ? '🔵K⁺ 🟡NO₃⁻' : '🟣Na⁺ 🟢Cl⁻');
    ctx.fillStyle = '#0f1c2e';
    ctx.font = '700 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🔴⚪ H₂O  ${d.soluble ? ionTag : '🟤不溶团簇'}`, cx, cy + r + 13);
    ctx.restore();
  }

  drawDissolveHud(ctx, d, sub) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 18, 66, 174, 236, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📊 溶解监测仪', 30, 89);

    ctx.fillStyle = '#2c415c';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`物质：${sub.emoji} ${sub.name}`, 30, 114);
    ctx.fillText(`投放：${d.addedGrams} g（${this.lab.spoons} 勺）`, 30, 136);
    ctx.fillText(`速率：${d.soluble ? `${d.ratePerSec} g/s` : '0（不溶解）'}`, 30, 158);
    ctx.fillText(`用时：${d.soluble && d.addedGrams > 0 ? `${d.dissolveSeconds} 秒` : (d.soluble ? '--' : '无法溶解')}`, 30, 180);

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(d.soluble ? `溶解度饱和条 (上限 ${d.maxSolubleG}g)` : '溶解度：不溶于水', 30, 206);

    roundRectPath(ctx, 30, 214, 150, 12, 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();

    const fillW = d.soluble ? Math.round((d.saturationPct / 100) * 150) : 0;
    if (fillW > 0) {
      roundRectPath(ctx, 30, 214, fillW, 12, 6);
      ctx.fillStyle = d.hasBottomCrystals ? '#ea580c' : '#0284c7';
      ctx.fill();
    }

    const tags = [
      { on: this.lab.tempC >= 55, label: '🔥 热水' },
      { on: this.lab.stirring || this.stirDrag.energy > 0.1, label: '🌀 搅拌' },
      { on: this.lab.crushed, label: '🥣 碾碎' },
    ];
    tags.forEach((tg, i) => {
      const tx = 30 + i * 51;
      roundRectPath(ctx, tx, 240, 47, 24, 8);
      ctx.fillStyle = tg.on ? '#1d4ed8' : '#f1f5f9';
      ctx.fill();
      ctx.fillStyle = tg.on ? '#ffffff' : '#94a3b8';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tg.label, tx + 23.5, 256);
    });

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
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, 22, 166, 11);
    ctx.fill();
    ctx.stroke();

    const ratio = clamp((tempC - 5) / 95, 0.05, 1);
    const colH = ratio * 136;
    const mercuryColor = tempC >= 55 ? '#ef4444' : (tempC >= 35 ? '#f97316' : '#0284c7');
    ctx.fillStyle = mercuryColor;
    roundRectPath(ctx, x + 6, y + 148 - colH, 10, colH + 14, 5);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x + 11, y + 170, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}°C`, x + 11, y - 8);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = mercuryColor;
    ctx.fillText(tempDescription(tempC), x + 11, y + 202);
    ctx.restore();
  }

  drawMortarStation(ctx, x, y, sub, crushed) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = crushed ? '#7c3aed' : '#cbd5e1';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, x, y, 108, 94, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🥣 固体形态', x + 54, y + 18);

    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x + 54, y + 48, 28, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (crushed) {
      ctx.fillStyle = sub.id === 'kmno4' ? '#7e22ce' : '#ffffff';
      for (let i = 0; i < 18; i++) {
        const px = x + 36 + (i * 11) % 36;
        const py = y + 44 + (i * 5) % 10;
        ctx.fillRect(px, py, 2.5, 2.5);
      }
      const bob = Math.sin(this.time * 8) * (this.anim.crushPulse > 0 ? 4 : 1);
      ctx.strokeStyle = '#7c3aed';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 74, y + 24 + bob);
      ctx.lineTo(x + 56, y + 46 + bob);
      ctx.stroke();
    } else {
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

    if (action === 'filter') {
      this.drawFilterApparatus(ctx, animProg, m);
    } else if (action === 'evaporate' || (m.recovered.salt && !m.water && !m.sand && !m.iron && m.steps.includes('evaporate'))) {
      this.drawEvaporateApparatus(ctx, action === 'evaporate' ? animProg : 1, m);
    } else {
      this.drawMainMixtureBeaker(ctx, m, action, animProg);
    }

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

    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(bx + bw / 2, by + bh + 4, bw * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, bx + 5, by + 5, bw - 10, bh - 10, 14);
    ctx.clip();

    if (m.water) {
      const fillRatio = action === 'addWater' ? clamp(animProg * 1.4, 0.1, 1) : 1;
      const waterH = 128 * fillRatio;
      const topY = bottomY - waterH;
      const wg = ctx.createLinearGradient(0, topY, 0, bottomY);
      wg.addColorStop(0, 'rgba(125, 211, 252, 0.45)');
      wg.addColorStop(1, 'rgba(14, 165, 233, 0.58)');
      ctx.fillStyle = wg;
      ctx.fillRect(bx, topY, bw, waterH + 10);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 8, topY + 2);
      ctx.lineTo(bx + bw - 8, topY + 2);
      ctx.stroke();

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

    const hasSolidPile = m.sand || (m.salt && !m.water) || m.iron;
    if (hasSolidPile) {
      if (m.sand) {
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.moveTo(bx + 12, bottomY + 4);
        ctx.quadraticCurveTo(bx + bw / 2, bottomY - 46, bx + bw - 12, bottomY + 4);
        ctx.closePath();
        ctx.fill();
      }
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

    if (action === 'magnet') {
      const my = lerp(160, 86, animProg);
      this.drawHorseshoeMagnet(ctx, bx + bw / 2, my);
      ctx.fillStyle = '#0f172a';
      for (let i = 0; i < 16; i++) {
        const px = bx + bw / 2 + Math.sin(i * 2.1) * 32 * (1 - animProg * 0.6);
        const py = lerp(bottomY - 18, my + 34, clamp(animProg * 1.4 - (i % 4) * 0.1, 0, 1));
        ctx.fillRect(px, py, 5, 2.5);
      }
    }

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
    ctx.lineWidth = 14;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-26, 26);
    ctx.stroke();
    ctx.strokeStyle = '#2563eb';
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI * 1.5, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(26, 26);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-33, 24, 14, 9);
    ctx.fillRect(19, 24, 14, 9);

    ctx.strokeStyle = 'rgba(14, 165, 233, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 34, 24 + Math.sin(this.time * 12) * 3, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  drawFilterApparatus(ctx, animProg) {
    ctx.fillStyle = '#475569';
    ctx.fillRect(114, 72, 8, 244);
    ctx.fillRect(88, 308, 72, 10);
    ctx.fillRect(122, 140, 74, 7);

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

    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.fillRect(fx - 7, fy + 82, 14, 42);
    ctx.strokeRect(fx - 7, fy + 82, 14, 42);

    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(fx - 34, fy + 38);
    ctx.lineTo(fx + 34, fy + 38);
    ctx.lineTo(fx + 8, fy + 78);
    ctx.lineTo(fx - 8, fy + 78);
    ctx.closePath();
    ctx.fill();

    const dropY = fy + 126 + ((this.time * 95) % 62);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(fx, dropY, 4.5, 0, Math.PI * 2);
    ctx.fill();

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
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 72, 314);
    ctx.lineTo(cx - 48, 212);
    ctx.lineTo(cx + 48, 212);
    ctx.lineTo(cx + 72, 314);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 60, 210);
    ctx.lineTo(cx + 60, 210);
    ctx.stroke();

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

    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 6, 252, 12, 12);

    if (animProg < 0.98) {
      const flicker = Math.sin(this.time * 18) * 3;
      ctx.fillStyle = 'rgba(249, 115, 22, 0.9)';
      ctx.beginPath();
      ctx.moveTo(cx - 14, 252);
      ctx.quadraticCurveTo(cx - 12, 224, cx + flicker * 0.4, 212 + flicker);
      ctx.quadraticCurveTo(cx + 12, 224, cx + 14, 252);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.beginPath();
      ctx.moveTo(cx - 7, 252);
      ctx.quadraticCurveTo(cx, 226, cx + 7, 252);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, 174, 62, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const waterLeft = Math.max(0, 1 - animProg * 1.15);
    if (waterLeft > 0) {
      ctx.fillStyle = `rgba(56, 189, 248, ${0.5 * waterLeft})`;
      ctx.beginPath();
      ctx.ellipse(cx, 198, 46 * waterLeft + 8, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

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

    ctx.fillStyle = filled ? '#f0fdf4' : 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = filled ? '#22c55e' : '#cbd5e1';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, 146, 78, 12);
    ctx.fill();
    ctx.stroke();

    const jx = x + 16;
    const jy = y + 16;
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    roundRectPath(ctx, jx, jy + 8, 36, 42, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#92400e';
    roundRectPath(ctx, jx + 7, jy, 22, 9, 3);
    ctx.fill();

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

    const cx = 248;
    const topY = 58;
    const bottleW = 148;
    const bodyH = 166;
    const neckTopY = topY + bodyH;
    const neckBotY = neckTopY + 34;

    ctx.fillStyle = '#64748b';
    ctx.fillRect(46, 70, 8, 246);
    ctx.fillRect(24, 308, 62, 10);
    ctx.fillRect(54, neckTopY + 12, cx - 16 - 54, 7);

    const layerAreaTop = topY + 36;
    const layerAreaH = bodyH - 36;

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

    const dirtyCol = hasDye ? 'rgba(92, 54, 48, 0.88)' : 'rgba(146, 98, 46, 0.84)';
    ctx.fillStyle = dirtyCol;
    const mudH = this.lab.testedPurify ? (p.clogged ? 34 : lerp(32, 16, flowProg)) : 28;
    ctx.fillRect(cx - bottleW / 2, layerAreaTop - mudH, bottleW, mudH + 4);

    ctx.fillStyle = '#451a03';
    for (let i = 0; i < 12; i++) {
      ctx.fillRect(cx - 60 + (i * 19) % 120, layerAreaTop - mudH + 6 + (i * 7) % 16, 4, 2.5);
    }

    const layers = p.layers;
    if (layers.length > 0) {
      const slotH = (layerAreaH + 22) / layers.length;
      layers.forEach((matId, idx) => {
        const ly = layerAreaTop + idx * slotH;
        const lh = slotH + 1;
        this.drawFilterMaterialTexture(ctx, matId, cx - bottleW / 2, ly, bottleW, lh);
      });
    }

    if (this.lab.testedPurify && flowProg > 0 && flowProg < 1) {
      const wetY = layerAreaTop + flowProg * (layerAreaH + 26);
      const wg = ctx.createLinearGradient(0, layerAreaTop, 0, wetY);
      wg.addColorStop(0, 'rgba(146, 98, 46, 0.42)');
      wg.addColorStop(1, p.clarityPct >= 80 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(180, 120, 60, 0.42)');
      ctx.fillStyle = wg;
      ctx.fillRect(cx - bottleW / 2, layerAreaTop, bottleW, wetY - layerAreaTop);
    }

    ctx.restore();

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

    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, topY, bottleW / 2, 7, 0, 0, Math.PI * 2);
    ctx.stroke();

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

    if (this.lab.testedPurify && this.anim.cupFill > 0) {
      const fh = 32 * this.anim.cupFill;
      ctx.fillStyle = outColor;
      roundRectPath(ctx, cupX + 3, cupY + cupH - 3 - fh, cupW - 6, fh, 5);
      ctx.fill();

      if (p.charcoalLeak) {
        ctx.fillStyle = '#0f172a';
        for (let i = 0; i < 10; i++) {
          ctx.fillRect(cupX + 12 + (i * 7) % 64, cupY + cupH - 8 - (i % 4) * 2, 2.5, 2.5);
        }
      }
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
      if (p.clarityPct >= 95 && (!hasDye || p.odorRemoved)) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✨', cx + 22, cupY + 16);
      }
    }

    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.8;
    roundRectPath(ctx, cupX, cupY, cupW, cupH, 8);
    ctx.stroke();

    this.drawPurifierHud(ctx, p, hasDye);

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
      return 'rgba(56, 189, 248, 0.62)';
    }
    if (!hasDye && p.mudRemovedPct >= 95 && p.coarseToFine) {
      return 'rgba(56, 189, 248, 0.62)';
    }
    if (hasDye && !p.odorRemoved && p.mudRemovedPct >= 80) {
      return 'rgba(168, 85, 247, 0.45)';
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

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();
  }

  drawPurifierHud(ctx, p, hasDye) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 412, 58, 206, 252, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#115e59';
    ctx.font = '900 13.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('💧 出水水质检测仪', 426, 84);

    const shownClarity = this.lab.testedPurify ? p.clarityPct : 0;
    ctx.fillStyle = shownClarity >= 95 ? '#0f766e' : (shownClarity >= 60 ? '#0284c7' : '#c2410c');
    ctx.font = '900 28px monospace';
    ctx.fillText(`${shownClarity}%`, 426, 122);

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(this.lab.testedPurify ? '综合清澈度' : '等待倒入污水测试', 510, 118);

    roundRectPath(ctx, 426, 134, 178, 12, 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    if (shownClarity > 0) {
      roundRectPath(ctx, 426, 134, Math.round((shownClarity / 100) * 178), 12, 6);
      ctx.fillStyle = shownClarity >= 95 ? '#14b8a6' : (shownClarity >= 65 ? '#38bdf8' : '#f97316');
      ctx.fill();
    }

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

  // ================= 场景 4（新功能②）：纸层析色素分离实验台 =================

  renderChromatographyScene(ctx) {
    const chrom = computeChromatographyBands(this.lab.chromInkId, this.lab.chromProgress);
    const {
      tankX, tankY, tankW, tankH,
      stripX, stripW, stripTopY, stripBotY,
      baselineY, travelH, solventTopY,
    } = CHROM;
    const stripCx = stripX + stripW / 2;
    const frontY = baselineY - chrom.solventFrontNorm * travelH;

    // 1. 顶部科学说明条
    if (this.showLabels) {
      const msg = chrom.progress <= 0.01
        ? `🌈 纸层析台就绪：点样「${chrom.inkName}」，点击开始浸入展开剂！`
        : (chrom.progress < 0.99
          ? `💧 毛细水流攀升中（${chrom.solventFrontMm.toFixed(0)} mm）· 不同 Rf 色素正自动分离！`
          : `✨ 层析完成！「${chrom.inkName}」拆解为 ${chrom.bands.length} 条独立色带！`);
      this.drawCalloutPill(ctx, 255, 32, msg, chrom.separated ? '#0f766e' : '#1d4ed8');
    }

    // 2. 透明玻璃层析缸投影与外框
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(tankX + tankW / 2, tankY + tankH + 4, tankW * 0.48, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, tankX, tankY, tankW, tankH, 14);
    ctx.fillStyle = 'rgba(240, 249, 255, 0.72)';
    ctx.fill();
    ctx.clip();

    // 底部清澈展开剂液池
    const solGrad = ctx.createLinearGradient(0, solventTopY, 0, tankY + tankH);
    solGrad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    solGrad.addColorStop(1, 'rgba(14, 165, 233, 0.52)');
    ctx.fillStyle = solGrad;
    ctx.fillRect(tankX, solventTopY, tankW, tankY + tankH - solventTopY);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tankX + 6, solventTopY + 1);
    ctx.lineTo(tankX + tankW - 6, solventTopY + 1);
    ctx.stroke();

    // 3. 悬挂在玻璃棒上的白色多孔滤纸条
    ctx.fillStyle = '#fcfcfd';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.fillRect(stripX, stripTopY, stripW, stripBotY - stripTopY);
    ctx.strokeRect(stripX, stripTopY, stripW, stripBotY - stripTopY);

    // 滤纸条湿润区域（从底部浸液处爬升至溶剂前沿 frontY）
    if (chrom.progress > 0) {
      const wetGrad = ctx.createLinearGradient(0, frontY, 0, stripBotY);
      wetGrad.addColorStop(0, 'rgba(186, 230, 253, 0.42)');
      wetGrad.addColorStop(1, 'rgba(125, 211, 252, 0.25)');
      ctx.fillStyle = wetGrad;
      ctx.fillRect(stripX + 1, frontY, stripW - 2, stripBotY - frontY);

      // 溶剂前沿波浪虚线
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(stripX, frontY);
      ctx.lineTo(stripX + stripW, frontY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 铅笔点样基线 (0 mm)
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.72)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(stripX + 3, baselineY);
    ctx.lineTo(stripX + stripW - 3, baselineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 原始点样墨点（随层析展开逐渐淡化）
    const originAlpha = clamp(1 - chrom.progress * 1.45, 0.14, 1);
    ctx.save();
    ctx.globalAlpha = originAlpha;
    ctx.fillStyle = chrom.inkColor;
    ctx.beginPath();
    ctx.ellipse(stripCx, baselineY, 9, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4. 分离出的绚丽色素色带！
    if (chrom.progress > 0.015) {
      for (const band of chrom.bands) {
        const by = baselineY - band.positionNorm * travelH;
        const bh = Math.max(8, band.spreadNorm * travelH * 1.7);
        const bw = stripW * lerp(0.32, 0.76, Math.min(1, chrom.progress * 1.3));
        const bandGrad = ctx.createRadialGradient(stripCx, by, 2, stripCx, by, bw * 0.56);
        bandGrad.addColorStop(0, band.color);
        bandGrad.addColorStop(0.68, band.color);
        bandGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

        ctx.save();
        ctx.globalAlpha = clamp(0.35 + chrom.progress * 0.65, 0.35, 0.92);
        ctx.fillStyle = bandGrad;
        ctx.beginPath();
        ctx.ellipse(stripCx, by, bw * 0.52, bh * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 向上毛细流动微箭头（运行时）
    if (this.lab.chromRunning && chrom.progress < 0.99) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.52)';
      ctx.lineWidth = 1.6;
      for (let a = 0; a < 2; a++) {
        const ax = stripX + 12 + a * (stripW - 24);
        const phase = (this.time * 0.9 + a * 0.5) % 1;
        const ay = lerp(baselineY - 4, Math.min(baselineY - 12, frontY + 8), phase);
        ctx.beginPath();
        ctx.moveTo(ax, ay + 6);
        ctx.lineTo(ax, ay);
        ctx.lineTo(ax - 3, ay + 3);
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + 3, ay + 3);
        ctx.stroke();
      }
    }

    ctx.restore(); // 结束层析缸剪切

    // 玻璃层析缸外框、顶盖与挂纸玻璃棒
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    roundRectPath(ctx, tankX, tankY, tankW, tankH, 14);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    roundRectPath(ctx, tankX - 8, tankY - 8, tankW + 16, 12, 6);
    ctx.fill();
    ctx.stroke();

    // 顶部玻璃横杆与夹子
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(tankX + 12, stripTopY);
    ctx.lineTo(tankX + tankW - 12, stripTopY);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    roundRectPath(ctx, stripCx - 10, stripTopY - 5, 20, 10, 3);
    ctx.fill();

    // 5. 左侧毫米刻度尺 (0–100 mm)
    const mmX = tankX - 18;
    ctx.strokeStyle = '#475569';
    ctx.fillStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(mmX, baselineY);
    ctx.lineTo(mmX, baselineY - travelH);
    ctx.stroke();

    ctx.font = 'bold 9.5px monospace';
    ctx.textAlign = 'right';
    for (let mm = 0; mm <= 100; mm += 20) {
      const ty = baselineY - (mm / 100) * travelH;
      ctx.beginPath();
      ctx.moveTo(mmX - 5, ty);
      ctx.lineTo(mmX, ty);
      ctx.stroke();
      ctx.fillText(`${mm}mm`, mmX - 8, ty + 3);
    }

    // 6. 右侧实时 Rf 比移值动态刻度尺 (0.0 → 1.0 紧贴溶剂前沿!)
    const rfX = tankX + tankW + 14;
    const rfSpan = baselineY - frontY;
    ctx.strokeStyle = '#0284c7';
    ctx.fillStyle = '#0369a1';
    ctx.lineWidth = 1.6;
    if (rfSpan >= 16) {
      ctx.beginPath();
      ctx.moveTo(rfX, baselineY);
      ctx.lineTo(rfX, frontY);
      ctx.stroke();

      ctx.font = 'bold 9.5px monospace';
      ctx.textAlign = 'left';
      for (let i = 0; i <= 5; i++) {
        const rfVal = i * 0.2;
        const ry = baselineY - rfVal * rfSpan;
        ctx.beginPath();
        ctx.moveTo(rfX, ry);
        ctx.lineTo(rfX + 5, ry);
        ctx.stroke();
        ctx.fillText(rfVal.toFixed(1), rfX + 7, ry + 3);
      }
      ctx.font = '900 10px sans-serif';
      ctx.fillText('Rf尺', rfX - 2, frontY - 9);
    } else {
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Rf 0→1', rfX, baselineY - 4);
    }

    // 缸内左侧点样基线与展开剂文字标签（置于玻璃缸内侧留白，与外部毫米尺零重叠）
    if (this.showLabels) {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('点样基线', stripX - 6, baselineY + 3);
      ctx.fillStyle = '#0369a1';
      ctx.textAlign = 'left';
      ctx.fillText('展开剂', tankX + 10, solventTopY + 18);
    }

    // 7. 右侧深色 OLED Rf 色带分析仪表卡
    this.drawChromatographyHud(ctx, chrom);
  }

  drawChromatographyHud(ctx, chrom) {
    const x = 422;
    const y = 58;
    const w = 202;
    const h = 256;

    ctx.save();
    ctx.fillStyle = '#0f1c2e';
    ctx.strokeStyle = '#263c59';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`🌈 ${chrom.inkName}`, x + 12, y + 24);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`溶剂前沿 D = ${chrom.solventFrontMm.toFixed(1)} mm`, x + 12, y + 44);

    // 展开进度条
    roundRectPath(ctx, x + 12, y + 52, w - 24, 8, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    if (chrom.progress > 0) {
      roundRectPath(ctx, x + 12, y + 52, Math.max(6, Math.round((w - 24) * chrom.progress)), 8, 4);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
    }

    // 色带清单
    chrom.bands.forEach((b, idx) => {
      const ry = y + 82 + idx * 32;
      roundRectPath(ctx, x + 12, ry - 13, w - 24, 26, 7);
      ctx.fillStyle = 'rgba(30, 48, 78, 0.72)';
      ctx.fill();

      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(x + 24, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#eef6ff';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(b.name, x + 36, ry + 4);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'right';
      const rfStr = chrom.progress >= 0.04 ? `Rf ${b.measuredRf.toFixed(2)}` : '待测';
      ctx.fillText(`${b.distanceMm.toFixed(0)}mm · ${rfStr}`, x + w - 18, ry + 4);
    });

    // 底部 Rf 科学公式栏
    roundRectPath(ctx, x + 12, y + h - 42, w - 24, 30, 8);
    ctx.fillStyle = '#071324';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Rf = d色素 / d溶剂前沿', x + w / 2, y + h - 23);
    ctx.restore();
  }

  drawCalloutPill(ctx, cx, cy, text, bg = '#0e7490') {
    ctx.save();
    ctx.font = '800 12px sans-serif';
    const w = Math.min(420, ctx.measureText(text).width + 26);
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
