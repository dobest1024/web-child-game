// 植物光合温室 (plant-greenhouse) - Pro 虚拟生命科学实验台（60fps 温室、24h 昼夜光谱、气孔显微与叶绿体模拟）
import {
  WATER_STATES,
  GERMINATION_VAR_LABELS,
  LIGHT_SIDES,
  LIGHT_SPECTRUMS,
  PLANT_ORGANS,
  ORGAN_TASKS,
  DISPERSAL_METHODS,
  SEED_DISPERSAL,
  normalizeGerminationCup,
  evaluateGerminationCup,
  checkControlledExperiment,
  tempBellCurve,
  computeActionSpectrumRate,
  computePhotosynthesis,
  computeDiurnalGasBalance,
  computeDiurnalCurveSeries,
  computeTranspirationState,
  computeStemBend,
  evaluateOrganMatching,
  evaluateSeedDispersal,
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

const STORAGE_KEY = 'lpi:plant-greenhouse';
const W = 640;
const H = 380;

const LIMIT_LABELS = {
  none: '无短板 · 高效',
  light: '光照不足',
  water: '土壤缺水',
  co2: 'CO₂ 偏低',
  temperature: '温度不适',
  spectrum: '绿光被反射',
};

const TEMP_PRESETS = [
  { tempC: 5, label: '5℃ 寒' },
  { tempC: 25, label: '25℃ 暖' },
  { tempC: 42, label: '42℃ 热' },
];

const BENCH_NAMES = {
  germination: '双杯萌发对照台',
  photosynthesis: '光合叶绿体温室',
  diurnal: '24h 昼夜与光谱温室',
  stomata: '气孔显微与蒸腾实验台',
  pollination: '蜜蜂授粉实验台',
  travel: '种子旅行实验台',
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))}, ${Math.round(lerp(c1[1], c2[1], k))}, ${Math.round(lerp(c1[2], c2[2], k))})`;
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

function formatSigned(val, decimals = 1) {
  const num = Number(val) || 0;
  const absText = Math.abs(num).toFixed(decimals);
  if (Math.abs(num) < 0.05) return `0.${'0'.repeat(decimals)}`;
  return num > 0 ? `+${absText}` : `-${absText}`;
}

class PlantGreenhouseGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.activeChartMode = 'diurnal'; // 'diurnal' | 'spectrum'

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 实时 60fps 动画插值与粒子状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.bubbleAccum = 0;
    this.vaporAccum = 0;
    this.respAccum = 0;
    this.chartSyncAccum = 0;
    this.o2Bubbles = [];
    this.respParticles = [];
    this.vaporParticles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.canvasHotspots = [];

    this.anim = {
      sproutA: 0,
      sproutB: 0,
      plantGrowth: 0.2,
      stemBend: 0,
      lampX: W * 0.5,
      stomataAperture: 0.75,
      potometerPhase: 0,
      leafFlashTimer: 0,
      beeX: 140,
      beeY: 115,
      beeTargetX: 140,
      beeTargetY: 115,
      fruitScales: [0, 0, 0],
      dispersal: null, // { seedId, methodId, correct, progress, duration }
    };

    // 直接画布交互状态（拖拽太阳灯）
    this.drag = {
      active: false,
      pointerId: null,
      kind: null, // 'lamp'
      moved: false,
      startX: 0,
      startY: 0,
    };

    // 定格对照快照 & POE 状态
    this.snapshot = null;
    this.currentPoeKey = 1;
    this.poeRevealedKeys = new Set();

    this.bindDOM();
    this.initProWorkbench();
    this.bindEvents();
    this.bindCanvasPointerEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src = {}) {
    const lightSide = src.lightSide || 'top';
    const defaultLampNorm = lightSide === 'left' ? 0.22 : (lightSide === 'right' ? 0.78 : 0.5);
    return {
      sandboxBench: src.sandboxBench || 'photosynthesis',
      cupA: normalizeGerminationCup(src.cupA || { water: 'dry', tempC: 25, air: true, light: true }),
      cupB: normalizeGerminationCup(src.cupB || { water: 'dry', tempC: 25, air: true, light: true }),
      lightPct: src.lightPct !== undefined ? Number(src.lightPct) : 80,
      waterPct: src.waterPct !== undefined ? Number(src.waterPct) : 80,
      co2Pct: src.co2Pct !== undefined ? Number(src.co2Pct) : 80,
      tempC: src.tempC !== undefined ? Number(src.tempC) : 25,
      lightColor: LIGHT_SPECTRUMS[src.lightColor] ? src.lightColor : 'white',
      hourOfDay: Number.isFinite(Number(src.hourOfDay)) ? clamp(Number(src.hourOfDay), 0, 24) : 12,
      diurnalAuto: src.diurnalAuto !== undefined ? Boolean(src.diurnalAuto) : true,
      microscopeOpen: src.microscopeOpen !== undefined ? Boolean(src.microscopeOpen) : true,
      stomataOpen: src.stomataOpen !== undefined ? Boolean(src.stomataOpen) : false,
      lightSide,
      lampNormX: Number.isFinite(Number(src.lampNormX)) ? clamp(Number(src.lampNormX), 0.14, 0.86) : defaultLampNorm,
      testedLightSides: Array.isArray(src.testedLightSides) ? [...src.testedLightSides] : [lightSide],
      activeOrgan: src.activeOrgan || 'root',
      inspectedOrgans: Array.isArray(src.inspectedOrgans) ? [...src.inspectedOrgans] : ['root'],
      organMatches: src.organMatches ? { ...src.organMatches } : {},
      beeTarget: src.beeTarget || 'idle',
      hasPollen: Boolean(src.hasPollen),
      pollinatedCount: Number(src.pollinatedCount) || 0,
      activeSeed: src.activeSeed || 'dandelion',
      dispersalMatches: src.dispersalMatches ? { ...src.dispersalMatches } : {},
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (!this.isSandbox) return LEVELS[this.levelIdx].scene;
    if (this.lab.sandboxBench === 'germination') return 'germination';
    if (this.lab.sandboxBench === 'diurnal') return 'diurnal';
    if (this.lab.sandboxBench === 'stomata') return 'stomata';
    if (this.lab.sandboxBench === 'pollination') return 'pollination';
    if (this.lab.sandboxBench === 'travel') return 'dispersal';
    return 'photosynthesis';
  }

  // 计算当前场景统一的生态生理快照（用于 OLED 仪表、探针、图表、记录本）
  getPhysiologySnapshot() {
    const scene = this.activeScene();
    const spectrum = computeActionSpectrumRate(this.lab.lightColor);
    if (scene === 'diurnal') {
      const diurnal = computeDiurnalGasBalance(
        this.lab.hourOfDay,
        this.lab.tempC,
        this.lab.waterPct,
        this.lab.lightColor,
        this.lab.co2Pct,
      );
      const photo = computePhotosynthesis({
        lightPct: diurnal.solarPct,
        waterPct: this.lab.waterPct,
        co2Pct: this.lab.co2Pct,
        tempC: this.lab.tempC,
        lightColor: this.lab.lightColor,
      });
      const transp = computeTranspirationState(diurnal.solarPct, this.lab.waterPct, this.lab.tempC);
      return {
        scene,
        effectiveLightPct: diurnal.solarPct,
        spectrum,
        photo,
        diurnal,
        transp,
        netO2: diurnal.netO2Release,
        netCO2Absorb: diurnal.netCO2Absorption,
        co2Ppm: diurnal.co2Ppm,
        o2Pct: diurnal.o2Pct,
      };
    }

    const effectiveLightPct = scene === 'phototropism' ? 90 : this.lab.lightPct;
    const effectiveWaterPct = scene === 'phototropism' ? 85 : this.lab.waterPct;
    const effectiveCo2Pct = scene === 'phototropism' ? 85 : this.lab.co2Pct;
    const effectiveTempC = scene === 'phototropism' ? 25 : this.lab.tempC;

    const photo = computePhotosynthesis({
      lightPct: effectiveLightPct,
      waterPct: effectiveWaterPct,
      co2Pct: effectiveCo2Pct,
      tempC: effectiveTempC,
      lightColor: this.lab.lightColor,
    });
    const transp = computeTranspirationState(effectiveLightPct, effectiveWaterPct, effectiveTempC);
    const diurnal = computeDiurnalGasBalance(
      effectiveLightPct <= 5 ? 2 : 12,
      effectiveTempC,
      effectiveWaterPct,
      this.lab.lightColor,
      effectiveCo2Pct,
    );
    const respO2 = diurnal.respirationO2Consumed;
    const grossO2 = (photo.ratePct / 100) * 12.0;
    const netO2 = Math.round((grossO2 - respO2) * 100) / 100;
    const co2Ppm = Math.round(clamp(420 - netO2 * 16 + (effectiveCo2Pct - 80) * 1.4, 210, 880));
    const o2Pct = Math.round(clamp(20.95 + netO2 * 0.045, 20.4, 21.8) * 100) / 100;

    return {
      scene,
      effectiveLightPct,
      spectrum,
      photo,
      diurnal,
      transp,
      netO2,
      netCO2Absorb: netO2,
      co2Ppm,
      o2Pct,
    };
  }

  getPlantZoneMetrics() {
    const scene = this.activeScene();
    const hasSidePanel = (scene === 'photosynthesis' && (this.lab.microscopeOpen || this.lab.stomataOpen))
      || scene === 'diurnal'
      || scene === 'stomata';
    const plantZoneW = hasSidePanel ? 364 : W;
    const plantCenterX = hasSidePanel ? 184 : 320;
    return { hasSidePanel, plantZoneW, plantCenterX };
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
    this.elCanvasDragHint = document.getElementById('canvas-drag-hint');

    this.elMicroToggle = document.getElementById('microscope-toggle-btn');
    this.elStomataToggle = document.getElementById('stomata-toggle-btn');
    this.elBadge1 = document.getElementById('status-badge-1');
    this.elBadge2 = document.getElementById('status-badge-2');
    this.elBadge3 = document.getElementById('status-badge-3');

    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');
    this.elGasChartMount = document.getElementById('gas-chart-mount');
    this.elSpectrumChartMount = document.getElementById('spectrum-chart-mount');
    this.elDataNotebookMount = document.getElementById('data-notebook-mount');

    this.elChartModeDiurnalBtn = document.getElementById('chart-mode-diurnal-btn');
    this.elChartModeSpectrumBtn = document.getElementById('chart-mode-spectrum-btn');
    this.elDiurnalChartPanel = document.getElementById('diurnal-chart-panel');
    this.elSpectrumChartPanel = document.getElementById('spectrum-chart-panel');
    this.elGasChartNote = document.getElementById('gas-chart-note');
    this.elSpectrumChartNote = document.getElementById('spectrum-chart-note');
    this.elSpecPills = Array.from(document.querySelectorAll('[data-pick-color]'));

    // 控件组
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');
    this.elBenchBtns = [
      document.getElementById('bench-germination-btn'),
      document.getElementById('bench-photo-btn'),
      document.getElementById('bench-diurnal-btn'),
      document.getElementById('bench-stomata-btn'),
      document.getElementById('bench-pollination-btn'),
      document.getElementById('bench-travel-btn'),
    ];

    this.elCtrlDiurnal = document.getElementById('ctrl-diurnal');
    this.elHourVal = document.getElementById('hour-val');
    this.elHourSlider = document.getElementById('hour-slider');
    this.elHourDec = document.getElementById('hour-dec');
    this.elHourInc = document.getElementById('hour-inc');
    this.elHourPresetBtns = [
      document.getElementById('hour-preset-night'),
      document.getElementById('hour-preset-dawn'),
      document.getElementById('hour-preset-noon'),
    ];
    this.elDiurnalAutoBtn = document.getElementById('diurnal-auto-btn');
    this.elDiurnalPhaseLine = document.getElementById('diurnal-phase-line');

    this.elCtrlSpectrum = document.getElementById('ctrl-spectrum');
    this.elSpectrumVal = document.getElementById('spectrum-val');
    this.elSpectrumNote = document.getElementById('spectrum-note');
    this.elSpectrumBtns = [
      document.getElementById('spec-white-btn'),
      document.getElementById('spec-red-btn'),
      document.getElementById('spec-blue-btn'),
      document.getElementById('spec-green-btn'),
    ];

    this.elCtrlStomataPresets = document.getElementById('ctrl-stomata-presets');
    this.elStomataStatusVal = document.getElementById('stomata-status-val');
    this.elStomataNoteLine = document.getElementById('stomata-note-line');
    this.elStomataPresetBtns = Array.from(document.querySelectorAll('[data-stomata-preset]'));

    this.elCtrlGermination = document.getElementById('ctrl-germination');
    this.elDiffVarBadge = document.getElementById('diff-var-badge');
    this.elCupCardsGrid = document.getElementById('cup-cards-grid');

    this.elCtrlLight = document.getElementById('ctrl-photo-light');
    this.elLightVal = document.getElementById('light-val');
    this.elLightSlider = document.getElementById('light-slider');
    this.elLightDec = document.getElementById('light-dec');
    this.elLightInc = document.getElementById('light-inc');

    this.elCtrlWater = document.getElementById('ctrl-photo-water');
    this.elWaterVal = document.getElementById('water-val');
    this.elWaterSlider = document.getElementById('water-slider');
    this.elWaterDec = document.getElementById('water-dec');
    this.elWaterInc = document.getElementById('water-inc');

    this.elCtrlCo2 = document.getElementById('ctrl-photo-co2');
    this.elCo2Val = document.getElementById('co2-val');
    this.elCo2Slider = document.getElementById('co2-slider');
    this.elCo2Dec = document.getElementById('co2-dec');
    this.elCo2Inc = document.getElementById('co2-inc');

    this.elCtrlTemp = document.getElementById('ctrl-photo-temp');
    this.elTempVal = document.getElementById('temp-val');
    this.elTempSlider = document.getElementById('temp-slider');
    this.elTempDec = document.getElementById('temp-dec');
    this.elTempInc = document.getElementById('temp-inc');

    this.elCtrlLightSide = document.getElementById('ctrl-light-side');
    this.elLightSideVal = document.getElementById('light-side-val');
    this.elLightSideNote = document.getElementById('light-side-note');
    this.elSideBtns = [
      document.getElementById('side-left-btn'),
      document.getElementById('side-top-btn'),
      document.getElementById('side-right-btn'),
    ];

    this.elCtrlOrgans = document.getElementById('ctrl-organs');
    this.elOrganProgressVal = document.getElementById('organ-progress-val');
    this.elOrganMatchList = document.getElementById('organ-match-list');

    this.elCtrlBee = document.getElementById('ctrl-bee');
    this.elBeeStatusVal = document.getElementById('bee-status-val');
    this.elBeeStamenBtn = document.getElementById('bee-stamen-btn');
    this.elBeePistilBtn = document.getElementById('bee-pistil-btn');
    this.elBeeHintLine = document.getElementById('bee-hint-line');
    this.elFruitDots = document.getElementById('fruit-progress-dots');

    this.elCtrlDispersal = document.getElementById('ctrl-dispersal');
    this.elDispersalProgressVal = document.getElementById('dispersal-progress-val');
    this.elSeedTabs = document.getElementById('seed-tabs');
    this.elSeedTraitBox = document.getElementById('seed-trait-box');
    this.elDispersalMethodGrid = document.getElementById('dispersal-method-grid');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    // 高对比度 OLED 仪表盘读数
    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleO2 = document.getElementById('tele-o2');
    this.elTeleCo2 = document.getElementById('tele-co2');
    this.elTeleSpectrum = document.getElementById('tele-spectrum');
    this.elTeleTransp = document.getElementById('tele-transp');
    this.elTeleStomata = document.getElementById('tele-stomata');
    this.elTeleRate = document.getElementById('tele-rate');

    // Guide Tab 气孔生理与原理卡收集
    this.elGuideOpenStomataBtn = document.getElementById('guide-open-stomata-btn');
    this.elGuideApertureVal = document.getElementById('guide-aperture-val');
    this.elGuideTurgorVal = document.getElementById('guide-turgor-val');
    this.elGuideTranspVal = document.getElementById('guide-transp-val');
    this.elGuideStomataDesc = document.getElementById('guide-stomata-desc');
    this.elGuideScienceList = document.getElementById('guide-science-list');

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

  initProWorkbench() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'BIO-01',
      discipline: '植物生理与光合作用',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 温室操控',
          data: '📊 气体曲线与光谱',
          guide: '📖 气孔显微与昼夜',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updateLiveCharts();
            this.gasChart?.render();
            this.spectrumChart?.render();
          } else if (tabId === 'guide') {
            this.syncGuideTab();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 12,
      allowSnapshot: true,
      snapshotLabel: '定格对照曲线',
      allowProbeToggle: true,
      probeLabel: '叶片生态探针',
      onStep: (dt) => {
        this.stepSimulation(dt, true);
        this.render();
        this.probe?.refresh();
        this.updateLiveCharts();
      },
      onSnapshot: (active) => this.handleSnapshotToggle(active),
      onProbeToggle: (active) => {
        this.probe?.setEnabled(active);
        if (active) {
          this.probe?.refresh();
          this.setFeedback('🔍 叶片生态探针已开启！将探针拖到补光灯、叶片、氧气泡流、CO₂ 气阀或湿润土壤上读取局部微环境数据！', 'ok');
        }
      },
    });

    this.predictGate = createPredictGate(this.elPredictMount, POE_PREDICTIONS[1]);

    this.probe = createCanvasProbe(this.canvas, {
      label: '叶片生态探针',
      style: 'thermometer',
      enabled: false,
      defaultPos: { nx: 0.34, ny: 0.5 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    // LiveChart A: 24h O2 / CO2 昼夜气体交换曲线
    this.gasChart = createLiveChart(this.elGasChartMount, {
      title: '24h 昼夜 O₂ / CO₂ 气体净交换曲线',
      xLabel: '时刻',
      xUnit: 'h',
      yLabel: '净速率',
      yUnit: 'μmol',
      xRange: [0, 24],
      yRange: [-5, 11],
      height: 178,
      series: [
        { id: 'o2', label: 'O₂ 净释放', color: '#0284c7' },
        { id: 'co2', label: 'CO₂ 净释放', color: '#ea580c' },
        { id: 'zero', label: '补偿点(0线)', color: '#64748b', dashed: true },
        { id: 'now', label: '当前时刻 O₂', color: '#15803d' },
      ],
    });

    // LiveChart B: 红/蓝/绿/白光光合作用光谱柱图
    this.spectrumChart = createLiveChart(this.elSpectrumChartMount, {
      title: '叶绿素光合作用光谱柱图 (蓝450·绿530·红660·白)',
      type: 'bar',
      xLabel: '光波段',
      xUnit: 'nm',
      yLabel: '光合效率',
      yUnit: '%',
      xRange: [410, 745],
      yRange: [0, 108],
      height: 178,
      series: [
        { id: 'action', label: '叶绿素标准作用谱', color: '#0f766e' },
        { id: 'actual', label: '当前温室实测', color: '#f59e0b' },
      ],
    });

    // DataNotebook: 实验数据记录本
    this.notebook = createDataNotebook(this.elDataNotebookMount, {
      title: '📋 植物生理实验数据记录本',
      labTitle: '植物光合温室 (BIO-01)',
      columns: [
        { key: 'mode', label: '模式/光色' },
        { key: 'lightTime', label: '时段/光照' },
        { key: 'env', label: '温度/水分' },
        { key: 'netO2', label: '净 O₂ 速率' },
        { key: 'state', label: '气孔/生长状态' },
      ],
      onRecord: () => {
        sound.playClick();
        const row = this.captureNotebookRow();
        queueMicrotask(() => {
          this.workbench?.setDataBadge(this.notebook.getRows().length);
        });
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    const recBtn = this.notebook.element?.querySelector('.lk-nb-btn.primary');
    if (recBtn) recBtn.textContent = '＋ 记录本组植物数据';

    this.syncGuideTab();
  }

  setChartMode(mode) {
    this.activeChartMode = mode === 'spectrum' ? 'spectrum' : 'diurnal';
    const isSpec = this.activeChartMode === 'spectrum';
    this.elChartModeDiurnalBtn.classList.toggle('active', !isSpec);
    this.elChartModeDiurnalBtn.setAttribute('aria-selected', String(!isSpec));
    this.elChartModeSpectrumBtn.classList.toggle('active', isSpec);
    this.elChartModeSpectrumBtn.setAttribute('aria-selected', String(isSpec));
    this.elDiurnalChartPanel.hidden = isSpec;
    this.elSpectrumChartPanel.hidden = !isSpec;
    this.updateLiveCharts();
    if (isSpec) this.spectrumChart?.render();
    else this.gasChart?.render();
  }

  handleSnapshotToggle(active) {
    if (active) {
      const snap = this.getPhysiologySnapshot();
      const label = `${snap.spectrum.shortLabel}·${this.lab.tempC}℃`;
      this.snapshot = {
        label,
        spectrumLabel: snap.spectrum.shortLabel,
        ratePct: snap.photo.ratePct,
        netO2: snap.netO2,
        aperturePct: snap.transp.aperturePct,
        transpMl: snap.transp.transpirationMlPerHr,
      };
      this.gasChart?.pinGhost('o2', `对照(${label})`);
      this.spectrumChart?.pinGhost('actual', `对照(${label})`);
      this.setFeedback(`📌 已定格对照曲线「${label}」(净 O₂ ${formatSigned(snap.netO2)} · 气孔 ${snap.transp.aperturePct}%)！现在改变光色、时段或水分即可对比差异！`, 'ok');
    } else {
      this.snapshot = null;
      this.gasChart?.clearGhost();
      this.spectrumChart?.clearGhost();
      this.setFeedback('已清除对照参考曲线。', 'normal');
    }
  }

  updateLiveCharts() {
    if (!this.gasChart || !this.spectrumChart) return;
    const snap = this.getPhysiologySnapshot();
    const curve = computeDiurnalCurveSeries(
      this.lab.tempC,
      this.lab.waterPct,
      this.lab.lightColor,
      this.lab.co2Pct,
    );
    const curHour = this.activeScene() === 'diurnal'
      ? this.lab.hourOfDay
      : (this.lab.lightPct <= 5 ? 2 : 12);
    const curPoint = computeDiurnalGasBalance(
      curHour,
      this.lab.tempC,
      this.lab.waterPct,
      this.lab.lightColor,
      this.lab.co2Pct,
    );

    this.gasChart.setSeriesData('o2', curve.o2Points);
    this.gasChart.setSeriesData('co2', curve.co2Points);
    this.gasChart.setSeriesData('zero', curve.zeroLine);
    this.gasChart.setSeriesData('now', [{ x: curHour, y: curPoint.netO2Release }]);

    if (this.elGasChartNote) {
      this.elGasChartNote.textContent = `${curPoint.timeLabel} (${snap.spectrum.shortLabel})：净 O₂ ${formatSigned(curPoint.netO2Release)} μmol · 净 CO₂释放 ${formatSigned(curPoint.netCO2Release)} μmol ｜ ${curPoint.phaseLabel}`;
    }

    // 作用谱柱图：450nm 蓝光 (88%)、530nm 绿光 (18%)、660nm 红光 (92%)、白光全谱 (100%)
    const actionPts = [
      { x: 450, y: computeActionSpectrumRate('blue').ratePct },
      { x: 530, y: computeActionSpectrumRate('green').ratePct },
      { x: 660, y: computeActionSpectrumRate('red').ratePct },
      { x: 710, y: computeActionSpectrumRate('white').ratePct },
    ];
    const lightForSpec = Math.max(20, snap.effectiveLightPct);
    const actualPts = [
      { x: 450, y: computePhotosynthesis({ lightPct: lightForSpec, waterPct: this.lab.waterPct, co2Pct: this.lab.co2Pct, tempC: this.lab.tempC, lightColor: 'blue' }).ratePct },
      { x: 530, y: computePhotosynthesis({ lightPct: lightForSpec, waterPct: this.lab.waterPct, co2Pct: this.lab.co2Pct, tempC: this.lab.tempC, lightColor: 'green' }).ratePct },
      { x: 660, y: computePhotosynthesis({ lightPct: lightForSpec, waterPct: this.lab.waterPct, co2Pct: this.lab.co2Pct, tempC: this.lab.tempC, lightColor: 'red' }).ratePct },
      { x: 710, y: computePhotosynthesis({ lightPct: lightForSpec, waterPct: this.lab.waterPct, co2Pct: this.lab.co2Pct, tempC: this.lab.tempC, lightColor: 'white' }).ratePct },
    ];
    this.spectrumChart.setSeriesData('action', actionPts);
    this.spectrumChart.setSeriesData('actual', actualPts);

    this.elSpecPills.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.pickColor === this.lab.lightColor);
    });
    if (this.elSpectrumChartNote) {
      this.elSpectrumChartNote.textContent = `当前光色：${snap.spectrum.emoji} ${snap.spectrum.label} (${snap.spectrum.wavelengthLabel}) · ${snap.spectrum.note}`;
    }
  }

  captureNotebookRow() {
    const scene = this.activeScene();
    if (scene === 'germination') {
      const a = evaluateGerminationCup(this.lab.cupA);
      const b = evaluateGerminationCup(this.lab.cupB);
      return {
        mode: '双杯萌发',
        lightTime: `A:${this.lab.cupA.light ? '光' : '暗'}/B:${this.lab.cupB.light ? '光' : '暗'}`,
        env: `A:${this.lab.cupA.tempC}℃·${WATER_STATES[this.lab.cupA.water].shortLabel}`,
        netO2: '呼吸供能',
        state: `A:${a.sprouted ? `${a.sproutHeightMm}mm` : '未芽'} / B:${b.sprouted ? `${b.sproutHeightMm}mm` : '未芽'}`,
      };
    }
    const snap = this.getPhysiologySnapshot();
    const modeName = scene === 'diurnal'
      ? `昼夜·${snap.spectrum.shortLabel}`
      : (scene === 'stomata' ? `气孔·${snap.spectrum.shortLabel}` : `温室·${snap.spectrum.shortLabel}`);
    const lightTime = scene === 'diurnal'
      ? `${snap.diurnal.timeLabel} (${snap.effectiveLightPct}%)`
      : `光照 ${snap.effectiveLightPct}%`;
    return {
      mode: modeName,
      lightTime,
      env: `${this.lab.tempC}℃ / 水${this.lab.waterPct}%`,
      netO2: `${formatSigned(snap.netO2)} μmol`,
      state: `气孔${snap.transp.aperturePct}% · 蒸腾${snap.transp.transpirationMlPerHr.toFixed(1)}mL/h`,
    };
  }

  buildNotebookSummary(rows) {
    if (!rows.length) {
      return '暂未记录植物实验数据，建议对比「白光 vs 绿光」「正午 vs 深夜」或「湿润 vs 干旱气孔」后再生成实验报告！';
    }
    const notes = [`共记录 ${rows.length} 组植物生理实验观测数据。`];
    const hasGreen = rows.some((r) => String(r.mode).includes('绿光'));
    const hasRedBlue = rows.some((r) => /红光|蓝光|白光/.test(String(r.mode)));
    if (hasGreen && hasRedBlue) {
      notes.push('光谱对比结论：红光(660nm)与蓝光(450nm)被叶绿素强烈吸收，而绿光(530nm)主要被叶片反射导致净产氧显著偏低。');
    }
    const hasNegO2 = rows.some((r) => String(r.netO2).startsWith('-'));
    const hasPosO2 = rows.some((r) => String(r.netO2).startsWith('+'));
    if (hasNegO2 && hasPosO2) {
      notes.push('昼夜对比结论：白天光合作用大于呼吸作用净释放 O₂，夜晚仅剩呼吸作用转为净消耗 O₂ 并释放 CO₂。');
    }
    const hasClosed = rows.some((r) => /气孔([0-9]|1\d)%/.test(String(r.state)));
    const hasOpen = rows.some((r) => /气孔([6-9]\d|100)%/.test(String(r.state)));
    if (hasClosed && hasOpen) {
      notes.push('气孔保水结论：湿润明亮条件下保卫细胞膨胀张开气孔加速蒸腾，干旱或黑暗下气孔紧闭以减少水分散失。');
    }
    return notes.join(' ');
  }

  // 叶片生态探针局部微环境采样
  sampleProbeAt(nx, ny) {
    const x = nx * W;
    const y = ny * H;
    const scene = this.activeScene();

    if (scene === 'germination') {
      const inCupA = Math.abs(x - 170) < 82 && y >= 130 && y <= 325;
      const inCupB = Math.abs(x - 470) < 82 && y >= 130 && y <= 325;
      if (inCupA || inCupB) {
        const cup = inCupA ? this.lab.cupA : this.lab.cupB;
        const evalRes = evaluateGerminationCup(cup);
        const lux = cup.light ? 34000 : 12;
        const moistPct = cup.water === 'dry' ? 6 : (cup.water === 'moist' ? 78 : 100);
        const o2Pct = evalRes.effectiveAir ? '20.9%' : '2.4%(缺氧!)';
        return {
          valueText: `${inCupA ? 'A杯' : 'B杯'} ${cup.tempC}℃ · 水${moistPct}%`,
          subText: `光照 ${lux.toLocaleString()} lux · O₂ ${o2Pct}`,
          accent: evalRes.sprouted ? '#4ade80' : '#fb923c',
        };
      }
      return {
        valueText: '温室空气 25.0℃',
        subText: '将探针移到 A / B 玻璃培育杯中测量局部温湿与氧气',
        accent: '#38bdf8',
      };
    }

    if (scene === 'pollination' || scene === 'dispersal') {
      return {
        valueText: '温室 26.0℃ · 湿度 68%',
        subText: scene === 'pollination' ? '光照 42,000 lux · 适宜蜜蜂采蜜授粉' : '自然生态风场 · 观察种子结构适应',
        accent: '#fbbf24',
      };
    }

    const snap = this.getPhysiologySnapshot();
    const { plantCenterX } = this.getPlantZoneMetrics();
    const lampX = this.anim.lampX;
    const lightPct = snap.effectiveLightPct;
    const baseLux = Math.round((lightPct / 100) * 58000);
    const distLamp = Math.hypot(x - lampX, y - 42);

    // 1. 太阳灯/补光灯近区
    if (distLamp < 72) {
      const lampLux = Math.round(baseLux * 1.25);
      const lampTemp = (this.lab.tempC + (lightPct / 100) * 4.5).toFixed(1);
      return {
        valueText: `${lampLux.toLocaleString()} lux`,
        subText: `${snap.spectrum.shortLabel} · 灯下 ${lampTemp}℃`,
        accent: snap.spectrum.color,
      };
    }

    // 2. CO2 气阀喷口近区
    if (x < 92 && y > 84 && y < 166 && scene !== 'phototropism' && scene !== 'organs') {
      const nozzleCo2 = Math.round(410 + this.lab.co2Pct * 11.5);
      return {
        valueText: `CO₂ ${nozzleCo2} ppm`,
        subText: `气阀开度 ${this.lab.co2Pct}% · 室温 ${this.lab.tempC}℃`,
        accent: '#2dd4bf',
      };
    }

    // 3. 土壤与玻璃花盆根区
    if (Math.abs(x - plantCenterX) < 78 && y >= 252 && y <= 338) {
      const soilTemp = (this.lab.tempC - 1.5 * (this.lab.waterPct / 100)).toFixed(1);
      const soilStatus = this.lab.waterPct < 20 ? '极度干旱!' : (this.lab.waterPct > 70 ? '湿润充沛' : '适度湿润');
      return {
        valueText: `土壤湿度 ${this.lab.waterPct}%`,
        subText: `根区 ${soilTemp}℃ · ${soilStatus}`,
        accent: this.lab.waterPct < 20 ? '#f87171' : '#38bdf8',
      };
    }

    // 4. 叶片冠层区域
    if (Math.abs(x - plantCenterX) < 92 && y >= 136 && y < 252) {
      const leafTemp = (this.lab.tempC + (lightPct / 100) * 1.4 - snap.transp.apertureNorm * 1.9).toFixed(1);
      const leafLux = Math.round(baseLux * (0.82 + 0.18 * (1 - Math.min(1, Math.abs(x - lampX) / 260))));
      return {
        valueText: `叶温 ${leafTemp}℃ · 气孔 ${snap.transp.aperturePct}%`,
        subText: `${leafLux.toLocaleString()} lux · O₂ ${snap.o2Pct}% · CO₂ ${snap.co2Ppm}ppm`,
        accent: '#4ade80',
      };
    }

    // 5. 上升氧气泡流区域
    if (Math.abs(x - plantCenterX) < 76 && y >= 58 && y < 136) {
      return {
        valueText: `O₂ ${snap.o2Pct}% · CO₂ ${snap.co2Ppm}ppm`,
        subText: snap.netO2 >= 0
          ? `上升氧气泡流 · 净释放 ${formatSigned(snap.netO2)} μmol`
          : `夜间呼吸羽流 · 净耗氧 ${formatSigned(snap.netO2)} μmol`,
        accent: snap.netO2 >= 0 ? '#38bdf8' : '#fb923c',
      };
    }

    // 6. 温室环境空气
    const airLux = Math.round(baseLux * 0.72);
    return {
      valueText: `室温 ${this.lab.tempC.toFixed(1)}℃ · ${airLux.toLocaleString()} lux`,
      subText: `O₂ ${snap.o2Pct}% · CO₂ ${snap.co2Ppm} ppm · 水 ${this.lab.waterPct}%`,
      accent: '#38bdf8',
    };
  }

  updatePoeForCurrentContext() {
    if (!this.predictGate) return;
    let key = this.isSandbox ? 'sandbox' : LEVELS[this.levelIdx].id;
    if (this.isSandbox) {
      if (this.lab.sandboxBench === 'diurnal') {
        key = this.lab.lightColor === 'green' ? 'spectrum_green' : 'diurnal';
      } else if (this.lab.sandboxBench === 'stomata' || this.lab.stomataOpen) {
        key = 'stomata';
      } else if (this.lab.lightColor === 'green') {
        key = 'spectrum_green';
      }
    }
    if (key !== this.currentPoeKey) {
      this.currentPoeKey = key;
      const q = POE_PREDICTIONS[key] || POE_PREDICTIONS.sandbox;
      this.predictGate.setQuestion(q);
    }
  }

  maybeRevealSandboxPoe(key) {
    if (!this.predictGate || this.currentPoeKey !== key || this.poeRevealedKeys.has(key)) return;
    const q = POE_PREDICTIONS[key];
    if (q) {
      this.poeRevealedKeys.add(key);
      this.predictGate.reveal(q.correctId, q.explain);
    }
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.elMicroToggle.addEventListener('click', () => {
      sound.playClick();
      this.lab.microscopeOpen = !this.lab.microscopeOpen;
      if (this.lab.microscopeOpen) this.lab.stomataOpen = false;
      this.syncUI();
    });

    this.elStomataToggle.addEventListener('click', () => {
      sound.playClick();
      this.lab.stomataOpen = !this.lab.stomataOpen;
      if (this.lab.stomataOpen) this.lab.microscopeOpen = false;
      this.syncUI();
    });

    this.elBenchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.sandboxBench = btn.dataset.bench;
        if (btn.dataset.bench === 'stomata') {
          this.lab.stomataOpen = true;
          this.lab.microscopeOpen = false;
        } else if (btn.dataset.bench === 'photosynthesis') {
          this.lab.stomataOpen = false;
          this.lab.microscopeOpen = true;
        }
        this.anim.dispersal = null;
        this.renderNav();
        this.syncUI();
      });
    });

    // 24小时昼夜时钟控件
    const setHour = (val, pauseAuto = true) => {
      const next = clamp(Math.round(Number(val) * 4) / 4, 0, 24);
      this.lab.hourOfDay = next >= 24 ? 0 : next;
      if (pauseAuto) this.lab.diurnalAuto = false;
      sound.playClick();
      if (this.lab.hourOfDay < 5 || this.lab.hourOfDay > 20) {
        this.maybeRevealSandboxPoe('diurnal');
      }
      this.syncUI();
    };
    this.elHourSlider.addEventListener('input', (e) => setHour(e.target.value, true));
    this.elHourDec.addEventListener('click', () => setHour((this.lab.hourOfDay - 1 + 24) % 24, true));
    this.elHourInc.addEventListener('click', () => setHour((this.lab.hourOfDay + 1) % 24, true));
    this.elHourPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => setHour(Number(btn.dataset.hour), true));
    });
    this.elDiurnalAutoBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.diurnalAuto = !this.lab.diurnalAuto;
      this.syncUI();
    });

    // 补光灯光谱波长选择（白/红/蓝/绿）
    const applySpectrum = (color) => {
      if (!LIGHT_SPECTRUMS[color]) return;
      this.lab.lightColor = color;
      sound.playSunChime();
      const spec = computeActionSpectrumRate(color);
      this.setFeedback(`${spec.emoji} 已切换为 ${spec.label} (${spec.wavelengthLabel})：${spec.note}`, color === 'green' ? 'warn' : 'ok');
      this.syncUI();
      if (color === 'green') {
        this.maybeRevealSandboxPoe('spectrum_green');
      }
    };
    this.elSpectrumBtns.forEach((btn) => {
      btn.addEventListener('click', () => applySpectrum(btn.dataset.color));
    });
    this.elSpecPills.forEach((btn) => {
      btn.addEventListener('click', () => applySpectrum(btn.dataset.pickColor));
    });

    // 气孔显微快捷情境按钮
    this.elStomataPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.stomataPreset;
        sound.playClick();
        if (preset === 'moist') {
          this.lab.lightPct = 92;
          this.lab.waterPct = 88;
          this.lab.tempC = 26;
          this.setFeedback('☀️ 湿润晴天：保卫细胞吸水膨胀弯曲，气孔大开，蒸腾速率拉升并大量吸收 CO₂！', 'ok');
        } else if (preset === 'drought') {
          this.lab.lightPct = 90;
          this.lab.waterPct = 8;
          this.lab.tempC = 28;
          this.setFeedback('🏜️ 极度干旱：保卫细胞失水皱缩，气孔紧闭保水，蒸腾速率骤降！', 'warn');
          this.maybeRevealSandboxPoe('stomata');
        } else if (preset === 'dark') {
          this.lab.lightPct = 0;
          this.lab.waterPct = 84;
          this.lab.tempC = 21;
          this.setFeedback('🌑 深夜无光：停止光合进气需求，保卫细胞放松关闭气孔以减少夜间失水！', 'warn');
        } else if (preset === 'hot') {
          this.lab.lightPct = 95;
          this.lab.waterPct = 65;
          this.lab.tempC = 45;
          this.setFeedback('🔥 45℃ 酷热午休：高温触发植物保护性收缩气孔，防止叶片快速晒蔫！', 'warn');
        }
        this.syncUI();
      });
    });

    // Chart 切换按钮
    this.elChartModeDiurnalBtn.addEventListener('click', () => {
      sound.playClick();
      this.setChartMode('diurnal');
    });
    this.elChartModeSpectrumBtn.addEventListener('click', () => {
      sound.playClick();
      this.setChartMode('spectrum');
    });

    // Guide Tab 快捷打开气孔显微台
    this.elGuideOpenStomataBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterProBench('stomata');
      this.workbench?.setTab('control');
    });

    // 光合 4 滑块
    const bindSlider = (slider, dec, inc, field, min, max, step, sfx) => {
      const apply = (val) => {
        const next = clamp(Math.round(Number(val)), min, max);
        if (this.lab[field] === next) return;
        this.lab[field] = next;
        if (sfx === 'water') sound.playWaterPour();
        else if (sfx === 'sun') sound.playSunChime();
        else if (sfx === 'bubble') sound.playBubblePop();
        else sound.playClick();
        if (field === 'waterPct' && next <= 15 && (this.activeScene() === 'stomata' || this.lab.stomataOpen)) {
          this.maybeRevealSandboxPoe('stomata');
        }
        this.syncUI();
      };
      slider.addEventListener('input', (e) => apply(e.target.value));
      dec.addEventListener('click', () => apply(this.lab[field] - step));
      inc.addEventListener('click', () => apply(this.lab[field] + step));
    };

    bindSlider(this.elLightSlider, this.elLightDec, this.elLightInc, 'lightPct', 0, 100, 10, 'sun');
    bindSlider(this.elWaterSlider, this.elWaterDec, this.elWaterInc, 'waterPct', 0, 100, 10, 'water');
    bindSlider(this.elCo2Slider, this.elCo2Dec, this.elCo2Inc, 'co2Pct', 0, 100, 10, 'bubble');
    bindSlider(this.elTempSlider, this.elTempDec, this.elTempInc, 'tempC', 0, 50, 5, 'click');

    // 向光性灯位
    this.elSideBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setLightSide(btn.dataset.side);
      });
    });

    // 小蜜蜂授粉按钮
    this.elBeeStamenBtn.addEventListener('click', () => this.flyBeeToStamen());
    this.elBeePistilBtn.addEventListener('click', () => this.flyBeeToPistil());

    // 主按钮
    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => this.handleReset());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.enterSandbox(true);
      }
    });

    // 键盘操作支持
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      const scene = this.activeScene();
      if (key === 'm' && (scene === 'photosynthesis' || scene === 'diurnal')) {
        e.preventDefault();
        sound.playClick();
        if (scene === 'photosynthesis') {
          this.lab.microscopeOpen = !this.lab.microscopeOpen;
          if (this.lab.microscopeOpen) this.lab.stomataOpen = false;
        } else {
          this.lab.stomataOpen = !this.lab.stomataOpen;
        }
        this.syncUI();
      } else if (key === 'h' && !this.isSandbox) {
        e.preventDefault();
        this.handleHint();
      } else if (key === 'r') {
        e.preventDefault();
        this.handleReset();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        this.handleArrowShortcut(delta, e);
      } else if (e.key === 'Enter' && !this.isSandbox) {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault();
        if (this.solved) {
          this.elNextBtn.click();
        } else {
          this.handleSubmit();
        }
      }
    });
  }

  bindCanvasPointerEvents() {
    const toCanvasCoords = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * W,
        y: ((e.clientY - rect.top) / rect.height) * H,
      };
    };

    const canDragLamp = () => {
      const scene = this.activeScene();
      return scene === 'phototropism' || scene === 'photosynthesis' || scene === 'diurnal' || scene === 'stomata';
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const { x, y } = toCanvasCoords(e);
      this.drag.startX = x;
      this.drag.startY = y;
      this.drag.moved = false;

      if (canDragLamp()) {
        const { plantZoneW } = this.getPlantZoneMetrics();
        const lampY = this.activeScene() === 'phototropism' ? 34 : 26;
        const nearLamp = Math.hypot(x - this.anim.lampX, y - (lampY + 12)) < 48
          || (y < 66 && x >= 40 && x <= plantZoneW - 40);
        if (nearLamp) {
          this.drag.active = true;
          this.drag.kind = 'lamp';
          this.drag.pointerId = e.pointerId;
          this.canvas.setPointerCapture?.(e.pointerId);
          this.applyLampDrag(x, false);
          return;
        }
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = toCanvasCoords(e);
      if (this.drag.active && this.drag.pointerId === e.pointerId && this.drag.kind === 'lamp') {
        if (Math.hypot(x - this.drag.startX, y - this.drag.startY) > 4) {
          this.drag.moved = true;
        }
        this.applyLampDrag(x, true);
        return;
      }

      // 悬停手势光标提示
      if (canDragLamp()) {
        const lampY = this.activeScene() === 'phototropism' ? 34 : 26;
        const nearLamp = Math.hypot(x - this.anim.lampX, y - (lampY + 12)) < 44;
        this.canvas.style.cursor = nearLamp ? 'grab' : 'pointer';
      } else {
        this.canvas.style.cursor = 'pointer';
      }
    });

    const endPointer = (e) => {
      const { x, y } = toCanvasCoords(e);
      if (this.drag.active && this.drag.pointerId === e.pointerId) {
        this.drag.active = false;
        this.drag.pointerId = null;
        this.drag.kind = null;
        this.canvas.releasePointerCapture?.(e.pointerId);
        if (this.drag.moved) {
          sound.playSunChime();
          return;
        }
      }
      this.handleCanvasClick(x, y);
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', () => {
      this.drag.active = false;
      this.drag.pointerId = null;
      this.drag.kind = null;
    });
  }

  applyLampDrag(canvasX, liveFeedback) {
    const { plantZoneW } = this.getPlantZoneMetrics();
    const minX = 64;
    const maxX = Math.max(120, plantZoneW - 64);
    const clampedX = clamp(canvasX, minX, maxX);
    const norm = clamp((clampedX - minX) / Math.max(1, maxX - minX), 0, 1);
    this.lab.lampNormX = lerp(0.14, 0.86, norm);
    this.anim.lampX = clampedX;

    const nextSide = norm < 0.34 ? 'left' : (norm > 0.66 ? 'right' : 'top');
    const changedSide = this.lab.lightSide !== nextSide;
    this.lab.lightSide = nextSide;
    if (!this.lab.testedLightSides.includes(nextSide)) {
      this.lab.testedLightSides.push(nextSide);
    }
    if (changedSide && liveFeedback) {
      const info = computeStemBend(nextSide);
      this.setFeedback(`🌻 已将太阳灯拖至「${info.label}」：${info.directionLabel}！`, 'normal');
    }
    this.syncUI();
  }

  handleArrowShortcut(delta, e) {
    const scene = this.activeScene();
    if (scene === 'phototropism') {
      e.preventDefault();
      const sides = ['left', 'top', 'right'];
      const idx = clamp(sides.indexOf(this.lab.lightSide) + delta, 0, 2);
      this.setLightSide(sides[idx]);
    } else if (scene === 'diurnal') {
      e.preventDefault();
      this.lab.diurnalAuto = false;
      this.lab.hourOfDay = (this.lab.hourOfDay + delta + 24) % 24;
      sound.playClick();
      this.syncUI();
    } else if (scene === 'photosynthesis' || scene === 'stomata') {
      const cfg = this.currentConfig();
      const controls = cfg.controls || [];
      if (controls.includes('tempSlider') && !controls.includes('lightSlider')) {
        e.preventDefault();
        this.lab.tempC = clamp(this.lab.tempC + delta * 2, 0, 50);
        sound.playClick();
        this.syncUI();
      } else if (controls.includes('waterSlider') && this.lab.waterPct < 75) {
        e.preventDefault();
        this.lab.waterPct = clamp(this.lab.waterPct + delta * 5, 0, 100);
        sound.playWaterPour();
        this.syncUI();
      } else if (controls.includes('lightSlider') || this.isSandbox) {
        e.preventDefault();
        this.lab.lightPct = clamp(this.lab.lightPct + delta * 5, 0, 100);
        sound.playSunChime();
        this.syncUI();
      }
    }
  }

  handleCanvasClick(x, y) {
    for (let i = this.canvasHotspots.length - 1; i >= 0; i--) {
      const hs = this.canvasHotspots[i];
      if (x >= hs.x && x <= hs.x + hs.w && y >= hs.y && y <= hs.y + hs.h) {
        hs.onClick();
        return;
      }
    }
  }

  setLightSide(side) {
    if (!LIGHT_SIDES[side]) return;
    this.lab.lightSide = side;
    this.lab.lampNormX = side === 'left' ? 0.2 : (side === 'right' ? 0.8 : 0.5);
    if (!this.lab.testedLightSides.includes(side)) {
      this.lab.testedLightSides.push(side);
    }
    sound.playSunChime();
    if (this.activeScene() === 'phototropism') {
      const info = computeStemBend(side);
      this.setFeedback(`🌻 ${info.explanation}`, 'normal');
    }
    this.syncUI();
  }

  flyBeeToStamen() {
    sound.playBeeBuzz();
    this.lab.beeTarget = 'stamen';
    this.lab.hasPollen = true;
    this.anim.beeTargetX = 248;
    this.anim.beeTargetY = 170;
    this.spawnPollenBurst(248, 170, '#facc15', 10);
    this.setFeedback('🌼 嗡嗡嗡！小蜜蜂沾满金黄色的雄蕊花粉啦！快飞去中央的“雌蕊柱头”送花粉吧！', 'warn');
    this.syncUI();
  }

  flyBeeToPistil() {
    sound.playBeeBuzz();
    this.lab.beeTarget = 'pistil';
    this.anim.beeTargetX = 320;
    this.anim.beeTargetY = 152;
    if (this.lab.hasPollen) {
      this.lab.hasPollen = false;
      this.lab.pollinatedCount = Math.min(3, this.lab.pollinatedCount + 1);
      this.spawnPollenBurst(320, 152, '#f59e0b', 18);
      sound.playSproutBloom();
      if (this.lab.pollinatedCount >= 3) {
        this.setFeedback('🍅 太棒啦！3 朵花全部完成授粉，枝头结出 3 颗红彤彤的大果实！', 'ok');
        sound.speak('pollination_fruit');
      } else {
        this.setFeedback(`🌺 第 ${this.lab.pollinatedCount} 次授粉成功！花朵子房膨大变成红果实啦，再继续采花粉传粉吧！`, 'ok');
      }
    } else {
      sound.playWrong();
      this.setFeedback('小蜜蜂身上还没有花粉哦！先点“飞去雄蕊采花粉”，沾满金色花粉再送给雌蕊吧！', 'warn');
    }
    this.syncUI();
  }

  spawnPollenBurst(x, y, color, count) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 35 + Math.random() * 65;
      this.pollenParticles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 15,
        r: 2.5 + Math.random() * 2.5,
        color,
        life: 0.75 + Math.random() * 0.35,
        maxLife: 1.1,
      });
    }
  }

  triggerDispersal(seedId, methodId) {
    const seed = SEED_DISPERSAL[seedId];
    const method = DISPERSAL_METHODS[methodId];
    if (!seed || !method) return;
    this.lab.activeSeed = seedId;
    this.lab.dispersalMatches[seedId] = methodId;
    const isCorrect = seed.method === methodId;
    this.anim.dispersal = {
      seedId,
      methodId,
      correct: isCorrect,
      progress: 0,
      duration: isCorrect ? 2.4 : 1.1,
    };

    if (isCorrect) {
      sound.playSeedPop();
      this.setFeedback(`🎉 ${seed.emoji} ${seed.name}搭上“${method.name}”顺利远行啦！${seed.desc}`, 'ok');
    } else {
      sound.playWrong();
      this.setFeedback(`🤔 ${seed.name}试了试“${method.name}”，好像不太合拍哦！再观察一下它的外形：${seed.trait}！`, 'warn');
    }
    this.syncUI();
  }

  loadLevel(idx, announce = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];
    this.lab = this.cloneState(level.initialState);
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.o2Bubbles = [];
    this.respParticles = [];
    this.vaporParticles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.anim.dispersal = null;
    this.anim.beeX = 140;
    this.anim.beeY = 115;
    this.anim.beeTargetX = 140;
    this.anim.beeTargetY = 115;
    this.anim.fruitScales = [0, 0, 0];

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.setFeedback('观察玻璃温室里的实时现象，动手调节实验台完成本关探究任务吧！', 'normal');
    this.renderNav();
    this.syncUI();

    if (announce) {
      const isChapterStart = level.id === 1 || level.id === 5 || level.id === 9;
      if (isChapterStart) {
        sound.speak(`chapter_${level.chapter}`);
      }
    }
  }

  enterSandbox(announce = false) {
    this.isSandbox = true;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.solved = false;
    this.o2Bubbles = [];
    this.respParticles = [];
    this.vaporParticles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.anim.dispersal = null;

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.setFeedback('🧪 自由实验台模式：可在 6 大生态实验台间自由切换，体验 24h 昼夜光谱、气孔显微蒸腾与叶绿体工厂！', 'normal');
    this.renderNav();
    this.syncUI();

    if (announce) sound.speak('sandbox');
  }

  enterProBench(benchId) {
    this.isSandbox = true;
    const base = this.cloneState(SANDBOX_MODE.initialState);
    base.sandboxBench = benchId;
    if (benchId === 'diurnal') {
      base.hourOfDay = 8;
      base.diurnalAuto = true;
      base.lightColor = 'white';
      base.waterPct = 85;
      base.co2Pct = 85;
      base.tempC = 25;
      base.stomataOpen = false;
    } else if (benchId === 'stomata') {
      base.lightPct = 90;
      base.waterPct = 86;
      base.co2Pct = 85;
      base.tempC = 26;
      base.stomataOpen = true;
      base.microscopeOpen = false;
    }
    this.lab = base;
    this.solved = false;
    this.o2Bubbles = [];
    this.respParticles = [];
    this.vaporParticles = [];
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    if (benchId === 'diurnal') {
      this.setFeedback('🌗 24h 昼夜与光谱温室已启动！观察白天净释放 O₂、夜晚仅呼吸消耗 O₂，并切换白/红/蓝/绿光测试叶绿素光谱！', 'ok');
    } else if (benchId === 'stomata') {
      this.setFeedback('🔬 气孔显微与蒸腾实验台已启动！点击不同情境或调节水分与光照，看一对保卫细胞如何张开蒸腾或闭合保水！', 'ok');
    }
    this.renderNav();
    this.syncUI();
  }

  renderNav() {
    const totalStars = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    // 篇章条 + 2 个专业生命科学实验台直达 + 自由实验台
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(ch.range[0] - 1, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const diurnalBtn = document.createElement('button');
    diurnalBtn.type = 'button';
    diurnalBtn.className = `chap-btn pro-tab${this.isSandbox && this.lab.sandboxBench === 'diurnal' ? ' active' : ''}`;
    diurnalBtn.textContent = '🌗 24h昼夜与光谱';
    diurnalBtn.addEventListener('click', () => {
      sound.playSunChime();
      this.enterProBench('diurnal');
    });
    this.elChapterStrip.appendChild(diurnalBtn);

    const stomataBtn = document.createElement('button');
    stomataBtn.type = 'button';
    stomataBtn.className = `chap-btn pro-tab${this.isSandbox && this.lab.sandboxBench === 'stomata' ? ' active' : ''}`;
    stomataBtn.textContent = '🔬 气孔显微视角';
    stomataBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterProBench('stomata');
    });
    this.elChapterStrip.appendChild(stomataBtn);

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox && this.lab.sandboxBench !== 'diurnal' && this.lab.sandboxBench !== 'stomata' ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(true);
    });
    this.elChapterStrip.appendChild(sbBtn);

    // 关卡直选条 / 沙盒预设
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playSunChime();
          const st = preset.state;
          if (st.sandboxBench) this.lab.sandboxBench = st.sandboxBench;
          if (st.cupA) this.lab.cupA = normalizeGerminationCup(st.cupA);
          if (st.cupB) this.lab.cupB = normalizeGerminationCup(st.cupB);
          if (st.lightPct !== undefined) this.lab.lightPct = st.lightPct;
          if (st.waterPct !== undefined) this.lab.waterPct = st.waterPct;
          if (st.co2Pct !== undefined) this.lab.co2Pct = st.co2Pct;
          if (st.tempC !== undefined) this.lab.tempC = st.tempC;
          if (st.lightColor !== undefined) this.lab.lightColor = st.lightColor;
          if (st.hourOfDay !== undefined) this.lab.hourOfDay = st.hourOfDay;
          if (st.diurnalAuto !== undefined) this.lab.diurnalAuto = st.diurnalAuto;
          if (st.lightSide !== undefined) {
            this.lab.lightSide = st.lightSide;
            this.lab.lampNormX = st.lightSide === 'left' ? 0.2 : (st.lightSide === 'right' ? 0.8 : 0.5);
          }
          if (st.microscopeOpen !== undefined) this.lab.microscopeOpen = st.microscopeOpen;
          if (st.stomataOpen !== undefined) this.lab.stomataOpen = st.stomataOpen;
          if (st.activeSeed !== undefined) this.lab.activeSeed = st.activeSeed;
          if (st.dispersalMatches) this.lab.dispersalMatches = { ...st.dispersalMatches };
          if (st.sandboxBench === 'travel' && st.activeSeed) {
            this.triggerDispersal(st.activeSeed, SEED_DISPERSAL[st.activeSeed].method);
          }
          this.setFeedback(`🧪 ${preset.tip}`, 'ok');
          this.renderNav();
          this.syncUI();
        });
        this.elLevelStrip.appendChild(btn);
      }
    } else {
      const ch = CHAPTERS.find((c) => c.id === activeChapter) || CHAPTERS[0];
      const chLevels = LEVELS.filter((l) => l.chapter === ch.id);
      for (const lv of chLevels) {
        const idx = lv.id - 1;
        const stars = this.progress[lv.id] || 0;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
        pill.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(idx, false);
        });
        this.elLevelStrip.appendChild(pill);
      }
    }
  }

  syncUI() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const controls = cfg.controls || [];

    if (this.isSandbox && scene === 'diurnal') {
      this.elQuestion.textContent = '🌗 24 小时昼夜循环与光谱温室：切换白/红/蓝/绿补光灯，拖动或自动运行 00:00→24:00 时钟，对比白天光合净释 O₂ 与夜晚呼吸耗 O₂ 释 CO₂！';
    } else if (this.isSandbox && scene === 'stomata') {
      this.elQuestion.textContent = '🔬 叶片气孔显微与蒸腾速率计：观察一对肾形保卫细胞如何在湿润晴天吸水张开吐出水蒸气，又如何在干旱或黑夜紧闭保水！';
    } else {
      this.elQuestion.textContent = cfg.question;
    }

    this.elLevelTag.textContent = this.isSandbox
      ? (scene === 'diurnal' ? '🌗 24h昼夜光谱' : (scene === 'stomata' ? '🔬 气孔显微台' : '🧪 自由实验台'))
      : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.toggle('sandbox', this.isSandbox);

    // 显微镜与气孔放大镜按钮
    const showChloroBtn = scene === 'photosynthesis';
    const showStomataBtn = scene === 'photosynthesis' || scene === 'diurnal';
    this.elMicroToggle.hidden = !showChloroBtn;
    this.elStomataToggle.hidden = !showStomataBtn;

    if (showChloroBtn) {
      this.elMicroToggle.classList.toggle('active', this.lab.microscopeOpen && !this.lab.stomataOpen);
      this.elMicroToggle.setAttribute('aria-pressed', String(this.lab.microscopeOpen && !this.lab.stomataOpen));
      this.elMicroToggle.textContent = (this.lab.microscopeOpen && !this.lab.stomataOpen) ? '🔬 叶绿体窗：开' : '🔬 叶绿体窗：关';
    }
    if (showStomataBtn) {
      this.elStomataToggle.classList.toggle('active', this.lab.stomataOpen);
      this.elStomataToggle.setAttribute('aria-pressed', String(this.lab.stomataOpen));
      this.elStomataToggle.textContent = this.lab.stomataOpen ? '🔎 气孔显微：开' : '🔎 气孔显微：关';
    }

    // 画布交互提示条
    if (scene === 'photosynthesis' || scene === 'diurnal' || scene === 'stomata') {
      this.elCanvasDragHint.hidden = false;
      this.elCanvasDragHint.textContent = '✋ 左右拖动顶部补光灯观察向光弯曲 · 点击叶片聚焦气孔显微';
    } else if (scene === 'phototropism') {
      this.elCanvasDragHint.hidden = false;
      this.elCanvasDragHint.textContent = '✋ 直接左右拖动顶部太阳灯，看盆栽茎叶追光弯曲！';
    } else {
      this.elCanvasDragHint.hidden = true;
    }

    // 控制组可见性
    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    const showGerm = scene === 'germination';
    const showPhoto = scene === 'photosynthesis';
    const showDiurnal = scene === 'diurnal';
    const showStomata = scene === 'stomata';
    const showSpectrum = showDiurnal || (this.isSandbox && (showPhoto || showStomata));
    const showStomataPresets = showStomata || (showPhoto && this.lab.stomataOpen);
    const showLightSide = scene === 'phototropism' || (this.isSandbox && showPhoto);
    const showOrgans = scene === 'organs';
    const showBee = scene === 'pollination';
    const showDispersal = scene === 'dispersal';
    const showChoice = !this.isSandbox && controls.includes('choice') && Array.isArray(cfg.choices);

    this.elCtrlGermination.hidden = !showGerm;
    this.elCtrlDiurnal.hidden = !showDiurnal;
    this.elCtrlSpectrum.hidden = !showSpectrum;
    this.elCtrlStomataPresets.hidden = !showStomataPresets;

    this.elCtrlLight.hidden = !((showPhoto && (this.isSandbox || controls.includes('lightSlider'))) || showStomata);
    this.elCtrlWater.hidden = !((showPhoto && (this.isSandbox || controls.includes('waterSlider'))) || showDiurnal || showStomata);
    this.elCtrlCo2.hidden = !((showPhoto && (this.isSandbox || controls.includes('co2Slider'))) || showDiurnal);
    this.elCtrlTemp.hidden = !((showPhoto && (this.isSandbox || controls.includes('tempSlider'))) || showDiurnal || showStomata);

    this.elCtrlLightSide.hidden = !showLightSide;
    this.elCtrlOrgans.hidden = !showOrgans;
    this.elCtrlBee.hidden = !showBee;
    this.elCtrlDispersal.hidden = !showDispersal;
    this.elCtrlChoice.hidden = !showChoice;

    // 高对比度 OLED 仪表盘在所有光合/昼夜/气孔/向光场景均显示
    const showOledTele = showPhoto || showDiurnal || showStomata || scene === 'phototropism';
    this.elSandboxTele.hidden = !showOledTele;

    if (this.isSandbox) {
      this.elSandboxBenchVal.textContent = BENCH_NAMES[this.lab.sandboxBench] || '光合温室';
      this.elBenchBtns.forEach((b) => b.classList.toggle('active', b.dataset.bench === this.lab.sandboxBench));
    }

    if (showGerm) this.renderGerminationControls(controls);
    if (showDiurnal) this.syncDiurnalControls();
    if (showSpectrum) this.syncSpectrumControls();
    if (showStomataPresets) this.syncStomataControls();
    if (showPhoto || showDiurnal || showStomata) this.syncPhotoControls();
    if (showLightSide) this.syncLightSideControls();
    if (showOrgans) this.renderOrganControls();
    if (showBee) this.syncBeeControls();
    if (showDispersal) this.renderDispersalControls();
    if (showChoice) this.renderChoiceControls(cfg.choices);
    if (showOledTele) this.syncOledTelemetry();

    this.syncStageBadges(scene);
    this.syncGuideTab();
    this.updatePoeForCurrentContext();
    this.updateLiveCharts();
    this.probe?.refresh();
  }

  syncDiurnalControls() {
    const snap = this.getPhysiologySnapshot();
    const d = snap.diurnal;
    this.elHourSlider.value = String(this.lab.hourOfDay);
    const icon = d.isDaytime ? '☀️' : '🌙';
    this.elHourVal.textContent = `${icon} ${d.timeLabel} · 光强 ${d.solarPct}%`;
    this.elDiurnalPhaseLine.textContent = d.phaseLabel;
    this.elDiurnalAutoBtn.classList.toggle('active', this.lab.diurnalAuto);
    this.elDiurnalAutoBtn.setAttribute('aria-pressed', String(this.lab.diurnalAuto));
    this.elDiurnalAutoBtn.textContent = this.lab.diurnalAuto ? '⏱ 自动走时：开' : '⏱ 自动走时：关';
  }

  syncSpectrumControls() {
    const spec = computeActionSpectrumRate(this.lab.lightColor);
    this.elSpectrumVal.textContent = `${spec.shortLabel} · 效率 ${spec.ratePct}%`;
    this.elSpectrumNote.textContent = `${spec.emoji} ${spec.note}`;
    this.elSpectrumBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.color === this.lab.lightColor);
    });
  }

  syncStomataControls() {
    const snap = this.getPhysiologySnapshot();
    const tr = snap.transp;
    this.elStomataStatusVal.textContent = `${tr.statusLabel.split(' · ')[0]} · ${tr.aperturePct}%`;
    this.elStomataNoteLine.textContent = `🔬 ${tr.guardCellNote}（蒸腾速率 ${tr.transpirationMlPerHr.toFixed(1)} mL/h）`;
  }

  syncOledTelemetry() {
    const snap = this.getPhysiologySnapshot();
    const netO2 = snap.netO2;
    const netCO2 = snap.netCO2Absorb;

    this.elTeleO2.textContent = `${formatSigned(netO2)} μmol`;
    this.elTeleO2.className = `tele-v ${netO2 > 0.3 ? 'blue' : (netO2 < -0.3 ? 'red' : 'amber')}`;

    this.elTeleCo2.textContent = `${formatSigned(netCO2)} μmol`;
    this.elTeleCo2.className = `tele-v ${netCO2 > 0.3 ? 'green' : (netCO2 < -0.3 ? 'orange' : 'amber')}`;

    this.elTeleSpectrum.textContent = `${snap.spectrum.shortLabel}`;
    this.elTeleSpectrum.className = `tele-v ${snap.spectrum.id === 'green' ? 'red' : 'amber'}`;

    this.elTeleTransp.textContent = `${snap.transp.transpirationMlPerHr.toFixed(1)} mL/h`;
    this.elTeleTransp.className = `tele-v ${snap.transp.aperturePct >= 50 ? 'cyan' : 'amber'}`;

    const shortStomata = snap.transp.aperturePct >= 65 ? '大开' : (snap.transp.aperturePct >= 25 ? '半开' : '闭合');
    this.elTeleStomata.textContent = `${snap.transp.aperturePct}% · ${shortStomata}`;
    this.elTeleStomata.className = `tele-v ${snap.transp.aperturePct >= 65 ? 'teal' : (snap.transp.aperturePct < 20 ? 'red' : 'amber')}`;

    const limText = LIMIT_LABELS[snap.photo.limitingFactor] || '无短板';
    this.elTeleRate.textContent = `${snap.photo.ratePct}% · ${limText.split(' · ')[0]}`;
    this.elTeleRate.className = `tele-v ${snap.photo.ratePct >= 70 ? 'green' : (snap.photo.ratePct >= 30 ? 'amber' : 'red')}`;
  }

  syncGuideTab() {
    const snap = this.getPhysiologySnapshot();
    const tr = snap.transp;
    if (this.elGuideApertureVal) this.elGuideApertureVal.textContent = `${tr.aperturePct}%`;
    if (this.elGuideTurgorVal) this.elGuideTurgorVal.textContent = `${tr.turgorPct}%`;
    if (this.elGuideTranspVal) this.elGuideTranspVal.textContent = `${tr.transpirationMlPerHr.toFixed(1)} mL/h`;
    if (this.elGuideStomataDesc) this.elGuideStomataDesc.textContent = `${tr.statusLabel}：${tr.guardCellNote}`;

    if (this.elGuideScienceList) {
      const unlocked = LEVELS.filter((lv) => (this.progress[lv.id] || 0) > 0);
      this.workbench?.setGuideBadge(unlocked.length);
      if (unlocked.length === 0) {
        this.elGuideScienceList.innerHTML = '<div class="guide-empty">完成任意关卡后，对应的植物生命科学原理卡将自动收录在这里，方便随时复盘！</div>';
      } else {
        this.elGuideScienceList.innerHTML = '';
        for (const lv of unlocked) {
          const item = document.createElement('div');
          item.className = 'guide-unlocked-card';
          item.innerHTML = `
            <div class="guide-unlocked-head">第 ${lv.id} 关 · ${lv.scienceCard.title}</div>
            <div class="guide-unlocked-body">${lv.scienceCard.body}</div>
            <div class="guide-unlocked-formula">${lv.scienceCard.formula}</div>
          `;
          this.elGuideScienceList.appendChild(item);
        }
      }
    }
  }

  renderGerminationControls(controls) {
    const showAir = this.isSandbox || controls.includes('cupAir');
    const evalA = evaluateGerminationCup(this.lab.cupA);
    const evalB = evaluateGerminationCup(this.lab.cupB);
    const diffCheck = checkControlledExperiment(this.lab.cupA, this.lab.cupB, null);
    const diffs = diffCheck.changedVariables;

    if (diffs.length === 0) {
      this.elDiffVarBadge.textContent = '两杯条件相同';
      this.elDiffVarBadge.className = 'ctrl-val warm-val';
    } else if (diffs.length === 1) {
      this.elDiffVarBadge.textContent = `✅ 仅 1 项不同：${GERMINATION_VAR_LABELS[diffs[0]]}`;
      this.elDiffVarBadge.className = 'ctrl-val';
    } else {
      const names = diffs.map((d) => GERMINATION_VAR_LABELS[d]).join('·');
      this.elDiffVarBadge.textContent = `⚠️ ${diffs.length} 项不同：${names}`;
      this.elDiffVarBadge.className = 'ctrl-val err-val';
    }

    this.elCupCardsGrid.innerHTML = '';
    const cups = [
      { key: 'cupA', title: '🅰️ A 号杯', cls: 'cup-a', cup: this.lab.cupA, res: evalA },
      { key: 'cupB', title: '🅱️ B 号杯', cls: 'cup-b', cup: this.lab.cupB, res: evalB },
    ];

    for (const item of cups) {
      const card = document.createElement('div');
      card.className = `cup-panel ${item.cls}`;

      const tagCls = item.res.sprouted ? (item.res.isDarkSprout ? 'dark-ok' : 'ok') : 'fail';
      const tagText = item.res.sprouted
        ? (item.res.isDarkSprout ? `🌑 萌发 ${item.res.sproutHeightMm}mm` : `🌱 萌发 ${item.res.sproutHeightMm}mm`)
        : '休眠/未发芽';

      const head = document.createElement('div');
      head.className = 'cup-head';
      head.innerHTML = `<span class="cup-title">${item.title}</span><span class="cup-sprout-tag ${tagCls}">${tagText}</span>`;
      card.appendChild(head);

      // 水分 3 选 1
      const wRow = document.createElement('div');
      wRow.className = 'cup-row';
      wRow.innerHTML = `<div class="cup-row-label"><span>💧 水分</span><span>${WATER_STATES[item.cup.water].shortLabel}</span></div>`;
      const wSeg = document.createElement('div');
      wSeg.className = 'mini-seg';
      for (const wId of ['dry', 'moist', 'flooded']) {
        const b = document.createElement('button');
        b.type = 'button';
        const isActive = item.cup.water === wId;
        const activeTone = wId === 'flooded' ? 'blue' : (wId === 'dry' ? 'amber' : '');
        b.className = `mini-btn${isActive ? ` active ${activeTone}` : ''}`;
        b.textContent = WATER_STATES[wId].shortLabel;
        b.addEventListener('click', () => {
          this.lab[item.key].water = wId;
          if (wId === 'dry') sound.playClick();
          else sound.playWaterPour();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        wSeg.appendChild(b);
      }
      wRow.appendChild(wSeg);
      card.appendChild(wRow);

      // 空气 2 选 1（第 2 关与沙盒显示）
      if (showAir) {
        const aRow = document.createElement('div');
        aRow.className = 'cup-row';
        aRow.innerHTML = `<div class="cup-row-label"><span>💨 空气盖</span><span>${item.cup.air ? '敞口通气' : '密封隔绝'}</span></div>`;
        const aSeg = document.createElement('div');
        aSeg.className = 'mini-seg two';
        [
          { val: true, text: '通气' },
          { val: false, text: '密封' },
        ].forEach((opt) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `mini-btn${item.cup.air === opt.val ? ` active ${opt.val ? '' : 'slate'}` : ''}`;
          b.textContent = opt.text;
          b.addEventListener('click', () => {
            this.lab[item.key].air = opt.val;
            sound.playClick();
            this.checkSproutAudio(item.key);
            this.syncUI();
          });
          aSeg.appendChild(b);
        });
        aRow.appendChild(aSeg);
        card.appendChild(aRow);
      }

      // 温度 3 预设
      const tRow = document.createElement('div');
      tRow.className = 'cup-row';
      tRow.innerHTML = `<div class="cup-row-label"><span>🌡️ 温度</span><span>${item.cup.tempC}℃</span></div>`;
      const tSeg = document.createElement('div');
      tSeg.className = 'mini-seg';
      for (const tp of TEMP_PRESETS) {
        const isNear = Math.abs(item.cup.tempC - tp.tempC) <= 4;
        const b = document.createElement('button');
        b.type = 'button';
        const tone = tp.tempC < 18 ? 'blue' : (tp.tempC > 32 ? 'amber' : '');
        b.className = `mini-btn${isNear ? ` active ${tone}` : ''}`;
        b.textContent = tp.label;
        b.addEventListener('click', () => {
          this.lab[item.key].tempC = tp.tempC;
          sound.playClick();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        tSeg.appendChild(b);
      }
      tRow.appendChild(tSeg);
      card.appendChild(tRow);

      // 光照 2 选 1
      const lRow = document.createElement('div');
      lRow.className = 'cup-row';
      lRow.innerHTML = `<div class="cup-row-label"><span>☀️ 光照</span><span>${item.cup.light ? '阳光照射' : '黑布遮光'}</span></div>`;
      const lSeg = document.createElement('div');
      lSeg.className = 'mini-seg two';
      [
        { val: true, text: '☀️ 阳光' },
        { val: false, text: '🌑 黑暗' },
      ].forEach((opt) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `mini-btn${item.cup.light === opt.val ? ` active ${opt.val ? 'amber' : 'slate'}` : ''}`;
        b.textContent = opt.text;
        b.addEventListener('click', () => {
          this.lab[item.key].light = opt.val;
          if (opt.val) sound.playSunChime();
          else sound.playClick();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        lSeg.appendChild(b);
      });
      lRow.appendChild(lSeg);
      card.appendChild(lRow);

      this.elCupCardsGrid.appendChild(card);
    }
  }

  checkSproutAudio(cupKey) {
    const res = evaluateGerminationCup(this.lab[cupKey]);
    if (res.sprouted) {
      sound.playSproutBloom();
    }
  }

  syncPhotoControls() {
    this.elLightSlider.value = String(this.lab.lightPct);
    this.elLightVal.textContent = `${this.lab.lightPct}%`;

    this.elWaterSlider.value = String(this.lab.waterPct);
    this.elWaterVal.textContent = `${this.lab.waterPct}%`;

    this.elCo2Slider.value = String(this.lab.co2Pct);
    this.elCo2Val.textContent = `${this.lab.co2Pct}%`;

    this.elTempSlider.value = String(this.lab.tempC);
    const tempEmoji = this.lab.tempC < 10 ? '❄️' : (this.lab.tempC > 38 ? '🔥' : '🌤️');
    this.elTempVal.textContent = `${tempEmoji} ${this.lab.tempC}℃`;
  }

  syncLightSideControls() {
    const info = computeStemBend(this.lab.lightSide);
    this.elLightSideVal.textContent = info.label;
    this.elLightSideNote.textContent = `${info.directionLabel} · ${info.explanation}`;
    this.elSideBtns.forEach((btn) => {
      const side = btn.dataset.side;
      btn.classList.toggle('active', side === this.lab.lightSide);
      btn.classList.toggle('tested', this.lab.testedLightSides.includes(side));
    });
  }

  renderOrganControls() {
    const evalOrg = evaluateOrganMatching(this.lab.organMatches);
    const answeredCount = Object.values(evalOrg.results).filter((r) => Boolean(r.chosen)).length;
    this.elOrganProgressVal.textContent = `${answeredCount} / ${evalOrg.total} 已配对`;
    this.elOrganMatchList.innerHTML = '';

    const organIds = ['root', 'stem', 'leaf', 'flower_fruit'];
    for (const task of ORGAN_TASKS) {
      const chosen = this.lab.organMatches[task.id] || '';
      const card = document.createElement('div');
      card.className = `organ-task-card${chosen ? ' matched' : ''}`;
      card.innerHTML = `<div class="organ-task-prompt">📌 ${task.prompt}</div>`;

      const row = document.createElement('div');
      row.className = 'organ-btn-row';
      for (const oid of organIds) {
        const org = PLANT_ORGANS[oid];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `mini-btn${chosen === oid ? ' active' : ''}`;
        b.textContent = `${org.emoji}${org.name}`;
        b.addEventListener('click', () => {
          sound.playClick();
          this.lab.organMatches[task.id] = oid;
          this.lab.activeOrgan = oid;
          if (!this.lab.inspectedOrgans.includes(oid)) this.lab.inspectedOrgans.push(oid);
          this.setFeedback(`${org.emoji} ${org.name}：${org.roleDesc}`, 'normal');
          this.syncUI();
        });
        row.appendChild(b);
      }
      card.appendChild(row);
      this.elOrganMatchList.appendChild(card);
    }
  }

  syncBeeControls() {
    this.elBeeStatusVal.textContent = `已结 ${this.lab.pollinatedCount} / 3 颗果`;
    this.elBeeHintLine.textContent = this.lab.hasPollen
      ? '✨ 小蜜蜂身上沾满金色花粉啦！立刻飞去中央“雌蕊”完成授粉吧！'
      : '先飞去“雄蕊”采花粉，再飞去“雌蕊”送花粉（也可以直接点画布花蕊）！';

    this.elFruitDots.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const span = document.createElement('span');
      span.className = `fruit-dot${i < this.lab.pollinatedCount ? ' ripe' : ''}`;
      span.textContent = '🍅';
      this.elFruitDots.appendChild(span);
    }
  }

  renderDispersalControls() {
    const evalDisp = evaluateSeedDispersal(this.lab.dispersalMatches);
    const matchedCount = Object.values(evalDisp.results).filter((r) => Boolean(r.chosen)).length;
    this.elDispersalProgressVal.textContent = `${matchedCount} / ${evalDisp.total} 已选定`;

    this.elSeedTabs.innerHTML = '';
    for (const seed of Object.values(SEED_DISPERSAL)) {
      const chosenMethod = this.lab.dispersalMatches[seed.id];
      const isRight = chosenMethod === seed.method;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seed-tab-btn${this.lab.activeSeed === seed.id ? ' active' : ''}`;
      const badgeTxt = chosenMethod
        ? (isRight ? `✓ ${DISPERSAL_METHODS[chosenMethod].shortName}` : DISPERSAL_METHODS[chosenMethod].shortName)
        : '待选';
      btn.innerHTML = `<span>${seed.emoji} ${seed.name.split('（')[0]}</span><span class="seed-badge${isRight ? ' done' : ''}">${badgeTxt}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.activeSeed = seed.id;
        this.anim.dispersal = null;
        this.syncUI();
      });
      this.elSeedTabs.appendChild(btn);
    }

    const activeSeedObj = SEED_DISPERSAL[this.lab.activeSeed] || SEED_DISPERSAL.dandelion;
    this.elSeedTraitBox.textContent = `${activeSeedObj.emoji} ${activeSeedObj.name}特征：${activeSeedObj.trait}`;

    this.elDispersalMethodGrid.innerHTML = '';
    const currentChoice = this.lab.dispersalMatches[activeSeedObj.id] || '';
    for (const m of Object.values(DISPERSAL_METHODS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn${currentChoice === m.id ? ' active' : ''}`;
      btn.textContent = `${m.emoji} ${m.name}`;
      btn.addEventListener('click', () => {
        this.triggerDispersal(activeSeedObj.id, m.id);
      });
      this.elDispersalMethodGrid.appendChild(btn);
    }
  }

  renderChoiceControls(choices) {
    this.elChoiceList.innerHTML = '';
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `choice-btn${this.lab.selectedChoice === ch.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === ch.id));
      btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.selectedChoice = ch.id;
        this.syncUI();
      });
      this.elChoiceList.appendChild(btn);
    }
  }

  syncStageBadges(scene) {
    if (scene === 'germination') {
      const evalA = evaluateGerminationCup(this.lab.cupA);
      const evalB = evaluateGerminationCup(this.lab.cupB);
      this.elBadge1.textContent = evalA.sprouted
        ? `A杯：🌱 萌发 ${evalA.sproutHeightMm}mm`
        : 'A杯：⏸ 未发芽';
      this.elBadge1.className = `status-pill ${evalA.sprouted ? 'state-good' : 'state-warn'}`;

      this.elBadge2.textContent = evalB.sprouted
        ? `B杯：${evalB.isDarkSprout ? '🌑 黑暗萌发' : '🌱 萌发'} ${evalB.sproutHeightMm}mm`
        : 'B杯：⏸ 未发芽';
      this.elBadge2.className = `status-pill ${evalB.sprouted ? 'state-good' : 'state-warn'}`;

      const diffs = checkControlledExperiment(this.lab.cupA, this.lab.cupB, null).changedVariables;
      this.elBadge3.textContent = diffs.length === 1
        ? `🔬 单一变量：${GERMINATION_VAR_LABELS[diffs[0]]}`
        : `🔬 差异变量：${diffs.length} 项`;
      this.elBadge3.className = `status-pill ${diffs.length === 1 ? 'teal-pill' : 'state-bad'}`;
    } else if (scene === 'diurnal') {
      const snap = this.getPhysiologySnapshot();
      const d = snap.diurnal;
      this.elBadge1.textContent = `🕒 ${d.timeLabel} · ${d.isDaytime ? '☀️白天' : '🌙夜晚'}`;
      this.elBadge1.className = `status-pill ${d.isDaytime ? 'warm-pill' : 'state-idle'}`;

      this.elBadge2.textContent = `🫧 净 O₂ ${formatSigned(d.netO2Release)} μmol`;
      this.elBadge2.className = `status-pill ${d.netO2Release > 0.3 ? 'state-good' : (d.netO2Release < -0.3 ? 'state-bad' : 'state-warn')}`;

      this.elBadge3.textContent = `${snap.spectrum.emoji} ${snap.spectrum.shortLabel} (${snap.spectrum.ratePct}%)`;
      this.elBadge3.className = `status-pill ${snap.spectrum.id === 'green' ? 'state-warn' : 'teal-pill'}`;
    } else if (scene === 'stomata') {
      const snap = this.getPhysiologySnapshot();
      const tr = snap.transp;
      this.elBadge1.textContent = `🔬 气孔开度 ${tr.aperturePct}%`;
      this.elBadge1.className = `status-pill ${tr.aperturePct >= 65 ? 'state-good' : (tr.aperturePct < 20 ? 'state-bad' : 'state-warn')}`;

      this.elBadge2.textContent = `💧 蒸腾 ${tr.transpirationMlPerHr.toFixed(1)} mL/h`;
      this.elBadge2.className = 'status-pill teal-pill';

      this.elBadge3.textContent = `🌿 ${tr.statusLabel.split(' · ')[0]}`;
      this.elBadge3.className = `status-pill ${tr.aperturePct >= 65 ? 'state-good' : 'warm-pill'}`;
    } else if (scene === 'photosynthesis') {
      const snap = this.getPhysiologySnapshot();
      const photo = snap.photo;
      this.elBadge1.textContent = `⚡ 光合速率 ${photo.ratePct}%`;
      this.elBadge1.className = `status-pill ${photo.ratePct >= 70 ? 'state-good' : (photo.ratePct >= 30 ? 'state-warn' : 'state-bad')}`;

      this.elBadge2.textContent = `🫧 O₂ ${photo.o2BubblesPerSec.toFixed(1)} 泡/秒`;
      this.elBadge2.className = 'status-pill teal-pill';

      this.elBadge3.textContent = `🔍 ${LIMIT_LABELS[photo.limitingFactor] || '无短板'}`;
      this.elBadge3.className = `status-pill ${photo.limitingFactor === 'none' ? 'state-good' : 'warm-pill'}`;
    } else if (scene === 'phototropism') {
      const info = computeStemBend(this.lab.lightSide);
      this.elBadge1.textContent = `☀️ 光源：${info.label}`;
      this.elBadge1.className = 'status-pill warm-pill';
      this.elBadge2.textContent = `🌻 ${info.directionLabel}`;
      this.elBadge2.className = 'status-pill state-good';
      this.elBadge3.textContent = `已观察 ${this.lab.testedLightSides.length} / 3 方位`;
      this.elBadge3.className = 'status-pill teal-pill';
    } else if (scene === 'organs') {
      const org = PLANT_ORGANS[this.lab.activeOrgan] || PLANT_ORGANS.root;
      const evalOrg = evaluateOrganMatching(this.lab.organMatches);
      this.elBadge1.textContent = `🔍 聚焦：${org.emoji} ${org.name}`;
      this.elBadge1.className = 'status-pill state-good';
      this.elBadge2.textContent = `已配对 ${Object.keys(this.lab.organMatches).length} / ${evalOrg.total}`;
      this.elBadge2.className = 'status-pill teal-pill';
      this.elBadge3.textContent = '👆 可点击画布器官观察';
      this.elBadge3.className = 'status-pill warm-pill';
    } else if (scene === 'pollination') {
      this.elBadge1.textContent = this.lab.hasPollen ? '🐝 携带金色花粉中' : '🐝 空手飞行中';
      this.elBadge1.className = `status-pill ${this.lab.hasPollen ? 'warm-pill' : 'state-idle'}`;
      this.elBadge2.textContent = `🍅 已结果 ${this.lab.pollinatedCount} / 3`;
      this.elBadge2.className = `status-pill ${this.lab.pollinatedCount >= 3 ? 'state-good' : 'teal-pill'}`;
      this.elBadge3.textContent = '🌼 雄蕊 → 🌺 雌蕊';
      this.elBadge3.className = 'status-pill warm-pill';
    } else if (scene === 'dispersal') {
      const evalDisp = evaluateSeedDispersal(this.lab.dispersalMatches);
      const activeSeed = SEED_DISPERSAL[this.lab.activeSeed] || SEED_DISPERSAL.dandelion;
      this.elBadge1.textContent = `${activeSeed.emoji} 当前：${activeSeed.name.split('（')[0]}`;
      this.elBadge1.className = 'status-pill warm-pill';
      this.elBadge2.textContent = `✅ 正确启程 ${evalDisp.correctCount} / ${evalDisp.total}`;
      this.elBadge2.className = `status-pill ${evalDisp.allCorrect ? 'state-good' : 'teal-pill'}`;
      this.elBadge3.textContent = '🌬️ 🌊 🐾 💥 四大传播';
      this.elBadge3.className = 'status-pill state-idle';
    }
  }

  setFeedback(text, kind = 'normal') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box';
    if (kind === 'ok') this.elFeedback.classList.add('ok');
    else if (kind === 'warn') this.elFeedback.classList.add('warn');
    else if (kind === 'err') {
      void this.elFeedback.offsetWidth;
      this.elFeedback.classList.add('err');
    }
  }

  handleSubmit() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, level);

    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(level.id, stars);
      sound.playWin();
      if (level.id === 4) {
        sound.speak('sprout_dark');
      } else if (level.chapter === 2 && level.id === 8) {
        sound.speak('photo_vigorous');
      } else {
        sound.speak('win');
      }
      this.setFeedback(`🎉 ${res.feedback}（获得 ${'⭐'.repeat(stars)}）`, 'ok');

      // 揭示本关 POE 假设验证结果
      const poe = POE_PREDICTIONS[level.id];
      if (poe) {
        this.predictGate?.reveal(poe.correctId, poe.explain);
      }

      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入自由实验台 🧪';
      this.elScienceCard.hidden = false;
      this.renderNav();
      this.syncGuideTab();
    } else {
      this.wrongAttempts++;
      sound.playWrong();
      if (res.reason === 'multiple_variables') {
        sound.speak('control_error');
      }
      this.setFeedback(`❌ ${res.feedback}`, 'err');
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    this.hintsUsed++;
    const level = LEVELS[this.levelIdx];
    sound.playHint();
    sound.speak('hint');
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      const prevBench = this.lab.sandboxBench;
      if (prevBench === 'diurnal' || prevBench === 'stomata') {
        this.enterProBench(prevBench);
      } else {
        this.lab = this.cloneState(SANDBOX_MODE.initialState);
        this.anim.dispersal = null;
        this.setFeedback('↺ 自由实验台已恢复初始状态！', 'normal');
        this.syncUI();
      }
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  // ==================== 60fps 仿真时间与动画循环 ====================

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const rawDt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (effDt > 0) {
        this.stepSimulation(effDt, false);
      }
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stepSimulation(dt, isSingleStep = false) {
    this.time += this.reducedMotion ? dt * 0.25 : dt;
    const scene = this.activeScene();
    const k = this.reducedMotion ? 1 : Math.min(1, dt * 6.5);

    if (this.anim.leafFlashTimer > 0) {
      this.anim.leafFlashTimer = Math.max(0, this.anim.leafFlashTimer - dt);
    }

    if (scene === 'germination') {
      const targetA = evaluateGerminationCup(this.lab.cupA).sproutHeightMm;
      const targetB = evaluateGerminationCup(this.lab.cupB).sproutHeightMm;
      this.anim.sproutA = lerp(this.anim.sproutA, targetA, k);
      this.anim.sproutB = lerp(this.anim.sproutB, targetB, k);
    }

    // 24h 昼夜时钟自动推进（受 TimeController 倍速与暂停控制！）
    if (scene === 'diurnal' && this.lab.diurnalAuto) {
      const hoursPerSec = isSingleStep ? 6 : 1.15;
      this.lab.hourOfDay = (this.lab.hourOfDay + dt * hoursPerSec) % 24;
      this.chartSyncAccum += dt;
      if (this.chartSyncAccum >= 0.18 || isSingleStep) {
        this.chartSyncAccum = 0;
        this.syncDiurnalControls();
        this.syncOledTelemetry();
        this.syncStageBadges('diurnal');
        this.syncGuideTab();
        if (this.workbench?.getTab() === 'data') {
          this.updateLiveCharts();
        }
        if (this.probe?.isEnabled()) {
          this.probe.refresh();
        }
        if (this.lab.hourOfDay >= 21.5 || this.lab.hourOfDay <= 3.5) {
          this.maybeRevealSandboxPoe('diurnal');
        }
      }
    }

    if (scene === 'photosynthesis' || scene === 'phototropism' || scene === 'diurnal' || scene === 'stomata') {
      const snap = this.getPhysiologySnapshot();
      const photo = snap.photo;
      const transp = snap.transp;

      const targetGrowth = scene === 'phototropism'
        ? 0.85
        : clamp(0.2 + (photo.ratePct / 100) * 0.85, 0.18, 1.05);
      this.anim.plantGrowth = lerp(this.anim.plantGrowth, targetGrowth, k * 0.65);

      // 连续向光弯曲（支持直接拖拽太阳灯平滑响应！）
      const targetBend = clamp((this.lab.lampNormX - 0.5) * 2.75, -1, 1);
      this.anim.stemBend = lerp(this.anim.stemBend, targetBend, k * 0.7);

      const { plantZoneW, plantCenterX } = this.getPlantZoneMetrics();
      const targetLampX = clamp(this.lab.lampNormX * plantZoneW, 64, plantZoneW - 64);
      if (!this.drag.active) {
        this.anim.lampX = lerp(this.anim.lampX, targetLampX, k);
      }

      // 气孔开度与蒸腾计水柱推进
      this.anim.stomataAperture = lerp(this.anim.stomataAperture, transp.apertureNorm, k * 0.8);
      this.anim.potometerPhase = (this.anim.potometerPhase + dt * (transp.transpirationMlPerHr / 24)) % 1;

      if (!this.reducedMotion) {
        // 白天/有光合作用时产生 O2 气泡
        const o2SpawnRate = scene === 'diurnal'
          ? Math.max(0, snap.diurnal.netO2Release) * 0.95
          : photo.o2BubblesPerSec;
        if (o2SpawnRate > 0.2 && scene !== 'phototropism') {
          this.bubbleAccum += o2SpawnRate * dt;
          let spawned = 0;
          while (this.bubbleAccum >= 1 && spawned < 3) {
            this.bubbleAccum -= 1;
            spawned++;
            this.o2Bubbles.push({
              x: plantCenterX + (Math.random() - 0.5) * 86,
              y: 235 - this.anim.plantGrowth * 95 + (Math.random() - 0.5) * 38,
              vy: 28 + Math.random() * 24,
              r: 3 + Math.random() * 3.2,
              phase: Math.random() * Math.PI * 2,
              life: 2.2,
            });
            if (scene === 'photosynthesis' && this.lab.microscopeOpen && !this.lab.stomataOpen) {
              this.microO2.push({
                x: 495 + (Math.random() - 0.5) * 76,
                y: 168 + (Math.random() - 0.5) * 28,
                vy: 36 + Math.random() * 26,
                r: 3.5 + Math.random() * 3.5,
                phase: Math.random() * Math.PI * 2,
                life: 1.9,
              });
            }
          }
        }

        // 夜晚仅呼吸作用（或光合<呼吸）时，叶片释放 CO2 粒子
        if (scene === 'diurnal' && snap.diurnal.netO2Release < -0.3) {
          this.respAccum += Math.abs(snap.diurnal.netO2Release) * 1.4 * dt;
          while (this.respAccum >= 1) {
            this.respAccum -= 1;
            this.respParticles.push({
              x: plantCenterX + (Math.random() - 0.5) * 82,
              y: 220 - this.anim.plantGrowth * 78 + (Math.random() - 0.5) * 30,
              vy: 20 + Math.random() * 18,
              r: 3.2 + Math.random() * 2.2,
              phase: Math.random() * Math.PI * 2,
              life: 2.3,
            });
          }
        }

        // 气孔显微水蒸气蒸腾粒子 + 气体交换微粒
        const showStomataView = scene === 'stomata' || this.lab.stomataOpen;
        if (showStomataView && transp.vaporParticlesPerSec > 0.3) {
          this.vaporAccum += transp.vaporParticlesPerSec * dt;
          let spawned = 0;
          while (this.vaporAccum >= 1 && spawned < 3) {
            this.vaporAccum -= 1;
            spawned++;
            const kind = Math.random() < 0.65 ? 'h2o' : (snap.netO2 >= 0 ? 'o2' : 'co2');
            this.vaporParticles.push({
              kind,
              x: (Math.random() - 0.5) * 18,
              y: (Math.random() - 0.5) * 10,
              vx: (Math.random() - 0.5) * 26,
              vy: -(24 + Math.random() * 32),
              r: kind === 'h2o' ? 3 + Math.random() * 2.5 : 3.6,
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }

        // 叶绿体微观窗原料粒子（水 + CO2）
        if (scene === 'photosynthesis' && this.lab.microscopeOpen && !this.lab.stomataOpen && Math.random() < dt * 7) {
          if (this.lab.waterPct > 8) {
            this.microInputs.push({
              kind: 'h2o',
              t: 0,
              speed: 0.6 + (this.lab.waterPct / 100) * 0.8,
              offset: (Math.random() - 0.5) * 22,
            });
          }
          if (this.lab.co2Pct > 8) {
            this.microInputs.push({
              kind: 'co2',
              t: 0,
              speed: 0.6 + (this.lab.co2Pct / 100) * 0.8,
              offset: (Math.random() - 0.5) * 22,
            });
          }
        }
      }
    }

    // 更新气泡与粒子
    for (let i = this.o2Bubbles.length - 1; i >= 0; i--) {
      const b = this.o2Bubbles[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.time * 4 + b.phase) * 14 * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < 32) this.o2Bubbles.splice(i, 1);
    }
    for (let i = this.respParticles.length - 1; i >= 0; i--) {
      const p = this.respParticles[i];
      p.y -= p.vy * dt;
      p.x += Math.cos(this.time * 3.5 + p.phase) * 15 * dt;
      p.life -= dt;
      if (p.life <= 0 || p.y < 34) this.respParticles.splice(i, 1);
    }
    for (let i = this.vaporParticles.length - 1; i >= 0; i--) {
      const v = this.vaporParticles[i];
      v.x += v.vx * dt;
      v.y += v.vy * dt;
      v.life -= dt;
      if (v.life <= 0) this.vaporParticles.splice(i, 1);
    }
    for (let i = this.microO2.length - 1; i >= 0; i--) {
      const b = this.microO2[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.time * 5 + b.phase) * 12 * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < 64) this.microO2.splice(i, 1);
    }
    for (let i = this.microInputs.length - 1; i >= 0; i--) {
      const p = this.microInputs[i];
      p.t += p.speed * dt;
      if (p.t >= 1) this.microInputs.splice(i, 1);
    }

    // 小蜜蜂与果实动画
    if (scene === 'pollination') {
      this.anim.beeX = lerp(this.anim.beeX, this.anim.beeTargetX, k * 0.85);
      this.anim.beeY = lerp(this.anim.beeY, this.anim.beeTargetY, k * 0.85);
      for (let i = 0; i < 3; i++) {
        const target = i < this.lab.pollinatedCount ? 1 : 0;
        this.anim.fruitScales[i] = lerp(this.anim.fruitScales[i], target, k * 0.8);
      }
    }

    // 花粉粒子
    for (let i = this.pollenParticles.length - 1; i >= 0; i--) {
      const p = this.pollenParticles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 90 * dt;
      p.life -= dt;
      if (p.life <= 0) this.pollenParticles.splice(i, 1);
    }

    // 种子旅行动画推进
    if (this.anim.dispersal) {
      this.anim.dispersal.progress = Math.min(
        1,
        this.anim.dispersal.progress + dt / this.anim.dispersal.duration,
      );
    }
  }

  // ==================== Canvas 绘制总调度 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    this.canvasHotspots = [];

    const scene = this.activeScene();
    if (scene === 'germination') {
      this.drawGreenhouseBackdrop(25, 80, 'white');
      this.drawGerminationScene();
    } else if (scene === 'photosynthesis') {
      this.drawGreenhouseBackdrop(this.lab.tempC, this.lab.lightPct, this.lab.lightColor);
      this.drawPhotosynthesisScene();
    } else if (scene === 'diurnal') {
      this.drawDiurnalScene();
    } else if (scene === 'stomata') {
      this.drawGreenhouseBackdrop(this.lab.tempC, this.lab.lightPct, this.lab.lightColor);
      this.drawStomataScene();
    } else if (scene === 'phototropism') {
      this.drawGreenhouseBackdrop(25, 90, 'white');
      this.drawPhototropismScene();
    } else if (scene === 'organs') {
      this.drawGreenhouseBackdrop(25, 88, 'white');
      this.drawOrgansScene();
    } else if (scene === 'pollination') {
      this.drawGreenhouseBackdrop(26, 92, 'white');
      this.drawPollinationScene();
    } else if (scene === 'dispersal') {
      this.drawDispersalScene();
    }

    // 定格对照浮标（当点击 TimeController「📌 定格对照曲线」时展示）
    if (this.snapshot && (scene === 'photosynthesis' || scene === 'diurnal' || scene === 'stomata')) {
      this.drawSnapshotOverlay();
    }
  }

  drawSnapshotOverlay() {
    const ctx = this.ctx;
    const s = this.snapshot;
    ctx.save();
    roundRectPath(ctx, 326, 340, 304, 30, 9);
    ctx.fillStyle = 'rgba(15, 28, 46, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `📌 对照[${s.label}] 净O₂ ${formatSigned(s.netO2)} · 气孔${s.aperturePct}%`,
      335,
      359,
    );
    ctx.restore();
  }

  drawGreenhouseBackdrop(tempC, lightPct, lightColor = 'white') {
    const ctx = this.ctx;
    const brightness = clamp(lightPct / 100, 0.1, 1);

    // 玻璃房窗外天空渐变（随光照与温度变色）
    const sky = ctx.createLinearGradient(0, 0, 0, 330);
    if (lightPct < 15) {
      sky.addColorStop(0, '#0f172a');
      sky.addColorStop(1, '#1e293b');
    } else if (tempC < 10) {
      sky.addColorStop(0, '#bae6fd');
      sky.addColorStop(1, '#e0f2fe');
    } else if (tempC > 38) {
      sky.addColorStop(0, '#fed7aa');
      sky.addColorStop(1, '#fef3c7');
    } else {
      sky.addColorStop(0, `rgba(186, 230, 253, ${0.45 + brightness * 0.55})`);
      sky.addColorStop(0.6, `rgba(220, 252, 231, ${0.55 + brightness * 0.45})`);
      sky.addColorStop(1, '#f0fdf4');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // 单色光谱滤镜氛围（红/蓝/绿补光灯染色）
    if (lightColor !== 'white' && lightPct > 10) {
      const spec = computeActionSpectrumRate(lightColor);
      ctx.fillStyle = `rgba(${spec.beamRgb}, ${(lightPct / 100) * 0.16})`;
      ctx.fillRect(0, 0, W, 330);
    }

    // 玻璃温室穹顶框架肋条
    this.drawGreenhouseFrame(lightPct < 15, tempC);
  }

  drawGreenhouseFrame(isDarkSky, tempC) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = isDarkSky ? 'rgba(148, 163, 184, 0.3)' : 'rgba(21, 128, 61, 0.18)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 48);
    ctx.quadraticCurveTo(W * 0.5, -18, W, 48);
    ctx.stroke();

    for (let x = 80; x < W; x += 110) {
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x, 330);
      ctx.stroke();
    }

    // 玻璃反光斜纹
    ctx.fillStyle = isDarkSky ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.22)';
    for (let i = 0; i < 3; i++) {
      const gx = 55 + i * 210;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx + 46, 0);
      ctx.lineTo(gx - 30, 330);
      ctx.lineTo(gx - 76, 330);
      ctx.closePath();
      ctx.fill();
    }

    // 低温霜花 / 高温热浪氛围提示
    if (tempC < 10) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = 'bold 14px sans-serif';
      for (let i = 0; i < 7; i++) {
        const sx = (i * 93 + this.time * 18) % W;
        const sy = (i * 47 + this.time * 24) % 290;
        ctx.fillText('❄️', sx, sy + 20);
      }
    } else if (tempC > 38) {
      ctx.strokeStyle = 'rgba(234, 88, 12, 0.26)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const hx = 70 + i * 125;
        ctx.beginPath();
        for (let y = 70; y < 270; y += 14) {
          const ox = Math.sin(y * 0.08 - this.time * 4 + i) * 6;
          if (y === 70) ctx.moveTo(hx + ox, y);
          else ctx.lineTo(hx + ox, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    // 专业实验台台面
    const bench = ctx.createLinearGradient(0, 326, 0, H);
    bench.addColorStop(0, '#d6b081');
    bench.addColorStop(0.18, '#b98b55');
    bench.addColorStop(1, '#8c6234');
    ctx.fillStyle = bench;
    ctx.fillRect(0, 326, W, H - 326);
    ctx.fillStyle = '#e7cba5';
    ctx.fillRect(0, 326, W, 4);
  }

  // ==================== 场景一：双杯种子萌发对照实验室 ====================

  drawGerminationScene() {
    const ctx = this.ctx;
    const cupA = this.lab.cupA;
    const cupB = this.lab.cupB;
    const evalA = evaluateGerminationCup(cupA);
    const evalB = evaluateGerminationCup(cupB);
    const diffCheck = checkControlledExperiment(cupA, cupB, null);

    // 顶部控制变量实时对照标尺
    roundRectPath(ctx, 96, 12, 448, 34, 17);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = diffCheck.changedVariables.length === 1 ? '#16a34a' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = 'bold 13px sans-serif';
    if (diffCheck.changedVariables.length === 0) {
      ctx.fillStyle = '#92400e';
      ctx.fillText('⚖️ 控制变量监视器：A、B 两杯条件完全一致（请改变要探究的 1 个条件）', W / 2, 34);
    } else if (diffCheck.changedVariables.length === 1) {
      const varName = GERMINATION_VAR_LABELS[diffCheck.changedVariables[0]];
      ctx.fillStyle = '#15803d';
      ctx.fillText(`✅ 控制变量严谨：两杯仅【${varName}】不同，其余 3 项完全一致！`, W / 2, 34);
    } else {
      const names = diffCheck.changedVariables.map((v) => GERMINATION_VAR_LABELS[v]).join('、');
      ctx.fillStyle = '#b91c1c';
      ctx.fillText(`⚠️ 同时改变了 ${diffCheck.changedVariables.length} 项（${names}），违背单一变量原则！`, W / 2, 34);
    }

    this.drawSingleGerminationCup(170, 145, 'A 号杯', cupA, evalA, this.anim.sproutA, '#16a34a');
    this.drawSingleGerminationCup(470, 145, 'B 号杯', cupB, evalB, this.anim.sproutB, '#2563eb');

    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, 226, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.font = '900 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VS', W / 2, 231);
    ctx.restore();
  }

  drawSingleGerminationCup(cx, topY, label, cup, evalRes, animHeightMm, accentColor) {
    const ctx = this.ctx;
    const cupW = 148;
    const cupH = 168;
    const leftX = cx - cupW / 2;
    const bottomY = topY + cupH;

    if (cup.light) {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, topY - 46, 6, cx, topY - 46, 75);
      grad.addColorStop(0, 'rgba(250, 204, 21, 0.92)');
      grad.addColorStop(0.5, 'rgba(253, 224, 71, 0.35)');
      grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, topY - 46, 75, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, topY - 46, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(254, 240, 138, 0.24)';
      ctx.beginPath();
      ctx.moveTo(cx - 16, topY - 32);
      ctx.lineTo(cx + 16, topY - 32);
      ctx.lineTo(cx + 68, topY + 28);
      ctx.lineTo(cx - 68, topY + 28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      roundRectPath(ctx, cx - 54, topY - 62, 108, 24, 12);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌑 黑布遮光罩', cx, topY - 46);
      ctx.restore();
    }

    ctx.save();
    roundRectPath(ctx, leftX, topY, cupW, cupH, 16);
    ctx.fillStyle = cup.light ? 'rgba(255, 255, 255, 0.72)' : 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.clip();

    if (cup.water === 'dry') {
      ctx.fillStyle = '#e7e5e4';
      ctx.fillRect(leftX, bottomY - 26, cupW, 26);
      ctx.fillStyle = '#a8a29e';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('干燥纸巾', cx, bottomY - 8);
    } else if (cup.water === 'moist') {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(leftX, bottomY - 28, cupW, 28);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(leftX, bottomY - 28, cupW, 4);
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('湿润棉纸', cx, bottomY - 8);
    } else if (cup.water === 'flooded') {
      const waterTop = topY + 52;
      const wg = ctx.createLinearGradient(0, waterTop, 0, bottomY);
      wg.addColorStop(0, 'rgba(56, 189, 248, 0.62)');
      wg.addColorStop(1, 'rgba(2, 132, 199, 0.85)');
      ctx.fillStyle = wg;
      ctx.fillRect(leftX, waterTop, cupW, bottomY - waterTop);

      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = leftX; x <= leftX + cupW; x += 6) {
        const wy = waterTop + Math.sin(x * 0.08 + this.time * 3) * 2.5;
        if (x === leftX) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌊 水淹没顶 · 隔绝空气', cx, waterTop + 22);
    }

    const beanPositions = [cx - 42, cx - 14, cx + 14, cx + 42];
    const beanBaseY = bottomY - 31;
    const growthRatio = clamp(animHeightMm / 42, 0, 1);

    for (let i = 0; i < beanPositions.length; i++) {
      const bx = beanPositions[i];
      const by = beanBaseY + (i % 2 === 0 ? 1 : -1);

      if (growthRatio > 0.03) {
        const stemH = growthRatio * (cup.light ? 78 : 94) + (i % 2) * 7;
        const sway = Math.sin(this.time * 2 + i * 1.4) * 3;
        const tipX = bx + (i - 1.5) * 3 + sway;
        const tipY = by - stemH;

        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx, by + 4);
        ctx.quadraticCurveTo(bx - 4, by + 13, bx + 2, by + 20);
        ctx.stroke();

        ctx.strokeStyle = cup.light ? '#4ade80' : '#fef08a';
        ctx.lineWidth = cup.light ? 3.4 : 2.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by - 4);
        ctx.quadraticCurveTo(bx + sway * 0.5, by - stemH * 0.5, tipX, tipY);
        ctx.stroke();

        if (growthRatio > 0.3) {
          const leafScale = clamp((growthRatio - 0.3) / 0.7, 0.2, 1);
          ctx.fillStyle = cup.light ? '#22c55e' : '#fde047';
          ctx.beginPath();
          ctx.ellipse(tipX - 6 * leafScale, tipY - 2, 7 * leafScale, 3.8 * leafScale, -0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(tipX + 6 * leafScale, tipY - 2, 7 * leafScale, 3.8 * leafScale, 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = cup.water === 'dry' ? '#4d7c0f' : '#16a34a';
      ctx.beginPath();
      ctx.ellipse(bx, by, 7.5, 5.5, 0.15 * (i - 1.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#fefce8';
      ctx.fillRect(bx - 2, by - 1, 3.5, 1.5);
    }

    if (cup.air && cup.water !== 'flooded') {
      ctx.fillStyle = cup.light ? 'rgba(13, 148, 136, 0.75)' : 'rgba(153, 246, 228, 0.85)';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💨 空气自由进入', cx, topY + 20);
    } else if (!cup.air) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🚫 密封无空气', cx, topY + 34);
    }

    if (evalRes.sprouted) {
      ctx.fillStyle = cup.light ? '#15803d' : '#fef08a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`↑ ${Math.round(animHeightMm)} mm`, leftX + cupW - 8, topY + 40);
    }
    ctx.restore();

    roundRectPath(ctx, leftX, topY, cupW, cupH, 16);
    ctx.strokeStyle = cup.light ? '#64748b' : '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(leftX + 8, topY + 12, 7, cupH - 28);

    if (!cup.air) {
      roundRectPath(ctx, leftX + 8, topY - 12, cupW - 16, 20, 6);
      ctx.fillStyle = '#78716c';
      ctx.fill();
      ctx.strokeStyle = '#44403c';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('密封塞（隔绝空气）', cx, topY + 2);
    }

    const thX = leftX + cupW + 14;
    const thY = topY + 18;
    const thH = 122;
    roundRectPath(ctx, thX, thY, 12, thH, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const tNorm = clamp(cup.tempC / 50, 0.05, 1);
    const fillH = tNorm * (thH - 12);
    const tColor = cup.tempC < 18 ? '#38bdf8' : (cup.tempC > 32 ? '#ef4444' : '#22c55e');
    ctx.fillStyle = tColor;
    ctx.fillRect(thX + 3, thY + thH - 6 - fillH, 6, fillH);
    ctx.beginPath();
    ctx.arc(thX + 6, thY + thH + 4, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${cup.tempC}℃`, thX + 6, thY - 6);

    roundRectPath(ctx, leftX - 4, bottomY + 14, cupW + 8, 42, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, bottomY + 31);

    ctx.fillStyle = evalRes.sprouted ? '#15803d' : '#b91c1c';
    ctx.font = 'bold 11.5px sans-serif';
    const shortStatus = evalRes.sprouted
      ? (evalRes.isDarkSprout ? '🌑 黑暗成功发芽！' : '🌱 健康萌发成功！')
      : ({
        dormant_dry: '🏜️ 缺水休眠未发芽',
        suffocated: '🌊 淹没缺氧未发芽',
        no_air: '🚫 密封缺氧未发芽',
        too_cold: '❄️ 温度过低未发芽',
        too_hot: '🔥 温度过高未发芽',
      }[evalRes.status] || '未发芽');
    ctx.fillText(shortStatus, cx, bottomY + 49);
  }

  // ==================== 场景二：光合作用与叶绿体微观工厂 ====================

  drawPhotosynthesisScene() {
    const snap = this.getPhysiologySnapshot();
    const { plantZoneW, plantCenterX } = this.getPlantZoneMetrics();

    // 1. 顶部可拖动太阳补光灯与光谱光束
    const lampX = clamp(this.anim.lampX, 64, plantZoneW - 64);
    this.drawSunLamp(lampX, 26, this.lab.lightPct, plantCenterX, 210, this.lab.lightColor, true);

    // 2. CO2 气阀管路与进入气雾
    this.drawCo2Nozzle(26, 118, this.lab.co2Pct, plantCenterX);

    // 3. 温室墙面温度表
    this.drawWallThermometer(plantZoneW - 34, 66, this.lab.tempC);

    // 4. 透明玻璃花盆 + 土壤湿度 + 根系吸水 + 可点击叶片聚焦气孔显微
    this.drawPlantAndRoots(plantCenterX, 326, this.anim.plantGrowth, this.anim.stemBend, snap.photo, this.lab.waterPct, this.lab.lightColor);
    this.registerLeafTapHotspot(plantCenterX);

    // 5. 叶片飘出的 O2 气泡
    this.drawO2Bubbles();

    // 6. 右侧：叶绿体微观窗 或 圆形气孔显微放大镜
    if (this.lab.stomataOpen) {
      this.drawStomataMicroscopeInset(374, 16, 254, 306, snap, plantCenterX + 34, 188);
    } else if (this.lab.microscopeOpen) {
      this.drawChloroplastMicroscope(374, 18, 252, 302, snap.photo, plantCenterX + 34, 188);
    }
  }

  // ==================== 新增实验①：24小时昼夜循环与光谱温室 ====================

  drawDiurnalScene() {
    const ctx = this.ctx;
    const snap = this.getPhysiologySnapshot();
    const d = snap.diurnal;
    const h = d.hourOfDay;
    const { plantZoneW, plantCenterX } = this.getPlantZoneMetrics();

    // 1. 24 小时连续天空渐变（午夜深蓝 -> 黎明绯红 -> 正午晴空 -> 黄昏橙紫 -> 夜晚）
    const nightTop = [11, 19, 43];
    const nightBot = [24, 38, 72];
    const dawnTop = [249, 115, 22];
    const dawnBot = [254, 240, 138];
    const dayTop = [125, 211, 252];
    const dayBot = [220, 252, 231];
    const duskTop = [99, 102, 241];
    const duskBot = [251, 146, 60];

    let topC;
    let botC;
    if (h < 5) {
      topC = lerpRgb(nightTop, nightTop, 0);
      botC = lerpRgb(nightBot, nightBot, 0);
    } else if (h < 7) {
      const t = (h - 5) / 2;
      topC = lerpRgb(nightTop, dawnTop, t);
      botC = lerpRgb(nightBot, dawnBot, t);
    } else if (h < 9.5) {
      const t = (h - 7) / 2.5;
      topC = lerpRgb(dawnTop, dayTop, t);
      botC = lerpRgb(dawnBot, dayBot, t);
    } else if (h < 16.5) {
      topC = lerpRgb(dayTop, dayTop, 0);
      botC = lerpRgb(dayBot, dayBot, 0);
    } else if (h < 19) {
      const t = (h - 16.5) / 2.5;
      topC = lerpRgb(dayTop, duskTop, t);
      botC = lerpRgb(dayBot, duskBot, t);
    } else if (h < 21) {
      const t = (h - 19) / 2;
      topC = lerpRgb(duskTop, nightTop, t);
      botC = lerpRgb(duskBot, nightBot, t);
    } else {
      topC = lerpRgb(nightTop, nightTop, 0);
      botC = lerpRgb(nightBot, nightBot, 0);
    }

    const sky = ctx.createLinearGradient(0, 0, 0, 330);
    sky.addColorStop(0, topC);
    sky.addColorStop(1, botC);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // 2. 夜晚繁星与月亮 / 白天穹顶太阳轨迹弧
    const isNight = !d.isDaytime;
    if (h < 6.4 || h > 18.6) {
      const starAlpha = h < 5.5 || h > 19.5 ? 0.9 : 0.4;
      ctx.save();
      ctx.fillStyle = `rgba(248, 250, 252, ${starAlpha})`;
      const stars = [[42, 42], [95, 28], [156, 54], [220, 30], [285, 48], [335, 26], [68, 86], [312, 78]];
      for (let i = 0; i < stars.length; i++) {
        const [sx, sy] = stars[i];
        const tw = 1.4 + Math.sin(this.time * 3 + i * 1.9) * 0.8;
        ctx.beginPath();
        ctx.arc(sx, sy, tw, 0, Math.PI * 2);
        ctx.fill();
      }
      // 月亮沿夜间弧线移动
      const nightPhase = h >= 19 ? (h - 19) / 11 : (h + 5) / 11;
      const moonX = lerp(42, plantZoneW - 42, clamp(nightPhase, 0, 1));
      const moonY = 92 - Math.sin(clamp(nightPhase, 0, 1) * Math.PI) * 58;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(moonX + 5, moonY - 3, 11, 0, Math.PI * 2);
      ctx.fillStyle = topC;
      ctx.fill();
      ctx.restore();
    } else {
      // 白天太阳沿穹顶弧线滑行
      const dayPhase = clamp((h - 5.5) / 14, 0, 1);
      const sunX = lerp(38, plantZoneW - 38, dayPhase);
      const sunY = 96 - Math.sin(dayPhase * Math.PI) * 62;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(plantZoneW / 2, 165, 136, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.setLineDash([]);

      const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 34);
      glow.addColorStop(0, `rgba(${snap.spectrum.beamRgb}, 0.95)`);
      glow.addColorStop(1, `rgba(${snap.spectrum.beamRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sunX, sunY, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
      ctx.restore();
    }

    // 光谱染色滤镜（白天显示补光波长色）
    if (this.lab.lightColor !== 'white' && d.solarPct > 5) {
      ctx.fillStyle = `rgba(${snap.spectrum.beamRgb}, ${(d.solarPct / 100) * 0.2})`;
      ctx.fillRect(0, 0, plantZoneW, 330);
    }

    this.drawGreenhouseFrame(isNight, this.lab.tempC);

    // 3. 顶部可拖动光谱补光灯
    const lampX = clamp(this.anim.lampX, 64, plantZoneW - 64);
    this.drawSunLamp(lampX, 26, d.solarPct, plantCenterX, 210, this.lab.lightColor, true);

    // 4. 温室植物 + 可点击叶片
    this.drawPlantAndRoots(plantCenterX, 326, this.anim.plantGrowth, this.anim.stemBend, snap.photo, this.lab.waterPct, this.lab.lightColor);
    this.registerLeafTapHotspot(plantCenterX);

    // 5. 白天 O2 气泡流 vs 夜晚 CO2 呼吸粒子流
    this.drawO2Bubbles();
    this.drawRespirationParticles();

    // 6. 顶部时钟与净气体方向 HUD 徽章
    ctx.save();
    roundRectPath(ctx, 10, 52, 174, 42, 10);
    ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
    ctx.fill();
    ctx.strokeStyle = d.isCompensationPoint ? '#fbbf24' : (d.netO2Release > 0 ? '#38bdf8' : '#fb923c');
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 12px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${d.isDaytime ? '☀️' : '🌙'} ${d.timeLabel} · ${snap.spectrum.shortLabel}`, 19, 70);

    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillStyle = d.isCompensationPoint ? '#fde047' : (d.netO2Release > 0 ? '#4ade80' : '#fca5a5');
    const netText = d.isCompensationPoint
      ? '🌅 光补偿点：收支平衡'
      : (d.netO2Release > 0
        ? `O₂↑ 净释放 +${d.netO2Release.toFixed(1)} · CO₂↓`
        : `🌙 仅呼吸：O₂↓ · CO₂↑ +${d.netCO2Release.toFixed(1)}`);
    ctx.fillText(netText, 19, 87);
    ctx.restore();

    // 7. 右侧面板：若打开了气孔显微视角则显示气孔放大镜，否则显示 24h 实时昼夜气体仪表窗
    if (this.lab.stomataOpen) {
      this.drawStomataMicroscopeInset(374, 16, 254, 306, snap, plantCenterX + 34, 188);
    } else {
      this.drawDiurnalMonitorPanel(374, 18, 252, 302, snap);
    }
  }

  drawDiurnalMonitorPanel(x, y, w, h, snap) {
    const ctx = this.ctx;
    const d = snap.diurnal;
    ctx.save();

    roundRectPath(ctx, x, y, w, h, 18);
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#0b1628');
    bg.addColorStop(1, '#132742');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 标题
    ctx.fillStyle = '#bae6fd';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🌗 24h 气体收支监视仪', x + 12, y + 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde047';
    ctx.font = '900 12px ui-monospace, Menlo, sans-serif';
    ctx.fillText(d.timeLabel, x + w - 12, y + 22);

    // 迷你 24h 曲线框
    const px = x + 14;
    const py = y + 36;
    const pw = w - 28;
    const ph = 114;
    roundRectPath(ctx, px, py, pw, ph, 10);
    ctx.fillStyle = '#070d18';
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const toX = (hr) => px + 8 + (hr / 24) * (pw - 16);
    const toY = (val) => py + ph - 14 - ((clamp(val, -4.5, 11) + 4.5) / 15.5) * (ph - 24);
    const zeroY = toY(0);

    // 昼夜底色带（夜间微暗蓝，白天微暖）
    ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
    ctx.fillRect(toX(5.5), py + 2, toX(19.5) - toX(5.5), ph - 4);

    // 零平衡线（光补偿点）
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(px + 6, zeroY);
    ctx.lineTo(px + pw - 6, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);

    const curve = computeDiurnalCurveSeries(this.lab.tempC, this.lab.waterPct, this.lab.lightColor, this.lab.co2Pct);
    // O2 净释放曲线（亮天蓝）
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    curve.o2Points.forEach((pt, i) => {
      const cxp = toX(pt.x);
      const cyp = toY(pt.y);
      if (i === 0) ctx.moveTo(cxp, cyp);
      else ctx.lineTo(cxp, cyp);
    });
    ctx.stroke();

    // CO2 净释放曲线（暖橙色）
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    curve.co2Points.forEach((pt, i) => {
      const cxp = toX(pt.x);
      const cyp = toY(pt.y);
      if (i === 0) ctx.moveTo(cxp, cyp);
      else ctx.lineTo(cxp, cyp);
    });
    ctx.stroke();

    // 当前时刻垂直扫描游标 + 双光点
    const curX = toX(d.hourOfDay);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(curX, py + 6);
    ctx.lineTo(curX, py + ph - 6);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(curX, toY(d.netO2Release), 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(curX, toY(d.netCO2Release), 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 9.5px ui-monospace, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('0h', px + 6, py + ph - 3);
    ctx.textAlign = 'center';
    ctx.fillText('12h 正午', px + pw / 2, py + ph - 3);
    ctx.textAlign = 'right';
    ctx.fillText('24h', px + pw - 6, py + ph - 3);
    ctx.fillStyle = '#fde68a';
    ctx.fillText('补偿点=0', px + pw - 6, zeroY - 4);

    // 光合产氧 vs 呼吸耗氧实时双进度条
    const barX = x + 14;
    const barW = w - 28;
    const drawMiniBar = (by, label, val, maxVal, color) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillText(label, barX, by);
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.font = 'bold 10.5px ui-monospace, monospace';
      ctx.fillText(`${val.toFixed(1)} μmol`, barX + barW, by);

      roundRectPath(ctx, barX, by + 5, barW, 8, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      const fw = clamp(val / maxVal, 0, 1) * barW;
      if (fw > 1) {
        roundRectPath(ctx, barX, by + 5, Math.max(6, fw), 8, 4);
        ctx.fillStyle = color;
        ctx.fill();
      }
    };

    drawMiniBar(y + 166, '☀️ 总光合产氧', d.grossO2Produced, 12, '#4ade80');
    drawMiniBar(y + 190, '🌙 细胞呼吸耗氧 (24h)', d.respirationO2Consumed, 12, '#fb923c');

    // 叶绿素光谱 4 柱对比小图
    const spY = y + 216;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillText('🌈 四色光谱作用效率（点击右侧切换）', barX, spY);

    const specKeys = ['blue', 'green', 'red', 'white'];
    const colW = (barW - 18) / 4;
    specKeys.forEach((sk, idx) => {
      const sp = LIGHT_SPECTRUMS[sk];
      const bx = barX + idx * (colW + 6);
      const isAct = sk === this.lab.lightColor;
      const maxH = 34;
      const bh = Math.max(5, (sp.ratePct / 100) * maxH);
      const baseLine = spY + 62;

      ctx.fillStyle = isAct ? sp.barColor : 'rgba(148, 163, 184, 0.32)';
      roundRectPath(ctx, bx, baseLine - bh, colW, bh, 4);
      ctx.fill();
      if (isAct) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.fillStyle = isAct ? '#ffffff' : '#94a3b8';
      ctx.font = 'bold 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${sp.ratePct}%`, bx + colW / 2, baseLine - bh - 4);
      ctx.fillText(sp.id === 'white' ? '白光' : `${sp.wavelengthNm}`, bx + colW / 2, baseLine + 12);
    });

    ctx.restore();
  }

  // ==================== 新增实验②：叶片气孔显微放大镜 & 蒸腾速率计 ====================

  drawStomataScene() {
    const snap = this.getPhysiologySnapshot();
    const { plantZoneW, plantCenterX } = this.getPlantZoneMetrics();

    const lampX = clamp(this.anim.lampX, 64, plantZoneW - 64);
    this.drawSunLamp(lampX, 26, this.lab.lightPct, plantCenterX, 210, this.lab.lightColor, true);
    this.drawWallThermometer(plantZoneW - 34, 66, this.lab.tempC);
    this.drawPlantAndRoots(plantCenterX, 326, this.anim.plantGrowth, this.anim.stemBend, snap.photo, this.lab.waterPct, this.lab.lightColor);
    this.registerLeafTapHotspot(plantCenterX);
    this.drawO2Bubbles();

    // 大尺寸高精度圆形气孔与保卫细胞显微镜 + 蒸腾速率计
    this.drawStomataMicroscopeInset(370, 14, 258, 310, snap, plantCenterX + 34, 186);
  }

  drawStomataMicroscopeInset(x, y, w, h, snap, leafX, leafY) {
    const ctx = this.ctx;
    const tr = snap.transp;
    const ap = clamp(this.anim.stomataAperture, 0, 1);

    ctx.save();

    // 叶片到气孔显微镜的放大射线
    ctx.strokeStyle = 'rgba(13, 148, 136, 0.58)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x + 28, y + 66);
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x + 28, y + 204);
    ctx.stroke();
    ctx.setLineDash([]);

    // 叶片采样框圈
    ctx.beginPath();
    ctx.arc(leafX, leafY, 10, 0, Math.PI * 2);
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 显微镜仪器深色外壳
    roundRectPath(ctx, x, y, w, h, 18);
    const panelBg = ctx.createLinearGradient(x, y, x, y + h);
    panelBg.addColorStop(0, '#072227');
    panelBg.addColorStop(1, '#0b3438');
    ctx.fillStyle = panelBg;
    ctx.fill();
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 顶部标题与开合度读数
    ctx.fillStyle = '#99f6e4';
    ctx.font = '900 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🔬 气孔与保卫细胞显微 (400×)', x + 12, y + 21);

    // 圆形显微镜光学视野
    const cx = x + w / 2;
    const cy = y + 122;
    const radius = 86;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    const lensBg = ctx.createRadialGradient(cx, cy, 10, cx, cy, radius);
    lensBg.addColorStop(0, '#dcfce7');
    lensBg.addColorStop(0.75, '#bbf7d0');
    lensBg.addColorStop(1, '#86efac');
    ctx.fillStyle = lensBg;
    ctx.fill();
    ctx.clip();

    // 表皮细胞铺路石纹理背景
    ctx.strokeStyle = 'rgba(21, 128, 61, 0.25)';
    ctx.lineWidth = 1.6;
    const cellCoords = [
      [-68, -48], [0, -68], [68, -48],
      [-74, 10], [74, 10],
      [-58, 64], [0, 74], [58, 64],
    ];
    for (const [ox, oy] of cellCoords) {
      ctx.beginPath();
      ctx.ellipse(cx + ox, cy + oy, 34, 24, (ox * 0.01), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 气孔中央孔隙（随保卫细胞开合动画平滑张开/闭合！）
    const poreHalfW = lerp(1.5, 22, ap);
    const poreHalfH = lerp(26, 36, ap);
    ctx.beginPath();
    ctx.ellipse(cx, cy, poreHalfW, poreHalfH, 0, 0, Math.PI * 2);
    ctx.fillStyle = ap > 0.2 ? '#0f172a' : '#14532d';
    ctx.fill();

    // 绘制左右一对肾形【保卫细胞 (Guard Cells)】
    const drawGuardCell = (side) => {
      // side = -1 (左) 或 +1 (右)
      const bow = lerp(5, 24, ap);
      const cellThick = lerp(18, 26, tr.turgorPct / 100);
      const innerEdgeX = cx + side * (poreHalfW - 1);
      const outerCtrlX = cx + side * (poreHalfW + cellThick + bow * 0.72);
      const topY = cy - 42;
      const botY = cy + 42;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx + side * 2, topY);
      ctx.bezierCurveTo(
        outerCtrlX,
        topY - 6,
        outerCtrlX,
        botY + 6,
        cx + side * 2,
        botY,
      );
      ctx.quadraticCurveTo(
        innerEdgeX + side * (ap > 0.15 ? 4 : -1),
        cy,
        cx + side * 2,
        topY,
      );
      ctx.closePath();

      // 细胞质绿色渐变（缺水萎蔫时略发黄暗）
      const cellGrad = ctx.createLinearGradient(cx, topY, outerCtrlX, botY);
      if (tr.turgorPct < 30) {
        cellGrad.addColorStop(0, '#bef264');
        cellGrad.addColorStop(1, '#65a30d');
      } else {
        cellGrad.addColorStop(0, '#4ade80');
        cellGrad.addColorStop(1, '#16a34a');
      }
      ctx.fillStyle = cellGrad;
      ctx.fill();

      // 细胞壁外轮廓 & 内壁加厚（真实植物解剖特征！）
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // 内壁加厚弧线
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(cx + side * 3, topY + 6);
      ctx.quadraticCurveTo(innerEdgeX + side * 3, cy, cx + side * 3, botY - 6);
      ctx.stroke();

      // 内部蓝色液泡（水分充沛时饱满膨胀！）
      const vacScale = clamp(tr.turgorPct / 100, 0.22, 1);
      const vacX = cx + side * (poreHalfW + cellThick * 0.48);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.52)';
      ctx.beginPath();
      ctx.ellipse(vacX, cy, 7 * vacScale, 20 * vacScale, side * -0.1, 0, Math.PI * 2);
      ctx.fill();

      // 保卫细胞内的迷你叶绿体小豆（5 颗）
      ctx.fillStyle = '#15803d';
      const chlAngles = [-0.85, -0.42, 0, 0.42, 0.85];
      for (const a of chlAngles) {
        const chx = cx + side * (poreHalfW + cellThick * 0.65 - Math.abs(a) * 6);
        const chy = cy + a * 30;
        ctx.beginPath();
        ctx.ellipse(chx, chy, 4.2, 2.5, a * side, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    drawGuardCell(-1);
    drawGuardCell(1);

    // 气孔张开时的气体与水蒸气交换微粒（H2O 水蒸气微滴 + O2 呼出 + CO2 吸入）
    if (ap > 0.16) {
      // CO2 箭头进入气孔
      if (snap.effectiveLightPct > 10) {
        ctx.fillStyle = '#0f766e';
        ctx.font = 'bold 9.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('↓ CO₂进', cx, cy + 54);
      }

      // 蒸腾水蒸气与氧气微粒
      const liveVapor = this.vaporParticles.length > 0
        ? this.vaporParticles
        : [
          { kind: 'h2o', x: -5, y: -22, r: 4, life: 1, maxLife: 1 },
          { kind: 'o2', x: 8, y: -36, r: 4.5, life: 1, maxLife: 1 },
          { kind: 'h2o', x: 0, y: -48, r: 3.5, life: 1, maxLife: 1 },
        ];
      for (const v of liveVapor) {
        const vx = cx + v.x;
        const vy = cy + v.y;
        ctx.save();
        ctx.globalAlpha = clamp(v.life / v.maxLife, 0.15, 0.92);
        ctx.beginPath();
        ctx.arc(vx, vy, v.r, 0, Math.PI * 2);
        if (v.kind === 'h2o') {
          ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
          ctx.strokeStyle = '#0284c7';
        } else if (v.kind === 'o2') {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.strokeStyle = '#0369a1';
        } else {
          ctx.fillStyle = 'rgba(251, 146, 60, 0.78)';
          ctx.strokeStyle = '#c2410c';
        }
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💧H₂O蒸腾 ↑ O₂出', cx, cy - 58);
    } else {
      // 闭孔保水醒目标签
      roundRectPath(ctx, cx - 54, cy - 66, 108, 20, 10);
      ctx.fillStyle = 'rgba(185, 28, 28, 0.9)';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tr.status === 'closed_drought' ? '🔒 干旱闭孔保水' : '🌙 夜间闭合保水', cx, cy - 52);
    }

    ctx.restore(); // 结束圆形光学视野裁剪

    // 显微镜目镜金属高光边框
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 显微镜底部标注（保卫细胞）
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`保卫细胞膨压 ${tr.turgorPct}% ｜ 气孔开度 ${tr.aperturePct}%`, cx, y + 224);

    // 底部：实时【💧 蒸腾速率计 (Potometer mL/h)】玻璃毛细管与移动气泡
    const pmX = x + 14;
    const pmY = y + 236;
    const pmW = w - 28;
    roundRectPath(ctx, pmX, pmY, pmW, 62, 10);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('💧 蒸腾速率计', pmX + 10, pmY + 18);

    ctx.textAlign = 'right';
    ctx.fillStyle = tr.transpirationMlPerHr >= 10 ? '#22d3ee' : '#fbbf24';
    ctx.font = '900 13px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${tr.transpirationMlPerHr.toFixed(1)} mL/h`, pmX + pmW - 10, pmY + 18);

    // 毛细管刻度与流动示踪气泡
    const tubeX = pmX + 10;
    const tubeY = pmY + 28;
    const tubeW = pmW - 20;
    roundRectPath(ctx, tubeX, tubeY, tubeW, 14, 7);
    ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 速率进度填充
    const rateFill = clamp(tr.transpirationMlPerHr / 28, 0, 1) * tubeW;
    if (rateFill > 2) {
      roundRectPath(ctx, tubeX, tubeY, Math.max(8, rateFill), 14, 7);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.fill();
    }

    // 移动示踪气泡（速度与蒸腾速率成正比！）
    if (tr.transpirationMlPerHr > 0.4) {
      const bx = tubeX + 8 + this.anim.potometerPhase * (tubeW - 16);
      ctx.beginPath();
      ctx.arc(bx, tubeY + 7, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // 毛细管刻度文字
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 9.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('0', tubeX, pmY + 55);
    ctx.textAlign = 'center';
    ctx.fillText('15 mL/h', tubeX + tubeW / 2, pmY + 55);
    ctx.textAlign = 'right';
    ctx.fillText('30', tubeX + tubeW, pmY + 55);

    ctx.restore();
  }

  registerLeafTapHotspot(plantCenterX) {
    const scene = this.activeScene();
    this.canvasHotspots.push({
      x: plantCenterX - 66,
      y: 120,
      w: 132,
      h: 130,
      onClick: () => {
        sound.playClick();
        this.anim.leafFlashTimer = 0.65;
        if (scene === 'photosynthesis' || scene === 'diurnal') {
          this.lab.stomataOpen = !this.lab.stomataOpen;
          if (this.lab.stomataOpen) this.lab.microscopeOpen = false;
          this.setFeedback(
            this.lab.stomataOpen
              ? '🔬 已聚焦叶片下表皮！在右侧圆形气孔显微镜中观察一对保卫细胞与蒸腾速率计吧！'
              : '🔬 已切回温室/叶绿体标准视角（再点叶片可随时打开气孔显微放大镜）！',
            'ok',
          );
          this.syncUI();
        } else if (scene === 'stomata') {
          const tr = this.getPhysiologySnapshot().transp;
          this.setFeedback(`🍃 叶片当前气孔开合度 ${tr.aperturePct}%，蒸腾速率 ${tr.transpirationMlPerHr.toFixed(1)} mL/h！`, 'normal');
        }
      },
    });
  }

  drawO2Bubbles() {
    const ctx = this.ctx;
    for (const b of this.o2Bubbles) {
      ctx.save();
      ctx.globalAlpha = clamp(b.life / 1.5, 0, 0.92);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      if (b.r > 4.6) {
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('O₂', b.x, b.y + 3);
      }
      ctx.restore();
    }
  }

  drawRespirationParticles() {
    const ctx = this.ctx;
    for (const p of this.respParticles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / 1.8, 0, 0.88);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 146, 60, 0.42)';
      ctx.fill();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (p.r > 4.0) {
        ctx.fillStyle = '#ffedd5';
        ctx.font = 'bold 7.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('CO₂', p.x, p.y + 2.5);
      }
      ctx.restore();
    }
  }

  drawSunLamp(lx, ly, lightPct, targetX, targetY, lightColor = 'white', showDragHandle = false) {
    const ctx = this.ctx;
    const alpha = clamp(lightPct / 100, 0, 1);
    const spec = computeActionSpectrumRate(lightColor);

    // 彩色光谱光束锥
    if (alpha > 0.03) {
      ctx.save();
      const beamGrad = ctx.createLinearGradient(lx, ly + 12, targetX, targetY + 60);
      beamGrad.addColorStop(0, `rgba(${spec.beamRgb}, ${0.48 * alpha})`);
      beamGrad.addColorStop(0.7, `rgba(${spec.beamRgb}, ${0.2 * alpha})`);
      beamGrad.addColorStop(1, `rgba(${spec.beamRgb}, 0)`);
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(lx - 20, ly + 14);
      ctx.lineTo(lx + 20, ly + 14);
      ctx.lineTo(targetX + 105, targetY + 75);
      ctx.lineTo(targetX - 105, targetY + 75);
      ctx.closePath();
      ctx.fill();

      // 绿光特有科学动画：叶片反射绿光波束！
      if (lightColor === 'green' && alpha > 0.2) {
        ctx.strokeStyle = `rgba(74, 222, 128, ${0.72 * alpha})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        for (const dx of [-32, 0, 32]) {
          const bounce = ((this.time * 42) % 36);
          ctx.beginPath();
          ctx.moveTo(targetX + dx, 186);
          ctx.lineTo(targetX + dx * 1.6, 150 - bounce * 0.4);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        roundRectPath(ctx, targetX - 58, 108, 116, 20, 10);
        ctx.fillStyle = 'rgba(20, 83, 45, 0.9)';
        ctx.fill();
        ctx.fillStyle = '#86efac';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🟢 绿光被叶片反射!', targetX, 122);
      }
      ctx.restore();
    }

    // 顶部滑轨与灯罩
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(lx - 26, ly + 14);
    ctx.lineTo(lx - 14, ly);
    ctx.lineTo(lx + 14, ly);
    ctx.lineTo(lx + 26, ly + 14);
    ctx.closePath();
    ctx.fill();

    // 灯泡发光核心（按光谱色发亮）
    ctx.beginPath();
    ctx.arc(lx, ly + 15, 11, 0, Math.PI);
    ctx.fillStyle = alpha > 0.05 ? `rgba(${spec.beamRgb}, ${0.42 + alpha * 0.58})` : '#94a3b8';
    ctx.fill();

    if (showDragHandle) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('↔ 拖动', lx, ly + 10);
    }
    ctx.restore();
  }

  drawCo2Nozzle(nx, ny, co2Pct, targetX) {
    const ctx = this.ctx;
    ctx.save();
    roundRectPath(ctx, nx - 16, ny - 14, 34, 28, 7);
    ctx.fillStyle = '#0f766e';
    ctx.fill();
    ctx.fillStyle = '#ccfbf1';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CO₂', nx + 1, ny + 4);

    if (co2Pct > 5) {
      const count = Math.ceil((co2Pct / 100) * 6);
      for (let i = 0; i < count; i++) {
        const prog = ((this.time * 0.45 + i / count) % 1);
        const px = lerp(nx + 22, targetX - 30, prog);
        const py = ny + Math.sin(prog * 6 + i) * 18 + prog * 35;
        ctx.globalAlpha = (1 - prog) * 0.78;
        ctx.fillStyle = '#14b8a6';
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
        if (i % 2 === 0 && prog < 0.65) {
          ctx.fillStyle = '#0f766e';
          ctx.font = 'bold 9px sans-serif';
          ctx.fillText('CO₂', px, py - 6);
        }
      }
    }
    ctx.restore();
  }

  drawWallThermometer(x, y, tempC) {
    const ctx = this.ctx;
    ctx.save();
    roundRectPath(ctx, x - 12, y, 24, 108, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const barTop = y + 14;
    const barH = 70;
    const optTop = barTop + (1 - 32 / 50) * barH;
    const optBot = barTop + (1 - 20 / 50) * barH;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
    ctx.fillRect(x - 7, optTop, 14, optBot - optTop);

    const norm = clamp(tempC / 50, 0.04, 1);
    const fillH = norm * barH;
    const color = tempC < 12 ? '#0284c7' : (tempC > 36 ? '#ef4444' : '#16a34a');
    ctx.fillStyle = color;
    ctx.fillRect(x - 3, barTop + barH - fillH, 6, fillH);
    ctx.beginPath();
    ctx.arc(x, y + 92, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}℃`, x, y - 5);
    ctx.restore();
  }

  drawPlantAndRoots(cx, baseY, growth, bendNorm, photo, waterPct, lightColor = 'white') {
    const ctx = this.ctx;
    const potW = 136;
    const potH = 74;
    const potTopY = baseY - potH;

    // 1. 透明剖面玻璃花盆（土壤湿润度与根系吸水）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2 - 14, baseY);
    ctx.lineTo(cx - potW / 2 + 14, baseY);
    ctx.closePath();
    ctx.clip();

    const wNorm = clamp(waterPct / 100, 0, 1);
    const r = Math.round(lerp(196, 86, wNorm));
    const g = Math.round(lerp(164, 58, wNorm));
    const b = Math.round(lerp(124, 34, wNorm));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(cx - potW / 2, potTopY + 8, potW, potH);

    if (wNorm > 0.25) {
      ctx.fillStyle = `rgba(56, 189, 248, ${wNorm * 0.28})`;
      ctx.fillRect(cx - potW / 2, baseY - potH * 0.72 * wNorm, potW, potH);
    }

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    const rootBranches = [-36, -18, 0, 18, 36];
    for (let i = 0; i < rootBranches.length; i++) {
      const rx = cx + rootBranches[i];
      ctx.beginPath();
      ctx.moveTo(cx, potTopY + 8);
      ctx.quadraticCurveTo(cx + rootBranches[i] * 0.55, potTopY + 34, rx, baseY - 12 - (i % 2) * 8);
      ctx.stroke();
    }

    if (waterPct > 10) {
      const dropCount = Math.max(2, Math.round(wNorm * 6));
      for (let i = 0; i < dropCount; i++) {
        const prog = (this.time * (0.35 + wNorm * 0.65) + i / dropCount) % 1;
        const br = rootBranches[i % rootBranches.length];
        const dx = lerp(cx + br, cx, prog);
        const dy = lerp(baseY - 12, potTopY + 6, prog);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(dx, dy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2 - 14, baseY);
    ctx.lineTo(cx - potW / 2 + 14, baseY);
    ctx.closePath();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    roundRectPath(ctx, cx - potW / 2 - 6, potTopY - 8, potW + 12, 12, 5);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 2. 动态弯曲成长的主茎与枝叶花果
    const stemH = lerp(54, 160, clamp(growth, 0.15, 1.05));
    const sway = Math.sin(this.time * 1.8) * (this.reducedMotion ? 0 : 2.5);
    const tipX = cx + bendNorm * 58 + sway;
    const tipY = potTopY - stemH;
    const ctrlX = cx + bendNorm * 18;
    const ctrlY = potTopY - stemH * 0.56;

    const healthNorm = clamp((photo?.ratePct ?? 70) / 100, 0, 1);
    const leafGreen = waterPct < 18
      ? '#a3a86b'
      : (lightColor === 'green' ? '#4ade80' : (healthNorm < 0.2 ? '#86a86b' : (healthNorm < 0.5 ? '#4ade80' : '#16a34a')));

    ctx.save();
    ctx.strokeStyle = waterPct < 18 ? '#848c52' : '#15803d';
    ctx.lineWidth = lerp(5, 9, clamp(growth, 0.2, 1));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, potTopY - 2);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();

    if (waterPct > 12) {
      for (let i = 0; i < 3; i++) {
        const t = (this.time * 0.55 + i * 0.33) % 1;
        const wx = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * tipX;
        const wy = (1 - t) * (1 - t) * (potTopY - 2) + 2 * (1 - t) * t * ctrlY + t * t * tipY;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.beginPath();
        ctx.arc(wx, wy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const leafPairs = growth > 0.65 ? 3 : (growth > 0.35 ? 2 : 1);
    for (let p = 0; p < leafPairs; p++) {
      const t = 0.36 + (p / Math.max(1, leafPairs)) * 0.54;
      const lx = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * tipX;
      const ly = (1 - t) * (1 - t) * (potTopY - 2) + 2 * (1 - t) * t * ctrlY + t * t * tipY;
      const lSize = lerp(15, 29, clamp(growth, 0.2, 1)) * (1 - p * 0.12);
      const droop = waterPct < 20 ? 0.58 : (healthNorm < 0.2 ? 0.35 : -0.15);

      this.drawLeaf(lx, ly, -1, lSize, droop + bendNorm * 0.16, leafGreen);
      this.drawLeaf(lx, ly, 1, lSize, -droop + bendNorm * 0.16, leafGreen);
    }

    this.drawLeaf(tipX, tipY, -0.5, 18 * clamp(growth, 0.4, 1), -0.6 + bendNorm * 0.25, '#22c55e');
    this.drawLeaf(tipX, tipY, 0.5, 18 * clamp(growth, 0.4, 1), 0.6 + bendNorm * 0.25, '#22c55e');

    // 点击叶片聚焦脉冲反馈圈
    if (this.anim.leafFlashTimer > 0) {
      ctx.beginPath();
      ctx.arc(cx + 26, potTopY - stemH * 0.55, 22 + (0.65 - this.anim.leafFlashTimer) * 24, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(45, 212, 191, ${this.anim.leafFlashTimer * 1.3})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    const stage = photo?.growthStage ?? 2;
    if (stage >= 3) {
      this.drawSmallBlossom(tipX - 24, tipY + 18, 9);
      this.drawSmallBlossom(tipX + 26, tipY + 26, 8);
    }
    if (stage >= 4) {
      const fruitCoords = [
        [tipX - 30, tipY + 46],
        [tipX + 30, tipY + 52],
        [tipX + 4, tipY + 10],
      ];
      for (const [fx, fy] of fruitCoords) {
        this.drawRipeFruit(fx, fy, 11);
      }
    }
    ctx.restore();
  }

  drawLeaf(x, y, dir, size, angle, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + (dir < 0 ? -0.35 : 0.35));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(dir * size * 0.55, -size * 0.52, dir * size * 1.25, -size * 0.08);
    ctx.quadraticCurveTo(dir * size * 0.6, size * 0.48, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(220, 252, 231, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(dir * size * 0.95, -size * 0.06);
    ctx.stroke();
    ctx.restore();
  }

  drawSmallBlossom(x, y, r) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#fef08a';
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 + this.time * 0.3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawRipeFruit(x, y, r) {
    const ctx = this.ctx;
    ctx.save();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
    g.addColorStop(0, '#fca5a5');
    g.addColorStop(0.45, '#ef4444');
    g.addColorStop(1, '#b91c1c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.moveTo(x - 4, y - r + 1);
    ctx.lineTo(x + 4, y - r + 1);
    ctx.lineTo(x, y - r - 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawChloroplastMicroscope(x, y, w, h, photo, leafX, leafY) {
    const ctx = this.ctx;
    const spec = photo.spectrum || computeActionSpectrumRate(this.lab.lightColor);

    ctx.save();
    ctx.strokeStyle = 'rgba(13, 148, 136, 0.55)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x, y + 72);
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x, y + h - 68);
    ctx.stroke();
    ctx.setLineDash([]);

    roundRectPath(ctx, x, y, w, h, 18);
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#042f2e');
    bg.addColorStop(1, '#064e3b');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#99f6e4';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🔬 叶绿体微观气泡窗', x + 12, y + 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = photo.ratePct >= 70 ? '#4ade80' : '#fcd34d';
    ctx.font = '900 12.5px sans-serif';
    ctx.fillText(`O₂ ${photo.o2BubblesPerSec.toFixed(1)} 泡/秒`, x + w - 12, y + 22);

    const cx = x + w / 2;
    const cy = y + 132;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 84, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();

    if (this.lab.lightPct > 5) {
      const alpha = clamp(this.lab.lightPct / 100, 0.15, 1);
      ctx.strokeStyle = `rgba(${spec.beamRgb}, ${alpha * 0.9})`;
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        const rx = cx + i * 24;
        ctx.beginPath();
        for (let ry = cy - 82; ry <= cy - 22; ry += 6) {
          const wave = Math.sin(ry * 0.25 - this.time * 6 + i) * 4;
          if (ry === cy - 82) ctx.moveTo(rx + wave, ry);
          else ctx.lineTo(rx + wave, ry);
        }
        ctx.stroke();
      }
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${spec.emoji} ${spec.shortLabel}`, cx, cy - 64);
    }

    const pulse = 1 + Math.sin(this.time * 4) * (photo.ratePct / 100) * 0.04;
    ctx.save();
    ctx.translate(cx, cy + 12);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.ellipse(0, 0, 58, 32, 0, 0, Math.PI * 2);
    const cg = ctx.createRadialGradient(-10, -8, 6, 0, 0, 58);
    cg.addColorStop(0, '#4ade80');
    cg.addColorStop(0.65, '#16a34a');
    cg.addColorStop(1, '#14532d');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#15803d';
    for (let g = -2; g <= 2; g++) {
      for (let s = 0; s < 3; s++) {
        roundRectPath(ctx, g * 18 - 7, -10 + s * 7, 14, 5, 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#ecfdf5';
    ctx.font = '900 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('叶绿体工厂', 0, 24);
    ctx.restore();

    for (const p of this.microInputs) {
      const startX = p.kind === 'h2o' ? cx - 48 : cx + 48;
      const startY = cy + 54 + p.offset * 0.5;
      const px = lerp(startX, cx + (p.kind === 'h2o' ? -22 : 22), p.t);
      const py = lerp(startY, cy + 12, p.t);
      ctx.fillStyle = p.kind === 'h2o' ? '#38bdf8' : '#2dd4bf';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const activeMicroO2 = this.microO2.length > 0
      ? this.microO2
      : (photo.o2BubblesPerSec >= 1 ? [
        { x: cx - 22, y: cy - 26, r: 5 },
        { x: cx + 6, y: cy - 42, r: 6 },
        { x: cx + 26, y: cy - 18, r: 4.5 },
      ] : []);
    for (const b of activeMicroO2) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      if (b.r > 4.4) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('O₂', b.x, b.y + 3);
      }
    }
    ctx.restore();

    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('💧H₂O↗', cx - 50, cy + 59);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#5eead4';
    ctx.fillText('↖💨CO₂', cx + 50, cy + 59);

    const barX = x + 14;
    const barY = y + 230;
    const barW = w - 28;
    ctx.fillStyle = '#ccfbf1';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`光合速率 ${photo.ratePct}%`, barX, barY - 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`🍬 养分 ${photo.glucoseRate.toFixed(1)}`, barX + barW, barY - 4);

    roundRectPath(ctx, barX, barY + 2, barW, 10, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fill();
    if (photo.ratePct > 0) {
      roundRectPath(ctx, barX, barY + 2, Math.max(8, (barW * photo.ratePct) / 100), 10, 5);
      ctx.fillStyle = photo.ratePct >= 75 ? '#4ade80' : (photo.ratePct >= 35 ? '#fbbf24' : '#f87171');
      ctx.fill();
    }

    const curveY = y + 286;
    const curveW = 92;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let t = 0; t <= 50; t += 2) {
      const px = barX + (t / 50) * curveW;
      const py = curveY - tempBellCurve(t) * 26;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    const curTx = barX + (clamp(this.lab.tempC, 0, 50) / 50) * curveW;
    const curTy = curveY - tempBellCurve(this.lab.tempC) * 26;
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(curTx, curTy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = photo.limitingFactor === 'none' ? '#86efac' : '#fca5a5';
    ctx.fillText(
      photo.limitingFactor === 'none' ? '✅ 全速光合运转' : `⚠️ ${LIMIT_LABELS[photo.limitingFactor] || '条件受限'}`,
      barX + barW,
      curveY - 6,
    );
    ctx.restore();
  }

  // ==================== 场景三：向光生长实验室 ====================

  drawPhototropismScene() {
    const ctx = this.ctx;
    const info = computeStemBend(this.lab.lightSide);

    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(110, 26);
    ctx.lineTo(W - 110, 26);
    ctx.stroke();

    const slots = [
      { id: 'left', x: 140, label: '左窗' },
      { id: 'top', x: W / 2, label: '正上方' },
      { id: 'right', x: W - 140, label: '右窗' },
    ];
    for (const s of slots) {
      const isActive = this.lab.lightSide === s.id;
      ctx.beginPath();
      ctx.arc(s.x, 26, isActive ? 10 : 7, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#f59e0b' : '#cbd5e1';
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(s.label, s.x, 14);
      this.canvasHotspots.push({
        x: s.x - 42,
        y: 0,
        w: 84,
        h: 64,
        onClick: () => this.setLightSide(s.id),
      });
    }
    ctx.restore();

    this.drawSunLamp(this.anim.lampX, 34, 92, W / 2, 220, 'white', true);
    this.drawPlantAndRoots(W / 2, 326, 0.85, this.anim.stemBend, { ratePct: 86, growthStage: 3 }, 85);

    roundRectPath(ctx, 24, 268, 212, 46, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`🌻 ${info.directionLabel}`, 36, 288);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    const auxinText = info.auxinSide === 'even'
      ? '两侧受光均匀，生长素分布相等'
      : `背光侧（${info.auxinSide === 'right' ? '右侧' : '左侧'}）生长素多、长得更快`;
    ctx.fillText(auxinText, 36, 305);
  }

  // ==================== 场景四：植物器官分工剖面观察 ====================

  drawOrgansScene() {
    const ctx = this.ctx;
    const cx = 240;
    const active = this.lab.activeOrgan;

    this.drawPlantAndRoots(cx, 326, 1.0, 0, { ratePct: 95, growthStage: 4 }, 90);

    const spots = [
      { id: 'root', x: cx, y: 292, r: 34, label: '🌱 根' },
      { id: 'stem', x: cx, y: 205, r: 24, label: '🎋 茎' },
      { id: 'leaf', x: cx - 44, y: 158, r: 28, label: '🍃 叶' },
      { id: 'flower_fruit', x: cx + 32, y: 122, r: 32, label: '🍅 花与果实' },
    ];

    for (const sp of spots) {
      const isFocused = active === sp.id;
      const pulse = isFocused ? Math.sin(this.time * 5) * 4 : 0;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r + pulse, 0, Math.PI * 2);
      ctx.fillStyle = isFocused ? 'rgba(34, 197, 94, 0.22)' : 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isFocused ? '#16a34a' : '#0d9488';
      ctx.lineWidth = isFocused ? 3 : 1.8;
      ctx.setLineDash(isFocused ? [] : [4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      roundRectPath(ctx, sp.x - 36, sp.y - sp.r - 22, 72, 20, 10);
      ctx.fillStyle = isFocused ? '#15803d' : 'rgba(255, 255, 255, 0.92)';
      ctx.fill();
      ctx.fillStyle = isFocused ? '#ffffff' : '#0f172a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sp.label, sp.x, sp.y - sp.r - 8);
      ctx.restore();

      this.canvasHotspots.push({
        x: sp.x - sp.r,
        y: sp.y - sp.r,
        w: sp.r * 2,
        h: sp.r * 2,
        onClick: () => {
          sound.playClick();
          this.lab.activeOrgan = sp.id;
          if (!this.lab.inspectedOrgans.includes(sp.id)) this.lab.inspectedOrgans.push(sp.id);
          const org = PLANT_ORGANS[sp.id];
          this.setFeedback(`${org.emoji} ${org.name}：${org.roleDesc}`, 'normal');
          this.syncUI();
        },
      });
    }

    const org = PLANT_ORGANS[active] || PLANT_ORGANS.root;
    roundRectPath(ctx, 376, 46, 240, 244, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '44px sans-serif';
    ctx.fillText(org.emoji, 496, 108);

    ctx.fillStyle = '#14532d';
    ctx.font = '900 18px sans-serif';
    ctx.fillText(`器官聚焦：${org.name}`, 496, 142);

    ctx.fillStyle = '#0d9488';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(org.roleTitle, 496, 168);

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12.5px sans-serif';
    const text = org.roleDesc;
    const lineLen = 14;
    for (let i = 0; i < text.length; i += lineLen) {
      ctx.fillText(text.slice(i, i + lineLen), 496, 198 + (i / lineLen) * 20);
    }

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('👆 点击画布上其他圆圈切换观察', 496, 272);
  }

  // ==================== 场景五：小蜜蜂授粉开花结果 ====================

  drawPollinationScene() {
    const ctx = this.ctx;

    ctx.save();
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(80, 336);
    ctx.quadraticCurveTo(280, 290, 560, 270);
    ctx.stroke();

    this.drawLeaf(170, 312, -1, 34, -0.3, '#16a34a');
    this.drawLeaf(440, 280, 1, 34, 0.2, '#16a34a');
    ctx.restore();

    const fx = 320;
    const fy = 198;

    ctx.save();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const px = fx + Math.cos(a) * 62;
      const py = fy + Math.sin(a) * 48;
      ctx.beginPath();
      ctx.ellipse(px, py, 38, 28, a, 0, Math.PI * 2);
      ctx.fillStyle = '#fce7f3';
      ctx.fill();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(fx, fy + 28, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 2;
    ctx.stroke();

    const stamens = [
      { x: 248, y: 170 },
      { x: 392, y: 170 },
    ];
    for (const st of stamens) {
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fx + (st.x < fx ? -14 : 14), fy + 16);
      ctx.quadraticCurveTo(st.x, fy, st.x, st.y);
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.ellipse(st.x, st.y, 16, 10, st.x < fx ? -0.3 : 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(st.x - 4, st.y - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(st.x + 5, st.y + 1, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    roundRectPath(ctx, 186, 124, 96, 24, 12);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌼 雄蕊（花粉）', 234, 140);
    this.canvasHotspots.push({
      x: 205,
      y: 122,
      w: 84,
      h: 74,
      onClick: () => this.flyBeeToStamen(),
    });

    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 18);
    ctx.lineTo(fx, 154);
    ctx.stroke();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(fx, 152, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundRectPath(ctx, 270, 96, 100, 24, 12);
    ctx.fillStyle = '#ffe4e6';
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#9f1239';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌺 雌蕊（柱头）', fx, 112);
    this.canvasHotspots.push({
      x: fx - 38,
      y: 96,
      w: 76,
      h: 82,
      onClick: () => this.flyBeeToPistil(),
    });
    ctx.restore();

    roundRectPath(ctx, 464, 34, 154, 114, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#991b1b';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🍅 授粉果实 (${this.lab.pollinatedCount}/3)`, 541, 58);

    for (let i = 0; i < 3; i++) {
      const gx = 496 + i * 45;
      const gy = 104;
      const sc = this.anim.fruitScales[i];
      if (sc > 0.08) {
        this.drawRipeFruit(gx, gy, 15 * sc);
      } else {
        ctx.beginPath();
        ctx.arc(gx, gy, 12, 0, Math.PI * 2);
        ctx.strokeStyle = '#cbd5e1';
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px sans-serif';
        ctx.fillText('🌼', gx, gy + 5);
      }
    }

    for (const p of this.pollenParticles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.drawBee(this.anim.beeX, this.anim.beeY + Math.sin(this.time * 9) * (this.reducedMotion ? 0 : 4), this.lab.hasPollen);
  }

  drawBee(x, y, hasPollen) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);

    const wingY = -11 - Math.abs(Math.sin(this.time * 28)) * 5;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.beginPath();
    ctx.ellipse(-4, wingY, 10, 6, -0.35, 0, Math.PI * 2);
    ctx.ellipse(6, wingY, 9, 5.5, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-6, -10, 4, 20);
    ctx.fillRect(2, -10, 4, 20);

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(11, -3, 2.2, 0, Math.PI * 2);
    ctx.fill();

    if (hasPollen) {
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-2, 11, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 场景六：四种种子旅行大冒险 ====================

  drawDispersalScene() {
    const ctx = this.ctx;
    const seedId = this.lab.activeSeed || 'dandelion';
    const seed = SEED_DISPERSAL[seedId] || SEED_DISPERSAL.dandelion;
    const anim = this.anim.dispersal;
    const prog = anim && anim.seedId === seedId ? anim.progress : 0;
    const isCorrectAnim = Boolean(anim && anim.seedId === seedId && anim.correct);

    const sky = ctx.createLinearGradient(0, 0, 0, 290);
    sky.addColorStop(0, '#bae6fd');
    sky.addColorStop(1, '#f0fdf4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    if (seedId === 'coconut') {
      const sea = ctx.createLinearGradient(0, 245, 0, H);
      sea.addColorStop(0, '#38bdf8');
      sea.addColorStop(1, '#0369a1');
      ctx.fillStyle = sea;
      ctx.fillRect(0, 248, W, H - 248);

      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(82, 310, 88, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(560, 315, 76, Math.PI, 0);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const wy = 266 + i * 24;
        ctx.beginPath();
        for (let x = 140; x < 500; x += 18) {
          const y = wy + Math.sin(x * 0.05 + this.time * 3 + i) * 3;
          if (x === 140) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#bbf7d0';
      ctx.beginPath();
      ctx.ellipse(180, 300, 240, 68, 0, Math.PI, 0);
      ctx.ellipse(490, 308, 220, 62, 0, Math.PI, 0);
      ctx.fill();

      const grass = ctx.createLinearGradient(0, 286, 0, H);
      grass.addColorStop(0, '#4ade80');
      grass.addColorStop(1, '#15803d');
      ctx.fillStyle = grass;
      ctx.fillRect(0, 286, W, H - 286);
    }

    roundRectPath(ctx, 90, 14, 460, 42, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14532d';
    ctx.font = '900 14px sans-serif';
    ctx.fillText(`${seed.emoji} ${seed.name} · 特征：${seed.trait}`, W / 2, 40);

    const startX = 110;
    const endX = 536;

    if (seedId === 'dandelion') {
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(startX, 304);
      ctx.lineTo(startX, 196);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(startX, 186, 22, 0, Math.PI * 2);
      ctx.fill();

      if (isCorrectAnim) {
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.45)';
        ctx.lineWidth = 2;
        for (let w = 0; w < 3; w++) {
          ctx.beginPath();
          ctx.moveTo(140, 130 + w * 40);
          ctx.bezierCurveTo(270, 100 + w * 40, 390, 160 + w * 40, 540, 125 + w * 40);
          ctx.stroke();
        }
        for (let i = 0; i < 5; i++) {
          const p = clamp((prog - i * 0.08) / 0.68, 0, 1);
          const sx = lerp(startX + 12, endX - i * 24, p);
          const sy = lerp(180, 286, p * p) - Math.sin(p * Math.PI) * (72 + i * 12);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, sy - 14);
          ctx.moveTo(sx - 9, sy - 16);
          ctx.quadraticCurveTo(sx, sy - 24, sx + 9, sy - 16);
          ctx.stroke();
          ctx.fillStyle = '#92400e';
          ctx.beginPath();
          ctx.ellipse(sx, sy + 2, 3, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (seedId === 'coconut') {
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(64, 272);
      ctx.quadraticCurveTo(88, 185, 118, 128);
      ctx.stroke();
      this.drawLeaf(118, 128, -1, 44, -0.2, '#16a34a');
      this.drawLeaf(118, 128, 1, 44, 0.3, '#16a34a');

      const cocoX = isCorrectAnim ? lerp(130, 520, prog) : 130 + (anim && !anim.correct ? Math.sin(prog * 20) * 6 : 0);
      const cocoY = isCorrectAnim ? 256 + Math.sin(prog * 14) * 7 : 254;
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.arc(cocoX, cocoY, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('🥥', cocoX, cocoY + 5);
    } else if (seedId === 'cocklebur') {
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(startX, 260, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '24px sans-serif';
      ctx.fillText('🌿', startX, 268);

      const dogX = isCorrectAnim ? lerp(150, 520, prog) : 200;
      const dogY = 264 - (isCorrectAnim ? Math.abs(Math.sin(prog * 14)) * 12 : 0);
      ctx.font = '44px sans-serif';
      ctx.fillText('🐕', dogX, dogY + 12);
      if (isCorrectAnim) {
        ctx.fillStyle = '#65a30d';
        ctx.beginPath();
        ctx.arc(dogX + 6, dogY - 12, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#14532d';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('挂住毛发搭顺风车！', dogX, dogY - 28);
      }
    } else if (seedId === 'balsam') {
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(startX, 304);
      ctx.lineTo(startX, 200);
      ctx.stroke();
      ctx.fillStyle = '#84cc16';
      ctx.beginPath();
      ctx.ellipse(startX + 12, 206, 22, 10, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3f6212';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (isCorrectAnim) {
        for (let i = 0; i < 5; i++) {
          const p = clamp(prog * 1.15, 0, 1);
          const dist = 160 + i * 72;
          const sx = startX + 20 + dist * p;
          const sy = 204 - Math.sin(p * Math.PI) * (95 + (i % 3) * 26) + p * 86;
          ctx.fillStyle = '#713f12';
          ctx.beginPath();
          ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (prog < 0.35) {
          ctx.fillStyle = '#ea580c';
          ctx.font = '900 18px sans-serif';
          ctx.fillText('💥 啪！弹射出发！', startX + 80, 168);
        }
      }
    }

    if (anim && anim.seedId === seedId && !anim.correct) {
      const wobble = Math.sin(prog * Math.PI * 6) * 7;
      roundRectPath(ctx, W / 2 - 170 + wobble, 118, 340, 34, 14);
      ctx.fillStyle = 'rgba(254, 242, 242, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🤔 ${DISPERSAL_METHODS[anim.methodId].name}带不动它哦，换一种试试！`, W / 2 + wobble, 140);
    }

    if (isCorrectAnim && prog > 0.85) {
      ctx.font = '28px sans-serif';
      ctx.fillText('🌱', endX, 286);
      roundRectPath(ctx, endX - 66, 224, 132, 26, 12);
      ctx.fillStyle = '#dcfce7';
      ctx.fill();
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#15803d';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('✨ 新家园发芽啦！', endX, 241);
    }
  }
}

if (typeof document !== 'undefined') {
  new PlantGreenhouseGame();
}
