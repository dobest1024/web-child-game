import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATE_INFO,
  ALL_TRANSITIONS,
  SANDBOX_CONFIG,
  DRY_ICE_SUBLIMATION_C,
  ALTITUDE_PRESSURE_PRESETS,
  createSandboxState,
  evaluateSandboxStep,
  computeBoilingPointC,
  computeAltitudeFromPressure,
  computeMolecularSpeedMs,
  createHeatingCurveState,
  computeHeatingCurveStep,
  computeDryIceState,
  sampleThermalProbe,
  getWaterState,
  getTransitionProcess,
  normalizeSurfaceArea,
  computeEvaporationRate,
  getEvaporationLevel,
  getWeatherPhenomenon,
  advanceWaterCycle,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('States Lab Physics & Mission Engine', async (t) => {
  await t.test('getWaterState classifies solid, liquid, and gas accurately at thresholds', () => {
    assert.equal(getWaterState(-20), 'solid');
    assert.equal(getWaterState(-1), 'solid');
    assert.equal(getWaterState(0), 'solid');
    assert.equal(getWaterState(1), 'liquid');
    assert.equal(getWaterState(25), 'liquid');
    assert.equal(getWaterState(99), 'liquid');
    assert.equal(getWaterState(100), 'gas');
    assert.equal(getWaterState(120), 'gas');
    assert.ok(STATE_INFO.solid && STATE_INFO.liquid && STATE_INFO.gas);
  });

  await t.test('getTransitionProcess returns all 6 scientific phase transitions and null when unchanged', () => {
    const melting = getTransitionProcess('solid', 'liquid');
    assert.equal(melting.id, 'melting');
    assert.match(melting.name, /融化/);
    assert.equal(melting.heatFlow, '吸热');

    const freezing = getTransitionProcess('liquid', 'solid');
    assert.equal(freezing.id, 'freezing');
    assert.match(freezing.name, /凝固/);
    assert.equal(freezing.heatFlow, '放热');

    const vaporization = getTransitionProcess('liquid', 'gas');
    assert.equal(vaporization.id, 'vaporization');
    assert.match(vaporization.name, /汽化/);

    const condensation = getTransitionProcess('gas', 'liquid');
    assert.equal(condensation.id, 'condensation');
    assert.match(condensation.name, /液化/);

    const sublimation = getTransitionProcess('solid', 'gas');
    assert.equal(sublimation.id, 'sublimation');
    assert.match(sublimation.name, /升华/);

    const deposition = getTransitionProcess('gas', 'solid');
    assert.equal(deposition.id, 'deposition');
    assert.match(deposition.name, /凝华/);

    assert.equal(getTransitionProcess('liquid', 'liquid'), null);
    assert.equal(getTransitionProcess('solid', 'solid'), null);
    assert.equal(getTransitionProcess('unknown', 'liquid'), null);
  });

  await t.test('computeEvaporationRate is strictly monotonic in temperature, wind, and surfaceArea', () => {
    // 1. 温度越高，蒸发越快（覆盖自由实验台 -30℃~130℃ 全范围）
    const temps = [-30, -20, -15, -5, 0, 10, 25, 45, 80, 100, 110, 130];
    for (let i = 1; i < temps.length; i++) {
      const prev = computeEvaporationRate({ tempC: temps[i - 1], wind: 1, surfaceArea: 2 });
      const curr = computeEvaporationRate({ tempC: temps[i], wind: 1, surfaceArea: 2 });
      assert.ok(prev > 0, `Expected positive rate at ${temps[i - 1]}℃, got ${prev}`);
      assert.ok(curr > prev, `Expected rate at ${temps[i]}℃ (${curr}) > ${temps[i - 1]}℃ (${prev})`);
    }

    // 2. 风速越大，蒸发越快
    for (let w = 1; w <= 3; w++) {
      const prev = computeEvaporationRate({ tempC: 25, wind: w - 1, surfaceArea: 2 });
      const curr = computeEvaporationRate({ tempC: 25, wind: w, surfaceArea: 2 });
      assert.ok(curr > prev, `Expected rate at wind ${w} (${curr}) > wind ${w - 1} (${prev})`);
    }

    // 3. 表面积越大（数字与字符串别名），蒸发越快
    const folded = computeEvaporationRate({ tempC: 25, wind: 1, surfaceArea: 'folded' });
    const half = computeEvaporationRate({ tempC: 25, wind: 1, surfaceArea: 'half' });
    const spread = computeEvaporationRate({ tempC: 25, wind: 1, surfaceArea: 'spread' });
    assert.ok(half > folded, `Expected half (${half}) > folded (${folded})`);
    assert.ok(spread > half, `Expected spread (${spread}) > half (${half})`);
    assert.equal(normalizeSurfaceArea('spread'), 3);
    assert.equal(getEvaporationLevel(3.5).level, 'rapid');
    assert.equal(getEvaporationLevel(0.4).level, 'slow');
  });

  await t.test('weather phenomenon and water cycle relay work accurately', () => {
    const rain = getWeatherPhenomenon({ tempC: 35, skyTempC: 4, wind: 2 });
    assert.equal(rain.precipitation, 'rain');
    assert.equal(rain.processId, 'condensation');

    const snow = getWeatherPhenomenon({ tempC: 25, skyTempC: -8, wind: 1 });
    assert.equal(snow.precipitation, 'snow');
    assert.equal(snow.processId, 'deposition');

    const clear = getWeatherPhenomenon({ tempC: 15, skyTempC: 22, wind: 0 });
    assert.equal(clear.precipitation, 'none');

    let steps = advanceWaterCycle({ tempC: 35, wind: 0, skyTempC: 20, cycleSteps: [] });
    assert.deepEqual(steps, ['evaporate']);
    steps = advanceWaterCycle({ tempC: 35, wind: 2, skyTempC: 20, cycleSteps: steps });
    assert.deepEqual(steps, ['evaporate', 'transport']);
    steps = advanceWaterCycle({ tempC: 35, wind: 2, skyTempC: 4, cycleSteps: steps });
    assert.deepEqual(steps, ['evaporate', 'transport', 'precipitate']);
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
      7: 0.5,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('all 12 levels across 3 chapters fail at initialSim and pass with sampleSolution', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);

    const ids = new Set();
    for (const level of LEVELS) {
      assert.ok(!ids.has(level.id), `Duplicate level id ${level.id}`);
      ids.add(level.id);
      assert.ok(level.sampleSolution, `Level ${level.id} missing sampleSolution`);
      assert.ok(level.scienceCard && level.scienceCard.title && level.scienceCard.body, `Level ${level.id} missing scienceCard`);

      const initRes = evaluateMission(level.initialSim, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should not pass on initialSim`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);
    }

    // 额外验证第 3 篇章（侦探关）选错原理不会过关
    for (const level of LEVELS.filter((lv) => lv.chapter === 3)) {
      const wrongChoice = level.choices.find((c) => c.id !== level.goal.requiredChoice);
      assert.ok(wrongChoice, `Level ${level.id} should have distractor choices`);
      const wrongRes = evaluateMission({
        ...level.sampleSolution,
        selectedChoice: wrongChoice.id,
      }, level);
      assert.equal(wrongRes.passed, false, `Level ${level.id} should reject wrong explanation choice`);
      assert.equal(wrongRes.reason, 'choiceWrong');
    }
  });

  await t.test('all 12 level prompts contain zero numeric parameter spoilers and Chapter 3 distractors are plausible', () => {
    const spoilerPattern = /(\d|℃|≥|≤|~|级)/;
    for (const level of LEVELS) {
      assert.equal(
        spoilerPattern.test(level.question),
        false,
        `Level ${level.id} question leaks numeric parameter spoiler: ${level.question}`,
      );
      assert.equal(
        spoilerPattern.test(level.title),
        false,
        `Level ${level.id} title leaks numeric parameter spoiler: ${level.title}`,
      );
      assert.ok(level.hint && level.hint.length > 10, `Level ${level.id} should keep a helpful hint`);
    }

    const chapter3 = LEVELS.filter((lv) => lv.chapter === 3);
    assert.equal(chapter3.length, 4);
    for (const level of chapter3) {
      assert.equal(level.choices.length, 3);
      for (const ch of level.choices) {
        assert.doesNotMatch(ch.text, /着火|金属.*融化|推进玻璃/);
      }
    }
  });

  await t.test('sandbox mode supports -30C..130C and triggers all 6 phase transitions with callouts', () => {
    assert.deepEqual(SANDBOX_CONFIG.tempRange, [-30, 130]);
    assert.equal(ALL_TRANSITIONS.length, 6);

    let sim = createSandboxState();
    assert.equal(sim.tempC, 22);

    // Clamping check (-30..130)
    let step = evaluateSandboxStep(sim, { tempC: -60 });
    assert.equal(step.sim.tempC, -30);
    assert.equal(step.state, 'solid');
    assert.equal(step.transition.id, 'freezing');
    assert.match(step.transition.callout, /凝固/);
    sim = step.sim;

    // Sublimation in cold wind + full spread (solid -> gas)
    step = evaluateSandboxStep(sim, { wind: 3, surfaceArea: 3 });
    assert.equal(step.sublimating, true);
    assert.equal(step.transition.id, 'sublimation');
    assert.match(step.transition.callout, /升华/);
    sim = step.sim;

    // Melting (-30 -> 30)
    step = evaluateSandboxStep(sim, { tempC: 30, wind: 0, surfaceArea: 2 });
    assert.equal(step.state, 'liquid');
    assert.equal(step.transition.id, 'melting');
    assert.match(step.transition.callout, /融化/);
    sim = step.sim;

    // Condensation on cold cloud/lid (temp 30 + skyTemp 4)
    step = evaluateSandboxStep(sim, { skyTempC: 4 });
    assert.equal(step.condensing, true);
    assert.equal(step.transition.id, 'condensation');
    assert.match(step.transition.callout, /液化/);
    sim = step.sim;

    // Deposition in freezing sky (temp 30 + skyTemp -12)
    step = evaluateSandboxStep(sim, { skyTempC: -12 });
    assert.equal(step.depositing, true);
    assert.equal(step.transition.id, 'deposition');
    assert.match(step.transition.callout, /凝华/);
    sim = step.sim;

    // Vaporization via boiling up to 130C (clamped from 160)
    step = evaluateSandboxStep(sim, { tempC: 160, skyTempC: 20 });
    assert.equal(step.sim.tempC, 130);
    assert.equal(step.state, 'gas');
    assert.equal(step.transition.id, 'vaporization');
    assert.match(step.transition.callout, /汽化/);
    assert.equal(step.discoveredCount, 6);
    assert.equal(step.totalTransitions, 6);
  });

  await t.test('voice-map exports VOICE_MAP object and >= 10 VOICE_SCRIPTS entries', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(VOICE_SCRIPTS.length >= 10, `Expected >= 10 voice scripts, got ${VOICE_SCRIPTS.length}`);
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length > 0);
    }
  });

  await t.test('computeBoilingPointC follows Clausius-Clapeyron and shifts water phase threshold', () => {
    assert.equal(computeBoilingPointC(1.0), 100);
    const bpEverestCamp = computeBoilingPointC(0.57);
    assert.ok(bpEverestCamp >= 84 && bpEverestCamp <= 86, `0.57 atm should boil ~85°C, got ${bpEverestCamp}`);
    const bpPlateau = computeBoilingPointC(0.52);
    assert.ok(bpPlateau >= 81.5 && bpPlateau <= 83.5, `0.52 atm should boil ~82.7°C, got ${bpPlateau}`);
    const bpCooker = computeBoilingPointC(2.0);
    assert.ok(bpCooker >= 119.5 && bpCooker <= 121.5, `2.0 atm should boil ~120.3°C, got ${bpCooker}`);

    // Strictly monotonic in pressure
    const pressures = [0.35, 0.52, 0.57, 0.8, 1.0, 1.4, 2.0, 2.5];
    for (let i = 1; i < pressures.length; i++) {
      assert.ok(
        computeBoilingPointC(pressures[i]) > computeBoilingPointC(pressures[i - 1]),
        `Boiling point must increase from ${pressures[i - 1]} to ${pressures[i]} atm`,
      );
    }

    // Altitude helper & presets
    assert.equal(computeAltitudeFromPressure(1.0), 0);
    assert.equal(computeAltitudeFromPressure(2.0), 0);
    const alt52 = computeAltitudeFromPressure(0.52);
    assert.ok(alt52 >= 5300 && alt52 <= 5700, `0.52 atm should correspond to ~5500m, got ${alt52}`);
    assert.equal(ALTITUDE_PRESSURE_PRESETS.length, 3);

    // Pressure-aware getWaterState
    assert.equal(getWaterState(88, 0.52), 'gas');
    assert.equal(getWaterState(88, 1.0), 'liquid');
    assert.equal(getWaterState(110, 2.0), 'liquid');
    assert.equal(getWaterState(121, 2.0), 'gas');
    assert.ok(computeMolecularSpeedMs(100) > computeMolecularSpeedMs(0));
  });

  await t.test('computeHeatingCurveStep simulates flat 0C melting and pressure-dependent boiling plateaus', () => {
    // 1. Standard 1.0 atm heating curve: -20C -> 125C
    let st = createHeatingCurveState({ startTempC: -20, pressureAtm: 1.0 });
    let meltPlateauTicks = 0;
    let boilPlateauTicks = 0;
    for (let i = 0; i < 160; i++) {
      st = computeHeatingCurveStep(st, { dt: 0.25, heatPower: 1.0, pressureAtm: 1.0 });
      if (st.phase === 'melting_plateau') {
        assert.equal(st.tempC, 0, 'Temperature must stay flat at 0°C during melting plateau');
        assert.equal(st.isPlateau, true);
        meltPlateauTicks += 1;
      } else if (st.phase === 'boiling_plateau') {
        assert.equal(st.tempC, 100, 'Temperature must stay flat at 100°C during 1 atm boiling plateau');
        assert.equal(st.isPlateau, true);
        boilPlateauTicks += 1;
      }
    }
    assert.ok(meltPlateauTicks >= 10, `Expected sustained melting plateau, got ${meltPlateauTicks} ticks`);
    assert.ok(boilPlateauTicks >= 15, `Expected sustained boiling plateau, got ${boilPlateauTicks} ticks`);
    assert.equal(st.phase, 'gas');
    assert.ok(st.tempC > 110);

    // 2. Plateau 0.52 atm heating curve boils at ~82.7C
    let plateauSt = createHeatingCurveState({ startTempC: 20, pressureAtm: 0.52 });
    const expectedLowBoil = computeBoilingPointC(0.52);
    let hitLowBoil = false;
    for (let i = 0; i < 120; i++) {
      plateauSt = computeHeatingCurveStep(plateauSt, { dt: 0.25, heatPower: 1.0, pressureAtm: 0.52 });
      if (plateauSt.phase === 'boiling_plateau') {
        assert.equal(plateauSt.tempC, expectedLowBoil);
        hitLowBoil = true;
      }
    }
    assert.equal(hitLowBoil, true);

    // 3. Cooling curve 120C -> -20C hits condensation and freezing plateaus
    let coolSt = createHeatingCurveState({ startTempC: 120, pressureAtm: 1.0 });
    let hitCondense = false;
    let hitFreeze = false;
    for (let i = 0; i < 180; i++) {
      coolSt = computeHeatingCurveStep(coolSt, { dt: 0.25, heatPower: -1.0, pressureAtm: 1.0 });
      if (coolSt.phase === 'boiling_plateau' && coolSt.latentStatus === 'condensing') hitCondense = true;
      if (coolSt.phase === 'melting_plateau' && coolSt.latentStatus === 'freezing') hitFreeze = true;
    }
    assert.equal(hitCondense, true);
    assert.equal(hitFreeze, true);
    assert.equal(coolSt.phase, 'solid');
  });

  await t.test('computeDryIceState models -78.5C CO2 direct sublimation and metallic cup frost deposition', () => {
    assert.equal(DRY_ICE_SUBLIMATION_C, -78.5);

    const waterSub = computeDryIceState({ benchMode: 'sublimation', pellets: 3, medium: 'water', mediumTempC: 50 });
    const airSub = computeDryIceState({ benchMode: 'sublimation', pellets: 3, medium: 'air', mediumTempC: 50 });
    const emptySub = computeDryIceState({ benchMode: 'sublimation', pellets: 0, medium: 'water', mediumTempC: 50 });

    assert.equal(waterSub.sublimating, true);
    assert.equal(waterSub.skipsLiquid, true);
    assert.equal(waterSub.phasePath, 'solid->gas');
    assert.equal(waterSub.processId, 'sublimation');
    assert.equal(waterSub.co2SurfaceTempC, -78.5);
    assert.equal(waterSub.heavySinking, true);
    assert.ok(waterSub.sublimationRate > airSub.sublimationRate, 'Warm water transfers heat faster than air');
    assert.equal(emptySub.sublimating, false);
    assert.equal(emptySub.sublimationRate, 0);

    const heavyFrost = computeDryIceState({ benchMode: 'frost', cupTempC: -16, humidityPct: 85 });
    assert.equal(heavyFrost.frosting, true);
    assert.equal(heavyFrost.heavyFrost, true);
    assert.equal(heavyFrost.processId, 'deposition');
    assert.equal(heavyFrost.phasePath, 'gas->solid');

    const dew = computeDryIceState({ benchMode: 'frost', cupTempC: 4, humidityPct: 80 });
    assert.equal(dew.frosting, false);
    assert.equal(dew.dewOnly, true);
    assert.equal(dew.processId, 'condensation');
  });

  await t.test('sampleThermalProbe returns spatially varying temperatures and SANDBOX_MODE/POE_PREDICTIONS are valid', () => {
    const flameSpot = sampleThermalProbe({ scene: 'beaker', tempC: 90, pressureAtm: 1.0 }, 0.30, 0.78);
    const liquidSpot = sampleThermalProbe({ scene: 'beaker', tempC: 90, pressureAtm: 1.0 }, 0.30, 0.52);
    const ambientSpot = sampleThermalProbe({ scene: 'beaker', tempC: 90, pressureAtm: 1.0 }, 0.06, 0.20);
    assert.ok(flameSpot.tempC > liquidSpot.tempC, `Flame (${flameSpot.tempC}) should be hotter than liquid (${liquidSpot.tempC})`);
    assert.ok(liquidSpot.tempC > ambientSpot.tempC, `Liquid (${liquidSpot.tempC}) should be hotter than room air (${ambientSpot.tempC})`);

    const dryIceCore = sampleThermalProbe({ scene: 'dryice', subMode: 'sublimation', pellets: 3, mediumTempC: 45 }, 0.30, 0.65);
    assert.equal(dryIceCore.tempC, -78.5);

    assert.ok(SANDBOX_MODE && Array.isArray(SANDBOX_MODE.benches) && SANDBOX_MODE.benches.length === 3);
    for (const lv of LEVELS) {
      assert.ok(POE_PREDICTIONS[lv.id], `Missing POE prediction for level ${lv.id}`);
      assert.ok(POE_PREDICTIONS[lv.id].options.length >= 2);
    }
    assert.ok(POE_PREDICTIONS.sandbox_classic && POE_PREDICTIONS.sandbox_pressure && POE_PREDICTIONS.sandbox_dryice);
  });
});
