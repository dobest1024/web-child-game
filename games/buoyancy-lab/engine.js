// 浮沉与密度实验室 (buoyancy-lab) - 纯物理阿基米德浮力与密度核心引擎（零 DOM）

export const GRAVITY = 9.8; // m/s²
export const MARBLE_MASS_G = 12; // 每颗玻璃弹珠质量 12 g
export const CLAY_MASS_G = 80; // 橡皮泥总质量恒定 80 g
export const CLAY_SOLID_VOLUME_CM3 = 50; // 实心橡皮泥体积 50 cm³ (密度 1.60 g/cm³)
export const BASE_WATER_ML = 300; // 水箱初始液面刻度 300 mL
export const SUSPEND_TOLERANCE = 0.01; // 悬浮密度容差 (g/cm³)
export const MAX_SALT_SPOONS = 7; // 饱和上限对应 1.25 g/cm³

export const LIQUIDS = {
  oil: {
    id: 'oil',
    name: '食用油',
    shortName: '油',
    emoji: '🌻',
    density: 0.82,
    color: 'rgba(245, 194, 66, 0.78)',
    deepColor: 'rgba(217, 155, 28, 0.86)',
    surfaceColor: '#fde68a',
    desc: '密度比水小，会浮在清水上面',
  },
  water: {
    id: 'water',
    name: '淡水',
    shortName: '清水',
    emoji: '💧',
    density: 1.00,
    color: 'rgba(56, 189, 248, 0.62)',
    deepColor: 'rgba(2, 132, 199, 0.78)',
    surfaceColor: '#bae6fd',
    desc: '标准清水，密度约为 1.00 g/cm³',
  },
  saltwater: {
    id: 'saltwater',
    name: '盐水',
    shortName: '盐水',
    emoji: '🧂',
    density: 1.20, // 密度塔默认浓盐水；单液实验箱由加盐勺数动态计算 1.00..1.25
    minDensity: 1.00,
    maxDensity: 1.25,
    color: 'rgba(20, 184, 166, 0.68)',
    deepColor: 'rgba(13, 148, 136, 0.84)',
    surfaceColor: '#99f6e4',
    desc: '加盐溶解越多，密度越大（最高约 1.25 g/cm³）',
  },
  honey: {
    id: 'honey',
    name: '蜂蜜',
    shortName: '蜂蜜',
    emoji: '🍯',
    density: 1.42,
    color: 'rgba(217, 119, 6, 0.86)',
    deepColor: 'rgba(146, 64, 14, 0.94)',
    surfaceColor: '#fcd34d',
    desc: '黏稠浓厚，密度高达 1.42 g/cm³',
  },
};

export const DEFAULT_TOWER_LAYERS = ['oil', 'water', 'saltwater', 'honey'];

export const OBJECTS = {
  foam: {
    id: 'foam',
    name: '泡沫块',
    emoji: '🧽',
    density: 0.18,
    massG: 18,
    volumeCm3: 100,
    color: '#f8fafc',
    stroke: '#94a3b8',
    desc: '内部充满微小气泡，非常轻盈',
  },
  wood: {
    id: 'wood',
    name: '木块',
    emoji: '🪵',
    density: 0.65,
    massG: 65,
    volumeCm3: 100,
    color: '#c0844e',
    stroke: '#7c4a1d',
    desc: '干燥木块密度比水小，易浮在水面',
  },
  ice: {
    id: 'ice',
    name: '冰块',
    emoji: '🧊',
    density: 0.92,
    massG: 92,
    volumeCm3: 100,
    color: '#bae6fd',
    stroke: '#0284c7',
    desc: '密度略小于水，漂浮时大部分浸在水下',
  },
  egg: {
    id: 'egg',
    name: '生鸡蛋',
    emoji: '🥚',
    density: 1.08,
    massG: 54,
    volumeCm3: 50,
    color: '#fde6c4',
    stroke: '#c2956b',
    desc: '密度略大于清水，在淡水中沉底，在浓盐水中浮起',
  },
  clayBall: {
    id: 'clayBall',
    name: '实心橡皮泥球',
    emoji: '🟠',
    density: 1.60,
    massG: CLAY_MASS_G,
    volumeCm3: CLAY_SOLID_VOLUME_CM3,
    color: '#ea580c',
    stroke: '#9a3412',
    desc: '揉成实心球时排开水量很少，会迅速沉底',
  },
  clayBoat: {
    id: 'clayBoat',
    name: '空心橡皮泥船',
    emoji: '⛵',
    density: 0.44,
    massG: CLAY_MASS_G,
    volumeCm3: 180,
    color: '#ea580c',
    stroke: '#9a3412',
    isMoldable: true,
    desc: '同样重量的橡皮泥捏成空心船，排开体积大大增加',
  },
  stone: {
    id: 'stone',
    name: '小石头',
    emoji: '🪨',
    density: 2.50,
    massG: 100,
    volumeCm3: 40,
    color: '#64748b',
    stroke: '#334155',
    desc: '质地致密，密度远大于常见液体',
  },
  iron: {
    id: 'iron',
    name: '铁块',
    emoji: '🧲',
    density: 7.80,
    massG: 195,
    volumeCm3: 25,
    color: '#475569',
    stroke: '#1e293b',
    desc: '体积虽小却很重，密度高达 7.80 g/cm³',
  },
};

export const STATE_LABELS = {
  float: { id: 'float', label: '漂浮', badge: '🎈 漂浮', desc: '物体浮出液面，排开液体重量等于物体重力' },
  suspend: { id: 'suspend', label: '悬浮', badge: '⚖️ 悬浮', desc: '物体完全浸没并稳稳停在液体中间' },
  sink: { id: 'sink', label: '沉底', badge: '⬇️ 沉底', desc: '重力大于最大浮力，物体沉至容器底部' },
};

function roundTo(value, decimals = 3) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * 根据加入盐的勺数动态计算盐水密度：
 * density = 1.00 + saltSpoons * 0.04，范围 [1.00, 1.25] g/cm³。
 */
export function computeSaltWaterDensity(spoons = 0) {
  const n = Number(spoons);
  if (!Number.isFinite(n) || n <= 0) return 1.00;
  return Math.min(1.25, roundTo(1.00 + n * 0.04, 2));
}

/**
 * 根据当前液体类型与加盐勺数返回实际液体密度 (g/cm³)。
 */
export function getLiquidDensity(liquidId = 'water', saltSpoons = 0) {
  if (liquidId === 'saltwater') {
    return computeSaltWaterDensity(saltSpoons);
  }
  const liq = LIQUIDS[liquidId] || LIQUIDS.water;
  return liq.density;
}

/**
 * 根据橡皮泥造型度 boatShape (0..100) 计算空心船体的排水体积 (cm³)：
 * 0 -> 50 cm³ (实心圆球，密度 1.60 g/cm³)
 * 50 -> 125 cm³ (小碗，可轻松载 3 颗弹珠)
 * 100 -> 200 cm³ (深舱大船，可浮载 8~9 颗弹珠，超载 11 颗则下沉)
 */
export function computeClayHullVolume(boatShape = 0) {
  const raw = Number(boatShape);
  const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
  return roundTo(CLAY_SOLID_VOLUME_CM3 + clamped * 1.5, 1);
}

/**
 * 获取橡皮泥造型阶段文字描述。
 */
export function getClayShapeStage(boatShape = 0) {
  const s = Math.max(0, Math.min(100, Number(boatShape) || 0));
  if (s < 15) return { id: 'ball', label: '实心圆球' };
  if (s < 35) return { id: 'dish', label: '浅泥碟' };
  if (s < 60) return { id: 'bowl', label: '空心小碗' };
  if (s < 85) return { id: 'boat', label: '宽底小船' };
  return { id: 'ship', label: '深舱大船' };
}

/**
 * 构造指定造型度下的橡皮泥船物理对象，质量恒为 80 g，体积随造型变化。
 */
export function createClayBoatObject(boatShape = 60) {
  const hullVolume = computeClayHullVolume(boatShape);
  return {
    ...OBJECTS.clayBoat,
    massG: CLAY_MASS_G,
    volumeCm3: hullVolume,
    hullVolume,
    density: roundTo(CLAY_MASS_G / hullVolume, 3),
    boatShape: Math.max(0, Math.min(100, Number(boatShape) || 0)),
    shapeStage: getClayShapeStage(boatShape),
  };
}

/**
 * 阿基米德浮力核心计算：
 * @param {object|string} obj - OBJECTS 中的对象（或对象 ID，或自定义 { massG, volumeCm3, hullVolume, density }）
 * @param {number} fluidDensity - 液体密度 (g/cm³)
 * @param {number} extraCargoG - 额外载重质量 (g)，如玻璃弹珠总重
 * @returns {{
 *   weightN: number,
 *   maxBuoyancyN: number,
 *   actualBuoyancyN: number,
 *   submergedRatio: number,
 *   state: 'float' | 'suspend' | 'sink',
 *   displacedMl: number,
 *   effectiveDensity: number,
 *   totalMassG: number,
 *   volumeCm3: number,
 * }}
 */
export function computeBuoyancy(obj, fluidDensity = 1.00, extraCargoG = 0) {
  const resolved = typeof obj === 'string' ? OBJECTS[obj] : obj;
  const rhoFluid = Number.isFinite(Number(fluidDensity)) && Number(fluidDensity) > 0
    ? Number(fluidDensity)
    : 1.00;
  const cargo = Number.isFinite(Number(extraCargoG)) && Number(extraCargoG) > 0
    ? Number(extraCargoG)
    : 0;

  if (!resolved) {
    return {
      weightN: 0,
      maxBuoyancyN: 0,
      actualBuoyancyN: 0,
      submergedRatio: 0,
      state: 'float',
      displacedMl: 0,
      effectiveDensity: 0,
      totalMassG: 0,
      volumeCm3: 0,
    };
  }

  const volumeCm3 = Number.isFinite(Number(resolved.hullVolume)) && Number(resolved.hullVolume) > 0
    ? Number(resolved.hullVolume)
    : (Number.isFinite(Number(resolved.volumeCm3)) && Number(resolved.volumeCm3) > 0
      ? Number(resolved.volumeCm3)
      : 100);

  const baseMassG = Number.isFinite(Number(resolved.massG)) && Number(resolved.massG) > 0
    ? Number(resolved.massG)
    : volumeCm3 * (Number(resolved.density) || 1.0);

  const totalMassG = baseMassG + cargo;
  const effectiveDensity = totalMassG / volumeCm3;

  // F_G = m * g (kg * m/s²), F_浮max = ρ_液 * V * g
  const weightN = (totalMassG / 1000) * GRAVITY;
  const maxBuoyancyN = ((rhoFluid * volumeCm3) / 1000) * GRAVITY;

  let state = 'float';
  if (Math.abs(effectiveDensity - rhoFluid) <= SUSPEND_TOLERANCE) {
    state = 'suspend';
  } else if (effectiveDensity < rhoFluid) {
    state = 'float';
  } else {
    state = 'sink';
  }

  const submergedRatio = state === 'float'
    ? Math.max(0, Math.min(1, effectiveDensity / rhoFluid))
    : 1;

  const displacedMl = volumeCm3 * submergedRatio;
  const actualBuoyancyN = state === 'sink' ? maxBuoyancyN : weightN;

  return {
    weightN: roundTo(weightN, 3),
    maxBuoyancyN: roundTo(maxBuoyancyN, 3),
    actualBuoyancyN: roundTo(actualBuoyancyN, 3),
    submergedRatio: roundTo(submergedRatio, 3),
    state,
    displacedMl: roundTo(displacedMl, 1),
    effectiveDensity: roundTo(effectiveDensity, 3),
    totalMassG: roundTo(totalMassG, 1),
    volumeCm3: roundTo(volumeCm3, 1),
  };
}

/**
 * 获取按密度升序排列（从顶层到底层）的液体层数组。
 */
export function getSortedTowerLayers(layerIds = DEFAULT_TOWER_LAYERS) {
  const unique = Array.from(new Set(Array.isArray(layerIds) ? layerIds : DEFAULT_TOWER_LAYERS))
    .filter((id) => Boolean(LIQUIDS[id]));
  return unique
    .map((id) => LIQUIDS[id])
    .sort((a, b) => a.density - b.density);
}

/**
 * 预测指定密度的物体在多层密度彩虹塔中最终停留在哪一层。
 * 默认 4 层密度塔：油 (0.82) / 清水 (1.00) / 浓盐水 (1.20) / 蜂蜜 (1.42)。
 * 返回：{ layerId, label, restingLayer, aboveLayer, belowLayer, position, layerIndex, normalizedY }
 */
export function computeLiquidColumnLayer(objDensity, layerIds = DEFAULT_TOWER_LAYERS) {
  const rho = Number(objDensity);
  const layers = getSortedTowerLayers(layerIds);
  if (!Number.isFinite(rho) || layers.length === 0) {
    return {
      layerId: 'empty',
      label: '空量筒底部',
      restingLayer: 'bottom',
      aboveLayer: null,
      belowLayer: null,
      position: 'bottom',
      layerIndex: 0,
      normalizedY: 1,
    };
  }

  const n = layers.length;
  for (let i = 0; i < n; i++) {
    const layer = layers[i];
    if (rho < layer.density - SUSPEND_TOLERANCE) {
      if (i === 0) {
        return {
          layerId: `${layer.id}_surface`,
          label: `浮在${layer.name}最顶层`,
          restingLayer: layer.id,
          aboveLayer: null,
          belowLayer: layer.id,
          position: 'surface',
          layerIndex: 0,
          normalizedY: 0,
        };
      }
      const prev = layers[i - 1];
      return {
        layerId: `${prev.id}_${layer.id}`,
        label: `停在${prev.shortName}与${layer.shortName}交界处`,
        restingLayer: layer.id,
        aboveLayer: prev.id,
        belowLayer: layer.id,
        position: 'interface',
        layerIndex: i,
        normalizedY: roundTo(i / n, 3),
      };
    }
    if (Math.abs(rho - layer.density) <= SUSPEND_TOLERANCE) {
      return {
        layerId: `${layer.id}_inside`,
        label: `悬浮在${layer.name}层中间`,
        restingLayer: layer.id,
        aboveLayer: i > 0 ? layers[i - 1].id : null,
        belowLayer: layer.id,
        position: 'inside',
        layerIndex: i,
        normalizedY: roundTo((i + 0.5) / n, 3),
      };
    }
  }

  const bottomLayer = layers[n - 1];
  return {
    layerId: 'bottom',
    label: `沉在${bottomLayer.name}最底部`,
    restingLayer: 'bottom',
    aboveLayer: bottomLayer.id,
    belowLayer: null,
    position: 'bottom',
    layerIndex: n,
    normalizedY: 1,
  };
}

/**
 * 解析当前实验状态对应的活动物体及物理参数。
 */
export function resolveLabObject(labState) {
  const id = labState?.activeObject;
  if (!id) return null;
  if (id === 'clayBoat') {
    const shape = labState.boatShape !== undefined ? labState.boatShape : 60;
    return createClayBoatObject(shape);
  }
  return OBJECTS[id] ? { ...OBJECTS[id] } : null;
}

/**
 * 计算实验箱当前的完整物理快照。
 */
export function computeLabSnapshot(labState) {
  const liquidId = labState?.liquid || 'water';
  const saltSpoons = Math.max(0, Number(labState?.saltSpoons) || 0);
  const fluidDensity = getLiquidDensity(liquidId, saltSpoons);
  const obj = resolveLabObject(labState);
  const marbleCount = obj?.id === 'clayBoat' ? Math.max(0, Math.floor(Number(labState?.marbleCount) || 0)) : 0;
  const extraCargoG = marbleCount * MARBLE_MASS_G;
  const buoyancy = obj ? computeBuoyancy(obj, fluidDensity, extraCargoG) : null;
  const waterLevelMl = roundTo(BASE_WATER_ML + (buoyancy ? buoyancy.displacedMl : 0), 1);

  const towerLiquids = Array.isArray(labState?.towerLiquids) ? labState.towerLiquids : [];
  const towerLayer = obj && towerLiquids.length > 0
    ? computeLiquidColumnLayer(buoyancy.effectiveDensity, towerLiquids)
    : null;

  return {
    liquidId,
    saltSpoons,
    fluidDensity,
    object: obj,
    marbleCount,
    extraCargoG,
    buoyancy,
    waterLevelMl,
    towerLiquids,
    towerLayer,
  };
}

/**
 * 校验实验状态 labState 是否达成关卡 level 的真实实验目标（零参数剧透反馈）。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验台还在准备中，请再试一次。', details: {} };
  }

  const goal = level.goal;
  const snapshot = computeLabSnapshot(labState);
  const tested = Array.from(new Set([
    ...(Array.isArray(labState.testedObjects) ? labState.testedObjects : []),
    ...(labState.activeObject ? [labState.activeObject] : []),
  ]));

  const details = {
    ...snapshot,
    testedObjects: tested,
    selectedChoice: labState.selectedChoice || '',
  };

  // 1. 密度塔液体检查
  if (Array.isArray(goal.requiredTowerLiquids) && goal.requiredTowerLiquids.length > 0) {
    const missing = goal.requiredTowerLiquids.filter((id) => !snapshot.towerLiquids.includes(id));
    if (missing.length > 0) {
      const names = missing.map((id) => LIQUIDS[id]?.name || id).join('、');
      return {
        passed: false,
        reason: 'towerIncomplete',
        feedback: `密度塔还差液体没有倒入哦！快把 ${names} 也倒进量筒看看分层变化吧！`,
        details,
      };
    }
  }

  // 2. 实验对象探索次数检查（避免不实验就瞎猜）
  if (goal.minTestedCount && tested.length < goal.minTestedCount) {
    return {
      passed: false,
      reason: 'minTestedCount',
      feedback: `至少要把 ${goal.minTestedCount} 种不同的物体放进水里对比观察后再验证哦！`,
      details,
    };
  }

  if (goal.minTestedFloat || goal.minTestedSink) {
    let floatCount = 0;
    let sinkCount = 0;
    for (const id of tested) {
      const o = OBJECTS[id];
      if (!o) continue;
      const b = computeBuoyancy(o, snapshot.fluidDensity, 0);
      if (b.state === 'float') floatCount++;
      if (b.state === 'sink') sinkCount++;
    }
    if (goal.minTestedFloat && floatCount < goal.minTestedFloat) {
      return {
        passed: false,
        reason: 'minTestedFloat',
        feedback: '你还没有把能浮起来的物体放进水里观察过哦，多试几种托盘里的物体吧！',
        details,
      };
    }
    if (goal.minTestedSink && sinkCount < goal.minTestedSink) {
      return {
        passed: false,
        reason: 'minTestedSink',
        feedback: '你还没有把会沉底的物体放进水里对比过哦，再挑几种放进去看看！',
        details,
      };
    }
  }

  if (Array.isArray(goal.requiredTestedObjects) && goal.requiredTestedObjects.length > 0) {
    const missing = goal.requiredTestedObjects.filter((id) => !tested.includes(id));
    if (missing.length > 0) {
      const names = missing.map((id) => OBJECTS[id]?.name || id).join('、');
      return {
        passed: false,
        reason: 'requiredTestedObjects',
        feedback: `还没把 ${names} 放进水箱做对比实验哦，动手放进去观察水位变化吧！`,
        details,
      };
    }
  }

  // 3. 液体类型检查
  if (goal.requiredLiquid && snapshot.liquidId !== goal.requiredLiquid) {
    return {
      passed: false,
      reason: 'requiredLiquid',
      feedback: '再换一种不同密度的液体试试，看看物体的浮沉会不会反转！',
      details,
    };
  }

  // 4. 当前活动物体检查
  if (goal.requiredActiveObject && labState.activeObject !== goal.requiredActiveObject) {
    if (!labState.activeObject) {
      return {
        passed: false,
        reason: 'noActiveObject',
        feedback: '容器里还是空的哦！先把需要验证的物体放进去观察吧！',
        details,
      };
    }
    return {
      passed: false,
      reason: 'wrongActiveObject',
      feedback: '现在留在水箱里的物体还不是最符合目标的那一个，仔细比较水位刻度或浸入深浅再换换看！',
      details,
    };
  }

  // 5. 浮沉状态检查
  if (goal.targetState) {
    if (!snapshot.buoyancy) {
      return {
        passed: false,
        reason: 'noActiveObject',
        feedback: '先把物体放入水箱中再进行验证哦！',
        details,
      };
    }
    const actual = snapshot.buoyancy.state;
    if (actual !== goal.targetState) {
      if (goal.targetState === 'float') {
        if (labState.activeObject === 'egg' && snapshot.liquidId === 'saltwater') {
          if (actual === 'suspend') {
            return {
              passed: false,
              reason: 'targetState',
              feedback: '哇！鸡蛋已经稳稳悬浮在水中啦！想让它浮出水面，还需要继续增加盐水密度哦！',
              details,
            };
          }
          return {
            passed: false,
            reason: 'targetState',
            feedback: '鸡蛋还在水底呢！继续往水里加盐，增大液体密度来产生更大的浮力吧！',
            details,
          };
        }
        if (labState.activeObject === 'clayBoat') {
          return {
            passed: false,
            reason: 'targetState',
            feedback: snapshot.marbleCount > 0
              ? '哎呀，小船载重后沉进水里啦！试着把橡皮泥船捏得更宽更深，增大排水体积！'
              : '橡皮泥还沉在水底呢！把实心泥球往空心大船方向揉捏，增加排开水的空间！',
            details,
          };
        }
        return {
          passed: false,
          reason: 'targetState',
          feedback: `当前物体处于“${STATE_LABELS[actual].label}”状态，还没有浮起来哦！`,
          details,
        };
      }
      if (goal.targetState === 'suspend') {
        const msg = actual === 'float'
          ? '现在盐水太浓啦，鸡蛋浮在水面上！试着加点清水稀释，让鸡蛋慢慢降回水中悬浮吧！'
          : '现在盐水还太淡，鸡蛋沉在杯底啦！试着轻轻加一点盐，让鸡蛋刚好停在水中央！';
        return { passed: false, reason: 'targetState', feedback: msg, details };
      }
      if (goal.targetState === 'sink') {
        return {
          passed: false,
          reason: 'targetState',
          feedback: '物体还浮在液面上呢！试试换一种密度更小的液体，看看它会不会沉下去！',
          details,
        };
      }
    }
  }

  // 6. 弹珠载重数量检查
  if (goal.minMarbles !== undefined && snapshot.marbleCount < goal.minMarbles) {
    return {
      passed: false,
      reason: 'minMarbles',
      feedback: `小船现在稳稳浮着，但只装了 ${snapshot.marbleCount} 颗弹珠，还没达到 ${goal.minMarbles} 颗的载重目标哦！`,
      details,
    };
  }

  // 7. 密度塔预测落层检查
  if (goal.requiredTowerPrediction) {
    const expectedLayer = snapshot.towerLayer?.layerId || goal.requiredTowerPrediction;
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '别忘了勾选你的位置判断哦！仔细观察物体停在哪两层液体之间！',
        details,
      };
    }
    if (labState.selectedChoice !== expectedLayer || labState.selectedChoice !== goal.requiredTowerPrediction) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '位置判断和实验观察不太一致哦！再看看物体浮在哪一层上面、又沉在哪一层下面！',
        details,
      };
    }
  }

  // 8. 科学结论选择题检查
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常清楚啦！现在选出下面最正确的科学结论吧！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验做得很好，但科学结论选偏了一点点哦！结合刚才看到的现象再想一想！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你发现了隐藏在水中的浮力与密度奥秘！',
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

/* ==========================================================================
   Pro Lab Additive Physics Modules:
   1. Archimedes Spring Dynamometer + Overflow Can Quantitative Proof
   2. Submarine Ballast Density & Depth Equilibrium
   3. Hydrostatic Pressure Probe P = ρgh (Single & Multi-Layer Column)
   4. Live Density vs. Buoyancy / Submerged-% Curve Generator
   ========================================================================== */

export const ARCHIMEDES_BLOCKS = {
  iron: {
    id: 'iron',
    name: '铁块',
    emoji: '🧲',
    density: 7.80,
    volumeCm3: 50,
    massG: 390,
    color: '#475569',
    stroke: '#0f172a',
  },
  aluminum: {
    id: 'aluminum',
    name: '铝块',
    emoji: '🪙',
    density: 2.70,
    volumeCm3: 100,
    massG: 270,
    color: '#cbd5e1',
    stroke: '#475569',
  },
  stone: {
    id: 'stone',
    name: '石块',
    emoji: '🪨',
    density: 2.50,
    volumeCm3: 120,
    massG: 300,
    color: '#64748b',
    stroke: '#1e293b',
  },
  wood: {
    id: 'wood',
    name: '木块',
    emoji: '🪵',
    density: 0.65,
    volumeCm3: 120,
    massG: 78,
    color: '#c0844e',
    stroke: '#78350f',
  },
  custom: {
    id: 'custom',
    name: '自定义块',
    emoji: '🎛️',
    density: 2.00,
    volumeCm3: 100,
    massG: 200,
    color: '#6366f1',
    stroke: '#312e81',
    isCustom: true,
  },
};

export const SUBMARINE_SPEC = {
  dryMassG: 800,
  hullVolumeCm3: 1000,
  maxBallastVolumeCm3: 400,
};

/**
 * 构造自定义密度的阿基米德实验物块（默认体积 100 cm³，密度 0.40..8.00 g/cm³）。
 */
export function createCustomArchimedesBlock(density = 2.00, volumeCm3 = 100) {
  const safeDensity = Number.isFinite(Number(density))
    ? Math.max(0.40, Math.min(8.00, Number(density)))
    : 2.00;
  const safeVol = Number.isFinite(Number(volumeCm3))
    ? Math.max(20, Math.min(200, Number(volumeCm3)))
    : 100;
  return {
    ...ARCHIMEDES_BLOCKS.custom,
    density: roundTo(safeDensity, 2),
    volumeCm3: roundTo(safeVol, 1),
    massG: roundTo(safeDensity * safeVol, 1),
  };
}

/**
 * 阿基米德弹簧测力计 + 溢水杯定量验证计算：
 * F_tension = max(0, G_air - F_buoy), F_buoy = G_displaced = ρ_fluid * V_displaced * g
 */
export function computeSpringScaleImmersion(obj, fluidDensity = 1.00, immersionRatio = 0) {
  const resolved = typeof obj === 'string'
    ? (ARCHIMEDES_BLOCKS[obj] || OBJECTS[obj])
    : obj;
  const rhoFluid = Number.isFinite(Number(fluidDensity)) && Number(fluidDensity) > 0
    ? Number(fluidDensity)
    : 1.00;
  const rawRatio = Number(immersionRatio);
  const ratio = Number.isFinite(rawRatio) ? Math.max(0, Math.min(1, rawRatio)) : 0;

  if (!resolved) {
    return {
      volumeCm3: 0,
      massG: 0,
      density: 0,
      fluidDensity: roundTo(rhoFluid, 2),
      immersionRatio: 0,
      immersionPercent: 0,
      weightAirN: 0,
      displacedMl: 0,
      displacedMassG: 0,
      displacedWeightN: 0,
      buoyancyN: 0,
      tensionN: 0,
      apparentLossN: 0,
      pressDownForceN: 0,
      slack: false,
      naturalMaxImmersion: 0,
      verified: false,
    };
  }

  const volumeCm3 = Number.isFinite(Number(resolved.volumeCm3)) && Number(resolved.volumeCm3) > 0
    ? Number(resolved.volumeCm3)
    : 100;
  const massG = Number.isFinite(Number(resolved.massG)) && Number(resolved.massG) > 0
    ? Number(resolved.massG)
    : volumeCm3 * (Number(resolved.density) || 1.0);
  const density = massG / volumeCm3;

  const weightAirN = (massG / 1000) * GRAVITY;
  const displacedMl = volumeCm3 * ratio;
  const displacedMassG = displacedMl * rhoFluid;
  const displacedWeightN = (displacedMassG / 1000) * GRAVITY;
  const buoyancyN = displacedWeightN;
  const tensionN = Math.max(0, weightAirN - buoyancyN);
  const apparentLossN = weightAirN - tensionN;
  const pressDownForceN = Math.max(0, buoyancyN - weightAirN);
  const slack = buoyancyN > weightAirN + 0.001;
  const naturalMaxImmersion = Math.min(1, density / rhoFluid);
  const verified = ratio > 0 && !slack && Math.abs(apparentLossN - displacedWeightN) <= 0.005;

  return {
    volumeCm3: roundTo(volumeCm3, 1),
    massG: roundTo(massG, 1),
    density: roundTo(density, 3),
    fluidDensity: roundTo(rhoFluid, 2),
    immersionRatio: roundTo(ratio, 3),
    immersionPercent: Math.round(ratio * 100),
    weightAirN: roundTo(weightAirN, 3),
    displacedMl: roundTo(displacedMl, 1),
    displacedMassG: roundTo(displacedMassG, 1),
    displacedWeightN: roundTo(displacedWeightN, 3),
    buoyancyN: roundTo(buoyancyN, 3),
    tensionN: roundTo(tensionN, 3),
    apparentLossN: roundTo(apparentLossN, 3),
    pressDownForceN: roundTo(pressDownForceN, 3),
    slack,
    naturalMaxImmersion: roundTo(naturalMaxImmersion, 3),
    verified,
  };
}

/**
 * 潜水艇压载水舱密度与浮沉深度平衡模型：
 * 干船体 800 g / 1000 cm³，压载水舱满容积 400 cm³。
 * 淡水中注水 50% 时总质量 1000 g、平均密度恰好 1.00 g/cm³ 实现悬浮。
 */
export function computeSubmarineBallast(ballastRatio = 0.5, fluidDensity = 1.00) {
  const rawBallast = Number(ballastRatio);
  const ratio = Number.isFinite(rawBallast) ? Math.max(0, Math.min(1, rawBallast)) : 0.5;
  const rhoFluid = Number.isFinite(Number(fluidDensity)) && Number(fluidDensity) > 0
    ? Number(fluidDensity)
    : 1.00;

  const { dryMassG, hullVolumeCm3, maxBallastVolumeCm3 } = SUBMARINE_SPEC;
  const ballastVolumeCm3 = ratio * maxBallastVolumeCm3;
  const ballastMassG = ballastVolumeCm3 * rhoFluid;
  const totalMassG = dryMassG + ballastMassG;
  const averageDensity = totalMassG / hullVolumeCm3;

  const weightN = (totalMassG / 1000) * GRAVITY;
  const maxBuoyancyN = ((rhoFluid * hullVolumeCm3) / 1000) * GRAVITY;
  const netForceN = maxBuoyancyN - weightN;

  let state = 'suspend';
  let actionLabel = '悬浮';
  let depthEquilibrium = 'neutral';
  if (Math.abs(averageDensity - rhoFluid) <= SUSPEND_TOLERANCE) {
    state = 'suspend';
    actionLabel = '悬浮';
    depthEquilibrium = 'neutral';
  } else if (averageDensity < rhoFluid) {
    state = 'float';
    actionLabel = '上浮';
    depthEquilibrium = 'surface';
  } else {
    state = 'sink';
    actionLabel = '下潜';
    depthEquilibrium = 'seabed';
  }

  const submergedRatio = state === 'float'
    ? Math.max(0, Math.min(1, averageDensity / rhoFluid))
    : 1;
  const actualBuoyancyN = state === 'float' ? weightN : maxBuoyancyN;
  const displacedMl = hullVolumeCm3 * submergedRatio;

  const rawNeutral = (hullVolumeCm3 * rhoFluid - dryMassG) / (maxBallastVolumeCm3 * rhoFluid);
  const neutralBallastRatio = Math.max(0, Math.min(1, rawNeutral));

  return {
    ballastRatio: roundTo(ratio, 3),
    ballastPercent: Math.round(ratio * 100),
    ballastVolumeCm3: roundTo(ballastVolumeCm3, 1),
    ballastMassG: roundTo(ballastMassG, 1),
    dryMassG,
    totalMassG: roundTo(totalMassG, 1),
    hullVolumeCm3,
    averageDensity: roundTo(averageDensity, 3),
    fluidDensity: roundTo(rhoFluid, 2),
    weightN: roundTo(weightN, 3),
    maxBuoyancyN: roundTo(maxBuoyancyN, 3),
    actualBuoyancyN: roundTo(actualBuoyancyN, 3),
    netForceN: roundTo(netForceN, 3),
    state,
    actionLabel,
    depthEquilibrium,
    submergedRatio: roundTo(submergedRatio, 3),
    displacedMl: roundTo(displacedMl, 1),
    neutralBallastRatio: roundTo(neutralBallastRatio, 3),
  };
}

/**
 * 计算单液或分层液体中深度 depthCm 处的静水压强 P = ρgh (Pa) 与当地液体密度。
 * @param {number} depthCm - 距液面深度 (cm)
 * @param {number} fluidDensity - 单液密度 (g/cm³)
 * @param {Array<{id?: string, name?: string, density: number, thicknessCm: number}>|null} layeredColumn
 */
export function computeHydrostaticPressure(depthCm = 0, fluidDensity = 1.00, layeredColumn = null) {
  const depth = Number(depthCm);
  if (!Number.isFinite(depth) || depth <= 0) {
    return {
      depthCm: 0,
      localDensity: 0,
      pressurePa: 0,
      pressureKpa: 0,
      layerIndex: -1,
      layerId: 'air',
      layerName: '空气',
    };
  }

  if (Array.isArray(layeredColumn) && layeredColumn.length > 0) {
    let remaining = depth;
    let pressurePa = 0;
    let localLayer = layeredColumn[layeredColumn.length - 1];
    let localIndex = layeredColumn.length - 1;

    for (let i = 0; i < layeredColumn.length; i++) {
      const layer = layeredColumn[i];
      const rho = Number(layer?.density) > 0 ? Number(layer.density) : 1.00;
      const thick = Number(layer?.thicknessCm) > 0 ? Number(layer.thicknessCm) : 0;
      const slice = Math.min(remaining, thick);
      if (slice > 0) {
        pressurePa += rho * 1000 * GRAVITY * (slice / 100);
        remaining -= slice;
      }
      if (remaining <= 1e-6 || i === layeredColumn.length - 1) {
        localLayer = layer;
        localIndex = i;
        if (remaining > 1e-6) {
          pressurePa += rho * 1000 * GRAVITY * (remaining / 100);
          remaining = 0;
        }
        break;
      }
    }

    const localRho = Number(localLayer?.density) > 0 ? Number(localLayer.density) : 1.00;
    return {
      depthCm: roundTo(depth, 1),
      localDensity: roundTo(localRho, 2),
      pressurePa: roundTo(pressurePa, 1),
      pressureKpa: roundTo(pressurePa / 1000, 3),
      layerIndex: localIndex,
      layerId: localLayer?.id || 'liquid',
      layerName: localLayer?.name || '液体',
    };
  }

  const rhoFluid = Number.isFinite(Number(fluidDensity)) && Number(fluidDensity) > 0
    ? Number(fluidDensity)
    : 1.00;
  const pressurePa = rhoFluid * 1000 * GRAVITY * (depth / 100);
  return {
    depthCm: roundTo(depth, 1),
    localDensity: roundTo(rhoFluid, 2),
    pressurePa: roundTo(pressurePa, 1),
    pressureKpa: roundTo(pressurePa / 1000, 3),
    layerIndex: 0,
    layerId: 'single',
    layerName: '实验液体',
  };
}

/**
 * 生成液体密度 ρ液 (0.60..1.50 g/cm³) 对应的浮力 F浮(N)、重力 G(N) 与浸没比例(%) 曲线点。
 */
export function computeDensityCurvePoints(obj, extraCargoG = 0, minRho = 0.6, maxRho = 1.5, steps = 36) {
  const buoyancyPoints = [];
  const weightPoints = [];
  const submergedPoints = [];
  if (!obj) return { buoyancyPoints, weightPoints, submergedPoints };

  const count = Math.max(4, Math.floor(steps));
  for (let i = 0; i <= count; i++) {
    const rho = roundTo(minRho + ((maxRho - minRho) * i) / count, 3);
    const b = computeBuoyancy(obj, rho, extraCargoG);
    buoyancyPoints.push({ x: rho, y: b.actualBuoyancyN });
    weightPoints.push({ x: rho, y: b.weightN });
    submergedPoints.push({ x: rho, y: roundTo(b.submergedRatio * 100, 1) });
  }
  return { buoyancyPoints, weightPoints, submergedPoints };
}
