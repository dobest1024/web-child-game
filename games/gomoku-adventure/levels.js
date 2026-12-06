// 萌宠魔法五子棋 (gomoku-adventure) — 4 大奇幻世界 12 关冒险 + 6 节必杀技小课堂 + 对战配置

import {
  P1,
  P2,
  createGameState,
  detectUrgentThreats,
  countThreatDirections,
} from './engine.js';

export const ADVENTURE_WORLDS = Object.freeze([
  Object.freeze({
    id: 'forest',
    name: '阳光森林',
    emoji: '🌳',
    subtitle: '认识岩石障碍与能量星格，击败贪吃熊大王',
    theme: Object.freeze({
      pageBg: 'linear-gradient(160deg, #eff9e7 0%, #dcf0ce 55%, #cae6ba 100%)',
      boardOuter: '#8d5b32',
      boardBgA: '#f5d89e',
      boardBgB: '#e9c17a',
      gridColor: '#8d5c2c',
      accent: '#2f855a',
      badgeBg: '#e6f7ea',
      badgeText: '#1c5d3b',
    }),
  }),
  Object.freeze({
    id: 'ice',
    name: '冰雪王国',
    emoji: '❄️',
    subtitle: '巧妙应对冰封格与冰冻魔法，迎战雪怪小冰王',
    theme: Object.freeze({
      pageBg: 'linear-gradient(160deg, #edf7ff 0%, #d8eeff 55%, #c2e3ff 100%)',
      boardOuter: '#3b82b8',
      boardBgA: '#eef8ff',
      boardBgB: '#d6eeff',
      gridColor: '#5c8cb5',
      accent: '#0284c7',
      badgeBg: '#e0f2fe',
      badgeText: '#075985',
    }),
  }),
  Object.freeze({
    id: 'rainbow',
    name: '彩虹城堡',
    emoji: '🌈',
    subtitle: '抢占彩虹万能格 🌈 借力连五，智取魔术猫女巫',
    theme: Object.freeze({
      pageBg: 'linear-gradient(160deg, #fff1f7 0%, #f3ecff 52%, #e6f4ff 100%)',
      boardOuter: '#9358c9',
      boardBgA: '#fff8fc',
      boardBgB: '#f4e8ff',
      gridColor: '#8b68ad',
      accent: '#9333ea',
      badgeBg: '#f3e8ff',
      badgeText: '#6b21a8',
    }),
  }),
  Object.freeze({
    id: 'space',
    name: '星际竞技场',
    emoji: '🚀',
    subtitle: '全地形魔法终极对决，挑战星河机甲龙！',
    theme: Object.freeze({
      pageBg: 'linear-gradient(160deg, #e8eeff 0%, #dde3fb 55%, #d3daf8 100%)',
      boardOuter: '#312e81',
      boardBgA: '#232854',
      boardBgB: '#181c3e',
      gridColor: '#6675b8',
      accent: '#4f46e5',
      badgeBg: '#e0e7ff',
      badgeText: '#312e81',
      darkBoard: true,
    }),
  }),
]);

export const WORLD_BY_ID = Object.freeze(
  Object.fromEntries(ADVENTURE_WORLDS.map((w) => [w.id, w])),
);

export const ADVENTURE_STAGES = Object.freeze([
  // ==================== World 1: 阳光森林 ====================
  Object.freeze({
    id: 1,
    worldId: 'forest',
    name: '森林初遇',
    size: 9,
    difficulty: 1,
    opponent: Object.freeze({ name: '树桩小刺猬', emoji: '🦔', color: '#2563eb' }),
    startingEnergy: 2,
    rocks: Object.freeze([[2, 2], [6, 6]]),
    stars: Object.freeze([[2, 6], [6, 2]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([]),
    tip: '踩在 ⭐ 能量星格上可额外获得 +2⚡！集满 3⚡ 就能用炸弹或冰冻啦！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 4, c: 4 },
      { type: 'place', r: 2, c: 6 },
    ]),
  }),
  Object.freeze({
    id: 2,
    worldId: 'forest',
    name: '星光林间路',
    size: 9,
    difficulty: 1,
    opponent: Object.freeze({ name: '坚果小松鼠', emoji: '🐿️', color: '#2563eb' }),
    startingEnergy: 2,
    rocks: Object.freeze([[1, 4], [7, 4], [4, 1], [4, 7]]),
    stars: Object.freeze([[2, 2], [2, 6], [6, 4]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([]),
    tip: '岩石挡住了直线连五？绕开它，或者攒 3⚡ 用「💥 炸弹破拆」炸开一条通道！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 4, c: 4 },
      { type: 'place', r: 2, c: 2 },
    ]),
  }),
  Object.freeze({
    id: 3,
    worldId: 'forest',
    name: '蜂蜜森林大王',
    size: 11,
    difficulty: 2,
    isBoss: true,
    opponent: Object.freeze({ name: '贪吃熊大王', emoji: '🐻', color: '#1d4ed8' }),
    boss: Object.freeze({
      id: 'honey_bear',
      name: '贪吃熊大王',
      emoji: '🐻',
      title: '森林 Boss',
      interval: 4,
      powerType: 'honey_rock',
      powerName: '蜂蜜罐挡路',
      speech: '嗷呜！尝尝我的大蜂蜜罐障碍，看看你怎么连五！',
    }),
    startingEnergy: 2,
    rocks: Object.freeze([[3, 3], [3, 7], [7, 3], [7, 7]]),
    stars: Object.freeze([[2, 5], [8, 5], [5, 2], [5, 8]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([]),
    tip: 'Boss 战！贪吃熊大王每 4 回合会扔出一个挡路石障，留好「💥 炸弹破拆」随时破招！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 5, c: 5 },
      { type: 'place', r: 2, c: 5 },
    ]),
  }),

  // ==================== World 2: 冰雪王国 ====================
  Object.freeze({
    id: 4,
    worldId: 'ice',
    name: '冰晶小径',
    size: 11,
    difficulty: 1,
    opponent: Object.freeze({ name: '滑雪小企鹅', emoji: '🐧', color: '#1e40af' }),
    startingEnergy: 2,
    rocks: Object.freeze([]),
    stars: Object.freeze([[2, 2], [8, 8], [2, 8]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([[3, 5, 4], [7, 5, 4], [5, 3, 4], [5, 7, 4]]),
    tip: '蓝晶冰封格上标着融化倒计时！等它自然融化，或用「💥 炸弹破拆」立刻破冰！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 5, c: 5 },
      { type: 'place', r: 2, c: 2 },
    ]),
  }),
  Object.freeze({
    id: 5,
    worldId: 'ice',
    name: '极光冰堡',
    size: 11,
    difficulty: 2,
    opponent: Object.freeze({ name: '极光小海豹', emoji: '🦭', color: '#1e40af' }),
    startingEnergy: 2,
    rocks: Object.freeze([[2, 5], [8, 5]]),
    stars: Object.freeze([[3, 2], [3, 8], [7, 2], [7, 8]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([[4, 4, 6], [4, 6, 6], [6, 4, 6], [6, 6, 6]]),
    tip: '对手快要冲四了？用「❄️ 冰冻封印 (3⚡)」先冻住危险格，再抢攻自己的连线！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 5, c: 5 },
      { type: 'place', r: 3, c: 2 },
    ]),
  }),
  Object.freeze({
    id: 6,
    worldId: 'ice',
    name: '雪怪冰封王座',
    size: 11,
    difficulty: 2,
    isBoss: true,
    opponent: Object.freeze({ name: '雪怪小冰王', emoji: '☃️', color: '#1e3a8a' }),
    boss: Object.freeze({
      id: 'ice_yeti',
      name: '雪怪小冰王',
      emoji: '☃️',
      title: '冰雪 Boss',
      interval: 4,
      powerType: 'frost_seal',
      powerName: '暴雪冰封',
      speech: '呼呼呼！冰雪风暴降临，冻住你的好位置两回合！',
    }),
    startingEnergy: 3,
    rocks: Object.freeze([[3, 3], [7, 7]]),
    stars: Object.freeze([[2, 5], [8, 5], [4, 5], [6, 5]]),
    rainbows: Object.freeze([]),
    ice: Object.freeze([[3, 7, 4], [7, 3, 4], [5, 2, 4], [5, 8, 4]]),
    tip: '雪怪小冰王每 4 回合冰封 1 个空点 2 回合！开局就有 3⚡，抢占中轴 ⭐ 星格吧！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 5, c: 5 },
      { type: 'place', r: 4, c: 5 },
    ]),
  }),

  // ==================== World 3: 彩虹城堡 ====================
  Object.freeze({
    id: 7,
    worldId: 'rainbow',
    name: '彩虹桥之谜',
    size: 11,
    difficulty: 2,
    opponent: Object.freeze({ name: '彩虹小独角兽', emoji: '🦄', color: '#2563eb' }),
    startingEnergy: 3,
    rocks: Object.freeze([[3, 3], [3, 7], [7, 3], [7, 7]]),
    stars: Object.freeze([[2, 5], [8, 5], [5, 2]]),
    rainbows: Object.freeze([[5, 5]]),
    ice: Object.freeze([]),
    tip: '正中央是神奇的「🌈 彩虹万能格」——它同时算作双方棋子，抢先围绕它连五吧！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 5, c: 4 },
      { type: 'place', r: 5, c: 6 },
    ]),
  }),
  Object.freeze({
    id: 8,
    worldId: 'rainbow',
    name: '双虹迷宫',
    size: 13,
    difficulty: 2,
    opponent: Object.freeze({ name: '幻彩小蝴蝶', emoji: '🦋', color: '#2563eb' }),
    startingEnergy: 3,
    rocks: Object.freeze([[3, 3], [3, 9], [6, 2], [6, 10], [9, 3], [9, 9]]),
    stars: Object.freeze([[2, 6], [10, 6], [6, 4], [6, 8]]),
    rainbows: Object.freeze([[4, 6], [8, 6]]),
    ice: Object.freeze([]),
    tip: '两颗彩虹格坐镇南北！攒够 4⚡ 试试「🔄 乾坤挪移」，突然变阵连成五子！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 6, c: 6 },
      { type: 'place', r: 5, c: 6 },
    ]),
  }),
  Object.freeze({
    id: 9,
    worldId: 'rainbow',
    name: '女巫彩虹塔',
    size: 13,
    difficulty: 2,
    isBoss: true,
    opponent: Object.freeze({ name: '魔术猫女巫', emoji: '🧙', color: '#1d4ed8' }),
    boss: Object.freeze({
      id: 'cat_witch',
      name: '魔术猫女巫',
      emoji: '🧙',
      title: '彩虹 Boss',
      interval: 4,
      powerType: 'witch_mix',
      powerName: '变幻魔咒',
      speech: '喵哈哈！冰晶与石块轮流变出来，看看谁的魔法更厉害！',
    }),
    startingEnergy: 3,
    rocks: Object.freeze([[3, 6], [9, 6], [6, 3], [6, 9]]),
    stars: Object.freeze([[2, 2], [2, 10], [10, 2], [10, 10]]),
    rainbows: Object.freeze([[5, 5], [7, 7]]),
    ice: Object.freeze([[4, 8, 4], [8, 4, 4]]),
    tip: '两颗斜线彩虹格近在咫尺！保护斜线、巧用炸弹与冰冻，打败魔术猫女巫！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 6, c: 6 },
      { type: 'place', r: 4, c: 4 },
    ]),
  }),

  // ==================== World 4: 星际竞技场 ====================
  Object.freeze({
    id: 10,
    worldId: 'space',
    name: '流星能源站',
    size: 13,
    difficulty: 2,
    opponent: Object.freeze({ name: '像素小外星', emoji: '👾', color: '#38bdf8' }),
    startingEnergy: 3,
    rocks: Object.freeze([[4, 4], [4, 8], [8, 4], [8, 8]]),
    stars: Object.freeze([[2, 4], [2, 8], [6, 2], [6, 10], [10, 4], [10, 8]]),
    rainbows: Object.freeze([[6, 6]]),
    ice: Object.freeze([[3, 6, 4], [9, 6, 4]]),
    tip: '满盘能量星格！快速充到 5⚡ 发动「⚡ 闪电双连」，一回合连下两子打对手措手不及！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 6, c: 5 },
      { type: 'place', r: 6, c: 2 },
    ]),
  }),
  Object.freeze({
    id: 11,
    worldId: 'space',
    name: '双子星对决',
    size: 13,
    difficulty: 3,
    opponent: Object.freeze({ name: '量子小机甲', emoji: '🤖', color: '#38bdf8' }),
    startingEnergy: 3,
    rocks: Object.freeze([[2, 6], [10, 6], [6, 2], [6, 10], [4, 9], [8, 3]]),
    stars: Object.freeze([[3, 3], [3, 9], [9, 3], [9, 9]]),
    rainbows: Object.freeze([[4, 5], [8, 7]]),
    ice: Object.freeze([[5, 6, 4], [7, 6, 4]]),
    tip: '量子小机甲拥有大师级棋力！开启「🛡️ 威胁提示」盯紧它的活三与跳三，善用技能破局！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 6, c: 6 },
      { type: 'place', r: 5, c: 5 },
    ]),
  }),
  Object.freeze({
    id: 12,
    worldId: 'space',
    name: '终极星河决战',
    size: 13,
    difficulty: 3,
    isBoss: true,
    opponent: Object.freeze({ name: '星河机甲龙', emoji: '🐉', color: '#38bdf8' }),
    boss: Object.freeze({
      id: 'star_dragon',
      name: '星河机甲龙',
      emoji: '🐉',
      title: '终极 Boss',
      interval: 4,
      powerType: 'dragon_mix',
      powerName: '星陨冲击',
      speech: '吼——星河之力觉醒！迎战我最强的五子棋大阵吧！',
    }),
    startingEnergy: 4,
    rocks: Object.freeze([[4, 4], [8, 8], [2, 6], [10, 6], [6, 2], [6, 10]]),
    stars: Object.freeze([[2, 2], [2, 10], [10, 2], [10, 10], [4, 6]]),
    rainbows: Object.freeze([[6, 6], [3, 8], [9, 4]]),
    ice: Object.freeze([[5, 7, 4], [7, 5, 4]]),
    tip: '最终 Boss 战！开局 4⚡ 能量满格在望，灵活运用三大彩虹格与全部魔法技赢取终极桂冠！',
    sampleMoves: Object.freeze([
      { type: 'place', r: 6, c: 5 },
      { type: 'place', r: 4, c: 6 },
    ]),
  }),
]);

export function getStageById(stageId) {
  return ADVENTURE_STAGES.find((s) => s.id === Number(stageId)) || ADVENTURE_STAGES[0];
}

export function createStageState(stage, heroId = 'fox') {
  return createGameState({
    size: stage.size,
    magicEnabled: true,
    heroId,
    startingEnergy: stage.startingEnergy,
    p2StartingEnergy: 0,
    rocks: stage.rocks,
    stars: stage.stars,
    rainbows: stage.rainbows,
    ice: stage.ice,
    boss: stage.boss || null,
  });
}

// ==================== 6 节必杀技互动小课堂 ====================

export const LESSONS = Object.freeze([
  Object.freeze({
    id: 1,
    badge: '必杀第 1 课',
    title: '一步连五（一锤定音！）',
    goalType: 'win5',
    worldId: 'forest',
    prompt: '红队在第 5 行已经摆出「●●_●●」阵型！找准中间那个闪耀空点落子，一步连成五子直接获胜！',
    hint: '看第 5 行（中间横线）：左右各有 2 颗萌宠棋子，点中间正中心 (5,5) 填上空缺就能连成五子！',
    explain: '横、竖、斜任意方向连成 5 颗同色棋子即获胜！遇到中间空一格的「●●_●●」跳四阵型，一子填补就能瞬间取胜！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: false,
      turn: P1,
      stones: Object.freeze([
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 5, side: P1 },
        { r: 4, c: 6, side: P1 },
        { r: 3, c: 3, side: P2 },
        { r: 3, c: 4, side: P2 },
        { r: 5, c: 3, side: P2 },
        { r: 5, c: 5, side: P2 },
      ]),
    }),
    sampleMoves: Object.freeze([{ type: 'place', r: 4, c: 4 }]),
  }),

  Object.freeze({
    id: 2,
    badge: '必杀第 2 课',
    title: '紧急防守：堵住对手冲四！',
    goalType: 'block4',
    worldId: 'ice',
    prompt: '警报拉响！蓝队在斜线上悄悄摆出「●●●_●」冲四威胁，下一步就要连五啦！抢先落子堵住缺口！',
    hint: '沿着左上到右下的斜线数一数蓝队棋子，找到闪烁红色警报圈的空缺位置落子堵截！',
    explain: '防守第一铁律：「有四必堵」！只要对手出现四连威胁（包含中间空一格的跳冲四），必须立刻堵住要害，先守后攻！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: false,
      turn: P1,
      stones: Object.freeze([
        { r: 2, c: 2, side: P2 },
        { r: 3, c: 3, side: P2 },
        { r: 4, c: 4, side: P2 },
        { r: 6, c: 6, side: P2 },
        { r: 1, c: 1, side: P1 },
        { r: 5, c: 2, side: P1 },
        { r: 5, c: 3, side: P1 },
      ]),
    }),
    sampleMoves: Object.freeze([{ type: 'place', r: 5, c: 5 }]),
  }),

  Object.freeze({
    id: 3,
    badge: '必杀第 3 课',
    title: '制造「活三」必胜局！',
    goalType: 'create_open3',
    worldId: 'forest',
    prompt: '「活三」是指两端都没有被挡住的三连子（_●●●_），对手不得不来防守！帮红队再落一子造出「活三」吧！',
    hint: '紧贴中间两颗横向红子，在它们左侧或右侧空位落子，连成两端开阔的三连子！',
    explain: '「活三」是五子棋最核心的进攻手段！如果对手不防，你下一回合就能变成两端都能连五的无敌「活四」！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: false,
      turn: P1,
      stones: Object.freeze([
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 4, side: P1 },
        { r: 2, c: 2, side: P2 },
        { r: 2, c: 5, side: P2 },
        { r: 6, c: 3, side: P2 },
      ]),
    }),
    sampleMoves: Object.freeze([{ type: 'place', r: 4, c: 5 }]),
  }),

  Object.freeze({
    id: 4,
    badge: '必杀第 4 课',
    title: '识破「跳三 ●●_●」暗器！',
    goalType: 'block_gapped3',
    worldId: 'ice',
    prompt: '小心暗器！蓝队在竖线上藏着「跳三 ●●_●」，只要填上中间空格就会变成防不住的活四！快占领要害空格，顺便连出自己的活三！',
    hint: '看看正中间竖线上的蓝子之间空出的那一格（正好也在红队两颗棋子右边）——一子双雕！',
    explain: '「跳三（●●_●）」最容易让人看漏！中间的空位就是棋形要害：一子占领要害，既粉碎了对手活四，又顺势形成自己的活三！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: false,
      turn: P1,
      stones: Object.freeze([
        { r: 2, c: 4, side: P2 },
        { r: 3, c: 4, side: P2 },
        { r: 5, c: 4, side: P2 },
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
      ]),
    }),
    sampleMoves: Object.freeze([{ type: 'place', r: 4, c: 4 }]),
  }),

  Object.freeze({
    id: 5,
    badge: '必杀第 5 课',
    title: '绝杀「双三 / 四三杀」！',
    goalType: 'fork',
    worldId: 'rainbow',
    prompt: '想让对手防得住这边、防不住那边？找到横线与竖线的交叉黄金点，一子落下同时制造两个「活三」绝杀！',
    hint: '把目光放在横排两颗红子与竖排两颗红子的交汇点（正中心位置），落下这一子看看奇迹！',
    explain: '太帅啦！「双三杀 / 四三杀」是五子棋制胜绝招：对手一回合只能堵住一条线，你就能顺着另一条线连五获胜！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: false,
      turn: P1,
      stones: Object.freeze([
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 2, c: 4, side: P1 },
        { r: 3, c: 4, side: P1 },
        { r: 1, c: 1, side: P2 },
        { r: 1, c: 7, side: P2 },
        { r: 7, c: 1, side: P2 },
        { r: 7, c: 7, side: P2 },
      ]),
    }),
    sampleMoves: Object.freeze([{ type: 'place', r: 4, c: 4 }]),
  }),

  Object.freeze({
    id: 6,
    badge: '魔法终极课',
    title: '魔法逆转：炸弹破拆 + 彩虹连五！',
    goalType: 'magic_win',
    worldId: 'rainbow',
    prompt: '终极魔法实战！中间被大岩石挡住了，旁边藏着「🌈 彩虹万能格」（能算作你的棋子！）。先点击「💥 炸弹破拆 (3⚡)」炸碎正中岩石，再落子借彩虹格一招连五！',
    hint: '第 1 步：点「💥 炸弹破拆」技能卡，再点击棋盘正中的大岩石；第 2 步：在刚清出的空位落子连成五子！',
    explain: '完美魔法连招！💥 炸弹破拆可以清掉岩石、冰封或敌方关键棋子，再配合 🌈 彩虹万能格，逆境也能一招翻盘！',
    setup: Object.freeze({
      size: 9,
      magicEnabled: true,
      turn: P1,
      energy: Object.freeze({ 1: 4, 2: 0 }),
      rocks: Object.freeze([[4, 4]]),
      rainbows: Object.freeze([[4, 5]]),
      stones: Object.freeze([
        { r: 4, c: 2, side: P1 },
        { r: 4, c: 3, side: P1 },
        { r: 4, c: 6, side: P1 },
        { r: 2, c: 3, side: P2 },
        { r: 2, c: 4, side: P2 },
        { r: 2, c: 5, side: P2 },
        { r: 6, c: 4, side: P2 },
      ]),
    }),
    sampleMoves: Object.freeze([
      { type: 'skill', skillId: 'bomb', target: { r: 4, c: 4 } },
      { type: 'place', r: 4, c: 4 },
    ]),
  }),
]);

export function createLessonState(lesson, heroId = 'fox') {
  return createGameState({
    ...lesson.setup,
    heroId,
  });
}

/**
 * 统一判定互动教学关卡是否达成目标（零 DOM 依赖，UI 与单测共用）
 */
export function evaluateLessonGoal(lesson, state) {
  if (!lesson || !state) return { passed: false, reason: 'invalid' };

  switch (lesson.goalType) {
    case 'win5':
    case 'magic_win':
      return {
        passed: state.winner === P1,
        reason: state.winner === P1 ? '连成五子啦！' : '还没连成五子哦，再仔细看看连线！',
      };

    case 'block4': {
      const oppFours = detectUrgentThreats(state, P2).filter((t) => t.level === 'four');
      const passed = state.moveCount > 0 && oppFours.length === 0 && !state.winner;
      return {
        passed,
        reason: passed
          ? '精准堵住了对手冲四！'
          : '对手斜线上的冲四缺口还没堵住哦，再试一次！',
      };
    }

    case 'create_open3': {
      const myThrees = detectUrgentThreats(state, P1).filter((t) => t.level === 'three');
      const passed = state.moveCount > 0 && myThrees.length >= 2;
      return {
        passed,
        reason: passed
          ? '成功造出强力「活三」！'
          : '要连成两端都是空位的三连子（_●●●_）才算活三哦！',
      };
    }

    case 'block_gapped3': {
      const oppThreats = detectUrgentThreats(state, P2);
      const myThrees = detectUrgentThreats(state, P1).filter((t) => t.level === 'three');
      const passed = state.moveCount > 0 && oppThreats.length === 0 && myThrees.length >= 1;
      return {
        passed,
        reason: passed
          ? '一子双雕！既拆穿了对手跳三，又连出了自己的活三！'
          : '再找找能同时破坏蓝队「跳三 ●●_●」中间缺口、又能连出己方活三的黄金点！',
      };
    }

    case 'fork': {
      const dirs = countThreatDirections(state, P1);
      const passed = state.moveCount > 0 && dirs >= 2;
      return {
        passed,
        reason: passed
          ? '绝妙「双三杀」！对手已经防不胜防啦！'
          : '试试落到横排与竖排红子的交叉点，同时造出两条活三！',
      };
    }

    default:
      return { passed: false, reason: '未知教学目标' };
  }
}

// ==================== 对战模式预设（魔法道具版 / 经典五子棋） ====================

export const BATTLE_MODES = Object.freeze({
  magic: Object.freeze({
    id: 'magic',
    name: '✨ 魔法道具版',
    magicEnabled: true,
    desc: '包含能量星格 ⭐、彩虹万能格 🌈 与四大炫酷魔法技能！',
    presets: Object.freeze({
      11: Object.freeze({
        rocks: Object.freeze([[2, 2], [8, 8]]),
        stars: Object.freeze([[2, 8], [8, 2], [5, 2], [5, 8]]),
        rainbows: Object.freeze([[5, 5]]),
        ice: Object.freeze([]),
      }),
      13: Object.freeze({
        rocks: Object.freeze([[3, 3], [9, 9], [3, 9], [9, 3]]),
        stars: Object.freeze([[2, 6], [10, 6], [6, 2], [6, 10]]),
        rainbows: Object.freeze([[6, 6]]),
        ice: Object.freeze([]),
      }),
    }),
  }),
  classic: Object.freeze({
    id: 'classic',
    name: '⚫ 经典五子棋',
    magicEnabled: false,
    desc: '纯粹五子连珠规则，无障碍无技能，凭实力见真章！',
    presets: Object.freeze({
      11: Object.freeze({ rocks: Object.freeze([]), stars: Object.freeze([]), rainbows: Object.freeze([]), ice: Object.freeze([]) }),
      13: Object.freeze({ rocks: Object.freeze([]), stars: Object.freeze([]), rainbows: Object.freeze([]), ice: Object.freeze([]) }),
    }),
  }),
});

export function createBattleState({
  ruleset = 'magic',
  size = 11,
  heroId = 'fox',
} = {}) {
  const mode = BATTLE_MODES[ruleset] || BATTLE_MODES.magic;
  const boardSize = size === 13 ? 13 : 11;
  const preset = mode.presets[boardSize] || mode.presets[11];
  return createGameState({
    size: boardSize,
    magicEnabled: mode.magicEnabled,
    heroId,
    startingEnergy: mode.magicEnabled ? 2 : 0,
    p2StartingEnergy: mode.magicEnabled ? 1 : 0,
    rocks: preset.rocks,
    stars: preset.stars,
    rainbows: preset.rainbows,
    ice: preset.ice,
  });
}
