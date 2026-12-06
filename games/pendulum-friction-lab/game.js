// 摆锤与斜面摩擦实验室 (pendulum-friction-lab) - 60fps 实时单摆、斜面摩擦与弹簧测力计物理舞台
import {
  GRAVITY,
  RAMP_LENGTH_M,
  PENDULUM_MASSES,
  SURFACES,
  SURFACE_ORDER,
  PLANET_GRAVITIES,
  PLANET_ORDER,
  getPlanetGravity,
  computePendulumPeriod,
  computePendulumEnergy,
  computeT2LRegression,
  computeCartMassKg,
  computeRampRun,
  computeRampEnergy,
  computeDynamometerPull,
  computeUphillPull,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:pendulum-friction-lab';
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

function drawArrow(ctx, x1, y1, x2, y2, color, label = '', labelOffsetY = -8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  const head = 8;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
  ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();

  if (label) {
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 + labelOffsetY;
    const tw = ctx.measureText(label).width + 8;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    roundRectPath(ctx, mx - tw / 2, my - 8, tw, 16, 5);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(label, mx, my);
  }
  ctx.restore();
}

class PendulumFrictionLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showOverlays = true;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    // 单摆实时动画、红外光电门、空气阻尼与双摆虚影对比状态
    this.pendAnim = {
      phase: 0,
      simTime: 0,
      prevSin: 0,
      tockToggle: false,
      audioTicksLeft: 0,
      trail: [],
      dampingEnabled: false,
      thermalFraction: 0,
      ghost: null, // { lengthCm, massG, amplitudeDeg, planetId, gravityMs2, phase, trail }
      photogate: {
        flash: 0,
        lastCrossTime: null,
        halfPeriodSec: null,
        measuredPeriodSec: null,
        passCount: 0,
        lastSpeedMs: 0,
      },
      stopwatch: {
        running: false,
        fastMode: false,
        elapsedSec: 0,
        swings: 0,
        targetSwings: 10,
        lastCompleteSec: null,
        flashTimer: 0,
      },
    };

    // 斜面与测力计定格对比状态 + 图表/波形状态
    this.ghostRamp = null;
    this.ghostPullForceN = null;
    this.rampLogs = [];
    this.chartMode = 'law'; // 'law' | 'energy'
    this.chartConfigKey = '';
    this.energyWaveClock = 0;
    this.energyWaveSampleAccum = 0;
    this.uiEnergyThrottle = 0;
    this.liveChart = null;
    this.notebook = null;
    this.notebookSceneKey = '';
    this.workbench = null;
    this.timeCtrl = null;
    this.predictGate = null;
    this.probe = null;

    // 斜面滑行实时动画状态
    this.rampAnim = {
      state: 'idle', // idle | ramp | flat | stopped | stuck
      elapsed: 0,
      rampProgress: 0, // 0..1
      flatDistM: 0,
      wheelAngle: 0,
      shakeTimer: 0,
      runData: null,
      particles: [],
    };

    // 弹簧测力计动画状态
    this.pullAnim = {
      running: false,
      progress: 0, // 0..1
      currentForceN: 0,
      targetForceN: 0,
      wheelAngle: 0,
    };

    // 第 12 关双方案动画状态
    this.engAnim = {
      running: false,
      progress: 0,
      brakeSlideM: 0,
      carryForceN: 0,
      wheelAngle: 0,
    };

    this.bindDOM();
    this.initProKit();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src) {
    return {
      sandboxApparatus: src.sandboxApparatus || 'pendulum',
      planetId: src.planetId && PLANET_GRAVITIES[src.planetId] ? src.planetId : 'earth',
      lengthCm: Number(src.lengthCm) || 50,
      massG: Number(src.massG) || 100,
      amplitudeDeg: src.amplitudeDeg !== undefined ? Number(src.amplitudeDeg) : 10,
      pendulumLogs: Array.isArray(src.pendulumLogs) ? src.pendulumLogs.map((r) => ({ ...r })) : [],
      angleDeg: Number(src.angleDeg) || 30,
      surfaceId: src.surfaceId || 'wood',
      loadBlocks: Number(src.loadBlocks) || 0,
      hasWheels: Boolean(src.hasWheels),
      rampLaunched: Boolean(src.rampLaunched),
      testedSurfaces: Array.isArray(src.testedSurfaces) ? [...src.testedSurfaces] : [],
      testedWheels: Array.isArray(src.testedWheels) ? [...src.testedWheels] : [],
      pullMode: src.pullMode || 'horizontal',
      pullTested: Boolean(src.pullTested),
      pullLogs: Array.isArray(src.pullLogs) ? src.pullLogs.map((r) => ({ ...r })) : [],
      brakeConfig: src.brakeConfig
        ? { ...src.brakeConfig }
        : { angleDeg: 30, surfaceId: 'ice', loadBlocks: 2, hasWheels: true },
      carryConfig: src.carryConfig
        ? { ...src.carryConfig }
        : { surfaceId: 'sandpaper', loadBlocks: 2, hasWheels: false },
      engineeringTested: Boolean(src.engineeringTested),
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (this.isSandbox) {
      if (this.lab.sandboxApparatus === 'dynamometer') {
        return this.lab.pullMode === 'incline' ? 'inclinePull' : 'dynamometer';
      }
      return this.lab.sandboxApparatus;
    }
    return LEVELS[this.levelIdx].scene;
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

    this.elOverlayToggle = document.getElementById('overlay-toggle-btn');
    this.elGhostSyncBtn = document.getElementById('ghost-sync-btn');
    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-gate-mount');
    this.elLiveChartMount = document.getElementById('live-chart-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');
    this.elChartModeBar = document.getElementById('chart-mode-bar');
    this.elLawFitText = document.getElementById('law-fit-text');

    this.elDampingBtn = document.getElementById('damping-toggle-btn');
    this.elEnergyTotalBadge = document.getElementById('energy-total-badge');
    this.elEnergyEqStrip = document.getElementById('energy-eq-strip');
    this.elBarEk = document.getElementById('bar-ek');
    this.elBarEp = document.getElementById('bar-ep');
    this.elBarEth = document.getElementById('bar-eth');
    this.elBarEtot = document.getElementById('bar-etot');
    this.elValEk = document.getElementById('val-ek');
    this.elValEp = document.getElementById('val-ep');
    this.elValEth = document.getElementById('val-eth');
    this.elValEtot = document.getElementById('val-etot');

    this.elCtrlGravity = document.getElementById('ctrl-gravity');
    this.elGravityVal = document.getElementById('gravity-value');
    this.elGravityBtns = document.getElementById('gravity-buttons');

    this.elPill1 = document.getElementById('pill-primary');
    this.elPill2 = document.getElementById('pill-secondary');
    this.elPill3 = document.getElementById('pill-tertiary');

    this.elCompPanel = document.getElementById('comparison-panel');
    this.elCompTitle = document.getElementById('comparison-title');
    this.elCompThead = document.getElementById('comparison-thead');
    this.elCompTbody = document.getElementById('comparison-tbody');
    this.elClearLogBtn = document.getElementById('clear-log-btn');

    // 控件组
    this.elCtrlSandbox = document.getElementById('ctrl-sandbox-apparatus');
    this.elSandboxVal = document.getElementById('sandbox-apparatus-val');
    this.elSandboxPullModeRow = document.getElementById('sandbox-pull-mode-row');

    this.elCtrlLength = document.getElementById('ctrl-length');
    this.elLengthVal = document.getElementById('length-value');
    this.elLengthSlider = document.getElementById('length-slider');
    this.elLengthDec = document.getElementById('length-dec');
    this.elLengthInc = document.getElementById('length-inc');

    this.elCtrlMass = document.getElementById('ctrl-mass');
    this.elMassVal = document.getElementById('mass-value');
    this.elMassBtns = document.getElementById('mass-buttons');

    this.elCtrlAmp = document.getElementById('ctrl-amplitude');
    this.elAmpVal = document.getElementById('amplitude-value');
    this.elAmpSlider = document.getElementById('amplitude-slider');
    this.elAmpDec = document.getElementById('amp-dec');
    this.elAmpInc = document.getElementById('amp-inc');

    this.elCtrlPendLog = document.getElementById('ctrl-pendulum-log');
    this.elStopwatchStatus = document.getElementById('stopwatch-status');
    this.elStopwatchBtn = document.getElementById('stopwatch-btn');
    this.elQuickLogBtn = document.getElementById('quick-log-btn');

    this.elCtrlAngle = document.getElementById('ctrl-angle');
    this.elAngleVal = document.getElementById('angle-value');
    this.elAngleSlider = document.getElementById('angle-slider');
    this.elAngleDec = document.getElementById('angle-dec');
    this.elAngleInc = document.getElementById('angle-inc');

    this.elCtrlSurface = document.getElementById('ctrl-surface');
    this.elSurfaceVal = document.getElementById('surface-value');
    this.elSurfaceBtns = document.getElementById('surface-buttons');

    this.elCtrlLoad = document.getElementById('ctrl-load');
    this.elLoadVal = document.getElementById('load-value');
    this.elLoadBtns = document.getElementById('load-buttons');

    this.elCtrlWheels = document.getElementById('ctrl-wheels');
    this.elWheelsVal = document.getElementById('wheels-value');
    this.elWheelsOffBtn = document.getElementById('wheels-off-btn');
    this.elWheelsOnBtn = document.getElementById('wheels-on-btn');

    this.elCtrlLaunch = document.getElementById('ctrl-launch');
    this.elLaunchBtn = document.getElementById('launch-ramp-btn');

    this.elCtrlPull = document.getElementById('ctrl-pull');
    this.elPullBtn = document.getElementById('pull-test-btn');

    this.elCtrlEng = document.getElementById('ctrl-engineering');
    this.elEngBrakeVal = document.getElementById('eng-brake-val');
    this.elEngCarryVal = document.getElementById('eng-carry-val');
    this.elEngBrakeSurfaces = document.getElementById('eng-brake-surfaces');
    this.elEngCarrySurfaces = document.getElementById('eng-carry-surfaces');
    this.elEngTestBtn = document.getElementById('eng-test-btn');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleK = [1, 2, 3, 4].map((n) => document.getElementById(`tele-k${n}`));
    this.elTeleV = [1, 2, 3, 4].map((n) => document.getElementById(`tele-v${n}`));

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

  initProKit() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'PHY-05',
      discipline: '力学与能量',
      tabs: {
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 力学操控',
          data: '📊 能量与T²曲线',
          guide: '📖 伽利略定律与记录',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.syncChart(true);
            this.syncLiveEnergyUI();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 60,
      allowSnapshot: true,
      allowProbeToggle: true,
      snapshotLabel: '定格对比',
      probeLabel: '量角探针',
      spaceKey: false,
      onChange: () => {
        this.syncLiveEnergyUI();
      },
      onStep: (stepDt) => {
        this.time += stepDt;
        this.update(stepDt, true);
        this.render();
        this.syncLiveEnergyUI();
        if (this.probe?.isEnabled()) this.probe.refresh();
      },
      onSnapshot: (active) => this.handleSnapshotToggle(active),
      onProbeToggle: (active) => {
        sound.playClick();
        this.probe?.setEnabled(active);
        if (active) this.probe?.refresh();
      },
    });

    this.predictGate = createPredictGate(this.elPredictMount, {
      prompt: '动手前先预测一下实验现象吧！',
      options: [],
      onLock: () => sound.playClick(),
    });

    this.probe = createCanvasProbe(this.canvas, {
      label: '量角/速度探针',
      style: 'protractor',
      enabled: false,
      defaultPos: { nx: 0.34, ny: 0.56 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '实验数据记录本',
      labTitle: '摆锤与斜面摩擦实验室 (PHY-05)',
      maxRows: 30,
      columns: this.getNotebookColumns('pendulum'),
      onRecord: () => this.recordCurrentSnapshotToNotebook(),
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
      onClear: () => {
        if (this._suppressNotebookClear) return;
        const scene = this.activeScene();
        if (scene === 'pendulum') this.lab.pendulumLogs = [];
        else if (scene === 'ramp') this.rampLogs = [];
        else if (scene === 'dynamometer' || scene === 'inclinePull') this.lab.pullLogs = [];
        this.syncUI();
      },
    });
  }

  getNotebookColumns(scene) {
    if (scene === 'pendulum') {
      return [
        { key: 'lengthCm', label: '摆长 L', unit: 'cm' },
        { key: 'massG', label: '质量 m', unit: 'g' },
        { key: 'planet', label: '星球 g', unit: 'm/s²' },
        { key: 'tenSwingsSec', label: '10次用时', unit: 's' },
        { key: 'periodSec', label: '周期 T', unit: 's' },
        { key: 'tSquared', label: 'T²', unit: 's²' },
      ];
    }
    if (scene === 'ramp') {
      return [
        { key: 'surface', label: '表面材质' },
        { key: 'angleDeg', label: '倾角 θ', unit: '°' },
        { key: 'mode', label: '方式' },
        { key: 'speedMs', label: '坡底速', unit: 'm/s' },
        { key: 'slideDistanceM', label: '滑行 s', unit: 'm' },
        { key: 'frictionForceN', label: 'Ff', unit: 'N' },
      ];
    }
    if (scene === 'inclinePull') {
      return [
        { key: 'angleDeg', label: '倾角 θ', unit: '°' },
        { key: 'surface', label: '材质' },
        { key: 'mode', label: '方式' },
        { key: 'uphillForceN', label: '上拉 F', unit: 'N' },
        { key: 'savedPct', label: '省力', unit: '%' },
      ];
    }
    return [
      { key: 'surface', label: '表面材质' },
      { key: 'massKg', label: '质量 m', unit: 'kg' },
      { key: 'mode', label: '方式' },
      { key: 'muEff', label: '有效 μ' },
      { key: 'pullForceN', label: '拉力 F', unit: 'N' },
    ];
  }

  makeNotebookRowFromPendulum(p) {
    const planet = getPlanetGravity(p.planetId);
    return {
      lengthCm: p.lengthCm,
      massG: p.massG,
      planet: `${planet.emoji}${p.gravityMs2.toFixed(2)}`,
      tenSwingsSec: p.tenSwingsSec.toFixed(2),
      periodSec: p.periodSec.toFixed(3),
      tSquared: p.periodSquaredSec2.toFixed(3),
    };
  }

  makeNotebookRowFromRamp(run) {
    const s = SURFACES[run.surfaceId] || SURFACES.wood;
    return {
      surface: `${s.emoji}${s.shortName}`,
      angleDeg: run.angleDeg,
      mode: run.hasWheels ? '🛞滚动' : '🪵滑动',
      speedMs: run.speedMs.toFixed(2),
      slideDistanceM: run.slidDown ? run.slideDistanceM.toFixed(2) : '0.00(刹停)',
      frictionForceN: run.frictionForceN.toFixed(2),
    };
  }

  makeNotebookRowFromPull(data, isIncline) {
    const s = SURFACES[data.surfaceId] || SURFACES.wood;
    if (isIncline) {
      return {
        angleDeg: data.angleDeg,
        surface: `${s.emoji}${s.shortName}`,
        mode: data.hasWheels ? '🛞滚动' : '🪵滑动',
        uphillForceN: data.uphillForceN.toFixed(2),
        savedPct: data.savesForce ? `${data.forceSavedPct.toFixed(0)}%` : '未省力',
      };
    }
    return {
      surface: `${s.emoji}${s.shortName}`,
      massKg: data.massKg.toFixed(1),
      mode: data.hasWheels ? '🛞滚动' : '🪵滑动',
      muEff: data.muEff.toFixed(3),
      pullForceN: data.pullForceN.toFixed(2),
    };
  }

  recordCurrentSnapshotToNotebook() {
    sound.playTimerChime();
    const scene = this.activeScene();
    if (scene === 'pendulum') {
      const p = computePendulumPeriod(this.lab);
      const entry = {
        lengthCm: p.lengthCm,
        massG: p.massG,
        amplitudeDeg: p.amplitudeDeg,
        planetId: p.planetId,
        gravityMs2: p.gravityMs2,
        periodSec: p.periodSec,
        tenSwingsSec: p.tenSwingsSec,
      };
      this.lab.pendulumLogs.push(entry);
      if (this.lab.pendulumLogs.length > 10) this.lab.pendulumLogs.shift();
      this.setFeedback(
        `📌 已写入记录本：${getPlanetGravity(p.planetId).emoji} L=${p.lengthCm}cm · m=${p.massG}g → T=${p.periodSec.toFixed(3)}s（T²=${p.periodSquaredSec2.toFixed(3)} s²）`,
        'ok',
      );
      const row = this.makeNotebookRowFromPendulum(p);
      setTimeout(() => this.syncUI(), 0);
      return row;
    }
    if (scene === 'ramp') {
      const run = computeRampRun(this.lab);
      this.rampLogs.push(run);
      if (this.rampLogs.length > 12) this.rampLogs.shift();
      setTimeout(() => this.syncUI(), 0);
      return this.makeNotebookRowFromRamp(run);
    }
    if (scene === 'inclinePull') {
      const u = computeUphillPull(this.lab);
      setTimeout(() => this.syncUI(), 0);
      return this.makeNotebookRowFromPull(u, true);
    }
    const d = computeDynamometerPull(this.lab);
    this.lab.pullLogs.push({
      surfaceId: d.surfaceId,
      loadBlocks: d.loadBlocks,
      massKg: d.massKg,
      hasWheels: d.hasWheels,
      pullForceN: d.pullForceN,
    });
    if (this.lab.pullLogs.length > 10) this.lab.pullLogs.shift();
    setTimeout(() => this.syncUI(), 0);
    return this.makeNotebookRowFromPull(d, false);
  }

  buildNotebookSummary(rows) {
    const scene = this.activeScene();
    if (!rows.length) {
      return '暂未记录实验数据，请先运行实验或点击「＋ 记录本次数据」采集至少 2 组对比数据。';
    }
    if (scene === 'pendulum') {
      const reg = computeT2LRegression(this.lab.pendulumLogs, { planetId: this.lab.planetId });
      const planet = getPlanetGravity(this.lab.planetId);
      if (reg.hasFit) {
        return `共记录 ${rows.length} 组单摆数据（${planet.emoji}${planet.name} g=${planet.displayG} m/s²）。T²–L 线性回归斜率 k = ${reg.slopeCm} s²/cm（R² = ${reg.rSquared}），反推重力 g ≈ ${reg.inferredGravityMs2} m/s²，验证了伽利略单摆定律 T² = (4π²/g)·L 且周期与质量无关！`;
      }
      return `共记录 ${rows.length} 组单摆数据，建议保持其他变量不变、采集不同摆长或质量的数据以验证伽利略等时性与平方根定律。`;
    }
    if (scene === 'ramp') {
      return `共采集 ${rows.length} 组斜面与摩擦跑道数据：接触面越光滑或启用小轮子（滚动摩擦）时有效 μ 显著减小，滑行距离大幅增长，同时全程满足机械能转化为热能的能量守恒。`;
    }
    return `共采集 ${rows.length} 组弹簧测力计数据：水平匀速拉动时 F拉 = Ff = μ·m·g，滚动摩擦远小于滑动摩擦，平缓斜面可显著省力。`;
  }

  syncNotebookForScene(resetRows = false) {
    if (!this.notebook) return;
    const scene = this.activeScene();
    const key = scene === 'engineering' ? 'dynamometer' : scene;
    if (resetRows || this.notebookSceneKey !== key) {
      this.notebookSceneKey = key;
      this.notebook.setColumns(this.getNotebookColumns(key));
      if (resetRows) {
        this._suppressNotebookClear = true;
        this.notebook.clear();
        this._suppressNotebookClear = false;
        if (key === 'pendulum' && this.lab.pendulumLogs.length > 0) {
          for (const log of this.lab.pendulumLogs) {
            this.notebook.addRow(this.makeNotebookRowFromPendulum(computePendulumPeriod(log)));
          }
        } else if (key === 'dynamometer' && this.lab.pullLogs.length > 0) {
          for (const log of this.lab.pullLogs) {
            this.notebook.addRow(this.makeNotebookRowFromPull(computeDynamometerPull(log), false));
          }
        }
      }
    }
    this.updateRailBadges();
  }

  updateRailBadges() {
    if (!this.workbench) return;
    const nbCount = this.notebook ? this.notebook.getRows().length : 0;
    this.workbench.setGuideBadge(nbCount);
    const scene = this.activeScene();
    const dataCount = scene === 'pendulum'
      ? this.lab.pendulumLogs.length
      : (scene === 'ramp' ? this.rampLogs.length : this.lab.pullLogs.length);
    this.workbench.setDataBadge(dataCount);
  }

  syncPredictGate(resetOnly = false) {
    if (!this.predictGate) return;
    if (this.isSandbox) {
      const app = this.lab.sandboxApparatus || 'pendulum';
      const q = SANDBOX_MODE.predictByApparatus?.[app];
      if (q) {
        this.elPredictMount.hidden = false;
        this.predictGate.setQuestion(q);
      } else {
        this.elPredictMount.hidden = true;
      }
      return;
    }
    const level = LEVELS[this.levelIdx];
    if (level?.predict) {
      this.elPredictMount.hidden = false;
      if (resetOnly) this.predictGate.reset();
      else this.predictGate.setQuestion(level.predict);
    } else {
      this.elPredictMount.hidden = true;
    }
  }

  handleSnapshotToggle(active) {
    sound.playClick();
    const scene = this.activeScene();
    if (!active) {
      this.pendAnim.ghost = null;
      this.ghostRamp = null;
      this.ghostPullForceN = null;
      this.elGhostSyncBtn.hidden = true;
      this.setFeedback('已关闭定格对比虚影。', '');
      return;
    }

    if (scene === 'pendulum') {
      const p = computePendulumPeriod(this.lab);
      const planet = getPlanetGravity(p.planetId);
      this.pendAnim.ghost = {
        lengthCm: p.lengthCm,
        massG: p.massG,
        amplitudeDeg: p.amplitudeDeg,
        planetId: p.planetId,
        gravityMs2: p.gravityMs2,
        phase: 0,
        trail: [],
      };
      this.pendAnim.phase = 0;
      this.pendAnim.trail = [];
      this.pendAnim.thermalFraction = 0;
      this.resetPhotogate();
      this.elGhostSyncBtn.hidden = false;
      sound.playTimerChime();
      this.setFeedback(
        `📌 已锁定虚影摆 A（L=${p.lengthCm}cm · ${p.massG}g · ${planet.emoji}${planet.name}）！现在调节摆锤重量、摆长或星球重力，双摆同轴实时竞速对比！`,
        'ok',
      );
    } else if (scene === 'ramp') {
      const run = computeRampRun(this.lab);
      this.ghostRamp = { ...run };
      this.elGhostSyncBtn.hidden = true;
      const s = SURFACES[run.surfaceId];
      this.setFeedback(
        `📌 已定格对比车 A（${s.emoji}${s.shortName} · ${run.angleDeg}° · ${run.hasWheels ? '滚动' : '滑动'} → ${run.slideDistanceM.toFixed(2)} m）！现在切换条件再放车直接对比！`,
        'ok',
      );
    } else if (scene === 'dynamometer' || scene === 'inclinePull') {
      const isIncline = scene === 'inclinePull';
      const data = isIncline ? computeUphillPull(this.lab) : computeDynamometerPull(this.lab);
      this.ghostPullForceN = isIncline ? data.uphillForceN : data.pullForceN;
      this.elGhostSyncBtn.hidden = true;
      this.setFeedback(
        `📌 已锁定参考拉力 A = ${this.ghostPullForceN.toFixed(2)} N！切换材质、配重、倾角或轮子后再拉测即可直观比较省力效果！`,
        'ok',
      );
    }
  }

  resyncGhostPendulum() {
    if (!this.pendAnim.ghost) return;
    this.pendAnim.phase = 0;
    this.pendAnim.ghost.phase = 0;
    this.pendAnim.trail = [];
    this.pendAnim.ghost.trail = [];
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
  }

  resetPhotogate() {
    const pg = this.pendAnim.photogate;
    pg.flash = 0;
    pg.lastCrossTime = null;
    pg.halfPeriodSec = null;
    pg.measuredPeriodSec = null;
    pg.passCount = 0;
    pg.lastSpeedMs = 0;
  }

  setPlanetGravity(planetId) {
    if (!PLANET_GRAVITIES[planetId]) return;
    if (this.lab.planetId === planetId) return;
    sound.playClick();
    this.lab.planetId = planetId;
    this.stopStopwatch();
    this.resetPhotogate();
    this.pendAnim.trail = [];
    this.pendAnim.thermalFraction = 0;
    if (this.pendAnim.ghost) this.resyncGhostPendulum();
    this.lab.rampLaunched = false;
    this.lab.pullTested = false;
    this.resetRampAnim();
    this.resetPullAnim();

    const planet = getPlanetGravity(planetId);
    if (this.isSandbox && this.activeScene() === 'pendulum' && planetId === 'moon') {
      this.predictGate?.reveal('slower');
    }
    this.setFeedback(
      `🪐 已切换至${planet.emoji}${planet.name}（g = ${planet.displayG} m/s²）：${planet.desc}！`,
      'ok',
    );
    this.syncUI();
  }

  computeCurrentEnergy() {
    const scene = this.activeScene();
    if (scene === 'pendulum') {
      const e = computePendulumEnergy({
        lengthCm: this.lab.lengthCm,
        massG: this.lab.massG,
        amplitudeDeg: this.lab.amplitudeDeg,
        phase: this.pendAnim.phase,
        planetId: this.lab.planetId,
        thermalFraction: this.pendAnim.dampingEnabled ? this.pendAnim.thermalFraction : 0,
      });
      return {
        unit: 'mJ',
        scale: 1000,
        kinetic: e.kineticJ * 1000,
        potential: e.potentialJ * 1000,
        thermal: e.thermalJ * 1000,
        total: e.totalJ * 1000,
        kineticPct: e.kineticPct,
        potentialPct: e.potentialPct,
        thermalPct: e.thermalPct,
        raw: e,
      };
    }
    if (scene === 'ramp') {
      const a = this.rampAnim;
      const e = computeRampEnergy({
        angleDeg: this.lab.angleDeg,
        surfaceId: this.lab.surfaceId,
        loadBlocks: this.lab.loadBlocks,
        hasWheels: this.lab.hasWheels,
        stage: a.state,
        rampProgress: a.rampProgress,
        flatDistM: a.flatDistM,
        planetId: this.lab.planetId,
      });
      return {
        unit: 'J',
        scale: 1,
        kinetic: e.kineticJ,
        potential: e.potentialJ,
        thermal: e.thermalJ,
        total: e.totalJ,
        kineticPct: e.kineticPct,
        potentialPct: e.potentialPct,
        thermalPct: e.thermalPct,
        raw: e,
      };
    }
    if (scene === 'inclinePull') {
      const u = computeUphillPull(this.lab);
      const frac = this.pullAnim.running ? this.pullAnim.progress : (this.lab.pullTested ? 1 : 0);
      const rad = (u.angleDeg * Math.PI) / 180;
      const totalWork = u.uphillForceN * RAMP_LENGTH_M;
      const ep = u.liftWeightN * Math.sin(rad) * RAMP_LENGTH_M * frac;
      const eth = Math.max(0, totalWork * frac - ep);
      const total = Math.max(0.01, totalWork);
      return {
        unit: 'J',
        scale: 1,
        kinetic: 0,
        potential: ep,
        thermal: eth,
        total: totalWork * frac,
        kineticPct: 0,
        potentialPct: clamp((ep / total) * 100, 0, 100),
        thermalPct: clamp((eth / total) * 100, 0, 100),
        raw: { speedMs: this.pullAnim.running ? 0.5 : 0, heightM: Math.sin(rad) * RAMP_LENGTH_M * frac },
      };
    }
    const d = computeDynamometerPull(this.lab);
    const frac = this.pullAnim.running ? this.pullAnim.progress : (this.lab.pullTested ? 1 : 0);
    const work = d.pullForceN * 1.0 * frac;
    return {
      unit: 'J',
      scale: 1,
      kinetic: this.pullAnim.running ? 0.08 : 0,
      potential: 0,
      thermal: work,
      total: work + (this.pullAnim.running ? 0.08 : 0),
      kineticPct: this.pullAnim.running ? 10 : 0,
      potentialPct: 0,
      thermalPct: clamp(frac * 100, 0, 100),
      raw: { speedMs: this.pullAnim.running ? 0.45 : 0, heightM: 0 },
    };
  }

  syncLiveEnergyUI() {
    if (!this.elBarEk) return;
    const scene = this.activeScene();
    this.elDampingBtn.hidden = scene !== 'pendulum';
    const e = this.computeCurrentEnergy();
    const fmt = (v) => (e.unit === 'mJ' ? v.toFixed(1) : v.toFixed(2));

    this.elBarEk.style.height = `${clamp(e.kineticPct, 0, 100).toFixed(1)}%`;
    this.elBarEp.style.height = `${clamp(e.potentialPct, 0, 100).toFixed(1)}%`;
    this.elBarEth.style.height = `${clamp(e.thermalPct, 0, 100).toFixed(1)}%`;
    const totPct = e.total > 1e-6 ? 100 : 0;
    this.elBarEtot.style.height = `${totPct}%`;

    this.elValEk.textContent = fmt(e.kinetic);
    this.elValEp.textContent = fmt(e.potential);
    this.elValEth.textContent = fmt(e.thermal);
    this.elValEtot.textContent = fmt(e.total);
    this.elEnergyTotalBadge.textContent = `E总 ${fmt(e.total)} ${e.unit}`;

    if (scene === 'pendulum') {
      this.elEnergyEqStrip.textContent = `Ek ${e.kineticPct.toFixed(0)}% + Ep ${e.potentialPct.toFixed(0)}% + Eth ${e.thermalPct.toFixed(0)}% = 100% · v = ${e.raw.speedMs.toFixed(2)} m/s`;
    } else if (scene === 'ramp') {
      this.elEnergyEqStrip.textContent = `势能→动能→热能：Ek ${e.kineticPct.toFixed(0)}% + Ep ${e.potentialPct.toFixed(0)}% + Eth ${e.thermalPct.toFixed(0)}% = 100%`;
    } else if (scene === 'inclinePull') {
      this.elEnergyEqStrip.textContent = `拉动做功转化为重力势能 Ep (${fmt(e.potential)} J) 与摩擦热 Eth (${fmt(e.thermal)} J)`;
    } else {
      this.elEnergyEqStrip.textContent = `水平匀速拉动：拉力做功克服摩擦全部转化为热能 Eth = ${fmt(e.thermal)} J`;
    }
  }

  sampleProbeAt(nx, ny) {
    const lx = nx * W;
    const ly = ny * H;
    const scene = this.activeScene();

    if (scene === 'pendulum') {
      const p = computePendulumPeriod(this.lab);
      const e = computePendulumEnergy({
        lengthCm: this.lab.lengthCm,
        massG: this.lab.massG,
        amplitudeDeg: this.lab.amplitudeDeg,
        phase: this.pendAnim.phase,
        planetId: this.lab.planetId,
        thermalFraction: this.pendAnim.dampingEnabled ? this.pendAnim.thermalFraction : 0,
      });
      const pivotX = 212;
      const pivotY = 60;
      const lenPx = 68 + ((p.lengthCm - 15) / 105) * 168;
      const angleRad = (e.angleDeg * Math.PI) / 180;
      const bobX = pivotX + Math.sin(angleRad) * lenPx;
      const bobY = pivotY + Math.cos(angleRad) * lenPx;
      const distBob = Math.hypot(lx - bobX, ly - bobY);
      const distGate = Math.hypot(lx - pivotX, ly - (pivotY + lenPx));

      if (distBob <= 42) {
        return {
          valueText: `θ=${e.angleDeg.toFixed(1)}° · v=${e.speedMs.toFixed(2)} m/s`,
          subText: `高度 h=${(e.heightM * 100).toFixed(2)} cm · Ek ${(e.kineticJ * 1000).toFixed(1)} mJ`,
          accent: '#38bdf8',
        };
      }
      if (distGate <= 34) {
        const pg = this.pendAnim.photogate;
        const tStr = pg.measuredPeriodSec ? `${pg.measuredPeriodSec.toFixed(3)} s` : `${p.periodSec.toFixed(3)} s`;
        return {
          valueText: `光电门 T = ${tStr}`,
          subText: `最低点峰值速 v_max = ${e.maxSpeedMs.toFixed(2)} m/s`,
          accent: '#f87171',
        };
      }
      const dx = lx - pivotX;
      const dy = Math.max(8, ly - pivotY);
      const probeDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
      const distPivot = Math.hypot(dx, dy);
      const estCm = clamp(15 + ((distPivot - 68) / 168) * 105, 5, 160);
      return {
        valueText: `量角 θ = ${probeDeg.toFixed(1)}°`,
        subText: `距枢轴 ≈ ${estCm.toFixed(0)} cm · 瞬时摆速 ${e.speedMs.toFixed(2)} m/s`,
        accent: '#34d399',
      };
    }

    if (scene === 'ramp') {
      const run = computeRampRun(this.lab);
      const a = this.rampAnim;
      const e = computeRampEnergy({
        angleDeg: this.lab.angleDeg,
        surfaceId: this.lab.surfaceId,
        loadBlocks: this.lab.loadBlocks,
        hasWheels: this.lab.hasWheels,
        stage: a.state,
        rampProgress: a.rampProgress,
        flatDistM: a.flatDistM,
        planetId: this.lab.planetId,
      });
      const floorY = 292;
      const footX = 186;
      const trackSpanPx = 424;
      const trackMaxM = this.getTrackMaxM(run);

      if (lx < footX) {
        return {
          valueText: `斜面倾角 θ = ${run.angleDeg}°`,
          subText: `当前高度 h=${(e.heightM * 100).toFixed(1)} cm · v=${e.speedMs.toFixed(2)} m/s`,
          accent: '#fbbf24',
        };
      }
      const distM = clamp(((lx - footX) / trackSpanPx) * trackMaxM, 0, trackMaxM);
      return {
        valueText: `刻度 x = ${distM.toFixed(2)} m`,
        subText: `有效 μ=${run.muEff.toFixed(3)} · Ff=${run.frictionForceN.toFixed(2)} N · v=${e.speedMs.toFixed(2)} m/s`,
        accent: '#38bdf8',
      };
    }

    if (scene === 'inclinePull') {
      const u = computeUphillPull(this.lab);
      return {
        valueText: `坡角 ${u.angleDeg}° · F=${u.uphillForceN.toFixed(2)} N`,
        subText: `竖直重 G=${u.liftWeightN.toFixed(2)} N · ${u.savesForce ? `省力 ${u.forceSavedPct.toFixed(0)}%` : '未省力'}`,
        accent: '#2dd4bf',
      };
    }

    const d = computeDynamometerPull(this.lab);
    return {
      valueText: `拉力 F = ${d.pullForceN.toFixed(2)} N`,
      subText: `μ=${d.muEff.toFixed(3)} · m=${d.massKg.toFixed(1)} kg · N=${d.normalForceN.toFixed(1)} N`,
      accent: '#2dd4bf',
    };
  }

  getDesiredChartKey() {
    const scene = this.activeScene();
    if (scene === 'pendulum') {
      return this.chartMode === 'energy' ? 'pendulum:energy' : 'pendulum:law';
    }
    if (scene === 'ramp') {
      const cfg = this.currentConfig();
      return (!this.isSandbox && cfg.id === 5) ? 'ramp:surface' : 'ramp:angle';
    }
    return scene;
  }

  ensureLiveChart() {
    if (!this.elLiveChartMount) return;
    const key = this.getDesiredChartKey();
    if (this.liveChart && this.chartConfigKey === key) return;

    this.liveChart?.destroy();
    this.chartConfigKey = key;

    if (key === 'pendulum:law') {
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '伽利略 T²–L 直线定律',
        xLabel: '摆长 L',
        xUnit: 'cm',
        yLabel: 'T²',
        yUnit: 's²',
        type: 'line',
        xRange: [10, 125],
        height: 192,
        series: [
          { id: 'theory', label: '理论直线 4π²L/g', color: '#d97706', dashed: true },
          { id: 'measured', label: '实测记录', color: '#1d4ed8' },
          { id: 'current', label: '当前摆长', color: '#06b6d4' },
        ],
      });
    } else if (key === 'pendulum:energy') {
      this.energyWaveClock = 0;
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '实时机械能波形 E(t)',
        xLabel: '时间 t',
        xUnit: 's',
        yLabel: '能量',
        yUnit: 'mJ',
        type: 'line',
        height: 192,
        maxPoints: 140,
        series: [
          { id: 'ek', label: '动能 Ek', color: '#06b6d4' },
          { id: 'ep', label: '势能 Ep', color: '#d97706' },
          { id: 'eth', label: '热能 Eth', color: '#e11d48', dashed: true },
        ],
      });
    } else if (key === 'ramp:surface') {
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '粗糙度 μ vs 滑行距离',
        xLabel: '有效 μ',
        xUnit: '',
        yLabel: '滑行 s',
        yUnit: 'm',
        type: 'line',
        xRange: [0.04, 0.82],
        height: 192,
        series: [
          { id: 'theory', label: '理论曲线', color: '#d97706', dashed: true },
          { id: 'measured', label: '已测材质', color: '#1d4ed8' },
          { id: 'current', label: '当前材质', color: '#06b6d4' },
        ],
      });
    } else if (key === 'ramp:angle') {
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '斜面倾角 θ vs 滑行距离',
        xLabel: '倾角 θ',
        xUnit: '°',
        yLabel: '滑行 s',
        yUnit: 'm',
        type: 'line',
        xRange: [10, 45],
        height: 192,
        series: [
          { id: 'theory', label: '当前表面理论曲线', color: '#d97706', dashed: true },
          { id: 'measured', label: '实测滑行', color: '#1d4ed8' },
          { id: 'current', label: '当前倾角', color: '#06b6d4' },
        ],
      });
    } else if (key === 'inclinePull') {
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '斜面倾角 θ vs 上坡拉力',
        xLabel: '倾角 θ',
        xUnit: '°',
        yLabel: '拉力 F',
        yUnit: 'N',
        type: 'line',
        xRange: [10, 45],
        height: 192,
        series: [
          { id: 'weight', label: '竖直重力 G', color: '#dc2626', dashed: true },
          { id: 'theory', label: '斜面上拉 F(θ)', color: '#0f766e' },
          { id: 'current', label: '当前设置', color: '#1d4ed8' },
        ],
      });
    } else {
      this.liveChart = createLiveChart(this.elLiveChartMount, {
        title: '质量 m vs 滑动摩擦力 Ff',
        xLabel: '总质量 m',
        xUnit: 'kg',
        yLabel: '摩擦力 Ff',
        yUnit: 'N',
        type: 'line',
        xRange: [0.4, 2.2],
        height: 192,
        series: [
          { id: 'theory', label: '理论 Ff = μmg', color: '#d97706', dashed: true },
          { id: 'measured', label: '实测读数', color: '#0f766e' },
          { id: 'current', label: '当前设置', color: '#1d4ed8' },
        ],
      });
    }
  }

  syncChart(forceRender = false) {
    const scene = this.activeScene();
    if (this.elChartModeBar) {
      this.elChartModeBar.hidden = scene !== 'pendulum';
      this.elChartModeBar.querySelectorAll('[data-chart-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.chartMode === this.chartMode);
      });
    }
    this.ensureLiveChart();
    if (!this.liveChart) return;

    const key = this.chartConfigKey;
    if (key === 'pendulum:law') {
      const reg = computeT2LRegression(this.lab.pendulumLogs, { planetId: this.lab.planetId });
      const cur = computePendulumPeriod(this.lab);
      const planet = getPlanetGravity(this.lab.planetId);
      this.liveChart.setSeriesData('theory', reg.theoreticalLine);
      this.liveChart.setSeriesData('measured', reg.points.map((pt) => ({ x: pt.x, y: pt.y })));
      this.liveChart.setSeriesData('current', [{ x: cur.lengthCm, y: cur.periodSquaredSec2 }]);

      if (this.elLawFitText) {
        if (reg.hasFit) {
          this.elLawFitText.textContent = `${planet.emoji}${planet.name}（g=${planet.displayG} m/s²）：理论斜率 ${reg.theoreticalSlopeCm} s²/cm ｜ 实测拟合斜率 ${reg.slopeCm} s²/cm（R² = ${reg.rSquared}），完美验证 T² ∝ L！`;
        } else {
          this.elLawFitText.textContent = `${planet.emoji}${planet.name}（g=${planet.displayG} m/s²）：T² = ${reg.theoreticalSlopeCm}·L（s²/cm）。多测 2 个不同摆长，亲眼看数据点连成直线！`;
        }
      }
    } else if (key === 'pendulum:energy') {
      if (this.elLawFitText) {
        this.elLawFitText.textContent = '动能 Ek（青）与重力势能 Ep（橙）相位严格相反：最低点 Ek 最大、最高点 Ep 最大，总能量保持守恒！';
      }
      if (forceRender) this.liveChart.render();
    } else if (key === 'ramp:surface') {
      const theoryPts = [];
      for (const id of SURFACE_ORDER) {
        const r = computeRampRun({
          angleDeg: this.lab.angleDeg,
          surfaceId: id,
          loadBlocks: this.lab.loadBlocks,
          hasWheels: this.lab.hasWheels,
          planetId: this.lab.planetId,
        });
        theoryPts.push({ x: r.muEff, y: r.slideDistanceM });
      }
      theoryPts.sort((a, b) => a.x - b.x);
      const measuredPts = this.lab.testedSurfaces.map((id) => {
        const r = computeRampRun({
          angleDeg: this.lab.angleDeg,
          surfaceId: id,
          loadBlocks: this.lab.loadBlocks,
          hasWheels: this.lab.hasWheels,
          planetId: this.lab.planetId,
        });
        return { x: r.muEff, y: r.slideDistanceM };
      }).sort((a, b) => a.x - b.x);
      const curR = computeRampRun(this.lab);
      this.liveChart.setSeriesData('theory', theoryPts);
      this.liveChart.setSeriesData('measured', measuredPts);
      this.liveChart.setSeriesData('current', [{ x: curR.muEff, y: curR.slideDistanceM }]);
      if (this.elLawFitText) {
        this.elLawFitText.textContent = `倾角 ${curR.angleDeg}° 下：有效摩擦系数 μ 越大，摩擦力 Ff 越大，平地滑行距离 s 越短；粗砂纸上甚至会直接在斜坡刹停！`;
      }
    } else if (key === 'ramp:angle') {
      const theoryPts = [];
      for (let ang = 10; ang <= 45; ang += 5) {
        const r = computeRampRun({
          angleDeg: ang,
          surfaceId: this.lab.surfaceId,
          loadBlocks: this.lab.loadBlocks,
          hasWheels: this.lab.hasWheels,
          planetId: this.lab.planetId,
        });
        theoryPts.push({ x: ang, y: r.slideDistanceM });
      }
      const measuredPts = this.rampLogs
        .filter((r) => r.surfaceId === this.lab.surfaceId && r.hasWheels === this.lab.hasWheels)
        .map((r) => ({ x: r.angleDeg, y: r.slideDistanceM }))
        .sort((a, b) => a.x - b.x);
      const curR = computeRampRun(this.lab);
      this.liveChart.setSeriesData('theory', theoryPts);
      this.liveChart.setSeriesData('measured', measuredPts);
      this.liveChart.setSeriesData('current', [{ x: curR.angleDeg, y: curR.slideDistanceM }]);
      if (this.elLawFitText) {
        const s = SURFACES[curR.surfaceId];
        this.elLawFitText.textContent = `${s.emoji}${s.name}（${curR.hasWheels ? '🛞滚动' : '🪵滑动'}，μ=${curR.muEff.toFixed(3)}）：点右上角「📌 锁定参考线」再切换轮子或材质，两条曲线差别一目了然！`;
      }
    } else if (key === 'inclinePull') {
      const curU = computeUphillPull(this.lab);
      const weightLine = [{ x: 10, y: curU.liftWeightN }, { x: 45, y: curU.liftWeightN }];
      const curvePts = [];
      for (let ang = 10; ang <= 45; ang += 5) {
        const u = computeUphillPull({ ...this.lab, angleDeg: ang });
        curvePts.push({ x: ang, y: u.uphillForceN });
      }
      this.liveChart.setSeriesData('weight', weightLine);
      this.liveChart.setSeriesData('theory', curvePts);
      this.liveChart.setSeriesData('current', [{ x: curU.angleDeg, y: curU.uphillForceN }]);
      if (this.elLawFitText) {
        this.elLawFitText.textContent = `蓝线低于红虚线（G = ${curU.liftWeightN.toFixed(1)} N）的区域代表斜面省力！当前倾角 ${curU.angleDeg}° 需 ${curU.uphillForceN.toFixed(2)} N。`;
      }
    } else {
      const cfgSource = scene === 'engineering' ? this.lab.carryConfig : this.lab;
      const theoryPts = [0, 1, 2, 3].map((b) => {
        const d = computeDynamometerPull({ ...cfgSource, loadBlocks: b });
        return { x: d.massKg, y: d.pullForceN };
      });
      const measuredPts = this.lab.pullLogs
        .map((log) => {
          const d = computeDynamometerPull(log);
          return { x: d.massKg, y: d.pullForceN };
        })
        .sort((a, b) => a.x - b.x);
      const curD = computeDynamometerPull(cfgSource);
      this.liveChart.setSeriesData('theory', theoryPts);
      this.liveChart.setSeriesData('measured', measuredPts);
      this.liveChart.setSeriesData('current', [{ x: curD.massKg, y: curD.pullForceN }]);
      if (this.elLawFitText) {
        this.elLawFitText.textContent = `Ff = μ·m·g 呈完美过原点直线：质量翻倍，摩擦力与水平匀速拉力严格翻倍（当前 μ = ${curD.muEff.toFixed(3)}）！`;
      }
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
      sound.speak(this.isSandbox ? 'sandbox' : null, cfg.question);
    });

    this.elOverlayToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleOverlays();
    });

    this.elGhostSyncBtn.addEventListener('click', () => {
      sound.playClick();
      this.resyncGhostPendulum();
      sound.playTick(false);
      this.setFeedback('🔁 虚影摆 A 与实时摆 B 已从同一摆角同步齐放！', 'ok');
    });

    this.elDampingBtn.addEventListener('click', () => {
      sound.playClick();
      this.pendAnim.dampingEnabled = !this.pendAnim.dampingEnabled;
      this.pendAnim.thermalFraction = 0;
      this.elDampingBtn.classList.toggle('active', this.pendAnim.dampingEnabled);
      this.elDampingBtn.setAttribute('aria-pressed', String(this.pendAnim.dampingEnabled));
      this.elDampingBtn.textContent = this.pendAnim.dampingEnabled ? '🌬️ 空气阻尼：开' : '🌬️ 空气阻尼：关';
      this.syncLiveEnergyUI();
    });

    this.elChartModeBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-chart-mode]');
      if (!btn) return;
      sound.playClick();
      this.chartMode = btn.dataset.chartMode === 'energy' ? 'energy' : 'law';
      this.syncChart(true);
    });

    this.elGravityBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-planet]');
      if (!btn) return;
      this.setPlanetGravity(btn.dataset.planet);
    });

    this.elClearLogBtn.addEventListener('click', () => {
      sound.playClick();
      const scene = this.activeScene();
      if (scene === 'pendulum') {
        this.lab.pendulumLogs = [];
      } else {
        this.lab.pullLogs = [];
      }
      this._suppressNotebookClear = true;
      this.notebook?.clear();
      this._suppressNotebookClear = false;
      this.syncUI();
    });

    // 沙盒装置切换
    this.elCtrlSandbox.addEventListener('click', (e) => {
      const appBtn = e.target.closest('[data-apparatus]');
      if (appBtn) {
        sound.playClick();
        this.lab.sandboxApparatus = appBtn.dataset.apparatus;
        this.clearSnapshots();
        this.resetSceneAnims();
        this.syncPredictGate();
        this.syncNotebookForScene(true);
        this.syncUI();
        return;
      }
      const modeBtn = e.target.closest('[data-pull-mode]');
      if (modeBtn) {
        sound.playClick();
        this.lab.pullMode = modeBtn.dataset.pullMode;
        this.clearSnapshots();
        this.resetPullAnim();
        this.syncNotebookForScene(true);
        this.syncUI();
      }
    });

    // 单摆长度调节
    this.elLengthSlider.addEventListener('input', () => {
      this.setPendulumLength(Number(this.elLengthSlider.value));
    });
    this.elLengthDec.addEventListener('click', () => {
      sound.playClick();
      this.setPendulumLength(this.lab.lengthCm - 5);
    });
    this.elLengthInc.addEventListener('click', () => {
      sound.playClick();
      this.setPendulumLength(this.lab.lengthCm + 5);
    });

    // 单摆质量切换
    this.elMassBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mass]');
      if (!btn) return;
      sound.playClick();
      this.lab.massG = Number(btn.dataset.mass);
      this.pendAnim.audioTicksLeft = 4;
      this.pendAnim.thermalFraction = 0;
      this.stopStopwatch();
      if (this.pendAnim.ghost) this.resyncGhostPendulum();
      this.syncUI();
    });

    // 沙盒摆幅
    this.elAmpSlider.addEventListener('input', () => {
      this.setPendulumAmplitude(Number(this.elAmpSlider.value));
    });
    this.elAmpDec.addEventListener('click', () => {
      sound.playClick();
      this.setPendulumAmplitude(this.lab.amplitudeDeg - 5);
    });
    this.elAmpInc.addEventListener('click', () => {
      sound.playClick();
      this.setPendulumAmplitude(this.lab.amplitudeDeg + 5);
    });

    // 秒表按钮
    this.elStopwatchBtn.addEventListener('click', () => this.startPendulumStopwatch(false));
    this.elQuickLogBtn.addEventListener('click', () => this.startPendulumStopwatch(true));

    // 斜面倾角
    this.elAngleSlider.addEventListener('input', () => {
      this.setRampAngle(Number(this.elAngleSlider.value));
    });
    this.elAngleDec.addEventListener('click', () => {
      sound.playClick();
      this.setRampAngle(this.lab.angleDeg - 2);
    });
    this.elAngleInc.addEventListener('click', () => {
      sound.playClick();
      this.setRampAngle(this.lab.angleDeg + 2);
    });

    // 表面材料
    this.elSurfaceBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-surface]');
      if (!btn) return;
      sound.playClick();
      this.lab.surfaceId = btn.dataset.surface;
      this.lab.rampLaunched = false;
      this.lab.pullTested = false;
      this.resetRampAnim();
      this.resetPullAnim();
      this.syncUI();
    });

    // 配重块
    this.elLoadBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-load]');
      if (!btn) return;
      sound.playClick();
      this.lab.loadBlocks = Number(btn.dataset.load);
      this.lab.rampLaunched = false;
      this.lab.pullTested = false;
      this.resetRampAnim();
      this.resetPullAnim();
      this.syncUI();
    });

    // 小轮子开关
    this.elWheelsOffBtn.addEventListener('click', () => this.setHasWheels(false));
    this.elWheelsOnBtn.addEventListener('click', () => this.setHasWheels(true));

    // 释放斜面 / 拉动测力计
    this.elLaunchBtn.addEventListener('click', () => this.launchRamp());
    this.elPullBtn.addEventListener('click', () => this.runPullTest());

    // 第 12 关综合工程面板
    this.elCtrlEng.addEventListener('click', (e) => {
      const bs = e.target.closest('[data-eng-brake-surface]');
      if (bs) {
        sound.playClick();
        this.lab.brakeConfig.surfaceId = bs.dataset.engBrakeSurface;
        this.lab.engineeringTested = false;
        this.engAnim.running = false;
        this.syncUI();
        return;
      }
      const bw = e.target.closest('[data-eng-brake-wheels]');
      if (bw) {
        sound.playClick();
        this.lab.brakeConfig.hasWheels = bw.dataset.engBrakeWheels === 'true';
        this.lab.engineeringTested = false;
        this.engAnim.running = false;
        this.syncUI();
        return;
      }
      const cs = e.target.closest('[data-eng-carry-surface]');
      if (cs) {
        sound.playClick();
        this.lab.carryConfig.surfaceId = cs.dataset.engCarrySurface;
        this.lab.engineeringTested = false;
        this.engAnim.running = false;
        this.syncUI();
        return;
      }
      const cw = e.target.closest('[data-eng-carry-wheels]');
      if (cw) {
        sound.playClick();
        this.lab.carryConfig.hasWheels = cw.dataset.engCarryWheels === 'true';
        this.lab.engineeringTested = false;
        this.engAnim.running = false;
        this.syncUI();
      }
    });
    this.elEngTestBtn.addEventListener('click', () => this.runEngineeringTest());

    // 选择题
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.syncUI();
    });

    // 画布轻点交互：在斜面/测力计场景下直接轻点触发实验
    this.canvas.addEventListener('pointerdown', () => {
      const scene = this.activeScene();
      if (scene === 'ramp') {
        this.launchRamp();
      } else if (scene === 'dynamometer' || scene === 'inclinePull') {
        this.runPullTest();
      } else if (scene === 'engineering') {
        this.runEngineeringTest();
      } else if (scene === 'pendulum' && !this.pendAnim.stopwatch.running) {
        this.pendAnim.phase = 0;
        this.pendAnim.thermalFraction = 0;
        if (this.pendAnim.ghost) this.pendAnim.ghost.phase = 0;
        this.pendAnim.audioTicksLeft = 4;
        sound.playTick(false);
      }
    });

    // 验证、提示、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.verifyMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => this.resetCurrent());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.openSandbox();
      }
    });

    // 键盘快捷操作
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.closest?.('.lk-probe-handle')) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        if (e.key === 'Enter' && !this.isSandbox) {
          e.preventDefault();
          this.verifyMission();
        }
        return;
      }
      const scene = this.activeScene();
      if (e.key === 'ArrowLeft') {
        if (scene === 'pendulum' && !this.elCtrlLength.hidden) {
          e.preventDefault();
          this.setPendulumLength(this.lab.lengthCm - 5);
        } else if ((scene === 'ramp' || scene === 'inclinePull') && !this.elCtrlAngle.hidden) {
          e.preventDefault();
          this.setRampAngle(this.lab.angleDeg - 2);
        }
      } else if (e.key === 'ArrowRight') {
        if (scene === 'pendulum' && !this.elCtrlLength.hidden) {
          e.preventDefault();
          this.setPendulumLength(this.lab.lengthCm + 5);
        } else if ((scene === 'ramp' || scene === 'inclinePull') && !this.elCtrlAngle.hidden) {
          e.preventDefault();
          this.setRampAngle(this.lab.angleDeg + 2);
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (scene === 'pendulum') this.startPendulumStopwatch(true);
        else if (scene === 'ramp') this.launchRamp();
        else if (scene === 'dynamometer' || scene === 'inclinePull') this.runPullTest();
        else if (scene === 'engineering') this.runEngineeringTest();
      } else if (e.key === 'p' || e.key === 'P') {
        if (this.timeCtrl) {
          const st = this.timeCtrl.getState();
          this.timeCtrl.setPaused(!st.paused);
        }
      } else if (e.key === 'v' || e.key === 'V') {
        this.toggleOverlays();
      } else if (e.key === 'r' || e.key === 'R') {
        this.resetCurrent();
      } else if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        this.verifyMission();
      }
    });
  }

  clearSnapshots() {
    this.pendAnim.ghost = null;
    this.ghostRamp = null;
    this.ghostPullForceN = null;
    if (this.elGhostSyncBtn) this.elGhostSyncBtn.hidden = true;
    this.timeCtrl?.setSnapshotActive(false);
  }

  toggleOverlays() {
    this.showOverlays = !this.showOverlays;
    this.elOverlayToggle.classList.toggle('active', this.showOverlays);
    this.elOverlayToggle.setAttribute('aria-pressed', String(this.showOverlays));
    this.elOverlayToggle.textContent = this.showOverlays ? '📐 矢量与轨迹：开' : '📐 矢量与轨迹：关';
  }

  setPendulumLength(val) {
    const clamped = clamp(Math.round(Number(val) || 50), 15, 120);
    if (clamped === this.lab.lengthCm) return;
    this.lab.lengthCm = clamped;
    this.pendAnim.audioTicksLeft = 4;
    this.pendAnim.trail = [];
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    this.stopStopwatch();
    if (this.pendAnim.ghost) this.resyncGhostPendulum();
    this.syncUI();
  }

  setPendulumAmplitude(val) {
    const clamped = clamp(Math.round(Number(val) || 10), 5, 35);
    if (clamped === this.lab.amplitudeDeg) return;
    this.lab.amplitudeDeg = clamped;
    this.pendAnim.trail = [];
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    this.stopStopwatch();
    if (this.pendAnim.ghost) this.resyncGhostPendulum();
    this.syncUI();
  }

  setRampAngle(val) {
    const clamped = clamp(Math.round(Number(val) || 30), 10, 45);
    if (clamped === this.lab.angleDeg) return;
    this.lab.angleDeg = clamped;
    this.lab.rampLaunched = false;
    this.lab.pullTested = false;
    this.resetRampAnim();
    this.resetPullAnim();
    this.syncUI();
  }

  setHasWheels(flag) {
    sound.playClick();
    this.lab.hasWheels = Boolean(flag);
    this.lab.rampLaunched = false;
    this.lab.pullTested = false;
    this.resetRampAnim();
    this.resetPullAnim();
    this.syncUI();
  }

  stopStopwatch() {
    const sw = this.pendAnim.stopwatch;
    sw.running = false;
    sw.fastMode = false;
    sw.elapsedSec = 0;
    sw.swings = 0;
  }

  startPendulumStopwatch(fastMode = false) {
    sound.playClick();
    if (this.timeCtrl?.getState().paused) {
      this.timeCtrl.setPaused(false);
    }
    const sw = this.pendAnim.stopwatch;
    this.pendAnim.phase = 0;
    this.pendAnim.prevSin = 0;
    this.pendAnim.tockToggle = false;
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    if (this.pendAnim.ghost) this.pendAnim.ghost.phase = 0;
    sw.running = true;
    sw.fastMode = Boolean(fastMode);
    sw.elapsedSec = 0;
    sw.swings = 0;
    sw.lastCompleteSec = null;
    sw.flashTimer = 0;

    if (this.reducedMotion && fastMode) {
      this.completePendulumMeasurement();
      return;
    }

    this.setFeedback(
      fastMode
        ? '⚡ 正在高速完成 10 次光电门摆动计时并写入对比记录表与记录本...'
        : '⏱️ 光电门与实时秒表已启动！可用下方 0.25× 慢动作观察摆锤穿过红外光束的瞬间！',
      '',
    );
    this.syncUI();
  }

  completePendulumMeasurement() {
    const sw = this.pendAnim.stopwatch;
    const p = computePendulumPeriod(this.lab);
    sw.running = false;
    sw.fastMode = false;
    sw.swings = sw.targetSwings;
    sw.elapsedSec = p.tenSwingsSec;
    sw.lastCompleteSec = p.tenSwingsSec;
    sw.flashTimer = 1.4;

    const entry = {
      lengthCm: p.lengthCm,
      massG: p.massG,
      amplitudeDeg: p.amplitudeDeg,
      planetId: p.planetId,
      gravityMs2: p.gravityMs2,
      periodSec: p.periodSec,
      tenSwingsSec: p.tenSwingsSec,
    };
    this.lab.pendulumLogs.push(entry);
    if (this.lab.pendulumLogs.length > 10) {
      this.lab.pendulumLogs.shift();
    }
    this.notebook?.addRow(this.makeNotebookRowFromPendulum(p));
    sound.playTimerChime();
    const planet = getPlanetGravity(p.planetId);
    this.setFeedback(
      `📌 已记录（${planet.emoji}${planet.name}）：摆长 ${p.lengthCm} cm · 摆锤 ${p.massG} g → 10 次用时 ${p.tenSwingsSec.toFixed(2)} s（周期 T=${p.periodSec.toFixed(2)} s，T²=${p.periodSquaredSec2.toFixed(2)} s²）！`,
      'ok',
    );
    this.syncUI();
  }

  resetRampAnim() {
    this.rampAnim.state = 'idle';
    this.rampAnim.elapsed = 0;
    this.rampAnim.rampProgress = 0;
    this.rampAnim.flatDistM = 0;
    this.rampAnim.wheelAngle = 0;
    this.rampAnim.shakeTimer = 0;
    this.rampAnim.runData = null;
    this.rampAnim.particles = [];
  }

  resetPullAnim() {
    this.pullAnim.running = false;
    this.pullAnim.progress = 0;
    this.pullAnim.currentForceN = 0;
    this.pullAnim.targetForceN = 0;
    this.pullAnim.wheelAngle = 0;
  }

  resetSceneAnims() {
    this.stopStopwatch();
    this.pendAnim.trail = [];
    this.pendAnim.audioTicksLeft = 0;
    this.resetRampAnim();
    this.resetPullAnim();
    this.engAnim.running = false;
    this.engAnim.progress = 0;
    this.engAnim.brakeSlideM = 0;
    this.engAnim.carryForceN = 0;
  }

  launchRamp() {
    if (this.timeCtrl?.getState().paused) {
      this.timeCtrl.setPaused(false);
    }
    const run = computeRampRun(this.lab);
    this.lab.rampLaunched = true;
    if (!this.lab.testedSurfaces.includes(this.lab.surfaceId)) {
      this.lab.testedSurfaces.push(this.lab.surfaceId);
    }
    if (!this.lab.testedWheels.includes(Boolean(this.lab.hasWheels))) {
      this.lab.testedWheels.push(Boolean(this.lab.hasWheels));
    }
    this.rampLogs.push(run);
    if (this.rampLogs.length > 12) this.rampLogs.shift();
    this.notebook?.addRow(this.makeNotebookRowFromRamp(run));

    this.rampAnim.runData = run;
    this.rampAnim.elapsed = 0;
    this.rampAnim.rampProgress = 0;
    this.rampAnim.flatDistM = 0;
    this.rampAnim.wheelAngle = 0;
    this.rampAnim.particles = [];

    if (!run.slidDown) {
      this.rampAnim.state = 'stuck';
      this.rampAnim.shakeTimer = 0.65;
      sound.playBrakeScreech();
      this.setFeedback(
        `🛑 ${SURFACES[run.surfaceId].name}摩擦力太大啦（μ = ${run.muEff.toFixed(2)}），木块牢牢卡在 ${run.angleDeg}° 斜坡上纹丝不动！`,
        'warn',
      );
    } else if (this.reducedMotion) {
      this.rampAnim.state = 'stopped';
      this.rampAnim.rampProgress = 1;
      this.rampAnim.flatDistM = run.slideDistanceM;
      if (run.hasWheels) sound.playRollingWhoosh();
      else sound.playWoodSlide(run.muEff);
      this.reportRampOutcome(run);
    } else {
      this.rampAnim.state = 'ramp';
      if (run.hasWheels) sound.playRollingWhoosh();
      else sound.playWoodSlide(run.muEff);
      this.setFeedback('🚀 已释放！观察木块滑下斜面并在跑道上减速停下的位置与能量转化！', '');
    }
    this.syncUI();
  }

  reportRampOutcome(run) {
    if (this.isSandbox && this.activeScene() === 'ramp') {
      this.predictGate?.reveal('thermal');
    }
    const cfg = this.currentConfig();
    const surfaceName = SURFACES[run.surfaceId].name;
    const modeLabel = run.hasWheels ? '装小轮子滚动' : '无轮滑动';
    if (Array.isArray(cfg.targetZoneM)) {
      const [minM, maxM] = cfg.targetZoneM;
      if (run.slideDistanceM >= minM && run.slideDistanceM <= maxM) {
        this.setFeedback(
          `🎯 稳稳停在 ${run.slideDistanceM.toFixed(2)} m，正好命中绿色着陆区（${minM.toFixed(2)}~${maxM.toFixed(2)} m）！`,
          'ok',
        );
        return;
      }
    }
    this.setFeedback(
      `📏 ${surfaceName}（${modeLabel}）滑行结束：坡底速度 ${run.speedMs.toFixed(2)} m/s，平地滑行 ${run.slideDistanceM.toFixed(2)} m，动摩擦力 ${run.frictionForceN.toFixed(2)} N。`,
      '',
    );
  }

  runPullTest() {
    if (this.timeCtrl?.getState().paused) {
      this.timeCtrl.setPaused(false);
    }
    const scene = this.activeScene();
    const isIncline = scene === 'inclinePull';
    const data = isIncline ? computeUphillPull(this.lab) : computeDynamometerPull(this.lab);
    const forceN = isIncline ? data.uphillForceN : data.pullForceN;

    this.lab.pullTested = true;
    if (!isIncline) {
      this.lab.pullLogs.push({
        surfaceId: data.surfaceId,
        loadBlocks: data.loadBlocks,
        massKg: data.massKg,
        hasWheels: data.hasWheels,
        pullForceN: data.pullForceN,
      });
      if (this.lab.pullLogs.length > 10) {
        this.lab.pullLogs.shift();
      }
    }
    this.notebook?.addRow(this.makeNotebookRowFromPull(data, isIncline));

    this.pullAnim.targetForceN = forceN;
    this.pullAnim.wheelAngle = 0;
    sound.playSpringStretch(forceN);

    if (this.reducedMotion) {
      this.pullAnim.running = false;
      this.pullAnim.progress = 1;
      this.pullAnim.currentForceN = forceN;
      this.reportPullOutcome(isIncline, data);
    } else {
      this.pullAnim.running = true;
      this.pullAnim.progress = 0;
      this.pullAnim.currentForceN = 0;
      this.setFeedback('🧲 弹簧测力计正在匀速拉动，观察弹簧伸长与指针读数...', '');
    }
    this.syncUI();
  }

  reportPullOutcome(isIncline, data) {
    if (this.isSandbox && !isIncline && data.hasWheels) {
      this.predictGate?.reveal('drop');
    }
    if (isIncline) {
      const savedText = data.savesForce
        ? `比直接竖直抬起（${data.liftWeightN.toFixed(2)} N）省力 ${data.forceSavedPct.toFixed(0)}%！`
        : `比竖直抬起（${data.liftWeightN.toFixed(2)} N）还费力哦！`;
      this.setFeedback(
        `⚖️ 沿 ${data.angleDeg}° 斜面匀速上拉读数：${data.uphillForceN.toFixed(2)} N —— ${savedText}`,
        data.savesForce ? 'ok' : 'warn',
      );
    } else {
      const sName = SURFACES[data.surfaceId].name;
      const mode = data.hasWheels ? '滚动' : '滑动';
      this.setFeedback(
        `⚖️ 水平匀速拉测完成：${sName} · ${data.massKg.toFixed(1)} kg · ${mode} → 拉力 = 摩擦力 = ${data.pullForceN.toFixed(2)} N！`,
        'ok',
      );
    }
  }

  runEngineeringTest() {
    const brakeRun = computeRampRun(this.lab.brakeConfig);
    const carryPull = computeDynamometerPull(this.lab.carryConfig);
    this.lab.engineeringTested = true;
    this.engAnim.wheelAngle = 0;

    if (brakeRun.slideDistanceM <= 0.20) {
      sound.playBrakeScreech();
    } else {
      sound.playRollingWhoosh();
    }
    sound.playSpringStretch(carryPull.pullForceN);

    if (this.reducedMotion) {
      this.engAnim.running = false;
      this.engAnim.progress = 1;
      this.engAnim.brakeSlideM = brakeRun.slideDistanceM;
      this.engAnim.carryForceN = carryPull.pullForceN;
      this.reportEngineeringOutcome(brakeRun, carryPull);
    } else {
      this.engAnim.running = true;
      this.engAnim.progress = 0;
      this.engAnim.brakeSlideM = 0;
      this.engAnim.carryForceN = 0;
      this.setFeedback('🧪 正在同步检验防滑刹停与省力搬运双方案...', '');
    }
    this.syncUI();
  }

  reportEngineeringOutcome(brakeRun, carryPull) {
    const brakeOk = brakeRun.slideDistanceM <= 0.20;
    const carryOk = carryPull.pullForceN <= 1.5;
    if (brakeOk && carryOk) {
      this.setFeedback(
        `🎉 双方案实测全部达标！左坡滑行 ${brakeRun.slideDistanceM.toFixed(2)} m（稳稳刹停），右平地拉力 ${carryPull.pullForceN.toFixed(2)} N（轻松省力）！别忘了选出总结结论！`,
        'ok',
      );
    } else {
      this.setFeedback(
        `实测结果：防滑坡道滑行 ${brakeRun.slideDistanceM.toFixed(2)} m（目标 ≤ 0.20 m），平地搬运拉力 ${carryPull.pullForceN.toFixed(2)} N（目标 ≤ 1.50 N）。再优化未达标的一侧吧！`,
        'warn',
      );
    }
  }

  loadLevel(idx, announceChapter = false) {
    const prevChapter = !this.isSandbox && LEVELS[this.levelIdx] ? LEVELS[this.levelIdx].chapter : null;
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = this.cloneState(level.initialState);
    this.rampLogs = [];
    this.clearSnapshots();
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    this.resetSceneAnims();
    this.elScienceCard.hidden = true;

    this.renderNav();
    this.renderChoices();
    this.renderSurfaceButtons();
    this.syncPredictGate();
    this.syncNotebookForScene(true);
    this.syncUI();
    this.setFeedback('动手调节右侧实验器材并运行测试，观察实时物理现象、能量柱状图与读数变化！', '');

    if (announceChapter && prevChapter !== level.chapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  openSandbox() {
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.rampLogs = [];
    this.clearSnapshots();
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    this.resetSceneAnims();
    this.elScienceCard.hidden = true;

    this.renderNav();
    this.renderSurfaceButtons();
    this.syncPredictGate();
    this.syncNotebookForScene(true);
    this.syncUI();
    this.setFeedback('🧪 自由实验台已就绪！点击上方快捷预设、切换月球/木星重力，或点击「📌 定格对比」双摆竞速吧！', '');
    sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    sound.playClick();
    this.lab = this.cloneState({ ...SANDBOX_MODE.initialState, ...preset.state });
    this.rampLogs = [];
    this.clearSnapshots();
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    this.resetSceneAnims();
    this.renderSurfaceButtons();
    this.syncPredictGate();
    this.syncNotebookForScene(true);
    this.syncUI();
    this.setFeedback(`🧪 已载入预设「${preset.label}」：${preset.tip}`, 'ok');
  }

  resetCurrent() {
    sound.playClick();
    this.rampLogs = [];
    this.clearSnapshots();
    this.pendAnim.thermalFraction = 0;
    this.resetPhotogate();
    if (this.isSandbox) {
      this.lab = this.cloneState(SANDBOX_MODE.initialState);
      this.resetSceneAnims();
      this.syncPredictGate();
      this.syncNotebookForScene(true);
      this.syncUI();
      this.setFeedback('自由实验台已重置！', '');
    } else {
      const level = LEVELS[this.levelIdx];
      this.lab = this.cloneState(level.initialState);
      this.resetSceneAnims();
      this.syncPredictGate(true);
      this.syncNotebookForScene(true);
      this.syncUI();
      this.setFeedback('本关实验台已恢复初始状态，重新动手探索吧！', '');
    }
  }

  showHint() {
    if (this.isSandbox) return;
    sound.playHint();
    this.hintsUsed += 1;
    const level = LEVELS[this.levelIdx];
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
    sound.speak('hint');
  }

  verifyMission() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const result = evaluateMission(this.lab, level);

    if (!result.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(result.feedback, 'err');
      sound.speak('wrong');
      return;
    }

    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.solved = true;
    this.saveProgress(level.id, stars);
    sound.playWin();

    if (level.id === 2) sound.speak('pendulum_mass');
    else if (level.id === 3) sound.speak('clock_calibrated');
    else if (level.id === 7) sound.speak('wheels_on');
    else sound.speak('win');

    const starText = '⭐'.repeat(stars);
    this.setFeedback(`${starText} ${result.feedback}`, 'ok');
    this.predictGate?.reveal();
    this.showScienceCard(level);
    this.renderNav();
  }

  showScienceCard(level) {
    const card = level.scienceCard;
    if (!card) return;
    this.elScienceTitle.textContent = card.title;
    this.elScienceBody.textContent = card.body;
    this.elScienceFormula.textContent = card.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1
      ? `进入第 ${this.levelIdx + 2} 关 ➔`
      : '🎉 去自由实验台畅玩 ➔';
    this.elScienceCard.hidden = false;
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box' + (kind ? ` ${kind}` : '');
  }

  renderNav() {
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    // 篇章条
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn' + (activeChapter === ch.id ? ' active' : '');
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}篇·${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(ch.range[0] - 1, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = 'chap-btn sandbox-tab' + (this.isSandbox ? ' active' : '');
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.openSandbox();
    });
    this.elChapterStrip.appendChild(sbBtn);

    // 关卡条 / 沙盒预设
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => this.applySandboxPreset(preset));
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    const chObj = CHAPTERS.find((c) => c.id === activeChapter) || CHAPTERS[0];
    for (let id = chObj.range[0]; id <= chObj.range[1]; id++) {
      const lv = LEVELS[id - 1];
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv-pill' + (this.levelIdx === id - 1 ? ' active' : '');
      const shortTitle = lv.title.split('：')[0];
      btn.innerHTML = `<span class="lv-num">第${lv.id}关 · ${shortTitle}</span><span class="lv-stars">${stars ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆'}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(id - 1, false);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderSurfaceButtons() {
    this.elSurfaceBtns.innerHTML = '';
    for (const id of SURFACE_ORDER) {
      const s = SURFACES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'surface-btn' + (this.lab.surfaceId === id ? ' active' : '');
      btn.dataset.surface = id;
      const tested = this.lab.testedSurfaces.includes(id);
      btn.innerHTML = `<span>${s.emoji}</span><span>${s.name}</span>${tested ? '<span class="surface-tested">已测</span>' : ''}`;
      this.elSurfaceBtns.appendChild(btn);
    }

    // 第 12 关双方案表面按钮
    const renderEngRow = (container, attrName, selectedId) => {
      container.innerHTML = '';
      for (const id of SURFACE_ORDER) {
        const s = SURFACES[id];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'seg-btn' + (selectedId === id ? ' active' : '');
        btn.dataset[attrName] = id;
        btn.textContent = `${s.emoji} ${s.shortName}`;
        container.appendChild(btn);
      }
    };
    renderEngRow(this.elEngBrakeSurfaces, 'engBrakeSurface', this.lab.brakeConfig.surfaceId);
    renderEngRow(this.elEngCarrySurfaces, 'engCarrySurface', this.lab.carryConfig.surfaceId);
  }

  renderChoices() {
    const cfg = this.currentConfig();
    this.elChoiceList.innerHTML = '';
    if (!Array.isArray(cfg.choices) || cfg.choices.length === 0) return;

    for (const ch of cfg.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn' + (this.lab.selectedChoice === ch.id ? ' active' : '');
      btn.dataset.choice = ch.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === ch.id));
      btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
      this.elChoiceList.appendChild(btn);
    }
  }

  renderComparisonTable() {
    const scene = this.activeScene();
    const cfg = this.currentConfig();
    const showPendLog = scene === 'pendulum' && (this.isSandbox || cfg.controls.includes('pendulumLog'));
    const showPullLog = scene === 'dynamometer' && (this.isSandbox || cfg.id === 9);

    if (!showPendLog && !showPullLog) {
      this.elCompPanel.hidden = true;
      return;
    }

    this.elCompPanel.hidden = false;
    if (showPendLog) {
      this.elCompTitle.textContent = '📋 单摆计时对比记录表（并排对比规律）';
      this.elCompThead.innerHTML = '<tr><th>序号</th><th>星球</th><th>摆长 L</th><th>质量</th><th>10 次用时</th><th>周期 T</th><th>T²</th></tr>';
      if (this.lab.pendulumLogs.length === 0) {
        this.elCompTbody.innerHTML = '<tr><td colspan="7" class="comparison-empty">还没有记录数据哦！点击右侧“实时测 10 次”或“速测并记录”填入第一组数据吧！</td></tr>';
      } else {
        this.elCompTbody.innerHTML = this.lab.pendulumLogs.map((log, i) => {
          const p = computePendulumPeriod(log);
          const pl = getPlanetGravity(p.planetId);
          const isLast = i === this.lab.pendulumLogs.length - 1;
          return `<tr class="${isLast ? 'highlight-row' : ''}"><td>#${i + 1}</td><td>${pl.emoji}</td><td>${p.lengthCm} cm</td><td>${p.massG} g</td><td>${p.tenSwingsSec.toFixed(2)} s</td><td>${p.periodSec.toFixed(2)} s</td><td>${p.periodSquaredSec2.toFixed(2)} s²</td></tr>`;
        }).join('');
      }
    } else {
      this.elCompTitle.textContent = '📋 弹簧测力计对比记录表（水平匀速拉测）';
      this.elCompThead.innerHTML = '<tr><th>序号</th><th>接触表面</th><th>总质量</th><th>摩擦方式</th><th>匀速拉力 F拉</th></tr>';
      if (this.lab.pullLogs.length === 0) {
        this.elCompTbody.innerHTML = '<tr><td colspan="5" class="comparison-empty">还没有测力记录！点击“弹簧测力计匀速拉测”记录第一组摩擦力读数吧！</td></tr>';
      } else {
        this.elCompTbody.innerHTML = this.lab.pullLogs.map((log, i) => {
          const d = computeDynamometerPull(log);
          const s = SURFACES[d.surfaceId];
          const isLast = i === this.lab.pullLogs.length - 1;
          return `<tr class="${isLast ? 'highlight-row' : ''}"><td>#${i + 1}</td><td>${s.emoji} ${s.shortName}</td><td>${d.massKg.toFixed(1)} kg</td><td>${d.hasWheels ? '🛞 滚动' : '🪵 滑动'}</td><td>${d.pullForceN.toFixed(2)} N</td></tr>`;
        }).join('');
      }
    }
  }

  syncUI() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const ctrls = new Set(cfg.controls || []);

    this.elQuestion.textContent = cfg.question;
    this.elLevelTag.textContent = this.isSandbox ? '🧪 自由探索' : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.className = 'level-tag' + (this.isSandbox ? ' sandbox' : '');

    // 控件显隐逻辑
    this.elCtrlSandbox.hidden = !this.isSandbox;
    if (this.isSandbox) {
      const appNames = { pendulum: '单摆实验台', ramp: '斜面摩擦跑道', dynamometer: '弹簧测力计' };
      this.elSandboxVal.textContent = appNames[this.lab.sandboxApparatus] || '单摆实验台';
      this.elCtrlSandbox.querySelectorAll('[data-apparatus]').forEach((b) => {
        b.classList.toggle('active', b.dataset.apparatus === this.lab.sandboxApparatus);
      });
      this.elSandboxPullModeRow.hidden = this.lab.sandboxApparatus !== 'dynamometer';
      this.elSandboxPullModeRow.querySelectorAll('[data-pull-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.pullMode === this.lab.pullMode);
      });
    }

    const showPend = scene === 'pendulum';
    const showRamp = scene === 'ramp';
    const showDyn = scene === 'dynamometer';
    const showIncline = scene === 'inclinePull';
    const showEng = scene === 'engineering';

    this.elCtrlGravity.hidden = !(showPend || (this.isSandbox && !showEng));
    this.elCtrlLength.hidden = !(showPend && (this.isSandbox || ctrls.has('lengthSlider')));
    this.elCtrlMass.hidden = !(showPend && (this.isSandbox || ctrls.has('massSelect')));
    this.elCtrlAmp.hidden = !(showPend && this.isSandbox);
    this.elCtrlPendLog.hidden = !(showPend && (this.isSandbox || ctrls.has('pendulumLog')));

    // 星球重力同步
    const planet = getPlanetGravity(this.lab.planetId);
    this.elGravityVal.textContent = `${planet.emoji} ${planet.name} ${planet.displayG} m/s²`;
    this.elGravityBtns.querySelectorAll('[data-planet]').forEach((b) => {
      b.classList.toggle('active', b.dataset.planet === this.lab.planetId);
    });

    this.elCtrlAngle.hidden = !((showRamp || showIncline) && (this.isSandbox || ctrls.has('angleSlider')));
    this.elCtrlSurface.hidden = !((showRamp || showDyn || showIncline) && (this.isSandbox || ctrls.has('surfaceSelect')));
    this.elCtrlLoad.hidden = !((showRamp || showDyn || showIncline) && (this.isSandbox || ctrls.has('loadSelect')));
    this.elCtrlWheels.hidden = !((showRamp || showDyn || showIncline) && (this.isSandbox || ctrls.has('wheelsToggle')));
    this.elCtrlLaunch.hidden = !showRamp;
    this.elCtrlPull.hidden = !(showDyn || showIncline);
    this.elCtrlEng.hidden = !showEng;
    this.elCtrlChoice.hidden = !(!this.isSandbox && ctrls.has('choice'));

    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elHelperRow.classList.toggle('single', this.isSandbox);
    this.elSandboxTele.hidden = !this.isSandbox;

    // 数值同步
    this.elLengthSlider.value = String(this.lab.lengthCm);
    this.elLengthVal.textContent = `${this.lab.lengthCm} cm`;

    this.elMassVal.textContent = `${this.lab.massG} g`;
    this.elMassBtns.querySelectorAll('[data-mass]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.mass) === this.lab.massG);
    });

    this.elAmpSlider.value = String(this.lab.amplitudeDeg);
    this.elAmpVal.textContent = `${this.lab.amplitudeDeg}°`;

    const sw = this.pendAnim.stopwatch;
    if (sw.running) {
      this.elStopwatchStatus.textContent = `计时中 ${sw.swings}/${sw.targetSwings} 次`;
    } else if (sw.lastCompleteSec !== null) {
      this.elStopwatchStatus.textContent = `10次 ${sw.lastCompleteSec.toFixed(2)}s`;
    } else {
      this.elStopwatchStatus.textContent = `已录 ${this.lab.pendulumLogs.length} 组`;
    }

    this.elAngleSlider.value = String(this.lab.angleDeg);
    this.elAngleVal.textContent = `${this.lab.angleDeg}°`;

    const surf = SURFACES[this.lab.surfaceId] || SURFACES.wood;
    this.elSurfaceVal.textContent = `${surf.emoji} ${surf.name}`;
    this.renderSurfaceButtons();

    const massKg = computeCartMassKg(this.lab.loadBlocks);
    this.elLoadVal.textContent = this.lab.loadBlocks === 0
      ? `空车 ${massKg.toFixed(1)} kg`
      : `+${this.lab.loadBlocks} 块 · ${massKg.toFixed(1)} kg`;
    this.elLoadBtns.querySelectorAll('[data-load]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.load) === this.lab.loadBlocks);
    });

    this.elWheelsVal.textContent = this.lab.hasWheels ? '🛞 滚动摩擦（省力）' : '🪵 无轮滑动摩擦';
    this.elWheelsOffBtn.classList.toggle('active', !this.lab.hasWheels);
    this.elWheelsOnBtn.classList.toggle('active', this.lab.hasWheels);

    // 第 12 关按钮同步
    if (showEng) {
      const bRun = computeRampRun(this.lab.brakeConfig);
      const cPull = computeDynamometerPull(this.lab.carryConfig);
      this.elCtrlEng.querySelectorAll('[data-eng-brake-wheels]').forEach((b) => {
        b.classList.toggle('active', (b.dataset.engBrakeWheels === 'true') === Boolean(this.lab.brakeConfig.hasWheels));
      });
      this.elCtrlEng.querySelectorAll('[data-eng-carry-wheels]').forEach((b) => {
        b.classList.toggle('active', (b.dataset.engCarryWheels === 'true') === Boolean(this.lab.carryConfig.hasWheels));
      });
      if (this.lab.engineeringTested) {
        const bOk = bRun.slideDistanceM <= 0.20;
        const cOk = cPull.pullForceN <= 1.5;
        this.elEngBrakeVal.textContent = bOk ? `✅ 刹停 ${bRun.slideDistanceM.toFixed(2)} m` : `❌ 溜坡 ${bRun.slideDistanceM.toFixed(2)} m`;
        this.elEngBrakeVal.className = 'ctrl-val ' + (bOk ? 'ok' : 'danger');
        this.elEngCarryVal.textContent = cOk ? `✅ 拉力 ${cPull.pullForceN.toFixed(2)} N` : `❌ 费力 ${cPull.pullForceN.toFixed(2)} N`;
        this.elEngCarryVal.className = 'ctrl-val ' + (cOk ? 'ok' : 'danger');
      } else {
        this.elEngBrakeVal.textContent = '待测试';
        this.elEngBrakeVal.className = 'ctrl-val danger';
        this.elEngCarryVal.textContent = '待测试';
        this.elEngCarryVal.className = 'ctrl-val teal';
      }
    }

    // 选择题状态同步
    this.elChoiceList.querySelectorAll('[data-choice]').forEach((b) => {
      const active = b.dataset.choice === this.lab.selectedChoice;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', String(active));
    });

    // 状态胶囊、沙盒仪表盘、曲线、能量柱与徽章同步
    this.syncStatusPillsAndTelemetry(scene);
    this.renderComparisonTable();
    this.syncChart();
    this.syncLiveEnergyUI();
    this.updateRailBadges();
    if (this.probe?.isEnabled()) this.probe.refresh();
  }

  syncStatusPillsAndTelemetry(scene) {
    if (scene === 'pendulum') {
      const p = computePendulumPeriod(this.lab);
      const planet = getPlanetGravity(p.planetId);
      this.elPill1.className = 'status-pill pill-amber';
      this.elPill1.textContent = `${planet.emoji} L=${p.lengthCm}cm · ${p.massG}g`;
      this.elPill2.className = 'status-pill pill-blue';
      this.elPill2.textContent = `周期 ${p.periodSec.toFixed(2)} s`;
      this.elPill3.className = 'status-pill pill-teal';
      this.elPill3.textContent = `T² ${p.periodSquaredSec2.toFixed(2)} s²`;

      if (this.isSandbox) {
        this.setTelemetry([
          ['⏱️ 单次周期 T', `${p.periodSec.toFixed(3)} s`],
          ['🔟 10 次摆动用时', `${p.tenSwingsSec.toFixed(2)} s`],
          ['📐 周期平方 T²', `${p.periodSquaredSec2.toFixed(3)} s²`],
          ['🪐 重力加速度 g', `${planet.emoji} ${planet.displayG} m/s²`],
        ]);
      }
    } else if (scene === 'ramp') {
      const run = computeRampRun(this.lab);
      const s = SURFACES[run.surfaceId];
      this.elPill1.className = 'status-pill pill-amber';
      this.elPill1.textContent = `${s.emoji} ${s.shortName} · ${run.angleDeg}°`;
      if (!this.lab.rampLaunched) {
        this.elPill2.className = 'status-pill pill-blue';
        this.elPill2.textContent = '⏳ 点击释放滑行';
        this.elPill3.className = 'status-pill pill-teal';
        this.elPill3.textContent = run.hasWheels ? '🛞 滚动模式' : '🪵 滑动模式';
      } else {
        this.elPill2.className = 'status-pill ' + (run.slidDown ? 'pill-ok' : 'pill-warn');
        this.elPill2.textContent = run.slidDown ? `滑行 ${run.slideDistanceM.toFixed(2)} m` : '🛑 刹停在斜坡';
        this.elPill3.className = 'status-pill pill-teal';
        this.elPill3.textContent = `摩擦力 ${run.frictionForceN.toFixed(2)} N`;
      }
      if (this.isSandbox) {
        this.setTelemetry([
          ['📏 滑行距离', run.slidDown ? `${run.slideDistanceM.toFixed(2)} m` : '0.00 m（卡住）'],
          ['⚡ 坡底速度', `${run.speedMs.toFixed(2)} m/s`],
          ['🔴 水平动摩擦力', `${run.frictionForceN.toFixed(2)} N`],
          ['⚙️ 有效摩擦系数 μ', `${run.muEff.toFixed(3)}`],
        ]);
      }
    } else if (scene === 'dynamometer') {
      const d = computeDynamometerPull(this.lab);
      const s = SURFACES[d.surfaceId];
      this.elPill1.className = 'status-pill pill-amber';
      this.elPill1.textContent = `${s.emoji} ${s.shortName} · ${d.massKg.toFixed(1)} kg`;
      this.elPill2.className = 'status-pill ' + (this.lab.pullTested ? 'pill-ok' : 'pill-blue');
      this.elPill2.textContent = this.lab.pullTested ? `拉力 ${d.pullForceN.toFixed(2)} N` : '⏳ 待拉动测力';
      this.elPill3.className = 'status-pill pill-teal';
      this.elPill3.textContent = d.hasWheels ? '🛞 滚动摩擦' : '🪵 滑动摩擦';
      if (this.isSandbox) {
        this.setTelemetry([
          ['🧲 水平匀速拉力', `${d.pullForceN.toFixed(2)} N`],
          ['⚖️ 物体总重力 G', `${d.normalForceN.toFixed(2)} N`],
          ['⚙️ 有效摩擦系数 μ', `${d.muEff.toFixed(3)}`],
          ['🧱 总质量 m', `${d.massKg.toFixed(1)} kg`],
        ]);
      }
    } else if (scene === 'inclinePull') {
      const u = computeUphillPull(this.lab);
      const s = SURFACES[u.surfaceId];
      this.elPill1.className = 'status-pill pill-amber';
      this.elPill1.textContent = `${u.angleDeg}° 坡 · ${s.shortName}`;
      this.elPill2.className = 'status-pill ' + (this.lab.pullTested ? 'pill-ok' : 'pill-blue');
      this.elPill2.textContent = this.lab.pullTested ? `上拉 ${u.uphillForceN.toFixed(2)} N` : '⏳ 待沿斜面上拉';
      this.elPill3.className = 'status-pill pill-teal';
      this.elPill3.textContent = `竖直抬重 ${u.liftWeightN.toFixed(1)} N`;
      if (this.isSandbox) {
        this.setTelemetry([
          ['↗️ 沿斜面上拉力', `${u.uphillForceN.toFixed(2)} N`],
          ['⬆️ 竖直直接抬重', `${u.liftWeightN.toFixed(2)} N`],
          ['💡 省力比例', u.savesForce ? `省力 ${u.forceSavedPct.toFixed(0)}%` : '未省力'],
          ['⚙️ 有效摩擦系数 μ', `${u.muEff.toFixed(3)}`],
        ]);
      }
    } else if (scene === 'engineering') {
      const bRun = computeRampRun(this.lab.brakeConfig);
      const cPull = computeDynamometerPull(this.lab.carryConfig);
      this.elPill1.className = 'status-pill pill-amber';
      this.elPill1.textContent = '双方案总工程师考核';
      this.elPill2.className = 'status-pill ' + (this.lab.engineeringTested && bRun.slideDistanceM <= 0.20 ? 'pill-ok' : 'pill-warn');
      this.elPill2.textContent = this.lab.engineeringTested ? `防滑 ${bRun.slideDistanceM.toFixed(2)} m` : '防滑待测';
      this.elPill3.className = 'status-pill ' + (this.lab.engineeringTested && cPull.pullForceN <= 1.5 ? 'pill-ok' : 'pill-blue');
      this.elPill3.textContent = this.lab.engineeringTested ? `搬运 ${cPull.pullForceN.toFixed(2)} N` : '搬运待测';
    }
  }

  setTelemetry(pairs) {
    for (let i = 0; i < 4; i++) {
      this.elTeleK[i].textContent = pairs[i][0];
      this.elTeleV[i].textContent = pairs[i][1];
    }
  }

  // ==================== 60fps 主循环 ====================
  startLoop() {
    this.lastFrame = performance.now();
    const tick = (now) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      this.time += effDt;
      this.update(effDt, false, rawDt);
      this.render();

      this.uiEnergyThrottle += rawDt;
      if (this.uiEnergyThrottle >= 0.04) {
        this.uiEnergyThrottle = 0;
        this.syncLiveEnergyUI();
        if (this.probe?.isEnabled()) this.probe.refresh();
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt, isStep = false, rawDt = dt) {
    const scene = this.activeScene();
    if (scene === 'pendulum') {
      this.updatePendulum(dt, isStep, rawDt);
    } else if (scene === 'ramp') {
      this.updateRamp(dt);
    } else if (scene === 'dynamometer' || scene === 'inclinePull') {
      this.updatePull(dt);
    } else if (scene === 'engineering') {
      this.updateEngineering(dt);
    }
  }

  updatePendulum(dt, isStep = false, rawDt = dt) {
    const p = computePendulumPeriod(this.lab);
    const sw = this.pendAnim.stopwatch;
    const pg = this.pendAnim.photogate;
    const simDt = sw.running && sw.fastMode ? Math.max(dt, rawDt) * 7.5 : dt;

    if (sw.flashTimer > 0) sw.flashTimer = Math.max(0, sw.flashTimer - Math.max(0.004, rawDt));
    if (pg.flash > 0 && (simDt > 0 || isStep)) {
      pg.flash = Math.max(0, pg.flash - Math.max(0.012, simDt * 2.4));
    }

    if (simDt <= 0) return;

    const prevSimTime = this.pendAnim.simTime;
    this.pendAnim.simTime += simDt;

    if (this.pendAnim.dampingEnabled && !sw.running) {
      this.pendAnim.thermalFraction = Math.min(
        0.92,
        this.pendAnim.thermalFraction + (1 - this.pendAnim.thermalFraction) * 0.1 * simDt,
      );
    } else if (!this.pendAnim.dampingEnabled && this.pendAnim.thermalFraction !== 0) {
      this.pendAnim.thermalFraction = 0;
    }

    const omega = (2 * Math.PI) / p.periodSec;
    const prevPhase = this.pendAnim.phase;
    this.pendAnim.phase += omega * simDt;

    // 同步推进虚影对比摆 A
    if (this.pendAnim.ghost) {
      const gP = computePendulumPeriod(this.pendAnim.ghost);
      const gOmega = (2 * Math.PI) / gP.periodSec;
      this.pendAnim.ghost.phase += gOmega * simDt;
    }

    // 经过最低平衡点（红外光电门激光遮光检测 + 亚帧插值精确计时！）
    const currCos = Math.cos(this.pendAnim.phase);
    const prevCos = Math.cos(prevPhase);

    if ((prevCos > 0 && currCos <= 0) || (prevCos < 0 && currCos >= 0)) {
      const frac = Math.abs(prevCos) / (Math.abs(prevCos) + Math.abs(currCos) + 1e-12);
      const crossTime = prevSimTime + frac * simDt;
      if (pg.lastCrossTime !== null) {
        const halfT = crossTime - pg.lastCrossTime;
        if (halfT > 0.05 && halfT < 15) {
          pg.halfPeriodSec = halfT;
          pg.measuredPeriodSec = halfT * 2;
        }
      }
      pg.lastCrossTime = crossTime;
      pg.passCount += 1;
      pg.flash = 1.0;

      const e0 = computePendulumEnergy({
        lengthCm: this.lab.lengthCm,
        massG: this.lab.massG,
        amplitudeDeg: this.lab.amplitudeDeg,
        phase: Math.PI / 2,
        planetId: this.lab.planetId,
        thermalFraction: this.pendAnim.dampingEnabled ? this.pendAnim.thermalFraction : 0,
      });
      pg.lastSpeedMs = e0.speedMs;

      if (sw.running || this.pendAnim.audioTicksLeft > 0) {
        if (!sw.fastMode || sw.swings % 2 === 0) {
          sound.playTick(this.pendAnim.tockToggle);
        }
        this.pendAnim.tockToggle = !this.pendAnim.tockToggle;
        if (this.pendAnim.audioTicksLeft > 0) this.pendAnim.audioTicksLeft -= 1;
      }
    }

    if (sw.running) {
      sw.elapsedSec += simDt;
      const completed = Math.floor(this.pendAnim.phase / (2 * Math.PI));
      if (completed > sw.swings) {
        sw.swings = Math.min(sw.targetSwings, completed);
        this.elStopwatchStatus.textContent = `计时中 ${sw.swings}/${sw.targetSwings} 次`;
      }
      if (sw.swings >= sw.targetSwings || sw.elapsedSec >= p.tenSwingsSec) {
        this.completePendulumMeasurement();
      }
    }

    // 实时能量波形采集
    if (this.chartConfigKey === 'pendulum:energy' && this.liveChart) {
      this.energyWaveClock += simDt;
      this.energyWaveSampleAccum += simDt;
      if (this.energyWaveSampleAccum >= 0.06 || isStep) {
        this.energyWaveSampleAccum = 0;
        const e = this.computeCurrentEnergy();
        this.liveChart.pushPoint('ek', this.energyWaveClock, Number(e.kinetic.toFixed(2)));
        this.liveChart.pushPoint('ep', this.energyWaveClock, Number(e.potential.toFixed(2)));
        this.liveChart.pushPoint('eth', this.energyWaveClock, Number(e.thermal.toFixed(2)));
      }
    }

    // 轨迹记录
    if (!this.reducedMotion) {
      const thFrac = this.pendAnim.dampingEnabled ? this.pendAnim.thermalFraction : 0;
      const effAmpRad = ((this.lab.amplitudeDeg * Math.PI) / 180) * Math.sqrt(Math.max(0, 1 - thFrac));
      const angleRad = effAmpRad * Math.cos(this.pendAnim.phase);
      const lenPx = 68 + ((this.lab.lengthCm - 15) / 105) * 168;
      const bx = 212 + Math.sin(angleRad) * lenPx;
      const by = 60 + Math.cos(angleRad) * lenPx;
      this.pendAnim.trail.push({ x: bx, y: by });
      if (this.pendAnim.trail.length > 28) this.pendAnim.trail.shift();
    }
  }

  updateRamp(dt) {
    if (dt <= 0) return;
    const a = this.rampAnim;
    const g = getPlanetGravity(this.lab.planetId).g;
    // 更新粒子
    for (let i = a.particles.length - 1; i >= 0; i--) {
      const pt = a.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 180 * dt;
      pt.life -= dt;
      if (pt.life <= 0) a.particles.splice(i, 1);
    }

    if (a.state === 'stuck') {
      if (a.shakeTimer > 0) a.shakeTimer = Math.max(0, a.shakeTimer - dt);
      return;
    }
    if (a.state === 'idle' || a.state === 'stopped' || !a.runData) return;

    const run = a.runData;
    const rad = (run.angleDeg * Math.PI) / 180;

    if (a.state === 'ramp') {
      const aRamp = Math.max(0.2, g * (Math.sin(rad) - run.muEff * Math.cos(rad)));
      const tTotal = Math.sqrt((2 * RAMP_LENGTH_M) / aRamp);
      a.elapsed += dt * 1.15;
      const frac = clamp(a.elapsed / Math.max(0.28, tTotal), 0, 1);
      a.rampProgress = frac * frac;
      a.wheelAngle += dt * 14 * frac;
      if (frac >= 1) {
        a.state = 'flat';
        a.elapsed = 0;
        a.rampProgress = 1;
      }
    } else if (a.state === 'flat') {
      const v0 = Math.max(0.2, run.speedMs);
      const decel = Math.max(0.1, run.muEff * g);
      const tFlat = Math.min(2.8, Math.max(0.35, v0 / decel));
      a.elapsed += dt;
      const u = clamp(a.elapsed / tFlat, 0, 1);
      // 匀减速运动归一化位移 s(u) = (2u - u^2) * d_total
      const normDist = 2 * u - u * u;
      const prevM = a.flatDistM;
      a.flatDistM = normDist * run.slideDistanceM;
      const deltaM = Math.max(0, a.flatDistM - prevM);
      a.wheelAngle += deltaM * 18;

      if (!this.reducedMotion && u < 0.85 && Math.random() < (run.hasWheels ? 0.18 : 0.45)) {
        const trackMaxM = this.getTrackMaxM(run);
        const footX = 186;
        const trackSpanPx = 420;
        const cx = footX + Math.min(1, a.flatDistM / trackMaxM) * trackSpanPx;
        a.particles.push({
          x: cx - 14,
          y: 292,
          vx: -35 - Math.random() * 45,
          vy: -20 - Math.random() * 35,
          life: 0.35 + Math.random() * 0.2,
          color: run.surfaceId === 'ice' ? '#e0f2fe' : run.surfaceId === 'sandpaper' ? '#f59e0b' : '#cbd5e1',
          r: 2 + Math.random() * 2,
        });
      }

      if (u >= 1) {
        a.state = 'stopped';
        a.flatDistM = run.slideDistanceM;
        this.reportRampOutcome(run);
      }
    }
  }

  updatePull(dt) {
    if (dt <= 0) return;
    const p = this.pullAnim;
    if (!p.running) return;
    p.progress = Math.min(1, p.progress + dt * 0.85);
    const ease = 1 - (1 - p.progress) * (1 - p.progress);
    p.currentForceN = p.targetForceN * Math.min(1, p.progress * 2.8);
    p.wheelAngle = ease * 18;

    if (p.progress >= 1) {
      p.running = false;
      p.currentForceN = p.targetForceN;
      const isIncline = this.activeScene() === 'inclinePull';
      const data = isIncline ? computeUphillPull(this.lab) : computeDynamometerPull(this.lab);
      this.reportPullOutcome(isIncline, data);
    }
  }

  updateEngineering(dt) {
    if (dt <= 0) return;
    const e = this.engAnim;
    if (!e.running) return;
    const brakeRun = computeRampRun(this.lab.brakeConfig);
    const carryPull = computeDynamometerPull(this.lab.carryConfig);

    e.progress = Math.min(1, e.progress + dt * 0.9);
    const ease = 1 - (1 - e.progress) * (1 - e.progress);
    e.brakeSlideM = brakeRun.slideDistanceM * ease;
    e.carryForceN = carryPull.pullForceN * Math.min(1, e.progress * 2.5);
    e.wheelAngle = ease * 16;

    if (e.progress >= 1) {
      e.running = false;
      e.brakeSlideM = brakeRun.slideDistanceM;
      e.carryForceN = carryPull.pullForceN;
      this.reportEngineeringOutcome(brakeRun, carryPull);
    }
  }

  getTrackMaxM(run = null) {
    const cfg = this.currentConfig();
    if (!this.isSandbox && cfg.trackMaxM) return cfg.trackMaxM;
    const d = run ? run.slideDistanceM : computeRampRun(this.lab).slideDistanceM;
    if (d <= 2.8) return 3.0;
    if (d <= 5.6) return 6.0;
    return 10.0;
  }

  // ==================== Canvas 绘制系统 ====================
  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 洁净精密力学实验台背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f8fbff');
    bg.addColorStop(1, '#ecf2f8');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 外星重力微妙环境光晕
    const scene = this.activeScene();
    if ((scene === 'pendulum' || this.isSandbox) && this.lab.planetId !== 'earth') {
      const tintMap = {
        moon: 'rgba(99, 102, 241, 0.08)',
        mars: 'rgba(220, 38, 38, 0.065)',
        jupiter: 'rgba(217, 119, 6, 0.07)',
      };
      ctx.fillStyle = tintMap[this.lab.planetId] || 'transparent';
      ctx.fillRect(0, 0, W, H);
    }

    // 精密毫米工程方格底纹
    ctx.save();
    ctx.strokeStyle = 'rgba(23, 52, 92, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 20; y < H; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    if (scene === 'pendulum') this.renderPendulumScene(ctx);
    else if (scene === 'ramp') this.renderRampScene(ctx);
    else if (scene === 'dynamometer') this.renderDynamometerScene(ctx);
    else if (scene === 'inclinePull') this.renderInclinePullScene(ctx);
    else if (scene === 'engineering') this.renderEngineeringScene(ctx);
  }

  // 画布内迷你实时机械能柱状图叠加层 (Ek / Ep / Eth / E总)
  drawMiniEnergyOverlay(ctx, x = 12, y = 10, w = 108, h = 72) {
    const e = this.computeCurrentEnergy();
    ctx.save();
    ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, x, y, w, h, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#9eb4d4';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('⚡ 机械能', x + 7, y + 5);
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'right';
    ctx.font = 'bold 9px ui-monospace, monospace';
    const totStr = e.unit === 'mJ' ? `${e.total.toFixed(1)}mJ` : `${e.total.toFixed(1)}J`;
    ctx.fillText(totStr, x + w - 6, y + 5);

    const bars = [
      { lbl: 'Ek', pct: e.kineticPct, color: '#22d3ee' },
      { lbl: 'Ep', pct: e.potentialPct, color: '#fbbf24' },
      { lbl: 'Eth', pct: e.thermalPct, color: '#fb7185' },
      { lbl: '总', pct: e.total > 1e-6 ? 100 : 0, color: '#34d399' },
    ];
    const plotTop = y + 20;
    const plotH = h - 34;
    const colW = (w - 14) / 4;
    bars.forEach((b, idx) => {
      const bx = x + 7 + idx * colW + 3;
      const bw = Math.max(8, colW - 6);
      ctx.fillStyle = 'rgba(148, 184, 232, 0.14)';
      roundRectPath(ctx, bx, plotTop, bw, plotH, 3);
      ctx.fill();

      const fillH = Math.max(b.pct > 0.5 ? 2 : 0, (clamp(b.pct, 0, 100) / 100) * plotH);
      if (fillH > 0) {
        ctx.fillStyle = b.color;
        roundRectPath(ctx, bx, plotTop + plotH - fillH, bw, fillH, 3);
        ctx.fill();
      }
      ctx.fillStyle = '#cbd9ee';
      ctx.font = 'bold 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(b.lbl, bx + bw / 2, plotTop + plotH + 2);
    });
    ctx.restore();
  }

  // -------------------- 1. 伽利略单摆场景（光电门 + 双摆对比 + 星球重力） --------------------
  renderPendulumScene(ctx) {
    const p = computePendulumPeriod(this.lab);
    const planet = getPlanetGravity(this.lab.planetId);
    const pg = this.pendAnim.photogate;
    const thFrac = this.pendAnim.dampingEnabled ? this.pendAnim.thermalFraction : 0;
    const energy = computePendulumEnergy({
      lengthCm: this.lab.lengthCm,
      massG: this.lab.massG,
      amplitudeDeg: this.lab.amplitudeDeg,
      phase: this.pendAnim.phase,
      planetId: this.lab.planetId,
      thermalFraction: thFrac,
    });

    const pivotX = 212;
    const pivotY = 60;
    const benchY = 344;
    const lenPx = 68 + ((p.lengthCm - 15) / 105) * 168;
    const effAmpRad = ((p.amplitudeDeg * Math.PI) / 180) * Math.sqrt(Math.max(0, 1 - thFrac));
    const angleRad = effAmpRad * Math.cos(this.pendAnim.phase);
    const bobX = pivotX + Math.sin(angleRad) * lenPx;
    const bobY = pivotY + Math.cos(angleRad) * lenPx;
    const massObj = PENDULUM_MASSES.find((m) => m.massG === p.massG) || PENDULUM_MASSES[1];

    // 精密实验台桌面
    const benchGrad = ctx.createLinearGradient(0, benchY, 0, H);
    benchGrad.addColorStop(0, '#334155');
    benchGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, benchY, W, H - benchY);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, benchY, W, 3);

    // 左上角画布迷你实时机械能柱状图
    this.drawMiniEnergyOverlay(ctx, 12, 10, 108, 72);

    // 顶部星球重力 / 双摆 A/B 实时对照徽章
    ctx.save();
    if (this.pendAnim.ghost) {
      const gP = computePendulumPeriod(this.pendAnim.ghost);
      const gPlanet = getPlanetGravity(this.pendAnim.ghost.planetId);
      const sameT = Math.abs(p.periodSec - gP.periodSec) < 0.008;
      ctx.fillStyle = 'rgba(15, 28, 46, 0.92)';
      ctx.strokeStyle = sameT ? '#34d399' : '#38bdf8';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, 126, 10, 238, 28, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 10.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`A:${gP.lengthCm}cm·${gP.massG}g ${gPlanet.emoji} T=${gP.periodSec.toFixed(2)}s`, 134, 24);
      ctx.fillStyle = sameT ? '#4ade80' : '#fbbf24';
      ctx.textAlign = 'right';
      ctx.fillText(sameT ? '✅ 同周期!' : `B:${p.periodSec.toFixed(2)}s`, 358, 24);
    } else {
      ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
      ctx.strokeStyle = planet.accent;
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, 134, 10, 196, 26, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eef6ff';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${planet.emoji} ${planet.name}重力 g = ${planet.displayG} m/s²`, 232, 23);
    }
    ctx.restore();

    // 左侧厘米标尺
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = '#9fb7d0';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, 18, 92, 48, 218, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e3a5f';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('摆长cm', 42, 108);

    const marks = [20, 40, 60, 80, 100, 120];
    for (const cm of marks) {
      const y = pivotY + 68 + ((cm - 15) / 105) * 168;
      ctx.strokeStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(50, y);
      ctx.lineTo(64, y);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'right';
      ctx.fillText(`${cm}`, 47, y + 3);
    }
    const curY = pivotY + lenPx;
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.moveTo(67, curY);
    ctx.lineTo(76, curY - 5);
    ctx.lineTo(76, curY + 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 精密铝合金实验铁架台
    ctx.save();
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, 94, benchY - 14, 158, 14, 5);
    ctx.fill();
    const rodGrad = ctx.createLinearGradient(112, 0, 124, 0);
    rodGrad.addColorStop(0, '#64748b');
    rodGrad.addColorStop(0.5, '#e2e8f0');
    rodGrad.addColorStop(1, '#475569');
    ctx.fillStyle = rodGrad;
    ctx.fillRect(114, 48, 10, benchY - 62);
    // 横梁
    ctx.fillStyle = '#1e3a8a';
    roundRectPath(ctx, 106, 46, 128, 14, 6);
    ctx.fill();
    // 枢轴轴承
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pivotX, pivotY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 辅助参考线、量角器弧与轨迹
    if (this.showOverlays) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY);
      ctx.lineTo(pivotX, pivotY + lenPx + 24);
      ctx.stroke();
      ctx.setLineDash([]);

      const ampRad = (p.amplitudeDeg * Math.PI) / 180;
      ctx.strokeStyle = 'rgba(29, 78, 216, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, 44, Math.PI / 2 - ampRad, Math.PI / 2 + ampRad);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, lenPx, Math.PI / 2 - ampRad, Math.PI / 2 + ampRad);
      ctx.stroke();

      const tr = this.pendAnim.trail;
      for (let i = 1; i < tr.length; i++) {
        const alpha = (i / tr.length) * 0.44;
        ctx.strokeStyle = `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(tr[i - 1].x, tr[i - 1].y);
        ctx.lineTo(tr[i].x, tr[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 红外光电门激光传感器（精确对准最低点 y = pivotY + lenPx）
    const gateY = pivotY + lenPx;
    ctx.save();
    // 支撑夹臂
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(124, gateY);
    ctx.lineTo(pivotX - 30, gateY);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 111, gateY - 6, 16, 12, 3);
    ctx.fill();

    // 光电门左右发射/接收头
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, pivotX - 36, gateY - 8, 11, 16, 3);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, pivotX + 25, gateY - 8, 11, 16, 3);
    ctx.fill();
    ctx.stroke();

    // 发光红外激光束（摆锤遮光瞬间闪亮翠绿脉冲）
    const triggered = pg.flash > 0.08;
    ctx.strokeStyle = triggered
      ? `rgba(34, 197, 94, ${(0.55 + pg.flash * 0.45).toFixed(2)})`
      : 'rgba(239, 68, 68, 0.78)';
    ctx.lineWidth = triggered ? 3.2 : 1.8;
    ctx.shadowColor = triggered ? '#22c55e' : '#ef4444';
    ctx.shadowBlur = triggered ? 12 : 6;
    ctx.beginPath();
    ctx.moveTo(pivotX - 25, gateY);
    ctx.lineTo(pivotX + 25, gateY);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 发射头状态指示 LED
    ctx.fillStyle = triggered ? '#4ade80' : '#ef4444';
    ctx.beginPath();
    ctx.arc(pivotX - 30.5, gateY, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(pivotX + 30.5, gateY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // 光电门微型实时读数标签
    const gateLabelY = gateY < benchY - 40 ? gateY + 22 : gateY - 22;
    const gateText = triggered
      ? `⚡ 遮光 v=${pg.lastSpeedMs.toFixed(2)}m/s`
      : (pg.measuredPeriodSec ? `🔴 光电门 T=${pg.measuredPeriodSec.toFixed(3)}s` : '🔴 红外光电门就绪');
    ctx.font = 'bold 9.5px ui-monospace, monospace';
    const gw = ctx.measureText(gateText).width + 12;
    ctx.fillStyle = triggered ? 'rgba(20, 83, 45, 0.92)' : 'rgba(15, 28, 46, 0.88)';
    ctx.strokeStyle = triggered ? '#4ade80' : '#f87171';
    ctx.lineWidth = 1;
    roundRectPath(ctx, pivotX - gw / 2, gateLabelY - 9, gw, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = triggered ? '#bbf7d0' : '#fecaca';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gateText, pivotX, gateLabelY);
    ctx.restore();

    // 双摆虚影对比：Reference Pendulum A（同枢轴半透明青色虚影）
    if (this.pendAnim.ghost) {
      const g = this.pendAnim.ghost;
      const gLenPx = 68 + ((g.lengthCm - 15) / 105) * 168;
      const gAngleRad = ((g.amplitudeDeg * Math.PI) / 180) * Math.cos(g.phase);
      const gBobX = pivotX + Math.sin(gAngleRad) * gLenPx;
      const gBobY = pivotY + Math.cos(gAngleRad) * gLenPx;
      const gMassObj = PENDULUM_MASSES.find((m) => m.massG === g.massG) || PENDULUM_MASSES[1];

      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY);
      ctx.lineTo(gBobX, gBobY);
      ctx.stroke();

      ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gBobX, gBobY, gMassObj.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#0c4a6e';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`A ${g.massG}g`, gBobX, gBobY + 1);
      ctx.restore();
    }

    // 探针光学量角辅助射线
    if (this.probe?.isEnabled()) {
      const pos = this.probe.getNormPos();
      const px = pos.nx * W;
      const py = pos.ny * H;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pivotX, pivotY);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();
    }

    // 绷直的摆绳（实时摆 B）
    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    // 标出摆长文字
    ctx.fillStyle = '#1e3a8a';
    ctx.font = 'bold 11.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`L = ${p.lengthCm} cm`, (pivotX + bobX) / 2 + 10, (pivotY + bobY) / 2);

    // 黄铜球摆锤（大小随 massG 明显变化）
    const r = massObj.radius;
    const bobGrad = ctx.createRadialGradient(bobX - r * 0.35, bobY - r * 0.35, 2, bobX, bobY, r);
    bobGrad.addColorStop(0, '#fef08a');
    bobGrad.addColorStop(0.45, '#eab308');
    bobGrad.addColorStop(1, '#854d0e');
    ctx.fillStyle = bobGrad;
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bobX, bobY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#451a03';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.pendAnim.ghost ? `B ${p.massG}g` : `${p.massG}g`, bobX, bobY + 1);

    // 瞬时切向速度矢量箭头（绘制在摆锤前景并从摆锤边缘向外延伸，避免被摆锤遮挡）
    if (this.showOverlays && energy.speedMs > 0.03) {
      const dir = -Math.sin(this.pendAnim.phase) >= 0 ? 1 : -1;
      const tx = Math.cos(angleRad) * dir;
      const ty = -Math.sin(angleRad) * dir;
      const vLen = clamp(energy.speedMs * 42, 18, 56);
      const vx1 = bobX + tx * (r + 2);
      const vy1 = bobY + ty * (r + 2);
      const vx2 = vx1 + tx * vLen;
      const vy2 = vy1 + ty * vLen;
      const vLabelOffsetY = gateLabelY > gateY ? -14 : 14;
      drawArrow(ctx, vx1, vy1, vx2, vy2, '#0284c7', `v=${energy.speedMs.toFixed(2)}`, vLabelOffsetY);
    }
    ctx.restore();

    // 右侧复古黄铜秒表与光电门 HUD
    this.renderStopwatchHUD(ctx, p);
  }

  renderStopwatchHUD(ctx, p) {
    const sw = this.pendAnim.stopwatch;
    const panelX = 372;
    const panelY = 24;
    const panelW = 246;
    const panelH = 300;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = sw.flashTimer > 0 ? '#16a34a' : '#e2c792';
    ctx.lineWidth = sw.flashTimer > 0 ? 3 : 2;
    roundRectPath(ctx, panelX, panelY, panelW, panelH, 18);
    ctx.fill();
    ctx.stroke();

    // 顶部标题
    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⏱️ 伽利略秒表与计数器', panelX + panelW / 2, panelY + 22);

    // 圆形黄铜表盘
    const cx = panelX + panelW / 2;
    const cy = panelY + 98;
    const R = 56;

    // 外圈黄铜框
    const bezel = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    bezel.addColorStop(0, '#fcd34d');
    bezel.addColorStop(1, '#b45309');
    ctx.fillStyle = bezel;
    ctx.beginPath();
    ctx.arc(cx, cy, R + 6, 0, Math.PI * 2);
    ctx.fill();

    // 表盘面
    ctx.fillStyle = '#fffdf5';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // 12 刻度
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = i % 3 === 0 ? '#78350f' : '#cbd5e1';
      ctx.lineWidth = i % 3 === 0 ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8));
      ctx.lineTo(cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2));
      ctx.stroke();
    }

    // 10 次摆动进度绿环
    const progress = sw.running
      ? sw.swings / sw.targetSwings
      : (sw.lastCompleteSec !== null ? 1 : 0);
    if (progress > 0) {
      ctx.strokeStyle = sw.running ? '#0284c7' : '#16a34a';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, R - 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
    }

    // 指针（实时同步秒表或当前周期相位）
    const handAngle = sw.running
      ? ((sw.elapsedSec % 10) / 10) * Math.PI * 2 - Math.PI / 2
      : (this.pendAnim.phase % (Math.PI * 2)) - Math.PI / 2;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(handAngle) * (R - 16), cy + Math.sin(handAngle) * (R - 16));
    ctx.stroke();

    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();

    // 中心数字
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    const displayTime = sw.running
      ? `${sw.elapsedSec.toFixed(1)}s`
      : (sw.lastCompleteSec !== null ? `${sw.lastCompleteSec.toFixed(2)}s` : `${p.tenSwingsSec.toFixed(2)}s`);
    ctx.fillText(displayTime, cx, cy + 22);

    // 下方实时物理数据格（集成红外光电门实测周期）
    const pg = this.pendAnim.photogate;
    const cards = [
      { k: '摆动计数', v: sw.running ? `${sw.swings} / 10 次` : (sw.lastCompleteSec !== null ? '10 / 10 ✅' : '随时可测'), c: '#0f766e' },
      { k: '单次周期 T', v: `${p.periodSec.toFixed(2)} 秒`, c: '#b45309' },
      { k: '10 次摆动用时', v: `${p.tenSwingsSec.toFixed(2)} 秒`, c: '#0284c7' },
      { k: '🔴 光电门 T', v: pg.measuredPeriodSec ? `${pg.measuredPeriodSec.toFixed(3)} s` : '待遮光触发', c: '#dc2626' },
    ];
    cards.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = panelX + 12 + col * 114;
      const by = panelY + 174 + row * 50;
      ctx.fillStyle = '#f5f8fc';
      ctx.strokeStyle = '#cfdbe8';
      ctx.lineWidth = 1;
      roundRectPath(ctx, bx, by, 108, 42, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(item.k, bx + 8, by + 15);
      ctx.fillStyle = item.c;
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(item.v, bx + 8, by + 33);
    });

    // 第 3 关校准节拍提示条（零摆长剧透）
    const cfg = this.currentConfig();
    if (!this.isSandbox && cfg.goal && cfg.goal.targetPeriodSec !== undefined) {
      const diff = p.periodSec - cfg.goal.targetPeriodSec;
      const tol = cfg.goal.periodToleranceSec || 0.04;
      const onTarget = Math.abs(diff) <= tol;
      const msg = onTarget
        ? '✅ 精准 1 秒/摆节拍！'
        : (diff > 0 ? '🐢 走慢了（单摆 > 1 秒）' : '🐇 走快了（单摆 < 1 秒）');
      ctx.fillStyle = onTarget ? '#dcfce7' : '#fef3c7';
      ctx.strokeStyle = onTarget ? '#16a34a' : '#f59e0b';
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, panelX + 14, panelY + 274, panelW - 28, 22, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = onTarget ? '#15803d' : '#92400e';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(msg, cx, panelY + 289);
    }

    ctx.restore();
  }

  // -------------------- 表面材质纹理绘制（冰面/木板/毛巾/砂纸） --------------------
  drawSurfaceStrip(ctx, x1, y1, x2, y2, surfaceId, thickness = 11) {
    const s = SURFACES[surfaceId] || SURFACES.wood;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(ang);

    const grad = ctx.createLinearGradient(0, 0, 0, thickness);
    grad.addColorStop(0, s.topColor);
    grad.addColorStop(1, s.bodyColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, len, thickness);

    ctx.strokeStyle = s.borderColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, len, thickness);

    // 专属材质细节纹理
    if (surfaceId === 'ice') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 2;
      for (let x = 14; x < len - 10; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 2);
        ctx.lineTo(x + 12, thickness - 2);
        ctx.stroke();
      }
    } else if (surfaceId === 'wood') {
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.28)';
      ctx.lineWidth = 1;
      for (let y = 3; y < thickness - 1; y += 3) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(len, y);
        ctx.stroke();
      }
    } else if (surfaceId === 'towel') {
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 1.4;
      for (let x = 4; x < len - 4; x += 8) {
        ctx.beginPath();
        ctx.arc(x, 0, 3, Math.PI, 0);
        ctx.stroke();
      }
    } else if (surfaceId === 'sandpaper') {
      for (let x = 4; x < len - 3; x += 5) {
        const yOff = ((x * 13) % Math.max(2, thickness - 4)) + 2;
        ctx.fillStyle = (x % 10 === 0) ? '#f59e0b' : '#292524';
        ctx.fillRect(x, yOff, 2, 2);
      }
    }

    ctx.restore();
  }

  // -------------------- 木块 + 配重 + 旋转轮子绘制 --------------------
  drawCart(ctx, cx, bottomY, angleRad, loadBlocks, hasWheels, wheelAngle = 0, scale = 1) {
    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.rotate(angleRad);
    ctx.scale(scale, scale);

    const wheelR = 8;
    const lift = hasWheels ? wheelR + 2 : 0;
    const bodyW = 48;
    const bodyH = 22;

    // 轮子（在木块下方）
    if (hasWheels) {
      const wheelsX = [-15, 15];
      for (const wx of wheelsX) {
        const wy = -wheelR;
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(wx, wy, wheelR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(wx, wy, wheelR - 3, 0, Math.PI * 2);
        ctx.fill();
        // 旋转轮辐
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.8;
        for (let k = 0; k < 3; k++) {
          const a = wheelAngle + (k * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(wx - Math.cos(a) * 5, wy - Math.sin(a) * 5);
          ctx.lineTo(wx + Math.cos(a) * 5, wy + Math.sin(a) * 5);
          ctx.stroke();
        }
      }
    }

    // 主木块车体
    const woodGrad = ctx.createLinearGradient(0, -lift - bodyH, 0, -lift);
    woodGrad.addColorStop(0, '#f6c88a');
    woodGrad.addColorStop(1, '#c58038');
    ctx.fillStyle = woodGrad;
    ctx.strokeStyle = '#7c4a1d';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -bodyW / 2, -lift - bodyH, bodyW, bodyH, 5);
    ctx.fill();
    ctx.stroke();

    // 金属配重块（叠加在木块上方）
    for (let i = 0; i < loadBlocks; i++) {
      const bw = 32;
      const bh = 10;
      const by = -lift - bodyH - (i + 1) * (bh + 1);
      const wg = ctx.createLinearGradient(-bw / 2, by, bw / 2, by);
      wg.addColorStop(0, '#64748b');
      wg.addColorStop(0.5, '#cbd5e1');
      wg.addColorStop(1, '#475569');
      ctx.fillStyle = wg;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, -bw / 2, by, bw, bh, 3);
      ctx.fill();
      ctx.stroke();
    }

    // 质量文字标注
    const massKg = computeCartMassKg(loadBlocks);
    ctx.fillStyle = '#451a03';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${massKg.toFixed(1)}kg`, 0, -lift - bodyH / 2 + 1);

    ctx.restore();
  }

  // -------------------- 2. 斜面与摩擦跑道场景 --------------------
  renderRampScene(ctx) {
    const run = computeRampRun(this.lab);
    const cfg = this.currentConfig();
    const trackMaxM = this.getTrackMaxM(run);

    const floorY = 292;
    const footX = 186;
    const rightX = 610;
    const trackSpanPx = rightX - footX;
    const rampPx = 132;
    const rad = (run.angleDeg * Math.PI) / 180;
    const topX = footX - Math.cos(rad) * rampPx;
    const topY = floorY - Math.sin(rad) * rampPx;

    // 桌面基底
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, floorY + 11, W, H - floorY - 11);

    // 左上角画布迷你实时机械能柱状图
    this.drawMiniEnergyOverlay(ctx, 12, 10, 120, 74);

    // 实木斜面楔块支撑
    ctx.save();
    const wedgeGrad = ctx.createLinearGradient(topX, topY, footX, floorY);
    wedgeGrad.addColorStop(0, '#d6a46c');
    wedgeGrad.addColorStop(1, '#a9713b');
    ctx.fillStyle = wedgeGrad;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(footX, floorY);
    ctx.lineTo(topX, floorY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 角度弧（先画在木楔内，由表面层自然收边）
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(footX, floorY, 30, Math.PI, Math.PI + rad);
    ctx.stroke();
    ctx.restore();

    // 跑道表面材质（斜坡段 + 平地段）
    this.drawSurfaceStrip(ctx, topX, topY, footX, floorY, run.surfaceId, 10);
    this.drawSurfaceStrip(ctx, footX, floorY, rightX, floorY, run.surfaceId, 11);

    // 坡度角度读数徽章（置于斜面底座下方桌面空白区，确保任意角度 10°~45° 零裁切）
    ctx.save();
    const badgeX = Math.min(126, (topX + footX) / 2);
    const badgeY = floorY + 28;
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, badgeX - 31, badgeY - 11, 62, 22, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`📐 ${run.angleDeg}°`, badgeX, badgeY + 0.5);
    ctx.restore();

    // 目标绿色着陆区
    if (!this.isSandbox && Array.isArray(cfg.targetZoneM)) {
      const [minM, maxM] = cfg.targetZoneM;
      const zx1 = footX + clamp(minM / trackMaxM, 0, 1) * trackSpanPx;
      const zx2 = footX + clamp(maxM / trackMaxM, 0, 1) * trackSpanPx;
      ctx.save();
      ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
      ctx.fillRect(zx1, floorY - 52, zx2 - zx1, 52);
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(zx1, floorY - 52, zx2 - zx1, 52);
      ctx.setLineDash([]);

      // 顶部旗帜横幅
      ctx.fillStyle = '#16a34a';
      roundRectPath(ctx, (zx1 + zx2) / 2 - 54, floorY - 76, 108, 20, 9);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🎯 ${minM.toFixed(2)}~${maxM.toFixed(2)}m`, (zx1 + zx2) / 2, floorY - 62);
      ctx.restore();
    }

    // 距离刻度标尺
    ctx.save();
    const stepM = trackMaxM <= 3.5 ? 0.5 : (trackMaxM <= 6.5 ? 1.0 : 2.0);
    ctx.strokeStyle = '#475569';
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    for (let m = 0; m <= trackMaxM + 0.001; m += stepM) {
      const x = footX + (m / trackMaxM) * trackSpanPx;
      ctx.beginPath();
      ctx.moveTo(x, floorY + 11);
      ctx.lineTo(x, floorY + 20);
      ctx.stroke();
      ctx.fillText(`${m.toFixed(stepM < 1 ? 1 : 0)}m`, x, floorY + 34);
    }
    ctx.restore();

    // 计算小车位置与姿态
    const a = this.rampAnim;
    let cartX = topX + Math.cos(rad) * 26;
    let cartY = topY + Math.sin(rad) * 26;
    let cartAngle = rad;
    let overflowed = false;

    if (a.state === 'stuck') {
      const jitter = a.shakeTimer > 0 ? Math.sin(this.time * 55) * 2.5 : 0;
      cartX += jitter;
    } else if (a.state === 'ramp') {
      const travel = lerp(26, rampPx - 8, a.rampProgress);
      cartX = topX + Math.cos(rad) * travel;
      cartY = topY + Math.sin(rad) * travel;
    } else if (a.state === 'flat' || a.state === 'stopped') {
      const ratio = a.flatDistM / trackMaxM;
      overflowed = ratio > 1;
      cartX = footX + Math.min(0.98, ratio) * trackSpanPx;
      cartY = floorY;
      cartAngle = 0;
    }

    // 粒子尘埃/雪花
    for (const pt of a.particles) {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 定格对比虚影车 A（点击「📌 定格对比」后常驻参照）
    if (this.ghostRamp) {
      const gr = this.ghostRamp;
      const gDist = gr.slidDown ? gr.slideDistanceM : 0;
      const gx = footX + clamp(gDist / trackMaxM, 0, 0.98) * trackSpanPx;
      ctx.save();
      ctx.globalAlpha = 0.45;
      this.drawCart(ctx, gx, floorY, 0, gr.loadBlocks, gr.hasWheels, 0, 0.96);
      ctx.globalAlpha = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(gx, floorY - 58);
      ctx.lineTo(gx, floorY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#0284c7';
      roundRectPath(ctx, clamp(gx - 38, footX, rightX - 78), floorY - 78, 76, 18, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`📌 A ${gDist.toFixed(2)}m`, clamp(gx, footX + 38, rightX - 40), floorY - 69);
      ctx.restore();
    }

    // 绘制木块小车
    this.drawCart(ctx, cartX, cartY, cartAngle, run.loadBlocks, run.hasWheels, a.wheelAngle, 1);

    // 受力矢量箭头
    if (this.showOverlays) {
      const fLen = clamp(24 + run.frictionForceN * 8, 22, 86);
      if (a.state === 'flat' || a.state === 'stopped') {
        drawArrow(ctx, cartX, cartY - 14, cartX - fLen, cartY - 14, '#dc2626', `Ff ${run.frictionForceN.toFixed(2)}N`, -12);
        if (a.state === 'flat') {
          drawArrow(ctx, cartX, cartY - 26, cartX + 52, cartY - 26, '#0284c7', '运动方向 →', -10);
        }
      } else {
        // 斜坡上的重力与沿斜面摩擦阻力
        drawArrow(ctx, cartX, cartY - 14, cartX, cartY + 32, '#ea580c', `G ${run.liftWeightN.toFixed(1)}N`, 0);
        const fx = cartX - Math.cos(rad) * Math.min(54, fLen);
        const fy = cartY - 14 - Math.sin(rad) * Math.min(54, fLen);
        drawArrow(ctx, cartX, cartY - 14, fx, fy, '#dc2626', 'Ff', -10);
      }
    }

    // 卡住或超标尺提示气泡
    if (a.state === 'stuck') {
      ctx.save();
      ctx.fillStyle = '#fee2e2';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2;
      roundRectPath(ctx, cartX + 18, cartY - 62, 180, 30, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🛑 摩擦力太大，卡在斜坡啦！', cartX + 108, cartY - 43);
      ctx.restore();
    } else if (overflowed && (a.state === 'flat' || a.state === 'stopped')) {
      ctx.save();
      ctx.fillStyle = '#fff7ed';
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 2;
      roundRectPath(ctx, rightX - 186, floorY - 112, 178, 28, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c2410c';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`💨 冲出标尺！实滑 ${run.slideDistanceM.toFixed(2)} m`, rightX - 97, floorY - 94);
      ctx.restore();
    }

    // 右上角实时参数读数卡
    this.renderCornerHUD(ctx, [
      `${SURFACES[run.surfaceId].emoji} ${SURFACES[run.surfaceId].name} · ${run.hasWheels ? '🛞 滚动' : '🪵 滑动'}`,
      `有效 μ = ${run.muEff.toFixed(3)} ｜ 动摩擦 ${run.frictionForceN.toFixed(2)} N`,
      this.lab.rampLaunched
        ? `实测滑行：${run.slideDistanceM.toFixed(2)} m（坡底 ${run.speedMs.toFixed(2)} m/s）`
        : '点击“释放滑行测试”或轻点画布释放！',
    ]);
  }

  // -------------------- 3. 水平弹簧测力计场景 --------------------
  renderDynamometerScene(ctx) {
    const d = computeDynamometerPull(this.lab);
    const floorY = 266;
    const trackX1 = 36;
    const trackX2 = 606;

    // 桌面基底与材质跑道
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, floorY + 12, W, H - floorY - 12);
    this.drawSurfaceStrip(ctx, trackX1, floorY, trackX2, floorY, d.surfaceId, 12);

    // 左上角实时能量/做功迷你柱状图
    this.drawMiniEnergyOverlay(ctx, 12, 10, 118, 72);

    // 定格参考拉力 A 标记
    if (this.ghostPullForceN !== null) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, 140, 14, 152, 26, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`📌 参考拉力 A: ${this.ghostPullForceN.toFixed(2)} N`, 216, 27);
      ctx.restore();
    }

    const ease = this.pullAnim.running
      ? 1 - (1 - this.pullAnim.progress) * (1 - this.pullAnim.progress)
      : (this.lab.pullTested ? 1 : 0);

    const cartX = lerp(110, 232, ease);
    const liveForce = this.pullAnim.running ? this.pullAnim.currentForceN : (this.lab.pullTested ? d.pullForceN : 0);

    this.drawCart(ctx, cartX, floorY, 0, d.loadBlocks, d.hasWheels, this.pullAnim.wheelAngle, 1.15);

    // 绘制水平弹簧测力计（挂钩在木块右侧）
    const hookX = cartX + 28;
    const hookY = floorY - (d.hasWheels ? 23 : 13);
    this.drawSpringDynamometer(ctx, hookX, hookY, 0, liveForce, 16, this.currentConfig().goal?.maxPullForceN);

    // 受力矢量箭头（水平匀速：F拉 = Ff；绿色拉力箭头抬升至数字读数牌上方防遮挡）
    if (this.showOverlays && this.lab.pullTested) {
      const len = clamp(28 + liveForce * 6.5, 28, 108);
      const leftTipX = Math.max(18, cartX - 30 - len);
      drawArrow(ctx, cartX - 30, floorY - 22, leftTipX, floorY - 22, '#dc2626', `Ff ${liveForce.toFixed(2)}N`, -13);
      drawArrow(ctx, hookX + 8, hookY - 56, hookX + 8 + len, hookY - 56, '#16a34a', `F拉 ${liveForce.toFixed(2)}N`, -14);
    }

    this.renderCornerHUD(ctx, [
      `水平匀速拉动：${SURFACES[d.surfaceId].emoji} ${SURFACES[d.surfaceId].name} · ${d.massKg.toFixed(1)} kg`,
      `摩擦方式：${d.hasWheels ? '🛞 小轮子滚动' : '🪵 无轮滑动'}（μ = ${d.muEff.toFixed(3)}）`,
      this.lab.pullTested
        ? `测力计读数：F拉 = Ff = ${d.pullForceN.toFixed(2)} N`
        : '点击“弹簧测力计匀速拉测”读取牛顿示数！',
    ]);
  }

  // -------------------- 4. 沿斜面向上拉（斜面省力）场景 --------------------
  renderInclinePullScene(ctx) {
    const u = computeUphillPull(this.lab);
    const cfg = this.currentConfig();
    const floorY = 304;
    const footX = 72;
    const rampPx = 285;
    const rad = (u.angleDeg * Math.PI) / 180;
    const topX = footX + Math.cos(rad) * rampPx;
    const topY = floorY - Math.sin(rad) * rampPx;

    // 桌面与高台
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, floorY + 10, W, H - floorY - 10);

    // 左上角画布迷你实时机械能/做功柱状图
    this.drawMiniEnergyOverlay(ctx, 12, 10, 118, 72);

    if (this.ghostPullForceN !== null) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 28, 46, 0.9)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, 138, 12, 152, 26, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`📌 参考上拉 A: ${this.ghostPullForceN.toFixed(2)} N`, 214, 25);
      ctx.restore();
    }

    // 右侧高台
    ctx.fillStyle = '#d6c5a3';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2;
    ctx.fillRect(topX, topY, 94, floorY - topY + 10);
    ctx.strokeRect(topX, topY, 94, floorY - topY + 10);

    // 斜面木楔
    ctx.fillStyle = '#c9935a';
    ctx.beginPath();
    ctx.moveTo(footX, floorY);
    ctx.lineTo(topX, topY);
    ctx.lineTo(topX, floorY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 倾角弧线与表层材质
    ctx.strokeStyle = '#fffbeb';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(footX, floorY, 34, -rad, 0);
    ctx.stroke();

    // 斜面材质表层
    this.drawSurfaceStrip(ctx, footX, floorY, topX, topY, u.surfaceId, 10);

    // 倾角读数徽章（置于底座下方空白桌面，防斜坡表面层裁切）
    ctx.save();
    const incBadgeX = footX + 54;
    const incBadgeY = floorY + 26;
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, incBadgeX - 31, incBadgeY - 11, 62, 22, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`📐 ${u.angleDeg}°`, incBadgeX, incBadgeY + 0.5);
    ctx.restore();

    // 小车沿斜面向上滑动位置
    const ease = this.pullAnim.running
      ? 1 - (1 - this.pullAnim.progress) * (1 - this.pullAnim.progress)
      : (this.lab.pullTested ? 0.62 : 0.22);
    const dist = lerp(52, 130, ease);
    const cx = footX + Math.cos(rad) * dist;
    const cy = floorY - Math.sin(rad) * dist;
    const liveForce = this.pullAnim.running ? this.pullAnim.currentForceN : (this.lab.pullTested ? u.uphillForceN : 0);

    this.drawCart(ctx, cx, cy, -rad, u.loadBlocks, u.hasWheels, this.pullAnim.wheelAngle, 1);

    // 沿斜面的弹簧测力计
    const hookOffset = 24;
    const hx = cx + Math.cos(rad) * hookOffset - Math.sin(rad) * 14;
    const hy = cy - Math.sin(rad) * hookOffset - Math.cos(rad) * 14;
    this.drawSpringDynamometer(ctx, hx, hy, -rad, liveForce, 18, cfg.goal?.maxUphillForceN, 0.85);

    // 右侧“竖直抬起 vs 斜面省力”柱状对比表
    this.renderEffortComparisonChart(ctx, u, cfg.goal?.maxUphillForceN);
  }

  renderEffortComparisonChart(ctx, u, targetMaxN) {
    const px = 456;
    const py = 24;
    const pw = 166;
    const ph = 258;
    const maxN = 18;
    const chartBottom = py + ph - 48;
    const chartH = 152;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, px, py, pw, ph, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚖️ 竖直抬重 vs 斜面上拉', px + pw / 2, py + 22);

    // 柱 1：竖直直接抬起 G
    const hG = clamp(u.liftWeightN / maxN, 0, 1) * chartH;
    ctx.fillStyle = '#f97316';
    roundRectPath(ctx, px + 26, chartBottom - hG, 44, hG, 6);
    ctx.fill();
    ctx.fillStyle = '#c2410c';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`${u.liftWeightN.toFixed(1)}N`, px + 48, chartBottom - hG - 8);
    ctx.fillStyle = '#475569';
    ctx.fillText('竖直抬起', px + 48, chartBottom + 16);

    // 柱 2：沿斜面向上拉 F
    const dispF = this.lab.pullTested ? u.uphillForceN : 0;
    const hF = clamp(dispF / maxN, 0, 1) * chartH;
    const ok = targetMaxN ? (this.lab.pullTested && u.uphillForceN <= targetMaxN) : u.savesForce;
    ctx.fillStyle = ok ? '#16a34a' : '#0284c7';
    if (hF > 2) {
      roundRectPath(ctx, px + 96, chartBottom - hF, 44, hF, 6);
      ctx.fill();
    }
    ctx.fillStyle = ok ? '#15803d' : '#0369a1';
    ctx.fillText(this.lab.pullTested ? `${u.uphillForceN.toFixed(1)}N` : '待测', px + 118, chartBottom - Math.max(8, hF) - 8);
    ctx.fillStyle = '#475569';
    ctx.fillText('斜面上拉', px + 118, chartBottom + 16);

    // 目标省力红/绿虚线
    if (targetMaxN) {
      const ty = chartBottom - clamp(targetMaxN / maxN, 0, 1) * chartH;
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(px + 14, ty);
      ctx.lineTo(px + pw - 14, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#15803d';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`目标 ≤ ${targetMaxN}N`, px + pw - 14, ty - 4);
    }

    // 底部省力总结
    ctx.textAlign = 'center';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillStyle = ok ? '#15803d' : '#64748b';
    const summary = this.lab.pullTested
      ? (u.savesForce ? `✨ 省力 ${u.forceSavedPct.toFixed(0)}%！` : '⚠️ 摩擦太大，未省力')
      : '点击拉测对比省力效果';
    ctx.fillText(summary, px + pw / 2, py + ph - 12);
    ctx.restore();
  }

  // -------------------- 弹簧测力计本体绘制 --------------------
  drawSpringDynamometer(ctx, x, y, angleRad, forceN, maxScaleN = 16, targetMaxN = null, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleRad);
    ctx.scale(scale, scale);

    const ratio = clamp(forceN / maxScaleN, 0, 1);
    const stretchPx = 12 + ratio * 56;
    const bodyX = 18;
    const bodyW = 148;
    const bodyH = 30;

    // 挂钩与拉杆
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(bodyX + 8, 0);
    ctx.stroke();

    // 测力计透明玻璃外壳
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, bodyX, -bodyH / 2, bodyW, bodyH, 8);
    ctx.fill();
    ctx.stroke();

    // 内部伸缩螺旋弹簧（从右端向左拉伸）
    const springEnd = bodyX + bodyW - 14;
    const springStart = springEnd - stretchPx - 28;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bodyX + 8, 0);
    ctx.lineTo(springStart, 0);
    const coils = 8;
    for (let i = 0; i <= coils; i++) {
      const cx = springStart + (i / coils) * (springEnd - springStart);
      const cy = i === 0 || i === coils ? 0 : (i % 2 === 0 ? -6 : 6);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();

    // 刻度线
    const scaleX1 = bodyX + 16;
    const scaleX2 = bodyX + bodyW - 16;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const tx = lerp(scaleX1, scaleX2, i / 4);
      ctx.beginPath();
      ctx.moveTo(tx, -bodyH / 2 + 2);
      ctx.lineTo(tx, -bodyH / 2 + 8);
      ctx.stroke();
    }

    // 目标阈值绿线
    if (targetMaxN !== null && targetMaxN !== undefined) {
      const tRatio = clamp(targetMaxN / maxScaleN, 0, 1);
      const tx = lerp(scaleX1, scaleX2, tRatio);
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, -bodyH / 2 + 1);
      ctx.lineTo(tx, bodyH / 2 - 1);
      ctx.stroke();
    }

    // 红色示数指针
    const ptrX = lerp(scaleX1, scaleX2, ratio);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(ptrX, -bodyH / 2 + 2);
    ctx.lineTo(ptrX - 5, -bodyH / 2 + 11);
    ctx.lineTo(ptrX + 5, -bodyH / 2 + 11);
    ctx.closePath();
    ctx.fill();

    // 右端拉环手柄
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bodyX + bodyW + 10, 0, 9, 0, Math.PI * 2);
    ctx.stroke();

    // 上方醒目牛顿读数牌
    const labelText = `${forceN.toFixed(2)} N`;
    ctx.fillStyle = '#0f172a';
    roundRectPath(ctx, bodyX + bodyW / 2 - 34, -bodyH / 2 - 26, 68, 21, 7);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, bodyX + bodyW / 2, -bodyH / 2 - 15);

    ctx.restore();
  }

  // -------------------- 5. 第 12 关双方案工程蓝图场景 --------------------
  renderEngineeringScene(ctx) {
    const brakeRun = computeRampRun(this.lab.brakeConfig);
    const carryPull = computeDynamometerPull(this.lab.carryConfig);
    const tested = this.lab.engineeringTested;

    // 左半区：30° 陡坡防滑测试
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = tested && brakeRun.slideDistanceM <= 0.20 ? '#16a34a' : '#fca5a5';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, 14, 18, 298, 344, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🛑 方案 A：30° 陡坡防滑刹停', 163, 44);
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('目标：重货车滑行 ≤ 0.20 m', 163, 62);

    const lFloorY = 264;
    const lFootX = 148;
    const lRampPx = 112;
    const lRad = (30 * Math.PI) / 180;
    const lTopX = lFootX - Math.cos(lRad) * lRampPx;
    const lTopY = lFloorY - Math.sin(lRad) * lRampPx;

    ctx.fillStyle = '#d6a46c';
    ctx.beginPath();
    ctx.moveTo(lTopX, lTopY);
    ctx.lineTo(lFootX, lFloorY);
    ctx.lineTo(lTopX, lFloorY);
    ctx.closePath();
    ctx.fill();
    this.drawSurfaceStrip(ctx, lTopX, lTopY, lFootX, lFloorY, brakeRun.surfaceId, 9);
    this.drawSurfaceStrip(ctx, lFootX, lFloorY, 296, lFloorY, brakeRun.surfaceId, 9);

    const slideNow = this.engAnim.running ? this.engAnim.brakeSlideM : (tested ? brakeRun.slideDistanceM : 0);
    let bx = lTopX + Math.cos(lRad) * 32;
    let by = lTopY + Math.sin(lRad) * 32;
    let bAng = lRad;
    if (tested && brakeRun.slidDown && slideNow > 0.01) {
      bx = lFootX + clamp(slideNow / 2.2, 0.06, 0.92) * 135;
      by = lFloorY;
      bAng = 0;
    }
    this.drawCart(ctx, bx, by, bAng, 2, brakeRun.hasWheels, this.engAnim.wheelAngle, 0.86);

    const bOk = tested && brakeRun.slideDistanceM <= 0.20;
    ctx.fillStyle = !tested ? '#f1f5f9' : (bOk ? '#dcfce7' : '#fee2e2');
    roundRectPath(ctx, 32, 298, 262, 46, 10);
    ctx.fill();
    ctx.fillStyle = !tested ? '#475569' : (bOk ? '#15803d' : '#b91c1c');
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(
      !tested
        ? `${SURFACES[brakeRun.surfaceId].emoji} ${SURFACES[brakeRun.surfaceId].name} · ${brakeRun.hasWheels ? '装轮' : '无轮'}（点击测试）`
        : (bOk ? `✅ 防滑成功！滑行 ${brakeRun.slideDistanceM.toFixed(2)} m` : `❌ 刹不住！滑出 ${brakeRun.slideDistanceM.toFixed(2)} m`),
      163,
      325,
    );
    ctx.restore();

    // 右半区：平地省力搬运测试
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = tested && carryPull.pullForceN <= 1.5 ? '#16a34a' : '#5eead4';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, 328, 18, 298, 344, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f766e';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🛞 方案 B：平地省力搬运', 477, 44);
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('目标：水平匀速拉力 ≤ 1.50 N', 477, 62);

    const rFloorY = 236;
    this.drawSurfaceStrip(ctx, 344, rFloorY, 610, rFloorY, carryPull.surfaceId, 10);

    const rEase = this.engAnim.running ? this.engAnim.progress : (tested ? 0.6 : 0);
    const rCartX = lerp(388, 424, rEase);
    const rForce = this.engAnim.running ? this.engAnim.carryForceN : (tested ? carryPull.pullForceN : 0);
    this.drawCart(ctx, rCartX, rFloorY, 0, 2, carryPull.hasWheels, this.engAnim.wheelAngle, 0.88);
    this.drawSpringDynamometer(ctx, rCartX + 24, rFloorY - (carryPull.hasWheels ? 18 : 10), 0, rForce, 12, 1.5, 0.78);

    const cOk = tested && carryPull.pullForceN <= 1.5;
    ctx.fillStyle = !tested ? '#f1f5f9' : (cOk ? '#dcfce7' : '#fee2e2');
    roundRectPath(ctx, 346, 298, 262, 46, 10);
    ctx.fill();
    ctx.fillStyle = !tested ? '#475569' : (cOk ? '#15803d' : '#b91c1c');
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(
      !tested
        ? `${SURFACES[carryPull.surfaceId].emoji} ${SURFACES[carryPull.surfaceId].name} · ${carryPull.hasWheels ? '装轮' : '无轮'}（点击测试）`
        : (cOk ? `✅ 省力成功！仅需 ${carryPull.pullForceN.toFixed(2)} N` : `❌ 太费力！需要 ${carryPull.pullForceN.toFixed(2)} N`),
      477,
      325,
    );
    ctx.restore();
  }

  renderCornerHUD(ctx, lines) {
    ctx.save();
    const w = 264;
    const h = 18 + lines.length * 19;
    const x = W - w - 16;
    const y = 14;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = '#e2d9c8';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    lines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#78350f' : (idx === 2 ? '#0369a1' : '#334155');
      ctx.font = idx === 0 ? 'bold 12px sans-serif' : 'bold 11px sans-serif';
      ctx.fillText(line, x + 12, y + 20 + idx * 19);
    });
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new PendulumFrictionLabGame();
});
