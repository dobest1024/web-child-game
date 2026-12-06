// 风力帆船航海记 - Pro 流体与帆船空气动力学实验台主逻辑
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';
import {
  NO_GO_ANGLE,
  calculateApparentWindAngle,
  calculateSignedWindAngle,
  isInNoGoZone,
  calculateThrust,
  checkCollision,
  isAtDestination,
  calculateStars,
  sanitizeProgress,
  computeOptimalSailAngle,
  computeAeroForces,
  computePolarSpeedCurve,
  sampleAirflowField,
} from './engine.js';
import {
  LEVELS,
  CHAPTERS,
  WIND_TUNNEL_PRESETS,
  POE_QUESTIONS,
} from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:wind-sailor';
const WORLD_W = 800;
const WORLD_H = 420;
const NAV_Y_OFFSET = 20; // 将原 800x380 关卡坐标垂直居中到 800x420 画布
const WT_CX = 336;
const WT_CY = 228;
const WT_MAST_Y = WT_CY - 32;
const WT_SAIL_LEN = 104;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

class WindSailorLab {
  constructor() {
    this.mode = 'nav'; // 'nav' | 'wind-tunnel'
    this.currentChapterIndex = 0;
    this.currentLevelIndex = 0;
    this.activePresetId = 'preset-beam';
    this.progress = this.loadProgress();

    // 航海模式船体物理状态
    this.ship = {
      x: 100,
      y: 100,
      heading: 90, // 罗盘方位：0=北, 90=东, 180=南, 270=西
      speed: 0, // 内部像素航速 (保持原 12 关节奏与 parTime 兼容)
      sailTrim: 1.0, // 0.4 ~ 1.0
      radius: 14,
      rudderTurn: 0, // -1 左舵, 0 回正, +1 右舵 (用于视觉渲染)
    };
    this.wind = { deg: 270, speed: 1.5, name: '西风 (向东吹)' };
    this.crashCount = 0;
    this.elapsedTime = 0;
    this.isRunning = true;
    this.wakeTrail = [];

    // 帆船风洞自由实验台状态
    this.wt = {
      twaDeg: 100,
      sailAngleDeg: 42,
      windSpeedKt: 16,
      keelEnabled: true,
      driftPhase: 0,
      visitedBeam: false,
      visitedDownwind: false,
      draggingBoom: false,
    };

    // 通用仿真与实验室组件状态
    this.showVectors = true;
    this.simTime = 0;
    this.lastFrameTime = performance.now();
    this.lastProbeRefresh = 0;
    this.lastPolarSync = 0;
    this.snapshot = null;
    this.currentAero = computeAeroForces({ twaDeg: 180, windSpeedKt: 12 });
    this.currentPoeId = 'reach-vs-downwind';
    this.activeKeys = new Set();

    this.initDOMElements();
    this.initLabKit();
    this.initCanvas();
    this.bindEvents();
    this.renderChapterStrip();
    this.loadLevel(0, false);
    this.startLoop();
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw);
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
        // 忽略无痕模式下 localStorage 限制
      }
    }
  }

  initDOMElements() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elMarineTitle = document.getElementById('marine-title');
    this.elMarineDesc = document.getElementById('marine-desc');
    this.elLevelTag = document.getElementById('level-tag');
    this.elWindVane = document.getElementById('wind-vane-badge');

    this.canvas = document.getElementById('marine-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elHudTimeChip = document.getElementById('hud-time-chip');
    this.elHudSnapshotChip = document.getElementById('hud-snapshot-chip');
    this.elHudWarning = document.getElementById('hud-warning');
    this.elCanvasHint = document.getElementById('canvas-hint-chip');

    this.elVectorToggleBtn = document.getElementById('vector-toggle-btn');
    this.elHudRegimePill = document.getElementById('hud-regime-pill');
    this.elHudHeadingPill = document.getElementById('hud-heading-pill');
    this.elHudSpeedPill = document.getElementById('hud-speed-pill');
    this.elStageResetBtn = document.getElementById('stage-reset-btn');

    // OLED Telemetry
    this.elTeleTwa = document.getElementById('tele-twa');
    this.elTeleAoa = document.getElementById('tele-aoa');
    this.elTeleSpeed = document.getElementById('tele-speed');
    this.elTeleLiftThrust = document.getElementById('tele-lift-thrust');
    this.elTeleKeel = document.getElementById('tele-keel');
    this.elTeleRegime = document.getElementById('tele-regime');

    // Navigation Controls
    this.elCtrlNav = document.getElementById('ctrl-nav-helm');
    this.elNavHeadingVal = document.getElementById('nav-heading-val');
    this.elSteerLeftBtn = document.getElementById('steer-left-btn');
    this.elSteerRightBtn = document.getElementById('steer-right-btn');
    this.elNavTrimSlider = document.getElementById('nav-trim-slider');
    this.elSailTrimVal = document.getElementById('sail-trim-val');
    this.elTrimInBtn = document.getElementById('trim-in-btn');
    this.elTrimOutBtn = document.getElementById('trim-out-btn');
    this.elNavAutoTrimBtn = document.getElementById('nav-auto-trim-btn');
    this.elNavRecordBtn = document.getElementById('nav-record-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');

    // Wind Tunnel Controls
    this.elCtrlWt = document.getElementById('ctrl-wind-tunnel');
    this.elWtTwaSlider = document.getElementById('wt-twa-slider');
    this.elWtTwaVal = document.getElementById('wt-twa-val');
    this.elWtTwaDec = document.getElementById('wt-twa-dec');
    this.elWtTwaInc = document.getElementById('wt-twa-inc');

    this.elWtSailSlider = document.getElementById('wt-sail-slider');
    this.elWtSailVal = document.getElementById('wt-sail-val');
    this.elWtSailDec = document.getElementById('wt-sail-dec');
    this.elWtSailInc = document.getElementById('wt-sail-inc');
    this.elWtAoaHint = document.getElementById('wt-aoa-hint');
    this.elWtOptimalSailBtn = document.getElementById('wt-optimal-sail-btn');

    this.elWtWindSlider = document.getElementById('wt-wind-slider');
    this.elWtWindVal = document.getElementById('wt-wind-val');
    this.elWtWindDec = document.getElementById('wt-wind-dec');
    this.elWtWindInc = document.getElementById('wt-wind-inc');

    this.elWtKeelBadge = document.getElementById('wt-keel-badge');
    this.elWtKeelToggle = document.getElementById('wt-keel-toggle');
    this.elWtRecordBtn = document.getElementById('wt-record-btn');
    this.elWtVerifyPoeBtn = document.getElementById('wt-verify-poe-btn');

    // Vector legend readouts
    this.elVectorLeeway = document.getElementById('vector-leeway-readout');
    this.elVAppWind = document.getElementById('v-appwind');
    this.elVLift = document.getElementById('v-lift');
    this.elVDrag = document.getElementById('v-drag');
    this.elVKeel = document.getElementById('v-keel');
    this.elVThrust = document.getElementById('v-thrust');
    this.elFeedback = document.getElementById('feedback-box');

    // Polar chart pills & Guide button
    this.elPolarPeakPill = document.getElementById('polar-peak-pill');
    this.elPolarLivePill = document.getElementById('polar-live-pill');
    this.elGuideOpenWtBtn = document.getElementById('guide-open-wt-btn');

    // Modal
    this.elModal = document.getElementById('win-modal');
    this.elModalStars = document.getElementById('modal-stars');
    this.elModalMsg = document.getElementById('modal-msg');
    this.elNextLevelBtn = document.getElementById('next-level-btn');
    this.elRetryBtn = document.getElementById('retry-btn');
  }

  initLabKit() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'PHY-11',
      discipline: '流体与帆船动力学',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 航海操控',
          data: '📊 极速曲线与记录',
          guide: '📖 伯努利升力与风洞',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updatePolarChart(true);
            this.polarChart?.render();
          }
        },
      },
    });

    this.timeController = createTimeController(document.getElementById('timebar-mount'), {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 20,
      allowSnapshot: true,
      snapshotLabel: '定格对比航态',
      allowProbeToggle: true,
      probeLabel: '风速流场探针',
      onStep: (dt) => {
        this.stepSimulation(dt);
        this.render();
      },
      onSnapshot: (active) => {
        this.toggleSnapshot(active);
      },
      onProbeToggle: (active) => {
        this.probe.setEnabled(active);
        if (active) {
          this.setFeedback(
            '🔍 风速流场探针已开启！拖动十字准星到帆面背风外侧（青蓝流线）与迎风内侧（琥珀流线），对比流速与压强变化！',
            'ok',
          );
        }
      },
    });

    this.probe = createCanvasProbe(this.canvas, {
      label: '风速流场探针',
      unit: 'kt',
      style: 'crosshair',
      enabled: false,
      defaultPos: { nx: 0.36, ny: 0.45 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    this.polarChart = createLiveChart(document.getElementById('polar-chart-mount'), {
      title: '帆船极速曲线 (船速 vs 真风角 TWA)',
      xLabel: '真风角 TWA',
      xUnit: '°',
      yLabel: '航速',
      yUnit: 'kt',
      xRange: [0, 180],
      height: 195,
      maxPoints: 200,
      series: [
        { id: 'optimal', label: '最佳配帆曲线', color: '#1d4ed8' },
        { id: 'compare', label: '当前工况曲线', color: '#0f766e', dashed: true },
        { id: 'live', label: '当前航态点', color: '#f59e0b' },
      ],
    });

    this.notebook = createDataNotebook(document.getElementById('notebook-mount'), {
      title: '航海与风洞实验记录本',
      labTitle: '风力帆船空气动力学实验 (PHY-11)',
      columns: [
        { key: 'mode', label: '水域/模式' },
        { key: 'twa', label: '真风角', unit: '°' },
        { key: 'sailAngle', label: '帆角', unit: '°' },
        { key: 'thrustSpeed', label: '推力 / 船速' },
        { key: 'regime', label: '航行状态' },
      ],
      onRecord: () => {
        const row = this.buildRecordRow();
        setTimeout(() => {
          this.workbench.setDataBadge(this.notebook.getRows().length);
        }, 0);
        sound.playShipBell();
        this.setFeedback(`📝 已记录本组数据：TWA ${row.twa}° · 帆角 ${row.sailAngle}° · ${row.thrustSpeed}（${row.regime}）`, 'ok');
        return row;
      },
      onClear: () => {
        this.workbench.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildLabSummary(rows),
    });

    this.predictGate = createPredictGate(document.getElementById('predict-mount'), {
      ...POE_QUESTIONS[this.currentPoeId],
      onLock: () => {
        this.setFeedback('🔒 已锁定你的科学猜想！继续航行或切换风洞角度，看看实测结果是否一致吧。', '');
      },
    });
  }

  initCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const cssW = Math.max(300, Math.round(rect.width || WORLD_W));
    const cssH = Math.max(180, Math.round(rect.height || WORLD_H));
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      this.initCanvas();
    });

    this.elMuteBtn.addEventListener('click', () => {
      const isMuted = sound.toggleMute();
      this.elMuteBtn.textContent = isMuted ? '🔇 静音' : '🔊 声音';
    });

    this.elVectorToggleBtn.addEventListener('click', () => {
      this.toggleVectors();
    });

    this.elStageResetBtn.addEventListener('click', () => {
      this.resetCurrentMode();
    });

    this.elResetBtn.addEventListener('click', () => {
      this.resetCurrentMode();
    });

    this.elHintBtn.addEventListener('click', () => {
      const level = LEVELS[this.currentLevelIndex];
      this.setFeedback(`💡 航海提示：${level.hint}`, 'warn');
    });

    // 航海模式长按舵盘按钮
    const setupHoldBtn = (btn, delta, turnDir) => {
      let interval = null;
      const start = (e) => {
        e.preventDefault();
        stop();
        this.ship.rudderTurn = turnDir;
        this.steer(delta);
        interval = setInterval(() => {
          this.ship.rudderTurn = turnDir;
          this.steer(delta);
        }, 55);
      };
      const stop = () => {
        if (interval) clearInterval(interval);
        interval = null;
        this.ship.rudderTurn = 0;
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointerleave', stop);
      btn.addEventListener('pointercancel', stop);
      window.addEventListener('blur', stop);
    };

    setupHoldBtn(this.elSteerLeftBtn, -5, -1);
    setupHoldBtn(this.elSteerRightBtn, 5, 1);

    this.elTrimInBtn.addEventListener('click', () => this.adjustTrim(0.1));
    this.elTrimOutBtn.addEventListener('click', () => this.adjustTrim(-0.1));
    this.elNavTrimSlider.addEventListener('input', (e) => {
      this.setTrim(Number(e.target.value) / 100);
    });
    this.elNavAutoTrimBtn.addEventListener('click', () => {
      this.setTrim(1.0);
      this.setFeedback('✨ 已调至满帆最佳伯努利配平状态（张角 100%），升力效率最大化！', 'ok');
    });

    this.elNavRecordBtn.addEventListener('click', () => {
      this.recordCurrentTrial();
    });

    // 风洞模式控件
    const setWtTwa = (val) => {
      this.wt.twaDeg = clamp(Math.round(val), 0, 180);
      this.activePresetId = '';
      if (this.wt.twaDeg >= 85 && this.wt.twaDeg <= 118) this.wt.visitedBeam = true;
      if (this.wt.twaDeg >= 165) this.wt.visitedDownwind = true;
      this.syncWindTunnelControls();
      this.recomputeAero();
      this.updatePolarChart(true);
      this.renderLevelStrip();
      if (this.currentPoeId === 'reach-vs-downwind' && this.wt.visitedBeam && this.wt.visitedDownwind && this.predictGate.getLockedId()) {
        this.predictGate.reveal();
      }
    };

    const setWtSail = (val) => {
      this.wt.sailAngleDeg = clamp(Math.round(val), 0, 90);
      this.activePresetId = '';
      this.syncWindTunnelControls();
      this.recomputeAero();
      this.updatePolarChart(true);
      this.renderLevelStrip();
    };

    const setWtWind = (val) => {
      this.wt.windSpeedKt = clamp(Math.round(val), 5, 30);
      this.activePresetId = '';
      this.syncWindTunnelControls();
      this.recomputeAero();
      this.updatePolarChart(true);
      this.renderLevelStrip();
    };

    this.elWtTwaSlider.addEventListener('input', (e) => setWtTwa(Number(e.target.value)));
    this.elWtTwaDec.addEventListener('click', () => setWtTwa(this.wt.twaDeg - 5));
    this.elWtTwaInc.addEventListener('click', () => setWtTwa(this.wt.twaDeg + 5));

    this.elWtSailSlider.addEventListener('input', (e) => setWtSail(Number(e.target.value)));
    this.elWtSailDec.addEventListener('click', () => setWtSail(this.wt.sailAngleDeg - 5));
    this.elWtSailInc.addEventListener('click', () => setWtSail(this.wt.sailAngleDeg + 5));

    this.elWtOptimalSailBtn.addEventListener('click', () => {
      const opt = computeOptimalSailAngle(this.wt.twaDeg, this.currentAero.awaDeg);
      setWtSail(opt);
      this.setFeedback(
        `✨ 已将帆面调至最佳迎角位置 (${Math.round(opt)}°)，伯努利升阻比达到峰值！`,
        'ok',
      );
    });

    this.elWtWindSlider.addEventListener('input', (e) => setWtWind(Number(e.target.value)));
    this.elWtWindDec.addEventListener('click', () => setWtWind(this.wt.windSpeedKt - 2));
    this.elWtWindInc.addEventListener('click', () => setWtWind(this.wt.windSpeedKt + 2));

    this.elWtKeelToggle.addEventListener('click', () => {
      this.wt.keelEnabled = !this.wt.keelEnabled;
      this.activePresetId = '';
      this.syncWindTunnelControls();
      this.recomputeAero();
      this.updatePolarChart(true);
      this.renderLevelStrip();
      if (!this.wt.keelEnabled) {
        this.setFeedback(
          '⚠️ 水下龙骨已关闭！注意看靛蓝色「龙骨侧向反力」骤降，船体出现明显横向漂移（Leeway）！',
          'warn',
        );
        if (this.currentPoeId === 'keel-purpose') {
          this.predictGate.reveal();
        }
      } else {
        this.setFeedback(
          '🛡️ 水下龙骨已开启！龙骨抵消了绝大部分侧向力，将伯努利升力高效转化为金色净前进推力！',
          'ok',
        );
      }
    });

    this.elWtRecordBtn.addEventListener('click', () => {
      this.recordCurrentTrial();
    });

    this.elWtVerifyPoeBtn.addEventListener('click', () => {
      this.predictGate.reveal();
      this.setFeedback('🔎 已结合当前风洞与极速曲线实测数据揭晓猜想对照！', 'ok');
    });

    this.elGuideOpenWtBtn.addEventListener('click', () => {
      this.enterWindTunnel('preset-beam');
      this.workbench.setTab('control');
    });

    // 风洞画布直接拖动帆桁调角
    const updateBoomFromPointer = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const wx = ((e.clientX - rect.left) / rect.width) * WORLD_W;
      const wy = ((e.clientY - rect.top) / rect.height) * WORLD_H;
      // 帆桁从桅杆 (WT_CX, WT_MAST_Y) 指向左下 (-x, +y)
      const dx = WT_CX - wx; // 背风向左为正
      const dy = wy - WT_MAST_Y; // 向船尾向下为正
      const angle = clamp(Math.round((Math.atan2(Math.max(0, dx), Math.max(4, dy)) * 180) / Math.PI), 0, 90);
      setWtSail(angle);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'wind-tunnel') return;
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const wx = ((e.clientX - rect.left) / rect.width) * WORLD_W;
      const wy = ((e.clientY - rect.top) / rect.height) * WORLD_H;
      const distToMast = Math.hypot(wx - WT_CX, wy - WT_MAST_Y);
      if (distToMast <= WT_SAIL_LEN + 34) {
        this.wt.draggingBoom = true;
        this.canvas.setPointerCapture?.(e.pointerId);
        updateBoomFromPointer(e);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.wt.draggingBoom) return;
      updateBoomFromPointer(e);
    });

    const endBoomDrag = (e) => {
      if (!this.wt.draggingBoom) return;
      this.wt.draggingBoom = false;
      this.canvas.releasePointerCapture?.(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', endBoomDrag);
    this.canvas.addEventListener('pointercancel', endBoomDrag);

    // 键盘操控 (完整保留 A/D/←/→ 与 W/S/↑/↓，并支持 V 力矢量开关、R 重置)
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName)) return;
      if (e.target?.classList?.contains('lk-probe-handle')) return;
      const key = e.key;

      if (key === 'v' || key === 'V') {
        e.preventDefault();
        this.toggleVectors();
        return;
      }
      if (key === 'r' || key === 'R') {
        e.preventDefault();
        this.resetCurrentMode();
        return;
      }

      if (this.mode === 'nav') {
        if (!this.isRunning) return;
        if (key.startsWith('Arrow')) e.preventDefault();
        if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
          this.ship.rudderTurn = -1;
          this.steer(-5);
        } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
          this.ship.rudderTurn = 1;
          this.steer(5);
        } else if (key === 'ArrowUp' || key === 'w' || key === 'W') {
          this.adjustTrim(0.1);
        } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
          this.adjustTrim(-0.1);
        }
      } else {
        // 风洞模式键盘快捷调节
        if (key.startsWith('Arrow')) e.preventDefault();
        if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
          setWtTwa(this.wt.twaDeg - 5);
        } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
          setWtTwa(this.wt.twaDeg + 5);
        } else if (key === 'ArrowUp' || key === 'w' || key === 'W') {
          setWtSail(this.wt.sailAngleDeg - 3);
        } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
          setWtSail(this.wt.sailAngleDeg + 3);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D'].includes(e.key)) {
        this.ship.rudderTurn = 0;
      }
    });

    // 通关弹窗按钮
    this.elNextLevelBtn.addEventListener('click', () => {
      this.elModal.hidden = true;
      if (this.currentLevelIndex < LEVELS.length - 1) {
        this.loadLevel(this.currentLevelIndex + 1);
      } else {
        this.enterWindTunnel('preset-beam');
      }
    });

    this.elRetryBtn.addEventListener('click', () => {
      this.elModal.hidden = true;
      this.loadLevel(this.currentLevelIndex);
    });
  }

  renderChapterStrip() {
    this.elChapterStrip.innerHTML = '';

    CHAPTERS.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn';
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = ch.label;
      const isActive = this.mode === 'nav' && this.currentChapterIndex === idx;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
      btn.addEventListener('click', () => {
        this.currentChapterIndex = idx;
        this.loadLevel(ch.levelIndices[0]);
      });
      this.elChapterStrip.appendChild(btn);
    });

    // 🌬️ 帆船风洞自由实验台
    const wtBtn = document.createElement('button');
    wtBtn.type = 'button';
    wtBtn.className = 'chap-btn sandbox-tab';
    wtBtn.textContent = '🌬️ 帆船风洞实验室';
    const isWt = this.mode === 'wind-tunnel';
    wtBtn.classList.toggle('active', isWt);
    wtBtn.setAttribute('aria-pressed', String(isWt));
    wtBtn.addEventListener('click', () => {
      this.enterWindTunnel(this.activePresetId || 'preset-beam');
    });
    this.elChapterStrip.appendChild(wtBtn);
  }

  renderLevelStrip() {
    this.elLevelStrip.innerHTML = '';

    if (this.mode === 'wind-tunnel') {
      WIND_TUNNEL_PRESETS.forEach((preset) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.classList.toggle('active', this.activePresetId === preset.id);
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          this.applyWindTunnelPreset(preset);
        });
        this.elLevelStrip.appendChild(btn);
      });
      return;
    }

    const chapter = CHAPTERS[this.currentChapterIndex];
    chapter.levelIndices.forEach((lvlIdx) => {
      const lvl = LEVELS[lvlIdx];
      const stars = this.progress[lvl.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv-pill';
      const isActive = lvlIdx === this.currentLevelIndex;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));

      const numSpan = document.createElement('span');
      numSpan.className = 'lv-num';
      numSpan.textContent = `第${lvl.id}关`;

      const shortTitle = lvl.title.split('：')[0];
      const nameSpan = document.createElement('span');
      nameSpan.className = 'lv-name';
      nameSpan.textContent = shortTitle;

      const starSpan = document.createElement('span');
      starSpan.className = 'lv-stars';
      starSpan.textContent = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';

      btn.appendChild(numSpan);
      btn.appendChild(nameSpan);
      btn.appendChild(starSpan);
      btn.addEventListener('click', () => {
        this.loadLevel(lvlIdx);
      });
      this.elLevelStrip.appendChild(btn);
    });
  }

  setPoeQuestion(poeId) {
    if (!POE_QUESTIONS[poeId] || this.currentPoeId === poeId) return;
    this.currentPoeId = poeId;
    this.predictGate.setQuestion(POE_QUESTIONS[poeId]);
  }

  loadLevel(index, playSound = true) {
    this.mode = 'nav';
    this.currentLevelIndex = clamp(index, 0, LEVELS.length - 1);
    this.currentChapterIndex = CHAPTERS.findIndex((ch) => ch.levelIndices.includes(this.currentLevelIndex));
    if (this.currentChapterIndex < 0) this.currentChapterIndex = 0;

    const level = LEVELS[this.currentLevelIndex];
    this.ship.x = level.start.x;
    this.ship.y = level.start.y;
    this.ship.heading = level.start.heading;
    this.ship.speed = 0;
    this.ship.sailTrim = 1.0;
    this.ship.rudderTurn = 0;
    this.wind = { ...level.wind };

    this.crashCount = 0;
    this.elapsedTime = 0;
    this.wakeTrail = [];
    this.isRunning = true;
    this.elModal.hidden = true;
    this.snapshot = null;
    this.timeController.setSnapshotActive(false);
    this.elHudSnapshotChip.hidden = true;

    this.elCtrlNav.hidden = false;
    this.elCtrlWt.hidden = true;
    this.elMarineTitle.textContent = level.title;
    this.elMarineDesc.textContent = `${level.prompt}（三星标准 ≤ ${level.parTime} 秒）`;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    const windKt = (level.wind.speed * 8).toFixed(1);
    this.elWindVane.textContent = `💨 ${level.wind.name} · ${windKt} kt`;
    this.elCanvasHint.textContent = '⌨️ A/D 或 ←/→ 控舵 · W/S 调帆 · V 受力矢量 · 开启探针测伯努利流速';

    this.setTrim(1.0);
    this.setPoeQuestion(CHAPTERS[this.currentChapterIndex].poeId);
    this.renderChapterStrip();
    this.renderLevelStrip();
    this.updateStats();
    this.recomputeAero();
    this.updatePolarChart(true);
    this.setFeedback(`🧭 第 ${level.id} 关已就绪！观察帆船上的五个受力矢量，安全驶入金色目标海港。`, '');

    if (playSound) sound.playShipBell();
  }

  enterWindTunnel(presetId = 'preset-beam') {
    this.mode = 'wind-tunnel';
    this.elModal.hidden = true;
    this.elCtrlNav.hidden = true;
    this.elCtrlWt.hidden = false;

    this.elMarineTitle.textContent = '🌬️ 帆船风洞实验室（伯努利流场与龙骨探究）';
    this.elMarineDesc.textContent = '自由调节风向角、帆角、风速与水下龙骨开关，观察流线疏密压差、五矢量受力分解与极速曲线变化！';
    this.elLevelTag.textContent = '风洞自由实验台';
    this.elCanvasHint.textContent = '✋ 可直接拖动风洞中的帆桁调角 · 开启🔍探针测量帆内外两侧流速与压强差';

    const preset = WIND_TUNNEL_PRESETS.find((p) => p.id === presetId) || WIND_TUNNEL_PRESETS[2];
    this.applyWindTunnelPreset(preset);
    this.setPoeQuestion(preset.id === 'preset-nokeel' ? 'keel-purpose' : 'reach-vs-downwind');
    this.renderChapterStrip();
    this.renderLevelStrip();
    sound.playShipBell();
  }

  applyWindTunnelPreset(preset) {
    this.activePresetId = preset.id;
    this.wt.twaDeg = preset.twaDeg;
    this.wt.sailAngleDeg = preset.sailAngleDeg;
    this.wt.windSpeedKt = preset.windSpeedKt;
    this.wt.keelEnabled = preset.keelEnabled;
    if (preset.twaDeg >= 85 && preset.twaDeg <= 118) this.wt.visitedBeam = true;
    if (preset.twaDeg >= 165) this.wt.visitedDownwind = true;
    if (preset.id === 'preset-nokeel') {
      this.setPoeQuestion('keel-purpose');
    }
    this.syncWindTunnelControls();
    this.recomputeAero();
    this.updatePolarChart(true);
    this.renderLevelStrip();
    this.setFeedback(`🌬️ 工况「${preset.label}」：${preset.note}`, preset.keelEnabled ? 'ok' : 'warn');
  }

  syncWindTunnelControls() {
    this.elWtTwaSlider.value = String(this.wt.twaDeg);
    this.elWtTwaVal.textContent = `${this.wt.twaDeg}°`;

    this.elWtSailSlider.value = String(this.wt.sailAngleDeg);
    const optSail = Math.round(computeOptimalSailAngle(this.wt.twaDeg, this.currentAero?.awaDeg));
    this.elWtSailVal.textContent = `${this.wt.sailAngleDeg}° (推荐 ${optSail}°)`;

    this.elWtWindSlider.value = String(this.wt.windSpeedKt);
    this.elWtWindVal.textContent = `${this.wt.windSpeedKt} kt`;
    this.elWindVane.textContent = `🌬️ 风洞来流 ${this.wt.twaDeg}° · ${this.wt.windSpeedKt}.0 kt`;

    this.elWtKeelToggle.classList.toggle('active', this.wt.keelEnabled);
    this.elWtKeelToggle.setAttribute('aria-pressed', String(this.wt.keelEnabled));
    this.elWtKeelToggle.textContent = this.wt.keelEnabled
      ? '🛡️ 船底龙骨：开启（点击关闭观察横向漂移）'
      : '⚠️ 船底龙骨：已关闭（船体正严重侧漂 · 点击恢复）';
  }

  resetCurrentMode() {
    if (this.mode === 'wind-tunnel') {
      this.enterWindTunnel('preset-beam');
      this.snapshot = null;
      this.timeController.setSnapshotActive(false);
      this.elHudSnapshotChip.hidden = true;
    } else {
      this.loadLevel(this.currentLevelIndex);
    }
  }

  toggleVectors() {
    this.showVectors = !this.showVectors;
    this.elVectorToggleBtn.classList.toggle('active', this.showVectors);
    this.elVectorToggleBtn.setAttribute('aria-pressed', String(this.showVectors));
    this.elVectorToggleBtn.textContent = this.showVectors ? '➡️ 受力矢量分解：开' : '➡️ 受力矢量分解：关';
  }

  toggleSnapshot(active) {
    if (!active) {
      this.snapshot = null;
      this.elHudSnapshotChip.hidden = true;
      this.setFeedback('📌 已清除定格对比航态。', '');
      return;
    }
    this.snapshot = {
      mode: this.mode,
      ship: { ...this.ship },
      wt: { ...this.wt },
      aero: {
        ...this.currentAero,
        vectors: { ...this.currentAero.vectors },
        regime: { ...this.currentAero.regime },
      },
    };
    this.elHudSnapshotChip.hidden = false;
    this.elHudSnapshotChip.textContent = this.mode === 'wind-tunnel'
      ? `📌 已定格对比 A (TWA ${Math.round(this.currentAero.twaDeg)}°)`
      : `📌 对比A: TWA ${Math.round(this.currentAero.twaDeg)}° · ${this.currentAero.boatSpeedKt.toFixed(1)} kt`;
    this.setFeedback('📌 已定格当前航态为琥珀虚线参考 A！现在改变航向、帆角或开关龙骨即可直观对比前后差异。', 'ok');
  }

  steer(deltaDeg) {
    if (this.mode !== 'nav' || !this.isRunning) return;
    this.ship.heading = (this.ship.heading + deltaDeg + 360) % 360;
    this.recomputeAero();
  }

  adjustTrim(delta) {
    if (this.mode !== 'nav') return;
    this.setTrim(this.ship.sailTrim + delta);
  }

  setTrim(val) {
    this.ship.sailTrim = clamp(Math.round(val * 20) / 20, 0.4, 1.0);
    const pct = Math.round(this.ship.sailTrim * 100);
    this.elNavTrimSlider.value = String(pct);
    this.elSailTrimVal.textContent = pct >= 95 ? `${pct}% · 满帆配平` : `${pct}% · 收帆控速`;
    this.recomputeAero();
  }

  setFeedback(text, tone = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = 'feedback-box';
    if (tone === 'ok') this.elFeedback.classList.add('ok');
    else if (tone === 'warn') this.elFeedback.classList.add('warn');
  }

  updateStats() {
    let total = 0;
    for (const stars of Object.values(this.progress)) {
      total += stars;
    }
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  recomputeAero() {
    if (this.mode === 'wind-tunnel') {
      this.currentAero = computeAeroForces({
        twaDeg: this.wt.twaDeg,
        windSpeedKt: this.wt.windSpeedKt,
        sailAngleDeg: this.wt.sailAngleDeg,
        keelEnabled: this.wt.keelEnabled,
        windSide: 1,
      });
    } else {
      const signedTwa = calculateSignedWindAngle(this.ship.heading, this.wind.deg);
      const windSide = signedTwa >= 0 ? 1 : -1;
      const twaAbs = Math.abs(signedTwa);
      const windSpeedKt = this.wind.speed * 8;
      const boatSpeedKt = Math.max(0, this.ship.speed * 0.16);
      this.currentAero = computeAeroForces({
        twaDeg: twaAbs,
        windSpeedKt,
        sailTrim: this.ship.sailTrim,
        boatSpeedKt,
        keelEnabled: true,
        windSide,
      });
    }
    this.updateTelemetryUI();
  }

  updateTelemetryUI() {
    const a = this.currentAero;
    const isWt = this.mode === 'wind-tunnel';
    const displaySpeedKt = isWt ? a.boatSpeedKt : Math.max(0, this.ship.speed * 0.16);

    // OLED Telemetry
    this.elTeleTwa.textContent = `${Math.round(a.twaDeg)}°`;
    this.elTeleTwa.className = `tele-v ${a.inNoGoZone ? 'red' : (a.twaDeg <= 122 ? 'green' : 'blue')}`;

    const aoaTag = a.luffing
      ? `${Math.round(a.angleOfAttackDeg)}° 抖帆`
      : (a.angleOfAttackDeg >= 14 && a.angleOfAttackDeg <= 24 ? `${Math.round(a.angleOfAttackDeg)}° 最佳` : `${Math.round(a.angleOfAttackDeg)}°`);
    this.elTeleAoa.textContent = aoaTag;

    this.elTeleSpeed.textContent = `${displaySpeedKt.toFixed(1)} kt`;
    this.elTeleLiftThrust.textContent = `${Math.round(a.liftN)} / ${Math.round(a.netThrustN)} N`;
    this.elTeleKeel.textContent = a.keelEnabled
      ? `${Math.round(a.keelForceN)} N`
      : `${Math.round(a.keelForceN)} N · 侧漂`;
    this.elTeleKeel.className = `tele-v ${a.keelEnabled ? 'purple' : 'red'}`;
    this.elTeleRegime.textContent = a.regime.shortLabel;

    // Stage Status Pills & HUD Chips
    this.elHudRegimePill.textContent = a.regime.label;
    this.elHudRegimePill.className = 'status-pill';
    if (a.regime.id === 'no-go' || a.regime.id === 'leeway') {
      this.elHudRegimePill.classList.add('state-err');
    } else if (a.regime.id === 'luffing') {
      this.elHudRegimePill.classList.add('state-warn');
    } else {
      this.elHudRegimePill.classList.add('state-ok');
    }

    this.elHudHeadingPill.textContent = isWt
      ? `帆角 ${Math.round(a.sailAngleDeg)}° · 视风 ${Math.round(a.awaDeg)}°`
      : `航向 ${Math.round(this.ship.heading)}°`;
    this.elHudSpeedPill.textContent = `${displaySpeedKt.toFixed(1)} kt`;
    this.elHudTimeChip.textContent = isWt
      ? `🌬️ 风洞稳态 · 侧漂 ${a.leewayDeg.toFixed(1)}°`
      : `⏱ 航时 ${this.elapsedTime.toFixed(1)}s`;

    // Warning badge
    if (a.inNoGoZone) {
      this.elHudWarning.hidden = false;
      this.elHudWarning.textContent = '⚠️ 顶风禁航失速！请偏舵 ≥45°';
    } else if (isWt && !a.keelEnabled && a.leewayDeg > 20) {
      this.elHudWarning.hidden = false;
      this.elHudWarning.textContent = `⚠️ 无龙骨严重侧漂 (${a.leewayDeg.toFixed(0)}°)`;
    } else if (isWt && a.luffing) {
      this.elHudWarning.hidden = false;
      this.elHudWarning.textContent = '🚩 帆角过大抖帆失速，请收紧主帆';
    } else {
      this.elHudWarning.hidden = true;
    }

    // Navigation heading readout
    this.elNavHeadingVal.textContent = `航向 ${Math.round(this.ship.heading)}° · TWA ${Math.round(a.twaDeg)}°`;

    // Wind tunnel dynamic hints
    if (isWt) {
      const optSail = Math.round(a.optimalSailAngleDeg);
      this.elWtSailVal.textContent = `${this.wt.sailAngleDeg}° (推荐 ${optSail}°)`;
      this.elWtAoaHint.textContent = a.luffing
        ? '当前迎角过小，帆面正在抖动失速！'
        : `当前迎角 α=${Math.round(a.angleOfAttackDeg)}° · 升力系数 C_L=${a.cl.toFixed(2)}`;
      this.elWtKeelBadge.textContent = a.keelEnabled
        ? `开启 · 侧漂 ${a.leewayDeg.toFixed(1)}°`
        : `关闭 · 侧漂 ${a.leewayDeg.toFixed(1)}°`;
    }

    // Vector legend readouts
    this.elVectorLeeway.textContent = `侧漂角 ${a.leewayDeg.toFixed(1)}° · 视风角 ${Math.round(a.awaDeg)}°`;
    this.elVAppWind.textContent = `${a.apparentWindKt.toFixed(1)} kt`;
    this.elVLift.textContent = `${Math.round(a.liftN)} N`;
    this.elVDrag.textContent = `${Math.round(a.dragN)} N`;
    this.elVKeel.textContent = `${Math.round(a.keelForceN)} N`;
    this.elVThrust.textContent = `${Math.round(a.netThrustN)} N`;
  }

  updatePolarChart(force = false) {
    const now = performance.now();
    if (!force && now - this.lastPolarSync < 180) return;
    this.lastPolarSync = now;

    const isWt = this.mode === 'wind-tunnel';
    const windKt = isWt ? this.wt.windSpeedKt : this.wind.speed * 8;
    const keelOn = isWt ? this.wt.keelEnabled : true;

    const optimalCurve = computePolarSpeedCurve({
      windSpeedKt: windKt,
      keelEnabled: true,
      stepDeg: 5,
    });

    const compareCurve = computePolarSpeedCurve({
      windSpeedKt: windKt,
      sailAngleDeg: isWt ? this.wt.sailAngleDeg : null,
      sailTrim: isWt ? 1.0 : this.ship.sailTrim,
      keelEnabled: keelOn,
      stepDeg: 5,
    });

    const liveTwa = this.currentAero.twaDeg;
    const liveSpeed = isWt
      ? this.currentAero.boatSpeedKt
      : Math.max(0, this.ship.speed * 0.16);

    const maxY = Math.max(12, Math.ceil((optimalCurve.peak.speedKt * 1.18) / 2) * 2);
    this.polarChart.setBounds([0, 180], [0, maxY]);
    this.polarChart.setSeriesData(
      'optimal',
      optimalCurve.points.map((p) => ({ x: p.twa, y: p.speedKt })),
    );
    this.polarChart.setSeriesData(
      'compare',
      compareCurve.points.map((p) => ({ x: p.twa, y: p.speedKt })),
    );
    // 用竖直短脉冲标记当前船体真风角与速度位置，使其在折线图上清晰醒目
    this.polarChart.setSeriesData('live', [
      { x: liveTwa, y: 0 },
      { x: liveTwa, y: liveSpeed },
    ]);

    this.elPolarPeakPill.textContent = `🚀 极速峰 ${optimalCurve.peak.twa}° · ${optimalCurve.peak.speedKt.toFixed(1)} kt`;
    this.elPolarLivePill.textContent = `📍 当前 ${Math.round(liveTwa)}° · ${liveSpeed.toFixed(1)} kt`;
  }

  buildRecordRow() {
    const a = this.currentAero;
    const isWt = this.mode === 'wind-tunnel';
    const speedKt = isWt ? a.boatSpeedKt : Math.max(0, this.ship.speed * 0.16);
    const modeLabel = isWt
      ? `风洞${a.keelEnabled ? '' : '(无龙骨)'}`
      : `第${LEVELS[this.currentLevelIndex].id}关`;
    return {
      mode: modeLabel,
      twa: String(Math.round(a.twaDeg)),
      sailAngle: String(Math.round(a.sailAngleDeg)),
      thrustSpeed: `${Math.round(a.netThrustN)}N / ${speedKt.toFixed(1)}kt`,
      regime: a.regime.shortLabel,
      _rawSpeed: speedKt,
      _rawTwa: a.twaDeg,
      _rawThrust: a.netThrustN,
    };
  }

  recordCurrentTrial() {
    const row = this.buildRecordRow();
    const count = this.notebook.addRow(row);
    this.workbench.setDataBadge(count);
    sound.playShipBell();
    this.setFeedback(
      `📝 已记入实验记录本（共 ${count} 组）：${row.mode} · TWA ${row.twa}° · ${row.thrustSpeed}。切换至「📊 极速曲线与记录」可对比与导出报告！`,
      'ok',
    );
  }

  buildLabSummary(rows) {
    if (!rows.length) {
      return '暂未采集实验数据，请在不同风向角（如顶风 20°、迎风抢风 55°、横风 100°、正顺风 180°）下各记录一组数据以归纳规律。';
    }
    let best = rows[0];
    for (const r of rows) {
      if ((Number(r._rawSpeed) || 0) > (Number(best._rawSpeed) || 0)) best = r;
    }
    const pinned = rows.find((r) => r._pinned);
    const parts = [
      `共采集 ${rows.length} 组航海与风洞工况数据，最高船速出现在 TWA ${best.twa}°（${best.thrustSpeed}，${best.regime}）。`,
    ];
    if (pinned) {
      parts.push(`对比组 A 为 ${pinned.mode}（TWA ${pinned.twa}° · 帆角 ${pinned.sailAngle}° · ${pinned.thrustSpeed}）。`);
    }
    parts.push('实验规律：0°~40° 处于顶风禁航区失速；45°~115° 依靠弧形帆伯努利升力与水下龙骨侧向反力合力向前，往往在 ~95°~105° 横风达到极速，超过正顺风 (180°) 的纯阻力推速。');
    return parts.join('');
  }

  sampleProbeAt(nx, ny) {
    const wx = nx * WORLD_W;
    const wy = ny * WORLD_H;

    if (this.mode === 'wind-tunnel') {
      const sailRad = degToRad(this.currentAero.sailAngleDeg);
      const sailMidX = WT_CX - Math.sin(sailRad) * (WT_SAIL_LEN * 0.5);
      const sailMidY = WT_MAST_Y + Math.cos(sailRad) * (WT_SAIL_LEN * 0.5);
      const relX = (wx - sailMidX) / 68;
      const relY = (wy - sailMidY) / 68;
      const sample = sampleAirflowField(relX, relY, this.currentAero);
      const pSign = sample.pressureDeltaPa > 0 ? '+' : '';
      return {
        valueText: `${sample.localWindKt.toFixed(1)} kt (${pSign}${sample.pressureDeltaPa.toFixed(0)} Pa)`,
        subText: `${sample.zoneLabel} · 升力效率 ${sample.efficiencyPct}%`,
        accent: sample.accent,
      };
    }

    // 航海模式：转换到帆船局部坐标系
    const shipX = this.ship.x;
    const shipY = this.ship.y + NAV_Y_OFFSET;
    const dx = wx - shipX;
    const dy = wy - shipY;
    const hRad = degToRad(this.ship.heading);
    // 船头方向单位向量 fwd = (sin h, -cos h)，右舷 stbd = (cos h, sin h)
    // 船体系：localX = 右舷投影, localY = 船尾投影 (-fwd)
    const localX = dx * Math.cos(hRad) + dy * Math.sin(hRad);
    const localY = -dx * Math.sin(hRad) + dy * Math.cos(hRad);
    const sample = sampleAirflowField(localX / 44, localY / 44, this.currentAero);
    const pSign = sample.pressureDeltaPa > 0 ? '+' : '';
    return {
      valueText: `${sample.localWindKt.toFixed(1)} kt (${pSign}${sample.pressureDeltaPa.toFixed(0)} Pa)`,
      subText: `${sample.zoneLabel} · TWA ${Math.round(sample.twaDeg)}°`,
      accent: sample.accent,
    };
  }

  startLoop() {
    const loop = (now) => {
      const rawDt = Math.min((now - this.lastFrameTime) / 1000, 0.1);
      this.lastFrameTime = now;

      const dt = this.timeController.effectiveDt(rawDt);
      if (dt > 0) {
        this.stepSimulation(dt);
      }
      this.render();

      if (this.probe.isEnabled() && now - this.lastProbeRefresh > 90) {
        this.lastProbeRefresh = now;
        this.probe.refresh();
      }
      this.updatePolarChart(false);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stepSimulation(dt) {
    this.simTime += dt;
    if (this.mode === 'wind-tunnel') {
      const driftRate = this.wt.keelEnabled ? 0.5 : (1.5 + this.currentAero.driftSpeedKt * 0.25);
      this.wt.driftPhase = (this.wt.driftPhase + dt * driftRate) % 1000;
      return;
    }

    if (this.isRunning) {
      this.updateNavPhysics(dt);
    }
  }

  updateNavPhysics(dt) {
    this.elapsedTime += dt;
    const level = LEVELS[this.currentLevelIndex];

    // 保留原 12 关核心力学平衡与禁航区判定
    const thrust = calculateThrust(this.ship.heading, this.wind.deg, this.ship.sailTrim);
    const inNoGo = isInNoGoZone(this.ship.heading, this.wind.deg);

    if (inNoGo) {
      if (Math.random() < 0.04) sound.playSailFlap();
      this.ship.speed = Math.max(-0.4, this.ship.speed - 1.2 * dt);
    } else {
      const targetSpeed = thrust * this.wind.speed * 45;
      this.ship.speed += (targetSpeed - this.ship.speed) * (1.5 * dt);
    }

    const rad = ((this.ship.heading - 90) * Math.PI) / 180;
    this.ship.x += Math.cos(rad) * this.ship.speed * dt;
    this.ship.y += Math.sin(rad) * this.ship.speed * dt;

    // 尾流泡沫记录
    if (Math.abs(this.ship.speed) > 2) {
      this.wakeTrail.push({ x: this.ship.x, y: this.ship.y, alpha: 0.65 });
      if (this.wakeTrail.length > 36) this.wakeTrail.shift();
    }
    this.wakeTrail.forEach((p) => { p.alpha -= 0.7 * dt; });
    this.wakeTrail = this.wakeTrail.filter((p) => p.alpha > 0);

    // 边界反弹 (保持与原 800x380 航道范围完全一致)
    if (this.ship.x < 15 || this.ship.x > WORLD_W - 15 || this.ship.y < 15 || this.ship.y > 380 - 15) {
      sound.playCrash();
      this.crashCount += 1;
      this.ship.speed = -this.ship.speed * 0.5;
      this.ship.x = clamp(this.ship.x, 20, WORLD_W - 20);
      this.ship.y = clamp(this.ship.y, 20, 380 - 20);
    }

    // 暗礁障碍物碰撞
    for (const obs of level.obstacles) {
      if (checkCollision(this.ship.x, this.ship.y, this.ship.radius, obs.x, obs.y, obs.r)) {
        sound.playCrash();
        this.crashCount += 1;
        const dx = this.ship.x - obs.x;
        const dy = this.ship.y - obs.y;
        const dist = Math.hypot(dx, dy) || 1;
        this.ship.x = obs.x + (dx / dist) * (obs.r + this.ship.radius + 4);
        this.ship.y = obs.y + (dy / dist) * (obs.r + this.ship.radius + 4);
        this.ship.speed = -this.ship.speed * 0.4;
      }
    }

    this.recomputeAero();

    // 到达终点海港判定
    if (isAtDestination(this.ship.x, this.ship.y, level.dest.x, level.dest.y, level.dest.r)) {
      this.isRunning = false;
      sound.playFanfare();
      const stars = calculateStars(this.elapsedTime, level.parTime, this.crashCount);
      this.saveProgress(level.id, stars);
      this.updateStats();
      this.renderLevelStrip();
      this.predictGate.reveal();

      const starIcons = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
      this.elModalStars.textContent = starIcons;
      this.elModalMsg.textContent = `成功靠泊「${level.title}」海港！用时 ${this.elapsedTime.toFixed(1)} 秒（三星标准 ≤${level.parTime}s），碰撞 ${this.crashCount} 次！`;
      this.elNextLevelBtn.textContent = this.currentLevelIndex < LEVELS.length - 1 ? '下一海域 ➔' : '🌬️ 前往风洞实验室';
      this.elModal.hidden = false;
    }
  }

  /* ==========================================================================
     Canvas 渲染管线（航海图模式 & 流体风洞实验台模式）
     ========================================================================== */

  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.canvas.width / WORLD_W, 0, 0, this.canvas.height / WORLD_H, 0, 0);
    ctx.clearRect(0, 0, WORLD_W, WORLD_H);

    if (this.mode === 'wind-tunnel') {
      this.renderWindTunnel(ctx);
    } else {
      this.renderNavigationChart(ctx);
    }
  }

  drawArrow(ctx, x1, y1, x2, y2, color, {
    lineWidth = 3,
    dashed = false,
    headLen = 10,
    label = '',
    glow = false,
    labelAtTail = false,
    labelOffsetX = 0,
    labelOffsetY = 0,
  } = {}) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;

    const angle = Math.atan2(dy, dx);
    ctx.save();
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    if (dashed) ctx.setLineDash([6, 4]);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(angle) * (headLen * 0.65), y2 - Math.sin(angle) * (headLen * 0.65));
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6),
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6),
    );
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    if (label) {
      const lx = (labelAtTail ? x1 - Math.cos(angle) * 14 : x2 + Math.cos(angle) * 14) + labelOffsetX;
      const ly = (labelAtTail ? y1 - Math.sin(angle) * 14 : y2 + Math.sin(angle) * 14) + labelOffsetY;
      ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      const w = ctx.measureText(label).width + 10;
      const px = clamp(lx - w / 2, 6, WORLD_W - w - 6);
      const py = clamp(ly - 9, 6, WORLD_H - 22);
      ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(px, py, w, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px + w / 2, py + 9.5);
    }
    ctx.restore();
  }

  /* --------------------------------------------------------------------------
     模式 A：12 关精准海图 + 五矢量受力分解叠加层
     -------------------------------------------------------------------------- */
  renderNavigationChart(ctx) {
    const level = LEVELS[this.currentLevelIndex];

    // 1. 深海精密海图底色与经纬网格
    const seaGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    seaGrad.addColorStop(0, '#0a4f7a');
    seaGrad.addColorStop(1, '#063354');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 经纬海图格线
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.09)';
    ctx.lineWidth = 1;
    for (let x = 50; x < WORLD_W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
      ctx.stroke();
    }
    for (let y = 50; y < WORLD_H; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
      ctx.stroke();
    }

    // 2. 沿风向流动的海面气流微粒线
    const windToRad = degToRad(this.wind.deg + 90); // 吹向方向 (Canvas 弧度)
    const wxDir = Math.cos(windToRad);
    const wyDir = Math.sin(windToRad);
    const streamOffset = (this.simTime * (28 + this.wind.speed * 22)) % 90;
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
    ctx.lineWidth = 1.4;
    for (let gx = -80; gx <= WORLD_W + 80; gx += 95) {
      for (let gy = -60; gy <= WORLD_H + 60; gy += 78) {
        const sx = gx + wxDir * streamOffset;
        const sy = gy + wyDir * streamOffset;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + wxDir * 24, sy + wyDir * 24);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 3. 目标海港与灯塔信标
    ctx.save();
    const destX = level.dest.x;
    const destY = level.dest.y + NAV_Y_OFFSET;
    const pulse = (Math.sin(this.simTime * 3.5) + 1) * 0.5;
    ctx.beginPath();
    ctx.arc(destX, destY, level.dest.r + 5 + pulse * 6, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(250, 204, 21, ${0.42 - pulse * 0.26})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(destX, destY, level.dest.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏮', destX, destY - 2);
    ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.fillText('目标海港', destX, destY + level.dest.r + 12);
    ctx.restore();

    // 4. 暗礁与浅水警示环
    for (const obs of level.obstacles) {
      const ox = obs.x;
      const oy = obs.y + NAV_Y_OFFSET;
      ctx.save();
      // 浅滩波纹环
      ctx.beginPath();
      ctx.arc(ox, oy, obs.r + 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 礁石本体
      ctx.beginPath();
      ctx.arc(ox, oy, obs.r, 0, Math.PI * 2);
      ctx.fillStyle = '#57534e';
      ctx.fill();
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // 礁石高光与青苔
      ctx.beginPath();
      ctx.arc(ox - obs.r * 0.28, oy - obs.r * 0.22, obs.r * 0.44, 0, Math.PI * 2);
      ctx.fillStyle = '#15803d';
      ctx.fill();

      if (obs.name) {
        ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.fillText(obs.name, ox, oy + obs.r + 12);
      }
      ctx.restore();
    }

    // 5. 航迹尾流
    for (let i = 0; i < this.wakeTrail.length; i += 1) {
      const pt = this.wakeTrail[i];
      const radius = 2 + (i / Math.max(1, this.wakeTrail.length)) * 3.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y + NAV_Y_OFFSET, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(224, 242, 254, ${Math.max(0, pt.alpha * 0.72)})`;
      ctx.fill();
    }

    // 6. 定格对比航态幽灵船 (若已定格)
    if (this.snapshot && this.snapshot.mode === 'nav') {
      this.drawNavBoat(
        ctx,
        this.snapshot.ship.x,
        this.snapshot.ship.y + NAV_Y_OFFSET,
        this.snapshot.ship.heading,
        this.snapshot.aero,
        true,
      );
    }

    // 7. 船体周围微弱禁航区扇形提示（帮助孩子看见 45° 抢风线）
    const sx = this.ship.x;
    const sy = this.ship.y + NAV_Y_OFFSET;
    ctx.save();
    const windFromRad = degToRad(this.wind.deg - 90);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, 46, windFromRad - degToRad(NO_GO_ANGLE), windFromRad + degToRad(NO_GO_ANGLE));
    ctx.closePath();
    ctx.fillStyle = this.currentAero.inNoGoZone
      ? 'rgba(239, 68, 68, 0.28)'
      : 'rgba(239, 68, 68, 0.10)';
    ctx.fill();
    ctx.strokeStyle = this.currentAero.inNoGoZone
      ? 'rgba(248, 113, 113, 0.8)'
      : 'rgba(248, 113, 113, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();

    // 8. 帆船本体
    this.drawNavBoat(ctx, sx, sy, this.ship.heading, this.currentAero, false);

    // 9. 五矢量受力分解叠加层
    if (this.showVectors) {
      this.renderNavForceVectors(ctx, sx, sy, this.ship.heading, this.currentAero);
    }

    // 10. 右上角风向罗盘仪表
    this.renderWindCompass(ctx);
  }

  drawNavBoat(ctx, x, y, headingDeg, aero, isGhost = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(degToRad(headingDeg - 90));
    if (isGhost) {
      ctx.globalAlpha = 0.55;
    }

    // 水下龙骨微影
    ctx.strokeStyle = isGhost ? '#fbbf24' : 'rgba(129, 140, 248, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(7, 0);
    ctx.stroke();

    // 船体
    ctx.fillStyle = isGhost ? 'rgba(251, 191, 36, 0.35)' : '#92400e';
    ctx.strokeStyle = isGhost ? '#fbbf24' : '#fef3c7';
    ctx.lineWidth = isGhost ? 1.8 : 1.6;
    if (isGhost) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(21, 0);
    ctx.quadraticCurveTo(4, 11, -15, 8);
    ctx.lineTo(-15, -8);
    ctx.quadraticCurveTo(4, -11, 21, 0);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // 船尾舵板
    if (!isGhost) {
      ctx.save();
      ctx.translate(-15, 0);
      ctx.rotate(this.ship.rudderTurn * 0.45);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-7, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 甲板
    if (!isGhost) {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 10, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 弧形主帆 (根据来风方向自动向背风侧鼓起)
    const side = aero.windSide >= 0 ? -1 : 1; // +y 在当前旋转坐标系下为右舷(Starboard)
    const sailAngleRad = degToRad(aero.sailAngleDeg);
    const flutter = aero.luffing ? Math.sin(this.simTime * 28) * 5 : 0;
    const mastX = 5;
    const boomLen = 22;
    const clewX = mastX - Math.cos(sailAngleRad) * boomLen;
    const clewY = side * Math.sin(sailAngleRad) * boomLen + flutter;
    const camber = aero.luffing ? 1.5 : 5.5 + aero.efficiency * 4.5;
    const ctrlX = (mastX + clewX) * 0.5 + Math.sin(sailAngleRad) * camber * 0.5;
    const ctrlY = (clewY) * 0.5 + side * Math.cos(sailAngleRad) * camber;

    ctx.strokeStyle = isGhost ? '#fde68a' : '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mastX, 0);
    ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
    ctx.stroke();

    // 桅杆圆点
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(mastX, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  renderNavForceVectors(ctx, sx, sy, headingDeg, aero) {
    // 船体局部坐标 (x: 右舷, y: 船尾) -> 世界坐标变换
    const hRad = degToRad(headingDeg);
    const toWorld = (lx, ly) => ({
      dx: lx * Math.cos(hRad) - ly * Math.sin(hRad),
      dy: lx * Math.sin(hRad) + ly * Math.cos(hRad),
    });

    const forceScale = (n) => clamp(Math.sqrt(Math.abs(n)) * 2.5, 16, 76);

    // 1. 视风矢量 (Sky, 指向气流吹向)
    const aw = aero.vectors.apparentWind;
    const awMag = Math.hypot(aw.x, aw.y) || 1;
    const awLen = clamp(aero.apparentWindKt * 2.6, 26, 58);
    const awW = toWorld((aw.x / awMag) * awLen, (aw.y / awMag) * awLen);
    this.drawArrow(ctx, sx - awW.dx * 0.9, sy - awW.dy * 0.9, sx + awW.dx * 0.35, sy + awW.dy * 0.35, '#38bdf8', {
      lineWidth: 2.2,
      dashed: true,
      headLen: 8,
      label: '视风',
    });

    // 2. 伯努利升力 L (Emerald)
    if (aero.liftN > 15) {
      const lv = aero.vectors.lift;
      const lMag = Math.hypot(lv.x, lv.y) || 1;
      const lLen = forceScale(aero.liftN);
      const lW = toWorld((lv.x / lMag) * lLen, (lv.y / lMag) * lLen);
      this.drawArrow(ctx, sx, sy, sx + lW.dx, sy + lW.dy, '#10b981', {
        lineWidth: 3,
        headLen: 9,
        label: `升力 ${Math.round(aero.liftN)}N`,
      });
    }

    // 3. 气动阻力 D (Coral)
    if (aero.dragN > 15) {
      const dv = aero.vectors.drag;
      const dMag = Math.hypot(dv.x, dv.y) || 1;
      const dLen = clamp(forceScale(aero.dragN) * 0.78, 18, 52);
      const dW = toWorld((dv.x / dMag) * dLen, (dv.y / dMag) * dLen);
      this.drawArrow(ctx, sx, sy, sx + dW.dx, sy + dW.dy, '#fb7185', {
        lineWidth: 2.6,
        headLen: 8,
        label: `阻力`,
      });
    }

    // 4. 龙骨侧向反力 K (Indigo)
    if (aero.keelForceN > 18) {
      const kv = aero.vectors.keel;
      const kLen = forceScale(aero.keelForceN);
      const kW = toWorld(Math.sign(kv.x) * kLen, 0);
      this.drawArrow(ctx, sx, sy, sx + kW.dx, sy + kW.dy, '#818cf8', {
        lineWidth: 3,
        headLen: 9,
        label: `龙骨`,
      });
    }

    // 5. 净前进推力 T (Gold, 船头向前或失速向后)
    const tVal = aero.netThrustN;
    if (Math.abs(tVal) > 10) {
      const tLen = forceScale(Math.abs(tVal)) * 1.05;
      const tW = toWorld(0, tVal >= 0 ? -tLen : tLen * 0.65);
      this.drawArrow(ctx, sx, sy, sx + tW.dx, sy + tW.dy, tVal >= 0 ? '#fbbf24' : '#ef4444', {
        lineWidth: 3.8,
        headLen: 11,
        glow: tVal >= 0,
        label: tVal >= 0 ? `推力 ${Math.round(tVal)}N` : '失速倒阻',
      });
    }
  }

  renderWindCompass(ctx) {
    const cx = WORLD_W - 58;
    const cy = 58;
    const r = 38;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 红弧：禁航区 (±45°)
    const windFromRad = degToRad(this.wind.deg - 90);
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5, windFromRad - degToRad(NO_GO_ANGLE), windFromRad + degToRad(NO_GO_ANGLE));
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 5;
    ctx.stroke();

    // 船头指向细线 (Cyan)
    const shipRad = degToRad(this.ship.heading - 90);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(shipRad) * (r - 11), cy + Math.sin(shipRad) * (r - 11));
    ctx.stroke();

    // 风向主箭头 (Gold)
    const len = r - 9;
    this.drawArrow(
      ctx,
      cx + Math.cos(windFromRad) * len,
      cy + Math.sin(windFromRad) * len,
      cx - Math.cos(windFromRad) * (len * 0.72),
      cy - Math.sin(windFromRad) * (len * 0.72),
      '#fbbf24',
      { lineWidth: 2.8, headLen: 8 },
    );

    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - r + 10);
    ctx.fillText('S', cx, cy + r - 10);
    ctx.fillText('W', cx - r + 10, cy);
    ctx.fillText('E', cx + r - 10, cy);

    // 底部 TWA 读数标签
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.beginPath();
    ctx.roundRect(cx - 34, cy + r + 5, 68, 18, 6);
    ctx.fill();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 10.5px ui-monospace, Menlo, monospace';
    ctx.fillText(`TWA ${Math.round(this.currentAero.twaDeg)}°`, cx, cy + r + 14.5);
    ctx.restore();
  }

  /* --------------------------------------------------------------------------
     模式 B：🌬️ 帆船风洞实验室 (高精度流体流线 + 龙骨横漂 + 五矢量分解)
     -------------------------------------------------------------------------- */
  renderWindTunnel(ctx) {
    const aero = this.currentAero;
    const twaRad = degToRad(this.wt.twaDeg);

    // 1. 精密实验室流体风洞观察室背景
    const bgGrad = ctx.createRadialGradient(WT_CX, WT_CY, 30, WT_CX, WT_CY, 460);
    bgGrad.addColorStop(0, '#0f2d47');
    bgGrad.addColorStop(1, '#071525');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 工程毫米坐标格网
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.07)';
    ctx.lineWidth = 1;
    for (let x = 20; x < WORLD_W; x += 25) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
      ctx.stroke();
    }
    for (let y = 20; y < WORLD_H; y += 25) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
      ctx.stroke();
    }

    // 2. 风洞转盘刻度环 (0°~180° 标明禁航区与横风极速区)
    const ringR = 166;
    ctx.save();
    ctx.translate(WT_CX, WT_CY);

    // 0°~40° 顶风禁航扇区 (红)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, ringR, -Math.PI / 2 - degToRad(40), -Math.PI / 2 + degToRad(40));
    ctx.closePath();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.11)';
    ctx.fill();

    // 85°~115° 横风极速扇区 (绿)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, ringR, -Math.PI / 2 + degToRad(85), -Math.PI / 2 + degToRad(115));
    ctx.closePath();
    ctx.fillStyle = 'rgba(16, 185, 129, 0.11)';
    ctx.fill();

    // 外刻度圈
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 关键角度刻度标注 (右半圆为来风转盘 0°..180°)
    ctx.font = '700 10px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg <= 180; deg += 30) {
      const rAngle = degToRad(deg - 90);
      const x1 = Math.cos(rAngle) * (ringR - 6);
      const y1 = Math.sin(rAngle) * (ringR - 6);
      const x2 = Math.cos(rAngle) * (ringR + 4);
      const y2 = Math.sin(rAngle) * (ringR + 4);
      ctx.strokeStyle = deg === 90 ? '#34d399' : 'rgba(148, 184, 232, 0.5)';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.fillStyle = deg <= 30 ? '#fca5a5' : (deg === 90 ? '#6ee7b7' : '#94a3b8');
      ctx.fillText(`${deg}°`, Math.cos(rAngle) * (ringR + 17), Math.sin(rAngle) * (ringR + 17));
    }
    ctx.restore();

    // 3. 流体风洞动态伯努利流线场 (按真风角 twaDeg 注入，绕流弧形帆面!)
    this.renderWindTunnelStreamlines(ctx, aero);

    // 4. 水下水流与侧向横漂尾迹（关闭龙骨时呈现剧烈倾斜横漂水流！）
    this.renderWindTunnelWaterFlow(ctx, aero);

    // 5. 若有定格快照，绘制琥珀虚线对比帆面
    if (this.snapshot && this.snapshot.mode === 'wind-tunnel') {
      this.renderWindTunnelSailOnly(ctx, this.snapshot.aero, true);
    }

    // 6. 中央高精度风洞船体 + 水下龙骨 + 弧形主帆 + 可拖拽帆桁圆钮
    this.renderWindTunnelBoat(ctx, aero);

    // 7. 伯努利高低压区动态图注 (背风凸面高速低压 vs 迎风凹面慢速高压)
    this.renderBernoulliZoneCallouts(ctx, aero);

    // 8. 五矢量气动受力分解与平行四边形辅助线
    if (this.showVectors) {
      this.renderWindTunnelVectors(ctx, aero);
    }

    // 9. 右下角风洞风向注入器指示与 A/B 快照差值卡
    this.renderWindTunnelHUDCards(ctx, aero, twaRad);
  }

  renderWindTunnelStreamlines(ctx, aero) {
    // 气流流动方向：真风从 twaDeg (右舷) 吹来，流向 (-sin(twa), +cos(twa))
    const twaRad = degToRad(this.wt.twaDeg);
    const fx = -Math.sin(twaRad);
    const fy = Math.cos(twaRad);
    // 垂直于气流方向 (朝向背风外侧/顺时针旋转 90° 的基底)
    const px = fy;
    const py = -fx;

    const sailRad = degToRad(aero.sailAngleDeg);
    const sailMidX = WT_CX - Math.sin(sailRad) * (WT_SAIL_LEN * 0.5);
    const sailMidY = WT_MAST_Y + Math.cos(sailRad) * (WT_SAIL_LEN * 0.5);
    const leeNormalX = -Math.cos(sailRad);
    const leeNormalY = -Math.sin(sailRad);

    const speedRate = 48 + this.wt.windSpeedKt * 3.8;
    const numLines = 15;
    const span = 290;

    ctx.save();
    for (let i = 0; i < numLines; i += 1) {
      const offset = ((i / (numLines - 1)) - 0.5) * span;
      const baseOriginX = WT_CX + px * offset;
      const baseOriginY = WT_CY + py * offset;

      // 判断该流线相对帆面属于背风凸面还是迎风凹面
      const relMidX = baseOriginX - sailMidX;
      const relMidY = baseOriginY - sailMidY;
      const sideDot = relMidX * leeNormalX + relMidY * leeNormalY;
      const isLeeward = sideDot >= 0;
      const nearSail = Math.abs(sideDot) < 92;

      let strokeColor = 'rgba(125, 211, 252, 0.34)';
      let lineW = 1.5;
      let particleSpeed = speedRate;

      if (aero.inNoGoZone || aero.luffing) {
        strokeColor = nearSail ? 'rgba(248, 113, 113, 0.55)' : 'rgba(148, 184, 232, 0.28)';
        lineW = nearSail ? 1.8 : 1.3;
      } else if (aero.cl > 0.25 && nearSail) {
        if (isLeeward) {
          strokeColor = 'rgba(34, 211, 238, 0.85)'; // 背风加速：亮青蓝
          lineW = 2.3;
          particleSpeed = speedRate * (1 + 0.52 * aero.efficiency);
        } else {
          strokeColor = 'rgba(251, 191, 36, 0.65)'; // 迎风减速：琥珀金
          lineW = 1.8;
          particleSpeed = speedRate * (1 - 0.32 * aero.efficiency);
        }
      }

      const pts = [];
      const steps = 28;
      const halfTravel = 280;
      for (let s = 0; s <= steps; s += 1) {
        const u = -halfTravel + (s / steps) * (halfTravel * 2);
        let x = baseOriginX + fx * u;
        let y = baseOriginY + fy * u;

        // 绕过弧形帆面的伯努利势流偏折与背风压缩
        const dx = x - sailMidX;
        const dy = y - sailMidY;
        const dist = Math.hypot(dx, dy);
        const influence = Math.exp(-(dist * dist) / (78 * 78));

        if (aero.inNoGoZone || aero.luffing) {
          // 失速尾涡波浪
          const downstream = dx * fx + dy * fy;
          if (downstream > -10 && Math.abs(sideDot) < 62) {
            const wave = Math.sin(downstream * 0.085 - this.simTime * 11 + i) * 10 * Math.exp(-Math.abs(downstream - 55) / 95);
            x += px * wave;
            y += py * wave;
          }
        } else {
          const bendStrength = 26 * (0.4 + aero.efficiency * 0.9);
          // 流线在帆面附近向背风外侧凸绕；背风侧流线向帆面挤密形成高速低压带
          const squeeze = isLeeward ? -Math.min(Math.abs(sideDot), 55) * 0.22 * aero.efficiency : 12 * aero.efficiency;
          x += (leeNormalX * (bendStrength * 0.72 + squeeze)) * influence;
          y += (leeNormalY * (bendStrength * 0.72 + squeeze)) * influence;
        }
        pts.push({ x, y });
      }

      // 绘制流线主体
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // 沿流线移动的高亮气流示踪粒子 (展现背风侧更快、迎风侧更慢！)
      const phase = ((this.simTime * particleSpeed) / 140 + i * 0.27) % 1;
      for (let k = 0; k < 2; k += 1) {
        const t = (phase + k * 0.5) % 1;
        const fIdx = t * (pts.length - 2);
        const idx0 = Math.floor(fIdx);
        const frac = fIdx - idx0;
        const p0 = pts[idx0];
        const p1 = pts[idx0 + 1];
        const mx = p0.x + (p1.x - p0.x) * frac;
        const my = p0.y + (p1.y - p0.y) * frac;
        const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);

        ctx.fillStyle = (aero.cl > 0.25 && nearSail)
          ? (isLeeward ? '#67e8f9' : '#fde68a')
          : 'rgba(186, 230, 253, 0.75)';
        ctx.beginPath();
        ctx.moveTo(mx + Math.cos(ang) * 5, my + Math.sin(ang) * 5);
        ctx.lineTo(mx + Math.cos(ang + 2.45) * 4, my + Math.sin(ang + 2.45) * 4);
        ctx.lineTo(mx + Math.cos(ang - 2.45) * 4, my + Math.sin(ang - 2.45) * 4);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  renderWindTunnelWaterFlow(ctx, aero) {
    // 船底水体相对尾迹：龙骨开启时尾迹笔直向船尾 (+y)，关闭龙骨时尾迹明显斜向右上方/船体向左侧下方横漂！
    if (aero.totalSpeedKt < 0.3) return;
    const leewayRad = degToRad(aero.leewayDeg);
    // 船实际向 (-sin(leeway), -cos(leeway)) 移动，所以水流相对船体朝 (+sin(leeway), +cos(leeway)) 流去
    const wx = Math.sin(leewayRad);
    const wy = Math.cos(leewayRad);
    const phase = (this.simTime * (36 + aero.totalSpeedKt * 8)) % 46;

    ctx.save();
    ctx.strokeStyle = aero.keelEnabled
      ? 'rgba(129, 140, 248, 0.32)'
      : 'rgba(249, 115, 22, 0.58)';
    ctx.lineWidth = aero.keelEnabled ? 2 : 2.6;
    ctx.setLineDash([10, 12]);
    for (let k = -2; k <= 2; k += 1) {
      const startX = WT_CX + k * 14;
      const startY = WT_CY + 52;
      ctx.beginPath();
      ctx.moveTo(startX + wx * phase, startY + wy * phase);
      ctx.lineTo(startX + wx * (phase + 78), startY + wy * (phase + 78));
      ctx.stroke();
    }
    ctx.restore();
  }

  renderWindTunnelBoat(ctx, aero) {
    // 无龙骨时船身轻微左右晃动模拟横滑失稳
    const slipJitterX = aero.keelEnabled
      ? 0
      : -Math.sin(this.wt.driftPhase * 2.2) * Math.min(10, aero.driftSpeedKt * 0.9) - Math.min(18, aero.driftSpeedKt * 1.4);

    ctx.save();
    ctx.translate(WT_CX + slipJitterX, WT_CY);

    // 1. 船底水下龙骨 (Keel)
    if (aero.keelEnabled) {
      ctx.fillStyle = 'rgba(99, 102, 241, 0.32)';
      ctx.strokeStyle = '#818cf8';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(-5, -28, 10, 62, 5);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.roundRect(-5, -28, 10, 62, 5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. 船体轮廓 (船头朝正上方 0°)
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -70); // 船艏
    ctx.bezierCurveTo(28, -32, 27, 36, 17, 62);
    ctx.lineTo(-17, 62);
    ctx.bezierCurveTo(-27, 36, -28, -32, 0, -70);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 柚木甲板
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.bezierCurveTo(18, -24, 17, 30, 11, 52);
    ctx.lineTo(-11, 52);
    ctx.bezierCurveTo(-17, 30, -18, -24, 0, -56);
    ctx.closePath();
    ctx.fill();

    // 中轴参考虚线
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, -84);
    ctx.lineTo(0, 78);
    ctx.stroke();
    ctx.setLineDash([]);

    // 龙骨状态小铭牌
    ctx.font = '800 10px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = aero.keelEnabled ? '#c7d2fe' : '#fecaca';
    ctx.fillText(aero.keelEnabled ? '🛡️ 龙骨开' : '⚠️ 无龙骨', 0, 44);

    ctx.restore();

    // 3. 弧形主帆与角度标尺
    this.renderWindTunnelSailOnly(ctx, aero, false, slipJitterX);
  }

  renderWindTunnelSailOnly(ctx, aero, isGhost = false, offsetX = 0) {
    const mastX = WT_CX + offsetX;
    const mastY = WT_MAST_Y;
    const sailRad = degToRad(aero.sailAngleDeg);
    const flutter = (!isGhost && aero.luffing) ? Math.sin(this.simTime * 26) * 8 : 0;

    // 帆桁端点（偏向左舷 -x，向船尾 +y）
    const clewX = mastX - Math.sin(sailRad) * WT_SAIL_LEN + flutter;
    const clewY = mastY + Math.cos(sailRad) * WT_SAIL_LEN;

    // 弧形翼型拱度（迎风鼓向背风外侧 -cos, -sin）
    const camber = aero.luffing ? 4 : (14 + aero.efficiency * 16);
    const ctrlX = (mastX + clewX) * 0.5 - Math.cos(sailRad) * camber;
    const ctrlY = (mastY + clewY) * 0.5 - Math.sin(sailRad) * camber;

    ctx.save();
    if (isGhost) {
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(mastX, mastY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // 帆角标尺扇形 (从船尾中轴线到帆桁)
    if (aero.sailAngleDeg >= 5) {
      ctx.beginPath();
      ctx.moveTo(mastX, mastY);
      ctx.arc(mastX, mastY, 46, Math.PI / 2, Math.PI / 2 + sailRad);
      ctx.closePath();
      ctx.fillStyle = 'rgba(45, 212, 191, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // 帆面空气压力阴影层
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mastX, mastY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
    ctx.stroke();

    // 帆面主体（亮白高对比度）
    ctx.strokeStyle = aero.luffing ? '#fca5a5' : '#ffffff';
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.moveTo(mastX, mastY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
    ctx.stroke();

    // 帆桁直线（淡灰）与可拖拽控制球
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(mastX, mastY);
    ctx.lineTo(clewX, clewY);
    ctx.stroke();

    // 桅杆圆轴
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mastX, mastY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 帆尾可拖动调节旋钮
    ctx.fillStyle = this.wt.draggingBoom ? '#34d399' : '#fbbf24';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(clewX, clewY, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  renderBernoulliZoneCallouts(ctx, aero) {
    if (aero.inNoGoZone || aero.luffing || aero.cl < 0.25 || this.wt.twaDeg > 155) return;

    const sailRad = degToRad(aero.sailAngleDeg);
    const sailMidX = WT_CX - Math.sin(sailRad) * (WT_SAIL_LEN * 0.52);
    const sailMidY = WT_MAST_Y + Math.cos(sailRad) * (WT_SAIL_LEN * 0.52);
    const leeTargetX = sailMidX - Math.cos(sailRad) * 24;
    const leeTargetY = sailMidY - Math.sin(sailRad) * 24;
    const windTargetX = sailMidX + Math.cos(sailRad) * 24;
    const windTargetY = sailMidY + Math.sin(sailRad) * 24;

    // 放置在画布左侧清净区并用细引线指向背风凸面与迎风凹面，永不与中央五矢量重叠
    const drawCallout = (bx, by, tx, ty, title, sub, borderColor, textColor) => {
      ctx.save();
      const w = 128;
      const h = 34;
      const anchorX = bx + w;
      const anchorY = by + h / 2;

      ctx.strokeStyle = borderColor;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      ctx.fillStyle = borderColor;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, w, h, 7);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = textColor;
      ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText(title, bx + w / 2, by + 13);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
      ctx.fillText(sub, bx + w / 2, by + 26.5);
      ctx.restore();
    };

    drawCallout(14, 150, leeTargetX, leeTargetY, '背风凸面 · 低压区', '流线密 v↑  P↓', '#22d3ee', '#67e8f9');
    drawCallout(14, 294, windTargetX, windTargetY, '迎风凹面 · 高压区', '流线缓 v↓  P↑', '#fbbf24', '#fde68a');
  }

  renderWindTunnelVectors(ctx, aero) {
    const cx = WT_CX;
    const cy = WT_CY - 8;
    const scaleF = (n) => clamp(Math.sqrt(Math.abs(n)) * 3.1, 24, 126);

    // 1. 视风矢量 (Sky，标签标在上游箭尾处，绝不遮挡船体)
    const aw = aero.vectors.apparentWind;
    const awMag = Math.hypot(aw.x, aw.y) || 1;
    const awLen = clamp(aero.apparentWindKt * 3.8, 46, 98);
    const awDx = (aw.x / awMag) * awLen;
    const awDy = (aw.y / awMag) * awLen;
    this.drawArrow(ctx, cx - awDx * 1.45, cy - awDy * 1.45, cx - awDx * 0.45, cy - awDy * 0.45, '#38bdf8', {
      lineWidth: 2.6,
      dashed: true,
      headLen: 10,
      label: `视风 ${aero.apparentWindKt.toFixed(1)}kt`,
      labelAtTail: true,
      labelOffsetY: -6,
    });

    // 2. 伯努利升力 L (Emerald，标签偏左错开中央净推力标签)
    let liftEnd = { x: cx, y: cy };
    if (aero.liftN > 12) {
      const lv = aero.vectors.lift;
      const lMag = Math.hypot(lv.x, lv.y) || 1;
      const lLen = scaleF(aero.liftN);
      liftEnd = { x: cx + (lv.x / lMag) * lLen, y: cy + (lv.y / lMag) * lLen };
      this.drawArrow(ctx, cx, cy, liftEnd.x, liftEnd.y, '#10b981', {
        lineWidth: 3.4,
        headLen: 11,
        label: `伯努利升力 ${Math.round(aero.liftN)}N`,
        labelOffsetX: -34,
        labelOffsetY: -4,
      });
    }

    // 3. 气动阻力 D (Coral，标签偏下清晰可读)
    if (aero.dragN > 12) {
      const dv = aero.vectors.drag;
      const dMag = Math.hypot(dv.x, dv.y) || 1;
      const dLen = clamp(scaleF(aero.dragN) * 0.85, 26, 86);
      this.drawArrow(ctx, cx, cy, cx + (dv.x / dMag) * dLen, cy + (dv.y / dMag) * dLen, '#fb7185', {
        lineWidth: 3,
        headLen: 10,
        label: `气动阻力 ${Math.round(aero.dragN)}N`,
        labelOffsetY: 10,
      });
    }

    // 4. 龙骨水下侧向反力 K (Indigo，标签靠右伸展)
    if (aero.keelForceN > 12) {
      const kv = aero.vectors.keel;
      const kLen = scaleF(aero.keelForceN);
      this.drawArrow(ctx, cx, cy, cx + Math.sign(kv.x || 1) * kLen, cy, '#818cf8', {
        lineWidth: 3.4,
        headLen: 11,
        label: `龙骨反力 ${Math.round(aero.keelForceN)}N`,
        labelOffsetX: 28,
        labelOffsetY: 16,
      });
    }

    // 5. 净前进推力 T (Gold，标签略向右偏与左侧升力标签完美错位)
    const tVal = aero.netThrustN;
    if (Math.abs(tVal) > 8) {
      const tLen = scaleF(Math.abs(tVal)) * 1.12;
      const ty = tVal >= 0 ? cy - tLen : cy + Math.min(72, tLen * 0.72);
      if (tVal > 0 && aero.liftN > 20) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(liftEnd.x, liftEnd.y);
        ctx.lineTo(cx, ty);
        ctx.stroke();
        ctx.restore();
      }
      this.drawArrow(ctx, cx, cy, cx, ty, tVal >= 0 ? '#fbbf24' : '#ef4444', {
        lineWidth: 4.4,
        headLen: 13,
        glow: tVal >= 0,
        label: tVal >= 0 ? `净前进推力 ${Math.round(tVal)}N` : `失速倒推 ${Math.round(tVal)}N`,
        labelOffsetX: 34,
        labelOffsetY: -6,
      });
    }

    // 6. 若关闭龙骨且存在明显侧漂，绘制橙红侧漂合速度箭头！
    if (!aero.keelEnabled && aero.driftSpeedKt > 1.2) {
      const leewayRad = degToRad(aero.leewayDeg);
      const driftLen = clamp(aero.totalSpeedKt * 8.5, 48, 118);
      const dx = -Math.sin(leewayRad) * driftLen;
      const dy = -Math.cos(leewayRad) * driftLen;
      this.drawArrow(ctx, cx, cy, cx + dx, cy + dy, '#f97316', {
        lineWidth: 3.4,
        dashed: true,
        headLen: 11,
        label: `⚠️ 实际侧漂 (${aero.leewayDeg.toFixed(0)}°)`,
        labelOffsetX: -36,
        labelOffsetY: 6,
      });
    }
  }

  renderWindTunnelHUDCards(ctx, aero, twaRad) {
    // 左下角：风洞喷口与实验读数摘要
    ctx.save();
    const cardW = 192;
    const cardH = 66;
    const x = WORLD_W - cardW - 12;
    const y = 12;
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('🌬️ 风洞实时测力计', x + 10, y + 17);

    ctx.fillStyle = '#eef6ff';
    ctx.font = '800 11.5px ui-monospace, Menlo, monospace';
    ctx.fillText(`船速 ${aero.boatSpeedKt.toFixed(1)} kt  |  侧漂 ${aero.leewayDeg.toFixed(1)}°`, x + 10, y + 36);
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`升力 ${Math.round(aero.liftN)}N  ·  推力 ${Math.round(aero.netThrustN)}N`, x + 10, y + 54);

    // 若已定格 A 组快照，在右侧下方显示 A vs B 量化对比
    if (this.snapshot && this.snapshot.mode === 'wind-tunnel') {
      const sy = y + cardH + 8;
      const sa = this.snapshot.aero;
      const dSpeed = aero.boatSpeedKt - sa.boatSpeedKt;
      const dThrust = aero.netThrustN - sa.netThrustN;
      ctx.fillStyle = 'rgba(46, 26, 7, 0.9)';
      ctx.strokeStyle = '#fbbf24';
      ctx.beginPath();
      ctx.roundRect(x, sy, cardW, 56, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fde68a';
      ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText(`📌 定格 A (TWA ${Math.round(sa.twaDeg)}° · ${sa.keelEnabled ? '龙骨开' : '无龙骨'})`, x + 10, sy + 16);
      ctx.fillStyle = '#fef3c7';
      ctx.font = '800 11px ui-monospace, Menlo, monospace';
      ctx.fillText(`Δ船速 ${dSpeed >= 0 ? '+' : ''}${dSpeed.toFixed(1)} kt`, x + 10, sy + 34);
      ctx.fillText(`Δ推力 ${dThrust >= 0 ? '+' : ''}${Math.round(dThrust)} N`, x + 10, sy + 49);
    }

    // 在转盘外缘标注真风来源喷嘴图标
    const nozzleR = 188;
    const nx = WT_CX + Math.sin(twaRad) * nozzleR;
    const ny = WT_CY - Math.cos(twaRad) * nozzleR;
    if (nx > 30 && nx < WORLD_W - 30 && ny > 22 && ny < WORLD_H - 22) {
      this.drawArrow(
        ctx,
        nx,
        ny,
        WT_CX + Math.sin(twaRad) * 145,
        WT_CY - Math.cos(twaRad) * 145,
        '#38bdf8',
        { lineWidth: 3.2, headLen: 11, label: `来风 ${this.wt.twaDeg}°` },
      );
    }
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new WindSailorLab();
});
