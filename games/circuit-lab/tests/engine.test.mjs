import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECIMENS,
  SPECIMEN_LIST,
  BULB_R,
  BOARD_METRICS,
  solveCircuit,
  analyzeBulbTopology,
  computeEquivalentResistance,
  computeOhmCurvePoints,
  sampleCircuitAtPoint,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import {
  CHAPTERS,
  LEVELS,
  SANDBOX_MODE,
  CLASSIC_CIRCUITS,
  PREDICT_PROMPTS,
} from '../levels.js';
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

  await t.test('sliding rheostat (0–20Ω) smoothly controls current and bulb brightness per Ohm law', () => {
    const dimmerPreset = CLASSIC_CIRCUITS.find((c) => c.id === 'dimmer_rheostat');
    assert.ok(dimmerPreset, 'dimmer_rheostat preset must exist in CLASSIC_CIRCUITS');

    const readings = [0, 5, 10, 15, 20].map((ohms) => {
      const state = {
        fuseTripped: false,
        components: dimmerPreset.state.components.map((c) => (
          c.type === 'rheostat' ? { ...c, resistance: ohms } : { ...c }
        )),
      };
      const res = solveCircuit(state);
      assert.equal(res.shortCircuit, false);
      assert.equal(res.poweredBulbCount, 1);
      return {
        ohms,
        amps: res.branches.cg_d_bulb.amps,
        brightness: res.branches.cg_d_bulb.brightness,
        rEq: computeEquivalentResistance(res).rEq,
      };
    });

    // 随阻值单调增加：电流与亮度严格单调递减，等效电阻严格递增
    for (let i = 1; i < readings.length; i++) {
      assert.ok(readings[i].amps < readings[i - 1].amps, `Current must drop from ${readings[i - 1].ohms}Ω to ${readings[i].ohms}Ω`);
      assert.ok(readings[i].brightness < readings[i - 1].brightness, `Brightness must drop from ${readings[i - 1].ohms}Ω to ${readings[i].ohms}Ω`);
      assert.ok(readings[i].rEq > readings[i - 1].rEq, `Equivalent R must rise from ${readings[i - 1].ohms}Ω to ${readings[i].ohms}Ω`);
    }
    assert.ok(readings[0].brightness >= 1.6, '0Ω at 3V should be super bright');
    assert.ok(readings[4].brightness <= 0.78 && readings[4].brightness >= 0.55, '20Ω at 3V should dim visibly while staying lit');

    // 0Ω 变阻器直接跨接电源无负载时应安全触发短路保护
    const bareShort = solveCircuit({
      fuseTripped: false,
      components: [
        { id: 'b', type: 'battery', a: '0,2', b: '0,1', voltage: 1.5 },
        { id: 'r', type: 'rheostat', a: '0,1', b: '0,2', resistance: 0 },
      ],
    });
    assert.equal(bareShort.shortCircuit, true);
    assert.equal(bareShort.fuseTripped, true);
  });

  await t.test('staircase SPDT two-way switch obeys exact 4-state XOR/XNOR lighting truth table', () => {
    const stairPreset = CLASSIC_CIRCUITS.find((c) => c.id === 'staircase_spdt');
    assert.ok(stairPreset, 'staircase_spdt preset must exist in CLASSIC_CIRCUITS');

    const runPair = (t1, t2) => {
      const state = {
        fuseTripped: false,
        components: stairPreset.state.components.map((c) => {
          if (c.id === 'cg_st_sw1') return { ...c, throwIndex: t1 };
          if (c.id === 'cg_st_sw2') return { ...c, throwIndex: t2 };
          return { ...c };
        }),
      };
      return solveCircuit(state);
    };

    // 同向上路 (0,0) -> 亮，且下联线电流严格为 0
    const r00 = runPair(0, 0);
    assert.equal(r00.shortCircuit, false);
    assert.equal(r00.branches.cg_st_bulb.lit, true);
    assert.equal(r00.branches.cg_st_t1.energized, true);
    assert.equal(r00.branches.cg_st_b1.amps, 0);

    // 拨动楼下开关 (1,0) -> 灭
    const r10 = runPair(1, 0);
    assert.equal(r10.branches.cg_st_bulb.lit, false);
    assert.equal(r10.totalCurrent, 0);

    // 再拨动楼上开关 (1,1) -> 亮，且上联线电流严格为 0
    const r11 = runPair(1, 1);
    assert.equal(r11.branches.cg_st_bulb.lit, true);
    assert.equal(r11.branches.cg_st_b1.energized, true);
    assert.equal(r11.branches.cg_st_t1.amps, 0);

    // 再拨回楼下开关 (0,1) -> 灭
    const r01 = runPair(0, 1);
    assert.equal(r01.branches.cg_st_bulb.lit, false);
    assert.equal(r01.totalCurrent, 0);
  });

  await t.test('CLASSIC_CIRCUITS (5 presets) and PREDICT_PROMPTS (all 12 levels + sandbox) are valid', () => {
    assert.equal(CLASSIC_CIRCUITS.length, 5);
    const ids = CLASSIC_CIRCUITS.map((c) => c.id);
    for (const reqId of ['series_double', 'parallel_double', 'dimmer_rheostat', 'staircase_spdt', 'short_fuse_guard']) {
      assert.ok(ids.includes(reqId), `Missing classic circuit preset: ${reqId}`);
    }
    for (const preset of CLASSIC_CIRCUITS) {
      const res = solveCircuit(preset.state);
      assert.equal(res.shortCircuit, false, `Classic circuit ${preset.id} must start safe without short`);
      assert.ok(res.poweredBulbCount >= 1, `Classic circuit ${preset.id} should illuminate at least 1 bulb initially`);
    }

    for (let id = 1; id <= 12; id++) {
      const p = PREDICT_PROMPTS[id];
      assert.ok(p && p.prompt && Array.isArray(p.options) && p.options.length >= 2, `Missing POE prompt for level ${id}`);
      assert.ok(p.options.some((o) => o.id === p.correctId), `Level ${id} POE correctId must match an option`);
    }
    assert.ok(PREDICT_PROMPTS.sandbox && PREDICT_PROMPTS.dimmer_rheostat && PREDICT_PROMPTS.staircase_spdt);
  });

  await t.test('computeOhmCurvePoints, computeEquivalentResistance, and multimeter sampleCircuitAtPoint are accurate', () => {
    // 理论欧姆斜率 I = U / R
    const pts = computeOhmCurvePoints(10, 4.0, 4);
    assert.equal(pts.length, 5);
    assert.deepEqual(pts[0], { x: 0, y: 0 });
    assert.deepEqual(pts[4], { x: 4, y: 0.4 });
    assert.deepEqual(computeOhmCurvePoints(0, 4.0, 4), []);
    assert.deepEqual(computeOhmCurvePoints(Number.POSITIVE_INFINITY, 4.0, 4), []);

    // 串联双灯分压测试：万用表测节点电位与元件压降/电流/电阻/功率
    const seriesPreset = CLASSIC_CIRCUITS.find((c) => c.id === 'series_double').state;
    const solved = solveCircuit(seriesPreset);
    const eq = computeEquivalentResistance(solved);
    assert.ok(eq.rEq > 19.5 && eq.rEq < 21.5, `Expected ~20.4Ω series R_eq, got ${eq.rEq}`);

    // 节点 (2,1) 位于两盏串联灯泡正中间，节点电位应约为总电压的一半 (~0.75 V)
    const midNodeX = BOARD_METRICS.originX + 2 * BOARD_METRICS.stepX;
    const midNodeY = BOARD_METRICS.originY + 1 * BOARD_METRICS.stepY;
    const nodeSample = sampleCircuitAtPoint(seriesPreset, solved, midNodeX, midNodeY);
    assert.equal(nodeSample.kind, 'node');
    assert.equal(nodeSample.nodeId, '2,1');
    assert.ok(nodeSample.voltage > 0.65 && nodeSample.voltage < 0.85, `Midpoint node V should be ~0.75V, got ${nodeSample.voltage}`);

    // 灯泡1 位于 (1,1)-(2,1) 中点：压降 ~0.73V, 电流 ~0.073A, 电阻 10Ω, 功率 ~0.053W
    const bulb1X = BOARD_METRICS.originX + 1.5 * BOARD_METRICS.stepX;
    const bulb1Y = BOARD_METRICS.originY + 1 * BOARD_METRICS.stepY;
    const bulbSample = sampleCircuitAtPoint(seriesPreset, solved, bulb1X, bulb1Y);
    assert.equal(bulbSample.kind, 'component');
    assert.equal(bulbSample.type, 'bulb');
    assert.equal(bulbSample.resistance, BULB_R);
    assert.ok(bulbSample.voltage > 0.65 && bulbSample.voltage < 0.82);
    assert.ok(bulbSample.amps > 0.065 && bulbSample.amps < 0.082);
    assert.ok(bulbSample.power > 0.04 && bulbSample.power < 0.07);

    // 空白区域返回整机电路摘要
    const boardSample = sampleCircuitAtPoint(seriesPreset, solved, 610, 385);
    assert.equal(boardSample.kind, 'board');
    assert.ok(boardSample.voltage >= 1.4 && boardSample.voltage <= 1.6);
    assert.ok(boardSample.amps > 0.06);
  });
});
