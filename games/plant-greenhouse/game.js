// 植物光合温室 (plant-greenhouse) - 60fps 玻璃温室、双杯萌发与叶绿体微观实时模拟
import {
  WATER_STATES,
  GERMINATION_VAR_LABELS,
  LIGHT_SIDES,
  PLANT_ORGANS,
  ORGAN_TASKS,
  DISPERSAL_METHODS,
  SEED_DISPERSAL,
  normalizeGerminationCup,
  evaluateGerminationCup,
  checkControlledExperiment,
  tempBellCurve,
  computePhotosynthesis,
  computeStemBend,
  evaluateOrganMatching,
  evaluateSeedDispersal,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:plant-greenhouse';
const W = 640;
const H = 380;

const LIMIT_LABELS = {
  none: '无短板 · 高效',
  light: '光照不足',
  water: '土壤缺水',
  co2: 'CO₂ 偏低',
  temperature: '温度不适',
};

const TEMP_PRESETS = [
  { tempC: 5, label: '5℃ 寒' },
  { tempC: 25, label: '25℃ 暖' },
  { tempC: 42, label: '42℃ 热' },
];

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

class PlantGreenhouseGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 实时 60fps 动画插值状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.bubbleAccum = 0;
    this.o2Bubbles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.canvasHotspots = [];

    this.anim = {
      sproutA: 0,
      sproutB: 0,
      plantGrowth: 0.2,
      stemBend: 0,
      lampX: W * 0.5,
      beeX: 140,
      beeY: 115,
      beeTargetX: 140,
      beeTargetY: 115,
      fruitScales: [0, 0, 0],
      dispersal: null, // { seedId, methodId, correct, progress, duration }
    };

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src = {}) {
    return {
      sandboxBench: src.sandboxBench || 'photosynthesis',
      cupA: normalizeGerminationCup(src.cupA || { water: 'dry', tempC: 25, air: true, light: true }),
      cupB: normalizeGerminationCup(src.cupB || { water: 'dry', tempC: 25, air: true, light: true }),
      lightPct: src.lightPct !== undefined ? Number(src.lightPct) : 80,
      waterPct: src.waterPct !== undefined ? Number(src.waterPct) : 80,
      co2Pct: src.co2Pct !== undefined ? Number(src.co2Pct) : 80,
      tempC: src.tempC !== undefined ? Number(src.tempC) : 25,
      microscopeOpen: src.microscopeOpen !== undefined ? Boolean(src.microscopeOpen) : true,
      lightSide: src.lightSide || 'top',
      testedLightSides: Array.isArray(src.testedLightSides) ? [...src.testedLightSides] : [src.lightSide || 'top'],
      activeOrgan: src.activeOrgan || 'root',
      inspectedOrgans: Array.isArray(src.inspectedOrgans) ? [...src.inspectedOrgans] : ['root'],
      organMatches: src.organMatches ? { ...src.organMatches } : {},
      beeTarget: src.beeTarget || 'idle',
      hasPollen: Boolean(src.hasPollen),
      pollinatedCount: Number(src.pollinatedCount) || 0,
      activeSeed: src.activeSeed || 'dandelion',
      dispersalMatches: src.dispersalMatches ? { ...src.dispersalMatches } : {},
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  activeScene() {
    if (!this.isSandbox) return LEVELS[this.levelIdx].scene;
    if (this.lab.sandboxBench === 'germination') return 'germination';
    if (this.lab.sandboxBench === 'pollination') return 'pollination';
    if (this.lab.sandboxBench === 'travel') return 'dispersal';
    return 'photosynthesis';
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

    this.elMicroToggle = document.getElementById('microscope-toggle-btn');
    this.elBadge1 = document.getElementById('status-badge-1');
    this.elBadge2 = document.getElementById('status-badge-2');
    this.elBadge3 = document.getElementById('status-badge-3');

    // 控件组
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');
    this.elBenchBtns = [
      document.getElementById('bench-germination-btn'),
      document.getElementById('bench-photo-btn'),
      document.getElementById('bench-pollination-btn'),
      document.getElementById('bench-travel-btn'),
    ];

    this.elCtrlGermination = document.getElementById('ctrl-germination');
    this.elDiffVarBadge = document.getElementById('diff-var-badge');
    this.elCupCardsGrid = document.getElementById('cup-cards-grid');

    this.elCtrlLight = document.getElementById('ctrl-photo-light');
    this.elLightVal = document.getElementById('light-val');
    this.elLightSlider = document.getElementById('light-slider');
    this.elLightDec = document.getElementById('light-dec');
    this.elLightInc = document.getElementById('light-inc');

    this.elCtrlWater = document.getElementById('ctrl-photo-water');
    this.elWaterVal = document.getElementById('water-val');
    this.elWaterSlider = document.getElementById('water-slider');
    this.elWaterDec = document.getElementById('water-dec');
    this.elWaterInc = document.getElementById('water-inc');

    this.elCtrlCo2 = document.getElementById('ctrl-photo-co2');
    this.elCo2Val = document.getElementById('co2-val');
    this.elCo2Slider = document.getElementById('co2-slider');
    this.elCo2Dec = document.getElementById('co2-dec');
    this.elCo2Inc = document.getElementById('co2-inc');

    this.elCtrlTemp = document.getElementById('ctrl-photo-temp');
    this.elTempVal = document.getElementById('temp-val');
    this.elTempSlider = document.getElementById('temp-slider');
    this.elTempDec = document.getElementById('temp-dec');
    this.elTempInc = document.getElementById('temp-inc');

    this.elCtrlLightSide = document.getElementById('ctrl-light-side');
    this.elLightSideVal = document.getElementById('light-side-val');
    this.elLightSideNote = document.getElementById('light-side-note');
    this.elSideBtns = [
      document.getElementById('side-left-btn'),
      document.getElementById('side-top-btn'),
      document.getElementById('side-right-btn'),
    ];

    this.elCtrlOrgans = document.getElementById('ctrl-organs');
    this.elOrganProgressVal = document.getElementById('organ-progress-val');
    this.elOrganMatchList = document.getElementById('organ-match-list');

    this.elCtrlBee = document.getElementById('ctrl-bee');
    this.elBeeStatusVal = document.getElementById('bee-status-val');
    this.elBeeStamenBtn = document.getElementById('bee-stamen-btn');
    this.elBeePistilBtn = document.getElementById('bee-pistil-btn');
    this.elBeeHintLine = document.getElementById('bee-hint-line');
    this.elFruitDots = document.getElementById('fruit-progress-dots');

    this.elCtrlDispersal = document.getElementById('ctrl-dispersal');
    this.elDispersalProgressVal = document.getElementById('dispersal-progress-val');
    this.elSeedTabs = document.getElementById('seed-tabs');
    this.elSeedTraitBox = document.getElementById('seed-trait-box');
    this.elDispersalMethodGrid = document.getElementById('dispersal-method-grid');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleRate = document.getElementById('tele-rate');
    this.elTeleO2 = document.getElementById('tele-o2');
    this.elTeleGlucose = document.getElementById('tele-glucose');
    this.elTeleLimit = document.getElementById('tele-limit');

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
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      const cfg = this.currentConfig();
      sound.speak(null, cfg.question);
    });

    this.elMicroToggle.addEventListener('click', () => {
      sound.playClick();
      this.lab.microscopeOpen = !this.lab.microscopeOpen;
      this.syncUI();
    });

    this.elBenchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.sandboxBench = btn.dataset.bench;
        this.anim.dispersal = null;
        this.syncUI();
      });
    });

    // 光合 4 滑块
    const bindSlider = (slider, dec, inc, field, min, max, step, sfx) => {
      const apply = (val) => {
        const next = clamp(Math.round(Number(val)), min, max);
        if (this.lab[field] === next) return;
        this.lab[field] = next;
        if (sfx === 'water') sound.playWaterPour();
        else if (sfx === 'sun') sound.playSunChime();
        else if (sfx === 'bubble') sound.playBubblePop();
        else sound.playClick();
        this.syncUI();
      };
      slider.addEventListener('input', (e) => apply(e.target.value));
      dec.addEventListener('click', () => apply(this.lab[field] - step));
      inc.addEventListener('click', () => apply(this.lab[field] + step));
    };

    bindSlider(this.elLightSlider, this.elLightDec, this.elLightInc, 'lightPct', 0, 100, 10, 'sun');
    bindSlider(this.elWaterSlider, this.elWaterDec, this.elWaterInc, 'waterPct', 0, 100, 10, 'water');
    bindSlider(this.elCo2Slider, this.elCo2Dec, this.elCo2Inc, 'co2Pct', 0, 100, 10, 'bubble');
    bindSlider(this.elTempSlider, this.elTempDec, this.elTempInc, 'tempC', 0, 50, 5, 'click');

    // 向光性灯位
    this.elSideBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setLightSide(btn.dataset.side);
      });
    });

    // 小蜜蜂授粉按钮
    this.elBeeStamenBtn.addEventListener('click', () => this.flyBeeToStamen());
    this.elBeePistilBtn.addEventListener('click', () => this.flyBeeToPistil());

    // 主按钮
    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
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

    // Canvas 直接点击交互（点击器官/花蕊/窗台太阳灯）
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      const y = ((e.clientY - rect.top) / rect.height) * H;
      this.handleCanvasClick(x, y);
    });

    // 键盘操作支持
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      if (key === 'm' && this.activeScene() === 'photosynthesis') {
        e.preventDefault();
        sound.playClick();
        this.lab.microscopeOpen = !this.lab.microscopeOpen;
        this.syncUI();
      } else if (key === 'h' && !this.isSandbox) {
        e.preventDefault();
        this.handleHint();
      } else if (key === 'r') {
        e.preventDefault();
        this.handleReset();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        this.handleArrowShortcut(delta, e);
      } else if (e.key === 'Enter' && !this.isSandbox) {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault();
        if (this.solved) {
          this.elNextBtn.click();
        } else {
          this.handleSubmit();
        }
      }
    });
  }

  handleArrowShortcut(delta, e) {
    const scene = this.activeScene();
    if (scene === 'phototropism') {
      e.preventDefault();
      const sides = ['left', 'top', 'right'];
      const idx = clamp(sides.indexOf(this.lab.lightSide) + delta, 0, 2);
      this.setLightSide(sides[idx]);
    } else if (scene === 'photosynthesis') {
      const cfg = this.currentConfig();
      const controls = cfg.controls || [];
      if (controls.includes('tempSlider') && !controls.includes('lightSlider')) {
        e.preventDefault();
        this.lab.tempC = clamp(this.lab.tempC + delta * 2, 0, 50);
        sound.playClick();
        this.syncUI();
      } else if (controls.includes('waterSlider') && this.lab.waterPct < 75) {
        e.preventDefault();
        this.lab.waterPct = clamp(this.lab.waterPct + delta * 5, 0, 100);
        sound.playWaterPour();
        this.syncUI();
      } else if (controls.includes('lightSlider')) {
        e.preventDefault();
        this.lab.lightPct = clamp(this.lab.lightPct + delta * 5, 0, 100);
        sound.playSunChime();
        this.syncUI();
      }
    }
  }

  handleCanvasClick(x, y) {
    for (let i = this.canvasHotspots.length - 1; i >= 0; i--) {
      const hs = this.canvasHotspots[i];
      if (x >= hs.x && x <= hs.x + hs.w && y >= hs.y && y <= hs.y + hs.h) {
        hs.onClick();
        return;
      }
    }
  }

  setLightSide(side) {
    if (!LIGHT_SIDES[side]) return;
    this.lab.lightSide = side;
    if (!this.lab.testedLightSides.includes(side)) {
      this.lab.testedLightSides.push(side);
    }
    sound.playSunChime();
    if (this.activeScene() === 'phototropism') {
      const info = computeStemBend(side);
      this.setFeedback(`🌻 ${info.explanation}`, 'normal');
    }
    this.syncUI();
  }

  flyBeeToStamen() {
    sound.playBeeBuzz();
    this.lab.beeTarget = 'stamen';
    this.lab.hasPollen = true;
    this.anim.beeTargetX = 248;
    this.anim.beeTargetY = 170;
    this.spawnPollenBurst(248, 170, '#facc15', 10);
    this.setFeedback('🌼 嗡嗡嗡！小蜜蜂沾满金黄色的雄蕊花粉啦！快飞去中央的“雌蕊柱头”送花粉吧！', 'warn');
    this.syncUI();
  }

  flyBeeToPistil() {
    sound.playBeeBuzz();
    this.lab.beeTarget = 'pistil';
    this.anim.beeTargetX = 320;
    this.anim.beeTargetY = 152;
    if (this.lab.hasPollen) {
      this.lab.hasPollen = false;
      this.lab.pollinatedCount = Math.min(3, this.lab.pollinatedCount + 1);
      this.spawnPollenBurst(320, 152, '#f59e0b', 18);
      sound.playSproutBloom();
      if (this.lab.pollinatedCount >= 3) {
        this.setFeedback('🍅 太棒啦！3 朵花全部完成授粉，枝头结出 3 颗红彤彤的大果实！', 'ok');
        sound.speak('pollination_fruit');
      } else {
        this.setFeedback(`🌺 第 ${this.lab.pollinatedCount} 次授粉成功！花朵子房膨大变成红果实啦，再继续采花粉传粉吧！`, 'ok');
      }
    } else {
      sound.playWrong();
      this.setFeedback('小蜜蜂身上还没有花粉哦！先点“飞去雄蕊采花粉”，沾满金色花粉再送给雌蕊吧！', 'warn');
    }
    this.syncUI();
  }

  spawnPollenBurst(x, y, color, count) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 35 + Math.random() * 65;
      this.pollenParticles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 15,
        r: 2.5 + Math.random() * 2.5,
        color,
        life: 0.75 + Math.random() * 0.35,
        maxLife: 1.1,
      });
    }
  }

  triggerDispersal(seedId, methodId) {
    const seed = SEED_DISPERSAL[seedId];
    const method = DISPERSAL_METHODS[methodId];
    if (!seed || !method) return;
    this.lab.activeSeed = seedId;
    this.lab.dispersalMatches[seedId] = methodId;
    const isCorrect = seed.method === methodId;
    this.anim.dispersal = {
      seedId,
      methodId,
      correct: isCorrect,
      progress: 0,
      duration: isCorrect ? 2.4 : 1.1,
    };

    if (isCorrect) {
      sound.playSeedPop();
      this.setFeedback(`🎉 ${seed.emoji} ${seed.name}搭上“${method.name}”顺利远行啦！${seed.desc}`, 'ok');
    } else {
      sound.playWrong();
      this.setFeedback(`🤔 ${seed.name}试了试“${method.name}”，好像不太合拍哦！再观察一下它的外形：${seed.trait}！`, 'warn');
    }
    this.syncUI();
  }

  loadLevel(idx, announce = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];
    this.lab = this.cloneState(level.initialState);
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.o2Bubbles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.anim.dispersal = null;
    this.anim.beeX = 140;
    this.anim.beeY = 115;
    this.anim.beeTargetX = 140;
    this.anim.beeTargetY = 115;
    this.anim.fruitScales = [0, 0, 0];

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.setFeedback('观察玻璃温室里的实时现象，动手调节实验台完成本关探究任务吧！', 'normal');
    this.renderNav();
    this.syncUI();

    if (announce) {
      const isChapterStart = level.id === 1 || level.id === 5 || level.id === 9;
      if (isChapterStart) {
        sound.speak(`chapter_${level.chapter}`);
      }
    }
  }

  enterSandbox(announce = false) {
    this.isSandbox = true;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.solved = false;
    this.o2Bubbles = [];
    this.microO2 = [];
    this.microInputs = [];
    this.pollenParticles = [];
    this.anim.dispersal = null;

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.setFeedback('🧪 自由实验台模式：切换三大实验台或点击上方快捷预设，尽情探索种子萌发与光合作用吧！', 'normal');
    this.renderNav();
    this.syncUI();

    if (announce) sound.speak('sandbox');
  }

  renderNav() {
    const totalStars = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const activeChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    // 篇章条 + 自由实验台
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(ch.range[0] - 1, true);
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

    // 关卡直选条 / 沙盒预设
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playSunChime();
          const st = preset.state;
          if (st.sandboxBench) this.lab.sandboxBench = st.sandboxBench;
          if (st.cupA) this.lab.cupA = normalizeGerminationCup(st.cupA);
          if (st.cupB) this.lab.cupB = normalizeGerminationCup(st.cupB);
          if (st.lightPct !== undefined) this.lab.lightPct = st.lightPct;
          if (st.waterPct !== undefined) this.lab.waterPct = st.waterPct;
          if (st.co2Pct !== undefined) this.lab.co2Pct = st.co2Pct;
          if (st.tempC !== undefined) this.lab.tempC = st.tempC;
          if (st.lightSide !== undefined) this.lab.lightSide = st.lightSide;
          if (st.microscopeOpen !== undefined) this.lab.microscopeOpen = st.microscopeOpen;
          if (st.activeSeed !== undefined) this.lab.activeSeed = st.activeSeed;
          if (st.dispersalMatches) this.lab.dispersalMatches = { ...st.dispersalMatches };
          if (st.sandboxBench === 'travel' && st.activeSeed) {
            this.triggerDispersal(st.activeSeed, SEED_DISPERSAL[st.activeSeed].method);
          }
          this.setFeedback(`🧪 ${preset.tip}`, 'ok');
          this.syncUI();
        });
        this.elLevelStrip.appendChild(btn);
      }
    } else {
      const ch = CHAPTERS.find((c) => c.id === activeChapter) || CHAPTERS[0];
      const chLevels = LEVELS.filter((l) => l.chapter === ch.id);
      for (const lv of chLevels) {
        const idx = lv.id - 1;
        const stars = this.progress[lv.id] || 0;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
        pill.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(idx, false);
        });
        this.elLevelStrip.appendChild(pill);
      }
    }
  }

  syncUI() {
    const cfg = this.currentConfig();
    const scene = this.activeScene();
    const controls = cfg.controls || [];

    this.elQuestion.textContent = cfg.question;
    this.elLevelTag.textContent = this.isSandbox ? '🧪 自由实验台' : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.toggle('sandbox', this.isSandbox);

    // 显微镜切换按钮仅在光合场景展示
    const showMicroBtn = scene === 'photosynthesis';
    this.elMicroToggle.hidden = !showMicroBtn;
    if (showMicroBtn) {
      this.elMicroToggle.classList.toggle('active', this.lab.microscopeOpen);
      this.elMicroToggle.setAttribute('aria-pressed', String(this.lab.microscopeOpen));
      this.elMicroToggle.textContent = this.lab.microscopeOpen ? '🔬 叶绿体微观窗：开' : '🔬 叶绿体微观窗：关';
    }

    // 控制组可见性
    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    const showGerm = scene === 'germination';
    const showPhoto = scene === 'photosynthesis';
    const showLightSide = scene === 'phototropism' || (this.isSandbox && scene === 'photosynthesis');
    const showOrgans = scene === 'organs';
    const showBee = scene === 'pollination';
    const showDispersal = scene === 'dispersal';
    const showChoice = !this.isSandbox && controls.includes('choice') && Array.isArray(cfg.choices);

    this.elCtrlGermination.hidden = !showGerm;
    this.elCtrlLight.hidden = !(showPhoto && (this.isSandbox || controls.includes('lightSlider')));
    this.elCtrlWater.hidden = !(showPhoto && (this.isSandbox || controls.includes('waterSlider')));
    this.elCtrlCo2.hidden = !(showPhoto && (this.isSandbox || controls.includes('co2Slider')));
    this.elCtrlTemp.hidden = !(showPhoto && (this.isSandbox || controls.includes('tempSlider')));
    this.elCtrlLightSide.hidden = !showLightSide;
    this.elCtrlOrgans.hidden = !showOrgans;
    this.elCtrlBee.hidden = !showBee;
    this.elCtrlDispersal.hidden = !showDispersal;
    this.elCtrlChoice.hidden = !showChoice;
    this.elSandboxTele.hidden = !(this.isSandbox && scene === 'photosynthesis');

    if (this.isSandbox) {
      const benchNames = {
        germination: '双杯萌发台',
        photosynthesis: '光合叶绿体温室',
        pollination: '蜜蜂授粉实验台',
        travel: '种子旅行实验台',
      };
      this.elSandboxBenchVal.textContent = benchNames[this.lab.sandboxBench] || '光合温室';
      this.elBenchBtns.forEach((b) => b.classList.toggle('active', b.dataset.bench === this.lab.sandboxBench));
    }

    if (showGerm) this.renderGerminationControls(controls);
    if (showPhoto) this.syncPhotoControls();
    if (showLightSide) this.syncLightSideControls();
    if (showOrgans) this.renderOrganControls();
    if (showBee) this.syncBeeControls();
    if (showDispersal) this.renderDispersalControls();
    if (showChoice) this.renderChoiceControls(cfg.choices);

    this.syncStageBadges(scene);
  }

  renderGerminationControls(controls) {
    const showAir = this.isSandbox || controls.includes('cupAir');
    const evalA = evaluateGerminationCup(this.lab.cupA);
    const evalB = evaluateGerminationCup(this.lab.cupB);
    const diffCheck = checkControlledExperiment(this.lab.cupA, this.lab.cupB, null);
    const diffs = diffCheck.changedVariables;

    if (diffs.length === 0) {
      this.elDiffVarBadge.textContent = '两杯条件相同';
      this.elDiffVarBadge.className = 'ctrl-val warm-val';
    } else if (diffs.length === 1) {
      this.elDiffVarBadge.textContent = `✅ 仅 1 项不同：${GERMINATION_VAR_LABELS[diffs[0]]}`;
      this.elDiffVarBadge.className = 'ctrl-val';
    } else {
      const names = diffs.map((d) => GERMINATION_VAR_LABELS[d]).join('·');
      this.elDiffVarBadge.textContent = `⚠️ ${diffs.length} 项不同：${names}`;
      this.elDiffVarBadge.className = 'ctrl-val err-val';
    }

    this.elCupCardsGrid.innerHTML = '';
    const cups = [
      { key: 'cupA', title: '🅰️ A 号杯', cls: 'cup-a', cup: this.lab.cupA, res: evalA },
      { key: 'cupB', title: '🅱️ B 号杯', cls: 'cup-b', cup: this.lab.cupB, res: evalB },
    ];

    for (const item of cups) {
      const card = document.createElement('div');
      card.className = `cup-panel ${item.cls}`;

      const tagCls = item.res.sprouted ? (item.res.isDarkSprout ? 'dark-ok' : 'ok') : 'fail';
      const tagText = item.res.sprouted
        ? (item.res.isDarkSprout ? `🌑 萌发 ${item.res.sproutHeightMm}mm` : `🌱 萌发 ${item.res.sproutHeightMm}mm`)
        : '休眠/未发芽';

      const head = document.createElement('div');
      head.className = 'cup-head';
      head.innerHTML = `<span class="cup-title">${item.title}</span><span class="cup-sprout-tag ${tagCls}">${tagText}</span>`;
      card.appendChild(head);

      // 水分 3 选 1
      const wRow = document.createElement('div');
      wRow.className = 'cup-row';
      wRow.innerHTML = `<div class="cup-row-label"><span>💧 水分</span><span>${WATER_STATES[item.cup.water].shortLabel}</span></div>`;
      const wSeg = document.createElement('div');
      wSeg.className = 'mini-seg';
      for (const wId of ['dry', 'moist', 'flooded']) {
        const b = document.createElement('button');
        b.type = 'button';
        const isActive = item.cup.water === wId;
        const activeTone = wId === 'flooded' ? 'blue' : (wId === 'dry' ? 'amber' : '');
        b.className = `mini-btn${isActive ? ` active ${activeTone}` : ''}`;
        b.textContent = WATER_STATES[wId].shortLabel;
        b.addEventListener('click', () => {
          this.lab[item.key].water = wId;
          if (wId === 'dry') sound.playClick();
          else sound.playWaterPour();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        wSeg.appendChild(b);
      }
      wRow.appendChild(wSeg);
      card.appendChild(wRow);

      // 空气 2 选 1（第 2 关与沙盒显示）
      if (showAir) {
        const aRow = document.createElement('div');
        aRow.className = 'cup-row';
        aRow.innerHTML = `<div class="cup-row-label"><span>💨 空气盖</span><span>${item.cup.air ? '敞口通气' : '密封隔绝'}</span></div>`;
        const aSeg = document.createElement('div');
        aSeg.className = 'mini-seg two';
        [
          { val: true, text: '通气' },
          { val: false, text: '密封' },
        ].forEach((opt) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `mini-btn${item.cup.air === opt.val ? ` active ${opt.val ? '' : 'slate'}` : ''}`;
          b.textContent = opt.text;
          b.addEventListener('click', () => {
            this.lab[item.key].air = opt.val;
            sound.playClick();
            this.checkSproutAudio(item.key);
            this.syncUI();
          });
          aSeg.appendChild(b);
        });
        aRow.appendChild(aSeg);
        card.appendChild(aRow);
      }

      // 温度 3 预设
      const tRow = document.createElement('div');
      tRow.className = 'cup-row';
      tRow.innerHTML = `<div class="cup-row-label"><span>🌡️ 温度</span><span>${item.cup.tempC}℃</span></div>`;
      const tSeg = document.createElement('div');
      tSeg.className = 'mini-seg';
      for (const tp of TEMP_PRESETS) {
        const isNear = Math.abs(item.cup.tempC - tp.tempC) <= 4;
        const b = document.createElement('button');
        b.type = 'button';
        const tone = tp.tempC < 18 ? 'blue' : (tp.tempC > 32 ? 'amber' : '');
        b.className = `mini-btn${isNear ? ` active ${tone}` : ''}`;
        b.textContent = tp.label;
        b.addEventListener('click', () => {
          this.lab[item.key].tempC = tp.tempC;
          sound.playClick();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        tSeg.appendChild(b);
      }
      tRow.appendChild(tSeg);
      card.appendChild(tRow);

      // 光照 2 选 1
      const lRow = document.createElement('div');
      lRow.className = 'cup-row';
      lRow.innerHTML = `<div class="cup-row-label"><span>☀️ 光照</span><span>${item.cup.light ? '阳光照射' : '黑布遮光'}</span></div>`;
      const lSeg = document.createElement('div');
      lSeg.className = 'mini-seg two';
      [
        { val: true, text: '☀️ 阳光' },
        { val: false, text: '🌑 黑暗' },
      ].forEach((opt) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `mini-btn${item.cup.light === opt.val ? ` active ${opt.val ? 'amber' : 'slate'}` : ''}`;
        b.textContent = opt.text;
        b.addEventListener('click', () => {
          this.lab[item.key].light = opt.val;
          if (opt.val) sound.playSunChime();
          else sound.playClick();
          this.checkSproutAudio(item.key);
          this.syncUI();
        });
        lSeg.appendChild(b);
      });
      lRow.appendChild(lSeg);
      card.appendChild(lRow);

      this.elCupCardsGrid.appendChild(card);
    }
  }

  checkSproutAudio(cupKey) {
    const res = evaluateGerminationCup(this.lab[cupKey]);
    if (res.sprouted) {
      sound.playSproutBloom();
    }
  }

  syncPhotoControls() {
    this.elLightSlider.value = String(this.lab.lightPct);
    this.elLightVal.textContent = `${this.lab.lightPct}%`;

    this.elWaterSlider.value = String(this.lab.waterPct);
    this.elWaterVal.textContent = `${this.lab.waterPct}%`;

    this.elCo2Slider.value = String(this.lab.co2Pct);
    this.elCo2Val.textContent = `${this.lab.co2Pct}%`;

    this.elTempSlider.value = String(this.lab.tempC);
    const tempEmoji = this.lab.tempC < 10 ? '❄️' : (this.lab.tempC > 38 ? '🔥' : '🌤️');
    this.elTempVal.textContent = `${tempEmoji} ${this.lab.tempC}℃`;

    if (this.isSandbox) {
      const photo = computePhotosynthesis(this.lab);
      this.elTeleRate.textContent = `${photo.ratePct}%`;
      this.elTeleO2.textContent = `${photo.o2BubblesPerSec.toFixed(1)} 泡/秒`;
      this.elTeleGlucose.textContent = `${photo.glucoseRate.toFixed(2)} /分`;
      this.elTeleLimit.textContent = LIMIT_LABELS[photo.limitingFactor] || '无短板';
    }
  }

  syncLightSideControls() {
    const info = computeStemBend(this.lab.lightSide);
    this.elLightSideVal.textContent = info.label;
    this.elLightSideNote.textContent = `${info.directionLabel} · ${info.explanation}`;
    this.elSideBtns.forEach((btn) => {
      const side = btn.dataset.side;
      btn.classList.toggle('active', side === this.lab.lightSide);
      btn.classList.toggle('tested', this.lab.testedLightSides.includes(side));
    });
  }

  renderOrganControls() {
    const evalOrg = evaluateOrganMatching(this.lab.organMatches);
    const answeredCount = Object.values(evalOrg.results).filter((r) => Boolean(r.chosen)).length;
    this.elOrganProgressVal.textContent = `${answeredCount} / ${evalOrg.total} 已配对`;
    this.elOrganMatchList.innerHTML = '';

    const organIds = ['root', 'stem', 'leaf', 'flower_fruit'];
    for (const task of ORGAN_TASKS) {
      const chosen = this.lab.organMatches[task.id] || '';
      const card = document.createElement('div');
      card.className = `organ-task-card${chosen ? ' matched' : ''}`;
      card.innerHTML = `<div class="organ-task-prompt">📌 ${task.prompt}</div>`;

      const row = document.createElement('div');
      row.className = 'organ-btn-row';
      for (const oid of organIds) {
        const org = PLANT_ORGANS[oid];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `mini-btn${chosen === oid ? ' active' : ''}`;
        b.textContent = `${org.emoji}${org.name}`;
        b.addEventListener('click', () => {
          sound.playClick();
          this.lab.organMatches[task.id] = oid;
          this.lab.activeOrgan = oid;
          if (!this.lab.inspectedOrgans.includes(oid)) this.lab.inspectedOrgans.push(oid);
          this.setFeedback(`${org.emoji} ${org.name}：${org.roleDesc}`, 'normal');
          this.syncUI();
        });
        row.appendChild(b);
      }
      card.appendChild(row);
      this.elOrganMatchList.appendChild(card);
    }
  }

  syncBeeControls() {
    this.elBeeStatusVal.textContent = `已结 ${this.lab.pollinatedCount} / 3 颗果`;
    this.elBeeHintLine.textContent = this.lab.hasPollen
      ? '✨ 小蜜蜂身上沾满金色花粉啦！立刻飞去中央“雌蕊”完成授粉吧！'
      : '先飞去“雄蕊”采花粉，再飞去“雌蕊”送花粉（也可以直接点画布花蕊）！';

    this.elFruitDots.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const span = document.createElement('span');
      span.className = `fruit-dot${i < this.lab.pollinatedCount ? ' ripe' : ''}`;
      span.textContent = '🍅';
      this.elFruitDots.appendChild(span);
    }
  }

  renderDispersalControls() {
    const evalDisp = evaluateSeedDispersal(this.lab.dispersalMatches);
    const matchedCount = Object.values(evalDisp.results).filter((r) => Boolean(r.chosen)).length;
    this.elDispersalProgressVal.textContent = `${matchedCount} / ${evalDisp.total} 已选定`;

    this.elSeedTabs.innerHTML = '';
    for (const seed of Object.values(SEED_DISPERSAL)) {
      const chosenMethod = this.lab.dispersalMatches[seed.id];
      const isRight = chosenMethod === seed.method;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seed-tab-btn${this.lab.activeSeed === seed.id ? ' active' : ''}`;
      const badgeTxt = chosenMethod
        ? (isRight ? `✓ ${DISPERSAL_METHODS[chosenMethod].shortName}` : DISPERSAL_METHODS[chosenMethod].shortName)
        : '待选';
      btn.innerHTML = `<span>${seed.emoji} ${seed.name.split('（')[0]}</span><span class="seed-badge${isRight ? ' done' : ''}">${badgeTxt}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.activeSeed = seed.id;
        this.anim.dispersal = null;
        this.syncUI();
      });
      this.elSeedTabs.appendChild(btn);
    }

    const activeSeedObj = SEED_DISPERSAL[this.lab.activeSeed] || SEED_DISPERSAL.dandelion;
    this.elSeedTraitBox.textContent = `${activeSeedObj.emoji} ${activeSeedObj.name}特征：${activeSeedObj.trait}`;

    this.elDispersalMethodGrid.innerHTML = '';
    const currentChoice = this.lab.dispersalMatches[activeSeedObj.id] || '';
    for (const m of Object.values(DISPERSAL_METHODS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn${currentChoice === m.id ? ' active' : ''}`;
      btn.textContent = `${m.emoji} ${m.name}`;
      btn.addEventListener('click', () => {
        this.triggerDispersal(activeSeedObj.id, m.id);
      });
      this.elDispersalMethodGrid.appendChild(btn);
    }
  }

  renderChoiceControls(choices) {
    this.elChoiceList.innerHTML = '';
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `choice-btn${this.lab.selectedChoice === ch.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === ch.id));
      btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.selectedChoice = ch.id;
        this.syncUI();
      });
      this.elChoiceList.appendChild(btn);
    }
  }

  syncStageBadges(scene) {
    if (scene === 'germination') {
      const evalA = evaluateGerminationCup(this.lab.cupA);
      const evalB = evaluateGerminationCup(this.lab.cupB);
      this.elBadge1.textContent = evalA.sprouted
        ? `A杯：🌱 萌发 ${evalA.sproutHeightMm}mm`
        : 'A杯：⏸ 未发芽';
      this.elBadge1.className = `status-pill ${evalA.sprouted ? 'state-good' : 'state-warn'}`;

      this.elBadge2.textContent = evalB.sprouted
        ? `B杯：${evalB.isDarkSprout ? '🌑 黑暗萌发' : '🌱 萌发'} ${evalB.sproutHeightMm}mm`
        : 'B杯：⏸ 未发芽';
      this.elBadge2.className = `status-pill ${evalB.sprouted ? 'state-good' : 'state-warn'}`;

      const diffs = checkControlledExperiment(this.lab.cupA, this.lab.cupB, null).changedVariables;
      this.elBadge3.textContent = diffs.length === 1
        ? `🔬 单一变量：${GERMINATION_VAR_LABELS[diffs[0]]}`
        : `🔬 差异变量：${diffs.length} 项`;
      this.elBadge3.className = `status-pill ${diffs.length === 1 ? 'teal-pill' : 'state-bad'}`;
    } else if (scene === 'photosynthesis') {
      const photo = computePhotosynthesis(this.lab);
      this.elBadge1.textContent = `⚡ 光合速率 ${photo.ratePct}%`;
      this.elBadge1.className = `status-pill ${photo.ratePct >= 70 ? 'state-good' : (photo.ratePct >= 30 ? 'state-warn' : 'state-bad')}`;

      this.elBadge2.textContent = `🫧 氧气 ${photo.o2BubblesPerSec.toFixed(1)} 泡/秒`;
      this.elBadge2.className = 'status-pill teal-pill';

      this.elBadge3.textContent = `🔍 ${LIMIT_LABELS[photo.limitingFactor]}`;
      this.elBadge3.className = `status-pill ${photo.limitingFactor === 'none' ? 'state-good' : 'warm-pill'}`;
    } else if (scene === 'phototropism') {
      const info = computeStemBend(this.lab.lightSide);
      this.elBadge1.textContent = `☀️ 光源：${info.label}`;
      this.elBadge1.className = 'status-pill warm-pill';
      this.elBadge2.textContent = `🌻 ${info.directionLabel}`;
      this.elBadge2.className = 'status-pill state-good';
      this.elBadge3.textContent = `已观察 ${this.lab.testedLightSides.length} / 3 方位`;
      this.elBadge3.className = 'status-pill teal-pill';
    } else if (scene === 'organs') {
      const org = PLANT_ORGANS[this.lab.activeOrgan] || PLANT_ORGANS.root;
      const evalOrg = evaluateOrganMatching(this.lab.organMatches);
      this.elBadge1.textContent = `🔍 聚焦：${org.emoji} ${org.name}`;
      this.elBadge1.className = 'status-pill state-good';
      this.elBadge2.textContent = `已配对 ${Object.keys(this.lab.organMatches).length} / ${evalOrg.total}`;
      this.elBadge2.className = 'status-pill teal-pill';
      this.elBadge3.textContent = '👆 可点击画布器官观察';
      this.elBadge3.className = 'status-pill warm-pill';
    } else if (scene === 'pollination') {
      this.elBadge1.textContent = this.lab.hasPollen ? '🐝 携带金色花粉中' : '🐝 空手飞行中';
      this.elBadge1.className = `status-pill ${this.lab.hasPollen ? 'warm-pill' : 'state-idle'}`;
      this.elBadge2.textContent = `🍅 已结果 ${this.lab.pollinatedCount} / 3`;
      this.elBadge2.className = `status-pill ${this.lab.pollinatedCount >= 3 ? 'state-good' : 'teal-pill'}`;
      this.elBadge3.textContent = '🌼 雄蕊 → 🌺 雌蕊';
      this.elBadge3.className = 'status-pill warm-pill';
    } else if (scene === 'dispersal') {
      const evalDisp = evaluateSeedDispersal(this.lab.dispersalMatches);
      const activeSeed = SEED_DISPERSAL[this.lab.activeSeed] || SEED_DISPERSAL.dandelion;
      this.elBadge1.textContent = `${activeSeed.emoji} 当前：${activeSeed.name.split('（')[0]}`;
      this.elBadge1.className = 'status-pill warm-pill';
      this.elBadge2.textContent = `✅ 正确启程 ${evalDisp.correctCount} / ${evalDisp.total}`;
      this.elBadge2.className = `status-pill ${evalDisp.allCorrect ? 'state-good' : 'teal-pill'}`;
      this.elBadge3.textContent = '🌬️ 🌊 🐾 💥 四大传播';
      this.elBadge3.className = 'status-pill state-idle';
    }
  }

  setFeedback(text, kind = 'normal') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box';
    if (kind === 'ok') this.elFeedback.classList.add('ok');
    else if (kind === 'warn') this.elFeedback.classList.add('warn');
    else if (kind === 'err') {
      // 重触发轻微抖动
      void this.elFeedback.offsetWidth;
      this.elFeedback.classList.add('err');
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
      sound.playWin();
      if (level.id === 4) {
        sound.speak('sprout_dark');
      } else if (level.chapter === 2 && level.id === 8) {
        sound.speak('photo_vigorous');
      } else {
        sound.speak('win');
      }
      this.setFeedback(`🎉 ${res.feedback}（获得 ${'⭐'.repeat(stars)}）`, 'ok');

      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入自由实验台 🧪';
      this.elScienceCard.hidden = false;
      this.renderNav();
    } else {
      this.wrongAttempts++;
      sound.playWrong();
      if (res.reason === 'multiple_variables') {
        sound.speak('control_error');
      }
      this.setFeedback(`❌ ${res.feedback}`, 'err');
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    this.hintsUsed++;
    const level = LEVELS[this.levelIdx];
    sound.playHint();
    sound.speak('hint');
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      this.lab = this.cloneState(SANDBOX_MODE.initialState);
      this.anim.dispersal = null;
      this.setFeedback('↺ 自由实验台已恢复初始状态！', 'normal');
      this.syncUI();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  // ==================== 60fps 动画循环 ====================

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt) {
    this.time += this.reducedMotion ? dt * 0.2 : dt;
    const scene = this.activeScene();
    const k = this.reducedMotion ? 1 : Math.min(1, dt * 6.5);

    if (scene === 'germination') {
      const targetA = evaluateGerminationCup(this.lab.cupA).sproutHeightMm;
      const targetB = evaluateGerminationCup(this.lab.cupB).sproutHeightMm;
      this.anim.sproutA = lerp(this.anim.sproutA, targetA, k);
      this.anim.sproutB = lerp(this.anim.sproutB, targetB, k);
    }

    if (scene === 'photosynthesis' || scene === 'phototropism') {
      const photo = scene === 'photosynthesis'
        ? computePhotosynthesis(this.lab)
        : { ratePct: 82, o2BubblesPerSec: 8, growthStage: 3 };
      const targetGrowth = clamp(0.18 + (photo.ratePct / 100) * 0.88, 0.16, 1.06);
      this.anim.plantGrowth = lerp(this.anim.plantGrowth, targetGrowth, k * 0.7);

      const bendInfo = computeStemBend(scene === 'phototropism' || this.isSandbox ? this.lab.lightSide : 'top');
      this.anim.stemBend = lerp(this.anim.stemBend, bendInfo.bendNormalized, k * 0.65);

      const centerW = scene === 'photosynthesis' && this.lab.microscopeOpen ? 360 : W;
      const targetLampX = bendInfo.id === 'left'
        ? centerW * 0.22
        : (bendInfo.id === 'right' ? centerW * 0.78 : centerW * 0.5);
      this.anim.lampX = lerp(this.anim.lampX, targetLampX, k);

      // 氧气气泡生成与上浮
      if (scene === 'photosynthesis' && !this.reducedMotion) {
        this.bubbleAccum += photo.o2BubblesPerSec * dt;
        const maxSpawn = 3;
        let spawned = 0;
        while (this.bubbleAccum >= 1 && spawned < maxSpawn) {
          this.bubbleAccum -= 1;
          spawned++;
          const plantCenterX = this.lab.microscopeOpen ? 185 : 320;
          this.o2Bubbles.push({
            x: plantCenterX + (Math.random() - 0.5) * 90,
            y: 235 - this.anim.plantGrowth * 95 + (Math.random() - 0.5) * 40,
            vy: 28 + Math.random() * 24,
            r: 3 + Math.random() * 3.2,
            phase: Math.random() * Math.PI * 2,
            life: 2.2,
          });
          if (this.lab.microscopeOpen) {
            this.microO2.push({
              x: 495 + (Math.random() - 0.5) * 76,
              y: 168 + (Math.random() - 0.5) * 28,
              vy: 36 + Math.random() * 26,
              r: 3.5 + Math.random() * 3.5,
              phase: Math.random() * Math.PI * 2,
              life: 1.9,
            });
          }
        }
        // 微观窗原料粒子（水 + CO2）
        if (this.lab.microscopeOpen && Math.random() < dt * 7) {
          if (this.lab.waterPct > 8) {
            this.microInputs.push({
              kind: 'h2o',
              t: 0,
              speed: 0.6 + (this.lab.waterPct / 100) * 0.8,
              offset: (Math.random() - 0.5) * 22,
            });
          }
          if (this.lab.co2Pct > 8) {
            this.microInputs.push({
              kind: 'co2',
              t: 0,
              speed: 0.6 + (this.lab.co2Pct / 100) * 0.8,
              offset: (Math.random() - 0.5) * 22,
            });
          }
        }
      }
    }

    // 更新氧气气泡
    for (let i = this.o2Bubbles.length - 1; i >= 0; i--) {
      const b = this.o2Bubbles[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.time * 4 + b.phase) * 14 * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < 32) this.o2Bubbles.splice(i, 1);
    }
    for (let i = this.microO2.length - 1; i >= 0; i--) {
      const b = this.microO2[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(this.time * 5 + b.phase) * 12 * dt;
      b.life -= dt;
      if (b.life <= 0 || b.y < 64) this.microO2.splice(i, 1);
    }
    for (let i = this.microInputs.length - 1; i >= 0; i--) {
      const p = this.microInputs[i];
      p.t += p.speed * dt;
      if (p.t >= 1) this.microInputs.splice(i, 1);
    }

    // 小蜜蜂与果实动画
    if (scene === 'pollination') {
      this.anim.beeX = lerp(this.anim.beeX, this.anim.beeTargetX, k * 0.85);
      this.anim.beeY = lerp(this.anim.beeY, this.anim.beeTargetY, k * 0.85);
      for (let i = 0; i < 3; i++) {
        const target = i < this.lab.pollinatedCount ? 1 : 0;
        this.anim.fruitScales[i] = lerp(this.anim.fruitScales[i], target, k * 0.8);
      }
    }

    // 花粉粒子
    for (let i = this.pollenParticles.length - 1; i >= 0; i--) {
      const p = this.pollenParticles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 90 * dt;
      p.life -= dt;
      if (p.life <= 0) this.pollenParticles.splice(i, 1);
    }

    // 种子旅行动画推进
    if (this.anim.dispersal) {
      this.anim.dispersal.progress = Math.min(
        1,
        this.anim.dispersal.progress + dt / this.anim.dispersal.duration,
      );
    }
  }

  // ==================== Canvas 绘制总调度 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    this.canvasHotspots = [];

    const scene = this.activeScene();
    if (scene === 'germination') {
      this.drawGreenhouseBackdrop(25, 80);
      this.drawGerminationScene();
    } else if (scene === 'photosynthesis') {
      this.drawGreenhouseBackdrop(this.lab.tempC, this.lab.lightPct);
      this.drawPhotosynthesisScene();
    } else if (scene === 'phototropism') {
      this.drawGreenhouseBackdrop(25, 90);
      this.drawPhototropismScene();
    } else if (scene === 'organs') {
      this.drawGreenhouseBackdrop(25, 88);
      this.drawOrgansScene();
    } else if (scene === 'pollination') {
      this.drawGreenhouseBackdrop(26, 92);
      this.drawPollinationScene();
    } else if (scene === 'dispersal') {
      this.drawDispersalScene();
    }
  }

  drawGreenhouseBackdrop(tempC, lightPct) {
    const ctx = this.ctx;
    const brightness = clamp(lightPct / 100, 0.1, 1);

    // 玻璃房窗外天空渐变（随光照与温度变色）
    const sky = ctx.createLinearGradient(0, 0, 0, 330);
    if (lightPct < 15) {
      sky.addColorStop(0, '#1e293b');
      sky.addColorStop(1, '#334155');
    } else if (tempC < 10) {
      sky.addColorStop(0, '#bae6fd');
      sky.addColorStop(1, '#e0f2fe');
    } else if (tempC > 38) {
      sky.addColorStop(0, '#fed7aa');
      sky.addColorStop(1, '#fef3c7');
    } else {
      sky.addColorStop(0, `rgba(186, 230, 253, ${0.45 + brightness * 0.55})`);
      sky.addColorStop(0.6, `rgba(220, 252, 231, ${0.55 + brightness * 0.45})`);
      sky.addColorStop(1, '#f0fdf4');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // 玻璃温室穹顶框架肋条
    ctx.save();
    ctx.strokeStyle = lightPct < 15 ? 'rgba(148, 163, 184, 0.35)' : 'rgba(21, 128, 61, 0.2)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 48);
    ctx.quadraticCurveTo(W * 0.5, -18, W, 48);
    ctx.stroke();

    for (let x = 80; x < W; x += 110) {
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x, 330);
      ctx.stroke();
    }

    // 玻璃反光斜纹
    ctx.fillStyle = lightPct < 15 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.22)';
    for (let i = 0; i < 3; i++) {
      const gx = 55 + i * 210;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx + 46, 0);
      ctx.lineTo(gx - 30, 330);
      ctx.lineTo(gx - 76, 330);
      ctx.closePath();
      ctx.fill();
    }

    // 低温霜花 / 高温热浪氛围提示
    if (tempC < 10) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = 'bold 14px sans-serif';
      for (let i = 0; i < 7; i++) {
        const sx = (i * 93 + this.time * 18) % W;
        const sy = (i * 47 + this.time * 24) % 290;
        ctx.fillText('❄️', sx, sy + 20);
      }
    } else if (tempC > 38) {
      ctx.strokeStyle = 'rgba(234, 88, 12, 0.25)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const hx = 70 + i * 125;
        ctx.beginPath();
        for (let y = 70; y < 270; y += 14) {
          const ox = Math.sin(y * 0.08 - this.time * 4 + i) * 6;
          if (y === 70) ctx.moveTo(hx + ox, y);
          else ctx.lineTo(hx + ox, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    // 木质实验台面
    const bench = ctx.createLinearGradient(0, 326, 0, H);
    bench.addColorStop(0, '#d6b081');
    bench.addColorStop(0.18, '#b98b55');
    bench.addColorStop(1, '#8c6234');
    ctx.fillStyle = bench;
    ctx.fillRect(0, 326, W, H - 326);
    ctx.fillStyle = '#e7cba5';
    ctx.fillRect(0, 326, W, 4);
  }

  // ==================== 场景一：双杯种子萌发对照实验室 ====================

  drawGerminationScene() {
    const ctx = this.ctx;
    const cupA = this.lab.cupA;
    const cupB = this.lab.cupB;
    const evalA = evaluateGerminationCup(cupA);
    const evalB = evaluateGerminationCup(cupB);
    const diffCheck = checkControlledExperiment(cupA, cupB, null);

    // 顶部控制变量实时对照标尺
    roundRectPath(ctx, 96, 12, 448, 34, 17);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = diffCheck.changedVariables.length === 1 ? '#16a34a' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = 'bold 13px sans-serif';
    if (diffCheck.changedVariables.length === 0) {
      ctx.fillStyle = '#92400e';
      ctx.fillText('⚖️ 控制变量监视器：A、B 两杯条件完全一致（请改变要探究的 1 个条件）', W / 2, 34);
    } else if (diffCheck.changedVariables.length === 1) {
      const varName = GERMINATION_VAR_LABELS[diffCheck.changedVariables[0]];
      ctx.fillStyle = '#15803d';
      ctx.fillText(`✅ 控制变量严谨：两杯仅【${varName}】不同，其余 3 项完全一致！`, W / 2, 34);
    } else {
      const names = diffCheck.changedVariables.map((v) => GERMINATION_VAR_LABELS[v]).join('、');
      ctx.fillStyle = '#b91c1c';
      ctx.fillText(`⚠️ 同时改变了 ${diffCheck.changedVariables.length} 项（${names}），违背单一变量原则！`, W / 2, 34);
    }

    // 绘制 A 杯与 B 杯
    this.drawSingleGerminationCup(170, 145, 'A 号杯', cupA, evalA, this.anim.sproutA, '#16a34a');
    this.drawSingleGerminationCup(470, 145, 'B 号杯', cupB, evalB, this.anim.sproutB, '#2563eb');

    // 中央 VS 对比徽章
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, 226, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.font = '900 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VS', W / 2, 231);
    ctx.restore();
  }

  drawSingleGerminationCup(cx, topY, label, cup, evalRes, animHeightMm, accentColor) {
    const ctx = this.ctx;
    const cupW = 148;
    const cupH = 168;
    const leftX = cx - cupW / 2;
    const bottomY = topY + cupH;

    // 1. 光照太阳光线（放在杯子后方/上方）
    if (cup.light) {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, topY - 46, 6, cx, topY - 46, 75);
      grad.addColorStop(0, 'rgba(250, 204, 21, 0.92)');
      grad.addColorStop(0.5, 'rgba(253, 224, 71, 0.35)');
      grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, topY - 46, 75, 0, Math.PI * 2);
      ctx.fill();

      // 太阳圆盘
      ctx.beginPath();
      ctx.arc(cx, topY - 46, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 光束锥
      ctx.fillStyle = 'rgba(254, 240, 138, 0.24)';
      ctx.beginPath();
      ctx.moveTo(cx - 16, topY - 32);
      ctx.lineTo(cx + 16, topY - 32);
      ctx.lineTo(cx + 68, topY + 28);
      ctx.lineTo(cx - 68, topY + 28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      // 黑暗遮光罩提示图标
      ctx.save();
      roundRectPath(ctx, cx - 54, topY - 62, 108, 24, 12);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌑 黑布遮光罩', cx, topY - 46);
      ctx.restore();
    }

    // 2. 玻璃杯内部背景（黑暗罩时偏深色带透视窗）
    ctx.save();
    roundRectPath(ctx, leftX, topY, cupW, cupH, 16);
    ctx.fillStyle = cup.light ? 'rgba(255, 255, 255, 0.72)' : 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.clip();

    // 水分状态渲染
    if (cup.water === 'dry') {
      ctx.fillStyle = '#e7e5e4';
      ctx.fillRect(leftX, bottomY - 26, cupW, 26);
      ctx.fillStyle = '#a8a29e';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('干燥纸巾', cx, bottomY - 8);
    } else if (cup.water === 'moist') {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(leftX, bottomY - 28, cupW, 28);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(leftX, bottomY - 28, cupW, 4);
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('湿润棉纸', cx, bottomY - 8);
    } else if (cup.water === 'flooded') {
      // 全淹没高位水体
      const waterTop = topY + 52;
      const wg = ctx.createLinearGradient(0, waterTop, 0, bottomY);
      wg.addColorStop(0, 'rgba(56, 189, 248, 0.62)');
      wg.addColorStop(1, 'rgba(2, 132, 199, 0.85)');
      ctx.fillStyle = wg;
      ctx.fillRect(leftX, waterTop, cupW, bottomY - waterTop);

      // 水面波纹
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let x = leftX; x <= leftX + cupW; x += 6) {
        const wy = waterTop + Math.sin(x * 0.08 + this.time * 3) * 2.5;
        if (x === leftX) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌊 水淹没顶 · 隔绝空气', cx, waterTop + 22);
    }

    // 3. 四颗绿豆 + 实时萌发根芽
    const beanPositions = [cx - 42, cx - 14, cx + 14, cx + 42];
    const beanBaseY = bottomY - 31;
    const growthRatio = clamp(animHeightMm / 42, 0, 1);

    for (let i = 0; i < beanPositions.length; i++) {
      const bx = beanPositions[i];
      const by = beanBaseY + (i % 2 === 0 ? 1 : -1);

      // 萌发后的白根与弯茎子叶
      if (growthRatio > 0.03) {
        const stemH = growthRatio * (cup.light ? 78 : 94) + (i % 2) * 7;
        const sway = Math.sin(this.time * 2 + i * 1.4) * 3;
        const tipX = bx + (i - 1.5) * 3 + sway;
        const tipY = by - stemH;

        // 向下白色胚根
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx, by + 4);
        ctx.quadraticCurveTo(bx - 4, by + 13, bx + 2, by + 20);
        ctx.stroke();

        // 向上胚轴茎（光照组嫩绿，黑暗组淡黄纤细——真实生物学特征！）
        ctx.strokeStyle = cup.light ? '#4ade80' : '#fef08a';
        ctx.lineWidth = cup.light ? 3.4 : 2.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by - 4);
        ctx.quadraticCurveTo(bx + sway * 0.5, by - stemH * 0.5, tipX, tipY);
        ctx.stroke();

        // 顶部两片展开幼叶
        if (growthRatio > 0.3) {
          const leafScale = clamp((growthRatio - 0.3) / 0.7, 0.2, 1);
          ctx.fillStyle = cup.light ? '#22c55e' : '#fde047';
          ctx.beginPath();
          ctx.ellipse(tipX - 6 * leafScale, tipY - 2, 7 * leafScale, 3.8 * leafScale, -0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(tipX + 6 * leafScale, tipY - 2, 7 * leafScale, 3.8 * leafScale, 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 绿豆种皮本体
      ctx.fillStyle = cup.water === 'dry' ? '#4d7c0f' : '#16a34a';
      ctx.beginPath();
      ctx.ellipse(bx, by, 7.5, 5.5, 0.15 * (i - 1.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // 种脐白点
      ctx.fillStyle = '#fefce8';
      ctx.fillRect(bx - 2, by - 1, 3.5, 1.5);
    }

    // 空气流通或密封标记（杯内上方）
    if (cup.air && cup.water !== 'flooded') {
      ctx.fillStyle = cup.light ? 'rgba(13, 148, 136, 0.75)' : 'rgba(153, 246, 228, 0.85)';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💨 空气自由进入', cx, topY + 20);
    } else if (!cup.air) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🚫 密封无空气', cx, topY + 34);
    }

    // 高度标尺读数
    if (evalRes.sprouted) {
      ctx.fillStyle = cup.light ? '#15803d' : '#fef08a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`↑ ${Math.round(animHeightMm)} mm`, leftX + cupW - 8, topY + 40);
    }
    ctx.restore();

    // 4. 玻璃杯外轮廓与高光
    roundRectPath(ctx, leftX, topY, cupW, cupH, 16);
    ctx.strokeStyle = cup.light ? '#64748b' : '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 玻璃竖向反光条
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(leftX + 8, topY + 12, 7, cupH - 28);

    // 密封橡胶塞（air === false）
    if (!cup.air) {
      roundRectPath(ctx, leftX + 8, topY - 12, cupW - 16, 20, 6);
      ctx.fillStyle = '#78716c';
      ctx.fill();
      ctx.strokeStyle = '#44403c';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('密封塞（隔绝空气）', cx, topY + 2);
    }

    // 5. 侧边微型温度计
    const thX = leftX + cupW + 14;
    const thY = topY + 18;
    const thH = 122;
    roundRectPath(ctx, thX, thY, 12, thH, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const tNorm = clamp(cup.tempC / 50, 0.05, 1);
    const fillH = tNorm * (thH - 12);
    const tColor = cup.tempC < 18 ? '#38bdf8' : (cup.tempC > 32 ? '#ef4444' : '#22c55e');
    ctx.fillStyle = tColor;
    ctx.fillRect(thX + 3, thY + thH - 6 - fillH, 6, fillH);
    ctx.beginPath();
    ctx.arc(thX + 6, thY + thH + 4, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${cup.tempC}℃`, thX + 6, thY - 6);

    // 6. 底部杯子铭牌与结果条
    roundRectPath(ctx, leftX - 4, bottomY + 14, cupW + 8, 42, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, bottomY + 31);

    ctx.fillStyle = evalRes.sprouted ? '#15803d' : '#b91c1c';
    ctx.font = 'bold 11.5px sans-serif';
    const shortStatus = evalRes.sprouted
      ? (evalRes.isDarkSprout ? '🌑 黑暗成功发芽！' : '🌱 健康萌发成功！')
      : ({
        dormant_dry: '🏜️ 缺水休眠未发芽',
        suffocated: '🌊 淹没缺氧未发芽',
        no_air: '🚫 密封缺氧未发芽',
        too_cold: '❄️ 温度过低未发芽',
        too_hot: '🔥 温度过高未发芽',
      }[evalRes.status] || '未发芽');
    ctx.fillText(shortStatus, cx, bottomY + 49);
  }

  // ==================== 场景二：光合作用与叶绿体微观工厂 ====================

  drawPhotosynthesisScene() {
    const ctx = this.ctx;
    const photo = computePhotosynthesis(this.lab);
    const microOpen = this.lab.microscopeOpen;
    const plantZoneW = microOpen ? 364 : W;
    const plantCenterX = microOpen ? 184 : 320;

    // 1. 顶部太阳补光灯与光束
    const lampX = clamp(this.anim.lampX, 75, plantZoneW - 75);
    this.drawSunLamp(lampX, 26, this.lab.lightPct, plantCenterX, 210);

    // 2. CO2 气阀管路与进入气雾
    this.drawCo2Nozzle(26, 118, this.lab.co2Pct, plantCenterX);

    // 3. 温室墙面温度表
    this.drawWallThermometer(plantZoneW - 38, 66, this.lab.tempC);

    // 4. 透明玻璃花盆 + 土壤湿度 + 根系吸水动画
    this.drawPlantAndRoots(plantCenterX, 326, this.anim.plantGrowth, this.anim.stemBend, photo, this.lab.waterPct);

    // 5. 叶片飘出的 O2 气泡
    for (const b of this.o2Bubbles) {
      ctx.save();
      ctx.globalAlpha = clamp(b.life / 1.5, 0, 0.9);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      if (b.r > 4.6) {
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('O₂', b.x, b.y + 3);
      }
      ctx.restore();
    }

    // 6. 右侧 🔬 叶绿体微观气泡窗
    if (microOpen) {
      this.drawChloroplastMicroscope(374, 18, 252, 302, photo, plantCenterX + 34, 188);
    }
  }

  drawSunLamp(lx, ly, lightPct, targetX, targetY) {
    const ctx = this.ctx;
    const alpha = clamp(lightPct / 100, 0, 1);

    // 金色光束锥
    if (alpha > 0.03) {
      ctx.save();
      const beamGrad = ctx.createLinearGradient(lx, ly + 12, targetX, targetY + 60);
      beamGrad.addColorStop(0, `rgba(253, 224, 71, ${0.42 * alpha})`);
      beamGrad.addColorStop(0.7, `rgba(254, 240, 138, ${0.18 * alpha})`);
      beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(lx - 20, ly + 14);
      ctx.lineTo(lx + 20, ly + 14);
      ctx.lineTo(targetX + 105, targetY + 75);
      ctx.lineTo(targetX - 105, targetY + 75);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 灯罩
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(lx - 26, ly + 14);
    ctx.lineTo(lx - 14, ly);
    ctx.lineTo(lx + 14, ly);
    ctx.lineTo(lx + 26, ly + 14);
    ctx.closePath();
    ctx.fill();

    // 灯泡发光核心
    ctx.beginPath();
    ctx.arc(lx, ly + 15, 11, 0, Math.PI);
    ctx.fillStyle = alpha > 0.05 ? `rgba(250, 204, 21, ${0.35 + alpha * 0.65})` : '#94a3b8';
    ctx.fill();
    ctx.restore();
  }

  drawCo2Nozzle(nx, ny, co2Pct, targetX) {
    const ctx = this.ctx;
    ctx.save();
    roundRectPath(ctx, nx - 16, ny - 14, 34, 28, 7);
    ctx.fillStyle = '#0f766e';
    ctx.fill();
    ctx.fillStyle = '#ccfbf1';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CO₂', nx + 1, ny + 4);

    if (co2Pct > 5) {
      const count = Math.ceil((co2Pct / 100) * 6);
      for (let i = 0; i < count; i++) {
        const prog = ((this.time * 0.45 + i / count) % 1);
        const px = lerp(nx + 22, targetX - 30, prog);
        const py = ny + Math.sin(prog * 6 + i) * 18 + prog * 35;
        ctx.globalAlpha = (1 - prog) * 0.78;
        ctx.fillStyle = '#14b8a6';
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
        if (i % 2 === 0 && prog < 0.65) {
          ctx.fillStyle = '#0f766e';
          ctx.font = 'bold 9px sans-serif';
          ctx.fillText('CO₂', px, py - 6);
        }
      }
    }
    ctx.restore();
  }

  drawWallThermometer(x, y, tempC) {
    const ctx = this.ctx;
    ctx.save();
    roundRectPath(ctx, x - 12, y, 24, 108, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 最佳温区绿色参考段 (20..32℃)
    const barTop = y + 14;
    const barH = 70;
    const optTop = barTop + (1 - 32 / 50) * barH;
    const optBot = barTop + (1 - 20 / 50) * barH;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
    ctx.fillRect(x - 7, optTop, 14, optBot - optTop);

    // 水银柱
    const norm = clamp(tempC / 50, 0.04, 1);
    const fillH = norm * barH;
    const color = tempC < 12 ? '#0284c7' : (tempC > 36 ? '#ef4444' : '#16a34a');
    ctx.fillStyle = color;
    ctx.fillRect(x - 3, barTop + barH - fillH, 6, fillH);
    ctx.beginPath();
    ctx.arc(x, y + 92, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}℃`, x, y - 5);
    ctx.restore();
  }

  drawPlantAndRoots(cx, baseY, growth, bendNorm, photo, waterPct) {
    const ctx = this.ctx;
    const potW = 136;
    const potH = 74;
    const potTopY = baseY - potH;

    // 1. 透明剖面玻璃花盆（可直视土壤湿润度与根系吸水）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2 - 14, baseY);
    ctx.lineTo(cx - potW / 2 + 14, baseY);
    ctx.closePath();
    ctx.clip();

    // 土壤颜色随含水量变化（干燥沙土 -> 肥沃深棕湿土）
    const wNorm = clamp(waterPct / 100, 0, 1);
    const r = Math.round(lerp(196, 86, wNorm));
    const g = Math.round(lerp(164, 58, wNorm));
    const b = Math.round(lerp(124, 34, wNorm));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(cx - potW / 2, potTopY + 8, potW, potH);

    // 土壤水分润泽光晕
    if (wNorm > 0.25) {
      ctx.fillStyle = `rgba(56, 189, 248, ${wNorm * 0.28})`;
      ctx.fillRect(cx - potW / 2, baseY - potH * 0.72 * wNorm, potW, potH);
    }

    // 白色分支根系
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    const rootBranches = [-36, -18, 0, 18, 36];
    for (let i = 0; i < rootBranches.length; i++) {
      const rx = cx + rootBranches[i];
      ctx.beginPath();
      ctx.moveTo(cx, potTopY + 8);
      ctx.quadraticCurveTo(cx + rootBranches[i] * 0.55, potTopY + 34, rx, baseY - 12 - (i % 2) * 8);
      ctx.stroke();
    }

    // 根系吸收的蓝色水滴（沿根系向上移动）
    if (waterPct > 10) {
      const dropCount = Math.max(2, Math.round(wNorm * 6));
      for (let i = 0; i < dropCount; i++) {
        const prog = (this.time * (0.35 + wNorm * 0.65) + i / dropCount) % 1;
        const br = rootBranches[i % rootBranches.length];
        const dx = lerp(cx + br, cx, prog);
        const dy = lerp(baseY - 12, potTopY + 6, prog);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(dx, dy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 花盆玻璃外框与上沿
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2, potTopY);
    ctx.lineTo(cx + potW / 2 - 14, baseY);
    ctx.lineTo(cx - potW / 2 + 14, baseY);
    ctx.closePath();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    roundRectPath(ctx, cx - potW / 2 - 6, potTopY - 8, potW + 12, 12, 5);
    ctx.fillStyle = '#d97706';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 2. 动态弯曲成长的主茎与枝叶花果
    const stemH = lerp(52, 162, clamp(growth, 0.15, 1.05));
    const sway = Math.sin(this.time * 1.8) * (this.reducedMotion ? 0 : 2.5);
    const tipX = cx + bendNorm * 58 + sway;
    const tipY = potTopY - stemH;
    const ctrlX = cx + bendNorm * 18;
    const ctrlY = potTopY - stemH * 0.56;

    const healthNorm = clamp((photo?.ratePct ?? 70) / 100, 0, 1);
    const leafGreen = healthNorm < 0.2 ? '#a3a86b' : (healthNorm < 0.5 ? '#4ade80' : '#16a34a');

    // 主茎
    ctx.save();
    ctx.strokeStyle = healthNorm < 0.2 ? '#848c52' : '#15803d';
    ctx.lineWidth = lerp(5, 9, clamp(growth, 0.2, 1));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, potTopY - 2);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();

    // 茎内向上输送的蓝色微水滴
    if (waterPct > 12) {
      for (let i = 0; i < 3; i++) {
        const t = (this.time * 0.55 + i * 0.33) % 1;
        const wx = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * tipX;
        const wy = (1 - t) * (1 - t) * (potTopY - 2) + 2 * (1 - t) * t * ctrlY + t * t * tipY;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.beginPath();
        ctx.arc(wx, wy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 叶片层级（随生长阶段舒展）
    const leafPairs = growth > 0.65 ? 3 : (growth > 0.35 ? 2 : 1);
    for (let p = 0; p < leafPairs; p++) {
      const t = 0.36 + (p / Math.max(1, leafPairs)) * 0.54;
      const lx = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * tipX;
      const ly = (1 - t) * (1 - t) * (potTopY - 2) + 2 * (1 - t) * t * ctrlY + t * t * tipY;
      const lSize = lerp(15, 29, clamp(growth, 0.2, 1)) * (1 - p * 0.12);
      const droop = healthNorm < 0.2 ? 0.55 : -0.15;

      this.drawLeaf(lx, ly, -1, lSize, droop + bendNorm * 0.16, leafGreen);
      this.drawLeaf(lx, ly, 1, lSize, -droop + bendNorm * 0.16, leafGreen);
    }

    // 顶部嫩叶冠
    this.drawLeaf(tipX, tipY, -0.5, 18 * clamp(growth, 0.4, 1), -0.6 + bendNorm * 0.25, '#22c55e');
    this.drawLeaf(tipX, tipY, 0.5, 18 * clamp(growth, 0.4, 1), 0.6 + bendNorm * 0.25, '#22c55e');

    // 第 3 阶段：绽放阳光小花
    const stage = photo?.growthStage ?? 2;
    if (stage >= 3) {
      this.drawSmallBlossom(tipX - 24, tipY + 18, 9);
      this.drawSmallBlossom(tipX + 26, tipY + 26, 8);
    }
    // 第 4 阶段：结出红彤彤的大果实！
    if (stage >= 4) {
      const fruitCoords = [
        [tipX - 30, tipY + 46],
        [tipX + 30, tipY + 52],
        [tipX + 4, tipY + 10],
      ];
      for (const [fx, fy] of fruitCoords) {
        this.drawRipeFruit(fx, fy, 11);
      }
    }
    ctx.restore();
  }

  drawLeaf(x, y, dir, size, angle, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + (dir < 0 ? -0.35 : 0.35));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(dir * size * 0.55, -size * 0.52, dir * size * 1.25, -size * 0.08);
    ctx.quadraticCurveTo(dir * size * 0.6, size * 0.48, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 叶脉
    ctx.strokeStyle = 'rgba(220, 252, 231, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(dir * size * 0.95, -size * 0.06);
    ctx.stroke();
    ctx.restore();
  }

  drawSmallBlossom(x, y, r) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#fef08a';
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 + this.time * 0.3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.65, y + Math.sin(a) * r * 0.65, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawRipeFruit(x, y, r) {
    const ctx = this.ctx;
    ctx.save();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
    g.addColorStop(0, '#fca5a5');
    g.addColorStop(0.45, '#ef4444');
    g.addColorStop(1, '#b91c1c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 绿色果蒂
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.moveTo(x - 4, y - r + 1);
    ctx.lineTo(x + 4, y - r + 1);
    ctx.lineTo(x, y - r - 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawChloroplastMicroscope(x, y, w, h, photo, leafX, leafY) {
    const ctx = this.ctx;

    // 叶片到微观窗的放大虚线连线
    ctx.save();
    ctx.strokeStyle = 'rgba(13, 148, 136, 0.55)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x, y + 72);
    ctx.moveTo(leafX, leafY);
    ctx.lineTo(x, y + h - 68);
    ctx.stroke();
    ctx.setLineDash([]);

    // 显微镜深翠绿面板外壳
    roundRectPath(ctx, x, y, w, h, 18);
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#042f2e');
    bg.addColorStop(1, '#064e3b');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 标题栏
    ctx.fillStyle = '#99f6e4';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🔬 叶绿体微观气泡窗', x + 12, y + 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = photo.ratePct >= 70 ? '#4ade80' : '#fcd34d';
    ctx.font = '900 12.5px sans-serif';
    ctx.fillText(`O₂ ${photo.o2BubblesPerSec.toFixed(1)} 泡/秒`, x + w - 12, y + 22);

    // 细胞质圆形视野
    const cx = x + w / 2;
    const cy = y + 132;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 84, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();

    // 光能波束自上而下射入叶绿体
    if (this.lab.lightPct > 5) {
      const alpha = clamp(this.lab.lightPct / 100, 0.15, 1);
      ctx.strokeStyle = `rgba(250, 204, 21, ${alpha * 0.85})`;
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        const rx = cx + i * 24;
        ctx.beginPath();
        for (let ry = cy - 82; ry <= cy - 22; ry += 6) {
          const wave = Math.sin(ry * 0.25 - this.time * 6 + i) * 4;
          if (ry === cy - 82) ctx.moveTo(rx + wave, ry);
          else ctx.lineTo(rx + wave, ry);
        }
        ctx.stroke();
      }
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('☀️ 光能', cx, cy - 64);
    }

    // 椭圆叶绿体本体 + 类囊体片层基粒
    const pulse = 1 + Math.sin(this.time * 4) * (photo.ratePct / 100) * 0.04;
    ctx.save();
    ctx.translate(cx, cy + 12);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.ellipse(0, 0, 58, 32, 0, 0, Math.PI * 2);
    const cg = ctx.createRadialGradient(-10, -8, 6, 0, 0, 58);
    cg.addColorStop(0, '#4ade80');
    cg.addColorStop(0.65, '#16a34a');
    cg.addColorStop(1, '#14532d');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 类囊体基粒堆叠
    ctx.fillStyle = '#15803d';
    for (let g = -2; g <= 2; g++) {
      for (let s = 0; s < 3; s++) {
        roundRectPath(ctx, g * 18 - 7, -10 + s * 7, 14, 5, 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#ecfdf5';
    ctx.font = '900 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('叶绿体工厂', 0, 24);
    ctx.restore();

    // 原料粒子流：H2O (左下) 与 CO2 (右下) 涌向叶绿体
    for (const p of this.microInputs) {
      const startX = p.kind === 'h2o' ? cx - 48 : cx + 48;
      const startY = cy + 54 + p.offset * 0.5;
      const px = lerp(startX, cx + (p.kind === 'h2o' ? -22 : 22), p.t);
      const py = lerp(startY, cy + 12, p.t);
      ctx.fillStyle = p.kind === 'h2o' ? '#38bdf8' : '#2dd4bf';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 产出的闪亮 O2 气泡上升（减弱动效模式也展示静态参考气泡）
    const activeMicroO2 = this.microO2.length > 0
      ? this.microO2
      : (photo.o2BubblesPerSec >= 1 ? [
        { x: cx - 22, y: cy - 26, r: 5 },
        { x: cx + 6, y: cy - 42, r: 6 },
        { x: cx + 26, y: cy - 18, r: 4.5 },
      ] : []);
    for (const b of activeMicroO2) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      if (b.r > 4.4) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('O₂', b.x, b.y + 3);
      }
    }
    ctx.restore();

    // 底部进料标签（绘制于圆形裁剪区外并置于视野下方安全区，彻底杜绝裁剪）
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('💧H₂O↗', cx - 50, cy + 59);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#5eead4';
    ctx.fillText('↖💨CO₂', cx + 50, cy + 59);

    // 底部实时仪表与温度钟形曲线小图
    const barX = x + 14;
    const barY = y + 230;
    const barW = w - 28;
    ctx.fillStyle = '#ccfbf1';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`光合速率 ${photo.ratePct}%`, barX, barY - 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`🍬 养分 ${photo.glucoseRate.toFixed(1)}`, barX + barW, barY - 4);

    roundRectPath(ctx, barX, barY + 2, barW, 10, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fill();
    if (photo.ratePct > 0) {
      roundRectPath(ctx, barX, barY + 2, Math.max(8, (barW * photo.ratePct) / 100), 10, 5);
      ctx.fillStyle = photo.ratePct >= 75 ? '#4ade80' : (photo.ratePct >= 35 ? '#fbbf24' : '#f87171');
      ctx.fill();
    }

    // 迷你温度曲线 + 当前温度圆点
    const curveY = y + 286;
    const curveW = 92;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let t = 0; t <= 50; t += 2) {
      const px = barX + (t / 50) * curveW;
      const py = curveY - tempBellCurve(t) * 26;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    const curTx = barX + (clamp(this.lab.tempC, 0, 50) / 50) * curveW;
    const curTy = curveY - tempBellCurve(this.lab.tempC) * 26;
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(curTx, curTy, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillStyle = photo.limitingFactor === 'none' ? '#86efac' : '#fca5a5';
    ctx.fillText(
      photo.limitingFactor === 'none' ? '✅ 全速光合运转' : `⚠️ ${LIMIT_LABELS[photo.limitingFactor]}`,
      barX + barW,
      curveY - 6,
    );
    ctx.restore();
  }

  // ==================== 场景三：向光生长实验室 ====================

  drawPhototropismScene() {
    const ctx = this.ctx;
    const info = computeStemBend(this.lab.lightSide);

    // 顶部可点击滑轨
    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(110, 26);
    ctx.lineTo(W - 110, 26);
    ctx.stroke();

    const slots = [
      { id: 'left', x: 140, label: '左窗' },
      { id: 'top', x: W / 2, label: '正上方' },
      { id: 'right', x: W - 140, label: '右窗' },
    ];
    for (const s of slots) {
      const isActive = this.lab.lightSide === s.id;
      ctx.beginPath();
      ctx.arc(s.x, 26, isActive ? 10 : 7, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#f59e0b' : '#cbd5e1';
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(s.label, s.x, 14);
      this.canvasHotspots.push({
        x: s.x - 42,
        y: 0,
        w: 84,
        h: 64,
        onClick: () => this.setLightSide(s.id),
      });
    }
    ctx.restore();

    this.drawSunLamp(this.anim.lampX, 34, 92, W / 2, 220);
    this.drawPlantAndRoots(W / 2, 326, 0.85, this.anim.stemBend, { ratePct: 86, growthStage: 3 }, 85);

    // 生长素背光侧原理解析标注
    roundRectPath(ctx, 24, 268, 212, 46, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`🌻 ${info.directionLabel}`, 36, 288);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    const auxinText = info.auxinSide === 'even'
      ? '两侧受光均匀，生长素分布相等'
      : `背光侧（${info.auxinSide === 'right' ? '右侧' : '左侧'}）生长素多、长得更快`;
    ctx.fillText(auxinText, 36, 305);
  }

  // ==================== 场景四：植物器官分工剖面观察 ====================

  drawOrgansScene() {
    const ctx = this.ctx;
    const cx = 240;
    const active = this.lab.activeOrgan;

    // 绘制完整健康植物（根茎叶花果实俱全）
    this.drawPlantAndRoots(cx, 326, 1.0, 0, { ratePct: 95, growthStage: 4 }, 90);

    // 4 个可点击器官热区高亮圈
    const spots = [
      { id: 'root', x: cx, y: 292, r: 34, label: '🌱 根' },
      { id: 'stem', x: cx, y: 205, r: 24, label: '🎋 茎' },
      { id: 'leaf', x: cx - 44, y: 158, r: 28, label: '🍃 叶' },
      { id: 'flower_fruit', x: cx + 32, y: 122, r: 32, label: '🍅 花与果实' },
    ];

    for (const sp of spots) {
      const isFocused = active === sp.id;
      const pulse = isFocused ? Math.sin(this.time * 5) * 4 : 0;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r + pulse, 0, Math.PI * 2);
      ctx.fillStyle = isFocused ? 'rgba(34, 197, 94, 0.22)' : 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isFocused ? '#16a34a' : '#0d9488';
      ctx.lineWidth = isFocused ? 3 : 1.8;
      ctx.setLineDash(isFocused ? [] : [4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      roundRectPath(ctx, sp.x - 36, sp.y - sp.r - 22, 72, 20, 10);
      ctx.fillStyle = isFocused ? '#15803d' : 'rgba(255, 255, 255, 0.92)';
      ctx.fill();
      ctx.fillStyle = isFocused ? '#ffffff' : '#0f172a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sp.label, sp.x, sp.y - sp.r - 8);
      ctx.restore();

      this.canvasHotspots.push({
        x: sp.x - sp.r,
        y: sp.y - sp.r,
        w: sp.r * 2,
        h: sp.r * 2,
        onClick: () => {
          sound.playClick();
          this.lab.activeOrgan = sp.id;
          if (!this.lab.inspectedOrgans.includes(sp.id)) this.lab.inspectedOrgans.push(sp.id);
          const org = PLANT_ORGANS[sp.id];
          this.setFeedback(`${org.emoji} ${org.name}：${org.roleDesc}`, 'normal');
          this.syncUI();
        },
      });
    }

    // 右侧器官百科观察卡
    const org = PLANT_ORGANS[active] || PLANT_ORGANS.root;
    roundRectPath(ctx, 376, 46, 240, 244, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '44px sans-serif';
    ctx.fillText(org.emoji, 496, 108);

    ctx.fillStyle = '#14532d';
    ctx.font = '900 18px sans-serif';
    ctx.fillText(`器官聚焦：${org.name}`, 496, 142);

    ctx.fillStyle = '#0d9488';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(org.roleTitle, 496, 168);

    // 多行换行说明
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12.5px sans-serif';
    const text = org.roleDesc;
    const lineLen = 14;
    for (let i = 0; i < text.length; i += lineLen) {
      ctx.fillText(text.slice(i, i + lineLen), 496, 198 + (i / lineLen) * 20);
    }

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('👆 点击画布上其他圆圈切换观察', 496, 272);
  }

  // ==================== 场景五：小蜜蜂授粉开花结果 ====================

  drawPollinationScene() {
    const ctx = this.ctx;

    // 绿色花枝
    ctx.save();
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(80, 336);
    ctx.quadraticCurveTo(280, 290, 560, 270);
    ctx.stroke();

    // 叶片装饰
    this.drawLeaf(170, 312, -1, 34, -0.3, '#16a34a');
    this.drawLeaf(440, 280, 1, 34, 0.2, '#16a34a');
    ctx.restore();

    // 中央放大花朵剖面（清晰展示雄蕊花药与雌蕊柱头+子房）
    const fx = 320;
    const fy = 198;

    // 5 片粉色大花瓣
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const px = fx + Math.cos(a) * 62;
      const py = fy + Math.sin(a) * 48;
      ctx.beginPath();
      ctx.ellipse(px, py, 38, 28, a, 0, Math.PI * 2);
      ctx.fillStyle = '#fce7f3';
      ctx.fill();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 绿色花托与子房
    ctx.beginPath();
    ctx.arc(fx, fy + 28, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 雄蕊（左右金黄色花药，点击可采花粉）
    const stamens = [
      { x: 248, y: 170 },
      { x: 392, y: 170 },
    ];
    for (const st of stamens) {
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fx + (st.x < fx ? -14 : 14), fy + 16);
      ctx.quadraticCurveTo(st.x, fy, st.x, st.y);
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.ellipse(st.x, st.y, 16, 10, st.x < fx ? -0.3 : 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 花粉金粒点缀
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(st.x - 4, st.y - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(st.x + 5, st.y + 1, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 雄蕊点击热区与标注
    roundRectPath(ctx, 186, 124, 96, 24, 12);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌼 雄蕊（花粉）', 234, 140);
    this.canvasHotspots.push({
      x: 205,
      y: 122,
      w: 84,
      h: 74,
      onClick: () => this.flyBeeToStamen(),
    });

    // 中央雌蕊（柱头 + 花柱，点击送花粉）
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 18);
    ctx.lineTo(fx, 154);
    ctx.stroke();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(fx, 152, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = 2;
    ctx.stroke();

    roundRectPath(ctx, 270, 96, 100, 24, 12);
    ctx.fillStyle = '#ffe4e6';
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#9f1239';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌺 雌蕊（柱头）', fx, 112);
    this.canvasHotspots.push({
      x: fx - 38,
      y: 96,
      w: 76,
      h: 82,
      onClick: () => this.flyBeeToPistil(),
    });
    ctx.restore();

    // 右侧枝头果实发育展示栏（3 颗果实随授粉进度膨大变红！）
    roundRectPath(ctx, 464, 34, 154, 114, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#991b1b';
    ctx.font = '900 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🍅 授粉果实 (${this.lab.pollinatedCount}/3)`, 541, 58);

    for (let i = 0; i < 3; i++) {
      const gx = 496 + i * 45;
      const gy = 104;
      const sc = this.anim.fruitScales[i];
      if (sc > 0.08) {
        this.drawRipeFruit(gx, gy, 15 * sc);
      } else {
        ctx.beginPath();
        ctx.arc(gx, gy, 12, 0, Math.PI * 2);
        ctx.strokeStyle = '#cbd5e1';
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px sans-serif';
        ctx.fillText('🌼', gx, gy + 5);
      }
    }

    // 绘制花粉粒子
    for (const p of this.pollenParticles) {
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 绘制小蜜蜂
    this.drawBee(this.anim.beeX, this.anim.beeY + Math.sin(this.time * 9) * (this.reducedMotion ? 0 : 4), this.lab.hasPollen);
  }

  drawBee(x, y, hasPollen) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);

    // 振动小翅膀
    const wingY = -11 - Math.abs(Math.sin(this.time * 28)) * 5;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.beginPath();
    ctx.ellipse(-4, wingY, 10, 6, -0.35, 0, Math.PI * 2);
    ctx.ellipse(6, wingY, 9, 5.5, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 蜜蜂身体
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 黑色条纹
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-6, -10, 4, 20);
    ctx.fillRect(2, -10, 4, 20);

    // 眼睛
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(11, -3, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 携带金闪闪花粉球！
    if (hasPollen) {
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-2, 11, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 场景六：四种种子旅行大冒险 ====================

  drawDispersalScene() {
    const ctx = this.ctx;
    const seedId = this.lab.activeSeed || 'dandelion';
    const seed = SEED_DISPERSAL[seedId] || SEED_DISPERSAL.dandelion;
    const anim = this.anim.dispersal;
    const prog = anim && anim.seedId === seedId ? anim.progress : 0;
    const isCorrectAnim = Boolean(anim && anim.seedId === seedId && anim.correct);

    // 生态自然场景背景（按植物类型自适应）
    const sky = ctx.createLinearGradient(0, 0, 0, 290);
    sky.addColorStop(0, '#bae6fd');
    sky.addColorStop(1, '#f0fdf4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    if (seedId === 'coconut') {
      // 碧蓝海面 + 远方热带小岛
      const sea = ctx.createLinearGradient(0, 245, 0, H);
      sea.addColorStop(0, '#38bdf8');
      sea.addColorStop(1, '#0369a1');
      ctx.fillStyle = sea;
      ctx.fillRect(0, 248, W, H - 248);

      // 左侧棕榈沙滩与右侧目标新岛
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(82, 310, 88, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(560, 315, 76, Math.PI, 0);
      ctx.fill();

      // 海浪纹理
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const wy = 266 + i * 24;
        ctx.beginPath();
        for (let x = 140; x < 500; x += 18) {
          const y = wy + Math.sin(x * 0.05 + this.time * 3 + i) * 3;
          if (x === 140) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {
      // 阳光绿草地与远山
      ctx.fillStyle = '#bbf7d0';
      ctx.beginPath();
      ctx.ellipse(180, 300, 240, 68, 0, Math.PI, 0);
      ctx.ellipse(490, 308, 220, 62, 0, Math.PI, 0);
      ctx.fill();

      const grass = ctx.createLinearGradient(0, 286, 0, H);
      grass.addColorStop(0, '#4ade80');
      grass.addColorStop(1, '#15803d');
      ctx.fillStyle = grass;
      ctx.fillRect(0, 286, W, H - 286);
    }

    // 顶部植物旅行卡片
    roundRectPath(ctx, 90, 14, 460, 42, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14532d';
    ctx.font = '900 14px sans-serif';
    ctx.fillText(`${seed.emoji} ${seed.name} · 特征：${seed.trait}`, W / 2, 40);

    // 左侧母株与动画种子轨迹
    const startX = 110;
    const endX = 536;

    if (seedId === 'dandelion') {
      // 蒲公英花茎与白色绒球
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(startX, 304);
      ctx.lineTo(startX, 196);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(startX, 186, 22, 0, Math.PI * 2);
      ctx.fill();

      if (isCorrectAnim) {
        // 风力线条 + 5 朵飘扬降落伞种子
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.45)';
        ctx.lineWidth = 2;
        for (let w = 0; w < 3; w++) {
          ctx.beginPath();
          ctx.moveTo(140, 130 + w * 40);
          ctx.bezierCurveTo(270, 100 + w * 40, 390, 160 + w * 40, 540, 125 + w * 40);
          ctx.stroke();
        }
        for (let i = 0; i < 5; i++) {
          const p = clamp((prog - i * 0.08) / 0.68, 0, 1);
          const sx = lerp(startX + 12, endX - i * 24, p);
          const sy = lerp(180, 286, p * p) - Math.sin(p * Math.PI) * (72 + i * 12);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, sy - 14);
          ctx.moveTo(sx - 9, sy - 16);
          ctx.quadraticCurveTo(sx, sy - 24, sx + 9, sy - 16);
          ctx.stroke();
          ctx.fillStyle = '#92400e';
          ctx.beginPath();
          ctx.ellipse(sx, sy + 2, 3, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (seedId === 'coconut') {
      // 椰子树干
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(64, 272);
      ctx.quadraticCurveTo(88, 185, 118, 128);
      ctx.stroke();
      this.drawLeaf(118, 128, -1, 44, -0.2, '#16a34a');
      this.drawLeaf(118, 128, 1, 44, 0.3, '#16a34a');

      const cocoX = isCorrectAnim ? lerp(130, 520, prog) : 130 + (anim && !anim.correct ? Math.sin(prog * 20) * 6 : 0);
      const cocoY = isCorrectAnim ? 256 + Math.sin(prog * 14) * 7 : 254;
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.arc(cocoX, cocoY, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('🥥', cocoX, cocoY + 5);
    } else if (seedId === 'cocklebur') {
      // 苍耳灌木
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(startX, 260, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '24px sans-serif';
      ctx.fillText('🌿', startX, 268);

      // 可爱小狗带着苍耳种子奔跑
      const dogX = isCorrectAnim ? lerp(150, 520, prog) : 200;
      const dogY = 264 - (isCorrectAnim ? Math.abs(Math.sin(prog * 14)) * 12 : 0);
      ctx.font = '44px sans-serif';
      ctx.fillText('🐕', dogX, dogY + 12);
      if (isCorrectAnim) {
        ctx.fillStyle = '#65a30d';
        ctx.beginPath();
        ctx.arc(dogX + 6, dogY - 12, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#14532d';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('挂住毛发搭顺风车！', dogX, dogY - 28);
      }
    } else if (seedId === 'balsam') {
      // 凤仙花/豌豆弹射果荚
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(startX, 304);
      ctx.lineTo(startX, 200);
      ctx.stroke();
      ctx.fillStyle = '#84cc16';
      ctx.beginPath();
      ctx.ellipse(startX + 12, 206, 22, 10, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3f6212';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (isCorrectAnim) {
        // 果荚爆裂弹射 5 颗种子抛物线！
        for (let i = 0; i < 5; i++) {
          const p = clamp(prog * 1.15, 0, 1);
          const dist = 160 + i * 72;
          const sx = startX + 20 + dist * p;
          const sy = 204 - Math.sin(p * Math.PI) * (95 + (i % 3) * 26) + p * 86;
          ctx.fillStyle = '#713f12';
          ctx.beginPath();
          ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (prog < 0.35) {
          ctx.fillStyle = '#ea580c';
          ctx.font = '900 18px sans-serif';
          ctx.fillText('💥 啪！弹射出发！', startX + 80, 168);
        }
      }
    }

    // 不匹配方式的温和动效提示
    if (anim && anim.seedId === seedId && !anim.correct) {
      const wobble = Math.sin(prog * Math.PI * 6) * 7;
      roundRectPath(ctx, W / 2 - 170 + wobble, 118, 340, 34, 14);
      ctx.fillStyle = 'rgba(254, 242, 242, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🤔 ${DISPERSAL_METHODS[anim.methodId].name}带不动它哦，换一种试试！`, W / 2 + wobble, 140);
    }

    // 终点生根发芽小苗庆祝！
    if (isCorrectAnim && prog > 0.85) {
      ctx.font = '28px sans-serif';
      ctx.fillText('🌱', endX, 286);
      roundRectPath(ctx, endX - 66, 224, 132, 26, 12);
      ctx.fillStyle = '#dcfce7';
      ctx.fill();
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#15803d';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('✨ 新家园发芽啦！', endX, 241);
    }
  }
}

if (typeof document !== 'undefined') {
  new PlantGreenhouseGame();
}
