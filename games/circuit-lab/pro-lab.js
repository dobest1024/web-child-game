// 小小电路工坊 (circuit-lab) - Pro 虚拟电学实验室增强模块（仅在浏览器加载，不影响 Node VM 生命周期测试）
import {
  BOARD_METRICS,
  parseNodeId,
  computeEquivalentResistance,
  computeOhmCurvePoints,
  sampleCircuitAtPoint,
  analyzeBulbTopology,
} from './engine.js';
import { CLASSIC_CIRCUITS, PREDICT_PROMPTS } from './levels.js';

const CANVAS_W = 640;
const CANVAS_H = 400;

let mounted = false;

function formatBulbStatus(res) {
  if (res.shortCircuit) return '短路断电';
  if (res.fuseTripped) return '保险丝熔断';
  if (res.poweredBulbCount === 0) return '0 盏（未亮）';
  const level = res.maxBrightness >= 1.35 ? '超亮' : res.maxBrightness >= 0.72 ? '明亮' : '微暗';
  return `${res.poweredBulbCount} 盏${level}(${res.maxBrightness.toFixed(2)}x)`;
}

function getPromptForState(game) {
  if (!game.isSandbox) {
    const levelId = game.currentSpec?.id;
    return PREDICT_PROMPTS[levelId] || PREDICT_PROMPTS.sandbox;
  }
  if (game.activePresetId && PREDICT_PROMPTS[game.activePresetId]) {
    return PREDICT_PROMPTS[game.activePresetId];
  }
  return PREDICT_PROMPTS.sandbox;
}

function initProCircuitLab() {
  if (mounted) return;
  const LabKit = typeof window !== 'undefined' ? window.LabKit : null;
  const game = typeof window !== 'undefined' ? window.__circuitLabGame : null;
  if (!LabKit || !game) return;
  mounted = true;

  const $ = (id) => document.getElementById(id);
  const canvas = $('breadboard-canvas');
  const timebarMount = $('lk-timebar-mount');
  const predictMount = $('lk-predict-mount');
  const chartMount = $('lk-vi-chart-mount');
  const notebookMount = $('lk-notebook-mount');
  const galleryMount = $('classic-gallery-mount');
  const ohmFormulaEl = $('ohm-live-formula');
  const plotBtn = $('btn-plot-point');

  let recordedViPoints = [];
  let initialRheoVal = null;
  let initialSpdtKey = '';

  // 1. Dark Electronics Workbench + 3-Tab Right-Rail Dock
  const workbench = LabKit.initLabWorkbench({
    theme: 'dark',
    labCode: 'PHY-01',
    discipline: '电学与电路',
    mountRoot: 'lk-rail-tabs-mount',
    tabs: {
      defaultTab: 'control',
      labels: {
        control: '🎛️ 电路操控',
        data: '📊 伏安曲线与记录',
        guide: '📖 原理与经典电路',
      },
      controlEl: 'pane-control',
      dataEl: 'pane-data',
      guideEl: 'pane-guide',
      onTabChange: (tabId) => {
        if (tabId === 'data') {
          requestAnimationFrame(() => viChart?.render());
        }
      },
    },
  });

  // 2. Draggable Digital Multimeter Probe (CanvasProbe)
  const probe = LabKit.createCanvasProbe(canvas, {
    label: '数字万用表',
    unit: 'V / A',
    style: 'multimeter',
    enabled: false,
    defaultPos: { nx: 0.56, ny: 0.44 },
    onSample: (nx, ny) => {
      const bx = nx * CANVAS_W;
      const by = ny * CANVAS_H;
      const sample = sampleCircuitAtPoint(game.lab, game.solvedCircuit, bx, by);

      if (sample.kind === 'node') {
        const sub = sample.powerCut
          ? `${sample.name} · 保险丝已断电`
          : `${sample.name} · 支路 I=${sample.amps.toFixed(2)}A${sample.connectedCount === 0 ? ' (悬空)' : ''}`;
        return {
          valueText: `电位 V = ${sample.voltage.toFixed(2)} V`,
          subText: sub,
          accent: sample.shorted ? '#f87171' : (sample.voltage > 0.05 ? '#38bdf8' : '#94a3b8'),
        };
      }

      if (sample.kind === 'component') {
        if (sample.shorted) {
          return {
            valueText: `过流 ${sample.faultAmps.toFixed(1)} A!`,
            subText: `${sample.name} · 短路保护熔断`,
            accent: '#f87171',
          };
        }
        const rStr = Number.isFinite(sample.resistance) ? `${sample.resistance.toFixed(1)}Ω` : '∞Ω';
        const stateTag = sample.type === 'switch'
          ? (sample.closed ? '闭合' : '断开')
          : sample.type === 'spdt'
            ? (sample.throwIndex === 0 ? '上路' : '下路')
            : '';
        const namePart = stateTag ? `${sample.name}(${stateTag})` : sample.name;
        return {
          valueText: `U ${sample.voltage.toFixed(2)}V · I ${sample.amps.toFixed(2)}A`,
          subText: `${namePart} · R=${rStr} · P=${sample.power.toFixed(2)}W`,
          accent: sample.type === 'battery' ? '#34d399' : sample.energized ? '#fbbf24' : '#94a3b8',
        };
      }

      return {
        valueText: `U总 ${sample.voltage.toFixed(2)}V · I总 ${sample.amps.toFixed(2)}A`,
        subText: `R等效 ${sample.resistanceLabel} · 拖动至元件或接线柱`,
        accent: sample.shorted ? '#f87171' : '#38bdf8',
      };
    },
  });

  // 3. Live V–I Ohm's Law Chart (LiveChart)
  const viChart = LabKit.createLiveChart(chartMount, {
    title: '欧姆定律伏安特性曲线 (V–I)',
    xLabel: '电源电压 U',
    yLabel: '电路电流 I',
    xUnit: 'V',
    yUnit: 'A',
    type: 'line',
    height: 196,
    xRange: [0, 4.8],
    yRange: [0, 0.52],
    series: [
      { id: 'ohmRef', label: '欧姆斜率 I=U/R', color: '#fbbf24', dashed: true },
      { id: 'measured', label: '实测 (U, I)', color: '#38bdf8', dashed: false },
    ],
    onClear: () => {
      recordedViPoints = [];
      syncViChart();
    },
  });

  function syncViChart() {
    const res = game.solvedCircuit;
    const eq = computeEquivalentResistance(res);
    const uLive = Number((res.sourceVoltage ?? 0).toFixed(2));
    const iLive = Number((res.totalCurrent ?? 0).toFixed(3));

    if (ohmFormulaEl) {
      if (res.shortCircuit) {
        ohmFormulaEl.textContent = `⚠️ 短路过流 ${res.faultCurrent.toFixed(1)} A · 保险丝已断电`;
      } else if (res.fuseTripped) {
        ohmFormulaEl.textContent = '🛡️ 保险丝熔断 · 请先复位后测量';
      } else if (Number.isFinite(eq.rEq) && eq.rEq > 0) {
        ohmFormulaEl.textContent = `I = U / R = ${res.sourceVoltage.toFixed(2)}V / ${eq.rEq.toFixed(1)}Ω = ${res.totalCurrent.toFixed(2)}A`;
      } else {
        ohmFormulaEl.textContent = `I = ${res.sourceVoltage.toFixed(2)}V / ∞ Ω = 0.00 A（等待闭合）`;
      }
    }

    // 动态适配 Y 轴上限（防止 3V 并联或多灯大电流出界）
    const maxRecordedI = recordedViPoints.reduce((m, p) => Math.max(m, p.y), 0);
    const maxOhmI = Number.isFinite(eq.rEq) && eq.rEq > 0 ? Math.min(1.2, 4.5 / eq.rEq) : 0;
    const peakI = Math.max(0.45, iLive * 1.25, maxRecordedI * 1.25, maxOhmI * 1.05);
    const yCeiling = peakI <= 0.52 ? 0.52 : Number((Math.ceil(peakI * 5) / 5).toFixed(2));
    viChart.setBounds([0, 4.8], [0, yCeiling]);

    // 理论欧姆参考斜率虚线
    if (!res.powerCut && Number.isFinite(eq.rEq) && eq.rEq > 0) {
      viChart.setSeriesData('ohmRef', computeOhmCurvePoints(eq.rEq, 4.5, 9));
    } else {
      viChart.setSeriesData('ohmRef', [{ x: 0, y: 0 }, { x: 4.5, y: 0 }]);
    }

    // 实测 (U, I) 曲线（原点 + 已记录点 + 实时工作点）
    const combined = [{ x: 0, y: 0 }, ...recordedViPoints];
    if (!res.powerCut && uLive >= 0) {
      combined.push({ x: uLive, y: iLive });
    }
    combined.sort((a, b) => a.x - b.x || a.y - b.y);
    viChart.setSeriesData('measured', combined);
  }

  // 4. Data Notebook + Lab Report Card
  function buildCurrentSampleRow() {
    const res = game.solvedCircuit;
    const eq = computeEquivalentResistance(res);
    const uVal = Number((res.sourceVoltage ?? 0).toFixed(2));
    const iVal = Number((res.totalCurrent ?? 0).toFixed(3));
    if (!res.powerCut && uVal > 0) {
      recordedViPoints.push({ x: uVal, y: iVal });
      if (recordedViPoints.length > 24) recordedViPoints.shift();
      syncViChart();
    }
    const topo = analyzeBulbTopology(game.lab, res);
    const topoTag = topo === 'series' ? '(串)' : topo === 'parallel' ? '(并)' : '';
    return {
      scene: `${game.getSceneLabel()}${topoTag}`,
      voltage: res.sourceVoltage.toFixed(2),
      current: res.shortCircuit ? `${res.faultCurrent.toFixed(1)}!` : res.totalCurrent.toFixed(2),
      resistance: Number.isFinite(eq.rEq) ? eq.rEq.toFixed(1) : '∞',
      bulbs: formatBulbStatus(res),
    };
  }

  const notebook = LabKit.createDataNotebook(notebookMount, {
    title: '电学实验数据记录本',
    labTitle: '小小电路工坊 · 自由面包板电学实验台 (PHY-01)',
    columns: [
      { key: 'scene', label: '场景/模式' },
      { key: 'voltage', label: '电压', unit: 'V' },
      { key: 'current', label: '电流', unit: 'A' },
      { key: 'resistance', label: '等效电阻', unit: 'Ω' },
      { key: 'bulbs', label: '灯泡状态' },
    ],
    onRecord: () => {
      const row = buildCurrentSampleRow();
      const nextCount = notebook.getRows().length + 1;
      workbench.setDataBadge(nextCount);
      return row;
    },
    onClear: () => {
      workbench.setDataBadge(0);
    },
    summaryBuilder: (rows) => {
      if (!rows.length) {
        return '暂未记录电学数据，请点击「＋ 记录本次数据」采集不同电压、串并联或变阻器阻值下的读数。';
      }
      const currents = rows.map((r) => parseFloat(r.current)).filter((v) => Number.isFinite(v));
      const maxI = currents.length ? Math.max(...currents).toFixed(2) : '0.00';
      const minI = currents.length ? Math.min(...currents).toFixed(2) : '0.00';
      const pinned = rows.find((r) => r._pinned);
      const pinNote = pinned
        ? `对比基准 A 组为「${pinned.scene}」（U=${pinned.voltage}V, I=${pinned.current}A, R=${pinned.resistance}Ω）。`
        : '提示：可勾选任意一组设为对比组 A 进行对照分析。';
      return `共采集 ${rows.length} 组电路实测数据，测得电流范围 ${minI} A ~ ${maxI} A。由欧姆定律 I = U / R 可知：增大串联电压或减小等效电阻（如并联支路、调小滑阻），回路电流增大、灯泡更亮。${pinNote}`;
    },
  });

  plotBtn?.addEventListener('click', () => {
    const row = buildCurrentSampleRow();
    const count = notebook.addRow(row);
    workbench.setDataBadge(count);
  });

  // 5. TimeController (Pause / Speed / Step / Snapshot / Multimeter Toggle)
  const timeCtrl = LabKit.createTimeController(timebarMount, {
    speeds: [0.25, 0.5, 1, 2],
    defaultSpeed: 1,
    stepDt: 0.08,
    allowSnapshot: true,
    snapshotLabel: '定格对照',
    allowProbeToggle: true,
    probeLabel: '数字万用表',
    keyboardShortcuts: true,
    spaceKey: false,
    onChange: (st) => {
      game.setSimPaused(st.paused);
      game.setSimSpeed(st.speed);
    },
    onStep: (dt) => {
      game.stepSimulation(dt);
    },
    onSnapshot: (active) => {
      if (active) {
        const res = game.solvedCircuit;
        const eq = computeEquivalentResistance(res);
        game.setSnapshot({
          label: game.getSceneLabel(),
          sourceVoltage: res.sourceVoltage,
          totalCurrent: res.totalCurrent,
          rEq: eq.rEq,
          rLabel: eq.label,
          poweredBulbCount: res.poweredBulbCount,
          maxBrightness: res.maxBrightness,
        });
        viChart.pinGhost('ohmRef', `定格参考 (${eq.label})`);
      } else {
        game.setSnapshot(null);
        viChart.clearGhost();
      }
    },
    onProbeToggle: (active) => {
      if (active) {
        // 首次开启探针时智能吸附到当前电路的核心元件（优先已点亮灯泡，其次变阻器/电池），立即呈现真实电学读数
        const target = game.lab.components.find((c) => c.type === 'bulb' && game.solvedCircuit.branches[c.id]?.lit)
          || game.lab.components.find((c) => c.type === 'bulb' || c.type === 'rheostat' || c.type === 'battery');
        if (target) {
          const pa = parseNodeId(target.a);
          const pb = parseNodeId(target.b);
          if (pa && pb) {
            const mx = BOARD_METRICS.originX + ((pa.col + pb.col) * 0.5) * BOARD_METRICS.stepX;
            const my = BOARD_METRICS.originY + ((pa.row + pb.row) * 0.5) * BOARD_METRICS.stepY;
            probe.setNormPos(mx / CANVAS_W, my / CANVAS_H);
          }
        }
      }
      probe.setEnabled(active);
    },
  });

  // 6. PredictGate (POE Non-Blocking Hypothesis Bar)
  const predictGate = LabKit.createPredictGate(predictMount, getPromptForState(game));

  function syncPredictForCurrentLevel() {
    predictGate.setQuestion(getPromptForState(game));
    const rheo = game.getActiveRheostat();
    initialRheoVal = rheo ? Number(rheo.resistance ?? 5) : null;
    initialSpdtKey = game.lab.components
      .filter((c) => c.type === 'spdt')
      .map((c) => `${c.id}:${c.throwIndex === 1 ? 1 : 0}`)
      .join('|');
  }

  // 7. 经典电路图库 (Classic Circuit Gallery in Tab 3 + Sandbox Extra Quick-Loads)
  function renderClassicGallery() {
    if (!galleryMount) return;
    galleryMount.innerHTML = '';
    for (const preset of CLASSIC_CIRCUITS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `classic-card${game.isSandbox && game.activePresetId === preset.id ? ' active' : ''}`;
      card.dataset.classicId = preset.id;
      card.innerHTML = `
        <div class="classic-card-head">
          <span class="classic-card-title">${preset.label}</span>
          <span class="classic-card-badge">${preset.badge}</span>
        </div>
        <div class="classic-card-desc">${preset.summary}</div>
      `;
      card.addEventListener('click', () => {
        game.loadPresetState(preset);
        workbench.setTab('control');
        renderClassicGallery();
      });
      galleryMount.appendChild(card);
    }
  }

  // 在沙盒顶部预设条补充经典实验台快捷按钮（不修改 SANDBOX_MODE.presets 长度，保持单测契约）
  function injectSandboxExtraPresets() {
    if (!game.isSandbox) return;
    const strip = $('level-strip');
    if (!strip) return;
    const extraIds = ['dimmer_rheostat', 'staircase_spdt'];
    for (const id of extraIds) {
      if (strip.querySelector(`[data-extra-preset="${id}"]`)) continue;
      const preset = CLASSIC_CIRCUITS.find((p) => p.id === id);
      if (!preset) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sandbox-preset-btn';
      btn.dataset.extraPreset = id;
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        game.loadPresetState(preset);
        renderClassicGallery();
      });
      strip.appendChild(btn);
    }
  }

  // 8. 滑动变阻器快捷阻值档位按钮绑定
  const rheoPresetBtns = [...document.querySelectorAll('.rheo-preset-btn')];
  function syncRheoPresetButtons() {
    const rheo = game.getActiveRheostat();
    const cur = rheo ? Number(rheo.resistance ?? 5) : null;
    for (const btn of rheoPresetBtns) {
      const ohm = Number(btn.dataset.ohm);
      btn.classList.toggle('active', cur !== null && Math.abs(cur - ohm) < 0.01);
    }
  }
  for (const btn of rheoPresetBtns) {
    btn.addEventListener('click', () => {
      const rheo = game.getActiveRheostat();
      if (!rheo) return;
      const ohm = Number(btn.dataset.ohm);
      game.setRheostatResistance(rheo.id, ohm);
      syncRheoPresetButtons();
    });
  }

  // 9. 事件同步监听
  window.addEventListener('circuit-lab:state', () => {
    syncViChart();
    syncRheoPresetButtons();
    if (probe.isEnabled()) probe.refresh();

    // 调光台灯 / 楼梯双控场景下，动手操作后自动揭示 POE 猜想对比
    if (game.isSandbox && game.activePresetId === 'dimmer_rheostat' && initialRheoVal !== null) {
      const rheo = game.getActiveRheostat();
      if (rheo && Math.abs(Number(rheo.resistance) - initialRheoVal) >= 2) {
        predictGate.reveal();
      }
    } else if (game.isSandbox && game.activePresetId === 'staircase_spdt' && initialSpdtKey) {
      const curKey = game.lab.components
        .filter((c) => c.type === 'spdt')
        .map((c) => `${c.id}:${c.throwIndex === 1 ? 1 : 0}`)
        .join('|');
      if (curKey !== initialSpdtKey) {
        predictGate.reveal();
      }
    }
  });

  window.addEventListener('circuit-lab:level', () => {
    syncPredictForCurrentLevel();
    syncViChart();
    syncRheoPresetButtons();
    renderClassicGallery();
    injectSandboxExtraPresets();
    if (probe.isEnabled()) probe.refresh();
  });

  window.addEventListener('circuit-lab:verify', (e) => {
    if (e.detail?.passed) {
      predictGate.reveal();
    }
  });

  window.addEventListener('circuit-lab:reset', () => {
    predictGate.reset();
    syncViChart();
    syncRheoPresetButtons();
    injectSandboxExtraPresets();
    if (probe.isEnabled()) probe.refresh();
  });

  // 初次同步渲染
  syncPredictForCurrentLevel();
  syncViChart();
  syncRheoPresetButtons();
  renderClassicGallery();
  injectSandboxExtraPresets();
  void timeCtrl;
}

if (typeof window !== 'undefined') {
  window.addEventListener('labkit:ready', initProCircuitLab);
  window.addEventListener('circuit-lab:ready', initProCircuitLab);
  window.addEventListener('DOMContentLoaded', () => {
    initProCircuitLab();
    setTimeout(initProCircuitLab, 0);
  });
  initProCircuitLab();
}
