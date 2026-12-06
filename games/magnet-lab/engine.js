// 磁铁与电磁铁实验室 (magnet-lab) - 纯电磁学物理与关卡校验引擎（零 DOM）

export const MATERIALS = {
  ironNail: {
    id: 'ironNail',
    name: '铁钉',
    emoji: '🔩',
    ferromagnetic: true,
    permeability: 1.0,
    color: '#64748b',
    category: '铁磁性金属',
    desc: '铁制材料，能被磁铁牢牢吸起。',
  },
  steelRuler: {
    id: 'steelRuler',
    name: '钢尺',
    emoji: '📏',
    ferromagnetic: true,
    permeability: 0.95,
    color: '#94a3b8',
    category: '铁磁性合金',
    desc: '钢的主要成分是铁，能被磁铁明显吸引。',
  },
  paperclip: {
    id: 'paperclip',
    name: '回形针',
    emoji: '📎',
    ferromagnetic: true,
    permeability: 0.92,
    color: '#475569',
    category: '铁磁性金属',
    desc: '铁丝弯制而成，非常容易被磁铁吸起。',
  },
  nickelCoin: {
    id: 'nickelCoin',
    name: '镍币',
    emoji: '🪙',
    ferromagnetic: true,
    permeability: 0.85,
    color: '#cbd5e1',
    category: '铁磁性金属',
    desc: '镍与铁、钴一样属于铁磁性金属，能被磁铁吸引。',
  },
  copperCoin: {
    id: 'copperCoin',
    name: '铜币',
    emoji: '🟤',
    ferromagnetic: false,
    permeability: 0,
    color: '#d97706',
    category: '非磁性金属',
    desc: '铜虽然是金属，但不是铁磁性材料，不会被普通磁铁吸起。',
  },
  aluminumCan: {
    id: 'aluminumCan',
    name: '铝片',
    emoji: '🥫',
    ferromagnetic: false,
    permeability: 0,
    color: '#cbd5e1',
    category: '非磁性金属',
    desc: '铝属于非铁磁性轻金属，不会被磁铁吸起。',
  },
  woodBlock: {
    id: 'woodBlock',
    name: '木块',
    emoji: '🪵',
    ferromagnetic: false,
    permeability: 0,
    color: '#b45309',
    category: '非金属材料',
    desc: '木头不是磁性材料，不会受到磁铁吸引。',
  },
  plasticCup: {
    id: 'plasticCup',
    name: '塑料杯',
    emoji: '🥤',
    ferromagnetic: false,
    permeability: 0,
    color: '#38bdf8',
    category: '非金属材料',
    desc: '塑料是非磁性材料，不能被磁铁吸引。',
  },
  glassBead: {
    id: 'glassBead',
    name: '玻璃珠',
    emoji: '🔮',
    ferromagnetic: false,
    permeability: 0,
    color: '#a78bfa',
    category: '非金属材料',
    desc: '玻璃是非磁性透明材料，不会被磁铁吸引。',
  },
};

export const BARRIERS = {
  none: {
    id: 'none',
    name: '无隔板（空气）',
    shortName: '无隔板',
    shieldsMagnet: false,
    color: 'rgba(148, 163, 184, 0.15)',
    stroke: '#94a3b8',
  },
  paper: {
    id: 'paper',
    name: '白纸板',
    shortName: '纸板',
    shieldsMagnet: false,
    color: '#fefce8',
    stroke: '#d6d3d1',
  },
  glass: {
    id: 'glass',
    name: '透明玻璃',
    shortName: '玻璃',
    shieldsMagnet: false,
    color: 'rgba(186, 230, 253, 0.55)',
    stroke: '#38bdf8',
  },
  water: {
    id: 'water',
    name: '清水水槽',
    shortName: '清水',
    shieldsMagnet: false,
    color: 'rgba(56, 189, 248, 0.38)',
    stroke: '#0284c7',
  },
  plastic: {
    id: 'plastic',
    name: '塑料板',
    shortName: '塑料',
    shieldsMagnet: false,
    color: 'rgba(253, 224, 71, 0.4)',
    stroke: '#eab308',
  },
  wood: {
    id: 'wood',
    name: '木板',
    shortName: '木板',
    shieldsMagnet: false,
    color: '#fde68a',
    stroke: '#b45309',
  },
  aluminum: {
    id: 'aluminum',
    name: '铝板',
    shortName: '铝板',
    shieldsMagnet: false,
    color: '#e2e8f0',
    stroke: '#94a3b8',
  },
  iron: {
    id: 'iron',
    name: '厚铁板',
    shortName: '铁板',
    shieldsMagnet: true,
    color: '#475569',
    stroke: '#1e293b',
  },
};

const POLE_MAP = {
  n: 'N',
  north: 'N',
  s: 'S',
  south: 'S',
};

function normalizePole(pole) {
  if (typeof pole !== 'string') return null;
  return POLE_MAP[pole.trim().toLowerCase()] || null;
}

/**
 * 判断某种材质是否属于铁磁性（可被磁铁吸引）。
 */
export function isFerromagnetic(materialId) {
  return Boolean(MATERIALS[materialId]?.ferromagnetic);
}

/**
 * 返回一块条形磁铁或电磁铁的 N 极与 S 极二维坐标。
 * angle = 0 表示 N 极在右侧 (+x)，S 极在左侧 (-x)。
 */
export function getMagnetPoles(magnet) {
  if (!magnet || typeof magnet !== 'object') {
    return { nx: 0, ny: 0, sx: 0, sy: 0 };
  }
  if (
    Number.isFinite(magnet.nx)
    && Number.isFinite(magnet.ny)
    && Number.isFinite(magnet.sx)
    && Number.isFinite(magnet.sy)
  ) {
    return { nx: magnet.nx, ny: magnet.ny, sx: magnet.sx, sy: magnet.sy };
  }
  const x = Number(magnet.x) || 0;
  const y = Number(magnet.y) || 0;
  const angle = Number(magnet.angle) || 0;
  const halfLength = Number.isFinite(magnet.halfLength)
    ? magnet.halfLength
    : (Number.isFinite(magnet.length) ? magnet.length / 2 : 52);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  return {
    nx: x + ux * halfLength,
    ny: y + uy * halfLength,
    sx: x - ux * halfLength,
    sy: y - uy * halfLength,
  };
}

/**
 * 判断二维线段 AB 与线段 CD 是否相交（用于判断隔板是否挡在磁铁与探测点之间）。
 */
function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (px, py, qx, qy, rx, ry) => (ry - py) * (qx - px) > (qy - py) * (rx - px);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy)
    && ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

/**
 * 计算隔板对静磁场的透射率（0..1）。
 * 纸、玻璃、水、塑料、木、铝等非铁磁性材料几乎完全透过磁场；
 * 铁板具有高导磁性，会产生磁屏蔽，厚度越大透射率越低。
 */
export function computeBarrierTransmission(barrierType, thicknessMm = 4) {
  const type = typeof barrierType === 'string' ? barrierType.trim().toLowerCase() : 'none';
  const t = Math.max(0, Number.isFinite(Number(thicknessMm)) ? Number(thicknessMm) : 4);
  if (type === 'none' || type === 'air' || t === 0) return 1;

  if (type === 'iron' || type === 'steel' || type === 'ironplate') {
    const raw = 1 / (1 + 0.9 * t + 0.28 * t * t);
    return Math.round(Math.max(0.015, raw) * 1000) / 1000;
  }

  const lossRate = {
    paper: 0.01,
    water: 0.012,
    glass: 0.013,
    plastic: 0.013,
    wood: 0.015,
    copper: 0.014,
    aluminum: 0.014,
  }[type] ?? 0.015;

  const raw = Math.max(0.74, 1 - t * lossRate);
  return Math.round(raw * 1000) / 1000;
}

/**
 * 2D 偶极磁场计算：叠加每块磁铁的 N 极（场源，向外发射）与 S 极（场汇，向内吸收）的平方反比矢量。
 * 返回 { bx, by, magnitude, angle }，可直接驱动小磁针阵列旋转和磁感线流线追踪。
 */
export function computeMagneticFieldAt(x, y, magnets = [], options = {}) {
  const px = Number(x) || 0;
  const py = Number(y) || 0;
  const softening = Number.isFinite(options.softening) ? Math.max(2, options.softening) : 14;
  const soft2 = softening * softening;
  const scale = Number.isFinite(options.scale) ? options.scale : 18000;
  const barriers = Array.isArray(options.barriers) ? options.barriers : [];

  let bx = Number(options.ambientField?.bx) || 0;
  let by = Number(options.ambientField?.by) || 0;

  const list = Array.isArray(magnets) ? magnets : [];
  for (const mag of list) {
    if (!mag || mag.active === false) continue;
    const strength = mag.strength === undefined ? 1 : Number(mag.strength);
    if (!Number.isFinite(strength) || strength <= 0) continue;

    const { nx, ny, sx, sy } = getMagnetPoles(mag);
    const cx = (nx + sx) / 2;
    const cy = (ny + sy) / 2;

    let transmit = 1;
    for (const barrier of barriers) {
      if (!barrier || barrier.type === 'none') continue;
      const x1 = Number(barrier.x1);
      const y1 = Number(barrier.y1);
      const x2 = Number(barrier.x2);
      const y2 = Number(barrier.y2);
      if (
        Number.isFinite(x1)
        && Number.isFinite(y1)
        && Number.isFinite(x2)
        && Number.isFinite(y2)
        && segmentsIntersect(cx, cy, px, py, x1, y1, x2, y2)
      ) {
        transmit *= computeBarrierTransmission(barrier.type, barrier.thicknessMm ?? 4);
      }
    }

    const q = strength * scale * transmit;

    // N 极：源（矢量背离 N 极）
    const dnx = px - nx;
    const dny = py - ny;
    const rn2 = dnx * dnx + dny * dny + soft2;
    const rn3 = rn2 * Math.sqrt(rn2);
    bx += (q * dnx) / rn3;
    by += (q * dny) / rn3;

    // S 极：汇（矢量指向 S 极）
    const dsx = px - sx;
    const dsy = py - sy;
    const rs2 = dsx * dsx + dsy * dsy + soft2;
    const rs3 = rs2 * Math.sqrt(rs2);
    bx -= (q * dsx) / rs3;
    by -= (q * dsy) / rs3;
  }

  const magnitude = Math.hypot(bx, by);
  const angle = Math.atan2(by, bx);
  return { bx, by, magnitude, angle };
}

/**
 * 判断两个磁极之间的相互作用：同极相斥 ('repel')、异极相吸 ('attract')。
 */
export function evaluatePoleInteraction(poleA, poleB) {
  const a = normalizePole(poleA);
  const b = normalizePole(poleB);
  if (!a || !b) return null;
  return a === b ? 'repel' : 'attract';
}

/**
 * 条形磁铁各区域的磁力分布：两端最强，中间最弱。
 */
export function computeBarMagnetRegionStrength(zone) {
  if (zone === 'left' || zone === 'right') {
    return { zone, strength: 1.0, clips: 7, label: '磁力极强（磁极）' };
  }
  if (zone === 'middle') {
    return { zone: 'middle', strength: 0.08, clips: 0, label: '磁力极弱（中性区）' };
  }
  const u = Math.max(-1, Math.min(1, Number(zone) || 0));
  const absU = Math.abs(u);
  const strength = Math.round((0.08 + 0.92 * absU * absU) * 100) / 100;
  const clips = Math.round(strength * 7);
  return {
    zone: u < -0.35 ? 'left' : (u > 0.35 ? 'right' : 'middle'),
    strength,
    clips,
    label: absU >= 0.65 ? '磁力很强' : '磁力较弱',
  };
}

/**
 * 自制电磁铁核心物理公式：
 * - 断开开关时磁力立即归零
 * - 磁力与 coilTurns × batteries 成正比
 * - 插入铁芯比空心线圈强约 7 倍
 * - 电池方向 polarity (1 或 -1) 翻转时，电磁铁 N/S 极立即反转
 */
export function computeElectromagnetStrength({
  coilTurns = 20,
  batteries = 1,
  hasIronCore = true,
  switchClosed = false,
  polarity = 1,
} = {}) {
  const turns = Math.max(0, Math.min(120, Number.isFinite(Number(coilTurns)) ? Number(coilTurns) : 0));
  const bats = Math.max(0, Math.min(6, Number.isFinite(Number(batteries)) ? Number(batteries) : 0));
  const pol = Number(polarity) < 0 ? -1 : 1;
  const active = Boolean(switchClosed) && turns > 0 && bats > 0;

  if (!active) {
    return {
      active: false,
      strengthScore: 0,
      liftedClips: 0,
      northSide: null,
      polarity: pol,
    };
  }

  const coreMultiplier = hasIronCore ? 1.0 : 0.14;
  const strengthScore = Math.round(turns * bats * coreMultiplier * 100) / 100;
  const liftedClips = Math.min(24, Math.floor(strengthScore / 7));
  const northSide = pol === 1 ? 'right' : 'left';

  return {
    active: true,
    strengthScore,
    liftedClips,
    northSide,
    polarity: pol,
  };
}

/**
 * 计算指南针偏离地磁北（向上 -y，弧度 -PI/2）的角度（0°..180°）。
 */
export function computeCompassDeflectionDeg(fieldAngleRad) {
  const northRad = -Math.PI / 2;
  let diff = Math.abs(fieldAngleRad - northRad) % (Math.PI * 2);
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return Math.round((diff * 180) / Math.PI);
}

function sameIdSet(actual, expected) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) return false;
  const a = new Set(actual);
  const b = new Set(expected);
  if (a.size !== b.size) return false;
  for (const item of b) {
    if (!a.has(item)) return false;
  }
  return true;
}

/**
 * 统一关卡任务校验引擎。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验数据尚未准备好，请重试。', details: {} };
  }

  const goal = level.goal;
  const details = {};

  switch (goal.type) {
    case 'materialSort': {
      const items = Array.isArray(goal.items) ? goal.items : [];
      const tested = new Set(Array.isArray(labState.testedIds) ? labState.testedIds : []);
      const sortedMag = Array.isArray(labState.sortedMagnetic) ? labState.sortedMagnetic : [];
      const sortedNon = Array.isArray(labState.sortedNonMagnetic) ? labState.sortedNonMagnetic : [];

      const expectedMag = items.filter((id) => isFerromagnetic(id));
      const expectedNon = items.filter((id) => !isFerromagnetic(id));

      const untested = items.filter((id) => !tested.has(id));
      details.untested = untested;

      if (untested.length > 0) {
        const names = untested.map((id) => MATERIALS[id]?.name || id).join('、');
        return {
          passed: false,
          reason: 'untested',
          feedback: `还有物品没用磁铁测试过呢：${names}。先拖动磁铁靠近试一试吧！`,
          details,
        };
      }

      const classifiedCount = new Set([...sortedMag, ...sortedNon]).size;
      if (classifiedCount < items.length) {
        return {
          passed: false,
          reason: 'incompleteSort',
          feedback: '还有物品没有放进分类托盘里，把 6 件物品全部分类后再验证哦！',
          details,
        };
      }

      if (!sameIdSet(sortedMag, expectedMag) || !sameIdSet(sortedNon, expectedNon)) {
        return {
          passed: false,
          reason: 'wrongSort',
          feedback: '分类里混进了放错托盘的物品！注意观察哪些金属能吸住、哪些不能被磁铁吸引哦！',
          details,
        };
      }

      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'barStrength': {
      const tested = new Set(Array.isArray(labState.testedZones) ? labState.testedZones : []);
      const requiredZones = goal.requiredZones || ['left', 'middle', 'right'];
      const missing = requiredZones.filter((z) => !tested.has(z));
      details.missingZones = missing;

      if (missing.length > 0) {
        const labels = { left: '左端', middle: '正中间', right: '右端' };
        return {
          passed: false,
          reason: 'untestedZones',
          feedback: `请先用回形针分别测试磁铁的${missing.map((z) => labels[z]).join('、')}，用实验数据说话！`,
          details,
        };
      }

      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '三个位置都测完啦！现在在右侧选出符合实验现象的科学结论吧！',
          details,
        };
      }

      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '这个结论和刚才吸起回形针的数量不太一致哦，对比一下两端和中间再选！',
          details,
        };
      }

      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'magCar': {
      const carPole = goal.carFacingPole || 'N';
      const handPole = normalizePole(labState.handFacingPole);
      const interaction = evaluatePoleInteraction(handPole, carPole);
      details.interaction = interaction;
      details.carX = labState.carX;

      if (interaction !== 'repel') {
        return {
          passed: false,
          reason: 'wrongPole',
          feedback: '现在两个磁极相吸把小车拉回来了！试试翻转手中磁铁的磁极方向！',
          details,
        };
      }

      if (!labState.carCrossedFinish) {
        return {
          passed: false,
          reason: 'notAtFinish',
          feedback: '磁极方向对啦！把手中磁铁慢慢向右移近小车，隔空把它推过终点旗！',
          details,
        };
      }

      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'barrierPass': {
      const req = goal.requiredBarriers || ['paper', 'glass', 'water'];
      const tested = new Set(Array.isArray(labState.testedBarriers) ? labState.testedBarriers : []);
      const missing = req.filter((b) => !tested.has(b));
      details.missingBarriers = missing;

      if (missing.length > 0) {
        return {
          passed: false,
          reason: 'untestedBarriers',
          feedback: `还有隔板没测试完：${missing.map((b) => BARRIERS[b]?.shortName || b).join('、')}。切换隔板并移动磁铁试试！`,
          details,
        };
      }

      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '三种隔板都测试成功啦！现在选出右侧正确的科学结论吧！',
          details,
        };
      }

      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '再回想一下刚才隔着白纸、玻璃和清水时回形针有没有被吸动哦！',
          details,
        };
      }

      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'fieldExplore': {
      if (!labState.showField) {
        return {
          passed: false,
          reason: 'fieldHidden',
          feedback: '先点开画布下方的磁场观察开关，让看不见的磁场“现形”吧！',
          details,
        };
      }
      if (!labState.magnetMoved) {
        return {
          passed: false,
          reason: 'notInteracted',
          feedback: '试着拖动或旋转画布上的条形磁铁，看看周围 24 枚小磁针怎么跟着转动！',
          details,
        };
      }
      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '观察得很仔细！现在选出磁铁外部磁感线的正确方向吧！',
          details,
        };
      }
      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '再仔细看一眼磁感线箭头和小磁针红头的指向，是从哪一极出发回到哪一极呢？',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'mysteryMagnet': {
      const guessLeft = normalizePole(labState.guessLeftPole);
      const guessRight = normalizePole(labState.guessRightPole);
      details.guessLeft = guessLeft;
      details.guessRight = guessRight;

      if (!labState.inspectedMystery) {
        return {
          passed: false,
          reason: 'notInspected',
          feedback: '先拖动神秘磁铁靠近周围的小磁针，观察红尖头被吸引还是被推开再判断哦！',
          details,
        };
      }
      if (!guessLeft || !guessRight) {
        return {
          passed: false,
          reason: 'guessIncomplete',
          feedback: '请把神秘磁铁的 ① 号端和 ② 号端都标上 N 极或 S 极！',
          details,
        };
      }
      if (guessLeft === guessRight) {
        return {
          passed: false,
          reason: 'samePoles',
          feedback: '每块条形磁铁都有一个 N 极和一个 S 极，两端不能标成同一个磁极哦！',
          details,
        };
      }
      if (guessLeft !== goal.expectedLeftPole || guessRight !== goal.expectedRightPole) {
        return {
          passed: false,
          reason: 'wrongGuess',
          feedback: '判断反啦！记住“异极相吸、同极相斥”：小磁针的红色 N 极尖头会被哪一极吸引呢？',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'compassDeflect': {
      const maxDeflection = Number(labState.maxDeflectionDeg) || 0;
      const minDeg = goal.minDeflectionDeg ?? 35;
      details.maxDeflectionDeg = maxDeflection;

      if (maxDeflection < minDeg) {
        return {
          passed: false,
          reason: 'insufficientDeflection',
          feedback: '把条形磁铁拖得更靠近指南针一些，观察指针发生明显偏转后再下结论！',
          details,
        };
      }
      if (!labState.selectedChoice) {
        return {
          passed: false,
          reason: 'choiceMissing',
          feedback: '指南针已经明显偏转啦！现在在右侧选出造成偏转的科学原因吧！',
          details,
        };
      }
      if (labState.selectedChoice !== goal.requiredChoice) {
        return {
          passed: false,
          reason: 'choiceWrong',
          feedback: '想一想：指南针本来靠地磁场指北，为什么条形磁铁一靠近它就转弯了呢？',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'magneticShield': {
      const barrierType = labState.barrierType || 'none';
      const thicknessMm = Number(labState.thicknessMm ?? 4);
      const transmission = computeBarrierTransmission(barrierType, thicknessMm);
      const tested = new Set(Array.isArray(labState.testedBarriers) ? labState.testedBarriers : []);
      details.barrierType = barrierType;
      details.thicknessMm = thicknessMm;
      details.transmission = transmission;

      if (tested.size < (goal.minTestedBarriers || 2)) {
        return {
          passed: false,
          reason: 'needComparison',
          feedback: '至少切换比较两种不同材质的隔板，才能通过对比发现谁是真正的“磁场隐身盾”哦！',
          details,
        };
      }
      if (barrierType !== goal.requiredBarrier) {
        return {
          passed: false,
          reason: 'wrongBarrier',
          feedback: `当前隔板（${BARRIERS[barrierType]?.shortName || barrierType}）挡不住磁力，回形针依然被吸住啦！换一种材质试试！`,
          details,
        };
      }
      if (transmission > (goal.maxTransmission ?? 0.15)) {
        return {
          passed: false,
          reason: 'tooThin',
          feedback: '方向找对啦，铁板确实削弱了磁场！不过还太薄，试着加厚铁板让磁场透射率降得更低！',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'electromagnetBuild': {
      const em = computeElectromagnetStrength(labState);
      details.electromagnet = em;

      if (!labState.switchClosed) {
        return {
          passed: false,
          reason: 'switchOpen',
          feedback: '电路开关还断开着，线圈里没有电流通过，电磁铁还没有磁性哦！',
          details,
        };
      }
      if (goal.requireIronCore && !labState.hasIronCore) {
        return {
          passed: false,
          reason: 'noIronCore',
          feedback: '空心线圈磁力太弱啦，几乎吸不起回形针！试试往线圈里插入一根铁芯！',
          details,
        };
      }
      if (em.liftedClips < (goal.minLiftedClips || 2)) {
        return {
          passed: false,
          reason: 'weakMagnet',
          feedback: `当前只吸起 ${em.liftedClips} 枚回形针，还不够强力！试试增加线圈匝数或电池节数！`,
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'electromagnetFlip': {
      const em = computeElectromagnetStrength(labState);
      details.electromagnet = em;

      if (!labState.switchClosed) {
        return {
          passed: false,
          reason: 'switchOpen',
          feedback: '还没闭合开关通电呢！先给电磁铁通上电观察它对小车的作用力！',
          details,
        };
      }
      if (!labState.hasIronCore || em.liftedClips < 2) {
        return {
          passed: false,
          reason: 'tooWeak',
          feedback: '电磁铁推力太小啦，记得装上铁芯并保证足够电力！',
          details,
        };
      }
      if (em.northSide !== goal.requiredNorthSide) {
        return {
          passed: false,
          reason: 'wrongPolarity',
          feedback: '现在电磁铁把小车吸过来啦！想想怎样不移动线圈，就能让它的 N/S 极瞬间对调？',
          details,
        };
      }
      if (!labState.carCrossedFinish) {
        return {
          passed: false,
          reason: 'notAtFinish',
          feedback: '磁极已经成功翻转相斥！等待或保持通电把小车推过右侧终点线吧！',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    case 'electromagnetCrane': {
      details.craneStage = labState.craneStage;
      details.delivered = Boolean(labState.delivered);

      if (!labState.delivered) {
        if (labState.craneStage === 'carrying') {
          return {
            passed: false,
            reason: 'notDropped',
            feedback: '钢铁货物已经稳稳吊起来啦！把吊车移到右侧绿色卡车正上方，再断开开关释放货物！',
            details,
          };
        }
        return {
          passed: false,
          reason: 'notPicked',
          feedback: '先将电磁起重机移到左侧钢铁堆上方，确保磁力足够并闭合开关吸起货物，再运到卡车上方断电投递！',
          details,
        };
      }
      if (labState.switchClosed) {
        return {
          passed: false,
          reason: 'switchStillClosed',
          feedback: '货物到达卡车上方后，记得断开电源开关消磁释放货物哦！',
          details,
        };
      }
      return { passed: true, reason: 'ok', feedback: level.winMessage, details };
    }

    default:
      return { passed: false, reason: 'unknownGoal', feedback: '未知实验目标。', details };
  }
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

function normalizeFieldSources(sources, options = {}) {
  if (Array.isArray(sources)) {
    return {
      magnets: sources,
      barriers: Array.isArray(options.barriers) ? options.barriers : [],
      ambientField: options.ambientField || null,
    };
  }
  if (sources && typeof sources === 'object') {
    return {
      magnets: Array.isArray(sources.magnets) ? sources.magnets : [],
      barriers: Array.isArray(options.barriers)
        ? options.barriers
        : (Array.isArray(sources.barriers) ? sources.barriers : []),
      ambientField: options.ambientField !== undefined ? options.ambientField : (sources.ambientField || null),
    };
  }
  return {
    magnets: [],
    barriers: Array.isArray(options.barriers) ? options.barriers : [],
    ambientField: options.ambientField || null,
  };
}

/**
 * 2D 霍尔高斯计磁感应强度计算（毫特斯拉 mT）：
 * 基于偶极子 N/S 磁荷场（远场严格满足 B(r) ∝ 1/r³），
 * 返回矢量分量、合磁感应强度 bMT、磁场方向角 angleDeg、到最近磁体距离 distanceCm 及极性主导区。
 */
export function computeMagneticFieldMT(x, y, sources = [], options = {}) {
  const px = Number(x) || 0;
  const py = Number(y) || 0;
  const { magnets, barriers, ambientField } = normalizeFieldSources(sources, options);
  const pxPerCm = Number.isFinite(options.pxPerCm) && options.pxPerCm > 0 ? options.pxPerCm : 20;
  const mtScale = Number.isFinite(options.mtScale) && options.mtScale > 0 ? options.mtScale : 3.2;

  const field = computeMagneticFieldAt(px, py, magnets, {
    barriers,
    ambientField,
    softening: options.softening,
    scale: options.scale,
  });

  const bx = Math.round(field.bx * mtScale * 100) / 100;
  const by = Math.round(field.by * mtScale * 100) / 100;
  const bMT = Math.round(field.magnitude * mtScale * 100) / 100;
  const angleRad = field.angle;
  const angleDeg = field.magnitude > 1e-6
    ? (Math.round((((angleRad * 180) / Math.PI) % 360 + 360) % 360) % 360)
    : 0;

  let nearestMag = null;
  let bestCenterDist = Infinity;
  let bestPoleDist = Infinity;
  let dominantDN = Infinity;
  let dominantDS = Infinity;

  for (const mag of magnets) {
    if (!mag || mag.active === false) continue;
    const strength = mag.strength === undefined ? 1 : Number(mag.strength);
    if (!Number.isFinite(strength) || strength <= 0) continue;
    const { nx, ny, sx, sy } = getMagnetPoles(mag);
    const cx = (nx + sx) / 2;
    const cy = (ny + sy) / 2;
    const dCenter = Math.hypot(px - cx, py - cy);
    const dN = Math.hypot(px - nx, py - ny);
    const dS = Math.hypot(px - sx, py - sy);
    const dPole = Math.min(dN, dS);
    if (dPole < bestPoleDist) {
      bestPoleDist = dPole;
      bestCenterDist = dCenter;
      nearestMag = mag;
      dominantDN = dN;
      dominantDS = dS;
    }
  }

  let polarityZone = 'neutral';
  let polarityLabel = '中性区';
  if (nearestMag && bMT >= 0.08) {
    const imbalance = Math.abs(dominantDN - dominantDS) / Math.max(1, dominantDN + dominantDS);
    if (imbalance >= 0.12) {
      if (dominantDN < dominantDS) {
        polarityZone = 'N';
        polarityLabel = '近 N 极';
      } else {
        polarityZone = 'S';
        polarityLabel = '近 S 极';
      }
    }
  }

  const distancePx = Number.isFinite(bestCenterDist) ? Math.round(bestCenterDist * 10) / 10 : 0;
  const distanceCm = Number.isFinite(bestCenterDist) ? Math.round((bestCenterDist / pxPerCm) * 100) / 100 : 0;
  const poleDistanceCm = Number.isFinite(bestPoleDist) ? Math.round((bestPoleDist / pxPerCm) * 100) / 100 : 0;

  return {
    bx,
    by,
    bMT,
    magnitude: bMT,
    angleRad,
    angleDeg,
    distancePx,
    distanceCm,
    poleDistanceCm,
    polarityZone,
    polarityLabel,
  };
}

/**
 * 沿主磁体轴线采样理论 B(r) 距离衰减曲线（默认单位 cm 与 mT），
 * 用于与霍尔高斯计拖动实测点同图对照 1/r³ 衰减规律。
 */
export function computeDipoleDecayCurve(sources = [], options = {}) {
  const { magnets, barriers, ambientField } = normalizeFieldSources(sources, options);
  const active = magnets.filter((m) => m && m.active !== false && (m.strength === undefined || Number(m.strength) > 0));
  if (active.length === 0) return [];

  const primary = active[0];
  const pxPerCm = Number.isFinite(options.pxPerCm) && options.pxPerCm > 0 ? options.pxPerCm : 20;
  const { nx, ny, sx, sy } = getMagnetPoles(primary);
  const cx = (nx + sx) / 2;
  const cy = (ny + sy) / 2;
  const halfLen = Math.hypot(nx - sx, ny - sy) / 2;
  const axis = Math.atan2(ny - sy, nx - sx);

  const minCm = Number.isFinite(options.minCm) ? options.minCm : Math.max(2.5, Math.ceil(((halfLen + 16) / pxPerCm) * 2) / 2);
  const maxCm = Number.isFinite(options.maxCm) ? options.maxCm : 14;
  const stepCm = Number.isFinite(options.stepCm) && options.stepCm > 0 ? options.stepCm : 0.5;

  const points = [];
  for (let rCm = minCm; rCm <= maxCm + 1e-6; rCm += stepCm) {
    const r = Math.round(rCm * 100) / 100;
    const px = cx + Math.cos(axis) * r * pxPerCm;
    const py = cy + Math.sin(axis) * r * pxPerCm;
    const sample = computeMagneticFieldMT(px, py, { magnets: active, barriers, ambientField }, options);
    points.push({ x: r, y: sample.bMT });
  }
  return points;
}

/**
 * 法拉第电磁感应定律纯计算模型：E = -N * dΦ/dt
 * - 磁铁静止 (magnetVelX === 0) 时感应电动势、电流、指针偏转与灯泡亮度严格为 0；
 * - 推入 (vel > 0) 偏正，拔出 (vel < 0) 偏负；
 * - 与线圈匝数 turns 成正比，与距离线圈耦合区 distFromCoil 按高斯包络衰减；
 * - 磁极反转 (options.polarity = -1) 或楞次穿透换向 (options.lenzFactor) 翻转电流方向。
 */
export function computeFaradayInduction(magnetVelX = 0, turns = 50, distFromCoil = 0, options = {}) {
  const safeVel = Number.isFinite(Number(magnetVelX)) ? Number(magnetVelX) : 0;
  const safeTurns = Math.max(0, Math.min(200, Number.isFinite(Number(turns)) ? Number(turns) : 50));
  const safeDist = Math.abs(Number.isFinite(Number(distFromCoil)) ? Number(distFromCoil) : 0);
  const sigma = Number.isFinite(options.sigma) && options.sigma > 0 ? options.sigma : 105;
  const polarity = Number(options.polarity) < 0 ? -1 : 1;
  const lenzFactor = Number.isFinite(Number(options.lenzFactor)) ? Number(options.lenzFactor) : 1;
  const resistanceOhm = Number.isFinite(options.resistanceOhm) && options.resistanceOhm > 0 ? options.resistanceOhm : 10;

  const coupling = Math.exp(-((safeDist / sigma) ** 2));
  const rawEmf = polarity * lenzFactor * (safeTurns / 50) * safeVel * coupling * 0.65;
  const emfMv = Math.abs(rawEmf) < 0.05 ? 0 : Math.round(rawEmf * 10) / 10;
  const currentMa = emfMv === 0 ? 0 : Math.round((emfMv / resistanceOhm) * 100) / 100;
  const galvanometerDeg = emfMv === 0
    ? 0
    : Math.round(Math.max(-55, Math.min(55, currentMa * 2.2)) * 10) / 10;
  const bulbBrightness = emfMv === 0
    ? 0
    : Math.round(Math.min(1, Math.pow(Math.abs(emfMv) / 160, 0.85)) * 1000) / 1000;
  const direction = emfMv > 0 ? 'positive' : (emfMv < 0 ? 'negative' : 'zero');

  return {
    emfMv,
    currentMa,
    galvanometerDeg,
    bulbBrightness,
    coupling: Math.round(coupling * 1000) / 1000,
    direction,
  };
}

/**
 * 铁屑撒播器单颗铁屑对齐角计算：
 * 铁屑在局部静磁场中被感应磁化，顺着磁感线切线方向排列（0..π 对称轴角）。
 */
export function computeIronFilingAlignment(x, y, sources = [], options = {}) {
  const { magnets, barriers, ambientField } = normalizeFieldSources(sources, options);
  const field = computeMagneticFieldAt(x, y, magnets, {
    barriers,
    ambientField,
    softening: options.softening,
    scale: options.scale,
  });
  const sat = Number.isFinite(options.satMagnitude) && options.satMagnitude > 0 ? options.satMagnitude : 2.5;
  const minMag = Number.isFinite(options.minMagnitude) && options.minMagnitude >= 0 ? options.minMagnitude : 0.05;
  const axisAngle = ((field.angle % Math.PI) + Math.PI) % Math.PI;
  const strength = Math.min(1, field.magnitude / sat);
  const aligned = field.magnitude >= minMag;
  const opacity = aligned ? 0.34 + strength * 0.64 : 0.22;

  return {
    angle: field.angle,
    axisAngle,
    magnitude: field.magnitude,
    strength: Math.round(strength * 1000) / 1000,
    aligned,
    opacity: Math.round(opacity * 1000) / 1000,
  };
}

/**
 * 微观磁畴排列度计算（0 = 完全杂乱无序，1 = 高度整齐定向）：
 * - 永久磁铁：即使无外磁场也保持高度整齐 (≥ 0.94)；
 * - 软铁/铁钉/回形针/钢尺/镍币：随外磁场 bMT 按 tanh 磁化曲线迅速对齐；
 * - 非铁磁性材质：无铁磁磁畴，排列度恒为 0。
 */
export function computeDomainAlignment(fieldMagnitudeMT = 0, material = 'ironNail', options = {}) {
  const mat = String(material || 'ironNail');
  if (mat === 'magnet' || mat === 'permanent' || mat === 'hardSteel') {
    return {
      alignmentFactor: 0.96,
      isMagnetized: true,
      stateLabel: '永久磁化（磁畴高度整齐）',
    };
  }

  const softFerro = mat === 'softIron' || mat === 'ironCore' || isFerromagnetic(mat);
  if (!softFerro) {
    return {
      alignmentFactor: 0,
      isMagnetized: false,
      stateLabel: '非铁磁性（无铁磁磁畴）',
    };
  }

  const b = Math.max(0, Number.isFinite(Number(fieldMagnitudeMT)) ? Number(fieldMagnitudeMT) : 0);
  const bSat = Number.isFinite(options.bSatMT) && options.bSatMT > 0 ? options.bSatMT : 18;
  const perm = MATERIALS[mat]?.permeability ?? 1.0;
  const raw = Math.tanh((b * perm) / bSat);
  const alignmentFactor = Math.round(Math.min(0.98, raw) * 1000) / 1000;
  const isMagnetized = alignmentFactor >= 0.25;
  let stateLabel = '未磁化（磁畴杂乱无序）';
  if (alignmentFactor >= 0.78) stateLabel = '强磁化（磁畴整齐定向）';
  else if (alignmentFactor >= 0.25) stateLabel = '部分磁化（磁畴偏转对齐）';

  return {
    alignmentFactor,
    isMagnetized,
    stateLabel,
  };
}

/**
 * 根据磁畴排列度将一组随机初角平滑对齐到外磁场方向 fieldAngle。
 */
export function computeDomainAngles(randomAngles = [], fieldAngle = 0, alignmentFactor = 0) {
  const factor = Math.max(0, Math.min(1, Number.isFinite(Number(alignmentFactor)) ? Number(alignmentFactor) : 0));
  const target = Number.isFinite(Number(fieldAngle)) ? Number(fieldAngle) : 0;
  const list = Array.isArray(randomAngles) ? randomAngles : [];
  return list.map((ang) => {
    const a = Number.isFinite(Number(ang)) ? Number(ang) : 0;
    let diff = ((target - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * factor;
  });
}
