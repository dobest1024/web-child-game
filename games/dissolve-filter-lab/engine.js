// 溶解、分离与净水实验室 (dissolve-filter-lab) - 纯科学化学溶解、分离与净水核心引擎（零 DOM）

export const GRAMS_PER_SPOON = 5; // 每勺标准取样 5 g
export const DEFAULT_WATER_ML = 100; // 标准烧杯水量 100 mL
export const MIN_TEMP_C = 5;
export const MAX_TEMP_C = 100;
export const MAX_SPOONS = 12;

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

// ================= 1. 溶解与溶解度模型 =================

export const SUBSTANCES = {
  salt: {
    id: 'salt',
    name: '食盐',
    emoji: '🧂',
    soluble: true,
    defaultGrams: 10,
    baseRate: 0.72, // g/s 基准溶解速率
    maxGrams: (tempC = 20) => {
      const t = clamp(tempC, MIN_TEMP_C, MAX_TEMP_C);
      // 氯化钠溶解度受温度影响很小：20°C 约 36.0 g/100mL，80°C 约 38.4 g/100mL
      return roundTo(35.2 + 0.04 * t, 1);
    },
    appearance: 'clear',
    appearanceLabel: '无色透明溶液',
    saturatedAppearance: 'saturated_crystals',
    saturatedLabel: '已饱和 · 杯底有白色盐粒析出',
    color: '#ffffff',
    solutionTint: 'rgba(186, 230, 253, 0.25)',
    desc: '可溶于水，常温下 100 mL 水最多约溶解 36 g',
  },
  sugar: {
    id: 'sugar',
    name: '方糖',
    emoji: '🧊',
    soluble: true,
    defaultGrams: 10,
    baseRate: 0.45, // 整块方糖冷水静置较慢，加热/搅拌/碾碎提速极明显
    maxGrams: (tempC = 20) => {
      const t = clamp(tempC, MIN_TEMP_C, MAX_TEMP_C);
      // 蔗糖溶解度极高且随温度升高急剧增大：20°C 约 204 g/100mL，80°C 约 384 g/100mL
      return roundTo(160 + 2.0 * t + 0.01 * t * t, 1);
    },
    appearance: 'clear_sweet',
    appearanceLabel: '无色澄清糖水',
    saturatedAppearance: 'saturated_crystals',
    saturatedLabel: '已饱和 · 杯底残留白糖晶体',
    color: '#fefce8',
    solutionTint: 'rgba(254, 249, 195, 0.22)',
    desc: '可溶于水，溶解度高且非常受温度影响，碾碎搅拌更快溶',
  },
  kmno4: {
    id: 'kmno4',
    name: '高锰酸钾',
    emoji: '🟣',
    soluble: true,
    defaultGrams: 2,
    baseRate: 0.55,
    maxGrams: (tempC = 20) => {
      const t = clamp(tempC, MIN_TEMP_C, MAX_TEMP_C);
      // 高锰酸钾 20°C 约 7.6 g/100mL，升温明显增大
      return roundTo(4.0 + 0.12 * t + 0.003 * t * t, 1);
    },
    appearance: 'violet_ribbons',
    appearanceLabel: '紫红色均匀溶液（丝带扩散）',
    saturatedAppearance: 'violet_saturated_crystals',
    saturatedLabel: '深紫饱和液 · 杯底留有紫黑晶体',
    color: '#6b21a8',
    solutionTint: 'rgba(147, 51, 234, 0.56)',
    desc: '可溶于水，入水会散出迷人的紫红色丝带羽流并均匀染色',
  },
  bakingSoda: {
    id: 'bakingSoda',
    name: '小苏打',
    emoji: '🥄',
    soluble: true,
    defaultGrams: 6,
    baseRate: 0.52,
    maxGrams: (tempC = 20) => {
      const t = clamp(tempC, MIN_TEMP_C, MAX_TEMP_C);
      // 碳酸氢钠溶解度较低：20°C 约 10.0 g/100mL，很容易观察到饱和析出！
      return roundTo(8.0 + 0.1 * t, 1);
    },
    appearance: 'clear_soda',
    appearanceLabel: '无色透明溶液',
    saturatedAppearance: 'saturated_crystals',
    saturatedLabel: '已饱和 · 杯底沉积白色小苏打晶体',
    color: '#f8fafc',
    solutionTint: 'rgba(226, 232, 240, 0.24)',
    desc: '可溶于水，但常温溶解能力比食盐弱很多，约 10 g 即达饱和',
  },
  sand: {
    id: 'sand',
    name: '细沙',
    emoji: '🏖️',
    soluble: false,
    defaultGrams: 10,
    baseRate: 0,
    maxGrams: () => 0,
    appearance: 'sink_sediment',
    appearanceLabel: '不溶解 · 沉在杯底',
    saturatedAppearance: 'sink_sediment',
    saturatedLabel: '不溶解 · 沉在杯底',
    color: '#d97706',
    solutionTint: 'rgba(186, 230, 253, 0.22)',
    desc: '不溶于水，密度比水大，静置后很快沉到烧杯底部',
  },
  flour: {
    id: 'flour',
    name: '面粉',
    emoji: '🌾',
    soluble: false,
    defaultGrams: 10,
    baseRate: 0,
    maxGrams: () => 0,
    appearance: 'cloudy_suspension',
    appearanceLabel: '不溶解 · 乳白浑浊悬浊液',
    saturatedAppearance: 'cloudy_suspension',
    saturatedLabel: '不溶解 · 乳白浑浊悬浊液',
    color: '#fef3c7',
    solutionTint: 'rgba(248, 250, 252, 0.78)',
    desc: '不溶于水，搅拌后变成白色浑浊悬浊液，静置久了会沉淀',
  },
  oil: {
    id: 'oil',
    name: '食用油',
    emoji: '🌻',
    soluble: false,
    defaultGrams: 10,
    baseRate: 0,
    maxGrams: () => 0,
    appearance: 'float_layer',
    appearanceLabel: '不溶解 · 浮在水面分层',
    saturatedAppearance: 'float_layer',
    saturatedLabel: '不溶解 · 浮在水面分层',
    color: '#f59e0b',
    solutionTint: 'rgba(253, 224, 71, 0.16)',
    desc: '不溶于水且密度小于水，会聚在一起浮在水面上形成油层',
  },
  kno3: {
    id: 'kno3',
    name: '硝酸钾',
    emoji: '💎',
    soluble: true,
    defaultGrams: 30,
    baseRate: 0.65,
    maxGrams: (tempC = 20) => {
      const t = clamp(tempC, 0, MAX_TEMP_C);
      // 硝酸钾溶解度随温度剧烈陡升：20°C 约 31.6 g/100mL，80°C 约 171.4 g/100mL，冷却结晶效果极显著
      return roundTo(13.3 + 0.56 * t + 0.0177 * t * t, 1);
    },
    appearance: 'clear_kno3',
    appearanceLabel: '无色透明溶液（升温溶解度骤增）',
    saturatedAppearance: 'saturated_crystals',
    saturatedLabel: '过饱和析晶 · 杯底长出闪亮针状晶体',
    color: '#e0f2fe',
    solutionTint: 'rgba(186, 230, 253, 0.28)',
    desc: '溶解度随温度剧烈变化，热水能溶解大量晶体，降温即迅速析出针状晶体',
  },
};

/**
 * 计算物质在指定水温、搅拌、碾碎及投放质量条件下的溶解速率与饱和状态。
 * @param {{
 *   substanceId: string,
 *   tempC?: number,
 *   stirring?: boolean,
 *   crushed?: boolean,
 *   addedGrams?: number,
 *   spoons?: number,
 *   waterMl?: number,
 * }} params
 * @returns {{
 *   substanceId: string,
 *   soluble: boolean,
 *   ratePerSec: number,
 *   dissolveSeconds: number,
 *   saturated: boolean,
 *   hasBottomCrystals: boolean,
 *   remainingUndissolvedG: number,
 *   dissolvedG: number,
 *   addedGrams: number,
 *   maxSolubleG: number,
 *   saturationPct: number,
 *   appearance: string,
 *   appearanceLabel: string,
 *   tempC: number,
 *   stirring: boolean,
 *   crushed: boolean,
 * }}
 */
export function computeDissolveRate({
  substanceId = 'salt',
  tempC = 20,
  stirring = false,
  crushed = false,
  addedGrams,
  spoons,
  waterMl = DEFAULT_WATER_ML,
} = {}) {
  const sub = SUBSTANCES[substanceId] || SUBSTANCES.salt;
  const clampedTemp = roundTo(clamp(tempC, MIN_TEMP_C, MAX_TEMP_C), 1);
  const volMl = clamp(waterMl, 20, 500);
  const isStirring = Boolean(stirring);
  const isCrushed = Boolean(crushed);

  let grams;
  if (addedGrams !== undefined && addedGrams !== null && Number.isFinite(Number(addedGrams))) {
    grams = Math.max(0, Number(addedGrams));
  } else if (spoons !== undefined && spoons !== null && Number.isFinite(Number(spoons))) {
    grams = Math.max(0, Number(spoons)) * GRAMS_PER_SPOON;
  } else {
    grams = sub.defaultGrams;
  }
  grams = roundTo(grams, 2);

  if (!sub.soluble) {
    return {
      substanceId: sub.id,
      soluble: false,
      ratePerSec: 0,
      dissolveSeconds: Infinity,
      saturated: false,
      hasBottomCrystals: grams > 0 && sub.id === 'sand',
      remainingUndissolvedG: grams,
      dissolvedG: 0,
      addedGrams: grams,
      maxSolubleG: 0,
      saturationPct: 0,
      appearance: grams > 0 ? sub.appearance : 'pure_water',
      appearanceLabel: grams > 0 ? sub.appearanceLabel : '纯净清水',
      tempC: clampedTemp,
      stirring: isStirring,
      crushed: isCrushed,
    };
  }

  // 温度越高分子热运动越剧烈，严格单调递增
  const tempFactor = 0.45 + 0.028 * clampedTemp + 0.00025 * clampedTemp * clampedTemp;
  // 搅拌加快扩散，严格提速
  const stirFactor = isStirring ? 2.2 : 1.0;
  // 碾碎增大固体与水的接触表面积，严格提速
  const crushFactor = isCrushed ? 1.85 : 1.0;

  const ratePerSec = roundTo(sub.baseRate * tempFactor * stirFactor * crushFactor, 3);
  const maxSolubleG = roundTo(sub.maxGrams(clampedTemp) * (volMl / 100), 2);
  const dissolvedG = roundTo(Math.min(grams, maxSolubleG), 2);
  const remainingUndissolvedG = roundTo(Math.max(0, grams - maxSolubleG), 2);
  const saturated = grams > 0 && grams >= maxSolubleG;
  const hasBottomCrystals = remainingUndissolvedG > 0;
  const dissolveSeconds = dissolvedG > 0 ? roundTo(dissolvedG / ratePerSec, 2) : 0;
  const saturationPct = maxSolubleG > 0 ? roundTo(Math.min(100, (dissolvedG / maxSolubleG) * 100), 1) : 0;

  let appearance = 'pure_water';
  let appearanceLabel = '纯净清水';
  if (grams > 0) {
    appearance = hasBottomCrystals ? sub.saturatedAppearance : sub.appearance;
    appearanceLabel = hasBottomCrystals ? sub.saturatedLabel : sub.appearanceLabel;
  }

  return {
    substanceId: sub.id,
    soluble: true,
    ratePerSec,
    dissolveSeconds,
    saturated,
    hasBottomCrystals,
    remainingUndissolvedG,
    dissolvedG,
    addedGrams: grams,
    maxSolubleG,
    saturationPct,
    appearance,
    appearanceLabel,
    tempC: clampedTemp,
    stirring: isStirring,
    crushed: isCrushed,
  };
}

// ================= 2. 混合物分步分离状态机 =================

export const SEPARATION_TOOLS = {
  magnet: {
    id: 'magnet',
    name: '磁铁吸附',
    shortName: '磁铁',
    emoji: '🧲',
    desc: '利用磁铁吸引铁的性质，趁干燥吸出铁屑',
  },
  addWater: {
    id: 'addWater',
    name: '加水溶解',
    shortName: '加水溶盐',
    emoji: '💧',
    desc: '加入清水溶解食盐，而细沙仍保持固体状态',
  },
  filter: {
    id: 'filter',
    name: '漏斗过滤',
    shortName: '过滤',
    emoji: '⏳',
    desc: '用滤纸漏斗把不溶于水的细沙截留下来，盐水顺利穿过',
  },
  evaporate: {
    id: 'evaporate',
    name: '蒸发结晶',
    shortName: '酒精灯蒸发',
    emoji: '🔥',
    desc: '用酒精灯加热蒸发皿，蒸走水分留下雪白食盐晶体',
  },
};

export function createMixtureState({
  iron = false,
  sand = false,
  salt = false,
  water = false,
  recovered = null,
  steps = [],
} = {}) {
  return {
    iron: Boolean(iron),
    sand: Boolean(sand),
    salt: Boolean(salt),
    water: Boolean(water),
    saltDissolved: Boolean(salt) && Boolean(water),
    recovered: {
      iron: Boolean(recovered?.iron),
      sand: Boolean(recovered?.sand),
      salt: Boolean(recovered?.salt),
    },
    steps: Array.isArray(steps) ? [...steps] : [],
  };
}

/**
 * 对混合物状态执行一步分离工具操作，严格检验科学先后顺序并解释失败原因。
 * @param {{ iron?: boolean, sand?: boolean, salt?: boolean, water?: boolean, recovered?: object, steps?: string[] }} mixtureState
 * @param {'magnet'|'addWater'|'filter'|'evaporate'} toolId
 * @returns {{ ok: boolean, reason: string, message: string, state: object, toolId: string }}
 */
export function applySeparationStep(mixtureState, toolId) {
  const cur = createMixtureState(mixtureState || {});

  if (!SEPARATION_TOOLS[toolId]) {
    return {
      ok: false,
      reason: 'unknownTool',
      message: '未识别的分离工具，请从实验台选择正确的仪器！',
      state: cur,
      toolId,
    };
  }

  if (toolId === 'magnet') {
    if (!cur.iron) {
      return {
        ok: false,
        reason: 'noIron',
        message: '混合物里已经没有铁屑啦，不需要再用磁铁吸附！',
        state: cur,
        toolId,
      };
    }
    if (cur.water) {
      return {
        ok: false,
        reason: 'wetMagnet',
        message: '混合物已经加水变湿了！湿铁屑会黏住细沙和盐水没法吸干净，应该趁干燥时先用磁铁吸出铁屑哦！',
        state: cur,
        toolId,
      };
    }
    const next = createMixtureState({
      ...cur,
      iron: false,
      recovered: { ...cur.recovered, iron: true },
      steps: [...cur.steps, 'magnet'],
    });
    return {
      ok: true,
      reason: 'magnetSuccess',
      message: '磁吸成功！磁铁把干燥混合物里的铁屑干干净净地全部吸进标本瓶啦！',
      state: next,
      toolId,
    };
  }

  if (toolId === 'addWater') {
    if (cur.water) {
      return {
        ok: false,
        reason: 'alreadyHasWater',
        message: '烧杯里已经加过清水啦，食盐已经溶解在水中！',
        state: cur,
        toolId,
      };
    }
    if (cur.iron) {
      return {
        ok: false,
        reason: 'ironBeforeWater',
        message: '先别急着加水！混合物里还混着铁屑呢，加水后湿铁屑会黏住细沙还容易生锈，请先趁干燥用磁铁把铁屑吸走！',
        state: cur,
        toolId,
      };
    }
    if (!cur.salt && !cur.sand) {
      return {
        ok: false,
        reason: 'nothingToDissolve',
        message: '容器里已经没有需要加水溶解的混合物啦！',
        state: cur,
        toolId,
      };
    }
    if (!cur.salt && cur.sand) {
      return {
        ok: false,
        reason: 'onlySand',
        message: '容器里只剩下不溶于水的细沙了，不需要再加水溶解！',
        state: cur,
        toolId,
      };
    }
    const next = createMixtureState({
      ...cur,
      water: true,
      recovered: { ...cur.recovered },
      steps: [...cur.steps, 'addWater'],
    });
    return {
      ok: true,
      reason: 'addWaterSuccess',
      message: cur.sand
        ? '加水溶解成功！食盐化进清水里变成了透明盐水，细沙不溶解依然沉在杯底！'
        : '加水溶解成功！食盐完全溶解变成了透明盐水！',
      state: next,
      toolId,
    };
  }

  if (toolId === 'filter') {
    if (!cur.water) {
      return {
        ok: false,
        reason: 'cannotFilterDry',
        message: '干巴巴的细沙和食盐不能直接过滤！它们都会卡在滤纸上分不开，必须先加水溶解食盐，再过滤分离细沙！',
        state: cur,
        toolId,
      };
    }
    if (cur.iron) {
      return {
        ok: false,
        reason: 'ironInFilter',
        message: '混合物里还有铁屑呢，应该先趁干燥用磁铁把铁屑分离出去！',
        state: cur,
        toolId,
      };
    }
    if (!cur.sand) {
      return {
        ok: false,
        reason: 'noInsolubleToFilter',
        message: '滤纸只能拦住不溶解的固体颗粒！已经溶解在水里的食盐微粒太小，会跟着水一起穿过滤纸，过滤分不出食盐哦！',
        state: cur,
        toolId,
      };
    }
    const next = createMixtureState({
      ...cur,
      sand: false,
      recovered: { ...cur.recovered, sand: true },
      steps: [...cur.steps, 'filter'],
    });
    return {
      ok: true,
      reason: 'filterSuccess',
      message: '漏斗过滤成功！滤纸稳稳拦下了不溶解的细沙，清澈的食盐水滴进了下方烧杯！',
      state: next,
      toolId,
    };
  }

  // toolId === 'evaporate'
  if (!cur.water) {
    return {
      ok: false,
      reason: 'noWaterToEvaporate',
      message: '容器里现在没有水分可以蒸发！请先把食盐溶解成盐水并过滤杂质后再加热蒸发！',
      state: cur,
      toolId,
    };
  }
  if (cur.iron || cur.sand) {
    const dirtyNames = [cur.iron ? '铁屑' : '', cur.sand ? '细沙' : ''].filter(Boolean).join('和');
    return {
      ok: false,
      reason: 'impuritiesBeforeEvaporate',
      message: `水里还混着${dirtyNames}呢！如果现在直接加热蒸发，蒸干后${dirtyNames}又会和食盐混在一起，请先把不溶杂质过滤干净再蒸发！`,
      state: cur,
      toolId,
    };
  }
  if (!cur.salt) {
    return {
      ok: false,
      reason: 'noSaltToRecover',
      message: '烧杯里只是纯水没有溶解食盐，蒸干后不会析出食盐晶体哦！',
      state: cur,
      toolId,
    };
  }

  const next = createMixtureState({
    ...cur,
    water: false,
    salt: false,
    recovered: { ...cur.recovered, salt: true },
    steps: [...cur.steps, 'evaporate'],
  });
  return {
    ok: true,
    reason: 'evaporateSuccess',
    message: '蒸发结晶大成功！水分受热变成水蒸气散去，蒸发皿中析出了雪白晶莹的食盐晶体！',
    state: next,
    toolId,
  };
}

// ================= 3. 多层净水过滤器模型 =================

export const PURIFIER_MATERIALS = {
  pebbles: {
    id: 'pebbles',
    name: '小鹅卵石',
    shortName: '鹅卵石',
    emoji: '🪨',
    orderRank: 1,
    points: 16,
    mudWeight: 22,
    color: '#94a3b8',
    accent: '#64748b',
    role: '粗过滤：拦截树叶、大泥块等粗大杂质',
  },
  coarseSand: {
    id: 'coarseSand',
    name: '粗砂',
    shortName: '粗砂',
    emoji: '🟤',
    orderRank: 2,
    points: 18,
    mudWeight: 25,
    color: '#d97706',
    accent: '#b45309',
    role: '中级过滤：挡住中等沙粒，保护下层细砂不堵塞',
  },
  fineSand: {
    id: 'fineSand',
    name: '细砂',
    shortName: '细砂',
    emoji: '🟨',
    orderRank: 3,
    points: 22,
    mudWeight: 30,
    color: '#f59e0b',
    accent: '#d97706',
    role: '精细过滤：拦下微小泥土颗粒，让浑水变清澈',
  },
  charcoal: {
    id: 'charcoal',
    name: '活性炭',
    shortName: '活性炭',
    emoji: '⬛',
    orderRank: 4,
    points: 24,
    mudWeight: 0,
    color: '#1e293b',
    accent: '#0f172a',
    role: '吸附净化：内部布满微孔，专门吸附色素与异味',
  },
  cotton: {
    id: 'cotton',
    name: '脱脂棉',
    shortName: '脱脂棉',
    emoji: '☁️',
    orderRank: 5,
    points: 20,
    mudWeight: 23,
    color: '#f8fafc',
    accent: '#cbd5e1',
    role: '最终防线：垫在最底端托住滤材，拦住微粒与炭粉',
  },
};

export const IDEAL_PURIFIER_ORDER = ['pebbles', 'coarseSand', 'fineSand', 'charcoal', 'cotton'];

/**
 * 评估多层净水瓶（从上到下排列的滤材列表）的净水清澈度与去味能力。
 * @param {string[]} layersTopToBottom
 * @returns {{
 *   clarityPct: number,
 *   mudRemovedPct: number,
 *   odorRemoved: boolean,
 *   colorRemoved: boolean,
 *   coarseToFine: boolean,
 *   clogged: boolean,
 *   charcoalLeak: boolean,
 *   layers: string[],
 *   grade: 'crystal'|'clear'|'cloudy'|'dirty',
 *   diagnosis: string,
 * }}
 */
export function evaluatePurifierLayers(layersTopToBottom = []) {
  const rawList = Array.isArray(layersTopToBottom) ? layersTopToBottom : [];
  const layers = rawList.filter((id) => Boolean(PURIFIER_MATERIALS[id]));

  if (layers.length === 0) {
    return {
      clarityPct: 0,
      mudRemovedPct: 0,
      odorRemoved: false,
      colorRemoved: false,
      coarseToFine: false,
      clogged: false,
      charcoalLeak: false,
      layers: [],
      grade: 'dirty',
      diagnosis: '净水瓶里还没有装任何滤材，污水会原封不动地流进杯子！',
    };
  }

  // 去重统计各类滤材覆盖度
  const uniqueIds = Array.from(new Set(layers));
  let baseClarity = 0;
  let baseMud = 0;
  for (const id of uniqueIds) {
    baseClarity += PURIFIER_MATERIALS[id].points;
    baseMud += PURIFIER_MATERIALS[id].mudWeight;
  }

  // 检查从粗到细的物理机械顺序：pebbles(1) < coarseSand(2) < fineSand(3) < cotton(5)
  const mechOrder = layers.filter((id) => id !== 'charcoal');
  let mechInversions = 0;
  let mechPairs = 0;
  for (let i = 0; i < mechOrder.length; i++) {
    for (let j = i + 1; j < mechOrder.length; j++) {
      const ra = PURIFIER_MATERIALS[mechOrder[i]].orderRank;
      const rb = PURIFIER_MATERIALS[mechOrder[j]].orderRank;
      if (ra !== rb) {
        mechPairs++;
        if (ra > rb) mechInversions++;
      }
    }
  }

  // 检查全部滤材（含活性炭）的成对倒置
  let totalInversions = 0;
  let totalPairs = 0;
  for (let i = 0; i < layers.length; i++) {
    for (let j = i + 1; j < layers.length; j++) {
      const ra = PURIFIER_MATERIALS[layers[i]].orderRank;
      const rb = PURIFIER_MATERIALS[layers[j]].orderRank;
      if (ra !== rb) {
        totalPairs++;
        if (ra > rb) totalInversions++;
      }
    }
  }

  const hasPebbles = layers.includes('pebbles');
  const hasCoarse = layers.includes('coarseSand');
  const hasFine = layers.includes('fineSand');
  const hasCharcoal = layers.includes('charcoal');
  const hasCotton = layers.includes('cotton');

  const cottonIdx = layers.indexOf('cotton');
  const charcoalIdx = layers.indexOf('charcoal');
  const pebblesIdx = layers.indexOf('pebbles');
  const fineIdx = layers.indexOf('fineSand');

  // 细密层放在粗层上面会导致上层迅速被泥块堵塞
  const clogged = mechInversions > 0
    || (layers[0] === 'cotton' && layers.length >= 2)
    || (hasFine && hasPebbles && fineIdx < pebblesIdx);

  // 活性炭放在脱脂棉下面，或者底下没有脱脂棉兜底，会漏出细黑炭粉
  const charcoalLeak = hasCharcoal && (!hasCotton || charcoalIdx > cottonIdx);

  // 活性炭在最顶层且缺乏上层预过滤时，微孔很快被泥糊死
  const charcoalMuddyTop = hasCharcoal && charcoalIdx === 0;

  // 允许的合理粗到细：机械层 0 倒置，且若有脱脂棉则应在最底层，若有活性炭不能在最顶层或脱脂棉下面
  const cottonAtBottom = !hasCotton || cottonIdx === layers.length - 1;
  const coarseToFine = mechInversions === 0 && cottonAtBottom && !charcoalMuddyTop && !charcoalLeak;

  // 计算最终清澈度与去泥度
  let clarity = baseClarity;
  let mudRemoved = baseMud;

  if (mechPairs > 0 && mechInversions > 0) {
    // 顺序颠倒越多，堵塞与漏沙惩罚越重
    const invRatio = mechInversions / mechPairs;
    const penaltyFactor = 1 - 0.58 * invRatio;
    clarity *= penaltyFactor;
    mudRemoved *= penaltyFactor;
  }

  if (charcoalMuddyTop) {
    clarity -= 14;
  }
  if (charcoalLeak) {
    clarity -= 14;
  }
  // 稍微偏离经典序（例如活性炭放在细砂前面但仍在粗砂和脱脂棉之间）扣 4 分仍达 96% 高清
  if (coarseToFine && totalInversions > 0) {
    clarity -= 4;
  }
  // 若仅装了脱脂棉没有上层阻拦粗泥，易堵塞且泥沙清除有限
  if (uniqueIds.length === 1 && hasCotton) {
    clarity = Math.min(clarity, 24);
  }
  // 若底部既没有脱脂棉也没有细砂，小泥沙容易直接漏出
  if (!hasCotton && !hasFine && layers.length > 0) {
    clarity *= 0.78;
    mudRemoved *= 0.78;
  }

  const clarityPct = Math.max(0, Math.min(100, Math.round(clarity)));
  const mudRemovedPct = Math.max(0, Math.min(100, Math.round(mudRemoved)));

  // 只有加入活性炭，且未被倒序泥块糊死或放最顶层时，才能有效吸附去除异味和色素
  const odorRemoved = hasCharcoal && !clogged && !charcoalMuddyTop && !charcoalLeak && layers.length >= 2;
  const colorRemoved = odorRemoved;

  let grade = 'dirty';
  if (clarityPct >= 95 && odorRemoved) grade = 'crystal';
  else if (clarityPct >= 70) grade = 'clear';
  else if (clarityPct >= 40) grade = 'cloudy';

  let diagnosis = '';
  if (clogged) {
    diagnosis = '滤材粗细顺序放反啦！细密滤材放在上面会被大块泥沙很快堵死，而下层的粗石子缝隙太大拦不住细泥！';
  } else if (charcoalMuddyTop) {
    diagnosis = '活性炭放在最顶层会被浑浊泥浆糊住微孔！先用鹅卵石和砂层拦住泥沙，再让活性炭吸附颜色和异味效果更好！';
  } else if (charcoalLeak) {
    diagnosis = '活性炭底下需要垫一层脱脂棉兜底，否则细小的黑炭粉会跟着水流进杯子里哦！';
  } else if (clarityPct === 100 && odorRemoved) {
    diagnosis = '完美五层净水塔！泥沙、色素与异味全部清除，流出晶莹清澈的净水（户外需煮沸杀菌后方可饮用）！';
  } else if (coarseToFine && mudRemovedPct >= 100 && !hasCharcoal) {
    diagnosis = '从粗到细的物理滤层很成功，泥沙已被彻底拦住！若想去除水里的色素和异味，还需要加入活性炭哦！';
  } else if (!hasCotton) {
    diagnosis = '瓶口最底部建议垫上脱脂棉，既能托住上面的砂石，又能拦住最后残留的细小微粒！';
  } else if (uniqueIds.length < 4) {
    diagnosis = '滤层还不够完整，试着从上到下搭配更齐全的粗中细滤材，逐级拦截不同大小的杂质吧！';
  } else {
    diagnosis = '净水效果不错！对照“从粗到细 + 活性炭吸附 + 脱脂棉兜底”的经典顺序还能更完美哦！';
  }

  return {
    clarityPct,
    mudRemovedPct,
    odorRemoved,
    colorRemoved,
    coarseToFine,
    clogged,
    charcoalLeak,
    layers,
    grade,
    diagnosis,
  };
}

// ================= 4. 实验状态快照与关卡判定 =================

export function computeLabSnapshot(labState) {
  const mode = labState?.mode || 'dissolve';
  const dissolve = computeDissolveRate({
    substanceId: labState?.substanceId || 'salt',
    tempC: labState?.tempC ?? 20,
    stirring: Boolean(labState?.stirring),
    crushed: Boolean(labState?.crushed),
    spoons: labState?.spoons !== undefined ? labState.spoons : undefined,
    addedGrams: labState?.addedGrams !== undefined ? labState.addedGrams : undefined,
    waterMl: labState?.waterMl ?? DEFAULT_WATER_ML,
  });
  const mixture = createMixtureState(labState?.mixture || {});
  const purifier = evaluatePurifierLayers(labState?.purifierLayers || []);

  return {
    mode,
    dissolve,
    mixture,
    purifier,
  };
}

/**
 * 检验实验状态是否达成关卡科学目标（严禁参数剧透）。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验台还在准备中，请稍候再试。', details: {} };
  }

  const goal = level.goal;
  const snapshot = computeLabSnapshot(labState);
  const testedSubs = Array.from(new Set(Array.isArray(labState.testedSubstances) ? labState.testedSubstances : []));
  const maxSpoonsBySub = labState.maxSpoonsBySubstance && typeof labState.maxSpoonsBySubstance === 'object'
    ? { ...labState.maxSpoonsBySubstance }
    : {};
  if (labState.substanceId && Number(labState.spoons) > 0) {
    const cur = Number(maxSpoonsBySub[labState.substanceId]) || 0;
    maxSpoonsBySub[labState.substanceId] = Math.max(cur, Number(labState.spoons));
  }

  const details = {
    ...snapshot,
    testedSubstances: testedSubs,
    maxSpoonsBySubstance: maxSpoonsBySub,
    selectedChoice: labState.selectedChoice || '',
  };

  // --- 篇章一：溶解探究判定 ---
  if (goal.type === 'dissolve') {
    if (goal.requiredSubstance && labState.substanceId !== goal.requiredSubstance) {
      return {
        passed: false,
        reason: 'wrongSubstance',
        feedback: `请先切换到 ${SUBSTANCES[goal.requiredSubstance]?.name || goal.requiredSubstance} 进行实验观察！`,
        details,
      };
    }

    if (goal.minTestedCount && testedSubs.length < goal.minTestedCount) {
      return {
        passed: false,
        reason: 'minTestedCount',
        feedback: `请至少把 ${goal.minTestedCount} 种不同物质投入烧杯里亲自观察现象后再验证哦！`,
        details,
      };
    }

    if (goal.requireSolubleAndInsoluble) {
      const hasSoluble = testedSubs.some((id) => SUBSTANCES[id]?.soluble === true);
      const hasInsoluble = testedSubs.some((id) => SUBSTANCES[id]?.soluble === false);
      if (!hasSoluble || !hasInsoluble) {
        return {
          passed: false,
          reason: 'needBothTypes',
          feedback: '记得既要试试会溶解的物质，也要试试不会溶解的物质做对比观察哦！',
          details,
        };
      }
    }

    if (goal.minSpoonsTested) {
      for (const [subId, minSpoons] of Object.entries(goal.minSpoonsTested)) {
        const tested = Number(maxSpoonsBySub[subId]) || 0;
        if (tested < minSpoons) {
          const name = SUBSTANCES[subId]?.name || subId;
          return {
            passed: false,
            reason: 'insufficientComparison',
            feedback: `再多往杯里加几勺${name}观察杯底变化，把两种物质都充分对比实验后再下结论吧！`,
            details,
          };
        }
      }
    }

    if (goal.requireStirring && !snapshot.dissolve.stirring) {
      return {
        passed: false,
        reason: 'needStirring',
        feedback: '烧杯里的液体还在静静放着呢！试试用玻璃棒搅拌，看看溶解速度快了多少！',
        details,
      };
    }

    if (goal.requireCrushed && !snapshot.dissolve.crushed) {
      return {
        passed: false,
        reason: 'needCrushed',
        feedback: '方糖还是整块大块头哦！试试用研钵把它碾成细粉，增大与水的接触面积！',
        details,
      };
    }

    if (goal.minTempC !== undefined && snapshot.dissolve.tempC < goal.minTempC) {
      return {
        passed: false,
        reason: 'tempTooLow',
        feedback: '现在水温还偏凉，水分子跑得不够快！试试升高水温看看方糖化得有多快！',
        details,
      };
    }

    if (goal.maxDissolveSeconds !== undefined && snapshot.dissolve.dissolveSeconds > goal.maxDissolveSeconds) {
      return {
        passed: false,
        reason: 'tooSlow',
        feedback: `当前预计溶完还要 ${snapshot.dissolve.dissolveSeconds} 秒，还没达到极速溶解哦！把加快溶解的方法组合起来试试！`,
        details,
      };
    }

    if (goal.requireSaturated && !snapshot.dissolve.saturated) {
      return {
        passed: false,
        reason: 'notSaturated',
        feedback: '现在烧杯里的食盐全都溶化啦，溶液还没有饱和！继续往杯里一勺勺加盐，看看杯底什么时候出现不再溶解的晶体！',
        details,
      };
    }

    if (goal.requireBottomCrystals && !snapshot.dissolve.hasBottomCrystals) {
      return {
        passed: false,
        reason: 'noBottomCrystals',
        feedback: '已经快达到饱和临界点啦！再多加一勺食盐，亲眼看看杯底析出不再溶解的白色晶体吧！',
        details,
      };
    }
  }

  // --- 篇章二：混合物分离判定 ---
  if (goal.type === 'separate') {
    const mix = snapshot.mixture;
    if (goal.requireRecoveredIron && !mix.recovered.iron) {
      return {
        passed: false,
        reason: 'ironNotRecovered',
        feedback: '铁屑还没有成功分离进标本瓶哦！想想哪种工具能趁干燥把铁屑吸出来！',
        details,
      };
    }
    if (goal.requireRecoveredSand && !mix.recovered.sand) {
      return {
        passed: false,
        reason: 'sandNotRecovered',
        feedback: '细沙还没有被滤纸成功分离出来哦！记得先让食盐溶解，再用漏斗过滤截留细沙！',
        details,
      };
    }
    if (goal.requireSaltInWater && !(mix.salt && mix.water && !mix.sand && !mix.iron)) {
      return {
        passed: false,
        reason: 'saltWaterNotReady',
        feedback: '下方烧杯里还没有得到纯净澄清的食盐水哦！检查一下细沙是否已经过滤干净！',
        details,
      };
    }
    if (goal.requireRecoveredSalt && !mix.recovered.salt) {
      return {
        passed: false,
        reason: 'saltNotRecovered',
        feedback: '雪白的食盐晶体还没有从水里析出来哦！想想怎样把盐水里的水分赶走留下食盐！',
        details,
      };
    }
    if (goal.requireAllClean && (mix.iron || mix.sand || mix.salt || mix.water)) {
      return {
        passed: false,
        reason: 'mixtureNotFinished',
        feedback: '分离步骤还没有全部完成哦！把剩下的成分继续分离进标本瓶吧！',
        details,
      };
    }
  }

  // --- 篇章三：多层净水判定 ---
  if (goal.type === 'purifier') {
    const p = snapshot.purifier;
    if (goal.minLayers && p.layers.length < goal.minLayers) {
      return {
        passed: false,
        reason: 'tooFewLayers',
        feedback: '净水瓶里的滤材层数太少啦！多放几种滤材试试看净水效果有什么变化！',
        details,
      };
    }
    if (goal.requireTestedPurify && !labState.testedPurify) {
      return {
        passed: false,
        reason: 'notTestedPurify',
        feedback: '滤材装好啦！别忘了点击“💧 倒入污水测试”，亲眼看看水流过每一层滤材后的净化效果哦！',
        details,
      };
    }
    if (goal.requireCoarseToFine && !p.coarseToFine) {
      return {
        passed: false,
        reason: 'badLayerOrder',
        feedback: p.diagnosis,
        details,
      };
    }
    if (goal.minMudRemovedPct !== undefined && p.mudRemovedPct < goal.minMudRemovedPct) {
      return {
        passed: false,
        reason: 'mudRemaining',
        feedback: `目前泥沙拦住了 ${p.mudRemovedPct}%，流出的水还有细小泥沙！把粗、中、细各层滤材配齐并从上到下排好吧！`,
        details,
      };
    }
    if (goal.requireOdorRemoved && !p.odorRemoved) {
      return {
        passed: false,
        reason: 'odorRemaining',
        feedback: p.layers.includes('charcoal')
          ? p.diagnosis
          : '泥沙变少了，可水里还是有色素和异味！试着加入能吸附色素和异味的神奇滤材，并放在合适的保护层次里！',
        details,
      };
    }
    if (goal.minClarityPct !== undefined && p.clarityPct < goal.minClarityPct) {
      return {
        passed: false,
        reason: 'lowClarity',
        feedback: `当前净水清澈度为 ${p.clarityPct}%，还可以更清澈！${p.diagnosis}`,
        details,
      };
    }
  }

  // --- 科学结论选择题检查 ---
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清楚啦！现在选出下面最准确的科学结论吧！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '动手实验做得很棒，但科学结论选偏了一点点哦！结合刚才看到的现象再想一想！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你真是一位细心又聪明的小小化学家！',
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

// ================= 5. Pro 进阶纯化学模型（溶解度曲线 / 降温析晶 / 水质检测 / 纸层析）=================

const SOLUTE_ALIASES = {
  salt: 'salt',
  nacl: 'salt',
  食盐: 'salt',
  sugar: 'sugar',
  sucrose: 'sugar',
  白糖: 'sugar',
  蔗糖: 'sugar',
  方糖: 'sugar',
  kno3: 'kno3',
  硝酸钾: 'kno3',
  bakingsoda: 'bakingSoda',
  nahco3: 'bakingSoda',
  小苏打: 'bakingSoda',
  kmno4: 'kmno4',
  高锰酸钾: 'kmno4',
  sand: 'sand',
  flour: 'flour',
  oil: 'oil',
};

function resolveSoluteId(soluteId) {
  if (!soluteId) return 'salt';
  const raw = String(soluteId).trim();
  if (SUBSTANCES[raw]) return raw;
  const lower = raw.toLowerCase();
  return SOLUTE_ALIASES[lower] || SOLUTE_ALIASES[raw] || 'salt';
}

/**
 * 计算指定溶质在温度 tempC (0–100°C) 下的溶解度 (g / 100 mL 水)。
 * - salt (NaCl): 平缓曲线（0°C 35.2 g → 100°C 39.2 g）
 * - sugar (蔗糖): 陡峭上升曲线（0°C 160.0 g → 100°C 460.0 g）
 * - kno3 (硝酸钾): 剧烈冷却结晶曲线（0°C 13.3 g → 20°C 31.6 g → 80°C 171.4 g → 100°C 246.3 g）
 */
export function computeSolubilityGramsPer100mL(soluteId = 'salt', tempC = 20) {
  const id = resolveSoluteId(soluteId);
  const t = clamp(tempC, 0, MAX_TEMP_C);
  if (id === 'salt') return roundTo(35.2 + 0.04 * t, 1);
  if (id === 'sugar') return roundTo(160 + 2.0 * t + 0.01 * t * t, 1);
  if (id === 'kno3') return roundTo(13.3 + 0.56 * t + 0.0177 * t * t, 1);
  if (id === 'bakingSoda') return roundTo(8.0 + 0.1 * t, 1);
  if (id === 'kmno4') return roundTo(4.0 + 0.12 * t + 0.003 * t * t, 1);
  return 0;
}

/**
 * 生成 0–100°C 溶解度曲线采样点，供 LiveChart 绘图使用。
 */
export function computeSolubilityCurvePoints(soluteId = 'salt', stepC = 5) {
  const step = Math.max(1, Math.min(25, Math.round(Number(stepC) || 5)));
  const pts = [];
  for (let t = 0; t <= 100; t += step) {
    pts.push({ x: t, y: computeSolubilityGramsPer100mL(soluteId, t) });
  }
  if (pts[pts.length - 1]?.x !== 100) {
    pts.push({ x: 100, y: computeSolubilityGramsPer100mL(soluteId, 100) });
  }
  return pts;
}

/**
 * 计算溶液从高温冷却至低温时的析晶质量（降温结晶模型）。
 * 支持对象参数或位置参数调用：
 *   computeCoolingCrystals({ soluteId, startTempC, endTempC, dissolvedGrams, waterMl })
 *   computeCoolingCrystals(soluteId, startTempC, endTempC, dissolvedGrams, waterMl)
 */
export function computeCoolingCrystals(
  soluteIdOrOpts = {},
  startTempCArg,
  endTempCArg,
  dissolvedGramsArg,
  waterMlArg,
) {
  const opts = typeof soluteIdOrOpts === 'object' && soluteIdOrOpts !== null
    ? soluteIdOrOpts
    : {
      soluteId: soluteIdOrOpts,
      startTempC: startTempCArg,
      endTempC: endTempCArg,
      dissolvedGrams: dissolvedGramsArg,
      waterMl: waterMlArg,
    };

  const id = resolveSoluteId(opts.soluteId || 'kno3');
  const startTempC = roundTo(clamp(opts.startTempC ?? 80, 0, MAX_TEMP_C), 1);
  const endTempC = roundTo(clamp(opts.endTempC ?? 20, 0, MAX_TEMP_C), 1);
  const waterMl = clamp(opts.waterMl ?? DEFAULT_WATER_ML, 20, 500);
  const scale = waterMl / 100;

  const maxAtStartG = roundTo(computeSolubilityGramsPer100mL(id, startTempC) * scale, 2);
  const maxAtEndG = roundTo(computeSolubilityGramsPer100mL(id, endTempC) * scale, 2);

  const hasCustomDissolved = opts.dissolvedGrams !== undefined
    && opts.dissolvedGrams !== null
    && Number.isFinite(Number(opts.dissolvedGrams));
  const initialDissolvedG = hasCustomDissolved
    ? roundTo(Math.min(Math.max(0, Number(opts.dissolvedGrams)), maxAtStartG), 2)
    : maxAtStartG;

  const precipitatedGrams = roundTo(Math.max(0, initialDissolvedG - maxAtEndG), 2);
  const remainingDissolvedG = roundTo(Math.min(initialDissolvedG, maxAtEndG), 2);
  const supersaturated = precipitatedGrams > 0;
  const crystalYieldPct = initialDissolvedG > 0
    ? roundTo((precipitatedGrams / initialDissolvedG) * 100, 1)
    : 0;

  return {
    soluteId: id,
    startTempC,
    endTempC,
    waterMl,
    maxAtStartG,
    maxAtEndG,
    initialDissolvedG,
    remainingDissolvedG,
    precipitatedGrams,
    supersaturated,
    crystalYieldPct,
  };
}

const IONIC_TDS_FACTOR = {
  salt: 1.0,
  kno3: 0.88,
  kmno4: 0.85,
  bakingSoda: 0.78,
  sugar: 0.035, // 蔗糖分子不电离，电导率 TDS 很低，主要体现为质量浓度 %
  sand: 0,
  flour: 0,
  oil: 0,
};

function classifyWaterRating(turbidityNtu, needsPurify = false) {
  if (turbidityNtu >= 60) return '浑浊';
  if (turbidityNtu >= 12 || needsPurify) return '待净化';
  return '清澈可测';
}

/**
 * 计算 TDS (ppm)、浊度 (NTU)、溶质质量浓度 (%) 与水质评级（浑浊 / 待净化 / 清澈可测）。
 * 适配溶解烧杯、混合物分离、多层净水瓶逐层采样与纸层析展开剂。
 */
export function computeWaterQualityMetrics(params = {}) {
  const mode = params.mode || 'dissolve';
  const zone = params.zone || 'liquid';

  if (zone === 'air') {
    return {
      inSample: false,
      zone,
      zoneLabel: '空气中',
      tdsPpm: 0,
      turbidityNtu: 0,
      concentrationPct: 0,
      rating: '清澈可测',
      accent: '#94a3b8',
      note: '将水质笔拖入液体、滤层或滤液杯中即可实时读数',
    };
  }

  if (mode === 'purifier') {
    const layers = Array.isArray(params.purifierLayers) ? params.purifierLayers : [];
    const waterType = params.purifierWaterType || 'coloredMud';
    const hasDye = waterType !== 'muddy';
    const rawTds = hasDye ? 460 : 260;
    const rawNtu = hasDye ? 310 : 240;

    if (zone === 'rawTop' || layers.length === 0) {
      return {
        inSample: true,
        zone: 'rawTop',
        zoneLabel: hasDye ? '顶层有色异味污水' : '顶层泥沙浑水',
        tdsPpm: rawTds,
        turbidityNtu: rawNtu,
        concentrationPct: roundTo(rawTds / 10000, 3),
        rating: '浑浊',
        accent: '#f97316',
        note: hasDye ? '含大量悬浮泥沙、色素与异味分子' : '含大量悬浮泥沙颗粒',
      };
    }

    const fullEval = evaluatePurifierLayers(layers);
    const isLayerSample = zone === 'layer' && Number.isInteger(params.stageIndex) && params.stageIndex >= 0;
    const sampleLayers = isLayerSample
      ? layers.slice(0, Math.min(layers.length, params.stageIndex + 1))
      : layers;
    const ev = isLayerSample ? evaluatePurifierLayers(sampleLayers) : fullEval;
    const matId = isLayerSample ? sampleLayers[sampleLayers.length - 1] : null;
    const mat = matId ? PURIFIER_MATERIALS[matId] : null;

    const mudFrac = ev.mudRemovedPct / 100;
    const clarFrac = ev.clarityPct / 100;
    const clogPenalty = (ev.clogged || fullEval.clogged) ? 0.52 : 1.0;
    const leakPenalty = (!isLayerSample && fullEval.charcoalLeak) ? 42 : (ev.charcoalLeak && matId === 'charcoal' ? 28 : 0);

    let turbidityNtu = rawNtu * (1 - 0.96 * mudFrac * clogPenalty) + leakPenalty;
    if (!isLayerSample && ev.clarityPct === 100 && (!hasDye || ev.odorRemoved)) {
      turbidityNtu = 1.8;
    } else if (!isLayerSample && !hasDye && ev.mudRemovedPct === 100 && ev.coarseToFine) {
      turbidityNtu = 2.6;
    } else if (isLayerSample) {
      turbidityNtu = Math.max(2.4, turbidityNtu);
    }
    turbidityNtu = roundTo(clamp(turbidityNtu, 0.8, 360), 1);

    const dyeDrop = ev.odorRemoved ? 0.56 : 0;
    const tdsPpm = Math.round(clamp(
      rawTds * (1 - 0.24 * clarFrac - dyeDrop) + (leakPenalty > 0 ? 48 : 0),
      65,
      580,
    ));
    const concentrationPct = roundTo(tdsPpm / 10000, 3);
    const needsPurify = (hasDye && !ev.odorRemoved) || ev.clogged || ev.charcoalLeak || (!isLayerSample && ev.clarityPct < 90);
    const rating = classifyWaterRating(turbidityNtu, needsPurify);
    const accent = rating === '清澈可测' ? '#22d3ee' : (rating === '待净化' ? '#fbbf24' : '#f87171');

    return {
      inSample: true,
      zone,
      zoneLabel: isLayerSample && mat
        ? `第${sampleLayers.length}层 · ${mat.name}后`
        : '净水出水杯',
      tdsPpm,
      turbidityNtu,
      concentrationPct,
      rating,
      accent,
      note: isLayerSample && mat
        ? mat.role
        : (rating === '清澈可测' ? '肉眼清澈、低浊度（饮用前仍需煮沸杀菌）' : ev.diagnosis),
    };
  }

  if (mode === 'separate') {
    const mix = createMixtureState(params.mixture || {});
    if (!mix.water) {
      return {
        inSample: true,
        zone,
        zoneLabel: '干燥固体区',
        tdsPpm: 0,
        turbidityNtu: 0,
        concentrationPct: 0,
        rating: '待净化',
        accent: '#fbbf24',
        note: '当前无液态水，请先加水溶解后再测溶液水质',
      };
    }
    const dissolvedSaltG = mix.salt ? 18 : 0;
    const tdsPpm = mix.salt ? 18200 : 18;
    const turbidityNtu = mix.sand ? (mix.iron ? 185.0 : 142.0) : (mix.iron ? 96.0 : 1.4);
    const concentrationPct = roundTo((dissolvedSaltG / (100 + dissolvedSaltG)) * 100, 1);
    const rating = classifyWaterRating(turbidityNtu, false);
    return {
      inSample: true,
      zone,
      zoneLabel: mix.sand ? '含沙混浊盐水' : (mix.salt ? '澄清食盐滤液' : '澄清纯水'),
      tdsPpm,
      turbidityNtu,
      concentrationPct,
      rating,
      accent: rating === '清澈可测' ? '#38bdf8' : '#f97316',
      note: mix.sand ? '存在不溶细沙，浊度极高需过滤' : (mix.salt ? '细沙已滤除，但高 TDS 显示水中仍溶有食盐' : '澄清低浊度'),
    };
  }

  if (mode === 'chromatography') {
    return {
      inSample: true,
      zone,
      zoneLabel: zone === 'strip' ? '层析滤纸湿润带' : '层析展开剂',
      tdsPpm: 14,
      turbidityNtu: 0.6,
      concentrationPct: 0,
      rating: '清澈可测',
      accent: '#22d3ee',
      note: '清澈展开剂借毛细现象带动不同色素分离',
    };
  }

  // 默认模式：dissolve（溶解烧杯）
  const id = resolveSoluteId(params.substanceId || 'salt');
  const sub = SUBSTANCES[id] || SUBSTANCES.salt;
  const volMl = clamp(params.waterMl ?? DEFAULT_WATER_ML, 20, 500);
  const addedG = Math.max(0, Number(params.addedGrams ?? 0));
  const dissolvedG = sub.soluble
    ? Math.max(0, Number(params.dissolvedG ?? Math.min(addedG, computeSolubilityGramsPer100mL(id, params.tempC ?? 20) * (volMl / 100))))
    : 0;
  const undissolvedG = Math.max(0, addedG - dissolvedG);

  if (addedG <= 0) {
    return {
      inSample: true,
      zone,
      zoneLabel: '纯净清水',
      tdsPpm: 12,
      turbidityNtu: 0.6,
      concentrationPct: 0,
      rating: '清澈可测',
      accent: '#22d3ee',
      note: '纯净清水 · 低 TDS 低浊度基准',
    };
  }

  const concentrationPct = dissolvedG > 0 ? roundTo((dissolvedG / (volMl + dissolvedG)) * 100, 1) : 0;
  const ionicFactor = IONIC_TDS_FACTOR[id] ?? 0.5;
  let tdsPpm = Math.round(12 + (dissolvedG / volMl) * 1000000 * ionicFactor);
  let turbidityNtu = 0.8;
  let zoneLabel = `${sub.name}溶液区`;
  let note = sub.soluble ? '溶质均匀分散形成透明真溶液' : sub.appearanceLabel;

  if (!sub.soluble) {
    if (id === 'flour') {
      tdsPpm = 24;
      turbidityNtu = roundTo(clamp(55 + addedG * 22, 55, 360), 1);
      zoneLabel = '面粉悬浊液';
      note = '不溶淀粉微粒悬在水中，浊度急剧升高';
    } else if (id === 'sand') {
      tdsPpm = 18;
      turbidityNtu = zone === 'sediment'
        ? roundTo(clamp(130 + addedG * 14, 130, 340), 1)
        : roundTo(clamp(14 + addedG * 0.9, 14, 42), 1);
      zoneLabel = zone === 'sediment' ? '杯底细沙沉淀层' : '细沙上方水层';
      note = zone === 'sediment' ? '杯底沉积大量不溶细沙颗粒' : '细沙沉底，水中仍有少量浮尘';
    } else if (id === 'oil') {
      tdsPpm = 15;
      turbidityNtu = zone === 'oilLayer' ? 68.0 : 8.5;
      zoneLabel = zone === 'oilLayer' ? '水面浮油层' : '油层下方水体';
      note = zone === 'oilLayer' ? '食用油不溶于水且密度较小，漂浮成油膜' : '下层水基本不含油，与上层明显分层';
    }
  } else {
    if (id === 'kmno4') {
      turbidityNtu = roundTo(1.5 + concentrationPct * 0.45, 1);
      note = '虽呈深紫红色，但颗粒极细均匀透明，浊度很低';
    } else {
      turbidityNtu = roundTo(0.8 + concentrationPct * 0.03, 1);
    }
    if (zone === 'sediment' && undissolvedG > 0) {
      turbidityNtu = roundTo(clamp(18 + undissolvedG * 1.4, 18, 95), 1);
      zoneLabel = '杯底过饱和析晶层';
      note = `过饱和析出 ${roundTo(undissolvedG, 1)} g 固体晶体`;
    } else if (id === 'sugar') {
      note = `蔗糖呈分子态溶解（浓度 ${concentrationPct}%），电离度极低故 TDS 偏低`;
    } else {
      note = `真溶液澄清透明（浓度 ${concentrationPct}%），高 TDS 来自溶解的离子`;
    }
  }

  const needsPurify = !sub.soluble && (id === 'oil' && zone === 'oilLayer' || id === 'sand');
  const rating = classifyWaterRating(turbidityNtu, needsPurify);
  const accent = rating === '清澈可测' ? '#22d3ee' : (rating === '待净化' ? '#fbbf24' : '#f87171');

  return {
    inSample: true,
    zone,
    zoneLabel,
    tdsPpm,
    turbidityNtu,
    concentrationPct,
    rating,
    accent,
    note,
  };
}

// ================= 6. 纸层析色素分离模型 (Paper Chromatography Rf) =================

export const CHROMATOGRAPHY_INKS = {
  blackMarker: {
    id: 'blackMarker',
    name: '黑色水彩笔',
    emoji: '🖤',
    dotColor: '#1e293b',
    desc: '看似纯黑的墨水，其实由黄、蓝、品红、靛紫多种水溶性色素调配而成',
    bands: [
      { id: 'yellow', name: '柠檬黄', color: '#facc15', rf: 0.88 },
      { id: 'cyan', name: '亮蓝青', color: '#0284c7', rf: 0.72 },
      { id: 'magenta', name: '品红', color: '#e11d48', rf: 0.48 },
      { id: 'indigo', name: '深靛紫', color: '#6d28d9', rf: 0.24 },
    ],
  },
  spinach: {
    id: 'spinach',
    name: '绿色菠菜叶绿素',
    emoji: '🌿',
    dotColor: '#166534',
    desc: '绿叶提取液中隐藏着胡萝卜素、叶黄素、叶绿素 a 和叶绿素 b 四种光合色素',
    bands: [
      { id: 'carotene', name: '胡萝卜素', color: '#f97316', rf: 0.92 },
      { id: 'xanthophyll', name: '叶黄素', color: '#eab308', rf: 0.74 },
      { id: 'chlorophyllA', name: '叶绿素 a', color: '#15803d', rf: 0.52 },
      { id: 'chlorophyllB', name: '叶绿素 b', color: '#65a30d', rf: 0.34 },
    ],
  },
  purpleFood: {
    id: 'purpleFood',
    name: '紫色食用色素',
    emoji: '🍇',
    dotColor: '#7e22ce',
    desc: '常见的糖果紫色食用色素，可通过纸层析拆分成亮蓝、琥珀黄与胭脂红',
    bands: [
      { id: 'brilliantBlue', name: '亮蓝', color: '#2563eb', rf: 0.80 },
      { id: 'amberTrace', name: '琥珀黄', color: '#f59e0b', rf: 0.62 },
      { id: 'carmineRed', name: '胭脂红', color: '#dc2626', rf: 0.40 },
    ],
  },
};

/**
 * 计算纸层析分离在进度 progress (0–1) 时各色素色带的实时位置与比移值 Rf。
 * Rf = 色素中心移动距离 / 溶剂前沿移动距离
 */
export function computeChromatographyBands(inkId = 'blackMarker', progress = 0, stripTravelMm = 100) {
  const ink = CHROMATOGRAPHY_INKS[inkId] || CHROMATOGRAPHY_INKS.blackMarker;
  const p = roundTo(clamp(progress, 0, 1), 4);
  const travelMm = clamp(stripTravelMm, 20, 200);
  const solventFrontMm = roundTo(p * travelMm, 1);

  const bands = ink.bands.map((b) => {
    const positionNorm = roundTo(p * b.rf, 4);
    const distanceMm = roundTo(solventFrontMm * b.rf, 1);
    const measuredRf = solventFrontMm >= 1 ? roundTo(distanceMm / solventFrontMm, 2) : 0;
    const spreadNorm = roundTo(0.024 + p * 0.042 * (0.65 + b.rf * 0.45), 4);
    return {
      id: b.id,
      name: b.name,
      color: b.color,
      rf: b.rf,
      positionNorm,
      distanceMm,
      measuredRf,
      spreadNorm,
    };
  });

  return {
    inkId: ink.id,
    inkName: ink.name,
    inkEmoji: ink.emoji,
    inkColor: ink.dotColor,
    desc: ink.desc,
    progress: p,
    solventFrontNorm: p,
    solventFrontMm,
    separated: p >= 0.35,
    bands,
  };
}
