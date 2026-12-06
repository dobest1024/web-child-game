import { LEVELS, CHAPTERS, LEVEL_POE, SANDBOX_PRESETS } from './levels.js';
import {
  solveGears,
  calculateStars,
  sanitizeProgress,
  GEAR_TYPES,
  SANDBOX_GEAR_IDS,
  CLASSIC_GEAR_IDS,
  DEFAULT_MOTOR_RPM,
  BASE_INPUT_TORQUE_NCM,
  MESH_TOLERANCE,
  distance,
  formatRatioLabel,
  computeBeltTangents,
} from './engine.js';
import { sfx } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const LOGICAL_W = 600;
const LOGICAL_H = 400;
const BASE_VISUAL_RAD_PER_SEC = 2.5; // at 60 RPM => 2.5 rad/s (~2.5s/rev, crisp tooth visibility)

function gearMiniSvg(color, teeth) {
  const spokes = teeth >= 16 ? 4 : 3;
  const cx = 18;
  const cy = 18;
  const rOut = 15;
  const rIn = 11.2;
  const n = Math.min(12, Math.max(8, Math.round(teeth / 2)));
  const step = (Math.PI * 2) / n;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = i * step;
    pts.push(`${(cx + Math.cos(a) * rIn).toFixed(1)},${(cy + Math.sin(a) * rIn).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a + step * 0.24) * rOut).toFixed(1)},${(cy + Math.sin(a + step * 0.24) * rOut).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a + step * 0.56) * rOut).toFixed(1)},${(cy + Math.sin(a + step * 0.56) * rOut).toFixed(1)}`);
    pts.push(`${(cx + Math.cos(a + step * 0.8) * rIn).toFixed(1)},${(cy + Math.sin(a + step * 0.8) * rIn).toFixed(1)}`);
  }
  let spokeMarkup = '';
  for (let s = 0; s < spokes; s += 1) {
    const sa = (s * Math.PI * 2) / spokes;
    spokeMarkup += `<circle cx="${(cx + Math.cos(sa) * 6.5).toFixed(1)}" cy="${(cy + Math.sin(sa) * 6.5).toFixed(1)}" r="2.1" fill="#0b1322"/>`;
  }
  return `<svg class="tray-gear-svg" viewBox="0 0 36 36" aria-hidden="true">`
    + `<polygon points="${pts.join(' ')}" fill="${color}" stroke="#070d18" stroke-width="1.4"/>`
    + spokeMarkup
    + `<circle cx="18" cy="18" r="3.6" fill="#e2e8f0" stroke="#070d18" stroke-width="1.2"/>`
    + `</svg>`;
}

function fmtNum(val, digits = 1) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Number(val.toFixed(digits));
  return Number.isInteger(rounded) ? `${rounded.toFixed(digits === 0 ? 0 : 1)}` : String(rounded);
}

class GearLabGame {
  constructor() {
    this.mode = 'level'; // 'level' | 'sandbox'
    this.currentChapterId = CHAPTERS[0].id;
    this.currentLevelIndex = 0;
    this.currentPresetId = SANDBOX_PRESETS[0].id;

    // Blueprint level state
    this.placedGears = {}; // pegId -> 'S'|'M'|'L'
    this.selectedTrayGear = null;
    this.hasCleared = false;
    this.winTimer = null;

    // Sandbox engineering state
    this.sandbox = {
      motorRpm: 60,
      motorDir: 1,
      pegs: [],
      placedGears: {},
      compoundGears: {},
      gearLayers: {},
      belts: [],
      nextShaftNum: 4,
      tool: 'place', // 'place' | 'compound' | 'belt'
      selectedGear: 'N', // 'XS' | 'S' | 'N' | 'L'
      beltStartPegId: null,
    };

    // Shared animation, rendering, & interaction state
    this.gearAngles = {};
    this.beltOffset = 0;
    this.jamPulse = 0;
    this.showOverlay = true;
    this.chartMetric = 'both'; // 'both' | 'rpm' | 'torque'
    this.hoverPos = null;
    this.focusedPegIndex = 0;
    this.dragState = null;
    this.pinnedSnapshot = null;

    this.solveResult = {
      solved: false,
      jammed: false,
      gearStates: {},
      meshLinks: [],
      trainOrder: [],
      summary: {
        inputRpm: DEFAULT_MOTOR_RPM,
        inputDir: 1,
        outputRpm: 0,
        outputDir: 0,
        totalRatio: null,
        torqueMultiplier: null,
        stages: 1,
        dirRelation: '未接通',
        outputPegId: null,
      },
    };

    this.lastTime = performance.now();
    this.animationId = null;

    try {
      const raw = JSON.parse(localStorage.getItem('gear_lab_progress') || '{}');
      this.progress = sanitizeProgress(raw);
    } catch {
      this.progress = { cleared: {}, stars: {} };
    }

    this.cacheDOM();
    this.setupHiDpiCanvas();
    this.initLabKit();
    this.bindEvents();
    this.renderGuidePresets();
    this.updateTotalStars();
    this.loadLevel(0);
    this.loop();
  }

  cacheDOM() {
    this.totalStarsEl = document.getElementById('total-stars');
    this.chapterStripEl = document.getElementById('chapter-strip');
    this.levelStripEl = document.getElementById('level-strip');

    this.levelTitleEl = document.getElementById('level-title');
    this.levelDescEl = document.getElementById('level-desc');
    this.levelTagEl = document.getElementById('level-tag');
    this.tipTextEl = document.getElementById('tip-text');

    this.statusPillEl = document.getElementById('status-pill');
    this.statusDotEl = document.getElementById('status-dot');
    this.statusTextEl = document.getElementById('status-text');
    this.ghostBadgeEl = document.getElementById('ghost-badge');
    this.btnToggleOverlay = document.getElementById('btn-toggle-overlay');

    this.canvas = document.getElementById('gear-canvas');
    this.ctx = this.canvas.getContext('2d');

    // OLED Telemetry
    this.teleInRpm = document.getElementById('tele-in-rpm');
    this.teleOutRpm = document.getElementById('tele-out-rpm');
    this.teleRatio = document.getElementById('tele-ratio');
    this.teleTorque = document.getElementById('tele-torque');
    this.teleDir = document.getElementById('tele-dir');
    this.teleStages = document.getElementById('tele-stages');

    // Snapshot comparison
    this.snapCompareBox = document.getElementById('snapshot-compare-box');
    this.snapCompareBody = document.getElementById('snapshot-compare-body');
    this.btnClearSnap = document.getElementById('btn-clear-snap');

    // Blueprint controls
    this.blueprintControlsEl = document.getElementById('blueprint-controls');
    this.trayGearsEl = document.getElementById('gears-tray');
    this.selectedGearBadgeEl = document.getElementById('selected-gear-badge');
    this.gearsBudgetValEl = document.getElementById('gears-budget-val');
    this.targetGoalsEl = document.getElementById('target-goals');
    this.btnQuickRecord = document.getElementById('btn-quick-record');
    this.btnGotoSandbox = document.getElementById('btn-goto-sandbox');

    // Sandbox controls
    this.sandboxControlsEl = document.getElementById('sandbox-controls');
    this.sbModeBadgeEl = document.getElementById('sb-mode-badge');
    this.sbToolGroupEl = document.getElementById('sb-tool-group');
    this.sbToolHintEl = document.getElementById('sb-tool-hint');
    this.sbGearPickerLabelEl = document.getElementById('sb-gear-picker-label');
    this.sbGearSizeValEl = document.getElementById('sb-gear-size-val');
    this.sbGearPickerEl = document.getElementById('sb-gear-picker');
    this.motorRpmSliderEl = document.getElementById('motor-rpm-slider');
    this.motorRpmValEl = document.getElementById('motor-rpm-val');
    this.btnMotorDir = document.getElementById('btn-motor-dir');
    this.sbMotorTeethEl = document.getElementById('sb-motor-teeth');
    this.btnSbClearBelts = document.getElementById('btn-sb-clear-belts');
    this.btnSbClearAll = document.getElementById('btn-sb-clear-all');

    // Data & Guide tabs
    this.chartMetricGroupEl = document.getElementById('chart-metric-group');
    this.stageBreakdownEl = document.getElementById('stage-breakdown');
    this.guidePresetsListEl = document.getElementById('guide-presets-list');

    // Top bar & Modals
    this.btnLevels = document.getElementById('btn-levels');
    this.btnReset = document.getElementById('btn-reset');
    this.btnMute = document.getElementById('btn-mute');

    this.winModal = document.getElementById('win-modal');
    this.winStarsEl = document.getElementById('win-stars');
    this.resGearsEl = document.getElementById('res-gears');
    this.resRpmEl = document.getElementById('res-rpm');
    this.resRatioEl = document.getElementById('res-ratio');
    this.btnWinRecord = document.getElementById('btn-win-record');
    this.btnNextLevel = document.getElementById('btn-next-level');
    this.btnReplay = document.getElementById('btn-replay');

    this.levelsModal = document.getElementById('levels-modal');
    this.levelsGridEl = document.getElementById('levels-grid');
    this.btnCloseLevels = document.getElementById('btn-close-levels');
  }

  setupHiDpiCanvas() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(LOGICAL_W * this.dpr);
    this.canvas.height = Math.round(LOGICAL_H * this.dpr);
  }

  initLabKit() {
    this.workbench = initLabWorkbench({
      theme: 'dark',
      labCode: 'PHY-10',
      discipline: '齿轮传动与机械',
      mountRoot: '#lk-rail-tabs-mount',
      tabs: {
        defaultTab: 'control',
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        labels: {
          control: '🎛️ 机械操控',
          data: '📊 转速齿比与记录',
          guide: '📖 传动原理与沙盒',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.liveChart?.render();
          }
        },
      },
    });

    this.timeController = createTimeController(
      document.getElementById('lk-timebar-mount'),
      {
        speeds: [0.25, 0.5, 1, 2],
        defaultSpeed: 1,
        stepDt: 1 / 30,
        allowSnapshot: true,
        snapshotLabel: '定格齿比对照',
        allowProbeToggle: true,
        probeLabel: '激光测速探针',
        onStep: (dt) => {
          this.advanceKinematics(dt);
          this.probe?.refresh();
        },
        onSnapshot: (active) => this.handleSnapshotToggle(active),
        onProbeToggle: (active) => {
          this.probe?.setEnabled(active);
          this.probe?.refresh();
          if (active && this.mode === 'sandbox') {
            this.maybeRevealSandboxPoe();
          }
        },
      },
    );

    this.predictGate = createPredictGate(
      document.getElementById('lk-predict-mount'),
      {
        prompt: LEVEL_POE[1].prompt,
        options: LEVEL_POE[1].options,
        correctId: LEVEL_POE[1].correctId,
        explain: LEVEL_POE[1].explain,
      },
    );

    this.liveChart = createLiveChart(
      document.getElementById('lk-chart-mount'),
      {
        type: 'bar',
        title: '各级齿轮转速与扭矩分布',
        xLabel: '传动级',
        xUnit: '级',
        yLabel: '数值',
        yUnit: '',
        height: 192,
        showActions: true,
        series: [
          { id: 'rpm', label: '转速 (RPM)', color: '#38bdf8' },
          { id: 'torque', label: '扭矩 (×10 N·cm)', color: '#fbbf24' },
        ],
      },
    );

    this.dataNotebook = createDataNotebook(
      document.getElementById('lk-notebook-mount'),
      {
        title: '齿轮传动实验记录本',
        labTitle: '齿轮连动坊 (PHY-10 · 齿轮传动与机械)',
        columns: [
          { key: 'plan', label: '关卡/方案' },
          { key: 'stages', label: '齿轮级数' },
          { key: 'ratio', label: '传动比 i' },
          { key: 'rpm', label: '末端转速', unit: 'RPM' },
          { key: 'dirTorque', label: '转向/扭矩' },
        ],
        onRecord: () => this.recordCurrentTrial(),
        onClear: () => this.workbench?.setDataBadge(0),
        summaryBuilder: (rows) => this.buildReportSummary(rows),
      },
    );

    // Customize primary record button copy to match domain terminology
    const recordBtn = this.dataNotebook.element?.querySelector('.lk-nb-btn.primary');
    if (recordBtn) {
      recordBtn.textContent = '＋ 记录本组传动数据';
    }

    this.probe = createCanvasProbe(this.canvas, {
      label: '激光测速探针',
      unit: 'RPM',
      style: 'crosshair',
      defaultPos: { nx: 0.48, ny: 0.5 },
      enabled: false,
      onSample: (nx, ny) => this.sampleProbe(nx, ny),
    });
  }

  bindEvents() {
    // Canvas pointer interactions (click + sandbox drag + hover preview)
    this.canvas.addEventListener('pointerdown', (e) => {
      sfx.init();
      const { x, y } = this.clientToLogical(e);
      if (this.mode === 'level') {
        this.handleLevelCanvasClick(x, y);
      } else {
        this.handleSandboxPointerDown(e, x, y);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = this.clientToLogical(e);
      this.hoverPos = { x, y };
      if (this.mode === 'sandbox' && this.dragState && this.dragState.pointerId === e.pointerId) {
        this.handleSandboxPointerMove(x, y);
      }
    });

    const endSandboxDrag = (e) => {
      if (this.mode === 'sandbox' && this.dragState && this.dragState.pointerId === e.pointerId) {
        const { x, y } = this.clientToLogical(e);
        this.handleSandboxPointerUp(e, x, y);
      }
    };
    this.canvas.addEventListener('pointerup', endSandboxDrag);
    this.canvas.addEventListener('pointercancel', endSandboxDrag);
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverPos = null;
    });

    // Keyboard controls on canvas and global shortcuts
    this.canvas.addEventListener('keydown', (e) => this.handleCanvasKeydown(e));
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName?.toUpperCase() || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      if (e.key === 'Escape') {
        this.winModal.classList.remove('open');
        this.levelsModal.classList.remove('open');
        this.sandbox.beltStartPegId = null;
      } else if (e.key === 'r' || e.key === 'R') {
        this.resetCurrentMode();
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (this.mode === 'level' && idx < CLASSIC_GEAR_IDS.length) {
          const id = CLASSIC_GEAR_IDS[idx];
          if ((this.getTrayCounts()[id] || 0) > 0) {
            this.selectedTrayGear = id;
            this.renderTray();
          }
        } else if (this.mode === 'sandbox' && idx < SANDBOX_GEAR_IDS.length) {
          this.sandbox.selectedGear = SANDBOX_GEAR_IDS[idx];
          this.renderSandboxControls();
        }
      }
    });

    // Overlay toggle
    this.btnToggleOverlay.addEventListener('click', () => {
      this.showOverlay = !this.showOverlay;
      this.btnToggleOverlay.classList.toggle('active', this.showOverlay);
      this.btnToggleOverlay.setAttribute('aria-pressed', String(this.showOverlay));
      this.btnToggleOverlay.textContent = this.showOverlay ? '↻ 转向/齿数：开' : '↻ 转向/齿数：关';
    });

    // Clear pinned snapshot
    this.btnClearSnap.addEventListener('click', () => {
      this.timeController?.setSnapshotActive(false);
      this.handleSnapshotToggle(false);
    });

    // Top bar actions
    this.btnMute.addEventListener('click', () => {
      sfx.init();
      sfx.muted = !sfx.muted;
      this.btnMute.textContent = sfx.muted ? '🔇 静音' : '🔊 声音';
    });

    this.btnReset.addEventListener('click', () => {
      sfx.init();
      this.resetCurrentMode();
    });

    this.btnLevels.addEventListener('click', () => {
      sfx.init();
      this.renderLevelsGrid();
      this.levelsModal.classList.add('open');
    });

    this.btnCloseLevels.addEventListener('click', () => {
      this.levelsModal.classList.remove('open');
    });

    this.levelsModal.addEventListener('click', (e) => {
      if (e.target === this.levelsModal) this.levelsModal.classList.remove('open');
    });

    // Blueprint quick buttons
    this.btnQuickRecord.addEventListener('click', () => {
      const row = this.recordCurrentTrial();
      if (row) {
        this.dataNotebook.addRow(row);
        this.workbench.setTab('data');
      }
    });

    this.btnGotoSandbox.addEventListener('click', () => {
      sfx.init();
      this.enterSandbox(this.currentPresetId || SANDBOX_PRESETS[0].id);
    });

    // Win modal actions
    this.btnWinRecord.addEventListener('click', () => {
      const row = this.recordCurrentTrial();
      if (row) {
        this.dataNotebook.addRow(row);
        this.btnWinRecord.textContent = '✅ 已记入实验本';
      }
    });

    this.btnReplay.addEventListener('click', () => {
      this.winModal.classList.remove('open');
      this.resetLevel();
    });

    this.btnNextLevel.addEventListener('click', () => {
      this.winModal.classList.remove('open');
      if (this.currentLevelIndex + 1 < LEVELS.length) {
        this.loadLevel(this.currentLevelIndex + 1);
      } else {
        this.enterSandbox('accelerator');
      }
    });

    // Sandbox tool switching
    this.sbToolGroupEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sb-tool]');
      if (!btn) return;
      sfx.init();
      this.sandbox.tool = btn.dataset.sbTool;
      this.sandbox.beltStartPegId = null;
      this.renderSandboxControls();
    });

    // Motor RPM slider & presets
    this.motorRpmSliderEl.addEventListener('input', () => {
      this.sandbox.motorRpm = Number(this.motorRpmSliderEl.value);
      this.updateSolution();
      this.renderSandboxControls();
      this.maybeRevealSandboxPoe();
    });

    document.querySelectorAll('.rpm-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.init();
        this.sandbox.motorRpm = Number(btn.dataset.rpm);
        this.motorRpmSliderEl.value = String(this.sandbox.motorRpm);
        this.updateSolution();
        this.renderSandboxControls();
        this.maybeRevealSandboxPoe();
      });
    });

    this.btnMotorDir.addEventListener('click', () => {
      sfx.init();
      this.sandbox.motorDir = this.sandbox.motorDir === 1 ? -1 : 1;
      const motorPeg = this.sandbox.pegs.find((p) => p.isMotor);
      if (motorPeg) motorPeg.motorDir = this.sandbox.motorDir;
      this.updateSolution();
      this.renderSandboxControls();
      this.maybeRevealSandboxPoe();
    });

    this.btnSbClearBelts.addEventListener('click', () => {
      sfx.init();
      this.sandbox.belts = [];
      this.sandbox.beltStartPegId = null;
      this.updateSolution();
    });

    this.btnSbClearAll.addEventListener('click', () => {
      sfx.init();
      this.loadSandboxPreset('blank');
    });

    // Chart metric switch
    this.chartMetricGroupEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-chart-metric]');
      if (!btn) return;
      this.chartMetric = btn.dataset.chartMetric;
      this.chartMetricGroupEl.querySelectorAll('[data-chart-metric]').forEach((el) => {
        el.classList.toggle('active', el === btn);
      });
      this.updateLiveChart();
    });

    window.addEventListener('resize', () => {
      this.setupHiDpiCanvas();
      this.liveChart?.render();
    });
  }

  clientToLogical(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * LOGICAL_W,
      y: ((e.clientY - rect.top) / rect.height) * LOGICAL_H,
    };
  }

  getActivePegs() {
    return this.mode === 'level' ? LEVELS[this.currentLevelIndex].pegs : this.sandbox.pegs;
  }

  getActivePlacedGears() {
    return this.mode === 'level' ? this.placedGears : this.sandbox.placedGears;
  }

  getActiveSolveOptions() {
    if (this.mode === 'level') {
      return { motorRpm: DEFAULT_MOTOR_RPM };
    }
    return {
      motorRpm: this.sandbox.motorRpm,
      belts: this.sandbox.belts,
      compoundGears: this.sandbox.compoundGears,
      gearLayers: this.sandbox.gearLayers,
    };
  }

  /* ========================================================================
     Navigation Strips & Mode Switching
     ======================================================================== */

  renderChapterStrip() {
    this.chapterStripEl.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn ${this.mode === 'level' && this.currentChapterId === ch.id ? 'active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      const earned = ch.levelIndices.reduce(
        (sum, idx) => sum + (this.progress.stars[String(LEVELS[idx].id)] || 0),
        0,
      );
      btn.textContent = `${ch.label} · ⭐${earned}/${ch.levelIndices.length * 3}`;
      btn.addEventListener('click', () => {
        sfx.init();
        this.currentChapterId = ch.id;
        this.loadLevel(ch.levelIndices[0]);
      });
      this.chapterStripEl.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab ${this.mode === 'sandbox' ? 'active' : ''}`;
    sbBtn.textContent = '🛠️ 自由传动实验台';
    sbBtn.addEventListener('click', () => {
      sfx.init();
      this.enterSandbox(this.currentPresetId || SANDBOX_PRESETS[0].id);
    });
    this.chapterStripEl.appendChild(sbBtn);
  }

  renderLevelStrip() {
    this.levelStripEl.innerHTML = '';

    if (this.mode === 'level') {
      const ch = CHAPTERS.find((c) => c.id === this.currentChapterId) || CHAPTERS[0];
      for (const idx of ch.levelIndices) {
        const lvl = LEVELS[idx];
        const stars = this.progress.stars[String(lvl.id)] || 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lv-pill ${idx === this.currentLevelIndex ? 'active' : ''}`;
        btn.innerHTML = `<span class="lv-num">${idx + 1}. ${lvl.title}</span>`
          + `<span class="lv-stars">${stars > 0 ? '⭐'.repeat(stars) : '☆☆☆'}</span>`;
        btn.addEventListener('click', () => {
          sfx.init();
          this.loadLevel(idx);
        });
        this.levelStripEl.appendChild(btn);
      }
    } else {
      for (const preset of SANDBOX_PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sandbox-preset-btn ${preset.id === this.currentPresetId ? 'active' : ''}`;
        btn.textContent = preset.name;
        btn.addEventListener('click', () => {
          sfx.init();
          this.loadSandboxPreset(preset.id);
        });
        this.levelStripEl.appendChild(btn);
      }
    }
  }

  renderGuidePresets() {
    this.guidePresetsListEl.innerHTML = '';
    for (const preset of SANDBOX_PRESETS) {
      if (preset.id === 'blank') continue;
      const card = document.createElement('div');
      card.className = 'guide-preset-card';

      const info = document.createElement('div');
      info.className = 'guide-preset-info';
      const title = document.createElement('div');
      title.className = 'guide-preset-title';
      title.textContent = preset.name;
      const desc = document.createElement('div');
      desc.className = 'guide-preset-desc';
      desc.textContent = preset.desc;
      info.appendChild(title);
      info.appendChild(desc);

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'guide-load-btn';
      loadBtn.textContent = '▶ 载入';
      loadBtn.addEventListener('click', () => {
        sfx.init();
        this.enterSandbox(preset.id);
        this.workbench.setTab('control');
      });

      card.appendChild(info);
      card.appendChild(loadBtn);
      this.guidePresetsListEl.appendChild(card);
    }
  }

  updateTotalStars() {
    let total = 0;
    for (const lvl of LEVELS) {
      total += this.progress.stars[String(lvl.id)] || 0;
    }
    this.totalStarsEl.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  /* ========================================================================
     Blueprint Level Loading & Logic (Preserves ALL 12 Levels 100%)
     ======================================================================== */

  loadLevel(index) {
    clearTimeout(this.winTimer);
    this.mode = 'level';
    this.currentLevelIndex = index;
    const ch = CHAPTERS.find((c) => c.levelIndices.includes(index)) || CHAPTERS[0];
    this.currentChapterId = ch.id;

    const lvl = LEVELS[index];
    this.levelTitleEl.textContent = `第 ${index + 1} 关：${lvl.title}`;
    this.levelDescEl.textContent = lvl.desc;
    this.levelTagEl.textContent = `第 ${index + 1} / ${LEVELS.length} 关`;
    this.tipTextEl.textContent = lvl.tip;

    this.placedGears = {};
    this.gearAngles = {};
    this.hasCleared = false;
    this.focusedPegIndex = 0;
    this.selectedTrayGear = lvl.tray.length > 0 ? lvl.tray[0] : null;

    lvl.pegs.forEach((p) => {
      this.gearAngles[p.id] = 0;
    });

    this.blueprintControlsEl.hidden = false;
    this.sandboxControlsEl.hidden = true;
    this.btnWinRecord.textContent = '📊 记入实验本';

    const poe = LEVEL_POE[lvl.id];
    if (poe) {
      this.predictGate?.setQuestion(poe);
    }

    this.renderChapterStrip();
    this.renderLevelStrip();
    this.updateSolution(true);
    this.renderTray();
  }

  resetLevel() {
    clearTimeout(this.winTimer);
    this.placedGears = {};
    this.hasCleared = false;
    const lvl = LEVELS[this.currentLevelIndex];
    this.selectedTrayGear = lvl.tray.length > 0 ? lvl.tray[0] : null;
    this.updateSolution(true);
    this.renderTray();
  }

  resetCurrentMode() {
    if (this.mode === 'level') {
      this.resetLevel();
    } else {
      this.loadSandboxPreset(this.currentPresetId);
    }
  }

  getTrayCounts() {
    const lvl = LEVELS[this.currentLevelIndex];
    const total = {};
    lvl.tray.forEach((g) => {
      total[g] = (total[g] || 0) + 1;
    });
    for (const g of Object.values(this.placedGears)) {
      if (total[g] > 0) total[g] -= 1;
    }
    return total;
  }

  handleLevelCanvasClick(x, y) {
    const lvl = LEVELS[this.currentLevelIndex];
    for (let i = 0; i < lvl.pegs.length; i += 1) {
      const peg = lvl.pegs[i];
      const d = Math.hypot(peg.x - x, peg.y - y);
      const isOccupied = peg.fixedGear || this.placedGears[peg.id];

      if (this.placedGears[peg.id]) {
        const radius = GEAR_TYPES[this.placedGears[peg.id]].radius;
        if (d <= radius) {
          this.focusedPegIndex = i;
          delete this.placedGears[peg.id];
          sfx.playGearRemove();
          this.updateSolution(true);
          this.renderTray();
          return;
        }
      }

      if (!isOccupied && d <= 30) {
        this.focusedPegIndex = i;
        if (!this.selectedTrayGear) return;
        const counts = this.getTrayCounts();
        if (counts[this.selectedTrayGear] > 0) {
          this.placedGears[peg.id] = this.selectedTrayGear;
          sfx.playGearSnap();
          this.updateSolution(true);
          this.renderTray();
          return;
        }
      }
    }
  }

  /* ========================================================================
     Sandbox Mode (Compound Gears + Belt Drives + Magnetic Snap + Presets)
     ======================================================================== */

  enterSandbox(presetId = 'accelerator') {
    clearTimeout(this.winTimer);
    this.mode = 'sandbox';
    this.blueprintControlsEl.hidden = true;
    this.sandboxControlsEl.hidden = false;
    this.loadSandboxPreset(presetId);
  }

  loadSandboxPreset(presetId) {
    const preset = SANDBOX_PRESETS.find((p) => p.id === presetId) || SANDBOX_PRESETS[0];
    this.currentPresetId = preset.id;
    this.mode = 'sandbox';

    this.sandbox.motorRpm = preset.motorRpm;
    this.sandbox.motorDir = preset.motorDir;
    this.sandbox.pegs = preset.pegs.map((p) => ({ ...p }));
    this.sandbox.placedGears = { ...preset.placedGears };
    this.sandbox.compoundGears = { ...preset.compoundGears };
    this.sandbox.gearLayers = { ...preset.gearLayers };
    this.sandbox.belts = preset.belts.map((b) => ({ ...b }));
    this.sandbox.beltStartPegId = null;
    this.sandbox.nextShaftNum = preset.pegs.length + 1;
    this.focusedPegIndex = 0;

    this.gearAngles = {};
    this.sandbox.pegs.forEach((p) => {
      this.gearAngles[p.id] = 0;
    });

    this.levelTitleEl.textContent = `自由传动实验台 · ${preset.shortName}`;
    this.levelDescEl.textContent = preset.desc;
    this.levelTagEl.textContent = preset.badge;
    this.tipTextEl.textContent = preset.tip;
    this.motorRpmSliderEl.value = String(this.sandbox.motorRpm);

    if (preset.poe) {
      this.predictGate?.setQuestion(preset.poe);
    }

    this.renderChapterStrip();
    this.renderLevelStrip();
    this.renderSandboxControls();
    this.updateSolution(true);
  }

  maybeRevealSandboxPoe() {
    if (this.mode !== 'sandbox') return;
    if (this.solveResult.summary.stages >= 2 && this.predictGate?.getLockedId() !== null) {
      this.predictGate.reveal();
    }
  }

  computeSandboxSnap(rawX, rawY, gearTypeId, excludePegId = null) {
    const newGear = GEAR_TYPES[gearTypeId];
    if (!newGear) return { x: rawX, y: rawY, layer: 0, snapped: false, valid: true };

    const pad = newGear.radius + 10;
    let bestX = Math.max(pad, Math.min(LOGICAL_W - pad, rawX));
    let bestY = Math.max(pad, Math.min(LOGICAL_H - pad, rawY));
    let bestLayer = 0;
    let snapped = false;
    let snapParent = null;
    let bestDelta = 26; // magnetic snap capture window in px

    for (const peg of this.sandbox.pegs) {
      if (peg.id === excludePegId) continue;
      const g0Id = this.sandbox.placedGears[peg.id];
      const g1Id = this.sandbox.compoundGears[peg.id];
      const pLayer = g1Id ? 0 : (this.sandbox.gearLayers[peg.id] ?? 0);

      const candidates = [];
      if (g1Id && GEAR_TYPES[g1Id]) candidates.push({ layer: 1, gear: GEAR_TYPES[g1Id] });
      if (g0Id && GEAR_TYPES[g0Id]) candidates.push({ layer: pLayer, gear: GEAR_TYPES[g0Id] });

      const d = Math.hypot(rawX - peg.x, rawY - peg.y);
      if (d < 1) continue;

      for (const cand of candidates) {
        const targetDist = cand.gear.radius + newGear.radius;
        const delta = Math.abs(d - targetDist);
        if (delta < bestDelta) {
          const angle = Math.atan2(rawY - peg.y, rawX - peg.x);
          const sx = peg.x + Math.cos(angle) * targetDist;
          const sy = peg.y + Math.sin(angle) * targetDist;
          if (sx >= pad && sx <= LOGICAL_W - pad && sy >= pad && sy <= LOGICAL_H - pad) {
            bestDelta = delta;
            bestX = Math.round(sx * 10) / 10;
            bestY = Math.round(sy * 10) / 10;
            bestLayer = cand.layer;
            snapped = true;
            snapParent = { peg, gear: cand.gear, layer: cand.layer };
          }
        }
      }
    }

    if (!snapped) {
      bestX = Math.round(bestX / 10) * 10;
      bestY = Math.round(bestY / 10) * 10;
    }

    // Check overlap on chosen layer
    let valid = true;
    for (const peg of this.sandbox.pegs) {
      if (peg.id === excludePegId) continue;
      const g0Id = this.sandbox.placedGears[peg.id];
      const g1Id = this.sandbox.compoundGears[peg.id];
      const pLayer = g1Id ? 0 : (this.sandbox.gearLayers[peg.id] ?? 0);
      const otherGear = bestLayer === 1
        ? (g1Id ? GEAR_TYPES[g1Id] : (pLayer === 1 && g0Id ? GEAR_TYPES[g0Id] : null))
        : (pLayer === 0 && g0Id ? GEAR_TYPES[g0Id] : null);
      if (!otherGear) continue;
      const d = Math.hypot(bestX - peg.x, bestY - peg.y);
      if (d < otherGear.radius + newGear.radius - MESH_TOLERANCE) {
        valid = false;
        break;
      }
    }

    return { x: bestX, y: bestY, layer: bestLayer, snapped, snapParent, valid };
  }

  hitTestSandboxPeg(x, y) {
    let best = null;
    let bestDist = Infinity;
    for (const peg of this.sandbox.pegs) {
      const g0 = GEAR_TYPES[this.sandbox.placedGears[peg.id]];
      const g1 = GEAR_TYPES[this.sandbox.compoundGears[peg.id]];
      const maxR = Math.max(g0?.radius || 18, g1?.radius || 0);
      const d = Math.hypot(peg.x - x, peg.y - y);
      if (d <= maxR && d < bestDist) {
        best = peg;
        bestDist = d;
      }
    }
    return best;
  }

  handleSandboxPointerDown(e, x, y) {
    const hitPeg = this.hitTestSandboxPeg(x, y);
    const tool = this.sandbox.tool;

    if (tool === 'compound') {
      if (!hitPeg) return;
      const gId = this.sandbox.selectedGear;
      if (this.sandbox.compoundGears[hitPeg.id] === gId) {
        delete this.sandbox.compoundGears[hitPeg.id];
        sfx.playGearRemove();
      } else {
        this.sandbox.gearLayers[hitPeg.id] = 0;
        this.sandbox.compoundGears[hitPeg.id] = gId;
        sfx.playGearSnap();
      }
      this.updateSolution(true);
      this.maybeRevealSandboxPoe();
      return;
    }

    if (tool === 'belt') {
      if (!hitPeg) {
        this.sandbox.beltStartPegId = null;
        return;
      }
      if (!this.sandbox.beltStartPegId) {
        this.sandbox.beltStartPegId = hitPeg.id;
        sfx.playGearSnap();
        return;
      }
      const fromId = this.sandbox.beltStartPegId;
      const toId = hitPeg.id;
      this.sandbox.beltStartPegId = null;
      if (fromId === toId) return;

      const existingIdx = this.sandbox.belts.findIndex(
        (b) => (b.from === fromId && b.to === toId) || (b.from === toId && b.to === fromId),
      );
      if (existingIdx >= 0) {
        this.sandbox.belts.splice(existingIdx, 1);
        sfx.playGearRemove();
      } else {
        this.sandbox.belts.push({ from: fromId, to: toId });
        sfx.playGearSnap();
      }
      this.updateSolution(true);
      this.maybeRevealSandboxPoe();
      return;
    }

    // Tool === 'place': either start dragging an existing shaft or place a new shaft
    if (hitPeg) {
      this.dragState = {
        pointerId: e.pointerId,
        peg: hitPeg,
        startX: x,
        startY: y,
        origX: hitPeg.x,
        origY: hitPeg.y,
        moved: false,
      };
      this.canvas.setPointerCapture?.(e.pointerId);
      return;
    }

    const snap = this.computeSandboxSnap(x, y, this.sandbox.selectedGear);
    if (!snap.valid) {
      sfx.playJamBuzz();
      return;
    }
    const newId = `sb_${this.sandbox.nextShaftNum}`;
    this.sandbox.nextShaftNum += 1;
    this.sandbox.pegs.push({
      id: newId,
      x: snap.x,
      y: snap.y,
      label: `传动轴 ${this.sandbox.pegs.length + 1}`,
    });
    this.sandbox.placedGears[newId] = this.sandbox.selectedGear;
    this.sandbox.gearLayers[newId] = snap.layer;
    this.gearAngles[newId] = 0;
    sfx.playGearSnap();
    this.updateSolution(true);
    this.maybeRevealSandboxPoe();
  }

  handleSandboxPointerMove(x, y) {
    const ds = this.dragState;
    if (!ds) return;
    if (!ds.moved && Math.hypot(x - ds.startX, y - ds.startY) > 6) {
      ds.moved = true;
    }
    if (!ds.moved) return;

    const gId = this.sandbox.placedGears[ds.peg.id];
    const snap = this.computeSandboxSnap(x, y, gId, ds.peg.id);
    ds.peg.x = snap.x;
    ds.peg.y = snap.y;
    if (!this.sandbox.compoundGears[ds.peg.id]) {
      this.sandbox.gearLayers[ds.peg.id] = snap.layer;
    }
    this.updateSolution(false);
  }

  handleSandboxPointerUp(e) {
    const ds = this.dragState;
    this.dragState = null;
    this.canvas.releasePointerCapture?.(e.pointerId);
    if (!ds) return;

    if (!ds.moved) {
      if (ds.peg.isMotor) {
        // Clicking motor toggles direction
        this.sandbox.motorDir = this.sandbox.motorDir === 1 ? -1 : 1;
        ds.peg.motorDir = this.sandbox.motorDir;
        sfx.playGearSnap();
        this.updateSolution(true);
        this.renderSandboxControls();
      } else {
        // Clicking non-motor shaft removes it and any connected belts
        const id = ds.peg.id;
        this.sandbox.pegs = this.sandbox.pegs.filter((p) => p.id !== id);
        delete this.sandbox.placedGears[id];
        delete this.sandbox.compoundGears[id];
        delete this.sandbox.gearLayers[id];
        this.sandbox.belts = this.sandbox.belts.filter((b) => b.from !== id && b.to !== id);
        sfx.playGearRemove();
        this.updateSolution(true);
      }
      this.maybeRevealSandboxPoe();
    } else {
      sfx.playGearSnap();
      this.updateSolution(true);
      this.maybeRevealSandboxPoe();
    }
  }

  handleCanvasKeydown(e) {
    const pegs = this.getActivePegs();
    if (!pegs.length) return;

    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.focusedPegIndex = (this.focusedPegIndex + 1) % pegs.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.focusedPegIndex = (this.focusedPegIndex - 1 + pegs.length) % pegs.length;
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const peg = pegs[this.focusedPegIndex];
      if (!peg) return;
      sfx.init();
      if (this.mode === 'level') {
        this.handleLevelCanvasClick(peg.x, peg.y);
      } else if (this.sandbox.tool === 'compound') {
        const gId = this.sandbox.selectedGear;
        if (this.sandbox.compoundGears[peg.id] === gId) delete this.sandbox.compoundGears[peg.id];
        else {
          this.sandbox.gearLayers[peg.id] = 0;
          this.sandbox.compoundGears[peg.id] = gId;
        }
        this.updateSolution(true);
      } else if (!peg.isMotor) {
        const id = peg.id;
        this.sandbox.pegs = this.sandbox.pegs.filter((p) => p.id !== id);
        delete this.sandbox.placedGears[id];
        delete this.sandbox.compoundGears[id];
        delete this.sandbox.gearLayers[id];
        this.sandbox.belts = this.sandbox.belts.filter((b) => b.from !== id && b.to !== id);
        this.focusedPegIndex = 0;
        this.updateSolution(true);
      }
    }
  }

  /* ========================================================================
     Solver Integration, Tooth Phase Alignment, Telemetry, Chart & Notebook
     ======================================================================== */

  alignToothPhases() {
    if (this.solveResult.jammed || !this.solveResult.trainOrder?.length) return;
    const pegs = this.getActivePegs();
    const pegMap = new Map(pegs.map((p) => [p.id, p]));
    const visited = new Set();
    const rootId = this.solveResult.trainOrder[0];
    if (!rootId) return;
    if (this.gearAngles[rootId] === undefined) this.gearAngles[rootId] = 0;
    visited.add(rootId);

    const queue = [rootId];
    while (queue.length > 0) {
      const currId = queue.shift();
      const currPeg = pegMap.get(currId);
      if (!currPeg) continue;
      for (const link of this.solveResult.meshLinks || []) {
        if (link.kind !== 'mesh') continue;
        let nextId = null;
        let currTeeth = 0;
        let nextTeeth = 0;
        if (link.from === currId && !visited.has(link.to)) {
          nextId = link.to;
          currTeeth = link.fromTeeth;
          nextTeeth = link.toTeeth;
        } else if (link.to === currId && !visited.has(link.from)) {
          nextId = link.from;
          currTeeth = link.toTeeth;
          nextTeeth = link.fromTeeth;
        }
        if (!nextId) continue;
        const nextPeg = pegMap.get(nextId);
        if (!nextPeg || !currTeeth || !nextTeeth) continue;

        const theta = Math.atan2(nextPeg.y - currPeg.y, nextPeg.x - currPeg.x);
        const stepA = (Math.PI * 2) / currTeeth;
        const stepB = (Math.PI * 2) / nextTeeth;
        const angleA = this.gearAngles[currId] || 0;
        const phaseA = (theta - angleA) / stepA;
        this.gearAngles[nextId] = theta + Math.PI - stepB * (0.5 - phaseA);
        visited.add(nextId);
        queue.push(nextId);
      }
    }
  }

  updateSolution(realign = false) {
    const pegs = this.getActivePegs();
    const placed = this.getActivePlacedGears();
    const opts = this.getActiveSolveOptions();

    this.solveResult = solveGears(pegs, placed, opts);
    if (realign) {
      this.alignToothPhases();
    }

    if (this.mode === 'level') {
      if (!this.solveResult.solved) {
        clearTimeout(this.winTimer);
        this.hasCleared = false;
      }

      if (this.solveResult.jammed) {
        this.statusDotEl.className = 'status-dot jammed';
        this.statusPillEl.className = 'status-pill state-err';
        this.statusTextEl.textContent = `⚠️ ${this.solveResult.jamReason || '齿轮卡死'}`;
        sfx.playJamBuzz();
        if (LEVELS[this.currentLevelIndex].id === 7 && this.predictGate?.getLockedId() !== null) {
          this.predictGate.reveal();
        }
      } else if (this.solveResult.solved) {
        this.statusDotEl.className = 'status-dot running';
        this.statusPillEl.className = 'status-pill state-ok';
        this.statusTextEl.textContent = '✨ 完美啮合！机械全速运转中';
        this.predictGate?.reveal();
        if (!this.hasCleared) {
          this.hasCleared = true;
          this.winTimer = setTimeout(() => this.triggerWin(), 650);
        }
      } else {
        this.statusDotEl.className = 'status-dot';
        this.statusPillEl.className = 'status-pill';
        this.statusTextEl.textContent = '动力未接通至所有目标';
      }
    } else if (this.solveResult.jammed) {
      this.statusDotEl.className = 'status-dot jammed';
      this.statusPillEl.className = 'status-pill state-err';
      this.statusTextEl.textContent = `⚠️ ${this.solveResult.jamReason || '机械死锁'}`;
      sfx.playJamBuzz();
    } else if (this.solveResult.summary.stages >= 2) {
      this.statusDotEl.className = 'status-dot running';
      this.statusPillEl.className = 'status-pill state-ok';
      const tags = [];
      if (this.solveResult.summary.hasCompound) tags.push('复合双齿');
      if (this.solveResult.summary.hasBelt) tags.push('皮带同向');
      const tagStr = tags.length ? ` · ${tags.join(' + ')}` : '';
      this.statusTextEl.textContent = `⚙️ ${this.solveResult.summary.stages} 级传动运行中${tagStr}`;
    } else {
      this.statusDotEl.className = 'status-dot';
      this.statusPillEl.className = 'status-pill';
      this.statusTextEl.textContent = '自由底板：请放置从动齿轮或连接皮带';
    }

    this.updateTelemetryUI();
    this.updateTargetGoalsUI();
    this.updateLiveChart();
    this.updateSnapshotComparisonUI();
    this.probe?.refresh();
  }

  updateTelemetryUI() {
    const s = this.solveResult.summary;
    const dirSym = (d) => (d === 1 ? '↻' : d === -1 ? '⟲' : '');

    this.teleInRpm.textContent = `${fmtNum(s.inputRpm, 1)} RPM ${dirSym(s.inputDir)}`;

    if (this.solveResult.jammed) {
      this.teleOutRpm.textContent = '0.0 RPM';
      this.teleRatio.textContent = '卡死';
      this.teleTorque.textContent = '—';
      this.teleDir.textContent = '⚠️ 死锁';
      this.teleStages.textContent = '0 级';
      return;
    }

    if (s.outputPegId && s.totalRatio !== null) {
      const compactRatio = formatRatioLabel(s.totalRatio).replace(/\s+/g, '');
      this.teleOutRpm.textContent = `${fmtNum(s.outputRpm, 1)} RPM ${dirSym(s.outputDir)}`;
      this.teleRatio.textContent = `${fmtNum(s.totalRatio, 2)} (${compactRatio})`;
      this.teleTorque.textContent = `${fmtNum(s.torqueMultiplier, 2)}×`;
      this.teleDir.textContent = s.dirRelation === '同向' ? '↻ 同向传动' : '⇄ 反向传动';
    } else {
      this.teleOutRpm.textContent = '—';
      this.teleRatio.textContent = '—';
      this.teleTorque.textContent = '—';
      this.teleDir.textContent = '未接通';
    }
    this.teleStages.textContent = `${s.stages} 级`;
  }

  updateTargetGoalsUI() {
    if (this.mode !== 'level') return;
    const lvl = LEVELS[this.currentLevelIndex];
    const used = Object.keys(this.placedGears).length;
    this.gearsBudgetValEl.textContent = `已用 ${used} / 标杆 ${lvl.optimalGears}`;

    this.targetGoalsEl.innerHTML = '';
    const targets = lvl.pegs.filter((p) => p.isTarget);
    targets.forEach((peg, idx) => {
      const st = this.solveResult.gearStates[peg.id];
      const reqParts = [];
      if (peg.targetReq?.dir === 1) reqParts.push('顺时针 ↻');
      if (peg.targetReq?.dir === -1) reqParts.push('逆时针 ⟲');
      if (peg.targetReq?.minSpeed) reqParts.push(`转速 ≥ ${fmtNum(peg.targetReq.minSpeed * DEFAULT_MOTOR_RPM, 0)} RPM (${peg.targetReq.minSpeed}×)`);
      if (peg.targetReq?.maxSpeed) reqParts.push(`转速 ≤ ${fmtNum(peg.targetReq.maxSpeed * DEFAULT_MOTOR_RPM, 0)} RPM (${peg.targetReq.maxSpeed}×)`);

      const dirOk = !peg.targetReq?.dir || (st && st.dir === peg.targetReq.dir);
      const minOk = !peg.targetReq?.minSpeed || (st && st.speed >= peg.targetReq.minSpeed - 0.001);
      const maxOk = !peg.targetReq?.maxSpeed || (st && st.speed <= peg.targetReq.maxSpeed + 0.001);
      const passed = Boolean(st && !this.solveResult.jammed && dirOk && minOk && maxOk);

      const row = document.createElement('div');
      row.className = `target-row ${passed ? 'ok' : ''}`;
      const label = targets.length > 1 ? `目标 ${idx + 1}：${reqParts.join(' · ') || '接通运转'}` : `目标要求：${reqParts.join(' · ') || '接通运转'}`;
      const actual = st
        ? `${fmtNum(st.rpm, 1)} RPM ${st.dir === 1 ? '↻' : '⟲'}`
        : '未接通';
      row.innerHTML = `<span>${label}</span><span class="target-status-tag">${passed ? '✓ ' : ''}${actual}</span>`;
      this.targetGoalsEl.appendChild(row);
    });
  }

  updateLiveChart() {
    if (!this.liveChart) return;
    const order = this.solveResult.trainOrder || [];
    const pegs = this.getActivePegs();
    const pegMap = new Map(pegs.map((p) => [p.id, p]));

    const rpmPts = [];
    const torquePts = [];
    const rowsHtml = [];

    order.forEach((pegId, idx) => {
      const st = this.solveResult.gearStates[pegId];
      if (!st) return;
      const stageNum = idx + 1;
      rpmPts.push({ x: stageNum, y: Number(st.rpm.toFixed(2)) });
      const torqueVal = this.chartMetric === 'torque'
        ? Number(st.torqueMultiplier.toFixed(2))
        : Number((st.torqueMultiplier * BASE_INPUT_TORQUE_NCM).toFixed(2));
      torquePts.push({ x: stageNum, y: torqueVal });

      const peg = pegMap.get(pegId);
      const role = peg?.isMotor
        ? '马达'
        : (peg?.isTarget ? '目标' : (peg?.isOutput ? '输出' : `第${stageNum}轴`));
      const zStr = st.compoundTeeth ? `Z${st.teeth}/Z${st.compoundTeeth}` : `Z${st.teeth}`;
      const viaIcon = st.via === 'belt' ? '🔗' : (st.compoundTeeth ? '🔩' : '⚙️');
      rowsHtml.push(
        `<div class="stage-row">`
        + `<span>${viaIcon} <strong>${stageNum}级 ${role}</strong> (${zStr})</span>`
        + `<span>${fmtNum(st.rpm, 1)} RPM ${st.dir === 1 ? '↻' : '⟲'} · 扭矩 ${fmtNum(st.torqueMultiplier, 2)}×</span>`
        + `</div>`,
      );
    });

    if (this.chartMetric === 'rpm') {
      this.liveChart.setSeriesData('rpm', rpmPts);
      this.liveChart.setSeriesData('torque', []);
    } else if (this.chartMetric === 'torque') {
      this.liveChart.setSeriesData('rpm', []);
      this.liveChart.setSeriesData('torque', torquePts);
    } else {
      this.liveChart.setSeriesData('rpm', rpmPts);
      this.liveChart.setSeriesData('torque', torquePts);
    }

    const maxX = Math.max(2, order.length);
    this.liveChart.setBounds([0.4, maxX + 0.6], null);

    this.stageBreakdownEl.innerHTML = rowsHtml.length > 0
      ? rowsHtml.join('')
      : '<div class="stage-row"><span>暂未接通传动链，安装齿轮或连接皮带后查看各级参数</span></div>';
  }

  handleSnapshotToggle(active) {
    if (active) {
      const s = this.solveResult.summary;
      this.pinnedSnapshot = {
        plan: this.getCurrentPlanLabel(),
        inputRpm: s.inputRpm,
        outputRpm: s.outputRpm,
        totalRatio: s.totalRatio,
        torqueMultiplier: s.torqueMultiplier,
        dirRelation: s.dirRelation,
        stages: s.stages,
      };
      this.liveChart?.pinGhost('rpm', `方案A·${this.pinnedSnapshot.plan}`);
    } else {
      this.pinnedSnapshot = null;
      this.liveChart?.clearGhost();
    }
    this.ghostBadgeEl.hidden = !this.pinnedSnapshot;
    this.updateSnapshotComparisonUI();
  }

  updateSnapshotComparisonUI() {
    if (!this.pinnedSnapshot) {
      this.snapCompareBox.hidden = true;
      return;
    }
    this.snapCompareBox.hidden = false;
    const a = this.pinnedSnapshot;
    const b = this.solveResult.summary;
    const fmtRow = (tag, name, data) => {
      const ratioStr = data.totalRatio !== null ? `i=${fmtNum(data.totalRatio, 2)}` : '未接通';
      const rpmStr = data.totalRatio !== null ? `${fmtNum(data.outputRpm, 1)} RPM` : '—';
      const tqStr = data.torqueMultiplier !== null ? `${fmtNum(data.torqueMultiplier, 2)}×` : '—';
      return `<div><strong>${tag}</strong> ${name}：${ratioStr} · ${rpmStr} · 扭矩 ${tqStr} · ${data.dirRelation}</div>`;
    };
    this.snapCompareBody.innerHTML = fmtRow('方案A', a.plan, a)
      + fmtRow('当前B', this.getCurrentPlanLabel(), b);
  }

  getCurrentPlanLabel() {
    if (this.mode === 'level') {
      const lvl = LEVELS[this.currentLevelIndex];
      return `第${lvl.id}关·${lvl.title}`;
    }
    const preset = SANDBOX_PRESETS.find((p) => p.id === this.currentPresetId);
    return `沙盒·${preset ? preset.shortName : '自定义'}`;
  }

  recordCurrentTrial() {
    const s = this.solveResult.summary;
    const ratioStr = this.solveResult.jammed
      ? '卡死'
      : (s.totalRatio !== null ? `${fmtNum(s.totalRatio, 2)} (${formatRatioLabel(s.totalRatio)})` : '未接通');
    const rpmStr = this.solveResult.jammed
      ? '0.0'
      : (s.totalRatio !== null ? fmtNum(s.outputRpm, 1) : '—');
    const dirTorqueStr = this.solveResult.jammed
      ? '机械死锁'
      : (s.torqueMultiplier !== null ? `${s.dirRelation} / ${fmtNum(s.torqueMultiplier, 2)}×` : '未接通');

    const row = {
      plan: this.getCurrentPlanLabel(),
      stages: `${s.stages} 级`,
      ratio: ratioStr,
      rpm: rpmStr,
      dirTorque: dirTorqueStr,
    };

    // Update badge on next microtask (after DataNotebook appends when invoked via onRecord)
    queueMicrotask(() => {
      this.workbench?.setDataBadge(this.dataNotebook?.getRows().length || 0);
    });
    if (this.mode === 'sandbox') this.maybeRevealSandboxPoe();
    return row;
  }

  buildReportSummary(rows) {
    if (!rows.length) {
      return '暂未记录传动数据，点击「＋ 记录本组传动数据」即可对比不同齿比、皮带与复合齿轮的转速和扭矩规律。';
    }
    const numericRpms = rows
      .map((r) => Number(r.rpm))
      .filter((v) => Number.isFinite(v) && v > 0);
    const maxRpm = numericRpms.length ? Math.max(...numericRpms) : null;
    const minRpm = numericRpms.length ? Math.min(...numericRpms) : null;
    const rangeNote = maxRpm !== null && minRpm !== null
      ? `测得末端转速范围 ${fmtNum(minRpm, 1)} ~ ${fmtNum(maxRpm, 1)} RPM。`
      : '';
    return `共完成 ${rows.length} 组齿轮传动实测。${rangeNote}实验验证了传动比 i = Z从/Z主、增速降扭与减速增扭（τ从 = τ主×i），以及外啮合反向与开式皮带同向规律。`;
  }

  sampleProbe(nx, ny) {
    const lx = nx * LOGICAL_W;
    const ly = ny * LOGICAL_H;
    const pegs = this.getActivePegs();
    const placed = this.getActivePlacedGears();

    for (const peg of pegs) {
      const g0Id = peg.fixedGear || placed[peg.id];
      const g1Id = this.mode === 'sandbox' ? this.sandbox.compoundGears[peg.id] : peg.compoundGear;
      const g0 = g0Id ? GEAR_TYPES[g0Id] : null;
      const g1 = g1Id ? GEAR_TYPES[g1Id] : null;
      if (!g0 && !g1) continue;

      const hitR = Math.max(g0?.radius || 0, g1?.radius || 0) + 4;
      if (Math.hypot(peg.x - lx, peg.y - ly) <= hitR) {
        if (this.solveResult.jammed) {
          return {
            valueText: '0.0 RPM · 卡死',
            subText: `${this.solveResult.jamReason || '转向冲突'} | Z=${g0?.teeth ?? '?'}`,
            accent: '#f87171',
          };
        }
        const st = this.solveResult.gearStates[peg.id];
        const zTag = g1 ? `Z=${g0.teeth}/${g1.teeth}复合` : `Z=${g0.teeth}`;
        if (!st) {
          return {
            valueText: '0.0 RPM · 静止',
            subText: `${zTag} | 未接入动力源`,
            accent: '#94a3b8',
          };
        }
        const dirText = st.dir === 1 ? '↻ 顺时针' : '⟲ 逆时针';
        return {
          valueText: `${fmtNum(st.rpm, 1)} RPM · ${dirText}`,
          subText: `ω=${fmtNum(st.omegaRadS, 2)} rad/s | ${zTag} | 扭矩 ${fmtNum(st.torqueMultiplier, 2)}×`,
          accent: peg.isTarget ? '#34d399' : (st.dir === 1 ? '#38bdf8' : '#fb923c'),
        };
      }
    }

    return {
      valueText: '拖动至齿轮测速',
      subText: `坐标 (${Math.round(lx)}, ${Math.round(ly)})`,
      accent: '#94a3b8',
    };
  }

  triggerWin() {
    if (this.mode !== 'level' || !this.solveResult.solved) return;
    const lvl = LEVELS[this.currentLevelIndex];
    const gearsUsed = Object.keys(this.placedGears).length;
    const stars = calculateStars(true, gearsUsed, lvl.optimalGears);

    const lId = String(lvl.id);
    const prevStars = this.progress.stars[lId] || 0;
    if (stars > prevStars) {
      this.progress.stars[lId] = stars;
      this.progress.cleared[lId] = true;
      try {
        localStorage.setItem('gear_lab_progress', JSON.stringify(this.progress));
      } catch {}
    }

    sfx.playWinChime();
    this.updateTotalStars();
    this.renderChapterStrip();
    this.renderLevelStrip();

    const s = this.solveResult.summary;
    this.winStarsEl.textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
    this.resGearsEl.textContent = `${gearsUsed} 个 (标杆: ${lvl.optimalGears})`;
    this.resRpmEl.textContent = `${fmtNum(s.outputRpm, 1)} RPM`;
    this.resRatioEl.textContent = s.totalRatio !== null ? formatRatioLabel(s.totalRatio) : '—';
    this.btnWinRecord.textContent = '📊 记入实验本';
    this.btnNextLevel.textContent = this.currentLevelIndex + 1 < LEVELS.length
      ? '下一关 ➔'
      : '进入自由实验台 🛠️';
    this.winModal.classList.add('open');
  }

  /* ========================================================================
     UI Renderers (Tray, Sandbox Controls, Levels Modal)
     ======================================================================== */

  renderTray() {
    this.trayGearsEl.innerHTML = '';
    const counts = this.getTrayCounts();

    CLASSIC_GEAR_IDS.forEach((gt, idx) => {
      const typeInfo = GEAR_TYPES[gt];
      const count = counts[gt] || 0;
      if (count === 0 && this.selectedTrayGear === gt) {
        this.selectedTrayGear = CLASSIC_GEAR_IDS.find((id) => (counts[id] || 0) > 0) || null;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tray-gear-item ${this.selectedTrayGear === gt ? 'selected' : ''} ${count === 0 ? 'empty' : ''}`;
      btn.disabled = count === 0;
      btn.innerHTML = `${gearMiniSvg(typeInfo.color, typeInfo.teeth)}`
        + `<span class="tray-gear-name">[${idx + 1}] Z=${typeInfo.teeth}</span>`
        + `<span class="tray-gear-count">剩余 ${count}</span>`;

      btn.addEventListener('click', () => {
        if (count > 0) {
          sfx.init();
          this.selectedTrayGear = gt;
          this.renderTray();
        }
      });

      this.trayGearsEl.appendChild(btn);
    });

    if (this.selectedTrayGear && GEAR_TYPES[this.selectedTrayGear]) {
      const sel = GEAR_TYPES[this.selectedTrayGear];
      this.selectedGearBadgeEl.textContent = `Z=${sel.teeth} · R=${sel.radius}`;
    } else {
      this.selectedGearBadgeEl.textContent = '零件已放完';
    }
  }

  renderSandboxControls() {
    // Tool buttons
    const modeNames = {
      place: '放置/移动',
      compound: '复合双齿',
      belt: '皮带连轴',
    };
    const modeHints = {
      place: '点击画布放置齿轮（靠近已有齿轮自动磁吸咬合）；拖动齿轮可重新定位；单击非马达齿轮可移除。',
      compound: '选择上方齿数后，点击任意已有齿轮即可在其上叠加同轴第二层齿轮（再次点击同齿数取消），打造 6:1 / 1:6 复合箱！',
      belt: '依次点击两个不重叠的齿轮轴，即可拉上/拆除「同向传动皮带」！开式皮带让两轴保持完全同向旋转。',
    };
    this.sbModeBadgeEl.textContent = modeNames[this.sandbox.tool] || '放置';
    this.sbToolHintEl.textContent = modeHints[this.sandbox.tool] || '';

    this.sbToolGroupEl.querySelectorAll('[data-sb-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sbTool === this.sandbox.tool);
    });

    this.sbGearPickerLabelEl.textContent = this.sandbox.tool === 'compound'
      ? '🔩 同轴上层复合齿轮齿数 (Z)'
      : '⚙️ 选用齿轮齿数 (Z)';

    const selGear = GEAR_TYPES[this.sandbox.selectedGear];
    this.sbGearSizeValEl.textContent = `Z=${selGear.teeth} · R=${selGear.radius}`;

    // 4 Sandbox gear buttons (Z=8, 12, 16, 24)
    this.sbGearPickerEl.innerHTML = '';
    SANDBOX_GEAR_IDS.forEach((id, idx) => {
      const g = GEAR_TYPES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sb-gear-btn ${this.sandbox.selectedGear === id ? 'active' : ''}`;
      btn.innerHTML = `${gearMiniSvg(g.color, g.teeth)}`
        + `<span class="sb-gear-z">Z=${g.teeth}</span>`
        + `<span class="sb-gear-r">[${idx + 1}] R=${g.radius}</span>`;
      btn.addEventListener('click', () => {
        sfx.init();
        this.sandbox.selectedGear = id;
        this.renderSandboxControls();
      });
      this.sbGearPickerEl.appendChild(btn);
    });

    // Motor RPM readout & presets
    const dirLabel = this.sandbox.motorDir === 1 ? '↻ 顺时针' : '⟲ 逆时针';
    this.motorRpmValEl.textContent = `${this.sandbox.motorRpm} RPM · ${dirLabel}`;
    this.btnMotorDir.textContent = `${dirLabel}（点击翻转）`;
    document.querySelectorAll('.rpm-preset').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rpm) === this.sandbox.motorRpm);
    });

    // Motor gear tooth selector
    const motorPeg = this.sandbox.pegs.find((p) => p.isMotor);
    const currMotorGear = motorPeg ? this.sandbox.placedGears[motorPeg.id] : 'N';
    this.sbMotorTeethEl.innerHTML = '';
    SANDBOX_GEAR_IDS.forEach((id) => {
      const g = GEAR_TYPES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tiny-btn ${currMotorGear === id ? 'active' : ''}`;
      btn.textContent = `Z=${g.teeth}`;
      btn.addEventListener('click', () => {
        if (!motorPeg) return;
        sfx.init();
        this.sandbox.placedGears[motorPeg.id] = id;
        this.updateSolution(true);
        this.renderSandboxControls();
        this.maybeRevealSandboxPoe();
      });
      this.sbMotorTeethEl.appendChild(btn);
    });
  }

  renderLevelsGrid() {
    this.levelsGridEl.innerHTML = '';
    LEVELS.forEach((lvl, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `level-btn ${this.mode === 'level' && idx === this.currentLevelIndex ? 'active' : ''}`;
      const stars = this.progress.stars[String(lvl.id)] || 0;
      btn.innerHTML = `<span>第 ${idx + 1} 关</span>`
        + `<span class="level-btn-sub">${lvl.title}</span>`
        + `<span class="level-btn-stars">${stars > 0 ? '⭐'.repeat(stars) : '☆☆☆'}</span>`;
      btn.addEventListener('click', () => {
        sfx.init();
        this.levelsModal.classList.remove('open');
        this.loadLevel(idx);
      });
      this.levelsGridEl.appendChild(btn);
    });
  }

  /* ========================================================================
     Animation Loop & Precision Dark-Room Mechanical Renderer
     ======================================================================== */

  advanceKinematics(dt) {
    if (dt <= 0) return;
    if (this.solveResult.jammed) {
      this.jamPulse += dt * 14;
      return;
    }

    if (this.solveResult.gearStates) {
      for (const [pegId, st] of Object.entries(this.solveResult.gearStates)) {
        const omegaVisual = (st.signedRpm / 60) * BASE_VISUAL_RAD_PER_SEC;
        this.gearAngles[pegId] = (this.gearAngles[pegId] || 0) + omegaVisual * dt;
      }
    }
  }

  loop() {
    const now = performance.now();
    const rawDt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const effDt = this.timeController ? this.timeController.effectiveDt(rawDt) : rawDt;
    this.advanceKinematics(effDt);
    this.draw();
    this.animationId = requestAnimationFrame(() => this.loop());
  }

  draw() {
    const { ctx } = this;
    const pegs = this.getActivePegs();
    const placed = this.getActivePlacedGears();
    const pegMap = new Map(pegs.map((p) => [p.id, p]));

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Dark precision engineering blueprint plate
    const bgGrad = ctx.createRadialGradient(LOGICAL_W * 0.5, LOGICAL_H * 0.45, 30, LOGICAL_W * 0.5, LOGICAL_H * 0.5, 420);
    bgGrad.addColorStop(0, '#0e1a30');
    bgGrad.addColorStop(1, '#060c17');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Minor & major blueprint grid
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.06)';
    for (let x = 20; x < LOGICAL_W; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_H);
      ctx.stroke();
    }
    for (let y = 20; y < LOGICAL_H; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_W, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.12)';
    for (let x = 100; x < LOGICAL_W; x += 100) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_H);
      ctx.stroke();
    }
    for (let y = 100; y < LOGICAL_H; y += 100) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_W, y);
      ctx.stroke();
    }

    // Subtle CAD plate watermark
    ctx.font = '700 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(148, 184, 232, 0.32)';
    ctx.textAlign = 'left';
    ctx.fillText(
      this.mode === 'sandbox' ? 'PHY-10 · SANDBOX TESTBENCH [MODULE=2.5px/T]' : 'PHY-10 · BLUEPRINT MECHANICS BENCH',
      12,
      LOGICAL_H - 10,
    );

    // 2. Draw empty peg sockets / mount bases
    pegs.forEach((peg, idx) => {
      const isOccupied = Boolean(peg.fixedGear || placed[peg.id]);
      const isFocused = document.activeElement === this.canvas && idx === this.focusedPegIndex;

      if (isFocused) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(peg.x, peg.y, 24, 0, Math.PI * 2);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(peg.x, peg.y, 15, 0, Math.PI * 2);
      ctx.fillStyle = peg.isMotor ? '#082f49' : peg.isTarget ? '#451a03' : '#101d32';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = peg.isMotor ? '#38bdf8' : peg.isTarget ? '#f59e0b' : '#475569';
      ctx.stroke();

      if (!isOccupied) {
        ctx.beginPath();
        ctx.arc(peg.x, peg.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#94a3b8';
        ctx.fill();

        ctx.font = '700 10.5px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = peg.isTarget ? '#fbbf24' : '#7c93b5';
        ctx.textAlign = 'center';
        ctx.fillText(peg.isTarget ? '🎯 放置目标齿轮' : '空轴', peg.x, peg.y + 27);
      }
    });

    // 3. Draw Belt Drives underneath / around pulleys
    for (const link of this.solveResult.meshLinks || []) {
      if (link.kind !== 'belt') continue;
      const pA = pegMap.get(link.from);
      const pB = pegMap.get(link.to);
      if (!pA || !pB) continue;
      const stA = this.solveResult.gearStates[link.from];
      const beltArcPx = (this.gearAngles[link.from] || 0) * Math.max(12, (link.fromRadius || 40) - 2);
      this.drawBelt(pA, link.fromRadius, pB, link.toRadius, stA, beltArcPx);
    }

    // 4. Draw Layer 0 gears first, then Layer 1 (coaxial compound & upper-plane) gears
    const shakeX = this.solveResult.jammed ? Math.sin(this.jamPulse) * 1.8 : 0;

    for (const peg of pegs) {
      const gId = peg.fixedGear || placed[peg.id];
      if (!gId || !GEAR_TYPES[gId]) continue;
      const hasCompound = this.mode === 'sandbox' && Boolean(this.sandbox.compoundGears[peg.id]);
      const pLayer = hasCompound ? 0 : (this.mode === 'sandbox' ? (this.sandbox.gearLayers[peg.id] ?? 0) : 0);
      if (pLayer !== 0) continue;

      const st = this.solveResult.gearStates[peg.id] || null;
      const angle = (this.gearAngles[peg.id] || 0);
      this.drawGearBody(peg.x + shakeX, peg.y, GEAR_TYPES[gId], angle, st, {
        isLayer1: false,
        hasUpperCompound: hasCompound,
        isBeltStart: this.mode === 'sandbox' && this.sandbox.beltStartPegId === peg.id,
      });
    }

    for (const peg of pegs) {
      const gId = peg.fixedGear || placed[peg.id];
      const compId = this.mode === 'sandbox' ? this.sandbox.compoundGears[peg.id] : peg.compoundGear;
      const pLayer = compId ? 0 : (this.mode === 'sandbox' ? (this.sandbox.gearLayers[peg.id] ?? 0) : 0);
      const st = this.solveResult.gearStates[peg.id] || null;
      const angle = (this.gearAngles[peg.id] || 0);

      if (pLayer === 1 && gId && GEAR_TYPES[gId]) {
        this.drawGearBody(peg.x + shakeX, peg.y, GEAR_TYPES[gId], angle, st, {
          isLayer1: true,
          hasUpperCompound: false,
          isBeltStart: this.mode === 'sandbox' && this.sandbox.beltStartPegId === peg.id,
        });
      }

      if (compId && GEAR_TYPES[compId]) {
        const g0 = gId && GEAR_TYPES[gId] ? GEAR_TYPES[gId] : null;
        const g1 = GEAR_TYPES[compId];
        const coversLower = Boolean(g0 && g1.radius >= g0.radius);
        this.drawGearBody(peg.x + shakeX, peg.y, g1, angle, st, {
          isLayer1: true,
          isCoaxialUpper: true,
          translucentWeb: coversLower,
          isBeltStart: false,
        });
        if (coversLower) {
          this.drawCoaxialUnderlaySilhouette(peg.x + shakeX, peg.y, g0, angle);
        }
      }
    }

    // 5. Draw active mesh contact pitch-point glow dots
    for (const link of this.solveResult.meshLinks || []) {
      if (link.kind !== 'mesh') continue;
      const active = Boolean(this.solveResult.gearStates[link.from] && this.solveResult.gearStates[link.to]);
      if (!active && !this.solveResult.jammed) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(link.contactX, link.contactY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = this.solveResult.jammed ? '#f87171' : '#38bdf8';
      ctx.shadowColor = this.solveResult.jammed ? '#ef4444' : '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.restore();
    }

    // 6. Draw upright tooth counts, glowing CW/CCW rotation arrows, and motor/target badges
    for (const peg of pegs) {
      const gId = peg.fixedGear || placed[peg.id];
      const compId = this.mode === 'sandbox' ? this.sandbox.compoundGears[peg.id] : peg.compoundGear;
      const g0 = gId ? GEAR_TYPES[gId] : null;
      const g1 = compId ? GEAR_TYPES[compId] : null;
      if (!g0) continue;

      const maxR = Math.max(g0.radius, g1 ? g1.radius : 0);
      const st = this.solveResult.gearStates[peg.id] || null;

      if (this.showOverlay) {
        if (st && !this.solveResult.jammed) {
          this.drawDirectionArc(peg.x, peg.y, maxR, st.dir, peg.isTarget);
        }
        this.drawGearBadge(peg.x, peg.y, g0, g1, st);
      }

      this.drawRoleLabel(peg, maxR, st);
    }

    // 7. Interactive hover ghost preview (Blueprint empty peg OR Sandbox snap/belt preview)
    this.drawHoverPreview();

    ctx.restore();
  }

  drawBelt(pA, rA, pB, rB, stateA, beltArcPx = 0) {
    const { ctx } = this;
    const tangents = computeBeltTangents(pA, rA - 2, pB, rB - 2);
    if (!tangents) return;

    ctx.save();
    // Outer belt rubber sheath
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tangents.top.x1, tangents.top.y1);
    ctx.lineTo(tangents.top.x2, tangents.top.y2);
    ctx.moveTo(tangents.bottom.x1, tangents.bottom.y1);
    ctx.lineTo(tangents.bottom.x2, tangents.bottom.y2);
    ctx.stroke();

    // Inner glowing belt track (exact rim arc-length synchronization with both pulleys)
    const running = Boolean(stateA && !this.solveResult.jammed);
    ctx.strokeStyle = running ? '#2dd4bf' : '#64748b';
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 7]);

    // In Y-down canvas coords, tangents.bottom (baseAngle - alpha) moves forward (c1->c2) for CW (+angle)
    ctx.lineDashOffset = running ? beltArcPx : 0;
    ctx.beginPath();
    ctx.moveTo(tangents.top.x1, tangents.top.y1);
    ctx.lineTo(tangents.top.x2, tangents.top.y2);
    ctx.stroke();

    ctx.lineDashOffset = running ? -beltArcPx : 0;
    ctx.beginPath();
    ctx.moveTo(tangents.bottom.x1, tangents.bottom.y1);
    ctx.lineTo(tangents.bottom.x2, tangents.bottom.y2);
    ctx.stroke();

    // Pulley groove rings
    ctx.setLineDash([]);
    ctx.strokeStyle = running ? 'rgba(45, 212, 191, 0.72)' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pA.x, pA.y, rA - 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pB.x, pB.y, rB - 2, 0, Math.PI * 2);
    ctx.stroke();

    // Belt tag pill at midpoint
    const midX = (pA.x + pB.x) / 2;
    const midY = (pA.y + pB.y) / 2;
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.strokeStyle = running ? '#2dd4bf' : '#475569';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(midX - 30, midY - 10, 60, 20, 99);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 10px -apple-system, "PingFang SC", sans-serif';
    ctx.fillStyle = running ? '#5eead4' : '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔗 同向皮带', midX, midY);
    ctx.restore();
  }

  drawGearBody(x, y, typeInfo, angle, state, flags = {}) {
    const { ctx } = this;
    const { radius, teeth, color } = typeInfo;
    const addendum = 3.2;
    const dedendum = 5.2;
    const outerR = radius + addendum;
    const rootR = Math.max(10, radius - dedendum);
    const toothAngle = (Math.PI * 2) / teeth;

    ctx.save();
    ctx.translate(x, y);

    if (flags.isBeltStart) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, outerR + 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    ctx.rotate(angle);

    // Subtle elevation shadow for Layer 1 / upper coaxial gear
    if (flags.isLayer1) {
      ctx.shadowColor = 'rgba(2, 6, 23, 0.72)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
    }

    // Involute-style trapezoidal teeth profile
    ctx.beginPath();
    for (let i = 0; i < teeth; i += 1) {
      const a = i * toothAngle;
      const a0 = a + toothAngle * 0.08;
      const a1 = a + toothAngle * 0.24;
      const a2 = a + toothAngle * 0.56;
      const a3 = a + toothAngle * 0.72;
      if (i === 0) ctx.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      else ctx.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
    }
    ctx.closePath();

    // Machined metallic radial gradient
    const grad = ctx.createRadialGradient(-radius * 0.25, -radius * 0.25, 3, 0, 0, outerR);
    grad.addColorStop(0, color);
    grad.addColorStop(0.82, color);
    grad.addColorStop(1, '#0f172a');
    ctx.globalAlpha = flags.translucentWeb ? 0.72 : (flags.hasUpperCompound ? 0.8 : 0.96);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha = 1;

    ctx.lineWidth = flags.isCoaxialUpper ? 2.2 : 1.8;
    ctx.strokeStyle = flags.isCoaxialUpper ? '#e0f2fe' : '#070d18';
    ctx.stroke();

    // Pitch circle engineering reference dashed ring
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner rim
    const webR = rootR - 4;
    if (webR > 13) {
      ctx.beginPath();
      ctx.arc(0, 0, webR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(7, 13, 24, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Spoke cutouts
      const numSpokes = teeth >= 18 ? 5 : (teeth >= 12 ? 4 : 3);
      const holeDist = webR * 0.58;
      const holeR = Math.max(3.5, webR * 0.22);
      ctx.fillStyle = '#091120';
      for (let s = 0; s < numSpokes; s += 1) {
        const sa = (s * Math.PI * 2) / numSpokes;
        ctx.beginPath();
        ctx.arc(Math.cos(sa) * holeDist, Math.sin(sa) * holeDist, holeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Center hub + index mark (makes rotation super easy to track visually)
    const hubR = flags.isCoaxialUpper ? 8.5 : 9.5;
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    ctx.fillStyle = flags.isCoaxialUpper ? '#fef08a' : '#dbeafe';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Bright keyway tick pointing radially so kids see each exact revolution!
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(rootR - 1, 0);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = state && !this.solveResult.jammed ? '#0284c7' : '#0f172a';
    ctx.fill();

    ctx.restore();
  }

  drawCoaxialUnderlaySilhouette(x, y, lowerGear, angle) {
    const { ctx } = this;
    const { radius, teeth, color } = lowerGear;
    const outerR = radius + 3.0;
    const rootR = Math.max(9, radius - 5.0);
    const toothAngle = (Math.PI * 2) / teeth;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    ctx.beginPath();
    for (let i = 0; i < teeth; i += 1) {
      const a = i * toothAngle;
      const a0 = a + toothAngle * 0.08;
      const a1 = a + toothAngle * 0.24;
      const a2 = a + toothAngle * 0.56;
      const a3 = a + toothAngle * 0.72;
      if (i === 0) ctx.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      else ctx.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
    }
    ctx.closePath();

    ctx.fillStyle = 'rgba(244, 114, 182, 0.24)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 2]);
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.stroke();

    ctx.restore();
  }

  drawDirectionArc(x, y, radius, dir, isTarget) {
    const { ctx } = this;
    const arcR = radius + 10;
    const stroke = isTarget ? '#34d399' : (dir === 1 ? '#38bdf8' : '#fb923c');

    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = 2.2;
    ctx.shadowColor = stroke;
    ctx.shadowBlur = 7;

    // Two crisp symmetric curved rotation arrows around the rim
    for (const base of [-Math.PI * 0.72, Math.PI * 0.28]) {
      const span = Math.PI * 0.44;
      const start = base;
      const end = base + span;

      ctx.beginPath();
      ctx.arc(x, y, arcR, start, end, false);
      ctx.stroke();

      // Arrowhead at end for CW (dir === 1), at start for CCW (dir === -1)
      const tipAngle = dir === 1 ? end : start;
      const tangentAngle = tipAngle + (dir === 1 ? Math.PI / 2 : -Math.PI / 2);
      const tx = x + Math.cos(tipAngle) * arcR;
      const ty = y + Math.sin(tipAngle) * arcR;
      const headLen = 6.5;

      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(
        tx - Math.cos(tangentAngle - 0.5) * headLen,
        ty - Math.sin(tangentAngle - 0.5) * headLen,
      );
      ctx.lineTo(
        tx - Math.cos(tangentAngle + 0.5) * headLen,
        ty - Math.sin(tangentAngle + 0.5) * headLen,
      );
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  drawGearBadge(x, y, g0, g1, state) {
    const { ctx } = this;
    const text = g1 ? `Z${g0.teeth}/${g1.teeth}` : `Z=${g0.teeth}`;
    const pillW = g1 ? 52 : 38;
    const pillH = 16;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 13, 24, 0.88)';
    ctx.strokeStyle = g1 ? '#fbbf24' : 'rgba(148, 184, 232, 0.5)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(x - pillW / 2, y - pillH / 2, pillW, pillH, 99);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = g1 ? '#fde68a' : '#eaf2ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);

    // Compact live RPM readout under spinning gears
    if (state && !this.solveResult.jammed) {
      const maxR = Math.max(g0.radius, g1 ? g1.radius : 0);
      const rpmLabel = `${fmtNum(state.rpm, 0)} RPM ${state.dir === 1 ? '↻' : '⟲'}`;
      const rw = 64;
      const ry = Math.min(LOGICAL_H - 14, y + maxR + 14);
      ctx.fillStyle = 'rgba(7, 13, 24, 0.86)';
      ctx.strokeStyle = state.dir === 1 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 146, 60, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x - rw / 2, ry - 8, rw, 16, 99);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 9.5px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillStyle = state.dir === 1 ? '#7dd3fc' : '#fdba74';
      ctx.fillText(rpmLabel, x, ry + 0.5);
    }
    ctx.restore();
  }

  drawRoleLabel(peg, maxR, state) {
    const { ctx } = this;
    const labelY = Math.max(15, peg.y - maxR - 14);

    if (peg.isMotor) {
      ctx.save();
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.fillText(`⚡ 动力马达 ${peg.motorDir === -1 ? '⟲' : '↻'}`, peg.x, labelY);
      ctx.restore();
    } else if (peg.isTarget) {
      const reqDir = peg.targetReq?.dir === 1
        ? '↻ 顺'
        : (peg.targetReq?.dir === -1 ? '⟲ 逆' : '');
      const reqSpd = peg.targetReq?.minSpeed
        ? ` ≥${peg.targetReq.minSpeed}×`
        : (peg.targetReq?.maxSpeed ? ` ≤${peg.targetReq.maxSpeed}×` : '');
      const dirOk = !peg.targetReq?.dir || (state && state.dir === peg.targetReq.dir);
      const minOk = !peg.targetReq?.minSpeed || (state && state.speed >= peg.targetReq.minSpeed - 0.001);
      const maxOk = !peg.targetReq?.maxSpeed || (state && state.speed <= peg.targetReq.maxSpeed + 0.001);
      const isOk = Boolean(state && !this.solveResult.jammed && dirOk && minOk && maxOk);

      ctx.save();
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = isOk ? '#34d399' : '#fbbf24';
      ctx.textAlign = 'center';
      ctx.fillText(`🎯 目标 ${reqDir}${reqSpd}`, peg.x, labelY);
      ctx.restore();
    } else if (this.mode === 'sandbox' && peg.isOutput) {
      ctx.save();
      ctx.font = '800 11px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = '#34d399';
      ctx.textAlign = 'center';
      ctx.fillText(`🎯 ${peg.label || '输出轴'}`, peg.x, labelY);
      ctx.restore();
    }
  }

  drawHoverPreview() {
    if (!this.hoverPos || this.dragState?.moved) return;
    const { ctx } = this;
    const { x, y } = this.hoverPos;

    if (this.mode === 'level') {
      if (!this.selectedTrayGear) return;
      const lvl = LEVELS[this.currentLevelIndex];
      const gear = GEAR_TYPES[this.selectedTrayGear];
      for (const peg of lvl.pegs) {
        if (peg.fixedGear || this.placedGears[peg.id]) continue;
        if (Math.hypot(peg.x - x, peg.y - y) <= 30) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(peg.x, peg.y, gear.radius, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          break;
        }
      }
      return;
    }

    // Sandbox hover preview
    if (this.sandbox.tool === 'belt' && this.sandbox.beltStartPegId) {
      const startPeg = this.sandbox.pegs.find((p) => p.id === this.sandbox.beltStartPegId);
      if (startPeg) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(startPeg.x, startPeg.y);
        ctx.lineTo(x, y);
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    if (this.sandbox.tool === 'compound') {
      const hit = this.hitTestSandboxPeg(x, y);
      if (hit) {
        const g = GEAR_TYPES[this.sandbox.selectedGear];
        ctx.save();
        ctx.beginPath();
        ctx.arc(hit.x, hit.y, g.radius, 0, Math.PI * 2);
        ctx.strokeStyle = '#fbbf24';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    if (this.sandbox.tool === 'place' && !this.hitTestSandboxPeg(x, y)) {
      const g = GEAR_TYPES[this.sandbox.selectedGear];
      const snap = this.computeSandboxSnap(x, y, this.sandbox.selectedGear);
      ctx.save();
      ctx.beginPath();
      ctx.arc(snap.x, snap.y, g.radius, 0, Math.PI * 2);
      ctx.strokeStyle = snap.valid ? (snap.snapped ? '#34d399' : '#38bdf8') : '#f87171';
      ctx.fillStyle = snap.valid
        ? (snap.snapped ? 'rgba(52, 211, 153, 0.16)' : 'rgba(56, 189, 248, 0.12)')
        : 'rgba(248, 113, 113, 0.18)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 10px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = snap.valid ? '#e0f2fe' : '#fecaca';
      ctx.textAlign = 'center';
      const hint = !snap.valid
        ? '⚠️ 重叠'
        : (snap.snapped ? `✓ 磁吸咬合${snap.layer === 1 ? '(上层)' : ''}` : `Z=${g.teeth}`);
      ctx.fillText(hint, snap.x, snap.y + 4);
      ctx.restore();
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GearLabGame();
});
