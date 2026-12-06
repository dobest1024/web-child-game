// 小小电路工坊 (circuit-lab) - 真实欧姆定律与基尔霍夫节点导纳电路物理引擎（纯 ES 模块，零 DOM 依赖）

export const GRID_COLS = 6;
export const GRID_ROWS = 4;

export const BATTERY_EMF = 1.5;      // 单节干电池电动势 1.5V
export const BATTERY_R_INT = 0.05;   // 电池等效小内阻 0.05Ω
export const WIRE_R = 0.05;          // 导线低电阻 0.05Ω
export const SWITCH_R = 0.05;        // 开关闭合接触电阻 0.05Ω
export const BULB_R = 10.0;          // 小灯泡电阻 10Ω
export const BUZZER_R = 12.0;        // 蜂鸣器等效电阻 12Ω
export const RHEOSTAT_MIN_R = 0.0;   // 滑动变阻器最小阻值 0Ω
export const RHEOSTAT_MAX_R = 20.0;  // 滑动变阻器最大阻值 20Ω
export const RHEOSTAT_DEFAULT_R = 5.0; // 滑动变阻器默认阻值 5Ω
export const RESISTOR_R = 10.0;      // 定值电阻默认阻值 10Ω

export const BOARD_METRICS = {
  originX: 80,
  originY: 98,
  stepX: 96,
  stepY: 82,
};

export const CURRENT_THRESHOLD = 0.01;     // 导线发光与粒子流动的最小真实电流 (A)
export const BULB_NOMINAL_CURRENT = 0.145; // 1 节电池 + 1 盏灯泡标准电流参考值 (A)
export const BUZZER_THRESHOLD = 0.04;      // 蜂鸣器发声最小工作电流 (A)
export const SHORT_R_THRESHOLD = 0.5;      // 短路保护等效外阻阈值 (Ω)
export const SHORT_I_THRESHOLD = 1.5;      // 过流保护保险丝熔断电流阈值 (A)

/**
 * 8 种经典小学科学实验材料：4 种导体 + 4 种绝缘体
 */
export const SPECIMENS = {
  paperclip: {
    id: 'paperclip',
    name: '回形针',
    material: '金属铁丝',
    icon: '📎',
    isConductor: true,
    resistance: 0.2,
    color: '#94a3b8',
    desc: '金属材质，电流非常容易通过',
  },
  copperKey: {
    id: 'copperKey',
    name: '铜钥匙',
    material: '黄铜金属',
    icon: '🔑',
    isConductor: true,
    resistance: 0.3,
    color: '#d97706',
    desc: '铜是优良的导体，电阻极小',
  },
  pencilLead: {
    id: 'pencilLead',
    name: '铅笔芯',
    material: '石墨（非金属）',
    icon: '✏️',
    isConductor: true,
    resistance: 2.0,
    color: '#334155',
    desc: '石墨是非金属导体，也能点亮灯泡',
  },
  foil: {
    id: 'foil',
    name: '铝箔纸',
    material: '金属铝',
    icon: '🪙',
    isConductor: true,
    resistance: 0.4,
    color: '#cbd5e1',
    desc: '金属铝箔薄片，具有良好的导电性',
  },
  eraser: {
    id: 'eraser',
    name: '橡皮擦',
    material: '橡胶',
    icon: '🧽',
    isConductor: false,
    resistance: Number.POSITIVE_INFINITY,
    color: '#f472b6',
    desc: '橡胶极难导电，是典型绝缘体',
  },
  woodRuler: {
    id: 'woodRuler',
    name: '木尺',
    material: '干燥木头',
    icon: '📏',
    isConductor: false,
    resistance: Number.POSITIVE_INFINITY,
    color: '#b45309',
    desc: '干燥的木头不导电，属于绝缘体',
  },
  plasticStraw: {
    id: 'plasticStraw',
    name: '塑料吸管',
    material: '塑料',
    icon: '🥤',
    isConductor: false,
    resistance: Number.POSITIVE_INFINITY,
    color: '#38bdf8',
    desc: '塑料常用于包裹电线外皮隔绝电流',
  },
  glassRod: {
    id: 'glassRod',
    name: '玻璃棒',
    material: '玻璃',
    icon: '🧪',
    isConductor: false,
    resistance: Number.POSITIVE_INFINITY,
    color: '#67e8f9',
    desc: '常温下的玻璃几乎不导电，是绝缘体',
  },
};

export const SPECIMEN_LIST = Object.values(SPECIMENS);

export function makeNodeId(col, row) {
  return `${col},${row}`;
}

export function parseNodeId(nodeId) {
  if (typeof nodeId !== 'string') return null;
  const parts = nodeId.split(',');
  if (parts.length !== 2) return null;
  const col = Number(parts[0]);
  const row = Number(parts[1]);
  if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
  return { col, row };
}

export function isValidNodeId(nodeId) {
  const pos = parseNodeId(nodeId);
  if (!pos) return false;
  return pos.col >= 0 && pos.col < GRID_COLS && pos.row >= 0 && pos.row < GRID_ROWS;
}

export function areAdjacentNodes(a, b) {
  const pa = parseNodeId(a);
  const pb = parseNodeId(b);
  if (!pa || !pb) return false;
  return Math.abs(pa.col - pb.col) + Math.abs(pa.row - pb.row) === 1;
}

export function canonicalEdgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function cloneCircuit(circuit) {
  const comps = Array.isArray(circuit?.components) ? circuit.components : [];
  return {
    fuseTripped: Boolean(circuit?.fuseTripped),
    components: comps.map((c) => ({ ...c })),
  };
}

/**
 * 带部分主元选择的高斯消元法求解线性方程组 G * V = I
 */
export function solveLinearSystem(matrix, rhs) {
  const n = rhs.length;
  if (n === 0) return [];
  const a = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(a[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) continue;
    if (pivotRow !== col) {
      const tmp = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmp;
    }

    const pivot = a[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = a[r][col] / pivot;
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        a[r][c] -= factor * a[col][c];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    const diag = a[r][r];
    if (Math.abs(diag) < 1e-12) {
      x[r] = 0;
      continue;
    }
    let sum = a[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= a[r][c] * x[c];
    }
    x[r] = sum / diag;
  }
  return x;
}

/**
 * 获取单个元件的当前有效接入端点（SPDT 双控开关按掷向 throwIndex 在 b / c 间切换）
 */
export function getComponentEndpoints(comp) {
  if (!comp) return { a: null, b: null };
  if (comp.type === 'spdt') {
    const throwIndex = comp.throwIndex === 1 ? 1 : 0;
    const target = throwIndex === 1 ? comp.c : comp.b;
    return { a: comp.a || null, b: target || null };
  }
  return { a: comp.a || null, b: comp.b || null };
}

/**
 * 获取单个元件的电阻值（Ω）；断路返回 Infinity
 */
export function getComponentResistance(comp) {
  if (!comp) return Number.POSITIVE_INFINITY;
  switch (comp.type) {
    case 'wire':
      return comp.resistance ?? WIRE_R;
    case 'battery':
      return comp.internalResistance ?? BATTERY_R_INT;
    case 'bulb':
      return comp.resistance ?? BULB_R;
    case 'buzzer':
      return comp.resistance ?? BUZZER_R;
    case 'resistor': {
      const r = Number(comp.resistance);
      return Number.isFinite(r) && r > 0 ? r : RESISTOR_R;
    }
    case 'rheostat': {
      const raw = Number(comp.resistance);
      const clamped = Number.isFinite(raw)
        ? Math.max(RHEOSTAT_MIN_R, Math.min(RHEOSTAT_MAX_R, raw))
        : RHEOSTAT_DEFAULT_R;
      return Math.max(WIRE_R, clamped);
    }
    case 'switch':
      return comp.closed ? (comp.resistance ?? SWITCH_R) : Number.POSITIVE_INFINITY;
    case 'spdt': {
      const ep = getComponentEndpoints(comp);
      if (!ep.a || !ep.b || ep.a === ep.b) return Number.POSITIVE_INFINITY;
      return comp.resistance ?? SWITCH_R;
    }
    case 'materialSlot': {
      const spec = comp.specimen ? SPECIMENS[comp.specimen] : null;
      if (!spec || !spec.isConductor) return Number.POSITIVE_INFINITY;
      return spec.resistance;
    }
    default:
      return Number.POSITIVE_INFINITY;
  }
}

/**
 * 将灯泡真实电流换算为归一化视觉亮度 (0 ~ 2.0)
 * - 1 节电池 + 1 盏灯 (~0.145A) -> ~1.00（标准明亮）
 * - 1 节电池 + 2 盏串联 (~0.074A) -> ~0.51（明显变暗）
 * - 1 节电池 + 2 盏并联 (~0.140A) -> ~0.97（各自满亮）
 * - 2 节电池串联 + 1 盏灯 (~0.287A) -> ~1.79（超级明亮）
 */
export function computeBulbBrightness(amps) {
  if (!Number.isFinite(amps) || amps <= CURRENT_THRESHOLD) return 0;
  const ratio = amps / BULB_NOMINAL_CURRENT;
  const raw = ratio <= 1 ? ratio : 1 + (ratio - 1) * 0.8;
  return Number(Math.min(2.0, Math.max(0, raw)).toFixed(3));
}

/**
 * 真实电路节点导纳求解器 (Kirchhoff Nodal Conductance Analysis: G * V = I)
 * 输入：{ components: [...], fuseTripped?: boolean } 或直接传入元件数组
 */
export function solveCircuit(input) {
  const isArray = Array.isArray(input);
  const components = isArray ? input : (Array.isArray(input?.components) ? input.components : []);
  const latchedFuse = isArray ? false : Boolean(input?.fuseTripped);

  const conductive = [];
  const adj = new Map();

  const ensureAdj = (node) => {
    if (!adj.has(node)) adj.set(node, []);
  };

  for (const comp of components) {
    const ep = getComponentEndpoints(comp);
    if (!comp || !ep.a || !ep.b || ep.a === ep.b) continue;
    const resistance = getComponentResistance(comp);
    if (Number.isFinite(resistance) && resistance > 0) {
      const conductance = 1 / resistance;
      const entry = { comp, a: ep.a, b: ep.b, resistance, conductance };
      conductive.push(entry);
      ensureAdj(ep.a);
      ensureAdj(ep.b);
      adj.get(ep.a).push({ to: ep.b, entry });
      adj.get(ep.b).push({ to: ep.a, entry });
    }
  }

  // 按连通分量分别求解，彻底隔离悬空断路元件
  const visited = new Set();
  const nodeVoltages = {};

  for (const startNode of adj.keys()) {
    if (visited.has(startNode)) continue;
    const compNodes = [];
    const compEdges = new Set();
    const queue = [startNode];
    visited.add(startNode);

    while (queue.length > 0) {
      const curr = queue.shift();
      compNodes.push(curr);
      for (const edge of adj.get(curr) || []) {
        compEdges.add(edge.entry);
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    const edgeList = [...compEdges];
    const batteriesInComp = edgeList.filter((e) => e.comp.type === 'battery');

    if (batteriesInComp.length === 0) {
      for (const n of compNodes) nodeVoltages[n] = 0;
      continue;
    }

    // 选择该连通分量首节电池负极 a 作为参考地 (0V)
    const groundNode = batteriesInComp[0].comp.a;
    const unknownNodes = compNodes.filter((n) => n !== groundNode);
    const nodeIndex = new Map(unknownNodes.map((n, i) => [n, i]));
    const size = unknownNodes.length;

    const G = Array.from({ length: size }, () => new Array(size).fill(0));
    const Ivec = new Array(size).fill(0);

    for (const edge of edgeList) {
      const { comp, a: nodeA, b: nodeB, conductance } = edge;
      const iu = nodeIndex.has(nodeA) ? nodeIndex.get(nodeA) : -1;
      const iv = nodeIndex.has(nodeB) ? nodeIndex.get(nodeB) : -1;

      if (iu >= 0) G[iu][iu] += conductance;
      if (iv >= 0) G[iv][iv] += conductance;
      if (iu >= 0 && iv >= 0) {
        G[iu][iv] -= conductance;
        G[iv][iu] -= conductance;
      }

      // 诺顿等效：电动势 E 从负极 a 指向正极 b -> 等效电流源 I_N = E / R_int 从 a 流向 b
      if (comp.type === 'battery') {
        const emf = comp.voltage ?? BATTERY_EMF;
        const nortonI = emf * conductance;
        if (iv >= 0) Ivec[iv] += nortonI;
        if (iu >= 0) Ivec[iu] -= nortonI;
      }
    }

    const solvedV = solveLinearSystem(G, Ivec);
    nodeVoltages[groundNode] = 0;
    unknownNodes.forEach((n, idx) => {
      nodeVoltages[n] = Math.abs(solvedV[idx]) < 1e-11 ? 0 : solvedV[idx];
    });
  }

  // 计算每条支路的真实电流、压降与功率，并检查是否存在短路
  let shortCircuit = false;
  let faultCurrent = 0;
  let sourceVoltage = 0;
  const rawBranches = {};

  for (const comp of components) {
    if (!comp || !comp.id) continue;
    const ep = getComponentEndpoints(comp);
    const va = nodeVoltages[ep.a] ?? 0;
    const vb = nodeVoltages[ep.b] ?? 0;
    const resistance = getComponentResistance(comp);

    let current = 0;
    let voltage = va - vb;
    let power = 0;
    let rEq = Number.POSITIVE_INFINITY;
    let isShortBattery = false;

    if (comp.type === 'battery') {
      const emf = comp.voltage ?? BATTERY_EMF;
      const vTerm = vb - va; // 正极减负极
      current = (emf - vTerm) / resistance; // 正值表示电池内部由 a(-) 推向 b(+)
      voltage = vTerm;
      const absI = Math.abs(current);
      power = Math.max(0, vTerm * current);
      if (absI > 1e-6) {
        rEq = vTerm / current;
        if (rEq < 0) rEq = 0;
      }
      if (absI > 0.05 && (rEq < SHORT_R_THRESHOLD || absI >= SHORT_I_THRESHOLD)) {
        shortCircuit = true;
        isShortBattery = true;
      }
      if (absI > faultCurrent) faultCurrent = absI;
    } else if (Number.isFinite(resistance) && resistance > 0) {
      current = (va - vb) / resistance; // 正值表示电流由 a 流向 b
      power = current * current * resistance;
    }

    const rawAmps = Math.abs(current) < 1e-9 ? 0 : Math.abs(current);
    const spec = comp.type === 'materialSlot' && comp.specimen ? SPECIMENS[comp.specimen] : null;

    rawBranches[comp.id] = {
      id: comp.id,
      type: comp.type,
      a: ep.a,
      b: ep.b,
      c: comp.type === 'spdt' ? comp.c : undefined,
      b0: comp.type === 'spdt' ? comp.b : undefined,
      c1: comp.type === 'spdt' ? comp.c : undefined,
      throwIndex: comp.type === 'spdt' ? (comp.throwIndex === 1 ? 1 : 0) : undefined,
      setResistance: comp.type === 'rheostat'
        ? Math.max(RHEOSTAT_MIN_R, Math.min(RHEOSTAT_MAX_R, Number(comp.resistance ?? RHEOSTAT_DEFAULT_R) || 0))
        : undefined,
      label: comp.label || '',
      resistance,
      rawCurrent: Math.abs(current) < 1e-9 ? 0 : current,
      rawAmps,
      voltage: Number(voltage.toFixed(4)),
      rawPower: Number(power.toFixed(5)),
      rEq: Number.isFinite(rEq) ? Number(rEq.toFixed(3)) : Number.POSITIVE_INFINITY,
      isShortBattery,
      specimen: comp.specimen ?? null,
      isConductor: spec ? spec.isConductor : null,
      closed: comp.type === 'switch' ? Boolean(comp.closed) : undefined,
    };
  }

  // 估算电路中最大有效电源电压（节点电位极差，无短路时即为串联等效供电电压）
  const voltageValues = Object.values(nodeVoltages);
  if (voltageValues.length >= 2) {
    const minV = Math.min(...voltageValues);
    const maxV = Math.max(...voltageValues);
    sourceVoltage = Number((maxV - minV).toFixed(2));
  }
  if (sourceVoltage === 0 && components.some((c) => c.type === 'battery')) {
    sourceVoltage = BATTERY_EMF;
  }

  const fuseTripped = shortCircuit || latchedFuse;
  const powerCut = fuseTripped;

  // 生成最终输出：若发生短路或保险丝熔断，则安全切断负载供电，同时保留 faultAmps 供诊断和火花动画
  const branches = {};
  const bulbs = [];
  const buzzers = [];
  const batteries = [];
  const switches = [];
  const spdts = [];
  const rheostats = [];
  const resistors = [];
  const materialSlots = [];

  let totalCurrent = 0;

  for (const comp of components) {
    if (!comp || !comp.id || !rawBranches[comp.id]) continue;
    const raw = rawBranches[comp.id];

    const effectiveCurrent = powerCut ? 0 : raw.rawCurrent;
    const effectiveAmps = powerCut ? 0 : raw.rawAmps;
    const effectivePower = powerCut ? 0 : raw.rawPower;
    const energized = !powerCut && effectiveAmps > CURRENT_THRESHOLD;
    const flowDir = energized ? (effectiveCurrent > 0 ? 1 : -1) : 0;
    const shorted = shortCircuit && raw.rawAmps >= SHORT_I_THRESHOLD * 0.85;

    const brightness = comp.type === 'bulb' && !powerCut ? computeBulbBrightness(effectiveAmps) : 0;
    const lit = comp.type === 'bulb' && brightness > 0.05;
    const buzzing = comp.type === 'buzzer' && !powerCut && effectiveAmps >= BUZZER_THRESHOLD;

    const entry = {
      id: raw.id,
      type: raw.type,
      a: raw.a,
      b: raw.b,
      c: raw.c,
      b0: raw.b0,
      c1: raw.c1,
      throwIndex: raw.throwIndex,
      setResistance: raw.setResistance,
      label: raw.label,
      resistance: raw.resistance,
      current: Number(effectiveCurrent.toFixed(5)),
      amps: Number(effectiveAmps.toFixed(4)),
      faultAmps: Number(raw.rawAmps.toFixed(4)),
      voltage: powerCut ? 0 : raw.voltage,
      power: Number(effectivePower.toFixed(5)),
      rEq: raw.rEq,
      energized,
      flowDir,
      shorted,
      brightness,
      lit,
      buzzing,
      specimen: raw.specimen,
      isConductor: raw.isConductor,
      closed: raw.closed,
    };

    branches[comp.id] = entry;

    if (comp.type === 'bulb') bulbs.push(entry);
    else if (comp.type === 'buzzer') buzzers.push(entry);
    else if (comp.type === 'battery') {
      batteries.push(entry);
      if (effectiveAmps > totalCurrent) totalCurrent = effectiveAmps;
    } else if (comp.type === 'switch') switches.push(entry);
    else if (comp.type === 'spdt') spdts.push(entry);
    else if (comp.type === 'rheostat') rheostats.push(entry);
    else if (comp.type === 'resistor') resistors.push(entry);
    else if (comp.type === 'materialSlot') materialSlots.push(entry);
  }

  const poweredBulbs = bulbs.filter((b) => b.lit);
  const activeBuzzers = buzzers.filter((b) => b.buzzing);
  const maxBrightness = poweredBulbs.length > 0 ? Math.max(...poweredBulbs.map((b) => b.brightness)) : 0;
  const minLitBrightness = poweredBulbs.length > 0 ? Math.min(...poweredBulbs.map((b) => b.brightness)) : 0;
  const effectiveSourceVoltage = powerCut ? 0 : sourceVoltage;
  const equivalentResistance = (!powerCut && totalCurrent > CURRENT_THRESHOLD && effectiveSourceVoltage > 0)
    ? Number((effectiveSourceVoltage / totalCurrent).toFixed(2))
    : (shortCircuit ? 0 : Number.POSITIVE_INFINITY);

  return {
    shortCircuit,
    fuseTripped,
    powerCut,
    nodeVoltages,
    branches,
    bulbs,
    buzzers,
    batteries,
    switches,
    spdts,
    rheostats,
    resistors,
    materialSlots,
    poweredBulbs,
    activeBuzzers,
    poweredBulbCount: poweredBulbs.length,
    activeBuzzerCount: activeBuzzers.length,
    maxBrightness: Number(maxBrightness.toFixed(3)),
    minLitBrightness: Number(minLitBrightness.toFixed(3)),
    totalCurrent: Number(totalCurrent.toFixed(4)),
    faultCurrent: shortCircuit ? Number(faultCurrent.toFixed(3)) : 0,
    sourceVoltage: effectiveSourceVoltage,
    equivalentResistance,
  };
}

/**
 * 通过物理“虚拟拧下灯泡测试”判定任意电路中点亮灯泡的真实拓扑结构：
 * - series（串联）：拧下任意一盏灯，其余点亮灯全部熄灭，且电流相等
 * - parallel（并联）：拧下任意一盏灯，其余点亮灯仍然保持发光
 */
export function analyzeBulbTopology(circuit, baseResult = null) {
  const res = baseResult || solveCircuit(circuit);
  if (res.shortCircuit || res.fuseTripped) return 'fault';
  const litBulbs = res.poweredBulbs;
  if (litBulbs.length === 0) return 'none';
  if (litBulbs.length === 1) return 'single';

  const baseComps = Array.isArray(circuit) ? circuit : (circuit?.components || []);
  let allKillOthers = true;
  let allIndependent = true;

  for (const target of litBulbs) {
    const withoutTarget = {
      fuseTripped: false,
      components: baseComps.filter((c) => c.id !== target.id),
    };
    const subRes = solveCircuit(withoutTarget);
    const otherIds = litBulbs.filter((b) => b.id !== target.id).map((b) => b.id);
    const othersStillLit = otherIds.every((id) => subRes.branches[id]?.lit);
    const othersAllDark = otherIds.every((id) => !subRes.branches[id]?.lit);

    if (!othersAllDark) allKillOthers = false;
    if (!othersStillLit) allIndependent = false;
  }

  if (allKillOthers) return 'series';
  if (allIndependent) return 'parallel';
  return 'mixed';
}

/**
 * 仿真拨动每个开关的断开效果，验证开关是否真实控制主干路或独立支路
 */
export function analyzeSwitchControl(circuit) {
  const baseComps = Array.isArray(circuit) ? circuit : (circuit?.components || []);
  // 将所有开关先设为闭合，测出满载基线
  const allClosed = {
    fuseTripped: false,
    components: baseComps.map((c) => (c.type === 'switch' ? { ...c, closed: true } : { ...c })),
  };
  const closedRes = solveCircuit(allClosed);
  const effects = [];

  for (const sw of allClosed.components.filter((c) => c.type === 'switch')) {
    const opened = {
      fuseTripped: false,
      components: allClosed.components.map((c) => (c.id === sw.id ? { ...c, closed: false } : { ...c })),
    };
    const openRes = solveCircuit(opened);
    const turnedOffBulbs = closedRes.poweredBulbs
      .filter((b) => !openRes.branches[b.id]?.lit)
      .map((b) => b.id);
    const keptOnBulbs = closedRes.poweredBulbs
      .filter((b) => openRes.branches[b.id]?.lit)
      .map((b) => b.id);
    const turnedOffBuzzers = closedRes.activeBuzzers
      .filter((b) => !openRes.branches[b.id]?.buzzing)
      .map((b) => b.id);
    const keptOnBuzzers = closedRes.activeBuzzers
      .filter((b) => openRes.branches[b.id]?.buzzing)
      .map((b) => b.id);

    effects.push({
      switchId: sw.id,
      turnedOffBulbs,
      keptOnBulbs,
      turnedOffBuzzers,
      keptOnBuzzers,
    });
  }

  return { closedRes, effects };
}

/**
 * 评估单个关卡任务是否达标
 */
export function evaluateMission(labState, level) {
  if (!level || level.isSandbox) {
    const res = solveCircuit(labState);
    return {
      passed: false,
      reason: 'sandbox',
      feedback: '自由实验台无限制，尽情搭电路、测导体、对比串并联亮度吧！',
      result: res,
    };
  }

  const goal = level.goal || {};
  const result = solveCircuit(labState);
  const testedSpecimens = Array.isArray(labState?.testedSpecimens) ? labState.testedSpecimens : [];
  const classifications = labState?.classifications || {};
  const selectedChoice = labState?.selectedChoice || '';

  // 1. 短路与保险丝安全检查
  if (result.shortCircuit) {
    return {
      passed: false,
      reason: 'shortCircuit',
      feedback: '⚠️ 电路发生危险短路！电池正负极之间几乎没有阻挡，保险丝已自动熔断。请拆除多余的旁路导线或换上绝缘体，再复位保险丝！',
      result,
    };
  }
  if (result.fuseTripped) {
    return {
      passed: false,
      reason: 'fuseTripped',
      feedback: '🛡️ 短路故障已经排除！别忘了点击「⚡ 复位保险丝」重新合闸供电哦！',
      result,
    };
  }

  // 2. 双材料夹（导体通电 + 绝缘体防短路）检查
  if (goal.slotRoles) {
    for (const [slotId, requiredRole] of Object.entries(goal.slotRoles)) {
      const slot = result.branches[slotId];
      if (!slot || !slot.specimen) {
        return {
          passed: false,
          reason: 'slotEmpty',
          feedback: '还有材料检测夹空着呢！请为每个鳄鱼夹选装合适的材料后再验证。',
          result,
        };
      }
      if (requiredRole === 'conductor' && !slot.isConductor) {
        return {
          passed: false,
          reason: 'needConductor',
          feedback: `通路夹口当前夹的是「${SPECIMENS[slot.specimen]?.name || slot.specimen}」，它不导电，电流过不去哦！`,
          result,
        };
      }
      if (requiredRole === 'insulator' && slot.isConductor) {
        return {
          passed: false,
          reason: 'needInsulator',
          feedback: '安全隔离口不能装导体，否则电流会走捷径造成短路！请换上绝缘体。',
          result,
        };
      }
    }
  }

  // 3. 指定材料实测检查（导体与绝缘体关卡）
  if (goal.requiredSpecimen) {
    const slot = result.materialSlots[0];
    if (!slot || slot.specimen !== goal.requiredSpecimen) {
      return {
        passed: false,
        reason: 'wrongSpecimen',
        feedback: '把符合题目发现的那件物品夹留在鳄鱼夹上，让小灯泡稳稳亮起来再验证哦！',
        result,
      };
    }
  }
  if (goal.requireActiveConductorSlot) {
    const anyConducting = result.materialSlots.some((s) => s.specimen && s.isConductor && s.energized);
    if (!anyConducting) {
      return {
        passed: false,
        reason: 'noActiveConductor',
        feedback: '请把一件能让电流通过的导体夹留在检测口上，让小灯泡亮起来！',
        result,
      };
    }
  }
  if (goal.minTestedConductors) {
    const count = new Set(testedSpecimens.filter((id) => SPECIMENS[id]?.isConductor)).size;
    if (count < goal.minTestedConductors) {
      return {
        passed: false,
        reason: 'needMoreTests',
        feedback: '先多夹几种不同材料进鳄鱼夹亲手测一测，对比能亮灯和不能亮灯的物品吧！',
        result,
      };
    }
  }
  if (goal.minTestedInsulators) {
    const count = new Set(testedSpecimens.filter((id) => SPECIMENS[id] && !SPECIMENS[id].isConductor)).size;
    if (count < goal.minTestedInsulators) {
      return {
        passed: false,
        reason: 'needMoreTests',
        feedback: '也把不容易导电的物品夹进检测口试一试，观察灯泡熄灭的现象再下结论吧！',
        result,
      };
    }
  }
  if (goal.minTestedTotal) {
    const count = new Set(testedSpecimens.filter((id) => SPECIMENS[id])).size;
    if (count < goal.minTestedTotal) {
      return {
        passed: false,
        reason: 'needMoreTests',
        feedback: `目前只实测了 ${count} 种材料，至少先亲手检测 ${goal.minTestedTotal} 种材料再提交哦！`,
        result,
      };
    }
  }

  // 4. 导体/绝缘体全量分类清单检查（第 7 关）
  if (Array.isArray(goal.classifySpecimens) && goal.classifySpecimens.length > 0) {
    const missing = goal.classifySpecimens.filter((id) => !classifications[id]);
    if (missing.length > 0) {
      return {
        passed: false,
        reason: 'classificationIncomplete',
        feedback: `还有 ${missing.length} 件材料没有完成归类，请把全部材料标为「导体」或「绝缘体」吧！`,
        result,
      };
    }
    const wrong = goal.classifySpecimens.filter((id) => {
      const expected = SPECIMENS[id]?.isConductor ? 'conductor' : 'insulator';
      return classifications[id] !== expected;
    });
    if (wrong.length > 0) {
      const names = wrong.map((id) => SPECIMENS[id]?.name || id).join('、');
      return {
        passed: false,
        reason: 'classificationWrong',
        feedback: `「${names}」的分类不对哦！重新把它夹进鳄鱼夹里看看灯泡亮不亮吧！`,
        result,
      };
    }
  }

  // 5. 电池数量与灯泡点亮数量检查
  if (goal.minBatteries && result.batteries.length < goal.minBatteries) {
    return {
      passed: false,
      reason: 'needMoreBatteries',
      feedback: `当前电路只有 ${result.batteries.length} 节电池，请再串联接入一节电池提升供电电压！`,
      result,
    };
  }
  if (goal.minLitBulbs && result.poweredBulbCount < goal.minLitBulbs) {
    return {
      passed: false,
      reason: 'bulbsNotLit',
      feedback: result.poweredBulbCount === 0
        ? '小灯泡还没有点亮！检查导线是否连成完整闭合回路、开关是否已闭合、电池正负极方向是否正确。'
        : `目前只点亮了 ${result.poweredBulbCount} 盏灯泡，还需要同时点亮 ${goal.minLitBulbs} 盏灯泡哦！`,
      result,
    };
  }
  if (goal.minBrightness && result.maxBrightness < goal.minBrightness) {
    return {
      passed: false,
      reason: 'tooDim',
      feedback: '小灯泡还不够亮！检查两节电池是否“正极连负极”同向串联（如果反接会互相抵消哦）。',
      result,
    };
  }
  if (goal.minAllBulbsBrightness && result.minLitBrightness < goal.minAllBulbsBrightness) {
    return {
      passed: false,
      reason: 'branchTooDim',
      feedback: '有灯泡还不够明亮！想想如何通过并联分路或串联电池来让每盏灯都大放异彩！',
      result,
    };
  }
  if (goal.minActiveBuzzers && result.activeBuzzerCount < goal.minActiveBuzzers) {
    return {
      passed: false,
      reason: 'buzzerSilent',
      feedback: '安防蜂鸣器还没有响起来！检查蜂鸣器支路导线是否接通、专属开关是否已闭合。',
      result,
    };
  }

  // 6. 串并联真实拓扑检查
  if (goal.requiredTopology) {
    const topo = analyzeBulbTopology(labState, result);
    if (topo !== goal.requiredTopology) {
      return {
        passed: false,
        reason: 'wrongTopology',
        feedback: goal.requiredTopology === 'series'
          ? '这两盏灯泡还没有排在同一条串联回路上！让电流依次流过第一盏灯和第二盏灯吧。'
          : '这两盏灯泡还没有形成独立的并联支路！请给每盏灯泡搭建各自通向电源的支路。',
        result,
      };
    }
  }

  // 7. 开关控制真实功能验证
  if (goal.requireWorkingSwitch) {
    if (result.switches.length < 1) {
      return {
        passed: false,
        reason: 'needSwitch',
        feedback: '还没有安装开关哦！选好「开关」工具，点击导线或空位把它装进回路里吧。',
        result,
      };
    }
    const { effects } = analyzeSwitchControl(labState);
    const controlsBulb = effects.some((e) => e.turnedOffBulbs.length >= (goal.minLitBulbs || 1));
    if (!controlsBulb) {
      return {
        passed: false,
        reason: 'switchIneffective',
        feedback: '开关装的位置没有控制住小灯泡哦！把它串联在通往灯泡的必经之路上试试。',
        result,
      };
    }
  }

  // 8. 家庭照明：1 个总开关 + 2 个独立分开关（第 11 关）
  if (goal.requireHomeSwitchMatrix) {
    const { effects } = analyzeSwitchControl(labState);
    const bulbIds = result.poweredBulbs.map((b) => b.id);
    if (bulbIds.length < 2) {
      return {
        passed: false,
        reason: 'bulbsNotLit',
        feedback: '请先把两盏灯全部点亮后再验证开关控制效果！',
        result,
      };
    }
    const mainSw = effects.find((e) => e.turnedOffBulbs.length >= 2);
    const branch1Sw = effects.find(
      (e) => e.turnedOffBulbs.includes(bulbIds[0]) && e.keptOnBulbs.includes(bulbIds[1]),
    );
    const branch2Sw = effects.find(
      (e) => e.turnedOffBulbs.includes(bulbIds[1]) && e.keptOnBulbs.includes(bulbIds[0]),
    );

    if (!mainSw) {
      return {
        passed: false,
        reason: 'missingMainSwitch',
        feedback: '还缺少干路「总开关」！在电源出来的共用干路上装一个能同时关掉两盏灯的总开关吧。',
        result,
      };
    }
    if (!branch1Sw || !branch2Sw) {
      return {
        passed: false,
        reason: 'missingBranchSwitch',
        feedback: '两个房间的分开关还没有各自独立控制对应的灯泡哦！给每盏灯的支路分别串联一个分开关吧。',
        result,
      };
    }
  }

  // 9. 终极关卡：蜂鸣器独立并行 + 专属静音开关（第 12 关）
  if (goal.requireIndependentBuzzerSwitch) {
    const baseComps = labState.components || [];
    const buzzer = result.activeBuzzers[0];
    if (!buzzer) {
      return {
        passed: false,
        reason: 'buzzerSilent',
        feedback: '蜂鸣器还没有响起来！请把蜂鸣器并联接入电路并合上开关。',
        result,
      };
    }
    // 确认蜂鸣器与灯泡并联（断开蜂鸣器时两盏灯都保持高亮）
    const withoutBuzzer = solveCircuit({
      fuseTripped: false,
      components: baseComps.filter((c) => c.id !== buzzer.id),
    });
    const bulbsStillLit = result.poweredBulbs.every((b) => withoutBuzzer.branches[b.id]?.lit);
    if (!bulbsStillLit) {
      return {
        passed: false,
        reason: 'buzzerNotParallel',
        feedback: '蜂鸣器应该装在独立的并联支路上，关闭它时不能影响两盏探照灯发光哦！',
        result,
      };
    }

    const { effects } = analyzeSwitchControl(labState);
    const muteSw = effects.find(
      (e) => e.turnedOffBuzzers.includes(buzzer.id) && e.keptOnBulbs.length >= 2,
    );
    if (!muteSw) {
      return {
        passed: false,
        reason: 'missingBuzzerSwitch',
        feedback: '请给蜂鸣器支路串联一个专属开关：断开它只让蜂鸣器静音，两盏探照灯继续明亮发光！',
        result,
      };
    }
  }

  // 10. 科学结论选择题检查
  if (goal.requiredChoice) {
    if (!selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象很清楚啦！别忘了在右侧选出一条正确的科学结论哦。',
        result,
      };
    }
    if (selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '这个科学结论不太对哦！重新观察面包板上的灯泡亮度或导电现象，再选一次吧。',
        result,
      };
    }
  }

  return {
    passed: true,
    reason: 'passed',
    feedback: level.winMessage || '实验大成功！你完全掌握了这个电路原理！',
    result,
  };
}

/**
 * 星级评价：0 错 0 提示 = 3 星；累计 1 次失误/提示 = 2 星；其余 = 1 星
 */
export function calculateStars(wrongAttempts, hintsUsed) {
  const w = Math.max(0, Number(wrongAttempts) || 0);
  const h = Math.max(0, Number(hintsUsed) || 0);
  if (w === 0 && h === 0) return 3;
  if (w <= 1 && h <= 1) return 2;
  return 1;
}

/**
 * 清洗本地存档进度对象 { [levelId]: 1..3 }
 */
export function sanitizeProgress(raw, totalLevels = 12) {
  const clean = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  // 兼容旧版 { cleared: { 1: 3 } } 格式
  const source = raw.cleared && typeof raw.cleared === 'object' && !Array.isArray(raw.cleared)
    ? raw.cleared
    : raw;

  for (const [key, val] of Object.entries(source)) {
    const id = Number(key);
    const stars = Number(val);
    if (
      Number.isInteger(id)
      && id >= 1
      && id <= totalLevels
      && Number.isFinite(stars)
      && stars >= 1
    ) {
      clean[id] = Math.min(3, Math.floor(stars));
    }
  }
  return clean;
}

/**
 * 计算整条电路的等效电阻（Ω）与中文显示标签
 */
export function computeEquivalentResistance(solved) {
  if (!solved) return { rEq: Number.POSITIVE_INFINITY, label: '∞ Ω' };
  if (solved.shortCircuit) return { rEq: 0, label: '≈ 0 Ω (短路)' };
  if (solved.powerCut || solved.fuseTripped) return { rEq: Number.POSITIVE_INFINITY, label: '保险丝断电' };
  if (solved.totalCurrent > CURRENT_THRESHOLD && solved.sourceVoltage > 0) {
    const rEq = Number((solved.sourceVoltage / solved.totalCurrent).toFixed(2));
    return { rEq, label: `${rEq.toFixed(1)} Ω` };
  }
  return { rEq: Number.POSITIVE_INFINITY, label: '∞ Ω (断路)' };
}

/**
 * 欧姆定律理论参考斜率生成：I = U / R
 * 返回 [{ x: U (V), y: I (A) }, ...] 供伏安曲线图绘制虚线参考斜率
 */
export function computeOhmCurvePoints(resistance, maxVoltage = 4.5, steps = 9) {
  const r = Number(resistance);
  const vMax = Number(maxVoltage);
  const count = Math.max(2, Math.floor(Number(steps) || 9));
  if (!Number.isFinite(r) || r <= 0 || !Number.isFinite(vMax) || vMax <= 0) return [];
  const points = [];
  for (let i = 0; i <= count; i++) {
    const u = Number(((vMax * i) / count).toFixed(3));
    const amps = Number((u / r).toFixed(4));
    points.push({ x: u, y: amps });
  }
  return points;
}

function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nodeIdToBoardXY(nodeId, metrics = BOARD_METRICS) {
  const pos = parseNodeId(nodeId);
  if (!pos) return null;
  return {
    x: metrics.originX + pos.col * metrics.stepX,
    y: metrics.originY + pos.row * metrics.stepY,
    coordLabel: `${String.fromCharCode(65 + pos.col)}${pos.row + 1}`,
  };
}

function formatComponentDisplayName(comp) {
  if (!comp) return '元件';
  if (comp.label) return comp.label;
  switch (comp.type) {
    case 'battery': return '电源电池';
    case 'bulb': return '小灯泡';
    case 'switch': return '单刀开关';
    case 'spdt': return '双控开关';
    case 'rheostat': return '滑动变阻器';
    case 'resistor': return '定值电阻';
    case 'buzzer': return '蜂鸣器';
    case 'materialSlot': return '材料检测夹';
    case 'wire': return '导线';
    default: return '元件';
  }
}

/**
 * 数字万用表探针空间采样（纯函数，读取真实基尔霍夫求解结果）
 * 输入：电路状态、solveCircuit 结果、逻辑画布坐标 (boardX, boardY)
 */
export function sampleCircuitAtPoint(circuit, solved, boardX, boardY, metrics = BOARD_METRICS) {
  const res = solved || solveCircuit(circuit);
  const comps = Array.isArray(circuit) ? circuit : (Array.isArray(circuit?.components) ? circuit.components : []);
  const m = metrics || BOARD_METRICS;
  const powerCut = Boolean(res.powerCut);

  // 1. 优先检测是否悬停在 24 个接线柱节点上（半径 15px），直读相对负极地线的节点电位 V
  let nearestNode = null;
  let nearestNodeDist = 15;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const id = makeNodeId(c, r);
      const pos = nodeIdToBoardXY(id, m);
      const d = Math.hypot(boardX - pos.x, boardY - pos.y);
      if (d < nearestNodeDist) {
        nearestNodeDist = d;
        nearestNode = { id, ...pos };
      }
    }
  }

  if (nearestNode) {
    const rawNodeV = res.nodeVoltages?.[nearestNode.id];
    const hasPotential = typeof rawNodeV === 'number' && Number.isFinite(rawNodeV);
    const nodeVoltage = powerCut || !hasPotential ? 0 : Number(rawNodeV.toFixed(2));
    let connectedCount = 0;
    let maxIncidentAmps = 0;
    let hasShort = false;
    for (const comp of comps) {
      const br = res.branches?.[comp.id];
      const touches = comp.a === nearestNode.id || comp.b === nearestNode.id || comp.c === nearestNode.id;
      if (!touches) continue;
      connectedCount += 1;
      if (br) {
        if (br.amps > maxIncidentAmps) maxIncidentAmps = br.amps;
        if (br.shorted) hasShort = true;
      }
    }
    return {
      kind: 'node',
      nodeId: nearestNode.id,
      name: `接线柱 ${nearestNode.coordLabel}`,
      voltage: nodeVoltage,
      amps: Number(maxIncidentAmps.toFixed(3)),
      resistance: null,
      power: null,
      connectedCount,
      shorted: hasShort,
      powerCut,
    };
  }

  // 2. 检测功能元件（非导线优先，半径 28px）及导线（半径 18px）
  let bestComp = null;
  let bestDist = Infinity;
  let bestPriority = 2; // 0 = 功能元件, 1 = 导线

  for (const comp of comps) {
    if (!comp || !comp.id) continue;
    const priority = comp.type === 'wire' ? 1 : 0;
    const maxR = priority === 0 ? 28 : 18;
    let d = Infinity;
    if (comp.type === 'spdt') {
      const pa = nodeIdToBoardXY(comp.a, m);
      const pb = nodeIdToBoardXY(comp.b, m);
      const pc = nodeIdToBoardXY(comp.c, m);
      if (pa && pb) d = Math.min(d, pointToSegmentDistance(boardX, boardY, pa.x, pa.y, pb.x, pb.y));
      if (pa && pc) d = Math.min(d, pointToSegmentDistance(boardX, boardY, pa.x, pa.y, pc.x, pc.y));
    } else {
      const pa = nodeIdToBoardXY(comp.a, m);
      const pb = nodeIdToBoardXY(comp.b, m);
      if (pa && pb) d = pointToSegmentDistance(boardX, boardY, pa.x, pa.y, pb.x, pb.y);
    }
    if (d <= maxR && (priority < bestPriority || (priority === bestPriority && d < bestDist))) {
      bestComp = comp;
      bestDist = d;
      bestPriority = priority;
    }
  }

  if (bestComp) {
    const br = res.branches?.[bestComp.id];
    const ep = getComponentEndpoints(bestComp);
    const va = powerCut ? 0 : Number((res.nodeVoltages?.[ep.a] ?? 0).toFixed(2));
    const vb = powerCut ? 0 : Number((res.nodeVoltages?.[ep.b] ?? 0).toFixed(2));
    const voltageDrop = powerCut ? 0 : Number(Math.abs(br?.voltage ?? 0).toFixed(2));
    const amps = Number((br?.amps ?? 0).toFixed(3));
    const faultAmps = Number((br?.faultAmps ?? 0).toFixed(2));
    const resistance = br ? br.resistance : getComponentResistance(bestComp);
    const power = Number((br?.power ?? 0).toFixed(3));
    return {
      kind: 'component',
      id: bestComp.id,
      type: bestComp.type,
      name: formatComponentDisplayName(bestComp),
      voltage: voltageDrop,
      nodeVoltageA: va,
      nodeVoltageB: vb,
      amps,
      faultAmps,
      resistance,
      setResistance: br?.setResistance,
      power,
      energized: Boolean(br?.energized),
      shorted: Boolean(br?.shorted),
      brightness: br?.brightness ?? 0,
      closed: br?.closed,
      throwIndex: br?.throwIndex,
      specimen: br?.specimen ?? null,
      powerCut,
    };
  }

  // 3. 空白实验台区域：返回整条电路摘要
  const eq = computeEquivalentResistance(res);
  return {
    kind: 'board',
    name: '整机电路总览',
    voltage: Number((res.sourceVoltage ?? 0).toFixed(2)),
    amps: Number((res.totalCurrent ?? 0).toFixed(3)),
    faultAmps: Number((res.faultCurrent ?? 0).toFixed(2)),
    resistance: eq.rEq,
    resistanceLabel: eq.label,
    power: Number(((res.sourceVoltage ?? 0) * (res.totalCurrent ?? 0)).toFixed(3)),
    poweredBulbCount: res.poweredBulbCount ?? 0,
    shorted: Boolean(res.shortCircuit),
    powerCut,
  };
}
