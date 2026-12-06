// 围棋小博士 (weiqi-academy) - 8 关互动实战教学（全部基于 engine.js 真实落子验证）
import {
  BLACK,
  WHITE,
  EMPTY,
  createEmptyBoard,
  createGameState,
  getGroup,
  playMove,
} from './engine.js';

function buildBoard(blackStones, whiteStones) {
  const board = createEmptyBoard();
  for (const [r, c] of blackStones) {
    board[r][c] = BLACK;
  }
  for (const [r, c] of whiteStones) {
    board[r][c] = WHITE;
  }
  return board;
}

function isTwoTrueEyesAlive(state, anchorR, anchorC) {
  const grp = getGroup(state.board, anchorR, anchorC);
  if (!grp || grp.color !== BLACK || grp.liberties.length < 2) return false;
  const whiteProbeState = {
    ...state,
    turn: WHITE,
    prevBoardKey: null,
    koPoint: null,
    gameOver: false,
  };
  for (const lib of grp.liberties) {
    const res = playMove(whiteProbeState, lib.r, lib.c);
    if (res.ok || res.reason !== 'suicide') {
      return false;
    }
  }
  return true;
}

export const LESSONS = [
  {
    id: 1,
    title: '认识「气」与提子',
    shortTitle: '气与提子',
    concept: '气与提子',
    goalText: '中间的白棋只剩最后 1 口气啦！点下黑棋堵住这口气，把它提掉吧！',
    voiceKey: 'liberty',
    setup: {
      black: [
        [3, 4],
        [5, 4],
        [4, 3],
      ],
      white: [[4, 4]],
      turn: BLACK,
    },
    sampleMoves: [[4, 5]],
    hint: '看看棋盘正中央亮着红字「1」的白棋，它上下左三边都被堵住了，只剩右边最后一个空交叉点，点下去吧！',
    explain:
      '每颗棋子上下左右紧挨着的空交叉点叫做「气」。当对手棋子的气全部被堵住变成 0 时，就可以把它从棋盘上「提子」吃掉！',
    targetCheck(state) {
      return state.captures[BLACK] >= 1;
    },
    aiReply(state) {
      if (state.board[4][4] === WHITE && state.board[4][5] === EMPTY) {
        return {
          r: 4,
          c: 5,
          refuted: true,
          feedback: '白棋从右边最后一口气逃出来长气啦！先点「悔棋」，堵住白棋紧挨着的右边空点吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '还没有提掉白棋哦，点「悔棋」找找白棋紧挨着的最后一口气吧！',
      };
    },
  },
  {
    id: 2,
    title: '抱团长气逃跑',
    shortTitle: '抱团长气',
    concept: '连子长气',
    goalText: '中间那颗孤单的黑子被白棋「叫吃」只剩 1 口气了！快连接右边的小伙伴把气变多逃脱吧！',
    voiceKey: 'connect',
    setup: {
      black: [
        [4, 4],
        [4, 6],
        [3, 6],
        [5, 6],
      ],
      white: [
        [3, 4],
        [5, 4],
        [4, 3],
      ],
      turn: BLACK,
    },
    sampleMoves: [[4, 5]],
    hint: '红字「1」的黑子和右边三颗黑棋之间只隔了一个空位，下在中间搭起桥梁，就能瞬间长出 7 口气！',
    explain:
      '同色棋子上下左右连成一片后，它们所有的气会合并共享！被叫吃时别慌张，赶紧和同伴「抱团连起来」就能化险为夷！',
    targetCheck(state) {
      if (state.board[4][4] !== BLACK) return false;
      const grp = getGroup(state.board, 4, 4);
      return Boolean(grp && grp.liberties.length >= 3);
    },
    aiReply(state) {
      if (state.board[4][5] === EMPTY) {
        return {
          r: 4,
          c: 5,
          refuted: true,
          feedback: '哎呀，孤单的黑棋没来得及和同伴连接，被白棋提掉啦！点「悔棋」把中间桥接起来吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '点「悔棋」再试试把危险的黑子和右边伙伴连成一片吧！',
      };
    },
  },
  {
    id: 3,
    title: '识破「禁着点」',
    shortTitle: '禁着点',
    concept: '先紧外气再提子',
    goalText: '直接往白棋怀里的虎口钻是自杀「禁着点」！先堵住白棋外围的气，再一口吃掉整片白棋吧！',
    voiceKey: 'illegal_suicide',
    setup: {
      black: [
        [0, 2],
        [1, 2],
        [2, 3],
        [2, 4],
        [2, 5],
        [1, 6],
      ],
      white: [
        [0, 3],
        [1, 3],
        [1, 4],
        [1, 5],
        [0, 5],
      ],
      turn: BLACK,
    },
    sampleMoves: [
      [0, 6],
      [0, 4],
    ],
    hint: '白棋现在有 2 口气：里面虎口 1 口，右上角边线外面还有 1 口。第一步先堵住右上角外围那口气，第二步再点进虎口全吃！',
    explain:
      '往没有气、又不能提掉对手的点落子叫「禁着点（自杀）」，规则不允许。但是先紧掉对手外围的气，让它只剩最后 1 口气时，虎口就能变成合法提子点啦！',
    targetCheck(state) {
      return state.captures[BLACK] >= 5;
    },
    aiReply(state) {
      // 如果黑棋已经先堵住了外围 (0, 6)，白棋只剩内部 (0, 4)（白棋自己也不能填自杀），白棋无奈走远处
      if (state.board[0][6] === BLACK) {
        const waitMove = state.board[7][7] === EMPTY ? [7, 7] : [7, 6];
        return {
          r: waitMove[0],
          c: waitMove[1],
          refuted: false,
          stepTip: '太机智了！外围的气紧掉后，白棋只剩虎口 1 口气啦！现在点进刚才的虎口，一口吃掉 5 颗白棋吧！',
        };
      }
      // 否则白棋立刻从外围 (0, 6) 逃出长气
      if (state.board[0][6] === EMPTY) {
        return {
          r: 0,
          c: 6,
          refuted: true,
          feedback: '白棋从右上角外围跑出来长气啦！点「悔棋」，先堵住白棋右上角外围的那口气吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '先紧掉外围的气，再进虎口提子哦，点「悔棋」试试吧！',
      };
    },
  },
  {
    id: 4,
    title: '双打吃（一石二鸟）',
    shortTitle: '双打吃',
    concept: '双打吃',
    goalText: '棋盘中央有两块各剩 2 口气的白棋！找准关键交叉点，一招同时叫吃两块白棋，再吃掉其中一块！',
    voiceKey: 'tactic',
    setup: {
      black: [
        [2, 4],
        [2, 5],
        [3, 5],
        [5, 4],
        [5, 5],
      ],
      white: [
        [3, 4],
        [4, 5],
      ],
      turn: BLACK,
    },
    sampleMoves: [
      [4, 4],
      [4, 6],
    ],
    hint: '看看两颗白棋共同挨着的那个正中间交叉点！落下去同时让两颗白棋都亮红字「1」，对手顾头不顾尾，下步就能吃掉一颗！',
    explain:
      '「双打吃」就是落一子同时让对手两块棋都只剩 1 口气。对手一次只能走一步，救了一块就救不了另一块，就像「一石二鸟」一样厉害！',
    targetCheck(state) {
      return state.captures[BLACK] >= 1;
    },
    aiReply(state) {
      const w1 = getGroup(state.board, 3, 4);
      const w2 = getGroup(state.board, 4, 5);
      // 第一步成功双打吃：两块白棋都只剩 1 口气
      if (w1 && w2 && w1.liberties.length === 1 && w2.liberties.length === 1) {
        return {
          r: 3,
          c: 3,
          refuted: false,
          stepTip: '漂亮的双打吃！白棋只能先救上面那一颗，快把右边只剩 1 口气的白棋提掉吧！',
        };
      }
      // 第二步黑棋忘记提掉右边只剩 1 口气的白棋
      if (state.board[4][4] === BLACK && w2 && w2.liberties.length === 1 && state.board[4][6] === EMPTY) {
        return {
          r: 4,
          c: 6,
          refuted: true,
          feedback: '白棋把右边那颗也救走啦！点「悔棋」，快去提掉亮着红字「1」的白棋吧！',
        };
      }
      // 第一步没有下在 (4, 4)，白棋抢先连成一片
      if (state.board[4][4] === EMPTY) {
        return {
          r: 4,
          c: 4,
          refuted: true,
          feedback: '白棋抢先下在中间连成一片逃走啦！点「悔棋」，找找能同时叫吃两颗白棋的中间点吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '点「悔棋」再想想怎么同时叫吃两颗白棋吧！',
      };
    },
  },
  {
    id: 5,
    title: '门吃：关上逃生大门',
    shortTitle: '门吃围捕',
    concept: '门吃',
    goalText: '上边的白棋有 2 口气，一个通向边线、一个通向宽阔中央！快关上中央的大门，把它彻底关在门里吃掉！',
    voiceKey: 'tactic',
    setup: {
      black: [
        [0, 3],
        [1, 3],
        [1, 5],
      ],
      white: [[1, 4]],
      turn: BLACK,
    },
    sampleMoves: [
      [2, 4],
      [0, 5],
    ],
    hint: '千万别从顶边把白棋往中央赶！第一步先堵住白棋正下方通向中央的出口，第二步等白棋撞墙后再顺手全吃！',
    explain:
      '「门吃」就像关门捉小偷：如果对手背靠边线或己方铜墙铁壁，一定要先堵住它通向开阔中央的「大门」，把它逼进死胡同里一网打尽！',
    targetCheck(state) {
      return state.captures[BLACK] >= 2 || (state.board[1][4] === EMPTY && state.captures[BLACK] >= 1);
    },
    aiReply(state) {
      // 第一步关上大门 (2, 4) 成功！白棋被迫贴边逃到 (0, 4)
      if (state.board[2][4] === BLACK && state.board[0][4] === EMPTY) {
        return {
          r: 0,
          c: 4,
          refuted: false,
          stepTip: '大门关得严严实实！白棋贴着顶边也只剩最后 1 口气啦，快堵住右边一口气全吃！',
        };
      }
      // 白棋已经贴边到 (0, 4)，黑棋第二步没堵 (0, 5)
      if (state.board[0][4] === WHITE && state.board[0][5] === EMPTY) {
        return {
          r: 0,
          c: 5,
          refuted: true,
          feedback: '差一点点，白棋顺着顶边溜走啦！点「悔棋」，堵住顶边右边那最后 1 口气吧！',
        };
      }
      // 第一步没关 (2, 4)，白棋立刻逃往宽阔中央
      if (state.board[2][4] === EMPTY) {
        return {
          r: 2,
          c: 4,
          refuted: true,
          feedback: '哎呀，大门没关上，白棋跑到宽阔中央长出 3 口气逃脱啦！点「悔棋」，先从下方把大门关上吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '点「悔棋」试试先堵住白棋通往中央的出口哦！',
      };
    },
  },
  {
    id: 6,
    title: '扑与倒扑（巧设陷阱）',
    shortTitle: '扑与倒扑',
    concept: '扑与倒扑',
    goalText: '直接从右边叫吃，白棋就会连回左边同伴逃生！勇敢送吃 1 颗黑子进虎口「扑」，再反手把整块白棋一锅端！',
    voiceKey: 'tactic',
    setup: {
      black: [
        [1, 2],
        [2, 2],
        [2, 3],
        [2, 4],
        [0, 5],
        [1, 5],
      ],
      white: [
        [0, 1],
        [0, 2],
        [1, 3],
        [1, 4],
      ],
      turn: BLACK,
    },
    sampleMoves: [
      [0, 3],
      [0, 3],
    ],
    hint: '第一步下在顶边两块白棋中间的虎口「扑」进去送吃一子；等白棋贪吃提掉后，立刻再点回同一个位置反提 3 颗白棋！',
    explain:
      '「倒扑」是围棋里超级酷的陷阱：故意送吃 1 颗子（扑），对手吃掉后反倒自己缩成只剩 1 口气的大块棋，我们立刻反手提掉一大片！因为局面不会重复，这不算打劫哦！',
    targetCheck(state) {
      return state.captures[BLACK] >= 3;
    },
    aiReply(state) {
      // 第一步黑棋勇敢扑在 (0, 3)，白棋吃掉这颗黑子
      if (state.board[0][3] === BLACK && state.board[0][4] === EMPTY) {
        return {
          r: 0,
          c: 4,
          refuted: false,
          stepTip: '白棋上当啦！它贪吃掉你 1 颗子，自己 3 颗白子连在一起反而只剩 1 口气！快在刚才的位置反手全吃！',
        };
      }
      // 白棋已经提掉扑子占了 (0, 4)，但黑棋没立刻反提 (0, 3)
      if (state.board[0][4] === WHITE && state.board[0][3] === EMPTY) {
        return {
          r: 0,
          c: 3,
          refuted: true,
          feedback: '白棋赶紧补棋连回家啦！刚才反提 3 颗子不算打劫，点「悔棋」立刻落子反吃吧！',
        };
      }
      // 第一步黑棋没下 (0, 3)，白棋立刻在 (0, 3) 连接左边逃生
      if (state.board[0][3] === EMPTY) {
        return {
          r: 0,
          c: 3,
          refuted: true,
          feedback: '白棋抢先连上左边的同伴长气逃生啦！点「悔棋」，试试先往两块白棋中间「扑」进去设陷阱吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '点「悔棋」试试用「扑」切断白棋的联络吧！',
      };
    },
  },
  {
    id: 7,
    title: '征子入门（步步紧逼）',
    shortTitle: '征子追击',
    concept: '征子',
    goalText: '每一步都把白棋叫吃，像楼梯一样一左一右把它赶到顶边吃掉！注意别让它往宽阔处长出 3 口气哦！',
    voiceKey: 'atari',
    setup: {
      black: [
        [1, 4],
        [2, 4],
        [3, 4],
        [3, 5],
      ],
      white: [[2, 5]],
      turn: BLACK,
    },
    sampleMoves: [
      [2, 6],
      [0, 5],
      [1, 7],
      [0, 7],
    ],
    hint: '口诀「扭羊头，往边赶」：先堵住白棋右侧把它往上赶，再从上方压住往右赶，最后封住右侧把白棋撞死在顶边！',
    explain:
      '「征子」又叫「扭羊头」，是连续不断叫吃对手、逼着对手走出楼梯形状直到撞上棋盘边线被全歼的经典招法！',
    targetCheck(state) {
      return state.captures[BLACK] >= 4 || (state.board[2][5] === EMPTY && state.captures[BLACK] >= 1);
    },
    aiReply(state) {
      const wg = getGroup(state.board, 2, 5);
      if (!wg) return null;

      // 白棋只剩 1 口气时，白棋向该唯一气口逃跑
      if (wg.liberties.length === 1) {
        const esc = wg.liberties[0];
        const sim = playMove(state, esc.r, esc.c);
        const after = sim.ok ? getGroup(sim.state.board, 2, 5) : null;
        const libsAfter = after ? after.liberties.length : 0;

        // 正确征子第 1 步：(2,6) 后白逃 (1,5)
        if (esc.r === 1 && esc.c === 5 && libsAfter === 2) {
          return {
            r: 1,
            c: 5,
            refuted: false,
            stepTip: '开局漂亮！白棋往上逃了，继续从最上方压住它，别让它往左上跑！',
          };
        }
        // 正确征子第 2 步：(0,5) 后白逃 (1,6)
        if (esc.r === 1 && esc.c === 6 && libsAfter === 2) {
          return {
            r: 1,
            c: 6,
            refuted: false,
            stepTip: '好节奏！白棋像爬楼梯一样又被逼得只剩 2 口气，继续从右侧拦住它！',
          };
        }
        // 正确征子第 3 步：(1,7) 后白被迫撞顶边 (0,6)，只剩 1 口气！
        if (esc.r === 0 && esc.c === 6 && libsAfter === 1) {
          return {
            r: 0,
            c: 6,
            refuted: false,
            stepTip: '白棋撞到顶边无路可逃，只剩最后 1 口气啦！一举提掉这 4 颗白棋吧！',
          };
        }
        // 方向赶反了（例如走 (1,5) 放白棋往右下逃出 3 气，或走 (1,6) 放白棋往 (0,5) 两侧逃脱）
        return {
          r: esc.r,
          c: esc.c,
          refuted: true,
          feedback: '追击方向反啦！白棋逃向开阔地带长出逃生通道了，点「悔棋」换另一侧把它往顶边赶吧！',
        };
      }

      // 黑棋这一步根本没把白棋叫吃，白棋挑气最多的方向逃脱
      let bestLib = wg.liberties[0];
      let bestScore = -1;
      for (const lib of wg.liberties) {
        const sim = playMove(state, lib.r, lib.c);
        if (!sim.ok) continue;
        const after = getGroup(sim.state.board, 2, 5);
        const s = after ? after.liberties.length : 0;
        if (s > bestScore) {
          bestScore = s;
          bestLib = lib;
        }
      }
      return {
        r: bestLib.r,
        c: bestLib.c,
        refuted: true,
        feedback: '这步没有叫吃白棋，它趁机长气逃跑啦！征子要每一步紧贴着叫吃哦，点「悔棋」再试！',
      };
    },
  },
  {
    id: 8,
    title: '做出「两只真眼」活棋',
    shortTitle: '两只真眼',
    concept: '双真眼活棋',
    goalText: '黑棋被白棋团团包围，里面只剩一排 3 个空点！在最关键的一点落子，隔出两只分开的「真眼」永不被吃！',
    voiceKey: 'two_eyes',
    setup: {
      black: [
        [0, 2],
        [1, 2],
        [1, 3],
        [1, 4],
        [1, 5],
        [1, 6],
        [0, 6],
      ],
      white: [
        [0, 1],
        [1, 1],
        [2, 2],
        [2, 3],
        [2, 4],
        [2, 5],
        [2, 6],
        [1, 7],
        [0, 7],
      ],
      turn: BLACK,
    },
    sampleMoves: [[0, 4]],
    hint: '一排 3 个空位，下在最正中间那个点，就能把大房间分成左右两只独立的小眼睛！白棋两头都是禁着点，永远吃不掉你！',
    explain:
      '一块棋只要拥有「两只分开的真眼」，对手不管点进哪一只眼都属于自杀禁着点，永远无法同时堵住两口气——这就是围棋里最神奇的「活棋」！',
    targetCheck(state) {
      return isTwoTrueEyesAlive(state, 1, 4);
    },
    aiReply(state) {
      // 黑棋下偏了，白棋趁机点进中间 (0, 4) 破眼！
      if (state.board[0][4] === EMPTY) {
        return {
          r: 0,
          c: 4,
          refuted: true,
          feedback: '哎呀，白棋抢先点进中间破眼啦！只剩连在一起的一块空地会变成「假活」，点「悔棋」下在正中间隔成两只真眼吧！',
        };
      }
      const fallback = [
        [0, 3],
        [0, 5],
      ].find(([r, c]) => state.board[r][c] === EMPTY);
      if (fallback) {
        return {
          r: fallback[0],
          c: fallback[1],
          refuted: true,
          feedback: '白棋闯进来破眼啦！点「悔棋」下在 3 个空位的正中间，做出两只分开的小真眼吧！',
        };
      }
      return {
        r: -1,
        c: -1,
        refuted: true,
        feedback: '点「悔棋」下在正中间把空间一分为二，做出两只真眼吧！',
      };
    },
  },
];

export function createLessonState(lesson) {
  return createGameState({
    board: buildBoard(lesson.setup.black, lesson.setup.white),
    turn: lesson.setup.turn ?? BLACK,
    mode: 'lesson',
  });
}

/**
 * Pure step helper for interactive lessons & unit tests.
 * Applies Black's move, checks win condition, and computes White's teaching reply if needed.
 */
export function stepLesson(lesson, state, r, c) {
  const moveRes = playMove(state, r, c);
  if (!moveRes.ok) {
    return {
      ok: false,
      reason: moveRes.reason,
      message: moveRes.message,
      state,
      solved: false,
      refuted: false,
    };
  }

  const stateAfterBlack = moveRes.state;
  if (lesson.targetCheck(stateAfterBlack)) {
    return {
      ok: true,
      solved: true,
      refuted: false,
      stateAfterBlack,
      state: { ...stateAfterBlack, gameOver: true, winner: BLACK, winReason: 'lesson_clear' },
      captured: moveRes.captured,
      atariGroups: moveRes.atariGroups,
      aiMove: null,
      feedback: lesson.explain,
    };
  }

  const reply = lesson.aiReply ? lesson.aiReply(stateAfterBlack, { r, c }) : null;
  if (!reply || reply.r < 0 || reply.c < 0) {
    return {
      ok: true,
      solved: false,
      refuted: true,
      stateAfterBlack,
      state: stateAfterBlack,
      captured: moveRes.captured,
      atariGroups: moveRes.atariGroups,
      aiMove: null,
      feedback: reply?.feedback || '再试一次吧！',
    };
  }

  const aiRes = playMove(stateAfterBlack, reply.r, reply.c);
  const stateAfterAi = aiRes.ok ? aiRes.state : stateAfterBlack;

  return {
    ok: true,
    solved: false,
    refuted: Boolean(reply.refuted),
    stateAfterBlack,
    state: stateAfterAi,
    captured: moveRes.captured,
    atariGroups: moveRes.atariGroups,
    aiMove: aiRes.ok ? { r: reply.r, c: reply.c, captured: aiRes.captured } : null,
    feedback: reply.refuted ? reply.feedback : reply.stepTip || '继续下一手！',
  };
}
