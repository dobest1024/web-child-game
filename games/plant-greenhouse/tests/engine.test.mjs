import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATER_STATES,
  LIGHT_SIDES,
  LIGHT_SPECTRUMS,
  PLANT_ORGANS,
  SEED_DISPERSAL,
  evaluateGerminationCup,
  checkControlledExperiment,
  tempBellCurve,
  computeActionSpectrumRate,
  computePhotosynthesis,
  computeDiurnalGasBalance,
  computeDiurnalCurveSeries,
  computeTranspirationState,
  computeStemBend,
  evaluateOrganMatching,
  evaluateSeedDispersal,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Plant Greenhouse Life-Science Engine & Inquiry Missions', async (t) => {
  await t.test('evaluateGerminationCup handles optimal sprouting, dark sprouting, flood suffocation, air, and temperature bounds', () => {
    // 适宜条件（有光）：健康萌发
    const lit = evaluateGerminationCup({ water: 'moist', tempC: 25, air: true, light: true });
    assert.equal(lit.sprouted, true);
    assert.equal(lit.status, 'sprouted_green');
    assert.ok(lit.sproutHeightMm >= 30);
    assert.ok(lit.reason.length > 0);

    // 核心科学点：黑暗里 (light: false) 照样萌发，且因避光伸长更高
    const dark = evaluateGerminationCup({ water: 'moist', tempC: 25, air: true, light: false });
    assert.equal(dark.sprouted, true);
    assert.equal(dark.status, 'sprouted_dark');
    assert.equal(dark.isDarkSprout, true);
    assert.ok(dark.sproutHeightMm > lit.sproutHeightMm, 'Dark sprouts should stretch slightly taller than lit sprouts');

    // 边界温度 18℃ 与 32℃ 仍可萌发，但高度低于 25℃ 最适温度
    const coolEdge = evaluateGerminationCup({ water: 'moist', tempC: 18, air: true, light: true });
    const warmEdge = evaluateGerminationCup({ water: 'moist', tempC: 32, air: true, light: true });
    assert.equal(coolEdge.sprouted, true);
    assert.equal(warmEdge.sprouted, true);
    assert.ok(lit.sproutHeightMm > coolEdge.sproutHeightMm);
    assert.ok(lit.sproutHeightMm > warmEdge.sproutHeightMm);

    // 干燥缺水不发芽
    const dry = evaluateGerminationCup({ water: 'dry', tempC: 25, air: true, light: true });
    assert.equal(dry.sprouted, false);
    assert.equal(dry.sproutHeightMm, 0);
    assert.equal(dry.status, 'dormant_dry');

    // 完全淹没隔绝空气导致缺氧不发芽（即使 air: true）
    const flooded = evaluateGerminationCup({ water: 'flooded', tempC: 25, air: true, light: true });
    assert.equal(flooded.sprouted, false);
    assert.equal(flooded.sproutHeightMm, 0);
    assert.equal(flooded.status, 'suffocated');
    assert.equal(flooded.effectiveAir, false);

    // 密封隔绝空气不发芽
    const sealed = evaluateGerminationCup({ water: 'moist', tempC: 25, air: false, light: true });
    assert.equal(sealed.sprouted, false);
    assert.equal(sealed.sproutHeightMm, 0);
    assert.equal(sealed.status, 'no_air');

    // 过冷 (<18℃) 与过热 (>32℃) 不发芽
    const cold = evaluateGerminationCup({ water: 'moist', tempC: 17, air: true, light: true });
    assert.equal(cold.sprouted, false);
    assert.equal(cold.status, 'too_cold');

    const hot = evaluateGerminationCup({ water: 'moist', tempC: 33, air: true, light: true });
    assert.equal(hot.sprouted, false);
    assert.equal(hot.status, 'too_hot');
  });

  await t.test('checkControlledExperiment enforces strict single-variable control and rejects 2+ differing variables', () => {
    const baseOk = { water: 'moist', tempC: 25, air: true, light: true };

    // 1. 合法的单一变量对照
    const waterOk = checkControlledExperiment(baseOk, { ...baseOk, water: 'dry' }, 'water');
    assert.equal(waterOk.valid, true);
    assert.deepEqual(waterOk.changedVariables, ['water']);

    const floodOk = checkControlledExperiment(baseOk, { ...baseOk, water: 'flooded' }, 'water');
    assert.equal(floodOk.valid, true);
    assert.deepEqual(floodOk.changedVariables, ['water']);
    assert.equal(floodOk.evalB.status, 'suffocated');

    const airOk = checkControlledExperiment(baseOk, { ...baseOk, air: false }, 'air');
    assert.equal(airOk.valid, true);
    assert.deepEqual(airOk.changedVariables, ['air']);

    const tempOk = checkControlledExperiment(baseOk, { ...baseOk, tempC: 5 }, 'tempC');
    assert.equal(tempOk.valid, true);
    assert.deepEqual(tempOk.changedVariables, ['tempC']);

    // 光照对照：两杯均成功发芽且仅光照不同
    const lightOk = checkControlledExperiment(baseOk, { ...baseOk, light: false }, 'light');
    assert.equal(lightOk.valid, true);
    assert.deepEqual(lightOk.changedVariables, ['light']);
    assert.equal(lightOk.contrast, 'both_sprouted');

    // 2. 严格拒绝 2 个及以上变量同时改变（违背控制变量法）
    const twoVars = checkControlledExperiment(baseOk, { water: 'dry', tempC: 5, air: true, light: true }, 'water');
    assert.equal(twoVars.valid, false);
    assert.equal(twoVars.reason, 'multiple_variables');
    assert.deepEqual(twoVars.changedVariables, ['water', 'tempC']);

    const floodAndSealed = checkControlledExperiment(baseOk, { water: 'flooded', tempC: 25, air: false, light: true }, 'air');
    assert.equal(floodAndSealed.valid, false);
    assert.equal(floodAndSealed.reason, 'multiple_variables');
    assert.deepEqual(floodAndSealed.changedVariables, ['water', 'air']);

    const threeVars = checkControlledExperiment(baseOk, { water: 'dry', tempC: 6, air: true, light: false }, 'tempC');
    assert.equal(threeVars.valid, false);
    assert.equal(threeVars.reason, 'multiple_variables');
    assert.equal(threeVars.changedVariables.length, 3);

    // 3. 拒绝无差异、改错变量或无有效对比
    assert.equal(checkControlledExperiment(baseOk, { ...baseOk }, 'water').reason, 'no_difference');
    assert.equal(checkControlledExperiment(baseOk, { ...baseOk, tempC: 5 }, 'water').reason, 'wrong_variable');
    assert.equal(checkControlledExperiment(baseOk, { ...baseOk, tempC: 28 }, 'tempC').reason, 'both_sprouted');
    assert.equal(
      checkControlledExperiment({ ...baseOk, water: 'dry' }, { ...baseOk, water: 'dry', tempC: 5 }, 'tempC').reason,
      'neither_sprouted',
    );
  });

  await t.test('computePhotosynthesis models limiting-factor bottlenecks and temperature bell-curve physics', () => {
    // 温度钟形曲线：过冷 (<5℃) 与酷热 (>45℃) 趋近于 0，20..32℃ 保持巅峰
    assert.equal(tempBellCurve(0), 0);
    assert.ok(tempBellCurve(4) <= 0.05);
    assert.ok(tempBellCurve(20) >= 0.94);
    assert.equal(tempBellCurve(26), 1);
    assert.ok(tempBellCurve(32) >= 0.94);
    assert.ok(tempBellCurve(46) <= 0.05);
    assert.equal(tempBellCurve(50), 0);

    // 全优条件：高速光合 + 丰沛氧气泡
    const optimal = computePhotosynthesis({ lightPct: 90, waterPct: 90, co2Pct: 90, tempC: 26 });
    assert.equal(optimal.ratePct, 90);
    assert.ok(optimal.o2BubblesPerSec >= 10.5);
    assert.ok(optimal.glucoseRate >= 8.5);
    assert.equal(optimal.status, 'vigorous');
    assert.equal(optimal.limitingFactor, 'none');
    assert.equal(optimal.growthStage, 4);

    // 无光短板
    const dark = computePhotosynthesis({ lightPct: 0, waterPct: 90, co2Pct: 90, tempC: 25 });
    assert.equal(dark.ratePct, 0);
    assert.equal(dark.o2BubblesPerSec, 0);
    assert.equal(dark.limitingFactor, 'light');
    assert.equal(dark.status, 'no_light');

    // 水分短板（木桶效应）
    const dryLim = computePhotosynthesis({ lightPct: 95, waterPct: 12, co2Pct: 90, tempC: 26 });
    assert.equal(dryLim.ratePct, 12);
    assert.equal(dryLim.limitingFactor, 'water');

    // CO2 短板
    const co2Lim = computePhotosynthesis({ lightPct: 95, waterPct: 90, co2Pct: 15, tempC: 26 });
    assert.equal(co2Lim.ratePct, 15);
    assert.equal(co2Lim.limitingFactor, 'co2');

    // 极冷 (<5℃) 速率趋近 0
    const freezing = computePhotosynthesis({ lightPct: 95, waterPct: 90, co2Pct: 90, tempC: 3 });
    assert.ok(freezing.ratePct <= 3);
    assert.equal(freezing.limitingFactor, 'temperature');
    assert.equal(freezing.status, 'too_cold');

    // 酷热 (>45℃) 速率趋近 0
    const scorching = computePhotosynthesis({ lightPct: 95, waterPct: 90, co2Pct: 90, tempC: 47 });
    assert.ok(scorching.ratePct <= 3);
    assert.equal(scorching.limitingFactor, 'temperature');
    assert.equal(scorching.status, 'too_hot');
  });

  await t.test('phototropism, plant organs, and seed dispersal helpers work accurately', () => {
    const leftBend = computeStemBend('left');
    const topBend = computeStemBend('top');
    const rightBend = computeStemBend('right');
    assert.ok(leftBend.bendAngleDeg < 0);
    assert.equal(leftBend.auxinSide, 'right');
    assert.equal(topBend.bendAngleDeg, 0);
    assert.equal(topBend.auxinSide, 'even');
    assert.ok(rightBend.bendAngleDeg > 0);
    assert.equal(rightBend.auxinSide, 'left');

    // 植物器官配对
    assert.ok(PLANT_ORGANS.root && PLANT_ORGANS.stem && PLANT_ORGANS.leaf && PLANT_ORGANS.flower_fruit);
    assert.equal(evaluateOrganMatching({}).allCorrect, false);
    assert.equal(
      evaluateOrganMatching({
        absorb_water: 'root',
        transport_support: 'stem',
        make_food: 'leaf',
        reproduce_seeds: 'flower_fruit',
      }).allCorrect,
      true,
    );

    // 4 种种子传播方式契约验证
    assert.equal(SEED_DISPERSAL.dandelion.method, 'wind');
    assert.equal(SEED_DISPERSAL.coconut.method, 'water');
    assert.equal(SEED_DISPERSAL.cocklebur.method, 'animal');
    assert.equal(SEED_DISPERSAL.balsam.method, 'explosion');

    const dispPass = evaluateSeedDispersal({
      dandelion: 'wind',
      coconut: 'water',
      cocklebur: 'animal',
      balsam: 'explosion',
    });
    assert.equal(dispPass.allCorrect, true);
    assert.equal(dispPass.correctCount, 4);

    const dispFail = evaluateSeedDispersal({
      dandelion: 'water',
      coconut: 'wind',
      cocklebur: 'animal',
      balsam: 'explosion',
    });
    assert.equal(dispFail.allCorrect, false);
    assert.equal(dispFail.correctCount, 2);

    assert.ok(WATER_STATES.dry && WATER_STATES.moist && WATER_STATES.flooded);
    assert.ok(LIGHT_SIDES.left && LIGHT_SIDES.top && LIGHT_SIDES.right);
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

      // 严禁题干参数剧透（不出现目标百分比、具体摄氏度数值、或直接答案剧透）
      assert.doesNotMatch(level.question, /\d+\s*%/, `Level ${level.id} question spoils percentage parameter`);
      assert.doesNotMatch(level.question, /\d+\s*℃/, `Level ${level.id} question spoils temperature parameter`);
      assert.doesNotMatch(level.question, /调到\s*\d+|拉到\s*\d+/, `Level ${level.id} question spoils target slider value`);
      assert.doesNotMatch(level.question, /选择?\s*[ABC]\b/, `Level ${level.id} question spoils choice letter`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 带选择题的关卡未选或选错干扰项必须拦截
      if (level.goal.requiredChoice) {
        const missingRes = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missingRes.passed, false, `Level ${level.id} should fail when choice is missing`);
        assert.equal(missingRes.reason, 'choiceMissing');

        const distractor = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(distractor, `Level ${level.id} should provide distractor choices`);
        const wrongRes = evaluateMission({ ...level.sampleSolution, selectedChoice: distractor.id }, level);
        assert.equal(wrongRes.passed, false, `Level ${level.id} should reject distractor choice`);
        assert.equal(wrongRes.reason, 'choiceWrong');
      }
    }

    // 第 2 关额外验证：既支持“湿润 vs 全淹没”，也支持“通气 vs 密封”，但同时改两项被拒绝
    const lv2 = LEVELS[1];
    const lv2AirPass = evaluateMission({
      cupA: { water: 'moist', tempC: 25, air: true, light: true },
      cupB: { water: 'moist', tempC: 25, air: false, light: true },
    }, lv2);
    assert.equal(lv2AirPass.passed, true);

    const lv2TwoVarReject = evaluateMission({
      cupA: { water: 'moist', tempC: 25, air: true, light: true },
      cupB: { water: 'flooded', tempC: 25, air: false, light: true },
    }, lv2);
    assert.equal(lv2TwoVarReject.passed, false);
    assert.equal(lv2TwoVarReject.reason, 'multiple_variables');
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
      12: 9,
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

  await t.test('voice-map exports populated VOICE_MAP matching 12 unique kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'sprout_dark', 'control_error', 'photo_vigorous', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
      assert.equal(VOICE_MAP[item.key], `audio/voice/${item.key}.mp3`);
    }
    assert.equal(Object.keys(VOICE_MAP).length, VOICE_SCRIPTS.length);
  });

  await t.test('computeActionSpectrumRate models chlorophyll absorption peaks (White 100%, Red ~92%, Blue ~88%, Green ~18%)', () => {
    const white = computeActionSpectrumRate('white');
    const red = computeActionSpectrumRate('red');
    const blue = computeActionSpectrumRate('blue');
    const green = computeActionSpectrumRate('green');

    assert.ok(LIGHT_SPECTRUMS.white && LIGHT_SPECTRUMS.red && LIGHT_SPECTRUMS.blue && LIGHT_SPECTRUMS.green);
    assert.equal(white.ratePct, 100);
    assert.ok(red.ratePct >= 90 && red.ratePct <= 95, `Expected red ~92%, got ${red.ratePct}`);
    assert.ok(blue.ratePct >= 85 && blue.ratePct <= 91, `Expected blue ~88%, got ${blue.ratePct}`);
    assert.ok(green.ratePct >= 14 && green.ratePct <= 22, `Expected green ~18%, got ${green.ratePct}`);
    assert.ok(green.reflectedPct > 75, 'Chlorophyll should reflect most green light');
    assert.ok(red.ratePct > green.ratePct * 4);
    assert.ok(blue.ratePct > green.ratePct * 4);

    // Fallback to white for unknown wavelength
    assert.equal(computeActionSpectrumRate('unknown').id, 'white');

    // Modulating computePhotosynthesis with lightColor
    const whitePhoto = computePhotosynthesis({ lightPct: 90, waterPct: 90, co2Pct: 90, tempC: 26, lightColor: 'white' });
    const redPhoto = computePhotosynthesis({ lightPct: 90, waterPct: 90, co2Pct: 90, tempC: 26, lightColor: 'red' });
    const greenPhoto = computePhotosynthesis({ lightPct: 90, waterPct: 90, co2Pct: 90, tempC: 26, lightColor: 'green' });
    assert.equal(whitePhoto.ratePct, 90);
    assert.ok(redPhoto.ratePct >= 80 && redPhoto.ratePct <= 86);
    assert.ok(greenPhoto.ratePct <= 20, `Green light should sharply drop photosynthesis, got ${greenPhoto.ratePct}`);
    assert.equal(greenPhoto.limitingFactor, 'spectrum');
  });

  await t.test('computeDiurnalGasBalance models daytime net O2 release, nighttime respiration O2 consumption + CO2 release, and compensation crossings', () => {
    // 正午 12:00：光合远大于呼吸，净释放 O2，净吸收 CO2
    const noon = computeDiurnalGasBalance(12, 25, 85, 'white');
    assert.equal(noon.isDaytime, true);
    assert.ok(noon.solarPct >= 90);
    assert.ok(noon.netO2Release > 5, `Noon should have strong net O2 release, got ${noon.netO2Release}`);
    assert.ok(noon.netCO2Absorption > 5);
    assert.ok(noon.netCO2Release < -5);
    assert.equal(noon.phase, 'day_photosynthesis');

    // 深夜 02:00 与 22:00：无光照，仅呼吸作用，净消耗 O2（负值）并净释放 CO2（正值）
    const midnight = computeDiurnalGasBalance(2, 25, 85, 'white');
    assert.equal(midnight.isDaytime, false);
    assert.equal(midnight.solarPct, 0);
    assert.equal(midnight.grossO2Produced, 0);
    assert.ok(midnight.respirationO2Consumed > 1.5);
    assert.ok(midnight.netO2Release < -1.5, `Night should consume O2 (negative net release), got ${midnight.netO2Release}`);
    assert.ok(midnight.netCO2Release > 1.5, `Night should release CO2, got ${midnight.netCO2Release}`);
    assert.equal(midnight.phase, 'night_respiration');

    const lateNight = computeDiurnalGasBalance(22, 25, 85, 'white');
    assert.equal(lateNight.phase, 'night_respiration');
    assert.ok(lateNight.netO2Release < 0);

    // 绿光正午净 O2 远低于白光正午
    const greenNoon = computeDiurnalGasBalance(12, 25, 85, 'green');
    assert.ok(greenNoon.netO2Release < noon.netO2Release - 5);

    // 24h 曲线在黎明与黄昏各穿过 0（光补偿点）一次
    const curve = computeDiurnalCurveSeries(25, 85, 'white');
    assert.ok(curve.o2Points.length >= 48);
    let zeroCrossings = 0;
    for (let i = 1; i < curve.o2Points.length; i++) {
      const prev = curve.o2Points[i - 1].y;
      const curr = curve.o2Points[i].y;
      if ((prev <= 0 && curr > 0) || (prev >= 0 && curr < 0)) zeroCrossings++;
    }
    assert.equal(zeroCrossings, 2, '24h O2 curve should cross the compensation point at dawn and dusk');
  });

  await t.test('computeTranspirationState models guard cell opening in bright moist daylight and closure in drought or darkness', () => {
    const brightMoist = computeTranspirationState(90, 85, 26);
    assert.ok(brightMoist.aperturePct >= 70, `Expected wide open stomata, got ${brightMoist.aperturePct}`);
    assert.ok(brightMoist.transpirationMlPerHr >= 12, `Expected vigorous transpiration, got ${brightMoist.transpirationMlPerHr}`);
    assert.equal(brightMoist.status, 'wide_open');

    const drought = computeTranspirationState(90, 8, 28);
    assert.ok(drought.aperturePct <= 15, `Drought should close stomata tightly, got ${drought.aperturePct}`);
    assert.ok(drought.transpirationMlPerHr < brightMoist.transpirationMlPerHr * 0.25);
    assert.equal(drought.status, 'closed_drought');

    const dark = computeTranspirationState(0, 85, 22);
    assert.ok(dark.aperturePct <= 14, `Darkness should close stomata, got ${dark.aperturePct}`);
    assert.ok(dark.transpirationMlPerHr < brightMoist.transpirationMlPerHr * 0.25);
    assert.equal(dark.status, 'closed_dark');

    // Warm moist bright day transpires faster than cool moist bright day
    const cool = computeTranspirationState(90, 85, 14);
    assert.ok(brightMoist.transpirationMlPerHr > cool.transpirationMlPerHr);
  });

  await t.test('POE_PREDICTIONS covers all 12 missions plus pro experiments without parameter spoilers', () => {
    for (let id = 1; id <= 12; id++) {
      const p = POE_PREDICTIONS[id];
      assert.ok(p && p.prompt && Array.isArray(p.options) && p.options.length >= 3, `Missing POE for level ${id}`);
      assert.ok(p.options.some((o) => o.id === p.correctId), `Invalid correctId in POE ${id}`);
      assert.doesNotMatch(p.prompt, /\d+\s*%/);
      assert.doesNotMatch(p.prompt, /\d+\s*℃/);
    }
    for (const key of ['diurnal', 'spectrum_green', 'stomata', 'sandbox']) {
      const p = POE_PREDICTIONS[key];
      assert.ok(p && p.prompt && Array.isArray(p.options) && p.options.length >= 3, `Missing POE for ${key}`);
      assert.ok(p.options.some((o) => o.id === p.correctId));
    }
  });
});
