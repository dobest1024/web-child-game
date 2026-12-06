import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLS,
  ROWS,
  RED,
  BLUE,
  ANIMALS,
  DENS,
  TRAPS,
  isRiver,
  getDenOwner,
  getTrapOwner,
  getTerrain,
  createInitialState,
  createCustomState,
  canCapture,
  getPieceLegalMoves,
  getLegalMoves,
  applyMove,
  getGameStatus,
  chooseAiMove,
  sanitizeProgress,
} from '../engine.js';
import { LESSONS, createLessonState, evaluateLessonMove } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Jungle Chess Engine - Board Geometry, Rules, AI, Lessons & Voice Contract', async (t) => {
  await t.test('defines authentic 7x9 board, two 2x3 rivers, dens, traps, and 16 starting pieces', () => {
    assert.equal(COLS, 7);
    assert.equal(ROWS, 9);

    let riverCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const expectedRiver = r >= 3 && r <= 5 && ((c >= 1 && c <= 2) || (c >= 4 && c <= 5));
        assert.equal(isRiver(r, c), expectedRiver, `River mismatch at (${r},${c})`);
        if (expectedRiver) riverCount++;
      }
    }
    assert.equal(riverCount, 12);

    assert.equal(getDenOwner(0, 3), BLUE);
    assert.equal(getDenOwner(8, 3), RED);
    assert.equal(getDenOwner(4, 3), null);

    assert.deepEqual(
      TRAPS[BLUE].map((p) => `${p.r},${p.c}`),
      ['0,2', '0,4', '1,3'],
    );
    assert.deepEqual(
      TRAPS[RED].map((p) => `${p.r},${p.c}`),
      ['8,2', '8,4', '7,3'],
    );
    assert.equal(getTrapOwner(1, 3), BLUE);
    assert.equal(getTrapOwner(7, 3), RED);
    assert.equal(getTerrain(4, 1).type, 'river');
    assert.equal(getTerrain(0, 3).type, 'den');
    assert.equal(getTerrain(8, 2).type, 'trap');
    assert.equal(getTerrain(4, 3).type, 'land');

    const state = createInitialState();
    assert.equal(state.turn, RED);
    const redRanks = [];
    const blueRanks = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = state.board[r][c];
        if (!p) continue;
        if (p.side === RED) {
          assert.ok(r >= 6 && r <= 8, `Red piece should start in rows 6..8, got row ${r}`);
          redRanks.push(p.rank);
        } else {
          assert.ok(r >= 0 && r <= 2, `Blue piece should start in rows 0..2, got row ${r}`);
          blueRanks.push(p.rank);
        }
      }
    }
    assert.deepEqual(redRanks.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(blueRanks.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(Object.keys(ANIMALS).length, 8);
  });

  await t.test('enforces food-chain hierarchy, same-rank capture, and forbids entering own den', () => {
    // 强吃弱、同级互吃、弱不能吃强
    for (let a = 2; a <= 8; a++) {
      for (let d = 1; d <= 8; d++) {
        if (a === 8 && d === 1) continue; // 象不能吃鼠在下面专项测
        const expected = a >= d;
        assert.equal(
          canCapture({ side: RED, rank: a }, { side: BLUE, rank: d }, 4, 3, 5, 3),
          expected,
          `Rank ${a} vs ${d} expected ${expected}`,
        );
      }
    }

    // 不能吃己方棋子
    assert.equal(canCapture({ side: RED, rank: 8 }, { side: RED, rank: 2 }, 4, 3, 5, 3), false);

    // 不能进入己方兽穴
    const state = createCustomState([
      { r: 8, c: 2, side: RED, rank: 5 },
      { r: 0, c: 2, side: BLUE, rank: 5 },
    ], RED);
    const redMoves = getPieceLegalMoves(state, 8, 2);
    assert.equal(redMoves.some((m) => m.to.r === 8 && m.to.c === 3), false);
    assert.equal(applyMove(state, { from: { r: 8, c: 2 }, to: { r: 8, c: 3 } }), null);

    const blueState = { ...state, turn: BLUE };
    const blueMoves = getPieceLegalMoves(blueState, 0, 2);
    assert.equal(blueMoves.some((m) => m.to.r === 0 && m.to.c === 3), false);
  });

  await t.test('enforces Rat eats Elephant and Elephant CANNOT eat Rat on land', () => {
    const state = createCustomState([
      { r: 4, c: 3, side: RED, rank: 1 },  // 红鼠
      { r: 3, c: 3, side: BLUE, rank: 8 }, // 蓝象
    ], RED);

    // 陆地鼠可以吃陆地象
    const ratMoves = getPieceLegalMoves(state, 4, 3);
    const eatElephant = ratMoves.find((m) => m.to.r === 3 && m.to.c === 3);
    assert.ok(eatElephant, 'Land Rat must be able to capture Land Elephant');
    assert.equal(eatElephant.ratKillsElephant, true);

    // 陆地象绝对不能吃陆地鼠
    const blueTurn = { ...state, turn: BLUE };
    const eleMoves = getPieceLegalMoves(blueTurn, 3, 3);
    assert.equal(
      eleMoves.some((m) => m.to.r === 4 && m.to.c === 3),
      false,
      'Land Elephant must NOT capture Land Rat',
    );
  });

  await t.test('enforces river entry (Rat only) and water-vs-land capture restrictions', () => {
    // 只有小鼠可以进河，其他动物不行
    const bankState = createCustomState([
      { r: 6, c: 1, side: RED, rank: 1 }, // 鼠
      { r: 6, c: 2, side: RED, rank: 8 }, // 象
      { r: 6, c: 4, side: RED, rank: 5 }, // 豹
      { r: 6, c: 5, side: RED, rank: 3 }, // 狗
      { r: 1, c: 1, side: BLUE, rank: 2 },
    ], RED);

    assert.equal(
      getPieceLegalMoves(bankState, 6, 1).some((m) => m.to.r === 5 && m.to.c === 1 && m.intoWater),
      true,
      'Rat must be able to enter river',
    );
    assert.equal(
      getPieceLegalMoves(bankState, 6, 2).some((m) => isRiver(m.to.r, m.to.c)),
      false,
      'Elephant cannot enter river',
    );
    assert.equal(
      getPieceLegalMoves(bankState, 6, 4).some((m) => isRiver(m.to.r, m.to.c)),
      false,
      'Leopard cannot enter river',
    );
    assert.equal(
      getPieceLegalMoves(bankState, 6, 5).some((m) => isRiver(m.to.r, m.to.c)),
      false,
      'Dog cannot enter river',
    );

    // 河中鼠不能直接吃岸上象，也不能吃岸上鼠；岸上鼠不能吃河中鼠；但河中鼠可以吃河中鼠！
    const waterState = createCustomState([
      { r: 4, c: 2, side: RED, rank: 1 },  // 河中红鼠
      { r: 4, c: 3, side: BLUE, rank: 8 }, // 岸上蓝象
      { r: 3, c: 2, side: BLUE, rank: 1 }, // 河中蓝鼠
      { r: 5, c: 2, side: RED, rank: 1 },  // 河中另一只（换成空位用下面独立局面测）
    ], RED);

    const redRiverMoves = getPieceLegalMoves(waterState, 4, 2);
    assert.equal(
      redRiverMoves.some((m) => m.to.r === 4 && m.to.c === 3),
      false,
      'Rat in river CANNOT capture Elephant on land',
    );
    assert.equal(
      redRiverMoves.some((m) => m.to.r === 3 && m.to.c === 2 && m.captured?.rank === 1),
      true,
      'Rat in river CAN capture enemy Rat in river',
    );

    // 岸上鼠 vs 河中鼠 互不能跨水陆吃子，但河中鼠可以爬上空岸
    const shoreVsRiver = createCustomState([
      { r: 4, c: 2, side: RED, rank: 1 },  // 河中红鼠
      { r: 4, c: 3, side: BLUE, rank: 1 }, // 岸上蓝鼠
    ], RED);
    assert.equal(
      getPieceLegalMoves(shoreVsRiver, 4, 2).some((m) => m.to.r === 4 && m.to.c === 3),
      false,
      'Rat in river cannot capture Rat on land',
    );
    assert.equal(
      getPieceLegalMoves({ ...shoreVsRiver, turn: BLUE }, 4, 3).some((m) => m.to.r === 4 && m.to.c === 2),
      false,
      'Rat on land cannot capture Rat in river',
    );

    // 河中鼠可以登上空岸
    const climbOut = createCustomState([
      { r: 5, c: 1, side: RED, rank: 1 },
      { r: 1, c: 1, side: BLUE, rank: 4 },
    ], RED);
    assert.equal(
      getPieceLegalMoves(climbOut, 5, 1).some((m) => m.to.r === 6 && m.to.c === 1 && m.outOfWater),
      true,
      'Rat in river can climb onto empty land',
    );
  });

  await t.test('enforces Lion & Tiger horizontal/vertical river jumps and Rat blocking', () => {
    // 纵向跳河 + 横向跳河
    const jumpState = createCustomState([
      { r: 6, c: 1, side: RED, rank: 6 },  // 红虎（纵向准备跳）
      { r: 2, c: 1, side: BLUE, rank: 5 }, // 蓝豹（对岸可被虎吃）
      { r: 4, c: 0, side: RED, rank: 7 },  // 红狮（横向准备跳）
      { r: 4, c: 3, side: BLUE, rank: 8 }, // 蓝象（狮子打不过大象，不能跳吃）
      { r: 4, c: 6, side: BLUE, rank: 4 }, // 蓝狼
    ], RED);

    const tigerMoves = getPieceLegalMoves(jumpState, 6, 1);
    const vJump = tigerMoves.find((m) => m.to.r === 2 && m.to.c === 1);
    assert.ok(vJump && vJump.isJump && vJump.jumpedTiles.length === 3 && vJump.captured?.rank === 5);

    // 红狮在 (4,0) 横向跳向 (4,3) 遇到蓝象(8)，吃不动所以不合法
    const lionMoves = getPieceLegalMoves(jumpState, 4, 0);
    assert.equal(lionMoves.some((m) => m.to.r === 4 && m.to.c === 3), false);

    // 红狮移到 (4,3) 向右跳到 (4,6) 吃蓝狼(4) 合法
    const hJumpState = createCustomState([
      { r: 4, c: 3, side: RED, rank: 7 },
      { r: 4, c: 6, side: BLUE, rank: 4 },
    ], RED);
    const hJump = getPieceLegalMoves(hJumpState, 4, 3).find((m) => m.to.r === 4 && m.to.c === 6);
    assert.ok(hJump && hJump.isJump && hJump.jumpedTiles.length === 2 && hJump.captured?.rank === 4);

    // 河中只要有任何一方的小鼠（红鼠或蓝鼠），就彻底挡住跳河！
    const blockedByEnemyRat = createCustomState([
      { r: 6, c: 1, side: RED, rank: 6 },
      { r: 4, c: 1, side: BLUE, rank: 1 }, // 敌方鼠挡道
      { r: 2, c: 1, side: BLUE, rank: 5 },
    ], RED);
    assert.equal(
      getPieceLegalMoves(blockedByEnemyRat, 6, 1).some((m) => m.isJump),
      false,
      'Enemy Rat in river must block Tiger jump',
    );

    const blockedByFriendlyRat = createCustomState([
      { r: 4, c: 3, side: RED, rank: 7 },
      { r: 4, c: 5, side: RED, rank: 1 },  // 己方鼠挡在右河道，同样不能向右跳！
      { r: 4, c: 6, side: BLUE, rank: 4 },
    ], RED);
    const lionBlockedMoves = getPieceLegalMoves(blockedByFriendlyRat, 4, 3);
    assert.equal(
      lionBlockedMoves.some((m) => m.to.r === 4 && m.to.c === 6),
      false,
      'Friendly Rat in right river must block Lion jump to (4,6)',
    );
    assert.equal(
      lionBlockedMoves.some((m) => m.isJump && m.to.r === 4 && m.to.c === 0),
      true,
      'Unblocked left river jump to (4,0) remains legal',
    );
  });

  await t.test('enforces trap weakening for enemy pieces and preserves strength in own trap', () => {
    // 蓝象踩进红方陷阱 (7,3)，红猫(2)可吃之；蓝鼠踩进红方陷阱 (8,2)，红象(8)也能吃之！
    const trapState = createCustomState([
      { r: 7, c: 3, side: BLUE, rank: 8 }, // 蓝象在红陷阱
      { r: 7, c: 2, side: RED, rank: 2 },  // 红猫
      { r: 8, c: 2, side: BLUE, rank: 1 }, // 蓝鼠在红陷阱
      { r: 8, c: 1, side: RED, rank: 8 },  // 红象
    ], RED);

    const catKillEle = getPieceLegalMoves(trapState, 7, 2).find((m) => m.to.r === 7 && m.to.c === 3);
    assert.ok(catKillEle && catKillEle.trapCapture === true);

    const eleKillTrappedRat = getPieceLegalMoves(trapState, 8, 1).find((m) => m.to.r === 8 && m.to.c === 2);
    assert.ok(eleKillTrappedRat && eleKillTrappedRat.trapCapture === true);

    // 蓝象站在蓝方自家陷阱 (1,3) 时不会变弱，红猫(2)吃不动它！
    const ownTrapState = createCustomState([
      { r: 1, c: 3, side: BLUE, rank: 8 }, // 蓝象在蓝陷阱（自己家）
      { r: 2, c: 3, side: RED, rank: 2 },  // 红猫
    ], RED);
    assert.equal(
      getPieceLegalMoves(ownTrapState, 2, 3).some((m) => m.to.r === 1 && m.to.c === 3),
      false,
      'Piece inside its own trap must NOT be weakened',
    );
  });

  await t.test('applyMove is pure/immutable and getGameStatus detects den, elimination, and no_moves victories', () => {
    const state = createCustomState([
      { r: 1, c: 3, side: RED, rank: 4 },
      { r: 2, c: 6, side: BLUE, rank: 8 },
    ], RED);

    const snapshot = JSON.stringify(state);
    const afterDen = applyMove(state, { from: { r: 1, c: 3 }, to: { r: 0, c: 3 } });
    assert.ok(afterDen);
    assert.equal(JSON.stringify(state), snapshot, 'applyMove must not mutate original state');
    assert.deepEqual(getGameStatus(afterDen), { over: true, winner: RED, reason: 'den' });

    // 蓝方攻占红方兽穴
    const blueDenSetup = createCustomState([
      { r: 7, c: 3, side: BLUE, rank: 2 },
      { r: 2, c: 0, side: RED, rank: 8 },
    ], BLUE);
    const afterBlueDen = applyMove(blueDenSetup, { from: { r: 7, c: 3 }, to: { r: 8, c: 3 } });
    assert.deepEqual(getGameStatus(afterBlueDen), { over: true, winner: BLUE, reason: 'den' });

    // 消灭全部敌方动物
    const elimSetup = createCustomState([
      { r: 5, c: 3, side: RED, rank: 7 },
      { r: 4, c: 3, side: BLUE, rank: 3 },
    ], RED);
    const afterElim = applyMove(elimSetup, { from: { r: 5, c: 3 }, to: { r: 4, c: 3 } });
    assert.deepEqual(getGameStatus(afterElim), { over: true, winner: RED, reason: 'eliminated' });

    // 无合法棋步判负（红猫被困在角落 (8,0)，两面强敌封死）
    const trappedSetup = createCustomState([
      { r: 8, c: 0, side: RED, rank: 2 },
      { r: 7, c: 0, side: BLUE, rank: 8 },
      { r: 8, c: 1, side: BLUE, rank: 7 },
    ], RED);
    assert.equal(getLegalMoves(trappedSetup, RED).length, 0);
    assert.deepEqual(getGameStatus(trappedSetup), { over: true, winner: BLUE, reason: 'no_moves' });
  });

  await t.test('all 3 AI difficulties return legal moves, take winning den capture, and level 3 finishes < 150ms', () => {
    const startState = createInitialState();
    for (const diff of [1, 2, 3]) {
      const t0 = performance.now();
      const move = chooseAiMove(startState, diff);
      const elapsed = performance.now() - t0;
      assert.ok(move, `AI level ${diff} should return a move`);
      const applied = applyMove(startState, move);
      assert.ok(applied, `AI level ${diff} move must be strictly legal`);
      if (diff === 3) {
        assert.ok(elapsed < 150, `Level 3 AI took ${elapsed.toFixed(1)}ms, expected < 150ms`);
      }
    }

    // 所有难度看到一步进对方兽穴必拿下！
    const denWinState = createCustomState([
      { r: 7, c: 3, side: BLUE, rank: 3 },
      { r: 2, c: 0, side: BLUE, rank: 7 },
      { r: 5, c: 3, side: RED, rank: 8 },
    ], BLUE);
    for (const diff of [1, 2, 3]) {
      const move = chooseAiMove(denWinState, diff);
      assert.deepEqual(move.from, { r: 7, c: 3 });
      assert.deepEqual(move.to, { r: 8, c: 3 });
      assert.equal(move.winsDen, true);
    }

    // 难度 2 & 3 面对红方虎步步逼近蓝兽穴时能做出防守吃子（蓝猫在 (1,2) 吃掉陷阱 (1,3) 的红象）
    const defendTrapState = createCustomState([
      { r: 1, c: 3, side: RED, rank: 8 },  // 红象站在蓝陷阱里，下一步必进蓝兽穴！
      { r: 1, c: 2, side: BLUE, rank: 2 }, // 蓝猫可立即陷阱反杀红象
      { r: 5, c: 6, side: BLUE, rank: 6 },
      { r: 6, c: 6, side: RED, rank: 3 },
    ], BLUE);
    for (const diff of [2, 3]) {
      const move = chooseAiMove(defendTrapState, diff);
      assert.deepEqual(move.from, { r: 1, c: 2 }, `Level ${diff} should save den via trap capture`);
      assert.deepEqual(move.to, { r: 1, c: 3 });
    }

    // 高手 AI 在复杂中局（多跳河与多吃子分支）也必须在 150ms 内返回合法走法
    const midGameState = createCustomState([
      { r: 2, c: 1, side: BLUE, rank: 7 },
      { r: 2, c: 4, side: BLUE, rank: 6 },
      { r: 2, c: 6, side: BLUE, rank: 8 },
      { r: 3, c: 0, side: BLUE, rank: 5 },
      { r: 4, c: 3, side: BLUE, rank: 4 },
      { r: 1, c: 2, side: BLUE, rank: 3 },
      { r: 1, c: 4, side: BLUE, rank: 2 },
      { r: 3, c: 2, side: BLUE, rank: 1 },
      { r: 6, c: 1, side: RED, rank: 6 },
      { r: 6, c: 4, side: RED, rank: 7 },
      { r: 6, c: 0, side: RED, rank: 8 },
      { r: 5, c: 6, side: RED, rank: 5 },
      { r: 5, c: 3, side: RED, rank: 4 },
      { r: 7, c: 5, side: RED, rank: 3 },
      { r: 7, c: 1, side: RED, rank: 2 },
      { r: 5, c: 4, side: RED, rank: 1 },
    ], BLUE);
    const tMid0 = performance.now();
    const midMove = chooseAiMove(midGameState, 3);
    const midElapsed = performance.now() - tMid0;
    assert.ok(midMove && applyMove(midGameState, midMove), 'Level 3 mid-game move must be legal');
    assert.ok(midElapsed < 150, `Level 3 mid-game AI took ${midElapsed.toFixed(1)}ms, expected < 150ms`);
  });

  await t.test('all 7 interactive lessons are complete, valid, and 100% solvable via sampleMoves', () => {
    assert.equal(LESSONS.length, 7);
    const seenIds = new Set();

    for (const lesson of LESSONS) {
      assert.ok(!seenIds.has(lesson.id), `Duplicate lesson id ${lesson.id}`);
      seenIds.add(lesson.id);
      assert.ok(lesson.title && lesson.prompt && lesson.hint && lesson.explain);
      assert.ok(Array.isArray(lesson.sampleMoves) && lesson.sampleMoves.length >= 1);

      let state = createLessonState(lesson);
      assert.equal(getGameStatus(state).over, false, `Lesson ${lesson.id} should not start already over`);

      // 第 5 关专项验证：小鼠阻截前蓝虎确实可以跳河吃红狗！
      if (lesson.id === 5) {
        const beforeTigerMoves = getPieceLegalMoves(state, 2, 2);
        assert.equal(
          beforeTigerMoves.some((m) => m.isJump && m.to.r === 6 && m.to.c === 2),
          true,
          'Lesson 5: Blue Tiger must threaten river jump onto Red Dog before Rat blocks',
        );
      }

      let lastEval = null;
      for (const sm of lesson.sampleMoves) {
        const legal = getLegalMoves(state, state.turn);
        const match = legal.find(
          (m) => m.from.r === sm.from.r && m.from.c === sm.from.c && m.to.r === sm.to.r && m.to.c === sm.to.c,
        );
        assert.ok(match, `Lesson ${lesson.id} sampleMove (${sm.from.r},${sm.from.c})->(${sm.to.r},${sm.to.c}) must be legal`);
        const nextState = applyMove(state, match);
        assert.ok(nextState);
        lastEval = evaluateLessonMove(state, nextState, match, lesson);
        state = nextState;
      }

      assert.equal(
        lastEval?.solved,
        true,
        `Lesson ${lesson.id} (${lesson.title}) must solve on sampleMoves, got: ${lastEval?.feedback}`,
      );
    }
  });

  await t.test('sanitizeProgress enforces bounds and voice-map meets contract', () => {
    assert.deepEqual(sanitizeProgress(null, 7), {
      completedLessons: [],
      aiWins: 0,
      aiLosses: 0,
      pvpGames: 0,
    });
    assert.deepEqual(sanitizeProgress('corrupt', 7), {
      completedLessons: [],
      aiWins: 0,
      aiLosses: 0,
      pvpGames: 0,
    });
    assert.deepEqual(
      sanitizeProgress(
        {
          completedLessons: [3, 1, 7, 3, 0, 8, -1, 'bad', 2.5, 5],
          aiWins: 4.9,
          aiLosses: -2,
          pvpGames: Number.NaN,
        },
        7,
      ),
      {
        completedLessons: [1, 3, 5, 7],
        aiWins: 4,
        aiLosses: 0,
        pvpGames: 0,
      },
    );

    // voice-map contract
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);
    const keys = new Set(VOICE_SCRIPTS.map((s) => s.key));
    assert.equal(keys.size, 12);
    for (const required of [
      'welcome',
      'rat_beats_elephant',
      'river_jump',
      'trap_capture',
      'den_victory',
      'hint',
      'red_win',
      'blue_win',
    ]) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.text === 'string' && item.text.length >= 10);
    }
  });
});
