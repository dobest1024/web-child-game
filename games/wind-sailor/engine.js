// 风力帆船航海记 - 核心物理与帆船空气动力学引擎

export const NO_GO_ANGLE = 45; // 顶风角（度）：船头与来风方向夹角小于 45 度为禁航区

const AIR_DENSITY = 1.225; // kg/m^3 标准海平面空气密度
const SAIL_AREA = 14.0; // m^2 教学帆船主帆面积
const KNOT_TO_MPS = 0.514444; // 1 节 ≈ 0.5144 m/s
const HULL_DRAG_COEFF = 18.5; // 船体兴波与摩擦阻力系数 (N / (m/s)^2)

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

// 计算来风方向与船头朝向的夹角 (0° 表示正顶风, 180° 表示正顺风, 90° 表示正侧风)
export function calculateApparentWindAngle(shipHeadingDeg, windOriginDeg) {
  // windOriginDeg: 风吹来的方向（如 0° 表示正北风，从北往南吹）
  let diff = Math.abs(shipHeadingDeg - windOriginDeg) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff; // 0°: 直接对着风头冲(顶风); 180°: 顺风
}

// 计算有符号真风角 (-180° ~ +180°)：正值表示风从右舷(Starboard)来，负值表示从左舷(Port)来
export function calculateSignedWindAngle(shipHeadingDeg, windOriginDeg) {
  const raw = ((windOriginDeg - shipHeadingDeg) % 360 + 540) % 360 - 180;
  return raw === -180 ? 180 : raw;
}

// 判定是否在顶风禁航区内
export function isInNoGoZone(shipHeadingDeg, windOriginDeg) {
  const angle = calculateApparentWindAngle(shipHeadingDeg, windOriginDeg);
  return angle < NO_GO_ANGLE;
}

// 计算帆船向前推进力系数 (0 ~ 1.0，保留原关卡物理兼容)
export function calculateThrust(shipHeadingDeg, windOriginDeg, sailTrim = 1) {
  const angle = calculateApparentWindAngle(shipHeadingDeg, windOriginDeg);

  // 1. 顶风禁航区：无升力，帆面剧烈抖动失速
  if (angle < NO_GO_ANGLE) {
    return -0.2; // 倒退阻力
  }

  // 2. 侧风抢风迎风区 (45° ~ 110°): 伯努利机翼升力效应，速度最快！
  if (angle <= 110) {
    const ratio = (angle - NO_GO_ANGLE) / (110 - NO_GO_ANGLE);
    return (0.6 + 0.4 * Math.sin((ratio * Math.PI) / 2)) * sailTrim;
  }

  // 3. 顺风区 (110° ~ 180°): 纯风阻推动
  const downwindRatio = (180 - angle) / 70;
  return (0.7 + 0.15 * downwindRatio) * sailTrim;
}

// 碰撞检测：圆与圆碰撞
export function checkCollision(x1, y1, r1, x2, y2, r2) {
  const dx = x1 - x2;
  const dy = y1 - y2;
  return dx * dx + dy * dy < (r1 + r2) * (r1 + r2);
}

// 判定是否到达终点
export function isAtDestination(shipX, shipY, destX, destY, destRadius = 32) {
  const dx = shipX - destX;
  const dy = y1Diff(shipY, destY);
  return dx * dx + dy * dy <= destRadius * destRadius;
}

function y1Diff(a, b) {
  return a - b;
}

export function calculateStars(timeUsedSec, parTimeSec, crashCount) {
  if (crashCount > 0) return 1;
  if (timeUsedSec <= parTimeSec) return 3;
  if (timeUsedSec <= parTimeSec * 1.5) return 2;
  return 1;
}

export function sanitizeProgress(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const levelNum = Number(k);
    const stars = Number(v);
    if (Number.isInteger(levelNum) && levelNum >= 1 && levelNum <= 100) {
      clean[levelNum] = Math.max(1, Math.min(3, Math.floor(stars) || 1));
    }
  }
  return clean;
}

/* ==========================================================================
   空气动力学、伯努利机翼升力与极速曲线计算引擎
   ========================================================================== */

/**
 * 计算给定真风角 TWA (及可选视风角 AWA) 下的最佳帆面调角 (0° ~ 85°)
 * 物理依据：在迎风与横风段保持迎角 α ≈ 18°~22° 获得伯努利最大升阻比；
 * 正顺风时帆面张开至近垂直于来风 (~85°) 最大化迎风推力。
 */
export function computeOptimalSailAngle(twaDeg, awaDeg = null) {
  const twa = clamp(Math.abs(Number(twaDeg) || 0), 0, 180);
  if (awaDeg !== null && awaDeg !== undefined && Number.isFinite(Number(awaDeg))) {
    const awa = clamp(Math.abs(Number(awaDeg)), 0, 180);
    if (awa <= 22) return 6;
    if (awa >= 158) return round1(clamp(78 + ((awa - 158) / 22) * 7, 78, 85));
    // 迎风与横风段保持最佳伯努利迎角 α ≈ 18°~20°；仅在深度顺风 (>125°) 才逐步张开吃阻推风
    const targetAoA = awa <= 115 ? 19 : 19 + ((awa - 115) / 43) * 58;
    return round1(clamp(awa - targetAoA, 6, 85));
  }

  if (twa <= 30) return 8;
  if (twa <= 45) return round1(8 + ((twa - 30) / 15) * 7);
  if (twa <= 125) {
    return round1(15 + ((twa - 45) / 80) * 43);
  }
  return round1(58 + ((twa - 125) / 55) * 27);
}

/**
 * 伯努利弧形帆面升力系数 Cl 与阻力系数 Cd (随迎角 α 变化)
 * α <= 2°: 帆面抖动失速 (Luffing)
 * α ≈ 16°~22°: 附着流伯努利效应峰值 (高升力、低阻力)
 * α > 32°: 气流分离进入失速，升力下降而压差阻力迅速上升
 * α = 90°: 垂直迎风，纯阻力推动 (Cl = 0, Cd ≈ 1.28)
 */
export function computeBernoulliCoeffs(aoaDeg) {
  const rawAoa = Number(aoaDeg);
  if (!Number.isFinite(rawAoa) || rawAoa <= 2) {
    return {
      cl: 0,
      cd: 0.14,
      luffing: true,
      stalled: false,
      efficiency: 0,
    };
  }

  const a = clamp(rawAoa, 0, 90);
  let cl = 0;
  let cd = 0.14;
  let stalled = false;

  if (a <= 20) {
    // 层流附着区：升力随迎角快速上升至峰值 ~1.48，阻力维持很低
    const t = (a - 2) / 18;
    cl = 1.48 * Math.sin((t * Math.PI) / 2);
    cd = 0.08 + 0.14 * (t * t);
  } else if (a <= 34) {
    // 临界过渡区：升力保持高位后开始缓降
    const t = (a - 20) / 14;
    cl = 1.48 - 0.24 * (t * t);
    cd = 0.22 + 0.26 * t;
    stalled = a > 30;
  } else {
    // 失速至顺风阻推区：升力降至 0，阻力升至 ~1.28
    const t = (a - 34) / 56;
    cl = 1.24 * Math.pow(Math.cos((t * Math.PI) / 2), 1.35);
    cd = 0.48 + 0.8 * Math.pow(Math.sin((t * Math.PI) / 2), 1.15);
    stalled = a < 72;
  }

  const efficiency = clamp(cl / 1.48, 0, 1);
  return {
    cl: round2(cl),
    cd: round2(cd),
    luffing: false,
    stalled,
    efficiency: round2(efficiency),
  };
}

/**
 * 帆船航行姿态与风区分类
 */
export function classifySailingState(twaDeg, keelEnabled = true, isLuffing = false) {
  const twa = clamp(Math.abs(Number(twaDeg) || 0), 0, 180);

  if (twa <= 40) {
    return {
      id: 'no-go',
      label: '🚫 顶风禁航区',
      shortLabel: '禁航区',
      color: '#ef4444',
      advice: '船头正顶来风，帆面抖动失速！请打舵偏离风向至 45° 以上。',
    };
  }
  if (!keelEnabled && twa < 145) {
    return {
      id: 'leeway',
      label: '⚠️ 无龙骨侧漂',
      shortLabel: '侧漂失控',
      color: '#f97316',
      advice: '龙骨已关闭！缺少水下侧向反力，气动侧力把船体大幅推向侧下方。',
    };
  }
  if (isLuffing && twa < 150) {
    return {
      id: 'luffing',
      label: '🚩 帆面抖动失速',
      shortLabel: '抖帆失速',
      color: '#f59e0b',
      advice: '帆角放得太开导致迎角过小，请收紧主帆形成伯努利弧面！',
    };
  }
  if (twa < 75) {
    return {
      id: 'close-hauled',
      label: '⛵ 迎风抢风',
      shortLabel: '迎风抢风',
      color: '#0284c7',
      advice: '伯努利升力与龙骨侧向反力合力向前，可走“之”字折线逆风前行！',
    };
  }
  if (twa <= 122) {
    return {
      id: 'beam-reach',
      label: '🚀 横风高速',
      shortLabel: '横风高速',
      color: '#10b981',
      advice: '黄金横风姿态！视风增强且伯努利升力方向大幅朝前，易创最高航速！',
    };
  }
  if (twa <= 158) {
    return {
      id: 'broad-reach',
      label: '🌊 侧顺风',
      shortLabel: '侧顺风',
      color: '#0d9488',
      advice: '升力与风推共同作用，航行平稳轻快，适当放帆效率更高。',
    };
  }
  return {
    id: 'running',
    label: '🎈 正顺风',
    shortLabel: '顺风',
    color: '#d97706',
    advice: '正顺风主要依靠风阻推动，视风随船速减弱，船速通常低于横风高速区。',
  };
}

/**
 * 内部单步力学求值（给定当前假设船速 boatSpeedMps，计算视风、升力、阻力、龙骨反力与净推力）
 */
function evaluateAeroStep({
  twaDeg,
  windSpeedMps,
  sailAngleDeg,
  sailTrim,
  boatSpeedMps,
  keelEnabled,
  windSide,
}) {
  const twa = clamp(Math.abs(twaDeg), 0, 180);
  const twaRad = degToRad(twa);

  // 船体系坐标：+y 朝船尾，-y 朝船头(前进方向)；+x 朝右舷(Starboard)
  // 真风“吹来”的相对速度矢量（风相对于船的迎面气流）：
  // 船以 boatSpeedMps 向前(-y)运动，产生迎面气流 (+y 方向，大小 boatSpeedMps)
  // 真风从 twa 角吹来，其吹向方向在船体系为：
  //   vx_flow = -windSide * windSpeedMps * sin(twa)
  //   vy_flow = +windSpeedMps * cos(twa) + boatSpeedMps
  const flowX = -windSide * windSpeedMps * Math.sin(twaRad);
  const flowY = windSpeedMps * Math.cos(twaRad) + boatSpeedMps;

  const apparentWindMps = Math.hypot(flowX, flowY);
  const apparentWindKt = apparentWindMps / KNOT_TO_MPS;

  // 视风角 AWA (0° = 正顶风, 180° = 正顺风)
  // 来风方向与船头(-y)的夹角：flowY > 0 表示风从前方吹向后方
  const awaRad = apparentWindMps > 1e-5
    ? Math.atan2(Math.abs(flowX), flowY)
    : twaRad;
  const awaDeg = clamp(radToDeg(awaRad), 0, 180);

  // 确定有效帆角 (0° ~ 90°)
  const optimalSailAngleDeg = computeOptimalSailAngle(twa, awaDeg);
  let effectiveSailDeg;
  if (Number.isFinite(sailAngleDeg)) {
    effectiveSailDeg = clamp(sailAngleDeg, 0, 90);
  } else {
    // 航海模式通过 sailTrim (0.4 ~ 1.0) 微调帆面张角贴合度
    const trimDelta = (1 - clamp(sailTrim, 0.3, 1.0)) * 22;
    effectiveSailDeg = clamp(optimalSailAngleDeg - trimDelta, 4, 88);
  }

  // 几何迎角 α = AWA - 帆角 (帆自然飘向背风侧 -windSide)
  // 当 AWA > 90 且帆角较小时，迎角最大不超过 90°
  const rawAoa = awaDeg - effectiveSailDeg;
  const effectiveAoa = rawAoa <= 0 ? 0 : Math.min(90, rawAoa);

  // 顶风禁航区气动失速抑制因子 (0°~40° 强失速无推进，40°~48° 迅速进入附着流抢风区)
  let noGoPenalty = 1;
  if (twa <= 40) {
    noGoPenalty = 0.06;
  } else if (twa < 48) {
    const t = (twa - 40) / 8;
    noGoPenalty = 0.06 + 0.94 * (t * t * (3 - 2 * t));
  }

  const coeffs = computeBernoulliCoeffs(effectiveAoa);
  const dynamicPressure = 0.5 * AIR_DENSITY * apparentWindMps * apparentWindMps;
  const trimScale = Number.isFinite(sailAngleDeg) ? 1.0 : (0.55 + 0.45 * clamp(sailTrim, 0.3, 1.0));
  const areaEff = SAIL_AREA * trimScale;

  // 升力与阻力大小 (N)
  const liftN = dynamicPressure * areaEff * coeffs.cl * noGoPenalty;
  const dragN = dynamicPressure * areaEff * (coeffs.cd + 0.06); // 包含桅杆与船体风阻

  // 在船体坐标系下分解升力与阻力：
  // 气流流动单位向量 u_flow = (flowX, flowY) / apparentWindMps
  // 阻力 D 沿气流方向 u_flow：
  //   Dx = -windSide * D * sin(awa)
  //   Dy = +D * cos(awa)  (注意：前进方向是 -y，因此前进分量 = -Dy = -D*cos(awa))
  // 升力 L 垂直于气流，指向背风斜前方 (-windSide, -y)：
  //   Lx = -windSide * L * cos(awa)
  //   Ly = -L * sin(awa)  (前进分量 = -Ly = +L*sin(awa) > 0!)
  const sinAwa = Math.sin(awaRad);
  const cosAwa = Math.cos(awaRad);

  const dragVec = {
    x: -windSide * dragN * sinAwa,
    y: dragN * cosAwa,
  };
  const liftVec = {
    x: -windSide * liftN * cosAwa,
    y: -liftN * sinAwa,
  };

  // 气动合力在船体系下的分量
  // forwardDriveN > 0 表示朝船头推进
  const windageDragN = dynamicPressure * 1.45 * Math.max(0, cosAwa);
  const forwardDriveN = liftN * sinAwa - dragN * cosAwa - windageDragN;

  // lateralAeroN: 指向背风侧 (-windSide) 的侧推力大小（正值表示向背风侧推）
  const lateralSignedN = liftVec.x + dragVec.x; // 符号与 -windSide 一致
  const lateralAeroN = Math.abs(lateralSignedN);

  // 龙骨水下侧向反力 (Keel Resistance)
  // 龙骨开启：高效抵消 ~94% 侧向力，几乎不侧漂，将升力转化为前进速度
  // 龙骨关闭：仅剩船壳微弱侧水阻 (~18%)，船体严重横漂，前进效率大跌
  const keelEffectiveness = keelEnabled ? 0.94 : 0.18;
  const keelForceN = lateralAeroN * keelEffectiveness;
  const keelVec = {
    x: -Math.sign(lateralSignedN || -windSide) * keelForceN,
    y: 0,
  };

  const netLateralN = Math.max(0, lateralAeroN - keelForceN);

  // 真实水动力学：大侧向力会引起船体横倾与龙骨诱导阻力（使紧迎风阻力高于横风高速区，极速峰落在 ~95°~105°）
  const keelInducedDragN = lateralAeroN * (keelEnabled ? 0.24 : 0.34);
  // 无龙骨时剧烈横向滑移会破坏船体流线并造成极大横流分离阻力，前进推力锐减
  const leewayLossFactor = keelEnabled ? 1.0 : 0.32;
  const effectiveForwardN = forwardDriveN > 0
    ? Math.max(0, (forwardDriveN - keelInducedDragN) * leewayLossFactor)
    : forwardDriveN;

  return {
    twaDeg: round1(twa),
    awaDeg: round1(awaDeg),
    apparentWindKt: round1(apparentWindKt),
    apparentWindMps,
    sailAngleDeg: round1(effectiveSailDeg),
    optimalSailAngleDeg: round1(optimalSailAngleDeg),
    angleOfAttackDeg: round1(effectiveAoa),
    cl: coeffs.cl,
    cd: coeffs.cd,
    luffing: coeffs.luffing || twa < 38,
    stalled: coeffs.stalled,
    efficiency: coeffs.efficiency,
    liftN: round1(liftN),
    dragN: round1(dragN),
    totalAeroN: round1(Math.hypot(liftN, dragN)),
    forwardDriveN: round1(forwardDriveN),
    lateralAeroN: round1(lateralAeroN),
    keelForceN: round1(keelForceN),
    netThrustN: round1(effectiveForwardN),
    netLateralN: round1(netLateralN),
    inNoGoZone: twa < NO_GO_ANGLE,
    vectors: {
      apparentWind: { x: round2(flowX), y: round2(flowY) },
      lift: { x: round1(liftVec.x), y: round1(liftVec.y) },
      drag: { x: round1(dragVec.x), y: round1(dragVec.y) },
      keel: { x: round1(keelVec.x), y: 0 },
      netThrust: { x: 0, y: round1(-effectiveForwardN) }, // -y 为船头前进方向
    },
  };
}

/**
 * 完整帆船空气动力学受力分解与稳态船速求解器
 * 计算：视风、伯努利升力、气动阻力、龙骨侧向反力、净前进推力、侧漂角与稳态航速
 */
export function computeAeroForces(params = {}) {
  const twaDeg = clamp(Math.abs(Number(params.twaDeg) || 0), 0, 180);
  const windSpeedKt = clamp(Number(params.windSpeedKt ?? 15), 2, 40);
  const windSpeedMps = windSpeedKt * KNOT_TO_MPS;
  const sailAngleDeg = params.sailAngleDeg !== null && params.sailAngleDeg !== undefined && Number.isFinite(Number(params.sailAngleDeg))
    ? clamp(Number(params.sailAngleDeg), 0, 90)
    : null;
  const sailTrim = clamp(Number(params.sailTrim ?? 1.0), 0.3, 1.0);
  const keelEnabled = params.keelEnabled !== false;
  const windSide = params.windSide === -1 ? -1 : 1;

  // 若未指定当前船速，迭代求解稳态平衡航速 (F_forward = HULL_DRAG_COEFF * v^2)
  let boatSpeedMps;
  if (params.boatSpeedKt !== null && params.boatSpeedKt !== undefined && Number.isFinite(Number(params.boatSpeedKt))) {
    boatSpeedMps = Math.max(0, Number(params.boatSpeedKt)) * KNOT_TO_MPS;
  } else {
    boatSpeedMps = twaDeg < 40 ? 0 : windSpeedMps * 0.45;
    for (let i = 0; i < 10; i += 1) {
      const step = evaluateAeroStep({
        twaDeg,
        windSpeedMps,
        sailAngleDeg,
        sailTrim,
        boatSpeedMps,
        keelEnabled,
        windSide,
      });
      const targetSpeed = step.netThrustN > 0
        ? Math.sqrt(step.netThrustN / HULL_DRAG_COEFF)
        : 0;
      boatSpeedMps = boatSpeedMps * 0.45 + targetSpeed * 0.55;
    }
  }

  const finalStep = evaluateAeroStep({
    twaDeg,
    windSpeedMps,
    sailAngleDeg,
    sailTrim,
    boatSpeedMps,
    keelEnabled,
    windSide,
  });

  const forwardSpeedMps = finalStep.netThrustN > 0
    ? Math.sqrt(finalStep.netThrustN / HULL_DRAG_COEFF)
    : 0;
  // 横向水阻系数：龙骨开启很大(几乎不侧漂)，关闭很小(明显横漂)
  const lateralWaterDrag = keelEnabled ? 420 : 28;
  const driftSpeedMps = finalStep.netLateralN > 0
    ? Math.sqrt(finalStep.netLateralN / lateralWaterDrag)
    : 0;

  const forwardSpeedKt = forwardSpeedMps / KNOT_TO_MPS;
  const driftSpeedKt = driftSpeedMps / KNOT_TO_MPS;
  const totalSpeedKt = Math.hypot(forwardSpeedKt, driftSpeedKt);
  const leewayDeg = (forwardSpeedKt > 0.05 || driftSpeedKt > 0.05)
    ? radToDeg(Math.atan2(driftSpeedKt, Math.max(0.05, forwardSpeedKt)))
    : 0;

  const hullDragN = HULL_DRAG_COEFF * forwardSpeedMps * forwardSpeedMps;
  const vmgUpwindKt = forwardSpeedKt * Math.cos(degToRad(twaDeg));
  const regime = classifySailingState(twaDeg, keelEnabled, finalStep.luffing);

  return {
    ...finalStep,
    windSpeedKt: round1(windSpeedKt),
    keelEnabled,
    windSide,
    hullDragN: round1(hullDragN),
    boatSpeedKt: round1(forwardSpeedKt),
    forwardSpeedKt: round1(forwardSpeedKt),
    driftSpeedKt: round1(driftSpeedKt),
    totalSpeedKt: round1(totalSpeedKt),
    leewayDeg: round1(leewayDeg),
    vmgUpwindKt: round1(vmgUpwindKt),
    regime,
  };
}

/**
 * 计算帆船极速曲线 (Polar Speed vs. True Wind Angle 0°~180°)
 * 揭示：0°~40° 顶风禁航区、~90°~115° 横风高速峰值区、180° 顺风速度回落
 */
export function computePolarSpeedCurve(options = {}) {
  const windSpeedKt = clamp(Number(options.windSpeedKt ?? 15), 2, 40);
  const sailTrim = clamp(Number(options.sailTrim ?? 1.0), 0.3, 1.0);
  const sailAngleDeg = options.sailAngleDeg !== null && options.sailAngleDeg !== undefined && Number.isFinite(Number(options.sailAngleDeg))
    ? clamp(Number(options.sailAngleDeg), 0, 90)
    : null;
  const keelEnabled = options.keelEnabled !== false;
  const stepDeg = clamp(Math.round(Number(options.stepDeg ?? 5)), 1, 15);

  const points = [];
  let peak = { twa: 0, speedKt: 0 };

  for (let twa = 0; twa <= 180; twa += stepDeg) {
    const res = computeAeroForces({
      twaDeg: twa,
      windSpeedKt,
      sailAngleDeg,
      sailTrim,
      keelEnabled,
    });
    const pt = {
      twa,
      speedKt: res.boatSpeedKt,
      liftN: res.liftN,
      dragN: res.dragN,
      keelForceN: res.keelForceN,
      netThrustN: res.netThrustN,
      optimalSailAngleDeg: res.optimalSailAngleDeg,
      inNoGoZone: res.inNoGoZone,
      regimeId: res.regime.id,
    };
    points.push(pt);
    if (pt.speedKt > peak.speedKt) {
      peak = { twa: pt.twa, speedKt: pt.speedKt };
    }
  }

  if (points[points.length - 1]?.twa !== 180) {
    const res = computeAeroForces({
      twaDeg: 180,
      windSpeedKt,
      sailAngleDeg,
      sailTrim,
      keelEnabled,
    });
    points.push({
      twa: 180,
      speedKt: res.boatSpeedKt,
      liftN: res.liftN,
      dragN: res.dragN,
      keelForceN: res.keelForceN,
      netThrustN: res.netThrustN,
      optimalSailAngleDeg: res.optimalSailAngleDeg,
      inNoGoZone: res.inNoGoZone,
      regimeId: res.regime.id,
    });
  }

  const downwindPt = points[points.length - 1];
  return {
    windSpeedKt,
    keelEnabled,
    noGoLimitDeg: NO_GO_ANGLE,
    points,
    peak,
    downwindSpeedKt: downwindPt ? downwindPt.speedKt : 0,
  };
}

/**
 * 局部风速流场探针采样（用于 CanvasProbe 拖动测量伯努利背风加速/迎风减速压差）
 * dx, dy: 探针相对于帆面中点的偏移（归一化到帆长尺度：[-2, +2]，已在船体系中旋转对齐）
 *   x > 0 表示船的右舷(Starboard)，y < 0 表示船头前方
 */
export function sampleAirflowField(relX, relY, aeroState) {
  const baseKt = Math.max(1, Number(aeroState?.apparentWindKt ?? aeroState?.windSpeedKt ?? 12));
  const twaDeg = clamp(Math.abs(Number(aeroState?.twaDeg ?? 90)), 0, 180);
  const cl = Number(aeroState?.cl ?? 0);
  const sailAngleDeg = clamp(Number(aeroState?.sailAngleDeg ?? 30), 0, 90);
  const windSide = aeroState?.windSide === -1 ? -1 : 1;

  // 帆弦向量（从桅杆指向帆尾，偏向背风侧 -windSide）
  const sailRad = degToRad(sailAngleDeg);
  const chordX = -windSide * Math.sin(sailRad);
  const chordY = Math.cos(sailRad);

  // 帆面法向（指向凸面背风外侧：即产生低气压加速的一侧，靠前/背风方向）
  // chord = (-windSide * sin, cos) -> 旋转 90° 朝前外侧：(-windSide * cos, -sin)
  const leeNormalX = -windSide * Math.cos(sailRad);
  const leeNormalY = -Math.sin(sailRad);

  // 探针在帆面局部坐标系下的投影：along (沿帆弦) 与 across (>0 在背风凸面外侧，<0 在迎风凹面内侧)
  const along = relX * chordX + relY * chordY;
  const across = relX * leeNormalX + relY * leeNormalY;

  // 距离帆面有效气动影响区的衰减高斯核
  const nearAlong = Math.exp(-Math.pow(along / 0.95, 2));
  const nearAcross = Math.exp(-Math.pow(across / 0.72, 2));
  const proximity = nearAlong * nearAcross;

  let speedMultiplier = 1.0;
  let zoneLabel = '自由风流区';
  let zoneType = 'free';
  let accent = '#38bdf8';

  if (aeroState?.inNoGoZone || aeroState?.luffing) {
    // 禁航区或抖帆失速：帆周围出现紊流减速
    if (proximity > 0.28) {
      speedMultiplier = 0.72 + 0.14 * Math.sin((relX + relY) * 6);
      zoneLabel = '紊流抖帆失速区';
      zoneType = 'stall';
      accent = '#f87171';
    }
  } else if (twaDeg > 155) {
    // 正顺风：帆前(背风侧)形成低压尾涡，帆后(迎风侧)形成高压阻滞区
    if (proximity > 0.22) {
      if (across > 0.05) {
        speedMultiplier = 1 - 0.38 * proximity;
        zoneLabel = '帆前尾涡区 (顺风遮蔽)';
        zoneType = 'wake';
        accent = '#94a3b8';
      } else {
        speedMultiplier = 1 - 0.32 * proximity;
        zoneLabel = '迎风阻推高压区';
        zoneType = 'windward';
        accent = '#fbbf24';
      }
    }
  } else if (proximity > 0.18 && cl > 0.15) {
    // 伯努利机翼效应区间！
    const liftStrength = clamp(cl / 1.48, 0, 1);
    if (across >= 0) {
      // 背风凸面外侧：流线挤密、流速显著加快、静压降低！
      speedMultiplier = 1 + 0.58 * liftStrength * proximity;
      zoneLabel = '背风凸面 · 高速低压区';
      zoneType = 'leeward';
      accent = '#22d3ee';
    } else {
      // 迎风凹面内侧：气流受阻变慢、静压升高！
      speedMultiplier = 1 - 0.34 * liftStrength * proximity;
      zoneLabel = '迎风凹面 · 慢速高压区';
      zoneType = 'windward';
      accent = '#fbbf24';
    }
  }

  const localWindKt = round1(Math.max(0.5, baseKt * speedMultiplier));
  const vLocal = localWindKt * KNOT_TO_MPS;
  const vBase = baseKt * KNOT_TO_MPS;
  // 伯努利方程：P_local - P_0 = 0.5 * ρ * (v_0^2 - v_local^2)
  const pressureDeltaPa = round1(0.5 * AIR_DENSITY * (vBase * vBase - vLocal * vLocal));

  return {
    localWindKt,
    baseWindKt: round1(baseKt),
    speedRatio: round2(localWindKt / baseKt),
    pressureDeltaPa,
    zoneLabel,
    zoneType,
    accent,
    twaDeg: round1(twaDeg),
    efficiencyPct: Math.round(clamp(Number(aeroState?.efficiency ?? 0), 0, 1) * 100),
  };
}
