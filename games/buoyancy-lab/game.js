// 浮沉与密度实验室 (buoyancy-lab) - 60fps 实时浮力水箱模拟、密度塔与交互控制
import {
  BASE_WATER_ML,
  CLAY_MASS_G,
  MARBLE_MASS_G,
  MAX_SALT_SPOONS,
  LIQUIDS,
  OBJECTS,
  STATE_LABELS,
  computeSaltWaterDensity,
  computeClayHullVolume,
  getClayShapeStage,
  getSortedTowerLayers,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:buoyancy-lab';
const W = 640;
const H = 380;
const MAX_MARBLES = 14;

// 单液玻璃水箱几何常量
const TANK = {
  x: 162,
  y: 52,
  w: 312,
  h: 282,
  bottomY: 326,
  maxMl: 500,
  pxPerMl: 0.5, // 500 mL -> 250 px
};

// 多层密度塔玻璃量筒几何常量
const TOWER = {
  x: 224,
  y: 44,
  w: 192,
  h: 290,
  bottomY: 326,
  topY: 74,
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

function getObjectVisualHeight(objId, boatShape = 60) {
  switch (objId) {
    case 'foam': return 52;
    case 'wood': return 54;
    case 'ice': return 54;
    case 'egg': return 52;
    case 'clayBall': return 52;
    case 'clayBoat': return lerp(50, 56, clamp(boatShape / 100, 0, 1));
    case 'stone': return 44;
    case 'iron': return 40;
    default: return 50;
  }
}

class BuoyancyLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showForces = true;
    this.lastEventState = null;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);

    // 实时物理动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.anim = {
      objY: 160,
      objVy: 0,
      objTilt: 0,
      objVTilt: 0,
      waterMl: BASE_WATER_ML,
      waveAmp: 0,
      saltShakeTimer: 0,
      pourTimer: 0,
      pourColor: LIQUIDS.water.color,
      hasPlunged: false,
    };

    this.particles = []; // 水花、气泡、盐粒

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src) {
    return {
      tankMode: src.tankMode || 'single',
      liquid: src.liquid || 'water',
      saltSpoons: Number(src.saltSpoons) || 0,
      towerLiquids: Array.isArray(src.towerLiquids) ? [...src.towerLiquids] : [],
      activeObject: src.activeObject || null,
      boatShape: Number(src.boatShape) || 0,
      marbleCount: Number(src.marbleCount) || 0,
      testedObjects: Array.isArray(src.testedObjects) ? [...src.testedObjects] : [],
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  isTowerView() {
    const cfg = this.currentConfig();
    if (this.isSandbox) return this.lab.tankMode === 'tower';
    return cfg.scene === 'tower';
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

    this.elForceToggle = document.getElementById('force-toggle-btn');
    this.elStateBadge = document.getElementById('state-badge');
    this.elDensityBadge = document.getElementById('density-badge');
    this.elDisplacedBadge = document.getElementById('displaced-badge');

    // 控件组
    this.elCtrlSandboxMode = document.getElementById('ctrl-sandbox-mode');
    this.elSandboxModeVal = document.getElementById('sandbox-mode-val');
    this.elModeSingleBtn = document.getElementById('mode-single-btn');
    this.elModeTowerBtn = document.getElementById('mode-tower-btn');

    this.elCtrlLiquid = document.getElementById('ctrl-liquid');
    this.elLiquidVal = document.getElementById('liquid-value');
    this.elLiquidBtns = document.getElementById('liquid-buttons');

    this.elCtrlTowerPour = document.getElementById('ctrl-tower-pour');
    this.elTowerCountVal = document.getElementById('tower-count-val');
    this.elTowerPourBtns = document.getElementById('tower-pour-buttons');
    this.elTowerClearBtn = document.getElementById('tower-clear-btn');

    this.elCtrlSalt = document.getElementById('ctrl-salt');
    this.elSaltVal = document.getElementById('salt-value');
    this.elSaltAddBtn = document.getElementById('salt-add-btn');
    this.elSaltDiluteBtn = document.getElementById('salt-dilute-btn');
    this.elSaltMeterFill = document.getElementById('salt-meter-fill');

    this.elCtrlObjects = document.getElementById('ctrl-objects');
    this.elObjectGrid = document.getElementById('object-grid');
    this.elRemoveObjBtn = document.getElementById('remove-obj-btn');

    this.elCtrlClay = document.getElementById('ctrl-clay');
    this.elClayStageVal = document.getElementById('clay-stage-val');
    this.elClaySlider = document.getElementById('clay-slider');
    this.elClayDec = document.getElementById('clay-dec');
    this.elClayInc = document.getElementById('clay-inc');
    this.elClayMetrics = document.getElementById('clay-metrics');

    this.elCtrlMarbles = document.getElementById('ctrl-marbles');
    this.elMarbleVal = document.getElementById('marble-value');
    this.elMarbleAddBtn = document.getElementById('marble-add-btn');
    this.elMarbleSubBtn = document.getElementById('marble-sub-btn');
    this.elMarbleDots = document.getElementById('marble-tray-dots');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceTitle = document.getElementById('choice-title');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTele = document.getElementById('sandbox-telemetry');
    this.elTeleWeight = document.getElementById('tele-weight');
    this.elTeleBuoy = document.getElementById('tele-buoy');
    this.elTeleMaxBuoy = document.getElementById('tele-max-buoy');
    this.elTeleLevel = document.getElementById('tele-level');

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
      sound.speak(this.isSandbox ? 'sandbox' : null, cfg.question);
    });

    this.elForceToggle.addEventListener('click', () => {
      sound.playClick();
      this.toggleForceArrows();
    });

    // 沙盒容器模式
    this.elModeSingleBtn.addEventListener('click', () => this.setSandboxTankMode('single'));
    this.elModeTowerBtn.addEventListener('click', () => this.setSandboxTankMode('tower'));

    // 液体选择
    this.elLiquidBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-liquid]');
      if (!btn) return;
      this.selectLiquid(btn.dataset.liquid);
    });

    // 密度塔倒液
    this.elTowerPourBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pour]');
      if (!btn) return;
      this.pourTowerLiquid(btn.dataset.pour);
    });

    this.elTowerClearBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.towerLiquids = [];
      this.lab.activeObject = null;
      this.syncUI();
      this.setFeedback('量筒已清空，重新倒入不同液体观察分层吧！', '');
    });

    // 盐罐控制
    this.elSaltAddBtn.addEventListener('click', () => this.adjustSalt(1));
    this.elSaltDiluteBtn.addEventListener('click', () => this.adjustSalt(-1));

    // 物体托盘
    this.elObjectGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-object]');
      if (!btn) return;
      this.dropObject(btn.dataset.object);
    });

    this.elRemoveObjBtn.addEventListener('click', () => {
      sound.playClick();
      this.lab.activeObject = null;
      this.lab.marbleCount = 0;
      this.syncUI();
    });

    // 橡皮泥塑形
    this.elClaySlider.addEventListener('input', () => {
      this.setBoatShape(Number(this.elClaySlider.value), true);
    });
    this.elClayDec.addEventListener('click', () => {
      this.setBoatShape(this.lab.boatShape - 10, false);
    });
    this.elClayInc.addEventListener('click', () => {
      this.setBoatShape(this.lab.boatShape + 10, false);
    });

    // 弹珠载重
    this.elMarbleAddBtn.addEventListener('click', () => this.adjustMarbles(1));
    this.elMarbleSubBtn.addEventListener('click', () => this.adjustMarbles(-1));

    // 科学结论选项
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.syncUI();
    });

    // 提交、提示、重置、下一关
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

    // 键盘无障碍与快捷操作
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      const inRange = tag === 'INPUT' && document.activeElement.type === 'range';

      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        sound.playClick();
        this.toggleForceArrows();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.resetCurrent();
        return;
      }
      if ((e.key === 'h' || e.key === 'H') && !this.isSandbox) {
        e.preventDefault();
        this.showHint();
        return;
      }
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (!this.isSandbox) {
          e.preventDefault();
          if (this.solved && this.levelIdx < LEVELS.length - 1) {
            this.loadLevel(this.levelIdx + 1, true);
          } else {
            this.verifyMission();
          }
        }
        return;
      }

      if (inRange) return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        if (!this.elCtrlClay.hidden) {
          e.preventDefault();
          this.setBoatShape(this.lab.boatShape + delta * 5, false);
        } else if (!this.elCtrlSalt.hidden) {
          e.preventDefault();
          this.adjustSalt(delta);
        } else if (!this.elCtrlLiquid.hidden) {
          e.preventDefault();
          const liqs = this.currentConfig().availableLiquids || ['oil', 'water', 'saltwater', 'honey'];
          const idx = Math.max(0, liqs.indexOf(this.lab.liquid));
          const next = liqs[(idx + delta + liqs.length) % liqs.length];
          this.selectLiquid(next);
        }
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !this.elCtrlMarbles.hidden) {
        e.preventDefault();
        this.adjustMarbles(e.key === 'ArrowUp' ? 1 : -1);
      }
    });
  }

  toggleForceArrows() {
    this.showForces = !this.showForces;
    this.elForceToggle.classList.toggle('active', this.showForces);
    this.elForceToggle.setAttribute('aria-pressed', String(this.showForces));
    this.elForceToggle.textContent = this.showForces
      ? '⬆️⬇️ 受力矢量箭头：开'
      : '⬆️⬇️ 受力矢量箭头：关';
  }

  renderNav() {
    // 顶部总星数
    const totalStars = Object.values(this.progress).reduce((a, b) => a + b, 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    // 3 大篇章 + 自由实验台标签
    const activeChapter = this.isSandbox ? -1 : LEVELS[this.levelIdx].chapter;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn' + (ch.id === activeChapter ? ' active' : '');
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}篇 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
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

    // 关卡直选条 / 沙盒预设条
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      this.elLevelStrip.setAttribute('aria-label', '自由实验趣味预设');
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          sound.playSplash(false);
          this.lab = {
            ...this.cloneState(SANDBOX_MODE.initialState),
            ...preset.state,
            testedObjects: preset.state.activeObject ? [preset.state.activeObject] : [],
          };
          this.triggerObjectPlunge();
          this.syncUI();
          this.setFeedback(`💡 ${preset.tip}`, 'warn');
        });
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    this.elLevelStrip.setAttribute('aria-label', '当前篇章关卡直选');
    const chapterLevels = LEVELS.filter((lv) => lv.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv-pill' + (idx === this.levelIdx ? ' active' : '');
      const starText = stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      btn.innerHTML = `<span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span><span class="lv-stars">${starText}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, true);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  loadLevel(idx, announceChapter = false) {
    const prevChapter = this.isSandbox ? -1 : LEVELS[this.levelIdx]?.chapter;
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = this.cloneState(level.initialState);
    this.particles = [];
    this.lastEventState = null;

    sound.stopVoice();
    this.snapPhysicsToEquilibrium();
    this.buildDynamicControls();
    this.renderNav();
    this.syncUI();

    this.elScienceCard.hidden = true;
    this.setFeedback('观察玻璃水箱里的实时物理现象，完成实验后点击“验证实验结果”！', '');

    if (announceChapter && level.chapter !== prevChapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  openSandbox() {
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.particles = [];
    this.lastEventState = null;

    sound.stopVoice();
    this.snapPhysicsToEquilibrium();
    this.buildDynamicControls();
    this.renderNav();
    this.syncUI();

    this.elScienceCard.hidden = true;
    this.setFeedback('自由实验台：试试加盐浮鸡蛋、切换四层密度塔，或者把橡皮泥船放进浓盐水里多装几颗弹珠！', '');
    sound.speak('sandbox');
  }

  resetCurrent() {
    sound.playClick();
    if (this.isSandbox) {
      this.openSandbox();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  buildDynamicControls() {
    const cfg = this.currentConfig();

    // 液体选择按钮
    const liqIds = cfg.availableLiquids || ['oil', 'water', 'saltwater', 'honey'];
    this.elLiquidBtns.innerHTML = '';
    this.elLiquidBtns.className = `seg-group ${liqIds.length === 4 ? 'four' : ''}`;
    for (const id of liqIds) {
      const liq = LIQUIDS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.liquid = id;
      btn.textContent = `${liq.emoji} ${liq.shortName}`;
      this.elLiquidBtns.appendChild(btn);
    }

    // 密度塔倒液按钮
    const towerIds = cfg.availableTowerLiquids || ['honey', 'water', 'saltwater', 'oil'];
    this.elTowerPourBtns.innerHTML = '';
    this.elTowerPourBtns.className = `seg-group ${towerIds.length === 4 ? 'four' : ''}`;
    for (const id of towerIds) {
      const liq = LIQUIDS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.pour = id;
      btn.textContent = `${liq.emoji} 倒${liq.shortName}`;
      this.elTowerPourBtns.appendChild(btn);
    }

    // 物体托盘按钮
    const objIds = cfg.availableObjects || [];
    this.elObjectGrid.innerHTML = '';
    for (const id of objIds) {
      const obj = OBJECTS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'object-btn';
      btn.dataset.object = id;
      btn.innerHTML = `<span class="obj-emoji">${obj.emoji}</span><span>${obj.name}</span><span class="obj-tested-dot" hidden>已测</span>`;
      this.elObjectGrid.appendChild(btn);
    }

    // 科学结论选择题
    this.elChoiceList.innerHTML = '';
    if (Array.isArray(cfg.choices) && cfg.choices.length > 0) {
      this.elChoiceTitle.textContent = cfg.goal?.requiredTowerPrediction
        ? '🎯 勾选物体在密度塔中的停留位置'
        : '🔎 选出正确的科学结论';
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.dataset.choice = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        this.elChoiceList.appendChild(btn);
      }
    }
  }

  setSandboxTankMode(mode) {
    if (!this.isSandbox) return;
    sound.playClick();
    this.lab.tankMode = mode;
    if (mode === 'tower' && this.lab.towerLiquids.length === 0) {
      this.lab.towerLiquids = ['oil', 'water', 'saltwater', 'honey'];
    }
    this.triggerObjectPlunge();
    this.syncUI();
  }

  selectLiquid(liquidId) {
    if (!LIQUIDS[liquidId]) return;
    sound.playLiquidPour();
    this.lab.liquid = liquidId;
    if (liquidId !== 'saltwater') {
      this.lab.saltSpoons = 0;
    }
    this.anim.waveAmp = this.reducedMotion ? 0 : 5.5;
    this.syncUI();
  }

  pourTowerLiquid(liquidId) {
    if (!LIQUIDS[liquidId]) return;
    if (this.lab.towerLiquids.includes(liquidId)) {
      sound.playClick();
      this.setFeedback(`${LIQUIDS[liquidId].name}已经倒进量筒啦，换另一种液体试试！`, '');
      return;
    }
    sound.playLiquidPour();
    this.lab.towerLiquids.push(liquidId);
    this.anim.pourTimer = this.reducedMotion ? 0 : 0.45;
    this.anim.pourColor = LIQUIDS[liquidId].color;
    this.anim.waveAmp = this.reducedMotion ? 0 : 4.5;
    this.syncUI();
  }

  adjustSalt(delta) {
    const next = clamp(this.lab.saltSpoons + delta, 0, MAX_SALT_SPOONS);
    if (next === this.lab.saltSpoons) {
      sound.playClick();
      if (delta > 0) {
        this.setFeedback('盐水已经达到饱和浓度（1.25 g/cm³），不能继续溶解更多食盐啦！', 'warn');
      } else {
        this.setFeedback('现在已经是纯净清水（1.00 g/cm³）啦！', '');
      }
      return;
    }
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.liquid = 'saltwater';
    this.lab.saltSpoons = next;

    if (delta > 0) {
      sound.playSaltSprinkle();
      this.anim.saltShakeTimer = this.reducedMotion ? 0 : 0.48;
      this.spawnSaltCrystals();
    } else {
      sound.playLiquidPour();
      this.anim.waveAmp = this.reducedMotion ? 0 : 3.5;
    }

    const nextSnap = computeLabSnapshot(this.lab);
    if (this.lab.activeObject === 'egg' && prevSnap.buoyancy?.state !== nextSnap.buoyancy?.state) {
      if (nextSnap.buoyancy.state === 'suspend') {
        this.setFeedback('⚖️ 哇！生鸡蛋不沉也不浮，稳稳悬浮在盐水正中间了！', 'ok');
      } else if (nextSnap.buoyancy.state === 'float' && prevSnap.buoyancy?.state !== 'float') {
        this.setFeedback('🎈 奇迹发生！盐水密度超过了鸡蛋，生鸡蛋浮出水面啦！', 'ok');
        sound.playSplash(false);
        this.spawnSplash(this.getTankSurfaceY(nextSnap.waterLevelMl), false);
      }
    }
    this.syncUI();
  }

  dropObject(objId) {
    if (!OBJECTS[objId]) return;
    this.lab.activeObject = objId;
    if (!this.lab.testedObjects.includes(objId)) {
      this.lab.testedObjects.push(objId);
    }
    if (objId !== 'clayBoat') {
      this.lab.marbleCount = 0;
    }
    const snap = computeLabSnapshot(this.lab);
    const heavy = snap.buoyancy ? snap.buoyancy.state === 'sink' : false;
    sound.playSplash(heavy);
    this.triggerObjectPlunge();
    this.syncUI();
  }

  setBoatShape(value, fromSlider = false) {
    const next = clamp(Math.round(value), 0, 100);
    if (next === this.lab.boatShape && !fromSlider) return;
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.boatShape = next;
    const now = performance.now();
    if (!fromSlider || now - (this._lastSquish || 0) > 130) {
      sound.playClaySquish();
      this._lastSquish = now;
    }
    const nextSnap = computeLabSnapshot(this.lab);
    if (prevSnap.buoyancy?.state === 'sink' && nextSnap.buoyancy?.state === 'float') {
      this.anim.waveAmp = this.reducedMotion ? 0 : 6;
      this.spawnSplash(this.getTankSurfaceY(nextSnap.waterLevelMl), false);
      this.setFeedback('⛵ 橡皮泥船排开水的体积变大，成功浮出水面啦！', 'ok');
    } else if (prevSnap.buoyancy?.state === 'float' && nextSnap.buoyancy?.state === 'sink') {
      this.spawnBubbles(TANK.x + TANK.w / 2, this.anim.objY, 8);
      this.setFeedback('⬇️ 船舱变小、排水体积不够啦，橡皮泥沉入水底！', 'warn');
    }
    this.syncUI();
  }

  adjustMarbles(delta) {
    const next = clamp(this.lab.marbleCount + delta, 0, MAX_MARBLES);
    if (next === this.lab.marbleCount) {
      sound.playClick();
      return;
    }
    const prevSnap = computeLabSnapshot(this.lab);
    this.lab.marbleCount = next;
    if (delta > 0) {
      sound.playMarblePlink();
      this.anim.objVy += 22;
      this.anim.objVTilt += (Math.random() - 0.5) * 0.4;
      this.anim.waveAmp = this.reducedMotion ? 0 : Math.min(7, this.anim.waveAmp + 2.8);
    } else {
      sound.playClick();
      this.anim.objVy -= 16;
    }
    const nextSnap = computeLabSnapshot(this.lab);
    if (prevSnap.buoyancy?.state === 'float' && nextSnap.buoyancy?.state === 'sink') {
      sound.playSplash(true);
      this.spawnBubbles(TANK.x + TANK.w / 2, this.anim.objY, 12);
      this.setFeedback('💦 哎呀超载进水啦！总重力超过了小船的最大浮力，试试把船捏得更宽更深！', 'err');
    } else if (prevSnap.buoyancy?.state === 'sink' && nextSnap.buoyancy?.state === 'float') {
      this.setFeedback('⛵ 减轻载重后，橡皮泥船重新浮出水面啦！', 'ok');
    }
    this.syncUI();
  }

  verifyMission() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, level);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(res.feedback, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(level.id, stars);
    this.renderNav();
    sound.playWin();
    this.spawnCelebrationSparkles();

    const starIcons = '⭐'.repeat(stars);
    this.setFeedback(`${starIcons} ${res.feedback}`, 'ok');

    // 展示科学原理卡
    this.elScienceTitle.textContent = level.scienceCard.title;
    this.elScienceBody.textContent = level.scienceCard.body;
    this.elScienceFormula.textContent = level.scienceCard.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1
      ? '下一关 ➔'
      : '🎉 去自由实验台畅玩 ➔';
    this.elScienceCard.hidden = false;

    if (level.id === 5) {
      sound.speak('salt_egg');
    } else if (level.id === 9 || level.id === 12) {
      sound.speak('clay_boat');
    } else {
      sound.speak('win');
    }
  }

  showHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
    sound.speak('hint', level.hint);
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box' + (kind ? ` ${kind}` : '');
  }

  syncUI() {
    const cfg = this.currentConfig();
    const controls = new Set(cfg.controls || []);
    const towerMode = this.isTowerView();
    const snap = computeLabSnapshot(this.lab);

    // 题目与关卡标签
    this.elQuestion.textContent = cfg.question;
    if (this.isSandbox) {
      this.elLevelTag.textContent = '🧪 自由探索';
      this.elLevelTag.className = 'level-tag sandbox';
    } else {
      this.elLevelTag.textContent = `第 ${cfg.id} / ${LEVELS.length} 关`;
      this.elLevelTag.className = 'level-tag';
    }

    // 控件显隐控制
    this.elCtrlSandboxMode.hidden = !this.isSandbox;
    this.elCtrlLiquid.hidden = !(controls.has('liquidSelect') && !towerMode);
    this.elCtrlTowerPour.hidden = !(
      (controls.has('towerPour') || (this.isSandbox && towerMode))
    );
    this.elCtrlSalt.hidden = !(
      controls.has('saltShaker') && !towerMode && (!this.isSandbox || this.lab.liquid === 'saltwater')
    );
    this.elCtrlObjects.hidden = !controls.has('objectTray');
    this.elRemoveObjBtn.hidden = !(this.isSandbox && this.lab.activeObject);

    const showBoatControls = this.lab.activeObject === 'clayBoat' && !towerMode;
    this.elCtrlClay.hidden = !(controls.has('clayShape') && showBoatControls);
    this.elCtrlMarbles.hidden = !(controls.has('marbleLoader') && showBoatControls);
    this.elCtrlChoice.hidden = !controls.has('choice');

    this.elSandboxTele.hidden = !this.isSandbox;
    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elHelperRow.classList.toggle('single', this.isSandbox);

    // 沙盒容器切换高亮
    if (this.isSandbox) {
      this.elModeSingleBtn.classList.toggle('active', !towerMode);
      this.elModeTowerBtn.classList.toggle('active', towerMode);
      this.elSandboxModeVal.textContent = towerMode ? '四层密度塔' : '单液实验箱';
    }

    // 液体选择高亮
    if (!this.elCtrlLiquid.hidden) {
      const liq = LIQUIDS[this.lab.liquid] || LIQUIDS.water;
      this.elLiquidVal.textContent = `${liq.name} ${snap.fluidDensity.toFixed(2)} g/cm³`;
      this.elLiquidBtns.querySelectorAll('[data-liquid]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.liquid === this.lab.liquid);
      });
    }

    // 密度塔倒液状态
    if (!this.elCtrlTowerPour.hidden) {
      const targetTotal = (cfg.availableTowerLiquids || ['oil', 'water', 'saltwater', 'honey']).length;
      this.elTowerCountVal.textContent = `已倒 ${this.lab.towerLiquids.length} / ${targetTotal} 层`;
      this.elTowerPourBtns.querySelectorAll('[data-pour]').forEach((btn) => {
        const poured = this.lab.towerLiquids.includes(btn.dataset.pour);
        btn.classList.toggle('poured', poured);
      });
    }

    // 盐水控件状态
    if (!this.elCtrlSalt.hidden) {
      const rho = computeSaltWaterDensity(this.lab.saltSpoons);
      this.elSaltVal.textContent = `已加 ${this.lab.saltSpoons} 勺 · ${rho.toFixed(2)} g/cm³`;
      const pct = clamp(((rho - 1.00) / 0.25) * 100, 0, 100);
      this.elSaltMeterFill.style.width = `${pct.toFixed(1)}%`;
    }

    // 物体托盘高亮与已测标记
    if (!this.elCtrlObjects.hidden) {
      this.elObjectGrid.querySelectorAll('[data-object]').forEach((btn) => {
        const id = btn.dataset.object;
        btn.classList.toggle('active', this.lab.activeObject === id);
        const dot = btn.querySelector('.obj-tested-dot');
        if (dot) dot.hidden = !this.lab.testedObjects.includes(id);
      });
    }

    // 橡皮泥塑形控件
    if (!this.elCtrlClay.hidden) {
      const stage = getClayShapeStage(this.lab.boatShape);
      const hullVol = computeClayHullVolume(this.lab.boatShape);
      this.elClaySlider.value = String(this.lab.boatShape);
      this.elClayStageVal.textContent = stage.label;
      this.elClayMetrics.textContent = `橡皮泥质量恒定 ${CLAY_MASS_G} g · 船舱排开空间 ${hullVol.toFixed(0)} cm³`;
    }

    // 弹珠货舱控件
    if (!this.elCtrlMarbles.hidden) {
      const cargoG = this.lab.marbleCount * MARBLE_MASS_G;
      this.elMarbleVal.textContent = `${this.lab.marbleCount} 颗 · +${cargoG} g`;
      this.elMarbleDots.innerHTML = '';
      if (this.lab.marbleCount === 0) {
        this.elMarbleDots.innerHTML = '<span class="marble-dot-empty">货舱空载，点击“+ 放弹珠”测试载重极限</span>';
      } else {
        for (let i = 0; i < this.lab.marbleCount; i++) {
          const d = document.createElement('span');
          d.className = 'marble-dot';
          this.elMarbleDots.appendChild(d);
        }
      }
    }

    // 选择题高亮
    if (!this.elCtrlChoice.hidden) {
      this.elChoiceList.querySelectorAll('[data-choice]').forEach((btn) => {
        const active = btn.dataset.choice === this.lab.selectedChoice;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', String(active));
      });
    }

    // 舞台状态胶囊
    if (towerMode) {
      if (snap.towerLayer && snap.object) {
        this.elStateBadge.className = 'status-pill state-suspend';
        this.elStateBadge.textContent = `📍 ${snap.towerLayer.label}`;
        this.elDensityBadge.textContent = `${snap.object.name} ${snap.buoyancy.effectiveDensity.toFixed(2)} g/cm³`;
      } else {
        this.elStateBadge.className = 'status-pill state-idle';
        this.elStateBadge.textContent = `🌈 彩虹塔 ${this.lab.towerLiquids.length} 层`;
        this.elDensityBadge.textContent = '按密度由大到小分层';
      }
      this.elDisplacedBadge.textContent = '多层液体浮沉';
    } else if (snap.buoyancy && snap.object) {
      const st = STATE_LABELS[snap.buoyancy.state];
      this.elStateBadge.className = `status-pill state-${st.id}`;
      this.elStateBadge.textContent = st.badge;
      this.elDensityBadge.textContent = `物 ${snap.buoyancy.effectiveDensity.toFixed(2)} / 液 ${snap.fluidDensity.toFixed(2)} g/cm³`;
      this.elDisplacedBadge.textContent = `排水 +${snap.buoyancy.displacedMl.toFixed(0)} mL`;
    } else {
      this.elStateBadge.className = 'status-pill state-idle';
      this.elStateBadge.textContent = '⏳ 请投放物体';
      this.elDensityBadge.textContent = `液体 ${snap.fluidDensity.toFixed(2)} g/cm³`;
      this.elDisplacedBadge.textContent = '排水 +0 mL';
    }

    // 沙盒仪表盘读数
    if (this.isSandbox) {
      if (snap.buoyancy) {
        this.elTeleWeight.textContent = `${snap.buoyancy.weightN.toFixed(2)} N`;
        this.elTeleBuoy.textContent = `${snap.buoyancy.actualBuoyancyN.toFixed(2)} N`;
        this.elTeleMaxBuoy.textContent = `${snap.buoyancy.maxBuoyancyN.toFixed(2)} N`;
      } else {
        this.elTeleWeight.textContent = '0.00 N';
        this.elTeleBuoy.textContent = '0.00 N';
        this.elTeleMaxBuoy.textContent = '0.00 N';
      }
      this.elTeleLevel.textContent = towerMode ? `${this.lab.towerLiquids.length} 层` : `${snap.waterLevelMl.toFixed(0)} mL`;
    }
  }

  // ==================== 物理动画与粒子系统 ====================

  getTankSurfaceY(waterLevelMl) {
    return TANK.bottomY - clamp(waterLevelMl, 0, TANK.maxMl) * TANK.pxPerMl;
  }

  getTargetObjectY(snap) {
    if (!snap.object) return TANK.y + 40;

    if (this.isTowerView()) {
      const layers = getSortedTowerLayers(this.lab.towerLiquids);
      const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
      if (layers.length === 0) {
        return TOWER.bottomY - objH / 2 - 4;
      }
      const totalH = TOWER.bottomY - TOWER.topY;
      const layerH = Math.min(62, totalH / Math.max(3, layers.length));
      const stackHeight = layerH * layers.length;
      const topSurfaceY = TOWER.bottomY - stackHeight;
      const pos = snap.towerLayer;
      if (!pos || pos.position === 'bottom') {
        return TOWER.bottomY - objH / 2 - 4;
      }
      if (pos.position === 'surface') {
        const sub = clamp(snap.buoyancy.effectiveDensity / layers[0].density, 0.2, 0.85);
        return topSurfaceY + (sub - 0.5) * objH;
      }
      if (pos.position === 'interface') {
        return topSurfaceY + pos.layerIndex * layerH;
      }
      return topSurfaceY + (pos.layerIndex + 0.5) * layerH;
    }

    const surfaceY = this.getTankSurfaceY(snap.waterLevelMl);
    const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
    const b = snap.buoyancy;

    if (b.state === 'float') {
      // 物体精确按 submergedRatio 比例浸入液面下方
      const targetCenter = surfaceY + (b.submergedRatio - 0.5) * objH;
      return clamp(targetCenter, TANK.y + objH / 2 + 4, TANK.bottomY - objH / 2 - 4);
    }
    if (b.state === 'suspend') {
      // 稳稳悬浮在水箱水体中央
      const midWaterY = (surfaceY + TANK.bottomY) * 0.5;
      return clamp(midWaterY, surfaceY + objH / 2 + 8, TANK.bottomY - objH / 2 - 12);
    }
    // 沉底：紧贴玻璃水箱底面
    return TANK.bottomY - objH / 2 - 3;
  }

  snapPhysicsToEquilibrium() {
    const snap = computeLabSnapshot(this.lab);
    this.anim.waterMl = snap.waterLevelMl;
    this.anim.objY = this.getTargetObjectY(snap);
    this.anim.objVy = 0;
    this.anim.objTilt = 0;
    this.anim.objVTilt = 0;
    this.anim.waveAmp = 0;
    this.anim.hasPlunged = true;
  }

  triggerObjectPlunge() {
    const snap = computeLabSnapshot(this.lab);
    if (this.reducedMotion) {
      this.snapPhysicsToEquilibrium();
      return;
    }
    const surfaceY = this.isTowerView() ? TOWER.topY - 12 : this.getTankSurfaceY(BASE_WATER_ML) - 48;
    this.anim.objY = Math.max(40, surfaceY);
    this.anim.objVy = 140;
    this.anim.objTilt = (Math.random() - 0.5) * 0.14;
    this.anim.objVTilt = (Math.random() - 0.5) * 0.35;
    this.anim.waveAmp = 7.5;
    this.anim.hasPlunged = false;
  }

  spawnSplash(surfaceY, heavy = false) {
    if (this.reducedMotion) return;
    const cx = this.isTowerView() ? TOWER.x + TOWER.w / 2 : TANK.x + TANK.w / 2;
    const count = heavy ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.particles.push({
        kind: 'drop',
        x: cx + (Math.random() - 0.5) * 44,
        y: surfaceY,
        vx: side * (25 + Math.random() * (heavy ? 85 : 55)),
        vy: -(75 + Math.random() * (heavy ? 115 : 75)),
        r: 2.5 + Math.random() * 2.5,
        life: 0.55 + Math.random() * 0.3,
        maxLife: 0.85,
        color: '#bae6fd',
      });
    }
  }

  spawnBubbles(x, y, count = 8) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: 'bubble',
        x: x + (Math.random() - 0.5) * 48,
        y: y + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 18,
        vy: -(38 + Math.random() * 44),
        r: 2 + Math.random() * 3.5,
        life: 0.8 + Math.random() * 0.6,
        maxLife: 1.4,
      });
    }
  }

  spawnSaltCrystals() {
    if (this.reducedMotion) return;
    const cx = TANK.x + TANK.w / 2 + 24;
    for (let i = 0; i < 20; i++) {
      this.particles.push({
        kind: 'salt',
        x: cx + (Math.random() - 0.5) * 32,
        y: TANK.y - 12 + Math.random() * 22,
        vx: (Math.random() - 0.5) * 34,
        vy: 55 + Math.random() * 65,
        r: 1.8 + Math.random() * 1.8,
        life: 0.9 + Math.random() * 0.5,
        maxLife: 1.4,
      });
    }
  }

  spawnCelebrationSparkles() {
    if (this.reducedMotion) return;
    const colors = ['#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fb7185'];
    for (let i = 0; i < 26; i++) {
      const ang = (Math.PI * 2 * i) / 26;
      const spd = 70 + Math.random() * 110;
      this.particles.push({
        kind: 'sparkle',
        x: W * 0.5,
        y: H * 0.42,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        r: 3 + Math.random() * 3,
        life: 0.95 + Math.random() * 0.35,
        maxLife: 1.3,
        color: colors[i % colors.length],
      });
    }
  }

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.stepPhysics(dt);
      this.renderCanvas();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stepPhysics(dt) {
    this.time += dt;
    const snap = computeLabSnapshot(this.lab);

    // 水位平滑动画
    this.anim.waterMl = lerp(this.anim.waterMl, snap.waterLevelMl, this.reducedMotion ? 1 : Math.min(1, dt * 8));
    this.anim.waveAmp *= Math.exp(-dt * 2.4);
    if (this.anim.saltShakeTimer > 0) this.anim.saltShakeTimer = Math.max(0, this.anim.saltShakeTimer - dt);
    if (this.anim.pourTimer > 0) this.anim.pourTimer = Math.max(0, this.anim.pourTimer - dt);

    // 物体浮沉弹簧阻尼运动
    if (snap.object) {
      const targetY = this.getTargetObjectY(snap);
      const surfaceY = this.isTowerView() ? TOWER.topY + 24 : this.getTankSurfaceY(this.anim.waterMl);

      if (this.reducedMotion) {
        this.anim.objY = targetY;
        this.anim.objVy = 0;
        this.anim.objTilt = snap.buoyancy?.state === 'sink' && snap.object.id === 'clayBoat' ? 0.16 : 0;
      } else {
        // 入水瞬间激起水花
        if (!this.anim.hasPlunged && this.anim.objY >= surfaceY - 8) {
          this.anim.hasPlunged = true;
          const heavy = snap.buoyancy?.state === 'sink';
          this.spawnSplash(surfaceY, heavy);
          if (heavy) {
            const cx = this.isTowerView() ? TOWER.x + TOWER.w / 2 : TANK.x + TANK.w / 2;
            this.spawnBubbles(cx, surfaceY + 24, 9);
          }
        }

        const isHoney = !this.isTowerView() && this.lab.liquid === 'honey';
        const stiffness = isHoney ? 14 : 26;
        const damping = isHoney ? 6.5 : 4.2;

        const force = (targetY - this.anim.objY) * stiffness;
        this.anim.objVy += force * dt;
        this.anim.objVy *= Math.exp(-damping * dt);
        this.anim.objY += this.anim.objVy * dt;

        // 触底限制与轻微回弹
        const objH = getObjectVisualHeight(snap.object.id, this.lab.boatShape);
        const floorY = (this.isTowerView() ? TOWER.bottomY : TANK.bottomY) - objH / 2 - 3;
        if (this.anim.objY > floorY) {
          this.anim.objY = floorY;
          if (this.anim.objVy > 35) {
            this.anim.objVy = -this.anim.objVy * 0.22;
          } else {
            this.anim.objVy = 0;
          }
        }

        // 漂浮倾角微摆（沉船时略微倾斜）
        const targetTilt = snap.object.id === 'clayBoat' && snap.buoyancy?.state === 'sink'
          ? 0.17
          : (snap.buoyancy?.state === 'float' ? Math.sin(this.time * 2.1) * 0.032 : 0);
        this.anim.objVTilt += (targetTilt - this.anim.objTilt) * 18 * dt;
        this.anim.objVTilt *= Math.exp(-5 * dt);
        this.anim.objTilt += this.anim.objVTilt * dt;
      }
    }

    // 更新粒子
    const minSurfaceY = this.isTowerView() ? TOWER.topY : this.getTankSurfaceY(this.anim.waterMl);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'drop' || p.kind === 'sparkle') {
        p.vy += 320 * dt;
      } else if (p.kind === 'salt') {
        p.vy = lerp(p.vy, 42, dt * 3);
        p.vx += Math.sin(this.time * 10 + i) * 12 * dt;
      } else if (p.kind === 'bubble') {
        p.vx += Math.sin(this.time * 8 + i) * 18 * dt;
        if (p.y < minSurfaceY + 4) {
          this.particles.splice(i, 1);
          continue;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  // ==================== Canvas 绘制 ====================

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    this.drawLabBackground(ctx);

    const snap = computeLabSnapshot(this.lab);
    if (this.isTowerView()) {
      this.drawDensityTowerScene(ctx, snap);
    } else {
      this.drawSingleTankScene(ctx, snap);
    }

    this.drawParticles(ctx);
  }

  drawLabBackground(ctx) {
    // 实验室清爽浅蓝墙壁渐变
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f0f9ff');
    bg.addColorStop(0.84, '#e0f2fe');
    bg.addColorStop(1, '#dbeafe');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 淡雅坐标方格线
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 24; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 336);
      ctx.stroke();
    }
    for (let y = 24; y < 336; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 实验台木质桌面
    const desk = ctx.createLinearGradient(0, 332, 0, H);
    desk.addColorStop(0, '#e2e8f0');
    desk.addColorStop(0.18, '#cbd5e1');
    desk.addColorStop(1, '#94a3b8');
    ctx.fillStyle = desk;
    ctx.fillRect(0, 332, W, H - 332);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillRect(0, 332, W, 3);
  }

  drawSingleTankScene(ctx, snap) {
    const liq = LIQUIDS[snap.liquidId] || LIQUIDS.water;
    const surfaceY = this.getTankSurfaceY(this.anim.waterMl);
    const baseSurfaceY = this.getTankSurfaceY(BASE_WATER_ML);

    // 1. 左侧：实时密度对比尺
    this.drawDensityGauge(ctx, snap);

    // 2. 水箱底部柔和阴影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.beginPath();
    ctx.ellipse(TANK.x + TANK.w / 2, TANK.y + TANK.h + 6, TANK.w * 0.49, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. 玻璃水箱内背景
    ctx.save();
    roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();
    ctx.clip();

    // 4. 液体层（带波形液面与透光渐变）
    this.drawLiquidBody(ctx, TANK.x, surfaceY, TANK.w, TANK.y + TANK.h - surfaceY, liq, snap.saltSpoons);

    // 5. 盐水闪亮溶解晶粒（盐水时可见微弱晶体）
    if (snap.liquidId === 'saltwater' && snap.saltSpoons > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      const count = snap.saltSpoons * 6;
      for (let i = 0; i < count; i++) {
        const sx = TANK.x + 18 + ((i * 53 + 17) % (TANK.w - 36));
        const sy = surfaceY + 14 + ((i * 37 + Math.sin(this.time * 1.6 + i) * 6) % Math.max(20, TANK.bottomY - surfaceY - 22));
        ctx.beginPath();
        ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. 原始 300 mL 基准虚线
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(TANK.x + 8, baseSurfaceY);
    ctx.lineTo(TANK.x + TANK.w - 8, baseSurfaceY);
    ctx.stroke();
    ctx.restore();

    // 7. 绘制当前实验物体
    if (snap.object) {
      const bob = (!this.reducedMotion && snap.buoyancy?.state === 'float')
        ? Math.sin(this.time * 2.8) * (1.8 + this.anim.waveAmp * 0.4)
        : ((!this.reducedMotion && snap.buoyancy?.state === 'suspend') ? Math.sin(this.time * 1.9) * 2.4 : 0);

      const cx = TANK.x + TANK.w / 2;
      const cy = this.anim.objY + bob;
      this.drawObject(ctx, snap.object, cx, cy, this.anim.objTilt, snap);

      // 8. 液面折射前波覆盖（让浸入水下部分显得真实泡在水中）
      ctx.fillStyle = liq.color;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(TANK.x, surfaceY, TANK.w, TANK.y + TANK.h - surfaceY);
      ctx.globalAlpha = 1;
    }

    // 9. 玻璃反光高光条
    const shine = ctx.createLinearGradient(TANK.x, 0, TANK.x + 30, 0);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shine;
    ctx.fillRect(TANK.x + 6, TANK.y + 8, 22, TANK.h - 16);

    ctx.restore();

    // 10. 玻璃水箱外边框与刻度线
    roundRectPath(ctx, TANK.x, TANK.y, TANK.w, TANK.h, 14);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 顶部玻璃杯口唇边
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(TANK.x - 4, TANK.y + 2);
    ctx.lineTo(TANK.x + TANK.w + 4, TANK.y + 2);
    ctx.stroke();

    // 11. 水箱右侧 mL 刻度与动态液面标尺
    this.drawTankGraduations(ctx, surfaceY, snap);

    // 12. 盐罐撒盐动画提示
    if (this.anim.saltShakeTimer > 0) {
      this.drawSaltShakerAnim(ctx);
    }

    // 13. 受力矢量箭头（画在玻璃最上层，确保永不被遮挡）
    if (this.showForces && snap.object && snap.buoyancy) {
      const cx = TANK.x + TANK.w / 2;
      this.drawForceVectors(ctx, cx, this.anim.objY, snap);
    }

    // 14. 右侧受力与水位读数卡
    this.drawRightHudCard(ctx, snap);
  }

  drawLiquidBody(ctx, x, surfaceY, w, h, liq, saltSpoons = 0) {
    if (h <= 0) return;
    const grad = ctx.createLinearGradient(0, surfaceY, 0, surfaceY + h);
    grad.addColorStop(0, liq.color);
    grad.addColorStop(1, liq.deepColor);

    ctx.beginPath();
    ctx.moveTo(x, surfaceY + h);
    ctx.lineTo(x, surfaceY);

    const amp = this.reducedMotion ? 0 : 1.6 + this.anim.waveAmp;
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const px = x + (w * i) / steps;
      const wave = Math.sin(this.time * 3.4 + i * 0.48) * amp
        + Math.cos(this.time * 2.1 - i * 0.3) * (amp * 0.4);
      ctx.lineTo(px, surfaceY + wave);
    }

    ctx.lineTo(x + w, surfaceY + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 顶部弯液面亮边
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const px = x + (w * i) / steps;
      const wave = Math.sin(this.time * 3.4 + i * 0.48) * amp
        + Math.cos(this.time * 2.1 - i * 0.3) * (amp * 0.4);
      if (i === 0) ctx.moveTo(px, surfaceY + wave);
      else ctx.lineTo(px, surfaceY + wave);
    }
    ctx.strokeStyle = liq.surfaceColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // 液体标签水印
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    const label = liq.id === 'saltwater'
      ? `🧂 盐水 (${computeSaltWaterDensity(saltSpoons).toFixed(2)} g/cm³)`
      : `${liq.emoji} ${liq.name} (${liq.density.toFixed(2)} g/cm³)`;
    ctx.fillText(label, x + 12, TANK.bottomY - 8);
  }

  drawTankGraduations(ctx, surfaceY, snap) {
    const rightX = TANK.x + TANK.w;
    ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'right';

    for (let ml = 50; ml <= 500; ml += 25) {
      const y = this.getTankSurfaceY(ml);
      const major = ml % 100 === 0;
      const mid = ml % 50 === 0;
      const tickLen = major ? 16 : (mid ? 11 : 6);
      ctx.strokeStyle = major ? 'rgba(15, 23, 42, 0.52)' : 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(rightX - tickLen, y);
      ctx.lineTo(rightX - 2, y);
      ctx.stroke();

      if (major) {
        ctx.fillStyle = '#334155';
        ctx.fillText(`${ml}`, rightX - 20, y + 3.5);
      }
    }

    // 当前实时液面红色/蓝色刻度指针
    const disp = snap.buoyancy ? snap.buoyancy.displacedMl : 0;
    const tagText = disp > 0
      ? `${snap.waterLevelMl.toFixed(0)} mL (+${disp.toFixed(0)})`
      : `${snap.waterLevelMl.toFixed(0)} mL`;

    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(rightX + 3, surfaceY);
    ctx.lineTo(rightX + 12, surfaceY - 5);
    ctx.lineTo(rightX + 12, surfaceY + 5);
    ctx.closePath();
    ctx.fill();

    const pillW = 114;
    const pillX = rightX + 13;
    const pillY = clamp(surfaceY - 12, 54, 304);
    roundRectPath(ctx, pillX, pillY, pillW, 24, 8);
    ctx.fillStyle = '#0284c7';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tagText, pillX + pillW / 2, pillY + 15.5);
  }

  drawDensityGauge(ctx, snap) {
    // 左侧“实时密度对比尺”卡片 (x: 14..144, y: 54..326)
    const gx = 16;
    const gy = 54;
    const gw = 128;
    const gh = 272;

    roundRectPath(ctx, gx, gy, gw, gh, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#0c4a6e';
    ctx.font = '900 12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📊 密度对比尺', gx + gw / 2, gy + 20);

    ctx.fillStyle = '#64748b';
    ctx.font = '700 10px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('上方更轻(浮) ↓ 下方更重(沉)', gx + gw / 2, gy + 34);

    // 标尺竖条 (0.0 -> 2.0+ g/cm³)
    const barX = gx + 54;
    const barTop = gy + 48;
    const barH = 178;
    const barW = 14;

    const grad = ctx.createLinearGradient(0, barTop, 0, barTop + barH);
    grad.addColorStop(0, '#bbf7d0');
    grad.addColorStop(0.5, '#7dd3fc');
    grad.addColorStop(1, '#fed7aa');
    roundRectPath(ctx, barX, barTop, barW, barH, 7);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.stroke();

    const mapDensityY = (rho) => {
      // 非线性映射，让 0..2.0 区间分辨率最高，2.0..8.0 柔和压缩到底部
      const norm = rho <= 2.0
        ? (rho / 2.0) * 0.82
        : 0.82 + Math.min(1, (rho - 2.0) / 6.0) * 0.18;
      return barTop + clamp(norm, 0.03, 0.97) * barH;
    };

    // 液体密度基准线 (左侧标注)
    const liqY = mapDensityY(snap.fluidDensity);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(barX - 4, liqY);
    ctx.lineTo(barX + barW + 4, liqY);
    ctx.stroke();

    ctx.fillStyle = '#0369a1';
    ctx.font = '900 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('液', barX - 7, liqY - 2);
    ctx.fillText(snap.fluidDensity.toFixed(2), barX - 7, liqY + 10);

    // 物体密度指针 (右侧标注)
    if (snap.object && snap.buoyancy) {
      const objRho = snap.buoyancy.effectiveDensity;
      const objY = mapDensityY(objRho);
      const badgeColor = snap.buoyancy.state === 'float'
        ? '#16a34a'
        : (snap.buoyancy.state === 'suspend' ? '#7c3aed' : '#ea580c');

      ctx.fillStyle = badgeColor;
      ctx.beginPath();
      ctx.moveTo(barX + barW + 2, objY);
      ctx.lineTo(barX + barW + 9, objY - 5);
      ctx.lineTo(barX + barW + 9, objY + 5);
      ctx.closePath();
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.font = '900 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('物', barX + barW + 12, objY - 2);
      ctx.fillText(objRho.toFixed(2), barX + barW + 12, objY + 10);
    }

    // 底部结论小徽章
    const summaryY = gy + gh - 34;
    roundRectPath(ctx, gx + 8, summaryY, gw - 16, 26, 8);
    if (!snap.buoyancy) {
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('等待投放物体', gx + gw / 2, summaryY + 17);
    } else {
      const st = snap.buoyancy.state;
      ctx.fillStyle = st === 'float' ? '#dcfce7' : (st === 'suspend' ? '#f3e8ff' : '#ffedd5');
      ctx.fill();
      ctx.fillStyle = st === 'float' ? '#15803d' : (st === 'suspend' ? '#6d28d9' : '#c2410c');
      ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      const comp = st === 'float' ? 'ρ物 < ρ液 · 漂浮' : (st === 'suspend' ? 'ρ物 = ρ液 · 悬浮' : 'ρ物 > ρ液 · 沉底');
      ctx.fillText(comp, gx + gw / 2, summaryY + 17);
    }
  }

  drawRightHudCard(ctx, snap) {
    const rx = 492;
    const ry = 216;
    const rw = 136;
    const rh = 110;

    roundRectPath(ctx, rx, ry, rw, rh, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0c4a6e';
    ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚡ 实时受力读数', rx + rw / 2, ry + 18);

    if (!snap.buoyancy || !snap.object) {
      ctx.fillStyle = '#64748b';
      ctx.font = '700 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('放入物体查看', rx + rw / 2, ry + 56);
      ctx.fillText('F浮 与 G重 对比', rx + rw / 2, ry + 74);
      return;
    }

    const b = snap.buoyancy;
    ctx.textAlign = 'left';
    ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
    ctx.fillStyle = '#0284c7';
    ctx.fillText(`⬆️ 浮力 F浮: ${b.actualBuoyancyN.toFixed(2)}N`, rx + 9, ry + 40);

    ctx.fillStyle = '#ea580c';
    ctx.fillText(`⬇️ 重力 G重: ${b.weightN.toFixed(2)}N`, rx + 9, ry + 59);

    ctx.fillStyle = '#0f766e';
    ctx.fillText(`🌊 最大浮力: ${b.maxBuoyancyN.toFixed(2)}N`, rx + 9, ry + 78);

    ctx.fillStyle = '#475569';
    ctx.fillText(`⚖️ 总重: ${b.totalMassG.toFixed(0)}g`, rx + 9, ry + 97);
  }

  drawSaltShakerAnim(ctx) {
    const t = this.anim.saltShakeTimer / 0.48;
    const shake = Math.sin(t * Math.PI * 6) * 6;
    const sx = TANK.x + TANK.w / 2 + 26 + shake;
    const sy = 22 + Math.abs(Math.sin(t * Math.PI * 3)) * 5;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-0.62);
    roundRectPath(ctx, -14, -18, 28, 34, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 金属瓶盖
    roundRectPath(ctx, -12, 14, 24, 9, 3);
    ctx.fillStyle = '#94a3b8';
    ctx.fill();

    ctx.fillStyle = '#0f766e';
    ctx.font = '900 11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('盐', 0, 3);
    ctx.restore();
  }

  // ==================== 多层密度彩虹塔场景 ====================

  drawDensityTowerScene(ctx, snap) {
    const layers = getSortedTowerLayers(this.lab.towerLiquids);
    const totalH = TOWER.bottomY - TOWER.topY;
    const layerH = Math.min(62, totalH / Math.max(3, layers.length || 3));

    // 量筒底部底座阴影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.13)';
    ctx.beginPath();
    ctx.ellipse(TOWER.x + TOWER.w / 2, TOWER.y + TOWER.h + 6, TOWER.w * 0.56, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 量筒玻璃底座
    roundRectPath(ctx, TOWER.x - 16, TOWER.bottomY + 2, TOWER.w + 32, 10, 5);
    ctx.fillStyle = '#bae6fd';
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 量筒内部剪裁
    ctx.save();
    roundRectPath(ctx, TOWER.x, TOWER.y, TOWER.w, TOWER.h, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fill();
    ctx.clip();

    // 倒液水柱动画
    if (this.anim.pourTimer > 0) {
      ctx.fillStyle = this.anim.pourColor;
      ctx.fillRect(TOWER.x + TOWER.w / 2 - 5, TOWER.y, 10, TOWER.h);
    }

    // 自底向上绘制每一层液体（密度越大越靠下）
    const n = layers.length;
    const stackH = layerH * n;
    const topY = TOWER.bottomY - stackH;

    for (let i = 0; i < n; i++) {
      const liq = layers[i];
      const ly = topY + i * layerH;
      const grad = ctx.createLinearGradient(0, ly, 0, ly + layerH);
      grad.addColorStop(0, liq.color);
      grad.addColorStop(1, liq.deepColor);
      ctx.fillStyle = grad;
      ctx.fillRect(TOWER.x, ly, TOWER.w, layerH + 1);

      // 分层界面亮线
      ctx.strokeStyle = liq.surfaceColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(TOWER.x, ly);
      ctx.lineTo(TOWER.x + TOWER.w, ly);
      ctx.stroke();

      // 层内名称小标
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${liq.emoji} ${liq.shortName}`, TOWER.x + TOWER.w / 2, ly + layerH * 0.58);
    }

    // 如果空量筒，显示引导提示
    if (n === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '800 13px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('点击右侧按钮', TOWER.x + TOWER.w / 2, TOWER.y + 135);
      ctx.fillText('倒入液体搭建彩虹塔', TOWER.x + TOWER.w / 2, TOWER.y + 157);
    }

    // 绘制投入密度塔的物体
    if (snap.object) {
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 2.4) * 2;
      this.drawObject(ctx, snap.object, TOWER.x + TOWER.w / 2, this.anim.objY + bob, this.anim.objTilt * 0.5, snap);
    }

    // 玻璃反光条
    const shine = ctx.createLinearGradient(TOWER.x, 0, TOWER.x + 22, 0);
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = shine;
    ctx.fillRect(TOWER.x + 5, TOWER.y + 6, 18, TOWER.h - 12);
    ctx.restore();

    // 量筒外边框
    roundRectPath(ctx, TOWER.x, TOWER.y, TOWER.w, TOWER.h, 12);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 左侧各层密度标签连线
    for (let i = 0; i < n; i++) {
      const liq = layers[i];
      const cy = topY + (i + 0.5) * layerH;

      roundRectPath(ctx, 20, cy - 15, 174, 30, 9);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '800 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${liq.emoji} ${liq.name}`, 30, cy + 4);

      ctx.fillStyle = '#0369a1';
      ctx.textAlign = 'right';
      ctx.fillText(`${liq.density.toFixed(2)} g/cm³`, 186, cy + 4);

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(194, cy);
      ctx.lineTo(TOWER.x - 4, cy);
      ctx.stroke();
    }

    // 右侧：密度塔观察面板
    const rx = 436;
    const ry = 70;
    const rw = 188;
    const rh = 200;
    roundRectPath(ctx, rx, ry, rw, rh, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#0c4a6e';
    ctx.font = '900 13px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌈 密度塔实验记录', rx + rw / 2, ry + 26);

    if (snap.object && snap.towerLayer) {
      ctx.fillStyle = '#334155';
      ctx.font = '800 12px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(`当前物体：${snap.object.emoji} ${snap.object.name}`, rx + rw / 2, ry + 56);
      ctx.fillStyle = '#0284c7';
      ctx.fillText(`物体密度：${snap.buoyancy.effectiveDensity.toFixed(2)} g/cm³`, rx + rw / 2, ry + 78);

      roundRectPath(ctx, rx + 12, ry + 96, rw - 24, 48, 10);
      ctx.fillStyle = '#f0f9ff';
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.stroke();

      ctx.fillStyle = '#0c4a6e';
      ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('最终停留位置', rx + rw / 2, ry + 115);
      ctx.fillStyle = '#7c3aed';
      ctx.fillText(snap.towerLayer.label, rx + rw / 2, ry + 134);

      ctx.fillStyle = '#64748b';
      ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('物体会停在比自己密度大', rx + rw / 2, ry + 168);
      ctx.fillText('的那一层液体上方！', rx + rw / 2, ry + 184);
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '700 11.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('密度大的液体沉在底层', rx + rw / 2, ry + 76);
      ctx.fillText('密度小的液体浮在顶层', rx + rw / 2, ry + 98);
      ctx.fillText('投入物体即可观察', rx + rw / 2, ry + 136);
      ctx.fillText('它会停在哪一层哦！', rx + rw / 2, ry + 156);
    }

    // 受力矢量箭头（在密度塔中也支持显示）
    if (this.showForces && snap.object && snap.buoyancy && n > 0) {
      this.drawForceVectors(ctx, TOWER.x + TOWER.w / 2, this.anim.objY, snap, true);
    }
  }

  // ==================== 8 种物理实验对象精绘 ====================

  drawObject(ctx, obj, cx, cy, tilt, snap) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);

    switch (obj.id) {
      case 'foam':
        this.drawFoam(ctx);
        break;
      case 'wood':
        this.drawWood(ctx);
        break;
      case 'ice':
        this.drawIce(ctx);
        break;
      case 'egg':
        this.drawEgg(ctx);
        break;
      case 'clayBall':
        this.drawClayBoat(ctx, 0, 0, true);
        break;
      case 'clayBoat':
        this.drawClayBoat(ctx, this.lab.boatShape, this.lab.marbleCount, snap.buoyancy?.state === 'sink');
        break;
      case 'stone':
        this.drawStone(ctx);
        break;
      case 'iron':
        this.drawIron(ctx);
        break;
      default:
        break;
    }

    ctx.restore();
  }

  drawFoam(ctx) {
    roundRectPath(ctx, -34, -26, 68, 52, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 泡沫微孔纹理
    ctx.fillStyle = '#e2e8f0';
    const dots = [[-20, -14], [-6, -16], [10, -12], [22, -6], [-18, 4], [0, 0], [16, 10], [-10, 14], [6, 15]];
    for (const [dx, dy] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawObjectTag(ctx, '泡沫', '#334155');
  }

  drawWood(ctx) {
    roundRectPath(ctx, -36, -27, 72, 54, 8);
    const grad = ctx.createLinearGradient(-36, -27, 36, 27);
    grad.addColorStop(0, '#d99b66');
    grad.addColorStop(1, '#a96c38');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 木纹曲线
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
    ctx.lineWidth = 1.6;
    for (const yOff of [-13, 0, 13]) {
      ctx.beginPath();
      ctx.moveTo(-30, yOff);
      ctx.quadraticCurveTo(0, yOff - 5, 30, yOff);
      ctx.stroke();
    }
    this.drawObjectTag(ctx, '木块', '#fffbeb');
  }

  drawIce(ctx) {
    roundRectPath(ctx, -32, -27, 64, 54, 10);
    const grad = ctx.createLinearGradient(-32, -27, 32, 27);
    grad.addColorStop(0, 'rgba(224, 242, 254, 0.94)');
    grad.addColorStop(0.6, 'rgba(125, 211, 252, 0.85)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.82)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 晶莹斜切高光
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-20, -16);
    ctx.lineTo(-4, -16);
    ctx.moveTo(-22, -6);
    ctx.lineTo(-10, -18);
    ctx.stroke();

    this.drawObjectTag(ctx, '冰块', '#0c4a6e');
  }

  drawEgg(ctx) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 27, 0, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(-7, -9, 3, 0, 2, 30);
    grad.addColorStop(0, '#fff7ed');
    grad.addColorStop(0.55, '#fed7aa');
    grad.addColorStop(1, '#d9a473');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 蛋壳光泽点
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(-8, -10, 4.5, 7, -0.35, 0, Math.PI * 2);
    ctx.fill();

    this.drawObjectTag(ctx, '鸡蛋', '#78350f', 5);
  }

  drawClayBoat(ctx, shape, marbleCount, isSunk) {
    const t = clamp(shape / 100, 0, 1);

    if (t < 0.14) {
      // 实心橡皮泥球形态
      const rx = lerp(26, 36, t / 0.14);
      const ry = lerp(26, 20, t / 0.14);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      const grad = ctx.createRadialGradient(-8, -8, 4, 0, 2, 34);
      grad.addColorStop(0, '#fb923c');
      grad.addColorStop(0.6, '#ea580c');
      grad.addColorStop(1, '#9a3412');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      this.drawObjectTag(ctx, '泥球', '#fff7ed');
      return;
    }

    // 空心橡皮泥小碗 -> 宽底大船连续变形绘制
    const k = (t - 0.14) / 0.86;
    const halfW = lerp(38, 86, k);
    const topY = lerp(-14, -24, k);
    const botY = lerp(20, 28, k);
    const wall = lerp(11, 7, k);

    // 船舱内部空气（或沉船时的进水颜色）
    ctx.beginPath();
    ctx.moveTo(-halfW + wall, topY + 2);
    ctx.quadraticCurveTo(-halfW * 0.74, botY - wall, 0, botY - wall);
    ctx.quadraticCurveTo(halfW * 0.74, botY - wall, halfW - wall, topY + 2);
    ctx.closePath();
    ctx.fillStyle = isSunk ? 'rgba(56, 189, 248, 0.52)' : 'rgba(255, 247, 237, 0.82)';
    ctx.fill();

    // 在船舱内部绘制已装入的玻璃弹珠
    if (marbleCount > 0) {
      const r = 6.2;
      const maxPerRow = Math.max(3, Math.floor((halfW * 1.4) / (r * 2.15)));
      for (let i = 0; i < marbleCount; i++) {
        const row = Math.floor(i / maxPerRow);
        const col = i % maxPerRow;
        const rowItems = Math.min(maxPerRow, marbleCount - row * maxPerRow);
        const mx = (col - (rowItems - 1) / 2) * (r * 2.1);
        const my = (botY - wall - r - 2) - row * (r * 1.75);

        const mGrad = ctx.createRadialGradient(mx - 2, my - 2, 1, mx, my, r);
        mGrad.addColorStop(0, '#ffffff');
        mGrad.addColorStop(0.45, '#38bdf8');
        mGrad.addColorStop(1, '#4338ca');
        ctx.fillStyle = mGrad;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 橡皮泥船身外壳（U 型厚壁截面）
    ctx.beginPath();
    ctx.moveTo(-halfW, topY);
    ctx.quadraticCurveTo(-halfW * 0.82, botY, 0, botY);
    ctx.quadraticCurveTo(halfW * 0.82, botY, halfW, topY);
    ctx.lineTo(halfW - wall, topY);
    ctx.quadraticCurveTo(halfW * 0.7, botY - wall, 0, botY - wall);
    ctx.quadraticCurveTo(-halfW * 0.7, botY - wall, -halfW + wall, topY);
    ctx.closePath();

    const clayGrad = ctx.createLinearGradient(0, topY, 0, botY);
    clayGrad.addColorStop(0, '#fb923c');
    clayGrad.addColorStop(0.5, '#ea580c');
    clayGrad.addColorStop(1, '#9a3412');
    ctx.fillStyle = clayGrad;
    ctx.fill();
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 底部刻字
    ctx.fillStyle = '#fff7ed';
    ctx.font = '800 10.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    const tag = marbleCount > 0 ? `载 ${marbleCount} 珠` : '橡皮泥船';
    ctx.fillText(tag, 0, botY - 1.5);
  }

  drawStone(ctx) {
    ctx.beginPath();
    ctx.moveTo(-24, -6);
    ctx.lineTo(-14, -21);
    ctx.lineTo(12, -19);
    ctx.lineTo(25, -4);
    ctx.lineTo(20, 18);
    ctx.lineTo(-12, 21);
    ctx.lineTo(-26, 10);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-24, -20, 22, 20);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(1, '#475569');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(-8, -9, 3, 0, Math.PI * 2);
    ctx.arc(8, 6, 2.2, 0, Math.PI * 2);
    ctx.fill();

    this.drawObjectTag(ctx, '石头', '#f8fafc');
  }

  drawIron(ctx) {
    roundRectPath(ctx, -24, -20, 48, 40, 6);
    const grad = ctx.createLinearGradient(-24, -20, 24, 20);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(0.5, '#475569');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 金属拉丝光泽
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -12);
    ctx.lineTo(16, -12);
    ctx.stroke();

    this.drawObjectTag(ctx, '铁 Fe', '#f8fafc');
  }

  drawObjectTag(ctx, text, color, dy = 4) {
    ctx.fillStyle = color;
    ctx.font = '900 11.5px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, dy);
  }

  // ==================== 受力矢量箭头 F浮 (蓝↑) vs G重 (橙↓) ====================

  drawForceVectors(ctx, cx, cy, snap, isTower = false) {
    const b = snap.buoyancy;
    if (!b) return;

    const targetY = this.getTargetObjectY(snap);
    let shownBuoyN = b.actualBuoyancyN;
    const shownWeightN = b.weightN;
    if (isTower && snap.towerLayer) {
      if (snap.towerLayer.position === 'bottom') {
        const layers = getSortedTowerLayers(this.lab.towerLiquids);
        const bottomLiq = layers[layers.length - 1];
        const bottomDensity = bottomLiq ? bottomLiq.density : 1.0;
        shownBuoyN = Math.min(shownWeightN, (bottomDensity * b.volumeCm3 / 1000) * 9.8);
      } else {
        // 在密度塔液面或分层交界处静止平衡：F浮 = G重
        shownBuoyN = shownWeightN;
      }
    } else if (!isTower && (cy - targetY) > 10 && b.maxBuoyancyN > b.weightN) {
      shownBuoyN = b.maxBuoyancyN;
    }

    // 向量像素长度映射（保持高辨识度并严守比例大小关系）
    const maxN = Math.max(shownBuoyN, shownWeightN, 0.5);
    const scale = 58 / maxN;
    const upLen = clamp(shownBuoyN * scale, 18, 70);
    const downLen = clamp(shownWeightN * scale, 18, 70);

    // 上指蓝色浮力箭头 (F浮) — 稍微偏左避免文字重合
    const upX = cx - 9;
    this.drawArrow(ctx, upX, cy, upX, cy - upLen, '#0284c7', `F浮 ${shownBuoyN.toFixed(2)}N`, 'up');

    // 下指橙色重力箭头 (G重) — 稍微偏右清晰对比长短
    const downX = cx + 9;
    this.drawArrow(ctx, downX, cy, downX, cy + downLen, '#ea580c', `G重 ${shownWeightN.toFixed(2)}N`, 'down');
  }

  drawArrow(ctx, x1, y1, x2, y2, color, label, dir) {
    ctx.save();
    // 白色描边光晕确保在任何液体背景下清晰可读
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const head = 9;
    const sign = dir === 'up' ? 1 : -1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 6, y2 + sign * head);
    ctx.lineTo(x2 + 6, y2 + sign * head);
    ctx.closePath();
    ctx.fill();

    // 标签胶囊
    ctx.font = '900 10.5px -apple-system, "PingFang SC", sans-serif';
    const textW = ctx.measureText(label).width + 10;
    const lx = dir === 'up' ? x2 - textW - 8 : x2 + 8;
    const ly = clamp(y2 + (dir === 'up' ? -10 : -8), 16, H - 24);
    roundRectPath(ctx, lx, ly, textW, 19, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(label, lx + textW / 2, ly + 13);
    ctx.restore();
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'bubble') {
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === 'salt') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
      } else {
        ctx.fillStyle = p.color || '#bae6fd';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

if (typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__buoyancyLab = new BuoyancyLabGame();
  });
}
