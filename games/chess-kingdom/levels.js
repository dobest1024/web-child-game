// 国际象棋王国 (chess-kingdom) - 8 关互动教学闯关 & 棋子走法指南
import {
  WHITE,
  BLACK,
  createCustomState,
  getGameStatus,
  isInCheck,
  isSquareAttacked,
  coordsToSquare,
  squareToCoords,
  getLegalMoves,
} from './engine.js';

export const PIECE_GUIDE = [
  { type: 'K', name: '国王', rule: '每次向周围 8 个方向走 1 格，绝不能走进危险格；还能和车配合王车易位！' },
  { type: 'Q', name: '皇后', rule: '棋盘上最全能的棋子！横着、竖着、斜着都能走任意格（不能跳过棋子）。' },
  { type: 'R', name: '车', rule: '像小火车一样横着或竖着走直线，步数不限，威力强大！' },
  { type: 'B', name: '象', rule: '专门沿斜线奔跑，白格象永远走白格，黑格象永远走黑格。' },
  { type: 'N', name: '马', rule: '走“L 型（日字）”，先直走 2 格再拐 1 格，是唯一能跨过棋子飞跃的骑士！' },
  { type: 'P', name: '兵', rule: '向前直走 1 格（出发第 1 步可走 2 格），斜前方吃子；冲到底线可升变皇后！' },
];

export const LESSONS = [
  {
    id: 1,
    shortTitle: '车象出击',
    title: '第 1 课：车与象出击',
    badge: '直线与斜线',
    pieceFocus: ['R', 'B'],
    goalText: '车走直线，象走斜线！分别用白车和白象吃掉棋盘上的两个黑兵吧。',
    targetSquares: ['e6', 'g5'],
    setup: {
      pieces: [
        { sq: 'a1', color: WHITE, type: 'K' },
        { sq: 'a6', color: WHITE, type: 'R' },
        { sq: 'c1', color: WHITE, type: 'B' },
        { sq: 'h8', color: BLACK, type: 'K' },
        { sq: 'e6', color: BLACK, type: 'P' },
        { sq: 'g5', color: BLACK, type: 'P' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'a6', to: 'e6' },
      { from: 'h8', to: 'g8' },
      { from: 'c1', to: 'g5' },
    ],
    hint: '白车在 a6，向右直走吃掉 e6 的黑兵；白象在 c1，沿斜线一路飞向 g5 吃掉另一个黑兵！',
    explain: '车负责横竖直线进攻，象负责斜线远程偷袭！把直线和斜线配合起来，就能控制大片棋盘啦！',
    voiceKey: 'win',
    evaluate(state, move) {
      const hasE6 = Boolean(state.board[2][4] && state.board[2][4].color === BLACK);
      const hasG5 = Boolean(state.board[3][6] && state.board[3][6].color === BLACK);

      if (!hasE6 && !hasG5) {
        return {
          status: 'won',
          message: '太棒了！车走直线、象走斜线，两个目标全部拿下！',
        };
      }

      if (move.captured && move.captured.type === 'P') {
        const toSq = coordsToSquare(move.to.r, move.to.c);
        const remaining = hasE6 ? 'e6 的黑兵（用白车走直线）' : 'g5 的黑兵（用白象走斜线）';
        return {
          status: 'continue',
          replyMove: { from: 'h8', to: 'g8' },
          voiceKey: 'capture',
          message: `漂亮！成功吃掉 ${toSq} 的黑兵！黑王躲开了，接着去吃掉 ${remaining} 吧！`,
        };
      }

      return {
        status: 'retry',
        message: '这一步没有吃到黑兵哦！选中白车走横线去 e6，或者选中白象走斜线去 g5 试试！',
      };
    },
  },

  {
    id: 2,
    shortTitle: '全能皇后',
    title: '第 2 课：全能皇后登场',
    badge: '横竖斜全能',
    pieceFocus: ['Q'],
    goalText: '皇后集成了车和象的全部本领！一招沿斜线直取黑方守备空虚的黑车吧。',
    targetSquares: ['h5'],
    setup: {
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'd1', color: WHITE, type: 'Q' },
        { sq: 'd3', color: WHITE, type: 'P' },
        { sq: 'f2', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
        { sq: 'a8', color: BLACK, type: 'K' },
        { sq: 'a7', color: BLACK, type: 'P' },
        { sq: 'b7', color: BLACK, type: 'P' },
        { sq: 'h5', color: BLACK, type: 'R' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'd1', to: 'h5' },
    ],
    hint: '点选 d1 的白皇后，沿着向右上方敞开的斜线 d1 → h5，一口吃掉黑车！',
    explain: '皇后横、竖、斜 8 个方向都能远距离出击，价值高达 9 分，是棋盘上最耀眼的超级明星！',
    voiceKey: 'win',
    evaluate(state, move) {
      if (move.piece.type === 'Q' && move.captured && move.captured.type === 'R') {
        return {
          status: 'won',
          message: '一击命中！全能皇后沿斜线精准拿下了黑车！',
        };
      }
      return {
        status: 'retry',
        message: '再仔细看看皇后的斜线路径！点选 d1 的白皇后，直接飞向 h5 吃掉黑车吧！',
      };
    },
  },

  {
    id: 3,
    shortTitle: '骑士飞跃',
    title: '第 3 课：骑士「L 型」飞跃',
    badge: '跨越障碍',
    pieceFocus: ['N'],
    goalText: '前面的小兵排成了一道高墙！发动骑士的「L 型」跳跃，跨过障碍吃掉黑皇后！',
    targetSquares: ['f5'],
    setup: {
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'd4', color: WHITE, type: 'N' },
        { sq: 'c4', color: WHITE, type: 'P' },
        { sq: 'd3', color: WHITE, type: 'P' },
        { sq: 'd5', color: WHITE, type: 'P' },
        { sq: 'e5', color: WHITE, type: 'P' },
        { sq: 'f4', color: WHITE, type: 'P' },
        { sq: 'a8', color: BLACK, type: 'K' },
        { sq: 'a7', color: BLACK, type: 'P' },
        { sq: 'b7', color: BLACK, type: 'P' },
        { sq: 'f5', color: BLACK, type: 'Q' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'd4', to: 'f5' },
    ],
    hint: '点选 d4 的白马：向右走 2 格再向上拐 1 格，直接跳过小兵墙落在 f5 吃掉黑皇后！',
    explain: '骑士（马）是国际象棋里唯一能“腾空越子”的棋子！无论前面有多少棋子挡路，L 型跳跃都能轻松飞越！',
    voiceKey: 'win',
    evaluate(state, move) {
      if (move.piece.type === 'N' && move.captured && move.captured.type === 'Q') {
        return {
          status: 'won',
          message: '潇洒飞跃！白马跳过小兵城墙，稳稳吃掉黑皇后！',
        };
      }
      return {
        status: 'retry',
        message: '小兵墙拦不住勇敢的骑士！点选 d4 的白马，跳出“日字”直取 f5 的黑皇后吧！',
      };
    },
  },

  {
    id: 4,
    shortTitle: '小兵升变',
    title: '第 4 课：小兵底线变皇后',
    badge: '华丽升变',
    pieceFocus: ['P', 'Q'],
    goalText: '冲刺最后一步！把 e7 的白兵推到第 8 行底线，选择升变为「皇后」并立刻将军！',
    targetSquares: ['e8'],
    setup: {
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'e7', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
        { sq: 'h8', color: BLACK, type: 'K' },
        { sq: 'g7', color: BLACK, type: 'P' },
        { sq: 'h7', color: BLACK, type: 'P' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'e7', to: 'e8', promotion: 'Q' },
    ],
    hint: '把 e7 的白兵往前推到 e8，在弹出的升变窗口里选择「皇后」，立刻完成将军绝杀！',
    explain: '别小看冲锋的小兵！只要一路坚持走到对方底线，就能华丽变身成为强大的皇后（或车、象、马）！',
    voiceKey: 'promotion',
    evaluate(state, move) {
      if (move.promotion === 'Q' && isInCheck(state, BLACK)) {
        return {
          status: 'won',
          message: '小兵升变大皇后！同时立刻对黑王发出将军绝杀，太震撼啦！',
        };
      }
      if (move.promotion && move.promotion !== 'Q') {
        return {
          status: 'retry',
          message: '升变成功啦，不过这一关请点击选择「皇后」，体验最强大的底线变后哦！',
        };
      }
      return {
        status: 'retry',
        message: '把 e7 的白兵直接往前推到 e8 底线，就能触发神奇的升变弹窗啦！',
      };
    },
  },

  {
    id: 5,
    shortTitle: '王车易位',
    title: '第 5 课：王车易位护国王',
    badge: '城堡防御',
    pieceFocus: ['K', 'R'],
    goalText: '国王和车都还没动过，中间也清空啦！点击白王走到 g1，一步完成王车易位！',
    targetSquares: ['g1'],
    setup: {
      pieces: [
        { sq: 'e1', color: WHITE, type: 'K' },
        { sq: 'h1', color: WHITE, type: 'R' },
        { sq: 'f2', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
        { sq: 'c4', color: WHITE, type: 'B' },
        { sq: 'f3', color: WHITE, type: 'N' },
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'a8', color: BLACK, type: 'R' },
        { sq: 'h8', color: BLACK, type: 'R' },
        { sq: 'e5', color: BLACK, type: 'P' },
        { sq: 'f7', color: BLACK, type: 'P' },
        { sq: 'g7', color: BLACK, type: 'P' },
        { sq: 'h7', color: BLACK, type: 'P' },
        { sq: 'e7', color: BLACK, type: 'B' },
        { sq: 'c6', color: BLACK, type: 'N' },
      ],
      turn: WHITE,
      castling: { wK: true, wQ: false, bK: true, bQ: true },
    },
    sampleMoves: [
      { from: 'e1', to: 'g1' },
    ],
    hint: '先点击 e1 的白王，你会看到 g1 出现金色王车易位提示圈，点一下 g1，白王和白车就会同时换位！',
    explain: '王车易位是一局里唯一可以一步同时移动两个棋子的绝招：国王躲进小兵后方的安全城堡，车也顺势出动参加战斗！记住：易位路径不能被敌军攻击，且王和车之前都不能移动过。',
    voiceKey: 'castling',
    evaluate(state, move) {
      if (move.castling === 'K' || move.castling === 'Q') {
        return {
          status: 'won',
          message: '王车易位成功！白王安全藏进城堡，白车也冲到了 f1 支援战斗！',
        };
      }
      return {
        status: 'retry',
        message: '这一步不是王车易位哦！点击 e1 的白王，让它向右跨两格走到 g1 吧！',
      };
    },
  },

  {
    id: 6,
    shortTitle: '底线将死',
    title: '第 6 课：底线车一招将死',
    badge: '经典杀法',
    pieceFocus: ['R'],
    goalText: '黑王被自己前面的三个小兵挡住了去路！把白车冲上第 8 行底线，一招将死黑王！',
    targetSquares: ['g8'],
    setup: {
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'd1', color: WHITE, type: 'R' },
        { sq: 'f2', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
        { sq: 'g8', color: BLACK, type: 'K' },
        { sq: 'f7', color: BLACK, type: 'P' },
        { sq: 'g7', color: BLACK, type: 'P' },
        { sq: 'h7', color: BLACK, type: 'P' },
        { sq: 'a6', color: BLACK, type: 'R' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'd1', to: 'd8' },
    ],
    hint: '点选 d1 的白车，沿着宽阔的 d 线一路冲到 d8，把黑王封死在底线！',
    explain: '这就是国际象棋里最著名的「底线闷杀（Back-Rank Mate）」！小兵虽然能保护国王，但如果没留透气孔，国王也会被底线飞来的车一招将死哦！',
    voiceKey: 'checkmate',
    evaluate(state) {
      if (getGameStatus(state) === 'checkmate') {
        return {
          status: 'won',
          message: 'Checkmate 将死啦！白车冲上底线，黑王无路可逃！',
        };
      }
      return {
        status: 'retry',
        message: '还差一点就能一招将死啦！让 d1 的白车沿着竖线直冲到底线 d8 试试！',
      };
    },
  },

  {
    id: 7,
    shortTitle: '骑士双抽',
    title: '第 7 课：骑士双抽绝技',
    badge: '一箭双雕',
    pieceFocus: ['N'],
    goalText: '找一个神奇的跳马落点，同时将军黑王、又捉住黑车，再趁机赢下黑车！',
    targetSquares: ['e8', 'a8'],
    setup: {
      pieces: [
        { sq: 'g1', color: WHITE, type: 'K' },
        { sq: 'd5', color: WHITE, type: 'N' },
        { sq: 'f2', color: WHITE, type: 'P' },
        { sq: 'g2', color: WHITE, type: 'P' },
        { sq: 'h2', color: WHITE, type: 'P' },
        { sq: 'e8', color: BLACK, type: 'K' },
        { sq: 'a8', color: BLACK, type: 'R' },
        { sq: 'f7', color: BLACK, type: 'P' },
        { sq: 'g7', color: BLACK, type: 'P' },
        { sq: 'h7', color: BLACK, type: 'P' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'd5', to: 'c7' },
      { from: 'e8', to: 'e7' },
      { from: 'c7', to: 'a8' },
    ],
    hint: '第 1 步把 d5 的白马跳到 c7，同时将军黑王和捉住 a8 的黑车；等黑王逃开后，第 2 步吃掉黑车！',
    explain: '骑士最拿手的战术就是「皇家双抽（Fork）」！因为对方必须先救国王，所以只能眼睁睁看着黑车被白马吃掉！',
    voiceKey: 'fork',
    evaluate(state, move) {
      if (move.piece.type === 'N' && move.captured && move.captured.type === 'R') {
        return {
          status: 'won',
          message: '大获全胜！白马靠双抽绝技成功赢下了黑车！',
        };
      }
      const toSq = coordsToSquare(move.to.r, move.to.c);
      const attacksRook = isSquareAttacked(state.board, 0, 0, WHITE);
      if (move.piece.type === 'N' && toSq === 'c7' && isInCheck(state, BLACK) && attacksRook) {
        return {
          status: 'continue',
          replyMove: { from: 'e8', to: 'e7' },
          voiceKey: 'fork',
          message: '哇！骑士双抽成功！将军并同时捉住了黑车！黑王被迫躲去 e7，快跳马吃掉 a8 黑车吧！',
        };
      }
      if (move.piece.type === 'N' && attacksRook && !isInCheck(state, BLACK)) {
        return {
          status: 'retry',
          message: '这步只捉到黑车却没将军，黑车会立刻逃跑哦！试试跳到 c7 同时“将军 + 捉车”！',
        };
      }
      return {
        status: 'retry',
        message: '再找找能同时攻击 e8 黑王和 a8 黑车的那个神奇格子（c7）吧！',
      };
    },
  },

  {
    id: 8,
    shortTitle: '王后绝杀',
    title: '第 8 课：王后联手将死',
    badge: '终极绝杀',
    pieceFocus: ['Q', 'K'],
    goalText: '白王已经冲到前线为你撑腰啦！把白皇后贴到黑王面前，靠白王保护一招将死！',
    targetSquares: ['g8'],
    setup: {
      pieces: [
        { sq: 'f6', color: WHITE, type: 'K' },
        { sq: 'a7', color: WHITE, type: 'Q' },
        { sq: 'g8', color: BLACK, type: 'K' },
      ],
      turn: WHITE,
      castling: { wK: false, wQ: false, bK: false, bQ: false },
    },
    sampleMoves: [
      { from: 'a7', to: 'g7' },
    ],
    hint: '白王在 f6 正好守着 g7！把 a7 的白皇后向右飞到 g7，贴身将军且黑王不敢吃皇后！',
    explain: '这就是最经典的「王后联手贴身杀（Kiss of Death）」！有己方国王在背后稳稳保护，皇后就能大胆贴近对方国王一招制胜！恭喜你完成全部 8 课，快去对战模式大显身手吧！',
    voiceKey: 'checkmate',
    evaluate(state) {
      if (getGameStatus(state) === 'checkmate') {
        return {
          status: 'won',
          message: '完美绝杀！王后默契配合将死黑王，你已经毕业成为国际象棋小骑士啦！',
        };
      }
      return {
        status: 'retry',
        message: '黑王还有逃跑的空位哦！看看白王 f6 保护着哪一格？把白皇后飞到 g7 贴身将死吧！',
      };
    },
  },
];

export function createLessonState(lesson) {
  return createCustomState(lesson.setup);
}

/**
 * 动态计算当前教学局面的最佳提示走法（适配多步骤教学如第 1 课、第 7 课）
 */
export function getLessonHintMove(lesson, state) {
  if (!lesson || !state) return null;
  const legal = getLegalMoves(state);
  if (legal.length === 0) return null;

  // 第 1 课：无论先吃 e6 还是先吃 g5，都智能指向尚未吃掉的那个黑兵
  if (lesson.id === 1) {
    const capturePawn = legal.find((m) => m.captured && m.captured.type === 'P');
    if (capturePawn) return capturePawn;
  }

  // 第 7 课：如果白马已在 c7，提示吃掉 a8 黑车；否则提示 d5 -> c7
  if (lesson.id === 7) {
    const captureRook = legal.find((m) => m.piece.type === 'N' && m.captured && m.captured.type === 'R');
    if (captureRook) return captureRook;
  }

  // 通用：匹配 sampleMoves 中当前合法的第一步
  for (const sm of lesson.sampleMoves) {
    const from = squareToCoords(sm.from);
    const to = squareToCoords(sm.to);
    const hit = legal.find((m) =>
      m.from.r === from.r &&
      m.from.c === from.c &&
      m.to.r === to.r &&
      m.to.c === to.c &&
      (!sm.promotion || m.promotion === sm.promotion)
    );
    if (hit) return hit;
  }

  return legal[0];
}
