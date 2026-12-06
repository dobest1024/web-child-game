import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AMBIENT_TEMP_C,
  HOT_END_TEMP_C,
  THERMOS_START_TEMP_C,
  BALLOON_CLOUD_ALTITUDE_M,
  MATERIALS,
  MATERIAL_ORDER,
  SOLAR_COLOR_ORDER,
  tempToThermalRGB,
  simulateConductionRods,
  computeConvection,
  simulateThermosCooling,
  simulateSolarWarming,
  simulateSolarComparison,
  computeSeaBreezeState,
  sampleThermalTimeSeries,
  sampleThermalField2D,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS, THERMAL_GUIDE_CARDS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Heat Transfer & Thermos Lab Physics Engine', async (t) => {
  await t.test('MATERIALS defines accurate elementary thermal conductivities (W/m·K)', () => {
    assert.equal(MATERIALS.copper.k, 400);
    assert.equal(MATERIALS.aluminum.k, 237);
    assert.equal(MATERIALS.iron.k, 80);
    assert.equal(MATERIALS.glass.k, 1.1);
    assert.equal(MATERIALS.wood.k, 0.15);

    assert.equal(MATERIALS.copper.category, 'good');
    assert.equal(MATERIALS.aluminum.category, 'good');
    assert.equal(MATERIALS.iron.category, 'good');
    assert.equal(MATERIALS.glass.category, 'poor');
    assert.equal(MATERIALS.wood.category, 'poor');
  });

  await t.test('simulateConductionRods enforces strict drop-time order copper < aluminum < iron << glass < wood', () => {
    const sim = simulateConductionRods({
      materials: MATERIAL_ORDER,
      elapsedSec: 15,
      burnerOn: true,
    });

    assert.deepEqual(sim.fastestOrder, ['copper', 'aluminum', 'iron', 'glass', 'wood']);

    const cu = sim.byId.copper;
    const al = sim.byId.aluminum;
    const fe = sim.byId.iron;
    const gl = sim.byId.glass;
    const wd = sim.byId.wood;

    // 每个火柴站位均严格满足：紫铜 < 铝 < 铁 << 玻璃 < 木头
    for (let i = 0; i < cu.matches.length; i++) {
      assert.ok(cu.matches[i].dropTimeSec < al.matches[i].dropTimeSec, `match ${i}: copper < aluminum`);
      assert.ok(al.matches[i].dropTimeSec < fe.matches[i].dropTimeSec, `match ${i}: aluminum < iron`);
      assert.ok(fe.matches[i].dropTimeSec * 3 < gl.matches[i].dropTimeSec, `match ${i}: iron << glass`);
      assert.ok(gl.matches[i].dropTimeSec < wd.matches[i].dropTimeSec, `match ${i}: glass < wood`);
    }

    // 同一根棒上的火柴由近到远依次掉落
    assert.ok(cu.matches[0].dropTimeSec < cu.matches[1].dropTimeSec);
    assert.ok(cu.matches[1].dropTimeSec < cu.matches[2].dropTimeSec);

    // 加热端趋近 120℃，且沿导热棒温度单调递减
    assert.ok(cu.hotEndTempC > 115 && cu.hotEndTempC <= HOT_END_TEMP_C);
    for (let i = 0; i < cu.nodeTemps.length - 1; i++) {
      assert.ok(cu.nodeTemps[i] >= cu.nodeTemps[i + 1], 'rod temperature decreases from hot end to cool end');
    }

    // 握柄温度（炒锅防烫测试）严格满足：木头 < 玻璃 << 铁 < 铝 < 紫铜
    assert.ok(wd.gripTempC < gl.gripTempC);
    assert.ok(gl.gripTempC < fe.gripTempC);
    assert.ok(fe.gripTempC < al.gripTempC);
    assert.ok(al.gripTempC < cu.gripTempC);

    // 熄灭酒精灯时全棒保持室温 20℃ 且无火柴掉落
    const offSim = simulateConductionRods({ elapsedSec: 15, burnerOn: false });
    for (const rod of offSim.rods) {
      assert.equal(rod.droppedCount, 0);
      assert.equal(rod.tipTempC, AMBIENT_TEMP_C);
    }
  });

  await t.test('computeConvection contrasts bottom vs top beaker heating and models hot-air balloon lift (rho ∝ 1/T_K)', () => {
    const bottom = computeConvection({ heaterPos: 'bottom', elapsedSec: 25 });
    const top = computeConvection({ heaterPos: 'top', elapsedSec: 25 });
    const off = computeConvection({ heaterPos: 'off', elapsedSec: 25 });

    // 底部加热强对流循环：整体快速均匀升温，底层水温远高于顶部加热
    assert.equal(bottom.flowPattern, 'strong_loop');
    assert.equal(top.flowPattern, 'top_stratified');
    assert.equal(off.flowPattern, 'still');
    assert.equal(off.avgTempC, AMBIENT_TEMP_C);
    assert.equal(off.circulationStrength, 0);

    assert.ok(bottom.circulationStrength > 0.75);
    assert.ok(top.circulationStrength < 0.15);
    assert.ok(bottom.heatingEfficiency > top.heatingEfficiency * 2);
    assert.ok(bottom.bottomTempC > 65, `bottom heating should warm beaker bottom fast (${bottom.bottomTempC}℃)`);
    assert.ok(top.bottomTempC < 26, `top heating should barely warm beaker bottom (${top.bottomTempC}℃)`);
    assert.ok(top.topTempC > 65, `top heating still heats top surface (${top.topTempC}℃)`);
    assert.ok(top.tempSpreadC > 40 && bottom.tempSpreadC < 10);

    // 热气球热浮力：遵循 ρ ∝ 1 / T_kelvin
    const coldBalloon = computeConvection({ innerTempC: 20, ambientTempC: 20 });
    const warmBalloon = computeConvection({ innerTempC: 50, ambientTempC: 20 });
    const hotBalloon = computeConvection({ innerTempC: 110, ambientTempC: 20 });

    assert.equal(coldBalloon.densityRatio, 1);
    assert.equal(coldBalloon.buoyantLiftN, 0);
    assert.equal(coldBalloon.canLift, false);

    // 验证理想气体密度比 ρ_in / ρ_amb === T_amb(K) / T_in(K)
    const expectedRatio = (20 + 273.15) / (110 + 273.15);
    assert.ok(Math.abs(hotBalloon.densityRatio - expectedRatio) < 0.001);
    assert.ok(hotBalloon.innerDensityKgM3 < warmBalloon.innerDensityKgM3);
    assert.ok(warmBalloon.innerDensityKgM3 < coldBalloon.innerDensityKgM3);

    assert.equal(warmBalloon.canLift, false, '50℃ is not hot enough to lift payload yet');
    assert.equal(hotBalloon.canLift, true);
    assert.ok(hotBalloon.netLiftN > 0);
    assert.ok(hotBalloon.targetAltitudeM >= BALLOON_CLOUD_ALTITUDE_M);
    assert.equal(hotBalloon.aboveClouds, true);
  });

  await t.test('simulateThermosCooling obeys strict monotonicity for cup, wrap, lid, and reflective foil', () => {
    const bareMetal = simulateThermosCooling({ cupMaterial: 'metal', wrapMaterial: 'none', hasLid: false, hasFoil: false, durationMin: 10 });
    const bareGlass = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'none', hasLid: false, hasFoil: false, durationMin: 10 });
    const glassLid = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'none', hasLid: true, hasFoil: false, durationMin: 10 });
    const glassLidPaper = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'paper', hasLid: true, hasFoil: false, durationMin: 10 });
    const glassLidCotton = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'cotton', hasLid: true, hasFoil: false, durationMin: 10 });
    const glassLidFoam = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'foam', hasLid: true, hasFoil: false, durationMin: 10 });
    const glassLidFoamFoil = simulateThermosCooling({ cupMaterial: 'glass', wrapMaterial: 'foam', hasLid: true, hasFoil: true, durationMin: 10 });
    const vacuumSuper = simulateThermosCooling({ cupMaterial: 'vacuum', wrapMaterial: 'foam', hasLid: true, hasFoil: true, durationMin: 10 });

    // 起始温度 90℃，曲线单调下降
    assert.equal(bareMetal.curve[0].tempC, THERMOS_START_TEMP_C);
    assert.equal(bareMetal.curve.length, 11);
    for (let i = 0; i < bareMetal.curve.length - 1; i++) {
      assert.ok(bareMetal.curve[i].tempC > bareMetal.curve[i + 1].tempC);
    }

    // 单调保温递增链验证
    const chain = [
      bareMetal,
      bareGlass,
      glassLid,
      glassLidPaper,
      glassLidCotton,
      glassLidFoam,
      glassLidFoamFoil,
      vacuumSuper,
    ];
    for (let i = 0; i < chain.length - 1; i++) {
      assert.ok(
        chain[i].lossCoeff > chain[i + 1].lossCoeff,
        `lossCoeff should strictly decrease at step ${i}: ${chain[i].lossCoeff} vs ${chain[i + 1].lossCoeff}`,
      );
      assert.ok(
        chain[i].finalTempC < chain[i + 1].finalTempC,
        `finalTempC should strictly increase at step ${i}: ${chain[i].finalTempC} vs ${chain[i + 1].finalTempC}`,
      );
    }

    // 专项机制校验：盖子降对流、泡沫降传导、铝箔降辐射
    assert.ok(glassLid.convectionLoss < bareGlass.convectionLoss);
    assert.ok(glassLidFoam.conductionLoss < glassLid.conductionLoss);
    assert.ok(glassLidFoamFoil.radiationLoss < glassLidFoam.radiationLoss);

    // 极速散热杯 vs 超级保温杯幅度
    assert.ok(bareMetal.finalTempC < 46, `bare metal cools fast (${bareMetal.finalTempC}℃)`);
    assert.ok(vacuumSuper.finalTempC > 82, `super thermos stays hot (${vacuumSuper.finalTempC}℃)`);
  });

  await t.test('simulateSolarWarming proves black absorbs fastest and white/silver reflect most', () => {
    const offRes = simulateSolarWarming({ colorId: 'black', sunOn: false });
    assert.equal(offRes.deltaTempC, 0);
    assert.equal(offRes.finalTempC, AMBIENT_TEMP_C);

    const results = SOLAR_COLOR_ORDER.map((colorId) => simulateSolarWarming({ colorId, sunOn: true }));
    for (let i = 0; i < results.length - 1; i++) {
      assert.ok(
        results[i].deltaTempC > results[i + 1].deltaTempC,
        `Expected ${results[i].colorId} (${results[i].deltaTempC}℃) > ${results[i + 1].colorId} (${results[i + 1].deltaTempC}℃)`,
      );
      assert.ok(results[i].reflectivity < results[i + 1].reflectivity);
    }

    const comp = simulateSolarComparison({ colors: ['white', 'silver', 'black'], sunOn: true });
    assert.equal(comp.warmestId, 'black');
  });

  await t.test('tempToThermalRGB maps low temps to cool blue and high temps to hot red', () => {
    const cold = tempToThermalRGB(20, 20, 120);
    const hot = tempToThermalRGB(120, 20, 120);
    assert.ok(cold.b > cold.r, 'cold thermal pixel should be blue-dominant');
    assert.ok(hot.r > hot.b, 'hot thermal pixel should be red-dominant');
    assert.match(hot.css, /^rgb\(\d+, \d+, \d+\)$/);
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

      // 严禁题干参数剧透：不泄露目标温度阈值、导热系数值、滑块百分比或直接点破唯一答案材料
      assert.doesNotMatch(level.question, /\d+\s*[℃°]/, `Level ${level.id} question spoils temperature threshold`);
      assert.doesNotMatch(level.question, /\b(400|237|0\.15)\b/, `Level ${level.id} question spoils conductivity value`);
      assert.doesNotMatch(level.question, /滑块.*\d+|拉到\s*\d+|调到\s*\d+/, `Level ${level.id} question spoils slider value`);
      assert.doesNotMatch(level.question, /选(择|出)?(紫铜|木头|泡沫|黑杯)/, `Level ${level.id} question spoils winning material`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 带选择题的关卡：漏选或选干扰项都不可过关
      if (level.goal.requiredChoice) {
        const missingRes = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missingRes.passed, false, `Level ${level.id} must reject missing choice`);
        assert.equal(missingRes.reason, 'choiceMissing');

        const distractor = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(distractor, `Level ${level.id} must have distractor choices`);
        const wrongRes = evaluateMission({ ...level.sampleSolution, selectedChoice: distractor.id }, level);
        assert.equal(wrongRes.passed, false, `Level ${level.id} must reject distractor choice`);
        assert.equal(wrongRes.reason, 'choiceWrong');
      }
    }

    // 额外校验第 11 关超级保温杯缺少任一防线均不通过
    const lv11 = LEVELS[10];
    assert.equal(evaluateMission({ ...lv11.sampleSolution, hasLid: false }, lv11).passed, false);
    assert.equal(evaluateMission({ ...lv11.sampleSolution, hasFoil: false }, lv11).passed, false);
    assert.equal(evaluateMission({ ...lv11.sampleSolution, cupMaterial: 'metal', wrapMaterial: 'none' }, lv11).passed, false);

    // 额外校验第 12 关极速散热杯留着盖子或泡沫均不通过
    const lv12 = LEVELS[11];
    assert.equal(evaluateMission({ ...lv12.sampleSolution, hasLid: true }, lv12).passed, false);
    assert.equal(evaluateMission({ ...lv12.sampleSolution, wrapMaterial: 'foam' }, lv12).passed, false);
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

  await t.test('voice-map exports VOICE_MAP stub object and 12 kid-friendly VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'conduction', 'convection', 'balloon', 'solar', 'thermos', 'sandbox', 'hint', 'wrong', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });

  await t.test('computeSeaBreezeState models daytime sea breeze (14:00) vs nighttime land breeze (22:00) driven by specific heat', () => {
    const day = computeSeaBreezeState(14);
    const night = computeSeaBreezeState(22);
    const dawn = computeSeaBreezeState(6);
    const wrapped = computeSeaBreezeState(38); // 38 % 24 === 14

    assert.equal(day.regime, 'sea_breeze');
    assert.equal(day.surfaceWindDir, 1);
    assert.equal(day.circulationDir, 'ccw');
    assert.equal(day.landPressure, 'low');
    assert.equal(day.seaPressure, 'high');
    assert.ok(day.landTempC > day.seaTempC + 8, `14:00 land (${day.landTempC}℃) should be much warmer than sea (${day.seaTempC}℃)`);
    assert.ok(day.surfaceWindSpeedMs > 5);

    assert.equal(night.regime, 'land_breeze');
    assert.equal(night.surfaceWindDir, -1);
    assert.equal(night.circulationDir, 'cw');
    assert.equal(night.landPressure, 'high');
    assert.equal(night.seaPressure, 'low');
    assert.ok(night.landTempC < night.seaTempC - 2, `22:00 land (${night.landTempC}℃) should be cooler than sea (${night.seaTempC}℃)`);

    // 海水比热容显著大于干沙土，因此海水 24h 温差远小于陆地
    assert.ok(day.seaSpecificHeat > day.landSpecificHeat * 4);
    const landSwing = day.landTempC - night.landTempC;
    const seaSwing = Math.abs(day.seaTempC - night.seaTempC);
    assert.ok(landSwing > seaSwing * 5, `Land diurnal swing (${landSwing}℃) >> sea swing (${seaSwing}℃)`);

    assert.equal(dawn.timeLabel, '06:00');
    assert.equal(wrapped.landTempC, day.landTempC);
    assert.equal(wrapped.seaTempC, day.seaTempC);
  });

  await t.test('sampleThermalTimeSeries produces monotonic 3-channel rod & thermos curves for LiveChart', () => {
    const rods = sampleThermalTimeSeries({
      mode: 'rods',
      elapsedSec: 15,
      burnerOn: true,
      sampleCount: 20,
    });
    assert.equal(rods.channels.copper.length, 20);
    assert.equal(rods.channels.iron.length, 20);
    assert.equal(rods.channels.wood.length, 20);
    assert.ok(rods.latest.copper > rods.latest.iron);
    assert.ok(rods.latest.iron > rods.latest.wood);
    assert.ok(rods.channels.copper[19].y > rods.channels.copper[0].y);

    const thermos = sampleThermalTimeSeries({
      mode: 'thermos',
      cupMaterial: 'vacuum',
      wrapMaterial: 'foam',
      hasLid: true,
      hasFoil: true,
      durationMin: 10,
      sampleCount: 21,
    });
    assert.equal(thermos.channels.thermos.length, 21);
    assert.equal(thermos.channels.openCup.length, 21);
    assert.ok(
      thermos.latest.thermos > thermos.latest.openCup + 25,
      `Super thermos (${thermos.latest.thermos}℃) should vastly outperform open cup (${thermos.latest.openCup}℃)`,
    );

    const sbSeries = sampleThermalTimeSeries({ mode: 'seabreeze', seaHour: 14, sampleCount: 25 });
    assert.equal(sbSeries.channels.land.length, 25);
    assert.equal(sbSeries.channels.sea.length, 25);
  });

  await t.test('sampleThermalField2D returns accurate pinpoint T(℃), k(W/m·K), and flux across scenes', () => {
    // 1. 铜棒近热端 vs 远端温度严格递减，且同 x 位置 铜 > 铁 > 木
    const cuNear = sampleThermalField2D(0.24, 0.20, { sandboxScene: 'conduction', conductionMode: 'race', burnerOn: true, elapsedSec: 12 });
    const cuFar = sampleThermalField2D(0.68, 0.20, { sandboxScene: 'conduction', conductionMode: 'race', burnerOn: true, elapsedSec: 12 });
    const feMid = sampleThermalField2D(0.45, 0.50, { sandboxScene: 'conduction', conductionMode: 'race', burnerOn: true, elapsedSec: 12 });
    const wdMid = sampleThermalField2D(0.45, 0.81, { sandboxScene: 'conduction', conductionMode: 'race', burnerOn: true, elapsedSec: 12 });

    assert.equal(cuNear.k, 400);
    assert.equal(feMid.k, 80);
    assert.equal(wdMid.k, 0.15);
    assert.ok(cuNear.tempC > cuFar.tempC, `copper near (${cuNear.tempC}℃) > far (${cuFar.tempC}℃)`);
    assert.ok(cuNear.tempC > feMid.tempC && feMid.tempC > wdMid.tempC);
    assert.ok(cuNear.xCm >= 0 && cuNear.xCm <= 20);

    // 2. 保温杯内部热水远热于泡沫隔热外层
    const thInner = sampleThermalField2D(148 / 640, 215 / 380, {
      sandboxScene: 'thermos',
      cupMaterial: 'vacuum',
      wrapMaterial: 'foam',
      hasLid: true,
      hasFoil: true,
    });
    const thFoam = sampleThermalField2D(214 / 640, 215 / 380, {
      sandboxScene: 'thermos',
      cupMaterial: 'vacuum',
      wrapMaterial: 'foam',
      hasLid: true,
      hasFoil: true,
    });
    assert.ok(thInner.tempC > 80);
    assert.ok(thFoam.tempC < 32);
    assert.ok(thInner.tempC > thFoam.tempC + 50);

    // 3. 海陆风白天沙滩远热于海水，夜晚反之
    const sbLandDay = sampleThermalField2D(0.75, 0.78, { sandboxScene: 'seabreeze', seaHour: 14 });
    const sbSeaDay = sampleThermalField2D(0.25, 0.78, { sandboxScene: 'seabreeze', seaHour: 14 });
    const sbLandNight = sampleThermalField2D(0.75, 0.78, { sandboxScene: 'seabreeze', seaHour: 22 });
    const sbSeaNight = sampleThermalField2D(0.25, 0.78, { sandboxScene: 'seabreeze', seaHour: 22 });
    assert.ok(sbLandDay.tempC > sbSeaDay.tempC + 8);
    assert.ok(sbLandNight.tempC < sbSeaNight.tempC - 2);
  });

  await t.test('POE_PROMPTS covers all 12 levels and sea-breeze sandbox, and guide cards exist', () => {
    for (let id = 1; id <= 12; id++) {
      const p = POE_PROMPTS[`level_${id}`];
      assert.ok(p && p.prompt && Array.isArray(p.options) && p.options.length >= 2 && p.correctId, `POE prompt missing for level_${id}`);
    }
    assert.ok(POE_PROMPTS.sandbox_seabreeze && POE_PROMPTS.sandbox_seabreeze.correctId === 'sea_to_land');
    assert.ok(Array.isArray(THERMAL_GUIDE_CARDS) && THERMAL_GUIDE_CARDS.length >= 3);
  });
});
