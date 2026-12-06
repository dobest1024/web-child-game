import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PH_CLASS_INFO,
  SOLUTIONS,
  INDICATORS,
  PH_SPECTRUM,
  classifyPH,
  getIndicatorColor,
  mixSolutionPH,
  computeCO2Reaction,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  classifyDetailedPH,
  solveAcidBaseEquilibrium,
  computeTitrationStep,
  generateTitrationCurve,
  computeIonCounts,
  LIFE_SCENARIOS,
  evaluateLifeScenario,
  sampleProbeAtPH,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS, ION_GUIDE_CARDS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Acid-Base Lab Chemistry & Mission Engine', async (t) => {
  await t.test('SOLUTIONS and INDICATORS include all real chemistry datasets and mystery vials A/B/C', () => {
    const requiredSolutions = [
      ['lemon', 2.2],
      ['vinegar', 3.0],
      ['sodaPop', 4.2],
      ['water', 7.0],
      ['bakingSoda', 8.5],
      ['soap', 10.2],
      ['limewater', 12.0],
    ];
    for (const [id, expectedPh] of requiredSolutions) {
      assert.ok(SOLUTIONS[id], `Missing solution ${id}`);
      assert.equal(SOLUTIONS[id].ph, expectedPh, `Unexpected pH for ${id}`);
    }
    assert.ok(SOLUTIONS.A?.isMystery && classifyPH(SOLUTIONS.A.ph) === 'acid');
    assert.ok(SOLUTIONS.B?.isMystery && classifyPH(SOLUTIONS.B.ph) === 'neutral');
    assert.ok(SOLUTIONS.C?.isMystery && classifyPH(SOLUTIONS.C.ph) === 'base');
    assert.ok(INDICATORS.cabbage && INDICATORS.litmus && INDICATORS.phenolphthalein);
    assert.equal(PH_SPECTRUM.length, 14);
    assert.ok(PH_CLASS_INFO.acid && PH_CLASS_INFO.neutral && PH_CLASS_INFO.base);
  });

  await t.test('classifyPH accurately separates acid, neutral, and base ranges', () => {
    assert.equal(classifyPH(1.0), 'acid');
    assert.equal(classifyPH(2.2), 'acid');
    assert.equal(classifyPH(6.4), 'acid');
    assert.equal(classifyPH(6.5), 'neutral');
    assert.equal(classifyPH(7.0), 'neutral');
    assert.equal(classifyPH(7.5), 'neutral');
    assert.equal(classifyPH(7.6), 'base');
    assert.equal(classifyPH(10.2), 'base');
    assert.equal(classifyPH(14.0), 'base');
    assert.equal(classifyPH(Number.NaN), 'neutral');
  });

  await t.test('getIndicatorColor transitions accurately across pH 2..12 for all 3 indicators', () => {
    // 1. 紫甘蓝花青素全光谱（pH 1–14）
    assert.equal(getIndicatorColor('cabbage', 2.2).band, 'red');
    assert.equal(getIndicatorColor('cabbage', 3.0).band, 'red');
    assert.equal(getIndicatorColor('cabbage', 4.2).band, 'pinkPurple');
    assert.equal(getIndicatorColor('cabbage', 7.0).band, 'bluePurple');
    assert.equal(getIndicatorColor('cabbage', 8.5).band, 'teal');
    assert.equal(getIndicatorColor('cabbage', 10.2).band, 'green');
    assert.equal(getIndicatorColor('cabbage', 12.0).band, 'yellow');

    // 2. 石蕊试纸（酸红 / 中紫 / 碱蓝）
    assert.equal(getIndicatorColor('litmus', 2.2).band, 'red');
    assert.equal(getIndicatorColor('litmus', 4.2).band, 'red');
    assert.equal(getIndicatorColor('litmus', 7.0).band, 'purple');
    assert.equal(getIndicatorColor('litmus', 8.5).band, 'blue');
    assert.equal(getIndicatorColor('litmus', 12.0).band, 'blue');

    // 3. 酚酞试剂（pH < 8.2 无色；pH >= 8.2 粉红）
    assert.equal(getIndicatorColor('phenolphthalein', 2.2).band, 'colorless');
    assert.equal(getIndicatorColor('phenolphthalein', 7.0).band, 'colorless');
    assert.equal(getIndicatorColor('phenolphthalein', 8.1).band, 'colorless');
    assert.equal(getIndicatorColor('phenolphthalein', 8.2).band, 'pink');
    assert.equal(getIndicatorColor('phenolphthalein', 8.5).band, 'pink');
    assert.equal(getIndicatorColor('phenolphthalein', 10.2).band, 'pink');
    assert.equal(getIndicatorColor('phenolphthalein', 12.0).band, 'pink');
  });

  await t.test('mixSolutionPH smoothly neutralizes acid toward 7 with base and base toward 7 with acid', () => {
    // 0 滴不变
    assert.equal(mixSolutionPH(2.2, 'base', 0), 2.2);

    // 酸性柠檬汁滴加小苏打水：单调上升并平滑穿过中性区
    let ph = 2.2;
    let reachedNeutral = false;
    for (let i = 1; i <= 12; i++) {
      const next = mixSolutionPH(ph, 'bakingSoda', 1);
      assert.ok(next > ph, `Expected drop ${i} (${next}) > previous (${ph})`);
      if (classifyPH(next) === 'neutral') reachedNeutral = true;
      ph = next;
    }
    assert.equal(reachedNeutral, true, 'Expected lemon + bakingSoda curve to pass through neutral');
    assert.equal(classifyPH(ph), 'base', 'Expected excess base drops to overshoot into alkaline');

    // 多次单滴与一次多滴等价
    assert.equal(mixSolutionPH(2.2, 'bakingSoda', 9), 7.02);
    assert.equal(classifyPH(mixSolutionPH(2.2, 'bakingSoda', 9)), 'neutral');

    // 碱性肥皂水滴加白醋：单调下降并穿过中性区
    let basePh = 10.2;
    let baseReachedNeutral = false;
    for (let i = 1; i <= 8; i++) {
      const next = mixSolutionPH(basePh, 'vinegar', 1);
      assert.ok(next < basePh, `Expected acid drop ${i} (${next}) < previous (${basePh})`);
      if (classifyPH(next) === 'neutral') baseReachedNeutral = true;
      basePh = next;
    }
    assert.equal(baseReachedNeutral, true, 'Expected soap + vinegar curve to pass through neutral');
    assert.equal(classifyPH(basePh), 'acid', 'Expected excess acid drops to overshoot into acidic');

    // 通用 'base' 与 'acid' 别名同样工作
    assert.ok(mixSolutionPH(3.0, 'base', 3) > 3.0);
    assert.ok(mixSolutionPH(10.0, 'acid', 3) < 10.0);

    // 纯净水只向 7 稀释、不越过 7
    const dilutedAcid = mixSolutionPH(3.0, 'water', 5);
    assert.ok(dilutedAcid > 3.0 && dilutedAcid < 7.0);
    const dilutedBase = mixSolutionPH(11.0, 'water', 5);
    assert.ok(dilutedBase < 11.0 && dilutedBase > 7.0);
  });

  await t.test('computeCO2Reaction enforces limiting-reagent stoichiometry and low-before-high candle physics', () => {
    // 单独放小苏打或单独放白醋：零反应！
    const sodaOnly = computeCO2Reaction({ bakingSodaSpoons: 3, vinegarMl: 0 });
    assert.equal(sodaOnly.co2VolumeMl, 0);
    assert.equal(sodaOnly.balloonRadiusRatio, 0);
    assert.equal(sodaOnly.fizzIntensity, 0);
    assert.equal(sodaOnly.extinguishedLowCandle, false);
    assert.equal(sodaOnly.extinguishedHighCandle, false);
    assert.equal(sodaOnly.limitingReagent, 'vinegar');

    const vinegarOnly = computeCO2Reaction({ bakingSodaSpoons: 0, vinegarMl: 80 });
    assert.equal(vinegarOnly.co2VolumeMl, 0);
    assert.equal(vinegarOnly.balloonRadiusRatio, 0);
    assert.equal(vinegarOnly.extinguishedLowCandle, false);
    assert.equal(vinegarOnly.extinguishedHighCandle, false);
    assert.equal(vinegarOnly.limitingReagent, 'bakingSoda');

    // 限量试剂：白醋再多，只有 1 勺小苏打也只产 150 mL CO₂（仅熄灭矮蜡烛）
    const limitedBySoda = computeCO2Reaction({ bakingSodaSpoons: 1, vinegarMl: 100 });
    const smallBalanced = computeCO2Reaction({ bakingSodaSpoons: 1, vinegarMl: 20 });
    assert.equal(limitedBySoda.co2VolumeMl, smallBalanced.co2VolumeMl);
    assert.equal(limitedBySoda.limitingReagent, 'bakingSoda');
    assert.equal(smallBalanced.extinguishedLowCandle, true);
    assert.equal(smallBalanced.extinguishedHighCandle, false);

    // 限量试剂：小苏打再多，只有 20 mL 白醋也受白醋限制
    const limitedByVinegar = computeCO2Reaction({ bakingSodaSpoons: 5, vinegarMl: 20 });
    assert.equal(limitedByVinegar.co2VolumeMl, smallBalanced.co2VolumeMl);
    assert.equal(limitedByVinegar.limitingReagent, 'vinegar');

    // 足量反应：吹起大气球且先后熄灭矮蜡烛和高蜡烛
    const fullReaction = computeCO2Reaction({ bakingSodaSpoons: 3, vinegarMl: 60 });
    assert.ok(fullReaction.co2VolumeMl > smallBalanced.co2VolumeMl);
    assert.ok(fullReaction.balloonRadiusRatio >= 0.8);
    assert.ok(fullReaction.fizzIntensity > smallBalanced.fizzIntensity);
    assert.equal(fullReaction.extinguishedLowCandle, true);
    assert.equal(fullReaction.extinguishedHighCandle, true);
  });

  await t.test('all 12 levels across 3 chapters fail initialState, pass sampleSolution, and have zero parameter spoilers', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.ok(SANDBOX_MODE && Array.isArray(SANDBOX_MODE.benches) && SANDBOX_MODE.benches.length === 2);

    const spoilerPatterns = [
      /pH\s*[=<>≥≤]?\s*\d/i,
      /\d+\s*[滴勺]/,
      /\d+\s*mL/i,
      /[≥≤<>]\s*\d/,
    ];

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

      for (const rx of spoilerPatterns) {
        assert.equal(
          rx.test(level.question),
          false,
          `Level ${level.id} question contains parameter spoiler matching ${rx}: "${level.question}"`,
        );
      }

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(
        passRes.passed,
        true,
        `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`,
      );
    }

    // 第 3 关：未检验就直接蒙答案必须被拒绝
    const lv3 = LEVELS[2];
    const blindGuessRes = evaluateMission({
      ...lv3.initialState,
      guesses: { A: 'acid', B: 'neutral', C: 'base' },
    }, lv3);
    assert.equal(blindGuessRes.passed, false);
    assert.equal(blindGuessRes.reason, 'untestedTube');

    // 第 8 关：只用 1 种指示剂必须被拒绝（需双指示剂交叉验证）
    const lv8 = LEVELS[7];
    const singleIndRes = evaluateMission({
      ...lv8.sampleSolution,
      tested: { A: ['phenolphthalein'], B: ['phenolphthalein'] },
    }, lv8);
    assert.equal(singleIndRes.passed, false);
    assert.equal(singleIndRes.reason, 'needMoreIndicators');

    // 第 11 关：产生过量 CO₂ 把两支蜡烛都吹灭必须提示用量过多
    const lv11 = LEVELS[10];
    const tooMuchCo2 = evaluateMission({
      ...lv11.sampleSolution,
      bakingSodaSpoons: 4,
      vinegarMl: 80,
      poured: true,
    }, lv11);
    assert.equal(tooMuchCo2.passed, false);
    assert.equal(tooMuchCo2.reason, 'highCandleMismatch');

    // 所有含选择题的关卡，选错选项必须被拒绝
    for (const lv of LEVELS.filter((item) => item.goal?.requiredChoice)) {
      const wrongOpt = lv.choices.find((c) => c.id !== lv.goal.requiredChoice);
      assert.ok(wrongOpt, `Level ${lv.id} needs distractor choice`);
      const wrongRes = evaluateMission({
        ...lv.sampleSolution,
        selectedChoice: wrongOpt.id,
      }, lv);
      assert.equal(wrongRes.passed, false);
      assert.equal(wrongRes.reason, 'choiceWrong');
    }
  });

  await t.test('calculateStars and sanitizeProgress enforce bounds safely', () => {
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
      13: 2,
      bad: 3,
      5: 0,
      6: -1,
      7: 0.4,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([3, 3], 12), {});
  });

  await t.test('voice-map exports VOICE_MAP object and 12 valid Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);
    const seen = new Set();
    for (const entry of VOICE_SCRIPTS) {
      assert.ok(typeof entry.key === 'string' && entry.key.length > 0);
      assert.ok(!seen.has(entry.key), `Duplicate voice script key: ${entry.key}`);
      seen.add(entry.key);
      assert.ok(typeof entry.text === 'string' && entry.text.length >= 10);
    }
  });

  await t.test('computeTitrationStep produces classic S-curve jump across pH 7, weak-acid buffering, and water dilution', () => {
    // 1. 强酸 (pH 2.0) + 强碱滴定：经典锐跃 S 型曲线
    const step0 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 0, curveMode: 'strong' });
    const step5 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 5, curveMode: 'strong' });
    const step9 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 9, curveMode: 'strong' });
    const step10 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 10, curveMode: 'strong' });
    const step11 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 11, curveMode: 'strong' });
    const step16 = computeTitrationStep({ initialPH: 2.0, titrantType: 'base', drops: 16, curveMode: 'strong' });

    assert.equal(step0.ph, 2.0);
    assert.ok(step5.ph > step0.ph && step5.ph < 3.0);
    assert.ok(step9.ph > step5.ph && step9.ph < 4.0);
    assert.equal(step10.ph, 7.0);
    assert.equal(step10.classification, 'neutral');
    assert.equal(step10.isNearEquivalence, true);
    assert.ok(step11.ph > 10.0, `Expected sharp S-curve jump past pH 10 at drop 11, got ${step11.ph}`);
    assert.ok(step16.ph > step11.ph && step16.ph < 13.0);

    // 验证等当点附近单滴跳变斜率显著大于前后平缓区（真正的 S 型曲线！）
    const jumpNearEq = step11.ph - step9.ph;
    const slopeEarly = step5.ph - step0.ph;
    const slopeLate = step16.ph - step11.ph;
    assert.ok(jumpNearEq > slopeEarly * 4, `Expected sharp S jump (${jumpNearEq}) >> early slope (${slopeEarly})`);
    assert.ok(jumpNearEq > slopeLate * 4, `Expected sharp S jump (${jumpNearEq}) >> late slope (${slopeLate})`);

    // 2. 反向强碱 (pH 12.0) + 强酸滴定：镜像下降 S 型曲线
    const baseEq = computeTitrationStep({ initialPH: 12.0, titrantType: 'acid', drops: 10, curveMode: 'strong' });
    const basePast = computeTitrationStep({ initialPH: 12.0, titrantType: 'acid', drops: 11, curveMode: 'strong' });
    assert.equal(baseEq.ph, 7.0);
    assert.ok(basePast.ph < 4.0);

    // 3. 纯净水稀释：向 7 靠拢但绝不越过 7
    const waterAcid = computeTitrationStep({ initialPH: 2.0, titrantType: 'water', drops: 20, curveMode: 'strong' });
    assert.ok(waterAcid.ph > 2.0 && waterAcid.ph < 7.0);
    const waterBase = computeTitrationStep({ initialPH: 12.0, titrantType: 'water', drops: 20, curveMode: 'strong' });
    assert.ok(waterBase.ph < 12.0 && waterBase.ph > 7.0);

    // 4. 多试剂反向回调（dropsAdded）
    const overshoot = computeTitrationStep({
      initialPH: 2.0,
      dropsAdded: { base: 14 },
      curveMode: 'strong',
    });
    const pulledBack = computeTitrationStep({
      initialPH: 2.0,
      dropsAdded: { base: 14, acid: 4 },
      curveMode: 'strong',
    });
    assert.ok(overshoot.ph > 10.5);
    assert.equal(pulledBack.ph, 7.0);

    // 5. Henderson-Hasselbalch 弱酸半等当点 pH ≈ pKa
    const halfEqAcetic = solveAcidBaseEquilibrium({
      strongBaseM: 0.005,
      weakAcids: [{ c: 0.01, pKa: 4.76 }],
    });
    assert.ok(Math.abs(halfEqAcetic - 4.76) < 0.05, `Expected half-equivalence pH ≈ 4.76, got ${halfEqAcetic}`);

    // 6. 批量曲线生成
    const curve = generateTitrationCurve({ initialPH: 2.0, titrantType: 'base', maxDrops: 15, step: 1, curveMode: 'strong' });
    assert.equal(curve.length, 16);
    assert.equal(curve[0].y, 2.0);
    assert.equal(curve[10].y, 7.0);
  });

  await t.test('computeIonCounts models [H+], [OH-], Kw equilibrium, and particle counts accurately', () => {
    const acidIons = computeIonCounts(2.0, 28);
    const neutralIons = computeIonCounts(7.0, 28);
    const baseIons = computeIonCounts(12.0, 28);

    // 粒子总数守恒
    for (const s of [acidIons, neutralIons, baseIons]) {
      assert.equal(s.hCount + s.ohCount + s.h2oCount, 28);
      assert.ok(Math.abs(s.hConc * s.ohConc - 1e-14) < 1e-24);
    }

    // 酸性 H+ 占主导；中性 H+ == OH- 且 H2O 最多；碱性 OH- 占主导
    assert.equal(acidIons.dominantIon, 'H+');
    assert.ok(acidIons.hCount > acidIons.ohCount * 5);
    assert.equal(neutralIons.dominantIon, 'balanced');
    assert.equal(neutralIons.hCount, neutralIons.ohCount);
    assert.ok(neutralIons.h2oCount > acidIons.h2oCount);
    assert.equal(baseIons.dominantIon, 'OH-');
    assert.ok(baseIons.ohCount > baseIons.hCount * 5);
  });

  await t.test('classifyDetailedPH and sampleProbeAtPH support 5-tier classification and 3-indicator predictions', () => {
    assert.equal(classifyDetailedPH(1.5).label, '强酸');
    assert.equal(classifyDetailedPH(4.5).label, '弱酸');
    assert.equal(classifyDetailedPH(7.0).label, '中性');
    assert.equal(classifyDetailedPH(9.0).label, '弱碱');
    assert.equal(classifyDetailedPH(12.5).label, '强碱');

    const probeAcid = sampleProbeAtPH(2.2, '柠檬汁');
    assert.equal(probeAcid.valueText, 'pH 2.20 · 强酸');
    assert.match(probeAcid.subText, /甘蓝:鲜红色/);
    assert.match(probeAcid.subText, /石蕊:红色/);
    assert.match(probeAcid.subText, /酚酞:无色/);

    const probeBase = sampleProbeAtPH(10.2, '肥皂水');
    assert.equal(probeBase.valueText, 'pH 10.20 · 弱碱');
    assert.match(probeBase.subText, /酚酞:深粉红色/);
  });

  await t.test('LIFE_SCENARIOS (antacid & acidRain) validate realistic therapeutic and soil remediation targets', () => {
    assert.ok(LIFE_SCENARIOS.antacid && LIFE_SCENARIOS.acidRain);
    assert.equal(SANDBOX_MODE.lifePresets.length, 2);

    // 1. 胃酸抗酸药片中和：从 pH 2.0 温和升入 pH 4.5–6.5
    const gastricInit = evaluateLifeScenario('antacid', 2.0, {});
    assert.equal(gastricInit.status, 'tooAcid');
    assert.equal(gastricInit.passed, false);

    let antacidReachedOptimal = false;
    for (let drops = 1; drops <= 12; drops++) {
      const step = computeTitrationStep({
        initialPH: 2.0,
        solutionId: 'gastricAcid',
        dropsAdded: { antacid: drops },
      });
      const check = evaluateLifeScenario('antacid', step.ph, { antacid: drops });
      if (check.status === 'optimal' && check.passed) {
        antacidReachedOptimal = true;
      }
    }
    assert.equal(antacidReachedOptimal, true, 'Antacid titration must smoothly reach comfortable pH 4.5–6.5');

    const gastricOver = evaluateLifeScenario('antacid', 8.0, { antacid: 20 });
    assert.equal(gastricOver.status, 'tooBase');
    assert.equal(gastricOver.passed, false);

    // 2. 酸雨土壤修复：从 pH 4.2 用草木灰/石灰水恢复至 pH 6.5–7.2
    const soilInit = evaluateLifeScenario('acidRain', 4.2, {});
    assert.equal(soilInit.status, 'tooAcid');
    assert.equal(soilInit.passed, false);

    let soilRestored = false;
    for (let drops = 1; drops <= 12; drops++) {
      const step = computeTitrationStep({
        initialPH: 4.2,
        solutionId: 'soilWater',
        dropsAdded: { woodAsh: drops },
      });
      const check = evaluateLifeScenario('acidRain', step.ph, { woodAsh: drops });
      if (check.status === 'optimal' && check.passed) {
        soilRestored = true;
      }
    }
    assert.equal(soilRestored, true, 'Wood ash / limewater must restore acid-rain soil into healthy pH 6.5–7.2');

    const soilOver = evaluateLifeScenario('acidRain', 8.5, { limewater: 12 });
    assert.equal(soilOver.status, 'tooBase');
    assert.equal(soilOver.passed, false);

    // 3. POE 猜想覆盖全部 12 关与生活实验，且包含指南卡
    for (const lv of LEVELS) {
      assert.ok(POE_PROMPTS[lv.id]?.prompt && POE_PROMPTS[lv.id].options.length >= 2, `Missing POE for level ${lv.id}`);
    }
    assert.ok(POE_PROMPTS['life-antacid'] && POE_PROMPTS['life-acidRain']);
    assert.ok(Array.isArray(ION_GUIDE_CARDS) && ION_GUIDE_CARDS.length >= 3);
  });
});
