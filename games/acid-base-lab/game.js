// 神奇变色化学屋 (acid-base-lab) - Pro 虚拟化学实验台（滴定 S 曲线、数字 pH 电极、微观离子视角、生活化学实验）
import {
  PH_CLASS_INFO,
  SOLUTIONS,
  INDICATORS,
  REAGENTS,
  PH_SPECTRUM,
  normalizePH,
  normalizePrecisePH,
  classifyPH,
  classifyDetailedPH,
  getIndicatorColor,
  mixSolutionPH,
  computeCO2Reaction,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  computeTitrationStep,
  computeIonCounts,
  LIFE_SCENARIOS,
  evaluateLifeScenario,
  sampleProbeAtPH,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS, ION_GUIDE_CARDS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:acid-base-lab';
const W = 680;
const H = 400;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function cloneState(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function hexToRgb(hex) {
  const str = String(hex || '#e2e8f0').trim();
  const rgbMatch = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]) || 0, Number(rgbMatch[2]) || 0, Number(rgbMatch[3]) || 0];
  }
  const clean = str.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0');
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

function lerpHex(hexA, hexB, t) {
  const k = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(a[0] + (b[0] - a[0]) * k)}${toHex(a[1] + (b[1] - a[1]) * k)}${toHex(a[2] + (b[2] - a[2]) * k)}`;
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

function getReagentBottlePH(reagentId) {
  if (SOLUTIONS[reagentId]?.ph !== undefined) return SOLUTIONS[reagentId].ph;
  if (REAGENTS[reagentId]?.targetPH !== undefined) return REAGENTS[reagentId].targetPH;
  return 7.0;
}

class AcidBaseLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.sandboxBench = 'ph'; // 'ph' | 'co2' | 'antacid' | 'acidRain'
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 当前实验核心状态（与 engine.js 契约一致）
    this.lab = {};
    this.activeReagentId = 'bakingSoda';

    // Pro 工具状态
    this.microIonEnabled = false;
    this.ionParticles = [];
    this.ionFlashes = [];
    this.titrationHistory = [];
    this.co2TrialHistory = [];
    this.pinnedSnapshot = null;
    this.autoTitrating = false;
    this.autoTitrateTimer = 0;
    this.poeRevealedForCurrent = false;

    // 视觉动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    this.dropper = {
      x: 340,
      y: 76,
      targetX: 340,
      targetY: 76,
      squeeze: 0,
      dragging: false,
      pointerId: null,
      dragStartX: 0,
      dragStartY: 0,
      dragMoved: false,
      hoverTarget: null, // { kind: 'beaker'|'tube'|'bottle', id }
      drops: [], // { x, y, targetY, color, onHit }
    };
    this.swirls = []; // { x, y, r, maxR, color, alpha }
    this.bubbles = []; // { x, y, r, vy, alpha, tint }
    this.effervescenceBubbles = []; // { x, y, r, vy, alpha }
    this.rainDrops = []; // { x, y, vy, alpha }
    this.smokes = []; // { x, y, vx, vy, r, alpha }
    this.tubeColorMix = {}; // tubeId -> { fromHex, toHex, t }
    this.beakerDisplayHex = '#dbeafe';
    this.beakerTargetHex = '#dbeafe';
    this.beakerColorT = 1;
    this.litmusDip = { tubeId: null, progress: 0, targetHex: '#8b5cf6' };
    this.tubeHitboxes = [];
    this.reagentBottleHitboxes = [];

    // CO2 动效状态
    this.animBalloonRatio = 0;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.co2FizzTimer = 0;

    this.bindDOM();
    this.setupHiDPICanvas();
    this.initProToolkit();
    this.renderGuideCards();
    this.bindEvents();
    this.initIonParticles(7.0);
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

    // OLED Telemetry
    this.elTelePhLabel = document.getElementById('tele-ph-label');
    this.elTelePhVal = document.getElementById('tele-ph-val');
    this.elTeleIonLabel = document.getElementById('tele-ion-label');
    this.elTeleIonVal = document.getElementById('tele-ion-val');
    this.elTeleSwatchLabel = document.getElementById('tele-swatch-label');
    this.elTeleSwatchDot = document.getElementById('tele-swatch-dot');
    this.elTeleSwatchText = document.getElementById('tele-swatch-text');
    this.elTeleStateLabel = document.getElementById('tele-state-label');
    this.elTeleStateVal = document.getElementById('tele-state-val');

    // Pro mounts
    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elMicroIonBtn = document.getElementById('micro-ion-btn');
    this.elPredictMount = document.getElementById('predict-gate-mount');
    this.elChartMount = document.getElementById('titration-chart-mount');
    this.elNotebookMount = document.getElementById('data-notebook-mount');

    // Life scenario banner
    this.elLifeBanner = document.getElementById('life-scenario-banner');
    this.elLifeTitle = document.getElementById('life-banner-title');
    this.elLifeRange = document.getElementById('life-banner-range');
    this.elLifeZone = document.getElementById('life-meter-zone');
    this.elLifeNeedle = document.getElementById('life-meter-needle');
    this.elLifeStatus = document.getElementById('life-banner-status');

    // Guide tab live ion monitor
    this.elGuideIonBadge = document.getElementById('guide-ion-badge');
    this.elGuideHConc = document.getElementById('guide-h-conc');
    this.elGuideOHConc = document.getElementById('guide-oh-conc');
    this.elGuideBarH = document.getElementById('guide-bar-h');
    this.elGuideBarH2O = document.getElementById('guide-bar-h2o');
    this.elGuideBarOH = document.getElementById('guide-bar-oh');
    this.elGuideIonCaption = document.getElementById('guide-ion-caption');
    this.elIonGuideCards = document.getElementById('ion-guide-cards');

    this.elStageTip = document.getElementById('stage-tip');
    this.elColorBadge = document.getElementById('color-badge');
    this.elPhBadge = document.getElementById('ph-badge');
    this.elCo2Badge = document.getElementById('co2-badge');

    this.elPanelTitle = document.getElementById('panel-title');

    this.elCtrlSandboxSol = document.getElementById('ctrl-sandbox-solutions');
    this.elSandboxSolVal = document.getElementById('sandbox-sol-val');
    this.elSandboxSolGrid = document.getElementById('sandbox-sol-grid');

    this.elCtrlIndicators = document.getElementById('ctrl-indicators');
    this.elIndicatorVal = document.getElementById('indicator-val');
    this.elIndicatorBtns = document.getElementById('indicator-buttons');
    this.elIndicatorDesc = document.getElementById('indicator-desc');

    this.elCtrlTubes = document.getElementById('ctrl-tubes');
    this.elTubeProgress = document.getElementById('tube-progress');
    this.elTubeBtns = document.getElementById('tube-buttons');
    this.elDripBtn = document.getElementById('drip-indicator-btn');

    this.elCtrlReagents = document.getElementById('ctrl-reagents');
    this.elDropCountVal = document.getElementById('drop-count-val');
    this.elReagentBtns = document.getElementById('reagent-buttons');
    this.elAutoTitrateRow = document.getElementById('auto-titrate-row');
    this.elHalfDropBtn = document.getElementById('half-drop-btn');
    this.elAutoTitrateBtn = document.getElementById('auto-titrate-btn');

    this.elCtrlClassify = document.getElementById('ctrl-classify');
    this.elClassifyRows = document.getElementById('classify-rows');

    this.elCtrlCo2 = document.getElementById('ctrl-co2');
    this.elCo2ApparatusRow = document.getElementById('co2-apparatus-row');
    this.elSodaSlider = document.getElementById('soda-slider');
    this.elSodaVal = document.getElementById('soda-val');
    this.elSodaDec = document.getElementById('soda-dec');
    this.elSodaInc = document.getElementById('soda-inc');
    this.elVinegarSlider = document.getElementById('vinegar-slider');
    this.elVinegarVal = document.getElementById('vinegar-val');
    this.elVinegarDec = document.getElementById('vinegar-dec');
    this.elVinegarInc = document.getElementById('vinegar-inc');
    this.elReactBtn = document.getElementById('react-btn');
    this.elPourBtn = document.getElementById('pour-btn');
    this.elCo2TrialLog = document.getElementById('co2-trial-log');
    this.elTrialSinglePill = document.getElementById('trial-single-pill');
    this.elTrialBothPill = document.getElementById('trial-both-pill');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
    this.elNextBtn = document.getElementById('next-btn');
  }

  initProToolkit() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'CHM-01',
      discipline: '酸碱化学与滴定',
      tabs: {
        controlEl: '#tab-pane-control',
        dataEl: '#tab-pane-data',
        guideEl: '#tab-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 化学操控',
          data: '📊 滴定曲线与记录',
          guide: '📖 离子原理与生活实验',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            requestAnimationFrame(() => this.titrationChart?.render());
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      allowSnapshot: true,
      snapshotLabel: '定格对照',
      allowProbeToggle: true,
      probeLabel: '数字 pH 电极',
      spaceKey: false,
      onChange: () => {
        if (this.timeCtrl.getState().paused && this.autoTitrating) {
          this.stopAutoTitrate();
        }
      },
      onStep: (stepDt) => {
        this.updateAnimations(stepDt * 3.5);
        this.render();
        this.phProbe?.refresh();
      },
      onSnapshot: (active) => this.handleSnapshotPin(active),
      onProbeToggle: (active) => {
        this.phProbe?.setEnabled(active);
        if (active) {
          this.setFeedback('🔍 数字 pH 电极已开启！拖动电极探针进入任意烧杯、试管或试剂瓶即可实时读取 pH 0.00–14.00 与三指示剂预测！', 'ok');
        }
        this.syncUI();
      },
    });

    this.predictGate = createPredictGate(this.elPredictMount, {
      prompt: '动手前先猜一猜会发生什么化学现象？',
      options: [],
      onLock: () => sound.playClick(),
    });

    this.titrationChart = createLiveChart(this.elChartMount, {
      title: '实时酸碱滴定 S 型曲线',
      xLabel: '滴入试剂',
      xUnit: '滴',
      yLabel: '实时 pH',
      yUnit: 'pH',
      type: 'line',
      height: 205,
      xRange: [0, 16],
      yRange: [0, 14],
      series: [
        { id: 'ph', label: '实时 pH', color: '#1d4ed8' },
        { id: 'neutral', label: 'pH 7 中性参考线', color: '#6366f1', dashed: true },
      ],
      onClear: () => {
        this.pinnedSnapshot = null;
        this.timeCtrl?.setSnapshotActive(false);
        this.resetTitrationCurveData();
      },
    });

    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '酸碱滴定与反应记录本',
      labTitle: '神奇变色化学屋 (CHM-01)',
      columns: [
        { key: 'scene', label: '场景/试剂' },
        { key: 'drops', label: '滴数' },
        { key: 'ph', label: 'pH' },
        { key: 'color', label: '显色' },
        { key: 'phenomenon', label: '酸碱性/现象' },
      ],
      onRecord: () => this.captureNotebookSample(),
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
      onClear: () => this.workbench?.setDataBadge(0),
    });

    this.phProbe = createCanvasProbe(this.canvas, {
      label: '数字 pH 电极',
      unit: 'pH',
      style: 'ph',
      enabled: false,
      defaultPos: { nx: 0.44, ny: 0.62 },
      onSample: (nx, ny) => this.samplePhProbe(nx, ny),
    });
  }

  renderGuideCards() {
    if (!this.elIonGuideCards) return;
    this.elIonGuideCards.innerHTML = '';
    for (const card of ION_GUIDE_CARDS) {
      const box = document.createElement('article');
      box.className = 'ion-guide-card';
      box.innerHTML = `<div class="ion-guide-card-head">${card.icon} ${card.title}</div>`
        + `<p>${card.body}</p>`
        + `<code>${card.formula}</code>`;
      this.elIonGuideCards.appendChild(box);
    }
  }

  setupHiDPICanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.classList.toggle('active', muted);
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.isSandbox) {
        if (this.isLifeScenario()) {
          const cfg = LIFE_SCENARIOS[this.sandboxBench];
          sound.speak('', `${cfg.name}。${cfg.subtitle}`);
        } else {
          sound.speak('sandbox', SANDBOX_MODE.subtitle);
        }
      } else {
        const lv = LEVELS[this.levelIdx];
        sound.speak('', `${lv.title}。${lv.question}`);
      }
    });

    this.elMicroIonBtn.addEventListener('click', () => {
      this.microIonEnabled = !this.microIonEnabled;
      sound.playClick();
      this.elMicroIonBtn.classList.toggle('active', this.microIonEnabled);
      this.elMicroIonBtn.setAttribute('aria-pressed', String(this.microIonEnabled));
      this.elMicroIonBtn.textContent = this.microIonEnabled ? '🔬 微观离子视角：开' : '🔬 微观离子视角：关';
      if (this.microIonEnabled) {
        this.syncIonParticles(this.getLiveReferencePH(), false);
      }
    });

    this.elDripBtn.addEventListener('click', () => {
      this.triggerIndicatorDrip();
    });

    this.elHalfDropBtn.addEventListener('click', () => {
      this.dripReagent(this.activeReagentId, 0.5);
    });

    this.elAutoTitrateBtn.addEventListener('click', () => {
      if (this.autoTitrating) {
        this.stopAutoTitrate();
      } else {
        this.startAutoTitrate();
      }
    });

    // Tab 3 生活化学快速启动卡片
    document.querySelectorAll('[data-launch-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.launchPreset;
        sound.playClick();
        if (target === 'antacid' || target === 'acidRain') {
          this.enterLifeScenario(target);
        } else {
          this.enterSandbox('ph');
        }
        this.workbench?.setTab('control');
      });
    });

    // CO2 滑块与步进
    const updateSoda = (val) => {
      const maxSpoons = this.isSandbox ? 6 : 5;
      this.lab.bakingSodaSpoons = clamp(Math.round(Number(val) || 0), 0, maxSpoons);
      this.invalidateCO2Trigger();
      sound.playClick();
      this.syncUI();
    };

    const updateVinegar = (val) => {
      const maxMl = this.isSandbox ? 120 : 100;
      const snapped = Math.round((Number(val) || 0) / 10) * 10;
      this.lab.vinegarMl = clamp(snapped, 0, maxMl);
      this.invalidateCO2Trigger();
      sound.playClick();
      this.syncUI();
    };

    this.elSodaSlider.addEventListener('input', (e) => updateSoda(e.target.value));
    this.elSodaDec.addEventListener('click', () => updateSoda((this.lab.bakingSodaSpoons || 0) - 1));
    this.elSodaInc.addEventListener('click', () => updateSoda((this.lab.bakingSodaSpoons || 0) + 1));

    this.elVinegarSlider.addEventListener('input', (e) => updateVinegar(e.target.value));
    this.elVinegarDec.addEventListener('click', () => updateVinegar((this.lab.vinegarMl || 0) - 10));
    this.elVinegarInc.addEventListener('click', () => updateVinegar((this.lab.vinegarMl || 0) + 10));

    this.elReactBtn.addEventListener('click', () => this.triggerCO2Reaction());
    this.elPourBtn.addEventListener('click', () => this.triggerCO2Pour());

    this.elCo2ApparatusRow.querySelectorAll('[data-apparatus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextApp = btn.dataset.apparatus;
        if (!nextApp || this.lab.apparatus === nextApp) return;
        this.lab.apparatus = nextApp;
        this.lab.poured = false;
        this.pourProgress = 0;
        this.lowExtinguishedPlayed = false;
        this.highExtinguishedPlayed = false;
        this.smokes = [];
        sound.playClick();
        this.syncUI();
      });
    });

    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => this.handleReset());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.enterSandbox('ph');
      }
    });

    // Canvas 直接交互（支持拖拽滴管、点击试剂瓶、点烧杯/试管/锥形瓶）
    this.canvas.addEventListener('pointerdown', (e) => this.handleCanvasPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.handleCanvasPointerMove(e));
    const endDropper = (e) => this.handleCanvasPointerUp(e);
    this.canvas.addEventListener('pointerup', endDropper);
    this.canvas.addEventListener('pointercancel', endDropper);

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.handleKeydown(e));
  }

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  isDropperHit(x, y) {
    const scene = this.getActiveScene();
    const isDropperScene = scene === 'rack' || scene === 'mystery' || scene === 'crossCheck'
      || scene === 'beaker' || scene === 'soil' || scene === 'sandbox-ph'
      || scene === 'life-antacid' || scene === 'life-acidRain';
    if (!isDropperScene) return false;
    if ((scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') && this.lab.indicator === 'litmus') {
      return false;
    }
    return Math.abs(x - this.dropper.x) <= 28 && y >= this.dropper.y - 12 && y <= this.dropper.y + 66;
  }

  handleCanvasPointerDown(e) {
    const { x, y } = this.getCanvasCoords(e);
    const scene = this.getActiveScene();

    // 1. 优先支持抓取顶部玻璃滴管拖拽
    if (this.isDropperHit(x, y)) {
      this.dropper.dragging = true;
      this.dropper.pointerId = e.pointerId;
      this.dropper.dragStartX = x;
      this.dropper.dragStartY = y;
      this.dropper.dragMoved = false;
      this.dropper.hoverTarget = null;
      this.canvas.classList.add('dragging-dropper');
      this.canvas.setPointerCapture?.(e.pointerId);
      return;
    }

    // 2. 试管场景点击
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      for (const box of this.tubeHitboxes) {
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
          if (this.lab.activeTube === box.tubeId) {
            this.triggerIndicatorDrip();
          } else {
            this.selectTube(box.tubeId);
          }
          return;
        }
      }
      return;
    }

    // 3. 烧杯与滴定/生活实验场景：点击实验台试剂瓶切换并滴加，或点击烧杯直接滴加
    if (scene === 'beaker' || scene === 'soil' || scene === 'sandbox-ph' || scene === 'life-antacid' || scene === 'life-acidRain') {
      for (const bottle of this.reagentBottleHitboxes) {
        if (x >= bottle.x && x <= bottle.x + bottle.w && y >= bottle.y && y <= bottle.y + bottle.h) {
          this.activeReagentId = bottle.reagentId;
          this.dripReagent(bottle.reagentId, 1);
          return;
        }
      }
      if (x >= 230 && x <= 450 && y >= 110 && y <= 355) {
        const reagents = this.getAvailableReagents();
        const chosen = reagents.includes(this.activeReagentId) ? this.activeReagentId : reagents[0];
        if (chosen) {
          this.dripReagent(chosen, 1);
        }
      }
      return;
    }

    // 4. CO2 锥形瓶/阶梯蜡烛场景
    if (scene === 'control' || scene === 'balloon' || scene === 'candles') {
      if (scene === 'candles' && x >= 340 && this.lab.reactTriggered) {
        this.triggerCO2Pour();
      } else if (x <= 360) {
        this.triggerCO2Reaction();
      }
    }
  }

  handleCanvasPointerMove(e) {
    if (!this.dropper.dragging || this.dropper.pointerId !== e.pointerId) return;
    const { x, y } = this.getCanvasCoords(e);
    if (Math.hypot(x - this.dropper.dragStartX, y - this.dropper.dragStartY) > 6) {
      this.dropper.dragMoved = true;
    }
    this.dropper.x = clamp(x, 42, W - 42);
    this.dropper.y = clamp(y - 26, 56, 210);
    this.dropper.hoverTarget = this.detectDropperHover(this.dropper.x, this.dropper.y + 52);
  }

  handleCanvasPointerUp(e) {
    if (!this.dropper.dragging || this.dropper.pointerId !== e.pointerId) return;
    const tipX = this.dropper.x;
    const tipY = this.dropper.y + 52;
    const moved = this.dropper.dragMoved;

    this.dropper.dragging = false;
    this.dropper.pointerId = null;
    this.dropper.hoverTarget = null;
    this.canvas.classList.remove('dragging-dropper');
    this.canvas.releasePointerCapture?.(e.pointerId);

    const scene = this.getActiveScene();
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      const hit = this.tubeHitboxes.find((b) => tipX >= b.x && tipX <= b.x + b.w);
      if (hit) {
        this.selectTube(hit.tubeId);
        this.triggerIndicatorDrip();
      } else if (!moved) {
        this.triggerIndicatorDrip();
      }
      this.dropper.targetY = 76;
      return;
    }

    // 烧杯滴定场景
    const overBottle = this.reagentBottleHitboxes.find(
      (b) => tipX >= b.x - 8 && tipX <= b.x + b.w + 8 && tipY >= b.y - 36 && tipY <= b.y + b.h + 10,
    );
    if (overBottle && moved) {
      this.activeReagentId = overBottle.reagentId;
      sound.playGlassClink();
      this.setFeedback(`🧪 滴管已吸取「${REAGENTS[overBottle.reagentId]?.name || ''}」，拖到烧杯上方松手即可滴加！`, '');
      this.dropper.targetX = 340;
      this.dropper.targetY = 76;
      this.syncUI();
      return;
    }

    const overBeaker = tipX >= 232 && tipX <= 448 && tipY >= 70 && tipY <= 345;
    if (overBeaker || !moved) {
      const reagents = this.getAvailableReagents();
      const chosen = reagents.includes(this.activeReagentId) ? this.activeReagentId : reagents[0];
      if (chosen) {
        const dropStartX = clamp(tipX, 272, 408);
        const dropStartY = clamp(tipY, 120, 200);
        this.dripReagent(chosen, 1, { x: dropStartX, y: dropStartY });
      }
    }
    this.dropper.targetX = 340;
    this.dropper.targetY = 76;
  }

  detectDropperHover(tipX, tipY) {
    const scene = this.getActiveScene();
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      const tube = this.tubeHitboxes.find((b) => tipX >= b.x && tipX <= b.x + b.w);
      return tube ? { kind: 'tube', id: tube.tubeId } : null;
    }
    const bottle = this.reagentBottleHitboxes.find(
      (b) => tipX >= b.x - 8 && tipX <= b.x + b.w + 8 && tipY >= b.y - 36 && tipY <= b.y + b.h + 10,
    );
    if (bottle) return { kind: 'bottle', id: bottle.reagentId };
    if (tipX >= 232 && tipX <= 448 && tipY >= 70 && tipY <= 345) {
      return { kind: 'beaker', id: 'main' };
    }
    return null;
  }

  handleKeydown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        this.handleSubmit();
      }
      return;
    }

    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1;
      if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes) && this.lab.tubes[idx]) {
        e.preventDefault();
        this.selectTube(this.lab.tubes[idx]);
      } else if (this.isSandbox && this.sandboxBench !== 'co2') {
        const inds = ['cabbage', 'litmus', 'phenolphthalein'];
        if (inds[idx]) {
          e.preventDefault();
          this.selectIndicator(inds[idx]);
        }
      }
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes)) {
        e.preventDefault();
        const cur = this.lab.tubes.indexOf(this.lab.activeTube);
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const next = (cur + dir + this.lab.tubes.length) % this.lab.tubes.length;
        this.selectTube(this.lab.tubes[next]);
      } else if (this.lab.mode === 'co2') {
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const maxS = this.isSandbox ? 6 : 5;
        this.lab.bakingSodaSpoons = clamp((this.lab.bakingSodaSpoons || 0) + delta, 0, maxS);
        this.invalidateCO2Trigger();
        sound.playClick();
        this.syncUI();
      }
      return;
    }

    if (e.key === ' ' || e.key.toLowerCase() === 'd') {
      if (this.lab.mode === 'indicator') {
        e.preventDefault();
        this.triggerIndicatorDrip();
      } else if (this.lab.mode === 'neutralize') {
        e.preventDefault();
        const reagents = this.getAvailableReagents();
        const chosen = reagents.includes(this.activeReagentId) ? this.activeReagentId : reagents[0];
        if (chosen) this.dripReagent(chosen, 1);
      } else if (this.lab.mode === 'co2') {
        e.preventDefault();
        this.triggerCO2Reaction();
      }
      return;
    }

    if (e.key === 'Enter' && !this.isSandbox) {
      e.preventDefault();
      if (this.solved) {
        if (this.levelIdx < LEVELS.length - 1) this.loadLevel(this.levelIdx + 1);
      } else {
        this.handleSubmit();
      }
      return;
    }

    if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      this.handleReset();
      return;
    }

    if (e.key.toLowerCase() === 'h' && !this.isSandbox) {
      e.preventDefault();
      this.handleHint();
    }
  }

  getCurrentLevel() {
    return this.isSandbox ? null : LEVELS[this.levelIdx];
  }

  isLifeScenario() {
    return this.isSandbox && (this.sandboxBench === 'antacid' || this.sandboxBench === 'acidRain');
  }

  getActiveScene() {
    if (this.isSandbox) {
      if (this.sandboxBench === 'co2') return this.lab.apparatus || 'balloon';
      if (this.sandboxBench === 'antacid') return 'life-antacid';
      if (this.sandboxBench === 'acidRain') return 'life-acidRain';
      return 'sandbox-ph';
    }
    return LEVELS[this.levelIdx].scene;
  }

  isMysteryHidden() {
    if (this.isSandbox || this.solved) return false;
    const lv = LEVELS[this.levelIdx];
    return lv.scene === 'mystery' || lv.scene === 'crossCheck';
  }

  getAvailableReagents() {
    if (this.isSandbox) {
      if (this.sandboxBench === 'antacid') return LIFE_SCENARIOS.antacid.reagents;
      if (this.sandboxBench === 'acidRain') return LIFE_SCENARIOS.acidRain.reagents;
      return SANDBOX_MODE.benches[0].reagents;
    }
    return LEVELS[this.levelIdx].availableReagents || [];
  }

  getLiveReferencePH() {
    if (this.lab.mode === 'neutralize') {
      return normalizePrecisePH(this.lab.ph);
    }
    if (this.lab.mode === 'indicator') {
      const sol = SOLUTIONS[this.lab.activeTube];
      return normalizePrecisePH(sol?.ph ?? 7.0);
    }
    // CO2 锥形瓶实时近似 pH
    return this.getCO2FlaskPH();
  }

  getCO2FlaskPH() {
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    if (vinegar === 0 && spoons === 0) return 7.0;
    if (vinegar === 0 && spoons > 0) return 8.5;
    if (!this.lab.reactTriggered || spoons === 0) return 3.0;
    const reactedFrac = Math.min(1, (spoons * 20) / Math.max(1, vinegar));
    return normalizePrecisePH(3.0 + reactedFrac * 3.4);
  }

  getTotalDrops() {
    const drops = this.lab.dropsAdded || {};
    const raw = Object.values(drops).reduce((s, n) => s + (Number(n) || 0), 0);
    return Math.round(raw * 100) / 100;
  }

  // ==================== 关卡、自由实验台与生活化学预设加载 ====================

  loadLevel(index) {
    this.stopAutoTitrate();
    this.isSandbox = false;
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const lv = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.poeRevealedForCurrent = false;
    this.lab = cloneState(lv.initialState);
    if (this.lab.mode === 'neutralize') {
      this.lab.initialPH = this.lab.ph;
      const reagents = this.getAvailableReagents();
      this.activeReagentId = reagents[0] || 'bakingSoda';
    }

    this.resetAnimationsForCurrentMode();
    this.resetTitrationCurveData();
    this.loadPredictPrompt(lv.id);
    this.renderNavigation();
    this.buildDynamicControls();
    this.syncUI();

    this.elScienceCard.hidden = true;
    this.setFeedback('先动手操作化学实验，观察真实变色或气体现象，再点击“验证实验结果”！', '');
    sound.stopVoice();
  }

  enterSandbox(benchId = 'ph') {
    if (benchId === 'antacid' || benchId === 'acidRain') {
      this.enterLifeScenario(benchId);
      return;
    }
    this.stopAutoTitrate();
    this.isSandbox = true;
    this.sandboxBench = benchId === 'co2' ? 'co2' : 'ph';
    this.solved = false;
    this.poeRevealedForCurrent = false;

    if (this.sandboxBench === 'ph') {
      const def = SANDBOX_MODE.benches[0].defaultState;
      this.lab = {
        mode: 'neutralize',
        ...cloneState(def),
        solutionId: 'lemon',
        ph: SOLUTIONS.lemon.ph,
        initialPH: SOLUTIONS.lemon.ph,
        useTitrationModel: true,
      };
      this.activeReagentId = 'limewater';
    } else {
      const def = SANDBOX_MODE.benches[1].defaultState;
      this.lab = {
        mode: 'co2',
        ...cloneState(def),
        observed: {},
      };
    }

    this.resetAnimationsForCurrentMode();
    this.resetTitrationCurveData();
    this.loadPredictPrompt(this.sandboxBench === 'ph' ? 'sandbox-ph' : 'sandbox-co2');
    this.renderNavigation();
    this.buildDynamicControls();
    this.syncUI();
    this.updateSandboxDiscoveryCard();
    this.setFeedback(
      this.sandboxBench === 'ph'
        ? '自由 S 曲线滴定台已就绪！默认倒入柠檬汁（pH 2.2），试着逐滴滴加石灰水或小苏打水，在「📊 滴定曲线与记录」观察经典 S 型跃迁！'
        : '自由二氧化碳实验台已就绪！自由搭配小苏打和白醋用量，切换吹气球或阶梯蜡烛尽情探索！',
      'ok',
    );
  }

  enterLifeScenario(scenarioId) {
    const preset = SANDBOX_MODE.lifePresets.find((p) => p.id === scenarioId) || SANDBOX_MODE.lifePresets[0];
    const cfg = LIFE_SCENARIOS[preset.id];
    this.stopAutoTitrate();
    this.isSandbox = true;
    this.sandboxBench = preset.id;
    this.solved = false;
    this.poeRevealedForCurrent = false;

    this.lab = {
      mode: 'neutralize',
      ...cloneState(preset.defaultState),
      initialPH: preset.initialPH,
      useTitrationModel: true,
      lifeScenarioId: preset.id,
    };
    this.activeReagentId = preset.reagents[0];

    this.resetAnimationsForCurrentMode();
    this.resetTitrationCurveData();
    this.loadPredictPrompt(preset.id === 'antacid' ? 'life-antacid' : 'life-acidRain');
    this.renderNavigation();
    this.buildDynamicControls();
    this.syncUI();
    this.updateSandboxDiscoveryCard();
    this.setFeedback(cfg.subtitle, 'ok');
  }

  loadPredictPrompt(key) {
    const q = POE_PROMPTS[key];
    if (q && this.predictGate) {
      this.predictGate.setQuestion(q);
      if (this.predictGate.element) this.predictGate.element.hidden = false;
    } else if (this.predictGate?.element) {
      this.predictGate.element.hidden = true;
    }
  }

  revealPOE(key) {
    if (this.poeRevealedForCurrent) return;
    const q = POE_PROMPTS[key];
    if (q && this.predictGate) {
      this.poeRevealedForCurrent = true;
      this.predictGate.reveal(q.correctId, q.explain);
    }
  }

  resetAnimationsForCurrentMode() {
    this.dropper.drops = [];
    this.dropper.squeeze = 0;
    this.dropper.dragging = false;
    this.dropper.hoverTarget = null;
    this.dropper.y = 76;
    this.dropper.targetY = 76;
    this.swirls = [];
    this.bubbles = [];
    this.effervescenceBubbles = [];
    this.rainDrops = [];
    this.smokes = [];
    this.tubeColorMix = {};
    this.litmusDip = { tubeId: null, progress: 0, targetHex: '#8b5cf6' };
    this.animBalloonRatio = 0;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.co2FizzTimer = 0;

    if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes)) {
      const positions = this.getTubeCenters(this.lab.tubes.length);
      const activeIdx = Math.max(0, this.lab.tubes.indexOf(this.lab.activeTube));
      this.dropper.x = positions[activeIdx] || 340;
      this.dropper.targetX = this.dropper.x;
      for (const tid of this.lab.tubes) {
        const baseHex = SOLUTIONS[tid]?.baseHex || '#e2e8f0';
        this.tubeColorMix[tid] = { fromHex: baseHex, toHex: baseHex, t: 1 };
      }
    } else if (this.lab.mode === 'neutralize') {
      this.dropper.x = 340;
      this.dropper.targetX = 340;
      const colorInfo = getIndicatorColor(this.lab.indicator || 'cabbage', this.lab.ph);
      this.beakerDisplayHex = colorInfo.hex;
      this.beakerTargetHex = colorInfo.hex;
      this.beakerColorT = 1;
    }

    this.syncIonParticles(this.getLiveReferencePH(), false);
    this.phProbe?.refresh();
  }

  // ==================== 实时滴定 S 曲线与对照定格 ====================

  resetTitrationCurveData() {
    if (!this.titrationChart) return;
    if (this.lab.mode === 'co2') {
      this.co2TrialHistory = [];
      this.titrationChart.setBounds([0, 6], [0, 900]);
      this.titrationChart.setSeriesData('ph', []);
      this.titrationChart.setSeriesData('neutral', []);
      return;
    }

    const startPH = this.lab.mode === 'neutralize'
      ? normalizePrecisePH(this.lab.ph)
      : (this.isMysteryHidden() ? null : normalizePrecisePH(SOLUTIONS[this.lab.activeTube]?.ph ?? 7.0));

    this.titrationHistory = startPH !== null ? [{ x: 0, y: startPH }] : [];
    this.titrationChart.setBounds([0, 16], [0, 14]);
    this.titrationChart.setSeriesData('ph', this.titrationHistory);
    this.titrationChart.setSeriesData('neutral', [{ x: 0, y: 7 }, { x: 16, y: 7 }]);
  }

  pushTitrationPoint(drops, ph) {
    if (!this.titrationChart || this.lab.mode === 'co2') return;
    const xVal = Math.round(Number(drops) * 100) / 100;
    const yVal = normalizePrecisePH(ph);
    this.titrationHistory.push({ x: xVal, y: yVal });
    const xMax = Math.max(16, Math.ceil(xVal + 2));
    this.titrationChart.setBounds([0, xMax], [0, 14]);
    this.titrationChart.setSeriesData('ph', this.titrationHistory);
    this.titrationChart.setSeriesData('neutral', [{ x: 0, y: 7 }, { x: xMax, y: 7 }]);
  }

  handleSnapshotPin(active) {
    if (active) {
      if (this.lab.mode === 'neutralize') {
        const ok = this.titrationChart?.pinGhost('ph', `对照 A (${REAGENTS[this.activeReagentId]?.shortName || '当前'})`);
        const ph = normalizePrecisePH(this.lab.ph);
        const col = getIndicatorColor(this.lab.indicator || 'cabbage', ph);
        this.pinnedSnapshot = {
          ph,
          drops: this.getTotalDrops(),
          colorHex: col.hex,
          colorName: col.colorName,
          label: `${SOLUTIONS[this.lab.solutionId]?.shortName || '溶液'} · ${this.getTotalDrops()}滴`,
        };
        this.setFeedback(
          ok
            ? '📌 已定格当前滴定曲线与烧杯状态为对照 A！现在可以重置或换另一种试剂滴定，同屏对比两条 S 曲线！'
            : '📌 已定格当前烧杯状态为对照 A！',
          'ok',
        );
      } else {
        const ph = this.getLiveReferencePH();
        const col = getIndicatorColor(this.lab.indicator || 'cabbage', ph);
        this.pinnedSnapshot = {
          ph,
          drops: 0,
          colorHex: col.hex,
          colorName: col.colorName,
          label: '已定格状态 A',
        };
        this.titrationChart?.pinGhost('ph', '对照曲线 A');
      }
    } else {
      this.pinnedSnapshot = null;
      this.titrationChart?.clearGhost();
    }
  }

  // ==================== 微观离子放大镜粒子系统 ====================

  initIonParticles(ph) {
    const counts = computeIonCounts(ph, 28);
    this.ionParticles = [];
    const pushKind = (kind, n) => {
      for (let i = 0; i < n; i++) {
        const angle = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(Math.random()) * 0.78;
        const speed = kind === 'H+' ? 0.58 : (kind === 'OH-' ? 0.45 : 0.34);
        const dir = Math.random() * Math.PI * 2;
        this.ionParticles.push({
          kind,
          x: Math.cos(angle) * rad,
          y: Math.sin(angle) * rad,
          vx: Math.cos(dir) * speed,
          vy: Math.sin(dir) * speed,
          phase: Math.random() * Math.PI * 2,
          glow: 0,
        });
      }
    };
    pushKind('H+', counts.hCount);
    pushKind('OH-', counts.ohCount);
    pushKind('H2O', counts.h2oCount);
  }

  syncIonParticles(ph, animateNeutralization = true) {
    const counts = computeIonCounts(ph, 28);
    if (this.ionParticles.length !== counts.totalParticles) {
      this.initIonParticles(ph);
      return;
    }

    const prevH = this.ionParticles.filter((p) => p.kind === 'H+').length;
    const prevOH = this.ionParticles.filter((p) => p.kind === 'OH-').length;
    const prevH2O = this.ionParticles.filter((p) => p.kind === 'H2O').length;
    const newlyFormedWater = counts.h2oCount > prevH2O;

    const targetKinds = [
      ...Array(counts.hCount).fill('H+'),
      ...Array(counts.ohCount).fill('OH-'),
      ...Array(counts.h2oCount).fill('H2O'),
    ];

    // 原地平滑替换发生中和的粒子，避免位置突变
    let flashes = 0;
    for (let i = 0; i < this.ionParticles.length; i++) {
      const p = this.ionParticles[i];
      const nextKind = targetKinds[i];
      if (p.kind !== nextKind) {
        if (animateNeutralization && newlyFormedWater && nextKind === 'H2O' && flashes < 3) {
          this.ionFlashes.push({ x: p.x, y: p.y, r: 0.06, alpha: 1 });
          p.glow = 1;
          flashes += 1;
        }
        p.kind = nextKind;
      }
    }

    if (animateNeutralization && (prevH !== counts.hCount || prevOH !== counts.ohCount) && newlyFormedWater && this.microIonEnabled) {
      sound.playIonNeutralize();
    }
  }

  // ==================== 数字 pH 电极探针采样 ====================

  samplePhProbe(nx, ny) {
    const lx = nx * W;
    const ly = ny * H;
    const scene = this.getActiveScene();

    // 1. 顶部彩虹 pH 比色带悬停采样
    if ((scene !== 'control' && scene !== 'balloon' && scene !== 'candles') && lx >= 48 && lx <= W - 48 && ly >= 10 && ly <= 44) {
      const stripW = W - 96;
      const previewPh = clamp(1 + ((lx - 48) / stripW) * 13, 1, 14);
      return sampleProbeAtPH(previewPh, '比色标尺预览');
    }

    // 2. 试管架场景
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      for (const box of this.tubeHitboxes) {
        if (lx >= box.x && lx <= box.x + box.w && ly >= box.y + 50 && ly <= box.y + box.h) {
          const sol = SOLUTIONS[box.tubeId];
          if (sol) return sampleProbeAtPH(sol.ph, sol.name);
        }
      }
      return {
        valueText: '空气 (未浸液)',
        subText: '拖入任意试管液面实时测 pH 0.00–14.00',
        accent: '#94a3b8',
      };
    }

    // 3. 滴定烧杯与生活化学场景
    if (scene === 'beaker' || scene === 'soil' || scene === 'sandbox-ph' || scene === 'life-antacid' || scene === 'life-acidRain') {
      // 烧杯液面区域
      if (lx >= 252 && lx <= 428 && ly >= 176 && ly <= 344) {
        const solName = SOLUTIONS[this.lab.solutionId]?.name || '反应烧杯';
        return sampleProbeAtPH(this.lab.ph, solName);
      }
      // 试剂瓶区域
      for (const bottle of this.reagentBottleHitboxes) {
        if (lx >= bottle.x - 4 && lx <= bottle.x + bottle.w + 4 && ly >= bottle.y - 6 && ly <= bottle.y + bottle.h + 4) {
          const r = REAGENTS[bottle.reagentId];
          return sampleProbeAtPH(getReagentBottlePH(bottle.reagentId), `${r?.name || bottle.reagentId}瓶`);
        }
      }
      return {
        valueText: '空气 (未浸液)',
        subText: '拖入烧杯或左侧试剂瓶液面测 pH',
        accent: '#94a3b8',
      };
    }

    // 4. CO2 锥形瓶与阶梯蜡烛场景
    const flaskCx = scene === 'candles' ? 185 : 340;
    const flaskTop = scene === 'balloon' ? 210 : 184;
    if (Math.abs(lx - flaskCx) <= 74 && ly >= flaskTop && ly <= 364) {
      const flaskPH = this.getCO2FlaskPH();
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });
      const sample = sampleProbeAtPH(flaskPH, '锥形瓶液');
      if (this.lab.reactTriggered && rx.hasReaction) {
        sample.subText = `反应液中和上升 · 已产 CO₂ ${rx.co2VolumeMl} mL`;
      }
      return sample;
    }

    if (scene === 'candles' && lx >= 406 && lx <= 628 && ly >= 148 && ly <= 340) {
      if (this.lab.poured && this.pourProgress > 0.25) {
        return {
          valueText: 'CO₂ 沉降气层',
          subText: '密度 1.53×空气 · 溶于水呈弱酸 (pH ≈ 5.6)',
          accent: '#0284c7',
        };
      }
      return {
        valueText: '常压空气',
        subText: '阶梯蜡烛正常助燃中 (O₂ ≈ 21%)',
        accent: '#f59e0b',
      };
    }

    return {
      valueText: '空气 (未浸液)',
      subText: '拖入烧杯、锥形瓶或试剂瓶测量',
      accent: '#94a3b8',
    };
  }

  // ==================== 数据记录本采集与报告总结 ====================

  captureNotebookSample() {
    sound.playClick();
    let row;
    if (this.lab.mode === 'neutralize') {
      const ph = normalizePrecisePH(this.lab.ph);
      const det = classifyDetailedPH(ph);
      const ind = INDICATORS[this.lab.indicator || 'cabbage'];
      const col = getIndicatorColor(ind.id, ph);
      const solName = SOLUTIONS[this.lab.solutionId]?.shortName || '烧杯';
      const rName = REAGENTS[this.activeReagentId]?.shortName || '试剂';
      let phenom = det.label;
      if (this.isLifeScenario()) {
        phenom = evaluateLifeScenario(this.sandboxBench, ph, this.lab.dropsAdded).label;
      }
      row = {
        scene: `${solName}+${rName}`,
        drops: `${this.getTotalDrops()} 滴`,
        ph: ph.toFixed(2),
        color: `${ind.shortName}:${col.colorName}`,
        phenomenon: phenom,
      };
    } else if (this.lab.mode === 'indicator') {
      const tid = this.lab.activeTube;
      const sol = SOLUTIONS[tid];
      const ind = INDICATORS[this.lab.indicator || 'cabbage'];
      const used = this.lab.tested?.[tid] || [];
      const testedThis = used.includes(ind.id);
      const col = testedThis && sol ? getIndicatorColor(ind.id, sol.ph) : null;
      const phVal = !this.isMysteryHidden() && sol ? sol.ph.toFixed(2) : (this.phProbe?.isEnabled() && sol ? sol.ph.toFixed(2) : '待解密');
      row = {
        scene: `${sol?.shortName || tid}`,
        drops: testedThis ? `${ind.shortName}已检` : '未滴加',
        ph: phVal,
        color: col ? col.colorName : '原色',
        phenomenon: !this.isMysteryHidden() && sol ? classifyDetailedPH(sol.ph).label : (this.lab.guesses?.[tid] ? PH_CLASS_INFO[this.lab.guesses[tid]].name : '待判定'),
      };
    } else {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });
      const vol = this.lab.reactTriggered ? rx.co2VolumeMl : 0;
      row = {
        scene: `CO₂(${this.lab.bakingSodaSpoons}勺+${this.lab.vinegarMl}mL)`,
        drops: `${vol} mL`,
        ph: this.getCO2FlaskPH().toFixed(2),
        color: rx.hasReaction ? '大量白沫' : '无冒泡',
        phenomenon: this.lab.poured
          ? (rx.extinguishedHighCandle ? '矮高蜡烛均灭' : (rx.extinguishedLowCandle ? '仅矮蜡烛熄灭' : '均未熄灭'))
          : (rx.hasReaction ? `气球 ${Math.round(rx.balloonRadiusRatio * 100)}%` : '未发生反应'),
      };
    }

    const nextCount = (this.notebook?.getRows().length || 0) + 1;
    this.workbench?.setDataBadge(nextCount);
    this.setFeedback(`📝 已记录第 ${nextCount} 组实验数据（${row.scene} · pH ${row.ph}），可在「📊 滴定曲线与记录」对比或导出报告！`, 'ok');
    return row;
  }

  buildNotebookSummary(rows) {
    if (!rows.length) {
      return '暂未采集滴定或显色数据，请点击「＋ 记录本次数据」保存实验读数。';
    }
    const numericPhs = rows.map((r) => Number(r.ph)).filter((n) => Number.isFinite(n));
    const pinned = rows.find((r) => r._pinned);
    const parts = [`本次实验共记录 ${rows.length} 组有效化学数据。`];
    if (numericPhs.length >= 2) {
      const minP = Math.min(...numericPhs);
      const maxP = Math.max(...numericPhs);
      parts.push(`实测 pH 覆盖 ${minP.toFixed(2)} ~ ${maxP.toFixed(2)}，清晰验证了 H⁺ 与 OH⁻ 中和过程中 pH 与指示剂显色的连续演化规律。`);
    }
    if (pinned) {
      parts.push(`对比基准 A 组：${pinned.scene}（${pinned.drops}，pH ${pinned.ph}，${pinned.color}）。`);
    }
    return parts.join(' ');
  }

  // ==================== 导航与动态控件构建 ====================

  renderNavigation() {
    const totalStars = Object.values(this.progress).reduce((s, n) => s + n, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const curChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.isSandbox && curChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}章 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0);
      });
      this.elChapterStrip.appendChild(btn);
    }

    // 自由实验台 + 生活化学页签
    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.id = 'sandbox-tab-btn';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = `${SANDBOX_MODE.icon} ${SANDBOX_MODE.title} · 生活化学`;
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(this.sandboxBench);
    });
    this.elChapterStrip.appendChild(sbBtn);

    // 二级条：关卡选择或沙盒 + 2 个生活化学预设
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const bench of SANDBOX_MODE.benches) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${this.sandboxBench === bench.id ? ' active' : ''}`;
        pill.dataset.bench = bench.id;
        pill.innerHTML = `<span class="lv-num">${bench.icon} ${bench.name}</span><span class="lv-stars">自由 S 曲线探索</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.enterSandbox(bench.id);
        });
        this.elLevelStrip.appendChild(pill);
      }
      for (const preset of SANDBOX_MODE.lifePresets) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill life-pill${this.sandboxBench === preset.id ? ' active' : ''}`;
        pill.dataset.bench = preset.id;
        pill.innerHTML = `<span class="lv-num">${preset.icon} ${preset.shortName}</span><span class="lv-stars">${preset.badge} · pH ${preset.targetMin}–${preset.targetMax}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.enterLifeScenario(preset.id);
        });
        this.elLevelStrip.appendChild(pill);
      }
    } else {
      const chLevels = LEVELS.filter((lv) => lv.chapter === curChapter);
      for (const lv of chLevels) {
        const idx = LEVELS.findIndex((item) => item.id === lv.id);
        const stars = this.progress[lv.id] || 0;
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
        pill.dataset.levelId = String(lv.id);
        pill.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title}</span><span class="lv-stars">${starStr}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(idx);
        });
        this.elLevelStrip.appendChild(pill);
      }
    }
  }

  buildDynamicControls() {
    const lv = this.getCurrentLevel();

    this.elCtrlSandboxSol.hidden = true;
    this.elCtrlIndicators.hidden = true;
    this.elCtrlTubes.hidden = true;
    this.elCtrlReagents.hidden = true;
    this.elCtrlClassify.hidden = true;
    this.elCtrlCo2.hidden = true;
    this.elCtrlChoice.hidden = true;
    this.elLifeBanner.hidden = true;
    this.elAutoTitrateRow.hidden = true;

    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elPanelTitle.textContent = this.isLifeScenario()
      ? `${LIFE_SCENARIOS[this.sandboxBench].icon} 生活化学探究台`
      : (this.isSandbox ? '🧪 自由滴定控制台' : '🎛️ 化学实验操作台');

    if (this.isSandbox) {
      if (this.isLifeScenario()) {
        const cfg = LIFE_SCENARIOS[this.sandboxBench];
        this.elQuestion.textContent = cfg.subtitle;
        this.elLevelTag.textContent = cfg.shortName;
        this.elLevelTag.classList.add('sandbox');
        this.elLifeBanner.hidden = false;
        this.elCtrlIndicators.hidden = false;
        this.elCtrlReagents.hidden = false;
        this.elAutoTitrateRow.hidden = false;
        this.buildIndicatorButtons(['cabbage', 'litmus', 'phenolphthalein']);
        this.buildReagentButtons(cfg.reagents);
        return;
      }

      this.elQuestion.textContent = SANDBOX_MODE.subtitle;
      this.elLevelTag.textContent = '自由实验台';
      this.elLevelTag.classList.add('sandbox');

      if (this.sandboxBench === 'ph') {
        this.elCtrlSandboxSol.hidden = false;
        this.elCtrlIndicators.hidden = false;
        this.elCtrlReagents.hidden = false;
        this.elAutoTitrateRow.hidden = false;
        this.buildSandboxSolutionGrid();
        this.buildIndicatorButtons(SANDBOX_MODE.benches[0].indicators);
        this.buildReagentButtons(SANDBOX_MODE.benches[0].reagents);
      } else {
        this.elCtrlCo2.hidden = false;
        this.elCo2ApparatusRow.hidden = false;
        this.elCo2TrialLog.hidden = true;
        this.elSodaSlider.max = '6';
        this.elVinegarSlider.max = '120';
      }
      return;
    }

    // 闯关模式
    this.elQuestion.textContent = lv.question;
    this.elLevelTag.textContent = `第 ${lv.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.remove('sandbox');

    const controls = lv.controls || [];

    if (controls.includes('indicators') && Array.isArray(lv.availableIndicators)) {
      this.elCtrlIndicators.hidden = false;
      this.buildIndicatorButtons(lv.availableIndicators);
    }

    if (controls.includes('tubes')) {
      this.elCtrlTubes.hidden = false;
      this.buildTubeButtons();
    }

    if (controls.includes('reagents') && Array.isArray(lv.availableReagents)) {
      this.elCtrlReagents.hidden = false;
      this.buildReagentButtons(lv.availableReagents);
    }

    if (controls.includes('classify') && Array.isArray(lv.classifyTargets)) {
      this.elCtrlClassify.hidden = false;
      this.buildClassifyRows(lv.classifyTargets);
    }

    if (lv.mode === 'co2') {
      this.elCtrlCo2.hidden = false;
      this.elCo2ApparatusRow.hidden = true;
      this.elPourBtn.hidden = !controls.includes('pour');
      this.elCo2TrialLog.hidden = lv.scene !== 'control';
      this.elSodaSlider.max = '5';
      this.elVinegarSlider.max = '100';
    }

    if (controls.includes('choice') && Array.isArray(lv.choices)) {
      this.elCtrlChoice.hidden = false;
      this.buildChoiceButtons(lv.choices);
    }
  }

  buildSandboxSolutionGrid() {
    this.elSandboxSolGrid.innerHTML = '';
    for (const solId of SANDBOX_MODE.benches[0].solutions) {
      const sol = SOLUTIONS[solId];
      if (!sol) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sol-btn';
      btn.dataset.solution = solId;
      btn.textContent = `${sol.icon} ${sol.shortName}`;
      btn.addEventListener('click', () => {
        this.stopAutoTitrate();
        sound.playGlassClink();
        this.lab.solutionId = solId;
        this.lab.ph = sol.ph;
        this.lab.initialPH = sol.ph;
        this.lab.dropsAdded = { vinegar: 0, lemon: 0, bakingSoda: 0, limewater: 0, water: 0 };
        this.activeReagentId = sol.ph < 7 ? 'limewater' : 'vinegar';
        this.morphBeakerColor();
        this.spawnSwirl(340, 235, getIndicatorColor(this.lab.indicator, this.lab.ph).hex);
        this.resetTitrationCurveData();
        this.syncIonParticles(sol.ph, false);
        this.syncUI();
        this.updateSandboxDiscoveryCard();
      });
      this.elSandboxSolGrid.appendChild(btn);
    }
  }

  buildIndicatorButtons(indicatorIds) {
    this.elIndicatorBtns.innerHTML = '';
    this.elIndicatorBtns.className = `seg-group ${indicatorIds.length === 2 ? 'two' : 'three'}`;
    for (const id of indicatorIds) {
      const ind = INDICATORS[id];
      if (!ind) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.indicator = id;
      btn.textContent = `${ind.icon} ${ind.shortName}`;
      btn.addEventListener('click', () => this.selectIndicator(id));
      this.elIndicatorBtns.appendChild(btn);
    }
  }

  buildTubeButtons() {
    this.elTubeBtns.innerHTML = '';
    const tubes = this.lab.tubes || [];
    this.elTubeBtns.className = `seg-group ${tubes.length === 2 ? 'two' : 'three'}`;
    for (const tid of tubes) {
      const sol = SOLUTIONS[tid];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.tube = tid;
      btn.textContent = `${sol?.icon || '🧪'} ${sol?.shortName || tid}`;
      btn.addEventListener('click', () => this.selectTube(tid));
      this.elTubeBtns.appendChild(btn);
    }
  }

  buildReagentButtons(reagentIds) {
    this.elReagentBtns.innerHTML = '';
    for (const id of reagentIds) {
      const r = REAGENTS[id];
      if (!r) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `reagent-btn ${r.type}`;
      btn.dataset.reagent = id;
      const typeLabel = r.type === 'base' ? '碱性滴液 ↑pH' : (r.type === 'acid' ? '酸性滴液 ↓pH' : '中性稀释');
      const unitLabel = id === 'antacid' ? '+1 粒' : '+1 滴';
      btn.innerHTML = `<span>${r.icon} ${unitLabel}${r.name}</span><span class="reagent-sub">${typeLabel} · <b data-count="${id}">0</b> 滴</span>`;
      btn.addEventListener('click', () => {
        this.activeReagentId = id;
        this.dripReagent(id, 1);
      });
      this.elReagentBtns.appendChild(btn);
    }
  }

  buildClassifyRows(targets) {
    this.elClassifyRows.innerHTML = '';
    const opts = [
      { id: 'acid', label: '🍋 酸性' },
      { id: 'neutral', label: '💧 中性' },
      { id: 'base', label: '🧼 碱性' },
    ];
    for (const tid of targets) {
      const row = document.createElement('div');
      row.className = 'classify-row';
      const name = document.createElement('span');
      name.className = 'classify-name';
      name.textContent = `${SOLUTIONS[tid]?.name || tid}：`;
      const btnWrap = document.createElement('div');
      btnWrap.className = 'classify-btns';
      for (const opt of opts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `cls-btn ${opt.id}`;
        b.dataset.target = tid;
        b.dataset.cls = opt.id;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          sound.playClick();
          if (!this.lab.guesses) this.lab.guesses = {};
          this.lab.guesses[tid] = opt.id;
          this.syncUI();
        });
        btnWrap.appendChild(b);
      }
      row.appendChild(name);
      row.appendChild(btnWrap);
      this.elClassifyRows.appendChild(row);
    }
  }

  buildChoiceButtons(choices) {
    this.elChoiceList.innerHTML = '';
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.dataset.choice = ch.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.selectedChoice = ch.id;
        this.syncUI();
      });
      this.elChoiceList.appendChild(btn);
    }
  }

  // ==================== 实验动作处理 ====================

  selectTube(tubeId) {
    if (!this.lab.tubes || !this.lab.tubes.includes(tubeId)) return;
    this.lab.activeTube = tubeId;
    const idx = this.lab.tubes.indexOf(tubeId);
    const centers = this.getTubeCenters(this.lab.tubes.length);
    this.dropper.targetX = centers[idx] || 340;
    sound.playGlassClink();
    this.syncIonParticles(this.getLiveReferencePH(), false);
    this.syncUI();
  }

  selectIndicator(indicatorId) {
    if (!INDICATORS[indicatorId]) return;
    this.lab.indicator = indicatorId;
    sound.playClick();
    if (this.lab.mode === 'neutralize') {
      this.morphBeakerColor();
    } else if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes) && indicatorId !== 'litmus') {
      for (const tid of this.lab.tubes) {
        const sol = SOLUTIONS[tid];
        const used = this.lab.tested?.[tid] || [];
        const targetHex = used.includes(indicatorId) && sol
          ? getIndicatorColor(indicatorId, sol.ph).hex
          : (sol?.baseHex || '#e2e8f0');
        const prev = this.getDisplayedTubeHex(tid);
        this.tubeColorMix[tid] = { fromHex: prev, toHex: targetHex, t: this.reducedMotion ? 1 : 0 };
      }
    }
    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  triggerIndicatorDrip() {
    if (this.lab.mode !== 'indicator') return;
    const tid = this.lab.activeTube;
    const indId = this.lab.indicator || 'cabbage';
    const sol = SOLUTIONS[tid];
    if (!sol) return;

    const idx = this.lab.tubes.indexOf(tid);
    const centers = this.getTubeCenters(this.lab.tubes.length);
    const tubeX = centers[idx] || 340;
    this.dropper.targetX = tubeX;
    this.dropper.x = tubeX;
    this.dropper.squeeze = 1;

    const resultColor = getIndicatorColor(indId, sol.ph);

    if (!this.lab.tested) this.lab.tested = {};
    if (!Array.isArray(this.lab.tested[tid])) this.lab.tested[tid] = [];
    if (!this.lab.tested[tid].includes(indId)) {
      this.lab.tested[tid].push(indId);
    }

    if (indId === 'litmus') {
      sound.playDrip();
      this.litmusDip = { tubeId: tid, progress: 0.01, targetHex: resultColor.hex };
      this.spawnSwirl(tubeX, 240, resultColor.hex);
    } else {
      sound.playDrip();
      const prevHex = this.getDisplayedTubeHex(tid);
      const dropHex = INDICATORS[indId]?.dropHex || '#7e22ce';
      if (this.reducedMotion) {
        this.tubeColorMix[tid] = { fromHex: resultColor.hex, toHex: resultColor.hex, t: 1 };
      } else {
        this.dropper.drops.push({
          x: tubeX,
          y: 128,
          targetY: 215,
          color: dropHex,
          onHit: () => {
            this.tubeColorMix[tid] = { fromHex: prevHex, toHex: resultColor.hex, t: 0 };
            this.spawnSwirl(tubeX, 232, resultColor.hex);
          },
        });
      }
    }

    // 在非神秘关卡里将测过的试管记录到图表供观察
    if (!this.isMysteryHidden()) {
      this.pushTitrationPoint(idx + 1, sol.ph);
    }

    const indName = INDICATORS[indId]?.name || indId;
    this.setFeedback(`${sol.name} 遇到 ${indName} 呈现出【${resultColor.colorName}】！`, '');
    this.syncUI();
  }

  startAutoTitrate() {
    if (!this.isSandbox || this.lab.mode !== 'neutralize') return;
    if (this.timeCtrl?.getState().paused) this.timeCtrl.setPaused(false);
    this.autoTitrating = true;
    this.autoTitrateTimer = 0.05;
    this.elAutoTitrateBtn.classList.add('running');
    this.elAutoTitrateBtn.textContent = '⏹ 停止自动滴定';
  }

  stopAutoTitrate() {
    this.autoTitrating = false;
    this.autoTitrateTimer = 0;
    if (this.elAutoTitrateBtn) {
      this.elAutoTitrateBtn.classList.remove('running');
      this.elAutoTitrateBtn.textContent = '▶ 自动滴定 S 曲线';
    }
  }

  dripReagent(reagentId, amount = 1, originPos = null) {
    if (this.lab.mode !== 'neutralize') return;
    const reagent = REAGENTS[reagentId];
    if (!reagent) return;

    this.activeReagentId = reagentId;
    const stepAmt = Math.max(0.25, Number(amount) || 1);
    const prevPH = normalizePrecisePH(this.lab.ph);

    if (!this.lab.dropsAdded) this.lab.dropsAdded = {};
    this.lab.dropsAdded[reagentId] = Math.round(((Number(this.lab.dropsAdded[reagentId]) || 0) + stepAmt) * 100) / 100;

    let nextPH;
    if (this.lab.useTitrationModel) {
      const titration = computeTitrationStep({
        initialPH: this.lab.initialPH ?? SOLUTIONS[this.lab.solutionId]?.ph ?? 7.0,
        solutionId: this.lab.solutionId || '',
        dropsAdded: this.lab.dropsAdded,
      });
      nextPH = titration.ph;
    } else {
      nextPH = mixSolutionPH(prevPH, reagentId, stepAmt);
    }

    this.lab.ph = nextPH;
    const totalDrops = this.getTotalDrops();
    this.pushTitrationPoint(totalDrops, nextPH);
    this.syncIonParticles(nextPH, true);

    if (reagentId === 'antacid' || (this.sandboxBench === 'antacid' && reagent.type === 'base')) {
      sound.playEffervescence();
      this.spawnEffervescence(10);
    } else {
      sound.playDrip();
    }

    if (reagentId === 'acidRain') {
      this.spawnAcidRainShower();
    }

    const dropX = originPos?.x ?? 340;
    const dropY = originPos?.y ?? 122;
    this.dropper.targetX = 340;
    this.dropper.targetY = 76;
    this.dropper.squeeze = 1;

    const nextColor = getIndicatorColor(this.lab.indicator || 'cabbage', clamp(nextPH, 1, 14));
    if (this.reducedMotion) {
      this.beakerDisplayHex = nextColor.hex;
      this.beakerTargetHex = nextColor.hex;
      this.beakerColorT = 1;
    } else {
      this.dropper.drops.push({
        x: dropX,
        y: dropY,
        targetY: 206,
        color: reagent.hex,
        onHit: () => {
          this.morphBeakerColor();
          this.spawnSwirl(dropX, 224, nextColor.hex);
        },
      });
    }

    // 实时反馈与 POE 揭示
    if (this.isLifeScenario()) {
      const evalRes = evaluateLifeScenario(this.sandboxBench, nextPH, this.lab.dropsAdded);
      this.setFeedback(evalRes.feedback, evalRes.status === 'optimal' ? 'ok' : (evalRes.status === 'tooBase' ? 'warn' : ''));
      if (evalRes.status === 'optimal') {
        this.revealPOE(this.sandboxBench === 'antacid' ? 'life-antacid' : 'life-acidRain');
      }
    } else {
      const cls = classifyPH(nextPH);
      if (cls === 'neutral') {
        this.setFeedback(`滴入 ${reagent.name} 后，溶液达 pH ${nextPH.toFixed(2)}（${nextColor.colorName}），已进入温和中性区！`, 'ok');
        if (this.isSandbox) this.revealPOE('sandbox-ph');
      } else if (cls === 'acid') {
        this.setFeedback(`已滴入 ${reagent.name}，当前 pH ${nextPH.toFixed(2)}（${nextColor.colorName} · ${classifyDetailedPH(nextPH).label}）。`, '');
      } else {
        this.setFeedback(`已滴入 ${reagent.name}，当前 pH ${nextPH.toFixed(2)}（${nextColor.colorName} · ${classifyDetailedPH(nextPH).label}）。`, '');
        if (this.isSandbox && prevPH < 6.5 && nextPH > 7.5) this.revealPOE('sandbox-ph');
      }
    }

    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  morphBeakerColor() {
    const curHex = this.getDisplayedBeakerHex();
    const target = getIndicatorColor(this.lab.indicator || 'cabbage', clamp(this.lab.ph, 1, 14)).hex;
    this.beakerDisplayHex = curHex;
    this.beakerTargetHex = target;
    this.beakerColorT = this.reducedMotion ? 1 : 0;
  }

  invalidateCO2Trigger() {
    this.lab.reactTriggered = false;
    this.lab.poured = false;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.smokes = [];
  }

  triggerCO2Reaction() {
    if (this.lab.mode !== 'co2') return;
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });

    this.lab.reactTriggered = true;
    this.lab.poured = false;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.smokes = [];

    if (!this.lab.observed) this.lab.observed = {};
    if (spoons > 0 && vinegar === 0) this.lab.observed.sodaOnly = true;
    if (spoons === 0 && vinegar > 0) this.lab.observed.vinegarOnly = true;
    if (spoons > 0 && vinegar > 0) this.lab.observed.both = true;

    this.targetBalloonRatio = rx.balloonRadiusRatio;

    // 写入 CO2 产量柱/曲线点
    this.co2TrialHistory.push({ x: this.co2TrialHistory.length + 1, y: rx.co2VolumeMl });
    const maxX = Math.max(6, this.co2TrialHistory.length + 1);
    this.titrationChart?.setBounds([0, maxX], [0, 900]);
    this.titrationChart?.setSeriesData('ph', this.co2TrialHistory);

    if (rx.hasReaction) {
      this.co2FizzTimer = 3.2;
      sound.playFizz(rx.fizzIntensity);
      if (this.getActiveScene() === 'balloon') {
        sound.playBalloonSqueak(rx.balloonRadiusRatio);
      }
      let extra = '';
      if (rx.limitingReagent === 'bakingSoda') {
        extra = '（小苏打先反应完啦，瓶里还有多余的白醋）';
      } else if (rx.limitingReagent === 'vinegar') {
        extra = '（白醋先反应完啦，瓶底还留有小苏打）';
      } else if (this.isSandbox && rx.limitingReagent === 'balanced') {
        this.revealPOE('sandbox-co2');
      }
      this.setFeedback(`咕嘟咕嘟！反应产生了约 ${rx.co2VolumeMl} mL 二氧化碳气体！${extra}`, 'ok');
    } else if (spoons === 0 && vinegar === 0) {
      sound.playWrong();
      this.setFeedback('锥形瓶还是空的呢！先加入小苏打或白醋再启动反应吧。', 'warn');
    } else {
      sound.playGlassClink();
      const onlyWhat = spoons > 0 ? '只有小苏打粉末' : '只有白醋液体';
      this.setFeedback(`观察记录：${onlyWhat}，瓶内静悄悄的，完全没有产生气泡！`, 'warn');
    }

    this.syncIonParticles(this.getCO2FlaskPH(), true);
    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  triggerCO2Pour() {
    if (this.lab.mode !== 'co2') return;
    if (!this.lab.reactTriggered) {
      this.triggerCO2Reaction();
    }
    const rx = computeCO2Reaction({
      bakingSodaSpoons: this.lab.bakingSodaSpoons,
      vinegarMl: this.lab.vinegarMl,
    });
    if (!rx.hasReaction) {
      sound.playWrong();
      this.setFeedback('瓶里还没有二氧化碳气体可以倒出哦！先混合小苏打和白醋并启动反应吧！', 'warn');
      return;
    }

    this.lab.poured = true;
    this.pourProgress = this.reducedMotion ? 1 : 0.02;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.bubbles = [];
    this.smokes = [];

    if (this.reducedMotion) {
      if (rx.extinguishedLowCandle) {
        sound.playCandlePuff();
        this.lowExtinguishedPlayed = true;
      }
      if (rx.extinguishedHighCandle) {
        this.highExtinguishedPlayed = true;
      }
    } else {
      sound.playFizz(0.4);
    }

    if (rx.extinguishedLowCandle && rx.extinguishedHighCandle) {
      this.setFeedback('二氧化碳顺着杯壁沉到杯底：矮蜡烛先熄灭，随后气体升高，高蜡烛也熄灭啦！', 'ok');
    } else if (rx.extinguishedLowCandle) {
      this.setFeedback('少量二氧化碳沉在烧杯底部，只熄灭了底层的矮蜡烛，上方的高蜡烛继续明亮燃烧！', 'ok');
    } else {
      this.setFeedback('二氧化碳量太少，两支蜡烛都还在燃烧！', 'warn');
    }

    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  // ==================== 验证、提示、重置 ====================

  handleSubmit() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, lv);

    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(lv.id, stars);
      this.revealPOE(lv.id);
      this.renderNavigation();
      this.syncUI();

      sound.playWin();
      this.setFeedback(`${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

      this.elScienceTitle.textContent = lv.scienceCard.title;
      this.elScienceBody.textContent = lv.scienceCard.body;
      this.elScienceFormula.textContent = lv.scienceCard.formula;
      this.elNextBtn.hidden = false;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '🧪 进入自由实验台';
      this.elScienceCard.hidden = false;
      sound.speak('win', `${lv.winMessage} ${lv.scienceCard.title}`);
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(res.feedback, 'err');
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback(`💡 科学提示：${lv.hint}`, 'warn');
    sound.speak('hint', lv.hint);
  }

  handleReset() {
    this.stopAutoTitrate();
    sound.playClick();
    if (this.isSandbox) {
      if (this.isLifeScenario()) {
        this.enterLifeScenario(this.sandboxBench);
      } else {
        this.enterSandbox(this.sandboxBench);
      }
    } else {
      this.loadLevel(this.levelIdx);
    }
  }

  setFeedback(text, kind) {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  updateSandboxDiscoveryCard() {
    if (!this.isSandbox) return;
    this.elScienceCard.hidden = false;
    this.elNextBtn.hidden = true;

    if (this.isLifeScenario()) {
      const cfg = LIFE_SCENARIOS[this.sandboxBench];
      this.elScienceTitle.textContent = `${cfg.icon} ${cfg.scienceTitle}`;
      this.elScienceBody.textContent = cfg.scienceBody;
      this.elScienceFormula.textContent = cfg.scienceFormula;
      return;
    }

    if (this.sandboxBench === 'ph') {
      const ph = normalizePrecisePH(this.lab.ph);
      const det = classifyDetailedPH(ph);
      const ind = INDICATORS[this.lab.indicator || 'cabbage'];
      const col = getIndicatorColor(ind.id, clamp(ph, 1, 14));
      const ions = computeIonCounts(ph);
      this.elScienceTitle.textContent = `实时滴定观察：${det.label}（pH ${ph.toFixed(2)}）`;
      this.elScienceBody.textContent = `指示剂「${ind.name}」呈【${col.colorName}】，溶液中 [H⁺] = ${ions.hConcText}、[OH⁻] = ${ions.ohConcText}（${ions.ratioText}）。`;
      this.elScienceFormula.textContent = `${SOLUTIONS[this.lab.solutionId]?.name || '混合溶液'} + ${ind.name} → ${col.colorName}（pH ${ph.toFixed(2)}）`;
    } else {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });
      this.elScienceTitle.textContent = `实时反应分析：CO₂ 产量 ${rx.co2VolumeMl} mL`;
      if (!rx.hasReaction) {
        this.elScienceBody.textContent = '小苏打和白醋必须同时存在才会发生化学反应。试试把两种原料都调大于零，再点击“启动反应”！';
        this.elScienceFormula.textContent = '单种原料不会产生 CO₂ 气泡';
      } else {
        const limitText = rx.limitingReagent === 'balanced'
          ? '小苏打与白醋配比刚好完全反应！'
          : (rx.limitingReagent === 'bakingSoda' ? '小苏打先反应完了（增加小苏打可产更多气体）' : '白醋先反应完了（增加白醋可产更多气体）');
        this.elScienceBody.textContent = `${limitText} 气球充气度 ${Math.round(rx.balloonRadiusRatio * 100)}%；阶梯蜡烛：${rx.extinguishedHighCandle ? '矮蜡烛先灭，高蜡烛后灭！' : (rx.extinguishedLowCandle ? '仅底层矮蜡烛熄灭，高蜡烛继续燃烧！' : '气量不足以熄灭蜡烛')}`;
        this.elScienceFormula.textContent = 'NaHCO₃（小苏打） + 醋酸（白醋） ──▶ CO₂↑（比空气重、不支持燃烧）';
      }
    }
  }

  // ==================== UI 与 OLED 仪表同步 ====================

  syncUI() {
    const lv = this.getCurrentLevel();
    const mysteryHidden = this.isMysteryHidden();

    // 自由沙盒初始液体按钮高亮
    if (this.isSandbox && this.sandboxBench === 'ph') {
      const sol = SOLUTIONS[this.lab.solutionId];
      this.elSandboxSolVal.textContent = sol ? `${sol.icon} ${sol.name}` : '混合液';
      this.elSandboxSolGrid.querySelectorAll('.sol-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.solution === this.lab.solutionId);
      });
    }

    // 指示剂按钮高亮
    const curInd = INDICATORS[this.lab.indicator || 'cabbage'];
    if (!this.elCtrlIndicators.hidden && curInd) {
      this.elIndicatorVal.textContent = `${curInd.icon} ${curInd.name}`;
      this.elIndicatorDesc.textContent = curInd.desc;
      this.elIndicatorBtns.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.indicator === curInd.id);
      });
    }

    // 试管按钮与检验进度
    if (this.lab.mode === 'indicator') {
      const tubes = this.lab.tubes || [];
      const tested = this.lab.tested || {};
      const testedCount = tubes.filter((t) => Array.isArray(tested[t]) && tested[t].length > 0).length;
      this.elTubeProgress.textContent = `已检 ${testedCount} / ${tubes.length}`;

      this.elTubeBtns.querySelectorAll('.seg-btn').forEach((btn) => {
        const tid = btn.dataset.tube;
        const count = Array.isArray(tested[tid]) ? tested[tid].length : 0;
        btn.classList.toggle('active', tid === this.lab.activeTube);
        btn.classList.toggle('tested-ok', count > 0);
        const sol = SOLUTIONS[tid];
        btn.textContent = `${sol?.icon || '🧪'} ${sol?.shortName || tid}${count > 0 ? ' ✓' : ''}`;
      });

      const activeSol = SOLUTIONS[this.lab.activeTube];
      if (curInd?.id === 'litmus') {
        this.elDripBtn.textContent = `🧻 用石蕊试纸蘸取「${activeSol?.shortName || ''}」`;
      } else {
        this.elDripBtn.textContent = `💧 向「${activeSol?.shortName || ''}」滴入${curInd?.name || '指示剂'}`;
      }
    }

    // 酸碱中和试剂计数
    if (this.lab.mode === 'neutralize') {
      const drops = this.lab.dropsAdded || {};
      const total = this.getTotalDrops();
      this.elDropCountVal.textContent = `已滴 ${total} 滴`;
      this.elReagentBtns.querySelectorAll('.reagent-btn').forEach((btn) => {
        btn.classList.toggle('selected-bottle', btn.dataset.reagent === this.activeReagentId);
      });
      this.elReagentBtns.querySelectorAll('[data-count]').forEach((el) => {
        const rid = el.dataset.count;
        el.textContent = String(drops[rid] || 0);
      });
      if (this.elHalfDropBtn) {
        const rShort = REAGENTS[this.activeReagentId]?.shortName || '当前试剂';
        this.elHalfDropBtn.textContent = `💧 +0.5 滴${rShort}`;
      }
    }

    // 生活化学目标条更新
    if (this.isLifeScenario()) {
      const cfg = LIFE_SCENARIOS[this.sandboxBench];
      const ph = normalizePrecisePH(this.lab.ph);
      const evalRes = evaluateLifeScenario(this.sandboxBench, ph, this.lab.dropsAdded);
      this.elLifeTitle.textContent = `${cfg.icon} ${cfg.name}`;
      this.elLifeRange.textContent = `目标 pH ${cfg.targetMin}–${cfg.targetMax}`;
      this.elLifeZone.style.left = `${(cfg.targetMin / 14) * 100}%`;
      this.elLifeZone.style.width = `${((cfg.targetMax - cfg.targetMin) / 14) * 100}%`;
      this.elLifeNeedle.style.left = `${clamp((ph / 14) * 100, 1, 99)}%`;
      this.elLifeStatus.textContent = `${evalRes.label}（当前 pH ${ph.toFixed(2)}）`;
      this.elLifeBanner.className = `life-banner${evalRes.status === 'optimal' ? ' optimal' : (evalRes.status === 'tooBase' ? ' warn' : '')}`;
    }

    // Tab 3 生活启动卡片高亮
    document.querySelectorAll('[data-launch-preset]').forEach((btn) => {
      const active = this.isSandbox && btn.dataset.launchPreset === this.sandboxBench;
      btn.classList.toggle('active', active);
    });

    // 神秘液体分类按钮高亮
    if (!this.elCtrlClassify.hidden) {
      const guesses = this.lab.guesses || {};
      this.elClassifyRows.querySelectorAll('.cls-btn').forEach((btn) => {
        const t = btn.dataset.target;
        const c = btn.dataset.cls;
        btn.classList.toggle('active', guesses[t] === c);
      });
    }

    // CO2 控件状态
    if (this.lab.mode === 'co2') {
      const spoons = Number(this.lab.bakingSodaSpoons) || 0;
      const vinegar = Number(this.lab.vinegarMl) || 0;
      this.elSodaSlider.value = String(spoons);
      this.elSodaVal.textContent = `${spoons} 勺`;
      this.elVinegarSlider.value = String(vinegar);
      this.elVinegarVal.textContent = `${vinegar} mL`;

      if (this.isSandbox) {
        const isCandles = this.lab.apparatus === 'candles';
        this.elPourBtn.hidden = !isCandles;
        this.elCo2ApparatusRow.querySelectorAll('[data-apparatus]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.apparatus === this.lab.apparatus);
        });
      }

      if (!this.elCo2TrialLog.hidden) {
        const obs = this.lab.observed || {};
        const singleDone = Boolean(obs.sodaOnly || obs.vinegarOnly);
        const bothDone = Boolean(obs.both);
        this.elTrialSinglePill.textContent = singleDone ? '✅ 单种原料对照（无气泡）' : '⬜ 单种原料对照';
        this.elTrialSinglePill.classList.toggle('done', singleDone);
        this.elTrialBothPill.textContent = bothDone ? '✅ 两者混合对照（剧烈冒泡）' : '⬜ 小苏打+白醋混合';
        this.elTrialBothPill.classList.toggle('done', bothDone);
      }
    }

    // 科学结论选择题高亮
    if (!this.elCtrlChoice.hidden) {
      this.elChoiceList.querySelectorAll('.choice-btn').forEach((btn) => {
        const active = btn.dataset.choice === this.lab.selectedChoice;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }

    this.syncOLEDTelemetry(mysteryHidden);
    this.syncStageBadges(lv, mysteryHidden);
    this.phProbe?.refresh();
  }

  syncOLEDTelemetry(mysteryHidden) {
    if (this.lab.mode === 'co2') {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });
      const activeVol = this.lab.reactTriggered ? rx.co2VolumeMl : 0;
      const flaskPH = this.getCO2FlaskPH();
      this.elTelePhLabel.textContent = '锥形瓶液 pH';
      this.elTelePhVal.textContent = flaskPH.toFixed(2);
      this.elTelePhVal.className = 'tele-v amber';

      this.elTeleIonLabel.textContent = 'CO₂ 实时产量';
      this.elTeleIonVal.textContent = `${activeVol} mL`;
      this.elTeleIonVal.className = 'tele-v cyan';

      this.elTeleSwatchLabel.textContent = '气球/泡沫强度';
      this.elTeleSwatchDot.style.background = activeVol > 0 ? '#38bdf8' : '#64748b';
      this.elTeleSwatchText.textContent = activeVol > 0 ? `剧烈 ${Math.round(rx.fizzIntensity * 100)}%` : '静置待命';

      this.elTeleStateLabel.textContent = '化学计量状态';
      this.elTeleStateVal.textContent = !this.lab.reactTriggered
        ? '未启动'
        : (rx.limitingReagent === 'balanced' ? '配比均衡 ✓' : (rx.limitingReagent === 'bakingSoda' ? '小苏打限量' : '白醋限量'));
      this.elTeleStateVal.className = 'tele-v orange';
      this.syncGuideIonPanel(flaskPH, false);
      return;
    }

    const livePH = this.getLiveReferencePH();
    const indId = this.lab.indicator || 'cabbage';
    const col = getIndicatorColor(indId, clamp(livePH, 1, 14));
    const det = classifyDetailedPH(livePH);
    const ions = computeIonCounts(livePH);
    const mask = mysteryHidden && this.lab.mode === 'indicator';

    this.elTelePhLabel.textContent = '数字 pH 计';
    this.elTeleIonLabel.textContent = '[H⁺] / [OH⁻] 比例';
    this.elTeleSwatchLabel.textContent = `显色条 · ${INDICATORS[indId]?.shortName || ''}`;
    this.elTeleStateLabel.textContent = '溶液酸碱度';

    if (mask) {
      const used = this.lab.tested?.[this.lab.activeTube] || [];
      const testedCur = used.includes(indId);
      this.elTelePhVal.textContent = '??.??';
      this.elTelePhVal.className = 'tele-v purple';
      this.elTeleIonVal.textContent = '用电极或指示剂测';
      this.elTeleIonVal.className = 'tele-v blue';
      this.elTeleSwatchDot.style.background = testedCur ? col.hex : '#94a3b8';
      this.elTeleSwatchText.textContent = testedCur ? col.colorName : '待滴检验';
      this.elTeleStateVal.textContent = '神秘待解密';
      this.elTeleStateVal.className = 'tele-v amber';
      this.syncGuideIonPanel(7.0, true);
      return;
    }

    this.elTelePhVal.textContent = livePH.toFixed(2);
    this.elTelePhVal.className = `tele-v ${det.group === 'acid' ? 'red' : (det.group === 'base' ? 'teal' : 'blue')}`;

    this.elTeleIonVal.textContent = ions.ratioText;
    this.elTeleIonVal.className = `tele-v ${ions.dominantIon === 'H+' ? 'red' : (ions.dominantIon === 'OH-' ? 'cyan' : 'purple')}`;

    this.elTeleSwatchDot.style.background = col.hex;
    this.elTeleSwatchText.textContent = col.colorName;

    if (this.lab.mode === 'neutralize') {
      this.elTeleStateVal.textContent = `${det.label} · ${this.getTotalDrops()} 滴`;
    } else {
      this.elTeleStateVal.textContent = `${det.label} · ${SOLUTIONS[this.lab.activeTube]?.shortName || ''}`;
    }
    this.elTeleStateVal.className = `tele-v ${det.group === 'acid' ? 'orange' : (det.group === 'base' ? 'green' : 'blue')}`;

    this.syncGuideIonPanel(livePH, false);
  }

  syncGuideIonPanel(ph, masked) {
    if (!this.elGuideIonBadge) return;
    if (masked) {
      this.elGuideIonBadge.textContent = '神秘液待测';
      this.elGuideHConc.textContent = '?.?×10⁻? M';
      this.elGuideOHConc.textContent = '?.?×10⁻? M';
      this.elGuideBarH.style.width = '33%';
      this.elGuideBarH2O.style.width = '34%';
      this.elGuideBarOH.style.width = '33%';
      this.elGuideIonCaption.textContent = '开启「🔍 数字 pH 电极」或滴加指示剂即可揭示真实酸碱离子浓度！';
      return;
    }
    const ions = computeIonCounts(ph, 28);
    this.elGuideIonBadge.textContent = `pH ${ions.ph.toFixed(2)}`;
    this.elGuideHConc.textContent = ions.hConcText;
    this.elGuideOHConc.textContent = ions.ohConcText;
    this.elGuideBarH.style.width = `${(ions.hRatio * 100).toFixed(1)}%`;
    this.elGuideBarH2O.style.width = `${(ions.h2oRatio * 100).toFixed(1)}%`;
    this.elGuideBarOH.style.width = `${(ions.ohRatio * 100).toFixed(1)}%`;
    this.elGuideIonCaption.textContent = ions.dominantIon === 'H+'
      ? `酸性：红球 H⁺ (${ions.hCount}) 远多于蓝球 OH⁻ (${ions.ohCount})，${ions.ratioText}`
      : (ions.dominantIon === 'OH-'
        ? `碱性：蓝球 OH⁻ (${ions.ohCount}) 远多于红球 H⁺ (${ions.hCount})，${ions.ratioText}`
        : `中性平衡：H⁺ (${ions.hCount}) = OH⁻ (${ions.ohCount})，绝大多数结合成稳定水分子 H₂O (${ions.h2oCount})`);
  }

  syncStageBadges(lv, mysteryHidden) {
    if (this.lab.mode === 'indicator') {
      this.elCo2Badge.hidden = true;
      const tid = this.lab.activeTube;
      const sol = SOLUTIONS[tid];
      const used = this.lab.tested?.[tid] || [];
      const curInd = this.lab.indicator || 'cabbage';

      if (used.includes(curInd) && sol) {
        const col = getIndicatorColor(curInd, sol.ph);
        this.elColorBadge.textContent = `🎨 ${INDICATORS[curInd].shortName}显色：${col.colorName}`;
        if (!mysteryHidden) {
          const cls = classifyPH(sol.ph);
          this.elPhBadge.hidden = false;
          this.elPhBadge.className = `status-pill ph-${cls}`;
          this.elPhBadge.textContent = `⚗️ pH ${sol.ph.toFixed(2)} · ${classifyDetailedPH(sol.ph).label}`;
        } else {
          this.elPhBadge.hidden = true;
        }
      } else {
        this.elColorBadge.textContent = `🧪 当前选中：${sol?.shortName || ''}（待检验）`;
        this.elPhBadge.hidden = true;
      }
      this.elStageTip.textContent = this.phProbe?.isEnabled()
        ? '🔍 拖动数字 pH 电极探针进入任意试管测精确 pH'
        : '💡 点击试管或拖动顶部玻璃滴管到试管口即可滴加指示剂';
      return;
    }

    if (this.lab.mode === 'neutralize') {
      this.elCo2Badge.hidden = true;
      const ph = normalizePrecisePH(this.lab.ph);
      const cls = classifyPH(ph);
      const indId = this.lab.indicator || 'cabbage';
      const col = getIndicatorColor(indId, clamp(ph, 1, 14));
      this.elColorBadge.textContent = `🎨 ${INDICATORS[indId].shortName}：${col.colorName}`;
      this.elPhBadge.hidden = false;
      this.elPhBadge.className = `status-pill ph-${cls}`;
      this.elPhBadge.textContent = `⚗️ pH ${ph.toFixed(2)} · ${classifyDetailedPH(ph).label}`;
      this.elStageTip.textContent = this.phProbe?.isEnabled()
        ? '🔍 拖动数字 pH 电极进入烧杯或左下试剂瓶查看读数'
        : '💡 拖动顶部滴管到烧杯上方松手滴加，或点击左下试剂瓶换液';
      return;
    }

    // CO2 模式
    this.elPhBadge.hidden = true;
    const rx = computeCO2Reaction({
      bakingSodaSpoons: this.lab.bakingSodaSpoons,
      vinegarMl: this.lab.vinegarMl,
    });
    const activeVol = this.lab.reactTriggered ? rx.co2VolumeMl : 0;
    this.elCo2Badge.hidden = false;
    this.elCo2Badge.textContent = `💨 CO₂ 产量：${activeVol} mL`;

    const scene = this.getActiveScene();
    if (scene === 'candles') {
      const lowOut = this.lab.poured && rx.extinguishedLowCandle;
      const highOut = this.lab.poured && rx.extinguishedHighCandle;
      this.elColorBadge.textContent = `🕯️ 矮蜡烛：${lowOut ? '已熄灭' : '燃烧中'} ｜ 高蜡烛：${highOut ? '已熄灭' : '燃烧中'}`;
      this.elStageTip.textContent = '💡 先点“启动反应”产生 CO₂，再点“倾倒二氧化碳”观察熄灭顺序';
    } else if (scene === 'balloon') {
      const pct = this.lab.reactTriggered ? Math.round(rx.balloonRadiusRatio * 100) : 0;
      this.elColorBadge.textContent = `🎈 气球膨胀度：${pct}%`;
      this.elStageTip.textContent = '💡 搭配小苏打和白醋，点击“启动反应”吹起锥形瓶上的气球';
    } else {
      this.elColorBadge.textContent = this.lab.reactTriggered
        ? (rx.hasReaction ? '🫧 观察结果：剧烈冒泡！' : '🫧 观察结果：无气泡产生')
        : '🧪 待启动对照反应';
      this.elStageTip.textContent = '💡 先测单种原料，再测两者混合，做好对照实验记录';
    }
  }

  // ==================== 动效更新主循环 ====================

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const rawDt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const simDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (simDt > 0) {
        this.updateAnimations(simDt);
      }
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  spawnSwirl(x, y, color) {
    if (this.reducedMotion) return;
    this.swirls.push({ x, y, r: 5, maxR: 48, color, alpha: 0.78 });
    this.swirls.push({ x: x + 6, y: y + 10, r: 3, maxR: 34, color, alpha: 0.55 });
  }

  spawnEffervescence(count = 10) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      this.effervescenceBubbles.push({
        x: 340 + (Math.random() - 0.5) * 116,
        y: 324 - Math.random() * 28,
        r: 2 + Math.random() * 3.5,
        vy: -36 - Math.random() * 44,
        alpha: 0.85,
      });
    }
  }

  spawnAcidRainShower() {
    if (this.reducedMotion) return;
    for (let i = 0; i < 16; i++) {
      this.rainDrops.push({
        x: 518 + Math.random() * 96,
        y: 158 + Math.random() * 24,
        vy: 140 + Math.random() * 70,
        alpha: 0.85,
      });
    }
  }

  spawnSmoke(x, y) {
    for (let i = 0; i < 6; i++) {
      this.smokes.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y - i * 3,
        vx: (Math.random() - 0.5) * 14,
        vy: -20 - Math.random() * 18,
        r: 4 + Math.random() * 5,
        alpha: 0.72,
      });
    }
  }

  updateAnimations(dt) {
    const step = this.reducedMotion ? dt * 0.25 : dt;
    this.time += step;

    // 自动滴定 S 曲线定时器（仅自由沙盒与生活实验）
    if (this.autoTitrating && this.isSandbox && this.lab.mode === 'neutralize') {
      this.autoTitrateTimer -= dt;
      if (this.autoTitrateTimer <= 0) {
        const total = this.getTotalDrops();
        if (total >= 18) {
          this.stopAutoTitrate();
        } else {
          this.dripReagent(this.activeReagentId, 1);
          this.autoTitrateTimer = 0.42;
        }
      }
    }

    // 滴管平滑回位
    if (!this.dropper.dragging) {
      this.dropper.x += (this.dropper.targetX - this.dropper.x) * Math.min(1, dt * 10);
      this.dropper.y += (this.dropper.targetY - this.dropper.y) * Math.min(1, dt * 10);
    }
    if (this.dropper.squeeze > 0) {
      this.dropper.squeeze = Math.max(0, this.dropper.squeeze - dt * 3.5);
    }

    // 下落液滴
    for (let i = this.dropper.drops.length - 1; i >= 0; i--) {
      const d = this.dropper.drops[i];
      d.y += dt * 360;
      if (d.y >= d.targetY) {
        if (typeof d.onHit === 'function') d.onHit();
        this.dropper.drops.splice(i, 1);
      }
    }

    // 试管色彩扩散
    for (const mix of Object.values(this.tubeColorMix)) {
      if (mix.t < 1) {
        mix.t = Math.min(1, mix.t + dt * 2.4);
      }
    }
    if (this.beakerColorT < 1) {
      this.beakerColorT = Math.min(1, this.beakerColorT + dt * 2.6);
    }

    // 石蕊试纸蘸入动画
    if (this.litmusDip.progress > 0 && this.litmusDip.progress < 1) {
      this.litmusDip.progress = Math.min(1, this.litmusDip.progress + dt * 1.9);
    }

    // 颜色扩散波纹
    for (let i = this.swirls.length - 1; i >= 0; i--) {
      const sw = this.swirls[i];
      sw.r += dt * 62;
      sw.alpha -= dt * 1.1;
      if (sw.alpha <= 0 || sw.r >= sw.maxR) {
        this.swirls.splice(i, 1);
      }
    }

    // 抗酸泡腾微气泡
    for (let i = this.effervescenceBubbles.length - 1; i >= 0; i--) {
      const b = this.effervescenceBubbles[i];
      b.y += b.vy * dt;
      b.x += Math.sin(this.time * 8 + i) * 10 * dt;
      b.alpha -= dt * 0.6;
      if (b.alpha <= 0 || b.y < 198) {
        this.effervescenceBubbles.splice(i, 1);
      }
    }

    // 酸雨雨滴动画
    for (let i = this.rainDrops.length - 1; i >= 0; i--) {
      const rd = this.rainDrops[i];
      rd.y += rd.vy * dt;
      rd.alpha -= dt * 0.9;
      if (rd.alpha <= 0 || rd.y > 325) {
        this.rainDrops.splice(i, 1);
      }
    }

    // 微观离子布朗运动与碰撞闪光
    if (this.microIonEnabled) {
      for (const p of this.ionParticles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const dist = Math.hypot(p.x, p.y);
        if (dist > 0.84) {
          const nx = p.x / dist;
          const ny = p.y / dist;
          const dot = p.vx * nx + p.vy * ny;
          p.vx -= 2 * dot * nx;
          p.vy -= 2 * dot * ny;
          p.x = nx * 0.83;
          p.y = ny * 0.83;
        }
        if (p.glow > 0) p.glow = Math.max(0, p.glow - dt * 1.6);
      }
      for (let i = this.ionFlashes.length - 1; i >= 0; i--) {
        const f = this.ionFlashes[i];
        f.r += dt * 0.55;
        f.alpha -= dt * 1.6;
        if (f.alpha <= 0) this.ionFlashes.splice(i, 1);
      }
    }

    // CO2 气泡与气球弹性充气
    if (this.lab.mode === 'co2') {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });

      const targetB = this.lab.reactTriggered ? rx.balloonRadiusRatio : 0;
      this.animBalloonRatio += (targetB - this.animBalloonRatio) * Math.min(1, dt * (this.reducedMotion ? 16 : 4.2));

      if (this.lab.reactTriggered && rx.hasReaction) {
        if (this.co2FizzTimer > 0) this.co2FizzTimer = Math.max(0, this.co2FizzTimer - dt);
        const spawnProb = (this.co2FizzTimer > 0 ? 1.0 : 0.45) * rx.fizzIntensity;
        const isPouringCandles = this.getActiveScene() === 'candles' && this.lab.poured;
        if (!this.reducedMotion && !isPouringCandles && Math.random() < spawnProb * 0.9) {
          const flaskX = this.getActiveScene() === 'candles' ? 185 : 340;
          this.bubbles.push({
            x: flaskX + (Math.random() - 0.5) * 68,
            y: 326 - Math.random() * 22,
            r: 2.5 + Math.random() * 4.5,
            vy: -42 - Math.random() * 55,
            alpha: 0.88,
          });
        }
      }

      if (this.lab.poured && this.getActiveScene() === 'candles') {
        if (this.pourProgress < 1) {
          this.pourProgress = Math.min(1, this.pourProgress + dt * 0.48);
        }
        if (this.pourProgress >= 0.36 && rx.extinguishedLowCandle && !this.lowExtinguishedPlayed) {
          this.lowExtinguishedPlayed = true;
          sound.playCandlePuff();
          this.spawnSmoke(476, 266);
        }
        if (this.pourProgress >= 0.72 && rx.extinguishedHighCandle && !this.highExtinguishedPlayed) {
          this.highExtinguishedPlayed = true;
          sound.playCandlePuff();
          this.spawnSmoke(556, 200);
        }
      }
    }

    // 气泡上升
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y += b.vy * dt;
      b.x += Math.sin(this.time * 6 + i) * 14 * dt;
      b.alpha -= dt * 0.65;
      if (b.alpha <= 0 || b.y < 185) {
        this.bubbles.splice(i, 1);
      }
    }

    // 熄灭蜡烛青烟飘散
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.x += s.vx * dt + Math.sin(this.time * 3 + i) * 8 * dt;
      s.y += s.vy * dt;
      s.r += dt * 7;
      s.alpha -= dt * 0.45;
      if (s.alpha <= 0) {
        this.smokes.splice(i, 1);
      }
    }
  }

  getTubeCenters(count) {
    if (count === 2) return [245, 435];
    return [185, 340, 495];
  }

  getDisplayedTubeHex(tid) {
    const mix = this.tubeColorMix[tid];
    if (!mix) return SOLUTIONS[tid]?.baseHex || '#e2e8f0';
    return lerpHex(mix.fromHex, mix.toHex, mix.t);
  }

  getDisplayedBeakerHex() {
    return lerpHex(this.beakerDisplayHex, this.beakerTargetHex, this.beakerColorT);
  }

  // ==================== Canvas 绘图 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    this.drawLabBackground(ctx);

    const scene = this.getActiveScene();
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      this.drawPHRainbowStrip(ctx, null, !this.isMysteryHidden());
      this.drawTestTubeRackScene(ctx);
      if (this.microIonEnabled && !this.isMysteryHidden()) {
        const centers = this.getTubeCenters((this.lab.tubes || []).length);
        const activeIdx = Math.max(0, (this.lab.tubes || []).indexOf(this.lab.activeTube));
        this.drawMicroIonInset(ctx, 594, 152, 56, centers[activeIdx] || 340, 240, this.getLiveReferencePH());
      }
    } else if (
      scene === 'beaker'
      || scene === 'soil'
      || scene === 'sandbox-ph'
      || scene === 'life-antacid'
      || scene === 'life-acidRain'
    ) {
      this.drawPHRainbowStrip(ctx, normalizePrecisePH(this.lab.ph), true);
      this.drawNeutralizeBeakerScene(ctx, scene);
    } else if (scene === 'candles') {
      this.drawSteppedCandlesScene(ctx);
    } else {
      this.drawCO2FlaskScene(ctx, scene === 'balloon');
    }

    // 如果数字 pH 电极开启，绘制一根优雅的仪器导联线连接到右上角数字接口
    if (this.phProbe?.isEnabled()) {
      const pos = this.phProbe.getNormPos();
      const px = pos.nx * W;
      const py = pos.ny * H;
      ctx.save();
      ctx.strokeStyle = 'rgba(147, 51, 234, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(W - 14, 12);
      ctx.quadraticCurveTo(W - 22, py - 40, px, py);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawLabBackground(ctx) {
    // 洁净专业化学实验台工程背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f4f8fc');
    bg.addColorStop(0.76, '#ebf1f8');
    bg.addColorStop(1, '#dce6f2');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 淡雅实验室工程毫米格线
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.05)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 342);
      ctx.stroke();
    }
    for (let y = 20; y < 342; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 专业防腐蚀实验台台面
    const benchGrad = ctx.createLinearGradient(0, 340, 0, H);
    benchGrad.addColorStop(0, '#cfdbe8');
    benchGrad.addColorStop(0.14, '#b8c8db');
    benchGrad.addColorStop(1, '#93a9c4');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, 340, W, H - 340);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 340, W, 2.5);
  }

  drawPHRainbowStrip(ctx, activePH, showPointer) {
    const startX = 48;
    const stripW = W - 96;
    const y = 12;
    const h = 22;
    const cellW = stripW / 14;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    roundRectPath(ctx, startX - 10, y - 5, stripW + 20, 54, 10);
    ctx.fill();
    ctx.strokeStyle = '#cfdbe8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    PH_SPECTRUM.forEach((cell, i) => {
      const cx = startX + i * cellW;
      ctx.fillStyle = cell.hex;
      if (i === 0) {
        roundRectPath(ctx, cx, y, cellW + 1, h, 5);
        ctx.fill();
      } else if (i === 13) {
        roundRectPath(ctx, cx, y, cellW, h, 5);
        ctx.fill();
      } else {
        ctx.fillRect(cx, y, cellW + 0.8, h);
      }

      ctx.fillStyle = cell.ph >= 12 ? '#422006' : '#ffffff';
      ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.ph), cx + cellW / 2, y + h / 2 + 0.5);
    });

    if (showPointer && Number.isFinite(activePH)) {
      const px = startX + ((clamp(activePH, 1, 14) - 0.5) / 14) * stripW;
      ctx.fillStyle = '#0f1c2e';
      ctx.beginPath();
      ctx.moveTo(px, y + h + 1);
      ctx.lineTo(px - 5.5, y + h + 8.5);
      ctx.lineTo(px + 5.5, y + h + 8.5);
      ctx.closePath();
      ctx.fill();
    }

    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#be123c';
    ctx.textAlign = 'left';
    ctx.fillText('← 强酸性（H⁺ 主导）', startX, y + h + 17);

    ctx.fillStyle = '#4338ca';
    ctx.textAlign = 'center';
    ctx.fillText('pH 7.0 中性平衡（H⁺ = OH⁻）', startX + stripW * (6.5 / 14), y + h + 17);

    ctx.fillStyle = '#0f766e';
    ctx.textAlign = 'right';
    ctx.fillText('强碱性（OH⁻ 主导）→', startX + stripW, y + h + 17);
    ctx.restore();
  }

  // ==================== 场景 1：试管架与三大指示剂 ====================

  drawTestTubeRackScene(ctx) {
    const tubes = this.lab.tubes || [];
    const centers = this.getTubeCenters(tubes.length);
    const tested = this.lab.tested || {};
    const curInd = this.lab.indicator || 'cabbage';

    ctx.save();
    const rackLeft = centers[0] - 80;
    const rackRight = centers[centers.length - 1] + 80;
    const rackW = rackRight - rackLeft;

    ctx.fillStyle = '#d97706';
    roundRectPath(ctx, rackLeft, 326, rackW, 18, 6);
    ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.fillRect(rackLeft + 6, 338, rackW - 12, 6);

    ctx.fillStyle = '#b45309';
    ctx.fillRect(rackLeft + 12, 186, 12, 144);
    ctx.fillRect(rackRight - 24, 186, 12, 144);

    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, rackLeft + 4, 184, rackW - 8, 12, 4);
    ctx.fill();
    ctx.restore();

    this.tubeHitboxes = [];

    tubes.forEach((tid, idx) => {
      const cx = centers[idx];
      const sol = SOLUTIONS[tid];
      const isActive = this.lab.activeTube === tid;
      const isHover = this.dropper.hoverTarget?.kind === 'tube' && this.dropper.hoverTarget.id === tid;
      const usedList = Array.isArray(tested[tid]) ? tested[tid] : [];
      const tubeW = 54;
      const tubeTop = 148;
      const tubeBottom = 318;
      const tubeH = tubeBottom - tubeTop;

      this.tubeHitboxes.push({
        tubeId: tid,
        x: cx - 48,
        y: 120,
        w: 96,
        h: 225,
      });

      if (isActive || isHover) {
        ctx.save();
        ctx.fillStyle = isHover ? 'rgba(29, 78, 216, 0.16)' : 'rgba(124, 58, 237, 0.12)';
        roundRectPath(ctx, cx - 44, tubeTop - 16, 88, tubeH + 34, 16);
        ctx.fill();
        ctx.strokeStyle = isHover ? '#1d4ed8' : '#7c3aed';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }

      let liquidColor = this.getDisplayedTubeHex(tid);
      if (usedList.length === 0) {
        liquidColor = sol?.baseHex || '#e2e8f0';
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2 + 4, 212);
      ctx.lineTo(cx - tubeW / 2 + 4, tubeBottom - 22);
      ctx.arc(cx, tubeBottom - 22, tubeW / 2 - 4, Math.PI, 0, true);
      ctx.lineTo(cx + tubeW / 2 - 4, 212);
      ctx.closePath();
      ctx.fillStyle = liquidColor;
      ctx.fill();

      const wave = this.reducedMotion ? 0 : Math.sin(this.time * 3 + idx * 1.4) * 2;
      ctx.beginPath();
      ctx.ellipse(cx, 212 + wave * 0.4, tubeW / 2 - 4, 5, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fill();

      ctx.clip();
      for (const sw of this.swirls) {
        if (Math.abs(sw.x - cx) < 35) {
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
          ctx.strokeStyle = sw.color;
          ctx.globalAlpha = clamp(sw.alpha, 0, 1);
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2, tubeTop);
      ctx.lineTo(cx - tubeW / 2, tubeBottom - 24);
      ctx.arc(cx, tubeBottom - 24, tubeW / 2, Math.PI, 0, true);
      ctx.lineTo(cx + tubeW / 2, tubeTop);
      ctx.strokeStyle = isActive ? '#1d4ed8' : '#475569';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, cx - tubeW / 2 - 4, tubeTop - 4, tubeW + 8, 8, 4);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2 + 9, tubeTop + 14);
      ctx.lineTo(cx - tubeW / 2 + 9, tubeBottom - 30);
      ctx.stroke();
      ctx.restore();

      if (usedList.includes('litmus') && sol) {
        const litRes = getIndicatorColor('litmus', sol.ph);
        const sx = cx + 33;
        const sy = 206;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, sx - 2, sy - 2, 16, 56, 4);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#a78bfa';
        ctx.fillRect(sx, sy, 12, 24);
        ctx.fillStyle = litRes.hex;
        ctx.fillRect(sx, sy + 24, 12, 28);
        ctx.restore();
      }

      if (this.litmusDip.tubeId === tid && this.litmusDip.progress > 0 && this.litmusDip.progress < 1) {
        const p = this.litmusDip.progress;
        const dipOffset = Math.sin(p * Math.PI) * 58;
        ctx.save();
        ctx.fillStyle = '#a78bfa';
        ctx.fillRect(cx - 5, 130 + dipOffset, 10, 44);
        if (p > 0.35) {
          ctx.fillStyle = this.litmusDip.targetHex;
          ctx.fillRect(cx - 5, 152 + dipOffset, 10, 22);
        }
        ctx.restore();
      }

      ctx.save();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, cx - 40, 350, 80, 24, 8);
      ctx.fill();
      ctx.strokeStyle = isActive ? '#1d4ed8' : '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#0f1c2e';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sol?.shortName || tid, cx, 362);

      if (usedList.length > 0 && sol) {
        const summary = usedList
          .map((indId) => `${INDICATORS[indId].shortName}:${getIndicatorColor(indId, sol.ph).colorName}`)
          .join(' | ');
        ctx.font = 'bold 10.5px sans-serif';
        ctx.fillStyle = '#1e40af';
        ctx.fillText(summary, cx, 386);
      } else {
        ctx.font = '10.5px sans-serif';
        ctx.fillStyle = '#5c738f';
        ctx.fillText('点击或拖滴管检验', cx, 386);
      }
      ctx.restore();
    });

    if (curInd !== 'litmus') {
      this.drawDropper(ctx, this.dropper.x, this.dropper.y, INDICATORS[curInd]?.dropHex || '#7e22ce', true);
    }

    this.drawFallingDrops(ctx);
  }

  // ==================== 场景 2：酸碱中和滴定烧杯 + 试剂瓶 + 微观离子 + 生活实验 ====================

  drawNeutralizeBeakerScene(ctx, scene) {
    const bx = 340;
    const bw = 176;
    const bh = 166;
    const topY = 172;
    const bottomY = topY + bh;
    const ph = normalizePrecisePH(this.lab.ph);
    const cls = classifyPH(ph);
    const det = classifyDetailedPH(ph);
    const indId = this.lab.indicator || 'cabbage';
    const colInfo = getIndicatorColor(indId, clamp(ph, 1, 14));
    const liquidHex = this.getDisplayedBeakerHex();

    const isSoilScene = scene === 'soil' || scene === 'life-acidRain';
    const isAntacidScene = scene === 'life-antacid';

    // 1. 左上角：实时显色与定格 A 对照立牌
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    roundRectPath(ctx, 20, 82, 198, 126, 12);
    ctx.fill();
    ctx.strokeStyle = '#cfdbe8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`指示剂：${INDICATORS[indId].name}`, 32, 102);

    ctx.fillStyle = colInfo.hex;
    ctx.beginPath();
    ctx.arc(48, 134, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(colInfo.colorName, 70, 131);
    ctx.font = 'bold 11.5px ui-monospace, Menlo, sans-serif';
    ctx.fillStyle = det.color;
    ctx.fillText(`pH ${ph.toFixed(2)} · ${det.label}`, 70, 149);

    // 目标区或对照 A 状态条
    if (this.pinnedSnapshot) {
      ctx.fillStyle = '#fef3c7';
      roundRectPath(ctx, 30, 166, 178, 30, 8);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = this.pinnedSnapshot.colorHex;
      ctx.beginPath();
      ctx.arc(44, 181, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#92400e';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillText(`📌 对照A: pH ${this.pinnedSnapshot.ph.toFixed(2)} (${this.pinnedSnapshot.drops}滴)`, 56, 185);
    } else {
      let targetText = cls === 'neutral' ? '✨ 已进入中性平衡区！' : '目标：平稳调至中性区';
      let okState = cls === 'neutral';
      if (isAntacidScene) {
        const res = evaluateLifeScenario('antacid', ph, this.lab.dropsAdded);
        targetText = res.label;
        okState = res.status === 'optimal';
      } else if (scene === 'life-acidRain') {
        const res = evaluateLifeScenario('acidRain', ph, this.lab.dropsAdded);
        targetText = res.label;
        okState = res.status === 'optimal';
      }
      ctx.fillStyle = okState ? '#dcfce7' : '#eef3f9';
      roundRectPath(ctx, 30, 166, 178, 30, 8);
      ctx.fill();
      ctx.fillStyle = okState ? '#15803d' : '#2c415c';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(targetText, 119, 185);
    }
    ctx.restore();

    // 2. 左下角实验台：可点击、可探针测量、可拖滴管吸取的玻璃试剂瓶组
    this.drawBenchReagentBottles(ctx);

    // 3. 右侧情景装置（嫩芽 / 酸雨云 / 胃部舒适监测仪 / 微观离子放大镜）
    if (isSoilScene) {
      if (scene === 'life-acidRain') {
        this.drawAcidRainCloud(ctx, 566, 124, !this.microIonEnabled);
      }
      this.drawGardenSprout(ctx, 566, 338, ph, scene === 'life-acidRain' ? [6.5, 7.2] : [6.5, 7.5], this.microIonEnabled ? 0.66 : 1.0);
    } else if (isAntacidScene) {
      this.drawStomachComfortGauge(ctx, 472, this.microIonEnabled ? 248 : 148, ph, this.microIonEnabled ? 88 : 176);
    } else if (!this.microIonEnabled) {
      this.drawBeakerSideIonMeter(ctx, 474, 152, ph);
    }

    // 4. 烧杯拖拽投放高亮光环
    if (this.dropper.hoverTarget?.kind === 'beaker') {
      ctx.save();
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      roundRectPath(ctx, bx - bw / 2 - 12, topY - 12, bw + 24, bh + 22, 16);
      ctx.stroke();
      ctx.restore();
    }

    // 烧杯阴影
    ctx.fillStyle = 'rgba(15, 28, 46, 0.1)';
    ctx.beginPath();
    ctx.ellipse(bx, bottomY + 4, bw * 0.52, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 烧杯液体
    const totalDrops = this.getTotalDrops();
    const liquidHeight = clamp(96 + totalDrops * 2.4, 96, 136);
    const surfaceY = bottomY - liquidHeight;

    ctx.save();
    roundRectPath(ctx, bx - bw / 2 + 5, topY + 6, bw - 10, bh - 10, 14);
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(bx - bw / 2, bottomY);
    ctx.lineTo(bx - bw / 2, surfaceY);
    for (let x = bx - bw / 2; x <= bx + bw / 2; x += 12) {
      const amp = this.reducedMotion ? 0 : 2.3;
      const wy = surfaceY + Math.sin(this.time * 3.5 + x * 0.05) * amp;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(bx + bw / 2, bottomY);
    ctx.closePath();

    ctx.fillStyle = liquidHex;
    ctx.globalAlpha = indId === 'phenolphthalein' && colInfo.band === 'colorless' ? 0.45 : 0.88;
    ctx.fill();

    // 扩散波纹
    for (const sw of this.swirls) {
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = clamp(sw.alpha, 0, 1);
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // 抗酸泡腾微气泡
    for (const eb of this.effervescenceBubbles) {
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${clamp(eb.alpha, 0, 1)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(14, 165, 233, ${clamp(eb.alpha * 0.85, 0, 1)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();

    // 玻璃烧杯外轮廓与刻度
    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2 - 6, topY);
    ctx.lineTo(bx - bw / 2, topY + 12);
    ctx.lineTo(bx - bw / 2, bottomY - 14);
    ctx.quadraticCurveTo(bx - bw / 2, bottomY, bx - bw / 2 + 14, bottomY);
    ctx.lineTo(bx + bw / 2 - 14, bottomY);
    ctx.quadraticCurveTo(bx + bw / 2, bottomY, bx + bw / 2, bottomY - 14);
    ctx.lineTo(bx + bw / 2, topY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'right';
    [50, 100, 150].forEach((ml, i) => {
      const ly = bottomY - 36 - i * 36;
      ctx.beginPath();
      ctx.moveTo(bx + bw / 2 - 22, ly);
      ctx.lineTo(bx + bw / 2 - 6, ly);
      ctx.stroke();
      ctx.fillText(`${ml}mL`, bx + bw / 2 - 26, ly + 3);
    });

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2 + 12, topY + 22);
    ctx.lineTo(bx - bw / 2 + 12, bottomY - 22);
    ctx.stroke();

    if (indId === 'litmus') {
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(bx + 42, topY - 18, 16, 44);
      ctx.fillStyle = colInfo.hex;
      ctx.fillRect(bx + 42, topY + 26, 16, 48);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx + 42, topY - 18, 16, 92);
    }

    const sol = SOLUTIONS[this.lab.solutionId];
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, bx - 72, 350, 144, 26, 9);
    ctx.fill();
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${sol?.icon || '🧪'} ${sol?.name || '实验烧杯'}`, bx, 363);
    ctx.restore();

    // 5. 微观离子放大镜浮层（开启时渲染在右上方，指向烧杯内部）
    if (this.microIonEnabled) {
      const lensY = (isSoilScene || isAntacidScene) ? 148 : 216;
      const lensR = (isSoilScene || isAntacidScene) ? 52 : 68;
      this.drawMicroIonInset(ctx, 566, lensY, lensR, bx + 44, surfaceY + 46, ph);
    }

    // 6. 顶部可拖拽玻璃滴管
    const activeColor = REAGENTS[this.activeReagentId]?.hex || (cls === 'acid' ? '#0d9488' : '#e11d48');
    this.drawDropper(ctx, this.dropper.x, this.dropper.y, activeColor, true);
    this.drawFallingDrops(ctx);
  }

  drawBenchReagentBottles(ctx) {
    const reagents = this.getAvailableReagents().slice(0, 4);
    this.reagentBottleHitboxes = [];
    if (!reagents.length) return;

    const shelfLeft = 20;
    const shelfW = 198;
    const baseY = 338;
    const spacing = shelfW / reagents.length;

    ctx.save();
    // 试剂瓶小托盘
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    roundRectPath(ctx, shelfLeft, 224, shelfW, 118, 11);
    ctx.fill();
    ctx.strokeStyle = '#cfdbe8';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = '#5c738f';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🧪 试剂架（点击滴加 / 电极可测）', shelfLeft + 8, 239);

    reagents.forEach((rid, idx) => {
      const r = REAGENTS[rid];
      if (!r) return;
      const cx = shelfLeft + spacing * (idx + 0.5);
      const bw = Math.min(36, spacing - 8);
      const bh = 54;
      const topY = baseY - bh - 16;
      const isSelected = this.activeReagentId === rid;
      const isHovered = this.dropper.hoverTarget?.kind === 'bottle' && this.dropper.hoverTarget.id === rid;

      this.reagentBottleHitboxes.push({
        reagentId: rid,
        x: cx - bw / 2 - 3,
        y: topY - 12,
        w: bw + 6,
        h: bh + 28,
      });

      // 瓶肩与瓶颈
      ctx.fillStyle = isSelected || isHovered ? '#eff6ff' : '#ffffff';
      roundRectPath(ctx, cx - bw / 2, topY + 12, bw, bh - 12, 6);
      ctx.fill();

      // 瓶内试剂液
      ctx.fillStyle = r.hex;
      ctx.globalAlpha = 0.78;
      roundRectPath(ctx, cx - bw / 2 + 2.5, topY + 26, bw - 5, bh - 28, 4);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 玻璃瓶描边
      ctx.strokeStyle = isSelected || isHovered ? '#1d4ed8' : '#64748b';
      ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.4;
      roundRectPath(ctx, cx - bw / 2, topY + 12, bw, bh - 12, 6);
      ctx.stroke();

      // 瓶盖
      ctx.fillStyle = r.type === 'acid' ? '#e11d48' : (r.type === 'base' ? '#0f766e' : '#0284c7');
      roundRectPath(ctx, cx - 7, topY + 2, 14, 11, 3);
      ctx.fill();

      // 瓶身短标签
      ctx.fillStyle = '#0f1c2e';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(r.shortName.slice(0, 3), cx, baseY - 4);
    });
    ctx.restore();
  }

  drawMicroIonInset(ctx, cx, cy, r, anchorX, anchorY, ph) {
    const counts = computeIonCounts(ph, 28);

    ctx.save();
    // 放大镜与烧杯液面的虚线引线
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
    ctx.lineTo(cx - r * 0.7, cy + r * 0.25);
    ctx.stroke();
    ctx.setLineDash([]);

    // 烧杯取样小圆环
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 8, 0, Math.PI * 2);
    ctx.stroke();

    // 显微镜外阴影与深色光学暗场底
    ctx.shadowColor = 'rgba(15, 28, 46, 0.28)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#0b1628';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 裁剪视野内绘制离子
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.clip();

    // 细微光学网格
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // 1. 先绘制晶莹 H2O 水分子（三原子结构）
    for (const p of this.ionParticles) {
      if (p.kind !== 'H2O') continue;
      const px = cx + p.x * (r - 12);
      const py = cy + p.y * (r - 12);
      const pulse = p.glow > 0 ? 1 + p.glow * 0.45 : 1;
      ctx.fillStyle = p.glow > 0 ? 'rgba(125, 211, 252, 0.92)' : 'rgba(148, 184, 232, 0.42)';
      ctx.beginPath();
      ctx.arc(px, py, 4.2 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.beginPath();
      ctx.arc(px - 3.6 * pulse, py - 3.2 * pulse, 2.2 * pulse, 0, Math.PI * 2);
      ctx.arc(px + 3.6 * pulse, py - 3.2 * pulse, 2.2 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 绘制红色 H+ 氢离子与蓝色 OH- 氢氧根离子
    for (const p of this.ionParticles) {
      if (p.kind === 'H2O') continue;
      const px = cx + p.x * (r - 13);
      const py = cy + p.y * (r - 13);
      const isH = p.kind === 'H+';
      const pr = isH ? 6.8 : 7.8;

      ctx.fillStyle = isH ? '#f43f5e' : '#0ea5e9';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isH ? '#fecdd3' : '#bae6fd';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${isH ? 8 : 7}px ui-monospace, Menlo, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isH ? 'H⁺' : 'OH⁻', px, py + 0.4);
    }

    // 3. 中和碰撞闪光环（H+ + OH- -> H2O）
    for (const f of this.ionFlashes) {
      const fx = cx + f.x * (r - 12);
      const fy = cy + f.y * (r - 12);
      ctx.strokeStyle = `rgba(253, 224, 71, ${clamp(f.alpha, 0, 1)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fx, fy, f.r * r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 金属镜筒边框
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#0f1c2e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
    ctx.stroke();

    // 顶部与底部微观计数铭牌
    this.drawCalloutPill(ctx, cx, cy - r - 8, '🔬 微观离子视野', '#0f1c2e', '#e0f2fe');
    this.drawCalloutPill(ctx, cx, cy + r + 10, `H⁺:${counts.hCount}  OH⁻:${counts.ohCount}  H₂O:${counts.h2oCount}`, '#eef6ff', '#0f1c2e');
    ctx.restore();
  }

  drawBeakerSideIonMeter(ctx, x, y, ph) {
    const ions = computeIonCounts(ph, 28);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, x, y, 182, 166, 12);
    ctx.fill();
    ctx.strokeStyle = '#cfdbe8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('⚛️ 实时酸碱离子天平', x + 12, y + 22);

    // H+ 条
    ctx.fillStyle = '#be123c';
    ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`H⁺  ${ions.hConcText}`, x + 12, y + 46);
    ctx.fillStyle = '#ffe4e6';
    roundRectPath(ctx, x + 12, y + 52, 158, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#e11d48';
    roundRectPath(ctx, x + 12, y + 52, Math.max(8, 158 * ions.hRatio), 10, 5);
    ctx.fill();

    // OH- 条
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`OH⁻ ${ions.ohConcText}`, x + 12, y + 82);
    ctx.fillStyle = '#e0f2fe';
    roundRectPath(ctx, x + 12, y + 88, 158, 10, 5);
    ctx.fill();
    ctx.fillStyle = '#0284c7';
    roundRectPath(ctx, x + 12, y + 88, Math.max(8, 158 * ions.ohRatio), 10, 5);
    ctx.fill();

    // 方程式与提示
    ctx.fillStyle = '#0f1c2e';
    roundRectPath(ctx, x + 12, y + 112, 158, 42, 8);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('H⁺ + OH⁻ ──▶ H₂O', x + 91, y + 129);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '10px sans-serif';
    ctx.fillText('点左下🔬可看微观粒子碰撞', x + 91, y + 146);
    ctx.restore();
  }

  drawStomachComfortGauge(ctx, x, y, ph, height) {
    const res = evaluateLifeScenario('antacid', ph, this.lab.dropsAdded);
    const isOptimal = res.status === 'optimal';
    const isAcid = res.status === 'tooAcid';
    const compact = height < 120;

    ctx.save();
    ctx.fillStyle = isOptimal ? '#f0fdf4' : (isAcid ? '#fff1f2' : '#fffbeb');
    roundRectPath(ctx, x, y, 186, height, 12);
    ctx.fill();
    ctx.strokeStyle = isOptimal ? '#16a34a' : (isAcid ? '#e11d48' : '#d97706');
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('💊 胃部酸度舒适监测', x + 93, y + 20);

    if (compact) {
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = isOptimal ? '#15803d' : (isAcid ? '#be123c' : '#b45309');
      ctx.fillText(res.label, x + 93, y + 48);
      ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText(`pH ${ph.toFixed(2)} ｜ 目标 4.5–6.5`, x + 93, y + 72);
    } else {
      // 友好胃部图标
      const cy = y + 76;
      ctx.fillStyle = isOptimal ? '#bbf7d0' : (isAcid ? '#fecdd3' : '#fde68a');
      ctx.beginPath();
      ctx.arc(x + 93, cy, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '28px sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(isOptimal ? '😊' : (isAcid ? '😣' : '🧐'), x + 93, cy + 2);
      ctx.textBaseline = 'alphabetic';

      ctx.font = 'bold 12.5px sans-serif';
      ctx.fillStyle = isOptimal ? '#15803d' : (isAcid ? '#be123c' : '#b45309');
      ctx.fillText(res.label, x + 93, y + 132);

      ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText(`舒适消化区：pH 4.50–6.50`, x + 93, y + 154);
    }
    ctx.restore();
  }

  drawAcidRainCloud(ctx, cx, cy, showCloudBody = true) {
    ctx.save();
    if (showCloudBody) {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(cx - 22, cy, 16, 0, Math.PI * 2);
      ctx.arc(cx, cy - 8, 20, 0, Math.PI * 2);
      ctx.arc(cx + 24, cy, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('酸雨监测云', cx, cy + 3);
    }

    // 酸雨下落线
    for (const rd of this.rainDrops) {
      ctx.strokeStyle = `rgba(225, 29, 72, ${clamp(rd.alpha, 0, 1)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rd.x, rd.y);
      ctx.lineTo(rd.x - 3, rd.y + 10);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawGardenSprout(ctx, x, baseY, ph, range = [6.5, 7.5], scale = 1.0) {
    const healthy = ph >= range[0] && ph <= range[1];
    const isAcid = ph < range[0];
    const droop = healthy ? 0 : (isAcid ? 18 : 13);

    ctx.save();
    ctx.translate(x, baseY);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(-36, -56);
    ctx.lineTo(36, -56);
    ctx.lineTo(26, 0);
    ctx.lineTo(-26, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b45309';
    roundRectPath(ctx, -42, -66, 84, 14, 5);
    ctx.fill();

    const stemTopX = droop * 0.7;
    const stemTopY = -122 + droop;
    ctx.strokeStyle = healthy ? '#16a34a' : '#84a98c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.quadraticCurveTo(droop * 0.2, -94, stemTopX, stemTopY);
    ctx.stroke();

    ctx.fillStyle = healthy ? '#22c55e' : '#a3b18a';
    ctx.beginPath();
    ctx.ellipse(stemTopX - 18, stemTopY + 12, 18, 9, healthy ? -0.35 : 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(stemTopX + 18, stemTopY + 10, 18, 9, healthy ? 0.35 : 0.75, 0, Math.PI * 2);
    ctx.fill();

    if (healthy) {
      ctx.fillStyle = '#facc15';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(stemTopX + Math.cos(a) * 8, stemTopY - 8 + Math.sin(a) * 8, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(stemTopX, stemTopY - 8, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = healthy ? '#15803d' : '#9a3412';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(healthy ? '🌱 嫩芽恢复生机！' : (isAcid ? '🥀 土壤偏酸发蔫' : '⚠️ 土壤偏碱不适'), x, baseY + 20);
    ctx.restore();
  }

  drawDropper(ctx, x, topY, liquidColor, showDragHint = false) {
    const squeeze = this.dropper.squeeze * 3.5;
    ctx.save();

    if (showDragHint && !this.dropper.dragging) {
      ctx.fillStyle = 'rgba(15, 28, 46, 0.08)';
      roundRectPath(ctx, x - 18, topY - 4, 36, 30, 12);
      ctx.fill();
    }

    // 红色胶头
    ctx.fillStyle = this.dropper.dragging ? '#dc2626' : '#ef4444';
    ctx.beginPath();
    ctx.ellipse(x, topY + 12, 11 - squeeze, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // 玻璃滴管身
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = this.dropper.dragging ? '#1d4ed8' : '#334155';
    ctx.lineWidth = this.dropper.dragging ? 2.4 : 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, topY + 24);
    ctx.lineTo(x + 6, topY + 24);
    ctx.lineTo(x + 4, topY + 48);
    ctx.lineTo(x + 1.5, topY + 56);
    ctx.lineTo(x - 1.5, topY + 56);
    ctx.lineTo(x - 4, topY + 48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 管内滴液
    ctx.fillStyle = liquidColor;
    ctx.beginPath();
    ctx.moveTo(x - 4.5, topY + 34);
    ctx.lineTo(x + 4.5, topY + 34);
    ctx.lineTo(x + 3, topY + 48);
    ctx.lineTo(x - 3, topY + 48);
    ctx.closePath();
    ctx.fill();

    if (this.dropper.dragging) {
      const hint = this.dropper.hoverTarget?.kind === 'bottle'
        ? `吸取 ${REAGENTS[this.dropper.hoverTarget.id]?.shortName || ''}`
        : (this.dropper.hoverTarget?.kind === 'beaker' ? '松手滴入 +1 滴' : '拖到烧杯上方松手');
      this.drawCalloutPill(ctx, x, topY - 12, hint, '#ffffff', '#1d4ed8');
    }
    ctx.restore();
  }

  drawFallingDrops(ctx) {
    ctx.save();
    for (const d of this.dropper.drops) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - 8);
      ctx.quadraticCurveTo(d.x + 6, d.y + 2, d.x, d.y + 7);
      ctx.quadraticCurveTo(d.x - 6, d.y + 2, d.x, d.y - 8);
      ctx.fill();
    }
    ctx.restore();
  }

  // ==================== 场景 3A：CO2 锥形瓶（对照 & 吹气球） ====================

  drawCO2FlaskScene(ctx, withBalloon) {
    const cx = 340;
    const baseY = 336;
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });
    const active = Boolean(this.lab.reactTriggered && rx.hasReaction);

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, 36, 14, W - 72, 36, 10);
    ctx.fill();
    ctx.strokeStyle = '#fdba74';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#9a3412';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const banner = active
      ? `🫧 小苏打(${spoons}勺) + 白醋(${vinegar}mL) ──▶ 生成 ${rx.co2VolumeMl} mL 二氧化碳 (CO₂↑)`
      : `锥形瓶配料：🥄 小苏打 ${spoons} 勺 ｜ 🍶 白醋 ${vinegar} mL（点击右侧“启动反应”）`;
    ctx.fillText(banner, W / 2, 32);
    ctx.restore();

    this.drawCO2MeterCard(ctx, 520, 124, active ? rx.co2VolumeMl : 0, rx);

    const flaskBaseY = withBalloon ? 364 : baseY;
    this.drawConicalFlask(ctx, cx, flaskBaseY, spoons, vinegar, active, rx);

    if (withBalloon) {
      this.drawFlaskBalloon(ctx, cx, flaskBaseY - 154, this.animBalloonRatio, active);
    }

    if (this.microIonEnabled) {
      this.drawMicroIonInset(ctx, 118, 200, 60, cx - 32, flaskBaseY - 44, this.getCO2FlaskPH());
    }

    this.drawBubbles(ctx);
  }

  drawConicalFlask(ctx, cx, baseY, spoons, vinegar, active, rx) {
    ctx.save();

    const flaskPath = () => {
      ctx.beginPath();
      ctx.moveTo(cx - 22, baseY - 154);
      ctx.lineTo(cx - 22, baseY - 110);
      ctx.lineTo(cx - 72, baseY - 14);
      ctx.quadraticCurveTo(cx - 76, baseY, cx - 60, baseY);
      ctx.lineTo(cx + 60, baseY);
      ctx.quadraticCurveTo(cx + 76, baseY, cx + 72, baseY - 14);
      ctx.lineTo(cx + 22, baseY - 110);
      ctx.lineTo(cx + 22, baseY - 154);
      ctx.closePath();
    };

    ctx.fillStyle = 'rgba(15, 28, 46, 0.1)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 4, 68, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    flaskPath();
    ctx.clip();

    if (vinegar > 0) {
      const liqH = 18 + (vinegar / 120) * 76;
      const topY = baseY - liqH;
      ctx.fillStyle = active ? 'rgba(254, 243, 199, 0.9)' : 'rgba(254, 249, 195, 0.82)';
      ctx.fillRect(cx - 80, topY, 160, liqH + 6);

      if (active) {
        const foamH = 10 + rx.fizzIntensity * 24;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        for (let i = -60; i <= 60; i += 14) {
          const jitter = this.reducedMotion ? 0 : Math.sin(this.time * 9 + i) * 3;
          ctx.beginPath();
          ctx.arc(cx + i, topY - foamH * 0.25 + jitter, 9 + rx.fizzIntensity * 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const remainingSoda = active
      ? Math.max(0, spoons - vinegar / 20)
      : spoons;
    if (remainingSoda > 0) {
      const moundH = 6 + Math.min(5, remainingSoda) * 5;
      const moundW = 28 + Math.min(5, remainingSoda) * 8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx - moundW, baseY);
      ctx.quadraticCurveTo(cx, baseY - moundH * 1.9, cx + moundW, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (active) {
      ctx.fillStyle = `rgba(186, 230, 253, ${0.18 + rx.fizzIntensity * 0.22})`;
      ctx.fillRect(cx - 75, baseY - 154, 150, 110);
    }
    ctx.restore();

    flaskPath();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, cx - 26, baseY - 158, 52, 9, 4);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 26, baseY - 96);
    ctx.lineTo(cx - 56, baseY - 24);
    ctx.stroke();

    ctx.restore();
  }

  drawFlaskBalloon(ctx, neckX, neckY, ratio, active) {
    ctx.save();
    ctx.fillStyle = '#e11d48';
    roundRectPath(ctx, neckX - 24, neckY - 8, 48, 12, 5);
    ctx.fill();

    if (ratio <= 0.04) {
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(neckX - 10, neckY - 6);
      ctx.quadraticCurveTo(neckX + 18, neckY - 24, neckX + 46, neckY + 4);
      ctx.quadraticCurveTo(neckX + 54, neckY + 26, neckX + 22, neckY + 20);
      ctx.quadraticCurveTo(neckX + 2, neckY + 12, neckX + 10, neckY - 6);
      ctx.fill();
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
      return;
    }

    const wobble = this.reducedMotion ? 0 : Math.sin(this.time * 4) * 2;
    const rx = 18 + ratio * 42;
    const ry = 20 + ratio * 44;
    const cy = neckY - 10 - ry * 0.9 + wobble;

    const grad = ctx.createRadialGradient(neckX - rx * 0.3, cy - ry * 0.3, 6, neckX, cy, ry * 1.15);
    grad.addColorStop(0, '#fda4af');
    grad.addColorStop(0.45, '#f43f5e');
    grad.addColorStop(1, '#be123c');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(neckX, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9f1239';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.ellipse(neckX - rx * 0.36, cy - ry * 0.3, rx * 0.2, ry * 0.3, -0.4, 0, Math.PI * 2);
    ctx.fill();

    if (ratio >= 0.4) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(13 + ratio * 7)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CO₂', neckX, cy + 2);
    }

    if (active && ratio >= 0.8) {
      this.drawCalloutPill(ctx, neckX - rx - 62, cy, '🎈 气球鼓鼓的！', '#15803d', '#dcfce7');
    }
    ctx.restore();
  }

  drawCO2MeterCard(ctx, x, y, volumeMl, rx) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, x, y, 134, 178, 12);
    ctx.fill();
    ctx.strokeStyle = '#fdba74';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#9a3412';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CO₂ 气体测量计', x + 67, y + 22);

    const barX = x + 46;
    const barY = y + 36;
    const barW = 42;
    const barH = 98;
    ctx.fillStyle = '#f1f5f9';
    roundRectPath(ctx, barX, barY, barW, barH, 8);
    ctx.fill();

    const fillRatio = clamp(volumeMl / 600, 0, 1);
    const fillH = fillRatio * barH;
    if (fillH > 0) {
      const grad = ctx.createLinearGradient(0, barY + barH - fillH, 0, barY + barH);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(1, '#0284c7');
      ctx.fillStyle = grad;
      roundRectPath(ctx, barX + 2, barY + barH - fillH, barW - 4, fillH, 6);
      ctx.fill();
    }
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, barX, barY, barW, barH, 8);
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 14.5px ui-monospace, Menlo, sans-serif';
    ctx.fillText(`${volumeMl} mL`, x + 67, y + 154);

    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillStyle = '#5c738f';
    const note = volumeMl === 0
      ? '尚未产生气体'
      : (rx.limitingReagent === 'balanced' ? '配比均衡 ✓' : (rx.limitingReagent === 'bakingSoda' ? '缺小苏打' : '缺白醋'));
    ctx.fillText(note, x + 67, y + 170);
    ctx.restore();
  }

  // ==================== 场景 3B：阶梯蜡烛与 CO2 倾倒 ====================

  drawSteppedCandlesScene(ctx) {
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });
    const reacted = Boolean(this.lab.reactTriggered && rx.hasReaction);
    const poured = Boolean(this.lab.poured && rx.hasReaction);
    const pp = poured ? this.pourProgress : 0;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, 32, 14, W - 64, 34, 10);
    ctx.fill();
    ctx.strokeStyle = '#cfdbe8';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const topMsg = poured
      ? `🫗 已倾倒 ${rx.co2VolumeMl} mL CO₂ 气体进阶梯烧杯（密度比空气大，自下而上沉降）`
      : (reacted
        ? `✅ 锥形瓶已生成 ${rx.co2VolumeMl} mL 二氧化碳！点击“🫗 倾倒二氧化碳”观察蜡烛！`
        : `先调配小苏打(${spoons}勺)与白醋(${vinegar}mL)并启动反应，再向右侧阶梯烧杯倒气！`);
    ctx.fillText(topMsg, W / 2, 31);
    ctx.restore();

    const easePour = pp > 0 ? Math.sin(Math.min(1, pp * 1.65) * Math.PI * 0.5) : 0;
    const tilt = easePour * 0.94;
    const shiftX = easePour * 102;
    const shiftY = -easePour * 106;
    const flaskOriginX = 185 + shiftX;
    const flaskOriginY = 332 + shiftY;
    const mouthX = flaskOriginX + 154 * Math.sin(tilt);
    const mouthY = flaskOriginY - 154 * Math.cos(tilt);

    ctx.save();
    ctx.translate(flaskOriginX, flaskOriginY);
    ctx.rotate(tilt);
    this.drawConicalFlask(ctx, 0, 0, spoons, vinegar, reacted, rx);
    ctx.restore();

    this.drawBubbles(ctx);

    const bkLeft = 406;
    const bkRight = 628;
    const bkTop = 148;
    const bkBottom = 338;
    const bkW = bkRight - bkLeft;

    if (poured && pp > 0.1) {
      ctx.save();
      const gradStream = ctx.createLinearGradient(mouthX, mouthY, 434, 330);
      gradStream.addColorStop(0, 'rgba(125, 211, 252, 0.58)');
      gradStream.addColorStop(1, 'rgba(186, 230, 253, 0.22)');
      ctx.strokeStyle = gradStream;
      ctx.lineWidth = 20;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mouthX, mouthY);
      ctx.quadraticCurveTo(mouthX + 20, mouthY + 34, 430, 326);
      ctx.stroke();

      ctx.fillStyle = 'rgba(14, 165, 233, 0.68)';
      for (let i = 0; i < 6; i++) {
        const t = ((this.time * 1.4 + i * 0.17) % 1);
        const inv = 1 - t;
        const cpx = mouthX + 20;
        const cpy = mouthY + 34;
        const gx = inv * inv * mouthX + 2 * inv * t * cpx + t * t * 430;
        const gy = inv * inv * mouthY + 2 * inv * t * cpy + t * t * 326;
        ctx.beginPath();
        ctx.arc(gx, gy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (poured) {
      const targetLayerH = rx.extinguishedHighCandle
        ? 162
        : (rx.extinguishedLowCandle ? 96 : 36);
      const currentLayerH = targetLayerH * clamp((pp - 0.1) / 0.72, 0, 1);

      if (currentLayerH > 2) {
        ctx.save();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.34)';
        ctx.fillRect(bkLeft + 3, bkBottom - currentLayerH, bkW - 6, currentLayerH - 2);
        ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(bkLeft + 6, bkBottom - currentLayerH);
        ctx.lineTo(bkRight - 6, bkBottom - currentLayerH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('CO₂ 沉降层', bkLeft + 10, bkBottom - 10);
        ctx.restore();
      }
    }

    ctx.save();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(450, 314, 52, 22);
    ctx.fillRect(530, 260, 52, 76);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(450, 314, 52, 22);
    ctx.strokeRect(530, 260, 52, 76);
    ctx.restore();

    const lowOut = poured && rx.extinguishedLowCandle && pp >= 0.36;
    const highOut = poured && rx.extinguishedHighCandle && pp >= 0.72;

    this.drawCandle(ctx, 476, 314, 44, !lowOut, '矮蜡烛');
    this.drawCandle(ctx, 556, 260, 54, !highOut, '高蜡烛');

    if (lowOut) {
      this.drawCalloutPill(ctx, 476, 236, '① 矮蜡烛先灭！', '#dc2626', '#fee2e2');
    }
    if (highOut) {
      this.drawCalloutPill(ctx, 556, 166, '② 高蜡烛后灭！', '#7c3aed', '#f3e8ff');
    } else if (lowOut && pp >= 0.85) {
      this.drawCalloutPill(ctx, 556, 166, '🔥 高蜡烛继续燃烧', '#15803d', '#dcfce7');
    }

    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bkLeft - 6, bkTop);
    ctx.lineTo(bkLeft, bkTop + 10);
    ctx.lineTo(bkLeft, bkBottom - 10);
    ctx.quadraticCurveTo(bkLeft, bkBottom, bkLeft + 10, bkBottom);
    ctx.lineTo(bkRight - 10, bkBottom);
    ctx.quadraticCurveTo(bkRight, bkBottom, bkRight, bkBottom - 10);
    ctx.lineTo(bkRight, bkTop);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bkLeft + 10, bkTop + 18);
    ctx.lineTo(bkLeft + 10, bkBottom - 16);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, bkLeft + 46, 350, bkW - 92, 24, 8);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#0f1c2e';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('阶梯蜡烛玻璃烧杯', bkLeft + bkW / 2, 362);
    ctx.restore();

    this.drawSmokes(ctx);
  }

  drawCandle(ctx, cx, baseY, height, lit, label) {
    const topY = baseY - height;
    ctx.save();
    const grad = ctx.createLinearGradient(cx - 12, 0, cx + 12, 0);
    grad.addColorStop(0, '#fffbeb');
    grad.addColorStop(0.5, '#fef3c7');
    grad.addColorStop(1, '#fde68a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, cx - 12, topY, 24, height, 4);
    ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, topY);
    ctx.lineTo(cx, topY - 7);
    ctx.stroke();

    if (lit) {
      const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 13 + cx) * 2.2;
      const fx = cx + flicker * 0.5;
      const fy = topY - 19;

      const halo = ctx.createRadialGradient(fx, fy, 3, fx, fy, 28);
      halo.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(fx, fy, 28, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx, topY - 6);
      ctx.quadraticCurveTo(cx - 11, topY - 16, fx, topY - 34 + flicker * 0.4);
      ctx.quadraticCurveTo(cx + 11, topY - 16, cx, topY - 6);
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(cx, topY - 8);
      ctx.quadraticCurveTo(cx - 5.5, topY - 15, fx, topY - 25);
      ctx.quadraticCurveTo(cx + 5.5, topY - 15, cx, topY - 8);
      ctx.fill();
    }

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, baseY + 13);
    ctx.restore();
  }

  drawCalloutPill(ctx, cx, cy, text, fg, bg) {
    ctx.save();
    ctx.font = 'bold 10.5px sans-serif';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = bg;
    roundRectPath(ctx, cx - w / 2, cy - 11, w, 22, 99);
    ctx.fill();
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  drawBubbles(ctx) {
    ctx.save();
    for (const b of this.bubbles) {
      ctx.fillStyle = `rgba(255, 255, 255, ${clamp(b.alpha, 0, 1)})`;
      ctx.strokeStyle = `rgba(56, 189, 248, ${clamp(b.alpha * 0.8, 0, 1)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSmokes(ctx) {
    ctx.save();
    for (const s of this.smokes) {
      ctx.fillStyle = `rgba(148, 163, 184, ${clamp(s.alpha, 0, 0.7)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.acidBaseLab = new AcidBaseLabGame();
});
