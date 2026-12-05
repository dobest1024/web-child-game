// 磁铁与电磁铁实验室 (magnet-lab) - Canvas 交互物理舞台、2D 磁场渲染与关卡控制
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
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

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
    };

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
      feedbackPulse: 0,
      callout: null,
    };

    this.drag = null;
    this.bindDOM();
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

    this.elFieldToggle = document.getElementById('field-toggle-btn');
    this.elLinesToggle = document.getElementById('lines-toggle-btn');
    this.elStatusPrimary = document.getElementById('status-primary');
    this.elStatusSecondary = document.getElementById('status-secondary');
    this.elPanelTitle = document.getElementById('panel-title');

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

    // L2 zones
    this.elCtrlBarZones.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-zone]');
      if (!btn) return;
      this.testBarZone(btn.dataset.zone);
    });

    // L3 hand magnet
    this.elFlipHandBtn.addEventListener('click', () => {
      this.flipHandMagnet();
    });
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
    this.elTestPassBtn.addEventListener('click', () => {
      this.triggerBarrierPassTest();
    });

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
        this.enterSandbox();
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
    this.anim.callout = { text, x: clamp(x, 95, W - 95), y: clamp(y, 35, H - 35), ttl: 2.2 };
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  renderNav() {
    // Total stars
    const earned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${earned} / ${LEVELS.length * 3}`;

    // Chapter strip + Sandbox tab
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

    // Level strip (or Sandbox presets)
    this.elLevelStrip.innerHTML = '';
    if (this.mode === 'sandbox') {
      for (const preset of SANDBOX_MODE.presets) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `lv-pill${this.sandbox.preset === preset.id ? ' active' : ''}`;
        pill.innerHTML = `<span class="lv-num">${preset.label}</span><span class="lv-stars">自由探究</span>`;
        pill.addEventListener('click', () => {
          sound.playClick();
          this.sandbox.preset = preset.id;
          if (preset.id === 'barField') {
            this.sandbox.showField = true;
            this.sandbox.showLines = true;
          }
          this.syncUI();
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

  loadLevel(index) {
    this.mode = 'level';
    this.levelIdx = clamp(index, 0, LEVELS.length - 1);
    const level = this.currentLevel();

    this.lab = cloneState(level.initialState);
    if (this.lab.showLines === undefined) {
      this.lab.showLines = true;
    }
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.drag = null;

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
    this.setFeedback('动手操作实验台，观察真实物理现象后再验证结果！');
    this.renderChoices(level);
    this.syncUI();
  }

  enterSandbox() {
    this.mode = 'sandbox';
    this.solved = false;
    this.drag = null;
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.renderSandboxMaterials();
    this.setFeedback('🧪 自由实验台：拖动磁铁、切换小磁针阵与磁感线、测试材质与屏蔽铁板，或自由调试电磁铁！');
    this.syncUI();
  }

  resetSandbox() {
    this.sandbox = cloneState(SANDBOX_MODE.initialState);
    this.sandboxExtra = {
      mag1: { x: 220, y: 190, angle: 0 },
      mag2: { x: 430, y: 190, angle: Math.PI },
      matId: 'ironNail',
      matX: 435,
      matY: 190,
      matMagX: 165,
      matMagY: 190,
    };
    this.syncUI();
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
    // 重置紧贴在一起的小车与手控磁铁，避免重叠便于再次推车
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

    // L12 crane pickup / release handling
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
      // 断电释放货物！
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

  syncUI() {
    this.renderNav();

    // Hide all modular controls first
    const allGroups = [
      this.elCtrlSort,
      this.elCtrlBarZones,
      this.elCtrlHand,
      this.elCtrlBarrierPass,
      this.elCtrlTransform,
      this.elCtrlMystery,
      this.elCtrlShield,
      this.elCtrlSandboxMats,
      this.elCtrlEm,
      this.elCtrlChoice,
    ];
    for (const el of allGroups) el.hidden = true;

    const st = this.activeState();
    const showField = Boolean(st.showField);
    const showLines = st.showLines !== false;

    this.elFieldToggle.classList.toggle('active', showField);
    this.elFieldToggle.setAttribute('aria-pressed', String(showField));
    this.elFieldToggle.textContent = showField ? '🧭 小磁针阵：开' : '🧭 小磁针阵：关';

    this.elLinesToggle.classList.toggle('active', showLines && showField);
    this.elLinesToggle.setAttribute('aria-pressed', String(showLines));
    this.elLinesToggle.textContent = showLines ? '✨ 磁感线：开' : '✨ 磁感线：关';
    this.elLinesToggle.hidden = !showField;

    if (this.mode === 'sandbox') {
      this.elQuestion.textContent = SANDBOX_MODE.description;
      this.elLevelTag.textContent = '🧪 自由沙盒';
      this.elLevelTag.className = 'level-tag sandbox';
      this.elPanelTitle.textContent = '🧪 自由沙盒控制台';
      this.syncSandboxControls();
      return;
    }

    const level = this.currentLevel();
    this.elQuestion.textContent = level.question;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elLevelTag.className = 'level-tag';
    this.elPanelTitle.textContent = '🎛️ 实验控制台';

    // Show scene-specific controls & update readouts
    switch (level.scene) {
      case 'materials': {
        this.elCtrlSort.hidden = false;
        this.renderMaterialSortUI();
        this.elCanvasHint.textContent = '拖动上方红蓝磁铁靠近台面物品测试，再分类';
        this.elStatusPrimary.className = 'status-pill primary-pill';
        this.elStatusPrimary.textContent = `🧪 已测 ${this.lab.testedIds.length} / ${level.items.length}`;
        const sortedCount = this.lab.sortedMagnetic.length + this.lab.sortedNonMagnetic.length;
        this.elStatusSecondary.textContent = `托盘已分 ${sortedCount} / ${level.items.length}`;
        break;
      }
      case 'barStrength': {
        this.elCtrlBarZones.hidden = false;
        this.elCtrlChoice.hidden = false;
        this.elCanvasHint.textContent = '点击或拖动回形针盒测试 A 左端 / B 中间 / C 右端';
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
        this.elCanvasHint.textContent = '打开下方小磁针阵开关，拖动或旋转磁铁观察磁感线方向';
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
        this.elCanvasHint.textContent = '切换塑料/玻璃/铝板/铁板并调节厚度，观察回形针何时掉落';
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

    // Sync active choice radio states
    if (!this.elCtrlChoice.hidden) {
      const cBtns = this.elChoiceList.querySelectorAll('[data-choice]');
      for (const b of cBtns) {
        const active = b.dataset.choice === this.lab.selectedChoice;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      }
    }
  }

  syncShieldUI(st, includeNone) {
    const trans = computeBarrierTransmission(st.barrierType, st.thicknessMm ?? 4);
    const pct = Math.round(trans * 100);
    this.elShieldTransVal.textContent = `透射 ${pct}%`;
    this.elThicknessVal.textContent = `${st.thicknessMm ?? 4} mm`;
    this.elThicknessSlider.value = String(st.thicknessMm ?? 4);

    // Build barrier buttons dynamically to support none in sandbox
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
      this.elCanvasHint.textContent = '点击画布上的刀开关/铁钉，或在右侧调匝数与电池节数';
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
      this.elCanvasHint.textContent = '自由拖动两块条形磁铁，观察双偶极 2D 磁场线实时弯曲变形';
      this.elStatusPrimary.className = 'status-pill primary-pill';
      this.elStatusPrimary.textContent = this.sandbox.secondMagnet ? '🧲 双磁铁实时叠加场' : '🧲 单磁铁偶极磁场';
      this.elStatusSecondary.textContent = '24 枚小磁针实时指向';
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

    this.setFeedback(`🎉 ${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');
    this.elScienceTitle.textContent = level.scienceCard.title;
    this.elScienceBody.textContent = level.scienceCard.body;
    this.elScienceFormula.textContent = level.scienceCard.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入自由实验台 🧪';
    this.elScienceCard.hidden = false;
    this.renderNav();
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
          // Click on a specimen to auto-test it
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
        // Click knife switch on canvas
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
      // 忽略不支持指针捕获环境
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
          if (this.anim.activeZone !== z) {
            this.testBarZone(z);
          }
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
          // 防止压住指南针表盘中心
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
        break;
      case 'sbMag2':
        this.sandboxExtra.mag2.x = clamp(nx, 70, W - 70);
        this.sandboxExtra.mag2.y = clamp(ny, 50, H - 50);
        break;
      case 'sbMatMag':
        this.sandboxExtra.matMagX = clamp(nx, 90, 245);
        this.sandboxExtra.matMagY = clamp(ny, 95, 285);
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
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.anim.lastFrame) / 1000));
      this.anim.lastFrame = ts;
      this.anim.time += dt;
      this.updatePhysics(dt);
      this.renderCanvas();
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  updatePhysics(dt) {
    if (this.anim.callout) {
      this.anim.callout.ttl -= dt;
      if (this.anim.callout.ttl <= 0) this.anim.callout = null;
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
      }
      return;
    }

    const level = this.currentLevel();

    // L1 smooth spring
    if (level.scene === 'materials') {
      this.checkMaterialProximity();
    }

    // L3 magnetic car physics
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

    // L4 barrier pass clip attraction
    if (level.scene === 'barrierPass') {
      const trans = computeBarrierTransmission(this.lab.barrierType, 3);
      const near = this.anim.passMagX >= 210 && trans > 0.5;
      const target = near ? 1 : 0;
      this.anim.clipOffset += (target - this.anim.clipOffset) * Math.min(1, dt * 10);
    }

    // L7 compass deflection physics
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
        if (defDeg >= 35) {
          this.elStatusPrimary.className = 'status-pill ok-pill';
        }
      }
    }

    // L11 electromagnet car push/pull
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

    // L12 crane gravity drop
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

    // 实验室柔和背景与精密方格纸底纹
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(1, '#eef2ff');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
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

    // 磁场线 + 24 枚小磁针底层渲染
    const st = this.activeState();
    const fieldSources = this.getActiveFieldSources();
    if (st.showField && fieldSources.magnets.length > 0) {
      if (st.showLines !== false) {
        this.drawFieldLines(ctx, fieldSources);
      }
      this.drawCompassArray(ctx, fieldSources);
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

    // 浮窗物理提示气泡
    if (this.anim.callout) {
      this.drawCallout(ctx, this.anim.callout);
    }
  }

  // ==================== 2D 磁场线与小磁针阵 ====================

  drawFieldLines(ctx, { magnets, barriers, ambientField }) {
    ctx.save();
    ctx.lineWidth = 1.6;
    const shieldBar = barriers.find((b) => b.type === 'iron');

    const traceStream = (startX, startY, dirSign) => {
      let x = startX;
      let y = startY;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const pts = [{ x, y }];

      for (let step = 0; step < 58; step++) {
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

      ctx.strokeStyle = 'rgba(37, 99, 235, 0.34)';
      ctx.stroke();

      // 始终沿着实际磁场方向（N -> S）绘制箭头
      if (pts.length > 8) {
        const idx = Math.floor(pts.length * 0.46);
        const mid = pts[idx];
        const nxt = pts[Math.min(pts.length - 1, idx + 1)];
        const ang = Math.atan2((nxt.y - mid.y) * dirSign, (nxt.x - mid.x) * dirSign);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(225, 29, 72, 0.56)';
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-4, -3.4);
        ctx.lineTo(-4, 3.4);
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
      // 从 S 极对称反向追踪几条入极远场流线，使左右偶极图形完整对称
      for (const rel of sBackAngles) {
        const ang = axis + Math.PI + rel;
        traceStream(sx + Math.cos(ang) * 16, sy + Math.sin(ang) * 16, -1);
      }
    }
    ctx.restore();
  }

  drawCompassArray(ctx, { magnets, barriers, ambientField }) {
    const cols = 6;
    const rows = 4;
    let idx = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = 74 + c * 98;
        const cy = 54 + r * 90;
        const i = idx++;

        // 使用旋转矩形包围盒避让磁铁主体，保留磁铁上下紧邻的小磁针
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
        const alpha = clamp(0.28 + Math.min(1, f.magnitude / 1.4) * 0.72, 0.28, 1);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalAlpha = alpha;

        // 迷你圆盘
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 旋转磁针（红尖头 = N，蓝尾 = S）
        ctx.rotate(this.anim.needleAngles[i]);
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(0, -3.6);
        ctx.lineTo(0, 3.6);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.moveTo(-11, 0);
        ctx.lineTo(0, -3.6);
        ctx.lineTo(0, 3.6);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    }
  }

  // ==================== 通用器材绘制 ====================

  drawBench(ctx, y = 315) {
    const g = ctx.createLinearGradient(0, y, 0, H);
    g.addColorStop(0, '#e2c9a6');
    g.addColorStop(0.14, '#d4b483');
    g.addColorStop(1, '#b8925e');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, W, H - y);
    ctx.fillStyle = '#9c7848';
    ctx.fillRect(0, y, W, 3);
  }

  drawBarMagnet(ctx, { x, y, angle = 0, halfLength = 52, halfHeight = 18, mystery = false, draggable = false }) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // 阴影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    roundRectPath(ctx, -halfLength + 3, -halfHeight + 5, halfLength * 2, halfHeight * 2, 7);
    ctx.fill();

    if (mystery) {
      // 无字包裹神秘磁铁
      ctx.fillStyle = '#94a3b8';
      roundRectPath(ctx, -halfLength, -halfHeight, halfLength * 2, halfHeight * 2, 7);
      ctx.fill();
      ctx.strokeStyle = '#475569';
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
    sGrad.addColorStop(0, '#3b82f6');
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
    nGrad.addColorStop(0, '#f43f5e');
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

    // 高光条
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(-halfLength + 5, -halfHeight + 3, halfLength * 2 - 10, 5);

    // 边框
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, -halfLength, -halfHeight, halfLength * 2, halfHeight * 2, 7);
    ctx.stroke();

    // 正立文字 S / N
    const drawPoleLabel = (text, lx) => {
      ctx.save();
      ctx.translate(lx, 0);
      ctx.rotate(-angle);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 1);
      ctx.restore();
    };
    drawPoleLabel('S', -halfLength * 0.56);
    drawPoleLabel('N', halfLength * 0.56);

    if (draggable) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawPaperclip(ctx, x, y, angle = 0, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#475569';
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
        ctx.fillStyle = '#64748b';
        ctx.fillRect(-19, -4, 30, 8);
        ctx.fillStyle = '#475569';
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
        ctx.strokeStyle = '#334155';
        for (let t = -20; t <= 20; t += 8) {
          ctx.beginPath();
          ctx.moveTo(t, -9);
          ctx.lineTo(t, -2);
          ctx.stroke();
        }
        break;
      case 'nickelCoin':
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#475569';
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
        ctx.fillStyle = '#78350f';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('铜', 0, 1);
        break;
      case 'aluminumCan':
        ctx.fillStyle = '#e5e7eb';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.8;
        roundRectPath(ctx, -18, -12, 36, 24, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Al 铝', 0, 1);
        break;
      case 'woodBlock':
        ctx.fillStyle = '#b45309';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.6;
        roundRectPath(ctx, -20, -13, 40, 26, 4);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.38)';
        ctx.beginPath();
        ctx.moveTo(-16, -4);
        ctx.lineTo(16, -4);
        ctx.moveTo(-16, 4);
        ctx.lineTo(16, 4);
        ctx.stroke();
        break;
      case 'plasticCup':
        ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.strokeStyle = '#0284c7';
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

    ctx.restore();
  }

  drawBarrier(ctx, x, yTop, yBot, type, thicknessMm = 4) {
    if (type === 'none') return;
    const h = yBot - yTop;
    const w = type === 'water' ? 56 : clamp(10 + thicknessMm * 3.4, 12, 40);
    const left = x - w / 2;

    ctx.save();
    if (type === 'water') {
      // 透明水槽 + 水波
      ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.fillRect(left + 3, yTop + 16, w - 6, h - 19);
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, left, yTop, w, h, 6);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      const wave = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3.2) * 3;
      ctx.moveTo(left + 4, yTop + 16 + wave);
      ctx.quadraticCurveTo(x, yTop + 12 - wave, left + w - 4, yTop + 16 + wave);
      ctx.stroke();
    } else if (type === 'iron') {
      const g = ctx.createLinearGradient(left, 0, left + w, 0);
      g.addColorStop(0, '#334155');
      g.addColorStop(0.5, '#64748b');
      g.addColorStop(1, '#1e293b');
      ctx.fillStyle = g;
      roundRectPath(ctx, left, yTop, w, h, 4);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
      // 铆钉装饰
      ctx.fillStyle = '#94a3b8';
      for (const ry of [yTop + 16, yBot - 16]) {
        ctx.beginPath();
        ctx.arc(x, ry, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // 铁板导磁分流示意线
      if (computeBarrierTransmission('iron', thicknessMm) <= 0.2) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 1.6;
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
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(left + 3, yTop + 40);
        ctx.lineTo(left + w - 3, yTop + 18);
        ctx.moveTo(left + 3, yTop + 130);
        ctx.lineTo(left + w - 3, yTop + 108);
        ctx.stroke();
      }
    }

    // 底部标签
    ctx.fillStyle = '#1e293b';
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

    // 车身底盘
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -46, 12, 92, 22, 8);
    ctx.fill();
    ctx.stroke();

    // 车轮
    for (const wx of [-28, 28]) {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(wx, 36, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(wx, 36, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 车顶绑定的磁铁
    const angle = leftPole === 'N' ? Math.PI : 0;
    this.drawBarMagnet(ctx, { x: 0, y: 0, angle, halfLength: 44, halfHeight: 15 });

    ctx.restore();
  }

  drawForceArcs(ctx, x1, x2, y, mode) {
    ctx.save();
    const mid = (x1 + x2) / 2;
    const pulse = this.reducedMotion ? 0.5 : (this.anim.time * 2.6) % 1;
    ctx.strokeStyle = mode === 'repel' ? 'rgba(225, 29, 72, 0.72)' : 'rgba(37, 99, 235, 0.72)';
    ctx.lineWidth = 2.4;

    for (let i = 0; i < 3; i++) {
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
    ctx.font = 'bold 13px sans-serif';
    const w = Math.max(130, ctx.measureText(callout.text).width + 26);
    const h = 30;
    const x = clamp(callout.x - w / 2, 10, W - w - 10);
    const y = clamp(callout.y - h / 2, 10, H - h - 10);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    roundRectPath(ctx, x, y, w, h, 99);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(callout.text, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  // ==================== 11 关专用场景渲染 ====================

  renderMaterialsScene(ctx) {
    this.drawBench(ctx, 296);

    // 底部 6 个样品位置
    for (const spec of this.anim.specimens) {
      const mat = MATERIALS[spec.id];
      const tested = this.lab.testedIds.includes(spec.id);
      const inMag = this.lab.sortedMagnetic.includes(spec.id);
      const inNon = this.lab.sortedNonMagnetic.includes(spec.id);

      // 托盘底垫
      ctx.fillStyle = inMag ? '#ffe4e6' : (inNon ? '#e2e8f0' : 'rgba(255,255,255,0.75)');
      ctx.strokeStyle = inMag ? '#e11d48' : (inNon ? '#475569' : '#cbd5e1');
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, spec.homeX - 38, spec.homeY + 18, 76, 36, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(mat.name, spec.homeX, spec.homeY + 34);

      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillStyle = inMag ? '#be123c' : (inNon ? '#475569' : (tested ? '#0284c7' : '#94a3b8'));
      ctx.fillText(
        inMag ? '🧲 能吸' : (inNon ? '🚫 不吸' : (tested ? '已测试' : '待测试')),
        spec.homeX,
        spec.homeY + 48,
      );

      this.drawSpecimen(ctx, spec.id, spec.x, spec.y);
    }

    // 顶部可拖动条形磁铁
    this.drawBarMagnet(ctx, { x: this.anim.barMagX, y: this.anim.barMagY, angle: 0, halfLength: 54, draggable: true });
  }

  renderBarStrengthScene(ctx) {
    this.drawBench(ctx, 316);

    // 铁架台支撑大号条形磁铁
    ctx.fillStyle = '#64748b';
    ctx.fillRect(313, 30, 14, 78);
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 270, 22, 100, 14, 5);
    ctx.fill();

    this.drawBarMagnet(ctx, { x: 320, y: 128, angle: 0, halfLength: 152, halfHeight: 24 });

    // A / B / C 三个测试区标牌 + 已挂回形针链
    const zones = [
      { id: 'left', x: 195, label: 'A 左端' },
      { id: 'middle', x: 320, label: 'B 正中间' },
      { id: 'right', x: 445, label: 'C 右端' },
    ];

    for (const z of zones) {
      const tested = this.lab.testedZones.includes(z.id);
      const clips = this.lab.zoneResults[z.id] ?? 0;

      // 区域虚线框
      ctx.save();
      ctx.strokeStyle = this.anim.activeZone === z.id ? '#f59e0b' : (tested ? '#16a34a' : '#94a3b8');
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      roundRectPath(ctx, z.x - 42, 155, 84, 118, 10);
      ctx.stroke();
      ctx.setLineDash([]);

      // 标签徽章
      ctx.fillStyle = tested ? '#dcfce7' : '#ffffff';
      roundRectPath(ctx, z.x - 36, 72, 72, 24, 99);
      ctx.fill();
      ctx.strokeStyle = tested ? '#16a34a' : '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(z.label, z.x, 88);

      // 挂起的回形针串
      if (tested) {
        const sway = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3 + z.x) * 0.08;
        for (let i = 0; i < clips; i++) {
          const col = (i % 3) - 1;
          const row = Math.floor(i / 3);
          this.drawPaperclip(ctx, z.x + col * 14, 168 + row * 19, sway, 0.95);
        }
        ctx.fillStyle = clips > 0 ? '#be123c' : '#475569';
        ctx.font = '900 13px sans-serif';
        ctx.fillText(`${clips} 枚`, z.x, 264);
      }
      ctx.restore();
    }

    // 底部可拖动回形针盒
    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    roundRectPath(ctx, this.anim.trayX - 54, this.anim.trayY - 14, 108, 34, 10);
    ctx.fill();
    ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      this.drawPaperclip(ctx, this.anim.trayX + i * 13, this.anim.trayY + 2, 0.4 * i, 0.78);
    }
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('回形针测试盒', this.anim.trayX, this.anim.trayY + 34);
    ctx.restore();
  }

  renderMagCarScene(ctx, level) {
    this.drawBench(ctx, 286);

    // 轨道刻度线
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(36, 280, W - 72, 8);
    for (let tx = 60; tx <= 580; tx += 40) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(tx, 280, 2, 10);
    }

    // 终点旗帜
    const fx = level.finishX || 500;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, 142);
    ctx.lineTo(fx, 286);
    ctx.stroke();
    ctx.fillStyle = this.lab.carCrossedFinish ? '#16a34a' : '#ef4444';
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

    // 手控磁铁
    const handAngle = this.lab.handFacingPole === 'N' ? 0 : Math.PI;
    this.drawBarMagnet(ctx, { x: this.lab.handX || 110, y: 235, angle: handAngle, halfLength: 52, draggable: true });
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('手控磁铁（可拖动）', this.lab.handX || 110, 204);

    // 磁力作用弧线
    const handRight = (this.lab.handX || 110) + 52;
    const carLeft = (this.lab.carX || 255) - 46;
    if (carLeft - handRight < 155) {
      const inter = evaluatePoleInteraction(this.lab.handFacingPole, level.carFacingPole || 'N');
      this.drawForceArcs(ctx, handRight, carLeft, 235, inter);
    }

    // 磁力小车（左端 N 极，右端 S 极）
    this.drawMagCar(ctx, this.lab.carX || 255, 235, level.carFacingPole || 'N');
  }

  renderBarrierPassScene(ctx) {
    this.drawBench(ctx, 326);

    // 中间隔板
    const type = this.lab.barrierType || 'paper';
    this.drawBarrier(ctx, 325, 68, 312, type, 3);

    // 左侧可拖动磁铁
    this.drawBarMagnet(ctx, { x: this.anim.passMagX, y: this.anim.passMagY, angle: 0, halfLength: 54, draggable: true });

    // 右侧被救回形针（靠近隔板时会“啪”地紧贴隔板另一面跟着上下移动）
    const clipX = 468 - this.anim.clipOffset * 104;
    const clipY = 190 + (this.anim.passMagY - 190) * this.anim.clipOffset;
    if (this.anim.clipOffset > 0.35) {
      ctx.strokeStyle = 'rgba(225, 29, 72, 0.45)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.anim.passMagX + 54, this.anim.passMagY);
      ctx.lineTo(clipX, clipY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.drawPaperclip(ctx, clipX, clipY, Math.PI / 2 - 0.2 * this.anim.clipOffset, 1.8);

    ctx.fillStyle = '#334155';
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

    // 精密指南针大表盘
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 刻度与方位字
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e11d48';
    ctx.fillText('北 N', 0, -50);
    ctx.fillStyle = '#334155';
    ctx.fillText('南 S', 0, 50);
    ctx.fillText('东 E', 50, 0);
    ctx.fillText('西 W', -50, 0);

    // 旋转指南针大指针
    ctx.rotate(this.anim.compassAngle);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.moveTo(42, 0);
    ctx.lineTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#2563eb';
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 偏转角度标牌
    const curDeg = computeCompassDeflectionDeg(this.anim.compassAngle);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`当前偏转：${curDeg}°（记录最大 ${this.lab.maxDeflectionDeg}°）`, cx, 294);

    // 可拖动条形磁铁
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

    // 左侧固定强磁铁
    this.drawBarMagnet(ctx, { x: 145, y: 190, angle: 0, halfLength: 56, halfHeight: 20 });

    // 中间隔板
    const type = this.lab.barrierType || 'plastic';
    const thick = this.lab.thicknessMm ?? 2;
    this.drawBarrier(ctx, 310, 65, 315, type, thick);

    // 右侧悬挂回形针摆（根据磁场透射率动态倾斜吸引或垂落！）
    const trans = computeBarrierTransmission(type, thick);
    const pivotX = 468;
    const pivotY = 104;

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pivotX - 30, pivotY);
    ctx.lineTo(pivotX + 30, pivotY);
    ctx.stroke();

    const pullAngle = trans * 1.15; // 透射率高 -> 大幅向左偏转吸向磁铁；铁板屏蔽 -> 几乎垂直掉下！
    const stringLen = 108;
    const bobX = pivotX - Math.sin(pullAngle) * stringLen;
    const bobY = pivotY + Math.cos(pullAngle) * stringLen;

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(pivotX, pivotY);
    ctx.lineTo(bobX, bobY);
    ctx.stroke();

    this.drawPaperclip(ctx, bobX, bobY, pullAngle, 1.75);

    ctx.fillStyle = trans <= 0.15 ? '#15803d' : '#be123c';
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

    // 1–3 节串联电池组坐标
    const bats = st.batteries ?? 1;
    const cellW = 46;
    const totalW = bats * cellW;
    const startX = 164 - totalW / 2;
    const leftTermX = pol === -1 ? startX - 5 : startX;
    const rightTermX = pol === 1 ? startX + totalW : startX + totalW - 4;

    // 导线回路（直接闭合接到电池组左右极柱，无断点）
    ctx.strokeStyle = closed ? '#ef4444' : '#64748b';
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

    // 电流流动动态光点
    if (closed && !this.reducedMotion) {
      const speed = 1.1 + bats * 0.65;
      const offset = ((this.anim.time * speed * pol) % 1 + 1) % 1;
      ctx.fillStyle = '#fbbf24';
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

    // 1–3 节串联电池组绘制
    for (let i = 0; i < bats; i++) {
      const bx = startX + i * cellW;
      const by = 108;
      ctx.fillStyle = '#16a34a';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2;
      roundRectPath(ctx, bx, by, cellW - 4, 32, 5);
      ctx.fill();
      ctx.stroke();

      // 正极铜帽（随 polarity 翻转左右）
      const capX = pol === 1 ? bx + cellW - 4 : bx - 5;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(capX, by + 9, 5, 14);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pol === 1 ? '-   +' : '+   -', bx + (cellW - 4) / 2, by + 20);
    }
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`电池组（${bats} 节）`, 164, 157);

    // 刀开关（画布可点）
    ctx.fillStyle = '#cbd5e1';
    roundRectPath(ctx, 108, 270, 90, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(122, 282, 5, 0, Math.PI * 2);
    ctx.arc(184, 282, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = closed ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(122, 282);
    if (closed) {
      ctx.lineTo(184, 282);
    } else {
      ctx.lineTo(174, 250);
    }
    ctx.stroke();
    ctx.fillStyle = closed ? '#15803d' : '#b91c1c';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(closed ? '开关：闭合' : '开关：断开', 153, 308);

    // 电磁铁主体（中心铁芯 + 铜线圈）
    const coilX = 352;
    const coilY = 162;
    const coilW = 134;

    if (em.active) {
      const glow = ctx.createRadialGradient(coilX + coilW / 2, coilY, 16, coilX + coilW / 2, coilY, 96);
      glow.addColorStop(0, `rgba(251, 191, 36, ${Math.min(0.42, 0.14 + em.strengthScore / 260)})`);
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(coilX + coilW / 2, coilY, 96, 0, Math.PI * 2);
      ctx.fill();
    }

    // 铁芯（可插拔）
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
    } else {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      roundRectPath(ctx, coilX - 10, coilY - 11, coilW + 20, 22, 4);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 绕制铜线圈匝数可视化
    const loops = clamp(Math.round((st.coilTurns ?? 20) / 3.2), 5, 22);
    const stepX = coilW / loops;
    for (let i = 0; i < loops; i++) {
      const lx = coilX + i * stepX + stepX * 0.5;
      ctx.strokeStyle = closed ? '#f59e0b' : '#b45309';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(lx, coilY, 4.5, 22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 通电时标注电磁铁 N / S 极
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

    // 回形针吸起链条与底部托盘
    const lifted = em.liftedClips;
    const totalClips = 20;
    const sway = this.reducedMotion ? 0 : Math.sin(this.anim.time * 3.5) * 0.08;
    for (let i = 0; i < lifted; i++) {
      const col = (i % 4) - 1.5;
      const row = Math.floor(i / 4);
      const px = coilX + coilW + 16 + col * 11;
      const py = coilY + 26 + row * 17;
      this.drawPaperclip(ctx, px, py, sway, 0.9);
    }

    // 底部剩余未吸起的回形针盘
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 430, 300, 146, 28, 10);
    ctx.fill();
    ctx.stroke();
    const remain = Math.max(0, totalClips - lifted);
    for (let i = 0; i < remain; i++) {
      const px = 446 + (i % 10) * 12;
      const py = 310 + Math.floor(i / 10) * 8;
      this.drawPaperclip(ctx, px, py, 0.8 + i * 0.2, 0.72);
    }

    // 目标进度文字
    if (level && level.targetClips) {
      ctx.fillStyle = lifted >= level.targetClips ? '#15803d' : '#1e293b';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`已吸起 ${lifted} / 目标 ${level.targetClips} 枚回形针`, 503, 346);
    }
  }

  renderEmCarScene(ctx, level) {
    this.drawBench(ctx, 286);
    const em = computeElectromagnetStrength(this.lab);
    const closed = Boolean(this.lab.switchClosed);
    const pol = (this.lab.polarity ?? 1) < 0 ? -1 : 1;

    // 轨道与终点旗
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(210, 280, 395, 8);
    const fx = level.finishX || 500;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, 142);
    ctx.lineTo(fx, 286);
    ctx.stroke();
    ctx.fillStyle = this.lab.carCrossedFinish ? '#16a34a' : '#ef4444';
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

    // 左侧固定电磁铁 + 顶部可切换正负极电池盒 + 底部开关
    ctx.strokeStyle = closed ? '#ef4444' : '#64748b';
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

    // 电池盒（指示方向）
    ctx.fillStyle = '#16a34a';
    roundRectPath(ctx, 76, 94, 90, 34, 6);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(pol === 1 ? 166 : 70, 102, 6, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pol === 1 ? '-   2节电池   +' : '+   2节电池   -', 121, 116);

    // 电磁铁线圈与铁芯
    ctx.fillStyle = '#64748b';
    roundRectPath(ctx, 74, 223, 142, 24, 5);
    ctx.fill();
    for (let i = 0; i < 12; i++) {
      ctx.strokeStyle = closed ? '#f59e0b' : '#b45309';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(90 + i * 9.5, 235, 4, 20, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 开关
    ctx.fillStyle = '#cbd5e1';
    roundRectPath(ctx, 78, 296, 82, 22, 6);
    ctx.fill();
    ctx.strokeStyle = closed ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(90, 307);
    ctx.lineTo(closed ? 148 : 138, closed ? 307 : 278);
    ctx.stroke();

    // 磁极徽章 + 斥力/引力弧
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

    // 小车（左 S 右 N）
    this.drawMagCar(ctx, this.lab.carX || 280, 235, level.carFacingPole || 'S');
  }

  renderEmCraneScene(ctx, level) {
    // 地面
    this.drawBench(ctx, 314);

    // 顶部龙门吊轨道梁（黄黑工业警示条）
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(28, 44, W - 56, 20);
    ctx.fillStyle = '#1e293b';
    for (let sx = 34; sx < W - 50; sx += 28) {
      ctx.fillRect(sx, 44, 12, 20);
    }
    ctx.fillStyle = '#475569';
    ctx.fillRect(36, 64, 16, 250);
    ctx.fillRect(W - 52, 64, 16, 250);

    // 左侧钢铁货场标牌
    ctx.fillStyle = '#e2e8f0';
    roundRectPath(ctx, 112, 318, 108, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('钢铁货场（起点）', 166, 335);

    // 右侧绿色卡车
    const tx = level.truckX || 485;
    ctx.fillStyle = '#16a34a';
    roundRectPath(ctx, tx - 66, 268, 118, 38, 6);
    ctx.fill();
    ctx.fillStyle = '#dcfce7';
    ctx.fillRect(tx - 60, 274, 106, 24);
    ctx.fillStyle = '#15803d';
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
    ctx.fillStyle = '#15803d';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('目标卡车车厢', tx, 344);

    // 行车与电磁吸盘
    const cx = this.lab.craneX ?? 165;
    const em = computeElectromagnetStrength(this.lab);
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, cx - 28, 36, 56, 32, 7);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, 68);
    ctx.lineTo(cx, 138);
    ctx.stroke();

    // 电磁吸盘
    if (em.active) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.beginPath();
      ctx.arc(cx, 152, 52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = em.active ? '#d97706' : '#64748b';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, cx - 44, 136, 88, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(em.active ? `⚡ 通电 (${em.liftedClips}档)` : '🔌 已断电', cx, 154);

    // 重型钢铁捆货物
    const gx = this.anim.cargoX;
    const gy = this.anim.cargoY;
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    roundRectPath(ctx, gx - 36, gy - 16, 72, 30, 5);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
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

  renderSandboxScene(ctx) {
    const p = this.sandbox.preset;
    if (p === 'barField') {
      this.drawBarMagnet(ctx, { ...this.sandboxExtra.mag1, halfLength: 54, draggable: true });
      if (this.sandbox.secondMagnet) {
        this.drawBarMagnet(ctx, { ...this.sandboxExtra.mag2, halfLength: 54, draggable: true });
      }
      return;
    }

    if (p === 'materials') {
      this.drawBench(ctx, 326);
      this.drawBarrier(ctx, 310, 62, 316, this.sandbox.barrierType, this.sandbox.thicknessMm ?? 4);
      this.drawBarMagnet(ctx, { x: this.sandboxExtra.matMagX, y: this.sandboxExtra.matMagY, angle: 0, halfLength: 54, draggable: true });
      this.drawSpecimen(ctx, this.sandboxExtra.matId, this.sandboxExtra.matX, this.sandboxExtra.matY);
      const mat = MATERIALS[this.sandboxExtra.matId];
      ctx.fillStyle = '#1e293b';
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
