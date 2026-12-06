/* ==========================================================================
   Professional Science Lab Studio Toolkit (portal/lab-kit/lab-kit.js)
   Zero-dependency ES Module for all 13+ interactive science labs.
   ========================================================================== */

const DEFAULT_SERIES_COLORS_BENCH = [
  '#1d4ed8',
  '#0f766e',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0284c7',
];

const DEFAULT_SERIES_COLORS_DARK = [
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#f87171',
  '#c084fc',
  '#22d3ee',
];

const PROBE_ICONS = {
  crosshair: '🎯',
  thermometer: '🌡️',
  multimeter: '⚡',
  ph: '🧪',
  gauss: '🧲',
  protractor: '📐',
  tds: '💧',
};

/* ==========================================================================
   Pure Testable Helpers (Safe in Node.js without DOM)
   ========================================================================== */

export function detectIframe() {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function computeEffectiveDt(rawDt, state = {}) {
  const { paused = false, speed = 1, maxDt = 0.1 } = state || {};
  if (paused) return 0;
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const clamped = Number.isFinite(maxDt) && maxDt > 0 ? Math.min(rawDt, maxDt) : rawDt;
  return clamped * safeSpeed;
}

export function computeChartBounds(seriesList = [], fixedX = null, fixedY = null) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let hasData = false;

  const list = Array.isArray(seriesList) ? seriesList : [];
  for (const item of list) {
    const pts = Array.isArray(item) ? item : item?.points;
    if (!Array.isArray(pts)) continue;
    for (const pt of pts) {
      if (!pt) continue;
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      hasData = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const validTuple = (t) => (
    Array.isArray(t)
    && t.length === 2
    && Number.isFinite(Number(t[0]))
    && Number.isFinite(Number(t[1]))
    && Number(t[1]) > Number(t[0])
  );

  let xMin;
  let xMax;
  if (validTuple(fixedX)) {
    xMin = Number(fixedX[0]);
    xMax = Number(fixedX[1]);
  } else if (!hasData) {
    xMin = 0;
    xMax = 10;
  } else if (maxX === minX) {
    const pad = Math.max(1, Math.abs(minX) * 0.1);
    xMin = minX - pad;
    xMax = maxX + pad;
  } else {
    xMin = minX;
    xMax = maxX;
  }

  let yMin;
  let yMax;
  if (validTuple(fixedY)) {
    yMin = Number(fixedY[0]);
    yMax = Number(fixedY[1]);
  } else if (!hasData) {
    yMin = 0;
    yMax = 10;
  } else if (maxY === minY) {
    const pad = Math.max(1, Math.abs(minY) * 0.15);
    yMin = minY >= 0 && minY - pad < 0 ? 0 : minY - pad;
    yMax = maxY + pad;
  } else {
    const pad = (maxY - minY) * 0.08;
    yMin = minY >= 0 && minY - pad < 0 ? 0 : minY - pad;
    yMax = maxY + pad;
  }

  return { xMin, xMax, yMin, yMax, hasData };
}

export function computeNiceTicks(min, max, targetCount = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [0, 5, 10];
  }
  const count = Math.max(2, Math.floor(targetCount));
  const span = max - min;
  const rawStep = span / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  let niceNorm = 1;
  if (norm <= 1.2) niceNorm = 1;
  else if (norm <= 2.4) niceNorm = 2;
  else if (norm <= 5.5) niceNorm = 5;
  else niceNorm = 10;
  const step = niceNorm * mag;
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 0.001 && ticks.length < 16; v += step) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(clean);
  }
  if (ticks.length < 2) return [min, max];
  return ticks;
}

function formatAxisNumber(val) {
  if (!Number.isFinite(val)) return '0';
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1000) return String(Math.round(val));
  if (abs >= 10) return Number(val.toFixed(1)).toString();
  if (abs >= 1) return Number(val.toFixed(2)).toString();
  return Number(val.toFixed(3)).toString();
}

export function formatLabReportText(labTitle = '科学实验', columns = [], rows = [], summary = '') {
  const safeTitle = String(labTitle || '科学实验').trim();
  const cols = Array.isArray(columns) ? columns : [];
  const dataRows = Array.isArray(rows) ? rows : [];
  const lines = [
    `【小小科学家实验报告】${safeTitle}`,
    `记录组数：${dataRows.length} 组`,
  ];

  if (dataRows.length === 0) {
    lines.push('实验数据：暂未记录实验数据，请先在实验台上采集数据。');
  } else {
    const headers = [
      '序号',
      ...cols.map((c) => (c.unit ? `${c.label}(${c.unit})` : String(c.label ?? c.key))),
    ];
    lines.push('');
    lines.push(`| ${headers.join(' | ')} |`);
    lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
    dataRows.forEach((row, idx) => {
      const tag = row && row._pinned ? `${idx + 1}[A]` : String(idx + 1);
      const cells = [
        tag,
        ...cols.map((c) => {
          const raw = row ? row[c.key] : null;
          if (raw === null || raw === undefined || raw === '') return '—';
          return String(raw);
        }),
      ];
      lines.push(`| ${cells.join(' | ')} |`);
    });
  }

  const trimmedSummary = String(summary || '').trim();
  if (trimmedSummary) {
    lines.push('');
    lines.push(`实验结论与发现：${trimmedSummary}`);
  }

  return lines.join('\n');
}

/* ==========================================================================
   Internal DOM Utilities
   ========================================================================== */

function hasDom() {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function resolveElements(input) {
  if (!input || !hasDom()) return [];
  const list = Array.isArray(input) ? input : [input];
  const out = [];
  for (const item of list) {
    if (!item) continue;
    if (typeof item === 'string') {
      const byId = document.getElementById?.(item.replace(/^#/, ''));
      if (byId) {
        out.push(byId);
      } else if (typeof document.querySelector === 'function') {
        const found = document.querySelector(item);
        if (found) out.push(found);
      }
    } else if (typeof item === 'object') {
      out.push(item);
    }
  }
  return out;
}

function getActiveTheme(explicitTheme) {
  if (explicitTheme === 'dark' || explicitTheme === 'bench') return explicitTheme;
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.labTheme === 'dark') {
    return 'dark';
  }
  return 'bench';
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

/* ==========================================================================
   1. initLabWorkbench(options)
   ========================================================================== */

export function initLabWorkbench(options = {}) {
  const theme = options.theme === 'dark' ? 'dark' : 'bench';
  const isInIframe = typeof options.forceIframe === 'boolean'
    ? options.forceIframe
    : detectIframe();

  const cleanup = [];
  let activeTab = options.tabs?.defaultTab || 'control';
  let tabBarEl = null;
  const tabButtons = new Map();
  const tabBadges = new Map();
  const paneMap = new Map();

  if (typeof document !== 'undefined' && document.documentElement) {
    if (document.documentElement.dataset) {
      document.documentElement.dataset.labTheme = theme;
    }
    document.documentElement.classList?.toggle('lab-in-iframe', isInIframe);
  }

  // Inject crisp discipline lab badge into .top-bar without reparenting existing nodes
  if (hasDom() && (options.labCode || options.discipline) && typeof document.querySelector === 'function') {
    const topBar = document.querySelector('.top-bar');
    if (topBar) {
      const badgeText = [options.labCode, options.discipline].filter(Boolean).join(' · ');
      let badge = topBar.querySelector('[data-lk-badge="true"]');
      if (!badge) {
        badge = makeEl('span', 'lk-lab-badge', badgeText);
        badge.dataset.lkBadge = 'true';
        const titleEl = topBar.querySelector('.game-title');
        if (titleEl && titleEl.parentNode === topBar) {
          topBar.insertBefore(badge, titleEl);
        } else {
          topBar.insertBefore(badge, topBar.firstChild);
        }
        cleanup.push(() => badge.remove());
      } else {
        badge.textContent = badgeText;
      }
    }
  }

  // Optional 3-Tab Right-Rail Dock (keeps all existing DOM nodes alive in place)
  if (hasDom() && options.tabs) {
    const labels = {
      control: options.tabs.labels?.control || '🎛️ 实验操控',
      data: options.tabs.labels?.data || '📊 数据与曲线',
      guide: options.tabs.labels?.guide || '📖 原理与记录',
    };
    const specs = [
      { id: 'control', els: resolveElements(options.tabs.controlEl), label: labels.control },
      { id: 'data', els: resolveElements(options.tabs.dataEl), label: labels.data },
      { id: 'guide', els: resolveElements(options.tabs.guideEl), label: labels.guide },
    ].filter((s) => s.els.length > 0);

    if (specs.length > 0) {
      if (!specs.some((s) => s.id === activeTab)) {
        activeTab = specs[0].id;
      }
      tabBarEl = makeEl('div', 'lk-rail-tabs');
      tabBarEl.setAttribute('role', 'tablist');
      tabBarEl.setAttribute('aria-label', '实验工作台标签页');

      specs.forEach((spec) => {
        paneMap.set(spec.id, spec.els);
        const btn = makeEl('button', 'lk-rail-tab');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.dataset.lkTab = spec.id;
        btn.appendChild(makeEl('span', 'lk-tab-label', spec.label));

        if (spec.id === 'data' || spec.id === 'guide') {
          const badge = makeEl('span', 'lk-tab-badge', '0');
          badge.hidden = true;
          btn.appendChild(badge);
          tabBadges.set(spec.id, badge);
        }

        const onClick = () => setTab(spec.id);
        const onKeyDown = (e) => {
          const ids = specs.map((s) => s.id);
          const idx = ids.indexOf(spec.id);
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            const nextId = ids[(idx + 1) % ids.length];
            setTab(nextId);
            tabButtons.get(nextId)?.focus();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            const prevId = ids[(idx - 1 + ids.length) % ids.length];
            setTab(prevId);
            tabButtons.get(prevId)?.focus();
          } else if (e.key === 'Home') {
            e.preventDefault();
            setTab(ids[0]);
            tabButtons.get(ids[0])?.focus();
          } else if (e.key === 'End') {
            e.preventDefault();
            const lastId = ids[ids.length - 1];
            setTab(lastId);
            tabButtons.get(lastId)?.focus();
          }
        };
        btn.addEventListener('click', onClick);
        btn.addEventListener('keydown', onKeyDown);
        tabButtons.set(spec.id, btn);
        tabBarEl.appendChild(btn);
      });

      const mountRoot = resolveElements(options.mountRoot)[0];
      if (mountRoot) {
        mountRoot.appendChild(tabBarEl);
      } else {
        const firstPane = specs[0].els[0];
        if (firstPane?.parentNode) {
          firstPane.parentNode.insertBefore(tabBarEl, firstPane);
        } else if (typeof document.querySelector === 'function') {
          const controlCard = document.querySelector('.control-card');
          if (controlCard) controlCard.insertBefore(tabBarEl, controlCard.firstChild);
        }
      }

      cleanup.push(() => {
        tabBarEl?.remove();
        for (const els of paneMap.values()) {
          els.forEach((el) => el.classList?.remove('lk-pane-hidden'));
        }
      });

      applyTabState(activeTab, false);
    }
  }

  function applyTabState(id, notify = true) {
    if (!paneMap.has(id)) return;
    activeTab = id;
    for (const [tabId, btn] of tabButtons.entries()) {
      const isActive = tabId === id;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      btn.tabIndex = isActive ? 0 : -1;
    }
    for (const [tabId, els] of paneMap.entries()) {
      const hide = tabId !== id;
      els.forEach((el) => el.classList?.toggle('lk-pane-hidden', hide));
    }
    if (notify) options.tabs?.onTabChange?.(id);
  }

  function setTab(id) {
    applyTabState(id, true);
  }

  function setBadge(tabId, n) {
    const badge = tabBadges.get(tabId);
    if (!badge) return;
    const count = Number(n);
    if (!Number.isFinite(count) || count <= 0) {
      badge.hidden = true;
      badge.textContent = '0';
    } else {
      badge.hidden = false;
      badge.textContent = count > 99 ? '99+' : String(Math.floor(count));
    }
  }

  return {
    setTab,
    getTab: () => activeTab,
    setDataBadge: (n) => setBadge('data', n),
    setGuideBadge: (n) => setBadge('guide', n),
    isInIframe,
    theme,
    destroy() {
      cleanup.forEach((fn) => fn());
    },
  };
}

/* ==========================================================================
   2. createTimeController(container, options)
   ========================================================================== */

export function createTimeController(container, options = {}) {
  const speeds = Array.isArray(options.speeds) && options.speeds.length > 0
    ? options.speeds.filter((s) => Number.isFinite(s) && s > 0)
    : [0.25, 0.5, 1, 2];
  const initialSpeed = speeds.includes(options.defaultSpeed)
    ? options.defaultSpeed
    : (speeds.includes(1) ? 1 : speeds[0]);
  const stepDt = Number.isFinite(options.stepDt) && options.stepDt > 0 ? options.stepDt : 1 / 60;
  const maxDt = Number.isFinite(options.maxDt) && options.maxDt > 0 ? options.maxDt : 0.1;
  const allowSnapshot = options.allowSnapshot !== false;
  const allowProbeToggle = Boolean(options.allowProbeToggle);
  const snapshotLabel = options.snapshotLabel || '定格对比';
  const probeLabel = options.probeLabel || '探针';
  const keyboardShortcuts = options.keyboardShortcuts !== false;
  const spaceKey = options.spaceKey !== false;

  const state = {
    paused: Boolean(options.paused),
    speed: initialSpeed,
    snapshotActive: false,
    probeActive: false,
  };

  let barEl = null;
  let ledEl = null;
  let playBtn = null;
  let stepBtn = null;
  let snapBtn = null;
  let probeBtn = null;
  const speedBtns = new Map();

  const getState = () => ({ ...state });

  function syncUi() {
    if (!barEl) return;
    if (ledEl) ledEl.classList.toggle('paused', state.paused);
    if (playBtn) {
      playBtn.textContent = state.paused ? '▶ 继续' : '⏸ 暂停';
      playBtn.classList.toggle('paused', state.paused);
      playBtn.setAttribute('aria-pressed', String(state.paused));
    }
    for (const [sp, btn] of speedBtns.entries()) {
      const isAct = sp === state.speed;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', String(isAct));
    }
    if (snapBtn) {
      snapBtn.classList.toggle('active', state.snapshotActive);
      snapBtn.setAttribute('aria-pressed', String(state.snapshotActive));
      snapBtn.textContent = state.snapshotActive ? `📌 已${snapshotLabel}` : `📌 ${snapshotLabel}`;
    }
    if (probeBtn) {
      probeBtn.classList.toggle('active', state.probeActive);
      probeBtn.setAttribute('aria-pressed', String(state.probeActive));
      probeBtn.textContent = state.probeActive ? `🔍 ${probeLabel}：开` : `🔍 ${probeLabel}`;
    }
  }

  function setPaused(paused, notify = true) {
    const next = Boolean(paused);
    if (state.paused === next) {
      syncUi();
      return;
    }
    state.paused = next;
    syncUi();
    if (notify) options.onChange?.(getState());
  }

  function setSpeed(speed, notify = true) {
    const num = Number(speed);
    if (!Number.isFinite(num) || num <= 0) return;
    if (state.speed === num) {
      syncUi();
      return;
    }
    state.speed = num;
    syncUi();
    if (notify) options.onChange?.(getState());
  }

  function setSnapshotActive(active, notify = false) {
    state.snapshotActive = Boolean(active);
    syncUi();
    if (notify) options.onSnapshot?.(state.snapshotActive, getState());
  }

  function setProbeActive(active, notify = false) {
    state.probeActive = Boolean(active);
    syncUi();
    if (notify) options.onProbeToggle?.(state.probeActive, getState());
  }

  function triggerStep() {
    if (!state.paused) {
      state.paused = true;
      syncUi();
      options.onChange?.(getState());
    }
    options.onStep?.(stepDt, getState());
  }

  let keyHandler = null;

  if (hasDom() && container) {
    barEl = makeEl('div', 'lk-timebar');
    barEl.setAttribute('role', 'region');
    barEl.setAttribute('aria-label', '仿真时间与测量工具栏');

    const leftGroup = makeEl('div', 'lk-tb-group');
    ledEl = makeEl('span', 'lk-tb-led');
    ledEl.setAttribute('aria-hidden', 'true');
    leftGroup.appendChild(ledEl);

    playBtn = makeEl('button', 'lk-tb-btn primary', '⏸ 暂停');
    playBtn.type = 'button';
    playBtn.setAttribute('aria-label', '暂停或继续仿真');
    playBtn.addEventListener('click', () => setPaused(!state.paused, true));
    leftGroup.appendChild(playBtn);

    const speedWrap = makeEl('div', 'lk-tb-speeds');
    speedWrap.setAttribute('role', 'group');
    speedWrap.setAttribute('aria-label', '仿真倍速');
    speeds.forEach((sp) => {
      const btn = makeEl('button', 'lk-tb-speed', `${sp}×`);
      btn.type = 'button';
      btn.addEventListener('click', () => setSpeed(sp, true));
      speedBtns.set(sp, btn);
      speedWrap.appendChild(btn);
    });
    leftGroup.appendChild(speedWrap);

    stepBtn = makeEl('button', 'lk-tb-btn', '⏭ 单步');
    stepBtn.type = 'button';
    stepBtn.setAttribute('aria-label', '单步推进一帧');
    stepBtn.addEventListener('click', triggerStep);
    leftGroup.appendChild(stepBtn);

    barEl.appendChild(leftGroup);

    if (allowSnapshot || allowProbeToggle) {
      const rightGroup = makeEl('div', 'lk-tb-group');
      if (allowSnapshot) {
        snapBtn = makeEl('button', 'lk-tb-btn', `📌 ${snapshotLabel}`);
        snapBtn.type = 'button';
        snapBtn.addEventListener('click', () => {
          state.snapshotActive = !state.snapshotActive;
          syncUi();
          options.onSnapshot?.(state.snapshotActive, getState());
        });
        rightGroup.appendChild(snapBtn);
      }
      if (allowProbeToggle) {
        probeBtn = makeEl('button', 'lk-tb-btn', `🔍 ${probeLabel}`);
        probeBtn.type = 'button';
        probeBtn.addEventListener('click', () => {
          state.probeActive = !state.probeActive;
          syncUi();
          options.onProbeToggle?.(state.probeActive, getState());
        });
        rightGroup.appendChild(probeBtn);
      }
      barEl.appendChild(rightGroup);
    }

    container.appendChild(barEl);
    syncUi();

    if (keyboardShortcuts && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      keyHandler = (e) => {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target;
        const tag = target?.tagName ? target.tagName.toUpperCase() : '';
        if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'CANVAS'].includes(tag) || target?.isContentEditable) {
          return;
        }
        if (spaceKey && (e.code === 'Space' || e.key === ' ')) {
          e.preventDefault();
          setPaused(!state.paused, true);
        } else if (e.key === '[') {
          const idx = speeds.indexOf(state.speed);
          if (idx > 0) setSpeed(speeds[idx - 1], true);
        } else if (e.key === ']') {
          const idx = speeds.indexOf(state.speed);
          if (idx >= 0 && idx < speeds.length - 1) setSpeed(speeds[idx + 1], true);
        }
      };
      window.addEventListener('keydown', keyHandler);
    }
  }

  return {
    getState,
    setPaused: (paused) => setPaused(paused, true),
    setSpeed: (speed) => setSpeed(speed, true),
    setSnapshotActive: (active) => setSnapshotActive(active, false),
    setProbeActive: (active) => setProbeActive(active, false),
    effectiveDt: (rawDt) => computeEffectiveDt(rawDt, { paused: state.paused, speed: state.speed, maxDt }),
    element: barEl,
    destroy() {
      if (keyHandler && typeof window !== 'undefined') {
        window.removeEventListener('keydown', keyHandler);
      }
      barEl?.remove();
    },
  };
}

/* ==========================================================================
   3. createLiveChart(container, options)
   ========================================================================== */

export function createLiveChart(container, options = {}) {
  const title = options.title || '实时数据曲线';
  const xLabel = options.xLabel || 'X';
  const yLabel = options.yLabel || 'Y';
  const xUnit = options.xUnit || '';
  const yUnit = options.yUnit || '';
  const type = ['line', 'bar', 'scatter'].includes(options.type) ? options.type : 'line';
  const height = Number.isFinite(options.height) && options.height >= 100 ? options.height : 190;
  const maxPoints = Number.isFinite(options.maxPoints) && options.maxPoints >= 2 ? options.maxPoints : 240;
  const showActions = options.showActions !== false;

  let fixedX = options.xRange || null;
  let fixedY = options.yRange || null;

  const palette = () => (getActiveTheme(options.theme) === 'dark'
    ? DEFAULT_SERIES_COLORS_DARK
    : DEFAULT_SERIES_COLORS_BENCH);

  const seriesMap = new Map();
  const initialSeries = Array.isArray(options.series) && options.series.length > 0
    ? options.series
    : [{ id: 'main', label: yLabel }];

  initialSeries.forEach((s, idx) => {
    const id = String(s.id ?? `s${idx}`);
    seriesMap.set(id, {
      id,
      label: s.label || id,
      color: s.color || palette()[idx % palette().length],
      dashed: Boolean(s.dashed),
      points: [],
    });
  });

  let ghostSeries = null;
  let hoverNormX = null;

  let rootEl = null;
  let legendEl = null;
  let canvasWrap = null;
  let canvas = null;
  let tooltipEl = null;
  let pinBtn = null;
  let resizeObserver = null;

  function ensureSeries(seriesId) {
    const key = String(seriesId ?? 'main');
    if (!seriesMap.has(key)) {
      const idx = seriesMap.size;
      seriesMap.set(key, {
        id: key,
        label: key,
        color: palette()[idx % palette().length],
        dashed: false,
        points: [],
      });
    }
    return seriesMap.get(key);
  }

  function updateLegend() {
    if (!legendEl) return;
    legendEl.innerHTML = '';
    const all = [...seriesMap.values(), ...(ghostSeries ? [ghostSeries] : [])];
    for (const s of all) {
      const pill = makeEl('span', 'lk-legend-pill');
      const sw = makeEl('span', s.dashed ? 'lk-legend-swatch dashed' : 'lk-legend-swatch');
      sw.style.background = s.dashed ? 'transparent' : s.color;
      sw.style.color = s.color;
      pill.appendChild(sw);
      pill.appendChild(makeEl('span', '', s.label));
      const last = s.points[s.points.length - 1];
      if (last && Number.isFinite(last.y)) {
        const valText = `${formatAxisNumber(last.y)}${yUnit ? ` ${yUnit}` : ''}`;
        pill.appendChild(makeEl('strong', 'lk-legend-val', valText));
      }
      legendEl.appendChild(pill);
    }
  }

  function updatePinButton() {
    if (!pinBtn) return;
    const active = Boolean(ghostSeries);
    pinBtn.classList.toggle('active', active);
    pinBtn.textContent = active ? '📌 清除参考线' : '📌 锁定参考线';
  }

  function render() {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const theme = getActiveTheme(options.theme);
    const isDark = theme === 'dark';
    const cssW = Math.max(220, Math.floor(canvasWrap?.clientWidth || canvas.clientWidth || 320));
    const cssH = height;
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(window.devicePixelRatio, 2) : 1;

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = isDark ? '#070d18' : '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);

    const pad = { left: 46, right: 14, top: 14, bottom: 32 };
    const plotW = Math.max(40, cssW - pad.left - pad.right);
    const plotH = Math.max(40, cssH - pad.top - pad.bottom);

    const allSeries = [...seriesMap.values(), ...(ghostSeries ? [ghostSeries] : [])];
    const bounds = computeChartBounds(allSeries, fixedX, fixedY);
    const { xMin, xMax, yMin, yMax, hasData } = bounds;

    const toPx = (x) => pad.left + ((x - xMin) / (xMax - xMin || 1)) * plotW;
    const toPy = (y) => pad.top + plotH - ((y - yMin) / (yMax - yMin || 1)) * plotH;

    // Gridlines & axis ticks
    const xTicks = computeNiceTicks(xMin, xMax, Math.min(6, Math.max(3, Math.floor(plotW / 62))));
    const yTicks = computeNiceTicks(yMin, yMax, Math.min(5, Math.max(3, Math.floor(plotH / 38))));

    ctx.lineWidth = 1;
    ctx.font = '600 10.5px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';

    // Horizontal gridlines & Y ticks
    ctx.textAlign = 'right';
    for (const yt of yTicks) {
      const py = toPy(yt);
      if (py < pad.top - 2 || py > pad.top + plotH + 2) continue;
      ctx.strokeStyle = isDark ? 'rgba(148, 184, 232, 0.14)' : 'rgba(15, 28, 46, 0.08)';
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();

      ctx.fillStyle = isDark ? '#8ea7c7' : '#5c738f';
      ctx.fillText(formatAxisNumber(yt), pad.left - 6, py);
    }

    // Vertical gridlines & X ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const xt of xTicks) {
      const px = toPx(xt);
      if (px < pad.left - 2 || px > pad.left + plotW + 2) continue;
      ctx.strokeStyle = isDark ? 'rgba(148, 184, 232, 0.1)' : 'rgba(15, 28, 46, 0.06)';
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();

      ctx.fillStyle = isDark ? '#8ea7c7' : '#5c738f';
      ctx.fillText(formatAxisNumber(xt), px, pad.top + plotH + 5);
    }

    // Axes frame
    ctx.strokeStyle = isDark ? 'rgba(148, 184, 232, 0.35)' : '#9fb7d0';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + plotH);
    ctx.lineTo(pad.left + plotW, pad.top + plotH);
    ctx.stroke();

    // Axis titles
    ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = isDark ? '#9eb4d4' : '#475569';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const xTitle = xUnit ? `${xLabel} (${xUnit})` : xLabel;
    ctx.fillText(xTitle, pad.left + plotW, cssH - 2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const yTitle = yUnit ? `${yLabel} (${yUnit})` : yLabel;
    ctx.fillText(yTitle, pad.left + 4, 2);

    if (!hasData) {
      ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = isDark ? '#7089ab' : '#64748b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('操作实验装置后，实时数据曲线将在此绘制', pad.left + plotW / 2, pad.top + plotH / 2);
      ctx.restore();
      return;
    }

    // Clip to plot area for data drawing
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    // Draw ghost first, then live series
    const ordered = [...(ghostSeries ? [ghostSeries] : []), ...seriesMap.values()];
    const activeSeriesCount = Math.max(1, seriesMap.size);

    ordered.forEach((s, seriesIdx) => {
      if (!s.points.length) return;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      if (s.dashed) {
        ctx.setLineDash([5, 4]);
        ctx.globalAlpha = 0.72;
      }

      if (type === 'bar' && !s.dashed) {
        const liveIdx = [...seriesMap.values()].indexOf(s);
        const slotW = Math.max(8, Math.min(34, plotW / Math.max(3, s.points.length + 1)));
        const barW = Math.max(4, (slotW * 0.72) / activeSeriesCount);
        const baselineY = toPy(Math.max(yMin, Math.min(0, yMax)));
        for (const pt of s.points) {
          const cx = toPx(pt.x) + (liveIdx - (activeSeriesCount - 1) / 2) * (barW + 2);
          const py = toPy(pt.y);
          const topY = Math.min(py, baselineY);
          const barH = Math.max(2, Math.abs(baselineY - py));
          ctx.globalAlpha = 0.86;
          ctx.fillRect(cx - barW / 2, topY, barW, barH);
        }
      } else if (type === 'scatter') {
        for (const pt of s.points) {
          const px = toPx(pt.x);
          const py = toPy(pt.y);
          ctx.beginPath();
          ctx.arc(px, py, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = isDark ? '#070d18' : '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.strokeStyle = s.color;
        }
      } else {
        // Line plot
        ctx.lineWidth = s.dashed ? 1.8 : 2.3;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        s.points.forEach((pt, idx) => {
          const px = toPx(pt.x);
          const py = toPy(pt.y);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        // Subtle area fill for first live series
        if (!s.dashed && seriesIdx === (ghostSeries ? 1 : 0) && s.points.length >= 2) {
          ctx.setLineDash([]);
          ctx.lineTo(toPx(s.points[s.points.length - 1].x), pad.top + plotH);
          ctx.lineTo(toPx(s.points[0].x), pad.top + plotH);
          ctx.closePath();
          ctx.globalAlpha = isDark ? 0.14 : 0.1;
          ctx.fill();
        }

        // Terminal live dot
        if (!s.dashed) {
          const last = s.points[s.points.length - 1];
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(toPx(last.x), toPy(last.y), 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = isDark ? '#070d18' : '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();
    });

    ctx.restore(); // end plot clip

    // Interactive hover crosshair & nearest-point markers
    if (hoverNormX !== null && tooltipEl) {
      const hx = pad.left + clamp(hoverNormX, 0, 1) * plotW;
      const targetX = xMin + clamp(hoverNormX, 0, 1) * (xMax - xMin);

      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(251, 191, 36, 0.7)' : 'rgba(29, 78, 216, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();

      const lines = [`${xLabel}: ${formatAxisNumber(targetX)}${xUnit ? ` ${xUnit}` : ''}`];
      for (const s of ordered) {
        if (!s.points.length) continue;
        let nearest = s.points[0];
        let bestDist = Math.abs(nearest.x - targetX);
        for (let i = 1; i < s.points.length; i += 1) {
          const d = Math.abs(s.points[i].x - targetX);
          if (d < bestDist) {
            bestDist = d;
            nearest = s.points[i];
          }
        }
        const px = toPx(nearest.x);
        const py = toPy(nearest.y);
        if (px >= pad.left && px <= pad.left + plotW && py >= pad.top && py <= pad.top + plotH) {
          ctx.setLineDash([]);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        lines.push(`${s.label}: ${formatAxisNumber(nearest.y)}${yUnit ? ` ${yUnit}` : ''}`);
      }
      ctx.restore();

      tooltipEl.hidden = false;
      tooltipEl.textContent = lines.join('\n');
      tooltipEl.style.whiteSpace = 'pre';
      const flipLeft = hx > cssW * 0.56;
      tooltipEl.style.left = flipLeft ? 'auto' : `${Math.min(cssW - 140, Math.max(8, hx + 10))}px`;
      tooltipEl.style.right = flipLeft ? `${Math.max(8, cssW - hx + 10)}px` : 'auto';
    } else if (tooltipEl) {
      tooltipEl.hidden = true;
    }

    ctx.restore();
  }

  function pushPoint(seriesId, x, y) {
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    const s = ensureSeries(seriesId);
    s.points.push({ x: nx, y: ny });
    if (s.points.length > maxPoints) {
      s.points.splice(0, s.points.length - maxPoints);
    }
    updateLegend();
    render();
  }

  function setSeriesData(seriesId, points) {
    const s = ensureSeries(seriesId);
    const clean = [];
    if (Array.isArray(points)) {
      for (const pt of points) {
        if (!pt) continue;
        const nx = Number(pt.x);
        const ny = Number(pt.y);
        if (Number.isFinite(nx) && Number.isFinite(ny)) clean.push({ x: nx, y: ny });
      }
    }
    s.points = clean.length > maxPoints ? clean.slice(-maxPoints) : clean;
    updateLegend();
    render();
  }

  function pinGhost(fromSeriesId, ghostLabel) {
    const source = fromSeriesId ? seriesMap.get(String(fromSeriesId)) : [...seriesMap.values()][0];
    if (!source || source.points.length === 0) return false;
    ghostSeries = {
      id: '__ghost__',
      label: ghostLabel || `${source.label}(参考)`,
      color: '#f59e0b',
      dashed: true,
      points: source.points.map((p) => ({ x: p.x, y: p.y })),
    };
    updatePinButton();
    updateLegend();
    render();
    return true;
  }

  function clearGhost() {
    ghostSeries = null;
    updatePinButton();
    updateLegend();
    render();
  }

  function clear() {
    for (const s of seriesMap.values()) s.points = [];
    ghostSeries = null;
    hoverNormX = null;
    updatePinButton();
    updateLegend();
    render();
    options.onClear?.();
  }

  if (hasDom() && container) {
    rootEl = makeEl('div', 'lk-chart-box');

    const head = makeEl('div', 'lk-chart-head');
    const titleWrap = makeEl('div', 'lk-chart-title-wrap');
    titleWrap.appendChild(makeEl('span', 'lk-chart-title', title));
    if (xUnit || yUnit) {
      const unitStr = [yUnit, xUnit].filter(Boolean).join(' / ');
      titleWrap.appendChild(makeEl('span', 'lk-chart-units', unitStr));
    }
    head.appendChild(titleWrap);

    if (showActions) {
      const actions = makeEl('div', 'lk-chart-actions');
      pinBtn = makeEl('button', 'lk-chart-btn', '📌 锁定参考线');
      pinBtn.type = 'button';
      pinBtn.addEventListener('click', () => {
        if (ghostSeries) clearGhost();
        else pinGhost();
      });
      const clearBtn = makeEl('button', 'lk-chart-btn', '清空');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', clear);
      actions.appendChild(pinBtn);
      actions.appendChild(clearBtn);
      head.appendChild(actions);
    }
    rootEl.appendChild(head);

    legendEl = makeEl('div', 'lk-chart-legend');
    rootEl.appendChild(legendEl);

    canvasWrap = makeEl('div', 'lk-chart-canvas-wrap');
    canvas = makeEl('canvas', 'lk-chart-canvas');
    canvas.height = height;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `${title} 实时数据图`);
    canvasWrap.appendChild(canvas);

    tooltipEl = makeEl('div', 'lk-chart-tooltip');
    tooltipEl.hidden = true;
    canvasWrap.appendChild(tooltipEl);
    rootEl.appendChild(canvasWrap);

    const handlePointer = (e) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const plotLeft = 46;
      const plotRight = 14;
      const plotW = Math.max(40, rect.width - plotLeft - plotRight);
      const localX = e.clientX - rect.left - plotLeft;
      if (localX < -8 || localX > plotW + 8) {
        hoverNormX = null;
      } else {
        hoverNormX = clamp(localX / plotW, 0, 1);
      }
      render();
    };
    canvas.addEventListener('pointermove', handlePointer);
    canvas.addEventListener('pointerdown', handlePointer);
    canvas.addEventListener('pointerleave', () => {
      hoverNormX = null;
      render();
    });

    container.appendChild(rootEl);
    updateLegend();
    updatePinButton();
    render();

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => render());
      resizeObserver.observe(canvasWrap);
    }
  }

  return {
    pushPoint,
    setSeriesData,
    pinGhost,
    clearGhost,
    clear,
    render,
    setBounds(nextX, nextY) {
      fixedX = nextX || null;
      fixedY = nextY || null;
      render();
    },
    getSeriesData(seriesId) {
      const s = seriesMap.get(String(seriesId));
      return s ? s.points.map((p) => ({ ...p })) : [];
    },
    element: rootEl,
    destroy() {
      resizeObserver?.disconnect();
      rootEl?.remove();
    },
  };
}

/* ==========================================================================
   4. createDataNotebook(container, options)
   ========================================================================== */

export function createDataNotebook(container, options = {}) {
  const title = options.title || '实验数据记录本';
  const labTitle = options.labTitle || (typeof document !== 'undefined' ? document.title : '科学实验');
  const maxRows = Number.isFinite(options.maxRows) && options.maxRows >= 1 ? Math.floor(options.maxRows) : 30;
  let columns = Array.isArray(options.columns) ? [...options.columns] : [];
  let rows = [];
  let pinnedIndex = -1;

  let rootEl = null;
  let countEl = null;
  let theadEl = null;
  let tbodyEl = null;
  let emptyEl = null;
  let modalBackdrop = null;
  let escHandler = null;

  function renderTable() {
    if (!rootEl) return;
    if (countEl) countEl.textContent = `${rows.length} 条`;
    if (theadEl) {
      theadEl.innerHTML = '';
      const tr = makeEl('tr');
      tr.appendChild(makeEl('th', '', '#'));
      columns.forEach((col) => {
        const label = col.unit ? `${col.label} (${col.unit})` : col.label;
        tr.appendChild(makeEl('th', '', label));
      });
      tr.appendChild(makeEl('th', '', '对比 A'));
      theadEl.appendChild(tr);
    }
    if (tbodyEl) {
      tbodyEl.innerHTML = '';
      rows.forEach((row, idx) => {
        const tr = makeEl('tr', idx === pinnedIndex ? 'lk-row-pinned' : '');
        tr.appendChild(makeEl('td', '', idx === pinnedIndex ? `${idx + 1} · A` : String(idx + 1)));
        columns.forEach((col) => {
          const val = row[col.key];
          tr.appendChild(makeEl('td', '', val === null || val === undefined || val === '' ? '—' : String(val)));
        });
        const pinTd = makeEl('td');
        const pinBtn = makeEl('button', idx === pinnedIndex ? 'lk-pin-btn active' : 'lk-pin-btn', idx === pinnedIndex ? 'A组' : '📌');
        pinBtn.type = 'button';
        pinBtn.setAttribute('aria-label', `将第 ${idx + 1} 组设为对比组 A`);
        pinBtn.setAttribute('aria-pressed', String(idx === pinnedIndex));
        pinBtn.addEventListener('click', () => {
          pinnedIndex = pinnedIndex === idx ? -1 : idx;
          renderTable();
        });
        pinTd.appendChild(pinBtn);
        tr.appendChild(pinTd);
        tbodyEl.appendChild(tr);
      });
    }
    if (emptyEl) {
      emptyEl.hidden = rows.length > 0;
    }
  }

  function addRow(row) {
    if (!row || typeof row !== 'object') return rows.length;
    rows.push({ ...row });
    if (rows.length > maxRows) {
      rows.shift();
      if (pinnedIndex === 0) pinnedIndex = -1;
      else if (pinnedIndex > 0) pinnedIndex -= 1;
    }
    renderTable();
    return rows.length;
  }

  function getRows() {
    return rows.map((row, idx) => ({ ...row, _pinned: idx === pinnedIndex }));
  }

  function clear() {
    rows = [];
    pinnedIndex = -1;
    renderTable();
    options.onClear?.();
  }

  function closeReport() {
    if (escHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', escHandler);
      escHandler = null;
    }
    modalBackdrop?.remove();
    modalBackdrop = null;
  }

  function openReport() {
    if (!hasDom() || !document.body) return '';
    closeReport();
    const exportedRows = getRows();
    const summaryText = typeof options.summaryBuilder === 'function'
      ? String(options.summaryBuilder(exportedRows) || '')
      : (exportedRows.length > 0
        ? `共采集 ${exportedRows.length} 组有效实验数据，可对比各组参数变化规律。`
        : '暂未采集实验数据，请先记录至少 1 组数据后再生成总结。');
    const reportText = formatLabReportText(labTitle, columns, exportedRows, summaryText);

    modalBackdrop = makeEl('div', 'lk-modal-backdrop');
    modalBackdrop.addEventListener('click', (e) => {
      if (e.target === modalBackdrop) closeReport();
    });

    const modal = makeEl('div', 'lk-report-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '小小科学家实验报告卡');

    const head = makeEl('div', 'lk-report-head');
    head.appendChild(makeEl('h3', 'lk-report-title', `📋 小小科学家实验报告卡 · ${labTitle}`));
    const closeTopBtn = makeEl('button', 'lk-nb-btn', '✕ 关闭');
    closeTopBtn.type = 'button';
    closeTopBtn.addEventListener('click', closeReport);
    head.appendChild(closeTopBtn);
    modal.appendChild(head);

    modal.appendChild(makeEl('div', 'lk-report-summary', summaryText));
    modal.appendChild(makeEl('pre', 'lk-report-pre', reportText));

    const actions = makeEl('div', 'lk-report-actions');
    const copyBtn = makeEl('button', 'lk-nb-btn primary', '📋 复制报告');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', async () => {
      let copied = false;
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(reportText);
          copied = true;
        }
      } catch {
        copied = false;
      }
      if (!copied) {
        const ta = makeEl('textarea');
        ta.value = reportText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          copied = document.execCommand('copy');
        } catch {
          copied = false;
        }
        ta.remove();
      }
      copyBtn.textContent = copied ? '✅ 已复制到剪贴板' : '⚠️ 请手动选择复制';
    });

    const printBtn = makeEl('button', 'lk-nb-btn', '🖨️ 打印报告');
    printBtn.type = 'button';
    printBtn.addEventListener('click', () => {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    });

    actions.appendChild(copyBtn);
    actions.appendChild(printBtn);
    modal.appendChild(actions);

    modalBackdrop.appendChild(modal);
    document.body.appendChild(modalBackdrop);

    escHandler = (e) => {
      if (e.key === 'Escape') closeReport();
    };
    window.addEventListener('keydown', escHandler);
    closeTopBtn.focus();
    return reportText;
  }

  if (hasDom() && container) {
    rootEl = makeEl('div', 'lk-notebook');

    const head = makeEl('div', 'lk-nb-head');
    const titleBox = makeEl('div', 'lk-nb-title');
    titleBox.appendChild(makeEl('span', '', title));
    countEl = makeEl('span', 'lk-nb-count', '0 条');
    titleBox.appendChild(countEl);
    head.appendChild(titleBox);
    rootEl.appendChild(head);

    const toolbar = makeEl('div', 'lk-nb-toolbar');
    if (typeof options.onRecord === 'function') {
      const recordBtn = makeEl('button', 'lk-nb-btn primary', '＋ 记录本次数据');
      recordBtn.type = 'button';
      recordBtn.addEventListener('click', () => {
        const sample = options.onRecord();
        if (sample && typeof sample === 'object') addRow(sample);
      });
      toolbar.appendChild(recordBtn);
    }
    const reportBtn = makeEl('button', 'lk-nb-btn', '📋 生成实验报告');
    reportBtn.type = 'button';
    reportBtn.addEventListener('click', openReport);
    toolbar.appendChild(reportBtn);

    const clearBtn = makeEl('button', 'lk-nb-btn', '清空');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', clear);
    toolbar.appendChild(clearBtn);
    rootEl.appendChild(toolbar);

    const wrap = makeEl('div', 'lk-table-wrap');
    const table = makeEl('table', 'lk-table');
    theadEl = makeEl('thead');
    tbodyEl = makeEl('tbody');
    table.appendChild(theadEl);
    table.appendChild(tbodyEl);
    wrap.appendChild(table);
    emptyEl = makeEl(
      'div',
      'lk-nb-empty',
      typeof options.onRecord === 'function'
        ? '点击「＋ 记录本次数据」保存每次实验的测量读数，可点击 📌 设为对比组 A。'
        : '尚无实验记录，完成测量后将自动写入此表，可点击 📌 设为对比组 A。',
    );
    wrap.appendChild(emptyEl);
    rootEl.appendChild(wrap);

    container.appendChild(rootEl);
    renderTable();
  }

  return {
    addRow,
    getRows,
    clear,
    openReport,
    closeReport,
    setColumns(nextCols) {
      columns = Array.isArray(nextCols) ? [...nextCols] : [];
      renderTable();
    },
    setPinnedIndex(idx) {
      pinnedIndex = Number.isInteger(idx) && idx >= 0 && idx < rows.length ? idx : -1;
      renderTable();
    },
    getPinnedRow: () => (pinnedIndex >= 0 && pinnedIndex < rows.length ? { ...rows[pinnedIndex] } : null),
    element: rootEl,
    destroy() {
      closeReport();
      rootEl?.remove();
    },
  };
}

/* ==========================================================================
   5. createPredictGate(container, options) — Non-Blocking POE Hypothesis Bar
   ========================================================================== */

export function createPredictGate(container, options = {}) {
  let current = {
    prompt: options.prompt || '动手前先预测一下会发生什么现象？',
    options: Array.isArray(options.options) ? [...options.options] : [],
    correctId: options.correctId ?? null,
    explain: options.explain || '',
  };
  let lockedId = null;
  let revealed = null; // { actualId, actualExplain }

  let rootEl = null;
  let statusEl = null;
  let promptEl = null;
  let chipsEl = null;
  let lockedRowEl = null;
  let resultEl = null;

  function findLabel(id) {
    return current.options.find((o) => o.id === id)?.label || String(id ?? '');
  }

  function render() {
    if (!rootEl) return;
    promptEl.textContent = current.prompt;
    chipsEl.innerHTML = '';

    current.options.forEach((opt) => {
      const btn = makeEl('button', 'lk-predict-chip', opt.label);
      btn.type = 'button';
      const isLocked = lockedId === opt.id;
      const isActual = revealed && revealed.actualId === opt.id;
      btn.classList.toggle('locked', isLocked);
      btn.classList.toggle('actual', Boolean(isActual));
      btn.setAttribute('aria-pressed', String(isLocked));
      btn.addEventListener('click', () => {
        if (revealed) return;
        lockedId = opt.id;
        render();
        options.onLock?.(opt.id);
      });
      chipsEl.appendChild(btn);
    });

    if (revealed) {
      statusEl.textContent = '猜想 vs 实测';
      lockedRowEl.hidden = true;
      resultEl.hidden = false;
      resultEl.className = 'lk-predict-result';
      const actualLabel = findLabel(revealed.actualId);
      const explainText = revealed.actualExplain || current.explain;
      const suffix = explainText ? ` ${explainText}` : '';
      if (lockedId === null) {
        resultEl.classList.add('observe');
        resultEl.textContent = `🔎 实测结果：「${actualLabel}」。${suffix}`.trim();
      } else if (lockedId === revealed.actualId) {
        resultEl.classList.add('match');
        resultEl.textContent = `🎯 猜想与实测一致！你预测的「${actualLabel}」得到实验验证。${suffix}`.trim();
      } else {
        resultEl.classList.add('mismatch');
        resultEl.textContent = `🔬 实测带来新发现！你先猜想「${findLabel(lockedId)}」，实际测得「${actualLabel}」。${suffix}`.trim();
      }
    } else if (lockedId !== null) {
      statusEl.textContent = '已锁定猜想 · 快去实验验证';
      resultEl.hidden = true;
      lockedRowEl.hidden = false;
      lockedRowEl.innerHTML = '';
      lockedRowEl.appendChild(makeEl('span', '', `🔒 我的猜想：${findLabel(lockedId)}`));
      const resetChoiceBtn = makeEl('button', 'lk-predict-reselect', '重选');
      resetChoiceBtn.type = 'button';
      resetChoiceBtn.addEventListener('click', () => {
        lockedId = null;
        render();
      });
      lockedRowEl.appendChild(resetChoiceBtn);
    } else {
      statusEl.textContent = '可选 · 直接动手做实验也行';
      lockedRowEl.hidden = true;
      resultEl.hidden = true;
    }
  }

  function setQuestion(q = {}) {
    current = {
      prompt: q.prompt || '动手前先预测一下会发生什么现象？',
      options: Array.isArray(q.options) ? [...q.options] : [],
      correctId: q.correctId ?? null,
      explain: q.explain || '',
    };
    lockedId = null;
    revealed = null;
    render();
  }

  function reveal(actualId, actualExplain) {
    const resolvedId = actualId !== undefined && actualId !== null ? actualId : current.correctId;
    if (resolvedId === null || resolvedId === undefined) return;
    revealed = {
      actualId: resolvedId,
      actualExplain: actualExplain || current.explain || '',
    };
    render();
  }

  function reset() {
    lockedId = null;
    revealed = null;
    render();
  }

  if (hasDom() && container) {
    rootEl = makeEl('section', 'lk-predict');
    rootEl.setAttribute('aria-label', '先猜一猜 POE 猜想条');

    const head = makeEl('div', 'lk-predict-head');
    head.appendChild(makeEl('span', 'lk-predict-tag', '💡 先猜一猜'));
    statusEl = makeEl('span', 'lk-predict-status', '');
    head.appendChild(statusEl);
    rootEl.appendChild(head);

    promptEl = makeEl('div', 'lk-predict-prompt');
    rootEl.appendChild(promptEl);

    chipsEl = makeEl('div', 'lk-predict-chips');
    rootEl.appendChild(chipsEl);

    lockedRowEl = makeEl('div', 'lk-predict-locked-row');
    lockedRowEl.hidden = true;
    rootEl.appendChild(lockedRowEl);

    resultEl = makeEl('div', 'lk-predict-result');
    resultEl.setAttribute('aria-live', 'polite');
    resultEl.hidden = true;
    rootEl.appendChild(resultEl);

    container.appendChild(rootEl);
    render();
  }

  return {
    setQuestion,
    reveal,
    reset,
    getLockedId: () => lockedId,
    element: rootEl,
    destroy() {
      rootEl?.remove();
    },
  };
}

/* ==========================================================================
   6. createCanvasProbe(canvas, options) — Draggable Precision Instrument Probe
   ========================================================================== */

function buildProbeSvg(style) {
  switch (style) {
    case 'thermometer':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14" fill="rgba(7,13,24,0.68)" stroke="#f97316" stroke-width="2"/>'
        + '<rect x="15.5" y="7" width="5" height="14" rx="2.5" fill="#fed7aa" stroke="#ea580c" stroke-width="1.4"/>'
        + '<circle cx="18" cy="24" r="4.5" fill="#ef4444" stroke="#ffffff" stroke-width="1.3"/>'
        + '</svg>';
    case 'multimeter':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14" fill="rgba(7,13,24,0.72)" stroke="#fbbf24" stroke-width="2"/>'
        + '<path d="M20 7L12 19h6l-2 10 8-12h-6z" fill="#fbbf24"/>'
        + '</svg>';
    case 'ph':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14" fill="rgba(7,13,24,0.68)" stroke="#a855f7" stroke-width="2"/>'
        + '<rect x="15" y="7" width="6" height="16" rx="2" fill="#e9d5ff" stroke="#9333ea" stroke-width="1.4"/>'
        + '<circle cx="18" cy="25" r="3.4" fill="#38bdf8" stroke="#ffffff" stroke-width="1.2"/>'
        + '</svg>';
    case 'gauss':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14" fill="rgba(7,13,24,0.72)" stroke="#38bdf8" stroke-width="2"/>'
        + '<path d="M11 18a7 7 0 0 1 14 0" fill="none" stroke="#ef4444" stroke-width="2.4"/>'
        + '<path d="M25 18a7 7 0 0 1-14 0" fill="none" stroke="#38bdf8" stroke-width="2.4"/>'
        + '<circle cx="18" cy="18" r="2.6" fill="#ffffff"/>'
        + '</svg>';
    case 'protractor':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<path d="M5 24 A13 13 0 0 1 31 24 Z" fill="rgba(7,13,24,0.72)" stroke="#34d399" stroke-width="2"/>'
        + '<line x1="18" y1="24" x2="18" y2="11" stroke="#34d399" stroke-width="1.4"/>'
        + '<circle cx="18" cy="24" r="2.5" fill="#fbbf24"/>'
        + '</svg>';
    case 'tds':
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="14" fill="rgba(7,13,24,0.7)" stroke="#22d3ee" stroke-width="2"/>'
        + '<path d="M18 8 C13 15 11 19 11 22 a7 7 0 0 0 14 0 c0-3-2-7-7-14z" fill="#22d3ee" opacity="0.88"/>'
        + '</svg>';
    default:
      return '<svg class="lk-probe-reticle" viewBox="0 0 36 36" aria-hidden="true">'
        + '<circle cx="18" cy="18" r="13" fill="rgba(7,13,24,0.52)" stroke="#38bdf8" stroke-width="2"/>'
        + '<line x1="18" y1="3" x2="18" y2="12" stroke="#38bdf8" stroke-width="1.8"/>'
        + '<line x1="18" y1="24" x2="18" y2="33" stroke="#38bdf8" stroke-width="1.8"/>'
        + '<line x1="3" y1="18" x2="12" y2="18" stroke="#38bdf8" stroke-width="1.8"/>'
        + '<line x1="24" y1="18" x2="33" y2="18" stroke="#38bdf8" stroke-width="1.8"/>'
        + '<circle cx="18" cy="18" r="2.6" fill="#fbbf24"/>'
        + '</svg>';
  }
}

export function createCanvasProbe(canvas, options = {}) {
  const label = options.label || '测量探针';
  const unit = options.unit || '';
  const style = options.style || 'crosshair';
  const icon = options.icon || PROBE_ICONS[style] || '🎯';

  let enabled = Boolean(options.enabled);
  let nx = clamp(Number(options.defaultPos?.nx ?? 0.5), 0.04, 0.96);
  let ny = clamp(Number(options.defaultPos?.ny ?? 0.5), 0.04, 0.96);

  let layerEl = null;
  let handleEl = null;
  let hudEl = null;
  let valEl = null;
  let subEl = null;
  let activePointerId = null;

  function syncPosition() {
    if (!handleEl) return;
    handleEl.style.left = `${(nx * 100).toFixed(2)}%`;
    handleEl.style.top = `${(ny * 100).toFixed(2)}%`;
    handleEl.classList.toggle('flip-x', nx > 0.62);
    handleEl.classList.toggle('flip-y', ny < 0.22);
    handleEl.classList.toggle('flip-y-bottom', ny > 0.78);
  }

  function refresh() {
    if (!canvas) return null;
    const px = nx * (canvas.width || 640);
    const py = ny * (canvas.height || 380);
    const sample = typeof options.onSample === 'function'
      ? options.onSample(nx, ny, px, py)
      : null;

    if (hudEl && valEl && subEl) {
      const valueText = sample?.valueText !== undefined
        ? String(sample.valueText)
        : (unit ? `-- ${unit}` : '--');
      valEl.textContent = valueText;
      if (sample?.subText) {
        subEl.hidden = false;
        subEl.textContent = String(sample.subText);
      } else {
        subEl.hidden = true;
        subEl.textContent = '';
      }
      if (sample?.accent) {
        hudEl.style.setProperty('--lk-probe-accent', String(sample.accent));
      } else {
        hudEl.style.removeProperty('--lk-probe-accent');
      }
    }
    return sample;
  }

  function setNormPos(nextNx, nextNy) {
    if (Number.isFinite(Number(nextNx))) nx = clamp(Number(nextNx), 0.04, 0.96);
    if (Number.isFinite(Number(nextNy))) ny = clamp(Number(nextNy), 0.04, 0.96);
    syncPosition();
    refresh();
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (layerEl) layerEl.hidden = !enabled;
    if (enabled) {
      syncPosition();
      refresh();
    }
  }

  if (hasDom() && canvas?.parentElement) {
    const parent = canvas.parentElement;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      if (window.getComputedStyle(parent).position === 'static') {
        parent.style.position = 'relative';
      }
    } else if (!parent.style.position) {
      parent.style.position = 'relative';
    }

    layerEl = makeEl('div', 'lk-probe-layer');
    layerEl.hidden = !enabled;

    handleEl = makeEl('button', 'lk-probe-handle');
    handleEl.type = 'button';
    handleEl.setAttribute('aria-label', `${label}（可拖动或用方向键移动）`);
    handleEl.innerHTML = buildProbeSvg(style);

    hudEl = makeEl('div', 'lk-probe-hud');
    hudEl.appendChild(makeEl('div', 'lk-probe-label', `${icon} ${label}`));
    valEl = makeEl('div', 'lk-probe-val', unit ? `-- ${unit}` : '--');
    hudEl.appendChild(valEl);
    subEl = makeEl('div', 'lk-probe-sub');
    subEl.hidden = true;
    hudEl.appendChild(subEl);
    handleEl.appendChild(hudEl);
    layerEl.appendChild(handleEl);

    const updateFromClient = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      setNormPos((clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height);
    };

    handleEl.addEventListener('pointerdown', (e) => {
      if (!enabled) return;
      e.preventDefault();
      e.stopPropagation();
      activePointerId = e.pointerId;
      handleEl.classList.add('dragging');
      handleEl.setPointerCapture?.(e.pointerId);
      updateFromClient(e.clientX, e.clientY);
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (activePointerId !== e.pointerId) return;
      e.preventDefault();
      updateFromClient(e.clientX, e.clientY);
    });

    const endDrag = (e) => {
      if (activePointerId !== e.pointerId) return;
      activePointerId = null;
      handleEl.classList.remove('dragging');
      handleEl.releasePointerCapture?.(e.pointerId);
    };
    handleEl.addEventListener('pointerup', endDrag);
    handleEl.addEventListener('pointercancel', endDrag);

    handleEl.addEventListener('keydown', (e) => {
      if (!enabled) return;
      const step = e.shiftKey ? 0.01 : 0.03;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setNormPos(nx - step, ny); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setNormPos(nx + step, ny); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setNormPos(nx, ny - step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setNormPos(nx, ny + step); }
    });

    parent.appendChild(layerEl);
    syncPosition();
    if (enabled) refresh();
  }

  return {
    setEnabled,
    isEnabled: () => enabled,
    setNormPos,
    getNormPos: () => ({ nx, ny }),
    refresh,
    element: layerEl,
    destroy() {
      layerEl?.remove();
    },
  };
}
