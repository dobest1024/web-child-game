import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECIMENS,
  SPECIMEN_LIST,
  BULB_R,
  solveCircuit,
  analyzeBulbTopology,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function makeSingleBulbCircuit(extra = []) {
  return {
    fuseTripped: false,
    components: [
      { id: 'bat1', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
      { id: 'w1', type: 'wire', a: '0,1', b: '1,1' },
      { id: 'w2', type: 'wire', a: '1,1', b: '2,1' },
      { id: 'w3', type: 'wire', a: '2,1', b: '3,1' },
      { id: 'bulb1', type: 'bulb', a: '3,1', b: '3,2' },
      { id: 'w4', type: 'wire', a: '3,2', b: '2,2' },
      { id: 'w5', type: 'wire', a: '2,2', b: '1,2' },
      { id: 'w6', type: 'wire', a: '1,2', b: '0,2' },
      ...extra,
    ],
  };
}

test('Circuit Lab Real Nodal Physics & Mission Engine', async (t) => {
  await t.test('disconnected floating wires and dead-end stubs carry exact 0A and never energize', () => {
    const circuit = makeSingleBulbCircuit([
      // 仅一端连接在回路上的悬空分支
      { id: 'w_stub', type: 'wire', a: '3,1', b: '4,1' },
      // 完全孤立在面包板右侧的浮空导线
      { id: 'w_island', type: 'wire', a: '4,3', b: '5,3' },
    ]);

    const res = solveCircuit(circuit);
    assert.equal(res.shortCircuit, false);
    assert.equal(res.fuseTripped, false);
    assert.equal(res.branches.bulb1.lit, true);
    assert.ok(res.branches.bulb1.amps > 0.13 && res.branches.bulb1.amps < 0.16);
    assert.ok(res.branches.bulb1.brightness > 0.92 && res.branches.bulb1.brightness < 1.08);
    // 验证功率公式 P = I^2 * R
    const expectedP = res.branches.bulb1.amps ** 2 * BULB_R;
    assert.ok(Math.abs(res.branches.bulb1.power - expectedP) < 0.002);

    // 闭合回路中的主干导线带电
    assert.equal(res.branches.w1.energized, true);
    assert.ok(res.branches.w1.amps > 0.13);

    // 悬空枝节与完全孤立导线电流严格为 0，绝不发光！
    assert.equal(res.branches.w_stub.amps, 0);
    assert.equal(res.branches.w_stub.energized, false);
    assert.equal(res.branches.w_island.amps, 0);
    assert.equal(res.branches.w_island.energized, false);
  });

  await t.test('2 series batteries make 1 bulb much brighter (~1.8x), while opposing batteries cancel to 0A', () => {
    const singleRes = solveCircuit(makeSingleBulbCircuit());
    const b1 = singleRes.branches.bulb1.brightness;

    // 两节电池同向串联 (0,2->0,1 和 0,1->0,0)
    const twoSeriesBat = {
      fuseTripped: false,
      components: [
        { id: 'bat1', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
        { id: 'bat2', type: 'battery', a: '0,1', b: '0,0', voltage: 1.5 },
        { id: 'w1', type: 'wire', a: '0,0', b: '1,0' },
        { id: 'w2', type: 'wire', a: '1,0', b: '2,0' },
        { id: 'w3', type: 'wire', a: '2,0', b: '3,0' },
        { id: 'w4', type: 'wire', a: '3,0', b: '3,1' },
        { id: 'bulb1', type: 'bulb', a: '3,1', b: '3,2' },
        { id: 'w5', type: 'wire', a: '3,2', b: '2,2' },
        { id: 'w6', type: 'wire', a: '2,2', b: '1,2' },
        { id: 'w7', type: 'wire', a: '1,2', b: '0,2' },
      ],
    };
    const doubleRes = solveCircuit(twoSeriesBat);
    assert.equal(doubleRes.shortCircuit, false);
    assert.ok(doubleRes.sourceVoltage >= 2.9 && doubleRes.sourceVoltage <= 3.1);
    assert.ok(doubleRes.branches.bulb1.amps > singleRes.branches.bulb1.amps * 1.9);
    assert.ok(doubleRes.branches.bulb1.brightness >= 1.7 && doubleRes.branches.bulb1.brightness <= 1.9);
    assert.ok(doubleRes.branches.bulb1.brightness > b1 * 1.6);

    // 两节电池反接串联（正正相对抵消为 0V）
    const opposingBat = {
      fuseTripped: false,
      components: twoSeriesBat.components.map((c) => (c.id === 'bat2' ? { ...c, a: '0,0', b: '0,1' } : c)),
    };
    const zeroRes = solveCircuit(opposingBat);
    assert.equal(zeroRes.branches.bulb1.amps, 0);
    assert.equal(zeroRes.branches.bulb1.lit, false);
  });

  await t.test('2 bulbs in series are visibly dimmer (~0.5x) than 1 bulb, and removing 1 extinguishes both', () => {
    const singleRes = solveCircuit(makeSingleBulbCircuit());
    const seriesCircuit = {
      fuseTripped: false,
      components: [
        { id: 'bat1', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
        { id: 'w1', type: 'wire', a: '0,1', b: '1,1' },
        { id: 'bulb1', type: 'bulb', a: '1,1', b: '2,1' },
        { id: 'w2', type: 'wire', a: '2,1', b: '3,1' },
        { id: 'bulb2', type: 'bulb', a: '3,1', b: '4,1' },
        { id: 'w3', type: 'wire', a: '4,1', b: '4,2' },
        { id: 'w4', type: 'wire', a: '4,2', b: '3,2' },
        { id: 'w5', type: 'wire', a: '3,2', b: '2,2' },
        { id: 'w6', type: 'wire', a: '2,2', b: '1,2' },
        { id: 'w7', type: 'wire', a: '1,2', b: '0,2' },
      ],
    };

    const res = solveCircuit(seriesCircuit);
    assert.equal(res.shortCircuit, false);
    assert.equal(res.poweredBulbCount, 2);
    assert.equal(analyzeBulbTopology(seriesCircuit, res), 'series');

    // 串联两灯电流相等且接近单灯的一半，亮度约 0.5x
    assert.ok(Math.abs(res.branches.bulb1.amps - res.branches.bulb2.amps) < 0.001);
    assert.ok(res.branches.bulb1.brightness > 0.42 && res.branches.bulb1.brightness < 0.58);
    assert.ok(res.branches.bulb1.brightness < singleRes.branches.bulb1.brightness * 0.6);

    // 拧下 bulb1 -> bulb2 立即熄灭
    const unscrewed = {
      fuseTripped: false,
      components: seriesCircuit.components.filter((c) => c.id !== 'bulb1'),
    };
    const unscrewRes = solveCircuit(unscrewed);
    assert.equal(unscrewRes.branches.bulb2.lit, false);
    assert.equal(unscrewRes.branches.bulb2.amps, 0);
  });

  await t.test('2 bulbs in parallel match ~1-bulb brightness and stay lit when sibling switch opens', () => {
    const singleRes = solveCircuit(makeSingleBulbCircuit());
    const parallelCircuit = {
      fuseTripped: false,
      components: [
        { id: 'bat1', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
        { id: 'w_t0', type: 'wire', a: '0,1', b: '0,0' },
        { id: 'sw_main', type: 'switch', a: '0,0', b: '1,0', closed: true },
        { id: 'w_t1', type: 'wire', a: '1,0', b: '2,0' },
        { id: 'sw1', type: 'switch', a: '2,0', b: '2,1', closed: true },
        { id: 'bulb1', type: 'bulb', a: '2,1', b: '2,2' },
        { id: 'w_b1', type: 'wire', a: '2,2', b: '2,3' },
        { id: 'w_t2', type: 'wire', a: '2,0', b: '3,0' },
        { id: 'w_t3', type: 'wire', a: '3,0', b: '4,0' },
        { id: 'sw2', type: 'switch', a: '4,0', b: '4,1', closed: true },
        { id: 'bulb2', type: 'bulb', a: '4,1', b: '4,2' },
        { id: 'w_b2', type: 'wire', a: '4,2', b: '4,3' },
        { id: 'w_r0', type: 'wire', a: '0,2', b: '0,3' },
        { id: 'w_r1', type: 'wire', a: '0,3', b: '1,3' },
        { id: 'w_r2', type: 'wire', a: '1,3', b: '2,3' },
        { id: 'w_r3', type: 'wire', a: '2,3', b: '3,3' },
        { id: 'w_r4', type: 'wire', a: '3,3', b: '4,3' },
      ],
    };

    const res = solveCircuit(parallelCircuit);
    assert.equal(res.shortCircuit, false);
    assert.equal(res.poweredBulbCount, 2);
    assert.equal(analyzeBulbTopology(parallelCircuit, res), 'parallel');

    // 并联两灯各自亮度几乎与单灯相同（远亮于串联的 ~0.5）
    assert.ok(Math.abs(res.branches.bulb1.brightness - singleRes.branches.bulb1.brightness) < 0.08);
    assert.ok(Math.abs(res.branches.bulb2.brightness - singleRes.branches.bulb1.brightness) < 0.08);
    assert.ok(res.branches.bulb1.brightness >= 0.9);
    assert.ok(res.branches.bulb2.brightness >= 0.9);

    // 断开支路 1 开关 -> bulb1 熄灭，bulb2 依然满亮
    const sw1Open = {
      fuseTripped: false,
      components: parallelCircuit.components.map((c) => (c.id === 'sw1' ? { ...c, closed: false } : c)),
    };
    const resSw1 = solveCircuit(sw1Open);
    assert.equal(resSw1.branches.bulb1.lit, false);
    assert.equal(resSw1.branches.bulb2.lit, true);
    assert.ok(resSw1.branches.bulb2.brightness >= 0.92);

    // 断开总开关 -> 两灯同时熄灭
    const mainOpen = {
      fuseTripped: false,
      components: parallelCircuit.components.map((c) => (c.id === 'sw_main' ? { ...c, closed: false } : c)),
    };
    const resMain = solveCircuit(mainOpen);
    assert.equal(resMain.poweredBulbCount, 0);
  });

  await t.test('all 8 conductor and insulator specimens behave accurately in materialSlot', () => {
    assert.equal(SPECIMEN_LIST.length, 8);
    const conductors = ['paperclip', 'copperKey', 'pencilLead', 'foil'];
    const insulators = ['eraser', 'woodRuler', 'plasticStraw', 'glassRod'];

    const makeTester = (specimen) => ({
      fuseTripped: false,
      components: [
        { id: 'bat1', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
        { id: 'w1', type: 'wire', a: '0,1', b: '1,1' },
        { id: 'slot1', type: 'materialSlot', a: '1,1', b: '2,1', specimen },
        { id: 'w2', type: 'wire', a: '2,1', b: '3,1' },
        { id: 'bulb1', type: 'bulb', a: '3,1', b: '3,2' },
        { id: 'w3', type: 'wire', a: '3,2', b: '2,2' },
        { id: 'w4', type: 'wire', a: '2,2', b: '1,2' },
        { id: 'w5', type: 'wire', a: '1,2', b: '0,2' },
      ],
    });

    for (const id of conductors) {
      assert.equal(SPECIMENS[id].isConductor, true);
      const res = solveCircuit(makeTester(id));
      assert.equal(res.shortCircuit, false, `${id} in series with bulb should not short`);
      assert.equal(res.branches.bulb1.lit, true, `Conductor ${id} must light bulb`);
      assert.ok(res.branches.slot1.amps > 0.1, `Conductor ${id} must carry real current`);
    }

    // 铅笔芯（石墨 2Ω）电阻大于回形针（0.2Ω），故电流与亮度略低于回形针
    const clipRes = solveCircuit(makeTester('paperclip'));
    const leadRes = solveCircuit(makeTester('pencilLead'));
    assert.ok(leadRes.branches.bulb1.amps < clipRes.branches.bulb1.amps);
    assert.ok(leadRes.branches.bulb1.brightness < clipRes.branches.bulb1.brightness);

    for (const id of insulators) {
      assert.equal(SPECIMENS[id].isConductor, false);
      const res = solveCircuit(makeTester(id));
      assert.equal(res.branches.bulb1.lit, false, `Insulator ${id} must NOT light bulb`);
      assert.equal(res.branches.slot1.amps, 0, `Insulator ${id} must carry 0A`);
    }

    // 空夹口也是断路
    const emptyRes = solveCircuit(makeTester(null));
    assert.equal(emptyRes.branches.bulb1.lit, false);
    assert.equal(emptyRes.branches.bulb1.amps, 0);
  });

  await t.test('short-circuit trips fuse, cuts load power safely, reports faultAmps, and stays latched until reset', () => {
    const shorted = makeSingleBulbCircuit([
      { id: 'w_short', type: 'wire', a: '1,1', b: '1,2' },
    ]);

    const res = solveCircuit(shorted);
    assert.equal(res.shortCircuit, true);
    assert.equal(res.fuseTripped, true);
    assert.equal(res.powerCut, true);
    assert.equal(res.branches.bulb1.lit, false);
    assert.equal(res.branches.bulb1.brightness, 0);
    assert.equal(res.branches.bulb1.amps, 0);
    assert.ok(res.faultCurrent > 3.0, `Expected high fault surge current, got ${res.faultCurrent}`);
    assert.ok(res.branches.w_short.faultAmps > 3.0);
    assert.equal(res.branches.w_short.shorted, true);

    // 拆除短路导线但尚未复位保险丝 -> 短路消失但仍处于保险丝切断状态
    const repairedNotReset = { ...makeSingleBulbCircuit(), fuseTripped: true };
    const waitReset = solveCircuit(repairedNotReset);
    assert.equal(waitReset.shortCircuit, false);
    assert.equal(waitReset.fuseTripped, true);
    assert.equal(waitReset.branches.bulb1.lit, false);

    // 复位保险丝 -> 正常恢复供电
    const resetRes = solveCircuit({ ...repairedNotReset, fuseTripped: false });
    assert.equal(resetRes.shortCircuit, false);
    assert.equal(resetRes.fuseTripped, false);
    assert.equal(resetRes.branches.bulb1.lit, true);
  });

  await t.test('all 12 levels have zero parameter spoilers, fail initialState, and pass sampleSolution', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.equal(SANDBOX_MODE.isSandbox, true);
    assert.ok(Array.isArray(SANDBOX_MODE.presets) && SANDBOX_MODE.presets.length === 4);

    // 校验所有沙盒预设初始化均无意外短路
    for (const preset of SANDBOX_MODE.presets) {
      const pRes = solveCircuit(preset.state);
      assert.equal(pRes.shortCircuit, false, `Sandbox preset ${preset.id} should not start shorted`);
    }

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

      // 严禁题干参数剧透（不暴露欧姆阻值、安培数值、伏特阈值、坐标位置）
      assert.doesNotMatch(level.question, /\d+(\.\d+)?\s*[ΩVAv]/, `Level ${level.id} question spoils electrical unit value`);
      assert.doesNotMatch(level.question, /\(\d,\d\)/, `Level ${level.id} question spoils coordinates`);
      assert.doesNotMatch(level.question, /铅笔芯是导体|回形针是导体|橡皮是绝缘体/, `Level ${level.id} question spoils specimen answer`);

      const initEval = evaluateMission(level.initialState, level);
      assert.equal(initEval.passed, false, `Level ${level.id} (${level.title}) must FAIL at initialState`);

      const solEval = evaluateMission(level.sampleSolution, level);
      assert.equal(
        solEval.passed,
        true,
        `Level ${level.id} (${level.title}) must PASS at sampleSolution, got: ${solEval.reason} - ${solEval.feedback}`,
      );

      // 带选择题的关卡选错或漏选都不可通过
      if (level.goal.requiredChoice) {
        const missing = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missing.passed, false);
        assert.equal(missing.reason, 'choiceMissing');

        const wrongChoice = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(wrongChoice);
        const wrong = evaluateMission({ ...level.sampleSolution, selectedChoice: wrongChoice.id }, level);
        assert.equal(wrong.passed, false);
        assert.equal(wrong.reason, 'choiceWrong');
      }

      // 带全量分类清单的关卡（第 7 关）漏选或错选不可通过
      if (level.goal.classifySpecimens) {
        const incomplete = evaluateMission({ ...level.sampleSolution, classifications: {} }, level);
        assert.equal(incomplete.passed, false);
        assert.equal(incomplete.reason, 'classificationIncomplete');

        const flipped = { ...level.sampleSolution.classifications, pencilLead: 'insulator' };
        const wrongCls = evaluateMission({ ...level.sampleSolution, classifications: flipped }, level);
        assert.equal(wrongCls.passed, false);
        assert.equal(wrongCls.reason, 'classificationWrong');
      }
    }
  });

  await t.test('calculateStars and sanitizeProgress enforce valid bounds and legacy format compatibility', () => {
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

    // 兼容旧版 { cleared: { 1: 3 } }
    assert.deepEqual(sanitizeProgress({ cleared: { 1: 3, 5: 2, 99: 3 } }, 12), { 1: 3, 5: 2 });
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
    for (const reqKey of ['chapter_1', 'chapter_2', 'chapter_3', 'short_circuit', 'conductor', 'insulator', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(reqKey), `VOICE_SCRIPTS missing required key: ${reqKey}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });
});
