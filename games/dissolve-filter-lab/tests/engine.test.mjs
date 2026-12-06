import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBSTANCES,
  SEPARATION_TOOLS,
  PURIFIER_MATERIALS,
  IDEAL_PURIFIER_ORDER,
  CHROMATOGRAPHY_INKS,
  computeDissolveRate,
  computeSolubilityGramsPer100mL,
  computeSolubilityCurvePoints,
  computeCoolingCrystals,
  computeWaterQualityMetrics,
  computeChromatographyBands,
  createMixtureState,
  applySeparationStep,
  evaluatePurifierLayers,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Dissolve, Separation & Water Purifier Lab Engine', async (t) => {
  await t.test('SUBSTANCES defines soluble vs insoluble appearances and realistic solubilities', () => {
    // 4 soluble substances
    assert.equal(SUBSTANCES.salt.soluble, true);
    assert.equal(SUBSTANCES.sugar.soluble, true);
    assert.equal(SUBSTANCES.kmno4.soluble, true);
    assert.equal(SUBSTANCES.bakingSoda.soluble, true);

    // 3 insoluble substances with distinct appearances
    assert.equal(SUBSTANCES.sand.soluble, false);
    assert.equal(SUBSTANCES.flour.soluble, false);
    assert.equal(SUBSTANCES.oil.soluble, false);

    assert.equal(computeDissolveRate({ substanceId: 'kmno4', tempC: 25, addedGrams: 2 }).appearance, 'violet_ribbons');

    const sand = computeDissolveRate({ substanceId: 'sand', tempC: 25, addedGrams: 10 });
    assert.equal(sand.soluble, false);
    assert.equal(sand.ratePerSec, 0);
    assert.equal(sand.dissolveSeconds, Infinity);
    assert.equal(sand.appearance, 'sink_sediment');
    assert.equal(sand.remainingUndissolvedG, 10);

    const flour = computeDissolveRate({ substanceId: 'flour', tempC: 25, addedGrams: 10 });
    assert.equal(flour.soluble, false);
    assert.equal(flour.appearance, 'cloudy_suspension');

    const oil = computeDissolveRate({ substanceId: 'oil', tempC: 25, addedGrams: 10 });
    assert.equal(oil.soluble, false);
    assert.equal(oil.appearance, 'float_layer');

    // 常温下食盐 (~36g/100mL) 溶解能力远大于小苏打 (~10g/100mL)，方糖受温度影响剧烈
    assert.ok(SUBSTANCES.salt.maxGrams(20) >= 35 && SUBSTANCES.salt.maxGrams(20) <= 37);
    assert.ok(SUBSTANCES.bakingSoda.maxGrams(20) >= 9 && SUBSTANCES.bakingSoda.maxGrams(20) <= 11);
    assert.ok(SUBSTANCES.salt.maxGrams(20) > SUBSTANCES.bakingSoda.maxGrams(20) * 3);
    assert.ok(SUBSTANCES.sugar.maxGrams(80) > SUBSTANCES.sugar.maxGrams(20) + 100);
  });

  await t.test('computeDissolveRate strictly increases speed with higher tempC, stirring, and crushed', () => {
    for (const subId of ['salt', 'sugar', 'kmno4', 'bakingSoda']) {
      const cold = computeDissolveRate({ substanceId: subId, tempC: 15, stirring: false, crushed: false });
      const warm = computeDissolveRate({ substanceId: subId, tempC: 45, stirring: false, crushed: false });
      const hot = computeDissolveRate({ substanceId: subId, tempC: 80, stirring: false, crushed: false });

      assert.ok(warm.ratePerSec > cold.ratePerSec, `${subId}: warm rate should beat cold`);
      assert.ok(hot.ratePerSec > warm.ratePerSec, `${subId}: hot rate should beat warm`);
      assert.ok(warm.dissolveSeconds < cold.dissolveSeconds, `${subId}: warm time should be shorter than cold`);
      assert.ok(hot.dissolveSeconds < warm.dissolveSeconds, `${subId}: hot time should be shorter than warm`);

      const stirred = computeDissolveRate({ substanceId: subId, tempC: 25, stirring: true, crushed: false });
      const still = computeDissolveRate({ substanceId: subId, tempC: 25, stirring: false, crushed: false });
      assert.ok(stirred.ratePerSec > still.ratePerSec, `${subId}: stirring should increase rate`);
      assert.ok(stirred.dissolveSeconds < still.dissolveSeconds, `${subId}: stirring should reduce time`);

      const crushed = computeDissolveRate({ substanceId: subId, tempC: 25, stirring: false, crushed: true });
      assert.ok(crushed.ratePerSec > still.ratePerSec, `${subId}: crushing should increase rate`);
      assert.ok(crushed.dissolveSeconds < still.dissolveSeconds, `${subId}: crushing should reduce time`);

      const turbo = computeDissolveRate({ substanceId: subId, tempC: 80, stirring: true, crushed: true });
      assert.ok(turbo.ratePerSec > hot.ratePerSec);
      assert.ok(turbo.dissolveSeconds < hot.dissolveSeconds);
    }
  });

  await t.test('computeDissolveRate enforces saturation crystal limits for salt and baking soda', () => {
    // 小苏打 20°C 上限 10g：放 5g 未饱和，放 10g 达饱和，放 15g 剩余 5g 晶体沉底
    const soda5 = computeDissolveRate({ substanceId: 'bakingSoda', tempC: 20, addedGrams: 5 });
    assert.equal(soda5.saturated, false);
    assert.equal(soda5.remainingUndissolvedG, 0);

    const soda15 = computeDissolveRate({ substanceId: 'bakingSoda', tempC: 20, addedGrams: 15 });
    assert.equal(soda15.saturated, true);
    assert.equal(soda15.hasBottomCrystals, true);
    assert.equal(soda15.remainingUndissolvedG, 5);
    assert.equal(soda15.appearance, 'saturated_crystals');

    // 同等 15g 投入 20°C 清水，食盐完全溶解未饱和
    const salt15 = computeDissolveRate({ substanceId: 'salt', tempC: 20, addedGrams: 15 });
    assert.equal(salt15.saturated, false);
    assert.equal(salt15.remainingUndissolvedG, 0);

    // 投入 40g 食盐超过 36g 上限，析出 4g 晶体在杯底
    const salt40 = computeDissolveRate({ substanceId: 'salt', tempC: 20, addedGrams: 40 });
    assert.equal(salt40.saturated, true);
    assert.equal(salt40.hasBottomCrystals, true);
    assert.equal(salt40.remainingUndissolvedG, 4);
    assert.equal(salt40.appearance, 'saturated_crystals');
  });

  await t.test('applySeparationStep enforces valid chemistry sequence and rejects invalid steps', () => {
    assert.equal(Object.keys(SEPARATION_TOOLS).length, 4);

    // 1. 铁屑 + 细沙 + 食盐 三合一干混合物
    const start = createMixtureState({ iron: true, sand: true, salt: true, water: false });

    // 不能直接干过滤
    const dryFilter = applySeparationStep(start, 'filter');
    assert.equal(dryFilter.ok, false);
    assert.equal(dryFilter.reason, 'cannotFilterDry');

    // 有铁屑时不能直接加水（湿铁屑会黏沙生锈）
    const wetIron = applySeparationStep(start, 'addWater');
    assert.equal(wetIron.ok, false);
    assert.equal(wetIron.reason, 'ironBeforeWater');

    // 不能干蒸
    const dryEvap = applySeparationStep(start, 'evaporate');
    assert.equal(dryEvap.ok, false);
    assert.equal(dryEvap.reason, 'noWaterToEvaporate');

    // 湿润的含铁混合物也不能用磁铁干净吸出
    const wetMix = { iron: true, sand: true, salt: true, water: true };
    const magnetWet = applySeparationStep(wetMix, 'magnet');
    assert.equal(magnetWet.ok, false);
    assert.equal(magnetWet.reason, 'wetMagnet');

    // 正确四步法：magnet -> addWater -> filter -> evaporate
    const s1 = applySeparationStep(start, 'magnet');
    assert.equal(s1.ok, true);
    assert.equal(s1.state.iron, false);
    assert.equal(s1.state.recovered.iron, true);

    // 吸完铁屑后仍不能直接过滤干沙盐
    assert.equal(applySeparationStep(s1.state, 'filter').ok, false);

    const s2 = applySeparationStep(s1.state, 'addWater');
    assert.equal(s2.ok, true);
    assert.equal(s2.state.water, true);
    assert.equal(s2.state.saltDissolved, true);

    // 含细沙时不能直接蒸发，否则沙盐重混
    const earlyEvap = applySeparationStep(s2.state, 'evaporate');
    assert.equal(earlyEvap.ok, false);
    assert.equal(earlyEvap.reason, 'impuritiesBeforeEvaporate');

    const s3 = applySeparationStep(s2.state, 'filter');
    assert.equal(s3.ok, true);
    assert.equal(s3.state.sand, false);
    assert.equal(s3.state.recovered.sand, true);
    assert.equal(s3.state.salt, true);
    assert.equal(s3.state.water, true);

    // 澄清盐水不能再靠过滤分出食盐
    const filterSaltwater = applySeparationStep(s3.state, 'filter');
    assert.equal(filterSaltwater.ok, false);
    assert.equal(filterSaltwater.reason, 'noInsolubleToFilter');

    const s4 = applySeparationStep(s3.state, 'evaporate');
    assert.equal(s4.ok, true);
    assert.equal(s4.state.water, false);
    assert.equal(s4.state.salt, false);
    assert.equal(s4.state.recovered.iron, true);
    assert.equal(s4.state.recovered.sand, true);
    assert.equal(s4.state.recovered.salt, true);
    assert.deepEqual(s4.state.steps, ['magnet', 'addWater', 'filter', 'evaporate']);
  });

  await t.test('evaluatePurifierLayers scores coarse-to-fine + charcoal at 100% and penalizes inverted/leaking stacks', () => {
    assert.equal(Object.keys(PURIFIER_MATERIALS).length, 5);

    // 空瓶
    const empty = evaluatePurifierLayers([]);
    assert.equal(empty.clarityPct, 0);
    assert.equal(empty.odorRemoved, false);

    // 经典五层从粗到细 + 活性炭 + 脱脂棉兜底 -> 100% 清澈且除色除味
    const ideal = evaluatePurifierLayers(IDEAL_PURIFIER_ORDER);
    assert.equal(ideal.clarityPct, 100);
    assert.equal(ideal.mudRemovedPct, 100);
    assert.equal(ideal.odorRemoved, true);
    assert.equal(ideal.colorRemoved, true);
    assert.equal(ideal.coarseToFine, true);
    assert.equal(ideal.clogged, false);
    assert.equal(ideal.charcoalLeak, false);

    // 四层纯物理滤材（无活性炭）：拦住 100% 泥沙但无法去除异味色素
    const fourPhys = evaluatePurifierLayers(['pebbles', 'coarseSand', 'fineSand', 'cotton']);
    assert.equal(fourPhys.coarseToFine, true);
    assert.equal(fourPhys.mudRemovedPct, 100);
    assert.equal(fourPhys.odorRemoved, false);
    assert.ok(fourPhys.clarityPct < 100 && fourPhys.clarityPct >= 70);

    // 完全倒置（细在上、粗在下）：堵塞、清澈度骤降且无法良好除味
    const inverted = evaluatePurifierLayers(['cotton', 'charcoal', 'fineSand', 'coarseSand', 'pebbles']);
    assert.equal(inverted.clogged, true);
    assert.equal(inverted.coarseToFine, false);
    assert.equal(inverted.odorRemoved, false);
    assert.ok(inverted.clarityPct < 55, `Expected inverted clarity < 55, got ${inverted.clarityPct}`);

    // 活性炭放最底端（下方无脱脂棉）会漏炭粉
    const leak = evaluatePurifierLayers(['pebbles', 'coarseSand', 'fineSand', 'cotton', 'charcoal']);
    assert.equal(leak.charcoalLeak, true);
    assert.ok(leak.clarityPct < ideal.clarityPct);
  });

  await t.test('all 12 levels across 3 chapters have zero spoilers, fail initialState, and pass sampleSolution', () => {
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

      // 零参数剧透审计：题干中不泄露具体水温、具体勺数/克数、具体百分比阈值或直白操作顺序剧透
      assert.doesNotMatch(level.question, /\d+\s*°C|\d+\s*度/, `Level ${level.id} question spoils temperature`);
      assert.doesNotMatch(level.question, /\d+\s*勺|\d+\s*g|\d+\s*克/, `Level ${level.id} question spoils dose`);
      assert.doesNotMatch(level.question, /\d+\s*%/, `Level ${level.id} question spoils percentage`);
      assert.doesNotMatch(level.question, /先.*再.*再/, `Level ${level.id} question spoils exact step sequence`);
      assert.doesNotMatch(level.question, /活性炭/, `Level ${level.id} question spoils charcoal answer`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) must fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 带选择题的关卡必须拒绝未选与错选
      if (level.goal.requiredChoice) {
        const missing = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missing.passed, false);
        assert.equal(missing.reason, 'choiceMissing');

        const wrongChoice = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(wrongChoice, `Level ${level.id} missing distractor choice`);
        const wrong = evaluateMission({ ...level.sampleSolution, selectedChoice: wrongChoice.id }, level);
        assert.equal(wrong.passed, false);
        assert.equal(wrong.reason, 'choiceWrong');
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
      12: 9,
      0: 3,
      13: 2,
      bad: 3,
      4: 'oops',
      5: 0,
      6: -1,
      7: 0.3,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('voice-map.js exports VOICE_MAP stub and 12 kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const req of ['chapter_1', 'chapter_2', 'chapter_3', 'dissolve', 'saturated', 'separate_ok', 'purify_clear', 'sandbox', 'hint', 'win']) {
      assert.ok(keys.has(req), `VOICE_SCRIPTS missing required key: ${req}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 12);
    }
  });

  await t.test('computeSolubilityGramsPer100mL contrasts flat NaCl vs steep sugar and dramatic KNO3', () => {
    const salt20 = computeSolubilityGramsPer100mL('salt', 20);
    const salt80 = computeSolubilityGramsPer100mL('salt', 80);
    const sugar20 = computeSolubilityGramsPer100mL('sugar', 20);
    const sugar80 = computeSolubilityGramsPer100mL('sugar', 80);
    const kno3_20 = computeSolubilityGramsPer100mL('kno3', 20);
    const kno3_80 = computeSolubilityGramsPer100mL('kno3', 80);

    // 食盐曲线平缓（升温 60°C 增幅不到 5 g）
    assert.ok(salt80 > salt20);
    assert.ok(salt80 - salt20 < 5, `Salt curve should be flat, got delta=${salt80 - salt20}`);

    // 蔗糖溶解度高且随温度陡升
    assert.ok(sugar80 - sugar20 > 150, `Sugar curve should be steep, got delta=${sugar80 - sugar20}`);

    // 硝酸钾随温度剧烈陡增（80°C 超过 20°C 的 5 倍）
    assert.ok(kno3_20 >= 28 && kno3_20 <= 35);
    assert.ok(kno3_80 >= 160 && kno3_80 <= 180);
    assert.ok(kno3_80 > kno3_20 * 5, 'KNO3 solubility at 80C should exceed 5x solubility at 20C');

    // 支持别名与不溶物
    assert.equal(computeSolubilityGramsPer100mL('NaCl', 20), salt20);
    assert.equal(computeSolubilityGramsPer100mL('KNO3', 80), kno3_80);
    assert.equal(computeSolubilityGramsPer100mL('sand', 80), 0);

    // 曲线采样单调递增覆盖 0–100°C
    const pts = computeSolubilityCurvePoints('kno3', 10);
    assert.equal(pts[0].x, 0);
    assert.equal(pts[pts.length - 1].x, 100);
    for (let i = 1; i < pts.length; i++) {
      assert.ok(pts[i].y > pts[i - 1].y);
    }
  });

  await t.test('computeCoolingCrystals precipitates large KNO3 crystals vs minimal NaCl crystals', () => {
    const kno3Cool = computeCoolingCrystals({
      soluteId: 'kno3',
      startTempC: 80,
      endTempC: 20,
      dissolvedGrams: 100,
      waterMl: 100,
    });
    assert.equal(kno3Cool.supersaturated, true);
    assert.ok(kno3Cool.precipitatedGrams > 60, `Expected >60g KNO3 crystals, got ${kno3Cool.precipitatedGrams}`);
    assert.equal(
      Number((kno3Cool.remainingDissolvedG + kno3Cool.precipitatedGrams).toFixed(2)),
      kno3Cool.initialDissolvedG,
    );

    // 同样从 80°C 饱和降温至 20°C，食盐仅析出极少量晶体（因此海水晒盐采用蒸发结晶）
    const saltCool = computeCoolingCrystals('salt', 80, 20);
    assert.equal(saltCool.supersaturated, true);
    assert.ok(saltCool.precipitatedGrams > 0 && saltCool.precipitatedGrams < 4);

    // 升温不析晶
    const warmUp = computeCoolingCrystals({ soluteId: 'kno3', startTempC: 20, endTempC: 80, dissolvedGrams: 25 });
    assert.equal(warmUp.supersaturated, false);
    assert.equal(warmUp.precipitatedGrams, 0);
  });

  await t.test('computeWaterQualityMetrics distinguishes clear saltwater TDS, cloudy flour NTU, and purifier stages', () => {
    const pure = computeWaterQualityMetrics({ mode: 'dissolve', substanceId: 'salt', addedGrams: 0, dissolvedG: 0 });
    assert.equal(pure.rating, '清澈可测');
    assert.ok(pure.turbidityNtu < 2);
    assert.ok(pure.tdsPpm < 30);

    // 澄清食盐水：浊度极低但 TDS 极高
    const salty = computeWaterQualityMetrics({ mode: 'dissolve', substanceId: 'salt', addedGrams: 10, dissolvedG: 10 });
    assert.equal(salty.rating, '清澈可测');
    assert.ok(salty.turbidityNtu < 3);
    assert.ok(salty.tdsPpm > 50000);
    assert.ok(salty.concentrationPct > 8);

    // 面粉悬浊液：TDS 很低但浊度极高
    const flour = computeWaterQualityMetrics({ mode: 'dissolve', substanceId: 'flour', addedGrams: 10, dissolvedG: 0 });
    assert.equal(flour.rating, '浑浊');
    assert.ok(flour.turbidityNtu > 100);
    assert.ok(flour.tdsPpm < 50);

    // 多层净水瓶逐级采样：顶层污水 → 粗砂 → 细砂 → 出水口，浊度逐级骤降
    const topRaw = computeWaterQualityMetrics({
      mode: 'purifier',
      zone: 'rawTop',
      purifierLayers: IDEAL_PURIFIER_ORDER,
      purifierWaterType: 'coloredMud',
    });
    const afterPebbles = computeWaterQualityMetrics({
      mode: 'purifier',
      zone: 'layer',
      stageIndex: 0,
      purifierLayers: IDEAL_PURIFIER_ORDER,
      purifierWaterType: 'coloredMud',
    });
    const afterFine = computeWaterQualityMetrics({
      mode: 'purifier',
      zone: 'layer',
      stageIndex: 2,
      purifierLayers: IDEAL_PURIFIER_ORDER,
      purifierWaterType: 'coloredMud',
    });
    const outlet = computeWaterQualityMetrics({
      mode: 'purifier',
      zone: 'outlet',
      purifierLayers: IDEAL_PURIFIER_ORDER,
      purifierWaterType: 'coloredMud',
    });

    assert.equal(topRaw.rating, '浑浊');
    assert.ok(afterPebbles.turbidityNtu < topRaw.turbidityNtu);
    assert.ok(afterFine.turbidityNtu < afterPebbles.turbidityNtu);
    assert.ok(outlet.turbidityNtu < afterFine.turbidityNtu);
    assert.equal(outlet.rating, '清澈可测');
    assert.ok(outlet.tdsPpm < topRaw.tdsPpm);
  });

  await t.test('computeChromatographyBands separates ink pigments with accurate Rf values', () => {
    assert.equal(Object.keys(CHROMATOGRAPHY_INKS).length, 3);
    for (const inkId of ['blackMarker', 'spinach', 'purpleFood']) {
      const start = computeChromatographyBands(inkId, 0);
      assert.equal(start.solventFrontMm, 0);
      assert.equal(start.separated, false);

      const mid = computeChromatographyBands(inkId, 0.5);
      const end = computeChromatographyBands(inkId, 1.0);
      assert.equal(end.separated, true);
      assert.equal(end.solventFrontMm, 100);
      assert.ok(end.bands.length >= 3);

      // 色带按 Rf 从高到低排列，且严格在 0 < Rf < 1 区间内，随 progress 单调上升
      for (let i = 0; i < end.bands.length; i++) {
        const bMid = mid.bands[i];
        const bEnd = end.bands[i];
        assert.ok(bEnd.rf > 0 && bEnd.rf < 1);
        assert.ok(bEnd.distanceMm > bMid.distanceMm);
        assert.equal(bEnd.measuredRf, bEnd.rf);
        if (i > 0) {
          assert.ok(end.bands[i - 1].rf > bEnd.rf, `${inkId}: bands should be ordered top-to-bottom by Rf`);
        }
      }
    }
  });
});
