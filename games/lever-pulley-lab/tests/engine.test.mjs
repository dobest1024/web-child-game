import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVER_TYPE_INFO,
  PULLEY_CONFIGS,
  PULLEY_ORDER,
  evaluateLever,
  evaluatePulley,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Lever & Pulley Lab Physics and Mission Engine', async (t) => {
  await t.test('evaluateLever computes exact left/right/net torque, tilt sign, and balance', () => {
    // 对称平衡：4N×3 = 4N×3
    const sym = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 2, massN: 4 },
        { pos: 8, massN: 4 },
      ],
    });
    assert.equal(sym.leftTorque, 12);
    assert.equal(sym.rightTorque, 12);
    assert.equal(sym.netTorque, 0);
    assert.equal(sym.tiltAngleDeg, 0);
    assert.equal(sym.balanced, true);
    assert.equal(sym.leverType, 'equalArm');
    assert.equal(sym.mechanicalAdvantage, 1);

    // 左侧更重 -> 负净力矩，向左倾斜
    const tiltLeft = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 1, massN: 6 }, // torque 24
        { pos: 7, massN: 4 }, // torque 8
      ],
    });
    assert.equal(tiltLeft.leftTorque, 24);
    assert.equal(tiltLeft.rightTorque, 8);
    assert.equal(tiltLeft.netTorque, -16);
    assert.equal(tiltLeft.balanced, false);
    assert.ok(tiltLeft.tiltAngleDeg < 0);

    // 右侧更重 -> 正净力矩，向右倾斜
    const tiltRight = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 3, massN: 2 }, // torque 4
        { pos: 9, massN: 5 }, // torque 20
      ],
    });
    assert.equal(tiltRight.netTorque, 16);
    assert.equal(tiltRight.balanced, false);
    assert.ok(tiltRight.tiltAngleDeg > 0);

    // 挂在支点正上方的钩码力臂为 0，不影响力矩平衡
    const atFulcrum = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 2, massN: 4 },
        { pos: 5, massN: 99 },
        { pos: 8, massN: 4 },
      ],
    });
    assert.equal(atFulcrum.leftTorque, 12);
    assert.equal(atFulcrum.rightTorque, 12);
    assert.equal(atFulcrum.balanced, true);

    // 多砝码叠加力矩平衡：3×4 + 2×2 = 16 vs 2×1 + 2×4 + 3×2 = 16
    const multi = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 1, massN: 3, role: 'load' },
        { pos: 3, massN: 2, role: 'load' },
        { pos: 6, massN: 2, role: 'effort' },
        { pos: 9, massN: 2, role: 'effort' },
        { pos: 7, massN: 3, role: 'effort' },
      ],
    });
    assert.equal(multi.leftTorque, 16);
    assert.equal(multi.rightTorque, 16);
    assert.equal(multi.balanced, true);
  });

  await t.test('evaluateLever classifies effortSaving, equalArm, and effortCostly with fulcrum shift', () => {
    // 移动支点靠近阻力：支点在 3，阻力 12N 在 1（臂=2），动力 4N 在 9（臂=6）-> 3倍省力杠杆
    const saving = evaluateLever({
      fulcrumPos: 3,
      weights: [
        { pos: 1, massN: 12, role: 'load' },
        { pos: 9, massN: 4, role: 'effort' },
      ],
    });
    assert.equal(saving.balanced, true);
    assert.equal(saving.loadArm, 2);
    assert.equal(saving.effortArm, 6);
    assert.equal(saving.mechanicalAdvantage, 3);
    assert.equal(saving.leverType, 'effortSaving');

    // 支点移向中间（5）-> 不再平衡，且相同两物距支点均为 4 -> 等臂
    const shifted = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 1, massN: 12, role: 'load' },
        { pos: 9, massN: 4, role: 'effort' },
      ],
    });
    assert.equal(shifted.balanced, false);
    assert.equal(shifted.leverType, 'equalArm');
    assert.equal(shifted.mechanicalAdvantage, 1);

    // 费力杠杆：阻力 3N 在 1（臂=4），动力 6N 在 7（臂=2）-> MA = 0.5
    const costly = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 1, massN: 3, role: 'load' },
        { pos: 7, massN: 6, role: 'effort' },
      ],
    });
    assert.equal(costly.balanced, true);
    assert.equal(costly.loadArm, 4);
    assert.equal(costly.effortArm, 2);
    assert.equal(costly.mechanicalAdvantage, 0.5);
    assert.equal(costly.leverType, 'effortCostly');
    assert.ok(LEVER_TYPE_INFO.effortSaving && LEVER_TYPE_INFO.equalArm && LEVER_TYPE_INFO.effortCostly);
  });

  await t.test('evaluatePulley validates all 5 pulley types and strict force × distance conservation', () => {
    assert.deepEqual(PULLEY_ORDER, ['fixed', 'movable', 'block2', 'block3', 'block4']);

    const expected = [
      { type: 'fixed', segs: 1, dir: true, saving: false },
      { type: 'movable', segs: 2, dir: false, saving: true },
      { type: 'block2', segs: 2, dir: true, saving: true },
      { type: 'block3', segs: 3, dir: true, saving: true },
      { type: 'block4', segs: 4, dir: true, saving: true },
    ];

    for (const loadN of [12, 24, 30]) {
      for (const liftHeightM of [1, 2, 2.5]) {
        for (const item of expected) {
          assert.ok(PULLEY_CONFIGS[item.type], `Missing config for ${item.type}`);
          const res = evaluatePulley({ loadN, pulleyType: item.type, liftHeightM });
          assert.equal(res.ropeSegments, item.segs);
          assert.equal(res.directionChanged, item.dir);
          assert.equal(res.effortSaving, item.saving);
          assert.equal(res.mechanicalAdvantage, item.segs);
          assert.ok(
            Math.abs(res.pullForceN - loadN / item.segs) < 1e-3,
            `${item.type} force mismatch: ${res.pullForceN} vs ${loadN / item.segs}`,
          );
          assert.ok(
            Math.abs(res.pullDistanceM - liftHeightM * item.segs) < 1e-4,
            `${item.type} distance mismatch: ${res.pullDistanceM} vs ${liftHeightM * item.segs}`,
          );
          // 理想机械功守恒：F × s === G × h
          const expectedWork = loadN * liftHeightM;
          assert.ok(
            Math.abs(res.pullForceN * res.pullDistanceM - expectedWork) < 0.01,
            `${item.type} violated work conservation: ${res.pullForceN} * ${res.pullDistanceM} != ${expectedWork}`,
          );
          assert.ok(Math.abs(res.workJ - expectedWork) < 1e-4);
          assert.ok(Math.abs(res.pullWorkJ - expectedWork) < 0.01);
        }
      }
    }
  });

  await t.test('all 12 levels across 3 chapters + SANDBOX_MODE satisfy structure, fail initialState, and pass sampleSolution', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.ok(SANDBOX_MODE && SANDBOX_MODE.leverDefault && SANDBOX_MODE.pulleyDefault);

    const ids = new Set();
    for (const level of LEVELS) {
      assert.ok(!ids.has(level.id), `Duplicate level id ${level.id}`);
      ids.add(level.id);

      assert.ok(level.initialState, `Level ${level.id} missing initialState`);
      assert.ok(level.sampleSolution, `Level ${level.id} missing sampleSolution`);
      assert.ok(typeof level.hint === 'string' && level.hint.length > 0, `Level ${level.id} missing hint`);
      assert.ok(
        level.scienceCard && level.scienceCard.title && level.scienceCard.body && level.scienceCard.formula,
        `Level ${level.id} missing complete scienceCard`,
      );

      // 初始状态必须未通关
      const initRes = evaluateMission(level.initialState, level);
      assert.equal(
        initRes.passed,
        false,
        `Level ${level.id} (${level.title}) must fail at initialState`,
      );

      // 参考解法必须通关
      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(
        passRes.passed,
        true,
        `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`,
      );

      // 有科学选择题的关卡，未选和选错都不得通过
      if (level.goal.requiredChoice) {
        const missingChoice = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missingChoice.passed, false);
        assert.equal(missingChoice.reason, 'choiceMissing');

        const distractor = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(distractor, `Level ${level.id} needs distractor choice`);
        const wrongChoice = evaluateMission({
          ...level.sampleSolution,
          selectedChoice: distractor.id,
        }, level);
        assert.equal(wrongChoice.passed, false);
        assert.equal(wrongChoice.reason, 'choiceWrong');
      }
    }
  });

  await t.test('evaluateMission enforces lever type, MA, pulley overload, direction, and hoist height', () => {
    // 第 4 关：平衡但省力倍数不足 3 倍应被拦截
    const lv4 = LEVELS.find((l) => l.id === 4);
    const lowMa = evaluateMission({
      mode: 'lever',
      fulcrumPos: 4, // load at 1 => arm 3, torque 45; effort 15 at 7 => arm 3 => MA = 1
      weights: [
        { id: 'l4-chest', pos: 1, massN: 15, role: 'load', fixed: true },
        { id: 'u-1', pos: 7, massN: 15, role: 'effort', fixed: false },
      ],
    }, lv4);
    assert.equal(lowMa.passed, false);
    assert.equal(lowMa.reason, 'leverType');

    const lv4Ma2 = evaluateMission({
      mode: 'lever',
      fulcrumPos: 3, // load at 1 => arm 2, torque 30; effort 7.5 at 7 => arm 4 => MA = 2 < 3
      weights: [
        { id: 'l4-chest', pos: 1, massN: 15, role: 'load', fixed: true },
        { id: 'u-1', pos: 7, massN: 7.5, role: 'effort', fixed: false },
      ],
    }, lv4);
    assert.equal(lv4Ma2.passed, false);
    assert.equal(lv4Ma2.reason, 'mechanicalAdvantage');

    // 第 9 关：动滑轮无法改变方向（向下拉），即使升到 2m 也不能过关
    const lv9 = LEVELS.find((l) => l.id === 9);
    const wrongDir = evaluateMission({
      mode: 'pulley',
      pulleyType: 'movable',
      loadN: 6,
      liftHeightM: 2,
    }, lv9);
    assert.equal(wrongDir.passed, false);
    assert.equal(wrongDir.reason, 'direction');

    // 第 11 关：二股滑轮组拉力 9N 超过 7N 量程
    const lv11 = LEVELS.find((l) => l.id === 11);
    const overloaded = evaluateMission({
      mode: 'pulley',
      pulleyType: 'block2',
      loadN: 18,
      liftHeightM: 2,
    }, lv11);
    assert.equal(overloaded.passed, false);
    assert.equal(overloaded.reason, 'overload');

    // 第 11 关：三股滑轮组但尚未吊到 2m
    const halfHoist = evaluateMission({
      mode: 'pulley',
      pulleyType: 'block3',
      loadN: 18,
      liftHeightM: 1,
    }, lv11);
    assert.equal(halfHoist.passed, false);
    assert.equal(halfHoist.reason, 'notLifted');
  });

  await t.test('level prompts strictly avoid direct solution parameter spoilers', () => {
    // 滑轮关卡题干不直接剧透要选的滑轮名称（定滑轮/动滑轮/三股滑轮组/四股滑轮组）
    const pulleyLevels = LEVELS.filter((l) => l.mode === 'pulley');
    for (const lv of pulleyLevels) {
      assert.doesNotMatch(
        lv.question,
        /选定滑轮|换动滑轮|三股滑轮组|四股滑轮组|刻度\s*\d/,
        `Level ${lv.id} question should not spoil the exact answer`,
      );
    }
    // 杠杆关卡题干不直接剧透目标刻度号
    const leverLevels = LEVELS.filter((l) => l.mode === 'lever');
    for (const lv of leverLevels) {
      assert.doesNotMatch(
        lv.question,
        /刻度\s*\d|挂在[左右]?\s*\d\s*格|支点移到\s*\d/,
        `Level ${lv.id} question should not spoil the target notch`,
      );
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
      13: 3,
      foo: 2,
      4: 'invalid',
      5: 0,
      6: -1,
      7: 0.4,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([3, 3], 12), {});
  });

  await t.test('voice-map exports VOICE_MAP stub object and 12 kid-friendly VOICE_SCRIPTS entries', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(!keys.has(item.key), `Duplicate voice key ${item.key}`);
      keys.add(item.key);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });
});
