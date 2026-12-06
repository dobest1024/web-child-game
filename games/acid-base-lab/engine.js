// 神奇变色化学屋 (acid-base-lab) - 纯化学酸碱指示剂、中和滴定与二氧化碳反应引擎（零 DOM）

export const PH_CLASS_INFO = {
  acid: {
    id: 'acid',
    name: '酸性',
    emoji: '🍋',
    color: '#e11d48',
    bg: '#ffe4e6',
    desc: 'pH 小于 6.5，尝起来通常有酸味（实验室不可品尝！），能让紫甘蓝汁变红、石蕊变红。',
  },
  neutral: {
    id: 'neutral',
    name: '中性',
    emoji: '💧',
    color: '#6366f1',
    bg: '#e0e7ff',
    desc: 'pH 在 6.5 到 7.5 之间，不酸也不碱，像纯净水一样温和，紫甘蓝汁和石蕊都保持蓝紫色。',
  },
  base: {
    id: 'base',
    name: '碱性',
    emoji: '🧼',
    color: '#0d9488',
    bg: '#ccfbf1',
    desc: 'pH 大于 7.5，摸起来通常滑滑的，能让紫甘蓝汁变蓝绿/翠绿/金黄、石蕊变蓝、酚酞变粉红。',
  },
};

export const SOLUTIONS = {
  lemon: {
    id: 'lemon',
    name: '柠檬汁',
    shortName: '柠檬汁',
    icon: '🍋',
    ph: 2.2,
    baseHex: '#fef08a',
    isMystery: false,
    desc: '鲜榨柠檬汁含有大量柠檬酸，呈较强酸性。',
  },
  vinegar: {
    id: 'vinegar',
    name: '白醋',
    shortName: '白醋',
    icon: '🍶',
    ph: 3.0,
    baseHex: '#fef9c3',
    isMystery: false,
    desc: '厨房常见的食用醋含有醋酸，呈明显酸性。',
  },
  sodaPop: {
    id: 'sodaPop',
    name: '汽水',
    shortName: '汽水',
    icon: '🥤',
    ph: 4.2,
    baseHex: '#fde68a',
    isMystery: false,
    desc: '溶解了二氧化碳的碳酸饮料，呈弱酸性。',
  },
  soilWater: {
    id: 'soilWater',
    name: '酸化土壤水',
    shortName: '土壤水',
    icon: '🌱',
    ph: 4.2,
    baseHex: '#e7d7c1',
    isMystery: false,
    desc: '淋过酸雨的花园土壤浸出液，略偏酸性，需要改良回中性。',
  },
  water: {
    id: 'water',
    name: '纯净水',
    shortName: '纯净水',
    icon: '💧',
    ph: 7.0,
    baseHex: '#dbeafe',
    isMystery: false,
    desc: '标准中性液体，pH 约为 7.0，不酸也不碱。',
  },
  bakingSoda: {
    id: 'bakingSoda',
    name: '小苏打水',
    shortName: '小苏打水',
    icon: '🧂',
    ph: 8.5,
    baseHex: '#e2e8f0',
    isMystery: false,
    desc: '碳酸氢钠水溶液，呈温和的弱碱性。',
  },
  soap: {
    id: 'soap',
    name: '肥皂水',
    shortName: '肥皂水',
    icon: '🧼',
    ph: 10.2,
    baseHex: '#e0f2fe',
    isMystery: false,
    desc: '清洁用肥皂水，触感滑腻，呈明显碱性。',
  },
  limewater: {
    id: 'limewater',
    name: '澄清石灰水',
    shortName: '石灰水',
    icon: '🧪',
    ph: 12.0,
    baseHex: '#f1f5f9',
    isMystery: false,
    desc: '氢氧化钙溶液，呈强碱性，农业上常用于改良酸性土壤。',
  },
  gastricAcid: {
    id: 'gastricAcid',
    name: '模拟胃酸',
    shortName: '模拟胃酸',
    icon: '🫧',
    ph: 2.0,
    baseHex: '#fef3c7',
    isMystery: false,
    desc: '模拟人体胃液（稀盐酸环境，pH 约 2.0），胃酸过多易引起烧心不适，需用温和抗酸剂中和至 pH 4.5–6.5。',
  },
  A: {
    id: 'A',
    name: '神秘液体 A',
    shortName: '神秘 A',
    icon: '❓',
    ph: 2.6,
    baseHex: '#f1f5f9',
    isMystery: true,
    hiddenIdentity: '白醋柠檬混合液',
    desc: '标签脱落的无色透明液体 A，需要通过指示剂揭开真面目。',
  },
  B: {
    id: 'B',
    name: '神秘液体 B',
    shortName: '神秘 B',
    icon: '❓',
    ph: 7.0,
    baseHex: '#f1f5f9',
    isMystery: true,
    hiddenIdentity: '纯净蒸馏水',
    desc: '标签脱落的无色透明液体 B，需要通过指示剂揭开真面目。',
  },
  C: {
    id: 'C',
    name: '神秘液体 C',
    shortName: '神秘 C',
    icon: '❓',
    ph: 10.4,
    baseHex: '#f1f5f9',
    isMystery: true,
    hiddenIdentity: '肥皂碱液',
    desc: '标签脱落的无色透明液体 C，需要通过指示剂揭开真面目。',
  },
};

export const INDICATORS = {
  cabbage: {
    id: 'cabbage',
    name: '紫甘蓝汁',
    shortName: '紫甘蓝',
    icon: '🥬',
    dropHex: '#7e22ce',
    kind: 'liquid',
    desc: '天然花青素指示剂：强酸鲜红、弱酸粉紫、中性蓝紫、弱碱蓝绿、中碱翠绿、强碱金黄！',
  },
  litmus: {
    id: 'litmus',
    name: '石蕊试纸',
    shortName: '石蕊',
    icon: '🧻',
    dropHex: '#8b5cf6',
    kind: 'strip',
    desc: '实验室经典试纸：遇酸变红，遇中性保持紫色，遇碱变蓝！',
  },
  phenolphthalein: {
    id: 'phenolphthalein',
    name: '酚酞试剂',
    shortName: '酚酞',
    icon: '💧',
    dropHex: '#cbd5e1',
    kind: 'liquid',
    desc: '碱性专用侦探：遇酸性或中性都保持无色透明，遇到碱性（pH ≥ 8.2）瞬间变成粉红色！',
  },
};

export const REAGENTS = {
  bakingSoda: {
    id: 'bakingSoda',
    name: '小苏打水',
    shortName: '小苏打',
    type: 'base',
    targetPH: 9.4,
    strength: 0.78,
    hex: '#0d9488',
    icon: '🧂',
    desc: '弱碱性滴液，适合温和中和酸性溶液。',
  },
  limewater: {
    id: 'limewater',
    name: '澄清石灰水',
    shortName: '石灰水',
    type: 'base',
    targetPH: 12.0,
    strength: 1.08,
    hex: '#16a34a',
    icon: '🧪',
    desc: '较强碱性滴液，中和酸性速度更快，小心别滴过头！',
  },
  vinegar: {
    id: 'vinegar',
    name: '白醋',
    shortName: '白醋',
    type: 'acid',
    targetPH: 2.6,
    strength: 0.82,
    hex: '#e11d48',
    icon: '🍶',
    desc: '酸性滴液，可中和碱性溶液，或回调滴过头的碱性液。',
  },
  lemon: {
    id: 'lemon',
    name: '柠檬汁',
    shortName: '柠檬汁',
    type: 'acid',
    targetPH: 2.2,
    strength: 1.05,
    hex: '#f43f5e',
    icon: '🍋',
    desc: '较强酸性滴液，快速降低溶液 pH。',
  },
  water: {
    id: 'water',
    name: '纯净水',
    shortName: '纯净水',
    type: 'water',
    targetPH: 7.0,
    strength: 0.14,
    hex: '#38bdf8',
    icon: '💧',
    desc: '中性稀释液，能轻微冲淡酸碱度，但不会反转酸碱性。',
  },
  antacid: {
    id: 'antacid',
    name: '抗酸药片液',
    shortName: '抗酸片',
    type: 'base',
    targetPH: 8.2,
    strength: 0.62,
    hex: '#0ea5e9',
    icon: '💊',
    desc: '含碳酸氢钠/氢氧化镁铝的温和抗酸剂，中和胃酸时温和起泡并稳定在舒适缓冲区间。',
  },
  woodAsh: {
    id: 'woodAsh',
    name: '草木灰浸出液',
    shortName: '草木灰',
    type: 'base',
    targetPH: 10.6,
    strength: 0.86,
    hex: '#10b981',
    icon: '🌿',
    desc: '植物灰烬浸出的天然弱碱性钾盐液（含 K₂CO₃），温和修复酸化土壤，不易过碱板结。',
  },
  acidRain: {
    id: 'acidRain',
    name: '模拟酸雨',
    shortName: '酸雨',
    type: 'acid',
    targetPH: 3.6,
    strength: 0.72,
    hex: '#f43f5e',
    icon: '🌧️',
    desc: '溶解了二氧化硫和氮氧化物的酸性雨水（pH < 5.6），滴入土壤会导致土壤酸化。',
  },
};

// 紫甘蓝花青素真实 pH 1–14 彩虹色标锚点
const CABBAGE_STOPS = [
  { ph: 1.0, rgb: [220, 38, 38] },   // 深鲜红
  { ph: 2.5, rgb: [225, 29, 72] },   // 鲜红
  { ph: 4.2, rgb: [217, 70, 239] },  // 粉紫
  { ph: 5.5, rgb: [168, 85, 247] },  // 浅紫
  { ph: 7.0, rgb: [99, 102, 241] },  // 蓝紫（中性）
  { ph: 8.5, rgb: [13, 148, 136] },  // 蓝绿
  { ph: 10.2, rgb: [22, 163, 74] },  // 翠绿
  { ph: 11.2, rgb: [132, 204, 22] }, // 黄绿
  { ph: 12.0, rgb: [234, 179, 8] },  // 金黄
  { ph: 14.0, rgb: [245, 158, 11] }, // 深金黄
];

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function rgbToHex([r, g, b]) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function interpolateCabbageHex(ph) {
  const p = clamp(ph, 1, 14);
  for (let i = 0; i < CABBAGE_STOPS.length - 1; i++) {
    const a = CABBAGE_STOPS[i];
    const b = CABBAGE_STOPS[i + 1];
    if (p >= a.ph && p <= b.ph) {
      const t = (p - a.ph) / (b.ph - a.ph);
      return rgbToHex([
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t,
      ]);
    }
  }
  return rgbToHex(CABBAGE_STOPS[CABBAGE_STOPS.length - 1].rgb);
}

/**
 * 将 pH 数值规范化到 [1.0, 14.0] 并保留两位小数。
 */
export function normalizePH(ph) {
  const n = Number(ph);
  if (!Number.isFinite(n)) return 7.0;
  return Math.round(clamp(n, 1.0, 14.0) * 100) / 100;
}

/**
 * 根据 pH 判断溶液酸碱性：
 * pH < 6.5 -> 'acid' (酸性)
 * 6.5 <= pH <= 7.5 -> 'neutral' (中性)
 * pH > 7.5 -> 'base' (碱性)
 */
export function classifyPH(ph) {
  const p = normalizePH(ph);
  if (p < 6.5) return 'acid';
  if (p > 7.5) return 'base';
  return 'neutral';
}

/**
 * 根据指示剂类型与溶液 pH，返回真实化学显色结果。
 */
export function getIndicatorColor(indicatorId, ph) {
  const p = normalizePH(ph);
  const classification = classifyPH(p);

  if (indicatorId === 'litmus') {
    if (p < 6.5) {
      return {
        indicatorId: 'litmus',
        ph: p,
        hex: '#ef4444',
        band: 'red',
        colorName: '红色',
        classification,
      };
    }
    if (p <= 7.5) {
      return {
        indicatorId: 'litmus',
        ph: p,
        hex: '#8b5cf6',
        band: 'purple',
        colorName: '紫色',
        classification,
      };
    }
    return {
      indicatorId: 'litmus',
      ph: p,
      hex: '#2563eb',
      band: 'blue',
      colorName: '蓝色',
      classification,
    };
  }

  if (indicatorId === 'phenolphthalein') {
    if (p < 8.2) {
      return {
        indicatorId: 'phenolphthalein',
        ph: p,
        hex: '#e2e8f0',
        band: 'colorless',
        colorName: '无色',
        classification,
      };
    }
    const deep = p >= 10.0;
    return {
      indicatorId: 'phenolphthalein',
      ph: p,
      hex: deep ? '#ec4899' : '#f472b6',
      band: 'pink',
      colorName: deep ? '深粉红色' : '粉红色',
      classification,
    };
  }

  // 默认：紫甘蓝汁（花青素全彩虹色带）
  const hex = interpolateCabbageHex(p);
  let band = 'bluePurple';
  let colorName = '蓝紫色';
  if (p <= 3.4) {
    band = 'red';
    colorName = '鲜红色';
  } else if (p <= 5.6) {
    band = 'pinkPurple';
    colorName = '粉紫色';
  } else if (p <= 7.5) {
    band = 'bluePurple';
    colorName = '蓝紫色';
  } else if (p <= 9.5) {
    band = 'teal';
    colorName = '蓝绿色';
  } else if (p <= 11.5) {
    band = 'green';
    colorName = '翠绿色';
  } else {
    band = 'yellow';
    colorName = '金黄色';
  }

  return {
    indicatorId: 'cabbage',
    ph: p,
    hex,
    band,
    colorName,
    classification,
  };
}

/**
 * 预生成 pH 1–14 紫甘蓝标准比色卡，用于画布和界面渲染。
 */
export const PH_SPECTRUM = Array.from({ length: 14 }, (_, idx) => {
  const ph = idx + 1;
  const info = getIndicatorColor('cabbage', ph);
  return {
    ph,
    hex: info.hex,
    band: info.band,
    colorName: info.colorName,
    classification: info.classification,
  };
});

/**
 * 平滑酸碱中和滴定曲线：
 * - reagentType 支持通用名 'base' | 'acid' | 'water' | 'neutral'
 *   或具体试剂 ID 'bakingSoda' | 'limewater' | 'vinegar' | 'lemon'
 * - 逐滴模拟真实 S 型中和趋势：远离 7 时平稳变化，临近 7 时敏感穿过，过量则向试剂目标 pH 渐近。
 * - 滴加 0 滴时保持原 pH 不变。
 */
export function mixSolutionPH(currentPH, reagentType, drops = 1) {
  let ph = normalizePH(currentPH);
  const rawDrops = Number(drops);
  if (!Number.isFinite(rawDrops) || rawDrops <= 0) {
    return ph;
  }

  let targetPH = 7.0;
  let strength = 0.92;
  let isWater = false;

  if (reagentType === 'water' || reagentType === 'neutral') {
    isWater = true;
    targetPH = 7.0;
    strength = 0.14;
  } else if (reagentType === 'base') {
    targetPH = 10.2;
    strength = 0.95;
  } else if (reagentType === 'acid') {
    targetPH = 2.5;
    strength = 0.95;
  } else if (REAGENTS[reagentType]) {
    const r = REAGENTS[reagentType];
    targetPH = r.targetPH;
    strength = r.strength;
    isWater = r.type === 'water';
  } else {
    return ph;
  }

  const wholeDrops = Math.floor(rawDrops);
  const fracDrop = rawDrops - wholeDrops;

  const applyStep = (scale) => {
    const diff = targetPH - ph;
    if (Math.abs(diff) < 0.01) {
      ph = targetPH;
      return;
    }
    if (isWater) {
      ph += diff * strength * scale;
      return;
    }
    const dir = Math.sign(diff);
    const nearNeutral = Math.exp(-Math.pow((ph - 7.0) / 2.2, 2));
    const taper = Math.min(1, Math.abs(diff) / 1.8);
    const delta = strength * (0.58 + 0.36 * nearNeutral) * taper * scale;
    const next = ph + dir * delta;
    // 防止单步越过滴加试剂自身的目标 pH
    if ((dir > 0 && next > targetPH) || (dir < 0 && next < targetPH)) {
      ph = normalizePH(targetPH);
    } else {
      ph = normalizePH(next);
    }
  };

  for (let i = 0; i < wholeDrops; i++) {
    applyStep(1);
  }
  if (fracDrop > 0) {
    applyStep(fracDrop);
  }

  return normalizePH(ph);
}

/**
 * 小苏打（碳酸氢钠）+ 白醋（醋酸）二氧化碳反应化学计量计算：
 * - 限量试剂（limiting reagent）：1 勺小苏打 ≈ 与 20 mL 白醋完全反应生成 150 mL CO₂。
 * - 任一原料为 0 时均不产生 CO₂（支持对照实验！）。
 * - 少量 CO₂（150..359 mL）仅沉底熄灭矮蜡烛；足量 CO₂（>= 360 mL）先灭矮蜡烛、后灭高蜡烛！
 */
export function computeCO2Reaction({ bakingSodaSpoons = 0, vinegarMl = 0 } = {}) {
  const spoons = clamp(Number.isFinite(Number(bakingSodaSpoons)) ? Number(bakingSodaSpoons) : 0, 0, 6);
  const vinegar = clamp(Number.isFinite(Number(vinegarMl)) ? Number(vinegarMl) : 0, 0, 150);

  const sodaUnits = spoons;
  const vinegarUnits = vinegar / 20;
  const reactedUnits = Math.min(sodaUnits, vinegarUnits);

  const co2VolumeMl = Math.round(reactedUnits * 150);
  const hasReaction = co2VolumeMl > 0;
  const balloonRadiusRatio = hasReaction
    ? Math.min(1, Math.round(Math.pow(co2VolumeMl / 600, 0.55) * 1000) / 1000)
    : 0;
  const fizzIntensity = hasReaction
    ? Math.min(1, Math.round((co2VolumeMl / 500) * 1000) / 1000)
    : 0;

  const extinguishedLowCandle = co2VolumeMl >= 150;
  const extinguishedHighCandle = co2VolumeMl >= 360;

  let limitingReagent = 'none';
  if (spoons === 0 && vinegar === 0) {
    limitingReagent = 'none';
  } else if (spoons === 0) {
    limitingReagent = 'bakingSoda';
  } else if (vinegar === 0) {
    limitingReagent = 'vinegar';
  } else if (Math.abs(sodaUnits - vinegarUnits) < 0.05) {
    limitingReagent = 'balanced';
  } else if (sodaUnits < vinegarUnits) {
    limitingReagent = 'bakingSoda';
  } else {
    limitingReagent = 'vinegar';
  }

  return {
    bakingSodaSpoons: spoons,
    vinegarMl: vinegar,
    co2VolumeMl,
    balloonRadiusRatio,
    extinguishedLowCandle,
    extinguishedHighCandle,
    fizzIntensity,
    hasReaction,
    limitingReagent,
  };
}

/**
 * 校验实验状态 labState 是否达成关卡 level 的全部科学目标。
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
  const mode = level.mode;

  // ==================== 1. 指示剂与侦探关卡 ====================
  if (mode === 'indicator') {
    const tested = labState.tested && typeof labState.tested === 'object' ? labState.tested : {};
    const guesses = labState.guesses && typeof labState.guesses === 'object' ? labState.guesses : {};

    const testedList = (tubeId) => (Array.isArray(tested[tubeId]) ? tested[tubeId] : []);

    if (Array.isArray(goal.requiredTestedTubes)) {
      for (const tubeId of goal.requiredTestedTubes) {
        const used = testedList(tubeId);
        const tubeName = SOLUTIONS[tubeId]?.name || tubeId;
        if (goal.requiredIndicator) {
          if (!used.includes(goal.requiredIndicator)) {
            const indName = INDICATORS[goal.requiredIndicator]?.name || goal.requiredIndicator;
            return {
              passed: false,
              reason: 'untestedTube',
              feedback: `还没有用${indName}检验「${tubeName}」哦！先完成全部试管检验再提交吧！`,
              details: { missingTube: tubeId },
            };
          }
        } else if (used.length === 0) {
          return {
            passed: false,
            reason: 'untestedTube',
            feedback: `「${tubeName}」还没有滴入指示剂进行检验，先亲手测一测看看变什么颜色吧！`,
            details: { missingTube: tubeId },
          };
        }

        if (goal.minIndicatorsPerTube && used.length < goal.minIndicatorsPerTube) {
          return {
            passed: false,
            reason: 'needMoreIndicators',
            feedback: `「${tubeName}」目前只用了 ${used.length} 种指示剂，再换一种指示剂交叉验证才能得出可靠结论！`,
            details: { tubeId, count: used.length },
          };
        }
      }
    }

    if (goal.requiredGuesses && typeof goal.requiredGuesses === 'object') {
      for (const [tubeId, expectedClass] of Object.entries(goal.requiredGuesses)) {
        const picked = guesses[tubeId];
        const tubeName = SOLUTIONS[tubeId]?.name || tubeId;
        if (!picked) {
          return {
            passed: false,
            reason: 'guessMissing',
            feedback: `实验现象已经很清楚啦！别忘了给「${tubeName}」选出酸碱性结论哦！`,
            details: { tubeId },
          };
        }
        if (picked !== expectedClass) {
          return {
            passed: false,
            reason: 'guessWrong',
            feedback: `「${tubeName}」的酸碱性判断不太对哦，再对照一下变色结果和上方彩虹色卡想想看！`,
            details: { tubeId, picked },
          };
        }
      }
    }

    if (goal.requiredChoice) {
      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '试管检验全部完成啦！现在选出下面正确的科学规律总结吧！',
          details: {},
        };
      }
      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '实验做得很棒，但科学结论选错了哦，结合刚刚看到的颜色变化再仔细读一读选项！',
          details: { selectedChoice: labState.selectedChoice },
        };
      }
    }

    return {
      passed: true,
      reason: 'ok',
      feedback: level.winMessage || '实验大成功！你准确发现了指示剂的变色规律！',
      details: { tested, guesses },
    };
  }

  // ==================== 2. 酸碱中和滴定关卡 ====================
  if (mode === 'neutralize') {
    const ph = normalizePH(labState.ph ?? level.initialState?.ph ?? 7.0);
    const currentClass = classifyPH(ph);
    const dropsAdded = labState.dropsAdded && typeof labState.dropsAdded === 'object' ? labState.dropsAdded : {};
    const totalDrops = Object.values(dropsAdded).reduce((sum, n) => sum + (Number(n) || 0), 0);
    const colorInfo = getIndicatorColor(labState.indicator || 'cabbage', ph);
    const details = { ph, currentClass, totalDrops, dropsAdded, colorInfo };

    if (goal.minReagentDrops && totalDrops < goal.minReagentDrops) {
      return {
        passed: false,
        reason: 'noDrops',
        feedback: '还没有往烧杯里滴入中和试剂哦，试试逐滴加入试剂观察颜色变化吧！',
        details,
      };
    }

    if (goal.requiredReagentUsed && !(Number(dropsAdded[goal.requiredReagentUsed]) > 0)) {
      const rName = REAGENTS[goal.requiredReagentUsed]?.name || goal.requiredReagentUsed;
      return {
        passed: false,
        reason: 'wrongReagent',
        feedback: `请使用「${rName}」来进行酸碱中和反应哦！`,
        details,
      };
    }

    if (Array.isArray(goal.requiredReagentAny) && goal.requiredReagentAny.length > 0) {
      const usedAny = goal.requiredReagentAny.some((id) => Number(dropsAdded[id]) > 0);
      if (!usedAny) {
        return {
          passed: false,
          reason: 'wrongReagent',
          feedback: '需要选择与当前溶液酸碱性相反的碱性试剂来中和哦！',
          details,
        };
      }
    }

    if (goal.targetClass && currentClass !== goal.targetClass) {
      if (goal.targetClass === 'neutral') {
        if (currentClass === 'acid') {
          return {
            passed: false,
            reason: 'stillAcid',
            feedback: `溶液目前还是酸性（呈${colorInfo.colorName}），再小心滴入一点碱性试剂吧！`,
            details,
          };
        }
        return {
          passed: false,
          reason: 'stillBase',
          feedback: `溶液目前偏碱了（呈${colorInfo.colorName}），可以滴入少量白醋往回调一调！`,
          details,
        };
      }
      return {
        passed: false,
        reason: 'targetClassMismatch',
        feedback: `当前溶液是${PH_CLASS_INFO[currentClass].name}，还没达到目标状态哦！`,
        details,
      };
    }

    return {
      passed: true,
      reason: 'ok',
      feedback: level.winMessage || '中和成功！溶液已经调回温和的中性状态啦！',
      details,
    };
  }

  // ==================== 3. 二氧化碳化学反应关卡 ====================
  if (mode === 'co2') {
    const reaction = computeCO2Reaction({
      bakingSodaSpoons: labState.bakingSodaSpoons ?? 0,
      vinegarMl: labState.vinegarMl ?? 0,
    });
    const observed = labState.observed && typeof labState.observed === 'object' ? labState.observed : {};
    const triggered = Boolean(labState.reactTriggered);
    const poured = Boolean(labState.poured);
    const details = { reaction, observed, triggered, poured };

    if (goal.requiredObservedAnySingle) {
      const sawSingle = Boolean(observed.sodaOnly || observed.vinegarOnly);
      if (!sawSingle) {
        return {
          passed: false,
          reason: 'missingControlTrial',
          feedback: '先做对照实验：试试只放小苏打（不加白醋）或只倒白醋（不加小苏打），点击“启动反应”看看会不会冒泡！',
          details,
        };
      }
    }

    if (goal.requiredObservedBoth && !observed.both) {
      return {
        passed: false,
        reason: 'missingBothTrial',
        feedback: '对照组做完啦！现在同时放入小苏打和白醋并点击“启动反应”，对比看看会发生什么！',
        details,
      };
    }

    if (goal.requireTriggered && !triggered) {
      return {
        passed: false,
        reason: 'notTriggered',
        feedback: '选好小苏打和白醋用量后，点击“🧪 启动反应”让它们在锥形瓶里充分混合吧！',
        details,
      };
    }

    if (goal.minBalloonRatio !== undefined) {
      if (!reaction.hasReaction) {
        return {
          passed: false,
          reason: 'noReaction',
          feedback: '瓶子里还没有发生反应呢！小苏打和白醋缺一不可，快把两种原料都加上试试！',
          details,
        };
      }
      if (reaction.balloonRadiusRatio < goal.minBalloonRatio) {
        let hintPart = '产生的二氧化碳还不够多，把小苏打和白醋都再增加一些吧！';
        if (reaction.limitingReagent === 'bakingSoda') {
          hintPart = '白醋还有很多，但小苏打已经先反应完啦！再多加一点小苏打试试！';
        } else if (reaction.limitingReagent === 'vinegar') {
          hintPart = '小苏打还剩不少，但白醋不够用啦！再多倒一些白醋试试！';
        }
        return {
          passed: false,
          reason: 'balloonTooSmall',
          feedback: `气球还不够鼓（当前产生 ${reaction.co2VolumeMl} mL CO₂），${hintPart}`,
          details,
        };
      }
    }

    if (goal.requirePoured && !poured) {
      return {
        passed: false,
        reason: 'notPoured',
        feedback: '先混合原料产生二氧化碳，再点击“🫗 倾倒二氧化碳”把气体倒进阶梯烧杯，观察蜡烛变化！',
        details,
      };
    }

    if (goal.expectLowCandleExtinguished !== undefined) {
      const lowOut = poured && reaction.extinguishedLowCandle;
      if (lowOut !== goal.expectLowCandleExtinguished) {
        return {
          passed: false,
          reason: 'lowCandleMismatch',
          feedback: goal.expectLowCandleExtinguished
            ? '底部的矮蜡烛还没有熄灭呢！需要同时放入小苏打和白醋产生二氧化碳再倾倒！'
            : '底部的矮蜡烛熄灭了，调整一下原料用量再试试！',
          details,
        };
      }
    }

    if (goal.expectHighCandleExtinguished !== undefined) {
      const highOut = poured && reaction.extinguishedHighCandle;
      if (highOut !== goal.expectHighCandleExtinguished) {
        return {
          passed: false,
          reason: 'highCandleMismatch',
          feedback: goal.expectHighCandleExtinguished
            ? '只有矮蜡烛熄灭了，二氧化碳还不够淹没上面的高蜡烛！同时增加小苏打和白醋再试一次！'
            : '二氧化碳太多啦，连高蜡烛也一起熄灭了！试着减少一点原料用量，让二氧化碳只沉在底部熄灭矮蜡烛吧！',
          details,
        };
      }
    }

    if (goal.requiredChoice) {
      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '实验现象已经非常清楚啦！现在选出下面正确的科学结论吧！',
          details,
        };
      }
      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '实验操作很成功，但科学原理解释不对哦，回想一下刚才观察到的现象再选一次！',
          details,
        };
      }
    }

    return {
      passed: true,
      reason: 'ok',
      feedback: level.winMessage || '二氧化碳实验大成功！你真是一位小小化学家！',
      details,
    };
  }

  return {
    passed: false,
    reason: 'unknownMode',
    feedback: '未知实验类型。',
    details: {},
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

// ============================================================================
// Pro Virtual Lab 扩展纯化学模型（连续电荷守恒 S 型滴定、微观离子浓度、生活化学实验）
// ============================================================================

const KW = 1e-14;

const SUPERSCRIPT_MAP = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};

function toSuperscript(n) {
  return String(n).split('').map((ch) => SUPERSCRIPT_MAP[ch] || ch).join('');
}

/**
 * 精密 pH 规范化 [0.00, 14.00]（用于数字 pH 电极探针与连续滴定曲线）。
 */
export function normalizePrecisePH(ph) {
  const n = Number(ph);
  if (!Number.isFinite(n)) return 7.0;
  return Math.round(clamp(n, 0.0, 14.0) * 100) / 100;
}

export const DETAILED_PH_CLASSES = {
  strongAcid: { id: 'strongAcid', label: '强酸', shortLabel: '强酸', color: '#e11d48', bg: '#ffe4e6', group: 'acid' },
  weakAcid: { id: 'weakAcid', label: '弱酸', shortLabel: '弱酸', color: '#db2777', bg: '#fce7f3', group: 'acid' },
  neutral: { id: 'neutral', label: '中性', shortLabel: '中性', color: '#4f46e5', bg: '#e0e7ff', group: 'neutral' },
  weakBase: { id: 'weakBase', label: '弱碱', shortLabel: '弱碱', color: '#0d9488', bg: '#ccfbf1', group: 'base' },
  strongBase: { id: 'strongBase', label: '强碱', shortLabel: '强碱', color: '#059669', bg: '#d1fae5', group: 'base' },
};

/**
 * 5 级精细酸碱分类：强酸 / 弱酸 / 中性 / 弱碱 / 强碱（用于数字 pH 电极探针与 OLED 仪器表）。
 */
export function classifyDetailedPH(ph) {
  const p = normalizePrecisePH(ph);
  if (p < 3.5) return DETAILED_PH_CLASSES.strongAcid;
  if (p < 6.5) return DETAILED_PH_CLASSES.weakAcid;
  if (p <= 7.5) return DETAILED_PH_CLASSES.neutral;
  if (p <= 10.5) return DETAILED_PH_CLASSES.weakBase;
  return DETAILED_PH_CLASSES.strongBase;
}

/**
 * 精确酸碱电荷守恒平衡求解器（严格单调二分法，兼顾强酸强碱锐跃与 Henderson-Hasselbalch 弱酸缓冲）。
 * F(pH) = [H+] - Kw/[H+] + C_sb - C_sa - Σ c_i * Ka_i / ([H+] + Ka_i) = 0
 */
export function solveAcidBaseEquilibrium({
  strongAcidM = 0,
  strongBaseM = 0,
  weakAcids = [],
} = {}) {
  const cSa = Math.max(0, Number(strongAcidM) || 0);
  const cSb = Math.max(0, Number(strongBaseM) || 0);
  const cleanWeak = Array.isArray(weakAcids)
    ? weakAcids
      .filter((w) => w && Number(w.c) > 0 && Number.isFinite(Number(w.pKa)))
      .map((w) => ({ c: Number(w.c), ka: Math.pow(10, -Number(w.pKa)) }))
    : [];

  const evalCharge = (phVal) => {
    const h = Math.pow(10, -phVal);
    const oh = KW / h;
    let weakAnion = 0;
    for (const w of cleanWeak) {
      weakAnion += w.c * (w.ka / (h + w.ka));
    }
    return h - oh + cSb - cSa - weakAnion;
  };

  let lo = 0.0;
  let hi = 14.0;
  if (evalCharge(lo) <= 0) return 0.0;
  if (evalCharge(hi) >= 0) return 14.0;

  for (let i = 0; i < 46; i++) {
    const mid = (lo + hi) * 0.5;
    if (evalCharge(mid) > 0) lo = mid;
    else hi = mid;
  }
  return normalizePrecisePH((lo + hi) * 0.5);
}

const TITRANT_CHEMISTRY = {
  base: { kind: 'strongBase', factor: 1.0 },
  limewater: { kind: 'strongBase', factor: 1.05 },
  bakingSoda: { kind: 'weakBase', pKa: 8.6, factor: 0.92 },
  woodAsh: { kind: 'weakBase', pKa: 7.6, factor: 0.95 },
  antacid: { kind: 'weakBase', pKa: 6.35, factor: 1.66 },
  acid: { kind: 'strongAcid', factor: 1.0 },
  lemon: { kind: 'strongAcid', factor: 1.05 },
  vinegar: { kind: 'weakAcid', pKa: 4.76, factor: 0.95 },
  acidRain: { kind: 'strongAcid', factor: 0.45 },
  water: { kind: 'water', factor: 0 },
  neutral: { kind: 'water', factor: 0 },
};

function buildInitialAnalyte(initialPH, volumeMl, solutionId, curveMode) {
  const p0 = normalizePrecisePH(initialPH);
  const v0 = Math.max(1, Number(volumeMl) || 25);
  const h0 = Math.pow(10, -p0);
  const oh0 = KW / h0;

  // 中性纯水
  if (Math.abs(p0 - 7.0) < 0.08) {
    return {
      strongAcidMmol: 0,
      strongBaseMmol: 0,
      weakAcidsMmol: [],
      referenceMmol: 0.008 * v0,
      defaultEqDrops: 8,
    };
  }

  const forceStrong = curveMode === 'strong'
    || (curveMode !== 'weak' && (solutionId === 'gastricAcid' || p0 <= 2.5 || p0 >= 11.5));

  if (p0 < 7.0) {
    if (forceStrong) {
      const cSa = Math.max(1e-6, h0 - oh0);
      const mmol = cSa * v0;
      const defaultEqDrops = Math.max(4, Math.round((7.0 - p0) * 2));
      return {
        strongAcidMmol: mmol,
        strongBaseMmol: 0,
        weakAcidsMmol: [],
        referenceMmol: mmol,
        defaultEqDrops,
      };
    }
    // 弱酸（如白醋 pH 3.0、酸化土壤水 pH 4.2、汽水 pH 4.2）
    let pKa = Math.min(6.2, p0 + 1.3);
    if (solutionId === 'vinegar') pKa = 4.76;
    else if (solutionId === 'soilWater' || solutionId === 'sodaPop') pKa = 5.4;
    const ka = Math.pow(10, -pKa);
    const cWa = (h0 - oh0) * ((h0 + ka) / ka);
    const mmol = cWa * v0;
    const defaultEqDrops = Math.max(5, Math.round((7.0 - p0) * 2.15));
    return {
      strongAcidMmol: 0,
      strongBaseMmol: 0,
      weakAcidsMmol: [{ mmol, pKa }],
      referenceMmol: mmol,
      defaultEqDrops,
    };
  }

  // p0 > 7.0：碱性起始液
  if (forceStrong) {
    const cSb = Math.max(1e-6, oh0 - h0);
    const mmol = cSb * v0;
    const defaultEqDrops = Math.max(4, Math.round((p0 - 7.0) * 2));
    return {
      strongAcidMmol: 0,
      strongBaseMmol: mmol,
      weakAcidsMmol: [],
      referenceMmol: mmol,
      defaultEqDrops,
    };
  }
  // 弱碱（如小苏打水 pH 8.5、肥皂水 pH 10.2）
  const pKaConj = solutionId === 'bakingSoda' ? 7.8 : Math.max(7.8, p0 - 1.4);
  const kaConj = Math.pow(10, -pKaConj);
  const cWb = (oh0 - h0) * ((h0 + kaConj) / h0);
  const mmol = cWb * v0;
  const defaultEqDrops = Math.max(5, Math.round((p0 - 7.0) * 2.15));
  return {
    strongAcidMmol: 0,
    strongBaseMmol: mmol,
    weakAcidsMmol: [{ mmol, pKa: pKaConj }],
    referenceMmol: mmol,
    defaultEqDrops,
  };
}

/**
 * 连续酸碱滴定 S 型曲线模型（支持单试剂 drops 或多试剂混合 dropsAdded）。
 * - 强酸 + 强碱在等当点产生经典垂直 S 型 pH 跃迁（跨过 pH 7.00）
 * - 弱酸 / 抗酸药片 / 酸化土壤呈现真实 Henderson-Hasselbalch 缓冲平台与平稳中和
 * - 滴入纯净水仅稀释向 pH 7.00 靠拢，绝不越过 7.00
 */
export function computeTitrationStep({
  initialPH = 2.0,
  solutionId = '',
  titrantType = 'base',
  drops = 0,
  dropsAdded = null,
  volumeMl = 25,
  dropMl = 0.5,
  equivalenceDrops = null,
  curveMode = 'auto',
} = {}) {
  const p0 = normalizePrecisePH(initialPH);
  const v0 = Math.max(1, Number(volumeMl) || 25);
  const mlPerDrop = Math.max(0.05, Number(dropMl) || 0.5);

  const analyte = buildInitialAnalyte(p0, v0, solutionId, curveMode);
  const eqDrops = Number.isFinite(Number(equivalenceDrops)) && Number(equivalenceDrops) > 0
    ? Number(equivalenceDrops)
    : analyte.defaultEqDrops;

  // 汇总滴加试剂字典
  const reagentMap = {};
  if (dropsAdded && typeof dropsAdded === 'object') {
    for (const [rid, count] of Object.entries(dropsAdded)) {
      const n = Number(count);
      if (Number.isFinite(n) && n > 0) reagentMap[rid] = (reagentMap[rid] || 0) + n;
    }
  } else {
    const n = Number(drops);
    if (Number.isFinite(n) && n > 0) {
      reagentMap[titrantType] = n;
    }
  }

  let totalDrops = 0;
  let strongAcidMmol = analyte.strongAcidMmol;
  let strongBaseMmol = analyte.strongBaseMmol;
  const weakAcidsMmol = analyte.weakAcidsMmol.map((w) => ({ ...w }));
  const unitDropMmol = analyte.referenceMmol / eqDrops;

  for (const [rid, count] of Object.entries(reagentMap)) {
    totalDrops += count;
    const spec = TITRANT_CHEMISTRY[rid] || TITRANT_CHEMISTRY[REAGENTS[rid]?.type] || null;
    if (!spec || spec.kind === 'water') continue;
    const addedMmol = unitDropMmol * spec.factor * count;
    if (spec.kind === 'strongBase') {
      strongBaseMmol += addedMmol;
    } else if (spec.kind === 'strongAcid') {
      strongAcidMmol += addedMmol;
    } else if (spec.kind === 'weakBase') {
      // 加入弱碱盐 NaA（共轭酸 pKa）：电荷与物料守恒等价于 +NaOH 与 +HA
      strongBaseMmol += addedMmol;
      weakAcidsMmol.push({ mmol: addedMmol, pKa: spec.pKa });
    } else if (spec.kind === 'weakAcid') {
      weakAcidsMmol.push({ mmol: addedMmol, pKa: spec.pKa });
    }
  }

  const addedMl = Math.round(totalDrops * mlPerDrop * 100) / 100;
  const totalVolumeMl = Math.round((v0 + addedMl) * 100) / 100;

  let ph = p0;
  if (totalDrops > 0) {
    ph = solveAcidBaseEquilibrium({
      strongAcidM: strongAcidMmol / totalVolumeMl,
      strongBaseM: strongBaseMmol / totalVolumeMl,
      weakAcids: weakAcidsMmol.map((w) => ({ c: w.mmol / totalVolumeMl, pKa: w.pKa })),
    });
  }

  const classification = classifyPH(ph);
  const detailed = classifyDetailedPH(ph);
  const hConc = Math.pow(10, -ph);
  const ohConc = Math.pow(10, -(14 - ph));

  return {
    ph,
    drops: Math.round(totalDrops * 100) / 100,
    addedMl,
    totalVolumeMl,
    equivalenceDrops: eqDrops,
    classification,
    detailedClass: detailed.label,
    detailedInfo: detailed,
    hConc,
    ohConc,
    isNearEquivalence: Math.abs(ph - 7.0) <= 0.65,
  };
}

/**
 * 批量生成完整 S 型滴定曲线点集（用于理论对照或快速曲线渲染）。
 */
export function generateTitrationCurve({
  initialPH = 2.0,
  solutionId = '',
  titrantType = 'base',
  maxDrops = 20,
  step = 0.5,
  volumeMl = 25,
  dropMl = 0.5,
  equivalenceDrops = null,
  curveMode = 'auto',
} = {}) {
  const safeMax = Math.max(1, Number(maxDrops) || 20);
  const safeStep = Math.max(0.1, Number(step) || 0.5);
  const points = [];
  for (let d = 0; d <= safeMax + 1e-6; d += safeStep) {
    const cleanD = Math.round(d * 100) / 100;
    const res = computeTitrationStep({
      initialPH,
      solutionId,
      titrantType,
      drops: cleanD,
      volumeMl,
      dropMl,
      equivalenceDrops,
      curveMode,
    });
    points.push({ x: cleanD, y: res.ph, ml: res.addedMl });
  }
  return points;
}

/**
 * 科学计数法格式化离子摩尔浓度（如 1.0×10⁻⁷ M）。
 */
export function formatMolarity(conc) {
  const val = Number(conc);
  if (!Number.isFinite(val) || val <= 0) return '0 M';
  const exp = Math.floor(Math.log10(val));
  const mantissa = val / Math.pow(10, exp);
  const mText = mantissa >= 9.95 ? '1.0' : mantissa.toFixed(1);
  const finalExp = mantissa >= 9.95 ? exp + 1 : exp;
  return `${mText}×10${toSuperscript(finalExp)} M`;
}

/**
 * 微观离子浓度与显微镜粒子数量计算（[H⁺] / [OH⁻] / H₂O）。
 * - 返回精确摩尔浓度、数量级比值文本、以及适合微观放大镜渲染的粒子个数配比。
 */
export function computeIonCounts(ph, totalParticles = 28) {
  const p = normalizePrecisePH(ph);
  const total = Math.max(8, Math.min(60, Math.round(Number(totalParticles) || 28)));
  const hConc = Math.pow(10, -p);
  const ohConc = Math.pow(10, -(14 - p));
  const ratioLog10 = Math.round((14 - 2 * p) * 100) / 100;

  let hCount = 2;
  let ohCount = 2;
  if (p < 7.0) {
    const acidBias = clamp((7.0 - p) / 5.5, 0, 1);
    hCount = Math.max(2, Math.round(2 + acidBias * (total * 0.68)));
    ohCount = acidBias > 0.48 ? 1 : 2;
  } else if (p > 7.0) {
    const baseBias = clamp((p - 7.0) / 5.5, 0, 1);
    ohCount = Math.max(2, Math.round(2 + baseBias * (total * 0.68)));
    hCount = baseBias > 0.48 ? 1 : 2;
  }

  // 确保三种粒子加和严格等于 total
  const maxIonSum = total - 2;
  if (hCount + ohCount > maxIonSum) {
    const excess = hCount + ohCount - maxIonSum;
    if (hCount >= ohCount) hCount = Math.max(1, hCount - excess);
    else ohCount = Math.max(1, ohCount - excess);
  }
  const h2oCount = Math.max(2, total - hCount - ohCount);

  let dominantIon = 'balanced';
  if (p < 6.5) dominantIon = 'H+';
  else if (p > 7.5) dominantIon = 'OH-';

  const absLog = Math.round(Math.abs(ratioLog10));
  let ratioText = '1 : 1 (平衡)';
  if (absLog === 0 && Math.abs(ratioLog10) < 0.25) {
    ratioText = '1 : 1 (中性平衡)';
  } else if (ratioLog10 > 0) {
    ratioText = absLog >= 1 ? `H⁺ 多 10${toSuperscript(absLog)}×` : 'H⁺ 略多';
  } else {
    ratioText = absLog >= 1 ? `OH⁻ 多 10${toSuperscript(absLog)}×` : 'OH⁻ 略多';
  }

  return {
    ph: p,
    totalParticles: total,
    hCount,
    ohCount,
    h2oCount,
    hRatio: Math.round((hCount / total) * 1000) / 1000,
    ohRatio: Math.round((ohCount / total) * 1000) / 1000,
    h2oRatio: Math.round((h2oCount / total) * 1000) / 1000,
    hConc,
    ohConc,
    hConcText: formatMolarity(hConc),
    ohConcText: formatMolarity(ohConc),
    ratioLog10,
    ratioText,
    dominantIon,
  };
}

/**
 * 2 个生活化学探究实验台目标参数配置。
 */
export const LIFE_SCENARIOS = {
  antacid: {
    id: 'antacid',
    name: '胃酸过多与抗酸药片中和',
    shortName: '抗酸护胃实验',
    icon: '💊',
    solutionId: 'gastricAcid',
    initialPH: 2.0,
    targetMin: 4.5,
    targetMax: 6.5,
    reagents: ['antacid', 'bakingSoda', 'lemon', 'water'],
    indicator: 'cabbage',
    subtitle: '模拟烧心胃酸（pH 2.0）：逐粒加入抗酸药片液，伴随温和二氧化碳起泡，将胃液平稳调回舒适消化区（pH 4.5–6.5）！',
    scienceTitle: '抗酸药片为何使用弱碱而非强碱？',
    scienceBody: '人体胃液含稀盐酸，过酸时会烧心，但完全变碱又会影响胃蛋白酶消化食物。抗酸药片（碳酸氢钠/氢氧化镁铝）属于温和弱碱，能温和消耗多余 H⁺ 并产生细密缓冲气泡，让胃部停留在舒适的微酸区间（pH 4.5–6.5）！',
    scienceFormula: 'HCl（胃酸） + NaHCO₃（抗酸剂） ──▶ NaCl + H₂O + CO₂↑（温和缓解）',
  },
  acidRain: {
    id: 'acidRain',
    name: '酸雨土壤修复实验室',
    shortName: '酸雨土壤修复',
    icon: '🌧️',
    solutionId: 'soilWater',
    initialPH: 4.2,
    targetMin: 6.5,
    targetMax: 7.2,
    reagents: ['limewater', 'woodAsh', 'bakingSoda', 'acidRain'],
    indicator: 'cabbage',
    subtitle: '模拟酸雨让花园土壤水酸化至 pH 4.2：定量滴加澄清石灰水或草木灰，把土壤精准修复到健康 pH 6.5–7.2，让蔫蔫的小嫩芽重新绽放！',
    scienceTitle: '农业精准中和：改良酸雨酸化土壤',
    scienceBody: '酸雨（pH < 5.6）会冲走土壤养分、让植物根系受损。农艺师通过测定土壤 pH，精准撒入熟石灰或天然草木灰（碱性）进行酸碱中和，让土壤回到 pH 6.5–7.2 的黄金区间；加得过多反而会造成土壤碱化板结！',
    scienceFormula: '酸化土壤（H⁺过多） + Ca(OH)₂ 石灰水 / 草木灰 ──▶ 健康中性土壤（pH 6.5–7.2）🌱',
  },
};

/**
 * 评估生活化学探究场景是否达到健康/舒适目标 pH 区间。
 */
export function evaluateLifeScenario(scenarioId, ph, dropsAdded = {}) {
  const cfg = LIFE_SCENARIOS[scenarioId];
  if (!cfg) {
    return {
      scenarioId,
      ph: normalizePrecisePH(ph),
      targetMin: 6.5,
      targetMax: 7.5,
      status: 'unknown',
      passed: false,
      label: '未知生活场景',
      feedback: '请选择有效的生活化学实验预设。',
    };
  }
  const p = normalizePrecisePH(ph);
  const totalDrops = dropsAdded && typeof dropsAdded === 'object'
    ? Object.values(dropsAdded).reduce((s, n) => s + (Number(n) || 0), 0)
    : 0;

  if (p < cfg.targetMin) {
    return {
      scenarioId: cfg.id,
      ph: p,
      targetMin: cfg.targetMin,
      targetMax: cfg.targetMax,
      status: 'tooAcid',
      passed: false,
      label: cfg.id === 'antacid' ? '😣 胃酸过强（烧心）' : '🥀 土壤偏酸（嫩芽发蔫）',
      feedback: cfg.id === 'antacid'
        ? `当前胃液 pH ${p.toFixed(2)} 仍偏酸，继续加入抗酸药片液温和中和至 pH ${cfg.targetMin}–${cfg.targetMax}！`
        : `当前土壤水 pH ${p.toFixed(2)} 仍偏酸，适量滴加石灰水或草木灰将其修复至 pH ${cfg.targetMin}–${cfg.targetMax}！`,
    };
  }

  if (p > cfg.targetMax) {
    return {
      scenarioId: cfg.id,
      ph: p,
      targetMin: cfg.targetMin,
      targetMax: cfg.targetMax,
      status: 'tooBase',
      passed: false,
      label: cfg.id === 'antacid' ? '⚠️ 过度中和（偏碱）' : '⚠️ 土壤偏碱（容易板结）',
      feedback: cfg.id === 'antacid'
        ? `当前 pH ${p.toFixed(2)} 高于舒适区间上限 ${cfg.targetMax}，胃酸过少反而不利消化，可滴加少量酸液回调！`
        : `当前土壤 pH ${p.toFixed(2)} 超过健康上限 ${cfg.targetMax}，碱液加过头啦，可滴加模拟酸雨或重新调配！`,
    };
  }

  return {
    scenarioId: cfg.id,
    ph: p,
    targetMin: cfg.targetMin,
    targetMax: cfg.targetMax,
    status: 'optimal',
    passed: totalDrops > 0,
    label: cfg.id === 'antacid' ? '😊 胃部舒适缓解！' : '🌱 土壤健康·嫩芽绽放！',
    feedback: cfg.id === 'antacid'
      ? `完美控制！胃液已平稳缓冲在舒适区间 pH ${p.toFixed(2)}（目标 ${cfg.targetMin}–${cfg.targetMax}），烧心感解除且保持正常消化力！`
      : `修复成功！土壤水已精准恢复到健康区间 pH ${p.toFixed(2)}（目标 ${cfg.targetMin}–${cfg.targetMax}），小嫩芽重新挺拔开花！`,
  };
}

/**
 * 为数字 pH 电极探针构造实时测量读数（含 pH 0.00–14.00、5 级分类、三大指示剂显色预测）。
 */
export function sampleProbeAtPH(ph, sourceName = '实验溶液') {
  const p = normalizePrecisePH(ph);
  const detailed = classifyDetailedPH(p);
  const cab = getIndicatorColor('cabbage', clamp(p, 1, 14));
  const lit = getIndicatorColor('litmus', clamp(p, 1, 14));
  const phe = getIndicatorColor('phenolphthalein', clamp(p, 1, 14));
  const ions = computeIonCounts(p);

  return {
    ph: p,
    sourceName,
    detailedClass: detailed.label,
    accent: detailed.color,
    valueText: `pH ${p.toFixed(2)} · ${detailed.label}`,
    subText: `${sourceName} | 甘蓝:${cab.colorName} · 石蕊:${lit.colorName} · 酚酞:${phe.colorName}`,
    indicators: { cabbage: cab, litmus: lit, phenolphthalein: phe },
    ions,
  };
}
