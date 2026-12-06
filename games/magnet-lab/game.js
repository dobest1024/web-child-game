// 磁铁与电磁铁实验室 (magnet-lab) - Pro 暗室电磁工作台、法拉第电磁感应、铁屑/磁畴与关卡引擎
import {
  MATERIALS,
  BARRIERS,
  isFerromagnetic,
  getMagnetPoles,
  computeBarrierTransmission,
  computeMagneticFieldAt,
  evaluatePoleInteraction,
  computeBarMagnetRegionStrength,
  computeElectromagnetStrength,
  computeCompassDeflectionDeg,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  computeMagneticFieldMT,
  computeDipoleDecayCurve,
  computeFaradayInduction,
  computeIronFilingAlignment,
  computeDomainAlignment,
  computeDomainAngles,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_QUESTIONS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:magnet-lab';
const W = 640;
const H = 380;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function lerpAngle(current, target, alpha) {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function lerpAxisAngle(current, target, alpha) {
  let diff = ((target - current + Math.PI / 2) % Math.PI) - Math.PI / 2;
  if (diff < -Math.PI / 2) diff += Math.PI;
  return current + diff * alpha;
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

function cloneState(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createIronFilingsField() {
  const filings = [];
  const cols = 20;
  const rows = 13;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const seed = (r * 37 + c * 17 + 11) % 97;
      const jx = ((seed % 13) - 6) * 1.85;
      const jy = (((seed * 7) % 13) - 6) * 1.75;
      const x = 30 + c * ((W - 60) / (cols - 1)) + jx;
      const y = 26 + r * ((H - 52) / (rows - 1)) + jy;
      const baseAngle = ((seed * 1.17) % Math.PI);
      const len = 7.5 + (seed % 5) * 0.9;
      filings.push({
        x: clamp(x, 18, W - 18),
        y: clamp(y, 18, H - 18),
        len,
        baseAngle,
        angle: baseAngle,
      });
    }
  }
  return filings;
}

function createDomainSeeds(count = 18) {
  const seeds = [];
  for (let i = 0; i < count; i += 1) {
    const hash = Math.sin((i + 1) * 12.9898) * 43758.5453;
    const frac = hash - Math.floor(hash);
    seeds.push((frac * 2 - 1) * Math.PI);
  }
  return seeds;
}

class MagnetLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.mode = 'level'; // 'level' | 'sandbox'
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = {};
    this.sandbox = cloneState(SANDBOX_MODE.initialState);
    this.sandboxExtra = {
      mag1: { x: 220, y: 190, angle: 0 },
      mag2: { x: 430, y: 190, angle: Math.PI },
      matId: 'ironNail',
      matX: 435,
      matY: 190,
      matMagX: 165,
      matMagY: 190,
      domainMatId: 'ironNail',
      domainMagX: 150,
      domainMagAngle: 0,
      domainScrambleBoost: 0,
    };

    // 法拉第电磁感应实验台实时物理状态
    this.faraday = {
      magnetX: 165,
      prevMagnetX: 165,
      velX: 0,
      emfMv: 0,
      currentMa: 0,
      galvAngle: 0,
      galvVel: 0,
      bulbGlow: 0,
      peakEmfMv: 0,
      peakCurrentMa: 0,
      electronPhase: 0,
      traceTime: 0,
      lastTracePush: 0,
      lastPulseSfx: 0,
      observedPos: false,
      observedNeg: false,
      autoMotion: null, // { targetX, speedPx }
    };

    // 铁屑与磁畴可视化数据
    this.ironFilings = createIronFilingsField();
    this.domainSeeds = createDomainSeeds(18);
    this.domainSmoothAngles = [...this.domainSeeds];
    this.domainObservedAligned = false;

    // 探针与图表状态
    this.chartMode = 'decay'; // 'decay' | 'electromagnet' | 'faraday'
    this.probeSample = null;
    this.probeDecaySamples = [];
    this.lastProbePlotDist = -99;
    this.ghostActive = false;

    // 动态物理动画状态
    this.anim = {
      time: 0,
      lastFrame: 0,
      needleAngles: new Float32Array(24),
      compassAngle: -Math.PI / 2,
      carVx: 0,
      activeZone: null,
      trayX: 320,
      trayY: 295,
      specimens: [],
      barMagX: 320,
      barMagY: 94,
      passMagX: 135,
      passMagY: 190,
      clipOffset: 0,
      cargoX: 165,
      cargoY: 292,
      cargoVy: 0,
      dropping: false,
      lastSnapId: null,
      lastRepelSfx: 0,
      callout: null,
      filingsScatterPulse: 0,
      lastTeleUpdate: 0,
    };

    this.drag = null;
    this.bindDOM();
    this.initProToolkit();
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
    return LEVELS[this.levelIdx];
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');
    this.elCanvasHint = document.getElementById('canvas-hint-chip');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elTimeMount = document.getElementById('time-controller-mount');
    this.elPredictMount = document.getElementById('predict-gate-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');

    this.elFieldToggle = document.getElementById('field-toggle-btn');
    this.elLinesToggle = document.getElementById('lines-toggle-btn');
    this.elFilingsToggle = document.getElementById('filings-toggle-btn');
    this.elDomainsToggle = document.getElementById('domains-toggle-btn');
    this.elStatusPrimary = document.getElementById('status-primary');
    this.elStatusSecondary = document.getElementById('status-secondary');
    this.elGhostBadge = document.getElementById('ghost-badge');
    this.elPanelTitle = document.getElementById('panel-title');

    // OLED Telemetry readouts
    this.elTeleB = document.getElementById('tele-b-val');
    this.elTeleAngle = document.getElementById('tele-angle-val');
    this.elTeleClips = document.getElementById('tele-clips-val');
    this.elTeleCurrent = document.getElementById('tele-current-val');

    // Control groups
    this.elCtrlSort = document.getElementById('ctrl-material-sort');
    this.elSortProgress = document.getElementById('sort-progress');
    this.elSortList = document.getElementById('material-sort-list');

    this.elCtrlBarZones = document.getElementById('ctrl-bar-zones');
    this.elZoneProgress = document.getElementById('zone-progress');
    this.elZoneReadout = document.getElementById('zone-readout');

    this.elCtrlHand = document.getElementById('ctrl-hand-magnet');
    this.elHandPoleVal = document.getElementById('hand-pole-val');
    this.elFlipHandBtn = document.getElementById('flip-hand-btn');
    this.elHandLeftBtn = document.getElementById('hand-left-btn');
    this.elHandRightBtn = document.getElementById('hand-right-btn');
    this.elHandSlider = document.getElementById('hand-x-slider');

    this.elCtrlBarrierPass = document.getElementById('ctrl-barrier-pass');
    this.elPassProgress = document.getElementById('pass-progress');
    this.elPassBarrierBtns = document.getElementById('pass-barrier-btns');
    this.elTestPassBtn = document.getElementById('test-pass-btn');

    this.elCtrlTransform = document.getElementById('ctrl-magnet-transform');
    this.elMagAngleVal = document.getElementById('mag-angle-val');
    this.elMagRotLeft = document.getElementById('mag-rot-left');
    this.elMagFlipBtn = document.getElementById('mag-flip-btn');
    this.elMagRotRight = document.getElementById('mag-rot-right');
    this.elSandboxMag2Row = document.getElementById('sandbox-mag2-row');
    this.elToggleMag2Btn = document.getElementById('toggle-mag2-btn');
    this.elFlipMag2Btn = document.getElementById('flip-mag2-btn');

    this.elCtrlMystery = document.getElementById('ctrl-mystery-guess');
    this.elMysteryBadge = document.getElementById('mystery-inspect-badge');
    this.elProbeLeftBtn = document.getElementById('probe-left-btn');
    this.elProbeRightBtn = document.getElementById('probe-right-btn');

    this.elCtrlShield = document.getElementById('ctrl-shield-selector');
    this.elShieldTransVal = document.getElementById('shield-trans-val');
    this.elShieldBtns = document.getElementById('shield-barrier-btns');
    this.elThicknessSlider = document.getElementById('thickness-slider');
    this.elThicknessVal = document.getElementById('thickness-val');
    this.elThickDec = document.getElementById('thick-dec');
    this.elThickInc = document.getElementById('thick-inc');

    this.elCtrlSandboxMats = document.getElementById('ctrl-sandbox-materials');
    this.elSandboxMatVal = document.getElementById('sandbox-mat-val');
    this.elSandboxMatGrid = document.getElementById('sandbox-mat-grid');

    // Pro Feature 1: Faraday Induction Bench controls
    this.elCtrlFaraday = document.getElementById('ctrl-faraday');
    this.elFaradayPeakVal = document.getElementById('faraday-peak-val');
    this.elFaradayTurnsVal = document.getElementById('faraday-turns-val');
    this.elFaradayTurnsBtns = document.getElementById('faraday-turns-btns');
    this.elFaradayFlipBtn = document.getElementById('faraday-flip-btn');
    this.elFaradayVelVal = document.getElementById('faraday-vel-val');
    this.elFaradaySlider = document.getElementById('faraday-x-slider');
    this.elFaradaySlowBtn = document.getElementById('faraday-slow-btn');
    this.elFaradayFastBtn = document.getElementById('faraday-fast-btn');
    this.elFaradayPushBtn = document.getElementById('faraday-push-btn');
    this.elFaradayPullBtn = document.getElementById('faraday-pull-btn');
    this.elFaradayReadout = document.getElementById('faraday-readout');

    // Pro Feature 2: Domain Microscope controls
    this.elCtrlDomains = document.getElementById('ctrl-domains');
    this.elDomainAlignVal = document.getElementById('domain-align-val');
    this.elDomainMatVal = document.getElementById('domain-mat-val');
    this.elDomainMatBtns = document.getElementById('domain-mat-btns');
    this.elDomainBVal = document.getElementById('domain-b-val');
    this.elDomainSlider = document.getElementById('domain-x-slider');
    this.elDomainDemagBtn = document.getElementById('domain-demag-btn');
    this.elDomainMagBtn = document.getElementById('domain-mag-btn');
    this.elDomainFlipBtn = document.getElementById('domain-flip-btn');
    this.elDomainScrambleBtn = document.getElementById('domain-scramble-btn');
    this.elDomainReadout = document.getElementById('domain-readout');

    // Electromagnet controls
    this.elCtrlEm = document.getElementById('ctrl-electromagnet');
    this.elEmClipsVal = document.getElementById('em-clips-val');
    this.elEmSwitchWrap = document.getElementById('em-switch-wrap');
    this.elEmSwitchBtn = document.getElementById('em-switch-btn');
    this.elEmCoreWrap = document.getElementById('em-core-wrap');
    this.elEmCoreBtn = document.getElementById('em-core-btn');
    this.elEmTurnsWrap = document.getElementById('em-turns-wrap');
    this.elEmTurnsVal = document.getElementById('em-turns-val');
    this.elEmTurnsSlider = document.getElementById('em-turns-slider');
    this.elTurnsDec = document.getElementById('turns-dec');
    this.elTurnsInc = document.getElementById('turns-inc');
    this.elEmBatsWrap = document.getElementById('em-batteries-wrap');
    this.elEmBatsVal = document.getElementById('em-bats-val');
    this.elEmBatBtns = document.getElementById('em-bat-btns');
    this.elEmPolWrap = document.getElementById('em-polarity-wrap');
    this.elEmPolBtn = document.getElementById('em-polarity-btn');
    this.elEmCraneWrap = document.getElementById('em-crane-wrap');
    this.elCranePosVal = document.getElementById('crane-pos-val');
    this.elCraneSlider = document.getElementById('crane-slider');
    this.elCraneLeftBtn = document.getElementById('crane-left-btn');
    this.elCraneRightBtn = document.getElementById('crane-right-btn');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHelperRow = document.getElementById('helper-row');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
    this.elNextBtn = document.getElementById('next-btn');

    // Tab 2: Chart switcher & mounts
    this.elChartModeTag = document.getElementById('chart-mode-tag');
    this.elChartModeBtns = document.getElementById('chart-mode-btns');
    this.elChartDecayMount = document.getElementById('chart-decay-mount');
    this.elChartEmMount = document.getElementById('chart-em-mount');
    this.elChartFaradayMount = document.getElementById('chart-faraday-mount');
    this.elChartNote = document.getElementById('chart-note');

    // Tab 3: Pro launchers & unlocked cards
    this.elLaunchFaradayBtn = document.getElementById('launch-faraday-btn');
    this.elLaunchDomainsBtn = document.getElementById('launch-domains-btn');
    this.elLaunchFilingsBtn = document.getElementById('launch-filings-btn');
    this.elReturnMissionBtn = document.getElementById('return-mission-btn');
    this.elUnlockedCountVal = document.getElementById('unlocked-count-val');
    this.elUnlockedCardsList = document.getElementById('unlocked-cards-list');

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  initProToolkit() {
    // 1. 暗室电磁精密工作台 + 3 标签右侧仪器坞
    this.workbench = initLabWorkbench({
      theme: 'dark',
      labCode: 'PHY-08',
      discipline: '磁场与电磁感应',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 电磁操控',
          data: '📊 磁场曲线与记录',
          guide: '📖 法拉第感应与磁畴',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.refreshCharts();
          } else if (tabId === 'guide') {
            this.renderUnlockedCards();
          }
        },
      },
    });

    // 2. 仿真时间控制栏（暂停 / 慢放 / 单步 / 定格对照 / 霍尔高斯计）
    this.timeCtrl = createTimeController(this.elTimeMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 60,
      allowSnapshot: true,
      snapshotLabel: '定格对照',
      allowProbeToggle: true,
      probeLabel: '霍尔高斯计',
      keyboardShortcuts: true,
      spaceKey: false,
      onStep: (dt) => {
        this.stepSimulation(dt);
        this.renderCanvas();
        this.updateTelemetry();
      },
      onSnapshot: (active) => {
        this.toggleChartGhost(active);
        sound.playClick();
      },
      onProbeToggle: (active) => {
        this.probe.setEnabled(active);
        sound.playClick();
        if (active) {
          this.probe.refresh();
          this.showCallout('🔍 拖动霍尔高斯计测量 B(mT) 与 1/r³ 衰减！', W / 2, 42);
        }
        this.updateTelemetry();
      },
    });

    // 3. 可拖动霍尔效应高斯计探针（style: 'gauss'）
    this.probe = createCanvasProbe(this.canvas, {
      style: 'gauss',
      label: '霍尔高斯计',
      unit: 'mT',
      enabled: false,
      defaultPos: { nx: 0.72, ny: 0.34 },
      onSample: (nx, ny) => this.sampleHallProbe(nx, ny),
    });

    // 4. 三模式实时电磁数据图表（B(r)衰减 / 电磁铁柱状图 / 法拉第感应脉冲）
    this.decayChart = createLiveChart(this.elChartDecayMount, {
      title: '磁场距离衰减 B(r) ∝ 1/r³',
      type: 'line',
      xLabel: '距离 r',
      xUnit: 'cm',
      yLabel: '磁感应强度 B',
      yUnit: 'mT',
      xRange: [2, 14],
      height: 184,
      theme: 'dark',
      series: [
        { id: 'theory', label: '轴线理论 B(r)', color: '#38bdf8' },
        { id: 'probe', label: '霍尔探针实测', color: '#34d399' },
      ],
      onClear: () => {
        this.probeDecaySamples = [];
        this.lastProbePlotDist = -99;
        this.refreshDecayChart();
      },
    });

    this.emChart = createLiveChart(this.elChartEmMount, {
      title: '线圈匝数/电池 vs 吸起回形针',
      type: 'bar',
      xLabel: '线圈匝数',
      xUnit: '匝',
      yLabel: '吸起回形针',
      yUnit: '枚',
      xRange: [5, 85],
      yRange: [0, 26],
      height: 184,
      theme: 'dark',
      series: [
        { id: 'current', label: '当前电池配置', color: '#fbbf24' },
        { id: 'base', label: '1节电池基准', color: '#38bdf8' },
      ],
    });

    this.faradayChart = createLiveChart(this.elChartFaradayMount, {
      title: '法拉第感应电动势 E(t) 示波',
      type: 'line',
      xLabel: '时间 t',
      xUnit: 's',
      yLabel: '感应电动势 E',
      yUnit: 'mV',
      yRange: [-280, 280],
      height: 184,
      maxPoints: 90,
      theme: 'dark',
      series: [
        { id: 'emf', label: '感应电动势 E', color: '#34d399' },
      ],
    });

    // 5. 电磁实验数据记录本 + 报告卡
    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '电磁实验数据记录本',
      labTitle: '磁铁与电磁铁实验室 (PHY-08)',
      columns: [
        { key: 'setup', label: '场景/装置' },
        { key: 'param', label: '距离/匝数' },
        { key: 'reading', label: '实测 B/电流' },
        { key: 'effect', label: '吸附/偏转' },
        { key: 'conclusion', label: '结论' },
      ],
      onRecord: () => {
        sound.playClick();
        const row = this.buildNotebookRecord();
        // 行数更新在 addRow 后同步徽标
        setTimeout(() => {
          this.workbench?.setDataBadge(this.notebook.getRows().length);
        }, 0);
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => {
        if (!rows.length) return '暂未采集电磁实验数据，请先记录至少 1 组数据后再生成报告。';
        const setups = [...new Set(rows.map((r) => r.setup))];
        return `共记录 ${rows.length} 组电磁实验数据，覆盖「${setups.join('、')}」。实验数据验证了偶极磁场 1/r³ 距离衰减、厚铁板磁屏蔽、电磁铁磁力与匝数×电流正比，以及法拉第磁通量变化产生感应电流的规律。`;
      },
    });
    const recBtn = this.notebook.element?.querySelector('.lk-nb-btn.primary');
    if (recBtn) recBtn.textContent = '＋ 记录本组电磁数据';

    // 6. 非阻塞 POE 猜想条
    this.predictGate = createPredictGate(this.elPredictMount, {
      onLock: () => sound.playClick(),
    });

    this.renderUnlockedCards();
  }

  sampleHallProbe(nx, ny) {
    const lx = nx * W;
    const ly = ny * H;
    const sources = this.getActiveFieldSources();
    const res = computeMagneticFieldMT(lx, ly, sources.magnets, {
      barriers: sources.barriers,
      ambientField: sources.ambientField,
    });
    this.probeSample = { x: lx, y: ly, ...res };

    if (
      this.probe?.isEnabled()
      && sources.magnets.length > 0
      && res.distanceCm >= 1.5
      && res.distanceCm <= 14.5
      && Math.abs(res.distanceCm - this.lastProbePlotDist) >= 0.35
    ) {
      this.lastProbePlotDist = res.distanceCm;
      const existing = this.probeDecaySamples.findIndex((p) => Math.abs(p.x - res.distanceCm) < 0.25);
      const pt = { x: Number(res.distanceCm.toFixed(2)), y: Number(res.bMT.toFixed(2)) };
      if (existing >= 0) {
        this.probeDecaySamples[existing] = pt;
      } else {
        this.probeDecaySamples.push(pt);
        if (this.probeDecaySamples.length > 36) this.probeDecaySamples.shift();
      }
      const sorted = [...this.probeDecaySamples].sort((a, b) => a.x - b.x);
      this.decayChart?.setSeriesData('probe', sorted);
    }

    let accent = '#94a3b8';
    if (res.polarityZone === 'N') accent = '#fb7185';
    else if (res.polarityZone === 'S') accent = '#38bdf8';

    return {
      valueText: `${res.bMT.toFixed(2)} mT`,
      subText: `θ ${res.angleDeg}° · ${res.polarityLabel} · r=${res.distanceCm.toFixed(1)}cm`,
      accent,
    };
  }

  getActiveChart() {
    if (this.chartMode === 'electromagnet') return this.emChart;
    if (this.chartMode === 'faraday') return this.faradayChart;
    return this.decayChart;
  }

  setChartMode(mode, userTriggered = false) {
    if (!['decay', 'electromagnet', 'faraday'].includes(mode)) return;
    this.chartMode = mode;
    this.elChartDecayMount.hidden = mode !== 'decay';
    this.elChartEmMount.hidden = mode !== 'electromagnet';
    this.elChartFaradayMount.hidden = mode !== 'faraday';

    const tagMap = {
      decay: 'B(r) 1/r³ 衰减',
      electromagnet: '匝数/电池柱状图',
      faraday: '法拉第 E(t) 脉冲',
    };
    const noteMap = {
      decay: '打开舞台下方「🔍 霍尔高斯计」并拖动测量，实测点将自动落到 1/r³ 理论衰减曲线上！',
      electromagnet: '对比当前电池配置（金色）与 1 节基准（青色），点击「📌 定格对照」可锁定空心/铁芯或不同配置对照！',
      faraday: '左右拖动条形磁铁穿过铜线圈：推入产生正向脉冲 (+mV)，静止归零，拔出产生反向脉冲 (-mV)！',
    };
    this.elChartModeTag.textContent = tagMap[mode];
    this.elChartNote.textContent = noteMap[mode];
    for (const btn of this.elChartModeBtns.querySelectorAll('[data-chart-mode]')) {
      btn.classList.toggle('active', btn.dataset.chartMode === mode);
    }
    this.refreshCharts();
    if (userTriggered) sound.playClick();
  }

  toggleChartGhost(active) {
    this.ghostActive = Boolean(active);
    const chart = this.getActiveChart();
    if (this.ghostActive) {
      const ok = chart?.pinGhost(undefined, 'A组定格参考');
      if (!ok) {
        this.ghostActive = false;
        this.timeCtrl?.setSnapshotActive(false);
        this.showCallout('当前图表暂无数据可定格，先操作实验装置吧！', W / 2, 42);
      } else {
        this.showCallout('📌 已定格当前曲线为 A 组虚线对照！', W / 2, 42);
      }
    } else {
      chart?.clearGhost();
    }
    this.elGhostBadge.hidden = !this.ghostActive;
  }

  refreshDecayChart() {
    const sources = this.getActiveFieldSources();
    const curve = computeDipoleDecayCurve(sources, { maxCm: 14, stepCm: 0.5 });
    this.decayChart?.setSeriesData('theory', curve);
    const sorted = [...this.probeDecaySamples].sort((a, b) => a.x - b.x);
    this.decayChart?.setSeriesData('probe', sorted);
  }

  refreshElectromagnetChart() {
    const st = this.activeState();
    const bats = st.batteries ?? 1;
    const hasCore = st.hasIronCore ?? true;
    const closed = st.switchClosed ?? true;
    const turnsPoints = [10, 20, 30, 40, 50, 60, 80];
    const currentPts = turnsPoints.map((t) => ({
      x: t,
      y: computeElectromagnetStrength({
        coilTurns: t,
        batteries: bats,
        hasIronCore: hasCore,
        switchClosed: closed,
        polarity: st.polarity ?? 1,
      }).liftedClips,
    }));
    const basePts = turnsPoints.map((t) => ({
      x: t,
      y: computeElectromagnetStrength({
        coilTurns: t,
        batteries: 1,
        hasIronCore: true,
        switchClosed: true,
        polarity: 1,
      }).liftedClips,
    }));
    this.emChart?.setSeriesData('current', currentPts);
    this.emChart?.setSeriesData('base', basePts);
  }

  refreshCharts() {
    if (this.chartMode === 'decay') {
      this.refreshDecayChart();
      this.decayChart?.render();
    } else if (this.chartMode === 'electromagnet') {
      this.refreshElectromagnetChart();
      this.emChart?.render();
    } else {
      this.faradayChart?.render();
    }
  }

  buildNotebookRecord() {
    if (this.mode === 'sandbox' && this.sandbox.preset === 'faraday') {
      const turns = this.sandbox.faradayTurns ?? 50;
      const polLabel = (this.sandbox.faradayPolarity ?? 1) > 0 ? '右N左S' : '左N右S';
      const emf = Math.abs(this.faraday.emfMv) >= 1 ? this.faraday.emfMv : this.faraday.peakEmfMv;
      const cur = Math.abs(this.faraday.currentMa) >= 0.1 ? this.faraday.currentMa : this.faraday.peakCurrentMa;
      return {
        setup: '法拉第感应台',
        param: `${turns}匝/${polLabel}`,
        reading: `${emf >= 0 ? '+' : ''}${emf.toFixed(1)}mV / ${cur.toFixed(1)}mA`,
        effect: `偏转 ${Math.round(this.faraday.galvAngle)}° · 灯${Math.round(this.faraday.bulbGlow * 100)}%`,
        conclusion: Math.abs(emf) > 1 ? '磁通变化产生感应电流' : '磁铁静止时电流为 0',
      };
    }

    if (this.mode === 'sandbox' && this.sandbox.preset === 'domains') {
      const mat = MATERIALS[this.sandboxExtra.domainMatId];
      const field = this.computeDomainStageField();
      const dom = computeDomainAlignment(field.bMT, this.sandboxExtra.domainMatId);
      return {
        setup: `磁畴-${mat.name}`,
        param: `间距 ${Math.round(455 - this.sandboxExtra.domainMagX)}px`,
        reading: `${field.bMT.toFixed(1)} mT`,
        effect: `整齐度 ${Math.round(dom.alignmentFactor * 100)}%`,
        conclusion: dom.stateLabel.split('（')[0],
      };
    }

    const st = this.activeState();
    const isEmScene = (this.mode === 'sandbox' && this.sandbox.preset === 'electromagnet')
      || (this.mode === 'level' && ['electromagnet', 'emCar', 'emCrane'].includes(this.currentLevel().scene));

    if (isEmScene) {
      const em = computeElectromagnetStrength(st);
      const bVal = this.probeSample ? `${this.probeSample.bMT.toFixed(1)} mT` : `磁势 ${em.strengthScore}`;
      return {
        setup: st.hasIronCore ? '电磁铁(含铁芯)' : '电磁铁(空心)',
        param: `${st.coilTurns ?? 20}匝/${st.batteries ?? 1}节`,
        reading: st.switchClosed ? bVal : '断电 0 mT',
        effect: `吸起 ${em.liftedClips} 枚`,
        conclusion: !st.switchClosed ? '断电消磁' : (em.liftedClips >= 10 ? '多匝高电流强磁' : '通电生磁'),
      };
    }

    const sources = this.getActiveFieldSources();
    const sample = this.probeSample || computeMagneticFieldMT(W * 0.65, H * 0.4, sources.magnets, {
      barriers: sources.barriers,
      ambientField: sources.ambientField,
    });
    const label = this.mode === 'sandbox'
      ? (this.sandbox.preset === 'materials' ? `隔板-${BARRIERS[this.sandbox.barrierType]?.shortName}` : '双磁铁磁场')
      : `L${this.currentLevel().id} ${this.currentLevel().title.slice(0, 6)}`;
    return {
      setup: label,
      param: `r = ${sample.distanceCm.toFixed(1)} cm`,
      reading: `${sample.bMT.toFixed(2)} mT`,
      effect: `θ=${sample.angleDeg}° (${sample.polarityLabel})`,
      conclusion: sample.bMT > 20 ? '近极区强磁场' : (sample.bMT > 3 ? '中距衰减区' : '远场/屏蔽弱区'),
    };
  }

  updatePoeQuestion() {
    if (!this.predictGate) return;
    if (this.mode === 'sandbox') {
      const q = POE_QUESTIONS[`sandbox_${this.sandbox.preset}`] || POE_QUESTIONS.sandbox_barField;
      this.predictGate.setQuestion(q);
    } else {
      const level = this.currentLevel();
      const q = POE_QUESTIONS[level.id];
      if (q) this.predictGate.setQuestion(q);
    }
  }

  renderUnlockedCards() {
    if (!this.elUnlockedCardsList || !this.elUnlockedCountVal) return;
    const unlockedLevels = LEVELS.filter((lv) => (this.progress[lv.id] || 0) > 0);
    this.elUnlockedCountVal.textContent = `${unlockedLevels.length} / ${LEVELS.length}`;
    this.workbench?.setGuideBadge(unlockedLevels.length);

    if (unlockedLevels.length === 0) {
      this.elUnlockedCardsList.innerHTML = '<div class="mini-readout">完成闯关任务后，每关对应的电磁学原理卡都会收录在这里随时复习！</div>';
      return;
    }

    this.elUnlockedCardsList.innerHTML = '';
    for (const lv of unlockedLevels) {
      const stars = this.progress[lv.id] || 0;
      const item = document.createElement('div');
      item.className = 'unlocked-card-item';
      item.innerHTML = `
        <div class="unlocked-card-head">
          <span>第 ${lv.id} 关 · ${lv.scienceCard.title}</span>
          <span>${'⭐'.repeat(stars)}</span>
        </div>
        <div class="unlocked-card-body">${lv.scienceCard.body}</div>
        <div class="unlocked-card-formula">${lv.scienceCard.formula}</div>
      `;
      this.elUnlockedCardsList.appendChild(item);
    }
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      const text = this.mode === 'sandbox'
        ? SANDBOX_MODE.description
        : this.currentLevel().question;
      sound.speak(null, text);
    });

    this.elFieldToggle.addEventListener('click', () => {
      sound.playClick();
      const state = this.activeState();
      state.showField = !state.showField;
      if (state.showField && !this.reducedMotion) {
        sound.playPinClink(2);
      }
      this.syncUI();
    });

    this.elLinesToggle.addEventListener('click', () => {
      sound.playClick();
      const state = this.activeState();
      state.showLines = state.showLines === false;
      this.syncUI();
    });

    this.elFilingsToggle.addEventListener('click', () => {
      const state = this.activeState();
      state.showFilings = !state.showFilings;
      if (state.showFilings) {
        this.anim.filingsScatterPulse = 1;
        sound.playFilingsScatter();
        this.showCallout('✨ 铁屑已撒落！它们正沿偶极磁感线切线对齐', W / 2, 42);
      } else {
        sound.playClick();
      }
      this.syncUI();
    });

    this.elDomainsToggle.addEventListener('click', () => {
      sound.playClick();
      const state = this.activeState();
      state.showDomains = !state.showDomains;
      if (state.showDomains) {
        this.showCallout('🔬 磁畴放大镜已开启：观察磁铁与铁芯内部分子磁针！', W / 2, 42);
      }
      this.syncUI();
    });

    // Tab 2 chart mode selector
    this.elChartModeBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-chart-mode]');
      if (!btn) return;
      this.setChartMode(btn.dataset.chartMode, true);
    });

    // Tab 3 quick launchers
    this.elLaunchFaradayBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox('faraday');
      this.workbench?.setTab('control');
    });
    this.elLaunchDomainsBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox('domains');
      this.workbench?.setTab('control');
    });
    this.elLaunchFilingsBtn.addEventListener('click', () => {
      sound.playFilingsScatter();
      this.sandbox.showFilings = true;
      this.sandbox.showField = true;
      this.enterSandbox('barField');
      this.workbench?.setTab('control');
    });
    this.elReturnMissionBtn.addEventListener('click', () => {
      sound.playClick();
      this.loadLevel(this.levelIdx);
      this.workbench?.setTab('control');
    });

    // Pro Feature 1: Faraday controls
    this.elFaradayTurnsBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-fturns]');
      if (!btn) return;
      sound.playClick();
      this.sandbox.faradayTurns = Number(btn.dataset.fturns);
      this.syncUI();
    });
    this.elFaradayFlipBtn.addEventListener('click', () => {
      sound.playSwitchClick(true);
      this.sandbox.faradayPolarity = (this.sandbox.faradayPolarity ?? 1) < 0 ? 1 : -1;
      this.showCallout(
        this.sandbox.faradayPolarity > 0 ? '🔄 磁极翻转：右侧为红 N 极' : '🔄 磁极翻转：右侧为蓝 S 极',
        this.faraday.magnetX,
        142,
      );
      this.syncUI();
    });
    this.elFaradaySlider.addEventListener('input', () => {
      this.faraday.autoMotion = null;
      this.faraday.magnetX = clamp(Number(this.elFaradaySlider.value), 110, 530);
      this.sandbox.faradayMagnetX = this.faraday.magnetX;
    });
    this.elFaradaySlowBtn.addEventListener('click', () => {
      sound.playClick();
      const target = this.faraday.magnetX < 320 ? 485 : 145;
      this.faraday.autoMotion = { targetX: target, speedPx: 115 };
    });
    this.elFaradayFastBtn.addEventListener('click', () => {
      sound.playClick();
      const target = this.faraday.magnetX < 320 ? 500 : 135;
      this.faraday.autoMotion = { targetX: target, speedPx: 360 };
    });
    this.elFaradayPushBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.faraday.magnetX > 260) {
        this.faraday.magnetX = 145;
        this.faraday.prevMagnetX = 145;
      }
      this.faraday.autoMotion = { targetX: 300, speedPx: 250 };
    });
    this.elFaradayPullBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.faraday.magnetX < 240) {
        this.faraday.magnetX = 300;
        this.faraday.prevMagnetX = 300;
      }
      this.faraday.autoMotion = { targetX: 145, speedPx: 250 };
    });

    // Pro Feature 2: Domain Microscope controls
    this.elDomainMatBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dmat]');
      if (!btn) return;
      sound.playClick();
      this.sandboxExtra.domainMatId = btn.dataset.dmat;
      this.syncUI();
    });
    this.elDomainSlider.addEventListener('input', () => {
      this.sandboxExtra.domainMagX = clamp(Number(this.elDomainSlider.value), 115, 310);
      this.syncUI();
    });
    this.elDomainDemagBtn.addEventListener('click', () => {
      sound.playClick();
      this.sandboxExtra.domainMagX = 125;
      this.syncUI();
    });
    this.elDomainMagBtn.addEventListener('click', () => {
      sound.playSnapClack();
      this.sandboxExtra.domainMagX = 308;
      this.syncUI();
    });
    this.elDomainFlipBtn.addEventListener('click', () => {
      sound.playSwitchClick(true);
      this.sandboxExtra.domainMagAngle = this.sandboxExtra.domainMagAngle === 0 ? Math.PI : 0;
      this.syncUI();
    });
    this.elDomainScrambleBtn.addEventListener('click', () => {
      sound.playPinClink(2);
      this.sandboxExtra.domainMagX = 120;
      this.sandboxExtra.domainScrambleBoost = 1;
      this.domainSeeds = this.domainSeeds.map((a, idx) => (((a + 1.37 + idx * 0.43 + Math.PI) % (Math.PI * 2)) - Math.PI));
      this.showCallout('🔨 远离敲击退磁：软铁内部磁畴重新恢复杂乱无序！', 455, 76);
      this.syncUI();
    });

    // L2 zones
    this.elCtrlBarZones.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-zone]');
      if (!btn) return;
      this.testBarZone(btn.dataset.zone);
    });

    // L3 hand magnet
    this.elFlipHandBtn.addEventListener('click', () => this.flipHandMagnet());
    this.elHandSlider.addEventListener('input', () => {
      this.setHandX(Number(this.elHandSlider.value));
    });
    this.elHandLeftBtn.addEventListener('click', () => {
      sound.playClick();
      this.setHandX((this.lab.handX || 110) - 25);
    });
    this.elHandRightBtn.addEventListener('click', () => {
      sound.playClick();
      this.setHandX((this.lab.handX || 110) + 25);
    });

    // L4 barrier pass
    this.elPassBarrierBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-barrier]');
      if (!btn) return;
      sound.playClick();
      this.lab.barrierType = btn.dataset.barrier;
      this.anim.passMagX = 135;
      this.anim.clipOffset = 0;
      this.syncUI();
    });
    this.elTestPassBtn.addEventListener('click', () => this.triggerBarrierPassTest());

    // L5/L7/Sandbox transform
    this.elMagRotLeft.addEventListener('click', () => this.rotatePrimaryMagnet(-Math.PI / 6));
    this.elMagRotRight.addEventListener('click', () => this.rotatePrimaryMagnet(Math.PI / 6));
    this.elMagFlipBtn.addEventListener('click', () => this.rotatePrimaryMagnet(Math.PI));
    this.elToggleMag2Btn.addEventListener('click', () => {
      sound.playClick();
      this.sandbox.secondMagnet = !this.sandbox.secondMagnet;
      this.syncUI();
    });
    this.elFlipMag2Btn.addEventListener('click', () => {
      sound.playClick();
      this.sandboxExtra.mag2.angle = (this.sandboxExtra.mag2.angle + Math.PI) % (Math.PI * 2);
      this.syncUI();
    });

    // L6 mystery magnet
    this.elProbeLeftBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.magnetX = 245;
      this.lab.magnetY = 190;
      this.lab.inspectedMystery = true;
      this.showCallout('观察 ① 端周围小磁针红头指向！', 220, 120);
      this.syncUI();
    });
    this.elProbeRightBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.magnetX = 395;
      this.lab.magnetY = 190;
      this.lab.inspectedMystery = true;
      this.showCallout('观察 ② 端周围小磁针红头指向！', 410, 120);
      this.syncUI();
    });
    this.elCtrlMystery.addEventListener('click', (e) => {
      const btn = e.target.closest('.pole-choice');
      if (!btn) return;
      sound.playClick();
      const end = btn.dataset.end;
      const pole = btn.dataset.pole;
      if (end === 'left') this.lab.guessLeftPole = pole;
      if (end === 'right') this.lab.guessRightPole = pole;
      this.syncUI();
    });

    // L8 / Sandbox shield
    this.elShieldBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-shield]');
      if (!btn) return;
      sound.playClick();
      const type = btn.dataset.shield;
      const st = this.activeState();
      st.barrierType = type;
      if (Array.isArray(st.testedBarriers) && !st.testedBarriers.includes(type)) {
        st.testedBarriers.push(type);
      }
      if (type === 'iron' && computeBarrierTransmission(type, st.thicknessMm ?? 4) <= 0.15) {
        sound.playPinClink(2);
      }
      this.syncUI();
    });
    this.elThicknessSlider.addEventListener('input', () => {
      this.setBarrierThickness(Number(this.elThicknessSlider.value));
    });
    this.elThickDec.addEventListener('click', () => {
      sound.playClick();
      this.setBarrierThickness((this.activeState().thicknessMm ?? 4) - 1);
    });
    this.elThickInc.addEventListener('click', () => {
      sound.playClick();
      this.setBarrierThickness((this.activeState().thicknessMm ?? 4) + 1);
    });

    // Electromagnet controls
    this.elEmSwitchBtn.addEventListener('click', () => this.toggleEmSwitch());
    this.elEmCoreBtn.addEventListener('click', () => this.toggleEmCore());
    this.elEmTurnsSlider.addEventListener('input', () => {
      this.setEmTurns(Number(this.elEmTurnsSlider.value));
    });
    this.elTurnsDec.addEventListener('click', () => {
      sound.playClick();
      this.setEmTurns((this.activeState().coilTurns ?? 20) - 5);
    });
    this.elTurnsInc.addEventListener('click', () => {
      sound.playClick();
      this.setEmTurns((this.activeState().coilTurns ?? 20) + 5);
    });
    this.elEmBatBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bats]');
      if (!btn) return;
      sound.playClick();
      this.setEmBatteries(Number(btn.dataset.bats));
    });
    this.elEmPolBtn.addEventListener('click', () => this.flipEmPolarity());
    this.elCraneSlider.addEventListener('input', () => {
      this.setCraneX(Number(this.elCraneSlider.value));
    });
    this.elCraneLeftBtn.addEventListener('click', () => {
      sound.playClick();
      this.setCraneX((this.lab.craneX ?? 165) - 35);
    });
    this.elCraneRightBtn.addEventListener('click', () => {
      sound.playClick();
      this.setCraneX((this.lab.craneX ?? 165) + 35);
    });

    // Choices
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.syncUI();
    });

    // Submit / Hint / Reset / Next
    this.elSubmitBtn.addEventListener('click', () => this.submitMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.mode === 'sandbox') {
        this.resetSandbox();
      } else {
        this.loadLevel(this.levelIdx);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.enterSandbox('faraday');
      }
    });

    // Pointer drag & click on Canvas
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.onCanvasPointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onCanvasPointerUp(e));

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  activeState() {
    return this.mode === 'sandbox' ? this.sandbox : this.lab;
  }

  showCallout(text, x, y) {
    this.anim.callout = { text, x: clamp(x, 105, W - 105), y: clamp(y, 32, H - 32), ttl: 2.2 };
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  renderNav() {
    const earned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${earned} / ${LEVELS.length * 3}`;

    const activeChap = this.mode === 'level' ? this.currentLevel().chapter : -1;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChap === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}章 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(Math.max(0, firstIdx));
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.mode === 'sandbox' ? ' active' : ''}`;
    sbBtn.textContent = `${SANDBOX_MODE.icon} ${SANDBOX_MODE.title}`;
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox();
    });
    this.elChapterStrip.appendChild(sbBtn);

    this.elLevelStrip.innerHTML = '';
    if (this.mode === 'sandbox') {
      for (const preset of SANDBOX_MODE.presets) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${this.sandbox.preset === preset.id ? ' active' : ''}`;
        const tag = preset.id === 'faraday' ? '法拉第定律' : (preset.id === 'domains' ? '微观磁畴' : '自由探究');
        pill.innerHTML = `<span class="lv-num">${preset.label}</span><span class="lv-stars">${tag}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.selectSandboxPreset(preset.id);
        });
        this.elLevelStrip.appendChild(pill);
      }
      return;
    }

    const chapLevels = LEVELS.filter((lv) => lv.chapter === activeChap);
    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const starStr = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      pill.innerHTML = `<span class="lv-num">${lv.id}. ${lv.title}</span><span class="lv-stars">${starStr}</span>`;
      pill.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  selectSandboxPreset(presetId) {
    this.sandbox.preset = presetId;
    this.probeDecaySamples = [];
    this.lastProbePlotDist = -99;

    if (presetId === 'barField') {
      this.sandbox.showField = true;
      this.sandbox.showLines = true;
      this.setChartMode('decay');
    } else if (presetId === 'faraday') {
      this.faraday.magnetX = 165;
      this.faraday.prevMagnetX = 165;
      this.faraday.velX = 0;
      this.faraday.autoMotion = null;
      this.faraday.peakEmfMv = 0;
      this.faraday.peakCurrentMa = 0;
      this.faraday.observedPos = false;
      this.faraday.observedNeg = false;
      this.setChartMode('faraday');
      this.setFeedback('⚡ 法拉第电磁感应实验台：拖动左侧红蓝条形磁铁穿过铜线圈，观察灵敏电流计双向偏转与灯泡闪亮！');
    } else if (presetId === 'domains') {
      this.sandbox.showDomains = true;
      this.domainObservedAligned = false;
      this.setChartMode('decay');
      this.setFeedback('🔬 磁畴微观放大镜：拖动条形磁铁靠近右侧软铁钉或钢尺，观察内部微磁针从杂乱瞬间对齐！');
    } else if (presetId === 'electromagnet') {
      this.setChartMode('electromagnet');
      this.setFeedback('🏗️ 自制电磁铁工作台：自由调节线圈匝数、电池节数与铁芯，打开「📊 磁场曲线与记录」对比柱状图！');
    } else {
      this.setChartMode('decay');
      this.setFeedback('🛡️ 材质与磁屏蔽工作台：自由测试 9 种材质与隔板厚度，用霍尔高斯计测隔板后的 B(mT)！');
    }

    this.updatePoeQuestion();
    this.syncUI();
  }

  loadLevel(index) {
    this.mode = 'level';
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const level = this.currentLevel();

    this.lab = cloneState(level.initialState);
    if (this.lab.showLines === undefined) this.lab.showLines = true;
    if (this.lab.showFilings === undefined) this.lab.showFilings = false;
    if (this.lab.showDomains === undefined) this.lab.showDomains = false;

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.drag = null;
    this.probeDecaySamples = [];
    this.lastProbePlotDist = -99;

    // Reset scene-specific animation states
    this.anim.carVx = 0;
    this.anim.activeZone = null;
    this.anim.trayX = 320;
    this.anim.trayY = 295;
    this.anim.barMagX = 320;
    this.anim.barMagY = 94;
    this.anim.passMagX = 135;
    this.anim.passMagY = 190;
    this.anim.clipOffset = 0;
    this.anim.cargoX = level.pickupX || 165;
    this.anim.cargoY = 292;
    this.anim.cargoVy = 0;
    this.anim.dropping = false;
    this.anim.lastSnapId = null;
    this.anim.callout = null;

    if (level.scene === 'materials') {
      const items = level.items || [];
      this.anim.specimens = items.map((id, i) => {
        const homeX = 86 + i * 94;
        const homeY = 278;
        return { id, x: homeX, y: homeY, homeX, homeY, snapped: false };
      });
    } else {
      this.anim.specimens = [];
    }

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elReturnMissionBtn.hidden = true;
    this.setFeedback('动手操作实验台，观察真实物理现象后再验证结果！');
    this.renderChoices(level);

    // 自动匹配最适合当前关卡的数据曲线模式
    if (['electromagnet', 'emCar', 'emCrane'].includes(level.scene)) {
      this.setChartMode('electromagnet');
    } else {
      this.setChartMode('decay');
    }

    this.updatePoeQuestion();
    this.syncUI();
  }

  enterSandbox(presetOverride = null) {
    this.mode = 'sandbox';
    this.solved = false;
    this.drag = null;
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elReturnMissionBtn.hidden = false;
    this.renderSandboxMaterials();
    const targetPreset = presetOverride || this.sandbox.preset || 'barField';
    this.selectSandboxPreset(targetPreset);
  }

  resetSandbox() {
    const keepPreset = this.sandbox.preset || 'barField';
    this.sandbox = cloneState(SANDBOX_MODE.initialState);
    this.sandbox.preset = keepPreset;
    this.sandboxExtra = {
      mag1: { x: 220, y: 190, angle: 0 },
      mag2: { x: 430, y: 190, angle: Math.PI },
      matId: 'ironNail',
      matX: 435,
      matY: 190,
      matMagX: 165,
      matMagY: 190,
      domainMatId: 'ironNail',
      domainMagX: 150,
      domainMagAngle: 0,
      domainScrambleBoost: 0,
    };
    this.faraday.magnetX = 165;
    this.faraday.prevMagnetX = 165;
    this.faraday.velX = 0;
    this.faraday.emfMv = 0;
    this.faraday.currentMa = 0;
    this.faraday.galvAngle = 0;
    this.faraday.bulbGlow = 0;
    this.faraday.peakEmfMv = 0;
    this.faraday.peakCurrentMa = 0;
    this.faraday.autoMotion = null;
    this.faradayChart?.clear();
    this.probeDecaySamples = [];
    this.lastProbePlotDist = -99;
    this.selectSandboxPreset(keepPreset);
  }

  renderChoices(level) {
    this.elChoiceList.innerHTML = '';
    if (!Array.isArray(level.choices)) return;
    for (const c of level.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.dataset.choice = c.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.innerHTML = `<span class="choice-tag">${c.label}</span><span>${c.text}</span>`;
      this.elChoiceList.appendChild(btn);
    }
  }

  renderMaterialSortUI() {
    const level = this.currentLevel();
    const items = level.items || [];
    const testedSet = new Set(this.lab.testedIds || []);
    const magSet = new Set(this.lab.sortedMagnetic || []);
    const nonSet = new Set(this.lab.sortedNonMagnetic || []);

    this.elSortProgress.textContent = `已测 ${testedSet.size} / ${items.length}`;
    this.elSortList.innerHTML = '';

    for (const id of items) {
      const mat = MATERIALS[id];
      const tested = testedSet.has(id);
      const isMagPick = magSet.has(id);
      const isNonPick = nonSet.has(id);

      const row = document.createElement('div');
      row.className = `sort-item${tested ? ' tested' : ''}`;

      let badgeHtml = '<span class="sort-badge">未测</span>';
      if (tested) {
        badgeHtml = mat.ferromagnetic
          ? '<span class="sort-badge mag">能吸住!</span>'
          : '<span class="sort-badge non">无反应</span>';
      }

      row.innerHTML = `
        <div class="sort-item-info">
          <span>${mat.emoji}</span>
          <span class="sort-item-name">${mat.name}</span>
          ${badgeHtml}
        </div>
        <div class="sort-actions">
          <button type="button" class="tiny-btn test-btn" data-test="${id}">测</button>
          <button type="button" class="tiny-btn pick-mag${isMagPick ? ' active' : ''}" data-sort="${id}" data-bin="mag">能吸</button>
          <button type="button" class="tiny-btn pick-non${isNonPick ? ' active' : ''}" data-sort="${id}" data-bin="non">不吸</button>
        </div>
      `;

      row.querySelector('[data-test]').addEventListener('click', () => this.autoTestMaterial(id));
      row.querySelector('[data-bin="mag"]').addEventListener('click', () => this.classifyMaterial(id, 'mag'));
      row.querySelector('[data-bin="non"]').addEventListener('click', () => this.classifyMaterial(id, 'non'));
      this.elSortList.appendChild(row);
    }
  }

  renderSandboxMaterials() {
    this.elSandboxMatGrid.innerHTML = '';
    for (const mat of Object.values(MATERIALS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn${this.sandboxExtra.matId === mat.id ? ' active' : ''}`;
      btn.textContent = `${mat.emoji} ${mat.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.sandboxExtra.matId = mat.id;
        this.sandboxExtra.matX = 445;
        this.sandboxExtra.matY = 190;
        this.syncUI();
      });
      this.elSandboxMatGrid.appendChild(btn);
    }
  }

  autoTestMaterial(id) {
    const spec = this.anim.specimens.find((s) => s.id === id);
    if (!spec) return;
    this.anim.barMagX = spec.homeX;
    this.anim.barMagY = spec.homeY - 66;
    this.checkMaterialProximity();
    this.syncUI();
  }

  classifyMaterial(id, bin) {
    sound.playClick();
    if (!this.lab.testedIds.includes(id)) {
      this.setFeedback(`先用磁铁测一测「${MATERIALS[id].name}」，亲眼看到现象再分类哦！`, 'warn');
      return;
    }
    this.lab.sortedMagnetic = this.lab.sortedMagnetic.filter((x) => x !== id);
    this.lab.sortedNonMagnetic = this.lab.sortedNonMagnetic.filter((x) => x !== id);
    if (bin === 'mag') this.lab.sortedMagnetic.push(id);
    if (bin === 'non') this.lab.sortedNonMagnetic.push(id);
    this.syncUI();
  }

  checkMaterialProximity() {
    const mag = { x: this.anim.barMagX, y: this.anim.barMagY, angle: 0, halfLength: 52 };
    const { nx, ny, sx, sy } = getMagnetPoles(mag);
    let anySnapped = false;

    for (const spec of this.anim.specimens) {
      const dN = Math.hypot(spec.homeX - nx, spec.homeY - ny);
      const dS = Math.hypot(spec.homeX - sx, spec.homeY - sy);
      const dC = Math.hypot(spec.homeX - mag.x, spec.homeY - mag.y);
      const minD = Math.min(dN, dS, dC);

      if (minD < 88) {
        const firstTime = !this.lab.testedIds.includes(spec.id);
        if (firstTime) this.lab.testedIds.push(spec.id);

        if (isFerromagnetic(spec.id)) {
          spec.snapped = true;
          const targetX = dN <= dS ? nx : sx;
          const targetY = (dN <= dS ? ny : sy) + 22;
          spec.x += (targetX - spec.x) * 0.35;
          spec.y += (targetY - spec.y) * 0.35;
          anySnapped = true;
          if (this.anim.lastSnapId !== spec.id) {
            this.anim.lastSnapId = spec.id;
            sound.playSnapClack();
            this.showCallout(`啪！${MATERIALS[spec.id].name} 被吸住啦！`, targetX, targetY - 46);
            this.syncUI();
          }
        } else {
          spec.snapped = false;
          if (firstTime) {
            sound.playClick();
            this.showCallout(`${MATERIALS[spec.id].name} 纹丝不动！`, spec.homeX, spec.homeY - 40);
            this.syncUI();
          }
        }
      } else {
        spec.snapped = false;
        spec.x += (spec.homeX - spec.x) * 0.22;
        spec.y += (spec.homeY - spec.y) * 0.22;
      }
    }
    if (!anySnapped) this.anim.lastSnapId = null;
  }

  testBarZone(zone) {
    const info = computeBarMagnetRegionStrength(zone);
    this.anim.activeZone = zone;
    const xMap = { left: 195, middle: 320, right: 445 };
    this.anim.trayX = xMap[zone] || 320;
    this.anim.trayY = 232;

    if (!this.lab.testedZones.includes(zone)) {
      this.lab.testedZones.push(zone);
    }
    this.lab.zoneResults[zone] = info.clips;

    if (info.clips > 0) {
      sound.playPinClink(4);
      this.showCallout(`吸起 ${info.clips} 枚回形针！`, this.anim.trayX, 82);
    } else {
      sound.playClick();
      this.showCallout('正中间只吸起 0 枚！', this.anim.trayX, 82);
    }
    this.syncUI();
  }

  flipHandMagnet() {
    sound.playClick();
    this.lab.handFacingPole = this.lab.handFacingPole === 'N' ? 'S' : 'N';
    if (!this.lab.carCrossedFinish && (this.lab.carX - (this.lab.handX || 110)) < 135) {
      this.lab.handX = 110;
      this.lab.carX = 255;
      this.anim.carVx = 0;
    }
    this.syncUI();
  }

  setHandX(x) {
    this.lab.handX = clamp(x, 85, 420);
    this.elHandSlider.value = String(Math.round(this.lab.handX));
    this.syncUI();
  }

  triggerBarrierPassTest() {
    const type = this.lab.barrierType || 'paper';
    this.anim.passMagX = 255;
    this.anim.clipOffset = 1;
    if (!this.lab.testedBarriers.includes(type)) {
      this.lab.testedBarriers.push(type);
    }
    sound.playSnapClack();
    this.showCallout(`磁力成功穿过${BARRIERS[type].shortName}！`, 360, 118);
    this.syncUI();
  }

  rotatePrimaryMagnet(deltaRad) {
    sound.playClick();
    if (this.mode === 'sandbox') {
      this.sandboxExtra.mag1.angle = (this.sandboxExtra.mag1.angle + deltaRad) % (Math.PI * 2);
    } else {
      this.lab.magnetAngle = ((this.lab.magnetAngle || 0) + deltaRad) % (Math.PI * 2);
      this.lab.magnetMoved = true;
    }
    this.syncUI();
  }

  setBarrierThickness(mm) {
    const st = this.activeState();
    st.thicknessMm = clamp(Math.round(mm), 1, 8);
    if (st.barrierType === 'iron' && computeBarrierTransmission('iron', st.thicknessMm) <= 0.15) {
      sound.playPinClink(2);
    }
    this.syncUI();
  }

  toggleEmSwitch() {
    const st = this.activeState();
    st.switchClosed = !st.switchClosed;
    sound.playSwitchClick(st.switchClosed);
    const em = computeElectromagnetStrength(st);

    if (st.switchClosed && em.active) {
      sound.playElectricHum(em.strengthScore / 40);
      if (em.liftedClips > 0) sound.playPinClink(Math.min(4, em.liftedClips));
    } else {
      sound.playPinClink(2);
    }

    if (this.mode === 'level' && this.currentLevel().scene === 'emCrane') {
      this.handleCranePowerChange();
    }
    this.syncUI();
  }

  toggleEmCore() {
    const st = this.activeState();
    st.hasIronCore = !st.hasIronCore;
    sound.playSnapClack();
    const em = computeElectromagnetStrength(st);
    if (st.switchClosed && em.liftedClips > 0) {
      sound.playPinClink(Math.min(4, em.liftedClips));
      this.showCallout(`插入铁芯！磁力暴涨，吸起 ${em.liftedClips} 枚！`, 390, 115);
    } else if (!st.hasIronCore) {
      this.showCallout('拔出铁芯，空心线圈磁力很弱！', 390, 115);
    }
    this.syncUI();
  }

  setEmTurns(turns) {
    const st = this.activeState();
    const maxTurns = this.mode === 'sandbox' ? 80 : 60;
    st.coilTurns = clamp(Math.round(turns / 5) * 5, 10, maxTurns);
    if (st.switchClosed) {
      const em = computeElectromagnetStrength(st);
      if (em.liftedClips > 0) sound.playPinClink(1);
      if (this.mode === 'level' && this.currentLevel().scene === 'emCrane') {
        this.handleCranePowerChange();
      }
    }
    this.syncUI();
  }

  setEmBatteries(bats) {
    const st = this.activeState();
    st.batteries = clamp(Math.round(bats), 1, 3);
    if (st.switchClosed) {
      const em = computeElectromagnetStrength(st);
      sound.playElectricHum(em.strengthScore / 40);
      if (em.liftedClips > 0) sound.playPinClink(2);
      if (this.mode === 'level' && this.currentLevel().scene === 'emCrane') {
        this.handleCranePowerChange();
      }
    }
    this.syncUI();
  }

  flipEmPolarity() {
    const st = this.activeState();
    st.polarity = (st.polarity || 1) < 0 ? 1 : -1;
    sound.playSwitchClick(true);
    const em = computeElectromagnetStrength(st);
    if (em.active) {
      this.showCallout(
        em.northSide === 'right' ? '电流换向！右端变为红 N 极' : '电流换向！右端变为蓝 S 极',
        265,
        118,
      );
    }
    this.syncUI();
  }

  setCraneX(x) {
    this.lab.craneX = clamp(Math.round(x), 145, 500);
    if (this.lab.craneStage === 'carrying') {
      this.anim.cargoX = this.lab.craneX;
      this.anim.cargoY = 178;
    } else if (this.lab.switchClosed && !this.lab.delivered) {
      this.handleCranePowerChange();
    }
    this.syncUI();
  }

  handleCranePowerChange() {
    const level = this.currentLevel();
    const em = computeElectromagnetStrength(this.lab);
    if (this.lab.delivered) return;

    if (this.lab.switchClosed) {
      const nearCargo = Math.abs(this.lab.craneX - this.anim.cargoX) <= 52;
      if (nearCargo && this.lab.craneStage !== 'carrying') {
        if (em.liftedClips >= 6) {
          this.lab.craneStage = 'carrying';
          this.anim.dropping = false;
          this.anim.cargoX = this.lab.craneX;
          this.anim.cargoY = 178;
          sound.playSnapClack();
          this.showCallout('稳稳吊起钢铁货物！运到绿色卡车上方吧！', this.lab.craneX, 118);
        } else {
          this.showCallout('磁力还不够吊起这堆重钢材，多绕些线圈或加电池！', this.lab.craneX, 118);
          this.setFeedback('当前磁力太小，吊不动这捆重型钢铁货物！试试增加线圈匝数或电池节数！', 'warn');
        }
      }
    } else if (this.lab.craneStage === 'carrying') {
      this.lab.craneStage = 'dropping';
      this.anim.dropping = true;
      this.anim.cargoVy = 0;
      const overTruck = Math.abs(this.anim.cargoX - (level.truckX || 485)) <= 64;
      if (overTruck) {
        this.showCallout('断电消磁！货物落进卡车啦！', this.anim.cargoX, 140);
      } else {
        this.showCallout('还没到卡车上方就断电啦，货物掉回地面！', this.anim.cargoX, 140);
      }
    }
  }

  computeDomainStageField() {
    const mag = {
      x: this.sandboxExtra.domainMagX,
      y: 205,
      angle: this.sandboxExtra.domainMagAngle,
      halfLength: 56,
      strength: 2.2,
    };
    return computeMagneticFieldMT(398, 205, [mag]);
  }

  updateTelemetry() {
    const sources = this.getActiveFieldSources();
    let sample = null;

    if (this.probe?.isEnabled()) {
      this.probe.refresh();
      sample = this.probeSample;
    } else if (this.mode === 'sandbox' && this.sandbox.preset === 'domains') {
      sample = this.computeDomainStageField();
    } else if (sources.magnets.length > 0) {
      const m0 = sources.magnets[0];
      const poles = getMagnetPoles(m0);
      const axis = Math.atan2(poles.ny - poles.sy, poles.nx - poles.sx);
      sample = computeMagneticFieldMT(
        poles.nx + Math.cos(axis) * 34,
        poles.ny + Math.sin(axis) * 34,
        sources.magnets,
        { barriers: sources.barriers, ambientField: sources.ambientField },
      );
    } else {
      sample = { bMT: 0, angleDeg: 0, polarityLabel: '中性区' };
    }

    this.elTeleB.textContent = `${sample.bMT.toFixed(2)} mT`;
    this.elTeleAngle.textContent = `${sample.angleDeg}° · ${sample.polarityLabel}`;

    // 吸起大头针/回形针计数
    let clipsText = '—';
    const st = this.activeState();
    const isEm = (this.mode === 'sandbox' && this.sandbox.preset === 'electromagnet')
      || (this.mode === 'level' && ['electromagnet', 'emCar', 'emCrane'].includes(this.currentLevel().scene));
    if (isEm) {
      const em = computeElectromagnetStrength(st);
      clipsText = `${em.liftedClips} 枚`;
    } else if (this.mode === 'level' && this.currentLevel().scene === 'barStrength') {
      const activeZ = this.anim.activeZone;
      const zc = activeZ ? (this.lab.zoneResults[activeZ] ?? 0) : 0;
      clipsText = `${zc} 枚`;
    } else if (this.mode === 'sandbox' && this.sandbox.preset === 'domains') {
      const dom = computeDomainAlignment(sample.bMT, this.sandboxExtra.domainMatId);
      clipsText = `磁畴 ${Math.round(dom.alignmentFactor * 100)}%`;
    } else {
      clipsText = `${Math.min(18, Math.round(sample.bMT / 5.5))} 枚(估)`;
    }
    this.elTeleClips.textContent = clipsText;

    // 感应电流 / 线圈电流
    if (this.mode === 'sandbox' && this.sandbox.preset === 'faraday') {
      const iVal = this.faraday.currentMa;
      const sign = iVal > 0.05 ? '+' : '';
      this.elTeleCurrent.textContent = `${sign}${iVal.toFixed(1)} mA`;
    } else if (isEm) {
      const emCurrent = st.switchClosed ? (st.batteries ?? 1) * 150 : 0;
      this.elTeleCurrent.textContent = `${emCurrent} mA(直流)`;
    } else {
      this.elTeleCurrent.textContent = '0.0 mA';
    }
  }

  syncUI() {
    this.renderNav();

    const allGroups = [
      this.elCtrlSort,
      this.elCtrlBarZones,
      this.elCtrlHand,
      this.elCtrlBarrierPass,
      this.elCtrlTransform,
      this.elCtrlMystery,
      this.elCtrlShield,
      this.elCtrlSandboxMats,
      this.elCtrlFaraday,
      this.elCtrlDomains,
      this.elCtrlEm,
      this.elCtrlChoice,
    ];
    for (const el of allGroups) el.hidden = true;

    const st = this.activeState();
    const showField = Boolean(st.showField);
    const showLines = st.showLines !== false;
    const showFilings = Boolean(st.showFilings);
    const showDomains = Boolean(st.showDomains);

    this.elFieldToggle.classList.toggle('active', showField);
    this.elFieldToggle.setAttribute('aria-pressed', String(showField));
    this.elFieldToggle.textContent = showField ? '🧭 小磁针阵：开' : '🧭 小磁针阵：关';

    this.elLinesToggle.classList.toggle('active', showLines && showField);
    this.elLinesToggle.setAttribute('aria-pressed', String(showLines));
    this.elLinesToggle.textContent = showLines ? '➰ 磁感线：开' : '➰ 磁感线：关';
    this.elLinesToggle.hidden = !showField;

    this.elFilingsToggle.classList.toggle('active', showFilings);
    this.elFilingsToggle.setAttribute('aria-pressed', String(showFilings));
    this.elFilingsToggle.textContent = showFilings ? '✨ 撒铁屑：开' : '✨ 撒铁屑：关';

    this.elDomainsToggle.classList.toggle('active', showDomains);
    this.elDomainsToggle.setAttribute('aria-pressed', String(showDomains));
    this.elDomainsToggle.textContent = showDomains ? '🔬 磁畴视角：开' : '🔬 磁畴视角：关';

    if (this.mode === 'sandbox') {
      this.elQuestion.textContent = this.getSandboxBannerText();
      this.elLevelTag.textContent = '🧪 自由沙盒';
      this.elLevelTag.className = 'level-tag sandbox';
      this.elPanelTitle.textContent = '🧪 专业电磁沙盒台';
      this.syncSandboxControls();
      this.refreshCharts();
      this.updateTelemetry();
      return;
    }

    const level = this.currentLevel();
    this.elQuestion.textContent = level.question;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elLevelTag.className = 'level-tag';
    this.elPanelTitle.textContent = '🎛️ 电磁操控台';

    switch (level.scene) {
      case 'materials': {
        this.elCtrlSort.hidden = false;
        this.renderMaterialSortUI();
        this.elCanvasHint.textContent = '拖动上方红蓝磁铁靠近台面物品测试，开启「🔬 磁畴视角」可看铁钉被磁化瞬间！';
        this.elStatusPrimary.className = 'status-pill primary-pill';
        this.elStatusPrimary.textContent = `🧪 已测 ${this.lab.testedIds.length} / ${level.items.length}`;
        const sortedCount = this.lab.sortedMagnetic.length + this.lab.sortedNonMagnetic.length;
        this.elStatusSecondary.textContent = `托盘已分 ${sortedCount} / ${level.items.length}`;
        break;
      }
      case 'barStrength': {
        this.elCtrlBarZones.hidden = false;
        this.elCtrlChoice.hidden = false;
        this.elCanvasHint.textContent = '点击或拖动回形针盒测试 A 左端 / B 中间 / C 右端，或用「🔍 霍尔高斯计」实测 B(mT)！';
        this.elZoneProgress.textContent = `已测 ${this.lab.testedZones.length} / 3`;
        const zBtns = this.elCtrlBarZones.querySelectorAll('[data-zone]');
        for (const b of zBtns) {
          const z = b.dataset.zone;
          const tested = this.lab.testedZones.includes(z);
          b.classList.toggle('tested-mark', tested);
          b.classList.toggle('active', this.anim.activeZone === z);
        }
        const zr = this.lab.zoneResults || {};
        const parts = [];
        if (zr.left !== undefined) parts.push(`左端(A)：${zr.left} 枚`);
        if (zr.middle !== undefined) parts.push(`中间(B)：${zr.middle} 枚`);
        if (zr.right !== undefined) parts.push(`右端(C)：${zr.right} 枚`);
        this.elZoneReadout.textContent = parts.length
          ? `实测数据：${parts.join(' · ')}`
          : '点击按钮或直接点击画布上的 A / B / C 区域沾取回形针！';
        this.elStatusPrimary.className = 'status-pill primary-pill';
        this.elStatusPrimary.textContent = `📎 测点 ${this.lab.testedZones.length} / 3`;
        this.elStatusSecondary.textContent = parts.length ? parts.join(' | ') : '等待测试';
        break;
      }
      case 'magCar': {
        this.elCtrlHand.hidden = false;
        this.elCanvasHint.textContent = '拖动左侧手控磁铁靠近小车，可点按钮或按 R 翻转磁极';
        const pole = this.lab.handFacingPole;
        const inter = evaluatePoleInteraction(pole, level.carFacingPole || 'N');
        this.elHandPoleVal.textContent = `右侧朝向：${pole} 极`;
        this.elHandPoleVal.className = `ctrl-val ${pole === 'N' ? 'pole-n' : 'pole-s'}`;
        this.elHandSlider.value = String(Math.round(this.lab.handX || 110));
        this.elStatusPrimary.className = `status-pill ${inter === 'repel' ? 'repel-pill' : 'primary-pill'}`;
        this.elStatusPrimary.textContent = inter === 'repel' ? '⚡ 同极相斥（推力）' : '🧲 异极相吸（拉力）';
        this.elStatusSecondary.textContent = this.lab.carCrossedFinish ? '🏁 小车已冲过终点！' : `小车距离终点 ${Math.max(0, Math.round(500 - this.lab.carX))} px`;
        break;
      }
      case 'barrierPass': {
        this.elCtrlBarrierPass.hidden = false;
        this.elCtrlChoice.hidden = false;
        this.elCanvasHint.textContent = '切换白纸/玻璃/清水，向右拖动左侧磁铁测试隔物吸力';
        this.elPassProgress.textContent = `已测 ${this.lab.testedBarriers.length} / 3`;
        const bBtns = this.elPassBarrierBtns.querySelectorAll('[data-barrier]');
        for (const b of bBtns) {
          const id = b.dataset.barrier;
          b.classList.toggle('active', this.lab.barrierType === id);
          b.classList.toggle('tested-mark', this.lab.testedBarriers.includes(id));
        }
        const trans = Math.round(computeBarrierTransmission(this.lab.barrierType, 3) * 100);
        this.elStatusPrimary.className = 'status-pill ok-pill';
        this.elStatusPrimary.textContent = `🧱 ${BARRIERS[this.lab.barrierType].shortName} · 透射 ${trans}%`;
        this.elStatusSecondary.textContent = `已测试 ${this.lab.testedBarriers.length} / 3 种隔板`;
        break;
      }
      case 'fieldExplore': {
        this.elCtrlTransform.hidden = false;
        this.elSandboxMag2Row.hidden = true;
        this.elCtrlChoice.hidden = false;
        this.elCanvasHint.textContent = '打开「🧭 小磁针阵」与「✨ 撒铁屑」，拖动或旋转磁铁观察磁感线方向';
        const deg = ((Math.round(((this.lab.magnetAngle || 0) * 180) / Math.PI) % 360) + 360) % 360;
        this.elMagAngleVal.textContent = `${deg}°`;
        this.elStatusPrimary.className = `status-pill ${this.lab.showField ? 'ok-pill' : 'muted-pill'}`;
        this.elStatusPrimary.textContent = this.lab.showField ? '🧭 24 枚小磁针已激活' : '请打开磁场观察开关';
        this.elStatusSecondary.textContent = this.lab.magnetMoved ? '已动态探测磁场' : '拖动或旋转磁铁试试';
        break;
      }
      case 'mysteryMagnet': {
        this.elCtrlMystery.hidden = false;
        this.elCanvasHint.textContent = '拖动无字神秘磁铁靠近小磁针，观察红尖头被吸还是被推';
        this.elMysteryBadge.textContent = this.lab.inspectedMystery ? '已探测磁场 ✓' : '请先拖动观察';
        const pBtns = this.elCtrlMystery.querySelectorAll('.pole-choice');
        for (const b of pBtns) {
          const picked = b.dataset.end === 'left' ? this.lab.guessLeftPole : this.lab.guessRightPole;
          b.classList.toggle('active', picked === b.dataset.pole);
        }
        this.elStatusPrimary.className = 'status-pill primary-pill';
        this.elStatusPrimary.textContent = `①=${this.lab.guessLeftPole || '?'} · ②=${this.lab.guessRightPole || '?'}`;
        this.elStatusSecondary.textContent = '小磁针红头为 N 极';
        break;
      }
      case 'compassDeflect': {
        this.elCtrlTransform.hidden = false;
        this.elSandboxMag2Row.hidden = true;
        this.elCtrlChoice.hidden = false;
        this.elCanvasHint.textContent = '把右侧条形磁铁向左拖近指南针，观察偏转角度变化';
        const deg = ((Math.round(((this.lab.magnetAngle || 0) * 180) / Math.PI) % 360) + 360) % 360;
        this.elMagAngleVal.textContent = `${deg}°`;
        this.elStatusPrimary.className = `status-pill ${this.lab.maxDeflectionDeg >= 35 ? 'ok-pill' : 'primary-pill'}`;
        this.elStatusPrimary.textContent = `🧭 最大偏转 ${this.lab.maxDeflectionDeg}°`;
        this.elStatusSecondary.textContent = '地球磁场 + 条形磁铁叠加';
        break;
      }
      case 'shielding': {
        this.elCtrlShield.hidden = false;
        this.elCanvasHint.textContent = '切换塑料/玻璃/铝板/铁板并调节厚度，观察回形针与 B(mT) 何时骤降';
        this.syncShieldUI(this.lab, false);
        break;
      }
      case 'electromagnet':
      case 'emCar':
      case 'emCrane': {
        this.syncElectromagnetUI(this.lab, level);
        break;
      }
      default:
        break;
    }

    if (!this.elCtrlChoice.hidden) {
      const cBtns = this.elChoiceList.querySelectorAll('[data-choice]');
      for (const b of cBtns) {
        const active = b.dataset.choice === this.lab.selectedChoice;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      }
    }

    this.refreshCharts();
    this.updateTelemetry();
  }

  getSandboxBannerText() {
    switch (this.sandbox.preset) {
      case 'faraday':
        return '⚡ 法拉第电磁感应实验台：左右拖动条形磁铁直接穿过铜螺线管！试试切换 20/50/100 匝、翻转磁极或改变推拉速度，观察灵敏电流计指针偏转与灯泡亮度变化！';
      case 'domains':
        return '🔬 磁畴微观放大镜：对比永久磁铁内部整齐的磁畴与软铁钉杂乱无序的磁畴！把磁铁拖近铁钉或钢尺，亲眼看微观磁畴如何瞬间对齐！';
      case 'materials':
        return '🛡️ 材质与磁屏蔽自由台：自由组合 9 种材质与 5 种隔板厚度，开启「🔍 霍尔高斯计」定量对比屏蔽前后磁感应强度 B(mT)！';
      case 'electromagnet':
        return '🏗️ 自制电磁铁工程台：自由调节铁芯、10–80 匝铜线圈、1–3 节串联电池与电流方向，并在「📊 磁场曲线与记录」对比柱状图！';
      default:
        return SANDBOX_MODE.description;
    }
  }

  syncShieldUI(st, includeNone) {
    const trans = computeBarrierTransmission(st.barrierType, st.thicknessMm ?? 4);
    const pct = Math.round(trans * 100);
    this.elShieldTransVal.textContent = `透射 ${pct}%`;
    this.elThicknessVal.textContent = `${st.thicknessMm ?? 4} mm`;
    this.elThicknessSlider.value = String(st.thicknessMm ?? 4);

    const types = includeNone
      ? ['none', 'paper', 'glass', 'aluminum', 'iron']
      : ['plastic', 'glass', 'aluminum', 'iron'];
    this.elShieldBtns.innerHTML = '';
    this.elShieldBtns.style.gridTemplateColumns = includeNone ? 'repeat(3, minmax(0, 1fr))' : '';
    for (const id of types) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `seg-btn${st.barrierType === id ? ' active' : ''}`;
      if (Array.isArray(st.testedBarriers) && st.testedBarriers.includes(id)) {
        b.classList.add('tested-mark');
      }
      b.dataset.shield = id;
      b.textContent = BARRIERS[id].shortName;
      this.elShieldBtns.appendChild(b);
    }

    this.elStatusPrimary.className = `status-pill ${trans <= 0.15 ? 'ok-pill' : 'primary-pill'}`;
    this.elStatusPrimary.textContent = trans <= 0.15
      ? `🛡️ 强磁屏蔽！透射仅 ${pct}%`
      : `🧱 ${BARRIERS[st.barrierType].shortName} · 透射 ${pct}%`;
    this.elStatusSecondary.textContent = trans <= 0.15 ? '回形针已失去磁吸掉落' : '磁力仍能穿过吸住回形针';
  }

  syncElectromagnetUI(st, level) {
    this.elCtrlEm.hidden = false;
    const controls = level ? level.controls : ['emSwitch', 'emCore', 'emTurns', 'emBatteries', 'emPolarity'];
    this.elEmSwitchWrap.hidden = !controls.includes('emSwitch');
    this.elEmCoreWrap.hidden = !controls.includes('emCore');
    this.elEmTurnsWrap.hidden = !controls.includes('emTurns');
    this.elEmBatsWrap.hidden = !controls.includes('emBatteries');
    this.elEmPolWrap.hidden = !controls.includes('emPolarity');
    this.elEmCraneWrap.hidden = !controls.includes('emCrane');

    const em = computeElectromagnetStrength(st);
    this.elEmClipsVal.textContent = em.active ? `吸起 ${em.liftedClips} 枚` : '已断电 (0 枚)';

    this.elEmSwitchBtn.classList.toggle('closed', Boolean(st.switchClosed));
    this.elEmSwitchBtn.textContent = st.switchClosed
      ? '⚡ 电源开关：已闭合通电（点击断开）'
      : '🔌 电源开关：已断开（点击闭合通电）';

    this.elEmCoreBtn.classList.toggle('active', Boolean(st.hasIronCore));
    this.elEmCoreBtn.textContent = st.hasIronCore
      ? '🔩 铁芯状态：已插入铁钉（点击拔出）'
      : '⭕ 铁芯状态：空心线圈（点击插入铁芯）';

    this.elEmTurnsSlider.max = this.mode === 'sandbox' ? '80' : '60';
    this.elEmTurnsSlider.value = String(st.coilTurns ?? 20);
    this.elEmTurnsVal.textContent = `${st.coilTurns ?? 20} 匝`;

    this.elEmBatsVal.textContent = `${st.batteries ?? 1} 节`;
    for (const b of this.elEmBatBtns.querySelectorAll('[data-bats]')) {
      b.classList.toggle('active', Number(b.dataset.bats) === (st.batteries ?? 1));
    }

    const pol = (st.polarity ?? 1) < 0 ? -1 : 1;
    this.elEmPolBtn.textContent = pol === 1
      ? '🔄 调换电池正负极（当前：正向，右端 N 极）'
      : '🔄 调换电池正负极（当前：反向，右端 S 极）';

    if (controls.includes('emCrane')) {
      const cx = st.craneX ?? 165;
      this.elCraneSlider.value = String(cx);
      this.elCranePosVal.textContent = cx < 250 ? '左侧货场' : (cx > 420 ? '绿色卡车上方' : '运送途中');
      this.elCanvasHint.textContent = '可直接拖动上方起重机行车，通电抓钢材 → 移到卡车 → 断电释放';
      this.elStatusPrimary.className = `status-pill ${st.delivered ? 'ok-pill' : 'em-pill'}`;
      this.elStatusPrimary.textContent = st.delivered
        ? '🚚 钢铁货物已精准投递！'
        : (st.craneStage === 'carrying' ? '🏗️ 正在吊运重型钢材' : `⚡ 电磁吸力 ${em.liftedClips} 档`);
      this.elStatusSecondary.textContent = st.switchClosed ? '通电吸持中' : '已断电消磁';
    } else if (level && level.scene === 'emCar') {
      this.elCanvasHint.textContent = '闭合开关测试磁力方向，点击「调换电池正负极」翻转磁极';
      const rightPole = em.active ? (em.northSide === 'right' ? 'N' : 'S') : null;
      const inter = rightPole ? evaluatePoleInteraction(rightPole, level.carFacingPole || 'S') : null;
      this.elStatusPrimary.className = `status-pill ${inter === 'repel' ? 'repel-pill' : 'em-pill'}`;
      this.elStatusPrimary.textContent = !em.active
        ? '🔌 电磁铁未通电'
        : (inter === 'repel' ? '⚡ 右端 S 对小车 S：同极相斥！' : '🧲 右端 N 对小车 S：异极相吸');
      this.elStatusSecondary.textContent = st.carCrossedFinish ? '🏁 小车已冲过终点！' : '观察电流方向与磁极变化';
    } else {
      this.elCanvasHint.textContent = '点击画布上的刀开关/铁钉，或在右侧调匝数与电池节数，可开「🔬 磁畴视角」看铁芯磁化！';
      this.elStatusPrimary.className = `status-pill ${em.active ? 'em-pill' : 'muted-pill'}`;
      const poleDesc = em.active ? (em.northSide === 'right' ? '右 N / 左 S' : '左 N / 右 S') : '无磁性';
      this.elStatusPrimary.textContent = `⚡ 吸起 ${em.liftedClips} 枚 · ${poleDesc}`;
      const target = level?.targetClips;
      this.elStatusSecondary.textContent = target
        ? `目标：吸起至少 ${target} 枚回形针`
        : `磁力指数：${em.strengthScore}`;
    }
  }

  syncSandboxControls() {
    const preset = this.sandbox.preset;
    if (preset === 'barField') {
      this.elCtrlTransform.hidden = false;
      this.elSandboxMag2Row.hidden = false;
      this.elToggleMag2Btn.textContent = this.sandbox.secondMagnet ? '🧲 第二块磁铁：开' : '🧲 第二块磁铁：关';
      const deg = ((Math.round((this.sandboxExtra.mag1.angle * 180) / Math.PI) % 360) + 360) % 360;
      this.elMagAngleVal.textContent = `${deg}°`;
      this.elCanvasHint.textContent = '拖动双磁铁，切换「✨ 撒铁屑」与「🔍 霍尔高斯计」验证 1/r³ 衰减曲线！';
      this.elStatusPrimary.className = 'status-pill primary-pill';
      this.elStatusPrimary.textContent = this.sandbox.secondMagnet ? '🧲 双磁铁实时叠加场' : '🧲 单磁铁偶极磁场';
      this.elStatusSecondary.textContent = this.sandbox.showFilings ? '✨ 260 颗铁屑切线对齐' : '24 枚小磁针实时指向';
    } else if (preset === 'faraday') {
      this.elCtrlFaraday.hidden = false;
      const turns = this.sandbox.faradayTurns ?? 50;
      const pol = (this.sandbox.faradayPolarity ?? 1) > 0 ? 1 : -1;
      this.elFaradayTurnsVal.textContent = `${turns} 匝`;
      this.elFaradayPeakVal.textContent = `峰值 ${Math.abs(this.faraday.peakEmfMv).toFixed(1)} mV`;
      for (const b of this.elFaradayTurnsBtns.querySelectorAll('[data-fturns]')) {
        b.classList.toggle('active', Number(b.dataset.fturns) === turns);
      }
      this.elFaradayFlipBtn.textContent = pol > 0
        ? '🔄 翻转磁铁磁极（当前：右 N 左 S）'
        : '🔄 翻转磁铁磁极（当前：左 N 右 S）';
      this.elFaradaySlider.value = String(Math.round(this.faraday.magnetX));
      this.elCanvasHint.textContent = '在画布中直接左右拖动红蓝条形磁铁穿过铜螺线管，速度越快灯泡越亮！';
      this.elStatusPrimary.className = `status-pill ${Math.abs(this.faraday.emfMv) > 8 ? 'ok-pill' : 'em-pill'}`;
      this.elStatusPrimary.textContent = Math.abs(this.faraday.emfMv) > 2
        ? `⚡ 感应电动势 ${this.faraday.emfMv > 0 ? '+' : ''}${this.faraday.emfMv.toFixed(1)} mV`
        : '⚡ 法拉第实验台就绪（拖动磁铁）';
      this.elStatusSecondary.textContent = `${turns} 匝螺线管 · 灵敏电流计`;
    } else if (preset === 'domains') {
      this.elCtrlDomains.hidden = false;
      const matId = this.sandboxExtra.domainMatId;
      const mat = MATERIALS[matId];
      const field = this.computeDomainStageField();
      const dom = computeDomainAlignment(field.bMT, matId);
      const pct = Math.round(dom.alignmentFactor * 100);

      this.elDomainMatVal.textContent = mat.name;
      this.elDomainAlignVal.textContent = `整齐度 ${pct}%`;
      this.elDomainBVal.textContent = `${field.bMT.toFixed(1)} mT`;
      this.elDomainSlider.value = String(Math.round(this.sandboxExtra.domainMagX));
      for (const b of this.elDomainMatBtns.querySelectorAll('[data-dmat]')) {
        b.classList.toggle('active', b.dataset.dmat === matId);
      }
      this.elDomainReadout.textContent = `${mat.name}：${dom.stateLabel}（外场 ${field.bMT.toFixed(1)} mT）。${mat.ferromagnetic ? '拖近磁铁看所有小磁畴瞬间对齐！' : '铜不是铁磁性材料，无铁磁磁畴可定向排列。'}`;
      this.elCanvasHint.textContent = '向左/向右拖动左侧条形磁铁，观察右侧放大镜中微观磁畴如何对齐！';
      this.elStatusPrimary.className = `status-pill ${dom.isMagnetized ? 'ok-pill' : 'primary-pill'}`;
      this.elStatusPrimary.textContent = `🔬 ${mat.name} · 整齐度 ${pct}%`;
      this.elStatusSecondary.textContent = dom.stateLabel.split('（')[0];

      if (mat.ferromagnetic && dom.alignmentFactor >= 0.75 && !this.domainObservedAligned) {
        this.domainObservedAligned = true;
        this.predictGate?.reveal('align_domains');
      }
    } else if (preset === 'materials') {
      this.elCtrlSandboxMats.hidden = false;
      this.elCtrlShield.hidden = false;
      this.elSandboxMatVal.textContent = MATERIALS[this.sandboxExtra.matId].name;
      this.renderSandboxMaterials();
      this.syncShieldUI(this.sandbox, true);
      this.elCanvasHint.textContent = '拖动左侧磁铁靠近中间隔板，自由组合测试 9 种材质与隔板';
    } else {
      this.syncElectromagnetUI(this.sandbox, null);
    }
  }

  showHint() {
    const level = this.currentLevel();
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
  }

  submitMission() {
    if (this.mode !== 'level') return;
    const level = this.currentLevel();
    const res = evaluateMission(this.lab, level);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(`❌ ${res.feedback}`, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(level.id, stars);
    sound.playWin();

    const poe = POE_QUESTIONS[level.id];
    if (poe) this.predictGate?.reveal(poe.correctId, poe.explain);

    this.setFeedback(`🎉 ${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');
    this.elScienceTitle.textContent = level.scienceCard.title;
    this.elScienceBody.textContent = level.scienceCard.body;
    this.elScienceFormula.textContent = level.scienceCard.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入法拉第自由实验台 ⚡';
    this.elScienceCard.hidden = false;
    this.renderNav();
    this.renderUnlockedCards();
  }

  // ==================== Canvas Pointer & Keyboard ====================

  canvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  onCanvasPointerDown(e) {
    const pt = this.canvasPoint(e);
    sound.init();

    if (this.mode === 'sandbox') {
      this.handleSandboxPointerDown(e, pt);
      return;
    }

    const level = this.currentLevel();
    switch (level.scene) {
      case 'materials': {
        if (Math.hypot(pt.x - this.anim.barMagX, pt.y - this.anim.barMagY) < 70) {
          this.beginDrag(e, 'l1mag', pt.x - this.anim.barMagX, pt.y - this.anim.barMagY);
        } else {
          for (const spec of this.anim.specimens) {
            if (Math.hypot(pt.x - spec.homeX, pt.y - spec.homeY) < 38) {
              this.autoTestMaterial(spec.id);
              break;
            }
          }
        }
        break;
      }
      case 'barStrength': {
        if (pt.y >= 80 && pt.y <= 210) {
          if (pt.x < 255) this.testBarZone('left');
          else if (pt.x > 385) this.testBarZone('right');
          else this.testBarZone('middle');
        } else if (Math.hypot(pt.x - this.anim.trayX, pt.y - this.anim.trayY) < 62) {
          this.beginDrag(e, 'l2tray', pt.x - this.anim.trayX, pt.y - this.anim.trayY);
        }
        break;
      }
      case 'magCar': {
        if (Math.hypot(pt.x - this.lab.handX, pt.y - 235) < 75) {
          this.beginDrag(e, 'l3hand', pt.x - this.lab.handX, 0);
        }
        break;
      }
      case 'barrierPass': {
        if (Math.hypot(pt.x - this.anim.passMagX, pt.y - this.anim.passMagY) < 72) {
          this.beginDrag(e, 'l4mag', pt.x - this.anim.passMagX, pt.y - this.anim.passMagY);
        }
        break;
      }
      case 'fieldExplore':
      case 'mysteryMagnet':
      case 'compassDeflect': {
        const mx = this.lab.magnetX ?? 320;
        const my = this.lab.magnetY ?? 190;
        if (Math.hypot(pt.x - mx, pt.y - my) < 78) {
          this.beginDrag(e, 'freeMag', pt.x - mx, pt.y - my);
        }
        break;
      }
      case 'electromagnet': {
        if (pt.x >= 95 && pt.x <= 205 && pt.y >= 240 && pt.y <= 320) {
          this.toggleEmSwitch();
        } else if (pt.x >= 320 && pt.x <= 515 && pt.y >= 115 && pt.y <= 215 && level.controls.includes('emCore')) {
          this.toggleEmCore();
        }
        break;
      }
      case 'emCar': {
        if (pt.x >= 55 && pt.x <= 170 && pt.y >= 265 && pt.y <= 345) {
          this.toggleEmSwitch();
        } else if (pt.x >= 55 && pt.x <= 185 && pt.y >= 65 && pt.y <= 155) {
          this.flipEmPolarity();
        }
        break;
      }
      case 'emCrane': {
        if (Math.abs(pt.x - (this.lab.craneX ?? 165)) < 68 && pt.y <= 230) {
          this.beginDrag(e, 'crane', pt.x - (this.lab.craneX ?? 165), 0);
        }
        break;
      }
      default:
        break;
    }
  }

  handleSandboxPointerDown(e, pt) {
    const preset = this.sandbox.preset;
    if (preset === 'barField') {
      const m1 = this.sandboxExtra.mag1;
      const m2 = this.sandboxExtra.mag2;
      if (Math.hypot(pt.x - m1.x, pt.y - m1.y) < 70) {
        this.beginDrag(e, 'sbMag1', pt.x - m1.x, pt.y - m1.y);
      } else if (this.sandbox.secondMagnet && Math.hypot(pt.x - m2.x, pt.y - m2.y) < 70) {
        this.beginDrag(e, 'sbMag2', pt.x - m2.x, pt.y - m2.y);
      }
    } else if (preset === 'faraday') {
      if (Math.abs(pt.x - this.faraday.magnetX) < 85 && Math.abs(pt.y - 234) < 62) {
        this.faraday.autoMotion = null;
        this.beginDrag(e, 'faradayMag', pt.x - this.faraday.magnetX, 0);
      }
    } else if (preset === 'domains') {
      if (Math.abs(pt.x - this.sandboxExtra.domainMagX) < 84 && Math.abs(pt.y - 205) < 64) {
        this.beginDrag(e, 'domainMag', pt.x - this.sandboxExtra.domainMagX, 0);
      }
    } else if (preset === 'materials') {
      if (Math.hypot(pt.x - this.sandboxExtra.matMagX, pt.y - this.sandboxExtra.matMagY) < 75) {
        this.beginDrag(e, 'sbMatMag', pt.x - this.sandboxExtra.matMagX, pt.y - this.sandboxExtra.matMagY);
      }
    } else if (preset === 'electromagnet') {
      if (pt.x >= 95 && pt.x <= 205 && pt.y >= 240 && pt.y <= 320) {
        this.toggleEmSwitch();
      } else if (pt.x >= 320 && pt.x <= 515 && pt.y >= 115 && pt.y <= 215) {
        this.toggleEmCore();
      }
    }
  }

  beginDrag(e, type, ox, oy) {
    this.drag = { type, ox, oy, pointerId: e.pointerId };
    this.canvas.classList.add('dragging');
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  onCanvasPointerMove(e) {
    if (!this.drag) return;
    const pt = this.canvasPoint(e);
    const nx = pt.x - this.drag.ox;
    const ny = pt.y - this.drag.oy;

    switch (this.drag.type) {
      case 'l1mag':
        this.anim.barMagX = clamp(nx, 70, W - 70);
        this.anim.barMagY = clamp(ny, 48, 252);
        this.checkMaterialProximity();
        break;
      case 'l2tray': {
        this.anim.trayX = clamp(nx, 140, 500);
        this.anim.trayY = clamp(ny, 185, 305);
        if (this.anim.trayY < 245) {
          const z = this.anim.trayX < 255 ? 'left' : (this.anim.trayX > 385 ? 'right' : 'middle');
          if (this.anim.activeZone !== z) this.testBarZone(z);
        }
        break;
      }
      case 'l3hand':
        this.setHandX(nx);
        break;
      case 'l4mag':
        this.anim.passMagX = clamp(nx, 90, 260);
        this.anim.passMagY = clamp(ny, 100, 280);
        if (this.anim.passMagX >= 218) {
          const type = this.lab.barrierType || 'paper';
          const first = !this.lab.testedBarriers.includes(type);
          if (first) {
            this.lab.testedBarriers.push(type);
            sound.playSnapClack();
            this.showCallout(`穿透${BARRIERS[type].shortName}吸住啦！`, 370, 118);
            this.syncUI();
          }
        }
        break;
      case 'freeMag': {
        const level = this.currentLevel();
        let x = clamp(nx, 78, W - 78);
        let y = clamp(ny, 55, H - 55);
        if (level.scene === 'compassDeflect') {
          const dx = x - 210;
          const dy = y - 190;
          const dist = Math.hypot(dx, dy);
          if (dist < 118) {
            const ang = Math.atan2(dy, dx || 1);
            x = 210 + Math.cos(ang) * 118;
            y = 190 + Math.sin(ang) * 118;
          }
        }
        this.lab.magnetX = x;
        this.lab.magnetY = y;
        if (level.scene === 'fieldExplore') this.lab.magnetMoved = true;
        if (level.scene === 'mysteryMagnet') this.lab.inspectedMystery = true;
        this.syncUI();
        break;
      }
      case 'crane':
        this.setCraneX(nx);
        break;
      case 'sbMag1':
        this.sandboxExtra.mag1.x = clamp(nx, 70, W - 70);
        this.sandboxExtra.mag1.y = clamp(ny, 50, H - 50);
        this.refreshDecayChart();
        break;
      case 'sbMag2':
        this.sandboxExtra.mag2.x = clamp(nx, 70, W - 70);
        this.sandboxExtra.mag2.y = clamp(ny, 50, H - 50);
        this.refreshDecayChart();
        break;
      case 'sbMatMag':
        this.sandboxExtra.matMagX = clamp(nx, 90, 245);
        this.sandboxExtra.matMagY = clamp(ny, 95, 285);
        break;
      case 'faradayMag':
        this.faraday.magnetX = clamp(nx, 110, 530);
        this.sandbox.faradayMagnetX = this.faraday.magnetX;
        this.elFaradaySlider.value = String(Math.round(this.faraday.magnetX));
        break;
      case 'domainMag':
        this.sandboxExtra.domainMagX = clamp(nx, 115, 310);
        this.syncUI();
        break;
      default:
        break;
    }
  }

  onCanvasPointerUp(e) {
    if (!this.drag) return;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    this.drag = null;
    this.canvas.classList.remove('dragging');
  }

  onKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
      if (e.key === 'Enter' && this.mode === 'level') {
        e.preventDefault();
        this.submitMission();
      }
      return;
    }

    const key = e.key;
    if (key === 'Enter' && this.mode === 'level') {
      e.preventDefault();
      if (this.solved && this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.submitMission();
      }
      return;
    }

    if (key === 'm' || key === 'M') {
      e.preventDefault();
      this.elFieldToggle.click();
      return;
    }

    if (this.mode === 'sandbox') {
      if (key === ' ' && this.sandbox.preset === 'electromagnet') {
        e.preventDefault();
        this.toggleEmSwitch();
      } else if ((key === 'r' || key === 'R') && this.sandbox.preset === 'barField') {
        this.rotatePrimaryMagnet(Math.PI / 6);
      } else if ((key === 'r' || key === 'R') && this.sandbox.preset === 'electromagnet') {
        this.flipEmPolarity();
      } else if ((key === 'r' || key === 'R') && this.sandbox.preset === 'faraday') {
        this.elFaradayFlipBtn.click();
      } else if ((key === 'r' || key === 'R') && this.sandbox.preset === 'domains') {
        this.elDomainFlipBtn.click();
      } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && this.sandbox.preset === 'faraday') {
        e.preventDefault();
        this.faraday.autoMotion = null;
        this.faraday.magnetX = clamp(this.faraday.magnetX + (key === 'ArrowRight' ? 24 : -24), 110, 530);
        this.elFaradaySlider.value = String(Math.round(this.faraday.magnetX));
      } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && this.sandbox.preset === 'domains') {
        e.preventDefault();
        this.sandboxExtra.domainMagX = clamp(this.sandboxExtra.domainMagX + (key === 'ArrowRight' ? 20 : -20), 115, 310);
        this.syncUI();
      }
      return;
    }

    const level = this.currentLevel();
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
      const dx = key === 'ArrowLeft' ? -18 : (key === 'ArrowRight' ? 18 : 0);
      const dy = key === 'ArrowUp' ? -18 : (key === 'ArrowDown' ? 18 : 0);
      if (level.scene === 'materials') {
        e.preventDefault();
        this.anim.barMagX = clamp(this.anim.barMagX + dx, 70, W - 70);
        this.anim.barMagY = clamp(this.anim.barMagY + dy, 48, 252);
        this.checkMaterialProximity();
      } else if (level.scene === 'magCar') {
        e.preventDefault();
        this.setHandX((this.lab.handX || 110) + dx);
      } else if (level.scene === 'barrierPass') {
        e.preventDefault();
        this.anim.passMagX = clamp(this.anim.passMagX + dx, 90, 260);
        if (this.anim.passMagX >= 218) this.triggerBarrierPassTest();
      } else if (['fieldExplore', 'mysteryMagnet', 'compassDeflect'].includes(level.scene)) {
        e.preventDefault();
        this.lab.magnetX = clamp((this.lab.magnetX ?? 320) + dx, 78, W - 78);
        this.lab.magnetY = clamp((this.lab.magnetY ?? 190) + dy, 55, H - 55);
        if (level.scene === 'fieldExplore') this.lab.magnetMoved = true;
        if (level.scene === 'mysteryMagnet') this.lab.inspectedMystery = true;
        this.syncUI();
      } else if (level.scene === 'emCrane') {
        e.preventDefault();
        this.setCraneX((this.lab.craneX ?? 165) + dx);
      }
    } else if (key === 'r' || key === 'R') {
      if (level.scene === 'magCar') this.flipHandMagnet();
      else if (level.scene === 'fieldExplore' || level.scene === 'compassDeflect') this.rotatePrimaryMagnet(Math.PI / 6);
      else if (level.scene === 'emCar') this.flipEmPolarity();
    } else if (key === ' ') {
      if (['electromagnet', 'emCar', 'emCrane'].includes(level.scene)) {
        e.preventDefault();
        this.toggleEmSwitch();
      }
    }
  }

  // ==================== Physics Step & Render Loop ====================

  startLoop() {
    const step = (ts) => {
      if (!this.anim.lastFrame) this.anim.lastFrame = ts;
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.anim.lastFrame) / 1000));
      this.anim.lastFrame = ts;
      const dt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;

      if (dt > 0) {
        this.stepSimulation(dt);
      }
      this.renderCanvas();

      if (ts - this.anim.lastTeleUpdate > 90) {
        this.anim.lastTeleUpdate = ts;
        this.updateTelemetry();
      }

      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  stepSimulation(dt) {
    this.anim.time += dt;
    if (this.anim.callout) {
      this.anim.callout.ttl -= dt;
      if (this.anim.callout.ttl <= 0) this.anim.callout = null;
    }
    if (this.anim.filingsScatterPulse > 0) {
      this.anim.filingsScatterPulse = Math.max(0, this.anim.filingsScatterPulse - dt * 2.5);
    }
    if (this.sandboxExtra.domainScrambleBoost > 0) {
      this.sandboxExtra.domainScrambleBoost = Math.max(0, this.sandboxExtra.domainScrambleBoost - dt * 2.2);
    }

    if (this.mode === 'sandbox') {
      if (this.sandbox.preset === 'materials') {
        const trans = computeBarrierTransmission(this.sandbox.barrierType, this.sandbox.thicknessMm ?? 4);
        const dist = 310 - this.sandboxExtra.matMagX;
        const canPull = isFerromagnetic(this.sandboxExtra.matId) && trans > 0.25 && dist < 110;
        const targetX = canPull ? 344 : 445;
        const targetY = canPull ? this.sandboxExtra.matMagY : 190;
        this.sandboxExtra.matX += (targetX - this.sandboxExtra.matX) * Math.min(1, dt * 8);
        this.sandboxExtra.matY += (targetY - this.sandboxExtra.matY) * Math.min(1, dt * 8);
      } else if (this.sandbox.preset === 'faraday') {
        this.stepFaradayPhysics(dt);
      }
      return;
    }

    const level = this.currentLevel();

    if (level.scene === 'materials') {
      this.checkMaterialProximity();
    }

    if (level.scene === 'magCar') {
      const handRightX = (this.lab.handX || 110) + 52;
      const carLeftX = (this.lab.carX || 255) - 46;
      const gap = carLeftX - handRightX;
      const inter = evaluatePoleInteraction(this.lab.handFacingPole, level.carFacingPole || 'N');

      if (gap < 155) {
        const strength = 22000 / Math.pow(Math.max(26, gap), 1.5);
        if (inter === 'repel') {
          this.anim.carVx += strength * dt * 1.45;
          if (this.anim.time - this.anim.lastRepelSfx > 0.55 && gap < 120) {
            this.anim.lastRepelSfx = this.anim.time;
            sound.playRepelWhoosh();
          }
        } else if (inter === 'attract') {
          this.anim.carVx -= strength * dt * 1.2;
        }
      }

      this.anim.carVx *= Math.pow(0.24, dt);
      this.lab.carX = clamp((this.lab.carX || 255) + this.anim.carVx * dt, handRightX + 52, 545);

      if (this.lab.carX <= handRightX + 54 && inter === 'attract' && Math.abs(this.anim.carVx) > 8) {
        this.anim.carVx = 0;
        sound.playSnapClack();
      }
      if (this.lab.carX >= (level.finishX || 500) && !this.lab.carCrossedFinish) {
        this.lab.carCrossedFinish = true;
        sound.playWin();
        this.showCallout('🏁 隔空推车冲过终点啦！', 505, 165);
        this.syncUI();
      }
    }

    if (level.scene === 'barrierPass') {
      const trans = computeBarrierTransmission(this.lab.barrierType, 3);
      const near = this.anim.passMagX >= 210 && trans > 0.5;
      const target = near ? 1 : 0;
      this.anim.clipOffset += (target - this.anim.clipOffset) * Math.min(1, dt * 10);
    }

    if (level.scene === 'compassDeflect') {
      const mag = {
        x: this.lab.magnetX ?? 545,
        y: this.lab.magnetY ?? 190,
        angle: this.lab.magnetAngle ?? 0,
        halfLength: 52,
        strength: 1.4,
      };
      const field = computeMagneticFieldAt(210, 190, [mag], {
        ambientField: { bx: 0, by: -0.95 },
      });
      this.anim.compassAngle = lerpAngle(
        this.anim.compassAngle,
        field.angle,
        this.reducedMotion ? 1 : Math.min(1, dt * 10),
      );
      const defDeg = computeCompassDeflectionDeg(field.angle);
      if (defDeg > (this.lab.maxDeflectionDeg || 0)) {
        this.lab.maxDeflectionDeg = defDeg;
        this.elStatusPrimary.textContent = `🧭 最大偏转 ${this.lab.maxDeflectionDeg}°`;
        if (defDeg >= 35) this.elStatusPrimary.className = 'status-pill ok-pill';
      }
    }

    if (level.scene === 'emCar') {
      const em = computeElectromagnetStrength(this.lab);
      const coilRightX = 216;
      const carLeftX = (this.lab.carX || 280) - 46;
      const gap = Math.max(16, carLeftX - coilRightX);

      if (em.active && em.liftedClips >= 2) {
        const emRightPole = em.northSide === 'right' ? 'N' : 'S';
        const inter = evaluatePoleInteraction(emRightPole, level.carFacingPole || 'S');
        const force = (em.strengthScore * 1550) / Math.pow(gap + 14, 1.15);
        if (inter === 'repel') {
          this.anim.carVx += force * dt;
          if (this.anim.time - this.anim.lastRepelSfx > 0.6 && gap < 150) {
            this.anim.lastRepelSfx = this.anim.time;
            sound.playRepelWhoosh();
          }
        } else {
          this.anim.carVx -= force * dt * 0.85;
        }
      }

      this.anim.carVx *= Math.pow(0.72, dt);
      this.lab.carX = clamp((this.lab.carX || 280) + this.anim.carVx * dt, coilRightX + 48, 545);
      if (this.lab.carX <= coilRightX + 50 && this.anim.carVx < -10) {
        this.anim.carVx = 0;
        sound.playSnapClack();
      }
      if (this.lab.carX >= (level.finishX || 500) && !this.lab.carCrossedFinish) {
        this.lab.carCrossedFinish = true;
        sound.playWin();
        this.showCallout('🏁 电流换向推车冲线成功！', 505, 165);
        this.syncUI();
      }
    }

    if (level.scene === 'emCrane' && this.anim.dropping) {
      this.anim.cargoVy += 680 * dt;
      this.anim.cargoY += this.anim.cargoVy * dt;
      const overTruck = Math.abs(this.anim.cargoX - (level.truckX || 485)) <= 64;
      const floorY = overTruck ? 276 : 292;
      if (this.anim.cargoY >= floorY) {
        this.anim.cargoY = floorY;
        this.anim.cargoVy = 0;
        this.anim.dropping = false;
        sound.playSnapClack();
        if (overTruck) {
          this.lab.craneStage = 'delivered';
          this.lab.delivered = true;
          sound.playWin();
          this.setFeedback('🚚 货物精准落入卡车车厢啦！点击下方「验证实验结果」领取三星！', 'ok');
          this.syncUI();
        } else {
          this.lab.craneStage = 'idle';
          this.anim.cargoX = level.pickupX || 165;
          this.anim.cargoY = 292;
          this.setFeedback('还没移到右侧绿色卡车正上方就断电了，钢材已复位回左侧货场，再来一次！', 'warn');
          this.syncUI();
        }
      }
    }
  }

  stepFaradayPhysics(dt) {
    const f = this.faraday;
    // 快捷按钮自动推拉动画
    if (f.autoMotion) {
      const diff = f.autoMotion.targetX - f.magnetX;
      const maxStep = f.autoMotion.speedPx * dt;
      if (Math.abs(diff) <= maxStep) {
        f.magnetX = f.autoMotion.targetX;
        f.autoMotion = null;
      } else {
        f.magnetX += Math.sign(diff) * maxStep;
      }
      this.elFaradaySlider.value = String(Math.round(f.magnetX));
    }

    const instVel = (f.magnetX - f.prevMagnetX) / Math.max(0.004, dt);
    f.prevMagnetX = f.magnetX;

    // 速度平滑滤波（松手静止迅速归零）
    const smoothAlpha = Math.abs(instVel) > 1 ? Math.min(1, dt * 18) : Math.min(1, dt * 14);
    f.velX += (instVel - f.velX) * smoothAlpha;
    if (Math.abs(f.velX) < 1.5 && Math.abs(instVel) < 0.5) f.velX = 0;

    // 螺线管中心 x=320，左口 x=268，右口 x=372（穿过中心时楞次换向）
    const coilX = 320;
    const lenzFactor = Math.tanh((coilX - f.magnetX) / 28);
    const distFromMouth = f.magnetX <= coilX
      ? Math.abs(f.magnetX - 268)
      : Math.abs(f.magnetX - 372);

    const turns = this.sandbox.faradayTurns ?? 50;
    const polarity = (this.sandbox.faradayPolarity ?? 1) < 0 ? -1 : 1;
    const ind = computeFaradayInduction(f.velX, turns, distFromMouth, {
      polarity,
      lenzFactor,
      sigma: 92,
    });

    f.emfMv = ind.emfMv;
    f.currentMa = ind.currentMa;
    if (Math.abs(f.emfMv) > Math.abs(f.peakEmfMv)) {
      f.peakEmfMv = f.emfMv;
      f.peakCurrentMa = f.currentMa;
    }

    // 灵敏电流计欠阻尼弹簧指针动力学
    if (this.reducedMotion) {
      f.galvAngle = ind.galvanometerDeg;
      f.bulbGlow = ind.bulbBrightness;
    } else {
      const springK = 140;
      const damp = 15;
      const acc = (ind.galvanometerDeg - f.galvAngle) * springK - f.galvVel * damp;
      f.galvVel += acc * dt;
      f.galvAngle = clamp(f.galvAngle + f.galvVel * dt, -56, 56);
      const glowRate = ind.bulbBrightness > f.bulbGlow ? 18 : 6.5;
      f.bulbGlow += (ind.bulbBrightness - f.bulbGlow) * Math.min(1, dt * glowRate);
    }

    f.electronPhase = (f.electronPhase + f.currentMa * dt * 0.08) % 1;
    f.traceTime += dt;

    // 轻柔感应脉冲提示音 + POE 自动揭示
    if (Math.abs(f.emfMv) > 22 && this.anim.time - f.lastPulseSfx > 0.35) {
      f.lastPulseSfx = this.anim.time;
      sound.playInductionPulse(ind.bulbBrightness, f.emfMv > 0);
    }
    if (f.emfMv > 25) f.observedPos = true;
    if (f.emfMv < -25) f.observedNeg = true;
    if (f.observedPos && f.observedNeg) {
      const poe = POE_QUESTIONS.sandbox_faraday;
      if (poe) this.predictGate?.reveal(poe.correctId, poe.explain);
    }

    // 推送实时法拉第感应电动势波形
    if (f.traceTime - f.lastTracePush >= 0.05) {
      f.lastTracePush = f.traceTime;
      this.faradayChart?.pushPoint('emf', Number(f.traceTime.toFixed(2)), f.emfMv);
      this.elFaradayPeakVal.textContent = `峰值 ${Math.abs(f.peakEmfMv).toFixed(1)} mV`;
      const speedLabel = Math.abs(f.velX) < 3 ? '静止 (0)' : (f.velX > 0 ? `向右 ${Math.round(f.velX)} px/s` : `向左 ${Math.round(Math.abs(f.velX))} px/s`);
      this.elFaradayVelVal.textContent = speedLabel;
      this.elFaradayReadout.textContent = `实时 E = ${f.emfMv > 0 ? '+' : ''}${f.emfMv.toFixed(1)} mV · 电流 I = ${f.currentMa > 0 ? '+' : ''}${f.currentMa.toFixed(1)} mA · 灯泡亮度 ${Math.round(f.bulbGlow * 100)}%`;
      if (Math.abs(f.emfMv) > 3) {
        this.elStatusPrimary.className = 'status-pill ok-pill';
        this.elStatusPrimary.textContent = `⚡ ${f.emfMv > 0 ? '正偏 +' : '负偏 '}${f.emfMv.toFixed(1)} mV`;
      } else {
        this.elStatusPrimary.className = 'status-pill muted-pill';
        this.elStatusPrimary.textContent = '⏸ 磁铁静止 · 感应电流 0 mA';
      }
    }
  }

  getActiveFieldSources() {
    if (this.mode === 'sandbox') {
      const p = this.sandbox.preset;
      if (p === 'barField') {
        const mags = [{ ...this.sandboxExtra.mag1, halfLength: 52, strength: 1.2 }];
        if (this.sandbox.secondMagnet) {
          mags.push({ ...this.sandboxExtra.mag2, halfLength: 52, strength: 1.2 });
        }
        return { magnets: mags, barriers: [] };
      }
      if (p === 'faraday') {
        const pol = (this.sandbox.faradayPolarity ?? 1) < 0 ? -1 : 1;
        return {
          magnets: [{
            x: this.faraday.magnetX,
            y: 234,
            angle: pol > 0 ? 0 : Math.PI,
            halfLength: 54,
            strength: 1.25,
          }],
          barriers: [],
        };
      }
      if (p === 'domains') {
        return {
          magnets: [{
            x: this.sandboxExtra.domainMagX,
            y: 205,
            angle: this.sandboxExtra.domainMagAngle,
            halfLength: 56,
            strength: 2.2,
          }],
          barriers: [],
        };
      }
      if (p === 'materials') {
        const mags = [{ x: this.sandboxExtra.matMagX, y: this.sandboxExtra.matMagY, angle: 0, halfLength: 52, strength: 1.2 }];
        const barriers = this.sandbox.barrierType !== 'none'
          ? [{ type: this.sandbox.barrierType, thicknessMm: this.sandbox.thicknessMm ?? 4, x1: 310, y1: 60, x2: 310, y2: 320 }]
          : [];
        return { magnets: mags, barriers };
      }
      const em = computeElectromagnetStrength(this.sandbox);
      if (!em.active) return { magnets: [], barriers: [] };
      return {
        magnets: [{
          x: 420,
          y: 162,
          angle: em.northSide === 'right' ? 0 : Math.PI,
          halfLength: 62,
          strength: Math.max(0.25, em.strengthScore / 60),
        }],
        barriers: [],
      };
    }

    const level = this.currentLevel();
    switch (level.scene) {
      case 'materials':
        return { magnets: [{ x: this.anim.barMagX, y: this.anim.barMagY, angle: 0, halfLength: 52, strength: 1 }], barriers: [] };
      case 'barStrength':
        return { magnets: [{ x: 320, y: 128, angle: 0, halfLength: 145, strength: 1.4 }], barriers: [] };
      case 'magCar':
        return {
          magnets: [
            { x: this.lab.handX || 110, y: 235, angle: this.lab.handFacingPole === 'N' ? 0 : Math.PI, halfLength: 52, strength: 1 },
            { x: this.lab.carX || 255, y: 235, angle: Math.PI, halfLength: 46, strength: 1 },
          ],
          barriers: [],
        };
      case 'barrierPass':
        return {
          magnets: [{ x: this.anim.passMagX, y: this.anim.passMagY, angle: 0, halfLength: 52, strength: 1.2 }],
          barriers: [{ type: this.lab.barrierType || 'paper', thicknessMm: 3, x1: 325, y1: 68, x2: 325, y2: 315 }],
        };
      case 'fieldExplore':
        return {
          magnets: [{ x: this.lab.magnetX ?? 320, y: this.lab.magnetY ?? 190, angle: this.lab.magnetAngle ?? 0, halfLength: 58, strength: 1.3 }],
          barriers: [],
        };
      case 'mysteryMagnet':
        return {
          magnets: [{ x: this.lab.magnetX ?? 320, y: this.lab.magnetY ?? 190, angle: 0, halfLength: 58, strength: 1.3 }],
          barriers: [],
        };
      case 'compassDeflect':
        return {
          magnets: [{ x: this.lab.magnetX ?? 545, y: this.lab.magnetY ?? 190, angle: this.lab.magnetAngle ?? 0, halfLength: 52, strength: 1.4 }],
          barriers: [],
          ambientField: { bx: 0, by: -0.95 },
        };
      case 'shielding':
        return {
          magnets: [{ x: 145, y: 190, angle: 0, halfLength: 54, strength: 1.35 }],
          barriers: [{ type: this.lab.barrierType || 'plastic', thicknessMm: this.lab.thicknessMm ?? 2, x1: 310, y1: 65, x2: 310, y2: 315 }],
        };
      case 'electromagnet': {
        const em = computeElectromagnetStrength(this.lab);
        if (!em.active) return { magnets: [], barriers: [] };
        return {
          magnets: [{ x: 420, y: 162, angle: em.northSide === 'right' ? 0 : Math.PI, halfLength: 62, strength: Math.max(0.25, em.strengthScore / 60) }],
          barriers: [],
        };
      }
      case 'emCar': {
        const em = computeElectromagnetStrength(this.lab);
        const mags = [{ x: this.lab.carX || 280, y: 235, angle: 0, halfLength: 46, strength: 1 }];
        if (em.active) {
          mags.unshift({ x: 145, y: 235, angle: em.northSide === 'right' ? 0 : Math.PI, halfLength: 62, strength: Math.max(0.3, em.strengthScore / 55) });
        }
        return { magnets: mags, barriers: [] };
      }
      case 'emCrane': {
        const em = computeElectromagnetStrength(this.lab);
        if (!em.active) return { magnets: [], barriers: [] };
        return {
          magnets: [{ x: this.lab.craneX ?? 165, y: 152, angle: Math.PI / 2, halfLength: 26, strength: Math.max(0.3, em.strengthScore / 65) }],
          barriers: [],
        };
      }
      default:
        return { magnets: [], barriers: [] };
    }
  }

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 暗室电磁精密实验台深空蓝黑底纹 + 毫米坐标格
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#070f1d');
    bgGrad.addColorStop(1, '#0d1a30');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 32; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 32; y < H; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 磁感线 / 铁屑 / 24 枚小磁针底层渲染
    const st = this.activeState();
    const fieldSources = this.getActiveFieldSources();
    const skipDefaultArray = this.mode === 'sandbox' && (this.sandbox.preset === 'faraday' || this.sandbox.preset === 'domains');

    if (st.showField && fieldSources.magnets.length > 0 && !skipDefaultArray) {
      if (st.showLines !== false) {
        this.drawFieldLines(ctx, fieldSources);
      }
      this.drawCompassArray(ctx, fieldSources);
    }

    if (st.showFilings && fieldSources.magnets.length > 0) {
      this.drawIronFilings(ctx, fieldSources);
    }

    // 按当前场景绘制实验器材
    if (this.mode === 'sandbox') {
      this.renderSandboxScene(ctx);
    } else {
      const level = this.currentLevel();
      switch (level.scene) {
        case 'materials': this.renderMaterialsScene(ctx); break;
        case 'barStrength': this.renderBarStrengthScene(ctx); break;
        case 'magCar': this.renderMagCarScene(ctx, level); break;
        case 'barrierPass': this.renderBarrierPassScene(ctx); break;
        case 'fieldExplore': this.renderFieldExploreScene(ctx); break;
        case 'mysteryMagnet': this.renderMysteryScene(ctx); break;
        case 'compassDeflect': this.renderCompassDeflectScene(ctx); break;
        case 'shielding': this.renderShieldingScene(ctx); break;
        case 'electromagnet': this.renderElectromagnetScene(ctx, this.lab, level); break;
        case 'emCar': this.renderEmCarScene(ctx, level); break;
        case 'emCrane': this.renderEmCraneScene(ctx, level); break;
        default: break;
      }
    }

    // 霍尔高斯计磁场矢量指示箭头叠加层
    if (this.probe?.isEnabled() && this.probeSample && this.probeSample.bMT >= 0.08) {
      this.drawProbeVectorOverlay(ctx, this.probeSample);
    }

    // 浮窗物理提示气泡
    if (this.anim.callout) {
      this.drawCallout(ctx, this.anim.callout);
    }
  }

  // ==================== 2D 磁场线、小磁针阵、铁屑撒播器与探针矢量 ====================

  drawFieldLines(ctx, { magnets, barriers, ambientField }) {
    ctx.save();
    ctx.lineWidth = 1.65;
    const shieldBar = barriers.find((b) => b.type === 'iron');

    const traceStream = (startX, startY, dirSign) => {
      let x = startX;
      let y = startY;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const pts = [{ x, y }];

      for (let step = 0; step < 58; step += 1) {
        const f1 = computeMagneticFieldAt(x, y, magnets, { barriers, ambientField });
        if (f1.magnitude < 0.035) break;
        const ds = 9;
        const mx = x + dirSign * (f1.bx / f1.magnitude) * (ds * 0.5);
        const my = y + dirSign * (f1.by / f1.magnitude) * (ds * 0.5);
        const f2 = computeMagneticFieldAt(mx, my, magnets, { barriers, ambientField });
        if (f2.magnitude < 0.035) break;

        const nx2 = x + dirSign * (f2.bx / f2.magnitude) * ds;
        const ny2 = y + dirSign * (f2.by / f2.magnitude) * ds;

        if (
          shieldBar
          && computeBarrierTransmission('iron', shieldBar.thicknessMm) <= 0.2
          && ((x <= shieldBar.x1 && nx2 >= shieldBar.x1) || (x >= shieldBar.x1 && nx2 <= shieldBar.x1))
          && ny2 >= shieldBar.y1 && ny2 <= shieldBar.y2
        ) {
          ctx.lineTo(shieldBar.x1, ny2);
          break;
        }

        x = nx2;
        y = ny2;
        if (x < 4 || x > W - 4 || y < 4 || y > H - 4) break;
        ctx.lineTo(x, y);
        pts.push({ x, y });

        let reachedTarget = false;
        for (const m2 of magnets) {
          const p2 = getMagnetPoles(m2);
          const tx = dirSign > 0 ? p2.sx : p2.nx;
          const ty = dirSign > 0 ? p2.sy : p2.ny;
          if (Math.hypot(x - tx, y - ty) < 16) {
            reachedTarget = true;
            break;
          }
        }
        if (reachedTarget) break;
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.44)';
      ctx.stroke();

      if (pts.length > 8) {
        const idx = Math.floor(pts.length * 0.46);
        const mid = pts[idx];
        const nxt = pts[Math.min(pts.length - 1, idx + 1)];
        const ang = Math.atan2((nxt.y - mid.y) * dirSign, (nxt.x - mid.x) * dirSign);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(251, 113, 133, 0.82)';
        ctx.beginPath();
        ctx.moveTo(5.5, 0);
        ctx.lineTo(-4, -3.5);
        ctx.lineTo(-4, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    };

    const nSeedAngles = [-2.2, -1.65, -1.1, -0.55, 0, 0.55, 1.1, 1.65, 2.2];
    const sBackAngles = [-0.55, 0, 0.55];

    for (const mag of magnets) {
      const { nx, ny, sx, sy } = getMagnetPoles(mag);
      const axis = Math.atan2(ny - sy, nx - sx);
      for (const rel of nSeedAngles) {
        const ang = axis + rel;
        traceStream(nx + Math.cos(ang) * 16, ny + Math.sin(ang) * 16, 1);
      }
      for (const rel of sBackAngles) {
        const ang = axis + Math.PI + rel;
        traceStream(sx + Math.cos(ang) * 16, sy + Math.sin(ang) * 16, -1);
      }
    }
    ctx.restore();
  }

  drawIronFilings(ctx, fieldSources) {
    ctx.save();
    ctx.lineCap = 'round';
    const pulse = this.anim.filingsScatterPulse;
    const { magnets, barriers } = fieldSources;

    for (const f of this.ironFilings) {
      let occluded = false;
      for (const m of magnets) {
        const dx = f.x - m.x;
        const dy = f.y - m.y;
        const ang = m.angle || 0;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        if (Math.abs(lx) < (m.halfLength || 52) + 8 && Math.abs(ly) < 25) {
          occluded = true;
          break;
        }
      }
      if (!occluded) {
        for (const b of barriers) {
          if (Math.abs(f.x - b.x1) < 16 && f.y >= b.y1 && f.y <= b.y2) {
            occluded = true;
            break;
          }
        }
      }
      if (occluded) continue;

      const align = computeIronFilingAlignment(f.x, f.y, fieldSources);
      const targetAngle = align.aligned ? align.axisAngle : f.baseAngle;
      f.angle = lerpAxisAngle(
        f.angle,
        targetAngle,
        this.reducedMotion ? 1 : (0.28 + align.strength * 0.35),
      );

      const jitter = pulse > 0 ? (Math.sin(f.x + f.y) * pulse * 5) : 0;
      const half = (f.len * (0.75 + align.strength * 0.4)) / 2;
      const dx = Math.cos(f.angle) * half;
      const dy = Math.sin(f.angle) * half;

      ctx.strokeStyle = align.strength > 0.45
        ? `rgba(226, 232, 240, ${align.opacity})`
        : `rgba(148, 163, 184, ${align.opacity})`;
      ctx.lineWidth = align.strength > 0.5 ? 2.1 : 1.5;
      ctx.beginPath();
      ctx.moveTo(f.x - dx, f.y - dy + jitter);
      ctx.lineTo(f.x + dx, f.y + dy + jitter);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawCompassArray(ctx, { magnets, barriers, ambientField }) {
    const cols = 6;
    const rows = 4;
    let idx = 0;

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const cx = 74 + c * 98;
        const cy = 54 + r * 90;
        const i = idx++;

        let occluded = false;
        for (const m of magnets) {
          const dx = cx - m.x;
          const dy = cy - m.y;
          const ang = m.angle || 0;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const lx = dx * ca + dy * sa;
          const ly = -dx * sa + dy * ca;
          if (Math.abs(lx) < (m.halfLength || 52) + 16 && Math.abs(ly) < 34) {
            occluded = true;
            break;
          }
        }
        for (const b of barriers) {
          if (Math.abs(cx - b.x1) < 26 && cy >= b.y1 - 12 && cy <= b.y2 + 12) {
            occluded = true;
            break;
          }
        }
        if (occluded) continue;

        const f = computeMagneticFieldAt(cx, cy, magnets, { barriers, ambientField });
        const targetAng = f.magnitude > 0.02 ? f.angle : -Math.PI / 2;
        this.anim.needleAngles[i] = lerpAngle(
          this.anim.needleAngles[i],
          targetAng,
          this.reducedMotion ? 1 : 0.24,
        );
        const alpha = clamp(0.34 + Math.min(1, f.magnitude / 1.4) * 0.66, 0.34, 1);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalAlpha = alpha;

        ctx.fillStyle = 'rgba(11, 22, 40, 0.92)';
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.rotate(this.anim.needleAngles[i]);
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(0, -3.6);
        ctx.lineTo(0, 3.6);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(-11, 0);
        ctx.lineTo(0, -3.6);
        ctx.lineTo(0, 3.6);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    }
  }

  drawProbeVectorOverlay(ctx, sample) {
    ctx.save();
    ctx.translate(sample.x, sample.y);
    ctx.rotate(sample.angleRad);
    const len = clamp(18 + Math.log1p(sample.bMT) * 9, 18, 48);
    ctx.strokeStyle = '#34d399';
    ctx.fillStyle = '#34d399';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(len + 6, 0);
    ctx.lineTo(len - 3, -4.5);
    ctx.lineTo(len - 3, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ==================== 通用暗室仪器绘制 ====================

  drawBench(ctx, y = 315) {
    const g = ctx.createLinearGradient(0, y, 0, H);
    g.addColorStop(0, '#1a2c47');
    g.addColorStop(0.18, '#132138');
    g.addColorStop(1, '#0c1627');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, W, H - y);
    ctx.fillStyle = '#38bdf8';
    ctx.globalAlpha = 0.35;
    ctx.fillRect(0, y, W, 2);
    ctx.globalAlpha = 1;
  }

  drawMiniDomainArrow(ctx, x, y, angle, size = 7) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(0, -size * 0.42);
    ctx.lineTo(0, size * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(-size, 0);
    ctx.lineTo(0, -size * 0.42);
    ctx.lineTo(0, size * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBarMagnet(ctx, { x, y, angle = 0, halfLength = 52, halfHeight = 18, mystery = false, draggable = false }) {
    const showDomains = Boolean(this.activeState().showDomains) && !mystery;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // 暗室底部柔和磁极辉光
    ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
    roundRectPath(ctx, -halfLength + 3, -halfHeight + 6, halfLength * 2, halfHeight * 2, 7);
    ctx.fill();

    if (mystery) {
      ctx.fillStyle = '#475569';
      roundRectPath(ctx, -halfLength, -halfHeight, halfLength * 2, halfHeight * 2, 7);
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, -halfHeight);
      ctx.lineTo(0, halfHeight);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('①', -halfLength * 0.52, 1);
      ctx.fillText('②', halfLength * 0.52, 1);
      ctx.restore();
      return;
    }

    // 左半 S 极（钴蓝）
    const sGrad = ctx.createLinearGradient(0, -halfHeight, 0, halfHeight);
    sGrad.addColorStop(0, '#38bdf8');
    sGrad.addColorStop(1, '#1d4ed8');
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.moveTo(0, -halfHeight);
    ctx.lineTo(-halfLength + 7, -halfHeight);
    ctx.arcTo(-halfLength, -halfHeight, -halfLength, -halfHeight + 7, 7);
    ctx.lineTo(-halfLength, halfHeight - 7);
    ctx.arcTo(-halfLength, halfHeight, -halfLength + 7, halfHeight, 7);
    ctx.lineTo(0, halfHeight);
    ctx.closePath();
    ctx.fill();

    // 右半 N 极（磁铁红）
    const nGrad = ctx.createLinearGradient(0, -halfHeight, 0, halfHeight);
    nGrad.addColorStop(0, '#fb7185');
    nGrad.addColorStop(1, '#be123c');
    ctx.fillStyle = nGrad;
    ctx.beginPath();
    ctx.moveTo(0, -halfHeight);
    ctx.lineTo(halfLength - 7, -halfHeight);
    ctx.arcTo(halfLength, -halfHeight, halfLength, -halfHeight + 7, 7);
    ctx.lineTo(halfLength, halfHeight - 7);
    ctx.arcTo(halfLength, halfHeight, halfLength - 7, halfHeight, 7);
    ctx.lineTo(0, halfHeight);
    ctx.closePath();
    ctx.fill();

    // 金属高光条
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(-halfLength + 5, -halfHeight + 3, halfLength * 2 - 10, 5);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, -halfLength, -halfHeight, halfLength * 2, halfHeight * 2, 7);
    ctx.stroke();

    // 🔬 磁畴微观透视窗（永久磁铁内磁畴整齐沿 S→N 排列）
    if (showDomains) {
      ctx.fillStyle = 'rgba(7, 13, 24, 0.72)';
      roundRectPath(ctx, -halfLength + 6, -halfHeight + 4, halfLength * 2 - 12, halfHeight * 2 - 8, 5);
      ctx.fill();
      const cols = Math.max(4, Math.floor((halfLength * 2 - 20) / 18));
      const rows = halfHeight >= 20 ? 2 : 1;
      for (let r = 0; r < rows; r += 1) {
        const dy = rows === 1 ? 0 : (r === 0 ? -7 : 7);
        for (let c = 0; c < cols; c += 1) {
          const dx = -halfLength + 18 + (c / Math.max(1, cols - 1)) * (halfLength * 2 - 36);
          this.drawMiniDomainArrow(ctx, dx, dy, 0, 6.2);
        }
      }
    }

    const drawPoleLabel = (text, lx) => {
      ctx.save();
      ctx.translate(lx, 0);
      ctx.rotate(-angle);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 1);
      ctx.restore();
    };
    if (!showDomains) {
      drawPoleLabel('S', -halfLength * 0.56);
      drawPoleLabel('N', halfLength * 0.56);
    } else {
      drawPoleLabel('S', -halfLength + 10);
      drawPoleLabel('N', halfLength - 10);
    }

    if (draggable && !showDomains) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawPaperclip(ctx, x, y, angle = 0, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, -9);
    ctx.lineTo(-4, 7);
    ctx.arc(0, 7, 4, Math.PI, 0, true);
    ctx.lineTo(4, -7);
    ctx.arc(0.8, -7, 3.2, 0, Math.PI, true);
    ctx.lineTo(-2.4, 4);
    ctx.stroke();
    ctx.restore();
  }

  drawSpecimen(ctx, id, x, y) {
    ctx.save();
    ctx.translate(x, y);

    switch (id) {
      case 'ironNail':
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-19, -4, 30, 8);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(-23, -10, 6, 20);
        ctx.beginPath();
        ctx.moveTo(11, -4);
        ctx.lineTo(22, 0);
        ctx.lineTo(11, 4);
        ctx.closePath();
        ctx.fill();
        break;
      case 'steelRuler':
        ctx.fillStyle = '#cbd5e1';
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.6;
        roundRectPath(ctx, -26, -9, 52, 18, 3);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#1e293b';
        for (let t = -20; t <= 20; t += 8) {
          ctx.beginPath();
          ctx.moveTo(t, -9);
          ctx.lineTo(t, -2);
          ctx.stroke();
        }
        break;
      case 'nickelCoin':
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('镍', 0, 1);
        break;
      case 'copperCoin':
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#451a03';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('铜', 0, 1);
        break;
      case 'aluminumCan':
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.8;
        roundRectPath(ctx, -18, -12, 36, 24, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Al 铝', 0, 1);
        break;
      case 'woodBlock':
        ctx.fillStyle = '#b45309';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        roundRectPath(ctx, -20, -13, 40, 26, 4);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.35)';
        ctx.beginPath();
        ctx.moveTo(-16, -4);
        ctx.lineTo(16, -4);
        ctx.moveTo(-16, 4);
        ctx.lineTo(16, 4);
        ctx.stroke();
        break;
      case 'plasticCup':
        ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-14, -14);
        ctx.lineTo(14, -14);
        ctx.lineTo(10, 14);
        ctx.lineTo(-10, 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case 'glassBead': {
        const g = ctx.createRadialGradient(-5, -5, 2, 0, 0, 15);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, '#c4b5fd');
        g.addColorStop(1, '#7c3aed');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'paperclip':
      default:
        this.drawPaperclip(ctx, 0, 0, 0.35, 1.45);
        break;
    }

    // 🔬 磁畴视角下，在铁磁性物品上叠加微小磁畴箭头
    if (this.activeState().showDomains && isFerromagnetic(id)) {
      const sources = this.getActiveFieldSources();
      const f = computeMagneticFieldMT(x, y, sources.magnets, { barriers: sources.barriers });
      const dom = computeDomainAlignment(f.bMT, id);
      const angles = computeDomainAngles(this.domainSeeds.slice(0, 3), f.angleRad, dom.alignmentFactor);
      for (let i = 0; i < 3; i += 1) {
        this.drawMiniDomainArrow(ctx, (i - 1) * 11, 0, angles[i], 4.6);
      }
    }

    ctx.restore();
  }

  drawBarrier(ctx, x, yTop, yBot, type, thicknessMm = 4) {
    if (type === 'none') return;
    const h = yBot - yTop;
    const w = type === 'water' ? 56 : clamp(10 + thicknessMm * 3.4, 12, 40);
    const left = x - w / 2;

    ctx.save();
    if (type === 'water') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.fillRect(left + 3, yTop + 16, w - 6, h - 19);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, left, yTop, w, h, 6);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.8)';
      ctx.beginPath();
      const wave = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3.2) * 3;
      ctx.moveTo(left + 4, yTop + 16 + wave);
      ctx.quadraticCurveTo(x, yTop + 12 - wave, left + w - 4, yTop + 16 + wave);
      ctx.stroke();
    } else if (type === 'iron') {
      const g = ctx.createLinearGradient(left, 0, left + w, 0);
      g.addColorStop(0, '#334155');
      g.addColorStop(0.5, '#94a3b8');
      g.addColorStop(1, '#1e293b');
      ctx.fillStyle = g;
      roundRectPath(ctx, left, yTop, w, h, 4);
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      for (const ry of [yTop + 16, yBot - 16]) {
        ctx.beginPath();
        ctx.arc(x, ry, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (computeBarrierTransmission('iron', thicknessMm) <= 0.2) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(left + 4, yTop + 34);
        ctx.lineTo(left + 4, yBot - 34);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else {
      const info = BARRIERS[type] || BARRIERS.paper;
      ctx.fillStyle = info.color;
      roundRectPath(ctx, left, yTop, w, h, 5);
      ctx.fill();
      ctx.strokeStyle = info.stroke;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (type === 'glass') {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(left + 3, yTop + 40);
        ctx.lineTo(left + w - 3, yTop + 18);
        ctx.moveTo(left + 3, yTop + 130);
        ctx.lineTo(left + w - 3, yTop + 108);
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#e2eefc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    const label = type === 'water'
      ? '清水水槽'
      : `${BARRIERS[type]?.shortName || type} (${thicknessMm}mm)`;
    ctx.fillText(label, x, yBot + 18);
    ctx.restore();
  }

  drawMagCar(ctx, x, y, leftPole = 'N') {
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, -46, 12, 92, 22, 8);
    ctx.fill();
    ctx.stroke();

    for (const wx of [-28, 28]) {
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(wx, 36, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(wx, 36, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    const angle = leftPole === 'N' ? Math.PI : 0;
    this.drawBarMagnet(ctx, { x: 0, y: 0, angle, halfLength: 44, halfHeight: 15 });
    ctx.restore();
  }

  drawForceArcs(ctx, x1, x2, y, mode) {
    ctx.save();
    const mid = (x1 + x2) / 2;
    const pulse = this.reducedMotion ? 0.5 : (this.anim.time * 2.6) % 1;
    ctx.strokeStyle = mode === 'repel' ? 'rgba(251, 113, 133, 0.85)' : 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2.4;

    for (let i = 0; i < 3; i += 1) {
      const t = (pulse + i * 0.33) % 1;
      const spread = 12 + t * 24;
      ctx.globalAlpha = 1 - t * 0.85;
      ctx.beginPath();
      if (mode === 'repel') {
        ctx.arc(mid - 4, y, spread, -0.75, 0.75);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mid + 4, y, spread, Math.PI - 0.75, Math.PI + 0.75);
        ctx.stroke();
      } else {
        ctx.moveTo(x1 + 8 + t * (x2 - x1 - 16), y - 10);
        ctx.lineTo(mid, y);
        ctx.lineTo(x1 + 8 + t * (x2 - x1 - 16), y + 10);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawCallout(ctx, callout) {
    ctx.save();
    ctx.font = 'bold 12.5px sans-serif';
    const w = Math.max(140, ctx.measureText(callout.text).width + 26);
    const h = 30;
    const x = clamp(callout.x - w / 2, 10, W - w - 10);
    const y = clamp(callout.y - h / 2, 10, H - h - 10);

    ctx.fillStyle = 'rgba(7, 13, 24, 0.94)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x, y, w, h, 99);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(callout.text, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  // ==================== 11 关专用场景渲染（暗室高对比度） ====================

  renderMaterialsScene(ctx) {
    this.drawBench(ctx, 296);

    for (const spec of this.anim.specimens) {
      const mat = MATERIALS[spec.id];
      const tested = this.lab.testedIds.includes(spec.id);
      const inMag = this.lab.sortedMagnetic.includes(spec.id);
      const inNon = this.lab.sortedNonMagnetic.includes(spec.id);

      ctx.fillStyle = inMag
        ? 'rgba(225, 29, 72, 0.25)'
        : (inNon ? 'rgba(100, 116, 139, 0.26)' : 'rgba(15, 28, 48, 0.85)');
      ctx.strokeStyle = inMag ? '#fb7185' : (inNon ? '#94a3b8' : 'rgba(125, 211, 252, 0.35)');
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, spec.homeX - 38, spec.homeY + 18, 76, 36, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#eaf2ff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mat.name, spec.homeX, spec.homeY + 34);

      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillStyle = inMag ? '#fda4af' : (inNon ? '#cbd5e1' : (tested ? '#38bdf8' : '#7b93b3'));
      ctx.fillText(
        inMag ? '🧲 能吸' : (inNon ? '🚫 不吸' : (tested ? '已测试' : '待测试')),
        spec.homeX,
        spec.homeY + 48,
      );

      this.drawSpecimen(ctx, spec.id, spec.x, spec.y);
    }

    this.drawBarMagnet(ctx, { x: this.anim.barMagX, y: this.anim.barMagY, angle: 0, halfLength: 54, draggable: true });
  }

  renderBarStrengthScene(ctx) {
    this.drawBench(ctx, 316);

    ctx.fillStyle = '#475569';
    ctx.fillRect(313, 30, 14, 78);
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 270, 22, 100, 14, 5);
    ctx.fill();

    this.drawBarMagnet(ctx, { x: 320, y: 128, angle: 0, halfLength: 152, halfHeight: 24 });

    const zones = [
      { id: 'left', x: 195, label: 'A 左端' },
      { id: 'middle', x: 320, label: 'B 正中间' },
      { id: 'right', x: 445, label: 'C 右端' },
    ];

    for (const z of zones) {
      const tested = this.lab.testedZones.includes(z.id);
      const clips = this.lab.zoneResults[z.id] ?? 0;

      ctx.save();
      ctx.strokeStyle = this.anim.activeZone === z.id ? '#fbbf24' : (tested ? '#34d399' : 'rgba(148, 184, 232, 0.45)');
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      roundRectPath(ctx, z.x - 42, 155, 84, 118, 10);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = tested ? 'rgba(16, 185, 129, 0.25)' : 'rgba(15, 28, 48, 0.9)';
      roundRectPath(ctx, z.x - 36, 72, 72, 24, 99);
      ctx.fill();
      ctx.strokeStyle = tested ? '#34d399' : '#64748b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#eaf2ff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(z.label, z.x, 88);

      if (tested) {
        const sway = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3 + z.x) * 0.08;
        for (let i = 0; i < clips; i += 1) {
          const col = (i % 3) - 1;
          const row = Math.floor(i / 3);
          this.drawPaperclip(ctx, z.x + col * 14, 168 + row * 19, sway, 0.95);
        }
        ctx.fillStyle = clips > 0 ? '#fda4af' : '#94a3b8';
        ctx.font = '900 13px sans-serif';
        ctx.fillText(`${clips} 枚`, z.x, 264);
      }
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = '#13233b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, this.anim.trayX - 54, this.anim.trayY - 14, 108, 34, 10);
    ctx.fill();
    ctx.stroke();
    for (let i = -3; i <= 3; i += 1) {
      this.drawPaperclip(ctx, this.anim.trayX + i * 13, this.anim.trayY + 2, 0.4 * i, 0.78);
    }
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('回形针测试盒', this.anim.trayX, this.anim.trayY + 34);
    ctx.restore();
  }

  renderMagCarScene(ctx, level) {
    this.drawBench(ctx, 286);

    ctx.fillStyle = '#334e73';
    ctx.fillRect(36, 280, W - 72, 8);
    for (let tx = 60; tx <= 580; tx += 40) {
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(tx, 280, 2, 10);
    }

    const fx = level.finishX || 500;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, 142);
    ctx.lineTo(fx, 286);
    ctx.stroke();
    ctx.fillStyle = this.lab.carCrossedFinish ? '#10b981' : '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(fx, 144);
    ctx.lineTo(fx + 48, 160);
    ctx.lineTo(fx, 178);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('终点', fx + 8, 165);

    const handAngle = this.lab.handFacingPole === 'N' ? 0 : Math.PI;
    this.drawBarMagnet(ctx, { x: this.lab.handX || 110, y: 235, angle: handAngle, halfLength: 52, draggable: true });
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('手控磁铁（可拖动）', this.lab.handX || 110, 204);

    const handRight = (this.lab.handX || 110) + 52;
    const carLeft = (this.lab.carX || 255) - 46;
    if (carLeft - handRight < 155) {
      const inter = evaluatePoleInteraction(this.lab.handFacingPole, level.carFacingPole || 'N');
      this.drawForceArcs(ctx, handRight, carLeft, 235, inter);
    }

    this.drawMagCar(ctx, this.lab.carX || 255, 235, level.carFacingPole || 'N');
  }

  renderBarrierPassScene(ctx) {
    this.drawBench(ctx, 326);

    const type = this.lab.barrierType || 'paper';
    this.drawBarrier(ctx, 325, 68, 312, type, 3);
    this.drawBarMagnet(ctx, { x: this.anim.passMagX, y: this.anim.passMagY, angle: 0, halfLength: 54, draggable: true });

    const clipX = 468 - this.anim.clipOffset * 104;
    const clipY = 190 + (this.anim.passMagY - 190) * this.anim.clipOffset;
    if (this.anim.clipOffset > 0.35) {
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.anim.passMagX + 54, this.anim.passMagY);
      ctx.lineTo(clipX, clipY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.drawPaperclip(ctx, clipX, clipY, Math.PI / 2 - 0.2 * this.anim.clipOffset, 1.8);

    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(this.anim.clipOffset > 0.5 ? '隔物吸住啦！' : '待测试回形针', clipX, clipY + 34);
  }

  renderFieldExploreScene(ctx) {
    this.drawBarMagnet(ctx, {
      x: this.lab.magnetX ?? 320,
      y: this.lab.magnetY ?? 190,
      angle: this.lab.magnetAngle ?? 0,
      halfLength: 58,
      halfHeight: 20,
      draggable: true,
    });
  }

  renderMysteryScene(ctx) {
    this.drawBarMagnet(ctx, {
      x: this.lab.magnetX ?? 320,
      y: this.lab.magnetY ?? 190,
      angle: 0,
      halfLength: 58,
      halfHeight: 20,
      mystery: !this.solved,
      draggable: true,
    });
  }

  renderCompassDeflectScene(ctx) {
    const cx = 210;
    const cy = 190;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f1c2e';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fb7185';
    ctx.fillText('北 N', 0, -50);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('南 S', 0, 50);
    ctx.fillText('东 E', 50, 0);
    ctx.fillText('西 W', -50, 0);

    ctx.rotate(this.anim.compassAngle);
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(42, 0);
    ctx.lineTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const curDeg = computeCompassDeflectionDeg(this.anim.compassAngle);
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`当前偏转：${curDeg}°（记录最大 ${this.lab.maxDeflectionDeg}°）`, cx, 294);

    this.drawBarMagnet(ctx, {
      x: this.lab.magnetX ?? 545,
      y: this.lab.magnetY ?? 190,
      angle: this.lab.magnetAngle ?? 0,
      halfLength: 52,
      draggable: true,
    });
  }

  renderShieldingScene(ctx) {
    this.drawBench(ctx, 326);
    this.drawBarMagnet(ctx, { x: 145, y: 190, angle: 0, halfLength: 56, halfHeight: 20 });

    const type = this.lab.barrierType || 'plastic';
    const thick = this.lab.thicknessMm ?? 2;
    this.drawBarrier(ctx, 310, 65, 315, type, thick);

    const trans = computeBarrierTransmission(type, thick);
    const pivotX = 468;
    const pivotY = 104;

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pivotX - 30, pivotY);
    ctx.lineTo(pivotX + 30, pivotY);
    ctx.stroke();

    const pullAngle = trans * 1.15;
    const stringLen = 108;
    const bobX = pivotX - Math.sin(pullAngle) * stringLen;
    const bobY = pivotY + Math.cos(pullAngle) * stringLen;

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    this.drawPaperclip(ctx, bobX, bobY, pullAngle, 1.75);

    ctx.fillStyle = trans <= 0.15 ? '#4ade80' : '#fda4af';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      trans <= 0.15 ? '🛡️ 磁场已屏蔽！回形针自然垂落' : `🧲 磁场穿透 ${Math.round(trans * 100)}%，回形针被拉偏`,
      472,
      275,
    );
  }

  renderElectromagnetScene(ctx, st, level) {
    this.drawBench(ctx, 318);
    const em = computeElectromagnetStrength(st);
    const closed = Boolean(st.switchClosed);
    const pol = (st.polarity ?? 1) < 0 ? -1 : 1;

    const bats = st.batteries ?? 1;
    const cellW = 46;
    const totalW = bats * cellW;
    const startX = 164 - totalW / 2;
    const leftTermX = pol === -1 ? startX - 5 : startX;
    const rightTermX = pol === 1 ? startX + totalW : startX + totalW - 4;

    // 导线回路
    ctx.strokeStyle = closed ? '#f97316' : '#475569';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(leftTermX, 124);
    ctx.lineTo(76, 124);
    ctx.lineTo(76, 282);
    ctx.lineTo(118, 282);
    ctx.moveTo(188, 282);
    ctx.lineTo(352, 282);
    ctx.lineTo(352, 162);
    ctx.moveTo(486, 162);
    ctx.lineTo(548, 162);
    ctx.lineTo(548, 66);
    ctx.lineTo(252, 66);
    ctx.lineTo(252, 124);
    ctx.lineTo(rightTermX, 124);
    ctx.stroke();

    if (closed && !this.reducedMotion) {
      const speed = 1.1 + bats * 0.65;
      const offset = ((this.anim.time * speed * pol) % 1 + 1) % 1;
      ctx.fillStyle = '#fde047';
      const wirePts = [
        [76, 140 + offset * 130],
        [200 + offset * 140, 282],
        [548, 152 - offset * 80],
        [520 - offset * 260, 66],
      ];
      for (const [wx, wy] of wirePts) {
        ctx.beginPath();
        ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 1–3 节串联电池组
    for (let i = 0; i < bats; i += 1) {
      const bx = startX + i * cellW;
      const by = 108;
      ctx.fillStyle = '#15803d';
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, bx, by, cellW - 4, 32, 5);
      ctx.fill();
      ctx.stroke();

      const capX = pol === 1 ? bx + cellW - 4 : bx - 5;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(capX, by + 9, 5, 14);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pol === 1 ? '-   +' : '+   -', bx + (cellW - 4) / 2, by + 20);
    }
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`电池组（${bats} 节）`, 164, 157);

    // 刀开关
    ctx.fillStyle = '#1e324f';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, 108, 270, 90, 24, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(122, 282, 5, 0, Math.PI * 2);
    ctx.arc(184, 282, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = closed ? '#34d399' : '#f87171';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(122, 282);
    ctx.lineTo(closed ? 184 : 174, closed ? 282 : 250);
    ctx.stroke();
    ctx.fillStyle = closed ? '#6ee7b7' : '#fca5a5';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(closed ? '开关：闭合' : '开关：断开', 153, 308);

    // 电磁铁主体
    const coilX = 352;
    const coilY = 162;
    const coilW = 134;

    if (em.active) {
      const glow = ctx.createRadialGradient(coilX + coilW / 2, coilY, 16, coilX + coilW / 2, coilY, 96);
      glow.addColorStop(0, `rgba(251, 191, 36, ${Math.min(0.45, 0.16 + em.strengthScore / 240)})`);
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(coilX + coilW / 2, coilY, 96, 0, Math.PI * 2);
      ctx.fill();
    }

    if (st.hasIronCore) {
      const coreGrad = ctx.createLinearGradient(0, coilY - 12, 0, coilY + 12);
      coreGrad.addColorStop(0, '#cbd5e1');
      coreGrad.addColorStop(0.5, '#64748b');
      coreGrad.addColorStop(1, '#334155');
      ctx.fillStyle = coreGrad;
      roundRectPath(ctx, coilX - 24, coilY - 12, coilW + 52, 24, 5);
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.fillRect(coilX - 30, coilY - 19, 9, 38);

      // 🔬 磁畴视角下显示铁芯内部磁畴（断电杂乱 vs 通电瞬间对齐！）
      if (st.showDomains) {
        const alignFactor = em.active ? Math.min(0.96, 0.45 + em.strengthScore / 120) : 0;
        const targetAng = em.northSide === 'left' ? Math.PI : 0;
        const angles = computeDomainAngles(this.domainSeeds.slice(0, 7), targetAng, alignFactor);
        ctx.fillStyle = 'rgba(7, 13, 24, 0.72)';
        roundRectPath(ctx, coilX - 18, coilY - 9, coilW + 40, 18, 4);
        ctx.fill();
        for (let i = 0; i < 7; i += 1) {
          this.drawMiniDomainArrow(ctx, coilX - 4 + i * 24, coilY, angles[i], 6);
        }
      }
    } else {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      roundRectPath(ctx, coilX - 10, coilY - 11, coilW + 20, 22, 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const loops = clamp(Math.round((st.coilTurns ?? 20) / 3.2), 5, 22);
    const stepX = coilW / loops;
    for (let i = 0; i < loops; i += 1) {
      const lx = coilX + i * stepX + stepX * 0.5;
      ctx.strokeStyle = closed ? '#fbbf24' : '#b45309';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(lx, coilY, 4.5, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (em.active) {
      const drawBadge = (label, bx, color) => {
        ctx.fillStyle = color;
        roundRectPath(ctx, bx - 14, coilY - 46, 28, 22, 7);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, bx, coilY - 31);
      };
      if (em.northSide === 'right') {
        drawBadge('S', coilX - 18, '#2563eb');
        drawBadge('N', coilX + coilW + 18, '#e11d48');
      } else {
        drawBadge('N', coilX - 18, '#e11d48');
        drawBadge('S', coilX + coilW + 18, '#2563eb');
      }
    }

    const lifted = em.liftedClips;
    const totalClips = 20;
    const sway = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3.5) * 0.08;
    for (let i = 0; i < lifted; i += 1) {
      const col = (i % 4) - 1.5;
      const row = Math.floor(i / 4);
      const px = coilX + coilW + 16 + col * 11;
      const py = coilY + 26 + row * 17;
      this.drawPaperclip(ctx, px, py, sway, 0.9);
    }

    ctx.fillStyle = '#13233b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, 430, 300, 146, 28, 10);
    ctx.fill();
    ctx.stroke();
    const remain = Math.max(0, totalClips - lifted);
    for (let i = 0; i < remain; i += 1) {
      const px = 446 + (i % 10) * 12;
      const py = 310 + Math.floor(i / 10) * 8;
      this.drawPaperclip(ctx, px, py, 0.8 + i * 0.2, 0.72);
    }

    if (level && level.targetClips) {
      ctx.fillStyle = lifted >= level.targetClips ? '#4ade80' : '#fde68a';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`已吸起 ${lifted} / 目标 ${level.targetClips} 枚回形针`, 503, 348);
    }
  }

  renderEmCarScene(ctx, level) {
    this.drawBench(ctx, 286);
    const em = computeElectromagnetStrength(this.lab);
    const closed = Boolean(this.lab.switchClosed);
    const pol = (this.lab.polarity ?? 1) < 0 ? -1 : 1;

    ctx.fillStyle = '#334e73';
    ctx.fillRect(210, 280, 395, 8);
    const fx = level.finishX || 500;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, 142);
    ctx.lineTo(fx, 286);
    ctx.stroke();
    ctx.fillStyle = this.lab.carCrossedFinish ? '#10b981' : '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(fx, 144);
    ctx.lineTo(fx + 48, 160);
    ctx.lineTo(fx, 178);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('终点', fx + 8, 165);

    ctx.strokeStyle = closed ? '#f97316' : '#475569';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(76, 112);
    ctx.lineTo(54, 112);
    ctx.lineTo(54, 308);
    ctx.lineTo(84, 308);
    ctx.moveTo(156, 308);
    ctx.lineTo(192, 308);
    ctx.lineTo(192, 235);
    ctx.moveTo(166, 112);
    ctx.lineTo(192, 112);
    ctx.lineTo(192, 212);
    ctx.stroke();

    ctx.fillStyle = '#15803d';
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, 76, 94, 90, 34, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(pol === 1 ? 166 : 70, 102, 6, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pol === 1 ? '-  2节电池  +' : '+  2节电池  -', 121, 116);

    ctx.fillStyle = '#64748b';
    roundRectPath(ctx, 74, 223, 142, 24, 5);
    ctx.fill();
    for (let i = 0; i < 12; i += 1) {
      ctx.strokeStyle = closed ? '#fbbf24' : '#b45309';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(90 + i * 9.5, 235, 4, 20, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = '#1e324f';
    roundRectPath(ctx, 78, 296, 82, 22, 6);
    ctx.fill();
    ctx.strokeStyle = closed ? '#34d399' : '#f87171';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(90, 307);
    ctx.lineTo(closed ? 148 : 138, closed ? 307 : 278);
    ctx.stroke();

    if (em.active) {
      const rightPole = em.northSide === 'right' ? 'N' : 'S';
      const leftPole = rightPole === 'N' ? 'S' : 'N';
      const drawB = (txt, bx, col) => {
        ctx.fillStyle = col;
        roundRectPath(ctx, bx - 13, 184, 26, 22, 6);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(txt, bx, 199);
      };
      drawB(leftPole, 86, leftPole === 'N' ? '#e11d48' : '#2563eb');
      drawB(rightPole, 204, rightPole === 'N' ? '#e11d48' : '#2563eb');

      const inter = evaluatePoleInteraction(rightPole, level.carFacingPole || 'S');
      if ((this.lab.carX || 280) - 216 < 185) {
        this.drawForceArcs(ctx, 218, (this.lab.carX || 280) - 46, 235, inter);
      }
    }

    this.drawMagCar(ctx, this.lab.carX || 280, 235, level.carFacingPole || 'S');
  }

  renderEmCraneScene(ctx, level) {
    this.drawBench(ctx, 314);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(28, 44, W - 56, 20);
    ctx.fillStyle = '#0f172a';
    for (let sx = 34; sx < W - 50; sx += 28) {
      ctx.fillRect(sx, 44, 12, 20);
    }
    ctx.fillStyle = '#475569';
    ctx.fillRect(36, 64, 16, 250);
    ctx.fillRect(W - 52, 64, 16, 250);

    ctx.fillStyle = 'rgba(30, 48, 78, 0.9)';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, 112, 318, 108, 26, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2eefc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('钢铁货场（起点）', 166, 335);

    const tx = level.truckX || 485;
    ctx.fillStyle = '#15803d';
    roundRectPath(ctx, tx - 66, 268, 118, 38, 6);
    ctx.fill();
    ctx.fillStyle = '#bbf7d0';
    ctx.fillRect(tx - 60, 274, 106, 24);
    ctx.fillStyle = '#16a34a';
    roundRectPath(ctx, tx + 52, 252, 42, 54, 7);
    ctx.fill();
    ctx.fillStyle = '#bae6fd';
    roundRectPath(ctx, tx + 60, 260, 26, 20, 4);
    ctx.fill();
    for (const wx of [tx - 44, tx + 24, tx + 74]) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(wx, 310, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(wx, 310, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#86efac';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('目标卡车车厢', tx, 344);

    const cx = this.lab.craneX ?? 165;
    const em = computeElectromagnetStrength(this.lab);
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, cx - 28, 36, 56, 32, 7);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, 68);
    ctx.lineTo(cx, 138);
    ctx.stroke();

    if (em.active) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.34)';
      ctx.beginPath();
      ctx.arc(cx, 152, 52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = em.active ? '#d97706' : '#475569';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2;
    roundRectPath(ctx, cx - 44, 136, 88, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(em.active ? `⚡ 通电 (${em.liftedClips}档)` : '🔌 已断电', cx, 154);

    const gx = this.anim.cargoX;
    const gy = this.anim.cargoY;
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, gx - 36, gy - 16, 72, 30, 5);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gx - 28, gy - 6);
    ctx.lineTo(gx + 28, gy - 6);
    ctx.moveTo(gx - 28, gy + 5);
    ctx.lineTo(gx + 28, gy + 5);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('重型钢材', gx, gy + 4);
  }

  // ==================== PRO 新增场景 ①：法拉第电磁感应实验台 ====================

  renderFaradayScene(ctx) {
    this.drawBench(ctx, 322);
    const f = this.faraday;
    const turns = this.sandbox.faradayTurns ?? 50;
    const pol = (this.sandbox.faradayPolarity ?? 1) < 0 ? -1 : 1;
    const coilX = 320;
    const coilY = 234;
    const coilW = 128;
    const coilLeft = coilX - coilW / 2;
    const coilRight = coilX + coilW / 2;

    // 水平精密滑轨
    ctx.fillStyle = 'rgba(30, 48, 78, 0.7)';
    roundRectPath(ctx, 56, coilY + 26, W - 112, 12, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 闭合感应电路铜导线（连接螺线管 -> 左侧白炽灯泡 -> 右侧灵敏电流计）
    const activeGlow = Math.min(1, Math.abs(f.currentMa) / 14);
    ctx.strokeStyle = activeGlow > 0.08 ? '#fbbf24' : '#b45309';
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    // 左侧导线到白炽小灯泡
    ctx.moveTo(coilLeft + 10, coilY - 38);
    ctx.lineTo(coilLeft + 10, 118);
    ctx.lineTo(148, 118);
    // 灯泡顶部连接到右侧电流计
    ctx.moveTo(148, 72);
    ctx.lineTo(445, 72);
    // 电流计右侧接回线圈右端
    ctx.moveTo(525, 118);
    ctx.lineTo(coilRight - 10, 118);
    ctx.lineTo(coilRight - 10, coilY - 38);
    ctx.stroke();

    // 感应电流流动发光电子（按电流正负方向流动，静止时完全静止）
    if (activeGlow > 0.06 && !this.reducedMotion) {
      const p = ((f.electronPhase % 1) + 1) % 1;
      const dots = [
        [165 + p * 265, 72],
        [coilLeft + 10, 124 + (1 - p) * 65],
        [coilRight - 10, 124 + p * 65],
      ];
      ctx.fillStyle = f.currentMa > 0 ? '#4ade80' : '#fb7185';
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 1. 左上角：白炽感应小灯泡
    this.drawIncandescentBulb(ctx, 148, 95, f.bulbGlow);

    // 2. 右上角：经典模拟中心零位灵敏电流计 (Center-Zero Galvanometer)
    this.drawGalvanometer(ctx, 485, 96, f.galvAngle, f.emfMv, f.currentMa);

    // 3. 3D 分层铜螺线管（后半圈 -> 条形磁铁穿过内部 -> 前半圈！）
    const loopCount = turns === 20 ? 7 : (turns === 50 ? 12 : 18);
    const stepX = coilW / loopCount;

    // 线圈半透明绝缘套筒底背
    ctx.fillStyle = 'rgba(15, 28, 48, 0.72)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, coilLeft - 6, coilY - 38, coilW + 12, 76, 12);
    ctx.fill();
    ctx.stroke();

    // 螺线管后半绕组（画在磁铁后面，形成真实穿筒 3D 纵深感）
    for (let i = 0; i < loopCount; i += 1) {
      const lx = coilLeft + (i + 0.5) * stepX;
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = turns === 100 ? 3.2 : 4.2;
      ctx.beginPath();
      ctx.ellipse(lx, coilY, 6, 38, 0, -Math.PI / 2, Math.PI / 2, true);
      ctx.stroke();
    }

    // 4. 可左右拖动穿过线圈的条形磁铁（含可选磁感线预览）
    if (this.sandbox.showField) {
      this.drawFieldLines(ctx, this.getActiveFieldSources());
    }
    this.drawBarMagnet(ctx, {
      x: f.magnetX,
      y: coilY,
      angle: pol > 0 ? 0 : Math.PI,
      halfLength: 54,
      halfHeight: 19,
      draggable: true,
    });

    // 螺线管前半绕组（叠加在磁铁前方！磁铁视觉上真正穿过铜线圈中心）
    for (let i = 0; i < loopCount; i += 1) {
      const lx = coilLeft + (i + 0.5) * stepX;
      const lit = activeGlow > 0.1;
      ctx.strokeStyle = lit ? '#fbbf24' : '#d97706';
      ctx.lineWidth = turns === 100 ? 3.4 : 4.4;
      ctx.beginPath();
      ctx.ellipse(lx, coilY, 6, 38, 0, -Math.PI / 2, Math.PI / 2, false);
      ctx.stroke();
    }

    // 螺线管标牌
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`铜螺线管线圈 (${turns} 匝)`, coilX, coilY + 58);

    // 拖动引导提示
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText('◀ 左右拖动磁铁穿过线圈 ▶', f.magnetX, coilY + 80);
  }

  drawIncandescentBulb(ctx, x, y, brightness) {
    ctx.save();
    ctx.translate(x, y);

    // 发光辉光与光芒射线
    if (brightness > 0.03) {
      const glowR = 26 + brightness * 56;
      const g = ctx.createRadialGradient(0, -6, 4, 0, -6, glowR);
      g.addColorStop(0, `rgba(254, 240, 138, ${0.85 * brightness})`);
      g.addColorStop(0.45, `rgba(251, 191, 36, ${0.42 * brightness})`);
      g.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -6, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(254, 240, 138, ${0.85 * brightness})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i += 1) {
        const ang = (i * Math.PI) / 4;
        const r1 = 26;
        const r2 = 30 + brightness * 20;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r1, -6 + Math.sin(ang) * r1);
        ctx.lineTo(Math.cos(ang) * r2, -6 + Math.sin(ang) * r2);
        ctx.stroke();
      }
    }

    // 玻璃泡壳
    ctx.fillStyle = brightness > 0.05
      ? `rgba(254, 249, 195, ${0.25 + brightness * 0.65})`
      : 'rgba(148, 184, 232, 0.14)';
    ctx.strokeStyle = brightness > 0.2 ? '#fde047' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -6, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 钨丝灯丝
    ctx.strokeStyle = brightness > 0.08 ? '#fef08a' : '#64748b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-7, 14);
    ctx.lineTo(-5, -2);
    ctx.lineTo(-2, -9);
    ctx.lineTo(2, -2);
    ctx.lineTo(5, -9);
    ctx.lineTo(7, 14);
    ctx.stroke();

    // 金属螺口底座
    ctx.fillStyle = '#64748b';
    roundRectPath(ctx, -11, 14, 22, 14, 4);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`感应灯泡 ${Math.round(brightness * 100)}%`, 0, 44);
    ctx.restore();
  }

  drawGalvanometer(ctx, x, y, needleDeg, emfMv, currentMa) {
    ctx.save();
    ctx.translate(x, y);

    // 精密仪表外壳
    ctx.fillStyle = '#0f1c2e';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, -68, -54, 136, 108, 12);
    ctx.fill();
    ctx.stroke();

    // 表盘弧线刻度 (-50 .. 0 .. +50)
    const dialY = 12;
    const dialR = 46;
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.45)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, dialY, dialR, -Math.PI * 0.84, -Math.PI * 0.16);
    ctx.stroke();

    // 负区红弧 / 正区绿弧
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, dialY, dialR, -Math.PI * 0.84, -Math.PI * 0.52);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
    ctx.beginPath();
    ctx.arc(0, dialY, dialR, -Math.PI * 0.48, -Math.PI * 0.16);
    ctx.stroke();

    // 刻度线
    for (let deg = -55; deg <= 55; deg += 11) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const major = deg === 0 || Math.abs(deg) === 55;
      const rIn = dialR - (major ? 9 : 5);
      ctx.strokeStyle = deg === 0 ? '#fbbf24' : '#cbd5e1';
      ctx.lineWidth = major ? 2 : 1.1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(rad) * rIn, dialY + Math.sin(rad) * rIn);
      ctx.lineTo(Math.cos(rad) * dialR, dialY + Math.sin(rad) * dialR);
      ctx.stroke();
    }

    ctx.font = 'bold 10.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fb7185';
    ctx.fillText('-', -42, -16);
    ctx.fillStyle = '#fde68a';
    ctx.fillText('0', 0, -40);
    ctx.fillStyle = '#34d399';
    ctx.fillText('+', 42, -16);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.fillText('G 灵敏电流计', 0, -4);

    // 偏转指针
    const rad = ((clamp(needleDeg, -56, 56) - 90) * Math.PI) / 180;
    ctx.strokeStyle = Math.abs(needleDeg) > 3 ? (needleDeg > 0 ? '#34d399' : '#fb7185') : '#f8fafc';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, dialY);
    ctx.lineTo(Math.cos(rad) * (dialR - 4), dialY + Math.sin(rad) * (dialR - 4));
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(0, dialY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // OLED 数字读数槽
    ctx.fillStyle = '#070d18';
    roundRectPath(ctx, -56, 22, 112, 24, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = Math.abs(emfMv) > 2 ? (emfMv > 0 ? '#34d399' : '#fb7185') : '#7dd3fc';
    ctx.font = 'bold 11px ui-monospace, monospace';
    const sign = currentMa > 0.05 ? '+' : '';
    ctx.fillText(`${sign}${currentMa.toFixed(1)}mA | ${emfMv > 0 ? '+' : ''}${Math.round(emfMv)}mV`, 0, 38);

    ctx.restore();
  }

  // ==================== PRO 新增场景 ②：磁畴微观放大镜 ====================

  renderDomainsScene(ctx) {
    this.drawBench(ctx, 322);
    const magX = this.sandboxExtra.domainMagX;
    const magY = 205;
    const magAngle = this.sandboxExtra.domainMagAngle;
    const matId = this.sandboxExtra.domainMatId;
    const mat = MATERIALS[matId];
    const field = this.computeDomainStageField();
    const dom = computeDomainAlignment(field.bMT, matId);

    // 标尺连线
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(magX + 58, magY);
    ctx.lineTo(385, magY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 左侧可拖动条形磁铁（自带磁畴透视）
    this.drawBarMagnet(ctx, {
      x: magX,
      y: magY,
      angle: magAngle,
      halfLength: 58,
      halfHeight: 24,
      draggable: true,
    });
    const capX = Math.min(magX, 272);
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('永久磁铁（磁畴 96% 整齐）', capX, magY + 46);
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('◀ 拖动磁铁靠近/远离 ▶', capX, magY + 64);

    // 右侧超大显微放大镜（展示铁钉/钢尺/铜币内部 18 个微观磁畴）
    const sx = 480;
    const sy = 205;
    const boxW = 190;
    const boxH = 114;

    // 外磁化辉光
    if (dom.alignmentFactor > 0.2) {
      const glow = ctx.createRadialGradient(sx, sy, 20, sx, sy, 120);
      glow.addColorStop(0, `rgba(56, 189, 248, ${0.28 * dom.alignmentFactor})`);
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, 120, 0, Math.PI * 2);
      ctx.fill();
    }

    // 样本微观截面框
    ctx.fillStyle = '#0b1629';
    ctx.strokeStyle = dom.isMagnetized ? '#34d399' : '#64748b';
    ctx.lineWidth = 2.4;
    roundRectPath(ctx, sx - boxW / 2, sy - boxH / 2, boxW, boxH, 14);
    ctx.fill();
    ctx.stroke();

    // 显微镜标牌头
    ctx.fillStyle = '#13233b';
    roundRectPath(ctx, sx - 86, sy - boxH / 2 - 54, 172, 24, 99);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🔬 ${mat.name} 微观磁畴放大镜`, sx, sy - boxH / 2 - 38);

    if (mat.ferromagnetic) {
      // 平滑更新 18 个磁畴箭头方向
      const targetAngles = computeDomainAngles(this.domainSeeds, field.angleRad, dom.alignmentFactor);
      for (let i = 0; i < this.domainSmoothAngles.length; i += 1) {
        this.domainSmoothAngles[i] = lerpAngle(
          this.domainSmoothAngles[i],
          targetAngles[i],
          this.reducedMotion ? 1 : 0.22,
        );
      }

      // 绘制 6 × 3 磁畴晶格 + 小磁针
      const cols = 6;
      const rows = 3;
      const cellW = (boxW - 24) / cols;
      const cellH = (boxH - 22) / rows;
      let idx = 0;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cx = sx - boxW / 2 + 12 + (c + 0.5) * cellW;
          const cy = sy - boxH / 2 + 11 + (r + 0.5) * cellH;
          ctx.strokeStyle = 'rgba(148, 184, 232, 0.16)';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx - cellW / 2, cy - cellH / 2, cellW, cellH);
          this.drawMiniDomainArrow(ctx, cx, cy, this.domainSmoothAngles[idx++], 10);
        }
      }

      // 磁化明显时在铁钉两端上方显现感应 S/N 极徽章！
      if (dom.isMagnetized) {
        const rightIsN = Math.cos(field.angleRad) >= 0;
        const drawIndPole = (label, px, col) => {
          ctx.fillStyle = col;
          roundRectPath(ctx, px - 28, sy - boxH / 2 - 25, 56, 20, 6);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`感应 ${label}`, px, sy - boxH / 2 - 11);
        };
        drawIndPole(rightIsN ? 'S' : 'N', sx - 58, rightIsN ? '#2563eb' : '#e11d48');
        drawIndPole(rightIsN ? 'N' : 'S', sx + 58, rightIsN ? '#e11d48' : '#2563eb');
      }
    } else {
      // 铜币对照：非铁磁性金属原子晶格（无磁畴箭头）
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 6; c += 1) {
          const cx = sx - 68 + c * 27;
          const cy = sy - 30 + r * 30;
          ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fde68a';
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Cu', cx, cy + 3);
        }
      }
    }

    // 底部磁畴整齐度能量条
    const pct = Math.round(dom.alignmentFactor * 100);
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, sx - 92, sy + boxH / 2 + 14, 184, 14, 7);
    ctx.fill();
    ctx.fillStyle = pct >= 75 ? '#34d399' : (pct >= 25 ? '#fbbf24' : '#64748b');
    roundRectPath(ctx, sx - 92, sy + boxH / 2 + 14, Math.max(8, (184 * pct) / 100), 14, 7);
    ctx.fill();
    ctx.fillStyle = '#e2eefc';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${dom.stateLabel} · ${pct}%`, sx, sy + boxH / 2 + 44);
  }

  renderSandboxScene(ctx) {
    const p = this.sandbox.preset;
    if (p === 'barField') {
      this.drawBarMagnet(ctx, { ...this.sandboxExtra.mag1, halfLength: 54, draggable: true });
      if (this.sandbox.secondMagnet) {
        this.drawBarMagnet(ctx, { ...this.sandboxExtra.mag2, halfLength: 54, draggable: true });
      }
      return;
    }

    if (p === 'faraday') {
      this.renderFaradayScene(ctx);
      return;
    }

    if (p === 'domains') {
      this.renderDomainsScene(ctx);
      return;
    }

    if (p === 'materials') {
      this.drawBench(ctx, 326);
      this.drawBarrier(ctx, 310, 62, 316, this.sandbox.barrierType, this.sandbox.thicknessMm ?? 4);
      this.drawBarMagnet(ctx, { x: this.sandboxExtra.matMagX, y: this.sandboxExtra.matMagY, angle: 0, halfLength: 54, draggable: true });
      this.drawSpecimen(ctx, this.sandboxExtra.matId, this.sandboxExtra.matX, this.sandboxExtra.matY);
      const mat = MATERIALS[this.sandboxExtra.matId];
      ctx.fillStyle = '#e2eefc';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${mat.name}（${mat.ferromagnetic ? '铁磁性' : '非磁性'}）`, this.sandboxExtra.matX, this.sandboxExtra.matY + 34);
      return;
    }

    this.renderElectromagnetScene(ctx, this.sandbox, null);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__magnetLab = new MagnetLabGame();
});
