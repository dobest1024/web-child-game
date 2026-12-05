// 声音与振动示波台 (sound-wave-lab) - 60fps 声学实验装置 + 底部实时示波器交互引擎
import {
  DRUM_NATURAL_FREQ_HZ,
  MEDIA,
  NOTE_BY_ID,
  STRING_THICKNESSES,
  TWINKLE_MELODY,
  computeCupFrequency,
  computeDrumMetrics,
  computeLabSnapshot,
  computeStringFrequency,
  computeVacuumTransmission,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  sampleOscilloscopeWave,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:sound-wave-lab';
const W = 640;
const H = 420;
const SPLIT_Y = 268; // 上半区：实验装置舞台 (0..268)；下半区：实时示波器 (268..420)

const APPARATUS_NAMES = {
  drum: '跳米粒大鼓',
  vacuum: '真空罩传声',
  string: '橡皮筋吉他',
  cups: '水杯编钟',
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

class SoundWaveLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.waveFrozen = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);
    this.melodyTimers = [];
    this.cupRects = [];
    this.draggingFret = false;

    // 实时动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    this.anim = {
      // 鼓面与米粒
      drumVibAmp: 0,
      drumHoldAmp: 0,
      drumStickSwing: 0,
      drumLastPeakPx: 0,
      drumHoldTimer: 0,
      // 真空罩与闹钟
      bellPulseTimer: 0,
      pumpPistonPos: 0,
      pumpAnimTimer: 0,
      airParticles: this.createAirParticles(56),
      // 橡皮筋吉他
      stringVibAmp: 0,
      stringPluckTimer: 0,
      // 水杯编钟
      cupRipples: [0, 0, 0, 0, 0, 0],
      cupStrikeIdx: -1,
      cupStrikeTimer: 0,
      // 示波器平滑参数
      scopePhase: 0,
      scopeAmp: 0,
      scopeFreq: DRUM_NATURAL_FREQ_HZ,
      scopeColor: '#22d3ee',
      // 扩散声波环
      soundRings: [],
    };

    this.riceGrains = this.createRiceGrains(28);

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  createRiceGrains(count) {
    const list = [];
    for (let i = 0; i < count; i++) {
      const spread = (i / (count - 1)) * 2 - 1; // -1..1
      list.push({
        xOffset: spread * 86 + (Math.sin(i * 12.7) * 5),
        y: 0,
        vy: 0,
        rot: (i * 0.7) % Math.PI,
        vrot: 0,
        rx: 4.1 + (i % 3) * 0.45,
        ry: 2.1 + (i % 2) * 0.35,
      });
    }
    return list;
  }

  createAirParticles(count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = Math.sqrt((i + 0.5) / count);
      arr.push({
        baseAngle: a,
        baseRadius: r,
        speed: 0.7 + (i % 5) * 0.25,
        phase: i * 1.13,
      });
    }
    return arr;
  }

  cloneState(src) {
    return {
      apparatus: src.apparatus || 'drum',
      strikeForce: Number(src.strikeForce) || 0,
      strikeCount: Number(src.strikeCount) || 0,
      testedForces: Array.isArray(src.testedForces) ? [...src.testedForces] : [],
      medium: src.medium || 'air',
      airPressurePct: src.airPressurePct !== undefined ? Number(src.airPressurePct) : 100,
      bellRinging: src.bellRinging !== false,
      testedMedia: Array.isArray(src.testedMedia) ? [...src.testedMedia] : ['air'],
      lengthCm: src.lengthCm !== undefined ? Number(src.lengthCm) : 40,
      thickness: src.thickness || 'medium',
      tension: src.tension !== undefined ? Number(src.tension) : 40,
      pluckCount: Number(src.pluckCount) || 0,
      testedThicknesses: Array.isArray(src.testedThicknesses) ? [...src.testedThicknesses] : ['medium'],
      cupMode: src.cupMode === 'blow' ? 'blow' : 'tap',
      testedCupModes: Array.isArray(src.testedCupModes) ? [...src.testedCupModes] : ['tap'],
      cups: Array.isArray(src.cups) ? [...src.cups] : [93, 78, 63],
      activeCupIndex: Number(src.activeCupIndex) || 0,
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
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

  clearMelodyTimers() {
    for (const id of this.melodyTimers) {
      clearTimeout(id);
    }
    this.melodyTimers = [];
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

    this.elWaveFreezeBtn = document.getElementById('wave-freeze-btn');
    this.elFreqBadge = document.getElementById('freq-badge');
    this.elDbBadge = document.getElementById('db-badge');
    this.elStateBadge = document.getElementById('state-badge');

    // 控件组
    this.ctrlSandboxApp = document.getElementById('ctrl-sandbox-apparatus');
    this.elSandboxAppVal = document.getElementById('sandbox-app-val');

    this.ctrlDrum = document.getElementById('ctrl-drum');
    this.elDrumForceSlider = document.getElementById('drum-force-slider');
    this.elDrumForceVal = document.getElementById('drum-force-val');
    this.elDrumForceDec = document.getElementById('drum-force-dec');
    this.elDrumForceInc = document.getElementById('drum-force-inc');
    this.elDrumSoftBtn = document.getElementById('drum-soft-btn');
    this.elDrumMidBtn = document.getElementById('drum-mid-btn');
    this.elDrumHardBtn = document.getElementById('drum-hard-btn');
    this.elDrumStrikeBtn = document.getElementById('drum-strike-btn');
    this.elDrumStopBtn = document.getElementById('drum-stop-btn');

    this.ctrlMedium = document.getElementById('ctrl-medium');
    this.elMediumVal = document.getElementById('medium-val');
    this.elMediumButtons = document.getElementById('medium-buttons');

    this.ctrlVacuumPump = document.getElementById('ctrl-vacuum-pump');
    this.elAirPressureSlider = document.getElementById('air-pressure-slider');
    this.elAirPressureVal = document.getElementById('air-pressure-val');
    this.elPumpOutBtn = document.getElementById('pump-out-btn');
    this.elPumpInBtn = document.getElementById('pump-in-btn');
    this.elPumpVacuumBtn = document.getElementById('pump-vacuum-btn');
    this.elPumpRefillBtn = document.getElementById('pump-refill-btn');

    this.ctrlBellPlay = document.getElementById('ctrl-bell-play');
    this.elBellAudibilityVal = document.getElementById('bell-audibility-val');
    this.elBellRingBtn = document.getElementById('bell-ring-btn');

    this.ctrlStringLength = document.getElementById('ctrl-string-length');
    this.elStringLengthSlider = document.getElementById('string-length-slider');
    this.elStringLengthVal = document.getElementById('string-length-val');
    this.elLengthDec = document.getElementById('length-dec');
    this.elLengthInc = document.getElementById('length-inc');

    this.ctrlStringTension = document.getElementById('ctrl-string-tension');
    this.elStringTensionSlider = document.getElementById('string-tension-slider');
    this.elStringTensionVal = document.getElementById('string-tension-val');
    this.elTensionDec = document.getElementById('tension-dec');
    this.elTensionInc = document.getElementById('tension-inc');

    this.ctrlStringThickness = document.getElementById('ctrl-string-thickness');
    this.elStringThickVal = document.getElementById('string-thick-val');
    this.elThicknessButtons = document.getElementById('thickness-buttons');

    this.ctrlStringPluck = document.getElementById('ctrl-string-pluck');
    this.elStringPluckBtn = document.getElementById('string-pluck-btn');

    this.ctrlCupsMode = document.getElementById('ctrl-cups-mode');
    this.elCupsModeVal = document.getElementById('cups-mode-val');
    this.elCupModeTapBtn = document.getElementById('cup-mode-tap-btn');
    this.elCupModeBlowBtn = document.getElementById('cup-mode-blow-btn');

    this.ctrlCupsWater = document.getElementById('ctrl-cups-water');
    this.elActiveCupVal = document.getElementById('active-cup-val');
    this.elCupSelectorRow = document.getElementById('cup-selector-row');
    this.elCupWaterSlider = document.getElementById('cup-water-slider');
    this.elCupWaterDec = document.getElementById('cup-water-dec');
    this.elCupWaterInc = document.getElementById('cup-water-inc');
    this.elCupScaleLabels = document.getElementById('cup-scale-labels');

    this.ctrlCupsPlay = document.getElementById('ctrl-cups-play');
    this.elCupPlayOneBtn = document.getElementById('cup-play-one-btn');
    this.elCupPlayAllBtn = document.getElementById('cup-play-all-btn');
    this.elCupPlayTwinkleBtn = document.getElementById('cup-play-twinkle-btn');

    this.ctrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTelemetry = document.getElementById('sandbox-telemetry');
    this.elTeleFreq = document.getElementById('tele-freq');
    this.elTeleDb = document.getElementById('tele-db');
    this.elTeleNote = document.getElementById('tele-note');
    this.elTeleExtra = document.getElementById('tele-extra');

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
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.classList.toggle('active', muted);
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      sound.speak(null, this.currentConfig().question);
    });

    this.elWaveFreezeBtn.addEventListener('click', () => {
      this.waveFrozen = !this.waveFrozen;
      this.elWaveFreezeBtn.classList.toggle('active', this.waveFrozen);
      this.elWaveFreezeBtn.setAttribute('aria-pressed', String(this.waveFrozen));
      this.elWaveFreezeBtn.textContent = this.waveFrozen ? '▶️ 恢复实时波形' : '⏸️ 定格波形';
      sound.playClick();
    });

    // 沙盒装置切换
    this.ctrlSandboxApp.querySelectorAll('[data-app]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.isSandbox) return;
        this.clearMelodyTimers();
        const app = btn.dataset.app;
        this.lab.apparatus = app;
        if (app === 'vacuum' && !this.lab.medium) this.lab.medium = 'air';
        sound.playClick();
        this.syncAllUI();
      });
    });

    // 跳米粒大鼓事件
    this.elDrumForceSlider.addEventListener('input', () => {
      const f = Number(this.elDrumForceSlider.value);
      this.triggerDrumStrike(f);
    });
    this.elDrumForceDec.addEventListener('click', () => {
      const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
      this.triggerDrumStrike(clamp(cur - 10, 10, 100));
    });
    this.elDrumForceInc.addEventListener('click', () => {
      const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
      this.triggerDrumStrike(clamp(cur + 10, 10, 100));
    });
    this.elDrumSoftBtn.addEventListener('click', () => this.triggerDrumStrike(20));
    this.elDrumMidBtn.addEventListener('click', () => this.triggerDrumStrike(55));
    this.elDrumHardBtn.addEventListener('click', () => this.triggerDrumStrike(90));
    this.elDrumStrikeBtn.addEventListener('click', () => {
      const f = Number(this.elDrumForceSlider.value) || 60;
      this.triggerDrumStrike(f);
    });
    this.elDrumStopBtn.addEventListener('click', () => this.stopDrumVibration());

    // 真空罩抽气泵事件
    this.elAirPressureSlider.addEventListener('input', () => {
      const prev = this.lab.airPressurePct;
      const next = Number(this.elAirPressureSlider.value);
      this.setAirPressure(next, next < prev);
    });
    this.elPumpOutBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct - 20, true));
    this.elPumpInBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct + 20, false));
    this.elPumpVacuumBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct - 25, true));
    this.elPumpRefillBtn.addEventListener('click', () => this.setAirPressure(100, false));
    this.elBellRingBtn.addEventListener('click', () => this.triggerBellPing(true));

    // 橡皮筋吉他事件
    this.elStringLengthSlider.addEventListener('input', () => {
      this.lab.lengthCm = Number(this.elStringLengthSlider.value);
      this.triggerStringPluck(false);
    });
    this.elLengthDec.addEventListener('click', () => {
      this.lab.lengthCm = clamp(this.lab.lengthCm - 2, 18, 60);
      this.triggerStringPluck(true);
    });
    this.elLengthInc.addEventListener('click', () => {
      this.lab.lengthCm = clamp(this.lab.lengthCm + 2, 18, 60);
      this.triggerStringPluck(true);
    });

    this.elStringTensionSlider.addEventListener('input', () => {
      this.lab.tension = Number(this.elStringTensionSlider.value);
      this.triggerStringPluck(false);
    });
    this.elTensionDec.addEventListener('click', () => {
      this.lab.tension = clamp(this.lab.tension - 5, 10, 100);
      this.triggerStringPluck(true);
    });
    this.elTensionInc.addEventListener('click', () => {
      this.lab.tension = clamp(this.lab.tension + 5, 10, 100);
      this.triggerStringPluck(true);
    });

    this.elThicknessButtons.querySelectorAll('[data-thick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const thick = btn.dataset.thick;
        this.lab.thickness = thick;
        if (!this.lab.testedThicknesses.includes(thick)) {
          this.lab.testedThicknesses.push(thick);
        }
        this.triggerStringPluck(true);
      });
    });

    this.elStringPluckBtn.addEventListener('click', () => this.triggerStringPluck(true));

    // 水杯编钟事件
    this.elCupModeTapBtn.addEventListener('click', () => this.setCupMode('tap'));
    this.elCupModeBlowBtn.addEventListener('click', () => this.setCupMode('blow'));

    this.elCupWaterSlider.addEventListener('input', () => {
      this.setActiveCupWater(Number(this.elCupWaterSlider.value), false);
    });
    this.elCupWaterSlider.addEventListener('change', () => {
      this.playCup(this.lab.activeCupIndex);
    });
    this.elCupWaterDec.addEventListener('click', () => {
      const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
      this.setActiveCupWater(clamp(cur - 5, 0, 100), true);
    });
    this.elCupWaterInc.addEventListener('click', () => {
      const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
      this.setActiveCupWater(clamp(cur + 5, 0, 100), true);
    });

    this.elCupPlayOneBtn.addEventListener('click', () => this.playCup(this.lab.activeCupIndex));
    this.elCupPlayAllBtn.addEventListener('click', () => this.playAllCupsSequential());
    this.elCupPlayTwinkleBtn.addEventListener('click', () => this.playTwinkleMelody());

    // 主按钮事件
    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => this.handleReset());
    this.elNextBtn.addEventListener('click', () => this.goNextLevel());

    // 画布直接交互
    this.canvas.addEventListener('pointerdown', (e) => this.handleCanvasPointerDown(e));
    window.addEventListener('pointermove', (e) => this.handleCanvasPointerMove(e));
    window.addEventListener('pointerup', () => {
      if (this.draggingFret) {
        this.draggingFret = false;
        this.triggerStringPluck(true);
      }
    });

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  handleCanvasPointerDown(e) {
    const { x, y } = this.getCanvasPoint(e);
    if (y > SPLIT_Y) {
      // 点击示波器区域可定格/恢复波形
      this.elWaveFreezeBtn.click();
      return;
    }

    const app = this.lab.apparatus;
    if (app === 'drum') {
      const f = Number(this.elDrumForceSlider.value) || 60;
      this.triggerDrumStrike(f);
    } else if (app === 'vacuum') {
      const cfg = this.currentConfig();
      const canPump = this.isSandbox || cfg.controls.includes('vacuumPump');
      if (canPump && x > 430) {
        this.setAirPressure(this.lab.airPressurePct - 20, true);
      } else {
        this.triggerBellPing(true);
      }
    } else if (app === 'string') {
      const cfg = this.currentConfig();
      const canLength = this.isSandbox || cfg.controls.includes('stringLength');
      // 判断是否点中琴码附近
      const fretX = this.lengthToFretX(this.lab.lengthCm);
      if (canLength && Math.abs(x - fretX) < 28 && y > 90 && y < 225) {
        this.draggingFret = true;
      } else {
        this.triggerStringPluck(true);
      }
    } else if (app === 'cups') {
      for (const rect of this.cupRects) {
        if (x >= rect.x - 8 && x <= rect.x + rect.w + 8 && y >= rect.y - 30 && y <= rect.y + rect.h + 18) {
          this.lab.activeCupIndex = rect.index;
          this.playCup(rect.index);
          this.syncAllUI();
          return;
        }
      }
    }
  }

  handleCanvasPointerMove(e) {
    if (!this.draggingFret) return;
    const { x } = this.getCanvasPoint(e);
    const lengthCm = this.fretXToLength(x);
    if (lengthCm !== this.lab.lengthCm) {
      this.lab.lengthCm = lengthCm;
      this.syncAllUI();
    }
  }

  lengthToFretX(lengthCm) {
    // 琴弦右端点 x=560，长度 18..60 cm 对应有效弦宽 126..420 px
    const pxPerCm = 6.8;
    return clamp(560 - lengthCm * pxPerCm, 140, 445);
  }

  fretXToLength(x) {
    const pxPerCm = 6.8;
    return clamp(Math.round((560 - x) / pxPerCm), 18, 60);
  }

  handleKeyDown(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === ' ') {
      e.preventDefault();
      if (this.lab.apparatus === 'drum') {
        this.triggerDrumStrike(Number(this.elDrumForceSlider.value) || 60);
      } else if (this.lab.apparatus === 'vacuum') {
        this.triggerBellPing(true);
      } else if (this.lab.apparatus === 'string') {
        this.triggerStringPluck(true);
      } else if (this.lab.apparatus === 'cups') {
        this.playCup(this.lab.activeCupIndex);
      }
      return;
    }

    if (e.key === 'Enter') {
      if (this.isSandbox) return;
      e.preventDefault();
      if (this.solved) this.goNextLevel();
      else this.handleSubmit();
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const cfg = this.currentConfig();
      const ctrls = cfg.controls || [];
      if (this.lab.apparatus === 'drum') {
        e.preventDefault();
        const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
        this.triggerDrumStrike(clamp(cur + dir * 10, 10, 100));
      } else if (this.lab.apparatus === 'vacuum' && (this.isSandbox || ctrls.includes('vacuumPump'))) {
        e.preventDefault();
        this.setAirPressure(this.lab.airPressurePct + dir * 10, dir < 0);
      } else if (this.lab.apparatus === 'string') {
        e.preventDefault();
        if (this.isSandbox || ctrls.includes('stringLength')) {
          this.lab.lengthCm = clamp(this.lab.lengthCm + dir * 2, 18, 60);
          this.triggerStringPluck(true);
        } else if (ctrls.includes('stringTension')) {
          this.lab.tension = clamp(this.lab.tension + dir * 5, 10, 100);
          this.triggerStringPluck(true);
        }
      } else if (this.lab.apparatus === 'cups') {
        e.preventDefault();
        const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
        this.setActiveCupWater(clamp(cur + dir * 5, 0, 100), true);
      }
      return;
    }

    // 数字键 1..6 快速敲响/选中水杯
    if (this.lab.apparatus === 'cups' && /^[1-6]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < this.lab.cups.length) {
        this.lab.activeCupIndex = idx;
        this.playCup(idx);
        this.syncAllUI();
      }
    }
  }

  // ==================== 物理实验动作 ====================

  triggerDrumStrike(force) {
    const f = clamp(Math.round(force), 10, 100);
    this.lab.strikeForce = f;
    this.lab.strikeCount = (this.lab.strikeCount || 0) + 1;
    this.lab.testedForces.push(f);
    this.elDrumForceSlider.value = String(f);

    const metrics = computeDrumMetrics({ strikeForce: f });
    this.anim.drumVibAmp = metrics.amplitude;
    this.anim.drumHoldAmp = metrics.amplitude;
    this.anim.drumHoldTimer = 2.8;
    this.anim.drumStickSwing = 1.0;
    this.anim.drumLastPeakPx = metrics.riceBouncePx;
    this.anim.scopeFreq = metrics.freqHz;
    this.anim.scopeAmp = metrics.amplitude;
    this.anim.scopeColor = '#fb923c';

    // 弹射鼓面小米粒（弹跳高度匹配 riceBouncePx！）
    // h = v^2 / (2g), 取重力 g = 680 px/s^2
    const g = 680;
    const baseV = Math.sqrt(2 * g * metrics.riceBouncePx);
    for (let i = 0; i < this.riceGrains.length; i++) {
      const grain = this.riceGrains[i];
      // 鼓心振幅最大，靠近鼓边略小
      const radialFactor = 1 - 0.35 * Math.abs(grain.xOffset / 92);
      const jitter = 0.86 + ((i * 19) % 10) * 0.028;
      grain.vy = -baseV * radialFactor * jitter;
      grain.vrot = ((i % 2 === 0 ? 1 : -1) * (4 + metrics.amplitude * 10));
    }

    this.anim.soundRings.push({
      x: 320,
      y: 138,
      r: 34,
      maxR: 130 + metrics.amplitude * 95,
      alpha: 0.35 + metrics.amplitude * 0.55,
      color: '#fb923c',
    });

    sound.playDrumHit(metrics.amplitude);
    this.syncAllUI();
  }

  stopDrumVibration() {
    this.lab.strikeForce = 0;
    this.anim.drumVibAmp = 0;
    this.anim.drumHoldAmp = 0;
    this.anim.drumHoldTimer = 0;
    this.anim.drumLastPeakPx = 0;
    this.anim.scopeAmp = 0;
    for (const grain of this.riceGrains) {
      grain.y = 0;
      grain.vy = 0;
      grain.vrot = 0;
    }
    sound.playClick();
    this.setFeedback('✋ 你按住了鼓面！振动立刻停止，小米粒安静躺下，示波器变成直线，声音也马上消失啦！', 'warn');
    this.syncAllUI();
  }

  setMedium(mediumId) {
    this.lab.medium = mediumId;
    if (mediumId === 'vacuum') {
      this.lab.airPressurePct = 0;
    } else if (mediumId !== 'air') {
      this.lab.airPressurePct = 100;
    } else if (this.lab.airPressurePct === 0) {
      this.lab.airPressurePct = 100;
    }
    if (!this.lab.testedMedia.includes(mediumId)) {
      this.lab.testedMedia.push(mediumId);
    }
    this.triggerBellPing(true);
    this.syncAllUI();
  }

  setAirPressure(nextPct, pumpingOut = true) {
    const p = clamp(Math.round(nextPct), 0, 100);
    if (this.lab.medium === 'vacuum' && p > 0) {
      this.lab.medium = 'air';
    }
    this.lab.airPressurePct = p;
    this.anim.pumpAnimTimer = 0.38;
    this.anim.pumpPistonPos = pumpingOut ? 1 : -1;
    sound.playPumpWhoosh(pumpingOut);

    const tx = computeVacuumTransmission({ airPressurePct: p, medium: this.lab.medium });
    this.anim.scopeAmp = tx.gain;
    this.anim.scopeFreq = 523.25;
    this.anim.scopeColor = tx.canHear ? '#38bdf8' : '#64748b';
    if (tx.canHear) {
      setTimeout(() => {
        if (this.lab.apparatus === 'vacuum') {
          this.triggerBellPing(false);
        }
      }, 150);
    }
    this.syncAllUI();
  }

  triggerBellPing(playAudio = true) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    this.anim.bellPulseTimer = 0.65;
    this.anim.scopeFreq = 523.25;
    this.anim.scopeAmp = tx.gain;
    this.anim.scopeColor = tx.medium === 'wood' ? '#f59e0b' : (tx.medium === 'water' ? '#0ea5e9' : '#38bdf8');

    if (tx.canHear) {
      const originX = this.isMediumChamberView() ? 185 : 265;
      const originY = this.isMediumChamberView() ? 142 : 162;
      this.anim.soundRings.push({
        x: originX,
        y: originY,
        r: 22,
        maxR: 90 + tx.gain * 115,
        alpha: 0.25 + tx.gain * 0.65,
        color: this.anim.scopeColor,
      });
      if (playAudio) {
        sound.playAlarmPing(tx.gain, tx.medium);
      }
    } else if (playAudio) {
      this.setFeedback('🔇 玻璃罩内已是真空！你看闹钟铃锤还在剧烈抖动，但没有空气做介质，耳朵一点儿也听不到声音！', 'warn');
    }
    this.syncAllUI();
  }

  triggerStringPluck(countAsPluck = true) {
    const info = computeStringFrequency({
      lengthCm: this.lab.lengthCm,
      thickness: this.lab.thickness,
      tension: this.lab.tension,
    });
    if (countAsPluck) {
      this.lab.pluckCount = (this.lab.pluckCount || 0) + 1;
      if (!this.lab.testedThicknesses.includes(info.thicknessId)) {
        this.lab.testedThicknesses.push(info.thicknessId);
      }
    }
    this.anim.stringVibAmp = 1.0;
    this.anim.stringPluckTimer = 1.2;
    this.anim.scopeFreq = info.freqHz;
    this.anim.scopeAmp = 0.85;
    this.anim.scopeColor = '#c084fc';
    sound.playStringPluck(info.freqHz, 0.24);
    this.syncAllUI();
  }

  setCupMode(mode) {
    this.clearMelodyTimers();
    const resolved = mode === 'blow' ? 'blow' : 'tap';
    this.lab.cupMode = resolved;
    if (!this.lab.testedCupModes.includes(resolved)) {
      this.lab.testedCupModes.push(resolved);
    }
    this.playCup(this.lab.activeCupIndex);
    this.syncAllUI();
  }

  setActiveCupWater(waterPct, playAfter = true) {
    const idx = clamp(this.lab.activeCupIndex, 0, this.lab.cups.length - 1);
    this.lab.cups[idx] = clamp(Math.round(waterPct), 0, 100);
    if (playAfter) {
      this.playCup(idx);
    } else {
      const info = computeCupFrequency({ waterPct: this.lab.cups[idx], mode: this.lab.cupMode });
      this.anim.scopeFreq = info.freqHz;
      this.anim.scopeAmp = 0.52;
      this.anim.scopeColor = info.noteColor;
      this.anim.cupRipples[idx] = 0.55;
      sound.playWaterPour();
    }
    this.syncAllUI();
  }

  playCup(idx) {
    const safeIdx = clamp(idx, 0, this.lab.cups.length - 1);
    const waterPct = this.lab.cups[safeIdx];
    const info = computeCupFrequency({ waterPct, mode: this.lab.cupMode });
    this.anim.cupRipples[safeIdx] = 1.0;
    this.anim.cupStrikeIdx = safeIdx;
    this.anim.cupStrikeTimer = 0.42;
    this.anim.scopeFreq = info.freqHz;
    this.anim.scopeAmp = 0.82;
    this.anim.scopeColor = info.noteColor;
    sound.playCupNote(info.freqHz, 0.25, this.lab.cupMode);
  }

  playAllCupsSequential() {
    this.clearMelodyTimers();
    const count = this.lab.cups.length;
    for (let i = 0; i < count; i++) {
      const timerId = setTimeout(() => {
        if (this.lab.apparatus !== 'cups') return;
        this.lab.activeCupIndex = i;
        this.playCup(i);
        this.syncAllUI();
      }, i * 380);
      this.melodyTimers.push(timerId);
    }
  }

  playTwinkleMelody() {
    this.clearMelodyTimers();
    if (this.lab.cups.length < 6) {
      this.playAllCupsSequential();
      return;
    }
    let elapsedMs = 0;
    for (const step of TWINKLE_MELODY) {
      const timerId = setTimeout(() => {
        if (this.lab.apparatus !== 'cups') return;
        this.lab.activeCupIndex = step.cupIndex;
        this.playCup(step.cupIndex);
        this.syncAllUI();
      }, elapsedMs);
      this.melodyTimers.push(timerId);
      elapsedMs += step.beats * 340;
    }
  }

  // ==================== 关卡与沙盒切换 ====================

  loadLevel(idx, announce = true) {
    this.clearMelodyTimers();
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = this.cloneState(level.initialState);
    this.resetAnimForState();

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.setFeedback('动手操作实验装置，一边听真实声音变化，一边盯着底部实时示波器吧！');
    this.renderChapterNav();
    this.renderLevelNav();
    this.syncAllUI();

    if (announce) {
      sound.playClick();
    }
  }

  enterSandbox() {
    this.clearMelodyTimers();
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.resetAnimForState();

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.setFeedback('🧪 自由实验台已就绪！点击上方快捷实验预设，或自由切换四大声学装置尽情探索！');
    this.renderChapterNav();
    this.renderLevelNav();
    this.syncAllUI();
    sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    this.clearMelodyTimers();
    this.lab = this.cloneState({ ...this.lab, ...preset.state });
    this.resetAnimForState();
    this.setFeedback(`🧪 ${preset.tip}`, 'ok');
    this.syncAllUI();
    if (this.lab.apparatus === 'drum') {
      this.triggerDrumStrike(this.lab.strikeForce || 75);
    } else if (this.lab.apparatus === 'string') {
      this.triggerStringPluck(true);
    } else if (this.lab.apparatus === 'vacuum') {
      this.triggerBellPing(true);
    } else if (this.lab.apparatus === 'cups') {
      this.playTwinkleMelody();
    }
  }

  resetAnimForState() {
    const snap = computeLabSnapshot(this.lab);
    this.anim.drumVibAmp = 0;
    this.anim.drumHoldAmp = this.lab.strikeForce > 0 ? snap.drum.amplitude : 0;
    this.anim.drumHoldTimer = 0;
    this.anim.drumLastPeakPx = this.lab.strikeForce > 0 ? snap.drum.riceBouncePx : 0;
    this.anim.stringVibAmp = 0;
    this.anim.cupRipples = [0, 0, 0, 0, 0, 0];
    this.anim.cupStrikeIdx = -1;
    this.anim.cupStrikeTimer = 0;
    this.anim.soundRings = [];
    this.anim.scopeFreq = snap.scope.freqHz || 261.6;
    this.anim.scopeAmp = this.lab.apparatus === 'drum' ? snap.drum.amplitude : (this.lab.apparatus === 'vacuum' ? snap.vacuum.gain : 0.42);
    for (const grain of this.riceGrains) {
      grain.y = 0;
      grain.vy = 0;
      grain.vrot = 0;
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
      this.setFeedback(`🎉 ${res.feedback}（获得 ${'⭐'.repeat(stars)}）`, 'ok');

      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '🧪 前往自由实验台 ➔';
      this.elScienceCard.hidden = false;

      sound.playWin();
      sound.speak('win');
      this.renderLevelNav();
      this.updateStarBadge();
      return;
    }

    this.wrongAttempts += 1;
    this.setFeedback(res.feedback, 'err');
    sound.playWrong();
  }

  handleHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
    sound.playHint();
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      this.enterSandbox();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  goNextLevel() {
    if (this.levelIdx < LEVELS.length - 1) {
      this.loadLevel(this.levelIdx + 1, true);
    } else {
      this.enterSandbox();
    }
  }

  setFeedback(text, tone = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  // ==================== UI 渲染同步 ====================

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  renderChapterNav() {
    const currentChap = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;
    this.elChapterStrip.innerHTML = '';

    for (const chap of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${currentChap === chap.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', chap.color);
      btn.textContent = `${chap.icon} ${chap.name}`;
      btn.addEventListener('click', () => {
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
        sound.speak(`chapter_${chap.id}`);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => this.enterSandbox());
    this.elChapterStrip.appendChild(sbBtn);
  }

  renderLevelNav() {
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

    const currentChap = LEVELS[this.levelIdx].chapter;
    const chapLevels = LEVELS.filter((lv) => lv.chapter === currentChap);
    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span>
        <span class="lv-stars">${stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆'}</span>
      `;
      btn.addEventListener('click', () => this.loadLevel(idx, true));
      this.elLevelStrip.appendChild(btn);
    }
  }

  isMediumChamberView() {
    const cfg = this.currentConfig();
    if (!this.isSandbox) return cfg.sceneVariant === 'medium';
    return this.lab.medium === 'water' || this.lab.medium === 'wood';
  }

  syncAllUI() {
    const cfg = this.currentConfig();
    const ctrls = cfg.controls || [];
    const snap = computeLabSnapshot(this.lab);
    const app = this.lab.apparatus;

    this.updateStarBadge();
    this.elQuestion.textContent = cfg.question;
    this.elLevelTag.textContent = this.isSandbox ? '🧪 自由探索' : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.toggle('sandbox', this.isSandbox);

    // 底部状态胶囊
    this.elFreqBadge.textContent = `〰️ 频率 ${snap.scope.freqHz.toFixed(1)} Hz`;
    this.elDbBadge.textContent = `🔊 响度 ${snap.scope.decibels.toFixed(0)} dB`;
    this.elStateBadge.textContent = `🎵 ${snap.scope.label}`;

    // 显隐各控制面板
    this.ctrlSandboxApp.hidden = !this.isSandbox;
    this.elSandboxTelemetry.hidden = !this.isSandbox;

    const showDrum = app === 'drum' && (this.isSandbox || ctrls.includes('drumStrike'));
    const showMedium = app === 'vacuum' && (this.isSandbox || ctrls.includes('mediumSelect'));
    const showPump = app === 'vacuum' && (
      (this.isSandbox && (this.lab.medium === 'air' || this.lab.medium === 'vacuum'))
      || ctrls.includes('vacuumPump')
    );
    const showBell = app === 'vacuum' && (this.isSandbox || ctrls.includes('bellPlay'));
    const showStrLen = app === 'string' && (this.isSandbox || ctrls.includes('stringLength'));
    const showStrTen = app === 'string' && (this.isSandbox || ctrls.includes('stringTension'));
    const showStrThk = app === 'string' && (this.isSandbox || ctrls.includes('stringThickness'));
    const showStrPlk = app === 'string' && (this.isSandbox || ctrls.includes('stringPluck'));
    const showCupMode = app === 'cups' && (this.isSandbox || ctrls.includes('cupsMode'));
    const showCupWater = app === 'cups' && (this.isSandbox || ctrls.includes('cupsWater'));
    const showCupPlay = app === 'cups' && (this.isSandbox || ctrls.includes('cupsPlay'));
    const showChoice = !this.isSandbox && ctrls.includes('choice') && Array.isArray(cfg.choices);

    this.ctrlDrum.hidden = !showDrum;
    this.ctrlMedium.hidden = !showMedium;
    this.ctrlVacuumPump.hidden = !showPump;
    this.ctrlBellPlay.hidden = !showBell;
    this.ctrlStringLength.hidden = !showStrLen;
    this.ctrlStringTension.hidden = !showStrTen;
    this.ctrlStringThickness.hidden = !showStrThk;
    this.ctrlStringPluck.hidden = !showStrPlk;
    this.ctrlCupsMode.hidden = !showCupMode;
    this.ctrlCupsWater.hidden = !showCupWater;
    this.ctrlCupsPlay.hidden = !showCupPlay;
    this.ctrlChoice.hidden = !showChoice;

    // 沙盒装置按钮高亮
    if (this.isSandbox) {
      this.elSandboxAppVal.textContent = APPARATUS_NAMES[app] || app;
      this.ctrlSandboxApp.querySelectorAll('[data-app]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.app === app);
      });
      this.elTeleFreq.textContent = `${snap.scope.freqHz.toFixed(1)} Hz`;
      this.elTeleDb.textContent = `${snap.scope.decibels.toFixed(0)} dB`;
      this.elTeleNote.textContent = app === 'string'
        ? `${snap.string.solfege} (${snap.string.numeral})`
        : (app === 'cups' ? `${snap.activeCup.solfege} (${snap.activeCup.numeral})` : snap.scope.label);
      this.elTeleExtra.textContent = app === 'vacuum'
        ? `${snap.vacuum.speedMs} m/s`
        : (app === 'drum' ? `米粒 ${snap.drum.riceBouncePx.toFixed(0)} px` : (app === 'string' ? `弦长 ${snap.string.lengthCm} cm` : (this.lab.cupMode === 'tap' ? '敲击模式' : '吹瓶口模式')));
    }

    // 大鼓控件同步
    if (showDrum) {
      if (this.lab.strikeForce > 0) {
        this.elDrumForceSlider.value = String(this.lab.strikeForce);
      }
      this.elDrumForceVal.textContent = `${this.lab.strikeForce} · ${snap.drum.loudnessLabel}`;
      this.elDrumSoftBtn.classList.toggle('active', this.lab.strikeForce > 0 && this.lab.strikeForce <= 35);
      this.elDrumMidBtn.classList.toggle('active', this.lab.strikeForce > 35 && this.lab.strikeForce < 70);
      this.elDrumHardBtn.classList.toggle('active', this.lab.strikeForce >= 70);
    }

    // 介质按钮同步
    if (showMedium) {
      const avail = cfg.availableMedia || ['air', 'water', 'wood'];
      this.elMediumButtons.className = `seg-group ${avail.length === 4 ? 'four' : 'three'}`;
      this.elMediumButtons.innerHTML = '';
      for (const mId of avail) {
        const info = MEDIA[mId];
        const btn = document.createElement('button');
        btn.type = 'button';
        const tested = this.lab.testedMedia.includes(mId);
        btn.className = `seg-btn${this.lab.medium === mId ? ' active' : ''}${tested ? ' tested' : ''}`;
        btn.textContent = `${info.emoji} ${info.shortName}`;
        btn.addEventListener('click', () => this.setMedium(mId));
        this.elMediumButtons.appendChild(btn);
      }
      this.elMediumVal.textContent = `${snap.vacuum.mediumName} · ${snap.vacuum.speedMs} m/s`;
    }

    // 真空抽气同步
    if (showPump) {
      const p = this.lab.medium === 'vacuum' ? 0 : this.lab.airPressurePct;
      this.elAirPressureSlider.value = String(p);
      this.elAirPressureVal.textContent = p === 0 ? '0%（真空）' : `${p}% 空气`;
    }

    if (showBell) {
      this.elBellAudibilityVal.textContent = snap.vacuum.canHear
        ? `可听度 ${snap.vacuum.audibilityPct}%`
        : '🔇 0%（无声）';
    }

    // 橡皮筋吉他控件同步
    if (showStrLen) {
      this.elStringLengthSlider.value = String(this.lab.lengthCm);
      this.elStringLengthVal.textContent = `${this.lab.lengthCm} cm`;
    }
    if (showStrTen) {
      this.elStringTensionSlider.value = String(this.lab.tension);
      this.elStringTensionVal.textContent = `张力 ${this.lab.tension}`;
    }
    if (showStrThk) {
      this.elStringThickVal.textContent = snap.string.thicknessName;
      this.elThicknessButtons.querySelectorAll('[data-thick]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.thick === snap.string.thicknessId);
      });
    }

    // 水杯编钟同步
    if (showCupMode) {
      this.elCupsModeVal.textContent = this.lab.cupMode === 'blow' ? '💨 吹瓶口' : '🔨 敲击杯身';
      this.elCupModeTapBtn.classList.toggle('active', this.lab.cupMode === 'tap');
      this.elCupModeBlowBtn.classList.toggle('active', this.lab.cupMode === 'blow');
    }

    if (showCupWater) {
      const idx = clamp(this.lab.activeCupIndex, 0, this.lab.cups.length - 1);
      const curWater = this.lab.cups[idx];
      this.elActiveCupVal.textContent = `${idx + 1} 号杯 · 水量 ${curWater}%`;
      this.elCupWaterSlider.value = String(curWater);
      this.elCupScaleLabels.innerHTML = this.lab.cupMode === 'blow'
        ? '<span>◀ 少水 · 空气柱长</span><span>满水 · 空气柱短 ▶</span>'
        : '<span>◀ 少水（0%）</span><span>满水（100%） ▶</span>';

      this.elCupSelectorRow.innerHTML = '';
      const targets = cfg.targetCupNotes || null;
      snap.cups.forEach((cup, i) => {
        const wantId = targets ? targets[i] : null;
        const matched = Boolean(wantId && cup.noteId === wantId);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cup-chip${i === idx ? ' active' : ''}${matched ? ' matched' : ''}`;
        const targetLabel = wantId
          ? `<span class="chip-target">${matched ? '✓ ' : '目标 '}${NOTE_BY_ID[wantId].solfege}</span>`
          : `<span class="chip-target">水 ${cup.waterPct}%</span>`;
        btn.innerHTML = `
          <span class="chip-id">${i + 1} 号杯</span>
          <span class="chip-note" style="color:${cup.noteColor}">${cup.solfege}</span>
          ${targetLabel}
        `;
        btn.addEventListener('click', () => {
          this.lab.activeCupIndex = i;
          this.playCup(i);
          this.syncAllUI();
        });
        this.elCupSelectorRow.appendChild(btn);
      });
    }

    if (showCupPlay) {
      this.elCupPlayOneBtn.textContent = this.lab.cupMode === 'blow' ? '💨 吹响当前杯' : '🔨 敲响当前杯';
      const showTwinkle = Boolean(cfg.hasMelody === 'twinkle' && this.lab.cups.length >= 6);
      this.elCupPlayTwinkleBtn.hidden = !showTwinkle;
    }

    // 科学结论选择题同步
    if (showChoice) {
      this.elChoiceList.innerHTML = '';
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'radio';
        const active = this.lab.selectedChoice === ch.id;
        btn.setAttribute('aria-checked', String(active));
        btn.className = `choice-btn${active ? ' active' : ''}`;
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        btn.addEventListener('click', () => {
          this.lab.selectedChoice = ch.id;
          sound.playClick();
          this.syncAllUI();
        });
        this.elChoiceList.appendChild(btn);
      }
    }
  }

  // ==================== 60fps 物理模拟与画布渲染 ====================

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
    this.time += dt;
    const snap = computeLabSnapshot(this.lab);

    // 1. 鼓面与跳米粒物理更新
    if (this.anim.drumStickSwing > 0) {
      this.anim.drumStickSwing = Math.max(0, this.anim.drumStickSwing - dt * 4.5);
    }
    if (this.anim.drumVibAmp > 0.004) {
      this.anim.drumVibAmp *= Math.exp(-dt * 2.8);
    } else {
      this.anim.drumVibAmp = 0;
    }
    if (this.anim.drumHoldTimer > 0) {
      this.anim.drumHoldTimer = Math.max(0, this.anim.drumHoldTimer - dt);
    }

    const g = 680;
    for (const grain of this.riceGrains) {
      if (grain.y < 0 || grain.vy !== 0) {
        grain.vy += g * dt;
        grain.y += grain.vy * dt;
        grain.rot += grain.vrot * dt;
        if (grain.y >= 0) {
          grain.y = 0;
          if (Math.abs(grain.vy) > 55) {
            grain.vy = -grain.vy * 0.34;
            grain.vrot *= 0.6;
          } else {
            grain.vy = 0;
            grain.vrot = 0;
          }
        }
      }
    }

    // 2. 真空罩周期性声波视觉脉冲
    if (this.lab.apparatus === 'vacuum') {
      if (this.anim.pumpAnimTimer > 0) {
        this.anim.pumpAnimTimer = Math.max(0, this.anim.pumpAnimTimer - dt);
        if (this.anim.pumpAnimTimer === 0) this.anim.pumpPistonPos = 0;
      }
      if (this.anim.bellPulseTimer > 0) {
        this.anim.bellPulseTimer = Math.max(0, this.anim.bellPulseTimer - dt);
      } else if (!this.reducedMotion && snap.vacuum.canHear && Math.floor(this.time * 1.4) !== Math.floor((this.time - dt) * 1.4)) {
        // 持续视觉声环提示闹钟在响
        const originX = this.isMediumChamberView() ? 185 : 265;
        const originY = this.isMediumChamberView() ? 142 : 162;
        this.anim.soundRings.push({
          x: originX,
          y: originY,
          r: 22,
          maxR: 85 + snap.vacuum.gain * 105,
          alpha: 0.22 + snap.vacuum.gain * 0.48,
          color: snap.vacuum.medium === 'wood' ? '#f59e0b' : (snap.vacuum.medium === 'water' ? '#0ea5e9' : '#38bdf8'),
        });
      }
    }

    // 3. 琴弦衰减
    if (this.anim.stringVibAmp > 0.005) {
      this.anim.stringVibAmp *= Math.exp(-dt * 2.4);
    } else {
      this.anim.stringVibAmp = 0;
    }

    // 4. 水杯波纹衰减
    for (let i = 0; i < this.anim.cupRipples.length; i++) {
      if (this.anim.cupRipples[i] > 0.005) {
        this.anim.cupRipples[i] *= Math.exp(-dt * 2.5);
      } else {
        this.anim.cupRipples[i] = 0;
      }
    }
    if (this.anim.cupStrikeTimer > 0) {
      this.anim.cupStrikeTimer = Math.max(0, this.anim.cupStrikeTimer - dt);
      if (this.anim.cupStrikeTimer === 0) this.anim.cupStrikeIdx = -1;
    }

    // 5. 扩散声波环
    for (let i = this.anim.soundRings.length - 1; i >= 0; i--) {
      const ring = this.anim.soundRings[i];
      ring.r += dt * 135;
      ring.alpha -= dt * 0.62;
      if (ring.alpha <= 0.01 || ring.r >= ring.maxR) {
        this.anim.soundRings.splice(i, 1);
      }
    }

    // 6. 示波器平滑目标与相位滚动
    let targetAmp = 0;
    let targetFreq = snap.scope.freqHz || 261.6;
    if (this.lab.apparatus === 'drum') {
      const activeAmp = Math.max(this.anim.drumVibAmp, this.anim.drumHoldTimer > 0 ? this.anim.drumHoldAmp * 0.65 : 0);
      targetAmp = this.lab.strikeForce > 0 ? Math.max(activeAmp, snap.drum.amplitude * 0.48) : 0;
      targetFreq = DRUM_NATURAL_FREQ_HZ;
      this.anim.scopeColor = '#fb923c';
    } else if (this.lab.apparatus === 'vacuum') {
      const pulseBoost = 0.85 + 0.15 * Math.sin(this.time * 9);
      targetAmp = snap.vacuum.canHear ? snap.vacuum.gain * pulseBoost : 0;
      targetFreq = 523.25;
      this.anim.scopeColor = snap.vacuum.medium === 'wood' ? '#fbbf24' : '#38bdf8';
    } else if (this.lab.apparatus === 'string') {
      targetAmp = 0.36 + this.anim.stringVibAmp * 0.52;
      targetFreq = snap.string.freqHz;
      this.anim.scopeColor = '#c084fc';
    } else if (this.lab.apparatus === 'cups') {
      const cupRipple = this.anim.cupRipples[this.lab.activeCupIndex] || 0;
      targetAmp = 0.34 + cupRipple * 0.52;
      targetFreq = snap.activeCup.freqHz;
      this.anim.scopeColor = snap.activeCup.noteColor || '#2dd4bf';
    }

    this.anim.scopeFreq = lerp(this.anim.scopeFreq, targetFreq, clamp(dt * 12, 0, 1));
    this.anim.scopeAmp = lerp(this.anim.scopeAmp, targetAmp, clamp(dt * 10, 0, 1));
    if (!this.waveFrozen && !this.reducedMotion) {
      this.anim.scopePhase += dt * (4.2 + (this.anim.scopeFreq / 180));
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 上半区：实验装置舞台背景
    const bgGrad = ctx.createLinearGradient(0, 0, 0, SPLIT_Y);
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(0.75, '#eef2ff');
    bgGrad.addColorStop(1, '#e0e7ff');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, SPLIT_Y);

    // 淡雅实验室声学格栅纹理
    ctx.strokeStyle = 'rgba(99, 102, 241, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 32; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, SPLIT_Y - 26);
      ctx.stroke();
    }
    for (let y = 32; y < SPLIT_Y - 26; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 木质实验台桌面
    const benchGrad = ctx.createLinearGradient(0, SPLIT_Y - 30, 0, SPLIT_Y);
    benchGrad.addColorStop(0, '#d9a46d');
    benchGrad.addColorStop(1, '#b67d43');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, SPLIT_Y - 30, W, 30);
    ctx.fillStyle = '#925e2a';
    ctx.fillRect(0, SPLIT_Y - 30, W, 3);

    // 渲染当前实验装置
    if (this.lab.apparatus === 'drum') {
      this.drawDrumStage(ctx);
    } else if (this.lab.apparatus === 'vacuum') {
      if (this.isMediumChamberView()) {
        this.drawMediumChamberStage(ctx);
      } else {
        this.drawVacuumJarStage(ctx);
      }
    } else if (this.lab.apparatus === 'string') {
      this.drawGuitarStringStage(ctx);
    } else if (this.lab.apparatus === 'cups') {
      this.drawWaterCupsStage(ctx);
    }

    // 渲染扩散声波环（限制在上半区）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, SPLIT_Y);
    ctx.clip();
    for (const ring of this.anim.soundRings) {
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = clamp(ring.alpha, 0, 1);
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    ctx.restore();

    // 下半区：实时示波器面板
    this.drawOscilloscope(ctx);
  }

  // -------------------- 装置 1：跳米粒大鼓 --------------------
  drawDrumStage(ctx) {
    const metrics = computeDrumMetrics({ strikeForce: this.lab.strikeForce });
    const cx = 320;
    const drumTopY = 148;
    const drumW = 228;
    const drumH = 88;
    const vibOffset = this.reducedMotion
      ? 0
      : Math.sin(this.time * 58) * this.anim.drumVibAmp * 11;

    // 左侧信息卡
    this.drawStageBadge(ctx, 16, 14, 178, 72, '#fff7ed', '#fdba74', [
      { text: `🥁 状态：${metrics.loudnessLabel}`, color: '#c2410c', bold: true },
      { text: `响度：${metrics.decibels.toFixed(0)} dB`, color: '#334155' },
      { text: `米粒最大弹跳：${metrics.riceBouncePx.toFixed(0)} mm`, color: '#ea580c' },
    ]);

    // 右侧点击提示
    this.drawStagePill(ctx, W - 182, 16, '👆 点击鼓面直接敲响', '#eef2ff', '#4f46e5');

    // 鼓架支撑脚
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 86, drumTopY + drumH - 6);
    ctx.lineTo(cx - 104, SPLIT_Y - 14);
    ctx.moveTo(cx + 86, drumTopY + drumH - 6);
    ctx.lineTo(cx + 104, SPLIT_Y - 14);
    ctx.stroke();

    // 红色大鼓鼓身
    const bodyGrad = ctx.createLinearGradient(cx - drumW / 2, 0, cx + drumW / 2, 0);
    bodyGrad.addColorStop(0, '#b91c1c');
    bodyGrad.addColorStop(0.25, '#ef4444');
    bodyGrad.addColorStop(0.55, '#dc2626');
    bodyGrad.addColorStop(1, '#991b1b');
    ctx.fillStyle = bodyGrad;
    roundRectPath(ctx, cx - drumW / 2, drumTopY, drumW, drumH, 16);
    ctx.fill();
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 金色装饰箍与铆钉
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - drumW / 2 - 3, drumTopY + 10, drumW + 6, 8);
    ctx.fillRect(cx - drumW / 2 - 3, drumTopY + drumH - 18, drumW + 6, 8);
    for (let i = -3; i <= 3; i++) {
      const lx = cx + i * 32;
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, drumTopY + 18);
      ctx.lineTo(lx, drumTopY + drumH - 18);
      ctx.stroke();
    }

    // 弹性振动的鼓皮顶面
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - drumW / 2, drumTopY + 2);
    ctx.quadraticCurveTo(cx, drumTopY - 12 + vibOffset, cx + drumW / 2, drumTopY + 2);
    ctx.quadraticCurveTo(cx, drumTopY + 18 + vibOffset * 0.5, cx - drumW / 2, drumTopY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 振幅标注线（敲击后清晰对比轻敲 vs 重敲高度！）
    if (this.anim.drumLastPeakPx > 2) {
      const refX = cx + drumW / 2 + 28;
      const baseLineY = drumTopY;
      const peakY = Math.max(36, baseLineY - this.anim.drumLastPeakPx * 1.35);
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx + drumW / 2 + 8, peakY);
      ctx.lineTo(refX + 26, peakY);
      ctx.stroke();
      ctx.setLineDash([]);

      // 双向高度箭尺
      ctx.beginPath();
      ctx.moveTo(refX, baseLineY);
      ctx.lineTo(refX, peakY);
      ctx.stroke();
      ctx.fillStyle = '#c2410c';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.fillText('弹跳高度', refX + 8, (baseLineY + peakY) / 2 + 4);
    }

    // 28 粒小米粒渲染
    for (const grain of this.riceGrains) {
      const gx = cx + grain.xOffset;
      const surfaceCurve = vibOffset * (1 - Math.abs(grain.xOffset) / 120);
      const gy = drumTopY + 1 + surfaceCurve + grain.y;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(grain.rot);
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, grain.rx, grain.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 动画鼓槌
    const stickAngle = -0.52 + Math.sin(this.anim.drumStickSwing * Math.PI) * 0.55;
    ctx.save();
    ctx.translate(cx + 150, drumTopY - 46);
    ctx.rotate(stickAngle);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-108, 34);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-112, 35, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // -------------------- 装置 2A：真空罩闹钟 --------------------
  drawVacuumJarStage(ctx) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    const pressure = this.lab.medium === 'vacuum' ? 0 : this.lab.airPressurePct;
    const jarCx = 265;
    const baseY = SPLIT_Y - 26;

    // 金属真空底座
    const baseGrad = ctx.createLinearGradient(jarCx - 126, baseY - 18, jarCx + 126, baseY);
    baseGrad.addColorStop(0, '#475569');
    baseGrad.addColorStop(0.5, '#94a3b8');
    baseGrad.addColorStop(1, '#334155');
    ctx.fillStyle = baseGrad;
    roundRectPath(ctx, jarCx - 126, baseY - 18, 252, 22, 8);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 真空玻璃罩内部背景（空气越稀薄越深邃偏星空感）
    const vacuumRatio = 1 - pressure / 100;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(jarCx - 102, baseY - 18);
    ctx.lineTo(jarCx - 102, 116);
    ctx.arc(jarCx, 116, 102, Math.PI, 0, false);
    ctx.lineTo(jarCx + 102, baseY - 18);
    ctx.closePath();

    const domeGrad = ctx.createRadialGradient(jarCx - 25, 95, 16, jarCx, 140, 140);
    domeGrad.addColorStop(0, `rgba(14, 24, 52, ${0.06 + vacuumRatio * 0.72})`);
    domeGrad.addColorStop(1, `rgba(15, 23, 42, ${0.12 + vacuumRatio * 0.82})`);
    ctx.fillStyle = domeGrad;
    ctx.fill();
    ctx.clip();

    // 罩内空气分子（数量随气压真实减少，0% 时完全清空！）
    const visibleAirCount = Math.round((pressure / 100) * this.anim.airParticles.length);
    for (let i = 0; i < visibleAirCount; i++) {
      const p = this.anim.airParticles[i];
      const wobble = this.reducedMotion ? 0 : this.time * p.speed * 1.4;
      const px = jarCx + Math.cos(p.baseAngle + wobble * 0.35) * p.baseRadius * 88 + Math.sin(wobble + p.phase) * 5;
      const py = 148 + Math.sin(p.baseAngle + wobble * 0.25) * p.baseRadius * 72 + Math.cos(wobble + p.phase) * 4;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.beginPath();
      ctx.arc(px, py, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 真空状态下的星星闪烁视觉隐喻
    if (pressure <= 5) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
      const stars = [[200, 68], [322, 64], [240, 44], [304, 92], [218, 102]];
      for (const [sx, sy] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 罩内双铃小闹钟（无论是否真空，只要开启响铃，铃锤都剧烈抖动！）
    this.drawAlarmClock(ctx, jarCx, baseY - 64, this.lab.bellRinging);

    // 玻璃罩轮廓与高光
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.95)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(jarCx - 102, baseY - 18);
    ctx.lineTo(jarCx - 102, 116);
    ctx.arc(jarCx, 116, 102, Math.PI, 0, false);
    ctx.lineTo(jarCx + 102, baseY - 18);
    ctx.stroke();

    // 顶部玻璃圆把手
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.beginPath();
    ctx.arc(jarCx, 14, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 玻璃反光弧
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(jarCx, 116, 89, Math.PI * 1.15, Math.PI * 1.48);
    ctx.stroke();

    // 橡胶导气管连接到右侧抽气泵
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(jarCx + 120, baseY - 8);
    ctx.bezierCurveTo(jarCx + 158, baseY - 8, 435, baseY - 36, 466, baseY - 36);
    ctx.stroke();

    // 右侧抽气泵与气压表
    this.drawVacuumPump(ctx, 470, 108, baseY - 4, pressure);

    // 左侧信息卡（强调“铃锤在振动”与“是否听见声音”的反差！）
    this.drawStageBadge(ctx, 14, 14, 154, 86, tx.canHear ? '#f0f9ff' : '#1e293b', tx.canHear ? '#7dd3fc' : '#64748b', [
      { text: '🔔 铃锤：高速振动中！', color: tx.canHear ? '#0369a1' : '#fde047', bold: true },
      { text: `罩内空气：${pressure}%`, color: tx.canHear ? '#334155' : '#e2e8f0' },
      { text: tx.canHear ? `可听音量：${tx.audibilityPct}%` : '🔇 真空无声！', color: tx.canHear ? '#0284c7' : '#f87171', bold: true },
    ]);
  }

  drawVacuumPump(ctx, x, y, bottomY, pressure) {
    const h = bottomY - y;
    const pistonOffset = this.anim.pumpPistonPos * Math.sin((this.anim.pumpAnimTimer / 0.38) * Math.PI) * 26;

    // 气压仪表盘
    const gx = x + 64;
    const gy = y - 22;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(gx, gy, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 指针（0% 指向左侧，100% 指向右侧）
    const needleAngle = Math.PI * 0.8 + (pressure / 100) * Math.PI * 1.4;
    ctx.strokeStyle = pressure <= 5 ? '#ef4444' : '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(needleAngle) * 19, gy + Math.sin(needleAngle) * 19);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${pressure}%`, gx, gy + 16);
    ctx.textAlign = 'left';

    // 抽气筒机身
    const pumpGrad = ctx.createLinearGradient(x + 28, 0, x + 100, 0);
    pumpGrad.addColorStop(0, '#4f46e5');
    pumpGrad.addColorStop(0.5, '#6366f1');
    pumpGrad.addColorStop(1, '#3730a3');
    ctx.fillStyle = pumpGrad;
    roundRectPath(ctx, x + 32, y + 26, 64, h - 26, 10);
    ctx.fill();
    ctx.strokeStyle = '#312e81';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 活塞杆与 T 型把手
    const handleY = y + 8 + pistonOffset;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 60, handleY, 8, 28 - pistonOffset);
    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, x + 28, handleY - 8, 72, 13, 6);
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('真空抽气泵', x + 64, y + 66);
    ctx.fillStyle = '#e0e7ff';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('点击抽气', x + 64, y + 84);
    ctx.textAlign = 'left';
  }

  // -------------------- 装置 2B：固/液/气介质传声对比箱 --------------------
  drawMediumChamberStage(ctx) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    const mInfo = MEDIA[tx.medium] || MEDIA.air;

    // 传声通道箱体
    const boxX = 94;
    const boxY = 64;
    const boxW = 452;
    const boxH = 162;

    if (tx.medium === 'wood') {
      const woodGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
      woodGrad.addColorStop(0, '#f59e0b');
      woodGrad.addColorStop(0.5, '#d97706');
      woodGrad.addColorStop(1, '#b45309');
      ctx.fillStyle = woodGrad;
    } else if (tx.medium === 'water') {
      const waterGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
      waterGrad.addColorStop(0, '#bae6fd');
      waterGrad.addColorStop(0.3, '#38bdf8');
      waterGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = waterGrad;
    } else {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
    }
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 介质内部纹路 / 分子紧密程度可视化
    ctx.save();
    roundRectPath(ctx, boxX + 2, boxY + 2, boxW - 4, boxH - 4, 14);
    ctx.clip();

    if (tx.medium === 'wood') {
      // 紧密排列的固体分子点阵 + 疾速传播的纵波压缩脉冲
      ctx.strokeStyle = 'rgba(255, 247, 237, 0.25)';
      ctx.lineWidth = 2;
      for (let row = 0; row < 6; row++) {
        ctx.beginPath();
        ctx.moveTo(boxX, boxY + 18 + row * 26);
        ctx.bezierCurveTo(boxX + 150, boxY + 10 + row * 26, boxX + 310, boxY + 28 + row * 26, boxX + boxW, boxY + 18 + row * 26);
        ctx.stroke();
      }
    } else if (tx.medium === 'water') {
      // 水波高光
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      for (let i = 0; i < 14; i++) {
        const bx = boxX + 60 + i * 28;
        const by = boxY + 30 + ((i * 37 + this.time * 28) % (boxH - 46));
        ctx.beginPath();
        ctx.arc(bx, by, 3 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 沿传声通道从左到右奔跑的声波波前（速度直观对应声速！）
    const speedPx = tx.medium === 'wood' ? 320 : (tx.medium === 'water' ? 185 : 92);
    const waveCount = 5;
    for (let i = 0; i < waveCount; i++) {
      const offset = this.reducedMotion
        ? (i / waveCount) * 260
        : ((this.time * speedPx + i * (260 / waveCount)) % 260);
      const wx = 210 + offset;
      const alpha = (1 - offset / 260) * tx.gain;
      ctx.strokeStyle = tx.medium === 'wood' ? '#fef08a' : '#ffffff';
      ctx.globalAlpha = clamp(alpha, 0.1, 0.95);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(wx - 22, 144, 34, -0.75, 0.75);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 左侧声源闹钟 + 右侧听音耳麦传感器
    this.drawAlarmClock(ctx, 165, 152, true);

    // 右侧声学接收器
    ctx.fillStyle = '#0f172a';
    roundRectPath(ctx, 466, 114, 58, 62, 12);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎧', 495, 148);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`${tx.audibilityPct}%`, 495, 166);
    ctx.textAlign = 'left';

    // 顶部声速仪表条
    this.drawStageBadge(ctx, 18, 12, 232, 44, '#ffffff', '#93c5fd', [
      { text: `${mInfo.emoji} 当前介质：${mInfo.name}`, color: '#0f172a', bold: true },
      { text: `⚡ 声音传播速度：约 ${tx.speedMs} m/s`, color: '#0284c7', bold: true },
    ]);

    // 声速进度对比条
    const barX = 274;
    const barY = 16;
    const barW = 344;
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, barX, barY, barW, 38, 10);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('声速指示条', barX + 10, barY + 15);
    ctx.fillStyle = '#e2e8f0';
    roundRectPath(ctx, barX + 10, barY + 21, barW - 20, 10, 5);
    ctx.fill();
    const fillW = Math.max(12, ((tx.speedMs / 3400) * (barW - 20)));
    ctx.fillStyle = tx.medium === 'wood' ? '#ea580c' : (tx.medium === 'water' ? '#0284c7' : '#38bdf8');
    roundRectPath(ctx, barX + 10, barY + 21, fillW, 10, 5);
    ctx.fill();
  }

  drawAlarmClock(ctx, cx, cy, ringing) {
    const jitter = ringing && !this.reducedMotion ? Math.sin(this.time * 52) * 2.5 : 0;
    const hammerSwing = ringing && !this.reducedMotion ? Math.sin(this.time * 48) * 0.45 : 0;

    ctx.save();
    ctx.translate(cx + jitter * 0.4, cy);

    // 闹钟双脚
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-18, 22);
    ctx.lineTo(-24, 34);
    ctx.moveTo(18, 22);
    ctx.lineTo(24, 34);
    ctx.stroke();

    // 左右两个金属铃铛
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-20, -24, 12, Math.PI * 0.85, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(20, -24, 12, Math.PI * 1.05, Math.PI * 2.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 居中摆动的小铃锤
    ctx.save();
    ctx.translate(0, -20);
    ctx.rotate(hammerSwing);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -16);
    ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(0, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 闹钟红色圆壳与白色表盘
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();

    // 时针分针
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -11);
    ctx.moveTo(0, 0);
    ctx.lineTo(9, 4);
    ctx.stroke();

    // 铃锤高速抖动视觉括弧（即使在真空中也持续显示！）
    if (ringing) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-10, -34, 8, Math.PI * 0.7, Math.PI * 1.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, -34, 8, -Math.PI * 0.3, Math.PI * 0.3);
      ctx.stroke();
    }

    ctx.restore();
  }

  // -------------------- 装置 3：橡皮筋吉他 --------------------
  drawGuitarStringStage(ctx) {
    const cfg = this.currentConfig();
    const info = computeStringFrequency({
      lengthCm: this.lab.lengthCm,
      thickness: this.lab.thickness,
      tension: this.lab.tension,
    });
    const thickStyle = STRING_THICKNESSES[info.thicknessId] || STRING_THICKNESSES.medium;

    // 吉他木质共鸣琴箱
    const boxX = 64;
    const boxY = 92;
    const boxW = 520;
    const boxH = 128;
    const woodGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
    woodGrad.addColorStop(0, '#fcd34d');
    woodGrad.addColorStop(0.5, '#f59e0b');
    woodGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = woodGrad;
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 共鸣音孔
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.arc(415, 156, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(415, 156, 45, 0, Math.PI * 2);
    ctx.stroke();

    // 刻度尺（有效弦长 cm）
    const stringY = 156;
    const leftPegX = 104;
    const rightBridgeX = 560;
    const fretX = this.lengthToFretX(this.lab.lengthCm);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    roundRectPath(ctx, 134, 194, 430, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    for (let cm = 20; cm <= 60; cm += 10) {
      const tx = this.lengthToFretX(cm);
      ctx.fillRect(tx, 194, 1.5, 7);
      ctx.fillText(`${cm}cm`, tx, 211);
    }
    ctx.textAlign = 'left';

    // 左侧调音弦钮（随 tension 旋转！）
    ctx.save();
    ctx.translate(leftPegX, stringY);
    const pegAngle = ((this.lab.tension - 10) / 90) * Math.PI * 2.5;
    ctx.rotate(pegAngle);
    ctx.fillStyle = '#475569';
    roundRectPath(ctx, -16, -6, 32, 12, 5);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(leftPegX, stringY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 右侧固定琴桥
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, rightBridgeX - 5, stringY - 24, 12, 48, 4);
    ctx.fill();

    // 左侧非振动段（弦钮到琴码，灰色虚线感）
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.72)';
    ctx.lineWidth = Math.max(2, thickStyle.lineWidth * 0.75);
    ctx.beginPath();
    ctx.moveTo(leftPegX, stringY);
    ctx.lineTo(fretX, stringY);
    ctx.stroke();

    // 右侧有效振动段（琴码到固定桥，带实时驻波残影！）
    const activeLenPx = rightBridgeX - fretX;
    const vibMax = this.reducedMotion ? 0 : this.anim.stringVibAmp * 16;
    const vibFreq = 26 + (info.freqHz / 18);

    if (vibMax > 0.4) {
      // 振动包络阴影
      ctx.fillStyle = 'rgba(192, 132, 252, 0.28)';
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const sx = fretX + u * activeLenPx;
        const sy = stringY - Math.sin(Math.PI * u) * vibMax;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      for (let i = 32; i >= 0; i--) {
        const u = i / 32;
        const sx = fretX + u * activeLenPx;
        const sy = stringY + Math.sin(Math.PI * u) * vibMax;
        ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
    }

    // 振动橡皮筋本体
    ctx.strokeStyle = thickStyle.color;
    ctx.lineWidth = thickStyle.lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const sx = fretX + u * activeLenPx;
      const disp = Math.sin(Math.PI * u) * vibMax * Math.sin(this.time * vibFreq)
        + Math.sin(2 * Math.PI * u) * vibMax * 0.16 * Math.cos(this.time * vibFreq * 1.9);
      const sy = stringY + disp;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // 有效振动弦长双向标注
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fretX + 4, 114);
    ctx.lineTo(rightBridgeX - 4, 114);
    ctx.stroke();
    ctx.fillStyle = '#312e81';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`有效振动弦长 ${info.lengthCm} cm`, (fretX + rightBridgeX) / 2, 108);
    ctx.textAlign = 'left';

    // 可移动三角琴码（青色高亮）
    ctx.fillStyle = '#0d9488';
    ctx.strokeStyle = '#115e59';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(fretX, stringY - 2);
    ctx.lineTo(fretX - 13, stringY + 28);
    ctx.lineTo(fretX + 13, stringY + 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('琴码', fretX, stringY + 22);
    ctx.textAlign = 'left';

    // 顶部控制变量参考卡片（第 8 关）或目标音高对准提示（第 5、6 关）
    if (cfg.controlVariableRef) {
      const ref = cfg.controlVariableRef;
      const refFreq = computeStringFrequency(ref).freqHz;
      const thickOk = info.thicknessId === ref.thickness;
      const tensionOk = Math.abs(info.tension - ref.tension) <= 2;
      const lenOk = info.lengthCm <= (cfg.goal?.maxLengthCm || 35);
      this.drawStageBadge(ctx, 16, 12, 342, 66, '#f5f3ff', '#c4b5fd', [
        { text: `📌 ${ref.label}：中弦 · 松紧 ${ref.tension} · 弦长 ${ref.lengthCm} cm (${refFreq} Hz)`, color: '#4c1d95', bold: true },
        { text: `对比状态：${thickOk ? '✅ 粗细一致' : '⚠️ 粗细不同'}  ${tensionOk ? '✅ 松紧一致' : '⚠️ 松紧不同'}`, color: thickOk && tensionOk ? '#15803d' : '#b45309' },
        { text: `研究变量：${lenOk ? '✅ 弦长已明显缩短！' : '📏 请缩短实验弦长'}`, color: lenOk ? '#15803d' : '#6d28d9' },
      ]);
    } else if (cfg.targetFreqHz) {
      const tol = cfg.freqToleranceHz || 24;
      const diff = info.freqHz - cfg.targetFreqHz;
      const locked = Math.abs(diff) <= tol;
      const statusTxt = locked
        ? '🎯 精准对准金色目标音高线！'
        : (diff < 0 ? '📉 当前音调偏低（波形偏疏），需要提高频率！' : '📈 当前音调偏高（波形偏密），稍微调低一点！');
      this.drawStageBadge(ctx, 16, 12, 336, 60, locked ? '#f0fdf4' : '#fffbeb', locked ? '#86efac' : '#fde047', [
        { text: '🎯 调音目标：让示波器青色波形与金色虚线重合', color: '#0f172a', bold: true },
        { text: statusTxt, color: locked ? '#15803d' : '#b45309', bold: true },
      ]);
    } else {
      this.drawStageBadge(ctx, 16, 12, 232, 62, '#f5f3ff', '#c4b5fd', [
        { text: `🎸 ${info.thicknessName} · 张力 ${info.tension} · 弦长 ${info.lengthCm} cm`, color: '#4c1d95', bold: true },
        { text: `音高：${info.solfege} (${info.freqHz} Hz) · ${info.waveDensityLabel}`, color: '#6d28d9' },
      ]);
    }

    this.drawStagePill(ctx, W - 186, 16, '👆 点击琴弦直接拨弦', '#f3e8ff', '#6d28d9');
  }

  // -------------------- 装置 4：彩虹水杯编钟 --------------------
  drawWaterCupsStage(ctx) {
    const cfg = this.currentConfig();
    const snap = computeLabSnapshot(this.lab);
    const count = snap.cups.length;
    const targets = cfg.targetCupNotes || null;

    // 顶部模式指示
    const isBlow = this.lab.cupMode === 'blow';
    this.drawStagePill(
      ctx,
      16,
      12,
      isBlow ? '💨 当前模式：吹瓶口（点击水杯吹响，观察上方空气柱）' : '🔨 当前模式：敲击杯身（点击任意水杯直接敲响试听）',
      isBlow ? '#ecfeff' : '#f0fdfa',
      isBlow ? '#0e7490' : '#0f766e',
    );

    // 计算每个玻璃杯的位置
    const totalSpan = Math.min(540, count * 98);
    const cupW = count >= 6 ? 62 : (count === 5 ? 68 : 74);
    const cupH = 128;
    const gap = count > 1 ? (totalSpan - cupW * count) / (count - 1) : 0;
    const startX = (W - totalSpan) / 2;
    const cupBottomY = SPLIT_Y - 28;
    const cupTopY = cupBottomY - cupH;

    this.cupRects = [];

    for (let i = 0; i < count; i++) {
      const cup = snap.cups[i];
      const cx = startX + i * (cupW + gap);
      const isSelected = i === this.lab.activeCupIndex;
      const wantId = targets ? targets[i] : null;
      const matched = Boolean(wantId && cup.noteId === wantId);
      const ripple = this.anim.cupRipples[i] || 0;

      this.cupRects.push({ index: i, x: cx, y: cupTopY, w: cupW, h: cupH });

      // 选中高亮光圈
      if (isSelected) {
        ctx.fillStyle = 'rgba(20, 184, 166, 0.16)';
        roundRectPath(ctx, cx - 7, cupTopY - 8, cupW + 14, cupH + 14, 14);
        ctx.fill();
        ctx.strokeStyle = '#0d9488';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // 透明玻璃杯内腔裁剪
      ctx.save();
      roundRectPath(ctx, cx + 3, cupTopY + 3, cupW - 6, cupH - 6, 8);
      ctx.clip();

      const waterH = (cup.waterPct / 100) * (cupH - 12);
      const waterY = cupBottomY - 4 - waterH;

      // 吹瓶口模式：高亮显示水面上方的“振动空气柱”！
      if (isBlow && cup.airColumnPct > 4) {
        const airGrad = ctx.createLinearGradient(cx, cupTopY, cx, waterY);
        airGrad.addColorStop(0, `rgba(56, 189, 248, ${0.14 + ripple * 0.25})`);
        airGrad.addColorStop(1, `rgba(186, 230, 253, ${0.08 + ripple * 0.18})`);
        ctx.fillStyle = airGrad;
        ctx.fillRect(cx + 3, cupTopY + 3, cupW - 6, Math.max(0, waterY - cupTopY - 3));

        // 空气柱上下箭头线
        if (waterY - cupTopY > 26) {
          const midX = cx + cupW / 2;
          ctx.strokeStyle = 'rgba(2, 132, 199, 0.65)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(midX, cupTopY + 10);
          ctx.lineTo(midX, waterY - 8);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // 彩色水柱与水面涟漪
      if (waterH > 1) {
        ctx.fillStyle = cup.noteColor;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(cx, cupBottomY);
        ctx.lineTo(cx, waterY);
        const amp = this.reducedMotion ? 0 : ripple * 4.5;
        for (let sx = 0; sx <= cupW; sx += 6) {
          const wy = waterY + Math.sin(sx * 0.28 + this.time * 22) * amp;
          ctx.lineTo(cx + sx, wy);
        }
        ctx.lineTo(cx + cupW, cupBottomY);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;

        // 液面反光带
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + 5, waterY + 1);
        ctx.lineTo(cx + cupW - 5, waterY + 1);
        ctx.stroke();
      }
      ctx.restore();

      // 玻璃杯轮廓与刻度线
      ctx.strokeStyle = isSelected ? '#0f766e' : '#64748b';
      ctx.lineWidth = isSelected ? 3 : 2.2;
      roundRectPath(ctx, cx, cupTopY, cupW, cupH, 9);
      ctx.stroke();

      // 左侧玻璃高光条
      ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.fillRect(cx + 6, cupTopY + 10, 5, cupH - 22);

      // 杯身水量百分比标签
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${cup.waterPct}%`, cx + cupW / 2, cupBottomY + 16);

      // 杯顶音名徽章 + 目标槽位
      const badgeY = cupTopY - 34;
      ctx.fillStyle = matched ? '#dcfce7' : (isSelected ? '#ffffff' : 'rgba(255,255,255,0.9)');
      roundRectPath(ctx, cx + 2, badgeY, cupW - 4, 28, 8);
      ctx.fill();
      ctx.strokeStyle = matched ? '#16a34a' : cup.noteColor;
      ctx.lineWidth = matched ? 2.2 : 1.6;
      ctx.stroke();

      ctx.fillStyle = cup.noteColor;
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(`${cup.solfege}`, cx + cupW / 2, badgeY + 14);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.fillText(`${Math.round(cup.freqHz)}Hz`, cx + cupW / 2, badgeY + 25);

      if (wantId) {
        const wantNote = NOTE_BY_ID[wantId];
        ctx.fillStyle = matched ? '#15803d' : '#64748b';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.fillText(matched ? `✓ ${wantNote.solfege}` : `目标 ${wantNote.solfege}`, cx + cupW / 2, badgeY - 6);
      }
      ctx.textAlign = 'left';

      // 敲击木槌或吹瓶口气流动画
      if (this.anim.cupStrikeIdx === i && this.anim.cupStrikeTimer > 0) {
        const p = this.anim.cupStrikeTimer / 0.42;
        if (!isBlow) {
          // 小木槌轻敲杯壁
          ctx.save();
          ctx.translate(cx + cupW + 20, cupTopY + 52);
          ctx.rotate(-0.35 + Math.sin(p * Math.PI) * 0.48);
          ctx.strokeStyle = '#92400e';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(16, 16);
          ctx.lineTo(-18, -6);
          ctx.stroke();
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(-20, -7, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          // 吹瓶口气流飘带
          ctx.strokeStyle = `rgba(14, 165, 233, ${p * 0.9})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(cx - 12, cupTopY - 4);
          ctx.quadraticCurveTo(cx + cupW * 0.5, cupTopY - 12 + Math.sin(this.time * 20) * 3, cx + cupW + 10, cupTopY - 2);
          ctx.stroke();
        }
      }
    }
  }

  // -------------------- 底部实时示波器 --------------------
  drawOscilloscope(ctx) {
    const cfg = this.currentConfig();
    const snap = computeLabSnapshot(this.lab);
    const scopeY = SPLIT_Y;
    const scopeH = H - SPLIT_Y;

    // 金属分隔条与深色示波器外壳
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, scopeY, W, scopeH);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, scopeY, W, 3);

    // 示波器网格区域
    const plotX = 16;
    const plotY = scopeY + 30;
    const plotW = W - 32;
    const plotH = scopeH - 50;
    const midY = plotY + plotH / 2;

    // 示波器微暗荧光底屏
    ctx.fillStyle = '#07131e';
    roundRectPath(ctx, plotX, plotY, plotW, plotH, 10);
    ctx.fill();
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 网格刻度
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
    ctx.lineWidth = 1;
    const cols = 12;
    for (let i = 1; i < cols; i++) {
      const gx = plotX + (plotW / cols) * i;
      ctx.beginPath();
      ctx.moveTo(gx, plotY);
      ctx.lineTo(gx, plotY + plotH);
      ctx.stroke();
    }
    for (let r = 1; r <= 3; r++) {
      const gy = plotY + (plotH / 4) * r;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    // 零点中轴线
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.beginPath();
    ctx.moveTo(plotX, midY);
    ctx.lineTo(plotX + plotW, midY);
    ctx.stroke();

    // 顶栏读数
    ctx.fillStyle = this.anim.scopeAmp > 0.02 ? (this.waveFrozen ? '#fbbf24' : '#22c55e') : '#64748b';
    ctx.beginPath();
    ctx.arc(24, scopeY + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(this.waveFrozen ? '📈 实时示波器（已定格）' : '📈 实时示波器', 35, scopeY + 21);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11.5px monospace';
    ctx.fillText(`频率 ${this.anim.scopeFreq.toFixed(1)} Hz`, W - 245, scopeY + 21, 120);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`响度 ${snap.scope.decibels.toFixed(0)} dB`, W - 155, scopeY + 21, 82);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(snap.scope.label, W - 16, scopeY + 21, 130);
    ctx.textAlign = 'left';

    // 如果当前关卡有目标音高线（第 5、6 关），绘制金色虚线参考波！
    ctx.save();
    roundRectPath(ctx, plotX + 2, plotY + 2, plotW - 4, plotH - 4, 8);
    ctx.clip();

    if (!this.isSandbox && cfg.targetFreqHz && this.lab.apparatus === 'string') {
      const refSamples = sampleOscilloscopeWave({
        freqHz: cfg.targetFreqHz,
        amplitude: 0.72,
        phase: this.anim.scopePhase * (cfg.targetFreqHz / Math.max(80, this.anim.scopeFreq)),
        sampleCount: 180,
      });
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (let i = 0; i < refSamples.length; i++) {
        const sx = plotX + (i / (refSamples.length - 1)) * plotW;
        const sy = midY - refSamples[i] * (plotH * 0.42);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillText('--- 金色虚线：目标音高波形', plotX + 10, plotY + 15);
    }

    // 绘制实时发光主波形
    const liveSamples = sampleOscilloscopeWave({
      freqHz: this.anim.scopeFreq,
      amplitude: this.anim.scopeAmp,
      phase: this.anim.scopePhase,
      sampleCount: 200,
    });

    // 外层荧光光晕
    ctx.strokeStyle = this.anim.scopeColor;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let i = 0; i < liveSamples.length; i++) {
      const sx = plotX + (i / (liveSamples.length - 1)) * plotW;
      const sy = midY - liveSamples[i] * (plotH * 0.42);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // 锐利核心波形线
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.anim.scopeColor;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 无声提示水印
    if (this.anim.scopeAmp < 0.015) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const silentText = this.lab.apparatus === 'vacuum'
        ? '━━━ 真空无介质，声波振幅 = 0（一片寂静） ━━━'
        : '━━━ 当前静止无振动（振幅 = 0） ━━━';
      ctx.fillText(silentText, W / 2, midY - 12);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // 底部读波教学小贴士
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('波形越密 = 频率越高（音调高）  ｜  波形越高 = 振幅越大（响度大）', W / 2, H - 6);
    ctx.textAlign = 'left';
  }

  // -------------------- 画布辅助标签 --------------------
  drawStageBadge(ctx, x, y, w, h, bg, border, lines) {
    ctx.fillStyle = bg;
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    lines.forEach((line, idx) => {
      ctx.fillStyle = line.color || '#0f172a';
      ctx.font = `${line.bold ? 'bold ' : ''}11.5px sans-serif`;
      ctx.fillText(line.text, x + 10, y + 20 + idx * 20);
    });
  }

  drawStagePill(ctx, x, y, text, bg, color) {
    ctx.font = 'bold 11.5px sans-serif';
    const tw = ctx.measureText(text).width;
    const w = tw + 20;
    ctx.fillStyle = bg;
    roundRectPath(ctx, x, y, w, 26, 13);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 10, y + 17);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__soundWaveLab = new SoundWaveLabGame();
  });
}
