import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLD_W,
  WORLD_H,
  PLAYER_Y,
  SHIELD_DURATION,
  MAGNET_DURATION,
  createGameState,
  setPlayerTargetX,
  movePlayerBy,
  toggleBasketColor,
  spawnItem,
  stepGame,
  calculateStars,
  sanitizeProgress,
  comboBonus,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function createSeededRng(seed = 123456) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeDirectItem(state, overrides) {
  const item = {
    id: state.nextItemId++,
    type: 'star',
    x: state.player.x,
    y: state.player.y - 4,
    vx: 0,
    vy: 150,
    radius: 16,
    telegraph: 0,
    telegraphTotal: 0,
    age: 0,
    rotation: 0,
    spin: 0,
    ...overrides,
  };
  state.items.push(item);
  return item;
}

test('Sky Catcher Engine', async (t) => {
  await t.test('movement and horizontal boundary clamping', () => {
    const state = createGameState(LEVELS[0]);
    const halfW = state.player.width / 2;

    assert.equal(state.player.x, WORLD_W / 2);
    assert.equal(state.player.y, PLAYER_Y);
    assert.equal(state.player.colorMode, 'any');

    // Keyboard movement right and clamping at right edge
    for (let i = 0; i < 60; i++) movePlayerBy(state, 1, 0.05);
    assert.equal(state.player.x, WORLD_W - halfW);

    // Keyboard movement left and clamping at left edge
    for (let i = 0; i < 80; i++) movePlayerBy(state, -1, 0.05);
    assert.equal(state.player.x, halfW);

    // Target X clamps out-of-range coordinates and smoothly tracks during stepGame
    const clampedRight = setPlayerTargetX(state, WORLD_W + 250);
    assert.equal(clampedRight, WORLD_W - halfW);
    assert.equal(state.player.targetX, WORLD_W - halfW);

    const rng = createSeededRng(7);
    state.spawnTimer = 999; // isolate movement
    for (let i = 0; i < 20; i++) stepGame(state, 0.02, rng);
    assert.ok(Math.abs(state.player.x - (WORLD_W - halfW)) < 1, 'player should converge to clamped targetX');

    const clampedLeft = setPlayerTargetX(state, -120);
    assert.equal(clampedLeft, halfW);
  });

  await t.test('star, meteor (with telegraph), heart, shield, magnet, and hazard collisions', () => {
    const state = createGameState(LEVELS[4]); // Ch2 level with meteors & powerups
    const rng = createSeededRng(42);
    state.spawnTimer = 999;

    // 1. Star catch (+10)
    makeDirectItem(state, { type: 'star', x: state.player.x, y: state.player.y - 2 });
    let events = stepGame(state, 0.016, rng);
    assert.equal(state.score, 10);
    assert.equal(state.combo, 1);
    assert.equal(state.starsCaught, 1);
    assert.ok(events.some((e) => e.type === 'catch' && e.itemType === 'star' && e.points === 10));

    // 2. Meteor telegraph delays drop, then launches and catches for +25
    const meteor = spawnItem(state, rng, 'meteor');
    assert.ok(meteor.telegraph > 0, 'meteor should start in telegraph warning phase');
    meteor.x = state.player.x;
    meteor.vx = 0;
    const startY = meteor.y;
    stepGame(state, 0.2, rng);
    assert.equal(meteor.y, startY, 'meteor should stay at top edge while telegraphing');

    // Step through remaining telegraph
    let launched = false;
    for (let i = 0; i < 20 && meteor.telegraph > 0; i++) {
      const evs = stepGame(state, 0.05, rng);
      if (evs.some((e) => e.type === 'launch' && e.itemType === 'meteor')) launched = true;
    }
    assert.ok(launched, 'meteor should emit launch event once telegraph finishes');
    meteor.x = state.player.x;
    meteor.y = state.player.y - 4;
    events = stepGame(state, 0.016, rng);
    assert.equal(state.score, 35);
    assert.equal(state.meteorsCaught, 1);
    assert.equal(state.combo, 2);
    assert.ok(events.some((e) => e.type === 'catch' && e.itemType === 'meteor' && e.points === 25));

    // 3. Hazard hit without shield breaks combo and costs 1 heart
    const heartsBefore = state.hearts;
    makeDirectItem(state, { type: 'hazard', x: state.player.x, y: state.player.y, radius: 19 });
    events = stepGame(state, 0.016, rng);
    assert.equal(state.hearts, heartsBefore - 1);
    assert.equal(state.combo, 0);
    assert.equal(state.hitsTaken, 1);
    assert.ok(events.some((e) => e.type === 'hazardHit'));

    // 4. Heart pickup heals +1 heart, and gives +15 bonus when full
    makeDirectItem(state, { type: 'heart', x: state.player.x, y: state.player.y });
    events = stepGame(state, 0.016, rng);
    assert.equal(state.hearts, heartsBefore);
    assert.ok(events.some((e) => e.type === 'pickup' && e.itemType === 'heart' && e.healed === true));

    const scoreBeforeFullHeart = state.score;
    makeDirectItem(state, { type: 'heart', x: state.player.x, y: state.player.y });
    events = stepGame(state, 0.016, rng);
    assert.equal(state.hearts, state.maxHearts);
    assert.equal(state.score, scoreBeforeFullHeart + 15);
    assert.ok(events.some((e) => e.type === 'pickup' && e.itemType === 'heart' && e.healed === false));

    // 5. Shield pickup grants shieldTimer and blocks hazard harmlessly
    makeDirectItem(state, { type: 'shield', x: state.player.x, y: state.player.y });
    events = stepGame(state, 0.016, rng);
    assert.equal(state.player.shieldTimer, SHIELD_DURATION);
    assert.ok(events.some((e) => e.type === 'pickup' && e.itemType === 'shield'));

    state.combo = 4;
    makeDirectItem(state, { type: 'hazard', x: state.player.x, y: state.player.y, radius: 19 });
    events = stepGame(state, 0.016, rng);
    assert.equal(state.hearts, state.maxHearts, 'shield should prevent heart loss');
    assert.equal(state.combo, 4, 'shield should preserve combo');
    assert.equal(state.shieldBlocks, 1);
    assert.ok(events.some((e) => e.type === 'shieldBlock'));

    // 6. Magnet pickup attracts nearby stars toward basket but NOT hazards
    makeDirectItem(state, { type: 'magnet', x: state.player.x, y: state.player.y });
    stepGame(state, 0.016, rng);
    assert.equal(state.player.magnetTimer, MAGNET_DURATION);

    const sideStar = makeDirectItem(state, {
      type: 'star',
      x: state.player.x + 120,
      y: state.player.y - 80,
      vx: 0,
      vy: 100,
    });
    const sideHazard = makeDirectItem(state, {
      type: 'hazard',
      x: state.player.x - 120,
      y: state.player.y - 80,
      vx: 0,
      vy: 100,
    });
    stepGame(state, 0.05, rng);
    assert.ok(sideStar.x < state.player.x + 120, 'magnet should pull nearby star toward player');
    assert.equal(sideHazard.x, state.player.x - 120, 'magnet must NEVER pull hazards');
  });

  await t.test('Ch3 color-sort toggling, matching, mismatch penalty, and selective magnet', () => {
    const ch1State = createGameState(LEVELS[0]);
    assert.equal(toggleBasketColor(ch1State), 'any', 'Ch1 basket colorMode stays any');

    const ch3State = createGameState(LEVELS[8]); // Level 9: colorSort = true
    const rng = createSeededRng(99);
    ch3State.spawnTimer = 999;
    assert.equal(ch3State.player.colorMode, 'gold');

    // Match goldStar with gold basket -> +15 & combo
    makeDirectItem(ch3State, { type: 'goldStar', x: ch3State.player.x, y: ch3State.player.y });
    let events = stepGame(ch3State, 0.016, rng);
    assert.equal(ch3State.score, 15);
    assert.equal(ch3State.combo, 1);
    assert.equal(ch3State.colorMatches, 1);
    assert.ok(events.some((e) => e.type === 'catch' && e.itemType === 'goldStar'));

    // Mismatch blueStar with gold basket -> breaks combo, -5 score, increments mismatches
    makeDirectItem(ch3State, { type: 'blueStar', x: ch3State.player.x, y: ch3State.player.y });
    events = stepGame(ch3State, 0.016, rng);
    assert.equal(ch3State.score, 10);
    assert.equal(ch3State.combo, 0);
    assert.equal(ch3State.mismatches, 1);
    assert.ok(events.some((e) => e.type === 'mismatch' && e.expectedColor === 'cyan' && e.actualColor === 'gold'));

    // Toggle to cyan -> matches blueStar
    assert.equal(toggleBasketColor(ch3State), 'cyan');
    makeDirectItem(ch3State, { type: 'blueStar', x: ch3State.player.x, y: ch3State.player.y });
    events = stepGame(ch3State, 0.016, rng);
    assert.equal(ch3State.score, 25);
    assert.equal(ch3State.combo, 1);
    assert.equal(ch3State.colorMatches, 2);

    // Rainbow meteor can be caught in either color mode
    makeDirectItem(ch3State, { type: 'meteor', x: ch3State.player.x, y: ch3State.player.y });
    events = stepGame(ch3State, 0.016, rng);
    assert.equal(ch3State.score, 50);
    assert.equal(ch3State.combo, 2);

    // Magnet in Ch3 only attracts stars matching current basket color
    ch3State.player.magnetTimer = 5;
    const blueSide = makeDirectItem(ch3State, { type: 'blueStar', x: ch3State.player.x + 110, y: ch3State.player.y - 70, vx: 0, vy: 80 });
    const goldSide = makeDirectItem(ch3State, { type: 'goldStar', x: ch3State.player.x - 110, y: ch3State.player.y - 70, vx: 0, vy: 80 });
    stepGame(ch3State, 0.05, rng);
    assert.ok(blueSide.x < ch3State.player.x + 110, 'magnet should pull matching cyan blueStar');
    assert.equal(goldSide.x, ch3State.player.x - 110, 'magnet should NOT pull mismatched goldStar');

    // Toggle back to gold
    assert.equal(toggleBasketColor(ch3State), 'gold');
  });

  await t.test('timer completion, win/lose detection, combo bonus, star rating, and progress sanitization', () => {
    const rng = createSeededRng(777);

    // Win on timer completion with enough score
    const winState = createGameState({ ...LEVELS[0], duration: 1.0, targetScore: 100 });
    winState.spawnTimer = 999;
    winState.score = 140;
    winState.hitsTaken = 0;
    let winEvents = [];
    for (let i = 0; i < 25 && winState.status === 'playing'; i++) {
      winEvents = stepGame(winState, 0.05, rng);
    }
    assert.equal(winState.status, 'won');
    assert.equal(winState.starsEarned, 3);
    assert.ok(winEvents.some((e) => e.type === 'win' && e.stars === 3));

    // Lose on timer completion with insufficient score
    const lowScoreState = createGameState({ ...LEVELS[0], duration: 0.5, targetScore: 100 });
    lowScoreState.spawnTimer = 999;
    lowScoreState.score = 60;
    for (let i = 0; i < 15 && lowScoreState.status === 'playing'; i++) {
      stepGame(lowScoreState, 0.05, rng);
    }
    assert.equal(lowScoreState.status, 'lost');
    assert.equal(lowScoreState.loseReason, 'score');
    assert.equal(calculateStars(lowScoreState), 0);

    // Lose immediately when hearts reach 0
    const heartLossState = createGameState({ ...LEVELS[0], hearts: 1 });
    heartLossState.spawnTimer = 999;
    makeDirectItem(heartLossState, { type: 'hazard', x: heartLossState.player.x, y: heartLossState.player.y });
    const loseEvents = stepGame(heartLossState, 0.016, rng);
    assert.equal(heartLossState.status, 'lost');
    assert.equal(heartLossState.loseReason, 'hearts');
    assert.equal(heartLossState.hearts, 0);
    assert.ok(loseEvents.some((e) => e.type === 'lose' && e.reason === 'hearts'));

    // Star tiers & combo bonus
    assert.equal(comboBonus(4), 0);
    assert.equal(comboBonus(5), 5);
    assert.equal(comboBonus(10), 10);
    assert.equal(comboBonus(20), 15);

    assert.equal(calculateStars({ status: 'won', score: 100, hitsTaken: 2, mismatches: 0, level: { targetScore: 100 } }), 1);
    assert.equal(calculateStars({ status: 'won', score: 115, hitsTaken: 1, mismatches: 0, level: { targetScore: 100 } }), 2);
    assert.equal(calculateStars({ status: 'won', score: 135, hitsTaken: 0, mismatches: 0, level: { targetScore: 100 } }), 3);

    // Progress sanitization
    const cleaned = sanitizeProgress(
      { 1: 3, 2: '2.9', 3: 5, 4: 0, 5: -1, 6: NaN, 0: 3, 13: 3, bad: 2 },
      12,
    );
    assert.deepEqual(cleaned, { 1: 3, 2: 2, 3: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('voice-map.js exports valid VOICE_MAP stub and 10-12 Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12, `expected 10-12 scripts, got ${VOICE_SCRIPTS.length}`);

    const keys = new Set();
    for (const entry of VOICE_SCRIPTS) {
      assert.equal(typeof entry.key, 'string');
      assert.ok(entry.key.length > 0);
      assert.ok(!keys.has(entry.key), `duplicate voice script key: ${entry.key}`);
      keys.add(entry.key);
      assert.equal(typeof entry.text, 'string');
      assert.ok(/[\u4e00-\u9fa5]/.test(entry.text), `voice script ${entry.key} should contain Chinese text`);
    }
  });

  await t.test('simulates all 12 levels across 3 chapters cleanly and confirms each is winnable', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);

    for (let idx = 0; idx < LEVELS.length; idx++) {
      const level = LEVELS[idx];
      assert.equal(level.id, idx + 1);
      assert.ok(level.chapter >= 1 && level.chapter <= 3);
      assert.equal(level.colorSort, level.chapter === 3);

      const state = createGameState(level);
      const rng = createSeededRng(1000 + level.id * 97);
      const dt = 1 / 60;
      const maxSteps = Math.ceil((level.duration + 2) / dt);

      // Simple smart test bot: dodge hazards, chase nearest good item, switch basket color in Ch3
      for (let step = 0; step < maxSteps && state.status === 'playing'; step++) {
        const hazardsNear = state.items.filter(
          (it) => it.type === 'hazard' && it.telegraph <= 0 && it.y > 160 && it.y < state.player.y + 28,
        );
        const lowHazards = hazardsNear.filter((hz) => hz.y > 275);
        const isPathSafe = (fromX, toX) => {
          if (state.player.shieldTimer > 0) return true;
          const lo = Math.min(fromX, toX) - state.player.width * 0.55;
          const hi = Math.max(fromX, toX) + state.player.width * 0.55;
          return !lowHazards.some((hz) => hz.x >= lo && hz.x <= hi);
        };

        const goodItems = state.items
          .filter((it) => it.type !== 'hazard' && it.telegraph <= 0 && it.y < state.player.y + 10)
          .sort((a, b) => b.y - a.y);

        let desiredX = state.player.x;
        let targetItem = null;

        for (const cand of goodItems) {
          const destUnsafe =
            state.player.shieldTimer <= 0 &&
            hazardsNear.some(
              (hz) => Math.abs(hz.x - cand.x) < state.player.width * 0.78 && Math.abs(hz.y - cand.y) < 110,
            );
          if (!destUnsafe && isPathSafe(state.player.x, cand.x)) {
            targetItem = cand;
            desiredX = cand.x;
            break;
          }
        }

        // Actively pick the safest nearby spot if a hazard is directly above player
        const directThreat = hazardsNear.find(
          (hz) => Math.abs(hz.x - state.player.x) < state.player.width * 0.78 && hz.y > 200,
        );
        if (directThreat && state.player.shieldTimer <= 0) {
          const candidates = [55, 130, 210, 300, 390, 470, 545].filter((cx) => isPathSafe(state.player.x, cx) || Math.abs(cx - directThreat.x) > state.player.width * 0.9);
          const pool = candidates.length > 0 ? candidates : [55, 300, 545];
          desiredX = pool.reduce((best, cx) => {
            const minClear = Math.min(...hazardsNear.map((hz) => Math.abs(hz.x - cx)));
            const bestClear = Math.min(...hazardsNear.map((hz) => Math.abs(hz.x - best)));
            return minClear > bestClear ? cx : best;
          }, pool[0]);
        }

        // Match basket color in Ch3 to the lowest incoming goldStar/blueStar
        if (level.colorSort && targetItem) {
          if (targetItem.type === 'goldStar' && state.player.colorMode !== 'gold') {
            toggleBasketColor(state);
          } else if (targetItem.type === 'blueStar' && state.player.colorMode !== 'cyan') {
            toggleBasketColor(state);
          }
        }

        setPlayerTargetX(state, desiredX);
        stepGame(state, dt, rng);
      }

      assert.equal(
        state.status,
        'won',
        `Level ${level.id} (${level.title}) should be winnable; ended ${state.status} (${state.loseReason}) with score ${state.score}/${level.targetScore}, hearts ${state.hearts}`,
      );
      assert.ok(state.starsEarned >= 1 && state.starsEarned <= 3);
      assert.ok(state.starsCaught > 0);
      assert.ok(state.items.every((it) => Number.isFinite(it.x) && Number.isFinite(it.y)));
      assert.ok(state.player.x >= state.player.width / 2 && state.player.x <= WORLD_W - state.player.width / 2);
      assert.ok(WORLD_H === 420 && WORLD_W === 600);
    }
  });
});
