// Gear Lab (齿轮连动坊) Physics & Transmission Engine

export const TOOTH_PITCH_PX = 2.5; // radius = teeth * 2.5 => uniform module across all gear sizes

export const GEAR_TYPES = {
  XS: { id: 'XS', radius: 20, teeth: 8, name: '超小齿轮 (8齿)', shortName: '8齿', color: '#f472b6' },
  S: { id: 'S', radius: 30, teeth: 12, name: '小齿轮 (12齿)', shortName: '12齿', color: '#3b82f6' },
  N: { id: 'N', radius: 40, teeth: 16, name: '标准齿轮 (16齿)', shortName: '16齿', color: '#06b6d4' },
  M: { id: 'M', radius: 45, teeth: 18, name: '中齿轮 (18齿)', shortName: '18齿', color: '#10b981' },
  L: { id: 'L', radius: 60, teeth: 24, name: '大齿轮 (24齿)', shortName: '24齿', color: '#f59e0b' },
};

export const SANDBOX_GEAR_IDS = ['XS', 'S', 'N', 'L']; // Z = 8, 12, 16, 24
export const CLASSIC_GEAR_IDS = ['S', 'M', 'L']; // Z = 12, 18, 24 (preserved for 12 blueprint levels)

export const MESH_TOLERANCE = 5; // px tolerance for distance matching
export const DEFAULT_MOTOR_RPM = 60;
export const BASE_INPUT_TORQUE_NCM = 10; // 10 N·cm reference motor torque for scaled chart visualization

export function distance(p1, p2) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.hypot(dx, dy);
}

export function canMesh(pegA, gearTypeA, pegB, gearTypeB) {
  const d = distance(pegA, pegB);
  const targetDist = gearTypeA.radius + gearTypeB.radius;
  return Math.abs(d - targetDist) <= MESH_TOLERANCE;
}

/**
 * Pure mechanical physics formulas
 */
export function computeGearRatio(nIn, nOut) {
  const zin = Number(nIn);
  const zout = Number(nOut);
  if (!Number.isFinite(zin) || !Number.isFinite(zout) || zin <= 0 || zout <= 0) {
    return NaN;
  }
  return zout / zin;
}

export function computeOutputRpm(omegaIn, nIn, nOut, mode = 'mesh') {
  const w = Number(omegaIn);
  const ratio = computeGearRatio(nIn, nOut);
  if (!Number.isFinite(w) || !Number.isFinite(ratio) || ratio === 0) {
    return NaN;
  }
  const sign = mode === 'belt' ? 1 : -1;
  return sign * w * (1 / ratio);
}

export function computeOutputTorque(torqueIn, nIn, nOut) {
  const t = Number(torqueIn);
  const ratio = computeGearRatio(nIn, nOut);
  if (!Number.isFinite(t) || !Number.isFinite(ratio)) {
    return NaN;
  }
  return t * ratio;
}

export function computeCompoundRatio(stages = []) {
  if (!Array.isArray(stages) || stages.length === 0) return 1;
  let total = 1;
  for (const stage of stages) {
    const r = computeGearRatio(stage?.nIn, stage?.nOut);
    if (!Number.isFinite(r)) return NaN;
    total *= r;
  }
  return total;
}

export function rpmToRadPerSec(rpm) {
  const v = Number(rpm);
  if (!Number.isFinite(v)) return 0;
  return (v * Math.PI * 2) / 60;
}

export function formatRatioLabel(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return '—';
  if (Math.abs(ratio - 1) < 0.01) return '1 : 1';
  if (ratio > 1) {
    const clean = Math.abs(ratio - Math.round(ratio)) < 0.02
      ? String(Math.round(ratio))
      : ratio.toFixed(2).replace(/\.?0+$/, '');
    return `${clean} : 1`;
  }
  const inv = 1 / ratio;
  const cleanInv = Math.abs(inv - Math.round(inv)) < 0.02
    ? String(Math.round(inv))
    : inv.toFixed(2).replace(/\.?0+$/, '');
  return `1 : ${cleanInv}`;
}

/**
 * Compute external tangent line segments for drawing an open belt between two circles.
 */
export function computeBeltTangents(c1, r1, c2, r2) {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d <= Math.abs(r1 - r2) + 1) return null;

  const baseAngle = Math.atan2(dy, dx);
  const cosAlpha = Math.max(-1, Math.min(1, (r1 - r2) / d));
  const alpha = Math.acos(cosAlpha);

  const a1 = baseAngle + alpha;
  const a2 = baseAngle - alpha;

  return {
    top: {
      x1: c1.x + Math.cos(a1) * r1,
      y1: c1.y + Math.sin(a1) * r1,
      x2: c2.x + Math.cos(a1) * r2,
      y2: c2.y + Math.sin(a1) * r2,
    },
    bottom: {
      x1: c1.x + Math.cos(a2) * r1,
      y1: c1.y + Math.sin(a2) * r1,
      x2: c2.x + Math.cos(a2) * r2,
      y2: c2.y + Math.sin(a2) * r2,
    },
    angle1: a1,
    angle2: a2,
  };
}

/**
 * Solve gear train mechanics (supports simple meshing, 2-plane coaxial compound gears, and open belt drives):
 * @param {Array} pegs - Array of peg definitions:
 *   { id, x, y, fixedGear?, compoundGear?, layer?, isMotor?, motorDir?, isTarget?, isOutput?, targetReq? }
 * @param {Object} placedGears - Map of pegId -> gearTypeId ('XS'|'S'|'N'|'M'|'L')
 * @param {Object} options - Optional:
 *   { motorRpm?: number, belts?: Array<{ from, to, fromLayer?, toLayer? }>, compoundGears?: Object, gearLayers?: Object }
 * @returns {Object} result: { solved, jammed, jamReason?, gearStates, activeCount, motorRpm, meshLinks, trainOrder, summary }
 */
export function solveGears(pegs, placedGears = {}, options = {}) {
  const safePegs = Array.isArray(pegs) ? pegs : [];
  const safePlaced = placedGears && typeof placedGears === 'object' ? placedGears : {};
  const motorRpm = Number.isFinite(Number(options.motorRpm)) && Number(options.motorRpm) > 0
    ? Number(options.motorRpm)
    : DEFAULT_MOTOR_RPM;
  const belts = Array.isArray(options.belts) ? options.belts : [];
  const compoundMap = options.compoundGears && typeof options.compoundGears === 'object' ? options.compoundGears : {};
  const layerMap = options.gearLayers && typeof options.gearLayers === 'object' ? options.gearLayers : {};

  // Build active shafts map: pegId -> shaft descriptor with layer 0 / layer 1 gears
  const activeGears = new Map();
  for (const peg of safePegs) {
    const primaryId = peg.fixedGear || safePlaced[peg.id];
    const compoundId = peg.compoundGear || compoundMap[peg.id] || null;
    const primaryLayer = compoundId ? 0 : (peg.layer ?? layerMap[peg.id] ?? 0);

    if (primaryId && GEAR_TYPES[primaryId]) {
      const layers = {};
      layers[primaryLayer] = GEAR_TYPES[primaryId];
      if (compoundId && GEAR_TYPES[compoundId]) {
        layers[1] = GEAR_TYPES[compoundId];
      }

      activeGears.set(peg.id, {
        peg,
        type: GEAR_TYPES[primaryId],
        compoundType: compoundId && GEAR_TYPES[compoundId] ? GEAR_TYPES[compoundId] : null,
        primaryLayer,
        layers,
        isMotor: Boolean(peg.isMotor),
        motorDir: peg.motorDir === -1 ? -1 : 1,
        isTarget: Boolean(peg.isTarget),
        isOutput: Boolean(peg.isOutput),
        targetReq: peg.targetReq || {},
      });
    }
  }

  // Find all motor gears
  const motorPegIds = [];
  for (const [pegId, item] of activeGears.entries()) {
    if (item.isMotor) motorPegIds.push(pegId);
  }

  const emptySummary = {
    inputRpm: motorRpm,
    inputDir: motorPegIds.length > 0 ? activeGears.get(motorPegIds[0]).motorDir : 1,
    outputRpm: 0,
    outputDir: 0,
    totalRatio: null,
    torqueMultiplier: null,
    stages: motorPegIds.length > 0 ? 1 : 0,
    dirRelation: '未接通',
    outputPegId: null,
    hasBelt: false,
    hasCompound: false,
  };

  if (motorPegIds.length === 0) {
    return {
      solved: false,
      jammed: false,
      gearStates: {},
      activeCount: activeGears.size,
      motorRpm,
      meshLinks: [],
      trainOrder: [],
      summary: emptySummary,
    };
  }

  // Build adjacency graph with per-layer meshing & collision checks
  const adj = new Map();
  for (const pegId of activeGears.keys()) {
    adj.set(pegId, []);
  }

  const meshLinks = [];
  const activeEntries = Array.from(activeGears.entries());

  for (let i = 0; i < activeEntries.length; i += 1) {
    for (let j = i + 1; j < activeEntries.length; j += 1) {
      const [idA, itemA] = activeEntries[i];
      const [idB, itemB] = activeEntries[j];
      const d = distance(itemA.peg, itemB.peg);

      for (const layer of [0, 1]) {
        const gA = itemA.layers[layer];
        const gB = itemB.layers[layer];
        if (!gA || !gB) continue;

        const sumR = gA.radius + gB.radius;
        if (d < sumR - MESH_TOLERANCE) {
          return {
            solved: false,
            jammed: true,
            jamReason: '齿轮相互重叠卡死',
            gearStates: {},
            activeCount: activeGears.size,
            motorRpm,
            meshLinks: [],
            trainOrder: [],
            summary: { ...emptySummary, dirRelation: '卡死' },
          };
        }

        if (Math.abs(d - sumR) <= MESH_TOLERANCE) {
          const contactT = gA.radius / (gA.radius + gB.radius);
          const contactX = itemA.peg.x + (itemB.peg.x - itemA.peg.x) * contactT;
          const contactY = itemA.peg.y + (itemB.peg.y - itemA.peg.y) * contactT;
          adj.get(idA).push({
            to: idB,
            fromTeeth: gA.teeth,
            toTeeth: gB.teeth,
            kind: 'mesh',
            layer,
          });
          adj.get(idB).push({
            to: idA,
            fromTeeth: gB.teeth,
            toTeeth: gA.teeth,
            kind: 'mesh',
            layer,
          });
          meshLinks.push({
            from: idA,
            to: idB,
            kind: 'mesh',
            layer,
            contactX,
            contactY,
            fromTeeth: gA.teeth,
            toTeeth: gB.teeth,
          });
        }
      }
    }
  }

  // Add open belt drive connections (same-direction transmission between non-overlapping shafts)
  for (const belt of belts) {
    if (!belt || !belt.from || !belt.to || belt.from === belt.to) continue;
    const itemA = activeGears.get(belt.from);
    const itemB = activeGears.get(belt.to);
    if (!itemA || !itemB) continue;

    const gA = (belt.fromLayer !== undefined ? itemA.layers[belt.fromLayer] : null)
      || itemA.layers[itemA.primaryLayer]
      || itemA.type;
    const gB = (belt.toLayer !== undefined ? itemB.layers[belt.toLayer] : null)
      || itemB.layers[itemB.primaryLayer]
      || itemB.type;
    if (!gA || !gB) continue;

    const d = distance(itemA.peg, itemB.peg);
    if (d <= Math.abs(gA.radius - gB.radius) + 2) continue;

    adj.get(belt.from).push({
      to: belt.to,
      fromTeeth: gA.teeth,
      toTeeth: gB.teeth,
      kind: 'belt',
      layer: belt.fromLayer ?? itemA.primaryLayer,
    });
    adj.get(belt.to).push({
      to: belt.from,
      fromTeeth: gB.teeth,
      toTeeth: gA.teeth,
      kind: 'belt',
      layer: belt.toLayer ?? itemB.primaryLayer,
    });
    meshLinks.push({
      from: belt.from,
      to: belt.to,
      kind: 'belt',
      fromRadius: gA.radius,
      toRadius: gB.radius,
      fromTeeth: gA.teeth,
      toTeeth: gB.teeth,
    });
  }

  // BFS propagation from motor(s)
  const gearStates = {};
  const trainOrder = [];
  const queue = [];

  for (const motorId of motorPegIds) {
    const motor = activeGears.get(motorId);
    const signedRpm = motor.motorDir * motorRpm;
    gearStates[motorId] = {
      speed: 1.0,
      dir: motor.motorDir,
      angSpeed: motor.motorDir * 1.0,
      rpm: motorRpm,
      signedRpm,
      omegaRadS: rpmToRadPerSec(motorRpm),
      gearRatio: 1.0,
      torqueMultiplier: 1.0,
      stage: 1,
      teeth: motor.type.teeth,
      compoundTeeth: motor.compoundType ? motor.compoundType.teeth : null,
      primaryLayer: motor.primaryLayer,
      via: 'motor',
    };
    trainOrder.push(motorId);
    queue.push(motorId);
  }

  let jammed = false;
  let jamReason = '齿轮传动死锁 (奇数环或矛盾转速咬合)';

  while (queue.length > 0) {
    const currId = queue.shift();
    const currState = gearStates[currId];
    const neighbors = adj.get(currId) || [];

    for (const edge of neighbors) {
      const nextId = edge.to;
      const nextItem = activeGears.get(nextId);
      const expectedSignedSpeed = computeOutputRpm(
        currState.angSpeed,
        edge.fromTeeth,
        edge.toTeeth,
        edge.kind,
      );

      if (gearStates[nextId]) {
        if (Math.abs(gearStates[nextId].angSpeed - expectedSignedSpeed) > 0.001) {
          jammed = true;
          if (edge.kind === 'belt') {
            jamReason = '皮带与齿轮咬合转向冲突卡死';
          }
          break;
        }
      } else {
        const absSpeed = Math.abs(expectedSignedSpeed);
        const dir = expectedSignedSpeed >= 0 ? 1 : -1;
        const rpm = absSpeed * motorRpm;
        const gearRatio = absSpeed > 0 ? 1 / absSpeed : Infinity;
        gearStates[nextId] = {
          speed: absSpeed,
          dir,
          angSpeed: expectedSignedSpeed,
          rpm,
          signedRpm: expectedSignedSpeed * motorRpm,
          omegaRadS: rpmToRadPerSec(rpm),
          gearRatio,
          torqueMultiplier: gearRatio,
          stage: currState.stage + 1,
          teeth: nextItem.type.teeth,
          compoundTeeth: nextItem.compoundType ? nextItem.compoundType.teeth : null,
          primaryLayer: nextItem.primaryLayer,
          via: edge.kind === 'belt'
            ? 'belt'
            : (nextItem.compoundType ? 'compound' : 'mesh'),
        };
        trainOrder.push(nextId);
        queue.push(nextId);
      }
    }
    if (jammed) break;
  }

  if (jammed) {
    return {
      solved: false,
      jammed: true,
      jamReason,
      gearStates: {},
      activeCount: activeGears.size,
      motorRpm,
      meshLinks,
      trainOrder: [],
      summary: { ...emptySummary, dirRelation: '卡死' },
    };
  }

  // Compute telemetry summary
  const motorDir = gearStates[motorPegIds[0]].dir;
  let outputPegId = null;

  // Prefer target peg (in blueprint levels), else explicit isOutput, else highest-stage non-motor peg
  const targetPegs = safePegs.filter((p) => p.isTarget && gearStates[p.id]);
  if (targetPegs.length > 0) {
    outputPegId = targetPegs[targetPegs.length - 1].id;
  } else {
    const explicitOutputs = safePegs.filter((p) => p.isOutput && gearStates[p.id]);
    if (explicitOutputs.length > 0) {
      outputPegId = explicitOutputs[explicitOutputs.length - 1].id;
    } else if (trainOrder.length > 1) {
      outputPegId = trainOrder[trainOrder.length - 1];
    }
  }

  const hasBelt = meshLinks.some((l) => l.kind === 'belt' && gearStates[l.from] && gearStates[l.to]);
  const hasCompound = trainOrder.some((id) => Boolean(activeGears.get(id)?.compoundType));

  const outState = outputPegId ? gearStates[outputPegId] : null;
  const summary = {
    inputRpm: motorRpm,
    inputDir: motorDir,
    outputRpm: outState ? outState.rpm : 0,
    outputDir: outState ? outState.dir : 0,
    totalRatio: outState ? outState.gearRatio : null,
    torqueMultiplier: outState ? outState.torqueMultiplier : null,
    stages: trainOrder.length,
    dirRelation: outState
      ? (outState.dir === motorDir ? '同向' : '反向')
      : '未接通',
    outputPegId,
    hasBelt,
    hasCompound,
  };

  if (safePegs.some((peg) => peg.isTarget && !activeGears.has(peg.id))) {
    return {
      solved: false,
      jammed: false,
      gearStates,
      activeCount: activeGears.size,
      motorRpm,
      meshLinks,
      trainOrder,
      summary,
    };
  }

  // Check if all targets are reached and satisfy requirements
  let allTargetsSatisfied = true;
  let targetCount = 0;

  for (const [pegId, item] of activeGears.entries()) {
    if (item.isTarget) {
      targetCount += 1;
      const state = gearStates[pegId];
      if (!state) {
        allTargetsSatisfied = false;
        break;
      }
      if (item.targetReq.dir && state.dir !== item.targetReq.dir) {
        allTargetsSatisfied = false;
        break;
      }
      if (item.targetReq.maxSpeed && state.speed > item.targetReq.maxSpeed + 0.001) {
        allTargetsSatisfied = false;
        break;
      }
      if (item.targetReq.minSpeed && state.speed < item.targetReq.minSpeed - 0.001) {
        allTargetsSatisfied = false;
        break;
      }
    }
  }

  const solved = targetCount > 0 && allTargetsSatisfied;

  return {
    solved,
    jammed: false,
    gearStates,
    activeCount: activeGears.size,
    motorRpm,
    meshLinks,
    trainOrder,
    summary,
  };
}

export function calculateStars(solved, gearsUsed, optimalGears) {
  if (!solved) return 0;
  if (gearsUsed <= optimalGears) return 3;
  if (gearsUsed <= optimalGears + 1) return 2;
  return 1;
}

export function sanitizeProgress(raw) {
  const fallback = { cleared: {}, stars: {} };
  if (!raw || typeof raw !== 'object') return fallback;
  const cleared = {};
  const stars = {};
  if (raw.cleared && typeof raw.cleared === 'object') {
    for (const [k, v] of Object.entries(raw.cleared)) {
      if (v === true) cleared[k] = true;
    }
  }
  if (raw.stars && typeof raw.stars === 'object') {
    for (const [k, v] of Object.entries(raw.stars)) {
      if (typeof v === 'number' && v >= 1 && v <= 3) stars[k] = Math.floor(v);
    }
  }
  return { cleared, stars };
}
