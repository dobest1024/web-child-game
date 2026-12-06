import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE,
  EMPTY,
  BLACK,
  WHITE,
  createEmptyBoard,
  createGameState,
  getGroup,
  playMove,
  passTurn,
  scoreBoard,
  isTrueEye,
  chooseAiMove,
  isLegalMove,
  sanitizeProgress,
} from '../engine.js';
import { LESSONS, createLessonState, stepLesson } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function boardFromLines(lines) {
  const board = createEmptyBoard(SIZE);
  for (let r = 0; r < lines.length; r++) {
    const row = lines[r].replace(/\s+/g, '');
    for (let c = 0; c < row.length; c++) {
      if (row[c] === 'B') board[r][c] = BLACK;
      else if (row[c] === 'W') board[r][c] = WHITE;
    }
  }
  return board;
}

test('Weiqi Academy 9x9 Go Engine, AI & Interactive Lessons', async (t) => {
  await t.test('getGroup counts exact unique liberties on center, edge, corner, and connected chains', () => {
    const board = createEmptyBoard();
    // Center single stone: 4 liberties
    board[4][4] = BLACK;
    const center = getGroup(board, 4, 4);
    assert.equal(center.color, BLACK);
    assert.equal(center.stones.length, 1);
    assert.equal(center.liberties.length, 4);

    // Corner stone: 2 liberties
    board[0][0] = WHITE;
    assert.equal(getGroup(board, 0, 0).liberties.length, 2);

    // Edge stone: 3 liberties
    board[0][4] = WHITE;
    assert.equal(getGroup(board, 0, 4).liberties.length, 3);

    // 2x2 Black square in center shares liberties without double-counting: 8 unique liberties
    board[4][5] = BLACK;
    board[5][4] = BLACK;
    board[5][5] = BLACK;
    const block = getGroup(board, 4, 4);
    assert.equal(block.stones.length, 4);
    assert.equal(block.liberties.length, 8);

    // Empty or out-of-bounds returns null
    assert.equal(getGroup(board, 8, 8), null);
    assert.equal(getGroup(board, -1, 0), null);
  });

  await t.test('playMove handles single and multi-stone captures and updates capture counts', () => {
    // Capture a 2-stone White chain on the corner (0,0)-(0,1)
    const board = createEmptyBoard();
    board[0][0] = WHITE;
    board[0][1] = WHITE;
    board[1][0] = BLACK;
    board[1][1] = BLACK;
    // White has 1 liberty at (0,2)
    let state = createGameState({ board, turn: BLACK, mode: 'capture', captureTarget: 3 });
    assert.equal(getGroup(state.board, 0, 0).liberties.length, 1);

    const res = playMove(state, 0, 2);
    assert.equal(res.ok, true);
    assert.equal(res.captured.length, 2);
    assert.equal(res.state.board[0][0], EMPTY);
    assert.equal(res.state.board[0][1], EMPTY);
    assert.equal(res.state.board[0][2], BLACK);
    assert.equal(res.state.captures[BLACK], 2);
    assert.equal(res.state.gameOver, false);

    // Capturing 1 more stone reaches target=3 and ends Capture Go game
    const b2 = res.state.board;
    b2[8][8] = WHITE;
    b2[7][8] = BLACK;
    const state2 = createGameState({
      board: b2,
      turn: BLACK,
      captures: res.state.captures,
      mode: 'capture',
      captureTarget: 3,
    });
    const winRes = playMove(state2, 8, 7);
    assert.equal(winRes.ok, true);
    assert.equal(winRes.captured.length, 1);
    assert.equal(winRes.state.captures[BLACK], 3);
    assert.equal(winRes.state.gameOver, true);
    assert.equal(winRes.state.winner, BLACK);
    assert.equal(winRes.state.winReason, 'capture');
  });

  await t.test('playMove enforces suicide prohibition (禁着点) unless capturing opponent stones', () => {
    // White encloses corner (0,0) with (0,1) and (1,0), leaving outside liberties
    const board = createEmptyBoard();
    board[0][1] = WHITE;
    board[1][0] = WHITE;
    const state = createGameState({ board, turn: BLACK });

    const suicideRes = playMove(state, 0, 0);
    assert.equal(suicideRes.ok, false);
    assert.equal(suicideRes.reason, 'suicide');

    // Now surround White (0,1) so its ONLY remaining liberty is (0,0):
    // Black playing (0,0) captures White (0,1), so it is LEGAL!
    board[0][2] = BLACK;
    board[1][1] = BLACK;
    const captureState = createGameState({ board, turn: BLACK });
    const legalCapture = playMove(captureState, 0, 0);
    assert.equal(legalCapture.ok, true);
    assert.equal(legalCapture.captured.length, 1);
    assert.equal(legalCapture.state.board[0][1], EMPTY);
    assert.equal(legalCapture.state.board[0][0], BLACK);
  });

  await t.test('playMove enforces Simple Ko rule (打劫禁手) and clears Ko after intervening move', () => {
    // Classic Ko shape in center:
    //   . B W .
    //   B . B W   -> White to play at (1,1)? Let's set Black to capture White at (1,2)
    //     c0 c1 c2 c3
    // r0:  .  B  W  .
    // r1:  B  W  .  W   -> Black plays (1,2) to capture White (1,1)
    // r2:  .  B  W  .
    const board = createEmptyBoard();
    board[0][1] = BLACK;
    board[1][0] = BLACK;
    board[2][1] = BLACK;
    board[1][1] = WHITE; // has 1 liberty at (1,2)
    board[0][2] = WHITE;
    board[1][3] = WHITE;
    board[2][2] = WHITE;

    const s0 = createGameState({ board, turn: BLACK });
    const r1 = playMove(s0, 1, 2);
    assert.equal(r1.ok, true);
    assert.equal(r1.captured.length, 1);
    assert.deepEqual(r1.state.koPoint, { r: 1, c: 1 });

    // Immediate recapture by White at (1,1) MUST be rejected as Simple Ko!
    const illegalKo = playMove(r1.state, 1, 1);
    assert.equal(illegalKo.ok, false);
    assert.equal(illegalKo.reason, 'ko');

    // White plays a Ko threat elsewhere (8,8), Black responds elsewhere (8,7)
    const r2 = playMove(r1.state, 8, 8);
    assert.equal(r2.ok, true);
    assert.equal(r2.state.koPoint, null);

    const r3 = playMove(r2.state, 8, 7);
    assert.equal(r3.ok, true);

    // Now White CAN legally recapture at (1,1)!
    const legalRecapture = playMove(r3.state, 1, 1);
    assert.equal(legalRecapture.ok, true);
    assert.equal(legalRecapture.captured.length, 1);
    assert.deepEqual(legalRecapture.state.koPoint, { r: 1, c: 2 });
  });

  await t.test('passTurn tracks consecutive passes and scores standard game after 2 passes', () => {
    const board = createEmptyBoard();
    // Black owns top-left corner 2x2 territory (0,0),(0,1),(1,0),(1,1)
    board[0][2] = BLACK;
    board[1][2] = BLACK;
    board[2][0] = BLACK;
    board[2][1] = BLACK;
    board[2][2] = BLACK;

    const s0 = createGameState({ board, turn: BLACK, mode: 'standard', komi: 5.5 });
    const p1 = passTurn(s0);
    assert.equal(p1.ok, true);
    assert.equal(p1.state.consecutivePasses, 1);
    assert.equal(p1.state.gameOver, false);
    assert.equal(p1.state.turn, WHITE);

    const p2 = passTurn(p1.state);
    assert.equal(p2.ok, true);
    assert.equal(p2.state.consecutivePasses, 2);
    assert.equal(p2.state.gameOver, true);
    assert.ok(p2.score);
    assert.equal(p2.score.blackStones, 5);
    assert.equal(p2.score.blackTerritory, 76); // entire empty board touches only Black!
    assert.equal(p2.score.blackTotal, 81);
    assert.equal(p2.score.whiteTotal, 5.5);
    assert.equal(p2.state.winner, BLACK);
  });

  await t.test('scoreBoard computes strict Chinese area scoring with dame exclusion and komi', () => {
    // Split 9x9 board vertically: Black wall on col 2 (owns cols 0-1), White wall on col 6 (owns cols 7-8),
    // middle cols 3-5 touch BOTH Black & White -> dame (0 points for either!)
    const board = createEmptyBoard();
    for (let r = 0; r < SIZE; r++) {
      board[r][2] = BLACK;
      board[r][6] = WHITE;
    }

    const score = scoreBoard(board, 5.5);
    assert.equal(score.blackStones, 9);
    assert.equal(score.whiteStones, 9);
    assert.equal(score.blackTerritory, 18); // 9 rows x 2 cols
    assert.equal(score.whiteTerritory, 18); // 9 rows x 2 cols
    assert.equal(score.blackTotal, 27);
    assert.equal(score.whiteTotal, 32.5);
    assert.equal(score.winner, WHITE);

    // Check territoryMap labels strictly
    assert.equal(score.territoryMap[0][0], BLACK);
    assert.equal(score.territoryMap[4][4], EMPTY); // dame!
    assert.equal(score.territoryMap[8][8], WHITE);

    // Empty board has 0 territory for both sides; White wins by komi
    const emptyScore = scoreBoard(createEmptyBoard(), 5.5);
    assert.equal(emptyScore.blackTerritory, 0);
    assert.equal(emptyScore.whiteTerritory, 0);
    assert.equal(emptyScore.blackTotal, 0);
    assert.equal(emptyScore.whiteTotal, 5.5);
    assert.equal(emptyScore.winner, WHITE);
  });

  await t.test('Battle AI captures immediate atari, saves own atari on diff 2, and avoids filling true eyes', () => {
    // 1. Capture immediate atari (both diff 1 and diff 2)
    const capBoard = createEmptyBoard();
    capBoard[4][4] = BLACK;
    capBoard[3][4] = WHITE;
    capBoard[5][4] = WHITE;
    capBoard[4][3] = WHITE; // Black (4,4) has 1 liberty at (4,5)

    for (const diff of [1, 2]) {
      for (const mode of ['capture', 'standard']) {
        const s = createGameState({ board: capBoard, turn: WHITE, mode });
        const move = chooseAiMove(s, diff, mode);
        assert.deepEqual(move, { r: 4, c: 5 }, `AI diff ${diff} in ${mode} should capture atari at (4,5)`);
        assert.equal(isLegalMove(s, move.r, move.c), true);
      }
    }

    // 2. Save own 1-liberty atari group on diff 2
    const saveBoard = createEmptyBoard();
    saveBoard[4][4] = WHITE;
    saveBoard[4][3] = BLACK;
    saveBoard[3][4] = BLACK;
    saveBoard[5][4] = BLACK;
    // Friendly White stones nearby to connect into high liberties
    saveBoard[4][6] = WHITE;
    saveBoard[3][6] = WHITE;
    saveBoard[5][6] = WHITE;
    const saveState = createGameState({ board: saveBoard, turn: WHITE, mode: 'capture' });
    const saveMove = chooseAiMove(saveState, 2, 'capture');
    assert.deepEqual(saveMove, { r: 4, c: 5 }, 'AI diff 2 should save its own atari group at (4,5)');

    // 3. True eye detection and AI avoiding filling its own true eyes
    const eyeBoard = boardFromLines([
      'W.W.WWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
      'WWWWWWWWW',
    ]);
    assert.equal(isTrueEye(eyeBoard, 0, 1, WHITE), true);
    assert.equal(isTrueEye(eyeBoard, 0, 3, WHITE), true);
    const eyeState = createGameState({ board: eyeBoard, turn: WHITE, mode: 'standard' });
    const eyeMove = chooseAiMove(eyeState, 2, 'standard');
    assert.equal(eyeMove, null, 'AI should PASS rather than fill its own true eyes');

    // 4. Full AI-vs-AI simulation in Capture Go & Standard Go verifies all moves are legal & safe
    let capState = createGameState({ mode: 'capture', captureTarget: 3 });
    for (let ply = 0; ply < 90 && !capState.gameOver; ply++) {
      const diff = capState.turn === BLACK ? 2 : 1;
      const mv = chooseAiMove(capState, diff, 'capture');
      if (!mv) {
        const pr = passTurn(capState);
        assert.equal(pr.ok, true);
        capState = pr.state;
      } else {
        const mr = playMove(capState, mv.r, mv.c);
        assert.equal(mr.ok, true, `Capture AI produced illegal move (${mv.r},${mv.c}): ${mr.reason}`);
        capState = mr.state;
      }
    }

    let stdState = createGameState({ mode: 'standard', komi: 5.5 });
    for (let ply = 0; ply < 40 && !stdState.gameOver; ply++) {
      const diff = stdState.turn === BLACK ? 2 : 1;
      const mv = chooseAiMove(stdState, diff, 'standard');
      if (!mv) {
        const pr = passTurn(stdState);
        assert.equal(pr.ok, true);
        stdState = pr.state;
      } else {
        const mr = playMove(stdState, mv.r, mv.c);
        assert.equal(mr.ok, true, `Standard AI produced illegal move (${mv.r},${mv.c}): ${mr.reason}`);
        stdState = mr.state;
      }
    }
    const midScore = scoreBoard(stdState.board, 5.5);
    assert.ok(midScore.blackStones + midScore.whiteStones > 10);
  });

  await t.test('ALL 8 interactive lessons fail initially, solve via sampleMoves, and verify Go mechanics', () => {
    assert.equal(LESSONS.length, 8);
    const ids = new Set();

    for (const lesson of LESSONS) {
      assert.ok(!ids.has(lesson.id), `Duplicate lesson id ${lesson.id}`);
      ids.add(lesson.id);
      assert.ok(lesson.title && lesson.goalText && lesson.hint && lesson.explain);
      assert.ok(Array.isArray(lesson.sampleMoves) && lesson.sampleMoves.length >= 1);

      // No raw coordinate spoilers like "(0, 4)" in goalText or hint
      assert.doesNotMatch(lesson.goalText, /\(\d+,\s*\d+\)/, `Lesson ${lesson.id} goalText leaks coordinates`);
      assert.doesNotMatch(lesson.hint, /\(\d+,\s*\d+\)/, `Lesson ${lesson.id} hint leaks coordinates`);

      let state = createLessonState(lesson);
      assert.equal(lesson.targetCheck(state), false, `Lesson ${lesson.id} must NOT pass at initial setup`);

      // Lesson 3 specific: verify (0,4) is genuinely illegal suicide BEFORE tightening outside liberty
      if (lesson.id === 3) {
        const probeSuicide = playMove(state, 0, 4);
        assert.equal(probeSuicide.ok, false);
        assert.equal(probeSuicide.reason, 'suicide');
      }

      // Replay all sampleMoves through stepLesson
      let solved = false;
      for (let i = 0; i < lesson.sampleMoves.length; i++) {
        const [r, c] = lesson.sampleMoves[i];
        const step = stepLesson(lesson, state, r, c);
        assert.equal(step.ok, true, `Lesson ${lesson.id} move #${i + 1} (${r},${c}) must be legal: ${step.message}`);
        assert.equal(step.refuted, false, `Lesson ${lesson.id} move #${i + 1} should not be refuted`);
        state = step.state;
        if (i < lesson.sampleMoves.length - 1) {
          assert.equal(step.solved, false, `Lesson ${lesson.id} should not finish early at step ${i + 1}`);
        } else {
          assert.equal(step.solved, true, `Lesson ${lesson.id} must solve after final sampleMove`);
          solved = true;
        }
      }
      assert.equal(solved, true);

      // Lesson 6 specific: snapback captures 3 White stones despite replaying same intersection (0,3)
      if (lesson.id === 6) {
        assert.equal(state.captures[BLACK], 3);
      }

      // Lesson 8 specific: after making two eyes at (0,4), both (0,3) and (0,5) are suicide for White
      if (lesson.id === 8) {
        const probeW1 = playMove({ ...state, turn: WHITE, gameOver: false, prevBoardKey: null }, 0, 3);
        const probeW2 = playMove({ ...state, turn: WHITE, gameOver: false, prevBoardKey: null }, 0, 5);
        assert.equal(probeW1.reason, 'suicide');
        assert.equal(probeW2.reason, 'suicide');
      }
    }

    // Wrong moves trigger teaching refutation (spot check Lessons 2, 4, 5, 8)
    const l2Wrong = stepLesson(LESSONS[1], createLessonState(LESSONS[1]), 0, 0);
    assert.equal(l2Wrong.ok, true);
    assert.equal(l2Wrong.refuted, true);
    assert.equal(l2Wrong.state.board[4][4], EMPTY); // White captured the endangered stone!

    const l5Wrong = stepLesson(LESSONS[4], createLessonState(LESSONS[4]), 0, 4);
    assert.equal(l5Wrong.ok, true);
    assert.equal(l5Wrong.refuted, true);
    assert.equal(l5Wrong.state.board[2][4], WHITE); // White escaped into the center!

    const l8Wrong = stepLesson(LESSONS[7], createLessonState(LESSONS[7]), 0, 3);
    assert.equal(l8Wrong.ok, true);
    assert.equal(l8Wrong.refuted, true);
    assert.equal(l8Wrong.state.board[0][4], WHITE); // White poked the vital point!
  });

  await t.test('sanitizeProgress validates lesson star bounds and battle win counters', () => {
    const clean = sanitizeProgress(
      {
        lessons: {
          1: 3,
          2: '2',
          8: 9,
          0: 3,
          9: 3,
          3: 0,
          4: -1,
          5: 'bad',
          6: Number.NaN,
          7: 1.9,
        },
        captureWins: 4.8,
        standardWins: -2,
      },
      8,
    );
    assert.deepEqual(clean, {
      lessons: { 1: 3, 2: 2, 7: 1, 8: 3 },
      captureWins: 4,
      standardWins: 0,
    });

    // Also accepts flat legacy map and safely rejects non-objects
    assert.deepEqual(sanitizeProgress({ 1: 2, 99: 3 }, 8), {
      lessons: { 1: 2 },
      captureWins: 0,
      standardWins: 0,
    });
    assert.deepEqual(sanitizeProgress(null, 8), { lessons: {}, captureWins: 0, standardWins: 0 });
    assert.deepEqual(sanitizeProgress([1, 2], 8), { lessons: {}, captureWins: 0, standardWins: 0 });
  });

  await t.test('voice-map exports VOICE_MAP stub and 12 kid-friendly VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of [
      'welcome',
      'liberty',
      'atari',
      'capture',
      'illegal_suicide',
      'illegal_ko',
      'two_eyes',
      'hint',
      'win',
    ]) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 12);
    }
  });
});
