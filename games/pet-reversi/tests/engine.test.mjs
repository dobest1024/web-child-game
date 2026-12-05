import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialBoard,
  getLegalMoves,
  applyMove,
  countPieces,
  isGameOver,
  chooseAiMove,
  sanitizeProgress,
  BLACK,
  WHITE,
  EMPTY,
} from '../engine.js';

describe('Pet Reversi Engine', () => {
  it('initializes standard 8x8 Reversi board with 2 cats and 2 dogs', () => {
    const board = createInitialBoard();
    assert.equal(board.length, 8);
    assert.equal(board[0].length, 8);

    assert.equal(board[3][3], WHITE);
    assert.equal(board[3][4], BLACK);
    assert.equal(board[4][3], BLACK);
    assert.equal(board[4][4], WHITE);

    const counts = countPieces(board);
    assert.equal(counts.black, 2);
    assert.equal(counts.white, 2);
    assert.equal(counts.total, 4);
  });

  it('calculates opening legal moves for Black (cats)', () => {
    const board = createInitialBoard();
    const moves = getLegalMoves(board, BLACK);
    // Standard Othello has 4 legal opening moves: (2,3), (3,2), (4,5), (5,4)
    assert.equal(moves.length, 4);
    const coords = moves.map(m => `${m.r},${m.c}`).sort();
    assert.deepEqual(coords, ['2,3', '3,2', '4,5', '5,4']);
  });

  it('correctly applies a move and flips opponent pieces', () => {
    const board = createInitialBoard();
    // Play move at (2, 3) for Black
    const result = applyMove(board, 2, 3, BLACK);
    assert.ok(result);
    assert.equal(result.nextBoard[2][3], BLACK);
    // (3, 3) should have flipped from WHITE to BLACK
    assert.equal(result.nextBoard[3][3], BLACK);

    const counts = countPieces(result.nextBoard);
    assert.equal(counts.black, 4);
    assert.equal(counts.white, 1);
  });

  it('supports AI move generation across difficulties', () => {
    const board = createInitialBoard();
    const easy = chooseAiMove(board, BLACK, 'easy');
    assert.ok(easy && typeof easy.r === 'number' && typeof easy.c === 'number');

    const med = chooseAiMove(board, BLACK, 'medium');
    assert.ok(med && typeof med.r === 'number' && typeof med.c === 'number');

    const hard = chooseAiMove(board, BLACK, 'hard');
    assert.ok(hard && typeof hard.r === 'number' && typeof hard.c === 'number');
  });

  it('detects game over state and sanitizes progress records', () => {
    // Empty board with no moves
    const fullBoard = Array.from({ length: 8 }, () => Array(8).fill(BLACK));
    assert.ok(isGameOver(fullBoard));

    assert.deepEqual(sanitizeProgress(null), { wins: 0, losses: 0, draws: 0 });
    const clean = sanitizeProgress({ wins: 5, losses: 2, draws: 'bad' });
    assert.deepEqual(clean, { wins: 5, losses: 2, draws: 0 });
  });

  it('hard AI prioritizes available corners over non-corner moves with more flips', () => {
    const board = Array.from({ length: 8 }, () => Array(8).fill(EMPTY));
    // White can take corner (0,0) flipping 1 Black piece at (0,1)
    board[0][1] = BLACK;
    board[0][2] = WHITE;
    // White can also play (4,5) flipping 3 Black pieces at (4,2..4)
    board[4][1] = WHITE;
    board[4][2] = BLACK;
    board[4][3] = BLACK;
    board[4][4] = BLACK;

    const moves = getLegalMoves(board, WHITE);
    assert.ok(moves.some((m) => m.r === 0 && m.c === 0));
    assert.ok(moves.some((m) => m.r === 4 && m.c === 5 && m.flips.length === 3));

    const chosen = chooseAiMove(board, WHITE, 'hard');
    assert.deepEqual({ r: chosen.r, c: chosen.c }, { r: 0, c: 0 });
  });

  it('hard AI avoids gifting a corner to the opponent when safer moves exist', () => {
    const board = Array.from({ length: 8 }, () => Array(8).fill(EMPTY));
    // Risky move for White: (0,1) flips (0,2), which lets Black immediately grab corner (0,0)
    // because Black has a piece at (0,3).
    // Even worse (exposing old inverted minOppScore bug): also ensure Black has an X-square
    // reply (-50) if White plays (0,1), so minimizing oppScore would have been tricked!
    board[0][2] = BLACK;
    board[0][3] = WHITE;
    board[0][4] = BLACK;
    // Wait: make (0,1) legal for White (flips (0,2) using (0,3)), and after White places (0,1),
    // row 0 is [EMPTY, WHITE, WHITE, WHITE, BLACK], so Black can immediately capture corner (0,0)!
    // Also place Black at (2,2) so after White takes (0,1), (1,1) is also an X-square option if diagonal aligns.
    board[2][1] = BLACK;

    // Safe alternative move for White: (5,5) flips (5,4) using (5,3) without giving Black any corner!
    board[5][3] = WHITE;
    board[5][4] = BLACK;

    const moves = getLegalMoves(board, WHITE);
    assert.ok(moves.some((m) => m.r === 0 && m.c === 1), 'Risky corner-gifting move (0,1) should be legal');
    assert.ok(moves.some((m) => m.r === 5 && m.c === 5), 'Safe move (5,5) should be legal');

    // Confirm (0,1) genuinely gifts corner (0,0) to Black
    const afterRisky = applyMove(board, 0, 1, WHITE).nextBoard;
    const blackRepliesAfterRisky = getLegalMoves(afterRisky, BLACK);
    assert.ok(
      blackRepliesAfterRisky.some((m) => m.r === 0 && m.c === 0),
      'Playing (0,1) should expose corner (0,0) to Black',
    );

    // Confirm (5,5) does NOT gift any corner to Black
    const afterSafe = applyMove(board, 5, 5, WHITE).nextBoard;
    const blackRepliesAfterSafe = getLegalMoves(afterSafe, BLACK);
    assert.equal(
      blackRepliesAfterSafe.some(
        (m) => (m.r === 0 || m.r === 7) && (m.c === 0 || m.c === 7),
      ),
      false,
      'Playing (5,5) should not expose any corner to Black',
    );

    const chosen = chooseAiMove(board, WHITE, 'hard');
    assert.notDeepEqual({ r: chosen.r, c: chosen.c }, { r: 0, c: 1 });
    assert.deepEqual({ r: chosen.r, c: chosen.c }, { r: 5, c: 5 });
  });
});
