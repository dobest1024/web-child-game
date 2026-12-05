import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOLE_TYPES,
  createSession,
  spawnMole,
  hitHole,
  tickSession,
  computeMetrics,
  calculateStars,
  getComboMultiplier,
  getReactionGrade,
  pickNextSpawnDelay,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, FREE_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function createSeqRng(values) {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

test('Mole Reflex Engine', async (t) => {
  await t.test('MOLE_TYPES defines normal, golden, helmet, clock, and decoy accurately', () => {
    assert.equal(MOLE_TYPES.normal.points, 10);
    assert.equal(MOLE_TYPES.normal.hp, 1);
    assert.equal(MOLE_TYPES.golden.points, 30);
    assert.equal(MOLE_TYPES.golden.hp, 1);
    assert.ok(MOLE_TYPES.golden.lifetimeScale < MOLE_TYPES.normal.lifetimeScale);
    assert.equal(MOLE_TYPES.helmet.points, 20);
    assert.equal(MOLE_TYPES.helmet.hp, 2);
    assert.equal(MOLE_TYPES.clock.timeBonusSec, 5);
    assert.equal(MOLE_TYPES.clock.hp, 1);
    assert.equal(MOLE_TYPES.decoy.isDecoy, true);
    assert.equal(MOLE_TYPES.decoy.points, -10);
  });

  await t.test('normal and golden hits score with combo multiplier and exact reaction ms', () => {
    const state = createSession(LEVELS[1], 1000);
    const rng = createSeqRng([0.0, 0.5, 0.2]);

    // Hit 1: normal (+10, combo 1 -> 1x)
    const m1 = spawnMole(state, rng, 1000, 'normal');
    assert.ok(m1);
    const r1 = hitHole(state, m1.holeIndex, 1245);
    assert.equal(r1.outcome, 'hit');
    assert.equal(r1.reactionMs, 245);
    assert.equal(r1.pointsDelta, 10);
    assert.equal(state.score, 10);
    assert.equal(state.combo, 1);

    // Hit 2: normal (+10, combo 2 -> 1x)
    const m2 = spawnMole(state, rng, 1500, 'normal');
    const r2 = hitHole(state, m2.holeIndex, 1810);
    assert.equal(r2.reactionMs, 310);
    assert.equal(r2.pointsDelta, 10);
    assert.equal(state.score, 20);
    assert.equal(state.combo, 2);

    // Hit 3: golden (+30 * 1.2 = 36, combo 3 -> 1.2x)
    const m3 = spawnMole(state, rng, 2000, 'golden');
    assert.ok(m3.lifetimeMs < m1.lifetimeMs, 'golden mole should have faster lifetime');
    const r3 = hitHole(state, m3.holeIndex, 2190);
    assert.equal(r3.outcome, 'hit');
    assert.equal(r3.reactionMs, 190);
    assert.equal(r3.multiplier, 1.2);
    assert.equal(r3.pointsDelta, 36);
    assert.equal(state.score, 56);
    assert.equal(state.combo, 3);
    assert.equal(state.maxCombo, 3);
    assert.deepEqual(state.reactionTimes, [245, 310, 190]);

    assert.equal(getComboMultiplier(1), 1);
    assert.equal(getComboMultiplier(3), 1.2);
    assert.equal(getComboMultiplier(6), 1.5);
    assert.equal(getComboMultiplier(10), 2);
  });

  await t.test('helmet mole requires 2 hits: first cracks hat, second scores +20', () => {
    const state = createSession(LEVELS[8], 5000);
    const rng = createSeqRng([0.3, 0.5]);
    const mole = spawnMole(state, rng, 5000, 'helmet');
    assert.equal(mole.hp, 2);
    assert.equal(mole.helmetBroken, false);

    // 1st hit: knocks helmet off, 0 points, stays in hole with grace window
    const hit1 = hitHole(state, mole.holeIndex, 5320);
    assert.equal(hit1.outcome, 'helmet_crack');
    assert.equal(hit1.pointsDelta, 0);
    assert.equal(hit1.hpLeft, 1);
    assert.equal(hit1.reactionMs, 320);
    assert.equal(state.score, 0);
    assert.equal(state.hits, 0);
    assert.equal(state.holes[mole.holeIndex].helmetBroken, true);
    assert.ok(state.holes[mole.holeIndex].expiresAt >= 5320 + 900);

    // 2nd hit: defeats mole, +20 points, clears hole, does not duplicate reactionTime
    const hit2 = hitHole(state, mole.holeIndex, 5490);
    assert.equal(hit2.outcome, 'hit');
    assert.equal(hit2.pointsDelta, 20);
    assert.equal(state.score, 20);
    assert.equal(state.hits, 1);
    assert.equal(state.combo, 1);
    assert.equal(state.holes[mole.holeIndex], null);
    assert.deepEqual(state.reactionTimes, [320]);
  });

  await t.test('clock mole grants +5s time bonus on 1 hit and preserves/builds combo', () => {
    const state = createSession(LEVELS[5], 1000);
    tickSession(state, 6000); // 5 seconds elapsed -> 25000ms left
    assert.equal(state.remainingMs, 25000);

    const mole = spawnMole(state, createSeqRng([0.2, 0.5]), 6000, 'clock');
    const res = hitHole(state, mole.holeIndex, 6280);
    assert.equal(res.outcome, 'hit');
    assert.equal(res.timeBonusSec, 5);
    assert.equal(res.reactionMs, 280);
    assert.equal(state.remainingMs, 30000);
    assert.equal(state.hits, 1);
    assert.equal(state.combo, 1);
    assert.equal(state.holes[mole.holeIndex], null);
  });

  await t.test('decoy (No-Go) tap breaks combo, costs 1 shield and -10 pts, ends round at 0 shields', () => {
    const state = createSession(LEVELS[4], 0);
    // Build score & combo first
    const m1 = spawnMole(state, createSeqRng([0.1, 0.5]), 100, 'normal');
    hitHole(state, m1.holeIndex, 350);
    const m2 = spawnMole(state, createSeqRng([0.2, 0.5]), 400, 'normal');
    hitHole(state, m2.holeIndex, 650);
    assert.equal(state.score, 20);
    assert.equal(state.combo, 2);
    assert.equal(state.shields, 3);

    // Hit 1st decoy
    const d1 = spawnMole(state, createSeqRng([0.4, 0.5, 0.0]), 700, 'decoy');
    const rd1 = hitHole(state, d1.holeIndex, 920);
    assert.equal(rd1.outcome, 'decoy');
    assert.equal(rd1.pointsDelta, -10);
    assert.equal(state.score, 10);
    assert.equal(state.combo, 0);
    assert.equal(state.shields, 2);
    assert.equal(state.falseAlarms, 1);
    assert.equal(state.status, 'playing');
    assert.equal(state.reactionTimes.length, 2, 'decoy tap must not pollute valid reactionTimes');

    // Hit 2nd and 3rd decoys -> score floors at 0 and shields deplete -> round ends
    const d2 = spawnMole(state, createSeqRng([0.5, 0.5, 0.0]), 1000, 'decoy');
    hitHole(state, d2.holeIndex, 1200);
    assert.equal(state.score, 0);
    assert.equal(state.shields, 1);

    const d3 = spawnMole(state, createSeqRng([0.6, 0.5, 0.0]), 1300, 'decoy');
    const rd3 = hitHole(state, d3.holeIndex, 1450);
    assert.equal(rd3.ended, true);
    assert.equal(state.score, 0);
    assert.equal(state.shields, 0);
    assert.equal(state.status, 'ended');
    assert.equal(state.endReason, 'shieldsDepleted');

    const metrics = computeMetrics(state);
    assert.equal(metrics.passed, false);
    assert.equal(metrics.falseAlarms, 3);
    assert.equal(calculateStars(metrics), 0);
  });

  await t.test('tickSession expires moles properly and ends round when timer reaches 0', () => {
    const state = createSession(LEVELS[6], 0);
    // Spawn a normal mole and a decoy mole
    const target = spawnMole(state, createSeqRng([0.0, 0.5]), 100, 'normal');
    const decoy = spawnMole(state, createSeqRng([0.5, 0.5, 0.9]), 100, 'decoy');
    assert.ok(target && decoy);
    assert.ok(['hedgehog', 'bunny'].includes(decoy.variant));

    // Build a combo on a 3rd hole? Let's test decoy avoidance preserving combo
    state.combo = 4;
    const maxExp = Math.max(target.expiresAt, decoy.expiresAt);
    const tick1 = tickSession(state, maxExp + 10);
    assert.equal(tick1.expired.length, 2);
    assert.equal(state.decoysAvoided, 1);
    assert.equal(state.missedTargets, 1);
    assert.equal(state.misses, 1);
    assert.equal(state.combo, 0, 'missed target resets combo');
    assert.equal(state.holes[target.holeIndex], null);
    assert.equal(state.holes[decoy.holeIndex], null);

    // Avoid another decoy while combo is active -> combo preserved
    state.combo = 3;
    const decoy2 = spawnMole(state, createSeqRng([0.2, 0.5, 0.1]), maxExp + 50, 'decoy');
    tickSession(state, decoy2.expiresAt + 10);
    assert.equal(state.decoysAvoided, 2);
    assert.equal(state.combo, 3, 'avoiding a decoy must preserve combo');

    // Empty hole miss resets combo
    const missRes = hitHole(state, 0, decoy2.expiresAt + 20);
    assert.equal(missRes.outcome, 'miss');
    assert.equal(state.emptyClicks, 1);
    assert.equal(state.combo, 0);

    // Advance past total duration -> ends round cleanly
    const endTick = tickSession(state, state.durationMs + 5000);
    assert.equal(endTick.ended, true);
    assert.equal(endTick.endReason, 'timeUp');
    assert.equal(state.status, 'ended');
    assert.equal(state.remainingMs, 0);
  });

  await t.test('computeMetrics, calculateStars, getReactionGrade, and sanitizeProgress work accurately', () => {
    const state = createSession(LEVELS[0], 0); // target 70
    // 8 hits cleanly -> score 10+10+12+12+12+15+15+15 = 101 >= 70
    const rts = [220, 260, 240, 280, 300, 250, 270, 260];
    for (let i = 0; i < rts.length; i++) {
      const start = i * 1000;
      const m = spawnMole(state, createSeqRng([i / 9, 0.5]), start, 'normal');
      hitHole(state, m.holeIndex, start + rts[i]);
    }
    tickSession(state, state.durationMs + 100);

    const metrics = computeMetrics(state);
    assert.equal(metrics.score, 101);
    assert.equal(metrics.targetScore, 70);
    assert.equal(metrics.passed, true);
    assert.equal(metrics.bestReactionMs, 220);
    assert.equal(metrics.avgReactionMs, 260);
    assert.equal(metrics.accuracy, 100);
    assert.equal(metrics.maxCombo, 8);
    assert.equal(metrics.falseAlarms, 0);
    assert.equal(calculateStars(metrics), 3);
    assert.equal(getReactionGrade(metrics.avgReactionMs).tier, 'lightning');

    // 2-star and 1-star boundaries
    assert.equal(
      calculateStars({ passed: true, score: 80, targetScore: 70, accuracy: 72, falseAlarms: 1 }),
      2,
    );
    assert.equal(
      calculateStars({ passed: true, score: 70, targetScore: 70, accuracy: 55, falseAlarms: 2 }),
      1,
    );
    assert.equal(
      calculateStars({ passed: false, score: 69, targetScore: 70, accuracy: 100, falseAlarms: 0 }),
      0,
    );

    // Progress sanitization
    const clean = sanitizeProgress(
      { 1: 3, 2: '2', 12: 5, 0: 3, 13: 2, abc: 3, 4: 'bad', 5: 0, 6: -1, 7: NaN },
      12,
    );
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([3, 3], 12), {});
  });

  await t.test('all 12 levels across 3 chapters and FREE_MODE satisfy design invariants', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);

    assert.deepEqual(CHAPTERS.map((c) => c.range), [
      [1, 4],
      [5, 8],
      [9, 12],
    ]);

    const seenIds = new Set();
    for (const lv of LEVELS) {
      assert.ok(!seenIds.has(lv.id), `duplicate level id ${lv.id}`);
      seenIds.add(lv.id);
      assert.ok(lv.title && lv.brief && lv.tip, `level ${lv.id} missing copy`);
      assert.ok(lv.durationSec >= 20 && lv.targetScore >= 50);
      assert.ok(lv.minLifetimeMs >= 500 && lv.minLifetimeMs <= lv.maxLifetimeMs);
      assert.ok(lv.minSpawnMs >= 250 && lv.minSpawnMs <= lv.maxSpawnMs);

      const weightSum = Object.values(lv.weights).reduce((a, b) => a + b, 0);
      assert.ok(weightSum > 0.99 && weightSum < 1.01, `level ${lv.id} weights should sum to ~1`);

      if (lv.chapter === 1) {
        assert.equal(lv.rows, 3);
        assert.equal(lv.cols, 3);
        assert.equal(lv.weights.decoy, 0);
      } else if (lv.chapter === 2) {
        assert.equal(lv.rows, 3);
        assert.equal(lv.cols, 3);
        assert.ok(lv.weights.decoy > 0, `Ch2 level ${lv.id} should include decoy`);
      } else if (lv.chapter === 3) {
        assert.equal(lv.rows, 3);
        assert.equal(lv.cols, 4);
        assert.ok(lv.weights.helmet > 0, `Ch3 level ${lv.id} should include helmet mole`);
        assert.ok(lv.maxSimultaneous >= 3, `Ch3 level ${lv.id} should allow >=3 concurrent holes`);
      }

      // Smoke simulate each level deterministically (including 2-arg spawnMole(state, rng))
      const s = createSession(lv, 0);
      assert.equal(s.holeCount, lv.rows * lv.cols);
      const m = spawnMole(s, createSeqRng([0.1, 0.1, 0.5, 0.2]));
      assert.ok(m, `level ${lv.id} failed to spawn initial mole`);
      assert.equal(m.spawnedAt, 0);
      const delay = pickNextSpawnDelay(lv, createSeqRng([0.5]));
      assert.ok(delay >= lv.minSpawnMs && delay <= lv.maxSpawnMs);
    }

    // Chapter 2 includes magic clock
    assert.ok(LEVELS.some((lv) => lv.chapter === 2 && lv.weights.clock > 0));
    // Chapter 1 includes golden mole
    assert.ok(LEVELS.some((lv) => lv.chapter === 1 && lv.weights.golden > 0));

    // FREE_MODE check
    assert.equal(FREE_MODE.isFreeMode, true);
    assert.equal(FREE_MODE.rows, 3);
    assert.equal(FREE_MODE.cols, 4);
    assert.ok(FREE_MODE.weights.helmet > 0 && FREE_MODE.weights.clock > 0 && FREE_MODE.weights.decoy > 0);
    const freeState = createSession(FREE_MODE, 0);
    const earlyDelay = pickNextSpawnDelay(FREE_MODE, () => 0.5, 0);
    const lateDelay = pickNextSpawnDelay(FREE_MODE, () => 0.5, 40000);
    assert.ok(lateDelay < earlyDelay, 'FREE_MODE should speed up over time');
    assert.equal(freeState.isFreeMode, true);
  });

  await t.test('voice-map.js exports VOICE_MAP object and 10-12 VOICE_SCRIPTS entries', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(
      VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12,
      `expected 10-12 voice scripts, got ${VOICE_SCRIPTS.length}`,
    );

    const keys = new Set();
    for (const entry of VOICE_SCRIPTS) {
      assert.ok(typeof entry.key === 'string' && entry.key.length > 0);
      assert.ok(typeof entry.text === 'string' && entry.text.length > 0);
      assert.ok(!keys.has(entry.key), `duplicate voice key ${entry.key}`);
      keys.add(entry.key);
    }

    assert.ok(keys.has('decoy_warn'), 'expected decoy_warn voice script');
    const decoyLine = VOICE_SCRIPTS.find((v) => v.key === 'decoy_warn');
    assert.match(decoyLine.text, /小刺猬/);
    assert.ok(keys.has('win') && keys.has('retry'));
  });
});
