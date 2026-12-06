// 水滴变形实验室 (states-lab) - 纯物理三态变化与蒸发/水循环核心引擎（零 DOM）

export const STATE_INFO = {
  solid: {
    id: 'solid',
    name: '固态（冰）',
    shortName: '冰',
    emoji: '🧊',
    color: '#38bdf8',
    particleTitle: '晶格整齐振动',
    particleDesc: '水分子排成整齐队列，只在原地轻轻振动。',
  },
  liquid: {
    id: 'liquid',
    name: '液态（水）',
    shortName: '水',
    emoji: '💧',
    color: '#0284c7',
    particleTitle: '紧密自由滑动',
    particleDesc: '水分子紧密挨在一起，可以彼此滑过自由流动。',
  },
  gas: {
    id: 'gas',
    name: '气态（水蒸气）',
    shortName: '水蒸气',
    emoji: '💨',
    color: '#94a3b8',
    particleTitle: '间距变大飞散',
    particleDesc: '水分子能量变高、间距很大，向四面八方高速飞散。',
  },
};

export const TRANSITION_TABLE = {
  'solid->liquid': {
    id: 'melting',
    name: '融化',
    shortName: '融化',
    heatFlow: '吸热',
    from: 'solid',
    to: 'liquid',
    summary: '固态冰吸收热量升温到 0℃ 以上，融化成流动的液态水！',
  },
  'liquid->solid': {
    id: 'freezing',
    name: '凝固',
    shortName: '凝固',
    heatFlow: '放热',
    from: 'liquid',
    to: 'solid',
    summary: '液态水放出热量降温到 0℃ 及以下，分子排好队凝固成坚硬的冰！',
  },
  'liquid->gas': {
    id: 'vaporization',
    name: '汽化（蒸发/沸腾）',
    shortName: '汽化',
    heatFlow: '吸热',
    from: 'liquid',
    to: 'gas',
    summary: '液态水吸收热量变成看不见的气态水蒸气，100℃ 时还会剧烈沸腾！',
  },
  'gas->liquid': {
    id: 'condensation',
    name: '液化（凝结）',
    shortName: '液化',
    heatFlow: '放热',
    from: 'gas',
    to: 'liquid',
    summary: '温暖的水蒸气遇到冷空气或冷物体，放热液化凝结成一颗颗小水珠！',
  },
  'solid->gas': {
    id: 'sublimation',
    name: '升华',
    shortName: '升华',
    heatFlow: '吸热',
    from: 'solid',
    to: 'gas',
    summary: '固态冰直接吸收热量跳过液态变成水蒸气，比如冰冻衣物在寒风中变干！',
  },
  'gas->solid': {
    id: 'deposition',
    name: '凝华',
    shortName: '凝华',
    heatFlow: '放热',
    from: 'gas',
    to: 'solid',
    summary: '水蒸气遇极冷空气直接放热变成固态小冰晶，这就是雪花和白霜的形成！',
  },
};

export const ALL_TRANSITIONS = [
  {
    ...TRANSITION_TABLE['solid->liquid'],
    formula: '🧊 冰 —(吸热升温)→ 💧 水',
    discoverTip: '把冰块（≤0℃）加热到 0℃ 以上即可触发融化',
  },
  {
    ...TRANSITION_TABLE['liquid->solid'],
    formula: '💧 水 —(放热降温)→ 🧊 冰',
    discoverTip: '把液态水降温到 0℃ 及以下即可触发凝固',
  },
  {
    ...TRANSITION_TABLE['liquid->gas'],
    formula: '💧 水 —(吸热沸腾/快蒸)→ 💨 水蒸气',
    discoverTip: '把水加热到 100℃ 沸腾，或用高温+强风+大表面积极速蒸发',
  },
  {
    ...TRANSITION_TABLE['gas->liquid'],
    formula: '💨 水蒸气 —(遇冷放热)→ 💧 小水珠',
    discoverTip: '把蒸汽降温到 1℃~99℃，或让暖湿水汽遇上 1℃~10℃ 冷云/冷盖',
  },
  {
    ...TRANSITION_TABLE['solid->gas'],
    formula: '🧊 冰 —(直接吸热)→ 💨 水蒸气',
    discoverTip: '在结冰状态（≤0℃）加大风力（≥2级）并完全展开，或极速升温跨越液态',
  },
  {
    ...TRANSITION_TABLE['gas->solid'],
    formula: '💨 水蒸气 —(极冷放热)→ ❄️ 冰晶雪花',
    discoverTip: '保持烧杯温暖（≥20℃）同时把高空冷面降到 -5℃ 及以下，或沸腾直降结冰',
  },
];

export const SANDBOX_CONFIG = {
  tempRange: [-30, 130],
  skyTempRange: [-25, 45],
  windRange: [0, 3],
  areaRange: [1, 3],
  initialSim: {
    tempC: 22,
    skyTempC: 20,
    wind: 1,
    surfaceArea: 2,
    discoveredTransitions: [],
    lastTransition: null,
  },
};

export function createSandboxState() {
  return {
    ...SANDBOX_CONFIG.initialSim,
    discoveredTransitions: [],
    lastTransition: null,
  };
}

const AREA_ALIASES = {
  folded: 1,
  small: 1,
  half: 2,
  medium: 2,
  normal: 2,
  spread: 3,
  large: 3,
};

export const DRY_ICE_SUBLIMATION_C = -78.5;

export const ALTITUDE_PRESSURE_PRESETS = [
  {
    id: 'plateau',
    name: '珠峰高原',
    emoji: '🏔️',
    altitudeM: 5500,
    pressureAtm: 0.52,
    desc: '海拔 5500 米高寒稀薄空气（0.52 atm），气压降低，水在约 82.6℃ 就提前沸腾！',
  },
  {
    id: 'sealevel',
    name: '标准海平面',
    emoji: '🌊',
    altitudeM: 0,
    pressureAtm: 1.0,
    desc: '海拔 0 米标准大气压（1.00 atm），纯净水在 100.0℃ 沸腾。',
  },
  {
    id: 'cooker',
    name: '高压锅密闭舱',
    emoji: '🍲',
    altitudeM: 0,
    pressureAtm: 2.0,
    desc: '密闭限压阀加压至 2.00 atm，水的沸点升高到约 120.3℃，食物更快炖熟！',
  },
];

const CLAUSIUS_R = 8.31446;
const CLAUSIUS_DH_VAP = 41600; // J/mol（匹配 IAPWS 蒸汽表 0.3~2.5 atm 区间）
const BOIL_T0_K = 373.15;

/**
 * 基于简化克劳修斯-克拉佩龙方程（Clausius–Clapeyron）计算不同气压下水的沸点（℃）。
 * - 0.52 atm（海拔 5500m 珠峰高原）≈ 82.7℃
 * - 0.57 atm（高海拔营地）≈ 85.0℃
 * - 1.00 atm（标准海平面）= 100.0℃
 * - 2.00 atm（高压锅密闭舱）≈ 120.3℃
 */
export function computeBoilingPointC(pressureAtm = 1.0) {
  const raw = Number(pressureAtm);
  const p = Number.isFinite(raw) ? Math.max(0.1, Math.min(5.0, raw)) : 1.0;
  if (Math.abs(p - 1.0) < 1e-9) return 100.0;
  const invT = (1 / BOIL_T0_K) - (CLAUSIUS_R / CLAUSIUS_DH_VAP) * Math.log(p);
  const tempC = (1 / invT) - 273.15;
  return Math.round(tempC * 10) / 10;
}

/**
 * 根据气压估算对应海拔高度（米）；气压 >= 1.0 atm 视为海平面或加压密闭舱（0 m）。
 */
export function computeAltitudeFromPressure(pressureAtm = 1.0) {
  const raw = Number(pressureAtm);
  const p = Number.isFinite(raw) ? Math.max(0.1, Math.min(5.0, raw)) : 1.0;
  if (p >= 1.0) return 0;
  return Math.round(-8400 * Math.log(p));
}

/**
 * 计算分子均方根热运动速率（m/s），体现温度越高分子平均动能越大。
 */
export function computeMolecularSpeedMs(tempC = 20, molarMassKg = 0.018015) {
  const t = Number.isFinite(Number(tempC)) ? Number(tempC) : 20;
  const tK = Math.max(80, t + 273.15);
  return Math.round(Math.sqrt((3 * CLAUSIUS_R * tK) / molarMassKg));
}

/**
 * 根据摄氏温度（及可选气压）判断水的三态：
 * <= 0℃ -> 'solid' (冰)
 * (0, boilingPointC) -> 'liquid' (水)
 * >= boilingPointC (标准气压为 100℃) -> 'gas' (水蒸气)
 */
export function getWaterState(tempC, pressureAtm = 1.0) {
  const t = Number(tempC);
  if (!Number.isFinite(t)) return 'liquid';
  if (t <= 0) return 'solid';
  const boilC = pressureAtm === 1.0 ? 100 : computeBoilingPointC(pressureAtm);
  if (t >= boilC) return 'gas';
  return 'liquid';
}

/**
 * 根据起始状态与目标状态返回物态变化过程与科普说明。
 * 状态相同或无效时返回 null。
 */
export function getTransitionProcess(fromState, toState) {
  if (!fromState || !toState || fromState === toState) return null;
  const key = `${fromState}->${toState}`;
  const info = TRANSITION_TABLE[key];
  return info ? { ...info } : null;
}

/**
 * 规范化表面积参数（支持字符串 'folded'|'half'|'spread' 或数字 1..3）。
 */
export function normalizeSurfaceArea(surfaceArea) {
  if (typeof surfaceArea === 'string') {
    const mapped = AREA_ALIASES[surfaceArea.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  const n = Number(surfaceArea);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(0.5, Math.min(10, n));
}

/**
 * 计算蒸发速率，体现小学科学三大影响因素：
 * 1. 温度 (tempC)：越高蒸发越快
 * 2. 空气流动速度 (wind, 0..3)：风越强蒸发越快
 * 3. 液体表面积 (surfaceArea, 1..3 或 'folded'|'half'|'spread')：展开越大蒸发越快
 * 返回保留 3 位小数的正数，在各参数上严格单调递增。
 */
export function computeEvaporationRate({ tempC = 20, wind = 0, surfaceArea = 1 } = {}) {
  const t = Math.max(-30, Math.min(130, Number.isFinite(Number(tempC)) ? Number(tempC) : 20));
  const w = Math.max(0, Math.min(10, Number.isFinite(Number(wind)) ? Number(wind) : 0));
  const area = normalizeSurfaceArea(surfaceArea);

  const tempFactor = t <= 0
    ? 0.04 + ((t + 30) / 30) * 0.21
    : 0.25 + (t / 100) * 1.75 + (t > 100 ? ((t - 100) / 20) * 0.5 : 0);
  const windFactor = 1 + w * 0.5;
  const areaFactor = 0.5 + area * 0.5;

  return Math.round(tempFactor * windFactor * areaFactor * 1000) / 1000;
}

export function getEvaporationLevel(rate) {
  if (rate >= 3.0) return { level: 'rapid', label: '极快', color: '#16a34a' };
  if (rate >= 1.8) return { level: 'fast', label: '较快', color: '#0284c7' };
  if (rate >= 0.9) return { level: 'medium', label: '中等', color: '#d97706' };
  return { level: 'slow', label: '很慢', color: '#64748b' };
}

/**
 * 根据地表温度、高空/冷面温度和风力推演当前气象/凝结现象。
 */
export function getWeatherPhenomenon({ tempC = 20, skyTempC = 20, wind = 0 } = {}) {
  const t = Number.isFinite(Number(tempC)) ? Number(tempC) : 20;
  const sky = Number.isFinite(Number(skyTempC)) ? Number(skyTempC) : 20;
  const w = Math.max(0, Number(wind) || 0);

  const vaporSupply = t >= 20;
  const strongVapor = t >= 30;

  if (vaporSupply && sky <= -5) {
    return {
      cloudDensity: strongVapor ? 0.95 : 0.8,
      precipitation: 'snow',
      processId: 'deposition',
      label: '水蒸气高空凝华降雪',
    };
  }
  if (vaporSupply && sky <= 10) {
    return {
      cloudDensity: strongVapor ? 0.9 : 0.72,
      precipitation: strongVapor || w >= 1 ? 'rain' : 'drizzle',
      processId: 'condensation',
      label: '水蒸气遇冷凝结降雨',
    };
  }
  if (vaporSupply && sky <= 16) {
    return {
      cloudDensity: 0.45,
      precipitation: 'none',
      processId: null,
      label: '水汽升空，高空还不够冷',
    };
  }
  return {
    cloudDensity: 0.15,
    precipitation: 'none',
    processId: null,
    label: '晴空微云',
  };
}

/**
 * 推进自然界水循环接力步骤：
 * 1. 'evaporate'：海洋受热升温 (tempC >= 32)
 * 2. 'transport'：已蒸发且吹起和风及以上 (wind >= 2)
 * 3. 'precipitate'：已输送水汽且高空遇冷 (skyTempC <= 8)
 */
export function advanceWaterCycle(simState) {
  const steps = new Set(Array.isArray(simState?.cycleSteps) ? simState.cycleSteps : []);
  const tempC = Number(simState?.tempC ?? 20);
  const wind = Number(simState?.wind ?? 0);
  const skyTempC = Number(simState?.skyTempC ?? 20);

  if (tempC >= 32) {
    steps.add('evaporate');
  }
  if (steps.has('evaporate') && wind >= 2) {
    steps.add('transport');
  }
  if (steps.has('transport') && skyTempC <= 8) {
    steps.add('precipitate');
  }
  return Array.from(steps);
}

/**
 * 推导本次实验已经发生过的所有物态变化 ID 集合（结合显式记录与当前物理装置条件）。
 */
export function collectObservedTransitions(simState, level) {
  const set = new Set(Array.isArray(simState?.transitions) ? simState.transitions : []);
  const tempC = Number(simState?.tempC ?? level?.initialSim?.tempC ?? 20);
  const currentState = getWaterState(tempC);
  const initialTemp = level?.initialSim?.tempC;
  const initialState = level?.initialState || (initialTemp !== undefined ? getWaterState(initialTemp) : null);

  if (initialState && initialState !== currentState) {
    const tr = getTransitionProcess(initialState, currentState);
    if (tr) set.add(tr.id);
  }

  const skyTemp = simState?.skyTempC;
  if (Number.isFinite(Number(skyTemp))) {
    const sky = Number(skyTemp);
    // 热蒸汽/暖湿空气遇到低温表面或高空冷空气 -> 液化或凝华
    if (level?.scene === 'beaker' && tempC >= 85 && sky <= 10) {
      set.add('condensation');
    } else if (level?.scene === 'cola' && tempC >= 24 && sky <= 6) {
      set.add('condensation');
    } else if (level?.scene === 'breath' && tempC >= 30 && sky <= 5) {
      set.add('condensation');
    } else if (level?.scene === 'weather' || level?.scene === 'waterCycle') {
      const wx = getWeatherPhenomenon({ tempC, skyTempC: sky, wind: simState?.wind ?? 0 });
      if (wx.processId) set.add(wx.processId);
      if (tempC >= 30) set.add('vaporization');
    }
  }

  return set;
}

/**
 * 校验当前实验状态 simState 是否达成关卡 level 的任务目标。
 */
export function evaluateMission(simState, level) {
  if (!simState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验数据尚未准备好，请重试。', details: {} };
  }

  const goal = level.goal;
  const tempC = Number(simState.tempC ?? level.initialSim?.tempC ?? 20);
  const wind = Number(simState.wind ?? level.initialSim?.wind ?? 0);
  const surfaceArea = normalizeSurfaceArea(simState.surfaceArea ?? level.initialSim?.surfaceArea ?? 1);
  const skyTempC = simState.skyTempC !== undefined
    ? Number(simState.skyTempC)
    : (level.initialSim?.skyTempC !== undefined ? Number(level.initialSim.skyTempC) : undefined);

  const waterState = getWaterState(tempC);
  const evapRate = computeEvaporationRate({ tempC, wind, surfaceArea });
  const observedTransitions = collectObservedTransitions(simState, level);
  const cycleSteps = level.scene === 'waterCycle'
    ? advanceWaterCycle({ ...simState, tempC, wind, skyTempC })
    : (Array.isArray(simState.cycleSteps) ? simState.cycleSteps : []);
  const weather = skyTempC !== undefined
    ? getWeatherPhenomenon({ tempC, skyTempC, wind })
    : null;

  const details = {
    tempC,
    wind,
    surfaceArea,
    skyTempC,
    waterState,
    evapRate,
    transitions: Array.from(observedTransitions),
    cycleSteps,
    weather,
  };

  if (goal.targetState && waterState !== goal.targetState) {
    const targetInfo = STATE_INFO[goal.targetState];
    if (goal.targetState === 'solid') {
      return {
        passed: false,
        reason: 'targetState',
        feedback: `现在还是${STATE_INFO[waterState].shortName}（${tempC}℃），继续降温到 0℃ 及以下才能结冰哦！`,
        details,
      };
    }
    if (goal.targetState === 'gas') {
      return {
        passed: false,
        reason: 'targetState',
        feedback: `现在温度是 ${tempC}℃，还没沸腾变成${targetInfo.shortName}，再调高温度到 100℃ 及以上试试！`,
        details,
      };
    }
    return {
      passed: false,
      reason: 'targetState',
      feedback: `当前是${STATE_INFO[waterState].name}，请把温度调节到液态水区间（1℃~99℃）！`,
      details,
    };
  }

  if (goal.tempMin !== undefined && tempC < goal.tempMin) {
    return {
      passed: false,
      reason: 'tempMin',
      feedback: `温度还不够高（当前 ${tempC}℃），请至少升高到 ${goal.tempMin}℃ 以上！`,
      details,
    };
  }

  if (goal.tempMax !== undefined && tempC > goal.tempMax) {
    return {
      passed: false,
      reason: 'tempMax',
      feedback: `温度有点偏高啦（当前 ${tempC}℃），请降到 ${goal.tempMax}℃ 及以下！`,
      details,
    };
  }

  if (goal.skyTempMax !== undefined && (skyTempC === undefined || skyTempC > goal.skyTempMax)) {
    const label = level.skyTempLabel || '冷面温度';
    return {
      passed: false,
      reason: 'skyTempMax',
      feedback: `${label}还不够冷（当前 ${skyTempC ?? '--'}℃），请降到 ${goal.skyTempMax}℃ 及以下才能看到明显变化！`,
      details,
    };
  }

  if (goal.skyTempMin !== undefined && (skyTempC === undefined || skyTempC < goal.skyTempMin)) {
    const label = level.skyTempLabel || '高空温度';
    return {
      passed: false,
      reason: 'skyTempMin',
      feedback: `${label}太冷啦（当前 ${skyTempC ?? '--'}℃），保持在 ${goal.skyTempMin}℃~${goal.skyTempMax}℃ 才会下雨而不是结冰哦！`,
      details,
    };
  }

  if (goal.minWind !== undefined && wind < goal.minWind) {
    return {
      passed: false,
      reason: 'minWind',
      feedback: `风力还太小啦，把风力至少调到 ${goal.minWind} 级以上，加快空气流动！`,
      details,
    };
  }

  if (goal.minSurfaceArea !== undefined && surfaceArea < goal.minSurfaceArea) {
    return {
      passed: false,
      reason: 'minSurfaceArea',
      feedback: '表面积还太小啦，把衣物或毛巾完全展开，增大蒸发面积！',
      details,
    };
  }

  if (goal.minEvaporationRate !== undefined && evapRate < goal.minEvaporationRate) {
    return {
      passed: false,
      reason: 'minEvaporationRate',
      feedback: `当前蒸发速度为 ${evapRate.toFixed(2)}，还没达到 ${goal.minEvaporationRate.toFixed(1)}，再综合调高温度、风力或展开面积试试！`,
      details,
    };
  }

  if (goal.targetPrecipitation && weather?.precipitation !== goal.targetPrecipitation) {
    const want = goal.targetPrecipitation === 'snow' ? '下雪（凝华）' : '降雨（凝结）';
    return {
      passed: false,
      reason: 'targetPrecipitation',
      feedback: `还没有成功${want}哦！检查地面水汽温度和高空冷空气温度是否配合好！`,
      details,
    };
  }

  if (Array.isArray(goal.requiredCycleSteps) && goal.requiredCycleSteps.length > 0) {
    const missing = goal.requiredCycleSteps.filter((step) => !cycleSteps.includes(step));
    if (missing.length > 0) {
      const stepNames = {
        evaporate: '① 升温蒸发（≥32℃）',
        transport: '② 吹风输送水汽（风力≥2级）',
        precipitate: '③ 高空降温降水（≤8℃）',
      };
      return {
        passed: false,
        reason: 'cycleSteps',
        feedback: `水循环接力还缺步骤：${missing.map((s) => stepNames[s] || s).join('、')}！`,
        details,
      };
    }
  }

  if (goal.requiredTransition && !observedTransitions.has(goal.requiredTransition)) {
    return {
      passed: false,
      reason: 'requiredTransition',
      feedback: '还没有观察到目标物态变化，再调节一下温度装置试试看！',
      details,
    };
  }

  if (goal.requiredChoice) {
    if (!simState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清楚啦！现在选出下面正确的科学结论吧！',
        details,
      };
    }
    if (simState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验现象做对了，但科学原理解释不对哦，结合刚才看到的现象再想一想！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验成功！你准确完成了这次水滴变形科学挑战！',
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

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function getTransitionMeta(id) {
  const found = ALL_TRANSITIONS.find((item) => item.id === id);
  return found ? { ...found } : null;
}

/**
 * 自由实验台单步物理演化：支持 -30℃~130℃、高空冷面、风力与展开面积，
 * 实时检测全部 6 种物态变化（融化、凝固、汽化、液化、升华、凝华）并返回科普提示。
 */
export function evaluateSandboxStep(prevSim = createSandboxState(), patch = {}) {
  const prev = {
    tempC: clampNum(prevSim?.tempC, -30, 130, 22),
    skyTempC: clampNum(prevSim?.skyTempC, -25, 45, 20),
    wind: clampNum(prevSim?.wind, 0, 3, 1),
    surfaceArea: clampNum(prevSim?.surfaceArea, 1, 3, 2),
    discoveredTransitions: Array.isArray(prevSim?.discoveredTransitions)
      ? [...prevSim.discoveredTransitions]
      : [],
    lastTransition: prevSim?.lastTransition || null,
  };

  const next = {
    tempC: patch.tempC !== undefined ? clampNum(patch.tempC, -30, 130, prev.tempC) : prev.tempC,
    skyTempC: patch.skyTempC !== undefined ? clampNum(patch.skyTempC, -25, 45, prev.skyTempC) : prev.skyTempC,
    wind: patch.wind !== undefined ? clampNum(patch.wind, 0, 3, prev.wind) : prev.wind,
    surfaceArea: patch.surfaceArea !== undefined ? clampNum(patch.surfaceArea, 1, 3, prev.surfaceArea) : prev.surfaceArea,
  };

  const prevState = getWaterState(prev.tempC);
  const nextState = getWaterState(next.tempC);
  const prevEvap = computeEvaporationRate(prev);
  const nextEvap = computeEvaporationRate(next);
  const weather = getWeatherPhenomenon({ tempC: next.tempC, skyTempC: next.skyTempC, wind: next.wind });

  const prevDepositing = prev.tempC >= 20 && prev.skyTempC <= -5;
  const nextDepositing = next.tempC >= 20 && next.skyTempC <= -5;

  const prevCondensing = prev.tempC >= 25 && prev.skyTempC > -5 && prev.skyTempC <= 10;
  const nextCondensing = next.tempC >= 25 && next.skyTempC > -5 && next.skyTempC <= 10;

  const prevSublimating = prev.tempC <= 0 && prev.wind >= 2 && prev.surfaceArea >= 3;
  const nextSublimating = next.tempC <= 0 && next.wind >= 2 && next.surfaceArea >= 3;

  const prevRapidEvap = prev.tempC > 0 && prev.tempC < 100 && prevEvap >= 3.0;
  const nextRapidEvap = next.tempC > 0 && next.tempC < 100 && nextEvap >= 3.0;

  let triggered = null;

  if (prevState !== nextState) {
    const direct = getTransitionProcess(prevState, nextState);
    if (direct) {
      const meta = getTransitionMeta(direct.id);
      triggered = {
        ...meta,
        callout: `✨ 触发【${meta.name}】（${meta.heatFlow}）！${meta.summary}`,
      };
    }
  } else if (nextDepositing && !prevDepositing) {
    const meta = getTransitionMeta('deposition');
    triggered = {
      ...meta,
      callout: `❄️ 触发【${meta.name}】（${meta.heatFlow}）！地面水汽升入 ${next.skyTempC}℃ 极冷高空，跳过液态直接凝华成六角雪花冰晶！`,
    };
  } else if (nextCondensing && !prevCondensing) {
    const meta = getTransitionMeta('condensation');
    triggered = {
      ...meta,
      callout: `🌧️ 触发【${meta.name}】（${meta.heatFlow}）！上升的温暖水蒸气碰到 ${next.skyTempC}℃ 冷云/冷盖，放热液化凝结成亮晶晶的小水珠！`,
    };
  } else if (nextSublimating && !prevSublimating) {
    const meta = getTransitionMeta('sublimation');
    triggered = {
      ...meta,
      callout: `🌬️ 触发【${meta.name}】（${meta.heatFlow}）！在 ${next.tempC}℃ 冰点以下，强风加上完全展开让固态冰直接升华成水蒸气！`,
    };
  } else if (nextRapidEvap && !prevRapidEvap) {
    const meta = getTransitionMeta('vaporization');
    triggered = {
      ...meta,
      callout: `💨 触发【${meta.name}】（${meta.heatFlow}）！高温、强风与大表面积共同作用，液态水正在极速蒸发（速率 ${nextEvap.toFixed(2)}）！`,
    };
  }

  const discoveredSet = new Set(prev.discoveredTransitions);
  if (triggered) {
    discoveredSet.add(triggered.id);
  }
  const discoveredTransitions = Array.from(discoveredSet);

  return {
    sim: {
      ...next,
      discoveredTransitions,
      lastTransition: triggered ? triggered.id : prev.lastTransition,
    },
    state: nextState,
    evapRate: nextEvap,
    evapLevel: getEvaporationLevel(nextEvap),
    weather,
    sublimating: nextSublimating,
    condensing: nextCondensing,
    depositing: nextDepositing,
    transition: triggered,
    discoveredTransitions,
    discoveredCount: discoveredTransitions.length,
    totalTransitions: ALL_TRANSITIONS.length,
  };
}

// ============================================================================
// Pro 热学扩展引擎：潜热平台升温/降温曲线、干冰升华/凝华霜晶、空间红外测温
// ============================================================================

const CURVE_CONSTANTS = {
  cIce: 0.16,
  latentMelt: 4.6,
  cLiquid: 0.085,
  latentBoil: 6.8,
  cSteam: 0.14,
  minTempC: -30,
  maxTempC: 130,
};

function clampFloat(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function classifyCurvePhase(tempC, meltFrac, boilFrac, boilingPointC, heatPower = 0) {
  if (tempC < -1e-6 || (Math.abs(tempC) <= 1e-6 && meltFrac <= 1e-6 && heatPower <= 0)) {
    return {
      phase: 'solid',
      latentStatus: 'none',
      isPlateau: false,
      plateauLabel: '固态冰升降温',
    };
  }
  if (Math.abs(tempC) <= 1e-4 && ((meltFrac > 1e-6 && meltFrac < 1 - 1e-6) || (heatPower > 0 && meltFrac < 1 - 1e-6) || (heatPower < 0 && meltFrac > 1e-6))) {
    const latentStatus = heatPower < 0 ? 'freezing' : 'melting';
    return {
      phase: 'melting_plateau',
      latentStatus,
      isPlateau: true,
      plateauLabel: latentStatus === 'freezing'
        ? '0℃ 冰水共存 · 凝固放热平台'
        : '0℃ 冰水共存 · 熔化吸热平台',
    };
  }
  if (tempC > 1e-4 && tempC < boilingPointC - 1e-4) {
    return {
      phase: 'liquid',
      latentStatus: 'none',
      isPlateau: false,
      plateauLabel: '液态水升降温',
    };
  }
  if (Math.abs(tempC - boilingPointC) <= 1e-4 && ((boilFrac > 1e-6 && boilFrac < 1 - 1e-6) || (heatPower > 0 && boilFrac < 1 - 1e-6) || (heatPower < 0 && boilFrac > 1e-6))) {
    const latentStatus = heatPower < 0 ? 'condensing' : 'boiling';
    return {
      phase: 'boiling_plateau',
      latentStatus,
      isPlateau: true,
      plateauLabel: latentStatus === 'condensing'
        ? `${boilingPointC.toFixed(1)}℃ 气液共存 · 液化放热平台`
        : `${boilingPointC.toFixed(1)}℃ 气液共存 · 沸腾吸热平台`,
    };
  }
  if (tempC >= boilingPointC - 1e-6 && boilFrac >= 1 - 1e-6) {
    return {
      phase: 'gas',
      latentStatus: 'none',
      isPlateau: false,
      plateauLabel: '水蒸气过热区',
    };
  }
  return {
    phase: tempC <= 0 ? 'solid' : 'liquid',
    latentStatus: 'none',
    isPlateau: false,
    plateauLabel: tempC <= 0 ? '固态冰区' : '液态水区',
  };
}

/**
 * 创建升温/降温潜热曲线初始状态。
 */
export function createHeatingCurveState(options = {}) {
  const pressureAtm = clampFloat(options.pressureAtm, 0.2, 4.0, 1.0);
  const boilingPointC = computeBoilingPointC(pressureAtm);
  const minTempC = clampFloat(options.minTempC, -60, 0, CURVE_CONSTANTS.minTempC);
  const maxTempC = clampFloat(options.maxTempC, 80, 160, CURVE_CONSTANTS.maxTempC);
  const tempC = clampFloat(options.startTempC ?? options.tempC, minTempC, maxTempC, -20);

  let meltFrac;
  let boilFrac;
  if (tempC < 0) {
    meltFrac = 0;
    boilFrac = 0;
  } else if (Math.abs(tempC) <= 1e-6) {
    meltFrac = clampFloat(options.meltFrac, 0, 1, 0);
    boilFrac = 0;
  } else if (tempC < boilingPointC) {
    meltFrac = 1;
    boilFrac = 0;
  } else if (Math.abs(tempC - boilingPointC) <= 1e-6) {
    meltFrac = 1;
    boilFrac = clampFloat(options.boilFrac, 0, 1, 0);
  } else {
    meltFrac = 1;
    boilFrac = 1;
  }

  const info = classifyCurvePhase(tempC, meltFrac, boilFrac, boilingPointC, 0);
  return {
    timeS: clampFloat(options.timeS, 0, 10000, 0),
    tempC: Math.round(tempC * 100) / 100,
    meltFrac: Math.round(meltFrac * 1000) / 1000,
    boilFrac: Math.round(boilFrac * 1000) / 1000,
    pressureAtm: Math.round(pressureAtm * 100) / 100,
    boilingPointC,
    heatEnergyKJ: clampFloat(options.heatEnergyKJ, -10000, 10000, 0),
    minTempC,
    maxTempC,
    ...info,
  };
}

/**
 * 潜热平台升温/降温曲线单步推进：
 * - 加热（heatPower > 0）：固态冰升温 → 0℃ 熔化潜热平台（温度保持 0℃）→ 液态水升温 → 沸点汽化潜热平台（温度保持 T_boil）→ 过热蒸汽
 * - 冷却（heatPower < 0）：蒸汽降温 → 沸点液化潜热平台 → 液态水降温 → 0℃ 凝固潜热平台 → 固态冰降温
 */
export function computeHeatingCurveStep(prevState, options = {}) {
  const base = prevState && prevState.meltFrac !== undefined
    ? prevState
    : createHeatingCurveState(prevState || {});

  const dt = Math.max(0, clampFloat(options.dt, 0, 10, 0.25));
  const heatPower = clampFloat(options.heatPower, -5, 5, 1.0);
  const pressureAtm = options.pressureAtm !== undefined
    ? clampFloat(options.pressureAtm, 0.2, 4.0, base.pressureAtm)
    : base.pressureAtm;
  const boilingPointC = computeBoilingPointC(pressureAtm);
  const minTempC = base.minTempC ?? CURVE_CONSTANTS.minTempC;
  const maxTempC = base.maxTempC ?? CURVE_CONSTANTS.maxTempC;

  let tempC = Number(base.tempC);
  let meltFrac = Number(base.meltFrac);
  let boilFrac = Number(base.boilFrac);

  // 若实验过程中实时改变了气压，使沸点移动：修正液体/蒸汽状态边界
  if (tempC > boilingPointC && boilFrac < 1) {
    tempC = boilingPointC;
  } else if (tempC < boilingPointC && boilFrac > 0) {
    boilFrac = 0;
  }

  let remainingQ = heatPower * dt;
  const { cIce, latentMelt, cLiquid, latentBoil, cSteam } = CURVE_CONSTANTS;
  let guard = 0;

  while (Math.abs(remainingQ) > 1e-7 && guard < 12) {
    guard += 1;
    if (remainingQ > 0) {
      if (tempC < -1e-6) {
        const need = (0 - tempC) * cIce;
        if (remainingQ >= need) {
          tempC = 0;
          remainingQ -= need;
        } else {
          tempC += remainingQ / cIce;
          remainingQ = 0;
        }
      } else if (Math.abs(tempC) <= 1e-6 && meltFrac < 1 - 1e-6) {
        const need = (1 - meltFrac) * latentMelt;
        if (remainingQ >= need) {
          meltFrac = 1;
          tempC = 0;
          remainingQ -= need;
        } else {
          meltFrac += remainingQ / latentMelt;
          tempC = 0;
          remainingQ = 0;
        }
      } else if (tempC < boilingPointC - 1e-6) {
        meltFrac = 1;
        const need = (boilingPointC - tempC) * cLiquid;
        if (remainingQ >= need) {
          tempC = boilingPointC;
          remainingQ -= need;
        } else {
          tempC += remainingQ / cLiquid;
          remainingQ = 0;
        }
      } else if (Math.abs(tempC - boilingPointC) <= 1e-6 && boilFrac < 1 - 1e-6) {
        meltFrac = 1;
        const need = (1 - boilFrac) * latentBoil;
        if (remainingQ >= need) {
          boilFrac = 1;
          tempC = boilingPointC;
          remainingQ -= need;
        } else {
          boilFrac += remainingQ / latentBoil;
          tempC = boilingPointC;
          remainingQ = 0;
        }
      } else {
        meltFrac = 1;
        boilFrac = 1;
        const need = Math.max(0, (maxTempC - tempC) * cSteam);
        if (remainingQ >= need) {
          tempC = maxTempC;
          remainingQ = 0;
        } else {
          tempC += remainingQ / cSteam;
          remainingQ = 0;
        }
      }
    } else {
      const coolQ = -remainingQ;
      if (tempC > boilingPointC + 1e-6) {
        const need = (tempC - boilingPointC) * cSteam;
        if (coolQ >= need) {
          tempC = boilingPointC;
          remainingQ += need;
        } else {
          tempC -= coolQ / cSteam;
          remainingQ = 0;
        }
      } else if (Math.abs(tempC - boilingPointC) <= 1e-6 && boilFrac > 1e-6) {
        const need = boilFrac * latentBoil;
        if (coolQ >= need) {
          boilFrac = 0;
          tempC = boilingPointC;
          remainingQ += need;
        } else {
          boilFrac -= coolQ / latentBoil;
          tempC = boilingPointC;
          remainingQ = 0;
        }
      } else if (tempC > 1e-6) {
        boilFrac = 0;
        const need = tempC * cLiquid;
        if (coolQ >= need) {
          tempC = 0;
          remainingQ += need;
        } else {
          tempC -= coolQ / cLiquid;
          remainingQ = 0;
        }
      } else if (Math.abs(tempC) <= 1e-6 && meltFrac > 1e-6) {
        boilFrac = 0;
        const need = meltFrac * latentMelt;
        if (coolQ >= need) {
          meltFrac = 0;
          tempC = 0;
          remainingQ += need;
        } else {
          meltFrac -= coolQ / latentMelt;
          tempC = 0;
          remainingQ = 0;
        }
      } else {
        meltFrac = 0;
        boilFrac = 0;
        const need = Math.max(0, (tempC - minTempC) * cIce);
        if (coolQ >= need) {
          tempC = minTempC;
          remainingQ = 0;
        } else {
          tempC -= coolQ / cIce;
          remainingQ = 0;
        }
      }
    }
  }

  tempC = Math.max(minTempC, Math.min(maxTempC, tempC));
  meltFrac = Math.max(0, Math.min(1, meltFrac));
  boilFrac = Math.max(0, Math.min(1, boilFrac));

  const info = classifyCurvePhase(tempC, meltFrac, boilFrac, boilingPointC, heatPower);
  const timeS = Math.round(((base.timeS || 0) + dt) * 100) / 100;
  const heatEnergyKJ = Math.round(((base.heatEnergyKJ || 0) + heatPower * dt * 10) * 10) / 10;

  return {
    timeS,
    tempC: Math.round(tempC * 100) / 100,
    meltFrac: Math.round(meltFrac * 1000) / 1000,
    boilFrac: Math.round(boilFrac * 1000) / 1000,
    pressureAtm: Math.round(pressureAtm * 100) / 100,
    boilingPointC,
    heatEnergyKJ,
    minTempC,
    maxTempC,
    ...info,
  };
}

/**
 * 干冰升华（-78.5℃ 固态 CO₂ 直接变气态，跳过液态）与金属杯凝华霜晶物理计算。
 */
export function computeDryIceState(options = {}) {
  const benchMode = options.benchMode === 'frost' ? 'frost' : 'sublimation';

  if (benchMode === 'frost') {
    const cupTempC = clampNum(options.cupTempC, -30, 25, -14);
    const humidityPct = clampNum(options.humidityPct, 15, 98, 80);
    const roomTempC = clampNum(options.roomTempC, 10, 35, 22);
    const frosting = cupTempC <= 0 && humidityPct >= 45;
    const heavyFrost = cupTempC <= -10 && humidityPct >= 50;
    const dewOnly = cupTempC > 0 && cupTempC <= 12 && humidityPct >= 45;
    const frostRate = frosting
      ? Math.round(clampFloat(((0 - cupTempC) / 25) * (humidityPct / 100) * 1.35, 0.08, 1, 0.5) * 100) / 100
      : 0;
    const crystalDensity = frosting
      ? Math.round(clampFloat(0.2 + ((0 - cupTempC) / 22) * (humidityPct / 100), 0.15, 1, 0.6) * 100) / 100
      : 0;

    let summary = '金属杯温度较高或空气较干燥，杯壁保持干爽无结霜。';
    if (heavyFrost) {
      summary = `极冷金属杯（${cupTempC}℃）遭遇湿润空气（湿度 ${humidityPct}%），水蒸气跳过液态直接凝华长出璀璨六角白霜晶体！`;
    } else if (frosting) {
      summary = `金属杯低于冰点（${cupTempC}℃），空气中水蒸气开始在杯壁凝华出薄霜，继续降温到 -10℃ 以下白霜更密！`;
    } else if (dewOnly) {
      summary = `金属杯在 0℃ 以上偏冷（${cupTempC}℃），空气水蒸气液化结出透明小露珠（液化，而非凝华白霜）。`;
    }

    return {
      benchMode: 'frost',
      sublimationTempC: DRY_ICE_SUBLIMATION_C,
      cupTempC,
      humidityPct,
      roomTempC,
      frosting,
      heavyFrost,
      dewOnly,
      frostRate,
      crystalDensity,
      processId: frosting ? 'deposition' : (dewOnly ? 'condensation' : null),
      phasePath: frosting ? 'gas->solid' : (dewOnly ? 'gas->liquid' : 'gas->gas'),
      skipsLiquid: frosting,
      summary,
    };
  }

  const pellets = clampNum(options.pellets, 0, 6, 3);
  const medium = options.medium === 'air' ? 'air' : 'water';
  const mediumTempC = clampNum(options.mediumTempC, -20, 80, 45);
  const tempDelta = Math.max(0, mediumTempC - DRY_ICE_SUBLIMATION_C);
  const mediumGain = medium === 'water' ? 1.45 : 0.68;
  const sublimating = pellets > 0 && mediumTempC > DRY_ICE_SUBLIMATION_C;
  const sublimationRate = sublimating
    ? Math.round(pellets * (tempDelta / 100) * mediumGain * 100) / 100
    : 0;
  const fogDensity = sublimating
    ? Math.round(clampFloat((sublimationRate / 4.2) * (medium === 'water' ? 1.15 : 0.7), 0.14, 1, 0.5) * 100) / 100
    : 0;

  let summary = '点击「投入干冰块」，把 -78.5℃ 的固态二氧化碳放入容器观察直接升华！';
  if (sublimating) {
    summary = medium === 'water'
      ? `${pellets} 颗 -78.5℃ 干冰在 ${mediumTempC}℃ 温水中剧烈吸热，跳过液态直接升华为 CO₂ 气体！冷雾比空气重，沿杯口瀑布般向下倾泻。`
      : `${pellets} 颗 -78.5℃ 干冰在 ${mediumTempC}℃ 空气中直接升华成 CO₂ 气体（跳过液态），周围水汽遇冷凝出贴地流动的冷白雾！`;
  }

  return {
    benchMode: 'sublimation',
    sublimationTempC: DRY_ICE_SUBLIMATION_C,
    pellets,
    medium,
    mediumTempC,
    co2SurfaceTempC: pellets > 0 ? DRY_ICE_SUBLIMATION_C : mediumTempC,
    sublimating,
    sublimationRate,
    fogDensity,
    heavySinking: sublimating,
    processId: sublimating ? 'sublimation' : null,
    phasePath: sublimating ? 'solid->gas' : 'solid->solid',
    skipsLiquid: true,
    summary,
  };
}

/**
 * 红外点温枪（CanvasProbe）空间温度场采样器：
 * 根据画布归一化坐标 (nx, ny) 与当前实验场景，返回局部实测温度、区域名称、局部物态与分子热运动速率。
 */
export function sampleThermalProbe(context = {}, nx = 0.5, ny = 0.5) {
  const x = clampFloat(nx, 0, 1, 0.5);
  const y = clampFloat(ny, 0, 1, 0.5);
  const scene = context.scene || 'beaker';
  const tempC = Number.isFinite(Number(context.tempC)) ? Number(context.tempC) : 22;
  const skyTempC = Number.isFinite(Number(context.skyTempC)) ? Number(context.skyTempC) : 20;
  const pressureAtm = Number.isFinite(Number(context.pressureAtm)) ? Number(context.pressureAtm) : 1.0;
  const boilC = computeBoilingPointC(pressureAtm);
  const showMicro = context.showMicroscope !== false;
  const macroMaxX = showMicro ? 0.59 : 0.88;

  const pack = (localTemp, zoneLabel, phaseLabel, molarMass = 0.018015) => {
    const rounded = Math.round(localTemp * 10) / 10;
    const speedMs = computeMolecularSpeedMs(rounded, molarMass);
    let accent = '#34d399';
    if (rounded <= -40) accent = '#a78bfa';
    else if (rounded <= 0) accent = '#38bdf8';
    else if (rounded <= 15) accent = '#22d3ee';
    else if (rounded >= boilC - 2) accent = '#ef4444';
    else if (rounded >= 55) accent = '#fb923c';
    return {
      tempC: rounded,
      zoneLabel,
      phaseLabel,
      speedMs,
      accent,
      valueText: `${rounded.toFixed(1)} ℃`,
      subText: `${zoneLabel} · ${phaseLabel} (${speedMs}m/s)`,
    };
  };

  // 若探针拖到右侧温度计或微观镜头区域，读取样本核心温度
  if (x > macroMaxX) {
    if (scene === 'dryice') {
      const t = context.subMode === 'frost'
        ? (context.cupTempC ?? -14)
        : ((context.pellets ?? 0) > 0 ? DRY_ICE_SUBLIMATION_C : (context.mediumTempC ?? 45));
      return pack(t, '样本微镜区', context.subMode === 'frost' ? '凝华霜晶样本' : 'CO₂ 升华样本', context.subMode === 'frost' ? 0.018015 : 0.04401);
    }
    const st = getWaterState(tempC, pressureAtm);
    return pack(tempC, '微观样本区', STATE_INFO[st].shortName);
  }

  // 归一化到宏观区域局部坐标 (lx, ly) in [0, 1]
  const lx = clampFloat((x - 0.015) / Math.max(0.2, macroMaxX - 0.015), 0, 1, 0.5);
  const ly = clampFloat((y - 0.025) / 0.95, 0, 1, 0.5);

  if (scene === 'dryice') {
    if (context.subMode === 'frost') {
      const cupT = Number(context.cupTempC ?? -14);
      const hum = Number(context.humidityPct ?? 80);
      const inCup = Math.abs(lx - 0.52) < 0.22 && ly > 0.36 && ly < 0.78;
      const onRim = Math.abs(lx - 0.52) < 0.28 && ly > 0.34 && ly < 0.80 && !inCup;
      if (inCup) {
        return pack(cupT - 1.5, '金属杯内冰盐槽', cupT <= 0 ? '极冷冰盐浴' : '冷水内芯');
      }
      if (onRim) {
        const phase = cupT <= 0 && hum >= 45 ? '凝华白霜晶体' : (cupT <= 12 && hum >= 45 ? '液化小露珠' : '金属杯外壁');
        return pack(cupT + 0.8, '金属杯外壁', phase);
      }
      return pack(22 - (1 - Math.abs(lx - 0.52)) * 2, '湿润室内空气', `水汽湿度 ${hum}%`);
    }
    // 干冰升华造雾台
    const pellets = Number(context.pellets ?? 3);
    const medT = Number(context.mediumTempC ?? 45);
    const isWater = context.medium !== 'air';
    const inPelletZone = pellets > 0 && Math.abs(lx - 0.52) < 0.19 && ly > 0.54 && ly < 0.74;
    const inVessel = Math.abs(lx - 0.52) < 0.24 && ly > 0.36 && ly < 0.76;
    const inFogPlume = pellets > 0 && ((Math.abs(lx - 0.52) < 0.42 && ly > 0.26 && ly < 0.86) && !inVessel);
    if (inPelletZone) {
      return pack(DRY_ICE_SUBLIMATION_C, '干冰颗粒核心', '固态 CO₂ 直接升华', 0.04401);
    }
    if (inVessel) {
      const cooled = isWater ? Math.max(4, medT - pellets * 3.5) : Math.max(-35, medT - pellets * 9);
      return pack(cooled, isWater ? '干冰温水浴' : '干冰冷气槽', isWater ? '剧烈冒 CO₂ 气泡' : '低温 CO₂ 气体', isWater ? 0.018015 : 0.04401);
    }
    if (inFogPlume) {
      const fogT = Math.max(-18, 8 - pellets * 3.2 + (ly - 0.5) * 8);
      return pack(fogT, '下沉白雾瀑布', 'CO₂ 携微小水滴', 0.04401);
    }
    return pack(22.0, '实验台空气', '常温空气');
  }

  if (scene === 'weather' || scene === 'waterCycle') {
    if (ly < 0.42) {
      const phase = skyTempC <= -5 ? '高空冰晶雪花' : (skyTempC <= 10 ? '高空液化云滴' : '高空湿润气流');
      return pack(skyTempC, '高空云层区', phase);
    }
    if (ly > 0.72 && lx < 0.58) {
      return pack(tempC, '受热湖海表面', tempC >= 30 ? '强烈蒸发水面' : '液态湖面');
    }
    const midT = tempC * 0.55 + skyTempC * 0.45;
    return pack(midT, '水汽上升气流', '上升水蒸气');
  }

  if (scene === 'cola') {
    if (Math.abs(lx - 0.5) < 0.16 && ly > 0.36 && ly < 0.82) {
      const phase = tempC >= 24 && skyTempC <= 6 ? '外壁液化水珠' : '冰镇铝罐表面';
      return pack(skyTempC, '冰可乐罐壁', phase);
    }
    return pack(tempC, '室内暖湿空气', '气态水蒸气');
  }

  if (scene === 'breath') {
    if (lx > 0.35 && lx < 0.76 && ly > 0.42 && ly < 0.72) {
      const mixT = 36 * 0.55 + skyTempC * 0.45;
      return pack(mixT, '口鼻呼气羽流', skyTempC <= 5 ? '液化白雾小水滴' : '透明水蒸气');
    }
    return pack(skyTempC, '室外环境空气', skyTempC <= 0 ? '严寒空气' : '室外空气');
  }

  if (scene === 'mirror') {
    if (lx < 0.42 && ly > 0.38 && ly < 0.66) {
      return pack(tempC, '吹风机热风口', tempC >= 45 ? '高速暖风气流' : '常温气流');
    }
    if (lx > 0.4 && lx < 0.78 && ly > 0.18 && ly < 0.72) {
      return pack(20 + (tempC - 20) * 0.55, '浴室玻璃镜面', tempC >= 45 ? '水膜快速蒸发' : '凝结白雾水珠');
    }
    return pack(24, '浴室空气', '潮湿空气');
  }

  if (scene === 'clothesline' || scene === 'towel') {
    if (ly < 0.28 && (lx < 0.25 || lx > 0.75)) {
      return pack(tempC + 8, '太阳辐射区', '热辐射供能');
    }
    if (Math.abs(lx - 0.55) < 0.24 && ly > 0.30 && ly < 0.68) {
      // 蒸发吸热，湿布表面比气温略低 2~4℃
      return pack(tempC - 2.5, '湿织物蒸发面', '蒸发吸热降温');
    }
    return pack(tempC, '周围气流环境', '空气对流');
  }

  // 默认：beaker / sandbox / pressure（烧杯 / 高原气压 / 高压锅）
  const st = getWaterState(tempC, pressureAtm);
  const inFlameOrIce = Math.abs(lx - 0.52) < 0.20 && ly > 0.68 && ly < 0.88;
  const inBeakerCore = Math.abs(lx - 0.52) < 0.24 && ly >= 0.38 && ly <= 0.68;
  const inSteamZone = Math.abs(lx - 0.52) < 0.24 && ly >= 0.18 && ly < 0.38;
  const inLidOrCloud = Math.abs(lx - 0.52) < 0.28 && ly < 0.18;

  if (inFlameOrIce) {
    if (tempC <= 5) {
      return pack(Math.min(-4, tempC - 4), '冰块制冷槽', '吸热制冷源');
    }
    if (tempC > 26) {
      const flameT = Math.min(320, 120 + (tempC - 26) * 2.1);
      return pack(flameT, '酒精灯外焰区', '高温热源辐射');
    }
    return pack(24.0, '酒精灯底座', '未点燃常温');
  }

  if (inLidOrCloud && (scene === 'sandbox' || context.hasSkyTemp)) {
    const phase = skyTempC <= -5 ? '极冷凝华面' : (skyTempC <= 10 ? '低温液化冷凝面' : '上方冷盖/云层');
    return pack(skyTempC, '冷盖/高空云层', phase);
  }

  if (inBeakerCore) {
    // 烧杯内部存在轻微垂直热对流梯度（底部略高，顶层略低）
    const grad = tempC > 26 ? (ly - 0.52) * 5.0 : 0;
    if (context.plateauPhase === 'melting_plateau') {
      return pack(0.0, '冰水共存界面', '0℃ 熔化/凝固潜热平台');
    }
    if (context.plateauPhase === 'boiling_plateau') {
      return pack(boilC, '沸腾气液核心', `${boilC.toFixed(1)}℃ 沸腾潜热平台`);
    }
    if (st === 'solid') {
      return pack(tempC, '烧杯固态冰芯', '固态冰晶格');
    }
    if (st === 'gas') {
      return pack(Math.max(boilC, tempC + grad * 0.4), '剧烈沸腾区', `气液沸腾 (${pressureAtm.toFixed(2)} atm)`);
    }
    return pack(clampFloat(tempC + grad, 0.2, boilC - 0.2, tempC), '烧杯液态水核心', '液态热对流');
  }

  if (inSteamZone) {
    if (tempC >= 55) {
      const steamT = Math.min(tempC, boilC) - (0.38 - ly) * 45;
      return pack(Math.max(28, steamT), '上升水蒸气羽流', tempC >= boilC ? '高温蒸汽柱' : '温热蒸发水汽');
    }
    return pack(22 + (tempC - 22) * 0.2, '烧杯上方空气', '环境空气');
  }

  return pack(22.0, '实验室空气', `标准室温 (${pressureAtm.toFixed(2)} atm)`);
}
