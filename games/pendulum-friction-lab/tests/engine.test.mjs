import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAVITY,
  ROLLING_FRICTION_DIVISOR,
  SURFACES,
  PLANET_GRAVITIES,
  PLANET_ORDER,
  getPlanetGravity,
  computePendulumPeriod,
  computePendulumEnergy,
  computeT2LRegression,
  checkControlledPendulumTest,
  computeEffectiveMu,
  computeCartMassKg,
  computeRampRun,
  computeRampEnergy,
  computeDynamometerPull,
  computeUphillPull,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Pendulum & Friction Mechanics Lab Engine', async (t) => {
  await t.test('computePendulumPeriod obeys Galileo length law and is strictly independent of massG', () => {
    const p25Light = computePendulumPeriod({ lengthCm: 25, massG: 50, amplitudeDeg: 10 });
    const p25Mid = computePendulumPeriod({ lengthCm: 25, massG: 100, amplitudeDeg: 10 });
    const p25Heavy = computePendulumPeriod({ lengthCm: 25, massG: 200, amplitudeDeg: 10 });

    // 严格与摆锤轻重无关
    assert.equal(p25Light.periodSec, p25Mid.periodSec);
    assert.equal(p25Mid.periodSec, p25Heavy.periodSec);
    assert.equal(p25Light.tenSwingsSec, p25Heavy.tenSwingsSec);
    assert.equal(p25Light.swingsPerMin, p25Heavy.swingsPerMin);

    // 真实周期验证：25 cm ≈ 1.00 s，100 cm ≈ 2.01 s
    assert.ok(Math.abs(p25Mid.periodSec - 1.005) < 0.01, `Expected 25cm period ~1.00s, got ${p25Mid.periodSec}`);
    assert.ok(Math.abs(p25Mid.tenSwingsSec - 10.05) < 0.1, `Expected 25cm 10 swings ~10.05s, got ${p25Mid.tenSwingsSec}`);

    const p50 = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 10 });
    const p100 = computePendulumPeriod({ lengthCm: 100, massG: 100, amplitudeDeg: 10 });

    assert.ok(p100.periodSec > p50.periodSec && p50.periodSec > p25Mid.periodSec);
    assert.ok(Math.abs(p100.periodSec - 2.01) < 0.01, `Expected 100cm period ~2.01s, got ${p100.periodSec}`);

    // 平方根规律：摆长 ×2 → 周期 ×√2；摆长 ×4 → 周期 ×2
    assert.ok(Math.abs(p50.periodSec / p25Mid.periodSec - Math.SQRT2) < 0.01);
    assert.ok(Math.abs(p100.periodSec / p25Mid.periodSec - 2) < 0.01);

    // 摆幅二阶微小修正：30° 比 5° 略微长一点
    const smallAmp = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 5 });
    const wideAmp = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 30 });
    assert.ok(wideAmp.periodSec > smallAmp.periodSec);
    assert.ok(wideAmp.periodSec - smallAmp.periodSec < 0.04);
  });

  await t.test('checkControlledPendulumTest enforces single-variable scientific discipline', () => {
    // 仅改变质量：合法且周期相同
    const massOk = checkControlledPendulumTest(
      { lengthCm: 50, massG: 50, amplitudeDeg: 10 },
      { lengthCm: 50, massG: 200, amplitudeDeg: 10 },
      'massG',
    );
    assert.equal(massOk.valid, true);
    assert.equal(massOk.samePeriod, true);
    assert.equal(massOk.periodDiffSec, 0);

    // 仅改变摆长：合法且周期变化
    const lenOk = checkControlledPendulumTest(
      { lengthCm: 25, massG: 100, amplitudeDeg: 10 },
      { lengthCm: 100, massG: 100, amplitudeDeg: 10 },
      'lengthCm',
    );
    assert.equal(lenOk.valid, true);
    assert.equal(lenOk.samePeriod, false);
    assert.equal(lenOk.periodChanged, true);
    assert.equal(lenOk.lengthRatio, 4);

    // 同时改变摆长和质量：违反控制变量法，应被拒绝
    const multiVar = checkControlledPendulumTest(
      { lengthCm: 25, massG: 50, amplitudeDeg: 10 },
      { lengthCm: 50, massG: 200, amplitudeDeg: 10 },
      'massG',
    );
    assert.equal(multiVar.valid, false);
    assert.equal(multiVar.reason, 'other_variable_changed');

    // 未改变目标变量：应被拒绝
    const unchanged = checkControlledPendulumTest(
      { lengthCm: 50, massG: 100, amplitudeDeg: 10 },
      { lengthCm: 50, massG: 100, amplitudeDeg: 10 },
      'mass',
    );
    assert.equal(unchanged.valid, false);
    assert.equal(unchanged.reason, 'target_unchanged');
  });

  await t.test('SURFACES, ramp angle, roughness, wheels, and load follow real mechanics physics', () => {
    assert.equal(SURFACES.ice.mu, 0.06);
    assert.equal(SURFACES.wood.mu, 0.22);
    assert.equal(SURFACES.towel.mu, 0.48);
    assert.equal(SURFACES.sandpaper.mu, 0.78);
    assert.equal(ROLLING_FRICTION_DIVISOR, 4.5);

    // 滚动摩擦将有效 μ 除以 4.5
    assert.ok(Math.abs(computeEffectiveMu('towel', true) - 0.48 / 4.5) < 1e-9);

    // 同倾角 30° 下，越粗糙滑行距离越短，粗砂纸无轮直接卡在斜坡上
    const rIce = computeRampRun({ angleDeg: 30, surfaceId: 'ice', loadBlocks: 0, hasWheels: false });
    const rWood = computeRampRun({ angleDeg: 30, surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    const rTowel = computeRampRun({ angleDeg: 30, surfaceId: 'towel', loadBlocks: 0, hasWheels: false });
    const rSand = computeRampRun({ angleDeg: 30, surfaceId: 'sandpaper', loadBlocks: 0, hasWheels: false });

    assert.equal(rIce.slidDown, true);
    assert.equal(rWood.slidDown, true);
    assert.equal(rTowel.slidDown, true);
    assert.equal(rSand.slidDown, false);
    assert.equal(rSand.slideDistanceM, 0);
    assert.ok(rIce.slideDistanceM > rWood.slideDistanceM);
    assert.ok(rWood.slideDistanceM > rTowel.slideDistanceM);
    assert.ok(rTowel.slideDistanceM > rSand.slideDistanceM);

    // 斜面越陡，坡底速度越快、滑行越远
    const w15 = computeRampRun({ angleDeg: 15, surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    const w30 = computeRampRun({ angleDeg: 30, surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    const w45 = computeRampRun({ angleDeg: 45, surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    assert.ok(w45.speedMs > w30.speedMs && w30.speedMs > w15.speedMs);
    assert.ok(w45.slideDistanceM > w30.slideDistanceM && w30.slideDistanceM > w15.slideDistanceM);

    // 装上小轮子：毛巾跑道上滑行距离大幅跃升，粗砂纸从卡住变为顺畅滑下
    const towelSlide = computeRampRun({ angleDeg: 28, surfaceId: 'towel', loadBlocks: 0, hasWheels: false });
    const towelRoll = computeRampRun({ angleDeg: 28, surfaceId: 'towel', loadBlocks: 0, hasWheels: true });
    assert.ok(towelRoll.slideDistanceM > towelSlide.slideDistanceM * 10);
    assert.ok(towelRoll.muEff < towelSlide.muEff);

    const sandRoll = computeRampRun({ angleDeg: 30, surfaceId: 'sandpaper', loadBlocks: 0, hasWheels: true });
    assert.equal(sandRoll.slidDown, true);
    assert.ok(sandRoll.slideDistanceM > 1.5);

    // 增加配重：同一表面上摩擦力 Ff 严格随质量成正比增大，而能量守恒下的平地滑行距离保持由 μ 主导不变
    const load0 = computeRampRun({ angleDeg: 30, surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    const load1 = computeRampRun({ angleDeg: 30, surfaceId: 'wood', loadBlocks: 1, hasWheels: false });
    const load3 = computeRampRun({ angleDeg: 30, surfaceId: 'wood', loadBlocks: 3, hasWheels: false });
    assert.equal(load0.slideDistanceM, load1.slideDistanceM);
    assert.equal(load1.slideDistanceM, load3.slideDistanceM);
    assert.ok(Math.abs(load1.frictionForceN / load0.frictionForceN - 2) < 0.01);
    assert.ok(Math.abs(load3.frictionForceN / load0.frictionForceN - 4) < 0.01);
  });

  await t.test('dynamometer pull force obeys F_f = muEff * m * g and uphill pull demonstrates ramp mechanical advantage', () => {
    const p0 = computeDynamometerPull({ surfaceId: 'wood', loadBlocks: 0, hasWheels: false });
    const p1 = computeDynamometerPull({ surfaceId: 'wood', loadBlocks: 1, hasWheels: false });
    const p3 = computeDynamometerPull({ surfaceId: 'wood', loadBlocks: 3, hasWheels: false });

    assert.equal(computeCartMassKg(0), 0.5);
    assert.equal(computeCartMassKg(1), 1.0);
    assert.equal(computeCartMassKg(3), 2.0);

    // 严格符合 μ * m * g
    assert.ok(Math.abs(p1.pullForceN - SURFACES.wood.mu * 1.0 * GRAVITY) < 0.005);
    assert.ok(Math.abs(p1.pullForceN / p0.pullForceN - 2) < 0.005);
    assert.ok(Math.abs(p3.pullForceN / p1.pullForceN - 2) < 0.005);

    // 装轮子后拉力减小为 1 / 4.5
    const p3Wheels = computeDynamometerPull({ surfaceId: 'wood', loadBlocks: 3, hasWheels: true });
    assert.ok(Math.abs(p3.pullForceN / p3Wheels.pullForceN - ROLLING_FRICTION_DIVISOR) < 0.02);

    // 沿斜面向上拉：更平缓 + 装轮子比竖直直接抬起大幅省力
    const steepRough = computeUphillPull({ angleDeg: 45, surfaceId: 'towel', loadBlocks: 2, hasWheels: false });
    const gentleRoll = computeUphillPull({ angleDeg: 18, surfaceId: 'wood', loadBlocks: 2, hasWheels: true });
    assert.equal(steepRough.savesForce, false);
    assert.equal(gentleRoll.savesForce, true);
    assert.ok(gentleRoll.uphillForceN < gentleRoll.liftWeightN * 0.5);
  });

  await t.test('all 12 levels across 3 chapters have zero parameter spoilers, fail initialState, and pass sampleSolution', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.equal(SANDBOX_MODE.isSandbox, true);
    assert.ok(SANDBOX_MODE.initialState);
    assert.ok(Array.isArray(SANDBOX_MODE.presets) && SANDBOX_MODE.presets.length >= 4);

    const ids = new Set();
    for (const level of LEVELS) {
      assert.ok(!ids.has(level.id), `Duplicate level id ${level.id}`);
      ids.add(level.id);
      assert.ok(level.initialState, `Level ${level.id} missing initialState`);
      assert.ok(level.sampleSolution, `Level ${level.id} missing sampleSolution`);
      assert.ok(level.hint && level.hint.length > 0, `Level ${level.id} missing hint`);
      assert.ok(
        level.scienceCard && level.scienceCard.title && level.scienceCard.body && level.scienceCard.formula,
        `Level ${level.id} missing complete scienceCard`,
      );

      // 严禁题干参数剧透（禁止直接泄露具体摆长厘米、精确斜面角度、摩擦系数数值或除数）
      assert.doesNotMatch(level.question, /\d+\s*(cm|厘米)/i, `Level ${level.id} question spoils length in cm`);
      assert.doesNotMatch(level.question, /\d+\s*°/, `Level ${level.id} question spoils ramp angle`);
      assert.doesNotMatch(level.question, /0\.(06|22|48|78)|4\.5|μ\s*=/, `Level ${level.id} question spoils mu coefficient`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 选择题关卡未选或选错都必须拦截
      if (level.goal.requiredChoice) {
        const missingRes = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missingRes.passed, false, `Level ${level.id} should fail when choice is missing`);
        assert.equal(missingRes.reason, 'choiceMissing');

        const distractor = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(distractor, `Level ${level.id} should have distractor choices`);
        const wrongRes = evaluateMission({ ...level.sampleSolution, selectedChoice: distractor.id }, level);
        assert.equal(wrongRes.passed, false, `Level ${level.id} should reject distractor choice`);
        assert.equal(wrongRes.reason, 'choiceWrong');
      }
    }

    // 第 2 关防作弊：未控制摆长时必须判定不通过
    const lv2 = LEVELS[1];
    const lv2Uncontrolled = evaluateMission({
      ...lv2.sampleSolution,
      pendulumLogs: [
        { lengthCm: 40, massG: 50, amplitudeDeg: 10 },
        { lengthCm: 60, massG: 200, amplitudeDeg: 10 },
      ],
    }, lv2);
    assert.equal(lv2Uncontrolled.passed, false);
    assert.equal(lv2Uncontrolled.reason, 'uncontrolledMassTest');

    // 第 12 关分别检验防滑失败与省力失败分支
    const lv12 = LEVELS[11];
    const lv12BrakeFail = evaluateMission({
      ...lv12.sampleSolution,
      brakeConfig: { angleDeg: 30, surfaceId: 'wood', loadBlocks: 2, hasWheels: false },
    }, lv12);
    assert.equal(lv12BrakeFail.passed, false);
    assert.equal(lv12BrakeFail.reason, 'brakeFailed');

    const lv12CarryFail = evaluateMission({
      ...lv12.sampleSolution,
      carryConfig: { surfaceId: 'towel', loadBlocks: 2, hasWheels: false },
    }, lv12);
    assert.equal(lv12CarryFail.passed, false);
    assert.equal(lv12CarryFail.reason, 'carryFailed');
  });

  await t.test('calculateStars and sanitizeProgress enforce valid bounds', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);

    const clean = sanitizeProgress({
      1: 3,
      2: '2',
      12: 5,
      0: 3,
      13: 3,
      abc: 2,
      4: 'bad',
      5: 0,
      6: -2,
      7: 0.4,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('voice-map exports VOICE_MAP stub object and 12 kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'sandbox', 'hint', 'wrong', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });

  await t.test('planet gravity presets (Earth/Moon/Mars/Jupiter) scale pendulum period accurately and keep mass independence', () => {
    assert.deepEqual(PLANET_ORDER, ['earth', 'moon', 'mars', 'jupiter']);
    assert.ok(Math.abs(PLANET_GRAVITIES.earth.g - 9.81) < 0.02);
    assert.equal(PLANET_GRAVITIES.moon.g, 1.62);
    assert.equal(PLANET_GRAVITIES.mars.g, 3.72);
    assert.equal(PLANET_GRAVITIES.jupiter.g, 24.79);
    assert.equal(getPlanetGravity('unknown').id, 'earth');

    const earth = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'earth' });
    const moon = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'moon' });
    const moonHeavy = computePendulumPeriod({ lengthCm: 50, massG: 200, amplitudeDeg: 10, planetId: 'moon' });
    const mars = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'mars' });
    const jupiter = computePendulumPeriod({ lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'jupiter' });

    assert.equal(moon.periodSec, moonHeavy.periodSec);
    assert.ok(moon.periodSec > mars.periodSec && mars.periodSec > earth.periodSec && earth.periodSec > jupiter.periodSec);
    assert.ok(Math.abs(moon.periodSec / earth.periodSec - Math.sqrt(9.81 / 1.62)) < 0.01);
    assert.ok(Math.abs(jupiter.periodSec / earth.periodSec - Math.sqrt(9.81 / 24.79)) < 0.01);

    const gravControlled = checkControlledPendulumTest(
      { lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'earth' },
      { lengthCm: 50, massG: 100, amplitudeDeg: 10, planetId: 'moon' },
      'gravityMs2',
    );
    assert.equal(gravControlled.valid, true);
    assert.equal(gravControlled.periodChanged, true);
  });

  await t.test('computePendulumEnergy strictly conserves Ek + Ep + Eth = Etotal across phase, damping, and gravity', () => {
    const peak = computePendulumEnergy({ lengthCm: 50, massG: 100, amplitudeDeg: 20, phase: 0, planetId: 'earth' });
    assert.equal(peak.kineticJ, 0);
    assert.equal(peak.speedMs, 0);
    assert.equal(peak.potentialPct, 100);
    assert.ok(peak.totalJ > 0);

    const bottom = computePendulumEnergy({ lengthCm: 50, massG: 100, amplitudeDeg: 20, phase: Math.PI / 2, planetId: 'earth' });
    assert.ok(bottom.potentialJ < 1e-5);
    assert.equal(bottom.kineticPct, 100);
    assert.ok(Math.abs(bottom.speedMs - bottom.maxSpeedMs) < 0.002);

    for (const ph of [0.35, 1.05, 2.2, 4.1]) {
      const e = computePendulumEnergy({
        lengthCm: 80,
        massG: 200,
        amplitudeDeg: 18,
        phase: ph,
        planetId: 'mars',
        thermalFraction: 0.25,
      });
      assert.ok(Math.abs((e.kineticJ + e.potentialJ + e.thermalJ) - e.totalJ) < 1e-4);
      assert.equal(e.thermalPct, 25);
    }

    const moonPeak = computePendulumEnergy({ lengthCm: 50, massG: 100, amplitudeDeg: 20, phase: 0, planetId: 'moon' });
    assert.ok(Math.abs(moonPeak.totalJ / peak.totalJ - 1.62 / 9.81) < 0.005);
  });

  await t.test('computeRampEnergy conserves total energy across idle, ramp, flat, stopped, and stuck states', () => {
    const baseCfg = { angleDeg: 30, surfaceId: 'wood', loadBlocks: 1, hasWheels: false };
    const run = computeRampRun(baseCfg);

    const eIdle = computeRampEnergy({ ...baseCfg, stage: 'idle' });
    assert.equal(eIdle.potentialPct, 100);
    assert.equal(eIdle.kineticJ, 0);
    assert.equal(eIdle.thermalJ, 0);

    const eMidRamp = computeRampEnergy({ ...baseCfg, stage: 'ramp', rampProgress: 0.5 });
    assert.ok(Math.abs((eMidRamp.kineticJ + eMidRamp.potentialJ + eMidRamp.thermalJ) - eMidRamp.totalJ) < 0.002);
    assert.ok(eMidRamp.kineticJ > 0 && eMidRamp.potentialJ > 0 && eMidRamp.thermalJ > 0);

    const eBottom = computeRampEnergy({ ...baseCfg, stage: 'ramp', rampProgress: 1.0 });
    assert.equal(eBottom.potentialJ, 0);
    assert.ok(Math.abs(eBottom.speedMs - run.speedMs) < 0.005);

    const eFlatMid = computeRampEnergy({ ...baseCfg, stage: 'flat', flatDistM: run.slideDistanceM * 0.5 });
    assert.equal(eFlatMid.potentialJ, 0);
    assert.ok(Math.abs((eFlatMid.kineticJ + eFlatMid.thermalJ) - eFlatMid.totalJ) < 0.002);
    assert.ok(eFlatMid.thermalJ > eBottom.thermalJ);

    const eStopped = computeRampEnergy({ ...baseCfg, stage: 'stopped' });
    assert.equal(eStopped.kineticJ, 0);
    assert.equal(eStopped.potentialJ, 0);
    assert.equal(eStopped.thermalPct, 100);

    const eStuck = computeRampEnergy({ angleDeg: 30, surfaceId: 'sandpaper', loadBlocks: 0, hasWheels: false, stage: 'stuck' });
    assert.equal(eStuck.potentialPct, 100);
    assert.equal(eStuck.kineticJ, 0);
  });

  await t.test('computeT2LRegression recovers Galileo straight-line slope and planet gravity', () => {
    const earthLogs = [25, 50, 75, 100].map((lengthCm) => ({ lengthCm, massG: 100, amplitudeDeg: 5, planetId: 'earth' }));
    const regEarth = computeT2LRegression(earthLogs, { planetId: 'earth' });
    assert.equal(regEarth.hasFit, true);
    assert.equal(regEarth.points.length, 4);
    assert.ok(regEarth.rSquared > 0.9999);
    assert.ok(Math.abs(regEarth.inferredGravityMs2 - 9.81) < 0.15);

    const moonLogs = [25, 60, 100].map((lengthCm) => ({ lengthCm, massG: 100, amplitudeDeg: 5, planetId: 'moon' }));
    const regMoon = computeT2LRegression(moonLogs, { planetId: 'moon' });
    assert.equal(regMoon.hasFit, true);
    assert.ok(regMoon.rSquared > 0.9999);
    assert.ok(regMoon.theoreticalSlopeCm > regEarth.theoreticalSlopeCm * 5);
    assert.ok(Math.abs(regMoon.inferredGravityMs2 - 1.62) < 0.05);
  });

  await t.test('all 12 levels and sandbox include valid non-blocking POE predict definitions', () => {
    for (const level of LEVELS) {
      assert.ok(level.predict && level.predict.prompt, `Level ${level.id} missing predict prompt`);
      assert.ok(Array.isArray(level.predict.options) && level.predict.options.length >= 2);
      assert.ok(
        level.predict.options.some((o) => o.id === level.predict.correctId),
        `Level ${level.id} predict correctId must match an option`,
      );
    }
    for (const app of ['pendulum', 'ramp', 'dynamometer']) {
      const p = SANDBOX_MODE.predictByApparatus[app];
      assert.ok(p && p.prompt && Array.isArray(p.options) && p.options.some((o) => o.id === p.correctId));
    }
  });
});
