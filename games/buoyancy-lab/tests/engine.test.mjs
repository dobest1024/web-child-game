import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIQUIDS,
  OBJECTS,
  MARBLE_MASS_G,
  ARCHIMEDES_BLOCKS,
  SUBMARINE_SPEC,
  computeSaltWaterDensity,
  computeClayHullVolume,
  createClayBoatObject,
  computeBuoyancy,
  computeLiquidColumnLayer,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  createCustomArchimedesBlock,
  computeSpringScaleImmersion,
  computeSubmarineBallast,
  computeHydrostaticPressure,
  computeDensityCurvePoints,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Buoyancy Lab Physics & Mission Engine', async (t) => {
  await t.test('LIQUIDS and OBJECTS define accurate elementary physics densities', () => {
    assert.equal(LIQUIDS.water.density, 1.00);
    assert.equal(LIQUIDS.oil.density, 0.82);
    assert.equal(LIQUIDS.honey.density, 1.42);
    assert.ok(LIQUIDS.saltwater);

    assert.equal(OBJECTS.foam.density, 0.18);
    assert.equal(OBJECTS.wood.density, 0.65);
    assert.equal(OBJECTS.ice.density, 0.92);
    assert.equal(OBJECTS.egg.density, 1.08);
    assert.equal(OBJECTS.clayBall.density, 1.60);
    assert.equal(OBJECTS.stone.density, 2.50);
    assert.equal(OBJECTS.iron.density, 7.80);
    assert.ok(OBJECTS.clayBoat);
  });

  await t.test('computeBuoyancy accurately computes Archimedes states, submerged ratios, forces, and displacement', () => {
    const foamWater = computeBuoyancy(OBJECTS.foam, LIQUIDS.water.density);
    assert.equal(foamWater.state, 'float');
    assert.equal(foamWater.submergedRatio, 0.18);
    assert.equal(foamWater.displacedMl, 18);
    assert.equal(foamWater.actualBuoyancyN, foamWater.weightN);
    assert.ok(foamWater.maxBuoyancyN > foamWater.weightN);

    const woodWater = computeBuoyancy(OBJECTS.wood, LIQUIDS.water.density);
    assert.equal(woodWater.state, 'float');
    assert.equal(woodWater.submergedRatio, 0.65);
    assert.equal(woodWater.displacedMl, 65);

    const iceWater = computeBuoyancy(OBJECTS.ice, LIQUIDS.water.density);
    assert.equal(iceWater.state, 'float');
    assert.equal(iceWater.submergedRatio, 0.92);
    assert.equal(iceWater.displacedMl, 92);

    // 同一块冰在食用油 (0.82) 中会沉底
    const iceOil = computeBuoyancy(OBJECTS.ice, LIQUIDS.oil.density);
    assert.equal(iceOil.state, 'sink');
    assert.equal(iceOil.submergedRatio, 1);
    assert.ok(iceOil.weightN > iceOil.maxBuoyancyN);

    // 铁块很重 (195g) 但体积小 (25cm³)，排开水量远小于浮冰 (92mL)
    const ironWater = computeBuoyancy(OBJECTS.iron, LIQUIDS.water.density);
    assert.equal(ironWater.state, 'sink');
    assert.equal(ironWater.submergedRatio, 1);
    assert.equal(ironWater.displacedMl, 25);
    assert.ok(ironWater.weightN > ironWater.maxBuoyancyN);
    assert.equal(ironWater.actualBuoyancyN, ironWater.maxBuoyancyN);
    assert.ok(iceWater.displacedMl > ironWater.displacedMl);

    // 石头沉底于淡水和蜂蜜
    assert.equal(computeBuoyancy(OBJECTS.stone, LIQUIDS.water.density).state, 'sink');
    assert.equal(computeBuoyancy(OBJECTS.stone, LIQUIDS.honey.density).state, 'sink');
  });

  await t.test('saltwater density progression makes egg sink at 0 spoons, suspend at 2, and float at >=3 spoons', () => {
    assert.equal(computeSaltWaterDensity(0), 1.00);
    assert.equal(computeSaltWaterDensity(1), 1.04);
    assert.equal(computeSaltWaterDensity(2), 1.08);
    assert.equal(computeSaltWaterDensity(3), 1.12);
    assert.equal(computeSaltWaterDensity(4), 1.16);
    assert.equal(computeSaltWaterDensity(5), 1.20);
    assert.equal(computeSaltWaterDensity(6), 1.24);
    assert.equal(computeSaltWaterDensity(7), 1.25);
    assert.equal(computeSaltWaterDensity(20), 1.25);
    assert.equal(computeSaltWaterDensity(-3), 1.00);

    // 生鸡蛋在 0、1 勺沉底，2 勺悬浮，>=3 勺浮出水面
    assert.equal(computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(0)).state, 'sink');
    assert.equal(computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(1)).state, 'sink');
    assert.equal(computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(2)).state, 'suspend');
    assert.equal(computeBuoyancy(OBJECTS.egg, 1.10).state, 'float');
    assert.equal(computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(3)).state, 'float');
    assert.equal(computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(5)).state, 'float');

    // 盐水越浓，鸡蛋浸入比例越小（浮得越高）
    const sub3 = computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(3)).submergedRatio;
    const sub6 = computeBuoyancy(OBJECTS.egg, computeSaltWaterDensity(6)).submergedRatio;
    assert.ok(sub6 < sub3, `Expected submergedRatio at 6 spoons (${sub6}) < 3 spoons (${sub3})`);
  });

  await t.test('clay ball sinks while hollow clay boat floats and sinks when overloaded with marbles', () => {
    // 实心橡皮泥球沉底
    assert.equal(computeBuoyancy(OBJECTS.clayBall, LIQUIDS.water.density).state, 'sink');

    // 造型度 0（实心球）沉底；造型度增加后浮起
    const ballForm = createClayBoatObject(0);
    assert.equal(computeClayHullVolume(0), 50);
    assert.equal(computeBuoyancy(ballForm, 1.00, 0).state, 'sink');

    const smallBoat = createClayBoatObject(45);
    assert.equal(computeBuoyancy(smallBoat, 1.00, 0).state, 'float');
    assert.equal(computeBuoyancy(smallBoat, 1.00, 3 * MARBLE_MASS_G).state, 'float');
    assert.equal(computeBuoyancy(smallBoat, 1.00, 4 * MARBLE_MASS_G).state, 'sink');

    // 大船可稳载 8 颗弹珠，但超载 11 颗时会沉底
    const bigBoat = createClayBoatObject(96);
    const load8 = computeBuoyancy(bigBoat, 1.00, 8 * MARBLE_MASS_G);
    const load11 = computeBuoyancy(bigBoat, 1.00, 11 * MARBLE_MASS_G);
    assert.equal(load8.state, 'float');
    assert.ok(load8.displacedMl > 170);
    assert.equal(load11.state, 'sink');

    // 直接使用 OBJECTS.clayBoat 空船浮起、超载下沉
    assert.equal(computeBuoyancy(OBJECTS.clayBoat, 1.00, 0).state, 'float');
    assert.equal(computeBuoyancy(OBJECTS.clayBoat, 1.00, 10 * MARBLE_MASS_G).state, 'sink');
  });

  await t.test('computeLiquidColumnLayer positions objects accurately in 4-layer and 3-layer density towers', () => {
    // 默认 4 层塔：油 (0.82) / 清水 (1.00) / 浓盐水 (1.20) / 蜂蜜 (1.42)
    assert.equal(computeLiquidColumnLayer(OBJECTS.foam.density).layerId, 'oil_surface');
    assert.equal(computeLiquidColumnLayer(OBJECTS.wood.density).layerId, 'oil_surface');
    assert.equal(computeLiquidColumnLayer(OBJECTS.ice.density).layerId, 'oil_water');
    assert.equal(computeLiquidColumnLayer(OBJECTS.egg.density).layerId, 'water_saltwater');
    assert.equal(computeLiquidColumnLayer(1.30).layerId, 'saltwater_honey');
    assert.equal(computeLiquidColumnLayer(OBJECTS.clayBall.density).layerId, 'bottom');
    assert.equal(computeLiquidColumnLayer(OBJECTS.stone.density).layerId, 'bottom');
    assert.equal(computeLiquidColumnLayer(OBJECTS.iron.density).layerId, 'bottom');

    // 3 层彩虹塔：蜂蜜 + 清水 + 食用油（无视输入顺序自动排序）
    const threeLayers = ['honey', 'oil', 'water'];
    assert.equal(computeLiquidColumnLayer(OBJECTS.wood.density, threeLayers).layerId, 'oil_surface');
    assert.equal(computeLiquidColumnLayer(OBJECTS.ice.density, threeLayers).layerId, 'oil_water');
    assert.equal(computeLiquidColumnLayer(OBJECTS.egg.density, threeLayers).layerId, 'water_honey');
    assert.equal(computeLiquidColumnLayer(OBJECTS.stone.density, threeLayers).layerId, 'bottom');
  });

  await t.test('all 12 levels across 3 chapters have zero parameter spoilers, fail initialState, and pass sampleSolution', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.equal(SANDBOX_MODE.isSandbox, true);
    assert.ok(SANDBOX_MODE.initialState);
    assert.ok(Array.isArray(SANDBOX_MODE.presets) && SANDBOX_MODE.presets.length >= 3);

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

      // 严禁题干参数剧透（不出现"加X勺盐"、密度数值阈值或滑块百分比）
      assert.doesNotMatch(level.question, /加\s*\d+\s*勺/, `Level ${level.id} question spoils salt spoon count`);
      assert.doesNotMatch(level.question, /1\.\d+/, `Level ${level.id} question spoils fluid density threshold`);
      assert.doesNotMatch(level.question, /滑块.*\d+|拉到\s*\d+/, `Level ${level.id} question spoils slider value`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 带选择题的关卡选错或未选都不可过关
      if (level.goal.requiredChoice || level.goal.requiredTowerPrediction) {
        const expected = level.goal.requiredChoice || level.goal.requiredTowerPrediction;
        const missingRes = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missingRes.passed, false, `Level ${level.id} should fail when choice is missing`);
        assert.equal(missingRes.reason, 'choiceMissing');

        const distractor = level.choices.find((c) => c.id !== expected);
        assert.ok(distractor, `Level ${level.id} should have distractor choices`);
        const wrongRes = evaluateMission({ ...level.sampleSolution, selectedChoice: distractor.id }, level);
        assert.equal(wrongRes.passed, false, `Level ${level.id} should reject distractor choice`);
        assert.equal(wrongRes.reason, 'choiceWrong');
      }
    }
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

  await t.test('voice-map exports VOICE_MAP stub and 12 kid-friendly VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'float', 'sink', 'salt_egg', 'clay_boat', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });

  await t.test('computeSpringScaleImmersion verifies F_tension = max(0, G - F_buoy) and Archimedes proof F_buoy = G_displaced', () => {
    // 铝块 (2.70 g/cm³, 100 cm³, 270 g -> G_air = 2.646 N) 在清水中浸入 0% / 50% / 100%
    const air = computeSpringScaleImmersion(ARCHIMEDES_BLOCKS.aluminum, 1.00, 0);
    assert.equal(air.weightAirN, 2.646);
    assert.equal(air.tensionN, 2.646);
    assert.equal(air.buoyancyN, 0);
    assert.equal(air.displacedMl, 0);
    assert.equal(air.displacedWeightN, 0);
    assert.equal(air.slack, false);

    const half = computeSpringScaleImmersion('aluminum', 1.00, 0.5);
    assert.equal(half.displacedMl, 50);
    assert.equal(half.displacedWeightN, 0.49);
    assert.equal(half.buoyancyN, 0.49);
    assert.equal(half.tensionN, 2.156);
    assert.equal(half.apparentLossN, 0.49);
    assert.equal(half.verified, true);

    const full = computeSpringScaleImmersion('aluminum', 1.00, 1.0);
    assert.equal(full.displacedMl, 100);
    assert.equal(full.displacedWeightN, 0.98);
    assert.equal(full.tensionN, 1.666);
    assert.equal(full.apparentLossN, 0.98);
    assert.equal(full.verified, true);

    // 蜂蜜 (1.42) 中全浸同一铝块，排开液重增大，弹簧拉力进一步减小
    const fullHoney = computeSpringScaleImmersion('aluminum', 1.42, 1.0);
    assert.equal(fullHoney.displacedMl, 100);
    assert.equal(fullHoney.displacedMassG, 142);
    assert.ok(fullHoney.buoyancyN > full.buoyancyN);
    assert.ok(fullHoney.tensionN < full.tensionN);
    assert.equal(fullHoney.verified, true);

    // 木块 (0.65 g/cm³) 浸入 100% 时浮力大于重力，弹簧拉力归零 (F_tension = max(0, G - F_buoy) = 0)
    const woodHalf = computeSpringScaleImmersion('wood', 1.00, 0.5);
    assert.equal(woodHalf.slack, false);
    assert.ok(woodHalf.tensionN > 0);
    assert.equal(woodHalf.verified, true);

    const woodFull = computeSpringScaleImmersion('wood', 1.00, 1.0);
    assert.equal(woodFull.tensionN, 0);
    assert.equal(woodFull.slack, true);
    assert.ok(woodFull.pressDownForceN > 0);

    // 自定义密度块边界约束
    const custom = createCustomArchimedesBlock(3.5, 100);
    assert.equal(custom.density, 3.5);
    assert.equal(custom.massG, 350);
    const customFull = computeSpringScaleImmersion(custom, 1.00, 1.0);
    assert.equal(customFull.verified, true);
    assert.equal(computeSpringScaleImmersion(custom, 1.00, 1.8).immersionRatio, 1);
    assert.equal(computeSpringScaleImmersion(custom, 1.00, -0.5).immersionRatio, 0);
  });

  await t.test('computeSubmarineBallast transitions cleanly across float / suspend / sink as density crosses 1.00 g/cm³', () => {
    assert.equal(SUBMARINE_SPEC.hullVolumeCm3, 1000);

    // 空压载舱 (0%) -> 800g / 1000cm³ = 0.80 g/cm³ -> 上浮
    const surface = computeSubmarineBallast(0, 1.00);
    assert.equal(surface.totalMassG, 800);
    assert.equal(surface.averageDensity, 0.8);
    assert.equal(surface.state, 'float');
    assert.equal(surface.actionLabel, '上浮');
    assert.equal(surface.depthEquilibrium, 'surface');
    assert.ok(surface.netForceN > 0);

    // 50% 注水 -> 1000g / 1000cm³ = 1.00 g/cm³ -> 悬浮平衡
    const hover = computeSubmarineBallast(0.5, 1.00);
    assert.equal(hover.totalMassG, 1000);
    assert.equal(hover.averageDensity, 1.0);
    assert.equal(hover.state, 'suspend');
    assert.equal(hover.actionLabel, '悬浮');
    assert.equal(hover.depthEquilibrium, 'neutral');
    assert.equal(hover.netForceN, 0);
    assert.equal(hover.neutralBallastRatio, 0.5);

    // 100% 满载注水 -> 1200g / 1000cm³ = 1.20 g/cm³ -> 下潜
    const dive = computeSubmarineBallast(1.0, 1.00);
    assert.equal(dive.totalMassG, 1200);
    assert.equal(dive.averageDensity, 1.2);
    assert.equal(dive.state, 'sink');
    assert.equal(dive.actionLabel, '下潜');
    assert.equal(dive.depthEquilibrium, 'seabed');
    assert.ok(dive.netForceN < 0);

    // 海水/浓盐水 (1.20 g/cm³) 中 50% 注水反而上浮，中性悬浮需要更多压载水
    const saltHoverCheck = computeSubmarineBallast(0.5, 1.20);
    assert.equal(saltHoverCheck.state, 'float');
    assert.ok(saltHoverCheck.neutralBallastRatio > 0.8);
    const saltNeutral = computeSubmarineBallast(saltHoverCheck.neutralBallastRatio, 1.20);
    assert.equal(saltNeutral.state, 'suspend');
  });

  await t.test('computeHydrostaticPressure accurately computes single-fluid and multi-layer P = ρgh', () => {
    assert.equal(computeHydrostaticPressure(0, 1.00).pressurePa, 0);
    assert.equal(computeHydrostaticPressure(-5, 1.00).pressurePa, 0);

    // 10 cm 清水: P = 1000 * 9.8 * 0.10 = 980 Pa
    const water10 = computeHydrostaticPressure(10, 1.00);
    assert.equal(water10.pressurePa, 980);
    assert.equal(water10.localDensity, 1.00);

    // 10 cm 蜂蜜: P = 1420 * 9.8 * 0.10 = 1391.6 Pa
    const honey10 = computeHydrostaticPressure(10, 1.42);
    assert.equal(honey10.pressurePa, 1391.6);

    // 多层塔累计压强：5 cm 油 (0.82) + 5 cm 清水 (1.00) -> 0.82*98*5 + 1.00*98*5 = 401.8 + 490 = 891.8 Pa
    const towerCols = [
      { id: 'oil', name: '食用油', density: 0.82, thicknessCm: 5 },
      { id: 'water', name: '淡水', density: 1.00, thicknessCm: 5 },
      { id: 'honey', name: '蜂蜜', density: 1.42, thicknessCm: 5 },
    ];
    const inOil = computeHydrostaticPressure(2.5, 1.00, towerCols);
    assert.equal(inOil.layerId, 'oil');
    assert.equal(inOil.localDensity, 0.82);
    assert.equal(inOil.pressurePa, 200.9);

    const inWaterBottom = computeHydrostaticPressure(10, 1.00, towerCols);
    assert.equal(inWaterBottom.layerId, 'water');
    assert.equal(inWaterBottom.pressurePa, 891.8);

    const inHoney = computeHydrostaticPressure(12, 1.00, towerCols);
    assert.equal(inHoney.layerId, 'honey');
    assert.equal(inHoney.localDensity, 1.42);
    assert.ok(inHoney.pressurePa > inWaterBottom.pressurePa);
  });

  await t.test('computeDensityCurvePoints and POE_PREDICTIONS cover curves and all lab scenarios', () => {
    const curves = computeDensityCurvePoints(OBJECTS.egg, 0, 0.6, 1.5, 18);
    assert.equal(curves.buoyancyPoints.length, 19);
    assert.equal(curves.submergedPoints.length, 19);
    // 鸡蛋密度 1.08：0.60 时浸没 100%，1.50 时浸没 72%
    assert.equal(curves.submergedPoints[0].y, 100);
    assert.ok(curves.submergedPoints[18].y < 75);
    assert.ok(curves.buoyancyPoints[18].y >= curves.buoyancyPoints[0].y);

    for (const lv of LEVELS) {
      assert.ok(POE_PREDICTIONS[lv.id], `Missing POE prediction for level ${lv.id}`);
      assert.ok(POE_PREDICTIONS[lv.id].options.length >= 2);
    }
    for (const key of ['sandbox_single', 'sandbox_tower', 'sandbox_archimedes', 'sandbox_submarine']) {
      assert.ok(POE_PREDICTIONS[key], `Missing POE prediction for ${key}`);
    }
  });
});
