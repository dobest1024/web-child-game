import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATERIALS,
  BARRIERS,
  isFerromagnetic,
  getMagnetPoles,
  computeBarrierTransmission,
  computeMagneticFieldAt,
  evaluatePoleInteraction,
  computeBarMagnetRegionStrength,
  computeElectromagnetStrength,
  computeCompassDeflectionDeg,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
  computeMagneticFieldMT,
  computeDipoleDecayCurve,
  computeFaradayInduction,
  computeIronFilingAlignment,
  computeDomainAlignment,
  computeDomainAngles,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Magnet Lab Electromagnetism Physics & Mission Engine', async (t) => {
  await t.test('MATERIALS accurately separates ferromagnetic and non-magnetic specimens', () => {
    const expectedFerro = ['ironNail', 'steelRuler', 'paperclip', 'nickelCoin'];
    const expectedNon = ['copperCoin', 'aluminumCan', 'woodBlock', 'plasticCup', 'glassBead'];

    for (const id of expectedFerro) {
      assert.ok(MATERIALS[id], `Missing ferromagnetic material ${id}`);
      assert.equal(MATERIALS[id].ferromagnetic, true);
      assert.equal(isFerromagnetic(id), true);
    }

    for (const id of expectedNon) {
      assert.ok(MATERIALS[id], `Missing non-magnetic material ${id}`);
      assert.equal(MATERIALS[id].ferromagnetic, false);
      assert.equal(isFerromagnetic(id), false);
    }

    assert.equal(isFerromagnetic('unknownMaterial'), false);
  });

  await t.test('computeMagneticFieldAt produces physically accurate 2D dipole directions, decay, and iron shielding', () => {
    // 水平磁铁居中于 (0, 0), angle = 0 => N 极在 (+50, 0)，S 极在 (-50, 0)
    const mag = { x: 0, y: 0, angle: 0, halfLength: 50, strength: 1 };
    const poles = getMagnetPoles(mag);
    assert.ok(Math.abs(poles.nx - 50) < 1e-6 && Math.abs(poles.ny) < 1e-6);
    assert.ok(Math.abs(poles.sx + 50) < 1e-6 && Math.abs(poles.sy) < 1e-6);

    // 1. N 极外侧右侧 (100, 0)：磁场方向背离 N 极向右 (+x)
    const rightOfN = computeMagneticFieldAt(100, 0, [mag]);
    assert.ok(rightOfN.bx > 0, `Expected bx > 0 right of N-pole, got ${rightOfN.bx}`);
    assert.ok(Math.abs(rightOfN.by) < 1e-6);

    // 2. S 极外侧左侧 (-100, 0)：磁场方向指向 S 极向右 (+x)
    const leftOfS = computeMagneticFieldAt(-100, 0, [mag]);
    assert.ok(leftOfS.bx > 0, `Expected bx > 0 entering S-pole, got ${leftOfS.bx}`);
    assert.ok(Math.abs(leftOfS.by) < 1e-6);

    // 3. 磁铁正上方 (0, -80)：外部磁感线由 N 极 (+50) 指向 S 极 (-50)，即向左 (-x)
    const aboveCenter = computeMagneticFieldAt(0, -80, [mag]);
    assert.ok(aboveCenter.bx < 0, `Expected bx < 0 above magnet (N -> S), got ${aboveCenter.bx}`);
    assert.ok(Math.abs(aboveCenter.by) < 1e-6);

    // 4. 翻转磁铁 180° 后，正上方磁场反向 (+x)
    const flipped = computeMagneticFieldAt(0, -80, [{ ...mag, angle: Math.PI }]);
    assert.ok(flipped.bx > 0, `Expected bx > 0 above flipped magnet, got ${flipped.bx}`);

    // 5. 距离越远磁场越弱
    const nearN = computeMagneticFieldAt(90, 0, [mag]);
    const farN = computeMagneticFieldAt(220, 0, [mag]);
    assert.ok(nearN.magnitude > farN.magnitude * 4, 'Dipole field should decay rapidly with distance');

    // 6. 中间插入厚铁板能显著屏蔽另一侧磁场，而玻璃几乎无屏蔽
    const probeUnshielded = computeMagneticFieldAt(140, 0, [mag]);
    const probeGlass = computeMagneticFieldAt(140, 0, [mag], {
      barriers: [{ type: 'glass', thicknessMm: 6, x1: 80, y1: -100, x2: 80, y2: 100 }],
    });
    const probeIron = computeMagneticFieldAt(140, 0, [mag], {
      barriers: [{ type: 'iron', thicknessMm: 6, x1: 80, y1: -100, x2: 80, y2: 100 }],
    });
    assert.ok(probeGlass.magnitude > probeUnshielded.magnitude * 0.85);
    assert.ok(probeIron.magnitude < probeUnshielded.magnitude * 0.12);

    // 7. 指南针地磁场叠加偏转
    const northOnly = computeMagneticFieldAt(0, 0, [], { ambientField: { bx: 0, by: -1 } });
    assert.equal(computeCompassDeflectionDeg(northOnly.angle), 0);
    const deflected = computeMagneticFieldAt(0, 0, [{ x: 110, y: 0, angle: Math.PI, halfLength: 45, strength: 1.4 }], {
      ambientField: { bx: 0, by: -0.95 },
    });
    assert.ok(computeCompassDeflectionDeg(deflected.angle) > 35);
  });

  await t.test('evaluatePoleInteraction and bar magnet region strength obey magnetism laws', () => {
    assert.equal(evaluatePoleInteraction('N', 'N'), 'repel');
    assert.equal(evaluatePoleInteraction('S', 'S'), 'repel');
    assert.equal(evaluatePoleInteraction('N', 'S'), 'attract');
    assert.equal(evaluatePoleInteraction('S', 'N'), 'attract');
    assert.equal(evaluatePoleInteraction('north', 'south'), 'attract');
    assert.equal(evaluatePoleInteraction('s', 'S'), 'repel');
    assert.equal(evaluatePoleInteraction('X', 'N'), null);

    const left = computeBarMagnetRegionStrength('left');
    const mid = computeBarMagnetRegionStrength('middle');
    const right = computeBarMagnetRegionStrength('right');
    assert.ok(left.clips > mid.clips * 5 + 3);
    assert.equal(left.clips, right.clips);
    assert.equal(mid.clips, 0);
  });

  await t.test('computeBarrierTransmission lets paper/glass/water pass and shields with thick iron', () => {
    assert.equal(computeBarrierTransmission('none', 5), 1);
    assert.ok(computeBarrierTransmission('paper', 3) > 0.9);
    assert.ok(computeBarrierTransmission('glass', 4) > 0.9);
    assert.ok(computeBarrierTransmission('water', 4) > 0.9);
    assert.ok(computeBarrierTransmission('aluminum', 5) > 0.85);

    const ironThicknesses = [1, 2, 4, 6, 10];
    let prev = 1;
    for (const mm of ironThicknesses) {
      const tr = computeBarrierTransmission('iron', mm);
      assert.ok(tr < prev, `Expected iron transmission at ${mm}mm (${tr}) < previous (${prev})`);
      prev = tr;
    }
    assert.ok(computeBarrierTransmission('iron', 6) <= 0.1, 'Thick iron plate should strongly shield');
    assert.equal(BARRIERS.iron.shieldsMagnet, true);
    assert.equal(BARRIERS.glass.shieldsMagnet, false);
  });

  await t.test('computeElectromagnetStrength obeys switch, iron core, turns*batteries linearity, and polarity flip', () => {
    // 1. 断开开关 -> 磁力完全为 0
    const off = computeElectromagnetStrength({
      coilTurns: 60,
      batteries: 3,
      hasIronCore: true,
      switchClosed: false,
      polarity: 1,
    });
    assert.equal(off.active, false);
    assert.equal(off.strengthScore, 0);
    assert.equal(off.liftedClips, 0);
    assert.equal(off.northSide, null);

    // 2. 插入铁芯 vs 空心线圈（铁芯明显更强）
    const hollow = computeElectromagnetStrength({
      coilTurns: 40,
      batteries: 2,
      hasIronCore: false,
      switchClosed: true,
      polarity: 1,
    });
    const cored = computeElectromagnetStrength({
      coilTurns: 40,
      batteries: 2,
      hasIronCore: true,
      switchClosed: true,
      polarity: 1,
    });
    assert.equal(hollow.active, true);
    assert.equal(cored.active, true);
    assert.ok(cored.strengthScore > hollow.strengthScore * 5, 'Iron core should dramatically boost strength');
    assert.ok(cored.liftedClips > hollow.liftedClips * 5);

    // 3. 线圈匝数单调递增且线性正比
    const turnsList = [10, 20, 30, 40, 60];
    for (let i = 1; i < turnsList.length; i++) {
      const p = computeElectromagnetStrength({ coilTurns: turnsList[i - 1], batteries: 2, hasIronCore: true, switchClosed: true });
      const c = computeElectromagnetStrength({ coilTurns: turnsList[i], batteries: 2, hasIronCore: true, switchClosed: true });
      assert.ok(c.strengthScore > p.strengthScore);
      assert.ok(c.liftedClips >= p.liftedClips);
    }
    const t20 = computeElectromagnetStrength({ coilTurns: 20, batteries: 1, hasIronCore: true, switchClosed: true });
    const t40 = computeElectromagnetStrength({ coilTurns: 40, batteries: 1, hasIronCore: true, switchClosed: true });
    assert.equal(t40.strengthScore, t20.strengthScore * 2);

    // 4. 电池节数单调递增且线性正比
    const b1 = computeElectromagnetStrength({ coilTurns: 30, batteries: 1, hasIronCore: true, switchClosed: true });
    const b2 = computeElectromagnetStrength({ coilTurns: 30, batteries: 2, hasIronCore: true, switchClosed: true });
    const b3 = computeElectromagnetStrength({ coilTurns: 30, batteries: 3, hasIronCore: true, switchClosed: true });
    assert.equal(b2.strengthScore, b1.strengthScore * 2);
    assert.equal(b3.strengthScore, b1.strengthScore * 3);
    assert.ok(b3.liftedClips > b2.liftedClips && b2.liftedClips > b1.liftedClips);

    // 5. 调换电池方向 polarity: 1 <-> -1 翻转磁极而不改变磁力大小
    const pos = computeElectromagnetStrength({ coilTurns: 40, batteries: 2, hasIronCore: true, switchClosed: true, polarity: 1 });
    const neg = computeElectromagnetStrength({ coilTurns: 40, batteries: 2, hasIronCore: true, switchClosed: true, polarity: -1 });
    assert.equal(pos.northSide, 'right');
    assert.equal(neg.northSide, 'left');
    assert.equal(pos.strengthScore, neg.strengthScore);
    assert.equal(pos.liftedClips, neg.liftedClips);
  });

  await t.test('all 12 levels across 3 chapters fail initialState, pass sampleSolution, and include sandbox mode', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.ok(SANDBOX_MODE && SANDBOX_MODE.id === 'sandbox' && Array.isArray(SANDBOX_MODE.presets));
    assert.ok(SANDBOX_MODE.presets.length >= 3);

    const ids = new Set();
    for (const level of LEVELS) {
      assert.ok(!ids.has(level.id), `Duplicate level id ${level.id}`);
      ids.add(level.id);
      assert.ok(level.initialState, `Level ${level.id} missing initialState`);
      assert.ok(level.sampleSolution, `Level ${level.id} missing sampleSolution`);
      assert.ok(typeof level.hint === 'string' && level.hint.length > 0, `Level ${level.id} missing hint`);
      assert.ok(level.scienceCard?.title && level.scienceCard?.body, `Level ${level.id} missing scienceCard`);

      // 确保题干不含参数剧透符号
      assert.doesNotMatch(level.question, /[≥≤]|polarity|coilTurns|thicknessMm/i, `Level ${level.id} question should avoid parameter spoilers`);

      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) must fail initialState`);

      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) must pass sampleSolution: ${passRes.feedback}`);
    }

    // 额外验证选择题关卡选错结论被拒绝
    for (const level of LEVELS.filter((lv) => Array.isArray(lv.choices))) {
      const wrong = level.choices.find((c) => c.id !== level.goal.requiredChoice);
      assert.ok(wrong);
      const res = evaluateMission({ ...level.sampleSolution, selectedChoice: wrong.id }, level);
      assert.equal(res.passed, false);
      assert.equal(res.reason, 'choiceWrong');
    }

    // 额外验证神秘磁铁猜反磁极被拒绝
    const mysteryLevel = LEVELS.find((lv) => lv.id === 6);
    const wrongMystery = evaluateMission({
      ...mysteryLevel.sampleSolution,
      guessLeftPole: 'N',
      guessRightPole: 'S',
    }, mysteryLevel);
    assert.equal(wrongMystery.passed, false);
    assert.equal(wrongMystery.reason, 'wrongGuess');
  });

  await t.test('calculateStars and sanitizeProgress enforce strict valid bounds', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);

    const clean = sanitizeProgress({
      1: 3,
      3: '2',
      12: 9,
      0: 3,
      13: 2,
      bad: 3,
      4: 'oops',
      5: 0,
      6: -1,
      7: 0.4,
      8: Number.NaN,
    }, 12);
    assert.deepEqual(clean, { 1: 3, 3: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2], 12), {});
  });

  await t.test('voice-map.js exports VOICE_MAP object and 12 kid-friendly VOICE_SCRIPTS entries', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);
    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(!keys.has(item.key), `Duplicate voice script key ${item.key}`);
      keys.add(item.key);
      assert.ok(typeof item.text === 'string' && item.text.length >= 8);
    }
  });

  await t.test('computeMagneticFieldMT & computeDipoleDecayCurve obey 1/r^3 decay and polarity zones', () => {
    const mag = { x: 0, y: 0, angle: 0, halfLength: 50, strength: 1 };

    // 无磁场源时返回 0 mT 和中性区
    const empty = computeMagneticFieldMT(100, 0, []);
    assert.equal(empty.bMT, 0);
    assert.equal(empty.polarityZone, 'neutral');

    // 近 N 极 (+90, 0) vs 近 S 极 (-90, 0) vs 中垂面中性区 (0, -80)
    const nearN = computeMagneticFieldMT(90, 0, [mag]);
    const nearS = computeMagneticFieldMT(-90, 0, [mag]);
    const midEq = computeMagneticFieldMT(0, -80, [mag]);

    assert.equal(nearN.polarityZone, 'N');
    assert.equal(nearN.polarityLabel, '近 N 极');
    assert.equal(nearS.polarityZone, 'S');
    assert.equal(nearS.polarityLabel, '近 S 极');
    assert.equal(midEq.polarityZone, 'neutral');
    assert.equal(midEq.polarityLabel, '中性区');
    assert.ok(nearN.bMT > 15 && Math.abs(nearN.bMT - nearS.bMT) < 0.05);

    // 远场 B(r) ∝ 1/r^3：距离加倍 (200px -> 400px) 时磁场衰减约 8 倍
    const far1 = computeMagneticFieldMT(200, 0, [mag]);
    const far2 = computeMagneticFieldMT(400, 0, [mag]);
    const ratio = far1.bMT / far2.bMT;
    assert.ok(ratio > 7.5 && ratio < 9.5, `Expected ~8x dipole 1/r^3 decay, got ${ratio}`);

    // 沿轴线衰减曲线严格单调递减
    const curve = computeDipoleDecayCurve([mag], { minCm: 3.5, maxCm: 12, stepCm: 1 });
    assert.ok(curve.length >= 8);
    for (let i = 1; i < curve.length; i += 1) {
      assert.ok(curve[i].x > curve[i - 1].x);
      assert.ok(curve[i].y < curve[i - 1].y, `Expected curve B(${curve[i].x}cm) < B(${curve[i - 1].x}cm)`);
    }
  });

  await t.test('computeFaradayInduction obeys Faraday law (velocity, turns, distance, polarity)', () => {
    // 静止磁铁 -> 感应电动势/电流/偏转/灯泡亮度严格为 0
    const still = computeFaradayInduction(0, 50, 0);
    assert.equal(still.emfMv, 0);
    assert.equal(still.currentMa, 0);
    assert.equal(still.galvanometerDeg, 0);
    assert.equal(still.bulbBrightness, 0);
    assert.equal(still.direction, 'zero');

    // 推入 (+vel) -> 正偏转；拔出 (-vel) -> 负偏转；对称幅值相同
    const pushIn = computeFaradayInduction(160, 50, 0);
    const pullOut = computeFaradayInduction(-160, 50, 0);
    assert.ok(pushIn.emfMv > 0 && pushIn.currentMa > 0 && pushIn.galvanometerDeg > 0);
    assert.ok(pullOut.emfMv < 0 && pullOut.currentMa < 0 && pullOut.galvanometerDeg < 0);
    assert.equal(pushIn.emfMv, -pullOut.emfMv);
    assert.equal(pushIn.bulbBrightness, pullOut.bulbBrightness);
    assert.ok(pushIn.bulbBrightness > 0.3);

    // 匝数比例关系 (20 / 50 / 100 匝)
    const t20 = computeFaradayInduction(120, 20, 10);
    const t50 = computeFaradayInduction(120, 50, 10);
    const t100 = computeFaradayInduction(120, 100, 10);
    assert.ok(t100.emfMv > t50.emfMv && t50.emfMv > t20.emfMv);
    assert.ok(Math.abs(t100.emfMv / t50.emfMv - 2) < 0.02);

    // 磁极翻转 (polarity = -1) 翻转电流方向但灯泡亮度不变
    const flipped = computeFaradayInduction(160, 50, 0, { polarity: -1 });
    assert.equal(flipped.emfMv, -pushIn.emfMv);
    assert.equal(flipped.bulbBrightness, pushIn.bulbBrightness);

    // 远离线圈耦合衰减
    const far = computeFaradayInduction(160, 50, 220);
    assert.ok(Math.abs(far.emfMv) < Math.abs(pushIn.emfMv) * 0.1);
  });

  await t.test('computeIronFilingAlignment & computeDomainAlignment model filings and Weiss domains', () => {
    const mag = { x: 0, y: 0, angle: 0, halfLength: 50, strength: 1 };

    // 正上方磁感线水平向左 (angle = PI)，铁屑轴角应接近 0 (水平切线)
    const topFiling = computeIronFilingAlignment(0, -80, [mag]);
    assert.equal(topFiling.aligned, true);
    assert.ok(topFiling.axisAngle < 0.05 || Math.abs(topFiling.axisAngle - Math.PI) < 0.05);
    assert.ok(topFiling.strength > 0 && topFiling.opacity > 0.34);

    // 无磁场源时不对齐
    const noFieldFiling = computeIronFilingAlignment(0, -80, []);
    assert.equal(noFieldFiling.aligned, false);

    // 永久磁铁无外场仍保持高磁畴整齐度
    const perm = computeDomainAlignment(0, 'magnet');
    assert.ok(perm.alignmentFactor >= 0.94 && perm.isMagnetized === true);

    // 软铁钉：无外场杂乱 (0)，强外场迅速对齐 (>0.85)
    const nailZero = computeDomainAlignment(0, 'ironNail');
    const nailMid = computeDomainAlignment(12, 'ironNail');
    const nailStrong = computeDomainAlignment(45, 'ironNail');
    assert.equal(nailZero.alignmentFactor, 0);
    assert.equal(nailZero.isMagnetized, false);
    assert.ok(nailMid.alignmentFactor > 0.45 && nailMid.isMagnetized === true);
    assert.ok(nailStrong.alignmentFactor > 0.9);

    // 非磁性铜币无磁畴
    const copper = computeDomainAlignment(80, 'copperCoin');
    assert.equal(copper.alignmentFactor, 0);
    assert.equal(copper.isMagnetized, false);

    // 磁畴角收敛验证
    const seeds = [-2.5, -1.1, 0.4, 1.9, 2.8];
    const unaligned = computeDomainAngles(seeds, 0, 0);
    assert.deepEqual(unaligned, seeds);
    const aligned = computeDomainAngles(seeds, 0, 1);
    for (const a of aligned) {
      assert.ok(Math.abs(a) < 1e-9);
    }
  });
});
