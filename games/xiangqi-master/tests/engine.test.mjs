import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLS,
  ROWS,
  RED,
  BLACK,
  createEmptyBoard,
  createInitialBoard,
  createBoardFromList,
  cloneBoard,
  areKingsFacing,
  isInCheck,
  getPiecePseudoMoves,
  getPseudoMoves,
  getLegalMoves,
  getLegalMovesForSquare,
  applyMove,
  getGameStatus,
  chooseAiMove,
  explainIllegalAttempt,
  formatXiangqiMove,
  sanitizeProgress,
} from '../engine.js';
import { LESSONS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

function hasMove(moves, from, to) {
  return moves.some(
    (m) => m.from[0] === from[0] && m.from[1] === from[1] && m.to[0] === to[0] && m.to[1] === to[1],
  );
}

test('Chinese Chess (xiangqi-master) Rules Engine', async (t) => {
  await t.test('initial board has 9x10 dimensions and 32 pieces in authentic positions', () => {
    const board = createInitialBoard();
    assert.equal(board.length, ROWS);
    assert.equal(board[0].length, COLS);

    let redCount = 0;
    let blackCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (board[r][c]?.startsWith('r')) redCount++;
        if (board[r][c]?.startsWith('b')) blackCount++;
      }
    }
    assert.equal(redCount, 16);
    assert.equal(blackCount, 16);
    assert.equal(board[0][4], 'bK');
    assert.equal(board[9][4], 'rK');
    assert.equal(areKingsFacing(board), false);
    assert.equal(getGameStatus(board, RED), 'playing');
    assert.equal(getLegalMoves(board, RED).length, 44);
  });

  await t.test('King (帅/将) palace bounds and flying-general rule (将帅不能照面)', () => {
    // 1. 帅只能在九宫格内直走一格，且不可步入与黑将照面的直线
    const board = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 9, c: 3, piece: 'rK' },
    ]);
    const rKingMoves = getLegalMovesForSquare(board, 9, 3, RED);
    // 可以向上走到 (8,3)，但不能向右走到 (9,4)（会与 (0,4) 黑将照面！）也不能走出九宫 (9,2)
    assert.equal(hasMove(rKingMoves, [9, 3], [8, 3]), true);
    assert.equal(hasMove(rKingMoves, [9, 3], [9, 4]), false);
    assert.equal(hasMove(rKingMoves, [9, 3], [9, 2]), false);

    // 2. 中间仅剩一个棋子挡住将帅时，该棋子不能离开该纵线
    const pinBoard = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 5, c: 4, piece: 'rR' },
      { r: 9, c: 4, piece: 'rK' },
    ]);
    assert.equal(areKingsFacing(pinBoard), false);
    const rookMoves = getLegalMovesForSquare(pinBoard, 5, 4, RED);
    // 红车只能沿第 4 列纵线上下移动，不能横移离开第 4 列
    assert.ok(rookMoves.length > 0);
    assert.ok(rookMoves.every((m) => m.to[1] === 4));
  });

  await t.test('Advisor (仕/士) moves diagonally 1 step strictly inside palace', () => {
    const board = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 8, c: 4, piece: 'rA' },
      { r: 1, c: 4, piece: 'bA' },
    ]);
    const redAdvisorMoves = getLegalMovesForSquare(board, 8, 4, RED);
    assert.equal(hasMove(redAdvisorMoves, [8, 4], [7, 3]), true);
    assert.equal(hasMove(redAdvisorMoves, [8, 4], [7, 5]), true);
    assert.equal(hasMove(redAdvisorMoves, [8, 4], [9, 3]), true);
    // (9,5) 被己方红帅占据，不可走
    assert.equal(hasMove(redAdvisorMoves, [8, 4], [9, 5]), false);
    // 不可直走
    assert.equal(hasMove(redAdvisorMoves, [8, 4], [7, 4]), false);

    // 边角仕不可走出九宫
    const cornerBoard = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 4, piece: 'rK' },
      { r: 7, c: 3, piece: 'rA' },
    ]);
    const cornerMoves = getLegalMovesForSquare(cornerBoard, 7, 3, RED);
    assert.equal(cornerMoves.length, 1);
    assert.equal(hasMove(cornerMoves, [7, 3], [8, 4]), true);
  });

  await t.test('Elephant (相/象) moves 2 diagonally, cannot cross river, blocked by elephant eye (塞象眼)', () => {
    const board = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 9, c: 3, piece: 'rK' },
      { r: 5, c: 2, piece: 'rB' }, // 河边红相，不能过河到 row 3
      { r: 6, c: 3, piece: 'bP' }, // 塞住右下方象眼 (6,3) -> 阻挡 (7,4)
    ]);
    const moves = getLegalMovesForSquare(board, 5, 2, RED);
    assert.equal(hasMove(moves, [5, 2], [3, 0]), false, '红相不可过河');
    assert.equal(hasMove(moves, [5, 2], [3, 4]), false, '红相不可过河');
    assert.equal(hasMove(moves, [5, 2], [7, 4]), false, '塞象眼阻挡 (7,4)');
    assert.equal(hasMove(moves, [5, 2], [7, 0]), true, '未塞象眼的 (7,0) 合法');

    // 黑象同样不过河且受塞象眼限制
    const blackBoard = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 9, c: 3, piece: 'rK' },
      { r: 4, c: 6, piece: 'bB' },
      { r: 3, c: 5, piece: 'rP' }, // 塞住左上象眼
    ]);
    const bMoves = getLegalMovesForSquare(blackBoard, 4, 6, BLACK);
    assert.equal(hasMove(bMoves, [4, 6], [6, 4]), false, '黑象不可过河');
    assert.equal(hasMove(bMoves, [4, 6], [2, 4]), false, '黑象被塞象眼');
    assert.equal(hasMove(bMoves, [4, 6], [2, 8]), true);
  });

  await t.test('Knight (马) moves L-shape and is blocked by hobbling leg (蹩马腿)', () => {
    const board = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 5, c: 4, piece: 'rN' },
      { r: 4, c: 4, piece: 'bP' }, // 蹩住上方马腿
      { r: 5, c: 3, piece: 'rP' }, // 己方棋子同样蹩住左侧马腿
    ]);
    const moves = getLegalMovesForSquare(board, 5, 4, RED);
    // 上方被蹩：(3,3), (3,5) 不可跳
    assert.equal(hasMove(moves, [5, 4], [3, 3]), false);
    assert.equal(hasMove(moves, [5, 4], [3, 5]), false);
    // 左侧被蹩：(4,2), (6,2) 不可跳
    assert.equal(hasMove(moves, [5, 4], [4, 2]), false);
    assert.equal(hasMove(moves, [5, 4], [6, 2]), false);
    // 右侧与下方畅通：(4,6), (6,6), (7,3), (7,5) 均可跳
    assert.equal(hasMove(moves, [5, 4], [4, 6]), true);
    assert.equal(hasMove(moves, [5, 4], [6, 6]), true);
    assert.equal(hasMove(moves, [5, 4], [7, 3]), true);
    assert.equal(hasMove(moves, [5, 4], [7, 5]), true);
    assert.equal(moves.length, 4);
  });

  await t.test('Rook (车) slides orthogonally and captures first blocking enemy without jumping', () => {
    const board = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 5, c: 4, piece: 'rR' },
      { r: 5, c: 6, piece: 'bN' },
      { r: 5, c: 8, piece: 'bC' },
      { r: 3, c: 4, piece: 'rP' },
    ]);
    const moves = getLegalMovesForSquare(board, 5, 4, RED);
    assert.equal(hasMove(moves, [5, 4], [5, 5]), true);
    assert.equal(hasMove(moves, [5, 4], [5, 6]), true, '可吃第一个阻挡敌子');
    assert.equal(hasMove(moves, [5, 4], [5, 7]), false, '不可越子');
    assert.equal(hasMove(moves, [5, 4], [5, 8]), false, '不可越子吃第二个敌子');
    assert.equal(hasMove(moves, [5, 4], [4, 4]), true);
    assert.equal(hasMove(moves, [5, 4], [3, 4]), false, '不可吃己方棋子');
    assert.equal(hasMove(moves, [5, 4], [2, 4]), false);
  });

  await t.test('Cannon (炮) moves like rook on empty squares and requires exactly 1 screen to capture (隔山打子)', () => {
    const board = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 6, c: 4, piece: 'rC' },
      { r: 6, c: 2, piece: 'bP' }, // 左侧直接无炮架，不能吃
      { r: 6, c: 6, piece: 'rP' }, // 右侧第 1 个子（炮架）
      { r: 6, c: 8, piece: 'bR' }, // 隔 1 个炮架的敌车，可吃！
      { r: 4, c: 4, piece: 'bN' }, // 上方第 1 个子（炮架）
      { r: 2, c: 4, piece: 'rA' }, // 上方第 2 个子是己方，不可吃也不能穿过
      { r: 0, c: 4, piece: 'bC' }, // 隔了 2 个子，不可吃
    ]);
    const moves = getLegalMovesForSquare(board, 6, 4, RED);
    assert.equal(hasMove(moves, [6, 4], [6, 3]), true, '空格可走');
    assert.equal(hasMove(moves, [6, 4], [6, 2]), false, '无炮架不可直接吃子');
    assert.equal(hasMove(moves, [6, 4], [6, 5]), true, '炮架前空格可走');
    assert.equal(hasMove(moves, [6, 4], [6, 7]), false, '不可跳过炮架落空格');
    assert.equal(hasMove(moves, [6, 4], [6, 8]), true, '隔 1 个炮架精准打敌车');
    assert.equal(hasMove(moves, [6, 4], [2, 4]), false, '隔山也不可打己方棋子');
    assert.equal(hasMove(moves, [6, 4], [0, 4]), false, '隔 2 个子不可吃');
  });

  await t.test('Pawn (兵/卒) advances only before river, moves forward/left/right after river, never backward', () => {
    const board = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 6, c: 2, piece: 'rP' }, // 未过河红兵
      { r: 4, c: 6, piece: 'rP' }, // 已过河红兵
      { r: 3, c: 2, piece: 'bP' }, // 未过河黑卒
      { r: 5, c: 6, piece: 'bP' }, // 已过河黑卒
    ]);

    const rBefore = getLegalMovesForSquare(board, 6, 2, RED);
    assert.equal(rBefore.length, 1);
    assert.equal(hasMove(rBefore, [6, 2], [5, 2]), true);
    assert.equal(hasMove(rBefore, [6, 2], [6, 1]), false);
    assert.equal(hasMove(rBefore, [6, 2], [7, 2]), false);

    const rAfter = getLegalMovesForSquare(board, 4, 6, RED);
    assert.equal(rAfter.length, 3);
    assert.equal(hasMove(rAfter, [4, 6], [3, 6]), true);
    assert.equal(hasMove(rAfter, [4, 6], [4, 5]), true);
    assert.equal(hasMove(rAfter, [4, 6], [4, 7]), true);
    assert.equal(hasMove(rAfter, [4, 6], [5, 6]), false, '过河兵绝不后退');

    const bBefore = getLegalMovesForSquare(board, 3, 2, BLACK);
    assert.equal(bBefore.length, 1);
    assert.equal(hasMove(bBefore, [3, 2], [4, 2]), true);

    const bAfter = getLegalMovesForSquare(board, 5, 6, BLACK);
    assert.equal(bAfter.length, 3);
    assert.equal(hasMove(bAfter, [5, 6], [6, 6]), true);
    assert.equal(hasMove(bAfter, [5, 6], [5, 5]), true);
    assert.equal(hasMove(bAfter, [5, 6], [5, 7]), true);
    assert.equal(hasMove(bAfter, [5, 6], [4, 6]), false, '过河卒绝不后退');
  });

  await t.test('applyMove is pure/immutable and check/checkmate/stalemate states are detected accurately', () => {
    const start = createInitialBoard();
    const snapshot = JSON.stringify(start);
    const next = applyMove(start, { from: [7, 1], to: [7, 4] });
    assert.equal(JSON.stringify(start), snapshot, '原棋盘不可被修改');
    assert.equal(next[7][1], null);
    assert.equal(next[7][4], 'rC');

    // 将军状态：红车直指黑将
    const checkBoard = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 3, c: 4, piece: 'rR' },
      { r: 9, c: 3, piece: 'rK' },
    ]);
    assert.equal(isInCheck(checkBoard, BLACK), true);
    assert.equal(getGameStatus(checkBoard, BLACK), 'check');

    // 将死状态：双车封锁底线与二线
    const mateBoard = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 0, c: 1, piece: 'rR' },
      { r: 1, c: 7, piece: 'rR' },
      { r: 9, c: 3, piece: 'rK' },
    ]);
    assert.equal(getGameStatus(mateBoard, BLACK), 'checkmate');

    // 困毙状态：黑将未被将军但无路可走
    const stalemateBoard = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 4, piece: 'rK' }, // 封锁第 4 列 (0,4)
      { r: 1, c: 8, piece: 'rR' }, // 封锁第 1 行 (1,3)
    ]);
    assert.equal(isInCheck(stalemateBoard, BLACK), false);
    assert.equal(getGameStatus(stalemateBoard, BLACK), 'stalemate');

    // 交叉验证：isInCheck 与暴力遍历敌方伪走法完全等价
    const sampleBoards = [createInitialBoard(), checkBoard, mateBoard, stalemateBoard];
    for (const b of sampleBoards) {
      for (const side of [RED, BLACK]) {
        const opp = side === RED ? BLACK : RED;
        const oppPseudo = getPseudoMoves(b, opp);
        const kingCode = side === RED ? 'rK' : 'bK';
        const attackedByPseudo = oppPseudo.some((m) => b[m.to[0]][m.to[1]] === kingCode);
        assert.equal(isInCheck(b, side), attackedByPseudo || areKingsFacing(b));
      }
    }
  });

  await t.test('all 3 AI difficulties return strictly legal moves, spot mate-in-1, and run fast (<150ms)', () => {
    const start = createInitialBoard();
    for (const diff of [1, 2, 3]) {
      const t0 = Date.now();
      const mv = chooseAiMove(start, BLACK, diff);
      const elapsed = Date.now() - t0;
      assert.ok(mv, `难度 ${diff} 应返回合法走法`);
      const legal = getLegalMoves(start, BLACK);
      assert.equal(hasMove(legal, mv.from, mv.to), true, `难度 ${diff} 返回的走法必须严格合法`);
      assert.ok(elapsed < 150, `难度 ${diff} 耗时 ${elapsed}ms 应小于 150ms`);
    }

    // 经典一步绝杀残局（马后炮），所有 3 个难度必须立刻下出绝杀步！
    const mateInOneBoard = createBoardFromList([
      { r: 0, c: 4, piece: 'bK' },
      { r: 2, c: 4, piece: 'rN' },
      { r: 5, c: 1, piece: 'rC' },
      { r: 9, c: 5, piece: 'rK' },
    ]);
    for (const diff of [1, 2, 3]) {
      const mv = chooseAiMove(mateInOneBoard, RED, diff);
      assert.ok(mv);
      const after = applyMove(mateInOneBoard, mv);
      assert.equal(
        getGameStatus(after, BLACK),
        'checkmate',
        `难度 ${diff} 必须发现一步马后炮绝杀`,
      );
    }

    // 棋谱中文格式化测试
    assert.equal(formatXiangqiMove(start, { from: [7, 7], to: [7, 4], piece: 'rC' }), '炮二平五');
    assert.equal(formatXiangqiMove(start, { from: [0, 7], to: [2, 6], piece: 'bN' }), '马8进7');

    // 复杂中局下难度 3 依然严格合法且 < 150ms
    let mid = createInitialBoard();
    const openings = [
      { from: [7, 7], to: [7, 4] },
      { from: [0, 7], to: [2, 6] },
      { from: [9, 7], to: [7, 6] },
      { from: [0, 8], to: [0, 7] },
      { from: [9, 8], to: [9, 7] },
      { from: [2, 7], to: [2, 4] },
    ];
    for (const m of openings) {
      mid = applyMove(mid, m);
    }
    const tMid = Date.now();
    const midAi = chooseAiMove(mid, RED, 3);
    const midElapsed = Date.now() - tMid;
    assert.ok(midAi);
    assert.equal(hasMove(getLegalMoves(mid, RED), midAi.from, midAi.to), true);
    assert.ok(midElapsed < 150, `复杂中局难度 3 耗时 ${midElapsed}ms 应小于 150ms`);
  });

  await t.test('explainIllegalAttempt gives kid-friendly explanations for classic Xiangqi rules', () => {
    // 蹩马腿提示
    const lesson2 = LESSONS[1].createBoard();
    assert.ok(explainIllegalAttempt(lesson2, [6, 4], [4, 3], RED).includes('蹩马腿'));

    // 将帅照面提示
    const lesson4 = LESSONS[3].createBoard();
    assert.ok(explainIllegalAttempt(lesson4, [2, 4], [2, 3], RED).includes('照面'));

    // 炮无炮架直接吃子提示
    const noScreen = createBoardFromList([
      { r: 0, c: 3, piece: 'bK' },
      { r: 9, c: 5, piece: 'rK' },
      { r: 5, c: 4, piece: 'rC' },
      { r: 5, c: 1, piece: 'bR' },
    ]);
    assert.ok(explainIllegalAttempt(noScreen, [5, 4], [5, 1], RED).includes('隔山打子'));
  });
});

test('All 8 Interactive Teaching Lessons (levels.js)', async (t) => {
  assert.equal(LESSONS.length, 8);

  for (const lesson of LESSONS) {
    await t.test(`Lesson ${lesson.id}: ${lesson.title} — valid setup, legal hintMove, proven sampleMoves`, () => {
      assert.ok(lesson.title && lesson.goal && lesson.hint && lesson.explain);
      assert.ok(Array.isArray(lesson.sampleMoves) && lesson.sampleMoves.length >= 1);

      let board = lesson.createBoard();
      // 初始局面合法：双方将帅在位、未照面、初始未通关、黑方未处于将死
      assert.equal(areKingsFacing(board), false, `第 ${lesson.id} 关初始局面不可将帅照面`);
      assert.equal(isInCheck(board, BLACK), false, `第 ${lesson.id} 关初始局面黑方不应已被将军`);
      assert.equal(isInCheck(board, RED), false, `第 ${lesson.id} 关初始局面红方不应已被将军`);
      assert.equal(
        lesson.checkWin({ board, redMoves: 0 }),
        false,
        `第 ${lesson.id} 关初始局面不应已通关`,
      );

      // hintMove 必须严格合法
      const initialLegal = getLegalMoves(board, RED);
      assert.equal(
        hasMove(initialLegal, lesson.hintMove.from, lesson.hintMove.to),
        true,
        `第 ${lesson.id} 关 hintMove 必须合法`,
      );

      // 逐步执行 sampleMoves（多步关自动走黑方唯一/最优应招）
      let redMoves = 0;
      for (let step = 0; step < lesson.sampleMoves.length; step++) {
        const expectedMove = lesson.sampleMoves[step];
        const legal = getLegalMoves(board, RED);
        const matched = legal.find(
          (m) =>
            m.from[0] === expectedMove.from[0] &&
            m.from[1] === expectedMove.from[1] &&
            m.to[0] === expectedMove.to[0] &&
            m.to[1] === expectedMove.to[1],
        );
        assert.ok(
          matched,
          `第 ${lesson.id} 关第 ${step + 1} 步 sampleMove [${expectedMove.from}]->[${expectedMove.to}] 必须严格合法`,
        );

        board = applyMove(board, matched);
        redMoves++;

        // 若尚未到最后一步，校验黑方应招（双车错中黑方仅 1 步被迫退将）
        if (step < lesson.sampleMoves.length - 1) {
          const blackLegal = getLegalMoves(board, BLACK);
          assert.ok(blackLegal.length >= 1, `第 ${lesson.id} 关中间步骤黑方应有应招`);
          const reply = blackLegal.length === 1 ? blackLegal[0] : chooseAiMove(board, BLACK, 2);
          board = applyMove(board, reply);
        }
      }

      assert.equal(
        lesson.checkWin({ board, redMoves }),
        true,
        `第 ${lesson.id} 关按 sampleMoves 走完必须通关`,
      );
    });
  }
});

test('Progress Sanitization & Voice Map Contract', async (t) => {
  await t.test('sanitizeProgress normalizes corrupt, out-of-range, and duplicate progress data', () => {
    assert.deepEqual(sanitizeProgress(null, 8), {
      completedLessons: [],
      aiWins: 0,
      localGames: 0,
      bestDifficulty: 1,
      muted: false,
    });

    assert.deepEqual(
      sanitizeProgress(
        {
          completedLessons: [3, 1, 3, 0, 99, 'bad', 8, 2.5],
          aiWins: 4.9,
          localGames: -2,
          bestDifficulty: 99,
          muted: 1,
        },
        8,
      ),
      {
        completedLessons: [1, 3, 8],
        aiWins: 4,
        localGames: 0,
        bestDifficulty: 1,
        muted: true,
      },
    );
  });

  await t.test('voice-map.js exports VOICE_MAP object and 12 kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null);
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.equal(typeof item.key, 'string');
      assert.ok(item.key.length > 0);
      assert.equal(typeof item.text, 'string');
      assert.ok(item.text.length >= 6);
      assert.equal(keys.has(item.key), false, `语音 key 不可重复: ${item.key}`);
      keys.add(item.key);
    }

    const byKey = Object.fromEntries(VOICE_SCRIPTS.map((s) => [s.key, s.text]));
    assert.ok(byKey.check?.includes('将军啦'));
    assert.ok(byKey.capture?.includes('吃掉啦'));
    assert.ok(byKey.welcome);
    assert.ok(byKey.hint);
    assert.ok(byKey.red_win);
    assert.ok(byKey.black_win);
  });
});
