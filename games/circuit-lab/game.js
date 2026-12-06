// 小小电路工坊 (circuit-lab) - 60fps 自由面包板物理实验台渲染与交互控制器
import {
  GRID_COLS,
  GRID_ROWS,
  BATTERY_EMF,
  RHEOSTAT_MIN_R,
  RHEOSTAT_MAX_R,
  RHEOSTAT_DEFAULT_R,
  SPECIMENS,
  makeNodeId,
  parseNodeId,
  areAdjacentNodes,
  canonicalEdgeKey,
  getComponentEndpoints,
  computeEquivalentResistance,
  solveCircuit,
  analyzeBulbTopology,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, TOOLS_META } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:circuit-lab';
const W = 640;
const H = 400;

// 面包板几何布局（6列 × 4行接线柱）
const BOARD = {
  x: 24,
  y: 54,
  w: 592,
  h: 332,
  originX: 80,
  originY: 98,
  stepX: 96,
  stepY: 82,
};

const FUSE_HITBOX = { x: 24, y: 8, w: 192, h: 38 };

// 预生成 38 条相邻边清单，供命中检测与键盘导航使用
const ALL_EDGES = [];
for (let r = 0; r < GRID_ROWS; r++) {
  for (let c = 0; c < GRID_COLS - 1; c++) {
    ALL_EDGES.push({ a: makeNodeId(c, r), b: makeNodeId(c + 1, r), dir: 'H', col: c, row: r });
  }
}
for (let r = 0; r < GRID_ROWS - 1; r++) {
  for (let c = 0; c < GRID_COLS; c++) {
    ALL_EDGES.push({ a: makeNodeId(c, r + 1), b: makeNodeId(c, r), dir: 'V', col: c, row: r });
  }
}

function nodeToXY(nodeId) {
  const p = parseNodeId(nodeId);
  if (!p) return { x: 0, y: 0 };
  return {
    x: BOARD.originX + p.col * BOARD.stepX,
    y: BOARD.originY + p.row * BOARD.stepY,
  };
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

function dist(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2);
}

class CircuitLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showFlowOverlay = true;
    this.viewMode = 'physical';
    this.activeTool = 'wire';
    this.activeSlotId = null;
    this.activeRheostatId = null;
    this.activePresetId = null;
    this.uidCounter = 1;

    // Pro Lab 仿真时钟与定格对照状态
    this.simPaused = false;
    this.simSpeed = 1;
    this.snapshotState = null;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneLabState(LEVELS[0].initialState);
    this.solvedCircuit = solveCircuit(this.lab);
    this.prevShortState = false;
    this.prevLitCount = 0;
    this.prevBuzzerCount = 0;

    // 交互状态
    this.selectedNode = null;
    this.dragNode = null;
    this.dragMoved = false;
    this.dragRheostatId = null;
    this.pointerXY = null;
    this.hoverEdge = null;
    this.hoverNode = null;
    this.kbdActive = false;
    this.kbdEdgeIdx = 6; // 默认聚焦上方中间附近

    // 动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.switchAngles = new Map();
    this.spdtAngles = new Map();
    this.sparks = [];
    this.burstRings = [];

    this.bindDOM();
    this.setupCanvasHiDPI();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();

    if (typeof window !== 'undefined') {
      window.__circuitLabGame = this;
    }
    this.emitLabEvent('circuit-lab:ready', { game: this });
  }

  emitLabEvent(name, detail = {}) {
    if (
      typeof window !== 'undefined'
      && typeof window.dispatchEvent === 'function'
      && typeof CustomEvent === 'function'
    ) {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    }
  }

  get currentSpec() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
  }

  cloneLabState(state) {
    return {
      fuseTripped: Boolean(state?.fuseTripped),
      testedSpecimens: Array.isArray(state?.testedSpecimens) ? [...state.testedSpecimens] : [],
      classifications: state?.classifications ? { ...state.classifications } : {},
      selectedChoice: state?.selectedChoice || '',
      components: (state?.components || []).map((c) => ({ ...c })),
    };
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
      // 忽略隐私模式存储限制
    }
  }

  bindDOM() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      totalStars: $('total-stars'),
      muteBtn: $('mute-btn'),
      chapterStrip: $('chapter-strip'),
      levelStrip: $('level-strip'),
      questionText: $('question-text'),
      speakBtn: $('speak-btn'),
      levelTag: $('level-tag'),
      canvas: $('breadboard-canvas'),
      viewPhysicalBtn: $('view-physical-btn'),
      viewSchematicBtn: $('view-schematic-btn'),
      flowToggleBtn: $('flow-toggle-btn'),
      fuseResetBtn: $('fuse-reset-btn'),
      circuitBadge: $('circuit-badge'),
      voltBadge: $('volt-badge'),
      ampBadge: $('amp-badge'),
      ctrlTools: $('ctrl-tools'),
      activeToolVal: $('active-tool-val'),
      toolGrid: $('tool-grid'),
      toolHintLine: $('tool-hint-line'),
      ctrlRheostat: $('ctrl-rheostat'),
      rheostatVal: $('rheostat-val'),
      rheostatSelector: $('rheostat-selector'),
      rheostatSlider: $('rheostat-slider'),
      rheostatLiveReadout: $('rheostat-live-readout'),
      ctrlSpecimens: $('ctrl-specimens'),
      slotSelector: $('slot-selector'),
      specimenGrid: $('specimen-grid'),
      clearSlotBtn: $('clear-slot-btn'),
      ctrlClassifier: $('ctrl-classifier'),
      classifyCountVal: $('classify-count-val'),
      classifierList: $('classifier-list'),
      ctrlChoice: $('ctrl-choice'),
      choiceList: $('choice-list'),
      sandboxTelemetry: $('sandbox-telemetry'),
      teleTopo: $('tele-topo'),
      teleBulbs: $('tele-bulbs'),
      teleCurrent: $('tele-current'),
      teleFuse: $('tele-fuse'),
      teleReq: $('tele-req'),
      telePower: $('tele-power'),
      sandboxClearBtn: $('sandbox-clear-btn'),
      submitBtn: $('submit-btn'),
      helperRow: $('helper-row'),
      hintBtn: $('hint-btn'),
      resetBtn: $('reset-btn'),
      feedbackBox: $('feedback-box'),
      scienceCard: $('science-card'),
      scienceTitle: $('science-title'),
      scienceBody: $('science-body'),
      scienceFormula: $('science-formula'),
      nextBtn: $('next-btn'),
    };
    this.ctx = this.dom.canvas.getContext('2d');
  }

  setupCanvasHiDPI() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dom.canvas.width = W * dpr;
    this.dom.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindEvents() {
    this.dom.muteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.dom.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.dom.speakBtn.addEventListener('click', () => {
      sound.init();
      const spec = this.currentSpec;
      if (spec.isSandbox) {
        sound.speak('sandbox', spec.question);
      } else {
        sound.speak(null, spec.question);
      }
    });

    this.dom.viewPhysicalBtn?.addEventListener('click', () => this.setViewMode('physical'));
    this.dom.viewSchematicBtn?.addEventListener('click', () => this.setViewMode('schematic'));

    this.dom.rheostatSlider?.addEventListener('input', (e) => {
      const rheo = this.getActiveRheostat();
      if (!rheo) return;
      const val = Number(e?.target?.value);
      if (Number.isFinite(val)) {
        this.setRheostatResistance(rheo.id, val);
      }
    });

    this.dom.flowToggleBtn.addEventListener('click', () => {
      this.showFlowOverlay = !this.showFlowOverlay;
      this.dom.flowToggleBtn.classList.toggle('active', this.showFlowOverlay);
      this.dom.flowToggleBtn.setAttribute('aria-pressed', String(this.showFlowOverlay));
      this.dom.flowToggleBtn.textContent = this.showFlowOverlay ? '⚡ 电流读数：开' : '⚡ 电流读数：关';
      sound.playClick();
    });

    this.dom.fuseResetBtn.addEventListener('click', () => this.resetFuse());

    this.dom.clearSlotBtn.addEventListener('click', () => {
      const slot = this.getActiveMaterialSlot();
      if (!slot) return;
      slot.specimen = null;
      sound.playErase();
      this.recomputeCircuit(true);
      this.renderSpecimens();
    });

    this.dom.sandboxClearBtn.addEventListener('click', () => {
      if (!this.isSandbox) return;
      this.lab.components = [];
      this.lab.fuseTripped = false;
      this.selectedNode = null;
      this.activeSlotId = null;
      sound.playErase();
      this.recomputeCircuit(false);
      this.syncPanels();
      this.setFeedback('面包板已清空！选择工具箱里的电池、导线、开关和灯泡自由搭建吧！', '');
    });

    this.dom.submitBtn.addEventListener('click', () => this.handleVerify());
    this.dom.hintBtn.addEventListener('click', () => this.handleHint());
    this.dom.resetBtn.addEventListener('click', () => this.handleReset());
    this.dom.nextBtn.addEventListener('click', () => {
      if (this.levelIdx + 1 < LEVELS.length) {
        this.loadLevel(this.levelIdx + 1, true);
      } else {
        this.enterSandbox();
      }
    });

    // Canvas 指针交互（鼠标 + 触控统一）
    const canvas = this.dom.canvas;
    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointerleave', () => {
      this.hoverEdge = null;
      this.hoverNode = null;
      this.pointerXY = null;
    });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const pt = this.clientToCanvas(e.clientX, e.clientY);
      const edge = this.findNearestEdge(pt.x, pt.y, 28);
      if (edge) this.eraseAtEdge(edge.a, edge.b);
    });

    // 键盘无障碍与快捷键
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  clientToCanvas(clientX, clientY) {
    const rect = this.dom.canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  findNearestNode(x, y, maxDist = 22) {
    let best = null;
    let bestD = maxDist;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const id = makeNodeId(c, r);
        const pos = nodeToXY(id);
        const d = dist(x, y, pos.x, pos.y);
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
    }
    return best;
  }

  findNearestEdge(x, y, maxDist = 28) {
    let best = null;
    let bestD = maxDist;
    for (const edge of ALL_EDGES) {
      const pa = nodeToXY(edge.a);
      const pb = nodeToXY(edge.b);
      const mx = (pa.x + pb.x) * 0.5;
      const my = (pa.y + pb.y) * 0.5;
      const d = dist(x, y, mx, my);
      if (d < bestD) {
        bestD = d;
        best = edge;
      }
    }
    return best;
  }

  getComponentOnEdge(a, b) {
    const key = canonicalEdgeKey(a, b);
    return this.lab.components.find((c) => {
      if (canonicalEdgeKey(c.a, c.b) === key) return true;
      if (c.type === 'spdt' && c.c && canonicalEdgeKey(c.a, c.c) === key) return true;
      return false;
    }) || null;
  }

  getActiveMaterialSlot() {
    const slots = this.lab.components.filter((c) => c.type === 'materialSlot');
    if (slots.length === 0) return null;
    const found = slots.find((s) => s.id === this.activeSlotId);
    if (found) return found;
    this.activeSlotId = slots[0].id;
    return slots[0];
  }

  getActiveRheostat() {
    const rheos = this.lab.components.filter((c) => c.type === 'rheostat');
    if (rheos.length === 0) return null;
    const found = rheos.find((r) => r.id === this.activeRheostatId);
    if (found) return found;
    this.activeRheostatId = rheos[0].id;
    return rheos[0];
  }

  setViewMode(mode) {
    const next = mode === 'schematic' ? 'schematic' : 'physical';
    if (this.viewMode === next) return;
    this.viewMode = next;
    if (this.dom.viewPhysicalBtn) {
      this.dom.viewPhysicalBtn.classList.toggle('active', next === 'physical');
      this.dom.viewPhysicalBtn.setAttribute('aria-pressed', String(next === 'physical'));
    }
    if (this.dom.viewSchematicBtn) {
      this.dom.viewSchematicBtn.classList.toggle('active', next === 'schematic');
      this.dom.viewSchematicBtn.setAttribute('aria-pressed', String(next === 'schematic'));
    }
    sound.playClick();
    this.setFeedback(
      next === 'schematic'
        ? '📐 已切换至 IEC 标准电路原理图视图！支持直接点击开关、拖动变阻器和铺设元件。'
        : '🔋 已切换回实物面包板视图！',
      '',
    );
    this.emitLabEvent('circuit-lab:state', { game: this, reason: 'viewMode' });
  }

  setSimPaused(paused) {
    this.simPaused = Boolean(paused);
  }

  setSimSpeed(speed) {
    const sp = Number(speed);
    if (Number.isFinite(sp) && sp > 0) this.simSpeed = sp;
  }

  stepSimulation(dt = 0.08) {
    this.simPaused = true;
    this.update(dt, true);
    this.draw();
  }

  setSnapshot(snap) {
    this.snapshotState = snap || null;
  }

  setRheostatResistance(compId, ohms) {
    const target = this.lab.components.find((c) => c.id === compId && c.type === 'rheostat')
      || this.getActiveRheostat();
    if (!target) return;
    const raw = Number(ohms);
    if (!Number.isFinite(raw)) return;
    const clamped = Math.round(Math.max(RHEOSTAT_MIN_R, Math.min(RHEOSTAT_MAX_R, raw)) * 2) / 2;
    target.resistance = clamped;
    this.activeRheostatId = target.id;
    this.recomputeCircuit(false);
    this.renderRheostatPanel();
  }

  getSceneLabel() {
    if (!this.isSandbox) {
      const lvl = LEVELS[this.levelIdx];
      return `第${lvl.id}关·${lvl.title.split('：')[0]}`;
    }
    if (this.activePresetTitle) return this.activePresetTitle;
    return '自由实验台';
  }

  loadPresetState(preset) {
    if (!preset || !preset.state) return;
    if (!this.isSandbox) {
      this.isSandbox = true;
      this.solved = false;
      this.dom.questionText.textContent = SANDBOX_MODE.question;
      this.dom.levelTag.textContent = '🧪 自由实验台';
      this.dom.scienceCard.hidden = true;
      this.dom.submitBtn.hidden = true;
      this.dom.hintBtn.hidden = true;
      this.dom.helperRow.classList.add('single');
    }
    this.activePresetId = preset.id || null;
    this.activePresetTitle = (preset.label || '经典电路').replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, '').trim();
    this.lab = this.cloneLabState(preset.state);
    this.selectedNode = null;
    this.dragNode = null;
    this.dragRheostatId = null;
    this.sparks = [];
    this.burstRings = [];
    const slot = this.lab.components.find((c) => c.type === 'materialSlot');
    this.activeSlotId = slot ? slot.id : null;
    const rheo = this.lab.components.find((c) => c.type === 'rheostat');
    this.activeRheostatId = rheo ? rheo.id : null;
    sound.playWireSnap();
    this.recomputeCircuit(false);
    this.renderNav();
    this.syncPanels();
    this.setFeedback(`已加载「${preset.label}」：${preset.tip || preset.summary || ''}`, '');
    this.emitLabEvent('circuit-lab:level', {
      game: this,
      isSandbox: true,
      presetId: this.activePresetId,
    });
  }

  getAllowedTools() {
    return this.currentSpec.tools || [];
  }

  // ==================== 关卡与沙盒加载 ====================
  loadLevel(idx, announceChapter = false) {
    this.isSandbox = false;
    this.activePresetId = null;
    this.activePresetTitle = '';
    const prevChapter = LEVELS[this.levelIdx]?.chapter;
    this.levelIdx = Math.max(0, Math.min(LEVELS.length - 1, idx));
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.selectedNode = null;
    this.dragNode = null;
    this.dragRheostatId = null;
    this.sparks = [];
    this.burstRings = [];
    this.lab = this.cloneLabState(level.initialState);

    const tools = this.getAllowedTools();
    this.activeTool = tools.length > 0 ? tools[0] : '';

    const firstSlot = this.lab.components.find((c) => c.type === 'materialSlot');
    this.activeSlotId = firstSlot ? firstSlot.id : null;
    const firstRheo = this.lab.components.find((c) => c.type === 'rheostat');
    this.activeRheostatId = firstRheo ? firstRheo.id : null;

    this.prevShortState = false;
    this.prevLitCount = 0;
    this.prevBuzzerCount = 0;
    this.recomputeCircuit(false);

    this.dom.questionText.textContent = level.question;
    this.dom.levelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.dom.scienceCard.hidden = true;
    this.dom.submitBtn.hidden = false;
    this.dom.hintBtn.hidden = false;
    this.dom.helperRow.classList.remove('single');

    if (this.solvedCircuit.shortCircuit) {
      this.setFeedback('⚠️ 警报：当前电路发生短路，保险丝已熔断保护！找出短路源并修复后点击「⚡ 复位保险丝」。', 'err');
    } else if (level.availableSpecimens) {
      this.setFeedback('点击右侧托盘里的实验材料夹进鳄鱼夹，实时观察小灯泡亮不亮吧！', '');
    } else {
      this.setFeedback('在面包板上点击相邻接线柱（或直接拖动）连接电路，完成后点击「✅ 验证实验结果」！', '');
    }

    this.renderNav();
    this.syncPanels();
    this.emitLabEvent('circuit-lab:level', {
      game: this,
      isSandbox: false,
      levelId: level.id,
      presetId: null,
    });

    if (announceChapter && level.chapter !== prevChapter) {
      sound.speak(`chapter_${level.chapter}`);
    }
  }

  enterSandbox() {
    this.isSandbox = true;
    this.activePresetId = 'parallel_double';
    this.activePresetTitle = '并联双灯';
    this.solved = false;
    this.selectedNode = null;
    this.dragNode = null;
    this.dragRheostatId = null;
    this.sparks = [];
    this.burstRings = [];
    this.lab = this.cloneLabState(SANDBOX_MODE.initialState);
    this.activeTool = 'wire';
    this.activeSlotId = null;
    this.activeRheostatId = null;
    this.prevShortState = false;
    this.prevLitCount = 0;
    this.prevBuzzerCount = 0;
    this.recomputeCircuit(false);

    this.dom.questionText.textContent = SANDBOX_MODE.question;
    this.dom.levelTag.textContent = '🧪 自由实验台';
    this.dom.scienceCard.hidden = true;
    this.dom.submitBtn.hidden = true;
    this.dom.hintBtn.hidden = true;
    this.dom.helperRow.classList.add('single');
    this.setFeedback('已进入自由面包板实验台！点上方预设或「📖 原理与经典电路」图库，秒切调光台灯、楼梯双控开关与串并联对比。', '');

    this.renderNav();
    this.syncPanels();
    this.emitLabEvent('circuit-lab:level', {
      game: this,
      isSandbox: true,
      presetId: 'sandbox',
    });
    sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    if (!this.isSandbox) return;
    this.loadPresetState(preset);
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      this.activePresetId = 'parallel_double';
      this.activePresetTitle = '并联双灯';
      this.lab = this.cloneLabState(SANDBOX_MODE.initialState);
      this.selectedNode = null;
      this.activeSlotId = null;
      this.activeRheostatId = null;
      this.recomputeCircuit(false);
      this.syncPanels();
      this.setFeedback('已重置为初始并联双灯演示电路！', '');
      this.emitLabEvent('circuit-lab:reset', { game: this, isSandbox: true });
    } else {
      this.loadLevel(this.levelIdx, false);
      this.emitLabEvent('circuit-lab:reset', { game: this, isSandbox: false });
    }
  }

  // ==================== 导航与面板渲染 ====================
  renderNav() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.dom.totalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;

    const activeChap = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;

    this.dom.chapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.isSandbox && activeChap === ch.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} 第${ch.id}篇 · ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((l) => l.chapter === ch.id);
        this.loadLevel(Math.max(0, firstIdx), true);
      });
      this.dom.chapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台';
    sbBtn.addEventListener('click', () => {
      sound.playClick();
      this.enterSandbox();
    });
    this.dom.chapterStrip.appendChild(sbBtn);

    // 关卡直选条 / 沙盒预设条
    this.dom.levelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => this.applySandboxPreset(preset));
        this.dom.levelStrip.appendChild(btn);
      }
    } else {
      const chapLevels = LEVELS.filter((l) => l.chapter === activeChap);
      for (const lvl of chapLevels) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isCurrent = LEVELS[this.levelIdx].id === lvl.id;
        btn.className = `lv-pill${isCurrent ? ' active' : ''}`;
        const stars = this.progress[lvl.id] || 0;
        const starStr = stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
        btn.innerHTML = `<span class="lv-num">第 ${lvl.id} 关 · ${lvl.title.split('：')[0]}</span><span class="lv-stars">${starStr}</span>`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this.loadLevel(lvl.id - 1, false);
        });
        this.dom.levelStrip.appendChild(btn);
      }
    }
  }

  syncPanels() {
    const spec = this.currentSpec;
    const tools = this.getAllowedTools();

    // 1. 工具箱
    this.dom.ctrlTools.hidden = tools.length === 0;
    if (tools.length > 0) this.renderToolGrid(tools);

    // 1.5 滑动变阻器连续调阻面板（只要面包板上有变阻器即自动显示）
    const rheos = this.lab.components.filter((c) => c.type === 'rheostat');
    if (this.dom.ctrlRheostat) {
      this.dom.ctrlRheostat.hidden = rheos.length === 0;
      if (rheos.length > 0) this.renderRheostatPanel();
    }

    // 2. 材料检测托盘（第 7 关自带测试+分类二合一列表，避免重复占位）
    const classifyList = spec.classifySpecimens || [];
    const hasSlotOnBoard = this.lab.components.some((c) => c.type === 'materialSlot');
    const showSpecimens = classifyList.length === 0
      && Boolean(spec.availableSpecimens && spec.availableSpecimens.length > 0)
      && (!this.isSandbox || hasSlotOnBoard);
    this.dom.ctrlSpecimens.hidden = !showSpecimens;
    if (showSpecimens) this.renderSpecimens();

    // 3. 侦探材料分类表（第 7 关）
    this.dom.ctrlClassifier.hidden = classifyList.length === 0;
    if (classifyList.length > 0) this.renderClassifier(classifyList);

    // 4. 科学结论选择题
    const choices = spec.choices || [];
    this.dom.ctrlChoice.hidden = choices.length === 0;
    if (choices.length > 0) this.renderChoices(choices);

    // 5. 自由实验台遥测仪表
    this.dom.sandboxTelemetry.hidden = !this.isSandbox;
    this.updateTelemetryUI();
  }

  renderToolGrid(tools) {
    this.dom.toolGrid.innerHTML = '';
    const activeMeta = TOOLS_META[this.activeTool] || TOOLS_META[tools[0]];
    if (activeMeta) {
      this.activeTool = activeMeta.id;
      this.dom.activeToolVal.textContent = `${activeMeta.icon} ${activeMeta.name}`;
    }

    const hintMap = {
      wire: '点击相邻接线柱（或直接拖动）铺设导线；再次点击已有导线可拆除。',
      battery: '点击空位或导线安装 1.5V 电池（默认正极朝上/朝右）；再点一次可翻转正负极！',
      bulb: '点击空位或导线安装小灯泡，通电后可观察真实发光亮度差异。',
      switch: '点击空位或导线安装单刀开关；随时直接点击开关闸刀即可切换通断！',
      rheostat: '点击空位或导线安装滑动变阻器（0~20Ω），在画布拖动滑片或使用右侧滑块平滑调光！',
      buzzer: '点击空位或导线安装警报蜂鸣器，通电后会发出响亮提示音。',
      materialSlot: '点击空位或导线安装鳄鱼夹检测口，随后在材料托盘选物品测试导电性！',
      eraser: '点击或划过任何非固定元件即可将其安全拆除。',
    };
    this.dom.toolHintLine.textContent = hintMap[this.activeTool] || '';

    for (const toolId of tools) {
      const meta = TOOLS_META[toolId];
      if (!meta) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tool-btn${toolId === 'eraser' ? ' eraser' : ''}${this.activeTool === toolId ? ' active' : ''}`;
      btn.dataset.tool = toolId;
      btn.innerHTML = `<span class="tool-icon">${meta.icon}</span><span class="tool-name">${meta.name}</span><span class="tool-sub">${meta.shortTip}</span>`;
      btn.addEventListener('click', () => {
        this.activeTool = toolId;
        this.selectedNode = null;
        sound.playClick();
        this.renderToolGrid(tools);
      });
      this.dom.toolGrid.appendChild(btn);
    }
  }

  renderRheostatPanel() {
    if (!this.dom.ctrlRheostat) return;
    const rheos = this.lab.components.filter((c) => c.type === 'rheostat');
    if (rheos.length === 0) {
      this.dom.ctrlRheostat.hidden = true;
      return;
    }
    this.dom.ctrlRheostat.hidden = false;
    const active = this.getActiveRheostat();
    const val = Number(active?.resistance ?? RHEOSTAT_DEFAULT_R);

    if (this.dom.rheostatSelector) {
      if (rheos.length > 1) {
        this.dom.rheostatSelector.hidden = false;
        this.dom.rheostatSelector.innerHTML = '';
        for (const r of rheos) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `slot-pill${active && active.id === r.id ? ' active' : ''}`;
          btn.textContent = `🎛️ ${r.label || '变阻器'}：${Number(r.resistance ?? RHEOSTAT_DEFAULT_R).toFixed(1)}Ω`;
          btn.addEventListener('click', () => {
            this.activeRheostatId = r.id;
            sound.playClick();
            this.renderRheostatPanel();
          });
          this.dom.rheostatSelector.appendChild(btn);
        }
      } else {
        this.dom.rheostatSelector.hidden = true;
      }
    }

    if (this.dom.rheostatVal) {
      this.dom.rheostatVal.textContent = `${val.toFixed(1)} Ω`;
    }
    if (this.dom.rheostatSlider) {
      this.dom.rheostatSlider.value = String(val);
    }
    if (this.dom.rheostatLiveReadout) {
      const br = active ? this.solvedCircuit.branches[active.id] : null;
      const iStr = br ? br.amps.toFixed(2) : '0.00';
      const uDrop = br ? Math.abs(br.voltage).toFixed(2) : '0.00';
      this.dom.rheostatLiveReadout.textContent = `当前分压 U = ${uDrop} V · 支路电流 I = ${iStr} A · 整机等效电阻 ${computeEquivalentResistance(this.solvedCircuit).label}`;
    }
  }

  renderSpecimens() {
    const specIds = this.currentSpec.availableSpecimens || [];
    const slots = this.lab.components.filter((c) => c.type === 'materialSlot');
    const activeSlot = this.getActiveMaterialSlot();

    // 若面包板上有多个检测夹（如第 8 关），提供快速切换按钮
    if (slots.length > 1) {
      this.dom.slotSelector.hidden = false;
      this.dom.slotSelector.innerHTML = '';
      for (const s of slots) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `slot-pill${activeSlot && activeSlot.id === s.id ? ' active' : ''}`;
        const curName = s.specimen ? SPECIMENS[s.specimen]?.name : '空';
        btn.textContent = `🗜️ ${s.label || '检测夹'}：${curName}`;
        btn.addEventListener('click', () => {
          this.activeSlotId = s.id;
          sound.playClick();
          this.renderSpecimens();
        });
        this.dom.slotSelector.appendChild(btn);
      }
    } else {
      this.dom.slotSelector.hidden = true;
    }

    this.dom.specimenGrid.innerHTML = '';
    for (const id of specIds) {
      const item = SPECIMENS[id];
      if (!item) continue;
      const isCurrent = activeSlot && activeSlot.specimen === id;
      const tested = this.lab.testedSpecimens.includes(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `specimen-btn${isCurrent ? ' active' : ''}`;
      btn.dataset.specimen = id;
      btn.innerHTML = `
        <span class="spec-icon">${item.icon}</span>
        <span class="spec-meta">
          <span class="spec-name">${item.name}</span>
          <span class="spec-mat">${item.material}</span>
        </span>
        ${tested ? '<span class="spec-badge">已测</span>' : ''}
      `;
      btn.addEventListener('click', () => this.equipSpecimen(id));
      this.dom.specimenGrid.appendChild(btn);
    }
  }

  equipSpecimen(specimenId) {
    const slot = this.getActiveMaterialSlot();
    if (!slot || !SPECIMENS[specimenId]) return;
    slot.specimen = specimenId;
    if (!this.lab.testedSpecimens.includes(specimenId)) {
      this.lab.testedSpecimens.push(specimenId);
    }
    this.recomputeCircuit(true);

    const spec = SPECIMENS[specimenId];
    if (this.solvedCircuit.shortCircuit) {
      this.setFeedback(`⚠️ 在「${slot.label || '检测夹'}」夹入${spec.name}后发生短路！保险丝已熔断，请换上绝缘体并复位保险丝。`, 'err');
    } else if (this.solvedCircuit.fuseTripped) {
      this.setFeedback(`已将「${spec.name}」夹入${slot.label || '检测夹'}！当前保险丝仍处于熔断状态，请点击「⚡ 复位保险丝」恢复供电。`, 'warn');
    } else if (spec.isConductor && this.solvedCircuit.poweredBulbCount > 0) {
      sound.playConductorDing();
      this.setFeedback(`✨ 「${spec.name}」接入后小灯泡亮起来了！电流可以顺利通过它！`, 'ok');
    } else if (!spec.isConductor) {
      sound.playInsulatorThud();
      this.setFeedback(`🛡️ 「${spec.name}」接入后小灯泡没有亮，电流被牢牢挡住了！`, '');
    } else {
      sound.playWireSnap();
    }

    this.renderSpecimens();
    if (this.currentSpec.classifySpecimens) {
      this.renderClassifier(this.currentSpec.classifySpecimens);
    }
  }

  renderClassifier(specIds) {
    const done = specIds.filter((id) => Boolean(this.lab.classifications[id])).length;
    this.dom.classifyCountVal.textContent = `${done} / ${specIds.length}`;
    this.dom.classifierList.innerHTML = '';
    const activeSlot = this.getActiveMaterialSlot();

    for (const id of specIds) {
      const item = SPECIMENS[id];
      if (!item) continue;
      const cur = this.lab.classifications[id] || '';
      const isActive = activeSlot && activeSlot.specimen === id;
      const tested = this.lab.testedSpecimens.includes(id);
      const row = document.createElement('div');
      row.className = `classify-row${isActive ? ' testing' : ''}`;

      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'classify-test-btn';
      testBtn.title = '点击立即夹进检测夹测试';
      testBtn.innerHTML = `<span>${item.icon}</span><span>${item.name}</span>${isActive ? '<span class="spec-badge">检测中</span>' : tested ? '<span class="spec-badge">已测</span>' : ''}`;
      testBtn.addEventListener('click', () => this.equipSpecimen(id));

      const actions = document.createElement('div');
      actions.className = 'classify-actions';

      const condBtn = document.createElement('button');
      condBtn.type = 'button';
      condBtn.className = `cls-btn conductor${cur === 'conductor' ? ' active' : ''}`;
      condBtn.textContent = '⚡ 导体';
      condBtn.addEventListener('click', () => {
        this.lab.classifications[id] = 'conductor';
        sound.playClick();
        this.renderClassifier(specIds);
      });

      const insBtn = document.createElement('button');
      insBtn.type = 'button';
      insBtn.className = `cls-btn insulator${cur === 'insulator' ? ' active' : ''}`;
      insBtn.textContent = '🛡️ 绝缘体';
      insBtn.addEventListener('click', () => {
        this.lab.classifications[id] = 'insulator';
        sound.playClick();
        this.renderClassifier(specIds);
      });

      actions.append(condBtn, insBtn);
      row.append(testBtn, actions);
      this.dom.classifierList.appendChild(row);
    }
  }

  renderChoices(choices) {
    this.dom.choiceList.innerHTML = '';
    for (const ch of choices) {
      const active = this.lab.selectedChoice === ch.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'radio';
      btn.setAttribute('aria-checked', String(active));
      btn.className = `choice-btn${active ? ' active' : ''}`;
      btn.innerHTML = `<span class="choice-letter">${ch.label}</span><span class="choice-text">${ch.text}</span>`;
      btn.addEventListener('click', () => {
        this.lab.selectedChoice = ch.id;
        sound.playClick();
        this.renderChoices(choices);
      });
      this.dom.choiceList.appendChild(btn);
    }
  }

  // ==================== 电路实时求解与状态同步 ====================
  recomputeCircuit(withAudio = true) {
    const res = solveCircuit(this.lab);
    if (res.shortCircuit) {
      this.lab.fuseTripped = true;
    }
    this.solvedCircuit = res;

    if (withAudio) {
      if (res.shortCircuit && !this.prevShortState) {
        sound.playShortZap();
        this.spawnShortSparks(res);
      } else if (!res.fuseTripped && res.poweredBulbCount > this.prevLitCount) {
        sound.playBulbHum(res.maxBrightness);
      }
      if (!res.fuseTripped && res.activeBuzzerCount > this.prevBuzzerCount) {
        sound.playBuzzerTone();
      }
    }

    this.prevShortState = res.shortCircuit;
    this.prevLitCount = res.poweredBulbCount;
    this.prevBuzzerCount = res.activeBuzzerCount;
    this.updateTelemetryUI();
    this.emitLabEvent('circuit-lab:state', { game: this, solved: res });
  }

  updateTelemetryUI() {
    const res = this.solvedCircuit;
    const fuseBtn = this.dom.fuseResetBtn;

    fuseBtn.hidden = !res.fuseTripped;

    if (res.shortCircuit) {
      this.dom.circuitBadge.className = 'status-pill state-short';
      this.dom.circuitBadge.textContent = '⚠️ 短路！保险丝熔断';
      this.dom.voltBadge.textContent = '🔋 已断电保护';
      this.dom.ampBadge.textContent = `💥 过流 ${res.faultCurrent.toFixed(1)} A`;
    } else if (res.fuseTripped) {
      this.dom.circuitBadge.className = 'status-pill state-short';
      this.dom.circuitBadge.textContent = '🛡️ 请复位保险丝';
      this.dom.voltBadge.textContent = '🔋 待复位';
      this.dom.ampBadge.textContent = '⚡ 0.00 A';
    } else if (res.poweredBulbCount > 0 || res.activeBuzzerCount > 0) {
      const topo = analyzeBulbTopology(this.lab, res);
      const topoText = topo === 'series'
        ? '🔗 串联亮灯'
        : topo === 'parallel'
          ? '🌿 并联满亮'
          : res.maxBrightness >= 1.45
            ? '🌟 超亮通电'
            : '💡 闭合通电';
      this.dom.circuitBadge.className = 'status-pill state-lit';
      this.dom.circuitBadge.textContent = topoText;
      this.dom.voltBadge.textContent = `🔋 ${res.sourceVoltage.toFixed(1)} V`;
      this.dom.ampBadge.textContent = `⚡ ${res.totalCurrent.toFixed(2)} A`;
    } else {
      this.dom.circuitBadge.className = 'status-pill state-idle';
      this.dom.circuitBadge.textContent = '⏳ 未形成闭合回路';
      this.dom.voltBadge.textContent = `🔋 ${res.sourceVoltage.toFixed(1)} V`;
      this.dom.ampBadge.textContent = '⚡ 0.00 A';
    }

    if (this.isSandbox) {
      const topo = analyzeBulbTopology(this.lab, res);
      const topoLabels = {
        none: '等待闭合',
        single: '单灯闭合回路',
        series: '串联回路（分压变暗）',
        parallel: '并联回路（独立满亮）',
        mixed: '混联回路',
        fault: '短路故障',
      };
      this.dom.teleTopo.textContent = topoLabels[topo] || '等待闭合';
      this.dom.teleBulbs.textContent = res.poweredBulbCount > 0
        ? `${res.poweredBulbCount} 盏亮 · 亮度 ${res.maxBrightness.toFixed(2)}x`
        : '0 盏发光';
      this.dom.teleCurrent.textContent = res.shortCircuit
        ? `过载 ${res.faultCurrent.toFixed(1)} A`
        : `${res.totalCurrent.toFixed(2)} A`;
      this.dom.teleFuse.textContent = res.fuseTripped ? '已熔断保护' : '正常通电';
      this.dom.teleFuse.className = `tele-v ${res.fuseTripped ? 'red' : 'green'}`;
      if (this.dom.teleReq) {
        this.dom.teleReq.textContent = computeEquivalentResistance(res).label;
      }
      if (this.dom.telePower) {
        const totalP = res.powerCut ? 0 : res.sourceVoltage * res.totalCurrent;
        this.dom.telePower.textContent = `${totalP.toFixed(2)} W`;
      }
    }

    if (this.dom.ctrlRheostat && !this.dom.ctrlRheostat.hidden) {
      this.renderRheostatPanel();
    }
  }

  resetFuse() {
    if (!this.lab.fuseTripped) return;
    // 先尝试复位再立即重算：如果短路还在，保险丝会立刻再次熔断给出教学反馈！
    const testRes = solveCircuit({ ...this.lab, fuseTripped: false });
    if (testRes.shortCircuit) {
      this.lab.fuseTripped = true;
      this.solvedCircuit = testRes;
      sound.playShortZap();
      this.spawnShortSparks(testRes);
      this.setFeedback('💥 短路还没有排除！保险丝刚合上就再次熔断了！请先拆除多余短路导线或换上绝缘体。', 'err');
      this.updateTelemetryUI();
      return;
    }

    this.lab.fuseTripped = false;
    this.prevShortState = false;
    this.sparks = [];
    sound.playFuseReset();
    this.recomputeCircuit(true);
    this.setFeedback('🛡️ 保险丝复位成功，电路恢复安全供电！', 'ok');
  }

  // ==================== 面包板交互逻辑 ====================
  onPointerDown(e) {
    sound.init();
    this.kbdActive = false;
    const pt = this.clientToCanvas(e.clientX, e.clientY);
    this.pointerXY = pt;

    // 1. 直接点击画布左上角玻璃管保险丝可复位
    if (
      this.lab.fuseTripped
      && pt.x >= FUSE_HITBOX.x && pt.x <= FUSE_HITBOX.x + FUSE_HITBOX.w
      && pt.y >= FUSE_HITBOX.y && pt.y <= FUSE_HITBOX.y + FUSE_HITBOX.h
    ) {
      this.resetFuse();
      return;
    }

    // 2. 点击已有开关或检测夹（非拆除模式下优先直接交互！）
    const edgeNear = this.findNearestEdge(pt.x, pt.y, 26);
    if (edgeNear) {
      const existing = this.getComponentOnEdge(edgeNear.a, edgeNear.b);
      if (existing && this.activeTool !== 'eraser') {
        if (existing.type === 'switch') {
          existing.closed = !existing.closed;
          sound.playSwitchClick(existing.closed);
          this.spawnRing(edgeNear.a, edgeNear.b, existing.closed ? '#34d399' : '#94a3b8');
          this.recomputeCircuit(true);
          this.setFeedback(
            existing.closed
              ? `✅ 已合上「${existing.label || '开关'}」，观察电路通路变化！`
              : `⭕ 已断开「${existing.label || '开关'}」，该支路电流已切断！`,
            '',
          );
          return;
        }
        if (existing.type === 'spdt') {
          existing.throwIndex = existing.throwIndex === 1 ? 0 : 1;
          sound.playSwitchClick(true);
          const activeTarget = existing.throwIndex === 1 ? existing.c : existing.b;
          this.spawnRing(existing.a, activeTarget, '#38bdf8');
          this.recomputeCircuit(true);
          this.setFeedback(
            `🔀 已切换「${existing.label || '双控开关'}」至${existing.throwIndex === 0 ? '上联线' : '下联线'}，当前灯具${this.solvedCircuit.poweredBulbCount > 0 ? '已点亮 💡' : '已熄灭 🌙'}！`,
            '',
          );
          return;
        }
        if (existing.type === 'rheostat') {
          this.activeRheostatId = existing.id;
          this.dragRheostatId = existing.id;
          sound.playClick();
          this.updateRheostatFromPoint(existing, pt);
          this.setFeedback(`🎛️ 正在调节「${existing.label || '滑动变阻器'}」阻值：${Number(existing.resistance).toFixed(1)} Ω`, '');
          return;
        }
        if (existing.type === 'materialSlot') {
          this.activeSlotId = existing.id;
          sound.playClick();
          this.renderSpecimens();
          this.setFeedback(`已选中「${existing.label || '检测夹'}」，请在右侧托盘选择材料夹入！`, '');
          return;
        }
      }
    }

    // 3. 检测是否点在接线柱上（支持拖动连线 & 两步点击连线）
    const node = this.findNearestNode(pt.x, pt.y, 20);
    if (node && this.getAllowedTools().length > 0) {
      this.dragNode = node;
      this.dragMoved = false;
      return;
    }

    // 4. 点击边中点直接放置/拆除元件
    if (edgeNear && this.getAllowedTools().length > 0) {
      this.applyActiveToolOnEdge(edgeNear.a, edgeNear.b, false);
    }
  }

  updateRheostatFromPoint(comp, pt) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const proj = (pt.x - mx) * ux + (pt.y - my) * uy;
    const t = Math.max(0, Math.min(1, (proj + 22) / 44));
    const ohms = Math.round(t * 40) * 0.5;
    this.setRheostatResistance(comp.id, ohms);
  }

  onPointerMove(e) {
    const pt = this.clientToCanvas(e.clientX, e.clientY);
    this.pointerXY = pt;
    this.hoverNode = this.findNearestNode(pt.x, pt.y, 20);
    this.hoverEdge = this.findNearestEdge(pt.x, pt.y, 26);

    if (this.dragRheostatId) {
      const rheo = this.lab.components.find((c) => c.id === this.dragRheostatId && c.type === 'rheostat');
      if (rheo) this.updateRheostatFromPoint(rheo, pt);
      return;
    }

    if (this.dragNode && this.hoverNode && this.hoverNode !== this.dragNode) {
      if (areAdjacentNodes(this.dragNode, this.hoverNode)) {
        this.dragMoved = true;
        if (this.activeTool === 'wire') {
          this.placeWireIfEmpty(this.dragNode, this.hoverNode);
          this.dragNode = this.hoverNode;
        } else if (this.activeTool === 'eraser') {
          this.eraseAtEdge(this.dragNode, this.hoverNode);
          this.dragNode = this.hoverNode;
        } else {
          // 拖动一格放置定向元件（例如从下往上拖电池，正极自动朝上！）
          this.applyActiveToolOnEdge(this.dragNode, this.hoverNode, true);
          this.dragNode = null;
        }
      }
    }
  }

  onPointerUp() {
    if (this.dragRheostatId) {
      this.dragRheostatId = null;
      return;
    }
    if (this.dragNode) {
      if (!this.dragMoved) {
        const clickedNode = this.dragNode;
        if (this.selectedNode && this.selectedNode === clickedNode) {
          this.selectedNode = null;
        } else if (this.selectedNode && areAdjacentNodes(this.selectedNode, clickedNode)) {
          this.applyActiveToolOnEdge(this.selectedNode, clickedNode, true);
          this.selectedNode = null;
        } else {
          this.selectedNode = clickedNode;
          sound.playClick();
        }
      }
      this.dragNode = null;
      this.dragMoved = false;
    }
  }

  placeWireIfEmpty(a, b) {
    const existing = this.getComponentOnEdge(a, b);
    if (existing) return;
    this.lab.components.push({
      id: `u_w_${this.uidCounter++}`,
      type: 'wire',
      a,
      b,
      locked: false,
    });
    sound.playWireSnap();
    this.spawnRing(a, b, '#fbbf24');
    this.recomputeCircuit(true);
  }

  eraseAtEdge(a, b) {
    const existing = this.getComponentOnEdge(a, b);
    if (!existing) return;
    if (existing.locked) {
      sound.playWrong();
      this.setFeedback('🔒 这是实验台固定底座元件，不能拆除哦！', 'warn');
      return;
    }
    this.lab.components = this.lab.components.filter((c) => c.id !== existing.id);
    if (this.activeSlotId === existing.id) this.activeSlotId = null;
    if (this.activeRheostatId === existing.id) this.activeRheostatId = null;
    sound.playErase();
    this.recomputeCircuit(true);
    this.syncPanels();
    if (this.lab.fuseTripped && !this.solvedCircuit.shortCircuit) {
      this.setFeedback('✂️ 已拆除元件，短路已消失！别忘了点击「⚡ 复位保险丝」重新通电哦！', 'ok');
    }
  }

  applyActiveToolOnEdge(a, b, preserveOrientation = false) {
    const tool = this.activeTool;
    if (!tool) return;

    if (tool === 'eraser') {
      this.eraseAtEdge(a, b);
      return;
    }

    const existing = this.getComponentOnEdge(a, b);

    // 规范默认电池方向：竖直默认正极朝上（a 为下行、b 为上行），水平默认正极朝右（a 为左列、b 为右列）
    let nodeA = a;
    let nodeB = b;
    if (!preserveOrientation && tool === 'battery') {
      const pa = parseNodeId(a);
      const pb = parseNodeId(b);
      if (pa && pb) {
        if (pa.col === pb.col) {
          nodeA = pa.row > pb.row ? a : b;
          nodeB = pa.row > pb.row ? b : a;
        } else {
          nodeA = pa.col < pb.col ? a : b;
          nodeB = pa.col < pb.col ? b : a;
        }
      }
    }

    if (existing) {
      if (existing.locked) {
        sound.playWrong();
        this.setFeedback('🔒 这个位置是固定元件，试试在相邻空位或可替换导线上安装吧！', 'warn');
        return;
      }

      // 用导线点击已有导线 -> 快速拆除
      if (tool === 'wire' && existing.type === 'wire') {
        this.eraseAtEdge(a, b);
        return;
      }

      // 用电池点击已有电池 -> 翻转正负极方向
      if (tool === 'battery' && existing.type === 'battery') {
        const tmp = existing.a;
        existing.a = existing.b;
        existing.b = tmp;
        sound.playClick();
        this.spawnRing(existing.a, existing.b, '#38bdf8');
        this.recomputeCircuit(true);
        this.setFeedback('🔄 已翻转电池正负极方向，观察电流和灯泡亮度变化！', '');
        return;
      }

      // 用新元件（电池/开关/灯泡/蜂鸣器/检测夹）点击已有导线 -> 一键替换为该元件！
      if (existing.type === 'wire' && tool !== 'wire') {
        this.lab.components = this.lab.components.filter((c) => c.id !== existing.id);
      } else {
        sound.playWrong();
        this.setFeedback('该位置已经有其他元件啦！先用「🧹 拆除」移除它，再换新元件吧。', 'warn');
        return;
      }
    }

    const newComp = this.createComponent(tool, nodeA, nodeB);
    this.lab.components.push(newComp);
    if (newComp.type === 'materialSlot') {
      this.activeSlotId = newComp.id;
    } else if (newComp.type === 'rheostat') {
      this.activeRheostatId = newComp.id;
    }

    sound.playWireSnap();
    this.spawnRing(nodeA, nodeB, '#34d399');
    this.recomputeCircuit(true);
    this.syncPanels();
  }

  createComponent(type, a, b) {
    const id = `u_${type}_${this.uidCounter++}`;
    switch (type) {
      case 'battery':
        return { id, type: 'battery', a, b, voltage: BATTERY_EMF, locked: false };
      case 'bulb':
        return { id, type: 'bulb', a, b, label: '灯泡', locked: false };
      case 'switch':
        return { id, type: 'switch', a, b, closed: true, label: '开关', locked: false };
      case 'rheostat':
        return { id, type: 'rheostat', a, b, resistance: RHEOSTAT_DEFAULT_R, label: '变阻器', locked: false };
      case 'buzzer':
        return { id, type: 'buzzer', a, b, label: '蜂鸣器', locked: false };
      case 'materialSlot':
        return { id, type: 'materialSlot', a, b, specimen: null, label: '检测夹', locked: false };
      default:
        return { id, type: 'wire', a, b, locked: false };
    }
  }

  // ==================== 键盘无障碍控制 ====================
  onKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

    if (e.key === 'Enter' && !this.isSandbox) {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      this.handleVerify();
      return;
    }

    if (e.key === 'f' || e.key === 'F') {
      if (this.lab.fuseTripped) {
        e.preventDefault();
        this.resetFuse();
      }
      return;
    }

    if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      this.dom.flowToggleBtn.click();
      return;
    }

    if (e.key === 'v' || e.key === 'V') {
      e.preventDefault();
      this.setViewMode(this.viewMode === 'physical' ? 'schematic' : 'physical');
      return;
    }

    // 数字键 1-8 快速切换工具
    const tools = this.getAllowedTools();
    if (/^[1-8]$/.test(e.key) && tools.length > 0) {
      const idx = Number(e.key) - 1;
      if (idx < tools.length) {
        this.activeTool = tools[idx];
        sound.playClick();
        this.renderToolGrid(tools);
      }
      return;
    }

    // 方向键在面包板边槽之间导航
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      this.kbdActive = true;
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      this.kbdEdgeIdx = (this.kbdEdgeIdx + delta + ALL_EDGES.length) % ALL_EDGES.length;
      return;
    }

    if (e.key === ' ' && this.kbdActive) {
      e.preventDefault();
      const edge = ALL_EDGES[this.kbdEdgeIdx];
      const existing = this.getComponentOnEdge(edge.a, edge.b);
      if (existing && existing.type === 'switch' && this.activeTool !== 'eraser') {
        existing.closed = !existing.closed;
        sound.playSwitchClick(existing.closed);
        this.recomputeCircuit(true);
      } else if (existing && existing.type === 'spdt' && this.activeTool !== 'eraser') {
        existing.throwIndex = existing.throwIndex === 1 ? 0 : 1;
        sound.playSwitchClick(true);
        this.recomputeCircuit(true);
      } else if (existing && existing.type === 'rheostat' && this.activeTool !== 'eraser') {
        const nextR = ((Number(existing.resistance ?? RHEOSTAT_DEFAULT_R) + 5) % (RHEOSTAT_MAX_R + 5));
        this.setRheostatResistance(existing.id, Math.min(RHEOSTAT_MAX_R, nextR));
        sound.playClick();
      } else if (existing && existing.type === 'materialSlot' && this.activeTool !== 'eraser') {
        this.activeSlotId = existing.id;
        sound.playClick();
        this.renderSpecimens();
      } else if (tools.length > 0) {
        this.applyActiveToolOnEdge(edge.a, edge.b, false);
      }
      return;
    }

    if ((e.key === 'Backspace' || e.key === 'Delete') && this.kbdActive) {
      e.preventDefault();
      const edge = ALL_EDGES[this.kbdEdgeIdx];
      this.eraseAtEdge(edge.a, edge.b);
    }
  }

  // ==================== 验证与提示 ====================
  handleVerify() {
    if (this.isSandbox) return;
    sound.init();
    const level = LEVELS[this.levelIdx];
    const evalRes = evaluateMission(this.lab, level);

    if (evalRes.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      const prev = this.progress[level.id] || 0;
      if (stars > prev) {
        this.progress[level.id] = stars;
        this.saveProgress();
      }

      sound.playWin();
      this.setFeedback(`🎉 ${evalRes.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

      this.dom.scienceTitle.textContent = level.scienceCard.title;
      this.dom.scienceBody.textContent = level.scienceCard.body;
      this.dom.scienceFormula.textContent = level.scienceCard.formula;
      this.dom.nextBtn.textContent = this.levelIdx + 1 < LEVELS.length ? '下一关 ➔' : '🧪 前往自由实验台 ➔';
      this.dom.scienceCard.hidden = false;
      this.renderNav();
      sound.speak('win');
      this.emitLabEvent('circuit-lab:verify', { game: this, passed: true, levelId: level.id, stars });
    } else {
      this.wrongAttempts += 1;
      sound.playWrong();
      this.setFeedback(evalRes.feedback, evalRes.reason === 'shortCircuit' ? 'err' : 'warn');
      this.emitLabEvent('circuit-lab:verify', { game: this, passed: false, levelId: level.id, reason: evalRes.reason });
    }
  }

  handleHint() {
    if (this.isSandbox) return;
    this.hintsUsed += 1;
    sound.playHint();
    const level = LEVELS[this.levelIdx];
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
    sound.speak('hint', level.hint);
  }

  setFeedback(text, kind = '') {
    this.dom.feedbackBox.textContent = text;
    this.dom.feedbackBox.className = `feedback-box${kind ? ` ${kind}` : ''}`;
  }

  // ==================== 特效粒子 ====================
  spawnRing(a, b, color) {
    if (this.reducedMotion) return;
    const pa = nodeToXY(a);
    const pb = nodeToXY(b);
    this.burstRings.push({
      x: (pa.x + pb.x) * 0.5,
      y: (pa.y + pb.y) * 0.5,
      r: 8,
      maxR: 34,
      alpha: 0.9,
      color,
    });
  }

  spawnShortSparks(res) {
    if (this.reducedMotion) return;
    const shortedBranches = Object.values(res.branches).filter((b) => b.shorted);
    const targets = shortedBranches.length > 0 ? shortedBranches : res.batteries;
    for (const br of targets) {
      const pa = nodeToXY(br.a);
      const pb = nodeToXY(br.b);
      const mx = (pa.x + pb.x) * 0.5;
      const my = (pa.y + pb.y) * 0.5;
      for (let i = 0; i < 10; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 45 + Math.random() * 110;
        this.sparks.push({
          x: mx + (Math.random() - 0.5) * 20,
          y: my + (Math.random() - 0.5) * 20,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          color: Math.random() > 0.4 ? '#fde047' : '#ef4444',
        });
      }
    }
  }

  // ==================== 60fps 主渲染循环 ====================
  startLoop() {
    const tick = (ts) => {
      if (!this.lastFrame) this.lastFrame = ts;
      const rawDt = Math.min(0.05, (ts - this.lastFrame) / 1000);
      this.lastFrame = ts;
      if (!this.simPaused) {
        this.update(rawDt * this.simSpeed, false);
      }
      this.draw();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  update(dt, forceStep = false) {
    if (!this.reducedMotion || forceStep) {
      this.time += dt;
    }

    // 开关闸刀平滑动画
    for (const comp of this.lab.components) {
      if (comp.type === 'switch') {
        const target = comp.closed ? 0 : -0.68;
        const cur = this.switchAngles.has(comp.id) ? this.switchAngles.get(comp.id) : target;
        const next = this.reducedMotion ? target : cur + (target - cur) * Math.min(1, dt * 16);
        this.switchAngles.set(comp.id, next);
      } else if (comp.type === 'spdt') {
        const target = comp.throwIndex === 1 ? 1 : 0;
        const cur = this.spdtAngles.has(comp.id) ? this.spdtAngles.get(comp.id) : target;
        const next = this.reducedMotion ? target : cur + (target - cur) * Math.min(1, dt * 16);
        this.spdtAngles.set(comp.id, next);
      }
    }

    // 短路持续微小电火花
    if (this.solvedCircuit.shortCircuit && !this.reducedMotion && Math.random() < dt * 7) {
      this.spawnShortSparks(this.solvedCircuit);
    }

    // 更新粒子
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      p.life -= dt;
      if (p.life <= 0) this.sparks.splice(i, 1);
    }

    for (let i = this.burstRings.length - 1; i >= 0; i--) {
      const r = this.burstRings[i];
      r.r += (r.maxR - r.r) * Math.min(1, dt * 10);
      r.alpha -= dt * 2.2;
      if (r.alpha <= 0) this.burstRings.splice(i, 1);
    }
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const isSchematic = this.viewMode === 'schematic';

    // 1. 实验台深色背景（实物暗室仪表台 vs 工程蓝图原理图）
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (isSchematic) {
      bgGrad.addColorStop(0, '#050d1a');
      bgGrad.addColorStop(1, '#09182e');
    } else {
      bgGrad.addColorStop(0, '#0a1917');
      bgGrad.addColorStop(1, '#112926');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. 顶部仪表盘（保险丝 + 电压表 + 电流表 + 状态灯）
    this.drawTopInstruments(ctx);

    // 3. 面包板基板 / 原理图蓝图网格
    if (isSchematic) {
      this.drawSchematicBase(ctx);
    } else {
      this.drawBreadboardBase(ctx);
    }

    // 4. 悬停/键盘聚焦/拖动连线预览
    this.drawInteractionGuides(ctx);

    // 5. 先绘制导线（底层），再绘制功能元件
    for (const comp of this.lab.components) {
      if (comp.type === 'wire') {
        const br = this.solvedCircuit.branches[comp.id];
        if (isSchematic) this.drawWireSchematic(ctx, comp, br);
        else this.drawWire(ctx, comp, br);
      }
    }

    for (const comp of this.lab.components) {
      if (comp.type !== 'wire') {
        const br = this.solvedCircuit.branches[comp.id];
        if (isSchematic) {
          if (comp.type === 'battery') this.drawBatterySchematic(ctx, comp, br);
          else if (comp.type === 'bulb') this.drawBulbSchematic(ctx, comp, br);
          else if (comp.type === 'switch') this.drawSwitchSchematic(ctx, comp, br);
          else if (comp.type === 'spdt') this.drawSpdtSchematic(ctx, comp, br);
          else if (comp.type === 'rheostat') this.drawRheostatSchematic(ctx, comp, br);
          else if (comp.type === 'resistor') this.drawResistorSchematic(ctx, comp, br);
          else if (comp.type === 'materialSlot') this.drawMaterialSlotSchematic(ctx, comp, br);
          else if (comp.type === 'buzzer') this.drawBuzzerSchematic(ctx, comp, br);
        } else {
          if (comp.type === 'battery') this.drawBattery(ctx, comp, br);
          else if (comp.type === 'bulb') this.drawBulb(ctx, comp, br);
          else if (comp.type === 'switch') this.drawSwitch(ctx, comp, br);
          else if (comp.type === 'spdt') this.drawSpdt(ctx, comp, br);
          else if (comp.type === 'rheostat') this.drawRheostat(ctx, comp, br);
          else if (comp.type === 'resistor') this.drawResistor(ctx, comp, br);
          else if (comp.type === 'materialSlot') this.drawMaterialSlot(ctx, comp, br);
          else if (comp.type === 'buzzer') this.drawBuzzer(ctx, comp, br);
        }
      }
    }

    // 6. 接线柱（实物黄铜端子 vs 原理图 IEC 节点圆点）
    if (isSchematic) {
      this.drawTerminalsSchematic(ctx);
    } else {
      this.drawTerminals(ctx);
    }

    // 7. 特效光环、电火花与定格对照浮层
    this.drawEffects(ctx);
    if (this.snapshotState) {
      this.drawSnapshotOverlay(ctx);
    }
  }

  drawTopInstruments(ctx) {
    const res = this.solvedCircuit;

    // 保险丝盒（左侧）
    roundRectPath(ctx, FUSE_HITBOX.x, FUSE_HITBOX.y, FUSE_HITBOX.w, FUSE_HITBOX.h, 10);
    ctx.fillStyle = res.fuseTripped ? 'rgba(185, 28, 28, 0.34)' : 'rgba(15, 45, 40, 0.9)';
    ctx.fill();
    ctx.strokeStyle = res.fuseTripped ? '#f87171' : '#34d399';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 玻璃管保险丝本体
    const fx = 36;
    const fy = 27;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(fx, fy - 6, 8, 12);
    ctx.fillRect(fx + 40, fy - 6, 8, 12);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(fx + 8, fy - 6, 32, 12);
    ctx.strokeRect(fx + 8, fy - 6, 32, 12);

    if (res.fuseTripped) {
      // 熔断断开的细丝
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx + 8, fy);
      ctx.lineTo(fx + 19, fy - 2);
      ctx.moveTo(fx + 29, fy + 2);
      ctx.lineTo(fx + 40, fy);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx + 8, fy);
      ctx.lineTo(fx + 40, fy);
      ctx.stroke();
    }

    ctx.font = 'bold 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = res.fuseTripped ? '#fecaca' : '#a7f3d0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(res.fuseTripped ? '保险丝熔断·点此复位' : '安全保险丝：正常', fx + 54, fy + 0.5);

    // 中间数字电压表与电流表（原理图模式下渲染 IEC V/A 仪表圆符号）
    roundRectPath(ctx, 224, 8, 204, 38, 10);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = this.viewMode === 'schematic' ? 'rgba(56, 189, 248, 0.5)' : '#1e3a3a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (this.viewMode === 'schematic') {
      ctx.save();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(240, 27, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '900 10px monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('V', 240, 27.5);

      ctx.strokeStyle = res.shortCircuit ? '#f87171' : '#fde047';
      ctx.beginPath();
      ctx.arc(335, 27, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = res.shortCircuit ? '#f87171' : '#fde047';
      ctx.fillText('A', 335, 27.5);

      ctx.textAlign = 'left';
      ctx.font = 'bold 12px monospace, sans-serif';
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`${res.sourceVoltage.toFixed(2)}V`, 254, 27.5);
      ctx.fillStyle = res.shortCircuit ? '#f87171' : '#fde047';
      const ampStr = res.shortCircuit ? `${res.faultCurrent.toFixed(1)}A!` : `${res.totalCurrent.toFixed(2)}A`;
      ctx.fillText(ampStr, 349, 27.5);
      ctx.restore();
    } else {
      ctx.font = 'bold 12px monospace, sans-serif';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(`U = ${res.sourceVoltage.toFixed(2)} V`, 235, 27.5);
      ctx.fillStyle = res.shortCircuit ? '#f87171' : '#fde047';
      const ampStr = res.shortCircuit ? `I = ${res.faultCurrent.toFixed(1)}A!` : `I = ${res.totalCurrent.toFixed(2)} A`;
      ctx.fillText(ampStr, 333, 27.5);
    }

    // 右侧状态指示牌
    roundRectPath(ctx, 436, 8, 180, 38, 10);
    ctx.fillStyle = 'rgba(15, 45, 40, 0.88)';
    ctx.fill();
    ctx.strokeStyle = res.shortCircuit ? '#ef4444' : res.poweredBulbCount > 0 ? '#facc15' : '#334155';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    if (res.shortCircuit) {
      ctx.fillStyle = '#fca5a5';
      ctx.fillText('⚠️ 危险短路 · 过流断电', 526, 27.5);
    } else if (res.fuseTripped) {
      ctx.fillStyle = '#fde68a';
      ctx.fillText('🛡️ 故障已除 · 待复位', 526, 27.5);
    } else if (res.poweredBulbCount >= 2) {
      const topo = analyzeBulbTopology(this.lab, res);
      ctx.fillStyle = '#fef08a';
      ctx.fillText(topo === 'series' ? '🔗 串联双灯（分压微亮）' : topo === 'parallel' ? '🌟 并联双灯（独立满亮）' : '💡 多灯闭合通电', 526, 27.5);
    } else if (res.poweredBulbCount === 1) {
      ctx.fillStyle = '#fef08a';
      ctx.fillText(res.maxBrightness >= 1.45 ? '🌟 串联增压 · 超级明亮' : '💡 闭合回路 · 正常通电', 526, 27.5);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('⏳ 等待连接完整闭合回路', 526, 27.5);
    }
    ctx.textAlign = 'left';
  }

  drawBreadboardBase(ctx) {
    // PCB 电路面包板底座
    roundRectPath(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, 16);
    const pcbGrad = ctx.createLinearGradient(BOARD.x, BOARD.y, BOARD.x, BOARD.y + BOARD.h);
    pcbGrad.addColorStop(0, '#0f2d28');
    pcbGrad.addColorStop(1, '#0b221e');
    ctx.fillStyle = pcbGrad;
    ctx.fill();
    ctx.strokeStyle = '#1f5c52';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 丝印细网格线与槽位提示线
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.11)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 6]);
    for (let r = 0; r < GRID_ROWS; r++) {
      const y = BOARD.originY + r * BOARD.stepY;
      ctx.beginPath();
      ctx.moveTo(BOARD.originX, y);
      ctx.lineTo(BOARD.originX + (GRID_COLS - 1) * BOARD.stepX, y);
      ctx.stroke();
    }
    for (let c = 0; c < GRID_COLS; c++) {
      const x = BOARD.originX + c * BOARD.stepX;
      ctx.beginPath();
      ctx.moveTo(x, BOARD.originY);
      ctx.lineTo(x, BOARD.originY + (GRID_ROWS - 1) * BOARD.stepY);
      ctx.stroke();
    }
    ctx.restore();

    // 四个黄铜固定角螺丝
    const screws = [
      [BOARD.x + 16, BOARD.y + 16],
      [BOARD.x + BOARD.w - 16, BOARD.y + 16],
      [BOARD.x + 16, BOARD.y + BOARD.h - 16],
      [BOARD.x + BOARD.w - 16, BOARD.y + BOARD.h - 16],
    ];
    for (const [sx, sy] of screws) {
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#92400e';
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 3.5, sy);
      ctx.lineTo(sx + 3.5, sy);
      ctx.strokeStyle = '#451a03';
      ctx.stroke();
    }

    // 极淡坐标丝印（帮助课堂表达位置）
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.textAlign = 'center';
    for (let c = 0; c < GRID_COLS; c++) {
      ctx.fillText(String.fromCharCode(65 + c), BOARD.originX + c * BOARD.stepX, BOARD.y + 18);
    }
    ctx.textAlign = 'right';
    for (let r = 0; r < GRID_ROWS; r++) {
      ctx.fillText(String(r + 1), BOARD.x + 36, BOARD.originY + r * BOARD.stepY + 4);
    }
    ctx.textAlign = 'left';
  }

  drawInteractionGuides(ctx) {
    const tools = this.getAllowedTools();

    // 悬停边槽预览
    if (this.hoverEdge && tools.length > 0 && !this.dragNode) {
      const pa = nodeToXY(this.hoverEdge.a);
      const pb = nodeToXY(this.hoverEdge.b);
      const existing = this.getComponentOnEdge(this.hoverEdge.a, this.hoverEdge.b);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.lineCap = 'round';
      if (this.activeTool === 'eraser') {
        ctx.strokeStyle = existing && !existing.locked ? 'rgba(239, 68, 68, 0.55)' : 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 14;
      } else {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 12;
      }
      ctx.stroke();
      ctx.restore();
    }

    // 正在从某接线柱拖动连线时的橡胶筋预览
    if (this.dragNode && this.pointerXY) {
      const p0 = nodeToXY(this.dragNode);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(this.pointerXY.x, this.pointerXY.y);
      ctx.strokeStyle = this.activeTool === 'eraser' ? 'rgba(248, 113, 113, 0.7)' : 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    }

    // 键盘聚焦高亮框
    if (this.kbdActive) {
      const edge = ALL_EDGES[this.kbdEdgeIdx];
      const pa = nodeToXY(edge.a);
      const pb = nodeToXY(edge.b);
      const minX = Math.min(pa.x, pb.x) - 16;
      const minY = Math.min(pa.y, pb.y) - 16;
      const rw = Math.abs(pa.x - pb.x) + 32;
      const rh = Math.abs(pa.y - pb.y) + 32;
      ctx.save();
      roundRectPath(ctx, minX, minY, rw, rh, 12);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawWire(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const energized = Boolean(br?.energized);
    const shorted = Boolean(br?.shorted);

    ctx.save();
    ctx.lineCap = 'round';

    // 外层光晕（仅在真实通电或短路时出现！悬空导线永不发光！）
    if (shorted) {
      const pulse = 0.45 + 0.35 * Math.sin(this.time * 18);
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    } else if (energized) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.32)';
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    // 导线绝缘外皮
    ctx.strokeStyle = shorted ? '#ef4444' : energized ? '#f59e0b' : '#475569';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    // 导线内芯高光
    ctx.strokeStyle = shorted ? '#fecaca' : energized ? '#fef08a' : '#64748b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    // 真实电流方向流动光珠（速度与该支路真实电流 amps 成正比！）
    if (energized && br.flowDir !== 0) {
      this.drawCurrentParticles(ctx, pa, pb, br.flowDir, br.amps);
    }

    ctx.restore();
  }

  drawCurrentParticles(ctx, pa, pb, flowDir, amps) {
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const speed = Math.min(2.8, 0.45 + amps * 4.2);
    const count = 3;
    const phase = this.reducedMotion ? 0.5 : (this.time * speed) % 1;

    for (let i = 0; i < count; i++) {
      let t = (i / count + phase) % 1;
      if (flowDir < 0) t = 1 - t;
      const x = pa.x + dx * t;
      const y = pa.y + dy * t;

      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, 6.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
      ctx.fill();
    }
  }

  drawBattery(ctx, comp, br) {
    const pa = nodeToXY(comp.a); // 负极 (-)
    const pb = nodeToXY(comp.b); // 正极 (+)
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 引线
    ctx.strokeStyle = br?.shorted ? '#ef4444' : br?.energized ? '#fbbf24' : '#94a3b8';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 干电池圆柱外壳
    const bw = 48;
    const bh = 28;
    roundRectPath(ctx, -bw / 2 - 2, -bh / 2, bw, bh, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = br?.shorted ? '#ef4444' : comp.locked ? '#94a3b8' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 正极红环与黄铜凸起
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(bw / 2 - 14, -bh / 2 + 1, 12, bh - 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(bw / 2 - 2, -6, 6, 12);

    // 负极银灰环
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-bw / 2 - 1, -bh / 2 + 1, 10, bh - 2);

    // 极性标识 + / -
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('+', bw / 2 - 8, 1);
    ctx.fillText('−', -bw / 2 + 4, 1);

    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#fde047';
    ctx.fillText(`${(comp.voltage ?? BATTERY_EMF).toFixed(1)}V`, -2, 0.5);

    ctx.restore();
  }

  drawBulb(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const brightness = br?.brightness || 0;
    const lit = Boolean(br?.lit);

    ctx.save();

    // 两端连接铜线
    ctx.strokeStyle = lit ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    if (lit && br?.flowDir) {
      this.drawCurrentParticles(ctx, pa, pb, br.flowDir, br.amps);
    }

    // 真实亮度分级光晕（串联微暗 0.5x vs 并联/单灯满亮 1.0x vs 双电池超亮 1.8x）
    if (lit) {
      const haloR = brightness < 0.72
        ? 24 + brightness * 20
        : brightness < 1.35
          ? 38 + brightness * 14
          : 56 + (brightness - 1.35) * 26;

      const grad = ctx.createRadialGradient(mx, my, 4, mx, my, haloR);
      if (brightness >= 1.35) {
        grad.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
        grad.addColorStop(0.32, 'rgba(254, 240, 138, 0.85)');
        grad.addColorStop(0.68, 'rgba(250, 204, 21, 0.38)');
        grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      } else if (brightness >= 0.72) {
        grad.addColorStop(0, 'rgba(254, 249, 195, 0.92)');
        grad.addColorStop(0.45, 'rgba(250, 204, 21, 0.52)');
        grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      } else {
        // 串联微亮：明显更暗的暖橙色光晕
        grad.addColorStop(0, 'rgba(253, 186, 116, 0.82)');
        grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.34)');
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(mx, my, haloR, 0, Math.PI * 2);
      ctx.fill();

      // 光芒射线（满亮 8 道，超亮 12 道耀眼射线！）
      if (brightness >= 0.72) {
        const rayCount = brightness >= 1.35 ? 12 : 8;
        const innerR = 22;
        const outerR = brightness >= 1.35 ? 38 : 29;
        const rot = this.reducedMotion ? 0 : this.time * (brightness >= 1.35 ? 0.55 : 0.2);
        ctx.strokeStyle = brightness >= 1.35 ? 'rgba(254, 249, 195, 0.85)' : 'rgba(253, 224, 71, 0.58)';
        ctx.lineWidth = brightness >= 1.35 ? 2.6 : 1.8;
        ctx.lineCap = 'round';
        for (let i = 0; i < rayCount; i++) {
          const a = rot + (i * Math.PI * 2) / rayCount;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(a) * innerR, my + Math.sin(a) * innerR);
          ctx.lineTo(mx + Math.cos(a) * outerR, my + Math.sin(a) * outerR);
          ctx.stroke();
        }
      }
    }

    // 灯泡金属底座圆环
    ctx.beginPath();
    ctx.arc(mx, my, 20, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = lit ? '#fde047' : '#64748b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 玻璃泡球体
    ctx.beginPath();
    ctx.arc(mx, my, 15.5, 0, Math.PI * 2);
    if (!lit) {
      ctx.fillStyle = 'rgba(203, 213, 225, 0.2)';
    } else if (brightness >= 1.35) {
      ctx.fillStyle = '#fef9c3';
    } else if (brightness >= 0.72) {
      ctx.fillStyle = '#fde047';
    } else {
      ctx.fillStyle = '#f59e0b';
    }
    ctx.fill();

    // 钨丝线圈
    ctx.strokeStyle = !lit ? '#94a3b8' : brightness >= 1.35 ? '#ffffff' : '#fffbeb';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - 6, my + 8);
    ctx.lineTo(mx - 4, my - 2);
    ctx.lineTo(mx, my + 2);
    ctx.lineTo(mx + 4, my - 2);
    ctx.lineTo(mx + 6, my + 8);
    ctx.stroke();

    // 标签与实时亮度/电流徽章
    const labelY = my + 29;
    const baseLabel = comp.label || '小灯泡';
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.showFlowOverlay && lit) {
      const levelStr = brightness >= 1.35 ? '超亮' : brightness >= 0.72 ? '明亮' : '微暗';
      const badge = `${baseLabel}·${levelStr} ${br.amps.toFixed(2)}A`;
      const tw = ctx.measureText(badge).width + 12;
      roundRectPath(ctx, mx - tw / 2, labelY - 9, tw, 18, 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
      ctx.strokeStyle = brightness >= 1.35 ? '#fef08a' : brightness >= 0.72 ? '#facc15' : '#fb923c';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#fef9c3';
      ctx.fillText(badge, mx, labelY + 0.5);
    } else {
      const tw = ctx.measureText(baseLabel).width + 10;
      roundRectPath(ctx, mx - tw / 2, labelY - 8, tw, 16, 7);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(baseLabel, mx, labelY + 0.5);
    }

    ctx.restore();
  }

  drawSwitch(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const energized = Boolean(br?.energized);
    const leverAngle = this.switchAngles.has(comp.id)
      ? this.switchAngles.get(comp.id)
      : (comp.closed ? 0 : -0.68);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 底座
    roundRectPath(ctx, -26, -12, 52, 24, 7);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = comp.closed ? '#34d399' : '#64748b';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 两端进出导线
    ctx.strokeStyle = energized ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-17, 0);
    ctx.moveTo(17, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 左右铜触点
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(-16, 0, 4.5, 0, Math.PI * 2);
    ctx.arc(16, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // 旋转铜闸刀
    ctx.save();
    ctx.translate(-16, 0);
    ctx.rotate(leverAngle);
    ctx.strokeStyle = energized ? '#fde047' : '#cbd5e1';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(32, 0);
    ctx.stroke();

    // 绝缘手柄圆球
    ctx.beginPath();
    ctx.arc(28, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = comp.closed ? '#10b981' : '#f43f5e';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // 开关状态标签（水平显示，不随旋转倒置）
    ctx.save();
    const tag = `${comp.label || '开关'}:${comp.closed ? '合' : '断'}`;
    ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(tag).width + 10;
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const lx = isVert ? (mx > W - 115 ? mx - 44 : mx + 40) : mx;
    const ly = isVert ? my : (my < BOARD.originY + 12 ? my + 22 : my - 21);
    roundRectPath(ctx, lx - tw / 2, ly - 8, tw, 16, 7);
    ctx.fillStyle = comp.closed ? 'rgba(6, 78, 59, 0.9)' : 'rgba(127, 29, 29, 0.88)';
    ctx.fill();
    ctx.fillStyle = comp.closed ? '#a7f3d0' : '#fecaca';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, lx, ly + 0.5);
    ctx.restore();
  }

  drawMaterialSlot(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const isSelected = comp.id === this.activeSlotId;
    const spec = comp.specimen ? SPECIMENS[comp.specimen] : null;
    const energized = Boolean(br?.energized);
    const shorted = Boolean(br?.shorted);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 选中时的发光虚线框
    if (isSelected) {
      roundRectPath(ctx, -34, -22, 68, 44, 10);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 两端短接线
    ctx.strokeStyle = shorted ? '#ef4444' : energized ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-22, 0);
    ctx.moveTo(22, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 左红右黑鳄鱼夹金属钳口
    ctx.fillStyle = '#dc2626';
    roundRectPath(ctx, -30, -8, 12, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#334155';
    roundRectPath(ctx, 18, -8, 12, 16, 3);
    ctx.fill();

    // 金属锯齿夹嘴
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(-18, -6);
    ctx.lineTo(-10, -2);
    ctx.lineTo(-10, 2);
    ctx.lineTo(-18, 6);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(18, -6);
    ctx.lineTo(10, -2);
    ctx.lineTo(10, 2);
    ctx.lineTo(18, 6);
    ctx.closePath();
    ctx.fill();

    // 中间夹持的实验材料视觉绘制
    if (spec) {
      this.drawSpecimenGlyph(ctx, spec, energized, shorted);
    } else {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(-11, -9, 22, 18);
      ctx.setLineDash([]);
    }

    ctx.restore();

    // 水平文字标签（竖直放置时按宽度自适应偏移，确保不遮挡鳄鱼夹钳口）
    ctx.save();
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const title = spec ? `${comp.label || '夹'}：${spec.name}` : `${comp.label || '检测夹'}（待夹入）`;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(title).width + 12;
    const lx = isVert ? (mx > W - 125 ? mx - tw / 2 - 16 : mx + tw / 2 + 16) : mx;
    const ly = isVert ? my : my - 25;
    roundRectPath(ctx, lx - tw / 2, ly - 9, tw, 18, 8);
    ctx.fillStyle = shorted
      ? 'rgba(153, 27, 27, 0.92)'
      : isSelected
        ? 'rgba(13, 148, 136, 0.92)'
        : 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, lx, ly + 0.5);
    ctx.restore();
  }

  drawSpecimenGlyph(ctx, spec, energized, shorted) {
    ctx.save();
    if (energized) {
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 10;
    } else if (shorted) {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 12;
    }

    switch (spec.id) {
      case 'paperclip':
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.6;
        roundRectPath(ctx, -13, -6, 26, 12, 6);
        ctx.stroke();
        roundRectPath(ctx, -8, -3, 16, 6, 3);
        ctx.stroke();
        break;
      case 'copperKey':
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(-8, 0, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(-3, -2.5, 16, 5);
        ctx.fillRect(6, 2, 3, 4);
        ctx.fillRect(10, 2, 3, 4);
        break;
      case 'pencilLead':
        ctx.fillStyle = '#334155';
        ctx.fillRect(-13, -3.5, 26, 7);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.strokeRect(-13, -3.5, 26, 7);
        break;
      case 'foil':
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(-13, -7, 26, 14);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-8, -7);
        ctx.lineTo(-2, 7);
        ctx.moveTo(4, -7);
        ctx.lineTo(9, 7);
        ctx.stroke();
        break;
      case 'eraser':
        ctx.fillStyle = '#f472b6';
        ctx.fillRect(-12, -7, 15, 14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(3, -7, 9, 14);
        break;
      case 'woodRuler':
        ctx.fillStyle = '#d97706';
        ctx.fillRect(-14, -6, 28, 12);
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.2;
        for (let x = -10; x <= 10; x += 5) {
          ctx.beginPath();
          ctx.moveTo(x, -6);
          ctx.lineTo(x, -1);
          ctx.stroke();
        }
        break;
      case 'plasticStraw':
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(-14, -4.5, 28, 9);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-14, -1.5);
        ctx.lineTo(14, -1.5);
        ctx.stroke();
        break;
      case 'glassRod':
        ctx.fillStyle = 'rgba(165, 243, 252, 0.55)';
        roundRectPath(ctx, -14, -4.5, 28, 9, 4);
        ctx.fill();
        ctx.strokeStyle = '#ecfeff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        break;
      default:
        ctx.fillStyle = spec.color || '#94a3b8';
        ctx.fillRect(-12, -6, 24, 12);
    }
    ctx.restore();
  }

  drawBuzzer(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const buzzing = Boolean(br?.buzzing);
    const jitter = buzzing && !this.reducedMotion ? Math.sin(this.time * 48) * 1.4 : 0;

    ctx.save();
    ctx.strokeStyle = buzzing ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    if (buzzing && br?.flowDir) {
      this.drawCurrentParticles(ctx, pa, pb, br.flowDir, br.amps);
    }

    // 蜂鸣声波扩散弧
    if (buzzing) {
      for (let i = 0; i < 3; i++) {
        const phase = this.reducedMotion ? (i + 1) / 3 : ((this.time * 1.6 + i / 3) % 1);
        const rad = 20 + phase * 24;
        ctx.beginPath();
        ctx.arc(mx, my, rad, -0.7, 0.7);
        ctx.strokeStyle = `rgba(52, 211, 153, ${(1 - phase) * 0.85})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }

    // 蜂鸣器圆壳
    ctx.beginPath();
    ctx.arc(mx + jitter, my, 18, 0, Math.PI * 2);
    ctx.fillStyle = buzzing ? '#065f46' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = buzzing ? '#34d399' : '#94a3b8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 中心压电发声孔
    ctx.beginPath();
    ctx.arc(mx + jitter, my, 9, 0, Math.PI * 2);
    ctx.fillStyle = buzzing ? '#fde047' : '#475569';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx + jitter, my, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    // 标签
    const tag = `${comp.label || '蜂鸣器'}${buzzing ? ' 🔊' : ''}`;
    ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 10;
    roundRectPath(ctx, mx - tw / 2, my + 24, tw, 16, 7);
    ctx.fillStyle = buzzing ? 'rgba(6, 78, 59, 0.92)' : 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.fillStyle = buzzing ? '#a7f3d0' : '#cbd5e1';
    ctx.fillText(tag, mx, my + 32.5);
    ctx.restore();
  }

  drawTerminals(ctx) {
    const tools = this.getAllowedTools();
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const id = makeNodeId(c, r);
        const pos = nodeToXY(id);
        const isSelected = id === this.selectedNode || id === this.dragNode;
        const isHover = id === this.hoverNode && tools.length > 0;
        const isNeighborOfSelected = Boolean(this.selectedNode && areAdjacentNodes(this.selectedNode, id));

        if (isSelected) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 13.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
          ctx.fill();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (isNeighborOfSelected) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 11.5, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isHover) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 11, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
          ctx.fill();
        }

        // 黄铜接线柱外圈
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 7.2, 0, Math.PI * 2);
        const g = ctx.createRadialGradient(pos.x - 2, pos.y - 2, 1, pos.x, pos.y, 7.2);
        g.addColorStop(0, '#fef08a');
        g.addColorStop(0.55, '#d97706');
        g.addColorStop(1, '#78350f');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // 中心金属插孔
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
      }
    }
  }

  drawEffects(ctx) {
    for (const r of this.burstRings) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.alpha);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.sparks) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ==================== 实物模式新增元件：滑动变阻器 / 定值电阻 / SPDT 双控开关 ====================
  drawRheostat(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const ohms = Number(comp.resistance ?? RHEOSTAT_DEFAULT_R);
    const ratio = Math.max(0, Math.min(1, (ohms - RHEOSTAT_MIN_R) / (RHEOSTAT_MAX_R - RHEOSTAT_MIN_R || 1)));
    const energized = Boolean(br?.energized);
    const shorted = Boolean(br?.shorted);
    const isSelected = comp.id === this.activeRheostatId;

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 选中指示框
    if (isSelected) {
      roundRectPath(ctx, -33, -24, 66, 44, 9);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 两端引线
    ctx.strokeStyle = shorted ? '#ef4444' : energized ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-24, 0);
    ctx.moveTo(24, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 陶瓷绝缘筒底座
    roundRectPath(ctx, -24, -10, 48, 20, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 缠绕电阻丝线圈（左侧接入段随滑片位置高亮！）
    const wiperX = -20 + ratio * 40;
    for (let x = -20; x <= 20; x += 4) {
      const inActiveCoil = x <= wiperX;
      ctx.strokeStyle = inActiveCoil
        ? (shorted ? '#f87171' : energized ? '#fbbf24' : '#38bdf8')
        : '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, -8);
      ctx.lineTo(x + 1.5, 8);
      ctx.stroke();
    }

    // 上方金属滑杆
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-24, -16);
    ctx.lineTo(24, -16);
    ctx.stroke();

    // 可拖动黄铜滑片 P
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(wiperX, -16);
    ctx.lineTo(wiperX, -8);
    ctx.stroke();
    roundRectPath(ctx, wiperX - 6, -21, 12, 9, 3);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();

    // 水平阻值徽章
    ctx.save();
    const tag = `${comp.label || '滑阻'} ${ohms.toFixed(1)}Ω`;
    ctx.font = 'bold 10.5px monospace, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 12;
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const lx = isVert ? (mx > W - 120 ? mx - tw / 2 - 18 : mx + tw / 2 + 18) : mx;
    const ly = isVert ? my : my + 24;
    roundRectPath(ctx, lx - tw / 2, ly - 8.5, tw, 17, 7);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#fbbf24' : 'rgba(125, 211, 252, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.fillText(tag, lx, ly + 0.5);
    ctx.restore();
  }

  drawResistor(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const energized = Boolean(br?.energized);
    const ohms = Number(comp.resistance ?? 10);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    ctx.strokeStyle = energized ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-20, 0);
    ctx.moveTo(20, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    roundRectPath(ctx, -20, -9, 40, 18, 6);
    ctx.fillStyle = '#d6b48a';
    ctx.fill();
    ctx.strokeStyle = energized ? '#fde047' : '#78716c';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 色环装饰
    const bands = ['#991b1b', '#0f172a', '#b45309', '#f59e0b'];
    bands.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(-12 + i * 7.5, -8.5, 3.2, 17);
    });

    ctx.restore();

    ctx.save();
    const tag = `${comp.label || '电阻'} ${ohms.toFixed(0)}Ω`;
    ctx.font = 'bold 10.5px monospace, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 10;
    roundRectPath(ctx, mx - tw / 2, my + 18, tw, 16, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(tag, mx, my + 26.5);
    ctx.restore();
  }

  drawSpdt(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const pc = nodeToXY(comp.c);
    const throwIdx = comp.throwIndex === 1 ? 1 : 0;
    const lerpT = this.spdtAngles.has(comp.id) ? this.spdtAngles.get(comp.id) : throwIdx;
    const energized = Boolean(br?.energized);

    // 计算两个触点位置（距公共端 a 约 30px）
    const angB = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const angC = Math.atan2(pc.y - pa.y, pc.x - pa.x);
    const armLen = 30;
    const studB = { x: pa.x + Math.cos(angB) * armLen, y: pa.y + Math.sin(angB) * armLen };
    const studC = { x: pa.x + Math.cos(angC) * armLen, y: pa.y + Math.sin(angC) * armLen };

    ctx.save();

    // 两个输出支路的进线（未选通支路保持灰暗，选通且通电支路点亮金黄！）
    const drawLead = (from, to, isActive) => {
      const lit = isActive && energized;
      if (lit) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.3)';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
      ctx.strokeStyle = lit ? '#f59e0b' : isActive ? '#38bdf8' : '#475569';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      if (lit && br?.flowDir) {
        this.drawCurrentParticles(ctx, from, to, br.flowDir, br.amps);
      }
    };
    drawLead(studB, pb, throwIdx === 0);
    drawLead(studC, pc, throwIdx === 1);

    // 绝缘开关底座
    const minX = Math.min(pa.x, studB.x, studC.x) - 16;
    const maxX = Math.max(pa.x, studB.x, studC.x) + 16;
    const minY = Math.min(pa.y, studB.y, studC.y) - 12;
    const maxY = Math.max(pa.y, studB.y, studC.y) + 12;
    roundRectPath(ctx, minX, minY, maxX - minX, maxY - minY, 9);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = energized ? '#fbbf24' : '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 两个掷向铜触点（b 上触点 / c 下触点）
    for (const [stud, isAct] of [[studB, throwIdx === 0], [studC, throwIdx === 1]]) {
      ctx.beginPath();
      ctx.arc(stud.x, stud.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = isAct ? '#fbbf24' : '#64748b';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // 旋转铜闸刀（沿短弧从 angB 摆动到 angC）
    let diff = angC - angB;
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    const bladeAng = angB + diff * lerpT;
    const tipX = pa.x + Math.cos(bladeAng) * armLen;
    const tipY = pa.y + Math.sin(bladeAng) * armLen;

    ctx.strokeStyle = energized ? '#fde047' : '#e2e8f0';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // 拨动手柄圆钮
    const knobX = pa.x + Math.cos(bladeAng) * (armLen * 0.65);
    const knobY = pa.y + Math.sin(bladeAng) * (armLen * 0.65);
    ctx.beginPath();
    ctx.arc(knobX, knobY, 6, 0, Math.PI * 2);
    ctx.fillStyle = throwIdx === 0 ? '#0ea5e9' : '#10b981';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 水平中文标签
    const tag = `${comp.label || '双控'}:${throwIdx === 0 ? '上' : '下'}`;
    ctx.font = 'bold 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 12;
    const lx = pa.x < W * 0.5 ? pa.x + tw / 2 + 18 : pa.x - tw / 2 - 18;
    const ly = pa.y;
    roundRectPath(ctx, lx - tw / 2, ly - 9, tw, 18, 7);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(tag, lx, ly + 0.5);

    ctx.restore();
  }

  // ==================== PhET / IEC 标准电路原理图渲染器 (Schematic Mode) ====================
  drawSchematicBase(ctx) {
    // 工程蓝图基板
    roundRectPath(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, 14);
    const bpGrad = ctx.createLinearGradient(BOARD.x, BOARD.y, BOARD.x, BOARD.y + BOARD.h);
    bpGrad.addColorStop(0, '#071427');
    bpGrad.addColorStop(1, '#091c34');
    ctx.fillStyle = bpGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 工程蓝图细网格 + 主网格
    ctx.save();
    roundRectPath(ctx, BOARD.x + 1, BOARD.y + 1, BOARD.w - 2, BOARD.h - 2, 13);
    ctx.clip();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.065)';
    ctx.lineWidth = 1;
    for (let x = BOARD.x; x <= BOARD.x + BOARD.w; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, BOARD.y);
      ctx.lineTo(x, BOARD.y + BOARD.h);
      ctx.stroke();
    }
    for (let y = BOARD.y; y <= BOARD.y + BOARD.h; y += 16) {
      ctx.beginPath();
      ctx.moveTo(BOARD.x, y);
      ctx.lineTo(BOARD.x + BOARD.w, y);
      ctx.stroke();
    }

    // 主对齐虚线（精确穿过 6x4 接线节点）
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
    ctx.setLineDash([3, 5]);
    for (let r = 0; r < GRID_ROWS; r++) {
      const y = BOARD.originY + r * BOARD.stepY;
      ctx.beginPath();
      ctx.moveTo(BOARD.originX, y);
      ctx.lineTo(BOARD.originX + (GRID_COLS - 1) * BOARD.stepX, y);
      ctx.stroke();
    }
    for (let c = 0; c < GRID_COLS; c++) {
      const x = BOARD.originX + c * BOARD.stepX;
      ctx.beginPath();
      ctx.moveTo(x, BOARD.originY);
      ctx.lineTo(x, BOARD.originY + (GRID_ROWS - 1) * BOARD.stepY);
      ctx.stroke();
    }
    ctx.restore();

    // 蓝图坐标丝印 & IEC 图框角标
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = 'rgba(125, 211, 252, 0.52)';
    ctx.textAlign = 'center';
    for (let c = 0; c < GRID_COLS; c++) {
      ctx.fillText(String.fromCharCode(65 + c), BOARD.originX + c * BOARD.stepX, BOARD.y + 17);
    }
    ctx.textAlign = 'right';
    for (let r = 0; r < GRID_ROWS; r++) {
      ctx.fillText(String(r + 1), BOARD.x + 34, BOARD.originY + r * BOARD.stepY + 4);
    }

    // 右下角蓝图标题印章（定格对照条激活时自动避让）
    if (!this.snapshotState) {
      ctx.font = 'bold 10px monospace';
      ctx.fillStyle = 'rgba(125, 211, 252, 0.48)';
      ctx.textAlign = 'right';
      ctx.fillText('IEC / GB 电路原理图 · SCHEMATIC', BOARD.x + BOARD.w - 14, BOARD.y + BOARD.h - 10);
    }
    ctx.restore();
  }

  drawSchematicCurrentArrows(ctx, pa, pb, flowDir, amps) {
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const ang = Math.atan2(dy, dx) + (flowDir < 0 ? Math.PI : 0);
    const speed = Math.min(2.6, 0.45 + amps * 4.0);
    const phase = this.reducedMotion ? 0.5 : (this.time * speed) % 1;
    const count = 2;

    ctx.save();
    ctx.fillStyle = '#fde047';
    for (let i = 0; i < count; i++) {
      let t = (i / count + phase) % 1;
      if (flowDir < 0) t = 1 - t;
      const x = pa.x + dx * t;
      const y = pa.y + dy * t;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-4, -4.2);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  drawWireSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const energized = Boolean(br?.energized);
    const shorted = Boolean(br?.shorted);

    ctx.save();
    ctx.lineCap = 'square';

    if (shorted) {
      const pulse = 0.45 + 0.35 * Math.sin(this.time * 18);
      ctx.strokeStyle = `rgba(248, 113, 113, ${pulse})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    } else if (energized) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    ctx.strokeStyle = shorted ? '#f87171' : energized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    if (energized && br?.flowDir) {
      this.drawSchematicCurrentArrows(ctx, pa, pb, br.flowDir, br.amps);
    }
    ctx.restore();
  }

  drawBatterySchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a); // 负极 (-)
    const pb = nodeToXY(comp.b); // 正极 (+)
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const strokeCol = br?.shorted ? '#f87171' : br?.energized ? '#38bdf8' : '#cbd5e1';

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 左右引线至极板
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-6, 0);
    ctx.moveTo(6, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 负极短粗板（a侧）
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -10);
    ctx.lineTo(-6, 10);
    ctx.stroke();

    // 正极长细板（b侧）
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(6, -18);
    ctx.lineTo(6, 18);
    ctx.stroke();

    // 极性标识 + / −
    ctx.font = '900 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f87171';
    ctx.fillText('+', 15, -13);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('−', -15, -13);

    ctx.restore();

    // 水平电压值标识
    ctx.save();
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const lx = isVert ? mx - 28 : mx;
    const ly = isVert ? my : my + 24;
    ctx.font = 'bold 10.5px monospace';
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${(comp.voltage ?? BATTERY_EMF).toFixed(1)}V`, lx, ly);
    ctx.restore();
  }

  drawBulbSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const brightness = br?.brightness || 0;
    const lit = Boolean(br?.lit);
    const r = 16;

    ctx.save();

    // 点亮时的柔和原理图光晕
    if (lit) {
      const haloR = 24 + Math.min(26, brightness * 15);
      const grad = ctx.createRadialGradient(mx, my, 4, mx, my, haloR);
      grad.addColorStop(0, brightness >= 1.35 ? 'rgba(254, 249, 195, 0.55)' : 'rgba(251, 191, 36, 0.36)');
      grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(mx, my, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 引线（到圆周外缘停止）
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.strokeStyle = lit ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-r, 0);
    ctx.moveTo(r, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();
    ctx.restore();

    // IEC 灯泡圆圈 + 内部交叉 ×
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fillStyle = lit ? (brightness >= 1.35 ? 'rgba(254, 240, 138, 0.35)' : 'rgba(251, 191, 36, 0.2)') : '#071427';
    ctx.fill();
    ctx.strokeStyle = lit ? '#fde047' : '#cbd5e1';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const d = r * 0.707;
    ctx.beginPath();
    ctx.moveTo(mx - d, my - d);
    ctx.lineTo(mx + d, my + d);
    ctx.moveTo(mx - d, my + d);
    ctx.lineTo(mx + d, my - d);
    ctx.stroke();

    // 标签与读数
    const baseLabel = comp.label || 'L';
    const labelY = my + 27;
    ctx.font = 'bold 10.5px monospace, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = (this.showFlowOverlay && lit)
      ? `${baseLabel} ${br.amps.toFixed(2)}A`
      : baseLabel;
    const tw = ctx.measureText(text).width + 10;
    roundRectPath(ctx, mx - tw / 2, labelY - 8.5, tw, 17, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = lit ? '#fde047' : 'rgba(148, 184, 232, 0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = lit ? '#fef08a' : '#cbd5e1';
    ctx.fillText(text, mx, labelY + 0.5);

    ctx.restore();
  }

  drawSwitchSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const energized = Boolean(br?.energized);
    const leverAngle = this.switchAngles.has(comp.id)
      ? this.switchAngles.get(comp.id)
      : (comp.closed ? 0 : -0.68);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 进出引线
    ctx.strokeStyle = energized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // IEC 空心接触点圆圈
    for (const cx of [-16, 16]) {
      ctx.beginPath();
      ctx.arc(cx, 0, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#071427';
      ctx.fill();
      ctx.strokeStyle = comp.closed ? '#34d399' : '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 铰接开关摆臂
    ctx.save();
    ctx.translate(-16, 0);
    ctx.rotate(leverAngle);
    ctx.strokeStyle = energized ? '#fde047' : (comp.closed ? '#34d399' : '#f87171');
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(31, 0);
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // 水平符号标签
    ctx.save();
    const tag = `S·${comp.label || '开关'}(${comp.closed ? '合' : '断'})`;
    ctx.font = 'bold 10px monospace, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 10;
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const lx = isVert ? (mx > W - 120 ? mx - tw / 2 - 12 : mx + tw / 2 + 12) : mx;
    const ly = isVert ? my : (my < BOARD.originY + 12 ? my + 19 : my - 19);
    roundRectPath(ctx, lx - tw / 2, ly - 8, tw, 16, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = comp.closed ? 'rgba(52, 211, 153, 0.55)' : 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = comp.closed ? '#a7f3d0' : '#fecaca';
    ctx.fillText(tag, lx, ly + 0.5);
    ctx.restore();
  }

  drawSpdtSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const pc = nodeToXY(comp.c);
    const throwIdx = comp.throwIndex === 1 ? 1 : 0;
    const lerpT = this.spdtAngles.has(comp.id) ? this.spdtAngles.get(comp.id) : throwIdx;
    const energized = Boolean(br?.energized);

    const angB = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const angC = Math.atan2(pc.y - pa.y, pc.x - pa.x);
    const armLen = 30;
    const studB = { x: pa.x + Math.cos(angB) * armLen, y: pa.y + Math.sin(angB) * armLen };
    const studC = { x: pa.x + Math.cos(angC) * armLen, y: pa.y + Math.sin(angC) * armLen };

    ctx.save();

    // 两条支路引线
    for (const [stud, end, isAct] of [[studB, pb, throwIdx === 0], [studC, pc, throwIdx === 1]]) {
      ctx.strokeStyle = isAct && energized ? '#38bdf8' : '#64748b';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(stud.x, stud.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      if (isAct && energized && br?.flowDir) {
        this.drawSchematicCurrentArrows(ctx, stud, end, br.flowDir, br.amps);
      }
      ctx.beginPath();
      ctx.arc(stud.x, stud.y, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = '#071427';
      ctx.fill();
      ctx.strokeStyle = isAct ? '#fde047' : '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 公共端圆点
    ctx.beginPath();
    ctx.arc(pa.x, pa.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    // 摆臂
    let diff = angC - angB;
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    const bladeAng = angB + diff * lerpT;
    const tipX = pa.x + Math.cos(bladeAng) * (armLen - 3);
    const tipY = pa.y + Math.sin(bladeAng) * (armLen - 3);
    ctx.strokeStyle = energized ? '#fde047' : '#38bdf8';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // 标签
    const tag = `SPDT·${comp.label || '双控'}`;
    ctx.font = 'bold 10px monospace, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 10;
    const lx = pa.x < W * 0.5 ? pa.x + tw / 2 + 24 : pa.x - tw / 2 - 24;
    roundRectPath(ctx, lx - tw / 2, pa.y - 8, tw, 16, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(tag, lx, pa.y + 0.5);

    ctx.restore();
  }

  drawRheostatSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const ohms = Number(comp.resistance ?? RHEOSTAT_DEFAULT_R);
    const ratio = Math.max(0, Math.min(1, (ohms - RHEOSTAT_MIN_R) / (RHEOSTAT_MAX_R - RHEOSTAT_MIN_R || 1)));
    const energized = Boolean(br?.energized);
    const wiperX = -17 + ratio * 34;

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    // 引线
    ctx.strokeStyle = energized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-19, 0);
    ctx.moveTo(19, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // IEC 矩形电阻符号
    ctx.fillStyle = '#071427';
    ctx.fillRect(-19, -7, 38, 14);
    ctx.strokeStyle = energized ? '#fbbf24' : '#cbd5e1';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-19, -7, 38, 14);

    // 滑动接触箭头 P
    ctx.strokeStyle = '#fbbf24';
    ctx.fillStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(wiperX, -20);
    ctx.lineTo(wiperX, -9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wiperX, -7);
    ctx.lineTo(wiperX - 4, -13);
    ctx.lineTo(wiperX + 4, -13);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // 水平阻值标签
    ctx.save();
    const tag = `R=${ohms.toFixed(1)}Ω`;
    ctx.font = 'bold 10.5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + 10;
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const lx = isVert ? (mx > W - 115 ? mx - tw / 2 - 14 : mx + tw / 2 + 14) : mx;
    const ly = isVert ? my : my + 20;
    roundRectPath(ctx, lx - tw / 2, ly - 8, tw, 16, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.fillText(tag, lx, ly + 0.5);
    ctx.restore();
  }

  drawResistorSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const energized = Boolean(br?.energized);
    const ohms = Number(comp.resistance ?? 10);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.strokeStyle = energized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-19, 0);
    ctx.moveTo(19, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    ctx.fillStyle = '#071427';
    ctx.fillRect(-19, -7, 38, 14);
    ctx.strokeStyle = energized ? '#38bdf8' : '#cbd5e1';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-19, -7, 38, 14);
    ctx.restore();

    ctx.save();
    ctx.font = 'bold 10.5px monospace';
    ctx.fillStyle = '#bae6fd';
    ctx.textAlign = 'center';
    ctx.fillText(`${ohms.toFixed(0)}Ω`, mx, my + 20);
    ctx.restore();
  }

  drawMaterialSlotSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const len = dist(pa.x, pa.y, pb.x, pb.y);
    const spec = comp.specimen ? SPECIMENS[comp.specimen] : null;
    const energized = Boolean(br?.energized);
    const shorted = Boolean(br?.shorted);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);

    ctx.strokeStyle = shorted ? '#f87171' : energized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(-18, 0);
    ctx.moveTo(18, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();

    // 虚线待测区框
    ctx.strokeStyle = comp.id === this.activeSlotId ? '#2dd4bf' : 'rgba(148, 184, 232, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-18, -10, 36, 20);
    ctx.setLineDash([]);

    if (spec?.isConductor) {
      ctx.strokeStyle = shorted ? '#f87171' : '#34d399';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(16, 0);
      ctx.stroke();
    }

    for (const cx of [-18, 18]) {
      ctx.beginPath();
      ctx.arc(cx, 0, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#071427';
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    const isVert = Math.abs(pa.x - pb.x) < 10;
    const title = spec ? `${spec.name}(${spec.isConductor ? '导' : '绝'})` : '待测夹';
    ctx.font = 'bold 10.5px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(title).width + 10;
    const lx = isVert ? (mx > W - 125 ? mx - tw / 2 - 14 : mx + tw / 2 + 14) : mx;
    const ly = isVert ? my : my - 21;
    roundRectPath(ctx, lx - tw / 2, ly - 8, tw, 16, 6);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = spec?.isConductor ? '#34d399' : '#64748b';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText(title, lx, ly + 0.5);
    ctx.restore();
  }

  drawBuzzerSchematic(ctx, comp, br) {
    const pa = nodeToXY(comp.a);
    const pb = nodeToXY(comp.b);
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const buzzing = Boolean(br?.buzzing);

    ctx.save();
    ctx.strokeStyle = buzzing ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();

    // IEC 蜂鸣器半圆声学符号
    ctx.beginPath();
    ctx.arc(mx, my, 15, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = buzzing ? 'rgba(52, 211, 153, 0.28)' : '#071427';
    ctx.fill();
    ctx.strokeStyle = buzzing ? '#34d399' : '#cbd5e1';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    if (buzzing) {
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(mx + 6, my, 10 + i * 7, -0.65, 0.65);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    ctx.font = 'bold 10px monospace, sans-serif';
    ctx.fillStyle = buzzing ? '#a7f3d0' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(comp.label || 'Buz', mx, my + 26);
    ctx.restore();
  }

  drawTerminalsSchematic(ctx) {
    const tools = this.getAllowedTools();
    // 统计每个接线柱连接的支路度数（>=3 画 IEC 标准实心节点圆点）
    const degree = new Map();
    const energizedNodes = new Set();
    for (const comp of this.lab.components) {
      const ep = getComponentEndpoints(comp);
      const br = this.solvedCircuit.branches[comp.id];
      const nodes = comp.type === 'spdt' ? [comp.a, comp.b, comp.c] : [comp.a, comp.b];
      for (const n of nodes) {
        if (!n) continue;
        degree.set(n, (degree.get(n) || 0) + 1);
      }
      if (br?.energized) {
        if (ep.a) energizedNodes.add(ep.a);
        if (ep.b) energizedNodes.add(ep.b);
      }
    }

    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const id = makeNodeId(c, r);
        const pos = nodeToXY(id);
        const deg = degree.get(id) || 0;
        const isSelected = id === this.selectedNode || id === this.dragNode;
        const isHover = id === this.hoverNode && tools.length > 0;
        const isNeighbor = Boolean(this.selectedNode && areAdjacentNodes(this.selectedNode, id));

        if (isSelected) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 12, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
          ctx.fill();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        } else if (isNeighbor) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 10, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isHover) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 9.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
          ctx.fill();
        }

        if (deg >= 3) {
          // IEC 节点实心圆点
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 4.4, 0, Math.PI * 2);
          ctx.fillStyle = energizedNodes.has(id) ? '#38bdf8' : '#cbd5e1';
          ctx.fill();
        } else if (deg > 0) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 2.4, 0, Math.PI * 2);
          ctx.fillStyle = energizedNodes.has(id) ? '#7dd3fc' : '#94a3b8';
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 2.1, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(125, 211, 252, 0.25)';
          ctx.fill();
        }
      }
    }
  }

  drawSnapshotOverlay(ctx) {
    const snap = this.snapshotState;
    if (!snap) return;
    const res = this.solvedCircuit;
    const curEq = computeEquivalentResistance(res);
    const barW = 556;
    const barH = 22;
    const bx = (W - barW) * 0.5;
    const by = BOARD.y + BOARD.h - 27;

    ctx.save();
    roundRectPath(ctx, bx, by, barW, barH, 7);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = 'bold 10.5px monospace, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde68a';
    const text = `📌 定格A(${snap.label}): ${snap.sourceVoltage.toFixed(1)}V · ${snap.totalCurrent.toFixed(2)}A · ${snap.rLabel}  ⇄  当前B: ${res.sourceVoltage.toFixed(1)}V · ${res.totalCurrent.toFixed(2)}A · ${curEq.label}`;
    ctx.fillText(text, W * 0.5, by + barH * 0.5 + 0.5);
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CircuitLabGame();
});
