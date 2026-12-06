// 森林斗兽棋 (Jungle Chess) - 7 关互动教学闯关定义（零 DOM 依赖，100% 由 engine.js 校验）
import {
  RED,
  BLUE,
  createCustomState,
  getPieceLegalMoves,
  getGameStatus,
  isRiver,
} from './engine.js';

export const LESSONS = Object.freeze([
  Object.freeze({
    id: 1,
    title: '丛林食物链',
    badge: '强吃弱',
    voiceKey: 'food_chain',
    prompt: '大动物可以吃掉比自己小的动物！选中红方狮子(7)，一口吃掉前方的蓝方灰狼(4)吧！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 5, c: 3, side: RED, rank: 7 }),  // 红狮
        Object.freeze({ r: 3, c: 3, side: RED, rank: 2 }),  // 红猫（对照：打不过狼）
        Object.freeze({ r: 4, c: 3, side: BLUE, rank: 4 }), // 蓝狼（目标）
        Object.freeze({ r: 1, c: 5, side: BLUE, rank: 3 }), // 蓝狗
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 5, c: 3 }), to: Object.freeze({ r: 4, c: 3 }) }),
    ]),
    goalType: 'food_chain',
    hint: '点选桥下的红方狮子(7)，再点正上方蓝方灰狼(4)！小猫(2)等级太低吃不掉灰狼(4)，但狮子(7)可以！',
    explain: '记住丛林食物链：象(8) > 狮(7) > 虎(6) > 豹(5) > 狼(4) > 狗(3) > 猫(2) > 鼠(1)。等级更高或相同就能吃掉对方！',
  }),

  Object.freeze({
    id: 2,
    title: '小鼠逆袭大象！',
    badge: '鼠吃象',
    voiceKey: 'rat_beats_elephant',
    prompt: '蓝方大象(8)威风凛凛，连猛虎(6)都打不过它！快派出神奇的红方小鼠(1)逆袭吃掉大象！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 4, c: 3, side: BLUE, rank: 8 }), // 蓝象（目标）
        Object.freeze({ r: 5, c: 3, side: RED, rank: 6 }),  // 红虎（对照：吃不掉象）
        Object.freeze({ r: 3, c: 3, side: RED, rank: 1 }),  // 红鼠（英雄）
        Object.freeze({ r: 1, c: 1, side: BLUE, rank: 2 }), // 蓝猫
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 3, c: 3 }), to: Object.freeze({ r: 4, c: 3 }) }),
    ]),
    goalType: 'rat_beats_elephant',
    hint: '点选蓝方大象(8)上方的红方小鼠(1)，再直接点击蓝方大象(8)，上演经典“鼠吃象”！',
    explain: '斗兽棋最神奇的反转：虽然大象(8)排第一，但它怕小鼠(1)！陆地小鼠能直接吃大象，大象却不能吃小鼠！',
  }),

  Object.freeze({
    id: 3,
    title: '小鼠游泳过河',
    badge: '水陆规则',
    voiceKey: 'rat_swim',
    prompt: '小狗(3)在河边进不了水，全棋盘只有小鼠(1)会游泳！快让红方小鼠(1)跳进蓝色小河里吧！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 6, c: 1, side: RED, rank: 1 }),  // 红鼠（河岸边）
        Object.freeze({ r: 6, c: 2, side: RED, rank: 3 }),  // 红狗（对照：不能入河）
        Object.freeze({ r: 2, c: 5, side: BLUE, rank: 5 }), // 蓝豹
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 6, c: 1 }), to: Object.freeze({ r: 5, c: 1 }) }),
    ]),
    goalType: 'rat_swim',
    hint: '点选左河岸边的红方小鼠(1)，再点击它正上方闪闪发亮的蓝色河水格，让它扑通游进去！',
    explain: '只有小鼠(1)能够进入小河游泳！注意水陆隔离规则：河里的小鼠不能直接吃岸上的大象，岸上的动物也不能吃河里的小鼠，只有同在河里的两只小鼠才能互吃哦！',
  }),

  Object.freeze({
    id: 4,
    title: '狮虎飞跃跳河',
    badge: '飞跃小河',
    voiceKey: 'river_jump',
    prompt: '猎豹(5)被小河挡住了，但猛虎(6)会飞跃小河！用红方老虎(6)一步跳过小河吃掉对岸蓝方灰狼(4)！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 6, c: 4, side: RED, rank: 6 }),  // 红虎（起跳点）
        Object.freeze({ r: 6, c: 5, side: RED, rank: 5 }),  // 红豹（对照：不会跳河）
        Object.freeze({ r: 2, c: 4, side: BLUE, rank: 4 }), // 蓝狼（对岸目标）
        Object.freeze({ r: 1, c: 1, side: BLUE, rank: 3 }), // 蓝狗
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 6, c: 4 }), to: Object.freeze({ r: 2, c: 4 }) }),
    ]),
    goalType: 'river_jump',
    hint: '点选右河岸边的红方老虎(6)，顺着金色飞跃弧线直接点击对岸的蓝方灰狼(4)！',
    explain: '狮子(7)和老虎(6)站在河岸边时，只要整条河道上没有小鼠挡路，就可以横向或纵向一步飞过小河，并直接吃掉对岸弱于或等于自己的敌人！',
  }),

  Object.freeze({
    id: 5,
    title: '河中小鼠拦老虎',
    badge: '河道阻截',
    voiceKey: 'rat_block',
    prompt: '警报！对岸蓝方老虎(6)正盯着我方小狗(3)准备跳河！快把红方小鼠(1)游进河道精准挡住跳河路线！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 2, c: 2, side: BLUE, rank: 6 }), // 蓝虎（准备跳河）
        Object.freeze({ r: 6, c: 2, side: RED, rank: 3 }),  // 红狗（危险目标）
        Object.freeze({ r: 4, c: 3, side: RED, rank: 1 }),  // 红鼠（阻截英雄）
      ]),
    }),
    dangerArc: Object.freeze({
      from: Object.freeze({ r: 2, c: 2 }),
      to: Object.freeze({ r: 6, c: 2 }),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 4, c: 3 }), to: Object.freeze({ r: 4, c: 2 }) }),
    ]),
    goalType: 'rat_block',
    hint: '点选中间桥上的红方小鼠(1)，向左一步游进左河道（蓝虎与红狗之间的红色虚线上），就能稳稳拦住老虎！',
    explain: '精彩拦截！只要河道跳线上有任何一只小鼠（不管红蓝），狮子和老虎就绝对跳不过去！这是守护己方阵地的超级战术！',
  }),

  Object.freeze({
    id: 6,
    title: '陷阱大反杀',
    badge: '陷阱反击',
    voiceKey: 'trap_capture',
    prompt: '蓝方大象(8)掉进我方红色陷阱啦！它现在力量变成 0，快用身旁的红方小猫(2)一口反杀大象！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 7, c: 3, side: BLUE, rank: 8 }), // 掉进红方陷阱的蓝象
        Object.freeze({ r: 7, c: 2, side: RED, rank: 2 }),  // 红猫（反杀英雄）
        Object.freeze({ r: 1, c: 1, side: BLUE, rank: 4 }), // 蓝狼
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 7, c: 2 }), to: Object.freeze({ r: 7, c: 3 }) }),
    ]),
    goalType: 'trap_capture',
    hint: '蓝方大象(8)正踩在我方带警告条纹的陷阱里！点选红方小猫(2)，直接向右吃掉大象(8)吧！',
    explain: '每方兽穴周围有 3 个专属陷阱。敌方动物踏入我方陷阱后，有效等级瞬间降为 0，我方任意小动物都能吃掉它！（己方动物站在自己陷阱里不会变弱哦！）',
  }),

  Object.freeze({
    id: 7,
    title: '闪电攻占兽穴',
    badge: '直取兽穴',
    voiceKey: 'den_victory',
    prompt: '红方猎豹(5)已经逼近蓝方皇冠兽穴！哪怕敌方大象(8)和狮子(7)都在场，冲进对方兽穴就能直接获胜！',
    setup: Object.freeze({
      turn: RED,
      pieces: Object.freeze([
        Object.freeze({ r: 1, c: 3, side: RED, rank: 5 }),  // 红豹（门口冲锋）
        Object.freeze({ r: 8, c: 2, side: RED, rank: 2 }),  // 红猫（对照：不能进自己兽穴）
        Object.freeze({ r: 2, c: 0, side: BLUE, rank: 8 }), // 蓝象
        Object.freeze({ r: 2, c: 6, side: BLUE, rank: 7 }), // 蓝狮
        Object.freeze({ r: 1, c: 4, side: BLUE, rank: 3 }), // 蓝狗（紧盯猎豹）
      ]),
    }),
    sampleMoves: Object.freeze([
      Object.freeze({ from: Object.freeze({ r: 1, c: 3 }), to: Object.freeze({ r: 0, c: 3 }) }),
    ]),
    goalType: 'den_victory',
    hint: '点选顶部的红方猎豹(5)，向前一步冲进蓝方皇冠兽穴（顶部正中央）直接赢下整局！',
    explain: '斗兽棋两大获胜方式：把任意一颗己方棋子送进对方兽穴，或者吃光对方所有动物！记住：自己的动物绝对不能走进自家兽穴哦！',
  }),
]);

export function createLessonState(lesson) {
  return createCustomState(lesson.setup.pieces, lesson.setup.turn);
}

/**
 * 评估玩家在教学关中走出的合法一步是否达成关卡教学目标
 */
export function evaluateLessonMove(prevState, nextState, move, lesson) {
  if (!nextState || !move || !lesson) {
    return { solved: false, feedback: '请走一步合法的棋步再试试哦！' };
  }

  switch (lesson.goalType) {
    case 'food_chain':
      if (move.piece.rank === 7 && move.captured?.rank === 4) {
        return { solved: true, feedback: '太棒啦！狮子(7)凭借更高食物链等级稳稳吃掉了灰狼(4)！' };
      }
      return {
        solved: false,
        feedback: '这一步没有吃掉灰狼哦！点选红方狮子(7)吃掉正前方的蓝方灰狼(4)吧！',
      };

    case 'rat_beats_elephant':
      if (move.ratKillsElephant) {
        return { solved: true, feedback: '太神啦！小小老鼠(1)成功逆袭吃掉了威武的大象(8)！' };
      }
      return {
        solved: false,
        feedback: '别走偏啦！让陆地上的红方小鼠(1)直接向下吃掉蓝方大象(8)！',
      };

    case 'rat_swim':
      if (move.piece.rank === 1 && move.intoWater) {
        return { solved: true, feedback: '扑通！小红鼠快乐地跳进小河游泳啦！全棋盘只有小鼠会游泳哦！' };
      }
      return {
        solved: false,
        feedback: '还没有跳进河里呢！点击岸边的红方小鼠(1)，向上一步走进蓝色河水里吧！',
      };

    case 'river_jump':
      if (move.isJump && move.captured?.rank === 4) {
        return { solved: true, feedback: '完美飞跃！猛虎(6)一步跨过整条小河，霸气突袭吃掉了对岸灰狼(4)！' };
      }
      return {
        solved: false,
        feedback: '再试试用老虎(6)跳河！选中红方老虎(6)，点击河对岸的蓝方灰狼(4)飞跃过去！',
      };

    case 'rat_block': {
      const tigerMovesAfter = getPieceLegalMoves(nextState, 2, 2);
      const tigerCanStillJumpDog = tigerMovesAfter.some((m) => m.isJump && m.to.r === 6 && m.to.c === 2);
      if (move.piece.rank === 1 && isRiver(move.to.r, move.to.c) && !tigerCanStillJumpDog) {
        return { solved: true, feedback: '完美拦截！小红鼠游进河道中央，对岸蓝老虎立刻跳不过来啦！' };
      }
      if (move.piece.rank === 3) {
        return {
          solved: false,
          feedback: '小狗逃跑了，但这一关要练习“河中小鼠拦老虎”哦！点“重玩本关”用小鼠(1)游进河道挡住老虎！',
        };
      }
      return {
        solved: false,
        feedback: '小鼠游错方向啦！蓝老虎在左河第 3 列准备起跳，让小鼠向左游进红色虚线上的河水格吧！',
      };
    }

    case 'trap_capture':
      if (move.trapCapture && move.captured?.rank === 8) {
        return { solved: true, feedback: '精彩陷阱大反杀！掉进我方陷阱的大象力量清零，被小猫(2)一击拿下！' };
      }
      return {
        solved: false,
        feedback: '快抓住机会！点选红方小猫(2)直接向右吃掉陷在红方陷阱里的蓝方大象(8)！',
      };

    case 'den_victory': {
      const status = getGameStatus(nextState);
      if (status.over && status.winner === RED && status.reason === 'den') {
        return { solved: true, feedback: '闪电胜利！红方猎豹成功冲进蓝方兽穴，直接拿下全场冠军！' };
      }
      return {
        solved: false,
        feedback: '兽穴就在猎豹正前方一步！点选红方猎豹(5)向上冲进皇冠兽穴吧！',
      };
    }

    default:
      return { solved: false, feedback: '继续加油，再试一次！' };
  }
}
