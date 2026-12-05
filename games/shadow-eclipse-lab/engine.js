// 日影、月相与日食实验室 (shadow-eclipse-lab) - 纯天文光学与三球几何核心引擎（零 DOM）

export const MIN_SOLAR_HOUR = 6;
export const MAX_SOLAR_HOUR = 18;
export const PEAK_SOLAR_ALT_DEG = 75;

export const DEFAULT_POLE_HEIGHT_M = 1.2;
export const DEFAULT_OBJECT_HEIGHT_CM = 10;
export const DEFAULT_SCREEN_DIST_CM = 60;
export const DEFAULT_HAND_TO_SCREEN_CM = 30;

export const SOLAR_ECLIPSE_ANGLE_TOL_DEG = 8;
export const LUNAR_ECLIPSE_ANGLE_TOL_DEG = 8;
export const SOLAR_TOTAL_OFFSET_MAX_DEG = 5;
export const SOLAR_PARTIAL_OFFSET_MAX_DEG = 12;
export const LUNAR_TOTAL_OFFSET_MAX_DEG = 6;

export const LUNAR_PHASES = [
  {
    phaseId: 'new',
    name: '新月（朔）',
    shortName: '新月',
    centerDeg: 0,
    lunarDay: '农历初一',
    description: '月球位于太阳和地球之间，背向太阳的暗面朝向地球，在夜空中几乎看不见。',
  },
  {
    phaseId: 'waxing_crescent',
    name: '蛾眉月',
    shortName: '蛾眉月',
    centerDeg: 45,
    lunarDay: '农历初三至初六',
    description: '傍晚西方低空出现弯弯的亮月牙，亮面在右侧，正一天天变胖。',
  },
  {
    phaseId: 'first_quarter',
    name: '上弦月',
    shortName: '上弦月',
    centerDeg: 90,
    lunarDay: '农历初七、初八',
    description: '月球与日地连线垂直，从北半球看去正好是右半边明亮的半圆。',
  },
  {
    phaseId: 'waxing_gibbous',
    name: '盈凸月',
    shortName: '盈凸月',
    centerDeg: 135,
    lunarDay: '农历十一至十三',
    description: '月亮大部分区域已被阳光照亮，圆鼓鼓地接近满月。',
  },
  {
    phaseId: 'full',
    name: '满月（望）',
    shortName: '满月',
    centerDeg: 180,
    lunarDay: '农历十五、十六',
    description: '月球运行到地球背对太阳的一侧，太阳光把面向地球的整个半球全部照亮！',
  },
  {
    phaseId: 'waning_gibbous',
    name: '亏凸月',
    shortName: '亏凸月',
    centerDeg: 225,
    lunarDay: '农历十八至二十',
    description: '满月之后右侧边缘开始变暗，月亮逐渐变瘦，亮面偏向左半边。',
  },
  {
    phaseId: 'last_quarter',
    name: '下弦月',
    shortName: '下弦月',
    centerDeg: 270,
    lunarDay: '农历廿二、廿三',
    description: '月球再次与日地连线垂直，从北半球看去正好是左半边明亮的半圆。',
  },
  {
    phaseId: 'waning_crescent',
    name: '残月',
    shortName: '残月',
    centerDeg: 315,
    lunarDay: '农历廿六至廿八',
    description: '黎明前东方天空仅剩一弯纤细的左亮月牙，很快又将迎来新一轮新月。',
  },
];

export const ECLIPSE_LABELS = {
  none: {
    type: 'none',
    name: '无食象',
    badge: '✨ 正常天象',
    description: '日、地、月三球未对齐在同一条直线上，不发生日食或月食。',
  },
  totalSolar: {
    type: 'totalSolar',
    name: '日全食',
    badge: '🌑 日全食',
    description: '月球精准挡在太阳与地球正中间且离地球较近，完全遮住太阳，白昼变暗并现出壮丽日冕！',
  },
  annularSolar: {
    type: 'annularSolar',
    name: '日环食',
    badge: '💍 日环食',
    description: '三球成一线但月球离地球较远，月球看起来比太阳略小，挡住太阳中央后露出一圈耀眼金环！',
  },
  partialSolar: {
    type: 'partialSolar',
    name: '日偏食',
    badge: '🌘 日偏食',
    description: '月球只挡住了太阳的一部分边缘，太阳像被悄悄咬掉了一口！',
  },
  totalLunar: {
    type: 'totalLunar',
    name: '月全食（红月亮）',
    badge: '🩸 月全食·红月亮',
    description: '地球挡在太阳和月球之间，月球完全钻进地球本影；地球大气折射红光照亮月面，形成神秘红月亮！',
  },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function normalizeAngleDeg(deg = 0) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  const mod = ((n % 360) + 360) % 360;
  return mod === 360 ? 0 : mod;
}

export function angularDistanceDeg(a, b) {
  const na = normalizeAngleDeg(a);
  const nb = normalizeAngleDeg(b);
  const diff = Math.abs(na - nb);
  return Math.min(diff, 360 - diff);
}

export function formatHourText(hour = 12) {
  const h = clamp(Number.isFinite(Number(hour)) ? Number(hour) : 12, MIN_SOLAR_HOUR, MAX_SOLAR_HOUR);
  const totalMins = Math.round(h * 60);
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * 真实太阳高度角与日晷影子几何计算：
 * - hour: 6..18（6:00 日出正东，12:00 正午正南最高 75°，18:00 日落正西）
 * - altDeg = sin(((hour - 6) / 12) * pi) * 75
 * - shadowLengthM = poleHeightM / tan(altRad)（早晚最长、正午 12:00 最短）
 * - 影子方位严格与太阳方位相反（上午太阳在东/东南 → 影子朝西/西北；正午太阳在南 → 影子朝北；下午太阳在西/西南 → 影子朝东/东北）
 */
export function computeSolarShadow({ hour = 12, poleHeightM = DEFAULT_POLE_HEIGHT_M } = {}) {
  const rawHour = Number(hour);
  const h = clamp(Number.isFinite(rawHour) ? rawHour : 12, MIN_SOLAR_HOUR, MAX_SOLAR_HOUR);
  const rawPole = Number(poleHeightM);
  const poleH = Number.isFinite(rawPole) && rawPole > 0 ? clamp(rawPole, 0.2, 5) : DEFAULT_POLE_HEIGHT_M;

  const progress = (h - MIN_SOLAR_HOUR) / (MAX_SOLAR_HOUR - MIN_SOLAR_HOUR); // 0..1
  const altDegRaw = Math.sin(progress * Math.PI) * PEAK_SOLAR_ALT_DEG;
  const altDeg = roundTo(Math.max(0, altDegRaw), 2);

  // 地平线 (altDeg = 0) 时限制最小有效仰角为 0.5° 防止 tan(0) 除零，同时确保严格长于 6.1..17.9 任意白天时刻
  const safeAltDeg = Math.max(altDegRaw, 0.5);
  const altRad = (safeAltDeg * Math.PI) / 180;
  const shadowLengthM = roundTo(poleH / Math.tan(altRad), 2);

  // 太阳方位角：0°=北, 90°=东, 180°=南, 270°=西
  const sunAzimuthDeg = roundTo(90 + progress * 180, 1);
  // 影子方位角严格与太阳相反（差 180°）
  const shadowAzimuthDeg = roundTo(normalizeAngleDeg(sunAzimuthDeg + 180), 1);

  const shadowAzRad = (shadowAzimuthDeg * Math.PI) / 180;
  const shadowDirX = roundTo(Math.sin(shadowAzRad), 4); // +东(右), -西(左)
  const shadowDirY = roundTo(-Math.cos(shadowAzRad), 4); // -北(上), +南(下)

  let sunDirection;
  let shadowDirection;
  let shadowDirectionCode;
  let period;
  let periodLabel;

  if (h < 7.5) {
    sunDirection = '正东';
    shadowDirection = '正西';
    shadowDirectionCode = 'W';
    period = 'morning';
    periodLabel = '上午';
  } else if (h < 11.25) {
    sunDirection = '东南';
    shadowDirection = '西北';
    shadowDirectionCode = 'NW';
    period = 'morning';
    periodLabel = '上午';
  } else if (h <= 12.75) {
    sunDirection = '正南';
    shadowDirection = '正北';
    shadowDirectionCode = 'N';
    period = 'noon';
    periodLabel = '正午';
  } else if (h < 16.5) {
    sunDirection = '西南';
    shadowDirection = '东北';
    shadowDirectionCode = 'NE';
    period = 'afternoon';
    periodLabel = '下午';
  } else {
    sunDirection = '正西';
    shadowDirection = '正东';
    shadowDirectionCode = 'E';
    period = 'afternoon';
    periodLabel = '下午';
  }

  return {
    hour: roundTo(h, 2),
    timeText: formatHourText(h),
    poleHeightM: roundTo(poleH, 2),
    altDeg,
    shadowLengthM,
    sunAzimuthDeg,
    shadowAzimuthDeg,
    shadowDirX,
    shadowDirY,
    sunDirection,
    shadowDirection,
    shadowDirectionCode,
    period,
    periodLabel,
    isHorizon: altDegRaw < 0.5,
  };
}

/**
 * 手电筒手影光学（相似三角形精确放大定律）：
 * shadowHeightCm = objectHeightCm * (screenDistCm / lampDistCm)
 * 物体越靠近手电筒（lampDistCm 越小），幕布上的影子越大！
 */
export function computeLampShadow({
  lampDistCm = 30,
  objectHeightCm = DEFAULT_OBJECT_HEIGHT_CM,
  screenDistCm = DEFAULT_SCREEN_DIST_CM,
} = {}) {
  const rawObj = Number(objectHeightCm);
  const objH = Number.isFinite(rawObj) && rawObj > 0 ? clamp(rawObj, 2, 30) : DEFAULT_OBJECT_HEIGHT_CM;

  const rawScreen = Number(screenDistCm);
  const screenD = Number.isFinite(rawScreen) && rawScreen >= 10 ? clamp(rawScreen, 10, 150) : DEFAULT_SCREEN_DIST_CM;

  const rawLamp = Number(lampDistCm);
  const lampD = Number.isFinite(rawLamp) && rawLamp > 0
    ? clamp(rawLamp, 4, screenD)
    : Math.min(30, screenD);

  const magnification = screenD / lampD;
  const shadowHeightCm = objH * magnification;
  const handToScreenCm = Math.max(0, screenD - lampD);
  // 越贴近幕布影子边缘越锐利，越靠近点光源半影越宽
  const sharpness = clamp(1 - (handToScreenCm / Math.max(screenD, 1)) * 0.45, 0.45, 1);

  return {
    lampDistCm: roundTo(lampD, 2),
    objectHeightCm: roundTo(objH, 2),
    screenDistCm: roundTo(screenD, 2),
    handToScreenCm: roundTo(handToScreenCm, 2),
    magnification: roundTo(magnification, 3),
    shadowHeightCm: roundTo(shadowHeightCm, 2),
    sharpness: roundTo(sharpness, 2),
  };
}

/**
 * 真实月相公转计算引擎：
 * - 0° 新月（朔, 0% 亮）
 * - 45° 蛾眉月
 * - 90° 上弦月（右半边 50% 亮）
 * - 135° 盈凸月
 * - 180° 满月（望, 100% 亮）
 * - 225° 亏凸月
 * - 270° 下弦月（左半边 50% 亮）
 * - 315° 残月
 */
export function computeLunarPhase(orbitAngleDeg = 0) {
  const angle = roundTo(normalizeAngleDeg(orbitAngleDeg), 2);
  const rad = (angle * Math.PI) / 180;
  const illumination = (1 - Math.cos(rad)) / 2;
  const illuminationPct = Math.round(illumination * 100);
  const waxing = angle > 0 && angle < 180;

  let phase;
  if (angle <= 15 || angle >= 345) {
    phase = LUNAR_PHASES[0]; // new
  } else if (angle < 75) {
    phase = LUNAR_PHASES[1]; // waxing_crescent
  } else if (angle <= 105) {
    phase = LUNAR_PHASES[2]; // first_quarter
  } else if (angle < 165) {
    phase = LUNAR_PHASES[3]; // waxing_gibbous
  } else if (angle <= 195) {
    phase = LUNAR_PHASES[4]; // full
  } else if (angle < 255) {
    phase = LUNAR_PHASES[5]; // waning_gibbous
  } else if (angle <= 285) {
    phase = LUNAR_PHASES[6]; // last_quarter
  } else {
    phase = LUNAR_PHASES[7]; // waning_crescent
  }

  let litSide = 'none';
  if (phase.phaseId === 'full') litSide = 'full';
  else if (phase.phaseId === 'new') litSide = 'none';
  else if (waxing) litSide = 'right';
  else litSide = 'left';

  const lunarDayNum = Math.max(1, Math.min(30, Math.round((angle / 360) * 29.53) + 1));

  return {
    angleDeg: angle,
    phaseId: phase.phaseId,
    name: phase.name,
    shortName: phase.shortName,
    illuminationPct,
    waxing,
    litSide,
    lunarDay: phase.lunarDay,
    lunarDayNum,
    description: phase.description,
  };
}

/**
 * 真实日食与月食三球几何引擎：
 * - 月球位于日地之间 (angle ≈ 0°, 容差 ±8°)：
 *   - |offset| <= 5°: moonDistScale <= 1.0 → totalSolar (日全食)；moonDistScale > 1.0 → annularSolar (日环食)
 *   - 5° < |offset| <= 12°: partialSolar (日偏食)
 * - 地球位于日月之间 (angle ≈ 180°, 容差 ±8°)：
 *   - |offset| <= 6°: totalLunar (月全食·红月亮)
 * - 其他情况返回 type: 'none'
 */
export function computeEclipseState({
  moonAngleDeg = 0,
  moonDistScale = 1.0,
  alignmentOffsetDeg = 0,
} = {}) {
  const angle = roundTo(normalizeAngleDeg(moonAngleDeg), 2);
  const rawDist = Number(moonDistScale);
  const distScale = roundTo(
    Number.isFinite(rawDist) && rawDist > 0 ? clamp(rawDist, 0.8, 1.25) : 1.0,
    3,
  );
  const rawOffset = Number(alignmentOffsetDeg);
  const offsetDeg = roundTo(Number.isFinite(rawOffset) ? clamp(rawOffset, -20, 20) : 0, 2);
  const absOffset = Math.abs(offsetDeg);

  const distToSolar = angularDistanceDeg(angle, 0);
  const distToLunar = angularDistanceDeg(angle, 180);

  // 月球相对太阳的视直径比例：距离 <= 1.0 时 >= 1.0（可完全遮住太阳），距离 > 1.0 时 < 1.0（露出金环）
  const moonApparentRatio = roundTo(1.0 / distScale, 3);

  let type = 'none';
  let category = 'none'; // 'solar' | 'lunar' | 'none'
  let coveragePct = 0;
  let skyDarkness = 0;
  let bloodMoonIntensity = 0;
  let alignmentOrder = '未成一线';

  if (distToSolar <= SOLAR_ECLIPSE_ANGLE_TOL_DEG) {
    alignmentOrder = '日 — 月 — 地';
    if (absOffset <= SOLAR_TOTAL_OFFSET_MAX_DEG) {
      category = 'solar';
      if (distScale <= 1.0) {
        type = 'totalSolar';
        coveragePct = 100;
        skyDarkness = roundTo(0.96 - (absOffset / 5) * 0.06, 2);
      } else {
        type = 'annularSolar';
        // 环食时月球面积与太阳面积比 ≈ (1/distScale)^2
        coveragePct = Math.min(97, Math.round(moonApparentRatio * moonApparentRatio * 100));
        skyDarkness = roundTo(0.68 - (absOffset / 5) * 0.08, 2);
      }
    } else if (absOffset <= SOLAR_PARTIAL_OFFSET_MAX_DEG) {
      type = 'partialSolar';
      category = 'solar';
      const frac = 1 - (absOffset - SOLAR_TOTAL_OFFSET_MAX_DEG) / (SOLAR_PARTIAL_OFFSET_MAX_DEG - SOLAR_TOTAL_OFFSET_MAX_DEG);
      coveragePct = Math.max(12, Math.min(82, Math.round(15 + frac * 65)));
      skyDarkness = roundTo(0.15 + frac * 0.3, 2);
    }
  } else if (distToLunar <= LUNAR_ECLIPSE_ANGLE_TOL_DEG) {
    alignmentOrder = '日 — 地 — 月';
    if (absOffset <= LUNAR_TOTAL_OFFSET_MAX_DEG) {
      type = 'totalLunar';
      category = 'lunar';
      coveragePct = 100;
      bloodMoonIntensity = roundTo(1 - (absOffset / LUNAR_TOTAL_OFFSET_MAX_DEG) * 0.25, 2);
    }
  }

  const meta = ECLIPSE_LABELS[type];
  const viewTarget = distToSolar <= 90 ? 'sun' : 'moon';

  return {
    type,
    category,
    name: meta.name,
    badge: meta.badge,
    description: meta.description,
    moonAngleDeg: angle,
    moonDistScale: distScale,
    alignmentOffsetDeg: offsetDeg,
    moonApparentRatio,
    coveragePct,
    skyDarkness,
    bloodMoonIntensity,
    alignmentOrder,
    viewTarget,
    isSolarEclipse: category === 'solar',
    isLunarEclipse: category === 'lunar',
  };
}

/**
 * 计算当前实验台的完整物理快照。
 */
export function computeLabSnapshot(labState = {}, sceneOverride = null) {
  const scene = sceneOverride || labState.scene || 'solar';
  const solar = computeSolarShadow({
    hour: labState.hour ?? 12,
    poleHeightM: labState.poleHeightM ?? DEFAULT_POLE_HEIGHT_M,
  });

  const handToScreen = Number.isFinite(Number(labState.handToScreenCm))
    ? Number(labState.handToScreenCm)
    : null;
  const lampDist = Number.isFinite(Number(labState.lampDistCm)) ? Number(labState.lampDistCm) : 30;
  const screenDist = handToScreen !== null
    ? lampDist + handToScreen
    : (Number.isFinite(Number(labState.screenDistCm)) ? Number(labState.screenDistCm) : DEFAULT_SCREEN_DIST_CM);

  const lamp = computeLampShadow({
    lampDistCm: lampDist,
    objectHeightCm: labState.objectHeightCm ?? DEFAULT_OBJECT_HEIGHT_CM,
    screenDistCm: screenDist,
  });

  const lunarAngle = labState.orbitAngleDeg ?? labState.moonAngleDeg ?? 0;
  const lunar = computeLunarPhase(lunarAngle);

  const eclipse = computeEclipseState({
    moonAngleDeg: labState.moonAngleDeg ?? labState.orbitAngleDeg ?? 0,
    moonDistScale: labState.moonDistScale ?? 1.0,
    alignmentOffsetDeg: labState.alignmentOffsetDeg ?? 0,
  });

  return {
    scene,
    solar,
    lamp,
    lunar,
    eclipse,
  };
}

/**
 * 评估玩家当前实验台状态是否完成指定探究关卡。
 */
export function evaluateMission(labState = {}, level) {
  if (!level || level.isSandbox || !level.goal) {
    return {
      passed: false,
      reason: 'sandbox',
      feedback: '自由实验台没有过关限制，尽情探索日影、手影、月相和日月食的奥秘吧！',
      details: computeLabSnapshot(labState),
    };
  }

  const goal = level.goal;
  const snapshot = computeLabSnapshot(labState, level.scene);
  const visitedHours = Array.isArray(labState.visitedHours) ? labState.visitedHours : [];
  const visitedEclipses = Array.isArray(labState.visitedEclipses) ? [...labState.visitedEclipses] : [];
  if (snapshot.eclipse.type !== 'none' && !visitedEclipses.includes(snapshot.eclipse.type)) {
    visitedEclipses.push(snapshot.eclipse.type);
  }

  // 1. 太阳时间段探索跨度检查（确保真正观察了变化）
  if (goal.minExploredSpanHours !== undefined) {
    const allHours = [...visitedHours, snapshot.solar.hour].filter((v) => Number.isFinite(Number(v))).map(Number);
    const span = allHours.length >= 2 ? Math.max(...allHours) - Math.min(...allHours) : 0;
    if (span < goal.minExploredSpanHours) {
      return {
        passed: false,
        reason: 'exploreMore',
        feedback: '先沿着天空弧线多拖动一下太阳，对比早、中、晚的影子长短变化再验证哦！',
        details: snapshot,
      };
    }
  }

  // 2. 上午与下午双向对比探索检查
  if (goal.requireMorningVisited || goal.requireAfternoonVisited) {
    const allHours = [...visitedHours, snapshot.solar.hour].filter((v) => Number.isFinite(Number(v))).map(Number);
    const hasMorning = allHours.some((h) => h <= 10.5);
    const hasAfternoon = allHours.some((h) => h >= 13.5);
    if (goal.requireMorningVisited && !hasMorning) {
      return {
        passed: false,
        reason: 'needMorning',
        feedback: '还没观察过上午的阳光呢！先把太阳移到东边（上午），看看地面指南针上影子指向哪边吧！',
        details: snapshot,
      };
    }
    if (goal.requireAfternoonVisited && !hasAfternoon) {
      return {
        passed: false,
        reason: 'needAfternoon',
        feedback: '还差下午的对比实验哦！把太阳移到西边（下午），再看看影子指向哪一边！',
        details: snapshot,
      };
    }
  }

  // 3. 目标太阳时刻范围检查（如寻找正午最短影子 / 匹配侦探影子）
  if (goal.targetHourRange) {
    const [minH, maxH] = goal.targetHourRange;
    const h = snapshot.solar.hour;
    if (h < minH || h > maxH) {
      if (goal.targetShadowPeriod === 'afternoon') {
        return {
          passed: false,
          reason: 'hourMismatch',
          feedback: h < minH
            ? '现在的真实影子还没和地上的神秘虚线印记重合哦！试着把太阳继续往西边移动看看！'
            : '太阳稍微走过头啦！往回微调一点点，让真实影子刚好盖住神秘虚线印记！',
          details: snapshot,
        };
      }
      const msg = h < minH
        ? '现在还是上午，太阳还在往上升高，影子还能变得更短哦！继续移动太阳试试看！'
        : '太阳已经偏西下沉，影子又被拉长啦！把太阳往天空最高处回调一点点！';
      return {
        passed: false,
        reason: 'hourMismatch',
        feedback: msg,
        details: snapshot,
      };
    }
  }

  // 4. 手电筒手影大小范围检查
  if (goal.targetShadowHeightRange) {
    const [minCm, maxCm] = goal.targetShadowHeightRange;
    const sh = snapshot.lamp.shadowHeightCm;
    if (sh < minCm) {
      return {
        passed: false,
        reason: 'shadowTooSmall',
        feedback: `现在幕布上的小兔手影只有 ${sh.toFixed(1)} cm，还没装满绿色目标框呢！试试改变手电筒与小兔的距离让影子变大吧！`,
        details: snapshot,
      };
    }
    if (sh > maxCm) {
      return {
        passed: false,
        reason: 'shadowTooLarge',
        feedback: `哇，小兔手影冲到 ${sh.toFixed(1)} cm 超出绿色目标框啦！把手电筒往回挪远一点点，让它刚好放进框里！`,
        details: snapshot,
      };
    }
  }

  // 5. 月相目标检查
  if (goal.requiredPhaseId) {
    if (snapshot.lunar.phaseId !== goal.requiredPhaseId) {
      const targetMeta = LUNAR_PHASES.find((p) => p.phaseId === goal.requiredPhaseId);
      const targetName = targetMeta ? targetMeta.name : goal.requiredPhaseId;
      return {
        passed: false,
        reason: 'wrongPhase',
        feedback: `望远镜里现在看到的是「${snapshot.lunar.name}」（亮面约 ${snapshot.lunar.illuminationPct}%），还没出现目标「${targetName}」哦！继续转动月球轨道观察吧！`,
        details: snapshot,
      };
    }
  }

  // 6. 特定日食/月食目标检查
  if (goal.requiredEclipse) {
    const actual = snapshot.eclipse.type;
    if (actual !== goal.requiredEclipse) {
      if (goal.requiredEclipse === 'totalSolar') {
        if (actual === 'annularSolar') {
          return {
            passed: false,
            reason: 'wrongEclipse',
            feedback: '你触发了「日环食」！月球现在离地球偏远了一点，把月地距离拉近一些就能完全遮住太阳变成日全食啦！',
            details: snapshot,
          };
        }
        if (actual === 'partialSolar') {
          return {
            passed: false,
            reason: 'wrongEclipse',
            feedback: '太阳已经被咬掉一口啦（日偏食）！继续微调轨道倾角接近正中央，让月球完全遮住太阳！',
            details: snapshot,
          };
        }
        return {
          passed: false,
          reason: 'wrongEclipse',
          feedback: '还没有发生日全食哦！把月球移到太阳和地球的正中间，并校准轨道倾角让三球排成一线！',
          details: snapshot,
        };
      }
      if (goal.requiredEclipse === 'annularSolar') {
        if (actual === 'totalSolar') {
          return {
            passed: false,
            reason: 'wrongEclipse',
            feedback: '现在是「日全食」，月球把太阳遮得严严实实！试着拉远月地距离，让月球看起来稍微变小，就能露出耀眼金环啦！',
            details: snapshot,
          };
        }
        if (actual === 'partialSolar') {
          return {
            passed: false,
            reason: 'wrongEclipse',
            feedback: '现在只是日偏食哦！把轨道倾角对齐到中央，再拉远月地距离制造完整金环！',
            details: snapshot,
          };
        }
        return {
          passed: false,
          reason: 'wrongEclipse',
          feedback: '还没出现日环食金环哦！保持月球在日地正中间、校准轨道倾角，再把月地距离调远试试！',
          details: snapshot,
        };
      }
      if (goal.requiredEclipse === 'totalLunar') {
        if (snapshot.eclipse.isSolarEclipse) {
          return {
            passed: false,
            reason: 'wrongEclipse',
            feedback: '哎呀，月球现在挡在太阳前面，发生的是日食哦！想看红月亮，需要把月球转到地球正后方的阴影里！',
            details: snapshot,
          };
        }
        return {
          passed: false,
          reason: 'wrongEclipse',
          feedback: '月球还没钻进地球的黑色本影里哦！把月球转到地球正后方并调平轨道倾角，红月亮就会出现！',
          details: snapshot,
        };
      }
    }
  }

  // 7. 终极关：同时亲手观察过日食与月食
  if (goal.requireVisitedSolar || goal.requireVisitedLunar) {
    const sawSolar = visitedEclipses.some((t) => t === 'totalSolar' || t === 'annularSolar' || t === 'partialSolar');
    const sawLunar = visitedEclipses.includes('totalLunar');
    if (goal.requireVisitedSolar && !sawSolar) {
      return {
        passed: false,
        reason: 'needSolarEclipse',
        feedback: '先亲手在沙盘上制造一次「日食」奇观（把月球调到日地之间并对准倾角），对比后再下结论哦！',
        details: snapshot,
      };
    }
    if (goal.requireVisitedLunar && !sawLunar) {
      return {
        passed: false,
        reason: 'needLunarEclipse',
        feedback: '日食已经见证过啦！再把月球转到地球背后的本影里触发一次「红月亮月全食」，对比两者的三球排布吧！',
        details: snapshot,
      };
    }
  }

  // 8. 科学结论选择题检查
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清楚啦！别忘了在下面勾选你的科学结论再提交哦！',
        details: snapshot,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验操作很棒，但科学结论再仔细想想哦！回头看看天文舞台上的光线与位置关系！',
        details: snapshot,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你解开了隐藏在宇宙光影里的科学密码！',
    details: snapshot,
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
