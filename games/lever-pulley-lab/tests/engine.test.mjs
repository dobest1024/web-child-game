import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVER_TYPE_INFO,
  LEVER_CLASS_GROUPS,
  LEVER_CLASS_TOOLS,
  REAL_PULLEY_DEFAULTS,
  PULLEY_CONFIGS,
  PULLEY_ORDER,
  evaluateLever,
  evaluatePulley,
  evaluatePulleyEfficiency,
  evaluateLeverTool,
  computeMechanicalAdvantage,
  computeLeverForceCurve,
  computePulleyComparisonCurve,
  computeLeverWorkMetrics,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS } from '../levels.js';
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

  await t.test('computeMechanicalAdvantage and real vs ideal pulley efficiency η = W_useful / W_total', () => {
    assert.equal(computeMechanicalAdvantage(24, 6), 4);
    assert.equal(computeMechanicalAdvantage(3, 6), 0.5);
    assert.equal(computeMechanicalAdvantage(12, 0), 0);

    // 理想模式：η = 100%，W_extra = 0，W_useful === W_total
    const ideal = evaluatePulley({ loadN: 12, pulleyType: 'block2', liftHeightM: 2, realPhysics: false });
    assert.equal(ideal.realPhysics, false);
    assert.equal(ideal.efficiency, 1);
    assert.equal(ideal.efficiencyPct, 100);
    assert.equal(ideal.extraWorkJ, 0);
    assert.equal(ideal.usefulWorkJ, 24);
    assert.equal(ideal.totalWorkJ, 24);
    assert.equal(ideal.actualMA, 2);

    // 真实物理模式：F = (G_物 + G_动)/n + f，η < 100%，W_total = W_useful + W_extra
    const real12 = evaluatePulleyEfficiency({
      loadN: 12,
      pulleyType: 'block2',
      liftHeightM: 2,
      movablePulleyWeightN: REAL_PULLEY_DEFAULTS.movablePulleyWeightN,
      frictionCoeff: REAL_PULLEY_DEFAULTS.frictionCoeff,
    });
    assert.equal(real12.realPhysics, true);
    assert.ok(real12.movableWeightN > 0);
    assert.ok(real12.frictionForceN > 0);
    assert.ok(real12.pullForceN > real12.idealPullForceN);
    assert.ok(real12.efficiency > 0 && real12.efficiency < 1);
    assert.ok(real12.efficiencyPct > 0 && real12.efficiencyPct < 100);
    assert.ok(real12.extraWorkJ > 0);
    assert.ok(Math.abs(real12.usefulWorkJ + real12.extraWorkJ - real12.totalWorkJ) < 0.01);
    assert.ok(Math.abs(real12.usefulWorkJ / real12.totalWorkJ - real12.efficiency) < 0.002);
    assert.ok(real12.actualMA < real12.idealMA);

    // 增加物重 G_物 时，动滑轮与摩擦额外功相对占比下降 -> 机械效率 η 严格升高
    const real6 = evaluatePulleyEfficiency({ loadN: 6, pulleyType: 'block3', liftHeightM: 2 });
    const real18 = evaluatePulleyEfficiency({ loadN: 18, pulleyType: 'block3', liftHeightM: 2 });
    const real36 = evaluatePulleyEfficiency({ loadN: 36, pulleyType: 'block3', liftHeightM: 2 });
    assert.ok(real6.efficiencyPct < real18.efficiencyPct);
    assert.ok(real18.efficiencyPct < real36.efficiencyPct);
  });

  await t.test('LEVER_CLASS_TOOLS covers all 3 lever classes (6 real-life tools) and obeys exact lever physics', () => {
    assert.equal(LEVER_CLASS_GROUPS.length, 3);
    assert.equal(LEVER_CLASS_TOOLS.length, 6);

    const byId = Object.fromEntries(LEVER_CLASS_TOOLS.map((tool) => [tool.id, tool]));
    assert.equal(byId.crowbar.leverClass, 1);
    assert.equal(byId.scissors.leverClass, 1);
    assert.equal(byId.nutcracker.leverClass, 2);
    assert.equal(byId.wheelbarrow.leverClass, 2);
    assert.equal(byId.tweezers.leverClass, 3);
    assert.equal(byId.fishingRod.leverClass, 3);

    for (const tool of LEVER_CLASS_TOOLS) {
      const res = evaluateLeverTool(tool.id, { squeezeFrac: 0.6 });
      // 力矩守恒：F1 * L1 === F2 * L2
      assert.ok(Math.abs(res.effortTorqueNm - res.loadTorqueNm) < 0.005);
      // 理想工具功守恒：W_useful === W_total
      assert.ok(Math.abs(res.usefulWorkJ - res.totalWorkJ) < 0.005);
      if (tool.leverClass === 2) {
        assert.ok(res.mechanicalAdvantage > 1, `Class 2 tool ${tool.id} must always save force`);
        assert.equal(res.leverType, 'effortSaving');
      }
      if (tool.leverClass === 3) {
        assert.ok(res.mechanicalAdvantage < 1, `Class 3 tool ${tool.id} must cost force`);
        assert.ok(res.distanceRatio > 1, `Class 3 tool ${tool.id} must amplify distance`);
        assert.equal(res.leverType, 'effortCostly');
      }
    }

    // 第一类杠杆（剪刀/撬棍）随动力臂变化既可省力也可费力
    const scissorSave = evaluateLeverTool('scissors', { effortArmCm: 14, loadArmCm: 8 });
    const scissorCost = evaluateLeverTool('scissors', { effortArmCm: 4, loadArmCm: 8 });
    assert.equal(scissorSave.leverType, 'effortSaving');
    assert.equal(scissorCost.leverType, 'effortCostly');
  });

  await t.test('computeLeverForceCurve produces exact inverse hyperbola and pulley comparison curve scales monotonically', () => {
    const curve = computeLeverForceCurve({ loadN: 12, loadArm: 2, minEffortArm: 1, maxEffortArm: 8, step: 1 });
    assert.equal(curve.length, 8);
    for (let i = 0; i < curve.length; i++) {
      const pt = curve[i];
      assert.ok(Math.abs(pt.requiredForceN * pt.effortArm - 24) < 0.01);
      if (i > 0) {
        assert.ok(pt.requiredForceN < curve[i - 1].requiredForceN, 'Force must strictly decrease as effort arm grows');
      }
    }

    const idealPulleyCurve = computePulleyComparisonCurve({ loadN: 24, liftHeightM: 2, realPhysics: false });
    const realPulleyCurve = computePulleyComparisonCurve({ loadN: 24, liftHeightM: 2, realPhysics: true });
    assert.equal(idealPulleyCurve.length, 4);
    for (let i = 0; i < idealPulleyCurve.length; i++) {
      assert.equal(idealPulleyCurve[i].ropeSegments, i + 1);
      assert.ok(realPulleyCurve[i].pullForceN > idealPulleyCurve[i].pullForceN);
      if (i > 0) {
        assert.ok(idealPulleyCurve[i].pullForceN < idealPulleyCurve[i - 1].pullForceN);
        assert.ok(idealPulleyCurve[i].pullDistanceM > idealPulleyCurve[i - 1].pullDistanceM);
      }
    }

    const lev = evaluateLever({
      fulcrumPos: 5,
      weights: [
        { pos: 2, massN: 6 },
        { pos: 8, massN: 6 },
      ],
    });
    const work = computeLeverWorkMetrics(lev);
    assert.equal(work.usefulWorkJ, work.totalWorkJ);
    assert.equal(work.efficiencyPct, 100);

    // 所有 12 关与沙盒/图鉴均配有无剧透 POE 猜想题
    for (let id = 1; id <= 12; id++) {
      assert.ok(POE_PROMPTS[id] && POE_PROMPTS[id].options.length >= 2, `Missing POE prompt for level ${id}`);
    }
    assert.ok(POE_PROMPTS['sandbox-lever'] && POE_PROMPTS['sandbox-pulley']);
    for (const tool of LEVER_CLASS_TOOLS) {
      assert.ok(POE_PROMPTS[`tool-${tool.id}`], `Missing POE prompt for tool ${tool.id}`);
    }
  });
});
