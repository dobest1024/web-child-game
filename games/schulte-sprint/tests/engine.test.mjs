import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODES,
  RAINBOW_TINTS,
  buildSequence,
  createBoard,
  createSession,
  startSession,
  getNextTarget,
  tapCell,
  evaluateSpeedTier,
  buildReport,
  sanitizeProgress,
  mergeProgressRecord,
  formatSeconds,
} from '../engine.js';
import { CHAPTERS, LEVELS, getLevelById, getLevelsByChapter } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('Schulte Sprint Engine', async (t) => {
  await t.test('buildSequence supports asc, desc, alpha, and dualColor modes cleanly', () => {
    // 1. asc 3x3
    const asc3 = buildSequence({ size: 3, mode: MODES.ASC });
    assert.deepEqual(
      asc3.map((x) => x.key),
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    );

    // 2. desc 4x4
    const desc4 = buildSequence({ size: 4, mode: MODES.DESC });
    assert.equal(desc4.length, 16);
    assert.equal(desc4[0].key, '16');
    assert.equal(desc4[15].key, '1');

    // 3. alpha 4x4 (A..P) and 5x5 (A..Y)
    const alpha4 = buildSequence({ size: 4, mode: MODES.ALPHA });
    assert.equal(alpha4.length, 16);
    assert.equal(alpha4[0].key, 'A');
    assert.equal(alpha4[15].key, 'P');

    const alpha5 = buildSequence({ size: 5, mode: MODES.ALPHA });
    assert.equal(alpha5.length, 25);
    assert.equal(alpha5[0].key, 'A');
    assert.equal(alpha5[24].key, 'Y');

    // 4. dualColor 3x3 (红1, 蓝1, 红2, 蓝2, ..., 红5) & 4x4 (红1..蓝8)
    const dual3 = buildSequence({ size: 3, mode: MODES.DUAL_COLOR });
    assert.deepEqual(
      dual3.map((x) => x.fullLabel),
      ['红1', '蓝1', '红2', '蓝2', '红3', '蓝3', '红4', '蓝4', '红5'],
    );
    assert.deepEqual(
      dual3.map((x) => x.color),
      ['red', 'blue', 'red', 'blue', 'red', 'blue', 'red', 'blue', 'red'],
    );

    const dual4 = buildSequence({ size: 4, mode: MODES.DUAL_COLOR });
    assert.equal(dual4.length, 16);
    assert.equal(dual4[0].key, 'red-1');
    assert.equal(dual4[1].key, 'blue-1');
    assert.equal(dual4[14].key, 'red-8');
    assert.equal(dual4[15].key, 'blue-8');

    // 异常参数校验
    assert.throws(() => buildSequence({ size: 6, mode: MODES.ASC }));
    assert.throws(() => buildSequence({ size: 3, mode: 'unknown' }));
  });

  await t.test('createBoard performs deterministic Fisher-Yates bijection with every token appearing once', () => {
    const level = { size: 5, mode: MODES.DUAL_COLOR, distraction: 'rainbow' };
    const boardA = createBoard(level, createSeededRng(12345));
    const boardB = createBoard(level, createSeededRng(12345));
    const boardC = createBoard(level, createSeededRng(99999));

    assert.equal(boardA.size, 5);
    assert.equal(boardA.total, 25);
    assert.equal(boardA.cells.length, 25);
    assert.deepEqual(boardA.cells, boardB.cells, 'same seed must produce identical board');
    assert.notDeepEqual(
      boardA.cells.map((c) => c.key),
      boardC.cells.map((c) => c.key),
      'different seeds should shuffle differently',
    );

    // 双射检查：每个序列元素在盘面上恰好出现一次
    const seqKeys = new Set(boardA.sequence.map((s) => s.key));
    const cellKeys = new Set(boardA.cells.map((c) => c.key));
    assert.equal(seqKeys.size, 25);
    assert.equal(cellKeys.size, 25);
    for (const k of seqKeys) {
      assert.ok(cellKeys.has(k), `missing key ${k}`);
    }

    // 坐标与彩虹底色索引合法
    boardA.cells.forEach((cell, idx) => {
      assert.equal(cell.index, idx);
      assert.equal(cell.row, Math.floor(idx / 5));
      assert.equal(cell.col, idx % 5);
      assert.ok(cell.tintIndex >= 0 && cell.tintIndex < RAINBOW_TINTS.length);
    });
  });

  await t.test('session state machine tracks auto-start, splits, mistakes, and completion report', () => {
    const level = getLevelById(1); // 3x3 asc, goldMs 6500, silverMs 10500
    const session = createSession(level, createSeededRng(7));

    assert.equal(session.status, 'ready');
    assert.equal(getNextTarget(session).key, '1');

    // 无效索引不会改变状态
    const invalid = tapCell(session, 99, 1000);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.reason, 'invalid');
    assert.equal(session.status, 'ready');

    // 按正确顺序点击 1..9，期间在第 3 步前插入一次误触和一次重复点已完成格
    let now = 1000;
    const stepDeltas = [0, 520, 480, 610, 430, 550, 390, 640, 510];

    for (let step = 0; step < session.sequence.length; step++) {
      const targetKey = session.sequence[step].key;
      const targetIdx = session.cells.findIndex((c) => c.key === targetKey);
      assert.ok(targetIdx >= 0);

      if (step === 2) {
        // 故意点错一个未完成的格子
        const wrongKey = session.sequence[step + 2].key;
        const wrongIdx = session.cells.findIndex((c) => c.key === wrongKey);
        const wrongRes = tapCell(session, wrongIdx, now + 150);
        assert.equal(wrongRes.ok, false);
        assert.equal(wrongRes.reason, 'wrong');
        assert.equal(session.mistakes, 1);
        assert.equal(session.nextIndex, 2);

        // 重复点已完成的格子不计失误也不推进进度
        const doneIdx = session.cells.findIndex((c) => c.key === session.sequence[0].key);
        const doneRes = tapCell(session, doneIdx, now + 200);
        assert.equal(doneRes.ok, false);
        assert.equal(doneRes.reason, 'already-done');
        assert.equal(session.mistakes, 1);
      }

      now += stepDeltas[step];
      const res = tapCell(session, targetIdx, now);
      assert.equal(res.ok, true);
      assert.equal(res.reason, 'correct');
      assert.equal(res.splitMs, stepDeltas[step]);

      if (step === 0) {
        assert.equal(res.justStarted, true);
        assert.equal(session.status, 'running');
      }

      if (step === session.sequence.length - 1) {
        assert.equal(res.completed, true);
        assert.equal(session.status, 'completed');
        assert.ok(res.report);
        assert.equal(res.report.elapsedMs, 4130);
        assert.equal(res.report.fastestSplitMs, 390);
        assert.equal(res.report.slowestSplitMs, 640);
        assert.equal(res.report.avgPerItemMs, Math.round(4130 / 9));
        assert.equal(res.report.mistakes, 1);
        assert.equal(res.report.accuracy, 90);
        // 耗时 4130 <= goldMs (6500) -> 速度等级闪电鹰眼；有 1 次失误 -> 2 星
        assert.equal(res.report.tier, '闪电鹰眼');
        assert.equal(res.report.stars, 2);
      }
    }

    // 完成后再次点击返回 completed 且不再改动状态
    const afterDone = tapCell(session, 0, now + 500);
    assert.equal(afterDone.ok, false);
    assert.equal(afterDone.reason, 'completed');
    assert.equal(session.mistakes, 1);
  });

  await t.test('explicit startSession includes first-target reaction time in splits and total elapsedMs', () => {
    const level = getLevelById(10); // 3x3 dualColor
    const session = createSession(level, createSeededRng(2026));
    startSession(session, 5000);
    assert.equal(session.status, 'running');
    assert.equal(session.explicitStart, true);

    let now = 5000;
    for (const token of session.sequence) {
      now += 700;
      const idx = session.cells.findIndex((c) => c.key === token.key);
      tapCell(session, idx, now);
    }

    assert.equal(session.status, 'completed');
    assert.equal(session.elapsedMs, 9 * 700);
    assert.equal(session.splits.length, 9);
    assert.equal(session.splits[0], 700);

    const report = buildReport(session);
    assert.equal(report.fastestSplitMs, 700);
    assert.equal(report.stars, 3);
    assert.equal(report.tier, '闪电鹰眼');
  });

  await t.test('evaluateSpeedTier returns all 4 speed grades and enforces mistake star caps', () => {
    const level = { goldMs: 10000, silverMs: 16000 };

    const eagle = evaluateSpeedTier(8500, level, 0);
    assert.equal(eagle.tier, '闪电鹰眼');
    assert.equal(eagle.stars, 3);

    const eagleWithSlip = evaluateSpeedTier(8500, level, 1);
    assert.equal(eagleWithSlip.tier, '闪电鹰眼');
    assert.equal(eagleWithSlip.stars, 2);

    const eagleManyErrors = evaluateSpeedTier(8500, level, 3);
    assert.equal(eagleManyErrors.stars, 1);

    const radar = evaluateSpeedTier(14000, level, 0);
    assert.equal(radar.tier, '超速雷达');
    assert.equal(radar.stars, 2);

    const focus = evaluateSpeedTier(21000, level, 0);
    assert.equal(focus.tier, '专注小能手');
    assert.equal(focus.stars, 1);

    const explorer = evaluateSpeedTier(35000, level, 0);
    assert.equal(explorer.tier, '稳健探险家');
    assert.equal(explorer.stars, 1);
  });

  await t.test('sanitizeProgress preserves both best stars and bestMs and rejects invalid entries', () => {
    const clean = sanitizeProgress(
      {
        1: { stars: 3, bestMs: 5420.6 },
        2: { stars: 5, bestMs: 11200 },
        3: { stars: 2, bestMs: -50 },
        4: { stars: 0, bestMs: 9800 },
        5: { stars: 'bad', bestMs: 'nope' },
        6: 2, // 兼容纯星级数字
        0: { stars: 3, bestMs: 4000 },
        13: { stars: 3, bestMs: 4000 },
        abc: { stars: 2, bestMs: 6000 },
      },
      12,
    );

    assert.deepEqual(clean, {
      1: { stars: 3, bestMs: 5421 },
      2: { stars: 3, bestMs: 11200 },
      3: { stars: 2, bestMs: null },
      4: { stars: 1, bestMs: 9800 },
      6: { stars: 2, bestMs: null },
    });

    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([], 12), {});

    // mergeProgressRecord 新纪录判断与星级保留
    const first = mergeProgressRecord(null, { stars: 2, elapsedMs: 12450 });
    assert.equal(first.isNewRecord, true);
    assert.deepEqual(first.record, { stars: 2, bestMs: 12450 });

    const slowerHigherStars = mergeProgressRecord(first.record, { stars: 3, elapsedMs: 13000 });
    assert.equal(slowerHigherStars.isNewRecord, false);
    assert.deepEqual(slowerHigherStars.record, { stars: 3, bestMs: 12450 });

    const faster = mergeProgressRecord(slowerHigherStars.record, { stars: 2, elapsedMs: 9850 });
    assert.equal(faster.isNewRecord, true);
    assert.deepEqual(faster.record, { stars: 3, bestMs: 9850 });

    assert.equal(formatSeconds(0), '00.00');
    assert.equal(formatSeconds(6420), '06.42');
    assert.equal(formatSeconds(12450), '12.45');
  });

  await t.test('voice-map contract exports VOICE_MAP stub and 10-12 Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(
      VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12,
      `expected 10-12 voice scripts, got ${VOICE_SCRIPTS.length}`,
    );

    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.equal(typeof item.key, 'string');
      assert.ok(item.key.length > 0);
      assert.ok(!keys.has(item.key), `duplicate voice key: ${item.key}`);
      keys.add(item.key);
      assert.equal(typeof item.text, 'string');
      assert.ok(item.text.trim().length >= 6, `voice text too short for ${item.key}`);
    }
    assert.ok(keys.has('eye_tip'), 'should include eye-focus training tip script');
    assert.ok(keys.has('new_record'), 'should include new-record celebration script');
  });

  await t.test('all 12 authored levels across 4 chapters are well-formed and playable end-to-end', () => {
    assert.equal(CHAPTERS.length, 4);
    assert.equal(LEVELS.length, 12);

    const modesSeen = new Set();
    for (const ch of CHAPTERS) {
      const chLevels = getLevelsByChapter(ch.id);
      assert.equal(chLevels.length, 3, `chapter ${ch.id} should have 3 levels`);
      assert.equal(chLevels[0].id, ch.range[0]);
      assert.equal(chLevels[chLevels.length - 1].id, ch.range[1]);
    }

    for (let i = 0; i < LEVELS.length; i++) {
      const lvl = LEVELS[i];
      assert.equal(lvl.id, i + 1);
      assert.ok([3, 4, 5].includes(lvl.size));
      assert.ok(lvl.goldMs > 0 && lvl.silverMs > lvl.goldMs, `level ${lvl.id} thresholds invalid`);
      assert.ok(lvl.title && lvl.tip && lvl.ruleText, `level ${lvl.id} missing text`);
      modesSeen.add(lvl.mode);

      // 每关完整模拟一遍零失误金牌通关
      const session = createSession(lvl, createSeededRng(lvl.id * 31));
      assert.equal(session.cells.length, lvl.size * lvl.size);

      let tMs = 1000;
      const stepMs = Math.floor((lvl.goldMs * 0.7) / session.total);
      for (const token of session.sequence) {
        const idx = session.cells.findIndex((c) => c.key === token.key);
        assert.ok(idx >= 0, `level ${lvl.id} missing token ${token.key}`);
        tMs += stepMs;
        const res = tapCell(session, idx, tMs);
        assert.equal(res.ok, true);
      }
      assert.equal(session.status, 'completed');
      const report = buildReport(session);
      assert.equal(report.stars, 3, `level ${lvl.id} should reach 3 stars under goldMs with 0 mistakes`);
      assert.equal(report.tier, '闪电鹰眼');
    }

    assert.deepEqual(
      new Set([MODES.ASC, MODES.DESC, MODES.ALPHA, MODES.DUAL_COLOR]),
      modesSeen,
      'all 4 Schulte modes must be represented across the 12 levels',
    );
    assert.equal(getLevelById(9).distraction, 'rainbow', 'Level 9 should enable rainbow distraction');
  });
});
