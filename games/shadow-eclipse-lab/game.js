// 日影、月相与日食实验室 (shadow-eclipse-lab) - 60fps 双视窗天文光学模拟与交互控制
import {
  DEFAULT_POLE_HEIGHT_M,
  DEFAULT_OBJECT_HEIGHT_CM,
  DEFAULT_HAND_TO_SCREEN_CM,
  normalizeAngleDeg,
  computeSolarShadow,
  computeLampShadow,
  computeLunarPhase,
  computeEclipseState,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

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
  lamp: '🔦 手影剧场',
  lunar: '🌙 月相观察',
  eclipse: '🌑 日月食台',
};

const PUPPET_LABELS = {
  rabbit: '🐰 小白兔',
  bird: '🦅 展翅鸟',
  dog: '🐶 小旺狗',
};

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

class ShadowEclipseLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showRays = true;
    this.autoPlay = false;

    this.lastEclipseType = 'none';
    this.lastPhaseId = null;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.draggingTarget = null; // 'sun' | 'lamp' | 'moon' | null

    this.bindDOM();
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

    return {
      scene: src.scene || 'solar',
      hour: Number.isFinite(Number(src.hour)) ? Number(src.hour) : 12,
      poleHeightM: Number.isFinite(Number(src.poleHeightM)) ? Number(src.poleHeightM) : DEFAULT_POLE_HEIGHT_M,
      lampDistCm: lampDist,
      objectHeightCm: Number.isFinite(Number(src.objectHeightCm)) ? Number(src.objectHeightCm) : DEFAULT_OBJECT_HEIGHT_CM,
      handToScreenCm: handToScreen,
      screenDistCm: screenDist,
      puppetId: src.puppetId || 'rabbit',
      orbitAngleDeg: Number.isFinite(Number(src.orbitAngleDeg)) ? normalizeAngleDeg(src.orbitAngleDeg) : 0,
      moonAngleDeg: Number.isFinite(Number(src.moonAngleDeg)) ? normalizeAngleDeg(src.moonAngleDeg) : 0,
      moonDistScale: Number.isFinite(Number(src.moonDistScale)) ? Number(src.moonDistScale) : 0.95,
      alignmentOffsetDeg: Number.isFinite(Number(src.alignmentOffsetDeg)) ? Number(src.alignmentOffsetDeg) : 0,
      visitedHours: Array.isArray(src.visitedHours) ? [...src.visitedHours] : [],
      visitedEclipses: Array.isArray(src.visitedEclipses) ? [...src.visitedEclipses] : [],
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    return this.isSandbox ? this.lab.scene : this.currentConfig().scene;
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

    this.elRaysToggle = document.getElementById('rays-toggle-btn');
    this.elAutoplayBtn = document.getElementById('autoplay-btn');
    this.elBadge1 = document.getElementById('status-badge-1');
    this.elBadge2 = document.getElementById('status-badge-2');
    this.elBadge3 = document.getElementById('status-badge-3');

    // 控件组
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');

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

    const dpr = Math.min(2, window.devicePixelRatio || 1);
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
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.elRaysToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleRays();
    });

    this.elAutoplayBtn.addEventListener('click', () => {
      sound.playClick();
      this.setAutoPlay(!this.autoPlay);
    });

    // 沙盒切换 4 大天文实验台
    this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.scene = btn.dataset.bench;
        this.setAutoPlay(false);
        this.syncControlsVisibility();
        this.syncUI();
      });
    });

    // 太阳时刻滑块 & 步进
    this.elSunHourSlider.addEventListener('input', () => {
      this.setAutoPlay(false);
      this.setSolarHour(Number(this.elSunHourSlider.value), true);
    });
    this.elSunHourDec.addEventListener('click', () => {
      this.setAutoPlay(false);
      this.setSolarHour(this.lab.hour - 0.5, true);
    });
    this.elSunHourInc.addEventListener('click', () => {
      this.setAutoPlay(false);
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
      this.setAutoPlay(false);
      this.setMoonOrbit(Number(this.elMoonOrbitSlider.value), true);
    });
    this.elMoonOrbitDec.addEventListener('click', () => {
      this.setAutoPlay(false);
      this.setMoonOrbit(this.getActiveMoonAngle() - 15, true);
    });
    this.elMoonOrbitInc.addEventListener('click', () => {
      this.setAutoPlay(false);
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

    // 画布直接拖拽交互（指针事件统一支持鼠标与触屏）
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
    window.addEventListener('pointerup', () => this.onCanvasPointerUp());
    window.addEventListener('pointercancel', () => this.onCanvasPointerUp());

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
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

  setAutoPlay(enabled) {
    this.autoPlay = Boolean(enabled) && !this.reducedMotion;
    this.elAutoplayBtn.classList.toggle('active', this.autoPlay);
    this.elAutoplayBtn.setAttribute('aria-pressed', String(this.autoPlay));
    this.elAutoplayBtn.textContent = this.autoPlay ? '⏸ 暂停延时' : '▶ 延时演示';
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
        this.setAutoPlay(false);
        this.canvas.classList.add('dragging');
        this.canvas.setPointerCapture?.(e.pointerId);
        this.dragSunTo(pt.x);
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
        this.setAutoPlay(false);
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

  dragLampTo(x) {
    const handX = LAMP_BENCH.screenX - this.lab.handToScreenCm * LAMP_BENCH.pxPerCm;
    const distCm = (handX - x) / LAMP_BENCH.pxPerCm;
    this.setLampDist(distCm, true);
  }

  dragMoonTo(x, y, scene) {
    const cx = scene === 'eclipse' ? SPACE_VIEW.eclipseEarthX : SPACE_VIEW.earthX;
    const cy = scene === 'eclipse' ? SPACE_VIEW.eclipseEarthY : SPACE_VIEW.earthY;
    // 轨道坐标 x = cx - R*cos(rad), y = cy + R*sin(rad) => rad = atan2(y - cy, -(x - cx))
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
    if (e.key === ' ' && this.isSandbox && (scene === 'solar' || scene === 'lunar')) {
      e.preventDefault();
      sound.playClick();
      this.setAutoPlay(!this.autoPlay);
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (scene === 'solar' && (this.isSandbox || controls.includes('sunHour'))) {
        e.preventDefault();
        this.setAutoPlay(false);
        this.setSolarHour(this.lab.hour + dir * 0.5, true);
      } else if (scene === 'lamp' && (this.isSandbox || controls.includes('lampDist'))) {
        e.preventDefault();
        this.setLampDist(this.lab.lampDistCm + dir * 2, true);
      } else if ((scene === 'lunar' || scene === 'eclipse') && (this.isSandbox || controls.includes('moonOrbit'))) {
        e.preventDefault();
        this.setAutoPlay(false);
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
    const level = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.setAutoPlay(false);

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
    this.setAutoPlay(false);

    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.lastEclipseType = computeEclipseState(this.lab).type;

    this.elQuestion.textContent = SANDBOX_MODE.question;
    this.elLevelTag.textContent = '🧪 自由实验台';
    this.elLevelTag.classList.add('sandbox');
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.setFeedback('自由探索模式！点上方一键奇观预设，或自由切换日晷、手影、月相和日月食实验台！', 'ok');
    this.renderNavigation();
    this.syncControlsVisibility();
    this.syncUI();

    if (announce) sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    sound.playClick();
    this.lab = this.cloneState({ ...this.lab, ...preset.state });
    this.setAutoPlay(Boolean(preset.autoPlay));
    this.lastEclipseType = computeEclipseState(this.lab).type;
    if (this.lab.scene === 'eclipse' && this.lastEclipseType !== 'none') {
      sound.playEclipseChord(this.lastEclipseType);
    }
    this.syncControlsVisibility();
    this.syncUI();
    this.setFeedback(`🧪 预设「${preset.label}」：${preset.tip}`, 'ok');
  }

  renderNavigation() {
    // 总星数统计
    const totalEarned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${totalEarned} / ${LEVELS.length * 3}`;

    // 篇章条 + 自由实验台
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

    // 关卡直选条 / 沙盒一键预设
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
    const controls = cfg.controls || [];

    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    this.elSandboxTele.hidden = !this.isSandbox;

    // 延时演示按钮仅在沙盒日晷/月相场景展示
    const canAutoplay = this.isSandbox && (scene === 'solar' || scene === 'lunar');
    this.elAutoplayBtn.hidden = !canAutoplay;
    if (!canAutoplay) this.setAutoPlay(false);

    this.elCtrlSunHour.hidden = !(scene === 'solar' && (this.isSandbox || controls.includes('sunHour')));
    this.elCtrlPoleHeight.hidden = !(this.isSandbox && scene === 'solar');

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
    const snap = computeLabSnapshot(this.lab, scene);

    // 沙盒场景按钮状态
    if (this.isSandbox) {
      this.elSandboxBenchVal.textContent = BENCH_LABELS[scene] || scene;
      this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bench === scene);
      });
    }

    // 同步各滑块与读数
    this.elSunHourSlider.value = String(this.lab.hour);
    this.elSunHourVal.textContent = `${snap.solar.timeText} · ${snap.solar.periodLabel}`;

    this.elPoleHeightSlider.value = String(this.lab.poleHeightM);
    this.elPoleHeightVal.textContent = `${this.lab.poleHeightM.toFixed(1)} m`;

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
    if (this.lab.moonDistScale < 0.97) {
      this.elMoonDistVal.textContent = `较近（×${this.lab.moonDistScale.toFixed(2)}）`;
    } else if (this.lab.moonDistScale > 1.03) {
      this.elMoonDistVal.textContent = `较远（×${this.lab.moonDistScale.toFixed(2)}）`;
    } else {
      this.elMoonDistVal.textContent = `中等（×${this.lab.moonDistScale.toFixed(2)}）`;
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

    // 顶部状态徽章 + 沙盒仪表盘
    this.updateStatusBadges(scene, snap);
    if (this.isSandbox) this.updateSandboxTelemetry(scene, snap);
  }

  updateStatusBadges(scene, snap) {
    this.elBadge1.className = 'status-pill';
    this.elBadge2.className = 'status-pill';
    this.elBadge3.className = 'status-pill';

    if (scene === 'solar') {
      this.elBadge1.classList.add('state-solar');
      this.elBadge2.classList.add('state-info');
      this.elBadge3.classList.add('state-accent');
      this.elBadge1.textContent = `☀️ 高度角 ${snap.solar.altDeg.toFixed(1)}°`;
      this.elBadge2.textContent = snap.solar.isHorizon ? '📏 影长 极长' : `📏 影长 ${snap.solar.shadowLengthM.toFixed(2)} m`;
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

  updateSandboxTelemetry(scene, snap) {
    let entries;
    if (scene === 'solar') {
      entries = [
        ['☀️ 太阳高度角', `${snap.solar.altDeg.toFixed(1)}°`],
        ['📏 日晷影长', snap.solar.isHorizon ? '地平极长' : `${snap.solar.shadowLengthM.toFixed(2)} m`],
        ['🧭 太阳方位', `${snap.solar.sunDirection} (${snap.solar.sunAzimuthDeg}°)`],
        ['🎯 影子朝向', `${snap.solar.shadowDirection} (${snap.solar.shadowAzimuthDeg}°)`],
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
      entries = [
        ['🔭 天象类型', snap.eclipse.name],
        ['🪐 三球排布', snap.eclipse.alignmentOrder],
        ['🌕 月球视大小比', `${snap.eclipse.moonApparentRatio.toFixed(2)} × 太阳`],
        ['📐 白道倾角偏移', `${snap.eclipse.alignmentOffsetDeg >= 0 ? '+' : ''}${snap.eclipse.alignmentOffsetDeg}°`],
      ];
    }

    entries.forEach(([k, v], i) => {
      this.elTeleK[i].textContent = k;
      this.elTeleV[i].textContent = v;
    });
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
    if (this.isSandbox) {
      const keepScene = this.lab.scene;
      this.lab = this.cloneState({ ...SANDBOX_MODE.initialState, scene: keepScene });
      this.setAutoPlay(false);
      this.syncControlsVisibility();
      this.syncUI();
      this.setFeedback('已重置当前自由实验台参数，继续探索吧！', '');
      return;
    }
    const level = LEVELS[this.levelIdx];
    this.lab = this.cloneState(level.initialState);
    this.elScienceCard.hidden = true;
    this.renderChoices(level);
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

    if (this.autoPlay && this.isSandbox && !this.draggingTarget) {
      const scene = this.activeScene();
      if (scene === 'solar') {
        let nextHour = this.lab.hour + dt * 1.15;
        if (nextHour > 18) nextHour = 6;
        this.lab.hour = Math.round(nextHour * 20) / 20;
        this.syncUI();
      } else if (scene === 'lunar') {
        this.lab.orbitAngleDeg = normalizeAngleDeg(this.lab.orbitAngleDeg + dt * 28);
        this.syncUI();
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const scene = this.activeScene();
    const snap = computeLabSnapshot(this.lab, scene);

    if (scene === 'solar') {
      this.renderSolarScene(ctx, snap.solar);
    } else if (scene === 'lamp') {
      this.renderLampScene(ctx, snap.lamp);
    } else if (scene === 'lunar') {
      this.renderLunarScene(ctx, snap.lunar);
    } else {
      this.renderEclipseScene(ctx, snap.eclipse);
    }
  }

  // ==================== 场景 1：阳光与日晷实验室 ====================
  renderSolarScene(ctx, solar) {
    const altFrac = clamp(solar.altDeg / 75, 0, 1);
    const progress = (solar.hour - 6) / 12;

    // 1. 天空动态渐变（朝霞/暮色 ↔ 晴朗正午蓝天）
    const skyTop = lerpColor([49, 46, 129], [14, 116, 214], Math.pow(altFrac, 0.72));
    const skyMid = lerpColor([234, 88, 12], [56, 189, 248], Math.pow(altFrac, 0.55));
    const skyBot = lerpColor([253, 186, 116], [224, 242, 254], Math.pow(altFrac, 0.6));

    const skyGrad = ctx.createLinearGradient(0, 0, 0, SOLAR_SKY.horizonY);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(0.58, skyMid);
    skyGrad.addColorStop(1, skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, SOLAR_SKY.horizonY);

    // 柔和漂浮云朵
    ctx.fillStyle = `rgba(255, 255, 255, ${lerp(0.45, 0.8, altFrac)})`;
    const drift = this.reducedMotion ? 0 : (this.time * 5) % (W + 120);
    this.drawCloud(ctx, ((110 + drift) % (W + 120)) - 60, 56, 0.9);
    this.drawCloud(ctx, ((430 + drift * 0.6) % (W + 120)) - 60, 82, 0.75);

    // 远山与天文小山丘
    ctx.fillStyle = lerpColor([88, 63, 115], [74, 165, 134], altFrac);
    ctx.beginPath();
    ctx.moveTo(0, SOLAR_SKY.horizonY);
    ctx.quadraticCurveTo(120, 166, 255, SOLAR_SKY.horizonY);
    ctx.quadraticCurveTo(415, 160, 550, SOLAR_SKY.horizonY);
    ctx.lineTo(W, SOLAR_SKY.horizonY);
    ctx.closePath();
    ctx.fill();

    // 太阳虚线轨迹弧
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

    // 东西南天空方位提示（正午太阳在最高点时自动避让，避免与日晕重叠）
    ctx.font = 'bold 11.5px -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'center';
    ctx.fillText('西 · 日落', SOLAR_SKY.westX, SOLAR_SKY.horizonY - 12);
    ctx.fillText('东 · 日出', SOLAR_SKY.eastX, SOLAR_SKY.horizonY - 12);
    if (Math.abs(solar.hour - 12) > 0.85) {
      ctx.fillText('正南高空', SOLAR_SKY.dialCx, 16);
    }

    // 2. 草地与石质日晷罗盘广场
    const groundGrad = ctx.createLinearGradient(0, SOLAR_SKY.horizonY, 0, H);
    groundGrad.addColorStop(0, lerpColor([113, 138, 92], [110, 210, 136], altFrac));
    groundGrad.addColorStop(1, lerpColor([63, 88, 60], [34, 150, 90], altFrac));
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, SOLAR_SKY.horizonY, W, H - SOLAR_SKY.horizonY);

    // 石质日晷圆盘（透视椭圆）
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

    // 同心影长标尺环
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.24)';
    ctx.lineWidth = 1.2;
    [0.35, 0.65, 0.9].forEach((k) => {
      ctx.beginPath();
      ctx.ellipse(dialCx, dialCy, dialRx * k, dialRy * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    });

    // 十字指南针线
    ctx.beginPath();
    ctx.moveTo(dialCx - dialRx + 14, dialCy);
    ctx.lineTo(dialCx + dialRx - 14, dialCy);
    ctx.moveTo(dialCx, dialCy - dialRy + 8);
    ctx.lineTo(dialCx, dialCy + dialRy - 8);
    ctx.stroke();

    // 罗盘方位标（上北下南、左西右东）
    this.drawCompassTag(ctx, dialCx, dialCy - dialRy + 12, '北 N', '#1e3a8a');
    this.drawCompassTag(ctx, dialCx, dialCy + dialRy - 12, '南 S', '#9a3412');
    this.drawCompassTag(ctx, dialCx - dialRx + 24, dialCy, '西 W', '#334155');
    this.drawCompassTag(ctx, dialCx + dialRx - 24, dialCy, '东 E', '#334155');
    ctx.restore();

    // 3. 第 3 关神秘侦探影子虚线印记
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

    // 4. 实时真实木杆影子
    const tip = this.getShadowTipPoint(solar);
    ctx.save();
    const shGrad = ctx.createLinearGradient(dialCx, dialCy, tip.x, tip.y);
    shGrad.addColorStop(0, 'rgba(15, 23, 42, 0.72)');
    shGrad.addColorStop(1, 'rgba(15, 23, 42, 0.36)');
    ctx.fillStyle = shGrad;
    this.drawShadowWedgePath(ctx, dialCx, dialCy, tip.x, tip.y, 7);
    ctx.fill();

    // 影端圆点标记
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. 日晷立杆（木杆 + 铜底座）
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

    // 杆顶金属球
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(dialCx, poleTopY, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // 5b. 影长清晰读数胶囊（绘制在立杆之上，正午自动避开木杆向右偏移，确保 100% 不被遮挡）
    ctx.save();
    const lenLabel = solar.isHorizon ? '影长：极长' : `影长 ${solar.shadowLengthM.toFixed(2)} m`;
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

    // 6. 太阳位置与发光太阳圆盘
    const sunX = SOLAR_SKY.eastX - progress * (SOLAR_SKY.eastX - SOLAR_SKY.westX);
    const sunY = SOLAR_SKY.horizonY - Math.sin(progress * Math.PI) * SOLAR_SKY.arcHeight;

    // 光线与太阳高度角引导线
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

      // 高度角示意角标
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      roundRectPath(ctx, 14, 14, 142, 48, 10);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 12px -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`⏰ 时刻：${solar.timeText} (${solar.periodLabel})`, 24, 33);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(`📐 太阳高度角：${solar.altDeg.toFixed(1)}°`, 24, 52);
      ctx.restore();
    }

    // 绘制可拖拽太阳
    this.drawGlowingSun(ctx, sunX, sunY, 22, true);
  }

  getShadowTipPoint(solar) {
    // 将真实物理影长优雅映射到透视椭圆日晷盘上（正午最短 ~22px，早晚最长 ~186px）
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

    // 旋转芒光
    const spin = this.reducedMotion ? 0 : this.time * 0.45;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 12; i++) {
      const a = spin + (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3));
      ctx.lineTo(x + Math.cos(a) * (r + 9), y + Math.sin(a) * (r + 9));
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
      ctx.arc(x, y, r + 13, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 场景 2：手影小剧场（相似三角形光学） ====================
  renderLampScene(ctx, lamp) {
    // 暗房剧场背景
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(0.65, '#1e1b4b');
    bg.addColorStop(1, '#312e81');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 剧场顶部幕幔装饰
    ctx.fillStyle = '#7f1d1d';
    for (let x = 0; x < W; x += 64) {
      ctx.beginPath();
      ctx.arc(x + 32, 0, 36, 0, Math.PI);
      ctx.fill();
    }

    const { screenX, screenW, centerY, pxPerCm, railY } = LAMP_BENCH;
    const handX = screenX - lamp.handToScreenCm * pxPerCm;
    const lampNozzleX = clamp(handX - lamp.lampDistCm * pxPerCm, LAMP_BENCH.minLampX, handX - 42);

    // 桌面光学滑轨
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 28, railY, screenX - 24, 26, 8);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 滑轨厘米刻度（以幕布为 0 向左标尺）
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

    // 物理高度像素换算：1 cm 高度 ≈ 4.6 px（30 cm 影高 ≈ 138 px，完整不裁切落在幕布中央）
    const heightPxPerCm = 4.6;
    const objHalfH = (lamp.objectHeightCm * heightPxPerCm) / 2;
    const shadowHalfH = clamp((lamp.shadowHeightCm * heightPxPerCm) / 2, objHalfH, 128);

    // 1. 发散光锥（手电筒射向幕布的柔和光束）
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

    // 物体背后形成的阴影锥（暗影区）
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.beginPath();
    ctx.moveTo(handX, centerY - objHalfH);
    ctx.lineTo(screenX, centerY - shadowHalfH);
    ctx.lineTo(screenX, centerY + shadowHalfH);
    ctx.lineTo(handX, centerY + objHalfH);
    ctx.closePath();
    ctx.fill();

    // 2. 白色幕布与投影放大手影
    const screenMidX = screenX + screenW / 2;
    ctx.save();
    ctx.fillStyle = '#fefce8';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    roundRectPath(ctx, screenX, 46, screenW, 272, 10);
    ctx.fill();
    ctx.stroke();

    // 幕布内侧剪裁并绘制放大手影
    ctx.save();
    roundRectPath(ctx, screenX + 2, 48, screenW - 4, 268, 8);
    ctx.clip();
    const shadowScale = (shadowHalfH * 2) / 56;
    ctx.shadowColor = 'rgba(15, 23, 42, 0.65)';
    ctx.shadowBlur = Math.round((1 - lamp.sharpness) * 14);
    this.drawPuppetSilhouette(ctx, screenMidX, centerY, shadowScale, this.lab.puppetId, '#1e293b');
    ctx.restore();

    // 第 4 关绿色目标大小框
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

    // 幕布顶部影高读数
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`影高 ${lamp.shadowHeightCm.toFixed(1)} cm`, screenMidX, 38);
    ctx.restore();

    // 3. 相似三角形边界光线引导线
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

      // 距离标尺双向箭头
      ctx.setLineDash([]);
      this.drawMeasureBar(ctx, lampNozzleX, handX, 286, `光源→手影 ${lamp.lampDistCm} cm`, '#fcd34d');
      this.drawMeasureBar(ctx, handX, screenX, 286, `手影→幕布 ${lamp.handToScreenCm} cm`, '#93c5fd');
      ctx.restore();
    }

    // 4. 手影立架与手影主体（物高 10 cm）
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

    // 5. 可拖拽手电筒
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

    // 手电筒机身
    const bodyX = lampNozzleX - 54;
    const lampGrad = ctx.createLinearGradient(bodyX, centerY - 14, bodyX, centerY + 14);
    lampGrad.addColorStop(0, '#fbbf24');
    lampGrad.addColorStop(0.5, '#f59e0b');
    lampGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = lampGrad;
    roundRectPath(ctx, bodyX, centerY - 12, 40, 24, 6);
    ctx.fill();

    // 喇叭灯头与亮灯珠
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
      // 展翅小鸟剪影（总高约 56 px: y -28..+28）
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
      // 旺财小狗剪影（总高约 56 px）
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
      // 可爱小白兔手影剪影（带一对竖起长耳朵，总高严格为 56 px: y -28..+28）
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

    // 左侧面板框：太空俯视图
    this.drawPanelCard(ctx, 10, 10, SPACE_VIEW.leftW - 14, H - 20, '🌌 太空俯视图（太阳光从左侧射来）');

    // 左侧太阳光边缘与平行光线
    this.drawLeftSunLimb(ctx, 12, 56, H - 56, this.showRays);

    const { earthX, earthY, lunarOrbitR } = SPACE_VIEW;
    const rad = (lunar.angleDeg * Math.PI) / 180;
    const moonX = earthX - lunarOrbitR * Math.cos(rad);
    const moonY = earthY + lunarOrbitR * Math.sin(rad);

    // 月球公转虚线轨道
    ctx.save();
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(earthX, earthY, lunarOrbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 四个基础轨道圆点（不含文字剧透）
    [0, 90, 180, 270].forEach((deg) => {
      const r = (deg * Math.PI) / 180;
      const dx = earthX - lunarOrbitR * Math.cos(r);
      const dy = earthY + lunarOrbitR * Math.sin(r);
      ctx.fillStyle = 'rgba(165, 180, 252, 0.55)';
      ctx.beginPath();
      ctx.arc(dx, dy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // 地球看向月球的视线锥（几何引导）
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

    // 绘制地球（左半日照蓝绿，右半黑夜星空）
    this.drawEarthSphere(ctx, earthX, earthY, 26);

    // 绘制太空中的月球（左半始终向阳发光，右半始终背阴！）
    this.drawSpaceMoonSphere(ctx, moonX, moonY, 15, true);

    // 逆时针公转方向提示
    ctx.fillStyle = 'rgba(199, 210, 254, 0.8)';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('↺ 拖动月球沿轨道转动', earthX, H - 22);

    // 右侧面板：🔭 地球夜空望远镜视窗
    this.drawPanelCard(ctx, SPACE_VIEW.leftW + 4, 10, W - SPACE_VIEW.leftW - 14, H - 20, '🔭 地球夜空望远镜');

    const { scopeCx, scopeCy, scopeR } = SPACE_VIEW;
    this.drawTelescopeFrame(ctx, scopeCx, scopeCy, scopeR, '#020617');

    // 在望远镜内绘制精确月相！
    ctx.save();
    ctx.beginPath();
    ctx.arc(scopeCx, scopeCy, scopeR - 3, 0, Math.PI * 2);
    ctx.clip();
    this.drawScopeStars(ctx, scopeCx, scopeCy, scopeR);
    this.drawAccurateLunarDisc(ctx, scopeCx, scopeCy, 52, lunar.angleDeg);
    ctx.restore();

    // 望远镜下方月相遥测牌（居中对齐 scopeCx = 520，充足内边距防裁切）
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

    // 亮面比例条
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

    // 左侧面板：三球排布与本影锥
    this.drawPanelCard(ctx, 10, 10, SPACE_VIEW.leftW - 14, H - 20, '🌌 三球本影几何沙盘（可拖动月球）');

    const sx = 42;
    const sy = SPACE_VIEW.eclipseEarthY;
    const sr = 28;
    const ex = SPACE_VIEW.eclipseEarthX;
    const ey = SPACE_VIEW.eclipseEarthY;
    const er = 21;

    // 轨道视觉半径随 moonDistScale 动态缩放（0.86 -> 近, 1.16 -> 远）
    const orbitR = clamp(SPACE_VIEW.eclipseBaseOrbitR + (ec.moonDistScale - 1.0) * 155, 62, 110);
    const rad = (ec.moonAngleDeg * Math.PI) / 180;
    const mx = ex - orbitR * Math.cos(rad);
    const my = ey + orbitR * Math.sin(rad);
    const mr = 12;

    // 1. 太阳圆盘
    this.drawGlowingSun(ctx, sx, sy, sr, false);

    // 2. 地球本影与半影锥（向右侧延伸）
    if (this.showRays) {
      ctx.save();
      // 半影锥
      ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
      ctx.beginPath();
      ctx.moveTo(ex, ey - er);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey - er - 22);
      ctx.lineTo(SPACE_VIEW.leftW - 10, ey + er + 22);
      ctx.lineTo(ex, ey + er);
      ctx.closePath();
      ctx.fill();

      // 深邃地球本影锥（月全食时带微弱大气折射暗红辉光）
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

    // 3. 月球轨道圈
    ctx.save();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.48)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(ex, ey, orbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 4. 月球自身本影锥（当月球位于日地之间时，直观呈现全食触地 vs 环食悬空！）
    if (this.showRays && mx < ex - 10) {
      ctx.save();
      // 当 moonDistScale <= 1.0 时，本影长度 >= orbitR - er + 8，尖端稳稳触达地球；> 1.0 时尖端落在地球前方形成金环伪本影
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

      // 日环食伪本影金色虚线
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

    // 5. 绘制地球（日全食时地球朝太阳面出现本影暗斑！）
    this.drawEarthSphere(ctx, ex, ey, er);
    if (ec.type === 'totalSolar') {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
      ctx.beginPath();
      ctx.arc(ex - er + 3, ey, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. 绘制太空中的月球（月全食时染成暗红色！）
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

    // 7. 侧视白道倾角对齐仪（左下角清晰可视化为什么需要校准 alignmentOffsetDeg！）
    this.drawAlignmentMiniMeter(ctx, 20, 294, 368, 64, ec);

    // 右侧面板：🔭 天文台实景望远镜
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

    // 望远镜下方奇观解说牌（居中对齐 scopeCx = 520，充足内边距）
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
    // 黄道中心共面线
    ctx.strokeStyle = ec.type !== 'none' ? '#4ade80' : 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x + 28, cy);
    ctx.lineTo(x + w - 24, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // 侧视太阳 & 地球
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(x + 36, cy, 9, 0, Math.PI * 2);
    ctx.fill();

    const earthSideX = x + 210;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(earthSideX, cy, 7, 0, Math.PI * 2);
    ctx.fill();

    // 侧视月球位置（受 alignmentOffsetDeg 上下偏移）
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
    // 日全食或较暗时浮现白昼星辰
    if (ec.skyDarkness > 0.45) {
      ctx.save();
      ctx.globalAlpha = clamp((ec.skyDarkness - 0.45) * 1.8, 0, 1);
      this.drawScopeStars(ctx, cx, cy, scopeR);
      ctx.restore();
    }

    const sunR = 40;
    // 日全食梦幻白色日冕与放射光丝！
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

      // 日冕流线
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

    // 太阳本体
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

    // 黑色月球遮挡圆盘（确保视觉偏移与日全食/日环食/日偏食/无食象物理判据完全一致）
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

    // 日全食钻石环闪耀星芒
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

    // 日环食金色光环外焰强调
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

    // 地球本影圆形阴影区域示意（位于望远镜正中）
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

    // 月球相对地球本影中心的位置（与 totalLunar / none 判据精确匹配）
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
      // 红月亮（古铜红大气折射辉光）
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

      // 月面环形山暗纹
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
      // 洁白明亮满月
      this.drawAccurateLunarDisc(ctx, mx, my, moonR, 180);
    }
  }

  // ==================== 共用深空与天体绘制工具 ====================
  drawSpaceBackdrop(ctx) {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#030712');
    bg.addColorStop(0.55, '#0f172a');
    bg.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 柔和星云晕染
    const neb = ctx.createRadialGradient(220, 190, 20, 220, 190, 230);
    neb.addColorStop(0, 'rgba(79, 70, 229, 0.16)');
    neb.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);

    // 闪烁星辰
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
    ctx.fillStyle = 'rgba(15, 23, 42, 0.46)';
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.36)';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0e7ff';
    ctx.font = 'bold 12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + w / 2, y + 21);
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

    // 太阳文字标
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
        // 小箭头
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
    // 大气光晕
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

    // 海洋底色
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    // 陆地斑块
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.35, y - r * 0.2, r * 0.36, r * 0.24, -0.3, 0, Math.PI * 2);
    ctx.ellipse(x - r * 0.15, y + r * 0.34, r * 0.28, r * 0.2, 0.2, 0, Math.PI * 2);
    ctx.ellipse(x + r * 0.34, y - r * 0.08, r * 0.3, r * 0.34, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // 右半边夜半球阴影（阳光来自左侧）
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

    // 左半边被太阳照亮（永远朝左！）
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(x - r, y - r, r, r * 2);
    // 右半边背向太阳（暗面）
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
    // 金属望远镜外圈
    const rim = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rim.addColorStop(0, '#818cf8');
    rim.addColorStop(0.5, '#312e81');
    rim.addColorStop(1, '#f59e0b');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // 淡十字瞄准刻度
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
      const dist = ((i * 37) % 100) / 100 * (r - 8);
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.75)';
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) * 0.45 + 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 精确渲染任意公转角（0..360°）对应的真实 3D 球面月相（含晨昏线椭圆与环形山质感）：
   * - 0° 新月（全暗）
   * - 90° 上弦月（右半亮）
   * - 180° 满月（全亮）
   * - 270° 下弦月（左半亮）
   */
  drawAccurateLunarDisc(ctx, cx, cy, r, orbitAngleDeg) {
    const angle = normalizeAngleDeg(orbitAngleDeg);
    const rad = (angle * Math.PI) / 180;
    const c = Math.cos(rad); // +1 at 0°, 0 at 90°/270°, -1 at 180°
    const illum = (1 - c) / 2;

    ctx.save();
    // 月晕微光（随亮面增大而增强）
    if (illum > 0.05) {
      const halo = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 1.48);
      halo.addColorStop(0, `rgba(254, 249, 195, ${(0.34 * illum).toFixed(2)})`);
      halo.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.48, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. 暗面底盘（带微弱地球反照光）
    ctx.fillStyle = '#141c33';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // 暗面微弱环形山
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

    // 2. 精确被照亮区域路径（64 段参数曲线闭合，全 360° 无缝丝滑！）
    if (illum > 0.002) {
      ctx.save();
      ctx.beginPath();
      const steps = 64;
      const isWaxing = angle > 0 && angle <= 180;
      const limbSign = isWaxing ? 1 : -1;

      // 沿明亮外缘从顶部 (-pi/2) 到 底部 (+pi/2)
      for (let i = 0; i <= steps; i++) {
        const t = -Math.PI / 2 + (i / steps) * Math.PI;
        const px = cx + limbSign * r * Math.cos(t);
        const py = cy + r * Math.sin(t);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      // 沿椭圆晨昏线从底部 (+pi/2) 返回顶部 (-pi/2)
      for (let i = steps; i >= 0; i--) {
        const t = -Math.PI / 2 + (i / steps) * Math.PI;
        const px = cx + limbSign * r * c * Math.cos(t);
        const py = cy + r * Math.sin(t);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.clip();

      // 月球明亮表面渐变
      const litGrad = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.2, r * 0.1, cx, cy, r * 1.05);
      litGrad.addColorStop(0, '#fffef2');
      litGrad.addColorStop(0.65, '#fef3c7');
      litGrad.addColorStop(1, '#e5d4a1');
      ctx.fillStyle = litGrad;
      ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);

      // 亮面月海与环形山
      for (const cr of MOON_CRATERS) {
        ctx.fillStyle = `rgba(148, 130, 96, ${cr.alpha})`;
        ctx.beginPath();
        ctx.arc(cx + cr.x * r, cy + cr.y * r, cr.r * r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 淡边缘轮廓（保证新月在深空中也清晰可见轮廓）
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
