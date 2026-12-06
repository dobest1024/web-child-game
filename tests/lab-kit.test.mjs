import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createGateway } from '../server/gateway.mjs';
import {
  computeChartBounds,
  computeEffectiveDt,
  computeNiceTicks,
  createCanvasProbe,
  createDataNotebook,
  createLiveChart,
  createPredictGate,
  createTimeController,
  formatLabReportText,
  initLabWorkbench,
} from '../portal/lab-kit/lab-kit.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const kitDir = path.join(root, 'portal', 'lab-kit');

test('computeChartBounds handles multi-series, degenerate, non-finite, and fixed ranges', () => {
  const empty = computeChartBounds([]);
  assert.deepEqual(empty, { xMin: 0, xMax: 10, yMin: 0, yMax: 10, hasData: false });

  const emptyWithFixed = computeChartBounds([], [0, 60], [-20, 120]);
  assert.deepEqual(emptyWithFixed, { xMin: 0, xMax: 60, yMin: -20, yMax: 120, hasData: false });

  const multi = computeChartBounds([
    { points: [{ x: 0, y: 20 }, { x: 10, y: 100 }, { x: Number.NaN, y: 500 }] },
    { points: [{ x: 5, y: 0 }, { x: 15, y: 80 }] },
  ]);
  assert.equal(multi.hasData, true);
  assert.equal(multi.xMin, 0);
  assert.equal(multi.xMax, 15);
  assert.equal(multi.yMin, 0);
  assert.ok(multi.yMax > 100 && multi.yMax <= 110);

  const single = computeChartBounds([[{ x: 5, y: 5 }]]);
  assert.equal(single.hasData, true);
  assert.ok(single.xMax > single.xMin);
  assert.ok(single.yMax > single.yMin);

  const fixedOverride = computeChartBounds(
    [{ points: [{ x: 1, y: 2 }, { x: 9, y: 8 }] }],
    [0, 14],
    [0, 14],
  );
  assert.deepEqual(fixedOverride, { xMin: 0, xMax: 14, yMin: 0, yMax: 14, hasData: true });
});

test('computeNiceTicks returns clean increasing ticks', () => {
  const ticks = computeNiceTicks(0, 100, 5);
  assert.ok(ticks.length >= 3);
  for (let i = 1; i < ticks.length; i += 1) {
    assert.ok(ticks[i] > ticks[i - 1]);
  }
  assert.deepEqual(computeNiceTicks(10, 10, 5), [0, 5, 10]);
});

test('computeEffectiveDt and createTimeController scale time and clamp spikes safely', () => {
  assert.equal(computeEffectiveDt(0.016, { paused: true, speed: 2 }), 0);
  assert.equal(computeEffectiveDt(-0.05, { paused: false, speed: 1 }), 0);
  assert.equal(computeEffectiveDt(Number.NaN, { paused: false, speed: 1 }), 0);
  assert.ok(Math.abs(computeEffectiveDt(0.02, { paused: false, speed: 0.25 }) - 0.005) < 1e-9);
  assert.ok(Math.abs(computeEffectiveDt(0.02, { paused: false, speed: 2 }) - 0.04) < 1e-9);
  // Clamps large rawDt tab-switch spike at maxDt=0.1 before multiplying by speed
  assert.ok(Math.abs(computeEffectiveDt(2.5, { paused: false, speed: 2, maxDt: 0.1 }) - 0.2) < 1e-9);

  // Headless controller (no DOM) still works cleanly for unit testing
  const changes = [];
  const ctrl = createTimeController(null, {
    speeds: [0.25, 0.5, 1, 2],
    defaultSpeed: 0.5,
    onChange: (st) => changes.push(st),
  });
  assert.deepEqual(ctrl.getState(), {
    paused: false,
    speed: 0.5,
    snapshotActive: false,
    probeActive: false,
  });
  assert.ok(Math.abs(ctrl.effectiveDt(0.04) - 0.02) < 1e-9);
  ctrl.setPaused(true);
  assert.equal(ctrl.effectiveDt(0.04), 0);
  ctrl.setPaused(false);
  ctrl.setSpeed(2);
  assert.ok(Math.abs(ctrl.effectiveDt(0.04) - 0.08) < 1e-9);
  assert.equal(changes.length, 3);
  ctrl.destroy();
});

test('formatLabReportText produces clean Simplified Chinese report with pinned A-group marker', () => {
  const cols = [
    { key: 'length', label: '摆长', unit: 'cm' },
    { key: 'period', label: '周期', unit: 's' },
  ];
  const emptyText = formatLabReportText('单摆实验室', cols, [], '');
  assert.match(emptyText, /【小小科学家实验报告】单摆实验室/);
  assert.match(emptyText, /记录组数：0 组/);
  assert.match(emptyText, /暂未记录实验数据/);

  const filled = formatLabReportText(
    '单摆实验室',
    cols,
    [
      { length: 40, period: '1.27', _pinned: true },
      { length: 90, period: '1.90' },
      { length: 120, period: null },
    ],
    '摆长越长，单摆周期越长。',
  );
  assert.match(filled, /摆长\(cm\)/);
  assert.match(filled, /周期\(s\)/);
  assert.match(filled, /\| 1\[A\] \| 40 \| 1\.27 \|/);
  assert.match(filled, /\| 2 \| 90 \| 1\.90 \|/);
  assert.match(filled, /\| 3 \| 120 \| — \|/);
  assert.match(filled, /实验结论与发现：摆长越长，单摆周期越长。/);
});

test('headless widgets fail-safe cleanly without DOM', () => {
  const wb = initLabWorkbench({ theme: 'dark', labCode: 'LAB-01', discipline: '光学' });
  assert.equal(wb.theme, 'dark');
  assert.equal(wb.isInIframe, false);
  wb.setDataBadge(5);
  wb.destroy();

  const chart = createLiveChart(null, { series: [{ id: 't', label: '温度' }] });
  chart.pushPoint('t', 0, 20);
  chart.pushPoint('t', 10, 60);
  assert.equal(chart.getSeriesData('t').length, 2);
  assert.equal(chart.pinGhost('t', '冷水参考'), true);
  chart.clearGhost();
  chart.clear();
  assert.equal(chart.getSeriesData('t').length, 0);

  const nb = createDataNotebook(null, {
    columns: [{ key: 'ph', label: 'pH' }],
    maxRows: 2,
  });
  nb.addRow({ ph: '3.2' });
  nb.setPinnedIndex(0);
  nb.addRow({ ph: '7.0' });
  nb.addRow({ ph: '11.4' });
  assert.equal(nb.getRows().length, 2);
  assert.equal(nb.getPinnedRow(), null);
  nb.clear();
  assert.equal(nb.getRows().length, 0);

  const gate = createPredictGate(null, {
    prompt: '投入铁块会怎样？',
    options: [{ id: 'float', label: '上浮' }, { id: 'sink', label: '下沉' }],
    correctId: 'sink',
  });
  assert.equal(gate.getLockedId(), null);
  gate.reveal('sink');
  gate.reset();

  let sampled = null;
  const probe = createCanvasProbe(
    { width: 640, height: 380 },
    {
      style: 'thermometer',
      defaultPos: { nx: 0.25, ny: 0.5 },
      onSample: (nx, ny, px, py) => {
        sampled = { nx, ny, px, py };
        return { valueText: '42.0 ℃' };
      },
    },
  );
  assert.equal(probe.isEnabled(), false);
  probe.setEnabled(true);
  assert.equal(probe.isEnabled(), true);
  assert.deepEqual(sampled, { nx: 0.25, ny: 0.5, px: 160, py: 190 });
  probe.setNormPos(2, -1);
  assert.deepEqual(probe.getNormPos(), { nx: 0.96, ny: 0.04 });
});

test('lab-kit assets exist, have zero external CDNs/URLs, and follow dark/bench theme contracts', async () => {
  const files = ['lab-kit.css', 'lab-kit.js', 'boot.js'];
  for (const name of files) {
    const content = await readFile(path.join(kitDir, name), 'utf8');
    assert.ok(content.length > 100, `${name} must not be empty`);
    assert.doesNotMatch(content, /https?:\/\//i, `${name} must contain zero external URLs/CDNs`);
    assert.doesNotMatch(content, /fonts\.googleapis\.com/i, `${name} must not load Google Fonts`);
    assert.doesNotMatch(content, /@import\s+url/i, `${name} must not use external CSS @import`);
  }

  const css = await readFile(path.join(kitDir, 'lab-kit.css'), 'utf8');
  assert.match(css, /data-lab-theme="dark"/);
  assert.match(css, /data-lab-theme="bench"/);
  assert.match(css, /lab-in-iframe/);
  assert.match(css, /tabular-nums/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /overscroll-behavior:\s*none/);
  for (const cls of ['.lk-timebar', '.lk-rail-tabs', '.lk-predict', '.lk-chart-box', '.lk-notebook', '.lk-probe-hud']) {
    assert.ok(css.includes(cls), `lab-kit.css should define ${cls}`);
  }

  // Regression guard: active chapter/level/sandbox pills must explicitly declare background
  // in both bench and dark themes so they never inherit surface fill under white text.
  for (const theme of ['bench', 'dark']) {
    const chapActiveRe = new RegExp(
      `html\\[data-lab-theme="${theme}"\\]\\s*\\.chap-btn\\.active\\s*\\{([^}]*)\\}`,
      'm',
    );
    const chapMatch = css.match(chapActiveRe);
    assert.ok(chapMatch, `lab-kit.css must define html[data-lab-theme="${theme}"] .chap-btn.active`);
    assert.match(
      chapMatch[1],
      /background\s*:\s*var\(--cc\b/,
      `${theme} .chap-btn.active must explicitly set background: var(--cc, ...)`,
    );
    assert.match(
      chapMatch[1],
      /color\s*:\s*#ffffff/i,
      `${theme} .chap-btn.active must set high-contrast white text`,
    );

    const sandboxActiveRe = new RegExp(
      `html\\[data-lab-theme="${theme}"\\]\\s*\\.chap-btn\\.sandbox-tab\\.active\\s*\\{([^}]*)\\}`,
      'm',
    );
    const sbMatch = css.match(sandboxActiveRe);
    assert.ok(sbMatch, `lab-kit.css must define html[data-lab-theme="${theme}"] .chap-btn.sandbox-tab.active`);
    assert.match(sbMatch[1], /background\s*:/, `${theme} .chap-btn.sandbox-tab.active must explicitly set background`);
  }
});

test('gateway serves /portal/lab-kit/* with HTTP 200 and proper MIME types', async (t) => {
  const gateway = createGateway({ root });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${gateway.address().port}`;
  t.after(() => {
    gateway.closeAllConnections();
    gateway.close();
  });

  const expected = [
    ['/portal/lab-kit/lab-kit.css', /text\/css/],
    ['/portal/lab-kit/lab-kit.js', /javascript/],
    ['/portal/lab-kit/boot.js', /javascript/],
  ];

  for (const [route, mime] of expected) {
    const res = await fetch(`${base}${route}`);
    assert.equal(res.status, 200, route);
    assert.match(res.headers.get('content-type') || '', mime, route);
    const body = await res.text();
    assert.ok(body.length > 100, route);
  }

  assert.equal((await fetch(`${base}/portal/lab-kit/missing.js`)).status, 404);
});

test('DOM widget lifecycle: workbench tabs, timebar, chart, notebook, predict gate, probe, and boot.js', async () => {
  const listeners = new Map();
  class MockClassList {
    constructor() { this.set = new Set(); }
    add(...cls) { cls.forEach((c) => this.set.add(c)); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); }
    toggle(c, force) {
      if (force === undefined) {
        if (this.set.has(c)) { this.set.delete(c); return false; }
        this.set.add(c); return true;
      }
      if (force) this.set.add(c); else this.set.delete(c);
      return force;
    }
    contains(c) { return this.set.has(c); }
  }
  const noopCtx = new Proxy({}, { get: () => () => {} });
  class MockNode {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.className = '';
      this.classList = new MockClassList();
      this.dataset = {};
      this.attrs = {};
      this.style = {
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; },
      };
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.textContent = '';
      this.width = 640;
      this.height = 380;
      this.clientWidth = 360;
      this.events = {};
    }
    get parentElement() { return this.parentNode; }
    get firstChild() { return this.children[0] || null; }
    set innerHTML(v) { this._html = v; this.children = []; }
    get innerHTML() { return this._html || ''; }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      child.parentNode = this;
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    addEventListener(ev, fn) {
      if (!this.events[ev]) this.events[ev] = [];
      this.events[ev].push(fn);
    }
    dispatch(ev, payload = {}) {
      (this.events[ev] || []).forEach((fn) => fn(payload));
    }
    click() { this.dispatch('click', { preventDefault() {}, stopPropagation() {} }); }
    focus() {}
    getContext() { return noopCtx; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 640, height: 380 }; }
    querySelector(sel) {
      const match = (n) => {
        if (sel.startsWith('.')) return n.className.split(/\s+/).includes(sel.slice(1));
        if (sel === '[data-lk-badge="true"]') return n.dataset.lkBadge === 'true';
        return false;
      };
      for (const c of this.children) {
        if (match(c)) return c;
        const deep = c.querySelector(sel);
        if (deep) return deep;
      }
      return null;
    }
  }

  const rootDocEl = new MockNode('html');
  const bodyEl = new MockNode('body');
  const topBar = new MockNode('header');
  topBar.className = 'top-bar';
  const titleEl = new MockNode('h1');
  titleEl.className = 'game-title';
  topBar.appendChild(titleEl);
  bodyEl.appendChild(topBar);

  const controlCard = new MockNode('aside');
  controlCard.className = 'control-card';
  const ctrlPane = new MockNode('div');
  const dataPane = new MockNode('div');
  const guidePane = new MockNode('div');
  controlCard.appendChild(ctrlPane);
  controlCard.appendChild(dataPane);
  controlCard.appendChild(guidePane);
  bodyEl.appendChild(controlCard);

  const stageFrame = new MockNode('div');
  const stageCanvas = new MockNode('canvas');
  stageFrame.appendChild(stageCanvas);
  bodyEl.appendChild(stageFrame);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevCustomEvent = globalThis.CustomEvent;

  globalThis.document = {
    title: '浮沉与密度实验室',
    documentElement: rootDocEl,
    body: bodyEl,
    createElement: (tag) => new MockNode(tag),
    querySelector: (sel) => bodyEl.querySelector(sel),
    getElementById: () => null,
  };
  let readyEvent = null;
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init) { this.type = type; this.detail = init?.detail; }
  };
  globalThis.window = {
    self: {},
    top: {},
    devicePixelRatio: 2,
    addEventListener(ev, fn) { listeners.set(ev, fn); },
    removeEventListener(ev) { listeners.delete(ev); },
    dispatchEvent(ev) { readyEvent = ev; },
    getComputedStyle: () => ({ position: 'static' }),
  };

  try {
    // 1. initLabWorkbench (in iframe + 3 tabs)
    const wb = initLabWorkbench({
      theme: 'bench',
      labCode: 'LAB-02',
      discipline: '力学',
      tabs: { controlEl: ctrlPane, dataEl: dataPane, guideEl: guidePane },
    });
    assert.equal(rootDocEl.dataset.labTheme, 'bench');
    assert.equal(rootDocEl.classList.contains('lab-in-iframe'), true);
    assert.equal(topBar.querySelector('[data-lk-badge="true"]').textContent, 'LAB-02 · 力学');
    // Nodes stay in DOM, only toggled with .lk-pane-hidden
    assert.equal(ctrlPane.parentNode, controlCard);
    assert.equal(ctrlPane.classList.contains('lk-pane-hidden'), false);
    assert.equal(dataPane.classList.contains('lk-pane-hidden'), true);
    wb.setTab('data');
    assert.equal(ctrlPane.classList.contains('lk-pane-hidden'), true);
    assert.equal(dataPane.classList.contains('lk-pane-hidden'), false);
    wb.setDataBadge(3);

    // 2. createTimeController
    let steppedDt = 0;
    let snapState = false;
    let probeState = false;
    const tc = createTimeController(stageFrame, {
      allowSnapshot: true,
      allowProbeToggle: true,
      probeLabel: '温度探针',
      onStep: (dt) => { steppedDt = dt; },
      onSnapshot: (active) => { snapState = active; },
      onProbeToggle: (active) => { probeState = active; },
    });
    assert.ok(tc.element);
    const leftBtns = tc.element.children[0].children;
    const stepBtn = leftBtns[leftBtns.length - 1];
    stepBtn.click();
    assert.equal(tc.getState().paused, true);
    assert.ok(steppedDt > 0);
    const rightBtns = tc.element.children[1].children;
    rightBtns[0].click();
    rightBtns[1].click();
    assert.equal(snapState, true);
    assert.equal(probeState, true);

    // 3. createLiveChart
    const chart = createLiveChart(dataPane, {
      title: '温度-时间曲线',
      xLabel: '时间',
      yLabel: '温度',
      xUnit: 's',
      yUnit: '℃',
      series: [{ id: 'temp', label: '烧杯温度' }],
    });
    chart.pushPoint('temp', 0, 20);
    chart.pushPoint('temp', 5, 65);
    assert.equal(chart.pinGhost('temp', '冷水组'), true);
    assert.equal(chart.getSeriesData('temp').length, 2);

    // 4. createDataNotebook + Report Modal
    const nb = createDataNotebook(dataPane, {
      title: '浮沉数据表',
      labTitle: '浮沉与密度实验室',
      columns: [{ key: 'obj', label: '物体' }, { key: 'fb', label: '浮力', unit: 'N' }],
      onRecord: () => ({ obj: '木块', fb: '0.60' }),
    });
    const recordBtn = nb.element.children[1].children[0];
    recordBtn.click();
    assert.equal(nb.getRows().length, 1);
    const reportText = nb.openReport();
    assert.match(reportText, /木块/);
    nb.closeReport();

    // 5. createPredictGate
    const gate = createPredictGate(ctrlPane, {
      prompt: '加盐后鸡蛋会怎样？',
      options: [{ id: 'float', label: '上浮' }, { id: 'sink', label: '下沉' }],
      correctId: 'float',
      explain: '盐水密度增大，浮力变大。',
    });
    const firstChip = gate.element.children[2].children[0];
    firstChip.click();
    assert.equal(gate.getLockedId(), 'float');
    gate.reveal('float');
    assert.match(gate.element.children[4].textContent, /猜想与实测一致/);

    // 6. createCanvasProbe
    let probeReading = null;
    const probe = createCanvasProbe(stageCanvas, {
      label: '红外测温',
      unit: '℃',
      style: 'thermometer',
      onSample: (nx, ny) => {
        probeReading = `${(nx * 100).toFixed(0)}℃`;
        return { valueText: probeReading, subText: `y=${ny.toFixed(2)}`, accent: '#fb923c' };
      },
    });
    assert.equal(probe.element.hidden, true);
    probe.setEnabled(true);
    assert.equal(probe.element.hidden, false);
    assert.equal(probeReading, '50℃');
    probe.element.children[0].dispatch('keydown', { key: 'ArrowRight', preventDefault() {} });
    assert.equal(probeReading, '53℃');

    // 7. boot.js exposes window.LabKit and dispatches labkit:ready
    await import('../portal/lab-kit/boot.js');
    assert.equal(typeof globalThis.window.LabKit?.initLabWorkbench, 'function');
    assert.equal(readyEvent?.type, 'labkit:ready');

    probe.destroy();
    gate.destroy();
    nb.destroy();
    chart.destroy();
    tc.destroy();
    wb.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.CustomEvent = prevCustomEvent;
  }
});
