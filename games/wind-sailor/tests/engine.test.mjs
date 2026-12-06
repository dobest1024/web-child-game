import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateApparentWindAngle,
  calculateSignedWindAngle,
  isInNoGoZone,
  calculateThrust,
  checkCollision,
  isAtDestination,
  calculateStars,
  sanitizeProgress,
  computeOptimalSailAngle,
  computeBernoulliCoeffs,
  classifySailingState,
  computeAeroForces,
  computePolarSpeedCurve,
  sampleAirflowField,
} from '../engine.js';
import {
  LEVELS,
  CHAPTERS,
  WIND_TUNNEL_PRESETS,
  POE_QUESTIONS,
} from '../levels.js';

test('Wind Sailor Engine', async (t) => {
  await t.test('calculates apparent wind angle accurately', () => {
    // 船头向东 (90°)，风从西边吹来 (270°) -> 顺风 (180°)
    assert.equal(calculateApparentWindAngle(90, 270), 180);

    // 船头向东 (90°)，风从东边吹来 (90°) -> 正顶风 (0°)
    assert.equal(calculateApparentWindAngle(90, 90), 0);

    // 船头向东 (90°)，风从北边吹来 (0°) -> 侧风 (90°)
    assert.equal(calculateApparentWindAngle(90, 0), 90);
  });

  await t.test('detects No-Go Zone correctly (< 45 degrees)', () => {
    assert.ok(isInNoGoZone(90, 90)); // 0°
    assert.ok(isInNoGoZone(90, 110)); // 20°
    assert.ok(!isInNoGoZone(90, 150)); // 60°
    assert.ok(!isInNoGoZone(90, 270)); // 180°
  });

  await t.test('calculates sail thrust according to aerodynamics', () => {
    // 禁航区应产生负阻力
    assert.ok(calculateThrust(90, 90) < 0);

    // 侧风区产生强劲升力 (> 0.5)
    assert.ok(calculateThrust(90, 0) > 0.6);

    // 顺风产生正推力
    assert.ok(calculateThrust(90, 270) > 0.6);
  });

  await t.test('detects collisions and destination arrivals', () => {
    assert.ok(checkCollision(100, 100, 10, 110, 100, 10));
    assert.ok(!checkCollision(100, 100, 10, 200, 200, 10));

    assert.ok(isAtDestination(500, 100, 500, 100, 30));
    assert.ok(!isAtDestination(100, 100, 500, 100, 30));
  });

  await t.test('calculates stars and sanitizes progress', () => {
    assert.equal(calculateStars(10, 15, 0), 3);
    assert.equal(calculateStars(20, 15, 0), 2);
    assert.equal(calculateStars(10, 15, 1), 1);

    const clean = sanitizeProgress({ 1: 3, 2: '2', xyz: 4 });
    assert.equal(clean[1], 3);
    assert.equal(clean[2], 2);
    assert.equal(clean.xyz, undefined);
  });

  await t.test('verifies all 12 authored levels have valid physics properties', () => {
    assert.equal(LEVELS.length, 12);
    for (const lvl of LEVELS) {
      assert.ok(lvl.start && lvl.dest);
      assert.ok(lvl.wind && typeof lvl.wind.deg === 'number');
      assert.ok(lvl.parTime >= 10);
      assert.ok(Array.isArray(lvl.obstacles));
    }
  });
});

test('Pro Aerodynamics: Force Decomposition, Bernoulli AoA, Keel & Polar Curve', async (t) => {
  await t.test('computes signed wind angle distinguishing starboard vs port tack', () => {
    // 船头朝北 (0°)，风从东 (90°) 吹来 -> 右舷 (+90°)
    assert.equal(calculateSignedWindAngle(0, 90), 90);
    // 船头朝北 (0°)，风从西 (270°) 吹来 -> 左舷 (-90°)
    assert.equal(calculateSignedWindAngle(0, 270), -90);
    // 正顺风 (180°)
    assert.equal(calculateSignedWindAngle(90, 270), 180);
  });

  await t.test('models Bernoulli lift & drag coefficients across angle of attack', () => {
    const luff = computeBernoulliCoeffs(1);
    assert.equal(luff.cl, 0);
    assert.equal(luff.luffing, true);

    const optimal = computeBernoulliCoeffs(19);
    assert.ok(optimal.cl > 1.3, `Expected strong Bernoulli lift near 19°, got ${optimal.cl}`);
    assert.ok(optimal.cd < 0.3, `Expected low laminar drag near 19°, got ${optimal.cd}`);
    assert.ok(optimal.cl / optimal.cd > 5, 'Lift-to-drag ratio should peak in attached flow');

    const downwindPlate = computeBernoulliCoeffs(90);
    assert.ok(downwindPlate.cl < 0.05, 'Perpendicular downwind sail produces negligible lift');
    assert.ok(downwindPlate.cd > 1.1, 'Perpendicular downwind sail produces strong drag push');
  });

  await t.test('computes monotonic optimal sail angle and rewards optimal Bernoulli trim', () => {
    const closeHauled = computeOptimalSailAngle(45);
    const beamReach = computeOptimalSailAngle(95);
    const downwind = computeOptimalSailAngle(180);
    assert.ok(closeHauled < beamReach && beamReach < downwind);
    assert.ok(downwind >= 80 && downwind <= 90);

    // 在横风 95° 下，最佳帆角应产生显著高于“过松抖帆”和“过紧失速”的净推力与船速
    const optAero = computeAeroForces({ twaDeg: 95, windSpeedKt: 16, keelEnabled: true });
    const luffAero = computeAeroForces({ twaDeg: 95, windSpeedKt: 16, sailAngleDeg: 88, keelEnabled: true });
    const overSheeted = computeAeroForces({ twaDeg: 95, windSpeedKt: 16, sailAngleDeg: 4, keelEnabled: true });

    assert.ok(optAero.netThrustN > luffAero.netThrustN, 'Optimal trim must beat luffing sail');
    assert.ok(optAero.netThrustN > overSheeted.netThrustN, 'Optimal trim must beat over-sheeted stalled sail');
    assert.ok(optAero.boatSpeedKt > luffAero.boatSpeedKt);
    assert.ok(optAero.boatSpeedKt > overSheeted.boatSpeedKt);
  });

  await t.test('decomposes Lift, Drag, Keel lateral counter-force, and Net Forward Thrust accurately', () => {
    // 1. 迎风抢风 55° (开启龙骨)
    const upwind = computeAeroForces({ twaDeg: 55, windSpeedKt: 16, keelEnabled: true });
    assert.ok(upwind.liftN > 400, 'Upwind sailing relies on strong Bernoulli lift');
    assert.ok(upwind.dragN > 50, 'Aerodynamic drag is positive');
    assert.ok(upwind.keelForceN > upwind.lateralAeroN * 0.85, 'Keel cancels most of the lateral force');
    assert.ok(upwind.netThrustN > 100, 'Lift + keel decomposition yields strong forward thrust upwind');
    assert.ok(upwind.boatSpeedKt > 5);
    assert.ok(upwind.leewayDeg < 12, 'Keel keeps sideways leeway angle small');
    assert.equal(upwind.vectors.netThrust.x, 0);
    assert.ok(upwind.vectors.netThrust.y < 0, 'Forward thrust points toward bow (-y)');
    assert.ok(upwind.vectors.keel.x > 0, 'Keel resists leeward (-x) drift by pushing starboard (+x)');

    // 2. 相同迎风角关闭龙骨 -> 龙骨反力骤降、侧漂角大增、前进推力与船速显著下降
    const noKeel = computeAeroForces({ twaDeg: 55, windSpeedKt: 16, keelEnabled: false });
    assert.ok(noKeel.keelForceN < upwind.keelForceN * 0.35, 'Disabling keel collapses lateral counter-force');
    assert.ok(noKeel.leewayDeg > 40, `Expected dramatic sideways leeway without keel, got ${noKeel.leewayDeg}°`);
    assert.ok(noKeel.driftSpeedKt > noKeel.forwardSpeedKt, 'Without keel, boat drifts sideways faster than forward');
    assert.ok(noKeel.netThrustN < upwind.netThrustN * 0.6);
    assert.equal(noKeel.regime.id, 'leeway');

    // 3. 顶风禁航区 (20°) -> 净推力为负，航速归零
    const nogo = computeAeroForces({ twaDeg: 20, windSpeedKt: 16, keelEnabled: true });
    assert.equal(nogo.inNoGoZone, true);
    assert.ok(nogo.netThrustN <= 0);
    assert.equal(nogo.boatSpeedKt, 0);
    assert.equal(nogo.regime.id, 'no-go');

    // 4. 正顺风 (180°) -> 升力为 0，纯风阻推动
    const running = computeAeroForces({ twaDeg: 180, windSpeedKt: 16, keelEnabled: true });
    assert.equal(running.liftN, 0);
    assert.ok(running.dragN > 100);
    assert.ok(running.netThrustN > 100);
    assert.equal(running.regime.id, 'running');
  });

  await t.test('generates realistic Polar Speed vs Wind-Angle curve (computePolarSpeedCurve)', () => {
    const polar = computePolarSpeedCurve({ windSpeedKt: 15, stepDeg: 5 });
    assert.equal(polar.points[0].twa, 0);
    assert.equal(polar.points[polar.points.length - 1].twa, 180);

    // 0°~40° 禁航区速度为 0
    const noGoPoints = polar.points.filter((p) => p.twa <= 40);
    assert.ok(noGoPoints.length >= 9);
    for (const p of noGoPoints) {
      assert.equal(p.speedKt, 0, `Expected 0 kt in No-Go Zone at ${p.twa}°`);
    }

    // 峰值落在横风高速区 (~90°~110°) 且显著快于正顺风 (180°)
    assert.ok(
      polar.peak.twa >= 85 && polar.peak.twa <= 115,
      `Expected polar peak in beam reach (85°~115°), got ${polar.peak.twa}°`,
    );
    assert.ok(
      polar.peak.speedKt > polar.downwindSpeedKt * 1.35,
      `Beam reach peak (${polar.peak.speedKt} kt) must clearly exceed downwind (${polar.downwindSpeedKt} kt)`,
    );

    // 强风极速高于弱风极速
    const stronger = computePolarSpeedCurve({ windSpeedKt: 25, stepDeg: 5 });
    assert.ok(stronger.peak.speedKt > polar.peak.speedKt);
  });

  await t.test('samples Bernoulli leeward acceleration vs windward high-pressure deceleration', () => {
    const beamAero = computeAeroForces({ twaDeg: 95, windSpeedKt: 16, keelEnabled: true });
    // 背风凸面 (-x 方向靠近帆面) vs 迎风凹面 (+x 方向靠近帆面)
    const leeward = sampleAirflowField(-0.35, -0.15, beamAero);
    const windward = sampleAirflowField(0.35, 0.15, beamAero);
    const freeStream = sampleAirflowField(2.5, 2.5, beamAero);

    assert.ok(leeward.localWindKt > beamAero.apparentWindKt, 'Leeward convex face accelerates airflow');
    assert.ok(leeward.pressureDeltaPa < 0, 'Faster leeward airflow lowers static pressure (Bernoulli)');
    assert.equal(leeward.zoneType, 'leeward');

    assert.ok(windward.localWindKt < beamAero.apparentWindKt, 'Windward concave face slows airflow');
    assert.ok(windward.pressureDeltaPa > 0, 'Slower windward airflow raises static pressure');
    assert.equal(windward.zoneType, 'windward');

    assert.equal(freeStream.zoneType, 'free');
    assert.ok(Math.abs(freeStream.pressureDeltaPa) < 5);
  });

  await t.test('validates sailing state classifier, chapters, presets, and POE prompts', () => {
    assert.equal(classifySailingState(15, true).id, 'no-go');
    assert.equal(classifySailingState(55, true).id, 'close-hauled');
    assert.equal(classifySailingState(100, true).id, 'beam-reach');
    assert.equal(classifySailingState(145, true).id, 'broad-reach');
    assert.equal(classifySailingState(175, true).id, 'running');
    assert.equal(classifySailingState(55, false).id, 'leeway');

    assert.equal(CHAPTERS.length, 3);
    const coveredLevels = CHAPTERS.flatMap((c) => c.levelIndices);
    assert.equal(coveredLevels.length, 12);
    assert.equal(new Set(coveredLevels).size, 12);

    assert.ok(WIND_TUNNEL_PRESETS.length >= 4);
    assert.ok(WIND_TUNNEL_PRESETS.some((p) => p.keelEnabled === false));
    assert.ok(Object.keys(POE_QUESTIONS).length >= 3);
  });
});
