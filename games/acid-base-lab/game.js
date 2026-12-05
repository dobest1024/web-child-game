// 神奇变色化学屋 (acid-base-lab) - 实时 Canvas 化学实验台、动画渲染与交互控制
import {
  PH_CLASS_INFO,
  SOLUTIONS,
  INDICATORS,
  REAGENTS,
  PH_SPECTRUM,
  normalizePH,
  classifyPH,
  getIndicatorColor,
  mixSolutionPH,
  computeCO2Reaction,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:acid-base-lab';
const W = 680;
const H = 400;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function cloneState(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function hexToRgb(hex) {
  const clean = String(hex || '#e2e8f0').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0');
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

function lerpHex(hexA, hexB, t) {
  const k = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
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

class AcidBaseLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.sandboxBench = 'ph';
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 当前实验核心状态（与 engine.js 契约一致）
    this.lab = {};

    // 视觉动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    this.dropper = {
      x: 340,
      targetX: 340,
      squeeze: 0,
      drops: [], // { x, y, targetY, color, onHit }
    };
    this.swirls = []; // { x, y, r, maxR, color, alpha }
    this.bubbles = []; // { x, y, r, vy, alpha }
    this.smokes = []; // { x, y, vx, vy, r, alpha }
    this.tubeColorMix = {}; // tubeId -> { fromHex, toHex, t }
    this.beakerDisplayHex = '#dbeafe';
    this.beakerTargetHex = '#dbeafe';
    this.beakerColorT = 1;
    this.litmusDip = { tubeId: null, progress: 0, targetHex: '#8b5cf6' };
    this.tubeHitboxes = [];

    // CO2 动效状态
    this.animBalloonRatio = 0;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.co2FizzTimer = 0;

    this.bindDOM();
    this.setupHiDPICanvas();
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

    this.elStageTip = document.getElementById('stage-tip');
    this.elColorBadge = document.getElementById('color-badge');
    this.elPhBadge = document.getElementById('ph-badge');
    this.elCo2Badge = document.getElementById('co2-badge');

    this.elPanelTitle = document.getElementById('panel-title');

    this.elCtrlSandboxSol = document.getElementById('ctrl-sandbox-solutions');
    this.elSandboxSolVal = document.getElementById('sandbox-sol-val');
    this.elSandboxSolGrid = document.getElementById('sandbox-sol-grid');

    this.elCtrlIndicators = document.getElementById('ctrl-indicators');
    this.elIndicatorVal = document.getElementById('indicator-val');
    this.elIndicatorBtns = document.getElementById('indicator-buttons');
    this.elIndicatorDesc = document.getElementById('indicator-desc');

    this.elCtrlTubes = document.getElementById('ctrl-tubes');
    this.elTubeProgress = document.getElementById('tube-progress');
    this.elTubeBtns = document.getElementById('tube-buttons');
    this.elDripBtn = document.getElementById('drip-indicator-btn');

    this.elCtrlReagents = document.getElementById('ctrl-reagents');
    this.elDropCountVal = document.getElementById('drop-count-val');
    this.elReagentBtns = document.getElementById('reagent-buttons');

    this.elCtrlClassify = document.getElementById('ctrl-classify');
    this.elClassifyRows = document.getElementById('classify-rows');

    this.elCtrlCo2 = document.getElementById('ctrl-co2');
    this.elCo2ApparatusRow = document.getElementById('co2-apparatus-row');
    this.elSodaSlider = document.getElementById('soda-slider');
    this.elSodaVal = document.getElementById('soda-val');
    this.elSodaDec = document.getElementById('soda-dec');
    this.elSodaInc = document.getElementById('soda-inc');
    this.elVinegarSlider = document.getElementById('vinegar-slider');
    this.elVinegarVal = document.getElementById('vinegar-val');
    this.elVinegarDec = document.getElementById('vinegar-dec');
    this.elVinegarInc = document.getElementById('vinegar-inc');
    this.elReactBtn = document.getElementById('react-btn');
    this.elPourBtn = document.getElementById('pour-btn');
    this.elCo2TrialLog = document.getElementById('co2-trial-log');
    this.elTrialSinglePill = document.getElementById('trial-single-pill');
    this.elTrialBothPill = document.getElementById('trial-both-pill');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
    this.elNextBtn = document.getElementById('next-btn');
  }

  setupHiDPICanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
      if (this.isSandbox) {
        sound.speak('sandbox', SANDBOX_MODE.subtitle);
      } else {
        const lv = LEVELS[this.levelIdx];
        sound.speak('', `${lv.title}。${lv.question}`);
      }
    });

    this.elDripBtn.addEventListener('click', () => {
      this.triggerIndicatorDrip();
    });

    // CO2 滑块与步进
    const updateSoda = (val) => {
      const maxSpoons = this.isSandbox ? 6 : 5;
      this.lab.bakingSodaSpoons = clamp(Math.round(Number(val) || 0), 0, maxSpoons);
      this.invalidateCO2Trigger();
      sound.playClick();
      this.syncUI();
    };

    const updateVinegar = (val) => {
      const maxMl = this.isSandbox ? 120 : 100;
      const snapped = Math.round((Number(val) || 0) / 10) * 10;
      this.lab.vinegarMl = clamp(snapped, 0, maxMl);
      this.invalidateCO2Trigger();
      sound.playClick();
      this.syncUI();
    };

    this.elSodaSlider.addEventListener('input', (e) => updateSoda(e.target.value));
    this.elSodaDec.addEventListener('click', () => updateSoda((this.lab.bakingSodaSpoons || 0) - 1));
    this.elSodaInc.addEventListener('click', () => updateSoda((this.lab.bakingSodaSpoons || 0) + 1));

    this.elVinegarSlider.addEventListener('input', (e) => updateVinegar(e.target.value));
    this.elVinegarDec.addEventListener('click', () => updateVinegar((this.lab.vinegarMl || 0) - 10));
    this.elVinegarInc.addEventListener('click', () => updateVinegar((this.lab.vinegarMl || 0) + 10));

    this.elReactBtn.addEventListener('click', () => this.triggerCO2Reaction());
    this.elPourBtn.addEventListener('click', () => this.triggerCO2Pour());

    this.elCo2ApparatusRow.querySelectorAll('[data-apparatus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextApp = btn.dataset.apparatus;
        if (!nextApp || this.lab.apparatus === nextApp) return;
        this.lab.apparatus = nextApp;
        this.lab.poured = false;
        this.pourProgress = 0;
        this.lowExtinguishedPlayed = false;
        this.highExtinguishedPlayed = false;
        this.smokes = [];
        sound.playClick();
        this.syncUI();
      });
    });

    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => this.handleReset());
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.enterSandbox('ph');
      }
    });

    // Canvas 直接点击交互（点试管选管/滴加、点烧杯/锥形瓶触发）
    this.canvas.addEventListener('pointerdown', (e) => this.handleCanvasPointer(e));

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.handleKeydown(e));
  }

  handleCanvasPointer(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;

    const scene = this.getActiveScene();
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      for (const box of this.tubeHitboxes) {
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
          if (this.lab.activeTube === box.tubeId) {
            this.triggerIndicatorDrip();
          } else {
            this.selectTube(box.tubeId);
          }
          return;
        }
      }
      return;
    }

    if (scene === 'beaker' || scene === 'soil' || scene === 'sandbox-ph') {
      // 点击烧杯中心触发首选滴液
      if (x >= 200 && x <= 480 && y >= 110 && y <= 355) {
        const reagents = this.getAvailableReagents();
        if (reagents.length > 0) {
          this.dripReagent(reagents[0]);
        }
      }
      return;
    }

    if (scene === 'control' || scene === 'balloon' || scene === 'candles') {
      // 点击左侧锥形瓶触发反应；点击右侧阶梯烧杯触发倾倒
      if (scene === 'candles' && x >= 340 && this.lab.reactTriggered) {
        this.triggerCO2Pour();
      } else if (x <= 360) {
        this.triggerCO2Reaction();
      }
    }
  }

  handleKeydown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Enter' && !this.isSandbox) {
        e.preventDefault();
        this.handleSubmit();
      }
      return;
    }

    const scene = this.getActiveScene();
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1;
      if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes) && this.lab.tubes[idx]) {
        e.preventDefault();
        this.selectTube(this.lab.tubes[idx]);
      } else if (this.isSandbox && this.sandboxBench === 'ph') {
        const inds = ['cabbage', 'litmus', 'phenolphthalein'];
        if (inds[idx]) {
          e.preventDefault();
          this.selectIndicator(inds[idx]);
        }
      }
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes)) {
        e.preventDefault();
        const cur = this.lab.tubes.indexOf(this.lab.activeTube);
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const next = (cur + dir + this.lab.tubes.length) % this.lab.tubes.length;
        this.selectTube(this.lab.tubes[next]);
      } else if (this.lab.mode === 'co2') {
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const maxS = this.isSandbox ? 6 : 5;
        this.lab.bakingSodaSpoons = clamp((this.lab.bakingSodaSpoons || 0) + delta, 0, maxS);
        this.invalidateCO2Trigger();
        sound.playClick();
        this.syncUI();
      }
      return;
    }

    if (e.key === ' ' || e.key.toLowerCase() === 'd') {
      if (this.lab.mode === 'indicator') {
        e.preventDefault();
        this.triggerIndicatorDrip();
      } else if (this.lab.mode === 'neutralize') {
        e.preventDefault();
        const reagents = this.getAvailableReagents();
        if (reagents[0]) this.dripReagent(reagents[0]);
      } else if (this.lab.mode === 'co2') {
        e.preventDefault();
        this.triggerCO2Reaction();
      }
      return;
    }

    if (e.key === 'Enter' && !this.isSandbox) {
      e.preventDefault();
      if (this.solved) {
        if (this.levelIdx < LEVELS.length - 1) this.loadLevel(this.levelIdx + 1);
      } else {
        this.handleSubmit();
      }
      return;
    }

    if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      this.handleReset();
      return;
    }

    if (e.key.toLowerCase() === 'h' && !this.isSandbox) {
      e.preventDefault();
      this.handleHint();
    }
  }

  getCurrentLevel() {
    return this.isSandbox ? null : LEVELS[this.levelIdx];
  }

  getActiveScene() {
    if (this.isSandbox) {
      return this.sandboxBench === 'ph' ? 'sandbox-ph' : (this.lab.apparatus || 'balloon');
    }
    return LEVELS[this.levelIdx].scene;
  }

  isMysteryHidden() {
    if (this.isSandbox || this.solved) return false;
    const lv = LEVELS[this.levelIdx];
    return lv.scene === 'mystery' || lv.scene === 'crossCheck';
  }

  getAvailableReagents() {
    if (this.isSandbox) {
      return SANDBOX_MODE.benches[0].reagents;
    }
    return LEVELS[this.levelIdx].availableReagents || [];
  }

  // ==================== 关卡与自由实验台加载 ====================

  loadLevel(index) {
    this.isSandbox = false;
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const lv = LEVELS[this.levelIdx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = cloneState(lv.initialState);

    this.resetAnimationsForCurrentMode();
    this.renderNavigation();
    this.buildDynamicControls();
    this.syncUI();

    this.elScienceCard.hidden = true;
    this.setFeedback('先动手操作化学实验，观察真实变色或气体现象，再点击“验证实验结果”！', '');
    sound.stopVoice();
  }

  enterSandbox(benchId = 'ph') {
    this.isSandbox = true;
    this.sandboxBench = benchId === 'co2' ? 'co2' : 'ph';
    this.solved = false;

    if (this.sandboxBench === 'ph') {
      const def = SANDBOX_MODE.benches[0].defaultState;
      this.lab = {
        mode: 'neutralize',
        ...cloneState(def),
      };
    } else {
      const def = SANDBOX_MODE.benches[1].defaultState;
      this.lab = {
        mode: 'co2',
        ...cloneState(def),
        observed: {},
      };
    }

    this.resetAnimationsForCurrentMode();
    this.renderNavigation();
    this.buildDynamicControls();
    this.syncUI();
    this.updateSandboxDiscoveryCard();
    this.setFeedback(
      this.sandboxBench === 'ph'
        ? '自由实验台已就绪！挑选任意液体、切换三大指示剂，随意滴加酸液和碱液观察彩虹 pH 变色！'
        : '自由二氧化碳实验台已就绪！自由搭配小苏打和白醋用量，切换吹气球或阶梯蜡烛尽情探索！',
      'ok',
    );
  }

  resetAnimationsForCurrentMode() {
    this.dropper.drops = [];
    this.dropper.squeeze = 0;
    this.swirls = [];
    this.bubbles = [];
    this.smokes = [];
    this.tubeColorMix = {};
    this.litmusDip = { tubeId: null, progress: 0, targetHex: '#8b5cf6' };
    this.animBalloonRatio = 0;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.co2FizzTimer = 0;

    if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes)) {
      const positions = this.getTubeCenters(this.lab.tubes.length);
      const activeIdx = Math.max(0, this.lab.tubes.indexOf(this.lab.activeTube));
      this.dropper.x = positions[activeIdx] || 340;
      this.dropper.targetX = this.dropper.x;
      for (const tid of this.lab.tubes) {
        const baseHex = SOLUTIONS[tid]?.baseHex || '#e2e8f0';
        this.tubeColorMix[tid] = { fromHex: baseHex, toHex: baseHex, t: 1 };
      }
    } else if (this.lab.mode === 'neutralize') {
      this.dropper.x = 340;
      this.dropper.targetX = 340;
      const colorInfo = getIndicatorColor(this.lab.indicator || 'cabbage', this.lab.ph);
      this.beakerDisplayHex = colorInfo.hex;
      this.beakerTargetHex = colorInfo.hex;
      this.beakerColorT = 1;
    }
  }

  // ==================== 导航与动态控件构建 ====================

  renderNavigation() {
    const totalStars = Object.values(this.progress).reduce((s, n) => s + n, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    const curChapter = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.isSandbox && curChapter === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}章 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0);
      });
      this.elChapterStrip.appendChild(btn);
    }

    // 自由实验台沙盒页签
    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.id = 'sandbox-tab-btn';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = `${SANDBOX_MODE.icon} ${SANDBOX_MODE.title}`;
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(this.sandboxBench);
    });
    this.elChapterStrip.appendChild(sbBtn);

    // 二级条：关卡选择或沙盒实验台选择
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const bench of SANDBOX_MODE.benches) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${this.sandboxBench === bench.id ? ' active' : ''}`;
        pill.dataset.bench = bench.id;
        pill.innerHTML = `<span class="lv-num">${bench.icon} ${bench.name}</span><span class="lv-stars">无限自由探索</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.enterSandbox(bench.id);
        });
        this.elLevelStrip.appendChild(pill);
      }
    } else {
      const chLevels = LEVELS.filter((lv) => lv.chapter === curChapter);
      for (const lv of chLevels) {
        const idx = LEVELS.findIndex((item) => item.id === lv.id);
        const stars = this.progress[lv.id] || 0;
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
        pill.dataset.levelId = String(lv.id);
        pill.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title}</span><span class="lv-stars">${starStr}</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(idx);
        });
        this.elLevelStrip.appendChild(pill);
      }
    }
  }

  buildDynamicControls() {
    const lv = this.getCurrentLevel();

    // 默认隐藏所有可选控件组
    this.elCtrlSandboxSol.hidden = true;
    this.elCtrlIndicators.hidden = true;
    this.elCtrlTubes.hidden = true;
    this.elCtrlReagents.hidden = true;
    this.elCtrlClassify.hidden = true;
    this.elCtrlCo2.hidden = true;
    this.elCtrlChoice.hidden = true;

    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elPanelTitle.textContent = this.isSandbox ? '🧪 自由实验控制台' : '🎛️ 化学实验操作台';

    if (this.isSandbox) {
      this.elQuestion.textContent = SANDBOX_MODE.subtitle;
      this.elLevelTag.textContent = '自由实验台';
      this.elLevelTag.classList.add('sandbox');

      if (this.sandboxBench === 'ph') {
        this.elCtrlSandboxSol.hidden = false;
        this.elCtrlIndicators.hidden = false;
        this.elCtrlReagents.hidden = false;
        this.buildSandboxSolutionGrid();
        this.buildIndicatorButtons(SANDBOX_MODE.benches[0].indicators);
        this.buildReagentButtons(SANDBOX_MODE.benches[0].reagents);
      } else {
        this.elCtrlCo2.hidden = false;
        this.elCo2ApparatusRow.hidden = false;
        this.elCo2TrialLog.hidden = true;
        this.elSodaSlider.max = '6';
        this.elVinegarSlider.max = '120';
      }
      return;
    }

    // 闯关模式
    this.elQuestion.textContent = lv.question;
    this.elLevelTag.textContent = `第 ${lv.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.remove('sandbox');

    const controls = lv.controls || [];

    if (controls.includes('indicators') && Array.isArray(lv.availableIndicators)) {
      this.elCtrlIndicators.hidden = false;
      this.buildIndicatorButtons(lv.availableIndicators);
    }

    if (controls.includes('tubes')) {
      this.elCtrlTubes.hidden = false;
      this.buildTubeButtons();
    }

    if (controls.includes('reagents') && Array.isArray(lv.availableReagents)) {
      this.elCtrlReagents.hidden = false;
      this.buildReagentButtons(lv.availableReagents);
    }

    if (controls.includes('classify') && Array.isArray(lv.classifyTargets)) {
      this.elCtrlClassify.hidden = false;
      this.buildClassifyRows(lv.classifyTargets);
    }

    if (lv.mode === 'co2') {
      this.elCtrlCo2.hidden = false;
      this.elCo2ApparatusRow.hidden = true;
      this.elPourBtn.hidden = !controls.includes('pour');
      this.elCo2TrialLog.hidden = lv.scene !== 'control';
      this.elSodaSlider.max = '5';
      this.elVinegarSlider.max = '100';
    }

    if (controls.includes('choice') && Array.isArray(lv.choices)) {
      this.elCtrlChoice.hidden = false;
      this.buildChoiceButtons(lv.choices);
    }
  }

  buildSandboxSolutionGrid() {
    this.elSandboxSolGrid.innerHTML = '';
    for (const solId of SANDBOX_MODE.benches[0].solutions) {
      const sol = SOLUTIONS[solId];
      if (!sol) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sol-btn';
      btn.dataset.solution = solId;
      btn.textContent = `${sol.icon} ${sol.shortName}`;
      btn.addEventListener('click', () => {
        sound.playGlassClink();
        this.lab.solutionId = solId;
        this.lab.ph = sol.ph;
        this.lab.dropsAdded = { vinegar: 0, lemon: 0, bakingSoda: 0, limewater: 0, water: 0 };
        this.morphBeakerColor();
        this.spawnSwirl(340, 235, getIndicatorColor(this.lab.indicator, this.lab.ph).hex);
        this.syncUI();
        this.updateSandboxDiscoveryCard();
      });
      this.elSandboxSolGrid.appendChild(btn);
    }
  }

  buildIndicatorButtons(indicatorIds) {
    this.elIndicatorBtns.innerHTML = '';
    this.elIndicatorBtns.className = `seg-group ${indicatorIds.length === 2 ? 'two' : 'three'}`;
    for (const id of indicatorIds) {
      const ind = INDICATORS[id];
      if (!ind) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.indicator = id;
      btn.textContent = `${ind.icon} ${ind.shortName}`;
      btn.addEventListener('click', () => this.selectIndicator(id));
      this.elIndicatorBtns.appendChild(btn);
    }
  }

  buildTubeButtons() {
    this.elTubeBtns.innerHTML = '';
    const tubes = this.lab.tubes || [];
    this.elTubeBtns.className = `seg-group ${tubes.length === 2 ? 'two' : 'three'}`;
    for (const tid of tubes) {
      const sol = SOLUTIONS[tid];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.tube = tid;
      btn.textContent = `${sol?.icon || '🧪'} ${sol?.shortName || tid}`;
      btn.addEventListener('click', () => this.selectTube(tid));
      this.elTubeBtns.appendChild(btn);
    }
  }

  buildReagentButtons(reagentIds) {
    this.elReagentBtns.innerHTML = '';
    for (const id of reagentIds) {
      const r = REAGENTS[id];
      if (!r) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `reagent-btn ${r.type}`;
      btn.dataset.reagent = id;
      const typeLabel = r.type === 'base' ? '碱性滴液 ↑pH' : (r.type === 'acid' ? '酸性滴液 ↓pH' : '中性稀释');
      btn.innerHTML = `<span>${r.icon} +1 滴${r.name}</span><span class="reagent-sub">${typeLabel} · <b data-count="${id}">0</b> 滴</span>`;
      btn.addEventListener('click', () => this.dripReagent(id));
      this.elReagentBtns.appendChild(btn);
    }
  }

  buildClassifyRows(targets) {
    this.elClassifyRows.innerHTML = '';
    const opts = [
      { id: 'acid', label: '🍋 酸性' },
      { id: 'neutral', label: '💧 中性' },
      { id: 'base', label: '🧼 碱性' },
    ];
    for (const tid of targets) {
      const row = document.createElement('div');
      row.className = 'classify-row';
      const name = document.createElement('span');
      name.className = 'classify-name';
      name.textContent = `${SOLUTIONS[tid]?.name || tid}：`;
      const btnWrap = document.createElement('div');
      btnWrap.className = 'classify-btns';
      for (const opt of opts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `cls-btn ${opt.id}`;
        b.dataset.target = tid;
        b.dataset.cls = opt.id;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          sound.playClick();
          if (!this.lab.guesses) this.lab.guesses = {};
          this.lab.guesses[tid] = opt.id;
          this.syncUI();
        });
        btnWrap.appendChild(b);
      }
      row.appendChild(name);
      row.appendChild(btnWrap);
      this.elClassifyRows.appendChild(row);
    }
  }

  buildChoiceButtons(choices) {
    this.elChoiceList.innerHTML = '';
    for (const ch of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn';
      btn.dataset.choice = ch.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.lab.selectedChoice = ch.id;
        this.syncUI();
      });
      this.elChoiceList.appendChild(btn);
    }
  }

  // ==================== 实验动作处理 ====================

  selectTube(tubeId) {
    if (!this.lab.tubes || !this.lab.tubes.includes(tubeId)) return;
    this.lab.activeTube = tubeId;
    const idx = this.lab.tubes.indexOf(tubeId);
    const centers = this.getTubeCenters(this.lab.tubes.length);
    this.dropper.targetX = centers[idx] || 340;
    sound.playGlassClink();
    this.syncUI();
  }

  selectIndicator(indicatorId) {
    if (!INDICATORS[indicatorId]) return;
    this.lab.indicator = indicatorId;
    sound.playClick();
    if (this.lab.mode === 'neutralize') {
      this.morphBeakerColor();
    } else if (this.lab.mode === 'indicator' && Array.isArray(this.lab.tubes) && indicatorId !== 'litmus') {
      for (const tid of this.lab.tubes) {
        const sol = SOLUTIONS[tid];
        const used = this.lab.tested?.[tid] || [];
        const targetHex = used.includes(indicatorId) && sol
          ? getIndicatorColor(indicatorId, sol.ph).hex
          : (sol?.baseHex || '#e2e8f0');
        const prev = this.getDisplayedTubeHex(tid);
        this.tubeColorMix[tid] = { fromHex: prev, toHex: targetHex, t: this.reducedMotion ? 1 : 0 };
      }
    }
    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  triggerIndicatorDrip() {
    if (this.lab.mode !== 'indicator') return;
    const tid = this.lab.activeTube;
    const indId = this.lab.indicator || 'cabbage';
    const sol = SOLUTIONS[tid];
    if (!sol) return;

    const idx = this.lab.tubes.indexOf(tid);
    const centers = this.getTubeCenters(this.lab.tubes.length);
    const tubeX = centers[idx] || 340;
    this.dropper.targetX = tubeX;
    this.dropper.x = tubeX;
    this.dropper.squeeze = 1;

    const resultColor = getIndicatorColor(indId, sol.ph);

    // 立即记录已检验状态（保证测试与点击提交同步可靠）
    if (!this.lab.tested) this.lab.tested = {};
    if (!Array.isArray(this.lab.tested[tid])) this.lab.tested[tid] = [];
    if (!this.lab.tested[tid].includes(indId)) {
      this.lab.tested[tid].push(indId);
    }

    if (indId === 'litmus') {
      sound.playDrip();
      this.litmusDip = { tubeId: tid, progress: 0.01, targetHex: resultColor.hex };
      this.spawnSwirl(tubeX, 240, resultColor.hex);
    } else {
      sound.playDrip();
      const prevHex = this.getDisplayedTubeHex(tid);
      const dropHex = INDICATORS[indId]?.dropHex || '#7e22ce';
      if (this.reducedMotion) {
        this.tubeColorMix[tid] = { fromHex: resultColor.hex, toHex: resultColor.hex, t: 1 };
      } else {
        this.dropper.drops.push({
          x: tubeX,
          y: 128,
          targetY: 215,
          color: dropHex,
          onHit: () => {
            this.tubeColorMix[tid] = { fromHex: prevHex, toHex: resultColor.hex, t: 0 };
            this.spawnSwirl(tubeX, 232, resultColor.hex);
          },
        });
      }
    }

    const indName = INDICATORS[indId]?.name || indId;
    const msg = `${sol.name} 遇到 ${indName} 呈现出【${resultColor.colorName}】！`;
    this.setFeedback(msg, '');
    this.syncUI();
  }

  dripReagent(reagentId) {
    if (this.lab.mode !== 'neutralize') return;
    const reagent = REAGENTS[reagentId];
    if (!reagent) return;

    const prevPH = normalizePH(this.lab.ph);
    const nextPH = mixSolutionPH(prevPH, reagentId, 1);
    this.lab.ph = nextPH;
    if (!this.lab.dropsAdded) this.lab.dropsAdded = {};
    this.lab.dropsAdded[reagentId] = (Number(this.lab.dropsAdded[reagentId]) || 0) + 1;

    sound.playDrip();
    this.dropper.targetX = 340;
    this.dropper.x = 340;
    this.dropper.squeeze = 1;

    const nextColor = getIndicatorColor(this.lab.indicator || 'cabbage', nextPH);
    if (this.reducedMotion) {
      this.beakerDisplayHex = nextColor.hex;
      this.beakerTargetHex = nextColor.hex;
      this.beakerColorT = 1;
    } else {
      this.dropper.drops.push({
        x: 340,
        y: 122,
        targetY: 206,
        color: reagent.hex,
        onHit: () => {
          this.morphBeakerColor();
          this.spawnSwirl(340, 224, nextColor.hex);
        },
      });
    }

    const cls = classifyPH(nextPH);
    if (cls === 'neutral') {
      this.setFeedback(`滴入 ${reagent.name} 后，指示剂呈现【${nextColor.colorName}】，已进入温和的中性区啦！`, 'ok');
    } else if (cls === 'acid') {
      this.setFeedback(`已滴入 ${reagent.name}，当前指示剂呈【${nextColor.colorName}】（偏酸性）。`, '');
    } else {
      this.setFeedback(`已滴入 ${reagent.name}，当前指示剂呈【${nextColor.colorName}】（偏碱性）。`, '');
    }

    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  morphBeakerColor() {
    const curHex = this.getDisplayedBeakerHex();
    const target = getIndicatorColor(this.lab.indicator || 'cabbage', this.lab.ph).hex;
    this.beakerDisplayHex = curHex;
    this.beakerTargetHex = target;
    this.beakerColorT = this.reducedMotion ? 1 : 0;
  }

  invalidateCO2Trigger() {
    this.lab.reactTriggered = false;
    this.lab.poured = false;
    this.targetBalloonRatio = 0;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.smokes = [];
  }

  triggerCO2Reaction() {
    if (this.lab.mode !== 'co2') return;
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });

    this.lab.reactTriggered = true;
    this.lab.poured = false;
    this.pourProgress = 0;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.smokes = [];

    if (!this.lab.observed) this.lab.observed = {};
    if (spoons > 0 && vinegar === 0) this.lab.observed.sodaOnly = true;
    if (spoons === 0 && vinegar > 0) this.lab.observed.vinegarOnly = true;
    if (spoons > 0 && vinegar > 0) this.lab.observed.both = true;

    this.targetBalloonRatio = rx.balloonRadiusRatio;

    if (rx.hasReaction) {
      this.co2FizzTimer = 3.2;
      sound.playFizz(rx.fizzIntensity);
      if (this.getActiveScene() === 'balloon') {
        sound.playBalloonSqueak(rx.balloonRadiusRatio);
      }
      let extra = '';
      if (rx.limitingReagent === 'bakingSoda') {
        extra = '（小苏打先反应完啦，瓶里还有多余的白醋）';
      } else if (rx.limitingReagent === 'vinegar') {
        extra = '（白醋先反应完啦，瓶底还留有小苏打）';
      }
      this.setFeedback(`咕嘟咕嘟！反应产生了约 ${rx.co2VolumeMl} mL 二氧化碳气体！${extra}`, 'ok');
    } else if (spoons === 0 && vinegar === 0) {
      sound.playWrong();
      this.setFeedback('锥形瓶还是空的呢！先加入小苏打或白醋再启动反应吧。', 'warn');
    } else {
      sound.playGlassClink();
      const onlyWhat = spoons > 0 ? '只有小苏打粉末' : '只有白醋液体';
      this.setFeedback(`观察记录：${onlyWhat}，瓶内静悄悄的，完全没有产生气泡！`, 'warn');
    }

    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  triggerCO2Pour() {
    if (this.lab.mode !== 'co2') return;
    if (!this.lab.reactTriggered) {
      this.triggerCO2Reaction();
    }
    const rx = computeCO2Reaction({
      bakingSodaSpoons: this.lab.bakingSodaSpoons,
      vinegarMl: this.lab.vinegarMl,
    });
    if (!rx.hasReaction) {
      sound.playWrong();
      this.setFeedback('瓶里还没有二氧化碳气体可以倒出哦！先混合小苏打和白醋并启动反应吧！', 'warn');
      return;
    }

    this.lab.poured = true;
    this.pourProgress = this.reducedMotion ? 1 : 0.02;
    this.lowExtinguishedPlayed = false;
    this.highExtinguishedPlayed = false;
    this.bubbles = [];
    this.smokes = [];

    if (this.reducedMotion) {
      if (rx.extinguishedLowCandle) {
        sound.playCandlePuff();
        this.lowExtinguishedPlayed = true;
      }
      if (rx.extinguishedHighCandle) {
        this.highExtinguishedPlayed = true;
      }
    } else {
      sound.playFizz(0.4);
    }

    if (rx.extinguishedLowCandle && rx.extinguishedHighCandle) {
      this.setFeedback('二氧化碳顺着杯壁沉到杯底：矮蜡烛先熄灭，随后气体升高，高蜡烛也熄灭啦！', 'ok');
    } else if (rx.extinguishedLowCandle) {
      this.setFeedback('少量二氧化碳沉在烧杯底部，只熄灭了底层的矮蜡烛，上方的高蜡烛继续明亮燃烧！', 'ok');
    } else {
      this.setFeedback('二氧化碳量太少，两支蜡烛都还在燃烧！', 'warn');
    }

    this.syncUI();
    if (this.isSandbox) this.updateSandboxDiscoveryCard();
  }

  // ==================== 验证、提示、重置 ====================

  handleSubmit() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, lv);

    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(lv.id, stars);
      this.renderNavigation();
      this.syncUI();

      sound.playWin();
      this.setFeedback(`${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

      this.elScienceTitle.textContent = lv.scienceCard.title;
      this.elScienceBody.textContent = lv.scienceCard.body;
      this.elScienceFormula.textContent = lv.scienceCard.formula;
      this.elNextBtn.hidden = false;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '🧪 进入自由实验台';
      this.elScienceCard.hidden = false;
      sound.speak('win', `${lv.winMessage} ${lv.scienceCard.title}`);
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(res.feedback, 'err');
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback(`💡 科学提示：${lv.hint}`, 'warn');
    sound.speak('hint', lv.hint);
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      this.enterSandbox(this.sandboxBench);
    } else {
      this.loadLevel(this.levelIdx);
    }
  }

  setFeedback(text, kind) {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  updateSandboxDiscoveryCard() {
    if (!this.isSandbox) return;
    this.elScienceCard.hidden = false;
    this.elNextBtn.hidden = true;

    if (this.sandboxBench === 'ph') {
      const ph = normalizePH(this.lab.ph);
      const cls = classifyPH(ph);
      const clsInfo = PH_CLASS_INFO[cls];
      const ind = INDICATORS[this.lab.indicator || 'cabbage'];
      const col = getIndicatorColor(ind.id, ph);
      this.elScienceTitle.textContent = `实时化学观察：${clsInfo.name}（pH ${ph.toFixed(1)}）`;
      this.elScienceBody.textContent = `当前指示剂「${ind.name}」呈现出【${col.colorName}】。${clsInfo.desc}`;
      this.elScienceFormula.textContent = `${SOLUTIONS[this.lab.solutionId]?.name || '混合溶液'} + ${ind.name} → ${col.colorName}（pH ${ph.toFixed(1)}）`;
    } else {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });
      this.elScienceTitle.textContent = `实时反应分析：CO₂ 产量 ${rx.co2VolumeMl} mL`;
      if (!rx.hasReaction) {
        this.elScienceBody.textContent = '小苏打和白醋必须同时存在才会发生化学反应。试试把两种原料都调大于零，再点击“启动反应”！';
        this.elScienceFormula.textContent = '单种原料不会产生 CO₂ 气泡';
      } else {
        const limitText = rx.limitingReagent === 'balanced'
          ? '小苏打与白醋配比刚好完全反应！'
          : (rx.limitingReagent === 'bakingSoda' ? '小苏打先反应完了（增加小苏打可产更多气体）' : '白醋先反应完了（增加白醋可产更多气体）');
        this.elScienceBody.textContent = `${limitText} 气球充气度 ${Math.round(rx.balloonRadiusRatio * 100)}%；阶梯蜡烛：${rx.extinguishedHighCandle ? '矮蜡烛先灭，高蜡烛后灭！' : (rx.extinguishedLowCandle ? '仅底层矮蜡烛熄灭，高蜡烛继续燃烧！' : '气量不足以熄灭蜡烛')}`;
        this.elScienceFormula.textContent = 'NaHCO₃（小苏打） + 醋酸（白醋） ──▶ CO₂↑（比空气重、不支持燃烧）';
      }
    }
  }

  // ==================== UI 同步 ====================

  syncUI() {
    const lv = this.getCurrentLevel();
    const mysteryHidden = this.isMysteryHidden();

    // 自由沙盒初始液体按钮高亮
    if (this.isSandbox && this.sandboxBench === 'ph') {
      const sol = SOLUTIONS[this.lab.solutionId];
      this.elSandboxSolVal.textContent = sol ? `${sol.icon} ${sol.name}` : '混合液';
      this.elSandboxSolGrid.querySelectorAll('.sol-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.solution === this.lab.solutionId);
      });
    }

    // 指示剂按钮高亮
    const curInd = INDICATORS[this.lab.indicator || 'cabbage'];
    if (!this.elCtrlIndicators.hidden && curInd) {
      this.elIndicatorVal.textContent = `${curInd.icon} ${curInd.name}`;
      this.elIndicatorDesc.textContent = curInd.desc;
      this.elIndicatorBtns.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.indicator === curInd.id);
      });
    }

    // 试管按钮与检验进度
    if (this.lab.mode === 'indicator') {
      const tubes = this.lab.tubes || [];
      const tested = this.lab.tested || {};
      const testedCount = tubes.filter((t) => Array.isArray(tested[t]) && tested[t].length > 0).length;
      this.elTubeProgress.textContent = `已检 ${testedCount} / ${tubes.length}`;

      this.elTubeBtns.querySelectorAll('.seg-btn').forEach((btn) => {
        const tid = btn.dataset.tube;
        const count = Array.isArray(tested[tid]) ? tested[tid].length : 0;
        btn.classList.toggle('active', tid === this.lab.activeTube);
        btn.classList.toggle('tested-ok', count > 0);
        const sol = SOLUTIONS[tid];
        btn.textContent = `${sol?.icon || '🧪'} ${sol?.shortName || tid}${count > 0 ? ' ✓' : ''}`;
      });

      const activeSol = SOLUTIONS[this.lab.activeTube];
      if (curInd?.id === 'litmus') {
        this.elDripBtn.textContent = `🧻 用石蕊试纸蘸取「${activeSol?.shortName || ''}」`;
      } else {
        this.elDripBtn.textContent = `💧 向「${activeSol?.shortName || ''}」滴入${curInd?.name || '指示剂'}`;
      }
    }

    // 酸碱中和试剂计数
    if (this.lab.mode === 'neutralize') {
      const drops = this.lab.dropsAdded || {};
      const total = Object.values(drops).reduce((s, n) => s + (Number(n) || 0), 0);
      this.elDropCountVal.textContent = `已滴 ${total} 滴`;
      this.elReagentBtns.querySelectorAll('[data-count]').forEach((el) => {
        const rid = el.dataset.count;
        el.textContent = String(drops[rid] || 0);
      });
    }

    // 神秘液体分类按钮高亮
    if (!this.elCtrlClassify.hidden) {
      const guesses = this.lab.guesses || {};
      this.elClassifyRows.querySelectorAll('.cls-btn').forEach((btn) => {
        const t = btn.dataset.target;
        const c = btn.dataset.cls;
        btn.classList.toggle('active', guesses[t] === c);
      });
    }

    // CO2 控件状态
    if (this.lab.mode === 'co2') {
      const spoons = Number(this.lab.bakingSodaSpoons) || 0;
      const vinegar = Number(this.lab.vinegarMl) || 0;
      this.elSodaSlider.value = String(spoons);
      this.elSodaVal.textContent = `${spoons} 勺`;
      this.elVinegarSlider.value = String(vinegar);
      this.elVinegarVal.textContent = `${vinegar} mL`;

      if (this.isSandbox) {
        const isCandles = this.lab.apparatus === 'candles';
        this.elPourBtn.hidden = !isCandles;
        this.elCo2ApparatusRow.querySelectorAll('[data-apparatus]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.apparatus === this.lab.apparatus);
        });
      }

      if (!this.elCo2TrialLog.hidden) {
        const obs = this.lab.observed || {};
        const singleDone = Boolean(obs.sodaOnly || obs.vinegarOnly);
        const bothDone = Boolean(obs.both);
        this.elTrialSinglePill.textContent = singleDone ? '✅ 单种原料对照（无气泡）' : '⬜ 单种原料对照';
        this.elTrialSinglePill.classList.toggle('done', singleDone);
        this.elTrialBothPill.textContent = bothDone ? '✅ 两者混合对照（剧烈冒泡）' : '⬜ 小苏打+白醋混合';
        this.elTrialBothPill.classList.toggle('done', bothDone);
      }
    }

    // 科学结论选择题高亮
    if (!this.elCtrlChoice.hidden) {
      this.elChoiceList.querySelectorAll('.choice-btn').forEach((btn) => {
        const active = btn.dataset.choice === this.lab.selectedChoice;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }

    // 底部舞台状态徽章
    this.syncStageBadges(lv, mysteryHidden);
  }

  syncStageBadges(lv, mysteryHidden) {
    if (this.lab.mode === 'indicator') {
      this.elCo2Badge.hidden = true;
      const tid = this.lab.activeTube;
      const sol = SOLUTIONS[tid];
      const used = this.lab.tested?.[tid] || [];
      const curInd = this.lab.indicator || 'cabbage';

      if (used.includes(curInd) && sol) {
        const col = getIndicatorColor(curInd, sol.ph);
        this.elColorBadge.textContent = `🎨 ${INDICATORS[curInd].shortName}显色：${col.colorName}`;
        if (!mysteryHidden) {
          const cls = classifyPH(sol.ph);
          this.elPhBadge.hidden = false;
          this.elPhBadge.className = `status-pill ph-${cls}`;
          this.elPhBadge.textContent = `⚗️ pH ${sol.ph.toFixed(1)} · ${PH_CLASS_INFO[cls].name}`;
        } else {
          this.elPhBadge.hidden = true;
        }
      } else {
        this.elColorBadge.textContent = `🧪 当前选中：${sol?.shortName || ''}（待检验）`;
        this.elPhBadge.hidden = true;
      }
      this.elStageTip.textContent = '💡 点击画布里的试管可选中并直接滴入指示剂';
      return;
    }

    if (this.lab.mode === 'neutralize') {
      this.elCo2Badge.hidden = true;
      const ph = normalizePH(this.lab.ph);
      const cls = classifyPH(ph);
      const indId = this.lab.indicator || 'cabbage';
      const col = getIndicatorColor(indId, ph);
      this.elColorBadge.textContent = `🎨 ${INDICATORS[indId].shortName}：${col.colorName}`;
      this.elPhBadge.hidden = false;
      this.elPhBadge.className = `status-pill ph-${cls}`;
      this.elPhBadge.textContent = `⚗️ pH ${ph.toFixed(1)} · ${PH_CLASS_INFO[cls].name}`;
      this.elStageTip.textContent = '💡 逐滴滴加试剂，沿着顶部彩虹色卡把颜色调向中性蓝紫色';
      return;
    }

    // CO2 模式
    this.elPhBadge.hidden = true;
    const rx = computeCO2Reaction({
      bakingSodaSpoons: this.lab.bakingSodaSpoons,
      vinegarMl: this.lab.vinegarMl,
    });
    const activeVol = this.lab.reactTriggered ? rx.co2VolumeMl : 0;
    this.elCo2Badge.hidden = false;
    this.elCo2Badge.textContent = `💨 CO₂ 产量：${activeVol} mL`;

    const scene = this.getActiveScene();
    if (scene === 'candles') {
      const lowOut = this.lab.poured && rx.extinguishedLowCandle;
      const highOut = this.lab.poured && rx.extinguishedHighCandle;
      this.elColorBadge.textContent = `🕯️ 矮蜡烛：${lowOut ? '已熄灭' : '燃烧中'} ｜ 高蜡烛：${highOut ? '已熄灭' : '燃烧中'}`;
      this.elStageTip.textContent = '💡 先点“启动反应”产生 CO₂，再点“倾倒二氧化碳”观察蜡烛熄灭顺序';
    } else if (scene === 'balloon') {
      const pct = this.lab.reactTriggered ? Math.round(rx.balloonRadiusRatio * 100) : 0;
      this.elColorBadge.textContent = `🎈 气球膨胀度：${pct}%`;
      this.elStageTip.textContent = '💡 搭配小苏打和白醋，点击“启动反应”吹起锥形瓶上的气球';
    } else {
      this.elColorBadge.textContent = this.lab.reactTriggered
        ? (rx.hasReaction ? '🫧 观察结果：剧烈冒泡！' : '🫧 观察结果：无气泡产生')
        : '🧪 待启动对照反应';
      this.elStageTip.textContent = '💡 先测单种原料，再测两者混合，做好对照实验记录';
    }
  }

  // ==================== 动效更新主循环 ====================

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.updateAnimations(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  spawnSwirl(x, y, color) {
    if (this.reducedMotion) return;
    this.swirls.push({ x, y, r: 5, maxR: 48, color, alpha: 0.78 });
    this.swirls.push({ x: x + 6, y: y + 10, r: 3, maxR: 34, color, alpha: 0.55 });
  }

  spawnSmoke(x, y) {
    for (let i = 0; i < 6; i++) {
      this.smokes.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y - i * 3,
        vx: (Math.random() - 0.5) * 14,
        vy: -20 - Math.random() * 18,
        r: 4 + Math.random() * 5,
        alpha: 0.72,
      });
    }
  }

  updateAnimations(dt) {
    const step = this.reducedMotion ? dt * 0.25 : dt;
    this.time += step;

    // 滴管平滑移动
    this.dropper.x += (this.dropper.targetX - this.dropper.x) * Math.min(1, dt * 10);
    if (this.dropper.squeeze > 0) {
      this.dropper.squeeze = Math.max(0, this.dropper.squeeze - dt * 3.5);
    }

    // 下落液滴
    for (let i = this.dropper.drops.length - 1; i >= 0; i--) {
      const d = this.dropper.drops[i];
      d.y += dt * 360;
      if (d.y >= d.targetY) {
        if (typeof d.onHit === 'function') d.onHit();
        this.dropper.drops.splice(i, 1);
      }
    }

    // 试管色彩扩散
    for (const mix of Object.values(this.tubeColorMix)) {
      if (mix.t < 1) {
        mix.t = Math.min(1, mix.t + dt * 2.4);
      }
    }
    if (this.beakerColorT < 1) {
      this.beakerColorT = Math.min(1, this.beakerColorT + dt * 2.6);
    }

    // 石蕊试纸蘸入动画
    if (this.litmusDip.progress > 0 && this.litmusDip.progress < 1) {
      this.litmusDip.progress = Math.min(1, this.litmusDip.progress + dt * 1.9);
    }

    // 颜色扩散波纹
    for (let i = this.swirls.length - 1; i >= 0; i--) {
      const sw = this.swirls[i];
      sw.r += dt * 62;
      sw.alpha -= dt * 1.1;
      if (sw.alpha <= 0 || sw.r >= sw.maxR) {
        this.swirls.splice(i, 1);
      }
    }

    // CO2 气泡与气球弹性充气
    if (this.lab.mode === 'co2') {
      const rx = computeCO2Reaction({
        bakingSodaSpoons: this.lab.bakingSodaSpoons,
        vinegarMl: this.lab.vinegarMl,
      });

      const targetB = this.lab.reactTriggered ? rx.balloonRadiusRatio : 0;
      this.animBalloonRatio += (targetB - this.animBalloonRatio) * Math.min(1, dt * (this.reducedMotion ? 16 : 4.2));

      if (this.lab.reactTriggered && rx.hasReaction) {
        if (this.co2FizzTimer > 0) this.co2FizzTimer = Math.max(0, this.co2FizzTimer - dt);
        const spawnProb = (this.co2FizzTimer > 0 ? 1.0 : 0.45) * rx.fizzIntensity;
        const isPouringCandles = this.getActiveScene() === 'candles' && this.lab.poured;
        if (!this.reducedMotion && !isPouringCandles && Math.random() < spawnProb * 0.9) {
          const flaskX = this.getActiveScene() === 'candles' ? 185 : 340;
          this.bubbles.push({
            x: flaskX + (Math.random() - 0.5) * 68,
            y: 326 - Math.random() * 22,
            r: 2.5 + Math.random() * 4.5,
            vy: -42 - Math.random() * 55,
            alpha: 0.88,
          });
        }
      }

      // 倾倒 CO2 到阶梯蜡烛的有序熄灭动画（先矮后高！）
      if (this.lab.poured && this.getActiveScene() === 'candles') {
        if (this.pourProgress < 1) {
          this.pourProgress = Math.min(1, this.pourProgress + dt * 0.48);
        }
        if (this.pourProgress >= 0.36 && rx.extinguishedLowCandle && !this.lowExtinguishedPlayed) {
          this.lowExtinguishedPlayed = true;
          sound.playCandlePuff();
          this.spawnSmoke(476, 266);
        }
        if (this.pourProgress >= 0.72 && rx.extinguishedHighCandle && !this.highExtinguishedPlayed) {
          this.highExtinguishedPlayed = true;
          sound.playCandlePuff();
          this.spawnSmoke(556, 200);
        }
      }
    }

    // 气泡上升
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y += b.vy * dt;
      b.x += Math.sin(this.time * 6 + i) * 14 * dt;
      b.alpha -= dt * 0.65;
      if (b.alpha <= 0 || b.y < 185) {
        this.bubbles.splice(i, 1);
      }
    }

    // 熄灭蜡烛青烟飘散
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.x += s.vx * dt + Math.sin(this.time * 3 + i) * 8 * dt;
      s.y += s.vy * dt;
      s.r += dt * 7;
      s.alpha -= dt * 0.45;
      if (s.alpha <= 0) {
        this.smokes.splice(i, 1);
      }
    }
  }

  getTubeCenters(count) {
    if (count === 2) return [245, 435];
    return [185, 340, 495];
  }

  getDisplayedTubeHex(tid) {
    const mix = this.tubeColorMix[tid];
    if (!mix) return SOLUTIONS[tid]?.baseHex || '#e2e8f0';
    return lerpHex(mix.fromHex, mix.toHex, mix.t);
  }

  getDisplayedBeakerHex() {
    return lerpHex(this.beakerDisplayHex, this.beakerTargetHex, this.beakerColorT);
  }

  // ==================== Canvas 绘图 ====================

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    this.drawLabBackground(ctx);

    const scene = this.getActiveScene();
    if (scene === 'rack' || scene === 'mystery' || scene === 'crossCheck') {
      this.drawPHRainbowStrip(ctx, null, !this.isMysteryHidden());
      this.drawTestTubeRackScene(ctx);
    } else if (scene === 'beaker' || scene === 'soil' || scene === 'sandbox-ph') {
      this.drawPHRainbowStrip(ctx, normalizePH(this.lab.ph), true);
      this.drawNeutralizeBeakerScene(ctx, scene === 'soil');
    } else if (scene === 'candles') {
      this.drawSteppedCandlesScene(ctx);
    } else {
      this.drawCO2FlaskScene(ctx, scene === 'balloon');
    }
  }

  drawLabBackground(ctx) {
    // 实验室墙面渐变
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f8fafc');
    bg.addColorStop(0.75, '#f1f5f9');
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 淡雅瓷砖格线
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 342);
      ctx.stroke();
    }
    for (let y = 48; y < 342; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 柔和木纹实验台面
    const benchGrad = ctx.createLinearGradient(0, 340, 0, H);
    benchGrad.addColorStop(0, '#e2e8f0');
    benchGrad.addColorStop(0.14, '#cbd5e1');
    benchGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, 340, W, H - 340);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 340, W, 3);
  }

  drawPHRainbowStrip(ctx, activePH, showPointer) {
    const startX = 48;
    const stripW = W - 96;
    const y = 14;
    const h = 24;
    const cellW = stripW / 14;

    // 柔和白底卡片
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, startX - 10, y - 6, stripW + 20, 58, 12);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 14 格花青素真实色阶
    PH_SPECTRUM.forEach((cell, i) => {
      const cx = startX + i * cellW;
      ctx.fillStyle = cell.hex;
      if (i === 0) {
        roundRectPath(ctx, cx, y, cellW + 1, h, 6);
        ctx.fill();
      } else if (i === 13) {
        roundRectPath(ctx, cx, y, cellW, h, 6);
        ctx.fill();
      } else {
        ctx.fillRect(cx, y, cellW + 0.8, h);
      }

      ctx.fillStyle = cell.ph >= 12 ? '#422006' : '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.ph), cx + cellW / 2, y + h / 2 + 0.5);
    });

    // 实时 pH 指针放在色块与文字之间的专属通道，永不遮挡文字！
    if (showPointer && Number.isFinite(activePH)) {
      const px = startX + ((clamp(activePH, 1, 14) - 0.5) / 14) * stripW;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(px, y + h + 1);
      ctx.lineTo(px - 6, y + h + 9);
      ctx.lineTo(px + 6, y + h + 9);
      ctx.closePath();
      ctx.fill();
    }

    // 色带下方说明文字（留足指针高度）
    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillStyle = '#be123c';
    ctx.textAlign = 'left';
    ctx.fillText('← 强酸性（紫甘蓝鲜红）', startX, y + h + 19);

    ctx.fillStyle = '#4338ca';
    ctx.textAlign = 'center';
    ctx.fillText('pH 7 中性（蓝紫）', startX + stripW * (6.5 / 14), y + h + 19);

    ctx.fillStyle = '#0f766e';
    ctx.textAlign = 'right';
    ctx.fillText('强碱性（翠绿 → 金黄）→', startX + stripW, y + h + 19);
    ctx.restore();
  }

  // ==================== 场景 1：试管架与三大指示剂 ====================

  drawTestTubeRackScene(ctx) {
    const tubes = this.lab.tubes || [];
    const centers = this.getTubeCenters(tubes.length);
    const tested = this.lab.tested || {};
    const curInd = this.lab.indicator || 'cabbage';

    // 木质试管架底座与横梁
    ctx.save();
    const rackLeft = centers[0] - 80;
    const rackRight = centers[centers.length - 1] + 80;
    const rackW = rackRight - rackLeft;

    // 底座
    ctx.fillStyle = '#d97706';
    roundRectPath(ctx, rackLeft, 326, rackW, 18, 6);
    ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.fillRect(rackLeft + 6, 338, rackW - 12, 6);

    // 两侧木柱
    ctx.fillStyle = '#b45309';
    ctx.fillRect(rackLeft + 12, 186, 12, 144);
    ctx.fillRect(rackRight - 24, 186, 12, 144);

    // 上层横梁（后层）
    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, rackLeft + 4, 184, rackW - 8, 12, 4);
    ctx.fill();
    ctx.restore();

    this.tubeHitboxes = [];

    tubes.forEach((tid, idx) => {
      const cx = centers[idx];
      const sol = SOLUTIONS[tid];
      const isActive = this.lab.activeTube === tid;
      const usedList = Array.isArray(tested[tid]) ? tested[tid] : [];
      const tubeW = 54;
      const tubeTop = 148;
      const tubeBottom = 318;
      const tubeH = tubeBottom - tubeTop;

      this.tubeHitboxes.push({
        tubeId: tid,
        x: cx - 48,
        y: 120,
        w: 96,
        h: 225,
      });

      // 选中高亮光晕
      if (isActive) {
        ctx.save();
        ctx.fillStyle = 'rgba(168, 85, 247, 0.14)';
        roundRectPath(ctx, cx - 44, tubeTop - 16, 88, tubeH + 34, 18);
        ctx.fill();
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // 决定管内液体展示颜色（优先按当前指示剂或紫甘蓝/酚酞已显色结果）
      let liquidColor = this.getDisplayedTubeHex(tid);
      if (usedList.includes('cabbage') && curInd === 'cabbage') {
        liquidColor = this.getDisplayedTubeHex(tid);
      } else if (usedList.includes('phenolphthalein') && curInd === 'phenolphthalein') {
        liquidColor = this.getDisplayedTubeHex(tid);
      } else if (usedList.length === 0) {
        liquidColor = sol?.baseHex || '#e2e8f0';
      }

      // 试管液体（U 形底）
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2 + 4, 212);
      ctx.lineTo(cx - tubeW / 2 + 4, tubeBottom - 22);
      ctx.arc(cx, tubeBottom - 22, tubeW / 2 - 4, Math.PI, 0, true);
      ctx.lineTo(cx + tubeW / 2 - 4, 212);
      ctx.closePath();
      ctx.fillStyle = liquidColor;
      ctx.fill();

      // 液面波动弧线
      const wave = this.reducedMotion ? 0 : Math.sin(this.time * 3 + idx * 1.4) * 2;
      ctx.beginPath();
      ctx.ellipse(cx, 212 + wave * 0.4, tubeW / 2 - 4, 5, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fill();

      // 扩散波纹限定在试管内
      ctx.clip();
      for (const sw of this.swirls) {
        if (Math.abs(sw.x - cx) < 35) {
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
          ctx.strokeStyle = sw.color;
          ctx.globalAlpha = clamp(sw.alpha, 0, 1);
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      }
      ctx.restore();

      // 玻璃试管外壁与高光
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2, tubeTop);
      ctx.lineTo(cx - tubeW / 2, tubeBottom - 24);
      ctx.arc(cx, tubeBottom - 24, tubeW / 2, Math.PI, 0, true);
      ctx.lineTo(cx + tubeW / 2, tubeTop);
      ctx.strokeStyle = isActive ? '#7e22ce' : '#64748b';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // 试管口卷边
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, cx - tubeW / 2 - 4, tubeTop - 4, tubeW + 8, 8, 4);
      ctx.fill();
      ctx.stroke();

      // 玻璃竖向反光条
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - tubeW / 2 + 9, tubeTop + 14);
      ctx.lineTo(cx - tubeW / 2 + 9, tubeBottom - 30);
      ctx.stroke();
      ctx.restore();

      // 如果用过石蕊试纸，在试管右侧绘制一枚变色试纸卡片！
      if (usedList.includes('litmus') && sol) {
        const litRes = getIndicatorColor('litmus', sol.ph);
        const sx = cx + 33;
        const sy = 206;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, sx - 2, sy - 2, 16, 56, 4);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.stroke();
        // 上半段原紫色石蕊
        ctx.fillStyle = '#a78bfa';
        ctx.fillRect(sx, sy, 12, 24);
        // 下半段浸液变色区
        ctx.fillStyle = litRes.hex;
        ctx.fillRect(sx, sy + 24, 12, 28);
        ctx.restore();
      }

      // 正在蘸入中的石蕊试纸动画
      if (this.litmusDip.tubeId === tid && this.litmusDip.progress > 0 && this.litmusDip.progress < 1) {
        const p = this.litmusDip.progress;
        const dipOffset = Math.sin(p * Math.PI) * 58;
        ctx.save();
        ctx.fillStyle = '#a78bfa';
        ctx.fillRect(cx - 5, 130 + dipOffset, 10, 44);
        if (p > 0.35) {
          ctx.fillStyle = this.litmusDip.targetHex;
          ctx.fillRect(cx - 5, 152 + dipOffset, 10, 22);
        }
        ctx.restore();
      }

      // 试管标签牌
      ctx.save();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, cx - 40, 350, 80, 24, 8);
      ctx.fill();
      ctx.strokeStyle = isActive ? '#9333ea' : '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sol?.shortName || tid, cx, 362);

      // 显示每支试管已经测得的指示剂结果小标签（方便第 8 关双指示剂交叉对照！）
      if (usedList.length > 0 && sol) {
        const summary = usedList
          .map((indId) => `${INDICATORS[indId].shortName}:${getIndicatorColor(indId, sol.ph).colorName}`)
          .join(' | ');
        ctx.font = 'bold 10.5px sans-serif';
        ctx.fillStyle = '#4c1d95';
        ctx.fillText(summary, cx, 386);
      } else {
        ctx.font = '10.5px sans-serif';
        ctx.fillStyle = '#64748b';
        ctx.fillText('点击检验', cx, 386);
      }
      ctx.restore();
    });

    // 绘制上方玻璃滴管（非石蕊模式或指示液模式）
    if (curInd !== 'litmus') {
      this.drawDropper(ctx, this.dropper.x, 76, INDICATORS[curInd]?.dropHex || '#7e22ce');
    }

    // 绘制下落液滴
    this.drawFallingDrops(ctx);
  }

  // ==================== 场景 2：酸碱中和滴定烧杯 ====================

  drawNeutralizeBeakerScene(ctx, isSoilScene) {
    const bx = 340;
    const bw = 176;
    const bh = 166;
    const topY = 172;
    const bottomY = topY + bh;
    const ph = normalizePH(this.lab.ph);
    const cls = classifyPH(ph);
    const indId = this.lab.indicator || 'cabbage';
    const colInfo = getIndicatorColor(indId, ph);
    const liquidHex = this.getDisplayedBeakerHex();

    // 若为第 6 关土壤改良场景，在右侧画一盆会随酸碱度恢复精神的小嫩芽！
    if (isSoilScene) {
      this.drawGardenSprout(ctx, 562, 338, ph);
    }

    // 左侧信息立牌（当前指示剂与显色状态）
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, 32, 146, 168, 134, 14);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`当前指示剂：${INDICATORS[indId].name}`, 46, 170);

    // 显色大圆点
    ctx.fillStyle = colInfo.hex;
    ctx.beginPath();
    ctx.arc(62, 206, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(colInfo.colorName, 86, 203);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = PH_CLASS_INFO[cls].color;
    ctx.fillText(`pH ${ph.toFixed(1)} · ${PH_CLASS_INFO[cls].name}`, 86, 222);

    // 中性目标提示条
    ctx.fillStyle = cls === 'neutral' ? '#dcfce7' : '#f1f5f9';
    roundRectPath(ctx, 44, 240, 144, 28, 8);
    ctx.fill();
    ctx.fillStyle = cls === 'neutral' ? '#166534' : '#475569';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(cls === 'neutral' ? '✨ 已进入中性平衡区！' : '目标：调回中性蓝紫色', 116, 258);
    ctx.restore();

    // 烧杯阴影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.beginPath();
    ctx.ellipse(bx, bottomY + 4, bw * 0.52, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 烧杯内液体（带轻微波浪）
    const totalDrops = Object.values(this.lab.dropsAdded || {}).reduce((s, n) => s + (Number(n) || 0), 0);
    const liquidHeight = clamp(96 + totalDrops * 2.5, 96, 134);
    const surfaceY = bottomY - liquidHeight;

    ctx.save();
    roundRectPath(ctx, bx - bw / 2 + 5, topY + 6, bw - 10, bh - 10, 14);
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(bx - bw / 2, bottomY);
    ctx.lineTo(bx - bw / 2, surfaceY);
    for (let x = bx - bw / 2; x <= bx + bw / 2; x += 12) {
      const amp = this.reducedMotion ? 0 : 2.5;
      const wy = surfaceY + Math.sin(this.time * 3.5 + x * 0.05) * amp;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(bx + bw / 2, bottomY);
    ctx.closePath();

    ctx.fillStyle = liquidHex;
    ctx.globalAlpha = indId === 'phenolphthalein' && colInfo.band === 'colorless' ? 0.45 : 0.88;
    ctx.fill();

    // 扩散波纹
    for (const sw of this.swirls) {
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = clamp(sw.alpha, 0, 1);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();

    // 玻璃烧杯外轮廓、倾倒嘴与刻度线
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2 - 6, topY);
    ctx.lineTo(bx - bw / 2, topY + 12);
    ctx.lineTo(bx - bw / 2, bottomY - 14);
    ctx.quadraticCurveTo(bx - bw / 2, bottomY, bx - bw / 2 + 14, bottomY);
    ctx.lineTo(bx + bw / 2 - 14, bottomY);
    ctx.quadraticCurveTo(bx + bw / 2, bottomY, bx + bw / 2, bottomY - 14);
    ctx.lineTo(bx + bw / 2, topY);
    ctx.stroke();

    // 刻度线
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'right';
    [50, 100, 150].forEach((ml, i) => {
      const ly = bottomY - 36 - i * 36;
      ctx.beginPath();
      ctx.moveTo(bx + bw / 2 - 22, ly);
      ctx.lineTo(bx + bw / 2 - 6, ly);
      ctx.stroke();
      ctx.fillText(`${ml}mL`, bx + bw / 2 - 26, ly + 3);
    });

    // 高光条
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2 + 12, topY + 22);
    ctx.lineTo(bx - bw / 2 + 12, bottomY - 22);
    ctx.stroke();

    // 石蕊模式下同时展示浸入烧杯的石蕊试纸条
    if (indId === 'litmus') {
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(bx + 42, topY - 18, 16, 44);
      ctx.fillStyle = colInfo.hex;
      ctx.fillRect(bx + 42, topY + 26, 16, 48);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx + 42, topY - 18, 16, 92);
    }

    // 烧杯下方名称牌
    const sol = SOLUTIONS[this.lab.solutionId];
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, bx - 68, 350, 136, 26, 9);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${sol?.icon || '🧪'} ${sol?.name || '实验烧杯'}`, bx, 363);
    ctx.restore();

    // 烧杯上方滴管
    this.drawDropper(ctx, bx, 76, cls === 'acid' ? '#0d9488' : '#e11d48');
    this.drawFallingDrops(ctx);
  }

  drawGardenSprout(ctx, x, baseY, ph) {
    const cls = classifyPH(ph);
    const healthy = cls === 'neutral';
    const droop = healthy ? 0 : (cls === 'acid' ? 16 : 12);

    ctx.save();
    // 陶土花盆
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(x - 36, baseY - 56);
    ctx.lineTo(x + 36, baseY - 56);
    ctx.lineTo(x + 26, baseY);
    ctx.lineTo(x - 26, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b45309';
    roundRectPath(ctx, x - 42, baseY - 66, 84, 14, 5);
    ctx.fill();

    // 嫩茎与叶子
    const stemTopX = x + droop * 0.7;
    const stemTopY = baseY - 122 + droop;
    ctx.strokeStyle = healthy ? '#16a34a' : '#84a98c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, baseY - 64);
    ctx.quadraticCurveTo(x + droop * 0.2, baseY - 94, stemTopX, stemTopY);
    ctx.stroke();

    // 左右叶片
    ctx.fillStyle = healthy ? '#22c55e' : '#a3b18a';
    ctx.beginPath();
    ctx.ellipse(stemTopX - 18, stemTopY + 12, 18, 9, healthy ? -0.35 : 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(stemTopX + 18, stemTopY + 10, 18, 9, healthy ? 0.35 : 0.75, 0, Math.PI * 2);
    ctx.fill();

    // 中性开花！
    if (healthy) {
      ctx.fillStyle = '#facc15';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(stemTopX + Math.cos(a) * 8, stemTopY - 8 + Math.sin(a) * 8, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(stemTopX, stemTopY - 8, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = healthy ? '#15803d' : '#9a3412';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(healthy ? '🌱 嫩芽恢复生机！' : '🥀 土壤酸碱不适', x, baseY + 20);
    ctx.restore();
  }

  drawDropper(ctx, x, topY, liquidColor) {
    const squeeze = this.dropper.squeeze * 3.5;
    ctx.save();
    // 红色/紫红橡皮吸头
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.ellipse(x, topY + 12, 11 - squeeze, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // 玻璃滴管身
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, topY + 24);
    ctx.lineTo(x + 6, topY + 24);
    ctx.lineTo(x + 4, topY + 48);
    ctx.lineTo(x + 1.5, topY + 56);
    ctx.lineTo(x - 1.5, topY + 56);
    ctx.lineTo(x - 4, topY + 48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 管内指示液
    ctx.fillStyle = liquidColor;
    ctx.beginPath();
    ctx.moveTo(x - 4.5, topY + 34);
    ctx.lineTo(x + 4.5, topY + 34);
    ctx.lineTo(x + 3, topY + 48);
    ctx.lineTo(x - 3, topY + 48);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawFallingDrops(ctx) {
    ctx.save();
    for (const d of this.dropper.drops) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - 8);
      ctx.quadraticCurveTo(d.x + 6, d.y + 2, d.x, d.y + 7);
      ctx.quadraticCurveTo(d.x - 6, d.y + 2, d.x, d.y - 8);
      ctx.fill();
    }
    ctx.restore();
  }

  // ==================== 场景 3A：CO2 锥形瓶（对照 & 吹气球） ====================

  drawCO2FlaskScene(ctx, withBalloon) {
    const cx = 340;
    const baseY = 336;
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });
    const active = Boolean(this.lab.reactTriggered && rx.hasReaction);

    // 顶部标题说明条
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    roundRectPath(ctx, 36, 14, W - 72, 36, 12);
    ctx.fill();
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#9a3412';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const banner = active
      ? `🫧 小苏打(${spoons}勺) + 白醋(${vinegar}mL) ──▶ 生成 ${rx.co2VolumeMl} mL 二氧化碳 (CO₂↑)`
      : `锥形瓶配料：🥄 小苏打 ${spoons} 勺 ｜ 🍶 白醋 ${vinegar} mL（点击右侧“启动反应”）`;
    ctx.fillText(banner, W / 2, 32);
    ctx.restore();

    // 右侧 CO2 产量仪表柱
    this.drawCO2MeterCard(ctx, 520, 124, active ? rx.co2VolumeMl : 0, rx);

    // 锥形瓶本体（带气球模式时瓶座略微下沉，为 100% 大气球留出充裕顶空）
    const flaskBaseY = withBalloon ? 364 : baseY;
    this.drawConicalFlask(ctx, cx, flaskBaseY, spoons, vinegar, active, rx);

    // 如果带气球，在瓶口画弹性气球！
    if (withBalloon) {
      this.drawFlaskBalloon(ctx, cx, flaskBaseY - 154, this.animBalloonRatio, active);
    }

    // 气泡粒子
    this.drawBubbles(ctx);
  }

  drawConicalFlask(ctx, cx, baseY, spoons, vinegar, active, rx) {
    ctx.save();

    // 锥形瓶内部裁剪区域
    const flaskPath = () => {
      ctx.beginPath();
      ctx.moveTo(cx - 22, baseY - 154);
      ctx.lineTo(cx - 22, baseY - 110);
      ctx.lineTo(cx - 72, baseY - 14);
      ctx.quadraticCurveTo(cx - 76, baseY, cx - 60, baseY);
      ctx.lineTo(cx + 60, baseY);
      ctx.quadraticCurveTo(cx + 76, baseY, cx + 72, baseY - 14);
      ctx.lineTo(cx + 22, baseY - 110);
      ctx.lineTo(cx + 22, baseY - 154);
      ctx.closePath();
    };

    // 阴影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 4, 68, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 内部白醋液面 & 小苏打白粉堆 & 冒泡白沫
    ctx.save();
    flaskPath();
    ctx.clip();

    if (vinegar > 0) {
      const liqH = 18 + (vinegar / 120) * 76;
      const topY = baseY - liqH;
      ctx.fillStyle = active ? 'rgba(254, 243, 199, 0.9)' : 'rgba(254, 249, 195, 0.82)';
      ctx.fillRect(cx - 80, topY, 160, liqH + 6);

      // 泡沫层
      if (active) {
        const foamH = 10 + rx.fizzIntensity * 24;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        for (let i = -60; i <= 60; i += 14) {
          const jitter = this.reducedMotion ? 0 : Math.sin(this.time * 9 + i) * 3;
          ctx.beginPath();
          ctx.arc(cx + i, topY - foamH * 0.25 + jitter, 9 + rx.fizzIntensity * 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 底部白色小苏打粉末堆（若白醋不够会看到明显残留小苏打）
    const remainingSoda = active
      ? Math.max(0, spoons - vinegar / 20)
      : spoons;
    if (remainingSoda > 0) {
      const moundH = 6 + Math.min(5, remainingSoda) * 5;
      const moundW = 28 + Math.min(5, remainingSoda) * 8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx - moundW, baseY);
      ctx.quadraticCurveTo(cx, baseY - moundH * 1.9, cx + moundW, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 锥形瓶内淡蓝 CO2 气体微光
    if (active) {
      ctx.fillStyle = `rgba(186, 230, 253, ${0.18 + rx.fizzIntensity * 0.22})`;
      ctx.fillRect(cx - 75, baseY - 154, 150, 110);
    }
    ctx.restore();

    // 玻璃轮廓
    flaskPath();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 瓶口环
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, cx - 26, baseY - 158, 52, 9, 4);
    ctx.fill();
    ctx.stroke();

    // 玻璃反光
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 26, baseY - 96);
    ctx.lineTo(cx - 56, baseY - 24);
    ctx.stroke();

    ctx.restore();
  }

  drawFlaskBalloon(ctx, neckX, neckY, ratio, active) {
    ctx.save();
    // 气球橡胶领口套在瓶口
    ctx.fillStyle = '#e11d48';
    roundRectPath(ctx, neckX - 24, neckY - 8, 48, 12, 5);
    ctx.fill();

    if (ratio <= 0.04) {
      // 未充气时自然垂在瓶口一侧的瘪气球
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(neckX - 10, neckY - 6);
      ctx.quadraticCurveTo(neckX + 18, neckY - 24, neckX + 46, neckY + 4);
      ctx.quadraticCurveTo(neckX + 54, neckY + 26, neckX + 22, neckY + 20);
      ctx.quadraticCurveTo(neckX + 2, neckY + 12, neckX + 10, neckY - 6);
      ctx.fill();
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // 充气膨胀的饱满气球（控制在顶栏下方，即使 100% 充满也绝不遮挡顶部信息条）
    const wobble = this.reducedMotion ? 0 : Math.sin(this.time * 4) * 2;
    const rx = 18 + ratio * 42;
    const ry = 20 + ratio * 44;
    const cy = neckY - 10 - ry * 0.9 + wobble;

    const grad = ctx.createRadialGradient(neckX - rx * 0.3, cy - ry * 0.3, 6, neckX, cy, ry * 1.15);
    grad.addColorStop(0, '#fda4af');
    grad.addColorStop(0.45, '#f43f5e');
    grad.addColorStop(1, '#be123c');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(neckX, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9f1239';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 气球高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.ellipse(neckX - rx * 0.36, cy - ry * 0.3, rx * 0.2, ry * 0.3, -0.4, 0, Math.PI * 2);
    ctx.fill();

    // 气球中心 CO2 标识
    if (ratio >= 0.4) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(13 + ratio * 7)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CO₂', neckX, cy + 2);
    }

    if (active && ratio >= 0.8) {
      this.drawCalloutPill(ctx, neckX - rx - 62, cy, '🎈 气球鼓鼓的！', '#15803d', '#dcfce7');
    }
    ctx.restore();
  }

  drawCO2MeterCard(ctx, x, y, volumeMl, rx) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    roundRectPath(ctx, x, y, 134, 178, 14);
    ctx.fill();
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#9a3412';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CO₂ 气体测量计', x + 67, y + 22);

    // 竖直量筒柱
    const barX = x + 46;
    const barY = y + 36;
    const barW = 42;
    const barH = 98;
    ctx.fillStyle = '#f1f5f9';
    roundRectPath(ctx, barX, barY, barW, barH, 8);
    ctx.fill();

    const fillRatio = clamp(volumeMl / 600, 0, 1);
    const fillH = fillRatio * barH;
    if (fillH > 0) {
      const grad = ctx.createLinearGradient(0, barY + barH - fillH, 0, barY + barH);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(1, '#0284c7');
      ctx.fillStyle = grad;
      roundRectPath(ctx, barX + 2, barY + barH - fillH, barW - 4, fillH, 6);
      ctx.fill();
    }
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, barX, barY, barW, barH, 8);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(`${volumeMl} mL`, x + 67, y + 154);

    ctx.font = 'bold 10.5px sans-serif';
    ctx.fillStyle = '#64748b';
    const note = volumeMl === 0
      ? '尚未产生气体'
      : (rx.limitingReagent === 'balanced' ? '配比均衡 ✓' : (rx.limitingReagent === 'bakingSoda' ? '缺小苏打' : '缺白醋'));
    ctx.fillText(note, x + 67, y + 170);
    ctx.restore();
  }

  // ==================== 场景 3B：阶梯蜡烛与 CO2 倾倒 ====================

  drawSteppedCandlesScene(ctx) {
    const spoons = Number(this.lab.bakingSodaSpoons) || 0;
    const vinegar = Number(this.lab.vinegarMl) || 0;
    const rx = computeCO2Reaction({ bakingSodaSpoons: spoons, vinegarMl: vinegar });
    const reacted = Boolean(this.lab.reactTriggered && rx.hasReaction);
    const poured = Boolean(this.lab.poured && rx.hasReaction);
    const pp = poured ? this.pourProgress : 0;

    // 顶部提示栏
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    roundRectPath(ctx, 32, 14, W - 64, 34, 12);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const topMsg = poured
      ? `🫗 已倾倒 ${rx.co2VolumeMl} mL CO₂ 气体进阶梯烧杯（密度比空气大，自下而上沉降）`
      : (reacted
        ? `✅ 锥形瓶已生成 ${rx.co2VolumeMl} mL 二氧化碳！点击“🫗 倾倒二氧化碳”观察蜡烛！`
        : `先调配小苏打(${spoons}勺)与白醋(${vinegar}mL)并启动反应，再向右侧阶梯烧杯倒气！`);
    ctx.fillText(topMsg, W / 2, 31);
    ctx.restore();

    // 左侧：CO2 发生锥形瓶（倾倒时向右上方倾斜，瓶口精准对准阶梯烧杯杯口！）
    const easePour = pp > 0 ? Math.sin(Math.min(1, pp * 1.65) * Math.PI * 0.5) : 0;
    const tilt = easePour * 0.94;
    const shiftX = easePour * 102;
    const shiftY = -easePour * 106;
    const flaskOriginX = 185 + shiftX;
    const flaskOriginY = 332 + shiftY;
    const mouthX = flaskOriginX + 154 * Math.sin(tilt);
    const mouthY = flaskOriginY - 154 * Math.cos(tilt);

    ctx.save();
    ctx.translate(flaskOriginX, flaskOriginY);
    ctx.rotate(tilt);
    this.drawConicalFlask(ctx, 0, 0, spoons, vinegar, reacted, rx);
    ctx.restore();

    this.drawBubbles(ctx);

    // 右侧：宽口阶梯蜡烛玻璃烧杯
    const bkLeft = 406;
    const bkRight = 628;
    const bkTop = 148;
    const bkBottom = 338;
    const bkW = bkRight - bkLeft;
    const bkH = bkBottom - bkTop;

    // 倾倒时的可见淡蓝 CO2 气瀑流（从瓶口实时流出并沉降到烧杯底部）
    if (poured && pp > 0.1) {
      ctx.save();
      const gradStream = ctx.createLinearGradient(mouthX, mouthY, 434, 330);
      gradStream.addColorStop(0, 'rgba(125, 211, 252, 0.58)');
      gradStream.addColorStop(1, 'rgba(186, 230, 253, 0.22)');
      ctx.strokeStyle = gradStream;
      ctx.lineWidth = 20;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mouthX, mouthY);
      ctx.quadraticCurveTo(mouthX + 20, mouthY + 34, 430, 326);
      ctx.stroke();

      // 气体沉降粒子箭点
      ctx.fillStyle = 'rgba(14, 165, 233, 0.68)';
      for (let i = 0; i < 6; i++) {
        const phase = ((this.time * 1.4 + i * 0.17) % 1);
        const t = phase;
        const inv = 1 - t;
        const cpx = mouthX + 20;
        const cpy = mouthY + 34;
        const gx = inv * inv * mouthX + 2 * inv * t * cpx + t * t * 430;
        const gy = inv * inv * mouthY + 2 * inv * t * cpy + t * t * 326;
        ctx.beginPath();
        ctx.arc(gx, gy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 烧杯内底部逐渐升高的无色（淡青可视化）CO2 沉降层
    if (poured) {
      const targetLayerH = rx.extinguishedHighCandle
        ? 162
        : (rx.extinguishedLowCandle ? 96 : 36);
      const currentLayerH = targetLayerH * clamp((pp - 0.1) / 0.72, 0, 1);

      if (currentLayerH > 2) {
        ctx.save();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.34)';
        ctx.fillRect(bkLeft + 3, bkBottom - currentLayerH, bkW - 6, currentLayerH - 2);
        ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(bkLeft + 6, bkBottom - currentLayerH);
        ctx.lineTo(bkRight - 6, bkBottom - currentLayerH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('CO₂ 沉降层', bkLeft + 10, bkBottom - 10);
        ctx.restore();
      }
    }

    // 阶梯台座（矮台 + 高台）
    ctx.save();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(450, 314, 52, 22);
    ctx.fillRect(530, 260, 52, 76);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(450, 314, 52, 22);
    ctx.strokeRect(530, 260, 52, 76);
    ctx.restore();

    // 矮蜡烛与高蜡烛实时火焰状态（保证矮先灭、高后灭！）
    const lowOut = poured && rx.extinguishedLowCandle && pp >= 0.36;
    const highOut = poured && rx.extinguishedHighCandle && pp >= 0.72;

    this.drawCandle(ctx, 476, 314, 44, !lowOut, '矮蜡烛');
    this.drawCandle(ctx, 556, 260, 54, !highOut, '高蜡烛');

    // 先后熄灭顺序醒目标签
    if (lowOut) {
      this.drawCalloutPill(ctx, 476, 236, '① 矮蜡烛先灭！', '#dc2626', '#fee2e2');
    }
    if (highOut) {
      this.drawCalloutPill(ctx, 556, 166, '② 高蜡烛后灭！', '#7c3aed', '#f3e8ff');
    } else if (lowOut && pp >= 0.85) {
      this.drawCalloutPill(ctx, 556, 166, '🔥 高蜡烛继续燃烧', '#15803d', '#dcfce7');
    }

    // 玻璃烧杯外框与高光
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bkLeft - 6, bkTop);
    ctx.lineTo(bkLeft, bkTop + 10);
    ctx.lineTo(bkLeft, bkBottom - 10);
    ctx.quadraticCurveTo(bkLeft, bkBottom, bkLeft + 10, bkBottom);
    ctx.lineTo(bkRight - 10, bkBottom);
    ctx.quadraticCurveTo(bkRight, bkBottom, bkRight, bkBottom - 10);
    ctx.lineTo(bkRight, bkTop);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bkLeft + 10, bkTop + 18);
    ctx.lineTo(bkLeft + 10, bkBottom - 16);
    ctx.stroke();

    // 烧杯下方标签
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, bkLeft + 46, 350, bkW - 92, 24, 8);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('阶梯蜡烛玻璃烧杯', bkLeft + bkW / 2, 362);
    ctx.restore();

    // 青烟粒子
    this.drawSmokes(ctx);
  }

  drawCandle(ctx, cx, baseY, height, lit, label) {
    const topY = baseY - height;
    ctx.save();
    // 蜡烛柱体
    const grad = ctx.createLinearGradient(cx - 12, 0, cx + 12, 0);
    grad.addColorStop(0, '#fffbeb');
    grad.addColorStop(0.5, '#fef3c7');
    grad.addColorStop(1, '#fde68a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, cx - 12, topY, 24, height, 4);
    ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 烛芯
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, topY);
    ctx.lineTo(cx, topY - 7);
    ctx.stroke();

    if (lit) {
      const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 13 + cx) * 2.2;
      const fx = cx + flicker * 0.5;
      const fy = topY - 19;

      // 暖光晕
      const halo = ctx.createRadialGradient(fx, fy, 3, fx, fy, 28);
      halo.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(fx, fy, 28, 0, Math.PI * 2);
      ctx.fill();

      // 外焰（橙黄）
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx, topY - 6);
      ctx.quadraticCurveTo(cx - 11, topY - 16, fx, topY - 34 + flicker * 0.4);
      ctx.quadraticCurveTo(cx + 11, topY - 16, cx, topY - 6);
      ctx.fill();

      // 内焰（亮黄白）
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(cx, topY - 8);
      ctx.quadraticCurveTo(cx - 5.5, topY - 15, fx, topY - 25);
      ctx.quadraticCurveTo(cx + 5.5, topY - 15, cx, topY - 8);
      ctx.fill();
    }

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, baseY + 13);
    ctx.restore();
  }

  drawCalloutPill(ctx, cx, cy, text, fg, bg) {
    ctx.save();
    ctx.font = 'bold 11px sans-serif';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = bg;
    roundRectPath(ctx, cx - w / 2, cy - 11, w, 22, 99);
    ctx.fill();
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  drawBubbles(ctx) {
    ctx.save();
    for (const b of this.bubbles) {
      ctx.fillStyle = `rgba(255, 255, 255, ${clamp(b.alpha, 0, 1)})`;
      ctx.strokeStyle = `rgba(56, 189, 248, ${clamp(b.alpha * 0.8, 0, 1)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSmokes(ctx) {
    ctx.save();
    for (const s of this.smokes) {
      ctx.fillStyle = `rgba(148, 163, 184, ${clamp(s.alpha, 0, 0.7)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.acidBaseLab = new AcidBaseLabGame();
});
