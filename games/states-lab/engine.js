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

/**
 * 根据摄氏温度判断水的三态：
 * <= 0℃ -> 'solid' (冰)
 * 1..99℃ (0 < tempC < 100) -> 'liquid' (水)
 * >= 100℃ -> 'gas' (水蒸气)
 */
export function getWaterState(tempC) {
  const t = Number(tempC);
  if (!Number.isFinite(t)) return 'liquid';
  if (t <= 0) return 'solid';
  if (t >= 100) return 'gas';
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
