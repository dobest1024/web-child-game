import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATE_INFO,
  ALL_TRANSITIONS,
  SANDBOX_CONFIG,
  createSandboxState,
  evaluateSandboxStep,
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
import { CHAPTERS, LEVELS } from '../levels.js';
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
});
