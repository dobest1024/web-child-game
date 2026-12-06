// 水滴变形实验室 (states-lab) - Pro 虚拟热学实验台（三态变化、潜热曲线、气压沸点与干冰升华）
import {
  STATE_INFO,
  TRANSITION_TABLE,
  ALL_TRANSITIONS,
  SANDBOX_CONFIG,
  DRY_ICE_SUBLIMATION_C,
  ALTITUDE_PRESSURE_PRESETS,
  createSandboxState,
  evaluateSandboxStep,
  computeBoilingPointC,
  computeAltitudeFromPressure,
  computeMolecularSpeedMs,
  createHeatingCurveState,
  computeHeatingCurveStep,
  computeDryIceState,
  sampleThermalProbe,
  getWaterState,
  getTransitionProcess,
  computeEvaporationRate,
  getEvaporationLevel,
  getWeatherPhenomenon,
  advanceWaterCycle,
  collectObservedTransitions,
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

const STORAGE_KEY = 'lpi:states-lab';
const W = 640;
const H = 380;

const WIND_LABELS = ['0 级 无风', '1 级 微风', '2 级 和风', '3 级 强风'];
const AREA_LABELS = { 1: '叠成团（小）', 2: '半展开（中）', 3: '完全展开（大）' };
const TRANSITION_LABELS = Object.fromEntries(
  Object.values(TRANSITION_TABLE).map((item) => [item.id, item.name]),
);

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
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

class StatesLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.mode = 'levels'; // 'levels' | 'sandbox'
    this.sandboxBench = 'classic'; // 'classic' | 'pressure' | 'dryice'
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showMicroscope = true;
    this.lastSfxTime = 0;
    this.lastTransitionId = null;

    this.sandboxSim = createSandboxState();
    this.sandboxLastCallout = null;

    // Pro 热学新实验状态
    this.pressureAtm = 1.0;
    this.dryIce = {
      benchMode: 'sublimation', // 'sublimation' | 'frost'
      pellets: 3,
      medium: 'water', // 'water' | 'air'
      mediumTempC: 45,
      cupTempC: -14,
      humidityPct: 80,
    };

    // 潜热曲线扫描状态
    this.sweepMode = 'idle'; // 'idle' | 'heat' | 'cool'
    this.curveState = createHeatingCurveState({ startTempC: 20, pressureAtm: 1.0 });
    this.curvePoints = [{ x: 0, y: 20 }];
    this.boilRefPoints = [{ x: 0, y: 100 }];
    this.curveSampleAccum = 0;
    this.manualCurveTime = 0;
    this.pinnedCurveLabel = null;
    this.lastPlateauPhase = null;

    // 画布直接交互拖拽状态
    this.dragTarget = null; // null | 'thermal' | 'sky' | 'medium' | 'cup'
    this.dragPointerId = null;
    this.dragStartY = 0;
    this.dragStartX = 0;
    this.dragStartVal = 0;
    this.dragMoved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.sim = {
      tempC: 20,
      skyTempC: 20,
      wind: 0,
      surfaceArea: 2,
      transitions: [],
      cycleSteps: [],
      selectedChoice: '',
    };

    // 微观分子粒子池（24 个分子）
    this.molecules = this.createMoleculePool(24);
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    this.bindDOM();
    this.initProKit();
    this.bindEvents();
    this.loadLevel(0);
    this.startLoop();
  }

  createMoleculePool(count) {
    const list = [];
    const cols = 6;
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const offsetX = row % 2 === 1 ? 8 : 0;
      const gx = -44 + col * 17 + offsetX;
      const gy = -30 + row * 20;
      const angle = (i * 2.39996) % (Math.PI * 2);
      list.push({
        id: i,
        gx,
        gy,
        x: gx,
        y: gy,
        vx: Math.cos(angle) * 42,
        vy: Math.sin(angle) * 42,
        phase: i * 0.73,
      });
    }
    return list;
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
    this.elSandboxStrip = document.getElementById('sandbox-strip');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elDragHint = document.getElementById('canvas-drag-hint');

    this.elMicroToggle = document.getElementById('micro-toggle-btn');
    this.elStateBadge = document.getElementById('state-badge');
    this.elTransitionBadge = document.getElementById('transition-badge');
    this.elEvapBadge = document.getElementById('evap-badge');

    // Pro Kit 挂载点
    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');
    this.elCurveChartMount = document.getElementById('curve-chart-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');

    // OLED 仪表盘
    this.elTeleTemp = document.getElementById('tele-temp');
    this.elTelePressure = document.getElementById('tele-pressure');
    this.elTelePhase = document.getElementById('tele-phase');
    this.elTeleSpeed = document.getElementById('tele-speed');

    // Pro 装置切换与新实验控件
    this.elCtrlBenchMode = document.getElementById('ctrl-bench-mode');
    this.elBenchModeVal = document.getElementById('bench-mode-val');
    this.elCtrlPressure = document.getElementById('ctrl-pressure');
    this.elPressureVal = document.getElementById('pressure-value');
    this.elPressureSlider = document.getElementById('pressure-slider');
    this.elPressureDec = document.getElementById('pressure-dec');
    this.elPressureInc = document.getElementById('pressure-inc');
    this.elPressureNote = document.getElementById('pressure-meta-note');

    this.elCtrlDryIce = document.getElementById('ctrl-dryice');
    this.elDryIceModeVal = document.getElementById('dryice-mode-val');
    this.elDryIceSubPanel = document.getElementById('dryice-sub-panel');
    this.elDryIceFrostPanel = document.getElementById('dryice-frost-panel');
    this.elPelletVal = document.getElementById('pellet-value');
    this.elPelletAdd = document.getElementById('pellet-add');
    this.elPelletRem = document.getElementById('pellet-rem');
    this.elDryIceMediumToggle = document.getElementById('dryice-medium-toggle');
    this.elMediumTempVal = document.getElementById('medium-temp-value');
    this.elMediumTempSlider = document.getElementById('medium-temp-slider');
    this.elMediumTempDec = document.getElementById('medium-temp-dec');
    this.elMediumTempInc = document.getElementById('medium-temp-inc');
    this.elCupTempVal = document.getElementById('cup-temp-value');
    this.elCupTempSlider = document.getElementById('cup-temp-slider');
    this.elCupTempDec = document.getElementById('cup-temp-dec');
    this.elCupTempInc = document.getElementById('cup-temp-inc');
    this.elHumidityVal = document.getElementById('humidity-value');
    this.elHumiditySlider = document.getElementById('humidity-slider');
    this.elHumidityDec = document.getElementById('humidity-dec');
    this.elHumidityInc = document.getElementById('humidity-inc');

    // 自动扫描控件（Tab 1 & Tab 2）
    this.elCtrlSweep = document.getElementById('ctrl-sweep');
    this.elSweepStatusVal = document.getElementById('sweep-status-val');
    this.elSweepHeatBtn = document.getElementById('sweep-heat-btn');
    this.elSweepCoolBtn = document.getElementById('sweep-cool-btn');
    this.elSweepStopBtn = document.getElementById('sweep-stop-btn');
    this.elDataSweepHeat = document.getElementById('data-sweep-heat');
    this.elDataSweepCool = document.getElementById('data-sweep-cool');
    this.elDataPinCurve = document.getElementById('data-pin-curve');
    this.elPlateauPill = document.getElementById('plateau-pill');
    this.elPlateauStatusBar = document.getElementById('plateau-status-bar');

    // Tab 3 启动按钮与知识卡片归档
    this.elLaunchPressureBtn = document.getElementById('launch-pressure-btn');
    this.elLaunchDryIceBtn = document.getElementById('launch-dryice-btn');
    this.elLaunchClassicBtn = document.getElementById('launch-classic-btn');
    this.elGuideScienceList = document.getElementById('guide-science-list');

    // 经典操控控件
    this.elCtrlTemp = document.getElementById('ctrl-temp');
    this.elTempLabel = document.getElementById('temp-label');
    this.elTempVal = document.getElementById('temp-value');
    this.elTempSlider = document.getElementById('temp-slider');
    this.elTempDec = document.getElementById('temp-dec');
    this.elTempInc = document.getElementById('temp-inc');
    this.elTempPresets = document.getElementById('temp-presets');
    this.elPresetIce = document.getElementById('preset-ice');
    this.elPresetRoom = document.getElementById('preset-room');
    this.elPresetFire = document.getElementById('preset-fire');

    this.elCtrlSky = document.getElementById('ctrl-sky');
    this.elSkyLabel = document.getElementById('sky-label');
    this.elSkyVal = document.getElementById('sky-value');
    this.elSkySlider = document.getElementById('sky-slider');
    this.elSkyDec = document.getElementById('sky-dec');
    this.elSkyInc = document.getElementById('sky-inc');

    this.elCtrlWind = document.getElementById('ctrl-wind');
    this.elWindVal = document.getElementById('wind-value');
    this.elWindBtns = document.getElementById('wind-buttons');

    this.elCtrlArea = document.getElementById('ctrl-area');
    this.elAreaVal = document.getElementById('area-value');
    this.elAreaBtns = document.getElementById('area-buttons');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHelperRow = document.getElementById('helper-row');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elSandboxCallout = document.getElementById('sandbox-callout');
    this.elSandboxCalloutBadge = document.getElementById('sandbox-callout-badge');
    this.elSandboxCalloutTitle = document.getElementById('sandbox-callout-title');
    this.elSandboxCalloutBody = document.getElementById('sandbox-callout-body');
    this.elSandboxCalloutFormula = document.getElementById('sandbox-callout-formula');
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

  initProKit() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'PHY-06',
      discipline: '物态变化与热学',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        labels: {
          control: '🎛️ 温压操控',
          data: '📊 潜热曲线与记录',
          guide: '📖 物态原理与新实验',
        },
        defaultTab: 'control',
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.curveChart?.render();
          } else if (tabId === 'guide') {
            this.renderGuideArchive();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 0.25,
      allowSnapshot: true,
      snapshotLabel: '定格对比曲线',
      allowProbeToggle: true,
      probeLabel: '🌡️ 红外点温枪',
      onChange: () => {
        this.updateSweepReadout();
      },
      onStep: (dt) => {
        this.stepSimulation(dt, true);
        this.renderCanvas();
      },
      onSnapshot: (active) => {
        this.togglePinCurve(active);
      },
      onProbeToggle: (active) => {
        this.toggleProbe(active);
      },
    });

    this.predictGate = createPredictGate(this.elPredictMount, {
      prompt: POE_PREDICTIONS[1].prompt,
      options: POE_PREDICTIONS[1].options,
      correctId: POE_PREDICTIONS[1].correctId,
      explain: POE_PREDICTIONS[1].explain,
    });

    this.curveChart = createLiveChart(this.elCurveChartMount, {
      title: '加热/冷却 T–t 潜热曲线',
      xLabel: '时间 t',
      xUnit: 's',
      yLabel: '温度 T',
      yUnit: '℃',
      yRange: [-30, 130],
      height: 196,
      maxPoints: 260,
      series: [
        { id: 'temp', label: '实时温度 T', color: '#1d4ed8' },
        { id: 'boilRef', label: '当前沸点线', color: '#dc2626', dashed: true },
      ],
      onClear: () => {
        this.pinnedCurveLabel = null;
        this.timeCtrl?.setSnapshotActive(false);
        this.syncPinButtonUI();
        this.resetCurveTrace(true);
      },
    });

    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '物态变化实验记录本',
      labTitle: '水滴变形实验室 · PHY-06 物态变化与热学',
      columns: [
        { key: 'scene', label: '场景/气压' },
        { key: 'tempC', label: '温度', unit: '℃' },
        { key: 'pressure', label: '气压/海拔' },
        { key: 'phase', label: '当前物态' },
        { key: 'phenomenon', label: '物态变化现象' },
      ],
      onRecord: () => {
        sound.playClick();
        const row = this.buildNotebookRow();
        setTimeout(() => {
          this.workbench?.setDataBadge(this.notebook.getRows().length);
        }, 0);
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    // 自定义记录本录入按钮文案，语义更贴合热学物态记录
    const nbRecordBtn = this.elNotebookMount?.querySelector('.lk-nb-btn.primary');
    if (nbRecordBtn) {
      nbRecordBtn.textContent = '＋ 记录本组物态数据';
    }

    this.probe = createCanvasProbe(this.canvas, {
      style: 'thermometer',
      label: '红外点温枪',
      unit: '℃',
      enabled: false,
      defaultPos: { nx: 0.30, ny: 0.54 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    this.renderGuideArchive();
  }

  getActivePressureAtm() {
    if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
      return this.pressureAtm;
    }
    return 1.0;
  }

  getActiveSceneId() {
    if (this.mode === 'sandbox') {
      if (this.sandboxBench === 'pressure') return 'pressure';
      if (this.sandboxBench === 'dryice') return 'dryice';
      return 'sandbox';
    }
    return this.currentLevel().scene;
  }

  sampleProbeAt(nx, ny) {
    const scene = this.getActiveSceneId();
    const pressureAtm = this.getActivePressureAtm();
    const level = this.currentLevel();
    return sampleThermalProbe({
      scene,
      subMode: this.dryIce.benchMode,
      tempC: this.sim.tempC,
      skyTempC: this.sim.skyTempC,
      pressureAtm,
      plateauPhase: this.sweepMode !== 'idle' ? this.curveState.phase : null,
      hasSkyTemp: this.mode === 'sandbox' || level.controls.includes('skyTemp'),
      pellets: this.dryIce.pellets,
      medium: this.dryIce.medium,
      mediumTempC: this.dryIce.mediumTempC,
      cupTempC: this.dryIce.cupTempC,
      humidityPct: this.dryIce.humidityPct,
      showMicroscope: this.showMicroscope,
    }, nx, ny);
  }

  toggleProbe(active) {
    this.probe?.setEnabled(active);
    if (active) {
      sound.playClick();
      this.probe?.refresh();
    }
  }

  togglePinCurve(forceState = null) {
    const wantPin = forceState !== null ? Boolean(forceState) : !this.pinnedCurveLabel;
    if (!wantPin) {
      this.curveChart?.clearGhost();
      this.pinnedCurveLabel = null;
      this.timeCtrl?.setSnapshotActive(false);
      this.syncPinButtonUI();
      return;
    }
    if (!this.curvePoints.length) {
      this.recordCurvePoint(0, this.getChartTempValue(), this.getActivePressureAtm());
    }
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const presetName = p < 0.85 ? '高原' : (p > 1.25 ? '高压锅' : '海平面');
    const label = `参考A:${presetName} ${p.toFixed(2)}atm(${boilC.toFixed(1)}℃)`;
    const ok = this.curveChart?.pinGhost('temp', label);
    if (ok) {
      sound.playClick();
      this.pinnedCurveLabel = label;
      this.timeCtrl?.setSnapshotActive(true);
      this.syncPinButtonUI();
      this.elPlateauStatusBar.textContent = `📌 已定格「${label}」为橙色虚线参考！现在切换海拔/气压并再次点击「🔥 自动升温测潜热」，即可同图对比两条沸点平台！`;
    } else {
      this.timeCtrl?.setSnapshotActive(false);
      this.syncPinButtonUI();
    }
  }

  syncPinButtonUI() {
    if (!this.elDataPinCurve) return;
    const pinned = Boolean(this.pinnedCurveLabel);
    this.elDataPinCurve.classList.toggle('active', pinned);
    this.elDataPinCurve.textContent = pinned ? '📌 清除对比曲线' : '📌 定格对比曲线';
  }

  getChartTempValue() {
    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      return this.dryIce.benchMode === 'frost'
        ? this.dryIce.cupTempC
        : (this.dryIce.pellets > 0 ? DRY_ICE_SUBLIMATION_C : this.dryIce.mediumTempC);
    }
    return this.sim.tempC;
  }

  resetCurveTrace(keepGhost = true) {
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const startT = this.getChartTempValue();
    this.sweepMode = 'idle';
    this.manualCurveTime = 0;
    this.curveSampleAccum = 0;
    this.lastPlateauPhase = null;
    this.curveState = createHeatingCurveState({ startTempC: clamp(startT, -30, 130), pressureAtm: p });
    this.curvePoints = [{ x: 0, y: startT }];
    this.boilRefPoints = [{ x: 0, y: boilC }];
    if (!keepGhost) {
      this.curveChart?.clearGhost();
      this.pinnedCurveLabel = null;
      this.timeCtrl?.setSnapshotActive(false);
    }
    const yRange = (this.mode === 'sandbox' && this.sandboxBench === 'dryice' && this.dryIce.benchMode === 'sublimation')
      ? [-85, 85]
      : [-30, 130];
    this.curveChart?.setBounds(null, yRange);
    this.curveChart?.setSeriesData('temp', this.curvePoints);
    this.curveChart?.setSeriesData('boilRef', this.boilRefPoints);
    this.syncPinButtonUI();
    this.updateSweepReadout();
  }

  recordCurvePoint(tSec, tempC, pressureAtm = 1.0) {
    const boilC = computeBoilingPointC(pressureAtm);
    const x = Math.round(tSec * 100) / 100;
    const y = Math.round(tempC * 10) / 10;
    this.curvePoints.push({ x, y });
    this.boilRefPoints.push({ x, y: boilC });
    if (this.curvePoints.length > 260) {
      this.curvePoints.shift();
      this.boilRefPoints.shift();
    }
    this.curveChart?.setSeriesData('temp', this.curvePoints);
    this.curveChart?.setSeriesData('boilRef', this.boilRefPoints);
  }

  startSweep(direction) {
    sound.playClick();
    // 若当前在干冰台或非烧杯关卡，自动切到海拔气压台 / 六态烧杯台演示潜热曲线
    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      this.setSandboxBench('pressure', false);
    } else if (this.mode === 'levels' && this.currentLevel().scene !== 'beaker') {
      this.enterSandbox(false, 'pressure');
    }

    const p = this.getActivePressureAtm();
    const startTempC = direction === 'heat' ? -20 : 122;
    this.sweepMode = direction;
    this.curveSampleAccum = 0;
    this.lastPlateauPhase = null;
    this.curveState = createHeatingCurveState({ startTempC, pressureAtm: p });
    this.sim.tempC = startTempC;
    if (this.mode === 'sandbox') {
      this.sandboxSim.tempC = startTempC;
    }

    this.curvePoints = [{ x: 0, y: startTempC }];
    this.boilRefPoints = [{ x: 0, y: this.curveState.boilingPointC }];
    this.curveChart?.setBounds(null, [-30, 130]);
    this.curveChart?.setSeriesData('temp', this.curvePoints);
    this.curveChart?.setSeriesData('boilRef', this.boilRefPoints);

    if (this.timeCtrl?.getState().paused) {
      this.timeCtrl.setPaused(false);
    }
    if (direction === 'heat') sound.playBubbles();
    else sound.playIceClink();

    this.updateSweepReadout();
    this.updateReadouts();
    this.renderCanvas();
  }

  stopSweep() {
    if (this.sweepMode === 'idle') return;
    this.sweepMode = 'idle';
    this.updateSweepReadout();
    this.updateReadouts();
  }

  updateSweepReadout() {
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const isPaused = this.timeCtrl?.getState().paused;
    const isHeat = this.sweepMode === 'heat';
    const isCool = this.sweepMode === 'cool';

    this.elSweepHeatBtn?.classList.toggle('active', isHeat);
    this.elSweepCoolBtn?.classList.toggle('active', isCool);
    this.elDataSweepHeat?.classList.toggle('active', isHeat);
    this.elDataSweepCool?.classList.toggle('active', isCool);

    if (this.sweepMode === 'idle') {
      if (this.elSweepStatusVal) this.elSweepStatusVal.textContent = isPaused ? '已暂停' : '手动操控';
      if (this.elPlateauPill) this.elPlateauPill.textContent = `沸点 ${boilC.toFixed(1)}℃`;
      this.elPlateauStatusBar?.classList.remove('on-plateau');
      return;
    }

    const st = this.curveState;
    const modeTag = isHeat ? '升温扫描中' : '降温扫描中';
    if (this.elSweepStatusVal) {
      this.elSweepStatusVal.textContent = isPaused ? `${modeTag}(暂停)` : (st.isPlateau ? '⚖️ 潜热平台' : modeTag);
    }
    if (this.elPlateauPill) {
      this.elPlateauPill.textContent = st.isPlateau ? `⚖️ ${st.tempC.toFixed(1)}℃ 潜热平台` : `${st.tempC.toFixed(1)}℃ · t=${st.timeS.toFixed(1)}s`;
    }
    if (this.elPlateauStatusBar) {
      this.elPlateauStatusBar.classList.toggle('on-plateau', Boolean(st.isPlateau));
      if (st.phase === 'melting_plateau') {
        const pct = Math.round(st.meltFrac * 100);
        this.elPlateauStatusBar.textContent = `⚖️ 【0℃ 熔化/凝固潜热平台】冰水共存（液态占比 ${pct}%）——持续${isHeat ? '吸热' : '放热'}但温度稳稳保持在 0.0℃ 形成水平线段！`;
      } else if (st.phase === 'boiling_plateau') {
        const pct = Math.round(st.boilFrac * 100);
        this.elPlateauStatusBar.textContent = `🫧 【${boilC.toFixed(1)}℃ 沸腾/液化潜热平台】气压 ${p.toFixed(2)} atm，气液共存（气化 ${pct}%）——温度定格在沸点形成水平平台！`;
      } else {
        this.elPlateauStatusBar.textContent = `📈 ${st.plateauLabel} · 气压 ${p.toFixed(2)} atm（沸点 ${boilC.toFixed(1)}℃）· 当前 ${st.tempC.toFixed(1)}℃ · 用时 ${st.timeS.toFixed(1)}s`;
      }
    }
  }

  buildNotebookRow() {
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const altM = computeAltitudeFromPressure(p);

    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      const di = computeDryIceState(this.dryIce);
      if (di.benchMode === 'frost') {
        return {
          scene: '金属杯凝华霜台',
          tempC: di.cupTempC.toFixed(1),
          pressure: `1.00 atm · 湿度${di.humidityPct}%`,
          phase: di.frosting ? '凝华白霜晶体' : (di.dewOnly ? '液态小露珠' : '干燥杯壁'),
          phenomenon: di.frosting ? '凝华(气→固放热)' : (di.dewOnly ? '液化(气→液放热)' : '无相变'),
        };
      }
      return {
        scene: di.medium === 'water' ? '干冰温水升华台' : '干冰空气升华台',
        tempC: di.pellets > 0 ? `${DRY_ICE_SUBLIMATION_C.toFixed(1)} / 浴${di.mediumTempC}` : di.mediumTempC.toFixed(1),
        pressure: `1.00 atm · ${di.pellets}颗干冰`,
        phase: di.sublimating ? '固态CO₂→气态' : '静态介质',
        phenomenon: di.sublimating ? `直接升华(速率${di.sublimationRate})` : '未投干冰',
      };
    }

    const stId = getWaterState(this.sim.tempC, p);
    let phaseText = STATE_INFO[stId].name;
    if (this.sweepMode !== 'idle' && this.curveState.isPlateau) {
      phaseText = this.curveState.phase === 'melting_plateau' ? '0℃ 冰水共存' : `${boilC.toFixed(1)}℃ 气液共存`;
    }
    const sceneLabel = this.mode === 'sandbox'
      ? (this.sandboxBench === 'pressure'
        ? (p < 0.85 ? '珠峰高原台' : (p > 1.25 ? '高压锅舱' : '海平面台'))
        : '六态自由台')
      : `第${this.currentLevel().id}关·${this.currentLevel().title}`;
    const pressureText = p > 1.05
      ? `${p.toFixed(2)} atm (加压·沸${boilC.toFixed(1)}℃)`
      : `${p.toFixed(2)} atm (${altM}m·沸${boilC.toFixed(1)}℃)`;
    const trLabel = this.lastTransitionId && TRANSITION_LABELS[this.lastTransitionId]
      ? TRANSITION_LABELS[this.lastTransitionId]
      : (this.sweepMode !== 'idle' && this.curveState.isPlateau ? this.curveState.plateauLabel : '稳定观测');

    return {
      scene: sceneLabel,
      tempC: Number(this.sim.tempC).toFixed(1),
      pressure: pressureText,
      phase: phaseText,
      phenomenon: trLabel,
    };
  }

  buildNotebookSummary(rows) {
    if (!rows.length) {
      return '暂未采集实验数据，请先记录至少 1 组不同温度或气压下的物态变化数据。';
    }
    const pinned = rows.find((r) => r._pinned);
    const scenes = new Set(rows.map((r) => r.scene));
    const hasPressure = rows.some((r) => String(r.pressure).includes('沸') && !String(r.pressure).startsWith('1.00'));
    const hasDryIce = rows.some((r) => String(r.scene).includes('干冰') || String(r.scene).includes('凝华霜'));
    const notes = [`共记录 ${rows.length} 组热学物态数据，覆盖 ${scenes.size} 个实验场景。`];
    if (hasPressure) {
      notes.push('数据验证了气压越低沸点越低（如珠峰 0.52 atm 约 82.7℃ 沸腾）、气压越高沸点越高（高压锅 2.00 atm 约 120.3℃ 沸腾）。');
    }
    if (hasDryIce) {
      notes.push('观察到 -78.5℃ 干冰跳过液态直接升华或极冷金属杯凝华结出白霜晶体。');
    }
    if (pinned) {
      notes.push(`已将「${pinned.scene} · ${pinned.tempC}℃ · ${pinned.phase}」设为对比组 A，便于对照物态转变条件。`);
    }
    return notes.join(' ');
  }

  renderGuideArchive() {
    if (!this.elGuideScienceList) return;
    const unlockedIds = Object.keys(this.progress)
      .map(Number)
      .filter((id) => this.progress[id] > 0)
      .sort((a, b) => a - b);

    this.elGuideScienceList.innerHTML = '';
    if (!unlockedIds.length) {
      const empty = document.createElement('div');
      empty.className = 'guide-empty';
      empty.textContent = '完成任意关卡后，对应的物态变化科学卡片会自动收录于此，方便随时复习对照！';
      this.elGuideScienceList.appendChild(empty);
      this.workbench?.setGuideBadge(0);
      return;
    }

    for (const id of unlockedIds) {
      const lv = LEVELS.find((item) => item.id === id);
      if (!lv?.scienceCard) continue;
      const card = document.createElement('div');
      card.className = 'guide-card-item';
      const title = document.createElement('strong');
      title.textContent = `第 ${lv.id} 关 · ${lv.scienceCard.title}`;
      const body = document.createElement('p');
      body.textContent = lv.scienceCard.body;
      const formula = document.createElement('code');
      formula.textContent = lv.scienceCard.formula;
      card.appendChild(title);
      card.appendChild(body);
      card.appendChild(formula);
      this.elGuideScienceList.appendChild(card);
    }
    this.workbench?.setGuideBadge(unlockedIds.length);
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.mode === 'sandbox') {
        const text = this.sandboxLastCallout
          ? this.sandboxLastCallout.callout
          : this.elQuestion.textContent;
        sound.speak(null, text);
        return;
      }
      const level = this.currentLevel();
      sound.speak(null, level.question);
    });

    this.elMicroToggle.addEventListener('click', () => {
      sound.playClick();
      this.showMicroscope = !this.showMicroscope;
      this.elMicroToggle.classList.toggle('active', this.showMicroscope);
      this.elMicroToggle.setAttribute('aria-pressed', String(this.showMicroscope));
      this.elMicroToggle.textContent = this.showMicroscope
        ? '🔬 微观水分子放大镜：开'
        : '🔬 微观水分子放大镜：关';
      this.probe?.refresh();
      this.renderCanvas();
    });

    // Pro 装置切换（Tab 1 按钮组）
    this.elCtrlBenchMode.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bench]');
      if (!btn) return;
      sound.playClick();
      this.setSandboxBench(btn.dataset.bench, false);
    });

    // Tab 3 一键启动 Pro 新实验
    this.elLaunchPressureBtn?.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'pressure');
      this.workbench?.setTab('control');
    });
    this.elLaunchDryIceBtn?.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'dryice');
      this.workbench?.setTab('control');
    });
    this.elLaunchClassicBtn?.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'classic');
      this.workbench?.setTab('control');
    });

    // 海拔气压控制
    this.elCtrlPressure.addEventListener('click', (e) => {
      const presetBtn = e.target.closest('[data-pressure]');
      if (!presetBtn) return;
      sound.playClick();
      this.setPressure(Number(presetBtn.dataset.pressure));
    });
    this.elPressureSlider.addEventListener('input', () => {
      this.setPressure(Number(this.elPressureSlider.value));
    });
    this.elPressureDec.addEventListener('click', () => {
      sound.playClick();
      this.setPressure(this.pressureAtm - 0.1);
    });
    this.elPressureInc.addEventListener('click', () => {
      sound.playClick();
      this.setPressure(this.pressureAtm + 0.1);
    });

    // 干冰升华与金属杯凝华控制
    this.elCtrlDryIce.addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-dryice-mode]');
      if (modeBtn) {
        sound.playClick();
        this.setDryIceSubMode(modeBtn.dataset.dryiceMode);
        return;
      }
      const frostBtn = e.target.closest('.frost-preset');
      if (frostBtn) {
        sound.playIceClink();
        this.dryIce.cupTempC = Number(frostBtn.dataset.cup);
        this.dryIce.humidityPct = Number(frostBtn.dataset.hum);
        this.updateDryIceEffects();
      }
    });
    this.elPelletAdd.addEventListener('click', () => {
      this.dryIce.pellets = clamp(this.dryIce.pellets + 1, 0, 6);
      sound.playSteamHiss();
      this.updateDryIceEffects();
    });
    this.elPelletRem.addEventListener('click', () => {
      this.dryIce.pellets = clamp(this.dryIce.pellets - 1, 0, 6);
      sound.playClick();
      this.updateDryIceEffects();
    });
    this.elDryIceMediumToggle.addEventListener('click', () => {
      sound.playDropPlink();
      this.dryIce.medium = this.dryIce.medium === 'water' ? 'air' : 'water';
      this.updateDryIceEffects();
    });
    this.elMediumTempSlider.addEventListener('input', () => {
      this.dryIce.mediumTempC = Number(this.elMediumTempSlider.value);
      this.updateDryIceEffects();
    });
    this.elMediumTempDec.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.mediumTempC = clamp(this.dryIce.mediumTempC - 5, -20, 80);
      this.updateDryIceEffects();
    });
    this.elMediumTempInc.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.mediumTempC = clamp(this.dryIce.mediumTempC + 5, -20, 80);
      this.updateDryIceEffects();
    });
    this.elCupTempSlider.addEventListener('input', () => {
      this.dryIce.cupTempC = Number(this.elCupTempSlider.value);
      this.updateDryIceEffects();
    });
    this.elCupTempDec.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.cupTempC = clamp(this.dryIce.cupTempC - 3, -25, 20);
      this.updateDryIceEffects();
    });
    this.elCupTempInc.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.cupTempC = clamp(this.dryIce.cupTempC + 3, -25, 20);
      this.updateDryIceEffects();
    });
    this.elHumiditySlider.addEventListener('input', () => {
      this.dryIce.humidityPct = Number(this.elHumiditySlider.value);
      this.updateDryIceEffects();
    });
    this.elHumidityDec.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.humidityPct = clamp(this.dryIce.humidityPct - 10, 20, 95);
      this.updateDryIceEffects();
    });
    this.elHumidityInc.addEventListener('click', () => {
      sound.playClick();
      this.dryIce.humidityPct = clamp(this.dryIce.humidityPct + 10, 20, 95);
      this.updateDryIceEffects();
    });

    // 一键潜热扫描按钮（Tab 1 & Tab 2 共用）
    this.elSweepHeatBtn?.addEventListener('click', () => this.startSweep('heat'));
    this.elSweepCoolBtn?.addEventListener('click', () => this.startSweep('cool'));
    this.elSweepStopBtn?.addEventListener('click', () => {
      sound.playClick();
      this.stopSweep();
    });
    this.elDataSweepHeat?.addEventListener('click', () => this.startSweep('heat'));
    this.elDataSweepCool?.addEventListener('click', () => this.startSweep('cool'));
    this.elDataPinCurve?.addEventListener('click', () => this.togglePinCurve());

    // 温度与经典参数控制
    this.elTempSlider.addEventListener('input', () => {
      this.stopSweep();
      this.setTemp(Number(this.elTempSlider.value));
    });
    this.elTempDec.addEventListener('click', () => {
      sound.playClick();
      this.stopSweep();
      this.setTemp(this.sim.tempC - 5);
    });
    this.elTempInc.addEventListener('click', () => {
      sound.playClick();
      this.stopSweep();
      this.setTemp(this.sim.tempC + 5);
    });
    this.elPresetIce.addEventListener('click', () => {
      sound.playIceClink();
      this.stopSweep();
      this.setTemp(this.mode === 'sandbox' ? -20 : -8);
    });
    this.elPresetRoom.addEventListener('click', () => {
      sound.playClick();
      this.stopSweep();
      this.setTemp(25);
    });
    this.elPresetFire.addEventListener('click', () => {
      sound.playBubbles();
      this.stopSweep();
      const boilC = computeBoilingPointC(this.getActivePressureAtm());
      this.setTemp(this.mode === 'sandbox' ? Math.max(115, Math.ceil(boilC + 5)) : 105);
    });

    this.elSkySlider.addEventListener('input', () => {
      this.setSkyTemp(Number(this.elSkySlider.value));
    });
    this.elSkyDec.addEventListener('click', () => {
      sound.playClick();
      this.setSkyTemp(this.sim.skyTempC - 5);
    });
    this.elSkyInc.addEventListener('click', () => {
      sound.playClick();
      this.setSkyTemp(this.sim.skyTempC + 5);
    });

    this.elWindBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wind]');
      if (!btn) return;
      this.setWind(Number(btn.dataset.wind));
    });

    this.elAreaBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-area]');
      if (!btn) return;
      sound.playClick();
      this.setSurfaceArea(Number(btn.dataset.area));
    });

    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.setChoice(btn.dataset.choice);
    });

    this.elSubmitBtn.addEventListener('click', () => this.submitMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      this.stopSweep();
      if (this.mode === 'sandbox') {
        this.enterSandbox(true, this.sandboxBench);
      } else {
        this.loadLevel(this.levelIdx);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx);
    });

    // 画布直接交互：拖拽底部火焰/冰槽调温、拖拽冷盖调温、点击风扇/气压表/干冰块
    this.bindCanvasPointerEvents();

    document.addEventListener('keydown', (e) => this.handleKeydown(e));
  }

  clientToCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  bindCanvasPointerEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const pos = this.clientToCanvas(e.clientX, e.clientY);
      const macroW = this.showMicroscope ? 370 : 556;
      if (pos.x < 10 || pos.x > 10 + macroW || pos.y < 10 || pos.y > 370) return;

      const scene = this.getActiveSceneId();
      this.dragStartX = pos.x;
      this.dragStartY = pos.y;
      this.dragMoved = false;
      this.dragTarget = null;

      if (scene === 'dryice') {
        if (this.dryIce.benchMode === 'sublimation') {
          // 点击右侧干冰补给盘 -> 投入干冰块
          if (pos.x > 10 + macroW * 0.72 && pos.y > 220) {
            this.dryIce.pellets = this.dryIce.pellets >= 6 ? 1 : this.dryIce.pellets + 1;
            sound.playSteamHiss();
            this.updateDryIceEffects();
            return;
          }
          // 拖拽温水烧杯 -> 调介质温度
          this.dragTarget = 'medium';
          this.dragStartVal = this.dryIce.mediumTempC;
        } else {
          // 拖拽金属杯 -> 调金属杯温度
          this.dragTarget = 'cup';
          this.dragStartVal = this.dryIce.cupTempC;
        }
      } else if (scene === 'pressure') {
        // 点击左上气压表 -> 循环切换三档海拔/高压锅预设
        if (pos.x < 118 && pos.y < 126) {
          const order = [0.52, 1.0, 2.0];
          const curIdx = order.findIndex((p) => Math.abs(p - this.pressureAtm) < 0.08);
          const nextP = order[(curIdx + 1) % order.length];
          sound.playClick();
          this.setPressure(nextP);
          return;
        }
        this.dragTarget = 'thermal';
        this.dragStartVal = this.sim.tempC;
      } else if (scene === 'sandbox' || scene === 'beaker') {
        const hasSky = scene === 'sandbox' || this.currentLevel().controls.includes('skyTemp');
        // 点击左侧风扇 -> 切风力（仅自由实验台）
        if (scene === 'sandbox' && pos.x < 92 && pos.y > 140 && pos.y < 305) {
          this.setWind((this.sim.wind + 1) % 4);
          return;
        }
        // 顶部玻璃盖/云层 -> 调冷盖温度
        if (hasSky && pos.y < 125) {
          this.dragTarget = 'sky';
          this.dragStartVal = this.sim.skyTempC;
        } else {
          // 烧杯与底部酒精灯/冰槽区 -> 拖拽调温
          this.dragTarget = 'thermal';
          this.dragStartVal = this.sim.tempC;
        }
      } else {
        return;
      }

      if (this.dragTarget) {
        this.dragPointerId = e.pointerId;
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragPointerId !== e.pointerId || !this.dragTarget) return;
      const pos = this.clientToCanvas(e.clientX, e.clientY);
      const dx = pos.x - this.dragStartX;
      const dy = this.dragStartY - pos.y; // 向上拖升高温度
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) this.dragMoved = true;

      const delta = (dx * 0.55 + dy * 0.75);
      if (this.dragTarget === 'thermal') {
        this.stopSweep();
        this.setTemp(this.dragStartVal + Math.round(delta * 0.6));
      } else if (this.dragTarget === 'sky') {
        this.setSkyTemp(this.dragStartVal + Math.round(delta * 0.35));
      } else if (this.dragTarget === 'medium') {
        this.dryIce.mediumTempC = clamp(Math.round(this.dragStartVal + delta * 0.45), -20, 80);
        this.updateDryIceEffects();
      } else if (this.dragTarget === 'cup') {
        this.dryIce.cupTempC = clamp(Math.round(this.dragStartVal + delta * 0.25), -25, 20);
        this.updateDryIceEffects();
      }
    });

    const endCanvasDrag = (e) => {
      if (this.dragPointerId !== e.pointerId) return;
      const target = this.dragTarget;
      const moved = this.dragMoved;
      this.dragPointerId = null;
      this.dragTarget = null;
      this.canvas.releasePointerCapture?.(e.pointerId);

      // 轻点底部火焰/冰槽时给予清晰响应（在冰槽与酒精灯间快速切换或推进）
      if (!moved && target === 'thermal') {
        this.stopSweep();
        if (this.sim.tempC <= 5) {
          sound.playBubbles();
          this.setTemp(40);
        } else if (this.sim.tempC < 95) {
          sound.playBubbles();
          const boilC = computeBoilingPointC(this.getActivePressureAtm());
          this.setTemp(Math.ceil(boilC + 2));
        } else {
          sound.playIceClink();
          this.setTemp(-10);
        }
      } else if (!moved && target === 'medium') {
        this.dryIce.pellets = this.dryIce.pellets >= 6 ? 1 : this.dryIce.pellets + 1;
        sound.playSteamHiss();
        this.updateDryIceEffects();
      }
    };
    this.canvas.addEventListener('pointerup', endCanvasDrag);
    this.canvas.addEventListener('pointercancel', endCanvasDrag);
  }

  handleKeydown(e) {
    const isSandbox = this.mode === 'sandbox';
    const level = this.currentLevel();
    const tag = document.activeElement?.tagName;
    const isRangeFocused = tag === 'INPUT' && document.activeElement?.type === 'range';

    if (e.key === 'Enter') {
      if (isSandbox || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      if (this.solved) {
        this.loadLevel((this.levelIdx + 1) % LEVELS.length);
      } else {
        this.submitMission();
      }
      return;
    }

    if (isRangeFocused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      return;
    }
    if (document.activeElement?.classList?.contains('lk-probe-handle')) {
      return;
    }

    const hasTemp = isSandbox || level.controls.includes('temp');
    const hasSky = (isSandbox && this.sandboxBench === 'classic') || (!isSandbox && level.controls.includes('skyTemp'));
    const hasWind = (isSandbox && this.sandboxBench === 'classic') || (!isSandbox && level.controls.includes('wind'));

    if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (isSandbox && this.sandboxBench === 'dryice') {
        if (this.dryIce.benchMode === 'frost') {
          this.dryIce.cupTempC = clamp(this.dryIce.cupTempC + 3, -25, 20);
        } else {
          this.dryIce.mediumTempC = clamp(this.dryIce.mediumTempC + 5, -20, 80);
        }
        this.updateDryIceEffects();
      } else if (e.shiftKey && hasSky) {
        this.setSkyTemp(this.sim.skyTempC + 5);
      } else if (hasTemp) {
        this.stopSweep();
        this.setTemp(this.sim.tempC + 5);
      } else if (hasSky) {
        this.setSkyTemp(this.sim.skyTempC + 5);
      }
      return;
    }

    if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (isSandbox && this.sandboxBench === 'dryice') {
        if (this.dryIce.benchMode === 'frost') {
          this.dryIce.cupTempC = clamp(this.dryIce.cupTempC - 3, -25, 20);
        } else {
          this.dryIce.mediumTempC = clamp(this.dryIce.mediumTempC - 5, -20, 80);
        }
        this.updateDryIceEffects();
      } else if (e.shiftKey && hasSky) {
        this.setSkyTemp(this.sim.skyTempC - 5);
      } else if (hasTemp) {
        this.stopSweep();
        this.setTemp(this.sim.tempC - 5);
      } else if (hasSky) {
        this.setSkyTemp(this.sim.skyTempC - 5);
      }
      return;
    }

    if ((e.key === 'w' || e.key === 'W') && hasWind) {
      e.preventDefault();
      this.setWind(clamp(this.sim.wind + 1, 0, 3));
      return;
    }

    if ((e.key === 's' || e.key === 'S') && hasWind) {
      e.preventDefault();
      this.setWind(clamp(this.sim.wind - 1, 0, 3));
      return;
    }

    if (isSandbox && this.sandboxBench === 'classic' && ['1', '2', '3'].includes(e.key)) {
      sound.playClick();
      this.setSurfaceArea(Number(e.key));
      return;
    }

    if (!isSandbox && level.choices && ['1', '2', '3'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (level.choices[idx]) {
        sound.playClick();
        this.setChoice(level.choices[idx].id);
      }
    }
  }

  currentLevel() {
    return LEVELS[this.levelIdx];
  }

  playThrottledSfx(fn) {
    const now = performance.now();
    if (now - this.lastSfxTime < 260) return;
    this.lastSfxTime = now;
    fn();
  }

  updateDragHintText() {
    if (!this.elDragHint) return;
    const scene = this.getActiveSceneId();
    if (scene === 'pressure') {
      this.elDragHint.textContent = '✋ 点击左上气压表切换珠峰/海平面/高压锅，或拖画布火焰调温';
    } else if (scene === 'dryice') {
      this.elDragHint.textContent = this.dryIce.benchMode === 'sublimation'
        ? '✋ 点击干冰补给盘投入 -78.5℃ 干冰，或开启红外点温枪实测干冰核温度'
        : '✋ 上下拖拽金属杯调冷度，低于 -10℃ 观察六角白霜晶体凝华生长';
    } else if (scene === 'sandbox' || scene === 'beaker') {
      this.elDragHint.textContent = '✋ 可直接拖拽画布烧杯/火焰调温，或点「🌡️ 红外点温枪」分区测温';
    } else {
      this.elDragHint.textContent = '🌡️ 点击下方「红外点温枪」可拖拽测量画布各区域实时温度';
    }
  }

  loadLevel(index) {
    this.mode = 'levels';
    this.stopSweep();
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const level = this.currentLevel();
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lastTransitionId = null;

    this.sim = {
      tempC: level.initialSim.tempC ?? 20,
      skyTempC: level.initialSim.skyTempC ?? 20,
      wind: level.initialSim.wind ?? 0,
      surfaceArea: level.initialSim.surfaceArea ?? 2,
      transitions: [...(level.initialSim.transitions || [])],
      cycleSteps: [...(level.initialSim.cycleSteps || [])],
      selectedChoice: level.initialSim.selectedChoice || '',
    };

    this.elLevelStrip.hidden = false;
    this.elSandboxStrip.hidden = true;
    this.elCtrlBenchMode.hidden = true;
    this.elCtrlPressure.hidden = true;
    this.elCtrlDryIce.hidden = true;
    this.elCtrlSweep.hidden = level.scene !== 'beaker';

    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('sandbox-only');
    this.elResetBtn.textContent = '↺ 重置实验';
    this.elSandboxCallout.hidden = true;
    this.elFeedback.hidden = false;
    this.elPresetIce.textContent = '🧊 冰块降温';
    this.elPresetRoom.textContent = '💧 常温 25℃';
    this.elPresetFire.textContent = '🔥 酒精灯加热';

    const poe = POE_PREDICTIONS[level.id];
    if (poe) this.predictGate?.setQuestion(poe);

    this.resetCurveTrace(true);
    this.renderNavigation();
    this.renderControlsForLevel(level);
    this.updateDragHintText();
    this.updateReadouts();

    this.elQuestion.textContent = level.question;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elScienceCard.hidden = true;
    this.setFeedback('动手调节右侧实验装置，仔细观察宏观变化与微观水分子放大镜！', '');
    this.probe?.refresh();
    this.renderCanvas();
  }

  enterSandbox(reset = false, benchId = null) {
    this.mode = 'sandbox';
    this.stopSweep();
    if (benchId) {
      this.sandboxBench = benchId;
    }
    if (reset || !this.sandboxSim) {
      this.sandboxSim = createSandboxState();
      this.sandboxLastCallout = null;
      this.lastTransitionId = null;
      if (this.sandboxBench === 'pressure') {
        this.pressureAtm = 0.52;
        this.sandboxSim.tempC = 22;
      } else if (this.sandboxBench === 'dryice') {
        this.dryIce = {
          benchMode: 'sublimation',
          pellets: 3,
          medium: 'water',
          mediumTempC: 45,
          cupTempC: -14,
          humidityPct: 80,
        };
      }
    }

    this.sim = {
      tempC: this.sandboxSim.tempC,
      skyTempC: this.sandboxSim.skyTempC,
      wind: this.sandboxSim.wind,
      surfaceArea: this.sandboxSim.surfaceArea,
      transitions: [...this.sandboxSim.discoveredTransitions],
      cycleSteps: [],
      selectedChoice: '',
    };

    this.elLevelStrip.hidden = true;
    this.elSandboxStrip.hidden = false;
    this.elCtrlBenchMode.hidden = false;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('sandbox-only');
    this.elResetBtn.textContent = '↺ 重置当前实验台';
    this.elScienceCard.hidden = true;
    this.elFeedback.hidden = true;
    this.elSandboxCallout.hidden = false;
    this.elCtrlChoice.hidden = true;

    this.setSandboxBench(this.sandboxBench, false);
  }

  setSandboxBench(benchId, skipResetCurve = false) {
    const valid = ['classic', 'pressure', 'dryice'].includes(benchId) ? benchId : 'classic';
    this.sandboxBench = valid;
    this.stopSweep();

    const benchMeta = SANDBOX_MODE.benches.find((b) => b.id === valid);
    this.elBenchModeVal.textContent = benchMeta ? benchMeta.name : '六态综合台';
    for (const btn of this.elCtrlBenchMode.querySelectorAll('[data-bench]')) {
      btn.classList.toggle('active', btn.dataset.bench === valid);
    }

    const isClassic = valid === 'classic';
    const isPressure = valid === 'pressure';
    const isDryIce = valid === 'dryice';

    this.elCtrlPressure.hidden = !isPressure;
    this.elCtrlDryIce.hidden = !isDryIce;
    this.elCtrlTemp.hidden = isDryIce;
    this.elCtrlSweep.hidden = isDryIce;
    this.elCtrlSky.hidden = !isClassic;
    this.elCtrlWind.hidden = !isClassic;
    this.elCtrlArea.hidden = !isClassic;

    if (!isDryIce) {
      const [minT, maxT] = SANDBOX_CONFIG.tempRange;
      this.elTempLabel.textContent = isPressure ? '🌡️ 气压舱烧杯温度' : '🌡️ 烧杯 / 环境温度';
      this.elTempSlider.min = String(minT);
      this.elTempSlider.max = String(maxT);
      this.elTempSlider.value = String(Math.round(this.sim.tempC));
      this.elTempPresets.hidden = false;
      this.elPresetIce.textContent = '🧊 极寒 -20℃';
      this.elPresetRoom.textContent = '💧 常温 25℃';
      const boilC = computeBoilingPointC(this.getActivePressureAtm());
      this.elPresetFire.textContent = isPressure ? `🔥 沸腾 ${Math.ceil(boilC + 2)}℃` : '🔥 沸腾 115℃';
    }

    if (isClassic) {
      const [minS, maxS] = SANDBOX_CONFIG.skyTempRange;
      this.elSkyLabel.textContent = '❄️ 高空云层 / 冷盖温度';
      this.elSkySlider.min = String(minS);
      this.elSkySlider.max = String(maxS);
      this.elSkySlider.value = String(this.sim.skyTempC);
      this.elQuestion.textContent = '自由实验台：调节温度（-30℃~130℃）、高空冷面、风力与表面积，搭配潜热扫描与微观放大镜探索全部 6 种物态变化！';
      this.elLevelTag.textContent = '六态综合台';
      this.predictGate?.setQuestion(POE_PREDICTIONS.sandbox_classic);
    } else if (isPressure) {
      this.elQuestion.textContent = '海拔与气压沸点实验室：切换珠峰高原（0.52 atm）、海平面（1.00 atm）与高压锅（2.00 atm），对比不同气压下的沸点与潜热平台曲线！';
      this.elLevelTag.textContent = '海拔气压台';
      this.predictGate?.setQuestion(POE_PREDICTIONS.sandbox_pressure);
      this.syncPressureControls();
    } else {
      this.elQuestion.textContent = '干冰升华与凝华霜晶台：投放 -78.5℃ 固态干冰观察跳过液态的瀑布冷雾，或将金属杯降至 -10℃ 以下培育璀璨六角白霜晶体！';
      this.elLevelTag.textContent = '干冰与白霜';
      this.predictGate?.setQuestion(POE_PREDICTIONS.sandbox_dryice);
      this.syncDryIceControls();
    }

    if (!skipResetCurve) {
      this.resetCurveTrace(true);
    }

    this.renderNavigation();
    this.renderSandboxStrip();
    this.updateDragHintText();
    this.updateSandboxCallout(isClassic ? this.sandboxLastCallout : null);
    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  setPressure(atm) {
    const prevP = this.pressureAtm;
    this.pressureAtm = Math.round(clamp(Number(atm) || 1.0, 0.35, 2.20) * 100) / 100;
    const boilC = computeBoilingPointC(this.pressureAtm);
    this.syncPressureControls();

    // 更新火力按钮文字
    if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
      this.elPresetFire.textContent = `🔥 沸腾 ${Math.ceil(boilC + 2)}℃`;
    }

    // 如果当前水温已达到新气压下的沸点，触发气泡声并揭示 POE
    if (this.sim.tempC >= boilC && Math.abs(this.pressureAtm - 1.0) >= 0.15) {
      this.playThrottledSfx(() => sound.playBubbles());
      this.predictGate?.reveal('lower_boil');
    } else if (Math.abs(prevP - this.pressureAtm) > 0.05) {
      this.manualCurveTime += 0.5;
      this.recordCurvePoint(this.manualCurveTime, this.sim.tempC, this.pressureAtm);
    }

    this.updateSandboxCallout(null);
    if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
      this.renderSandboxStrip();
    }
    this.updateSweepReadout();
    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  syncPressureControls() {
    const p = this.pressureAtm;
    const boilC = computeBoilingPointC(p);
    const altM = computeAltitudeFromPressure(p);
    const kPa = (p * 101.325).toFixed(1);

    this.elPressureSlider.value = String(p);
    this.elPressureVal.textContent = `${p.toFixed(2)} atm · ${boilC.toFixed(1)}℃沸腾`;
    for (const btn of this.elCtrlPressure.querySelectorAll('[data-pressure]')) {
      btn.classList.toggle('active', Math.abs(Number(btn.dataset.pressure) - p) < 0.03);
    }
    const envDesc = p < 0.85
      ? `🏔️ 海拔约 ${altM} m 高原低压（${kPa} kPa）→ 沸点降至 ${boilC.toFixed(1)}℃`
      : (p > 1.25
        ? `🍲 密闭高压锅加压舱（${kPa} kPa）→ 沸点升至 ${boilC.toFixed(1)}℃`
        : `🌊 海拔 ${altM} m 标准海平面（${kPa} kPa）→ 沸点 ${boilC.toFixed(1)}℃`);
    this.elPressureNote.textContent = `${envDesc}。点击「📌 定格对比曲线」后再换气压自动升温即可同图对照！`;
  }

  setDryIceSubMode(subMode) {
    this.dryIce.benchMode = subMode === 'frost' ? 'frost' : 'sublimation';
    this.syncDryIceControls();
    this.resetCurveTrace(true);
    this.updateDragHintText();
    this.updateDryIceEffects();
  }

  syncDryIceControls() {
    const isFrost = this.dryIce.benchMode === 'frost';
    this.elDryIceModeVal.textContent = isFrost ? '金属杯凝华白霜' : '干冰升华造雾';
    this.elDryIceSubPanel.hidden = isFrost;
    this.elDryIceFrostPanel.hidden = !isFrost;
    for (const btn of this.elCtrlDryIce.querySelectorAll('[data-dryice-mode]')) {
      btn.classList.toggle('active', btn.dataset.dryiceMode === this.dryIce.benchMode);
    }
    this.elPelletVal.textContent = `${this.dryIce.pellets} 颗`;
    this.elDryIceMediumToggle.textContent = this.dryIce.medium === 'water'
      ? '💧 介质：温水浴'
      : '🌬️ 介质：空气盘';
    this.elMediumTempSlider.value = String(this.dryIce.mediumTempC);
    this.elMediumTempVal.textContent = `${this.dryIce.mediumTempC}℃`;
    this.elCupTempSlider.value = String(this.dryIce.cupTempC);
    this.elCupTempVal.textContent = `${this.dryIce.cupTempC}℃`;
    this.elHumiditySlider.value = String(this.dryIce.humidityPct);
    this.elHumidityVal.textContent = `${this.dryIce.humidityPct}%`;
  }

  updateDryIceEffects() {
    this.syncDryIceControls();
    const di = computeDryIceState(this.dryIce);

    // 联动六大物态变化发现图鉴（干冰触发升华 / 金属杯触发凝华或液化）
    if (di.processId) {
      this.lastTransitionId = di.processId;
      if (!this.sandboxSim.discoveredTransitions.includes(di.processId)) {
        this.sandboxSim.discoveredTransitions.push(di.processId);
      }
      this.sandboxSim.lastTransition = di.processId;
    }
    if (di.benchMode === 'sublimation' && di.sublimating) {
      this.predictGate?.reveal('sublimate_sink');
    } else if (di.benchMode === 'frost' && di.heavyFrost) {
      this.predictGate?.reveal('sublimate_sink', '极冷金属杯（≤-10℃）同样让空气水蒸气跳过液态直接凝华成六角白霜晶体！');
    }

    this.manualCurveTime += 0.5;
    this.recordCurvePoint(
      this.manualCurveTime,
      di.benchMode === 'frost' ? di.cupTempC : (di.pellets > 0 ? DRY_ICE_SUBLIMATION_C : di.mediumTempC),
      1.0,
    );

    this.renderSandboxStrip();
    this.updateSandboxCallout(null);
    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  renderSandboxStrip() {
    this.elSandboxStrip.innerHTML = '';

    if (this.sandboxBench === 'pressure') {
      const tag = document.createElement('span');
      tag.className = 'sandbox-progress-tag';
      tag.textContent = '🧭 海拔与气压沸点快捷切换：';
      this.elSandboxStrip.appendChild(tag);

      for (const preset of ALTITUDE_PRESSURE_PRESETS) {
        const boilC = computeBoilingPointC(preset.pressureAtm);
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = Math.abs(this.pressureAtm - preset.pressureAtm) < 0.04;
        btn.className = `tr-chip${active ? ' latest' : ''}`;
        btn.textContent = `${preset.emoji} ${preset.name} (${preset.pressureAtm.toFixed(2)}atm → ${boilC.toFixed(1)}℃)`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.setPressure(preset.pressureAtm);
          this.renderSandboxStrip();
        });
        this.elSandboxStrip.appendChild(btn);
      }
      return;
    }

    if (this.sandboxBench === 'dryice') {
      const tag = document.createElement('span');
      tag.className = 'sandbox-progress-tag';
      tag.textContent = '🧊 固态↔气态直接跨越实验：';
      this.elSandboxStrip.appendChild(tag);

      const subChip = document.createElement('button');
      subChip.type = 'button';
      subChip.className = `tr-chip${this.dryIce.benchMode === 'sublimation' ? ' latest' : ''}`;
      subChip.textContent = '🌫️ 干冰升华造雾 (-78.5℃ 固→气)';
      subChip.addEventListener('click', () => {
        sound.playSteamHiss();
        this.setDryIceSubMode('sublimation');
      });
      this.elSandboxStrip.appendChild(subChip);

      const frostChip = document.createElement('button');
      frostChip.type = 'button';
      frostChip.className = `tr-chip${this.dryIce.benchMode === 'frost' ? ' latest' : ''}`;
      frostChip.textContent = '❄️ 极冷金属杯凝华白霜 (≤-10℃ 气→固)';
      frostChip.addEventListener('click', () => {
        sound.playIceClink();
        this.setDryIceSubMode('frost');
      });
      this.elSandboxStrip.appendChild(frostChip);
      return;
    }

    const discovered = new Set(this.sandboxSim.discoveredTransitions);
    const latest = this.sandboxSim.lastTransition;

    const tag = document.createElement('span');
    tag.className = 'sandbox-progress-tag';
    tag.textContent = `🔬 六大物态变化：已触发 ${discovered.size} / ${ALL_TRANSITIONS.length}`;
    this.elSandboxStrip.appendChild(tag);

    for (const tr of ALL_TRANSITIONS) {
      const done = discovered.has(tr.id);
      const isLatest = latest === tr.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tr-chip${done ? ' discovered' : ''}${isLatest ? ' latest' : ''}`;
      btn.dataset.transition = tr.id;
      btn.textContent = `${done ? '✓ ' : ''}${tr.shortName}（${tr.heatFlow}）`;
      btn.title = tr.discoverTip;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.elSandboxCallout.classList.toggle('triggered', done);
        this.elSandboxCalloutBadge.textContent = done ? `✅ 已解锁 · ${tr.heatFlow}` : `🔎 触发小攻略 · ${tr.heatFlow}`;
        this.elSandboxCalloutTitle.textContent = `${tr.name}`;
        this.elSandboxCalloutBody.textContent = done ? `${tr.summary}（提示：${tr.discoverTip}）` : tr.discoverTip;
        this.elSandboxCalloutFormula.textContent = tr.formula;
      });
      this.elSandboxStrip.appendChild(btn);
    }
  }

  updateSandboxCallout(transition) {
    if (this.sandboxBench === 'pressure') {
      const p = this.pressureAtm;
      const boilC = computeBoilingPointC(p);
      const altM = computeAltitudeFromPressure(p);
      const isBoiling = this.sim.tempC >= boilC;
      this.elSandboxCallout.classList.toggle('triggered', isBoiling);
      this.elSandboxCalloutBadge.textContent = isBoiling ? '🫧 沸腾汽化中！' : '🏔️ 气压沸点实况';
      this.elSandboxCalloutTitle.textContent = `当前气压 ${p.toFixed(2)} atm（沸点 ${boilC.toFixed(1)}℃）`;
      this.elSandboxCalloutBody.textContent = isBoiling
        ? `水温 ${Number(this.sim.tempC).toFixed(1)}℃ 已达到当前气压沸点 ${boilC.toFixed(1)}℃！${p < 0.85 ? '高原气压低，水提前沸腾所以煮不熟米饭！' : (p > 1.25 ? '高压锅里沸水温度高达 120℃，饭菜炖得又快又烂！' : '标准海平面 100℃ 沸腾！')}`
        : `气压 ${p.toFixed(2)} atm（海拔约 ${altM} m）。把温度升到 ${boilC.toFixed(1)}℃ 或点击「🔥 自动升温测潜热」观察沸点平台！`;
      this.elSandboxCalloutFormula.textContent = `P = ${p.toFixed(2)} atm → T沸 = ${boilC.toFixed(1)}℃ · 当前 ${Number(this.sim.tempC).toFixed(1)}℃`;
      return;
    }

    if (this.sandboxBench === 'dryice') {
      const di = computeDryIceState(this.dryIce);
      const active = di.benchMode === 'frost' ? (di.frosting || di.dewOnly) : di.sublimating;
      this.elSandboxCallout.classList.toggle('triggered', active);
      this.elSandboxCalloutBadge.textContent = di.benchMode === 'frost'
        ? (di.frosting ? '❄️ 凝华霜晶生长中' : (di.dewOnly ? '💧 液化结露中' : '🧊 金属杯观测'))
        : (di.sublimating ? '🌫️ 干冰升华造雾中' : '🧊 干冰台待机');
      this.elSandboxCalloutTitle.textContent = di.benchMode === 'frost'
        ? `金属杯 ${di.cupTempC}℃ · 湿度 ${di.humidityPct}%`
        : `干冰 -78.5℃（${di.pellets} 颗）· 升华强度 ${di.sublimationRate.toFixed(2)}`;
      this.elSandboxCalloutBody.textContent = di.summary;
      this.elSandboxCalloutFormula.textContent = di.benchMode === 'frost'
        ? (di.frosting ? '💨 水蒸气 —(≤0℃放热跳液态)→ ❄️ 六角白霜【凝华】' : '调低杯温至 -10℃ 以下并保持高湿度，触发凝华白霜！')
        : '⚪ 固态 CO₂ (-78.5℃) —(直接吸热跳过液态)→ 🌫️ 下沉 CO₂ 冷雾【升华】';
      return;
    }

    const st = STATE_INFO[getWaterState(this.sim.tempC)];
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    if (transition) {
      this.elSandboxCallout.classList.add('triggered');
      this.elSandboxCalloutBadge.textContent = `✨ 物态变化 · ${transition.heatFlow}`;
      this.elSandboxCalloutTitle.textContent = transition.name;
      this.elSandboxCalloutBody.textContent = transition.callout || transition.summary;
      this.elSandboxCalloutFormula.textContent = `${transition.formula} · 当前 ${Number(this.sim.tempC).toFixed(1)}℃`;
    } else {
      this.elSandboxCallout.classList.remove('triggered');
      this.elSandboxCalloutBadge.textContent = '🧪 自由实验实况';
      this.elSandboxCalloutTitle.textContent = `${st.emoji} ${st.name} · 蒸发速率 ${rate.toFixed(2)}（${evapLv.label}）`;
      this.elSandboxCalloutBody.textContent = '拖动上方温压/风力调节器，或点击「🔥 自动升温测潜热」实时绘制 0℃ 与沸点双潜热平台曲线！';
      this.elSandboxCalloutFormula.textContent = `烧杯 ${Number(this.sim.tempC).toFixed(1)}℃ · 高空 ${this.sim.skyTempC}℃ · 风力 ${this.sim.wind} 级`;
    }
  }

  applySandboxUpdate(patch) {
    if (this.sandboxBench === 'pressure') {
      if (patch.tempC !== undefined) {
        const p = this.pressureAtm;
        const boilC = computeBoilingPointC(p);
        const prevState = getWaterState(this.sim.tempC, p);
        const nextTemp = clamp(Math.round(patch.tempC), -30, 130);
        this.sim.tempC = nextTemp;
        this.sandboxSim.tempC = nextTemp;
        const nextState = getWaterState(nextTemp, p);
        if (prevState !== nextState) {
          const tr = getTransitionProcess(prevState, nextState);
          if (tr) {
            this.lastTransitionId = tr.id;
            if (!this.sandboxSim.discoveredTransitions.includes(tr.id)) {
              this.sandboxSim.discoveredTransitions.push(tr.id);
            }
            if (nextState === 'solid') sound.playIceClink();
            else if (nextState === 'gas') {
              sound.playSteamHiss();
              if (Math.abs(p - 1.0) >= 0.15) this.predictGate?.reveal('lower_boil');
            } else {
              sound.playDropPlink();
            }
          }
        } else if (nextTemp >= boilC - 5) {
          this.playThrottledSfx(() => sound.playBubbles());
        }
        this.manualCurveTime += 0.5;
        this.recordCurvePoint(this.manualCurveTime, nextTemp, p);
      }
      this.updateSandboxCallout(null);
      this.updateReadouts();
      this.probe?.refresh();
      this.renderCanvas();
      return;
    }

    const step = evaluateSandboxStep(this.sandboxSim, patch);
    this.sandboxSim = step.sim;
    this.sim.tempC = step.sim.tempC;
    this.sim.skyTempC = step.sim.skyTempC;
    this.sim.wind = step.sim.wind;
    this.sim.surfaceArea = step.sim.surfaceArea;
    this.sim.transitions = [...step.discoveredTransitions];

    if (patch.tempC !== undefined) {
      this.manualCurveTime += 0.5;
      this.recordCurvePoint(this.manualCurveTime, this.sim.tempC, 1.0);
    }

    if (step.transition) {
      this.sandboxLastCallout = step.transition;
      this.lastTransitionId = step.transition.id;
      const trId = step.transition.id;
      if (trId === 'freezing' || trId === 'deposition') sound.playIceClink();
      else if (trId === 'vaporization' || trId === 'sublimation') sound.playSteamHiss();
      else sound.playDropPlink();

      const voiceKey = trId === 'sublimation' ? null : `tr_${trId}`;
      sound.speak(voiceKey, step.transition.callout);
      this.renderSandboxStrip();
      this.updateSandboxCallout(step.transition);
    } else {
      if (patch.tempC !== undefined && this.sim.tempC >= 85) {
        this.playThrottledSfx(() => sound.playBubbles());
      }
      this.updateSandboxCallout(this.sandboxLastCallout);
    }

    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  renderNavigation() {
    const level = this.currentLevel();
    const isSandbox = this.mode === 'sandbox';
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!isSandbox && ch.id === level.chapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sandboxBtn = document.createElement('button');
    sandboxBtn.type = 'button';
    sandboxBtn.id = 'sandbox-tab-btn';
    sandboxBtn.dataset.mode = 'sandbox';
    sandboxBtn.className = `chap-btn sandbox-tab${isSandbox && this.sandboxBench === 'classic' ? ' active' : ''}`;
    sandboxBtn.textContent = '🧪 六态自由台';
    sandboxBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'classic');
    });
    this.elChapterStrip.appendChild(sandboxBtn);

    const pressureBtn = document.createElement('button');
    pressureBtn.type = 'button';
    pressureBtn.id = 'pressure-tab-btn';
    pressureBtn.dataset.bench = 'pressure';
    pressureBtn.className = `chap-btn pro-bench-tab${isSandbox && this.sandboxBench === 'pressure' ? ' active' : ''}`;
    pressureBtn.textContent = '🏔️ 海拔气压台';
    pressureBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'pressure');
    });
    this.elChapterStrip.appendChild(pressureBtn);

    const dryIceBtn = document.createElement('button');
    dryIceBtn.type = 'button';
    dryIceBtn.id = 'dryice-tab-btn';
    dryIceBtn.dataset.bench = 'dryice';
    dryIceBtn.className = `chap-btn dryice-bench-tab${isSandbox && this.sandboxBench === 'dryice' ? ' active' : ''}`;
    dryIceBtn.textContent = '🧊 干冰霜晶台';
    dryIceBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false, 'dryice');
    });
    this.elChapterStrip.appendChild(dryIceBtn);

    if (isSandbox) return;

    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((lv) => lv.chapter === level.chapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">${lv.id}. ${lv.title}</span><span class="lv-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderControlsForLevel(level) {
    const hasTemp = level.controls.includes('temp');
    const hasSky = level.controls.includes('skyTemp');
    const hasWind = level.controls.includes('wind');
    const hasArea = level.controls.includes('surfaceArea');
    const hasChoice = level.controls.includes('choice');

    this.elCtrlTemp.hidden = !hasTemp;
    if (hasTemp) {
      const [minT, maxT] = level.tempRange || [-20, 120];
      this.elTempLabel.textContent = `🌡️ ${level.tempLabel || '温度'}`;
      this.elTempSlider.min = String(minT);
      this.elTempSlider.max = String(maxT);
      this.elTempSlider.value = String(this.sim.tempC);
      this.elTempPresets.hidden = level.scene !== 'beaker' || minT > 0;
    }

    this.elCtrlSky.hidden = !hasSky;
    if (hasSky) {
      const [minS, maxS] = level.skyTempRange || [-20, 45];
      this.elSkyLabel.textContent = `❄️ ${level.skyTempLabel || '高空温度'}`;
      this.elSkySlider.min = String(minS);
      this.elSkySlider.max = String(maxS);
      this.elSkySlider.value = String(this.sim.skyTempC);
    }

    this.elCtrlWind.hidden = !hasWind;
    this.elCtrlArea.hidden = !hasArea;
    this.elCtrlChoice.hidden = !hasChoice;

    if (hasChoice && Array.isArray(level.choices)) {
      this.elChoiceList.innerHTML = '';
      for (const ch of level.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `choice-btn${this.sim.selectedChoice === ch.id ? ' active' : ''}`;
        btn.dataset.choice = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(this.sim.selectedChoice === ch.id));
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        this.elChoiceList.appendChild(btn);
      }
    }
  }

  setTemp(val) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ tempC: val });
      return;
    }
    const level = this.currentLevel();
    const [minT, maxT] = level.tempRange || [-20, 120];
    const prevState = getWaterState(this.sim.tempC);
    const nextTemp = clamp(Math.round(val), minT, maxT);
    this.sim.tempC = nextTemp;
    const nextState = getWaterState(nextTemp);

    if (prevState !== nextState) {
      const tr = getTransitionProcess(prevState, nextState);
      if (tr) {
        if (!this.sim.transitions.includes(tr.id)) {
          this.sim.transitions.push(tr.id);
        }
        this.lastTransitionId = tr.id;
        if (nextState === 'solid') sound.playIceClink();
        else if (nextState === 'gas') sound.playSteamHiss();
        else sound.playDropPlink();
      }
    } else if (nextTemp >= 85) {
      this.playThrottledSfx(() => sound.playBubbles());
    }

    this.manualCurveTime += 0.5;
    this.recordCurvePoint(this.manualCurveTime, nextTemp, 1.0);
    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  setSkyTemp(val) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ skyTempC: val });
      return;
    }
    const level = this.currentLevel();
    const [minS, maxS] = level.skyTempRange || [-20, 45];
    const prevObs = collectObservedTransitions(this.sim, level);
    this.sim.skyTempC = clamp(Math.round(val), minS, maxS);
    const nextObs = collectObservedTransitions(this.sim, level);

    for (const id of nextObs) {
      if (!prevObs.has(id)) {
        this.lastTransitionId = id;
        if (id === 'deposition') sound.playIceClink();
        else if (id === 'condensation') sound.playDropPlink();
      }
    }

    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.probe?.refresh();
    this.renderCanvas();
  }

  setWind(levelVal) {
    if (this.mode === 'sandbox') {
      const nextWind = clamp(Math.round(levelVal), 0, 3);
      if (nextWind > 0) sound.playWindWhoosh(nextWind);
      else sound.playClick();
      this.applySandboxUpdate({ wind: nextWind });
      return;
    }
    this.sim.wind = clamp(Math.round(levelVal), 0, 3);
    if (this.sim.wind > 0) {
      sound.playWindWhoosh(this.sim.wind);
    } else {
      sound.playClick();
    }
    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setSurfaceArea(areaVal) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ surfaceArea: areaVal });
      return;
    }
    this.sim.surfaceArea = clamp(Math.round(areaVal), 1, 3);
    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setChoice(choiceId) {
    this.sim.selectedChoice = choiceId;
    const buttons = this.elChoiceList.querySelectorAll('[data-choice]');
    for (const btn of buttons) {
      const active = btn.dataset.choice === choiceId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  syncDerivedSimEffects() {
    const level = this.currentLevel();
    const obs = collectObservedTransitions(this.sim, level);
    for (const id of obs) {
      if (!this.sim.transitions.includes(id)) {
        this.sim.transitions.push(id);
        this.lastTransitionId = id;
      }
    }
    if (level.scene === 'waterCycle') {
      const prevLen = this.sim.cycleSteps.length;
      this.sim.cycleSteps = advanceWaterCycle(this.sim);
      if (this.sim.cycleSteps.length > prevLen) {
        sound.playDropPlink();
      }
    }
  }

  updateOledTelemetry() {
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);

    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      const di = computeDryIceState(this.dryIce);
      if (di.benchMode === 'frost') {
        const spd = computeMolecularSpeedMs(di.cupTempC);
        this.elTeleTemp.textContent = `${di.cupTempC.toFixed(1)} ℃`;
        this.elTeleTemp.className = `tele-v ${di.cupTempC <= 0 ? 'blue' : 'orange'}`;
        this.elTelePressure.textContent = `湿度 ${di.humidityPct}% · 1.00 atm`;
        this.elTelePhase.textContent = di.heavyFrost ? '凝华六角白霜' : (di.frosting ? '薄霜凝华' : (di.dewOnly ? '液化露珠' : '无凝结'));
        this.elTelePhase.className = `tele-v ${di.frosting ? 'cyan' : (di.dewOnly ? 'blue' : 'teal')}`;
        this.elTeleSpeed.textContent = `${spd} m/s`;
      } else {
        const coreT = di.pellets > 0 ? DRY_ICE_SUBLIMATION_C : di.mediumTempC;
        const spd = computeMolecularSpeedMs(coreT, 0.04401);
        this.elTeleTemp.textContent = di.pellets > 0 ? `${DRY_ICE_SUBLIMATION_C.toFixed(1)} ℃` : `${di.mediumTempC.toFixed(1)} ℃`;
        this.elTeleTemp.className = 'tele-v purple';
        this.elTelePressure.textContent = `1.00 atm · ${di.pellets}颗干冰`;
        this.elTelePhase.textContent = di.sublimating ? '固态→气态(升华)' : '待投入干冰';
        this.elTelePhase.className = 'tele-v purple';
        this.elTeleSpeed.textContent = `${spd} m/s (CO₂)`;
      }
      return;
    }

    const tVal = Number(this.sim.tempC);
    const stId = getWaterState(tVal, p);
    const spd = computeMolecularSpeedMs(tVal);
    this.elTeleTemp.textContent = `${tVal.toFixed(1)} ℃`;
    this.elTeleTemp.className = `tele-v ${tVal <= 0 ? 'blue' : (tVal >= boilC ? 'red' : 'orange')}`;
    this.elTelePressure.textContent = `${p.toFixed(2)} atm · 沸 ${boilC.toFixed(1)}℃`;

    if (this.sweepMode !== 'idle' && this.curveState.isPlateau) {
      this.elTelePhase.textContent = this.curveState.phase === 'melting_plateau'
        ? '冰水共存(0℃潜热)'
        : `气液沸腾(${boilC.toFixed(1)}℃)`;
      this.elTelePhase.className = 'tele-v amber';
    } else {
      this.elTelePhase.textContent = STATE_INFO[stId].name;
      this.elTelePhase.className = `tele-v ${stId === 'solid' ? 'cyan' : (stId === 'gas' ? 'red' : 'blue')}`;
    }
    this.elTeleSpeed.textContent = `${spd} m/s`;
  }

  updateReadouts() {
    const level = this.currentLevel();
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const stateId = getWaterState(this.sim.tempC, p);
    const info = STATE_INFO[stateId];

    // OLED 热学仪表同步
    this.updateOledTelemetry();

    // 温度与滑块同步
    this.elTempSlider.value = String(Math.round(this.sim.tempC));
    this.elTempVal.textContent = `${Number(this.sim.tempC).toFixed(this.sweepMode !== 'idle' ? 1 : 0)}℃`;
    this.elTempVal.className = `ctrl-val temp-val${this.sim.tempC >= 45 ? ' hot' : (this.sim.tempC <= 0 ? ' cold' : '')}`;

    this.elSkySlider.value = String(this.sim.skyTempC);
    this.elSkyVal.textContent = `${this.sim.skyTempC}℃`;
    this.elSkyVal.className = `ctrl-val sky-val${this.sim.skyTempC <= 8 ? ' cold' : ''}`;

    // 风力按钮状态
    this.elWindVal.textContent = WIND_LABELS[this.sim.wind] || '0 级 无风';
    for (const btn of this.elWindBtns.querySelectorAll('[data-wind]')) {
      btn.classList.toggle('active', Number(btn.dataset.wind) === this.sim.wind);
    }

    // 面积按钮状态
    this.elAreaVal.textContent = AREA_LABELS[this.sim.surfaceArea] || '叠成团（小）';
    for (const btn of this.elAreaBtns.querySelectorAll('[data-area]')) {
      btn.classList.toggle('active', Number(btn.dataset.area) === this.sim.surfaceArea);
    }

    // 舞台底部状态徽章
    let badgeText = `${info.emoji} ${info.name}`;
    let badgeClass = `status-pill state-${stateId}`;
    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      const di = computeDryIceState(this.dryIce);
      if (di.benchMode === 'frost') {
        badgeText = di.heavyFrost
          ? '❄️ 凝华白霜晶体（气→固）'
          : (di.frosting ? '❄️ 轻霜凝华（气→固）' : (di.dewOnly ? '💧 外壁液化露珠' : '🧪 干燥金属杯'));
        badgeClass = `status-pill state-${di.frosting ? 'solid' : 'liquid'}`;
      } else {
        badgeText = di.sublimating
          ? `🌫️ 干冰升华中（-78.5℃ 固→气）`
          : '⚪ 干冰实验台（待投入）';
        badgeClass = `status-pill state-${di.sublimating ? 'gas' : 'solid'}`;
      }
    } else if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
      if (this.sweepMode !== 'idle' && this.curveState.isPlateau) {
        badgeText = this.curveState.phase === 'melting_plateau'
          ? '⚖️ 0℃ 冰水共存（熔化/凝固潜热）'
          : `🫧 ${boilC.toFixed(1)}℃ 沸腾气液共存（潜热）`;
        badgeClass = 'status-pill active-transition';
      } else {
        badgeText = `${info.emoji} ${info.shortName} · 气压 ${p.toFixed(2)}atm (沸${boilC.toFixed(1)}℃)`;
      }
    } else if (this.mode === 'sandbox') {
      if (this.sweepMode !== 'idle' && this.curveState.isPlateau) {
        badgeText = this.curveState.phase === 'melting_plateau'
          ? '⚖️ 0℃ 冰水共存（潜热平台）'
          : '🫧 100℃ 沸腾气液共存（潜热平台）';
        badgeClass = 'status-pill active-transition';
      } else if (this.sim.tempC >= 20 && this.sim.skyTempC <= -5) {
        badgeText = `${info.emoji} ${info.shortName} · ❄️ 高空凝华降雪`;
      } else if (this.sim.tempC >= 25 && this.sim.skyTempC <= 10) {
        badgeText = `${info.emoji} ${info.shortName} · 🌧️ 遇冷液化凝珠`;
      } else if (this.sim.tempC <= 0 && this.sim.wind >= 2 && this.sim.surfaceArea >= 3) {
        badgeText = '🧊 固态冰 · 🌬️ 强风升华中';
      }
    } else if (level.scene === 'weather' || level.scene === 'waterCycle') {
      const wx = getWeatherPhenomenon(this.sim);
      if (wx.precipitation === 'snow') {
        badgeText = '❄️ 凝华降雪（固态）';
        badgeClass = 'status-pill state-solid';
      } else if (wx.precipitation === 'rain') {
        badgeText = '🌧️ 液化降雨（液态）';
        badgeClass = 'status-pill state-liquid';
      } else if (this.sim.tempC >= 30) {
        badgeText = '💨 水汽升空（气态）';
        badgeClass = 'status-pill state-gas';
      } else {
        badgeText = '💧 湖面液态水';
        badgeClass = 'status-pill state-liquid';
      }
    } else if (level.scene === 'cola') {
      const sweating = this.sim.tempC >= 24 && this.sim.skyTempC <= 6;
      badgeText = sweating ? '💧 外壁凝结水珠（液态）' : '💨 空气中水蒸气（气态）';
      badgeClass = `status-pill state-${sweating ? 'liquid' : 'gas'}`;
    } else if (level.scene === 'breath') {
      const misty = this.sim.skyTempC <= 5;
      badgeText = misty ? '☁️ 白雾：微小液态水滴' : '💨 透明水蒸气（气态）';
      badgeClass = `status-pill state-${misty ? 'liquid' : 'gas'}`;
    }
    this.elStateBadge.textContent = badgeText;
    this.elStateBadge.className = badgeClass;

    const observed = this.mode === 'sandbox'
      ? this.sandboxSim.discoveredTransitions
      : Array.from(collectObservedTransitions(this.sim, level));
    const displayTr = this.lastTransitionId || observed[observed.length - 1] || null;
    if (displayTr && TRANSITION_LABELS[displayTr]) {
      this.elTransitionBadge.textContent = `✨ 物态变化：${TRANSITION_LABELS[displayTr]}`;
      this.elTransitionBadge.className = 'status-pill active-transition';
    } else {
      this.elTransitionBadge.textContent = '尚未发生物态变化';
      this.elTransitionBadge.className = 'status-pill muted-pill';
    }

    const showEvap = (this.mode === 'sandbox' && this.sandboxBench === 'classic')
      || (this.mode === 'levels' && ['clothesline', 'mirror', 'towel'].includes(level.scene));
    this.elEvapBadge.hidden = !showEvap;
    if (showEvap) {
      const rate = computeEvaporationRate(this.sim);
      const evapLv = getEvaporationLevel(rate);
      this.elEvapBadge.textContent = `💨 蒸发速度：${rate.toFixed(2)}（${evapLv.label}）`;
    }
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  showHint() {
    const level = this.currentLevel();
    this.hintsUsed += 1;
    sound.playHint();
    sound.speak('hint', level.hint);
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
  }

  submitMission() {
    const level = this.currentLevel();
    this.syncDerivedSimEffects();
    const res = evaluateMission(this.sim, level);

    if (res.passed) {
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.solved = true;
      this.saveProgress(level.id, stars);
      this.renderNavigation();
      this.renderGuideArchive();
      sound.playWin();
      sound.speak('win', level.winMessage);

      const poe = POE_PREDICTIONS[level.id];
      if (poe) this.predictGate?.reveal(poe.correctId, poe.explain);

      this.setFeedback(`${'⭐'.repeat(stars)} ${res.feedback}`, 'ok');
      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1
        ? '下一关实验 ➔'
        : '🏆 重返第 1 关再探索';
      this.elScienceCard.hidden = false;
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(`🔍 ${res.feedback}`, 'err');
    }
  }

  getMicroscopeMode() {
    const level = this.currentLevel();
    const { tempC, skyTempC, wind, surfaceArea } = this.sim;
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);
    const rate = computeEvaporationRate({ tempC, wind, surfaceArea });

    if (this.mode === 'sandbox' && this.sandboxBench === 'dryice') {
      const di = computeDryIceState(this.dryIce);
      if (di.benchMode === 'frost') {
        if (di.frosting) {
          return {
            mode: 'solid',
            moleculeKind: 'h2o',
            title: '❄️ 水蒸气直接凝华成晶',
            desc: `金属杯 ${di.cupTempC}℃ 极冷，湿润空气中的水分子跳过液态直接落定成六角白霜晶格！`,
            energy: 0.16,
          };
        }
        if (di.dewOnly) {
          return {
            mode: 'condensing',
            moleculeKind: 'h2o',
            title: '💧 水蒸气液化结露珠',
            desc: '杯壁在冰点以上偏冷，空气水分子放热聚拢变成液态小露珠。',
            energy: 0.42,
          };
        }
        return {
          mode: 'gas',
          moleculeKind: 'h2o',
          title: '💨 空气中分散水蒸气',
          desc: '杯壁还不够冷或空气偏干，水分子继续在空气中自由飞散。',
          energy: 0.68,
        };
      }
      // 干冰 CO₂ 直接升华模式
      if (di.sublimating) {
        return {
          mode: 'sublimating_co2',
          moleculeKind: 'co2',
          escapeRatio: clamp(0.28 + di.fogDensity * 0.52, 0.3, 0.8),
          title: '🌫️ CO₂ 固态直接升华',
          desc: '-78.5℃ 干冰晶格中的 O=C=O 分子吸热后直接挣脱飞散，完全跳过液态！',
          energy: clamp(0.45 + di.fogDensity * 0.45, 0.45, 0.94),
        };
      }
      return {
        mode: 'solid',
        moleculeKind: 'co2',
        title: '⚪ 等待投入固态干冰',
        desc: '点击投入 -78.5℃ 干冰颗粒，观察线性 CO₂ 分子直接升华！',
        energy: 0.15,
      };
    }

    if (this.sweepMode !== 'idle' && this.curveState.phase === 'melting_plateau') {
      return {
        mode: 'melting_mix',
        moleculeKind: 'h2o',
        meltFrac: this.curveState.meltFrac,
        title: '⚖️ 0℃ 冰水共存（潜热）',
        desc: '一部分分子仍排在冰晶格里，另一部分已自由滑动，吸放热量用于相变，温度不变！',
        energy: 0.30,
      };
    }

    if (this.sweepMode !== 'idle' && this.curveState.phase === 'boiling_plateau') {
      return {
        mode: 'evaporating',
        moleculeKind: 'h2o',
        escapeRatio: clamp(0.32 + this.curveState.boilFrac * 0.55, 0.32, 0.88),
        title: `🫧 ${boilC.toFixed(1)}℃ 沸腾气液共存`,
        desc: `气压 ${p.toFixed(2)} atm 下水分子剧烈冲出液面变蒸汽，吸收潜热而温度保持 ${boilC.toFixed(1)}℃！`,
        energy: 0.88,
      };
    }

    if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
      const st = getWaterState(tempC, p);
      const info = STATE_INFO[st];
      if (st === 'liquid' && p > 1.25 && tempC >= 100) {
        return {
          mode: 'liquid',
          moleculeKind: 'h2o',
          pressureHint: 'high',
          title: '🍲 高压锁住液态水分子',
          desc: `${p.toFixed(2)} atm 高气压像“重盖”压住水面，即使 ${Math.round(tempC)}℃ 仍保持液态，直到 ${boilC.toFixed(1)}℃ 才沸腾！`,
          energy: 0.78,
        };
      }
      if (st === 'gas' && p < 0.85 && tempC < 100) {
        return {
          mode: 'gas',
          moleculeKind: 'h2o',
          pressureHint: 'low',
          title: '🏔️ 高原低压提前沸腾',
          desc: `海拔高气压稀薄（${p.toFixed(2)} atm），水分子无需到 100℃ 就能轻松冲出液面飞散！`,
          energy: 0.90,
        };
      }
      return {
        mode: st,
        moleculeKind: 'h2o',
        pressureHint: p > 1.25 ? 'high' : (p < 0.85 ? 'low' : null),
        title: `${info.emoji} ${info.particleTitle}`,
        desc: info.particleDesc,
        energy: st === 'solid'
          ? clamp(0.1 + ((tempC + 30) / 30) * 0.12, 0.08, 0.24)
          : (st === 'liquid' ? 0.32 + clamp(tempC / boilC, 0, 1) * 0.44 : 0.94),
      };
    }

    if (this.mode === 'sandbox') {
      if (tempC >= 20 && skyTempC <= -5) {
        return {
          mode: 'solid',
          moleculeKind: 'h2o',
          title: '❄️ 高空凝华成冰晶',
          desc: '上升的水蒸气遇极冷高空放热，跳过液态直接凝华排成六角冰晶！',
          energy: 0.2,
        };
      }
      if (tempC >= 25 && skyTempC <= 10) {
        return {
          mode: 'condensing',
          moleculeKind: 'h2o',
          title: '🌧️ 遇冷液化聚成水滴',
          desc: '温暖水蒸气撞上冷云层，速度变慢并彼此抱团凝结成液态小水珠！',
          energy: 0.46,
        };
      }
      if (tempC <= 0 && wind >= 2 && surfaceArea >= 3) {
        return {
          mode: 'evaporating',
          moleculeKind: 'h2o',
          escapeRatio: 0.36,
          title: '🌬️ 固态冰直接升华',
          desc: '强风与大表面积让表层冰分子直接挣脱晶格，跳过液态飞入空气！',
          energy: 0.48,
        };
      }
      const st = getWaterState(tempC);
      if (st === 'liquid' && rate >= 2.2) {
        return {
          mode: 'evaporating',
          moleculeKind: 'h2o',
          escapeRatio: clamp((rate - 0.3) / 3.4, 0.14, 0.85),
          title: '💨 液面分子高速蒸发',
          desc: '温度、风力与展开面积共同加快液面水分子挣脱束缚飞向空中！',
          energy: clamp(0.35 + rate * 0.18, 0.35, 0.95),
        };
      }
      const info = STATE_INFO[st];
      return {
        mode: st,
        moleculeKind: 'h2o',
        title: `${info.emoji} ${info.particleTitle}`,
        desc: info.particleDesc,
        energy: st === 'solid'
          ? clamp(0.1 + ((tempC + 30) / 30) * 0.12, 0.08, 0.24)
          : (st === 'liquid' ? 0.32 + (tempC / 100) * 0.42 : clamp(0.88 + ((tempC - 100) / 30) * 0.12, 0.88, 1)),
      };
    }

    if (level.scene === 'beaker') {
      if (level.controls.includes('skyTemp') && tempC >= 85 && skyTempC <= 10) {
        return {
          mode: 'condensing',
          moleculeKind: 'h2o',
          title: '遇冷液化聚拢',
          desc: '飞散的水蒸气分子撞到冷玻璃盖，慢下来抱成液态小水滴！',
          energy: 0.45,
        };
      }
      const st = getWaterState(tempC);
      const info = STATE_INFO[st];
      return {
        mode: st,
        moleculeKind: 'h2o',
        title: `${info.emoji} ${info.particleTitle}`,
        desc: info.particleDesc,
        energy: st === 'solid' ? 0.18 : (st === 'liquid' ? 0.35 + (tempC / 100) * 0.35 : 0.95),
      };
    }

    if (level.scene === 'clothesline' || level.scene === 'mirror' || level.scene === 'towel') {
      const escapeRatio = clamp((rate - 0.3) / 3.2, 0.08, 0.88);
      return {
        mode: 'evaporating',
        moleculeKind: 'h2o',
        escapeRatio,
        title: rate >= 2.5 ? '💨 表面分子高速逃逸' : '💧 表面分子缓慢蒸发',
        desc: rate >= 2.5
          ? '升温、吹风与展开让表层水分子挣脱束缚，飞速冲入空气！'
          : '少数水分子慢慢离开液面，调节温度、风力或面积试试看！',
        energy: clamp(0.25 + rate * 0.2, 0.25, 0.98),
      };
    }

    if (level.scene === 'weather' || level.scene === 'waterCycle') {
      const wx = getWeatherPhenomenon({ tempC, skyTempC, wind });
      if (wx.precipitation === 'snow') {
        return {
          mode: 'solid',
          moleculeKind: 'h2o',
          title: '❄️ 高空凝华成冰晶',
          desc: '极冷高空让水蒸气分子直接放热排成整齐六角冰晶雪花！',
          energy: 0.16,
        };
      }
      if (wx.precipitation === 'rain') {
        return {
          mode: 'condensing',
          moleculeKind: 'h2o',
          title: '🌧️ 高空液化聚成云滴',
          desc: '上升的水蒸气遇冷慢下来，彼此抱团形成液态云滴落雨！',
          energy: 0.48,
        };
      }
      return {
        mode: tempC >= 28 ? 'gas' : 'liquid',
        moleculeKind: 'h2o',
        title: tempC >= 28 ? '💨 水汽分子升向高空' : '💧 湖面水分子流动',
        desc: tempC >= 28
          ? '受热蒸发的水蒸气分子间距变大，轻飘飘地往天空上升。'
          : '太阳还不够暖，水分子大多留在湖面平稳流动。',
        energy: tempC >= 28 ? 0.8 : 0.4,
      };
    }

    if (level.scene === 'cola') {
      if (tempC >= 24 && skyTempC <= 6) {
        return {
          mode: 'condensing',
          moleculeKind: 'h2o',
          title: '💧 空气水蒸气液化',
          desc: '温暖空气中飞行的水蒸气碰到冰罐壁，聚拢变成液态水珠！',
          energy: 0.45,
        };
      }
      return {
        mode: 'gas',
        moleculeKind: 'h2o',
        title: '💨 看不见的空气水蒸气',
        desc: '空气里游荡着分散的水蒸气分子，还没有碰到够冷的罐壁。',
        energy: 0.72,
      };
    }

    if (level.scene === 'breath') {
      if (skyTempC <= 5) {
        return {
          mode: 'condensing',
          moleculeKind: 'h2o',
          title: '☁️ 液化成微小水滴',
          desc: '呼出的热蒸汽遇寒风放热抱团，变成肉眼能看见的小水滴“白雾”！',
          energy: 0.42,
        };
      }
      return {
        mode: 'gas',
        moleculeKind: 'h2o',
        title: '💨 透明的水蒸气散开',
        desc: '室外暖和，呼出的水蒸气分子自由飞散，保持看不见的气态。',
        energy: 0.76,
      };
    }

    return {
      mode: getWaterState(tempC),
      moleculeKind: 'h2o',
      title: STATE_INFO[getWaterState(tempC)].particleTitle,
      desc: STATE_INFO[getWaterState(tempC)].particleDesc,
      energy: 0.5,
    };
  }

  updateMolecules(dt) {
    const micro = this.getMicroscopeMode();
    const radius = 60;
    const speedScale = this.reducedMotion ? 0 : 1;

    for (let i = 0; i < this.molecules.length; i++) {
      const m = this.molecules[i];
      if (micro.mode === 'solid') {
        const amp = this.reducedMotion ? 0 : 2.1;
        m.x = m.gx + Math.sin(this.time * 13 + m.phase) * amp;
        m.y = m.gy + Math.cos(this.time * 15 + m.phase * 1.3) * amp;
      } else if (micro.mode === 'melting_mix') {
        const liquidCount = Math.round(this.molecules.length * (micro.meltFrac ?? 0.5));
        if (i < liquidCount) {
          const speed = 28 * speedScale;
          m.x += Math.cos(this.time * 2.2 + m.phase) * speed * dt;
          const targetY = -12 + (i % 3) * 14;
          m.y += (targetY - m.y) * 2.8 * dt + Math.sin(this.time * 3 + m.phase) * speed * 0.4 * dt;
          m.x = clamp(m.x, -48, 48);
          m.y = clamp(m.y, -40, 44);
        } else {
          const amp = this.reducedMotion ? 0 : 2.6;
          m.x = m.gx + Math.sin(this.time * 14 + m.phase) * amp;
          m.y = m.gy + 12 + Math.cos(this.time * 15 + m.phase) * amp;
        }
      } else if (micro.mode === 'sublimating_co2') {
        const escapeCount = Math.round(this.molecules.length * (micro.escapeRatio || 0.55));
        if (i < escapeCount) {
          const boost = (1.35 + micro.energy) * speedScale;
          m.x += m.vx * 1.05 * boost * dt;
          m.y -= (38 + (i % 5) * 14) * boost * dt;
          if (m.y < -radius + 8 || Math.abs(m.x) > radius - 8) {
            m.x = ((i * 29) % 72) - 36;
            m.y = 28 + (i % 2) * 10;
          }
        } else {
          // 底部固态 CO₂ 晶格微振
          const amp = this.reducedMotion ? 0 : 2.2;
          const col = (i - escapeCount) % 6;
          const row = Math.floor((i - escapeCount) / 6);
          const bx = -38 + col * 15;
          const by = 24 + row * 14;
          m.x = bx + Math.sin(this.time * 14 + m.phase) * amp;
          m.y = by + Math.cos(this.time * 16 + m.phase) * amp;
        }
      } else if (micro.mode === 'liquid') {
        const targetY = 14 + (i % 4) * 12;
        const speed = (22 + micro.energy * 36) * speedScale;
        m.x += Math.cos(this.time * 2.1 + m.phase) * speed * dt;
        m.y += (targetY - m.y) * 2.4 * dt + Math.sin(this.time * 3.2 + m.phase) * speed * 0.45 * dt;
        if (m.x < -50) m.x = -50;
        if (m.x > 50) m.x = 50;
        if (m.y < -4) m.y = -4;
        if (m.y > 54) m.y = 54;
      } else if (micro.mode === 'condensing') {
        const clusterIdx = i % 3;
        const cx = (clusterIdx - 1) * 34;
        const cy = clusterIdx === 1 ? 18 : -4;
        const angle = this.time * (1.8 * speedScale) + i * 1.1;
        const orbitR = 11 + (i % 4) * 3.5;
        const tx = cx + Math.cos(angle) * orbitR;
        const ty = cy + Math.sin(angle) * orbitR;
        m.x += (tx - m.x) * (this.reducedMotion ? 1 : Math.min(1, dt * 4.5));
        m.y += (ty - m.y) * (this.reducedMotion ? 1 : Math.min(1, dt * 4.5));
      } else if (micro.mode === 'evaporating') {
        const escapeCount = Math.round(this.molecules.length * (micro.escapeRatio || 0.25));
        if (i < escapeCount) {
          const boost = (1.1 + micro.energy) * speedScale;
          m.x += m.vx * 0.9 * boost * dt;
          m.y -= (34 + (i % 5) * 14) * boost * dt;
          if (m.y < -radius + 8 || Math.abs(m.x) > radius - 8) {
            m.x = ((i * 37) % 88) - 44;
            m.y = 22 + (i % 3) * 8;
          }
        } else {
          const speed = 24 * speedScale;
          m.x += Math.cos(this.time * 2.4 + m.phase) * speed * dt;
          const baseRowY = 24 + (i % 3) * 12;
          m.y += (baseRowY - m.y) * 3 * dt;
          m.x = clamp(m.x, -48, 48);
        }
      } else {
        const boost = (1.25 + micro.energy * 1.1) * speedScale;
        m.x += m.vx * boost * dt;
        m.y += m.vy * boost * dt;
        const dist = Math.hypot(m.x, m.y);
        if (dist > radius - 7) {
          const nx = m.x / dist;
          const ny = m.y / dist;
          m.x = nx * (radius - 7);
          m.y = ny * (radius - 7);
          const dot = m.vx * nx + m.vy * ny;
          m.vx -= 2 * dot * nx;
          m.vy -= 2 * dot * ny;
        }
      }
    }
  }

  stepSimulation(dt, forceSample = false) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!this.reducedMotion) {
      this.time += dt;
    }

    // 潜热曲线自动升温/降温推进
    if (this.sweepMode !== 'idle') {
      const p = this.getActivePressureAtm();
      const power = this.sweepMode === 'heat' ? 1.0 : -1.0;
      const prevPhase = this.curveState.phase;
      this.curveState = computeHeatingCurveStep(this.curveState, {
        dt,
        heatPower: power,
        pressureAtm: p,
      });

      this.sim.tempC = Math.round(this.curveState.tempC * 10) / 10;
      if (this.mode === 'sandbox') {
        this.sandboxSim.tempC = Math.round(this.sim.tempC);
      }

      // 跨越潜热平台时触发音效与 POE 揭示
      if (this.curveState.phase !== prevPhase) {
        if (this.curveState.phase === 'melting_plateau') {
          sound.playDropPlink();
          const trId = this.sweepMode === 'heat' ? 'melting' : 'freezing';
          this.lastTransitionId = trId;
          if (this.mode === 'sandbox' && !this.sandboxSim.discoveredTransitions.includes(trId)) {
            this.sandboxSim.discoveredTransitions.push(trId);
            this.renderSandboxStrip();
          }
          if (this.mode === 'sandbox' && this.sandboxBench === 'classic') {
            this.predictGate?.reveal('two_plateaus');
          }
        } else if (this.curveState.phase === 'boiling_plateau') {
          sound.playBubbles();
          const trId = this.sweepMode === 'heat' ? 'vaporization' : 'condensation';
          this.lastTransitionId = trId;
          if (this.mode === 'sandbox' && !this.sandboxSim.discoveredTransitions.includes(trId)) {
            this.sandboxSim.discoveredTransitions.push(trId);
            this.renderSandboxStrip();
          }
          if (this.mode === 'sandbox' && this.sandboxBench === 'pressure') {
            this.predictGate?.reveal('lower_boil');
          } else if (this.mode === 'sandbox' && this.sandboxBench === 'classic') {
            this.predictGate?.reveal('two_plateaus');
          }
        }
      }

      this.curveSampleAccum += dt;
      if (forceSample || this.curveSampleAccum >= 0.16) {
        this.curveSampleAccum = 0;
        this.recordCurvePoint(this.curveState.timeS, this.curveState.tempC, p);
        this.updateSweepReadout();
        this.updateReadouts();
        if (this.mode === 'sandbox') this.updateSandboxCallout(null);
        this.probe?.refresh();
      }

      const doneHeat = this.sweepMode === 'heat' && this.curveState.tempC >= 125;
      const doneCool = this.sweepMode === 'cool' && this.curveState.tempC <= -22;
      if (doneHeat || doneCool) {
        this.recordCurvePoint(this.curveState.timeS, this.curveState.tempC, p);
        this.sweepMode = 'idle';
        this.updateSweepReadout();
        this.updateReadouts();
        if (this.elPlateauStatusBar) {
          this.elPlateauStatusBar.classList.remove('on-plateau');
          this.elPlateauStatusBar.textContent = doneHeat
            ? `✅ 升温潜热扫描完成（沸点 ${this.curveState.boilingPointC.toFixed(1)}℃）！点「📌 定格对比曲线」后可换高原或高压锅再次升温对照！`
            : '✅ 降温凝固扫描完成！你观察到了清晰的 0℃ 冰水共存凝固潜热平台！';
        }
      }
    }

    this.updateMolecules(dt);
  }

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const rawDt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (effDt > 0) {
        this.stepSimulation(effDt, false);
      }
      this.renderCanvas();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    const macroRect = this.showMicroscope
      ? { x: 10, y: 10, w: 370, h: 360 }
      : { x: 10, y: 10, w: 556, h: 360 };
    const thermX = this.showMicroscope ? 388 : 574;

    // 1. 宏观实验场景
    ctx.save();
    roundRectPath(ctx, macroRect.x, macroRect.y, macroRect.w, macroRect.h, 14);
    ctx.clip();
    this.drawMacroScene(ctx, macroRect);
    ctx.restore();

    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 2;
    roundRectPath(ctx, macroRect.x, macroRect.y, macroRect.w, macroRect.h, 14);
    ctx.stroke();

    // 2. 实时温度计（动态显示当前气压沸点或干冰升华点）
    this.drawThermometer(ctx, thermX, 14, 48, 352);

    // 3. 微观分子放大镜面板
    if (this.showMicroscope) {
      this.drawMicroscopePanel(ctx, 444, 10, 186, 360);
    }
  }

  drawMacroScene(ctx, rect) {
    if (this.mode === 'sandbox') {
      if (this.sandboxBench === 'pressure') {
        this.drawPressureBenchScene(ctx, rect);
        return;
      }
      if (this.sandboxBench === 'dryice') {
        this.drawDryIceBenchScene(ctx, rect);
        return;
      }
      this.drawSandboxScene(ctx, rect);
      return;
    }
    const level = this.currentLevel();
    switch (level.scene) {
      case 'beaker':
        this.drawBeakerScene(ctx, rect, level);
        break;
      case 'clothesline':
        this.drawClotheslineScene(ctx, rect);
        break;
      case 'weather':
        this.drawWeatherScene(ctx, rect, false);
        break;
      case 'waterCycle':
        this.drawWeatherScene(ctx, rect, true);
        break;
      case 'cola':
        this.drawColaScene(ctx, rect);
        break;
      case 'mirror':
        this.drawMirrorScene(ctx, rect);
        break;
      case 'breath':
        this.drawBreathScene(ctx, rect);
        break;
      case 'towel':
        this.drawTowelScene(ctx, rect);
        break;
      default:
        this.drawBeakerScene(ctx, rect, level);
    }
  }

  drawIceWaterMixInBeaker(ctx, bx, by, bw, bh, meltFrac) {
    const waterLevel = by + bh * 0.36;
    ctx.save();
    roundRectPath(ctx, bx + 5, by + 8, bw - 10, bh - 12, 8);
    ctx.clip();

    const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
    wGrad.addColorStop(0, '#93c5fd');
    wGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = wGrad;
    ctx.fillRect(bx + 4, waterLevel, bw - 8, by + bh - waterLevel);

    // 随熔化进度缩小的漂浮冰块
    const iceScale = clamp(1 - meltFrac, 0.14, 0.95);
    const cubes = [
      { ox: -0.24, oy: 4, s: 24 },
      { ox: 0.04, oy: 9, s: 28 },
      { ox: 0.27, oy: 5, s: 22 },
    ];
    cubes.forEach((c, idx) => {
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 3 + idx * 1.9) * 2;
      const size = c.s * iceScale;
      const cx = bx + bw * 0.5 + c.ox * bw;
      const cy = waterLevel + c.oy + bob;
      ctx.fillStyle = 'rgba(224, 242, 254, 0.92)';
      roundRectPath(ctx, cx - size / 2, cy - size * 0.42, size, size * 0.85, 4);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    ctx.restore();
  }

  drawBarometerGauge(ctx, cx, cy, r, pressureAtm) {
    const boilC = computeBoilingPointC(pressureAtm);
    const altM = computeAltitudeFromPressure(pressureAtm);

    // 表盘外框
    ctx.save();
    ctx.fillStyle = '#0f1c2e';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 表盘底面
    ctx.fillStyle = '#17263c';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // 低压(蓝) / 标准(绿) / 高压(红橙) 弧段
    const startA = Math.PI * 0.78;
    const totalA = Math.PI * 1.44;
    const drawArc = (f0, f1, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 6, startA + f0 * totalA, startA + f1 * totalA);
      ctx.stroke();
    };
    drawArc(0, 0.30, '#38bdf8');
    drawArc(0.30, 0.50, '#34d399');
    drawArc(0.50, 1.0, '#f97316');

    // 指针
    const norm = clamp((pressureAtm - 0.35) / (2.20 - 0.35), 0, 1);
    const angle = startA + norm * totalA;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * (r - 10), cy + Math.sin(angle) * (r - 10));
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // 气压数值读数
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${pressureAtm.toFixed(2)}atm`, cx, cy + 17);

    // 下方小标牌（海拔或高压锅 + 沸点）
    ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
    roundRectPath(ctx, cx - 44, cy + r + 7, 88, 28, 6);
    ctx.fill();
    ctx.fillStyle = '#eef6ff';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.fillText(pressureAtm > 1.25 ? '🍲 高压锅舱' : (altM > 0 ? `🏔️ ${altM}m` : '🌊 海平面 0m'), cx, cy + r + 18);
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 9.5px ui-monospace, monospace';
    ctx.fillText(`沸点 ${boilC.toFixed(1)}℃`, cx, cy + r + 30);
    ctx.restore();
  }

  // ================= Pro 新实验①：海拔与气压沸点实验室 =================
  drawPressureBenchScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const p = this.pressureAtm;
    const tempC = this.sim.tempC;
    const boilC = computeBoilingPointC(p);
    const altM = computeAltitudeFromPressure(p);
    const state = getWaterState(tempC, p);
    const isHighland = p < 0.85;
    const isCooker = p > 1.25;
    const isMeltingMix = this.sweepMode !== 'idle' && this.curveState.phase === 'melting_plateau';
    const isBoilingPlateau = this.sweepMode !== 'idle' && this.curveState.phase === 'boiling_plateau';

    const cx = x + w * 0.56;
    const deskY = y + h - 54;

    // 1. 随气压变化的环境背景（珠峰雪山 / 海平面海岸 / 高压锅精密舱）
    const bg = ctx.createLinearGradient(x, y, x, deskY);
    if (isHighland) {
      bg.addColorStop(0, '#1e3a8a');
      bg.addColorStop(0.55, '#60a5fa');
      bg.addColorStop(1, '#dbeafe');
    } else if (isCooker) {
      bg.addColorStop(0, '#1e293b');
      bg.addColorStop(0.65, '#334155');
      bg.addColorStop(1, '#475569');
    } else {
      bg.addColorStop(0, '#38bdf8');
      bg.addColorStop(0.65, '#bae6fd');
      bg.addColorStop(1, '#e0f2fe');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    if (isHighland) {
      // 珠峰雪山群峰剪影
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(x, deskY);
      ctx.lineTo(x + w * 0.22, y + 112);
      ctx.lineTo(x + w * 0.45, deskY);
      ctx.lineTo(x + w * 0.75, y + 84);
      ctx.lineTo(x + w, deskY);
      ctx.closePath();
      ctx.fill();

      // 山顶积雪
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.75, y + 84);
      ctx.lineTo(x + w * 0.68, y + 132);
      ctx.lineTo(x + w * 0.74, y + 124);
      ctx.lineTo(x + w * 0.80, y + 134);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.22, y + 112);
      ctx.lineTo(x + w * 0.16, y + 150);
      ctx.lineTo(x + w * 0.23, y + 144);
      ctx.lineTo(x + w * 0.28, y + 152);
      ctx.closePath();
      ctx.fill();
    } else if (!isCooker) {
      // 海平面远海线
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(x, deskY - 48, w, 48);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(x + 20 + i * 85, deskY - 32 + (i % 2) * 10, 38, 3);
      }
    } else {
      // 高压热学试验室金属背景格栅
      ctx.strokeStyle = 'rgba(148, 184, 232, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = x; gx < x + w; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, deskY);
        ctx.stroke();
      }
    }

    // 实验室操作台面
    ctx.fillStyle = isCooker ? '#1e293b' : '#cbd5e1';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = isCooker ? '#64748b' : '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    // 左上精密气压表
    this.drawBarometerGauge(ctx, x + 56, y + 54, 34, p);

    // 支架与加热/冰槽
    const standTopY = deskY - 56;
    ctx.strokeStyle = isCooker ? '#94a3b8' : '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 56, deskY);
    ctx.lineTo(cx - 46, standTopY);
    ctx.lineTo(cx + 46, standTopY);
    ctx.lineTo(cx + 56, deskY);
    ctx.stroke();

    if (tempC <= 5) {
      ctx.fillStyle = '#bae6fd';
      roundRectPath(ctx, cx - 48, deskY - 20, 96, 20, 6);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(cx + i * 15 - 5, deskY - 28, 10, 9);
      }
    } else {
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, cx - 22, deskY - 26, 44, 26, 7);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (tempC > 26) {
        const power = clamp((tempC - 26) / 90, 0.25, 1.25);
        const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 3;
        const fh = 16 + power * 18 + flicker;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx - 10 * power, deskY - 28);
        ctx.quadraticCurveTo(cx, deskY - 28 - fh, cx + 10 * power, deskY - 28);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(cx - 5 * power, deskY - 28);
        ctx.quadraticCurveTo(cx, deskY - 28 - fh * 0.65, cx + 5 * power, deskY - 28);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 容器本体（高压锅密闭舱 vs 敞口耐热烧杯）
    const bw = 136;
    const bh = 132;
    const bx = cx - bw / 2;
    const by = standTopY - bh - 2;

    if (isMeltingMix) {
      this.drawIceWaterMixInBeaker(ctx, bx, by, bw, bh, this.curveState.meltFrac);
    } else if (state === 'solid') {
      const iceGrad = ctx.createLinearGradient(bx, by + 35, bx + bw, by + bh);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = iceGrad;
      roundRectPath(ctx, bx + 6, by + 40, bw - 12, bh - 44, 9);
      ctx.fill();
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🧊 固态冰块', cx, by + 90);
    } else {
      const boiling = state === 'gas' || isBoilingPlateau;
      const waterLevel = boiling ? by + 72 : by + 46;
      const waterH = by + bh - 4 - waterLevel;
      const waveAmp = boiling ? 4.8 : (tempC >= boilC - 25 ? 2.5 : 1.3);

      ctx.save();
      roundRectPath(ctx, bx + 5, by + 8, bw - 10, bh - 12, 8);
      ctx.clip();

      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
      wGrad.addColorStop(0, boiling ? '#38bdf8' : '#60a5fa');
      wGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + bh);
      for (let px = bx + 4; px <= bx + bw - 4; px += 8) {
        const wy = waterLevel + Math.sin(px * 0.08 + this.time * (boiling ? 11 : 3.5)) * waveAmp;
        ctx.lineTo(px, wy);
      }
      ctx.lineTo(bx + bw - 4, by + bh);
      ctx.closePath();
      ctx.fill();

      if (tempC >= boilC - 30) {
        const bCount = boiling ? 18 : Math.max(3, Math.floor((tempC - (boilC - 30)) / 4));
        for (let i = 0; i < bCount; i++) {
          const prog = ((this.time * (boiling ? 1.65 : 0.7) + i * 0.23) % 1);
          const bpx = bx + 16 + ((i * 27) % (bw - 32));
          const bpy = by + bh - 10 - prog * Math.max(10, waterH - 4);
          const br = boiling ? 3.2 + (i % 4) : 2 + (i % 2);
          ctx.fillStyle = 'rgba(255,255,255,0.78)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 蒸汽羽流（在对应气压的沸点触发！）
    const boilingNow = state === 'gas' || isBoilingPlateau;
    if (tempC >= boilC - 20) {
      const intensity = boilingNow ? 1 : (tempC - (boilC - 20)) / 24;
      const count = boilingNow ? 11 : 4;
      for (let i = 0; i < count; i++) {
        const t = ((this.time * 0.65 + i * 0.16) % 1);
        const sx = isCooker
          ? cx + Math.sin(t * 10 + i) * (5 + t * 18)
          : cx - 44 + ((i * 25) % 88) + Math.sin(t * 6 + i) * 7;
        const sy = (isCooker ? by - 22 : by + 12) - t * (boilingNow ? 76 : 42);
        const sr = 8 + t * 14;
        ctx.fillStyle = `rgba(226, 232, 240, ${(1 - t) * 0.62 * intensity})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 烧杯 / 高压锅金属框
    ctx.strokeStyle = isCooker ? '#cbd5e1' : '#334155';
    ctx.lineWidth = isCooker ? 4.5 : 3;
    roundRectPath(ctx, bx, by, bw, bh, 12);
    ctx.stroke();

    if (isCooker) {
      // 高压锅密闭锁紧顶盖 + 限压阀
      ctx.fillStyle = '#94a3b8';
      roundRectPath(ctx, bx - 10, by - 12, bw + 20, 16, 6);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 两侧锁扣
      ctx.fillStyle = '#f59e0b';
      roundRectPath(ctx, bx - 14, by - 4, 12, 22, 4);
      ctx.fill();
      roundRectPath(ctx, bx + bw + 2, by - 4, 12, 22, 4);
      ctx.fill();

      // 顶部限压排气重锤（达到沸点时跳动排气）
      const jiggle = boilingNow && !this.reducedMotion ? Math.sin(this.time * 28) * 3.5 : 0;
      ctx.fillStyle = boilingNow ? '#ef4444' : '#475569';
      roundRectPath(ctx, cx - 10, by - 28 + jiggle, 20, 16, 4);
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 向下气压指示箭头（说明高压压住液面）
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      for (const ox of [-36, 36]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox, by + 12);
        ctx.lineTo(cx + ox, by + 34);
        ctx.lineTo(cx + ox - 5, by + 27);
        ctx.moveTo(cx + ox, by + 34);
        ctx.lineTo(cx + ox + 5, by + 27);
        ctx.stroke();
      }
    }

    // 顶部实验现象横幅
    ctx.fillStyle = 'rgba(15, 28, 46, 0.86)';
    roundRectPath(ctx, x + 106, y + 12, w - 118, 30, 9);
    ctx.fill();
    ctx.strokeStyle = boilingNow ? '#fb923c' : '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = boilingNow ? '#fde68a' : '#eef6ff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    const banner = isMeltingMix
      ? '⚖️ 0℃ 冰水共存 · 熔化潜热平台！'
      : (boilingNow
        ? `🫧 剧烈沸腾！当前沸点 ${boilC.toFixed(1)}℃ (${p.toFixed(2)} atm)`
        : (isCooker && tempC >= 100
          ? `🍲 已达 ${Math.round(tempC)}℃ 仍未沸腾！需 ${boilC.toFixed(1)}℃`
          : `当前 ${Number(tempC).toFixed(1)}℃ · 沸点 ${boilC.toFixed(1)}℃ (海拔 ${altM}m)`));
    ctx.fillText(banner, x + 106 + (w - 118) / 2, y + 31);

    // 底部简洁热源标签（留出底部空间给画布交互提示条，不重叠）
    ctx.fillStyle = isCooker ? '#e2e8f0' : '#334155';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      tempC <= 5 ? '❄️ 冰块制冷槽（拖拽调温）' : (tempC > 26 ? '🔥 酒精灯加热中（拖拽调火）' : '🧪 常温酒精灯（拖拽调节）'),
      cx,
      deskY + 18,
    );
  }

  // ================= Pro 新实验②：干冰升华与凝华霜晶台 =================
  drawDryIceBenchScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const di = computeDryIceState(this.dryIce);
    const cx = x + w * 0.50;
    const deskY = y + h - 56;

    if (di.benchMode === 'frost') {
      // 金属杯凝华霜晶实验台（清冷深蓝实验背景，让雪白六角霜晶清晰闪耀）
      const bg = ctx.createLinearGradient(x, y, x, deskY);
      bg.addColorStop(0, '#1e3a5f');
      bg.addColorStop(0.65, '#335c85');
      bg.addColorStop(1, '#4f7ca6');
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(x, deskY, w, h - (deskY - y));
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(x, deskY, w, 4);

      // 周围潮湿空气水汽粒子向金属杯汇聚
      const vaporParticles = Math.round(di.humidityPct / 10);
      for (let i = 0; i < vaporParticles; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const prog = ((this.time * 0.35 + i * 0.14) % 1);
        const vx = cx + side * (155 - prog * 88);
        const vy = y + 96 + (i % 5) * 34 + Math.sin(this.time * 2 + i) * 5;
        ctx.fillStyle = `rgba(186, 230, 253, ${(1 - prog) * 0.85})`;
        ctx.beginPath();
        ctx.arc(vx, vy, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // 极冷金属量热杯
      const cupW = 114;
      const cupH = 148;
      const cupX = cx - cupW / 2;
      const cupY = deskY - cupH;

      // 冷气蓝光
      if (di.cupTempC <= 0) {
        ctx.fillStyle = `rgba(56, 189, 248, ${0.18 + di.crystalDensity * 0.25})`;
        roundRectPath(ctx, cupX - 18, cupY - 12, cupW + 36, cupH + 16, 22);
        ctx.fill();
      }

      // 拉丝金属杯身渐变
      const metalGrad = ctx.createLinearGradient(cupX, cupY, cupX + cupW, cupY);
      metalGrad.addColorStop(0, '#94a3b8');
      metalGrad.addColorStop(0.35, '#f1f5f9');
      metalGrad.addColorStop(0.65, '#cbd5e1');
      metalGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = metalGrad;
      roundRectPath(ctx, cupX, cupY + 12, cupW, cupH - 12, 10);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // 顶部冰盐冷冻混合槽
      ctx.fillStyle = di.cupTempC <= 0 ? '#bae6fd' : '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(cx, cupY + 14, cupW / 2, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 杯内露出冰块与盐晶
      if (di.cupTempC <= 0) {
        for (let i = -2; i <= 2; i++) {
          ctx.fillStyle = '#e0f2fe';
          ctx.fillRect(cx + i * 16 - 6, cupY + 4, 12, 10);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx + i * 16 - 6, cupY + 4, 12, 10);
        }
      }

      // 凝华六角白霜晶体（<=0℃，<=-10℃ 璀璨茂密！）
      if (di.frosting) {
        // 白霜绒层覆在杯外壁
        ctx.fillStyle = `rgba(248, 250, 252, ${0.35 + di.crystalDensity * 0.52})`;
        roundRectPath(ctx, cupX - 3, cupY + 26, cupW + 6, cupH - 30, 10);
        ctx.fill();

        const crystalCount = di.heavyFrost ? 18 : 9;
        for (let i = 0; i < crystalCount; i++) {
          const isLeft = i % 2 === 0;
          const row = Math.floor(i / 2);
          const fx = isLeft ? cupX - 2 - (row % 3) * 3 : cupX + cupW + 2 + (row % 3) * 3;
          const fy = cupY + 34 + row * (di.heavyFrost ? 13 : 22);
          if (fy > deskY - 8) continue;
          const r = (di.heavyFrost ? 8 : 5) * (0.75 + 0.35 * Math.sin(i * 2.1));
          this.drawHexCrystal(ctx, fx, fy, r);
        }
        // 杯身正面点缀璀璨六角雪霜晶体
        for (let k = 0; k < (di.heavyFrost ? 9 : 4); k++) {
          const fx = cupX + 20 + ((k * 31) % (cupW - 40));
          const fy = cupY + 42 + ((k * 23) % (cupH - 58));
          this.drawHexCrystal(ctx, fx, fy, di.heavyFrost ? 7.5 : 4.5);
        }
      } else if (di.dewOnly) {
        // 液化露珠（与凝华白霜形成鲜明对比！）
        for (let i = 0; i < 10; i++) {
          const dx = cupX + 16 + ((i * 23) % (cupW - 32));
          const dy = cupY + 36 + ((i * 19) % (cupH - 52));
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(dx, dy, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(dx - 1.4, dy - 1.4, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 杯身温度牌
      ctx.fillStyle = 'rgba(15, 28, 46, 0.85)';
      roundRectPath(ctx, cx - 38, cupY + 62, 76, 30, 8);
      ctx.fill();
      ctx.fillStyle = di.cupTempC <= 0 ? '#7dd3fc' : '#fde68a';
      ctx.font = 'bold 14px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${di.cupTempC}℃`, cx, cupY + 82);

      // 顶部原理横幅
      ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
      roundRectPath(ctx, x + 14, y + 12, w - 28, 30, 9);
      ctx.fill();
      ctx.fillStyle = di.heavyFrost ? '#a5f3fc' : '#eef6ff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(
        di.heavyFrost
          ? `❄️ 凝华白霜生长中！杯壁 ${di.cupTempC}℃ · 湿度 ${di.humidityPct}%（气→固跳液态）`
          : (di.dewOnly
            ? `💧 温度高于 0℃（${di.cupTempC}℃）仅结液化露珠，继续降温到 -10℃ 以下看白霜！`
            : `金属杯 ${di.cupTempC}℃ · 空气湿度 ${di.humidityPct}%（调至 ≤-10℃ + 高湿结白霜）`),
        x + w / 2,
        y + 31,
      );
      return;
    }

    // === 干冰升华造雾台（-78.5℃ 固态 CO₂ 直接变气态）===
    const bg = ctx.createLinearGradient(x, y, x, deskY);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(0.6, '#1e293b');
    bg.addColorStop(1, '#334155');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 实验台面
    ctx.fillStyle = '#475569';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    // 宽口玻璃烧杯
    const bw = 148;
    const bh = 138;
    const bx = cx - bw / 2;
    const by = deskY - bh;

    // 容器内介质（温水浴 vs 干燥空气盘）
    if (di.medium === 'water') {
      const waterLevel = by + 44;
      ctx.save();
      roundRectPath(ctx, bx + 4, by + 6, bw - 8, bh - 10, 8);
      ctx.clip();
      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, deskY);
      wGrad.addColorStop(0, di.mediumTempC >= 40 ? 'rgba(56, 189, 248, 0.78)' : 'rgba(14, 165, 233, 0.72)');
      wGrad.addColorStop(1, 'rgba(3, 105, 161, 0.9)');
      ctx.fillStyle = wGrad;
      ctx.fillRect(bx + 4, waterLevel, bw - 8, deskY - waterLevel);

      // CO₂ 升华剧烈上升气泡柱
      if (di.sublimating) {
        const bCount = 8 + di.pellets * 4;
        for (let i = 0; i < bCount; i++) {
          const prog = ((this.time * (1.2 + di.fogDensity * 1.1) + i * 0.19) % 1);
          const bpx = bx + 22 + ((i * 29) % (bw - 44)) + Math.sin(prog * 8 + i) * 4;
          const bpy = deskY - 22 - prog * (deskY - waterLevel - 14);
          ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, 2.5 + (i % 4), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 底部 -78.5℃ 固态干冰颗粒
    for (let i = 0; i < di.pellets; i++) {
      const px = cx - 44 + (i % 3) * 40 + (Math.floor(i / 3) * 14 - 6);
      const py = deskY - 16 - Math.floor(i / 3) * 15;
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, px - 13, py - 8, 26, 14, 6);
      ctx.fill();
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 瀑布般沿杯口向外倾泻并下沉的厚重干冰白雾（CO₂ 密度 > 空气！）
    if (di.sublimating) {
      const plumeCount = Math.round(14 + di.fogDensity * 24);
      for (let i = 0; i < plumeCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const prog = ((this.time * (0.42 + di.fogDensity * 0.32) + i * 0.11) % 1);
        let fx;
        let fy;
        let fr;
        if (prog < 0.32) {
          // 从液面翻涌到杯口外沿
          const u = prog / 0.32;
          fx = cx + side * (u * (bw * 0.54) + Math.sin(i * 3.1) * 12);
          fy = by + 32 - Math.sin(u * Math.PI) * 34;
          fr = 14 + u * 12;
        } else if (prog < 0.72) {
          // 沿杯外壁瀑布般向下倾泻
          const u = (prog - 0.32) / 0.40;
          fx = cx + side * (bw * 0.56 + u * 26 + Math.sin(i * 4 + u * 5) * 6);
          fy = by + 22 + u * (deskY - by - 26);
          fr = 18 + u * 12;
        } else {
          // 贴着实验台面横向滚滚蔓延
          const u = (prog - 0.72) / 0.28;
          fx = cx + side * (bw * 0.56 + 26 + u * 72);
          fy = deskY - 8 + Math.sin(i * 2 + u * 4) * 4;
          fr = 22 + u * 10;
        }
        const alpha = (1 - prog * 0.72) * (0.34 + di.fogDensity * 0.42);
        ctx.fillStyle = `rgba(241, 245, 249, ${alpha})`;
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 下沉指示箭头
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 2;
      for (const side of [-1, 1]) {
        const ax = cx + side * (bw * 0.68);
        ctx.beginPath();
        ctx.moveTo(ax, by + 40);
        ctx.lineTo(ax, by + 94);
        ctx.lineTo(ax - 5, by + 86);
        ctx.moveTo(ax, by + 94);
        ctx.lineTo(ax + 5, by + 86);
        ctx.stroke();
      }
    }

    // 烧杯玻璃外框
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - 5, by);
    ctx.lineTo(bx, by + 6);
    ctx.lineTo(bx, deskY - 10);
    ctx.quadraticCurveTo(bx, deskY, bx + 10, deskY);
    ctx.lineTo(bx + bw - 10, deskY);
    ctx.quadraticCurveTo(bx + bw, deskY, bx + bw, deskY - 10);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    // 右侧可点击干冰补给盘
    const trayX = x + w - 72;
    const trayY = deskY - 46;
    ctx.fillStyle = 'rgba(139, 92, 246, 0.28)';
    roundRectPath(ctx, trayX - 24, trayY, 82, 42, 9);
    ctx.fill();
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#ede9fe';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('＋ 投入干冰', trayX + 17, trayY + 18);
    ctx.fillStyle = '#c4b5fd';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText('-78.5℃ CO₂', trayX + 17, trayY + 33);

    // 顶部原理横幅
    ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
    roundRectPath(ctx, x + 12, y + 12, w - 24, 32, 9);
    ctx.fill();
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ede9fe';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      di.sublimating
        ? `🌫️ 干冰(-78.5℃) 跳过液态直接升华！冷雾密度 > 空气向下倾泻`
        : '点击右侧「＋ 投入干冰」观察 -78.5℃ 固态 CO₂ 直接升华！',
      x + w / 2,
      y + 32,
    );
  }

  drawHexCrystal(ctx, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    // 冰蓝微光衬底
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    ctx.fill();

    // 清晰高对比雪白六角晶枝
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const ex = Math.cos(a) * r;
      const ey = Math.sin(a) * r;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      const bx = Math.cos(a) * (r * 0.56);
      const by = Math.sin(a) * (r * 0.56);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a + 0.65) * (r * 0.42), by + Math.sin(a + 0.65) * (r * 0.42));
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a - 0.65) * (r * 0.42), by + Math.sin(a - 0.65) * (r * 0.42));
      ctx.stroke();
    }
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBeakerScene(ctx, rect, level) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC } = this.sim;
    const state = getWaterState(tempC);
    const isMeltingMix = this.sweepMode !== 'idle' && this.curveState.phase === 'melting_plateau';
    const isBoilingPlateau = this.sweepMode !== 'idle' && this.curveState.phase === 'boiling_plateau';
    const cx = x + w * 0.5;
    const deskY = y + h - 46;

    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC <= 0 ? '#ecfeff' : (tempC >= 95 ? '#fff7ed' : '#f0f9ff'));
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    const standTopY = deskY - 62;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 54, deskY);
    ctx.lineTo(cx - 44, standTopY);
    ctx.lineTo(cx + 44, standTopY);
    ctx.lineTo(cx + 54, deskY);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 56, standTopY);
    ctx.lineTo(cx + 56, standTopY);
    ctx.stroke();

    if (tempC <= 5) {
      ctx.fillStyle = '#bae6fd';
      roundRectPath(ctx, cx - 50, deskY - 22, 100, 22, 8);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(cx + i * 16 - 6, deskY - 30, 12, 10);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + i * 16 - 6, deskY - 30, 12, 10);
      }
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('❄️ 冰块制冷槽（可拖拽调温）', cx, deskY + 20);
    } else {
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, cx - 22, deskY - 30, 44, 30, 8);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 6, deskY - 38, 12, 8);

      if (tempC > 26) {
        const power = clamp((tempC - 26) / 80, 0.25, 1.15);
        const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 3;
        const fh = 18 + power * 18 + flicker;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx - 10 * power, deskY - 38);
        ctx.quadraticCurveTo(cx - 12 * power, deskY - 38 - fh * 0.6, cx, deskY - 38 - fh);
        ctx.quadraticCurveTo(cx + 12 * power, deskY - 38 - fh * 0.6, cx + 10 * power, deskY - 38);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(cx - 5 * power, deskY - 38);
        ctx.quadraticCurveTo(cx, deskY - 38 - fh * 0.72, cx + 5 * power, deskY - 38);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tempC > 26 ? '🔥 酒精灯加热中（可拖拽调火）' : '🧪 常温酒精灯（拖拽调节）', cx, deskY + 20);
    }

    const bx = cx - 64;
    const bw = 128;
    const bh = 136;
    const by = standTopY - bh - 2;

    if (isMeltingMix) {
      this.drawIceWaterMixInBeaker(ctx, bx, by, bw, bh, this.curveState.meltFrac);
    } else if (state === 'solid') {
      const iceGrad = ctx.createLinearGradient(bx, by + 35, bx + bw, by + bh);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(0.5, '#7dd3fc');
      iceGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = iceGrad;
      roundRectPath(ctx, bx + 6, by + 40, bw - 12, bh - 45, 10);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 20, by + 56);
      ctx.lineTo(bx + 54, by + 95);
      ctx.lineTo(bx + 36, by + 122);
      ctx.moveTo(bx + 82, by + 52);
      ctx.lineTo(bx + 108, by + 84);
      ctx.stroke();

      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🧊 固态冰块', cx, by + 94);
    } else {
      const boiling = state === 'gas' || isBoilingPlateau;
      const waterLevel = boiling ? by + 84 : by + 46;
      const waterH = by + bh - 4 - waterLevel;
      const waveAmp = boiling ? 4.5 : (tempC >= 70 ? 2.5 : 1.5);

      ctx.save();
      roundRectPath(ctx, bx + 5, by + 8, bw - 10, bh - 12, 8);
      ctx.clip();

      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
      wGrad.addColorStop(0, boiling ? '#38bdf8' : '#60a5fa');
      wGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + bh);
      for (let px = bx + 4; px <= bx + bw - 4; px += 8) {
        const wy = waterLevel + Math.sin(px * 0.08 + this.time * (boiling ? 10 : 3.5)) * waveAmp;
        ctx.lineTo(px, wy);
      }
      ctx.lineTo(bx + bw - 4, by + bh);
      ctx.closePath();
      ctx.fill();

      if (tempC >= 55) {
        const bubbleCount = boiling ? 16 : Math.floor((tempC - 50) / 6);
        for (let i = 0; i < bubbleCount; i++) {
          const seed = i * 47.3;
          const progress = ((this.time * (boiling ? 1.5 : 0.7) + seed) % 1);
          const bpx = bx + 18 + ((i * 29) % (bw - 36));
          const bpy = by + bh - 10 - progress * (waterH - 4);
          const br = boiling ? 3 + (i % 4) : 2 + (i % 3);
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    if (tempC >= 65) {
      const intensity = state === 'gas' ? 1 : (tempC - 65) / 45;
      const count = state === 'gas' ? 10 : 4;
      for (let i = 0; i < count; i++) {
        const t = ((this.time * 0.55 + i * 0.17) % 1);
        const sx = cx - 42 + ((i * 23) % 84) + Math.sin(t * 6 + i) * 7;
        const sy = by + 16 - t * (state === 'gas' ? 86 : 48);
        const sr = 10 + t * 14;
        ctx.fillStyle = `rgba(226, 232, 240, ${(1 - t) * 0.55 * intensity})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      if ((state === 'gas' || isBoilingPlateau) && !level.controls.includes('skyTemp')) {
        ctx.fillStyle = '#c2410c';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(isBoilingPlateau ? '🫧 100℃ 沸腾潜热平台！' : '💨 水沸腾汽化中！', cx, by - 12);
      }
    } else if (isMeltingMix) {
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚖️ 0℃ 冰水共存（潜热平台）', cx, by - 12);
    }

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - 5, by);
    ctx.lineTo(bx, by + 6);
    ctx.lineTo(bx, by + bh - 10);
    ctx.quadraticCurveTo(bx, by + bh, bx + 10, by + bh);
    ctx.lineTo(bx + bw - 10, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 10);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx + 10, by + 14);
    ctx.lineTo(bx + 10, by + bh - 18);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    for (let k = 1; k <= 3; k++) {
      const ty = by + bh - k * 32;
      ctx.beginPath();
      ctx.moveTo(bx + bw - 18, ty);
      ctx.lineTo(bx + bw - 4, ty);
      ctx.stroke();
    }

    if (level.controls.includes('skyTemp')) {
      const lidY = by - 46;
      const isCold = skyTempC <= 10;
      const condensing = tempC >= 85 && isCold;

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + 28, deskY);
      ctx.lineTo(x + 28, lidY + 6);
      ctx.lineTo(cx - 72, lidY + 6);
      ctx.stroke();

      ctx.fillStyle = isCold ? 'rgba(125, 211, 252, 0.72)' : 'rgba(226, 232, 240, 0.75)';
      roundRectPath(ctx, cx - 76, lidY, 152, 14, 6);
      ctx.fill();
      ctx.strokeStyle = isCold ? '#0284c7' : '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = isCold ? '#0369a1' : '#475569';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`玻璃盖：${skyTempC}℃${isCold ? '（冰凉）' : '（偏暖）'}`, cx, lidY - 8);

      if (condensing) {
        for (let i = 0; i < 7; i++) {
          const dx = cx - 54 + i * 18;
          ctx.fillStyle = '#0284c7';
          ctx.beginPath();
          ctx.arc(dx, lidY + 18, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        for (let d = 0; d < 3; d++) {
          const dropProg = ((this.time * 0.9 + d * 0.33) % 1);
          const dropX = cx - 28 + d * 28;
          const dropY = lidY + 20 + dropProg * 48;
          ctx.fillStyle = '#0ea5e9';
          ctx.beginPath();
          ctx.arc(dropX, dropY, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('💧 水蒸气遇冷凝结成小水珠！', cx, lidY - 24);
      }
    }
  }

  drawClotheslineScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind, surfaceArea } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);

    const sky = ctx.createLinearGradient(x, y, x, y + h);
    sky.addColorStop(0, tempC >= 28 ? '#7dd3fc' : '#cbd5e1');
    sky.addColorStop(0.72, '#e0f2fe');
    sky.addColorStop(0.73, '#86efac');
    sky.addColorStop(1, '#4ade80');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    const sunX = x + 60;
    const sunY = y + 58;
    const sunR = 18 + clamp((tempC - 5) / 40, 0, 1) * 14;
    ctx.fillStyle = tempC >= 28 ? '#f59e0b' : '#fcd34d';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + (this.reducedMotion ? 0 : this.time * 0.4);
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * (sunR + 5), sunY + Math.sin(a) * (sunR + 5));
      ctx.lineTo(sunX + Math.cos(a) * (sunR + 14), sunY + Math.sin(a) * (sunR + 14));
      ctx.stroke();
    }

    const leftPost = x + 46;
    const rightPost = x + w - 46;
    const ropeY = y + 126;
    ctx.fillStyle = '#92400e';
    ctx.fillRect(leftPost - 5, ropeY - 12, 10, h - 140);
    ctx.fillRect(rightPost - 5, ropeY - 12, 10, h - 140);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(leftPost, ropeY);
    ctx.quadraticCurveTo(x + w * 0.5, ropeY + 12, rightPost, ropeY);
    ctx.stroke();

    const pinX = leftPost;
    const pinY = ropeY - 18;
    ctx.save();
    ctx.translate(pinX, pinY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 3.2);
    const bladeColors = ['#ef4444', '#f59e0b', '#38bdf8', '#22c55e'];
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = bladeColors[i];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14, -5);
      ctx.lineTo(18, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const shirtCx = x + w * 0.52;
    const sway = this.reducedMotion ? 0 : Math.sin(this.time * (2 + wind * 2.5)) * (wind * 5);
    ctx.save();
    ctx.translate(shirtCx, ropeY + 6);
    ctx.rotate((sway * Math.PI) / 180);

    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2.5;
    if (surfaceArea === 1) {
      roundRectPath(ctx, -26, 4, 52, 74, 16);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(-14, 18);
      ctx.lineTo(12, 34);
      ctx.moveTo(-12, 46);
      ctx.lineTo(16, 62);
      ctx.stroke();
    } else if (surfaceArea === 2) {
      roundRectPath(ctx, -44, 4, 88, 92, 10);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.lineTo(0, 96);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(-48, 4);
      ctx.lineTo(48, 4);
      ctx.lineTo(78, 36);
      ctx.lineTo(60, 56);
      ctx.lineTo(46, 44);
      ctx.lineTo(46, 104);
      ctx.lineTo(-46, 104);
      ctx.lineTo(-46, 44);
      ctx.lineTo(-60, 56);
      ctx.lineTo(-78, 36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-20, -6, 8, 14);
    ctx.fillRect(12, -6, 8, 14);
    ctx.restore();

    if (wind > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind * 2; i++) {
        const prog = ((this.time * (0.6 + wind * 0.35) + i * 0.23) % 1);
        const wx = x + 20 + prog * (w - 40);
        const wy = y + 96 + (i % 4) * 34;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 34 + wind * 8, wy);
        ctx.stroke();
      }
    }

    const vaporCount = Math.max(2, Math.round(rate * 3.5));
    for (let i = 0; i < vaporCount; i++) {
      const p = ((this.time * (0.35 + rate * 0.2) + i * 0.19) % 1);
      const spread = surfaceArea === 3 ? 110 : (surfaceArea === 2 ? 70 : 34);
      const vx = shirtCx - spread / 2 + ((i * 29) % spread);
      const vy = ropeY + 60 - p * 90;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.88})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + 6, vy - 10, vx - 3, vy - 20);
      ctx.stroke();
    }

    this.drawEvapMeterBanner(ctx, x + 16, y + h - 54, w - 32, rate, evapLv, 3.0);
  }

  drawWeatherScene(ctx, rect, isWaterCycle) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC, wind, cycleSteps } = this.sim;
    const wx = getWeatherPhenomenon({ tempC, skyTempC, wind });

    const sky = ctx.createLinearGradient(x, y, x, y + h);
    sky.addColorStop(0, skyTempC <= 0 ? '#94a3b8' : (skyTempC <= 10 ? '#64748b' : '#38bdf8'));
    sky.addColorStop(0.68, '#e0f2fe');
    sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    const sunX = x + 56;
    const sunY = y + (isWaterCycle ? 76 : 56);
    const sunR = 16 + clamp((tempC - 10) / 35, 0, 1) * 12;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    const seaY = y + h - 78;
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(x, seaY, w * 0.56, 78);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x, seaY, w * 0.56, 10);

    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.44, y + h);
    ctx.quadraticCurveTo(x + w * 0.62, seaY - 52, x + w * 0.78, seaY - 22);
    ctx.quadraticCurveTo(x + w * 0.9, seaY - 72, x + w, seaY - 34);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    if (wx.precipitation === 'snow') {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.84, seaY - 40);
      ctx.quadraticCurveTo(x + w * 0.92, seaY - 68, x + w, seaY - 38);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = wx.precipitation === 'rain' ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.82, seaY - 12);
    ctx.quadraticCurveTo(x + w * 0.65, seaY + 18, x + w * 0.5, seaY + 16);
    ctx.stroke();

    if (tempC >= 20) {
      const count = tempC >= 30 ? 6 : 3;
      for (let i = 0; i < count; i++) {
        const p = ((this.time * 0.5 + i * 0.17) % 1);
        const vx = x + 32 + i * 24;
        const vy = seaY - 6 - p * 120;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.85})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.quadraticCurveTo(vx + 6, vy - 12, vx - 3, vy - 24);
        ctx.stroke();
      }
      ctx.fillStyle = '#0c4a6e';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('↑ 水汽蒸发', x + 90, seaY - 14);
    }

    const cloudCx = x + w * 0.7;
    const cloudCy = y + (isWaterCycle ? 112 : 94);
    const cloudGray = wx.precipitation === 'rain' ? '#64748b' : (wx.precipitation === 'snow' ? '#e2e8f0' : '#ffffff');
    ctx.fillStyle = cloudGray;
    const puffs = [
      [-42, 6, 22],
      [-18, -8, 28],
      [14, -10, 30],
      [44, 4, 24],
      [0, 12, 26],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(cloudCx + px, cloudCy + py, pr * (0.75 + wx.cloudDensity * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = wx.precipitation === 'rain' ? '#ffffff' : '#0f172a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`高空 ${skyTempC}℃`, cloudCx, cloudCy + 6);

    if (wind >= 1) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind; i++) {
        const prog = ((this.time * (0.45 + wind * 0.25) + i * 0.31) % 1);
        const ax = x + 95 + prog * (cloudCx - x - 145);
        const ay = cloudCy - 10 + i * 16;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + 26, ay);
        ctx.lineTo(ax + 20, ay - 5);
        ctx.moveTo(ax + 26, ay);
        ctx.lineTo(ax + 20, ay + 5);
        ctx.stroke();
      }
    }

    if (wx.precipitation === 'rain') {
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 16; i++) {
        const p = ((this.time * 1.4 + i * 0.13) % 1);
        const rx = cloudCx - 54 + ((i * 19) % 108);
        const ry = cloudCy + 28 + p * (seaY - cloudCy - 30);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 4, ry + 12);
        ctx.stroke();
      }
    } else if (wx.precipitation === 'snow') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 18; i++) {
        const p = ((this.time * 0.55 + i * 0.11) % 1);
        const sx = cloudCx - 56 + ((i * 23) % 112) + Math.sin(this.time * 3 + i) * 7;
        const sy = cloudCy + 26 + p * (seaY - cloudCy - 24);
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    roundRectPath(ctx, x + 12, y + h - 34, w - 24, 24, 99);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`当前气象：${wx.label}（地面 ${tempC}℃ · 风力 ${wind} 级 · 高空 ${skyTempC}℃）`, x + w * 0.5, y + h - 18);

    if (isWaterCycle) {
      const steps = [
        { id: 'evaporate', label: '① 蒸发升空' },
        { id: 'transport', label: '② 水汽输送' },
        { id: 'precipitate', label: '③ 凝结降水' },
      ];
      const sw = (w - 36) / 3;
      steps.forEach((st, idx) => {
        const done = cycleSteps.includes(st.id);
        const sx = x + 12 + idx * (sw + 6);
        ctx.fillStyle = done ? '#16a34a' : 'rgba(255,255,255,0.88)';
        roundRectPath(ctx, sx, y + 10, sw, 26, 99);
        ctx.fill();
        ctx.strokeStyle = done ? '#15803d' : '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = done ? '#ffffff' : '#334155';
        ctx.font = 'bold 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${done ? '✓ ' : ''}${st.label}`, sx + sw / 2, y + 27);
      });
    }
  }

  drawColaScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC } = this.sim;
    const cx = x + w * 0.5;
    const tableY = y + h - 68;
    const sweating = tempC >= 24 && skyTempC <= 6;

    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC >= 24 ? '#fef3c7' : '#e0f2fe');
    bg.addColorStop(1, '#fff7ed');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#d97706';
    ctx.fillRect(x, tableY, w, h - (tableY - y));
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x, tableY, w, 8);

    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const p = ((this.time * 0.45 + i * 0.2) % 1);
      const ax = cx + side * (145 - p * 82);
      const ay = tableY - 125 + (i % 3) * 34;
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ax, ay, 8, 0, Math.PI * 1.4);
      ctx.stroke();
    }

    const canW = 94;
    const canH = 154;
    const canX = cx - canW / 2;
    const canY = tableY - canH;

    if (skyTempC <= 6) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.38)';
      roundRectPath(ctx, canX - 14, canY - 10, canW + 28, canH + 14, 22);
      ctx.fill();
    }

    ctx.fillStyle = '#dc2626';
    roundRectPath(ctx, canX, canY + 8, canW, canH - 12, 14);
    ctx.fill();
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    roundRectPath(ctx, canX + 6, canY, canW - 12, 14, 6);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(canX + 4, canY + 52, canW - 8, 42);
    ctx.fillStyle = '#b91c1c';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('冰可乐', cx, canY + 79);

    if (sweating) {
      const drops = [
        [-32, 34], [-18, 108], [22, 36], [34, 96],
        [-28, 126], [8, 118], [30, 62], [-34, 80], [16, 134],
      ];
      for (let i = 0; i < drops.length; i++) {
        const [dx, dy] = drops[i];
        const slide = this.reducedMotion ? 0 : ((this.time * 12 + i * 5) % 14);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx + dx, canY + dy + slide, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + dx - 1.5, canY + dy + slide - 1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.beginPath();
      ctx.ellipse(cx, tableY + 4, 64, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`室内空气 ${tempC}℃  ·  可乐罐壁 ${skyTempC}℃`, cx, y + 32);
    ctx.fillStyle = sweating ? '#0369a1' : '#64748b';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(
      sweating ? '💧 观察现象：罐子外壁挂满了透明小水珠！' : '把可乐罐冰镇降温，仔细观察罐壁会发生什么！',
      cx,
      y + h - 24,
    );
  }

  drawMirrorScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    const fogAlpha = clamp(1 - (rate - 0.6) / 2.2, 0.05, 0.94);

    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    for (let gx = x; gx < x + w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy < y + h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    const mx = x + w * 0.58;
    const my = y + h * 0.44;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(mx, my, 96, 114, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.ellipse(mx, my, 86, 104, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(mx, my - 8, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(mx - 12, my - 14, 4, 0, Math.PI * 2);
    ctx.arc(mx + 12, my - 14, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(mx, my - 4, 14, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    ctx.fillStyle = `rgba(241, 245, 249, ${fogAlpha})`;
    ctx.beginPath();
    ctx.ellipse(mx, my, 86, 104, 0, 0, Math.PI * 2);
    ctx.fill();

    if (fogAlpha > 0.35) {
      ctx.fillStyle = `rgba(71, 85, 105, ${fogAlpha})`;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌫️ 镜面起雾看不清', mx, my + 54);
    } else {
      ctx.fillStyle = '#15803d';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✨ 镜子变得亮晶晶啦！', mx, my + 58);
    }

    const dx = x + 46;
    const dy = my + 12;
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, dx - 18, dy - 16, 52, 28, 12);
    ctx.fill();
    ctx.fillStyle = '#475569';
    roundRectPath(ctx, dx - 6, dy + 8, 16, 44, 6);
    ctx.fill();
    ctx.fillStyle = tempC >= 45 ? '#ef4444' : '#38bdf8';
    ctx.fillRect(dx + 32, dy - 12, 10, 20);

    if (wind > 0) {
      const hot = tempC >= 45;
      ctx.strokeStyle = hot ? 'rgba(239, 68, 68, 0.78)' : 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = 3;
      for (let i = 0; i < wind + 1; i++) {
        const p = ((this.time * (0.9 + wind * 0.4) + i * 0.25) % 1);
        const fx = dx + 46 + p * (mx - dx - 92);
        const fy = dy - 16 + i * 12;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo(fx + 14, fy - 5, fx + 28, fy);
        ctx.stroke();
      }
    }

    this.drawEvapMeterBanner(ctx, x + 16, y + h - 52, w - 32, rate, evapLv, 2.5);
  }

  drawBreathScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { skyTempC } = this.sim;
    const isCold = skyTempC <= 5;
    const groundY = y + h - 54;

    const sky = ctx.createLinearGradient(x, y, x, groundY);
    sky.addColorStop(0, isCold ? '#bae6fd' : '#7dd3fc');
    sky.addColorStop(1, isCold ? '#f1f5f9' : '#fef9c3');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = isCold ? '#f8fafc' : '#86efac';
    ctx.fillRect(x, groundY, w, h - (groundY - y));

    const treeX = x + w - 74;
    ctx.fillStyle = '#92400e';
    ctx.fillRect(treeX - 6, groundY - 46, 12, 46);
    ctx.fillStyle = isCold ? '#cbd5e1' : '#22c55e';
    ctx.beginPath();
    ctx.moveTo(treeX, groundY - 118);
    ctx.lineTo(treeX - 34, groundY - 42);
    ctx.lineTo(treeX + 34, groundY - 42);
    ctx.closePath();
    ctx.fill();

    const kx = x + 104;
    const ky = groundY - 84;
    ctx.fillStyle = '#2563eb';
    roundRectPath(ctx, kx - 30, ky + 28, 60, 58, 16);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    roundRectPath(ctx, kx - 26, ky + 22, 54, 14, 7);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(kx, ky, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(kx, ky - 8, 28, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(kx, ky - 38, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(kx + 11, ky - 4, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(kx + 24, ky + 10, 4, 0, Math.PI * 2);
    ctx.fill();

    const mouthX = kx + 32;
    const mouthY = ky + 10;
    if (isCold) {
      for (let i = 0; i < 9; i++) {
        const p = ((this.time * 0.55 + i * 0.12) % 1);
        const px = mouthX + p * 124;
        const py = mouthY - p * 22 + Math.sin(p * 6 + i) * 6;
        const pr = 8 + p * 18;
        ctx.fillStyle = `rgba(255, 255, 255, ${(1 - p) * 0.9})`;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('☁️ 哈出一团明显的“白雾”！', x + w * 0.62, mouthY - 36);
    } else {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mouthX, mouthY);
      ctx.lineTo(mouthX + 86, mouthY - 10);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('室外温暖（36℃呼气透明看不见）', x + w * 0.62, mouthY - 22);
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`呼出气体 36℃  ·  当前室外气温 ${skyTempC}℃`, x + w * 0.5, y + 30);
  }

  drawTowelScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind, surfaceArea } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);

    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC >= 30 ? '#fef9c3' : '#f1f5f9');
    bg.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    const sunX = x + w - 58;
    const sunY = y + 52;
    ctx.fillStyle = tempC >= 30 ? '#f59e0b' : '#cbd5e1';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}℃`, sunX, sunY + 4);

    const fanX = x + 64;
    const fanY = y + 178;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fanX, fanY, 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(fanX - 18, fanY + 34, 36, 10);
    ctx.fillRect(fanX - 5, fanY + 30, 10, 8);

    ctx.save();
    ctx.translate(fanX, fanY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 4.5);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.ellipse(14, 0, 14, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const rackX = x + w * 0.6;
    const rackY = y + 120;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rackX - 90, rackY);
    ctx.lineTo(rackX + 90, rackY);
    ctx.stroke();

    const tw = surfaceArea === 3 ? 148 : (surfaceArea === 2 ? 88 : 44);
    const th = surfaceArea === 3 ? 102 : (surfaceArea === 2 ? 96 : 74);
    ctx.fillStyle = '#38bdf8';
    roundRectPath(ctx, rackX - tw / 2, rackY + 2, tw, th, 8);
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(rackX - tw / 2 + 4, rackY + th - 20, tw - 8, 8);

    if (wind > 0) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind * 2; i++) {
        const p = ((this.time * (0.7 + wind * 0.35) + i * 0.21) % 1);
        const wx = fanX + 36 + p * (rackX - fanX - 36);
        const wy = fanY - 22 + (i % 3) * 20;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 24, wy);
        ctx.stroke();
      }
    }

    const vCount = Math.max(2, Math.round(rate * 3));
    for (let i = 0; i < vCount; i++) {
      const p = ((this.time * (0.35 + rate * 0.2) + i * 0.18) % 1);
      const vx = rackX - tw / 2 + 12 + ((i * 27) % Math.max(16, tw - 24));
      const vy = rackY + 12 - p * 68;
      ctx.strokeStyle = `rgba(14, 165, 233, ${(1 - p) * 0.85})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + 5, vy - 9, vx - 3, vy - 18);
      ctx.stroke();
    }

    this.drawEvapMeterBanner(ctx, x + 16, y + h - 52, w - 32, rate, evapLv, 3.0);
  }

  drawSandboxScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC, wind, surfaceArea } = this.sim;
    const state = getWaterState(tempC);
    const isMeltingMix = this.sweepMode !== 'idle' && this.curveState.phase === 'melting_plateau';
    const isBoilingPlateau = this.sweepMode !== 'idle' && this.curveState.phase === 'boiling_plateau';
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    const depositing = tempC >= 20 && skyTempC <= -5;
    const condensing = tempC >= 25 && skyTempC > -5 && skyTempC <= 10;
    const sublimating = tempC <= 0 && wind >= 2 && surfaceArea >= 3;
    const cx = x + w * 0.54;
    const deskY = y + h - 76;

    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, skyTempC <= -5 ? '#cbd5e1' : (skyTempC <= 10 ? '#93c5fd' : '#e0f2fe'));
    bg.addColorStop(0.55, tempC >= 95 ? '#fff7ed' : (tempC <= 0 ? '#ecfeff' : '#f0f9ff'));
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    const cloudCy = y + 48;
    const cloudColor = depositing ? '#e2e8f0' : (condensing ? '#64748b' : '#ffffff');
    ctx.fillStyle = cloudColor;
    const puffs = [
      [-58, 4, 20],
      [-28, -6, 25],
      [6, -8, 27],
      [38, -4, 24],
      [64, 5, 19],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + px, cloudCy + py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = skyTempC <= 10 ? '#0284c7' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 72, cloudCy + 19);
    ctx.lineTo(cx + 72, cloudCy + 19);
    ctx.stroke();

    ctx.fillStyle = condensing ? '#ffffff' : '#0f172a';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    const skyTag = depositing ? '极冷凝华层' : (condensing ? '低温液化层' : '高空冷盖');
    ctx.fillText(`☁️ ${skyTag} ${skyTempC}℃`, cx, cloudCy + 4);

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    const fanX = x + 46;
    const fanY = deskY - 94;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fanX, fanY, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(fanX - 4, fanY + 26, 8, deskY - (fanY + 26));
    ctx.fillRect(fanX - 18, deskY - 6, 36, 6);

    ctx.save();
    ctx.translate(fanX, fanY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 4.5);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.fillStyle = wind > 0 ? '#0284c7' : '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(11, 0, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`风力 ${wind} 级`, fanX, fanY - 32);

    const standTopY = deskY - 46;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 58, deskY);
    ctx.lineTo(cx - 48, standTopY);
    ctx.lineTo(cx + 48, standTopY);
    ctx.lineTo(cx + 58, deskY);
    ctx.stroke();

    if (tempC <= 5) {
      ctx.fillStyle = '#bae6fd';
      roundRectPath(ctx, cx - 48, deskY - 18, 96, 18, 6);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(cx + i * 15 - 5, deskY - 25, 10, 8);
      }
    } else {
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, cx - 20, deskY - 24, 40, 24, 7);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (tempC > 26) {
        const power = clamp((tempC - 26) / 90, 0.25, 1.2);
        const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 2.5;
        const fh = 14 + power * 16 + flicker;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx - 9 * power, deskY - 26);
        ctx.quadraticCurveTo(cx, deskY - 26 - fh, cx + 9 * power, deskY - 26);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(cx - 4.5 * power, deskY - 26);
        ctx.quadraticCurveTo(cx, deskY - 26 - fh * 0.65, cx + 4.5 * power, deskY - 26);
        ctx.closePath();
        ctx.fill();
      }
    }

    const bw = surfaceArea === 3 ? 168 : (surfaceArea === 2 ? 124 : 84);
    const bh = surfaceArea === 3 ? 88 : (surfaceArea === 2 ? 104 : 114);
    const bx = cx - bw / 2;
    const by = standTopY - bh - 2;

    if (isMeltingMix) {
      this.drawIceWaterMixInBeaker(ctx, bx, by, bw, bh, this.curveState.meltFrac);
    } else if (state === 'solid') {
      const iceGrad = ctx.createLinearGradient(bx, by + 26, bx + bw, by + bh);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(0.5, '#7dd3fc');
      iceGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = iceGrad;
      roundRectPath(ctx, bx + 5, by + 28, bw - 10, bh - 32, 8);
      ctx.fill();
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sublimating ? '🧊 冰块升华中' : '🧊 固态冰块', cx, by + bh * 0.64);
    } else {
      const boiling = state === 'gas' || isBoilingPlateau;
      const waterLevel = boiling ? by + bh * 0.56 : by + bh * 0.34;
      const waterH = by + bh - 4 - waterLevel;
      const waveAmp = boiling ? 4 : (tempC >= 70 ? 2.4 : 1.4);
      ctx.save();
      roundRectPath(ctx, bx + 4, by + 6, bw - 8, bh - 10, 7);
      ctx.clip();
      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
      wGrad.addColorStop(0, boiling ? '#38bdf8' : '#60a5fa');
      wGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + bh);
      for (let px = bx + 4; px <= bx + bw - 4; px += 8) {
        const wy = waterLevel + Math.sin(px * 0.08 + this.time * (boiling ? 10 : 3.5)) * waveAmp;
        ctx.lineTo(px, wy);
      }
      ctx.lineTo(bx + bw - 4, by + bh);
      ctx.closePath();
      ctx.fill();

      if (tempC >= 55) {
        const bubbleCount = boiling ? 14 : Math.floor((tempC - 50) / 7);
        for (let i = 0; i < bubbleCount; i++) {
          const prog = ((this.time * (boiling ? 1.5 : 0.7) + i * 0.27) % 1);
          const bpx = bx + 14 + ((i * 23) % Math.max(18, bw - 28));
          const bpy = by + bh - 8 - prog * Math.max(10, waterH - 4);
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, boiling ? 3.2 : 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(bx - 4, by);
    ctx.lineTo(bx, by + 5);
    ctx.lineTo(bx, by + bh - 8);
    ctx.quadraticCurveTo(bx, by + bh, bx + 8, by + bh);
    ctx.lineTo(bx + bw - 8, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 8);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    if (wind > 0) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < wind * 2; i++) {
        const p = ((this.time * (0.7 + wind * 0.35) + i * 0.21) % 1);
        const wx = fanX + 28 + p * (w - 92);
        const wy = by - 26 + (i % 3) * 20;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 24 + wind * 6, wy);
        ctx.stroke();
      }
    }

    const showSteam = tempC >= 20 || sublimating;
    if (showSteam) {
      const count = state === 'gas' ? 10 : (sublimating ? 6 : Math.max(2, Math.round(rate * 2.4)));
      for (let i = 0; i < count; i++) {
        const p = ((this.time * (0.45 + rate * 0.14) + i * 0.17) % 1);
        const sx = bx + 16 + ((i * 29) % Math.max(20, bw - 32)) + Math.sin(p * 6 + i) * 5;
        const sy = by + 6 - p * Math.max(36, by - (cloudCy + 24));
        ctx.strokeStyle = sublimating
          ? `rgba(14, 165, 233, ${(1 - p) * 0.85})`
          : `rgba(100, 116, 139, ${(1 - p) * (state === 'gas' ? 0.72 : 0.48)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + 5, sy - 9, sx - 3, sy - 18);
        ctx.stroke();
      }
    }

    if (depositing) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 14; i++) {
        const p = ((this.time * 0.55 + i * 0.13) % 1);
        const fx = cx - 58 + ((i * 23) % 116) + Math.sin(this.time * 3 + i) * 6;
        const fy = cloudCy + 22 + p * (by - cloudCy - 18);
        ctx.beginPath();
        ctx.arc(fx, fy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (condensing) {
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 12; i++) {
        const p = ((this.time * 1.25 + i * 0.15) % 1);
        const rx = cx - 56 + ((i * 21) % 112);
        const ry = cloudCy + 22 + p * (by - cloudCy - 16);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 11);
        ctx.stroke();
      }
    }

    if (isMeltingMix || isBoilingPlateau) {
      ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
      roundRectPath(ctx, cx - 96, by - 26, 192, 22, 99);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        isMeltingMix ? '⚖️ 0℃ 冰水共存（潜热平台）' : '🫧 100℃ 沸腾气液共存（潜热）',
        cx,
        by - 11,
      );
    }

    this.drawEvapMeterBanner(ctx, x + 14, y + h - 50, w - 28, rate, evapLv, null);
  }

  drawEvapMeterBanner(ctx, x, y, w, rate, evapLv, targetRate) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    roundRectPath(ctx, x, y, w, 38, 10);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`蒸发速度：${rate.toFixed(2)}（${evapLv.label}）`, x + 12, y + 15);

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText(targetRate == null ? '自由观测模式' : '目标：极速蒸发', x + w - 12, y + 15);

    const barX = x + 12;
    const barY = y + 22;
    const barW = w - 24;
    ctx.fillStyle = '#e2e8f0';
    roundRectPath(ctx, barX, barY, barW, 9, 99);
    ctx.fill();

    const refMax = (targetRate ?? 3.5) * 1.3;
    const pct = clamp(rate / refMax, 0.05, 1);
    ctx.fillStyle = targetRate != null && rate >= targetRate ? '#16a34a' : evapLv.color;
    roundRectPath(ctx, barX, barY, barW * pct, 9, 99);
    ctx.fill();
  }

  drawThermometer(ctx, x, y, w, h) {
    const level = this.currentLevel();
    const isSandbox = this.mode === 'sandbox';
    const isDryIceSub = isSandbox && this.sandboxBench === 'dryice' && this.dryIce.benchMode === 'sublimation';
    const isFrost = isSandbox && this.sandboxBench === 'dryice' && this.dryIce.benchMode === 'frost';
    const p = this.getActivePressureAtm();
    const boilC = computeBoilingPointC(p);

    let reading;
    let minScale;
    let maxScale;
    if (isDryIceSub) {
      reading = this.dryIce.pellets > 0 ? DRY_ICE_SUBLIMATION_C : this.dryIce.mediumTempC;
      minScale = -90;
      maxScale = 80;
    } else if (isFrost) {
      reading = this.dryIce.cupTempC;
      minScale = -30;
      maxScale = 30;
    } else {
      reading = isSandbox || level.controls.includes('temp') ? this.sim.tempC : this.sim.skyTempC;
      minScale = isSandbox ? -30 : -20;
      maxScale = isSandbox ? 130 : 120;
    }

    const cx = x + w / 2;
    const tubeCx = x + 15;
    const tubeTop = y + 32;
    const tubeBottom = y + h - 56;
    const tubeH = tubeBottom - tubeTop;

    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#2c415c';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('温度计', cx, y + 18);

    ctx.fillStyle = '#f1f5f9';
    roundRectPath(ctx, tubeCx - 5, tubeTop, 10, tubeH, 5);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 关键温度刻度线（0℃ / 动态沸点 / -78.5℃干冰升华点）
    const drawTick = (tempVal, label, color) => {
      if (tempVal < minScale || tempVal > maxScale) return;
      const ty = tubeBottom - ((tempVal - minScale) / (maxScale - minScale)) * tubeH;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tubeCx + 5, ty);
      ctx.lineTo(tubeCx + 11, ty);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(label, tubeCx + 12, ty + 3);
    };

    drawTick(0, '0°', '#0284c7');
    if (isDryIceSub) {
      drawTick(DRY_ICE_SUBLIMATION_C, '-78°', '#7c3aed');
    } else if (isFrost) {
      drawTick(-10, '-10°', '#0284c7');
    } else {
      drawTick(boilC, `${Math.round(boilC)}°`, '#ef4444');
    }

    const frac = clamp((reading - minScale) / (maxScale - minScale), 0.04, 1);
    const fillH = frac * tubeH;
    const mercuryColor = reading <= -40
      ? '#7c3aed'
      : (reading <= 0 ? '#0ea5e9' : (reading >= boilC - 2 ? '#ef4444' : '#f97316'));
    ctx.fillStyle = mercuryColor;
    roundRectPath(ctx, tubeCx - 3.5, tubeBottom - fillH, 7, fillH + 4, 3.5);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(tubeCx, tubeBottom + 10, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = mercuryColor;
    ctx.font = 'bold 10.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    const readingText = isDryIceSub && this.dryIce.pellets > 0
      ? '-78.5°'
      : `${Number(reading).toFixed(this.sweepMode !== 'idle' ? 1 : 0)}℃`;
    ctx.fillText(readingText, cx, y + h - 14);
  }

  drawMicroscopePanel(ctx, x, y, w, h) {
    const micro = this.getMicroscopeMode();
    const cx = x + w / 2;
    const lensCy = y + 136;
    const lensR = 68;

    const panelGrad = ctx.createLinearGradient(x, y, x, y + h);
    panelGrad.addColorStop(0, '#0f1c2e');
    panelGrad.addColorStop(1, '#1a2d47');
    ctx.fillStyle = panelGrad;
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(micro.moleculeKind === 'co2' ? '🔬 微观 CO₂ 分子镜' : '🔬 微观水分子放大镜', cx, y + 25);

    ctx.fillStyle = '#8ea7c7';
    ctx.font = '10.5px ui-monospace, monospace';
    ctx.fillText('100,000,000×', cx, y + 42);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR, 0, Math.PI * 2);
    ctx.fillStyle = micro.mode === 'solid' || micro.mode === 'sublimating_co2' ? '#082036' : '#0c3b5e';
    ctx.fill();
    ctx.clip();

    if (micro.mode === 'solid' || micro.mode === 'melting_mix') {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      const startIdx = micro.mode === 'melting_mix'
        ? Math.round(this.molecules.length * (micro.meltFrac ?? 0.5))
        : 0;
      for (let i = startIdx; i < this.molecules.length; i++) {
        for (let j = i + 1; j < this.molecules.length; j++) {
          const a = this.molecules[i];
          const b = this.molecules[j];
          if (Math.hypot(a.gx - b.gx, a.gy - b.gy) <= 23) {
            ctx.beginPath();
            ctx.moveTo(cx + a.x, lensCy + a.y);
            ctx.lineTo(cx + b.x, lensCy + b.y);
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);
    }

    // 高压锅高压指示箭头（形象展示为什么高压会抑制水分子汽化）
    if (micro.pressureHint === 'high') {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 2;
      for (const ox of [-32, 0, 32]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox, lensCy - 56);
        ctx.lineTo(cx + ox, lensCy - 24);
        ctx.lineTo(cx + ox - 5, lensCy - 30);
        ctx.moveTo(cx + ox, lensCy - 24);
        ctx.lineTo(cx + ox + 5, lensCy - 30);
        ctx.stroke();
      }
    }

    // 绘制分子：H₂O（蓝氧+双白氢）或 CO₂（灰碳+双红氧线性分子 O=C=O）
    for (const m of this.molecules) {
      const mx = cx + m.x;
      const my = lensCy + m.y;
      if (micro.moleculeKind === 'co2') {
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.arc(mx, my, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f87171';
        ctx.beginPath();
        ctx.arc(mx - 5.5, my, 3.1, 0, Math.PI * 2);
        ctx.arc(mx + 5.5, my, 3.1, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = micro.mode === 'solid' ? '#7dd3fc' : (micro.mode === 'gas' ? '#f87171' : '#38bdf8');
        ctx.beginPath();
        ctx.arc(mx, my, 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(mx - 4.2, my - 3.6, 2.3, 0, Math.PI * 2);
        ctx.arc(mx + 4.2, my - 3.6, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR - 7, Math.PI * 1.15, Math.PI * 1.48);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = micro.moleculeKind === 'co2' ? '#a78bfa' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = micro.moleculeKind === 'co2' ? '#c4b5fd' : '#38bdf8';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(micro.title, cx, y + 232);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11px sans-serif';
    this.drawWrappedText(ctx, micro.desc, cx, y + 252, w - 22, 15.5);

    const barW = w - 34;
    const barX = x + 17;
    const barY = y + h - 28;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('分子动能活跃度', barX, barY - 6);

    ctx.fillStyle = '#334155';
    roundRectPath(ctx, barX, barY, barW, 8, 99);
    ctx.fill();
    ctx.fillStyle = micro.energy > 0.7 ? '#f97316' : (micro.energy < 0.28 ? '#38bdf8' : '#22c55e');
    roundRectPath(ctx, barX, barY, barW * clamp(micro.energy, 0.1, 1), 8, 99);
    ctx.fill();
  }

  drawWrappedText(ctx, text, cx, startY, maxWidth, lineHeight) {
    let line = '';
    let y = startY;
    for (const ch of text) {
      const next = line + ch;
      if (ctx.measureText(next).width > maxWidth && line.length > 0) {
        ctx.fillText(line, cx, y);
        line = ch;
        y += lineHeight;
      } else {
        line = next;
      }
    }
    if (line) ctx.fillText(line, cx, y);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__statesLab = new StatesLabGame();
});
