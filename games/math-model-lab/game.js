// 应用题线段图实验室 (math-model-lab) - Pro 数形结合交互建模台
import {
  BENCH_TYPES,
  CAGE_ARCHETYPES,
  TREE_TOPOLOGIES,
  TREE_SCENE_THEMES,
  MOTION_MODES,
  computeCageModel,
  computeCageSwapSeries,
  computeTreeModel,
  computeTreeComparisonSeries,
  computeMotionModel,
  computeMotionChartSeries,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:math-model-lab';
const W = 660;
const H = 400;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawBracketH(ctx, x1, x2, y, dir = 1, color = '#1e3a8a', label = '') {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  if (right - left < 6) return;
  const mid = (left + right) / 2;
  const h = 6 * dir;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(left, y + h);
  ctx.lineTo(right, y + h);
  ctx.lineTo(right, y);
  ctx.moveTo(mid, y + h);
  ctx.lineTo(mid, y + h * 1.6);
  ctx.stroke();
  if (label) {
    ctx.fillStyle = color;
    ctx.font = '800 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = dir > 0 ? 'top' : 'bottom';
    ctx.fillText(label, mid, y + h * 1.8);
  }
  ctx.restore();
}

class MathModelLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showHelpers = true;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.state = this.cloneState(LEVELS[0].initialState);
    this.snapshot = null;
    this.poeRevealedKeys = new Set();

    // 动画与粒子状态
    this.animTime = 0;
    this.lastFrame = 0;
    this.motionPlaying = false;
    this.wasMotionCompleted = false;
    this.cageHitBoxes = [];
    this.particles = [];
    this.dragMode = null;

    this.bindDOM();
    this.initProWorkbench();
    this.bindEvents();
    this.bindCanvasInteractions();
    this.loadLevel(0, false);
    this.startLoop();
  }

  cloneState(src = {}) {
    return {
      bench: src.bench || 'cage',
      archetype: src.archetype || 'farm',
      totalHeads: Number.isFinite(Number(src.totalHeads)) ? Number(src.totalHeads) : 8,
      countB: Number.isFinite(Number(src.countB)) ? Number(src.countB) : 0,
      whistleStep: Number.isFinite(Number(src.whistleStep)) ? Number(src.whistleStep) : 0,
      targetLegs: src.targetLegs !== undefined ? src.targetLegs : 22,
      sceneTheme: src.sceneTheme || 'road',
      topology: src.topology || 'both',
      totalLength: Number.isFinite(Number(src.totalLength)) ? Number(src.totalLength) : 20,
      spacing: Number.isFinite(Number(src.spacing)) ? Number(src.spacing) : 4,
      targetFloor: Number.isFinite(Number(src.targetFloor)) ? Number(src.targetFloor) : 5,
      motionMode: src.motionMode || 'meet',
      distance: Number.isFinite(Number(src.distance)) ? Number(src.distance) : 450,
      speedA: Number.isFinite(Number(src.speedA)) ? Number(src.speedA) : 50,
      speedB: Number.isFinite(Number(src.speedB)) ? Number(src.speedB) : 40,
      trainLength: Number.isFinite(Number(src.trainLength)) ? Number(src.trainLength) : 120,
      ringDir: src.ringDir === 'same' ? 'same' : 'opposite',
      elapsed: Number.isFinite(Number(src.elapsed)) ? Number(src.elapsed) : 0,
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
        // 隐私模式忽略存储异常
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
    this.elCanvasHint = document.getElementById('canvas-drag-hint');

    this.elHelperToggle = document.getElementById('visual-helper-btn');
    this.elBenchBadge = document.getElementById('bench-badge');
    this.elFormulaBadge = document.getElementById('formula-badge');
    this.elTargetBadge = document.getElementById('target-badge');

    this.elTimebarMount = document.getElementById('timebar-mount');
    this.elPredictMount = document.getElementById('predict-mount');

    this.elChartCageWrap = document.getElementById('chart-cage-wrap');
    this.elChartTreeWrap = document.getElementById('chart-tree-wrap');
    this.elChartMotionWrap = document.getElementById('chart-motion-wrap');
    this.elNotebookMount = document.getElementById('data-notebook-mount');
    this.elGuideScienceList = document.getElementById('guide-science-list');

    // 沙盒总控
    this.elCtrlSandboxBench = document.getElementById('ctrl-sandbox-bench');
    this.elSandboxBenchVal = document.getElementById('sandbox-bench-val');

    // 实验台 ① 鸡兔控件
    this.elCagePanel = document.getElementById('ctrl-cage-panel');
    this.elCtrlCageArch = document.getElementById('ctrl-cage-archetype');
    this.elCageArchVal = document.getElementById('cage-arch-val');
    this.elWhistleVal = document.getElementById('whistle-val');
    this.elWhistleBlowBtn = document.getElementById('whistle-blow-btn');
    this.elWhistleResetBtn = document.getElementById('whistle-reset-btn');
    this.elWhistleInsight = document.getElementById('whistle-insight');
    this.elCtrlCageHeads = document.getElementById('ctrl-cage-heads');
    this.elCageHeadsVal = document.getElementById('cage-heads-val');
    this.elCageHeadsSlider = document.getElementById('cage-heads-slider');
    this.elCageHeadsDec = document.getElementById('cage-heads-dec');
    this.elCageHeadsInc = document.getElementById('cage-heads-inc');
    this.elCageSwapLabel = document.getElementById('cage-swap-label');
    this.elCageSwapVal = document.getElementById('cage-swap-val');
    this.elCageSwapSlider = document.getElementById('cage-swap-slider');
    this.elCageSwapDec = document.getElementById('cage-swap-dec');
    this.elCageSwapInc = document.getElementById('cage-swap-inc');
    this.elCageSwapHint = document.getElementById('cage-swap-hint');

    // 实验台 ② 植树控件
    this.elTreePanel = document.getElementById('ctrl-tree-panel');
    this.elCtrlTreeScene = document.getElementById('ctrl-tree-scene');
    this.elTreeSceneVal = document.getElementById('tree-scene-val');
    this.elCtrlTreeTopo = document.getElementById('ctrl-tree-topo');
    this.elTreeTopoVal = document.getElementById('tree-topo-val');
    this.elCtrlTreeLength = document.getElementById('ctrl-tree-length');
    this.elTreeLengthLabel = document.getElementById('tree-length-label');
    this.elTreeLengthVal = document.getElementById('tree-length-val');
    this.elTreeLengthSlider = document.getElementById('tree-length-slider');
    this.elTreeLengthDec = document.getElementById('tree-length-dec');
    this.elTreeLengthInc = document.getElementById('tree-length-inc');
    this.elCtrlTreeFloor = document.getElementById('ctrl-tree-floor');
    this.elTreeFloorVal = document.getElementById('tree-floor-val');
    this.elTreeFloorSlider = document.getElementById('tree-floor-slider');
    this.elTreeFloorDec = document.getElementById('tree-floor-dec');
    this.elTreeFloorInc = document.getElementById('tree-floor-inc');
    this.elTreeSpacingLabel = document.getElementById('tree-spacing-label');
    this.elTreeSpacingVal = document.getElementById('tree-spacing-val');
    this.elTreeSpacingSlider = document.getElementById('tree-spacing-slider');
    this.elTreeSpacingDec = document.getElementById('tree-spacing-dec');
    this.elTreeSpacingInc = document.getElementById('tree-spacing-inc');
    this.elTreePairSummary = document.getElementById('tree-pair-summary');

    // 实验台 ③ 行程控件
    this.elMotionPanel = document.getElementById('ctrl-motion-panel');
    this.elMotionModeVal = document.getElementById('motion-mode-val');
    this.elCtrlRingDir = document.getElementById('ctrl-ring-dir');
    this.elRingDirVal = document.getElementById('ring-dir-val');
    this.elMotionDistLabel = document.getElementById('motion-dist-label');
    this.elMotionDistVal = document.getElementById('motion-dist-val');
    this.elMotionDistSlider = document.getElementById('motion-dist-slider');
    this.elMotionDistDec = document.getElementById('motion-dist-dec');
    this.elMotionDistInc = document.getElementById('motion-dist-inc');
    this.elMotionVaLabel = document.getElementById('motion-va-label');
    this.elMotionVaVal = document.getElementById('motion-va-val');
    this.elMotionVaSlider = document.getElementById('motion-va-slider');
    this.elMotionVaDec = document.getElementById('motion-va-dec');
    this.elMotionVaInc = document.getElementById('motion-va-inc');
    this.elCtrlMotionVb = document.getElementById('ctrl-motion-vb');
    this.elMotionVbLabel = document.getElementById('motion-vb-label');
    this.elMotionVbVal = document.getElementById('motion-vb-val');
    this.elMotionVbSlider = document.getElementById('motion-vb-slider');
    this.elMotionVbDec = document.getElementById('motion-vb-dec');
    this.elMotionVbInc = document.getElementById('motion-vb-inc');
    this.elCtrlMotionTrain = document.getElementById('ctrl-motion-train');
    this.elMotionTrainVal = document.getElementById('motion-train-val');
    this.elMotionTrainSlider = document.getElementById('motion-train-slider');
    this.elMotionTrainDec = document.getElementById('motion-train-dec');
    this.elMotionTrainInc = document.getElementById('motion-train-inc');
    this.elMotionPlayBtn = document.getElementById('motion-play-btn');
    this.elMotionStepBtn = document.getElementById('motion-step1s-btn');
    this.elMotionRewindBtn = document.getElementById('motion-rewind-btn');

    // 选择题与 OLED 仪表
    this.elCtrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elTeleK1 = document.getElementById('tele-k1');
    this.elTeleK2 = document.getElementById('tele-k2');
    this.elTeleK3 = document.getElementById('tele-k3');
    this.elTeleK4 = document.getElementById('tele-k4');
    this.elTeleV1 = document.getElementById('tele-v1');
    this.elTeleV2 = document.getElementById('tele-v2');
    this.elTeleV3 = document.getElementById('tele-v3');
    this.elTeleV4 = document.getElementById('tele-v4');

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

  initProWorkbench() {
    this.workbench = initLabWorkbench({
      theme: 'bench',
      labCode: 'MTH-01',
      discipline: '数学建模与线段图',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#rail-pane-control',
        dataEl: '#rail-pane-data',
        guideEl: '#rail-pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 建模操控',
          data: '📊 规律图表与记录',
          guide: '📖 解题锦囊与沙盒',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.updateLiveCharts();
          } else if (tabId === 'guide') {
            this.renderGuideScienceList();
          }
        },
      },
    });

    this.timeCtrl = createTimeController(this.elTimebarMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      paused: false,
      stepDt: 1.0,
      allowSnapshot: true,
      snapshotLabel: '定格对比',
      allowProbeToggle: true,
      probeLabel: '线段测量尺',
      onChange: (tbState) => {
        if (this.state.bench === 'motion') {
          this.motionPlaying = !tbState.paused;
          this.syncMotionPlayBtn();
        }
      },
      onStep: () => {
        this.handleSingleStep();
      },
      onSnapshot: (active) => {
        this.snapshot = active ? this.captureSnapshotSummary() : null;
        this.renderCanvas();
      },
      onProbeToggle: (active) => {
        this.probe?.setEnabled(active);
        if (active) this.probe?.refresh();
      },
    });

    // 让 TimeController 的单步按钮文案更贴合每秒推进线段
    const tbStepBtn = this.timeCtrl.element?.querySelectorAll('.lk-tb-btn')?.[1];
    if (tbStepBtn) tbStepBtn.textContent = '⏭ 单步+1秒';

    this.predictGate = createPredictGate(this.elPredictMount, POE_PREDICTIONS[1]);

    this.probe = createCanvasProbe(this.canvas, {
      label: '线段测量尺',
      icon: '📏',
      style: 'protractor',
      enabled: false,
      defaultPos: { nx: 0.48, ny: 0.62 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });

    // 三台专属实时规律图表
    this.cageChart = createLiveChart(this.elChartCageWrap, {
      title: '假设替换线性规律图：大量个数 vs 总数量',
      xLabel: '替换成大量个数',
      xUnit: '个',
      yLabel: '总腿数 / 总值',
      yUnit: '',
      height: 175,
      series: [
        { id: 'swapLine', label: '替换总数量线', color: '#d97706' },
        { id: 'targetLine', label: '题目目标线', color: '#16a34a', dashed: true },
        { id: 'currentPt', label: '当前围栏方案', color: '#1d4ed8' },
      ],
    });

    this.treeChart = createLiveChart(this.elChartTreeWrap, {
      title: '植树间隔规律对比：间隔段数 vs 棵数(次数)',
      xLabel: '间隔段数 N',
      xUnit: '段',
      yLabel: '棵数 / 次数',
      yUnit: '',
      xRange: [1, 10],
      yRange: [0, 12],
      height: 175,
      series: [
        { id: 'both', label: '两端都栽 (N+1)', color: '#16a34a' },
        { id: 'equal', label: '一端/环形 (N)', color: '#0284c7', dashed: true },
        { id: 'none', label: '两端不栽 (N-1)', color: '#dc2626' },
        { id: 'now', label: '当前建模点', color: '#d97706' },
      ],
    });

    this.motionChart = createLiveChart(this.elChartMotionWrap, {
      title: '双行程 s–t 相交图：时间 t vs 位置 s',
      xLabel: '时间 t',
      xUnit: 's',
      yLabel: '路程位置 s',
      yUnit: 'm',
      height: 175,
      series: [
        { id: 'lineA', label: '甲车/快者 s(t)', color: '#2563eb' },
        { id: 'lineB', label: '乙车/目标 s(t)', color: '#ea580c', dashed: true },
        { id: 'nowPt', label: '当前时刻位置', color: '#16a34a' },
      ],
    });

    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '📋 数学建模推演记录本',
      labTitle: '应用题线段图实验室 (MTH-01)',
      columns: [
        { key: 'bench', label: '建模台' },
        { key: 'given', label: '题目条件' },
        { key: 'params', label: '当前模型参数' },
        { key: 'result', label: '推演结果' },
        { key: 'rule', label: '核心规律' },
      ],
      onRecord: () => {
        sound.playClick();
        const row = this.captureNotebookRow();
        queueMicrotask(() => {
          this.workbench?.setDataBadge(this.notebook.getRows().length);
        });
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => this.buildNotebookSummary(rows),
    });

    const recBtn = this.notebook.element?.querySelector('.lk-nb-btn.primary');
    if (recBtn) recBtn.textContent = '＋ 记录本组推演';

    this.renderGuideScienceList();
  }

  captureSnapshotSummary() {
    if (this.state.bench === 'cage') {
      const m = computeCageModel(this.state);
      return `📌 快照：${m.countA}${m.spec.itemA.name} + ${m.countB}${m.spec.itemB.name} = ${m.currentTotal}${m.spec.totalUnit}（哨×${m.whistleStep}）`;
    }
    if (this.state.bench === 'tree') {
      const m = computeTreeModel(this.state);
      return `📌 快照：${m.topoSpec.name} · 间隔${m.intervals}段 ➔ ${m.trees}${m.themeSpec.pointUnit}`;
    }
    const m = computeMotionModel(this.state);
    return `📌 快照：t=${m.elapsed.toFixed(1)}s · A走${Math.round(m.distA)}m · 剩${Math.round(m.remainingGap)}m`;
  }

  captureNotebookRow() {
    if (this.state.bench === 'cage') {
      const m = computeCageModel(this.state);
      return {
        bench: m.spec.name,
        given: `共${m.totalHeads}${m.spec.headUnit}${m.targetLegs ? `·目标${m.targetLegs}` : ''}`,
        params: `${m.countA}${m.spec.itemA.emoji} + ${m.countB}${m.spec.itemB.emoji} (哨×${m.whistleStep})`,
        result: `${m.currentTotal}${m.spec.totalUnit} / 地剩${m.groundCurrent}`,
        rule: `每换1个 +${m.diffPerSwap}`,
      };
    }
    if (this.state.bench === 'tree') {
      const m = computeTreeModel(this.state);
      if (m.sceneTheme === 'stairs') {
        return {
          bench: '爬楼梯间隔',
          given: `1楼➔${m.targetFloor}楼 · ${m.spacing}级/层`,
          params: `${m.intervals}段楼梯间隔`,
          result: `共 ${m.totalLength} 级台阶`,
          rule: '层数 = 楼层 - 1',
        };
      }
      return {
        bench: m.themeSpec.name,
        given: `L=${m.totalLength}m, d=${m.spacing}m`,
        params: `${m.topoSpec.name} (${m.intervals}段)`,
        result: `${m.trees}${m.themeSpec.pointUnit}`,
        rule: m.topoSpec.badge,
      };
    }
    const m = computeMotionModel(this.state);
    return {
      bench: m.modeSpec.name,
      given: `S=${m.distance}m, vA=${m.speedA}`,
      params: m.motionMode === 'bridge' ? `车长=${m.trainLength}m` : `vB=${m.speedB}`,
      result: `t=${m.elapsed.toFixed(1)}s (总需${m.targetTime ? `${m.targetTime.toFixed(1)}s` : '∞'})`,
      rule: m.modeSpec.formulaBadge,
    };
  }

  buildNotebookSummary(rows) {
    if (!rows.length) {
      return '尚未记录推演数据。在任意实验台调整好参数后点击「＋ 记录本组推演」，即可自动汇总数形结合规律！';
    }
    return `已完成 ${rows.length} 组数形结合建模推演：鸡兔同笼靠「抬腿消元与差值替换」，植树锯木靠「间隔与端点一一配对」，行程过桥靠「动态线段图看路程和与路程差」。`;
  }

  sampleProbeAt(nx, ny) {
    const px = nx * W;
    const py = ny * H;
    if (this.state.bench === 'cage') {
      const m = computeCageModel(this.state);
      const hit = this.cageHitBoxes.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
      if (hit) {
        const ent = m.entities[hit.index];
        return {
          valueText: `#${ent.index + 1} ${ent.emoji} ${ent.name}`,
          subText: `原${ent.baseLegs} · 抬起${ent.liftedLegs} · 着地${ent.groundLegs}`,
          accent: ent.kind === 'B' ? '#2dd4bf' : '#fbbf24',
        };
      }
      return {
        valueText: `共 ${m.currentTotal} ${m.spec.totalUnit}`,
        subText: `抬起 ${m.liftedTotal} · 地面剩 ${m.groundCurrent}`,
        accent: '#38bdf8',
      };
    }

    if (this.state.bench === 'tree') {
      const m = computeTreeModel(this.state);
      if (m.topology === 'ring' && m.sceneTheme !== 'stairs') {
        const cx = W / 2;
        const cy = 206;
        let ang = Math.atan2(py - cy, px - cx) + Math.PI / 2;
        if (ang < 0) ang += Math.PI * 2;
        const distM = (ang / (Math.PI * 2)) * m.totalLength;
        const segIdx = Math.min(m.intervals, Math.floor(distM / m.spacing) + 1);
        return {
          valueText: `环岸 ${distM.toFixed(1)} 米`,
          subText: `第 ${segIdx} / ${m.intervals} 段间隔 · 共 ${m.trees} 棵`,
          accent: '#2dd4bf',
        };
      }
      const lineLeft = 68;
      const lineRight = W - 68;
      const normRoad = clamp((px - lineLeft) / (lineRight - lineLeft), 0, 1);
      const posM = normRoad * m.totalLength;
      const segIdx = Math.min(m.intervals, Math.floor(posM / m.spacing) + 1);
      return {
        valueText: `刻度 ${posM.toFixed(1)} ${m.themeSpec.lengthUnit}`,
        subText: `位于第 ${segIdx} 段间隔 · 总共 ${m.intervals} 段`,
        accent: '#34d399',
      };
    }

    // motion bench
    const m = computeMotionModel(this.state);
    const segLeft = 68;
    const segRight = W - 56;
    const span = m.motionMode === 'chase' ? m.totalSpan : m.totalTargetDist;
    const normX = clamp((px - segLeft) / (segRight - segLeft), 0, 1);
    const coordM = normX * span;
    return {
      valueText: `线段刻度 ${Math.round(coordM)} m`,
      subText: `t=${m.elapsed.toFixed(1)}s · A走${Math.round(m.distA)}m · 剩${Math.round(m.remainingGap)}m`,
      accent: '#38bdf8',
    };
  }

  handleSingleStep() {
    if (this.state.bench === 'motion') {
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncMotionPlayBtn();
      const mBefore = computeMotionModel(this.state);
      const maxT = mBefore.canComplete && mBefore.targetTime ? mBefore.targetTime : 20;
      const nextWhole = Math.min(maxT, Math.floor(this.state.elapsed + 1e-5) + 1);
      this.state.elapsed = Number(nextWhole.toFixed(3));
      sound.playStepTick();
      const mAfter = computeMotionModel(this.state);
      if (mAfter.completed && !mBefore.completed) {
        sound.playMeetBell();
      }
      this.syncAllUI();
      return;
    }

    if (this.state.bench === 'cage') {
      const m = computeCageModel(this.state);
      this.state.whistleStep = (m.whistleStep + 1) % (m.maxWhistle + 1);
      sound.playWhistle(this.state.whistleStep === m.maxWhistle);
      this.syncAllUI();
      return;
    }

    // tree bench: 单步切换拓扑演示对比
    const order = ['both', 'one', 'none', 'ring'];
    const idx = order.indexOf(this.state.topology);
    if (this.isSandbox) {
      this.state.topology = order[(idx + 1) % order.length];
      sound.playPlant();
      this.syncAllUI();
    }
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.classList.toggle('active', muted);
    });

    this.elSpeakBtn.addEventListener('click', () => {
      const cfg = this.currentConfig();
      sound.speak(cfg.voiceKey, cfg.question);
    });

    this.elHelperToggle.addEventListener('click', () => {
      sound.playClick();
      this.showHelpers = !this.showHelpers;
      this.elHelperToggle.classList.toggle('active', this.showHelpers);
      this.elHelperToggle.setAttribute('aria-pressed', String(this.showHelpers));
      this.elHelperToggle.textContent = this.showHelpers ? '🔗 辅助标注与配对线：开' : '🔗 辅助标注与配对线：关';
      this.renderCanvas();
    });

    // 沙盒三大台切换
    this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.bench = btn.dataset.bench;
        if (this.state.bench === 'motion') {
          this.motionPlaying = false;
          this.timeCtrl?.setPaused(true);
        }
        this.syncAllUI();
      });
    });

    // 鸡兔同笼控件
    this.elCtrlCageArch.querySelectorAll('[data-archetype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.archetype = btn.dataset.archetype;
        this.state.whistleStep = 0;
        const spec = CAGE_ARCHETYPES[this.state.archetype];
        this.state.countB = Math.min(this.state.countB, this.state.totalHeads);
        if (this.isSandbox) {
          const half = Math.floor(this.state.totalHeads / 2);
          this.state.targetLegs = (this.state.totalHeads - half) * spec.itemA.legs + half * spec.itemB.legs;
        }
        this.syncAllUI();
      });
    });

    this.elWhistleBlowBtn.addEventListener('click', () => {
      const m = computeCageModel(this.state);
      const nextStep = m.whistleStep < m.maxWhistle ? m.whistleStep + 1 : 0;
      this.state.whistleStep = nextStep;
      const sit = nextStep === m.maxWhistle && nextStep > 0;
      if (nextStep > 0) {
        sound.playWhistle(sit);
        this.spawnFloatingText(W / 2, 86, sit ? '📣 噗通！小量归零！' : `📣 全员各抬 ${nextStep}！`, '#d97706');
      } else {
        sound.playClick();
      }
      this.syncAllUI();
    });

    this.elWhistleResetBtn.addEventListener('click', () => {
      sound.playClick();
      this.state.whistleStep = 0;
      this.syncAllUI();
    });

    const adjustHeads = (nextVal) => {
      const heads = clamp(Math.round(nextVal), 3, 14);
      this.state.totalHeads = heads;
      this.state.countB = clamp(this.state.countB, 0, heads);
      if (this.isSandbox) {
        const spec = CAGE_ARCHETYPES[this.state.archetype] || CAGE_ARCHETYPES.farm;
        const targetB = Math.min(heads - 1, Math.max(1, Math.round(heads * 0.4)));
        this.state.targetLegs = (heads - targetB) * spec.itemA.legs + targetB * spec.itemB.legs;
      }
      this.syncAllUI();
    };
    this.elCageHeadsSlider.addEventListener('input', (e) => adjustHeads(Number(e.target.value)));
    this.elCageHeadsDec.addEventListener('click', () => { sound.playClick(); adjustHeads(this.state.totalHeads - 1); });
    this.elCageHeadsInc.addEventListener('click', () => { sound.playClick(); adjustHeads(this.state.totalHeads + 1); });

    const adjustSwap = (nextB) => {
      const prev = this.state.countB;
      const clamped = clamp(Math.round(nextB), 0, this.state.totalHeads);
      if (clamped !== prev) {
        sound.playSwap(clamped > prev);
        const spec = CAGE_ARCHETYPES[this.state.archetype] || CAGE_ARCHETYPES.farm;
        const delta = (clamped - prev) * (spec.itemB.legs - spec.itemA.legs);
        this.spawnFloatingText(
          W / 2,
          120,
          `${delta > 0 ? '+' : ''}${delta} ${spec.totalUnit}`,
          delta > 0 ? '#0f766e' : '#ea580c',
        );
      }
      this.state.countB = clamped;
      this.syncAllUI();
    };
    this.elCageSwapSlider.addEventListener('input', (e) => adjustSwap(Number(e.target.value)));
    this.elCageSwapDec.addEventListener('click', () => adjustSwap(this.state.countB - 1));
    this.elCageSwapInc.addEventListener('click', () => adjustSwap(this.state.countB + 1));

    // 植树与间隔控件
    this.elCtrlTreeScene.querySelectorAll('[data-tree-scene]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.sceneTheme = btn.dataset.treeScene;
        if (this.state.sceneTheme === 'wood') this.state.topology = 'none';
        if (this.state.sceneTheme === 'stairs') this.state.spacing = 16;
        this.syncAllUI();
      });
    });

    this.elCtrlTreeTopo.querySelectorAll('[data-topo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playPlant();
        this.state.topology = btn.dataset.topo;
        this.syncAllUI();
      });
    });

    const adjustTreeLen = (val) => {
      this.state.totalLength = clamp(Math.round(val), 6, 40);
      this.state.spacing = clamp(this.state.spacing, 2, this.state.totalLength);
      this.syncAllUI();
    };
    this.elTreeLengthSlider.addEventListener('input', (e) => adjustTreeLen(Number(e.target.value)));
    this.elTreeLengthDec.addEventListener('click', () => { sound.playClick(); adjustTreeLen(this.state.totalLength - 1); });
    this.elTreeLengthInc.addEventListener('click', () => { sound.playClick(); adjustTreeLen(this.state.totalLength + 1); });

    const adjustTreeFloor = (val) => {
      sound.playPlant();
      this.state.targetFloor = clamp(Math.round(val), 2, 8);
      this.syncAllUI();
    };
    this.elTreeFloorSlider.addEventListener('input', (e) => adjustTreeFloor(Number(e.target.value)));
    this.elTreeFloorDec.addEventListener('click', () => adjustTreeFloor(this.state.targetFloor - 1));
    this.elTreeFloorInc.addEventListener('click', () => adjustTreeFloor(this.state.targetFloor + 1));

    const adjustTreeSpacing = (val) => {
      const maxS = this.state.sceneTheme === 'stairs' ? 24 : Math.min(20, this.state.totalLength);
      const minS = this.state.sceneTheme === 'stairs' ? 8 : 2;
      this.state.spacing = clamp(Math.round(val), minS, maxS);
      this.syncAllUI();
    };
    this.elTreeSpacingSlider.addEventListener('input', (e) => adjustTreeSpacing(Number(e.target.value)));
    this.elTreeSpacingDec.addEventListener('click', () => { sound.playClick(); adjustTreeSpacing(this.state.spacing - 1); });
    this.elTreeSpacingInc.addEventListener('click', () => { sound.playClick(); adjustTreeSpacing(this.state.spacing + 1); });

    // 行程线段图控件
    this.elMotionPanel.querySelectorAll('[data-motion-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.motionMode = btn.dataset.motionMode;
        this.state.elapsed = 0;
        this.motionPlaying = false;
        this.timeCtrl?.setPaused(true);
        this.syncAllUI();
      });
    });

    this.elCtrlRingDir.querySelectorAll('[data-ring-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.ringDir = btn.dataset.ringDir;
        this.state.elapsed = 0;
        this.motionPlaying = false;
        this.timeCtrl?.setPaused(true);
        this.syncAllUI();
      });
    });

    const adjustDist = (val) => {
      this.state.distance = clamp(Math.round(val), 30, 600);
      this.state.elapsed = 0;
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncAllUI();
    };
    this.elMotionDistSlider.addEventListener('input', (e) => adjustDist(Number(e.target.value)));
    this.elMotionDistDec.addEventListener('click', () => { sound.playClick(); adjustDist(this.state.distance - 6); });
    this.elMotionDistInc.addEventListener('click', () => { sound.playClick(); adjustDist(this.state.distance + 6); });

    const adjustVa = (val) => {
      this.state.speedA = clamp(Math.round(val), 5, 80);
      this.state.elapsed = 0;
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncAllUI();
    };
    this.elMotionVaSlider.addEventListener('input', (e) => adjustVa(Number(e.target.value)));
    this.elMotionVaDec.addEventListener('click', () => { sound.playClick(); adjustVa(this.state.speedA - 1); });
    this.elMotionVaInc.addEventListener('click', () => { sound.playClick(); adjustVa(this.state.speedA + 1); });

    const adjustVb = (val) => {
      this.state.speedB = clamp(Math.round(val), 4, 80);
      this.state.elapsed = 0;
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncAllUI();
    };
    this.elMotionVbSlider.addEventListener('input', (e) => adjustVb(Number(e.target.value)));
    this.elMotionVbDec.addEventListener('click', () => { sound.playClick(); adjustVb(this.state.speedB - 1); });
    this.elMotionVbInc.addEventListener('click', () => { sound.playClick(); adjustVb(this.state.speedB + 1); });

    const adjustTrainLen = (val) => {
      this.state.trainLength = clamp(Math.round(val), 40, 240);
      this.state.elapsed = 0;
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncAllUI();
    };
    this.elMotionTrainSlider.addEventListener('input', (e) => adjustTrainLen(Number(e.target.value)));
    this.elMotionTrainDec.addEventListener('click', () => { sound.playClick(); adjustTrainLen(this.state.trainLength - 10); });
    this.elMotionTrainInc.addEventListener('click', () => { sound.playClick(); adjustTrainLen(this.state.trainLength + 10); });

    this.elMotionPlayBtn.addEventListener('click', () => {
      sound.playClick();
      const m = computeMotionModel(this.state);
      if (m.completed) {
        this.state.elapsed = 0;
        this.wasMotionCompleted = false;
      }
      this.motionPlaying = !this.motionPlaying;
      this.timeCtrl?.setPaused(!this.motionPlaying);
      this.syncMotionPlayBtn();
    });

    this.elMotionStepBtn.addEventListener('click', () => {
      this.handleSingleStep();
    });

    this.elMotionRewindBtn.addEventListener('click', () => {
      sound.playClick();
      this.state.elapsed = 0;
      this.wasMotionCompleted = false;
      this.motionPlaying = false;
      this.timeCtrl?.setPaused(true);
      this.syncAllUI();
    });

    // 验证、提示、重置、下一关
    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.isSandbox) {
        this.enterSandbox();
      } else {
        this.loadLevel(this.levelIdx, false);
      }
    });
    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      if (this.levelIdx < LEVELS.length - 1) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.enterSandbox(true);
      }
    });

    // 锦囊页快捷进沙盒
    document.querySelectorAll('[data-quick-sandbox]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playClick();
        const presetId = btn.dataset.quickSandbox;
        this.enterSandbox(false, presetId);
        this.workbench?.setTab('control');
      });
    });

    // 全局键盘支持
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName?.toUpperCase() || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      if (e.key === 'h' || e.key === 'H') {
        if (!this.isSandbox) {
          e.preventDefault();
          this.handleHint();
        }
        return;
      }
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        if (!this.isSandbox) {
          e.preventDefault();
          this.handleSubmit();
        }
        return;
      }
      if (['1', '2', '3', '4'].includes(e.key)) {
        const cfg = this.currentConfig();
        const idx = Number(e.key) - 1;
        if (cfg.choices && cfg.choices[idx]) {
          sound.playClick();
          this.state.selectedChoice = cfg.choices[idx].id;
          this.renderChoices();
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (tag === 'BUTTON') return;
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        if (this.state.bench === 'cage') {
          e.preventDefault();
          adjustSwap(this.state.countB + delta);
        } else if (this.state.bench === 'tree') {
          e.preventDefault();
          if (this.state.sceneTheme === 'stairs') adjustTreeFloor(this.state.targetFloor + delta);
          else adjustTreeSpacing(this.state.spacing + delta);
        } else if (this.state.bench === 'motion') {
          e.preventDefault();
          const m = computeMotionModel(this.state);
          const maxT = m.canComplete && m.targetTime ? m.targetTime : 20;
          this.motionPlaying = false;
          this.timeCtrl?.setPaused(true);
          this.state.elapsed = clamp(Math.round(this.state.elapsed) + delta, 0, maxT);
          this.syncAllUI();
        }
      }
    });
  }

  bindCanvasInteractions() {
    const toCanvasCoords = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0 };
      return {
        x: ((clientX - rect.left) / rect.width) * W,
        y: ((clientY - rect.top) / rect.height) * H,
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const { x, y } = toCanvasCoords(e.clientX, e.clientY);

      if (this.state.bench === 'cage') {
        const hit = this.cageHitBoxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
        if (hit) {
          const m = computeCageModel(this.state);
          const ent = m.entities[hit.index];
          if (ent.kind === 'A' && this.state.countB < this.state.totalHeads) {
            this.state.countB += 1;
            sound.playSwap(true);
            this.spawnFloatingText(hit.x + hit.w / 2, hit.y, `+${m.diffPerSwap}${m.spec.totalUnit}`, '#0f766e');
          } else if (ent.kind === 'B' && this.state.countB > 0) {
            this.state.countB -= 1;
            sound.playSwap(false);
            this.spawnFloatingText(hit.x + hit.w / 2, hit.y, `-${m.diffPerSwap}${m.spec.totalUnit}`, '#ea580c');
          }
          this.syncAllUI();
        }
        return;
      }

      if (this.state.bench === 'tree' && this.state.sceneTheme !== 'stairs' && this.state.topology !== 'ring') {
        // 在道路刻度区间拖拽直接调节间距 d
        if (y >= 160 && y <= 330) {
          this.dragMode = 'treeSpacing';
          this.canvas.setPointerCapture?.(e.pointerId);
        }
        return;
      }

      if (this.state.bench === 'motion' && y >= 195) {
        this.dragMode = 'motionScrub';
        this.motionPlaying = false;
        this.timeCtrl?.setPaused(true);
        this.canvas.setPointerCapture?.(e.pointerId);
        this.scrubMotionAtX(x);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragMode) return;
      const { x } = toCanvasCoords(e.clientX, e.clientY);
      if (this.dragMode === 'treeSpacing') {
        const lineLeft = 68;
        const lineRight = W - 68;
        const pxPerM = (lineRight - lineLeft) / this.state.totalLength;
        const rawD = Math.round((x - lineLeft) / pxPerM);
        const nextD = clamp(rawD, 2, Math.min(20, this.state.totalLength));
        if (nextD !== this.state.spacing) {
          this.state.spacing = nextD;
          sound.playClick();
          this.syncAllUI();
        }
      } else if (this.dragMode === 'motionScrub') {
        this.scrubMotionAtX(x);
      }
    });

    const endDrag = (e) => {
      if (!this.dragMode) return;
      this.dragMode = null;
      this.canvas.releasePointerCapture?.(e.pointerId);
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  scrubMotionAtX(x) {
    const segLeft = 68;
    const segRight = W - 56;
    const norm = clamp((x - segLeft) / (segRight - segLeft), 0, 1);
    const m = computeMotionModel(this.state);
    const maxT = m.canComplete && m.targetTime ? m.targetTime : 16;
    this.state.elapsed = Number((norm * maxT).toFixed(2));
    this.syncAllUI();
  }

  spawnFloatingText(x, y, text, color = '#1d4ed8') {
    if (this.reducedMotion) return;
    this.particles.push({ x, y, text, color, life: 1.0 });
  }

  loadLevel(idx, speakIntro = false) {
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.motionPlaying = false;
    this.wasMotionCompleted = false;

    const lv = LEVELS[this.levelIdx];
    this.state = this.cloneState(lv.initialState);

    if (this.state.bench === 'motion') {
      this.timeCtrl?.setPaused(true);
    } else {
      this.timeCtrl?.setPaused(false);
    }

    const poe = POE_PREDICTIONS[lv.id];
    if (poe) this.predictGate?.setQuestion(poe);

    this.elScienceCard.hidden = true;
    this.setFeedback('动手调整右侧建模滑块或点击实验台按钮，观察图形配对与数字规律！', '');
    this.renderNavigation();
    this.renderChoices();
    this.syncAllUI();

    if (speakIntro) {
      const chap = CHAPTERS.find((c) => c.id === lv.chapter);
      const isChapStart = LEVELS.findIndex((item) => item.chapter === lv.chapter) === this.levelIdx;
      sound.speak(isChapStart && chap ? chap.voiceKey : lv.voiceKey);
    }
  }

  enterSandbox(speakIntro = false, presetId = null) {
    this.isSandbox = true;
    this.solved = false;
    this.motionPlaying = false;
    this.wasMotionCompleted = false;

    const baseState = this.cloneState(SANDBOX_MODE.initialState);
    if (presetId) {
      const preset = SANDBOX_MODE.presets.find((p) => p.id === presetId);
      if (preset) Object.assign(baseState, preset.state);
    }
    this.state = baseState;
    this.activePresetId = presetId || SANDBOX_MODE.presets[0].id;

    this.predictGate?.setQuestion(POE_PREDICTIONS.sandbox);
    this.elScienceCard.hidden = true;
    this.setFeedback('🛠️ 自由建模沙盒已开启！可任意切换三大实验台、修改题目参数，并在第2标签页导出建模报告。', 'ok');
    this.renderNavigation();
    this.renderChoices();
    this.syncAllUI();

    if (speakIntro) sound.speak('sandbox');
  }

  renderNavigation() {
    // 顶部总星数
    const total = Object.values(this.progress).reduce((acc, n) => acc + n, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;

    // 篇章条
    this.elChapterStrip.innerHTML = '';
    const activeChapId = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    CHAPTERS.forEach((chap) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${chap.id === activeChapId ? ' active' : ''}`;
      btn.style.setProperty('--cc', chap.color);
      btn.textContent = chap.title;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((l) => l.chapter === chap.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, true);
      });
      this.elChapterStrip.appendChild(btn);
    });

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🛠️ 自由建模实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox(true);
    });
    this.elChapterStrip.appendChild(sbBtn);

    // 关卡条或沙盒预设条
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      SANDBOX_MODE.presets.forEach((p) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sandbox-preset-btn${this.activePresetId === p.id ? ' active' : ''}`;
        btn.textContent = p.label;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.enterSandbox(false, p.id);
        });
        this.elLevelStrip.appendChild(btn);
      });
      return;
    }

    const chapLevels = LEVELS.filter((l) => l.chapter === activeChapId);
    chapLevels.forEach((lv) => {
      const idx = LEVELS.indexOf(lv);
      const stars = this.progress[lv.id] || 0;
      const starStr = stars > 0 ? `${'⭐'.repeat(stars)}${'☆'.repeat(3 - stars)}` : '☆☆☆';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      const numSpan = document.createElement('span');
      numSpan.className = 'lv-num';
      numSpan.textContent = `${lv.id}. ${lv.title}`;
      const starSpan = document.createElement('span');
      starSpan.className = 'lv-stars';
      starSpan.textContent = starStr;
      btn.appendChild(numSpan);
      btn.appendChild(starSpan);
      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(btn);
    });
  }

  renderChoices() {
    const cfg = this.currentConfig();
    if (!cfg.choices || !cfg.choices.length) {
      this.elCtrlChoice.hidden = true;
      this.elChoiceList.innerHTML = '';
      return;
    }
    this.elCtrlChoice.hidden = false;
    this.elChoiceList.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];
    cfg.choices.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAct = this.state.selectedChoice === ch.id;
      btn.className = `choice-btn${isAct ? ' active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(isAct));

      const tag = document.createElement('span');
      tag.className = 'choice-tag';
      tag.textContent = letters[idx] || String(idx + 1);

      const txt = document.createElement('span');
      txt.textContent = ch.label;

      btn.appendChild(tag);
      btn.appendChild(txt);
      btn.addEventListener('click', () => {
        sound.playClick();
        this.state.selectedChoice = ch.id;
        this.renderChoices();
      });
      this.elChoiceList.appendChild(btn);
    });
  }

  renderGuideScienceList() {
    if (!this.elGuideScienceList) return;
    const unlocked = LEVELS.filter((lv) => (this.progress[lv.id] || 0) > 0);
    this.workbench?.setGuideBadge(unlocked.length);
    if (unlocked.length === 0) {
      this.elGuideScienceList.innerHTML = '<div class="guide-empty">通关任意关卡后，对应的数形结合解题模型卡会自动收录到这里，方便考前随时温习！</div>';
      return;
    }
    this.elGuideScienceList.innerHTML = '';
    unlocked.forEach((lv) => {
      const card = document.createElement('div');
      card.className = 'guide-science-item';
      const title = document.createElement('strong');
      title.textContent = `第${lv.id}关 · ${lv.scienceCard.title}`;
      const body = document.createElement('p');
      body.textContent = lv.scienceCard.body;
      const eq = document.createElement('code');
      eq.textContent = lv.scienceCard.formula;
      card.appendChild(title);
      card.appendChild(body);
      card.appendChild(eq);
      this.elGuideScienceList.appendChild(card);
    });
  }

  syncMotionPlayBtn() {
    if (!this.elMotionPlayBtn) return;
    this.elMotionPlayBtn.textContent = this.motionPlaying ? '⏸ 暂停演示' : '▶ 发车演示线段';
  }

  syncAllUI() {
    const cfg = this.currentConfig();
    this.elQuestion.textContent = cfg.question;
    this.elLevelTag.textContent = this.isSandbox ? '🛠️ 自由建模沙盒' : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.toggle('sandbox', this.isSandbox);

    // 沙盒切换显示控制
    this.elCtrlSandboxBench.hidden = !this.isSandbox;
    if (this.isSandbox) {
      const bSpec = BENCH_TYPES[this.state.bench] || BENCH_TYPES.cage;
      this.elSandboxBenchVal.textContent = bSpec.shortName;
      this.elCtrlSandboxBench.querySelectorAll('[data-bench]').forEach((b) => {
        b.classList.toggle('active', b.dataset.bench === this.state.bench);
      });
    }

    this.elSubmitBtn.hidden = this.isSandbox;
    this.elHintBtn.hidden = this.isSandbox;
    this.elHelperRow.classList.toggle('single', this.isSandbox);
    this.elResetBtn.textContent = this.isSandbox ? '↺ 恢复沙盒默认' : '↺ 重置本关';

    const bench = this.state.bench;
    this.elCagePanel.hidden = bench !== 'cage';
    this.elTreePanel.hidden = bench !== 'tree';
    this.elMotionPanel.hidden = bench !== 'motion';

    if (bench === 'cage') this.syncCageUI();
    else if (bench === 'tree') this.syncTreeUI();
    else this.syncMotionUI();

    this.updateLiveCharts();
    this.renderCanvas();
    this.probe?.refresh();
  }

  syncCageUI() {
    const m = computeCageModel(this.state);
    const sp = m.spec;

    this.elCtrlCageArch.hidden = !this.isSandbox;
    this.elCtrlCageHeads.hidden = !this.isSandbox;
    if (this.isSandbox) {
      this.elCageArchVal.textContent = sp.name;
      this.elCtrlCageArch.querySelectorAll('[data-archetype]').forEach((b) => {
        b.classList.toggle('active', b.dataset.archetype === m.archetype);
      });
      this.elCageHeadsSlider.value = String(m.totalHeads);
      this.elCageHeadsVal.textContent = `${m.totalHeads} ${sp.headUnit}`;
    }

    this.elWhistleBlowBtn.textContent = m.whistleStep < m.maxWhistle
      ? `📣 ${sp.whistleAction} (${m.whistleStep}/${m.maxWhistle})`
      : `🔄 已吹满 ${m.maxWhistle} 次 · 点击复原`;
    this.elWhistleVal.textContent = `已吹 ${m.whistleStep} 次`;

    if (m.whistleStep === 0) {
      this.elWhistleInsight.textContent = `点击「${sp.whistleAction}」：每次让全部 ${m.totalHeads} ${sp.headUnit}同时减去 1 ${sp.totalUnit}！`;
    } else if (m.aSitting) {
      const targetNote = m.targetLegs !== null
        ? `题目目标地上还剩 ${m.targetLegs} - ${m.liftedTotal} = ${m.targetGround} ${sp.totalUnit}，全归「${sp.itemB.name}」（每个剩 ${m.remPerB}）！`
        : `全部「${sp.itemA.name}」已归零，地上剩余 ${m.groundCurrent} 全归「${sp.itemB.name}」（每个剩 ${m.remPerB}）！`;
      this.elWhistleInsight.textContent = `🎉 吹哨 ${m.whistleStep} 次共抬起 ${m.liftedTotal}！${sp.itemA.name}${sp.itemA.sitText}，${targetNote}`;
    } else {
      this.elWhistleInsight.textContent = `已吹哨 ${m.whistleStep} 次（共抬起 ${m.liftedTotal}）：每个${sp.itemA.name}剩 ${m.remPerA}，每个${sp.itemB.name}剩 ${m.remPerB}，再吹一次试试！`;
    }

    this.elCageSwapLabel.textContent = `🔄 假设替换滑块（全${sp.itemA.name} ➔ 换${sp.itemB.name}）`;
    this.elCageSwapSlider.max = String(m.totalHeads);
    this.elCageSwapSlider.value = String(m.countB);
    this.elCageSwapVal.textContent = `${m.countB} ${sp.itemB.name} · ${m.countA} ${sp.itemA.name}`;
    this.elCageSwapHint.innerHTML = `<span>全${sp.itemA.name}(${m.minTotal})</span><span>每换1${sp.headUnit} +${m.diffPerSwap}${sp.totalUnit}</span><span>全${sp.itemB.name}(${m.maxTotal})</span>`;

    this.elCanvasHint.textContent = `👆 点击围栏里的${sp.itemA.name}/${sp.itemB.name}可直接一换一，或按吹哨按钮抬腿！`;
    this.elBenchBadge.textContent = `${sp.itemA.emoji}${sp.itemB.emoji} ${sp.name}`;
    this.elFormulaBadge.textContent = `当前：${m.currentTotal} ${sp.totalUnit}`;
    this.elTargetBadge.textContent = m.targetLegs !== null
      ? (m.matchesTarget ? `✅ 达成目标 ${m.targetLegs}${sp.totalUnit}` : `🎯 目标 ${m.targetLegs}${sp.totalUnit}`)
      : `抬起 ${m.liftedTotal}`;
    this.elTargetBadge.className = `status-pill ${m.matchesTarget ? 'state-ok' : 'state-warn'}`;

    // OLED 四宫格读数
    this.elTeleK1.textContent = `${sp.itemA.emoji} ${sp.itemA.name}数量`;
    this.elTeleV1.textContent = `${m.countA} ${sp.headUnit}`;
    this.elTeleK2.textContent = `${sp.itemB.emoji} ${sp.itemB.name}数量`;
    this.elTeleV2.textContent = `${m.countB} ${sp.headUnit}`;
    this.elTeleK3.textContent = `🧮 当前${sp.totalLabel}`;
    this.elTeleV3.textContent = `${m.currentTotal} ${sp.totalUnit}`;
    this.elTeleK4.textContent = `📣 吹哨后地面剩`;
    this.elTeleV4.textContent = `${m.groundCurrent} ${sp.totalUnit}`;
  }

  syncTreeUI() {
    const cfg = this.currentConfig();
    const activeScene = this.isSandbox ? this.state.sceneTheme : (cfg.sceneTheme || this.state.sceneTheme || 'road');
    this.state.sceneTheme = activeScene;
    const m = computeTreeModel(this.state);

    this.elCtrlTreeScene.hidden = !this.isSandbox;
    if (this.isSandbox) {
      this.elTreeSceneVal.textContent = m.themeSpec.name;
      this.elCtrlTreeScene.querySelectorAll('[data-tree-scene]').forEach((b) => {
        b.classList.toggle('active', b.dataset.treeScene === activeScene);
      });
    }

    const isStairs = activeScene === 'stairs';
    this.elCtrlTreeTopo.hidden = isStairs;
    this.elCtrlTreeLength.hidden = isStairs;
    this.elCtrlTreeFloor.hidden = !isStairs;

    if (!isStairs) {
      this.elTreeTopoVal.textContent = m.topoSpec.badge;
      this.elCtrlTreeTopo.querySelectorAll('[data-topo]').forEach((b) => {
        b.classList.toggle('active', b.dataset.topo === m.topology);
      });
      this.elTreeLengthLabel.textContent = `📏 ${m.themeSpec.lengthLabel}`;
      this.elTreeLengthSlider.value = String(m.totalLength);
      this.elTreeLengthVal.textContent = `${m.totalLength} ${m.themeSpec.lengthUnit}`;

      this.elTreeSpacingSlider.min = '2';
      this.elTreeSpacingSlider.max = String(Math.min(20, m.totalLength));
      this.elTreeSpacingSlider.value = String(m.spacing);
      this.elTreeSpacingLabel.textContent = `📐 ${m.themeSpec.spacingLabel}（可在画布横向拖动调整）`;
      this.elTreeSpacingVal.textContent = `${m.spacing} ${m.themeSpec.spacingUnit}`;
      this.elTreePairSummary.textContent = m.topoSpec.ruleDesc;
      this.elCanvasHint.textContent = m.topology === 'ring'
        ? '⭕ 观察环形池塘每棵树顺时针配对 1 段弧形间隔'
        : '✋ 在小路刻度区左右拖动可直接改变间距 d';
    } else {
      this.elTreeFloorSlider.value = String(m.targetFloor);
      this.elTreeFloorVal.textContent = `${m.targetFloor} 楼 (爬 ${m.intervals} 层)`;
      this.elTreeSpacingSlider.min = '8';
      this.elTreeSpacingSlider.max = '24';
      this.elTreeSpacingSlider.value = String(m.spacing);
      this.elTreeSpacingLabel.textContent = '🪜 每层楼梯台阶数';
      this.elTreeSpacingVal.textContent = `${m.spacing} 级/层`;
      this.elTreePairSummary.textContent = `1楼在地面平层不用爬！从 1 楼到 ${m.targetFloor} 楼中间只有 ${m.intervals} 段楼梯间隔！`;
      this.elCanvasHint.textContent = '🏢 对照左侧楼房剖面与下方线段图，数清有几段斜坡楼梯！';
    }

    this.elBenchBadge.textContent = `${m.topoSpec.emoji} ${m.themeSpec.name}`;
    this.elFormulaBadge.textContent = `间隔：${m.intervals} 段`;
    this.elTargetBadge.textContent = isStairs
      ? `总计 ${m.totalLength} 级台阶`
      : `${m.themeSpec.pointLabel}：${m.trees} ${m.themeSpec.pointUnit}`;
    this.elTargetBadge.className = `status-pill ${m.exactDivision ? 'state-ok' : 'state-warn'}`;

    this.elTeleK1.textContent = isStairs ? '🏢 到达楼层' : `📏 ${m.themeSpec.lengthLabel}`;
    this.elTeleV1.textContent = isStairs ? `${m.targetFloor} 楼` : `${m.totalLength} ${m.themeSpec.lengthUnit}`;
    this.elTeleK2.textContent = `📐 ${m.themeSpec.spacingLabel}`;
    this.elTeleV2.textContent = `${m.spacing} ${m.themeSpec.spacingUnit}`;
    this.elTeleK3.textContent = `🟧 ${m.themeSpec.segmentLabel}`;
    this.elTeleV3.textContent = `${m.intervals} 段`;
    this.elTeleK4.textContent = isStairs ? '🪜 累计总台阶' : `🌲 ${m.themeSpec.pointLabel}`;
    this.elTeleV4.textContent = isStairs ? `${m.totalLength} 级` : `${m.trees} ${m.themeSpec.pointUnit}`;
  }

  syncMotionUI() {
    const m = computeMotionModel(this.state);
    const sp = m.modeSpec;

    this.elMotionModeVal.textContent = sp.name;
    this.elMotionPanel.querySelectorAll('[data-motion-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.motionMode === m.motionMode);
    });

    const isRing = m.motionMode === 'ring';
    const isBridge = m.motionMode === 'bridge';
    this.elCtrlRingDir.hidden = !isRing;
    this.elCtrlMotionVb.hidden = isBridge;
    this.elCtrlMotionTrain.hidden = !isBridge;

    if (isRing) {
      this.elRingDirVal.textContent = m.ringDir === 'same' ? '同向套圈' : '背向相遇';
      this.elCtrlRingDir.querySelectorAll('[data-ring-dir]').forEach((b) => {
        b.classList.toggle('active', b.dataset.ringDir === m.ringDir);
      });
    }

    const distLabels = {
      meet: '📏 两站总路程 S',
      chase: '📏 初始领先路程差 ΔS',
      ring: '⭕ 环形跑道一圈周长 L',
      bridge: '🌉 跨江大桥长度 L桥',
    };
    this.elMotionDistLabel.textContent = distLabels[m.motionMode] || '📏 总路程 S';
    this.elMotionDistSlider.value = String(m.distance);
    this.elMotionDistVal.textContent = `${m.distance} 米`;

    this.elMotionVaLabel.textContent = `${sp.actorA.emoji} ${sp.actorA.name}速度`;
    this.elMotionVaSlider.value = String(m.speedA);
    this.elMotionVaVal.textContent = `${m.speedA} m/s`;

    if (!isBridge) {
      this.elMotionVbLabel.textContent = `${sp.actorB.emoji} ${sp.actorB.name}速度`;
      this.elMotionVbSlider.value = String(m.speedB);
      this.elMotionVbVal.textContent = `${m.speedB} m/s`;
    } else {
      this.elMotionTrainSlider.value = String(m.trainLength);
      this.elMotionTrainVal.textContent = `${m.trainLength} 米`;
    }

    this.syncMotionPlayBtn();

    this.elCanvasHint.textContent = '⏱️ 在下半屏线段图直接拖动可回放任意时刻，或点「⏭ 单步+1秒」逐秒叠加！';
    this.elBenchBadge.textContent = `${sp.emoji} ${sp.name}`;
    this.elFormulaBadge.textContent = `t = ${m.elapsed.toFixed(1)} 秒`;
    if (m.completed) {
      this.elTargetBadge.textContent = `🎯 已完成 (${m.targetTime}s)`;
      this.elTargetBadge.className = 'status-pill state-ok';
    } else if (!m.canComplete) {
      this.elTargetBadge.textContent = '⚠️ 速度不足无法追上';
      this.elTargetBadge.className = 'status-pill state-warn';
    } else {
      this.elTargetBadge.textContent = `剩余 ${Math.round(m.remainingGap)} 米`;
      this.elTargetBadge.className = 'status-pill';
    }

    // OLED 仪表
    this.elTeleK1.textContent = '⏱️ 已行进时间 t';
    this.elTeleV1.textContent = `${m.elapsed.toFixed(2)} 秒`;
    this.elTeleK2.textContent = `${sp.actorA.emoji} ${sp.actorA.name}已走`;
    this.elTeleV2.textContent = `${Math.round(m.distA)} 米`;
    this.elTeleK3.textContent = isBridge ? '🚃 桥长 + 车长' : `${sp.actorB.emoji} ${sp.actorB.name}已走`;
    this.elTeleV3.textContent = isBridge ? `${m.totalTargetDist} 米` : `${Math.round(m.distB)} 米`;
    this.elTeleK4.textContent = isBridge ? '🏁 距完全离桥' : '📐 剩余路程差/和';
    this.elTeleV4.textContent = `${Math.round(m.remainingGap)} 米`;
  }

  updateLiveCharts() {
    const b = this.state.bench;
    this.elChartCageWrap.hidden = b !== 'cage';
    this.elChartTreeWrap.hidden = b !== 'tree';
    this.elChartMotionWrap.hidden = b !== 'motion';

    if (b === 'cage') {
      const m = computeCageModel(this.state);
      const { swapPoints, targetPoints } = computeCageSwapSeries(m.archetype, m.totalHeads, m.targetLegs);
      this.cageChart?.setBounds([0, m.totalHeads], [Math.max(0, m.minTotal - 4), m.maxTotal + 4]);
      this.cageChart?.setSeriesData('swapLine', swapPoints);
      this.cageChart?.setSeriesData('targetLine', targetPoints);
      this.cageChart?.setSeriesData('currentPt', [{ x: m.countB, y: m.currentTotal }]);
    } else if (b === 'tree') {
      const m = computeTreeModel(this.state);
      const maxN = Math.max(8, m.intervals + 2);
      const { bothPts, equalPts, nonePts } = computeTreeComparisonSeries(maxN);
      this.treeChart?.setBounds([1, maxN], [0, maxN + 2]);
      this.treeChart?.setSeriesData('both', bothPts);
      this.treeChart?.setSeriesData('equal', equalPts);
      this.treeChart?.setSeriesData('none', nonePts);
      this.treeChart?.setSeriesData('now', [{ x: m.intervals, y: m.trees }]);
    } else {
      const m = computeMotionModel(this.state);
      const { maxT, seriesA, seriesB, currentPoint } = computeMotionChartSeries(m);
      const maxY = Math.max(
        m.totalTargetDist * 1.08,
        ...seriesA.map((p) => p.y),
        ...seriesB.map((p) => p.y),
      );
      this.motionChart?.setBounds([0, maxT], [0, Math.ceil(maxY / 10) * 10]);
      this.motionChart?.setSeriesData('lineA', seriesA);
      this.motionChart?.setSeriesData('lineB', seriesB);
      this.motionChart?.setSeriesData('nowPt', currentPoint);
    }
  }

  setFeedback(msg, tone = '') {
    this.elFeedback.textContent = msg;
    this.elFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  handleHint() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    sound.playHint();
    sound.speak('hint');
    this.setFeedback(`💡 解题锦囊：${lv.hint}`, 'warn');
  }

  handleSubmit() {
    if (this.isSandbox) return;
    const lv = LEVELS[this.levelIdx];
    const res = evaluateMission(this.state, lv);

    if (!res.passed) {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(`🔎 ${res.feedback}`, 'err');
      return;
    }

    this.solved = true;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(lv.id, stars);
    sound.playWin();
    sound.speak('win');

    // 揭晓本关 POE 先猜一猜实测结论
    const poe = POE_PREDICTIONS[lv.id];
    if (poe) this.predictGate?.reveal(poe.correctId, poe.explain);

    this.setFeedback(`${res.feedback} 本关获得 ${'⭐'.repeat(stars)}！`, 'ok');

    this.elScienceTitle.textContent = lv.scienceCard.title;
    this.elScienceBody.textContent = lv.scienceCard.body;
    this.elScienceFormula.textContent = lv.scienceCard.formula;
    this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '🛠️ 进入自由建模沙盒 ➔';
    this.elScienceCard.hidden = false;

    this.renderNavigation();
    this.renderGuideScienceList();
  }

  /* ==========================================================================
     主动画循环与三大实验台高精度 Canvas 渲染
     ========================================================================== */

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrame) this.lastFrame = now;
      const rawDt = Math.min(0.08, (now - this.lastFrame) / 1000);
      this.lastFrame = now;

      const effDt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (!this.reducedMotion) {
        this.animTime += effDt > 0 ? effDt : rawDt * 0.25;
      }

      if (this.state.bench === 'motion' && this.motionPlaying && effDt > 0) {
        const prev = computeMotionModel(this.state);
        const maxT = prev.canComplete && prev.targetTime ? prev.targetTime : 20;
        this.state.elapsed = Math.min(maxT, this.state.elapsed + effDt);
        const curr = computeMotionModel(this.state);
        if (curr.completed && !this.wasMotionCompleted) {
          this.wasMotionCompleted = true;
          this.motionPlaying = false;
          this.timeCtrl?.setPaused(true);
          sound.playMeetBell();
        }
        this.syncMotionUI();
        this.updateLiveCharts();
        this.probe?.refresh();
      }

      // 飘字粒子更新
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        this.particles[i].y -= 26 * rawDt;
        this.particles[i].life -= rawDt * 1.1;
        if (this.particles[i].life <= 0) this.particles.splice(i, 1);
      }

      this.renderCanvas();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  renderCanvas() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);

    if (this.state.bench === 'cage') {
      this.renderCageBench(ctx);
    } else if (this.state.bench === 'tree') {
      this.renderTreeBench(ctx);
    } else {
      this.renderMotionBench(ctx);
    }

    // 定格对比快照浮标
    if (this.snapshot) {
      ctx.save();
      ctx.font = '800 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      const tw = Math.min(W - 24, ctx.measureText(this.snapshot).width + 20);
      const bx = W - tw - 10;
      const by = 34;
      roundRect(ctx, bx, by, tw, 24, 12);
      ctx.fillStyle = 'rgba(15, 28, 46, 0.88)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.snapshot, bx + 10, by + 12);
      ctx.restore();
    }

    // 浮动粒子反馈
    this.particles.forEach((p) => {
      ctx.save();
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.font = '900 14px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = p.color;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    });
  }

  /* -------------------- 渲染实验台 ①：鸡兔同笼实验室 -------------------- */
  renderCageBench(ctx) {
    const m = computeCageModel(this.state);
    const sp = m.spec;

    // 阳光农场背景
    const sky = ctx.createLinearGradient(0, 0, 0, 290);
    sky.addColorStop(0, '#e0f2fe');
    sky.addColorStop(1, '#fef9c3');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, 290);

    // 草地围栏地面
    const grass = ctx.createLinearGradient(0, 275, 0, H);
    grass.addColorStop(0, '#bbf7d0');
    grass.addColorStop(1, '#86efac');
    ctx.fillStyle = grass;
    ctx.fillRect(0, 275, W, H - 275);

    // 木栅栏装饰
    ctx.fillStyle = '#fed7aa';
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = 1.2;
    for (let x = 18; x < W - 12; x += 38) {
      roundRect(ctx, x, 244, 14, 38, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#fdba74';
    ctx.fillRect(10, 255, W - 20, 7);
    ctx.fillRect(10, 270, W - 20, 6);

    // 顶部推演看板
    roundRect(ctx, 14, 34, W - 28, 44, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.font = '800 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = '#0f1c2e';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const eqLeft = `${sp.itemA.emoji}${sp.itemA.name} ${m.countA}×${m.legsA} + ${sp.itemB.emoji}${sp.itemB.name} ${m.countB}×${m.legsB} = ${m.currentTotal} ${sp.totalUnit}`;
    ctx.fillText(eqLeft, 26, 56);

    if (m.targetLegs !== null) {
      ctx.textAlign = 'right';
      ctx.fillStyle = m.matchesTarget ? '#15803d' : '#b45309';
      const diffTxt = m.matchesTarget
        ? `✅ 刚好等于目标 ${m.targetLegs}${sp.totalUnit}！`
        : `🎯 目标 ${m.targetLegs}${sp.totalUnit}（差 ${m.deltaToTarget > 0 ? `+${m.deltaToTarget}` : m.deltaToTarget}）`;
      ctx.fillText(diffTxt, W - 26, 56);
    }

    // 排布围栏内的个体卡片（最多两排，自适应 3..14 个）
    this.cageHitBoxes = [];
    const n = m.entities.length;
    const cols = n <= 7 ? n : Math.ceil(n / 2);
    const rows = n <= 7 ? 1 : 2;
    const areaX = 24;
    const areaW = W - 48;
    const slotW = Math.min(96, (areaW - (cols - 1) * 8) / cols);
    const slotH = rows === 1 ? 156 : 108;
    const totalRowW = cols * slotW + (cols - 1) * 8;
    const startX = (W - totalRowW) / 2;
    const startY = rows === 1 ? 104 : 92;

    m.entities.forEach((ent, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const bx = startX + c * (slotW + 8);
      const by = startY + r * (slotH + 10);
      this.cageHitBoxes.push({ index: idx, x: bx, y: by, w: slotW, h: slotH });

      const bob = Math.sin(this.animTime * 3 + idx * 0.7) * (ent.sitting ? 0.5 : 2.2);
      const isB = ent.kind === 'B';

      // 底座卡片
      ctx.save();
      roundRect(ctx, bx, by, slotW, slotH, 11);
      ctx.fillStyle = isB ? 'rgba(236, 253, 245, 0.95)' : 'rgba(255, 251, 235, 0.95)';
      ctx.fill();
      ctx.strokeStyle = isB ? '#10b981' : '#f59e0b';
      ctx.lineWidth = isB ? 2 : 1.5;
      ctx.stroke();

      // 地面草坪基准线
      const groundY = by + slotH - 22;
      ctx.strokeStyle = '#86efac';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 8, groundY);
      ctx.lineTo(bx + slotW - 8, groundY);
      ctx.stroke();

      const cx = bx + slotW / 2;

      if (m.archetype === 'farm') {
        this.drawFarmAnimal(ctx, cx, groundY, slotW, slotH, ent, bob);
      } else {
        this.drawArchetypeUnit(ctx, cx, by, groundY, slotW, slotH, ent, bob);
      }

      // 底部着地读数标签
      ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (ent.sitting) {
        ctx.fillStyle = '#dc2626';
        ctx.fillText('噗通! 剩0', cx, by + slotH - 10);
      } else {
        ctx.fillStyle = isB ? '#047857' : '#b45309';
        ctx.fillText(
          m.whistleStep > 0 ? `着地 ${ent.groundLegs}` : `${ent.baseLegs}${sp.totalUnit.replace('条', '').replace('个', '')}`,
          cx,
          by + slotH - 10,
        );
      }
      ctx.restore();
    });

    // 底部吹哨抬腿推演公式横幅
    roundRect(ctx, 16, H - 56, W - 32, 44, 10);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.strokeStyle = m.aSitting ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = '800 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (m.whistleStep === 0) {
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(
        `💡 假设法推演：若 ${m.totalHeads}${sp.headUnit}全是${sp.itemA.name}共 ${m.minTotal}${sp.totalUnit}；每换 1 ${sp.headUnit}${sp.itemB.name}多出 +${m.diffPerSwap}${sp.totalUnit}！`,
        W / 2,
        H - 34,
      );
    } else if (m.aSitting) {
      ctx.fillStyle = '#86efac';
      const targetStr = m.targetLegs !== null
        ? `目标地上剩 ${m.targetLegs} - ${m.liftedTotal} = ${m.targetGround}${sp.totalUnit}（每${sp.headUnit}${sp.itemB.name}剩 ${m.remPerB}）`
        : `当前地上剩 ${m.groundCurrent}${sp.totalUnit}（全部来自 ${m.countB}${sp.headUnit}${sp.itemB.name} × ${m.remPerB}）`;
      ctx.fillText(`📣 吹哨 ×${m.whistleStep} 抬走 ${m.liftedTotal} ➔ ${sp.itemA.name}全归 0！${targetStr}`, W / 2, H - 34);
    } else {
      ctx.fillStyle = '#fde68a';
      ctx.fillText(
        `📣 吹哨 ×${m.whistleStep}：共抬起 ${m.totalHeads}×${m.whistleStep} = ${m.liftedTotal}${sp.totalUnit}，再吹 ${m.maxWhistle - m.whistleStep} 次${sp.itemA.name}就全坐下啦！`,
        W / 2,
        H - 34,
      );
    }
  }

  drawFarmAnimal(ctx, cx, groundY, slotW, slotH, ent, bob) {
    const compact = slotH < 125;
    const r = compact ? 15 : 19;
    const isRabbit = ent.kind === 'B';
    const bodyY = ent.sitting
      ? groundY - r + 2
      : groundY - (compact ? 22 : 28) - r + bob;

    // 先画着地的腿与抬起的腿
    ctx.lineCap = 'round';
    if (!isRabbit) {
      // 小鸡 2 条橙色腿
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 3;
      if (ent.groundLegs >= 1) {
        ctx.beginPath();
        ctx.moveTo(cx - 5, bodyY + r - 2);
        ctx.lineTo(cx - 6, groundY);
        ctx.stroke();
      } else {
        // 左腿翘起
        ctx.beginPath();
        ctx.moveTo(cx - 8, bodyY + 4);
        ctx.lineTo(cx - 18, bodyY - 4);
        ctx.stroke();
      }
      if (ent.groundLegs >= 2) {
        ctx.beginPath();
        ctx.moveTo(cx + 5, bodyY + r - 2);
        ctx.lineTo(cx + 6, groundY);
        ctx.stroke();
      } else {
        // 右腿高高抬起
        ctx.beginPath();
        ctx.moveTo(cx + 8, bodyY + 4);
        ctx.lineTo(cx + 19, bodyY - 7);
        ctx.stroke();
      }

      // 圆滚滚小黄鸡身体
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, bodyY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 小鸡冠
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx - 3, bodyY - r - 2, 3.5, 0, Math.PI * 2);
      ctx.arc(cx + 3, bodyY - r - 3, 4, 0, Math.PI * 2);
      ctx.fill();

      // 眼睛与小尖嘴
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx - 5, bodyY - 3, 2, 0, Math.PI * 2);
      ctx.arc(cx + 5, bodyY - 3, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx - 3, bodyY + 2);
      ctx.lineTo(cx + 3, bodyY + 2);
      ctx.lineTo(cx, bodyY + 7);
      ctx.closePath();
      ctx.fill();
    } else {
      // 小白兔 4 条腿（蓝色着地腿 vs 粉色抬起前爪）
      const legX = [-12, -4, 4, 12];
      for (let i = 0; i < 4; i += 1) {
        const isGround = i < ent.groundLegs;
        ctx.strokeStyle = isGround ? '#059669' : '#f59e0b';
        ctx.lineWidth = isGround ? 3.4 : 2.6;
        ctx.beginPath();
        if (isGround) {
          ctx.moveTo(cx + legX[i] * 0.85, bodyY + r - 3);
          ctx.lineTo(cx + legX[i], groundY);
        } else {
          const side = i % 2 === 0 ? -1 : 1;
          ctx.moveTo(cx + side * (r - 3), bodyY);
          ctx.lineTo(cx + side * (r + 9), bodyY - 10 - (i - 2) * 3);
        }
        ctx.stroke();
      }

      // 长兔耳朵
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      [-6, 6].forEach((ox) => {
        ctx.beginPath();
        ctx.ellipse(cx + ox, bodyY - r - 7, 4.2, 10, ox < 0 ? -0.12 : 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.ellipse(cx + ox, bodyY - r - 7, 2, 6.5, ox < 0 ? -0.12 : 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      });

      // 兔子圆身体
      ctx.beginPath();
      ctx.arc(cx, bodyY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 红眼睛与三瓣嘴
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(cx - 5.5, bodyY - 2, 2.2, 0, Math.PI * 2);
      ctx.arc(cx + 5.5, bodyY - 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawArchetypeUnit(ctx, cx, by, groundY, slotW, slotH, ent) {
    // 变形题（三轮车/小轿车、2分/5分硬币、雨天/晴天松果）：图标 + 可数圆点阵列（实心保留 vs 虚线抬走）
    ctx.font = slotH < 125 ? '22px sans-serif' : '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(ent.emoji, cx, by + 6);

    const totalDots = ent.baseLegs;
    const dotR = slotW < 64 ? 4.2 : 5.2;
    const gap = dotR * 2.45;
    const rowW = (totalDots - 1) * gap;
    const dotYGround = groundY - 11;
    const dotYLifted = by + 40;

    for (let k = 0; k < totalDots; k += 1) {
      const dx = cx - rowW / 2 + k * gap;
      const kept = k < ent.groundLegs;
      const dy = kept ? dotYGround : dotYLifted;
      ctx.beginPath();
      ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
      if (kept) {
        ctx.fillStyle = ent.kind === 'B' ? '#10b981' : '#f59e0b';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.fill();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  /* -------------------- 渲染实验台 ②：植树与间隔实验室 -------------------- */
  renderTreeBench(ctx) {
    const m = computeTreeModel(this.state);

    // 蓝白网格背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f0fdf4');
    bg.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 顶部公式横条
    roundRect(ctx, 14, 34, W - 28, 42, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = '800 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = '#0f1c2e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`📐 ${m.formulaText}`, W / 2, 55);

    if (m.sceneTheme === 'stairs') {
      this.renderStairsScene(ctx, m);
      return;
    }
    if (m.topology === 'ring') {
      this.renderRingPondScene(ctx, m);
      return;
    }
    this.renderLinearIntervalScene(ctx, m);
  }

  renderLinearIntervalScene(ctx, m) {
    const isWood = m.sceneTheme === 'wood';
    const leftX = 72;
    const rightX = W - 72;
    const roadW = rightX - leftX;
    const pxPerM = roadW / m.totalLength;
    const roadY = 216;

    // 绘制两端边界建筑（只栽一端 / 两端都不栽）
    if (!isWood && (m.topology === 'one' || m.topology === 'none')) {
      this.drawBuildingEnd(ctx, leftX - 26, roadY - 54, '🏫 教学楼');
    }
    if (!isWood && m.topology === 'none') {
      this.drawBuildingEnd(ctx, rightX + 26, roadY - 54, '🏢 图书馆');
    }

    if (isWood) {
      // 绘制 3D 质感圆木头
      const usedW = m.intervals * m.spacing * pxPerM;
      roundRect(ctx, leftX, roadY - 22, roadW, 38, 8);
      ctx.fillStyle = '#b45309';
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 木头端面年轮
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(leftX + 5, roadY - 3, 5, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(leftX + usedW - 5, roadY - 3, 5, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // 林荫道小路
      roundRect(ctx, leftX - 6, roadY - 8, roadW + 12, 22, 8);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 绘制彩色间隔段条 ① ② ③ ...
    const segY = 262;
    const colors = ['#3b82f6', '#0d9488'];
    m.segments.forEach((seg, idx) => {
      const sx = leftX + seg.start * pxPerM;
      const sw = (seg.end - seg.start) * pxPerM;
      roundRect(ctx, sx + 1.5, segY, Math.max(4, sw - 3), 26, 6);
      ctx.fillStyle = colors[idx % 2];
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (sw >= 26) {
        ctx.fillText(`段${seg.index}`, sx + sw / 2, segY + 13);
      }

      // 刻度文字
      ctx.fillStyle = '#475569';
      ctx.font = '700 10.5px ui-monospace, Menlo, monospace';
      ctx.fillText(`${seg.start}m`, sx, roadY + 26);
      if (idx === m.segments.length - 1) {
        ctx.fillText(`${seg.end}m`, sx + sw, roadY + 26);
      }
    });

    // 若有余数剩余段
    if (!m.exactDivision) {
      const remStart = leftX + m.intervals * m.spacing * pxPerM;
      const remW = m.remainder * pxPerM;
      roundRect(ctx, remStart + 1, segY, Math.max(4, remW - 2), 26, 6);
      ctx.fillStyle = '#fca5a5';
      ctx.fill();
      ctx.fillStyle = '#991b1b';
      ctx.font = '800 10px sans-serif';
      ctx.fillText(`余${m.remainder}m`, remStart + remW / 2, segY + 13);
    }

    // 绘制小树苗或锯木头锯口
    m.positions.forEach((posM, tIdx) => {
      const tx = leftX + posM * pxPerM;
      const isExtraEnd = m.topology === 'both' && tIdx === m.positions.length - 1;

      if (isWood) {
        const outOfBounds = posM === 0 || posM >= m.totalLength;
        ctx.save();
        ctx.strokeStyle = outOfBounds ? '#ef4444' : '#fbbf24';
        ctx.lineWidth = 3;
        ctx.setLineDash(outOfBounds ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(tx, roadY - 34);
        ctx.lineTo(tx, roadY + 22);
        ctx.stroke();
        ctx.restore();

        ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = outOfBounds ? '#dc2626' : '#b45309';
        ctx.textAlign = 'center';
        ctx.fillText(outOfBounds ? '⚠️空锯!' : `⚡第${tIdx + 1}锯`, tx, roadY - 44);
      } else {
        this.drawCuteTree(ctx, tx, roadY - 6, tIdx + 1, isExtraEnd);
      }

      // 一一对应配对连线（树 k ↔ 段 k）
      if (this.showHelpers && tIdx < m.intervals) {
        const targetSeg = m.segments[tIdx];
        const segMidX = leftX + ((targetSeg.start + targetSeg.end) / 2) * pxPerM;
        ctx.save();
        ctx.strokeStyle = 'rgba(29, 78, 216, 0.52)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(tx, roadY + 4);
        ctx.quadraticCurveTo((tx + segMidX) / 2, segY - 12, segMidX, segY);
        ctx.stroke();
        ctx.restore();
      }
    });

    // 第1段间距拖拽标尺提示
    if (m.segments.length > 0) {
      const firstEnd = leftX + m.spacing * pxPerM;
      drawBracketH(ctx, leftX, firstEnd, segY + 30, 1, '#0f766e', `↔ 间距 d = ${m.spacing}m`);
    }

    // 底部结论横幅
    roundRect(ctx, 18, H - 52, W - 36, 40, 10);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '800 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pairSummary = m.offsetDelta === 1
      ? `🔗 配对发现：前 ${m.intervals} 棵各配 1 段间隔，终点多出第 ${m.trees} 棵收尾金树 ➔ 棵数 = 间隔 + 1！`
      : m.offsetDelta === -1
        ? `🔗 配对发现：两头都不占点，只在中间切分 ➔ ${m.themeSpec.pointLabel}(${m.trees}) = 间隔段数(${m.intervals}) - 1！`
        : `🔗 配对发现：1 个点恰好配 1 段间隔，不加也不减 ➔ ${m.themeSpec.pointLabel}(${m.trees}) = 间隔段数(${m.intervals})！`;
    ctx.fillText(pairSummary, W / 2, H - 32);
  }

  renderRingPondScene(ctx, m) {
    const cx = W / 2;
    const cy = 205;
    const r = 96;

    // 荷花池水面
    const pondGrad = ctx.createRadialGradient(cx - 20, cy - 20, 12, cx, cy, r);
    pondGrad.addColorStop(0, '#bae6fd');
    pondGrad.addColorStop(1, '#38bdf8');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = pondGrad;
    ctx.fill();

    // 交替彩色圆弧间隔段
    const segColors = ['#0284c7', '#10b981'];
    for (let i = 0; i < m.intervals; i += 1) {
      const a0 = -Math.PI / 2 + (i / m.intervals) * Math.PI * 2;
      const a1 = -Math.PI / 2 + ((i + 1) / m.intervals) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, a0 + 0.03, a1 - 0.03);
      ctx.strokeStyle = segColors[i % 2];
      ctx.lineWidth = 8;
      ctx.stroke();

      const midA = (a0 + a1) / 2;
      const lx = cx + Math.cos(midA) * (r - 24);
      const ly = cy + Math.sin(midA) * (r - 24);
      ctx.fillStyle = '#0c4a6e';
      ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`段${i + 1}`, lx, ly);
    }

    // 池心文字
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⭕ 池塘周长 ${m.totalLength}m`, cx, cy - 8);
    ctx.font = '700 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = '#0369a1';
    ctx.fillText(`间距 ${m.spacing}m · ${m.intervals}段 = ${m.trees}棵`, cx, cy + 12);

    // 池岸垂柳树
    for (let i = 0; i < m.trees; i += 1) {
      const ang = -Math.PI / 2 + (i / m.intervals) * Math.PI * 2;
      const tx = cx + Math.cos(ang) * (r + 22);
      const ty = cy + Math.sin(ang) * (r + 22);
      ctx.beginPath();
      ctx.arc(tx, ty, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${i + 1}`, tx, ty);
    }

    roundRect(ctx, 18, H - 50, W - 36, 38, 10);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`⭕ 环形封闭植树口诀：首尾重合无多余端点，每棵树管顺时针 1 段弧 ➔ 棵数 = 间隔数 = ${m.trees}！`, W / 2, H - 31);
  }

  renderStairsScene(ctx, m) {
    // 上半部分：楼层剖面阶梯图；下半部分：拉直的楼层间隔线段图
    const floors = m.targetFloor;
    const bldgX = 88;
    const bldgW = W - 176;
    const topY = 92;
    const botY = 236;
    const floorH = (botY - topY) / Math.max(1, floors - 1);

    roundRect(ctx, bldgX - 24, topY - 14, bldgW + 48, botY - topY + 28, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (let f = 1; f <= floors; f += 1) {
      const fy = botY - (f - 1) * floorH;
      ctx.strokeStyle = f === 1 ? '#16a34a' : '#cbd5e1';
      ctx.lineWidth = f === 1 ? 2.5 : 1.3;
      ctx.beginPath();
      ctx.moveTo(bldgX, fy);
      ctx.lineTo(bldgX + bldgW, fy);
      ctx.stroke();

      ctx.fillStyle = f === 1 ? '#15803d' : (f === floors ? '#d97706' : '#1e293b');
      ctx.font = '900 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(f === 1 ? '1F(地面)' : `${f}F`, bldgX - 6, fy);

      if (f < floors) {
        const nextY = botY - f * floorH;
        const sx1 = bldgX + ((f - 1) / Math.max(1, floors - 1)) * (bldgW - 70) + 12;
        const sx2 = sx1 + 56;
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(sx1, fy);
        ctx.lineTo(sx2, nextY);
        ctx.stroke();

        ctx.fillStyle = '#1d4ed8';
        ctx.font = '800 10.5px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`第${f}段(+${m.spacing}级)`, sx2 + 6, (fy + nextY) / 2);
      }
    }

    // 下半部分：楼层标牌 vs 楼梯间隔线段图
    const lineLeft = 80;
    const lineRight = W - 80;
    const spanW = lineRight - lineLeft;
    const segW = spanW / m.intervals;
    const barY = 286;

    for (let s = 0; s < m.intervals; s += 1) {
      const sx = lineLeft + s * segW;
      roundRect(ctx, sx + 2, barY, segW - 4, 24, 6);
      ctx.fillStyle = s % 2 === 0 ? '#3b82f6' : '#0ea5e9';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m.spacing}级`, sx + segW / 2, barY + 12);
    }

    for (let f = 1; f <= floors; f += 1) {
      const px = lineLeft + (f - 1) * segW;
      ctx.beginPath();
      ctx.arc(px, barY - 8, 9, 0, Math.PI * 2);
      ctx.fillStyle = f === 1 ? '#16a34a' : '#f59e0b';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${f}F`, px, barY - 8);
    }

    roundRect(ctx, 18, H - 50, W - 36, 38, 10);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 12.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🪜 1F 在地面不用爬！从 1楼 到 ${floors}楼 共 ${m.intervals} 段楼梯间隔 × ${m.spacing}级 = ${m.totalLength} 级台阶！`, W / 2, H - 31);
  }

  drawCuteTree(ctx, x, groundY, num, isGoldenEnd = false) {
    const sway = Math.sin(this.animTime * 2.2 + num) * 1.5;
    ctx.save();
    // 树干
    ctx.fillStyle = '#92400e';
    ctx.fillRect(x - 3, groundY - 22, 6, 22);
    // 树冠
    ctx.beginPath();
    ctx.arc(x + sway, groundY - 34, 15, 0, Math.PI * 2);
    ctx.fillStyle = isGoldenEnd ? '#f59e0b' : '#16a34a';
    ctx.fill();
    ctx.strokeStyle = isGoldenEnd ? '#b45309' : '#14532d';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), x + sway, groundY - 34);
    if (isGoldenEnd && this.showHelpers) {
      ctx.fillStyle = '#b45309';
      ctx.font = '900 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText('🌟+1收尾', x, groundY - 56);
    }
    ctx.restore();
  }

  drawBuildingEnd(ctx, cx, topY, label) {
    ctx.save();
    roundRect(ctx, cx - 22, topY, 44, 62, 5);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, topY - 8);
    ctx.restore();
  }

  /* -------------------- 渲染实验台 ③：相遇与追及线段图台 -------------------- */
  renderMotionBench(ctx) {
    const m = computeMotionModel(this.state);

    // 上半屏：实景运动区 (0..188)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 188);
    skyGrad.addColorStop(0, '#dbeafe');
    skyGrad.addColorStop(1, '#f0f9ff');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, 188);

    // 下半屏：教材级方格纸动态线段图区 (188..H)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 188, W, H - 188);
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.06)';
    ctx.lineWidth = 1;
    for (let gx = 20; gx < W; gx += 20) {
      ctx.beginPath();
      ctx.moveTo(gx, 188);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 208; gy < H; gy += 20) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 188);
    ctx.lineTo(W, 188);
    ctx.stroke();

    // 下半屏区域标题角标
    roundRect(ctx, 14, 196, 174, 22, 6);
    ctx.fillStyle = '#eff6ff';
    ctx.fill();
    ctx.fillStyle = '#1d4ed8';
    ctx.font = '900 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('📐 同步动态生长线段图', 22, 207);

    if (m.motionMode === 'meet') this.renderMeetDual(ctx, m);
    else if (m.motionMode === 'chase') this.renderChaseDual(ctx, m);
    else if (m.motionMode === 'ring') this.renderRingDual(ctx, m);
    else this.renderBridgeDual(ctx, m);

    // 底部实时公式横条
    roundRect(ctx, 16, H - 44, W - 32, 34, 9);
    ctx.fillStyle = '#0f1c2e';
    ctx.fill();
    ctx.fillStyle = m.completed ? '#86efac' : '#7dd3fc';
    ctx.font = '800 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.formulaText, W / 2, H - 27);
  }

  renderMeetDual(ctx, m) {
    const x1 = 68;
    const x2 = W - 68;
    const spanPx = x2 - x1;
    const pxPerM = spanPx / m.distance;

    // 上半屏轨道与车站
    ctx.fillStyle = '#bbf7d0';
    ctx.fillRect(0, 142, W, 46);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x1, 138, spanPx, 6);

    ctx.font = '800 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = '#1e3a8a';
    ctx.textAlign = 'center';
    ctx.fillText('🏠 阳光站(0m)', x1, 62);
    ctx.fillText(`🏠 彩虹站(${m.distance}m)`, x2, 62);

    const ax = x1 + m.posA * pxPerM;
    const bx = x1 + m.posB * pxPerM;

    this.drawVehicleBadge(ctx, ax, 122, '🚂', `甲 ${m.speedA}m/s`, '#2563eb', 1);
    this.drawVehicleBadge(ctx, bx, 122, '🚄', `乙 ${m.speedB}m/s`, '#ea580c', -1);

    if (m.completed) {
      ctx.fillStyle = '#15803d';
      ctx.font = '900 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🎯 ${m.targetTime}秒精准相遇！`, ax, 82);
    }

    // 下半屏生长线段图
    const segY = 268;
    // 底色总路程虚线槽
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, segY);
    ctx.lineTo(x2, segY);
    ctx.stroke();

    // 甲向右生长蓝色线段 + 按秒分格
    const wA = m.distA * pxPerM;
    if (wA > 0.5) {
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(x1, segY - 6, wA, 12);
      if (this.showHelpers) {
        for (let s = 1; s <= m.wholeSeconds; s += 1) {
          const tx = x1 + Math.min(m.distA, m.speedA * s) * pxPerM;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(tx, segY - 6);
          ctx.lineTo(tx, segY + 6);
          ctx.stroke();
        }
      }
    }

    // 乙向左生长橙色线段 + 按秒分格
    const wB = m.distB * pxPerM;
    if (wB > 0.5) {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(x2 - wB, segY - 6, wB, 12);
      if (this.showHelpers) {
        for (let s = 1; s <= m.wholeSeconds; s += 1) {
          const tx = x2 - Math.min(m.distB, m.speedB * s) * pxPerM;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(tx, segY - 6);
          ctx.lineTo(tx, segY + 6);
          ctx.stroke();
        }
      }
    }

    if (this.showHelpers) {
      if (wA > 28) drawBracketH(ctx, x1, x1 + wA, segY - 10, -1, '#1d4ed8', `甲走 ${Math.round(m.distA)}m`);
      if (wB > 28) drawBracketH(ctx, x2 - wB, x2, segY - 10, -1, '#c2410c', `乙走 ${Math.round(m.distB)}m`);
      drawBracketH(
        ctx,
        x1,
        x2,
        segY + 12,
        1,
        '#0f172a',
        `总路程 S = ${m.distance}m（已合走 ${Math.round(m.distA + m.distB)}m · 剩 ${Math.round(m.remainingGap)}m）`,
      );
    }
  }

  renderChaseDual(ctx, m) {
    const x1 = 68;
    const x2 = W - 56;
    const spanPx = x2 - x1;
    const pxPerM = spanPx / m.totalSpan;

    // 上半屏草地追及跑道
    ctx.fillStyle = '#dcfce7';
    ctx.fillRect(0, 142, W, 46);
    ctx.fillStyle = '#86efac';
    ctx.fillRect(x1, 138, spanPx, 6);

    const leadX = x1 + m.distance * pxPerM;
    ctx.strokeStyle = '#f59e0b';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(leadX, 70);
    ctx.lineTo(leadX, 144);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#b45309';
    ctx.font = '800 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🐇起跑点(+${m.distance}m)`, leadX, 62);

    const ax = clamp(x1 + m.posA * pxPerM, x1, x2);
    const bx = clamp(x1 + m.posB * pxPerM, x1, x2);
    this.drawVehicleBadge(ctx, bx, 108, '🐇', `兔 ${m.speedB}m/s`, '#ea580c', 1);
    this.drawVehicleBadge(ctx, ax, 132, '🐕', `犬 ${m.speedA}m/s`, '#2563eb', 1);

    if (m.completed) {
      ctx.fillStyle = '#15803d';
      ctx.font = '900 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🎯 ${m.targetTime}秒成功追上！`, ax, 78);
    }

    // 下半屏上下双排同向线段对比图
    const yDog = 250;
    const yRab = 286;

    // 猎犬总行程蓝线
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(x1, yDog - 5, Math.max(2, m.distA * pxPerM), 10);

    // 野兔：橙色虚线先领先 ΔS + 绿色奔跑段
    ctx.fillStyle = '#fed7aa';
    ctx.fillRect(x1, yRab - 5, m.distance * pxPerM, 10);
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x1, yRab - 5, m.distance * pxPerM, 10);

    ctx.fillStyle = '#ea580c';
    ctx.fillRect(leadX, yRab - 5, Math.max(2, m.distB * pxPerM), 10);

    if (this.showHelpers) {
      drawBracketH(ctx, x1, leadX, yRab + 9, 1, '#b45309', `初始路程差 ${m.distance}m`);
      if (m.distA > 20) {
        drawBracketH(ctx, x1, x1 + m.distA * pxPerM, yDog - 9, -1, '#1d4ed8', `猎犬追 ${Math.round(m.distA)}m`);
      }
      if (m.distB > 15) {
        drawBracketH(ctx, leadX, leadX + m.distB * pxPerM, yRab + 9, 1, '#c2410c', `兔跑 ${Math.round(m.distB)}m`);
      }
    }
  }

  renderRingDual(ctx, m) {
    // 上半屏椭圆环形跑道
    const cx = W / 2;
    const cy = 112;
    const rx = 148;
    const ry = 52;

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 顶部起跑旗
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🏁 起点 (1圈=${m.distance}m)`, cx, cy - ry - 14);

    const ax = cx + Math.cos(m.angleA) * rx;
    const ay = cy + Math.sin(m.angleA) * ry;
    const bx = cx + Math.cos(m.angleB) * rx;
    const by = cy + Math.sin(m.angleB) * ry;

    ctx.font = '18px sans-serif';
    ctx.fillText('🏎️', ax, ay + 5);
    ctx.fillText('🚙', bx, by + 5);

    // 下半屏：「把环形剪开拉直」线段图
    const x1 = 68;
    const x2 = W - 68;
    const spanPx = x2 - x1;
    const segY = 272;

    if (m.ringDir === 'opposite') {
      const pxPerM = spanPx / m.distance;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(x1, segY);
      ctx.lineTo(x2, segY);
      ctx.stroke();

      ctx.fillStyle = '#dc2626';
      ctx.fillRect(x1, segY - 6, m.distA * pxPerM, 12);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(x2 - m.distB * pxPerM, segY - 6, m.distB * pxPerM, 12);

      if (this.showHelpers) {
        drawBracketH(ctx, x1, x2, segY + 12, 1, '#0f172a', `✂️ 剪开拉直 1 圈 = ${m.distance}m（背向路程和 = 1圈）`);
      }
    } else {
      const maxDist = Math.max(m.distance * 1.6, m.distA, m.distance + m.distB);
      const pxPerM = spanPx / maxDist;
      const yFast = 254;
      const ySlow = 288;

      ctx.fillStyle = '#dc2626';
      ctx.fillRect(x1, yFast - 5, Math.max(2, m.distA * pxPerM), 10);

      // 慢车 + 1圈差值对比
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(x1 + m.distB * pxPerM, ySlow - 5, m.distance * pxPerM, 10);
      ctx.strokeStyle = '#d97706';
      ctx.strokeRect(x1 + m.distB * pxPerM, ySlow - 5, m.distance * pxPerM, 10);

      ctx.fillStyle = '#0284c7';
      ctx.fillRect(x1, ySlow - 5, Math.max(2, m.distB * pxPerM), 10);

      if (this.showHelpers) {
        drawBracketH(ctx, x1, x1 + m.distA * pxPerM, yFast - 8, -1, '#dc2626', `红车跑 ${Math.round(m.distA)}m`);
        drawBracketH(
          ctx,
          x1 + m.distB * pxPerM,
          x1 + (m.distB + m.distance) * pxPerM,
          ySlow + 9,
          1,
          '#b45309',
          `同向套圈需多跑 1 圈 (${m.distance}m)`,
        );
      }
    }
  }

  renderBridgeDual(ctx, m) {
    // 上半屏：跨江石拱桥 + 有车身长度的复兴号动车（红旗车头、绿旗车尾）
    const totalSceneM = m.trainLength + m.distance + m.trainLength * 0.4;
    const xStart = 52;
    const xEnd = W - 40;
    const pxPerM = (xEnd - xStart) / totalSceneM;

    const bridgeX = xStart + m.trainLength * pxPerM;
    const bridgeW = m.distance * pxPerM;
    const railY = 128;

    // 江水与桥墩
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(bridgeX, 134, bridgeW, 54);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(bridgeX, 124, bridgeW, 12);
    ctx.fillRect(bridgeX - 8, 122, 12, 66);
    ctx.fillRect(bridgeX + bridgeW - 4, 122, 12, 66);

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, railY);
    ctx.lineTo(W - 20, railY);
    ctx.stroke();

    ctx.fillStyle = '#1e3a8a';
    ctx.font = '800 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🌉 大桥长 ${m.distance}m`, bridgeX + bridgeW / 2, 64);

    // 动车车身矩形 [tailPos .. nosePos]（相对于上桥点 bridgeX）
    const noseScreenX = bridgeX + m.nosePos * pxPerM;
    const tailScreenX = bridgeX + m.tailPos * pxPerM;
    const trainW = Math.max(18, noseScreenX - tailScreenX);

    roundRect(ctx, tailScreenX, railY - 22, trainW, 20, 6);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 车头红旗 & 车尾绿旗
    ctx.fillStyle = '#ef4444';
    ctx.font = '800 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🚩车头', noseScreenX, railY - 30);
    ctx.fillStyle = '#16a34a';
    ctx.fillText('🏳️车尾', tailScreenX, railY - 30);

    // 下半屏：「桥长 + 车长」拼接线段图
    const sx = 68;
    const segSpan = W - 124;
    const segScale = segSpan / m.totalTargetDist;
    const wBridge = m.distance * segScale;
    const wTrain = m.trainLength * segScale;
    const segY = 268;

    // 桥长底槽 + 车长底槽
    roundRect(ctx, sx, segY - 8, wBridge, 16, 4);
    ctx.fillStyle = '#dbeafe';
    ctx.fill();
    roundRect(ctx, sx + wBridge, segY - 8, wTrain, 16, 4);
    ctx.fillStyle = '#dcfce7';
    ctx.fill();

    // 车头已行驶蓝色进度条
    const noseSegW = m.nosePos * segScale;
    if (noseSegW > 1) {
      roundRect(ctx, sx, segY - 5, noseSegW, 10, 4);
      ctx.fillStyle = '#2563eb';
      ctx.fill();
    }

    if (this.showHelpers) {
      drawBracketH(ctx, sx, sx + wBridge, segY - 12, -1, '#1d4ed8', `桥长 ${m.distance}m`);
      drawBracketH(ctx, sx + wBridge, sx + wBridge + wTrain, segY - 12, -1, '#15803d', `+ 车长 ${m.trainLength}m`);
      drawBracketH(
        ctx,
        sx,
        sx + wBridge + wTrain,
        segY + 12,
        1,
        '#0f172a',
        `🚩 车头完全过桥总路程 = ${m.distance} + ${m.trainLength} = ${m.totalTargetDist}m（已走 ${Math.round(m.nosePos)}m）`,
      );
    }
  }

  drawVehicleBadge(ctx, x, y, emoji, label, color, dir = 1) {
    ctx.save();
    ctx.font = '22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, x, y);

    ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    const tw = ctx.measureText(label).width + 10;
    roundRect(ctx, x - tw / 2, y - 28, tw, 16, 8);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x, y - 20);

    // 速度方向小箭头
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + dir * 14, y);
    ctx.lineTo(x + dir * 24, y);
    ctx.lineTo(x + dir * 20, y - 3.5);
    ctx.moveTo(x + dir * 24, y);
    ctx.lineTo(x + dir * 20, y + 3.5);
    ctx.stroke();
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__mathModelLab = new MathModelLabGame();
});
