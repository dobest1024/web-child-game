// 浮沉与密度实验室 (buoyancy-lab) - Pro 虚拟物理实验台（水箱 / 密度塔 / 阿基米德称重 / 潜艇压载舱）
import {
  GRAVITY,
  BASE_WATER_ML,
  CLAY_MASS_G,
  MARBLE_MASS_G,
  MAX_SALT_SPOONS,
  LIQUIDS,
  OBJECTS,
  STATE_LABELS,
  ARCHIMEDES_BLOCKS,
  SUBMARINE_SPEC,
  computeSaltWaterDensity,
  computeClayHullVolume,
  getClayShapeStage,
  getSortedTowerLayers,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  createCustomArchimedesBlock,
  computeSpringScaleImmersion,
  computeSubmarineBallast,
  computeHydrostaticPressure,
  computeDensityCurvePoints,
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

const STORAGE_KEY = 'lpi:buoyancy-lab';
const W = 640;
const H = 380;
const MAX_MARBLES = 14;
const PX_PER_CM = 10; // 10 px = 1.0 cm 水深标定

// 单液玻璃水箱几何常量
const TANK = {
  x: 162,
  y: 52,
  w: 312,
  h: 282,
  bottomY: 326,
  maxMl: 500,
  pxPerMl: 0.5, // 500 mL -> 250 px
};

// 多层密度塔玻璃量筒几何常量
const TOWER = {
  x: 224,
  y: 44,
  w: 192,
  h: 290,
  bottomY: 326,
  topY: 74,
};

// 阿基米德弹簧测力计 + 溢水杯实验台几何常量
const ARCH = {
  standX: 86,
  cx: 226,
  scaleTopY: 18,
  scaleH: 108,
  canX: 158,
  canY: 182,
  canW: 136,
  canH: 148,
  spoutY: 212,
  blockH: 44,
  blockW: 48,
  cylX: 344,
  cylY: 204,
  cylW: 68,
  cylH: 96,
  scaleBaseY: 300,
};

// 潜水艇压载水舱沙盒几何常量
const SUB_TANK = {
  x: 154,
  y: 44,
  w: 320,
  h: 288,
  surfaceY: 102,
  bottomY: 326,
  cx: 314,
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

function getObjectVisualHeight(objId, boatShape = 60) {
  switch (objId) {
    case 'foam': return 52;
    case 'wood': return 54;
    case 'ice': return 54;
    case 'egg': return 52;
    case 'clayBall': return 52;
    case 'clayBoat': return lerp(50, 56, clamp(boatShape / 100, 0, 1));
    case 'stone': return 44;
    case 'iron': return 40;
    default: return 50;
  }
}

class BuoyancyLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showForces = true;
    this.lastEventState = null;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 实时物理动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      objY: 160,
      objVy: 0,
      objTilt: 0,
      objVTilt: 0,
      waterMl: BASE_WATER_ML,
      waveAmp: 0,
      saltShakeTimer: 0,
      pourTimer: 0,
      pourColor: LIQUIDS.water.color,
      hasPlunged: false,
      // 阿基米德称重台动画
      archSpillMl: 0,
      archSpillFlow: 0,
      archScaleN: 0,
      // 潜水艇动态动画
      subY: 165,
      subVy: 0,
      subBallastVisual: 0.35,
      subValveMode: null, // 'flood' | 'blow' | null
      subValveTimer: 0,
      propAngle: 0,
    };

    // 直接画布拖拽状态
    this.drag = {
      active: false,
      pointerId: null,
      kind: null, // 'tankObject' | 'archBlock' | 'submarine'
      offsetY: 0,
      instSubmerged: 0,
      instWaterMl: BASE_WATER_ML,
      instBuoyN: 0,
      handForceN: 0,
      lastBubbleAt: 0,
    };

    // 定格对照快照
    this.snapshot = null;
    this.poeRevealedForKey = new Set();
    this.particles = []; // 水花、气泡、盐粒、溢水滴

    // 阀门长按定时器
    this.valveHoldTimer = null;
    this.valveRepeatTimer = null;

    this.bindDOM();
    this.initProWorkbench();
    this.bindEvents();
    this.bindCanvasInteractions();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src) {
    return {
      tankMode: src.tankMode || 'single',
      liquid: src.liquid || 'water',
      saltSpoons: Number(src.saltSpoons) || 0,
      towerLiquids: Array.isArray(src.towerLiquids) ? [...src.towerLiquids] : [],
      activeObject: src.activeObject || null,
      boatShape: Number(src.boatShape) || 0,
      marbleCount: Number(src.marbleCount) || 0,
      archBlock: src.archBlock || 'aluminum',
      archCustomDensity: Number.isFinite(Number(src.archCustomDensity)) ? Number(src.archCustomDensity) : 2.00,
      archImmersion: Number.isFinite(Number(src.archImmersion)) ? Number(src.archImmersion) : 0,
      subBallast: Number.isFinite(Number(src.subBallast)) ? Number(src.subBallast) : 0.35,
      subLiquid: src.subLiquid || 'water',
      testedObjects: Array.isArray(src.testedObjects) ? [...src.testedObjects] : [],
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeSceneMode() {
    if (this.isSandbox) return this.lab.tankMode || 'single';
    const cfg = this.currentConfig();
    if (cfg.scene === 'tower') return 'tower';
    return 'single';
  }

  isTowerView() {
    return this.activeSceneMode() === 'tower';
  }

  isArchimedesView() {
    return this.activeSceneMode() === 'archimedes';
  }

  isSubmarineView() {
    return this.activeSceneMode() === 'submarine';
  }

  getArchimedesBlock() {
    if (this.lab.archBlock === 'custom') {
      return createCustomArchimedesBlock(this.lab.archCustomDensity, 100);
    }
    return ARCHIMEDES_BLOCKS[this.lab.archBlock] || ARCHIMEDES_BLOCKS.aluminum;
  }

  getArchimedesSnapshot() {
    const block = this.getArchimedesBlock();
    const liquidId = this.lab.liquid || 'water';
    const fluidDensity = liquidId === 'saltwater'
      ? computeSaltWaterDensity(this.lab.saltSpoons)
      : (LIQUIDS[liquidId]?.density || 1.00);
    const result = computeSpringScaleImmersion(block, fluidDensity, this.lab.archImmersion);
    return { block, liquidId, fluidDensity, ...result };
  }

  getSubmarineSnapshot() {
    const liquidId = this.lab.subLiquid === 'saltwater' ? 'saltwater' : 'water';
    const fluidDensity = liquidId === 'saltwater' ? 1.20 : 1.00;
    const result = computeSubmarineBallast(this.lab.subBallast, fluidDensity);
    const depthPx = Math.max(0, this.anim.subY - SUB_TANK.surfaceY);
    const depthCm = depthPx / PX_PER_CM;
    const pressure = computeHydrostaticPressure(depthCm, fluidDensity);
    return { liquidId, depthCm, pressurePa: pressure.pressurePa, ...result };
  }

  getTowerBuoyancyN(snap) {
    if (!snap?.buoyancy) return 0;
    if (!snap.towerLayer || snap.towerLayer.position !== 'bottom') {
      return snap.buoyancy.weightN;
    }
    const layers = getSortedTowerLayers(this.lab.towerLiquids);
    const bottomLiq = layers[layers.length - 1];
    const bottomDensity = bottomLiq ? bottomLiq.density : 1.0;
    return Math.min(snap.buoyancy.weightN, ((bottomDensity * snap.buoyancy.volumeCm3) / 1000) * GRAVITY);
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

    this.elForceToggle = document.getElementById('force-toggle-btn');
    this.elStateBadge = document.getElementById('state-badge');
    this.elDensityBadge = document.getElementById('density-badge');
    this.elDisplacedBadge = document.getElementById('displaced-badge');

    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');
    this.elBuoyancyChartMount = document.getElementById('buoyancy-chart-mount');
    this.elSubmergedChartMount = document.getElementById('submerged-chart-mount');
    this.elDataNotebookMount = document.getElementById('data-notebook-mount');
    this.elGuideScienceList = document.getElementById('guide-science-list');

    // 控件组
    this.elCtrlSandboxMode = document.getElementById('ctrl-sandbox-mode');
    this.elSandboxModeVal = document.getElementById('sandbox-mode-val');
    this.elModeSingleBtn = document.getElementById('mode-single-btn');
    this.elModeTowerBtn = document.getElementById('mode-tower-btn');
    this.elModeArchBtn = document.getElementById('mode-archimedes-btn');
    this.elModeSubBtn = document.getElementById('mode-submarine-btn');

    // 阿基米德称重台控件
    this.elCtrlArchimedes = document.getElementById('ctrl-archimedes');
    this.elArchBlockVal = document.getElementById('arch-block-val');
    this.elArchBlockBtns = document.getElementById('arch-block-btns');
    this.elArchCustomRow = document.getElementById('arch-custom-row');
    this.elArchDensityVal = document.getElementById('arch-density-val');
    this.elArchDensitySlider = document.getElementById('arch-density-slider');
    this.elArchDensityDec = document.getElementById('arch-density-dec');
    this.elArchDensityInc = document.getElementById('arch-density-inc');
    this.elArchImmersionVal = document.getElementById('arch-immersion-val');
    this.elArchImmersionSlider = document.getElementById('arch-immersion-slider');
    this.elArchImm0 = document.getElementById('arch-imm-0');
    this.elArchImm50 = document.getElementById('arch-imm-50');
    this.elArchImm100 = document.getElementById('arch-imm-100');
    this.elArchProofBanner = document.getElementById('arch-proof-banner');

    // 潜水艇压载水舱控件
    this.elCtrlSubmarine = document.getElementById('ctrl-submarine');
    this.elSubBallastVal = document.getElementById('sub-ballast-val');
    this.elSubFloodBtn = document.getElementById('sub-flood-btn');
    this.elSubBlowBtn = document.getElementById('sub-blow-btn');
    this.elSubBallastSlider = document.getElementById('sub-ballast-slider');
    this.elSubNeutralBtn = document.getElementById('sub-neutral-btn');
    this.elSubEnvWater = document.getElementById('sub-env-water');
    this.elSubEnvSalt = document.getElementById('sub-env-salt');

    this.elCtrlLiquid = document.getElementById('ctrl-liquid');
    this.elLiquidVal = document.getElementById('liquid-value');
    this.elLiquidBtns = document.getElementById('liquid-buttons');

    this.elCtrlTowerPour = document.getElementById('ctrl-tower-pour');
    this.elTowerCountVal = document.getElementById('tower-count-val');
    this.elTowerPourBtns = document.getElementById('tower-pour-buttons');
    this.elTowerClearBtn = document.getElementById('tower-clear-btn');

    this.elCtrlSalt = document.getElementById('ctrl-salt');
    this.elSaltVal = document.getElementById('salt-value');
    this.elSaltAddBtn = document.getElementById('salt-add-btn');
    this.elSaltDiluteBtn = document.getElementById('salt-dilute-btn');
    this.elSaltMeterFill = document.getElementById('salt-meter-fill');

    this.elCtrlObjects = document.getElementById('ctrl-objects');
    this.elObjectGrid = document.getElementById('object-grid');
    this.elRemoveObjBtn = document.getElementById('remove-obj-btn');

    this.elCtrlClay = document.getElementById('ctrl-clay');
    this.elClayStageVal = document.getElementById('clay-stage-val');
    this.elClaySlider = document.getElementById('clay-slider');
    this.elClayDec = document.getElementById('clay-dec');
    this.elClayInc = document.getElementById('clay-inc');
    this.elClayMetrics = document.getElementById('clay-metrics');

    this.elCtrlMarbles = document.getElementById('ctrl-marbles');
    this.elMarbleVal = document.getElementById('marble-value');
    this.elMarbleAddBtn = document.getElementById('marble-add-btn');
    this.elMarbleSubBtn = document.getElementById('marble-sub-btn');
    this.elMarbleDots = document.getElementById('marble-tray-dots');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceTitle = document.getElementById('choice-title');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleK1 = document.getElementById('tele-k1');
    this.elTeleK2 = document.getElementById('tele-k2');
    this.elTeleK3 = document.getElementById('tele-k3');
    this.elTeleK4 = document.getElementById('tele-k4');
    this.elTeleWeight = document.getElementById('tele-weight');
    this.elTeleBuoy = document.getElementById('tele-buoy');
    this.elTeleMaxBuoy = document.getElementById('tele-max-buoy');
    this.elTeleLevel = document.getElementById('tele-level');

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
      labCode: 'PHY-04',
      discipline: '流体与浮力',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 实验操控',
          data: '📊 密度曲线与记录',
          guide: '📖 阿基米德原理',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updateLiveCharts();
            this.buoyancyChart?.render();
            this.submergedChart?.render();
          } else if (tabId === 'guide') {
            this.renderGuideScienceList();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 30,
      allowSnapshot: true,
      snapshotLabel: '定格对照',
      allowProbeToggle: true,
      probeLabel: '密度水压探针',
      onStep: (dt) => {
        this.stepPhysics(dt, true);
        this.renderCanvas();
        this.probe?.refresh();
      },
      onSnapshot: (active) => this.handleSnapshotToggle(active),
      onProbeToggle: (active) => {
        this.probe?.setEnabled(active);
        if (active) this.probe?.refresh();
      },
    });

    this.predictGate = createPredictGate(this.elPredictMount, POE_PREDICTIONS[1]);

    this.probe = createCanvasProbe(this.canvas, {
      label: '密度/水压探针',
      style: 'crosshair',
      enabled: false,
      defaultPos: { nx: 0.44, ny: 0.68 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    this.buoyancyChart = createLiveChart(this.elBuoyancyChartMount, {
      title: '液体密度 ρ液 vs 浮力 F浮 曲线',
      xLabel: '液体密度 ρ液',
      xUnit: 'g/cm³',
      yLabel: '受力大小',
      yUnit: 'N',
      xRange: [0.6, 1.5],
      height: 168,
      series: [
        { id: 'buoy', label: '浮力 F浮', color: '#1d4ed8' },
        { id: 'weight', label: '重力 G重', color: '#ea580c', dashed: true },
        { id: 'now', label: '当前工况', color: '#15803d' },
      ],
    });

    this.submergedChart = createLiveChart(this.elSubmergedChartMount, {
      title: '液体密度 ρ液 vs 浸没比例 曲线',
      xLabel: '液体密度 ρ液',
      xUnit: 'g/cm³',
      yLabel: '浸没比例',
      yUnit: '%',
      xRange: [0.6, 1.5],
      yRange: [0, 106],
      height: 146,
      series: [
        { id: 'sub', label: '浸没比例 %', color: '#0f766e' },
        { id: 'now', label: '当前工况', color: '#dc2626' },
      ],
    });

    this.notebook = createDataNotebook(this.elDataNotebookMount, {
      title: '📋 浮力实验数据记录本',
      labTitle: '浮沉与密度实验室 (PHY-04)',
      columns: [
        { key: 'subject', label: '物体/模式' },
        { key: 'rho', label: '液体密度', unit: 'g/cm³' },
        { key: 'weight', label: '重力 G', unit: 'N' },
        { key: 'buoy', label: '浮力 F浮', unit: 'N' },
        { key: 'status', label: '浸没%/状态' },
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
    if (recBtn) recBtn.textContent = '＋ 记录本组浮力数据';

    // 构建阿基米德物块按钮
    this.elArchBlockBtns.innerHTML = '';
    for (const key of ['iron', 'aluminum', 'stone', 'wood', 'custom']) {
      const blk = ARCHIMEDES_BLOCKS[key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.archBlock = key;
      btn.textContent = `${blk.emoji} ${blk.name}`;
      this.elArchBlockBtns.appendChild(btn);
    }

    this.renderGuideScienceList();
  }

  captureNotebookRow() {
    const mode = this.activeSceneMode();
    if (mode === 'archimedes') {
      const a = this.getArchimedesSnapshot();
      const status = a.slack
        ? `浸${a.immersionPercent}% · 漂浮(F拉0)`
        : `浸${a.immersionPercent}% · F拉${a.tensionN.toFixed(2)}N`;
      return {
        subject: `称重:${a.block.name}`,
        rho: a.fluidDensity.toFixed(2),
        weight: a.weightAirN.toFixed(2),
        buoy: a.buoyancyN.toFixed(2),
        status,
      };
    }
    if (mode === 'submarine') {
      const s = this.getSubmarineSnapshot();
      return {
        subject: `潜艇(注水${s.ballastPercent}%)`,
        rho: s.fluidDensity.toFixed(2),
        weight: s.weightN.toFixed(2),
        buoy: s.actualBuoyancyN.toFixed(2),
        status: `ρ${s.averageDensity.toFixed(2)} · ${s.actionLabel}`,
      };
    }
    const snap = computeLabSnapshot(this.lab);
    if (mode === 'tower') {
      const name = snap.object ? `塔:${snap.object.name}` : `密度塔(${this.lab.towerLiquids.length}层)`;
      const towerBuoy = this.getTowerBuoyancyN(snap);
      return {
        subject: name,
        rho: snap.object ? `${snap.buoyancy.effectiveDensity.toFixed(2)}(物)` : '0.82-1.42',
        weight: snap.buoyancy ? snap.buoyancy.weightN.toFixed(2) : '0.00',
        buoy: snap.buoyancy ? towerBuoy.toFixed(2) : '0.00',
        status: snap.towerLayer ? snap.towerLayer.label : '未投物',
      };
    }
    if (!snap.object || !snap.buoyancy) {
      return {
        subject: '空水箱',
        rho: snap.fluidDensity.toFixed(2),
        weight: '0.00',
        buoy: '0.00',
        status: `液面 ${BASE_WATER_ML} mL`,
      };
    }
    const subPct = Math.round(snap.buoyancy.submergedRatio * 100);
    const label = STATE_LABELS[snap.buoyancy.state].label;
    const objLabel = snap.object.id === 'clayBoat'
      ? `橡皮泥船(${this.lab.marbleCount}珠)`
      : snap.object.name;
    return {
      subject: objLabel,
      rho: snap.fluidDensity.toFixed(2),
      weight: snap.buoyancy.weightN.toFixed(2),
      buoy: snap.buoyancy.actualBuoyancyN.toFixed(2),
      status: `${subPct}% · ${label}`,
    };
  }

  buildNotebookSummary(rows) {
    if (!rows || rows.length === 0) {
      return '尚未记录实验数据。尝试切换不同物体、液体或浸没深度并点击「＋ 记录本组浮力数据」，对比阿基米德浮力变化规律！';
    }
    const pinned = rows.find((r) => r._pinned);
    const floatCount = rows.filter((r) => String(r.status).includes('漂浮') || String(r.status).includes('上浮')).length;
    const sinkCount = rows.filter((r) => String(r.status).includes('沉底') || String(r.status).includes('下潜')).length;
    const parts = [
      `本次共采集 ${rows.length} 组流体浮力实测数据（浮/上浮 ${floatCount} 组，沉/下潜 ${sinkCount} 组）。`,
      '实验数据验证了阿基米德核心规律：浮力 F浮 = ρ液·g·V排 = G空 - F拉 = G排水，且物体浮沉取决于平均密度与液体密度的大小对比。',
    ];
    if (pinned) {
      parts.push(`当前参考对比组 [A]：${pinned.subject}（液密 ${pinned.rho} g/cm³，G=${pinned.weight} N，F浮=${pinned.buoy} N，${pinned.status}）。`);
    }
    return parts.join('');
  }

  renderGuideScienceList() {
    if (!this.elGuideScienceList) return;
    const unlockedIds = Object.keys(this.progress)
      .map(Number)
      .filter((id) => Number.isInteger(id) && id >= 1 && id <= LEVELS.length)
      .sort((a, b) => a - b);

    this.workbench?.setGuideBadge(unlockedIds.length);
    if (unlockedIds.length === 0) {
      this.elGuideScienceList.innerHTML = '<div class="guide-empty">完成任意关卡后，对应的阿基米德科学原理卡将自动收录在这里，方便随时复盘对照！</div>';
      return;
    }

    this.elGuideScienceList.innerHTML = '';
    for (const id of unlockedIds) {
      const lv = LEVELS.find((item) => item.id === id);
      if (!lv?.scienceCard) continue;
      const card = document.createElement('div');
      card.className = 'guide-unlocked-item';
      const head = document.createElement('div');
      head.className = 'guide-unlocked-head';
      head.textContent = `第 ${lv.id} 关 · ${lv.scienceCard.title}`;
      const body = document.createElement('div');
      body.className = 'guide-unlocked-body';
      body.textContent = lv.scienceCard.body;
      const eq = document.createElement('div');
      eq.className = 'guide-unlocked-formula';
      eq.textContent = lv.scienceCard.formula;
      card.appendChild(head);
      card.appendChild(body);
      card.appendChild(eq);
      this.elGuideScienceList.appendChild(card);
    }
  }

  syncPredictGateForCurrent() {
    if (!this.predictGate) return;
    const key = this.isSandbox ? `sandbox_${this.activeSceneMode()}` : LEVELS[this.levelIdx].id;
    const spec = POE_PREDICTIONS[key] || POE_PREDICTIONS[1];
    this.predictGate.setQuestion(spec);
    if (this.poeRevealedForKey.has(key)) {
      this.predictGate.reveal(spec.correctId, spec.explain);
    }
  }

  revealCurrentPredictGate() {
    if (!this.predictGate) return;
    const key = this.isSandbox ? `sandbox_${this.activeSceneMode()}` : LEVELS[this.levelIdx].id;
    const spec = POE_PREDICTIONS[key];
    if (!spec) return;
    this.poeRevealedForKey.add(key);
    this.predictGate.reveal(spec.correctId, spec.explain);
  }

  handleSnapshotToggle(active) {
    if (!active) {
      this.snapshot = null;
      this.buoyancyChart?.clearGhost();
      this.submergedChart?.clearGhost();
      return;
    }

    const mode = this.activeSceneMode();
    if (mode === 'archimedes') {
      const a = this.getArchimedesSnapshot();
      this.snapshot = {
        mode,
        label: `📌 ${a.block.name} ${a.immersionPercent}%`,
        immersion: a.immersionRatio,
        tensionN: a.tensionN,
        displacedMl: a.displacedMl,
        blockY: this.getArchimedesBlockY(a.immersionRatio),
      };
      this.buoyancyChart?.pinGhost('buoy', `对照:${a.block.name}`);
      this.submergedChart?.pinGhost('sub', `对照:${a.block.name}`);
    } else if (mode === 'submarine') {
      const s = this.getSubmarineSnapshot();
      this.snapshot = {
        mode,
        label: `📌 潜艇 ${s.ballastPercent}% (ρ${s.averageDensity.toFixed(2)})`,
        subY: this.anim.subY,
        ballast: s.ballastRatio,
        averageDensity: s.averageDensity,
      };
      this.buoyancyChart?.pinGhost('buoy', `对照:注水${s.ballastPercent}%`);
      this.submergedChart?.pinGhost('sub', `对照:注水${s.ballastPercent}%`);
    } else if (mode === 'single') {
      const snap = computeLabSnapshot(this.lab);
      const name = snap.object ? snap.object.name : '空水箱';
      this.snapshot = {
        mode,
        label: `📌 ${name} · ${snap.waterLevelMl.toFixed(0)}mL`,
        waterMl: this.anim.waterMl,
        objY: this.anim.objY,
        hasObject: Boolean(snap.object),
      };
      this.buoyancyChart?.pinGhost('buoy', `对照:${name}`);
      this.submergedChart?.pinGhost('sub', `对照:${name}`);
    } else {
      const snap = computeLabSnapshot(this.lab);
      const name = snap.object ? snap.object.name : '密度塔';
      this.snapshot = {
        mode,
        label: `📌 ${name}`,
        objY: this.anim.objY,
        hasObject: Boolean(snap.object),
      };
      this.buoyancyChart?.pinGhost('buoy', `对照:${name}`);
      this.submergedChart?.pinGhost('sub', `对照:${name}`);
    }
    sound.playClick();
  }

  sampleProbeAt(nx, ny) {
    const x = nx * W;
    const y = ny * H;
    const mode = this.activeSceneMode();

    if (mode === 'tower') {
      const layers = getSortedTowerLayers(this.lab.towerLiquids);
      const totalH = TOWER.bottomY - TOWER.topY;
      const layerH = Math.min(62, totalH / Math.max(3, layers.length || 3));
      const stackH = layerH * layers.length;
      const topY = TOWER.bottomY - stackH;

      if (layers.length > 0 && x >= TOWER.x && x <= TOWER.x + TOWER.w && y >= topY && y <= TOWER.bottomY) {
        const depthCm = (y - topY) / PX_PER_CM;
        const cols = layers.map((l) => ({
          id: l.id,
          name: l.name,
          density: l.density,
          thicknessCm: layerH / PX_PER_CM,
        }));
        const res = computeHydrostaticPressure(depthCm, 1.00, cols);
        const layerObj = LIQUIDS[res.layerId] || layers[res.layerIndex];
        const accentMap = {
          oil: '#fbbf24',
          water: '#38bdf8',
          saltwater: '#2dd4bf',
          honey: '#fb923c',
        };
        return {
          valueText: `${layerObj?.shortName || res.layerName} ${res.localDensity.toFixed(2)} · ${res.pressurePa.toFixed(0)} Pa`,
          subText: `h=${res.depthCm.toFixed(1)}cm · 第${res.layerIndex + 1}层 (g/cm³)`,
          accent: accentMap[res.layerId] || '#38bdf8',
        };
      }
      return {
        valueText: '空气 · 0 Pa',
        subText: '拖入密度塔测分层密度与水压',
        accent: '#94a3b8',
      };
    }

    if (mode === 'archimedes') {
      const a = this.getArchimedesSnapshot();
      // 溢水杯内液体
      if (x >= ARCH.canX && x <= ARCH.canX + ARCH.canW && y >= ARCH.spoutY && y <= ARCH.canY + ARCH.canH) {
        const depthCm = (y - ARCH.spoutY) / PX_PER_CM;
        const p = computeHydrostaticPressure(depthCm, a.fluidDensity);
        return {
          valueText: `ρ ${a.fluidDensity.toFixed(2)} · ${p.pressurePa.toFixed(0)} Pa`,
          subText: `溢水杯 h=${p.depthCm.toFixed(1)}cm · P=ρgh`,
          accent: '#38bdf8',
        };
      }
      // 接水小量筒内液体
      const fillH = clamp(this.anim.archSpillMl / 140, 0, 1) * (ARCH.cylH - 10);
      const cylSurfY = ARCH.cylY + ARCH.cylH - fillH;
      if (fillH > 1 && x >= ARCH.cylX && x <= ARCH.cylX + ARCH.cylW && y >= cylSurfY && y <= ARCH.cylY + ARCH.cylH) {
        const depthCm = (y - cylSurfY) / PX_PER_CM;
        const p = computeHydrostaticPressure(depthCm, a.fluidDensity);
        return {
          valueText: `溢出液 ${a.fluidDensity.toFixed(2)} · ${p.pressurePa.toFixed(0)} Pa`,
          subText: `V排=${a.displacedMl.toFixed(1)}mL · h=${p.depthCm.toFixed(1)}cm`,
          accent: '#2dd4bf',
        };
      }
      return {
        valueText: '空气 · 0 Pa',
        subText: '移入溢水杯或量筒液面下测压',
        accent: '#94a3b8',
      };
    }

    if (mode === 'submarine') {
      const s = this.getSubmarineSnapshot();
      if (x >= SUB_TANK.x && x <= SUB_TANK.x + SUB_TANK.w && y >= SUB_TANK.surfaceY && y <= SUB_TANK.bottomY) {
        const depthCm = (y - SUB_TANK.surfaceY) / PX_PER_CM;
        const p = computeHydrostaticPressure(depthCm, s.fluidDensity);
        return {
          valueText: `ρ ${s.fluidDensity.toFixed(2)} · ${p.pressurePa.toFixed(0)} Pa`,
          subText: `水深 h=${p.depthCm.toFixed(1)}cm · P=ρgh`,
          accent: s.liquidId === 'saltwater' ? '#2dd4bf' : '#38bdf8',
        };
      }
      return {
        valueText: '海面空气 · 0 Pa',
        subText: '拖入海面下测静水压强 P=ρgh',
        accent: '#94a3b8',
      };
    }

    // 单液实验箱 / 造船水箱
    const snap = computeLabSnapshot(this.lab);
    const surfaceY = this.getTankSurfaceY(this.anim.waterMl);
    if (x >= TANK.x && x <= TANK.x + TANK.w && y >= surfaceY && y <= TANK.bottomY) {
      const depthCm = (y - surfaceY) / PX_PER_CM;
      const p = computeHydrostaticPressure(depthCm, snap.fluidDensity);
      const accentMap = {
        oil: '#fbbf24',
        water: '#38bdf8',
        saltwater: '#2dd4bf',
        honey: '#fb923c',
      };
      return {
        valueText: `ρ ${snap.fluidDensity.toFixed(2)} g/cm³ · ${p.pressurePa.toFixed(0)} Pa`,
        subText: `h=${p.depthCm.toFixed(1)}cm · P=ρgh`,
        accent: accentMap[snap.liquidId] || '#38bdf8',
      };
    }
    return {
      valueText: '空气 · 0 Pa',
      subText: '拖入水箱液面下测密度与水压',
      accent: '#94a3b8',
    };
  }

  updateLiveCharts() {
    if (!this.buoyancyChart || !this.submergedChart) return;
    const mode = this.activeSceneMode();

    if (mode === 'archimedes') {
      const a = this.getArchimedesSnapshot();
      const buoyPts = [];
      const weightPts = [];
      const subPts = [];
      for (let i = 0; i <= 36; i++) {
        const rho = 0.6 + (0.9 * i) / 36;
        const s = computeSpringScaleImmersion(a.block, rho, a.immersionRatio);
        buoyPts.push({ x: Number(rho.toFixed(3)), y: s.buoyancyN });
        weightPts.push({ x: Number(rho.toFixed(3)), y: s.weightAirN });
        const pct = s.weightAirN > 0 ? Math.min(100, (s.buoyancyN / s.weightAirN) * 100) : 0;
        subPts.push({ x: Number(rho.toFixed(3)), y: Number(pct.toFixed(1)) });
      }
      this.buoyancyChart.setSeriesData('buoy', buoyPts);
      this.buoyancyChart.setSeriesData('weight', weightPts);
      this.buoyancyChart.setSeriesData('now', [{ x: a.fluidDensity, y: a.buoyancyN }]);
      this.submergedChart.setSeriesData('sub', subPts);
      this.submergedChart.setSeriesData('now', [{
        x: a.fluidDensity,
        y: a.weightAirN > 0 ? Math.min(100, (a.buoyancyN / a.weightAirN) * 100) : 0,
      }]);
      return;
    }

    if (mode === 'submarine') {
      const s = this.getSubmarineSnapshot();
      const buoyPts = [];
      const weightPts = [];
      const subPts = [];
      for (let i = 0; i <= 36; i++) {
        const rho = 0.6 + (0.9 * i) / 36;
        const sim = computeSubmarineBallast(this.lab.subBallast, rho);
        buoyPts.push({ x: Number(rho.toFixed(3)), y: sim.actualBuoyancyN });
        weightPts.push({ x: Number(rho.toFixed(3)), y: sim.weightN });
        subPts.push({ x: Number(rho.toFixed(3)), y: Number((sim.submergedRatio * 100).toFixed(1)) });
      }
      this.buoyancyChart.setSeriesData('buoy', buoyPts);
      this.buoyancyChart.setSeriesData('weight', weightPts);
      this.buoyancyChart.setSeriesData('now', [{ x: s.fluidDensity, y: s.actualBuoyancyN }]);
      this.submergedChart.setSeriesData('sub', subPts);
      this.submergedChart.setSeriesData('now', [{ x: s.fluidDensity, y: Number((s.submergedRatio * 100).toFixed(1)) }]);
      return;
    }

    const snap = computeLabSnapshot(this.lab);
    if (!snap.object || !snap.buoyancy) {
      this.buoyancyChart.setSeriesData('buoy', []);
      this.buoyancyChart.setSeriesData('weight', []);
      this.buoyancyChart.setSeriesData('now', []);
      this.submergedChart.setSeriesData('sub', []);
      this.submergedChart.setSeriesData('now', []);
      return;
    }

    const curves = computeDensityCurvePoints(snap.object, snap.extraCargoG, 0.6, 1.5, 36);
    const liveRho = clamp(snap.fluidDensity, 0.6, 1.5);
    const liveBuoy = this.drag.active && this.drag.kind === 'tankObject'
      ? this.drag.instBuoyN
      : snap.buoyancy.actualBuoyancyN;
    const liveSubPct = this.drag.active && this.drag.kind === 'tankObject'
      ? this.drag.instSubmerged * 100
      : snap.buoyancy.submergedRatio * 100;

    this.buoyancyChart.setSeriesData('buoy', curves.buoyancyPoints);
    this.buoyancyChart.setSeriesData('weight', curves.weightPoints);
    this.buoyancyChart.setSeriesData('now', [{ x: liveRho, y: Number(liveBuoy.toFixed(3)) }]);
    this.submergedChart.setSeriesData('sub', curves.submergedPoints);
    this.submergedChart.setSeriesData('now', [{ x: liveRho, y: Number(liveSubPct.toFixed(1)) }]);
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

    this.elForceToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleForceArrows();
    });

    // 沙盒 4 装置切换
    this.elModeSingleBtn.addEventListener('click', () => this.setSandboxTankMode('single'));
    this.elModeTowerBtn.addEventListener('click', () => this.setSandboxTankMode('tower'));
    this.elModeArchBtn.addEventListener('click', () => this.setSandboxTankMode('archimedes'));
    this.elModeSubBtn.addEventListener('click', () => this.setSandboxTankMode('submarine'));

    // 阿基米德称重台交互
    this.elArchBlockBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-arch-block]');
      if (!btn) return;
      sound.playClick();
      this.lab.archBlock = btn.dataset.archBlock;
      this.syncUI();
    });

    this.elArchDensitySlider.addEventListener('input', () => {
      this.lab.archBlock = 'custom';
      this.lab.archCustomDensity = clamp(Number(this.elArchDensitySlider.value), 0.4, 8.0);
      this.syncUI();
    });

    this.elArchDensityDec.addEventListener('click', () => {
      sound.playClick();
      this.lab.archBlock = 'custom';
      this.lab.archCustomDensity = clamp(Math.round((this.lab.archCustomDensity - 0.2) * 100) / 100, 0.4, 8.0);
      this.syncUI();
    });

    this.elArchDensityInc.addEventListener('click', () => {
      sound.playClick();
      this.lab.archBlock = 'custom';
      this.lab.archCustomDensity = clamp(Math.round((this.lab.archCustomDensity + 0.2) * 100) / 100, 0.4, 8.0);
      this.syncUI();
    });

    this.elArchImmersionSlider.addEventListener('input', () => {
      this.setArchimedesImmersion(Number(this.elArchImmersionSlider.value) / 100, true);
    });
    this.elArchImm0.addEventListener('click', () => this.setArchimedesImmersion(0, false));
    this.elArchImm50.addEventListener('click', () => this.setArchimedesImmersion(0.5, false));
    this.elArchImm100.addEventListener('click', () => this.setArchimedesImmersion(1, false));

    // 潜水艇压载水舱交互（支持单击 + 长按连续注水/排水）
    const bindValveHold = (btn, stepDelta, modeName) => {
      const stopHold = () => {
        clearTimeout(this.valveHoldTimer);
        clearInterval(this.valveRepeatTimer);
        this.valveHoldTimer = null;
        this.valveRepeatTimer = null;
      };
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        stopHold();
        this.valveHoldTimer = setTimeout(() => {
          this.valveRepeatTimer = setInterval(() => {
            this.adjustSubmarineBallast(stepDelta > 0 ? 0.02 : -0.02, modeName, true);
          }, 85);
        }, 240);
      });
      btn.addEventListener('pointerup', stopHold);
      btn.addEventListener('pointerleave', stopHold);
      btn.addEventListener('pointercancel', stopHold);
      btn.addEventListener('click', () => {
        stopHold();
        this.adjustSubmarineBallast(stepDelta, modeName, false);
      });
    };
    bindValveHold(this.elSubFloodBtn, 0.05, 'flood');
    bindValveHold(this.elSubBlowBtn, -0.05, 'blow');

    this.elSubBallastSlider.addEventListener('input', () => {
      const prev = this.lab.subBallast;
      const next = clamp(Number(this.elSubBallastSlider.value) / 100, 0, 1);
      this.setSubmarineBallast(next, next >= prev ? 'flood' : 'blow', true);
    });

    this.elSubNeutralBtn.addEventListener('click', () => {
      const sub = this.getSubmarineSnapshot();
      sound.playClick();
      this.setSubmarineBallast(sub.neutralBallastRatio, null, false);
      this.setFeedback(
        `⚖️ 已自动配平压载水舱至 ${Math.round(sub.neutralBallastRatio * 100)}%！此时 ρ艇 = ρ液 = ${sub.fluidDensity.toFixed(2)} g/cm³，潜艇将稳稳悬浮！`,
        'ok',
      );
    });

    this.elSubEnvWater.addEventListener('click', () => {
      sound.playLiquidPour();
      this.lab.subLiquid = 'water';
      this.anim.waveAmp = this.reducedMotion ? 0 : 4.5;
      this.syncUI();
    });
    this.elSubEnvSalt.addEventListener('click', () => {
      sound.playLiquidPour();
      this.lab.subLiquid = 'saltwater';
      this.anim.waveAmp = this.reducedMotion ? 0 : 4.5;
      this.syncUI();
    });

    // 液体选择
    this.elLiquidBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-liquid]');
      if (!btn) return;
      this.selectLiquid(btn.dataset.liquid);
    });

    // 密度塔倒液
    this.elTowerPourBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pour]');
      if (!btn) return;
      this.pourTowerLiquid(btn.dataset.pour);
    });

    this.elTowerClearBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.towerLiquids = [];
      this.lab.activeObject = null;
      this.syncUI();
      this.setFeedback('量筒已清空，重新倒入不同液体观察分层吧！', '');
    });

    // 盐罐控制
    this.elSaltAddBtn.addEventListener('click', () => this.adjustSalt(1));
    this.elSaltDiluteBtn.addEventListener('click', () => this.adjustSalt(-1));

    // 物体托盘
    this.elObjectGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-object]');
      if (!btn) return;
      this.dropObject(btn.dataset.object);
    });

    this.elRemoveObjBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.activeObject = null;
      this.lab.marbleCount = 0;
      this.syncUI();
    });

    // 橡皮泥塑形
    this.elClaySlider.addEventListener('input', () => {
      this.setBoatShape(Number(this.elClaySlider.value), true);
    });
    this.elClayDec.addEventListener('click', () => {
      this.setBoatShape(this.lab.boatShape - 10, false);
    });
    this.elClayInc.addEventListener('click', () => {
      this.setBoatShape(this.lab.boatShape + 10, false);
    });

    // 弹珠载重
    this.elMarbleAddBtn.addEventListener('click', () => this.adjustMarbles(1));
    this.elMarbleSubBtn.addEventListener('click', () => this.adjustMarbles(-1));

    // 科学结论选项
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.syncUI();
    });

    // 提交、提示、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.verifyMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => this.resetCurrent());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.openSandbox('single');
      }
    });

    // 键盘无障碍与快捷操作
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      const inRange = tag === 'INPUT' && document.activeElement.type === 'range';

      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        sound.playClick();
        this.toggleForceArrows();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.resetCurrent();
        return;
      }
      if ((e.key === 'h' || e.key === 'H') && !this.isSandbox) {
        e.preventDefault();
        this.showHint();
        return;
      }
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (!this.isSandbox) {
          e.preventDefault();
          if (this.solved && this.levelIdx < LEVELS.length - 1) {
            this.loadLevel(this.levelIdx + 1, true);
          } else {
            this.verifyMission();
          }
        }
        return;
      }

      if (inRange) return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        if (this.isArchimedesView()) {
          e.preventDefault();
          this.setArchimedesImmersion(this.lab.archImmersion + delta * 0.05, false);
        } else if (this.isSubmarineView()) {
          e.preventDefault();
          this.adjustSubmarineBallast(delta * 0.05, delta > 0 ? 'flood' : 'blow', false);
        } else if (!this.elCtrlClay.hidden) {
          e.preventDefault();
          this.setBoatShape(this.lab.boatShape + delta * 5, false);
        } else if (!this.elCtrlSalt.hidden) {
          e.preventDefault();
          this.adjustSalt(delta);
        } else if (!this.elCtrlLiquid.hidden) {
          e.preventDefault();
          const liqs = this.currentConfig().availableLiquids || ['oil', 'water', 'saltwater', 'honey'];
          const idx = Math.max(0, liqs.indexOf(this.lab.liquid));
          const next = liqs[(idx + delta + liqs.length) % liqs.length];
          this.selectLiquid(next);
        }
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !this.elCtrlMarbles.hidden) {
        e.preventDefault();
        this.adjustMarbles(e.key === 'ArrowUp' ? 1 : -1);
      }
    });
  }

  // ==================== 画布直接拖拽交互 ====================

  clientToCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  getArchimedesBlockY(ratio = this.lab.archImmersion) {
    const halfH = ARCH.blockH / 2;
    return lerp(ARCH.spoutY - halfH - 8, ARCH.spoutY + halfH + 10, clamp(ratio, 0, 1));
  }

  hitTestCanvasDraggable(x, y) {
    const mode = this.activeSceneMode();
    if (mode === 'single') {
      const snap = computeLabSnapshot(this.lab);
      if (!snap.object) return null;
      const cx = TANK.x + TANK.w / 2;
      const cy = this.anim.objY;
      const rx = snap.object.id === 'clayBoat' ? 88 : 48;
      const ry = 40;
      if (Math.abs(x - cx) <= rx && Math.abs(y - cy) <= ry) return 'tankObject';
      return null;
    }
    if (mode === 'archimedes') {
      const cy = this.getArchimedesBlockY();
      if (Math.abs(x - ARCH.cx) <= 44 && Math.abs(y - cy) <= 42) return 'archBlock';
      return null;
    }
    if (mode === 'submarine') {
      if (Math.abs(x - SUB_TANK.cx) <= 78 && Math.abs(y - this.anim.subY) <= 38) return 'submarine';
      return null;
    }
    return null;
  }

  bindCanvasInteractions() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const { x, y } = this.clientToCanvas(e.clientX, e.clientY);
      const hit = this.hitTestCanvasDraggable(x, y);
      if (!hit) return;

      e.preventDefault();
      this.drag.active = true;
      this.drag.pointerId = e.pointerId;
      this.drag.kind = hit;
      if (hit === 'tankObject') {
        this.drag.offsetY = this.anim.objY - y;
      } else if (hit === 'archBlock') {
        this.drag.offsetY = this.getArchimedesBlockY() - y;
      } else if (hit === 'submarine') {
        this.drag.offsetY = this.anim.subY - y;
      }
      this.canvas.classList.add('is-dragging');
      this.canvas.setPointerCapture?.(e.pointerId);
      sound.playClick();
      this.applyCanvasDragY(y + this.drag.offsetY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = this.clientToCanvas(e.clientX, e.clientY);
      if (!this.drag.active) {
        const hit = this.hitTestCanvasDraggable(x, y);
        this.canvas.classList.toggle('can-drag', Boolean(hit));
        return;
      }
      if (e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      this.applyCanvasDragY(y + this.drag.offsetY);
    });

    const endDrag = (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      const prevKind = this.drag.kind;
      const handForce = this.drag.handForceN;
      this.drag.active = false;
      this.drag.pointerId = null;
      this.drag.kind = null;
      this.canvas.classList.remove('is-dragging');
      this.canvas.releasePointerCapture?.(e.pointerId);

      if (prevKind === 'tankObject') {
        const snap = computeLabSnapshot(this.lab);
        if (snap.object && snap.buoyancy) {
          const surfaceY = this.getTankSurfaceY(this.anim.waterMl);
          // 浮力向上回弹或空中落水扑通水花
          if (handForce < -0.05) {
            this.anim.objVy = -clamp(Math.abs(handForce) * 140, 60, 220);
            this.anim.waveAmp = this.reducedMotion ? 0 : 6.5;
            sound.playSplash(false);
            this.spawnSplash(surfaceY, false);
          } else if (this.anim.objY < surfaceY - 12) {
            this.anim.hasPlunged = false;
            this.anim.objVy = 60;
          }
        }
        this.syncUI();
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  applyCanvasDragY(targetY) {
    if (this.drag.kind === 'tankObject') {
      const snap = computeLabSnapshot(this.lab);
      if (!snap.object || !snap.buoyancy) return;
      const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
      const minY = TANK.y + 8;
      const maxY = TANK.bottomY - objH / 2 - 3;
      const clampedY = clamp(targetY, minY, maxY);

      // 自洽迭代计算实时液面升高与浸入比例
      let surfY = this.getTankSurfaceY(BASE_WATER_ML);
      let instSub = 0;
      let instMl = BASE_WATER_ML;
      for (let i = 0; i < 3; i++) {
        instSub = clamp((clampedY + objH / 2 - surfY) / objH, 0, 1);
        instMl = BASE_WATER_ML + snap.buoyancy.volumeCm3 * instSub;
        surfY = this.getTankSurfaceY(instMl);
      }

      const instBuoyN = ((snap.fluidDensity * snap.buoyancy.volumeCm3 * instSub) / 1000) * GRAVITY;
      const handForceN = snap.buoyancy.weightN - instBuoyN; // >0 向上提拉，<0 向下抵抗浮力按压

      this.anim.objY = clampedY;
      this.anim.objVy = 0;
      this.anim.waterMl = instMl;
      this.anim.waveAmp = this.reducedMotion ? 0 : Math.max(this.anim.waveAmp, 2.2);

      this.drag.instSubmerged = instSub;
      this.drag.instWaterMl = instMl;
      this.drag.instBuoyN = instBuoyN;
      this.drag.handForceN = handForceN;

      // 向下硬按浮体时冒出阻力气泡并触发 POE 观察提示
      const now = performance.now();
      if (handForceN < -0.12 && now - this.drag.lastBubbleAt > 180) {
        this.drag.lastBubbleAt = now;
        this.spawnBubbles(TANK.x + TANK.w / 2, clampedY + objH * 0.25, 3);
        if (this.isSandbox && this.activeSceneMode() === 'single') {
          this.revealCurrentPredictGate();
        }
      }

      this.updateLiveDragHUD(snap);
      this.probe?.refresh();
      return;
    }

    if (this.drag.kind === 'archBlock') {
      const halfH = ARCH.blockH / 2;
      const minY = ARCH.spoutY - halfH - 8;
      const maxY = ARCH.spoutY + halfH + 10;
      const ratio = clamp((targetY - minY) / (maxY - minY), 0, 1);
      this.setArchimedesImmersion(ratio, true);
      return;
    }

    if (this.drag.kind === 'submarine') {
      this.anim.subY = clamp(targetY, SUB_TANK.surfaceY - 8, SUB_TANK.bottomY - 26);
      this.anim.subVy = 0;
      this.anim.waveAmp = this.reducedMotion ? 0 : 2.2;
      this.syncUI();
      this.probe?.refresh();
    }
  }

  updateLiveDragHUD(snap) {
    const dispMl = Math.max(0, this.drag.instWaterMl - BASE_WATER_ML);
    const subPct = Math.round(this.drag.instSubmerged * 100);
    this.elDisplacedBadge.textContent = `排水 +${dispMl.toFixed(0)} mL`;
    this.elStateBadge.className = 'status-pill state-suspend';
    if (this.drag.handForceN < -0.04) {
      this.elStateBadge.textContent = `✋ 下压抵浮力 · 浸 ${subPct}%`;
    } else if (this.drag.instSubmerged <= 0.02) {
      this.elStateBadge.textContent = '✋ 已提离水面';
    } else {
      this.elStateBadge.textContent = `✋ 手动控深 · 浸 ${subPct}%`;
    }
    this.elTeleWeight.textContent = `${snap.buoyancy.weightN.toFixed(2)} N`;
    this.elTeleBuoy.textContent = `${this.drag.instBuoyN.toFixed(2)} N`;
    this.elTeleMaxBuoy.textContent = `${snap.buoyancy.maxBuoyancyN.toFixed(2)} N`;
    this.elTeleLevel.textContent = `${this.drag.instWaterMl.toFixed(0)} mL`;
    this.updateLiveCharts();
  }

  // ==================== 导航与关卡切换 ====================

  toggleForceArrows() {
    this.showForces = !this.showForces;
    this.elForceToggle.classList.toggle('active', this.showForces);
    this.elForceToggle.setAttribute('aria-pressed', String(this.showForces));
    this.elForceToggle.textContent = this.showForces
      ? '⬆️⬇️ 受力矢量箭头：开'
      : '⬆️⬇️ 受力矢量箭头：关';
  }

  renderNav() {
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? -1 : LEVELS[this.levelIdx].chapter;
    const sbMode = this.lab.tankMode;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn' + (ch.id === activeChapter ? ' active' : '');
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}篇 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = 'chap-btn sandbox-tab' + (this.isSandbox && (sbMode === 'single' || sbMode === 'tower') ? ' active' : '');
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.openSandbox('single');
    });
    this.elChapterStrip.appendChild(sbBtn);

    const archBtn = document.createElement('button');
    archBtn.type = 'button';
    archBtn.className = 'chap-btn pro-tab' + (this.isSandbox && sbMode === 'archimedes' ? ' active' : '');
    archBtn.textContent = '⚖️ 阿基米德称重台';
    archBtn.addEventListener('click', () => {
      sound.playClick();
      this.openSandbox('archimedes');
    });
    this.elChapterStrip.appendChild(archBtn);

    const subBtn = document.createElement('button');
    subBtn.type = 'button';
    subBtn.className = 'chap-btn pro-tab' + (this.isSandbox && sbMode === 'submarine' ? ' active' : '');
    subBtn.textContent = '🚤 潜艇压载舱';
    subBtn.addEventListener('click', () => {
      sound.playClick();
      this.openSandbox('submarine');
    });
    this.elChapterStrip.appendChild(subBtn);

    // 关卡直选条 / 沙盒预设条
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      this.elLevelStrip.setAttribute('aria-label', '自由实验与专业装置预设');
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playSplash(false);
          this.lab = {
            ...this.cloneState(SANDBOX_MODE.initialState),
            ...preset.state,
            testedObjects: preset.state.activeObject ? [preset.state.activeObject] : [],
          };
          this.snapshot = null;
          this.timeCtrl?.setSnapshotActive(false);
          if (this.lab.tankMode === 'archimedes') {
            this.anim.archSpillMl = 0;
            this.anim.archSpillFlow = 0;
          } else if (this.lab.tankMode === 'submarine') {
            this.anim.subY = SUB_TANK.surfaceY + 26;
            this.anim.subVy = 0;
            this.anim.subBallastVisual = this.lab.subBallast;
          } else {
            this.triggerObjectPlunge();
          }
          this.renderNav();
          this.syncPredictGateForCurrent();
          this.syncUI();
          this.setFeedback(`💡 ${preset.tip}`, 'warn');
        });
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    this.elLevelStrip.setAttribute('aria-label', '当前篇章关卡直选');
    const chapterLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv-pill' + (idx === this.levelIdx ? ' active' : '');
      const starText = stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      btn.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${starText}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, true);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  loadLevel(idx, announceChapter = false) {
    const prevChapter = this.isSandbox ? -1 : LEVELS[this.levelIdx]?.chapter;
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = this.cloneState(level.initialState);
    this.particles = [];
    this.snapshot = null;
    this.timeCtrl?.setSnapshotActive(false);
    this.lastEventState = null;

    sound.stopVoice();
    this.snapPhysicsToEquilibrium();
    this.buildDynamicControls();
    this.renderNav();
    this.syncPredictGateForCurrent();
    this.syncUI();

    this.elScienceCard.hidden = true;
    this.setFeedback('观察玻璃水箱里的实时物理现象（可直接拖拽水中物体感受浮力），完成后点击“验证实验结果”！', '');

    if (announceChapter && level.chapter !== prevChapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  openSandbox(initialMode = 'single') {
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.lab.tankMode = initialMode;
    if (initialMode === 'archimedes') {
      this.lab.liquid = 'water';
      this.lab.archImmersion = 0;
      this.anim.archSpillMl = 0;
      this.anim.archSpillFlow = 0;
    } else if (initialMode === 'submarine') {
      this.lab.subBallast = 0.35;
      this.lab.subLiquid = 'water';
      this.anim.subY = SUB_TANK.surfaceY + 12;
      this.anim.subVy = 0;
      this.anim.subBallastVisual = 0.35;
    }
    this.particles = [];
    this.snapshot = null;
    this.timeCtrl?.setSnapshotActive(false);
    this.lastEventState = null;

    sound.stopVoice();
    this.snapPhysicsToEquilibrium();
    this.buildDynamicControls();
    this.renderNav();
    this.syncPredictGateForCurrent();
    this.syncUI();

    this.elScienceCard.hidden = true;
    if (initialMode === 'archimedes') {
      this.setFeedback('⚖️ 阿基米德称重验证台：直接拖动物块或拖动浸没滑块，观察弹簧测力计读数下降并验证 F浮 = G空 - F拉 = G排水！', 'warn');
    } else if (initialMode === 'submarine') {
      this.setFeedback('🚤 潜水艇压载水舱沙盒：按住「注水下潜」或「压缩空气排水」，观察平均密度越过 1.00 g/cm³ 时的动态浮沉与悬浮平衡！', 'warn');
    } else {
      this.setFeedback('自由实验台：试试直接把木块按进水底、加盐浮鸡蛋、打开密度水压探针，或切换阿基米德称重台与潜艇沙盒！', '');
      sound.speak('sandbox');
    }
  }

  resetCurrent() {
    sound.playClick();
    if (this.isSandbox) {
      this.openSandbox(this.lab.tankMode || 'single');
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  buildDynamicControls() {
    const cfg = this.currentConfig();

    const liqIds = cfg.availableLiquids || ['oil', 'water', 'saltwater', 'honey'];
    this.elLiquidBtns.innerHTML = '';
    this.elLiquidBtns.className = `seg-group ${liqIds.length === 4 ? 'four' : ''}`;
    for (const id of liqIds) {
      const liq = LIQUIDS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.liquid = id;
      btn.textContent = `${liq.emoji} ${liq.shortName}`;
      this.elLiquidBtns.appendChild(btn);
    }

    const towerIds = cfg.availableTowerLiquids || ['honey', 'water', 'saltwater', 'oil'];
    this.elTowerPourBtns.innerHTML = '';
    this.elTowerPourBtns.className = `seg-group ${towerIds.length === 4 ? 'four' : ''}`;
    for (const id of towerIds) {
      const liq = LIQUIDS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.pour = id;
      btn.textContent = `${liq.emoji} 倒${liq.shortName}`;
      this.elTowerPourBtns.appendChild(btn);
    }

    const objIds = cfg.availableObjects || [];
    this.elObjectGrid.innerHTML = '';
    for (const id of objIds) {
      const obj = OBJECTS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'object-btn';
      btn.dataset.object = id;
      btn.innerHTML = `<span class="obj-emoji">${obj.emoji}</span><span>${obj.name}</span><span class="obj-tested-dot" hidden>已测</span>`;
      this.elObjectGrid.appendChild(btn);
    }

    this.elChoiceList.innerHTML = '';
    if (Array.isArray(cfg.choices) && cfg.choices.length > 0) {
      this.elChoiceTitle.textContent = cfg.goal?.requiredTowerPrediction
        ? '🎯 勾选物体在密度塔中的停留位置'
        : '🔎 选出正确的科学结论';
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.dataset.choice = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        this.elChoiceList.appendChild(btn);
      }
    }
  }

  setSandboxTankMode(mode) {
    if (!this.isSandbox) return;
    sound.playClick();
    this.lab.tankMode = mode;
    this.snapshot = null;
    this.timeCtrl?.setSnapshotActive(false);

    if (mode === 'tower' && this.lab.towerLiquids.length === 0) {
      this.lab.towerLiquids = ['oil', 'water', 'saltwater', 'honey'];
    }
    if (mode === 'archimedes') {
      this.anim.archSpillMl = this.getArchimedesSnapshot().displacedMl;
      this.anim.archSpillFlow = 0;
      this.setFeedback('⚖️ 向下拖动物块或滑动浸没进度条，观察溢水杯排水与弹簧测力计读数同步变化！', 'warn');
    } else if (mode === 'submarine') {
      this.anim.subY = SUB_TANK.surfaceY + 26;
      this.anim.subVy = 0;
      this.anim.subBallastVisual = this.lab.subBallast;
      this.setFeedback('🚤 点击或长按「注水下潜 / 压缩空气排水」，控制潜艇在水中上浮、悬浮或下潜！', 'warn');
    } else {
      this.triggerObjectPlunge();
    }
    this.renderNav();
    this.syncPredictGateForCurrent();
    this.syncUI();
  }

  setArchimedesImmersion(ratio, fromDragOrSlider = false) {
    const prev = this.lab.archImmersion;
    const next = clamp(Math.round(ratio * 100) / 100, 0, 1);
    this.lab.archImmersion = next;
    if (next > prev + 0.005) {
      this.anim.archSpillFlow = this.reducedMotion ? 0 : 0.42;
      const now = performance.now();
      if (!fromDragOrSlider || now - (this._lastPourSfx || 0) > 220) {
        sound.playLiquidPour();
        this._lastPourSfx = now;
      }
      this.spawnArchOverflowDrops(4);
    } else if (!fromDragOrSlider) {
      sound.playClick();
    }
    if (next >= 0.45) {
      this.revealCurrentPredictGate();
    }
    this.syncUI();
  }

  adjustSubmarineBallast(delta, valveMode = null, continuous = false) {
    const next = clamp(Math.round((this.lab.subBallast + delta) * 100) / 100, 0, 1);
    this.setSubmarineBallast(next, valveMode, continuous);
  }

  setSubmarineBallast(ratio, valveMode = null, continuous = false) {
    const prevSub = this.getSubmarineSnapshot();
    const next = clamp(ratio, 0, 1);
    this.lab.subBallast = next;

    if (valveMode) {
      this.anim.subValveMode = valveMode;
      this.anim.subValveTimer = this.reducedMotion ? 0 : 0.45;
      const now = performance.now();
      if (!continuous || now - (this._lastValveSfx || 0) > 180) {
        if (valveMode === 'flood') sound.playLiquidPour();
        else sound.playSaltSprinkle();
        this._lastValveSfx = now;
      }
      if (!this.reducedMotion) {
        if (valveMode === 'flood') {
          this.spawnBubbles(SUB_TANK.cx, this.anim.subY - 22, 5);
        } else {
          this.spawnSubExhaustBubbles(SUB_TANK.cx, this.anim.subY + 18, 8);
        }
      }
    }

    const nextSub = this.getSubmarineSnapshot();
    if (prevSub.state !== nextSub.state) {
      if (nextSub.state === 'suspend') {
        this.setFeedback(`⚖️ 悬浮平衡达成！潜艇平均密度 ${nextSub.averageDensity.toFixed(2)} g/cm³ = 液体密度 ${nextSub.fluidDensity.toFixed(2)} g/cm³！`, 'ok');
        this.revealCurrentPredictGate();
      } else if (nextSub.state === 'sink') {
        this.setFeedback(`⬇️ 平均密度 ${nextSub.averageDensity.toFixed(2)} g/cm³ 超过液体密度，潜艇开始下潜！`, 'warn');
        this.revealCurrentPredictGate();
      } else {
        this.setFeedback(`🎈 压缩空气排出压载水，平均密度降至 ${nextSub.averageDensity.toFixed(2)} g/cm³，潜艇上浮！`, 'ok');
      }
    }
    this.syncUI();
  }

  selectLiquid(liquidId) {
    if (!LIQUIDS[liquidId]) return;
    sound.playLiquidPour();
    this.lab.liquid = liquidId;
    if (liquidId !== 'saltwater') {
      this.lab.saltSpoons = 0;
    } else if (this.isArchimedesView() && this.lab.saltSpoons === 0) {
      this.lab.saltSpoons = 5; // 阿基米德台切盐水直接给浓盐水 1.20 便于显著对比
    }
    this.anim.waveAmp = this.reducedMotion ? 0 : 5.5;
    this.syncUI();
  }

  pourTowerLiquid(liquidId) {
    if (!LIQUIDS[liquidId]) return;
    if (this.lab.towerLiquids.includes(liquidId)) {
      sound.playClick();
      this.setFeedback(`${LIQUIDS[liquidId].name}已经倒进量筒啦，换另一种液体试试！`, '');
      return;
    }
    sound.playLiquidPour();
    this.lab.towerLiquids.push(liquidId);
    this.anim.pourTimer = this.reducedMotion ? 0 : 0.45;
    this.anim.pourColor = LIQUIDS[liquidId].color;
    this.anim.waveAmp = this.reducedMotion ? 0 : 4.5;
    this.syncUI();
  }

  adjustSalt(delta) {
    const next = clamp(this.lab.saltSpoons + delta, 0, MAX_SALT_SPOONS);
    if (next === this.lab.saltSpoons) {
      sound.playClick();
      if (delta > 0) {
        this.setFeedback('盐水已经达到饱和浓度（1.25 g/cm³），不能继续溶解更多食盐啦！', 'warn');
      } else {
        this.setFeedback('现在已经是纯净清水（1.00 g/cm³）啦！', '');
      }
      return;
    }
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.liquid = 'saltwater';
    this.lab.saltSpoons = next;

    if (delta > 0) {
      sound.playSaltSprinkle();
      this.anim.saltShakeTimer = this.reducedMotion ? 0 : 0.48;
      this.spawnSaltCrystals();
    } else {
      sound.playLiquidPour();
      this.anim.waveAmp = this.reducedMotion ? 0 : 3.5;
    }

    const nextSnap = computeLabSnapshot(this.lab);
    if (this.lab.activeObject === 'egg' && prevSnap.buoyancy?.state !== nextSnap.buoyancy?.state) {
      if (nextSnap.buoyancy.state === 'suspend') {
        this.setFeedback('⚖️ 哇！生鸡蛋不沉也不浮，稳稳悬浮在盐水正中间了！', 'ok');
      } else if (nextSnap.buoyancy.state === 'float' && prevSnap.buoyancy?.state !== 'float') {
        this.setFeedback('🎈 奇迹发生！盐水密度超过了鸡蛋，生鸡蛋浮出水面啦！', 'ok');
        sound.playSplash(false);
        this.spawnSplash(this.getTankSurfaceY(nextSnap.waterLevelMl), false);
        if (!this.isSandbox && LEVELS[this.levelIdx].id === 5) {
          this.revealCurrentPredictGate();
        }
      }
    }
    this.syncUI();
  }

  dropObject(objId) {
    if (!OBJECTS[objId]) return;
    this.lab.activeObject = objId;
    if (!this.lab.testedObjects.includes(objId)) {
      this.lab.testedObjects.push(objId);
    }
    if (objId !== 'clayBoat') {
      this.lab.marbleCount = 0;
    }
    const snap = computeLabSnapshot(this.lab);
    const heavy = snap.buoyancy ? snap.buoyancy.state === 'sink' : false;
    sound.playSplash(heavy);
    this.triggerObjectPlunge();
    this.syncUI();
  }

  setBoatShape(value, fromSlider = false) {
    const next = clamp(Math.round(value), 0, 100);
    if (next === this.lab.boatShape && !fromSlider) return;
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.boatShape = next;
    const now = performance.now();
    if (!fromSlider || now - (this._lastSquish || 0) > 130) {
      sound.playClaySquish();
      this._lastSquish = now;
    }
    const nextSnap = computeLabSnapshot(this.lab);
    if (prevSnap.buoyancy?.state === 'sink' && nextSnap.buoyancy?.state === 'float') {
      this.anim.waveAmp = this.reducedMotion ? 0 : 6;
      this.spawnSplash(this.getTankSurfaceY(nextSnap.waterLevelMl), false);
      this.setFeedback('⛵ 橡皮泥船排开水的体积变大，成功浮出水面啦！', 'ok');
    } else if (prevSnap.buoyancy?.state === 'float' && nextSnap.buoyancy?.state === 'sink') {
      this.spawnBubbles(TANK.x + TANK.w / 2, this.anim.objY, 8);
      this.setFeedback('⬇️ 船舱变小、排水体积不够啦，橡皮泥沉入水底！', 'warn');
    }
    this.syncUI();
  }

  adjustMarbles(delta) {
    const next = clamp(this.lab.marbleCount + delta, 0, MAX_MARBLES);
    if (next === this.lab.marbleCount) {
      sound.playClick();
      return;
    }
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.marbleCount = next;
    if (delta > 0) {
      sound.playMarblePlink();
      this.anim.objVy += 22;
      this.anim.objVTilt += (Math.random() - 0.5) * 0.4;
      this.anim.waveAmp = this.reducedMotion ? 0 : Math.min(7, this.anim.waveAmp + 2.8);
    } else {
      sound.playClick();
      this.anim.objVy -= 16;
    }
    const nextSnap = computeLabSnapshot(this.lab);
    if (prevSnap.buoyancy?.state === 'float' && nextSnap.buoyancy?.state === 'sink') {
      sound.playSplash(true);
      this.spawnBubbles(TANK.x + TANK.w / 2, this.anim.objY, 12);
      this.setFeedback('💦 哎呀超载进水啦！总重力超过了小船的最大浮力，试试把船捏得更宽更深！', 'err');
    } else if (prevSnap.buoyancy?.state === 'sink' && nextSnap.buoyancy?.state === 'float') {
      this.setFeedback('⛵ 减轻载重后，橡皮泥船重新浮出水面啦！', 'ok');
    }
    this.syncUI();
  }

  verifyMission() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, level);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(res.feedback, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(level.id, stars);
    this.renderNav();
    this.renderGuideScienceList();
    this.revealCurrentPredictGate();
    sound.playWin();
    this.spawnCelebrationSparkles();

    const starIcons = '⭐'.repeat(stars);
    this.setFeedback(`${starIcons} ${res.feedback}`, 'ok');

    this.elScienceTitle.textContent = level.scienceCard.title;
    this.elScienceBody.textContent = level.scienceCard.body;
    this.elScienceFormula.textContent = level.scienceCard.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1
      ? '下一关 ➔'
      : '🎉 去自由实验台畅玩 ➔';
    this.elScienceCard.hidden = false;

    if (level.id === 5) {
      sound.speak('salt_egg');
    } else if (level.id === 9 || level.id === 12) {
      sound.speak('clay_boat');
    } else {
      sound.speak('win');
    }
  }

  showHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
    sound.speak('hint', level.hint);
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box' + (kind ? ` ${kind}` : '');
  }

  // ==================== UI 同步 ====================

  syncUI() {
    const cfg = this.currentConfig();
    const controls = new Set(cfg.controls || []);
    const mode = this.activeSceneMode();
    const towerMode = mode === 'tower';
    const archMode = mode === 'archimedes';
    const subMode = mode === 'submarine';
    const singleMode = mode === 'single';
    const snap = computeLabSnapshot(this.lab);

    // 题目与关卡标签
    if (this.isSandbox) {
      if (archMode) {
        this.elQuestion.textContent = '阿基米德定量验证台：拖动物块或滑动浸没深度，实时测量弹簧测力计拉力 F拉 与溢水杯排开液重 G排水，验证 F浮 = G空 - F拉 = G排水！';
        this.elLevelTag.textContent = '⚖️ 阿基米德称重';
      } else if (subMode) {
        this.elQuestion.textContent = '潜水艇压载水舱沙盒：控制「注水下潜」与「压缩空气排水」阀门，观察总质量与平均密度越过 1.00 g/cm³ 时的上浮、悬浮与下潜！';
        this.elLevelTag.textContent = '🚤 潜艇压载舱';
      } else {
        this.elQuestion.textContent = cfg.question;
        this.elLevelTag.textContent = towerMode ? '🌈 四层密度塔' : '🧪 自由探索';
      }
      this.elLevelTag.className = 'level-tag sandbox';
    } else {
      this.elQuestion.textContent = cfg.question;
      this.elLevelTag.textContent = `第 ${cfg.id} / ${LEVELS.length} 关`;
      this.elLevelTag.className = 'level-tag';
    }

    // 画布拖拽提示气泡
    if (archMode) {
      this.elCanvasDragHint.hidden = false;
      this.elCanvasDragHint.textContent = '✋ 可直接上下拖动物块浸入溢水杯';
    } else if (subMode) {
      this.elCanvasDragHint.hidden = false;
      this.elCanvasDragHint.textContent = '✋ 可拖动潜艇测试悬浮/回弹 · 阀门注排水';
    } else if (singleMode && snap.object) {
      this.elCanvasDragHint.hidden = false;
      this.elCanvasDragHint.textContent = '✋ 可直接上下拖拽水中物体感受浮力阻力';
    } else {
      this.elCanvasDragHint.hidden = true;
    }

    // 控件显隐控制
    this.elCtrlSandboxMode.hidden = !this.isSandbox;
    this.elCtrlArchimedes.hidden = !archMode;
    this.elCtrlSubmarine.hidden = !subMode;

    this.elCtrlLiquid.hidden = !(
      (controls.has('liquidSelect') && singleMode) || archMode
    );
    this.elCtrlTowerPour.hidden = !(
      controls.has('towerPour') || (this.isSandbox && towerMode)
    );
    this.elCtrlSalt.hidden = !(
      controls.has('saltShaker') && singleMode && (!this.isSandbox || this.lab.liquid === 'saltwater')
    );
    this.elCtrlObjects.hidden = !(controls.has('objectTray') && (singleMode || towerMode));
    this.elRemoveObjBtn.hidden = !(this.isSandbox && (singleMode || towerMode) && this.lab.activeObject);

    const showBoatControls = this.lab.activeObject === 'clayBoat' && singleMode;
    this.elCtrlClay.hidden = !(controls.has('clayShape') && showBoatControls);
    this.elCtrlMarbles.hidden = !(controls.has('marbleLoader') && showBoatControls);
    this.elCtrlChoice.hidden = !controls.has('choice');

    this.elSandboxTele.hidden = false;
    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elHelperRow.classList.toggle('single', this.isSandbox);

    // 沙盒 4 装置高亮
    if (this.isSandbox) {
      this.elModeSingleBtn.classList.toggle('active', singleMode);
      this.elModeTowerBtn.classList.toggle('active', towerMode);
      this.elModeArchBtn.classList.toggle('active', archMode);
      this.elModeSubBtn.classList.toggle('active', subMode);
      const modeNames = {
        single: '单液实验箱',
        tower: '四层密度塔',
        archimedes: '阿基米德称重台',
        submarine: '潜水艇压载舱',
      };
      this.elSandboxModeVal.textContent = modeNames[mode] || '单液实验箱';
    }

    // 阿基米德称重台控件状态
    if (archMode) {
      const a = this.getArchimedesSnapshot();
      this.elArchBlockVal.textContent = `${a.block.name} ${a.density.toFixed(2)} g/cm³ · ${a.volumeCm3.toFixed(0)} cm³`;
      this.elArchBlockBtns.querySelectorAll('[data-arch-block]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.archBlock === this.lab.archBlock);
      });
      this.elArchCustomRow.hidden = this.lab.archBlock !== 'custom';
      this.elArchDensitySlider.value = String(this.lab.archCustomDensity);
      this.elArchDensityVal.textContent = `${this.lab.archCustomDensity.toFixed(2)} g/cm³`;
      this.elArchImmersionSlider.value = String(a.immersionPercent);
      const immStage = a.immersionPercent === 0 ? '空中悬吊' : (a.immersionPercent === 100 ? '完全浸没' : '部分浸入');
      this.elArchImmersionVal.textContent = `${a.immersionPercent}% · ${immStage}`;

      if (a.immersionPercent === 0) {
        this.elArchProofBanner.className = 'arch-proof-banner';
        this.elArchProofBanner.textContent = `空中读数 G空 = ${a.weightAirN.toFixed(2)} N · 向下浸入溢水杯验证阿基米德原理`;
      } else if (a.slack) {
        this.elArchProofBanner.className = 'arch-proof-banner floating';
        this.elArchProofBanner.textContent = `🎈 浮力 ${a.buoyancyN.toFixed(2)}N ≥ 重力 ${a.weightAirN.toFixed(2)}N · 弹簧拉力 F拉 = 0.00 N（已浮起）`;
      } else {
        this.elArchProofBanner.className = 'arch-proof-banner verified';
        this.elArchProofBanner.textContent = `✅ 验证成立：G空(${a.weightAirN.toFixed(2)}) - F拉(${a.tensionN.toFixed(2)}) = ${a.apparentLossN.toFixed(2)} N = G排水(${a.displacedWeightN.toFixed(2)} N)`;
      }
    }

    // 潜水艇压载水舱控件状态
    if (subMode) {
      const s = this.getSubmarineSnapshot();
      this.elSubBallastVal.textContent = `注水 ${s.ballastPercent}% · ρ艇 ${s.averageDensity.toFixed(2)} g/cm³`;
      this.elSubBallastSlider.value = String(s.ballastPercent);
      this.elSubEnvWater.classList.toggle('active', s.liquidId === 'water');
      this.elSubEnvSalt.classList.toggle('active', s.liquidId === 'saltwater');
    }

    // 液体选择高亮
    if (!this.elCtrlLiquid.hidden) {
      const liq = LIQUIDS[this.lab.liquid] || LIQUIDS.water;
      const rhoShown = archMode ? this.getArchimedesSnapshot().fluidDensity : snap.fluidDensity;
      this.elLiquidVal.textContent = `${liq.name} ${rhoShown.toFixed(2)} g/cm³`;
      this.elLiquidBtns.querySelectorAll('[data-liquid]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.liquid === this.lab.liquid);
      });
    }

    // 密度塔倒液状态
    if (!this.elCtrlTowerPour.hidden) {
      const targetTotal = (cfg.availableTowerLiquids || ['oil', 'water', 'saltwater', 'honey']).length;
      this.elTowerCountVal.textContent = `已倒 ${this.lab.towerLiquids.length} / ${targetTotal} 层`;
      this.elTowerPourBtns.querySelectorAll('[data-pour]').forEach((btn) => {
        const poured = this.lab.towerLiquids.includes(btn.dataset.pour);
        btn.classList.toggle('poured', poured);
      });
    }

    // 盐水控件状态
    if (!this.elCtrlSalt.hidden) {
      const rho = computeSaltWaterDensity(this.lab.saltSpoons);
      this.elSaltVal.textContent = `已加 ${this.lab.saltSpoons} 勺 · ${rho.toFixed(2)} g/cm³`;
      const pct = clamp(((rho - 1.00) / 0.25) * 100, 0, 100);
      this.elSaltMeterFill.style.width = `${pct.toFixed(1)}%`;
    }

    // 物体托盘高亮与已测标记
    if (!this.elCtrlObjects.hidden) {
      this.elObjectGrid.querySelectorAll('[data-object]').forEach((btn) => {
        const id = btn.dataset.object;
        btn.classList.toggle('active', this.lab.activeObject === id);
        const dot = btn.querySelector('.obj-tested-dot');
        if (dot) dot.hidden = !this.lab.testedObjects.includes(id);
      });
    }

    // 橡皮泥塑形控件
    if (!this.elCtrlClay.hidden) {
      const stage = getClayShapeStage(this.lab.boatShape);
      const hullVol = computeClayHullVolume(this.lab.boatShape);
      this.elClaySlider.value = String(this.lab.boatShape);
      this.elClayStageVal.textContent = stage.label;
      this.elClayMetrics.textContent = `橡皮泥质量恒定 ${CLAY_MASS_G} g · 船舱排开空间 ${hullVol.toFixed(0)} cm³`;
    }

    // 弹珠货舱控件
    if (!this.elCtrlMarbles.hidden) {
      const cargoG = this.lab.marbleCount * MARBLE_MASS_G;
      this.elMarbleVal.textContent = `${this.lab.marbleCount} 颗 · +${cargoG} g`;
      this.elMarbleDots.innerHTML = '';
      if (this.lab.marbleCount === 0) {
        this.elMarbleDots.innerHTML = '<span class="marble-dot-empty">货舱空载，点击“+ 放弹珠”测试载重极限</span>';
      } else {
        for (let i = 0; i < this.lab.marbleCount; i++) {
          const d = document.createElement('span');
          d.className = 'marble-dot';
          this.elMarbleDots.appendChild(d);
        }
      }
    }

    // 选择题高亮
    if (!this.elCtrlChoice.hidden) {
      this.elChoiceList.querySelectorAll('[data-choice]').forEach((btn) => {
        const active = btn.dataset.choice === this.lab.selectedChoice;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', String(active));
      });
    }

    // 舞台状态胶囊 + OLED 数字仪表盘
    if (archMode) {
      const a = this.getArchimedesSnapshot();
      this.elStateBadge.className = `status-pill ${a.verified ? 'state-float' : (a.slack ? 'state-suspend' : 'state-idle')}`;
      this.elStateBadge.textContent = a.verified
        ? '✅ F浮 = G空 - F拉 = G排水'
        : (a.slack ? '🎈 漂浮 · 拉力归零' : '⚖️ 弹簧测力计空中称重');
      this.elDensityBadge.textContent = `物 ${a.density.toFixed(2)} / 液 ${a.fluidDensity.toFixed(2)} g/cm³`;
      this.elDisplacedBadge.textContent = `溢水 ${a.displacedMl.toFixed(1)} mL`;

      this.elTeleK1.textContent = '⬇️ 空中重力 G空';
      this.elTeleK2.textContent = '🪝 弹簧拉力 F拉';
      this.elTeleK3.textContent = '⬆️ 排开液重 G排';
      this.elTeleK4.textContent = '💧 溢出液量 V排';
      this.elTeleWeight.textContent = `${a.weightAirN.toFixed(2)} N`;
      this.elTeleBuoy.textContent = `${a.tensionN.toFixed(2)} N`;
      this.elTeleMaxBuoy.textContent = `${a.displacedWeightN.toFixed(2)} N`;
      this.elTeleLevel.textContent = `${a.displacedMl.toFixed(1)} mL`;
    } else if (subMode) {
      const s = this.getSubmarineSnapshot();
      this.elStateBadge.className = `status-pill state-${s.state}`;
      this.elStateBadge.textContent = s.state === 'float'
        ? '🎈 潜艇上浮'
        : (s.state === 'suspend' ? '⚖️ 潜艇悬浮平衡' : '⬇️ 潜艇下潜');
      this.elDensityBadge.textContent = `ρ艇 ${s.averageDensity.toFixed(2)} / ρ液 ${s.fluidDensity.toFixed(2)} g/cm³`;
      this.elDisplacedBadge.textContent = `水压 ${s.pressurePa.toFixed(0)} Pa`;

      this.elTeleK1.textContent = '⬇️ 潜艇总重 G总';
      this.elTeleK2.textContent = '⬆️ 当前浮力 F浮';
      this.elTeleK3.textContent = '⚖️ 平均密度 ρ艇';
      this.elTeleK4.textContent = '📏 潜航深度 h';
      this.elTeleWeight.textContent = `${s.weightN.toFixed(2)} N`;
      this.elTeleBuoy.textContent = `${s.actualBuoyancyN.toFixed(2)} N`;
      this.elTeleMaxBuoy.textContent = `${s.averageDensity.toFixed(2)} g/cm³`;
      this.elTeleLevel.textContent = `${s.depthCm.toFixed(1)} cm`;
    } else if (towerMode) {
      if (snap.towerLayer && snap.object) {
        this.elStateBadge.className = 'status-pill state-suspend';
        this.elStateBadge.textContent = `📍 ${snap.towerLayer.label}`;
        this.elDensityBadge.textContent = `${snap.object.name} ${snap.buoyancy.effectiveDensity.toFixed(2)} g/cm³`;
      } else {
        this.elStateBadge.className = 'status-pill state-idle';
        this.elStateBadge.textContent = `🌈 彩虹塔 ${this.lab.towerLiquids.length} 层`;
        this.elDensityBadge.textContent = '按密度由大到小分层';
      }
      this.elDisplacedBadge.textContent = '多层液体浮沉';

      const towerBuoy = this.getTowerBuoyancyN(snap);
      this.elTeleK1.textContent = '⬇️ 重力 G重';
      this.elTeleK2.textContent = '⬆️ 平衡浮力 F浮';
      this.elTeleK3.textContent = '📊 物体密度 ρ物';
      this.elTeleK4.textContent = '🌈 分层数';
      this.elTeleWeight.textContent = snap.buoyancy ? `${snap.buoyancy.weightN.toFixed(2)} N` : '0.00 N';
      this.elTeleBuoy.textContent = snap.buoyancy ? `${towerBuoy.toFixed(2)} N` : '0.00 N';
      this.elTeleMaxBuoy.textContent = snap.buoyancy ? `${snap.buoyancy.effectiveDensity.toFixed(2)} g/cm³` : '--';
      this.elTeleLevel.textContent = `${this.lab.towerLiquids.length} 层`;
    } else {
      this.elTeleK1.textContent = '⬇️ 重力 G重';
      this.elTeleK2.textContent = '⬆️ 当前浮力 F浮';
      this.elTeleK3.textContent = '🌊 最大浮力 F浮max';
      this.elTeleK4.textContent = '📏 水箱液面';

      if (snap.buoyancy && snap.object) {
        const st = STATE_LABELS[snap.buoyancy.state];
        this.elStateBadge.className = `status-pill state-${st.id}`;
        this.elStateBadge.textContent = st.badge;
        this.elDensityBadge.textContent = `物 ${snap.buoyancy.effectiveDensity.toFixed(2)} / 液 ${snap.fluidDensity.toFixed(2)} g/cm³`;
        this.elDisplacedBadge.textContent = `排水 +${snap.buoyancy.displacedMl.toFixed(0)} mL`;

        this.elTeleWeight.textContent = `${snap.buoyancy.weightN.toFixed(2)} N`;
        this.elTeleBuoy.textContent = `${snap.buoyancy.actualBuoyancyN.toFixed(2)} N`;
        this.elTeleMaxBuoy.textContent = `${snap.buoyancy.maxBuoyancyN.toFixed(2)} N`;
      } else {
        this.elStateBadge.className = 'status-pill state-idle';
        this.elStateBadge.textContent = '⏳ 请投放物体';
        this.elDensityBadge.textContent = `液体 ${snap.fluidDensity.toFixed(2)} g/cm³`;
        this.elDisplacedBadge.textContent = '排水 +0 mL';

        this.elTeleWeight.textContent = '0.00 N';
        this.elTeleBuoy.textContent = '0.00 N';
        this.elTeleMaxBuoy.textContent = '0.00 N';
      }
      this.elTeleLevel.textContent = `${snap.waterLevelMl.toFixed(0)} mL`;
    }

    this.updateLiveCharts();
    this.probe?.refresh();
  }

  // ==================== 物理动画与粒子系统 ====================

  getTankSurfaceY(waterLevelMl) {
    return TANK.bottomY - clamp(waterLevelMl, 0, TANK.maxMl) * TANK.pxPerMl;
  }

  getTargetObjectY(snap) {
    if (!snap.object) return TANK.y + 40;

    if (this.isTowerView()) {
      const layers = getSortedTowerLayers(this.lab.towerLiquids);
      const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
      if (layers.length === 0) {
        return TOWER.bottomY - objH / 2 - 4;
      }
      const totalH = TOWER.bottomY - TOWER.topY;
      const layerH = Math.min(62, totalH / Math.max(3, layers.length));
      const stackHeight = layerH * layers.length;
      const topSurfaceY = TOWER.bottomY - stackHeight;
      const pos = snap.towerLayer;
      if (!pos || pos.position === 'bottom') {
        return TOWER.bottomY - objH / 2 - 4;
      }
      if (pos.position === 'surface') {
        const sub = clamp(snap.buoyancy.effectiveDensity / layers[0].density, 0.2, 0.85);
        return topSurfaceY + (sub - 0.5) * objH;
      }
      if (pos.position === 'interface') {
        return topSurfaceY + pos.layerIndex * layerH;
      }
      return topSurfaceY + (pos.layerIndex + 0.5) * layerH;
    }

    const surfaceY = this.getTankSurfaceY(snap.waterLevelMl);
    const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
    const b = snap.buoyancy;

    if (b.state === 'float') {
      const targetCenter = surfaceY + (b.submergedRatio - 0.5) * objH;
      return clamp(targetCenter, TANK.y + objH / 2 + 4, TANK.bottomY - objH / 2 - 4);
    }
    if (b.state === 'suspend') {
      const midWaterY = (surfaceY + TANK.bottomY) * 0.5;
      return clamp(midWaterY, surfaceY + objH / 2 + 8, TANK.bottomY - objH / 2 - 12);
    }
    return TANK.bottomY - objH / 2 - 3;
  }

  snapPhysicsToEquilibrium() {
    const snap = computeLabSnapshot(this.lab);
    this.anim.waterMl = snap.waterLevelMl;
    this.anim.objY = this.getTargetObjectY(snap);
    this.anim.objVy = 0;
    this.anim.objTilt = 0;
    this.anim.objVTilt = 0;
    this.anim.waveAmp = 0;
    this.anim.hasPlunged = true;
    const arch = this.getArchimedesSnapshot();
    this.anim.archSpillMl = arch.displacedMl;
    this.anim.archScaleN = arch.tensionN;
  }

  triggerObjectPlunge() {
    if (this.reducedMotion) {
      this.snapPhysicsToEquilibrium();
      return;
    }
    const surfaceY = this.isTowerView() ? TOWER.topY - 12 : this.getTankSurfaceY(BASE_WATER_ML) - 48;
    this.anim.objY = Math.max(40, surfaceY);
    this.anim.objVy = 140;
    this.anim.objTilt = (Math.random() - 0.5) * 0.14;
    this.anim.objVTilt = (Math.random() - 0.5) * 0.35;
    this.anim.waveAmp = 7.5;
    this.anim.hasPlunged = false;
  }

  spawnSplash(surfaceY, heavy = false) {
    if (this.reducedMotion) return;
    const cx = this.isTowerView() ? TOWER.x + TOWER.w / 2 : TANK.x + TANK.w / 2;
    const count = heavy ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.particles.push({
        kind: 'drop',
        x: cx + (Math.random() - 0.5) * 44,
        y: surfaceY,
        vx: side * (25 + Math.random() * (heavy ? 85 : 55)),
        vy: -(75 + Math.random() * (heavy ? 115 : 75)),
        r: 2.5 + Math.random() * 2.5,
        life: 0.55 + Math.random() * 0.3,
        maxLife: 0.85,
        color: '#bae6fd',
      });
    }
  }

  spawnBubbles(x, y, count = 8) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'bubble',
        x: x + (Math.random() - 0.5) * 48,
        y: y + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 18,
        vy: -(38 + Math.random() * 44),
        r: 2 + Math.random() * 3.5,
        life: 0.8 + Math.random() * 0.6,
        maxLife: 1.4,
      });
    }
  }

  spawnSubExhaustBubbles(x, y, count = 8) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'bubble',
        x: x + (Math.random() - 0.5) * 60,
        y: y + Math.random() * 6,
        vx: (Math.random() - 0.5) * 32,
        vy: -(22 + Math.random() * 45),
        r: 2.5 + Math.random() * 3.2,
        life: 0.7 + Math.random() * 0.5,
        maxLife: 1.2,
      });
    }
  }

  spawnArchOverflowDrops(count = 4) {
    if (this.reducedMotion) return;
    const liq = LIQUIDS[this.lab.liquid] || LIQUIDS.water;
    const spoutTipX = ARCH.canX + ARCH.canW + 46;
    const spoutTipY = ARCH.spoutY + 18;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'archDrop',
        x: spoutTipX + (Math.random() - 0.5) * 4,
        y: spoutTipY + Math.random() * 4,
        vx: 14 + Math.random() * 14,
        vy: 15 + Math.random() * 25,
        r: 2.2 + Math.random() * 1.6,
        life: 0.55 + Math.random() * 0.25,
        maxLife: 0.8,
        color: liq.surfaceColor || '#38bdf8',
      });
    }
  }

  spawnSaltCrystals() {
    if (this.reducedMotion) return;
    const cx = TANK.x + TANK.w / 2 + 24;
    for (let i = 0; i < 20; i++) {
      this.particles.push({
        kind: 'salt',
        x: cx + (Math.random() - 0.5) * 32,
        y: TANK.y - 12 + Math.random() * 22,
        vx: (Math.random() - 0.5) * 34,
        vy: 55 + Math.random() * 65,
        r: 1.8 + Math.random() * 1.8,
        life: 0.9 + Math.random() * 0.5,
        maxLife: 1.4,
      });
    }
  }

  spawnCelebrationSparkles() {
    if (this.reducedMotion) return;
    const colors = ['#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fb7185'];
    for (let i = 0; i < 26; i++) {
      const ang = (Math.PI * 2 * i) / 26;
      const spd = 70 + Math.random() * 110;
      this.particles.push({
        kind: 'sparkle',
        x: W * 0.5,
        y: H * 0.42,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        r: 3 + Math.random() * 3,
        life: 0.95 + Math.random() * 0.35,
        maxLife: 1.3,
        color: colors[i % colors.length],
      });
    }
  }

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const rawDt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (effDt > 0) {
        this.stepPhysics(effDt, false);
      }
      this.renderCanvas();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stepPhysics(dt) {
    this.time += dt;
    const mode = this.activeSceneMode();

    this.anim.waveAmp *= Math.exp(-dt * 2.4);
    if (this.anim.saltShakeTimer > 0) this.anim.saltShakeTimer = Math.max(0, this.anim.saltShakeTimer - dt);
    if (this.anim.pourTimer > 0) this.anim.pourTimer = Math.max(0, this.anim.pourTimer - dt);

    if (mode === 'archimedes') {
      const a = this.getArchimedesSnapshot();
      const rate = this.reducedMotion ? 1 : Math.min(1, dt * 9);
      this.anim.archSpillMl = lerp(this.anim.archSpillMl, a.displacedMl, rate);
      this.anim.archScaleN = lerp(this.anim.archScaleN, a.tensionN, rate);
      if (this.anim.archSpillFlow > 0) {
        this.anim.archSpillFlow = Math.max(0, this.anim.archSpillFlow - dt);
      }
    } else if (mode === 'submarine') {
      const s = this.getSubmarineSnapshot();
      this.anim.subBallastVisual = lerp(this.anim.subBallastVisual, s.ballastRatio, this.reducedMotion ? 1 : Math.min(1, dt * 8));
      if (this.anim.subValveTimer > 0) {
        this.anim.subValveTimer = Math.max(0, this.anim.subValveTimer - dt);
        if (this.anim.subValveTimer === 0) this.anim.subValveMode = null;
      }
      this.anim.propAngle += dt * (3.2 + Math.abs(this.anim.subVy) * 0.14);

      if (!(this.drag.active && this.drag.kind === 'submarine')) {
        const floatY = SUB_TANK.surfaceY + (s.submergedRatio - 0.5) * 40;
        const seabedY = SUB_TANK.bottomY - 26;
        const minHoverY = SUB_TANK.surfaceY + 42;

        if (this.reducedMotion) {
          if (s.state === 'float') this.anim.subY = floatY;
          else if (s.state === 'sink') this.anim.subY = seabedY;
          else this.anim.subY = clamp(this.anim.subY, minHoverY, seabedY - 12);
          this.anim.subVy = 0;
        } else if (s.state === 'suspend') {
          // 中性悬浮：水阻迅速将速度归零，稳稳停在当前深度（若漂出水面则轻柔下沉到水面以下）
          if (this.anim.subY < minHoverY) {
            this.anim.subVy += (minHoverY - this.anim.subY) * 14 * dt;
          }
          this.anim.subVy *= Math.exp(-5.2 * dt);
          this.anim.subY = clamp(this.anim.subY + this.anim.subVy * dt, SUB_TANK.surfaceY - 4, seabedY);
        } else if (s.state === 'float') {
          if (this.anim.subY > floatY + 4) {
            const accel = -s.netForceN * 56; // netForceN > 0 -> 向上加速
            this.anim.subVy += accel * dt;
            this.anim.subVy *= Math.exp(-3.4 * dt);
          } else {
            this.anim.subVy += (floatY - this.anim.subY) * 24 * dt;
            this.anim.subVy *= Math.exp(-4.5 * dt);
          }
          this.anim.subY = clamp(this.anim.subY + this.anim.subVy * dt, SUB_TANK.surfaceY - 10, seabedY);
        } else {
          // 下潜：重力大于浮力 -> netForceN < 0 -> 向下加速
          const accel = -s.netForceN * 56;
          this.anim.subVy += accel * dt;
          this.anim.subVy *= Math.exp(-3.4 * dt);
          this.anim.subY += this.anim.subVy * dt;
          if (this.anim.subY >= seabedY) {
            this.anim.subY = seabedY;
            this.anim.subVy = this.anim.subVy > 22 ? -this.anim.subVy * 0.16 : 0;
          }
        }
      }

      // 动态刷新潜艇深度与水压读数
      const depthCm = Math.max(0, (this.anim.subY - SUB_TANK.surfaceY) / PX_PER_CM);
      const p = computeHydrostaticPressure(depthCm, s.fluidDensity);
      this.elDisplacedBadge.textContent = `水压 ${p.pressurePa.toFixed(0)} Pa`;
      this.elTeleLevel.textContent = `${depthCm.toFixed(1)} cm`;
    } else {
      const snap = computeLabSnapshot(this.lab);
      const isDraggingTank = this.drag.active && this.drag.kind === 'tankObject';

      if (!isDraggingTank) {
        this.anim.waterMl = lerp(this.anim.waterMl, snap.waterLevelMl, this.reducedMotion ? 1 : Math.min(1, dt * 8));
      }

      if (snap.object && !isDraggingTank) {
        const targetY = this.getTargetObjectY(snap);
        const surfaceY = this.isTowerView() ? TOWER.topY + 24 : this.getTankSurfaceY(this.anim.waterMl);

        if (this.reducedMotion) {
          this.anim.objY = targetY;
          this.anim.objVy = 0;
          this.anim.objTilt = snap.buoyancy?.state === 'sink' && snap.object.id === 'clayBoat' ? 0.16 : 0;
        } else {
          if (!this.anim.hasPlunged && this.anim.objY >= surfaceY - 8) {
            this.anim.hasPlunged = true;
            const heavy = snap.buoyancy?.state === 'sink';
            this.spawnSplash(surfaceY, heavy);
            if (heavy) {
              const cx = this.isTowerView() ? TOWER.x + TOWER.w / 2 : TANK.x + TANK.w / 2;
              this.spawnBubbles(cx, surfaceY + 24, 9);
            }
          }

          const isHoney = !this.isTowerView() && this.lab.liquid === 'honey';
          const stiffness = isHoney ? 14 : 26;
          const damping = isHoney ? 6.5 : 4.2;

          const force = (targetY - this.anim.objY) * stiffness;
          this.anim.objVy += force * dt;
          this.anim.objVy *= Math.exp(-damping * dt);
          this.anim.objY += this.anim.objVy * dt;

          const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
          const floorY = (this.isTowerView() ? TOWER.bottomY : TANK.bottomY) - objH / 2 - 3;
          if (this.anim.objY > floorY) {
            this.anim.objY = floorY;
            if (this.anim.objVy > 35) {
              this.anim.objVy = -this.anim.objVy * 0.22;
            } else {
              this.anim.objVy = 0;
            }
          }

          const targetTilt = snap.object.id === 'clayBoat' && snap.buoyancy?.state === 'sink'
            ? 0.17
            : (snap.buoyancy?.state === 'float' ? Math.sin(this.time * 2.1) * 0.032 : 0);
          this.anim.objVTilt += (targetTilt - this.anim.objTilt) * 18 * dt;
          this.anim.objVTilt *= Math.exp(-5 * dt);
          this.anim.objTilt += this.anim.objVTilt * dt;
        }
      }
    }

    // 更新粒子
    const minSurfaceY = mode === 'tower'
      ? TOWER.topY
      : (mode === 'submarine' ? SUB_TANK.surfaceY : this.getTankSurfaceY(this.anim.waterMl));
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'drop' || p.kind === 'sparkle' || p.kind === 'archDrop') {
        p.vy += 320 * dt;
        if (p.kind === 'archDrop' && p.y > ARCH.cylY + ARCH.cylH - 6) {
          this.particles.splice(i, 1);
          continue;
        }
      } else if (p.kind === 'salt') {
        p.vy = lerp(p.vy, 42, dt * 3);
        p.vx += Math.sin(this.time * 10 + i) * 12 * dt;
      } else if (p.kind === 'bubble') {
        p.vx += Math.sin(this.time * 8 + i) * 18 * dt;
        if (p.y < minSurfaceY + 4) {
          this.particles.splice(i, 1);
          continue;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  // ==================== Canvas 绘制总控 ====================

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    this.drawLabBackground(ctx);

    const mode = this.activeSceneMode();
    if (mode === 'archimedes') {
      this.drawArchimedesScene(ctx);
    } else if (mode === 'submarine') {
      this.drawSubmarineScene(ctx);
    } else {
      const snap = computeLabSnapshot(this.lab);
      if (mode === 'tower') {
        this.drawDensityTowerScene(ctx, snap);
      } else {
        this.drawSingleTankScene(ctx, snap);
      }
    }

    this.drawParticles(ctx);
  }

  drawLabBackground(ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f4f8fc');
    bg.addColorStop(0.84, '#e6eef7');
    bg.addColorStop(1, '#dce7f3');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 精密毫米工程网格背景
    ctx.strokeStyle = 'rgba(23, 52, 92, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 334);
      ctx.stroke();
    }
    for (let y = 20; y < 334; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 洁净力学实验台桌面
    const desk = ctx.createLinearGradient(0, 332, 0, H);
    desk.addColorStop(0, '#cfdbe8');
    desk.addColorStop(0.18, '#b8c9dc');
    desk.addColorStop(1, '#8ea6c1');
    ctx.fillStyle = desk;
    ctx.fillRect(0, 332, W, H - 332);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(0, 332, W, 2.5);
  }

  // ==================== 场景 1：单液实验箱 ====================

  drawSingleTankScene(ctx, snap) {
    const liq = LIQUIDS[snap.liquidId] || LIQUIDS.water;
    const surfaceY = this.getTankSurfaceY(this.anim.waterMl);
    const baseSurfaceY = this.getTankSurfaceY(BASE_WATER_ML);
    const isDragging = this.drag.active && this.drag.kind === 'tankObject';

    this.drawDensityGauge(ctx, snap);

    ctx.fillStyle = 'rgba(15, 28, 46, 0.13)';
    ctx.beginPath();
    ctx.ellipse(TANK.x + TANK.w / 2, TANK.y + TANK.h + 6, TANK.w * 0.49, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();
    ctx.clip();

    this.drawLiquidBody(ctx, TANK.x, surfaceY, TANK.w, TANK.y + TANK.h - surfaceY, liq, snap.saltSpoons);

    if (snap.liquidId === 'saltwater' && snap.saltSpoons > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      const count = snap.saltSpoons * 6;
      for (let i = 0; i < count; i++) {
        const sx = TANK.x + 18 + ((i * 53 + 17) % (TANK.w - 36));
        const sy = surfaceY + 14 + ((i * 37 + Math.sin(this.time * 1.6 + i) * 6) % Math.max(20, TANK.bottomY - surfaceY - 22));
        ctx.beginPath();
        ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 原始 300 mL 基准虚线
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(15, 28, 46, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(TANK.x + 8, baseSurfaceY);
    ctx.lineTo(TANK.x + TANK.w - 8, baseSurfaceY);
    ctx.stroke();
    ctx.restore();

    // 定格对照快照幽灵参考线
    if (this.snapshot && this.snapshot.mode === 'single') {
      const ghostY = this.getTankSurfaceY(this.snapshot.waterMl);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(TANK.x + 6, ghostY);
      ctx.lineTo(TANK.x + TANK.w - 6, ghostY);
      ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.font = '800 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(this.snapshot.label, TANK.x + 10, ghostY - 5);
      ctx.restore();
    }

    if (snap.object) {
      const bob = (!this.reducedMotion && !isDragging && snap.buoyancy?.state === 'float')
        ? Math.sin(this.time * 2.8) * (1.8 + this.anim.waveAmp * 0.4)
        : ((!this.reducedMotion && !isDragging && snap.buoyancy?.state === 'suspend') ? Math.sin(this.time * 1.9) * 2.4 : 0);

      const cx = TANK.x + TANK.w / 2;
      const cy = this.anim.objY + bob;
      this.drawObject(ctx, snap.object, cx, cy, isDragging ? 0 : this.anim.objTilt, snap);

      // 拖拽光环提示
      if (isDragging) {
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, snap.object.id === 'clayBoat' ? 70 : 38, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 液面折射前波覆盖
      ctx.fillStyle = liq.color;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(TANK.x, surfaceY, TANK.w, TANK.y + TANK.h - surfaceY);
      ctx.globalAlpha = 1;
    }

    const shine = ctx.createLinearGradient(TANK.x, 0, TANK.x + 30, 0);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shine;
    ctx.fillRect(TANK.x + 6, TANK.y + 8, 22, TANK.h - 16);

    ctx.restore();

    roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 14);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(TANK.x - 4, TANK.y + 2);
    ctx.lineTo(TANK.x + TANK.w + 4, TANK.y + 2);
    ctx.stroke();

    this.drawTankGraduations(ctx, surfaceY, snap, isDragging);

    if (this.anim.saltShakeTimer > 0) {
      this.drawSaltShakerAnim(ctx);
    }

    if (this.showForces && snap.object && snap.buoyancy) {
      const cx = TANK.x + TANK.w / 2;
      this.drawForceVectors(ctx, cx, this.anim.objY, snap, false, isDragging);
    }

    this.drawRightHudCard(ctx, snap, isDragging);
  }

  drawLiquidBody(ctx, x, surfaceY, w, h, liq, saltSpoons = 0) {
    if (h <= 0) return;
    const grad = ctx.createLinearGradient(0, surfaceY, 0, surfaceY + h);
    grad.addColorStop(0, liq.color);
    grad.addColorStop(1, liq.deepColor);

    ctx.beginPath();
    ctx.moveTo(x, surfaceY + h);
    ctx.lineTo(x, surfaceY);

    const amp = this.reducedMotion ? 0 : 1.6 + this.anim.waveAmp;
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const px = x + (w * i) / steps;
      const wave = Math.sin(this.time * 3.4 + i * 0.48) * amp
        + Math.cos(this.time * 2.1 - i * 0.3) * (amp * 0.4);
      ctx.lineTo(px, surfaceY + wave);
    }

    ctx.lineTo(x + w, surfaceY + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const px = x + (w * i) / steps;
      const wave = Math.sin(this.time * 3.4 + i * 0.48) * amp
        + Math.cos(this.time * 2.1 - i * 0.3) * (amp * 0.4);
      if (i === 0) ctx.moveTo(px, surfaceY + wave);
      else ctx.lineTo(px, surfaceY + wave);
    }
    ctx.strokeStyle = liq.surfaceColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    const label = liq.id === 'saltwater'
      ? `🧂 盐水 (${computeSaltWaterDensity(saltSpoons).toFixed(2)} g/cm³)`
      : `${liq.emoji} ${liq.name} (${liq.density.toFixed(2)} g/cm³)`;
    ctx.fillText(label, x + 12, TANK.bottomY - 8);
  }

  drawTankGraduations(ctx, surfaceY, snap, isDragging = false) {
    const rightX = TANK.x + TANK.w;
    ctx.font = '700 10.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';

    for (let ml = 50; ml <= 500; ml += 25) {
      const y = this.getTankSurfaceY(ml);
      const major = ml % 100 === 0;
      const mid = ml % 50 === 0;
      const tickLen = major ? 16 : (mid ? 11 : 6);
      ctx.strokeStyle = major ? 'rgba(15, 28, 46, 0.54)' : 'rgba(15, 28, 46, 0.24)';
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(rightX - tickLen, y);
      ctx.lineTo(rightX - 2, y);
      ctx.stroke();

      if (major) {
        ctx.fillStyle = '#2c415c';
        ctx.fillText(`${ml}`, rightX - 20, y + 3.5);
      }
    }

    const shownLevelMl = isDragging ? this.drag.instWaterMl : snap.waterLevelMl;
    const disp = isDragging ? Math.max(0, shownLevelMl - BASE_WATER_ML) : (snap.buoyancy ? snap.buoyancy.displacedMl : 0);
    const tagText = disp > 0.4
      ? `${shownLevelMl.toFixed(0)} mL (+${disp.toFixed(0)})`
      : `${shownLevelMl.toFixed(0)} mL`;

    ctx.fillStyle = '#0f1c2e';
    ctx.beginPath();
    ctx.moveTo(rightX + 3, surfaceY);
    ctx.lineTo(rightX + 12, surfaceY - 5);
    ctx.lineTo(rightX + 12, surfaceY + 5);
    ctx.closePath();
    ctx.fill();

    const pillW = 118;
    const pillX = rightX + 13;
    const pillY = clamp(surfaceY - 12, 54, 190);
    roundRectPath(ctx, pillX, pillY, pillW, 24, 7);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(tagText, pillX + pillW / 2, pillY + 15.5);
  }

  drawDensityGauge(ctx, snap) {
    const gx = 12;
    const gy = 54;
    const gw = 138;
    const gh = 272;

    roundRectPath(ctx, gx, gy, gw, gh, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = '900 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📊 密度对比尺', gx + gw / 2, gy + 20);

    ctx.fillStyle = '#5c738f';
    ctx.font = '700 9.5px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('上方更轻(浮) ↓ 下方更重(沉)', gx + gw / 2, gy + 36, gw - 16);

    const barX = gx + 59;
    const barTop = gy + 52;
    const barH = 174;
    const barW = 14;

    const grad = ctx.createLinearGradient(0, barTop, 0, barTop + barH);
    grad.addColorStop(0, '#bbf7d0');
    grad.addColorStop(0.5, '#7dd3fc');
    grad.addColorStop(1, '#fed7aa');
    roundRectPath(ctx, barX, barTop, barW, barH, 7);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.stroke();

    const mapDensityY = (rho) => {
      const norm = rho <= 2.0
        ? (rho / 2.0) * 0.82
        : 0.82 + Math.min(1, (rho - 2.0) / 6.0) * 0.18;
      return barTop + clamp(norm, 0.03, 0.97) * barH;
    };

    const liqY = mapDensityY(snap.fluidDensity);
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(barX - 4, liqY);
    ctx.lineTo(barX + barW + 4, liqY);
    ctx.stroke();

    ctx.fillStyle = '#1e40af';
    ctx.font = '900 10.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('液', barX - 7, liqY - 2);
    ctx.fillText(snap.fluidDensity.toFixed(2), barX - 7, liqY + 10);

    if (snap.object && snap.buoyancy) {
      const objRho = snap.buoyancy.effectiveDensity;
      const objY = mapDensityY(objRho);
      const badgeColor = snap.buoyancy.state === 'float'
        ? '#15803d'
        : (snap.buoyancy.state === 'suspend' ? '#7c3aed' : '#d97706');

      ctx.fillStyle = badgeColor;
      ctx.beginPath();
      ctx.moveTo(barX + barW + 2, objY);
      ctx.lineTo(barX + barW + 9, objY - 5);
      ctx.lineTo(barX + barW + 9, objY + 5);
      ctx.closePath();
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.font = '900 10.5px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText('物', barX + barW + 12, objY - 2);
      ctx.fillText(objRho.toFixed(2), barX + barW + 12, objY + 10);
    }

    const summaryY = gy + gh - 34;
    roundRectPath(ctx, gx + 8, summaryY, gw - 16, 26, 7);
    if (!snap.buoyancy) {
      ctx.fillStyle = '#eef3f9';
      ctx.fill();
      ctx.fillStyle = '#5c738f';
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('等待投放物体', gx + gw / 2, summaryY + 17);
    } else {
      const st = snap.buoyancy.state;
      ctx.fillStyle = st === 'float' ? '#dcfce7' : (st === 'suspend' ? '#f3e8ff' : '#ffedd5');
      ctx.fill();
      ctx.fillStyle = st === 'float' ? '#15803d' : (st === 'suspend' ? '#6d28d9' : '#c2410c');
      ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      const comp = st === 'float' ? 'ρ物 < ρ液 · 漂浮' : (st === 'suspend' ? 'ρ物 = ρ液 · 悬浮' : 'ρ物 > ρ液 · 沉底');
      ctx.fillText(comp, gx + gw / 2, summaryY + 17);
    }
  }

  drawRightHudCard(ctx, snap, isDragging = false) {
    const rx = 490;
    const ry = 212;
    const rw = 138;
    const rh = 114;

    // 高对比度 OLED 仪器面板
    roundRectPath(ctx, rx, ry, rw, rh, 11);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#2b4263';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚡ OLED 实时受力仪', rx + rw / 2, ry + 18);

    if (!snap.buoyancy || !snap.object) {
      ctx.fillStyle = '#8ea7c7';
      ctx.font = '700 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('放入物体查看', rx + rw / 2, ry + 56);
      ctx.fillText('F浮 与 G重 读数', rx + rw / 2, ry + 75);
      return;
    }

    const b = snap.buoyancy;
    const liveBuoy = isDragging ? this.drag.instBuoyN : b.actualBuoyancyN;
    ctx.textAlign = 'left';
    ctx.font = '800 11px ui-monospace, Menlo, Consolas, monospace';

    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`↑ F浮: ${liveBuoy.toFixed(2)} N`, rx + 10, ry + 40);

    ctx.fillStyle = '#fb923c';
    ctx.fillText(`↓ G重: ${b.weightN.toFixed(2)} N`, rx + 10, ry + 60);

    ctx.fillStyle = '#2dd4bf';
    ctx.fillText(`≈ Fmax: ${b.maxBuoyancyN.toFixed(2)} N`, rx + 10, ry + 80);

    if (isDragging) {
      const fHand = Math.abs(this.drag.handForceN);
      const dir = this.drag.handForceN < 0 ? '下压' : '提拉';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`✋${dir}: ${fHand.toFixed(2)} N`, rx + 10, ry + 100);
    } else {
      ctx.fillStyle = '#cbd9ee';
      ctx.fillText(`⚖ 总重: ${b.totalMassG.toFixed(0)} g`, rx + 10, ry + 100);
    }
  }

  drawSaltShakerAnim(ctx) {
    const t = this.anim.saltShakeTimer / 0.48;
    const shake = Math.sin(t * Math.PI * 6) * 6;
    const sx = TANK.x + TANK.w / 2 + 26 + shake;
    const sy = 22 + Math.abs(Math.sin(t * Math.PI * 3)) * 5;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.62);
    roundRectPath(ctx, -14, -18, 28, 34, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundRectPath(ctx, -12, 14, 24, 9, 3);
    ctx.fillStyle = '#94a3b8';
    ctx.fill();

    ctx.fillStyle = '#0f766e';
    ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('盐', 0, 3);
    ctx.restore();
  }

  // ==================== 场景 2：四层密度彩虹塔 ====================

  drawDensityTowerScene(ctx, snap) {
    const layers = getSortedTowerLayers(this.lab.towerLiquids);
    const totalH = TOWER.bottomY - TOWER.topY;
    const layerH = Math.min(62, totalH / Math.max(3, layers.length || 3));

    ctx.fillStyle = 'rgba(15, 28, 46, 0.13)';
    ctx.beginPath();
    ctx.ellipse(TOWER.x + TOWER.w / 2, TOWER.y + TOWER.h + 6, TOWER.w * 0.56, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    roundRectPath(ctx, TOWER.x - 16, TOWER.bottomY + 2, TOWER.w + 32, 10, 5);
    ctx.fillStyle = '#bae6fd';
    ctx.fill();
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    roundRectPath(ctx, TOWER.x, TOWER.y, TOWER.w, TOWER.h, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fill();
    ctx.clip();

    if (this.anim.pourTimer > 0) {
      ctx.fillStyle = this.anim.pourColor;
      ctx.fillRect(TOWER.x + TOWER.w / 2 - 5, TOWER.y, 10, TOWER.h);
    }

    const n = layers.length;
    const stackH = layerH * n;
    const topY = TOWER.bottomY - stackH;

    for (let i = 0; i < n; i++) {
      const liq = layers[i];
      const ly = topY + i * layerH;
      const grad = ctx.createLinearGradient(0, ly, 0, ly + layerH);
      grad.addColorStop(0, liq.color);
      grad.addColorStop(1, liq.deepColor);
      ctx.fillStyle = grad;
      ctx.fillRect(TOWER.x, ly, TOWER.w, layerH + 1);

      ctx.strokeStyle = liq.surfaceColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(TOWER.x, ly);
      ctx.lineTo(TOWER.x + TOWER.w, ly);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${liq.emoji} ${liq.shortName}`, TOWER.x + TOWER.w / 2, ly + layerH * 0.58);
    }

    if (n === 0) {
      ctx.fillStyle = '#5c738f';
      ctx.font = '800 13px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('点击右侧按钮', TOWER.x + TOWER.w / 2, TOWER.y + 135);
      ctx.fillText('倒入液体搭建彩虹塔', TOWER.x + TOWER.w / 2, TOWER.y + 157);
    }

    if (snap.object) {
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 2.4) * 2;
      this.drawObject(ctx, snap.object, TOWER.x + TOWER.w / 2, this.anim.objY + bob, this.anim.objTilt * 0.5, snap);
    }

    const shine = ctx.createLinearGradient(TOWER.x, 0, TOWER.x + 22, 0);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shine;
    ctx.fillRect(TOWER.x + 5, TOWER.y + 6, 18, TOWER.h - 12);
    ctx.restore();

    roundRectPath(ctx, TOWER.x, TOWER.y, TOWER.w, TOWER.h, 12);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 左侧各层密度标签连线
    for (let i = 0; i < n; i++) {
      const liq = layers[i];
      const cy = topY + (i + 0.5) * layerH;

      roundRectPath(ctx, 20, cy - 15, 174, 30, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#9fb7d0';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#0f1c2e';
      ctx.font = '800 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${liq.emoji} ${liq.name}`, 28, cy + 4);

      ctx.fillStyle = '#1d4ed8';
      ctx.font = '800 11px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${liq.density.toFixed(2)} g/cm³`, 186, cy + 4);

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(194, cy);
      ctx.lineTo(TOWER.x - 4, cy);
      ctx.stroke();
    }

    // 右侧 OLED 密度塔观测板
    const rx = 436;
    const ry = 66;
    const rw = 188;
    const rh = 204;
    roundRectPath(ctx, rx, ry, rw, rh, 12);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#2b4263';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 12.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌈 密度塔实验记录', rx + rw / 2, ry + 26);

    if (snap.object && snap.towerLayer) {
      ctx.fillStyle = '#eef6ff';
      ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(`当前物体：${snap.object.emoji} ${snap.object.name}`, rx + rw / 2, ry + 56);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 11.5px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(`物体密度：${snap.buoyancy.effectiveDensity.toFixed(2)} g/cm³`, rx + rw / 2, ry + 78);

      roundRectPath(ctx, rx + 12, ry + 96, rw - 24, 50, 9);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.stroke();

      ctx.fillStyle = '#9eb4d4';
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('最终停留位置', rx + rw / 2, ry + 115);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(snap.towerLayer.label, rx + rw / 2, ry + 135);

      ctx.fillStyle = '#8ea7c7';
      ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('打开下方「密度水压探针」', rx + rw / 2, ry + 170);
      ctx.fillText('可测各层实时静水压强！', rx + rw / 2, ry + 187);
    } else {
      ctx.fillStyle = '#9eb4d4';
      ctx.font = '700 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('密度大的液体沉在底层', rx + rw / 2, ry + 76);
      ctx.fillText('密度小的液体浮在顶层', rx + rw / 2, ry + 98);
      ctx.fillText('投入物体即可观察', rx + rw / 2, ry + 136);
      ctx.fillText('它会停在哪一层哦！', rx + rw / 2, ry + 156);
    }

    if (this.showForces && snap.object && snap.buoyancy && n > 0) {
      this.drawForceVectors(ctx, TOWER.x + TOWER.w / 2, this.anim.objY, snap, true, false);
    }
  }

  // ==================== 场景 3：阿基米德弹簧测力计 + 溢水杯实验台 ====================

  drawArchimedesScene(ctx) {
    const a = this.getArchimedesSnapshot();
    const liq = LIQUIDS[a.liquidId] || LIQUIDS.water;
    const blockY = this.getArchimedesBlockY(a.immersionRatio);
    const maxScaleN = a.weightAirN > 4.2 ? 8 : 4;

    // 1. 铁架台底座与立柱
    roundRectPath(ctx, ARCH.standX - 38, 322, 134, 12, 4);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 不锈钢立柱
    const rodGrad = ctx.createLinearGradient(ARCH.standX - 5, 0, ARCH.standX + 5, 0);
    rodGrad.addColorStop(0, '#94a3b8');
    rodGrad.addColorStop(0.5, '#e2e8f0');
    rodGrad.addColorStop(1, '#475569');
    ctx.fillStyle = rodGrad;
    ctx.fillRect(ARCH.standX - 4, 18, 8, 304);

    // 升降横臂（随浸没深度上下移动，物理直观！）
    const armShift = a.immersionRatio * 24;
    const scaleTopY = ARCH.scaleTopY + armShift;
    ctx.fillStyle = '#475569';
    roundRectPath(ctx, ARCH.standX - 10, scaleTopY + 2, 20, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(ARCH.standX + 6, scaleTopY + 6, ARCH.cx - ARCH.standX - 6, 6);

    // 2. 精密弹簧测力计（带透明视窗、螺旋弹簧、N 刻度、红指针）
    const sx = ARCH.cx - 22;
    const sw = 44;
    const sh = ARCH.scaleH;
    roundRectPath(ctx, sx, scaleTopY, sw, sh, 9);
    const bodyGrad = ctx.createLinearGradient(sx, 0, sx + sw, 0);
    bodyGrad.addColorStop(0, '#f8fafc');
    bodyGrad.addColorStop(0.5, '#e2e8f0');
    bodyGrad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 刻度窗口
    roundRectPath(ctx, sx + 6, scaleTopY + 12, sw - 12, sh - 22, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.stroke();

    const zeroY = scaleTopY + 20;
    const fullTickY = scaleTopY + sh - 18;
    const tickSpan = fullTickY - zeroY;
    const needleNorm = clamp(this.anim.archScaleN / maxScaleN, 0, 1);
    const needleY = zeroY + needleNorm * tickSpan;

    // 螺旋弹簧
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ARCH.cx, scaleTopY + 13);
    const coils = 8;
    for (let i = 0; i <= coils; i++) {
      const cy = lerp(scaleTopY + 15, needleY, i / coils);
      const cxOff = i === 0 || i === coils ? 0 : (i % 2 === 0 ? -5.5 : 5.5);
      ctx.lineTo(ARCH.cx + cxOff, cy);
    }
    ctx.stroke();

    // N 刻度线
    const majorStep = maxScaleN > 4 ? 2 : 1;
    ctx.font = '700 8.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    for (let n = 0; n <= maxScaleN; n += 0.5) {
      const ty = zeroY + (n / maxScaleN) * tickSpan;
      const isMajor = n % majorStep === 0;
      ctx.strokeStyle = isMajor ? '#0f172a' : '#94a3b8';
      ctx.lineWidth = isMajor ? 1.4 : 0.9;
      ctx.beginPath();
      ctx.moveTo(sx + sw - 14, ty);
      ctx.lineTo(sx + sw - 7, ty);
      ctx.stroke();
      if (isMajor) {
        ctx.fillStyle = '#334155';
        ctx.fillText(`${n}`, sx + 8, ty + 3);
      }
    }

    // 空中重力 G空 虚线参照标记
    const airNorm = clamp(a.weightAirN / maxScaleN, 0, 1);
    const airNeedleY = zeroY + airNorm * tickSpan;
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(sx + 7, airNeedleY);
    ctx.lineTo(sx + sw - 7, airNeedleY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 红指针
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(sx + 8, needleY);
    ctx.lineTo(sx + sw - 7, needleY);
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(ARCH.cx, needleY, 3, 0, Math.PI * 2);
    ctx.fill();

    // 测力计左侧 OLED 实时读数胶囊
    const badgeX = ARCH.standX + 14;
    const badgeY = scaleTopY + 34;
    roundRectPath(ctx, badgeX, badgeY, 82, 42, 7);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#9eb4d4';
    ctx.font = '800 9.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('弹簧读数 F拉', badgeX + 41, badgeY + 14);
    ctx.fillStyle = a.slack ? '#4ade80' : '#fbbf24';
    ctx.font = '900 14px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(`${a.tensionN.toFixed(2)} N`, badgeX + 41, badgeY + 33);

    // 悬吊拉线（木块漂浮松弛时绘轻微弧线）
    const hookBottomY = scaleTopY + sh + 8;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ARCH.cx, scaleTopY + sh);
    ctx.lineTo(ARCH.cx, hookBottomY);
    ctx.stroke();

    const blockTopY = blockY - ARCH.blockH / 2;
    ctx.strokeStyle = a.slack ? '#94a3b8' : '#1e293b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ARCH.cx, hookBottomY);
    if (a.slack) {
      ctx.quadraticCurveTo(ARCH.cx + 12, (hookBottomY + blockTopY) / 2, ARCH.cx, blockTopY);
    } else {
      ctx.lineTo(ARCH.cx, blockTopY);
    }
    ctx.stroke();

    // 3. 溢水杯（精确盛满至溢水口）
    ctx.save();
    roundRectPath(ctx, ARCH.canX, ARCH.canY, ARCH.canW, ARCH.canH, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();
    ctx.clip();

    // 杯内液体（液面始终精确保持在 spoutY，多余体积从侧嘴溢出！）
    const liqGrad = ctx.createLinearGradient(0, ARCH.spoutY, 0, ARCH.canY + ARCH.canH);
    liqGrad.addColorStop(0, liq.color);
    liqGrad.addColorStop(1, liq.deepColor);
    ctx.fillStyle = liqGrad;
    ctx.fillRect(ARCH.canX, ARCH.spoutY, ARCH.canW, ARCH.canY + ARCH.canH - ARCH.spoutY);

    ctx.strokeStyle = liq.surfaceColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ARCH.canX, ARCH.spoutY);
    ctx.lineTo(ARCH.canX + ARCH.canW, ARCH.spoutY);
    ctx.stroke();

    // 绘制悬挂实验物块（在杯内被液体半透明折射）
    this.drawArchimedesBlock(ctx, a.block, ARCH.cx, blockY);

    ctx.fillStyle = liq.color;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(ARCH.canX, ARCH.spoutY, ARCH.canW, ARCH.canY + ARCH.canH - ARCH.spoutY);
    ctx.globalAlpha = 1;
    ctx.restore();

    // 溢水杯玻璃轮廓 + 斜向溢水嘴
    roundRectPath(ctx, ARCH.canX, ARCH.canY, ARCH.canW, ARCH.canH, 10);
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 若物块部分在溢水杯外（空中部分），重绘上半部分确保不被杯口裁切
    if (blockY - ARCH.blockH / 2 < ARCH.canY) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ARCH.cx - 40, 0, 80, ARCH.canY + 1);
      ctx.clip();
      this.drawArchimedesBlock(ctx, a.block, ARCH.cx, blockY);
      ctx.restore();
    }

    // 溢水嘴斜管
    const spoutStartX = ARCH.canX + ARCH.canW - 2;
    const spoutEndX = spoutStartX + 48;
    const spoutEndY = ARCH.spoutY + 18;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(spoutStartX, ARCH.spoutY - 3);
    ctx.lineTo(spoutEndX, spoutEndY - 3);
    ctx.lineTo(spoutEndX - 2, spoutEndY + 5);
    ctx.lineTo(spoutStartX, ARCH.spoutY + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 溢出液流抛物线（浸入量增加或有溢出时）
    const isFlowing = this.anim.archSpillFlow > 0.02 || Math.abs(this.anim.archSpillMl - a.displacedMl) > 0.6;
    if (a.displacedMl > 0.2 && isFlowing) {
      ctx.save();
      ctx.strokeStyle = liq.deepColor;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(spoutStartX + 4, ARCH.spoutY + 2);
      ctx.lineTo(spoutEndX, spoutEndY + 1);
      const catchSurfY = ARCH.cylY + ARCH.cylH - clamp(this.anim.archSpillMl / 140, 0, 1) * (ARCH.cylH - 10);
      ctx.quadraticCurveTo(spoutEndX + 24, spoutEndY + 12, ARCH.cylX + ARCH.cylW * 0.48, catchSurfY);
      ctx.stroke();
      ctx.restore();
    }

    // 定格对照物块幽灵位置
    if (this.snapshot && this.snapshot.mode === 'archimedes') {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, ARCH.cx - ARCH.blockW / 2 - 2, this.snapshot.blockY - ARCH.blockH / 2 - 2, ARCH.blockW + 4, ARCH.blockH + 4, 6);
      ctx.stroke();
      ctx.restore();
    }

    // 4. 接水小量筒 + 电子天平底座
    const fillFrac = clamp(this.anim.archSpillMl / 140, 0, 1);
    const fillH = fillFrac * (ARCH.cylH - 10);

    ctx.save();
    roundRectPath(ctx, ARCH.cylX, ARCH.cylY, ARCH.cylW, ARCH.cylH, 7);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
    ctx.clip();

    if (fillH > 0.5) {
      const cGrad = ctx.createLinearGradient(0, ARCH.cylY + ARCH.cylH - fillH, 0, ARCH.cylY + ARCH.cylH);
      cGrad.addColorStop(0, liq.color);
      cGrad.addColorStop(1, liq.deepColor);
      ctx.fillStyle = cGrad;
      ctx.fillRect(ARCH.cylX, ARCH.cylY + ARCH.cylH - fillH, ARCH.cylW, fillH);
      ctx.strokeStyle = liq.surfaceColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ARCH.cylX, ARCH.cylY + ARCH.cylH - fillH);
      ctx.lineTo(ARCH.cylX + ARCH.cylW, ARCH.cylY + ARCH.cylH - fillH);
      ctx.stroke();
    }
    ctx.restore();

    roundRectPath(ctx, ARCH.cylX, ARCH.cylY, ARCH.cylW, ARCH.cylH, 7);
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 小量筒刻度 (0..120 mL)
    ctx.font = '700 8.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    for (let ml = 20; ml <= 120; ml += 20) {
      const ty = ARCH.cylY + ARCH.cylH - (ml / 140) * (ARCH.cylH - 10);
      const major = ml % 40 === 0;
      ctx.strokeStyle = major ? '#0f172a' : '#64748b';
      ctx.lineWidth = major ? 1.3 : 0.9;
      ctx.beginPath();
      ctx.moveTo(ARCH.cylX + 2, ty);
      ctx.lineTo(ARCH.cylX + (major ? 12 : 7), ty);
      ctx.stroke();
      if (major) {
        ctx.fillStyle = '#334155';
        ctx.fillText(`${ml}`, ARCH.cylX + 14, ty + 3);
      }
    }

    // 迷你电子秤底座（显示 G排水）
    roundRectPath(ctx, ARCH.cylX - 14, ARCH.scaleBaseY, ARCH.cylW + 28, 32, 7);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    roundRectPath(ctx, ARCH.cylX - 6, ARCH.scaleBaseY + 6, ARCH.cylW + 12, 20, 4);
    ctx.fillStyle = '#071324';
    ctx.fill();
    ctx.fillStyle = '#2dd4bf';
    ctx.font = '900 11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`G排 ${a.displacedWeightN.toFixed(2)}N`, ARCH.cylX + ARCH.cylW / 2, ARCH.scaleBaseY + 20);

    // 标签标注
    ctx.fillStyle = '#334155';
    ctx.font = '800 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('溢水杯', ARCH.canX + ARCH.canW / 2, ARCH.canY + ARCH.canH + 16);
    ctx.fillText('接水小量筒', ARCH.cylX + ARCH.cylW / 2, ARCH.scaleBaseY + 45);

    // 受力矢量（F浮 vs G空，错开物块中心文字确保清晰可读）
    if (this.showForces) {
      const maxN = Math.max(a.weightAirN, a.buoyancyN, 0.8);
      const sc = 46 / maxN;
      if (a.buoyancyN > 0.01) {
        this.drawArrow(ctx, ARCH.cx - 28, blockY, ARCH.cx - 28, blockY - clamp(a.buoyancyN * sc, 16, 56), '#0284c7', `F浮 ${a.buoyancyN.toFixed(2)}N`, 'up');
      }
      this.drawArrow(ctx, ARCH.cx + 28, blockY, ARCH.cx + 28, blockY + clamp(a.weightAirN * sc, 16, 56), '#ea580c', `G空 ${a.weightAirN.toFixed(2)}N`, 'down');
    }

    // 5. 右侧阿基米德定量证明 OLED 仪表卡
    const px = 448;
    const py = 28;
    const pw = 178;
    const ph = 294;
    roundRectPath(ctx, px, py, pw, ph, 12);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = a.verified ? '#22c55e' : '#2b4263';
    ctx.lineWidth = a.verified ? 2 : 1.5;
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 12.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚖️ 阿基米德定量验证', px + pw / 2, py + 24);

    const rows = [
      { k: '空中重力 G空', v: `${a.weightAirN.toFixed(2)} N`, c: '#fb923c' },
      { k: '弹簧读数 F拉', v: `${a.tensionN.toFixed(2)} N`, c: '#fbbf24' },
      { k: '拉力差 G空 - F拉', v: `${a.apparentLossN.toFixed(2)} N`, c: '#38bdf8' },
      { k: '排开体积 V排', v: `${a.displacedMl.toFixed(1)} mL`, c: '#cbd9ee' },
      { k: '排开液重 G排水', v: `${a.displacedWeightN.toFixed(2)} N`, c: '#2dd4bf' },
    ];
    rows.forEach((row, idx) => {
      const ry = py + 48 + idx * 36;
      roundRectPath(ctx, px + 10, ry - 12, pw - 20, 29, 6);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fill();
      ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = '#9eb4d4';
      ctx.textAlign = 'left';
      ctx.fillText(row.k, px + 16, ry + 6);
      ctx.font = '900 12px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillStyle = row.c;
      ctx.textAlign = 'right';
      ctx.fillText(row.v, px + pw - 16, ry + 6);
    });

    // 底部结论灯牌
    const by = py + 228;
    roundRectPath(ctx, px + 10, by, pw - 20, 54, 8);
    ctx.fillStyle = a.verified
      ? 'rgba(22, 163, 74, 0.24)'
      : (a.slack ? 'rgba(56, 189, 248, 0.2)' : 'rgba(148, 184, 232, 0.12)');
    ctx.fill();
    ctx.strokeStyle = a.verified ? '#4ade80' : (a.slack ? '#38bdf8' : '#475569');
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'center';
    if (a.verified) {
      ctx.fillStyle = '#86efac';
      ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('✅ 阿基米德原理成立！', px + pw / 2, by + 22);
      ctx.font = '800 11px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText('F浮 = G空 - F拉 = G排水', px + pw / 2, by + 41);
    } else if (a.slack) {
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('🎈 物体密度小于液体', px + pw / 2, by + 22);
      ctx.font = '800 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('已漂浮，弹簧拉力归零', px + pw / 2, by + 40);
    } else {
      ctx.fillStyle = '#cbd9ee';
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('↕ 向下拖动物块入水', px + pw / 2, by + 23);
      ctx.fillStyle = '#9eb4d4';
      ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('对比 G空 - F拉 与 G排水', px + pw / 2, by + 41);
    }
  }

  drawArchimedesBlock(ctx, block, cx, cy) {
    const hw = ARCH.blockW / 2;
    const hh = ARCH.blockH / 2;
    ctx.save();
    ctx.translate(cx, cy);

    // 顶部金属吊环
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, -hh - 3, 5, Math.PI, 0);
    ctx.stroke();

    roundRectPath(ctx, -hw, -hh, ARCH.blockW, ARCH.blockH, 6);
    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, block.color);
    grad.addColorStop(1, block.stroke);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = block.stroke;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = block.id === 'aluminum' ? '#0f172a' : '#f8fafc';
    ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(block.name, 0, -2);
    ctx.font = '800 9.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(`${block.density.toFixed(2)}`, 0, 12);
    ctx.restore();
  }

  // ==================== 场景 4：潜水艇压载水舱沙盒 ====================

  drawSubmarineScene(ctx) {
    const s = this.getSubmarineSnapshot();
    const liq = s.liquidId === 'saltwater' ? LIQUIDS.saltwater : LIQUIDS.water;

    // 1. 左侧：潜艇密度与浮沉状态标尺
    this.drawSubmarineDensityGauge(ctx, s);

    // 2. 深水实验舱
    ctx.fillStyle = 'rgba(15, 28, 46, 0.14)';
    ctx.beginPath();
    ctx.ellipse(SUB_TANK.x + SUB_TANK.w / 2, SUB_TANK.y + SUB_TANK.h + 6, SUB_TANK.w * 0.49, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, SUB_TANK.x, SUB_TANK.y, SUB_TANK.w, SUB_TANK.h, 14);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();
    ctx.clip();

    // 水体渐变
    const waterH = SUB_TANK.y + SUB_TANK.h - SUB_TANK.surfaceY;
    const grad = ctx.createLinearGradient(0, SUB_TANK.surfaceY, 0, SUB_TANK.bottomY);
    grad.addColorStop(0, s.liquidId === 'saltwater' ? 'rgba(20, 184, 166, 0.62)' : 'rgba(56, 189, 248, 0.58)');
    grad.addColorStop(0.65, s.liquidId === 'saltwater' ? 'rgba(13, 148, 136, 0.85)' : 'rgba(3, 105, 161, 0.84)');
    grad.addColorStop(1, '#0c2d48');

    ctx.beginPath();
    ctx.moveTo(SUB_TANK.x, SUB_TANK.y + SUB_TANK.h);
    ctx.lineTo(SUB_TANK.x, SUB_TANK.surfaceY);
    const amp = this.reducedMotion ? 0 : 1.8 + this.anim.waveAmp;
    for (let i = 0; i <= 26; i++) {
      const px = SUB_TANK.x + (SUB_TANK.w * i) / 26;
      const wy = SUB_TANK.surfaceY + Math.sin(this.time * 3.1 + i * 0.45) * amp;
      ctx.lineTo(px, wy);
    }
    ctx.lineTo(SUB_TANK.x + SUB_TANK.w, SUB_TANK.y + SUB_TANK.h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 顶部水面高光
    ctx.strokeStyle = liq.surfaceColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    for (let i = 0; i <= 26; i++) {
      const px = SUB_TANK.x + (SUB_TANK.w * i) / 26;
      const wy = SUB_TANK.surfaceY + Math.sin(this.time * 3.1 + i * 0.45) * amp;
      if (i === 0) ctx.moveTo(px, wy);
      else ctx.lineTo(px, wy);
    }
    ctx.stroke();

    // 海底泥沙层
    ctx.fillStyle = '#92400e';
    ctx.fillRect(SUB_TANK.x, SUB_TANK.bottomY - 6, SUB_TANK.w, 16);
    ctx.fillStyle = '#b45309';
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.ellipse(SUB_TANK.x + 22 + i * 40, SUB_TANK.bottomY - 4, 18, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 深度标尺 (cm)
    ctx.font = '700 9.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    for (let cm = 0; cm <= 20; cm += 5) {
      const ty = SUB_TANK.surfaceY + cm * PX_PER_CM;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(SUB_TANK.x + SUB_TANK.w - 14, ty);
      ctx.lineTo(SUB_TANK.x + SUB_TANK.w - 3, ty);
      ctx.stroke();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
      ctx.fillText(`${cm}cm`, SUB_TANK.x + SUB_TANK.w - 17, ty + 3);
    }

    // 定格对照潜艇幽灵线
    if (this.snapshot && this.snapshot.mode === 'submarine') {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(SUB_TANK.x + 8, this.snapshot.subY);
      ctx.lineTo(SUB_TANK.x + SUB_TANK.w - 42, this.snapshot.subY);
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = '800 10px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(this.snapshot.label, SUB_TANK.x + 12, this.snapshot.subY - 5);
      ctx.restore();
    }

    // 剖面潜水艇精绘
    const bob = (!this.reducedMotion && s.state !== 'sink')
      ? Math.sin(this.time * 2.2) * (s.state === 'suspend' ? 2.2 : 1.6)
      : 0;
    this.drawCutawaySubmarine(ctx, SUB_TANK.cx, this.anim.subY + bob, s);

    ctx.restore();

    roundRectPath(ctx, SUB_TANK.x, SUB_TANK.y, SUB_TANK.w, SUB_TANK.h, 14);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 受力矢量（错开中央驾驶舱视窗，保持读数清晰）
    if (this.showForces) {
      const maxN = Math.max(s.actualBuoyancyN, s.weightN, 1.0);
      const sc = 48 / maxN;
      this.drawArrow(ctx, SUB_TANK.cx - 24, this.anim.subY, SUB_TANK.cx - 24, this.anim.subY - clamp(s.actualBuoyancyN * sc, 20, 56), '#0284c7', `F浮 ${s.actualBuoyancyN.toFixed(2)}N`, 'up');
      this.drawArrow(ctx, SUB_TANK.cx + 24, this.anim.subY, SUB_TANK.cx + 24, this.anim.subY + clamp(s.weightN * sc, 20, 56), '#ea580c', `G总 ${s.weightN.toFixed(2)}N`, 'down');
    }

    // 3. 右侧 OLED 潜艇主控仪表盘
    const rx = 486;
    const ry = 44;
    const rw = 140;
    const rh = 288;
    roundRectPath(ctx, rx, ry, rw, rh, 12);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = s.state === 'suspend' ? '#4ade80' : '#2b4263';
    ctx.lineWidth = s.state === 'suspend' ? 2 : 1.5;
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🚤 潜艇压载控制台', rx + rw / 2, ry + 23);

    const subRows = [
      { k: '干船体质量', v: `${s.dryMassG} g`, c: '#cbd9ee' },
      { k: '压载水质量', v: `+${s.ballastMassG.toFixed(0)} g`, c: '#38bdf8' },
      { k: '潜艇总质量', v: `${s.totalMassG.toFixed(0)} g`, c: '#fb923c' },
      { k: '平均密度 ρ艇', v: `${s.averageDensity.toFixed(2)} g/cm³`, c: s.state === 'suspend' ? '#4ade80' : '#fbbf24' },
      { k: '环境液体 ρ液', v: `${s.fluidDensity.toFixed(2)} g/cm³`, c: '#2dd4bf' },
      { k: '潜深 / 水压', v: `${s.depthCm.toFixed(1)}cm · ${s.pressurePa.toFixed(0)}Pa`, c: '#e0f2fe' },
    ];
    subRows.forEach((row, idx) => {
      const y = ry + 42 + idx * 33;
      ctx.fillStyle = '#8ea7c7';
      ctx.font = '700 10px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(row.k, rx + 10, y);
      ctx.fillStyle = row.c;
      ctx.font = '900 11px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(row.v, rx + 10, y + 14);
    });

    // 状态灯牌
    const stY = ry + 240;
    roundRectPath(ctx, rx + 10, stY, rw - 20, 36, 8);
    ctx.fillStyle = s.state === 'suspend'
      ? 'rgba(22, 163, 74, 0.28)'
      : (s.state === 'float' ? 'rgba(56, 189, 248, 0.24)' : 'rgba(234, 88, 12, 0.25)');
    ctx.fill();
    ctx.strokeStyle = s.state === 'suspend' ? '#4ade80' : (s.state === 'float' ? '#38bdf8' : '#fb923c');
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 12.5px -apple-system, "PingFang SC", sans-serif';
    const badge = s.state === 'suspend' ? '⚖️ 悬浮平衡' : (s.state === 'float' ? '🎈 排水上浮' : '⬇️ 注水下潜');
    ctx.fillText(badge, rx + rw / 2, stY + 23);
  }

  drawSubmarineDensityGauge(ctx, s) {
    const gx = 10;
    const gy = 44;
    const gw = 134;
    const gh = 288;

    roundRectPath(ctx, gx, gy, gw, gh, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f1c2e';
    ctx.font = '900 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚖️ 潜艇密度平衡尺', gx + gw / 2, gy + 20);

    ctx.fillStyle = '#5c738f';
    ctx.font = '700 9.5px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('上方更轻(浮) ↓ 下方更重(沉)', gx + gw / 2, gy + 36, gw - 16);

    const barX = gx + 57;
    const barTop = gy + 52;
    const barH = 188;
    const barW = 14;

    const grad = ctx.createLinearGradient(0, barTop, 0, barTop + barH);
    grad.addColorStop(0, '#bbf7d0');
    grad.addColorStop(0.5, '#7dd3fc');
    grad.addColorStop(1, '#fdba74');
    roundRectPath(ctx, barX, barTop, barW, barH, 7);
    ctx.fillStyle = grad;
    ctx.fill();

    const mapY = (rho) => barTop + clamp((rho - 0.75) / 0.55, 0.02, 0.98) * barH;

    // 中性悬浮绿色目标带
    const liqY = mapY(s.fluidDensity);
    ctx.fillStyle = 'rgba(22, 163, 74, 0.25)';
    ctx.fillRect(barX - 8, liqY - 6, barW + 16, 12);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(barX - 6, liqY);
    ctx.lineTo(barX + barW + 6, liqY);
    ctx.stroke();

    ctx.fillStyle = '#15803d';
    ctx.font = '900 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('液密', barX - 8, liqY - 2);
    ctx.fillText(s.fluidDensity.toFixed(2), barX - 8, liqY + 10);

    // 潜艇平均密度指针
    const subY = mapY(s.averageDensity);
    const ptrColor = s.state === 'suspend' ? '#15803d' : (s.state === 'float' ? '#0284c7' : '#ea580c');
    ctx.fillStyle = ptrColor;
    ctx.beginPath();
    ctx.moveTo(barX + barW + 2, subY);
    ctx.lineTo(barX + barW + 10, subY - 5);
    ctx.lineTo(barX + barW + 10, subY + 5);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillText('潜艇', barX + barW + 12, subY - 2);
    ctx.fillText(s.averageDensity.toFixed(2), barX + barW + 12, subY + 10);

    const sumY = gy + gh - 34;
    roundRectPath(ctx, gx + 8, sumY, gw - 16, 26, 7);
    ctx.fillStyle = s.state === 'suspend' ? '#dcfce7' : (s.state === 'float' ? '#e0f2fe' : '#ffedd5');
    ctx.fill();
    ctx.fillStyle = ptrColor;
    ctx.font = '900 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`压载舱注水 ${s.ballastPercent}%`, gx + gw / 2, sumY + 17);
  }

  drawCutawaySubmarine(ctx, cx, cy, s) {
    ctx.save();
    ctx.translate(cx, cy);

    // 指挥塔（Conning Tower）+ 潜望镜
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(4, -36);
    ctx.lineTo(4, -49);
    ctx.lineTo(13, -49);
    ctx.stroke();

    roundRectPath(ctx, -12, -37, 28, 18, 6);
    ctx.fillStyle = '#eab308';
    ctx.fill();
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 尾舵与旋转螺旋桨
    ctx.fillStyle = '#ca8a04';
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-62, 0);
    ctx.lineTo(-78, -14);
    ctx.lineTo(-73, 0);
    ctx.lineTo(-78, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const bladeH = 4 + Math.abs(Math.sin(this.anim.propAngle)) * 10;
    ctx.fillStyle = '#475569';
    ctx.fillRect(-83, -bladeH, 5, bladeH * 2);

    // 潜艇流线外壳
    ctx.beginPath();
    ctx.ellipse(0, 0, 68, 24, 0, 0, Math.PI * 2);
    const hullGrad = ctx.createLinearGradient(0, -24, 0, 24);
    hullGrad.addColorStop(0, '#fde047');
    hullGrad.addColorStop(0.55, '#eab308');
    hullGrad.addColorStop(1, '#a16207');
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 剖面视窗：前后两个透明压载水舱 + 中间干燥驾驶舱
    const tanks = [
      { x: -46, w: 28 },
      { x: 18, w: 28 },
    ];
    const tankY = -14;
    const tankH = 28;
    const fillFrac = clamp(this.anim.subBallastVisual, 0, 1);

    for (const tk of tanks) {
      ctx.save();
      roundRectPath(ctx, tk.x, tankY, tk.w, tankH, 5);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.92)'; // 上部压缩空气区
      ctx.fill();
      ctx.clip();

      const fillH = fillFrac * tankH;
      if (fillH > 0.5) {
        ctx.fillStyle = s.liquidId === 'saltwater' ? '#0d9488' : '#0284c7';
        ctx.fillRect(tk.x, tankY + tankH - fillH, tk.w, fillH);
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tk.x, tankY + tankH - fillH);
        ctx.lineTo(tk.x + tk.w, tankY + tankH - fillH);
        ctx.stroke();
      }
      ctx.restore();

      roundRectPath(ctx, tk.x, tankY, tk.w, tankH, 5);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 注水/排水阀门动画提示
      if (this.anim.subValveMode === 'flood') {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(tk.x + tk.w / 2, tankY + tankH + 2, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (this.anim.subValveMode === 'blow') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(tk.x + tk.w / 2, tankY + tankH + 3, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 中央干燥驾驶舱舷窗
    roundRectPath(ctx, -14, -13, 28, 26, 6);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '900 9.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${s.ballastPercent}%`, 0, -1);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 8.5px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('压载舱', 0, 10);

    // 舰首探照灯
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(58, -3, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  // ==================== 8 种物理实验对象精绘 ====================

  drawObject(ctx, obj, cx, cy, tilt, snap) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);

    switch (obj.id) {
      case 'foam':
        this.drawFoam(ctx);
        break;
      case 'wood':
        this.drawWood(ctx);
        break;
      case 'ice':
        this.drawIce(ctx);
        break;
      case 'egg':
        this.drawEgg(ctx);
        break;
      case 'clayBall':
        this.drawClayBoat(ctx, 0, 0, true);
        break;
      case 'clayBoat':
        this.drawClayBoat(ctx, this.lab.boatShape, this.lab.marbleCount, snap.buoyancy?.state === 'sink');
        break;
      case 'stone':
        this.drawStone(ctx);
        break;
      case 'iron':
        this.drawIron(ctx);
        break;
      default:
        break;
    }

    ctx.restore();
  }

  drawFoam(ctx) {
    roundRectPath(ctx, -34, -26, 68, 52, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    const dots = [[-20, -14], [-6, -16], [10, -12], [22, -6], [-18, 4], [0, 0], [16, 10], [-10, 14], [6, 15]];
    for (const [dx, dy] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawObjectTag(ctx, '泡沫', '#334155');
  }

  drawWood(ctx) {
    roundRectPath(ctx, -36, -27, 72, 54, 8);
    const grad = ctx.createLinearGradient(-36, -27, 36, 27);
    grad.addColorStop(0, '#d99b66');
    grad.addColorStop(1, '#a96c38');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
    ctx.lineWidth = 1.6;
    for (const yOff of [-13, 0, 13]) {
      ctx.beginPath();
      ctx.moveTo(-30, yOff);
      ctx.quadraticCurveTo(0, yOff - 5, 30, yOff);
      ctx.stroke();
    }
    this.drawObjectTag(ctx, '木块', '#fffbeb');
  }

  drawIce(ctx) {
    roundRectPath(ctx, -32, -27, 64, 54, 10);
    const grad = ctx.createLinearGradient(-32, -27, 32, 27);
    grad.addColorStop(0, 'rgba(224, 242, 254, 0.94)');
    grad.addColorStop(0.6, 'rgba(125, 211, 252, 0.85)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.82)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-20, -16);
    ctx.lineTo(-4, -16);
    ctx.moveTo(-22, -6);
    ctx.lineTo(-10, -18);
    ctx.stroke();

    this.drawObjectTag(ctx, '冰块', '#0c4a6e');
  }

  drawEgg(ctx) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 27, 0, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(-7, -9, 3, 0, 2, 30);
    grad.addColorStop(0, '#fff7ed');
    grad.addColorStop(0.55, '#fed7aa');
    grad.addColorStop(1, '#d9a473');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(-8, -10, 4.5, 7, -0.35, 0, Math.PI * 2);
    ctx.fill();

    this.drawObjectTag(ctx, '鸡蛋', '#78350f', 5);
  }

  drawClayBoat(ctx, shape, marbleCount, isSunk) {
    const t = clamp(shape / 100, 0, 1);

    if (t < 0.14) {
      const rx = lerp(26, 36, t / 0.14);
      const ry = lerp(26, 20, t / 0.14);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      const grad = ctx.createRadialGradient(-8, -8, 4, 0, 2, 34);
      grad.addColorStop(0, '#fb923c');
      grad.addColorStop(0.6, '#ea580c');
      grad.addColorStop(1, '#9a3412');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      this.drawObjectTag(ctx, '泥球', '#fff7ed');
      return;
    }

    const k = (t - 0.14) / 0.86;
    const halfW = lerp(38, 86, k);
    const topY = lerp(-14, -24, k);
    const botY = lerp(20, 28, k);
    const wall = lerp(11, 7, k);

    ctx.beginPath();
    ctx.moveTo(-halfW + wall, topY + 2);
    ctx.quadraticCurveTo(-halfW * 0.74, botY - wall, 0, botY - wall);
    ctx.quadraticCurveTo(halfW * 0.74, botY - wall, halfW - wall, topY + 2);
    ctx.closePath();
    ctx.fillStyle = isSunk ? 'rgba(56, 189, 248, 0.52)' : 'rgba(255, 247, 237, 0.82)';
    ctx.fill();

    if (marbleCount > 0) {
      const r = 6.2;
      const maxPerRow = Math.max(3, Math.floor((halfW * 1.4) / (r * 2.15)));
      for (let i = 0; i < marbleCount; i++) {
        const row = Math.floor(i / maxPerRow);
        const col = i % maxPerRow;
        const rowItems = Math.min(maxPerRow, marbleCount - row * maxPerRow);
        const mx = (col - (rowItems - 1) / 2) * (r * 2.1);
        const my = (botY - wall - r - 2) - row * (r * 1.75);

        const mGrad = ctx.createRadialGradient(mx - 2, my - 2, 1, mx, my, r);
        mGrad.addColorStop(0, '#ffffff');
        mGrad.addColorStop(0.45, '#38bdf8');
        mGrad.addColorStop(1, '#4338ca');
        ctx.fillStyle = mGrad;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    ctx.beginPath();
    ctx.moveTo(-halfW, topY);
    ctx.quadraticCurveTo(-halfW * 0.82, botY, 0, botY);
    ctx.quadraticCurveTo(halfW * 0.82, botY, halfW, topY);
    ctx.lineTo(halfW - wall, topY);
    ctx.quadraticCurveTo(halfW * 0.7, botY - wall, 0, botY - wall);
    ctx.quadraticCurveTo(-halfW * 0.7, botY - wall, -halfW + wall, topY);
    ctx.closePath();

    const clayGrad = ctx.createLinearGradient(0, topY, 0, botY);
    clayGrad.addColorStop(0, '#fb923c');
    clayGrad.addColorStop(0.5, '#ea580c');
    clayGrad.addColorStop(1, '#9a3412');
    ctx.fillStyle = clayGrad;
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#fff7ed';
    ctx.font = '800 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    const tag = marbleCount > 0 ? `载 ${marbleCount} 珠` : '橡皮泥船';
    ctx.fillText(tag, 0, botY - 1.5);
  }

  drawStone(ctx) {
    ctx.beginPath();
    ctx.moveTo(-24, -6);
    ctx.lineTo(-14, -21);
    ctx.lineTo(12, -19);
    ctx.lineTo(25, -4);
    ctx.lineTo(20, 18);
    ctx.lineTo(-12, 21);
    ctx.lineTo(-26, 10);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-24, -20, 22, 20);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(1, '#475569');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(-8, -9, 3, 0, Math.PI * 2);
    ctx.arc(8, 6, 2.2, 0, Math.PI * 2);
    ctx.fill();

    this.drawObjectTag(ctx, '石头', '#f8fafc');
  }

  drawIron(ctx) {
    roundRectPath(ctx, -24, -20, 48, 40, 6);
    const grad = ctx.createLinearGradient(-24, -20, 24, 20);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(0.5, '#475569');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -12);
    ctx.lineTo(16, -12);
    ctx.stroke();

    this.drawObjectTag(ctx, '铁 Fe', '#f8fafc');
  }

  drawObjectTag(ctx, text, color, dy = 4) {
    ctx.fillStyle = color;
    ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, dy);
  }

  // ==================== 受力矢量箭头 ====================

  drawForceVectors(ctx, cx, cy, snap, isTower = false, isDragging = false) {
    const b = snap.buoyancy;
    if (!b) return;

    const targetY = this.getTargetObjectY(snap);
    let shownBuoyN = isDragging ? this.drag.instBuoyN : b.actualBuoyancyN;
    const shownWeightN = b.weightN;
    if (isTower && snap.towerLayer) {
      if (snap.towerLayer.position === 'bottom') {
        const layers = getSortedTowerLayers(this.lab.towerLiquids);
        const bottomLiq = layers[layers.length - 1];
        const bottomDensity = bottomLiq ? bottomLiq.density : 1.0;
        shownBuoyN = Math.min(shownWeightN, (bottomDensity * b.volumeCm3 / 1000) * GRAVITY);
      } else {
        shownBuoyN = shownWeightN;
      }
    } else if (!isTower && !isDragging && (cy - targetY) > 10 && b.maxBuoyancyN > b.weightN) {
      shownBuoyN = b.maxBuoyancyN;
    }

    const maxN = Math.max(shownBuoyN, shownWeightN, 0.5);
    const scale = 58 / maxN;
    const upLen = shownBuoyN > 0.01 ? clamp(shownBuoyN * scale, 18, 70) : 0;
    const downLen = clamp(shownWeightN * scale, 18, 70);

    const upX = cx - 9;
    if (upLen > 0) {
      this.drawArrow(ctx, upX, cy, upX, cy - upLen, '#0284c7', `F浮 ${shownBuoyN.toFixed(2)}N`, 'up');
    }

    const downX = cx + 9;
    this.drawArrow(ctx, downX, cy, downX, cy + downLen, '#ea580c', `G重 ${shownWeightN.toFixed(2)}N`, 'down');

    // 拖拽时的外加手推力 / 提拉力箭头
    if (isDragging && Math.abs(this.drag.handForceN) > 0.04) {
      const fHand = Math.abs(this.drag.handForceN);
      const handLen = clamp(fHand * scale, 18, 60);
      const pushDown = this.drag.handForceN < 0;
      const hx = cx + 26;
      this.drawArrow(
        ctx,
        hx,
        cy,
        hx,
        pushDown ? cy + handLen : cy - handLen,
        '#7c3aed',
        `F手 ${fHand.toFixed(2)}N`,
        pushDown ? 'down' : 'up',
      );
    }
  }

  drawArrow(ctx, x1, y1, x2, y2, color, label, dir) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const head = 9;
    const sign = dir === 'up' ? 1 : -1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 6, y2 + sign * head);
    ctx.lineTo(x2 + 6, y2 + sign * head);
    ctx.closePath();
    ctx.fill();

    ctx.font = '900 10.5px ui-monospace, Menlo, Consolas, monospace';
    const textW = ctx.measureText(label).width + 10;
    const lx = dir === 'up' ? x2 - textW - 8 : x2 + 8;
    const ly = clamp(y2 + (dir === 'up' ? -10 : -8), 16, H - 24);
    roundRectPath(ctx, lx, ly, textW, 19, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(label, lx + textW / 2, ly + 13);
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'bubble') {
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'salt') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
      } else {
        ctx.fillStyle = p.color || '#bae6fd';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

if (typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__buoyancyLab = new BuoyancyLabGame();
  });
}
