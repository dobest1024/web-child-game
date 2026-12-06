import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  solveGears,
  canMesh,
  calculateStars,
  sanitizeProgress,
  GEAR_TYPES,
  computeGearRatio,
  computeOutputRpm,
  computeOutputTorque,
  computeCompoundRatio,
  rpmToRadPerSec,
  formatRatioLabel,
  computeBeltTangents,
} from '../engine.js';
import { LEVELS, CHAPTERS, LEVEL_POE, SANDBOX_PRESETS } from '../levels.js';

describe('Gear Lab Engine', () => {
  it('correctly calculates meshing distances between gear types', () => {
    const pegA = { x: 100, y: 100 };
    const pegB = { x: 175, y: 100 }; // dist = 75

    // S (30) + M (45) = 75 => should mesh
    assert.ok(canMesh(pegA, GEAR_TYPES.S, pegB, GEAR_TYPES.M));
    // S (30) + S (30) = 60 => should NOT mesh at 75
    assert.ok(!canMesh(pegA, GEAR_TYPES.S, pegB, GEAR_TYPES.S));
  });

  it('solves simple 3-gear transmission line', () => {
    const level1 = LEVELS[0];
    // Pegs: Motor (S at 180,200), Mid (at 255,200), Target (M at 345,200)
    // Placed: Mid = M
    const placed = { p_mid: 'M' };
    const result = solveGears(level1.pegs, placed);
    assert.equal(result.jammed, false);
    assert.equal(result.solved, true);

    // Motor rotates CW (dir: 1, speed: 1.0)
    assert.equal(result.gearStates['p_motor'].dir, 1);
    // Mid gear M rotates CCW (dir: -1, speed: 12/18 = 0.6667)
    assert.equal(result.gearStates['p_mid'].dir, -1);
    // Target gear M rotates CW (dir: 1, speed: 0.6667 * 18/18 = 0.6667)
    assert.equal(result.gearStates['p_target'].dir, 1);
  });

  it('detects mechanical gear jam when odd cycle of meshing gears is formed', () => {
    // Equilateral triangle of pegs with side 60
    // Three S gears (radius 30) placed at all 3 vertices
    const pegs = [
      { id: 'm', x: 100, y: 100, fixedGear: 'S', isMotor: true },
      { id: 'b', x: 160, y: 100, fixedGear: 'S' },
      { id: 'c', x: 130, y: 152, fixedGear: 'S' }, // dist ~ 60 to both m and b
    ];
    const result = solveGears(pegs, {});
    assert.equal(result.jammed, true);
    assert.equal(result.solved, false);
  });

  it('calculates stars based on gears used vs optimal budget', () => {
    assert.equal(calculateStars(false, 1, 1), 0);
    assert.equal(calculateStars(true, 1, 1), 3);
    assert.equal(calculateStars(true, 2, 1), 2);
    assert.equal(calculateStars(true, 4, 1), 1);
  });

  it('sanitizes saved progress records safely', () => {
    assert.deepEqual(sanitizeProgress(null), { cleared: {}, stars: {} });
    const raw = {
      cleared: { '1': true, 'bad': 'yes' },
      stars: { '1': 3, 'bad': -5 },
    };
    const clean = sanitizeProgress(raw);
    assert.deepEqual(clean.cleared, { '1': true });
    assert.deepEqual(clean.stars, { '1': 3 });
  });

  it('verifies all 12 levels have motor, target, and valid peg metadata', () => {
    assert.equal(LEVELS.length, 12);
    for (const lvl of LEVELS) {
      assert.ok(lvl.title, `Level ${lvl.id} has title`);
      assert.ok(lvl.tray.length > 0, `Level ${lvl.id} has tray gears`);
      assert.ok(lvl.optimalGears > 0, `Level ${lvl.id} has positive optimal gears`);

      const motor = lvl.pegs.find(p => p.isMotor);
      assert.ok(motor, `Level ${lvl.id} must have a motor peg`);
      const target = lvl.pegs.find(p => p.isTarget);
      assert.ok(target, `Level ${lvl.id} must have a target peg`);
    }
  });
});

it('all authored levels have a solution using only the available tray, and require a placement', () => {
  for (const level of LEVELS) {
    assert.equal(solveGears(level.pegs, {}).solved, false, `level ${level.id} starts solved`);
    const slots = level.pegs.filter((peg) => !peg.fixedGear);
    const counts = {};
    for (const gear of level.tray) counts[gear] = (counts[gear] || 0) + 1;
    function search(index, placed) {
      if (index === slots.length) return solveGears(level.pegs, placed).solved;
      if (search(index + 1, placed)) return true;
      for (const gear of Object.keys(counts)) {
        if (counts[gear] === 0) continue;
        counts[gear]--;
        placed[slots[index].id] = gear;
        if (search(index + 1, placed)) return true;
        delete placed[slots[index].id];
        counts[gear]++;
      }
      return false;
    }
    assert.ok(search(0, {}), `level ${level.id} has no playable solution`);
  }
});

it('does not ignore an unfilled target or accept an overspeed reduction gear', () => {
  const pegs = [
    { id: 'motor', x: 0, y: 0, fixedGear: 'L', isMotor: true },
    { id: 'target', x: 90, y: 0, fixedGear: 'S', isTarget: true, targetReq: { maxSpeed: 0.5 } },
  ];
  assert.equal(solveGears(pegs).solved, false);
  assert.equal(solveGears([...pegs.map(p => ({...p, targetReq: {}})), { id: 'missing', x: 300, y: 0, isTarget: true }]).solved, false);
});

describe('Pro Mechanical Physics Formulas & Sandbox Transmission', () => {
  it('computes exact gear ratio i = N_out / N_in, output RPM, and torque amplification', () => {
    // 12T driving 24T => i = 2.0 (2:1 reduction), omega_out = -0.5 * omega_in, torque = 2.0 * torque_in
    assert.equal(computeGearRatio(12, 24), 2);
    assert.equal(computeOutputRpm(60, 12, 24, 'mesh'), -30);
    assert.equal(computeOutputTorque(10, 12, 24), 20);
    assert.equal(formatRatioLabel(2), '2 : 1');

    // 24T driving 8T => i = 1/3 (1:3 speedup), omega_out = -3 * omega_in, torque = 1/3 * torque_in
    assert.ok(Math.abs(computeGearRatio(24, 8) - 1 / 3) < 1e-9);
    assert.ok(Math.abs(computeOutputRpm(30, 24, 8, 'mesh') - (-90)) < 1e-9);
    assert.ok(Math.abs(computeOutputTorque(12, 24, 8) - 4) < 1e-9);
    assert.equal(formatRatioLabel(1 / 3), '1 : 3');

    // Belt drive preserves rotation direction (+omega_in * N_in / N_out)
    assert.equal(computeOutputRpm(60, 24, 12, 'belt'), 120);
    assert.equal(computeOutputRpm(-60, 16, 8, 'belt'), -120);

    // Angular velocity conversion: 60 RPM == 2*pi rad/s
    assert.ok(Math.abs(rpmToRadPerSec(60) - Math.PI * 2) < 1e-9);
  });

  it('computes compound shaft total gear ratio i_total = prod(N_out_k / N_in_k)', () => {
    // 6:1 speed reducer: (8 -> 24) coaxial (12 -> 24) => i = 3 * 2 = 6
    const reducerRatio = computeCompoundRatio([
      { nIn: 8, nOut: 24 },
      { nIn: 12, nOut: 24 },
    ]);
    assert.equal(reducerRatio, 6);

    // 1:6 speed accelerator: (24 -> 8) coaxial (24 -> 12) => i = (1/3) * (1/2) = 1/6
    const accelRatio = computeCompoundRatio([
      { nIn: 24, nOut: 8 },
      { nIn: 24, nOut: 12 },
    ]);
    assert.ok(Math.abs(accelRatio - 1 / 6) < 1e-9);
  });

  it('solves belt drive same-direction transmission between non-touching shafts', () => {
    const pegs = [
      { id: 'm', x: 120, y: 200, isMotor: true, motorDir: 1 },
      { id: 'p2', x: 340, y: 200, isOutput: true },
    ];
    const result = solveGears(
      pegs,
      { m: 'L', p2: 'S' }, // 24T -> 12T over belt
      { motorRpm: 60, belts: [{ from: 'm', to: 'p2' }] },
    );
    assert.equal(result.jammed, false);
    assert.equal(result.gearStates.p2.dir, 1); // SAME direction as motor!
    assert.ok(Math.abs(result.gearStates.p2.rpm - 120) < 1e-6);
    assert.ok(Math.abs(result.gearStates.p2.gearRatio - 0.5) < 1e-6);
    assert.ok(Math.abs(result.gearStates.p2.torqueMultiplier - 0.5) < 1e-6);
    assert.equal(result.summary.dirRelation, '同向');
    assert.equal(result.summary.hasBelt, true);

    // External belt tangents should compute cleanly
    const tangents = computeBeltTangents(pegs[0], GEAR_TYPES.L.radius, pegs[1], GEAR_TYPES.S.radius);
    assert.ok(tangents && tangents.top && tangents.bottom);
  });

  it('detects kinematic jam when direct mesh and open belt connect the same two gears', () => {
    const pegs = [
      { id: 'm', x: 100, y: 200, isMotor: true, motorDir: 1 },
      { id: 'b', x: 190, y: 200 }, // dist = 90 = L(60) + S(30) => direct mesh (opposite dir)
    ];
    const result = solveGears(
      pegs,
      { m: 'L', b: 'S' },
      { motorRpm: 60, belts: [{ from: 'm', to: 'b' }] }, // open belt demands same dir!
    );
    assert.equal(result.jammed, true);
    assert.match(result.jamReason, /皮带/);
  });

  it('solves 2-plane coaxial compound gear train for 6:1 reducer and 1:6 accelerator', () => {
    const accelPreset = SANDBOX_PRESETS.find((p) => p.id === 'accelerator');
    const accelRes = solveGears(accelPreset.pegs, accelPreset.placedGears, {
      motorRpm: accelPreset.motorRpm,
      compoundGears: accelPreset.compoundGears,
      gearLayers: accelPreset.gearLayers,
      belts: accelPreset.belts,
    });
    assert.equal(accelRes.jammed, false);
    assert.equal(accelRes.summary.hasCompound, true);
    assert.equal(accelRes.summary.dirRelation, '同向');
    assert.ok(Math.abs(accelRes.summary.outputRpm - accelPreset.motorRpm * 6) < 1e-6);
    assert.ok(Math.abs(accelRes.summary.totalRatio - 1 / 6) < 1e-6);
    assert.ok(Math.abs(accelRes.summary.torqueMultiplier - 1 / 6) < 1e-6);

    const reducerPreset = SANDBOX_PRESETS.find((p) => p.id === 'reducer');
    const reducerRes = solveGears(reducerPreset.pegs, reducerPreset.placedGears, {
      motorRpm: reducerPreset.motorRpm,
      compoundGears: reducerPreset.compoundGears,
      gearLayers: reducerPreset.gearLayers,
      belts: reducerPreset.belts,
    });
    assert.equal(reducerRes.jammed, false);
    assert.equal(reducerRes.summary.hasCompound, true);
    assert.equal(reducerRes.summary.dirRelation, '同向');
    assert.ok(Math.abs(reducerRes.summary.outputRpm - reducerPreset.motorRpm / 6) < 1e-6);
    assert.ok(Math.abs(reducerRes.summary.totalRatio - 6) < 1e-6);
    assert.ok(Math.abs(reducerRes.summary.torqueMultiplier - 6) < 1e-6);

    const beltPreset = SANDBOX_PRESETS.find((p) => p.id === 'belt');
    const beltRes = solveGears(beltPreset.pegs, beltPreset.placedGears, {
      motorRpm: beltPreset.motorRpm,
      compoundGears: beltPreset.compoundGears,
      gearLayers: beltPreset.gearLayers,
      belts: beltPreset.belts,
    });
    assert.equal(beltRes.jammed, false);
    assert.equal(beltRes.summary.hasBelt, true);
    assert.equal(beltRes.summary.dirRelation, '同向');
    // 24T -> 12T (120 RPM) -> 16T (90 RPM)
    assert.ok(Math.abs(beltRes.gearStates.sb_2.rpm - 120) < 1e-6);
    assert.ok(Math.abs(beltRes.gearStates.sb_3.rpm - 90) < 1e-6);
  });

  it('verifies chapters cover all 12 levels and every level has a POE prediction prompt', () => {
    const covered = CHAPTERS.flatMap((c) => c.levelIndices);
    assert.equal(covered.length, 12);
    assert.equal(new Set(covered).size, 12);
    for (const lvl of LEVELS) {
      const poe = LEVEL_POE[lvl.id];
      assert.ok(poe && poe.prompt && poe.options.length >= 2 && poe.correctId, `Level ${lvl.id} POE`);
    }
  });
});
