import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMPTY,
  P1,
  P2,
  ROCK,
  RAINBOW,
  STAR,
  MAX_ENERGY,
  HEROES,
  SKILLS,
  cellKey,
  isFrozen,
  createGameState,
  checkWinner,
  placeStone,
  useSkill,
  undoMove,
  detectUrgentThreats,
  countThreatDirections,
  chooseAiMove,
  applyBossPower,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';

import {
  ADVENTURE_WORLDS,
  ADVENTURE_STAGES,
  createStageState,
  LESSONS,
  createLessonState,
  evaluateLessonGoal,
  BATTLE_MODES,
  createBattleState,
} from '../levels.js';

import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Gamified Gomoku Adventure (gomoku-adventure) Rules Engine', async (t) => {
  await t.test('5-in-a-row win detection across all 4 directions, ROCK blocking, and RAINBOW wildcard for both sides', () => {
    // 1. Horizontal win
    const hState = createGameState({
      size: 9,
      stones: [
        { r: 4, c: 1, side: P1 },
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 4, c: 5, side: P1 },
      ],
    });
    const hWin = checkWinner(hState);
    assert.equal(hWin?.winner, P1);
    assert.equal(hWin?.line.length, 5);

    // 2. Vertical win
    const vState = createGameState({
      size: 9,
      stones: [
        { r: 1, c: 3, side: P2 },
        { r: 2, c: 3, side: P2 },
        { r: 3, c: 3, side: P2 },
        { r: 4, c: 3, side: P2 },
        { r: 5, c: 3, side: P2 },
      ],
    });
    assert.equal(checkWinner(vState)?.winner, P2);

    // 3. Main diagonal (\) win
    const d1State = createGameState({
      size: 9,
      stones: [
        { r: 1, c: 1, side: P1 },
        { r: 2, c: 2, side: P1 },
        { r: 3, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 5, c: 5, side: P1 },
      ],
    });
    assert.equal(checkWinner(d1State)?.winner, P1);

    // 4. Anti-diagonal (/) win
    const d2State = createGameState({
      size: 9,
      stones: [
        { r: 6, c: 2, side: P2 },
        { r: 5, c: 3, side: P2 },
        { r: 4, c: 4, side: P2 },
        { r: 3, c: 5, side: P2 },
        { r: 2, c: 6, side: P2 },
      ],
    });
    assert.equal(checkWinner(d2State)?.winner, P2);

    // 5. ROCK breaks a 5-cell span and cannot be placed on
    const rockState = createGameState({
      size: 9,
      rocks: [[4, 4]],
      stones: [
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 5, side: P1 },
        { r: 4, c: 6, side: P1 },
      ],
    });
    assert.equal(checkWinner(rockState), null);
    const badRockPlace = placeStone(rockState, 4, 4);
    assert.equal(badRockPlace.ok, false);
    assert.equal(badRockPlace.reason, 'rock');

    // 6. RAINBOW wildcard counts for P1 AND P2!
    const rbP1 = createGameState({
      size: 9,
      rainbows: [[4, 4]],
      stones: [
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 5, side: P1 },
      ],
    });
    const rbP1Move = placeStone(rbP1, 4, 6);
    assert.equal(rbP1Move.ok, true);
    assert.equal(rbP1Move.state.winner, P1);
    assert.equal(rbP1Move.usedRainbowWin, true);

    const rbP2 = createGameState({
      size: 9,
      turn: P2,
      rainbows: [[4, 4]],
      stones: [
        { r: 2, c: 4, side: P2 },
        { r: 3, c: 4, side: P2 },
        { r: 5, c: 4, side: P2 },
      ],
    });
    const rbP2Move = placeStone(rbP2, 6, 4);
    assert.equal(rbP2Move.ok, true);
    assert.equal(rbP2Move.state.winner, P2);
    assert.equal(rbP2Move.usedRainbowWin, true);

    // Clicking RAINBOW directly is rejected gracefully
    const badRbPlace = placeStone(rbP1, 4, 4);
    assert.equal(badRbPlace.ok, false);
    assert.equal(badRbPlace.reason, 'rainbow');
  });

  await t.test('STAR energy tile grants +2 bonus energy on top of +1 normal gain (capped at 6)', () => {
    let state = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 1, 2: 0 },
      stars: [[3, 3], [5, 5]],
    });

    // Normal placement: +1⚡ (1 -> 2)
    const normalRes = placeStone(state, 0, 0);
    assert.equal(normalRes.ok, true);
    assert.equal(normalRes.hitStar, false);
    assert.equal(normalRes.energyGained, 1);
    assert.equal(normalRes.state.energy[P1], 2);

    // P2 moves so P1 gets turn back
    state = placeStone(normalRes.state, 0, 1).state;

    // STAR tile placement: +1⚡ normal + +2⚡ star bonus = +3⚡ (2 -> 5)
    const starRes = placeStone(state, 3, 3);
    assert.equal(starRes.ok, true);
    assert.equal(starRes.hitStar, true);
    assert.equal(starRes.energyGained, 3);
    assert.equal(starRes.state.energy[P1], 5);

    // Cap at MAX_ENERGY = 6
    state = placeStone(starRes.state, 0, 2).state;
    const capRes = placeStone(state, 5, 5);
    assert.equal(capRes.ok, true);
    assert.equal(capRes.state.energy[P1], MAX_ENERGY);
    assert.equal(capRes.energyGained, 1);
  });

  await t.test('All 4 Magic Skills (bomb, freeze + expiry, swap, double) & insufficient energy rejection', () => {
    // 1. Insufficient energy rejection
    const lowEnergy = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 2, 2: 0 },
      rocks: [[4, 4]],
    });
    assert.equal(useSkill(lowEnergy, 'bomb', { r: 4, c: 4 }).reason, 'insufficient_energy');
    assert.equal(useSkill(lowEnergy, 'freeze', { r: 3, c: 3 }).reason, 'insufficient_energy');
    assert.equal(useSkill(lowEnergy, 'swap', { from: { r: 0, c: 0 }, to: { r: 0, c: 1 } }).reason, 'insufficient_energy');
    assert.equal(useSkill(lowEnergy, 'double').reason, 'insufficient_energy');

    // Classic mode rejects all skills
    const classic = createGameState({ size: 11, magicEnabled: false });
    assert.equal(useSkill(classic, 'double').reason, 'magic_disabled');

    // 2. BOMB skill removes rock, enemy stone, and ice
    let sBomb = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 6, 2: 0 },
      rocks: [[4, 4]],
      ice: [[2, 2, 3]],
      stones: [{ r: 4, c: 5, side: P2 }],
    });
    const b1 = useSkill(sBomb, 'bomb', { r: 4, c: 4 });
    assert.equal(b1.ok, true);
    assert.equal(b1.state.board[4][4], EMPTY);
    assert.equal(b1.state.energy[P1], 3);
    assert.equal(b1.state.turn, P1); // Bomb keeps turn so player can place

    const b2 = useSkill(b1.state, 'bomb', { r: 4, c: 5 });
    assert.equal(b2.ok, true);
    assert.equal(b2.state.board[4][5], EMPTY);
    assert.equal(b2.state.energy[P1], 0);

    // Bomb melts ice
    const sIceBomb = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 3, 2: 0 },
      ice: [[2, 2, 4]],
    });
    const b3 = useSkill(sIceBomb, 'bomb', { r: 2, c: 2 });
    assert.equal(b3.ok, true);
    assert.equal(isFrozen(b3.state, 2, 2), false);

    // 3. FREEZE skill seals empty cell for 2 turns, blocks opponent, and melts cleanly
    let sFreeze = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 3, 2: 0 },
    });
    const fRes = useSkill(sFreeze, 'freeze', { r: 4, c: 4 });
    assert.equal(fRes.ok, true);
    assert.equal(fRes.state.energy[P1], 0);
    assert.equal(fRes.state.frozenCells[cellKey(4, 4)].turnsLeft, 2);

    // Cannot place on frozen cell immediately
    assert.equal(placeStone(fRes.state, 4, 4).reason, 'frozen');

    // Turn 1 ends (P1 places elsewhere -> P2 turn): turnsLeft decrements 2 -> 1, still frozen for P2!
    const afterP1 = placeStone(fRes.state, 0, 0).state;
    assert.equal(afterP1.turn, P2);
    assert.equal(afterP1.frozenCells[cellKey(4, 4)].turnsLeft, 1);
    assert.equal(placeStone(afterP1, 4, 4).reason, 'frozen');

    // Turn 2 ends (P2 places elsewhere -> P1 turn): turnsLeft decrements 1 -> 0 -> melted!
    const afterP2 = placeStone(afterP1, 0, 1).state;
    assert.equal(afterP2.turn, P1);
    assert.equal(isFrozen(afterP2, 4, 4), false);
    assert.equal(placeStone(afterP2, 4, 4).ok, true);

    // 4. SWAP skill shifts own stone to 8-dir adjacent empty cell and can complete a win!
    const sSwap = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 4, 2: 0 },
      stones: [
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 4, c: 5, side: P1 },
        { r: 3, c: 5, side: P1 }, // diagonal neighbor of (4,6)!
      ],
    });
    // Non-adjacent fails
    assert.equal(
      useSkill(sSwap, 'swap', { from: { r: 3, c: 5 }, to: { r: 7, c: 7 } }).reason,
      'not_adjacent',
    );
    // Diagonal adjacent shift (3,5) -> (4,6) completes 5-in-a-row!
    const swapRes = useSkill(sSwap, 'swap', { from: { r: 3, c: 5 }, to: { r: 4, c: 6 } });
    assert.equal(swapRes.ok, true);
    assert.equal(swapRes.state.energy[P1], 0);
    assert.equal(swapRes.state.board[3][5], EMPTY);
    assert.equal(swapRes.state.board[4][6], P1);
    assert.equal(swapRes.state.winner, P1);

    // 5. DOUBLE skill grants 2 stones in one turn!
    const sDouble = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 5, 2: 0 },
    });
    const dRes = useSkill(sDouble, 'double');
    assert.equal(dRes.ok, true);
    assert.equal(dRes.state.energy[P1], 0);
    assert.equal(dRes.state.extraMoves, 1);

    // Stone 1 keeps turn on P1!
    const firstStone = placeStone(dRes.state, 4, 4);
    assert.equal(firstStone.ok, true);
    assert.equal(firstStone.state.turn, P1);
    assert.equal(firstStone.state.extraMoves, 0);
    assert.equal(firstStone.turnSwitched, false);

    // Stone 2 switches turn to P2!
    const secondStone = placeStone(firstStone.state, 4, 5);
    assert.equal(secondStone.ok, true);
    assert.equal(secondStone.state.turn, P2);
    assert.equal(secondStone.turnSwitched, true);
  });

  await t.test('detectUrgentThreats identifies open-4, gapped rush-4 (●●●_● & ●●_●●), and gapped open-3 (_●●_●_)', () => {
    // Open-4: _●●●●_
    const open4State = createGameState({
      size: 9,
      stones: [
        { r: 4, c: 2, side: P2 },
        { r: 4, c: 3, side: P2 },
        { r: 4, c: 4, side: P2 },
        { r: 4, c: 5, side: P2 },
      ],
    });
    const tOpen4 = detectUrgentThreats(open4State, P2).filter((x) => x.level === 'four');
    assert.equal(tOpen4.length, 2);
    assert.ok(tOpen4.some((x) => x.r === 4 && x.c === 1));
    assert.ok(tOpen4.some((x) => x.r === 4 && x.c === 6));

    // Gapped rush-4: ●●●_●
    const gap4a = createGameState({
      size: 9,
      stones: [
        { r: 2, c: 1, side: P2 },
        { r: 2, c: 2, side: P2 },
        { r: 2, c: 3, side: P2 },
        { r: 2, c: 5, side: P2 },
      ],
    });
    const tGap4a = detectUrgentThreats(gap4a, P2).filter((x) => x.level === 'four');
    assert.ok(tGap4a.some((x) => x.r === 2 && x.c === 4), 'detects ●●●_● gap');

    // Gapped rush-4: ●●_●●
    const gap4b = createGameState({
      size: 9,
      stones: [
        { r: 3, c: 1, side: P1 },
        { r: 3, c: 2, side: P1 },
        { r: 3, c: 4, side: P1 },
        { r: 3, c: 5, side: P1 },
      ],
    });
    const tGap4b = detectUrgentThreats(gap4b, P1).filter((x) => x.level === 'four');
    assert.ok(tGap4b.some((x) => x.r === 3 && x.c === 3), 'detects ●●_●● gap');

    // Gapped open-3: _●●_●_
    const gap3 = createGameState({
      size: 9,
      stones: [
        { r: 2, c: 4, side: P2 },
        { r: 3, c: 4, side: P2 },
        { r: 5, c: 4, side: P2 },
      ],
    });
    const tGap3 = detectUrgentThreats(gap3, P2).filter((x) => x.level === 'three');
    assert.ok(tGap3.some((x) => x.r === 4 && x.c === 4 && x.pattern === 'gapped3'), 'detects _●●_●_ gap');
  });

  await t.test('All 3 AI difficulties take winning 5, block opponent 4, spot forks/rainbow, and stay < 200ms', () => {
    // 1. Immediate winning 5 (via gapped 4 + rainbow)
    const winState = createGameState({
      size: 11,
      turn: P2,
      rainbows: [[5, 5]],
      stones: [
        { r: 5, c: 3, side: P2 },
        { r: 5, c: 4, side: P2 },
        { r: 5, c: 7, side: P2 },
        { r: 2, c: 2, side: P1 },
      ],
    });
    for (const diff of [1, 2, 3]) {
      const m = chooseAiMove(winState, diff);
      assert.deepEqual({ r: m.r, c: m.c }, { r: 5, c: 6 }, `diff ${diff} takes winning 5 with rainbow`);
    }

    // 2. Block opponent's gapped 4-in-a-row ●●●_●
    const blockState = createGameState({
      size: 11,
      turn: P2,
      stones: [
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 4, c: 6, side: P1 },
        { r: 7, c: 7, side: P2 },
        { r: 7, c: 8, side: P2 },
      ],
    });
    for (const diff of [1, 2, 3]) {
      const m = chooseAiMove(blockState, diff);
      assert.deepEqual({ r: m.r, c: m.c }, { r: 4, c: 5 }, `diff ${diff} blocks gapped 4`);
    }

    // 3. Spot double-three fork
    const forkState = createGameState({
      size: 11,
      turn: P2,
      stones: [
        { r: 5, c: 3, side: P2 },
        { r: 5, c: 4, side: P2 },
        { r: 3, c: 5, side: P2 },
        { r: 4, c: 5, side: P2 },
        { r: 1, c: 1, side: P1 },
        { r: 1, c: 9, side: P1 },
      ],
    });
    for (const diff of [1, 2, 3]) {
      const m = chooseAiMove(forkState, diff);
      assert.deepEqual({ r: m.r, c: m.c }, { r: 5, c: 5 }, `diff ${diff} spots double-three fork`);
    }

    // 3b. Priority rule: blocks opponent's existing open-3 BEFORE playing a non-forcing double-3!
    const urgentDefenseState = createGameState({
      size: 11,
      turn: P2,
      stones: [
        // P1 already has an open-3 on row 2: (2,4),(2,5),(2,6) -> must block (2,3) or (2,7)!
        { r: 2, c: 4, side: P1 },
        { r: 2, c: 5, side: P1 },
        { r: 2, c: 6, side: P1 },
        // P2 has a tempting non-forcing double-3 at (7,5)
        { r: 7, c: 3, side: P2 },
        { r: 7, c: 4, side: P2 },
        { r: 5, c: 5, side: P2 },
        { r: 6, c: 5, side: P2 },
      ],
    });
    for (const diff of [2, 3]) {
      const m = chooseAiMove(urgentDefenseState, diff);
      assert.ok(
        m.r === 2 && (m.c === 3 || m.c === 7),
        `diff ${diff} blocks P1 open-3 instead of non-forcing double-3 (got ${m.r},${m.c})`,
      );
    }

    // 3c. Priority rule: forcing 4-3 fork DOES beat blocking opponent's open-3!
    const forcing43State = createGameState({
      size: 11,
      turn: P2,
      stones: [
        // P1 has open-3 on row 1
        { r: 1, c: 4, side: P1 },
        { r: 1, c: 5, side: P1 },
        { r: 1, c: 6, side: P1 },
        // P2 at (7,5) forms a rush-4 along row 7 (blocked on left by P1 at (7,1)) + open-3 along col 5!
        { r: 7, c: 1, side: P1 },
        { r: 7, c: 2, side: P2 },
        { r: 7, c: 3, side: P2 },
        { r: 7, c: 4, side: P2 },
        { r: 5, c: 5, side: P2 },
        { r: 6, c: 5, side: P2 },
      ],
    });
    for (const diff of [2, 3]) {
      const m = chooseAiMove(forcing43State, diff);
      assert.deepEqual(
        { r: m.r, c: m.c },
        { r: 7, c: 5 },
        `diff ${diff} plays forcing 4-3 fork at (7,5) ahead of passive defense`,
      );
    }

    // 4. Performance check on populated 13x13 board (< 200ms for all difficulties, esp. diff 3 minimax)
    const mid13 = createGameState({
      size: 13,
      turn: P2,
      rainbows: [[6, 6]],
      stars: [[2, 6], [10, 6]],
      rocks: [[3, 3], [9, 9]],
      stones: [
        { r: 6, c: 5, side: P1 },
        { r: 5, c: 6, side: P2 },
        { r: 7, c: 5, side: P1 },
        { r: 6, c: 7, side: P2 },
        { r: 5, c: 5, side: P1 },
        { r: 7, c: 7, side: P2 },
        { r: 4, c: 6, side: P1 },
        { r: 8, c: 6, side: P2 },
      ],
    });
    for (const diff of [1, 2, 3]) {
      const t0 = performance.now();
      const move = chooseAiMove(mid13, diff);
      const elapsed = performance.now() - t0;
      assert.ok(move && Number.isInteger(move.r) && Number.isInteger(move.c));
      assert.ok(elapsed < 200, `diff ${diff} took ${elapsed.toFixed(1)}ms (must be < 200ms)`);
    }
  });

  await t.test('Boss power is fair, never destroys completed wins or player 4-in-a-row win spots, and is counterable', () => {
    const bossCfg = {
      id: 'honey_bear',
      name: '贪吃熊大王',
      emoji: '🐻',
      interval: 4,
      powerType: 'honey_rock',
    };

    // Never triggers after winner is decided
    const wonState = createGameState({
      size: 9,
      boss: bossCfg,
      stones: [
        { r: 4, c: 1, side: P1 },
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 4, c: 5, side: P1 },
      ],
    });
    assert.equal(applyBossPower(wonState, () => 0).triggered, false);

    // Never blocks P1's immediate winning 5-in-a-row point (4,5)
    const threatState = createGameState({
      size: 9,
      boss: bossCfg,
      energy: { 1: 3, 2: 0 },
      stones: [
        { r: 4, c: 1, side: P1 },
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 4, c: 0, side: P2 },
      ],
    });
    for (let sample = 0; sample < 20; sample++) {
      const res = applyBossPower(threatState, () => sample / 20);
      assert.equal(res.triggered, true);
      assert.notDeepEqual(res.target, { r: 4, c: 5 }, 'Boss must never cover P1 immediate winning point');
      // Boss obstacle is counterable with Bomb!
      const countered = useSkill(res.state, 'bomb', res.target);
      assert.equal(countered.ok, true);
      assert.equal(countered.state.board[res.target.r][res.target.c], EMPTY);
    }
  });

  await t.test('All 12 Adventure Stages across 4 worlds are valid, non-overlapping, and playable with AI + Boss powers', () => {
    assert.equal(ADVENTURE_WORLDS.length, 4);
    assert.equal(ADVENTURE_STAGES.length, 12);
    const bosses = ADVENTURE_STAGES.filter((s) => s.isBoss);
    assert.equal(bosses.length, 4);

    for (const stage of ADVENTURE_STAGES) {
      const seen = new Set();
      const checkCoords = (list, label) => {
        for (const item of list || []) {
          const r = item[0];
          const c = item[1];
          assert.ok(r >= 0 && r < stage.size && c >= 0 && c < stage.size, `Stage ${stage.id} ${label} in bounds`);
          const k = cellKey(r, c);
          assert.equal(seen.has(k), false, `Stage ${stage.id} duplicate terrain at ${k}`);
          seen.add(k);
        }
      };
      checkCoords(stage.rocks, 'rock');
      checkCoords(stage.stars, 'star');
      checkCoords(stage.rainbows, 'rainbow');
      checkCoords(stage.ice, 'ice');

      const initialState = createStageState(stage, 'fox');
      assert.equal(initialState.winner, null, `Stage ${stage.id} has no turn-0 winner`);
      assert.equal(initialState.magicEnabled, true);

      // Every declared sampleMove is legal on the starting board
      assert.ok(stage.sampleMoves.length >= 2, `Stage ${stage.id} has sampleMoves`);
      for (const sm of stage.sampleMoves) {
        assert.equal(
          placeStone(initialState, sm.r, sm.c).ok,
          true,
          `Stage ${stage.id} initial sampleMove (${sm.r},${sm.c}) playable`,
        );
      }

      // Play a live multi-turn sequence against stage AI (and verify Boss countdown & trigger on Boss stages)
      let st = initialState;
      const rounds = stage.isBoss ? 5 : 2;
      let bossTriggered = false;
      for (let round = 0; round < rounds && !st.winner && !st.isDraw; round++) {
        const preferred = stage.sampleMoves[round];
        let p1Move = preferred && placeStone(st, preferred.r, preferred.c).ok
          ? preferred
          : chooseAiMove(st, 2);
        assert.ok(p1Move, `Stage ${stage.id} round ${round} P1 move exists`);
        const p1Res = placeStone(st, p1Move.r, p1Move.c);
        assert.equal(p1Res.ok, true, `Stage ${stage.id} round ${round} P1 move legal`);
        st = p1Res.state;

        if (!st.winner && !st.isDraw && st.turn === P2) {
          const ai = chooseAiMove(st, stage.difficulty);
          assert.ok(ai, `Stage ${stage.id} round ${round} AI returns a legal move`);
          const aiRes = placeStone(st, ai.r, ai.c);
          assert.equal(aiRes.ok, true, `Stage ${stage.id} round ${round} AI move legal`);
          st = aiRes.state;

          if (stage.isBoss && !st.winner && st.bossCooldown === 0) {
            const bossRes = applyBossPower(st, () => 0.25);
            assert.equal(bossRes.triggered, true, `Stage ${stage.id} Boss triggers cleanly`);
            st = bossRes.state;
            assert.equal(st.bossCooldown, stage.boss.interval);
            bossTriggered = true;
          }
        }
      }
      if (stage.isBoss && !st.winner) {
        assert.equal(bossTriggered, true, `Stage ${stage.id} Boss ability fired within 5 rounds`);
      }
    }
  });

  await t.test('All 6 Interactive Lessons are 100% solvable via sampleMoves and reject wrong plays', () => {
    assert.equal(LESSONS.length, 6);

    for (const lesson of LESSONS) {
      let state = createLessonState(lesson, 'fox');
      assert.equal(state.winner, null, `Lesson ${lesson.id} starts unsolved`);
      assert.equal(evaluateLessonGoal(lesson, state).passed, false, `Lesson ${lesson.id} unsolved initially`);

      // Verify a deliberately off-target corner move does NOT pass
      const wrongRes = placeStone(state, 0, 0);
      if (wrongRes.ok) {
        assert.equal(
          evaluateLessonGoal(lesson, wrongRes.state).passed,
          false,
          `Lesson ${lesson.id} rejects wrong corner move`,
        );
      }

      // Replay canonical sampleMoves
      for (const step of lesson.sampleMoves) {
        if (step.type === 'skill') {
          const sRes = useSkill(state, step.skillId, step.target);
          assert.equal(sRes.ok, true, `Lesson ${lesson.id} skill ${step.skillId} succeeds`);
          state = sRes.state;
        } else {
          const pRes = placeStone(state, step.r, step.c);
          assert.equal(pRes.ok, true, `Lesson ${lesson.id} place (${step.r},${step.c}) succeeds`);
          state = pRes.state;
        }
      }

      const evalAfter = evaluateLessonGoal(lesson, state);
      assert.equal(evalAfter.passed, true, `Lesson ${lesson.id} (${lesson.title}) passes after sampleMoves: ${evalAfter.reason}`);

      // Extra check for Lesson 5 fork directions
      if (lesson.id === 5) {
        assert.ok(countThreatDirections(state, P1) >= 2, 'Lesson 5 creates >= 2 threat directions');
      }
      // Extra check for Lesson 6 rainbow + bomb victory
      if (lesson.id === 6) {
        assert.equal(state.winner, P1);
        assert.equal(state.lastMove.usedRainbowWin, true);
      }
    }
  });

  await t.test('undoMove, calculateStars, sanitizeProgress, BATTLE_MODES, HEROES, and voice-map.js contract', () => {
    // undoMove restores STAR, energy, board, ice, and increments undoCount
    const s0 = createGameState({
      size: 9,
      magicEnabled: true,
      energy: { 1: 2, 2: 0 },
      stars: [[4, 4]],
    });
    const afterPlace = placeStone(s0, 4, 4).state;
    assert.equal(afterPlace.board[4][4], P1);
    assert.equal(afterPlace.energy[P1], 5);

    const undone = undoMove(afterPlace);
    assert.equal(undone.ok, true);
    assert.equal(undone.state.board[4][4], STAR);
    assert.equal(undone.state.energy[P1], 2);
    assert.equal(undone.state.turn, P1);
    assert.equal(undone.state.undoCount, 1);

    // calculateStars
    assert.equal(calculateStars(10, 0), 3);
    assert.equal(calculateStars(20, 1), 2);
    assert.equal(calculateStars(35, 4), 1);

    // sanitizeProgress guards against malformed data
    const clean = sanitizeProgress({
      adventureStars: { '1': 3, '12': 2, '99': 3, '2': 9 },
      lessonsDone: [1, 6, 6, 0, 99, 'bad'],
      heroId: 'unknown',
      battleWins: -5,
      battleLosses: 4.9,
      threatHints: false,
      muted: 1,
    });
    assert.deepEqual(clean.adventureStars, { '1': 3, '12': 2 });
    assert.deepEqual(clean.lessonsDone, [1, 6]);
    assert.equal(clean.heroId, 'fox');
    assert.equal(clean.battleWins, 0);
    assert.equal(clean.battleLosses, 4);
    assert.equal(clean.threatHints, false);
    assert.equal(clean.muted, true);

    // HEROES & SKILLS & BATTLE_MODES
    assert.equal(Object.keys(HEROES).length, 4);
    assert.equal(Object.keys(SKILLS).length, 4);
    assert.equal(BATTLE_MODES.magic.magicEnabled, true);
    assert.equal(BATTLE_MODES.classic.magicEnabled, false);
    const classic13 = createBattleState({ ruleset: 'classic', size: 13, heroId: 'panda' });
    assert.equal(classic13.size, 13);
    assert.equal(classic13.magicEnabled, false);
    assert.equal(classic13.heroId, 'panda');

    // voice-map.js contract: VOICE_MAP object + 12 unique Mandarin VOICE_SCRIPTS
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null);
    assert.equal(VOICE_SCRIPTS.length, 12);
    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 6);
      assert.equal(keys.has(item.key), false, `duplicate voice key ${item.key}`);
      keys.add(item.key);
    }
  });
});
