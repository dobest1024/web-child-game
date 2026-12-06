// 彩虹光学实验室 (laser-mirror) - 暗室精密光学工作台 + LabKit Pro 套件 + 三大进阶光学实验台
import {
  BENCH_WIDTH,
  BENCH_HEIGHT,
  COLOR_INFO,
  SPECTRUM_COLORS,
  OPTICAL_MEDIA,
  EYE_RETINA_MM,
  clamp,
  normalizeAngle,
  getSegmentEndpoints,
  getPrismVertices,
  traceOptics,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  computeCriticalAngle,
  computeSnellRefraction,
  generateSnellCurve,
  computeThinLensImage,
  generateThinLensCurve,
  computeEyeOptics,
} from './engine.js';
import {
  CHAPTERS,
  LEVELS,
  SANDBOX_MODE,
  PRO_BENCHES,
  LEVEL_PREDICTIONS,
  BENCH_PREDICTIONS,
} from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:laser-mirror';
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// 光具座坐标映射常量 (640 x 380)
const LENS_CENTER_X = 340;
const LENS_AXIS_Y = 205;
const LENS_PX_PER_CM = 7.4;

// 斯涅尔水槽几何常量
const SNELL_CX = 320;
const SNELL_CY = 190;
const SNELL_EMITTER_R = 152;

// 人眼光学实验台常量
const EYE_GLASSES_X = 238;
const EYE_LENS_X = 352;
const EYE_AXIS_Y = 195;
const EYE_RETINA_X = 520;
const EYE_MM_TO_PX = (EYE_RETINA_X - EYE_LENS_X) / EYE_RETINA_MM; // 8.4 px/mm

const $ = (sel) => document.querySelector(sel);

const dom = {
  totalStars: $('#total-stars'),
  muteBtn: $('#mute-btn'),
  chapterStrip: $('#chapter-strip'),
  levelStrip: $('#level-strip'),
  questionText: $('#question-text'),
  speakBtn: $('#speak-btn'),
  levelTag: $('#level-tag'),
  canvas: $('#stage-canvas'),
  timeControllerHost: $('#time-controller-host'),
  protractorBtn: $('#protractor-btn'),
  ghostBadge: $('#ghost-badge'),
  phenomenonBadge: $('#phenomenon-badge'),
  targetBadge: $('#target-badge'),
  predictGateHost: $('#predict-gate-host'),
  panelTitle: $('#panel-title'),
  shortcutTip: $('#shortcut-tip'),
  raytraceStack: $('#raytrace-controls-stack'),
  ctrlPieces: $('#ctrl-pieces'),
  selectedPieceTag: $('#selected-piece-tag'),
  pieceList: $('#piece-list'),
  ctrlTransform: $('#ctrl-transform'),
  angleBlock: $('#angle-control-block'),
  angleVal: $('#angle-val'),
  angleSlider: $('#angle-slider'),
  rotDec15: $('#rot-dec-15'),
  rotDec5: $('#rot-dec-5'),
  rotInc5: $('#rot-inc-5'),
  rotInc15: $('#rot-inc-15'),
  moveLeft: $('#move-left'),
  moveUp: $('#move-up'),
  moveDown: $('#move-down'),
  moveRight: $('#move-right'),
  ctrlTargetPreview: $('#ctrl-target-preview'),
  mixFormulaVal: $('#mix-formula-val'),
  targetCards: $('#target-cards'),
  ctrlSandbox: $('#ctrl-sandbox'),
  sbDeleteBtn: $('#sb-delete-btn'),
  sbBeamToggle: $('#sb-beam-toggle'),
  sbColorStrip: $('#sb-color-strip'),
  ctrlChoice: $('#ctrl-choice'),
  choiceList: $('#choice-list'),
  // Snell Tank DOM
  ctrlSnell: $('#ctrl-snell'),
  snellN1Val: $('#snell-n1-val'),
  snellN2Val: $('#snell-n2-val'),
  snellN1Group: $('#snell-n1-group'),
  snellN2Group: $('#snell-n2-group'),
  snellAngleVal: $('#snell-angle-val'),
  snellAngleSlider: $('#snell-angle-slider'),
  snellAngDec5: $('#snell-ang-dec5'),
  snellAngDec1: $('#snell-ang-dec1'),
  snellAngInc1: $('#snell-ang-inc1'),
  snellAngInc5: $('#snell-ang-inc5'),
  snellTeleTheta2: $('#snell-tele-theta2'),
  snellTeleCrit: $('#snell-tele-crit'),
  snellTeleEnergy: $('#snell-tele-energy'),
  snellTeleStatus: $('#snell-tele-status'),
  // Thin Lens DOM
  ctrlThinLens: $('#ctrl-thinlens'),
  lensUVal: $('#lens-u-val'),
  lensUSlider: $('#lens-u-slider'),
  lensUDec: $('#lens-u-dec'),
  lensUInc: $('#lens-u-inc'),
  lensFVal: $('#lens-f-val'),
  lensFSlider: $('#lens-f-slider'),
  lensScreenVal: $('#lens-screen-val'),
  lensScreenSlider: $('#lens-screen-slider'),
  lensAutofocusBtn: $('#lens-autofocus-btn'),
  lensTeleV: $('#lens-tele-v'),
  lensTeleM: $('#lens-tele-m'),
  lensTeleType: $('#lens-tele-type'),
  lensTeleApp: $('#lens-tele-app'),
  lensFormulaLine: $('#lens-formula-line'),
  // Eye Optics DOM
  ctrlEye: $('#ctrl-eye'),
  eyeTypeVal: $('#eye-type-val'),
  eyeTypeGroup: $('#eye-type-group'),
  eyeLensVal: $('#eye-lens-val'),
  eyeLensGroup: $('#eye-lens-group'),
  eyeDiopterVal: $('#eye-diopter-val'),
  eyeDiopterSlider: $('#eye-diopter-slider'),
  eyeDDec: $('#eye-d-dec'),
  eyeDInc: $('#eye-d-inc'),
  eyeAutomatchBtn: $('#eye-automatch-btn'),
  eyeObjGroup: $('#eye-obj-group'),
  eyeTeleErr: $('#eye-tele-err'),
  eyeTeleClarity: $('#eye-tele-clarity'),
  eyeTelePower: $('#eye-tele-power'),
  eyeTeleF: $('#eye-tele-f'),
  // Common actions & tabs
  submitBtn: $('#submit-btn'),
  helperRow: $('.helper-row'),
  hintBtn: $('#hint-btn'),
  quickRecordBtn: $('#quick-record-btn'),
  resetBtn: $('#reset-btn'),
  feedbackBox: $('#feedback-box'),
  scienceCard: $('#science-card'),
  scienceTitle: $('#science-title'),
  scienceBody: $('#science-body'),
  scienceFormula: $('#science-formula'),
  nextBtn: $('#next-btn'),
  chartModeGroup: $('#chart-mode-group'),
  chartLawReadout: $('#chart-law-readout'),
  liveChartHost: $('#live-chart-host'),
  dataNotebookHost: $('#data-notebook-host'),
  proBenchCards: $('#pro-bench-cards'),
  guideTitle: $('#guide-title'),
  guideBody: $('#guide-body'),
  guideFormula: $('#guide-formula'),
};

const ctx = dom.canvas.getContext('2d');
const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

const state = {
  isSandbox: false,
  benchMode: 'raytrace', // 'raytrace' | 'snell' | 'thinlens' | 'eye'
  chartMode: 'snell', // 'snell' | 'lens'
  currentChapter: 1,
  currentLevelIndex: 0,
  progress: {},
  showProtractor: true,
  selectedId: null,
  wrongAttempts: 0,
  hintsUsed: 0,
  solvedCurrent: false,
  sandboxPresetIndex: 0,
  sandboxSeq: 1,
  // 经典光线追踪状态
  sources: [],
  walls: [],
  sensors: [],
  fixedElements: [],
  elements: [],
  selectedChoice: '',
  lastTrace: null,
  prevSatisfiedMap: {},
  prevDispersionCount: 0,
  // 进阶光学台 ①：斯涅尔折射水槽与全反射
  snell: {
    upperMedium: 'air',
    lowerMedium: 'water',
    incidentDeg: 40,
    laserColor: 'cyan',
    result: null,
    tirCuePlayed: false,
  },
  // 进阶光学台 ②：凸透镜成像光具座
  thinlens: {
    u: 24,
    f: 10,
    objectHeight: 4,
    screenPos: 17,
    showPrincipalRays: true,
    result: null,
    focusCuePlayed: false,
  },
  // 进阶光学台 ③：人眼屈光与近视远视矫正
  eye: {
    eyeType: 'myopia',
    lensType: 'none',
    lensDiopter: 4.0,
    objectMode: 'far',
    result: null,
    focusCuePlayed: false,
  },
  // 定格光线对照快照
  ghostSnapshot: null,
  // 指针交互状态
  dragMode: null, // 'move' | 'rotate' | 'snell-emitter' | 'lens-candle' | 'lens-screen' | 'eye-diopter'
  dragOffsetX: 0,
  dragOffsetY: 0,
  lastTickSoundAt: 0,
  animTime: 0,
  sparkles: [],
};

// =========================================================================
// LabKit Pro 工作台套件初始化
// =========================================================================
const workbench = initLabWorkbench({
  theme: 'dark',
  labCode: 'PHY-02',
  discipline: '几何光学与色彩',
  tabs: {
    controlEl: '#tab-pane-control',
    dataEl: '#tab-pane-data',
    guideEl: '#tab-pane-guide',
    labels: {
      control: '🎛️ 光学操控',
      data: '📊 折射曲线与记录',
      guide: '📖 光学原理与新实验',
    },
    defaultTab: 'control',
    onTabChange(tabId) {
      if (tabId === 'data') {
        refreshLiveChart();
      }
    },
  },
});

const timeController = createTimeController(dom.timeControllerHost, {
  speeds: [0.25, 0.5, 1, 2],
  defaultSpeed: 1,
  stepDt: 1 / 16,
  allowSnapshot: true,
  snapshotLabel: '定格光线对照',
  allowProbeToggle: true,
  probeLabel: '量角器/测光探针',
  onStep(dt) {
    state.animTime += dt * Math.max(0.5, timeController.getState().speed);
    opticalProbe.refresh();
  },
  onSnapshot(active) {
    sound.playClick();
    toggleGhostSnapshot(active);
  },
  onProbeToggle(active) {
    sound.playClick();
    opticalProbe.setEnabled(active);
    if (active) {
      setFeedback('📐 透明量角器/测光探针已开启！拖动探针到反射点、折射界面、焦点或光束上读取精准角度、折射率 n 与光强！', 'ok');
    }
  },
});

const predictGate = createPredictGate(dom.predictGateHost, {
  prompt: '动手前先预测一下会发生什么现象？',
  options: [],
  onLock() {
    sound.playClick();
  },
});

const liveChart = createLiveChart(dom.liveChartHost, {
  title: '斯涅尔折射规律曲线 θ₂(θ₁)',
  xLabel: '入射角 θ₁',
  yLabel: '折射角 θ₂',
  xUnit: '°',
  yUnit: '°',
  xRange: [0, 90],
  yRange: [0, 90],
  theme: 'dark',
  height: 192,
  series: [
    { id: 'curve', label: '折射角 θ₂', color: '#38bdf8' },
    { id: 'crit', label: '临界角/参考线', color: '#fbbf24', dashed: true },
    { id: 'live', label: '当前测点', color: '#34d399' },
  ],
});

const dataNotebook = createDataNotebook(dom.dataNotebookHost, {
  title: '光学实验数据记录本',
  labTitle: '彩虹光学实验室 (PHY-02)',
  columns: [
    { key: 'mode', label: '实验模式' },
    { key: 'inputVal', label: '入射角/物距' },
    { key: 'outputVal', label: '折射角/像距' },
    { key: 'mediumVal', label: '介质/焦距' },
    { key: 'phenomenon', label: '现象/成像性质' },
  ],
  onRecord() {
    const sample = captureOpticalDataRow();
    sound.playClick();
    queueMicrotask(() => {
      workbench.setDataBadge(dataNotebook.getRows().length);
    });
    return sample;
  },
  onClear() {
    workbench.setDataBadge(0);
  },
  summaryBuilder: buildOpticalReportSummary,
});

const opticalProbe = createCanvasProbe(dom.canvas, {
  label: '量角器/测光探针',
  style: 'protractor',
  enabled: false,
  defaultPos: { nx: 0.5, ny: 0.5 },
  onSample: sampleOpticalProbe,
});

// =========================================================================
// 通用工具与进度存取
// =========================================================================
function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    state.progress = sanitizeProgress(raw, LEVELS.length);
  } catch {
    state.progress = {};
  }
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch {
    // 忽略隐私模式存储限制
  }
}

function getCurrentLevel() {
  if (state.isSandbox) {
    return SANDBOX_MODE.presets[state.sandboxPresetIndex] || SANDBOX_MODE;
  }
  return LEVELS[state.currentLevelIndex];
}

function getSelectedElement() {
  return state.elements.find((el) => el.id === state.selectedId) || null;
}

function getElementIcon(el) {
  if (el.type === 'mirror') return '🪞';
  if (el.type === 'convexLens') return '🔍';
  if (el.type === 'concaveLens') return '👓';
  if (el.type === 'prism') return '🔺';
  if (el.type === 'filter') {
    if (el.filterColor === 'red') return '🔴';
    if (el.filterColor === 'green') return '🟢';
    return '🔵';
  }
  return '✨';
}

function updateTotalStars() {
  const total = Object.values(state.progress).reduce((sum, s) => sum + s, 0);
  dom.totalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
}

function setFeedback(text, kind = '') {
  dom.feedbackBox.textContent = text;
  dom.feedbackBox.className = 'feedback-box' + (kind ? ` ${kind}` : '');
}

// =========================================================================
// 定格光线对照（Ghost Ray Snapshot）
// =========================================================================
function clearGhostSnapshot() {
  state.ghostSnapshot = null;
  dom.ghostBadge.hidden = true;
  timeController.setSnapshotActive(false);
}

function toggleGhostSnapshot(active) {
  if (!active) {
    clearGhostSnapshot();
    liveChart.clearGhost();
    return;
  }

  if (state.benchMode === 'raytrace' && state.lastTrace) {
    const sel = getSelectedElement();
    const note = sel
      ? `${sel.label || sel.id} ${sel.rotatable ? `${Math.round(sel.angleDeg)}°` : `(${Math.round(sel.x)},${Math.round(sel.y)})`}`
      : '对照光路';
    state.ghostSnapshot = {
      mode: 'raytrace',
      label: note,
      segments: deepClone(state.lastTrace.segments),
    };
  } else if (state.benchMode === 'snell' && state.snell.result) {
    const r = state.snell.result;
    const m1 = OPTICAL_MEDIA[state.snell.upperMedium];
    const m2 = OPTICAL_MEDIA[state.snell.lowerMedium];
    state.ghostSnapshot = {
      mode: 'snell',
      label: `${m1.name}→${m2.name} θ₁=${r.incidentDeg.toFixed(1)}°`,
      result: deepClone(r),
    };
    liveChart.pinGhost('curve', `${m1.name}→${m2.name}(参考)`);
  } else if (state.benchMode === 'thinlens' && state.thinlens.result) {
    const r = state.thinlens.result;
    state.ghostSnapshot = {
      mode: 'thinlens',
      label: `u=${r.u.toFixed(1)}cm f=${r.f.toFixed(1)}cm`,
      u: state.thinlens.u,
      f: state.thinlens.f,
      objectHeight: state.thinlens.objectHeight,
      result: deepClone(r),
    };
    if (state.chartMode === 'lens') {
      liveChart.pinGhost('curve', `f=${r.f.toFixed(1)}cm(参考)`);
    }
  } else if (state.benchMode === 'eye' && state.eye.result) {
    const r = state.eye.result;
    state.ghostSnapshot = {
      mode: 'eye',
      label: `${r.eyeName} ${r.lensType === 'none' ? '无镜' : `${r.glassesDiopter > 0 ? '+' : ''}${r.glassesDiopter}D`}`,
      result: deepClone(r),
    };
  }

  if (state.ghostSnapshot) {
    dom.ghostBadge.hidden = false;
    dom.ghostBadge.textContent = `📌 对照已定格：${state.ghostSnapshot.label}`;
    setFeedback(`📌 已定格当前光线作为金色虚线对照（${state.ghostSnapshot.label}）！现在改变角度、介质或位置即可直观对比前后光路差异。`, 'ok');
  }
}

// =========================================================================
// 光学数据采集、报告总结与实时曲线同步
// =========================================================================
function captureOpticalDataRow() {
  if (state.benchMode === 'snell') {
    const r = state.snell.result || computeSnellRefraction(
      OPTICAL_MEDIA[state.snell.upperMedium].n,
      OPTICAL_MEDIA[state.snell.lowerMedium].n,
      state.snell.incidentDeg,
    );
    const m1 = OPTICAL_MEDIA[state.snell.upperMedium];
    const m2 = OPTICAL_MEDIA[state.snell.lowerMedium];
    return {
      mode: '斯涅尔水槽',
      inputVal: `θ₁=${r.incidentDeg.toFixed(1)}°`,
      outputVal: r.isTotalInternalReflection ? '全反射(无折射)' : `θ₂=${r.refractedDeg.toFixed(1)}°`,
      mediumVal: `${m1.name}(${m1.n.toFixed(2)})→${m2.name}(${m2.n.toFixed(2)})`,
      phenomenon: r.isTotalInternalReflection
        ? `全反射 (θc=${r.criticalAngleDeg.toFixed(1)}°)`
        : `${r.phenomenon} R=${Math.round(r.reflectance * 100)}%`,
    };
  }

  if (state.benchMode === 'thinlens') {
    const r = state.thinlens.result || computeThinLensImage(state.thinlens.u, state.thinlens.f, state.thinlens.objectHeight);
    return {
      mode: '凸透镜光具座',
      inputVal: `u=${r.u.toFixed(1)} cm`,
      outputVal: r.isAtFocus ? '∞ (平行光)' : `v=${r.v.toFixed(1)} cm`,
      mediumVal: `f=${r.f.toFixed(1)} cm`,
      phenomenon: r.isAtFocus ? r.description : `${r.description} (|m|=${r.absMagnification.toFixed(2)}×)`,
    };
  }

  if (state.benchMode === 'eye') {
    const r = state.eye.result || computeEyeOptics(state.eye);
    const lensLabel = r.lensType === 'none'
      ? '无眼镜'
      : `${r.lensType === 'concave' ? '凹透镜' : '凸透镜'} ${r.glassesDiopter > 0 ? '+' : ''}${r.glassesDiopter.toFixed(1)}D`;
    return {
      mode: '人眼矫正',
      inputVal: `${r.eyeName}/${r.objectMode === 'far' ? '远处' : '近处'}`,
      outputVal: `Δx=${r.focusErrorMm >= 0 ? '+' : ''}${r.focusErrorMm.toFixed(2)} mm`,
      mediumVal: lensLabel,
      phenomenon: `${r.focused ? '清晰聚焦' : '模糊'} (${r.clarityPct}%)`,
    };
  }

  // 经典光线追踪关卡 / 自由实验台
  const trace = state.lastTrace;
  const refl = trace?.interactions?.find((ev) => ev.type === 'reflection');
  const lensEv = trace?.interactions?.find((ev) => ev.type === 'refraction');
  const dispEv = trace?.interactions?.find((ev) => ev.type === 'dispersion');
  const lv = getCurrentLevel();
  const modeLabel = state.isSandbox ? '自由光路' : `第${lv.id}关`;

  if (refl) {
    return {
      mode: modeLabel,
      inputVal: `∠i=${refl.incidenceDeg.toFixed(1)}°`,
      outputVal: `∠r=${refl.reflectionDeg.toFixed(1)}°`,
      mediumVal: '空气 n=1.00 / 平面镜',
      phenomenon: '光的反射 (∠i = ∠r)',
    };
  }
  if (dispEv) {
    return {
      mode: modeLabel,
      inputVal: '太阳白光',
      outputVal: `${dispEv.bandCount} 色光谱`,
      mediumVal: '三棱镜玻璃 n=1.26~1.44',
      phenomenon: dispEv.bandCount >= 7 ? '折射与七彩色散' : '光的折射',
    };
  }
  if (lensEv) {
    const lensEl = [...state.fixedElements, ...state.elements].find((e) => e.id === lensEv.elementId);
    const fCm = lensEl ? ((lensEl.focalLength || 140) / 10).toFixed(1) : '15.0';
    return {
      mode: modeLabel,
      inputVal: '平行光束',
      outputVal: lensEv.subtype === 'convexLens' ? '实焦点 F' : "虚焦点 F'",
      mediumVal: `${lensEv.subtype === 'convexLens' ? '凸透镜' : '凹透镜'} f=${fCm}cm`,
      phenomenon: lensEv.subtype === 'convexLens' ? '折射会聚' : '折射发散',
    };
  }

  const firstSensor = state.sensors[0];
  const st = firstSensor && trace ? trace.sensorStates[firstSensor.id] : null;
  return {
    mode: modeLabel,
    inputVal: `${state.sources.length} 路光源`,
    outputVal: st ? st.mixedColor.name : '直线传播',
    mediumVal: '空气 n=1.00',
    phenomenon: st?.satisfied ? '目标达成' : dom.phenomenonBadge.textContent,
  };
}

function buildOpticalReportSummary(rows) {
  if (!rows || rows.length === 0) {
    return '暂未记录光学实验数据，请在实验台上调节参数后点击「＋ 记录光学数据」。';
  }
  const hasTir = rows.some((r) => String(r.phenomenon || '').includes('全反射'));
  const hasLens = rows.some((r) => String(r.mode || '').includes('凸透镜'));
  const hasEye = rows.some((r) => String(r.mode || '').includes('人眼'));
  const hasRefl = rows.some((r) => String(r.phenomenon || '').includes('反射'));

  const findings = [`本次共采集 ${rows.length} 组光学实验数据。`];
  if (hasRefl) findings.push('平面镜反射满足 ∠i = ∠r。');
  if (hasTir) findings.push('已观测到光密→光疏介质中超过临界角 θc 的全反射现象（光纤传输基础）。');
  if (hasLens) findings.push('已测量凸透镜物距 u 与像距 v 的对应关系，验证薄透镜成像规律 1/u + 1/v = 1/f。');
  if (hasEye) findings.push('已探究近视眼配凹透镜、远视眼配凸透镜将焦点重新校正至视网膜的原理。');
  return findings.join(' ');
}

function refreshLiveChart() {
  dom.chartModeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.chartMode === state.chartMode);
  });

  if (state.chartMode === 'lens') {
    const f = state.thinlens.f;
    const u = state.thinlens.u;
    const res = state.thinlens.result || computeThinLensImage(u, f, state.thinlens.objectHeight);
    liveChart.setBounds([0, 42], [0, 52]);
    const curvePts = generateThinLensCurve(f, 40);
    liveChart.setSeriesData('curve', curvePts);
    liveChart.setSeriesData('crit', [{ x: f, y: 0 }, { x: f, y: 52 }]);
    if (res.isReal && Number.isFinite(res.v) && res.v <= 52) {
      liveChart.setSeriesData('live', [{ x: u, y: 0 }, { x: u, y: Number(res.v.toFixed(2)) }]);
    } else {
      liveChart.setSeriesData('live', [{ x: u, y: 0 }]);
    }
    dom.chartLawReadout.textContent = res.isAtFocus
      ? `薄透镜成像：u = f = ${f.toFixed(1)} cm → 平行光出射，无实像（渐近线）`
      : `薄透镜公式 1/u + 1/v = 1/f ｜ 当前 u=${u.toFixed(1)} cm → v=${res.v.toFixed(1)} cm (${res.description})`;
    return;
  }

  // 默认：斯涅尔折射规律曲线 θ₁ (°) vs θ₂ (°)
  const m1 = OPTICAL_MEDIA[state.snell.upperMedium];
  const m2 = OPTICAL_MEDIA[state.snell.lowerMedium];
  const res = state.snell.result || computeSnellRefraction(m1.n, m2.n, state.snell.incidentDeg);
  liveChart.setBounds([0, 90], [0, 90]);

  const snellPts = generateSnellCurve(m1.n, m2.n, 2);
  liveChart.setSeriesData('curve', snellPts);

  if (res.criticalAngleDeg !== null) {
    const crit = Number(res.criticalAngleDeg.toFixed(2));
    liveChart.setSeriesData('crit', [{ x: crit, y: 0 }, { x: crit, y: 90 }]);
  } else {
    liveChart.setSeriesData('crit', [{ x: 0, y: 0 }, { x: 88, y: 88 }]);
  }

  if (res.isTotalInternalReflection) {
    liveChart.setSeriesData('live', [{ x: res.incidentDeg, y: 0 }, { x: res.incidentDeg, y: 90 }]);
  } else {
    liveChart.setSeriesData('live', [{ x: res.incidentDeg, y: 0 }, { x: res.incidentDeg, y: Number(res.refractedDeg.toFixed(2)) }]);
  }

  const critText = res.criticalAngleDeg !== null
    ? `临界角 θc = ${res.criticalAngleDeg.toFixed(1)}°${res.isTotalInternalReflection ? ' ⚡已发生全反射！' : ''}`
    : '光疏→光密：折射角 < 入射角（无全反射）';
  dom.chartLawReadout.textContent = `${m1.name}(n₁=${m1.n.toFixed(2)}) → ${m2.name}(n₂=${m2.n.toFixed(2)}) ｜ ${critText}`;
}

// =========================================================================
// 透明量角器 / 测光探针实时采样 (CanvasProbe)
// =========================================================================
function sampleOpticalProbe(nx, ny) {
  const px = nx * BENCH_WIDTH;
  const py = ny * BENCH_HEIGHT;

  if (state.benchMode === 'snell') {
    const r = state.snell.result || computeSnellRefraction(
      OPTICAL_MEDIA[state.snell.upperMedium].n,
      OPTICAL_MEDIA[state.snell.lowerMedium].n,
      state.snell.incidentDeg,
    );
    const m1 = OPTICAL_MEDIA[state.snell.upperMedium];
    const m2 = OPTICAL_MEDIA[state.snell.lowerMedium];
    const dInterface = Math.hypot(px - SNELL_CX, py - SNELL_CY);
    const inUpper = py <= SNELL_CY;
    const med = inUpper ? m1 : m2;
    const angleFromNormal = Math.abs(Math.atan2(px - SNELL_CX, Math.abs(py - SNELL_CY) + 1e-6) * RAD2DEG);

    if (dInterface <= 32) {
      return {
        valueText: r.isTotalInternalReflection
          ? `θ₁=${r.incidentDeg.toFixed(1)}° · 全反射!`
          : `θ₁=${r.incidentDeg.toFixed(1)}° → θ₂=${r.refractedDeg.toFixed(1)}°`,
        subText: `n₁=${m1.n.toFixed(2)} / n₂=${m2.n.toFixed(2)} · 反射率 ${Math.round(r.reflectance * 100)}%`,
        accent: r.isTotalInternalReflection ? '#fbbf24' : '#34d399',
      };
    }

    // 检查是否落在入射/反射/折射光线上
    const rayIntensity = inUpper
      ? (px <= SNELL_CX ? '入射光强 100%' : `反射光强 ${Math.round(r.reflectance * 100)}%`)
      : (r.isTotalInternalReflection ? '透射光强 0% (全反射)' : `折射光强 ${Math.round(r.transmittance * 100)}%`);
    return {
      valueText: `法线夹角 ${angleFromNormal.toFixed(1)}°`,
      subText: `${med.name} n=${med.n.toFixed(2)} · ${rayIntensity}`,
      accent: med.accent,
    };
  }

  if (state.benchMode === 'thinlens') {
    const r = state.thinlens.result || computeThinLensImage(state.thinlens.u, state.thinlens.f, state.thinlens.objectHeight);
    const xCm = (px - LENS_CENTER_X) / LENS_PX_PER_CM;
    const yCm = (LENS_AXIS_Y - py) / LENS_PX_PER_CM;
    const nearLeftF = Math.abs(xCm + r.f) < 1.3 && Math.abs(yCm) < 1.5;
    const nearRightF = Math.abs(xCm - r.f) < 1.3 && Math.abs(yCm) < 1.5;
    const nearLens = Math.abs(xCm) < 1.4 && Math.abs(yCm) < 7;

    if (nearLeftF || nearRightF) {
      return {
        valueText: `焦点 F (${xCm >= 0 ? '+' : ''}${xCm.toFixed(1)} cm)`,
        subText: `焦距 f=${r.f.toFixed(1)} cm · 光轴偏差 ${yCm.toFixed(1)} cm`,
        accent: '#fbbf24',
      };
    }
    if (nearLens) {
      return {
        valueText: `凸透镜光心 (f=${r.f.toFixed(1)} cm)`,
        subText: `光学玻璃 n=1.52 · 距光轴 ${Math.abs(yCm).toFixed(1)} cm`,
        accent: '#38bdf8',
      };
    }
    const side = xCm < 0 ? `物侧 ${Math.abs(xCm).toFixed(1)} cm` : `像侧 +${xCm.toFixed(1)} cm`;
    return {
      valueText: side,
      subText: `距主光轴 ${yCm >= 0 ? '+' : ''}${yCm.toFixed(1)} cm · 空气 n=1.00`,
      accent: '#34d399',
    };
  }

  if (state.benchMode === 'eye') {
    const r = state.eye.result || computeEyeOptics(state.eye);
    const mmFromLens = (px - EYE_LENS_X) / EYE_MM_TO_PX;
    const distToRetinaMm = mmFromLens - EYE_RETINA_MM;
    let mediumText = '空气 n=1.00';
    if (Math.abs(px - EYE_GLASSES_X) < 16 && r.lensType !== 'none') {
      mediumText = `镜片玻璃 n=1.52 (${r.glassesDiopter > 0 ? '+' : ''}${r.glassesDiopter}D)`;
    } else if (Math.abs(px - EYE_LENS_X) < 18) {
      mediumText = '晶状体 n=1.40';
    } else if (px > EYE_LENS_X + 18 && px < EYE_RETINA_X) {
      mediumText = '玻璃体 n=1.34';
    } else if (Math.abs(px - EYE_RETINA_X) <= 14) {
      mediumText = `视网膜 · 清晰度 ${r.clarityPct}%`;
    }
    return {
      valueText: `距视网膜 ${distToRetinaMm >= 0 ? '+' : ''}${distToRetinaMm.toFixed(1)} mm`,
      subText: `${mediumText} · f=${r.focalLengthMm.toFixed(1)} mm`,
      accent: r.focused ? '#34d399' : '#fbbf24',
    };
  }

  // 经典光线追踪模式：优先吸附检测反射点、焦点、透镜或最近光束
  const trace = state.lastTrace;
  if (trace) {
    // 1. 吸附平面镜反射点
    for (const ev of trace.interactions) {
      if (ev.type === 'reflection' && Math.hypot(px - ev.x, py - ev.y) <= 28) {
        return {
          valueText: `反射 ∠i=${ev.incidenceDeg.toFixed(1)}° ∠r=${ev.reflectionDeg.toFixed(1)}°`,
          subText: '平面镜 · 空气 n=1.00 · 光强 100%',
          accent: '#fbbf24',
        };
      }
      if (ev.type === 'refraction' && ev.focalPoint && Math.hypot(px - ev.focalPoint.x, py - ev.focalPoint.y) <= 24) {
        const lensEl = [...state.fixedElements, ...state.elements].find((e) => e.id === ev.elementId);
        const fCm = ((lensEl?.focalLength || 140) / 10).toFixed(1);
        return {
          valueText: ev.subtype === 'convexLens' ? `实焦点 F (f=${fCm}cm)` : `虚焦点 F' (f=${fCm}cm)`,
          subText: '光线经透镜折射会聚/发散基准点',
          accent: '#38bdf8',
        };
      }
    }

    // 2. 检测是否在某条光束段附近
    let bestSeg = null;
    let bestDist = Infinity;
    for (const seg of trace.segments) {
      const d = distPointToSegment(px, py, seg.x1, seg.y1, seg.x2, seg.y2);
      if (d < bestDist) {
        bestDist = d;
        bestSeg = seg;
      }
    }
    if (bestSeg && bestDist <= 18) {
      const beamAngle = normalizeAngle(Math.atan2(bestSeg.y2 - bestSeg.y1, bestSeg.x2 - bestSeg.x1) * RAD2DEG);
      const colorName = COLOR_INFO[bestSeg.colorKey]?.name || '色光';
      const medText = bestSeg.isInternal ? '三棱镜玻璃 n≈1.35' : '空气 n=1.00';
      return {
        valueText: `光束角 ${beamAngle.toFixed(1)}° · ${colorName}`,
        subText: `${medText} · 相对光强 100%`,
        accent: bestSeg.hex || '#38bdf8',
      };
    }
  }

  const axisOffsetCm = ((BENCH_HEIGHT / 2 - py) / 10).toFixed(1);
  return {
    valueText: `坐标 (${(px / 10).toFixed(1)}, ${(py / 10).toFixed(1)}) cm`,
    subText: `距中轴 ${axisOffsetCm} cm · 空气 n=1.00 · 光强 0%`,
    accent: '#94a3b8',
  };
}

// =========================================================================
// 顶部导航条与模式切换
// =========================================================================
function renderChapterStrip() {
  dom.chapterStrip.innerHTML = '';
  for (const chap of CHAPTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chap-btn' + (!state.isSandbox && state.currentChapter === chap.id ? ' active' : '');
    btn.style.setProperty('--cc', chap.color);
    btn.textContent = `${chap.icon} ${chap.name}`;
    btn.addEventListener('click', () => {
      sound.playClick();
      const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
      if (firstIdx >= 0) loadLevel(firstIdx, true);
    });
    dom.chapterStrip.appendChild(btn);
  }

  const isProActive = state.isSandbox && state.benchMode !== 'raytrace';
  const isClassicSandbox = state.isSandbox && state.benchMode === 'raytrace';

  const sbBtn = document.createElement('button');
  sbBtn.type = 'button';
  sbBtn.className = 'chap-btn sandbox-tab' + (isClassicSandbox ? ' active' : '');
  sbBtn.textContent = '🧪 自由实验台';
  sbBtn.addEventListener('click', () => {
    sound.playClick();
    const idx = state.sandboxPresetIndex < 4 ? state.sandboxPresetIndex : 0;
    loadSandbox(idx, true);
  });
  dom.chapterStrip.appendChild(sbBtn);

  const proBtn = document.createElement('button');
  proBtn.type = 'button';
  proBtn.className = 'chap-btn pro-tab' + (isProActive ? ' active' : '');
  proBtn.textContent = '🔬 进阶光学实验台';
  proBtn.addEventListener('click', () => {
    sound.playClick();
    const firstProIdx = PRO_BENCHES[0]?.presetIndex ?? 4;
    loadSandbox(isProActive ? state.sandboxPresetIndex : firstProIdx, false);
  });
  dom.chapterStrip.appendChild(proBtn);
}

function renderLevelStrip() {
  dom.levelStrip.innerHTML = '';
  if (state.isSandbox) {
    SANDBOX_MODE.presets.forEach((preset, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sandbox-preset-btn'
        + (preset.isProBench ? ' pro-pill' : '')
        + (idx === state.sandboxPresetIndex ? ' active' : '');
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        sound.playClick();
        loadSandbox(idx, false);
      });
      dom.levelStrip.appendChild(btn);
    });
    return;
  }

  const chapLevels = LEVELS.filter((lv) => lv.chapter === state.currentChapter);
  for (const lv of chapLevels) {
    const idx = LEVELS.findIndex((item) => item.id === lv.id);
    const stars = state.progress[lv.id] || 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lv-pill' + (idx === state.currentLevelIndex ? ' active' : '');
    btn.innerHTML = `
      <span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span>
      <span class="lv-stars">${stars ? '⭐'.repeat(stars) : '☆☆☆'}</span>
    `;
    btn.addEventListener('click', () => {
      sound.playClick();
      loadLevel(idx, false);
    });
    dom.levelStrip.appendChild(btn);
  }
}

function syncGuidePanel() {
  const activePreset = state.isSandbox ? SANDBOX_MODE.presets[state.sandboxPresetIndex] : null;
  dom.proBenchCards.querySelectorAll('.pro-bench-card').forEach((card) => {
    const isAct = Boolean(activePreset && card.dataset.launchBench === activePreset.id);
    card.classList.toggle('active', isAct);
  });

  if (activePreset && activePreset.scienceCard) {
    dom.guideTitle.textContent = activePreset.scienceCard.title;
    dom.guideBody.textContent = activePreset.scienceCard.body;
    dom.guideFormula.textContent = activePreset.scienceCard.formula;
    return;
  }

  if (!state.isSandbox) {
    const lv = LEVELS[state.currentLevelIndex];
    if (lv?.scienceCard) {
      dom.guideTitle.textContent = lv.scienceCard.title;
      dom.guideBody.textContent = lv.scienceCard.body;
      dom.guideFormula.textContent = lv.scienceCard.formula;
      return;
    }
  }

  dom.guideTitle.textContent = '几何光学与色彩四大核心规律';
  dom.guideBody.textContent = '平面镜改变光路属于“光的反射”（入射角等于反射角）；透明透镜、水、玻璃、钻石与三棱镜改变光路属于“光的折射”；白光经三棱镜发生色散；红绿蓝三原色遵循加色混合规律。';
  dom.guideFormula.textContent = '反射：∠i = ∠r ｜ 折射：n₁·sinθ₁ = n₂·sinθ₂ ｜ 成像：1/u + 1/v = 1/f';
}

function syncPanelVisibility() {
  const mode = state.benchMode;
  dom.raytraceStack.hidden = mode !== 'raytrace';
  dom.ctrlSnell.hidden = mode !== 'snell';
  dom.ctrlThinLens.hidden = mode !== 'thinlens';
  dom.ctrlEye.hidden = mode !== 'eye';

  dom.submitBtn.hidden = state.isSandbox;
  dom.hintBtn.hidden = state.isSandbox;
  dom.helperRow.classList.toggle('single', state.isSandbox);

  if (mode === 'snell') {
    dom.panelTitle.textContent = '🌊 斯涅尔折射与全反射操控台';
    dom.shortcutTip.textContent = '画布拖动激光器 · ←/→ 调入射角';
  } else if (mode === 'thinlens') {
    dom.panelTitle.textContent = '🕯️ 凸透镜成像光具座操控台';
    dom.shortcutTip.textContent = '画布拖动蜡烛/光屏 · ←/→ 调物距 u';
  } else if (mode === 'eye') {
    dom.panelTitle.textContent = '👁️ 近视与远视矫正操控台';
    dom.shortcutTip.textContent = '点击镜架槽换镜片 · ←/→ 调度数 D';
  } else {
    dom.panelTitle.textContent = '🎛️ 光学操控台';
    dom.shortcutTip.textContent = '←/→ 旋转 · WASD 移动 · Tab 切换 · Enter 验证';
  }
}

// =========================================================================
// 经典光线追踪控件渲染与计算
// =========================================================================
function renderPieceList() {
  dom.pieceList.innerHTML = '';
  if (state.elements.length === 0) {
    dom.selectedPieceTag.textContent = '无元件';
    const empty = document.createElement('span');
    empty.className = 'shortcut-tip';
    empty.textContent = '点击下方器材箱添加光学元件';
    dom.pieceList.appendChild(empty);
    return;
  }

  const sel = getSelectedElement();
  dom.selectedPieceTag.textContent = sel ? `${getElementIcon(sel)} ${sel.label || sel.id}` : '未选中';

  for (const el of state.elements) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'piece-chip' + (el.id === state.selectedId ? ' active' : '');
    btn.textContent = `${getElementIcon(el)} ${el.label || el.id}`;
    btn.addEventListener('click', () => {
      sound.playClick();
      selectElement(el.id);
    });
    dom.pieceList.appendChild(btn);
  }
}

function syncTransformControls() {
  const sel = getSelectedElement();
  if (!sel) {
    dom.ctrlTransform.hidden = true;
    return;
  }
  dom.ctrlTransform.hidden = false;
  dom.selectedPieceTag.textContent = `${getElementIcon(sel)} ${sel.label || sel.id}`;

  const canRotate = Boolean(sel.rotatable);
  dom.angleBlock.hidden = !canRotate;
  if (canRotate) {
    const deg = Math.round(normalizeAngle(sel.angleDeg ?? 0));
    dom.angleVal.textContent = `${deg}°`;
    dom.angleSlider.value = String(deg);
  }
}

function renderChoices(level) {
  if (!level.choices || level.choices.length === 0 || state.isSandbox) {
    dom.ctrlChoice.hidden = true;
    dom.choiceList.innerHTML = '';
    return;
  }
  dom.ctrlChoice.hidden = false;
  dom.choiceList.innerHTML = '';

  for (const ch of level.choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-btn' + (state.selectedChoice === ch.id ? ' active' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.selectedChoice === ch.id));
    btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
    btn.addEventListener('click', () => {
      sound.playClick();
      state.selectedChoice = ch.id;
      renderChoices(level);
    });
    dom.choiceList.appendChild(btn);
  }
}

function renderSandboxControls() {
  const showRaySandbox = state.isSandbox && state.benchMode === 'raytrace';
  dom.ctrlSandbox.hidden = !showRaySandbox;
  if (!showRaySandbox) return;

  const primary = state.sources[0];
  if (primary) {
    const isParallel = (primary.beamCount || 1) > 1;
    dom.sbBeamToggle.textContent = isParallel ? '⚡ 切单激光' : '⚡ 切5束平行光';
    dom.sbColorStrip.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.srcColor === primary.color);
    });
  }
}

function updateLiveTelemetry(trace) {
  const { reflectionCount, refractionCount, dispersionCount, filterCount } = trace.stats;
  const tags = [];
  if (reflectionCount > 0) tags.push(`🪞 反射 ${reflectionCount}`);
  if (dispersionCount > 0) tags.push('🌈 折射色散');
  else if (refractionCount > 0) tags.push(`🔍 折射 ${refractionCount}`);
  if (filterCount > 0) tags.push(`🎨 滤色 ${filterCount}`);
  dom.phenomenonBadge.textContent = tags.length > 0 ? tags.join(' · ') : '📏 光沿直线传播';

  const sensors = state.sensors;
  let metCount = 0;
  for (const s of sensors) {
    if (trace.sensorStates[s.id]?.satisfied) metCount += 1;
  }
  dom.targetBadge.textContent = `🎯 目标 ${metCount} / ${sensors.length}`;
  dom.targetBadge.classList.toggle('ok', sensors.length > 0 && metCount === sensors.length);

  dom.targetCards.innerHTML = '';
  let formulaBanner = '等待光束命中';

  for (const s of sensors) {
    const st = trace.sensorStates[s.id];
    if (!st) continue;
    const row = document.createElement('div');
    row.className = 'target-row' + (st.satisfied ? ' met' : '');

    const targetInfo = COLOR_INFO[s.requiredColor] || COLOR_INFO.white;
    const curInfo = st.mixedColor;

    if (s.kind === 'spectrum') {
      const dotsHtml = SPECTRUM_COLORS.map((c) => {
        const lit = st.hitSpectrumColors.has(c.key);
        return `<span class="spec-dot${lit ? ' lit' : ''}" style="background:${c.hex};color:${c.hex}" title="${c.name}"></span>`;
      }).join('');
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '🌈'} ${s.label}</span>
        <span class="spec-dots">${dotsHtml}</span>
        <span class="swatch-pair">${st.spectrumCount}/7 色</span>
      `;
      formulaBanner = st.spectrumCount > 0 ? `已捕获 ${st.spectrumCount} / 7 色光谱` : '白光经三棱镜色散';
    } else if (s.kind === 'sunflower') {
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '🌻' : '🌱'} ${s.label}</span>
        <span class="swatch-pair">聚焦光线 ${st.lensHitCount} / ${s.minRays || 3} 束</span>
      `;
      formulaBanner = st.lensHitCount >= (s.minRays || 3) ? '凸透镜实焦点已聚焦！' : `需会聚 ≥ ${s.minRays || 3} 束光`;
    } else if (s.kind === 'screen') {
      const [r, g, b] = st.receivedRGB;
      const rgbHtml = `
        <span class="rgb-dots">
          <span class="rgb-dot${r ? ' on-r' : ''}">R</span>
          <span class="rgb-dot${g ? ' on-g' : ''}">G</span>
          <span class="rgb-dot${b ? ' on-b' : ''}">B</span>
        </span>
      `;
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '🎯'} ${s.label}</span>
        ${rgbHtml}
        <span class="swatch-pair">
          <span class="color-swatch" style="background:${curInfo.hex}"></span>
          <span>${curInfo.name}</span>
        </span>
      `;
      if (st.hitCount > 0) formulaBanner = curInfo.formula;
    } else {
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '💎'} ${s.label}</span>
        <span class="swatch-pair">
          <span>目标</span>
          <span class="color-swatch" style="background:${targetInfo.hex}"></span>
          <span>当前：${curInfo.name}</span>
        </span>
      `;
      if (st.hitCount > 0) formulaBanner = `${curInfo.name}已照亮`;
    }
    dom.targetCards.appendChild(row);
  }
  dom.mixFormulaVal.textContent = formulaBanner;
}

function recomputeAndSync(triggerCues = true) {
  if (state.benchMode === 'snell') {
    recomputeSnell(triggerCues);
    return;
  }
  if (state.benchMode === 'thinlens') {
    recomputeThinLens(triggerCues);
    return;
  }
  if (state.benchMode === 'eye') {
    recomputeEyeOptics(triggerCues);
    return;
  }

  const allElements = [...state.fixedElements, ...state.elements];
  const trace = traceOptics({
    sources: state.sources,
    walls: state.walls,
    sensors: state.sensors,
    elements: allElements,
  });
  state.lastTrace = trace;
  updateLiveTelemetry(trace);

  if (state.isSandbox && trace.interactions.some((ev) => ev.type === 'filter' && ev.blocked)) {
    predictGate.reveal('none');
  }

  if (triggerCues) {
    for (const s of state.sensors) {
      const wasOk = Boolean(state.prevSatisfiedMap[s.id]);
      const nowOk = Boolean(trace.sensorStates[s.id]?.satisfied);
      if (nowOk && !wasOk) {
        sound.playBeamLock();
        spawnSparkles(s.x, s.y, COLOR_INFO[s.requiredColor]?.hex || '#facc15', 14);
      }
      state.prevSatisfiedMap[s.id] = nowOk;
    }
    if (trace.stats.dispersionCount > 0 && state.prevDispersionCount === 0) {
      sound.playPrismShimmer();
    }
    state.prevDispersionCount = trace.stats.dispersionCount;
  } else {
    state.prevSatisfiedMap = {};
    for (const s of state.sensors) {
      state.prevSatisfiedMap[s.id] = Boolean(trace.sensorStates[s.id]?.satisfied);
    }
    state.prevDispersionCount = trace.stats.dispersionCount;
  }

  opticalProbe.refresh();
}

// =========================================================================
// 三大进阶光学实验台实时解算与控件同步
// =========================================================================
function recomputeSnell(triggerCues = true) {
  const m1 = OPTICAL_MEDIA[state.snell.upperMedium] || OPTICAL_MEDIA.air;
  const m2 = OPTICAL_MEDIA[state.snell.lowerMedium] || OPTICAL_MEDIA.water;
  const res = computeSnellRefraction(m1.n, m2.n, state.snell.incidentDeg);
  state.snell.result = res;

  dom.snellN1Val.textContent = `${m1.name} n=${m1.n.toFixed(2)}`;
  dom.snellN2Val.textContent = `${m2.name} n=${m2.n.toFixed(2)}`;
  dom.snellN1Group.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.snellN1 === m1.key);
  });
  dom.snellN2Group.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.snellN2 === m2.key);
  });

  dom.snellAngleVal.textContent = `${res.incidentDeg.toFixed(1)}°`;
  dom.snellAngleSlider.value = String(res.incidentDeg);

  dom.snellTeleTheta2.textContent = res.isTotalInternalReflection
    ? '无折射 (全反射)'
    : `${res.refractedDeg.toFixed(1)}°`;
  dom.snellTeleCrit.textContent = res.criticalAngleDeg !== null
    ? `${res.criticalAngleDeg.toFixed(1)}°`
    : '无 (光疏→光密)';
  dom.snellTeleEnergy.textContent = `R ${Math.round(res.reflectance * 100)}% / T ${Math.round(res.transmittance * 100)}%`;
  dom.snellTeleStatus.textContent = res.phenomenon;

  dom.phenomenonBadge.textContent = res.isTotalInternalReflection
    ? `⚡ 全反射！(θ₁ ≥ θc ${res.criticalAngleDeg.toFixed(1)}°)`
    : `🌊 ${res.phenomenon} (θ₂=${res.refractedDeg.toFixed(1)}°)`;
  dom.targetBadge.textContent = `n₁=${m1.n.toFixed(2)} → n₂=${m2.n.toFixed(2)}`;
  dom.targetBadge.classList.toggle('ok', res.isTotalInternalReflection);

  if (res.isTotalInternalReflection) {
    predictGate.reveal('tir');
    if (triggerCues && !state.snell.tirCuePlayed) {
      state.snell.tirCuePlayed = true;
      sound.playBeamLock();
      spawnSparkles(SNELL_CX, SNELL_CY, '#fbbf24', 18);
      setFeedback(`⚡ 全反射奇观触发！光从${m1.name}(n=${m1.n.toFixed(2)})射向${m2.name}(n=${m2.n.toFixed(2)})，入射角 ${res.incidentDeg.toFixed(1)}° ≥ 临界角 ${res.criticalAngleDeg.toFixed(1)}°，光线 100% 反射！`, 'ok');
    }
  } else {
    state.snell.tirCuePlayed = false;
  }

  refreshLiveChart();
  opticalProbe.refresh();
}

function recomputeThinLens(triggerCues = true) {
  const res = computeThinLensImage(state.thinlens.u, state.thinlens.f, state.thinlens.objectHeight);
  state.thinlens.result = res;

  dom.lensUVal.textContent = `${res.u.toFixed(1)} cm`;
  dom.lensUSlider.value = String(res.u);
  dom.lensFVal.textContent = `${res.f.toFixed(1)} cm`;
  dom.lensFSlider.value = String(res.f);
  dom.lensScreenVal.textContent = `${state.thinlens.screenPos.toFixed(1)} cm`;
  dom.lensScreenSlider.value = String(state.thinlens.screenPos);

  dom.lensTeleV.textContent = res.isAtFocus ? '∞ (平行光)' : `${res.v.toFixed(1)} cm`;
  dom.lensTeleM.textContent = res.isAtFocus ? '∞' : `${res.absMagnification.toFixed(2)}×`;
  dom.lensTeleType.textContent = res.description;
  dom.lensTeleApp.textContent = res.application;

  dom.lensFormulaLine.textContent = res.isAtFocus
    ? `u = f = ${res.f.toFixed(1)} cm → 1/u = 1/f，出射光线互相平行不成像`
    : `1/${res.u.toFixed(1)} + 1/(${res.v.toFixed(1)}) = ${(res.formulaCheck.sum).toFixed(4)} = 1/${res.f.toFixed(1)} (${res.formulaCheck.invF.toFixed(4)})`;

  const screenMatch = res.isReal && Math.abs(state.thinlens.screenPos - res.v) <= 1.25;
  dom.phenomenonBadge.textContent = `🕯️ ${res.regime} · ${res.description}`;
  dom.targetBadge.textContent = res.isReal
    ? (screenMatch ? '✅ 光屏清晰成实像' : `📺 光屏偏差 ${(state.thinlens.screenPos - res.v).toFixed(1)}cm`)
    : (res.isAtFocus ? '🔦 平行光出射' : '🔍 放大镜正立虚像');
  dom.targetBadge.classList.toggle('ok', screenMatch || res.regime === 'u<f');

  if (res.regime === 'u<f') {
    predictGate.reveal('virtual');
  }
  if (triggerCues && screenMatch && !state.thinlens.focusCuePlayed) {
    state.thinlens.focusCuePlayed = true;
    sound.playBeamLock();
    const sx = clamp(LENS_CENTER_X + state.thinlens.screenPos * LENS_PX_PER_CM, LENS_CENTER_X + 20, BENCH_WIDTH - 24);
    spawnSparkles(sx, LENS_AXIS_Y, '#34d399', 14);
  } else if (!screenMatch) {
    state.thinlens.focusCuePlayed = false;
  }

  refreshLiveChart();
  opticalProbe.refresh();
}

function recomputeEyeOptics(triggerCues = true) {
  const res = computeEyeOptics({
    eyeType: state.eye.eyeType,
    lensType: state.eye.lensType,
    lensDiopter: state.eye.lensDiopter,
    objectMode: state.eye.objectMode,
  });
  state.eye.result = res;

  dom.eyeTypeVal.textContent = res.eyeName;
  dom.eyeTypeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.eyeType === res.eyeType);
  });

  const lensNames = { none: '未戴眼镜', concave: '凹透镜 (发散)', convex: '凸透镜 (会聚)' };
  dom.eyeLensVal.textContent = lensNames[res.lensType] || '未戴眼镜';
  dom.eyeLensGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.eyeLens === res.lensType);
  });

  dom.eyeObjGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.eyeObj === res.objectMode);
  });

  dom.eyeDiopterVal.textContent = res.lensType === 'none'
    ? '0.0 D'
    : `${res.glassesDiopter > 0 ? '+' : ''}${res.glassesDiopter.toFixed(1)} D`;
  dom.eyeDiopterSlider.value = String(state.eye.lensDiopter);
  dom.eyeDiopterSlider.disabled = res.lensType === 'none';

  dom.eyeTeleErr.textContent = `${res.focusErrorMm >= 0 ? '+' : ''}${res.focusErrorMm.toFixed(2)} mm`;
  dom.eyeTeleClarity.textContent = `${res.clarityPct}%`;
  dom.eyeTelePower.textContent = `${res.totalPowerD.toFixed(1)} D`;
  dom.eyeTeleF.textContent = `${res.focalLengthMm.toFixed(2)} mm`;

  dom.phenomenonBadge.textContent = `👁️ ${res.eyeName} · ${res.focusLabel}`;
  dom.targetBadge.textContent = res.focused ? '✅ 清晰成像于视网膜' : `🔎 清晰度 ${res.clarityPct}%`;
  dom.targetBadge.classList.toggle('ok', res.focused);

  if (res.focused && res.eyeType === 'myopia' && res.lensType === 'concave') {
    predictGate.reveal('concave');
  }

  if (triggerCues && res.focused && res.eyeType !== 'normal' && !state.eye.focusCuePlayed) {
    state.eye.focusCuePlayed = true;
    sound.playBeamLock();
    spawnSparkles(EYE_RETINA_X, EYE_AXIS_Y, '#34d399', 18);
    setFeedback(`✅ 矫正成功！${res.statusText}`, 'ok');
  } else if (!res.focused) {
    state.eye.focusCuePlayed = false;
  }

  opticalProbe.refresh();
}

// =========================================================================
// 粒子特效与元件操控
// =========================================================================
function spawnSparkles(x, y, hex = '#fde047', count = 14) {
  if (reducedMotionQuery && reducedMotionQuery.matches) return;
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const spd = 1.1 + Math.random() * 2.2;
    state.sparkles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 1,
      hex,
      size: 2 + Math.random() * 2.5,
    });
  }
}

function selectElement(id) {
  state.selectedId = id;
  renderPieceList();
  syncTransformControls();
}

function selectNextPiece(dir = 1) {
  if (state.elements.length === 0) return;
  const idx = state.elements.findIndex((el) => el.id === state.selectedId);
  const next = idx < 0 ? 0 : (idx + dir + state.elements.length) % state.elements.length;
  selectElement(state.elements[next].id);
  sound.playClick();
}

function rotateSelected(deltaDeg) {
  const sel = getSelectedElement();
  if (!sel || !sel.rotatable) return;
  sel.angleDeg = Math.round(normalizeAngle((sel.angleDeg ?? 0) + deltaDeg));
  playMoveAudio(sel);
  syncTransformControls();
  recomputeAndSync(true);
}

function setSelectedAngle(deg) {
  const sel = getSelectedElement();
  if (!sel || !sel.rotatable) return;
  sel.angleDeg = Math.round(normalizeAngle(deg));
  playMoveAudio(sel);
  syncTransformControls();
  recomputeAndSync(true);
}

function moveSelected(dx, dy) {
  const sel = getSelectedElement();
  if (!sel || !sel.movable) return;
  sel.x = clamp(Math.round(sel.x + dx), 36, BENCH_WIDTH - 36);
  sel.y = clamp(Math.round(sel.y + dy), 32, BENCH_HEIGHT - 32);
  playMoveAudio(sel);
  recomputeAndSync(true);
}

function playMoveAudio(el) {
  const now = Date.now();
  if (now - state.lastTickSoundAt < 90) return;
  state.lastTickSoundAt = now;
  if (el?.type === 'mirror') sound.playMirrorClick();
  else sound.playLensChime();
}

// =========================================================================
// 关卡与实验台加载
// =========================================================================
function loadLevel(index, speakIntro = false) {
  state.isSandbox = false;
  state.benchMode = 'raytrace';
  state.chartMode = 'snell';
  state.currentLevelIndex = clamp(index, 0, LEVELS.length - 1);
  const level = LEVELS[state.currentLevelIndex];
  state.currentChapter = level.chapter;
  state.wrongAttempts = 0;
  state.hintsUsed = 0;
  state.solvedCurrent = false;
  clearGhostSnapshot();

  state.sources = deepClone(level.sources || []);
  state.walls = deepClone(level.walls || []);
  state.sensors = deepClone(level.sensors || []);
  state.fixedElements = deepClone(level.fixedElements || []);
  state.elements = deepClone(level.initialState.elements || []);
  state.selectedChoice = level.initialState.selectedChoice || '';
  state.selectedId = state.elements[0]?.id || null;

  dom.questionText.textContent = level.question;
  dom.levelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
  dom.levelTag.classList.remove('sandbox');
  dom.scienceCard.hidden = true;

  state.showProtractor = level.chapter !== 3;
  dom.protractorBtn.classList.toggle('active', state.showProtractor);
  dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));

  const poe = LEVEL_PREDICTIONS[level.id];
  if (poe) predictGate.setQuestion(poe);

  renderChapterStrip();
  renderLevelStrip();
  syncPanelVisibility();
  renderPieceList();
  syncTransformControls();
  renderChoices(level);
  renderSandboxControls();
  syncGuidePanel();
  recomputeAndSync(false);
  refreshLiveChart();

  setFeedback('拖动光学元件位置或转动旋转手柄，点击下方“验证实验结果”检验你的光路！');

  if (speakIntro) {
    sound.speak(`chapter_${level.chapter}`);
  }
}

function loadSandbox(presetIndex = 0, speakIntro = false) {
  state.isSandbox = true;
  state.sandboxPresetIndex = clamp(presetIndex, 0, SANDBOX_MODE.presets.length - 1);
  const preset = SANDBOX_MODE.presets[state.sandboxPresetIndex];
  state.benchMode = preset.benchMode || 'raytrace';
  state.wrongAttempts = 0;
  state.hintsUsed = 0;
  state.solvedCurrent = false;
  clearGhostSnapshot();

  if (state.benchMode === 'snell') {
    const cfg = preset.benchConfig || {};
    state.snell = {
      upperMedium: cfg.upperMedium || 'air',
      lowerMedium: cfg.lowerMedium || 'water',
      incidentDeg: cfg.incidentDeg ?? 40,
      laserColor: cfg.laserColor || 'cyan',
      result: null,
      tirCuePlayed: false,
    };
    state.chartMode = 'snell';
  } else if (state.benchMode === 'thinlens') {
    const cfg = preset.benchConfig || {};
    state.thinlens = {
      u: cfg.u ?? 24,
      f: cfg.f ?? 10,
      objectHeight: cfg.objectHeight ?? 4,
      screenPos: cfg.screenPos ?? 17,
      showPrincipalRays: cfg.showPrincipalRays !== false,
      result: null,
      focusCuePlayed: false,
    };
    state.chartMode = 'lens';
  } else if (state.benchMode === 'eye') {
    const cfg = preset.benchConfig || {};
    state.eye = {
      eyeType: cfg.eyeType || 'myopia',
      lensType: cfg.lensType || 'none',
      lensDiopter: cfg.lensDiopter ?? 4.0,
      objectMode: cfg.objectMode || 'far',
      result: null,
      focusCuePlayed: false,
    };
    state.chartMode = 'snell';
  } else {
    state.sources = deepClone(preset.state.sources || []);
    state.walls = deepClone(preset.state.walls || []);
    state.sensors = deepClone(preset.state.sensors || []);
    state.fixedElements = [];
    state.elements = deepClone(preset.state.elements || []);
    state.selectedChoice = '';
    state.selectedId = state.elements[0]?.id || null;
    state.chartMode = 'snell';
  }

  if (typeof preset.showProtractor === 'boolean') {
    state.showProtractor = preset.showProtractor;
    dom.protractorBtn.classList.toggle('active', state.showProtractor);
    dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));
  }

  dom.questionText.textContent = preset.question || SANDBOX_MODE.question;
  dom.levelTag.textContent = preset.isProBench ? `🔬 ${preset.label}` : '🧪 自由实验台';
  dom.levelTag.classList.add('sandbox');
  dom.scienceCard.hidden = true;

  const poe = BENCH_PREDICTIONS[state.benchMode] || BENCH_PREDICTIONS.raytrace;
  predictGate.setQuestion(poe);

  renderChapterStrip();
  renderLevelStrip();
  syncPanelVisibility();
  if (state.benchMode === 'raytrace') {
    renderPieceList();
    syncTransformControls();
    renderChoices(SANDBOX_MODE);
  }
  renderSandboxControls();
  syncGuidePanel();
  recomputeAndSync(false);
  refreshLiveChart();

  setFeedback(preset.tip || '自由添加、移动或旋转光学元件，尽情做光学实验吧！', 'ok');
  if (speakIntro) {
    sound.speak('sandbox');
  }
}

function addSandboxElement(kind) {
  if (!state.isSandbox || state.benchMode !== 'raytrace') return;
  if (state.elements.length >= 10) {
    setFeedback('实验台最多同时摆放 10 个光学元件，先删掉一个再添加吧！', 'warn');
    return;
  }
  const n = state.sandboxSeq++;
  const offsetX = 240 + ((n * 37) % 180);
  const offsetY = 120 + ((n * 43) % 140);
  let item = null;

  if (kind === 'mirror') {
    item = { id: `sb_add_${n}`, type: 'mirror', x: offsetX, y: offsetY, angleDeg: 45, length: 76, movable: true, rotatable: true, label: `平面镜 ${n}` };
  } else if (kind === 'convexLens') {
    item = { id: `sb_add_${n}`, type: 'convexLens', x: offsetX, y: offsetY, angleDeg: 90, height: 114, focalLength: 145, movable: true, rotatable: true, label: `凸透镜 ${n}` };
  } else if (kind === 'concaveLens') {
    item = { id: `sb_add_${n}`, type: 'concaveLens', x: offsetX, y: offsetY, angleDeg: 90, height: 110, focalLength: 105, movable: true, rotatable: true, label: `凹透镜 ${n}` };
  } else if (kind === 'prism') {
    item = { id: `sb_add_${n}`, type: 'prism', x: offsetX, y: offsetY, angleDeg: 0, radius: 42, movable: true, rotatable: true, label: `三棱镜 ${n}` };
  } else if (kind.startsWith('filter-')) {
    const c = kind.split('-')[1];
    const cName = c === 'red' ? '红' : c === 'green' ? '绿' : '蓝';
    item = { id: `sb_add_${n}`, type: 'filter', filterColor: c, x: offsetX, y: offsetY, angleDeg: 90, length: 74, movable: true, rotatable: true, label: `${cName}滤色片` };
  }
  if (!item) return;

  state.elements.push(item);
  sound.playLensChime();
  selectElement(item.id);
  recomputeAndSync(true);
}

function deleteSelectedSandboxElement() {
  if (!state.isSandbox || state.benchMode !== 'raytrace' || !state.selectedId) return;
  const idx = state.elements.findIndex((el) => el.id === state.selectedId);
  if (idx < 0) return;
  state.elements.splice(idx, 1);
  state.selectedId = state.elements[0]?.id || null;
  sound.playClick();
  renderPieceList();
  syncTransformControls();
  recomputeAndSync(false);
}

function handleValidate() {
  if (state.isSandbox) return;
  const level = LEVELS[state.currentLevelIndex];
  const res = evaluateMission({
    elements: state.elements,
    selectedChoice: state.selectedChoice,
  }, level);

  if (!res.passed) {
    state.wrongAttempts += 1;
    sound.playWrong();
    setFeedback(res.feedback, 'err');
    sound.speak('wrong');
    return;
  }

  state.solvedCurrent = true;
  const stars = calculateStars(state.wrongAttempts, state.hintsUsed);
  const prev = state.progress[level.id] || 0;
  if (stars > prev) {
    state.progress[level.id] = stars;
    saveProgress();
  }
  updateTotalStars();
  renderLevelStrip();

  const poe = LEVEL_PREDICTIONS[level.id];
  if (poe) predictGate.reveal(poe.correctId, poe.explain);

  sound.playWin();
  for (const s of state.sensors) {
    spawnSparkles(s.x, s.y, '#fde047', 22);
  }
  setFeedback(`${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

  dom.scienceTitle.textContent = level.scienceCard.title;
  dom.scienceBody.textContent = level.scienceCard.body;
  dom.scienceFormula.textContent = level.scienceCard.formula;
  dom.nextBtn.textContent = state.currentLevelIndex < LEVELS.length - 1 ? '下一关 ➔' : '🎉 去自由光学实验台 ➔';
  dom.scienceCard.hidden = false;

  if (level.chapter === 1) sound.speak('reflection');
  else if (level.id === 5) sound.speak('convex_focus');
  else if (level.id === 6) sound.speak('concave_diverge');
  else if (level.id === 7 || level.id === 8) sound.speak('prism_rainbow');
  else if (level.chapter === 3) sound.speak('rgb_mix');
  else sound.speak('win');
}

// =========================================================================
// Canvas 坐标与指针互动（覆盖全部 4 种实验台模式）
// =========================================================================
function getCanvasCoords(ev) {
  const rect = dom.canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * BENCH_WIDTH,
    y: ((ev.clientY - rect.top) / rect.height) * BENCH_HEIGHT,
  };
}

function getRotateHandlePos(el) {
  if (!el || !el.rotatable) return null;
  if (el.type === 'prism') {
    const rad = (normalizeAngle(el.angleDeg ?? 0) - 90) * DEG2RAD;
    const dist = (el.radius ?? 42) + 22;
    return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
  }
  if (el.type === 'convexLens' || el.type === 'concaveLens' || el.type === 'filter') {
    const rad = (normalizeAngle(el.angleDeg ?? 90) + 180) * DEG2RAD;
    const dist = ((el.length ?? el.height ?? 76) / 2) + 16;
    return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
  }
  const rad = normalizeAngle(el.angleDeg ?? 45) * DEG2RAD;
  const dist = ((el.length ?? el.height ?? 76) / 2) + 18;
  return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
}

function findHitElement(pt) {
  const sel = getSelectedElement();
  if (sel && sel.rotatable) {
    const handle = getRotateHandlePos(sel);
    if (handle && Math.hypot(pt.x - handle.x, pt.y - handle.y) <= 20) {
      return { element: sel, mode: 'rotate' };
    }
  }

  let best = null;
  let bestDist = Infinity;
  for (let i = state.elements.length - 1; i >= 0; i--) {
    const el = state.elements[i];
    if (!el.movable && !el.rotatable) continue;
    let d = Math.hypot(pt.x - el.x, pt.y - el.y);
    if (el.type === 'mirror' || el.type === 'convexLens' || el.type === 'concaveLens' || el.type === 'filter') {
      const seg = getSegmentEndpoints(el);
      d = distPointToSegment(pt.x, pt.y, seg.ax, seg.ay, seg.bx, seg.by);
    }
    const threshold = el.type === 'prism' ? (el.radius ?? 42) + 8 : 26;
    if (d <= threshold && d < bestDist) {
      bestDist = d;
      best = el;
    }
  }
  if (best) {
    return { element: best, mode: best.movable ? 'move' : 'rotate' };
  }
  return null;
}

function distPointToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function updateSnellAngleFromPoint(pt) {
  const dx = SNELL_CX - pt.x;
  const dy = SNELL_CY - pt.y;
  if (dy < 8) return;
  const angleDeg = clamp(Math.atan2(Math.max(0, dx), dy) * RAD2DEG, 0, 85);
  state.snell.incidentDeg = Math.round(angleDeg * 2) / 2;
  playMoveAudio({ type: 'lens' });
  recomputeSnell(true);
}

dom.canvas.addEventListener('pointerdown', (ev) => {
  const pt = getCanvasCoords(ev);

  if (state.benchMode === 'snell') {
    if (pt.y <= SNELL_CY + 14) {
      ev.preventDefault();
      dom.canvas.focus({ preventScroll: true });
      dom.canvas.setPointerCapture(ev.pointerId);
      dom.canvas.classList.add('dragging');
      state.dragMode = 'snell-emitter';
      updateSnellAngleFromPoint(pt);
    }
    return;
  }

  if (state.benchMode === 'thinlens') {
    const candleX = LENS_CENTER_X - state.thinlens.u * LENS_PX_PER_CM;
    const screenX = LENS_CENTER_X + state.thinlens.screenPos * LENS_PX_PER_CM;
    if (Math.abs(pt.x - candleX) <= 34 && pt.y >= 70 && pt.y <= 345) {
      ev.preventDefault();
      dom.canvas.focus({ preventScroll: true });
      dom.canvas.setPointerCapture(ev.pointerId);
      dom.canvas.classList.add('dragging');
      state.dragMode = 'lens-candle';
      playMoveAudio({ type: 'lens' });
      return;
    }
    if (Math.abs(pt.x - screenX) <= 28 && pt.y >= 70 && pt.y <= 345) {
      ev.preventDefault();
      dom.canvas.focus({ preventScroll: true });
      dom.canvas.setPointerCapture(ev.pointerId);
      dom.canvas.classList.add('dragging');
      state.dragMode = 'lens-screen';
      playMoveAudio({ type: 'mirror' });
      return;
    }
    return;
  }

  if (state.benchMode === 'eye') {
    // 点击镜架槽循环切换眼镜镜片类型
    if (Math.abs(pt.x - EYE_GLASSES_X) <= 34 && Math.abs(pt.y - EYE_AXIS_Y) <= 78) {
      ev.preventDefault();
      const order = ['none', 'concave', 'convex'];
      const nextIdx = (order.indexOf(state.eye.lensType) + 1) % order.length;
      state.eye.lensType = order[nextIdx];
      sound.playLensChime();
      recomputeEyeOptics(true);
    }
    return;
  }

  // 经典光线追踪拖动/旋转
  const hit = findHitElement(pt);
  if (!hit) return;
  ev.preventDefault();
  dom.canvas.focus({ preventScroll: true });
  dom.canvas.setPointerCapture(ev.pointerId);
  dom.canvas.classList.add('dragging');

  selectElement(hit.element.id);
  state.dragMode = hit.mode;
  state.dragOffsetX = hit.element.x - pt.x;
  state.dragOffsetY = hit.element.y - pt.y;
  playMoveAudio(hit.element);
});

dom.canvas.addEventListener('pointermove', (ev) => {
  if (!state.dragMode) return;
  ev.preventDefault();
  const pt = getCanvasCoords(ev);

  if (state.dragMode === 'snell-emitter') {
    updateSnellAngleFromPoint(pt);
    return;
  }

  if (state.dragMode === 'lens-candle') {
    const rawU = (LENS_CENTER_X - pt.x) / LENS_PX_PER_CM;
    const clampedU = clamp(Math.round(rawU * 2) / 2, 4, 40);
    if (clampedU !== state.thinlens.u) {
      state.thinlens.u = clampedU;
      playMoveAudio({ type: 'lens' });
      recomputeThinLens(true);
    }
    return;
  }

  if (state.dragMode === 'lens-screen') {
    const rawS = (pt.x - LENS_CENTER_X) / LENS_PX_PER_CM;
    const clampedS = clamp(Math.round(rawS * 2) / 2, 6, 36);
    if (clampedS !== state.thinlens.screenPos) {
      state.thinlens.screenPos = clampedS;
      playMoveAudio({ type: 'mirror' });
      recomputeThinLens(true);
    }
    return;
  }

  const sel = getSelectedElement();
  if (!sel) return;

  if (state.dragMode === 'move' && sel.movable) {
    sel.x = clamp(Math.round(pt.x + state.dragOffsetX), 36, BENCH_WIDTH - 36);
    sel.y = clamp(Math.round(pt.y + state.dragOffsetY), 32, BENCH_HEIGHT - 32);
    recomputeAndSync(true);
  } else if (state.dragMode === 'rotate' && sel.rotatable) {
    let rawDeg = Math.atan2(pt.y - sel.y, pt.x - sel.x) * RAD2DEG;
    if (sel.type === 'prism') rawDeg += 90;
    else if (sel.type === 'convexLens' || sel.type === 'concaveLens' || sel.type === 'filter') rawDeg += 180;
    const norm = normalizeAngle(rawDeg);
    const nearest15 = Math.round(norm / 15) * 15;
    const snapped = Math.abs(norm - nearest15) <= 2.2 ? normalizeAngle(nearest15) : Math.round(norm);
    if (snapped !== sel.angleDeg) {
      sel.angleDeg = snapped;
      playMoveAudio(sel);
      syncTransformControls();
      recomputeAndSync(true);
    }
  }
});

function endPointerDrag(ev) {
  if (!state.dragMode) return;
  state.dragMode = null;
  dom.canvas.classList.remove('dragging');
  try {
    dom.canvas.releasePointerCapture(ev.pointerId);
  } catch {
    // 忽略未捕获的指针
  }
}

dom.canvas.addEventListener('pointerup', endPointerDrag);
dom.canvas.addEventListener('pointercancel', endPointerDrag);

// =========================================================================
// 60fps 暗室光学实验台 Canvas 渲染器
// =========================================================================
function syncCanvasDPR() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(BENCH_WIDTH * dpr);
  const h = Math.round(BENCH_HEIGHT * dpr);
  if (dom.canvas.width !== w || dom.canvas.height !== h) {
    dom.canvas.width = w;
    dom.canvas.height = h;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawOpticalBenchBackground() {
  const bg = ctx.createRadialGradient(BENCH_WIDTH * 0.45, BENCH_HEIGHT * 0.4, 30, BENCH_WIDTH * 0.5, BENCH_HEIGHT * 0.5, 420);
  bg.addColorStop(0, '#121d46');
  bg.addColorStop(0.55, '#0b1230');
  bg.addColorStop(1, '#060a1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, BENCH_WIDTH, BENCH_HEIGHT);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
  for (let gx = 20; gx < BENCH_WIDTH; gx += 20) {
    for (let gy = 20; gy < BENCH_HEIGHT; gy += 20) {
      ctx.beginPath();
      ctx.arc(gx, gy, (gx % 100 === 0 && gy % 100 === 0) ? 1.5 : 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 80; gx < BENCH_WIDTH; gx += 80) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, BENCH_HEIGHT);
  }
  for (let gy = 80; gy < BENCH_HEIGHT; gy += 80) {
    ctx.moveTo(0, gy);
    ctx.lineTo(BENCH_WIDTH, gy);
  }
  ctx.stroke();
}

function drawGhostRaytraceOverlay() {
  if (!state.ghostSnapshot || state.ghostSnapshot.mode !== 'raytrace') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
  ctx.lineWidth = 2.4;
  ctx.setLineDash([6, 5]);
  for (const seg of state.ghostSnapshot.segments) {
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWalls() {
  for (const w of state.walls) {
    ctx.save();
    const grad = ctx.createLinearGradient(w.x, w.y, w.x + w.w, w.y + w.h);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, w.x, w.y, w.w, w.h, 6);
    ctx.fill();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.clip();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.08)';
    ctx.lineWidth = 3;
    for (let d = -w.h; d < w.w + w.h; d += 12) {
      ctx.beginPath();
      ctx.moveTo(w.x + d, w.y);
      ctx.lineTo(w.x + d - w.h, w.y + w.h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBeams(trace) {
  const isReduced = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  if (state.showProtractor && trace.virtualRays.length > 0) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.4;
    for (const vr of trace.virtualRays) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
      ctx.beginPath();
      ctx.moveTo(vr.x1, vr.y1);
      ctx.lineTo(vr.x2, vr.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  for (const seg of trace.segments) {
    const hex = seg.hex || '#ffffff';
    const isSpec = Boolean(seg.spectrumColor);
    const outerW = seg.isInternal ? 4.5 : (isSpec ? 7.5 : 12);
    const midW = seg.isInternal ? 2.2 : (isSpec ? 3.2 : 4.6);
    const coreW = seg.isInternal ? 1.0 : (isSpec ? 1.3 : 1.8);

    ctx.strokeStyle = hexToRgba(hex, seg.isInternal ? 0.25 : 0.24);
    ctx.lineWidth = outerW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(hex, seg.isInternal ? 0.65 : 0.9);
    ctx.lineWidth = midW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    ctx.strokeStyle = seg.colorKey === 'white' ? 'rgba(255,255,255,0.95)' : hexToRgba(hex, 0.72);
    ctx.lineWidth = coreW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    if (!isReduced && !seg.isInternal) {
      const len = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
      if (len > 30) {
        const step = 64;
        const phase = (state.animTime * 95) % step;
        for (let d = phase; d < len - 6; d += step) {
          const px = seg.x1 + ((seg.x2 - seg.x1) * d) / len;
          const py = seg.y1 + ((seg.y2 - seg.y1) * d) / len;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.beginPath();
          ctx.arc(px, py, isSpec ? 1.5 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}

function drawSources() {
  for (const src of state.sources) {
    const rad = normalizeAngle(src.angleDeg ?? 0) * DEG2RAD;
    const info = COLOR_INFO[src.color] || COLOR_INFO.white;
    const isParallel = (src.beamCount || 1) > 1;
    const bodyH = isParallel ? Math.max(46, (src.beamCount - 1) * (src.beamSpacing || 18) + 22) : 30;

    ctx.save();
    ctx.translate(src.x, src.y);
    ctx.rotate(rad);

    const grad = ctx.createLinearGradient(-28, -bodyH / 2, 6, bodyH / 2);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, -30, -bodyH / 2, 34, bodyH, 7);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = info.hex;
    ctx.shadowColor = info.hex;
    ctx.shadowBlur = 12;
    roundRectPath(ctx, -2, -bodyH / 2 + 5, 6, bodyH - 10, 3);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (isParallel) {
      const count = src.beamCount;
      const sp = src.beamSpacing || 18;
      for (let i = 0; i < count; i++) {
        const yOff = (i - (count - 1) / 2) * sp;
        ctx.fillStyle = info.hex;
        ctx.beginPath();
        ctx.arc(2, yOff, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    if (src.label) {
      ctx.save();
      ctx.font = '700 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText(src.label, clamp(src.x, 34, BENCH_WIDTH - 34), src.y + bodyH / 2 + 14);
      ctx.restore();
    }
  }
}

function drawOpticalElements() {
  const all = [...state.fixedElements, ...state.elements];
  for (const el of all) {
    const isSelected = el.id === state.selectedId;
    if (el.type === 'mirror') drawMirror(el, isSelected);
    else if (el.type === 'convexLens') drawConvexLens(el, isSelected);
    else if (el.type === 'concaveLens') drawConcaveLens(el, isSelected);
    else if (el.type === 'prism') drawPrism(el, isSelected);
    else if (el.type === 'filter') drawFilter(el, isSelected);

    if (isSelected && el.rotatable) {
      const h = getRotateHandlePos(el);
      if (h) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(el.x, el.y);
        ctx.lineTo(h.x, h.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#facc15';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 4, 0.4, Math.PI * 1.7);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

function drawMirror(el, isSelected) {
  const len = el.length ?? 76;
  const half = len / 2;
  const rad = normalizeAngle(el.angleDeg ?? 45) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad);

  if (isSelected) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    ctx.lineTo(half, 0);
    ctx.stroke();
  }

  ctx.strokeStyle = el.fixed ? '#64748b' : '#38bdf8';
  ctx.lineWidth = 8.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.lineTo(half, 0);
  ctx.stroke();

  const mirrorGrad = ctx.createLinearGradient(-half, -3, half, 3);
  mirrorGrad.addColorStop(0, '#bae6fd');
  mirrorGrad.addColorStop(0.5, '#ffffff');
  mirrorGrad.addColorStop(1, '#7dd3fc');
  ctx.strokeStyle = mirrorGrad;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-half + 2, 0);
  ctx.lineTo(half - 2, 0);
  ctx.stroke();

  ctx.fillStyle = el.fixed ? '#cbd5e1' : '#facc15';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawElementMiniTag(el, el.fixed ? '固定镜' : (el.label || '平面镜'), isSelected);
}

function drawConvexLens(el, isSelected) {
  const h = el.height ?? 114;
  const half = h / 2;
  const bulge = 18;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad - Math.PI / 2);

  if (state.showProtractor || isSelected) {
    const f = el.focalLength ?? 150;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-f - 20, 0);
    ctx.lineTo(f + 20, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const sign of [-1, 1]) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(sign * f, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '800 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('F', sign * f, -8);
    }
    ctx.restore();
  }

  const grad = ctx.createLinearGradient(-bulge, 0, bulge, 0);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
  grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0.25)');

  ctx.beginPath();
  ctx.moveTo(0, -half);
  ctx.quadraticCurveTo(bulge, 0, 0, half);
  ctx.quadraticCurveTo(-bulge, 0, 0, -half);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : '#7dd3fc';
  ctx.lineWidth = isSelected ? 2.6 : 1.8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-3, -half * 0.65);
  ctx.quadraticCurveTo(-9, 0, -3, half * 0.65);
  ctx.stroke();
  ctx.restore();

  drawElementMiniTag(el, el.label || '凸透镜', isSelected, half + 14);
}

function drawConcaveLens(el, isSelected) {
  const h = el.height ?? 112;
  const half = h / 2;
  const edgeW = 13;
  const waistW = 4;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad - Math.PI / 2);

  if (state.showProtractor || isSelected) {
    const f = el.focalLength ?? 105;
    ctx.save();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-f - 20, 0);
    ctx.lineTo(f + 20, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const sign of [-1, 1]) {
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(sign * f, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '800 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText("F'", sign * f, -8);
    }
    ctx.restore();
  }

  const grad = ctx.createLinearGradient(-edgeW, 0, edgeW, 0);
  grad.addColorStop(0, 'rgba(168, 85, 247, 0.32)');
  grad.addColorStop(0.5, 'rgba(233, 213, 255, 0.35)');
  grad.addColorStop(1, 'rgba(168, 85, 247, 0.32)');

  ctx.beginPath();
  ctx.moveTo(-edgeW, -half);
  ctx.lineTo(edgeW, -half);
  ctx.quadraticCurveTo(waistW, 0, edgeW, half);
  ctx.lineTo(-edgeW, half);
  ctx.quadraticCurveTo(-waistW, 0, -edgeW, -half);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : '#c084fc';
  ctx.lineWidth = isSelected ? 2.6 : 1.8;
  ctx.stroke();

  ctx.restore();
  drawElementMiniTag(el, el.label || '凹透镜', isSelected, half + 14);
}

function drawPrism(el, isSelected) {
  const [v0, v1, v2] = getPrismVertices(el);

  ctx.save();
  const grad = ctx.createLinearGradient(v2.x, v0.y, v1.x, v1.y);
  grad.addColorStop(0, 'rgba(186, 230, 253, 0.36)');
  grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.18)');
  grad.addColorStop(1, 'rgba(192, 132, 252, 0.32)');

  ctx.beginPath();
  ctx.moveTo(v0.x, v0.y);
  ctx.lineTo(v1.x, v1.y);
  ctx.lineTo(v2.x, v2.y);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = isSelected ? '#fde047' : '#e0f2fe';
  ctx.lineWidth = isSelected ? 2.8 : 2.1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(v0.x, v0.y);
  ctx.lineTo(el.x, el.y);
  ctx.lineTo(v1.x, v1.y);
  ctx.moveTo(el.x, el.y);
  ctx.lineTo(v2.x, v2.y);
  ctx.stroke();
  ctx.restore();

  drawElementMiniTag(el, el.label || '三棱镜', isSelected, (el.radius ?? 42) + 14);
}

function drawFilter(el, isSelected) {
  const len = el.length ?? 74;
  const half = len / 2;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;
  const info = COLOR_INFO[el.filterColor] || COLOR_INFO.red;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad);

  ctx.fillStyle = hexToRgba(info.hex, 0.38);
  roundRectPath(ctx, -half, -6, len, 12, 5);
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : info.hex;
  ctx.lineWidth = isSelected ? 2.6 : 2;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-half - 2, -7, 6, 14);
  ctx.fillRect(half - 4, -7, 6, 14);
  ctx.restore();

  drawElementMiniTag(el, el.label || `${info.shortName}滤片`, isSelected, half + 14);
}

function drawElementMiniTag(el, text, isSelected, yOffset = 34) {
  ctx.save();
  ctx.font = '800 10.5px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  const y = clamp(el.y + yOffset, 16, BENCH_HEIGHT - 6);
  ctx.fillStyle = isSelected ? '#fde047' : 'rgba(226, 232, 240, 0.78)';
  ctx.fillText(text, clamp(el.x, 36, BENCH_WIDTH - 36), y);
  ctx.restore();
}

function drawSensors(trace) {
  for (const s of state.sensors) {
    const st = trace.sensorStates[s.id];
    if (!st) continue;
    if (s.kind === 'spectrum') drawSpectrumSensor(s, st);
    else if (s.kind === 'sunflower') drawSunflowerSensor(s, st);
    else if (s.kind === 'screen') drawMixingScreenSensor(s, st);
    else drawCrystalSensor(s, st);
  }
}

function drawCrystalSensor(s, st) {
  const r = s.radius ?? 24;
  const targetHex = (COLOR_INFO[s.requiredColor] || COLOR_INFO.white).hex;
  const pulse = (reducedMotionQuery && reducedMotionQuery.matches) ? 1 : (1 + Math.sin(state.animTime * 4.5) * 0.06);

  ctx.save();
  ctx.translate(s.x, s.y);

  if (st.satisfied) {
    ctx.fillStyle = hexToRgba(targetHex, 0.25);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = hexToRgba(targetHex, st.satisfied ? 0.95 : 0.55);
  ctx.lineWidth = st.satisfied ? 2.5 : 1.6;
  ctx.setLineDash(st.satisfied ? [] : [4, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const cr = r * 0.68;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const px = Math.cos(a) * cr;
    const py = Math.sin(a) * cr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = st.satisfied ? targetHex : hexToRgba(targetHex, 0.22);
  if (st.satisfied) {
    ctx.shadowColor = targetHex;
    ctx.shadowBlur = 18;
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = st.satisfied ? '#bbf7d0' : '#cbd5e1';
  ctx.fillText(s.label || '目标水晶', 0, r + 15);
  ctx.restore();
}

function drawSunflowerSensor(s, st) {
  const r = s.radius ?? 16;
  const bloom = st.satisfied;

  ctx.save();
  ctx.translate(s.x, s.y);

  if (bloom) {
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.9)');
    g.addColorStop(0.5, 'rgba(250, 204, 21, 0.35)');
    g.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, r);
  ctx.lineTo(0, r + 34);
  ctx.stroke();

  const petalCount = 12;
  for (let i = 0; i < petalCount; i++) {
    const a = (Math.PI * 2 * i) / petalCount + (bloom ? state.animTime * 0.3 : 0);
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = bloom ? '#facc15' : '#64748b';
    ctx.beginPath();
    ctx.ellipse(r + 6, 0, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = bloom ? '#92400e' : '#334155';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = bloom ? '#fde047' : '#94a3b8';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.strokeStyle = bloom ? '#ffffff' : 'rgba(226,232,240,0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.stroke();

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = bloom ? '#fde047' : '#cbd5e1';
  ctx.fillText(bloom ? '🌻 焦点已点燃！' : `${s.label} (${st.lensHitCount}/${s.minRays || 3})`, 0, r + 49);
  ctx.restore();
}

function drawSpectrumSensor(s, st) {
  const halfH = s.halfHeight ?? 70;
  const w = 18;

  ctx.save();
  ctx.fillStyle = st.satisfied ? 'rgba(255, 255, 255, 0.2)' : 'rgba(30, 41, 59, 0.85)';
  roundRectPath(ctx, s.x - 4, s.y - halfH, w, halfH * 2, 7);
  ctx.fill();
  ctx.strokeStyle = st.satisfied ? '#fde047' : '#94a3b8';
  ctx.lineWidth = st.satisfied ? 2.4 : 1.6;
  ctx.stroke();

  const slotH = (halfH * 2 - 12) / 7;
  SPECTRUM_COLORS.forEach((c, i) => {
    const sy = s.y - halfH + 6 + i * slotH;
    const lit = st.hitSpectrumColors.has(c.key);
    ctx.fillStyle = lit ? c.hex : hexToRgba(c.hex, 0.22);
    if (lit) {
      ctx.shadowColor = c.hex;
      ctx.shadowBlur = 10;
    }
    roundRectPath(ctx, s.x - 1, sy + 1, 12, slotH - 3, 3);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.font = '800 10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
    ctx.fillText(c.name, s.x + 18, sy + slotH * 0.72);
  });

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = st.satisfied ? '#fde047' : '#cbd5e1';
  ctx.fillText(`${s.label} (${st.spectrumCount}/7)`, s.x + 5, s.y - halfH - 9);
  ctx.restore();
}

function drawMixingScreenSensor(s, st) {
  const r = s.radius ?? 26;
  const targetInfo = COLOR_INFO[s.requiredColor] || COLOR_INFO.white;
  const liveInfo = st.mixedColor;

  ctx.save();
  ctx.translate(s.x, s.y);

  ctx.strokeStyle = s.requiredColor === 'any' ? '#94a3b8' : targetInfo.hex;
  ctx.lineWidth = st.satisfied ? 3.5 : 2.2;
  ctx.setLineDash(st.satisfied ? [] : [5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = st.hitCount > 0 ? liveInfo.hex : '#1e293b';
  if (st.hitCount > 0) {
    ctx.shadowColor = liveInfo.hex;
    ctx.shadowBlur = st.satisfied ? 24 : 14;
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const brightFill = ['white', 'yellow', 'cyan'].includes(liveInfo.key) && st.hitCount > 0;
  ctx.font = '900 11.5px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = brightFill ? '#0f172a' : '#f8fafc';
  ctx.fillText(st.hitCount > 0 ? liveInfo.shortName : '无光', 0, 0);

  ctx.textBaseline = 'alphabetic';
  ctx.font = '800 10.5px -apple-system, sans-serif';
  ctx.fillStyle = st.satisfied ? '#bbf7d0' : '#e2e8f0';
  const labelText = s.requiredColor === 'any' ? s.label : `目标：${targetInfo.name}`;
  ctx.fillText(labelText, 0, r + 18);
  ctx.restore();
}

function drawProtractorOverlay(trace) {
  if (!state.showProtractor) return;

  const drawnRefrLabels = new Set();
  for (const ev of trace.interactions) {
    if (ev.type === 'reflection') {
      const { x, y, normal, incoming, outgoing, incidenceDeg, reflectionDeg } = ev;
      const nLen = 44;

      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + normal.x * nLen, y + normal.y * nLen);
      ctx.stroke();
      ctx.setLineDash([]);

      const nAng = Math.atan2(normal.y, normal.x);
      const inBackAng = Math.atan2(-incoming.y, -incoming.x);
      const outAng = Math.atan2(outgoing.y, outgoing.x);

      drawShortestAngleArc(ctx, x, y, 22, nAng, inBackAng, '#38bdf8');
      drawShortestAngleArc(ctx, x, y, 26, nAng, outAng, '#4ade80');

      const degI = Math.round(incidenceDeg);
      const degR = Math.round(reflectionDeg);
      const lx = clamp(x + normal.x * 50, 62, BENCH_WIDTH - 62);
      const ly = clamp(y + normal.y * 42, 20, BENCH_HEIGHT - 14);
      drawBadgePill(ctx, lx, ly, `反射 ∠i=${degI}° ∠r=${degR}°`, '#fde047');
      ctx.restore();
    } else if (ev.type === 'refraction' && !drawnRefrLabels.has(ev.elementId)) {
      drawnRefrLabels.add(ev.elementId);
      const txt = ev.subtype === 'convexLens' ? '折射 · 会聚' : '折射 · 发散';
      drawBadgePill(ctx, clamp(ev.x, 54, BENCH_WIDTH - 54), clamp(ev.y - 68, 18, BENCH_HEIGHT - 16), txt, '#7dd3fc');
    } else if (ev.type === 'dispersion' && !drawnRefrLabels.has(ev.elementId)) {
      drawnRefrLabels.add(ev.elementId);
      const txt = ev.bandCount >= 7 ? '折射 · 七彩色散' : '光的折射';
      drawBadgePill(ctx, clamp(ev.x + 74, 62, BENCH_WIDTH - 62), clamp(ev.y - 34, 18, BENCH_HEIGHT - 16), txt, '#e9d5ff');
    }
  }
}

// =========================================================================
// 进阶实验台 ① 渲染器：斯涅尔折射水槽与全反射
// =========================================================================
function drawGlowingSegment(x1, y1, x2, y2, hex, alpha = 1, pulse = true) {
  const isReduced = Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  ctx.strokeStyle = hexToRgba(hex, 0.22 * alpha);
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba(hex, 0.9 * alpha);
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba('#ffffff', 0.72 * alpha);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  if (pulse && !isReduced && alpha > 0.12) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const step = 56;
    const phase = (state.animTime * 90) % step;
    for (let d = phase; d < len - 6; d += step) {
      const px = x1 + ((x2 - x1) * d) / len;
      const py = y1 + ((y2 - y1) * d) / len;
      ctx.fillStyle = hexToRgba('#ffffff', 0.85 * alpha);
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawSnellBench() {
  const m1 = OPTICAL_MEDIA[state.snell.upperMedium] || OPTICAL_MEDIA.air;
  const m2 = OPTICAL_MEDIA[state.snell.lowerMedium] || OPTICAL_MEDIA.water;
  const res = state.snell.result || computeSnellRefraction(m1.n, m2.n, state.snell.incidentDeg);

  // 上下两层透明介质槽填充
  ctx.save();
  ctx.fillStyle = m1.fill;
  ctx.fillRect(0, 0, BENCH_WIDTH, SNELL_CY);

  const lowerGrad = ctx.createLinearGradient(0, SNELL_CY, 0, BENCH_HEIGHT);
  lowerGrad.addColorStop(0, hexToRgba(m2.accent, m2.key === 'air' ? 0.06 : 0.28));
  lowerGrad.addColorStop(1, hexToRgba(m2.accent, m2.key === 'air' ? 0.02 : 0.14));
  ctx.fillStyle = lowerGrad;
  ctx.fillRect(0, SNELL_CY, BENCH_WIDTH, BENCH_HEIGHT - SNELL_CY);

  // 介质分界面发光水面线
  const waveShift = (reducedMotionQuery && reducedMotionQuery.matches) ? 0 : Math.sin(state.animTime * 2.5) * 1.4;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, SNELL_CY);
  for (let x = 0; x <= BENCH_WIDTH; x += 40) {
    const ripple = (m1.key === 'water' || m2.key === 'water')
      ? Math.sin(x * 0.04 + state.animTime * 3) * 1.2 + waveShift * 0.3
      : 0;
    ctx.lineTo(x, SNELL_CY + ripple);
  }
  ctx.stroke();

  // 内置高精度环形量角盘
  if (state.showProtractor) {
    const rDial = 128;
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(SNELL_CX, SNELL_CY, rDial, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 10) {
      const rad = (deg - 90) * DEG2RAD;
      const major = deg % 30 === 0;
      const rIn = major ? rDial - 11 : rDial - 5;
      ctx.strokeStyle = major ? 'rgba(148, 184, 232, 0.48)' : 'rgba(148, 184, 232, 0.2)';
      ctx.beginPath();
      ctx.moveTo(SNELL_CX + Math.cos(rad) * rIn, SNELL_CY + Math.sin(rad) * rIn);
      ctx.lineTo(SNELL_CX + Math.cos(rad) * rDial, SNELL_CY + Math.sin(rad) * rDial);
      ctx.stroke();

      if (major && deg <= 90) {
        const labelR = rDial - 21;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
        // 左上对称刻度
        const radL = (-deg - 90) * DEG2RAD;
        ctx.fillText(`${deg}°`, SNELL_CX + Math.cos(radL) * labelR, SNELL_CY + Math.sin(radL) * labelR);
      }
    }

    // 法线（竖直虚线）
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(SNELL_CX, 16);
    ctx.lineTo(SNELL_CX, BENCH_HEIGHT - 16);
    ctx.stroke();
    ctx.setLineDash([]);
    drawBadgePill(ctx, SNELL_CX + 26, 22, '法线 N', '#fde047');
  }

  // 临界角警示参考线（当 n1 > n2；文字徽章在激光器之后绘制，避免被枪管遮挡）
  if (res.criticalAngleDeg !== null) {
    const cRad = res.criticalAngleDeg * DEG2RAD;
    const cxEnd = SNELL_CX - Math.sin(cRad) * 145;
    const cyEnd = SNELL_CY - Math.cos(cRad) * 145;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(SNELL_CX, SNELL_CY);
    ctx.lineTo(cxEnd, cyEnd);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cxEnd, cyEnd, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 定格光线对照（Ghost）
  if (state.ghostSnapshot && state.ghostSnapshot.mode === 'snell') {
    const g = state.ghostSnapshot.result;
    const gxIn = SNELL_CX - g.incidentDir.x * 220;
    const gyIn = SNELL_CY - g.incidentDir.y * 220;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(gxIn, gyIn);
    ctx.lineTo(SNELL_CX, SNELL_CY);
    ctx.lineTo(SNELL_CX + g.reflectedDir.x * 220, SNELL_CY + g.reflectedDir.y * 220);
    if (!g.isTotalInternalReflection && g.refractedDir) {
      ctx.moveTo(SNELL_CX, SNELL_CY);
      ctx.lineTo(SNELL_CX + g.refractedDir.x * 220, SNELL_CY + g.refractedDir.y * 220);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 实时激光束（入射 + 反射 + 折射）
  const beamHex = '#22d3ee';
  const emitX = SNELL_CX - res.incidentDir.x * SNELL_EMITTER_R;
  const emitY = SNELL_CY - res.incidentDir.y * SNELL_EMITTER_R;
  drawGlowingSegment(emitX, emitY, SNELL_CX, SNELL_CY, beamHex, 1.0, true);

  // 反射光（同介质无反射；光强随菲涅尔反射率 R 真实变化，全反射时 100% 耀眼！）
  const reflEndX = SNELL_CX + res.reflectedDir.x * 240;
  const reflEndY = SNELL_CY + res.reflectedDir.y * 240;
  if (res.isTotalInternalReflection || res.reflectance > 0.001) {
    const reflAlpha = res.isTotalInternalReflection ? 1.0 : Math.max(0.22, Math.sqrt(res.reflectance));
    drawGlowingSegment(SNELL_CX, SNELL_CY, reflEndX, reflEndY, res.isTotalInternalReflection ? '#fbbf24' : '#7dd3fc', reflAlpha, true);
  }

  // 折射光（未发生全反射时绘制）
  if (!res.isTotalInternalReflection && res.refractedDir) {
    const refrAlpha = Math.max(0.28, Math.sqrt(res.transmittance));
    const refrEndX = SNELL_CX + res.refractedDir.x * 240;
    const refrEndY = SNELL_CY + res.refractedDir.y * 240;
    drawGlowingSegment(SNELL_CX, SNELL_CY, refrEndX, refrEndY, '#34d399', refrAlpha, true);
  }

  // 角度弧线与读数徽章
  const normUp = -Math.PI / 2;
  const normDown = Math.PI / 2;
  const inAng = Math.atan2(emitY - SNELL_CY, emitX - SNELL_CX);
  const reflAng = Math.atan2(reflEndY - SNELL_CY, reflEndX - SNELL_CX);
  drawShortestAngleArc(ctx, SNELL_CX, SNELL_CY, 38, normUp, inAng, '#38bdf8');
  drawShortestAngleArc(ctx, SNELL_CX, SNELL_CY, 44, normUp, reflAng, '#fbbf24');
  drawBadgePill(ctx, SNELL_CX - 76, SNELL_CY - 22, `入射 θ₁=${res.incidentDeg.toFixed(1)}°`, '#38bdf8');
  drawBadgePill(ctx, SNELL_CX + 82, SNELL_CY - 22, `反射 ${res.reflectedDeg.toFixed(1)}° (${Math.round(res.reflectance * 100)}%)`, '#fbbf24');

  if (!res.isTotalInternalReflection && res.refractedDir) {
    const refrAng = Math.atan2(res.refractedDir.y, res.refractedDir.x);
    drawShortestAngleArc(ctx, SNELL_CX, SNELL_CY, 42, normDown, refrAng, '#34d399');
    drawBadgePill(ctx, SNELL_CX + 84, SNELL_CY + 30, `折射 θ₂=${res.refractedDeg.toFixed(1)}°`, '#34d399');
  } else {
    drawBadgePill(ctx, SNELL_CX, SNELL_CY + 44, '⚡ 全反射 (Total Internal Reflection) · 光纤传导原理', '#fbbf24');
  }

  // 可拖动激光器本体
  const laserHeading = Math.atan2(SNELL_CY - emitY, SNELL_CX - emitX);
  ctx.save();
  ctx.translate(emitX, emitY);
  ctx.rotate(laserHeading);
  ctx.fillStyle = '#1e293b';
  roundRectPath(ctx, -26, -12, 30, 24, 6);
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = beamHex;
  ctx.shadowColor = beamHex;
  ctx.shadowBlur = 10;
  roundRectPath(ctx, 2, -6, 5, 12, 2);
  ctx.fill();
  ctx.restore();

  // 介质标签牌与临界角徽章（置于激光器之后且远离发射器扫描弧，确保 100% 清晰可见）
  drawBadgePill(ctx, 84, 24, `上层：${m1.name} (n₁=${m1.n.toFixed(2)})`, m1.accent);
  if (res.criticalAngleDeg !== null) {
    drawBadgePill(ctx, 84, 48, `临界角 θc=${res.criticalAngleDeg.toFixed(1)}°`, '#fbbf24');
  }
  drawBadgePill(ctx, 84, BENCH_HEIGHT - 22, `下层：${m2.name} (n₂=${m2.n.toFixed(2)})`, m2.accent);
  ctx.restore();
}

// =========================================================================
// 进阶实验台 ② 渲染器：凸透镜成像光具座
// =========================================================================
function drawCandleShape(x, baseY, heightPx, isVirtual = false, blurPx = 0) {
  const dir = heightPx >= 0 ? -1 : 1; // >0 向上正立， <0 向下倒立
  const absH = Math.min(130, Math.abs(heightPx));
  const bodyH = Math.max(8, absH * 0.68);
  const flameH = Math.max(6, absH * 0.32);
  const wobble = (reducedMotionQuery && reducedMotionQuery.matches) ? 0 : Math.sin(state.animTime * 9) * 1.4;

  ctx.save();
  if (isVirtual) ctx.globalAlpha = 0.58;
  if (blurPx > 0.5 && 'filter' in ctx) {
    ctx.filter = `blur(${Math.min(8, blurPx).toFixed(1)}px)`;
  }

  // 蜡烛身
  const bodyTop = dir < 0 ? baseY - bodyH : baseY;
  ctx.fillStyle = isVirtual ? '#93c5fd' : '#f8fafc';
  ctx.strokeStyle = isVirtual ? '#38bdf8' : '#e2e8f0';
  ctx.lineWidth = 1.4;
  roundRectPath(ctx, x - 5, bodyTop, 10, bodyH, 3);
  ctx.fill();
  ctx.stroke();

  // 烛焰
  const tipY = baseY + dir * absH;
  const neckY = baseY + dir * bodyH;
  const fGrad = ctx.createRadialGradient(x, (tipY + neckY) / 2, 1, x, (tipY + neckY) / 2, flameH);
  fGrad.addColorStop(0, '#ffffff');
  fGrad.addColorStop(0.45, '#fde047');
  fGrad.addColorStop(1, '#f97316');
  ctx.fillStyle = fGrad;
  ctx.beginPath();
  ctx.moveTo(x, neckY);
  ctx.quadraticCurveTo(x - 7, (neckY + tipY) / 2, x + wobble, tipY);
  ctx.quadraticCurveTo(x + 7, (neckY + tipY) / 2, x, neckY);
  ctx.fill();
  ctx.restore();
}

function drawThinLensBench() {
  const { u, f, objectHeight, screenPos } = state.thinlens;
  const res = state.thinlens.result || computeThinLensImage(u, f, objectHeight);

  const objX = LENS_CENTER_X - u * LENS_PX_PER_CM;
  const objHpx = objectHeight * LENS_PX_PER_CM * 1.45;
  const objTipY = LENS_AXIS_Y - objHpx;
  const fPx = f * LENS_PX_PER_CM;
  const screenX = clamp(LENS_CENTER_X + screenPos * LENS_PX_PER_CM, LENS_CENTER_X + 26, BENCH_WIDTH - 24);

  ctx.save();
  // 主光轴
  ctx.strokeStyle = 'rgba(148, 184, 232, 0.4)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(16, LENS_AXIS_Y);
  ctx.lineTo(BENCH_WIDTH - 16, LENS_AXIS_Y);
  ctx.stroke();
  ctx.setLineDash([]);

  // 底部精密厘米光具座导轨
  const railY = 336;
  ctx.fillStyle = '#0f172a';
  roundRectPath(ctx, 20, railY, BENCH_WIDTH - 40, 26, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = '700 9.5px ui-monospace, monospace';
  ctx.textAlign = 'center';
  for (let cm = -40; cm <= 36; cm += 2) {
    const tx = LENS_CENTER_X + cm * LENS_PX_PER_CM;
    if (tx < 26 || tx > BENCH_WIDTH - 26) continue;
    const major = cm % 10 === 0;
    ctx.strokeStyle = major ? '#7dd3fc' : 'rgba(148, 163, 184, 0.38)';
    ctx.beginPath();
    ctx.moveTo(tx, railY);
    ctx.lineTo(tx, railY + (major ? 10 : 5));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = cm === 0 ? '#fde047' : '#94a3b8';
      ctx.fillText(`${Math.abs(cm)}`, tx, railY + 21);
    }
  }

  // 2F 与 F 刻度点（左右两侧）
  for (const [mult, lbl, col] of [[-2, '2F', '#a855f7'], [-1, 'F', '#38bdf8'], [1, 'F', '#38bdf8'], [2, '2F', '#a855f7']]) {
    const fx = LENS_CENTER_X + mult * fPx;
    if (fx > 16 && fx < BENCH_WIDTH - 16) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(fx, LENS_AXIS_Y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '900 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, fx, LENS_AXIS_Y + 17);
    }
  }

  // 凸透镜本体（固定于光具座 0 cm 中心）
  const lensHalfH = 112;
  const bulge = 17;
  const lGrad = ctx.createLinearGradient(LENS_CENTER_X - bulge, LENS_AXIS_Y, LENS_CENTER_X + bulge, LENS_AXIS_Y);
  lGrad.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
  lGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.45)');
  lGrad.addColorStop(1, 'rgba(56, 189, 248, 0.22)');
  ctx.beginPath();
  ctx.moveTo(LENS_CENTER_X, LENS_AXIS_Y - lensHalfH);
  ctx.quadraticCurveTo(LENS_CENTER_X + bulge, LENS_AXIS_Y, LENS_CENTER_X, LENS_AXIS_Y + lensHalfH);
  ctx.quadraticCurveTo(LENS_CENTER_X - bulge, LENS_AXIS_Y, LENS_CENTER_X, LENS_AXIS_Y - lensHalfH);
  ctx.closePath();
  ctx.fillStyle = lGrad;
  ctx.fill();
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 定格对照像（Ghost）
  if (state.ghostSnapshot && state.ghostSnapshot.mode === 'thinlens') {
    const g = state.ghostSnapshot;
    const gx = LENS_CENTER_X - g.u * LENS_PX_PER_CM;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gx, LENS_AXIS_Y);
    ctx.lineTo(gx, LENS_AXIS_Y - g.objectHeight * LENS_PX_PER_CM * 1.45);
    ctx.stroke();
    if (!g.result.isAtFocus && Number.isFinite(g.result.v)) {
      const gix = LENS_CENTER_X + g.result.v * LENS_PX_PER_CM;
      const gih = clamp(g.result.imageHeight * LENS_PX_PER_CM * 1.45, -135, 135);
      if (gix > 10 && gix < BENCH_WIDTH - 10) {
        ctx.beginPath();
        ctx.moveTo(gix, LENS_AXIS_Y);
        ctx.lineTo(gix, LENS_AXIS_Y - gih);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  // 绘制 3 条特殊光线（平行主光轴、过光心、过左焦点）
  const ray1OutDir = { x: fPx, y: LENS_AXIS_Y - objTipY };
  const ray1Len = Math.hypot(ray1OutDir.x, ray1OutDir.y);
  const r1ux = ray1OutDir.x / ray1Len;
  const r1uy = ray1OutDir.y / ray1Len;

  const ray2Dir = { x: LENS_CENTER_X - objX, y: LENS_AXIS_Y - objTipY };
  const ray2Len = Math.hypot(ray2Dir.x, ray2Dir.y);
  const r2ux = ray2Dir.x / ray2Len;
  const r2uy = ray2Dir.y / ray2Len;

  // 光线 1：平行于主光轴 → 折射过右焦点 F
  drawGlowingSegment(objX, objTipY, LENS_CENTER_X, objTipY, '#fbbf24', 0.9, true);
  drawGlowingSegment(LENS_CENTER_X, objTipY, LENS_CENTER_X + r1ux * 340, objTipY + r1uy * 340, '#fbbf24', 0.9, true);

  // 光线 2：经过光心 → 直线传播不变方向
  drawGlowingSegment(objX, objTipY, LENS_CENTER_X + r2ux * 340, LENS_AXIS_Y + r2uy * 340, '#38bdf8', 0.9, true);

  // 光线 3：过左焦点（或延长线过左焦点）→ 折射平行于主光轴
  if (!res.isAtFocus) {
    const leftFX = LENS_CENTER_X - fPx;
    const slope3 = (LENS_AXIS_Y - objTipY) / (leftFX - objX);
    const hitY3 = objTipY + slope3 * (LENS_CENTER_X - objX);
    if (Math.abs(hitY3 - LENS_AXIS_Y) <= lensHalfH + 22) {
      drawGlowingSegment(objX, objTipY, LENS_CENTER_X, hitY3, '#c084fc', 0.82, false);
      drawGlowingSegment(LENS_CENTER_X, hitY3, BENCH_WIDTH - 10, hitY3, '#c084fc', 0.82, false);
    }
  }

  // 放大镜虚像（u < f）：画反向延长虚线与正立放大虚像
  if (!res.isAtFocus && !res.isReal && Number.isFinite(res.v)) {
    const imgX = LENS_CENTER_X + res.v * LENS_PX_PER_CM;
    const imgHpx = res.imageHeight * LENS_PX_PER_CM * 1.45;
    const imgTipY = LENS_AXIS_Y - imgHpx;
    const dx1 = imgX - LENS_CENTER_X;
    const dy1 = imgTipY - objTipY;
    const len1 = Math.hypot(dx1, dy1) || 1;
    const drawLen1 = Math.min(len1, 360);
    const dx2 = imgX - LENS_CENTER_X;
    const dy2 = imgTipY - LENS_AXIS_Y;
    const len2 = Math.hypot(dx2, dy2) || 1;
    const drawLen2 = Math.min(len2, 360);

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
    ctx.beginPath();
    ctx.moveTo(LENS_CENTER_X, objTipY);
    ctx.lineTo(LENS_CENTER_X + (dx1 / len1) * drawLen1, objTipY + (dy1 / len1) * drawLen1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
    ctx.beginPath();
    ctx.moveTo(LENS_CENTER_X, LENS_AXIS_Y);
    ctx.lineTo(LENS_CENTER_X + (dx2 / len2) * drawLen2, LENS_AXIS_Y + (dy2 / len2) * drawLen2);
    ctx.stroke();
    ctx.restore();

    if (imgX > 18 && imgX < LENS_CENTER_X - 6) {
      drawCandleShape(imgX, LENS_AXIS_Y, imgHpx, true, 0);
      drawBadgePill(ctx, clamp(imgX, 54, LENS_CENTER_X - 42), clamp(imgTipY - 14, 22, 160), '🔍 正立放大虚像', '#c084fc');
    } else {
      drawBadgePill(ctx, 96, 52, `🔍 极大正立虚像 (v=${res.v.toFixed(1)}cm)`, '#c084fc');
    }
  }

  // 实像（u > f）：精确像点 & 可拖动光屏
  const imgX = (res.isReal && Number.isFinite(res.v)) ? LENS_CENTER_X + res.v * LENS_PX_PER_CM : null;
  const imgHpx = (res.isReal && Number.isFinite(res.imageHeight)) ? res.imageHeight * LENS_PX_PER_CM * 1.45 : 0;

  // 右侧可移动光屏
  const screenErr = res.isReal ? Math.abs(screenPos - res.v) : 99;
  const screenSharp = res.isReal && screenErr <= 1.25;
  ctx.fillStyle = screenSharp ? 'rgba(52, 211, 153, 0.25)' : 'rgba(148, 163, 184, 0.18)';
  roundRectPath(ctx, screenX - 6, 86, 12, 240, 5);
  ctx.fill();
  ctx.strokeStyle = screenSharp ? '#34d399' : '#94a3b8';
  ctx.lineWidth = screenSharp ? 2.4 : 1.6;
  ctx.stroke();

  // 光屏上呈现的蜡烛实像（清晰或散焦模糊）
  if (res.isReal) {
    const projectedH = imgHpx * clamp(screenPos / Math.max(1, res.v), 0.35, 1.5);
    drawCandleShape(screenX, LENS_AXIS_Y, projectedH, false, screenSharp ? 0 : Math.min(7, screenErr * 1.1));
  }
  drawBadgePill(ctx, clamp(screenX, 60, BENCH_WIDTH - 52), 72, screenSharp ? '✅ 清晰实像' : '📺 光屏 (可拖动)', screenSharp ? '#34d399' : '#cbd5e1');

  // 如果实像位置不在光屏处且在画布内，淡标像点位置 v
  if (imgX !== null && imgX < BENCH_WIDTH - 24 && Math.abs(imgX - screenX) > 14) {
    ctx.fillStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.beginPath();
    ctx.arc(imgX, LENS_AXIS_Y, 4, 0, Math.PI * 2);
    ctx.fill();
    drawBadgePill(ctx, clamp(imgX, LENS_CENTER_X + 36, BENCH_WIDTH - 50), LENS_AXIS_Y - 22, `像距 v=${res.v.toFixed(1)}cm`, '#34d399');
  }

  // 左侧可拖动发光蜡烛
  drawCandleShape(objX, LENS_AXIS_Y, objHpx, false, 0);
  // 底座滑块
  ctx.fillStyle = '#fbbf24';
  roundRectPath(ctx, objX - 11, railY - 7, 22, 9, 3);
  ctx.fill();
  drawBadgePill(ctx, clamp(objX, 52, LENS_CENTER_X - 38), clamp(objTipY - 14, 24, 155), `🕯️ 蜡烛 u=${u.toFixed(1)}cm`, '#fde047');

  // 顶部薄透镜公式 HUD
  const hudStr = res.isAtFocus
    ? `u = f = ${f.toFixed(1)}cm · 平行光射出 (${res.application})`
    : `1/u + 1/v = 1/f ｜ ${res.description} (${res.application})`;
  drawBadgePill(ctx, BENCH_WIDTH / 2, 22, hudStr, '#7dd3fc');
  ctx.restore();
}

// =========================================================================
// 进阶实验台 ③ 渲染器：近视与远视眼镜矫正
// =========================================================================
function drawEyeOpticsBench() {
  const res = state.eye.result || computeEyeOptics(state.eye);
  const focusX = clamp(EYE_LENS_X + res.focalLengthMm * EYE_MM_TO_PX, EYE_LENS_X + 55, BENCH_WIDTH - 16);

  ctx.save();
  // 主光轴
  ctx.strokeStyle = 'rgba(148, 184, 232, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(18, EYE_AXIS_Y);
  ctx.lineTo(BENCH_WIDTH - 16, EYE_AXIS_Y);
  ctx.stroke();
  ctx.setLineDash([]);

  // 眼球剖面绘制（近视略长、远视略短的视觉示意 + 统一精准视网膜基准面 EYE_RETINA_X）
  const eyeCenterX = (EYE_LENS_X + EYE_RETINA_X) / 2;
  const rx = (EYE_RETINA_X - EYE_LENS_X) / 2 + 6;
  const ry = 82;

  const eyeGrad = ctx.createRadialGradient(eyeCenterX, EYE_AXIS_Y, 16, eyeCenterX, EYE_AXIS_Y, rx + 12);
  eyeGrad.addColorStop(0, 'rgba(30, 58, 138, 0.26)');
  eyeGrad.addColorStop(0.75, 'rgba(15, 23, 42, 0.65)');
  eyeGrad.addColorStop(1, 'rgba(56, 189, 248, 0.28)');
  ctx.fillStyle = eyeGrad;
  ctx.beginPath();
  ctx.ellipse(eyeCenterX, EYE_AXIS_Y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // 视神经出口
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.beginPath();
  ctx.moveTo(EYE_RETINA_X + 3, EYE_AXIS_Y - 14);
  ctx.lineTo(EYE_RETINA_X + 38, EYE_AXIS_Y - 22);
  ctx.lineTo(EYE_RETINA_X + 38, EYE_AXIS_Y + 22);
  ctx.lineTo(EYE_RETINA_X + 3, EYE_AXIS_Y + 14);
  ctx.closePath();
  ctx.fill();

  // 高亮视网膜弧面
  ctx.strokeStyle = res.focused ? '#34d399' : '#f59e0b';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.ellipse(eyeCenterX, EYE_AXIS_Y, rx - 3, ry - 4, 0, -0.78, 0.78);
  ctx.stroke();
  drawBadgePill(ctx, EYE_RETINA_X + 22, EYE_AXIS_Y + 96, '视网膜 Retina', res.focused ? '#34d399' : '#fbbf24');

  // 晶状体（近视略厚凸、远视略薄平）
  const bulge = res.eyeType === 'myopia' ? 18 : (res.eyeType === 'hyperopia' ? 10 : 14);
  const cryH = 54;
  ctx.fillStyle = 'rgba(125, 211, 252, 0.38)';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(EYE_LENS_X, EYE_AXIS_Y - cryH);
  ctx.quadraticCurveTo(EYE_LENS_X + bulge, EYE_AXIS_Y, EYE_LENS_X, EYE_AXIS_Y + cryH);
  ctx.quadraticCurveTo(EYE_LENS_X - bulge, EYE_AXIS_Y, EYE_LENS_X, EYE_AXIS_Y - cryH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawBadgePill(ctx, EYE_LENS_X, EYE_AXIS_Y + 96, `晶状体 (${res.eyeName})`, '#7dd3fc');

  // 眼前眼镜槽（可点击切换）
  if (res.lensType === 'none') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 5]);
    roundRectPath(ctx, EYE_GLASSES_X - 16, EYE_AXIS_Y - 68, 32, 136, 10);
    ctx.stroke();
    ctx.setLineDash([]);
    drawBadgePill(ctx, EYE_GLASSES_X, EYE_AXIS_Y + 96, '点击安装眼镜', '#94a3b8');
  } else if (res.lensType === 'concave') {
    const ew = 11 + Math.abs(res.glassesDiopter) * 1.2;
    const ww = 3;
    ctx.fillStyle = 'rgba(192, 132, 252, 0.34)';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(EYE_GLASSES_X - ew, EYE_AXIS_Y - 68);
    ctx.lineTo(EYE_GLASSES_X + ew, EYE_AXIS_Y - 68);
    ctx.quadraticCurveTo(EYE_GLASSES_X + ww, EYE_AXIS_Y, EYE_GLASSES_X + ew, EYE_AXIS_Y + 68);
    ctx.lineTo(EYE_GLASSES_X - ew, EYE_AXIS_Y + 68);
    ctx.quadraticCurveTo(EYE_GLASSES_X - ww, EYE_AXIS_Y, EYE_GLASSES_X - ew, EYE_AXIS_Y - 68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawBadgePill(ctx, EYE_GLASSES_X, EYE_AXIS_Y + 96, `凹透镜 ${res.glassesDiopter.toFixed(1)}D`, '#c084fc');
  } else {
    const cw = 12 + Math.abs(res.glassesDiopter) * 1.4;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(EYE_GLASSES_X, EYE_AXIS_Y - 68);
    ctx.quadraticCurveTo(EYE_GLASSES_X + cw, EYE_AXIS_Y, EYE_GLASSES_X, EYE_AXIS_Y + 68);
    ctx.quadraticCurveTo(EYE_GLASSES_X - cw, EYE_AXIS_Y, EYE_GLASSES_X, EYE_AXIS_Y - 68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawBadgePill(ctx, EYE_GLASSES_X, EYE_AXIS_Y + 96, `凸透镜 +${res.glassesDiopter.toFixed(1)}D`, '#38bdf8');
  }

  // 定格对照光路（Ghost）
  if (state.ghostSnapshot && state.ghostSnapshot.mode === 'eye') {
    const gFocusX = clamp(EYE_LENS_X + state.ghostSnapshot.result.focalLengthMm * EYE_MM_TO_PX, EYE_LENS_X + 55, BENCH_WIDTH - 16);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    for (const yOff of [-36, 0, 36]) {
      ctx.beginPath();
      ctx.moveTo(EYE_LENS_X, EYE_AXIS_Y + yOff);
      ctx.lineTo(gFocusX, EYE_AXIS_Y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // 5 束入射光线（远处平行光 / 近处发散光）→ 经过镜片偏折 → 经晶状体会聚至 focusX
  const yOffsets = [-40, -20, 0, 20, 40];
  const rayHex = res.focused ? '#34d399' : '#38bdf8';
  for (const yOff of yOffsets) {
    const startX = 24;
    const startY = res.objectMode === 'near' ? EYE_AXIS_Y : EYE_AXIS_Y + yOff;
    const yAtGlasses = res.objectMode === 'near' ? EYE_AXIS_Y + yOff * 0.72 : EYE_AXIS_Y + yOff;

    // 眼镜折射偏转：凹透镜(-D)使光线远离光轴发散，凸透镜(+D)使光线向光轴略微会聚
    const spreadShift = -res.glassesDiopter * 0.045 * (yAtGlasses - EYE_AXIS_Y);
    const yAtLens = clamp(yAtGlasses + spreadShift, EYE_AXIS_Y - 50, EYE_AXIS_Y + 50);

    drawGlowingSegment(startX, startY, EYE_GLASSES_X, yAtGlasses, rayHex, 0.85, true);
    drawGlowingSegment(EYE_GLASSES_X, yAtGlasses, EYE_LENS_X, yAtLens, rayHex, 0.9, false);

    // 眼球内从晶状体射向焦点，若焦点在视网膜前则继续穿行至视网膜形成散焦光斑
    if (focusX < EYE_RETINA_X - 2) {
      const slope = (EYE_AXIS_Y - yAtLens) / (focusX - EYE_LENS_X);
      const yAtRetina = yAtLens + slope * (EYE_RETINA_X - EYE_LENS_X);
      drawGlowingSegment(EYE_LENS_X, yAtLens, EYE_RETINA_X, yAtRetina, rayHex, 0.92, true);
    } else if (focusX > EYE_RETINA_X + 2) {
      const slope = (EYE_AXIS_Y - yAtLens) / (focusX - EYE_LENS_X);
      const yAtRetina = yAtLens + slope * (EYE_RETINA_X - EYE_LENS_X);
      drawGlowingSegment(EYE_LENS_X, yAtLens, EYE_RETINA_X, yAtRetina, rayHex, 0.92, true);
      // 视网膜后的虚延焦点线
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(EYE_RETINA_X, yAtRetina);
      ctx.lineTo(focusX, EYE_AXIS_Y);
      ctx.stroke();
      ctx.restore();
    } else {
      drawGlowingSegment(EYE_LENS_X, yAtLens, EYE_RETINA_X, EYE_AXIS_Y, '#34d399', 1.0, true);
    }
  }

  // 焦点标记点 F
  ctx.fillStyle = res.focused ? '#34d399' : '#f87171';
  ctx.shadowColor = res.focused ? '#34d399' : '#f87171';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(focusX, EYE_AXIS_Y, 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  drawBadgePill(
    ctx,
    clamp(focusX, EYE_LENS_X + 42, BENCH_WIDTH - 68),
    EYE_AXIS_Y - 26,
    res.focused ? '✅ 焦点在视网膜!' : (res.focusErrorMm < 0 ? '焦点在视网膜前' : '焦点在视网膜后'),
    res.focused ? '#34d399' : '#f87171',
  );

  // 右上角：视网膜实时成像清晰度监视窗（E 视力表）
  const boxW = 112;
  const boxH = 74;
  const bx = BENCH_WIDTH - boxW - 14;
  const by = 14;
  ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
  roundRectPath(ctx, bx, by, boxW, boxH, 10);
  ctx.fill();
  ctx.strokeStyle = res.focused ? '#34d399' : '#f59e0b';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.font = '800 10px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9eb4d4';
  ctx.fillText(`视网膜成像 ${res.clarityPct}%`, bx + boxW / 2, by + 15);

  ctx.save();
  if (!res.focused && 'filter' in ctx) {
    const blur = clamp(Math.abs(res.focusErrorMm) * 2.4, 0.6, 6.5);
    ctx.filter = `blur(${blur.toFixed(1)}px)`;
  }
  ctx.font = '900 32px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = res.focused ? '#4ade80' : '#f8fafc';
  ctx.fillText('E', bx + boxW / 2 - 16, by + 46);
  ctx.font = '24px sans-serif';
  ctx.fillText('🍎', bx + boxW / 2 + 22, by + 46);
  ctx.restore();

  // 左上角来源标注
  drawBadgePill(ctx, 88, 24, res.objectMode === 'far' ? '🏔️ 远处平行光' : '📖 近处书本光源', '#7dd3fc');
  ctx.restore();
}

// =========================================================================
// 画布层透明精密量角器圆盘绘制（当 CanvasProbe 开启时同步跟随）
// =========================================================================
function drawCanvasProtractorReticle() {
  if (!opticalProbe.isEnabled()) return;
  const { nx, ny } = opticalProbe.getNormPos();
  const cx = nx * BENCH_WIDTH;
  const cy = ny * BENCH_HEIGHT;
  const r = 56;

  ctx.save();
  ctx.translate(cx, cy);

  // 半透明量角器表盘
  ctx.fillStyle = 'rgba(7, 13, 24, 0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 内刻度圈
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, r - 12, 0, Math.PI * 2);
  ctx.stroke();

  // 360° 精密角度刻度线
  for (let deg = 0; deg < 360; deg += 10) {
    const rad = deg * DEG2RAD;
    const major = deg % 30 === 0;
    const inner = major ? r - 11 : r - 5;
    ctx.strokeStyle = major ? 'rgba(52, 211, 153, 0.85)' : 'rgba(148, 184, 232, 0.45)';
    ctx.lineWidth = major ? 1.4 : 0.9;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * inner, Math.sin(rad) * inner);
    ctx.lineTo(Math.cos(rad) * r, Math.sin(rad) * r);
    ctx.stroke();
  }

  // 十字法线与光学尺刻度
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(-r - 12, 0);
  ctx.lineTo(r + 12, 0);
  ctx.moveTo(0, -r - 12);
  ctx.lineTo(0, r + 12);
  ctx.stroke();
  ctx.setLineDash([]);

  // 0° / 90° 简标
  ctx.font = '800 9px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(253, 224, 71, 0.9)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('0°', 0, -r + 19);
  ctx.fillText('90°', r - 20, 0);
  ctx.fillText('90°', -r + 20, 0);

  ctx.restore();
}

// =========================================================================
// 公共绘图辅助函数
// =========================================================================
function drawShortestAngleArc(context, cx, cy, radius, a1, a2, color) {
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.beginPath();
  context.arc(cx, cy, radius, a1, a1 + diff, diff < 0);
  context.stroke();
}

function drawBadgePill(context, cx, cy, text, accentColor) {
  context.save();
  context.font = '800 10.5px -apple-system, sans-serif';
  const tw = context.measureText(text).width;
  const pw = tw + 12;
  const ph = 18;
  context.fillStyle = 'rgba(9, 14, 36, 0.86)';
  roundRectPath(context, cx - pw / 2, cy - ph / 2, pw, ph, 9);
  context.fill();
  context.strokeStyle = accentColor;
  context.lineWidth = 1;
  context.stroke();

  context.fillStyle = accentColor;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, cx, cy + 0.5);
  context.restore();
}

function drawSparkles(dt) {
  for (let i = state.sparkles.length - 1; i >= 0; i--) {
    const p = state.sparkles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life -= dt * 1.8;
    if (p.life <= 0) {
      state.sparkles.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.fillStyle = hexToRgba(p.hex, Math.max(0, p.life));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function roundRectPath(context, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + rr, y);
  context.arcTo(x + w, y, x + w, y + h, rr);
  context.arcTo(x + w, y + h, x, y + h, rr);
  context.arcTo(x, y + h, x, y, rr);
  context.arcTo(x, y, x + w, y, rr);
  context.closePath();
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#ffffff').replace('#', '');
  const num = parseInt(clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

let lastFrameTs = 0;
function renderFrame(ts) {
  const rawDt = lastFrameTs ? Math.min(0.05, (ts - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = ts;
  const dt = timeController.effectiveDt(rawDt);
  state.animTime += dt;

  syncCanvasDPR();
  drawOpticalBenchBackground();

  if (state.benchMode === 'snell') {
    drawSnellBench();
  } else if (state.benchMode === 'thinlens') {
    drawThinLensBench();
  } else if (state.benchMode === 'eye') {
    drawEyeOpticsBench();
  } else {
    drawWalls();
    drawGhostRaytraceOverlay();
    if (state.lastTrace) {
      drawBeams(state.lastTrace);
    }
    drawSources();
    drawOpticalElements();
    if (state.lastTrace) {
      drawSensors(state.lastTrace);
      drawProtractorOverlay(state.lastTrace);
    }
  }

  drawCanvasProtractorReticle();
  drawSparkles(rawDt);

  requestAnimationFrame(renderFrame);
}

// =========================================================================
// 按钮、控件与键盘事件绑定
// =========================================================================
dom.muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  dom.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
  dom.muteBtn.classList.toggle('active', muted);
});

dom.speakBtn.addEventListener('click', () => {
  const level = getCurrentLevel();
  sound.speak(null, level.question || SANDBOX_MODE.question);
});

dom.protractorBtn.addEventListener('click', () => {
  sound.playClick();
  state.showProtractor = !state.showProtractor;
  dom.protractorBtn.classList.toggle('active', state.showProtractor);
  dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));
});

dom.rotDec15.addEventListener('click', () => rotateSelected(-15));
dom.rotDec5.addEventListener('click', () => rotateSelected(-5));
dom.rotInc5.addEventListener('click', () => rotateSelected(5));
dom.rotInc15.addEventListener('click', () => rotateSelected(15));
dom.angleSlider.addEventListener('input', (ev) => {
  setSelectedAngle(Number(ev.target.value));
});

dom.moveLeft.addEventListener('click', () => moveSelected(-10, 0));
dom.moveRight.addEventListener('click', () => moveSelected(10, 0));
dom.moveUp.addEventListener('click', () => moveSelected(0, -10));
dom.moveDown.addEventListener('click', () => moveSelected(0, 10));

dom.submitBtn.addEventListener('click', handleValidate);

dom.hintBtn.addEventListener('click', () => {
  if (state.isSandbox) return;
  const level = LEVELS[state.currentLevelIndex];
  state.hintsUsed += 1;
  sound.playHint();
  setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  sound.speak('hint', level.hint);
});

dom.quickRecordBtn.addEventListener('click', () => {
  const row = captureOpticalDataRow();
  const count = dataNotebook.addRow(row);
  workbench.setDataBadge(count);
  sound.playClick();
  setFeedback(`📊 已将本组数据（${row.mode}：${row.inputVal} → ${row.outputVal}）写入「📊 折射曲线与记录」数据本（共 ${count} 条）！`, 'ok');
});

dom.resetBtn.addEventListener('click', () => {
  sound.playClick();
  if (state.isSandbox) loadSandbox(state.sandboxPresetIndex, false);
  else loadLevel(state.currentLevelIndex, false);
});

dom.nextBtn.addEventListener('click', () => {
  sound.playClick();
  if (state.currentLevelIndex < LEVELS.length - 1) {
    loadLevel(state.currentLevelIndex + 1, false);
  } else {
    loadSandbox(0, true);
  }
});

// 自由实验台器材箱按钮
dom.ctrlSandbox.querySelectorAll('.sb-add-btn[data-add-type]').forEach((btn) => {
  btn.addEventListener('click', () => {
    addSandboxElement(btn.dataset.addType);
  });
});

dom.sbDeleteBtn.addEventListener('click', deleteSelectedSandboxElement);

dom.sbBeamToggle.addEventListener('click', () => {
  if (!state.isSandbox || state.benchMode !== 'raytrace' || state.sources.length === 0) return;
  const src = state.sources[0];
  src.beamCount = (src.beamCount || 1) > 1 ? 1 : 5;
  src.beamSpacing = 18;
  sound.playLensChime();
  renderSandboxControls();
  recomputeAndSync(true);
});

dom.sbColorStrip.querySelectorAll('.seg-btn[data-src-color]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!state.isSandbox || state.benchMode !== 'raytrace' || state.sources.length === 0) return;
    state.sources[0].color = btn.dataset.srcColor;
    sound.playClick();
    renderSandboxControls();
    recomputeAndSync(true);
  });
});

// 进阶实验台 ①：斯涅尔水槽事件绑定
dom.ctrlSnell.querySelectorAll('[data-snell-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playLensChime();
    const map = {
      'air-water': { upper: 'air', lower: 'water', angle: 40 },
      'water-air': { upper: 'water', lower: 'air', angle: 54 },
      'glass-air': { upper: 'glass', lower: 'air', angle: 46 },
      'diamond-air': { upper: 'diamond', lower: 'air', angle: 30 },
    };
    const p = map[btn.dataset.snellPreset];
    if (!p) return;
    state.snell.upperMedium = p.upper;
    state.snell.lowerMedium = p.lower;
    state.snell.incidentDeg = p.angle;
    recomputeSnell(true);
  });
});

dom.snellN1Group.querySelectorAll('[data-snell-n1]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playClick();
    state.snell.upperMedium = btn.dataset.snellN1;
    recomputeSnell(true);
  });
});

dom.snellN2Group.querySelectorAll('[data-snell-n2]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playClick();
    state.snell.lowerMedium = btn.dataset.snellN2;
    recomputeSnell(true);
  });
});

dom.snellAngleSlider.addEventListener('input', (ev) => {
  state.snell.incidentDeg = clamp(Number(ev.target.value), 0, 85);
  recomputeSnell(true);
});
dom.snellAngDec5.addEventListener('click', () => {
  state.snell.incidentDeg = clamp(state.snell.incidentDeg - 5, 0, 85);
  sound.playClick();
  recomputeSnell(true);
});
dom.snellAngDec1.addEventListener('click', () => {
  state.snell.incidentDeg = clamp(state.snell.incidentDeg - 1, 0, 85);
  sound.playClick();
  recomputeSnell(true);
});
dom.snellAngInc1.addEventListener('click', () => {
  state.snell.incidentDeg = clamp(state.snell.incidentDeg + 1, 0, 85);
  sound.playClick();
  recomputeSnell(true);
});
dom.snellAngInc5.addEventListener('click', () => {
  state.snell.incidentDeg = clamp(state.snell.incidentDeg + 5, 0, 85);
  sound.playClick();
  recomputeSnell(true);
});

// 进阶实验台 ②：凸透镜成像光具座事件绑定
dom.ctrlThinLens.querySelectorAll('[data-lens-regime]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playLensChime();
    const f = state.thinlens.f;
    const r = btn.dataset.lensRegime;
    if (r === 'gt2f') state.thinlens.u = clamp(Number((f * 2.6).toFixed(1)), 4, 40);
    else if (r === 'eq2f') state.thinlens.u = clamp(Number((f * 2.0).toFixed(1)), 4, 40);
    else if (r === 'f2f') state.thinlens.u = clamp(Number((f * 1.45).toFixed(1)), 4, 40);
    else if (r === 'eqf') state.thinlens.u = clamp(Number(f.toFixed(1)), 4, 40);
    else if (r === 'ltf') state.thinlens.u = clamp(Number((f * 0.6).toFixed(1)), 4, 40);
    recomputeThinLens(true);
  });
});

dom.lensUSlider.addEventListener('input', (ev) => {
  state.thinlens.u = clamp(Number(ev.target.value), 4, 40);
  recomputeThinLens(true);
});
dom.lensUDec.addEventListener('click', () => {
  state.thinlens.u = clamp(state.thinlens.u - 1, 4, 40);
  sound.playClick();
  recomputeThinLens(true);
});
dom.lensUInc.addEventListener('click', () => {
  state.thinlens.u = clamp(state.thinlens.u + 1, 4, 40);
  sound.playClick();
  recomputeThinLens(true);
});
dom.lensFSlider.addEventListener('input', (ev) => {
  state.thinlens.f = clamp(Number(ev.target.value), 5, 15);
  recomputeThinLens(true);
});
dom.lensScreenSlider.addEventListener('input', (ev) => {
  state.thinlens.screenPos = clamp(Number(ev.target.value), 6, 36);
  recomputeThinLens(true);
});
dom.lensAutofocusBtn.addEventListener('click', () => {
  const r = state.thinlens.result;
  if (!r || !r.isReal || !Number.isFinite(r.v)) {
    sound.playWrong();
    setFeedback('当前为虚像或平行光状态，右侧光屏无法承接实像哦！试试把蜡烛移到 u > f 区域。', 'warn');
    return;
  }
  state.thinlens.screenPos = clamp(Number(r.v.toFixed(1)), 6, 36);
  sound.playBeamLock();
  recomputeThinLens(true);
  setFeedback(`🎯 光屏已移动至像距 v = ${r.v.toFixed(1)} cm 处，清晰实像已呈现！`, 'ok');
});

// 进阶实验台 ③：人眼屈光矫正事件绑定
dom.eyeTypeGroup.querySelectorAll('[data-eye-type]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playClick();
    state.eye.eyeType = btn.dataset.eyeType;
    recomputeEyeOptics(true);
  });
});
dom.eyeLensGroup.querySelectorAll('[data-eye-lens]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playLensChime();
    state.eye.lensType = btn.dataset.eyeLens;
    recomputeEyeOptics(true);
  });
});
dom.eyeObjGroup.querySelectorAll('[data-eye-obj]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playClick();
    state.eye.objectMode = btn.dataset.eyeObj;
    recomputeEyeOptics(true);
  });
});
dom.eyeDiopterSlider.addEventListener('input', (ev) => {
  state.eye.lensDiopter = clamp(Number(ev.target.value), 0.5, 6.0);
  recomputeEyeOptics(true);
});
dom.eyeDDec.addEventListener('click', () => {
  state.eye.lensDiopter = clamp(state.eye.lensDiopter - 0.5, 0.5, 6.0);
  sound.playClick();
  recomputeEyeOptics(true);
});
dom.eyeDInc.addEventListener('click', () => {
  state.eye.lensDiopter = clamp(state.eye.lensDiopter + 0.5, 0.5, 6.0);
  sound.playClick();
  recomputeEyeOptics(true);
});
dom.eyeAutomatchBtn.addEventListener('click', () => {
  const cur = computeEyeOptics({ ...state.eye, lensType: 'none', lensDiopter: 0 });
  const neededD = Number((50.0 - cur.totalPowerD).toFixed(1));
  if (Math.abs(neededD) < 0.25) {
    state.eye.lensType = 'none';
  } else if (neededD < 0) {
    state.eye.lensType = 'concave';
    state.eye.lensDiopter = clamp(Math.round(Math.abs(neededD) * 2) / 2, 0.5, 6.0);
  } else {
    state.eye.lensType = 'convex';
    state.eye.lensDiopter = clamp(Math.round(Math.abs(neededD) * 2) / 2, 0.5, 6.0);
  }
  sound.playBeamLock();
  recomputeEyeOptics(true);
});

// 图表模式切换 & Tab 3 进阶实验台快捷启动卡片
dom.chartModeGroup.querySelectorAll('[data-chart-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playClick();
    state.chartMode = btn.dataset.chartMode;
    refreshLiveChart();
  });
});

dom.proBenchCards.querySelectorAll('[data-launch-bench]').forEach((card) => {
  card.addEventListener('click', () => {
    sound.playLensChime();
    const targetId = card.dataset.launchBench;
    const idx = SANDBOX_MODE.presets.findIndex((p) => p.id === targetId);
    if (idx >= 0) {
      loadSandbox(idx, false);
      workbench.setTab('control');
    }
  });
});

// 键盘操作
window.addEventListener('keydown', (ev) => {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

  const fine = ev.shiftKey;

  if (state.benchMode === 'snell') {
    const step = fine ? 0.5 : 2;
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      ev.preventDefault();
      state.snell.incidentDeg = clamp(state.snell.incidentDeg - step, 0, 85);
      recomputeSnell(true);
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      ev.preventDefault();
      state.snell.incidentDeg = clamp(state.snell.incidentDeg + step, 0, 85);
      recomputeSnell(true);
    }
    return;
  }

  if (state.benchMode === 'thinlens') {
    const step = fine ? 0.5 : 1.5;
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      ev.preventDefault();
      state.thinlens.u = clamp(state.thinlens.u + step, 4, 40);
      recomputeThinLens(true);
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      ev.preventDefault();
      state.thinlens.u = clamp(state.thinlens.u - step, 4, 40);
      recomputeThinLens(true);
    } else if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
      ev.preventDefault();
      state.thinlens.screenPos = clamp(state.thinlens.screenPos + step, 6, 36);
      recomputeThinLens(true);
    } else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') {
      ev.preventDefault();
      state.thinlens.screenPos = clamp(state.thinlens.screenPos - step, 6, 36);
      recomputeThinLens(true);
    }
    return;
  }

  if (state.benchMode === 'eye') {
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      ev.preventDefault();
      state.eye.lensDiopter = clamp(state.eye.lensDiopter - 0.5, 0.5, 6.0);
      recomputeEyeOptics(true);
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      ev.preventDefault();
      state.eye.lensDiopter = clamp(state.eye.lensDiopter + 0.5, 0.5, 6.0);
      recomputeEyeOptics(true);
    }
    return;
  }

  const sel = getSelectedElement();
  const rotStep = fine ? 1 : 5;
  const moveStep = fine ? 2 : 10;

  if (ev.key === 'Tab' && (document.activeElement === document.body || document.activeElement === dom.canvas)) {
    ev.preventDefault();
    selectNextPiece(ev.shiftKey ? -1 : 1);
    return;
  }

  if (ev.key === 'Enter' && activeTag !== 'BUTTON' && activeTag !== 'A') {
    ev.preventDefault();
    if (!state.isSandbox) handleValidate();
    return;
  }

  if (!sel) return;

  if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    if (sel.rotatable) rotateSelected(-rotStep);
    else moveSelected(-moveStep, 0);
  } else if (ev.key === 'ArrowRight') {
    ev.preventDefault();
    if (sel.rotatable) rotateSelected(rotStep);
    else moveSelected(moveStep, 0);
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    moveSelected(0, -moveStep);
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    moveSelected(0, moveStep);
  } else if (ev.key === 'w' || ev.key === 'W') {
    ev.preventDefault();
    moveSelected(0, -moveStep);
  } else if (ev.key === 's' || ev.key === 'S') {
    ev.preventDefault();
    moveSelected(0, moveStep);
  } else if (ev.key === 'a' || ev.key === 'A') {
    ev.preventDefault();
    moveSelected(-moveStep, 0);
  } else if (ev.key === 'd' || ev.key === 'D') {
    ev.preventDefault();
    moveSelected(moveStep, 0);
  } else if (ev.key === 'q' || ev.key === 'Q') {
    ev.preventDefault();
    rotateSelected(-rotStep);
  } else if (ev.key === 'e' || ev.key === 'E') {
    ev.preventDefault();
    rotateSelected(rotStep);
  }
});

// 初始化启动
loadProgress();
updateTotalStars();
loadLevel(0, false);
requestAnimationFrame(renderFrame);
