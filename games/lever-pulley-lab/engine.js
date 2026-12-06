// 杠杆与滑轮实验室 (lever-pulley-lab) - 纯物理杠杆与滑轮核心引擎（零 DOM）

export const BEAM_MIN_POS = 0;
export const BEAM_MAX_POS = 10;
export const DEFAULT_FULCRUM_POS = 5;
export const LEVER_NOTCH_CM = 10; // 标准 1 米实验杠杆尺：1 格 = 10 cm = 0.10 m

export const REAL_PULLEY_DEFAULTS = {
  movablePulleyWeightN: 2,
  frictionCoeff: 0.08,
};

export const LEVER_CLASS_GROUPS = [
  {
    leverClass: 1,
    name: '第一类杠杆',
    shortName: '一类 · 支点居中',
    arrangement: 'F₂ — O — F₁',
    summary: '支点 O 位于阻力 F₂ 与动力 F₁ 之间，调节支点位置既可省力、等臂，也可费力。',
    color: '#d97706',
  },
  {
    leverClass: 2,
    name: '第二类杠杆',
    shortName: '二类 · 阻力居中',
    arrangement: 'O — F₂ — F₁',
    summary: '阻力 F₂ 位于支点 O 与动力 F₁ 之间，动力臂永远大于阻力臂，必然省力！',
    color: '#15803d',
  },
  {
    leverClass: 3,
    name: '第三类杠杆',
    shortName: '三类 · 动力居中',
    arrangement: 'O — F₁ — F₂',
    summary: '动力 F₁ 位于支点 O 与阻力 F₂ 之间，动力臂永远小于阻力臂，费力但省距离且灵活！',
    color: '#0284c7',
  },
];

export const LEVER_CLASS_TOOLS = [
  {
    id: 'crowbar',
    name: '撬棍',
    icon: '⛏️',
    leverClass: 1,
    className: '第一类杠杆（支点在中间）',
    arrangement: 'F₂ — O — F₁',
    defaultLoadN: 24,
    minLoadN: 6,
    maxLoadN: 48,
    loadArmCm: 15,
    effortArmCm: 60,
    minEffortArmCm: 10,
    maxEffortArmCm: 80,
    tagline: '垫木支点紧靠巨石，长手柄轻轻下压就能撬起重物',
    explanation: '撬棍的支点 O（垫石）位于重物阻力 F₂ 与人手动力 F₁ 之间。把支点移近重物时动力臂远大于阻力臂（省力）；若握得离支点太近，则可能变为等臂甚至费力。',
    lifeTip: '建筑撬石、起钉羊角锤、跷跷板都属于第一类杠杆。',
    actionVerb: '下压撬起',
  },
  {
    id: 'scissors',
    name: '剪刀',
    icon: '✂️',
    leverClass: 1,
    className: '第一类杠杆（支点在中间）',
    arrangement: 'F₂ — O — F₁',
    defaultLoadN: 12,
    minLoadN: 4,
    maxLoadN: 30,
    loadArmCm: 8,
    effortArmCm: 12,
    minEffortArmCm: 4,
    maxEffortArmCm: 16,
    tagline: '中心铆钉是支点 O：剪铁皮用根部省力，理发用刃尖省距离',
    explanation: '剪刀的中心转轴是支点 O，一侧是握柄动力 F₁，另一侧是刀刃剪物阻力 F₂。剪硬物时把物体靠近轴心（缩短阻力臂）能省力；理发剪刀刃很长则为了费力省距离、剪得又快又直！',
    lifeTip: '老虎钳、剪铁皮剪是省力一类杠杆；理发剪是费力一类杠杆。',
    actionVerb: '合拢剪切',
  },
  {
    id: 'nutcracker',
    name: '核桃夹',
    icon: '🌰',
    leverClass: 2,
    className: '第二类杠杆（阻力在中间）',
    arrangement: 'O — F₂ — F₁',
    defaultLoadN: 30,
    minLoadN: 10,
    maxLoadN: 60,
    loadArmCm: 5,
    effortArmCm: 15,
    minEffortArmCm: 8,
    maxEffortArmCm: 20,
    tagline: '前端铰链是支点 O，核桃居中受力，永远省力！',
    explanation: '核桃夹的转轴支点 O 在最前端，坚硬核桃放在中间提供阻力 F₂，手握在最外端施加动力 F₁。因此动力臂 L₁ 永远大于阻力臂 L₂，机械利益 MA 恒大于 1！',
    lifeTip: '开瓶器、压蒜器、裁纸刀同样是永远省力的第二类杠杆。',
    actionVerb: '捏合压碎',
  },
  {
    id: 'wheelbarrow',
    name: '独轮车',
    icon: '🛒',
    leverClass: 2,
    className: '第二类杠杆（阻力在中间）',
    arrangement: 'O — F₂ — F₁',
    defaultLoadN: 44,
    minLoadN: 12,
    maxLoadN: 80,
    loadArmCm: 40,
    effortArmCm: 110,
    minEffortArmCm: 65,
    maxEffortArmCm: 130,
    tagline: '前轮轴心是支点 O，砂石重物居中，双柄抬起轻松省力',
    explanation: '工地独轮车的前轮轴是支点 O，装满砖沙的车斗重力 F₂ 在中间，人手在后方长手柄处向上提拉 F₁。动力臂远超阻力臂，用不到一半的力气就能稳稳抬起满车重物！',
    lifeTip: '把重物尽量靠近前轮摆放，还能进一步缩短阻力臂更省力！',
    actionVerb: '抬柄推运',
  },
  {
    id: 'tweezers',
    name: '镊子',
    icon: '🥢',
    leverClass: 3,
    className: '第三类杠杆（动力在中间）',
    arrangement: 'O — F₁ — F₂',
    defaultLoadN: 2,
    minLoadN: 1,
    maxLoadN: 8,
    loadArmCm: 12,
    effortArmCm: 5,
    minEffortArmCm: 3,
    maxEffortArmCm: 9,
    tagline: '尾端焊点是支点 O，手指居中捏合，精密夹取更稳更灵巧',
    explanation: '镊子的支点 O 在尾部，手指在中间施加动力 F₁，阻力 F₂ 在最前端尖部。虽然动力大于阻力（费力），但手指微动 1 毫米，镊尖就能灵敏开合更大幅度，便于精细操作！',
    lifeTip: '筷子、理发剪尖端、人体前臂举物也都是第三类杠杆。',
    actionVerb: '精细夹取',
  },
  {
    id: 'fishingRod',
    name: '钓鱼竿',
    icon: '🎣',
    leverClass: 3,
    className: '第三类杠杆（动力在中间）',
    arrangement: 'O — F₁ — F₂',
    defaultLoadN: 4,
    minLoadN: 1,
    maxLoadN: 12,
    loadArmCm: 160,
    effortArmCm: 40,
    minEffortArmCm: 20,
    maxEffortArmCm: 80,
    tagline: '竿尾抵手为支点 O，前手居中扬竿，小幅度甩出大弧度',
    explanation: '钓鱼竿尾端抵在手腕/腰部形成支点 O，另一只手在靠前握把处施力 F₁，水里小鱼在遥远的竿尖施加阻力 F₂。虽然费力，但手腕轻轻一扬就能让竿尖迅猛跃起，瞬间把鱼提离水面！',
    lifeTip: '扫帚、网球拍、划船桨（单侧发力）同样用省距离换取高速度！',
    actionVerb: '扬竿提鱼',
  },
];

export const LEVER_TYPE_INFO = {
  effortSaving: {
    id: 'effortSaving',
    name: '省力杠杆',
    badge: '💪 省力杠杆',
    rule: '动力臂 > 阻力臂',
    summary: '用较小的力气就能撬动重物，但手移动的距离更长（省力费距离）。',
    examples: '撬棍、开瓶器、羊角锤、核桃夹',
    color: '#15803d',
  },
  equalArm: {
    id: 'equalArm',
    name: '等臂杠杆',
    badge: '⚖️ 等臂杠杆',
    rule: '动力臂 = 阻力臂',
    summary: '既不省力也不费力，两边力与距离完全相等，最适合精准称量。',
    examples: '托盘天平、等臂跷跷板',
    color: '#0369a1',
  },
  effortCostly: {
    id: 'effortCostly',
    name: '费力杠杆',
    badge: '🎣 费力杠杆',
    rule: '动力臂 < 阻力臂',
    summary: '虽然用的力更大，但手只需小幅移动，另一端就能大幅摆动（费力省距离）。',
    examples: '钓鱼竿、镊子、筷子、理发剪',
    color: '#b45309',
  },
};

export const PULLEY_CONFIGS = {
  fixed: {
    id: 'fixed',
    name: '定滑轮',
    shortName: '定滑轮',
    icon: '🛞',
    ropeSegments: 1,
    fixedWheels: 1,
    movableWheels: 0,
    directionChanged: true,
    pullDir: 'down',
    effortSaving: false,
    rule: 'F = G，s = h',
    summary: '固定在支架上，不省力也不省距离，但能改变用力方向（站在地面向下拉）。',
  },
  movable: {
    id: 'movable',
    name: '动滑轮',
    shortName: '动滑轮',
    icon: '⚙️',
    ropeSegments: 2,
    fixedWheels: 0,
    movableWheels: 1,
    directionChanged: false,
    pullDir: 'up',
    effortSaving: true,
    rule: 'F = G / 2，s = 2h',
    summary: '随重物一起上下移动，2 股绳共同承重：省一半力，费一倍距离，需向上拉。',
  },
  block2: {
    id: 'block2',
    name: '二股滑轮组',
    shortName: '2股滑轮组',
    icon: '⛓️',
    ropeSegments: 2,
    fixedWheels: 1,
    movableWheels: 1,
    directionChanged: true,
    pullDir: 'down',
    effortSaving: true,
    rule: 'F = G / 2，s = 2h',
    summary: '1 定 1 动组成 2 股承重绳：既省一半力，又能改变用力方向向下拉！',
  },
  block3: {
    id: 'block3',
    name: '三股滑轮组',
    shortName: '3股滑轮组',
    icon: '🏗️',
    ropeSegments: 3,
    fixedWheels: 2,
    movableWheels: 1,
    directionChanged: true,
    pullDir: 'down',
    effortSaving: true,
    rule: 'F = G / 3，s = 3h',
    summary: '3 股绳共同分担重物：拉力只需重物的 1/3，但拉绳距离变为上升高度的 3 倍！',
  },
  block4: {
    id: 'block4',
    name: '四股滑轮组',
    shortName: '4股滑轮组',
    icon: '🚀',
    ropeSegments: 4,
    fixedWheels: 2,
    movableWheels: 2,
    directionChanged: true,
    pullDir: 'down',
    effortSaving: true,
    rule: 'F = G / 4，s = 4h',
    summary: '4 股绳共同分担重物：拉力降为重物的 1/4，拉绳距离增为 4 倍，省力必费距离！',
  },
};

export const PULLEY_ORDER = ['fixed', 'movable', 'block2', 'block3', 'block4'];

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizeWeights(weights) {
  if (!Array.isArray(weights)) return [];
  const list = [];
  for (const w of weights) {
    if (!w || typeof w !== 'object') continue;
    const pos = Number(w.pos);
    const massN = Number(w.massN);
    if (!Number.isFinite(pos) || !Number.isFinite(massN) || massN <= 0) continue;
    list.push({
      ...w,
      pos: clamp(pos, BEAM_MIN_POS, BEAM_MAX_POS),
      massN: round4(massN),
    });
  }
  return list;
}

/**
 * 评估杠杆物理状态。
 * - 杠杆刻度范围为 0..10，支点 fulcrumPos 可在 0..10 间移动（默认 5）。
 * - 每个钩码 { pos, massN } 产生精确力矩 massN * (pos - fulcrumPos)。
 * - 返回左右力矩、净力矩、倾斜角、平衡状态、杠杆类型与机械利益（省力倍数）。
 */
export function evaluateLever({ fulcrumPos = DEFAULT_FULCRUM_POS, weights = [] } = {}) {
  const rawFulcrum = Number(fulcrumPos);
  const fPos = Number.isFinite(rawFulcrum)
    ? clamp(rawFulcrum, BEAM_MIN_POS, BEAM_MAX_POS)
    : DEFAULT_FULCRUM_POS;

  const list = normalizeWeights(weights);

  let leftTorque = 0;
  let rightTorque = 0;
  let leftMassN = 0;
  let rightMassN = 0;

  const loadItems = [];
  const effortItems = [];
  const leftItems = [];
  const rightItems = [];

  for (const w of list) {
    const delta = w.pos - fPos;
    const arm = Math.abs(delta);
    const torque = w.massN * arm;
    if (delta < 0) {
      leftTorque += torque;
      leftMassN += w.massN;
      leftItems.push({ ...w, arm, torque });
    } else if (delta > 0) {
      rightTorque += torque;
      rightMassN += w.massN;
      rightItems.push({ ...w, arm, torque });
    }

    if (w.role === 'load') {
      loadItems.push({ ...w, arm, torque });
    } else if (w.role === 'effort') {
      effortItems.push({ ...w, arm, torque });
    }
  }

  leftTorque = round4(leftTorque);
  rightTorque = round4(rightTorque);
  leftMassN = round4(leftMassN);
  rightMassN = round4(rightMassN);

  const netTorque = round4(rightTorque - leftTorque);
  const balanced = Math.abs(netTorque) < 1e-6;

  // 平滑物理倾斜角（度）：正值向右沉，负值向左沉，平衡时精确为 0
  const tiltAngleDeg = balanced
    ? 0
    : round4(clamp((Math.atan(netTorque / 12) / (Math.PI / 2)) * 20, -18, 18));

  // 计算有效阻力臂与动力臂（优先使用显式 role，其次使用 fixed 标志，最后默认左侧=阻力、右侧=动力）
  let effectiveLoadItems = loadItems;
  let effectiveEffortItems = effortItems;

  if (effectiveLoadItems.length === 0 && effectiveEffortItems.length === 0) {
    const fixedOnes = list.filter((w) => w.fixed && w.pos !== fPos);
    const freeOnes = list.filter((w) => !w.fixed && w.pos !== fPos);
    if (fixedOnes.length > 0 && freeOnes.length > 0) {
      effectiveLoadItems = fixedOnes.map((w) => ({
        ...w,
        arm: Math.abs(w.pos - fPos),
        torque: w.massN * Math.abs(w.pos - fPos),
      }));
      effectiveEffortItems = freeOnes.map((w) => ({
        ...w,
        arm: Math.abs(w.pos - fPos),
        torque: w.massN * Math.abs(w.pos - fPos),
      }));
    } else {
      effectiveLoadItems = leftItems;
      effectiveEffortItems = rightItems;
    }
  } else if (effectiveLoadItems.length > 0 && effectiveEffortItems.length === 0) {
    effectiveEffortItems = rightItems.filter((w) => w.role !== 'load');
  } else if (effectiveEffortItems.length > 0 && effectiveLoadItems.length === 0) {
    effectiveLoadItems = leftItems.filter((w) => w.role !== 'effort');
  }

  const calcWeightedArm = (items) => {
    const totalM = items.reduce((sum, item) => sum + item.massN, 0);
    if (totalM <= 0) return null;
    const totalT = items.reduce((sum, item) => sum + item.massN * item.arm, 0);
    return totalT / totalM;
  };

  let loadArm = calcWeightedArm(effectiveLoadItems);
  let effortArm = calcWeightedArm(effectiveEffortItems);

  // 若一侧尚未挂钩码，则用对应木杆端到支点的几何臂长作为参考
  if (loadArm === null) loadArm = Math.max(0.0001, fPos - BEAM_MIN_POS);
  if (effortArm === null) effortArm = Math.max(0.0001, BEAM_MAX_POS - fPos);

  loadArm = round4(loadArm);
  effortArm = round4(effortArm);

  let mechanicalAdvantage = 1;
  if (loadArm > 0) {
    mechanicalAdvantage = round4(effortArm / loadArm);
  }

  let leverType = 'equalArm';
  if (Math.abs(effortArm - loadArm) < 1e-4) {
    leverType = 'equalArm';
    mechanicalAdvantage = 1;
  } else if (effortArm > loadArm) {
    leverType = 'effortSaving';
  } else {
    leverType = 'effortCostly';
  }

  return {
    fulcrumPos: fPos,
    leftTorque,
    rightTorque,
    netTorque,
    tiltAngleDeg,
    balanced,
    leftMassN,
    rightMassN,
    loadArm,
    effortArm,
    leverType,
    mechanicalAdvantage,
  };
}

/**
 * 计算机械利益（省力倍数）：MA = F阻力 / F动力。
 */
export function computeMechanicalAdvantage(loadForceN, effortForceN) {
  const load = Number(loadForceN);
  const effort = Number(effortForceN);
  if (!Number.isFinite(load) || !Number.isFinite(effort) || load < 0 || effort <= 0) {
    return 0;
  }
  return round4(load / effort);
}

/**
 * 评估滑轮与滑轮组物理状态。
 * - 理想模式（realPhysics = false，默认）：严格遵循理想机械功守恒 F × s = G × h，η = 100%。
 * - 真实物理模式（realPhysics = true）：计入动滑轮自重 G_动 与绳轴摩擦 f，
 *   F = (G_物 + G_动) / n + f，W_有用 = G_物·h，W_总 = F·s，η = W_有用 / W_总 < 100%。
 */
export function evaluatePulley({
  loadN = 12,
  pulleyType = 'fixed',
  liftHeightM = 0,
  realPhysics = false,
  movablePulleyWeightN = REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
  frictionCoeff = REAL_PULLEY_DEFAULTS.frictionCoeff,
} = {}) {
  const cfg = PULLEY_CONFIGS[pulleyType] || PULLEY_CONFIGS.fixed;
  const load = Math.max(0, Number.isFinite(Number(loadN)) ? Number(loadN) : 0);
  const height = Math.max(0, Number.isFinite(Number(liftHeightM)) ? Number(liftHeightM) : 0);
  const useReal = Boolean(realPhysics);

  const ropeSegments = cfg.ropeSegments;
  const totalWheels = cfg.fixedWheels + cfg.movableWheels;
  const idealPullForceN = round4(load / ropeSegments);
  const pullDistanceM = round4(height * ropeSegments);

  const unitMovableWeight = Math.max(
    0,
    Number.isFinite(Number(movablePulleyWeightN))
      ? Number(movablePulleyWeightN)
      : REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
  );
  const mu = clamp(
    Number.isFinite(Number(frictionCoeff))
      ? Number(frictionCoeff)
      : REAL_PULLEY_DEFAULTS.frictionCoeff,
    0,
    0.4,
  );

  const movableWeightN = useReal ? round4(cfg.movableWheels * unitMovableWeight) : 0;
  const frictionForceN = useReal && (load > 0 || movableWeightN > 0)
    ? round4(mu * ((load + movableWeightN) * 0.25 + totalWheels * 1.5))
    : 0;

  const pullForceN = useReal
    ? round4((load + movableWeightN) / ropeSegments + frictionForceN)
    : idealPullForceN;

  const usefulWorkJ = round4(load * height);
  const pulleyExtraWorkJ = round4(movableWeightN * height);
  const frictionExtraWorkJ = round4(frictionForceN * pullDistanceM);
  const totalWorkJ = round4(pullForceN * pullDistanceM);
  const extraWorkJ = useReal ? round4(Math.max(0, totalWorkJ - usefulWorkJ)) : 0;

  const efficiency = !useReal
    ? 1
    : (load > 0 && pullForceN > 0
      ? round4(clamp(load / (pullForceN * ropeSegments), 0, 1))
      : 0);
  const efficiencyPct = round4(efficiency * 100);

  const idealMA = ropeSegments;
  const actualMA = pullForceN > 0 ? computeMechanicalAdvantage(load, pullForceN) : 0;

  return {
    pulleyType: cfg.id,
    name: cfg.name,
    shortName: cfg.shortName,
    ropeSegments,
    fixedWheels: cfg.fixedWheels,
    movableWheels: cfg.movableWheels,
    loadN: round4(load),
    liftHeightM: round4(height),
    realPhysics: useReal,
    idealPullForceN,
    movableWeightN,
    frictionCoeff: useReal ? round4(mu) : 0,
    frictionForceN,
    pullForceN,
    pullDistanceM,
    directionChanged: cfg.directionChanged,
    pullDir: cfg.pullDir,
    effortSaving: cfg.effortSaving,
    idealMA,
    actualMA,
    mechanicalAdvantage: useReal ? actualMA : ropeSegments,
    workJ: usefulWorkJ,
    pullWorkJ: totalWorkJ,
    usefulWorkJ,
    extraWorkJ,
    pulleyExtraWorkJ,
    frictionExtraWorkJ,
    totalWorkJ,
    efficiency,
    efficiencyPct,
  };
}

/**
 * 显式评估真实滑轮效率（默认开启 realPhysics: true）。
 */
export function evaluatePulleyEfficiency(params = {}) {
  return evaluatePulley({
    realPhysics: true,
    ...params,
  });
}

/**
 * 评估三类生活杠杆实物工具的受力、力臂、省力倍数与行程比。
 */
export function evaluateLeverTool(toolId = 'crowbar', {
  loadN,
  effortArmCm,
  loadArmCm,
  squeezeFrac = 0,
} = {}) {
  const tool = LEVER_CLASS_TOOLS.find((t) => t.id === toolId) || LEVER_CLASS_TOOLS[0];
  const rawLoad = Number.isFinite(Number(loadN)) ? Number(loadN) : tool.defaultLoadN;
  const safeLoadN = round4(clamp(rawLoad, tool.minLoadN, tool.maxLoadN));

  const rawLoadArm = Number.isFinite(Number(loadArmCm)) ? Number(loadArmCm) : tool.loadArmCm;
  const safeLoadArmCm = round4(Math.max(1, rawLoadArm));

  let rawEffortArm = Number.isFinite(Number(effortArmCm)) ? Number(effortArmCm) : tool.effortArmCm;
  rawEffortArm = clamp(rawEffortArm, tool.minEffortArmCm, tool.maxEffortArmCm);
  // 严格遵守三类杠杆几何约束：二类杠杆 L1 > L2，三类杠杆 L1 < L2
  if (tool.leverClass === 2 && rawEffortArm <= safeLoadArmCm) {
    rawEffortArm = safeLoadArmCm + 1;
  } else if (tool.leverClass === 3 && rawEffortArm >= safeLoadArmCm) {
    rawEffortArm = Math.max(1, safeLoadArmCm - 1);
  }
  const safeEffortArmCm = round4(rawEffortArm);

  const mechanicalAdvantage = round4(safeEffortArmCm / safeLoadArmCm);
  const effortForceN = round4((safeLoadN * safeLoadArmCm) / safeEffortArmCm);
  const distanceRatio = round4(safeLoadArmCm / safeEffortArmCm);

  let leverType = 'equalArm';
  if (Math.abs(mechanicalAdvantage - 1) < 1e-3) {
    leverType = 'equalArm';
  } else if (mechanicalAdvantage > 1) {
    leverType = 'effortSaving';
  } else {
    leverType = 'effortCostly';
  }

  const squeeze = clamp(Number.isFinite(Number(squeezeFrac)) ? Number(squeezeFrac) : 0, 0, 1);
  // 旋转角（弧度）用于估算实际挤压/撬起行程与功
  const maxAngleRad = tool.leverClass === 3 ? 0.35 : 0.25;
  const angleRad = squeeze * maxAngleRad;
  const strokeLoadCm = round4(safeLoadArmCm * angleRad);
  const strokeEffortCm = round4(safeEffortArmCm * angleRad);
  const loadTorqueNm = round4(safeLoadN * (safeLoadArmCm / 100));
  const effortTorqueNm = round4(effortForceN * (safeEffortArmCm / 100));
  const usefulWorkJ = round4(safeLoadN * (strokeLoadCm / 100));
  const totalWorkJ = round4(effortForceN * (strokeEffortCm / 100));

  return {
    tool,
    toolId: tool.id,
    name: tool.name,
    leverClass: tool.leverClass,
    className: tool.className,
    arrangement: tool.arrangement,
    loadN: safeLoadN,
    effortForceN,
    loadArmCm: safeLoadArmCm,
    effortArmCm: safeEffortArmCm,
    mechanicalAdvantage,
    distanceRatio,
    leverType,
    loadTorqueNm,
    effortTorqueNm,
    squeezeFrac: round4(squeeze),
    strokeLoadCm,
    strokeEffortCm,
    usefulWorkJ,
    extraWorkJ: 0,
    totalWorkJ,
    efficiencyPct: 100,
  };
}

/**
 * 计算杠杆「动力臂 L1 vs 平衡所需动力 F1」反比例双曲线采样点：F1 = (F2 * L2) / L1。
 */
export function computeLeverForceCurve({
  loadN = 12,
  loadArm = 2,
  minEffortArm = 1,
  maxEffortArm = 8,
  step = 0.5,
} = {}) {
  const safeLoad = Math.max(0, Number.isFinite(Number(loadN)) ? Number(loadN) : 12);
  const safeLoadArm = Math.max(0.1, Number.isFinite(Number(loadArm)) ? Number(loadArm) : 2);
  const minArm = Math.max(0.25, Number.isFinite(Number(minEffortArm)) ? Number(minEffortArm) : 1);
  const maxArm = Math.max(minArm + 0.5, Number.isFinite(Number(maxEffortArm)) ? Number(maxEffortArm) : 8);
  const safeStep = Math.max(0.1, Number.isFinite(Number(step)) ? Number(step) : 0.5);

  const loadTorque = round4(safeLoad * safeLoadArm);
  const points = [];
  for (let arm = minArm; arm <= maxArm + 1e-6 && points.length < 120; arm += safeStep) {
    const cleanArm = round4(arm);
    const requiredForceN = round4(loadTorque / cleanArm);
    const mechanicalAdvantage = round4(cleanArm / safeLoadArm);
    points.push({
      effortArm: cleanArm,
      requiredForceN,
      mechanicalAdvantage,
      loadTorque,
    });
  }
  return points;
}

/**
 * 计算滑轮承重绳段数 n (1..4) 与所需拉力 F、拉绳距离 s、效率 η 的对比采样点。
 */
export function computePulleyComparisonCurve({
  loadN = 12,
  liftHeightM = 2,
  realPhysics = false,
  movablePulleyWeightN = REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
  frictionCoeff = REAL_PULLEY_DEFAULTS.frictionCoeff,
} = {}) {
  const compareOrder = ['fixed', 'block2', 'block3', 'block4'];
  return compareOrder.map((type) => {
    const res = evaluatePulley({
      loadN,
      pulleyType: type,
      liftHeightM,
      realPhysics,
      movablePulleyWeightN,
      frictionCoeff,
    });
    return {
      ropeSegments: res.ropeSegments,
      pulleyType: res.pulleyType,
      name: res.shortName,
      pullForceN: res.pullForceN,
      idealPullForceN: res.idealPullForceN,
      pullDistanceM: res.pullDistanceM,
      efficiencyPct: res.efficiencyPct,
      usefulWorkJ: res.usefulWorkJ,
      totalWorkJ: res.totalWorkJ,
      extraWorkJ: res.extraWorkJ,
      actualMA: res.actualMA,
    };
  });
}

/**
 * 计算杠杆实验台的功与力矩遥测（按标准 1 格 = 10 cm = 0.10 m、虚位移 Δθ = 0.5 rad）。
 */
export function computeLeverWorkMetrics(leverEval, { virtualAngleRad = 0.5 } = {}) {
  const ev = leverEval || evaluateLever();
  const mPerNotch = LEVER_NOTCH_CM / 100;
  const angle = Math.max(0.05, Number(virtualAngleRad) || 0.5);
  const loadTorqueNm = round4(ev.leftTorque * mPerNotch);
  const effortTorqueNm = round4(ev.rightTorque * mPerNotch);
  const usefulWorkJ = round4(loadTorqueNm * angle);
  const totalWorkJ = ev.rightTorque > 0
    ? round4(effortTorqueNm * angle)
    : usefulWorkJ;
  return {
    notchCm: LEVER_NOTCH_CM,
    loadTorqueNm,
    effortTorqueNm,
    usefulWorkJ,
    extraWorkJ: 0,
    totalWorkJ,
    efficiencyPct: ev.leftTorque > 0 || ev.rightTorque > 0 ? 100 : 0,
  };
}

/**
 * 校验实验状态是否满足关卡目标。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return {
      passed: false,
      reason: 'invalid',
      feedback: '实验数据尚未准备好，请重试。',
      details: {},
    };
  }

  const goal = level.goal;
  const mode = level.mode || labState.mode || 'lever';

  if (mode === 'lever') {
    const weights = normalizeWeights(labState.weights ?? level.initialState?.weights ?? []);
    const fulcrumPos = labState.fulcrumPos ?? level.initialState?.fulcrumPos ?? DEFAULT_FULCRUM_POS;
    const lever = evaluateLever({ fulcrumPos, weights });
    const userWeights = weights.filter((w) => !w.fixed);
    const effortWeights = weights.filter((w) => w.role === 'effort' || (!w.fixed && w.pos > lever.fulcrumPos));

    const details = {
      mode: 'lever',
      lever,
      userWeightCount: userWeights.length,
      effortWeightCount: effortWeights.length,
    };

    if (goal.minUserWeights !== undefined && userWeights.length < goal.minUserWeights) {
      return {
        passed: false,
        reason: 'minUserWeights',
        feedback: `还需要再挂上至少 ${goal.minUserWeights} 个钩码来凑齐力矩哦（当前挂了 ${userWeights.length} 个）！`,
        details,
      };
    }

    if (goal.minEffortWeights !== undefined && effortWeights.length < goal.minEffortWeights) {
      return {
        passed: false,
        reason: 'minEffortWeights',
        feedback: '右侧还没有挂上足够的钩码，请先从砝码盘选一个钩码挂到木杆上吧！',
        details,
      };
    }

    if (goal.maxEffortWeights !== undefined && userWeights.length > goal.maxEffortWeights) {
      return {
        passed: false,
        reason: 'maxEffortWeights',
        feedback: `这一关最多只能挂 ${goal.maxEffortWeights} 个钩码哦，试着取下多余的钩码，靠调整位置来平衡吧！`,
        details,
      };
    }

    if (goal.requireBalanced) {
      const hasBothSides = lever.leftTorque > 0 && lever.rightTorque > 0;
      if (!hasBothSides || !lever.balanced) {
        const heavierSide = lever.netTorque < 0 ? '左侧' : '右侧';
        const diff = Math.abs(lever.netTorque);
        return {
          passed: false,
          reason: 'notBalanced',
          feedback: `杠杆还没有水平平衡哦！目前${heavierSide}力矩更大（左 ${lever.leftTorque} vs 右 ${lever.rightTorque}，相差 ${round4(diff)}），继续调节钩码位置或支点吧！`,
          details,
        };
      }
    }

    if (goal.requiredLeverType && lever.leverType !== goal.requiredLeverType) {
      const wantInfo = LEVER_TYPE_INFO[goal.requiredLeverType];
      const currInfo = LEVER_TYPE_INFO[lever.leverType];
      return {
        passed: false,
        reason: 'leverType',
        feedback: `杠杆虽然平了，但现在是「${currInfo.name}」（${currInfo.rule}），本关需要搭出「${wantInfo.name}」（${wantInfo.rule}）哦！`,
        details,
      };
    }

    if (
      goal.minMechanicalAdvantage !== undefined
      && lever.mechanicalAdvantage < goal.minMechanicalAdvantage - 1e-4
    ) {
      return {
        passed: false,
        reason: 'mechanicalAdvantage',
        feedback: `现在省力倍数是 ${lever.mechanicalAdvantage.toFixed(1)} 倍，还没达到 ${goal.minMechanicalAdvantage} 倍以上！把支点再移近重物或把钩码挂远一点试试！`,
        details,
      };
    }

    if (goal.requiredChoice) {
      const choice = labState.selectedChoice || '';
      if (!choice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '杠杆已经调得非常完美啦！别忘了在下方选出正确的科学结论哦！',
          details,
        };
      }
      if (choice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '杠杆装置搭对了，但科学结论选错了哦！对照画面里的动力臂和阻力臂再想一想！',
          details,
        };
      }
    }

    return {
      passed: true,
      reason: 'ok',
      feedback: level.winMessage || '实验成功！你精准掌握了杠杆平衡原理！',
      details,
    };
  }

  // ================= 滑轮关卡评估 =================
  const loadN = labState.loadN ?? level.initialState?.loadN ?? 12;
  const pulleyType = labState.pulleyType ?? level.initialState?.pulleyType ?? 'fixed';
  const liftHeightM = labState.liftHeightM ?? level.initialState?.liftHeightM ?? 0;
  const pulley = evaluatePulley({ loadN, pulleyType, liftHeightM });

  const details = {
    mode: 'pulley',
    pulley,
  };

  if (goal.maxPullForceN !== undefined && pulley.pullForceN > goal.maxPullForceN + 1e-4) {
    return {
      passed: false,
      reason: 'overload',
      feedback: `当前「${pulley.name}」需要 ${pulley.pullForceN}N 的拉力，超过了测力计 ${goal.maxPullForceN}N 的安全量程！换一个更省力的滑轮组合吧！`,
      details,
    };
  }

  if (goal.requireDirectionChanged && !pulley.directionChanged) {
    return {
      passed: false,
      reason: 'direction',
      feedback: `「${pulley.name}」需要向上拉绳子，没法站在地面顺手向下拉！换一种能改变用力方向的滑轮装置试试！`,
      details,
    };
  }

  if (goal.requiredPulleyType && pulley.pulleyType !== goal.requiredPulleyType) {
    return {
      passed: false,
      reason: 'pulleyType',
      feedback: '滑轮装置类型还不完全符合任务要求，再切换看看吧！',
      details,
    };
  }

  if (goal.minLiftHeightM !== undefined && pulley.liftHeightM < goal.minLiftHeightM - 1e-4) {
    return {
      passed: false,
      reason: 'notLifted',
      feedback: `装置选得很合适（拉力 ${pulley.pullForceN}N）！快拉动弹簧测力计，把吊篮升到 ${goal.minLiftHeightM}m 高的树屋平台吧（当前 ${pulley.liftHeightM.toFixed(1)}m）！`,
      details,
    };
  }

  if (goal.requiredChoice) {
    const choice = labState.selectedChoice || '';
    if (!choice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '小动物已经安全登上树屋啦！最后在下方选出正确的滑轮科学规律吧！',
        details,
      };
    }
    if (choice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '起吊成功，但科学规律选错了哦！对比一下刚才的拉力读数和拉绳距离再选一次！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '起吊大成功！你真是一位小小机械工程师！',
    details,
  };
}

export function calculateStars(wrongAttempts, hintsUsed) {
  const wrongs = Math.max(0, Number(wrongAttempts) || 0);
  const hints = Math.max(0, Number(hintsUsed) || 0);
  if (wrongs === 0 && hints === 0) return 3;
  if (wrongs <= 1 && hints <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Math.floor(Number(v));
    if (
      Number.isInteger(id)
      && id >= 1
      && id <= totalLevels
      && Number.isFinite(stars)
      && stars >= 1
    ) {
      clean[id] = Math.min(3, stars);
    }
  }
  return clean;
}
