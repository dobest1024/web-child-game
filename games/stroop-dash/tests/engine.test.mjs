import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORS,
  COLOR_BY_ID,
  MATCH_CHOICES,
  createSeededRng,
  getPaletteForLevel,
  generateTrial,
  getExpectedChoice,
  evaluateResponse,
  createRoundState,
  applyAnswer,
  computeSummary,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Stroop Dash Engine', async (t) => {
  await t.test('exposes child-friendly high-contrast COLORS palette with required hex and shortcuts', () => {
    assert.equal(COLORS.length, 5);
    assert.deepEqual(
      COLORS.map((c) => ({ id: c.id, label: c.label, hex: c.hex, shortcut: c.shortcut })),
      [
        { id: 'red', label: '红', hex: '#ef4444', shortcut: '1' },
        { id: 'blue', label: '蓝', hex: '#2563eb', shortcut: '2' },
        { id: 'green', label: '绿', hex: '#16a34a', shortcut: '3' },
        { id: 'yellow', label: '黄', hex: '#eab308', shortcut: '4' },
        { id: 'purple', label: '紫', hex: '#9333ea', shortcut: '5' },
      ],
    );
    assert.equal(COLOR_BY_ID.red.hex, '#ef4444');
    assert.equal(MATCH_CHOICES.length, 2);
  });

  await t.test('generates deterministic trials with exact incongruentRate control', () => {
    const baseLevel = {
      rules: ['ink'],
      colorIds: ['red', 'blue', 'green', 'yellow'],
      incongruentRate: 0.7,
    };

    // Determinism check with identical seed
    const rngA = createSeededRng(2026);
    const rngB = createSeededRng(2026);
    for (let i = 0; i < 20; i += 1) {
      assert.deepEqual(generateTrial(baseLevel, rngA), generateTrial(baseLevel, rngB));
    }

    // 0% incongruent -> always congruent
    const alwaysCongruent = { ...baseLevel, incongruentRate: 0 };
    const rngZero = createSeededRng(42);
    for (let i = 0; i < 60; i += 1) {
      const trial = generateTrial(alwaysCongruent, rngZero);
      assert.equal(trial.wordColorId, trial.inkColorId);
      assert.equal(trial.isIncongruent, false);
    }

    // 100% incongruent -> never congruent
    const alwaysIncongruent = { ...baseLevel, incongruentRate: 1 };
    const rngOne = createSeededRng(99);
    for (let i = 0; i < 60; i += 1) {
      const trial = generateTrial(alwaysIncongruent, rngOne);
      assert.notEqual(trial.wordColorId, trial.inkColorId);
      assert.equal(trial.isIncongruent, true);
    }

    // Statistical check around 70% incongruent
    const rngStat = createSeededRng(777);
    let incong = 0;
    const total = 1000;
    for (let i = 0; i < total; i += 1) {
      const trial = generateTrial(baseLevel, rngStat);
      if (trial.wordColorId !== trial.inkColorId) incong += 1;
    }
    const rate = incong / total;
    assert.ok(rate > 0.63 && rate < 0.77, `expected ~0.70 incongruent rate, got ${rate}`);
  });

  await t.test('computes getExpectedChoice accurately for ink, word, and match rules', () => {
    const inkTrial = { wordColorId: 'red', inkColorId: 'blue', rule: 'ink' };
    assert.equal(getExpectedChoice(inkTrial), 'blue');

    const wordTrial = { wordColorId: 'green', inkColorId: 'yellow', rule: 'word' };
    assert.equal(getExpectedChoice(wordTrial), 'green');

    const matchYes = { wordColorId: 'purple', inkColorId: 'purple', rule: 'match' };
    assert.equal(getExpectedChoice(matchYes), 'yes');

    const matchNo = { wordColorId: 'red', inkColorId: 'green', rule: 'match' };
    assert.equal(getExpectedChoice(matchNo), 'no');

    assert.throws(() => getExpectedChoice({ wordColorId: 'red', inkColorId: 'red', rule: 'bogus' }));
  });

  await t.test('evaluates correct, wrong, and timeout responses with speed tiers and incongruent bonus', () => {
    const trickTrial = { wordColorId: 'red', inkColorId: 'blue', rule: 'ink' };
    const easyTrial = { wordColorId: 'blue', inkColorId: 'blue', rule: 'ink' };

    const fastHit = evaluateResponse(trickTrial, 'blue', 420, 3000);
    assert.equal(fastHit.correct, true);
    assert.equal(fastHit.timedOut, false);
    assert.equal(fastHit.speedTier, 'lightning');
    assert.equal(fastHit.isIncongruent, true);
    assert.ok(fastHit.points > 120);

    const easyHit = evaluateResponse(easyTrial, 'blue', 420, 3000);
    assert.equal(easyHit.correct, true);
    assert.ok(fastHit.points > easyHit.points, 'incongruent correct should award higher base score');

    const wrong = evaluateResponse(trickTrial, 'red', 650, 3000);
    assert.equal(wrong.correct, false);
    assert.equal(wrong.timedOut, false);
    assert.equal(wrong.expectedChoice, 'blue');
    assert.equal(wrong.points, 0);
    assert.equal(wrong.speedTier, 'wrong');

    const timeoutByNull = evaluateResponse(trickTrial, null, 3000, 3000);
    assert.equal(timeoutByNull.correct, false);
    assert.equal(timeoutByNull.timedOut, true);
    assert.equal(timeoutByNull.speedTier, 'timeout');

    const timeoutByTime = evaluateResponse(trickTrial, 'blue', 3120, 3000);
    assert.equal(timeoutByTime.correct, false);
    assert.equal(timeoutByTime.timedOut, true);
  });

  await t.test('tracks combo streak, lives, reactionTimes, incongruentCorrect, and round summary cleanly', () => {
    const level = {
      id: 1,
      rules: ['ink'],
      colorIds: ['red', 'blue', 'green'],
      trialCount: 5,
      timeLimitMs: 3000,
      incongruentRate: 1,
      lives: 3,
      passAccuracy: 0.6,
      goldMs: 1100,
      silverMs: 1700,
    };

    let state = createRoundState(level, createSeededRng(101));
    const initialSnapshot = { ...state };

    // Answer 3 fast correct, 1 wrong, 1 correct
    const times = [480, 520, 600, 700, 500];
    for (let i = 0; i < 5; i += 1) {
      const expected = getExpectedChoice(state.currentTrial);
      const choice = i === 3 ? (expected === 'red' ? 'blue' : 'red') : expected;
      state = applyAnswer(state, choice, times[i]);
    }

    // Immutability check
    assert.equal(initialSnapshot.trialIndex, 0);
    assert.equal(state.finished, true);
    assert.equal(state.failed, false);
    assert.equal(state.correctCount, 4);
    assert.equal(state.wrongCount, 1);
    assert.equal(state.lives, 2);
    assert.equal(state.maxStreak, 3);
    assert.equal(state.streak, 1);
    assert.equal(state.incongruentTotal, 5);
    assert.equal(state.incongruentCorrect, 4);
    assert.deepEqual(state.reactionTimes, [480, 520, 600, 500]);

    // Extra answer after finished is ignored
    const afterFinished = applyAnswer(state, 'red', 300);
    assert.strictEqual(afterFinished, state);

    const summary = computeSummary(state);
    assert.equal(summary.passed, true);
    assert.equal(summary.accuracy, 0.8);
    assert.equal(summary.avgReactionMs, 525);
    assert.equal(summary.bestReactionMs, 480);
    assert.equal(summary.stars, 2);
  });

  await t.test('fails round early when lives drop to zero via wrong/timeout answers', () => {
    const level = LEVELS[0];
    let state = createRoundState(level, createSeededRng(55));
    for (let i = 0; i < level.lives; i += 1) {
      assert.equal(state.finished, false);
      state = applyAnswer(state, null, level.timeLimitMs);
    }
    assert.equal(state.finished, true);
    assert.equal(state.failed, true);
    assert.equal(state.lives, 0);
    assert.equal(state.timeoutCount, level.lives);

    const summary = computeSummary(state);
    assert.equal(summary.passed, false);
    assert.equal(summary.stars, 0);
    assert.equal(summary.avgReactionMs, null);
    assert.equal(summary.bestReactionMs, null);
  });

  await t.test('calculates stars and sanitizes persisted progress safely', () => {
    assert.equal(calculateStars({ passed: false, accuracy: 1, avgReactionMs: 400 }), 0);
    assert.equal(calculateStars({ passed: true, accuracy: 0.95, avgReactionMs: 750, goldMs: 1100, silverMs: 1700 }), 3);
    assert.equal(calculateStars({ passed: true, accuracy: 0.95, avgReactionMs: 1400, goldMs: 1100, silverMs: 1700 }), 2);
    assert.equal(calculateStars({ passed: true, accuracy: 0.7, avgReactionMs: 1600, goldMs: 1100, silverMs: 1700 }), 1);

    const clean = sanitizeProgress(
      { 1: 3, 2: '2', 3: 5, 4: 0, 5: -2, 6: NaN, 0: 3, 13: 3, foo: 2 },
      12,
    );
    assert.deepEqual(clean, { 1: 3, 2: 2, 3: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('validates voice-map.js stub contract and 10-12 unique Mandarin VOICE_SCRIPTS', () => {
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
      assert.ok(item.key.trim().length > 0);
      assert.ok(!keys.has(item.key), `duplicate voice key: ${item.key}`);
      keys.add(item.key);
      assert.equal(typeof item.text, 'string');
      assert.ok(item.text.trim().length >= 6);
      assert.match(item.text, /[\u4e00-\u9fa5]/, `expected Mandarin text for ${item.key}`);
    }
  });

  await t.test('validates all 12 handcrafted levels across 3 chapters and simulates clean playthroughs', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);

    assert.deepEqual(CHAPTERS.map((c) => c.range), [[1, 4], [5, 8], [9, 12]]);

    const voiceKeys = new Set(VOICE_SCRIPTS.map((s) => s.key));
    for (const ch of CHAPTERS) {
      assert.ok(voiceKeys.has(ch.voiceKey), `chapter ${ch.id} voiceKey missing in VOICE_SCRIPTS`);
    }

    const chapter2Modes = new Set();

    LEVELS.forEach((level, idx) => {
      assert.equal(level.id, idx + 1);
      const expectedChapter = Math.floor(idx / 4) + 1;
      assert.equal(level.chapter, expectedChapter);
      assert.ok(level.title.length > 0 && level.tip.length > 0);
      assert.ok(voiceKeys.has(level.voiceKey), `level ${level.id} voiceKey missing in VOICE_SCRIPTS`);

      const palette = getPaletteForLevel(level);
      assert.equal(palette.length, level.colorIds.length);
      assert.ok(palette.length >= 3 && palette.length <= 5);
      assert.ok(level.trialCount >= 8 && level.trialCount <= 20);
      assert.ok(level.timeLimitMs >= 1800 && level.timeLimitMs <= 4000);
      assert.ok(level.goldMs < level.silverMs && level.silverMs < level.timeLimitMs);

      if (level.chapter === 1) {
        assert.deepEqual(level.rules, ['ink']);
      } else if (level.chapter === 2) {
        chapter2Modes.add(level.ruleMode);
        assert.ok(level.ruleMode === 'word' || level.ruleMode === 'match');
      } else if (level.chapter === 3) {
        assert.equal(level.ruleMode, 'switch');
        assert.deepEqual(level.rules, ['ink', 'word']);
      }

      // Full perfect-speed playthrough simulation
      let state = createRoundState(level, createSeededRng(1000 + level.id));
      if (level.chapter === 3) {
        const rulesSeen = new Set(state.trials.map((tr) => tr.rule));
        assert.ok(rulesSeen.has('ink') && rulesSeen.has('word'), `Level ${level.id} should contain both ink and word trials`);
      }

      while (!state.finished) {
        const expected = getExpectedChoice(state.currentTrial);
        state = applyAnswer(state, expected, Math.min(550, level.goldMs - 100));
      }

      const summary = computeSummary(state);
      assert.equal(summary.passed, true, `Level ${level.id} should pass on perfect play`);
      assert.equal(summary.stars, 3, `Level ${level.id} should earn 3 stars on fast perfect play`);
      assert.equal(summary.accuracy, 1);
      assert.equal(summary.maxStreak, level.trialCount);
    });

    assert.ok(chapter2Modes.has('word') && chapter2Modes.has('match'), 'Chapter 2 should include both word and match levels');
  });
});
