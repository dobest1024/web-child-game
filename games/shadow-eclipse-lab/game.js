// 日影、月相与日食实验室 (shadow-eclipse-lab) - Pro 暗室天文台工作台 + 四季太阳穹顶 + 本影光线锥 + 实时曲线与探针
import {
  DEFAULT_POLE_HEIGHT_M,
  DEFAULT_OBJECT_HEIGHT_CM,
  DEFAULT_HAND_TO_SCREEN_CM,
  SEASON_PRESETS,
  LATITUDE_PRESETS,
  HYBRID_ECLIPSE_DIST_KM,
  normalizeAngleDeg,
  azimuthToCompass,
  computeSolarShadow,
  computeLampShadow,
  computeLunarPhase,
  computeEclipseState,
  computeLabSnapshot,
  computeSolarPosition,
  computeDailyShadowCurve,
  computeEclipseConeMetrics,
  moonDistScaleToKm,
  moonDistKmToScale,
  sampleShadowConeZone,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import {
  CHAPTERS,
  LEVELS,
  SANDBOX_MODE,
  POE_PROMPTS,
  ASTRONOMY_REFERENCE_CARDS,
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

const STORAGE_KEY = 'lpi:shadow-eclipse-lab';
const W = 640;
const H = 380;

// 太阳天空轨迹几何常量（上北下南，左西右东：6:00 东升在右，18:00 西落在左）
const SOLAR_SKY = {
  eastX: 568,
  westX: 72,
  horizonY: 214,
  arcHeight: 162,
  dialCx: 320,
  dialCy: 298,
  dialRx: 212,
  dialRy: 62,
};

// 3D 四季天球穹顶布局常量
const DOME_VIEW = {
  leftW: 446,
  cx: 228,
  cy: 272,
  radius: 154,
  yawRad: (22 * Math.PI) / 180,
  tiltCx: 541,
  tiltCy: 112,
  tiltR: 42,
};

// 本影/半影光线锥剖面布局常量
const CONE_VIEW = {
  sunX: 44,
  axisY: 186,
  sunR: 58,
  earthX: 556,
  earthR: 42,
  earthSurfaceX: 514, // earthX - earthR
  moonR: 18,
  rulerLeft: 170,
  rulerRight: 478,
  rulerY: 334,
};

// 手影剧场光学滑轨几何常量
const LAMP_BENCH = {
  screenX: 516,
  screenW: 106,
  centerY: 192,
  pxPerCm: 5.8,
  railY: 316,
  minLampX: 66,
};

// 太空双视窗布局常量
const SPACE_VIEW = {
  leftW: 404,
  earthX: 224,
  earthY: 190,
  lunarOrbitR: 108,
  eclipseEarthX: 222,
  eclipseEarthY: 166,
  eclipseBaseOrbitR: 84,
  scopeCx: 520,
  scopeCy: 168,
  scopeR: 86,
};

const BENCH_LABELS = {
  solar: '☀️ 日晷太阳',
  dome: '🌐 四季穹顶',
  cone: '🌘 本影光线锥',
  lamp: '🔦 手影剧场',
  lunar: '🌙 月相观察',
  eclipse: '🌑 日月食台',
};

const PUPPET_LABELS = {
  rabbit: '🐰 小白兔',
  bird: '🦅 展翅鸟',
  dog: '🐶 小旺狗',
};

const SEASON_BY_ID = Object.fromEntries(SEASON_PRESETS.map((s) => [s.id, s]));

// 确定性星空点位（避免每帧重算抖动）
const STARS = Array.from({ length: 82 }, (_, i) => {
  const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  const s3 = Math.sin(i * 419.2 + 71.9) * 43758.5453;
  return {
    x: (s1 - Math.floor(s1)) * W,
    y: (s2 - Math.floor(s2)) * H,
    r: 0.6 + (s3 - Math.floor(s3)) * 1.4,
    phase: (i * 0.9) % (Math.PI * 2),
  };
});

// 月球月海与环形山相对坐标（单位圆内）
const MOON_CRATERS = [
  { x: -0.26, y: -0.22, r: 0.24, alpha: 0.22 },
  { x: 0.22, y: -0.14, r: 0.19, alpha: 0.18 },
  { x: -0.1, y: 0.2, r: 0.16, alpha: 0.15 },
  { x: 0.28, y: 0.26, r: 0.12, alpha: 0.16 },
  { x: -0.34, y: 0.14, r: 0.11, alpha: 0.13 },
  { x: 0.04, y: -0.36, r: 0.13, alpha: 0.14 },
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(rgbA, rgbB, t) {
  const k = clamp(t, 0, 1);
  const r = Math.round(lerp(rgbA[0], rgbB[0], k));
  const g = Math.round(lerp(rgbA[1], rgbB[1], k));
  const b = Math.round(lerp(rgbA[2], rgbB[2], k));
  return `rgb(${r}, ${g}, ${b})`;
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

function formatLatitudeTag(latDeg) {
  const lat = Math.round(Number(latDeg) || 0);
  if (lat === 0) return '0° 赤道';
  return lat > 0 ? `${lat}°N 北纬` : `${Math.abs(lat)}°S 南纬`;
}

function formatWanKm(km) {
  return `${(km / 10000).toFixed(2)} 万km`;
}

class ShadowEclipseLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.lastMissionIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showRays = true;
    this.missionConeOverlay = false;
    this.coneSweepDir = 1;
    this.ghostPinnedLabel = null;

    this.lastEclipseType = 'none';
    this.lastPhaseId = null;
    this.lastChartSignature = '';

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.draggingTarget = null; // 'sun' | 'domeSun' | 'lamp' | 'moon' | 'coneMoon' | null

    this.bindDOM();
    this.initProToolkit();
    this.renderReferenceCards();
    this.renderUnlockedCards();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src = {}) {
    const handToScreen = Number.isFinite(Number(src.handToScreenCm))
      ? Number(src.handToScreenCm)
      : DEFAULT_HAND_TO_SCREEN_CM;
    const lampDist = Number.isFinite(Number(src.lampDistCm)) ? Number(src.lampDistCm) : 30;
    const screenDist = Number.isFinite(Number(src.screenDistCm))
      ? Number(src.screenDistCm)
      : lampDist + handToScreen;
    const distScale = Number.isFinite(Number(src.moonDistScale)) ? Number(src.moonDistScale) : 0.95;
    const distKm = Number.isFinite(Number(src.moonDistKm))
      ? clamp(Math.round(Number(src.moonDistKm)), 355000, 410000)
      : moonDistScaleToKm(distScale);

    return {
      scene: src.scene || 'solar',
      hour: Number.isFinite(Number(src.hour)) ? Number(src.hour) : 12,
      poleHeightM: Number.isFinite(Number(src.poleHeightM)) ? Number(src.poleHeightM) : DEFAULT_POLE_HEIGHT_M,
      seasonId: SEASON_BY_ID[src.seasonId] ? src.seasonId : 'summer',
      latitudeDeg: Number.isFinite(Number(src.latitudeDeg)) ? Number(src.latitudeDeg) : 40,
      lampDistCm: lampDist,
      objectHeightCm: Number.isFinite(Number(src.objectHeightCm)) ? Number(src.objectHeightCm) : DEFAULT_OBJECT_HEIGHT_CM,
      handToScreenCm: handToScreen,
      screenDistCm: screenDist,
      puppetId: src.puppetId || 'rabbit',
      orbitAngleDeg: Number.isFinite(Number(src.orbitAngleDeg)) ? normalizeAngleDeg(src.orbitAngleDeg) : 0,
      moonAngleDeg: Number.isFinite(Number(src.moonAngleDeg)) ? normalizeAngleDeg(src.moonAngleDeg) : 0,
      moonDistScale: distScale,
      moonDistKm: distKm,
      alignmentOffsetDeg: Number.isFinite(Number(src.alignmentOffsetDeg)) ? Number(src.alignmentOffsetDeg) : 0,
      coneTarget: src.coneTarget === 'lunar' ? 'lunar' : 'solar',
      visitedHours: Array.isArray(src.visitedHours) ? [...src.visitedHours] : [],
      visitedEclipses: Array.isArray(src.visitedEclipses) ? [...src.visitedEclipses] : [],
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (this.isSandbox) return this.lab.scene;
    const base = this.currentConfig().scene;
    if (base === 'eclipse' && this.missionConeOverlay) return 'cone';
    return base;
  }

  getActiveSeason() {
    return SEASON_BY_ID[this.lab.seasonId] || SEASON_PRESETS[0];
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
      this.renderUnlockedCards();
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

    this.elTimeMount = document.getElementById('time-controller-mount');
    this.elPredictMount = document.getElementById('predict-gate-mount');
    this.elShadowChartMount = document.getElementById('shadow-chart-mount');
    this.elAltChartMount = document.getElementById('altitude-chart-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');

    this.elRaysToggle = document.getElementById('rays-toggle-btn');
    this.elConeViewToggle = document.getElementById('cone-view-toggle-btn');
    this.elBadge1 = document.getElementById('status-badge-1');
    this.elBadge2 = document.getElementById('status-badge-2');
    this.elBadge3 = document.getElementById('status-badge-3');
    this.elGhostBadge = document.getElementById('ghost-pin-badge');

    // 控件组
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');

    this.elCtrlSeasonDome = document.getElementById('ctrl-season-dome');
    this.elDomeSeasonVal = document.getElementById('dome-season-val');
    this.elDomeLatVal = document.getElementById('dome-lat-val');
    this.elSeasonBtns = document.getElementById('season-buttons');
    this.elLatBtns = document.getElementById('latitude-buttons');
    this.elDomeMetrics = document.getElementById('dome-metrics-line');
    this.elDomePinSeasonBtn = document.getElementById('dome-pin-season-btn');

    this.elCtrlConeZoom = document.getElementById('ctrl-cone-zoom');
    this.elConeKindVal = document.getElementById('cone-kind-val');
    this.elConeTargetBtns = document.getElementById('cone-target-buttons');
    this.elConeDistVal = document.getElementById('cone-dist-val');
    this.elConeDistSlider = document.getElementById('cone-dist-slider');
    this.elConeDistDec = document.getElementById('cone-dist-dec');
    this.elConeDistInc = document.getElementById('cone-dist-inc');
    this.elConeDistPresets = document.getElementById('cone-dist-presets');
    this.elConeMetrics = document.getElementById('cone-metrics-line');

    this.elCtrlSunHour = document.getElementById('ctrl-sun-hour');
    this.elSunHourVal = document.getElementById('sun-hour-val');
    this.elSunHourSlider = document.getElementById('sun-hour-slider');
    this.elSunHourDec = document.getElementById('sun-hour-dec');
    this.elSunHourInc = document.getElementById('sun-hour-inc');

    this.elCtrlPoleHeight = document.getElementById('ctrl-pole-height');
    this.elPoleHeightVal = document.getElementById('pole-height-val');
    this.elPoleHeightSlider = document.getElementById('pole-height-slider');
    this.elPoleHeightDec = document.getElementById('pole-height-dec');
    this.elPoleHeightInc = document.getElementById('pole-height-inc');

    this.elCtrlLampDist = document.getElementById('ctrl-lamp-dist');
    this.elLampDistVal = document.getElementById('lamp-dist-val');
    this.elLampDistSlider = document.getElementById('lamp-dist-slider');
    this.elLampDistDec = document.getElementById('lamp-dist-dec');
    this.elLampDistInc = document.getElementById('lamp-dist-inc');
    this.elLampMetrics = document.getElementById('lamp-metrics-line');

    this.elCtrlPuppetSandbox = document.getElementById('ctrl-puppet-sandbox');
    this.elPuppetVal = document.getElementById('puppet-val');
    this.elPuppetBtns = document.getElementById('puppet-buttons');
    this.elHandScreenSlider = document.getElementById('hand-screen-slider');
    this.elHandScreenVal = document.getElementById('hand-screen-val');

    this.elCtrlMoonOrbit = document.getElementById('ctrl-moon-orbit');
    this.elMoonOrbitVal = document.getElementById('moon-orbit-val');
    this.elMoonOrbitSlider = document.getElementById('moon-orbit-slider');
    this.elMoonOrbitDec = document.getElementById('moon-orbit-dec');
    this.elMoonOrbitInc = document.getElementById('moon-orbit-inc');

    this.elCtrlMoonDist = document.getElementById('ctrl-moon-dist');
    this.elMoonDistVal = document.getElementById('moon-dist-val');
    this.elMoonDistSlider = document.getElementById('moon-dist-slider');
    this.elMoonDistDec = document.getElementById('moon-dist-dec');
    this.elMoonDistInc = document.getElementById('moon-dist-inc');

    this.elCtrlAlignment = document.getElementById('ctrl-alignment-offset');
    this.elAlignmentVal = document.getElementById('alignment-offset-val');
    this.elAlignmentSlider = document.getElementById('alignment-offset-slider');
    this.elAlignmentDec = document.getElementById('alignment-dec');
    this.elAlignmentInc = document.getElementById('alignment-inc');

    this.elCtrlChecklist = document.getElementById('ctrl-eclipse-checklist');
    this.elChkSolar = document.getElementById('chk-solar-eclipse');
    this.elChkLunar = document.getElementById('chk-lunar-eclipse');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleK = [1, 2, 3, 4].map((i) => document.getElementById(`tele-k-${i}`));
    this.elTeleV = [1, 2, 3, 4].map((i) => document.getElementById(`tele-v-${i}`));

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

    // Tab 2 & Tab 3 DOM
    this.elDataSeasonTag = document.getElementById('data-season-tag');
    this.elProbeSummaryLine = document.getElementById('probe-summary-line');
    this.elReturnMissionBtn = document.getElementById('return-mission-btn');
    this.elLaunchDomeBtn = document.getElementById('launch-dome-btn');
    this.elLaunchConeBtn = document.getElementById('launch-cone-btn');
    this.elAstroRefList = document.getElementById('astro-ref-list');
    this.elUnlockedCountVal = document.getElementById('unlocked-count-val');
    this.elUnlockedCardsList = document.getElementById('unlocked-cards-list');

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  initProToolkit() {
    // 1. Dark Observatory Workbench + 3-Tab Right Rail
    this.workbench = initLabWorkbench({
      theme: 'dark',
      labCode: 'AST-01',
      discipline: '天文学与日地月系统',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        defaultTab: 'control',
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        labels: {
          control: '🎛️ 天文操控',
          data: '📊 日影曲线与记录',
          guide: '📖 四季穹顶与本影锥',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updateLiveCharts(true);
            this.shadowChart?.render();
            this.altChart?.render();
          } else if (tabId === 'guide') {
            this.renderUnlockedCards();
          }
        },
      },
    });

    // 2. TimeController（暂停/继续 · 倍速 · 单步 · 定格对照曲线 · 天文测角探针）
    this.timeCtrl = createTimeController(this.elTimeMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      paused: true,
      stepDt: 0.25,
      allowSnapshot: true,
      snapshotLabel: '定格对照曲线',
      allowProbeToggle: true,
      probeLabel: '天文测角探针',
      keyboardShortcuts: true,
      spaceKey: true,
      onChange: () => {
        this.syncProbeButtonIcon();
      },
      onStep: () => {
        sound.playClick();
        this.stepSimulation();
        this.syncProbeButtonIcon();
      },
      onSnapshot: (active) => {
        sound.playClick();
        this.handleSnapshotToggle(active);
        this.syncProbeButtonIcon();
      },
      onProbeToggle: (active) => {
        sound.playClick();
        this.probe?.setEnabled(active);
        this.syncProbeButtonIcon();
        if (active) {
          this.probe?.refresh();
        } else if (this.elProbeSummaryLine) {
          this.elProbeSummaryLine.textContent = '点击画布下方「🔭 天文测角探针」拖动，可实时测量太阳高度/方位角、影长比或本影/半影光照百分比！';
        }
      },
    });
    this.syncProbeButtonIcon();

    // 3. Draggable Astronomical Azimuth / Shadow-Cone Probe (style: 'protractor')
    this.probe = createCanvasProbe(this.canvas, {
      label: '天文测角探针',
      unit: '°',
      style: 'protractor',
      icon: '🔭',
      enabled: false,
      defaultPos: { nx: 0.56, ny: 0.48 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    // 4. Non-Blocking POE PredictGate
    this.predictGate = createPredictGate(this.elPredictMount, {
      prompt: POE_PROMPTS[1].prompt,
      options: POE_PROMPTS[1].options,
      correctId: POE_PROMPTS[1].correctId,
      explain: POE_PROMPTS[1].explain,
      onLock: () => sound.playClick(),
    });

    // 5. Dual LiveCharts (时间 06:00–18:00 vs 日晷影长 cm + 太阳高度角 °)
    this.shadowChart = createLiveChart(this.elShadowChartMount, {
      title: '日晷影长全天曲线 (06:00–18:00)',
      xLabel: '时刻',
      xUnit: 'h',
      yLabel: '日晷影长',
      yUnit: 'cm',
      xRange: [6, 18],
      yRange: [0, 420],
      height: 158,
      theme: 'dark',
      series: [
        { id: 'shadow', label: '日晷影长', color: '#38bdf8' },
        { id: 'now', label: '当前时刻', color: '#fb7185' },
      ],
      onClear: () => {
        this.ghostPinnedLabel = null;
        this.timeCtrl?.setSnapshotActive(false);
        this.elGhostBadge.hidden = true;
        this.updateLiveCharts(true);
      },
    });

    this.altChart = createLiveChart(this.elAltChartMount, {
      title: '太阳高度角全天弧线 (06:00–18:00)',
      xLabel: '时刻',
      xUnit: 'h',
      yLabel: '太阳高度角',
      yUnit: '°',
      xRange: [6, 18],
      yRange: [0, 90],
      height: 136,
      theme: 'dark',
      series: [
        { id: 'altitude', label: '太阳高度角', color: '#34d399' },
        { id: 'now', label: '当前时刻', color: '#fbbf24' },
      ],
      onClear: () => {
        this.updateLiveCharts(true);
      },
    });

    // 6. DataNotebook (天文观测记录本 + A/B 对比 + 实验报告)
    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '📓 天文观测数据记录本',
      labTitle: '日影、月相与日食实验室 (AST-01)',
      columns: [
        { key: 'sceneSeason', label: '场景/节气' },
        { key: 'latTime', label: '纬度/时刻' },
        { key: 'altPhase', label: '高度/月龄' },
        { key: 'shadowEclipse', label: '影长/食分' },
        { key: 'phenomenon', label: '天文现象' },
      ],
      onRecord: () => {
        sound.playClick();
        const row = this.captureNotebookRow();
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

    const recordBtn = this.notebook?.element?.querySelector('.lk-nb-btn.primary');
    if (recordBtn) {
      recordBtn.textContent = '＋ 记录本组天文数据';
    }
  }

  syncProbeButtonIcon() {
    if (!this.timeCtrl?.element) return;
    const btns = this.timeCtrl.element.querySelectorAll('.lk-tb-btn');
    const probeBtn = btns[btns.length - 1];
    if (!probeBtn || !probeBtn.textContent.includes('天文测角探针')) return;
    const active = this.timeCtrl.getState().probeActive;
    probeBtn.textContent = active ? '🔭 天文测角探针：开' : '🔭 天文测角探针';
  }

  handleSnapshotToggle(active) {
    if (active) {
      const label = this.getCurrentCurveLabel();
      this.updateLiveCharts(true);
      const pinned = this.shadowChart?.pinGhost('shadow', `${label}(对照)`);
      this.altChart?.pinGhost('altitude', `${label}(对照)`);
      if (pinned) {
        this.ghostPinnedLabel = label;
        this.elGhostBadge.textContent = `📌 已定格：${label}`;
        this.elGhostBadge.hidden = false;
        this.setFeedback(`📌 已将「${label}」曲线定格为琥珀色虚线参考！切换夏至/冬至或纬度，前往「📊 日影曲线与记录」即可同图对比！`, 'ok');
      } else {
        this.timeCtrl?.setSnapshotActive(false);
      }
    } else {
      this.ghostPinnedLabel = null;
      this.shadowChart?.clearGhost();
      this.altChart?.clearGhost();
      this.elGhostBadge.hidden = true;
    }
  }

  getCurrentCurveLabel() {
    const scene = this.activeScene();
    if (scene === 'dome') {
      const season = this.getActiveSeason();
      const latShort = this.lab.latitudeDeg === 0
        ? '0°赤道'
        : this.lab.latitudeDeg > 0
          ? `${this.lab.latitudeDeg}°N`
          : `${Math.abs(this.lab.latitudeDeg)}°S`;
      return `${season.name} ${latShort}`;
    }
    return `日晷 ${Math.round(this.lab.poleHeightM * 100)}cm杆`;
  }

  updateLiveCharts(force = false) {
    if (!this.shadowChart || !this.altChart) return;
    const scene = this.activeScene();
    const gnomonCm = Math.round(this.lab.poleHeightM * 100);
    const season = this.getActiveSeason();
    const useDomeModel = scene === 'dome';

    const sig = `${useDomeModel ? 'dome' : 'solar'}|${this.lab.latitudeDeg}|${season.declinationDeg}|${gnomonCm}|${this.lab.hour.toFixed(2)}`;
    if (!force && sig === this.lastChartSignature) return;
    this.lastChartSignature = sig;

    const shadowPts = [];
    const altPts = [];
    let nowShadow = null;
    let nowAlt = 0;

    if (useDomeModel) {
      const curve = computeDailyShadowCurve(this.lab.latitudeDeg, season.declinationDeg, gnomonCm, 0.5);
      for (const pt of curve.points) {
        altPts.push({ x: pt.hour, y: Math.max(0, pt.altitudeDeg) });
        if (pt.chartShadowCm !== null) {
          shadowPts.push({ x: pt.hour, y: pt.chartShadowCm });
        }
      }
      const posNow = computeSolarPosition(this.lab.hour, this.lab.latitudeDeg, season.declinationDeg);
      nowAlt = Math.max(0, posNow.altitudeDeg);
      if (posNow.isAboveHorizon) {
        nowShadow = posNow.isZenith
          ? 0
          : Math.min(gnomonCm * 5, gnomonCm / Math.tan((Math.max(posNow.altitudeDeg, 1.0) * Math.PI) / 180));
      }
      if (this.elDataSeasonTag) {
        this.elDataSeasonTag.textContent = `${formatLatitudeTag(this.lab.latitudeDeg)} · ${season.shortName}`;
      }
    } else {
      for (let h = 6; h <= 18.001; h += 0.5) {
        const cleanH = Math.round(h * 100) / 100;
        const s = computeSolarShadow({ hour: cleanH, poleHeightM: this.lab.poleHeightM });
        altPts.push({ x: cleanH, y: s.altDeg });
        if (cleanH >= 6.5 && cleanH <= 17.5) {
          shadowPts.push({ x: cleanH, y: Math.min(400, Math.round(s.shadowLengthM * 1000) / 10) });
        }
      }
      const cur = computeSolarShadow({ hour: this.lab.hour, poleHeightM: this.lab.poleHeightM });
      nowAlt = cur.altDeg;
      nowShadow = Math.min(400, Math.round(cur.shadowLengthM * 1000) / 10);
      if (this.elDataSeasonTag) {
        this.elDataSeasonTag.textContent = `中纬标准日晷 · 立杆 ${gnomonCm} cm`;
      }
    }

    this.shadowChart.setSeriesData('shadow', shadowPts);
    this.shadowChart.setSeriesData('now', nowShadow !== null ? [{ x: this.lab.hour, y: nowShadow }] : []);
    this.altChart.setSeriesData('altitude', altPts);
    this.altChart.setSeriesData('now', [{ x: this.lab.hour, y: nowAlt }]);
  }

  captureNotebookRow() {
    const scene = this.activeScene();
    const snap = computeLabSnapshot(this.lab, scene);

    if (scene === 'dome') {
      const season = this.getActiveSeason();
      const pos = computeSolarPosition(this.lab.hour, this.lab.latitudeDeg, season.declinationDeg);
      const gnomonCm = Math.round(this.lab.poleHeightM * 100);
      const shadowCm = !pos.isAboveHorizon
        ? '日落无影'
        : pos.isZenith
          ? '0.0 cm'
          : `${(gnomonCm / Math.tan((Math.max(pos.altitudeDeg, 1.0) * Math.PI) / 180)).toFixed(1)} cm`;
      return {
        sceneSeason: `穹顶·${season.name}`,
        latTime: `${this.lab.latitudeDeg}° / ${pos.timeText}`,
        altPhase: `高${pos.altitudeDeg.toFixed(1)}° 方位${pos.azimuthDeg.toFixed(0)}°`,
        shadowEclipse: shadowCm,
        phenomenon: `影朝${pos.shadowDirection} · 昼${pos.dayLengthHours.toFixed(1)}h`,
      };
    }

    if (scene === 'cone') {
      const cone = computeEclipseConeMetrics(this.lab.moonDistKm);
      if (this.lab.coneTarget === 'lunar') {
        return {
          sceneSeason: '月食本影锥',
          latTime: formatWanKm(cone.moonDistKm),
          altPhase: `地影长 138.4万km`,
          shadowEclipse: `本影半径 ${cone.earthUmbraRadiusAtMoonKm.toFixed(0)} km`,
          phenomenon: '月全食（红月亮）',
        };
      }
      return {
        sceneSeason: '日食本影锥',
        latTime: formatWanKm(cone.moonDistKm),
        altPhase: `视比 ${cone.apparentRatio.toFixed(2)}×`,
        shadowEclipse: cone.umbraReachesEarth
          ? `本影 ${cone.umbraRadiusKm.toFixed(1)} km`
          : `悬空 ${(cone.umbraShortfallKm / 10000).toFixed(2)} 万km`,
        phenomenon: cone.umbraReachesEarth ? '🌑 日全食' : '💍 日环食',
      };
    }

    if (scene === 'solar') {
      return {
        sceneSeason: '日晷观察',
        latTime: `${snap.solar.timeText} (${snap.solar.periodLabel})`,
        altPhase: `高${snap.solar.altDeg.toFixed(1)}° 方位${snap.solar.sunAzimuthDeg.toFixed(0)}°`,
        shadowEclipse: snap.solar.isHorizon ? '极长' : `${(snap.solar.shadowLengthM * 100).toFixed(1)} cm`,
        phenomenon: `太阳${snap.solar.sunDirection}→影${snap.solar.shadowDirection}`,
      };
    }

    if (scene === 'lamp') {
      return {
        sceneSeason: '手影光学',
        latTime: `灯距 ${snap.lamp.lampDistCm} cm`,
        altPhase: `放大 ${snap.lamp.magnification.toFixed(2)}×`,
        shadowEclipse: `影高 ${snap.lamp.shadowHeightCm.toFixed(1)} cm`,
        phenomenon: `${PUPPET_LABELS[this.lab.puppetId] || '小兔'} 相似三角形`,
      };
    }

    if (scene === 'lunar') {
      return {
        sceneSeason: '月相观察',
        latTime: `轨道角 ${Math.round(snap.lunar.angleDeg)}°`,
        altPhase: `${snap.lunar.lunarDay}`,
        shadowEclipse: `亮面 ${snap.lunar.illuminationPct}%`,
        phenomenon: snap.lunar.name,
      };
    }

    const cone = computeEclipseConeMetrics(moonDistScaleToKm(this.lab.moonDistScale));
    return {
      sceneSeason: '日月食台',
      latTime: `角${Math.round(snap.eclipse.moonAngleDeg)}° 倾${snap.eclipse.alignmentOffsetDeg}°`,
      altPhase: formatWanKm(cone.moonDistKm),
      shadowEclipse: `遮挡 ${snap.eclipse.coveragePct}%`,
      phenomenon: snap.eclipse.name,
    };
  }

  buildNotebookSummary(rows) {
    if (!rows.length) {
      return '请先在实验台上调节太阳时刻、节气纬度或地月距离，点击「＋ 记录本组天文数据」后再生成报告。';
    }
    const pinned = rows.find((r) => r._pinned);
    const pinNote = pinned
      ? `已将「${pinned.sceneSeason} · ${pinned.latTime}」设为对照 A 组（${pinned.shadowEclipse}，${pinned.phenomenon}），可清晰对比其他记录组的变化趋势。`
      : '提示：在记录表中点击 📌 可将任意一组设为对照 A 组，便于夏至 vs 冬至或近地点 vs 远地点定量对比。';
    return `共采集 ${rows.length} 组天文光影观测记录。${pinNote}`;
  }

  renderReferenceCards() {
    if (!this.elAstroRefList) return;
    this.elAstroRefList.innerHTML = '';
    for (const card of ASTRONOMY_REFERENCE_CARDS) {
      const div = document.createElement('div');
      div.className = 'ref-item';
      div.innerHTML = `<div class="ref-item-head">${card.icon} ${card.title}</div>`
        + `<div class="ref-item-formula">${card.formula}</div>`
        + `<div class="ref-item-desc">${card.desc}</div>`;
      this.elAstroRefList.appendChild(div);
    }
  }

  renderUnlockedCards() {
    if (!this.elUnlockedCardsList || !this.elUnlockedCountVal) return;
    const unlocked = LEVELS.filter((lv) => (this.progress[lv.id] || 0) > 0);
    this.elUnlockedCountVal.textContent = `${unlocked.length} / ${LEVELS.length}`;
    this.elUnlockedCardsList.innerHTML = '';
    if (unlocked.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'unlocked-empty';
      empty.textContent = '通关任意关卡后，对应的天文科学原理档案将自动收藏在这里！';
      this.elUnlockedCardsList.appendChild(empty);
      return;
    }
    for (const lv of unlocked) {
      const item = document.createElement('div');
      item.className = 'ref-item';
      item.innerHTML = `<div class="ref-item-head">第${lv.id}关 · ${lv.scienceCard.title}</div>`
        + `<div class="ref-item-formula">${lv.scienceCard.formula}</div>`
        + `<div class="ref-item-desc">${lv.scienceCard.body}</div>`;
      this.elUnlockedCardsList.appendChild(item);
    }
  }

  updatePredictGateForCurrentContext() {
    if (!this.predictGate) return;
    const promptKey = this.isSandbox ? `sandbox_${this.lab.scene}` : LEVELS[this.levelIdx].id;
    const q = POE_PROMPTS[promptKey] || POE_PROMPTS[1];
    this.predictGate.setQuestion(q);
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.classList.toggle('active', muted);
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.elRaysToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleRays();
    });

    // 日月食场景 ↔ 本影锥剖面一键切换
    this.elConeViewToggle.addEventListener('click', () => {
      sound.playClick();
      if (this.isSandbox) {
        this.lab.scene = this.lab.scene === 'cone' ? 'eclipse' : 'cone';
        if (this.lab.scene === 'cone') {
          this.lab.moonDistKm = moonDistScaleToKm(this.lab.moonDistScale);
        }
        this.updatePredictGateForCurrentContext();
      } else {
        this.missionConeOverlay = !this.missionConeOverlay;
        if (this.missionConeOverlay) {
          this.lab.moonDistKm = moonDistScaleToKm(this.lab.moonDistScale);
          this.lab.coneTarget = this.lab.moonAngleDeg > 90 && this.lab.moonAngleDeg < 270 ? 'lunar' : 'solar';
        }
      }
      this.syncControlsVisibility();
      this.syncUI();
    });

    // 沙盒切换 6 大天文实验台
    this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.scene = btn.dataset.bench;
        if (this.lab.scene === 'cone') {
          this.lab.moonDistKm = moonDistScaleToKm(this.lab.moonDistScale);
        }
        this.timeCtrl?.setPaused(true);
        this.updatePredictGateForCurrentContext();
        this.syncControlsVisibility();
        this.syncUI();
      });
    });

    // Pro ① 四季穹顶：节气 & 纬度切换 + 一键定格对照
    this.elSeasonBtns.querySelectorAll('[data-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.seasonId = btn.dataset.season;
        this.syncUI();
      });
    });

    this.elLatBtns.querySelectorAll('[data-lat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        const prevLat = this.lab.latitudeDeg;
        this.lab.latitudeDeg = Number(btn.dataset.lat);
        if (this.isSandbox && this.lab.scene === 'dome' && prevLat >= 0 && this.lab.latitudeDeg < 0) {
          this.predictGate?.reveal('flip_south');
        }
        this.syncUI();
      });
    });

    this.elDomePinSeasonBtn.addEventListener('click', () => {
      sound.playClick();
      this.timeCtrl?.setSnapshotActive(true);
      this.handleSnapshotToggle(true);
    });

    // Pro ② 本影锥剖面：日食/月食切换 & 地月距离刻度尺
    this.elConeTargetBtns.querySelectorAll('[data-cone-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.coneTarget = btn.dataset.coneTarget;
        this.syncUI();
      });
    });

    this.elConeDistSlider.addEventListener('input', () => {
      this.timeCtrl?.setPaused(true);
      this.setConeDistKm(Number(this.elConeDistSlider.value), true);
    });
    this.elConeDistDec.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setConeDistKm(this.lab.moonDistKm - 5000, true);
    });
    this.elConeDistInc.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setConeDistKm(this.lab.moonDistKm + 5000, true);
    });
    this.elConeDistPresets.querySelectorAll('[data-dist-km]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.timeCtrl?.setPaused(true);
        this.setConeDistKm(Number(btn.dataset.distKm), true);
      });
    });

    // Tab 3 进阶实验台快捷入口
    this.elLaunchDomeBtn.addEventListener('click', () => {
      sound.playClick();
      this.openProBench('dome', { seasonId: 'summer', latitudeDeg: 40, hour: 12, poleHeightM: 1.0 });
    });
    this.elLaunchConeBtn.addEventListener('click', () => {
      sound.playClick();
      this.openProBench('cone', { coneTarget: 'solar', moonDistKm: 405000, moonAngleDeg: 0, alignmentOffsetDeg: 0 });
    });
    this.elReturnMissionBtn.addEventListener('click', () => {
      sound.playClick();
      this.workbench?.setTab('control');
      this.loadLevel(this.lastMissionIdx, false);
    });

    document.querySelectorAll('[data-quick-dome]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        const [seasonId, latStr] = btn.dataset.quickDome.split(':');
        this.openProBench('dome', { seasonId, latitudeDeg: Number(latStr), hour: 12, poleHeightM: 1.0 });
      });
    });

    document.querySelectorAll('[data-quick-cone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        const [coneTarget, kmStr] = btn.dataset.quickCone.split(':');
        this.openProBench('cone', { coneTarget, moonDistKm: Number(kmStr), moonAngleDeg: coneTarget === 'lunar' ? 180 : 0, alignmentOffsetDeg: 0 });
      });
    });

    // 太阳时刻滑块 & 步进
    this.elSunHourSlider.addEventListener('input', () => {
      this.timeCtrl?.setPaused(true);
      this.setSolarHour(Number(this.elSunHourSlider.value), true);
    });
    this.elSunHourDec.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setSolarHour(this.lab.hour - 0.5, true);
    });
    this.elSunHourInc.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setSolarHour(this.lab.hour + 0.5, true);
    });

    // 木杆高度（沙盒）
    this.elPoleHeightSlider.addEventListener('input', () => {
      this.lab.poleHeightM = clamp(Number(this.elPoleHeightSlider.value), 0.6, 2.0);
      this.syncUI();
    });
    this.elPoleHeightDec.addEventListener('click', () => {
      sound.playClick();
      this.lab.poleHeightM = clamp(Math.round((this.lab.poleHeightM - 0.2) * 10) / 10, 0.6, 2.0);
      this.syncUI();
    });
    this.elPoleHeightInc.addEventListener('click', () => {
      sound.playClick();
      this.lab.poleHeightM = clamp(Math.round((this.lab.poleHeightM + 0.2) * 10) / 10, 0.6, 2.0);
      this.syncUI();
    });

    // 手电筒距离
    this.elLampDistSlider.addEventListener('input', () => {
      this.setLampDist(Number(this.elLampDistSlider.value), true);
    });
    this.elLampDistDec.addEventListener('click', () => {
      this.setLampDist(this.lab.lampDistCm - 2, true);
    });
    this.elLampDistInc.addEventListener('click', () => {
      this.setLampDist(this.lab.lampDistCm + 2, true);
    });

    // 手影造型与幕布距离（沙盒）
    this.elPuppetBtns.querySelectorAll('[data-puppet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.puppetId = btn.dataset.puppet;
        this.syncUI();
      });
    });
    this.elHandScreenSlider.addEventListener('input', () => {
      this.lab.handToScreenCm = clamp(Number(this.elHandScreenSlider.value), 15, 45);
      this.lab.screenDistCm = this.lab.lampDistCm + this.lab.handToScreenCm;
      this.syncUI();
    });

    // 月球公转角
    this.elMoonOrbitSlider.addEventListener('input', () => {
      this.timeCtrl?.setPaused(true);
      this.setMoonOrbit(Number(this.elMoonOrbitSlider.value), true);
    });
    this.elMoonOrbitDec.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setMoonOrbit(this.getActiveMoonAngle() - 15, true);
    });
    this.elMoonOrbitInc.addEventListener('click', () => {
      this.timeCtrl?.setPaused(true);
      this.setMoonOrbit(this.getActiveMoonAngle() + 15, true);
    });

    // 月地距离
    this.elMoonDistSlider.addEventListener('input', () => {
      this.setMoonDistScale(Number(this.elMoonDistSlider.value), true);
    });
    this.elMoonDistDec.addEventListener('click', () => {
      this.setMoonDistScale(this.lab.moonDistScale - 0.03, true);
    });
    this.elMoonDistInc.addEventListener('click', () => {
      this.setMoonDistScale(this.lab.moonDistScale + 0.03, true);
    });

    // 轨道倾角对齐
    this.elAlignmentSlider.addEventListener('input', () => {
      this.setAlignmentOffset(Number(this.elAlignmentSlider.value), true);
    });
    this.elAlignmentDec.addEventListener('click', () => {
      this.setAlignmentOffset(this.lab.alignmentOffsetDeg - 1, true);
    });
    this.elAlignmentInc.addEventListener('click', () => {
      this.setAlignmentOffset(this.lab.alignmentOffsetDeg + 1, true);
    });

    // 操作按钮
    this.elSubmitBtn.addEventListener('click', () => this.handleVerify());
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

    // 画布直接拖拽交互
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
    window.addEventListener('pointerup', () => this.onCanvasPointerUp());
    window.addEventListener('pointercancel', () => this.onCanvasPointerUp());

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  openProBench(sceneId, overrides = {}) {
    if (!this.isSandbox) {
      this.lastMissionIdx = this.levelIdx;
      this.enterSandbox(false);
    }
    this.lab = this.cloneState({ ...this.lab, scene: sceneId, ...overrides });
    if (sceneId === 'cone') {
      this.lab.moonDistScale = moonDistKmToScale(this.lab.moonDistKm);
    }
    this.timeCtrl?.setPaused(true);
    this.workbench?.setTab('control');
    this.updatePredictGateForCurrentContext();
    this.syncControlsVisibility();
    this.syncUI();
    if (sceneId === 'dome') {
      this.setFeedback('🌐 已打开「23.5° 四季太阳轨迹穹顶」！切换夏至/春秋分/冬至与纬度，还可点击 📌 定格曲线对比！', 'ok');
    } else if (sceneId === 'cone') {
      this.setFeedback('🌘 已打开「本影/半影光线锥缩放仪」！拖动地月距离滑块，或打开「🔭 天文测角探针」实测本影/半影光照！', 'ok');
    }
  }

  getActiveMoonAngle() {
    return this.activeScene() === 'eclipse' ? this.lab.moonAngleDeg : this.lab.orbitAngleDeg;
  }

  toggleRays() {
    this.showRays = !this.showRays;
    this.elRaysToggle.classList.toggle('active', this.showRays);
    this.elRaysToggle.setAttribute('aria-pressed', String(this.showRays));
    this.elRaysToggle.textContent = `✨ 光线与几何引导：${this.showRays ? '开' : '关'}`;
  }

  setSolarHour(hour, withSound = false) {
    const h = clamp(Math.round(Number(hour) * 4) / 4, 6, 18);
    this.lab.hour = h;
    if (!this.lab.visitedHours.includes(h)) {
      this.lab.visitedHours.push(h);
    }
    const solar = computeSolarShadow({ hour: h, poleHeightM: this.lab.poleHeightM });
    if (withSound) sound.playSunDialChime(solar.altDeg);
    this.syncUI();
  }

  setConeDistKm(km, withSound = false) {
    const prevReaches = computeEclipseConeMetrics(this.lab.moonDistKm).umbraReachesEarth;
    const clamped = clamp(Math.round(Number(km) / 1000) * 1000, 355000, 410000);
    this.lab.moonDistKm = clamped;
    this.lab.moonDistScale = moonDistKmToScale(clamped);
    const nextMetrics = computeEclipseConeMetrics(clamped);
    if (this.isSandbox && this.lab.scene === 'cone' && prevReaches && !nextMetrics.umbraReachesEarth) {
      this.predictGate?.reveal('shortfall');
    }
    if (withSound) {
      if (prevReaches !== nextMetrics.umbraReachesEarth) {
        sound.playEclipseChord(nextMetrics.umbraReachesEarth ? 'totalSolar' : 'annularSolar');
      } else {
        sound.playOrbitalHum((clamped - 355000) / 200);
      }
    }
    this.syncUI();
  }

  setLampDist(distCm, withSound = false) {
    const d = clamp(Math.round(Number(distCm)), 10, 44);
    this.lab.lampDistCm = d;
    this.lab.screenDistCm = d + this.lab.handToScreenCm;
    const lamp = computeLampShadow(this.lab);
    if (withSound) sound.playLampClick(lamp.magnification);
    this.syncUI();
  }

  setMoonOrbit(deg, withSound = false) {
    const angle = Math.round(normalizeAngleDeg(deg));
    if (this.activeScene() === 'eclipse') {
      this.lab.moonAngleDeg = angle;
      this.recordEclipseDiscovery(withSound);
    } else {
      this.lab.orbitAngleDeg = angle;
      const phase = computeLunarPhase(angle);
      if (withSound) sound.playOrbitalHum(angle);
      this.lastPhaseId = phase.phaseId;
    }
    this.syncUI();
  }

  setMoonDistScale(scale, withSound = false) {
    const s = clamp(Math.round(Number(scale) * 100) / 100, 0.86, 1.16);
    this.lab.moonDistScale = s;
    this.lab.moonDistKm = moonDistScaleToKm(s);
    this.recordEclipseDiscovery(withSound);
    this.syncUI();
  }

  setAlignmentOffset(offsetDeg, withSound = false) {
    const off = clamp(Math.round(Number(offsetDeg)), -15, 15);
    this.lab.alignmentOffsetDeg = off;
    this.recordEclipseDiscovery(withSound);
    this.syncUI();
  }

  recordEclipseDiscovery(withSound = false) {
    const ec = computeEclipseState(this.lab);
    if (ec.type !== 'none' && !this.lab.visitedEclipses.includes(ec.type)) {
      this.lab.visitedEclipses.push(ec.type);
    }
    if (withSound) {
      if (ec.type !== 'none' && ec.type !== this.lastEclipseType) {
        sound.playEclipseChord(ec.type);
      } else {
        sound.playOrbitalHum(this.lab.moonAngleDeg);
      }
    }
    this.lastEclipseType = ec.type;
  }

  stepSimulation() {
    const scene = this.activeScene();
    if (scene === 'solar' || scene === 'dome') {
      const next = this.lab.hour + 0.5 > 18 ? 6 : this.lab.hour + 0.5;
      this.setSolarHour(next, false);
    } else if (scene === 'lamp') {
      const next = this.lab.lampDistCm - 2 < 10 ? 44 : this.lab.lampDistCm - 2;
      this.setLampDist(next, false);
    } else if (scene === 'lunar' || scene === 'eclipse') {
      this.setMoonOrbit(this.getActiveMoonAngle() + 15, false);
    } else if (scene === 'cone') {
      const next = this.lab.moonDistKm + 5000 > 410000 ? 355000 : this.lab.moonDistKm + 5000;
      this.setConeDistKm(next, false);
    }
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  onCanvasPointerDown(e) {
    const pt = this.getCanvasPoint(e);
    const scene = this.activeScene();
    const cfg = this.currentConfig();
    const controls = cfg.controls || [];

    if (scene === 'solar' && (this.isSandbox || controls.includes('sunHour'))) {
      if (pt.y <= SOLAR_SKY.horizonY + 26) {
        this.draggingTarget = 'sun';
        this.timeCtrl?.setPaused(true);
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragSunTo(pt.x);
      }
      return;
    }

    if (scene === 'dome') {
      if (pt.x <= DOME_VIEW.leftW) {
        this.draggingTarget = 'domeSun';
        this.timeCtrl?.setPaused(true);
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragDomeSunTo(pt.x, pt.y);
      }
      return;
    }

    if (scene === 'cone' && this.lab.coneTarget === 'solar') {
      if (pt.x > 160 && pt.x < 500) {
        this.draggingTarget = 'coneMoon';
        this.timeCtrl?.setPaused(true);
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragConeMoonTo(pt.x);
      }
      return;
    }

    if (scene === 'lamp' && (this.isSandbox || controls.includes('lampDist'))) {
      if (pt.x < LAMP_BENCH.screenX - 24) {
        this.draggingTarget = 'lamp';
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragLampTo(pt.x);
      }
      return;
    }

    if ((scene === 'lunar' || scene === 'eclipse') && (this.isSandbox || controls.includes('moonOrbit'))) {
      if (pt.x <= SPACE_VIEW.leftW) {
        this.draggingTarget = 'moon';
        this.timeCtrl?.setPaused(true);
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragMoonTo(pt.x, pt.y, scene);
      }
    }
  }

  onCanvasPointerMove(e) {
    if (!this.draggingTarget) return;
    const pt = this.getCanvasPoint(e);
    if (this.draggingTarget === 'sun') {
      this.dragSunTo(pt.x);
    } else if (this.draggingTarget === 'domeSun') {
      this.dragDomeSunTo(pt.x, pt.y);
    } else if (this.draggingTarget === 'coneMoon') {
      this.dragConeMoonTo(pt.x);
    } else if (this.draggingTarget === 'lamp') {
      this.dragLampTo(pt.x);
    } else if (this.draggingTarget === 'moon') {
      this.dragMoonTo(pt.x, pt.y, this.activeScene());
    }
  }

  onCanvasPointerUp() {
    if (!this.draggingTarget) return;
    this.draggingTarget = null;
    this.canvas.classList.remove('dragging');
  }

  dragSunTo(x) {
    const progress = clamp((SOLAR_SKY.eastX - x) / (SOLAR_SKY.eastX - SOLAR_SKY.westX), 0, 1);
    const hour = 6 + progress * 12;
    this.setSolarHour(hour, true);
  }

  dragDomeSunTo(x, y) {
    // 查找活跃节气轨迹弧上离鼠标点最近的小时时刻 (6..18)
    const season = this.getActiveSeason();
    let bestHour = this.lab.hour;
    let bestDist = Infinity;
    for (let h = 6; h <= 18.001; h += 0.25) {
      const pos = computeSolarPosition(h, this.lab.latitudeDeg, season.declinationDeg);
      const pt = this.projectDomeENU(pos.east, pos.north, Math.max(0, pos.up));
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestDist) {
        bestDist = d;
        bestHour = h;
      }
    }
    this.setSolarHour(bestHour, true);
  }

  dragConeMoonTo(x) {
    // 反向映射画布水平位置到 355,000..410,000 km（越靠右离地球越近！）
    const mxAtHybrid = 368.1;
    const km = HYBRID_ECLIPSE_DIST_KM - ((x - mxAtHybrid) / 1.25) * 1000;
    this.setConeDistKm(km, true);
  }

  dragLampTo(x) {
    const handX = LAMP_BENCH.screenX - this.lab.handToScreenCm * LAMP_BENCH.pxPerCm;
    const distCm = (handX - x) / LAMP_BENCH.pxPerCm;
    this.setLampDist(distCm, true);
  }

  dragMoonTo(x, y, scene) {
    const cx = scene === 'eclipse' ? SPACE_VIEW.eclipseEarthX : SPACE_VIEW.earthX;
    const cy = scene === 'eclipse' ? SPACE_VIEW.eclipseEarthY : SPACE_VIEW.earthY;
    const rad = Math.atan2(y - cy, -(x - cx));
    const deg = normalizeAngleDeg((rad * 180) / Math.PI);
    this.setMoonOrbit(deg, true);
  }

  onKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
      if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        this.handleVerify();
      }
      return;
    }

    const scene = this.activeScene();
    const cfg = this.currentConfig();
    const controls = cfg.controls || [];

    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      sound.playClick();
      this.toggleRays();
      return;
    }
    if (e.key === 'h' || e.key === 'H') {
      if (!this.isSandbox) {
        e.preventDefault();
        this.handleHint();
      }
      return;
    }
    if (e.key === 'Enter' && !this.isSandbox) {
      e.preventDefault();
      this.handleVerify();
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if ((scene === 'solar' || scene === 'dome') && (this.isSandbox || controls.includes('sunHour'))) {
        e.preventDefault();
        this.timeCtrl?.setPaused(true);
        this.setSolarHour(this.lab.hour + dir * 0.5, true);
      } else if (scene === 'cone') {
        e.preventDefault();
        this.timeCtrl?.setPaused(true);
        this.setConeDistKm(this.lab.moonDistKm + dir * 5000, true);
      } else if (scene === 'lamp' && (this.isSandbox || controls.includes('lampDist'))) {
        e.preventDefault();
        this.setLampDist(this.lab.lampDistCm + dir * 2, true);
      } else if ((scene === 'lunar' || scene === 'eclipse') && (this.isSandbox || controls.includes('moonOrbit'))) {
        e.preventDefault();
        this.timeCtrl?.setPaused(true);
        this.setMoonOrbit(this.getActiveMoonAngle() + dir * 10, true);
      } else if (scene === 'eclipse' && controls.includes('moonDist')) {
        e.preventDefault();
        this.setMoonDistScale(this.lab.moonDistScale + dir * 0.02, true);
      }
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      if (scene === 'eclipse' && (this.isSandbox || controls.includes('alignmentOffset'))) {
        e.preventDefault();
        this.setAlignmentOffset(this.lab.alignmentOffsetDeg + dir, true);
      }
    }
  }

  loadLevel(idx, announce = true) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    this.lastMissionIdx = this.levelIdx;
    const level = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.missionConeOverlay = false;
    this.timeCtrl?.setPaused(true);

    this.lab = this.cloneState(level.initialState);
    this.lastEclipseType = computeEclipseState(this.lab).type;
    this.lastPhaseId = computeLunarPhase(this.lab.orbitAngleDeg).phaseId;

    this.elQuestion.textContent = level.question;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.remove('sandbox');
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');
    this.elReturnMissionBtn.hidden = true;

    this.updatePredictGateForCurrentContext();
    this.setFeedback('动手拖动天文舞台里的天体或调节右侧控制台，观察实时光影变化再验证吧！', '');
    this.renderNavigation();
    this.renderChoices(level);
    this.syncControlsVisibility();
    this.syncUI();

    if (announce && level.id === CHAPTERS[level.chapter - 1].range[0]) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  enterSandbox(announce = true) {
    this.isSandbox = true;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.missionConeOverlay = false;
    this.timeCtrl?.setPaused(true);

    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.lastEclipseType = computeEclipseState(this.lab).type;

    this.elQuestion.textContent = SANDBOX_MODE.question;
    this.elLevelTag.textContent = '🧪 自由实验台';
    this.elLevelTag.classList.add('sandbox');
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');
    this.elReturnMissionBtn.hidden = false;

    this.updatePredictGateForCurrentContext();
    this.setFeedback('自由探索模式！点上方一键奇观预设，或切换四季太阳穹顶、本影光线锥、月相与日月食实验台！', 'ok');
    this.renderNavigation();
    this.syncControlsVisibility();
    this.syncUI();

    if (announce) sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    sound.playClick();
    this.lab = this.cloneState({ ...this.lab, ...preset.state });
    if (this.lab.scene === 'cone' && preset.state.moonDistKm) {
      this.lab.moonDistScale = moonDistKmToScale(preset.state.moonDistKm);
    }
    this.timeCtrl?.setPaused(!preset.autoPlay);
    this.lastEclipseType = computeEclipseState(this.lab).type;
    if (this.lab.scene === 'eclipse' && this.lastEclipseType !== 'none') {
      sound.playEclipseChord(this.lastEclipseType);
    }
    this.updatePredictGateForCurrentContext();
    this.syncControlsVisibility();
    this.syncUI();
    this.setFeedback(`🧪 预设「${preset.label}」：${preset.tip}`, 'ok');
  }

  renderNavigation() {
    const totalEarned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${totalEarned} / ${LEVELS.length * 3}`;

    const currentChap = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;
    this.elChapterStrip.innerHTML = '';

    for (const chap of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${currentChap === chap.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', chap.color);
      btn.textContent = `${chap.icon} ${chap.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(true);
    });
    this.elChapterStrip.appendChild(sbBtn);

    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const pBtn = document.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'sandbox-preset-btn';
        pBtn.textContent = preset.label;
        pBtn.addEventListener('click', () => this.applySandboxPreset(preset));
        this.elLevelStrip.appendChild(pBtn);
      }
      return;
    }

    const chapLevels = LEVELS.filter((lv) => lv.chapter === currentChap);
    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      const starText = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      pill.innerHTML = `<span class="lv-num">第${lv.id}关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${starText}</span>`;
      pill.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  renderChoices(level) {
    this.elChoiceList.innerHTML = '';
    if (!level || !Array.isArray(level.choices)) return;
    for (const choice of level.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `choice-btn${this.lab.selectedChoice === choice.id ? ' active' : ''}`;
      btn.dataset.choiceId = choice.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === choice.id));
      btn.innerHTML = `<span class="choice-tag">${choice.label}</span><span>${choice.text}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.selectedChoice = choice.id;
        this.syncChoiceButtons();
      });
      this.elChoiceList.appendChild(btn);
    }
  }

  syncChoiceButtons() {
    this.elChoiceList.querySelectorAll('.choice-btn').forEach((btn) => {
      const active = btn.dataset.choiceId === this.lab.selectedChoice;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  syncControlsVisibility() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const baseMissionScene = this.isSandbox ? this.lab.scene : cfg.scene;
    const controls = cfg.controls || [];

    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    this.elSandboxTele.hidden = false; // 全场景常驻暗室 OLED 精密遥测仪

    // 日月食场景 & 本影锥剖面切换按钮
    const showConeToggle = baseMissionScene === 'eclipse' || scene === 'cone';
    this.elConeViewToggle.hidden = !showConeToggle;
    this.elConeViewToggle.classList.toggle('active', scene === 'cone');
    this.elConeViewToggle.setAttribute('aria-pressed', String(scene === 'cone'));
    this.elConeViewToggle.textContent = scene === 'cone' ? '🌌 返回三球沙盘' : '🌘 本影锥剖面';

    this.elCtrlSeasonDome.hidden = scene !== 'dome';
    this.elCtrlConeZoom.hidden = scene !== 'cone';

    this.elCtrlSunHour.hidden = !((scene === 'solar' || scene === 'dome') && (this.isSandbox || controls.includes('sunHour')));
    this.elCtrlPoleHeight.hidden = !(this.isSandbox && (scene === 'solar' || scene === 'dome'));

    this.elCtrlLampDist.hidden = !(scene === 'lamp' && (this.isSandbox || controls.includes('lampDist')));
    this.elCtrlPuppetSandbox.hidden = !(this.isSandbox && scene === 'lamp');

    this.elCtrlMoonOrbit.hidden = !((scene === 'lunar' || scene === 'eclipse') && (this.isSandbox || controls.includes('moonOrbit')));
    this.elCtrlMoonDist.hidden = !(scene === 'eclipse' && (this.isSandbox || controls.includes('moonDist')));
    this.elCtrlAlignment.hidden = !(scene === 'eclipse' && (this.isSandbox || controls.includes('alignmentOffset')));

    this.elCtrlChecklist.hidden = !(!this.isSandbox && cfg.goal && cfg.goal.requireVisitedSolar && cfg.goal.requireVisitedLunar);
    this.elCtrlChoice.hidden = !(!this.isSandbox && Array.isArray(cfg.choices) && cfg.choices.length > 0);
  }

  syncUI() {
    const scene = this.activeScene();
    const snap = computeLabSnapshot(this.lab, scene === 'dome' ? 'solar' : (scene === 'cone' ? 'eclipse' : scene));

    // 沙盒场景按钮状态
    if (this.isSandbox) {
      this.elSandboxBenchVal.textContent = BENCH_LABELS[scene] || scene;
      this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bench === scene);
      });
    }

    // 同步四季太阳穹顶控件
    const season = this.getActiveSeason();
    const domePos = computeSolarPosition(this.lab.hour, this.lab.latitudeDeg, season.declinationDeg);
    const domeCurve = computeDailyShadowCurve(this.lab.latitudeDeg, season.declinationDeg, Math.round(this.lab.poleHeightM * 100));
    this.elDomeSeasonVal.textContent = `${season.icon} ${season.id === 'spring' ? '春秋分 (0°)' : season.shortName}`;
    this.elDomeLatVal.textContent = formatLatitudeTag(this.lab.latitudeDeg);
    this.elSeasonBtns.querySelectorAll('[data-season]').forEach((btn) => {
      const btnId = btn.dataset.season;
      const active = btnId === this.lab.seasonId || (btnId === 'spring' && this.lab.seasonId === 'autumn');
      btn.classList.toggle('active', active);
    });
    this.elLatBtns.querySelectorAll('[data-lat]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.lat) === this.lab.latitudeDeg);
    });
    const minShText = domeCurve.minShadowCm === null ? '极夜无影' : `${domeCurve.minShadowCm.toFixed(1)} cm`;
    this.elDomeMetrics.textContent = `正午高度 ${domeCurve.noonAltitudeDeg.toFixed(1)}° · 昼长 ${domeCurve.dayLengthHours.toFixed(1)}h · 正午影 ${minShText} (${domeCurve.noonShadowDirection})`;

    // 同步本影锥剖面控件
    const cone = computeEclipseConeMetrics(this.lab.moonDistKm);
    this.elConeTargetBtns.querySelectorAll('[data-cone-target]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coneTarget === this.lab.coneTarget);
    });
    this.elConeDistSlider.value = String(this.lab.moonDistKm);
    this.elConeDistVal.textContent = formatWanKm(cone.moonDistKm);
    this.elConeDistPresets.querySelectorAll('[data-dist-km]').forEach((btn) => {
      btn.classList.toggle('active', Math.abs(Number(btn.dataset.distKm) - cone.moonDistKm) <= 1500);
    });
    if (this.lab.coneTarget === 'lunar') {
      this.elConeKindVal.textContent = '🩸 地球大本影（月全食）';
      this.elConeMetrics.textContent = `地影长 138.4万km · 月轨处地球本影半径 ${cone.earthUmbraRadiusAtMoonKm.toFixed(0)} km (远超月球 1737 km)`;
    } else if (cone.umbraReachesEarth) {
      this.elConeKindVal.textContent = '🌑 日全食（本影触地）';
      this.elConeMetrics.textContent = `本影长 ${(cone.umbraLengthKm / 10000).toFixed(2)}万km · 地表本影半径 ${cone.umbraRadiusKm.toFixed(1)} km · 半影 ${cone.penumbraRadiusKm.toFixed(0)} km · 视比 ${cone.apparentRatio.toFixed(2)}×`;
    } else {
      this.elConeKindVal.textContent = '💍 日环食（尖端悬空）';
      this.elConeMetrics.textContent = `本影长 ${(cone.umbraLengthKm / 10000).toFixed(2)}万km · 尖端悬空 ${(cone.umbraShortfallKm / 10000).toFixed(2)}万km · 伪本影 ${cone.antumbraRadiusKm.toFixed(1)} km · 视比 ${cone.apparentRatio.toFixed(2)}×`;
    }

    // 同步各滑块与读数
    this.elSunHourSlider.value = String(this.lab.hour);
    if (scene === 'dome') {
      this.elSunHourVal.textContent = `${domePos.timeText} · 高${Math.max(0, domePos.altitudeDeg).toFixed(1)}°`;
    } else {
      this.elSunHourVal.textContent = `${snap.solar.timeText} · ${snap.solar.periodLabel}`;
    }

    this.elPoleHeightSlider.value = String(this.lab.poleHeightM);
    this.elPoleHeightVal.textContent = `${Math.round(this.lab.poleHeightM * 100)} cm (${this.lab.poleHeightM.toFixed(1)} m)`;

    this.elLampDistSlider.value = String(this.lab.lampDistCm);
    this.elLampDistVal.textContent = `${this.lab.lampDistCm} cm`;
    this.elLampMetrics.textContent = `小兔物高 ${snap.lamp.objectHeightCm} cm · 放大 ${snap.lamp.magnification.toFixed(2)} 倍 · 幕布影高 ${snap.lamp.shadowHeightCm.toFixed(1)} cm`;

    this.elPuppetVal.textContent = PUPPET_LABELS[this.lab.puppetId] || PUPPET_LABELS.rabbit;
    this.elPuppetBtns.querySelectorAll('[data-puppet]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.puppet === this.lab.puppetId);
    });
    this.elHandScreenSlider.value = String(this.lab.handToScreenCm);
    this.elHandScreenVal.textContent = `${this.lab.handToScreenCm} cm`;

    const activeMoonAngle = this.getActiveMoonAngle();
    this.elMoonOrbitSlider.value = String(Math.round(activeMoonAngle));
    if (scene === 'eclipse') {
      this.elMoonOrbitVal.textContent = `${Math.round(activeMoonAngle)}° · ${snap.eclipse.alignmentOrder}`;
    } else {
      this.elMoonOrbitVal.textContent = `${Math.round(activeMoonAngle)}° · ${snap.lunar.shortName}`;
    }

    this.elMoonDistSlider.value = String(this.lab.moonDistScale);
    const liveDistKm = moonDistScaleToKm(this.lab.moonDistScale);
    if (this.lab.moonDistScale < 0.97) {
      this.elMoonDistVal.textContent = `近地点侧 (${formatWanKm(liveDistKm)})`;
    } else if (this.lab.moonDistScale > 1.03) {
      this.elMoonDistVal.textContent = `远地点侧 (${formatWanKm(liveDistKm)})`;
    } else {
      this.elMoonDistVal.textContent = `标准距 (${formatWanKm(liveDistKm)})`;
    }

    this.elAlignmentSlider.value = String(this.lab.alignmentOffsetDeg);
    const sign = this.lab.alignmentOffsetDeg > 0 ? '+' : '';
    this.elAlignmentVal.textContent = this.lab.alignmentOffsetDeg === 0
      ? '🎯 精准共面 (0°)'
      : `倾角偏移 ${sign}${this.lab.alignmentOffsetDeg}°`;

    // 终极关观察打卡条
    if (!this.elCtrlChecklist.hidden) {
      const sawSolar = this.lab.visitedEclipses.some((t) => t === 'totalSolar' || t === 'annularSolar' || t === 'partialSolar');
      const sawLunar = this.lab.visitedEclipses.includes('totalLunar');
      this.elChkSolar.textContent = sawSolar ? '✅ 已观察到日食奇观' : '⏳ 尚未观察到日食';
      this.elChkSolar.classList.toggle('done', sawSolar);
      this.elChkLunar.textContent = sawLunar ? '✅ 已观察到红月亮月全食' : '⏳ 尚未观察到红月亮月全食';
      this.elChkLunar.classList.toggle('done', sawLunar);
    }

    // 顶部状态徽章 + OLED 遥测仪 + LiveCharts + 探针刷新
    this.updateStatusBadges(scene, snap, domePos, cone);
    this.updateTelemetry(scene, snap, domePos, cone);
    this.updateLiveCharts(false);
    this.syncProbeButtonIcon();
    if (this.probe?.isEnabled()) {
      this.probe.refresh();
    }
  }

  updateStatusBadges(scene, snap, domePos, cone) {
    this.elBadge1.className = 'status-pill';
    this.elBadge2.className = 'status-pill';
    this.elBadge3.className = 'status-pill';

    if (scene === 'dome') {
      const gnomonCm = Math.round(this.lab.poleHeightM * 100);
      const shCm = !domePos.isAboveHorizon
        ? '日落无影'
        : domePos.isZenith
          ? '0.0 cm'
          : `${(gnomonCm / Math.tan((Math.max(domePos.altitudeDeg, 1.0) * Math.PI) / 180)).toFixed(1)} cm`;
      this.elBadge1.classList.add('state-solar');
      this.elBadge2.classList.add('state-info');
      this.elBadge3.classList.add('state-accent');
      this.elBadge1.textContent = `☀️ 高度 ${Math.max(0, domePos.altitudeDeg).toFixed(1)}°`;
      this.elBadge2.textContent = `📏 影长 ${shCm}`;
      this.elBadge3.textContent = `🧭 影朝${domePos.shadowDirection}`;
    } else if (scene === 'cone') {
      this.elBadge1.classList.add(this.lab.coneTarget === 'lunar' ? 'state-blood' : 'state-eclipse');
      this.elBadge2.classList.add('state-info');
      this.elBadge3.classList.add('state-solar');
      if (this.lab.coneTarget === 'lunar') {
        this.elBadge1.textContent = '🩸 月全食地球本影';
        this.elBadge2.textContent = `📏 本影半径 ${cone.earthUmbraRadiusAtMoonKm.toFixed(0)} km`;
        this.elBadge3.textContent = `📐 月距 ${formatWanKm(cone.moonDistKm)}`;
      } else {
        this.elBadge1.textContent = cone.umbraReachesEarth ? '🌑 本影触地 · 日全食' : '💍 尖端悬空 · 日环食';
        this.elBadge2.textContent = cone.umbraReachesEarth
          ? `⚫ 本影半径 ${cone.umbraRadiusKm.toFixed(1)} km`
          : `📐 悬空 ${(cone.umbraShortfallKm / 10000).toFixed(2)} 万km`;
        this.elBadge3.textContent = `🌘 半影 ${cone.penumbraRadiusKm.toFixed(0)} km`;
      }
    } else if (scene === 'solar') {
      this.elBadge1.classList.add('state-solar');
      this.elBadge2.classList.add('state-info');
      this.elBadge3.classList.add('state-accent');
      this.elBadge1.textContent = `☀️ 高度角 ${snap.solar.altDeg.toFixed(1)}°`;
      this.elBadge2.textContent = snap.solar.isHorizon ? '📏 影长 极长' : `📏 影长 ${(snap.solar.shadowLengthM * 100).toFixed(1)} cm`;
      this.elBadge3.textContent = `🧭 太阳${snap.solar.sunDirection} → 影朝${snap.solar.shadowDirection}`;
    } else if (scene === 'lamp') {
      const cfg = this.currentConfig();
      const inTarget = cfg.targetShadowRange
        && snap.lamp.shadowHeightCm >= cfg.targetShadowRange[0]
        && snap.lamp.shadowHeightCm <= cfg.targetShadowRange[1];
      this.elBadge1.classList.add('state-solar');
      this.elBadge2.classList.add(inTarget ? 'state-ok' : 'state-info');
      this.elBadge3.classList.add('state-accent');
      this.elBadge1.textContent = `🔦 距手影 ${snap.lamp.lampDistCm} cm`;
      this.elBadge2.textContent = `🐰 影高 ${snap.lamp.shadowHeightCm.toFixed(1)} cm`;
      this.elBadge3.textContent = `🔍 放大 ${snap.lamp.magnification.toFixed(2)}×`;
    } else if (scene === 'lunar') {
      this.elBadge1.classList.add('state-eclipse');
      this.elBadge2.classList.add('state-info');
      this.elBadge3.classList.add('state-accent');
      this.elBadge1.textContent = `🌙 ${snap.lunar.name}`;
      this.elBadge2.textContent = `✨ 亮面 ${snap.lunar.illuminationPct}%`;
      this.elBadge3.textContent = `📅 ${snap.lunar.lunarDay}`;
    } else {
      const ec = snap.eclipse;
      const badgeClass = ec.type === 'totalLunar'
        ? 'state-blood'
        : ec.type !== 'none'
          ? 'state-eclipse'
          : 'state-info';
      this.elBadge1.classList.add(badgeClass);
      this.elBadge2.classList.add('state-accent');
      this.elBadge3.classList.add('state-solar');
      this.elBadge1.textContent = ec.badge;
      this.elBadge2.textContent = `🪐 ${ec.alignmentOrder}`;
      this.elBadge3.textContent = ec.type === 'none'
        ? `📐 倾角 ${ec.alignmentOffsetDeg >= 0 ? '+' : ''}${ec.alignmentOffsetDeg}°`
        : `🔭 遮挡度 ${ec.coveragePct}%`;
    }
  }

  updateTelemetry(scene, snap, domePos, cone) {
    let entries;
    if (scene === 'dome') {
      const season = this.getActiveSeason();
      const gnomonCm = Math.round(this.lab.poleHeightM * 100);
      const shText = !domePos.isAboveHorizon
        ? '日落无影'
        : domePos.isZenith
          ? '0.0 cm (天顶)'
          : `${(gnomonCm / Math.tan((Math.max(domePos.altitudeDeg, 1.0) * Math.PI) / 180)).toFixed(1)} cm`;
      entries = [
        ['☀️ 太阳高度角', `${Math.max(0, domePos.altitudeDeg).toFixed(1)}°`],
        ['🧭 太阳方位角', `${domePos.azimuthDeg.toFixed(1)}° (${domePos.sunDirection})`],
        ['📏 日晷影长', shText],
        ['🌐 纬度 / 节气', `${formatLatitudeTag(this.lab.latitudeDeg).split(' ')[0]} · ${season.name}`],
      ];
    } else if (scene === 'cone') {
      entries = this.lab.coneTarget === 'lunar'
        ? [
            ['🌑 地球本影半径', `${cone.earthUmbraRadiusAtMoonKm.toFixed(0)} km`],
            ['🌘 地球半影半径', `${cone.earthPenumbraRadiusAtMoonKm.toFixed(0)} km`],
            ['📏 地月距离', formatWanKm(cone.moonDistKm)],
            ['🩸 天象类型', '月全食 · 红月亮'],
          ]
        : [
            ['⚫ 地表本影半径', cone.umbraReachesEarth ? `${cone.umbraRadiusKm.toFixed(1)} km` : `悬空 ${(cone.umbraShortfallKm / 10000).toFixed(2)}万km`],
            ['🌘 地表半影半径', `${cone.penumbraRadiusKm.toFixed(0)} km`],
            ['🌕 视直径比', `${cone.apparentRatio.toFixed(3)} × 太阳`],
            ['🔭 日食判定', cone.umbraReachesEarth ? '🌑 日全食' : '💍 日环食'],
          ];
    } else if (scene === 'solar') {
      entries = [
        ['☀️ 太阳高度角', `${snap.solar.altDeg.toFixed(1)}°`],
        ['🧭 太阳方位角', `${snap.solar.sunAzimuthDeg.toFixed(1)}° (${snap.solar.sunDirection})`],
        ['📏 日晷影长', snap.solar.isHorizon ? '地平极长' : `${(snap.solar.shadowLengthM * 100).toFixed(1)} cm`],
        ['🎯 影子朝向', `${snap.solar.shadowDirection} (${snap.solar.shadowAzimuthDeg.toFixed(0)}°)`],
      ];
    } else if (scene === 'lamp') {
      entries = [
        ['🔦 光源到物体', `${snap.lamp.lampDistCm} cm`],
        ['🖼️ 光源到幕布', `${snap.lamp.screenDistCm} cm`],
        ['🔍 几何放大倍数', `${snap.lamp.magnification.toFixed(2)} ×`],
        ['🐰 幕布影子高度', `${snap.lamp.shadowHeightCm.toFixed(1)} cm`],
      ];
    } else if (scene === 'lunar') {
      entries = [
        ['🌙 当前月相', snap.lunar.name],
        ['✨ 地球所见亮面', `${snap.lunar.illuminationPct}%`],
        ['🔄 公转轨道角', `${Math.round(snap.lunar.angleDeg)}°`],
        ['📅 对应农历', snap.lunar.lunarDay],
      ];
    } else {
      const ecCone = computeEclipseConeMetrics(moonDistScaleToKm(this.lab.moonDistScale));
      entries = [
        ['🔭 天象类型', snap.eclipse.name],
        ['⚫ 本影半径', ecCone.umbraReachesEarth ? `${ecCone.umbraRadiusKm.toFixed(1)} km` : '尖端悬空 (环食)'],
        ['🌕 视大小比', `${snap.eclipse.moonApparentRatio.toFixed(2)} × 太阳`],
        ['📐 倾角 / 排布', `${snap.eclipse.alignmentOffsetDeg >= 0 ? '+' : ''}${snap.eclipse.alignmentOffsetDeg}° · ${snap.eclipse.alignmentOrder}`],
      ];
    }

    entries.forEach(([k, v], i) => {
      this.elTeleK[i].textContent = k;
      this.elTeleV[i].textContent = v;
    });
  }

  // ==================== Draggable Astronomical Probe Sampling ====================
  sampleProbeAt(nx, ny) {
    const px = nx * W;
    const py = ny * H;
    const scene = this.activeScene();
    let result;

    if (scene === 'solar') {
      const solar = computeSolarShadow({ hour: this.lab.hour, poleHeightM: this.lab.poleHeightM });
      const ratio = solar.isHorizon ? '>10' : (solar.shadowLengthM / solar.poleHeightM).toFixed(2);
      if (py <= SOLAR_SKY.horizonY) {
        const prog = clamp((SOLAR_SKY.eastX - px) / (SOLAR_SKY.eastX - SOLAR_SKY.westX), 0, 1);
        const probeAz = Math.round(90 + prog * 180);
        const probeAlt = clamp(((SOLAR_SKY.horizonY - py) / SOLAR_SKY.arcHeight) * 75, 0, 90);
        result = {
          valueText: `仰角 ${probeAlt.toFixed(1)}° · 方位 ${probeAz}°`,
          subText: `当前太阳 ${solar.altDeg.toFixed(1)}° · 影长比 ${ratio}×`,
          accent: '#fbbf24',
        };
      } else {
        const dx = px - SOLAR_SKY.dialCx;
        const dy = (py - SOLAR_SKY.dialCy) / 0.52;
        const az = Math.round(normalizeAngleDeg((Math.atan2(dx, -dy) * 180) / Math.PI));
        const dir = azimuthToCompass(az);
        const distM = clamp(Math.hypot(dx, dy) / 64, 0, 4.5);
        result = {
          valueText: `罗盘 ${az}° (${dir}) · ${Math.round(distM * 100)}cm`,
          subText: `实时影长比 L/H = ${ratio} · 影朝${solar.shadowDirection}`,
          accent: '#34d399',
        };
      }
    } else if (scene === 'dome') {
      const season = this.getActiveSeason();
      const pos = computeSolarPosition(this.lab.hour, this.lab.latitudeDeg, season.declinationDeg);
      const ratio = !pos.isAboveHorizon
        ? '无影'
        : pos.isZenith
          ? '0.00×'
          : `${(1 / Math.tan((Math.max(pos.altitudeDeg, 1.0) * Math.PI) / 180)).toFixed(2)}×`;
      if (px <= DOME_VIEW.leftW) {
        const dx = px - DOME_VIEW.cx;
        const dy = DOME_VIEW.cy - py;
        const radial = Math.hypot(dx, dy);
        const probeAlt = clamp((Math.max(0, dy) / DOME_VIEW.radius) * 90, 0, 90);
        const probeAz = Math.round(normalizeAngleDeg(270 - (Math.atan2(dy, dx) * 180) / Math.PI));
        result = {
          valueText: radial <= DOME_VIEW.radius * 1.08
            ? `高度 ${probeAlt.toFixed(1)}° · 太阳 ${Math.max(0, pos.altitudeDeg).toFixed(1)}°`
            : `太阳方位 ${pos.azimuthDeg.toFixed(0)}° (${pos.sunDirection})`,
          subText: `影长/杆高 = ${ratio} · 影朝${pos.shadowDirection} (${probeAz}°)`,
          accent: '#fbbf24',
        };
      } else {
        result = {
          valueText: `纬度 ${formatLatitudeTag(this.lab.latitudeDeg)}`,
          subText: `赤纬 δ=${season.declinationDeg >= 0 ? '+' : ''}${season.declinationDeg}° · 昼长 ${pos.dayLengthHours.toFixed(1)}h`,
          accent: '#38bdf8',
        };
      }
    } else if (scene === 'cone') {
      const coneMetrics = computeEclipseConeMetrics(this.lab.moonDistKm);
      const geom = this.getConeSceneGeometry();
      const zoneInfo = sampleShadowConeZone({
        x: px,
        y: py,
        occluderX: geom.occX,
        occluderY: geom.axisY,
        occluderR: geom.occR,
        umbraTipX: geom.umbraTipX,
        umbraTipY: geom.axisY,
        penumbraSpreadSlope: geom.penSlope,
        isEarthShadow: this.lab.coneTarget === 'lunar',
        apparentRatio: coneMetrics.apparentRatio,
      });
      result = {
        valueText: `${zoneInfo.label.split(' ')[0]} · 光照 ${zoneInfo.illuminationPct}%`,
        subText: zoneInfo.phenomenon,
        accent: zoneInfo.accent,
      };
    } else if (scene === 'eclipse') {
      const ec = computeEclipseState(this.lab);
      const ex = SPACE_VIEW.eclipseEarthX;
      const ey = SPACE_VIEW.eclipseEarthY;
      const er = 21;
      const orbitR = clamp(SPACE_VIEW.eclipseBaseOrbitR + (ec.moonDistScale - 1.0) * 155, 62, 110);
      const rad = (ec.moonAngleDeg * Math.PI) / 180;
      const mx = ex - orbitR * Math.cos(rad);
      const my = ey + orbitR * Math.sin(rad);
      const mr = 12;

      if (px <= SPACE_VIEW.leftW) {
        // 先检测是否处于月球本影/半影锥，再检测地球本影/半影锥
        const coneLen = SPACE_VIEW.eclipseBaseOrbitR - er + 8;
        const tipX = mx + coneLen;
        const tipY = my + ec.alignmentOffsetDeg * 2.1;
        const moonZone = mx < ex - 8
          ? sampleShadowConeZone({
              x: px,
              y: py,
              occluderX: mx,
              occluderY: my,
              occluderR: mr,
              umbraTipX: tipX,
              umbraTipY: tipY,
              penumbraSpreadSlope: 0.25,
              isEarthShadow: false,
              apparentRatio: ec.moonApparentRatio,
            })
          : { zone: 'sunlight', label: '全光照区 (Sunlight)', phenomenon: '无食象', illuminationPct: 100, accent: '#fbbf24' };

        const earthZone = sampleShadowConeZone({
          x: px,
          y: py,
          occluderX: ex,
          occluderY: ey,
          occluderR: er,
          umbraTipX: ex + 260,
          umbraTipY: ey,
          penumbraSpreadSlope: 0.14,
          isEarthShadow: true,
          apparentRatio: 1,
        });

        const chosen = earthZone.zone !== 'sunlight' && px >= ex
          ? earthZone
          : moonZone;
        result = {
          valueText: `${chosen.label.split(' ')[0]} · 光照 ${chosen.illuminationPct}%`,
          subText: chosen.phenomenon,
          accent: chosen.accent,
        };
      } else {
        result = {
          valueText: `${ec.badge} · 遮挡 ${ec.coveragePct}%`,
          subText: `三球排布：${ec.alignmentOrder}`,
          accent: '#a78bfa',
        };
      }
    } else if (scene === 'lunar') {
      const lunar = computeLunarPhase(this.lab.orbitAngleDeg);
      if (px <= SPACE_VIEW.leftW) {
        const rad = Math.atan2(py - SPACE_VIEW.earthY, -(px - SPACE_VIEW.earthX));
        const probeDeg = Math.round(normalizeAngleDeg((rad * 180) / Math.PI));
        const probePhase = computeLunarPhase(probeDeg);
        result = {
          valueText: `轨道角 ${probeDeg}° · ${probePhase.shortName}`,
          subText: `此处亮面 ${probePhase.illuminationPct}% · 当前 ${lunar.name}`,
          accent: '#818cf8',
        };
      } else {
        result = {
          valueText: `${lunar.name} · 亮面 ${lunar.illuminationPct}%`,
          subText: `${lunar.lunarDay} · 轨道角 ${Math.round(lunar.angleDeg)}°`,
          accent: '#fde047',
        };
      }
    } else {
      const lamp = computeLampShadow(this.lab);
      const handX = LAMP_BENCH.screenX - lamp.handToScreenCm * LAMP_BENCH.pxPerCm;
      const lampNozzleX = clamp(handX - lamp.lampDistCm * LAMP_BENCH.pxPerCm, LAMP_BENCH.minLampX, handX - 42);
      const heightPxPerCm = 4.6;
      const objHalfH = (lamp.objectHeightCm * heightPxPerCm) / 2;
      const shadowHalfH = clamp((lamp.shadowHeightCm * heightPxPerCm) / 2, objHalfH, 128);
      let inUmbra = false;
      if (px >= handX && px <= LAMP_BENCH.screenX) {
        const t = (px - handX) / Math.max(1, LAMP_BENCH.screenX - handX);
        const halfH = lerp(objHalfH, shadowHalfH, t);
        inUmbra = Math.abs(py - LAMP_BENCH.centerY) <= halfH;
      }
      const distFromLampCm = Math.max(0, Math.round((px - lampNozzleX) / LAMP_BENCH.pxPerCm));
      result = {
        valueText: inUmbra ? '🌑 阴影暗区 · 光照 0%' : `🔦 光锥区 · 距灯 ${distFromLampCm} cm`,
        subText: `放大 ${lamp.magnification.toFixed(2)}× · 幕布影高 ${lamp.shadowHeightCm.toFixed(1)} cm`,
        accent: inUmbra ? '#c084fc' : '#fbbf24',
      };
    }

    if (this.elProbeSummaryLine && result) {
      this.elProbeSummaryLine.textContent = `🔭 实时探针：${result.valueText} ｜ ${result.subText}`;
    }
    return result;
  }

  getConeSceneGeometry() {
    const { sunX, axisY, sunR, earthX, earthR, earthSurfaceX, moonR } = CONE_VIEW;
    if (this.lab.coneTarget === 'lunar') {
      const occX = 286;
      const occR = 34;
      const sr = 54;
      const umbraTipX = occX + (occR / (sr - occR)) * (occX - sunX);
      const penSlope = (sr + occR) / (occX - sunX);
      const moonX = lerp(420, 520, (this.lab.moonDistKm - 355000) / 55000);
      return { sunX, axisY, sunR: sr, occX, occR, umbraTipX, penSlope, moonX, moonR: 12, earthX: occX, earthR: occR };
    }
    // 日食剖面：精确直线切线，379,600 km 时 umbraTipX === earthSurfaceX (514)
    const mxAtHybrid = 368.1;
    const occX = clamp(mxAtHybrid - ((this.lab.moonDistKm - HYBRID_ECLIPSE_DIST_KM) / 1000) * 1.25, 292, 412);
    const umbraTipX = occX + (moonR / (sunR - moonR)) * (occX - sunX);
    const penSlope = (sunR + moonR) / (occX - sunX);
    return {
      sunX,
      axisY,
      sunR,
      occX,
      occR: moonR,
      umbraTipX,
      penSlope,
      earthX,
      earthR,
      earthSurfaceX,
    };
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  handleVerify() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, level);

    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(level.id, stars);
      this.predictGate?.reveal();
      sound.playWin();
      if (level.id === 9) sound.speak('solar_total');
      else if (level.id === 10) sound.speak('solar_annular');
      else if (level.id === 11) sound.speak('lunar_blood');
      else sound.speak('win');

      this.setFeedback(`🎉 ${res.feedback}（获得 ${'⭐'.repeat(stars)}）`, 'ok');
      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '进入下一关 ➔' : '通关毕业！前往自由实验台 🧪';
      this.elScienceCard.hidden = false;
      this.renderNavigation();
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(res.feedback, 'err');
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    sound.speak('hint', level.hint);
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  }

  handleReset() {
    sound.playClick();
    this.timeCtrl?.setPaused(true);
    if (this.isSandbox) {
      const keepScene = this.lab.scene;
      this.lab = this.cloneState({ ...SANDBOX_MODE.initialState, scene: keepScene });
      this.syncControlsVisibility();
      this.syncUI();
      this.setFeedback('已重置当前自由实验台参数，继续探索吧！', '');
      return;
    }
    const level = LEVELS[this.levelIdx];
    this.missionConeOverlay = false;
    this.lab = this.cloneState(level.initialState);
    this.elScienceCard.hidden = true;
    this.predictGate?.reset();
    this.renderChoices(level);
    this.syncControlsVisibility();
    this.syncUI();
    this.setFeedback('已重置本关实验器材，重新开始观测吧！', '');
  }

  // ==================== 60fps 渲染主循环 ====================
  startLoop() {
    this.lastFrame = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    if (!this.reducedMotion) {
      this.time += dt;
    }

    const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(dt) : 0;
    if (effDt > 0 && !this.draggingTarget && !this.reducedMotion) {
      const scene = this.activeScene();
      if (scene === 'solar' || scene === 'dome') {
        let nextHour = this.lab.hour + effDt * 1.15;
        if (nextHour > 18) nextHour = 6;
        this.lab.hour = Math.round(nextHour * 20) / 20;
        if (!this.lab.visitedHours.includes(Math.round(this.lab.hour * 2) / 2)) {
          this.lab.visitedHours.push(Math.round(this.lab.hour * 2) / 2);
        }
        this.syncUI();
      } else if (scene === 'lunar') {
        this.lab.orbitAngleDeg = normalizeAngleDeg(this.lab.orbitAngleDeg + effDt * 28);
        this.syncUI();
      } else if (scene === 'eclipse') {
        this.lab.moonAngleDeg = normalizeAngleDeg(this.lab.moonAngleDeg + effDt * 24);
        this.recordEclipseDiscovery(false);
        this.syncUI();
      } else if (scene === 'cone') {
        let nextKm = this.lab.moonDistKm + this.coneSweepDir * effDt * 11000;
        if (nextKm >= 408000) {
          nextKm = 408000;
          this.coneSweepDir = -1;
        } else if (nextKm <= 358000) {
          nextKm = 358000;
          this.coneSweepDir = 1;
        }
        this.lab.moonDistKm = Math.round(nextKm);
        this.lab.moonDistScale = moonDistKmToScale(this.lab.moonDistKm);
        this.syncUI();
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const scene = this.activeScene();
    const snap = computeLabSnapshot(this.lab, scene === 'dome' ? 'solar' : (scene === 'cone' ? 'eclipse' : scene));

    if (scene === 'solar') {
      this.renderSolarScene(ctx, snap.solar);
    } else if (scene === 'dome') {
      this.renderDomeScene(ctx);
    } else if (scene === 'cone') {
      this.renderConeScene(ctx);
    } else if (scene === 'lamp') {
      this.renderLampScene(ctx, snap.lamp);
    } else if (scene === 'lunar') {
      this.renderLunarScene(ctx, snap.lunar);
    } else {
      this.renderEclipseScene(ctx, snap.eclipse);
    }
  }

  // ==================== Pro 新可视化 ①：23.5° 地轴倾斜与四季太阳轨迹穹顶 ====================
  projectDomeENU(e, n, u) {
    const { cx, cy, radius, yawRad } = DOME_VIEW;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    // 北(N)朝左、南(S)朝右、东(E)朝后、西(W)朝前，使四季太阳弧线层次与南北翻转一眼看清
    const x3 = -n * cosY - e * sinY;
    const depth = -e * cosY + n * sinY;
    return {
      x: cx + x3 * radius,
      y: cy + depth * (radius * 0.34) - u * (radius * 0.96),
      depth,
    };
  }

  renderDomeScene(ctx) {
    this.drawSpaceBackdrop(ctx);

    const activeSeason = this.getActiveSeason();
    const lat = this.lab.latitudeDeg;
    const gnomonCm = Math.round(this.lab.poleHeightM * 100);
    const posNow = computeSolarPosition(this.lab.hour, lat, activeSeason.declinationDeg);

    // 1. 左侧主穹顶面板
    this.drawPanelCard(
      ctx,
      10,
      10,
      DOME_VIEW.leftW - 14,
      H - 20,
      `🌐 3D 天球穹顶 · ${formatLatitudeTag(lat)} · ${activeSeason.name} (δ=${activeSeason.declinationDeg >= 0 ? '+' : ''}${activeSeason.declinationDeg}°)`,
    );

    const { cx, cy, radius } = DOME_VIEW;

    // 2. 半透明天球穹顶玻璃罩背壳
    ctx.save();
    const domeGrad = ctx.createRadialGradient(cx - 30, cy - radius * 0.65, 12, cx, cy, radius * 1.08);
    domeGrad.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
    domeGrad.addColorStop(0.6, 'rgba(30, 58, 138, 0.14)');
    domeGrad.addColorStop(1, 'rgba(15, 23, 42, 0.32)');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius, radius * 0.96, 0, Math.PI, 0, false);
    ctx.ellipse(cx, cy, radius, radius * 0.34, 0, 0, Math.PI, false);
    ctx.closePath();
    ctx.fill();

    // 穹顶高度角刻度环 (30°, 60°)
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    [30, 60].forEach((altDeg) => {
      const aRad = (altDeg * Math.PI) / 180;
      const rRing = radius * Math.cos(aRad);
      const yOff = radius * 0.96 * Math.sin(aRad);
      ctx.beginPath();
      ctx.ellipse(cx, cy - yOff, rRing, rRing * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
    });

    // 子午圈 (N-天顶-S) 与 卯酉圈 (E-天顶-W)
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.22)';
    for (const meridian of [true, false]) {
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const theta = (i / 32) * Math.PI;
        const horiz = Math.cos(theta);
        const u = Math.sin(theta);
        const pt = meridian
          ? this.projectDomeENU(0, horiz, u)
          : this.projectDomeENU(horiz, 0, u);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 天顶 90° 十字准星（文字置于准星左上方，与夏至高弧完美避让）
    const zenithPt = this.projectDomeENU(0, 0, 1);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(zenithPt.x - 5, zenithPt.y);
    ctx.lineTo(zenithPt.x + 5, zenithPt.y);
    ctx.moveTo(zenithPt.x, zenithPt.y - 5);
    ctx.lineTo(zenithPt.x, zenithPt.y + 5);
    ctx.stroke();
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('天顶 90°', zenithPt.x - 9, zenithPt.y - 6);
    ctx.restore();

    // 3. 地平罗盘圆盘
    ctx.save();
    const floorGrad = ctx.createRadialGradient(cx, cy - 6, 8, cx, cy, radius);
    floorGrad.addColorStop(0, 'rgba(30, 48, 78, 0.92)');
    floorGrad.addColorStop(0.75, 'rgba(15, 26, 45, 0.95)');
    floorGrad.addColorStop(1, 'rgba(11, 19, 34, 0.98)');
    ctx.fillStyle = floorGrad;
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius, radius * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 地平同心影长标尺圈 + N-S / E-W 十字轴线
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.22)';
    ctx.lineWidth = 1;
    [0.35, 0.68].forEach((k) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius * k, radius * 0.34 * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    const ptN = this.projectDomeENU(0, 1, 0);
    const ptS = this.projectDomeENU(0, -1, 0);
    const ptE = this.projectDomeENU(1, 0, 0);
    const ptW = this.projectDomeENU(-1, 0, 0);
    ctx.beginPath();
    ctx.moveTo(ptN.x, ptN.y);
    ctx.lineTo(ptS.x, ptS.y);
    ctx.moveTo(ptE.x, ptE.y);
    ctx.lineTo(ptW.x, ptW.y);
    ctx.stroke();

    // 罗盘方位标（清晰突出 N/S/E/W）
    const drawDirBadge = (pt, txt, color, dx, dy) => {
      ctx.fillStyle = color;
      ctx.font = '900 11.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, pt.x + dx, pt.y + dy);
    };
    drawDirBadge(ptN, '北 N', '#60a5fa', -16, -2);
    drawDirBadge(ptS, '南 S', '#fbbf24', 16, 4);
    drawDirBadge(ptE, '东 E', '#34d399', -6, -12);
    drawDirBadge(ptW, '西 W', '#f472b6', 6, 13);
    ctx.textBaseline = 'alphabetic';
    ctx.restore();

    // 4. 三条彩色四季太阳轨迹弧（夏至金 / 春秋分绿 / 冬至蓝）
    const compareSeasons = [
      { id: 'winter', label: '冬至', dec: -23.5, color: '#38bdf8' },
      { id: 'spring', label: '春秋分', dec: 0, color: '#34d399' },
      { id: 'summer', label: '夏至', dec: 23.5, color: '#fbbf24' },
    ];

    compareSeasons.forEach((sMeta) => {
      const isActive = sMeta.id === activeSeason.id || (sMeta.id === 'spring' && activeSeason.id === 'autumn');
      const arcPts = [];
      for (let h = 0; h <= 24; h += 0.2) {
        const p = computeSolarPosition(h, lat, sMeta.dec);
        if (p.altitudeDeg >= 0) {
          arcPts.push({ h, pos: p, pt: this.projectDomeENU(p.east, p.north, p.up) });
        }
      }
      if (arcPts.length < 2) return;

      ctx.save();
      ctx.strokeStyle = sMeta.color;
      ctx.lineWidth = isActive ? 3.2 : 1.7;
      ctx.globalAlpha = isActive ? 0.98 : 0.56;
      if (!isActive) ctx.setLineDash([5, 4]);
      if (isActive) {
        ctx.shadowColor = sMeta.color;
        ctx.shadowBlur = 10;
      }
      ctx.beginPath();
      arcPts.forEach((item, idx) => {
        if (idx === 0) ctx.moveTo(item.pt.x, item.pt.y);
        else ctx.lineTo(item.pt.x, item.pt.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;

      // 正午顶点标签（智能左右避让天顶文字，确保 40°N / 0° / 35°S 全零重叠）
      const noonP = computeSolarPosition(12, lat, sMeta.dec);
      if (noonP.altitudeDeg > 0) {
        const noonPt = this.projectDomeENU(noonP.east, noonP.north, noonP.up);
        ctx.fillStyle = sMeta.color;
        ctx.beginPath();
        ctx.arc(noonPt.x, noonPt.y, isActive ? 4 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = isActive ? 1 : 0.88;
        ctx.font = isActive ? '900 10.5px -apple-system, sans-serif' : 'bold 10px -apple-system, sans-serif';
        const leanRight = noonPt.x >= zenithPt.x - 6;
        ctx.textAlign = leanRight ? 'left' : 'right';
        const lx = leanRight ? noonPt.x + 8 : noonPt.x - 8;
        const ly = noonPt.y - 6;
        ctx.fillText(`${sMeta.label} ${noonP.altitudeDeg.toFixed(0)}°`, lx, ly);
      }

      // 激活节气的日出/日落标记
      if (isActive) {
        const risePt = arcPts[0].pt;
        const setPt = arcPts[arcPts.length - 1].pt;
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(risePt.x, risePt.y, 4, 0, Math.PI * 2);
        ctx.arc(setPt.x, setPt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 5. 中心日晷立杆与实时 3D 地面影子
    const polePx = clamp(this.lab.poleHeightM * 36, 26, 62);
    const poleTopY = cy - polePx;

    if (posNow.isAboveHorizon) {
      const shRatio = posNow.isZenith ? 0 : 1 / Math.tan((Math.max(posNow.altitudeDeg, 3) * Math.PI) / 180);
      const horizNorm = Math.hypot(posNow.east, posNow.north) || 1;
      const shVisualNorm = clamp(shRatio * 0.34, 0, 0.92);
      const shE = (-posNow.east / horizNorm) * shVisualNorm;
      const shN = (-posNow.north / horizNorm) * shVisualNorm;
      const tipPt = this.projectDomeENU(shE, shN, 0);

      // 地面高对比度暗影箭头
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tipPt.x, tipPt.y);
      ctx.stroke();

      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(tipPt.x, tipPt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // 太阳光线引导线（太阳 → 杆顶 → 影尖）
      if (this.showRays) {
        const sunPt = this.projectDomeENU(posNow.east, posNow.north, posNow.up);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(sunPt.x, sunPt.y);
        ctx.lineTo(cx, poleTopY);
        ctx.lineTo(tipPt.x, tipPt.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // 绘制中央表杆
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 2.5, poleTopY, 5, polePx);
    ctx.beginPath();
    ctx.arc(cx, poleTopY, 4, 0, Math.PI * 2);
    ctx.fill();

    // 6. 当前可拖拽发光太阳
    if (posNow.isAboveHorizon) {
      const sunPt = this.projectDomeENU(posNow.east, posNow.north, posNow.up);
      this.drawGlowingSun(ctx, sunPt.x, sunPt.y, 14, true);
    } else {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = 'rgba(148, 184, 232, 0.45)';
      roundRectPath(ctx, cx - 96, cy - 84, 192, 28, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#93c5fd';
      ctx.font = 'bold 11.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🌙 ${posNow.timeText} 太阳位于地平线下`, cx, cy - 66);
      ctx.restore();
    }

    // 7. 穹顶外玻璃高光弧 + 底部图例
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radius, radius * 0.96, 0, Math.PI, 0, false);
    ctx.stroke();

    // 底部简洁图例条
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    const legendItems = [
      { c: '#fbbf24', t: '━ 夏至 +23.5°' },
      { c: '#34d399', t: '━ 春秋分 0°' },
      { c: '#38bdf8', t: '━ 冬至 -23.5°' },
    ];
    legendItems.forEach((it, i) => {
      ctx.fillStyle = it.c;
      ctx.fillText(it.t, 26 + i * 110, 358);
    });
    ctx.fillStyle = '#9eb4d4';
    ctx.textAlign = 'right';
    ctx.fillText('可拖动太阳', DOME_VIEW.leftW - 14, 358);
    ctx.restore();

    // 8. 右侧面板：23.5° 地轴倾斜地球示意 + OLED 数据卡
    this.drawAxialTiltInset(ctx, activeSeason, lat, posNow, gnomonCm);
  }

  drawAxialTiltInset(ctx, season, lat, posNow, gnomonCm) {
    const px = DOME_VIEW.leftW + 4;
    const pw = W - px - 10;
    this.drawPanelCard(ctx, px, 10, pw, 200, '🌍 23.5° 地轴倾斜示意');

    const { tiltCx, tiltCy, tiltR } = DOME_VIEW;
    // 夏至：北极偏向右侧太阳（倾角 +23.5°）；冬至：北极背离太阳（倾角 -23.5°）；春秋分：侧向受光（0° 投影）
    const visualTiltRad = season.declinationDeg > 0
      ? (23.5 * Math.PI) / 180
      : season.declinationDeg < 0
        ? (-23.5 * Math.PI) / 180
        : 0;

    // 右侧射来的平行太阳光线
    ctx.save();
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
    ctx.fillStyle = '#fde047';
    ctx.lineWidth = 1.5;
    for (let i = -2; i <= 2; i++) {
      const ly = tiltCy + i * 18;
      ctx.beginPath();
      ctx.moveTo(px + pw - 8, ly);
      ctx.lineTo(tiltCx + tiltR + 14, ly);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tiltCx + tiltR + 10, ly);
      ctx.lineTo(tiltCx + tiltR + 17, ly - 3.5);
      ctx.lineTo(tiltCx + tiltR + 17, ly + 3.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('☀️ 阳光', px + pw - 8, 46);

    // 地球本体（左暗夜半球，右向阳半球）
    ctx.beginPath();
    ctx.arc(tiltCx, tiltCy, tiltR, 0, Math.PI * 2);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(tiltCx - tiltR, tiltCy - tiltR, tiltR * 2, tiltR * 2);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(tiltCx + 10, tiltCy - 14, 16, 10, 0.3, 0, Math.PI * 2);
    ctx.ellipse(tiltCx + 14, tiltCy + 14, 12, 9, -0.2, 0, Math.PI * 2);
    ctx.ellipse(tiltCx - 16, tiltCy - 4, 14, 16, 0.1, 0, Math.PI * 2);
    ctx.fill();
    // 左侧背阳暗面
    ctx.fillStyle = 'rgba(2, 6, 23, 0.68)';
    ctx.fillRect(tiltCx - tiltR, tiltCy - tiltR, tiltR, tiltR * 2);
    ctx.restore();

    // 倾斜地轴 + 赤道 + 南北回归线
    ctx.save();
    ctx.translate(tiltCx, tiltCy);
    ctx.rotate(visualTiltRad);
    // 地轴线
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -tiltR - 14);
    ctx.lineTo(0, tiltR + 14);
    ctx.stroke();
    // 赤道
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-tiltR, 0);
    ctx.lineTo(tiltR, 0);
    ctx.stroke();
    // 南北回归线 (±23.5°)
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    const tropicY = tiltR * Math.sin((23.5 * Math.PI) / 180);
    const tropicX = tiltR * Math.cos((23.5 * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(-tropicX, -tropicY);
    ctx.lineTo(tropicX, -tropicY);
    ctx.moveTo(-tropicX, tropicY);
    ctx.lineTo(tropicX, tropicY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 观测站红点标记（位于向阳侧对应纬度！）
    const latRad = (lat * Math.PI) / 180;
    const pinX = tiltR * Math.cos(latRad);
    const pinY = -tiltR * Math.sin(latRad);
    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pinX, pinY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('北极 N', 0, -tiltR - 18);
    ctx.fillText('南极 S', 0, tiltR + 23);
    ctx.restore();

    // 外圈与说明
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(tiltCx, tiltCy, tiltR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(season.subsolarLabel, px + pw / 2, 198, pw - 14);
    ctx.restore();

    // 右下角 OLED 实时数据卡
    this.drawPanelCard(ctx, px, 218, pw, 152, '📊 穹顶实时参数');
    const shCm = !posNow.isAboveHorizon
      ? '日落无影'
      : posNow.isZenith
        ? '0.0 cm'
        : `${(gnomonCm / Math.tan((Math.max(posNow.altitudeDeg, 1.0) * Math.PI) / 180)).toFixed(1)} cm`;
    const rows = [
      ['观测纬度', formatLatitudeTag(lat), '#38bdf8'],
      ['正午高度', `${posNow.noonAltitudeDeg.toFixed(1)}°`, '#fbbf24'],
      ['当前高度', `${Math.max(0, posNow.altitudeDeg).toFixed(1)}°`, '#34d399'],
      ['白昼时长', `${posNow.dayLengthHours.toFixed(1)} 小时`, '#c084fc'],
      ['当前影长', shCm, '#fb923c'],
      ['日影朝向', posNow.shadowDirection, '#7dd3fc'],
    ];
    ctx.save();
    rows.forEach(([k, v, col], idx) => {
      const ry = 256 + idx * 18.5;
      ctx.fillStyle = '#9eb4d4';
      ctx.font = 'bold 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(k, px + 12, ry);
      ctx.fillStyle = col;
      ctx.font = '900 11px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(v, px + pw - 12, ry);
    });
    ctx.restore();
  }

  // ==================== Pro 新可视化 ②：本影 / 半影光线锥缩放刻度尺 ====================
  renderConeScene(ctx) {
    this.drawSpaceBackdrop(ctx);

    const isLunar = this.lab.coneTarget === 'lunar';
    const cone = computeEclipseConeMetrics(this.lab.moonDistKm);
    const geom = this.getConeSceneGeometry();
    const { sunX, axisY, sunR, occX, occR, umbraTipX, penSlope } = geom;

    const title = isLunar
      ? '🩸 月食地球本影 / 半影光线锥剖面（地球本影远超月球尺寸）'
      : '🌘 日食本影 / 半影光线锥剖面缩放仪（拖动月球或滑块改变地月距离）';
    this.drawPanelCard(ctx, 10, 10, W - 20, H - 20, title);

    // 剪裁在仪器视窗内绘制完整几何光锥
    ctx.save();
    roundRectPath(ctx, 14, 32, W - 28, 282, 10);
    ctx.clip();

    const rightEdge = W - 14;
    const dxEnd = rightEdge - occX;
    const penHalfEnd = occR + dxEnd * penSlope;

    // 1. 太阳柔和背景辉光 + 全光照区淡暖底
    const sunHalo = ctx.createRadialGradient(sunX, axisY, sunR * 0.6, sunX, axisY, 240);
    sunHalo.addColorStop(0, 'rgba(253, 224, 71, 0.25)');
    sunHalo.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = sunHalo;
    ctx.fillRect(14, 32, W - 28, 282);

    // 2. 浅灰半影锥 (Penumbra)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.beginPath();
    ctx.moveTo(occX, axisY - occR);
    ctx.lineTo(rightEdge, axisY - penHalfEnd);
    ctx.lineTo(rightEdge, axisY + penHalfEnd);
    ctx.lineTo(occX, axisY + occR);
    ctx.closePath();
    ctx.fill();

    // 3. 深色本影锥 (Umbra)
    const umbraGrad = ctx.createLinearGradient(occX, axisY, Math.min(rightEdge, umbraTipX), axisY);
    umbraGrad.addColorStop(0, 'rgba(2, 6, 23, 0.94)');
    umbraGrad.addColorStop(1, isLunar ? 'rgba(127, 29, 29, 0.72)' : 'rgba(15, 23, 42, 0.86)');
    ctx.fillStyle = umbraGrad;
    ctx.beginPath();
    ctx.moveTo(occX, axisY - occR);
    ctx.lineTo(umbraTipX, axisY);
    ctx.lineTo(occX, axisY + occR);
    ctx.closePath();
    ctx.fill();

    // 4. 伪本影锥 (Antumbra — 仅当本影尖端落在视窗内且位于地球前方时清晰高亮！)
    if (!isLunar && umbraTipX < rightEdge) {
      const antDx = rightEdge - umbraTipX;
      const umbraSlope = occR / Math.max(1, umbraTipX - occX);
      const antHalfEnd = antDx * umbraSlope;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
      ctx.beginPath();
      ctx.moveTo(umbraTipX, axisY);
      ctx.lineTo(rightEdge, axisY - antHalfEnd);
      ctx.lineTo(rightEdge, axisY + antHalfEnd);
      ctx.closePath();
      ctx.fill();
    }

    // 5. 四条精确几何切线光线（两条外切本影线 + 两条内交叉半影线）
    if (this.showRays) {
      // 外切本影线（金黄色实线）
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.88)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      const topSlope = (occR - sunR) / (occX - sunX);
      const topEndY = axisY - sunR + (rightEdge - sunX) * (-topSlope);
      const botEndY = axisY + sunR - (rightEdge - sunX) * (-topSlope);
      ctx.moveTo(sunX, axisY - sunR);
      ctx.lineTo(rightEdge, topEndY);
      ctx.moveTo(sunX, axisY + sunR);
      ctx.lineTo(rightEdge, botEndY);
      ctx.stroke();

      // 内交叉半影线（青蓝色虚线）
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(sunX, axisY - sunR);
      ctx.lineTo(rightEdge, axisY + penHalfEnd);
      ctx.moveTo(sunX, axisY + sunR);
      ctx.lineTo(rightEdge, axisY - penHalfEnd);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. 太阳圆盘
    this.drawGlowingSun(ctx, sunX, axisY, sunR, false);
    ctx.fillStyle = '#0b1322';
    ctx.font = '900 12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('太阳', sunX + 10, axisY + 4);

    // 7. 遮挡天体 & 接收天体
    if (isLunar) {
      // 地球居中 + 月球位于地球大本影深处
      this.drawEarthSphere(ctx, occX, axisY, occR);
      const { moonX, moonR } = geom;
      const redGlow = ctx.createRadialGradient(moonX, axisY, 2, moonX, axisY, moonR + 10);
      redGlow.addColorStop(0, '#f97316');
      redGlow.addColorStop(0.6, '#b91c1c');
      redGlow.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = redGlow;
      ctx.beginPath();
      ctx.arc(moonX, axisY, moonR + 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(moonX, axisY, moonR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 11px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🩸 红月亮', moonX, axisY + moonR + 15);
    } else {
      // 月球（可左右拖动） + 右侧地球
      this.drawEarthSphere(ctx, geom.earthX, axisY, geom.earthR);

      // 日全食地表本影黑斑 vs 日环食地表金环标记
      if (cone.umbraReachesEarth) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
        ctx.beginPath();
        ctx.arc(geom.earthSurfaceX + 3, axisY, clamp(cone.umbraRadiusKm / 14, 3.5, 9), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        // 本影尖端悬空闪烁标尺
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(umbraTipX, axisY, 4.5, 0, Math.PI * 2);
        ctx.fill();

        // 悬空距离双向标尺
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(umbraTipX, axisY + 26);
        ctx.lineTo(geom.earthSurfaceX, axisY + 26);
        ctx.moveTo(umbraTipX, axisY + 20);
        ctx.lineTo(umbraTipX, axisY + 32);
        ctx.moveTo(geom.earthSurfaceX, axisY + 20);
        ctx.lineTo(geom.earthSurfaceX, axisY + 32);
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 10.5px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`悬空 ${(cone.umbraShortfallKm / 10000).toFixed(2)}万km`, (umbraTipX + geom.earthSurfaceX) / 2, axisY + 46);
      }

      this.drawSpaceMoonSphere(ctx, occX, axisY, occR, true);
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⇄ 拖动月球', occX, axisY + occR + 18);
    }

    // 8. 区域清晰标注（全光照 / 上方本影与伪本影 / 下方半影，彻底零重叠）
    ctx.save();
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde68a';
    ctx.fillText('☀️ 全光照区 (100%)', 196, 56);

    // 半影区标注置于下方宽阔浅灰半影带内，与上方本影/伪本影彻底错开
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('🌘 半影区 (见偏食)', isLunar ? 446 : 440, isLunar ? 256 : 262);

    // 本影锥标注置于本影上方 + 指向线
    const umbraMidX = isLunar
      ? 446
      : occX + (Math.min(umbraTipX, geom.earthSurfaceX) - occX) * 0.48;
    const umbraLabelY = isLunar ? axisY - 26 : axisY - 36;
    ctx.fillStyle = '#e9d5ff';
    ctx.fillText(isLunar ? '🌑 地球深色本影区 (红月亮)' : '🌑 深色本影锥', umbraMidX, umbraLabelY);
    if (!isLunar) {
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(umbraMidX, umbraLabelY + 4);
      ctx.lineTo(umbraMidX, axisY - 3);
      ctx.stroke();
    }

    if (!isLunar && !cone.umbraReachesEarth) {
      const antMidX = (umbraTipX + geom.earthSurfaceX) / 2;
      const antLabelY = axisY - 62;
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('💍 伪本影 (日环食)', antMidX, antLabelY);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(antMidX, antLabelY + 4);
      ctx.lineTo(antMidX, axisY - 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // 9. 右上角迷你地球实景望远镜视窗（直观对比日全食日冕 vs 日环食金环！）
    if (!isLunar) {
      const icx = 576;
      const icy = 76;
      const ir = 32;
      this.drawTelescopeFrame(ctx, icx, icy, ir, cone.umbraReachesEarth ? '#060a1e' : '#0f172a');
      ctx.save();
      ctx.beginPath();
      ctx.arc(icx, icy, ir - 2, 0, Math.PI * 2);
      ctx.clip();
      const sR = 16;
      if (cone.umbraReachesEarth) {
        const cor = ctx.createRadialGradient(icx, icy, sR * 0.9, icx, icy, ir);
        cor.addColorStop(0, 'rgba(255,255,255,0.92)');
        cor.addColorStop(0.5, 'rgba(125,211,252,0.35)');
        cor.addColorStop(1, 'rgba(15,23,42,0)');
        ctx.fillStyle = cor;
        ctx.beginPath();
        ctx.arc(icx, icy, ir, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(icx, icy, sR, 0, Math.PI * 2);
      ctx.fill();
      const mR = cone.umbraReachesEarth
        ? Math.max(sR + 1, sR * cone.apparentRatio)
        : Math.min(sR - 2.4, sR * cone.apparentRatio);
      ctx.fillStyle = '#030712';
      ctx.beginPath();
      ctx.arc(icx, icy, mR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#e0e7ff';
      ctx.font = 'bold 9.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cone.umbraReachesEarth ? '地表见: 日全食' : '地表见: 日环食', icx, icy + ir + 13);
    }

    ctx.restore(); // 结束视窗剪裁

    // 10. 底部高精度地月距离刻度尺（36万km 近地点 ↔ 37.96万km 临界 ↔ 40.5万km 远地点）
    this.drawConeDistanceRuler(ctx, cone);
  }

  drawConeDistanceRuler(ctx, cone) {
    const { rulerLeft, rulerRight, rulerY } = CONE_VIEW;
    const minKm = 355000;
    const maxKm = 410000;
    const kmToX = (km) => rulerLeft + ((km - minKm) / (maxKm - minKm)) * (rulerRight - rulerLeft);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.32)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, 22, 316, W - 44, 46, 9);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#cbd9ee';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📏 地月距离标尺', 34, 336);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '900 11px ui-monospace, Menlo, monospace';
    ctx.fillText(formatWanKm(cone.moonDistKm), 34, 353);

    // 双色分界轨道条（绿/紫=日全食段，金=日环食段）
    const splitX = kmToX(HYBRID_ECLIPSE_DIST_KM);
    ctx.fillStyle = 'rgba(167, 139, 250, 0.48)';
    roundRectPath(ctx, rulerLeft, rulerY - 3, splitX - rulerLeft, 6, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(251, 191, 36, 0.48)';
    roundRectPath(ctx, splitX, rulerY - 3, rulerRight - splitX, 6, 3);
    ctx.fill();

    // 刻度标记
    const ticks = [
      { km: 360000, label: '36万(近地点)', col: '#c4b5fd' },
      { km: 379600, label: '37.96万(临界)', col: '#34d399' },
      { km: 405000, label: '40.5万(远地点)', col: '#fbbf24' },
    ];
    ticks.forEach((tk) => {
      const tx = kmToX(tk.km);
      ctx.strokeStyle = tk.col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(tx, rulerY - 7);
      ctx.lineTo(tx, rulerY + 7);
      ctx.stroke();
      ctx.fillStyle = tk.col;
      ctx.font = 'bold 9.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tk.label, tx, rulerY + 20);
    });

    // 当前距离发光游标
    const curX = kmToX(cone.moonDistKm);
    ctx.fillStyle = cone.umbraReachesEarth ? '#c084fc' : '#fbbf24';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(curX, rulerY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 右侧实测状态摘要
    ctx.fillStyle = cone.umbraReachesEarth ? '#c4b5fd' : '#fde68a';
    ctx.font = '900 11px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(cone.umbraReachesEarth ? '🌑 本影触地' : '💍 尖端悬空', W - 34, 336);
    ctx.fillStyle = '#9eb4d4';
    ctx.font = 'bold 10px ui-monospace, Menlo, monospace';
    ctx.fillText(`本影长 37.32万km`, W - 34, 352);
    ctx.restore();
  }

  // ==================== 场景 1：阳光与日晷实验室 ====================
  renderSolarScene(ctx, solar) {
    const altFrac = clamp(solar.altDeg / 75, 0, 1);
    const progress = (solar.hour - 6) / 12;

    const skyTop = lerpColor([49, 46, 129], [14, 116, 214], Math.pow(altFrac, 0.72));
    const skyMid = lerpColor([234, 88, 12], [56, 189, 248], Math.pow(altFrac, 0.55));
    const skyBot = lerpColor([253, 186, 116], [224, 242, 254], Math.pow(altFrac, 0.6));

    const skyGrad = ctx.createLinearGradient(0, 0, 0, SOLAR_SKY.horizonY);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(0.58, skyMid);
    skyGrad.addColorStop(1, skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, SOLAR_SKY.horizonY);

    ctx.fillStyle = `rgba(255, 255, 255, ${lerp(0.45, 0.8, altFrac)})`;
    const drift = this.reducedMotion ? 0 : (this.time * 5) % (W + 120);
    this.drawCloud(ctx, ((110 + drift) % (W + 120)) - 60, 56, 0.9);
    this.drawCloud(ctx, ((430 + drift * 0.6) % (W + 120)) - 60, 82, 0.75);

    ctx.fillStyle = lerpColor([88, 63, 115], [74, 165, 134], altFrac);
    ctx.beginPath();
    ctx.moveTo(0, SOLAR_SKY.horizonY);
    ctx.quadraticCurveTo(120, 166, 255, SOLAR_SKY.horizonY);
    ctx.quadraticCurveTo(415, 160, 550, SOLAR_SKY.horizonY);
    ctx.lineTo(W, SOLAR_SKY.horizonY);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 251, 235, 0.58)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const ax = SOLAR_SKY.eastX - t * (SOLAR_SKY.eastX - SOLAR_SKY.westX);
      const ay = SOLAR_SKY.horizonY - Math.sin(t * Math.PI) * SOLAR_SKY.arcHeight;
      if (i === 0) ctx.moveTo(ax, ay);
      else ctx.lineTo(ax, ay);
    }
    ctx.stroke();
    ctx.restore();

    ctx.font = 'bold 11.5px -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'center';
    ctx.fillText('西 · 日落', SOLAR_SKY.westX, SOLAR_SKY.horizonY - 12);
    ctx.fillText('东 · 日出', SOLAR_SKY.eastX, SOLAR_SKY.horizonY - 12);
    if (Math.abs(solar.hour - 12) > 0.85) {
      ctx.fillText('正南高空', SOLAR_SKY.dialCx, 16);
    }

    const groundGrad = ctx.createLinearGradient(0, SOLAR_SKY.horizonY, 0, H);
    groundGrad.addColorStop(0, lerpColor([113, 138, 92], [110, 210, 136], altFrac));
    groundGrad.addColorStop(1, lerpColor([63, 88, 60], [34, 150, 90], altFrac));
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, SOLAR_SKY.horizonY, W, H - SOLAR_SKY.horizonY);

    const { dialCx, dialCy, dialRx, dialRy } = SOLAR_SKY;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.beginPath();
    ctx.ellipse(dialCx, dialCy + 7, dialRx + 6, dialRy + 5, 0, 0, Math.PI * 2);
    ctx.fill();

    const dialGrad = ctx.createRadialGradient(dialCx, dialCy - 12, 16, dialCx, dialCy, dialRx);
    dialGrad.addColorStop(0, '#fffbeb');
    dialGrad.addColorStop(0.78, '#fef3c7');
    dialGrad.addColorStop(1, '#e2d5b5');
    ctx.fillStyle = dialGrad;
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(dialCx, dialCy, dialRx, dialRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(180, 83, 9, 0.24)';
    ctx.lineWidth = 1.2;
    [0.35, 0.65, 0.9].forEach((k) => {
      ctx.beginPath();
      ctx.ellipse(dialCx, dialCy, dialRx * k, dialRy * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.beginPath();
    ctx.moveTo(dialCx - dialRx + 14, dialCy);
    ctx.lineTo(dialCx + dialRx - 14, dialCy);
    ctx.moveTo(dialCx, dialCy - dialRy + 8);
    ctx.lineTo(dialCx, dialCy + dialRy - 8);
    ctx.stroke();

    this.drawCompassTag(ctx, dialCx, dialCy - dialRy + 12, '北 N', '#1e3a8a');
    this.drawCompassTag(ctx, dialCx, dialCy + dialRy - 12, '南 S', '#9a3412');
    this.drawCompassTag(ctx, dialCx - dialRx + 24, dialCy, '西 W', '#334155');
    this.drawCompassTag(ctx, dialCx + dialRx - 24, dialCy, '东 E', '#334155');
    ctx.restore();

    const cfg = this.currentConfig();
    if (!this.isSandbox && Number.isFinite(cfg.mysteryShadowHour)) {
      const mystery = computeSolarShadow({ hour: cfg.mysteryShadowHour, poleHeightM: this.lab.poleHeightM });
      const mTip = this.getShadowTipPoint(mystery);
      ctx.save();
      ctx.strokeStyle = '#0ea5e9';
      ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      this.drawShadowWedgePath(ctx, dialCx, dialCy, mTip.x, mTip.y, 10);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 11.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔎 神秘影子印记', mTip.x, mTip.y - 10);
      ctx.restore();
    }

    const tip = this.getShadowTipPoint(solar);
    ctx.save();
    const shGrad = ctx.createLinearGradient(dialCx, dialCy, tip.x, tip.y);
    shGrad.addColorStop(0, 'rgba(15, 23, 42, 0.72)');
    shGrad.addColorStop(1, 'rgba(15, 23, 42, 0.36)');
    ctx.fillStyle = shGrad;
    this.drawShadowWedgePath(ctx, dialCx, dialCy, tip.x, tip.y, 7);
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const polePx = clamp(this.lab.poleHeightM * 48, 30, 92);
    const poleTopY = dialCy - polePx;
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(dialCx, dialCy, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const poleGrad = ctx.createLinearGradient(dialCx - 5, poleTopY, dialCx + 5, poleTopY);
    poleGrad.addColorStop(0, '#78350f');
    poleGrad.addColorStop(0.5, '#d97706');
    poleGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = poleGrad;
    roundRectPath(ctx, dialCx - 4.5, poleTopY, 9, polePx, 4);
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(dialCx, poleTopY, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    const lenLabel = solar.isHorizon ? '影长：极长' : `影长 ${(solar.shadowLengthM * 100).toFixed(0)} cm`;
    ctx.font = 'bold 11.5px -apple-system, sans-serif';
    const pillW = Math.max(76, ctx.measureText(lenLabel).width + 14);
    const pillH = 20;
    const nearPole = Math.abs(tip.x - dialCx) < 34;
    const labelCx = nearPole ? dialCx + 56 : clamp(tip.x, 76, W - 76);
    const labelCy = nearPole ? tip.y : tip.y + 18;
    ctx.fillStyle = 'rgba(255, 251, 235, 0.92)';
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.45)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, labelCx - pillW / 2, labelCy - pillH / 2, pillW, pillH, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lenLabel, labelCx, labelCy + 0.5);
    ctx.restore();

    const sunX = SOLAR_SKY.eastX - progress * (SOLAR_SKY.eastX - SOLAR_SKY.westX);
    const sunY = SOLAR_SKY.horizonY - Math.sin(progress * Math.PI) * SOLAR_SKY.arcHeight;

    if (this.showRays) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(dialCx, poleTopY);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(7, 13, 24, 0.82)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
      ctx.lineWidth = 1.2;
      roundRectPath(ctx, 14, 14, 186, 48, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11.5px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`⏰ ${solar.timeText} (${solar.periodLabel})`, 24, 33);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`📐 高度 ${solar.altDeg.toFixed(1)}° · 方位 ${solar.sunAzimuthDeg.toFixed(0)}°`, 24, 51);
      ctx.restore();
    }

    this.drawGlowingSun(ctx, sunX, sunY, 22, true);
  }

  getShadowTipPoint(solar) {
    const visualLen = clamp(solar.shadowLengthM * 64, 22, 186);
    const tx = SOLAR_SKY.dialCx + solar.shadowDirX * visualLen;
    const ty = SOLAR_SKY.dialCy + solar.shadowDirY * visualLen * 0.52;
    return { x: tx, y: ty };
  }

  drawShadowWedgePath(ctx, x0, y0, x1, y1, halfW) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    ctx.beginPath();
    ctx.moveTo(x0 + nx * 0.55, y0 + ny * 0.55);
    ctx.lineTo(x1 + nx * 0.9, y1 + ny * 0.9);
    ctx.lineTo(x1 - nx * 0.9, y1 - ny * 0.9);
    ctx.lineTo(x0 - nx * 0.55, y0 - ny * 0.55);
    ctx.closePath();
  }

  drawCloud(ctx, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.arc(16, -6, 20, 0, Math.PI * 2);
    ctx.arc(36, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawCompassTag(ctx, x, y, label, color) {
    ctx.fillStyle = color;
    ctx.font = '900 11.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
    ctx.textBaseline = 'alphabetic';
  }

  drawGlowingSun(ctx, x, y, r, showHandle = false) {
    ctx.save();
    const glow = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 2.5);
    glow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
    glow.addColorStop(0.45, 'rgba(251, 191, 36, 0.45)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.5, 0, Math.PI * 2);
    ctx.fill();

    const spin = this.reducedMotion ? 0 : this.time * 0.45;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 12; i++) {
      const a = spin + (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3));
      ctx.lineTo(x + Math.cos(a) * (r + 8), y + Math.sin(a) * (r + 8));
      ctx.stroke();
    }

    const core = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 2, x, y, r);
    core.addColorStop(0, '#fffbeb');
    core.addColorStop(0.6, '#fde047');
    core.addColorStop(1, '#f59e0b');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    if (showHandle) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 11, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 场景 2：手影小剧场（相似三角形光学） ====================
  renderLampScene(ctx, lamp) {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(0.65, '#1e1b4b');
    bg.addColorStop(1, '#312e81');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#7f1d1d';
    for (let x = 0; x < W; x += 64) {
      ctx.beginPath();
      ctx.arc(x + 32, 0, 36, 0, Math.PI);
      ctx.fill();
    }

    const { screenX, screenW, centerY, pxPerCm, railY } = LAMP_BENCH;
    const handX = screenX - lamp.handToScreenCm * pxPerCm;
    const lampNozzleX = clamp(handX - lamp.lampDistCm * pxPerCm, LAMP_BENCH.minLampX, handX - 42);

    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 28, railY, screenX - 24, 26, 8);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (let cm = 0; cm <= 75; cm += 10) {
      const tx = screenX - cm * pxPerCm;
      if (tx < 38) break;
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(tx, railY);
      ctx.lineTo(tx, railY + 8);
      ctx.stroke();
      ctx.fillText(`${cm}`, tx, railY + 20);
    }

    const heightPxPerCm = 4.6;
    const objHalfH = (lamp.objectHeightCm * heightPxPerCm) / 2;
    const shadowHalfH = clamp((lamp.shadowHeightCm * heightPxPerCm) / 2, objHalfH, 128);

    const beamGrad = ctx.createLinearGradient(lampNozzleX, centerY, screenX, centerY);
    beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.58)');
    beamGrad.addColorStop(0.55, 'rgba(253, 224, 71, 0.22)');
    beamGrad.addColorStop(1, 'rgba(253, 224, 71, 0.14)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(lampNozzleX, centerY - 10);
    ctx.lineTo(screenX, 52);
    ctx.lineTo(screenX, 314);
    ctx.lineTo(lampNozzleX, centerY + 10);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.beginPath();
    ctx.moveTo(handX, centerY - objHalfH);
    ctx.lineTo(screenX, centerY - shadowHalfH);
    ctx.lineTo(screenX, centerY + shadowHalfH);
    ctx.lineTo(handX, centerY + objHalfH);
    ctx.closePath();
    ctx.fill();

    const screenMidX = screenX + screenW / 2;
    ctx.save();
    ctx.fillStyle = '#fefce8';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    roundRectPath(ctx, screenX, 46, screenW, 272, 10);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    roundRectPath(ctx, screenX + 2, 48, screenW - 4, 268, 8);
    ctx.clip();
    const shadowScale = (shadowHalfH * 2) / 56;
    ctx.shadowColor = 'rgba(15, 23, 42, 0.65)';
    ctx.shadowBlur = Math.round((1 - lamp.sharpness) * 14);
    this.drawPuppetSilhouette(ctx, screenMidX, centerY, shadowScale, this.lab.puppetId, '#1e293b');
    ctx.restore();

    const cfg = this.currentConfig();
    if (!this.isSandbox && cfg.targetShadowRange) {
      const [minCm, maxCm] = cfg.targetShadowRange;
      const targetMidHalfH = ((minCm + maxCm) * 0.5 * heightPxPerCm) / 2;
      const inZone = lamp.shadowHeightCm >= minCm && lamp.shadowHeightCm <= maxCm;
      ctx.strokeStyle = inZone ? '#16a34a' : '#22c55e';
      ctx.lineWidth = inZone ? 3 : 2;
      ctx.setLineDash(inZone ? [] : [5, 4]);
      ctx.strokeRect(screenX + 8, centerY - targetMidHalfH, screenW - 16, targetMidHalfH * 2);
      ctx.setLineDash([]);
      ctx.fillStyle = inZone ? '#15803d' : '#16a34a';
      ctx.font = 'bold 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(inZone ? '✅ 大小达标!' : '🎯 目标框', screenMidX, centerY - targetMidHalfH - 6);
    }

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`影高 ${lamp.shadowHeightCm.toFixed(1)} cm`, screenMidX, 38);
    ctx.restore();

    if (this.showRays) {
      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(lampNozzleX, centerY);
      ctx.lineTo(screenX, centerY - shadowHalfH);
      ctx.moveTo(lampNozzleX, centerY);
      ctx.lineTo(screenX, centerY + shadowHalfH);
      ctx.stroke();

      ctx.setLineDash([]);
      this.drawMeasureBar(ctx, lampNozzleX, handX, 286, `光源→手影 ${lamp.lampDistCm} cm`, '#fcd34d');
      this.drawMeasureBar(ctx, handX, screenX, 286, `手影→幕布 ${lamp.handToScreenCm} cm`, '#93c5fd');
      ctx.restore();
    }

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(handX, centerY + objHalfH);
    ctx.lineTo(handX, railY);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    roundRectPath(ctx, handX - 16, railY - 8, 32, 10, 4);
    ctx.fill();

    this.drawPuppetSilhouette(ctx, handX, centerY, (objHalfH * 2) / 56, this.lab.puppetId, '#f97316', '#fed7aa');
    ctx.fillStyle = '#fdba74';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${PUPPET_LABELS[this.lab.puppetId] || '🐰 小白兔'} (${lamp.objectHeightCm}cm)`, handX, centerY - objHalfH - 10);

    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(lampNozzleX - 24, centerY + 14);
    ctx.lineTo(lampNozzleX - 24, railY);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, lampNozzleX - 40, railY - 9, 32, 11, 5);
    ctx.fill();

    const bodyX = lampNozzleX - 54;
    const lampGrad = ctx.createLinearGradient(bodyX, centerY - 14, bodyX, centerY + 14);
    lampGrad.addColorStop(0, '#fbbf24');
    lampGrad.addColorStop(0.5, '#f59e0b');
    lampGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = lampGrad;
    roundRectPath(ctx, bodyX, centerY - 12, 40, 24, 6);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(lampNozzleX - 14, centerY - 12);
    ctx.lineTo(lampNozzleX, centerY - 18);
    ctx.lineTo(lampNozzleX, centerY + 18);
    ctx.lineTo(lampNozzleX - 14, centerY + 12);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.ellipse(lampNozzleX, centerY, 4, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⇄ 拖动手电筒', lampNozzleX - 24, centerY - 26);
    ctx.restore();
  }

  drawMeasureBar(ctx, x1, x2, y, label, color) {
    if (x2 - x1 < 24) return;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1 + 3, y);
    ctx.lineTo(x2 - 3, y);
    ctx.moveTo(x1 + 3, y - 5);
    ctx.lineTo(x1 + 3, y + 5);
    ctx.moveTo(x2 - 3, y - 5);
    ctx.lineTo(x2 - 3, y + 5);
    ctx.stroke();
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, (x1 + x2) / 2, y - 7);
  }

  drawPuppetSilhouette(ctx, cx, cy, scale, puppetId, fillColor, strokeColor = null) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = fillColor;
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.6 / Math.max(0.5, scale);
    }

    ctx.beginPath();
    if (puppetId === 'bird') {
      ctx.moveTo(0, 6);
      ctx.bezierCurveTo(-12, -2, -26, -24, -10, -28);
      ctx.bezierCurveTo(-2, -16, 4, -8, 12, -14);
      ctx.bezierCurveTo(22, -22, 26, -4, 14, 4);
      ctx.lineTo(24, 6);
      ctx.lineTo(13, 12);
      ctx.bezierCurveTo(8, 22, -10, 28, -20, 22);
      ctx.bezierCurveTo(-12, 14, -8, 10, 0, 6);
      ctx.closePath();
    } else if (puppetId === 'dog') {
      ctx.moveTo(-14, 28);
      ctx.lineTo(-14, 6);
      ctx.bezierCurveTo(-18, -8, -14, -24, -4, -26);
      ctx.bezierCurveTo(2, -28, 6, -16, 4, -10);
      ctx.lineTo(18, -8);
      ctx.bezierCurveTo(24, -6, 24, 4, 15, 6);
      ctx.lineTo(8, 8);
      ctx.bezierCurveTo(8, 16, 12, 22, 10, 28);
      ctx.closePath();
    } else {
      const drawPart = (fn) => {
        ctx.beginPath();
        fn();
        ctx.fill();
        if (strokeColor) ctx.stroke();
      };
      drawPart(() => ctx.ellipse(-3, -18, 3.6, 10, -0.18, 0, Math.PI * 2));
      drawPart(() => ctx.ellipse(5, -18, 3.6, 10, 0.22, 0, Math.PI * 2));
      drawPart(() => ctx.arc(-12, 18, 4.5, 0, Math.PI * 2));
      drawPart(() => ctx.ellipse(0, 14, 12.5, 14, 0, 0, Math.PI * 2));
      drawPart(() => ctx.arc(2, -2, 9.5, 0, Math.PI * 2));
      ctx.restore();
      return;
    }
    ctx.fill();
    if (strokeColor) ctx.stroke();
    ctx.restore();
  }

  // ==================== 场景 3：月相轨道观察站（双视窗） ====================
  renderLunarScene(ctx, lunar) {
    this.drawSpaceBackdrop(ctx);

    this.drawPanelCard(ctx, 10, 10, SPACE_VIEW.leftW - 14, H - 20, '🌌 太空俯视图（太阳光从左侧射来）');
    this.drawLeftSunLimb(ctx, 12, 56, H - 56, this.showRays);

    const { earthX, earthY, lunarOrbitR } = SPACE_VIEW;
    const rad = (lunar.angleDeg * Math.PI) / 180;
    const moonX = earthX - lunarOrbitR * Math.cos(rad);
    const moonY = earthY + lunarOrbitR * Math.sin(rad);

    ctx.save();
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(earthX, earthY, lunarOrbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    [0, 90, 180, 270].forEach((deg) => {
      const r = (deg * Math.PI) / 180;
      const dx = earthX - lunarOrbitR * Math.cos(r);
      const dy = earthY + lunarOrbitR * Math.sin(r);
      ctx.fillStyle = 'rgba(165, 180, 252, 0.55)';
      ctx.beginPath();
      ctx.arc(dx, dy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });

    if (this.showRays) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(earthX, earthY);
      ctx.lineTo(moonX, moonY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    this.drawEarthSphere(ctx, earthX, earthY, 26);
    this.drawSpaceMoonSphere(ctx, moonX, moonY, 15, true);

    ctx.fillStyle = 'rgba(199, 210, 254, 0.8)';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('↺ 拖动月球沿轨道转动', earthX, H - 22);

    this.drawPanelCard(ctx, SPACE_VIEW.leftW + 4, 10, W - SPACE_VIEW.leftW - 14, H - 20, '🔭 地球夜空望远镜');

    const { scopeCx, scopeCy, scopeR } = SPACE_VIEW;
    this.drawTelescopeFrame(ctx, scopeCx, scopeCy, scopeR, '#020617');

    ctx.save();
    ctx.beginPath();
    ctx.arc(scopeCx, scopeCy, scopeR - 3, 0, Math.PI * 2);
    ctx.clip();
    this.drawScopeStars(ctx, scopeCx, scopeCy, scopeR);
    this.drawAccurateLunarDisc(ctx, scopeCx, scopeCy, 52, lunar.angleDeg);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(30, 27, 75, 0.88)';
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.5)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, SPACE_VIEW.leftW + 14, 268, W - SPACE_VIEW.leftW - 32, 86, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.font = '900 16px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lunar.name, scopeCx, 293, 188);

    const barX = SPACE_VIEW.leftW + 30;
    const barW = W - SPACE_VIEW.leftW - 64;
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, barX, 304, barW, 10, 5);
    ctx.fill();
    if (lunar.illuminationPct > 0) {
      ctx.fillStyle = '#facc15';
      roundRectPath(ctx, barX, 304, Math.max(8, (barW * lunar.illuminationPct) / 100), 10, 5);
      ctx.fill();
    }

    ctx.fillStyle = '#e0e7ff';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.fillText(`亮面 ${lunar.illuminationPct}% · ${lunar.lunarDay}`, scopeCx, 332, 188);
    const sideHint = lunar.litSide === 'right'
      ? '北半球观察：亮面在右侧'
      : lunar.litSide === 'left'
        ? '北半球观察：亮面在左侧'
        : lunar.litSide === 'full'
          ? '整个朝地半球全部被照亮'
          : '月球暗面朝向地球';
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.fillText(sideHint, scopeCx, 347, 188);
    ctx.restore();
  }

  // ==================== 场景 4：日食与月食天文台（双视窗） ====================
  renderEclipseScene(ctx, ec) {
    this.drawSpaceBackdrop(ctx);

    this.drawPanelCard(ctx, 10, 10, SPACE_VIEW.leftW - 14, H - 20, '🌌 三球本影几何沙盘（可拖动月球）');

    const sx = 42;
    const sy = SPACE_VIEW.eclipseEarthY;
    const sr = 28;
    const ex = SPACE_VIEW.eclipseEarthX;
    const ey = SPACE_VIEW.eclipseEarthY;
    const er = 21;

    const orbitR = clamp(SPACE_VIEW.eclipseBaseOrbitR + (ec.moonDistScale - 1.0) * 155, 62, 110);
    const rad = (ec.moonAngleDeg * Math.PI) / 180;
    const mx = ex - orbitR * Math.cos(rad);
    const my = ey + orbitR * Math.sin(rad);
    const mr = 12;

    this.drawGlowingSun(ctx, sx, sy, sr, false);

    if (this.showRays) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
      ctx.beginPath();
      ctx.moveTo(ex, ey - er);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey - er - 22);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey + er + 22);
      ctx.lineTo(ex, ey + er);
      ctx.closePath();
      ctx.fill();

      const umbraGrad = ctx.createLinearGradient(ex, ey, SPACE_VIEW.leftW - 10, ey);
      umbraGrad.addColorStop(0, 'rgba(2, 6, 23, 0.92)');
      umbraGrad.addColorStop(0.65, ec.type === 'totalLunar' ? 'rgba(127, 29, 29, 0.72)' : 'rgba(15, 23, 42, 0.78)');
      umbraGrad.addColorStop(1, 'rgba(15, 23, 42, 0.25)');
      ctx.fillStyle = umbraGrad;
      ctx.beginPath();
      ctx.moveTo(ex, ey - er + 1);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey - 5);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey + 5);
      ctx.lineTo(ex, ey + er - 1);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(248, 113, 113, 0.72)';
      ctx.font = 'bold 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('地球本影区', ex + 76, ey - 18);
      ctx.restore();
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.48)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(ex, ey, orbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (this.showRays && mx < ex - 10) {
      ctx.save();
      const coneLen = SPACE_VIEW.eclipseBaseOrbitR - er + 8;
      const tipX = mx + coneLen;
      const tiltShiftY = ec.alignmentOffsetDeg * 2.1;
      const tipY = my + tiltShiftY;

      ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
      ctx.beginPath();
      ctx.moveTo(mx, my - mr);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(mx, my + mr);
      ctx.closePath();
      ctx.fill();

      if (ec.moonDistScale > 1.0 && Math.abs(my - ey) < 26) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(ex, tipY - 8);
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(ex, tipY + 8);
        ctx.stroke();
      }
      ctx.restore();
    }

    this.drawEarthSphere(ctx, ex, ey, er);
    if (ec.type === 'totalSolar') {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
      ctx.beginPath();
      ctx.arc(ex - er + 3, ey, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (ec.type === 'totalLunar') {
      ctx.save();
      const redGlow = ctx.createRadialGradient(mx, my, 2, mx, my, mr + 8);
      redGlow.addColorStop(0, '#ef4444');
      redGlow.addColorStop(0.7, '#991b1b');
      redGlow.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = redGlow;
      ctx.beginPath();
      ctx.arc(mx, my, mr + 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b91c1c';
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } else {
      this.drawSpaceMoonSphere(ctx, mx, my, mr, true);
    }

    this.drawAlignmentMiniMeter(ctx, 20, 294, 368, 64, ec);

    const scopeTitle = ec.viewTarget === 'sun' ? '🔭 望远镜：观测太阳' : '🔭 望远镜：观测满月';
    this.drawPanelCard(ctx, SPACE_VIEW.leftW + 4, 10, W - SPACE_VIEW.leftW - 14, H - 20, scopeTitle);

    const { scopeCx, scopeCy, scopeR } = SPACE_VIEW;
    const skyBg = ec.viewTarget === 'sun'
      ? lerpColor([56, 189, 248], [6, 10, 30], ec.skyDarkness)
      : '#020617';
    this.drawTelescopeFrame(ctx, scopeCx, scopeCy, scopeR, skyBg);

    ctx.save();
    ctx.beginPath();
    ctx.arc(scopeCx, scopeCy, scopeR - 3, 0, Math.PI * 2);
    ctx.clip();

    if (ec.viewTarget === 'sun') {
      this.renderSolarEclipseTelescope(ctx, scopeCx, scopeCy, scopeR, ec);
    } else {
      this.renderLunarEclipseTelescope(ctx, scopeCx, scopeCy, scopeR, ec);
    }
    ctx.restore();

    ctx.save();
    const cardBg = ec.type === 'totalLunar'
      ? 'rgba(127, 29, 29, 0.88)'
      : ec.type === 'totalSolar' || ec.type === 'annularSolar'
        ? 'rgba(49, 46, 129, 0.92)'
        : 'rgba(15, 23, 42, 0.86)';
    ctx.fillStyle = cardBg;
    ctx.strokeStyle = ec.type !== 'none' ? '#fbbf24' : 'rgba(129, 140, 248, 0.45)';
    ctx.lineWidth = ec.type !== 'none' ? 2 : 1.3;
    roundRectPath(ctx, SPACE_VIEW.leftW + 14, 268, W - SPACE_VIEW.leftW - 32, 86, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ec.type !== 'none' ? '#fde047' : '#e2e8f0';
    ctx.font = '900 15.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ec.badge, scopeCx, 293, 188);

    ctx.fillStyle = '#e0e7ff';
    ctx.font = 'bold 11.5px -apple-system, sans-serif';
    ctx.fillText(`三球排布：${ec.alignmentOrder}`, scopeCx, 316, 188);

    const subInfo = ec.type === 'totalSolar'
      ? '月球本影落地球 · 现日冕钻石环'
      : ec.type === 'annularSolar'
        ? '月球较远视直径小 · 现金色火环'
        : ec.type === 'partialSolar'
          ? '轨道略有偏移 · 太阳缺了一口'
          : ec.type === 'totalLunar'
            ? '月球进地球本影 · 折射成红月亮'
            : '调节轨道角与倾角，三球排一线';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.fillText(subInfo, scopeCx, 339, 188);
    ctx.restore();
  }

  drawAlignmentMiniMeter(ctx, x, y, w, h, ec) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
    ctx.lineWidth = 1.2;
    roundRectPath(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#c7d2fe';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📐 侧视白道倾角（上下高度对齐）', x + 10, y + 16);

    const cy = y + 40;
    ctx.strokeStyle = ec.type !== 'none' ? '#4ade80' : 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x + 28, cy);
    ctx.lineTo(x + w - 24, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(x + 36, cy, 9, 0, Math.PI * 2);
    ctx.fill();

    const earthSideX = x + 210;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(earthSideX, cy, 7, 0, Math.PI * 2);
    ctx.fill();

    const rad = (ec.moonAngleDeg * Math.PI) / 180;
    const moonSideX = earthSideX - Math.cos(rad) * 78;
    const moonSideY = cy + (ec.alignmentOffsetDeg / 15) * 17;
    ctx.fillStyle = ec.type === 'totalLunar' ? '#ef4444' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(moonSideX, moonSideY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = Math.abs(ec.alignmentOffsetDeg) <= 5 ? '#86efac' : '#fde68a';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      `倾角 ${ec.alignmentOffsetDeg >= 0 ? '+' : ''}${ec.alignmentOffsetDeg}°`,
      x + w - 10,
      y + 16,
    );
    ctx.restore();
  }

  renderSolarEclipseTelescope(ctx, cx, cy, scopeR, ec) {
    if (ec.skyDarkness > 0.45) {
      ctx.save();
      ctx.globalAlpha = clamp((ec.skyDarkness - 0.45) * 1.8, 0, 1);
      this.drawScopeStars(ctx, cx, cy, scopeR);
      ctx.restore();
    }

    const sunR = 40;
    if (ec.type === 'totalSolar') {
      ctx.save();
      const corona = ctx.createRadialGradient(cx, cy, sunR * 0.9, cx, cy, scopeR * 0.95);
      corona.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      corona.addColorStop(0.28, 'rgba(224, 242, 254, 0.52)');
      corona.addColorStop(0.65, 'rgba(129, 140, 248, 0.18)');
      corona.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(cx, cy, scopeR * 0.95, 0, Math.PI * 2);
      ctx.fill();

      const pulse = this.reducedMotion ? 0 : Math.sin(this.time * 2.4) * 3;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.45)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8 + (this.reducedMotion ? 0 : this.time * 0.06);
        const len = sunR + 18 + (i % 3) * 10 + pulse;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * sunR, cy + Math.sin(a) * sunR);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    const sunGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, sunR + 10);
    sunGrad.addColorStop(0, '#fffbeb');
    sunGrad.addColorStop(0.75, '#fde047');
    sunGrad.addColorStop(0.95, '#f59e0b');
    sunGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, sunR + 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = ec.type === 'annularSolar' ? '#fbbf24' : '#fef08a';
    ctx.beginPath();
    ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
    ctx.fill();

    let signedAngle = ec.moonAngleDeg;
    if (signedAngle > 180) signedAngle -= 360;
    const moonR = ec.type === 'totalSolar'
      ? Math.max(sunR + 2, sunR * ec.moonApparentRatio)
      : ec.type === 'annularSolar'
        ? Math.min(sunR - 6.5, sunR * ec.moonApparentRatio)
        : sunR * ec.moonApparentRatio;

    let dx = signedAngle * 6.5;
    let dy = ec.alignmentOffsetDeg * 6.8;
    if (ec.type === 'totalSolar' || ec.type === 'annularSolar') {
      dx = (signedAngle / 8) * 3.5;
      dy = (ec.alignmentOffsetDeg / 5) * 3.5;
    } else if (ec.type === 'partialSolar') {
      dx = (signedAngle / 8) * 14;
      const signY = ec.alignmentOffsetDeg >= 0 ? 1 : -1;
      const frac = clamp((Math.abs(ec.alignmentOffsetDeg) - 5) / 7, 0, 1);
      dy = signY * lerp(26, 62, frac);
    } else {
      const dist = Math.hypot(dx, dy);
      const minMiss = sunR + moonR + 12;
      if (dist < minMiss) {
        const ang = dist > 0.1 ? Math.atan2(dy, dx) : Math.PI / 2;
        dx = Math.cos(ang) * minMiss;
        dy = Math.sin(ang) * minMiss;
      }
    }

    ctx.fillStyle = '#030712';
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, moonR, 0, Math.PI * 2);
    ctx.fill();

    if (ec.type === 'totalSolar') {
      const glintA = -Math.PI / 4;
      const gx = cx + Math.cos(glintA) * (sunR + 1);
      const gy = cy + Math.sin(glintA) * (sunR + 1);
      const flare = ctx.createRadialGradient(gx, gy, 1, gx, gy, 18);
      flare.addColorStop(0, '#ffffff');
      flare.addColorStop(0.4, 'rgba(254, 249, 195, 0.8)');
      flare.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = flare;
      ctx.beginPath();
      ctx.arc(gx, gy, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    if (ec.type === 'annularSolar') {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, sunR + 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  renderLunarEclipseTelescope(ctx, cx, cy, scopeR, ec) {
    this.drawScopeStars(ctx, cx, cy, scopeR);

    const umbraR = 54;
    ctx.save();
    ctx.fillStyle = 'rgba(127, 29, 29, 0.22)';
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, umbraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(252, 165, 165, 0.72)';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('地球本影圈', cx, cy - umbraR - 6);
    ctx.restore();

    const angleDiff = ec.moonAngleDeg - 180;
    const moonR = 32;
    let dx = clamp(angleDiff * 6.0, -scopeR - 24, scopeR + 24);
    let dy = ec.alignmentOffsetDeg * 6.5;
    if (ec.type === 'totalLunar') {
      dx = (angleDiff / 8) * 14;
      dy = (ec.alignmentOffsetDeg / 6) * 14;
    } else {
      const dist = Math.hypot(dx, dy);
      const minOutside = umbraR + moonR * 0.45;
      if (dist < minOutside) {
        const ang = dist > 0.1 ? Math.atan2(dy, dx) : Math.PI / 2;
        dx = Math.cos(ang) * minOutside;
        dy = Math.sin(ang) * minOutside;
      }
    }
    const mx = cx + dx;
    const my = cy + dy;

    if (ec.type === 'totalLunar') {
      ctx.save();
      const bloodHalo = ctx.createRadialGradient(mx, my, moonR * 0.5, mx, my, moonR * 1.55);
      bloodHalo.addColorStop(0, 'rgba(239, 68, 68, 0.65)');
      bloodHalo.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = bloodHalo;
      ctx.beginPath();
      ctx.arc(mx, my, moonR * 1.55, 0, Math.PI * 2);
      ctx.fill();

      const moonGrad = ctx.createRadialGradient(mx - 8, my - 8, 4, mx, my, moonR);
      moonGrad.addColorStop(0, '#f97316');
      moonGrad.addColorStop(0.55, '#dc2626');
      moonGrad.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = moonGrad;
      ctx.beginPath();
      ctx.arc(mx, my, moonR, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, moonR, 0, Math.PI * 2);
      ctx.clip();
      for (const c of MOON_CRATERS) {
        ctx.fillStyle = `rgba(69, 10, 10, ${c.alpha * 1.4})`;
        ctx.beginPath();
        ctx.arc(mx + c.x * moonR, my + c.y * moonR, c.r * moonR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();
    } else {
      this.drawAccurateLunarDisc(ctx, mx, my, moonR, 180);
    }
  }

  // ==================== 共用深空与天体绘制工具 ====================
  drawSpaceBackdrop(ctx) {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#030712');
    bg.addColorStop(0.55, '#0b1322');
    bg.addColorStop(1, '#171d38');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const neb = ctx.createRadialGradient(220, 190, 20, 220, 190, 240);
    neb.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
    neb.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);

    for (const st of STARS) {
      const twinkle = this.reducedMotion ? 0.72 : 0.45 + 0.45 * Math.sin(this.time * 1.9 + st.phase);
      ctx.fillStyle = `rgba(248, 250, 252, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawPanelCard(ctx, x, y, w, h, title) {
    ctx.save();
    ctx.fillStyle = 'rgba(11, 19, 34, 0.56)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.32)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 11.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + w / 2, y + 20, w - 16);
    ctx.restore();
  }

  drawLeftSunLimb(ctx, x, yTop, yBot, drawRays) {
    ctx.save();
    const cy = (yTop + yBot) / 2;
    const sunGrad = ctx.createRadialGradient(x - 10, cy, 8, x - 10, cy, 72);
    sunGrad.addColorStop(0, '#fffbeb');
    sunGrad.addColorStop(0.45, '#fde047');
    sunGrad.addColorStop(0.8, 'rgba(245, 158, 11, 0.5)');
    sunGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(x - 10, cy, 72, -Math.PI / 2, Math.PI / 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('☀️ 太阳', x + 6, yTop + 6);

    if (drawRays) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.34)';
      ctx.fillStyle = 'rgba(253, 224, 71, 0.48)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 6; i++) {
        const ry = lerp(yTop + 26, yBot - 20, i / 5);
        ctx.beginPath();
        ctx.moveTo(x + 14, ry);
        ctx.lineTo(x + 74, ry);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 76, ry);
        ctx.lineTo(x + 68, ry - 4);
        ctx.lineTo(x + 68, ry + 4);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawEarthSphere(ctx, x, y, r) {
    ctx.save();
    const halo = ctx.createRadialGradient(x, y, r * 0.85, x, y, r * 1.4);
    halo.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#0284c7';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.35, y - r * 0.2, r * 0.36, r * 0.24, -0.3, 0, Math.PI * 2);
    ctx.ellipse(x - r * 0.15, y + r * 0.34, r * 0.28, r * 0.2, 0.2, 0, Math.PI * 2);
    ctx.ellipse(x + r * 0.34, y - r * 0.08, r * 0.3, r * 0.34, 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(x, y - r, r, r * 2);

    ctx.restore();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('地球', x, y + r + 14);
  }

  drawSpaceMoonSphere(ctx, x, y, r, draggable = false) {
    ctx.save();
    if (draggable) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(x - r, y - r, r, r * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, y - r, r, r * 2);
    ctx.restore();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawTelescopeFrame(ctx, cx, cy, r, bgColor) {
    ctx.save();
    const rim = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rim.addColorStop(0, '#38bdf8');
    rim.addColorStop(0.5, '#312e81');
    rim.addColorStop(1, '#f59e0b');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - r + 8, cy);
    ctx.lineTo(cx + r - 8, cy);
    ctx.moveTo(cx, cy - r + 8);
    ctx.lineTo(cx, cy + r - 8);
    ctx.stroke();
    ctx.restore();
  }

  drawScopeStars(ctx, cx, cy, r) {
    for (let i = 0; i < 24; i++) {
      const a = i * 2.39996;
      const dist = (((i * 37) % 100) / 100) * (r - 8);
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.75)';
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) * 0.45 + 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawAccurateLunarDisc(ctx, cx, cy, r, orbitAngleDeg) {
    const angle = normalizeAngleDeg(orbitAngleDeg);
    const rad = (angle * Math.PI) / 180;
    const c = Math.cos(rad);
    const illum = (1 - c) / 2;

    ctx.save();
    if (illum > 0.05) {
      const halo = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 1.48);
      halo.addColorStop(0, `rgba(254, 249, 195, ${(0.34 * illum).toFixed(2)})`);
      halo.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.48, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#141c33';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    for (const cr of MOON_CRATERS) {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.beginPath();
      ctx.arc(cx + cr.x * r, cy + cr.y * r, cr.r * r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (illum > 0.002) {
      ctx.save();
      ctx.beginPath();
      const steps = 64;
      const isWaxing = angle > 0 && angle <= 180;
      const limbSign = isWaxing ? 1 : -1;

      for (let i = 0; i <= steps; i++) {
        const t = -Math.PI / 2 + (i / steps) * Math.PI;
        const px = cx + limbSign * r * Math.cos(t);
        const py = cy + r * Math.sin(t);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = steps; i >= 0; i--) {
        const t = -Math.PI / 2 + (i / steps) * Math.PI;
        const px = cx + limbSign * r * c * Math.cos(t);
        const py = cy + r * Math.sin(t);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.clip();

      const litGrad = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.2, r * 0.1, cx, cy, r * 1.05);
      litGrad.addColorStop(0, '#fffef2');
      litGrad.addColorStop(0.65, '#fef3c7');
      litGrad.addColorStop(1, '#e5d4a1');
      ctx.fillStyle = litGrad;
      ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);

      for (const cr of MOON_CRATERS) {
        ctx.fillStyle = `rgba(148, 130, 96, ${cr.alpha})`;
        ctx.beginPath();
        ctx.arc(cx + cr.x * r, cy + cr.y * r, cr.r * r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__shadowEclipseLab = new ShadowEclipseLabGame();
});
