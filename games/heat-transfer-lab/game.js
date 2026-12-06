// 热传导与保温实验室 (heat-transfer-lab) - Pro 暗室 FLIR 红外热成像 + 3通道实时曲线 + 微观导热 + 海陆风实验台
import {
  AMBIENT_TEMP_C,
  HOT_END_TEMP_C,
  THERMOS_START_TEMP_C,
  THERMOS_DURATION_MIN,
  SOLAR_DURATION_MIN,
  BALLOON_CLOUD_ALTITUDE_M,
  BALLOON_MAX_ALTITUDE_M,
  MATERIALS,
  MATERIAL_ORDER,
  CUP_MATERIALS,
  WRAP_MATERIALS,
  SOLAR_COLORS,
  SOLAR_COLOR_ORDER,
  tempToThermalRGB,
  simulateConductionRods,
  computeConvection,
  simulateThermosCooling,
  simulateSolarComparison,
  computeSeaBreezeState,
  sampleThermalTimeSeries,
  sampleThermalField2D,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS, THERMAL_GUIDE_CARDS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:heat-transfer-lab';
const W = 640;
const H = 380;

const SANDBOX_BENCHES = [
  { id: 'conduction', mode: 'race', label: '🔥 五棒导热' },
  { id: 'handle', mode: 'handle', label: '🍳 隔热锅柄' },
  { id: 'convection', mode: 'convection', label: '🌊 对流烧杯' },
  { id: 'balloon', mode: 'balloon', label: '🎈 热气球' },
  { id: 'solar', mode: 'solar', label: '☀️ 阳光吸热' },
  { id: 'thermos', mode: 'thermos', label: '🧋 保温杯' },
  { id: 'seabreeze', mode: 'seabreeze', label: '🏖️ 海陆风对流' },
];

const BARE_METAL_BASELINE = simulateThermosCooling({
  cupMaterial: 'metal',
  wrapMaterial: 'none',
  hasLid: false,
  hasFoil: false,
  durationMin: THERMOS_DURATION_MIN,
});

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

class HeatTransferLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.speedMultiplier = 1;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // Pro 实验室工具状态
    this.microOverlayOn = false;
    this.microMetalId = 'copper';
    this.chartModeKey = '';
    this.lastChartSyncTime = -1;
    this.lastProbeSample = null;
    this.seaVisitedDay = false;
    this.seaVisitedNight = false;

    // 实时动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      balloonAltM: 0,
      balloonWasLifted: false,
      dropSoundCount: 0,
      droppedKeys: new Set(),
      fallingMatches: [],
      convectionParticles: this.createConvectionParticles(),
      steamParticles: this.createSteamParticles(),
      seaWindParticles: this.createSeaWindParticles(),
      microElectrons: this.createMicroElectrons(),
      windmillAngle: 0,
      bubbleTimer: 0,
    };

    this.bindDOM();
    this.initLabKit();
    this.renderGuideCards();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  createConvectionParticles() {
    const arr = [];
    for (let i = 0; i < 68; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        temp: AMBIENT_TEMP_C,
        radius: 3 + (i % 3) * 1.1,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return arr;
  }

  createSteamParticles() {
    const arr = [];
    for (let i = 0; i < 18; i++) {
      arr.push({
        x: (Math.random() - 0.5) * 68,
        y: Math.random() * 80,
        speed: 18 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return arr;
  }

  createSeaWindParticles() {
    const arr = [];
    for (let i = 0; i < 36; i++) {
      arr.push({
        u: i / 36,
        offset: ((i % 5) - 2) * 5.5,
        size: 2.6 + (i % 3) * 0.7,
      });
    }
    return arr;
  }

  createMicroElectrons() {
    const arr = [];
    for (let i = 0; i < 20; i++) {
      arr.push({
        x: Math.random(),
        y: 0.14 + Math.random() * 0.72,
        vx: 0.32 + Math.random() * 0.34,
        vy: (Math.random() - 0.5) * 0.25,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return arr;
  }

  cloneState(src = {}) {
    return {
      sandboxScene: src.sandboxScene || 'conduction',
      conductionMode: src.conductionMode || 'race',
      burnerOn: Boolean(src.burnerOn),
      elapsedSec: Number(src.elapsedSec) || 0,
      thermalView: Boolean(src.thermalView),
      thermalViewed: Boolean(src.thermalViewed || src.thermalView),
      handleMaterial: src.handleMaterial || 'iron',
      testedHandles: Array.isArray(src.testedHandles) ? [...src.testedHandles] : [],
      heaterPos: src.heaterPos || 'off',
      convectionSec: src.convectionSec !== undefined ? Number(src.convectionSec) : 25,
      burnerPower: Number(src.burnerPower) || 0,
      sunOn: Boolean(src.sunOn),
      solarColor: src.solarColor || 'black',
      solarMin: src.solarMin !== undefined ? Number(src.solarMin) : SOLAR_DURATION_MIN,
      testedSolarColors: Array.isArray(src.testedSolarColors) ? [...src.testedSolarColors] : [],
      cupMaterial: src.cupMaterial || 'glass',
      wrapMaterial: src.wrapMaterial || 'none',
      hasLid: Boolean(src.hasLid),
      hasFoil: Boolean(src.hasFoil),
      thermosMin: src.thermosMin !== undefined ? Number(src.thermosMin) : THERMOS_DURATION_MIN,
      seaHour: src.seaHour !== undefined ? Number(src.seaHour) : 14,
      seaAutoPlay: Boolean(src.seaAutoPlay),
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (this.isSandbox) return this.lab.sandboxScene || 'conduction';
    return LEVELS[this.levelIdx].scene;
  }

  activeConductionMode() {
    if (this.isSandbox) return this.lab.conductionMode || 'race';
    return LEVELS[this.levelIdx].conductionMode || 'race';
  }

  activeChartMode() {
    const scene = this.activeScene();
    if (scene === 'conduction') {
      return this.activeConductionMode() === 'handle' ? 'handle' : 'rods';
    }
    return scene;
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LEVELS.length);
    } catch {
      return {};
    }
  }

  saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // 忽略隐私模式存储受限
    }
  }

  bindDOM() {
    this.el = {
      totalStars: document.getElementById('total-stars'),
      muteBtn: document.getElementById('mute-btn'),
      chapterStrip: document.getElementById('chapter-strip'),
      levelStrip: document.getElementById('level-strip'),
      questionText: document.getElementById('question-text'),
      speakBtn: document.getElementById('speak-btn'),
      levelTag: document.getElementById('level-tag'),
      canvasFrame: document.getElementById('canvas-frame'),
      canvas: document.getElementById('stage-canvas'),
      timeControllerMount: document.getElementById('time-controller-mount'),
      thermalBtn: document.getElementById('thermal-toggle-btn'),
      microBtn: document.getElementById('micro-toggle-btn'),
      badge1: document.getElementById('status-badge-1'),
      badge2: document.getElementById('status-badge-2'),
      badge3: document.getElementById('status-badge-3'),
      ghostPinBadge: document.getElementById('ghost-pin-badge'),

      railTabsMount: document.getElementById('rail-tabs-mount'),
      predictGateMount: document.getElementById('predict-gate-mount'),
      liveChartMount: document.getElementById('live-chart-mount'),
      notebookMount: document.getElementById('notebook-mount'),
      flirProbeSummary: document.getElementById('flir-probe-summary'),
      flirScaleMax: document.getElementById('flir-scale-max'),

      microCanvas: document.getElementById('micro-canvas'),
      microMetalBtns: document.getElementById('micro-metal-btns'),
      microStageSyncBtn: document.getElementById('micro-stage-sync-btn'),
      launchSeabreezeBtn: document.getElementById('launch-seabreeze-btn'),
      guideCardsList: document.getElementById('guide-cards-list'),

      ctrlSandboxBench: document.getElementById('ctrl-sandbox-bench'),
      sandboxBenchVal: document.getElementById('sandbox-bench-val'),
      sandboxBenchBtns: document.getElementById('sandbox-bench-btns'),

      ctrlBurner: document.getElementById('ctrl-burner'),
      burnerTimeVal: document.getElementById('burner-time-val'),
      burnerToggleBtn: document.getElementById('burner-toggle-btn'),
      burnerReplayBtn: document.getElementById('burner-replay-btn'),
      burnerDropSummary: document.getElementById('burner-drop-summary'),
      speedToggleBtn: document.getElementById('speed-toggle-btn'),

      ctrlHandle: document.getElementById('ctrl-handle'),
      handleTempVal: document.getElementById('handle-temp-val'),
      handleGrid: document.getElementById('handle-grid'),

      ctrlHeater: document.getElementById('ctrl-heater'),
      heaterVal: document.getElementById('heater-val'),
      heaterButtons: document.getElementById('heater-buttons'),
      convectionMetrics: document.getElementById('convection-metrics'),

      ctrlBalloon: document.getElementById('ctrl-balloon'),
      balloonTempVal: document.getElementById('balloon-temp-val'),
      balloonDec: document.getElementById('balloon-dec'),
      balloonSlider: document.getElementById('balloon-slider'),
      balloonInc: document.getElementById('balloon-inc'),
      balloonMetrics: document.getElementById('balloon-metrics'),

      ctrlSolar: document.getElementById('ctrl-solar'),
      solarTempVal: document.getElementById('solar-temp-val'),
      sunToggleBtn: document.getElementById('sun-toggle-btn'),
      solarColorGrid: document.getElementById('solar-color-grid'),

      ctrlThermosCup: document.getElementById('ctrl-thermos-cup'),
      cupMatVal: document.getElementById('cup-mat-val'),
      cupMatBtns: document.getElementById('cup-mat-btns'),

      ctrlThermosWrap: document.getElementById('ctrl-thermos-wrap'),
      wrapMatVal: document.getElementById('wrap-mat-val'),
      wrapMatBtns: document.getElementById('wrap-mat-btns'),

      ctrlThermosToggles: document.getElementById('ctrl-thermos-toggles'),
      thermosFinalVal: document.getElementById('thermos-final-val'),
      lidToggleBtn: document.getElementById('lid-toggle-btn'),
      lidStateSub: document.getElementById('lid-state-sub'),
      foilToggleBtn: document.getElementById('foil-toggle-btn'),
      foilStateSub: document.getElementById('foil-state-sub'),

      ctrlSeabreeze: document.getElementById('ctrl-seabreeze'),
      seaHourVal: document.getElementById('sea-hour-val'),
      seaHourDec: document.getElementById('sea-hour-dec'),
      seaHourSlider: document.getElementById('sea-hour-slider'),
      seaHourInc: document.getElementById('sea-hour-inc'),
      seaAutoplayBtn: document.getElementById('sea-autoplay-btn'),
      seaFlipBtn: document.getElementById('sea-flip-btn'),
      seabreezeMetrics: document.getElementById('seabreeze-metrics'),

      ctrlChoice: document.getElementById('ctrl-choice'),
      choiceList: document.getElementById('choice-list'),

      sandboxTelemetry: document.getElementById('sandbox-telemetry'),
      teleK1: document.getElementById('tele-k-1'),
      teleV1: document.getElementById('tele-v-1'),
      teleK2: document.getElementById('tele-k-2'),
      teleV2: document.getElementById('tele-v-2'),
      teleK3: document.getElementById('tele-k-3'),
      teleV3: document.getElementById('tele-v-3'),
      teleK4: document.getElementById('tele-k-4'),
      teleV4: document.getElementById('tele-v-4'),

      submitBtn: document.getElementById('submit-btn'),
      helperRow: document.getElementById('helper-row'),
      hintBtn: document.getElementById('hint-btn'),
      resetBtn: document.getElementById('reset-btn'),
      feedbackBox: document.getElementById('feedback-box'),
      scienceCard: document.getElementById('science-card'),
      scienceTitle: document.getElementById('science-title'),
      scienceBody: document.getElementById('science-body'),
      scienceFormula: document.getElementById('science-formula'),
      nextBtn: document.getElementById('next-btn'),
    };

    this.ctx = this.el.canvas.getContext('2d');
    this.microCtx = this.el.microCanvas ? this.el.microCanvas.getContext('2d') : null;
    this.setupCanvasScale();
  }

  initLabKit() {
    // 1. 暗室红外热成像专业工作台 + 3 标签右侧栏
    this.workbench = initLabWorkbench({
      theme: 'dark',
      labCode: 'PHY-07',
      discipline: '热成像与传热学',
      mountRoot: this.el.railTabsMount,
      tabs: {
        defaultTab: 'control',
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        labels: {
          control: '🎛️ 热学操控',
          data: '📊 三通道曲线与记录',
          guide: '📖 微观导热与海陆风',
        },
        onTabChange: (tabId) => {
          sound.playClick();
          if (tabId === 'data') {
            this.updateLiveChart(true);
            this.liveChart?.render();
          } else if (tabId === 'guide') {
            this.renderMicroCanvas();
          }
        },
      },
    });

    // 2. 仿真时间控制条（暂停/倍速/单步/定格对照曲线/红外点温准星）
    this.timeCtrl = createTimeController(this.el.timeControllerMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 0.25,
      allowSnapshot: true,
      snapshotLabel: '定格对照曲线',
      allowProbeToggle: true,
      probeLabel: '红外点温准星',
      keyboardShortcuts: true,
      spaceKey: true,
      onChange: (st) => {
        this.speedMultiplier = st.speed;
        this.syncControls();
      },
      onStep: (stepDt) => {
        sound.playClick();
        this.advanceSimulation(stepDt);
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      },
      onSnapshot: (active) => {
        this.handleSnapshotToggle(active);
      },
      onProbeToggle: (active) => {
        this.handleProbeToggle(active);
      },
    });

    // 3. 可拖动 FLIR 红外点温准星探针（style: 'thermometer'）
    this.probe = createCanvasProbe(this.el.canvas, {
      label: '红外点温准星',
      unit: '℃',
      style: 'thermometer',
      enabled: false,
      defaultPos: { nx: 0.44, ny: 0.22 },
      onSample: (nx, ny) => {
        const sample = sampleThermalField2D(
          nx,
          ny,
          {
            ...this.lab,
            sandboxScene: this.activeScene(),
            conductionMode: this.activeConductionMode(),
            balloonAltM: this.anim.balloonAltM,
          },
          this.isSandbox ? null : LEVELS[this.levelIdx],
        );
        this.lastProbeSample = sample;
        if (this.el.flirProbeSummary) {
          this.el.flirProbeSummary.textContent = `${sample.region} · ${sample.valueText} · ${sample.fluxDir}`;
        }
        return sample;
      },
    });

    // 4. 非阻塞 POE（先猜一猜）假设猜想栏
    this.predictGate = createPredictGate(this.el.predictGateMount, {
      ...POE_PROMPTS.level_1,
      onLock: () => {
        sound.playClick();
      },
    });

    // 5. 热学实验数据记录本
    this.notebook = createDataNotebook(this.el.notebookMount, {
      title: '热学实验数据记录本',
      labTitle: '热传导与保温实验室 (PHY-07)',
      maxRows: 24,
      columns: [
        { key: 'setup', label: '场景/方案' },
        { key: 'time', label: '用时' },
        { key: 'chA', label: '通道A/内温', unit: '℃' },
        { key: 'chB', label: '通道B/对比', unit: '℃' },
        { key: 'conclusion', label: '传热方式/结论' },
      ],
      onRecord: () => {
        const row = this.captureNotebookRow();
        sound.playThermometerBeep();
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    // 定制记录按钮文案并联动右侧标签数字角标
    const recordBtn = this.el.notebookMount?.querySelector('.lk-nb-btn.primary');
    if (recordBtn) {
      recordBtn.textContent = '＋ 记录本组热学数据';
      recordBtn.addEventListener('click', () => {
        const count = this.notebook?.getRows().length || 0;
        this.workbench?.setDataBadge(count);
      });
    }

    // 6. 3 通道实时 T-t 温度曲线记录仪
    this.rebuildLiveChart('rods');
  }

  getChartConfig(mode) {
    if (mode === 'thermos') {
      return {
        title: '保温杯 vs 普通敞口杯 T–t 降温曲线',
        xLabel: '保温时间',
        xUnit: 'min',
        yLabel: '水温',
        yUnit: '℃',
        xRange: [0, THERMOS_DURATION_MIN],
        yRange: [20, 95],
        primaryId: 'thermos',
        series: [
          { id: 'thermos', label: '杯内水温', color: '#fbbf24' },
          { id: 'openCup', label: '普通敞口杯对照', color: '#38bdf8', dashed: true },
        ],
      };
    }
    if (mode === 'convection') {
      return {
        title: '烧杯三层水温热对流 T–t 曲线',
        xLabel: '加热时间',
        xUnit: 's',
        yLabel: '水温',
        yUnit: '℃',
        yRange: [18, 96],
        primaryId: 'top',
        series: [
          { id: 'top', label: '上层水温', color: '#fbbf24' },
          { id: 'mid', label: '中层水温', color: '#38bdf8' },
          { id: 'bottom', label: '底层水温', color: '#34d399' },
        ],
      };
    }
    if (mode === 'solar') {
      return {
        title: '三色水杯太阳热辐射 T–t 曲线',
        xLabel: '光照时间',
        xUnit: 'min',
        yLabel: '杯内水温',
        yUnit: '℃',
        xRange: [0, SOLAR_DURATION_MIN],
        yRange: [18, 56],
        primaryId: 'black',
        series: [
          { id: 'black', label: '黑杯 (吸热92%)', color: '#fbbf24' },
          { id: 'white', label: '白杯 (反射76%)', color: '#38bdf8' },
          { id: 'silver', label: '银杯 (反射88%)', color: '#34d399' },
        ],
      };
    }
    if (mode === 'balloon') {
      return {
        title: '热气球气囊内温 vs 起飞临界温',
        xLabel: '燃烧火力',
        xUnit: '%',
        yLabel: '空气温度',
        yUnit: '℃',
        xRange: [0, 100],
        yRange: [15, 130],
        primaryId: 'inner',
        series: [
          { id: 'inner', label: '气囊内温', color: '#fbbf24' },
          { id: 'takeoff', label: '起飞临界温', color: '#38bdf8', dashed: true },
          { id: 'ambient', label: '外部冷空气', color: '#34d399' },
        ],
      };
    }
    if (mode === 'seabreeze') {
      return {
        title: '海陆 24 小时表层温度昼夜曲线',
        xLabel: '昼夜时刻',
        xUnit: 'h',
        yLabel: '表层温度',
        yUnit: '℃',
        xRange: [0, 24],
        yRange: [12, 40],
        primaryId: 'land',
        series: [
          { id: 'land', label: '陆地沙土 (c小)', color: '#fbbf24' },
          { id: 'sea', label: '海洋表层 (c大)', color: '#38bdf8' },
        ],
      };
    }
    if (mode === 'handle') {
      return {
        title: '三材质锅柄防烫 T–t 同步曲线',
        xLabel: '加热时间',
        xUnit: 's',
        yLabel: '握柄温度',
        yUnit: '℃',
        yRange: [15, 120],
        primaryId: 'copper',
        series: [
          { id: 'copper', label: '铜柄 (k=400)', color: '#fbbf24' },
          { id: 'iron', label: '铁柄 (k=80)', color: '#38bdf8' },
          { id: 'wood', label: '木柄 (k=0.15)', color: '#34d399' },
        ],
      };
    }
    return {
      title: '三通道导热棒 T–t 实时曲线',
      xLabel: '加热时间',
      xUnit: 's',
      yLabel: '棒端温度',
      yUnit: '℃',
      yRange: [15, 115],
      primaryId: 'copper',
      series: [
        { id: 'copper', label: '铜棒 (Copper)', color: '#fbbf24' },
        { id: 'iron', label: '铁棒 (Iron)', color: '#38bdf8' },
        { id: 'wood', label: '木棒 (Wood)', color: '#34d399' },
      ],
    };
  }

  rebuildLiveChart(mode) {
    if (this.chartModeKey === mode && this.liveChart) return;
    this.chartModeKey = mode;
    this.liveChart?.destroy();
    if (this.el.liveChartMount) this.el.liveChartMount.innerHTML = '';
    const cfg = this.getChartConfig(mode);
    this.chartPrimaryId = cfg.primaryId;
    this.liveChart = createLiveChart(this.el.liveChartMount, {
      theme: 'dark',
      title: cfg.title,
      xLabel: cfg.xLabel,
      xUnit: cfg.xUnit,
      yLabel: cfg.yLabel,
      yUnit: cfg.yUnit,
      xRange: cfg.xRange || null,
      yRange: cfg.yRange || null,
      height: 196,
      series: cfg.series,
      onClear: () => {
        this.timeCtrl?.setSnapshotActive(false);
        if (this.el.ghostPinBadge) this.el.ghostPinBadge.hidden = true;
      },
    });
    this.timeCtrl?.setSnapshotActive(false);
    if (this.el.ghostPinBadge) this.el.ghostPinBadge.hidden = true;
    this.updateLiveChart(true);
  }

  updateLiveChart(force = false) {
    const mode = this.activeChartMode();
    if (mode !== this.chartModeKey) {
      this.rebuildLiveChart(mode);
      return;
    }
    if (!this.liveChart) return;
    if (!force && Math.abs(this.time - this.lastChartSyncTime) < 0.16) return;
    this.lastChartSyncTime = this.time;

    const sampled = sampleThermalTimeSeries({
      mode,
      elapsedSec: mode === 'handle'
        ? Math.max(18, this.lab.elapsedSec || 18)
        : (mode === 'convection' ? this.lab.convectionSec : this.lab.elapsedSec),
      burnerOn: mode === 'handle' ? true : this.lab.burnerOn,
      samplePos: mode === 'handle' ? 0.25 : 1.0,
      materials: ['copper', 'iron', 'wood'],
      cupMaterial: this.lab.cupMaterial,
      wrapMaterial: this.lab.wrapMaterial,
      hasLid: this.lab.hasLid,
      hasFoil: this.lab.hasFoil,
      durationMin: mode === 'solar' ? SOLAR_DURATION_MIN : THERMOS_DURATION_MIN,
      heaterPos: this.lab.heaterPos,
      sunOn: this.lab.sunOn,
      burnerPower: this.lab.burnerPower,
      seaHour: this.lab.seaHour,
      sampleCount: 25,
    });

    for (const [seriesId, pts] of Object.entries(sampled.channels)) {
      if (mode === 'thermos' && seriesId === 'bareMetal') continue;
      this.liveChart.setSeriesData(seriesId, pts);
    }

    if (this.el.flirScaleMax) {
      const maxLabel = mode === 'solar' ? '55℃' : (mode === 'seabreeze' ? '40℃' : (mode === 'thermos' ? '95℃' : '120℃'));
      this.el.flirScaleMax.textContent = maxLabel;
    }
  }

  handleSnapshotToggle(active) {
    sound.playThermometerBeep();
    if (!this.liveChart) return;
    if (active) {
      const mode = this.activeChartMode();
      let ghostLabel = '定格对照曲线';
      if (mode === 'thermos') {
        const cup = CUP_MATERIALS[this.lab.cupMaterial]?.shortName || '玻璃';
        const wrap = WRAP_MATERIALS[this.lab.wrapMaterial]?.shortName || '裸杯';
        ghostLabel = `A组(${cup}·${wrap}${this.lab.hasLid ? '·盖' : ''})`;
      } else if (mode === 'rods' || mode === 'handle') {
        ghostLabel = `对照铜棒 (${this.lab.elapsedSec.toFixed(0)}s)`;
      } else if (mode === 'convection') {
        ghostLabel = `对照上层 (${this.lab.heaterPos === 'bottom' ? '底热' : '顶热'})`;
      } else if (mode === 'seabreeze') {
        ghostLabel = '对照陆地昼夜线';
      }
      const ok = this.liveChart.pinGhost(this.chartPrimaryId, ghostLabel);
      if (this.el.ghostPinBadge) this.el.ghostPinBadge.hidden = !ok;
      if (ok) {
        this.workbench?.setTab('data');
        this.setFeedback(`📌 已定格当前曲线为「${ghostLabel}」虚线对照！继续调整装置参数即可同屏 A/B 对比。`, 'ok');
      }
    } else {
      this.liveChart.clearGhost();
      if (this.el.ghostPinBadge) this.el.ghostPinBadge.hidden = true;
    }
  }

  handleProbeToggle(active) {
    sound.playThermometerBeep();
    this.probe?.setEnabled(active);
    if (active) {
      this.placeDefaultProbeForScene();
      this.refreshProbe();
      this.setFeedback('🎯 红外点温准星已开启！拖动准星到导热棒、烧杯分层、保温杯壁或海陆风海岸任意位置读取点温与导热系数。', 'ok');
    } else if (this.el.flirProbeSummary) {
      this.el.flirProbeSummary.textContent = '开启「红外点温准星」拖动测任意点温';
    }
  }

  placeDefaultProbeForScene() {
    if (!this.probe) return;
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();
    if (scene === 'conduction' && condMode === 'race') this.probe.setNormPos(0.45, 0.20);
    else if (scene === 'conduction' && condMode === 'handle') this.probe.setNormPos(0.56, 0.51);
    else if (scene === 'convection') this.probe.setNormPos(0.48, 0.42);
    else if (scene === 'balloon') this.probe.setNormPos(0.45, 0.58);
    else if (scene === 'solar') this.probe.setNormPos(0.49, 0.72);
    else if (scene === 'seabreeze') this.probe.setNormPos(0.74, 0.68);
    else this.probe.setNormPos(0.23, 0.56);
  }

  refreshProbe() {
    if (this.probe?.isEnabled()) {
      this.probe.refresh();
    }
  }

  syncPredictGateForContext() {
    if (!this.predictGate) return;
    const key = this.isSandbox ? `sandbox_${this.activeScene()}` : `level_${LEVELS[this.levelIdx].id}`;
    const prompt = POE_PROMPTS[key] || POE_PROMPTS.sandbox_conduction;
    this.predictGate.setQuestion(prompt);
  }

  captureNotebookRow() {
    const snap = computeLabSnapshot(this.lab, this.isSandbox ? null : LEVELS[this.levelIdx]);
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();

    if (scene === 'conduction' && condMode === 'race') {
      const cu = snap.conduction.byId.copper;
      const fe = snap.conduction.byId.iron;
      const wd = snap.conduction.byId.wood;
      return {
        setup: '五棒热传导',
        time: `${this.lab.elapsedSec.toFixed(1)}s`,
        chA: `铜 ${cu.tipTempC}`,
        chB: `铁 ${fe.tipTempC} / 木 ${wd.tipTempC}`,
        conclusion: '热传导：铜 > 铁 ≫ 木',
      };
    }
    if (scene === 'conduction' && condMode === 'handle') {
      const hr = snap.handleRod;
      return {
        setup: `锅柄·${hr.name}`,
        time: `${Math.max(18, this.lab.elapsedSec || 18).toFixed(0)}s`,
        chA: `${hr.gripTempC}`,
        chB: `k=${hr.k}`,
        conclusion: hr.safetyLevel === 'safe' ? '不良导体·清凉护手' : '良导体·易烫手',
      };
    }
    if (scene === 'convection') {
      const c = snap.convection;
      return {
        setup: `烧杯·${c.heaterPos === 'bottom' ? '底热' : (c.heaterPos === 'top' ? '顶热' : '关闭')}`,
        time: `${this.lab.convectionSec.toFixed(0)}s`,
        chA: `上 ${c.topTempC}`,
        chB: `底 ${c.bottomTempC}`,
        conclusion: c.heaterPos === 'bottom' ? '强对流均匀升温' : (c.heaterPos === 'top' ? '上热下冷无循环' : '水体静止'),
      };
    }
    if (scene === 'balloon') {
      const c = snap.convection;
      return {
        setup: `热气球·火力${Math.round(this.lab.burnerPower)}%`,
        time: `高度${Math.round(this.anim.balloonAltM)}m`,
        chA: `${c.innerTempC}`,
        chB: `外 ${c.ambientTempC}`,
        conclusion: c.aboveClouds ? '热对流浮力穿云' : (c.canLift ? '升空中' : '未达起飞温'),
      };
    }
    if (scene === 'solar') {
      const s = snap.solar;
      return {
        setup: `辐射·${s.shortName}`,
        time: `${SOLAR_DURATION_MIN}min`,
        chA: `${s.finalTempC}`,
        chB: `+${s.deltaTempC}`,
        conclusion: s.reflectivity > 0.5 ? '浅/银面高反射' : '深色强吸收辐射',
      };
    }
    if (scene === 'seabreeze') {
      const sb = snap.seaBreeze;
      return {
        setup: `海陆风·${sb.timeLabel}`,
        time: sb.phaseLabel,
        chA: `陆 ${sb.landTempC}`,
        chB: `海 ${sb.seaTempC}`,
        conclusion: `${sb.windLabel} (${sb.surfaceWindSpeedMs}m/s)`,
      };
    }
    const th = snap.thermos;
    const cup = CUP_MATERIALS[th.cupMaterial]?.shortName || '杯';
    const wrap = WRAP_MATERIALS[th.wrapMaterial]?.shortName || '裸';
    const openGlass = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'none', hasLid: false, hasFoil: false });
    return {
      setup: `${cup}+${wrap}${th.hasLid ? '+盖' : ''}${th.hasFoil ? '+箔' : ''}`,
      time: `${THERMOS_DURATION_MIN}min`,
      chA: `${th.finalTempC}`,
      chB: `敞口 ${openGlass.finalTempC}`,
      conclusion: th.finalTempC >= 78 ? '三防线超级保温' : (th.finalTempC <= 48 ? '三通道极速散热' : `保温评分 ${th.insulationScore}`),
    };
  }

  buildNotebookSummary(rows) {
    if (!rows || rows.length === 0) {
      return '暂未记录热学数据，点击「＋ 记录本组热学数据」即可开始积累对比实验证据！';
    }
    const pinned = rows.find((r) => r._pinned);
    const parts = [`共完成 ${rows.length} 组热学定量采集。`];
    if (pinned) {
      parts.push(`对比基准组 A 为「${pinned.setup}」（通道A：${pinned.chA}℃，结论：${pinned.conclusion}）。`);
    }
    parts.push('实验规律验证：热传导取决于材料导热系数与自由电子数量；热对流遵循热轻上升、冷重下沉（含海陆风昼夜反转）；保温杯需同步封堵传导、对流与热辐射三条散热通道。');
    return parts.join('');
  }

  renderGuideCards() {
    if (!this.el.guideCardsList) return;
    this.el.guideCardsList.innerHTML = '';
    for (const card of THERMAL_GUIDE_CARDS) {
      const box = document.createElement('article');
      box.className = 'guide-mini-card';
      box.innerHTML = `
        <span class="guide-mini-badge">${card.badge}</span>
        <strong class="guide-mini-title">${card.title}</strong>
        <p class="guide-mini-body">${card.body}</p>
        <div class="guide-mini-formula">${card.formula}</div>
      `;
      this.el.guideCardsList.appendChild(box);
    }
  }

  setupCanvasScale() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.el.canvas.width = W * dpr;
    this.el.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.el.microCanvas && this.microCtx) {
      this.el.microCanvas.width = 320 * dpr;
      this.el.microCanvas.height = 172 * dpr;
      this.microCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => this.setupCanvasScale());

    this.el.muteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.el.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.el.muteBtn.classList.toggle('active', muted);
    });

    this.el.speakBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.el.thermalBtn.addEventListener('click', () => {
      this.toggleThermalView();
    });

    this.el.microBtn?.addEventListener('click', () => {
      this.toggleMicroOverlay();
    });

    this.el.microStageSyncBtn?.addEventListener('click', () => {
      this.toggleMicroOverlay();
    });

    this.el.microMetalBtns?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-micro-metal]');
      if (!btn) return;
      sound.playClick();
      this.microMetalId = btn.dataset.microMetal;
      for (const b of this.el.microMetalBtns.querySelectorAll('.seg-btn')) {
        b.classList.toggle('active', b.dataset.microMetal === this.microMetalId);
      }
      this.renderMicroCanvas();
    });

    this.el.launchSeabreezeBtn?.addEventListener('click', () => {
      sound.playClick();
      this.launchSeaBreezeLab();
    });

    this.el.burnerToggleBtn.addEventListener('click', () => {
      this.toggleBurner();
    });

    this.el.burnerReplayBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.elapsedSec = 0;
      this.lab.burnerOn = true;
      this.resetMatchPhysics();
      sound.playFlameWhoosh();
      this.syncControls();
      this.updateLiveChart(true);
    });

    this.el.speedToggleBtn.addEventListener('click', () => {
      sound.playClick();
      const next = this.speedMultiplier >= 2 ? 1 : 2;
      this.speedMultiplier = next;
      this.timeCtrl?.setSpeed(next);
      this.syncControls();
    });

    this.el.heaterButtons.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-heater]');
      if (!btn) return;
      const pos = btn.dataset.heater;
      this.lab.heaterPos = pos;
      this.lab.convectionSec = pos === 'off' ? 0 : 10;
      if (pos === 'bottom' || pos === 'top') {
        sound.playConvectionBubble();
      } else {
        sound.playClick();
      }
      this.syncControls();
      this.updateLiveChart(true);
    });

    this.el.balloonSlider.addEventListener('input', (e) => {
      this.setBalloonPower(Number(e.target.value), false);
    });

    this.el.balloonDec.addEventListener('click', () => {
      sound.playClick();
      this.setBalloonPower(this.lab.burnerPower - 10, true);
    });

    this.el.balloonInc.addEventListener('click', () => {
      sound.playFlameWhoosh();
      this.setBalloonPower(this.lab.burnerPower + 10, true);
    });

    this.el.sunToggleBtn.addEventListener('click', () => {
      this.lab.sunOn = !this.lab.sunOn;
      if (this.lab.sunOn) {
        sound.playThermometerBeep();
      } else {
        sound.playClick();
      }
      this.syncControls();
      this.updateLiveChart(true);
    });

    this.el.lidToggleBtn.addEventListener('click', () => {
      this.lab.hasLid = !this.lab.hasLid;
      sound.playThermometerBeep();
      this.syncControls();
      this.updateLiveChart(true);
    });

    this.el.foilToggleBtn.addEventListener('click', () => {
      this.lab.hasFoil = !this.lab.hasFoil;
      sound.playThermometerBeep();
      this.syncControls();
      this.updateLiveChart(true);
    });

    // 海陆风昼夜时间轴事件
    this.el.seaHourSlider?.addEventListener('input', (e) => {
      this.setSeaHour(Number(e.target.value), false);
    });

    this.el.seaHourDec?.addEventListener('click', () => {
      sound.playClick();
      this.setSeaHour(this.lab.seaHour - 1, true);
    });

    this.el.seaHourInc?.addEventListener('click', () => {
      sound.playClick();
      this.setSeaHour(this.lab.seaHour + 1, true);
    });

    this.el.ctrlSeabreeze?.addEventListener('click', (e) => {
      const jump = e.target.closest('[data-sea-jump]');
      if (!jump) return;
      sound.playThermometerBeep();
      this.lab.seaAutoPlay = false;
      this.setSeaHour(Number(jump.dataset.seaJump), true);
    });

    this.el.seaAutoplayBtn?.addEventListener('click', () => {
      sound.playClick();
      this.lab.seaAutoPlay = !this.lab.seaAutoPlay;
      if (this.lab.seaAutoPlay && this.timeCtrl?.getState().paused) {
        this.timeCtrl.setPaused(false);
      }
      this.syncControls();
    });

    this.el.seaFlipBtn?.addEventListener('click', () => {
      sound.playThermometerBeep();
      this.lab.seaAutoPlay = false;
      const isDay = this.lab.seaHour >= 8 && this.lab.seaHour < 19;
      this.setSeaHour(isDay ? 22 : 14, true);
      this.predictGate?.reveal();
    });

    // 画布点击：在微观放大镜开启时点击关闭按钮
    this.el.canvas.addEventListener('click', (e) => {
      if (!this.microOverlayOn) return;
      const rect = this.el.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cx = ((e.clientX - rect.left) / rect.width) * W;
      const cy = ((e.clientY - rect.top) / rect.height) * H;
      // 放大镜右上角关闭按钮区域 (x: 472..502, y: 58..82)
      if (cx >= 478 && cx <= 516 && cy >= 52 && cy <= 84) {
        this.toggleMicroOverlay(false);
      }
    });

    this.el.submitBtn.addEventListener('click', () => this.submitExperiment());
    this.el.hintBtn.addEventListener('click', () => this.showHint());
    this.el.resetBtn.addEventListener('click', () => this.resetCurrent());
    this.el.nextBtn.addEventListener('click', () => this.goNextLevel());

    // 键盘快捷键支持
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Enter' && !this.isSandbox) {
          e.preventDefault();
          this.submitExperiment();
        }
        return;
      }
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        this.toggleThermalView();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        this.toggleMicroOverlay();
      } else if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        if (this.solved && !this.el.scienceCard.hidden) {
          this.goNextLevel();
        } else {
          this.submitExperiment();
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const scene = this.activeScene();
        const delta = e.key === 'ArrowRight' ? 8 : -8;
        if (scene === 'balloon') {
          e.preventDefault();
          this.setBalloonPower(this.lab.burnerPower + delta, true);
        } else if (scene === 'seabreeze') {
          e.preventDefault();
          this.setSeaHour(this.lab.seaHour + (e.key === 'ArrowRight' ? 1 : -1), true);
        }
      }
    });
  }

  toggleThermalView() {
    this.lab.thermalView = !this.lab.thermalView;
    if (this.lab.thermalView) {
      this.lab.thermalViewed = true;
      sound.playThermometerBeep();
    } else {
      sound.playClick();
    }
    this.syncControls();
  }

  toggleMicroOverlay(forceState = null) {
    this.microOverlayOn = typeof forceState === 'boolean' ? forceState : !this.microOverlayOn;
    sound.playClick();
    this.syncMicroToggleUI();
  }

  syncMicroToggleUI() {
    if (this.el.microBtn) {
      this.el.microBtn.classList.toggle('active', this.microOverlayOn);
      this.el.microBtn.setAttribute('aria-pressed', String(this.microOverlayOn));
      this.el.microBtn.textContent = this.microOverlayOn ? '🔬 微观导热放大镜：开' : '🔬 微观导热放大镜：关';
    }
    if (this.el.microStageSyncBtn) {
      this.el.microStageSyncBtn.textContent = this.microOverlayOn
        ? '✕ 关闭主舞台微观放大镜'
        : '🔬 在主舞台叠加微观放大镜';
    }
  }

  launchSeaBreezeLab() {
    if (!this.isSandbox) {
      this.enterSandbox('seabreeze');
    } else {
      this.lab.sandboxScene = 'seabreeze';
      this.lab.seaHour = 14;
      this.lab.seaAutoPlay = false;
      this.syncPredictGateForContext();
      this.rebuildLiveChart('seabreeze');
      this.placeDefaultProbeForScene();
      this.syncControls();
    }
    this.workbench?.setTab('control');
    this.setFeedback('🏖️ 已启动海陆风昼夜热对流实验室！拖动时间轴从 14:00 白天海风滑到 22:00 夜晚陆风，观察帆船与风车反转！', 'ok');
  }

  setSeaHour(hour, withSfx = false) {
    const wrapped = ((Number(hour) % 24) + 24) % 24;
    this.lab.seaHour = Math.round(wrapped * 4) / 4;
    const sb = computeSeaBreezeState(this.lab.seaHour);
    if (sb.regime === 'sea_breeze') this.seaVisitedDay = true;
    if (sb.regime === 'land_breeze') this.seaVisitedNight = true;
    if (this.seaVisitedDay && this.seaVisitedNight) {
      this.predictGate?.reveal();
    }
    if (withSfx) sound.playClick();
    this.syncControls();
    this.updateLiveChart(true);
    this.refreshProbe();
  }

  toggleBurner() {
    this.lab.burnerOn = !this.lab.burnerOn;
    if (this.lab.burnerOn) {
      if (this.lab.elapsedSec >= 35) {
        this.lab.elapsedSec = 0;
        this.resetMatchPhysics();
      }
      if (this.timeCtrl?.getState().paused) {
        this.timeCtrl.setPaused(false);
      }
      sound.playFlameWhoosh();
    } else {
      sound.playClick();
    }
    this.syncControls();
    this.updateLiveChart(true);
  }

  setBalloonPower(power, withSfx = false) {
    const next = clamp(Math.round(power), 0, 100);
    const prevConv = computeConvection({ burnerPower: this.lab.burnerPower });
    this.lab.burnerPower = next;
    const nextConv = computeConvection({ burnerPower: next });
    if (!prevConv.canLift && nextConv.canLift) {
      sound.playBalloonLift();
      this.anim.balloonWasLifted = true;
    } else if (withSfx && next > 0) {
      sound.playThermometerBeep();
    }
    this.syncControls();
    this.updateLiveChart(true);
  }

  resetMatchPhysics() {
    this.anim.droppedKeys.clear();
    this.anim.fallingMatches = [];
    this.anim.dropSoundCount = 0;
  }

  renderNav() {
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.el.totalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    this.el.chapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.isSandbox && activeChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      const chStars = LEVELS
        .filter((lv) => lv.chapter === ch.id)
        .reduce((sum, lv) => sum + (this.progress[lv.id] || 0), 0);
      btn.textContent = `${ch.icon} ${ch.name} (${chStars}/12⭐)`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
      });
      this.el.chapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox();
    });
    this.el.chapterStrip.appendChild(sbBtn);

    this.el.levelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playClick();
          Object.assign(this.lab, this.cloneState({ ...this.lab, ...preset.state }));
          this.resetMatchPhysics();
          this.setFeedback(preset.tip, 'ok');
          this.syncPredictGateForContext();
          this.rebuildLiveChart(this.activeChartMode());
          this.placeDefaultProbeForScene();
          this.syncControls();
          this.updateLiveChart(true);
        });
        this.el.levelStrip.appendChild(btn);
      }
      return;
    }

    const chapterLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.el.levelStrip.appendChild(btn);
    }
  }

  loadLevel(idx, announceChapter = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.speedMultiplier = 1;
    this.timeCtrl?.setSpeed(1);
    this.timeCtrl?.setPaused(false);
    this.lab = this.cloneState(level.initialState);
    this.resetMatchPhysics();
    this.anim.balloonAltM = 0;
    this.anim.balloonWasLifted = false;

    this.el.questionText.textContent = level.question;
    this.el.levelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.el.levelTag.classList.remove('sandbox');
    this.el.submitBtn.hidden = false;
    this.el.hintBtn.hidden = false;
    this.el.helperRow.classList.remove('single');
    this.el.scienceCard.hidden = true;
    this.setFeedback('观察实验台现象并动手调节右侧仪器，也可开启「红外点温准星」测量任意位置温度！', '');

    this.buildDynamicControlButtons();
    this.renderNav();
    this.syncPredictGateForContext();
    this.rebuildLiveChart(this.activeChartMode());
    this.placeDefaultProbeForScene();
    this.syncControls();
    this.updateLiveChart(true);
    this.refreshProbe();

    if (announceChapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  enterSandbox(initialScene = null) {
    this.isSandbox = true;
    this.solved = false;
    this.speedMultiplier = 1;
    this.timeCtrl?.setSpeed(1);
    this.timeCtrl?.setPaused(false);
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    if (initialScene) {
      this.lab.sandboxScene = initialScene;
    }
    this.resetMatchPhysics();
    this.anim.balloonAltM = 0;
    this.seaVisitedDay = false;
    this.seaVisitedNight = false;

    this.el.questionText.textContent = SANDBOX_MODE.question;
    this.el.levelTag.textContent = '🧪 自由沙盒';
    this.el.levelTag.classList.add('sandbox');
    this.el.submitBtn.hidden = true;
    this.el.hintBtn.hidden = true;
    this.el.helperRow.classList.add('single');
    this.el.scienceCard.hidden = true;
    this.setFeedback('自由实验模式！点击上方快捷预设，或切换至「🏖️ 海陆风对流」探索昼夜风向反转！', 'ok');

    this.buildDynamicControlButtons();
    this.renderNav();
    this.syncPredictGateForContext();
    this.rebuildLiveChart(this.activeChartMode());
    this.placeDefaultProbeForScene();
    this.syncControls();
    this.updateLiveChart(true);
    this.refreshProbe();
    sound.speak('sandbox');
  }

  resetCurrent() {
    sound.playClick();
    if (this.isSandbox) {
      const bench = this.lab.sandboxScene;
      const mode = this.lab.conductionMode;
      this.lab = this.cloneState(SANDBOX_MODE.initialState);
      this.lab.sandboxScene = bench;
      this.lab.conductionMode = mode;
      this.resetMatchPhysics();
      this.setFeedback('已重置当前自由实验台参数，继续自由探索吧！', '');
      this.syncControls();
      this.updateLiveChart(true);
      this.refreshProbe();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  goNextLevel() {
    sound.playClick();
    if (this.levelIdx + 1 < LEVELS.length) {
      const prevChapter = LEVELS[this.levelIdx].chapter;
      const nextChapter = LEVELS[this.levelIdx + 1].chapter;
      this.loadLevel(this.levelIdx + 1, nextChapter !== prevChapter);
    } else {
      this.enterSandbox('seabreeze');
    }
  }

  buildDynamicControlButtons() {
    // 1. 沙盒装置按钮（7 大实验台含海陆风对流）
    this.el.sandboxBenchBtns.innerHTML = '';
    for (const bench of SANDBOX_BENCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = bench.id === 'seabreeze' ? 'seg-btn full-span' : 'seg-btn';
      btn.dataset.benchId = bench.id;
      btn.textContent = bench.label;
      btn.addEventListener('click', () => {
        sound.playClick();
        if (bench.id === 'handle') {
          this.lab.sandboxScene = 'conduction';
          this.lab.conductionMode = 'handle';
          this.lab.burnerOn = true;
          this.lab.elapsedSec = 18;
        } else {
          this.lab.sandboxScene = bench.id;
          if (bench.id === 'conduction') {
            this.lab.conductionMode = 'race';
            this.lab.elapsedSec = 0;
            this.lab.burnerOn = true;
            this.resetMatchPhysics();
          }
        }
        this.syncPredictGateForContext();
        this.rebuildLiveChart(this.activeChartMode());
        this.placeDefaultProbeForScene();
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      });
      this.el.sandboxBenchBtns.appendChild(btn);
    }

    // 2. 锅柄材质按钮
    this.el.handleGrid.innerHTML = '';
    for (const matId of MATERIAL_ORDER) {
      const mat = MATERIALS[matId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mat-btn';
      btn.dataset.matId = matId;
      btn.innerHTML = `<span>${mat.emoji} ${mat.name}</span><span class="tested-tag" hidden>✓</span>`;
      btn.addEventListener('click', () => {
        this.lab.handleMaterial = matId;
        if (!this.lab.testedHandles.includes(matId)) {
          this.lab.testedHandles.push(matId);
        }
        sound.playThermometerBeep();
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      });
      this.el.handleGrid.appendChild(btn);
    }

    // 3. 太阳吸热杯子颜色按钮
    this.el.solarColorGrid.innerHTML = '';
    for (const colorId of SOLAR_COLOR_ORDER) {
      const c = SOLAR_COLORS[colorId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mat-btn';
      btn.dataset.solarId = colorId;
      btn.innerHTML = `<span>${c.emoji} ${c.shortName}</span><span class="tested-tag" hidden>✓</span>`;
      btn.addEventListener('click', () => {
        this.lab.solarColor = colorId;
        if (!this.lab.testedSolarColors.includes(colorId)) {
          this.lab.testedSolarColors.push(colorId);
        }
        sound.playThermometerBeep();
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      });
      this.el.solarColorGrid.appendChild(btn);
    }

    // 4. 保温杯内胆按钮
    this.el.cupMatBtns.innerHTML = '';
    for (const cup of Object.values(CUP_MATERIALS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.cupId = cup.id;
      btn.textContent = `${cup.emoji} ${cup.name}`;
      btn.addEventListener('click', () => {
        this.lab.cupMaterial = cup.id;
        sound.playThermometerBeep();
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      });
      this.el.cupMatBtns.appendChild(btn);
    }

    // 5. 保温杯隔热外套按钮
    this.el.wrapMatBtns.innerHTML = '';
    for (const wrap of Object.values(WRAP_MATERIALS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.wrapId = wrap.id;
      btn.textContent = `${wrap.emoji} ${wrap.name}`;
      btn.addEventListener('click', () => {
        this.lab.wrapMaterial = wrap.id;
        sound.playThermometerBeep();
        this.syncControls();
        this.updateLiveChart(true);
        this.refreshProbe();
      });
      this.el.wrapMatBtns.appendChild(btn);
    }

    // 6. 科学结论选择题按钮
    this.el.choiceList.innerHTML = '';
    const cfg = this.currentConfig();
    if (!this.isSandbox && Array.isArray(cfg.choices) && cfg.choices.length > 0) {
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.dataset.choiceId = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.lab.selectedChoice = ch.id;
          this.syncControls();
        });
        this.el.choiceList.appendChild(btn);
      }
    }
  }

  syncControls() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();
    const controls = new Set(cfg.controls || []);
    const snap = computeLabSnapshot(this.lab, this.isSandbox ? null : cfg);

    this.el.thermalBtn.classList.toggle('active', this.lab.thermalView);
    this.el.thermalBtn.setAttribute('aria-pressed', String(this.lab.thermalView));
    this.el.thermalBtn.textContent = this.lab.thermalView ? '🌡️ 红外热成像视图：开' : '🌡️ 红外热成像视图：关';
    this.el.canvasFrame.classList.toggle('thermal-on', this.lab.thermalView);
    this.syncMicroToggleUI();

    this.el.ctrlSandboxBench.hidden = !this.isSandbox;
    this.el.sandboxTelemetry.hidden = !this.isSandbox;

    const showBurner = this.isSandbox
      ? (scene === 'conduction' && condMode === 'race')
      : controls.has('burnerToggle');
    const showHandle = this.isSandbox
      ? (scene === 'conduction' && condMode === 'handle')
      : controls.has('handleSelect');
    const showHeater = this.isSandbox
      ? scene === 'convection'
      : controls.has('heaterPlacement');
    const showBalloon = this.isSandbox
      ? scene === 'balloon'
      : controls.has('balloonBurner');
    const showSolar = this.isSandbox
      ? scene === 'solar'
      : (controls.has('sunToggle') || controls.has('solarCupSelect'));
    const showCup = this.isSandbox
      ? scene === 'thermos'
      : controls.has('cupSelect');
    const showWrap = this.isSandbox
      ? scene === 'thermos'
      : controls.has('wrapSelect');
    const showLid = this.isSandbox ? scene === 'thermos' : controls.has('lidToggle');
    const showFoil = this.isSandbox ? scene === 'thermos' : controls.has('foilToggle');
    const showToggles = showLid || showFoil;
    const showSeabreeze = this.isSandbox && scene === 'seabreeze';
    const showChoice = !this.isSandbox && controls.has('choice') && Array.isArray(cfg.choices);

    this.el.ctrlBurner.hidden = !showBurner;
    this.el.ctrlHandle.hidden = !showHandle;
    this.el.ctrlHeater.hidden = !showHeater;
    this.el.ctrlBalloon.hidden = !showBalloon;
    this.el.ctrlSolar.hidden = !showSolar;
    this.el.ctrlThermosCup.hidden = !showCup;
    this.el.ctrlThermosWrap.hidden = !showWrap;
    this.el.ctrlThermosToggles.hidden = !showToggles;
    this.el.lidToggleBtn.hidden = !showLid;
    this.el.foilToggleBtn.hidden = !showFoil;
    if (this.el.ctrlSeabreeze) this.el.ctrlSeabreeze.hidden = !showSeabreeze;
    this.el.ctrlChoice.hidden = !showChoice;

    const toggleGrid = this.el.ctrlThermosToggles.querySelector('.toggle-grid');
    if (toggleGrid) {
      toggleGrid.classList.toggle('single', showLid !== showFoil);
    }

    // 1. 沙盒装置高亮
    if (this.isSandbox) {
      const currentBenchId = scene === 'conduction' && condMode === 'handle' ? 'handle' : scene;
      const benchObj = SANDBOX_BENCHES.find((b) => b.id === currentBenchId);
      this.el.sandboxBenchVal.textContent = benchObj ? benchObj.label : '自由探索';
      for (const btn of this.el.sandboxBenchBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.benchId === currentBenchId);
      }
    }

    // 2. 酒精灯状态
    if (showBurner) {
      this.el.burnerTimeVal.textContent = `已加热 ${this.lab.elapsedSec.toFixed(1)} s`;
      this.el.burnerToggleBtn.textContent = this.lab.burnerOn ? '🧯 熄灭酒精灯' : '🔥 点燃酒精灯';
      this.el.burnerToggleBtn.classList.toggle('lit', this.lab.burnerOn);
      this.el.speedToggleBtn.textContent = `⏩ ${this.speedMultiplier}× 速率`;
      this.el.speedToggleBtn.classList.toggle('active', this.speedMultiplier !== 1);
      const droppedTotal = snap.conduction.rods.reduce((s, r) => s + r.droppedCount, 0);
      this.el.burnerDropSummary.textContent = this.lab.burnerOn
        ? `已融化掉落 ${droppedTotal} / 15 根火柴 · 切至「三通道曲线」看铜/铁/木温差`
        : '点击点燃酒精灯，观察五根导热棒上的蜡粘火柴谁先掉落！';
    }

    // 3. 锅柄材质状态
    if (showHandle) {
      const hr = snap.handleRod;
      const safeTag = hr.safetyLevel === 'safe' ? '清凉安全' : (hr.safetyLevel === 'warm' ? '温热注意' : '烫手危险');
      this.el.handleTempVal.textContent = `${hr.name}握柄 ${hr.gripTempC}℃ · ${safeTag}`;
      for (const btn of this.el.handleGrid.querySelectorAll('.mat-btn')) {
        const id = btn.dataset.matId;
        btn.classList.toggle('active', id === this.lab.handleMaterial);
        const tag = btn.querySelector('.tested-tag');
        if (tag) tag.hidden = !this.lab.testedHandles.includes(id);
      }
    }

    // 4. 烧杯对流状态
    if (showHeater) {
      const posNames = { bottom: '底部加热（强对流）', top: '顶部加热（上热下冷）', off: '已关闭' };
      this.el.heaterVal.textContent = posNames[this.lab.heaterPos] || '关闭';
      for (const btn of this.el.heaterButtons.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.heater === this.lab.heaterPos);
      }
      this.el.convectionMetrics.textContent = `上层 ${snap.convection.topTempC}℃ ｜ 底层 ${snap.convection.bottomTempC}℃ ｜ 温差 ${snap.convection.tempSpreadC}℃`;
    }

    // 5. 热气球控制状态
    if (showBalloon) {
      const conv = snap.convection;
      this.el.balloonSlider.value = String(Math.round(this.lab.burnerPower));
      this.el.balloonTempVal.textContent = `气囊 ${conv.innerTempC}℃`;
      const liftSign = conv.netLiftN >= 0 ? '+' : '';
      this.el.balloonMetrics.textContent = `内部密度 ${conv.innerDensityKgM3} kg/m³ (外部 ${conv.ambientDensityKgM3}) · 净升力 ${liftSign}${conv.netLiftN} N`;
    }

    // 6. 太阳辐射状态
    if (showSolar) {
      this.el.sunToggleBtn.textContent = this.lab.sunOn ? '🌙 关闭模拟太阳光' : '☀️ 打开模拟太阳光';
      this.el.sunToggleBtn.classList.toggle('lit', this.lab.sunOn);
      this.el.solarTempVal.textContent = `${snap.solar.finalTempC}℃ (+${snap.solar.deltaTempC}℃)`;
      for (const btn of this.el.solarColorGrid.querySelectorAll('.mat-btn')) {
        const id = btn.dataset.solarId;
        btn.classList.toggle('active', id === this.lab.solarColor);
        const tag = btn.querySelector('.tested-tag');
        if (tag) tag.hidden = !this.lab.testedSolarColors.includes(id);
      }
    }

    // 7. 保温杯控件状态
    if (showCup) {
      this.el.cupMatVal.textContent = CUP_MATERIALS[this.lab.cupMaterial]?.name || '玻璃杯';
      for (const btn of this.el.cupMatBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.cupId === this.lab.cupMaterial);
      }
    }

    if (showWrap) {
      this.el.wrapMatVal.textContent = WRAP_MATERIALS[this.lab.wrapMaterial]?.name || '无包裹';
      for (const btn of this.el.wrapMatBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.wrapId === this.lab.wrapMaterial);
      }
    }

    if (showToggles) {
      this.el.thermosFinalVal.textContent = `10分余温 ${snap.thermos.finalTempC}℃ (-${snap.thermos.tempDropC}℃)`;
      this.el.lidToggleBtn.classList.toggle('active', this.lab.hasLid);
      this.el.lidStateSub.textContent = this.lab.hasLid ? '已盖紧（阻挡对流）' : '当前：敞口散热';
      this.el.foilToggleBtn.classList.toggle('active', this.lab.hasFoil);
      this.el.foilStateSub.textContent = this.lab.hasFoil ? '已加装（反射辐射）' : '当前：未安装';
    }

    // 8. 海陆风昼夜时间轴控件状态
    if (showSeabreeze) {
      const sb = snap.seaBreeze;
      this.el.seaHourSlider.value = String(this.lab.seaHour);
      this.el.seaHourVal.textContent = `${sb.timeLabel} · ${sb.phaseLabel}`;
      this.el.seaAutoplayBtn.textContent = this.lab.seaAutoPlay ? '⏸ 暂停昼夜轮转' : '⏯ 开启昼夜自动轮转';
      this.el.seaAutoplayBtn.classList.toggle('lit', this.lab.seaAutoPlay);
      this.el.seabreezeMetrics.textContent = `沙土 ${sb.landTempC}℃ (c=830) ｜ 海水 ${sb.seaTempC}℃ (c=4186) ｜ ${sb.windLabel} ${sb.surfaceWindSpeedMs}m/s`;
      for (const btn of this.el.ctrlSeabreeze.querySelectorAll('[data-sea-jump]')) {
        const targetH = Number(btn.dataset.seaJump);
        btn.classList.toggle('active', Math.abs(this.lab.seaHour - targetH) < 0.8);
      }
    }

    // 9. 选择题同步
    if (showChoice) {
      for (const btn of this.el.choiceList.querySelectorAll('.choice-btn')) {
        const selected = btn.dataset.choiceId === this.lab.selectedChoice;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-checked', String(selected));
      }
    }

    this.syncStatusBadges(snap, scene, condMode);
  }

  syncStatusBadges(snap, scene, condMode) {
    const { badge1, badge2, badge3 } = this.el;
    badge1.className = 'status-pill';

    if (scene === 'conduction' && condMode === 'race') {
      const cu = snap.conduction.byId.copper;
      const wood = snap.conduction.byId.wood;
      badge1.classList.add(this.lab.burnerOn ? 'state-hot' : 'state-idle');
      badge1.textContent = this.lab.burnerOn ? `🔥 加热中 ${this.lab.elapsedSec.toFixed(1)}s` : '⏳ 待点燃酒精灯';
      badge2.textContent = `紫铜末端 ${cu.tipTempC}℃`;
      badge3.textContent = `木头末端 ${wood.tipTempC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🔥 紫铜末端', `${cu.tipTempC}℃`, '🪵 木头末端', `${wood.tipTempC}℃`, '🏆 紫铜首掉', `${cu.firstDropSec}s`, '📊 导热排序', '铜>铝>铁≫玻>木');
      }
    } else if (scene === 'conduction' && condMode === 'handle') {
      const hr = snap.handleRod;
      badge1.classList.add(hr.safetyLevel === 'safe' ? 'state-safe' : (hr.safetyLevel === 'warm' ? 'temp-pill' : 'state-hot'));
      badge1.textContent = hr.safetyLevel === 'safe' ? '✅ 握柄清凉安全' : (hr.safetyLevel === 'warm' ? '⚠️ 握柄微烫' : '🔥 握柄滚烫危险');
      badge2.textContent = `${hr.name}握柄 ${hr.gripTempC}℃`;
      badge3.textContent = hr.categoryLabel;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🍳 锅底温度', `${HOT_END_TEMP_C}℃`, '✋ 握柄温度', `${hr.gripTempC}℃`, '⚡ 导热系数 k', `${hr.k}`, '🛡️ 安全评估', hr.safetyLevel === 'safe' ? '清凉护手' : '注意烫手');
      }
    } else if (scene === 'convection') {
      const conv = snap.convection;
      badge1.classList.add(conv.heaterPos === 'bottom' ? 'state-hot' : (conv.heaterPos === 'top' ? 'state-cool' : 'state-idle'));
      badge1.textContent = conv.heaterPos === 'bottom' ? '🌀 红蓝强对流' : (conv.heaterPos === 'top' ? '🧊 上热下冷分层' : '⏹️ 水体静止');
      badge2.textContent = `上 ${conv.topTempC}℃ / 底 ${conv.bottomTempC}℃`;
      badge3.textContent = `均温 ${conv.avgTempC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('⬆️ 水面上层', `${conv.topTempC}℃`, '⬇️ 烧杯底层', `${conv.bottomTempC}℃`, '🌀 对流强度', `${Math.round(conv.circulationStrength * 100)}%`, '⚡ 加热效率', `${Math.round(conv.heatingEfficiency * 100)}%`);
      }
    } else if (scene === 'balloon') {
      const conv = snap.convection;
      badge1.classList.add(conv.aboveClouds ? 'state-safe' : (conv.canLift ? 'temp-pill' : 'state-cool'));
      badge1.textContent = conv.aboveClouds ? '☁️ 已飞越云端' : (conv.canLift ? '🎈 正在爬升' : '🌱 停在草地');
      badge2.textContent = `气囊 ${conv.innerTempC}℃`;
      badge3.textContent = `高度 ${Math.round(this.anim.balloonAltM)} m`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🔥 气囊内温', `${conv.innerTempC}℃`, '💨 内部密度', `${conv.innerDensityKgM3} kg/m³`, '⬆️ 向上浮力', `${conv.buoyantLiftN} N`, '📏 飞行高度', `${Math.round(this.anim.balloonAltM)} m`);
      }
    } else if (scene === 'solar') {
      const sol = snap.solar;
      badge1.classList.add(sol.sunOn ? 'state-hot' : 'state-idle');
      badge1.textContent = sol.sunOn ? '☀️ 太阳辐射开启' : '🌙 太阳灯关闭';
      badge2.textContent = `${sol.shortName} ${sol.finalTempC}℃`;
      badge3.textContent = `吸热率 ${Math.round(sol.absorptivity * 100)}%`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🌡️ 测温杯温', `${sol.finalTempC}℃`, '📈 升温幅度', `+${sol.deltaTempC}℃`, '☀️ 吸热率', `${Math.round(sol.absorptivity * 100)}%`, '🪞 反射率', `${Math.round(sol.reflectivity * 100)}%`);
      }
    } else if (scene === 'seabreeze') {
      const sb = snap.seaBreeze;
      badge1.classList.add(sb.regime === 'sea_breeze' ? 'state-hot' : (sb.regime === 'land_breeze' ? 'state-cool' : 'state-idle'));
      badge1.textContent = `${sb.isDaytime ? '☀️' : '🌙'} ${sb.timeLabel} ${sb.phaseLabel}`;
      badge2.textContent = `陆 ${sb.landTempC}℃ / 海 ${sb.seaTempC}℃`;
      badge3.textContent = `风速 ${sb.surfaceWindSpeedMs} m/s`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🏜️ 沙土陆温', `${sb.landTempC}℃`, '🌊 海洋水温', `${sb.seaTempC}℃`, '💨 近地面风', sb.regime === 'sea_breeze' ? '海→陆' : (sb.regime === 'land_breeze' ? '陆→海' : '静风'), '📏 温差 ΔT', `${sb.deltaTempC >= 0 ? '+' : ''}${sb.deltaTempC}℃`);
      }
    } else {
      const th = snap.thermos;
      badge1.classList.add(th.finalTempC >= 78 ? 'state-safe' : (th.finalTempC <= 48 ? 'state-cool' : 'temp-pill'));
      badge1.textContent = th.finalTempC >= 78 ? '🛡️ 超级保温' : (th.finalTempC <= 48 ? '❄️ 极速散热' : '🧋 常规保温');
      badge2.textContent = `10分余温 ${th.finalTempC}℃`;
      badge3.textContent = `降温 -${th.tempDropC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🌡️ 10分余温', `${th.finalTempC}℃`, '📉 散失系数', `${th.lossCoeff.toFixed(3)}/分`, '🛡️ 保温评分', `${th.insulationScore} 分`, '💨 对流/辐射', `${th.hasLid ? '盖封' : '敞口'}·${th.hasFoil ? '铝箔' : '无箔'}`);
      }
    }
  }

  setSandboxTelemetry(k1, v1, k2, v2, k3, v3, k4, v4) {
    this.el.teleK1.textContent = k1;
    this.el.teleV1.textContent = v1;
    this.el.teleK2.textContent = k2;
    this.el.teleV2.textContent = v2;
    this.el.teleK3.textContent = k3;
    this.el.teleV3.textContent = v3;
    this.el.teleK4.textContent = k4;
    this.el.teleV4.textContent = v4;
  }

  setFeedback(text, kind = '') {
    this.el.feedbackBox.textContent = text;
    this.el.feedbackBox.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  showHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed++;
    sound.playHint();
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
    sound.speak('hint', level.hint);
  }

  submitExperiment() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const result = evaluateMission(this.lab, level);

    if (!result.passed) {
      this.wrongAttempts++;
      sound.playWrong();
      this.setFeedback(`🧐 ${result.feedback}`, 'err');
      sound.speak('wrong', result.feedback);
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    const prev = this.progress[level.id] || 0;
    if (stars > prev) {
      this.progress[level.id] = stars;
      this.saveProgress();
    }

    // 揭晓 POE 猜想 vs 实测对照
    this.predictGate?.reveal();

    sound.playWin();
    this.setFeedback(`🎉 ${result.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

    this.el.scienceTitle.textContent = level.scienceCard.title;
    this.el.scienceBody.textContent = level.scienceCard.body;
    this.el.scienceFormula.textContent = level.scienceCard.formula;
    this.el.nextBtn.textContent = this.levelIdx + 1 < LEVELS.length ? '下一关 ➔' : '进入自由实验台（海陆风） 🧪';
    this.el.scienceCard.hidden = false;

    this.renderNav();
    const voiceKeyByScene = {
      conduction: 'conduction',
      convection: 'convection',
      balloon: 'balloon',
      solar: 'solar',
      thermos: 'thermos',
    };
    sound.speak(level.id === 12 ? 'win' : (voiceKeyByScene[level.scene] || 'win'), result.feedback);
  }

  // ==================== 60fps 实时模拟循环 ====================

  startLoop() {
    const tick = (now) => {
      const dtRaw = this.lastFrame ? (now - this.lastFrame) / 1000 : 1 / 60;
      this.lastFrame = now;
      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(dtRaw) : Math.min(0.05, Math.max(0.001, dtRaw));
      if (effDt > 0) {
        this.advanceSimulation(effDt);
      }
      this.render();
      if (this.workbench?.getTab() === 'guide') {
        this.renderMicroCanvas();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  advanceSimulation(dt) {
    this.time += dt;
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();

    // 0. 微观自由电子运动更新
    this.updateMicroElectrons(dt);

    // 1. 导热棒竞速时间推进 + 掉落火柴重力物理
    if (scene === 'conduction' && condMode === 'race') {
      if (this.lab.burnerOn && this.lab.elapsedSec < 35) {
        this.lab.elapsedSec = Math.min(35, this.lab.elapsedSec + dt);
        const sim = simulateConductionRods({
          materials: MATERIAL_ORDER,
          elapsedSec: this.lab.elapsedSec,
          burnerOn: true,
        });
        sim.rods.forEach((rod, rodIdx) => {
          const rodY = 66 + rodIdx * 58;
          rod.matches.forEach((m) => {
            const key = `${rod.id}:${m.index}`;
            if (m.dropped && !this.anim.droppedKeys.has(key)) {
              this.anim.droppedKeys.add(key);
              const mx = 126 + m.position * 340;
              this.anim.fallingMatches.push({
                x: mx,
                y: rodY + 18,
                vx: (Math.random() - 0.5) * 32,
                vy: 15,
                angle: 0.25,
                vAngle: (Math.random() > 0.5 ? 1 : -1) * (2.5 + Math.random() * 2),
                bounced: false,
              });
              sound.playMatchDrop(this.anim.dropSoundCount++);
            }
          });
        });

        if (Math.floor(this.time * 8) !== Math.floor((this.time - dt) * 8)) {
          this.syncControls();
          this.updateLiveChart(false);
          this.refreshProbe();
        }
      }

      for (const fm of this.anim.fallingMatches) {
        if (fm.y < 354) {
          fm.vy += 460 * dt;
          fm.x += fm.vx * dt;
          fm.y += fm.vy * dt;
          fm.angle += fm.vAngle * dt;
          if (fm.y >= 354) {
            fm.y = 354;
            if (!fm.bounced && Math.abs(fm.vy) > 65) {
              fm.vy = -fm.vy * 0.24;
              fm.vx *= 0.55;
              fm.vAngle *= 0.4;
              fm.bounced = true;
            } else {
              fm.vy = 0;
              fm.vx = 0;
              fm.vAngle = 0;
              fm.angle = Math.PI * 0.5;
            }
          }
        }
      }
    }

    // 2. 烧杯对流时间与粒子循环更新
    if (scene === 'convection') {
      if (this.lab.heaterPos !== 'off' && this.lab.convectionSec < 32) {
        this.lab.convectionSec = Math.min(32, this.lab.convectionSec + dt * 1.4);
        if (Math.floor(this.time * 5) !== Math.floor((this.time - dt) * 5)) {
          this.syncControls();
          this.updateLiveChart(false);
          this.refreshProbe();
        }
      }
      this.updateConvectionParticles(dt);
    }

    // 3. 热气球平滑浮力高度插值
    if (scene === 'balloon') {
      const conv = computeConvection({ burnerPower: this.lab.burnerPower });
      const speed = this.reducedMotion ? 6 : 2.6;
      this.anim.balloonAltM = lerp(this.anim.balloonAltM, conv.targetAltitudeM, clamp(dt * speed, 0, 1));
      if (Math.abs(this.anim.balloonAltM - conv.targetAltitudeM) > 0.3 && Math.floor(this.time * 6) !== Math.floor((this.time - dt) * 6)) {
        this.el.badge3.textContent = `高度 ${Math.round(this.anim.balloonAltM)} m`;
        this.refreshProbe();
      }
    }

    // 4. 保温杯蒸汽粒子更新
    if (scene === 'thermos') {
      for (const sp of this.anim.steamParticles) {
        sp.y += sp.speed * dt * (this.reducedMotion ? 0.25 : 1);
        if (sp.y > 90) sp.y = 0;
      }
    }

    // 5. 海陆风昼夜环流与风车/粒子更新
    if (scene === 'seabreeze') {
      if (this.lab.seaAutoPlay) {
        this.lab.seaHour = (this.lab.seaHour + dt * 1.35) % 24;
        const sbNow = computeSeaBreezeState(this.lab.seaHour);
        if (sbNow.regime === 'sea_breeze') this.seaVisitedDay = true;
        if (sbNow.regime === 'land_breeze') this.seaVisitedNight = true;
        if (this.seaVisitedDay && this.seaVisitedNight) {
          this.predictGate?.reveal();
        }
        if (Math.floor(this.time * 8) !== Math.floor((this.time - dt) * 8)) {
          this.syncControls();
          this.updateLiveChart(false);
          this.refreshProbe();
        }
      }
      const sb = computeSeaBreezeState(this.lab.seaHour);
      const motionScale = this.reducedMotion ? 0.2 : 1;
      const windSpin = sb.surfaceWindDir * (0.6 + sb.surfaceWindSpeedMs * 0.55) * motionScale;
      this.anim.windmillAngle += windSpin * dt;
      const loopSpeed = (0.04 + sb.circulationStrength * 0.22) * motionScale;
      for (const wp of this.anim.seaWindParticles) {
        if (sb.surfaceWindDir !== 0) {
          wp.u = (wp.u + loopSpeed * dt) % 1;
        }
      }
    }
  }

  updateMicroElectrons(dt) {
    const scale = this.reducedMotion ? 0.25 : 1;
    const speedFactor = this.microMetalId === 'copper' ? 1.25 : 0.72;
    for (const e of this.anim.microElectrons) {
      e.x += e.vx * speedFactor * scale * dt;
      e.y += Math.sin(this.time * 6 + e.phase) * 0.22 * scale * dt;
      if (e.x > 0.96) {
        e.x = 0.04;
        e.y = 0.14 + Math.random() * 0.72;
      }
      e.y = clamp(e.y, 0.12, 0.88);
    }
  }

  updateConvectionParticles(dt) {
    const motionScale = this.reducedMotion ? 0.2 : 1;
    const pos = this.lab.heaterPos;
    const conv = computeConvection({ heaterPos: pos, elapsedSec: this.lab.convectionSec });

    for (const p of this.anim.convectionParticles) {
      if (pos === 'bottom') {
        const dxCenter = p.x - 0.5;
        const speed = (0.16 + 0.34 * conv.circulationStrength) * motionScale;
        if (Math.abs(dxCenter) < 0.22 && p.y > 0.12) {
          p.y -= speed * 1.15 * dt;
          p.x += Math.sin(this.time * 3 + p.phase) * 0.04 * dt;
          p.temp = lerp(p.temp, conv.topTempC + 6, dt * 1.8);
        } else if (p.y <= 0.18) {
          p.x += (dxCenter >= 0 ? 1 : -1) * speed * 1.05 * dt;
          p.y += 0.06 * speed * dt;
          p.temp = lerp(p.temp, conv.topTempC, dt * 1.2);
        } else if (Math.abs(dxCenter) >= 0.22 && p.y < 0.86) {
          p.y += speed * 0.92 * dt;
          p.temp = lerp(p.temp, Math.max(AMBIENT_TEMP_C, conv.bottomTempC - 10), dt * 1.4);
        } else {
          p.x -= Math.sign(dxCenter || 1) * speed * 1.1 * dt;
          p.y -= 0.06 * speed * dt;
          p.temp = lerp(p.temp, conv.midTempC, dt * 1.5);
        }
        p.x = clamp(p.x, 0.06, 0.94);
        p.y = clamp(p.y, 0.06, 0.94);
      } else if (pos === 'top') {
        p.x = clamp(p.x + Math.sin(this.time * 2 + p.phase) * 0.02 * motionScale * dt, 0.06, 0.94);
        p.y = clamp(p.y + Math.cos(this.time * 1.6 + p.phase) * 0.01 * motionScale * dt, 0.06, 0.94);
        const layerT = p.y < 0.32
          ? conv.topTempC
          : (p.y < 0.62 ? conv.midTempC : conv.bottomTempC);
        p.temp = lerp(p.temp, layerT, dt * 2.5);
      } else {
        p.x = clamp(p.x + Math.sin(this.time + p.phase) * 0.008 * motionScale * dt, 0.06, 0.94);
        p.temp = lerp(p.temp, AMBIENT_TEMP_C, dt * 2.5);
      }
    }
  }

  // ==================== Canvas 绘图总调度 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();
    const ir = this.lab.thermalView;

    this.drawBackdrop(ctx, ir, scene);

    if (scene === 'conduction' && condMode === 'race') {
      this.drawConductionRace(ctx, ir);
    } else if (scene === 'conduction' && condMode === 'handle') {
      this.drawPanHandle(ctx, ir);
    } else if (scene === 'convection') {
      this.drawConvectionBeaker(ctx, ir);
    } else if (scene === 'balloon') {
      this.drawHotAirBalloon(ctx, ir);
    } else if (scene === 'solar') {
      this.drawSolarWarming(ctx, ir);
    } else if (scene === 'seabreeze') {
      this.drawSeaBreezeBench(ctx, ir);
    } else {
      this.drawThermosDesigner(ctx, ir);
    }

    if (ir) {
      const range = scene === 'solar'
        ? [20, 55]
        : (scene === 'seabreeze' ? [12, 40] : (scene === 'thermos' ? [20, 95] : [20, 120]));
      this.drawThermalHUD(ctx, range[0], range[1]);
    }

    // 主舞台微观导热放大镜悬浮窗
    if (this.microOverlayOn) {
      this.drawStageMicroscopeInset(ctx);
    }

    // FLIR 激光点温准星叠加指示与热流矢量箭头
    if (this.probe?.isEnabled() && this.lastProbeSample) {
      this.drawProbeOverlay(ctx, this.lastProbeSample);
    }
  }

  drawBackdrop(ctx, ir, scene) {
    if (ir) {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#040714');
      grad.addColorStop(1, '#0b122b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // FLIR 精密热成像坐标网
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.12)';
      ctx.lineWidth = 1;
      for (let x = 40; x < W - 45; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 40; y < H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W - 45, y);
        ctx.stroke();
      }
      return;
    }

    if (scene === 'seabreeze') {
      return; // 由 drawSeaBreezeBench 绘制昼夜动态天空与海陆
    }

    if (scene === 'balloon') {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#0c4a6e');
      sky.addColorStop(0.5, '#0284c7');
      sky.addColorStop(1, '#bae6fd');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      return;
    }

    // 暗室光学/热工仪器台（与 dark workbench 浑然一体、高对比度）
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#091121');
    bg.addColorStop(0.76, '#101d35');
    bg.addColorStop(1, '#162642');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 细微毫米方格线
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.065)';
    ctx.lineWidth = 1;
    for (let x = 32; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 344);
      ctx.stroke();
    }
    for (let y = 32; y < 344; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 暗金属防烫实验台台面
    const benchGrad = ctx.createLinearGradient(0, 344, 0, H);
    benchGrad.addColorStop(0, '#1e2f4d');
    benchGrad.addColorStop(1, '#0f192d');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, 344, W, 36);
    ctx.fillStyle = 'rgba(251, 146, 60, 0.45)';
    ctx.fillRect(0, 344, W, 2);
  }

  drawThermalHUD(ctx, minTemp = 20, maxTemp = 120) {
    // FLIR 取景四角标线
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
    ctx.lineWidth = 2;
    const corners = [
      [8, 8, 1, 1],
      [W - 50, 8, -1, 1],
      [8, H - 8, 1, -1],
      [W - 50, H - 8, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 14, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * 14);
      ctx.stroke();
    }
    ctx.restore();

    // 顶部 FLIR IR 仪器标识
    roundRectPath(ctx, 14, 10, 142, 24, 8);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(this.time * 5);
    ctx.fillStyle = `rgba(239, 68, 68, ${this.reducedMotion ? 1 : pulse})`;
    ctx.beginPath();
    ctx.arc(26, 22, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('FLIR IR · ε=0.95', 36, 26);

    // 右侧伪彩色 Ironbow 温度色标尺
    const barX = W - 34;
    const barY = 50;
    const barW = 14;
    const barH = 264;
    const grad = ctx.createLinearGradient(0, barY + barH, 0, barY);
    grad.addColorStop(0, tempToThermalRGB(minTemp, minTemp, maxTemp).css);
    grad.addColorStop(0.25, tempToThermalRGB(lerp(minTemp, maxTemp, 0.25), minTemp, maxTemp).css);
    grad.addColorStop(0.52, tempToThermalRGB(lerp(minTemp, maxTemp, 0.52), minTemp, maxTemp).css);
    grad.addColorStop(0.78, tempToThermalRGB(lerp(minTemp, maxTemp, 0.78), minTemp, maxTemp).css);
    grad.addColorStop(1, tempToThermalRGB(maxTemp, minTemp, maxTemp).css);

    roundRectPath(ctx, barX - 10, barY - 22, 40, barH + 44, 9);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    roundRectPath(ctx, barX, barY, barW, barH, 5);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${maxTemp}℃`, barX + barW / 2, barY - 7);
    const midLabel = `${Math.round((minTemp + maxTemp) / 2)}℃`;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(7, 13, 24, 0.95)';
    ctx.strokeText(midLabel, barX + barW / 2, barY + barH / 2 + 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(midLabel, barX + barW / 2, barY + barH / 2 + 3);
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(`${minTemp}℃`, barX + barW / 2, barY + barH + 14);
  }

  drawProbeOverlay(ctx, sample) {
    const { px, py, fluxAngleDeg, accent } = sample;
    ctx.save();
    // 细微 FLIR 红外十字准线
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px - 28, py);
    ctx.lineTo(px + 28, py);
    ctx.moveTo(px, py - 28);
    ctx.lineTo(px, py + 28);
    ctx.stroke();
    ctx.setLineDash([]);

    // 局域热流方向矢量小箭头
    if (Number.isFinite(fluxAngleDeg)) {
      const rad = (fluxAngleDeg * Math.PI) / 180;
      const r0 = 20;
      const r1 = 38;
      const x0 = px + Math.cos(rad) * r0;
      const y0 = py + Math.sin(rad) * r0;
      const x1 = px + Math.cos(rad) * r1;
      const y1 = py + Math.sin(rad) * r1;
      ctx.strokeStyle = accent || '#fbbf24';
      ctx.fillStyle = accent || '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - Math.cos(rad - 0.5) * 7, y1 - Math.sin(rad - 0.5) * 7);
      ctx.lineTo(x1 - Math.cos(rad + 0.5) * 7, y1 - Math.sin(rad + 0.5) * 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawFlame(ctx, cx, baseY, scale = 1, ir = false) {
    const jitter = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 2.4 * scale;
    const stretch = this.reducedMotion ? 1 : 0.94 + 0.12 * Math.sin(this.time * 24 + 1);
    const h = 34 * scale * stretch;
    const w = 15 * scale;

    ctx.save();
    const glow = ctx.createRadialGradient(cx, baseY - h * 0.4, 2, cx, baseY - h * 0.4, 34 * scale);
    glow.addColorStop(0, ir ? 'rgba(255, 80, 50, 0.6)' : 'rgba(251, 146, 60, 0.52)');
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, baseY - h * 0.4, 34 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.quadraticCurveTo(cx - w, baseY - h * 0.38, cx + jitter, baseY - h);
    ctx.quadraticCurveTo(cx + w, baseY - h * 0.38, cx, baseY);
    ctx.fillStyle = ir ? '#ff3b30' : '#f97316';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, baseY - 2);
    ctx.quadraticCurveTo(cx - w * 0.58, baseY - h * 0.34, cx + jitter * 0.5, baseY - h * 0.72);
    ctx.quadraticCurveTo(cx + w * 0.58, baseY - h * 0.34, cx, baseY - 2);
    ctx.fillStyle = ir ? '#fde047' : '#facc15';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, baseY - 6 * scale, 4.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = ir ? '#ffffff' : '#60a5fa';
    ctx.fill();
    ctx.restore();
  }

  // ==================== 场景 1A：五棒热传导比赛台 ====================

  drawConductionRace(ctx, ir) {
    const sim = simulateConductionRods({
      materials: MATERIAL_ORDER,
      elapsedSec: this.lab.elapsedSec,
      burnerOn: this.lab.burnerOn,
    });

    ctx.fillStyle = '#f8fafc';
    ctx.font = ir ? 'bold 11.5px sans-serif' : 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      ir ? '五棒热传导竞赛台 (0–20cm · 熔点55℃)' : '热传导五棒竞赛台（x = 0 → 20 cm · 石蜡熔点 55℃）',
      ir ? 316 : 316,
      25,
    );

    const timerX = ir ? 476 : 514;
    roundRectPath(ctx, timerX, 10, 106, 24, 12);
    ctx.fillStyle = this.lab.burnerOn ? '#dc2626' : '#334155';
    ctx.fill();
    ctx.strokeStyle = this.lab.burnerOn ? '#fca5a5' : '#64748b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⏱ ${this.lab.elapsedSec.toFixed(1)} s`, timerX + 53, 26);

    // 底部 0..20cm 刻度标尺
    const rodStartX = 124;
    const rodLen = 340;
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.36)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rodStartX, 340);
    ctx.lineTo(rodStartX + rodLen, 340);
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    for (const cm of [0, 5, 10, 15, 20]) {
      const tx = rodStartX + (cm / 20) * rodLen;
      ctx.beginPath();
      ctx.moveTo(tx, 336);
      ctx.lineTo(tx, 344);
      ctx.stroke();
      ctx.fillText(`${cm}cm`, tx, 356);
    }

    // 左侧金属导热加热柱
    const heaterX = 96;
    const hotTemp = sim.rods[0]?.hotEndTempC ?? AMBIENT_TEMP_C;
    roundRectPath(ctx, heaterX, 50, 28, 266, 8);
    if (ir) {
      ctx.fillStyle = tempToThermalRGB(hotTemp, 20, 120).css;
    } else {
      const mGrad = ctx.createLinearGradient(heaterX, 50, heaterX + 28, 50);
      mGrad.addColorStop(0, this.lab.burnerOn ? '#ea580c' : '#64748b');
      mGrad.addColorStop(0.5, this.lab.burnerOn ? '#fdba74' : '#cbd5e1');
      mGrad.addColorStop(1, this.lab.burnerOn ? '#c2410c' : '#475569');
      ctx.fillStyle = mGrad;
    }
    ctx.fill();
    ctx.strokeStyle = ir ? '#f8fafc' : '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 酒精灯
    const lampX = 110;
    const lampY = 342;
    if (this.lab.burnerOn) {
      this.drawFlame(ctx, lampX, 326, 1.05, ir);
    }
    ctx.beginPath();
    ctx.moveTo(lampX - 24, lampY);
    ctx.lineTo(lampX - 18, lampY - 22);
    ctx.lineTo(lampX + 18, lampY - 22);
    ctx.lineTo(lampX + 24, lampY);
    ctx.closePath();
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(lampX - 7, lampY - 27, 14, 6);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔥 酒精灯', 52, lampY - 5);

    const rankedRods = sim.rods
      .filter((r) => r.droppedCount > 0)
      .sort((a, b) => a.firstDropSec - b.firstDropSec);
    const rankMap = new Map(rankedRods.map((r, i) => [r.id, i + 1]));

    const rodH = 18;
    sim.rods.forEach((rod, idx) => {
      const mat = MATERIALS[rod.id];
      const y = 66 + idx * 58;

      // 左侧材质名称标签（暗室高对比度）
      roundRectPath(ctx, 14, y - 4, 76, 26, 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 184, 232, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${mat.emoji} ${mat.name}`, 52, y + 13);

      const rodGrad = ctx.createLinearGradient(rodStartX, y, rodStartX + rodLen, y);
      const count = rod.nodeTemps.length;
      for (let n = 0; n < count; n++) {
        const stop = n / (count - 1);
        const temp = rod.nodeTemps[n];
        if (ir) {
          rodGrad.addColorStop(stop, tempToThermalRGB(temp, 20, 120).css);
        } else {
          const heatAlpha = clamp((temp - 42) / 78, 0, 0.72);
          rodGrad.addColorStop(stop, heatAlpha > 0.04 ? this.blendHexWithHot(mat.color, heatAlpha) : mat.color);
        }
      }

      roundRectPath(ctx, rodStartX, y, rodLen, rodH, 6);
      ctx.fillStyle = rodGrad;
      ctx.fill();
      ctx.strokeStyle = ir ? 'rgba(255,255,255,0.52)' : 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      if (!ir) {
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(rodStartX + 4, y + 3, rodLen - 8, 4);
      }

      // 3 根蜡粘火柴
      rod.matches.forEach((m) => {
        if (m.dropped) return;
        const mx = rodStartX + m.position * rodLen;
        const waxStretch = m.waxMeltProgress * 5;

        ctx.fillStyle = ir ? tempToThermalRGB(m.tempC, 20, 120).css : '#fef9c3';
        ctx.beginPath();
        ctx.ellipse(mx, y + rodH + 2 + waxStretch * 0.35, 5, 4 + waxStretch * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        const wobble = m.waxMeltProgress > 0.7 && !this.reducedMotion
          ? Math.sin(this.time * 22 + idx) * 0.14
          : 0;
        ctx.save();
        ctx.translate(mx, y + rodH + 4 + waxStretch * 0.5);
        ctx.rotate(0.18 + wobble);
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(-1.8, 0, 3.6, 20);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.ellipse(0, 21, 3.4, 4.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 右侧 OLED 末端温度计 + 名次奖牌
      const infoX = rodStartX + rodLen + 10;
      const badgeW = ir ? 104 : 132;
      roundRectPath(ctx, infoX, y - 4, badgeW, 26, 8);
      ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
      ctx.fill();
      ctx.strokeStyle = rod.tipTempC >= 45 ? '#fb923c' : 'rgba(148, 184, 232, 0.35)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      const rank = rankMap.get(rod.id);
      const medal = rank === 1 ? '🥇' : (rank === 2 ? '🥈' : (rank === 3 ? '🥉' : ''));
      ctx.fillStyle = rod.tipTempC >= 55 ? '#fb7185' : (rod.tipTempC >= 35 ? '#fbbf24' : '#7dd3fc');
      ctx.font = 'bold 12px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${rod.tipTempC.toFixed(1)}℃ ${medal}`, infoX + 8, y + 13);

      if (!ir) {
        ctx.fillStyle = rod.droppedCount > 0 ? '#fdba74' : '#94a3b8';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`掉 ${rod.droppedCount}/3`, infoX + badgeW - 7, y + 13);
      }
    });

    for (const fm of this.anim.fallingMatches) {
      ctx.save();
      ctx.translate(fm.x, fm.y);
      ctx.rotate(fm.angle);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-1.8, -10, 3.6, 20);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.ellipse(0, 11, 3.4, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  blendHexWithHot(hex, alpha) {
    const clean = hex.replace('#', '');
    const r0 = parseInt(clean.slice(0, 2), 16) || 128;
    const g0 = parseInt(clean.slice(2, 4), 16) || 128;
    const b0 = parseInt(clean.slice(4, 6), 16) || 128;
    const r = Math.round(lerp(r0, 249, alpha));
    const g = Math.round(lerp(g0, 72, alpha));
    const b = Math.round(lerp(b0, 36, alpha));
    return `rgb(${r}, ${g}, ${b})`;
  }

  // ==================== 场景 1B：炒锅隔热锅柄实验室 ====================

  drawPanHandle(ctx, ir) {
    const sim = simulateConductionRods({
      materials: [this.lab.handleMaterial],
      elapsedSec: Math.max(18, this.lab.elapsedSec || 18),
      burnerOn: true,
    });
    const rod = sim.byId[this.lab.handleMaterial] || sim.rods[0];
    const mat = MATERIALS[rod.id];

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`炒锅锅柄防烫测试台 · 当前材质：${mat.emoji} ${mat.name}`, ir ? 378 : 320, 26);

    const stoveCx = 185;
    roundRectPath(ctx, 90, 290, 190, 42, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      this.drawFlame(ctx, stoveCx + i * 28, 290, 0.72, ir);
    }

    ctx.beginPath();
    ctx.moveTo(76, 178);
    ctx.lineTo(106, 258);
    ctx.lineTo(264, 258);
    ctx.lineTo(294, 178);
    ctx.closePath();
    ctx.fillStyle = ir ? tempToThermalRGB(118, 20, 120).css : '#334155';
    ctx.fill();
    ctx.strokeStyle = ir ? '#ffffff' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = ir ? '#ffedd5' : '#f59e0b';
    ctx.beginPath();
    ctx.ellipse(185, 184, 96, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('滚烫锅身 120℃ 🔥', 185, 224);

    ctx.strokeStyle = ir ? 'rgba(255, 220, 120, 0.7)' : 'rgba(251, 146, 60, 0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const sx = 128 + i * 38;
      const offset = this.reducedMotion ? 0 : (this.time * 28 + i * 16) % 36;
      ctx.beginPath();
      ctx.moveTo(sx, 166 - offset);
      ctx.quadraticCurveTo(sx + 6, 152 - offset, sx, 138 - offset);
      ctx.stroke();
    }

    const hx = 286;
    const hy = 182;
    const hw = 250;
    const hh = 26;
    const hGrad = ctx.createLinearGradient(hx, hy, hx + hw, hy);
    const nLen = rod.nodeTemps.length;
    for (let i = 0; i < nLen; i++) {
      const stop = i / (nLen - 1);
      const t = rod.nodeTemps[i];
      if (ir) {
        hGrad.addColorStop(stop, tempToThermalRGB(t, 20, 120).css);
      } else {
        const heatAlpha = clamp((t - 38) / 80, 0, 0.72);
        hGrad.addColorStop(stop, heatAlpha > 0.04 ? this.blendHexWithHot(mat.color, heatAlpha) : mat.color);
      }
    }

    roundRectPath(ctx, hx, hy, hw, hh, 11);
    ctx.fillStyle = hGrad;
    ctx.fill();
    ctx.strokeStyle = ir ? '#f8fafc' : 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const probeX = hx + hw * 0.28;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(probeX, hy - 40);
    ctx.lineTo(probeX, hy + 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const cardW = 204;
    const cardX = clamp(probeX - cardW / 2, 290, ir ? 384 : 412);
    const cardY = 64;
    roundRectPath(ctx, cardX, cardY, cardW, 76, 14);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    const borderCol = rod.safetyLevel === 'safe' ? '#34d399' : (rod.safetyLevel === 'warm' ? '#fbbf24' : '#f87171');
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`✋ 手握处测温（${mat.name}）`, cardX + cardW / 2, cardY + 21);

    ctx.fillStyle = borderCol;
    ctx.font = '900 22px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${rod.gripTempC.toFixed(1)} ℃`, cardX + cardW / 2, cardY + 49);

    const statusMsg = rod.safetyLevel === 'safe'
      ? '✅ 清凉不烫手 · 隔热优秀'
      : (rod.safetyLevel === 'warm' ? '⚠️ 略微发烫 · 导热较慢' : '🔥 严重烫手 · 良导体危险！');
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(statusMsg, cardX + cardW / 2, cardY + 67);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`材料分类：${rod.categoryLabel}（导热系数 k = ${rod.k} W/m·K）`, hx + hw / 2, hy + 56);
  }

  // ==================== 场景 2A：烧杯热对流 ====================

  drawConvectionBeaker(ctx, ir) {
    const conv = computeConvection({
      heaterPos: this.lab.heaterPos,
      elapsedSec: this.lab.convectionSec,
    });

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    const modeLabel = conv.heaterPos === 'bottom'
      ? '底部加热：热水上升 · 冷水下沉（强对流循环）'
      : (conv.heaterPos === 'top' ? '顶部加热：热水滞留水面 · 杯底冰凉（无循环）' : '加热器关闭：烧杯内水温均匀静止');
    ctx.fillText(modeLabel, ir ? 380 : 320, 26);

    const bx = 198;
    const by = 78;
    const bw = 224;
    const bh = 236;
    const waterTopY = by + 26;
    const waterH = bh - 32;

    const wGrad = ctx.createLinearGradient(0, waterTopY, 0, waterTopY + waterH);
    if (ir) {
      wGrad.addColorStop(0, tempToThermalRGB(conv.topTempC, 20, 100).css);
      wGrad.addColorStop(0.5, tempToThermalRGB(conv.midTempC, 20, 100).css);
      wGrad.addColorStop(1, tempToThermalRGB(conv.bottomTempC, 20, 100).css);
    } else {
      const topWarm = clamp((conv.topTempC - 20) / 68, 0, 1);
      const midWarm = clamp((conv.midTempC - 20) / 68, 0, 1);
      const botWarm = clamp((conv.bottomTempC - 20) / 68, 0, 1);
      wGrad.addColorStop(0, `rgba(${Math.round(lerp(56, 239, topWarm))}, ${Math.round(lerp(189, 88, topWarm))}, ${Math.round(lerp(248, 68, topWarm))}, 0.68)`);
      wGrad.addColorStop(0.5, `rgba(${Math.round(lerp(56, 249, midWarm))}, ${Math.round(lerp(189, 132, midWarm))}, ${Math.round(lerp(248, 72, midWarm))}, 0.62)`);
      wGrad.addColorStop(1, `rgba(${Math.round(lerp(37, 234, botWarm))}, ${Math.round(lerp(148, 108, botWarm))}, ${Math.round(lerp(235, 76, botWarm))}, 0.68)`);
    }

    roundRectPath(ctx, bx + 5, waterTopY, bw - 10, waterH, 10);
    ctx.fillStyle = wGrad;
    ctx.fill();

    for (const p of this.anim.convectionParticles) {
      const px = bx + 14 + p.x * (bw - 28);
      const py = waterTopY + 10 + p.y * (waterH - 20);
      const col = ir
        ? tempToThermalRGB(p.temp, 20, 100).css
        : (p.temp > 48 ? '#ef4444' : (p.temp > 32 ? '#fbbf24' : '#38bdf8'));
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(px, py, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (conv.heaterPos === 'bottom') {
      this.drawConvectionLoopArrows(ctx, bx + bw / 2, waterTopY + waterH / 2, ir);
    } else if (conv.heaterPos === 'top') {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 热水较轻，浮在水面不下降', bx + bw / 2, waterTopY + 54);
      ctx.fillStyle = '#bae6fd';
      ctx.fillText('❄️ 底部冷水几乎不受对流影响', bx + bw / 2, waterTopY + waterH - 28);
    }

    ctx.strokeStyle = ir ? '#94a3b8' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by + bh - 12);
    ctx.quadraticCurveTo(bx, by + bh, bx + 14, by + bh);
    ctx.lineTo(bx + bw - 14, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 12);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    if (conv.heaterPos === 'bottom') {
      roundRectPath(ctx, bx + 26, by + bh + 4, bw - 52, 18, 8);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 底部加热板 ON', bx + bw / 2, by + bh + 17);
    } else if (conv.heaterPos === 'top') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(bx + 54, waterTopY + 14);
      ctx.lineTo(bx + bw - 54, waterTopY + 14);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      roundRectPath(ctx, bx + bw / 2 - 58, by - 20, 116, 22, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 顶部加热棒 ON', bx + bw / 2, by - 5);
    } else {
      roundRectPath(ctx, bx + 42, by + bh + 6, bw - 84, 18, 8);
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('加热器已关闭', bx + bw / 2, by + bh + 19);
    }

    this.drawProbeCard(ctx, 22, 108, '🌡️ 上层水温', conv.topTempC, bx + 16, waterTopY + 26, ir);
    this.drawProbeCard(ctx, 22, 232, '🌡️ 底层水温', conv.bottomTempC, bx + 16, waterTopY + waterH - 22, ir);

    const panelX = ir ? 444 : 454;
    roundRectPath(ctx, panelX, 114, 146, 152, 14);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📊 热对流监测仪', panelX + 73, 138);

    const rows = [
      ['整杯均温', `${conv.avgTempC} ℃`, '#fb923c'],
      ['上下温差', `${conv.tempSpreadC} ℃`, conv.tempSpreadC > 25 ? '#38bdf8' : '#34d399'],
      ['对流强度', `${Math.round(conv.circulationStrength * 100)}%`, '#f87171'],
      ['加热效率', `${Math.round(conv.heatingEfficiency * 100)}%`, '#c084fc'],
    ];
    rows.forEach(([label, val, col], idx) => {
      const ry = 164 + idx * 24;
      ctx.fillStyle = '#9eb4d4';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, panelX + 12, ry);
      ctx.fillStyle = col;
      ctx.font = '900 12.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(val, panelX + 134, ry);
    });
  }

  drawConvectionLoopArrows(ctx, cx, cy, ir) {
    ctx.save();
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const animOffset = this.reducedMotion ? 0 : (this.time * 18) % 24;

    ctx.strokeStyle = ir ? 'rgba(255, 255, 255, 0.9)' : 'rgba(254, 202, 202, 0.95)';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 56 - animOffset * 0.4);
    ctx.lineTo(cx, cy - 52 - animOffset * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 42 - animOffset * 0.4);
    ctx.lineTo(cx, cy - 54 - animOffset * 0.4);
    ctx.lineTo(cx + 8, cy - 42 - animOffset * 0.4);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.92)';
    for (const dir of [-1, 1]) {
      const ax = cx + dir * 74;
      ctx.beginPath();
      ctx.moveTo(ax, cy - 46 + animOffset * 0.4);
      ctx.lineTo(ax, cy + 50 + animOffset * 0.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax - 7, cy + 40 + animOffset * 0.4);
      ctx.lineTo(ax, cy + 52 + animOffset * 0.4);
      ctx.lineTo(ax + 7, cy + 40 + animOffset * 0.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawProbeCard(ctx, x, y, title, tempC, targetX, targetY) {
    ctx.strokeStyle = tempC > 50 ? '#fb923c' : '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x + 144, y + 30);
    ctx.lineTo(targetX, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    roundRectPath(ctx, x, y, 144, 60, 12);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = tempC > 50 ? '#fb923c' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + 72, y + 20);

    ctx.fillStyle = tempC > 50 ? '#fb923c' : '#38bdf8';
    ctx.font = '900 20px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${tempC.toFixed(1)} ℃`, x + 72, y + 48);
  }

  // ==================== 场景 2B：热气球热浮力 ====================

  drawHotAirBalloon(ctx, ir) {
    const conv = computeConvection({ burnerPower: this.lab.burnerPower });
    const altM = this.anim.balloonAltM;

    ctx.fillStyle = ir ? '#0f172a' : '#15803d';
    ctx.fillRect(0, 336, W, 44);
    ctx.fillStyle = ir ? '#1e293b' : '#22c55e';
    ctx.fillRect(0, 336, W, 6);

    const groundY = 320;
    const topAltY = 58;
    const altToY = (m) => lerp(groundY, topAltY, clamp(m / BALLOON_MAX_ALTITUDE_M, 0, 1));
    const cloudY = altToY(BALLOON_CLOUD_ALTITUDE_M);

    ctx.strokeStyle = ir ? 'rgba(167, 139, 250, 0.7)' : 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(56, cloudY);
    ctx.lineTo(ir ? 580 : 618, cloudY);
    ctx.stroke();
    ctx.setLineDash([]);

    const drift = this.reducedMotion ? 0 : Math.sin(this.time * 0.5) * 14;
    this.drawCloud(ctx, 135 + drift, cloudY + 4, 1.0, ir);
    this.drawCloud(ctx, 430 - drift * 0.8, cloudY - 4, 0.88, ir);

    ctx.fillStyle = ir ? '#c4b5fd' : '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('☁️ 云端目标线 (80m)', 66, cloudY - 8);

    ctx.strokeStyle = ir ? '#64748b' : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(48, topAltY);
    ctx.lineTo(48, groundY);
    ctx.stroke();
    for (let m = 0; m <= 120; m += 40) {
      const y = altToY(m);
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(54, y);
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${m}m`, 39, y + 4);
    }

    const sway = this.reducedMotion ? 0 : Math.sin(this.time * 1.8) * (altM > 2 ? 6 : 1);
    const bx = 285 + sway;
    const basketBottomY = altToY(altM);
    const envCenterY = basketBottomY - 84;

    ctx.strokeStyle = ir ? '#94a3b8' : '#fef3c7';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx - 13, basketBottomY - 24);
    ctx.lineTo(bx - 18, envCenterY + 42);
    ctx.moveTo(bx + 13, basketBottomY - 24);
    ctx.lineTo(bx + 18, envCenterY + 42);
    ctx.stroke();

    roundRectPath(ctx, bx - 16, basketBottomY - 24, 32, 22, 5);
    ctx.fillStyle = ir ? '#334155' : '#b45309';
    ctx.fill();
    ctx.strokeStyle = ir ? '#94a3b8' : '#78350f';
    ctx.stroke();

    if (this.lab.burnerPower > 2) {
      const fScale = 0.45 + (this.lab.burnerPower / 100) * 0.9;
      this.drawFlame(ctx, bx, basketBottomY - 26, fScale, ir);
    }

    ctx.beginPath();
    ctx.arc(bx, envCenterY, 48, Math.PI * 0.85, Math.PI * 2.15, false);
    ctx.lineTo(bx + 18, envCenterY + 44);
    ctx.lineTo(bx - 18, envCenterY + 44);
    ctx.closePath();

    if (ir) {
      const bGrad = ctx.createRadialGradient(bx, envCenterY - 8, 8, bx, envCenterY, 52);
      bGrad.addColorStop(0, tempToThermalRGB(conv.innerTempC + 8, 20, 125).css);
      bGrad.addColorStop(1, tempToThermalRGB(conv.innerTempC - 12, 20, 125).css);
      ctx.fillStyle = bGrad;
    } else {
      const bGrad = ctx.createLinearGradient(bx - 48, envCenterY, bx + 48, envCenterY);
      bGrad.addColorStop(0, '#ef4444');
      bGrad.addColorStop(0.32, '#f97316');
      bGrad.addColorStop(0.5, '#fde047');
      bGrad.addColorStop(0.68, '#f97316');
      bGrad.addColorStop(1, '#dc2626');
      ctx.fillStyle = bGrad;
    }
    ctx.fill();
    ctx.strokeStyle = ir ? '#ffffff' : '#991b1b';
    ctx.lineWidth = 2;
    ctx.stroke();

    const particleCount = Math.max(6, Math.round(18 * conv.densityRatio));
    for (let i = 0; i < particleCount; i++) {
      const ang = (i / particleCount) * Math.PI * 2 + (this.reducedMotion ? 0 : this.time * (0.6 + this.lab.burnerPower / 60));
      const rad = 14 + (i % 3) * 10;
      const px = bx + Math.cos(ang) * rad;
      const py = envCenterY + Math.sin(ang) * rad * 0.85;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 13px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${conv.innerTempC}℃`, bx, envCenterY + 5);

    const arrowX = bx + 68;
    const liftLen = clamp(conv.buoyantLiftN * 24, 6, 76);
    const gravLen = clamp(conv.payloadWeightN * 24, 16, 60);
    this.drawVectorArrow(ctx, arrowX, envCenterY, arrowX, envCenterY - liftLen, '#4ade80', `F浮 ${conv.buoyantLiftN.toFixed(2)}N`);
    this.drawVectorArrow(ctx, arrowX, envCenterY + 4, arrowX, envCenterY + 4 + gravLen, '#fb923c', `G重 ${conv.payloadWeightN.toFixed(2)}N`);

    const hudX = ir ? 436 : 458;
    roundRectPath(ctx, hudX, 148, 152, 160, 14);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = conv.aboveClouds ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎈 热空气密度仪', hudX + 76, 172);

    const hudRows = [
      ['外部冷空气', `${conv.ambientDensityKgM3} kg/m³`, '#38bdf8'],
      ['内部热空气', `${conv.innerDensityKgM3} kg/m³`, '#f87171'],
      ['净升力', `${conv.netLiftN >= 0 ? '+' : ''}${conv.netLiftN.toFixed(2)} N`, conv.canLift ? '#4ade80' : '#fb923c'],
      ['当前高度', `${Math.round(altM)} m`, '#c084fc'],
    ];
    hudRows.forEach(([k, v, c], idx) => {
      const y = 198 + idx * 26;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(k, hudX + 10, y);
      ctx.fillStyle = c;
      ctx.font = '900 11.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(v, hudX + 142, y);
    });
  }

  drawCloud(ctx, cx, cy, scale, ir) {
    ctx.save();
    ctx.fillStyle = ir ? 'rgba(148, 163, 184, 0.28)' : 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.arc(cx - 24 * scale, cy + 4, 16 * scale, 0, Math.PI * 2);
    ctx.arc(cx, cy - 6 * scale, 22 * scale, 0, Math.PI * 2);
    ctx.arc(cx + 26 * scale, cy + 4, 17 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawVectorArrow(ctx, x1, y1, x2, y2, color, label) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const dir = y2 < y1 ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 6, y2 - dir * 9);
    ctx.lineTo(x2 + 6, y2 - dir * 9);
    ctx.closePath();
    ctx.fill();

    ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x2 + 8, (y1 + y2) / 2 + 4);
    ctx.restore();
  }

  // ==================== 场景 2C：太阳热辐射吸热实验 ====================

  drawSolarWarming(ctx, ir) {
    const active = this.lab.solarColor;
    let displayColors = ['white', 'black', 'silver'];
    if (active === 'white') displayColors = ['black', 'white', 'silver'];
    else if (active === 'silver') displayColors = ['black', 'silver', 'white'];
    else if (active !== 'black') displayColors = ['black', active, 'silver'];

    const comp = simulateSolarComparison({
      colors: displayColors,
      sunOn: this.lab.sunOn,
      durationMin: SOLAR_DURATION_MIN,
    });

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('太阳热辐射吸热台（光照 10 分钟温度对比）', ir ? 380 : 320, 26);

    const sunX = 76;
    const sunY = 76;
    if (this.lab.sunOn) {
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 64);
      sunGlow.addColorStop(0, 'rgba(251, 191, 36, 0.95)');
      sunGlow.addColorStop(0.5, 'rgba(249, 115, 22, 0.35)');
      sunGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 64, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = this.lab.sunOn ? '#fbbf24' : '#64748b';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = this.lab.sunOn ? '#f97316' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(this.lab.sunOn ? '☀️ ON' : 'OFF', sunX, sunY + 4);

    const xs = [165, 315, 465];
    const baseY = 320;
    const cupW = 84;
    const cupH = 104;

    comp.results.forEach((res, idx) => {
      const cx = xs[idx];
      const colInfo = SOLAR_COLORS[res.colorId];
      const isFocused = idx === 1;

      if (this.lab.sunOn) {
        const phase = this.reducedMotion ? 0 : (this.time * 42) % 28;
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = -phase;
        ctx.beginPath();
        ctx.moveTo(sunX + 22, sunY + 14);
        ctx.lineTo(cx, baseY - cupH + 14);
        ctx.stroke();
        ctx.setLineDash([]);

        if (res.reflectivity > 0.3) {
          const bounceCount = res.reflectivity > 0.7 ? 3 : 2;
          ctx.strokeStyle = `rgba(254, 240, 138, ${0.48 + res.reflectivity * 0.5})`;
          ctx.lineWidth = 2.2;
          for (let r = 0; r < bounceCount; r++) {
            const ox = cx - 16 + r * 16;
            ctx.beginPath();
            ctx.moveTo(ox, baseY - cupH + 12);
            ctx.lineTo(ox + 26, baseY - cupH - 36);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      if (isFocused) {
        roundRectPath(ctx, cx - 58, baseY - 2, 116, 20, 8);
        ctx.fillStyle = '#ea580c';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🎯 聚焦测温位', cx, baseY + 12);
      }

      roundRectPath(ctx, cx - cupW / 2, baseY - cupH, cupW, cupH, 10);
      ctx.fillStyle = ir ? tempToThermalRGB(res.finalTempC, 20, 55).css : colInfo.fill;
      ctx.fill();
      ctx.strokeStyle = isFocused ? '#fbbf24' : (ir ? '#ffffff' : '#94a3b8');
      ctx.lineWidth = isFocused ? 3 : 2;
      ctx.stroke();

      if (!ir) {
        ctx.fillStyle = res.colorId === 'silver' ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.22)';
        ctx.fillRect(cx - cupW / 2 + 10, baseY - cupH + 8, 12, cupH - 16);
      }

      const tx = cx + 20;
      const tyTop = baseY - cupH - 42;
      const tyBot = baseY - 26;
      roundRectPath(ctx, tx - 5, tyTop, 10, tyBot - tyTop, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const fillRatio = clamp((res.finalTempC - 18) / 36, 0.08, 1);
      const barH = (tyBot - tyTop - 8) * fillRatio;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(tx - 2.5, tyBot - 4 - barH, 5, barH);
      ctx.beginPath();
      ctx.arc(tx, tyBot, 7, 0, Math.PI * 2);
      ctx.fill();

      if (this.lab.sunOn) {
        const isReflective = res.reflectivity > 0.3;
        const badgeText = isReflective
          ? `🪞反射 ${Math.round(res.reflectivity * 100)}%`
          : `🔥吸收 ${Math.round(res.absorptivity * 100)}%`;
        const pillW = 88;
        const pillH = 20;
        const pillX = cx - pillW / 2;
        const pillY = tyTop - pillH - 6;
        roundRectPath(ctx, pillX, pillY, pillW, pillH, 10);
        ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
        ctx.fill();
        ctx.strokeStyle = isReflective ? '#fbbf24' : '#f87171';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = isReflective ? '#fde047' : '#fca5a5';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(badgeText, cx, pillY + 13.5);
      }

      ctx.fillStyle = (!ir && (res.colorId === 'white' || res.colorId === 'silver')) ? '#0f172a' : '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(colInfo.shortName, cx - 8, baseY - 56);
      ctx.font = '900 15px ui-monospace, Menlo, sans-serif';
      ctx.fillText(`${res.finalTempC.toFixed(1)}℃`, cx - 8, baseY - 34);
      ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
      ctx.fillText(`+${res.deltaTempC.toFixed(1)}℃`, cx - 8, baseY - 16);
    });
  }

  // ==================== 场景 3：保温杯剖面 + 实时降温曲线 ====================

  drawThermosDesigner(ctx, ir) {
    const th = simulateThermosCooling({
      cupMaterial: this.lab.cupMaterial,
      wrapMaterial: this.lab.wrapMaterial,
      hasLid: this.lab.hasLid,
      hasFoil: this.lab.hasFoil,
      durationMin: THERMOS_DURATION_MIN,
    });
    const cup = CUP_MATERIALS[th.cupMaterial];
    const wrap = WRAP_MATERIALS[th.wrapMaterial];

    const cx = 148;
    const cupTopY = 128;
    const cupW = 112;
    const cupH = 166;
    const cupBotY = cupTopY + cupH;

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🧋 保温杯结构剖面图', cx, ir ? 52 : 28);

    if (th.wrapMaterial !== 'none') {
      const pad = th.wrapMaterial === 'foam' ? 18 : (th.wrapMaterial === 'cotton' ? 14 : 9);
      roundRectPath(ctx, cx - cupW / 2 - pad, cupTopY + 12, cupW + pad * 2, cupH - 4, 16);
      ctx.fillStyle = ir ? tempToThermalRGB(24, 20, 95).css : wrap.color;
      ctx.fill();
      ctx.strokeStyle = ir ? '#60a5fa' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (!ir) {
        if (th.wrapMaterial === 'foam') {
          ctx.fillStyle = 'rgba(100, 116, 139, 0.42)';
          for (let r = 0; r < 6; r++) {
            for (const side of [-1, 1]) {
              ctx.beginPath();
              ctx.arc(cx + side * (cupW / 2 + pad * 0.5), cupTopY + 30 + r * 24, 4, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (th.wrapMaterial === 'cotton') {
          ctx.strokeStyle = 'rgba(217, 119, 6, 0.52)';
          ctx.lineWidth = 1.5;
          for (let r = 0; r < 5; r++) {
            const ly = cupTopY + 34 + r * 28;
            ctx.beginPath();
            ctx.moveTo(cx - cupW / 2 - pad + 2, ly);
            ctx.lineTo(cx - cupW / 2, ly + 8);
            ctx.moveTo(cx + cupW / 2, ly + 8);
            ctx.lineTo(cx + cupW / 2 + pad - 2, ly);
            ctx.stroke();
          }
        }
      }
    }

    if (th.hasFoil) {
      roundRectPath(ctx, cx - cupW / 2 - 5, cupTopY + 8, cupW + 10, cupH - 2, 14);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    roundRectPath(ctx, cx - cupW / 2, cupTopY, cupW, cupH, 12);
    ctx.fillStyle = ir ? tempToThermalRGB(th.finalTempC - 16, 20, 95).css : cup.color;
    ctx.fill();
    ctx.strokeStyle = ir ? '#cbd5e1' : cup.stroke;
    ctx.lineWidth = th.cupMaterial === 'vacuum' ? 3 : 2;
    ctx.stroke();

    if (th.cupMaterial === 'vacuum') {
      roundRectPath(ctx, cx - cupW / 2 + 8, cupTopY + 6, cupW - 16, cupH - 12, 9);
      ctx.fillStyle = '#070d18';
      ctx.fill();
    }

    const innerPad = th.cupMaterial === 'vacuum' ? 14 : 9;
    const waterTopY = cupTopY + 26;
    roundRectPath(ctx, cx - cupW / 2 + innerPad, waterTopY, cupW - innerPad * 2, cupH - 36, 7);
    const wCol = ir
      ? tempToThermalRGB(th.finalTempC, 20, 95).css
      : (th.finalTempC >= 70 ? '#ef4444' : (th.finalTempC >= 55 ? '#f97316' : '#38bdf8'));
    ctx.fillStyle = wCol;
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('10 分钟后', cx, waterTopY + 52);
    ctx.font = '900 22px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${th.finalTempC.toFixed(1)}℃`, cx, waterTopY + 80);
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('起始 90℃', cx, waterTopY + 102);

    for (const sp of this.anim.steamParticles) {
      const sx = cx + sp.x * 0.65 + Math.sin(this.time * 3 + sp.phase) * 4;
      if (th.hasLid) {
        const sy = waterTopY - 4 - (sp.y % 18);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sy = waterTopY - 8 - sp.y;
        const alpha = clamp(1 - sp.y / 90, 0, 0.78);
        ctx.fillStyle = ir ? `rgba(253, 224, 71, ${alpha})` : `rgba(248, 113, 113, ${alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 4 + sp.y * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (th.hasLid) {
      roundRectPath(ctx, cx - cupW / 2 - 6, cupTopY - 16, cupW + 12, 20, 8);
      ctx.fillStyle = '#4c1d95';
      ctx.fill();
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2;
      ctx.stroke();
      roundRectPath(ctx, cx - 20, cupTopY - 24, 40, 10, 5);
      ctx.fillStyle = '#7c3aed';
      ctx.fill();
    } else {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💨 热对流蒸汽逃逸中！', cx, cupTopY - 44);
    }

    ctx.fillStyle = th.hasFoil ? '#fde047' : '#cbd5e1';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      th.hasFoil ? '✨ 铝箔反射热辐射回杯内' : `${cup.shortName} · ${wrap.shortName}`,
      cx,
      cupBotY + 20,
    );

    // 右侧：暗室 OLED 10 分钟降温曲线图
    const gx = 304;
    const gy = 48;
    const gw = ir ? 270 : 312;
    const gh = 176;

    roundRectPath(ctx, gx - 12, gy - 26, gw + 24, gh + 50, 14);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📈 10 分钟实时降温曲线 (℃ vs min)', gx, gy - 8);

    const mapX = (min) => gx + 30 + (min / THERMOS_DURATION_MIN) * (gw - 42);
    const mapY = (temp) => gy + gh - 20 - ((clamp(temp, 20, 95) - 20) / 75) * (gh - 30);

    ctx.strokeStyle = 'rgba(148, 184, 232, 0.16)';
    ctx.lineWidth = 1;
    for (const tTick of [20, 40, 60, 80, 90]) {
      const y = mapY(tTick);
      ctx.beginPath();
      ctx.moveTo(gx + 30, y);
      ctx.lineTo(gx + gw - 10, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${tTick}°`, gx + 26, y + 3);
    }
    for (const mTick of [0, 2, 4, 6, 8, 10]) {
      const x = mapX(mTick);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${mTick}分`, x, gy + gh - 4);
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    BARE_METAL_BASELINE.curve.forEach((pt, idx) => {
      const px = mapX(pt.min);
      const py = mapY(pt.tempC);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('裸金属参照', mapX(10) - 2, mapY(BARE_METAL_BASELINE.finalTempC) + 12);

    ctx.strokeStyle = th.finalTempC >= 78 ? '#34d399' : (th.finalTempC <= 48 ? '#38bdf8' : '#fb923c');
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    th.curve.forEach((pt, idx) => {
      const px = mapX(pt.min);
      const py = mapY(pt.tempC);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    const endX = mapX(10);
    const endY = mapY(th.finalTempC);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(endX, endY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 11.5px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${th.finalTempC.toFixed(1)}℃`, endX - 6, endY - 8);

    const barBoxY = 264;
    roundRectPath(ctx, gx - 12, barBoxY, gw + 24, 92, 14);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const channels = [
      { label: '🔥 热传导散失', val: th.conductionLoss, max: 0.048, col: '#fb923c' },
      { label: '💨 热对流散失', val: th.convectionLoss, max: 0.045, col: '#38bdf8' },
      { label: '✨ 热辐射散失', val: th.radiationLoss, max: 0.020, col: '#c084fc' },
    ];
    channels.forEach((ch, idx) => {
      const cy = barBoxY + 21 + idx * 26;
      const ratio = clamp(ch.val / ch.max, 0.04, 1);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(ch.label, gx, cy + 4);

      const trackX = gx + 88;
      const trackW = gw - 130;
      roundRectPath(ctx, trackX, cy - 5, trackW, 11, 5);
      ctx.fillStyle = '#1e293b';
      ctx.fill();

      roundRectPath(ctx, trackX, cy - 5, trackW * ratio, 11, 5);
      ctx.fillStyle = ch.col;
      ctx.fill();

      ctx.fillStyle = ch.col;
      ctx.font = '900 10.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(ratio * 100)}%`, gx + gw, cy + 4);
    });
  }

  // ==================== 新特性 ②：海陆风昼夜热对流实验室 ====================

  drawSeaBreezeBench(ctx, ir) {
    const sb = computeSeaBreezeState(this.lab.seaHour);
    const h = sb.hourOfDay;

    // 1. 昼夜渐变天空（IR 模式下保留 drawBackdrop 绘制的 FLIR 坐标网）
    if (!ir) {
      const sky = ctx.createLinearGradient(0, 0, 0, 260);
      if (sb.sunElevation > 0.35) {
        sky.addColorStop(0, '#0369a1');
        sky.addColorStop(0.55, '#0ea5e9');
        sky.addColorStop(1, '#bae6fd');
      } else if (sb.sunElevation > 0.01) {
        sky.addColorStop(0, '#1e1b4b');
        sky.addColorStop(0.5, '#9a3412');
        sky.addColorStop(1, '#fbbf24');
      } else {
        sky.addColorStop(0, '#030712');
        sky.addColorStop(0.6, '#0f172a');
        sky.addColorStop(1, '#1e293b');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, 265);

      // 夜晚繁星与弯月 / 白天太阳弧线
      if (sb.sunElevation <= 0.05) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        const stars = [[62, 46], [132, 34], [218, 52], [308, 38], [412, 48], [492, 36], [568, 56], [260, 74], [450, 72]];
        for (const [sx, sy] of stars) {
          const tw = 0.55 + 0.45 * Math.sin(this.time * 2.5 + sx);
          ctx.globalAlpha = this.reducedMotion ? 0.8 : tw;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // 月亮
        const moonX = 540;
        const moonY = 58;
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0b1326';
        ctx.beginPath();
        ctx.arc(moonX + 7, moonY - 4, 15, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sunFrac = clamp((h - 6) / 12.5, 0, 1);
        const sunX = lerp(70, 560, sunFrac);
        const sunY = 140 - sb.sunElevation * 95;
        const sunGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 54);
        sunGlow.addColorStop(0, 'rgba(254, 240, 138, 0.96)');
        sunGlow.addColorStop(0.5, 'rgba(251, 146, 60, 0.35)');
        sunGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = sunGlow;
        ctx.beginPath();
        ctx.arc(sunX, sunY, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(sunX, sunY, 18, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. 左侧海洋（x: 0..332, y: 248..380）
    const seaY = 252;
    const seaGrad = ctx.createLinearGradient(0, seaY, 0, H);
    if (ir) {
      const seaRgb = tempToThermalRGB(sb.seaTempC, 12, 40).css;
      seaGrad.addColorStop(0, seaRgb);
      seaGrad.addColorStop(1, '#0c1b4d');
    } else {
      seaGrad.addColorStop(0, sb.isDaytime ? '#0284c7' : '#0c4a6e');
      seaGrad.addColorStop(1, '#082f49');
    }
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, seaY, 336, H - seaY);

    // 动态海浪波纹
    ctx.strokeStyle = ir ? 'rgba(255,255,255,0.35)' : 'rgba(186, 230, 253, 0.55)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      const wy = seaY + 12 + row * 28;
      ctx.beginPath();
      for (let x = 0; x <= 320; x += 12) {
        const wave = Math.sin(x * 0.055 + (this.reducedMotion ? 0 : this.time * 2.2) + row) * 3.2;
        if (x === 0) ctx.moveTo(x, wy + wave);
        else ctx.lineTo(x, wy + wave);
      }
      ctx.stroke();
    }

    // 3. 右侧海岸沙滩与丘陵陆地（x: 312..640）
    ctx.beginPath();
    ctx.moveTo(312, H);
    ctx.lineTo(312, seaY + 10);
    ctx.quadraticCurveTo(366, seaY - 12, 448, seaY - 16);
    ctx.quadraticCurveTo(548, seaY - 26, W, seaY - 10);
    ctx.lineTo(W, H);
    ctx.closePath();
    if (ir) {
      const landGrad = ctx.createLinearGradient(312, seaY - 24, 312, H);
      landGrad.addColorStop(0, tempToThermalRGB(sb.landTempC, 12, 40).css);
      landGrad.addColorStop(1, tempToThermalRGB(sb.landTempC - 4, 12, 40).css);
      ctx.fillStyle = landGrad;
    } else {
      const sandGrad = ctx.createLinearGradient(0, seaY - 24, 0, H);
      sandGrad.addColorStop(0, sb.isDaytime ? '#f59e0b' : '#785a32');
      sandGrad.addColorStop(0.35, sb.isDaytime ? '#d97706' : '#574225');
      sandGrad.addColorStop(1, '#3b2b18');
      ctx.fillStyle = sandGrad;
    }
    ctx.fill();
    ctx.strokeStyle = ir ? 'rgba(255,255,255,0.45)' : 'rgba(254, 215, 170, 0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 4. 发光海陆风热对流循环箭头与示踪气团粒子
    this.drawSeaBreezeLoop(ctx, sb, ir);

    // 5. 海上帆船（风帆鼓起方向与旗帜随海风/陆风实时反转！）
    this.drawSailboat(ctx, 138, seaY - 2, sb, ir);

    // 6. 海岸风力发电机与风向袋（转速与转向随风速风向反转！）
    this.drawCoastalWindmill(ctx, 514, seaY - 20, sb, ir);

    // 7. 海洋 vs 陆地比热容 & 温度仪表卡
    this.drawSeaBreezeSurfaceBadge(
      ctx,
      18,
      300,
      '🌊 海洋（比热容大 c=4186）',
      `${sb.seaTempC.toFixed(1)} ℃`,
      sb.seaPressure === 'high' ? '高压区 H · 冷沉' : (sb.seaPressure === 'low' ? '低压区 L · 暖升' : '气压平衡'),
      sb.seaPressure === 'low' ? '#fb923c' : '#38bdf8',
    );
    this.drawSeaBreezeSurfaceBadge(
      ctx,
      ir ? 330 : 352,
      300,
      '🏜️ 陆地沙土（比热容小 c=830）',
      `${sb.landTempC.toFixed(1)} ℃`,
      sb.landPressure === 'low' ? '低压区 L · 热升' : (sb.landPressure === 'high' ? '高压区 H · 冷沉' : '气压平衡'),
      sb.landPressure === 'low' ? '#fb923c' : '#38bdf8',
    );

    // 8. 顶部昼夜时钟与风向标牌
    const pillW = 310;
    const pillX = ir ? 198 : (W - pillW) / 2;
    roundRectPath(ctx, pillX, 10, pillW, 28, 12);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = sb.regime === 'sea_breeze' ? '#fb923c' : (sb.regime === 'land_breeze' ? '#38bdf8' : '#94a3b8');
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    const icon = sb.isDaytime ? '☀️' : '🌙';
    ctx.fillText(
      `${icon} ${sb.timeLabel} · ${sb.windLabel} (${sb.surfaceWindSpeedMs} m/s)`,
      pillX + pillW / 2,
      28,
    );
  }

  drawSeaBreezeLoop(ctx, sb) {
    const leftX = 116;
    const rightX = 486;
    const topY = 78;
    const botY = 202;

    if (sb.regime === 'calm') {
      ctx.save();
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      roundRectPath(ctx, leftX, topY, rightX - leftX, botY - topY, 26);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌅 海陆温差 < 1℃ · 昼夜静风转换过渡期', (leftX + rightX) / 2, (topY + botY) / 2 + 4);
      ctx.restore();
      return;
    }

    const isSeaBreeze = sb.regime === 'sea_breeze';
    ctx.save();

    // 循环轨迹底光框
    roundRectPath(ctx, leftX, topY, rightX - leftX, botY - topY, 30);
    ctx.strokeStyle = isSeaBreeze ? 'rgba(251, 146, 60, 0.25)' : 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 8;
    ctx.stroke();

    // 上升热柱（红橙发光）与下沉冷柱（青蓝发光）
    const riseX = isSeaBreeze ? rightX : leftX;
    const sinkX = isSeaBreeze ? leftX : rightX;

    // 红色上升箭头
    this.drawStyledLoopArrow(ctx, riseX, botY - 12, riseX, topY + 12, '#f97316', '#fde047');
    // 蓝色下沉箭头
    this.drawStyledLoopArrow(ctx, sinkX, topY + 12, sinkX, botY - 12, '#38bdf8', '#bae6fd');

    // 近地面风向箭头（海风向右 / 陆风向左）
    if (isSeaBreeze) {
      this.drawStyledLoopArrow(ctx, leftX + 26, botY, rightX - 26, botY, '#22d3ee', '#e0f2fe');
      this.drawStyledLoopArrow(ctx, rightX - 26, topY, leftX + 26, topY, '#fb923c', '#ffedd5');
    } else {
      this.drawStyledLoopArrow(ctx, rightX - 26, botY, leftX + 26, botY, '#38bdf8', '#e0f2fe');
      this.drawStyledLoopArrow(ctx, leftX + 26, topY, rightX - 26, topY, '#fb923c', '#ffedd5');
    }

    // 沿环流流动的红蓝示踪气团粒子
    for (const wp of this.anim.seaWindParticles) {
      const pos = this.evalRectLoop(wp.u, leftX, topY, rightX, botY, isSeaBreeze);
      const hotFrac = pos.hotness;
      const col = hotFrac > 0.55 ? '#fb923c' : (hotFrac > 0.35 ? '#fde047' : '#38bdf8');
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.arc(pos.x + wp.offset * pos.nx, pos.y + wp.offset * pos.ny, wp.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 环流文字标注胶囊
    const drawTag = (tx, ty, text, borderColor) => {
      ctx.font = 'bold 11px sans-serif';
      const tw = ctx.measureText(text).width + 16;
      roundRectPath(ctx, tx - tw / 2, ty - 11, tw, 22, 9);
      ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
      ctx.fill();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(text, tx, ty + 4);
    };

    const midX = (leftX + rightX) / 2;
    drawTag(midX, topY - 14, isSeaBreeze ? '← 高空回流（陆 → 海）' : '→ 高空回流（海 → 陆）', '#fb923c');
    drawTag(midX, botY + 15, isSeaBreeze ? '→ 近地面海风（海 → 陆）' : '← 近地面陆风（陆 → 海）', '#38bdf8');
    drawTag(riseX, (topY + botY) / 2, '↑ 热空气上升', '#f97316');
    drawTag(sinkX, (topY + botY) / 2, '↓ 冷空气下沉', '#38bdf8');

    ctx.restore();
  }

  evalRectLoop(u, x0, y0, x1, y1, isCcw) {
    const seg = (u * 4) % 4;
    const f = seg % 1;
    const idx = Math.floor(seg);
    if (isCcw) {
      // 0: bottom L->R (cool surface), 1: right B->T (hot rising), 2: top R->L (warm upper), 3: left T->B (cooling sinking)
      if (idx === 0) return { x: lerp(x0, x1, f), y: y1, nx: 0, ny: 1, hotness: lerp(0.15, 0.75, f) };
      if (idx === 1) return { x: x1, y: lerp(y1, y0, f), nx: 1, ny: 0, hotness: lerp(0.95, 0.75, f) };
      if (idx === 2) return { x: lerp(x1, x0, f), y: y0, nx: 0, ny: 1, hotness: lerp(0.75, 0.25, f) };
      return { x: x0, y: lerp(y0, y1, f), nx: 1, ny: 0, hotness: lerp(0.2, 0.1, f) };
    }
    // CW (Night Land Breeze): 0: bottom R->L, 1: left B->T (warm sea rising), 2: top L->R, 3: right T->B (cool land sinking)
    if (idx === 0) return { x: lerp(x1, x0, f), y: y1, nx: 0, ny: 1, hotness: lerp(0.15, 0.72, f) };
    if (idx === 1) return { x: x0, y: lerp(y1, y0, f), nx: 1, ny: 0, hotness: lerp(0.92, 0.7, f) };
    if (idx === 2) return { x: lerp(x0, x1, f), y: y0, nx: 0, ny: 1, hotness: lerp(0.7, 0.25, f) };
    return { x: x1, y: lerp(y0, y1, f), nx: 1, ny: 0, hotness: lerp(0.22, 0.1, f) };
  }

  drawStyledLoopArrow(ctx, x1, y1, x2, y2, strokeCol, headCol) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.fillStyle = headCol;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - Math.cos(ang - 0.5) * 11, y2 - Math.sin(ang - 0.5) * 11);
    ctx.lineTo(x2 - Math.cos(ang + 0.5) * 11, y2 - Math.sin(ang + 0.5) * 11);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawSailboat(ctx, cx, waterY, sb, ir) {
    const bob = this.reducedMotion ? 0 : Math.sin(this.time * 2.8) * 2.5;
    const tilt = this.reducedMotion ? 0 : sb.surfaceWindDir * sb.circulationStrength * 0.08;
    const dir = sb.surfaceWindDir; // +1 rightward, -1 leftward, 0 calm

    ctx.save();
    ctx.translate(cx, waterY + bob);
    ctx.rotate(tilt);

    // 船体
    ctx.beginPath();
    ctx.moveTo(-28, -4);
    ctx.lineTo(28, -4);
    ctx.lineTo(20, 10);
    ctx.lineTo(-20, 10);
    ctx.closePath();
    ctx.fillStyle = ir ? '#1e293b' : '#dc2626';
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 桅杆
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(0, -56);
    ctx.stroke();

    // 风帆（随风向左右鼓起）
    const billow = dir === 0 ? 5 : dir * (18 + sb.circulationStrength * 14);
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.quadraticCurveTo(billow, -30, dir === 0 ? 4 : dir * 18, -10);
    ctx.lineTo(0, -10);
    ctx.closePath();
    ctx.fillStyle = ir ? 'rgba(226, 232, 240, 0.78)' : '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = dir === 1 ? '#38bdf8' : (dir === -1 ? '#fbbf24' : '#94a3b8');
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 桅顶风向小三角旗
    const flagLen = dir === 0 ? 6 : dir * (14 + sb.circulationStrength * 8);
    const flutter = this.reducedMotion ? 0 : Math.sin(this.time * 12) * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.lineTo(flagLen, -52 + flutter);
    ctx.lineTo(0, -48);
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.restore();
  }

  drawCoastalWindmill(ctx, cx, baseY, sb, ir) {
    ctx.save();
    // 塔柱
    ctx.beginPath();
    ctx.moveTo(cx - 7, baseY + 10);
    ctx.lineTo(cx - 3.5, baseY - 56);
    ctx.lineTo(cx + 3.5, baseY - 56);
    ctx.lineTo(cx + 7, baseY + 10);
    ctx.closePath();
    ctx.fillStyle = ir ? '#334155' : '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // 三叶片转子
    const hubY = baseY - 56;
    ctx.save();
    ctx.translate(cx, hubY);
    ctx.rotate(this.anim.windmillAngle);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-3.2, -28);
      ctx.lineTo(2.4, -26);
      ctx.closePath();
      ctx.fillStyle = sb.regime === 'sea_breeze' ? '#38bdf8' : (sb.regime === 'land_breeze' ? '#fbbf24' : '#cbd5e1');
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 旁边海岸风向袋（飘动方向精准呼应风向反转）
    const sockX = cx - 44;
    const sockBaseY = baseY + 8;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sockX, sockBaseY);
    ctx.lineTo(sockX, sockBaseY - 34);
    ctx.stroke();

    const dir = sb.surfaceWindDir;
    const len = dir === 0 ? 5 : dir * (16 + sb.circulationStrength * 14);
    const wave = this.reducedMotion ? 0 : Math.sin(this.time * 10) * 2.4;
    ctx.beginPath();
    ctx.moveTo(sockX, sockBaseY - 33);
    ctx.lineTo(sockX + len, sockBaseY - 30 + wave);
    ctx.lineTo(sockX + len, sockBaseY - 24 + wave);
    ctx.lineTo(sockX, sockBaseY - 25);
    ctx.closePath();
    ctx.fillStyle = '#f97316';
    ctx.fill();
    ctx.restore();
  }

  drawSeaBreezeSurfaceBadge(ctx, x, y, label, tempStr, pressureStr, accent) {
    const w = 238;
    const h = 64;
    roundRectPath(ctx, x, y, w, h, 11);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 10, y + 19);

    ctx.fillStyle = accent;
    ctx.font = '900 19px ui-monospace, Menlo, sans-serif';
    ctx.fillText(tempStr, x + 10, y + 46);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(pressureStr, x + w - 10, y + 44);
  }

  // ==================== 新特性 ①：微观晶格振动与自由电子导热放大镜 ====================

  drawStageMicroscopeInset(ctx) {
    const x = 122;
    const y = 52;
    const w = 396;
    const h = 250;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = 'rgba(6, 11, 22, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 标题栏
    roundRectPath(ctx, x + 1, y + 1, w - 2, 30, 12);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🔬 微观导热放大镜：金属自由电子 vs 绝缘体晶格', x + 12, y + 20);

    // 关闭按钮
    roundRectPath(ctx, x + w - 34, y + 5, 26, 20, 6);
    ctx.fillStyle = 'rgba(248, 113, 113, 0.25)';
    ctx.fill();
    ctx.fillStyle = '#fecaca';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✕', x + w - 21, y + 19);

    this.drawMicroscopeSimulation(ctx, x + 10, y + 36, w - 20, h - 46);
    ctx.restore();
  }

  renderMicroCanvas() {
    if (!this.microCtx) return;
    this.microCtx.clearRect(0, 0, 320, 172);
    this.microCtx.fillStyle = '#060b16';
    this.microCtx.fillRect(0, 0, 320, 172);
    this.drawMicroscopeSimulation(this.microCtx, 4, 4, 312, 164);
  }

  drawMicroscopeSimulation(ctx, x, y, w, h) {
    const gap = 8;
    const halfW = (w - gap) / 2;
    const chamberH = h - 22;
    const metal = MATERIALS[this.microMetalId] || MATERIALS.copper;
    const heatIntensity = this.lab.burnerOn || this.activeConductionMode() === 'handle'
      ? clamp(0.45 + (this.lab.elapsedSec || 10) / 16, 0.45, 1)
      : 0.78;

    // 左室：金属良导体（晶格离子 + 快速穿梭的金色自由电子）
    this.drawMicroChamber(ctx, x, y, halfW, chamberH, {
      title: `${metal.emoji} ${metal.name} (k=${metal.k})`,
      badge: '⚡ 含大量自由电子 e⁻',
      isMetal: true,
      heatIntensity,
      borderColor: 'rgba(251, 191, 36, 0.55)',
    });

    // 右室：木头/塑料绝缘体（仅原地局部原子振动，0 自由电子）
    this.drawMicroChamber(ctx, x + halfW + gap, y, halfW, chamberH, {
      title: '🪵 木头/泡沫 (k=0.15)',
      badge: '🚫 0 自由电子 · 传热极慢',
      isMetal: false,
      heatIntensity,
      borderColor: 'rgba(56, 189, 248, 0.5)',
    });

    // 底部图例条
    const footY = y + chamberH + 15;
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('● 金点=自由电子快速撞击传能', x + 4, footY);
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'right';
    ctx.fillText('热端(左) 🔥 → 冷端(右) ❄️', x + w - 4, footY);
  }

  drawMicroChamber(ctx, x, y, w, h, cfg) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 9);
    ctx.fillStyle = '#0a1326';
    ctx.fill();
    ctx.strokeStyle = cfg.borderColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 左侧热源火红光晕
    const hotGlow = ctx.createLinearGradient(x, y, x + w, y);
    hotGlow.addColorStop(0, 'rgba(239, 68, 68, 0.32)');
    hotGlow.addColorStop(cfg.isMetal ? 0.78 : 0.25, 'rgba(249, 115, 22, 0.08)');
    hotGlow.addColorStop(1, 'rgba(14, 165, 233, 0.08)');
    roundRectPath(ctx, x + 1, y + 22, w - 2, h - 23, 8);
    ctx.fillStyle = hotGlow;
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(cfg.title, x + 7, y + 14);

    // 5 列 × 4 行晶格原子/离子
    const cols = 5;
    const rows = 4;
    const padX = 16;
    const padTop = 34;
    const padBot = 24;
    const stepX = (w - padX * 2) / (cols - 1);
    const stepY = (h - padTop - padBot) / (rows - 1);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const fracX = c / (cols - 1);
        const localHeat = cfg.isMetal
          ? clamp((1 - fracX * 0.45) * cfg.heatIntensity, 0.25, 1)
          : clamp(Math.exp(-fracX * 4.2) * cfg.heatIntensity, 0.04, 1);

        const amp = this.reducedMotion ? 0 : localHeat * (cfg.isMetal ? 3.8 : 2.8);
        const freq = 10 + localHeat * 14;
        const jx = Math.sin(this.time * freq + r * 2.1 + c * 1.7) * amp;
        const jy = Math.cos(this.time * (freq * 0.9) + c * 2.3 + r) * amp;

        const ax = x + padX + c * stepX + jx;
        const ay = y + padTop + r * stepY + jy;

        // 晶格连接键
        if (c < cols - 1) {
          ctx.strokeStyle = cfg.isMetal ? 'rgba(251, 191, 36, 0.16)' : 'rgba(148, 163, 184, 0.18)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(x + padX + (c + 1) * stepX, y + padTop + r * stepY);
          ctx.stroke();
        }

        const temp = 20 + localHeat * 95;
        ctx.fillStyle = tempToThermalRGB(temp, 20, 115).css;
        ctx.beginPath();
        ctx.arc(ax, ay, cfg.isMetal ? 5.2 : 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        if (cfg.isMetal) {
          ctx.fillStyle = '#070d18';
          ctx.font = 'bold 7.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('+', ax, ay + 2.5);
        }
      }
    }

    // 仅在金属导体内绘制高速穿梭的金色自由电子 (e⁻)
    if (cfg.isMetal) {
      for (const e of this.anim.microElectrons) {
        const ex = x + 10 + e.x * (w - 20);
        const ey = y + 26 + e.y * (h - 46);
        // 尾迹
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ex - 9, ey);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        // 电子核
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 底部结论标签
    ctx.fillStyle = cfg.isMetal ? '#fde68a' : '#7dd3fc';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(cfg.badge, x + w / 2, y + h - 7);
    ctx.restore();
  }
}

if (typeof document !== 'undefined') {
  new HeatTransferLabGame();
}
