import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WHITE,
  BLACK,
  createInitialState,
  createCustomState,
  coordsToSquare,
  squareToCoords,
  isSquareAttacked,
  isInCheck,
  getLegalMoves,
  applyMove,
  getGameStatus,
  chooseAiMove,
  sanitizeProgress,
  formatMoveText,
  getCapturedAndAdvantage,
} from '../engine.js';
import { LESSONS, PIECE_GUIDE, createLessonState, getLessonHintMove } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function moveSquares(moves) {
  return new Set(moves.map((m) => `${coordsToSquare(m.from.r, m.from.c)}-${coordsToSquare(m.to.r, m.to.c)}${m.promotion || ''}`));
}

test('Chess Kingdom Engine Core Rules', async (t) => {
  await t.test('initial position has 20 legal moves and preserves immutability on applyMove', () => {
    const start = createInitialState();
    const moves = getLegalMoves(start);
    assert.equal(moves.length, 20); // 16 pawn moves + 4 knight moves
    assert.equal(getGameStatus(start), 'playing');
    assert.equal(isInCheck(start, WHITE), false);
    assert.equal(isInCheck(start, BLACK), false);

    const next = applyMove(start, { from: 'e2', to: 'e4' });
    assert.ok(next);
    // 原状态不可被污染
    assert.equal(start.turn, WHITE);
    assert.equal(start.board[6][4]?.type, 'P');
    assert.equal(start.board[4][4], null);
    assert.equal(start.enPassant, null);

    // 新状态正确更新
    assert.equal(next.turn, BLACK);
    assert.equal(next.board[6][4], null);
    assert.equal(next.board[4][4]?.type, 'P');
    assert.equal(coordsToSquare(next.enPassant.r, next.enPassant.c), 'e3');
    assert.equal(formatMoveText(next.lastMove), '白 兵 e2→e4');
  });

  await t.test('all 6 piece movement rules including knight jumping and pin legality', () => {
    // 1. 骑士可跳过周围一圈己方棋子
    const knightState = createCustomState({
      pieces: [
        { sq: 'a1', color: WHITE, type: 'K' },
        { sq: 'h8', color: BLACK, type: 'K' },
        { sq: 'd4', color: WHITE, type: 'N' },
        { sq: 'c4', color: WHITE, type: 'P' },
        { sq: 'e4', color: WHITE, type: 'P' },
        { sq: 'd5', color: WHITE, type: 'P' },
        { sq: 'd3', color: WHITE, type: 'P' },
        { sq: 'c5', color: WHITE, type: 'P' },
        { sq: 'e5', color: WHITE, type: 'P' },
        { sq: 'c3', color: WHITE, type: 'P' },
        { sq: 'e3', color: WHITE, type: 'P' },
      ],
      turn: WHITE,
    });
    const knightMoves = moveSquares(getLegalMoves(knightState, 'd4'));
    assert.equal(knightMoves.size, 8);
    assert.ok(knightMoves.has('d4-f5'));
    assert.ok(knightMoves.has('d4-b3'));

    // 2. 车直线、象斜线、皇后 8 方向、国王 1 格且不能送王
    const slidersState = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'a4', color: WHITE, type: 'R' },
        { sq: 'c4', color: BLACK, type: 'P' }, // 挡住白车向右越过 c4
        { sq: 'd4', color: WHITE, type: 'B' },
        { sq: 'g4', color: WHITE, type: 'Q' },
      ],
      turn: WHITE,
    });
    const rookMoves = moveSquares(getLegalMoves(slidersState, 'a4'));
    assert.ok(rookMoves.has('a4-b4'));
    assert.ok(rookMoves.has('a4-c4')); // 可吃 c4
    assert.ok(!rookMoves.has('a4-d4')); // 不能越过 c4

    const bishopMoves = moveSquares(getLegalMoves(slidersState, 'd4'));
    assert.ok(bishopMoves.has('d4-a1'));
    assert.ok(bishopMoves.has('d4-h8'));
    assert.ok(!bishopMoves.has('d4-d5'));

    const queenMoves = moveSquares(getLegalMoves(slidersState, 'g4'));
    assert.ok(queenMoves.has('g4-g8'));
    assert.ok(queenMoves.has('g4-c8'));
    assert.ok(queenMoves.has('g4-h4'));

    // 3. 绝对牵制（Pin）：白车在 e2 被黑车 e7 牵制保护 e1 白王，只能沿 e 线走
    const pinnedState = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'e2', color: WHITE, type: 'R' },
        { sq: 'e7', color: BLACK, type: 'R' },
        { sq: 'a8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
    });
    const pinnedRookMoves = moveSquares(getLegalMoves(pinnedState, 'e2'));
    assert.ok(pinnedRookMoves.has('e2-e7'));
    assert.ok(pinnedRookMoves.has('e2-e3'));
    assert.ok(!pinnedRookMoves.has('e2-d2'));
    assert.ok(!pinnedRookMoves.has('e2-f2'));
  });

  await t.test('castling: legal kingside & queenside, blocked when in/through/into check or moved', () => {
    // 白方短易位 + 长易位均合法
    const bothCastle = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'h1', color: WHITE, type: 'R' },
        { sq: 'a1', color: WHITE, type: 'R' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: true, wQ: true, bK: false, bQ: false },
    });
    const kMoves = moveSquares(getLegalMoves(bothCastle, 'e1'));
    assert.ok(kMoves.has('e1-g1'), 'Kingside castling should be legal');
    assert.ok(kMoves.has('e1-c1'), 'Queenside castling should be legal');

    const afterO_O = applyMove(bothCastle, { from: 'e1', to: 'g1' });
    assert.equal(afterO_O.board[7][6]?.type, 'K');
    assert.equal(afterO_O.board[7][5]?.type, 'R');
    assert.equal(afterO_O.board[7][4], null);
    assert.equal(afterO_O.board[7][7], null);
    assert.equal(afterO_O.castling.wK, false);
    assert.equal(afterO_O.castling.wQ, false);

    const afterO_O_O = applyMove(bothCastle, { from: 'e1', to: 'c1' });
    assert.equal(afterO_O_O.board[7][2]?.type, 'K');
    assert.equal(afterO_O_O.board[7][3]?.type, 'R');
    assert.equal(afterO_O_O.board[7][0], null);

    // 经过格 f1 被黑车 f8 攻击 -> 禁止短易位，但允许长易位
    const throughCheck = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'h1', color: WHITE, type: 'R' },
        { sq: 'a1', color: WHITE, type: 'R' },
        { sq: 'f8', color: BLACK, type: 'R' },
        { sq: 'a8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: true, wQ: true, bK: false, bQ: false },
    });
    const throughMoves = moveSquares(getLegalMoves(throughCheck, 'e1'));
    assert.ok(!throughMoves.has('e1-g1'), 'Must not castle through attacked f1');
    assert.ok(throughMoves.has('e1-c1'), 'Queenside castling should remain legal');

    // 王正被将军 (e8 黑车将 e1) -> 两边都不能易位
    const inCheckCastle = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'h1', color: WHITE, type: 'R' },
        { sq: 'a1', color: WHITE, type: 'R' },
        { sq: 'e8', color: BLACK, type: 'R' },
        { sq: 'a8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: true, wQ: true, bK: false, bQ: false },
    });
    const inCheckMoves = moveSquares(getLegalMoves(inCheckCastle, 'e1'));
    assert.ok(!inCheckMoves.has('e1-g1'), 'Must not castle out of check');
    assert.ok(!inCheckMoves.has('e1-c1'), 'Must not castle out of check');

    // 落点格 g1 被黑象 b6 攻击 -> 禁止短易位
    const intoCheck = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'h1', color: WHITE, type: 'R' },
        { sq: 'b6', color: BLACK, type: 'B' },
        { sq: 'a8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: true, wQ: false, bK: false, bQ: false },
    });
    assert.ok(!moveSquares(getLegalMoves(intoCheck, 'e1')).has('e1-g1'));

    // 路径 b1 有己方棋子 -> 禁止长易位
    const blockedPath = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'a1', color: WHITE, type: 'R' },
        { sq: 'b1', color: WHITE, type: 'N' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: true, bK: false, bQ: false },
    });
    assert.ok(!moveSquares(getLegalMoves(blockedPath, 'e1')).has('e1-c1'));

    // 黑方王车易位（短易位 + 长易位）& 角落车被吃后取消对应易位权
    const blackCastle = createCustomState({
      pieces: [
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'h8', color: BLACK, type: 'R' },
        { sq: 'a8', color: BLACK, type: 'R' },
        { sq: 'e1', color: WHITE, type: 'K' },
      ],
      turn: BLACK,
      castling: { wK: false, wQ: false, bK: true, bQ: true },
    });
    const bkMoves = moveSquares(getLegalMoves(blackCastle, 'e8'));
    assert.ok(bkMoves.has('e8-g8'), 'Black kingside castling should be legal');
    assert.ok(bkMoves.has('e8-c8'), 'Black queenside castling should be legal');

    const rookCap = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'b2', color: WHITE, type: 'B' },
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'h8', color: BLACK, type: 'R' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: true, bQ: false },
    });
    const afterCapCorner = applyMove(rookCap, { from: 'b2', to: 'h8' });
    assert.equal(afterCapCorner.castling.bK, false, 'Capturing corner rook must revoke its castling right');
  });

  await t.test('en passant capture works immediately, expires after a turn, and respects horizontal pins', () => {
    let s = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'e5', color: WHITE, type: 'P' },
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'd7', color: BLACK, type: 'P' },
      ],
      turn: BLACK,
    });

    // 黑兵 d7 -> d5 冲两格，激活过路兵目标 d6
    s = applyMove(s, { from: 'd7', to: 'd5' });
    assert.equal(coordsToSquare(s.enPassant.r, s.enPassant.c), 'd6');
    const epMoves = getLegalMoves(s, 'e5');
    const epMove = epMoves.find((m) => m.enPassant);
    assert.ok(epMove, 'En passant move should be generated');
    assert.equal(coordsToSquare(epMove.to.r, epMove.to.c), 'd6');

    const afterEp = applyMove(s, epMove);
    assert.equal(afterEp.board[2][3]?.color, WHITE); // e5 -> d6
    assert.equal(afterEp.board[2][3]?.type, 'P');
    assert.equal(afterEp.board[3][3], null); // d5 黑兵被吃掉！
    assert.equal(afterEp.lastMove.enPassant, true);

    // 如果白方不立刻吃过路兵，下一轮失效
    const afterWait = applyMove(s, { from: 'e1', to: 'f1' });
    assert.equal(afterWait.enPassant, null);

    // 罕见横向闪将牵制：a5 白王，d5 黑兵，e5 白兵，h5 黑车 -> 白兵吃过路兵会暴露白王被黑车攻击，必须禁止！
    const epPin = createCustomState({
      pieces: [
        { sq: 'a5', color: WHITE, type: 'K' },
        { sq: 'e5', color: WHITE, type: 'P' },
        { sq: 'd5', color: BLACK, type: 'P' },
        { sq: 'h5', color: BLACK, type: 'R' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      enPassant: 'd6',
    });
    const epPinMoves = getLegalMoves(epPin, 'e5');
    assert.equal(epPinMoves.some((m) => m.enPassant), false, 'En passant exposing king to horizontal rook must be illegal');
  });

  await t.test('pawn promotion emits Q/R/B/N and updates board properly', () => {
    const s = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'a7', color: WHITE, type: 'P' },
        { sq: 'h8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
    });
    const promoMoves = getLegalMoves(s, 'a7');
    assert.equal(promoMoves.length, 4);
    assert.deepEqual(promoMoves.map((m) => m.promotion).sort(), ['B', 'N', 'Q', 'R']);

    const toQueen = applyMove(s, { from: 'a7', to: 'a8', promotion: 'Q' });
    assert.equal(toQueen.board[0][0]?.type, 'Q');
    assert.equal(isInCheck(toQueen, BLACK), true);

    const toKnight = applyMove(s, { from: 'a7', to: 'a8', promotion: 'N' });
    assert.equal(toKnight.board[0][0]?.type, 'N');
    assert.equal(isInCheck(toKnight, BLACK), false);

    // 斜向吃子升变
    const capPromo = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'g7', color: WHITE, type: 'P' },
        { sq: 'h8', color: BLACK, type: 'R' },
        { sq: 'a8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
    });
    const capPromoMoves = getLegalMoves(capPromo, 'g7').filter((m) => m.captured);
    assert.equal(capPromoMoves.length, 4);
    const afterCapPromo = applyMove(capPromo, { from: 'g7', to: 'h8', promotion: 'Q' });
    assert.equal(afterCapPromo.board[0][7]?.type, 'Q');
    assert.equal(afterCapPromo.lastMove.captured?.type, 'R');
  });

  await t.test('check, checkmate, stalemate, and draw detection', () => {
    // 1. 愚人杀（Fool's Mate）-> checkmate
    let s = createInitialState();
    s = applyMove(s, { from: 'f2', to: 'f3' });
    s = applyMove(s, { from: 'e7', to: 'e5' });
    s = applyMove(s, { from: 'g2', to: 'g4' });
    s = applyMove(s, { from: 'd8', to: 'h4' });
    assert.equal(getGameStatus(s), 'checkmate');
    assert.equal(isInCheck(s, WHITE), true);

    // 2. 经典逼和（Stalemate）：黑王在 h8，白后在 f7，白王在 f6，轮到黑棋无路可走且未被将军
    const stale = createCustomState({
      pieces: [
        { sq: 'h8', color: BLACK, type: 'K' },
        { sq: 'f7', color: WHITE, type: 'Q' },
        { sq: 'f6', color: WHITE, type: 'K' },
      ],
      turn: BLACK,
    });
    assert.equal(isInCheck(stale, BLACK), false);
    assert.equal(getLegalMoves(stale).length, 0);
    assert.equal(getGameStatus(stale), 'stalemate');

    // 3. 子力不足和棋（王对王、王马对王）
    const kVsK = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
    });
    assert.equal(getGameStatus(kVsK), 'draw');

    const knVsK = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'b1', color: WHITE, type: 'N' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
    });
    assert.equal(getGameStatus(knVsK), 'draw');

    // 4. 50 步无吃子无动兵和棋
    const fifty = createCustomState({
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'a1', color: WHITE, type: 'R' },
        { sq: 'e8', color: BLACK, type: 'K' },
      ],
      halfmoveClock: 100,
    });
    assert.equal(getGameStatus(fifty), 'draw');

    // 5. 三次重复局面和棋
    let rep = createInitialState();
    const cycle = [
      { from: 'g1', to: 'f3' }, { from: 'g8', to: 'f6' },
      { from: 'f3', to: 'g1' }, { from: 'f6', to: 'g8' },
      { from: 'g1', to: 'f3' }, { from: 'g8', to: 'f6' },
      { from: 'f3', to: 'g1' }, { from: 'f6', to: 'g8' },
    ];
    for (const step of cycle) {
      rep = applyMove(rep, step);
    }
    assert.equal(getGameStatus(rep), 'draw');
  });

  await t.test('all 3 AI difficulty levels return legal moves, find mate-in-1, and level 3 stays < 150ms', () => {
    // 1. 复杂中局局面测试合法性 + 耗时
    let midgame = createInitialState();
    const opening = [
      { from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' },
      { from: 'g1', to: 'f3' }, { from: 'b8', to: 'c6' },
      { from: 'f1', to: 'c4' }, { from: 'g8', to: 'f6' },
      { from: 'd2', to: 'd3' }, { from: 'f8', to: 'c5' },
      { from: 'b1', to: 'c3' }, { from: 'd7', to: 'd6' },
    ];
    for (const m of opening) {
      midgame = applyMove(midgame, m);
      assert.ok(midgame);
    }

    for (const diff of [1, 2, 3]) {
      const t0 = performance.now();
      const aiMove = chooseAiMove(midgame, diff);
      const elapsed = performance.now() - t0;
      assert.ok(aiMove, `AI level ${diff} must return a move`);
      const next = applyMove(midgame, aiMove);
      assert.ok(next, `AI level ${diff} move must be strictly legal`);
      if (diff === 3) {
        assert.ok(elapsed < 150, `Level 3 AI took ${elapsed.toFixed(1)}ms, expected < 150ms`);
      }
    }

    // 2. 所有 3 档 AI 都能找到白棋和黑棋的 Mate-in-1
    const mateIn1White = createCustomState({
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'd1', color: WHITE, type: 'R' },
        { sq: 'g8', color: BLACK, type: 'K' },
        { sq: 'f7', color: BLACK, type: 'P' },
        { sq: 'g7', color: BLACK, type: 'P' },
        { sq: 'h7', color: BLACK, type: 'P' },
      ],
      turn: WHITE,
    });
    for (const diff of [1, 2, 3]) {
      const m = chooseAiMove(mateIn1White, diff);
      assert.ok(m);
      const next = applyMove(mateIn1White, m);
      assert.equal(getGameStatus(next), 'checkmate', `AI level ${diff} must find White mate-in-1`);
    }

    const mateIn1Black = createCustomState({
      pieces: [
        { sq: 'g8', color: BLACK, type: 'K' },
        { sq: 'd8', color: BLACK, type: 'R' },
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'f2', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
      ],
      turn: BLACK,
    });
    for (const diff of [1, 2, 3]) {
      const m = chooseAiMove(mateIn1Black, diff);
      assert.ok(m);
      const next = applyMove(mateIn1Black, m);
      assert.equal(getGameStatus(next), 'checkmate', `AI level ${diff} must find Black mate-in-1`);
    }
  });

  await t.test('all 8 interactive teaching lessons are strictly legal and solvable via sampleMoves', () => {
    assert.equal(LESSONS.length, 8);
    assert.equal(PIECE_GUIDE.length, 6);

    for (const lesson of LESSONS) {
      assert.ok(lesson.id >= 1 && lesson.id <= 8);
      assert.ok(lesson.title && lesson.goalText && lesson.hint && lesson.explain);
      assert.ok(Array.isArray(lesson.sampleMoves) && lesson.sampleMoves.length >= 1);

      let state = createLessonState(lesson);
      assert.equal(state.turn, WHITE, `Lesson ${lesson.id} should start on White's turn`);
      assert.equal(isInCheck(state, BLACK), false, `Lesson ${lesson.id} must not start with Black already in check`);

      const hintMove = getLessonHintMove(lesson, state);
      assert.ok(hintMove, `Lesson ${lesson.id} must produce a valid hint move`);

      let won = false;
      for (let i = 0; i < lesson.sampleMoves.length; i++) {
        const step = lesson.sampleMoves[i];
        const next = applyMove(state, step);
        assert.ok(next, `Lesson ${lesson.id} sampleMove #${i + 1} (${step.from}->${step.to}) must be strictly legal`);

        if (state.turn === WHITE) {
          const result = lesson.evaluate(next, next.lastMove);
          if (i === lesson.sampleMoves.length - 1) {
            assert.equal(result.status, 'won', `Lesson ${lesson.id} must finish with status='won'`);
            won = true;
          } else {
            assert.equal(result.status, 'continue', `Lesson ${lesson.id} step #${i + 1} should return continue`);
            assert.ok(result.replyMove, `Lesson ${lesson.id} step #${i + 1} should specify replyMove`);
          }
        }
        state = next;
      }
      assert.equal(won, true, `Lesson ${lesson.id} was not marked won`);
    }

    // 额外验证第 1 课先走白象再走白车的另一种顺序同样可通关
    const lesson1 = LESSONS[0];
    let s1 = createLessonState(lesson1);
    s1 = applyMove(s1, { from: 'c1', to: 'g5' });
    const r1 = lesson1.evaluate(s1, s1.lastMove);
    assert.equal(r1.status, 'continue');
    s1 = applyMove(s1, r1.replyMove);
    assert.ok(s1);
    const nextHint = getLessonHintMove(lesson1, s1);
    assert.equal(coordsToSquare(nextHint.to.r, nextHint.to.c), 'e6');
    s1 = applyMove(s1, nextHint);
    assert.equal(lesson1.evaluate(s1, s1.lastMove).status, 'won');
  });

  await t.test('captured advantage helper and sanitizeProgress handle edge cases safely', () => {
    const start = createInitialState();
    const cap0 = getCapturedAndAdvantage(start.board);
    assert.equal(cap0.capturedByWhite.length, 0);
    assert.equal(cap0.capturedByBlack.length, 0);
    assert.equal(cap0.whiteAdvantage, 0);

    const cleanNull = sanitizeProgress(null, 8);
    assert.deepEqual(cleanNull, {
      completedLessons: [],
      aiWins: { 1: 0, 2: 0, 3: 0 },
      pvpGames: 0,
      preferredDifficulty: 1,
      muted: false,
    });

    const cleanDirty = sanitizeProgress({
      completedLessons: [8, 1, 1, 0, 99, 'bad', 3.5, 4],
      aiWins: { 1: 2.9, 2: -5, 3: 'oops' },
      pvpGames: 3.7,
      preferredDifficulty: 3,
      muted: 1,
    }, 8);
    assert.deepEqual(cleanDirty, {
      completedLessons: [1, 4, 8],
      aiWins: { 1: 2, 2: 0, 3: 0 },
      pvpGames: 3,
      preferredDifficulty: 3,
      muted: true,
    });

    assert.deepEqual(sanitizeProgress({ completedLessons: [1, 5, 6] }, 4).completedLessons, [1]);
  });

  await t.test('voice-map.js satisfies Neural TTS stub and 12-script contract', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const byKey = new Map(VOICE_SCRIPTS.map((item) => [item.key, item.text]));
    assert.equal(byKey.size, 12, 'All 12 VOICE_SCRIPTS keys must be unique');
    assert.equal(byKey.get('check'), '将军！');
    assert.equal(byKey.get('checkmate'), '将死啦！完美胜利！');
    assert.equal(byKey.get('promotion'), '小兵升变大皇后！');
    assert.equal(byKey.get('castling'), '王车易位成功！');

    for (const reqKey of ['welcome', 'check', 'checkmate', 'promotion', 'castling', 'fork', 'hint', 'win']) {
      assert.ok(byKey.has(reqKey), `Missing required voice key: ${reqKey}`);
      assert.ok(typeof byKey.get(reqKey) === 'string' && byKey.get(reqKey).length > 0);
    }
  });
});
