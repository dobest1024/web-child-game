// 热传导与保温实验室 (heat-transfer-lab) - 纯物理热传导/热对流/热辐射与保温核心引擎（零 DOM）

export const GRAVITY = 9.8; // m/s²
export const AMBIENT_TEMP_C = 20; // 标准室温 20℃
export const HOT_END_TEMP_C = 120; // 酒精灯加热端稳态温度 120℃
export const WAX_MELT_TEMP_C = 55; // 固定火柴的石蜡熔点 55℃
export const DEFAULT_MATCH_POSITIONS = [0.28, 0.54, 0.80]; // 导热棒上 3 根火柴的归一化位置

export const THERMOS_START_TEMP_C = 90; // 保温实验热水初始温度 90℃
export const THERMOS_DURATION_MIN = 10; // 保温实验计时 10 分钟
export const SOLAR_START_TEMP_C = 20; // 太阳吸热实验初始水温 20℃
export const SOLAR_DURATION_MIN = 10; // 太阳吸热计时 10 分钟

export const AIR_DENSITY_20C = 1.204; // 20℃ 标准空气密度 kg/m³
export const BALLOON_VOLUME_M3 = 1.0; // 实验热气球气囊容积 1.0 m³
export const BALLOON_MASS_KG = 0.16; // 实验热气球球皮与吊篮总质量 0.16 kg
export const BALLOON_CLOUD_ALTITUDE_M = 80; // 云层高度阈值 80 m
export const BALLOON_MAX_ALTITUDE_M = 120; // 画布最大升空高度 120 m

export const MATERIALS = {
  copper: {
    id: 'copper',
    name: '紫铜',
    shortName: '紫铜',
    emoji: '🟧',
    k: 400, // W/(m·K)
    category: 'good',
    categoryLabel: '热的良导体',
    color: '#d97745',
    highlight: '#fdba74',
    stroke: '#9a3412',
    desc: '导热本领超强的金属，常用于散热片与锅底',
  },
  aluminum: {
    id: 'aluminum',
    name: '铝',
    shortName: '铝',
    emoji: '⬜',
    k: 237,
    category: 'good',
    categoryLabel: '热的良导体',
    color: '#cbd5e1',
    highlight: '#f8fafc',
    stroke: '#64748b',
    desc: '轻巧且导热很快的金属，常见于散热器与炊具',
  },
  iron: {
    id: 'iron',
    name: '铁',
    shortName: '铁',
    emoji: '⬛',
    k: 80,
    category: 'good',
    categoryLabel: '热的良导体',
    color: '#64748b',
    highlight: '#94a3b8',
    stroke: '#334155',
    desc: '坚固耐用的金属导体，导热速度慢于紫铜与铝',
  },
  glass: {
    id: 'glass',
    name: '玻璃',
    shortName: '玻璃',
    emoji: '🩵',
    k: 1.1,
    category: 'poor',
    categoryLabel: '热的不良导体',
    color: '#bae6fd',
    highlight: '#e0f2fe',
    stroke: '#0284c7',
    desc: '非金属固体，传热很慢，属于热的不良导体',
  },
  wood: {
    id: 'wood',
    name: '木头',
    shortName: '木头',
    emoji: '🪵',
    k: 0.15,
    category: 'poor',
    categoryLabel: '热的不良导体',
    color: '#b87a43',
    highlight: '#deb182',
    stroke: '#78350f',
    desc: '内部含微小空气孔隙，隔热本领极强，常做隔热锅柄',
  },
};

export const MATERIAL_ORDER = ['copper', 'aluminum', 'iron', 'glass', 'wood'];

export const CUP_MATERIALS = {
  metal: {
    id: 'metal',
    name: '单层金属杯',
    shortName: '金属杯',
    emoji: '🥫',
    baseConduction: 0.048,
    baseRadiation: 0.018,
    color: '#94a3b8',
    stroke: '#475569',
    desc: '金属导热极快，散热迅猛但保温弱',
  },
  glass: {
    id: 'glass',
    name: '玻璃杯',
    shortName: '玻璃杯',
    emoji: '🥛',
    baseConduction: 0.026,
    baseRadiation: 0.018,
    color: '#bae6fd',
    stroke: '#0284c7',
    desc: '玻璃属于热的不良导体，导热明显慢于金属',
  },
  ceramic: {
    id: 'ceramic',
    name: '厚陶瓷杯',
    shortName: '陶瓷杯',
    emoji: '☕',
    baseConduction: 0.020,
    baseRadiation: 0.018,
    color: '#fef3c7',
    stroke: '#b45309',
    desc: '杯壁较厚且为不良导体，保温能力优于薄玻璃',
  },
  vacuum: {
    id: 'vacuum',
    name: '双层真空胆',
    shortName: '真空胆',
    emoji: '🧪',
    baseConduction: 0.010,
    baseRadiation: 0.018,
    color: '#e2e8f0',
    stroke: '#334155',
    desc: '双层夹层抽成真空，几乎切断杯壁的热传导与对流',
  },
};

export const WRAP_MATERIALS = {
  none: {
    id: 'none',
    name: '无包裹',
    shortName: '裸杯',
    emoji: '🚫',
    factor: 1.0,
    color: 'transparent',
    desc: '杯壁直接暴露在空气中，热量自由散失',
  },
  paper: {
    id: 'paper',
    name: '报纸层',
    shortName: '报纸',
    emoji: '📰',
    factor: 0.62,
    color: '#e5e7eb',
    desc: '纸张与夹缝空气能减缓部分热传导',
  },
  cotton: {
    id: 'cotton',
    name: '厚棉布',
    shortName: '棉布',
    emoji: '🧶',
    factor: 0.36,
    color: '#fde68a',
    desc: '蓬松棉纤维锁住静止空气，是良好的隔热外套',
  },
  foam: {
    id: 'foam',
    name: '泡沫隔热层',
    shortName: '泡沫层',
    emoji: '🧽',
    factor: 0.22,
    color: '#f8fafc',
    desc: '内部布满封闭微气泡，隔绝热传导本领最强',
  },
};

export const SOLAR_COLORS = {
  black: {
    id: 'black',
    name: '黑色杯',
    shortName: '黑杯',
    emoji: '⚫',
    absorptivity: 0.92,
    fill: '#1e293b',
    highlight: '#475569',
    stroke: '#0f172a',
    desc: '深黑色几乎吸收全部太阳辐射能，升温最快',
  },
  blue: {
    id: 'blue',
    name: '深蓝杯',
    shortName: '深蓝',
    emoji: '🔵',
    absorptivity: 0.70,
    fill: '#1d4ed8',
    highlight: '#60a5fa',
    stroke: '#1e3a8a',
    desc: '深蓝色吸收较多热辐射，升温较快',
  },
  red: {
    id: 'red',
    name: '红色杯',
    shortName: '红杯',
    emoji: '🔴',
    absorptivity: 0.56,
    fill: '#dc2626',
    highlight: '#f87171',
    stroke: '#991b1b',
    desc: '中等明度，吸热速度居中',
  },
  white: {
    id: 'white',
    name: '白色杯',
    shortName: '白杯',
    emoji: '⚪',
    absorptivity: 0.24,
    fill: '#f8fafc',
    highlight: '#ffffff',
    stroke: '#94a3b8',
    desc: '浅白色能反射大部分可见光与热辐射，升温很慢',
  },
  silver: {
    id: 'silver',
    name: '银色镜面杯',
    shortName: '银杯',
    emoji: '🪞',
    absorptivity: 0.12,
    fill: '#e2e8f0',
    highlight: '#ffffff',
    stroke: '#64748b',
    desc: '光亮银面反射绝大部分热辐射，升温最慢',
  },
};

export const SOLAR_COLOR_ORDER = ['black', 'blue', 'red', 'white', 'silver'];

function roundTo(val, decimals = 2) {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 互补误差函数 erfc(x)，Abramowitz & Stegun 7.1.26 有理逼近（误差 < 1.5e-7），
 * 用于 1D 热扩散方程的精确解析解。
 */
export function erfc(x) {
  if (!Number.isFinite(x) || x <= 0) return 1;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (
    0.254829592 + t * (
      -0.284496736 + t * (
        1.421413741 + t * (
          -1.453152027 + t * 1.061405429
        )
      )
    )
  );
  return poly * Math.exp(-x * x);
}

/**
 * 将温度 (℃) 映射为逼真的红外热成像伪彩色（蓝 → 青 → 黄 → 橙 → 红白）。
 */
export function tempToThermalRGB(tempC, minTemp = 20, maxTemp = 120) {
  const norm = clamp((Number(tempC) - minTemp) / Math.max(1, maxTemp - minTemp), 0, 1);
  // 5 锚点科学热成像色带：深蓝 -> 亮青 -> 柠檬黄 -> 炽橙 -> 炙红白
  const stops = [
    [0.00, 18, 42, 165],
    [0.25, 14, 185, 226],
    [0.52, 250, 224, 52],
    [0.78, 249, 102, 22],
    [1.00, 255, 48, 56],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, r0, g0, b0] = stops[i];
    const [t1, r1, g1, b1] = stops[i + 1];
    if (norm <= t1 || i === stops.length - 2) {
      const f = clamp((norm - t0) / Math.max(1e-6, t1 - t0), 0, 1);
      const r = Math.round(r0 + (r1 - r0) * f);
      const g = Math.round(g0 + (g1 - g0) * f);
      const b = Math.round(b0 + (b1 - b0) * f);
      return { r, g, b, css: `rgb(${r}, ${g}, ${b})`, norm: roundTo(norm, 3) };
    }
  }
  return { r: 255, g: 48, b: 56, css: 'rgb(255, 48, 56)', norm: 1 };
}

/**
 * 由导热系数 k (W/(m·K)) 换算归一化 1D 热扩散率（严格随 k 单调递增）。
 */
export function computeEffectiveDiffusivity(k) {
  const safeK = Math.max(0.01, Number(k) || 0.15);
  return 0.062 * Math.pow(safeK / 400, 0.85);
}

/**
 * 1D 热传导方程在归一化位置 pos ∈ [0, 1]、时间 t (秒) 处的瞬时温度。
 * 加热端从 ambientTempC 平滑升温至 hotEndTempC (20℃ → 120℃)。
 */
export function computeRodTempAt(pos, elapsedSec, diffusivity, ambientTempC = AMBIENT_TEMP_C, hotEndTempC = HOT_END_TEMP_C) {
  const t = Number(elapsedSec);
  if (!Number.isFinite(t) || t <= 0) return ambientTempC;
  const hotNow = ambientTempC + (hotEndTempC - ambientTempC) * (1 - Math.exp(-t / 0.5));
  const x = clamp(Number(pos) || 0, 0, 1);
  if (x <= 0) return hotNow;
  const z = x / (2 * Math.sqrt(Math.max(1e-9, diffusivity) * t));
  return ambientTempC + (hotNow - ambientTempC) * erfc(z);
}

/**
 * 精确求解火柴固定点位温度达到蜡熔点 waxMeltTempC 的掉落时间（秒）。
 * 与 computeRodTempAt 完全同源，保证严格有序：copper < aluminum < iron << glass < wood。
 */
export function solveMatchDropTime(pos, diffusivity, ambientTempC = AMBIENT_TEMP_C, hotEndTempC = HOT_END_TEMP_C, waxMeltTempC = WAX_MELT_TEMP_C) {
  if (waxMeltTempC <= ambientTempC) return 0;
  if (waxMeltTempC >= hotEndTempC) return Infinity;
  let lo = 0;
  let hi = 1;
  while (hi < 1e7 && computeRodTempAt(pos, hi, diffusivity, ambientTempC, hotEndTempC) < waxMeltTempC) {
    hi *= 2;
  }
  for (let i = 0; i < 38; i++) {
    const mid = (lo + hi) * 0.5;
    if (computeRodTempAt(pos, mid, diffusivity, ambientTempC, hotEndTempC) >= waxMeltTempC) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return roundTo(hi, 2);
}

/**
 * 1D 热传导多棒模拟：
 * 计算各导热棒温度分布、蜡粘火柴的精确熔化掉落时间与当前掉落状态。
 */
export function simulateConductionRods({
  materials = MATERIAL_ORDER,
  elapsedSec = 15,
  burnerOn = true,
  ambientTempC = AMBIENT_TEMP_C,
  hotEndTempC = HOT_END_TEMP_C,
  waxMeltTempC = WAX_MELT_TEMP_C,
  matchPositions = DEFAULT_MATCH_POSITIONS,
  numNodes = 16,
} = {}) {
  const matIds = (Array.isArray(materials) && materials.length > 0 ? materials : MATERIAL_ORDER)
    .filter((id) => Boolean(MATERIALS[id]));
  const safeTime = Math.max(0, Number(elapsedSec) || 0);
  const activeTime = burnerOn ? safeTime : 0;
  const nodeCount = Math.max(4, Math.floor(Number(numNodes) || 16));
  const positions = Array.isArray(matchPositions) && matchPositions.length > 0
    ? matchPositions
    : DEFAULT_MATCH_POSITIONS;

  const rods = matIds.map((id) => {
    const mat = MATERIALS[id];
    const diffusivity = computeEffectiveDiffusivity(mat.k);

    const nodeTemps = [];
    for (let i = 0; i < nodeCount; i++) {
      const x = i / (nodeCount - 1);
      const temp = computeRodTempAt(x, activeTime, diffusivity, ambientTempC, hotEndTempC);
      nodeTemps.push(roundTo(temp, 1));
    }

    const matches = positions.map((pos, index) => {
      const dropTimeSec = solveMatchDropTime(pos, diffusivity, ambientTempC, hotEndTempC, waxMeltTempC);
      const tempC = roundTo(computeRodTempAt(pos, activeTime, diffusivity, ambientTempC, hotEndTempC), 1);
      const dropped = Boolean(burnerOn && safeTime >= dropTimeSec);
      const waxMeltProgress = clamp((tempC - ambientTempC) / Math.max(1, waxMeltTempC - ambientTempC), 0, 1);
      return {
        index,
        position: pos,
        tempC,
        dropTimeSec,
        dropped,
        waxMeltProgress: roundTo(waxMeltProgress, 3),
      };
    });

    const droppedCount = matches.filter((m) => m.dropped).length;
    const tipTempC = nodeTemps[nodeTemps.length - 1];
    // 炒锅握柄测温点（距离锅身 0.25 位置，能清晰体现金属滚烫 vs 玻璃微热 vs 木头冰凉）
    const gripTempC = roundTo(computeRodTempAt(0.25, activeTime, diffusivity, ambientTempC, hotEndTempC), 1);
    const safetyLevel = gripTempC >= 52 ? 'burn' : (gripTempC >= 30 ? 'warm' : 'safe');

    return {
      id: mat.id,
      name: mat.name,
      shortName: mat.shortName,
      emoji: mat.emoji,
      k: mat.k,
      category: mat.category,
      categoryLabel: mat.categoryLabel,
      diffusivity,
      nodeTemps,
      matches,
      droppedCount,
      firstDropSec: matches[0]?.dropTimeSec ?? Infinity,
      allDroppedSec: matches[matches.length - 1]?.dropTimeSec ?? Infinity,
      hotEndTempC: nodeTemps[0],
      tipTempC,
      gripTempC,
      safetyLevel,
    };
  });

  const byId = Object.fromEntries(rods.map((r) => [r.id, r]));
  const fastestOrder = [...rods]
    .sort((a, b) => a.firstDropSec - b.firstDropSec)
    .map((r) => r.id);

  return {
    elapsedSec: roundTo(safeTime, 2),
    burnerOn: Boolean(burnerOn),
    ambientTempC,
    hotEndTempC,
    waxMeltTempC,
    rods,
    byId,
    fastestOrder,
  };
}

/**
 * 热对流（烧杯底部/顶部加热对比）与热气球热浮力物理模型：
 * - 烧杯底部加热：热水变轻上升、冷水变重下沉，形成强烈红蓝循环，整杯水快速均匀升温。
 * - 烧杯顶部加热：热水密度小滞留水面，难以向下形成对流，杯底几乎不升温。
 * - 热气球升力：遵循理想气体密度规律 ρ ∝ 1 / T_kelvin，热空气密度降低产生净向上浮力。
 */
export function computeConvection({
  heaterPos = 'bottom',
  elapsedSec = 25,
  ambientTempC = AMBIENT_TEMP_C,
  burnerPower = 0,
  innerTempC = null,
  balloonVolumeM3 = BALLOON_VOLUME_M3,
  balloonMassKg = BALLOON_MASS_KG,
} = {}) {
  const mode = heaterPos === 'bottom' || heaterPos === 'top' ? heaterPos : 'off';
  const t = Math.max(0, Number(elapsedSec) || 0);
  const amb = Number.isFinite(Number(ambientTempC)) ? Number(ambientTempC) : AMBIENT_TEMP_C;

  let topTempC = amb;
  let midTempC = amb;
  let bottomTempC = amb;
  let circulationStrength = 0;
  let heatingEfficiency = 0;
  let flowPattern = 'still';

  if (mode === 'bottom') {
    // 强对流循环：整体快速均匀升温，顶层略高于底层 3~5℃
    const progress = 1 - Math.exp(-t / 12);
    const bulkGain = 68 * progress;
    topTempC = amb + bulkGain + 3.2 * progress;
    midTempC = amb + bulkGain;
    bottomTempC = amb + bulkGain - 2.6 * progress;
    circulationStrength = roundTo(clamp(0.18 + 0.78 * (1 - Math.exp(-t / 5)), 0, 1), 3);
    heatingEfficiency = roundTo(clamp(0.88 + 0.08 * progress, 0, 1), 3);
    flowPattern = 'strong_loop';
  } else if (mode === 'top') {
    // 顶部滞留分层：水面迅速变热，杯底几乎无对流仅靠水的极弱热传导微升 1~3℃
    const topProgress = 1 - Math.exp(-t / 11);
    const midProgress = 1 - Math.exp(-t / 45);
    const botProgress = 1 - Math.exp(-t / 160);
    topTempC = amb + 64 * topProgress;
    midTempC = amb + 18 * midProgress;
    bottomTempC = amb + 5 * botProgress;
    circulationStrength = roundTo(clamp(0.06 * topProgress, 0, 0.12), 3);
    heatingEfficiency = roundTo(clamp(0.24 * topProgress, 0, 0.32), 3);
    flowPattern = 'top_stratified';
  }

  const avgTempC = (topTempC + midTempC + bottomTempC) / 3;
  const tempSpreadC = Math.abs(topTempC - bottomTempC);

  // 热气球热浮力（ρ = ρ0 * 293.15 / T_K）
  const safePower = clamp(Number(burnerPower) || 0, 0, 100);
  const resolvedInnerTempC = innerTempC !== null && innerTempC !== undefined && Number.isFinite(Number(innerTempC))
    ? Math.max(amb, Number(innerTempC))
    : amb + safePower * 1.05;

  const ambientTempK = amb + 273.15;
  const innerTempK = resolvedInnerTempC + 273.15;
  const ambientDensityKgM3 = AIR_DENSITY_20C * (293.15 / ambientTempK);
  const innerDensityKgM3 = AIR_DENSITY_20C * (293.15 / innerTempK);
  const densityRatio = innerDensityKgM3 / ambientDensityKgM3;

  const vol = Math.max(0.1, Number(balloonVolumeM3) || BALLOON_VOLUME_M3);
  const mass = Math.max(0.01, Number(balloonMassKg) || BALLOON_MASS_KG);
  const buoyantLiftN = Math.max(0, (ambientDensityKgM3 - innerDensityKgM3) * vol * GRAVITY);
  const payloadWeightN = mass * GRAVITY;
  const netLiftN = buoyantLiftN - payloadWeightN;
  const canLift = netLiftN > 0;

  // 理论起飞温度：使 (rho_amb - rho_in) * vol = mass
  const targetInnerDensity = ambientDensityKgM3 - mass / vol;
  const takeoffTempC = targetInnerDensity > 0
    ? (AIR_DENSITY_20C * 293.15 / targetInnerDensity) - 273.15
    : Infinity;

  const targetAltitudeM = canLift
    ? clamp((netLiftN / 1.18) * 100, 4, BALLOON_MAX_ALTITUDE_M)
    : 0;

  return {
    heaterPos: mode,
    elapsedSec: roundTo(t, 2),
    ambientTempC: roundTo(amb, 1),
    // 烧杯热对流指标
    topTempC: roundTo(topTempC, 1),
    midTempC: roundTo(midTempC, 1),
    bottomTempC: roundTo(bottomTempC, 1),
    avgTempC: roundTo(avgTempC, 1),
    tempSpreadC: roundTo(tempSpreadC, 1),
    circulationStrength,
    heatingEfficiency,
    flowPattern,
    // 热气球热浮力指标
    burnerPower: roundTo(safePower, 1),
    innerTempC: roundTo(resolvedInnerTempC, 1),
    ambientTempK: roundTo(ambientTempK, 2),
    innerTempK: roundTo(innerTempK, 2),
    ambientDensityKgM3: roundTo(ambientDensityKgM3, 4),
    innerDensityKgM3: roundTo(innerDensityKgM3, 4),
    densityRatio: roundTo(densityRatio, 4),
    buoyantLiftN: roundTo(buoyantLiftN, 3),
    payloadWeightN: roundTo(payloadWeightN, 3),
    netLiftN: roundTo(netLiftN, 3),
    canLift,
    takeoffTempC: roundTo(takeoffTempC, 1),
    targetAltitudeM: roundTo(targetAltitudeM, 1),
    aboveClouds: targetAltitudeM >= BALLOON_CLOUD_ALTITUDE_M,
  };
}

/**
 * 保温杯牛顿冷却模型（传导 + 对流 + 辐射三通道分解）：
 * T(t) = T_amb + (T_start - T_amb) * exp(-lossCoeff * t)
 * - cupMaterial + wrapMaterial 控制热传导散失
 * - hasLid 控制杯口热对流/蒸汽散失
 * - hasFoil 控制亮银色内壁反射热辐射
 */
export function simulateThermosCooling({
  cupMaterial = 'glass',
  wrapMaterial = 'none',
  hasLid = false,
  hasFoil = false,
  durationMin = THERMOS_DURATION_MIN,
  startTempC = THERMOS_START_TEMP_C,
  ambientTempC = AMBIENT_TEMP_C,
} = {}) {
  const cup = CUP_MATERIALS[cupMaterial] || CUP_MATERIALS.glass;

  // 兼容将 foil / foam_foil 直接传入 wrapMaterial 的调用方式
  let resolvedWrapId = wrapMaterial;
  let resolvedFoil = Boolean(hasFoil);
  if (wrapMaterial === 'foil') {
    resolvedWrapId = 'none';
    resolvedFoil = true;
  } else if (wrapMaterial === 'foam_foil') {
    resolvedWrapId = 'foam';
    resolvedFoil = true;
  }
  const wrap = WRAP_MATERIALS[resolvedWrapId] || WRAP_MATERIALS.none;

  const mins = Math.max(0, Number(durationMin) || 0);
  const tStart = Number.isFinite(Number(startTempC)) ? Number(startTempC) : THERMOS_START_TEMP_C;
  const tAmb = Number.isFinite(Number(ambientTempC)) ? Number(ambientTempC) : AMBIENT_TEMP_C;

  const conductionLoss = cup.baseConduction * wrap.factor;
  const convectionLoss = hasLid ? 0.005 : 0.045;
  const radiationLoss = resolvedFoil ? 0.003 : cup.baseRadiation;
  const lossCoeff = conductionLoss + convectionLoss + radiationLoss;

  const steps = Math.max(1, Math.ceil(mins));
  const curve = [];
  for (let m = 0; m <= steps; m++) {
    const t = Math.min(m, mins);
    const temp = tAmb + (tStart - tAmb) * Math.exp(-lossCoeff * t);
    curve.push({ min: roundTo(t, 2), tempC: roundTo(temp, 1) });
  }

  const finalTempExact = tAmb + (tStart - tAmb) * Math.exp(-lossCoeff * mins);
  const tempDropExact = tStart - finalTempExact;
  const maxDrop = Math.max(1, tStart - tAmb);
  const retainedRatio = clamp((finalTempExact - tAmb) / maxDrop, 0, 1);

  return {
    cupMaterial: cup.id,
    wrapMaterial: wrap.id,
    hasLid: Boolean(hasLid),
    hasFoil: resolvedFoil,
    durationMin: roundTo(mins, 2),
    startTempC: roundTo(tStart, 1),
    ambientTempC: roundTo(tAmb, 1),
    conductionLoss: roundTo(conductionLoss, 5),
    convectionLoss: roundTo(convectionLoss, 5),
    radiationLoss: roundTo(radiationLoss, 5),
    lossCoeff: roundTo(lossCoeff, 5),
    finalTempC: roundTo(finalTempExact, 1),
    tempDropC: roundTo(tempDropExact, 1),
    retainedRatio: roundTo(retainedRatio, 3),
    insulationScore: Math.round(retainedRatio * 100),
    curve,
  };
}

/**
 * 太阳热辐射吸热模型：深色吸热最强、白色/亮银色反射最多升温最慢。
 */
export function simulateSolarWarming({
  colorId = 'black',
  sunOn = true,
  durationMin = SOLAR_DURATION_MIN,
  startTempC = SOLAR_START_TEMP_C,
} = {}) {
  const color = SOLAR_COLORS[colorId] || SOLAR_COLORS.black;
  const mins = Math.max(0, Number(durationMin) || 0);
  const tStart = Number.isFinite(Number(startTempC)) ? Number(startTempC) : SOLAR_START_TEMP_C;

  const absorptivity = color.absorptivity;
  const reflectivity = roundTo(1 - absorptivity, 2);
  const maxGain = sunOn ? 36 * absorptivity : 0;

  const steps = Math.max(1, Math.ceil(mins));
  const curve = [];
  for (let m = 0; m <= steps; m++) {
    const t = Math.min(m, mins);
    const temp = tStart + maxGain * (1 - Math.exp(-0.18 * t));
    curve.push({ min: roundTo(t, 2), tempC: roundTo(temp, 1) });
  }

  const finalTempExact = tStart + maxGain * (1 - Math.exp(-0.18 * mins));
  const deltaTempExact = finalTempExact - tStart;

  return {
    colorId: color.id,
    colorName: color.name,
    shortName: color.shortName,
    sunOn: Boolean(sunOn),
    durationMin: roundTo(mins, 2),
    startTempC: roundTo(tStart, 1),
    finalTempC: roundTo(finalTempExact, 1),
    deltaTempC: roundTo(deltaTempExact, 1),
    absorptivity,
    reflectivity,
    absorbedPowerW: sunOn ? roundTo(120 * absorptivity, 1) : 0,
    curve,
  };
}

/**
 * 同步对比多只不同颜色杯子在阳光下的吸热表现。
 */
export function simulateSolarComparison({
  colors = ['black', 'white', 'silver'],
  sunOn = true,
  durationMin = SOLAR_DURATION_MIN,
  startTempC = SOLAR_START_TEMP_C,
} = {}) {
  const list = (Array.isArray(colors) && colors.length > 0 ? colors : ['black', 'white', 'silver'])
    .filter((id) => Boolean(SOLAR_COLORS[id]))
    .map((colorId) => simulateSolarWarming({ colorId, sunOn, durationMin, startTempC }));
  return {
    sunOn: Boolean(sunOn),
    results: list,
    byId: Object.fromEntries(list.map((r) => [r.colorId, r])),
    warmestId: [...list].sort((a, b) => b.deltaTempC - a.deltaTempC)[0]?.colorId || null,
  };
}

/**
 * 根据当前实验状态汇总完整物理快照，供 UI 与任务评审统一读取。
 */
export function computeLabSnapshot(labState, level = null) {
  const state = labState || {};
  const scene = state.sandboxScene || level?.scene || 'conduction';

  const conduction = simulateConductionRods({
    materials: MATERIAL_ORDER,
    elapsedSec: Number(state.elapsedSec) || 0,
    burnerOn: Boolean(state.burnerOn),
  });

  const handleMatId = MATERIALS[state.handleMaterial] ? state.handleMaterial : 'iron';
  const handleRod = conduction.byId[handleMatId] || conduction.byId.iron;

  const convection = computeConvection({
    heaterPos: state.heaterPos || 'off',
    elapsedSec: Number(state.convectionSec ?? 25),
    burnerPower: Number(state.burnerPower) || 0,
    innerTempC: state.innerTempC ?? null,
  });

  const solarColor = SOLAR_COLORS[state.solarColor] ? state.solarColor : 'black';
  const solar = simulateSolarWarming({
    colorId: solarColor,
    sunOn: Boolean(state.sunOn),
    durationMin: Number(state.solarMin ?? SOLAR_DURATION_MIN),
  });

  const thermos = simulateThermosCooling({
    cupMaterial: state.cupMaterial || 'glass',
    wrapMaterial: state.wrapMaterial || 'none',
    hasLid: Boolean(state.hasLid),
    hasFoil: Boolean(state.hasFoil),
    durationMin: Number(state.thermosMin ?? THERMOS_DURATION_MIN),
  });

  return {
    scene,
    conduction,
    handleRod,
    convection,
    solar,
    thermos,
  };
}

/**
 * 评审实验状态 labState 是否完成关卡 level 的科学探究目标（严禁剧透数值参数）。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验台还在准备中，请稍后再试。', details: {} };
  }

  const goal = level.goal;
  const snapshot = computeLabSnapshot(labState, level);
  const details = {
    ...snapshot,
    selectedChoice: labState.selectedChoice || '',
  };

  // 1. 导热棒实验：检查是否已点燃酒精灯并观察足够现象
  if (goal.requireBurnerOn && !labState.burnerOn) {
    return {
      passed: false,
      reason: 'burnerOff',
      feedback: '酒精灯还没点燃呢！先点击“点燃酒精灯”加热导热棒，亲眼看看火柴掉落和热量传递过程吧！',
      details,
    };
  }

  if (goal.minConductionSec !== undefined) {
    const elapsed = Number(labState.elapsedSec) || 0;
    if (elapsed < goal.minConductionSec) {
      return {
        passed: false,
        reason: 'observeLonger',
        feedback: '热量还在往导热棒前端赶路呢！稍等几秒观察火柴掉落顺序和温度变化后再提交结论哦！',
        details,
      };
    }
  }

  if (goal.requireThermalViewed && !labState.thermalViewed && !labState.thermalView) {
    return {
      passed: false,
      reason: 'thermalNotViewed',
      feedback: '试试点击实验台下方的“🌡️ 红外热成像视图”，用热像仪透视五根棒子的红蓝温差后再来验证吧！',
      details,
    };
  }

  // 2. 锅柄材质选择检查
  if (goal.requiredHandleMaterial) {
    const tested = Array.isArray(labState.testedHandles) ? labState.testedHandles : [];
    const currentMat = labState.handleMaterial || 'iron';
    if (currentMat !== goal.requiredHandleMaterial) {
      const rod = snapshot.handleRod;
      const msg = rod.category === 'good'
        ? `现在的${rod.name}锅柄是热的良导体，握柄温度飙到了 ${rod.gripTempC}℃，太烫手啦！试试换成热的不良导体！`
        : `现在的${rod.name}锅柄导热已经慢多了，但还有一种更隔热、温度更低且不易碎的材质，再切换对比看看！`;
      return {
        passed: false,
        reason: 'wrongHandleMaterial',
        feedback: msg,
        details,
      };
    }
    if (goal.minTestedHandles && tested.length < goal.minTestedHandles) {
      return {
        passed: false,
        reason: 'minTestedHandles',
        feedback: '记得多切换对比几种不同材质的锅柄，亲眼看看热成像温差后再提交哦！',
        details,
      };
    }
  }

  // 3. 烧杯热对流加热器位置检查
  if (goal.requiredHeaterPos) {
    const pos = labState.heaterPos || 'off';
    if (pos === 'off') {
      return {
        passed: false,
        reason: 'heaterOff',
        feedback: '加热器还关着呢！请打开加热器并选好合适的位置，观察烧杯里的水流变化！',
        details,
      };
    }
    if (pos !== goal.requiredHeaterPos) {
      const msg = goal.requiredHeaterPos === 'bottom'
        ? '现在加热器装在顶部，热水全浮在上面，杯底还是很凉！试着把加热器换到别的位置看看会不会形成上下循环！'
        : '现在是从底部加热，整杯水都在翻滚变热！反过来把加热器移到水面顶部，观察“上热下冷”的奇妙现象吧！';
      return {
        passed: false,
        reason: 'wrongHeaterPos',
        feedback: msg,
        details,
      };
    }
  }

  // 4. 热气球升空检查
  if (goal.requireBalloonAboveClouds) {
    if (!snapshot.convection.canLift) {
      return {
        passed: false,
        reason: 'balloonGrounded',
        feedback: '气囊里的空气还不够热，向上的浮力还没超过热气球自身重力！继续调大燃烧器火力加热空气吧！',
        details,
      };
    }
    if (!snapshot.convection.aboveClouds) {
      return {
        passed: false,
        reason: 'balloonTooLow',
        feedback: '太棒了，热气球已经离地起飞啦！不过高度还差一点才能冲过云端，再加大一点火力吧！',
        details,
      };
    }
  }

  // 5. 太阳热辐射吸热检查
  if (goal.requireSunOn && !labState.sunOn) {
    return {
      passed: false,
      reason: 'sunOff',
      feedback: '模拟太阳灯还没打开哦！点击打开太阳光，对比不同颜色水杯的升温速度吧！',
      details,
    };
  }

  if (goal.minTestedSolarColors) {
    const testedSolar = Array.from(new Set([
      ...(Array.isArray(labState.testedSolarColors) ? labState.testedSolarColors : []),
      ...(labState.solarColor ? [labState.solarColor] : []),
    ]));
    if (testedSolar.length < goal.minTestedSolarColors) {
      return {
        passed: false,
        reason: 'minTestedSolarColors',
        feedback: `至少切换对比 ${goal.minTestedSolarColors} 种不同颜色的杯子，观察温度曲线差异后再提交哦！`,
        details,
      };
    }
  }

  if (goal.requiredSolarColor && labState.solarColor !== goal.requiredSolarColor) {
    return {
      passed: false,
      reason: 'wrongSolarColor',
      feedback: '现在聚焦测温位上的杯子还不是升温最快的那一只！对比不同颜色杯子的最终温度再换换看！',
      details,
    };
  }

  // 6. 保温杯 / 散热杯工坊检查
  if (goal.requiredHasLid !== undefined && Boolean(labState.hasLid) !== goal.requiredHasLid) {
    return {
      passed: false,
      reason: 'wrongLid',
      feedback: goal.requiredHasLid
        ? '水杯还敞着口，热蒸汽正不断逃跑！试着盖上杯盖阻挡热对流吧！'
        : '杯盖把热气闷在里面啦！想让热水快速散热，记得把杯盖打开让热空气跑出去！',
      details,
    };
  }

  if (goal.requiredHasFoil !== undefined && Boolean(labState.hasFoil) !== goal.requiredHasFoil) {
    return {
      passed: false,
      reason: 'wrongFoil',
      feedback: goal.requiredHasFoil
        ? '杯壁还在往外发射热辐射呢！试着加上亮晶晶的反射铝箔层，把热辐射反射回杯内吧！'
        : '铝箔层会把热辐射反射回杯内减慢降温，快速散热时应该拿掉它哦！',
      details,
    };
  }

  if (goal.requiredWrapMaterial && labState.wrapMaterial !== goal.requiredWrapMaterial) {
    return {
      passed: false,
      reason: 'wrongWrapMaterial',
      feedback: '现在这层外套的隔热效果还不是最强的哦！多试几种包裹材料，比较 10 分钟后的最终水温！',
      details,
    };
  }

  if (goal.minFinalTempC !== undefined && snapshot.thermos.finalTempC < goal.minFinalTempC) {
    const hints = [];
    if (!snapshot.thermos.hasLid) hints.push('盖上杯盖挡住热对流');
    if (snapshot.thermos.wrapMaterial === 'none' || snapshot.thermos.wrapMaterial === 'paper') hints.push('换更厚的隔热包裹');
    if (!snapshot.thermos.hasFoil) hints.push('加上反射铝箔层挡住热辐射');
    if (snapshot.thermos.cupMaterial === 'metal') hints.push('把单层金属杯换成导热慢的杯胆');
    const tip = hints.length > 0 ? `试试：${hints.join('、')}！` : '继续优化你的保温组合，让 10 分钟后的水温更高！';
    return {
      passed: false,
      reason: 'tempTooLow',
      feedback: `10 分钟后水温降到了 ${snapshot.thermos.finalTempC}℃，热量还是跑掉太多啦！${tip}`,
      details,
    };
  }

  if (goal.maxFinalTempC !== undefined && snapshot.thermos.finalTempC > goal.maxFinalTempC) {
    const hints = [];
    if (snapshot.thermos.hasLid) hints.push('打开杯盖释放热蒸汽');
    if (snapshot.thermos.wrapMaterial !== 'none') hints.push('脱掉外层隔热包裹');
    if (snapshot.thermos.hasFoil) hints.push('去掉铝箔层让热辐射散出去');
    if (snapshot.thermos.cupMaterial !== 'metal') hints.push('换成导热最快的单层金属杯');
    const tip = hints.length > 0 ? `试试：${hints.join('、')}！` : '把阻挡传热的部件都撤掉，加速三种散热通道！';
    return {
      passed: false,
      reason: 'tempTooHigh',
      feedback: `10 分钟后还有 ${snapshot.thermos.finalTempC}℃，凉得还不够快哦！${tip}`,
      details,
    };
  }

  // 7. 科学结论选择题检查
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清楚啦！现在选出下方最符合观察结果的科学结论吧！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验做得很棒，但科学结论选偏了一点点哦！结合刚才看到的温度变化和现象再想一想！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你发现了隐藏在温度背后的传热科学奥秘！',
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
    if (Number.isInteger(id) && id >= 1 && id <= totalLevels && Number.isFinite(stars) && stars >= 1) {
      clean[id] = Math.min(3, stars);
    }
  }
  return clean;
}
