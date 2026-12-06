// 杠杆与滑轮实验室 (lever-pulley-lab) - Pro 虚拟力学实验台（杠杆 / 三类杠杆工坊 / 滑轮树屋与效率）
import {
  BEAM_MIN_POS,
  BEAM_MAX_POS,
  LEVER_NOTCH_CM,
  LEVER_TYPE_INFO,
  LEVER_CLASS_GROUPS,
  LEVER_CLASS_TOOLS,
  REAL_PULLEY_DEFAULTS,
  PULLEY_CONFIGS,
  evaluateLever,
  evaluatePulley,
  evaluateLeverTool,
  computeLeverForceCurve,
  computePulleyComparisonCurve,
  computeLeverWorkMetrics,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS } from './levels.js';
import { sound } from './audio.js';
import {
  drawPrecisionSpringDynamometer,
  drawLeverToolStage,
} from './lever-tools-renderer.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:lever-pulley-lab';
const W = 660;
const H = 400;

// 杠杆木杆画布几何常量
const BEAM_LEFT_X = 80;
const BEAM_STEP = 50; // 10 格共 500px (80..580)
const FULCRUM_Y = 206;
const TABLE_Y = 330;

// 滑轮树屋画布几何常量
const PULLEY_BEAM_Y = 58;
const GROUND_BASKET_Y = 322;
const TOP_BASKET_Y = 186;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function fmtNum(n, digits = 1) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-4) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(digits);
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

function cloneWeights(weights) {
  return (weights || []).map((w) => ({ ...w }));
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

class LeverPulleyLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.sandboxActive = false;
    this.workshopActive = false;
    this.sandboxSubMode = 'lever'; // 'lever' | 'pulley'
    this.levelIdx = 0;

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showOverlay = true;
    this.selectedTrayMass = 4;
    this.selectedPeg = 8;
    this.nextWeightSeq = 1;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 实时实验状态
    this.lab = {
      mode: 'lever', // 'lever' | 'pulley' | 'leverTool'
      fulcrumPos: 5,
      weights: [],
      pulleyType: 'fixed',
      loadN: 12,
      liftHeightM: 0,
      targetLiftM: 2,
      maxScaleN: 10,
      animal: 'panda',
      selectedChoice: '',
      realPhysics: false,
      movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
      frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
    };

    // 三类杠杆工坊状态
    const defaultTool = LEVER_CLASS_TOOLS[0];
    this.toolState = {
      toolId: defaultTool.id,
      loadN: defaultTool.defaultLoadN,
      effortArmCm: defaultTool.effortArmCm,
      loadArmCm: defaultTool.loadArmCm,
      squeezeFrac: 0,
      autoTarget: null,
      poeRevealed: false,
    };

    // 动画、定格对照与拖拽状态
    this.currentTiltDeg = 0;
    this.wasBalanced = false;
    this.ropeOffset = 0;
    this.wheelAngle = 0;
    this.lastLiftM = 0;
    this.autoHoistTarget = null;
    this.overloadShake = 0;
    this.confetti = [];
    this.hoverPeg = null;
    this.hoverWeightId = null;
    this.hoverFulcrum = false;
    this.dragging = null;
    this.hitWeights = [];
    this.scaleHandleRect = null;
    this.lastRopeSegments = [];
    this.lastToolGeom = null;
    this.ghostSnapshot = null;

    this.time = 0;
    this.lastFrame = 0;
    this.lastHoistSfx = 0;
    this.rafId = null;

    this.bindDOM();
    this.initProLabKit();
    this.renderLeverAtlas();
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
    return LEVELS[this.levelIdx] || LEVELS[0];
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
    this.elCanvasHint = document.getElementById('canvas-hint-chip');

    this.elOverlayToggle = document.getElementById('overlay-toggle-btn');
    this.elPillPrimary = document.getElementById('pill-primary');
    this.elPillSecondary = document.getElementById('pill-secondary');
    this.elPillTertiary = document.getElementById('pill-tertiary');

    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');

    this.elPanelTitle = document.getElementById('panel-title');
    this.elShortcutTip = document.getElementById('shortcut-tip');

    // OLED 遥测读数
    this.elTeleMa = document.getElementById('tele-ma');
    this.elTeleWTotal = document.getElementById('tele-w-total');
    this.elTeleWUseful = document.getElementById('tele-w-useful');
    this.elTeleEff = document.getElementById('tele-eff');

    // 杠杆控件
    this.elLeverControls = document.getElementById('lever-controls');
    this.elCtrlFulcrum = document.getElementById('ctrl-fulcrum');
    this.elFulcrumVal = document.getElementById('fulcrum-value');
    this.elFulcrumSlider = document.getElementById('fulcrum-slider');
    this.elFulcrumDec = document.getElementById('fulcrum-dec');
    this.elFulcrumInc = document.getElementById('fulcrum-inc');

    this.elCtrlTray = document.getElementById('ctrl-tray');
    this.elWeightCountBadge = document.getElementById('weight-count-badge');
    this.elTrayButtons = document.getElementById('tray-buttons');
    this.elSelectedPegLabel = document.getElementById('selected-peg-label');
    this.elHangSelectedBtn = document.getElementById('hang-selected-btn');
    this.elUndoWeightBtn = document.getElementById('undo-weight-btn');
    this.elClearWeightsBtn = document.getElementById('clear-weights-btn');

    // 滑轮控件与真实物理开关
    this.elPulleyControls = document.getElementById('pulley-controls');
    this.elPulleySegmentsBadge = document.getElementById('pulley-segments-badge');
    this.elPulleyList = document.getElementById('pulley-list');

    this.elRealPhysicsBadge = document.getElementById('real-physics-badge');
    this.elPhysicsIdealBtn = document.getElementById('physics-ideal-btn');
    this.elPhysicsRealBtn = document.getElementById('physics-real-btn');
    this.elRealPhysicsParams = document.getElementById('real-physics-params');
    this.elPulleyWeightSlider = document.getElementById('pulley-weight-slider');
    this.elPulleyWeightVal = document.getElementById('pulley-weight-val');
    this.elFrictionCoeffSlider = document.getElementById('friction-coeff-slider');
    this.elFrictionCoeffVal = document.getElementById('friction-coeff-val');
    this.elRealPhysicsNote = document.getElementById('real-physics-note');

    this.elCtrlSandboxLoad = document.getElementById('ctrl-sandbox-load');
    this.elLoadVal = document.getElementById('load-value');
    this.elLoadSlider = document.getElementById('load-slider');
    this.elLoadDec = document.getElementById('load-dec');
    this.elLoadInc = document.getElementById('load-inc');
    this.elAnimalPresets = document.getElementById('animal-presets');

    this.elHoistVal = document.getElementById('hoist-value');
    this.elHoistSlider = document.getElementById('hoist-slider');
    this.elHoistDown = document.getElementById('hoist-down');
    this.elHoistUp = document.getElementById('hoist-up');
    this.elHoistFullBtn = document.getElementById('hoist-full-btn');
    this.elHoistResetBtn = document.getElementById('hoist-reset-btn');
    this.elScaleStatus = document.getElementById('scale-status');

    // 三类杠杆工坊控件
    this.elToolControls = document.getElementById('tool-controls');
    this.elToolClassBadge = document.getElementById('tool-class-badge');
    this.elToolQuickGrid = document.getElementById('tool-quick-grid');
    this.elToolSqueezeSlider = document.getElementById('tool-squeeze-slider');
    this.elToolSqueezeVal = document.getElementById('tool-squeeze-val');
    this.elToolResetPoseBtn = document.getElementById('tool-reset-pose-btn');
    this.elToolAnimateBtn = document.getElementById('tool-animate-btn');
    this.elToolLoadSlider = document.getElementById('tool-load-slider');
    this.elToolLoadVal = document.getElementById('tool-load-val');
    this.elToolLoadDec = document.getElementById('tool-load-dec');
    this.elToolLoadInc = document.getElementById('tool-load-inc');
    this.elToolArmSlider = document.getElementById('tool-arm-slider');
    this.elToolArmVal = document.getElementById('tool-arm-val');
    this.elToolArmDec = document.getElementById('tool-arm-dec');
    this.elToolArmInc = document.getElementById('tool-arm-inc');
    this.elToolMechanicsSummary = document.getElementById('tool-mechanics-summary');

    // 选择题与通用操作
    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elCardToggleBtn = document.getElementById('card-toggle-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
    this.elNextBtn = document.getElementById('next-btn');

    // Tab 2: 功与效率条 + 曲线 + 记录本
    this.elWorkEqBadge = document.getElementById('work-eq-badge');
    this.elLabelExtra = document.getElementById('label-extra');
    this.elValUseful = document.getElementById('val-useful');
    this.elValExtra = document.getElementById('val-extra');
    this.elValTotal = document.getElementById('val-total');
    this.elBarUseful = document.getElementById('bar-useful');
    this.elBarExtra = document.getElementById('bar-extra');
    this.elBarTotal = document.getElementById('bar-total');
    this.elGaugeMaVal = document.getElementById('gauge-ma-val');
    this.elGaugeMaFill = document.getElementById('gauge-ma-fill');
    this.elGaugeMaNote = document.getElementById('gauge-ma-note');
    this.elGaugeEffVal = document.getElementById('gauge-eff-val');
    this.elGaugeEffFill = document.getElementById('gauge-eff-fill');
    this.elGaugeEffNote = document.getElementById('gauge-eff-note');

    this.elLeverChartWrap = document.getElementById('lever-chart-wrap');
    this.elLeverChartMount = document.getElementById('lever-chart-mount');
    this.elPulleyChartWrap = document.getElementById('pulley-chart-wrap');
    this.elPulleyChartMount = document.getElementById('pulley-chart-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');

    // Tab 3: 三类杠杆图鉴
    this.elLaunchWorkshopBtn = document.getElementById('launch-workshop-btn');
    this.elLeverAtlasList = document.getElementById('lever-atlas-list');

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  initProLabKit() {
    // 1. 洁净精密力学工作台主题与右侧三标签栏
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'PHY-09',
      discipline: '简单机械与功',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 机械操控',
          data: '📊 力臂与机械效率',
          guide: '📖 三类杠杆图鉴',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updateCharts();
          }
        },
      },
    });

    // 2. 仿真时间控制、定格对照与力臂/测力探针开关
    this.timeController = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 0.05,
      allowSnapshot: true,
      snapshotLabel: '定格对照',
      allowProbeToggle: true,
      probeLabel: '力臂/测力探针',
      keyboardShortcuts: false,
      onStep: (stepDt) => {
        this.stepSimulation(stepDt);
        this.renderCanvas();
        this.probe?.refresh();
      },
      onSnapshot: (active) => {
        sound.playClick();
        if (active) {
          this.captureGhostSnapshot();
        } else {
          this.clearGhostSnapshot();
        }
        this.renderCanvas();
      },
      onProbeToggle: (active) => {
        sound.playClick();
        this.probe?.setEnabled(active);
        this.updateCanvasHint();
        this.renderCanvas();
      },
    });

    // 3. 非阻塞 POE 先猜一猜预测条
    this.predictGate = createPredictGate(this.elPredictMount, {
      onLock: () => {
        sound.playClick();
      },
    });

    // 4. 画布可拖动力臂/力矩/绳张力探针
    this.probe = createCanvasProbe(this.canvas, {
      label: '力臂/测力探针',
      style: 'crosshair',
      enabled: false,
      defaultPos: { nx: 0.66, ny: 0.52 },
      onSample: (nx, ny) => this.sampleProbe(nx, ny),
    });

    // 5. 实时科学曲线图：杠杆反比例双曲线 & 滑轮绳段对比图
    this.leverChart = createLiveChart(this.elLeverChartMount, {
      title: '动力臂 L₁ vs 平衡所需动力 F₁',
      xLabel: '动力臂 L₁',
      yLabel: '平衡动力 F₁',
      xUnit: '格/cm',
      yUnit: 'N',
      type: 'line',
      height: 178,
      series: [
        { id: 'curve', label: '平衡反比例曲线', color: '#1d4ed8' },
        { id: 'current', label: '当前工作点', color: '#15803d' },
      ],
    });

    this.pulleyChart = createLiveChart(this.elPulleyChartMount, {
      title: '承重绳段数 n vs 拉力 F & 拉绳距离 s',
      xLabel: '承重绳段数 n',
      yLabel: '拉力 F / 距离 s',
      xUnit: '股',
      yUnit: '',
      type: 'line',
      height: 178,
      xRange: [1, 4],
      series: [
        { id: 'force', label: '实测拉力 F (N)', color: '#15803d' },
        { id: 'dist', label: '拉绳距离 s (m)', color: '#7c3aed' },
        { id: 'ideal', label: '理想拉力 F₀ (N)', color: '#d97706', dashed: true },
      ],
    });

    // 6. 机械实验数据记录本（支持 A/B 对比定格与实验报告导出）
    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '📋 机械实验数据记录本',
      labTitle: '杠杆与滑轮实验室 (PHY-09)',
      columns: [
        { key: 'machine', label: '机械类型' },
        { key: 'param', label: '动力臂/绳段n' },
        { key: 'load', label: '阻力/重物', unit: 'N' },
        { key: 'effort', label: '实测拉力 F', unit: 'N' },
        { key: 'maEff', label: 'MA / 效率η' },
      ],
      onRecord: () => this.recordCurrentTrial(),
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    // 按要求定制记录按钮文案
    const recordBtn = this.notebook?.element?.querySelector('.lk-nb-btn.primary');
    if (recordBtn) {
      recordBtn.textContent = '＋ 记录本组机械数据';
    }
  }

  captureGhostSnapshot() {
    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      this.ghostSnapshot = {
        mode: 'lever',
        fulcrumPos: this.lab.fulcrumPos,
        tiltAngleDeg: this.currentTiltDeg,
        leftTorque: ev.leftTorque,
        rightTorque: ev.rightTorque,
        ma: ev.mechanicalAdvantage,
      };
      this.leverChart?.pinGhost('curve', `Run A (τ阻=${fmtNum(ev.leftTorque)})`);
    } else if (this.lab.mode === 'pulley') {
      const ev = evaluatePulley(this.lab);
      this.ghostSnapshot = {
        mode: 'pulley',
        pulleyType: this.lab.pulleyType,
        name: ev.shortName,
        liftHeightM: this.lab.liftHeightM,
        pullForceN: ev.pullForceN,
        idealPullForceN: ev.idealPullForceN,
        efficiencyPct: ev.efficiencyPct,
      };
      const tag = this.lab.realPhysics ? '真实' : '理想';
      this.pulleyChart?.pinGhost('force', `Run A (G=${fmtNum(ev.loadN)}N · ${tag})`);
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      this.ghostSnapshot = {
        mode: 'leverTool',
        toolId: ev.toolId,
        effortArmCm: ev.effortArmCm,
        effortForceN: ev.effortForceN,
        ma: ev.mechanicalAdvantage,
      };
      this.leverChart?.pinGhost('curve', `Run A (${ev.name} F₂=${fmtNum(ev.loadN)}N)`);
    }
  }

  clearGhostSnapshot() {
    this.ghostSnapshot = null;
    this.leverChart?.clearGhost();
    this.pulleyChart?.clearGhost();
  }

  recordCurrentTrial() {
    sound.playClick();
    let row = null;
    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      const typeName = LEVER_TYPE_INFO[ev.leverType]?.name || '杠杆';
      const rightForce = ev.rightMassN > 0
        ? ev.rightMassN
        : (ev.effortArm > 0 ? ev.leftTorque / ev.effortArm : 0);
      row = {
        machine: typeName,
        param: `L₁=${fmtNum(ev.effortArm)}格 / L₂=${fmtNum(ev.loadArm)}格`,
        load: fmtNum(ev.leftMassN, 1),
        effort: fmtNum(rightForce, 2),
        maEff: `MA ${fmtNum(ev.mechanicalAdvantage, 2)}× · 100%`,
      };
    } else if (this.lab.mode === 'pulley') {
      const ev = evaluatePulley(this.lab);
      const tag = ev.realPhysics ? `${ev.shortName}(真实)` : `${ev.shortName}(理想)`;
      row = {
        machine: tag,
        param: `n=${ev.ropeSegments}股 · s=${fmtNum(ev.pullDistanceM)}m`,
        load: fmtNum(ev.loadN, 1),
        effort: fmtNum(ev.pullForceN, 2),
        maEff: `MA ${fmtNum(ev.actualMA, 2)}× · η ${fmtNum(ev.efficiencyPct, 1)}%`,
      };
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      row = {
        machine: `${ev.name}(${ev.leverClass}类)`,
        param: `L₁=${fmtNum(ev.effortArmCm, 0)}cm / L₂=${fmtNum(ev.loadArmCm, 0)}cm`,
        load: fmtNum(ev.loadN, 1),
        effort: fmtNum(ev.effortForceN, 2),
        maEff: `MA ${fmtNum(ev.mechanicalAdvantage, 2)}× · 100%`,
      };
    }

    const nextCount = (this.notebook?.getRows()?.length || 0) + 1;
    this.workbench?.setDataBadge(nextCount);
    return row;
  }

  buildNotebookSummary(rows) {
    if (!rows || rows.length === 0) {
      return '暂未记录机械实验数据，请调节杠杆支点/钩码或滑轮组合后点击「＋ 记录本组机械数据」。';
    }
    const hasRealPulley = rows.some((r) => String(r.machine).includes('真实'));
    const hasLever = rows.some((r) => String(r.param).includes('L₁'));
    const parts = [`共采集 ${rows.length} 组简单机械实测数据。`];
    if (hasLever) {
      parts.push('杠杆实验验证了平衡条件 F₁·L₁ = F₂·L₂：动力臂越长越省力，但手部行程同步放大。');
    }
    if (hasRealPulley) {
      parts.push('真实滑轮实验表明：计入动滑轮自重与绳轴摩擦后，拉力略高于理想值且机械效率 η < 100%，增大吊篮物重可提高机械效率！');
    } else {
      parts.push('滑轮实验遵循省力必费距离（理想功守恒 F·s = G·h），任何机械都不能省功。');
    }
    return parts.join(' ');
  }

  sampleProbe(nx, ny) {
    const x = nx * W;
    const y = ny * H;

    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      const fx = this.getFulcrumX();
      const rad = (this.currentTiltDeg * Math.PI) / 180;
      const dx = x - fx;
      const dy = y - FULCRUM_Y;
      // 投影到旋转木杆坐标系
      const alongPx = dx * Math.cos(rad) + dy * Math.sin(rad);
      const notchOffset = clamp(alongPx / BEAM_STEP, -this.lab.fulcrumPos, BEAM_MAX_POS - this.lab.fulcrumPos);
      const armNotches = Math.abs(notchOffset);
      const armCm = armNotches * LEVER_NOTCH_CM;
      const armM = armCm / 100;
      const sideLabel = Math.abs(notchOffset) < 0.15 ? '支点处' : (notchOffset < 0 ? '左侧' : '右侧');

      // 检查是否靠近某个已挂钩码
      const nearestNotch = clamp(Math.round(this.lab.fulcrumPos + notchOffset), BEAM_MIN_POS, BEAM_MAX_POS);
      const stack = this.lab.weights.filter((w) => w.pos === nearestNotch);
      if (stack.length > 0 && Math.abs((this.lab.fulcrumPos + notchOffset) - nearestNotch) < 0.42) {
        const mass = stack.reduce((s, item) => s + item.massN, 0);
        const exactArm = Math.abs(nearestNotch - this.lab.fulcrumPos);
        const torqueNm = mass * ((exactArm * LEVER_NOTCH_CM) / 100);
        return {
          valueText: `L=${fmtNum(exactArm, 1)}格 (${fmtNum(exactArm * LEVER_NOTCH_CM, 0)}cm)`,
          subText: `力 ${fmtNum(mass)}N · τ=${fmtNum(torqueNm, 2)} N·m · MA ${fmtNum(ev.mechanicalAdvantage, 2)}×`,
          accent: nearestNotch < this.lab.fulcrumPos ? '#fb923c' : '#38bdf8',
        };
      }

      const oppositeTorque = notchOffset >= 0 ? ev.leftTorque : ev.rightTorque;
      const reqForce = armNotches >= 0.2 && oppositeTorque > 0 ? oppositeTorque / armNotches : 0;
      const localMA = ev.loadArm > 0 ? armNotches / ev.loadArm : 1;
      const localTorqueNm = reqForce * armM;
      return {
        valueText: `L=${fmtNum(armNotches, 1)}格 (${fmtNum(armCm, 0)}cm)`,
        subText: reqForce > 0
          ? `${sideLabel}平衡需力 ${fmtNum(reqForce, 1)}N · τ=${fmtNum(localTorqueNm, 2)}N·m · MA ${fmtNum(localMA, 2)}×`
          : `${sideLabel} · 当前臂长 ${fmtNum(armCm, 0)}cm`,
        accent: '#38bdf8',
      };
    }

    if (this.lab.mode === 'pulley') {
      const ev = evaluatePulley(this.lab);
      // 1. 检测是否靠近某股承重绳或自由端拉绳
      let bestSeg = null;
      let bestDist = 24;
      for (const seg of this.lastRopeSegments) {
        const d = distToSegment(x, y, seg.x1, seg.y1, seg.x2, seg.y2);
        if (d < bestDist) {
          bestDist = d;
          bestSeg = seg;
        }
      }
      if (bestSeg) {
        const segTitle = bestSeg.isFreeEnd
          ? '自由拉绳端'
          : `第 ${bestSeg.segNum} 股承重绳`;
        const tension = bestSeg.isFreeEnd
          ? ev.pullForceN
          : (ev.realPhysics ? (ev.loadN + ev.movableWeightN) / ev.ropeSegments : ev.pullForceN);
        return {
          valueText: `绳张力 T = ${fmtNum(tension, 2)} N`,
          subText: `${segTitle} · MA ${fmtNum(ev.actualMA, 2)}× · η ${fmtNum(ev.efficiencyPct, 1)}%`,
          accent: '#38bdf8',
        };
      }

      // 2. 检测是否靠近弹簧测力计
      if (
        this.scaleHandleRect
        && x >= this.scaleHandleRect.x - 14
        && x <= this.scaleHandleRect.x + this.scaleHandleRect.w + 14
        && y >= this.scaleHandleRect.y - 14
        && y <= this.scaleHandleRect.y + this.scaleHandleRect.h + 14
      ) {
        return {
          valueText: `测力计 F = ${fmtNum(ev.pullForceN, 2)} N`,
          subText: `拉绳 s=${fmtNum(ev.pullDistanceM)}m · W总=${fmtNum(ev.totalWorkJ)}J · η=${fmtNum(ev.efficiencyPct, 1)}%`,
          accent: '#4ade80',
        };
      }

      // 3. 检测是否靠近动物吊篮
      const liftFrac = clamp(this.lab.liftHeightM / Math.max(0.1, this.lab.targetLiftM), 0, 1);
      const basketY = GROUND_BASKET_Y - liftFrac * (GROUND_BASKET_Y - TOP_BASKET_Y);
      if (Math.hypot(x - 250, y - basketY) < 46) {
        return {
          valueText: `物重 G = ${fmtNum(ev.loadN)} N`,
          subText: `高度 h=${ev.liftHeightM.toFixed(1)}m · W有用=${fmtNum(ev.usefulWorkJ)}J`,
          accent: '#fb923c',
        };
      }

      return {
        valueText: `拉力 F=${fmtNum(ev.pullForceN, 2)}N · n=${ev.ropeSegments}股`,
        subText: `MA ${fmtNum(ev.actualMA, 2)}× · 额外功 ${fmtNum(ev.extraWorkJ)}J · η ${fmtNum(ev.efficiencyPct, 1)}%`,
        accent: '#fbbf24',
      };
    }

    // 三类杠杆工坊模式
    const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
    const geom = this.lastToolGeom;
    if (!geom) {
      return {
        valueText: `MA = ${fmtNum(ev.mechanicalAdvantage, 2)}×`,
        subText: `动力 F₁=${fmtNum(ev.effortForceN)}N · 阻力 F₂=${fmtNum(ev.loadN)}N`,
        accent: '#38bdf8',
      };
    }
    const distPx = Math.hypot(x - geom.fulcrum.x, y - geom.fulcrum.y);
    const distCm = distPx / Math.max(0.5, geom.pxPerCm);
    const distM = distCm / 100;
    const reqForceAtSpot = distCm >= 1 ? (ev.loadN * ev.loadArmCm) / distCm : ev.loadN;
    const torqueNm = reqForceAtSpot * distM;
    return {
      valueText: `距支点 L = ${fmtNum(distCm, 1)} cm`,
      subText: `此处平衡需力 ${fmtNum(reqForceAtSpot, 1)}N · τ=${fmtNum(torqueNm, 2)}N·m · MA ${fmtNum(ev.mechanicalAdvantage, 2)}×`,
      accent: '#22d3ee',
    };
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      let text = this.currentLevel().question;
      if (this.workshopActive) {
        const tool = LEVER_CLASS_TOOLS.find((t) => t.id === this.toolState.toolId) || LEVER_CLASS_TOOLS[0];
        text = `${tool.name}，${tool.className}。${tool.explanation}`;
      } else if (this.sandboxActive) {
        text = SANDBOX_MODE.description;
      }
      sound.speak(null, text);
    });

    this.elOverlayToggle.addEventListener('click', () => {
      sound.playClick();
      this.showOverlay = !this.showOverlay;
      this.elOverlayToggle.classList.toggle('active', this.showOverlay);
      this.elOverlayToggle.setAttribute('aria-pressed', String(this.showOverlay));
      this.elOverlayToggle.textContent = this.showOverlay
        ? '📐 力矩与公式标注：开'
        : '📐 力矩与公式标注：关';
      this.renderCanvas();
    });

    // 支点控制
    this.elFulcrumSlider.addEventListener('input', () => {
      this.setFulcrum(Number(this.elFulcrumSlider.value));
    });
    this.elFulcrumDec.addEventListener('click', () => {
      this.setFulcrum(this.lab.fulcrumPos - 1);
    });
    this.elFulcrumInc.addEventListener('click', () => {
      this.setFulcrum(this.lab.fulcrumPos + 1);
    });

    // 砝码盘与刻度快捷按钮
    this.elTrayButtons.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mass]');
      if (!btn) return;
      sound.playClick();
      this.selectedTrayMass = Number(btn.dataset.mass);
      this.renderTrayButtons();
    });

    this.elHangSelectedBtn.addEventListener('click', () => {
      this.hangWeightAt(this.selectedPeg, this.selectedTrayMass);
    });
    this.elUndoWeightBtn.addEventListener('click', () => {
      this.removeLastUserWeight();
    });
    this.elClearWeightsBtn.addEventListener('click', () => {
      this.clearUserWeights();
    });

    // 滑轮选择
    this.elPulleyList.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pulley]');
      if (!card) return;
      this.setPulleyType(card.dataset.pulley);
    });

    // 特色功能②：真实物理模式切换与参数滑块
    this.elPhysicsIdealBtn.addEventListener('click', () => {
      this.setRealPhysics(false);
    });
    this.elPhysicsRealBtn.addEventListener('click', () => {
      this.setRealPhysics(true);
    });
    this.elPulleyWeightSlider.addEventListener('input', () => {
      this.lab.movablePulleyWeightN = Number(this.elPulleyWeightSlider.value);
      this.onPulleyParamsChanged();
    });
    this.elFrictionCoeffSlider.addEventListener('input', () => {
      this.lab.frictionCoeff = Number(this.elFrictionCoeffSlider.value);
      this.onPulleyParamsChanged();
    });

    // 沙盒重物控制
    this.elLoadSlider.addEventListener('input', () => {
      this.setSandboxLoad(Number(this.elLoadSlider.value));
    });
    this.elLoadDec.addEventListener('click', () => {
      sound.playClick();
      this.setSandboxLoad(this.lab.loadN - 2);
    });
    this.elLoadInc.addEventListener('click', () => {
      sound.playClick();
      this.setSandboxLoad(this.lab.loadN + 2);
    });
    this.elAnimalPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-animal]');
      if (!btn) return;
      sound.playClick();
      this.lab.animal = btn.dataset.animal;
      this.setSandboxLoad(Number(btn.dataset.load));
    });

    // 弹簧测力计起吊控制
    this.elHoistSlider.addEventListener('input', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(Number(this.elHoistSlider.value), true);
    });
    this.elHoistDown.addEventListener('click', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(this.lab.liftHeightM - 0.5, true);
    });
    this.elHoistUp.addEventListener('click', () => {
      this.autoHoistTarget = null;
      this.setLiftHeight(this.lab.liftHeightM + 0.5, true);
    });
    this.elHoistFullBtn.addEventListener('click', () => {
      this.triggerAutoHoist(this.lab.targetLiftM);
    });
    this.elHoistResetBtn.addEventListener('click', () => {
      this.autoHoistTarget = null;
      sound.playClick();
      this.setLiftHeight(0, false);
    });

    // 特色功能①：三类杠杆工坊控件
    this.elToolQuickGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tool-id]');
      if (!btn) return;
      sound.playClick();
      this.loadWorkshop(btn.dataset.toolId);
    });

    this.elToolSqueezeSlider.addEventListener('input', () => {
      this.toolState.autoTarget = null;
      this.setToolSqueeze(Number(this.elToolSqueezeSlider.value) / 100);
    });
    this.elToolResetPoseBtn.addEventListener('click', () => {
      sound.playClick();
      this.toolState.autoTarget = null;
      this.setToolSqueeze(0);
    });
    this.elToolAnimateBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.reducedMotion) {
        this.setToolSqueeze(this.toolState.squeezeFrac < 0.8 ? 1 : 0);
      } else {
        this.toolState.autoTarget = this.toolState.squeezeFrac < 0.85 ? 1 : 0;
      }
    });

    this.elToolLoadSlider.addEventListener('input', () => {
      this.setToolLoad(Number(this.elToolLoadSlider.value));
    });
    this.elToolLoadDec.addEventListener('click', () => {
      sound.playClick();
      this.setToolLoad(this.toolState.loadN - 2);
    });
    this.elToolLoadInc.addEventListener('click', () => {
      sound.playClick();
      this.setToolLoad(this.toolState.loadN + 2);
    });

    this.elToolArmSlider.addEventListener('input', () => {
      this.setToolEffortArm(Number(this.elToolArmSlider.value));
    });
    this.elToolArmDec.addEventListener('click', () => {
      sound.playClick();
      this.setToolEffortArm(this.toolState.effortArmCm - 2);
    });
    this.elToolArmInc.addEventListener('click', () => {
      sound.playClick();
      this.setToolEffortArm(this.toolState.effortArmCm + 2);
    });

    // Tab 3 三类杠杆图鉴交互
    this.elLaunchWorkshopBtn.addEventListener('click', () => {
      sound.playClick();
      this.loadWorkshop(this.toolState.toolId);
      this.workbench?.setTab('control');
    });
    this.elLeverAtlasList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-atlas-tool]');
      if (!btn) return;
      sound.playClick();
      this.loadWorkshop(btn.dataset.atlasTool);
    });

    // 科学规律选项
    this.elChoiceList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn) return;
      sound.playClick();
      this.lab.selectedChoice = btn.dataset.choice;
      this.renderChoiceList();
    });

    // 验证、提示、原理卡、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.verifyMission());
    this.elHintBtn.addEventListener('click', () => this.showHint());
    this.elCardToggleBtn.addEventListener('click', () => this.toggleSandboxCard());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.workshopActive) {
        this.loadWorkshop(this.toolState.toolId);
      } else if (this.sandboxActive) {
        this.loadSandbox(this.sandboxSubMode);
      } else {
        this.loadLevel(this.levelIdx);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.sandboxActive || this.workshopActive) {
        this.elScienceCard.hidden = true;
        return;
      }
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else {
        this.loadWorkshop('crowbar');
      }
    });

    // Canvas 指针交互（挂钩码、拖拽支点/钩码、拖拽弹簧测力计、拖拽三类杠杆手柄）
    this.canvas.addEventListener('pointerdown', (e) => this.onCanvasPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onCanvasPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onCanvasPointerUp(e));
    window.addEventListener('pointercancel', (e) => this.onCanvasPointerUp(e));

    // 键盘支持
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  getActiveConfig() {
    if (this.workshopActive) {
      return LEVER_CLASS_TOOLS.find((t) => t.id === this.toolState.toolId) || LEVER_CLASS_TOOLS[0];
    }
    if (this.sandboxActive) {
      return this.sandboxSubMode === 'lever'
        ? SANDBOX_MODE.leverDefault
        : SANDBOX_MODE.pulleyDefault;
    }
    return this.currentLevel();
  }

  syncPredictPrompt(key) {
    const q = POE_PROMPTS[key];
    if (q && this.predictGate) {
      this.predictGate.setQuestion(q);
    }
  }

  loadLevel(idx) {
    this.sandboxActive = false;
    this.workshopActive = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    const level = this.currentLevel();

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.autoHoistTarget = null;
    this.confetti = [];
    this.dragging = null;
    this.clearGhostSnapshot();
    this.timeController?.setSnapshotActive(false);

    if (level.mode === 'lever') {
      this.lab = {
        mode: 'lever',
        fulcrumPos: level.initialState.fulcrumPos,
        weights: cloneWeights(level.initialState.weights),
        pulleyType: 'fixed',
        loadN: 12,
        liftHeightM: 0,
        targetLiftM: 2,
        maxScaleN: 10,
        animal: 'panda',
        selectedChoice: level.initialState.selectedChoice || '',
        realPhysics: false,
        movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
        frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
      };
      this.selectedTrayMass = level.tray && level.tray.length > 0 ? level.tray[0] : 2;
      this.selectedPeg = clamp(this.lab.fulcrumPos + 3, BEAM_MIN_POS, BEAM_MAX_POS);
      const ev = evaluateLever(this.lab);
      this.currentTiltDeg = ev.tiltAngleDeg;
      this.wasBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;
    } else {
      this.lab = {
        mode: 'pulley',
        fulcrumPos: 5,
        weights: [],
        pulleyType: level.initialState.pulleyType,
        loadN: level.initialState.loadN,
        liftHeightM: level.initialState.liftHeightM || 0,
        targetLiftM: level.targetLiftM || 2,
        maxScaleN: level.maxScaleN || 10,
        animal: level.animal || 'panda',
        selectedChoice: level.initialState.selectedChoice || '',
        realPhysics: false,
        movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
        frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
      };
      this.lastLiftM = this.lab.liftHeightM;
    }

    this.syncPredictPrompt(level.id);
    this.elScienceCard.hidden = true;
    this.setFeedback(
      level.mode === 'lever'
        ? (level.tray.length > 0
          ? '先在右侧选好钩码重量，再点击木杆刻度挂上；点击已挂钩码可取下或拖动！'
          : '拖动金色三角形支点或滑动支点调节条，寻找平衡位置吧！')
        : '切换滑轮装置对比拉力与方向，再拖动测力计或滑块把吊篮拉上树屋！',
      '',
    );

    this.syncAllUI();
  }

  loadSandbox(subMode = 'lever') {
    this.sandboxActive = true;
    this.workshopActive = false;
    this.sandboxSubMode = subMode === 'pulley' ? 'pulley' : 'lever';
    this.solved = false;
    this.autoHoistTarget = null;
    this.confetti = [];
    this.dragging = null;
    this.clearGhostSnapshot();
    this.timeController?.setSnapshotActive(false);

    if (this.sandboxSubMode === 'lever') {
      const def = SANDBOX_MODE.leverDefault;
      this.lab = {
        mode: 'lever',
        fulcrumPos: def.fulcrumPos,
        weights: cloneWeights(def.weights),
        pulleyType: 'block2',
        loadN: 12,
        liftHeightM: 0,
        targetLiftM: 3,
        maxScaleN: 36,
        animal: 'panda',
        selectedChoice: '',
        realPhysics: false,
        movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
        frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
      };
      this.selectedTrayMass = 4;
      this.selectedPeg = 8;
      const ev = evaluateLever(this.lab);
      this.currentTiltDeg = ev.tiltAngleDeg;
      this.wasBalanced = ev.balanced;
      this.syncPredictPrompt('sandbox-lever');
    } else {
      const def = SANDBOX_MODE.pulleyDefault;
      this.lab = {
        mode: 'pulley',
        fulcrumPos: 5,
        weights: [],
        pulleyType: def.pulleyType,
        loadN: def.loadN,
        liftHeightM: 0,
        targetLiftM: def.targetLiftM,
        maxScaleN: def.maxScaleN,
        animal: def.animal,
        selectedChoice: '',
        realPhysics: false,
        movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
        frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
      };
      this.lastLiftM = 0;
      this.syncPredictPrompt('sandbox-pulley');
    }

    this.elScienceCard.hidden = true;
    this.setFeedback(
      this.sandboxSubMode === 'lever'
        ? '🧪 自由杠杆台：点击木杆刻度挂钩码、拖动支点，切换「📊 力臂与机械效率」查看反比例双曲线！'
        : '🧪 自由滑轮台：切换 5 种滑轮并尝试开启「⚙️ 真实物理模式」，观察动滑轮自重与摩擦如何影响机械效率 η！',
      '',
    );

    this.syncAllUI();
  }

  loadWorkshop(toolId = 'crowbar') {
    const tool = LEVER_CLASS_TOOLS.find((t) => t.id === toolId) || LEVER_CLASS_TOOLS[0];
    this.workshopActive = true;
    this.sandboxActive = false;
    this.solved = false;
    this.autoHoistTarget = null;
    this.confetti = [];
    this.dragging = null;
    this.clearGhostSnapshot();
    this.timeController?.setSnapshotActive(false);

    this.lab.mode = 'leverTool';
    this.toolState = {
      toolId: tool.id,
      loadN: tool.defaultLoadN,
      effortArmCm: tool.effortArmCm,
      loadArmCm: tool.loadArmCm,
      squeezeFrac: 0.2,
      autoTarget: null,
      poeRevealed: false,
    };

    this.syncPredictPrompt(`tool-${tool.id}`);
    this.elScienceCard.hidden = true;
    this.setFeedback(
      `${tool.icon} ${tool.name}（${tool.className}）：${tool.explanation}`,
      '',
    );
    this.syncAllUI();
  }

  // ==================== 导航与 UI 同步 ====================

  syncAllUI() {
    this.renderStarsHeader();
    this.renderChapterStrip();
    this.renderLevelStrip();

    const cfg = this.getActiveConfig();
    const isLever = this.lab.mode === 'lever';
    const isPulley = this.lab.mode === 'pulley';
    const isTool = this.lab.mode === 'leverTool';

    // 题目栏
    this.elLevelTag.classList.remove('sandbox', 'workshop');
    if (isTool) {
      this.elQuestion.textContent = `${cfg.icon} ${cfg.name}（${cfg.className} · ${cfg.arrangement}）：${cfg.tagline}。调节手握动力臂与阻力，拖动发力观察测力计读数！`;
      this.elLevelTag.textContent = `🔧 第${['一', '二', '三'][cfg.leverClass - 1]}类杠杆`;
      this.elLevelTag.classList.add('workshop');
    } else if (this.sandboxActive) {
      this.elQuestion.textContent = SANDBOX_MODE.description;
      this.elLevelTag.textContent = this.sandboxSubMode === 'lever' ? '🧪 自由杠杆' : '🧪 自由滑轮';
      this.elLevelTag.classList.add('sandbox');
    } else {
      this.elQuestion.textContent = `${cfg.title}：${cfg.question}`;
      this.elLevelTag.textContent = `第 ${cfg.id} / ${LEVELS.length} 关`;
    }

    // 面板标题与快捷键提示
    if (isTool) {
      this.elPanelTitle.textContent = `🔧 ${cfg.name} · 三类杠杆工坊`;
      this.elShortcutTip.textContent = '1–6 切工具 · ←/→ 调力臂 · Space 发力 · P 暂停';
    } else if (isLever) {
      this.elPanelTitle.textContent = '🎛️ 杠杆实验调节台';
      this.elShortcutTip.textContent = '←/→ 选刻度 · 空格挂码 · [/] 移支点 · P 暂停';
    } else {
      this.elPanelTitle.textContent = '🎛️ 滑轮树屋控制台';
      this.elShortcutTip.textContent = '1–5 换滑轮 · ↑/↓ 拉绳 · P 暂停 · Enter 验证';
    }

    // 显示对应控制组
    this.elLeverControls.hidden = !isLever;
    this.elPulleyControls.hidden = !isPulley;
    this.elToolControls.hidden = !isTool;

    // 按钮可见性
    this.elSubmitBtn.hidden = this.sandboxActive || this.workshopActive;
    this.elHintBtn.hidden = this.sandboxActive || this.workshopActive;
    this.elCardToggleBtn.hidden = !(this.sandboxActive || this.workshopActive || this.solved);

    if (isLever) {
      const canMoveFulcrum = Boolean(cfg.allowMoveFulcrum);
      this.elCtrlFulcrum.hidden = !canMoveFulcrum;
      if (canMoveFulcrum) {
        const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
        this.elFulcrumSlider.min = String(fMin);
        this.elFulcrumSlider.max = String(fMax);
        this.elFulcrumSlider.value = String(this.lab.fulcrumPos);
        this.elFulcrumVal.textContent = `刻度 ${this.lab.fulcrumPos}`;
      }

      const hasTray = Array.isArray(cfg.tray) && cfg.tray.length > 0;
      this.elCtrlTray.hidden = !hasTray;
      if (hasTray) {
        this.renderTrayButtons();
        this.updatePegReadout();
      }
    } else if (isPulley) {
      this.elCtrlSandboxLoad.hidden = !this.sandboxActive;
      if (this.sandboxActive) {
        this.elLoadSlider.value = String(this.lab.loadN);
        this.elLoadVal.textContent = `${this.lab.loadN} N`;
      }
      this.elHoistSlider.max = String(this.lab.targetLiftM);
      this.elHoistSlider.value = String(this.lab.liftHeightM);
      this.syncRealPhysicsUI();
      this.renderPulleyList();
      this.updatePulleyReadouts();
    } else if (isTool) {
      this.syncToolControlsUI();
    }

    // 科学规律选择题
    const hasChoices = !this.sandboxActive && !this.workshopActive && Array.isArray(cfg.choices) && cfg.choices.length > 0;
    this.elCtrlChoice.hidden = !hasChoices;
    if (hasChoices) {
      this.renderChoiceList();
    }

    // Tab 2 曲线显隐切换
    this.elLeverChartWrap.hidden = isPulley;
    this.elPulleyChartWrap.hidden = !isPulley;

    this.renderLeverAtlas();
    this.updateCanvasHint();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  updateCanvasHint() {
    if (!this.elCanvasHint) return;
    if (this.probe?.isEnabled()) {
      this.elCanvasHint.textContent = '🎯 拖动十字探针至木杆/绳段/支点，实时测量力臂 L、力矩 τ 与绳张力 T！';
      return;
    }
    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();
      this.elCanvasHint.textContent = cfg.allowMoveFulcrum && (!cfg.tray || cfg.tray.length === 0)
        ? '👆 左右拖动金色三角形支点，观察阻力臂与动力臂变化'
        : '👆 点击木杆刻度挂钩码 · 点击/拖动已挂钩码可取下或换位';
    } else if (this.lab.mode === 'pulley') {
      this.elCanvasHint.textContent = this.lab.realPhysics
        ? '⚙️ 真实物理模式：上下拖动弹簧测力计起吊，观察额外功与机械效率 η'
        : '👆 上下拖动弹簧测力计手柄起吊，开启探针可测每段承重绳张力 T';
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      this.elCanvasHint.textContent = `✋ 手部行程 ${fmtNum(ev.strokeEffortCm, 1)}cm ↔ 末端 ${fmtNum(ev.strokeLoadCm, 1)}cm · τ=${fmtNum(ev.loadTorqueNm, 2)}N·m（可拖动发力）`;
    }
  }

  renderStarsHeader() {
    const earned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${earned} / ${LEVELS.length * 3}`;
  }

  renderChapterStrip() {
    const activeChap = (this.sandboxActive || this.workshopActive) ? -1 : this.currentLevel().chapter;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${activeChap === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const wsBtn = document.createElement('button');
    wsBtn.type = 'button';
    wsBtn.className = `chap-btn pro-tab${this.workshopActive ? ' active' : ''}`;
    wsBtn.textContent = '⚖️ 三类杠杆工坊';
    wsBtn.addEventListener('click', () => {
      sound.playClick();
      this.loadWorkshop(this.toolState.toolId);
    });
    this.elChapterStrip.appendChild(wsBtn);

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.sandboxActive ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.loadSandbox(this.sandboxSubMode);
    });
    this.elChapterStrip.appendChild(sbBtn);
  }

  renderLevelStrip() {
    this.elLevelStrip.innerHTML = '';

    if (this.workshopActive) {
      for (const tool of LEVER_CLASS_TOOLS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lv-pill sandbox-sub${this.toolState.toolId === tool.id ? ' active' : ''}`;
        const classTag = ['一类·支点中', '二类·永远省力', '三类·省距离'][tool.leverClass - 1];
        btn.innerHTML = `<span class="lv-num">${tool.icon} ${tool.name}</span><span class="lv-stars">${classTag}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.loadWorkshop(tool.id);
        });
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    if (this.sandboxActive) {
      const modes = [
        { id: 'lever', title: '⚖️ 自由杠杆台', sub: '移支点 · 挂钩码 · 反比例曲线' },
        { id: 'pulley', title: '🎡 自由滑轮台', sub: '5 种滑轮 · 真实损耗 · 效率 η' },
        { id: 'workshop', title: '🔧 三类杠杆工坊', sub: '6 种生活实物 · 发光力臂标注' },
      ];
      for (const m of modes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lv-pill sandbox-sub${this.sandboxSubMode === m.id ? ' active' : ''}`;
        btn.innerHTML = `<span class="lv-num">${m.title}</span><span class="lv-stars">${m.sub}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          if (m.id === 'workshop') {
            this.loadWorkshop(this.toolState.toolId);
          } else {
            this.loadSandbox(m.id);
          }
        });
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    const activeChap = this.currentLevel().chapter;
    const chapLevels = LEVELS.filter((lv) => lv.chapter === activeChap);

    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const starStr = stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="lv-num">${lv.id}. ${lv.title}</span><span class="lv-stars">${starStr}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderTrayButtons() {
    const cfg = this.getActiveConfig();
    const tray = cfg.tray || [];
    this.elTrayButtons.innerHTML = '';

    for (const mass of tray) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.mass = String(mass);
      btn.className = `weight-btn${this.selectedTrayMass === mass ? ' active' : ''}`;
      btn.innerHTML = `<span class="weight-icon">⚖️</span><span class="weight-mass">${mass} N</span>`;
      this.elTrayButtons.appendChild(btn);
    }

    const userCount = this.lab.weights.filter((w) => !w.fixed).length;
    const maxW = cfg.maxUserWeights;
    this.elWeightCountBadge.textContent = !this.sandboxActive && maxW
      ? `已挂 ${userCount} / ${maxW} 个`
      : `已挂 ${userCount} 个`;
  }

  updatePegReadout() {
    const delta = this.selectedPeg - this.lab.fulcrumPos;
    let sideText = '正中支点（力臂 0）';
    if (delta < 0) sideText = `左 ${Math.abs(delta)} 格 (${Math.abs(delta) * LEVER_NOTCH_CM}cm)`;
    else if (delta > 0) sideText = `右 ${delta} 格 (${delta * LEVER_NOTCH_CM}cm)`;
    this.elSelectedPegLabel.textContent = `聚焦刻度：${this.selectedPeg}（${sideText}）`;
  }

  renderPulleyList() {
    const cfg = this.getActiveConfig();
    const list = cfg.availablePulleys || ['fixed', 'movable', 'block2', 'block3', 'block4'];
    this.elPulleyList.innerHTML = '';

    for (const id of list) {
      const p = PULLEY_CONFIGS[id];
      if (!p) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pulley = p.id;
      btn.className = `pulley-card${this.lab.pulleyType === p.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.pulleyType === p.id));
      const dirTag = p.directionChanged ? '⬇ 向下拉' : '⬆ 向上拉';
      btn.innerHTML = `
        <div class="pulley-card-top"><span>${p.icon} ${p.shortName}</span><span>${p.ropeSegments}股绳</span></div>
        <div class="pulley-card-sub">${dirTag}</div>
      `;
      this.elPulleyList.appendChild(btn);
    }

    const activeCfg = PULLEY_CONFIGS[this.lab.pulleyType] || PULLEY_CONFIGS.fixed;
    this.elPulleySegmentsBadge.textContent = `${activeCfg.ropeSegments} 股绳承重`;
  }

  syncRealPhysicsUI() {
    const isReal = Boolean(this.lab.realPhysics);
    this.elPhysicsIdealBtn.classList.toggle('active', !isReal);
    this.elPhysicsIdealBtn.setAttribute('aria-pressed', String(!isReal));
    this.elPhysicsRealBtn.classList.toggle('active', isReal);
    this.elPhysicsRealBtn.classList.toggle('real-on', isReal);
    this.elPhysicsRealBtn.setAttribute('aria-pressed', String(isReal));
    this.elRealPhysicsParams.hidden = !isReal;

    const ev = evaluatePulley(this.lab);
    this.elRealPhysicsBadge.textContent = isReal
      ? `真实 η = ${fmtNum(ev.efficiencyPct, 1)}%`
      : '理想 η = 100%';
    this.elRealPhysicsBadge.className = `ctrl-val ${isReal ? 'warm-val' : 'teal-val'}`;

    this.elPulleyWeightSlider.value = String(this.lab.movablePulleyWeightN);
    this.elPulleyWeightVal.textContent = `${fmtNum(this.lab.movablePulleyWeightN, 1)} N`;
    this.elFrictionCoeffSlider.value = String(this.lab.frictionCoeff);
    this.elFrictionCoeffVal.textContent = this.lab.frictionCoeff.toFixed(2);

    if (isReal) {
      this.elRealPhysicsNote.textContent = `G动=${fmtNum(ev.movableWeightN, 1)}N · 轴摩擦 f=${fmtNum(ev.frictionForceN, 2)}N · 实测 F=${fmtNum(ev.pullForceN, 2)}N (比理想多 +${fmtNum(ev.pullForceN - ev.idealPullForceN, 2)}N)`;
    }
  }

  updatePulleyReadouts() {
    const ev = evaluatePulley(this.lab);
    const maxN = this.lab.maxScaleN;
    const overloaded = !this.sandboxActive && ev.pullForceN > maxN + 1e-4;

    this.elHoistSlider.value = String(this.lab.liftHeightM);
    this.elHoistVal.textContent = `${this.lab.liftHeightM.toFixed(1)} / ${this.lab.targetLiftM.toFixed(1)} m`;
    this.elHoistVal.className = `ctrl-val ${overloaded ? 'danger-val' : 'green-val'}`;

    this.elScaleStatus.className = `scale-status${overloaded ? ' overload' : ''}`;
    if (overloaded) {
      const realHint = ev.realPhysics ? '（已开启真实物理损耗，可切回理想模式或增加绳股数）' : '请换更省力的滑轮！';
      this.elScaleStatus.innerHTML = `⚠️ 测力计超量程！需要 <strong>${fmtNum(ev.pullForceN, 2)} N</strong>（上限 ${fmtNum(maxN)} N），${realHint}`;
    } else if (ev.realPhysics) {
      this.elScaleStatus.innerHTML = `实测拉力 <strong>${fmtNum(ev.pullForceN, 2)} N</strong>（理想 ${fmtNum(ev.idealPullForceN, 2)} N）· 效率 <strong>η = ${fmtNum(ev.efficiencyPct, 1)}%</strong>`;
    } else if (this.sandboxActive) {
      this.elScaleStatus.innerHTML = `拉力 <strong>${fmtNum(ev.pullForceN, 2)} N</strong> · 拉绳 <strong>${fmtNum(ev.pullDistanceM)} m</strong> · 做功 <strong>${fmtNum(ev.workJ)} J</strong>`;
    } else {
      const dirStr = ev.directionChanged ? '向下拉（地面顺手）' : '向上拉（需在上方）';
      this.elScaleStatus.innerHTML = `测力计读数：<strong>${fmtNum(ev.pullForceN, 2)} N</strong> / ${fmtNum(maxN)} N · 方向：${dirStr}`;
    }
  }

  syncToolControlsUI() {
    const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
    const { tool } = ev;

    this.elToolClassBadge.textContent = `第${['一', '二', '三'][tool.leverClass - 1]}类 · ${tool.arrangement}`;

    this.elToolQuickGrid.innerHTML = '';
    for (const item of LEVER_CLASS_TOOLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.toolId = item.id;
      btn.className = `tool-quick-btn${item.id === tool.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(item.id === tool.id));
      btn.innerHTML = `<span>${item.icon} ${item.name}</span><small>${['一类', '二类', '三类'][item.leverClass - 1]}</small>`;
      this.elToolQuickGrid.appendChild(btn);
    }

    this.elToolSqueezeSlider.value = String(Math.round(ev.squeezeFrac * 100));
    this.elToolSqueezeVal.textContent = `${Math.round(ev.squeezeFrac * 100)}%`;
    this.elToolAnimateBtn.textContent = `▶ ${tool.actionVerb}`;

    this.elToolLoadSlider.min = String(tool.minLoadN);
    this.elToolLoadSlider.max = String(tool.maxLoadN);
    this.elToolLoadSlider.value = String(ev.loadN);
    this.elToolLoadVal.textContent = `${fmtNum(ev.loadN, 0)} N`;

    this.elToolArmSlider.min = String(tool.minEffortArmCm);
    this.elToolArmSlider.max = String(tool.maxEffortArmCm);
    this.elToolArmSlider.value = String(ev.effortArmCm);
    this.elToolArmVal.textContent = `${fmtNum(ev.effortArmCm, 0)} cm`;

    const kindName = LEVER_TYPE_INFO[ev.leverType]?.name || '杠杆';
    this.elToolMechanicsSummary.textContent = `实测动力 F₁ = ${fmtNum(ev.effortForceN, 2)} N · 阻力臂 L₂ = ${fmtNum(ev.loadArmCm, 0)} cm · ${kindName} (MA ${fmtNum(ev.mechanicalAdvantage, 2)}× · 距离比 ${fmtNum(ev.distanceRatio, 2)}×)`;
  }

  renderLeverAtlas() {
    if (!this.elLeverAtlasList) return;
    this.elLeverAtlasList.innerHTML = '';
    for (const grp of LEVER_CLASS_GROUPS) {
      const wrap = document.createElement('div');
      wrap.className = 'atlas-group';

      const head = document.createElement('div');
      head.className = 'atlas-group-head';
      head.innerHTML = `
        <span class="atlas-class-tag" style="background:${grp.color}">${grp.name} · ${grp.shortName.split('·')[1]?.trim() || ''}</span>
        <span class="atlas-arrangement">${grp.arrangement}</span>
      `;
      wrap.appendChild(head);

      const desc = document.createElement('p');
      desc.className = 'atlas-group-desc';
      desc.textContent = grp.summary;
      wrap.appendChild(desc);

      const grid = document.createElement('div');
      grid.className = 'atlas-cards';
      const tools = LEVER_CLASS_TOOLS.filter((t) => t.leverClass === grp.leverClass);
      for (const t of tools) {
        const ev = evaluateLeverTool(t.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.atlasTool = t.id;
        btn.className = `atlas-tool-btn${this.workshopActive && this.toolState.toolId === t.id ? ' active' : ''}`;
        const maLabel = ev.mechanicalAdvantage >= 1
          ? `省力 ${fmtNum(ev.mechanicalAdvantage, 1)}×`
          : `省距 ${fmtNum(ev.distanceRatio, 1)}×`;
        btn.innerHTML = `
          <div class="atlas-tool-top">
            <span>${t.icon} ${t.name}</span>
            <span class="atlas-tool-ma">${maLabel}</span>
          </div>
          <div class="atlas-tool-tag">${t.tagline}</div>
        `;
        grid.appendChild(btn);
      }
      wrap.appendChild(grid);
      this.elLeverAtlasList.appendChild(wrap);
    }
  }

  renderChoiceList() {
    const level = this.currentLevel();
    this.elChoiceList.innerHTML = '';
    for (const c of level.choices || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.choice = c.id;
      btn.className = `choice-btn${this.lab.selectedChoice === c.id ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.lab.selectedChoice === c.id));
      btn.innerHTML = `<span class="choice-tag">${c.label}</span><span>${c.text}</span>`;
      this.elChoiceList.appendChild(btn);
    }
  }

  updateStatusPills() {
    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      const typeInfo = LEVER_TYPE_INFO[ev.leverType];
      const realBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;

      this.elPillPrimary.textContent = realBalanced
        ? '✨ 杠杆水平平衡！'
        : (ev.netTorque < 0 ? '↙️ 左侧力矩更大' : '↘️ 右侧力矩更大');
      this.elPillPrimary.className = `status-pill${realBalanced ? ' balanced' : ''}`;

      this.elPillSecondary.textContent = `左力矩 ${fmtNum(ev.leftTorque)} · 右力矩 ${fmtNum(ev.rightTorque)}`;
      this.elPillSecondary.className = 'status-pill muted-pill';

      this.elPillTertiary.hidden = false;
      this.elPillTertiary.textContent = `${typeInfo.badge} · MA ${fmtNum(ev.mechanicalAdvantage, 2)}×`;
      this.elPillTertiary.className = 'status-pill accent-pill';
    } else if (this.lab.mode === 'pulley') {
      const ev = evaluatePulley(this.lab);
      const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;

      this.elPillPrimary.textContent = overloaded
        ? `⚠️ 拉力 ${fmtNum(ev.pullForceN, 2)}N 超量程`
        : `📏 测力计拉力：${fmtNum(ev.pullForceN, 2)} N`;
      this.elPillPrimary.className = `status-pill${overloaded ? ' overload' : (ev.liftHeightM >= this.lab.targetLiftM ? ' balanced' : '')}`;

      this.elPillSecondary.textContent = `上升 ${ev.liftHeightM.toFixed(1)}m · 拉绳 ${fmtNum(ev.pullDistanceM)}m`;
      this.elPillSecondary.className = 'status-pill muted-pill';

      this.elPillTertiary.hidden = false;
      this.elPillTertiary.textContent = ev.realPhysics
        ? `效率 η = ${fmtNum(ev.efficiencyPct, 1)}%`
        : `功 F×s = ${fmtNum(ev.workJ)} J`;
      this.elPillTertiary.className = 'status-pill accent-pill';
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      const info = LEVER_TYPE_INFO[ev.leverType];
      this.elPillPrimary.textContent = `${ev.tool.icon} ${ev.name} · 动力 ${fmtNum(ev.effortForceN, 2)} N`;
      this.elPillPrimary.className = `status-pill${ev.leverType === 'effortSaving' ? ' balanced' : ''}`;

      this.elPillSecondary.textContent = `L₁=${fmtNum(ev.effortArmCm, 0)}cm · L₂=${fmtNum(ev.loadArmCm, 0)}cm`;
      this.elPillSecondary.className = 'status-pill muted-pill';

      this.elPillTertiary.hidden = false;
      this.elPillTertiary.textContent = `${info.badge} · MA ${fmtNum(ev.mechanicalAdvantage, 2)}×`;
      this.elPillTertiary.className = 'status-pill accent-pill';
    }
  }

  updateOledAndEnergyPanels() {
    let ma = 1;
    let usefulJ = 0;
    let extraJ = 0;
    let totalJ = 0;
    let effPct = 100;
    let extraLabel = '🔥 额外功 W额外（动滑轮重+摩擦）';
    let maNote = '等臂不省力';
    let effNote = '理想无损耗';

    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      const work = computeLeverWorkMetrics(ev);
      ma = ev.mechanicalAdvantage;
      usefulJ = work.usefulWorkJ;
      extraJ = work.extraWorkJ;
      totalJ = work.totalWorkJ;
      effPct = work.efficiencyPct;
      extraLabel = '🔥 额外功 W额外（理想轴承无摩擦）';
      maNote = ma > 1.01 ? `省力 ${fmtNum(ma, 2)} 倍` : (ma < 0.99 ? `费力省距 ${fmtNum(1 / Math.max(0.01, ma), 2)}×` : '等臂 1:1');
      effNote = ev.balanced && ev.leftTorque > 0 ? '力矩平衡 · 功守恒' : '理想无摩擦基准';
    } else if (this.lab.mode === 'pulley') {
      const ev = evaluatePulley(this.lab);
      ma = ev.actualMA;
      usefulJ = ev.usefulWorkJ;
      extraJ = ev.extraWorkJ;
      totalJ = ev.totalWorkJ;
      effPct = ev.efficiencyPct;
      extraLabel = ev.realPhysics
        ? `🔥 额外功（动轮 ${fmtNum(ev.pulleyExtraWorkJ)}J + 摩擦 ${fmtNum(ev.frictionExtraWorkJ)}J）`
        : '🔥 额外功 W额外（理想模式为 0）';
      maNote = ev.realPhysics
        ? `实际 ${fmtNum(ev.actualMA, 2)}× / 理想 ${ev.idealMA}×`
        : `${ev.ropeSegments} 股承重绳`;
      effNote = ev.realPhysics
        ? (effPct >= 80 ? '较高效率（重物占比大）' : '损耗明显（可加重物提升 η）')
        : '理想无摩擦 η = 100%';
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      ma = ev.mechanicalAdvantage;
      usefulJ = ev.usefulWorkJ;
      extraJ = 0;
      totalJ = ev.totalWorkJ;
      effPct = ev.efficiencyPct;
      extraLabel = '🔥 额外功 W额外（理想刚性工具）';
      maNote = ev.leverClass === 2
        ? '二类杠杆永远省力！'
        : (ev.leverClass === 3 ? `省距离放大 ${fmtNum(ev.distanceRatio, 2)}×` : (ma > 1 ? '当前省力' : '当前费力省距'));
      effNote = 'W有用 = F₂·s₂ = F₁·s₁';
    }

    // OLED 四宫格遥测
    this.elTeleMa.textContent = `${fmtNum(ma, 2)}×`;
    this.elTeleWTotal.textContent = `${fmtNum(totalJ, 1)} J`;
    this.elTeleWUseful.textContent = `${fmtNum(usefulJ, 1)} J`;
    this.elTeleEff.textContent = `${fmtNum(effPct, 1)}%`;
    this.elTeleEff.className = `tele-v ${effPct >= 95 ? 'green' : (effPct >= 75 ? 'amber' : 'orange')}`;

    // Tab 2 功与能量对比条
    const maxW = Math.max(1, totalJ, usefulJ, extraJ);
    this.elLabelExtra.textContent = extraLabel;
    this.elValUseful.textContent = `${fmtNum(usefulJ, 1)} J`;
    this.elValExtra.textContent = `${fmtNum(extraJ, 1)} J`;
    this.elValTotal.textContent = `${fmtNum(totalJ, 1)} J`;

    this.elBarUseful.style.width = `${clamp((usefulJ / maxW) * 100, 0, 100).toFixed(1)}%`;
    this.elBarExtra.style.width = `${clamp((extraJ / maxW) * 100, 0, 100).toFixed(1)}%`;
    this.elBarTotal.style.width = `${clamp((totalJ / maxW) * 100, 0, 100).toFixed(1)}%`;

    this.elWorkEqBadge.textContent = totalJ > 0
      ? `${fmtNum(usefulJ, 1)} + ${fmtNum(extraJ, 1)} = ${fmtNum(totalJ, 1)} J`
      : 'W有用 + W额外 = W总';

    // MA 与 机械效率 η 仪表条
    this.elGaugeMaVal.textContent = `${fmtNum(ma, 2)}×`;
    this.elGaugeMaFill.style.width = `${clamp((ma / 4) * 100, 6, 100).toFixed(1)}%`;
    this.elGaugeMaNote.textContent = maNote;

    this.elGaugeEffVal.textContent = `${fmtNum(effPct, 1)}%`;
    this.elGaugeEffFill.style.width = `${clamp(effPct, 0, 100).toFixed(1)}%`;
    const effColorCls = effPct >= 90 ? 'green' : 'amber';
    this.elGaugeEffVal.className = `mini-gauge-num ${effColorCls}`;
    this.elGaugeEffFill.className = `mini-gauge-fill ${effColorCls}`;
    this.elGaugeEffNote.textContent = effNote;
  }

  updateCharts() {
    if (this.lab.mode === 'pulley' && this.pulleyChart) {
      const refHeight = Math.max(1, this.lab.liftHeightM > 0.05 ? this.lab.liftHeightM : this.lab.targetLiftM);
      const pts = computePulleyComparisonCurve({
        loadN: this.lab.loadN,
        liftHeightM: refHeight,
        realPhysics: this.lab.realPhysics,
        movablePulleyWeightN: this.lab.movablePulleyWeightN,
        frictionCoeff: this.lab.frictionCoeff,
      });
      this.pulleyChart.setSeriesData(
        'force',
        pts.map((p) => ({ x: p.ropeSegments, y: p.pullForceN })),
      );
      this.pulleyChart.setSeriesData(
        'dist',
        pts.map((p) => ({ x: p.ropeSegments, y: p.pullDistanceM })),
      );
      this.pulleyChart.setSeriesData(
        'ideal',
        pts.map((p) => ({ x: p.ropeSegments, y: p.idealPullForceN })),
      );
      return;
    }

    if (this.lab.mode === 'lever' && this.leverChart) {
      const ev = evaluateLever(this.lab);
      const loadN = ev.leftMassN > 0 ? ev.leftMassN : 6;
      const loadArm = ev.loadArm > 0 ? ev.loadArm : 2;
      const maxArm = Math.max(5, BEAM_MAX_POS - this.lab.fulcrumPos, ev.effortArm);
      const pts = computeLeverForceCurve({
        loadN,
        loadArm,
        minEffortArm: 1,
        maxEffortArm: maxArm,
        step: 0.5,
      });
      this.leverChart.setBounds([1, maxArm], null);
      this.leverChart.setSeriesData(
        'curve',
        pts.map((p) => ({ x: p.effortArm, y: p.requiredForceN })),
      );
      const curForce = ev.effortArm > 0 ? (loadN * loadArm) / ev.effortArm : 0;
      this.leverChart.setSeriesData('current', [
        { x: clamp(ev.effortArm, 1, maxArm), y: curForce },
      ]);
      return;
    }

    if (this.lab.mode === 'leverTool' && this.leverChart) {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      const { tool } = ev;
      const step = Math.max(0.5, (tool.maxEffortArmCm - tool.minEffortArmCm) / 16);
      const pts = computeLeverForceCurve({
        loadN: ev.loadN,
        loadArm: ev.loadArmCm,
        minEffortArm: tool.minEffortArmCm,
        maxEffortArm: tool.maxEffortArmCm,
        step,
      });
      this.leverChart.setBounds([tool.minEffortArmCm, tool.maxEffortArmCm], null);
      this.leverChart.setSeriesData(
        'curve',
        pts.map((p) => ({ x: p.effortArm, y: p.requiredForceN })),
      );
      this.leverChart.setSeriesData('current', [
        { x: ev.effortArmCm, y: ev.effortForceN },
      ]);
    }
  }

  setFeedback(text, kind = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  // ==================== 实验操作动作 ====================

  setFulcrum(pos) {
    const cfg = this.getActiveConfig();
    if (!cfg.allowMoveFulcrum) return;
    const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
    const nextPos = clamp(Math.round(pos), fMin, fMax);
    if (nextPos === this.lab.fulcrumPos) return;

    this.lab.fulcrumPos = nextPos;
    this.elFulcrumSlider.value = String(nextPos);
    this.elFulcrumVal.textContent = `刻度 ${nextPos}`;
    sound.playFulcrumSlide();
    this.onLeverChanged();
  }

  hangWeightAt(pos, massN) {
    const cfg = this.getActiveConfig();
    if (this.lab.mode !== 'lever') return;
    if (!this.sandboxActive && (!cfg.tray || cfg.tray.length === 0)) {
      this.setFeedback('本关钩码位置固定，请拖动或调节金色三角形支点！', 'warn');
      return;
    }

    const peg = clamp(Math.round(pos), BEAM_MIN_POS, BEAM_MAX_POS);
    this.selectedPeg = peg;
    this.updatePegReadout();

    if (peg === this.lab.fulcrumPos) {
      sound.playWrong();
      this.setFeedback('挂在支点正上方时力臂为 0，不会产生转动效果！请挂在支点左右两侧的刻度上。', 'warn');
      return;
    }

    const userWeights = this.lab.weights.filter((w) => !w.fixed);
    if (!this.sandboxActive && cfg.maxUserWeights && userWeights.length >= cfg.maxUserWeights) {
      if (cfg.maxUserWeights === 1) {
        this.lab.weights = this.lab.weights.filter((w) => w.fixed);
      } else {
        sound.playWrong();
        this.setFeedback(`本关最多挂 ${cfg.maxUserWeights} 个钩码！点击已挂钩码可先取下再重新摆放。`, 'warn');
        return;
      }
    }

    const stacked = this.lab.weights.filter((w) => w.pos === peg).length;
    if (stacked >= 4) {
      sound.playWrong();
      this.setFeedback('这个刻度已经挂满 4 个钩码啦，换个刻度挂吧！', 'warn');
      return;
    }

    const role = this.sandboxActive
      ? (peg < this.lab.fulcrumPos ? 'load' : 'effort')
      : 'effort';

    this.lab.weights.push({
      id: `u-${this.nextWeightSeq++}`,
      pos: peg,
      massN,
      role,
      fixed: false,
      label: `${massN}N`,
    });

    sound.playWeightClink(massN);
    this.onLeverChanged();
  }

  removeWeightById(id) {
    const idx = this.lab.weights.findIndex((w) => w.id === id && !w.fixed);
    if (idx < 0) return;
    this.lab.weights.splice(idx, 1);
    sound.playWeightRemove();
    this.onLeverChanged();
  }

  removeLastUserWeight() {
    for (let i = this.lab.weights.length - 1; i >= 0; i--) {
      if (!this.lab.weights[i].fixed) {
        this.lab.weights.splice(i, 1);
        sound.playWeightRemove();
        this.onLeverChanged();
        return;
      }
    }
    this.setFeedback('还没有可以取下的自挂钩码哦。', '');
  }

  clearUserWeights() {
    const before = this.lab.weights.length;
    this.lab.weights = this.lab.weights.filter((w) => w.fixed);
    if (this.lab.weights.length !== before) {
      sound.playWeightRemove();
      this.onLeverChanged();
    }
  }

  onLeverChanged() {
    const ev = evaluateLever(this.lab);
    const nowBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;
    if (nowBalanced && !this.wasBalanced) {
      sound.playBalanceChime();
      this.setFeedback('✨ 叮咚！杠杆完美水平平衡啦！检查杠杆类型或点击「验证实验结果」吧！', 'ok');
      if (this.sandboxActive) {
        this.predictGate?.reveal();
      }
    } else if (!nowBalanced) {
      sound.playWoodCreak(ev.netTorque);
    }
    this.wasBalanced = nowBalanced;
    this.renderTrayButtons();
    this.updatePegReadout();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  setPulleyType(typeId) {
    if (!PULLEY_CONFIGS[typeId]) return;
    if (this.lab.pulleyType === typeId) return;
    this.autoHoistTarget = null;
    this.lab.pulleyType = typeId;
    this.lab.liftHeightM = 0;
    this.lastLiftM = 0;

    const cfg = PULLEY_CONFIGS[typeId];
    sound.playPulleyRatchet(cfg.ropeSegments);
    this.renderPulleyList();
    this.syncRealPhysicsUI();
    this.updatePulleyReadouts();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();

    const ev = evaluatePulley(this.lab);
    if (!this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4) {
      this.overloadShake = 0.45;
      sound.playOverloadBuzz();
      this.setFeedback(
        `切换到「${cfg.name}」：需要 ${fmtNum(ev.pullForceN, 2)}N 拉力，超过了测力计 ${fmtNum(this.lab.maxScaleN)}N 量程！`,
        'err',
      );
    } else {
      this.setFeedback(`已切换为「${cfg.name}」（${cfg.ropeSegments} 股承重绳，拉力 ${fmtNum(ev.pullForceN, 2)}N）。拉动弹簧测力计起吊吧！`, '');
    }
    this.renderCanvas();
    this.probe?.refresh();
  }

  setRealPhysics(enabled) {
    const next = Boolean(enabled);
    if (this.lab.realPhysics === next) return;
    sound.playClick();
    this.lab.realPhysics = next;
    this.onPulleyParamsChanged();
    const ev = evaluatePulley(this.lab);
    if (next) {
      this.setFeedback(
        `⚙️ 已开启真实物理模式！计入动滑轮重 (${fmtNum(ev.movableWeightN, 1)}N) 与轴摩擦 (${fmtNum(ev.frictionForceN, 2)}N)，当前效率 η = ${fmtNum(ev.efficiencyPct, 1)}%（试试增大重物观察效率变化！）`,
        'warn',
      );
    } else {
      this.setFeedback('✨ 已切回理想无摩擦模式（η = 100%，F = G / n，严格满足 F·s = G·h）。', '');
    }
  }

  onPulleyParamsChanged() {
    this.syncRealPhysicsUI();
    this.updateCanvasHint();
    this.updatePulleyReadouts();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  setSandboxLoad(loadN) {
    const clamped = clamp(Math.round(loadN / 2) * 2, 4, 36);
    this.lab.loadN = clamped;
    this.elLoadSlider.value = String(clamped);
    this.elLoadVal.textContent = `${clamped} N`;
    this.onPulleyParamsChanged();
    if (this.sandboxActive && this.lab.realPhysics && clamped >= 24) {
      this.predictGate?.reveal();
    }
  }

  setLiftHeight(nextHeightM, playSfx = false) {
    const ev = evaluatePulley(this.lab);
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;

    if (overloaded && nextHeightM > 0.15) {
      this.lab.liftHeightM = 0.12;
      this.overloadShake = 0.5;
      if (playSfx) {
        sound.playOverloadBuzz();
        sound.speak('pulley_overload');
      }
      this.setFeedback(
        `⚠️ 测力计爆表拉不动啦！当前需要 ${fmtNum(ev.pullForceN, 2)}N，超过量程 ${fmtNum(this.lab.maxScaleN)}N，${ev.realPhysics ? '可关闭真实损耗或换更多绳股的滑轮！' : '请先换更省力的滑轮！'}`,
        'err',
      );
      this.updatePulleyReadouts();
      this.updateStatusPills();
      this.updateOledAndEnergyPanels();
      this.renderCanvas();
      return;
    }

    const clamped = Math.round(clamp(nextHeightM, 0, this.lab.targetLiftM) * 20) / 20;
    const delta = clamped - this.lab.liftHeightM;
    this.lab.liftHeightM = clamped;

    if (Math.abs(delta) > 1e-4) {
      const ropeDelta = delta * ev.ropeSegments;
      this.ropeOffset += ropeDelta * 46;
      this.wheelAngle += ropeDelta * 2.4;

      const now = performance.now();
      if (playSfx && now - this.lastHoistSfx > 120) {
        sound.playRopeHoist(clamped / Math.max(0.1, this.lab.targetLiftM));
        this.lastHoistSfx = now;
      }
    }

    this.lastLiftM = clamped;
    this.updatePulleyReadouts();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();

    if (this.sandboxActive && clamped >= this.lab.targetLiftM - 0.05) {
      this.predictGate?.reveal();
    }
  }

  triggerAutoHoist(targetM) {
    const ev = evaluatePulley(this.lab);
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;
    if (overloaded) {
      this.setLiftHeight(0.5, true);
      return;
    }
    if (this.reducedMotion) {
      this.setLiftHeight(targetM, true);
      return;
    }
    this.autoHoistTarget = clamp(targetM, 0, this.lab.targetLiftM);
  }

  setToolSqueeze(frac) {
    this.toolState.squeezeFrac = clamp(frac, 0, 1);
    this.syncToolControlsUI();
    this.updateCanvasHint();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.renderCanvas();
    this.probe?.refresh();
    if (!this.toolState.poeRevealed && this.toolState.squeezeFrac >= 0.75) {
      this.toolState.poeRevealed = true;
      this.predictGate?.reveal();
    }
  }

  setToolLoad(loadN) {
    const tool = LEVER_CLASS_TOOLS.find((t) => t.id === this.toolState.toolId) || LEVER_CLASS_TOOLS[0];
    this.toolState.loadN = clamp(Math.round(loadN), tool.minLoadN, tool.maxLoadN);
    this.syncToolControlsUI();
    this.updateCanvasHint();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  setToolEffortArm(armCm) {
    const tool = LEVER_CLASS_TOOLS.find((t) => t.id === this.toolState.toolId) || LEVER_CLASS_TOOLS[0];
    this.toolState.effortArmCm = clamp(Math.round(armCm), tool.minEffortArmCm, tool.maxEffortArmCm);
    this.syncToolControlsUI();
    this.updateCanvasHint();
    this.updateStatusPills();
    this.updateOledAndEnergyPanels();
    this.updateCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  // ==================== 验证、提示与原理卡 ====================

  verifyMission() {
    if (this.sandboxActive || this.workshopActive) return;
    const level = this.currentLevel();

    // 若用户在闯关滑轮关卡开启了真实物理导致超量程，给出清晰的科学引导
    if (level.mode === 'pulley' && this.lab.realPhysics) {
      const realEv = evaluatePulley(this.lab);
      if (level.goal?.maxPullForceN !== undefined && realEv.pullForceN > level.goal.maxPullForceN + 1e-4) {
        sound.playWrong();
        this.setFeedback(
          `⚙️ 你当前开启了「真实物理模式」，动滑轮自重与摩擦使实测拉力升至 ${fmtNum(realEv.pullForceN, 2)}N（高于量程 ${level.goal.maxPullForceN}N）。切换回「✨ 理想无摩擦」即可按教材理想模型通关！`,
          'warn',
        );
        return;
      }
    }

    const res = evaluateMission(this.lab, level);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      sound.speak('wrong');
      this.setFeedback(`❌ ${res.feedback}`, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(level.id, stars);
    this.renderStarsHeader();
    this.renderLevelStrip();
    this.predictGate?.reveal();

    sound.playWin();
    sound.speak('win');
    this.spawnConfetti();

    const starText = '⭐'.repeat(stars);
    this.setFeedback(`🎉 ${res.feedback} 获得 ${starText}！`, 'ok');

    this.elCardToggleBtn.hidden = false;
    this.showScienceCard(level.scienceCard, this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入 ⚖️ 三类杠杆工坊');
  }

  showHint() {
    if (this.sandboxActive || this.workshopActive) return;
    this.hintsUsed += 1;
    const level = this.currentLevel();
    sound.playHint();
    sound.speak('hint', level.hint);
    this.setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  }

  showScienceCard(card, nextLabel = '收起原理卡') {
    if (!card) return;
    this.elScienceTitle.textContent = card.title;
    this.elScienceBody.textContent = card.body;
    this.elScienceFormula.textContent = card.formula;
    this.elNextBtn.textContent = nextLabel;
    this.elScienceCard.hidden = false;
  }

  toggleSandboxCard() {
    sound.playClick();
    if (!this.elScienceCard.hidden) {
      this.elScienceCard.hidden = true;
      return;
    }
    if (!this.sandboxActive && !this.workshopActive) {
      const level = this.currentLevel();
      this.showScienceCard(level.scienceCard, this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '进入 ⚖️ 三类杠杆工坊');
      return;
    }
    if (this.workshopActive) {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      this.showScienceCard({
        title: `${ev.tool.icon} ${ev.name} · ${ev.className}`,
        body: `${ev.tool.explanation} ${ev.tool.lifeTip}`,
        formula: `${ev.arrangement} · F₁(${fmtNum(ev.effortForceN)}N) × L₁(${ev.effortArmCm}cm) = F₂(${ev.loadN}N) × L₂(${ev.loadArmCm}cm)`,
      }, '收起原理卡');
      return;
    }
    if (this.sandboxSubMode === 'lever') {
      const ev = evaluateLever(this.lab);
      const info = LEVER_TYPE_INFO[ev.leverType];
      this.showScienceCard({
        title: `当前装置：${info.name}（${info.rule}）`,
        body: `${info.summary} 常见工具：${info.examples}。试着移动支点，观察同一套重物如何在省力、等臂、费力之间转换！`,
        formula: '杠杆平衡条件：F₁ × L₁ = F₂ × L₂',
      }, '收起原理卡');
    } else {
      const ev = evaluatePulley(this.lab);
      const cfg = PULLEY_CONFIGS[this.lab.pulleyType];
      this.showScienceCard({
        title: `当前装置：${cfg.name}（${cfg.ropeSegments} 股承重绳 · ${ev.realPhysics ? '真实物理' : '理想模型'}）`,
        body: ev.realPhysics
          ? `计入动滑轮自重 ${fmtNum(ev.movableWeightN)}N 与轴摩擦 ${fmtNum(ev.frictionForceN, 2)}N，机械效率 η = ${fmtNum(ev.efficiencyPct, 1)}%。增大物重可提高机械效率！`
          : `${cfg.summary} 无论使用哪种理想滑轮组合，省了多少倍的力，拉绳距离就多出多少倍！`,
        formula: ev.realPhysics
          ? 'F = (G物 + G动) / n + f · η = W有用 / W总'
          : `${cfg.rule} · 功守恒：F × s = G × h`,
      }, '收起原理卡');
    }
  }

  spawnConfetti() {
    if (this.reducedMotion) return;
    const colors = ['#f59e0b', '#22c55e', '#0ea5e9', '#ef4444', '#a855f7'];
    this.confetti = [];
    for (let i = 0; i < 42; i++) {
      const angle = (Math.PI * 2 * i) / 42 + Math.random() * 0.25;
      const speed = 90 + Math.random() * 170;
      this.confetti.push({
        x: W * 0.5,
        y: H * 0.38,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 90,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        life: 1.6 + Math.random() * 0.6,
      });
    }
  }

  // ==================== 指针与键盘交互 ====================

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  getFulcrumX() {
    return BEAM_LEFT_X + this.lab.fulcrumPos * BEAM_STEP;
  }

  getPegWorldPos(notch) {
    const fx = this.getFulcrumX();
    const rad = (this.currentTiltDeg * Math.PI) / 180;
    const dx = (notch - this.lab.fulcrumPos) * BEAM_STEP;
    const dy = 10;
    return {
      x: fx + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: FULCRUM_Y + dx * Math.sin(rad) + dy * Math.cos(rad),
    };
  }

  findNearestPeg(x, y, maxDist = 34) {
    let best = null;
    let bestDist = maxDist;
    for (let i = BEAM_MIN_POS; i <= BEAM_MAX_POS; i++) {
      const p = this.getPegWorldPos(i);
      const d = Math.hypot(x - p.x, y - (p.y - 8));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  hitTestFulcrum(x, y) {
    const fx = this.getFulcrumX();
    return Math.abs(x - fx) <= 34 && y >= FULCRUM_Y + 4 && y <= TABLE_Y + 8;
  }

  onCanvasPointerDown(e) {
    const { x, y } = this.getCanvasCoords(e);

    if (this.lab.mode === 'leverTool') {
      if (this.lastToolGeom) {
        this.toolState.autoTarget = null;
        this.dragging = {
          type: 'toolSqueeze',
          startY: y,
          startFrac: this.toolState.squeezeFrac,
        };
        this.canvas.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();

      if (cfg.allowMoveFulcrum && this.hitTestFulcrum(x, y)) {
        this.dragging = { type: 'fulcrum' };
        this.canvas.setPointerCapture?.(e.pointerId);
        return;
      }

      for (let i = this.hitWeights.length - 1; i >= 0; i--) {
        const hw = this.hitWeights[i];
        if (!hw.fixed && x >= hw.x && x <= hw.x + hw.w && y >= hw.y && y <= hw.y + hw.h) {
          this.dragging = {
            type: 'weight',
            weightId: hw.id,
            startX: x,
            startY: y,
            moved: false,
          };
          this.canvas.setPointerCapture?.(e.pointerId);
          return;
        }
      }

      const peg = this.findNearestPeg(x, y, 36);
      if (peg !== null) {
        this.hangWeightAt(peg, this.selectedTrayMass);
      }
      return;
    }

    // 滑轮模式：拖动弹簧测力计拉动起吊
    if (this.scaleHandleRect) {
      const r = this.scaleHandleRect;
      if (x >= r.x - 18 && x <= r.x + r.w + 18 && y >= r.y - 24 && y <= r.y + r.h + 24) {
        this.autoHoistTarget = null;
        this.dragging = {
          type: 'scale',
          startY: y,
          startLiftM: this.lab.liftHeightM,
        };
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    }
  }

  onCanvasPointerMove(e) {
    const { x, y } = this.getCanvasCoords(e);

    if (this.dragging) {
      if (this.dragging.type === 'toolSqueeze') {
        const dy = y - this.dragging.startY;
        const toolId = this.toolState.toolId;
        const dirSign = (toolId === 'wheelbarrow' || toolId === 'fishingRod') ? -1 : 1;
        this.setToolSqueeze(this.dragging.startFrac + (dy * dirSign) / 110);
        return;
      }
      if (this.dragging.type === 'fulcrum') {
        const notch = Math.round((x - BEAM_LEFT_X) / BEAM_STEP);
        this.setFulcrum(notch);
        return;
      }
      if (this.dragging.type === 'weight') {
        if (Math.hypot(x - this.dragging.startX, y - this.dragging.startY) > 10) {
          this.dragging.moved = true;
          const peg = this.findNearestPeg(x, y, 42);
          this.hoverPeg = peg;
        }
        return;
      }
      if (this.dragging.type === 'scale') {
        const cfg = PULLEY_CONFIGS[this.lab.pulleyType];
        const dy = y - this.dragging.startY;
        const dirSign = cfg.pullDir === 'down' ? 1 : -1;
        const nextLift = this.dragging.startLiftM + (dy * dirSign) / 68;
        this.setLiftHeight(nextLift, true);
        return;
      }
    }

    if (this.lab.mode === 'leverTool') {
      this.canvas.style.cursor = 'ns-resize';
      return;
    }

    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();
      this.hoverFulcrum = Boolean(cfg.allowMoveFulcrum && this.hitTestFulcrum(x, y));
      this.hoverWeightId = null;
      for (let i = this.hitWeights.length - 1; i >= 0; i--) {
        const hw = this.hitWeights[i];
        if (!hw.fixed && x >= hw.x && x <= hw.x + hw.w && y >= hw.y && y <= hw.y + hw.h) {
          this.hoverWeightId = hw.id;
          break;
        }
      }
      this.hoverPeg = !this.hoverFulcrum && !this.hoverWeightId ? this.findNearestPeg(x, y, 32) : null;
      this.canvas.style.cursor = (this.hoverFulcrum || this.hoverWeightId || this.hoverPeg !== null)
        ? 'pointer'
        : 'default';
    } else if (this.scaleHandleRect) {
      const r = this.scaleHandleRect;
      const overScale = x >= r.x - 14 && x <= r.x + r.w + 14 && y >= r.y - 18 && y <= r.y + r.h + 18;
      this.canvas.style.cursor = overScale ? 'ns-resize' : 'default';
    }
  }

  onCanvasPointerUp(e) {
    if (!this.dragging) return;
    const drag = this.dragging;
    this.dragging = null;

    if (drag.type === 'weight') {
      if (!drag.moved) {
        this.removeWeightById(drag.weightId);
      } else {
        const { x, y } = this.getCanvasCoords(e);
        const targetPeg = this.findNearestPeg(x, y, 46);
        const w = this.lab.weights.find((item) => item.id === drag.weightId && !item.fixed);
        if (w && targetPeg !== null && targetPeg !== this.lab.fulcrumPos) {
          const stacked = this.lab.weights.filter((item) => item.pos === targetPeg && item.id !== w.id).length;
          if (stacked < 4) {
            w.pos = targetPeg;
            if (this.sandboxActive) {
              w.role = targetPeg < this.lab.fulcrumPos ? 'load' : 'effort';
            }
            this.selectedPeg = targetPeg;
            sound.playWeightClink(w.massN);
            this.onLeverChanged();
          }
        }
      }
      this.hoverPeg = null;
    }
  }

  onKeyDown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      const cur = this.timeController?.getState();
      if (cur) this.timeController.setPaused(!cur.paused);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.solved && !this.sandboxActive && !this.workshopActive && this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1);
      } else if (!this.sandboxActive && !this.workshopActive) {
        this.verifyMission();
      }
      return;
    }

    if (this.lab.mode === 'leverTool') {
      if (e.key >= '1' && e.key <= '6') {
        const tool = LEVER_CLASS_TOOLS[Number(e.key) - 1];
        if (tool) {
          e.preventDefault();
          this.loadWorkshop(tool.id);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.setToolEffortArm(this.toolState.effortArmCm - 2);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.setToolEffortArm(this.toolState.effortArmCm + 2);
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        this.toolState.autoTarget = this.toolState.squeezeFrac < 0.85 ? 1 : 0;
      }
      return;
    }

    if (this.lab.mode === 'lever') {
      const cfg = this.getActiveConfig();
      const fulcrumOnly = Boolean(cfg.allowMoveFulcrum && (!cfg.tray || cfg.tray.length === 0));

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (fulcrumOnly) {
          this.setFulcrum(this.lab.fulcrumPos - 1);
        } else {
          this.selectedPeg = clamp(this.selectedPeg - 1, BEAM_MIN_POS, BEAM_MAX_POS);
          this.updatePegReadout();
          this.renderCanvas();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (fulcrumOnly) {
          this.setFulcrum(this.lab.fulcrumPos + 1);
        } else {
          this.selectedPeg = clamp(this.selectedPeg + 1, BEAM_MIN_POS, BEAM_MAX_POS);
          this.updatePegReadout();
          this.renderCanvas();
        }
      } else if (e.key === '[') {
        e.preventDefault();
        this.setFulcrum(this.lab.fulcrumPos - 1);
      } else if (e.key === ']') {
        e.preventDefault();
        this.setFulcrum(this.lab.fulcrumPos + 1);
      } else if (e.key === ' ' || e.code === 'Space') {
        if (!fulcrumOnly) {
          e.preventDefault();
          this.hangWeightAt(this.selectedPeg, this.selectedTrayMass);
        }
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        this.removeLastUserWeight();
      }
    } else {
      const cfg = this.getActiveConfig();
      const list = cfg.availablePulleys || ['fixed', 'movable', 'block2', 'block3', 'block4'];
      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        if (list[idx]) {
          e.preventDefault();
          this.setPulleyType(list[idx]);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.autoHoistTarget = null;
        this.setLiftHeight(this.lab.liftHeightM + 0.25, true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        this.autoHoistTarget = null;
        this.setLiftHeight(this.lab.liftHeightM - 0.25, true);
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        this.triggerAutoHoist(this.lab.liftHeightM < this.lab.targetLiftM ? this.lab.targetLiftM : 0);
      }
    }
  }

  // ==================== 动画主循环（接入 TimeController 倍速/暂停/单步） ====================

  stepSimulation(dt) {
    if (dt <= 0) return;
    this.time += dt;

    if (this.lab.mode === 'lever') {
      const ev = evaluateLever(this.lab);
      if (this.reducedMotion) {
        this.currentTiltDeg = ev.tiltAngleDeg;
      } else {
        this.currentTiltDeg += (ev.tiltAngleDeg - this.currentTiltDeg) * Math.min(1, dt * 10);
        if (Math.abs(ev.tiltAngleDeg - this.currentTiltDeg) < 0.03) {
          this.currentTiltDeg = ev.tiltAngleDeg;
        }
      }
    } else if (this.lab.mode === 'pulley') {
      if (this.autoHoistTarget !== null) {
        const diff = this.autoHoistTarget - this.lab.liftHeightM;
        if (Math.abs(diff) <= 0.04) {
          this.setLiftHeight(this.autoHoistTarget, true);
          this.autoHoistTarget = null;
        } else {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.45);
          this.setLiftHeight(this.lab.liftHeightM + step, true);
        }
      }
      if (this.overloadShake > 0) {
        this.overloadShake = Math.max(0, this.overloadShake - dt);
      }
    } else if (this.lab.mode === 'leverTool') {
      if (this.toolState.autoTarget !== null) {
        const diff = this.toolState.autoTarget - this.toolState.squeezeFrac;
        if (Math.abs(diff) <= 0.03) {
          this.setToolSqueeze(this.toolState.autoTarget);
          this.toolState.autoTarget = null;
        } else {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.35);
          this.setToolSqueeze(this.toolState.squeezeFrac + step);
        }
      }
    }

    if (this.confetti.length > 0) {
      for (const p of this.confetti) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
        p.rot += p.vrot * dt;
        p.life -= dt;
      }
      this.confetti = this.confetti.filter((p) => p.life > 0);
    }
  }

  startLoop() {
    const tick = (ts) => {
      const rawDt = this.lastFrame ? Math.min(0.05, (ts - this.lastFrame) / 1000) : 0.016;
      this.lastFrame = ts;
      const dt = this.timeController ? this.timeController.effectiveDt(rawDt) : rawDt;

      if (dt > 0) {
        this.stepSimulation(dt);
      }
      this.renderCanvas();
      if (this.probe?.isEnabled()) {
        this.probe.refresh();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  // ==================== Canvas 绘制总调度 ====================

  renderCanvas() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    if (this.lab.mode === 'lever') {
      this.drawLeverWorkbench(ctx);
    } else if (this.lab.mode === 'pulley') {
      this.drawPulleyTreehouse(ctx);
    } else {
      const ev = evaluateLeverTool(this.toolState.toolId, this.toolState);
      this.lastToolGeom = drawLeverToolStage(ctx, ev, {
        W,
        H,
        showOverlay: this.showOverlay,
        time: this.time,
        reducedMotion: this.reducedMotion,
        ghostSnap: this.ghostSnapshot,
      });
    }

    // 探针激光辅助标线
    if (this.probe?.isEnabled()) {
      this.drawProbeSightline(ctx);
    }

    // 通关礼花
    for (const p of this.confetti) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
  }

  drawProbeSightline(ctx) {
    const pos = this.probe.getNormPos();
    const px = pos.nx * W;
    const py = pos.ny * H;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    if (this.lab.mode === 'lever') {
      const fx = this.getFulcrumX();
      ctx.beginPath();
      ctx.moveTo(fx, FULCRUM_Y);
      ctx.lineTo(px, py);
      ctx.stroke();
    } else if (this.lab.mode === 'leverTool' && this.lastToolGeom) {
      ctx.beginPath();
      ctx.moveTo(this.lastToolGeom.fulcrum.x, this.lastToolGeom.fulcrum.y);
      ctx.lineTo(px, py);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 杠杆实验台绘制 ====================

  drawLeverWorkbench(ctx) {
    const cfg = this.getActiveConfig();
    const ev = evaluateLever(this.lab);
    const fx = this.getFulcrumX();
    const rad = (this.currentTiltDeg * Math.PI) / 180;
    const isRealBalanced = ev.balanced && ev.leftTorque > 0 && ev.rightTorque > 0;

    // 1. 洁净精密实验室背景
    const bg = ctx.createLinearGradient(0, 0, 0, TABLE_Y);
    if (cfg.scene === 'fishingRod') {
      bg.addColorStop(0, '#e0f2fe');
      bg.addColorStop(1, '#f0f9ff');
    } else if (cfg.scene === 'rockPry') {
      bg.addColorStop(0, '#f8fafc');
      bg.addColorStop(1, '#ecfccb');
    } else {
      bg.addColorStop(0, '#f8fbff');
      bg.addColorStop(1, '#eef4fa');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 浅色精密毫米工程网格
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.055)';
    ctx.lineWidth = 1;
    for (let gx = 30; gx < W; gx += 25) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, TABLE_Y);
      ctx.stroke();
    }
    for (let gy = 36; gy < TABLE_Y; gy += 25) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }

    // 场景装饰（钓鱼河面）
    if (cfg.scene === 'fishingRod') {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(0, TABLE_Y - 14, 210, 20);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const wx = 20 + i * 44 + (this.reducedMotion ? 0 : Math.sin(this.time * 2 + i) * 5);
        ctx.beginPath();
        ctx.arc(wx, TABLE_Y - 4, 14, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
    }

    // 2. 精密实验台面
    const tableGrad = ctx.createLinearGradient(0, TABLE_Y, 0, H);
    tableGrad.addColorStop(0, '#334155');
    tableGrad.addColorStop(0.14, '#1e293b');
    tableGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = tableGrad;
    ctx.fillRect(0, TABLE_Y, W, H - TABLE_Y);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, TABLE_Y, W, 3);

    // 支点移动滑轨（若允许移动支点）
    if (cfg.allowMoveFulcrum) {
      const [fMin, fMax] = cfg.fulcrumRange || [1, 9];
      const rx1 = BEAM_LEFT_X + fMin * BEAM_STEP;
      const rx2 = BEAM_LEFT_X + fMax * BEAM_STEP;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.2;
      roundRectPath(ctx, rx1 - 16, TABLE_Y + 10, rx2 - rx1 + 32, 12, 6);
      ctx.fill();
      ctx.stroke();
      for (let i = fMin; i <= fMax; i++) {
        const tx = BEAM_LEFT_X + i * BEAM_STEP;
        ctx.fillStyle = i === this.lab.fulcrumPos ? '#fbbf24' : '#64748b';
        ctx.beginPath();
        ctx.arc(tx, TABLE_Y + 16, i === this.lab.fulcrumPos ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 顶部 OLED 信息角标（左力矩 / 杠杆类型 / 右力矩）
    this.drawLeverHUD(ctx, ev, isRealBalanced);

    // 4. 实时力矩弧线与力臂标注
    if (this.showOverlay) {
      this.drawTorqueOverlay(ctx, ev, fx, isRealBalanced);
    }

    // 4.5 定格对照幽灵木杆虚影
    if (this.ghostSnapshot && this.ghostSnapshot.mode === 'lever') {
      this.drawGhostLeverBeam(ctx, this.ghostSnapshot);
    }

    // 5. 金色三角形支点
    this.drawFulcrum(ctx, fx, cfg.allowMoveFulcrum);

    // 6. 旋转的刻度木杆与钉扣
    this.drawLeverBeam(ctx, fx, rad, isRealBalanced);

    // 7. 垂直悬挂的所有钩码
    this.drawHangingWeights(ctx, fx, rad);
  }

  drawGhostLeverBeam(ctx, snap) {
    const gfx = BEAM_LEFT_X + snap.fulcrumPos * BEAM_STEP;
    const grad = (snap.tiltAngleDeg * Math.PI) / 180;
    ctx.save();
    ctx.translate(gfx, FULCRUM_Y);
    ctx.rotate(grad);
    const leftLocal = (BEAM_MIN_POS - snap.fulcrumPos) * BEAM_STEP - 20;
    const rightLocal = (BEAM_MAX_POS - snap.fulcrumPos) * BEAM_STEP + 20;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    roundRectPath(ctx, leftLocal, -10, rightLocal - leftLocal, 20, 9);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, 16, 298, 205, 22, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`📌 定格：支点${snap.fulcrumPos} · MA ${fmtNum(snap.ma, 2)}×`, 24, 313);
    ctx.restore();
  }

  drawLeverHUD(ctx, ev, isRealBalanced) {
    // 左侧阻力矩 OLED 胶囊
    ctx.fillStyle = 'rgba(15, 28, 46, 0.94)';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 16, 14, 186, 44, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fdba74';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('左侧（阻力侧）力矩', 27, 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14.5px ui-monospace, Menlo, monospace';
    ctx.fillText(`${fmtNum(ev.leftTorque)} N·格`, 27, 49);

    // 中央杠杆类型胶囊
    const info = LEVER_TYPE_INFO[ev.leverType];
    ctx.fillStyle = isRealBalanced ? '#14532d' : 'rgba(15, 28, 46, 0.94)';
    ctx.strokeStyle = isRealBalanced ? '#4ade80' : '#38bdf8';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 218, 14, 224, 44, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isRealBalanced ? '#86efac' : '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isRealBalanced ? `✨ 水平平衡 · ${info.name}` : `${info.badge}（${info.rule}）`,
      330,
      32,
    );
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 11px ui-monospace, Menlo, monospace';
    ctx.fillText(
      `L₂=${fmtNum(ev.loadArm)}格 · L₁=${fmtNum(ev.effortArm)}格 · MA ${fmtNum(ev.mechanicalAdvantage, 2)}×`,
      330,
      49,
    );

    // 右侧动力矩 OLED 胶囊
    ctx.fillStyle = 'rgba(15, 28, 46, 0.94)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, 458, 14, 186, 44, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('右侧（动力侧）力矩', 633, 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14.5px ui-monospace, Menlo, monospace';
    ctx.fillText(`${fmtNum(ev.rightTorque)} N·格`, 633, 49);
  }

  drawTorqueOverlay(ctx, ev, fx, isRealBalanced) {
    const arcR = 46;
    if (ev.leftTorque > 0) {
      ctx.save();
      ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#ea580c';
      ctx.lineWidth = clamp(2 + ev.leftTorque * 0.14, 2.5, 5.5);
      ctx.beginPath();
      ctx.arc(fx, FULCRUM_Y, arcR, Math.PI * 0.78, Math.PI * 1.24);
      ctx.stroke();
      const ax = fx + Math.cos(Math.PI * 0.78) * arcR;
      const ay = FULCRUM_Y + Math.sin(Math.PI * 0.78) * arcR;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 7, ay - 6);
      ctx.lineTo(ax + 4, ay - 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (ev.rightTorque > 0) {
      ctx.save();
      ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#0284c7';
      ctx.lineWidth = clamp(2 + ev.rightTorque * 0.14, 2.5, 5.5);
      ctx.beginPath();
      ctx.arc(fx, FULCRUM_Y, arcR, -Math.PI * 0.24, Math.PI * 0.22);
      ctx.stroke();
      const ax = fx + Math.cos(Math.PI * 0.22) * arcR;
      const ay = FULCRUM_Y + Math.sin(Math.PI * 0.22) * arcR;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 7, ay - 6);
      ctx.lineTo(ax - 4, ay - 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const dimY = 100;
    const leftWeights = this.lab.weights.filter((w) => w.pos < this.lab.fulcrumPos);
    const rightWeights = this.lab.weights.filter((w) => w.pos > this.lab.fulcrumPos);

    if (leftWeights.length > 0) {
      const avgLeftPos = this.lab.fulcrumPos - ev.loadArm;
      const lx = BEAM_LEFT_X + avgLeftPos * BEAM_STEP;
      this.drawArmBracket(ctx, lx, fx, dimY, '#ea580c', `阻力臂 L₂=${fmtNum(ev.loadArm)}格`);
    }
    if (rightWeights.length > 0) {
      const avgRightPos = this.lab.fulcrumPos + ev.effortArm;
      const rx = BEAM_LEFT_X + avgRightPos * BEAM_STEP;
      this.drawArmBracket(ctx, fx, rx, dimY, '#0284c7', `动力臂 L₁=${fmtNum(ev.effortArm)}格`);
    }
  }

  drawArmBracket(ctx, x1, x2, y, color, label) {
    if (Math.abs(x2 - x1) < 12) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y + 6);
    ctx.lineTo(x1, y - 4);
    ctx.lineTo(x2, y - 4);
    ctx.lineTo(x2, y + 6);
    ctx.stroke();
    ctx.setLineDash([]);

    const mid = (x1 + x2) * 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    const textW = Math.max(86, label.length * 9.5 + 14);
    roundRectPath(ctx, mid - textW / 2, y - 22, textW, 18, 9);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, mid, y - 9);
    ctx.restore();
  }

  drawFulcrum(ctx, fx, movable) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(fx, TABLE_Y + 2, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    const triGrad = ctx.createLinearGradient(fx - 26, FULCRUM_Y + 8, fx + 26, TABLE_Y);
    triGrad.addColorStop(0, this.hoverFulcrum ? '#fde047' : '#fbbf24');
    triGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = triGrad;
    ctx.strokeStyle = this.hoverFulcrum || this.dragging?.type === 'fulcrum' ? '#7c2d12' : '#92400e';
    ctx.lineWidth = this.hoverFulcrum ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(fx, FULCRUM_Y + 6);
    ctx.lineTo(fx - 28, TABLE_Y);
    ctx.lineTo(fx + 28, TABLE_Y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fffbeb';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('支点 O', fx, TABLE_Y - 26);

    if (movable) {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.fillText('◀ 拖动 ▶', fx, TABLE_Y - 10);
    }
    ctx.restore();
  }

  drawLeverBeam(ctx, fx, rad, isRealBalanced) {
    ctx.save();
    ctx.translate(fx, FULCRUM_Y);
    ctx.rotate(rad);

    const leftLocal = (BEAM_MIN_POS - this.lab.fulcrumPos) * BEAM_STEP - 22;
    const rightLocal = (BEAM_MAX_POS - this.lab.fulcrumPos) * BEAM_STEP + 22;
    const barW = rightLocal - leftLocal;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    roundRectPath(ctx, leftLocal, -5, barW, 24, 10);
    ctx.fill();

    const wood = ctx.createLinearGradient(0, -11, 0, 11);
    wood.addColorStop(0, '#fcd34d');
    wood.addColorStop(0.48, '#d97706');
    wood.addColorStop(1, '#92400e');
    ctx.fillStyle = wood;
    ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#78350f';
    ctx.lineWidth = isRealBalanced ? 3 : 2;
    roundRectPath(ctx, leftLocal, -11, barW, 22, 10);
    ctx.fill();
    ctx.stroke();

    const cfg = this.getActiveConfig();
    const showPegFocus = this.sandboxActive || (Array.isArray(cfg.tray) && cfg.tray.length > 0);
    for (let i = BEAM_MIN_POS; i <= BEAM_MAX_POS; i++) {
      const lx = (i - this.lab.fulcrumPos) * BEAM_STEP;
      const isFulcrum = i === this.lab.fulcrumPos;
      const isSelected = showPegFocus && (i === this.selectedPeg || i === this.hoverPeg);

      if (isSelected && !isFulcrum) {
        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(lx, 0, 15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (!isFulcrum) {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lx, 13, 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = isFulcrum ? '#16a34a' : (isSelected ? '#1d4ed8' : '#fffbeb');
      ctx.beginPath();
      ctx.arc(lx, 0, isFulcrum ? 8.5 : 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isFulcrum ? '#14532d' : '#78350f';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isFulcrum || isSelected ? '#ffffff' : '#78350f';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i), lx, 3.5);

      if (this.showOverlay && !isFulcrum) {
        const dist = Math.abs(i - this.lab.fulcrumPos);
        ctx.fillStyle = 'rgba(44, 65, 92, 0.78)';
        ctx.font = 'bold 9.5px ui-monospace, Menlo, sans-serif';
        ctx.fillText(`${dist}`, lx, -15);
      }
    }

    // 水平气泡仪
    ctx.fillStyle = isRealBalanced ? '#dcfce7' : '#f1f5f9';
    ctx.strokeStyle = isRealBalanced ? '#16a34a' : '#64748b';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, -24, -27, 48, 12, 6);
    ctx.fill();
    ctx.stroke();
    const bubbleOffset = clamp(-this.currentTiltDeg * 0.9, -15, 15);
    ctx.fillStyle = isRealBalanced ? '#22c55e' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(bubbleOffset, -21, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  drawHangingWeights(ctx) {
    this.hitWeights = [];
    const byPos = new Map();
    for (const w of this.lab.weights) {
      if (!byPos.has(w.pos)) byPos.set(w.pos, []);
      byPos.get(w.pos).push(w);
    }

    for (const [pos, group] of byPos.entries()) {
      const anchor = this.getPegWorldPos(pos);
      let curY = anchor.y + 4;

      for (const w of group) {
        const isSpecial = Boolean(w.icon);
        const boxW = isSpecial ? 52 : clamp(32 + w.massN * 1.6, 34, 48);
        const boxH = isSpecial ? 42 : clamp(28 + w.massN * 1.1, 30, 40);

        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(anchor.x, curY - 4);
        ctx.lineTo(anchor.x, curY + 8);
        ctx.stroke();

        const topY = curY + 8;
        const leftX = anchor.x - boxW / 2;

        if (w.icon === 'rock') {
          this.drawRockWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'chest') {
          this.drawChestWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'basket') {
          this.drawBasketWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'cap') {
          this.drawCapWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else if (w.icon === 'fish') {
          this.drawFishWeight(ctx, anchor.x, topY, boxW, boxH, w);
        } else {
          this.drawStandardWeight(ctx, leftX, topY, boxW, boxH, w);
        }

        this.hitWeights.push({
          id: w.id,
          fixed: Boolean(w.fixed),
          x: leftX,
          y: topY,
          w: boxW,
          h: boxH,
        });

        if (!w.fixed && this.hoverWeightId === w.id) {
          ctx.fillStyle = '#dc2626';
          ctx.beginPath();
          ctx.arc(leftX + boxW - 2, topY + 2, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('✕', leftX + boxW - 2, topY + 5.5);
        }

        curY = topY + boxH + 4;
      }

      if (this.showOverlay && pos !== this.lab.fulcrumPos) {
        const arm = Math.abs(pos - this.lab.fulcrumPos);
        const totalMass = group.reduce((s, item) => s + item.massN, 0);
        const t = totalMass * arm;
        const badgeY = Math.min(TABLE_Y - 12, curY + 12);
        const text = `${fmtNum(totalMass)}×${arm}=${fmtNum(t)}`;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        roundRectPath(ctx, anchor.x - 32, badgeY - 11, 64, 16, 8);
        ctx.fill();
        ctx.fillStyle = pos < this.lab.fulcrumPos ? '#c2410c' : '#0369a1';
        ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(text, anchor.x, badgeY + 1);
      }
    }
  }

  drawStandardWeight(ctx, x, y, w, h, item) {
    const isLoad = item.role ? item.role === 'load' : Boolean(item.fixed);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    if (isLoad) {
      g.addColorStop(0, '#fb923c');
      g.addColorStop(1, '#c2410c');
    } else {
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(1, '#1d4ed8');
    }
    ctx.fillStyle = g;
    ctx.strokeStyle = isLoad ? '#7c2d12' : '#1e3a8a';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 5, y + 4, w - 10, 4);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, x + w / 2, y + h / 2 + 5);
  }

  drawRockWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, y + 10);
    ctx.lineTo(cx - 10, y);
    ctx.lineTo(cx + 14, y + 3);
    ctx.lineTo(cx + 25, y + 16);
    ctx.lineTo(cx + 20, y + h);
    ctx.lineTo(cx - 18, y + h);
    ctx.lineTo(cx - 26, y + 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(cx - 10, y + 4);
    ctx.lineTo(cx + 10, y + 7);
    ctx.lineTo(cx + 4, y + 16);
    ctx.lineTo(cx - 14, y + 14);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 10);
  }

  drawChestWeight(ctx, cx, y, w, h, item) {
    const x = cx - w / 2;
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x, y + 14, w, 6);
    ctx.fillRect(cx - 5, y + 11, 10, 12);

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 6);
  }

  drawBasketWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(cx - 10, y + 9, 8, 0, Math.PI * 2);
    ctx.arc(cx + 9, y + 9, 8, 0, Math.PI * 2);
    ctx.arc(cx, y + 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 24, y + 12);
    ctx.lineTo(cx + 24, y + 12);
    ctx.lineTo(cx + 18, y + h);
    ctx.lineTo(cx - 18, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h - 8);
  }

  drawCapWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#fca5a5';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx, y + h / 2 + 4);
  }

  drawFishWeight(ctx, cx, y, w, h, item) {
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx - 3, y + h / 2, 20, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 15, y + h / 2);
    ctx.lineTo(cx + 26, y + h / 2 - 10);
    ctx.lineTo(cx + 26, y + h / 2 + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 13, y + h / 2 - 3, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx - 14, y + h / 2 - 3, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${fmtNum(item.massN)}N`, cx + 1, y + h / 2 + 4);
  }

  // ==================== 滑轮树屋升降机绘制 ====================

  drawPulleyTreehouse(ctx) {
    const ev = evaluatePulley(this.lab);
    const liftFrac = clamp(this.lab.liftHeightM / Math.max(0.1, this.lab.targetLiftM), 0, 1);
    const basketY = GROUND_BASKET_Y - liftFrac * (GROUND_BASKET_Y - TOP_BASKET_Y);
    const basketTop = basketY - 22;
    const overloaded = !this.sandboxActive && ev.pullForceN > this.lab.maxScaleN + 1e-4;
    const reachedTop = liftFrac >= 0.99;

    // 1. 森林晴空背景
    const sky = ctx.createLinearGradient(0, 0, 0, 344);
    sky.addColorStop(0, '#bae6fd');
    sky.addColorStop(0.6, '#e0f2fe');
    sky.addColorStop(1, '#f8fafc');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const cloudDrift = this.reducedMotion ? 0 : (this.time * 8) % 80;
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    this.drawCloud(ctx, 210 + cloudDrift * 0.4, 34, 0.85);
    this.drawCloud(ctx, 430 - cloudDrift * 0.3, 44, 0.72);

    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.ellipse(360, 355, 290, 48, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    const grass = ctx.createLinearGradient(0, 342, 0, H);
    grass.addColorStop(0, '#4ade80');
    grass.addColorStop(1, '#15803d');
    ctx.fillStyle = grass;
    ctx.fillRect(0, 342, W, H - 342);

    // 2. 树屋
    this.drawTreehouse(ctx, reachedTop, liftFrac);

    // 3. 顶部起吊横梁
    const beamWidth = ev.pulleyType === 'movable' ? 186 : 248;
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 88, PULLEY_BEAM_Y - 12, beamWidth, 16, 6);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(106, PULLEY_BEAM_Y + 46);
    ctx.lineTo(156, PULLEY_BEAM_Y + 4);
    ctx.stroke();

    // 4. 高度标尺
    this.drawHeightRuler(ctx, liftFrac, basketY);

    // 4.5 定格对照幽灵吊篮高度线
    if (this.ghostSnapshot && this.ghostSnapshot.mode === 'pulley') {
      const gFrac = clamp(this.ghostSnapshot.liftHeightM / Math.max(0.1, this.lab.targetLiftM), 0, 1);
      const gy = GROUND_BASKET_Y - gFrac * (GROUND_BASKET_Y - TOP_BASKET_Y);
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(186, gy + 22);
      ctx.lineTo(310, gy + 22);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
      roundRectPath(ctx, 198, 12, 232, 22, 7);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        `📌 定格(${this.ghostSnapshot.name}) F=${fmtNum(this.ghostSnapshot.pullForceN, 2)}N · η=${fmtNum(this.ghostSnapshot.efficiencyPct, 1)}%`,
        205,
        27,
      );
      ctx.restore();
    }

    // 5. 滑轮组、绳段缓存（供探针采样）与精密手拉弹簧测力计
    this.lastRopeSegments = [];
    this.drawPulleyRigAndScale(ctx, ev, basketTop, liftFrac, overloaded);

    // 6. 动物吊篮
    this.drawAnimalBasket(ctx, 250, basketY, ev.loadN, reachedTop);

    // 7. 右侧 OLED 实时力学与效率仪表板
    this.drawPulleyTelemetry(ctx, ev, overloaded);
  }

  drawCloud(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.arc(18, -5, 22, 0, Math.PI * 2);
    ctx.arc(38, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawTreehouse(ctx, reachedTop) {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(28, 86, 74, 266);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(42, 86, 22, 266);

    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(46, 76, 48, 0, Math.PI * 2);
    ctx.arc(98, 60, 44, 0, Math.PI * 2);
    ctx.arc(20, 122, 34, 0, Math.PI * 2);
    ctx.fill();

    const platY = TOP_BASKET_Y + 26;
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 16, platY, 152, 16, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, 28, platY - 78, 108, 78, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(18, platY - 74);
    ctx.lineTo(82, platY - 122);
    ctx.lineTo(146, platY - 74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = reachedTop ? '#fde047' : '#bae6fd';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(82, platY - 40, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = reachedTop ? '#16a34a' : '#b45309';
    roundRectPath(ctx, 34, platY + 20, 118, 22, 11);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      reachedTop ? '🎉 到达树屋啦！' : `🏠 树屋目标 ${this.lab.targetLiftM.toFixed(0)}m`,
      93,
      platY + 35,
    );
  }

  drawHeightRuler(ctx, liftFrac, basketY) {
    const rx = 186;
    const y0 = GROUND_BASKET_Y + 22;
    const y1 = TOP_BASKET_Y + 22;

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, y0);
    ctx.lineTo(rx, y1);
    ctx.stroke();

    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rx, y0);
    ctx.lineTo(rx, basketY + 22);
    ctx.stroke();

    const steps = Math.round(this.lab.targetLiftM);
    for (let i = 0; i <= steps; i++) {
      const ty = y0 - (i / steps) * (y0 - y1);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rx - 5, ty);
      ctx.lineTo(rx + 5, ty);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = 'bold 10.5px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${i}m`, rx - 8, ty + 4);
    }
  }

  drawRopeSegment(ctx, x1, y1, x2, y2, dirSign = 1, badgeNum = null, isFreeEnd = false) {
    this.lastRopeSegments.push({ x1, y1, x2, y2, segNum: badgeNum, isFreeEnd });

    ctx.save();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -this.ropeOffset * dirSign;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (badgeNum && this.showOverlay) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      ctx.fillStyle = '#1d4ed8';
      ctx.beginPath();
      ctx.arc(mx, my, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(badgeNum), mx, my + 3.5);
    }
    ctx.restore();
  }

  drawPulleyWheel(ctx, cx, cy, r, spinDir = 1, isFixed = true) {
    ctx.save();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    if (isFixed) {
      ctx.beginPath();
      ctx.moveTo(cx, PULLEY_BEAM_Y + 4);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    }

    ctx.fillStyle = isFixed ? '#cbd5e1' : '#fcd34d';
    ctx.strokeStyle = isFixed ? '#334155' : '#92400e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.wheelAngle * spinDir);
    ctx.strokeStyle = isFixed ? '#475569' : '#b45309';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3));
      ctx.lineTo(-Math.cos(a) * (r - 3), -Math.sin(a) * (r - 3));
      ctx.stroke();
    }
    ctx.restore();

    // 真实物理模式：轴心摩擦微热环
    if (this.lab.realPhysics && this.lab.frictionCoeff > 0.005) {
      const glow = 0.25 + (this.reducedMotion ? 0.15 : Math.abs(Math.sin(this.time * 4)) * 0.25);
      ctx.fillStyle = `rgba(234, 88, 12, ${glow.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawPulleyRigAndScale(ctx, ev, basketTop, liftFrac, overloaded) {
    const type = ev.pulleyType;
    const shakeX = this.overloadShake > 0 && !this.reducedMotion
      ? Math.sin(this.time * 55) * 4 * this.overloadShake
      : 0;

    let freeStartX = 294;
    let freeStartY = 88;
    let scaleX = 414 + shakeX;
    let scaleY = 148 + liftFrac * 78;
    let movableLabelY = basketTop - 26;

    if (type === 'fixed') {
      const wx = 272;
      const wy = 88;
      const r = 22;
      this.drawRopeSegment(ctx, 250, basketTop, 250, wy, 1, 1, false);
      freeStartX = wx + r;
      freeStartY = wy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null, true);
      this.drawPulleyWheel(ctx, wx, wy, r, 1, true);
    } else if (type === 'movable') {
      const my = basketTop - 26;
      movableLabelY = my;
      const r = 20;
      scaleX = 342 + shakeX;
      scaleY = 152 - liftFrac * 92;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(230, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 230, PULLEY_BEAM_Y + 4, 230, my, -1, 1, false);
      this.drawRopeSegment(ctx, 270, my, scaleX, scaleY + 94, 1, 2, true);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      this.drawPulleyWheel(ctx, 250, my, r, -1, false);
    } else if (type === 'block2') {
      const fy = 86;
      const my = basketTop - 26;
      movableLabelY = my;
      const r = 18;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(232, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 232, PULLEY_BEAM_Y + 4, 232, my, -1, 1, false);
      this.drawRopeSegment(ctx, 268, my, 268, fy, 1, 2, false);
      freeStartX = 286 + r;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null, true);
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      this.drawPulleyWheel(ctx, 286, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 250, my, r, -1, false);
    } else if (type === 'block3') {
      const fy = 86;
      const my = basketTop - 28;
      movableLabelY = my;
      const r = 15;
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(220, my - 16);
      ctx.lineTo(260, my - 16);
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      this.drawRopeSegment(ctx, 224, my - 16, 224, fy, 1, 1, false);
      this.drawRopeSegment(ctx, 250, fy, 245, my, -1, 2, false);
      this.drawRopeSegment(ctx, 275, my, 275, fy, 1, 3, false);
      freeStartX = 305;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null, true);
      this.drawPulleyWheel(ctx, 239, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 290, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 260, my, r, -1, false);
    } else {
      const fy = 86;
      const my = basketTop - 26;
      movableLabelY = my;
      const r = 14;
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(228, my);
      ctx.lineTo(272, my);
      ctx.moveTo(250, my);
      ctx.lineTo(250, basketTop);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(214, PULLEY_BEAM_Y + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this.drawRopeSegment(ctx, 214, PULLEY_BEAM_Y + 4, 214, my, -1, 1, false);
      this.drawRopeSegment(ctx, 242, my, 234, fy, 1, 2, false);
      this.drawRopeSegment(ctx, 262, fy, 258, my, -1, 3, false);
      this.drawRopeSegment(ctx, 286, my, 282, fy, 1, 4, false);
      freeStartX = 310;
      freeStartY = fy;
      this.drawRopeSegment(ctx, freeStartX, freeStartY, scaleX, scaleY - 5, 1, null, true);
      this.drawPulleyWheel(ctx, 248, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 296, fy, r, 1, true);
      this.drawPulleyWheel(ctx, 228, my, r, -1, false);
      this.drawPulleyWheel(ctx, 272, my, r, -1, false);
    }

    // 真实物理模式：标注动滑轮自重 G动
    if (ev.realPhysics && ev.movableWeightN > 0 && this.showOverlay) {
      ctx.save();
      ctx.fillStyle = 'rgba(180, 83, 9, 0.92)';
      roundRectPath(ctx, 292, movableLabelY - 10, 74, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 10px ui-monospace, Menlo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`G动=${fmtNum(ev.movableWeightN, 1)}N`, 329, movableLabelY + 2.5);
      ctx.restore();
    }

    // 绘制升级版精密手拉弹簧测力计（含理想参考虚线、3D 线圈与手拉柄）
    this.scaleHandleRect = drawPrecisionSpringDynamometer(ctx, {
      cx: scaleX,
      topY: scaleY,
      forceN: ev.pullForceN,
      maxN: this.lab.maxScaleN,
      idealForceN: ev.realPhysics ? ev.idealPullForceN : null,
      pullDir: ev.pullDir,
      overloaded,
      compact: false,
      showHand: true,
      pulling: this.dragging?.type === 'scale' || this.autoHoistTarget !== null,
      time: this.time,
      reducedMotion: this.reducedMotion,
    });
  }

  drawAnimalBasket(ctx, cx, cy, loadN, reachedTop) {
    ctx.save();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx - 26, cy + 4);
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx + 26, cy + 4);
    ctx.stroke();

    const bounce = reachedTop && !this.reducedMotion ? Math.sin(this.time * 7) * 3 : 0;
    const ay = cy - 4 + bounce;

    if (this.lab.animal === 'squirrel') {
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(cx - 12, ay + 2, 10, 0, Math.PI * 2);
      ctx.arc(cx + 12, ay + 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.arc(cx, ay - 6, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(cx - 5, ay - 8, 2.3, 0, Math.PI * 2);
      ctx.arc(cx + 5, ay - 8, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.lab.animal === 'elephant') {
      const earFlap = !this.reducedMotion ? Math.sin(this.time * 5) * 2.5 : 0;
      ctx.fillStyle = '#60a5fa';
      ctx.beginPath();
      ctx.ellipse(cx - 20, ay - 6 + earFlap, 11, 14, -0.2, 0, Math.PI * 2);
      ctx.ellipse(cx + 20, ay - 6 + earFlap, 11, 14, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#93c5fd';
      ctx.beginPath();
      ctx.arc(cx, ay - 6, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, ay - 1);
      ctx.quadraticCurveTo(cx + 4, ay + 12, cx + 13, ay + 6);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(cx - 6, ay - 9, 2.5, 0, Math.PI * 2);
      ctx.arc(cx + 6, ay - 9, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const scale = this.lab.animal === 'bigPanda' ? 1.16 : 1;
      ctx.save();
      ctx.translate(cx, ay - 5);
      ctx.scale(scale, scale);
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(15, 10);
      ctx.lineTo(22, -16);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-12, -13, 6.5, 0, Math.PI * 2);
      ctx.arc(12, -13, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(-6, -2, 4.2, 5.2, -0.25, 0, Math.PI * 2);
      ctx.ellipse(6, -2, 4.2, 5.2, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-6, -3, 1.4, 0, Math.PI * 2);
      ctx.arc(6, -3, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(0, 3, 2.8, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy + 4);
    ctx.lineTo(cx + 34, cy + 4);
    ctx.lineTo(cx + 26, cy + 32);
    ctx.lineTo(cx - 26, cy + 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 13px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`重 ${fmtNum(loadN)} N`, cx, cy + 23);
    ctx.restore();
  }

  drawPulleyTelemetry(ctx, ev, overloaded) {
    const x = 486;
    const y = 14;
    const w = 162;
    const h = 324;

    ctx.save();
    // 高对比度 OLED 深色仪器面板
    ctx.fillStyle = 'rgba(15, 28, 46, 0.94)';
    ctx.strokeStyle = overloaded ? '#ef4444' : (ev.realPhysics ? '#f59e0b' : '#38bdf8');
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e2edf8';
    ctx.font = 'bold 12.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`📊 ${ev.shortName} · ${ev.realPhysics ? '真实' : '理想'}`, x + w / 2, y + 22);

    const rows = [
      { label: '物重 G / 绳股 n', value: `${fmtNum(ev.loadN)}N · ${ev.ropeSegments}股`, color: '#fbbf24' },
      {
        label: ev.realPhysics ? '实测拉力 F (理想)' : '弹簧拉力 F',
        value: ev.realPhysics ? `${fmtNum(ev.pullForceN, 2)}N (${fmtNum(ev.idealPullForceN, 1)})` : `${fmtNum(ev.pullForceN, 2)} N`,
        color: overloaded ? '#f87171' : '#4ade80',
      },
      { label: '上升 h / 拉绳 s', value: `${ev.liftHeightM.toFixed(1)}m / ${fmtNum(ev.pullDistanceM)}m`, color: '#38bdf8' },
      { label: '省力倍数 MA', value: `${fmtNum(ev.actualMA, 2)}×`, color: '#22d3ee' },
      {
        label: '机械效率 η',
        value: `${fmtNum(ev.efficiencyPct, 1)}%`,
        color: ev.efficiencyPct >= 95 ? '#4ade80' : '#fbbf24',
      },
    ];

    let ry = y + 36;
    for (const row of rows) {
      ctx.fillStyle = 'rgba(7, 13, 24, 0.85)';
      ctx.strokeStyle = 'rgba(148, 184, 232, 0.22)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, x + 9, ry, w - 18, 38, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#8ea7c7';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(row.label, x + 16, ry + 13);

      ctx.fillStyle = row.color;
      ctx.font = 'bold 12.5px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(row.value, x + w - 15, ry + 31);
      ry += 43;
    }

    // 底部功对比 OLED 模块
    ctx.fillStyle = 'rgba(29, 78, 216, 0.22)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.3;
    roundRectPath(ctx, x + 9, ry + 4, w - 18, 62, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ev.realPhysics ? '有用功 vs 额外功 vs 总功' : '能量（功）守恒验证', x + w / 2, ry + 19);

    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 11px ui-monospace, Menlo, monospace';
    ctx.fillText(`W有用 = ${fmtNum(ev.usefulWorkJ, 1)} J`, x + w / 2, ry + 36);

    ctx.fillStyle = ev.realPhysics ? '#fbbf24' : '#38bdf8';
    ctx.fillText(
      ev.realPhysics
        ? `W额外=${fmtNum(ev.extraWorkJ, 1)}J · W总=${fmtNum(ev.totalWorkJ, 1)}J`
        : `W总 = F×s = ${fmtNum(ev.totalWorkJ, 1)} J`,
      x + w / 2,
      ry + 54,
    );

    ctx.restore();
  }
}

new LeverPulleyLabGame();
