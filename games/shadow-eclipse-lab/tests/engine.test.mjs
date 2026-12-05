import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LUNAR_PHASES,
  computeSolarShadow,
  computeLampShadow,
  computeLunarPhase,
  computeEclipseState,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Shadow, Lunar Phase & Eclipse Astronomy Engine', async (t) => {
  await t.test('computeSolarShadow computes exact solar altitude, noon shadow minimum, and East/West inversion', () => {
    const dawn = computeSolarShadow({ hour: 6, poleHeightM: 1.0 });
    const morning9 = computeSolarShadow({ hour: 9, poleHeightM: 1.0 });
    const noon = computeSolarShadow({ hour: 12, poleHeightM: 1.0 });
    const afternoon15 = computeSolarShadow({ hour: 15, poleHeightM: 1.0 });
    const dusk = computeSolarShadow({ hour: 18, poleHeightM: 1.0 });

    // 高度角公式: sin(((hour - 6) / 12) * pi) * 75
    assert.equal(dawn.altDeg, 0);
    assert.equal(dusk.altDeg, 0);
    assert.equal(noon.altDeg, 75);
    assert.ok(Math.abs(morning9.altDeg - Math.sin(Math.PI / 4) * 75) < 0.02);
    assert.equal(morning9.altDeg, afternoon15.altDeg);

    // 影长公式: poleHeightM / tan(altRad)，正午 12:00 唯一最短
    const expectedNoonShadow = Math.round((1.0 / Math.tan((75 * Math.PI) / 180)) * 100) / 100;
    const expected9Shadow = Math.round((1.0 / Math.tan((morning9.altDeg * Math.PI) / 180)) * 100) / 100;
    assert.equal(noon.shadowLengthM, expectedNoonShadow);
    assert.equal(morning9.shadowLengthM, expected9Shadow);
    assert.equal(morning9.shadowLengthM, afternoon15.shadowLengthM);

    // 6:00 -> 12:00 影长严格递减，12:00 -> 18:00 影长严格递增
    for (let h = 6; h < 12; h += 0.5) {
      const a = computeSolarShadow({ hour: h, poleHeightM: 1.2 });
      const b = computeSolarShadow({ hour: h + 0.5, poleHeightM: 1.2 });
      assert.ok(a.shadowLengthM > b.shadowLengthM, `Expected shadow at ${h}h > ${h + 0.5}h`);
    }
    for (let h = 12; h < 18; h += 0.5) {
      const a = computeSolarShadow({ hour: h, poleHeightM: 1.2 });
      const b = computeSolarShadow({ hour: h + 0.5, poleHeightM: 1.2 });
      assert.ok(a.shadowLengthM < b.shadowLengthM, `Expected shadow at ${h}h < ${h + 0.5}h`);
    }

    // 影子方向严格与太阳相反（太阳东 -> 影西；太阳南 -> 影北；太阳西 -> 影东）
    assert.equal(dawn.sunDirection, '正东');
    assert.equal(dawn.shadowDirection, '正西');
    assert.ok(dawn.shadowDirX < -0.9);

    assert.equal(morning9.sunDirection, '东南');
    assert.equal(morning9.shadowDirection, '西北');
    assert.ok(morning9.shadowDirX < 0 && morning9.shadowDirY < 0);

    assert.equal(noon.sunDirection, '正南');
    assert.equal(noon.shadowDirection, '正北');
    assert.equal(noon.shadowDirX, 0);
    assert.equal(noon.shadowDirY, -1);

    assert.equal(afternoon15.sunDirection, '西南');
    assert.equal(afternoon15.shadowDirection, '东北');
    assert.ok(afternoon15.shadowDirX > 0 && afternoon15.shadowDirY < 0);

    assert.equal(dusk.sunDirection, '正西');
    assert.equal(dusk.shadowDirection, '正东');
    assert.ok(dusk.shadowDirX > 0.9);

    // 方位角差严格为 180°
    for (const h of [6, 8, 10, 12, 14, 16, 18]) {
      const s = computeSolarShadow({ hour: h, poleHeightM: 1.0 });
      assert.equal((s.sunAzimuthDeg + 180) % 360, s.shadowAzimuthDeg);
    }
  });

  await t.test('computeLampShadow follows exact similar-triangles magnification (closer to lamp = bigger shadow)', () => {
    const atScreen = computeLampShadow({ lampDistCm: 60, objectHeightCm: 10, screenDistCm: 60 });
    assert.equal(atScreen.magnification, 1);
    assert.equal(atScreen.shadowHeightCm, 10);

    const mid = computeLampShadow({ lampDistCm: 30, objectHeightCm: 10, screenDistCm: 60 });
    assert.equal(mid.magnification, 2);
    assert.equal(mid.shadowHeightCm, 20);

    const close = computeLampShadow({ lampDistCm: 15, objectHeightCm: 10, screenDistCm: 60 });
    assert.equal(close.magnification, 4);
    assert.equal(close.shadowHeightCm, 40);

    const level4Sol = computeLampShadow({ lampDistCm: 15, objectHeightCm: 10, screenDistCm: 45 });
    assert.equal(level4Sol.magnification, 3);
    assert.equal(level4Sol.shadowHeightCm, 30);

    // 越靠近手电筒，影子严格越大
    assert.ok(close.shadowHeightCm > mid.shadowHeightCm);
    assert.ok(mid.shadowHeightCm > atScreen.shadowHeightCm);
  });

  await t.test('computeLunarPhase accurately classifies all 8 lunar phases across 0°..315°', () => {
    assert.equal(LUNAR_PHASES.length, 8);

    const expected = [
      { deg: 0, phaseId: 'new', namePart: '新月', illum: 0, waxing: false, litSide: 'none' },
      { deg: 45, phaseId: 'waxing_crescent', namePart: '蛾眉月', illum: 15, waxing: true, litSide: 'right' },
      { deg: 90, phaseId: 'first_quarter', namePart: '上弦月', illum: 50, waxing: true, litSide: 'right' },
      { deg: 135, phaseId: 'waxing_gibbous', namePart: '盈凸月', illum: 85, waxing: true, litSide: 'right' },
      { deg: 180, phaseId: 'full', namePart: '满月', illum: 100, waxing: false, litSide: 'full' },
      { deg: 225, phaseId: 'waning_gibbous', namePart: '亏凸月', illum: 85, waxing: false, litSide: 'left' },
      { deg: 270, phaseId: 'last_quarter', namePart: '下弦月', illum: 50, waxing: false, litSide: 'left' },
      { deg: 315, phaseId: 'waning_crescent', namePart: '残月', illum: 15, waxing: false, litSide: 'left' },
    ];

    for (const item of expected) {
      const res = computeLunarPhase(item.deg);
      assert.equal(res.phaseId, item.phaseId, `Angle ${item.deg}° phaseId mismatch`);
      assert.ok(res.name.includes(item.namePart), `Angle ${item.deg}° name (${res.name}) should include ${item.namePart}`);
      assert.equal(res.illuminationPct, item.illum, `Angle ${item.deg}° illuminationPct mismatch`);
      assert.equal(res.waxing, item.waxing, `Angle ${item.deg}° waxing mismatch`);
      assert.equal(res.litSide, item.litSide, `Angle ${item.deg}° litSide mismatch`);
      assert.ok(typeof res.description === 'string' && res.description.length > 8);
    }

    // 负角与超 360° 归一化一致
    assert.equal(computeLunarPhase(360).phaseId, 'new');
    assert.equal(computeLunarPhase(-90).phaseId, 'last_quarter');
    assert.equal(computeLunarPhase(450).phaseId, 'first_quarter');
  });

  await t.test('computeEclipseState accurately distinguishes totalSolar, annularSolar, partialSolar, totalLunar, and none', () => {
    // 日全食：angle ≈ 0°, |offset| <= 5°, moonDistScale <= 1.0
    const totalSol = computeEclipseState({ moonAngleDeg: 0, moonDistScale: 0.94, alignmentOffsetDeg: 0 });
    assert.equal(totalSol.type, 'totalSolar');
    assert.equal(totalSol.coveragePct, 100);
    assert.equal(totalSol.isSolarEclipse, true);

    const totalSolBoundary = computeEclipseState({ moonAngleDeg: 356, moonDistScale: 1.0, alignmentOffsetDeg: -5 });
    assert.equal(totalSolBoundary.type, 'totalSolar');

    // 日环食：angle ≈ 0°, |offset| <= 5°, moonDistScale > 1.0
    const annularSol = computeEclipseState({ moonAngleDeg: 0, moonDistScale: 1.12, alignmentOffsetDeg: 0 });
    assert.equal(annularSol.type, 'annularSolar');
    assert.ok(annularSol.moonApparentRatio < 1.0);
    assert.equal(annularSol.isSolarEclipse, true);

    const annularSolEdge = computeEclipseState({ moonAngleDeg: 4, moonDistScale: 1.01, alignmentOffsetDeg: 5 });
    assert.equal(annularSolEdge.type, 'annularSolar');

    // 日偏食：angle ≈ 0°, 5° < |offset| <= 12°
    const partialSol1 = computeEclipseState({ moonAngleDeg: 0, moonDistScale: 0.95, alignmentOffsetDeg: 6 });
    const partialSol2 = computeEclipseState({ moonAngleDeg: 0, moonDistScale: 1.10, alignmentOffsetDeg: -12 });
    assert.equal(partialSol1.type, 'partialSolar');
    assert.equal(partialSol2.type, 'partialSolar');
    assert.equal(partialSol1.isSolarEclipse, true);

    // 倾角超 12° -> 无食象
    assert.equal(
      computeEclipseState({ moonAngleDeg: 0, moonDistScale: 0.95, alignmentOffsetDeg: 13 }).type,
      'none',
    );

    // 月全食（红月亮）：angle ≈ 180°, |offset| <= 6°
    const totalLun = computeEclipseState({ moonAngleDeg: 180, moonDistScale: 1.0, alignmentOffsetDeg: 0 });
    assert.equal(totalLun.type, 'totalLunar');
    assert.equal(totalLun.isLunarEclipse, true);
    assert.ok(totalLun.name.includes('红月亮'));

    const totalLunBoundary = computeEclipseState({ moonAngleDeg: 175, moonDistScale: 1.08, alignmentOffsetDeg: -6 });
    assert.equal(totalLunBoundary.type, 'totalLunar');

    // 月食倾角超 6° 或月球不在 0°/180° 附近 -> 无食象
    assert.equal(
      computeEclipseState({ moonAngleDeg: 180, moonDistScale: 1.0, alignmentOffsetDeg: 7 }).type,
      'none',
    );
    assert.equal(
      computeEclipseState({ moonAngleDeg: 90, moonDistScale: 0.95, alignmentOffsetDeg: 0 }).type,
      'none',
    );
    assert.equal(
      computeEclipseState({ moonAngleDeg: 270, moonDistScale: 1.0, alignmentOffsetDeg: 0 }).type,
      'none',
    );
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

      // 严禁题干参数剧透（不出现目标时钟时刻、目标轨道角度、目标厘米距离或比例阈值）
      assert.doesNotMatch(level.question, /\d+\s*:\s*\d+/, `Level ${level.id} question spoils clock hour`);
      assert.doesNotMatch(level.question, /\d+\s*°/, `Level ${level.id} question spoils degree angle`);
      assert.doesNotMatch(level.question, /\d+\s*(cm|厘米|m|米)/i, `Level ${level.id} question spoils distance/length number`);
      assert.doesNotMatch(level.question, /[01]\.\d+/, `Level ${level.id} question spoils numeric ratio/scale`);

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
      12: 7,
      0: 3,
      13: 2,
      bad: 2,
      4: 'nope',
      5: 0,
      6: -1,
      7: 0.5,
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
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'solar_total', 'solar_annular', 'lunar_blood', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 12);
    }
  });
});
