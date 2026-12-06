// 应用题线段图实验室 (math-model-lab) - 纯函数数学建模核心引擎（无 DOM 依赖，支持 Node 单元测试）

export const BENCH_TYPES = {
  cage: {
    id: 'cage',
    name: '鸡兔同笼实验室',
    shortName: '鸡兔同笼',
    emoji: '🐔🐇',
  },
  tree: {
    id: 'tree',
    name: '植树与间隔实验室',
    shortName: '植树间隔',
    emoji: '🌳',
  },
  motion: {
    id: 'motion',
    name: '相遇与追及线段图台',
    shortName: '行程线段图',
    emoji: '🚂',
  },
};

/* ==========================================================================
   实验台 ①：🐔🐇 鸡兔同笼与假设替换模型（吹哨抬腿法 & 假设替换法）
   ========================================================================== */

export const CAGE_ARCHETYPES = {
  farm: {
    id: 'farm',
    name: '鸡兔同笼',
    headUnit: '只',
    totalLabel: '总腿数',
    totalUnit: '条腿',
    whistleAction: '吹哨各抬1条腿',
    whistleReset: '放下全部腿',
    itemA: { name: '小鸡', emoji: '🐔', legs: 2, sitText: '噗通坐草地' },
    itemB: { name: '小兔', emoji: '🐇', legs: 4, standText: '金鸡独立后腿站' },
  },
  tricycle: {
    id: 'tricycle',
    name: '三轮与小轿车',
    headUnit: '辆',
    totalLabel: '总轮数',
    totalUnit: '个轮',
    whistleAction: '每车先卸1个轮',
    whistleReset: '装回全部轮子',
    itemA: { name: '三轮车', emoji: '🛺', legs: 3, sitText: '轮子卸空停稳' },
    itemB: { name: '小轿车', emoji: '🚗', legs: 4, standText: '还剩1个轮' },
  },
  coin: {
    id: 'coin',
    name: '2分与5分硬币',
    headUnit: '枚',
    totalLabel: '总面值',
    totalUnit: '分',
    whistleAction: '每枚先扣1分',
    whistleReset: '恢复原始面值',
    itemA: { name: '2分硬币', emoji: '🪙', legs: 2, sitText: '面值扣完归零' },
    itemB: { name: '5分硬币', emoji: '🏅', legs: 5, standText: '每枚还剩3分' },
  },
  squirrel: {
    id: 'squirrel',
    name: '松鼠晴雨采松果',
    headUnit: '天',
    totalLabel: '总松果',
    totalUnit: '颗',
    whistleAction: '每天先存起1颗',
    whistleReset: '放回全部松果',
    itemA: { name: '雨天', emoji: '🌧️', legs: 3, sitText: '雨天篮子清空' },
    itemB: { name: '晴天', emoji: '☀️', legs: 6, standText: '晴天还剩3颗' },
  },
};

function clampInt(val, min, max, fallback = min) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampNum(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function computeCageModel(params = {}) {
  const spec = CAGE_ARCHETYPES[params.archetype] || CAGE_ARCHETYPES.farm;
  const totalHeads = clampInt(params.totalHeads, 1, 20, 8);
  const countB = clampInt(params.countB, 0, totalHeads, 0);
  const countA = totalHeads - countB;
  const whistleStep = clampInt(params.whistleStep, 0, spec.itemA.legs, 0);

  const legsA = spec.itemA.legs;
  const legsB = spec.itemB.legs;
  const diffPerSwap = legsB - legsA;

  const minTotal = totalHeads * legsA;
  const maxTotal = totalHeads * legsB;
  const currentTotal = countA * legsA + countB * legsB;
  const extraFromAllA = currentTotal - minTotal;

  const liftedTotal = whistleStep * totalHeads;
  const remPerA = legsA - whistleStep;
  const remPerB = legsB - whistleStep;
  const aSitting = remPerA === 0;
  const groundCurrent = currentTotal - liftedTotal;

  const hasTarget = Number.isFinite(Number(params.targetLegs)) && Number(params.targetLegs) > 0;
  const targetLegs = hasTarget ? Math.round(Number(params.targetLegs)) : null;
  const targetGround = hasTarget ? targetLegs - liftedTotal : null;
  const deltaToTarget = hasTarget ? targetLegs - currentTotal : 0;

  let solvedCountB = null;
  let solvedCountA = null;
  if (hasTarget) {
    const rawB = (targetLegs - minTotal) / diffPerSwap;
    if (Number.isInteger(rawB) && rawB >= 0 && rawB <= totalHeads) {
      solvedCountB = rawB;
      solvedCountA = totalHeads - rawB;
    }
  }

  // 构建围栏内每个个体的状态列表（前 countB 个或交错排布？把已替换的 B 放在前部便于直观观察替换进度）
  const entities = [];
  for (let i = 0; i < totalHeads; i += 1) {
    const isB = i < countB;
    const baseLegs = isB ? legsB : legsA;
    const groundLegs = Math.max(0, baseLegs - whistleStep);
    entities.push({
      index: i,
      kind: isB ? 'B' : 'A',
      name: isB ? spec.itemB.name : spec.itemA.name,
      emoji: isB ? spec.itemB.emoji : spec.itemA.emoji,
      baseLegs,
      liftedLegs: whistleStep,
      groundLegs,
      sitting: !isB && groundLegs === 0,
    });
  }

  return {
    spec,
    archetype: spec.id,
    totalHeads,
    countA,
    countB,
    whistleStep,
    maxWhistle: legsA,
    legsA,
    legsB,
    diffPerSwap,
    minTotal,
    maxTotal,
    currentTotal,
    extraFromAllA,
    liftedTotal,
    remPerA,
    remPerB,
    aSitting,
    groundCurrent,
    targetLegs,
    targetGround,
    deltaToTarget,
    matchesTarget: hasTarget ? currentTotal === targetLegs : false,
    solvedCountA,
    solvedCountB,
    entities,
    formulaText: `(${spec.totalLabel} - ${legsA}×总${spec.headUnit}数) ÷ (${legsB} - ${legsA}) = ${spec.itemB.name}数`,
  };
}

export function computeCageSwapSeries(archetype = 'farm', totalHeads = 8, targetLegs = null) {
  const spec = CAGE_ARCHETYPES[archetype] || CAGE_ARCHETYPES.farm;
  const heads = clampInt(totalHeads, 1, 20, 8);
  const swapPoints = [];
  const targetPoints = [];
  for (let b = 0; b <= heads; b += 1) {
    const total = (heads - b) * spec.itemA.legs + b * spec.itemB.legs;
    swapPoints.push({ x: b, y: total });
    if (Number.isFinite(Number(targetLegs)) && Number(targetLegs) > 0) {
      targetPoints.push({ x: b, y: Number(targetLegs) });
    }
  }
  return { swapPoints, targetPoints };
}

/* ==========================================================================
   实验台 ②：🌳 植树与间隔实验室（4 种拓扑 + 锯木头 / 爬楼梯变形）
   ========================================================================== */

export const TREE_TOPOLOGIES = {
  both: {
    id: 'both',
    name: '两端都栽',
    emoji: '🌲',
    badge: '棵数 = 间隔 + 1',
    offset: 1,
    ruleDesc: '起点和终点都种树，每个间隔配1棵树后，终点多出1棵收尾树！',
  },
  one: {
    id: 'one',
    name: '只栽一端',
    emoji: '🏠',
    badge: '棵数 = 间隔',
    offset: 0,
    ruleDesc: '一端紧挨建筑物不种树，1棵树刚好对应1个间隔，不多也不少！',
  },
  none: {
    id: 'none',
    name: '两端都不栽',
    emoji: '🌉',
    badge: '棵数 = 间隔 - 1',
    offset: -1,
    ruleDesc: '两头都是楼房（或锯木头两头不锯），只在中间分割点操作，比间隔少1！',
  },
  ring: {
    id: 'ring',
    name: '环形封闭植树',
    emoji: '⭕',
    badge: '棵数 = 间隔',
    offset: 0,
    ruleDesc: '圆形池塘首尾相接，起点与终点重合，每棵树顺时针管1段间隔！',
  },
};

export const TREE_SCENE_THEMES = {
  road: {
    id: 'road',
    name: '林荫道/池塘植树',
    lengthLabel: '总长度 L',
    lengthUnit: '米',
    spacingLabel: '间距 d',
    spacingUnit: '米',
    segmentLabel: '间隔段数',
    pointLabel: '植树棵数',
    pointUnit: '棵',
  },
  wood: {
    id: 'wood',
    name: '木匠锯木头',
    lengthLabel: '圆木总长',
    lengthUnit: '米',
    spacingLabel: '每段木料长',
    spacingUnit: '米',
    segmentLabel: '锯出段数',
    pointLabel: '下锯次数',
    pointUnit: '次',
  },
  stairs: {
    id: 'stairs',
    name: '爬楼梯层数',
    lengthLabel: '总台阶数',
    lengthUnit: '级',
    spacingLabel: '每层台阶数',
    spacingUnit: '级',
    segmentLabel: '爬楼层数(间隔)',
    pointLabel: '经过楼层标牌',
    pointUnit: '层楼',
  },
};

export function computeTreeModel(params = {}) {
  const topo = TREE_TOPOLOGIES[params.topology] || TREE_TOPOLOGIES.both;
  const theme = TREE_SCENE_THEMES[params.sceneTheme] || TREE_SCENE_THEMES.road;

  if (theme.id === 'stairs') {
    // 爬楼梯场景：从 1 楼走到 targetFloor 楼（如 1楼 -> 5楼）
    const targetFloor = clampInt(params.targetFloor ?? 5, 2, 9, 5);
    const stepsPerFlight = clampInt(params.spacing ?? 16, 8, 25, 16);
    const intervals = targetFloor - 1; // 1楼到N楼只有 N-1 段楼梯间隔！
    const totalLength = intervals * stepsPerFlight;
    const points = targetFloor; // 楼层标牌 1F..NF 相当于两端都有的端点
    const positions = [];
    for (let i = 0; i < points; i += 1) {
      positions.push(i * stepsPerFlight);
    }
    const segments = [];
    for (let s = 0; s < intervals; s += 1) {
      segments.push({
        index: s + 1,
        start: s * stepsPerFlight,
        end: (s + 1) * stepsPerFlight,
        label: `${s + 1}F→${s + 2}F`,
      });
    }
    return {
      topology: 'both',
      topoSpec: TREE_TOPOLOGIES.both,
      sceneTheme: 'stairs',
      themeSpec: theme,
      totalLength,
      spacing: stepsPerFlight,
      targetFloor,
      exactDivision: true,
      remainder: 0,
      intervals,
      trees: points,
      pairedCount: intervals,
      offsetDelta: 1,
      positions,
      segments,
      formulaText: `爬楼层数 = 到达楼层(${targetFloor}) - 起始楼层(1) = ${intervals} 层；总台阶 = ${intervals} × ${stepsPerFlight} = ${totalLength} 级`,
    };
  }

  const totalLength = clampInt(params.totalLength ?? 20, 4, 60, 20);
  const spacing = clampInt(params.spacing ?? 5, 1, totalLength, 5);
  const intervals = Math.max(1, Math.floor(totalLength / spacing));
  const remainder = totalLength - intervals * spacing;
  const exactDivision = remainder === 0;

  let trees = intervals;
  const positions = [];

  if (topo.id === 'both') {
    trees = intervals + 1;
    for (let i = 0; i <= intervals; i += 1) {
      positions.push(i * spacing);
    }
  } else if (topo.id === 'one') {
    trees = intervals;
    for (let i = 0; i < intervals; i += 1) {
      positions.push((i + 1) * spacing); // 左端为楼房(0m)，从第 1 段末尾到终点栽树
    }
  } else if (topo.id === 'none') {
    trees = Math.max(0, intervals - 1);
    for (let i = 1; i < intervals; i += 1) {
      positions.push(i * spacing);
    }
  } else if (topo.id === 'ring') {
    trees = intervals;
    for (let i = 0; i < intervals; i += 1) {
      positions.push(i * spacing);
    }
  }

  const segments = [];
  for (let s = 0; s < intervals; s += 1) {
    segments.push({
      index: s + 1,
      start: s * spacing,
      end: (s + 1) * spacing,
      label: `第${s + 1}段`,
    });
  }

  const pairedCount = Math.min(trees, intervals);
  const offsetDelta = trees - intervals;

  let formulaText = `间隔数 = ${totalLength} ÷ ${spacing} = ${intervals} 段`;
  if (!exactDivision) {
    formulaText += `（余 ${remainder} ${theme.lengthUnit}）`;
  }
  if (theme.id === 'wood' && topo.id === 'none') {
    formulaText += `；下锯次数 = 段数 - 1 = ${trees} 次`;
  } else if (offsetDelta === 1) {
    formulaText += `；${theme.pointLabel} = ${intervals} + 1 = ${trees} ${theme.pointUnit}`;
  } else if (offsetDelta === -1) {
    formulaText += `；${theme.pointLabel} = ${intervals} - 1 = ${trees} ${theme.pointUnit}`;
  } else {
    formulaText += `；${theme.pointLabel} = 间隔数 = ${trees} ${theme.pointUnit}`;
  }

  return {
    topology: topo.id,
    topoSpec: topo,
    sceneTheme: theme.id,
    themeSpec: theme,
    totalLength,
    spacing,
    targetFloor: null,
    exactDivision,
    remainder,
    intervals,
    trees,
    pairedCount,
    offsetDelta,
    positions,
    segments,
    formulaText,
  };
}

export function computeTreeComparisonSeries(maxIntervals = 10) {
  const maxN = clampInt(maxIntervals, 3, 16, 10);
  const bothPts = [];
  const equalPts = [];
  const nonePts = [];
  for (let n = 1; n <= maxN; n += 1) {
    bothPts.push({ x: n, y: n + 1 });
    equalPts.push({ x: n, y: n });
    nonePts.push({ x: n, y: n - 1 });
  }
  return { bothPts, equalPts, nonePts };
}

/* ==========================================================================
   实验台 ③：🚂 相遇与追及线段图台（相向相遇 / 同向追及 / 环形跑道 / 火车过桥）
   ========================================================================== */

export const MOTION_MODES = {
  meet: {
    id: 'meet',
    name: '相向相遇',
    emoji: '🤝',
    formulaBadge: '路程和 = (v甲 + v乙) × t',
    actorA: { name: '甲车', emoji: '🚂', color: '#2563eb' },
    actorB: { name: '乙车', emoji: '🚄', color: '#ea580c' },
  },
  chase: {
    id: 'chase',
    name: '同向追及',
    emoji: '🏃',
    formulaBadge: '路程差 = (v快 - v慢) × t',
    actorA: { name: '猎犬', emoji: '🐕', color: '#2563eb' },
    actorB: { name: '野兔', emoji: '🐇', color: '#ea580c' },
  },
  ring: {
    id: 'ring',
    name: '环形跑道',
    emoji: '🔄',
    formulaBadge: '背向合走1圈 · 同向多跑1圈',
    actorA: { name: '红车', emoji: '🏎️', color: '#dc2626' },
    actorB: { name: '蓝车', emoji: '🚙', color: '#0284c7' },
  },
  bridge: {
    id: 'bridge',
    name: '火车过桥',
    emoji: '🌉',
    formulaBadge: '完全过桥路程 = 桥长 + 车长',
    actorA: { name: '动车头', emoji: '🚅', color: '#2563eb' },
    actorB: { name: '动车尾', emoji: '🚃', color: '#16a34a' },
  },
};

export function computeMotionModel(params = {}) {
  const mode = MOTION_MODES[params.motionMode] || MOTION_MODES.meet;
  const distance = clampNum(params.distance ?? 400, 20, 1200, 400);
  const speedA = clampNum(params.speedA ?? 50, 1, 200, 50);
  const speedB = clampNum(params.speedB ?? 30, 1, 200, 30);
  const trainLength = clampNum(params.trainLength ?? 120, 20, 400, 120);
  const ringDir = params.ringDir === 'same' ? 'same' : 'opposite';
  const rawElapsed = Math.max(0, Number(params.elapsed) || 0);

  if (mode.id === 'meet') {
    const effectiveSpeed = speedA + speedB;
    const targetTime = distance / effectiveSpeed;
    const t = Math.min(rawElapsed, targetTime);
    const distA = Number((speedA * t).toFixed(3));
    const distB = Number((speedB * t).toFixed(3));
    const posA = distA;
    const posB = Number((distance - distB).toFixed(3));
    const remainingGap = Math.max(0, Number((distance - (distA + distB)).toFixed(3)));
    const completed = rawElapsed >= targetTime - 1e-6;

    // 每整秒分段刻度（用于下半屏动态叠加线段块）
    const wholeSeconds = Math.min(24, Math.floor(t + 1e-6));
    return {
      motionMode: 'meet',
      modeSpec: mode,
      distance,
      speedA,
      speedB,
      trainLength,
      ringDir,
      effectiveSpeed,
      totalTargetDist: distance,
      targetTime: Number(targetTime.toFixed(3)),
      elapsed: Number(t.toFixed(3)),
      canComplete: true,
      completed,
      distA,
      distB,
      posA,
      posB,
      remainingGap,
      wholeSeconds,
      formulaText: `速度和 = ${speedA} + ${speedB} = ${effectiveSpeed} m/s；相遇时间 = ${distance} ÷ ${effectiveSpeed} = ${Number(targetTime.toFixed(2))} 秒`,
    };
  }

  if (mode.id === 'chase') {
    const effectiveSpeed = speedA - speedB;
    const canComplete = effectiveSpeed > 0;
    const targetTime = canComplete ? distance / effectiveSpeed : Infinity;
    const maxSimTime = canComplete ? targetTime : 20;
    const t = Math.min(rawElapsed, maxSimTime);
    const distA = Number((speedA * t).toFixed(3));
    const distB = Number((speedB * t).toFixed(3));
    const posA = distA;
    const posB = Number((distance + distB).toFixed(3));
    const remainingGap = Math.max(0, Number((posB - posA).toFixed(3)));
    const completed = canComplete && rawElapsed >= targetTime - 1e-6;
    const wholeSeconds = Math.min(24, Math.floor(t + 1e-6));
    const totalSpan = canComplete ? Number((speedA * targetTime).toFixed(3)) : Number((distance + speedB * 12).toFixed(3));

    return {
      motionMode: 'chase',
      modeSpec: mode,
      distance,
      speedA,
      speedB,
      trainLength,
      ringDir,
      effectiveSpeed,
      totalTargetDist: distance,
      totalSpan: Math.max(distance + 40, totalSpan),
      targetTime: canComplete ? Number(targetTime.toFixed(3)) : null,
      elapsed: Number(t.toFixed(3)),
      canComplete,
      completed,
      distA,
      distB,
      posA,
      posB,
      remainingGap,
      wholeSeconds,
      formulaText: canComplete
        ? `速度差 = ${speedA} - ${speedB} = ${effectiveSpeed} m/s；追及时间 = ${distance} ÷ ${effectiveSpeed} = ${Number(targetTime.toFixed(2))} 秒`
        : `追赶者速度(${speedA}) ≤ 前方速度(${speedB})，距离不会缩小，无法追上！`,
    };
  }

  if (mode.id === 'ring') {
    const isSame = ringDir === 'same';
    const effectiveSpeed = isSame ? speedA - speedB : speedA + speedB;
    const canComplete = effectiveSpeed > 0;
    const targetTime = canComplete ? distance / effectiveSpeed : Infinity;
    const maxSimTime = canComplete ? targetTime : 20;
    const t = Math.min(rawElapsed, maxSimTime);
    const distA = Number((speedA * t).toFixed(3));
    const distB = Number((speedB * t).toFixed(3));
    const completed = canComplete && rawElapsed >= targetTime - 1e-6;
    const remainingGap = canComplete
      ? Math.max(0, Number((distance - effectiveSpeed * t).toFixed(3)))
      : distance;
    const wholeSeconds = Math.min(24, Math.floor(t + 1e-6));

    // 环形跑道角度 (rad, 顶部 -π/2 起跑)
    const angleA = -Math.PI / 2 + (distA / distance) * Math.PI * 2;
    const angleB = isSame
      ? -Math.PI / 2 + (distB / distance) * Math.PI * 2
      : -Math.PI / 2 - (distB / distance) * Math.PI * 2;

    return {
      motionMode: 'ring',
      modeSpec: mode,
      distance,
      speedA,
      speedB,
      trainLength,
      ringDir,
      effectiveSpeed,
      totalTargetDist: distance,
      targetTime: canComplete ? Number(targetTime.toFixed(3)) : null,
      elapsed: Number(t.toFixed(3)),
      canComplete,
      completed,
      distA,
      distB,
      posA: distA % distance,
      posB: isSame ? (distB % distance) : ((distance - (distB % distance)) % distance),
      angleA,
      angleB,
      remainingGap,
      wholeSeconds,
      formulaText: isSame
        ? (canComplete
          ? `同向套圈路程差 = 1圈(${distance}m)；速度差 = ${speedA} - ${speedB} = ${effectiveSpeed} m/s；套圈时间 = ${Number(targetTime.toFixed(2))} 秒`
          : `同向出发时红车速度(${speedA})需大于蓝车(${speedB})才能套圈追上！`)
        : `背向相遇路程和 = 1圈(${distance}m)；速度和 = ${speedA} + ${speedB} = ${effectiveSpeed} m/s；相遇时间 = ${Number(targetTime.toFixed(2))} 秒`,
    };
  }

  // mode.id === 'bridge' (火车完全过桥：车头上桥 -> 车尾离桥)
  const totalTargetDist = distance + trainLength;
  const effectiveSpeed = speedA;
  const targetTime = totalTargetDist / effectiveSpeed;
  const t = Math.min(rawElapsed, targetTime);
  const nosePos = Number((speedA * t).toFixed(3));
  const tailPos = Number((nosePos - trainLength).toFixed(3));
  const remainingGap = Math.max(0, Number((totalTargetDist - nosePos).toFixed(3)));
  const completed = rawElapsed >= targetTime - 1e-6;
  const noseReachedEnd = nosePos >= distance - 1e-6;
  const wholeSeconds = Math.min(24, Math.floor(t + 1e-6));

  return {
    motionMode: 'bridge',
    modeSpec: mode,
    distance,
    speedA,
    speedB,
    trainLength,
    ringDir,
    effectiveSpeed,
    totalTargetDist,
    targetTime: Number(targetTime.toFixed(3)),
    elapsed: Number(t.toFixed(3)),
    canComplete: true,
    completed,
    distA: nosePos,
    distB: Math.max(0, tailPos),
    posA: nosePos,
    posB: tailPos,
    nosePos,
    tailPos,
    noseReachedEnd,
    remainingGap,
    wholeSeconds,
    formulaText: `完全过桥总路程 = 桥长(${distance}m) + 车长(${trainLength}m) = ${totalTargetDist}m；过桥时间 = ${totalTargetDist} ÷ ${speedA} = ${Number(targetTime.toFixed(2))} 秒`,
  };
}

export function computeMotionChartSeries(model) {
  const maxT = model.canComplete && model.targetTime
    ? Math.max(2, model.targetTime)
    : 12;
  const steps = 24;
  const seriesA = [];
  const seriesB = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = Number(((maxT * i) / steps).toFixed(3));
    if (model.motionMode === 'meet') {
      seriesA.push({ x: t, y: Number((model.speedA * t).toFixed(2)) });
      seriesB.push({ x: t, y: Number((model.distance - model.speedB * t).toFixed(2)) });
    } else if (model.motionMode === 'chase') {
      seriesA.push({ x: t, y: Number((model.speedA * t).toFixed(2)) });
      seriesB.push({ x: t, y: Number((model.distance + model.speedB * t).toFixed(2)) });
    } else if (model.motionMode === 'ring') {
      if (model.ringDir === 'same') {
        seriesA.push({ x: t, y: Number((model.speedA * t).toFixed(2)) });
        seriesB.push({ x: t, y: Number((model.distance + model.speedB * t).toFixed(2)) });
      } else {
        seriesA.push({ x: t, y: Number((model.speedA * t).toFixed(2)) });
        seriesB.push({ x: t, y: Number((model.distance - model.speedB * t).toFixed(2)) });
      }
    } else {
      // bridge: 车头行程线 vs 完全过桥终点线 (桥长 + 车长)
      seriesA.push({ x: t, y: Number((model.speedA * t).toFixed(2)) });
      seriesB.push({ x: t, y: model.totalTargetDist });
    }
  }

  let nowY = model.distA;
  const currentPoint = [{ x: model.elapsed, y: Number(nowY.toFixed(2)) }];

  return {
    maxT,
    seriesA,
    seriesB,
    currentPoint,
  };
}

/* ==========================================================================
   关卡目标验证、星级评分与本地进度清洗
   ========================================================================== */

export function evaluateMission(state, level) {
  if (!level || level.isSandbox || !level.goal) {
    return { passed: false, reason: 'sandbox', feedback: '自由建模沙盒模式，可任意切换三大实验台探究规律！' };
  }

  const g = level.goal;

  // 1. 鸡兔同笼篇章验证
  if (g.bench === 'cage') {
    if (state.bench !== 'cage') {
      return { passed: false, reason: 'wrongBench', feedback: '请切换到「鸡兔同笼实验室」完成本关建模！' };
    }
    const m = computeCageModel({
      archetype: g.archetype,
      totalHeads: state.totalHeads,
      countB: state.countB,
      whistleStep: state.whistleStep,
      targetLegs: g.targetLegs,
    });
    if (m.totalHeads !== g.requiredHeads) {
      return {
        passed: false,
        reason: 'headsMismatch',
        feedback: `请先把总${m.spec.headUnit}数调成题目要求的 ${g.requiredHeads} ${m.spec.headUnit}！`,
      };
    }
    if (m.currentTotal !== g.targetLegs) {
      const diff = g.targetLegs - m.currentTotal;
      const hintDir = diff > 0
        ? `还少 ${diff} ${m.spec.totalUnit}，试试把更多「${m.spec.itemA.name}」替换成「${m.spec.itemB.name}」吧！`
        : `多出了 ${Math.abs(diff)} ${m.spec.totalUnit}，试试减少几${m.spec.headUnit}「${m.spec.itemB.name}」吧！`;
      return {
        passed: false,
        reason: 'legsMismatch',
        feedback: `当前共有 ${m.currentTotal} ${m.spec.totalUnit}，${hintDir}`,
      };
    }
  }

  // 2. 植树与间隔篇章验证
  if (g.bench === 'tree') {
    if (state.bench !== 'tree') {
      return { passed: false, reason: 'wrongBench', feedback: '请切换到「植树与间隔实验室」完成本关建模！' };
    }
    const m = computeTreeModel({
      topology: state.topology,
      totalLength: state.totalLength,
      spacing: state.spacing,
      targetFloor: state.targetFloor,
      sceneTheme: g.sceneTheme || state.sceneTheme,
    });

    if (g.sceneTheme === 'stairs') {
      if (m.targetFloor !== g.requiredFloor) {
        return {
          passed: false,
          reason: 'floorMismatch',
          feedback: '请先把到达楼层调到题目对应的楼层，数清中间有几段楼梯间隔！',
        };
      }
      if (m.spacing !== g.requiredSpacing) {
        return {
          passed: false,
          reason: 'spacingMismatch',
          feedback: '请把每层台阶数调整为题目给出的级数！',
        };
      }
    } else {
      if (m.topology !== g.requiredTopology) {
        return {
          passed: false,
          reason: 'topologyMismatch',
          feedback: '仔细看清题目两端能不能种树（或圆木两头用不用锯、是不是环形封闭），切换正确的间隔模式吧！',
        };
      }
      if (m.totalLength !== g.requiredLength || m.spacing !== g.requiredSpacing) {
        return {
          passed: false,
          reason: 'paramMismatch',
          feedback: '请把总长度与间距滑块调整到与题目条件完全一致，观察画布上的配对关系！',
        };
      }
    }
  }

  // 3. 相遇与追及线段图篇章验证
  if (g.bench === 'motion') {
    if (state.bench !== 'motion') {
      return { passed: false, reason: 'wrongBench', feedback: '请切换到「相遇与追及线段图台」完成本关建模！' };
    }
    if (state.motionMode !== g.requiredMode) {
      return {
        passed: false,
        reason: 'modeMismatch',
        feedback: '请先选择正确的行程模型（相向相遇 / 同向追及 / 环形跑道 / 火车过桥）！',
      };
    }
    if (g.requiredRingDir && state.ringDir !== g.requiredRingDir) {
      return {
        passed: false,
        reason: 'ringDirMismatch',
        feedback: '注意题目是「同向出发套圈」还是「背向出发相遇」，切换跑道方向试试！',
      };
    }
    const m = computeMotionModel({
      motionMode: state.motionMode,
      distance: state.distance,
      speedA: state.speedA,
      speedB: state.speedB,
      trainLength: state.trainLength,
      ringDir: state.ringDir,
      elapsed: state.elapsed,
    });

    if (Math.abs(m.distance - g.requiredDistance) > 0.01) {
      return {
        passed: false,
        reason: 'distanceMismatch',
        feedback: '请把总路程（或初始路程差 / 桥长 / 跑道周长）调成题目给出的数值！',
      };
    }
    if (Math.abs(m.speedA - g.requiredSpeedA) > 0.01) {
      return {
        passed: false,
        reason: 'speedAMismatch',
        feedback: `请把${m.modeSpec.actorA.name}速度调到题目条件对应的数值！`,
      };
    }
    if (g.requiredSpeedB !== undefined && Math.abs(m.speedB - g.requiredSpeedB) > 0.01) {
      return {
        passed: false,
        reason: 'speedBMismatch',
        feedback: `请把${m.modeSpec.actorB.name}速度调到题目条件对应的数值！`,
      };
    }
    if (g.requiredTrainLength !== undefined && Math.abs(m.trainLength - g.requiredTrainLength) > 0.01) {
      return {
        passed: false,
        reason: 'trainLengthMismatch',
        feedback: '别忘了把列车车身长度也调成题目给出的米数哦！',
      };
    }
    if (!m.completed) {
      return {
        passed: false,
        reason: 'notCompletedMotion',
        feedback: '参数已调好！快点击「▶ 继续」或「⏭ 单步+1秒」推进线段图，直到完成相遇/追上/完全过桥！',
      };
    }
  }

  // 4. 建模结论选择题验证（若有）
  if (g.requiredChoice) {
    if (!state.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验模型已经搭对啦！别忘了在下方选出正确的解题结论再提交验证哦！',
      };
    }
    if (state.selectedChoice !== g.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '再仔细对照画布上的线段图配对与 OLED 数字仪表，重新选择正确的答案吧！',
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: '🎉 建模推演完全正确！你用直观图形破解了这道经典应用题！',
  };
}

export function calculateStars(wrongAttempts = 0, hintsUsed = 0) {
  const w = Math.max(0, Math.floor(Number(wrongAttempts) || 0));
  const h = Math.max(0, Math.floor(Number(hintsUsed) || 0));
  if (w === 0 && h === 0) return 3;
  if (w <= 1 && h <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, maxLevel = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Math.floor(Number(v));
    if (Number.isInteger(id) && id >= 1 && id <= maxLevel && Number.isFinite(stars) && stars >= 1) {
      out[id] = Math.min(3, stars);
    }
  }
  return out;
}
