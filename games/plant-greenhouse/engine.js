// 植物光合温室 (plant-greenhouse) - 纯科学仿真与探究校验核心引擎（零 DOM）

export const GERMINATION_OPTIMAL_TEMP = { min: 18, max: 32, peak: 25 };

export const WATER_STATES = {
  dry: {
    id: 'dry',
    label: '干燥无水',
    shortLabel: '干燥',
    emoji: '🏜️',
    desc: '杯底干纸巾，没有水分',
  },
  moist: {
    id: 'moist',
    label: '湿润纸巾',
    shortLabel: '湿润',
    emoji: '💧',
    desc: '刚好浸湿棉纸，水分与空气兼得',
  },
  flooded: {
    id: 'flooded',
    label: '完全淹没',
    shortLabel: '全淹没',
    emoji: '🌊',
    desc: '水位高过绿豆，完全隔绝空气',
  },
};

export const GERMINATION_VAR_LABELS = {
  water: '水分',
  tempC: '温度',
  air: '空气',
  light: '光照',
};

export const LIGHT_SIDES = {
  left: {
    id: 'left',
    label: '左侧窗台',
    emoji: '⬅️☀️',
    bendAngleDeg: -32,
    bendNormalized: -1,
    directionLabel: '向左弯向阳光',
    auxinSide: 'right',
    explanation: '阳光从左侧照来，右侧背光面生长素分布更多、细胞伸长更快，把植物茎推向左侧阳光！',
  },
  top: {
    id: 'top',
    label: '正上方天窗',
    emoji: '⬆️☀️',
    bendAngleDeg: 0,
    bendNormalized: 0,
    directionLabel: '笔直向上生长',
    auxinSide: 'even',
    explanation: '阳光从正上方均匀照射，茎的左右两侧生长速度一致，植物笔直向上生长！',
  },
  right: {
    id: 'right',
    label: '右侧窗台',
    emoji: '➡️☀️',
    bendAngleDeg: 32,
    bendNormalized: 1,
    directionLabel: '向右弯向阳光',
    auxinSide: 'left',
    explanation: '阳光从右侧照来，左侧背光面生长素分布更多、细胞伸长更快，把植物茎推向右侧阳光！',
  },
};

export const PLANT_ORGANS = {
  root: {
    id: 'root',
    name: '根',
    emoji: '🌱',
    color: '#a16207',
    roleTitle: '吸收水分与固定植株',
    roleDesc: '扎入土壤牢牢抓紧大地，通过细密根毛不断吸收水分和无机盐。',
  },
  stem: {
    id: 'stem',
    name: '茎',
    emoji: '🎋',
    color: '#15803d',
    roleTitle: '支撑植株与运输通道',
    roleDesc: '像立体交通管道一样，把根吸收的水送往叶片，把叶造的养分送往全身。',
  },
  leaf: {
    id: 'leaf',
    name: '叶',
    emoji: '🍃',
    color: '#16a34a',
    roleTitle: '光合作用的食物工厂',
    roleDesc: '叶片里满是叶绿体，吸收阳光、水和二氧化碳制造养分并释放氧气。',
  },
  flower_fruit: {
    id: 'flower_fruit',
    name: '花与果实',
    emoji: '🍅',
    color: '#dc2626',
    roleTitle: '授粉繁殖与孕育种子',
    roleDesc: '花朵经雄蕊到雌蕊授粉后发育成果实，保护里面的种子孕育新生命。',
  },
};

export const ORGAN_TASKS = [
  { id: 'absorb_water', prompt: '扎根土壤，吸收水分与无机盐', expectedOrgan: 'root' },
  { id: 'transport_support', prompt: '支撑枝叶，像管道一样上下运输水与养分', expectedOrgan: 'stem' },
  { id: 'make_food', prompt: '装满叶绿体，利用阳光进行光合作用制造养分', expectedOrgan: 'leaf' },
  { id: 'reproduce_seeds', prompt: '通过授粉孕育后代，保护并传播种子', expectedOrgan: 'flower_fruit' },
];

export const DISPERSAL_METHODS = {
  wind: { id: 'wind', name: '风力传播', emoji: '🌬️', shortName: '风力' },
  water: { id: 'water', name: '水力传播', emoji: '🌊', shortName: '水力' },
  animal: { id: 'animal', name: '动物毛发传播', emoji: '🐾', shortName: '动物毛发' },
  explosion: { id: 'explosion', name: '自身弹射传播', emoji: '💥', shortName: '自身弹射' },
};

export const SEED_DISPERSAL = {
  dandelion: {
    id: 'dandelion',
    name: '蒲公英',
    emoji: '🌼',
    method: 'wind',
    trait: '轻盈细小，顶端长着白色绒毛降落伞',
    desc: '微风一吹，白色冠毛就像降落伞一样带着种子飘向远方！',
  },
  coconut: {
    id: 'coconut',
    name: '椰子',
    emoji: '🥥',
    method: 'water',
    trait: '外壳厚实防水，中果皮疏松充满空气能漂浮',
    desc: '掉落海面后随海浪漂流到新的海岸沙滩上生根发芽！',
  },
  cocklebur: {
    id: 'cocklebur',
    name: '苍耳',
    emoji: '🌿',
    method: 'animal',
    trait: '果实表面布满弯曲的小倒钩刺',
    desc: '小动物或行人路过时，倒钩刺牢牢勾住皮毛搭顺风车去远方！',
  },
  balsam: {
    id: 'balsam',
    name: '凤仙花（豌豆类）',
    emoji: '🫛',
    method: 'explosion',
    trait: '成熟果荚干燥紧绷，轻轻一碰就会猛然卷曲裂开',
    desc: '果皮像小弹簧一样突然爆裂，把成熟种子远远弹射出去！',
  },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * 规范化单个绿豆萌发培育杯参数。
 */
export function normalizeGerminationCup(raw = {}) {
  const water = WATER_STATES[raw?.water] ? raw.water : 'dry';
  const parsedTemp = Number(raw?.tempC);
  const tempC = Number.isFinite(parsedTemp) ? clamp(Math.round(parsedTemp), 0, 50) : 25;
  const air = raw?.air !== false;
  const light = raw?.light !== false;
  return { water, tempC, air, light };
}

/**
 * 评估单个绿豆萌发培育杯的科学结果：
 * - 湿润 (moist) + 适宜温度 (18..32℃) + 充足空气 (air: true) -> 成功萌发！
 * - 黑暗 (light: false) 同样能够萌发（子叶自带养分，芽呈淡黄色且略高）。
 * - 完全淹没 (flooded) 会隔绝空气导致缺氧无法萌发。
 */
export function evaluateGerminationCup(cupInput = {}) {
  const cup = normalizeGerminationCup(cupInput);

  if (cup.water === 'dry') {
    return {
      sprouted: false,
      sproutHeightMm: 0,
      status: 'dormant_dry',
      reason: '缺少水分：干燥的种子无法吸收水分软化种皮，保持休眠。',
      effectiveAir: cup.air,
      isDarkSprout: false,
    };
  }

  if (cup.water === 'flooded') {
    return {
      sprouted: false,
      sproutHeightMm: 0,
      status: 'suffocated',
      reason: '完全淹没缺氧：水淹过头隔绝了空气，绿豆无法呼吸而窒息！',
      effectiveAir: false,
      isDarkSprout: false,
    };
  }

  if (!cup.air) {
    return {
      sprouted: false,
      sproutHeightMm: 0,
      status: 'no_air',
      reason: '密封缺氧：瓶口密封隔绝了空气，种子缺少氧气呼吸无法萌发。',
      effectiveAir: false,
      isDarkSprout: false,
    };
  }

  if (cup.tempC < GERMINATION_OPTIMAL_TEMP.min) {
    return {
      sprouted: false,
      sproutHeightMm: 0,
      status: 'too_cold',
      reason: '温度过低：低温让种子细胞陷入休眠，难以萌发出芽。',
      effectiveAir: true,
      isDarkSprout: false,
    };
  }

  if (cup.tempC > GERMINATION_OPTIMAL_TEMP.max) {
    return {
      sprouted: false,
      sproutHeightMm: 0,
      status: 'too_hot',
      reason: '温度过高：过热的环境破坏了种子的胚芽活力，无法萌发。',
      effectiveAir: true,
      isDarkSprout: false,
    };
  }

  // 适宜条件：萌发成功（黑暗中同样能发芽，且因避光伸长呈淡黄色略高）
  const distFromPeak = Math.abs(cup.tempC - GERMINATION_OPTIMAL_TEMP.peak);
  const tempFitness = clamp(1 - (distFromPeak / 9) ** 2, 0.35, 1);
  const darkStretch = cup.light ? 1 : 1.15;
  const sproutHeightMm = Math.round((16 + tempFitness * 20) * darkStretch);

  return {
    sprouted: true,
    sproutHeightMm,
    status: cup.light ? 'sprouted_green' : 'sprouted_dark',
    reason: cup.light
      ? '萌发成功！水分、空气和温暖温度齐备，长出了健壮翠绿的小豆芽！'
      : '黑暗里也发芽啦！种子萌发靠子叶储存的营养，不需要光照（豆芽呈淡黄且更细长）！',
    effectiveAir: true,
    isDarkSprout: !cup.light,
  };
}

/**
 * 严格校验控制变量法（单一变量对照原则）：
 * 验证 A、B 两杯是否【恰好只改变 targetVariable 这一个变量】，
 * 且对于 water / tempC / air 必须形成“一杯发芽、一杯不发芽”的鲜明对照；
 * 对于 light（验证黑暗也能发芽）则必须形成“两杯均发芽，仅光照不同”的严谨对照。
 */
export function checkControlledExperiment(cupAInput, cupBInput, targetVariable) {
  const cupA = normalizeGerminationCup(cupAInput);
  const cupB = normalizeGerminationCup(cupBInput);
  const evalA = evaluateGerminationCup(cupA);
  const evalB = evaluateGerminationCup(cupB);

  const changedVariables = [];
  if (cupA.water !== cupB.water) changedVariables.push('water');
  if (Math.abs(cupA.tempC - cupB.tempC) >= 1) changedVariables.push('tempC');
  if (cupA.air !== cupB.air) changedVariables.push('air');
  if (cupA.light !== cupB.light) changedVariables.push('light');

  if (changedVariables.length === 0) {
    return {
      valid: false,
      reason: 'no_difference',
      changedVariables,
      evalA,
      evalB,
      contrast: 'none',
      feedback: 'A、B 两杯的所有条件完全相同，还没有形成对比哦！试着改变要研究的那个条件吧！',
    };
  }

  if (changedVariables.length > 1) {
    const names = changedVariables.map((v) => GERMINATION_VAR_LABELS[v] || v).join('、');
    return {
      valid: false,
      reason: 'multiple_variables',
      changedVariables,
      evalA,
      evalB,
      contrast: 'confounded',
      feedback: `不符合控制变量法！A、B 两杯同时改变了 ${changedVariables.length} 个条件（${names}），这样分不清究竟是谁影响了发芽。请只保留 1 个不同条件，把其余条件调成完全一致！`,
    };
  }

  const onlyChanged = changedVariables[0];
  if (targetVariable && onlyChanged !== targetVariable) {
    const expectedLabel = GERMINATION_VAR_LABELS[targetVariable] || targetVariable;
    const actualLabel = GERMINATION_VAR_LABELS[onlyChanged] || onlyChanged;
    return {
      valid: false,
      reason: 'wrong_variable',
      changedVariables,
      evalA,
      evalB,
      contrast: 'wrong_target',
      feedback: `现在两杯只改变了“${actualLabel}”，但本关要探究的是“${expectedLabel}”的影响哦！`,
    };
  }

  if (targetVariable === 'light') {
    if (!evalA.sprouted || !evalB.sprouted) {
      return {
        valid: false,
        reason: 'neither_or_one_failed',
        changedVariables,
        evalA,
        evalB,
        contrast: 'incomplete',
        feedback: '虽然只改变了光照，但基础条件（湿润水分、通气、温暖室温）还没调好，绿豆没法正常发芽哦！',
      };
    }
    return {
      valid: true,
      reason: 'ok',
      changedVariables,
      evalA,
      evalB,
      contrast: 'both_sprouted',
      feedback: '太严谨啦！除光照外其余条件完全一致，结果阳光杯和黑暗杯全都发芽了，证明萌发不需要光！',
    };
  }

  // water / tempC / air 必须形成一杯发芽、一杯不发芽的清晰对照
  if (evalA.sprouted && evalB.sprouted) {
    return {
      valid: false,
      reason: 'both_sprouted',
      changedVariables,
      evalA,
      evalB,
      contrast: 'both_sprouted',
      feedback: '两杯绿豆都发芽啦！请把其中一杯的目标条件拉大差距，形成“一杯发芽、一杯不发芽”的鲜明对照！',
    };
  }

  if (!evalA.sprouted && !evalB.sprouted) {
    return {
      valid: false,
      reason: 'neither_sprouted',
      changedVariables,
      evalA,
      evalB,
      contrast: 'neither_sprouted',
      feedback: '两杯绿豆都没有发芽哦！请让其中一杯满足发芽条件，另一杯只改变探究变量来形成对比！',
    };
  }

  return {
    valid: true,
    reason: 'ok',
    changedVariables,
    evalA,
    evalB,
    contrast: 'one_sprouted',
    feedback: '控制变量法满分！A、B 两杯只改变了一个条件，清清楚楚对比出了发芽与不发芽的原因！',
  };
}

/**
 * 光合作用温度钟形效率曲线 (0..1)：
 * - 极冷 (< 5℃) 或酷热 (> 45℃) 酶失活，速率趋近于 0 (<= 0.05)
 * - 黄金温区 (20..32℃) 高效运转 (0.95..1.00)，26℃ 达到峰值 1.00
 */
export function tempBellCurve(tempC = 25) {
  const t = Number(tempC);
  if (!Number.isFinite(t)) return 0;
  if (t <= 2 || t >= 48) return 0;
  if (t < 5) {
    return roundTo(((t - 2) / 3) * 0.04, 3);
  }
  if (t > 45) {
    return roundTo(((48 - t) / 3) * 0.04, 3);
  }
  if (t < 20) {
    // 5..20℃ 平滑上升 0.04 -> 0.95
    const x = (t - 5) / 15;
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * x);
    return roundTo(0.04 + eased * 0.91, 3);
  }
  if (t <= 32) {
    // 20..32℃ 黄金高产温区，26℃ 峰值 1.00，边界 0.95
    const d = Math.abs(t - 26) / 6;
    return roundTo(1 - 0.05 * d * d, 3);
  }
  // 32..45℃ 平滑下降 0.95 -> 0.04
  const x = (t - 32) / 13;
  const eased = 0.5 + 0.5 * Math.cos(Math.PI * x);
  return roundTo(0.04 + eased * 0.91, 3);
}

export const LIGHT_SPECTRUMS = {
  white: {
    id: 'white',
    label: '全光谱白光',
    shortLabel: '白光 全谱',
    emoji: '☀️',
    wavelengthNm: 550,
    wavelengthLabel: '400–700nm',
    ratePct: 100,
    efficiency: 1.0,
    absorbedPct: 86,
    reflectedPct: 14,
    color: '#f59e0b',
    barColor: '#eab308',
    beamRgb: '253, 224, 71',
    note: '太阳白光包含红光与蓝紫光等全波段光能，叶绿素吸收最充分，光合效率 100%！',
  },
  red: {
    id: 'red',
    label: '红光补光灯',
    shortLabel: '红光 660nm',
    emoji: '🔴',
    wavelengthNm: 660,
    wavelengthLabel: '660nm',
    ratePct: 92,
    efficiency: 0.92,
    absorbedPct: 92,
    reflectedPct: 8,
    color: '#ef4444',
    barColor: '#ef4444',
    beamRgb: '248, 113, 113',
    note: '叶绿素 a/b 对 660nm 红光强烈吸收，光合作用效率高达约 92%！',
  },
  blue: {
    id: 'blue',
    label: '蓝光补光灯',
    shortLabel: '蓝光 450nm',
    emoji: '🔵',
    wavelengthNm: 450,
    wavelengthLabel: '450nm',
    ratePct: 88,
    efficiency: 0.88,
    absorbedPct: 88,
    reflectedPct: 12,
    color: '#2563eb',
    barColor: '#3b82f6',
    beamRgb: '96, 165, 250',
    note: '叶绿素和类胡萝卜素高效吸收 450nm 蓝紫光，光合作用效率高达约 88%！',
  },
  green: {
    id: 'green',
    label: '绿光补光灯',
    shortLabel: '绿光 530nm',
    emoji: '🟢',
    wavelengthNm: 530,
    wavelengthLabel: '530nm',
    ratePct: 18,
    efficiency: 0.18,
    absorbedPct: 18,
    reflectedPct: 82,
    color: '#16a34a',
    barColor: '#22c55e',
    beamRgb: '74, 222, 128',
    note: '植物叶片呈绿色正是因为叶绿素大量反射 530nm 绿光，几乎不吸收它，光合效率仅约 18%！',
  },
};

/**
 * 计算不同单色/白光波长的光合作用光谱效率：
 * - 白光 100%，红光 ~92%，蓝光 ~88%，绿光 ~18%（叶绿素反射绿光！）
 */
export function computeActionSpectrumRate(wavelengthColor = 'white') {
  const key = typeof wavelengthColor === 'string' ? wavelengthColor.trim().toLowerCase() : 'white';
  const entry = LIGHT_SPECTRUMS[key] || LIGHT_SPECTRUMS.white;
  return { ...entry };
}

/**
 * 光合作用真实限制因子模型：
 * rate = min(lightFactor, waterFactor, co2Factor) * tempBellCurve(tempC) * spectrum.efficiency
 * 返回：{ ratePct, o2BubblesPerSec, glucoseRate, status, limitingFactor, growthStage, factors, spectrum }
 */
export function computePhotosynthesis({
  lightPct = 0,
  waterPct = 0,
  co2Pct = 0,
  tempC = 25,
  lightColor = 'white',
} = {}) {
  const light = clamp(Number.isFinite(Number(lightPct)) ? Number(lightPct) : 0, 0, 100);
  const water = clamp(Number.isFinite(Number(waterPct)) ? Number(waterPct) : 0, 0, 100);
  const co2 = clamp(Number.isFinite(Number(co2Pct)) ? Number(co2Pct) : 0, 0, 100);
  const temp = Number.isFinite(Number(tempC)) ? Number(tempC) : 25;
  const spectrum = computeActionSpectrumRate(lightColor);

  const lightFactor = roundTo(light / 100, 3);
  const waterFactor = roundTo(water / 100, 3);
  const co2Factor = roundTo(co2 / 100, 3);
  const tempFactor = tempBellCurve(temp);

  const effectiveLightFactor = roundTo(lightFactor * spectrum.efficiency, 3);
  const resourceMin = Math.min(lightFactor, waterFactor, co2Factor);
  const rawRate = clamp(resourceMin * tempFactor * spectrum.efficiency, 0, 1);

  const ratePct = Math.round(rawRate * 100);
  const o2BubblesPerSec = roundTo(rawRate * 12, 1);
  const glucoseRate = roundTo(rawRate * 10, 2);

  // 识别限制因子（木桶最短木板）
  let limitingFactor = 'none';
  if (ratePct < 75 || Math.min(effectiveLightFactor, waterFactor, co2Factor, tempFactor) < 0.75) {
    const entries = [
      ['light', effectiveLightFactor],
      ['water', waterFactor],
      ['co2', co2Factor],
      ['temperature', tempFactor],
    ];
    entries.sort((a, b) => a[1] - b[1]);
    limitingFactor = entries[0][0];
    if (limitingFactor === 'light' && spectrum.id === 'green' && light >= 40) {
      limitingFactor = 'spectrum';
    }
  }

  let status = 'moderate';
  if (temp < 5) {
    status = 'too_cold';
  } else if (temp > 45) {
    status = 'too_hot';
  } else if (light <= 2) {
    status = 'no_light';
  } else if (ratePct < 15) {
    status = 'stalled';
  } else if (ratePct < 45) {
    status = 'slow';
  } else if (ratePct < 75) {
    status = 'active';
  } else {
    status = 'vigorous';
  }

  let growthStage = 0;
  if (ratePct >= 80) growthStage = 4;
  else if (ratePct >= 62) growthStage = 3;
  else if (ratePct >= 40) growthStage = 2;
  else if (ratePct >= 15) growthStage = 1;

  return {
    ratePct,
    o2BubblesPerSec,
    glucoseRate,
    status,
    limitingFactor,
    growthStage,
    spectrum,
    factors: {
      light: lightFactor,
      effectiveLight: effectiveLightFactor,
      water: waterFactor,
      co2: co2Factor,
      temperature: tempFactor,
      spectrum: spectrum.efficiency,
    },
  };
}

/**
 * 计算 24 小时昼夜循环气体收支平衡：
 * - 白天（约 05:30–19:30）：光合作用 > 呼吸作用，净释放 O₂、净吸收 CO₂
 * - 黎明 / 黄昏光补偿点：光合速率 ≈ 呼吸速率，净气体交换接近 0
 * - 夜晚：光合停止，仅有呼吸作用，净消耗 O₂、净释放 CO₂
 */
export function computeDiurnalGasBalance(
  hourOfDay = 12,
  tempC = 25,
  waterPct = 80,
  lightColor = 'white',
  co2Pct = 85,
) {
  const rawH = Number(hourOfDay);
  const wrapped = Number.isFinite(rawH) ? (((rawH % 24) + 24) % 24) : 12;
  const temp = clamp(Number.isFinite(Number(tempC)) ? Number(tempC) : 25, 0, 50);
  const water = clamp(Number.isFinite(Number(waterPct)) ? Number(waterPct) : 80, 0, 100);
  const co2 = clamp(Number.isFinite(Number(co2Pct)) ? Number(co2Pct) : 85, 0, 100);
  const spectrum = computeActionSpectrumRate(lightColor);

  // 自然太阳光照曲线（05:30 日出，12:30 峰值 100%，19:30 日落）
  let solarPct = 0;
  if (wrapped > 5.5 && wrapped < 19.5) {
    const phase = (wrapped - 5.5) / 14;
    solarPct = Math.round(Math.pow(Math.sin(Math.PI * phase), 1.2) * 100);
  }

  // 呼吸作用全天 24h 持续进行，随温度升高而增强（35℃ 达峰，极端高温酶钝化回落）
  let tempRespFactor = 1.0;
  if (temp <= 2) {
    tempRespFactor = 0.22;
  } else if (temp <= 35) {
    tempRespFactor = 0.22 + ((temp - 2) / 33) * 1.12;
  } else {
    tempRespFactor = Math.max(0.28, 1.34 - ((temp - 35) / 15) * 1.04);
  }
  const respirationO2Consumed = roundTo(2.2 * tempRespFactor, 2);
  const respirationCO2Released = respirationO2Consumed;

  // 总光合作用（受太阳光强、光色光谱、水分、CO₂、温度共同限制）
  const photo = computePhotosynthesis({
    lightPct: solarPct,
    waterPct: water,
    co2Pct: co2,
    tempC: temp,
    lightColor: spectrum.id,
  });
  const grossO2Produced = roundTo((photo.ratePct / 100) * 12.0, 2);
  const grossCO2Absorbed = grossO2Produced;

  // 净气体收支（正值=净释氧/净吸CO₂，负值=净耗氧/净排CO₂）
  const netO2Release = roundTo(grossO2Produced - respirationO2Consumed, 2);
  const netCO2Absorption = roundTo(grossCO2Absorbed - respirationCO2Released, 2);
  const netCO2Release = roundTo(-netCO2Absorption, 2);

  const isDaytime = solarPct > 0;
  const isCompensationPoint = isDaytime && Math.abs(netO2Release) <= 0.65;

  let phase = 'night_respiration';
  let phaseLabel = '🌙 夜晚 · 仅呼吸作用（消耗 O₂、释放 CO₂）';
  if (netO2Release > 0.65) {
    phase = 'day_photosynthesis';
    phaseLabel = '☀️ 白天 · 光合 > 呼吸（净释放 O₂、吸收 CO₂）';
  } else if (isCompensationPoint) {
    phase = 'compensation_point';
    phaseLabel = '🌅 光补偿点 · 光合 ≈ 呼吸（气体收支平衡）';
  } else if (isDaytime) {
    phase = 'weak_light_respiration';
    phaseLabel = '🌥️ 微光/受限 · 呼吸 > 光合（净消耗 O₂）';
  }

  const wholeH = Math.floor(wrapped);
  const mins = Math.round((wrapped - wholeH) * 60);
  const adjH = mins === 60 ? (wholeH + 1) % 24 : wholeH;
  const adjM = mins === 60 ? 0 : mins;
  const timeLabel = `${String(adjH).padStart(2, '0')}:${String(adjM).padStart(2, '0')}`;

  // 温室局部气体浓度估算（ppm 与 O₂ 体积分数 %）
  const co2Ppm = Math.round(clamp(420 - netCO2Absorption * 16 + (co2 - 80) * 1.4, 210, 880));
  const o2Pct = roundTo(clamp(20.95 + netO2Release * 0.045, 20.4, 21.8), 2);

  return {
    hourOfDay: roundTo(wrapped, 2),
    timeLabel,
    solarPct,
    spectrum,
    photoRatePct: photo.ratePct,
    grossO2Produced,
    respirationO2Consumed,
    respirationCO2Released,
    netO2Release,
    netCO2Absorption,
    netCO2Release,
    co2Ppm,
    o2Pct,
    isDaytime,
    isCompensationPoint,
    phase,
    phaseLabel,
  };
}

/**
 * 生成 24 小时完整气体收支采样曲线，用于 LiveChart 绘制 O₂ 净释放与 CO₂ 净吸收曲线。
 */
export function computeDiurnalCurveSeries(tempC = 25, waterPct = 80, lightColor = 'white', co2Pct = 85) {
  const o2Points = [];
  const co2Points = [];
  const respPoints = [];
  for (let h = 0; h <= 24; h += 0.5) {
    const sample = computeDiurnalGasBalance(h === 24 ? 23.99 : h, tempC, waterPct, lightColor, co2Pct);
    o2Points.push({ x: h, y: sample.netO2Release });
    co2Points.push({ x: h, y: sample.netCO2Release });
    respPoints.push({ x: h, y: 0 });
  }
  return { o2Points, co2Points, zeroLine: respPoints };
}

/**
 * 计算叶片保卫细胞气孔开合度与蒸腾速率：
 * - 明亮湿润白天：保卫细胞吸水膨胀，气孔大开（70%–95%），蒸腾旺盛并高效换气
 * - 干旱缺水（waterPct 低）：保卫细胞失水萎蔫，气孔紧急闭合（<= 18%）以保水自救
 * - 黑暗无光（lightPct 低）：气孔自然闭合（<= 14%），减少夜间水分流失
 */
export function computeTranspirationState(lightPct = 80, waterPct = 80, tempC = 25) {
  const light = clamp(Number.isFinite(Number(lightPct)) ? Number(lightPct) : 0, 0, 100);
  const water = clamp(Number.isFinite(Number(waterPct)) ? Number(waterPct) : 0, 0, 100);
  const temp = clamp(Number.isFinite(Number(tempC)) ? Number(tempC) : 25, 0, 50);

  // 光照诱导保卫细胞钾离子内流开启气孔；黑暗中降至约 7%
  const lightDriver = 0.07 + 0.93 * Math.pow(light / 100, 0.72);

  // 土壤水分决定保卫细胞膨压：缺水 (<20%) 触发脱落酸闭合保水
  let waterDriver;
  if (water <= 5) {
    waterDriver = 0.04;
  } else if (water < 25) {
    waterDriver = 0.04 + ((water - 5) / 20) * 0.36;
  } else {
    waterDriver = 0.4 + ((water - 25) / 75) * 0.6;
  }

  // 极冷或酷热胁迫部分关孔
  let tempMod = 1;
  if (temp < 8) {
    tempMod = clamp(0.28 + (temp / 8) * 0.72, 0.28, 1);
  } else if (temp > 39) {
    tempMod = clamp(1 - (temp - 39) * 0.068, 0.22, 1);
  }

  const aperturePct = Math.round(clamp(lightDriver * waterDriver * tempMod * 100, 0, 100));
  const apertureNorm = roundTo(aperturePct / 100, 3);
  const turgorPct = Math.round(clamp(waterDriver * 95 + (light > 15 ? 5 : 0), 4, 100));

  // 蒸腾速率 (mL/h)：受气孔开度与气温蒸汽压差 (VPD) 共同驱动
  const vpdFactor = clamp(0.32 + (temp / 32) * 1.15, 0.2, 1.95);
  const transpirationMlPerHr = roundTo(apertureNorm * 18.0 * vpdFactor, 2);
  const vaporParticlesPerSec = roundTo(apertureNorm * 9.5 * clamp(vpdFactor, 0.4, 1.6), 1);

  let status = 'half_open';
  let statusLabel = '气孔半开 · 温和蒸腾';
  let guardCellNote = '保卫细胞适度膨压，气孔半开平衡着 CO₂ 吸收与水分散失。';

  if (water < 20) {
    status = 'closed_drought';
    statusLabel = '干旱闭孔 · 保水自救';
    guardCellNote = '土壤缺水！保卫细胞失水皱缩变直，气孔紧急闭合锁住体内水分。';
  } else if (light <= 8) {
    status = 'closed_dark';
    statusLabel = '夜间闭孔 · 减少失水';
    guardCellNote = '夜晚或无光环境下不需要大量吸收 CO₂，保卫细胞放松并闭合气孔保水。';
  } else if (temp > 42 || temp < 5) {
    status = 'closed_stress';
    statusLabel = '极端温度 · 保护性收缩';
    guardCellNote = temp > 42
      ? '高温酷热触发午休闭孔保护，防止叶片失水过快萎蔫！'
      : '严寒低温使保卫细胞活性下降，气孔收缩减少蒸腾。';
  } else if (aperturePct >= 65) {
    status = 'wide_open';
    statusLabel = '气孔大开 · 旺盛蒸腾';
    guardCellNote = '阳光充足且水分充沛！一对肾形保卫细胞吸水膨胀弯曲，张开气孔吐出水蒸气与 O₂、吸入 CO₂！';
  }

  return {
    aperturePct,
    apertureNorm,
    turgorPct,
    transpirationMlPerHr,
    vaporParticlesPerSec,
    status,
    statusLabel,
    guardCellNote,
  };
}

/**
 * 计算植物向光弯曲参数。
 */
export function computeStemBend(lightSide = 'top') {
  const info = LIGHT_SIDES[lightSide] || LIGHT_SIDES.top;
  return { ...info };
}

/**
 * 校验植物器官分工配对结果。
 */
export function evaluateOrganMatching(organMatches = {}) {
  const safe = organMatches && typeof organMatches === 'object' ? organMatches : {};
  let correctCount = 0;
  const results = {};
  for (const task of ORGAN_TASKS) {
    const chosen = safe[task.id] || '';
    const isCorrect = chosen === task.expectedOrgan;
    if (isCorrect) correctCount++;
    results[task.id] = { chosen, expected: task.expectedOrgan, isCorrect };
  }
  return {
    allCorrect: correctCount === ORGAN_TASKS.length,
    correctCount,
    total: ORGAN_TASKS.length,
    results,
  };
}

/**
 * 校验 4 种植物种子传播方式配对结果。
 */
export function evaluateSeedDispersal(assignments = {}) {
  const safe = assignments && typeof assignments === 'object' ? assignments : {};
  const seedIds = Object.keys(SEED_DISPERSAL);
  let correctCount = 0;
  const results = {};

  for (const seedId of seedIds) {
    const expected = SEED_DISPERSAL[seedId].method;
    const chosen = safe[seedId] || '';
    const isCorrect = chosen === expected;
    if (isCorrect) correctCount++;
    results[seedId] = { chosen, expected, isCorrect };
  }

  return {
    allCorrect: correctCount === seedIds.length,
    correctCount,
    total: seedIds.length,
    results,
  };
}

/**
 * 校验当前实验台状态 labState 是否达成关卡 level 的科学探究目标。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验台还在准备中，请再试一次。', details: {} };
  }

  const goal = level.goal;
  const details = {};

  // 1. 种子萌发控制变量对照实验校验（第 1–4 关）
  if (goal.controlledExperiment) {
    const spec = goal.controlledExperiment;
    const cupA = normalizeGerminationCup(labState.cupA);
    const cupB = normalizeGerminationCup(labState.cupB);

    let checkRes;
    if (spec.targetVariable === 'air_or_flood') {
      // 第 2 关：既支持“只改水分(湿润 vs 全淹没导致缺氧)”，也支持“只改空气(通气 vs 密封缺氧)”
      const airCheck = checkControlledExperiment(cupA, cupB, 'air');
      const waterCheck = checkControlledExperiment(cupA, cupB, 'water');
      const hasSuffocated = waterCheck.evalA.status === 'suffocated' || waterCheck.evalB.status === 'suffocated';
      if (airCheck.valid) {
        checkRes = airCheck;
      } else if (waterCheck.valid && hasSuffocated) {
        checkRes = waterCheck;
      } else if (airCheck.reason === 'multiple_variables') {
        checkRes = airCheck;
      } else if (waterCheck.valid && !hasSuffocated) {
        checkRes = {
          ...waterCheck,
          valid: false,
          reason: 'wrong_contrast_type',
          feedback: '你对比的是“干燥缺水”，但本关要验证的是“缺氧/全淹没”哦！试试把其中一杯设为“完全淹没”或“密封缺氧”吧！',
        };
      } else {
        checkRes = {
          ...airCheck,
          valid: false,
          feedback: '请只改变 1 个与空气相关的条件（让一杯湿润通气发芽，另一杯完全淹没或密封隔绝空气），其他条件保持完全相同！',
        };
      }
    } else {
      checkRes = checkControlledExperiment(cupA, cupB, spec.targetVariable);
      if (checkRes.valid && spec.requireNonSproutStatus) {
        const statuses = [checkRes.evalA.status, checkRes.evalB.status];
        if (!statuses.includes(spec.requireNonSproutStatus)) {
          checkRes = {
            ...checkRes,
            valid: false,
            reason: 'wrong_contrast_type',
            feedback: '这一关要对比“湿润有水”和“干燥无水”哦！把不发芽的那一杯调成干燥无水再试一次！',
          };
        }
      }
    }

    details.controlledCheck = checkRes;
    if (!checkRes.valid) {
      return {
        passed: false,
        reason: checkRes.reason,
        feedback: checkRes.feedback,
        details,
      };
    }
  }

  // 2. 光合作用实验校验（第 5–8 关）
  if (goal.minPhotoRate !== undefined || goal.minO2Bubbles !== undefined) {
    const photo = computePhotosynthesis({
      lightPct: labState.lightPct,
      waterPct: labState.waterPct,
      co2Pct: labState.co2Pct,
      tempC: labState.tempC,
    });
    details.photosynthesis = photo;

    if (goal.minPhotoRate !== undefined && photo.ratePct < goal.minPhotoRate) {
      const limitTips = {
        light: '光照还不够充足，把太阳灯调亮一些，让叶绿体吸收更多光能吧！',
        water: '土壤有点缺水啦！多浇点水，根系才能源源不断把水送到叶片！',
        co2: '温室里二氧化碳原料太少了，调大 CO₂ 气阀看看氧气泡的变化！',
        temperature: (labState.tempC ?? 25) < 18
          ? '温室现在太冷了！把空调往温暖舒适的方向调一调！'
          : '温室现在太热像蒸笼啦！把空调降温到温暖舒适的范围吧！',
        none: '光合作用已经在进行了，再把各项条件微调优化一下，让氧气泡喷涌得更欢快吧！',
      };
      return {
        passed: false,
        reason: 'lowPhotoRate',
        feedback: `当前光合速率为 ${photo.ratePct}%，还没达到目标高效状态哦！提示：${limitTips[photo.limitingFactor] || limitTips.none}`,
        details,
      };
    }

    if (goal.minO2Bubbles !== undefined && photo.o2BubblesPerSec < goal.minO2Bubbles) {
      return {
        passed: false,
        reason: 'lowO2Bubbles',
        feedback: `当前每秒产生 ${photo.o2BubblesPerSec} 个氧气泡，再把光、水、CO₂ 和温度一起调到巅峰，让大树结满果实吧！`,
        details,
      };
    }
  }

  // 3. 向光性实验校验（第 9 关）
  if (Array.isArray(goal.requiredTestedLightSides) && goal.requiredTestedLightSides.length > 0) {
    const tested = Array.from(new Set([
      ...(Array.isArray(labState.testedLightSides) ? labState.testedLightSides : []),
      ...(labState.lightSide ? [labState.lightSide] : []),
    ]));
    details.testedLightSides = tested;
    const missing = goal.requiredTestedLightSides.filter((s) => !tested.includes(s));
    if (missing.length > 0) {
      const names = missing.map((s) => LIGHT_SIDES[s]?.label || s).join('、');
      return {
        passed: false,
        reason: 'missingLightSides',
        feedback: `还没把太阳灯移到 ${names} 观察过植物弯曲方向哦，三个方向都试试再验证吧！`,
        details,
      };
    }
  }

  if (goal.requiredLightSide && labState.lightSide !== goal.requiredLightSide) {
    const targetName = LIGHT_SIDES[goal.requiredLightSide]?.label || goal.requiredLightSide;
    return {
      passed: false,
      reason: 'wrongLightSide',
      feedback: `别忘了最后把太阳灯停在“${targetName}”，让小盆栽明显弯向那一侧哦！`,
      details,
    };
  }

  // 4. 植物器官结构分工配对校验（第 10 关）
  if (goal.requireAllOrgansMatched) {
    const organEval = evaluateOrganMatching(labState.organMatches);
    details.organEval = organEval;
    if (!organEval.allCorrect) {
      const answeredCount = Object.values(organEval.results).filter((r) => Boolean(r.chosen)).length;
      if (answeredCount < organEval.total) {
        return {
          passed: false,
          reason: 'organIncomplete',
          feedback: `已经配对了 ${answeredCount} / ${organEval.total} 项植物本领，把全部器官分工都选完再验证吧！`,
          details,
        };
      }
      return {
        passed: false,
        reason: 'organWrong',
        feedback: `有 ${organEval.total - organEval.correctCount} 项器官本领配对不太准确哦！点击画布观察根、茎、叶、花与果实的动态再检查一下！`,
        details,
      };
    }
  }

  // 5. 小蜜蜂授粉结果校验（第 11 关）
  if (goal.minPollinatedCount !== undefined) {
    const count = Math.max(0, Math.floor(Number(labState.pollinatedCount) || 0));
    details.pollinatedCount = count;
    if (count < goal.minPollinatedCount) {
      return {
        passed: false,
        reason: 'pollinationIncomplete',
        feedback: count === 0
          ? '还没有完成授粉哦！先让小蜜蜂飞去“雄蕊”沾满花粉，再飞到“雌蕊”柱头上送花粉吧！'
          : `已经成功授粉 ${count} / ${goal.minPollinatedCount} 朵花啦！再指挥小蜜蜂完成剩下的授粉，看看果实的诞生吧！`,
        details,
      };
    }
  }

  // 6. 种子传播方式配对校验（第 12 关）
  if (goal.requireAllDispersalMatched) {
    const dispEval = evaluateSeedDispersal(labState.dispersalMatches);
    details.dispersalEval = dispEval;
    if (!dispEval.allCorrect) {
      const answeredCount = Object.values(dispEval.results).filter((r) => Boolean(r.chosen)).length;
      if (answeredCount < dispEval.total) {
        return {
          passed: false,
          reason: 'dispersalIncomplete',
          feedback: `已经帮 ${answeredCount} / ${dispEval.total} 种植物选好了旅行方式，把 4 种种子全部送去旅行再验证吧！`,
          details,
        };
      }
      return {
        passed: false,
        reason: 'dispersalWrong',
        feedback: `还有 ${dispEval.total - dispEval.correctCount} 种植物的传播方式选错啦！仔细看看蒲公英的绒毛、椰子的浮壳、苍耳的倒钩和凤仙花的果荚吧！`,
        details,
      };
    }
  }

  // 7. 科学结论选择题校验
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清晰啦！别忘了在下面勾选你总结出的科学结论哦！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验操作很棒，但科学结论还偏了一点点！结合刚刚亲眼看到的现象再读一遍选项吧！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你真是一位小小植物科学家！',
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
