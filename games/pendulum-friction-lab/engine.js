// 摆锤与斜面摩擦实验室 (pendulum-friction-lab) - 纯物理单摆、斜面与摩擦力核心引擎（零 DOM）

export const GRAVITY = 9.81; // m/s²
export const RAMP_LENGTH_M = 1.0; // 标准斜面斜边长度 1.0 m
export const BASE_CART_MASS_KG = 0.5; // 空木块/小车基准质量 0.5 kg (500 g)
export const LOAD_BLOCK_MASS_KG = 0.5; // 每块配重块质量 0.5 kg (500 g)
export const MAX_LOAD_BLOCKS = 4; // 最多叠加 4 块配重
export const ROLLING_FRICTION_DIVISOR = 4.5; // 滚动摩擦系数为滑动摩擦系数的 1 / 4.5

export const PENDULUM_MASSES = [
  { massG: 50, label: '50g 轻铜球', shortLabel: '50g 轻球', radius: 13 },
  { massG: 100, label: '100g 中铜球', shortLabel: '100g 中球', radius: 17 },
  { massG: 200, label: '200g 重铜球', shortLabel: '200g 重球', radius: 22 },
];

export const SURFACES = {
  ice: {
    id: 'ice',
    name: '冰面',
    shortName: '冰面',
    emoji: '🧊',
    mu: 0.06,
    topColor: '#bae6fd',
    bodyColor: '#7dd3fc',
    borderColor: '#0284c7',
    desc: '极其光滑，滑动摩擦力非常小',
  },
  wood: {
    id: 'wood',
    name: '光滑木板',
    shortName: '木板',
    emoji: '🪵',
    mu: 0.22,
    topColor: '#e5b887',
    bodyColor: '#c98e54',
    borderColor: '#854d0e',
    desc: '较平整的实木桌面，摩擦力适中',
  },
  towel: {
    id: 'towel',
    name: '毛巾',
    shortName: '毛巾',
    emoji: '🧶',
    mu: 0.48,
    topColor: '#fda4af',
    bodyColor: '#f43f5e',
    borderColor: '#be123c',
    desc: '纤维蓬松粗糙，对滑动的阻力明显增大',
  },
  sandpaper: {
    id: 'sandpaper',
    name: '粗砂纸',
    shortName: '砂纸',
    emoji: '🪨',
    mu: 0.78,
    topColor: '#a8a29e',
    bodyColor: '#78716c',
    borderColor: '#44403c',
    desc: '满布坚硬粗糙砂粒，摩擦力最大，极易刹停',
  },
};

export const SURFACE_ORDER = ['ice', 'wood', 'towel', 'sandpaper'];

function roundTo(value, decimals = 3) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizePendulumVar(variable) {
  if (variable === 'mass' || variable === 'massG') return 'massG';
  if (variable === 'length' || variable === 'lengthCm') return 'lengthCm';
  if (variable === 'amplitude' || variable === 'amplitudeDeg') return 'amplitudeDeg';
  return String(variable || '');
}

/**
 * 真实单摆物理周期计算（伽利略摆长定律 + 二阶小幅摆角修正）：
 * T = 2π * sqrt((lengthCm / 100) / 9.81) * (1 + θ² / 16)
 * 严格与摆锤质量 massG 无关！
 * lengthCm = 25 cm -> T ≈ 1.00 s；lengthCm = 100 cm -> T ≈ 2.01 s。
 */
export function computePendulumPeriod({ lengthCm = 50, massG = 100, amplitudeDeg = 10 } = {}) {
  const rawL = Number(lengthCm);
  const L = clamp(Number.isFinite(rawL) && rawL > 0 ? rawL : 50, 5, 200);

  const rawM = Number(massG);
  const mass = clamp(Number.isFinite(rawM) && rawM > 0 ? rawM : 100, 10, 500);

  const rawAmp = Number(amplitudeDeg);
  const amp = clamp(Number.isFinite(rawAmp) && rawAmp >= 0 ? rawAmp : 10, 0, 45);
  const theta = (amp * Math.PI) / 180;

  // 严格不引入 mass：等时性与摆锤轻重无关
  const rawPeriod = 2 * Math.PI * Math.sqrt((L / 100) / GRAVITY) * (1 + (theta * theta) / 16);

  return {
    periodSec: roundTo(rawPeriod, 3),
    tenSwingsSec: roundTo(rawPeriod * 10, 2),
    swingsPerMin: roundTo(60 / rawPeriod, 1),
    lengthCm: roundTo(L, 1),
    massG: roundTo(mass, 1),
    amplitudeDeg: roundTo(amp, 1),
  };
}

/**
 * 单摆控制变量法对比校验：
 * 检查两组实验记录 (runA, runB) 是否仅改变了指定变量 variable，
 * 并返回周期是否保持不变或发生显著变化的物理结论。
 */
export function checkControlledPendulumTest(runA, runB, variable = 'massG') {
  const targetVar = normalizePendulumVar(variable);
  if (!runA || !runB || !['lengthCm', 'massG', 'amplitudeDeg'].includes(targetVar)) {
    return {
      valid: false,
      variable: targetVar,
      reason: 'invalid_input',
      changedVars: [],
      periodDiffSec: 0,
      samePeriod: false,
      periodChanged: false,
      periodRatio: 1,
      lengthRatio: 1,
      runA: null,
      runB: null,
    };
  }

  const pA = computePendulumPeriod(runA);
  const pB = computePendulumPeriod(runB);

  const changedVars = [];
  if (Math.abs(pA.lengthCm - pB.lengthCm) > 1e-6) changedVars.push('lengthCm');
  if (Math.abs(pA.massG - pB.massG) > 1e-6) changedVars.push('massG');
  if (Math.abs(pA.amplitudeDeg - pB.amplitudeDeg) > 1e-6) changedVars.push('amplitudeDeg');

  const targetChanged = changedVars.includes(targetVar);
  const othersChanged = changedVars.filter((v) => v !== targetVar);
  const valid = targetChanged && othersChanged.length === 0;

  let reason = 'ok';
  if (!targetChanged) {
    reason = 'target_unchanged';
  } else if (othersChanged.length > 0) {
    reason = 'other_variable_changed';
  }

  const periodDiffSec = roundTo(Math.abs(pB.periodSec - pA.periodSec), 3);
  const samePeriod = periodDiffSec <= 0.01;
  const periodChanged = periodDiffSec >= 0.03;
  const periodRatio = pA.periodSec > 0 ? roundTo(pB.periodSec / pA.periodSec, 3) : 1;
  const lengthRatio = pA.lengthCm > 0 ? roundTo(pB.lengthCm / pA.lengthCm, 3) : 1;

  return {
    valid,
    variable: targetVar,
    reason,
    changedVars,
    periodDiffSec,
    samePeriod,
    periodChanged,
    periodRatio,
    lengthRatio,
    runA: pA,
    runB: pB,
  };
}

/**
 * 计算有效摩擦系数：装上小轮子后由滑动摩擦转为滚动摩擦，有效 μ 除以 4.5。
 */
export function computeEffectiveMu(surfaceId = 'wood', hasWheels = false) {
  const surface = SURFACES[surfaceId] || SURFACES.wood;
  return hasWheels ? surface.mu / ROLLING_FRICTION_DIVISOR : surface.mu;
}

/**
 * 计算木块/小车加配重后的总质量 (kg)。
 */
export function computeCartMassKg(loadBlocks = 0) {
  const raw = Number(loadBlocks);
  const blocks = clamp(Number.isFinite(raw) ? Math.round(raw) : 0, 0, MAX_LOAD_BLOCKS);
  return roundTo(BASE_CART_MASS_KG + blocks * LOAD_BLOCK_MASS_KG, 3);
}

/**
 * 真实斜面下滑 + 水平滑行能量守恒物理引擎：
 * v_bottom = sqrt(2 * g * L_ramp * max(0, sin(a) - muEff * cos(a)))
 * slideDistanceM = v_bottom^2 / (2 * muEff * g)
 * frictionForceN = muEff * mass * g（水平滑行时的动摩擦力，随质量成正比）
 */
export function computeRampRun({
  angleDeg = 30,
  surfaceId = 'wood',
  loadBlocks = 0,
  hasWheels = false,
  rampLengthM = RAMP_LENGTH_M,
} = {}) {
  const surface = SURFACES[surfaceId] || SURFACES.wood;
  const rawAngle = Number(angleDeg);
  const angle = clamp(Number.isFinite(rawAngle) ? rawAngle : 30, 5, 65);
  const rad = (angle * Math.PI) / 180;

  const rawLen = Number(rampLengthM);
  const L = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : RAMP_LENGTH_M;

  const blocks = clamp(Number.isFinite(Number(loadBlocks)) ? Math.round(Number(loadBlocks)) : 0, 0, MAX_LOAD_BLOCKS);
  const massKg = computeCartMassKg(blocks);
  const wheels = Boolean(hasWheels);
  const muEffRaw = computeEffectiveMu(surface.id, wheels);

  const sinA = Math.sin(rad);
  const cosA = Math.cos(rad);
  const netFactor = sinA - muEffRaw * cosA;
  const slidDown = netFactor > 1e-9;

  const vSq = slidDown ? 2 * GRAVITY * L * netFactor : 0;
  const speedMs = slidDown ? Math.sqrt(vSq) : 0;
  const slideDistanceM = slidDown ? vSq / (2 * muEffRaw * GRAVITY) : 0;

  const liftWeightN = massKg * GRAVITY;
  const frictionForceN = muEffRaw * liftWeightN;
  const rampFrictionForceN = muEffRaw * liftWeightN * cosA;
  const uphillForceN = liftWeightN * (sinA + muEffRaw * cosA);
  const forceSavedRatio = liftWeightN > 0 ? 1 - uphillForceN / liftWeightN : 0;

  return {
    slidDown,
    speedMs: roundTo(speedMs, 3),
    slideDistanceM: roundTo(slideDistanceM, 3),
    frictionForceN: roundTo(frictionForceN, 3),
    rampFrictionForceN: roundTo(rampFrictionForceN, 3),
    uphillForceN: roundTo(uphillForceN, 3),
    liftWeightN: roundTo(liftWeightN, 3),
    forceSavedRatio: roundTo(forceSavedRatio, 3),
    muEff: roundTo(muEffRaw, 4),
    massKg,
    angleDeg: roundTo(angle, 1),
    surfaceId: surface.id,
    loadBlocks: blocks,
    hasWheels: wheels,
  };
}

/**
 * 水平弹簧测力计匀速拉动木块：F拉 = Ff = muEff * mass * g。
 */
export function computeDynamometerPull({
  surfaceId = 'wood',
  loadBlocks = 0,
  hasWheels = false,
} = {}) {
  const surface = SURFACES[surfaceId] || SURFACES.wood;
  const blocks = clamp(Number.isFinite(Number(loadBlocks)) ? Math.round(Number(loadBlocks)) : 0, 0, MAX_LOAD_BLOCKS);
  const massKg = computeCartMassKg(blocks);
  const wheels = Boolean(hasWheels);
  const muEffRaw = computeEffectiveMu(surface.id, wheels);
  const normalForceN = massKg * GRAVITY;
  const frictionForceN = muEffRaw * normalForceN;

  return {
    pullForceN: roundTo(frictionForceN, 3),
    frictionForceN: roundTo(frictionForceN, 3),
    normalForceN: roundTo(normalForceN, 3),
    massKg,
    muEff: roundTo(muEffRaw, 4),
    surfaceId: surface.id,
    loadBlocks: blocks,
    hasWheels: wheels,
  };
}

/**
 * 沿斜面向上匀速拉动物体（斜面省力原理）：F上坡 = m * g * (sin θ + muEff * cos θ)。
 */
export function computeUphillPull({
  angleDeg = 25,
  surfaceId = 'wood',
  loadBlocks = 0,
  hasWheels = false,
} = {}) {
  const run = computeRampRun({ angleDeg, surfaceId, loadBlocks, hasWheels });
  return {
    uphillForceN: run.uphillForceN,
    liftWeightN: run.liftWeightN,
    forceSavedN: roundTo(run.liftWeightN - run.uphillForceN, 3),
    forceSavedPct: roundTo(run.forceSavedRatio * 100, 1),
    savesForce: run.uphillForceN < run.liftWeightN,
    muEff: run.muEff,
    massKg: run.massKg,
    angleDeg: run.angleDeg,
    surfaceId: run.surfaceId,
    loadBlocks: run.loadBlocks,
    hasWheels: run.hasWheels,
  };
}

/**
 * 在实验记录数组中寻找满足控制变量法的一对单摆测试。
 */
function findControlledPair(logs, variable, minRatio = 0) {
  if (!Array.isArray(logs) || logs.length < 2) return null;
  for (let i = 0; i < logs.length; i++) {
    for (let j = i + 1; j < logs.length; j++) {
      const check = checkControlledPendulumTest(logs[i], logs[j], variable);
      if (!check.valid) continue;
      if (minRatio > 0 && variable === 'lengthCm') {
        const ratio = Math.max(check.lengthRatio, check.lengthRatio > 0 ? 1 / check.lengthRatio : 0);
        if (ratio < minRatio) continue;
      }
      return check;
    }
  }
  return null;
}

/**
 * 校验实验状态 labState 是否达成关卡 level 的真实探究目标（零参数剧透反馈）。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return {
      passed: false,
      reason: 'invalid',
      feedback: '实验台还在准备中，请再试一次。',
      details: {},
    };
  }

  const goal = level.goal;
  const pendulum = computePendulumPeriod(labState);
  const ramp = computeRampRun(labState);
  const pull = computeDynamometerPull(labState);
  const uphill = computeUphillPull(labState);

  const details = {
    pendulum,
    ramp,
    pull,
    uphill,
    selectedChoice: labState.selectedChoice || '',
  };

  // ==================== 1. 单摆实验任务校验 ====================
  if (goal.controlledPendulumVar) {
    const logs = Array.isArray(labState.pendulumLogs) ? labState.pendulumLogs : [];
    const targetVar = normalizePendulumVar(goal.controlledPendulumVar);
    if (logs.length < 2) {
      return {
        passed: false,
        reason: 'needMoreLogs',
        feedback: '先记录至少 2 组不同条件下的摆动计时数据，再对比规律并验证哦！',
        details,
      };
    }
    const pair = findControlledPair(logs, targetVar, goal.minLengthRatio || 0);
    if (!pair) {
      if (targetVar === 'massG') {
        return {
          passed: false,
          reason: 'uncontrolledMassTest',
          feedback: '做对比实验时要保持“摆绳长度”完全相同，只改变摆锤轻重并记录至少 2 组数据哦！',
          details,
        };
      }
      if (goal.minLengthRatio && goal.minLengthRatio >= 1.9) {
        return {
          passed: false,
          reason: 'needDoubleLength',
          feedback: '请保持摆锤轻重不变，记录一组短摆和一组至少加倍变长的摆长数据，再来对比周期变化吧！',
          details,
        };
      }
      return {
        passed: false,
        reason: 'uncontrolledLengthTest',
        feedback: '请保持摆锤质量不变，分别记录 2 组不同摆绳长度的计时数据来做科学对比吧！',
        details,
      };
    }
    details.controlledPair = pair;
  }

  if (goal.targetPeriodSec !== undefined) {
    const tol = goal.periodToleranceSec || 0.04;
    const diff = pendulum.periodSec - goal.targetPeriodSec;
    if (Math.abs(diff) > tol) {
      const hintDir = diff > 0
        ? '现在摆钟走得偏慢啦（单次摆动超过目标时间），试试把摆绳调短一点让它摆得更快！'
        : '现在摆钟走得偏快啦（单次摆动短于目标时间），试试把摆绳调长一点让它摆得更慢！';
      return {
        passed: false,
        reason: 'periodOffTarget',
        feedback: hintDir,
        details,
      };
    }
  }

  // ==================== 2. 斜面摩擦跑道任务校验 ====================
  if (goal.requireRampLaunched && !labState.rampLaunched) {
    return {
      passed: false,
      reason: 'notLaunched',
      feedback: '还没释放小车/木块滑下斜面哦！先点击“释放滑行”观察实际运动吧！',
      details,
    };
  }

  if (goal.minTestedSurfaces) {
    const tested = new Set(Array.isArray(labState.testedSurfaces) ? labState.testedSurfaces : []);
    if (labState.rampLaunched && labState.surfaceId) tested.add(labState.surfaceId);
    if (tested.size < goal.minTestedSurfaces) {
      return {
        passed: false,
        reason: 'minTestedSurfaces',
        feedback: `至少要在 ${goal.minTestedSurfaces} 种不同材质的跑道上放车滑行对比，再总结规律哦！（目前已测 ${tested.size} 种）`,
        details,
      };
    }
  }

  if (goal.requireBothWheelsTested) {
    const testedW = new Set(Array.isArray(labState.testedWheels) ? labState.testedWheels.map(Boolean) : []);
    if (labState.rampLaunched) testedW.add(Boolean(labState.hasWheels));
    if (!(testedW.has(false) && testedW.has(true))) {
      return {
        passed: false,
        reason: 'needWheelsComparison',
        feedback: '请先分别测试“无轮滑动”和“装上小轮子滚动”两种状态，亲眼对比滑行距离的巨大差别哦！',
        details,
      };
    }
  }

  if (goal.requireHasWheels !== undefined && Boolean(labState.hasWheels) !== Boolean(goal.requireHasWheels)) {
    return {
      passed: false,
      reason: 'wrongWheelsState',
      feedback: goal.requireHasWheels
        ? '别忘了把小轮子装上去并释放测试，体验滚动摩擦的威力！'
        : '这一步需要测试不装轮子的滑动防滑状态哦！',
      details,
    };
  }

  if (Array.isArray(goal.targetZoneM) && goal.targetZoneM.length === 2) {
    const [minM, maxM] = goal.targetZoneM;
    if (!ramp.slidDown) {
      return {
        passed: false,
        reason: 'stuckOnRamp',
        feedback: '摩擦力太大啦，木块卡在斜坡上根本滑不下来！试试调陡斜面、换光滑表面或装上轮子吧！',
        details,
      };
    }
    if (ramp.slideDistanceM < minM) {
      return {
        passed: false,
        reason: 'tooShort',
        feedback: `只滑行了 ${ramp.slideDistanceM.toFixed(2)} m，还没进入绿色着陆区（${minM.toFixed(2)}~${maxM.toFixed(2)} m）！想想怎么让它滑得更远？`,
        details,
      };
    }
    if (ramp.slideDistanceM > maxM) {
      return {
        passed: false,
        reason: 'tooFar',
        feedback: `滑行了 ${ramp.slideDistanceM.toFixed(2)} m，冲过绿色着陆区（${minM.toFixed(2)}~${maxM.toFixed(2)} m）啦！想想怎么减小冲力或增大摩擦？`,
        details,
      };
    }
  }

  // ==================== 3. 弹簧测力计 & 斜面省力校验 ====================
  if (goal.requirePullTested && !labState.pullTested) {
    return {
      passed: false,
      reason: 'pullNotTested',
      feedback: '先点击“弹簧测力计拉动测试”，观察指针读数后再来验证吧！',
      details,
    };
  }

  if (goal.minDistinctLoads) {
    const pullLogs = Array.isArray(labState.pullLogs) ? labState.pullLogs : [];
    const distinctLoads = new Set(pullLogs.map((item) => Number(item.loadBlocks)));
    if (distinctLoads.size < goal.minDistinctLoads) {
      return {
        passed: false,
        reason: 'needMoreLoadTests',
        feedback: `至少要改变配重块数量并完成 ${goal.minDistinctLoads} 组不同的测力计读数，再来对比总结规律哦！`,
        details,
      };
    }
  }

  if (goal.requiredLoadBlocks !== undefined && Number(labState.loadBlocks) !== goal.requiredLoadBlocks) {
    return {
      passed: false,
      reason: 'wrongLoadBlocks',
      feedback: '搬运任务不能偷偷卸掉货物哦！请保持规定配重数量完成省力测试。',
      details,
    };
  }

  if (goal.maxPullForceN !== undefined && pull.pullForceN > goal.maxPullForceN) {
    return {
      passed: false,
      reason: 'pullForceTooHigh',
      feedback: `当前水平匀速拉力为 ${pull.pullForceN.toFixed(2)} N，还是高于 ${goal.maxPullForceN.toFixed(1)} N 的省力目标！试试更换更光滑的表面或装上小轮子吧！`,
      details,
    };
  }

  if (goal.maxUphillForceN !== undefined && uphill.uphillForceN > goal.maxUphillForceN) {
    return {
      passed: false,
      reason: 'uphillForceTooHigh',
      feedback: `当前沿斜面上拉需要 ${uphill.uphillForceN.toFixed(2)} N，还没降到 ${goal.maxUphillForceN.toFixed(1)} N 以下！试试把斜坡调得更平缓、换光滑表面或装上轮子吧！`,
      details,
    };
  }

  // ==================== 4. 综合工程双方案校验（第 12 关） ====================
  if (goal.engineering) {
    if (!labState.engineeringTested) {
      return {
        passed: false,
        reason: 'engineeringNotTested',
        feedback: '先点击“测试双方案”，同时检验左边的斜坡防滑和右边的平地省力搬运效果吧！',
        details,
      };
    }
    const brakeRun = computeRampRun(labState.brakeConfig || {});
    const carryPull = computeDynamometerPull(labState.carryConfig || {});
    details.brakeRun = brakeRun;
    details.carryPull = carryPull;

    if (brakeRun.slideDistanceM > goal.engineering.maxBrakeDistanceM) {
      return {
        passed: false,
        reason: 'brakeFailed',
        feedback: `左边的斜坡防滑方案没刹住哦（滑出了 ${brakeRun.slideDistanceM.toFixed(2)} m）！想稳稳防滑刹停，应该怎么增大摩擦力？`,
        details,
      };
    }
    if (carryPull.pullForceN > goal.engineering.maxCarryForceN) {
      return {
        passed: false,
        reason: 'carryFailed',
        feedback: `右边的平地搬运方案还是太费力啦（需要 ${carryPull.pullForceN.toFixed(2)} N，目标 ≤ ${goal.engineering.maxCarryForceN.toFixed(1)} N）！想想怎么大幅减小摩擦？`,
        details,
      };
    }
  }

  // ==================== 5. 科学结论选择题校验 ====================
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验数据已经很清晰啦！别忘了在下面勾选你发现的科学结论哦！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验操作很棒，但科学结论选偏了一点点哦！再对照刚才的实验数据想一想！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你掌握了隐藏在运动背后的经典力学规律！',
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
