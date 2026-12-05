// 热传导与保温实验室 (heat-transfer-lab) - 60fps 红外热成像与热学探究实验交互引擎
import {
  AMBIENT_TEMP_C,
  HOT_END_TEMP_C,
  THERMOS_START_TEMP_C,
  THERMOS_DURATION_MIN,
  SOLAR_DURATION_MIN,
  BALLOON_CLOUD_ALTITUDE_M,
  BALLOON_MAX_ALTITUDE_M,
  MATERIALS,
  MATERIAL_ORDER,
  CUP_MATERIALS,
  WRAP_MATERIALS,
  SOLAR_COLORS,
  SOLAR_COLOR_ORDER,
  tempToThermalRGB,
  simulateConductionRods,
  computeConvection,
  simulateThermosCooling,
  simulateSolarComparison,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:heat-transfer-lab';
const W = 640;
const H = 380;

const SANDBOX_BENCHES = [
  { id: 'conduction', mode: 'race', label: '🔥 五棒导热' },
  { id: 'handle', mode: 'handle', label: '🍳 隔热锅柄' },
  { id: 'convection', mode: 'convection', label: '🌊 对流烧杯' },
  { id: 'balloon', mode: 'balloon', label: '🎈 热气球' },
  { id: 'solar', mode: 'solar', label: '☀️ 阳光吸热' },
  { id: 'thermos', mode: 'thermos', label: '🧋 保温杯' },
];

const BARE_METAL_BASELINE = simulateThermosCooling({
  cupMaterial: 'metal',
  wrapMaterial: 'none',
  hasLid: false,
  hasFoil: false,
  durationMin: THERMOS_DURATION_MIN,
});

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

class HeatTransferLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.speedMultiplier = 1;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 实时动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      balloonAltM: 0,
      balloonWasLifted: false,
      dropSoundCount: 0,
      droppedKeys: new Set(),
      fallingMatches: [],
      convectionParticles: this.createConvectionParticles(),
      steamParticles: this.createSteamParticles(),
      bubbleTimer: 0,
    };

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  createConvectionParticles() {
    const arr = [];
    for (let i = 0; i < 68; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        temp: AMBIENT_TEMP_C,
        radius: 3 + (i % 3) * 1.1,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return arr;
  }

  createSteamParticles() {
    const arr = [];
    for (let i = 0; i < 18; i++) {
      arr.push({
        x: (Math.random() - 0.5) * 68,
        y: Math.random() * 80,
        speed: 18 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return arr;
  }

  cloneState(src = {}) {
    return {
      sandboxScene: src.sandboxScene || 'conduction',
      conductionMode: src.conductionMode || 'race',
      burnerOn: Boolean(src.burnerOn),
      elapsedSec: Number(src.elapsedSec) || 0,
      thermalView: Boolean(src.thermalView),
      thermalViewed: Boolean(src.thermalViewed || src.thermalView),
      handleMaterial: src.handleMaterial || 'iron',
      testedHandles: Array.isArray(src.testedHandles) ? [...src.testedHandles] : [],
      heaterPos: src.heaterPos || 'off',
      convectionSec: src.convectionSec !== undefined ? Number(src.convectionSec) : 25,
      burnerPower: Number(src.burnerPower) || 0,
      sunOn: Boolean(src.sunOn),
      solarColor: src.solarColor || 'black',
      solarMin: src.solarMin !== undefined ? Number(src.solarMin) : SOLAR_DURATION_MIN,
      testedSolarColors: Array.isArray(src.testedSolarColors) ? [...src.testedSolarColors] : [],
      cupMaterial: src.cupMaterial || 'glass',
      wrapMaterial: src.wrapMaterial || 'none',
      hasLid: Boolean(src.hasLid),
      hasFoil: Boolean(src.hasFoil),
      thermosMin: src.thermosMin !== undefined ? Number(src.thermosMin) : THERMOS_DURATION_MIN,
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (this.isSandbox) return this.lab.sandboxScene || 'conduction';
    return LEVELS[this.levelIdx].scene;
  }

  activeConductionMode() {
    if (this.isSandbox) return this.lab.conductionMode || 'race';
    return LEVELS[this.levelIdx].conductionMode || 'race';
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LEVELS.length);
    } catch {
      return {};
    }
  }

  saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // 忽略隐私模式存储受限
    }
  }

  bindDOM() {
    this.el = {
      totalStars: document.getElementById('total-stars'),
      muteBtn: document.getElementById('mute-btn'),
      chapterStrip: document.getElementById('chapter-strip'),
      levelStrip: document.getElementById('level-strip'),
      questionText: document.getElementById('question-text'),
      speakBtn: document.getElementById('speak-btn'),
      levelTag: document.getElementById('level-tag'),
      canvasFrame: document.getElementById('canvas-frame'),
      canvas: document.getElementById('stage-canvas'),
      thermalBtn: document.getElementById('thermal-toggle-btn'),
      badge1: document.getElementById('status-badge-1'),
      badge2: document.getElementById('status-badge-2'),
      badge3: document.getElementById('status-badge-3'),

      ctrlSandboxBench: document.getElementById('ctrl-sandbox-bench'),
      sandboxBenchVal: document.getElementById('sandbox-bench-val'),
      sandboxBenchBtns: document.getElementById('sandbox-bench-btns'),

      ctrlBurner: document.getElementById('ctrl-burner'),
      burnerTimeVal: document.getElementById('burner-time-val'),
      burnerToggleBtn: document.getElementById('burner-toggle-btn'),
      burnerReplayBtn: document.getElementById('burner-replay-btn'),
      burnerDropSummary: document.getElementById('burner-drop-summary'),
      speedToggleBtn: document.getElementById('speed-toggle-btn'),

      ctrlHandle: document.getElementById('ctrl-handle'),
      handleTempVal: document.getElementById('handle-temp-val'),
      handleGrid: document.getElementById('handle-grid'),

      ctrlHeater: document.getElementById('ctrl-heater'),
      heaterVal: document.getElementById('heater-val'),
      heaterButtons: document.getElementById('heater-buttons'),
      convectionMetrics: document.getElementById('convection-metrics'),

      ctrlBalloon: document.getElementById('ctrl-balloon'),
      balloonTempVal: document.getElementById('balloon-temp-val'),
      balloonDec: document.getElementById('balloon-dec'),
      balloonSlider: document.getElementById('balloon-slider'),
      balloonInc: document.getElementById('balloon-inc'),
      balloonMetrics: document.getElementById('balloon-metrics'),

      ctrlSolar: document.getElementById('ctrl-solar'),
      solarTempVal: document.getElementById('solar-temp-val'),
      sunToggleBtn: document.getElementById('sun-toggle-btn'),
      solarColorGrid: document.getElementById('solar-color-grid'),

      ctrlThermosCup: document.getElementById('ctrl-thermos-cup'),
      cupMatVal: document.getElementById('cup-mat-val'),
      cupMatBtns: document.getElementById('cup-mat-btns'),

      ctrlThermosWrap: document.getElementById('ctrl-thermos-wrap'),
      wrapMatVal: document.getElementById('wrap-mat-val'),
      wrapMatBtns: document.getElementById('wrap-mat-btns'),

      ctrlThermosToggles: document.getElementById('ctrl-thermos-toggles'),
      thermosFinalVal: document.getElementById('thermos-final-val'),
      lidToggleBtn: document.getElementById('lid-toggle-btn'),
      lidStateSub: document.getElementById('lid-state-sub'),
      foilToggleBtn: document.getElementById('foil-toggle-btn'),
      foilStateSub: document.getElementById('foil-state-sub'),

      ctrlChoice: document.getElementById('ctrl-choice'),
      choiceList: document.getElementById('choice-list'),

      sandboxTelemetry: document.getElementById('sandbox-telemetry'),
      teleK1: document.getElementById('tele-k-1'),
      teleV1: document.getElementById('tele-v-1'),
      teleK2: document.getElementById('tele-k-2'),
      teleV2: document.getElementById('tele-v-2'),
      teleK3: document.getElementById('tele-k-3'),
      teleV3: document.getElementById('tele-v-3'),
      teleK4: document.getElementById('tele-k-4'),
      teleV4: document.getElementById('tele-v-4'),

      submitBtn: document.getElementById('submit-btn'),
      helperRow: document.getElementById('helper-row'),
      hintBtn: document.getElementById('hint-btn'),
      resetBtn: document.getElementById('reset-btn'),
      feedbackBox: document.getElementById('feedback-box'),
      scienceCard: document.getElementById('science-card'),
      scienceTitle: document.getElementById('science-title'),
      scienceBody: document.getElementById('science-body'),
      scienceFormula: document.getElementById('science-formula'),
      nextBtn: document.getElementById('next-btn'),
    };

    this.ctx = this.el.canvas.getContext('2d');
    this.setupCanvasScale();
  }

  setupCanvasScale() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.el.canvas.width = W * dpr;
    this.el.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindEvents() {
    window.addEventListener('resize', () => this.setupCanvasScale());

    this.el.muteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.el.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.el.muteBtn.classList.toggle('active', muted);
    });

    this.el.speakBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.el.thermalBtn.addEventListener('click', () => {
      this.toggleThermalView();
    });

    this.el.burnerToggleBtn.addEventListener('click', () => {
      this.toggleBurner();
    });

    this.el.burnerReplayBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.elapsedSec = 0;
      this.lab.burnerOn = true;
      this.resetMatchPhysics();
      sound.playFlameWhoosh();
      this.syncControls();
    });

    this.el.speedToggleBtn.addEventListener('click', () => {
      sound.playClick();
      this.speedMultiplier = this.speedMultiplier === 1 ? 2 : 1;
      this.syncControls();
    });

    this.el.heaterButtons.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-heater]');
      if (!btn) return;
      const pos = btn.dataset.heater;
      this.lab.heaterPos = pos;
      this.lab.convectionSec = pos === 'off' ? 0 : 10;
      if (pos === 'bottom' || pos === 'top') {
        sound.playConvectionBubble();
      } else {
        sound.playClick();
      }
      this.syncControls();
    });

    this.el.balloonSlider.addEventListener('input', (e) => {
      this.setBalloonPower(Number(e.target.value), false);
    });

    this.el.balloonDec.addEventListener('click', () => {
      sound.playClick();
      this.setBalloonPower(this.lab.burnerPower - 10, true);
    });

    this.el.balloonInc.addEventListener('click', () => {
      sound.playFlameWhoosh();
      this.setBalloonPower(this.lab.burnerPower + 10, true);
    });

    this.el.sunToggleBtn.addEventListener('click', () => {
      this.lab.sunOn = !this.lab.sunOn;
      if (this.lab.sunOn) {
        sound.playThermometerBeep();
      } else {
        sound.playClick();
      }
      this.syncControls();
    });

    this.el.lidToggleBtn.addEventListener('click', () => {
      this.lab.hasLid = !this.lab.hasLid;
      sound.playThermometerBeep();
      this.syncControls();
    });

    this.el.foilToggleBtn.addEventListener('click', () => {
      this.lab.hasFoil = !this.lab.hasFoil;
      sound.playThermometerBeep();
      this.syncControls();
    });

    this.el.submitBtn.addEventListener('click', () => this.submitExperiment());
    this.el.hintBtn.addEventListener('click', () => this.showHint());
    this.el.resetBtn.addEventListener('click', () => this.resetCurrent());
    this.el.nextBtn.addEventListener('click', () => this.goNextLevel());

    // 键盘快捷键支持
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Enter' && !this.isSandbox) {
          e.preventDefault();
          this.submitExperiment();
        }
        return;
      }
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        this.toggleThermalView();
      } else if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        if (this.solved && !this.el.scienceCard.hidden) {
          this.goNextLevel();
        } else {
          this.submitExperiment();
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const scene = this.activeScene();
        const delta = e.key === 'ArrowRight' ? 8 : -8;
        if (scene === 'balloon') {
          e.preventDefault();
          this.setBalloonPower(this.lab.burnerPower + delta, true);
        }
      } else if (e.key === ' ' && document.activeElement === document.body) {
        const scene = this.activeScene();
        if (scene === 'conduction' && this.activeConductionMode() === 'race') {
          e.preventDefault();
          this.toggleBurner();
        } else if (scene === 'solar') {
          e.preventDefault();
          this.lab.sunOn = !this.lab.sunOn;
          sound.playThermometerBeep();
          this.syncControls();
        }
      }
    });
  }

  toggleThermalView() {
    this.lab.thermalView = !this.lab.thermalView;
    if (this.lab.thermalView) {
      this.lab.thermalViewed = true;
      sound.playThermometerBeep();
    } else {
      sound.playClick();
    }
    this.syncControls();
  }

  toggleBurner() {
    this.lab.burnerOn = !this.lab.burnerOn;
    if (this.lab.burnerOn) {
      if (this.lab.elapsedSec >= 35) {
        this.lab.elapsedSec = 0;
        this.resetMatchPhysics();
      }
      sound.playFlameWhoosh();
    } else {
      sound.playClick();
    }
    this.syncControls();
  }

  setBalloonPower(power, withSfx = false) {
    const next = clamp(Math.round(power), 0, 100);
    const prevConv = computeConvection({ burnerPower: this.lab.burnerPower });
    this.lab.burnerPower = next;
    const nextConv = computeConvection({ burnerPower: next });
    if (!prevConv.canLift && nextConv.canLift) {
      sound.playBalloonLift();
      this.anim.balloonWasLifted = true;
    } else if (withSfx && next > 0) {
      sound.playThermometerBeep();
    }
    this.syncControls();
  }

  resetMatchPhysics() {
    this.anim.droppedKeys.clear();
    this.anim.fallingMatches = [];
    this.anim.dropSoundCount = 0;
  }

  renderNav() {
    // 顶部星级统计
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.el.totalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    // 渲染 3 篇章 + 自由实验台标签
    this.el.chapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.isSandbox && activeChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      const chStars = LEVELS
        .filter((lv) => lv.chapter === ch.id)
        .reduce((sum, lv) => sum + (this.progress[lv.id] || 0), 0);
      btn.textContent = `${ch.icon} ${ch.name} (${chStars}/12⭐)`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
      });
      this.el.chapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox();
    });
    this.el.chapterStrip.appendChild(sbBtn);

    // 渲染当前篇章的 4 个关卡直选 或 沙盒预设
    this.el.levelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playClick();
          Object.assign(this.lab, this.cloneState({ ...this.lab, ...preset.state }));
          this.resetMatchPhysics();
          this.setFeedback(preset.tip, 'ok');
          this.syncControls();
        });
        this.el.levelStrip.appendChild(btn);
      }
      return;
    }

    const chapterLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.el.levelStrip.appendChild(btn);
    }
  }

  loadLevel(idx, announceChapter = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.speedMultiplier = 1;
    this.lab = this.cloneState(level.initialState);
    this.resetMatchPhysics();
    this.anim.balloonAltM = 0;
    this.anim.balloonWasLifted = false;

    this.el.questionText.textContent = level.question;
    this.el.levelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.el.levelTag.classList.remove('sandbox');
    this.el.submitBtn.hidden = false;
    this.el.hintBtn.hidden = false;
    this.el.helperRow.classList.remove('single');
    this.el.scienceCard.hidden = true;
    this.setFeedback('观察实验台现象并动手调节右侧仪器，准备好后点击「验证实验结果」！', '');

    this.buildDynamicControlButtons();
    this.renderNav();
    this.syncControls();

    if (announceChapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  enterSandbox() {
    this.isSandbox = true;
    this.solved = false;
    this.speedMultiplier = 1;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.resetMatchPhysics();
    this.anim.balloonAltM = 0;

    this.el.questionText.textContent = SANDBOX_MODE.question;
    this.el.levelTag.textContent = '🧪 自由沙盒';
    this.el.levelTag.classList.add('sandbox');
    this.el.submitBtn.hidden = true;
    this.el.hintBtn.hidden = true;
    this.el.helperRow.classList.add('single');
    this.el.scienceCard.hidden = true;
    this.setFeedback('自由实验模式！点击上方快捷实验预设，或自由切换实验台装置与红外热成像！', 'ok');

    this.buildDynamicControlButtons();
    this.renderNav();
    this.syncControls();
    sound.speak('sandbox');
  }

  resetCurrent() {
    sound.playClick();
    if (this.isSandbox) {
      const bench = this.lab.sandboxScene;
      const mode = this.lab.conductionMode;
      this.lab = this.cloneState(SANDBOX_MODE.initialState);
      this.lab.sandboxScene = bench;
      this.lab.conductionMode = mode;
      this.resetMatchPhysics();
      this.setFeedback('已重置当前自由实验台参数，继续自由探索吧！', '');
      this.syncControls();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  goNextLevel() {
    sound.playClick();
    if (this.levelIdx + 1 < LEVELS.length) {
      const prevChapter = LEVELS[this.levelIdx].chapter;
      const nextChapter = LEVELS[this.levelIdx + 1].chapter;
      this.loadLevel(this.levelIdx + 1, nextChapter !== prevChapter);
    } else {
      this.enterSandbox();
    }
  }

  buildDynamicControlButtons() {
    // 1. 沙盒装置按钮
    this.el.sandboxBenchBtns.innerHTML = '';
    for (const bench of SANDBOX_BENCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.benchId = bench.id;
      btn.textContent = bench.label;
      btn.addEventListener('click', () => {
        sound.playClick();
        if (bench.id === 'handle') {
          this.lab.sandboxScene = 'conduction';
          this.lab.conductionMode = 'handle';
          this.lab.burnerOn = true;
          this.lab.elapsedSec = 18;
        } else {
          this.lab.sandboxScene = bench.id;
          if (bench.id === 'conduction') {
            this.lab.conductionMode = 'race';
            this.lab.elapsedSec = 0;
            this.lab.burnerOn = true;
            this.resetMatchPhysics();
          }
        }
        this.syncControls();
      });
      this.el.sandboxBenchBtns.appendChild(btn);
    }

    // 2. 锅柄材质按钮
    this.el.handleGrid.innerHTML = '';
    for (const matId of MATERIAL_ORDER) {
      const mat = MATERIALS[matId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mat-btn';
      btn.dataset.matId = matId;
      btn.innerHTML = `<span>${mat.emoji} ${mat.name}</span><span class="tested-tag" hidden>✓</span>`;
      btn.addEventListener('click', () => {
        this.lab.handleMaterial = matId;
        if (!this.lab.testedHandles.includes(matId)) {
          this.lab.testedHandles.push(matId);
        }
        sound.playThermometerBeep();
        this.syncControls();
      });
      this.el.handleGrid.appendChild(btn);
    }

    // 3. 太阳吸热杯子颜色按钮
    this.el.solarColorGrid.innerHTML = '';
    for (const colorId of SOLAR_COLOR_ORDER) {
      const c = SOLAR_COLORS[colorId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mat-btn';
      btn.dataset.solarId = colorId;
      btn.innerHTML = `<span>${c.emoji} ${c.shortName}</span><span class="tested-tag" hidden>✓</span>`;
      btn.addEventListener('click', () => {
        this.lab.solarColor = colorId;
        if (!this.lab.testedSolarColors.includes(colorId)) {
          this.lab.testedSolarColors.push(colorId);
        }
        sound.playThermometerBeep();
        this.syncControls();
      });
      this.el.solarColorGrid.appendChild(btn);
    }

    // 4. 保温杯内胆按钮
    this.el.cupMatBtns.innerHTML = '';
    for (const cup of Object.values(CUP_MATERIALS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.cupId = cup.id;
      btn.textContent = `${cup.emoji} ${cup.name}`;
      btn.addEventListener('click', () => {
        this.lab.cupMaterial = cup.id;
        sound.playThermometerBeep();
        this.syncControls();
      });
      this.el.cupMatBtns.appendChild(btn);
    }

    // 5. 保温杯隔热外套按钮
    this.el.wrapMatBtns.innerHTML = '';
    for (const wrap of Object.values(WRAP_MATERIALS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.wrapId = wrap.id;
      btn.textContent = `${wrap.emoji} ${wrap.name}`;
      btn.addEventListener('click', () => {
        this.lab.wrapMaterial = wrap.id;
        sound.playThermometerBeep();
        this.syncControls();
      });
      this.el.wrapMatBtns.appendChild(btn);
    }

    // 6. 科学结论选择题按钮
    this.el.choiceList.innerHTML = '';
    const cfg = this.currentConfig();
    if (!this.isSandbox && Array.isArray(cfg.choices) && cfg.choices.length > 0) {
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.dataset.choiceId = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.lab.selectedChoice = ch.id;
          this.syncControls();
        });
        this.el.choiceList.appendChild(btn);
      }
    }
  }

  syncControls() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();
    const controls = new Set(cfg.controls || []);
    const snap = computeLabSnapshot(this.lab, this.isSandbox ? null : cfg);

    // 红外热成像按钮同步
    this.el.thermalBtn.classList.toggle('active', this.lab.thermalView);
    this.el.thermalBtn.setAttribute('aria-pressed', String(this.lab.thermalView));
    this.el.thermalBtn.textContent = this.lab.thermalView ? '🌡️ 红外热成像视图：开' : '🌡️ 红外热成像视图：关';
    this.el.canvasFrame.classList.toggle('thermal-on', this.lab.thermalView);

    // 显隐各控制面板
    this.el.ctrlSandboxBench.hidden = !this.isSandbox;
    this.el.sandboxTelemetry.hidden = !this.isSandbox;

    const showBurner = this.isSandbox
      ? (scene === 'conduction' && condMode === 'race')
      : controls.has('burnerToggle');
    const showHandle = this.isSandbox
      ? (scene === 'conduction' && condMode === 'handle')
      : controls.has('handleSelect');
    const showHeater = this.isSandbox
      ? scene === 'convection'
      : controls.has('heaterPlacement');
    const showBalloon = this.isSandbox
      ? scene === 'balloon'
      : controls.has('balloonBurner');
    const showSolar = this.isSandbox
      ? scene === 'solar'
      : (controls.has('sunToggle') || controls.has('solarCupSelect'));
    const showCup = this.isSandbox
      ? scene === 'thermos'
      : controls.has('cupSelect');
    const showWrap = this.isSandbox
      ? scene === 'thermos'
      : controls.has('wrapSelect');
    const showLid = this.isSandbox ? scene === 'thermos' : controls.has('lidToggle');
    const showFoil = this.isSandbox ? scene === 'thermos' : controls.has('foilToggle');
    const showToggles = showLid || showFoil;
    const showChoice = !this.isSandbox && controls.has('choice') && Array.isArray(cfg.choices);

    this.el.ctrlBurner.hidden = !showBurner;
    this.el.ctrlHandle.hidden = !showHandle;
    this.el.ctrlHeater.hidden = !showHeater;
    this.el.ctrlBalloon.hidden = !showBalloon;
    this.el.ctrlSolar.hidden = !showSolar;
    this.el.ctrlThermosCup.hidden = !showCup;
    this.el.ctrlThermosWrap.hidden = !showWrap;
    this.el.ctrlThermosToggles.hidden = !showToggles;
    this.el.lidToggleBtn.hidden = !showLid;
    this.el.foilToggleBtn.hidden = !showFoil;
    this.el.ctrlChoice.hidden = !showChoice;

    const toggleGrid = this.el.ctrlThermosToggles.querySelector('.toggle-grid');
    if (toggleGrid) {
      toggleGrid.classList.toggle('single', showLid !== showFoil);
    }

    // 1. 沙盒装置高亮
    if (this.isSandbox) {
      const currentBenchId = scene === 'conduction' && condMode === 'handle' ? 'handle' : scene;
      const benchObj = SANDBOX_BENCHES.find((b) => b.id === currentBenchId);
      this.el.sandboxBenchVal.textContent = benchObj ? benchObj.label : '自由探索';
      for (const btn of this.el.sandboxBenchBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.benchId === currentBenchId);
      }
    }

    // 2. 酒精灯状态
    if (showBurner) {
      this.el.burnerTimeVal.textContent = `已加热 ${this.lab.elapsedSec.toFixed(1)} s`;
      this.el.burnerToggleBtn.textContent = this.lab.burnerOn ? '🧯 熄灭酒精灯' : '🔥 点燃酒精灯';
      this.el.burnerToggleBtn.classList.toggle('lit', this.lab.burnerOn);
      this.el.speedToggleBtn.textContent = this.speedMultiplier > 1 ? '⏩ 2× 快进中' : '⏩ 1× 正常';
      this.el.speedToggleBtn.classList.toggle('active', this.speedMultiplier > 1);
      const droppedTotal = snap.conduction.rods.reduce((s, r) => s + r.droppedCount, 0);
      this.el.burnerDropSummary.textContent = this.lab.burnerOn
        ? `已融化掉落 ${droppedTotal} / 15 根火柴 · 观察紫铜/铝/铁/玻璃/木头温差`
        : '点击点燃酒精灯，观察五根导热棒上的蜡粘火柴谁先掉落！';
    }

    // 3. 锅柄材质状态
    if (showHandle) {
      const hr = snap.handleRod;
      const safeTag = hr.safetyLevel === 'safe' ? '清凉安全' : (hr.safetyLevel === 'warm' ? '温热注意' : '烫手危险');
      this.el.handleTempVal.textContent = `${hr.name}握柄 ${hr.gripTempC}℃ · ${safeTag}`;
      for (const btn of this.el.handleGrid.querySelectorAll('.mat-btn')) {
        const id = btn.dataset.matId;
        btn.classList.toggle('active', id === this.lab.handleMaterial);
        const tag = btn.querySelector('.tested-tag');
        if (tag) tag.hidden = !this.lab.testedHandles.includes(id);
      }
    }

    // 4. 烧杯对流状态
    if (showHeater) {
      const posNames = { bottom: '底部加热（强对流）', top: '顶部加热（上热下冷）', off: '已关闭' };
      this.el.heaterVal.textContent = posNames[this.lab.heaterPos] || '关闭';
      for (const btn of this.el.heaterButtons.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.heater === this.lab.heaterPos);
      }
      this.el.convectionMetrics.textContent = `上层 ${snap.convection.topTempC}℃ ｜ 底层 ${snap.convection.bottomTempC}℃ ｜ 温差 ${snap.convection.tempSpreadC}℃`;
    }

    // 5. 热气球控制状态
    if (showBalloon) {
      const conv = snap.convection;
      this.el.balloonSlider.value = String(Math.round(this.lab.burnerPower));
      this.el.balloonTempVal.textContent = `气囊 ${conv.innerTempC}℃`;
      const liftSign = conv.netLiftN >= 0 ? '+' : '';
      this.el.balloonMetrics.textContent = `内部密度 ${conv.innerDensityKgM3} kg/m³ (外部 ${conv.ambientDensityKgM3}) · 净升力 ${liftSign}${conv.netLiftN} N`;
    }

    // 6. 太阳辐射状态
    if (showSolar) {
      this.el.sunToggleBtn.textContent = this.lab.sunOn ? '🌙 关闭模拟太阳光' : '☀️ 打开模拟太阳光';
      this.el.sunToggleBtn.classList.toggle('lit', this.lab.sunOn);
      this.el.solarTempVal.textContent = `${snap.solar.finalTempC}℃ (+${snap.solar.deltaTempC}℃)`;
      for (const btn of this.el.solarColorGrid.querySelectorAll('.mat-btn')) {
        const id = btn.dataset.solarId;
        btn.classList.toggle('active', id === this.lab.solarColor);
        const tag = btn.querySelector('.tested-tag');
        if (tag) tag.hidden = !this.lab.testedSolarColors.includes(id);
      }
    }

    // 7. 保温杯控件状态
    if (showCup) {
      this.el.cupMatVal.textContent = CUP_MATERIALS[this.lab.cupMaterial]?.name || '玻璃杯';
      for (const btn of this.el.cupMatBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.cupId === this.lab.cupMaterial);
      }
    }

    if (showWrap) {
      this.el.wrapMatVal.textContent = WRAP_MATERIALS[this.lab.wrapMaterial]?.name || '无包裹';
      for (const btn of this.el.wrapMatBtns.querySelectorAll('.seg-btn')) {
        btn.classList.toggle('active', btn.dataset.wrapId === this.lab.wrapMaterial);
      }
    }

    if (showToggles) {
      this.el.thermosFinalVal.textContent = `10分余温 ${snap.thermos.finalTempC}℃ (-${snap.thermos.tempDropC}℃)`;
      this.el.lidToggleBtn.classList.toggle('active', this.lab.hasLid);
      this.el.lidStateSub.textContent = this.lab.hasLid ? '已盖紧（阻挡对流）' : '当前：敞口散热';
      this.el.foilToggleBtn.classList.toggle('active', this.lab.hasFoil);
      this.el.foilStateSub.textContent = this.lab.hasFoil ? '已加装（反射辐射）' : '当前：未安装';
    }

    // 8. 选择题同步
    if (showChoice) {
      for (const btn of this.el.choiceList.querySelectorAll('.choice-btn')) {
        const selected = btn.dataset.choiceId === this.lab.selectedChoice;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-checked', String(selected));
      }
    }

    this.syncStatusBadges(snap, scene, condMode);
  }

  syncStatusBadges(snap, scene, condMode) {
    const { badge1, badge2, badge3 } = this.el;
    badge1.className = 'status-pill';

    if (scene === 'conduction' && condMode === 'race') {
      const cu = snap.conduction.byId.copper;
      const wood = snap.conduction.byId.wood;
      badge1.classList.add(this.lab.burnerOn ? 'state-hot' : 'state-idle');
      badge1.textContent = this.lab.burnerOn ? `🔥 加热中 ${this.lab.elapsedSec.toFixed(1)}s` : '⏳ 待点燃酒精灯';
      badge2.textContent = `紫铜末端 ${cu.tipTempC}℃`;
      badge3.textContent = `木头末端 ${wood.tipTempC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🔥 紫铜末端', `${cu.tipTempC}℃`, '🪵 木头末端', `${wood.tipTempC}℃`, '🏆 紫铜首掉', `${cu.firstDropSec}s`, '📊 良/不良导体', '铜>铝>铁>>玻>木');
      }
    } else if (scene === 'conduction' && condMode === 'handle') {
      const hr = snap.handleRod;
      badge1.classList.add(hr.safetyLevel === 'safe' ? 'state-safe' : (hr.safetyLevel === 'warm' ? 'temp-pill' : 'state-hot'));
      badge1.textContent = hr.safetyLevel === 'safe' ? '✅ 握柄清凉安全' : (hr.safetyLevel === 'warm' ? '⚠️ 握柄微烫' : '🔥 握柄滚烫危险');
      badge2.textContent = `${hr.name}握柄 ${hr.gripTempC}℃`;
      badge3.textContent = hr.categoryLabel;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🍳 锅底温度', `${HOT_END_TEMP_C}℃`, '✋ 握柄温度', `${hr.gripTempC}℃`, '⚡ 导热系数 k', `${hr.k}`, '🛡️ 安全评估', hr.safetyLevel === 'safe' ? '清凉护手' : '注意烫手');
      }
    } else if (scene === 'convection') {
      const conv = snap.convection;
      badge1.classList.add(conv.heaterPos === 'bottom' ? 'state-hot' : (conv.heaterPos === 'top' ? 'state-cool' : 'state-idle'));
      badge1.textContent = conv.heaterPos === 'bottom' ? '🌀 红蓝强对流' : (conv.heaterPos === 'top' ? '🧊 上热下冷分层' : '⏹️ 水体静止');
      badge2.textContent = `上 ${conv.topTempC}℃ / 底 ${conv.bottomTempC}℃`;
      badge3.textContent = `均温 ${conv.avgTempC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('⬆️ 水面上层', `${conv.topTempC}℃`, '⬇️ 烧杯底层', `${conv.bottomTempC}℃`, '🌀 对流强度', `${Math.round(conv.circulationStrength * 100)}%`, '⚡ 加热效率', `${Math.round(conv.heatingEfficiency * 100)}%`);
      }
    } else if (scene === 'balloon') {
      const conv = snap.convection;
      badge1.classList.add(conv.aboveClouds ? 'state-safe' : (conv.canLift ? 'temp-pill' : 'state-cool'));
      badge1.textContent = conv.aboveClouds ? '☁️ 已飞越云端' : (conv.canLift ? '🎈 正在爬升' : '🌱 停在草地');
      badge2.textContent = `气囊 ${conv.innerTempC}℃`;
      badge3.textContent = `高度 ${Math.round(this.anim.balloonAltM)} m`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🔥 气囊内温', `${conv.innerTempC}℃`, '💨 内部密度', `${conv.innerDensityKgM3} kg/m³`, '⬆️ 向上浮力', `${conv.buoyantLiftN} N`, '📏 飞行高度', `${Math.round(this.anim.balloonAltM)} m`);
      }
    } else if (scene === 'solar') {
      const sol = snap.solar;
      badge1.classList.add(sol.sunOn ? 'state-hot' : 'state-idle');
      badge1.textContent = sol.sunOn ? '☀️ 太阳辐射开启' : '🌙 太阳灯关闭';
      badge2.textContent = `${sol.shortName} ${sol.finalTempC}℃`;
      badge3.textContent = `吸热率 ${Math.round(sol.absorptivity * 100)}%`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🌡️ 测温杯温', `${sol.finalTempC}℃`, '📈 升温幅度', `+${sol.deltaTempC}℃`, '☀️ 吸热率', `${Math.round(sol.absorptivity * 100)}%`, '🪞 反射率', `${Math.round(sol.reflectivity * 100)}%`);
      }
    } else {
      const th = snap.thermos;
      badge1.classList.add(th.finalTempC >= 78 ? 'state-safe' : (th.finalTempC <= 48 ? 'state-cool' : 'temp-pill'));
      badge1.textContent = th.finalTempC >= 78 ? '🛡️ 超级保温' : (th.finalTempC <= 48 ? '❄️ 极速散热' : '🧋 常规保温');
      badge2.textContent = `10分余温 ${th.finalTempC}℃`;
      badge3.textContent = `降温 -${th.tempDropC}℃`;
      if (this.isSandbox) {
        this.setSandboxTelemetry('🌡️ 10分余温', `${th.finalTempC}℃`, '📉 散失系数', `${th.lossCoeff.toFixed(3)}/分`, '🛡️ 保温评分', `${th.insulationScore} 分`, '💨 对流/辐射', `${th.hasLid ? '盖封' : '敞口'}·${th.hasFoil ? '铝箔' : '无箔'}`);
      }
    }
  }

  setSandboxTelemetry(k1, v1, k2, v2, k3, v3, k4, v4) {
    this.el.teleK1.textContent = k1;
    this.el.teleV1.textContent = v1;
    this.el.teleK2.textContent = k2;
    this.el.teleV2.textContent = v2;
    this.el.teleK3.textContent = k3;
    this.el.teleV3.textContent = v3;
    this.el.teleK4.textContent = k4;
    this.el.teleV4.textContent = v4;
  }

  setFeedback(text, kind = '') {
    this.el.feedbackBox.textContent = text;
    this.el.feedbackBox.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  showHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed++;
    sound.playHint();
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
    sound.speak('hint', level.hint);
  }

  submitExperiment() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const result = evaluateMission(this.lab, level);

    if (!result.passed) {
      this.wrongAttempts++;
      sound.playWrong();
      this.setFeedback(`🧐 ${result.feedback}`, 'err');
      sound.speak('wrong', result.feedback);
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    const prev = this.progress[level.id] || 0;
    if (stars > prev) {
      this.progress[level.id] = stars;
      this.saveProgress();
    }

    sound.playWin();
    this.setFeedback(`🎉 ${result.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

    // 展示科学原理卡
    this.el.scienceTitle.textContent = level.scienceCard.title;
    this.el.scienceBody.textContent = level.scienceCard.body;
    this.el.scienceFormula.textContent = level.scienceCard.formula;
    this.el.nextBtn.textContent = this.levelIdx + 1 < LEVELS.length ? '下一关 ➔' : '进入自由实验台 🧪';
    this.el.scienceCard.hidden = false;

    this.renderNav();
    const voiceKeyByScene = {
      conduction: 'conduction',
      convection: 'convection',
      balloon: 'balloon',
      solar: 'solar',
      thermos: 'thermos',
    };
    sound.speak(level.id === 12 ? 'win' : (voiceKeyByScene[level.scene] || 'win'), result.feedback);
  }

  // ==================== 60fps 实时模拟循环 ====================

  startLoop() {
    const tick = (now) => {
      const dtRaw = this.lastFrame ? (now - this.lastFrame) / 1000 : 1 / 60;
      this.lastFrame = now;
      const dt = Math.min(0.05, Math.max(0.001, dtRaw));
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    this.time += dt;
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();

    // 1. 导热棒竞速时间推进 + 掉落火柴重力物理
    if (scene === 'conduction' && condMode === 'race') {
      if (this.lab.burnerOn && this.lab.elapsedSec < 35) {
        this.lab.elapsedSec = Math.min(35, this.lab.elapsedSec + dt * this.speedMultiplier);
        const sim = simulateConductionRods({
          materials: MATERIAL_ORDER,
          elapsedSec: this.lab.elapsedSec,
          burnerOn: true,
        });
        // 检测新掉落的火柴，生成下落刚体并触发叮咚音效
        sim.rods.forEach((rod, rodIdx) => {
          const rodY = 66 + rodIdx * 58;
          rod.matches.forEach((m) => {
            const key = `${rod.id}:${m.index}`;
            if (m.dropped && !this.anim.droppedKeys.has(key)) {
              this.anim.droppedKeys.add(key);
              const mx = 126 + m.position * 340;
              this.anim.fallingMatches.push({
                x: mx,
                y: rodY + 18,
                vx: (Math.random() - 0.5) * 32,
                vy: 15,
                angle: 0.25,
                vAngle: (Math.random() > 0.5 ? 1 : -1) * (2.5 + Math.random() * 2),
                bounced: false,
              });
              sound.playMatchDrop(this.anim.dropSoundCount++);
            }
          });
        });

        // 定期刷新状态文字（轻量节流）
        if (Math.floor(this.time * 8) !== Math.floor((this.time - dt) * 8)) {
          this.syncControls();
        }
      }

      // 更新掉落火柴运动
      for (const fm of this.anim.fallingMatches) {
        if (fm.y < 354) {
          fm.vy += 460 * dt;
          fm.x += fm.vx * dt;
          fm.y += fm.vy * dt;
          fm.angle += fm.vAngle * dt;
          if (fm.y >= 354) {
            fm.y = 354;
            if (!fm.bounced && Math.abs(fm.vy) > 65) {
              fm.vy = -fm.vy * 0.24;
              fm.vx *= 0.55;
              fm.vAngle *= 0.4;
              fm.bounced = true;
            } else {
              fm.vy = 0;
              fm.vx = 0;
              fm.vAngle = 0;
              fm.angle = Math.PI * 0.5;
            }
          }
        }
      }
    }

    // 2. 烧杯对流时间与粒子循环更新
    if (scene === 'convection') {
      if (this.lab.heaterPos !== 'off' && this.lab.convectionSec < 32) {
        this.lab.convectionSec = Math.min(32, this.lab.convectionSec + dt * 1.4);
        if (Math.floor(this.time * 5) !== Math.floor((this.time - dt) * 5)) {
          this.syncControls();
        }
      }
      this.updateConvectionParticles(dt);
    }

    // 3. 热气球平滑浮力高度插值
    if (scene === 'balloon') {
      const conv = computeConvection({ burnerPower: this.lab.burnerPower });
      const speed = this.reducedMotion ? 6 : 2.6;
      this.anim.balloonAltM = lerp(this.anim.balloonAltM, conv.targetAltitudeM, clamp(dt * speed, 0, 1));
      if (Math.abs(this.anim.balloonAltM - conv.targetAltitudeM) > 0.3 && Math.floor(this.time * 6) !== Math.floor((this.time - dt) * 6)) {
        this.el.badge3.textContent = `高度 ${Math.round(this.anim.balloonAltM)} m`;
      }
    }

    // 4. 保温杯蒸汽粒子更新
    if (scene === 'thermos') {
      for (const sp of this.anim.steamParticles) {
        sp.y += sp.speed * dt * (this.reducedMotion ? 0.25 : 1);
        if (sp.y > 90) sp.y = 0;
      }
    }
  }

  updateConvectionParticles(dt) {
    const motionScale = this.reducedMotion ? 0.2 : 1;
    const pos = this.lab.heaterPos;
    const conv = computeConvection({ heaterPos: pos, elapsedSec: this.lab.convectionSec });

    for (const p of this.anim.convectionParticles) {
      if (pos === 'bottom') {
        // 中央受热上升、顶部向两侧散开、两侧壁冷却下沉、底部向中央汇拢
        const dxCenter = p.x - 0.5;
        const speed = (0.16 + 0.34 * conv.circulationStrength) * motionScale;
        if (Math.abs(dxCenter) < 0.22 && p.y > 0.12) {
          p.y -= speed * 1.15 * dt;
          p.x += Math.sin(this.time * 3 + p.phase) * 0.04 * dt;
          p.temp = lerp(p.temp, conv.topTempC + 6, dt * 1.8);
        } else if (p.y <= 0.18) {
          p.x += (dxCenter >= 0 ? 1 : -1) * speed * 1.05 * dt;
          p.y += 0.06 * speed * dt;
          p.temp = lerp(p.temp, conv.topTempC, dt * 1.2);
        } else if (Math.abs(dxCenter) >= 0.22 && p.y < 0.86) {
          p.y += speed * 0.92 * dt;
          p.temp = lerp(p.temp, Math.max(AMBIENT_TEMP_C, conv.bottomTempC - 10), dt * 1.4);
        } else {
          p.x -= Math.sign(dxCenter || 1) * speed * 1.1 * dt;
          p.y -= 0.06 * speed * dt;
          p.temp = lerp(p.temp, conv.midTempC, dt * 1.5);
        }
        p.x = clamp(p.x, 0.06, 0.94);
        p.y = clamp(p.y, 0.06, 0.94);
      } else if (pos === 'top') {
        // 顶部粒子滚烫滞留水面微微抖动，底部冷水纹丝不动
        p.x = clamp(p.x + Math.sin(this.time * 2 + p.phase) * 0.02 * motionScale * dt, 0.06, 0.94);
        p.y = clamp(p.y + Math.cos(this.time * 1.6 + p.phase) * 0.01 * motionScale * dt, 0.06, 0.94);
        const layerT = p.y < 0.32
          ? conv.topTempC
          : (p.y < 0.62 ? conv.midTempC : conv.bottomTempC);
        p.temp = lerp(p.temp, layerT, dt * 2.5);
      } else {
        p.x = clamp(p.x + Math.sin(this.time + p.phase) * 0.008 * motionScale * dt, 0.06, 0.94);
        p.temp = lerp(p.temp, AMBIENT_TEMP_C, dt * 2.5);
      }
    }
  }

  // ==================== Canvas 绘图总调度 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const scene = this.activeScene();
    const condMode = this.activeConductionMode();
    const ir = this.lab.thermalView;

    this.drawBackdrop(ctx, ir, scene);

    if (scene === 'conduction' && condMode === 'race') {
      this.drawConductionRace(ctx, ir);
    } else if (scene === 'conduction' && condMode === 'handle') {
      this.drawPanHandle(ctx, ir);
    } else if (scene === 'convection') {
      this.drawConvectionBeaker(ctx, ir);
    } else if (scene === 'balloon') {
      this.drawHotAirBalloon(ctx, ir);
    } else if (scene === 'solar') {
      this.drawSolarWarming(ctx, ir);
    } else {
      this.drawThermosDesigner(ctx, ir);
    }

    if (ir) {
      const range = scene === 'solar' ? [20, 55] : (scene === 'thermos' ? [20, 95] : [20, 120]);
      this.drawThermalHUD(ctx, range[0], range[1]);
    }
  }

  drawBackdrop(ctx, ir, scene) {
    if (ir) {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#050816');
      grad.addColorStop(1, '#0c1433');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // 热像仪网格线
      ctx.strokeStyle = 'rgba(124, 58, 237, 0.14)';
      ctx.lineWidth = 1;
      for (let x = 40; x < W - 45; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 40; y < H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W - 45, y);
        ctx.stroke();
      }
      return;
    }

    if (scene === 'balloon') {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#38bdf8');
      sky.addColorStop(0.55, '#bae6fd');
      sky.addColorStop(1, '#fef9c3');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      return;
    }

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#fffbeb');
    bg.addColorStop(0.75, '#f8fafc');
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 实验台木质台面
    ctx.fillStyle = '#e7d5be';
    ctx.fillRect(0, 344, W, 36);
    ctx.fillStyle = '#caa781';
    ctx.fillRect(0, 344, W, 3);
  }

  drawThermalHUD(ctx, minTemp = 20, maxTemp = 120) {
    // 顶部 IR 标识
    roundRectPath(ctx, 12, 10, 146, 24, 8);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(this.time * 5);
    ctx.fillStyle = `rgba(239, 68, 68, ${this.reducedMotion ? 1 : pulse})`;
    ctx.beginPath();
    ctx.arc(25, 22, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('IR 红外热成像仪', 36, 26);

    // 右侧伪彩色温度色标尺
    const barX = W - 34;
    const barY = 50;
    const barW = 14;
    const barH = 264;
    const grad = ctx.createLinearGradient(0, barY + barH, 0, barY);
    grad.addColorStop(0, tempToThermalRGB(minTemp, minTemp, maxTemp).css);
    grad.addColorStop(0.25, tempToThermalRGB(lerp(minTemp, maxTemp, 0.25), minTemp, maxTemp).css);
    grad.addColorStop(0.52, tempToThermalRGB(lerp(minTemp, maxTemp, 0.52), minTemp, maxTemp).css);
    grad.addColorStop(0.78, tempToThermalRGB(lerp(minTemp, maxTemp, 0.78), minTemp, maxTemp).css);
    grad.addColorStop(1, tempToThermalRGB(maxTemp, minTemp, maxTemp).css);

    roundRectPath(ctx, barX - 10, barY - 22, 40, barH + 44, 9);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.stroke();

    roundRectPath(ctx, barX, barY, barW, barH, 5);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${maxTemp}℃`, barX + barW / 2, barY - 7);
    ctx.fillText(`${Math.round((minTemp + maxTemp) / 2)}℃`, barX + barW / 2, barY + barH / 2 + 3);
    ctx.fillText(`${minTemp}℃`, barX + barW / 2, barY + barH + 14);
  }

  drawFlame(ctx, cx, baseY, scale = 1, ir = false) {
    const jitter = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 2.4 * scale;
    const stretch = this.reducedMotion ? 1 : 0.94 + 0.12 * Math.sin(this.time * 24 + 1);
    const h = 34 * scale * stretch;
    const w = 15 * scale;

    ctx.save();
    // 发光光晕
    const glow = ctx.createRadialGradient(cx, baseY - h * 0.4, 2, cx, baseY - h * 0.4, 34 * scale);
    glow.addColorStop(0, ir ? 'rgba(255, 80, 50, 0.55)' : 'rgba(251, 146, 60, 0.45)');
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, baseY - h * 0.4, 34 * scale, 0, Math.PI * 2);
    ctx.fill();

    // 外焰
    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.quadraticCurveTo(cx - w, baseY - h * 0.38, cx + jitter, baseY - h);
    ctx.quadraticCurveTo(cx + w, baseY - h * 0.38, cx, baseY);
    ctx.fillStyle = ir ? '#ff3b30' : '#f97316';
    ctx.fill();

    // 内焰
    ctx.beginPath();
    ctx.moveTo(cx, baseY - 2);
    ctx.quadraticCurveTo(cx - w * 0.58, baseY - h * 0.34, cx + jitter * 0.5, baseY - h * 0.72);
    ctx.quadraticCurveTo(cx + w * 0.58, baseY - h * 0.34, cx, baseY - 2);
    ctx.fillStyle = ir ? '#fde047' : '#facc15';
    ctx.fill();

    // 焰心
    ctx.beginPath();
    ctx.arc(cx, baseY - 6 * scale, 4.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = ir ? '#ffffff' : '#60a5fa';
    ctx.fill();
    ctx.restore();
  }

  // ==================== 场景 1A：五棒热传导比赛台 ====================

  drawConductionRace(ctx, ir) {
    const sim = simulateConductionRods({
      materials: MATERIAL_ORDER,
      elapsedSec: this.lab.elapsedSec,
      burnerOn: this.lab.burnerOn,
    });

    // 顶部标题与计时条
    ctx.fillStyle = ir ? '#e2e8f0' : '#7c2d12';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('热传导五棒竞赛台（石蜡粘火柴 · 熔点 55℃）', ir ? 314 : 326, 25);

    // 计时胶囊
    const timerX = ir ? 472 : 514;
    roundRectPath(ctx, timerX, 10, 108, 24, 12);
    ctx.fillStyle = this.lab.burnerOn ? '#dc2626' : '#475569';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⏱️ ${this.lab.elapsedSec.toFixed(1)} s`, timerX + 54, 26);

    // 左侧金属导热加热柱（把酒精灯热量同时传给 5 根棒左端）
    const heaterX = 96;
    const hotTemp = sim.rods[0]?.hotEndTempC ?? AMBIENT_TEMP_C;
    roundRectPath(ctx, heaterX, 50, 28, 266, 8);
    if (ir) {
      ctx.fillStyle = tempToThermalRGB(hotTemp, 20, 120).css;
    } else {
      const mGrad = ctx.createLinearGradient(heaterX, 50, heaterX + 28, 50);
      mGrad.addColorStop(0, this.lab.burnerOn ? '#ea580c' : '#94a3b8');
      mGrad.addColorStop(0.5, this.lab.burnerOn ? '#fdba74' : '#e2e8f0');
      mGrad.addColorStop(1, this.lab.burnerOn ? '#c2410c' : '#64748b');
      ctx.fillStyle = mGrad;
    }
    ctx.fill();
    ctx.strokeStyle = ir ? '#f8fafc' : '#475569';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 酒精灯
    const lampX = 110;
    const lampY = 342;
    if (this.lab.burnerOn) {
      this.drawFlame(ctx, lampX, 326, 1.05, ir);
    }
    // 酒精灯瓶身
    ctx.beginPath();
    ctx.moveTo(lampX - 24, lampY);
    ctx.lineTo(lampX - 18, lampY - 22);
    ctx.lineTo(lampX + 18, lampY - 22);
    ctx.lineTo(lampX + 24, lampY);
    ctx.closePath();
    ctx.fillStyle = ir ? '#1e293b' : '#dbeafe';
    ctx.fill();
    ctx.strokeStyle = ir ? '#94a3b8' : '#3b82f6';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(lampX - 7, lampY - 27, 14, 6);
    ctx.fillStyle = ir ? '#cbd5e1' : '#334155';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('酒精灯', lampX, lampY + 15);

    // 计算当前已开始掉落的金属名次
    const rankedRods = sim.rods
      .filter((r) => r.droppedCount > 0)
      .sort((a, b) => a.firstDropSec - b.firstDropSec);
    const rankMap = new Map(rankedRods.map((r, i) => [r.id, i + 1]));

    // 逐根绘制 5 根导热棒
    const rodStartX = 124;
    const rodLen = 340;
    const rodH = 18;
    sim.rods.forEach((rod, idx) => {
      const mat = MATERIALS[rod.id];
      const y = 66 + idx * 58;

      // 左侧材质名称标签
      roundRectPath(ctx, 16, y - 4, 74, 26, 8);
      ctx.fillStyle = ir ? 'rgba(30, 41, 59, 0.9)' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = ir ? '#475569' : '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = ir ? '#f8fafc' : '#1e293b';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${mat.emoji} ${mat.name}`, 53, y + 13);

      // 导热棒温度渐变
      const rodGrad = ctx.createLinearGradient(rodStartX, y, rodStartX + rodLen, y);
      const count = rod.nodeTemps.length;
      for (let n = 0; n < count; n++) {
        const stop = n / (count - 1);
        const temp = rod.nodeTemps[n];
        if (ir) {
          rodGrad.addColorStop(stop, tempToThermalRGB(temp, 20, 120).css);
        } else {
          // 正常实验室视角：真实材质颜色 + 高温橘红发光叠加
          const heatAlpha = clamp((temp - 42) / 78, 0, 0.72);
          rodGrad.addColorStop(stop, heatAlpha > 0.04 ? this.blendHexWithHot(mat.color, heatAlpha) : mat.color);
        }
      }

      roundRectPath(ctx, rodStartX, y, rodLen, rodH, 6);
      ctx.fillStyle = rodGrad;
      ctx.fill();
      ctx.strokeStyle = ir ? 'rgba(255,255,255,0.45)' : mat.stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // 非红外视角的高光条纹（增加金属/玻璃质感）
      if (!ir) {
        ctx.fillStyle = 'rgba(255,255,255,0.32)';
        ctx.fillRect(rodStartX + 4, y + 3, rodLen - 8, 4);
      }

      // 3 根蜡粘火柴
      rod.matches.forEach((m) => {
        if (m.dropped) return;
        const mx = rodStartX + m.position * rodLen;
        const waxStretch = m.waxMeltProgress * 5;

        // 石蜡滴
        ctx.fillStyle = ir ? tempToThermalRGB(m.tempC, 20, 120).css : '#fef9c3';
        ctx.beginPath();
        ctx.ellipse(mx, y + rodH + 2 + waxStretch * 0.35, 5, 4 + waxStretch * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // 火柴梗（临近熔化时微微晃动）
        const wobble = m.waxMeltProgress > 0.7 && !this.reducedMotion
          ? Math.sin(this.time * 22 + idx) * 0.14
          : 0;
        ctx.save();
        ctx.translate(mx, y + rodH + 4 + waxStretch * 0.5);
        ctx.rotate(0.18 + wobble);
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(-1.8, 0, 3.6, 20);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.ellipse(0, 21, 3.4, 4.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 右侧数字末端温度计 + 名次奖牌
      const infoX = rodStartX + rodLen + 10;
      const badgeW = ir ? 102 : 128;
      roundRectPath(ctx, infoX, y - 4, badgeW, 26, 8);
      ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.85)' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = rod.tipTempC >= 45 ? '#f97316' : '#cbd5e1';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      const rank = rankMap.get(rod.id);
      const medal = rank === 1 ? '🥇' : (rank === 2 ? '🥈' : (rank === 3 ? '🥉' : ''));
      ctx.fillStyle = rod.tipTempC >= 55 ? '#ef4444' : (ir ? '#e2e8f0' : '#0f172a');
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${rod.tipTempC.toFixed(1)}℃ ${medal}`, infoX + 8, y + 13);

      if (!ir) {
        ctx.fillStyle = rod.droppedCount > 0 ? '#ea580c' : '#64748b';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`掉 ${rod.droppedCount}/3`, infoX + badgeW - 7, y + 13);
      }
    });

    // 绘制掉落中的和已落地的火柴
    for (const fm of this.anim.fallingMatches) {
      ctx.save();
      ctx.translate(fm.x, fm.y);
      ctx.rotate(fm.angle);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-1.8, -10, 3.6, 20);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.ellipse(0, 11, 3.4, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  blendHexWithHot(hex, alpha) {
    const clean = hex.replace('#', '');
    const r0 = parseInt(clean.slice(0, 2), 16) || 128;
    const g0 = parseInt(clean.slice(2, 4), 16) || 128;
    const b0 = parseInt(clean.slice(4, 6), 16) || 128;
    const r = Math.round(lerp(r0, 249, alpha));
    const g = Math.round(lerp(g0, 72, alpha));
    const b = Math.round(lerp(b0, 36, alpha));
    return `rgb(${r}, ${g}, ${b})`;
  }

  // ==================== 场景 1B：炒锅隔热锅柄实验室 ====================

  drawPanHandle(ctx, ir) {
    const sim = simulateConductionRods({
      materials: [this.lab.handleMaterial],
      elapsedSec: Math.max(18, this.lab.elapsedSec || 18),
      burnerOn: true,
    });
    const rod = sim.byId[this.lab.handleMaterial] || sim.rods[0];
    const mat = MATERIALS[rod.id];

    ctx.fillStyle = ir ? '#e2e8f0' : '#7c2d12';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`炒锅锅柄防烫测试台 · 当前材质：${mat.emoji} ${mat.name}`, ir ? 366 : 320, 26);

    // 炉灶与火焰
    const stoveCx = 185;
    roundRectPath(ctx, 90, 290, 190, 42, 10);
    ctx.fillStyle = ir ? '#1e293b' : '#334155';
    ctx.fill();
    for (let i = -2; i <= 2; i++) {
      this.drawFlame(ctx, stoveCx + i * 28, 290, 0.72, ir);
    }

    // 滚烫炒锅锅体 (120℃)
    ctx.beginPath();
    ctx.moveTo(76, 178);
    ctx.lineTo(106, 258);
    ctx.lineTo(264, 258);
    ctx.lineTo(294, 178);
    ctx.closePath();
    ctx.fillStyle = ir ? tempToThermalRGB(118, 20, 120).css : '#334155';
    ctx.fill();
    ctx.strokeStyle = ir ? '#ffffff' : '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 锅内食物与蒸汽
    ctx.fillStyle = ir ? '#ffedd5' : '#fbbf24';
    ctx.beginPath();
    ctx.ellipse(185, 184, 96, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ir ? '#7c2d12' : '#78350f';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('滚烫锅身 120℃ 🔥', 185, 224);

    // 锅内上升热气波浪
    ctx.strokeStyle = ir ? 'rgba(255, 220, 120, 0.7)' : 'rgba(249, 115, 22, 0.45)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const sx = 128 + i * 38;
      const offset = this.reducedMotion ? 0 : (this.time * 28 + i * 16) % 36;
      ctx.beginPath();
      ctx.moveTo(sx, 166 - offset);
      ctx.quadraticCurveTo(sx + 6, 152 - offset, sx, 138 - offset);
      ctx.stroke();
    }

    // 可替换锅柄（带真实 1D 温度渐变）
    const hx = 286;
    const hy = 182;
    const hw = 250;
    const hh = 26;
    const hGrad = ctx.createLinearGradient(hx, hy, hx + hw, hy);
    const nLen = rod.nodeTemps.length;
    for (let i = 0; i < nLen; i++) {
      const stop = i / (nLen - 1);
      const t = rod.nodeTemps[i];
      if (ir) {
        hGrad.addColorStop(stop, tempToThermalRGB(t, 20, 120).css);
      } else {
        const heatAlpha = clamp((t - 38) / 80, 0, 0.72);
        hGrad.addColorStop(stop, heatAlpha > 0.04 ? this.blendHexWithHot(mat.color, heatAlpha) : mat.color);
      }
    }

    roundRectPath(ctx, hx, hy, hw, hh, 11);
    ctx.fillStyle = hGrad;
    ctx.fill();
    ctx.strokeStyle = ir ? '#f8fafc' : mat.stroke;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 握柄测温位置标注（对应引擎 0.25 位置附近）
    const probeX = hx + hw * 0.28;
    ctx.strokeStyle = ir ? '#fde047' : '#0f172a';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(probeX, hy - 40);
    ctx.lineTo(probeX, hy + 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 电子探温读数卡片
    const cardW = 196;
    const cardX = clamp(probeX - cardW / 2, 290, ir ? 388 : 420);
    const cardY = 66;
    roundRectPath(ctx, cardX, cardY, cardW, 74, 14);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.9)' : '#ffffff';
    ctx.fill();
    const borderCol = rod.safetyLevel === 'safe' ? '#16a34a' : (rod.safetyLevel === 'warm' ? '#f59e0b' : '#dc2626');
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = ir ? '#cbd5e1' : '#475569';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`✋ 手握处测温（${mat.name}）`, cardX + cardW / 2, cardY + 21);

    ctx.fillStyle = borderCol;
    ctx.font = '900 22px sans-serif';
    ctx.fillText(`${rod.gripTempC.toFixed(1)} ℃`, cardX + cardW / 2, cardY + 48);

    const statusMsg = rod.safetyLevel === 'safe'
      ? '✅ 清凉不烫手 · 隔热优秀'
      : (rod.safetyLevel === 'warm' ? '⚠️ 略微发烫 · 导热较慢' : '🔥 严重烫手 · 良导体危险！');
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(statusMsg, cardX + cardW / 2, cardY + 66);

    // 握柄下方说明
    ctx.fillStyle = ir ? '#94a3b8' : '#475569';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`材料分类：${rod.categoryLabel}（导热系数 k = ${rod.k}）`, hx + hw / 2, hy + 56);
  }

  // ==================== 场景 2A：烧杯热对流 ====================

  drawConvectionBeaker(ctx, ir) {
    const conv = computeConvection({
      heaterPos: this.lab.heaterPos,
      elapsedSec: this.lab.convectionSec,
    });

    ctx.fillStyle = ir ? '#e2e8f0' : '#0c4a6e';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    const modeLabel = conv.heaterPos === 'bottom'
      ? '底部加热：热水上升 · 冷水下沉（强对流循环）'
      : (conv.heaterPos === 'top' ? '顶部加热：热水滞留水面 · 杯底冰凉（无循环）' : '加热器关闭：烧杯内水温均匀静止');
    ctx.fillText(modeLabel, ir ? 368 : 320, 26);

    const bx = 198;
    const by = 78;
    const bw = 224;
    const bh = 236;
    const waterTopY = by + 26;
    const waterH = bh - 32;

    // 烧杯水体垂直温度渐变
    const wGrad = ctx.createLinearGradient(0, waterTopY, 0, waterTopY + waterH);
    if (ir) {
      wGrad.addColorStop(0, tempToThermalRGB(conv.topTempC, 20, 100).css);
      wGrad.addColorStop(0.5, tempToThermalRGB(conv.midTempC, 20, 100).css);
      wGrad.addColorStop(1, tempToThermalRGB(conv.bottomTempC, 20, 100).css);
    } else {
      const topWarm = clamp((conv.topTempC - 20) / 68, 0, 1);
      const midWarm = clamp((conv.midTempC - 20) / 68, 0, 1);
      const botWarm = clamp((conv.bottomTempC - 20) / 68, 0, 1);
      wGrad.addColorStop(0, `rgba(${Math.round(lerp(56, 239, topWarm))}, ${Math.round(lerp(189, 88, topWarm))}, ${Math.round(lerp(248, 68, topWarm))}, 0.62)`);
      wGrad.addColorStop(0.5, `rgba(${Math.round(lerp(56, 249, midWarm))}, ${Math.round(lerp(189, 132, midWarm))}, ${Math.round(lerp(248, 72, midWarm))}, 0.56)`);
      wGrad.addColorStop(1, `rgba(${Math.round(lerp(37, 234, botWarm))}, ${Math.round(lerp(148, 108, botWarm))}, ${Math.round(lerp(235, 76, botWarm))}, 0.62)`);
    }

    roundRectPath(ctx, bx + 5, waterTopY, bw - 10, waterH, 10);
    ctx.fillStyle = wGrad;
    ctx.fill();

    // 绘制作业粒子（红升蓝降热示踪微粒）
    for (const p of this.anim.convectionParticles) {
      const px = bx + 14 + p.x * (bw - 28);
      const py = waterTopY + 10 + p.y * (waterH - 20);
      const col = ir
        ? tempToThermalRGB(p.temp, 20, 100).css
        : (p.temp > 48 ? '#ef4444' : (p.temp > 32 ? '#f59e0b' : '#0284c7'));
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(px, py, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 对流循环可视化箭头
    if (conv.heaterPos === 'bottom') {
      this.drawConvectionLoopArrows(ctx, bx + bw / 2, waterTopY + waterH / 2, ir);
    } else if (conv.heaterPos === 'top') {
      // 顶部热量滞留波纹提示
      ctx.fillStyle = ir ? 'rgba(255,255,255,0.9)' : '#991b1b';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 热水较轻，浮在水面不下降', bx + bw / 2, waterTopY + 54);
      ctx.fillStyle = ir ? '#93c5fd' : '#1e3a8a';
      ctx.fillText('❄️ 底部冷水几乎不受对流影响', bx + bw / 2, waterTopY + waterH - 28);
    }

    // 烧杯玻璃外壁
    ctx.strokeStyle = ir ? '#94a3b8' : '#0284c7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by + bh - 12);
    ctx.quadraticCurveTo(bx, by + bh, bx + 14, by + bh);
    ctx.lineTo(bx + bw - 14, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 12);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    // 顶部或底部加热棒装置
    if (conv.heaterPos === 'bottom') {
      roundRectPath(ctx, bx + 26, by + bh + 4, bw - 52, 18, 8);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 底部加热板 ON', bx + bw / 2, by + bh + 17);
    } else if (conv.heaterPos === 'top') {
      // 浸入水面上层的加热环
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(bx + 54, waterTopY + 14);
      ctx.lineTo(bx + bw - 54, waterTopY + 14);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      roundRectPath(ctx, bx + bw / 2 - 58, by - 20, 116, 22, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔥 顶部加热棒 ON', bx + bw / 2, by - 5);
    } else {
      roundRectPath(ctx, bx + 42, by + bh + 6, bw - 84, 18, 8);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('加热器已关闭', bx + bw / 2, by + bh + 19);
    }

    // 左右双温度计探头读数卡
    this.drawProbeCard(ctx, 22, 108, '🌡️ 上层水温', conv.topTempC, bx + 16, waterTopY + 26, ir);
    this.drawProbeCard(ctx, 22, 232, '🌡️ 底层水温', conv.bottomTempC, bx + 16, waterTopY + waterH - 22, ir);

    // 右侧效率仪表卡
    const panelX = ir ? 444 : 454;
    roundRectPath(ctx, panelX, 114, 146, 152, 14);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.88)' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = ir ? '#475569' : '#bae6fd';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = ir ? '#f8fafc' : '#0c4a6e';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📊 热对流监测仪', panelX + 73, 138);

    const rows = [
      ['整杯均温', `${conv.avgTempC} ℃`, '#ea580c'],
      ['上下温差', `${conv.tempSpreadC} ℃`, conv.tempSpreadC > 25 ? '#2563eb' : '#16a34a'],
      ['对流强度', `${Math.round(conv.circulationStrength * 100)}%`, '#dc2626'],
      ['加热效率', `${Math.round(conv.heatingEfficiency * 100)}%`, '#7c3aed'],
    ];
    rows.forEach(([label, val, col], idx) => {
      const ry = 164 + idx * 24;
      ctx.fillStyle = ir ? '#cbd5e1' : '#64748b';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, panelX + 12, ry);
      ctx.fillStyle = col;
      ctx.font = '900 12.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(val, panelX + 134, ry);
    });
  }

  drawConvectionLoopArrows(ctx, cx, cy, ir) {
    ctx.save();
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const animOffset = this.reducedMotion ? 0 : (this.time * 18) % 24;

    // 中央红色上升箭头
    ctx.strokeStyle = ir ? 'rgba(255, 255, 255, 0.85)' : 'rgba(220, 38, 38, 0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 56 - animOffset * 0.4);
    ctx.lineTo(cx, cy - 52 - animOffset * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 42 - animOffset * 0.4);
    ctx.lineTo(cx, cy - 54 - animOffset * 0.4);
    ctx.lineTo(cx + 8, cy - 42 - animOffset * 0.4);
    ctx.stroke();

    // 两侧蓝色下降箭头
    ctx.strokeStyle = ir ? 'rgba(147, 197, 253, 0.9)' : 'rgba(2, 132, 199, 0.85)';
    for (const dir of [-1, 1]) {
      const ax = cx + dir * 74;
      ctx.beginPath();
      ctx.moveTo(ax, cy - 46 + animOffset * 0.4);
      ctx.lineTo(ax, cy + 50 + animOffset * 0.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax - 7, cy + 40 + animOffset * 0.4);
      ctx.lineTo(ax, cy + 52 + animOffset * 0.4);
      ctx.lineTo(ax + 7, cy + 40 + animOffset * 0.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawProbeCard(ctx, x, y, title, tempC, targetX, targetY, ir) {
    // 探针虚线连线
    ctx.strokeStyle = tempC > 50 ? '#ef4444' : '#0284c7';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x + 144, y + 30);
    ctx.lineTo(targetX, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    roundRectPath(ctx, x, y, 144, 60, 12);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.9)' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = tempC > 50 ? '#f97316' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = ir ? '#cbd5e1' : '#475569';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, x + 72, y + 20);

    ctx.fillStyle = tempC > 50 ? '#ef4444' : '#0284c7';
    ctx.font = '900 20px sans-serif';
    ctx.fillText(`${tempC.toFixed(1)} ℃`, x + 72, y + 48);
  }

  // ==================== 场景 2B：热气球热浮力 ====================

  drawHotAirBalloon(ctx, ir) {
    const conv = computeConvection({ burnerPower: this.lab.burnerPower });
    const altM = this.anim.balloonAltM;

    // 地面草坪
    ctx.fillStyle = ir ? '#0f172a' : '#22c55e';
    ctx.fillRect(0, 336, W, 44);
    ctx.fillStyle = ir ? '#1e293b' : '#16a34a';
    ctx.fillRect(0, 336, W, 6);

    // 高度标尺（左侧 0m -> 120m）
    const groundY = 320;
    const topAltY = 58;
    const altToY = (m) => lerp(groundY, topAltY, clamp(m / BALLOON_MAX_ALTITUDE_M, 0, 1));
    const cloudY = altToY(BALLOON_CLOUD_ALTITUDE_M);

    // 云端目标虚线与云朵
    ctx.strokeStyle = ir ? 'rgba(167, 139, 250, 0.7)' : 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(56, cloudY);
    ctx.lineTo(ir ? 580 : 618, cloudY);
    ctx.stroke();
    ctx.setLineDash([]);

    const drift = this.reducedMotion ? 0 : Math.sin(this.time * 0.5) * 14;
    this.drawCloud(ctx, 135 + drift, cloudY + 4, 1.0, ir);
    this.drawCloud(ctx, 430 - drift * 0.8, cloudY - 4, 0.88, ir);

    ctx.fillStyle = ir ? '#c4b5fd' : '#0369a1';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('☁️ 云端目标线 (80m)', 66, cloudY - 8);

    // 左侧高度刻度线
    ctx.strokeStyle = ir ? '#64748b' : '#0369a1';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(48, topAltY);
    ctx.lineTo(48, groundY);
    ctx.stroke();
    for (let m = 0; m <= 120; m += 40) {
      const y = altToY(m);
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(54, y);
      ctx.stroke();
      ctx.fillStyle = ir ? '#cbd5e1' : '#0f172a';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${m}m`, 39, y + 4);
    }

    // 热气球主体坐标
    const sway = this.reducedMotion ? 0 : Math.sin(this.time * 1.8) * (altM > 2 ? 6 : 1);
    const bx = 285 + sway;
    const basketBottomY = altToY(altM);
    const envCenterY = basketBottomY - 84;

    // 吊绳与吊篮
    ctx.strokeStyle = ir ? '#94a3b8' : '#78350f';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx - 13, basketBottomY - 24);
    ctx.lineTo(bx - 18, envCenterY + 42);
    ctx.moveTo(bx + 13, basketBottomY - 24);
    ctx.lineTo(bx + 18, envCenterY + 42);
    ctx.stroke();

    roundRectPath(ctx, bx - 16, basketBottomY - 24, 32, 22, 5);
    ctx.fillStyle = ir ? '#334155' : '#b45309';
    ctx.fill();
    ctx.strokeStyle = ir ? '#94a3b8' : '#78350f';
    ctx.stroke();

    // 燃烧器火苗（随火力变化）
    if (this.lab.burnerPower > 2) {
      const fScale = 0.45 + (this.lab.burnerPower / 100) * 0.9;
      this.drawFlame(ctx, bx, basketBottomY - 26, fScale, ir);
    }

    // 气囊外形
    ctx.beginPath();
    ctx.arc(bx, envCenterY, 48, Math.PI * 0.85, Math.PI * 2.15, false);
    ctx.lineTo(bx + 18, envCenterY + 44);
    ctx.lineTo(bx - 18, envCenterY + 44);
    ctx.closePath();

    if (ir) {
      const bGrad = ctx.createRadialGradient(bx, envCenterY - 8, 8, bx, envCenterY, 52);
      bGrad.addColorStop(0, tempToThermalRGB(conv.innerTempC + 8, 20, 125).css);
      bGrad.addColorStop(1, tempToThermalRGB(conv.innerTempC - 12, 20, 125).css);
      ctx.fillStyle = bGrad;
    } else {
      const bGrad = ctx.createLinearGradient(bx - 48, envCenterY, bx + 48, envCenterY);
      bGrad.addColorStop(0, '#ef4444');
      bGrad.addColorStop(0.32, '#f97316');
      bGrad.addColorStop(0.5, '#fde047');
      bGrad.addColorStop(0.68, '#f97316');
      bGrad.addColorStop(1, '#dc2626');
      ctx.fillStyle = bGrad;
    }
    ctx.fill();
    ctx.strokeStyle = ir ? '#ffffff' : '#991b1b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 气囊内部热空气分子稀疏度可视化
    const particleCount = Math.max(6, Math.round(18 * conv.densityRatio));
    for (let i = 0; i < particleCount; i++) {
      const ang = (i / particleCount) * Math.PI * 2 + (this.reducedMotion ? 0 : this.time * (0.6 + this.lab.burnerPower / 60));
      const rad = 14 + (i % 3) * 10;
      const px = bx + Math.cos(ang) * rad;
      const py = envCenterY + Math.sin(ang) * rad * 0.85;
      ctx.fillStyle = ir ? '#ffffff' : 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = ir ? '#0f172a' : '#7c2d12';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${conv.innerTempC}℃`, bx, envCenterY + 5);

    // 升力与重力矢量箭头
    const arrowX = bx + 68;
    const liftLen = clamp(conv.buoyantLiftN * 24, 6, 76);
    const gravLen = clamp(conv.payloadWeightN * 24, 16, 60);
    // 向上浮力箭头
    this.drawVectorArrow(ctx, arrowX, envCenterY, arrowX, envCenterY - liftLen, '#16a34a', `F浮 ${conv.buoyantLiftN.toFixed(2)}N`);
    // 向下重力箭头
    this.drawVectorArrow(ctx, arrowX, envCenterY + 4, arrowX, envCenterY + 4 + gravLen, '#ea580c', `G重 ${conv.payloadWeightN.toFixed(2)}N`);

    // 右侧飞行密度仪卡片
    const hudX = ir ? 436 : 458;
    roundRectPath(ctx, hudX, 148, 152, 160, 14);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = conv.aboveClouds ? '#16a34a' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = ir ? '#f8fafc' : '#0c4a6e';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎈 热空气密度仪', hudX + 76, 172);

    const hudRows = [
      ['外部冷空气', `${conv.ambientDensityKgM3} kg/m³`, '#0284c7'],
      ['内部热空气', `${conv.innerDensityKgM3} kg/m³`, '#dc2626'],
      ['净升力', `${conv.netLiftN >= 0 ? '+' : ''}${conv.netLiftN.toFixed(2)} N`, conv.canLift ? '#16a34a' : '#ea580c'],
      ['当前高度', `${Math.round(altM)} m`, '#7c3aed'],
    ];
    hudRows.forEach(([k, v, c], idx) => {
      const y = 198 + idx * 26;
      ctx.fillStyle = ir ? '#cbd5e1' : '#64748b';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(k, hudX + 10, y);
      ctx.fillStyle = c;
      ctx.font = '900 11.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(v, hudX + 142, y);
    });
  }

  drawCloud(ctx, cx, cy, scale, ir) {
    ctx.save();
    ctx.fillStyle = ir ? 'rgba(148, 163, 184, 0.28)' : 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(cx - 24 * scale, cy + 4, 16 * scale, 0, Math.PI * 2);
    ctx.arc(cx, cy - 6 * scale, 22 * scale, 0, Math.PI * 2);
    ctx.arc(cx + 26 * scale, cy + 4, 17 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawVectorArrow(ctx, x1, y1, x2, y2, color, label) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const dir = y2 < y1 ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 6, y2 - dir * 9);
    ctx.lineTo(x2 + 6, y2 - dir * 9);
    ctx.closePath();
    ctx.fill();

    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x2 + 8, (y1 + y2) / 2 + 4);
    ctx.restore();
  }

  // ==================== 场景 2C：太阳热辐射吸热实验 ====================

  drawSolarWarming(ctx, ir) {
    // 决定 3 只对比杯（中间为学生当前聚焦选中的杯子，两侧为对比参照杯）
    const active = this.lab.solarColor;
    let displayColors = ['white', 'black', 'silver'];
    if (active === 'white') displayColors = ['black', 'white', 'silver'];
    else if (active === 'silver') displayColors = ['black', 'silver', 'white'];
    else if (active !== 'black') displayColors = ['black', active, 'silver'];

    const comp = simulateSolarComparison({
      colors: displayColors,
      sunOn: this.lab.sunOn,
      durationMin: SOLAR_DURATION_MIN,
    });

    ctx.fillStyle = ir ? '#e2e8f0' : '#7c2d12';
    ctx.font = 'bold 13.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('太阳热辐射吸热台（光照 10 分钟温度对比）', ir ? 368 : 320, 26);

    // 左上角模拟太阳灯
    const sunX = 76;
    const sunY = 76;
    if (this.lab.sunOn) {
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 64);
      sunGlow.addColorStop(0, 'rgba(251, 191, 36, 0.95)');
      sunGlow.addColorStop(0.5, 'rgba(249, 115, 22, 0.35)');
      sunGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 64, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = this.lab.sunOn ? '#fbbf24' : '#94a3b8';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = this.lab.sunOn ? '#ea580c' : '#64748b';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(this.lab.sunOn ? '☀️ ON' : 'OFF', sunX, sunY + 4);

    // 3 只水杯位置
    const xs = [165, 315, 465];
    const baseY = 320;
    const cupW = 84;
    const cupH = 104;

    comp.results.forEach((res, idx) => {
      const cx = xs[idx];
      const colInfo = SOLAR_COLORS[res.colorId];
      const isFocused = idx === 1;

      // 太阳辐射波与反射光线
      if (this.lab.sunOn) {
        const phase = this.reducedMotion ? 0 : (this.time * 42) % 28;
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = -phase;
        ctx.beginPath();
        ctx.moveTo(sunX + 22, sunY + 14);
        ctx.lineTo(cx, baseY - cupH + 14);
        ctx.stroke();
        ctx.setLineDash([]);

        // 反射光线（白色和银色反射最强！）
        if (res.reflectivity > 0.3) {
          const bounceCount = res.reflectivity > 0.7 ? 3 : 2;
          ctx.strokeStyle = `rgba(254, 240, 138, ${0.45 + res.reflectivity * 0.5})`;
          ctx.lineWidth = 2.2;
          for (let r = 0; r < bounceCount; r++) {
            const ox = cx - 16 + r * 16;
            ctx.beginPath();
            ctx.moveTo(ox, baseY - cupH + 12);
            ctx.lineTo(ox + 26, baseY - cupH - 36);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 聚焦测温底座高亮
      if (isFocused) {
        roundRectPath(ctx, cx - 58, baseY - 2, 116, 20, 8);
        ctx.fillStyle = '#ea580c';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🎯 聚焦测温位', cx, baseY + 12);
      }

      // 杯身
      roundRectPath(ctx, cx - cupW / 2, baseY - cupH, cupW, cupH, 10);
      ctx.fillStyle = ir ? tempToThermalRGB(res.finalTempC, 20, 55).css : colInfo.fill;
      ctx.fill();
      ctx.strokeStyle = isFocused ? '#f59e0b' : (ir ? '#ffffff' : colInfo.stroke);
      ctx.lineWidth = isFocused ? 3 : 2;
      ctx.stroke();

      // 反光高光条（银/白更明显）
      if (!ir) {
        ctx.fillStyle = res.colorId === 'silver' ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.22)';
        ctx.fillRect(cx - cupW / 2 + 10, baseY - cupH + 8, 12, cupH - 16);
      }

      // 插入杯中的立式水银温度计
      const tx = cx + 20;
      const tyTop = baseY - cupH - 42;
      const tyBot = baseY - 26;
      roundRectPath(ctx, tx - 5, tyTop, 10, tyBot - tyTop, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const fillRatio = clamp((res.finalTempC - 18) / 36, 0.08, 1);
      const barH = (tyBot - tyTop - 8) * fillRatio;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(tx - 2.5, tyBot - 4 - barH, 5, barH);
      ctx.beginPath();
      ctx.arc(tx, tyBot, 7, 0, Math.PI * 2);
      ctx.fill();

      // 吸收/反射率胶囊标签（绘制于温度计上方，避免与温度计顶端重叠）
      if (this.lab.sunOn) {
        const isReflective = res.reflectivity > 0.3;
        const badgeText = isReflective
          ? `🪞反射 ${Math.round(res.reflectivity * 100)}%`
          : `🔥吸收 ${Math.round(res.absorptivity * 100)}%`;
        const pillW = 88;
        const pillH = 20;
        const pillX = cx - pillW / 2;
        const pillY = tyTop - pillH - 6;
        roundRectPath(ctx, pillX, pillY, pillW, pillH, 10);
        ctx.fillStyle = ir
          ? 'rgba(15, 23, 42, 0.88)'
          : (isReflective ? 'rgba(254, 243, 199, 0.94)' : 'rgba(254, 226, 226, 0.94)');
        ctx.fill();
        ctx.strokeStyle = isReflective ? '#f59e0b' : '#ef4444';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = ir
          ? (isReflective ? '#fde047' : '#fca5a5')
          : (isReflective ? '#92400e' : '#b91c1c');
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(badgeText, cx, pillY + 13.5);
      }

      // 杯身名称与温度显示
      ctx.fillStyle = (!ir && (res.colorId === 'white' || res.colorId === 'silver')) ? '#0f172a' : '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(colInfo.shortName, cx - 8, baseY - 56);
      ctx.font = '900 15px sans-serif';
      ctx.fillText(`${res.finalTempC.toFixed(1)}℃`, cx - 8, baseY - 34);
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(`+${res.deltaTempC.toFixed(1)}℃`, cx - 8, baseY - 16);
    });
  }

  // ==================== 场景 3：保温杯剖面 + 实时降温曲线 ====================

  drawThermosDesigner(ctx, ir) {
    const th = simulateThermosCooling({
      cupMaterial: this.lab.cupMaterial,
      wrapMaterial: this.lab.wrapMaterial,
      hasLid: this.lab.hasLid,
      hasFoil: this.lab.hasFoil,
      durationMin: THERMOS_DURATION_MIN,
    });
    const cup = CUP_MATERIALS[th.cupMaterial];
    const wrap = WRAP_MATERIALS[th.wrapMaterial];

    // ---------- 左侧：保温杯横截面剖视图 ----------
    const cx = 148;
    const cupTopY = 128;
    const cupW = 112;
    const cupH = 166;
    const cupBotY = cupTopY + cupH;

    ctx.fillStyle = ir ? '#e2e8f0' : '#4c1d95';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🧋 保温杯结构剖面图', cx, ir ? 52 : 28);

    // 外层隔热包裹（报纸 / 棉布 / 泡沫）
    if (th.wrapMaterial !== 'none') {
      const pad = th.wrapMaterial === 'foam' ? 18 : (th.wrapMaterial === 'cotton' ? 14 : 9);
      roundRectPath(ctx, cx - cupW / 2 - pad, cupTopY + 12, cupW + pad * 2, cupH - 4, 16);
      ctx.fillStyle = ir ? tempToThermalRGB(26, 20, 95).css : wrap.color;
      ctx.fill();
      ctx.strokeStyle = ir ? '#60a5fa' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 材质纹理（泡沫气泡 / 棉布缝线 / 报纸条纹）
      if (!ir) {
        if (th.wrapMaterial === 'foam') {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
          for (let r = 0; r < 6; r++) {
            for (const side of [-1, 1]) {
              ctx.beginPath();
              ctx.arc(cx + side * (cupW / 2 + pad * 0.5), cupTopY + 30 + r * 24, 4, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (th.wrapMaterial === 'cotton') {
          ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
          ctx.lineWidth = 1.5;
          for (let r = 0; r < 5; r++) {
            const ly = cupTopY + 34 + r * 28;
            ctx.beginPath();
            ctx.moveTo(cx - cupW / 2 - pad + 2, ly);
            ctx.lineTo(cx - cupW / 2, ly + 8);
            ctx.moveTo(cx + cupW / 2, ly + 8);
            ctx.lineTo(cx + cupW / 2 + pad - 2, ly);
            ctx.stroke();
          }
        }
      }
    }

    // 亮银反射铝箔层
    if (th.hasFoil) {
      roundRectPath(ctx, cx - cupW / 2 - 5, cupTopY + 8, cupW + 10, cupH - 2, 14);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // 内胆杯壁（真空双层夹层效果）
    roundRectPath(ctx, cx - cupW / 2, cupTopY, cupW, cupH, 12);
    ctx.fillStyle = ir ? tempToThermalRGB(th.finalTempC - 16, 20, 95).css : cup.color;
    ctx.fill();
    ctx.strokeStyle = ir ? '#cbd5e1' : cup.stroke;
    ctx.lineWidth = th.cupMaterial === 'vacuum' ? 3 : 2;
    ctx.stroke();

    // 真空夹层暗腔
    if (th.cupMaterial === 'vacuum') {
      roundRectPath(ctx, cx - cupW / 2 + 8, cupTopY + 6, cupW - 16, cupH - 12, 9);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }

    // 内部热水液体
    const innerPad = th.cupMaterial === 'vacuum' ? 14 : 9;
    const waterTopY = cupTopY + 26;
    roundRectPath(ctx, cx - cupW / 2 + innerPad, waterTopY, cupW - innerPad * 2, cupH - 36, 7);
    const wCol = ir
      ? tempToThermalRGB(th.finalTempC, 20, 95).css
      : (th.finalTempC >= 70 ? '#ef4444' : (th.finalTempC >= 55 ? '#f97316' : '#38bdf8'));
    ctx.fillStyle = wCol;
    ctx.fill();

    // 水面温度文字
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('10 分钟后', cx, waterTopY + 52);
    ctx.font = '900 22px sans-serif';
    ctx.fillText(`${th.finalTempC.toFixed(1)}℃`, cx, waterTopY + 80);
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`起始 90℃`, cx, waterTopY + 102);

    // 蒸汽动画（加盖时被挡回，敞口时向上飘散）
    for (const sp of this.anim.steamParticles) {
      const sx = cx + sp.x * 0.65 + Math.sin(this.time * 3 + sp.phase) * 4;
      if (th.hasLid) {
        const sy = waterTopY - 4 - (sp.y % 18);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const sy = waterTopY - 8 - sp.y;
        const alpha = clamp(1 - sp.y / 90, 0, 0.72);
        ctx.fillStyle = ir ? `rgba(253, 224, 71, ${alpha})` : `rgba(248, 113, 113, ${alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 4 + sp.y * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 密封杯盖
    if (th.hasLid) {
      roundRectPath(ctx, cx - cupW / 2 - 6, cupTopY - 16, cupW + 12, 20, 8);
      ctx.fillStyle = '#4c1d95';
      ctx.fill();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2;
      ctx.stroke();
      roundRectPath(ctx, cx - 20, cupTopY - 24, 40, 10, 5);
      ctx.fillStyle = '#6d28d9';
      ctx.fill();
    } else {
      ctx.fillStyle = ir ? '#fca5a5' : '#dc2626';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💨 热对流蒸汽逃逸中！', cx, cupTopY - 44);
    }

    // 铝箔反射热辐射小箭头提示
    if (th.hasFoil) {
      ctx.fillStyle = ir ? '#fde047' : '#475569';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✨ 铝箔反射热辐射回杯内', cx, cupBotY + 20);
    } else {
      ctx.fillStyle = ir ? '#94a3b8' : '#64748b';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${cup.shortName} · ${wrap.shortName}`, cx, cupBotY + 20);
    }

    // ---------- 右侧：实时 10 分钟降温曲线图（℃ vs min） ----------
    const gx = 304;
    const gy = 48;
    const gw = ir ? 270 : 312;
    const gh = 176;

    roundRectPath(ctx, gx - 12, gy - 26, gw + 24, gh + 50, 14);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.88)' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = ir ? '#475569' : '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = ir ? '#f8fafc' : '#1e293b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📈 10 分钟实时降温曲线 (℃ vs min)', gx, gy - 8);

    const mapX = (min) => gx + 30 + (min / THERMOS_DURATION_MIN) * (gw - 42);
    const mapY = (temp) => gy + gh - 20 - ((clamp(temp, 20, 95) - 20) / 75) * (gh - 30);

    // 网格线与纵轴温度标签
    ctx.strokeStyle = ir ? 'rgba(148,163,184,0.2)' : '#e2e8f0';
    ctx.lineWidth = 1;
    for (const tTick of [20, 40, 60, 80, 90]) {
      const y = mapY(tTick);
      ctx.beginPath();
      ctx.moveTo(gx + 30, y);
      ctx.lineTo(gx + gw - 10, y);
      ctx.stroke();
      ctx.fillStyle = ir ? '#94a3b8' : '#64748b';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${tTick}°`, gx + 26, y + 3);
    }
    for (const mTick of [0, 2, 4, 6, 8, 10]) {
      const x = mapX(mTick);
      ctx.fillStyle = ir ? '#94a3b8' : '#64748b';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${mTick}分`, x, gy + gh - 4);
    }

    // 虚线参照：无保温裸金属杯曲线
    ctx.strokeStyle = ir ? 'rgba(148, 163, 184, 0.55)' : '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    BARE_METAL_BASELINE.curve.forEach((pt, idx) => {
      const px = mapX(pt.min);
      const py = mapY(pt.tempC);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('裸金属参照', mapX(10) - 2, mapY(BARE_METAL_BASELINE.finalTempC) + 12);

    // 当前设计的实时降温曲线
    ctx.strokeStyle = th.finalTempC >= 78 ? '#16a34a' : (th.finalTempC <= 48 ? '#0284c7' : '#ea580c');
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    th.curve.forEach((pt, idx) => {
      const px = mapX(pt.min);
      const py = mapY(pt.tempC);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // 末端温度高亮点
    const endX = mapX(10);
    const endY = mapY(th.finalTempC);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(endX, endY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ir ? '#ffffff' : '#0f172a';
    ctx.font = '900 11.5px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${th.finalTempC.toFixed(1)}℃`, endX - 6, endY - 8);

    // ---------- 右下角：三条散热通道实时条 ----------
    const barBoxY = 264;
    roundRectPath(ctx, gx - 12, barBoxY, gw + 24, 92, 14);
    ctx.fillStyle = ir ? 'rgba(15, 23, 42, 0.88)' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = ir ? '#475569' : '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const channels = [
      { label: '🔥 热传导散失', val: th.conductionLoss, max: 0.048, col: '#ea580c' },
      { label: '💨 热对流散失', val: th.convectionLoss, max: 0.045, col: '#0284c7' },
      { label: '✨ 热辐射散失', val: th.radiationLoss, max: 0.020, col: '#7c3aed' },
    ];
    channels.forEach((ch, idx) => {
      const cy = barBoxY + 21 + idx * 26;
      const ratio = clamp(ch.val / ch.max, 0.04, 1);
      ctx.fillStyle = ir ? '#e2e8f0' : '#334155';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(ch.label, gx, cy + 4);

      const trackX = gx + 88;
      const trackW = gw - 130;
      roundRectPath(ctx, trackX, cy - 5, trackW, 11, 5);
      ctx.fillStyle = ir ? '#1e293b' : '#e2e8f0';
      ctx.fill();

      roundRectPath(ctx, trackX, cy - 5, trackW * ratio, 11, 5);
      ctx.fillStyle = ch.col;
      ctx.fill();

      ctx.fillStyle = ch.col;
      ctx.font = '900 10.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(ratio * 100)}%`, gx + gw, cy + 4);
    });
  }
}

if (typeof document !== 'undefined') {
  new HeatTransferLabGame();
}
