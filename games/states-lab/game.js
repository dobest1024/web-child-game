// 水滴变形实验室 (states-lab) - 交互实验舞台、微观水分子模拟与关卡控制
import {
  STATE_INFO,
  TRANSITION_TABLE,
  ALL_TRANSITIONS,
  SANDBOX_CONFIG,
  createSandboxState,
  evaluateSandboxStep,
  getWaterState,
  getTransitionProcess,
  computeEvaporationRate,
  getEvaporationLevel,
  getWeatherPhenomenon,
  advanceWaterCycle,
  collectObservedTransitions,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:states-lab';
const W = 640;
const H = 380;

const WIND_LABELS = ['0 级 无风', '1 级 微风', '2 级 和风', '3 级 强风'];
const AREA_LABELS = { 1: '叠成团（小）', 2: '半展开（中）', 3: '完全展开（大）' };
const TRANSITION_LABELS = Object.fromEntries(
  Object.values(TRANSITION_TABLE).map((item) => [item.id, item.name]),
);

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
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

class StatesLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.mode = 'levels'; // 'levels' | 'sandbox'
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showMicroscope = true;
    this.lastSfxTime = 0;
    this.lastTransitionId = null;
    this.sandboxSim = createSandboxState();
    this.sandboxLastCallout = null;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.sim = {
      tempC: 20,
      skyTempC: 20,
      wind: 0,
      surfaceArea: 2,
      transitions: [],
      cycleSteps: [],
      selectedChoice: '',
    };

    // 微观水分子粒子池（24 个 H2O 分子）
    this.molecules = this.createMoleculePool(24);
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0);
    this.startLoop();
  }

  createMoleculePool(count) {
    const list = [];
    const cols = 6;
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const offsetX = row % 2 === 1 ? 8 : 0;
      const gx = -44 + col * 17 + offsetX;
      const gy = -30 + row * 20;
      const angle = (i * 2.39996) % (Math.PI * 2);
      list.push({
        id: i,
        gx,
        gy,
        x: gx,
        y: gy,
        vx: Math.cos(angle) * 42,
        vy: Math.sin(angle) * 42,
        phase: i * 0.73,
      });
    }
    return list;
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
    this.elSandboxStrip = document.getElementById('sandbox-strip');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elMicroToggle = document.getElementById('micro-toggle-btn');
    this.elStateBadge = document.getElementById('state-badge');
    this.elTransitionBadge = document.getElementById('transition-badge');
    this.elEvapBadge = document.getElementById('evap-badge');

    this.elCtrlTemp = document.getElementById('ctrl-temp');
    this.elTempLabel = document.getElementById('temp-label');
    this.elTempVal = document.getElementById('temp-value');
    this.elTempSlider = document.getElementById('temp-slider');
    this.elTempDec = document.getElementById('temp-dec');
    this.elTempInc = document.getElementById('temp-inc');
    this.elTempPresets = document.getElementById('temp-presets');
    this.elPresetIce = document.getElementById('preset-ice');
    this.elPresetRoom = document.getElementById('preset-room');
    this.elPresetFire = document.getElementById('preset-fire');

    this.elCtrlSky = document.getElementById('ctrl-sky');
    this.elSkyLabel = document.getElementById('sky-label');
    this.elSkyVal = document.getElementById('sky-value');
    this.elSkySlider = document.getElementById('sky-slider');
    this.elSkyDec = document.getElementById('sky-dec');
    this.elSkyInc = document.getElementById('sky-inc');

    this.elCtrlWind = document.getElementById('ctrl-wind');
    this.elWindVal = document.getElementById('wind-value');
    this.elWindBtns = document.getElementById('wind-buttons');

    this.elCtrlArea = document.getElementById('ctrl-area');
    this.elAreaVal = document.getElementById('area-value');
    this.elAreaBtns = document.getElementById('area-buttons');

    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHelperRow = document.getElementById('helper-row');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elSandboxCallout = document.getElementById('sandbox-callout');
    this.elSandboxCalloutBadge = document.getElementById('sandbox-callout-badge');
    this.elSandboxCalloutTitle = document.getElementById('sandbox-callout-title');
    this.elSandboxCalloutBody = document.getElementById('sandbox-callout-body');
    this.elSandboxCalloutFormula = document.getElementById('sandbox-callout-formula');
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
      if (this.mode === 'sandbox') {
        const text = this.sandboxLastCallout
          ? this.sandboxLastCallout.callout
          : this.elQuestion.textContent;
        sound.speak(null, text);
        return;
      }
      const level = this.currentLevel();
      sound.speak(null, level.question);
    });

    this.elMicroToggle.addEventListener('click', () => {
      sound.playClick();
      this.showMicroscope = !this.showMicroscope;
      this.elMicroToggle.classList.toggle('active', this.showMicroscope);
      this.elMicroToggle.setAttribute('aria-pressed', String(this.showMicroscope));
      this.elMicroToggle.textContent = this.showMicroscope
        ? '🔬 微观水分子放大镜：开'
        : '🔬 微观水分子放大镜：关';
      this.renderCanvas();
    });

    this.elTempSlider.addEventListener('input', () => {
      this.setTemp(Number(this.elTempSlider.value));
    });
    this.elTempDec.addEventListener('click', () => {
      sound.playClick();
      this.setTemp(this.sim.tempC - 5);
    });
    this.elTempInc.addEventListener('click', () => {
      sound.playClick();
      this.setTemp(this.sim.tempC + 5);
    });
    this.elPresetIce.addEventListener('click', () => {
      sound.playIceClink();
      this.setTemp(this.mode === 'sandbox' ? -20 : -8);
    });
    this.elPresetRoom.addEventListener('click', () => {
      sound.playClick();
      this.setTemp(25);
    });
    this.elPresetFire.addEventListener('click', () => {
      sound.playBubbles();
      this.setTemp(this.mode === 'sandbox' ? 115 : 105);
    });

    this.elSkySlider.addEventListener('input', () => {
      this.setSkyTemp(Number(this.elSkySlider.value));
    });
    this.elSkyDec.addEventListener('click', () => {
      sound.playClick();
      this.setSkyTemp(this.sim.skyTempC - 5);
    });
    this.elSkyInc.addEventListener('click', () => {
      sound.playClick();
      this.setSkyTemp(this.sim.skyTempC + 5);
    });

    this.elWindBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wind]');
      if (!btn) return;
      this.setWind(Number(btn.dataset.wind));
    });

    this.elAreaBtns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-area]');
      if (!btn) return;
      sound.playClick();
      this.setSurfaceArea(Number(btn.dataset.area));
    });

    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.setChoice(btn.dataset.choice);
    });

    this.elSubmitBtn.addEventListener('click', () => this.submitMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.mode === 'sandbox') {
        this.enterSandbox(true);
      } else {
        this.loadLevel(this.levelIdx);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx);
    });

    document.addEventListener('keydown', (e) => this.handleKeydown(e));
  }

  handleKeydown(e) {
    const isSandbox = this.mode === 'sandbox';
    const level = this.currentLevel();
    const tag = document.activeElement?.tagName;
    const isRangeFocused = tag === 'INPUT' && document.activeElement?.type === 'range';

    if (e.key === 'Enter') {
      if (isSandbox || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      if (this.solved) {
        this.loadLevel((this.levelIdx + 1) % LEVELS.length);
      } else {
        this.submitMission();
      }
      return;
    }

    if (isRangeFocused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      return;
    }

    const hasTemp = isSandbox || level.controls.includes('temp');
    const hasSky = isSandbox || level.controls.includes('skyTemp');
    const hasWind = isSandbox || level.controls.includes('wind');

    if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey && hasSky) {
        this.setSkyTemp(this.sim.skyTempC + 5);
      } else if (hasTemp) {
        this.setTemp(this.sim.tempC + 5);
      } else if (hasSky) {
        this.setSkyTemp(this.sim.skyTempC + 5);
      }
      return;
    }

    if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey && hasSky) {
        this.setSkyTemp(this.sim.skyTempC - 5);
      } else if (hasTemp) {
        this.setTemp(this.sim.tempC - 5);
      } else if (hasSky) {
        this.setSkyTemp(this.sim.skyTempC - 5);
      }
      return;
    }

    if ((e.key === ']' || e.key === 'w' || e.key === 'W') && hasWind) {
      e.preventDefault();
      this.setWind(clamp(this.sim.wind + 1, 0, 3));
      return;
    }

    if ((e.key === '[' || e.key === 's' || e.key === 'S') && hasWind) {
      e.preventDefault();
      this.setWind(clamp(this.sim.wind - 1, 0, 3));
      return;
    }

    if (isSandbox && ['1', '2', '3'].includes(e.key)) {
      sound.playClick();
      this.setSurfaceArea(Number(e.key));
      return;
    }

    if (!isSandbox && level.choices && ['1', '2', '3'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (level.choices[idx]) {
        sound.playClick();
        this.setChoice(level.choices[idx].id);
      }
    }
  }

  currentLevel() {
    return LEVELS[this.levelIdx];
  }

  playThrottledSfx(fn) {
    const now = performance.now();
    if (now - this.lastSfxTime < 260) return;
    this.lastSfxTime = now;
    fn();
  }

  loadLevel(index) {
    this.mode = 'levels';
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const level = this.currentLevel();
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lastTransitionId = null;

    this.sim = {
      tempC: level.initialSim.tempC ?? 20,
      skyTempC: level.initialSim.skyTempC ?? 20,
      wind: level.initialSim.wind ?? 0,
      surfaceArea: level.initialSim.surfaceArea ?? 2,
      transitions: [...(level.initialSim.transitions || [])],
      cycleSteps: [...(level.initialSim.cycleSteps || [])],
      selectedChoice: level.initialSim.selectedChoice || '',
    };

    this.elLevelStrip.hidden = false;
    this.elSandboxStrip.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('sandbox-only');
    this.elResetBtn.textContent = '↺ 重置实验';
    this.elSandboxCallout.hidden = true;
    this.elFeedback.hidden = false;
    this.elPresetIce.textContent = '🧊 冰块降温';
    this.elPresetRoom.textContent = '💧 常温 25℃';
    this.elPresetFire.textContent = '🔥 酒精灯加热';

    this.renderNavigation();
    this.renderControlsForLevel(level);
    this.updateReadouts();

    this.elQuestion.textContent = level.question;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elScienceCard.hidden = true;
    this.setFeedback('动手调节右侧实验装置，仔细观察宏观变化与微观水分子放大镜！', '');
    this.renderCanvas();
  }

  enterSandbox(reset = false) {
    this.mode = 'sandbox';
    if (reset || !this.sandboxSim) {
      this.sandboxSim = createSandboxState();
      this.sandboxLastCallout = null;
      this.lastTransitionId = null;
    }

    this.sim = {
      tempC: this.sandboxSim.tempC,
      skyTempC: this.sandboxSim.skyTempC,
      wind: this.sandboxSim.wind,
      surfaceArea: this.sandboxSim.surfaceArea,
      transitions: [...this.sandboxSim.discoveredTransitions],
      cycleSteps: [],
      selectedChoice: '',
    };

    this.elLevelStrip.hidden = true;
    this.elSandboxStrip.hidden = false;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('sandbox-only');
    this.elResetBtn.textContent = '↺ 重置自由实验台';
    this.elScienceCard.hidden = true;
    this.elFeedback.hidden = true;
    this.elSandboxCallout.hidden = false;

    this.elCtrlTemp.hidden = false;
    const [minT, maxT] = SANDBOX_CONFIG.tempRange;
    this.elTempLabel.textContent = '🌡️ 烧杯 / 环境温度';
    this.elTempSlider.min = String(minT);
    this.elTempSlider.max = String(maxT);
    this.elTempSlider.value = String(this.sim.tempC);
    this.elTempPresets.hidden = false;
    this.elPresetIce.textContent = '🧊 极寒 -20℃';
    this.elPresetRoom.textContent = '💧 常温 25℃';
    this.elPresetFire.textContent = '🔥 沸腾 115℃';

    this.elCtrlSky.hidden = false;
    const [minS, maxS] = SANDBOX_CONFIG.skyTempRange;
    this.elSkyLabel.textContent = '❄️ 高空云层 / 冷盖温度';
    this.elSkySlider.min = String(minS);
    this.elSkySlider.max = String(maxS);
    this.elSkySlider.value = String(this.sim.skyTempC);

    this.elCtrlWind.hidden = false;
    this.elCtrlArea.hidden = false;
    this.elCtrlChoice.hidden = true;

    this.elQuestion.textContent = '自由实验台：随意调节烧杯温度（-30℃~130℃）、高空冷面、风力与表面积，搭配微观水分子放大镜，试着亲手触发全部 6 种物态变化！';
    this.elLevelTag.textContent = '自由探索';

    this.renderNavigation();
    this.renderSandboxStrip();
    this.updateSandboxCallout(this.sandboxLastCallout);
    this.updateReadouts();
    this.renderCanvas();
  }

  renderSandboxStrip() {
    const discovered = new Set(this.sandboxSim.discoveredTransitions);
    const latest = this.sandboxSim.lastTransition;
    this.elSandboxStrip.innerHTML = '';

    const tag = document.createElement('span');
    tag.className = 'sandbox-progress-tag';
    tag.textContent = `🔬 六大物态变化：已触发 ${discovered.size} / ${ALL_TRANSITIONS.length}`;
    this.elSandboxStrip.appendChild(tag);

    for (const tr of ALL_TRANSITIONS) {
      const done = discovered.has(tr.id);
      const isLatest = latest === tr.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tr-chip${done ? ' discovered' : ''}${isLatest ? ' latest' : ''}`;
      btn.dataset.transition = tr.id;
      btn.textContent = `${done ? '✓ ' : ''}${tr.shortName}（${tr.heatFlow}）`;
      btn.title = tr.discoverTip;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.elSandboxCallout.classList.toggle('triggered', done);
        this.elSandboxCalloutBadge.textContent = done ? `✅ 已解锁 · ${tr.heatFlow}` : `🔎 触发小攻略 · ${tr.heatFlow}`;
        this.elSandboxCalloutTitle.textContent = `${tr.name}`;
        this.elSandboxCalloutBody.textContent = done ? `${tr.summary}（提示：${tr.discoverTip}）` : tr.discoverTip;
        this.elSandboxCalloutFormula.textContent = tr.formula;
      });
      this.elSandboxStrip.appendChild(btn);
    }
  }

  updateSandboxCallout(transition) {
    const st = STATE_INFO[getWaterState(this.sim.tempC)];
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    if (transition) {
      this.elSandboxCallout.classList.add('triggered');
      this.elSandboxCalloutBadge.textContent = `✨ 物态变化 · ${transition.heatFlow}`;
      this.elSandboxCalloutTitle.textContent = transition.name;
      this.elSandboxCalloutBody.textContent = transition.callout || transition.summary;
      this.elSandboxCalloutFormula.textContent = `${transition.formula} · 当前 ${this.sim.tempC}℃`;
    } else {
      this.elSandboxCallout.classList.remove('triggered');
      this.elSandboxCalloutBadge.textContent = '🧪 自由实验实况';
      this.elSandboxCalloutTitle.textContent = `${st.emoji} ${st.name} · 蒸发速率 ${rate.toFixed(2)}（${evapLv.label}）`;
      this.elSandboxCalloutBody.textContent = '拖动上方 4 组科学调节器改变温度、高空冷面、风力与展开面积，点击顶部六大物态变化标签可查看触发攻略！';
      this.elSandboxCalloutFormula.textContent = `烧杯 ${this.sim.tempC}℃ · 高空 ${this.sim.skyTempC}℃ · 风力 ${this.sim.wind} 级`;
    }
  }

  applySandboxUpdate(patch) {
    const step = evaluateSandboxStep(this.sandboxSim, patch);
    this.sandboxSim = step.sim;
    this.sim.tempC = step.sim.tempC;
    this.sim.skyTempC = step.sim.skyTempC;
    this.sim.wind = step.sim.wind;
    this.sim.surfaceArea = step.sim.surfaceArea;
    this.sim.transitions = [...step.discoveredTransitions];

    if (step.transition) {
      this.sandboxLastCallout = step.transition;
      this.lastTransitionId = step.transition.id;
      const trId = step.transition.id;
      if (trId === 'freezing' || trId === 'deposition') sound.playIceClink();
      else if (trId === 'vaporization' || trId === 'sublimation') sound.playSteamHiss();
      else sound.playDropPlink();

      const voiceKey = trId === 'sublimation' ? null : `tr_${trId}`;
      sound.speak(voiceKey, step.transition.callout);
      this.renderSandboxStrip();
      this.updateSandboxCallout(step.transition);
    } else {
      if (patch.tempC !== undefined && this.sim.tempC >= 85) {
        this.playThrottledSfx(() => sound.playBubbles());
      }
      this.updateSandboxCallout(this.sandboxLastCallout);
    }

    this.updateReadouts();
    this.renderCanvas();
  }

  renderNavigation() {
    const level = this.currentLevel();
    const isSandbox = this.mode === 'sandbox';
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!isSandbox && ch.id === level.chapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sandboxBtn = document.createElement('button');
    sandboxBtn.type = 'button';
    sandboxBtn.id = 'sandbox-tab-btn';
    sandboxBtn.dataset.mode = 'sandbox';
    sandboxBtn.className = `chap-btn sandbox-tab${isSandbox ? ' active' : ''}`;
    sandboxBtn.textContent = '🧪 自由实验台';
    sandboxBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(false);
    });
    this.elChapterStrip.appendChild(sandboxBtn);

    if (isSandbox) return;

    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((lv) => lv.chapter === level.chapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">${lv.id}. ${lv.title}</span><span class="lv-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderControlsForLevel(level) {
    const hasTemp = level.controls.includes('temp');
    const hasSky = level.controls.includes('skyTemp');
    const hasWind = level.controls.includes('wind');
    const hasArea = level.controls.includes('surfaceArea');
    const hasChoice = level.controls.includes('choice');

    this.elCtrlTemp.hidden = !hasTemp;
    if (hasTemp) {
      const [minT, maxT] = level.tempRange || [-20, 120];
      this.elTempLabel.textContent = `🌡️ ${level.tempLabel || '温度'}`;
      this.elTempSlider.min = String(minT);
      this.elTempSlider.max = String(maxT);
      this.elTempSlider.value = String(this.sim.tempC);
      this.elTempPresets.hidden = level.scene !== 'beaker' || minT > 0;
    }

    this.elCtrlSky.hidden = !hasSky;
    if (hasSky) {
      const [minS, maxS] = level.skyTempRange || [-20, 45];
      this.elSkyLabel.textContent = `❄️ ${level.skyTempLabel || '高空温度'}`;
      this.elSkySlider.min = String(minS);
      this.elSkySlider.max = String(maxS);
      this.elSkySlider.value = String(this.sim.skyTempC);
    }

    this.elCtrlWind.hidden = !hasWind;
    this.elCtrlArea.hidden = !hasArea;
    this.elCtrlChoice.hidden = !hasChoice;

    if (hasChoice && Array.isArray(level.choices)) {
      this.elChoiceList.innerHTML = '';
      for (const ch of level.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `choice-btn${this.sim.selectedChoice === ch.id ? ' active' : ''}`;
        btn.dataset.choice = ch.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(this.sim.selectedChoice === ch.id));
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        this.elChoiceList.appendChild(btn);
      }
    }
  }

  setTemp(val) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ tempC: val });
      return;
    }
    const level = this.currentLevel();
    const [minT, maxT] = level.tempRange || [-20, 120];
    const prevState = getWaterState(this.sim.tempC);
    const nextTemp = clamp(Math.round(val), minT, maxT);
    this.sim.tempC = nextTemp;
    const nextState = getWaterState(nextTemp);

    if (prevState !== nextState) {
      const tr = getTransitionProcess(prevState, nextState);
      if (tr) {
        if (!this.sim.transitions.includes(tr.id)) {
          this.sim.transitions.push(tr.id);
        }
        this.lastTransitionId = tr.id;
        if (nextState === 'solid') sound.playIceClink();
        else if (nextState === 'gas') sound.playSteamHiss();
        else sound.playDropPlink();
      }
    } else if (nextTemp >= 85) {
      this.playThrottledSfx(() => sound.playBubbles());
    }

    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setSkyTemp(val) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ skyTempC: val });
      return;
    }
    const level = this.currentLevel();
    const [minS, maxS] = level.skyTempRange || [-20, 45];
    const prevObs = collectObservedTransitions(this.sim, level);
    this.sim.skyTempC = clamp(Math.round(val), minS, maxS);
    const nextObs = collectObservedTransitions(this.sim, level);

    for (const id of nextObs) {
      if (!prevObs.has(id)) {
        this.lastTransitionId = id;
        if (id === 'deposition') sound.playIceClink();
        else if (id === 'condensation') sound.playDropPlink();
      }
    }

    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setWind(levelVal) {
    if (this.mode === 'sandbox') {
      const nextWind = clamp(Math.round(levelVal), 0, 3);
      if (nextWind > 0) sound.playWindWhoosh(nextWind);
      else sound.playClick();
      this.applySandboxUpdate({ wind: nextWind });
      return;
    }
    this.sim.wind = clamp(Math.round(levelVal), 0, 3);
    if (this.sim.wind > 0) {
      sound.playWindWhoosh(this.sim.wind);
    } else {
      sound.playClick();
    }
    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setSurfaceArea(areaVal) {
    if (this.mode === 'sandbox') {
      this.applySandboxUpdate({ surfaceArea: areaVal });
      return;
    }
    this.sim.surfaceArea = clamp(Math.round(areaVal), 1, 3);
    this.syncDerivedSimEffects();
    this.updateReadouts();
    this.renderCanvas();
  }

  setChoice(choiceId) {
    this.sim.selectedChoice = choiceId;
    const buttons = this.elChoiceList.querySelectorAll('[data-choice]');
    for (const btn of buttons) {
      const active = btn.dataset.choice === choiceId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  syncDerivedSimEffects() {
    const level = this.currentLevel();
    const obs = collectObservedTransitions(this.sim, level);
    for (const id of obs) {
      if (!this.sim.transitions.includes(id)) {
        this.sim.transitions.push(id);
        this.lastTransitionId = id;
      }
    }
    if (level.scene === 'waterCycle') {
      const prevLen = this.sim.cycleSteps.length;
      this.sim.cycleSteps = advanceWaterCycle(this.sim);
      if (this.sim.cycleSteps.length > prevLen) {
        sound.playDropPlink();
      }
    }
  }

  updateReadouts() {
    const level = this.currentLevel();
    const stateId = getWaterState(this.sim.tempC);
    const info = STATE_INFO[stateId];

    // 温度与滑块同步
    this.elTempSlider.value = String(this.sim.tempC);
    this.elTempVal.textContent = `${this.sim.tempC}℃`;
    this.elTempVal.className = `ctrl-val temp-val${this.sim.tempC >= 45 ? ' hot' : (this.sim.tempC <= 0 ? ' cold' : '')}`;

    this.elSkySlider.value = String(this.sim.skyTempC);
    this.elSkyVal.textContent = `${this.sim.skyTempC}℃`;
    this.elSkyVal.className = `ctrl-val sky-val${this.sim.skyTempC <= 8 ? ' cold' : ''}`;

    // 风力按钮状态
    this.elWindVal.textContent = WIND_LABELS[this.sim.wind] || '0 级 无风';
    for (const btn of this.elWindBtns.querySelectorAll('[data-wind]')) {
      btn.classList.toggle('active', Number(btn.dataset.wind) === this.sim.wind);
    }

    // 面积按钮状态
    this.elAreaVal.textContent = AREA_LABELS[this.sim.surfaceArea] || '叠成团（小）';
    for (const btn of this.elAreaBtns.querySelectorAll('[data-area]')) {
      btn.classList.toggle('active', Number(btn.dataset.area) === this.sim.surfaceArea);
    }

    // 舞台底部状态徽章（结合实验场景精准展示当前形态）
    let badgeText = `${info.emoji} ${info.name}`;
    let badgeClass = `status-pill state-${stateId}`;
    if (this.mode === 'sandbox') {
      if (this.sim.tempC >= 20 && this.sim.skyTempC <= -5) {
        badgeText = `${info.emoji} ${info.shortName} · ❄️ 高空凝华降雪`;
      } else if (this.sim.tempC >= 25 && this.sim.skyTempC <= 10) {
        badgeText = `${info.emoji} ${info.shortName} · 🌧️ 遇冷液化凝珠`;
      } else if (this.sim.tempC <= 0 && this.sim.wind >= 2 && this.sim.surfaceArea >= 3) {
        badgeText = '🧊 固态冰 · 🌬️ 强风升华中';
      }
    } else if (level.scene === 'weather' || level.scene === 'waterCycle') {
      const wx = getWeatherPhenomenon(this.sim);
      if (wx.precipitation === 'snow') {
        badgeText = '❄️ 凝华降雪（固态）';
        badgeClass = 'status-pill state-solid';
      } else if (wx.precipitation === 'rain') {
        badgeText = '🌧️ 液化降雨（液态）';
        badgeClass = 'status-pill state-liquid';
      } else if (this.sim.tempC >= 30) {
        badgeText = '💨 水汽升空（气态）';
        badgeClass = 'status-pill state-gas';
      } else {
        badgeText = '💧 湖面液态水';
        badgeClass = 'status-pill state-liquid';
      }
    } else if (level.scene === 'cola') {
      const sweating = this.sim.tempC >= 24 && this.sim.skyTempC <= 6;
      badgeText = sweating ? '💧 外壁凝结水珠（液态）' : '💨 空气中水蒸气（气态）';
      badgeClass = `status-pill state-${sweating ? 'liquid' : 'gas'}`;
    } else if (level.scene === 'breath') {
      const misty = this.sim.skyTempC <= 5;
      badgeText = misty ? '☁️ 白雾：微小液态水滴' : '💨 透明水蒸气（气态）';
      badgeClass = `status-pill state-${misty ? 'liquid' : 'gas'}`;
    }
    this.elStateBadge.textContent = badgeText;
    this.elStateBadge.className = badgeClass;

    const observed = this.mode === 'sandbox'
      ? this.sandboxSim.discoveredTransitions
      : Array.from(collectObservedTransitions(this.sim, level));
    const displayTr = this.lastTransitionId || observed[observed.length - 1] || null;
    if (displayTr && TRANSITION_LABELS[displayTr]) {
      this.elTransitionBadge.textContent = `✨ 物态变化：${TRANSITION_LABELS[displayTr]}`;
      this.elTransitionBadge.className = 'status-pill active-transition';
    } else {
      this.elTransitionBadge.textContent = '尚未发生物态变化';
      this.elTransitionBadge.className = 'status-pill muted-pill';
    }

    const showEvap = this.mode === 'sandbox' || ['clothesline', 'mirror', 'towel'].includes(level.scene);
    this.elEvapBadge.hidden = !showEvap;
    if (showEvap) {
      const rate = computeEvaporationRate(this.sim);
      const evapLv = getEvaporationLevel(rate);
      this.elEvapBadge.textContent = `💨 蒸发速度：${rate.toFixed(2)}（${evapLv.label}）`;
    }
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  showHint() {
    const level = this.currentLevel();
    this.hintsUsed += 1;
    sound.playHint();
    sound.speak('hint', level.hint);
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
  }

  submitMission() {
    const level = this.currentLevel();
    this.syncDerivedSimEffects();
    const res = evaluateMission(this.sim, level);

    if (res.passed) {
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.solved = true;
      this.saveProgress(level.id, stars);
      this.renderNavigation();
      sound.playWin();
      sound.speak('win', level.winMessage);

      this.setFeedback(`${'⭐'.repeat(stars)} ${res.feedback}`, 'ok');
      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1
        ? '下一关实验 ➔'
        : '🏆 重返第 1 关再探索';
      this.elScienceCard.hidden = false;
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(`🔍 ${res.feedback}`, 'err');
    }
  }

  getMicroscopeMode() {
    const level = this.currentLevel();
    const { tempC, skyTempC, wind, surfaceArea } = this.sim;
    const rate = computeEvaporationRate({ tempC, wind, surfaceArea });

    if (this.mode === 'sandbox') {
      if (tempC >= 20 && skyTempC <= -5) {
        return {
          mode: 'solid',
          title: '❄️ 高空凝华成冰晶',
          desc: '上升的水蒸气遇极冷高空放热，跳过液态直接凝华排成六角冰晶！',
          energy: 0.2,
        };
      }
      if (tempC >= 25 && skyTempC <= 10) {
        return {
          mode: 'condensing',
          title: '🌧️ 遇冷液化聚成水滴',
          desc: '温暖水蒸气撞上冷云层，速度变慢并彼此抱团凝结成液态小水珠！',
          energy: 0.46,
        };
      }
      if (tempC <= 0 && wind >= 2 && surfaceArea >= 3) {
        return {
          mode: 'evaporating',
          escapeRatio: 0.36,
          title: '🌬️ 固态冰直接升华',
          desc: '强风与大表面积让表层冰分子直接挣脱晶格，跳过液态飞入空气！',
          energy: 0.48,
        };
      }
      const st = getWaterState(tempC);
      if (st === 'liquid' && rate >= 2.2) {
        return {
          mode: 'evaporating',
          escapeRatio: clamp((rate - 0.3) / 3.4, 0.14, 0.85),
          title: '💨 液面分子高速蒸发',
          desc: '温度、风力与展开面积共同加快液面水分子挣脱束缚飞向空中！',
          energy: clamp(0.35 + rate * 0.18, 0.35, 0.95),
        };
      }
      const info = STATE_INFO[st];
      return {
        mode: st,
        title: `${info.emoji} ${info.particleTitle}`,
        desc: info.particleDesc,
        energy: st === 'solid'
          ? clamp(0.1 + ((tempC + 30) / 30) * 0.12, 0.08, 0.24)
          : (st === 'liquid' ? 0.32 + (tempC / 100) * 0.42 : clamp(0.88 + ((tempC - 100) / 30) * 0.12, 0.88, 1)),
      };
    }

    if (level.scene === 'beaker') {
      if (level.controls.includes('skyTemp') && tempC >= 85 && skyTempC <= 10) {
        return {
          mode: 'condensing',
          title: '遇冷液化聚拢',
          desc: '飞散的水蒸气分子撞到冷玻璃盖，慢下来抱成液态小水滴！',
          energy: 0.45,
        };
      }
      const st = getWaterState(tempC);
      const info = STATE_INFO[st];
      return {
        mode: st,
        title: `${info.emoji} ${info.particleTitle}`,
        desc: info.particleDesc,
        energy: st === 'solid' ? 0.18 : (st === 'liquid' ? 0.35 + (tempC / 100) * 0.35 : 0.95),
      };
    }

    if (level.scene === 'clothesline' || level.scene === 'mirror' || level.scene === 'towel') {
      const escapeRatio = clamp((rate - 0.3) / 3.2, 0.08, 0.88);
      return {
        mode: 'evaporating',
        escapeRatio,
        title: rate >= 2.5 ? '💨 表面分子高速逃逸' : '💧 表面分子缓慢蒸发',
        desc: rate >= 2.5
          ? '升温、吹风与展开让表层水分子挣脱束缚，飞速冲入空气！'
          : '少数水分子慢慢离开液面，调节温度、风力或面积试试看！',
        energy: clamp(0.25 + rate * 0.2, 0.25, 0.98),
      };
    }

    if (level.scene === 'weather' || level.scene === 'waterCycle') {
      const wx = getWeatherPhenomenon({ tempC, skyTempC, wind });
      if (wx.precipitation === 'snow') {
        return {
          mode: 'solid',
          title: '❄️ 高空凝华成冰晶',
          desc: '极冷高空让水蒸气分子直接放热排成整齐六角冰晶雪花！',
          energy: 0.16,
        };
      }
      if (wx.precipitation === 'rain') {
        return {
          mode: 'condensing',
          title: '🌧️ 高空液化聚成云滴',
          desc: '上升的水蒸气遇冷慢下来，彼此抱团形成液态云滴落雨！',
          energy: 0.48,
        };
      }
      return {
        mode: tempC >= 28 ? 'gas' : 'liquid',
        title: tempC >= 28 ? '💨 水汽分子升向高空' : '💧 湖面水分子流动',
        desc: tempC >= 28
          ? '受热蒸发的水蒸气分子间距变大，轻飘飘地往天空上升。'
          : '太阳还不够暖，水分子大多留在湖面平稳流动。',
        energy: tempC >= 28 ? 0.8 : 0.4,
      };
    }

    if (level.scene === 'cola') {
      if (tempC >= 24 && skyTempC <= 6) {
        return {
          mode: 'condensing',
          title: '💧 空气水蒸气液化',
          desc: '温暖空气中飞行的水蒸气碰到冰罐壁，聚拢变成液态水珠！',
          energy: 0.45,
        };
      }
      return {
        mode: 'gas',
        title: '💨 看不见的空气水蒸气',
        desc: '空气里游荡着分散的水蒸气分子，还没有碰到够冷的罐壁。',
        energy: 0.72,
      };
    }

    if (level.scene === 'breath') {
      if (skyTempC <= 5) {
        return {
          mode: 'condensing',
          title: '☁️ 液化成微小水滴',
          desc: '呼出的热蒸汽遇寒风放热抱团，变成肉眼能看见的小水滴“白雾”！',
          energy: 0.42,
        };
      }
      return {
        mode: 'gas',
        title: '💨 透明的水蒸气散开',
        desc: '室外暖和，呼出的水蒸气分子自由飞散，保持看不见的气态。',
        energy: 0.76,
      };
    }

    return {
      mode: getWaterState(tempC),
      title: STATE_INFO[getWaterState(tempC)].particleTitle,
      desc: STATE_INFO[getWaterState(tempC)].particleDesc,
      energy: 0.5,
    };
  }

  updateMolecules(dt) {
    const micro = this.getMicroscopeMode();
    const radius = 60;
    const speedScale = this.reducedMotion ? 0 : 1;

    for (let i = 0; i < this.molecules.length; i++) {
      const m = this.molecules[i];
      if (micro.mode === 'solid') {
        const amp = this.reducedMotion ? 0 : 2.1;
        m.x = m.gx + Math.sin(this.time * 13 + m.phase) * amp;
        m.y = m.gy + Math.cos(this.time * 15 + m.phase * 1.3) * amp;
      } else if (micro.mode === 'liquid') {
        const targetY = 14 + (i % 4) * 12;
        const speed = (22 + micro.energy * 36) * speedScale;
        m.x += Math.cos(this.time * 2.1 + m.phase) * speed * dt;
        m.y += (targetY - m.y) * 2.4 * dt + Math.sin(this.time * 3.2 + m.phase) * speed * 0.45 * dt;
        if (m.x < -50) m.x = -50;
        if (m.x > 50) m.x = 50;
        if (m.y < -4) m.y = -4;
        if (m.y > 54) m.y = 54;
      } else if (micro.mode === 'condensing') {
        // 3 团液滴聚拢中心，模拟气体凝结成水珠
        const clusterIdx = i % 3;
        const cx = (clusterIdx - 1) * 34;
        const cy = clusterIdx === 1 ? 18 : -4;
        const angle = this.time * (1.8 * speedScale) + i * 1.1;
        const orbitR = 11 + (i % 4) * 3.5;
        const tx = cx + Math.cos(angle) * orbitR;
        const ty = cy + Math.sin(angle) * orbitR;
        m.x += (tx - m.x) * (this.reducedMotion ? 1 : Math.min(1, dt * 4.5));
        m.y += (ty - m.y) * (this.reducedMotion ? 1 : Math.min(1, dt * 4.5));
      } else if (micro.mode === 'evaporating') {
        const escapeCount = Math.round(this.molecules.length * (micro.escapeRatio || 0.25));
        if (i < escapeCount) {
          // 逃逸到上方的气态水分子
          const boost = (1.1 + micro.energy) * speedScale;
          m.x += m.vx * 0.9 * boost * dt;
          m.y -= (34 + (i % 5) * 14) * boost * dt;
          if (m.y < -radius + 8 || Math.abs(m.x) > radius - 8) {
            m.x = ((i * 37) % 88) - 44;
            m.y = 22 + (i % 3) * 8;
          }
        } else {
          // 下方液面紧密滑动的水分子
          const speed = 24 * speedScale;
          m.x += Math.cos(this.time * 2.4 + m.phase) * speed * dt;
          const baseRowY = 24 + (i % 3) * 12;
          m.y += (baseRowY - m.y) * 3 * dt;
          m.x = clamp(m.x, -48, 48);
        }
      } else {
        // gas：高速自由飞散并弹性反弹
        const boost = (1.25 + micro.energy * 1.1) * speedScale;
        m.x += m.vx * boost * dt;
        m.y += m.vy * boost * dt;
        const dist = Math.hypot(m.x, m.y);
        if (dist > radius - 7) {
          const nx = m.x / dist;
          const ny = m.y / dist;
          m.x = nx * (radius - 7);
          m.y = ny * (radius - 7);
          const dot = m.vx * nx + m.vy * ny;
          m.vx -= 2 * dot * nx;
          m.vy -= 2 * dot * ny;
        }
      }
    }
  }

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      if (!this.reducedMotion) {
        this.time += dt;
      }
      this.updateMolecules(dt);
      this.renderCanvas();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 画布底色
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    const macroRect = this.showMicroscope
      ? { x: 10, y: 10, w: 370, h: 360 }
      : { x: 10, y: 10, w: 556, h: 360 };
    const thermX = this.showMicroscope ? 388 : 574;

    // 1. 宏观实验场景
    ctx.save();
    roundRectPath(ctx, macroRect.x, macroRect.y, macroRect.w, macroRect.h, 14);
    ctx.clip();
    this.drawMacroScene(ctx, macroRect);
    ctx.restore();

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    roundRectPath(ctx, macroRect.x, macroRect.y, macroRect.w, macroRect.h, 14);
    ctx.stroke();

    // 2. 实时温度计
    this.drawThermometer(ctx, thermX, 14, 48, 352);

    // 3. 微观水分子放大镜面板
    if (this.showMicroscope) {
      this.drawMicroscopePanel(ctx, 444, 10, 186, 360);
    }
  }

  drawMacroScene(ctx, rect) {
    if (this.mode === 'sandbox') {
      this.drawSandboxScene(ctx, rect);
      return;
    }
    const level = this.currentLevel();
    switch (level.scene) {
      case 'beaker':
        this.drawBeakerScene(ctx, rect, level);
        break;
      case 'clothesline':
        this.drawClotheslineScene(ctx, rect);
        break;
      case 'weather':
        this.drawWeatherScene(ctx, rect, false);
        break;
      case 'waterCycle':
        this.drawWeatherScene(ctx, rect, true);
        break;
      case 'cola':
        this.drawColaScene(ctx, rect);
        break;
      case 'mirror':
        this.drawMirrorScene(ctx, rect);
        break;
      case 'breath':
        this.drawBreathScene(ctx, rect);
        break;
      case 'towel':
        this.drawTowelScene(ctx, rect);
        break;
      default:
        this.drawBeakerScene(ctx, rect, level);
    }
  }

  drawBeakerScene(ctx, rect, level) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC } = this.sim;
    const state = getWaterState(tempC);
    const cx = x + w * 0.5;
    const deskY = y + h - 42;

    // 实验室墙面渐变
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC <= 0 ? '#ecfeff' : (tempC >= 95 ? '#fff7ed' : '#f0f9ff'));
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 实验室台面
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    // 支架与加热/冰浴区
    const standTopY = deskY - 62;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 54, deskY);
    ctx.lineTo(cx - 44, standTopY);
    ctx.lineTo(cx + 44, standTopY);
    ctx.lineTo(cx + 54, deskY);
    ctx.stroke();

    // 石棉网横杠
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 56, standTopY);
    ctx.lineTo(cx + 56, standTopY);
    ctx.stroke();

    // 加热酒精灯或冰浴盘
    if (tempC <= 5) {
      // 冰块制冷盘
      ctx.fillStyle = '#bae6fd';
      roundRectPath(ctx, cx - 50, deskY - 22, 100, 22, 8);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(cx + i * 16 - 6, deskY - 30, 12, 10);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + i * 16 - 6, deskY - 30, 12, 10);
      }
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('❄️ 冰块制冷槽', cx, deskY + 22);
    } else {
      // 酒精灯瓶身
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, cx - 22, deskY - 30, 44, 30, 8);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 6, deskY - 38, 12, 8);

      // 火焰（>26℃ 点燃，温度越高火焰越旺）
      if (tempC > 26) {
        const power = clamp((tempC - 26) / 80, 0.25, 1.15);
        const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 3;
        const fh = 18 + power * 18 + flicker;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx - 10 * power, deskY - 38);
        ctx.quadraticCurveTo(cx - 12 * power, deskY - 38 - fh * 0.6, cx, deskY - 38 - fh);
        ctx.quadraticCurveTo(cx + 12 * power, deskY - 38 - fh * 0.6, cx + 10 * power, deskY - 38);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(cx - 5 * power, deskY - 38);
        ctx.quadraticCurveTo(cx, deskY - 38 - fh * 0.72, cx + 5 * power, deskY - 38);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tempC > 26 ? '🔥 酒精灯加热中' : '🧪 常温酒精灯', cx, deskY + 22);
    }

    // 烧杯本体
    const bx = cx - 64;
    const bw = 128;
    const bh = 136;
    const by = standTopY - bh - 2;

    // 烧杯内容物
    if (state === 'solid') {
      // 结冰大冰块 + 晶莹闪光
      const iceGrad = ctx.createLinearGradient(bx, by + 35, bx + bw, by + bh);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(0.5, '#7dd3fc');
      iceGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = iceGrad;
      roundRectPath(ctx, bx + 6, by + 40, bw - 12, bh - 45, 10);
      ctx.fill();

      // 内部冰晶棱线
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 20, by + 56);
      ctx.lineTo(bx + 54, by + 95);
      ctx.lineTo(bx + 36, by + 122);
      ctx.moveTo(bx + 82, by + 52);
      ctx.lineTo(bx + 108, by + 84);
      ctx.stroke();

      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🧊 固态冰块', cx, by + 94);
    } else {
      // 液态水或沸腾中的水
      const waterLevel = state === 'gas' ? by + 84 : by + 46;
      const waterH = by + bh - 4 - waterLevel;
      const waveAmp = state === 'gas' ? 4.5 : (tempC >= 70 ? 2.5 : 1.5);

      ctx.save();
      roundRectPath(ctx, bx + 5, by + 8, bw - 10, bh - 12, 8);
      ctx.clip();

      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
      wGrad.addColorStop(0, state === 'gas' ? '#38bdf8' : '#60a5fa');
      wGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + bh);
      for (let px = bx + 4; px <= bx + bw - 4; px += 8) {
        const wy = waterLevel + Math.sin(px * 0.08 + this.time * (state === 'gas' ? 10 : 3.5)) * waveAmp;
        ctx.lineTo(px, wy);
      }
      ctx.lineTo(bx + bw - 4, by + bh);
      ctx.closePath();
      ctx.fill();

      // 加热气泡
      if (tempC >= 55) {
        const bubbleCount = state === 'gas' ? 16 : Math.floor((tempC - 50) / 6);
        for (let i = 0; i < bubbleCount; i++) {
          const seed = i * 47.3;
          const progress = ((this.time * (state === 'gas' ? 1.5 : 0.7) + seed) % 1);
          const bpx = bx + 18 + ((i * 29) % (bw - 36));
          const bpy = by + bh - 10 - progress * (waterH - 4);
          const br = state === 'gas' ? 3 + (i % 4) : 2 + (i % 3);
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 蒸汽烟羽（>= 65℃ 轻微蒸汽，>= 100℃ 浓厚水蒸气）
    if (tempC >= 65) {
      const intensity = state === 'gas' ? 1 : (tempC - 65) / 45;
      const count = state === 'gas' ? 10 : 4;
      for (let i = 0; i < count; i++) {
        const t = ((this.time * 0.55 + i * 0.17) % 1);
        const sx = cx - 42 + ((i * 23) % 84) + Math.sin(t * 6 + i) * 7;
        const sy = by + 16 - t * (state === 'gas' ? 86 : 48);
        const sr = 10 + t * 14;
        ctx.fillStyle = `rgba(226, 232, 240, ${(1 - t) * 0.55 * intensity})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      if (state === 'gas' && !level.controls.includes('skyTemp')) {
        ctx.fillStyle = '#c2410c';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('💨 水沸腾汽化中！', cx, by - 12);
      }
    }

    // 烧杯玻璃外框与刻度
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - 5, by);
    ctx.lineTo(bx, by + 6);
    ctx.lineTo(bx, by + bh - 10);
    ctx.quadraticCurveTo(bx, by + bh, bx + 10, by + bh);
    ctx.lineTo(bx + bw - 10, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 10);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    // 烧杯玻璃高光与刻度线
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx + 10, by + 14);
    ctx.lineTo(bx + 10, by + bh - 18);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    for (let k = 1; k <= 3; k++) {
      const ty = by + bh - k * 32;
      ctx.beginPath();
      ctx.moveTo(bx + bw - 18, ty);
      ctx.lineTo(bx + bw - 4, ty);
      ctx.stroke();
    }

    // 第 4 关：上方冷玻璃盖与液化水珠
    if (level.controls.includes('skyTemp')) {
      const lidY = by - 46;
      const isCold = skyTempC <= 10;
      const condensing = tempC >= 85 && isCold;

      // 铁架台夹臂
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + 28, deskY);
      ctx.lineTo(x + 28, lidY + 6);
      ctx.lineTo(cx - 72, lidY + 6);
      ctx.stroke();

      // 玻璃盖
      ctx.fillStyle = isCold ? 'rgba(125, 211, 252, 0.72)' : 'rgba(226, 232, 240, 0.75)';
      roundRectPath(ctx, cx - 76, lidY, 152, 14, 6);
      ctx.fill();
      ctx.strokeStyle = isCold ? '#0284c7' : '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 玻璃盖温度标签
      ctx.fillStyle = isCold ? '#0369a1' : '#475569';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`玻璃盖：${skyTempC}℃${isCold ? '（冰凉）' : '（偏暖）'}`, cx, lidY - 8);

      // 遇冷凝结出的水珠与滴落动画
      if (condensing) {
        for (let i = 0; i < 7; i++) {
          const dx = cx - 54 + i * 18;
          ctx.fillStyle = '#0284c7';
          ctx.beginPath();
          ctx.arc(dx, lidY + 18, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        // 下落小水滴
        for (let d = 0; d < 3; d++) {
          const dropProg = ((this.time * 0.9 + d * 0.33) % 1);
          const dropX = cx - 28 + d * 28;
          const dropY = lidY + 20 + dropProg * 48;
          ctx.fillStyle = '#0ea5e9';
          ctx.beginPath();
          ctx.arc(dropX, dropY, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#0369a1';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('💧 水蒸气遇冷凝结成小水珠！', cx, lidY - 24);
      }
    }
  }

  drawClotheslineScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind, surfaceArea } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);

    // 户外蓝天草地
    const sky = ctx.createLinearGradient(x, y, x, y + h);
    sky.addColorStop(0, tempC >= 28 ? '#7dd3fc' : '#cbd5e1');
    sky.addColorStop(0.72, '#e0f2fe');
    sky.addColorStop(0.73, '#86efac');
    sky.addColorStop(1, '#4ade80');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    // 太阳（随温度变大变暖）
    const sunX = x + 60;
    const sunY = y + 58;
    const sunR = 18 + clamp((tempC - 5) / 40, 0, 1) * 14;
    ctx.fillStyle = tempC >= 28 ? '#f59e0b' : '#fcd34d';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + (this.reducedMotion ? 0 : this.time * 0.4);
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * (sunR + 5), sunY + Math.sin(a) * (sunR + 5));
      ctx.lineTo(sunX + Math.cos(a) * (sunR + 14), sunY + Math.sin(a) * (sunR + 14));
      ctx.stroke();
    }

    // 晾衣架木桩与绳子
    const leftPost = x + 46;
    const rightPost = x + w - 46;
    const ropeY = y + 126;
    ctx.fillStyle = '#92400e';
    ctx.fillRect(leftPost - 5, ropeY - 12, 10, h - 140);
    ctx.fillRect(rightPost - 5, ropeY - 12, 10, h - 140);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(leftPost, ropeY);
    ctx.quadraticCurveTo(x + w * 0.5, ropeY + 12, rightPost, ropeY);
    ctx.stroke();

    // 旋转风车（体现风速）
    const pinX = leftPost;
    const pinY = ropeY - 18;
    ctx.save();
    ctx.translate(pinX, pinY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 3.2);
    const bladeColors = ['#ef4444', '#f59e0b', '#38bdf8', '#22c55e'];
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = bladeColors[i];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14, -5);
      ctx.lineTo(18, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 湿 T 恤（按展开面积改变形状，并随风摇摆）
    const shirtCx = x + w * 0.52;
    const sway = this.reducedMotion ? 0 : Math.sin(this.time * (2 + wind * 2.5)) * (wind * 5);
    ctx.save();
    ctx.translate(shirtCx, ropeY + 6);
    ctx.rotate((sway * Math.PI) / 180);

    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2.5;
    if (surfaceArea === 1) {
      // 叠成团
      roundRectPath(ctx, -26, 4, 52, 74, 16);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(-14, 18);
      ctx.lineTo(12, 34);
      ctx.moveTo(-12, 46);
      ctx.lineTo(16, 62);
      ctx.stroke();
    } else if (surfaceArea === 2) {
      // 半展开
      roundRectPath(ctx, -44, 4, 88, 92, 10);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.lineTo(0, 96);
      ctx.stroke();
    } else {
      // 完全展开 T 恤
      ctx.beginPath();
      ctx.moveTo(-48, 4);
      ctx.lineTo(48, 4);
      ctx.lineTo(78, 36);
      ctx.lineTo(60, 56);
      ctx.lineTo(46, 44);
      ctx.lineTo(46, 104);
      ctx.lineTo(-46, 104);
      ctx.lineTo(-46, 44);
      ctx.lineTo(-60, 56);
      ctx.lineTo(-78, 36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // 晾衣夹
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-20, -6, 8, 14);
    ctx.fillRect(12, -6, 8, 14);
    ctx.restore();

    // 风线条
    if (wind > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind * 2; i++) {
        const prog = ((this.time * (0.6 + wind * 0.35) + i * 0.23) % 1);
        const wx = x + 20 + prog * (w - 40);
        const wy = y + 96 + (i % 4) * 34;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 34 + wind * 8, wy);
        ctx.stroke();
      }
    }

    // 蒸发水汽上升波纹
    const vaporCount = Math.max(2, Math.round(rate * 3.5));
    for (let i = 0; i < vaporCount; i++) {
      const p = ((this.time * (0.35 + rate * 0.2) + i * 0.19) % 1);
      const spread = surfaceArea === 3 ? 110 : (surfaceArea === 2 ? 70 : 34);
      const vx = shirtCx - spread / 2 + ((i * 29) % spread);
      const vy = ropeY + 60 - p * 90;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.88})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + 6, vy - 10, vx - 3, vy - 20);
      ctx.stroke();
    }

    // 蒸发速度仪表条
    this.drawEvapMeterBanner(ctx, x + 16, y + h - 54, w - 32, rate, evapLv, 3.0);
  }

  drawWeatherScene(ctx, rect, isWaterCycle) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC, wind, cycleSteps } = this.sim;
    const wx = getWeatherPhenomenon({ tempC, skyTempC, wind });

    // 天空渐变
    const sky = ctx.createLinearGradient(x, y, x, y + h);
    sky.addColorStop(0, skyTempC <= 0 ? '#94a3b8' : (skyTempC <= 10 ? '#64748b' : '#38bdf8'));
    sky.addColorStop(0.68, '#e0f2fe');
    sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    // 太阳（左上）
    const sunX = x + 56;
    const sunY = y + (isWaterCycle ? 76 : 56);
    const sunR = 16 + clamp((tempC - 10) / 35, 0, 1) * 12;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // 左侧海洋/湖泊
    const seaY = y + h - 78;
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(x, seaY, w * 0.56, 78);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x, seaY, w * 0.56, 10);

    // 右侧山丘与绿地
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.44, y + h);
    ctx.quadraticCurveTo(x + w * 0.62, seaY - 52, x + w * 0.78, seaY - 22);
    ctx.quadraticCurveTo(x + w * 0.9, seaY - 72, x + w, seaY - 34);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    // 若下雪，山顶铺白雪
    if (wx.precipitation === 'snow') {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.84, seaY - 40);
      ctx.quadraticCurveTo(x + w * 0.92, seaY - 68, x + w, seaY - 38);
      ctx.closePath();
      ctx.fill();
    }

    // 回归海洋的小河
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = wx.precipitation === 'rain' ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.82, seaY - 12);
    ctx.quadraticCurveTo(x + w * 0.65, seaY + 18, x + w * 0.5, seaY + 16);
    ctx.stroke();

    // 海面蒸发上升水汽
    if (tempC >= 20) {
      const count = tempC >= 30 ? 6 : 3;
      for (let i = 0; i < count; i++) {
        const p = ((this.time * 0.5 + i * 0.17) % 1);
        const vx = x + 32 + i * 24;
        const vy = seaY - 6 - p * 120;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.85})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.quadraticCurveTo(vx + 6, vy - 12, vx - 3, vy - 24);
        ctx.stroke();
      }
      ctx.fillStyle = '#0c4a6e';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('↑ 水汽蒸发', x + 90, seaY - 14);
    }

    // 高空云朵
    const cloudCx = x + w * 0.7;
    const cloudCy = y + (isWaterCycle ? 112 : 94);
    const cloudGray = wx.precipitation === 'rain' ? '#64748b' : (wx.precipitation === 'snow' ? '#e2e8f0' : '#ffffff');
    ctx.fillStyle = cloudGray;
    const puffs = [
      [-42, 6, 22],
      [-18, -8, 28],
      [14, -10, 30],
      [44, 4, 24],
      [0, 12, 26],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(cloudCx + px, cloudCy + py, pr * (0.75 + wx.cloudDensity * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = wx.precipitation === 'rain' ? '#ffffff' : '#0f172a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`高空 ${skyTempC}℃`, cloudCx, cloudCy + 6);

    // 水平风输送水汽箭头
    if (wind >= 1) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind; i++) {
        const prog = ((this.time * (0.45 + wind * 0.25) + i * 0.31) % 1);
        const ax = x + 95 + prog * (cloudCx - x - 145);
        const ay = cloudCy - 10 + i * 16;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + 26, ay);
        ctx.lineTo(ax + 20, ay - 5);
        ctx.moveTo(ax + 26, ay);
        ctx.lineTo(ax + 20, ay + 5);
        ctx.stroke();
      }
    }

    // 降雨或降雪粒子
    if (wx.precipitation === 'rain') {
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 16; i++) {
        const p = ((this.time * 1.4 + i * 0.13) % 1);
        const rx = cloudCx - 54 + ((i * 19) % 108);
        const ry = cloudCy + 28 + p * (seaY - cloudCy - 30);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 4, ry + 12);
        ctx.stroke();
      }
    } else if (wx.precipitation === 'snow') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 18; i++) {
        const p = ((this.time * 0.55 + i * 0.11) % 1);
        const sx = cloudCx - 56 + ((i * 23) % 112) + Math.sin(this.time * 3 + i) * 7;
        const sy = cloudCy + 26 + p * (seaY - cloudCy - 24);
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 底部气象实况文字条
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    roundRectPath(ctx, x + 12, y + h - 34, w - 24, 24, 99);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`当前气象：${wx.label}（地面 ${tempC}℃ · 风力 ${wind} 级 · 高空 ${skyTempC}℃）`, x + w * 0.5, y + h - 18);

    // 第 8 关：顶部水循环三步接力进度条
    if (isWaterCycle) {
      const steps = [
        { id: 'evaporate', label: '① 蒸发升空' },
        { id: 'transport', label: '② 水汽输送' },
        { id: 'precipitate', label: '③ 凝结降水' },
      ];
      const sw = (w - 36) / 3;
      steps.forEach((st, idx) => {
        const done = cycleSteps.includes(st.id);
        const sx = x + 12 + idx * (sw + 6);
        ctx.fillStyle = done ? '#16a34a' : 'rgba(255,255,255,0.88)';
        roundRectPath(ctx, sx, y + 10, sw, 26, 99);
        ctx.fill();
        ctx.strokeStyle = done ? '#15803d' : '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = done ? '#ffffff' : '#334155';
        ctx.font = 'bold 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${done ? '✓ ' : ''}${st.label}`, sx + sw / 2, y + 27);
      });
    }
  }

  drawColaScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC } = this.sim;
    const cx = x + w * 0.5;
    const tableY = y + h - 68;
    const sweating = tempC >= 24 && skyTempC <= 6;

    // 夏日暖室背景
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC >= 24 ? '#fef3c7' : '#e0f2fe');
    bg.addColorStop(1, '#fff7ed');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 木质桌面
    ctx.fillStyle = '#d97706';
    ctx.fillRect(x, tableY, w, h - (tableY - y));
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x, tableY, w, 8);

    // 室内空气水蒸气虚线流向可乐罐
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const p = ((this.time * 0.45 + i * 0.2) % 1);
      const ax = cx + side * (145 - p * 82);
      const ay = tableY - 125 + (i % 3) * 34;
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ax, ay, 8, 0, Math.PI * 1.4);
      ctx.stroke();
    }

    // 冰可乐易拉罐
    const canW = 94;
    const canH = 154;
    const canX = cx - canW / 2;
    const canY = tableY - canH;

    if (skyTempC <= 6) {
      // 冰凉冷气光晕
      ctx.fillStyle = 'rgba(125, 211, 252, 0.38)';
      roundRectPath(ctx, canX - 14, canY - 10, canW + 28, canH + 14, 22);
      ctx.fill();
    }

    ctx.fillStyle = '#dc2626';
    roundRectPath(ctx, canX, canY + 8, canW, canH - 12, 14);
    ctx.fill();
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 金属顶盖与底边
    ctx.fillStyle = '#cbd5e1';
    roundRectPath(ctx, canX + 6, canY, canW - 12, 14, 6);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    // 罐身标签
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(canX + 4, canY + 52, canW - 8, 42);
    ctx.fillStyle = '#b91c1c';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('冰可乐', cx, canY + 79);

    // 罐壁凝结水珠
    if (sweating) {
      const drops = [
        [-32, 34], [-18, 108], [22, 36], [34, 96],
        [-28, 126], [8, 118], [30, 62], [-34, 80], [16, 134],
      ];
      for (let i = 0; i < drops.length; i++) {
        const [dx, dy] = drops[i];
        const slide = this.reducedMotion ? 0 : ((this.time * 12 + i * 5) % 14);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx + dx, canY + dy + slide, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + dx - 1.5, canY + dy + slide - 1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // 底座小水圈
      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.beginPath();
      ctx.ellipse(cx, tableY + 4, 64, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 状态标注
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`室内空气 ${tempC}℃  ·  可乐罐壁 ${skyTempC}℃`, cx, y + 32);
    ctx.fillStyle = sweating ? '#0369a1' : '#64748b';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(
      sweating ? '💧 观察现象：罐子外壁挂满了透明小水珠！' : '把可乐罐冰镇降温，仔细观察罐壁会发生什么！',
      cx,
      y + h - 24,
    );
  }

  drawMirrorScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    const fogAlpha = clamp(1 - (rate - 0.6) / 2.2, 0.05, 0.94);

    // 浴室瓷砖墙背景
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    for (let gx = x; gx < x + w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy < y + h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    // 椭圆形浴室镜子
    const mx = x + w * 0.58;
    const my = y + h * 0.44;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(mx, my, 96, 114, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.ellipse(mx, my, 86, 104, 0, 0, Math.PI * 2);
    ctx.fill();

    // 镜子里的笑脸倒影（雾散后清晰可见）
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(mx, my - 8, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(mx - 12, my - 14, 4, 0, Math.PI * 2);
    ctx.arc(mx + 12, my - 14, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(mx, my - 4, 14, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // 镜面水雾蒙层
    ctx.fillStyle = `rgba(241, 245, 249, ${fogAlpha})`;
    ctx.beginPath();
    ctx.ellipse(mx, my, 86, 104, 0, 0, Math.PI * 2);
    ctx.fill();

    if (fogAlpha > 0.35) {
      ctx.fillStyle = `rgba(71, 85, 105, ${fogAlpha})`;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌫️ 镜面起雾看不清', mx, my + 54);
    } else {
      ctx.fillStyle = '#15803d';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✨ 镜子变得亮晶晶啦！', mx, my + 58);
    }

    // 左侧吹风机
    const dx = x + 46;
    const dy = my + 12;
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, dx - 18, dy - 16, 52, 28, 12);
    ctx.fill();
    ctx.fillStyle = '#475569';
    roundRectPath(ctx, dx - 6, dy + 8, 16, 44, 6);
    ctx.fill();
    ctx.fillStyle = tempC >= 45 ? '#ef4444' : '#38bdf8';
    ctx.fillRect(dx + 32, dy - 12, 10, 20);

    // 吹风机气流
    if (wind > 0) {
      const hot = tempC >= 45;
      ctx.strokeStyle = hot ? 'rgba(239, 68, 68, 0.78)' : 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = 3;
      for (let i = 0; i < wind + 1; i++) {
        const p = ((this.time * (0.9 + wind * 0.4) + i * 0.25) % 1);
        const fx = dx + 46 + p * (mx - dx - 92);
        const fy = dy - 16 + i * 12;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo(fx + 14, fy - 5, fx + 28, fy);
        ctx.stroke();
      }
    }

    this.drawEvapMeterBanner(ctx, x + 16, y + h - 52, w - 32, rate, evapLv, 2.5);
  }

  drawBreathScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { skyTempC } = this.sim;
    const isCold = skyTempC <= 5;
    const groundY = y + h - 54;

    // 室外背景随气温变化（暖夏绿草 vs 严冬蓝雪）
    const sky = ctx.createLinearGradient(x, y, x, groundY);
    sky.addColorStop(0, isCold ? '#bae6fd' : '#7dd3fc');
    sky.addColorStop(1, isCold ? '#f1f5f9' : '#fef9c3');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = isCold ? '#f8fafc' : '#86efac';
    ctx.fillRect(x, groundY, w, h - (groundY - y));

    // 小树背景
    const treeX = x + w - 74;
    ctx.fillStyle = '#92400e';
    ctx.fillRect(treeX - 6, groundY - 46, 12, 46);
    ctx.fillStyle = isCold ? '#cbd5e1' : '#22c55e';
    ctx.beginPath();
    ctx.moveTo(treeX, groundY - 118);
    ctx.lineTo(treeX - 34, groundY - 42);
    ctx.lineTo(treeX + 34, groundY - 42);
    ctx.closePath();
    ctx.fill();

    // 戴毛线帽和围巾的小朋友侧面
    const kx = x + 104;
    const ky = groundY - 84;
    // 外套身体
    ctx.fillStyle = '#2563eb';
    roundRectPath(ctx, kx - 30, ky + 28, 60, 58, 16);
    ctx.fill();
    // 红色围巾
    ctx.fillStyle = '#ef4444';
    roundRectPath(ctx, kx - 26, ky + 22, 54, 14, 7);
    ctx.fill();
    // 脸
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(kx, ky, 28, 0, Math.PI * 2);
    ctx.fill();
    // 毛线帽
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(kx, ky - 8, 28, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(kx, ky - 38, 7, 0, Math.PI * 2);
    ctx.fill();
    // 眼睛和呼气小嘴
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(kx + 11, ky - 4, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(kx + 24, ky + 10, 4, 0, Math.PI * 2);
    ctx.fill();

    // 呼气云雾效果
    const mouthX = kx + 32;
    const mouthY = ky + 10;
    if (isCold) {
      for (let i = 0; i < 9; i++) {
        const p = ((this.time * 0.55 + i * 0.12) % 1);
        const px = mouthX + p * 124;
        const py = mouthY - p * 22 + Math.sin(p * 6 + i) * 6;
        const pr = 8 + p * 18;
        ctx.fillStyle = `rgba(255, 255, 255, ${(1 - p) * 0.9})`;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('☁️ 哈出一团明显的“白雾”！', x + w * 0.62, mouthY - 36);
    } else {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mouthX, mouthY);
      ctx.lineTo(mouthX + 86, mouthY - 10);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('室外温暖（36℃呼气透明看不见）', x + w * 0.62, mouthY - 22);
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`呼出气体 36℃  ·  当前室外气温 ${skyTempC}℃`, x + w * 0.5, y + 30);
  }

  drawTowelScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, wind, surfaceArea } = this.sim;
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);

    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, tempC >= 30 ? '#fef9c3' : '#f1f5f9');
    bg.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 暖阳指示灯（右上）
    const sunX = x + w - 58;
    const sunY = y + 52;
    ctx.fillStyle = tempC >= 30 ? '#f59e0b' : '#cbd5e1';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tempC}℃`, sunX, sunY + 4);

    // 左侧小风扇
    const fanX = x + 64;
    const fanY = y + 178;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fanX, fanY, 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(fanX - 18, fanY + 34, 36, 10);
    ctx.fillRect(fanX - 5, fanY + 30, 10, 8);

    ctx.save();
    ctx.translate(fanX, fanY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 4.5);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.ellipse(14, 0, 14, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 晾毛巾支架与湿毛巾
    const rackX = x + w * 0.6;
    const rackY = y + 120;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rackX - 90, rackY);
    ctx.lineTo(rackX + 90, rackY);
    ctx.stroke();

    const tw = surfaceArea === 3 ? 148 : (surfaceArea === 2 ? 88 : 44);
    const th = surfaceArea === 3 ? 102 : (surfaceArea === 2 ? 96 : 74);
    ctx.fillStyle = '#38bdf8';
    roundRectPath(ctx, rackX - tw / 2, rackY + 2, tw, th, 8);
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 毛巾条纹
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(rackX - tw / 2 + 4, rackY + th - 20, tw - 8, 8);

    // 气流与蒸发蒸汽
    if (wind > 0) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < wind * 2; i++) {
        const p = ((this.time * (0.7 + wind * 0.35) + i * 0.21) % 1);
        const wx = fanX + 36 + p * (rackX - fanX - 36);
        const wy = fanY - 22 + (i % 3) * 20;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 24, wy);
        ctx.stroke();
      }
    }

    const vCount = Math.max(2, Math.round(rate * 3));
    for (let i = 0; i < vCount; i++) {
      const p = ((this.time * (0.35 + rate * 0.2) + i * 0.18) % 1);
      const vx = rackX - tw / 2 + 12 + ((i * 27) % Math.max(16, tw - 24));
      const vy = rackY + 12 - p * 68;
      ctx.strokeStyle = `rgba(14, 165, 233, ${(1 - p) * 0.85})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + 5, vy - 9, vx - 3, vy - 18);
      ctx.stroke();
    }

    this.drawEvapMeterBanner(ctx, x + 16, y + h - 52, w - 32, rate, evapLv, 3.0);
  }

  drawSandboxScene(ctx, rect) {
    const { x, y, w, h } = rect;
    const { tempC, skyTempC, wind, surfaceArea } = this.sim;
    const state = getWaterState(tempC);
    const rate = computeEvaporationRate(this.sim);
    const evapLv = getEvaporationLevel(rate);
    const depositing = tempC >= 20 && skyTempC <= -5;
    const condensing = tempC >= 25 && skyTempC > -5 && skyTempC <= 10;
    const sublimating = tempC <= 0 && wind >= 2 && surfaceArea >= 3;
    const cx = x + w * 0.54;
    const deskY = y + h - 76;

    // 实验室天空与背景渐变（随烧杯温度与高空温度联动）
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, skyTempC <= -5 ? '#cbd5e1' : (skyTempC <= 10 ? '#93c5fd' : '#e0f2fe'));
    bg.addColorStop(0.55, tempC >= 95 ? '#fff7ed' : (tempC <= 0 ? '#ecfeff' : '#f0f9ff'));
    bg.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 顶部高空冷云 / 玻璃冷凝顶盖
    const cloudCy = y + 48;
    const cloudColor = depositing ? '#e2e8f0' : (condensing ? '#64748b' : '#ffffff');
    ctx.fillStyle = cloudColor;
    const puffs = [
      [-58, 4, 20],
      [-28, -6, 25],
      [6, -8, 27],
      [38, -4, 24],
      [64, 5, 19],
    ];
    for (const [px, py, pr] of puffs) {
      ctx.beginPath();
      ctx.arc(cx + px, cloudCy + py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = skyTempC <= 10 ? '#0284c7' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 72, cloudCy + 19);
    ctx.lineTo(cx + 72, cloudCy + 19);
    ctx.stroke();

    ctx.fillStyle = condensing ? '#ffffff' : '#0f172a';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    const skyTag = depositing ? '极冷凝华层' : (condensing ? '低温液化层' : '高空冷盖');
    ctx.fillText(`☁️ ${skyTag} ${skyTempC}℃`, cx, cloudCy + 4);

    // 实验室台面
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x, deskY, w, h - (deskY - y));
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x, deskY, w, 4);

    // 左侧可调风扇
    const fanX = x + 46;
    const fanY = deskY - 94;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fanX, fanY, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(fanX - 4, fanY + 26, 8, deskY - (fanY + 26));
    ctx.fillRect(fanX - 18, deskY - 6, 36, 6);

    ctx.save();
    ctx.translate(fanX, fanY);
    ctx.rotate(this.reducedMotion ? 0 : this.time * wind * 4.5);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.fillStyle = wind > 0 ? '#0284c7' : '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(11, 0, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`风力 ${wind} 级`, fanX, fanY - 32);

    // 支架与加热/冰浴盘
    const standTopY = deskY - 46;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 58, deskY);
    ctx.lineTo(cx - 48, standTopY);
    ctx.lineTo(cx + 48, standTopY);
    ctx.lineTo(cx + 58, deskY);
    ctx.stroke();

    if (tempC <= 5) {
      ctx.fillStyle = '#bae6fd';
      roundRectPath(ctx, cx - 48, deskY - 18, 96, 18, 6);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(cx + i * 15 - 5, deskY - 25, 10, 8);
      }
    } else {
      ctx.fillStyle = '#f8fafc';
      roundRectPath(ctx, cx - 20, deskY - 24, 40, 24, 7);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (tempC > 26) {
        const power = clamp((tempC - 26) / 90, 0.25, 1.2);
        const flicker = this.reducedMotion ? 0 : Math.sin(this.time * 18) * 2.5;
        const fh = 14 + power * 16 + flicker;
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(cx - 9 * power, deskY - 26);
        ctx.quadraticCurveTo(cx, deskY - 26 - fh, cx + 9 * power, deskY - 26);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(cx - 4.5 * power, deskY - 26);
        ctx.quadraticCurveTo(cx, deskY - 26 - fh * 0.65, cx + 4.5 * power, deskY - 26);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 实验容器（宽度随表面积 1/2/3 直观展开：窄烧杯 -> 广口杯 -> 宽蒸发皿）
    const bw = surfaceArea === 3 ? 168 : (surfaceArea === 2 ? 124 : 84);
    const bh = surfaceArea === 3 ? 88 : (surfaceArea === 2 ? 104 : 114);
    const bx = cx - bw / 2;
    const by = standTopY - bh - 2;

    if (state === 'solid') {
      const iceGrad = ctx.createLinearGradient(bx, by + 26, bx + bw, by + bh);
      iceGrad.addColorStop(0, '#bae6fd');
      iceGrad.addColorStop(0.5, '#7dd3fc');
      iceGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = iceGrad;
      roundRectPath(ctx, bx + 5, by + 28, bw - 10, bh - 32, 8);
      ctx.fill();
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 12.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sublimating ? '🧊 冰块升华中' : '🧊 固态冰块', cx, by + bh * 0.64);
    } else {
      const waterLevel = state === 'gas' ? by + bh * 0.56 : by + bh * 0.34;
      const waterH = by + bh - 4 - waterLevel;
      const waveAmp = state === 'gas' ? 4 : (tempC >= 70 ? 2.4 : 1.4);
      ctx.save();
      roundRectPath(ctx, bx + 4, by + 6, bw - 8, bh - 10, 7);
      ctx.clip();
      const wGrad = ctx.createLinearGradient(bx, waterLevel, bx, by + bh);
      wGrad.addColorStop(0, state === 'gas' ? '#38bdf8' : '#60a5fa');
      wGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.moveTo(bx + 4, by + bh);
      for (let px = bx + 4; px <= bx + bw - 4; px += 8) {
        const wy = waterLevel + Math.sin(px * 0.08 + this.time * (state === 'gas' ? 10 : 3.5)) * waveAmp;
        ctx.lineTo(px, wy);
      }
      ctx.lineTo(bx + bw - 4, by + bh);
      ctx.closePath();
      ctx.fill();

      if (tempC >= 55) {
        const bubbleCount = state === 'gas' ? 14 : Math.floor((tempC - 50) / 7);
        for (let i = 0; i < bubbleCount; i++) {
          const prog = ((this.time * (state === 'gas' ? 1.5 : 0.7) + i * 0.27) % 1);
          const bpx = bx + 14 + ((i * 23) % Math.max(18, bw - 28));
          const bpy = by + bh - 8 - prog * Math.max(10, waterH - 4);
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.beginPath();
          ctx.arc(bpx, bpy, state === 'gas' ? 3.2 : 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 容器玻璃外框
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(bx - 4, by);
    ctx.lineTo(bx, by + 5);
    ctx.lineTo(bx, by + bh - 8);
    ctx.quadraticCurveTo(bx, by + bh, bx + 8, by + bh);
    ctx.lineTo(bx + bw - 8, by + bh);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw, by + bh - 8);
    ctx.lineTo(bx + bw, by);
    ctx.stroke();

    // 风力气流线条
    if (wind > 0) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < wind * 2; i++) {
        const p = ((this.time * (0.7 + wind * 0.35) + i * 0.21) % 1);
        const wx = fanX + 28 + p * (w - 92);
        const wy = by - 26 + (i % 3) * 20;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 24 + wind * 6, wy);
        ctx.stroke();
      }
    }

    // 上升蒸汽 / 蒸发 / 升华水汽粒子
    const showSteam = tempC >= 20 || sublimating;
    if (showSteam) {
      const count = state === 'gas' ? 10 : (sublimating ? 6 : Math.max(2, Math.round(rate * 2.4)));
      for (let i = 0; i < count; i++) {
        const p = ((this.time * (0.45 + rate * 0.14) + i * 0.17) % 1);
        const sx = bx + 16 + ((i * 29) % Math.max(20, bw - 32)) + Math.sin(p * 6 + i) * 5;
        const sy = by + 6 - p * Math.max(36, by - (cloudCy + 24));
        ctx.strokeStyle = sublimating
          ? `rgba(14, 165, 233, ${(1 - p) * 0.85})`
          : `rgba(100, 116, 139, ${(1 - p) * (state === 'gas' ? 0.72 : 0.48)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + 5, sy - 9, sx - 3, sy - 18);
        ctx.stroke();
      }
    }

    // 高空冷云触发降雨（液化）或降雪（凝华）
    if (depositing) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 14; i++) {
        const p = ((this.time * 0.55 + i * 0.13) % 1);
        const fx = cx - 58 + ((i * 23) % 116) + Math.sin(this.time * 3 + i) * 6;
        const fy = cloudCy + 22 + p * (by - cloudCy - 18);
        ctx.beginPath();
        ctx.arc(fx, fy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (condensing) {
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 12; i++) {
        const p = ((this.time * 1.25 + i * 0.15) % 1);
        const rx = cx - 56 + ((i * 21) % 112);
        const ry = cloudCy + 22 + p * (by - cloudCy - 16);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 11);
        ctx.stroke();
      }
    }

    // 底部自由实验蒸发速率仪表条
    this.drawEvapMeterBanner(ctx, x + 14, y + h - 50, w - 28, rate, evapLv, null);
  }

  drawEvapMeterBanner(ctx, x, y, w, rate, evapLv, targetRate) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    roundRectPath(ctx, x, y, w, 38, 10);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`蒸发速度：${rate.toFixed(2)}（${evapLv.label}）`, x + 12, y + 15);

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText(targetRate == null ? '自由观测模式' : '目标：极速蒸发', x + w - 12, y + 15);

    const barX = x + 12;
    const barY = y + 22;
    const barW = w - 24;
    ctx.fillStyle = '#e2e8f0';
    roundRectPath(ctx, barX, barY, barW, 9, 99);
    ctx.fill();

    const refMax = (targetRate ?? 3.5) * 1.3;
    const pct = clamp(rate / refMax, 0.05, 1);
    ctx.fillStyle = targetRate != null && rate >= targetRate ? '#16a34a' : evapLv.color;
    roundRectPath(ctx, barX, barY, barW * pct, 9, 99);
    ctx.fill();
  }

  drawThermometer(ctx, x, y, w, h) {
    const level = this.currentLevel();
    const isSandbox = this.mode === 'sandbox';
    const reading = isSandbox || level.controls.includes('temp') ? this.sim.tempC : this.sim.skyTempC;
    const minScale = isSandbox ? -30 : -20;
    const maxScale = isSandbox ? 130 : 120;
    const cx = x + w / 2;
    const tubeCx = x + 15;
    const tubeTop = y + 32;
    const tubeBottom = y + h - 56;
    const tubeH = tubeBottom - tubeTop;

    // 温度计底座卡片
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('温度计', cx, y + 18);

    // 玻璃管
    ctx.fillStyle = '#f1f5f9';
    roundRectPath(ctx, tubeCx - 5, tubeTop, 10, tubeH, 5);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 0℃ 与 100℃ 重要刻度
    const y0 = tubeBottom - ((0 - minScale) / (maxScale - minScale)) * tubeH;
    const y100 = tubeBottom - ((100 - minScale) / (maxScale - minScale)) * tubeH;

    ctx.strokeStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(tubeCx + 5, y0);
    ctx.lineTo(tubeCx + 11, y0);
    ctx.stroke();
    ctx.fillStyle = '#0284c7';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('0°', tubeCx + 12, y0 + 3);

    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(tubeCx + 5, y100);
    ctx.lineTo(tubeCx + 11, y100);
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.fillText('100', tubeCx + 12, y100 + 3);

    // 液柱填充
    const frac = clamp((reading - minScale) / (maxScale - minScale), 0.04, 1);
    const fillH = frac * tubeH;
    const mercuryColor = reading <= 0 ? '#0ea5e9' : (reading >= 95 ? '#ef4444' : '#f97316');
    ctx.fillStyle = mercuryColor;
    roundRectPath(ctx, tubeCx - 3.5, tubeBottom - fillH, 7, fillH + 4, 3.5);
    ctx.fill();

    // 底部玻璃球
    ctx.beginPath();
    ctx.arc(tubeCx, tubeBottom + 10, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 实时读数
    ctx.fillStyle = mercuryColor;
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${reading}℃`, cx, y + h - 14);
  }

  drawMicroscopePanel(ctx, x, y, w, h) {
    const micro = this.getMicroscopeMode();
    const cx = x + w / 2;
    const lensCy = y + 136;
    const lensR = 68;

    // 深蓝科学仪器外壳
    const panelGrad = ctx.createLinearGradient(x, y, x, y + h);
    panelGrad.addColorStop(0, '#0f172a');
    panelGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = panelGrad;
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔬 微观水分子放大镜', cx, y + 26);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.fillText('放大 100,000,000 倍', cx, y + 44);

    // 圆形目镜视野
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR, 0, Math.PI * 2);
    ctx.fillStyle = micro.mode === 'solid' ? '#082f49' : '#0c4a6e';
    ctx.fill();
    ctx.clip();

    // 固态冰晶格连线
    if (micro.mode === 'solid') {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      for (let i = 0; i < this.molecules.length; i++) {
        for (let j = i + 1; j < this.molecules.length; j++) {
          const a = this.molecules[i];
          const b = this.molecules[j];
          if (Math.hypot(a.gx - b.gx, a.gy - b.gy) <= 23) {
            ctx.beginPath();
            ctx.moveTo(cx + a.x, lensCy + a.y);
            ctx.lineTo(cx + b.x, lensCy + b.y);
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);
    }

    // 绘制 24 个可爱 H2O 分子（1 蓝氧原子 + 2 小白氢原子）
    for (const m of this.molecules) {
      const mx = cx + m.x;
      const my = lensCy + m.y;
      ctx.fillStyle = micro.mode === 'solid' ? '#7dd3fc' : (micro.mode === 'gas' ? '#f87171' : '#38bdf8');
      ctx.beginPath();
      ctx.arc(mx, my, 5.2, 0, Math.PI * 2);
      ctx.fill();

      // 两个小白氢原子
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(mx - 4.2, my - 3.6, 2.3, 0, Math.PI * 2);
      ctx.arc(mx + 4.2, my - 3.6, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 镜头玻璃反光弧线
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR - 7, Math.PI * 1.15, Math.PI * 1.48);
    ctx.stroke();
    ctx.restore();

    // 镜头外圈金属边
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, lensCy, lensR, 0, Math.PI * 2);
    ctx.stroke();

    // 下方分子状态说明
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(micro.title, cx, y + 234);

    // 自动折行显示简短科普
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11.5px sans-serif';
    this.drawWrappedText(ctx, micro.desc, cx, y + 254, w - 24, 16);

    // 底部能量活跃度条
    const barW = w - 34;
    const barX = x + 17;
    const barY = y + h - 30;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('分子运动速度', barX, barY - 6);

    ctx.fillStyle = '#334155';
    roundRectPath(ctx, barX, barY, barW, 8, 99);
    ctx.fill();
    ctx.fillStyle = micro.energy > 0.7 ? '#f97316' : (micro.energy < 0.28 ? '#38bdf8' : '#22c55e');
    roundRectPath(ctx, barX, barY, barW * clamp(micro.energy, 0.1, 1), 8, 99);
    ctx.fill();
  }

  drawWrappedText(ctx, text, cx, startY, maxWidth, lineHeight) {
    let line = '';
    let y = startY;
    for (const ch of text) {
      const next = line + ch;
      if (ctx.measureText(next).width > maxWidth && line.length > 0) {
        ctx.fillText(line, cx, y);
        line = ch;
        y += lineHeight;
      } else {
        line = next;
      }
    }
    if (line) ctx.fillText(line, cx, y);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new StatesLabGame();
});
