// 杠杆与滑轮实验室 (lever-pulley-lab) - 纯物理杠杆与滑轮核心引擎（零 DOM）

export const BEAM_MIN_POS = 0;
export const BEAM_MAX_POS = 10;
export const DEFAULT_FULCRUM_POS = 5;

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
 * 评估滑轮与滑轮组物理状态（严格遵循理想机械功守恒：F × s = G × h）。
 */
export function evaluatePulley({
  loadN = 12,
  pulleyType = 'fixed',
  liftHeightM = 0,
} = {}) {
  const cfg = PULLEY_CONFIGS[pulleyType] || PULLEY_CONFIGS.fixed;
  const load = Math.max(0, Number.isFinite(Number(loadN)) ? Number(loadN) : 0);
  const height = Math.max(0, Number.isFinite(Number(liftHeightM)) ? Number(liftHeightM) : 0);

  const ropeSegments = cfg.ropeSegments;
  const pullForceN = round4(load / ropeSegments);
  const pullDistanceM = round4(height * ropeSegments);
  const workJ = round4(load * height);
  const pullWorkJ = round4(pullForceN * pullDistanceM);

  return {
    pulleyType: cfg.id,
    name: cfg.name,
    shortName: cfg.shortName,
    ropeSegments,
    fixedWheels: cfg.fixedWheels,
    movableWheels: cfg.movableWheels,
    loadN: round4(load),
    liftHeightM: round4(height),
    pullForceN,
    pullDistanceM,
    directionChanged: cfg.directionChanged,
    pullDir: cfg.pullDir,
    effortSaving: cfg.effortSaving,
    mechanicalAdvantage: ropeSegments,
    workJ,
    pullWorkJ,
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
