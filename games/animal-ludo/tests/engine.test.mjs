import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYERS,
  createInitialState,
  canPawnMove,
  getMovablePawns,
  movePawn,
  chooseAiMove,
  sanitizeProgress,
} from '../engine.js';

test('animal-ludo engine: initial state setup', () => {
  const state = createInitialState(4, [false, true, true, true]);
  assert.equal(state.playerCount, 4);
  assert.equal(state.pawns.length, 8); // 4 players * 2 pawns
  assert.equal(state.activePlayer, 0);
  assert.equal(state.winner, null);
  assert.equal(state.pawns.every((p) => p.state === 'hangar'), true);
});

test('animal-ludo engine: launching from hangar requires 5 or 6', () => {
  const state = createInitialState(4, [false, true, true, true]);
  const p0 = state.pawns[0];

  assert.equal(canPawnMove(p0, 4), false);
  assert.equal(canPawnMove(p0, 5), true);
  assert.equal(canPawnMove(p0, 6), true);

  const res = movePawn(state, p0.id, 5);
  assert.equal(res.success, true);
  const updatedP0 = res.state.pawns.find((p) => p.id === p0.id);
  assert.equal(updatedP0.state, 'track');
  assert.equal(updatedP0.trackPos, PLAYERS[0].startTrack);
});

test('animal-ludo engine: moving on track and jumping', () => {
  let state = createInitialState(4, [false, true, true, true]);
  const p0 = state.pawns[0];

  // Launch p0
  state = movePawn(state, p0.id, 6).state;
  // Move 3 steps on the next red turn
  state.activePlayer = 0;
  state = movePawn(state, p0.id, 3).state;
  const p0Moved = state.pawns.find((p) => p.id === p0.id);
  assert.equal(p0Moved.state, 'track');
  assert.equal(p0Moved.stepCount, 3);
});

test('animal-ludo engine: knocking opponent pawn back to hangar', () => {
  let state = createInitialState(4, [false, true, true, true]);
  const redPawn = state.pawns.find((p) => p.player === 0);
  const yellowPawn = state.pawns.find((p) => p.player === 1);

  // Put yellow pawn on track pos 2
  yellowPawn.state = 'track';
  yellowPawn.trackPos = 2;
  yellowPawn.stepCount = 20;

  // Launch red pawn and move it to track pos 2
  redPawn.state = 'track';
  redPawn.trackPos = 0;
  redPawn.stepCount = 0;

  // Red moves 2 steps to land on pos 2
  const res = movePawn(state, redPawn.id, 2);
  assert.equal(res.success, true);
  assert.ok(res.knockedPawn);
  assert.equal(res.knockedPawn.player, 1);

  // Check yellow is back in hangar
  const afterYellow = res.state.pawns.find((p) => p.id === yellowPawn.id);
  assert.equal(afterYellow.state, 'hangar');
  assert.equal(afterYellow.stepCount, 0);
});

test('animal-ludo engine: chooseAiMove and sanitizeProgress', () => {
  const state = createInitialState(4, [false, true, true, true]);
  // Roll 5 allows AI player to launch
  state.activePlayer = 1;
  const move = chooseAiMove(state, 5);
  assert.ok(move);
  assert.ok(move.startsWith('1-'));

  const clean = sanitizeProgress({ wins: 5, gamesPlayed: 12 });
  assert.deepEqual(clean, { wins: 5, gamesPlayed: 12 });
});

test('home stretch never points at an invisible runway square or jumps past its entrance', () => {
  for (let player = 0; player < PLAYERS.length; player++) {
    for (let steps = 0; steps < 26; steps++) {
      for (let dice = 1; dice <= 6; dice++) {
        const state = createInitialState();
        state.activePlayer = player;
        const pawn = state.pawns.find(p => p.player === player);
        Object.assign(pawn, { state: steps < 24 ? 'track' : 'runway', stepCount: steps, trackPos: (PLAYERS[player].startTrack + steps) % 24, runwayPos: steps - 24 });
        const result = movePawn(state, pawn.id, dice);
        if (!result.success) continue;
        const moved = result.state.pawns.find(p => p.id === pawn.id);
        if (moved.state === 'track') assert.ok(moved.stepCount < 24);
        if (moved.state === 'runway') assert.ok(moved.runwayPos >= 0 && moved.runwayPos < 2);
        if (moved.state === 'goal') assert.equal(moved.stepCount, 26);
      }
    }
  }
});

test('only the active player may move and finished games reject further moves', () => {
  const state = createInitialState();
  assert.equal(movePawn(state, '1-0', 6).success, false);
  for (const dice of [0, -1, 7, 1.5, NaN]) assert.equal(movePawn(state, '0-0', dice).success, false);
  state.winner = 0;
  assert.equal(movePawn(state, '0-0', 6).success, false);
});
