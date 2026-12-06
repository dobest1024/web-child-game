import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRUM_NATURAL_FREQ_HZ,
  SPEED_OF_SOUND_AIR_MS,
  MEDIA,
  SCALE_NOTES,
  PIANO_NOTES,
  TIMBRE_PROFILES,
  TWINKLE_MELODY,
  computeCupFrequency,
  computeStringFrequency,
  computeDrumMetrics,
  computeVacuumTransmission,
  sampleOscilloscopeWave,
  sampleComplexWave,
  computeHarmonicSpectrum,
  computeWavelength,
  getNoteFrequency,
  computeEchoSonar,
  computeDistanceFromEchoTime,
  computeDopplerShift,
  sampleOscilloscopeProbe,
  computeLabSnapshot,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function countZeroCrossings(samples) {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i - 1] <= 0 && samples[i] > 0) || (samples[i - 1] >= 0 && samples[i] < 0)) {
      crossings++;
    }
  }
  return crossings;
}

test('Sound Wave Lab Physics & Mission Engine', async (t) => {
  await t.test('computeCupFrequency enforces tap-vs-blow pitch inversion and full C-major octave coverage', () => {
    const levels = [0, 10, 25, 40, 55, 70, 85, 100];

    // 敲击杯身 (tap)：水越多 -> 振动越慢 -> 频率严格单调下降
    let prevTap = Infinity;
    for (const w of levels) {
      const res = computeCupFrequency({ waterPct: w, mode: 'tap' });
      assert.ok(res.freqHz < prevTap, `Expected tap freq at ${w}% (${res.freqHz}) < previous (${prevTap})`);
      prevTap = res.freqHz;
    }

    // 吹瓶口 (blow)：水越多 -> 空气柱越短 -> 振动越快 -> 频率严格单调上升
    let prevBlow = 0;
    for (const w of levels) {
      const res = computeCupFrequency({ waterPct: w, mode: 'blow' });
      assert.ok(res.freqHz > prevBlow, `Expected blow freq at ${w}% (${res.freqHz}) > previous (${prevBlow})`);
      prevBlow = res.freqHz;
      assert.equal(res.airColumnPct, 100 - w);
    }

    // 经典对比：10% 浅水 vs 85% 深水
    const tapLowWater = computeCupFrequency({ waterPct: 10, mode: 'tap' });
    const tapHighWater = computeCupFrequency({ waterPct: 85, mode: 'tap' });
    const blowLowWater = computeCupFrequency({ waterPct: 10, mode: 'blow' });
    const blowHighWater = computeCupFrequency({ waterPct: 85, mode: 'blow' });
    assert.ok(tapLowWater.freqHz > tapHighWater.freqHz);
    assert.ok(blowLowWater.freqHz < blowHighWater.freqHz);

    // 对称性与量化音阶检验（覆盖 C4 Do ~ C5 Do'）
    assert.equal(
      computeCupFrequency({ waterPct: 25, mode: 'tap' }).freqHz,
      computeCupFrequency({ waterPct: 75, mode: 'blow' }).freqHz,
    );
    assert.equal(computeCupFrequency({ waterPct: 93, mode: 'tap', quantize: true }).noteId, 'do');
    assert.equal(computeCupFrequency({ waterPct: 93, mode: 'tap', quantize: true }).freqHz, 261.63);
    assert.equal(computeCupFrequency({ waterPct: 40, mode: 'tap', quantize: true }).noteId, 'sol');
    assert.equal(computeCupFrequency({ waterPct: 25, mode: 'tap', quantize: true }).noteId, 'la');
    assert.equal(computeCupFrequency({ waterPct: 7, mode: 'blow', quantize: true }).noteId, 'do');
    assert.equal(computeCupFrequency({ waterPct: 75, mode: 'blow', quantize: true }).noteId, 'la');
    assert.equal(SCALE_NOTES.length, 8);
    assert.ok(TWINKLE_MELODY.length >= 7);
  });

  await t.test('computeStringFrequency obeys Mersenne monotonicity in length, thickness, and tension', () => {
    // 1. 弦长越短 -> 频率越高
    const longStr = computeStringFrequency({ lengthCm: 60, thickness: 'medium', tension: 40 });
    const midStr = computeStringFrequency({ lengthCm: 40, thickness: 'medium', tension: 40 });
    const shortStr = computeStringFrequency({ lengthCm: 20, thickness: 'medium', tension: 40 });
    assert.ok(shortStr.freqHz > midStr.freqHz && midStr.freqHz > longStr.freqHz);
    // 弦长减半，频率翻倍（f ∝ 1/L）
    assert.ok(Math.abs(shortStr.freqHz / midStr.freqHz - 2) < 0.02);

    // 2. 弦越细 -> 频率越高（支持命名与数值粗细）
    const thickStr = computeStringFrequency({ lengthCm: 40, thickness: 'thick', tension: 40 });
    const thinStr = computeStringFrequency({ lengthCm: 40, thickness: 'thin', tension: 40 });
    assert.ok(thinStr.freqHz > midStr.freqHz && midStr.freqHz > thickStr.freqHz);

    const numThin = computeStringFrequency({ lengthCm: 40, thickness: 0.8, tension: 40 });
    const numThick = computeStringFrequency({ lengthCm: 40, thickness: 1.6, tension: 40 });
    assert.ok(Math.abs(numThin.freqHz / numThick.freqHz - 2) < 0.02);

    // 3. 张力越大（拉得越紧）-> 频率越高（f ∝ sqrt(T)）
    const looseStr = computeStringFrequency({ lengthCm: 40, thickness: 'medium', tension: 16 });
    const tightStr = computeStringFrequency({ lengthCm: 40, thickness: 'medium', tension: 64 });
    assert.ok(tightStr.freqHz > midStr.freqHz && midStr.freqHz > looseStr.freqHz);
    // 张力变为 4 倍，频率变为 2 倍
    assert.ok(Math.abs(tightStr.freqHz / looseStr.freqHz - 2) < 0.02);
  });

  await t.test('computeDrumMetrics scales amplitude, decibels, and rice bounce monotonically while keeping frequency constant', () => {
    const still = computeDrumMetrics({ strikeForce: 0 });
    assert.equal(still.amplitude, 0);
    assert.equal(still.decibels, 0);
    assert.equal(still.riceBouncePx, 0);
    assert.equal(still.isVibrating, false);
    assert.equal(still.freqHz, DRUM_NATURAL_FREQ_HZ);

    const soft = computeDrumMetrics({ strikeForce: 20 });
    const mid = computeDrumMetrics({ strikeForce: 55 });
    const hard = computeDrumMetrics({ strikeForce: 95 });

    assert.ok(soft.amplitude > 0 && mid.amplitude > soft.amplitude && hard.amplitude > mid.amplitude);
    assert.ok(soft.decibels > 0 && mid.decibels > soft.decibels && hard.decibels > mid.decibels);
    assert.ok(soft.riceBouncePx > 0 && mid.riceBouncePx > soft.riceBouncePx && hard.riceBouncePx > mid.riceBouncePx);

    // 响度改变振幅而不改变鼓面固有频率
    assert.equal(soft.freqHz, DRUM_NATURAL_FREQ_HZ);
    assert.equal(mid.freqHz, DRUM_NATURAL_FREQ_HZ);
    assert.equal(hard.freqHz, DRUM_NATURAL_FREQ_HZ);
    assert.ok(soft.loudnessLabel !== hard.loudnessLabel);
  });

  await t.test('computeVacuumTransmission smoothly attenuates to zero in vacuum and ranks solid > liquid > air > vacuum', () => {
    const wood = computeVacuumTransmission({ airPressurePct: 100, medium: 'wood' });
    const water = computeVacuumTransmission({ airPressurePct: 100, medium: 'water' });
    const air100 = computeVacuumTransmission({ airPressurePct: 100, medium: 'air' });
    const air50 = computeVacuumTransmission({ airPressurePct: 50, medium: 'air' });
    const air10 = computeVacuumTransmission({ airPressurePct: 10, medium: 'air' });
    const air0 = computeVacuumTransmission({ airPressurePct: 0, medium: 'air' });
    const vac = computeVacuumTransmission({ airPressurePct: 100, medium: 'vacuum' });

    // 固体 > 液体 > 空气 > 真空（声速与增益）
    assert.ok(wood.speedMs > water.speedMs && water.speedMs > air100.speedMs && air100.speedMs > vac.speedMs);
    assert.ok(wood.gain > water.gain && water.gain > air100.gain);
    assert.ok(MEDIA.wood.speedMs > MEDIA.water.speedMs && MEDIA.water.speedMs > MEDIA.air.speedMs);

    // 抽气降压单调衰减直至彻底无声
    assert.ok(air100.gain > air50.gain && air50.gain > air10.gain && air10.gain > air0.gain);
    assert.ok(air100.audibilityPct > air50.audibilityPct && air50.audibilityPct > air10.audibilityPct);
    assert.equal(air100.canHear, true);
    assert.equal(air50.canHear, true);

    assert.equal(air0.gain, 0);
    assert.equal(air0.audibilityPct, 0);
    assert.equal(air0.canHear, false);

    assert.equal(vac.gain, 0);
    assert.equal(vac.audibilityPct, 0);
    assert.equal(vac.canHear, false);
  });

  await t.test('sampleOscilloscopeWave reflects higher frequency density and higher amplitude height', () => {
    const flat = sampleOscilloscopeWave({ freqHz: 330, amplitude: 0, phase: 0, sampleCount: 120 });
    assert.ok(flat.every((v) => v === 0));

    const lowFreq = sampleOscilloscopeWave({ freqHz: 200, amplitude: 0.8, phase: 0, sampleCount: 200 });
    const highFreq = sampleOscilloscopeWave({ freqHz: 520, amplitude: 0.8, phase: 0, sampleCount: 200 });
    assert.ok(countZeroCrossings(highFreq) > countZeroCrossings(lowFreq));

    const softWave = sampleOscilloscopeWave({ freqHz: 300, amplitude: 0.25, phase: 0, sampleCount: 160 });
    const loudWave = sampleOscilloscopeWave({ freqHz: 300, amplitude: 0.9, phase: 0, sampleCount: 160 });
    const maxSoft = Math.max(...softWave.map(Math.abs));
    const maxLoud = Math.max(...loudWave.map(Math.abs));
    assert.ok(maxLoud > maxSoft * 3);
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

      // 严禁题干参数剧透（不泄露水量百分比、厘米数、张力值、Hz/dB 或滑块目标值）
      assert.doesNotMatch(level.question, /\d+\s*%/, `Level ${level.id} question spoils percentage`);
      assert.doesNotMatch(level.question, /\d+\s*(cm|厘米|Hz|赫兹|dB|分贝)/i, `Level ${level.id} question spoils physical unit value`);
      assert.doesNotMatch(level.question, /(张力|力度|气压|滑块|拉到|调到)\s*\d+/, `Level ${level.id} question spoils slider parameter`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 带选择题的关卡选错或未选都不可过关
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

    // 专项验证第 8 关控制变量法：同时改动粗细或张力必须判定失败
    const lv8 = LEVELS[7];
    const badThick = evaluateMission({ ...lv8.sampleSolution, thickness: 'thin' }, lv8);
    assert.equal(badThick.passed, false);
    assert.equal(badThick.reason, 'controlThicknessMismatch');

    const badTension = evaluateMission({ ...lv8.sampleSolution, tension: 70 }, lv8);
    assert.equal(badTension.passed, false);
    assert.equal(badTension.reason, 'controlTensionMismatch');

    // 专项验证第 12 关：未同时测试敲击和吹瓶口不可过关
    const lv12 = LEVELS[11];
    const onlyBlow = evaluateMission({ ...lv12.sampleSolution, testedCupModes: ['blow'] }, lv12);
    assert.equal(onlyBlow.passed, false);
    assert.equal(onlyBlow.reason, 'missingCupModeTest');

    // 快照计算健壮性验证
    const snap = computeLabSnapshot(SANDBOX_MODE.initialState);
    assert.equal(snap.cups.length, 6);
    assert.ok(snap.scope.freqHz > 200);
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

  await t.test('voice-map exports VOICE_MAP stub and 12 kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'drum_vibrate', 'vacuum_silent', 'string_high', 'cup_tap_blow', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });

  await t.test('computeHarmonicSpectrum and sampleComplexWave clearly distinguish acoustic timbres', () => {
    const sine = computeHarmonicSpectrum({ freqHz: 440, timbre: 'sine', amplitude: 1.0 });
    const flute = computeHarmonicSpectrum({ freqHz: 440, timbre: 'flute', amplitude: 1.0 });
    const violin = computeHarmonicSpectrum({ freqHz: 440, timbre: 'violin', amplitude: 1.0 });
    const square = computeHarmonicSpectrum({ freqHz: 440, timbre: 'square', amplitude: 1.0 });
    const percussion = computeHarmonicSpectrum({ freqHz: 140, timbre: 'percussion', amplitude: 1.0 });

    assert.equal(sine.harmonics.length, 6);
    assert.equal(sine.harmonics[0].freqHz, 440);
    assert.equal(sine.harmonics[1].freqHz, 880);
    assert.equal(sine.harmonics[2].freqHz, 1320);

    // 正弦波高次谐波极低，小提琴谐波最丰富，方波奇次谐波显著高于偶次谐波
    assert.ok(sine.harmonics[1].energyPct < 10);
    assert.ok(flute.harmonics[1].energyPct > sine.harmonics[1].energyPct * 5);
    assert.ok(violin.harmonics[2].energyPct > flute.harmonics[2].energyPct * 2);
    assert.ok(square.harmonics[2].energyPct > square.harmonics[1].energyPct * 5);
    assert.ok(square.harmonics[4].energyPct > square.harmonics[3].energyPct * 5);
    assert.ok(percussion.spectralCentroidHz > 140);

    // 静音时能量归零
    const silent = computeHarmonicSpectrum({ freqHz: 440, timbre: 'violin', amplitude: 0 });
    assert.ok(silent.harmonics.every((h) => h.energyPct === 0));

    // 不同音色在同一频率下生成不同波形形状，且峰值严格受 amplitude 限制
    const sineWave = sampleComplexWave({ freqHz: 440, amplitude: 0.8, timbre: 'sine', sampleCount: 160 });
    const violinWave = sampleComplexWave({ freqHz: 440, amplitude: 0.8, timbre: 'violin', sampleCount: 160 });
    const squareWave = sampleComplexWave({ freqHz: 440, amplitude: 0.8, timbre: 'square', sampleCount: 160 });
    assert.ok(Math.max(...violinWave.map(Math.abs)) <= 0.801);
    const diffSineViolin = sineWave.reduce((acc, v, i) => acc + Math.abs(v - violinWave[i]), 0);
    const diffSineSquare = sineWave.reduce((acc, v, i) => acc + Math.abs(v - squareWave[i]), 0);
    assert.ok(diffSineViolin > 5);
    assert.ok(diffSineSquare > 5);
    assert.ok(Object.keys(TIMBRE_PROFILES).length >= 4);
  });

  await t.test('musical note frequencies and wavelength λ = v/f are physically accurate', () => {
    assert.equal(PIANO_NOTES.length, 13);
    assert.equal(getNoteFrequency('C4'), 261.63);
    assert.equal(getNoteFrequency('A4'), 440);
    assert.equal(getNoteFrequency('C5'), 523.25);
    assert.equal(getNoteFrequency('do'), 261.63);
    assert.equal(getNoteFrequency('la'), 440);

    // C5 恰好是 C4 的高八度（2 倍频率）
    assert.ok(Math.abs(getNoteFrequency('C5') / getNoteFrequency('C4') - 2) < 0.001);

    // λ = v / f：340 m/s @ 340 Hz => λ = 1.000 m = 100 cm
    const wl340 = computeWavelength({ freqHz: 340, speedMs: SPEED_OF_SOUND_AIR_MS });
    assert.equal(wl340.wavelengthM, 1);
    assert.equal(wl340.wavelengthCm, 100);
    assert.ok(Math.abs(wl340.periodMs - 1000 / 340) < 0.02);

    // 频率翻倍 -> 波长减半
    const wl680 = computeWavelength({ freqHz: 680, speedMs: SPEED_OF_SOUND_AIR_MS });
    assert.equal(wl680.wavelengthM, 0.5);
    assert.equal(wl680.wavelengthCm, 50);

    // 真空声速为 0 时波长安全返回 0
    const wlVac = computeWavelength({ freqHz: 440, speedMs: 0 });
    assert.equal(wlVac.wavelengthM, 0);
  });

  await t.test('computeEchoSonar and computeDistanceFromEchoTime obey d = v·t/2', () => {
    // 空气 340 m/s，170 m 悬崖 -> 往返 1.000 s
    const cliff170 = computeEchoSonar({ distanceM: 170, medium: 'air' });
    assert.equal(cliff170.speedMs, 340);
    assert.equal(cliff170.oneWaySec, 0.5);
    assert.equal(cliff170.roundTripSec, 1);
    assert.equal(cliff170.roundTripMs, 1000);
    assert.equal(cliff170.canDistinguishEcho, true);

    // 17 m 恰好是人耳分辨回声的临界值 t = 0.1 s
    const cliff17 = computeEchoSonar({ distanceM: 17, medium: 'air' });
    assert.equal(cliff17.roundTripSec, 0.1);
    assert.equal(cliff17.canDistinguishEcho, true);

    // 海底声呐声速更快 -> 相同距离往返时间远短于空气
    const sea170 = computeEchoSonar({ distanceM: 170, medium: 'water' });
    assert.equal(sea170.speedMs, 1480);
    assert.ok(sea170.roundTripSec < cliff170.roundTripSec * 0.3);

    // 反推公式验证
    assert.equal(computeDistanceFromEchoTime({ roundTripSec: cliff170.roundTripSec, speedMs: 340 }), 170);
    assert.ok(Math.abs(computeDistanceFromEchoTime({ roundTripSec: sea170.roundTripSec, speedMs: 1480 }) - 170) < 0.2);
  });

  await t.test('computeDopplerShift increases pitch on approach and lowers pitch on recession', () => {
    // 靠近：f' = 440 * 340 / (340 - 34) = 440 / 0.9 ≈ 488.89 Hz
    const approaching = computeDopplerShift({ sourceFreqHz: 440, sourceSpeedMs: 34, waveSpeedMs: 340, approach: true });
    assert.ok(Math.abs(approaching.observedFreqHz - 488.89) < 0.05);
    assert.ok(approaching.shiftHz > 48);
    assert.ok(approaching.wavelengthFrontM < approaching.wavelengthSourceM);

    // 远离：f' = 440 * 340 / (340 + 34) = 440 / 1.1 = 400 Hz
    const receding = computeDopplerShift({ sourceFreqHz: 440, sourceSpeedMs: 34, waveSpeedMs: 340, approach: false });
    assert.equal(receding.observedFreqHz, 400);
    assert.equal(receding.shiftHz, -40);
    assert.ok(receding.wavelengthBackM > receding.wavelengthSourceM);

    // 1D 位置自动判定靠近与远离
    const carComing = computeDopplerShift({ sourceFreqHz: 440, sourceX: -80, observerX: 0, velocityX: 60 });
    const carLeaving = computeDopplerShift({ sourceFreqHz: 440, sourceX: 80, observerX: 0, velocityX: 60 });
    const carStopped = computeDopplerShift({ sourceFreqHz: 440, sourceX: -80, observerX: 0, velocityX: 0 });
    assert.equal(carComing.state, 'approaching');
    assert.ok(carComing.observedFreqHz > 440);
    assert.equal(carLeaving.state, 'receding');
    assert.ok(carLeaving.observedFreqHz < 440);
    assert.equal(carStopped.observedFreqHz, 440);
  });

  await t.test('sampleOscilloscopeProbe and computeLabSnapshot support piano and sonar benches', () => {
    const probe = sampleOscilloscopeProbe({
      u: 0.5,
      freqHz: 440,
      amplitude: 0.8,
      phase: 0,
      timbre: 'violin',
      speedMs: 340,
      channelA: { freqHz: 261.63, amplitude: 0.7, phase: 0, timbre: 'flute' },
    });
    assert.ok(probe.tMs > 7 && probe.tMs < 8.5);
    assert.ok(Math.abs(probe.wavelengthM - 340 / 440) < 0.005);
    assert.ok(probe.deltaFreqHz > 178 && probe.deltaFreqHz < 179);

    const pianoSnap = computeLabSnapshot({ apparatus: 'piano', pianoNoteId: 'a4', pianoTimbre: 'violin' });
    assert.equal(pianoSnap.scope.freqHz, 440);
    assert.equal(pianoSnap.timbre, 'violin');

    const sonarSnap = computeLabSnapshot({ apparatus: 'sonar', sonarMode: 'doppler', dopplerCarX: -90, dopplerSpeedMs: 60, dopplerDir: 1 });
    assert.ok(sonarSnap.scope.freqHz > 440);
    assert.equal(sonarSnap.doppler.state, 'approaching');
  });
});
