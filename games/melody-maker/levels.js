// 小小作曲家与节拍乐队 (melody-maker) - 3大篇章12关递进音乐任务与自由创作录音室模板
// 注意：所有关卡题干与提示均严格遵循零剧透原则（绝不直接泄露待填简谱数字答案或具体拍号答案）

import { buildSequenceFromSpec, createEmptySequence } from './engine.js';

export const CHAPTERS = [
  {
    id: 'ch1',
    index: 0,
    title: '第1章 · 节拍与音阶',
    shortTitle: '1 · 节拍与音阶',
    voiceKey: 'chapter_1',
    description: '认识四四拍强弱鼓点与彩虹八度音阶，练就灵敏小耳朵！',
  },
  {
    id: 'ch2',
    index: 1,
    title: '第2章 · 儿歌补全师',
    shortTitle: '2 · 儿歌补全',
    voiceKey: 'chapter_2',
    description: '对比听辨示范旋律，补全《小星星》《欢乐颂》等经典儿歌乐句！',
  },
  {
    id: 'ch3',
    index: 2,
    title: '第3章 · 乐队编曲家',
    shortTitle: '3 · 乐队编曲',
    voiceKey: 'chapter_3',
    description: '解锁三度和声、双鼓配器与主音终止式，完成毕业原创主题曲！',
  },
  {
    id: 'studio',
    index: 3,
    isStudio: true,
    title: '🎼 自由创作录音室',
    shortTitle: '🎼 自由录音室',
    voiceKey: 'studio',
    description: '一键载入经典儿歌、摇出随机灵感，用乐谱口令保存分享你的作品！',
  },
];

const ALL_STEPS = Array.from({ length: 16 }, (_, i) => i);
const stepsExcept = (openSteps) => ALL_STEPS.filter((s) => !openSteps.includes(s));

export const LEVELS = [
  // ==================== 第1章 · 节拍与音阶初体验 ====================
  {
    id: 1,
    chapterId: 'ch1',
    code: '1-1',
    title: '四拍子强拍心跳',
    badge: '节拍启蒙',
    voiceTipKey: 'tip_rhythm',
    hasDemo: true,
    focusSteps: [],
    prompt:
      '四四拍全曲分成 4 个小节，每小节有 4 拍，其中每小节的第一拍是重音强拍！请在「🥁 底鼓」轨道上只点亮每个小节的强拍位置，让小象鼓手敲出稳稳的四小节心跳吧！',
    hint: '看网格上方的竖线分隔：第1小节、第2小节、第3小节、第4小节各有 4 格，在每个小节最左边第一格点亮「🥁 底鼓」就可以啦！',
    theoryCard: {
      title: '🥁 四四拍强弱规律',
      body: '4/4 拍表示每小节有 4 拍，律动是「强 · 弱 · 次强 · 弱」。底鼓放在每小节头一拍，整支乐队就不会乱拍子！',
    },
    winCopy: '咚—哒—哒—哒！每小节强拍底鼓踩得稳极啦，整支动物乐队都找准节拍了！',
    rule: { type: 'exact_drums', lanes: [0] },
    initialState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '3', '4', '3', '2', '-', '1', '3', '5', '3', '2', '3', '1', '-'],
      drums: {
        kick: '----------------',
        snare: '----------------',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      lockedMelodySteps: ALL_STEPS,
      lockedDrumSteps: [],
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'piano',
      bpm: 112,
      chordsEnabled: false,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '3', '4', '3', '2', '-', '1', '3', '5', '3', '2', '3', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----------------',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      instrument: 'piano',
      bpm: 112,
      chordsEnabled: false,
    }),
  },

  {
    id: 2,
    chapterId: 'ch1',
    code: '1-2',
    title: '爬上彩虹音阶梯',
    badge: '音阶规律',
    voiceTipKey: 'tip_scale',
    hasDemo: true,
    focusSteps: [3, 4, 5, 6, 7],
    prompt:
      '彩虹音符就像一级级向上的音乐楼梯，越往顶行音调越高！前 3 拍已经从最低音顺着往上铺好啦，请在发光拍位上继续一级不落地往上爬到最高音吧！',
    hint: '观察前 3 拍连成的斜线楼梯，在发光的 5 个拍位里，每一拍都比前一拍往上升高一格，一直爬到最顶行的高音吧！',
    theoryCard: {
      title: '🌈 简谱数字与唱名',
      body: '简谱 1 2 3 4 5 6 7 1̇ 对应唱名 do re mi fa sol la si do\'。头顶带小圆点的 1̇ 是高八度的高音哆！',
    },
    winCopy: '哆唻咪发嗦啦西高音哆！你顺着彩虹音阶一步步爬上最高峰啦！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '-', '-', '-', '-', '-', ['1', '5'], '-', ['3', '5'], '-', ['1', '3', '8'], '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      lockedMelodySteps: stepsExcept([3, 4, 5, 6, 7]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'xylophone',
      bpm: 114,
      chordsEnabled: false,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '4', '5', '6', '7', '8', ['1', '5'], '-', ['3', '5'], '-', ['1', '3', '8'], '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      instrument: 'xylophone',
      bpm: 114,
      chordsEnabled: false,
    }),
  },

  {
    id: 3,
    chapterId: 'ch1',
    code: '1-3',
    title: '听音辨高低寻宝',
    badge: '练耳听辨',
    voiceTipKey: 'demo_listen',
    hasDemo: true,
    focusSteps: [3, 7],
    prompt:
      '旋律里有两拍发光问号走丢啦！先点击「👂 听示范旋律」仔细听：第一个发光拍飞到了清脆的最高音，第二个发光拍稳稳落回了最低音。把这两个音符找回来吧！',
    hint: '边点格子边听声音高低：第一个发光列选最顶上的高音行，第二个发光列选最底下的低音行，再点播放对比听听看！',
    theoryCard: {
      title: '👂 频率与音高高低',
      body: '高音振动快、听起来清脆明亮（像小鸟唱歌）；低音振动慢、听起来浑厚沉稳（像大熊走路）。高音 1̇ 的频率正好是中音 1 的两倍！',
    },
    winCopy: '小耳朵真灵敏！一高一低两个关键音符被你精准捕捉回来啦！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '-', '6', '5', '3', '-', '2', '3', '4', '2', '3', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: stepsExcept([3, 7]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'piano',
      bpm: 112,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '8', '6', '5', '3', '1', '2', '3', '4', '2', '3', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 112,
      chordsEnabled: true,
    }),
  },

  {
    id: 4,
    chapterId: 'ch1',
    code: '1-4',
    title: '动感行进小鼓队',
    badge: '双鼓配合',
    voiceTipKey: 'tip_rhythm',
    hasDemo: true,
    focusSteps: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    prompt:
      '森林巡游开始啦！观察并听一听第 1 小节已经锁定的「底鼓 · 军鼓」交替行进鼓点，把这个一咚一啪的动感律动一模一样延续铺满第 2、3、4 小节吧！',
    hint: '看第 1 小节的规律：奇数拍是「🥁 底鼓」，偶数拍是「👏 军鼓」，两者轮流登场。照着这个节奏把后面三个小节填满吧！',
    theoryCard: {
      title: '🎺 进行曲的交替鼓点',
      body: '「咚—啪—咚—啪」是最经典的进行曲节奏！低沉的底鼓模拟左脚迈步，清脆的军鼓模拟右脚拍手回应，听起来精神抖擞！',
    },
    winCopy: '咚啪咚啪！整齐划一的行进鼓点让整支森林铜管乐队神气十足！',
    rule: { type: 'exact_drums', lanes: [0, 1] },
    initialState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '5', '6', '5', '3', '1', '2', '4', '3', '2', '1', '3', '1', '-'],
      drums: {
        kick: 'x-x-------------',
        snare: '-x-x------------',
        hihat: 'xxxxxxxxxxxxxxxx',
      },
      lockedMelodySteps: ALL_STEPS,
      lockedDrumSteps: [0, 1, 2, 3],
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'brass',
      bpm: 118,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '5', '6', '5', '3', '1', '2', '4', '3', '2', '1', '3', '1', '-'],
      drums: {
        kick: 'x-x-x-x-x-x-x-x-',
        snare: '-x-x-x-x-x-x-x-x',
        hihat: 'xxxxxxxxxxxxxxxx',
      },
      instrument: 'brass',
      bpm: 118,
      chordsEnabled: true,
    }),
  },

  // ==================== 第2章 · 经典儿歌补全师 ====================
  {
    id: 5,
    chapterId: 'ch2',
    code: '2-1',
    title: '儿歌补全：小星星',
    badge: '经典儿歌',
    voiceTipKey: 'demo_listen',
    hasDemo: true,
    focusSteps: [4, 5, 6],
    prompt:
      '夜空里的《小星星》唱完了「一闪一闪」，第二小节「亮晶晶」的三个音符藏起来啦！点击「👂 听示范旋律」，听听它是怎样先升高一级再回落的，补全发光拍位吧！',
    hint: '对比第 1 小节末尾的音高：第 2 小节前两拍比它往上升高了一格（连唱两下同样的音），第三拍又落回和第 1 小节末尾一样的音高哦！',
    theoryCard: {
      title: '⭐ 《小星星》的旋律起伏',
      body: '莫扎特也为这段法国童谣写过十二段变奏曲！它先从主音跳五度到明亮的半空，再轻轻往上踮一下脚尖回落，简单却百听不厌。',
    },
    winCopy: '一闪一闪亮晶晶！你把《小星星》最闪亮的一句完美补齐啦！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '1', '5', '5', '-', '-', '-', '-', '4', '4', '3', '3', '2', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: stepsExcept([4, 5, 6]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'xylophone',
      bpm: 114,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '1', '5', '5', '6', '6', '5', '-', '4', '4', '3', '3', '2', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'xylophone',
      bpm: 114,
      chordsEnabled: true,
    }),
  },

  {
    id: 6,
    chapterId: 'ch2',
    code: '2-2',
    title: '儿歌补全：两只老虎',
    badge: '回声重复',
    voiceTipKey: 'demo_listen',
    hasDemo: true,
    focusSteps: [4, 5, 6, 7],
    prompt:
      '俏皮的《两只老虎》藏着儿歌创作里最神奇的「回声重复」手法！先点「👂 听示范旋律」听一听第 2 小节和第 1 小节的关系，把第 2 小节发光的四拍补完整吧！',
    hint: '唱一唱「两只老虎，两只老虎」——发现了吗？第二小节的四个音符和第一小节的旋律走向是一模一样的双胞胎回声哦！',
    theoryCard: {
      title: '🐯 动机重复与卡农轮唱',
      body: '把同一个短小好记的乐句重复唱两遍，叫作「乐句重复」，能让听众一下子记住旋律！《两只老虎》还可以两队人一前一后轮唱哦。',
    },
    winCopy: '两只老虎跑得快！你掌握了作曲家超爱用的「回声重复」魔法！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '1', '-', '-', '-', '-', '3', '4', '5', '-', '3', '4', '5', '-'],
      drums: {
        kick: 'x-x-x-x-x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      lockedMelodySteps: stepsExcept([4, 5, 6, 7]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'ukulele',
      bpm: 118,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '1', '1', '2', '3', '1', '3', '4', '5', '-', '3', '4', '5', '-'],
      drums: {
        kick: 'x-x-x-x-x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      instrument: 'ukulele',
      bpm: 118,
      chordsEnabled: true,
    }),
  },

  {
    id: 7,
    chapterId: 'ch2',
    code: '2-3',
    title: '儿歌补全：欢乐颂',
    badge: '级进下行',
    voiceTipKey: 'demo_listen',
    hasDemo: true,
    focusSteps: [4, 5, 6, 7],
    prompt:
      '贝多芬爷爷的《欢乐颂》第 1 小节一步步往上攀登，第 2 小节该怎样回应呢？点「👂 听示范旋律」仔细听第 2 小节流畅的下楼梯规律，补全发光的四拍吧！',
    hint: '听示范旋律的第 2 小节：第一拍接住第 1 小节最后的那个高音，然后每一拍顺着楼梯往下降一格，一气呵成走完四拍！',
    theoryCard: {
      title: '🎉 级进：像散步一样流畅',
      body: '相邻音符紧挨着一格一格往上或往下走，在乐理中叫「级进」。《欢乐颂》几乎全用级进写成，所以全世界小朋友都能轻松跟唱！',
    },
    winCopy: '庄严又温暖的《欢乐颂》奏响啦！一上一下对称级进真是太美妙了！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['3', '3', '4', '5', '-', '-', '-', '-', '1', '1', '2', '3', '3', '2', '2', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: stepsExcept([4, 5, 6, 7]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['3', '3', '4', '5', '5', '4', '3', '2', '1', '1', '2', '3', '3', '2', '2', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
  },

  {
    id: 8,
    chapterId: 'ch2',
    code: '2-4',
    title: '儿歌补全：粉刷匠',
    badge: '跳进分解',
    voiceTipKey: 'demo_listen',
    hasDemo: true,
    focusSteps: [4, 5, 6],
    prompt:
      '勤劳的《粉刷匠》在第 1 小节像小刷子一样上下摆动，第 2 小节「粉刷匠」三个字一鼓作气刷到了最低音！点击「👂 听示范旋律」听辨跳进音程，填好发光的三拍吧！',
    hint: '第 2 小节前两拍和第 1 小节开头那两拍的刷墙动作完全一样，第三拍再往下隔一格稳稳落在最底行的主音上！',
    theoryCard: {
      title: '🖌️ 跳进与主和弦分解',
      body: '隔开一格跳着唱叫作「三度跳进」，就像小刷子一上一下刷墙一样轻快活泼，瞬间让儿歌充满画面感！',
    },
    winCopy: '我是一个粉刷匠，粉刷本领强！四首经典名曲全被你补全通关啦！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['5', '3', '5', '3', '-', '-', '-', '-', '2', '4', '3', '2', '5', '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x-----',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: stepsExcept([4, 5, 6]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'xylophone',
      bpm: 120,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['5', '3', '5', '3', '5', '3', '1', '-', '2', '4', '3', '2', '5', '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x-----',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'xylophone',
      bpm: 120,
      chordsEnabled: true,
    }),
  },

  // ==================== 第3章 · 小小乐队编曲家 ====================
  {
    id: 9,
    chapterId: 'ch3',
    code: '3-1',
    title: '三度好朋友双音和声',
    badge: '双音和声',
    voiceTipKey: 'tip_harmony',
    hasDemo: true,
    focusSteps: [0, 2, 4, 6],
    prompt:
      '同一拍点亮两个音符就能奏出「和声」！在彩虹音阶上，往上方隔开一格的两个音是最好听的「三度好朋友」。请在前两小节 4 个发光拍位上，为每个锁定底音各配上一个上方的三度和声音符吧！',
    hint: '找准每个发光列里带锁的底音格子，往上数两格（中间空开一格不点），点亮上面那个好朋友音符，一共配齐 4 拍双音和声！',
    theoryCard: {
      title: '🤝 甜甜的三度和声',
      body: '相邻两个音同时响容易打架，但中间隔开一格（三度音程，如 do 配 mi、re 配 fa、mi 配 sol）同时响起时，声音会像蜜糖一样融合温暖！',
    },
    winCopy: '太美妙啦！双音三度和声一响起，单薄旋律立刻变成丰满的二重唱啦！',
    rule: { type: 'exact_notes' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '-', '2', '-', '3', '-', '1', '-', ['3', '5'], '-', ['2', '4'], '-', ['1', '3'], '-', ['1', '5', '8'], '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: stepsExcept([0, 2, 4, 6]),
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'piano',
      bpm: 110,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: [['1', '3'], '-', ['2', '4'], '-', ['3', '5'], '-', ['1', '3'], '-', ['3', '5'], '-', ['2', '4'], '-', ['1', '3'], '-', ['1', '5', '8'], '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 110,
      chordsEnabled: true,
    }),
  },

  {
    id: 10,
    chapterId: 'ch3',
    code: '3-2',
    title: '乐队配器师：双鼓伴奏',
    badge: '节奏配器',
    voiceTipKey: 'tip_rhythm',
    hasDemo: true,
    focusSteps: ALL_STEPS,
    prompt:
      '小狐狸弹好了欢快旋律，现在轮到你指挥小象鼓手自由编配四小节打击乐：① 每个小节的第 1 拍放上「🥁 底鼓」稳住重音；② 每个小节至少加入 1 声「👏 军鼓」；③ 全曲点缀至少 4 声「✨ 沙锤」！',
    hint: '先在 4 个小节各自的第一格点亮「🥁 底鼓」，再在每个小节挑一拍放「👏 军鼓」（比如第 3 拍），最后撒上几颗「✨ 沙锤」就大功告成啦！',
    theoryCard: {
      title: '🥁 打击乐三件套分工',
      body: '乐队鼓组里，底鼓负责稳住低音重拍，军鼓负责清脆的反拍律动，沙锤/踩镲负责细密的颗粒感，三者配合就像搭积木一样有层次！',
    },
    winCopy: '酷毙啦！你编配的鼓组层次分明、活力满满，整支乐队都摇摆起来了！',
    rule: { type: 'drum_arrangement' },
    initialState: buildSequenceFromSpec({
      melody: ['5', '6', '5', '3', '2', '3', '5', '-', '6', '8', '6', '5', '3', '2', '1', '-'],
      drums: {
        kick: '----------------',
        snare: '----------------',
        hihat: '----------------',
      },
      lockedMelodySteps: ALL_STEPS,
      lockedDrumSteps: [],
      lockAllExistingNotes: true,
      lockAllExistingDrums: false,
      instrument: 'ukulele',
      bpm: 120,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['5', '6', '5', '3', '2', '3', '5', '-', '6', '8', '6', '5', '3', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      instrument: 'ukulele',
      bpm: 120,
      chordsEnabled: true,
    }),
  },

  {
    id: 11,
    chapterId: 'ch3',
    code: '3-3',
    title: '欢快收尾：回到主音的家',
    badge: '终止式创作',
    voiceTipKey: 'tip_cadence',
    hasDemo: true,
    focusSteps: [12, 13, 14, 15],
    prompt:
      '前三小节的旋律还在半空飘着没唱完呢！请你在第 4 小节发光区自由创作收尾乐句：至少写 3 拍旋律音，并让全曲最后一个响起的音符稳稳落回「最低的主音行」，听听圆满回家的感觉吧！',
    hint: '在第 4 小节（最后 4 列）顺着音阶往下走，保证至少有 3 列点亮了音符，并且最右边最后一个有音符的列点在最底行主音上！',
    theoryCard: {
      title: '🏠 音乐里的「终止式」',
      body: 'C 大调的主音是 do，就像乐曲温暖的家。中间乐句停在其他音上会产生悬念感，全曲结尾回到主音 do，耳朵就会感到安定圆满！',
    },
    winCopy: '听！回到主音收尾的一瞬间，整首曲子稳稳落地，像故事画上了圆满句号！',
    rule: { type: 'cadence_ending' },
    initialState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '5', '6', '5', '3', '5', '4', '3', '2', '5', '-', '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      lockedMelodySteps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      lockedDrumSteps: ALL_STEPS,
      lockAllExistingNotes: true,
      lockAllExistingDrums: true,
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '2', '3', '5', '6', '5', '3', '5', '4', '3', '2', '5', '4', '3', '2', '1'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
  },

  {
    id: 12,
    chapterId: 'ch3',
    code: '3-4',
    title: '毕业公演：原创主题曲',
    badge: '小小作曲家',
    voiceTipKey: 'chapter_3',
    hasDemo: true,
    focusSteps: [],
    prompt:
      '欢迎登上森林音乐厅毕业公演舞台！请自由创作一首四小节原创主题曲：① 每个小节至少写 2 拍旋律（全曲至少 10 个音符、用上至少 4 种音高）；② 搭配至少 2 种打击乐（共至少 6 声鼓点）；③ 最后一个旋律音落在主音（最底行或最顶行）帅气收尾！',
    hint: '想不出开头时，可以点「👂 听示范旋律」找灵感，确保 4 个小节都有旋律、鼓组至少用两行、最后一拍旋律落在最低行或最高行的主音上！',
    theoryCard: {
      title: '🎼 小小作曲家创作秘籍',
      body: '好听的旋律秘诀：用级进与小跳画出波浪起伏，开启「C–G–Am–F 和弦伴奏」铺底，配上稳健鼓点，最后落回主音收尾！',
    },
    winCopy: '🎉 毕业公演大获成功！你创作出了独一无二的四小节原创主题曲，正式荣升森林乐团首席小作曲家！',
    rule: { type: 'theme_composition' },
    initialState: createEmptySequence({
      instrument: 'piano',
      bpm: 118,
      chordsEnabled: true,
    }),
    targetState: buildSequenceFromSpec({
      melody: ['1', '3', '5', '8', '6', '5', '3', '-', '4', '5', '6', '5', '3', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 118,
      chordsEnabled: true,
    }),
  },
];

// ==================== 🎼 自由创作录音室预设模板 ====================
export const STUDIO_TEMPLATES = [
  {
    id: 'twinkle',
    label: '⭐ 小星星',
    state: buildSequenceFromSpec({
      melody: ['1', '1', '5', '5', '6', '6', '5', '-', '4', '4', '3', '3', '2', '2', '1', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '----x-------x---',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'xylophone',
      bpm: 114,
      chordsEnabled: true,
    }),
  },
  {
    id: 'tigers',
    label: '🐯 两只老虎',
    state: buildSequenceFromSpec({
      melody: ['1', '2', '3', '1', '1', '2', '3', '1', '3', '4', '5', '-', '3', '4', '5', '-'],
      drums: {
        kick: 'x-x-x-x-x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x-x-',
      },
      instrument: 'ukulele',
      bpm: 118,
      chordsEnabled: true,
    }),
  },
  {
    id: 'ode',
    label: '🎉 欢乐颂',
    state: buildSequenceFromSpec({
      melody: ['3', '3', '4', '5', '5', '4', '3', '2', '1', '1', '2', '3', '3', '2', '2', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
  },
  {
    id: 'painter',
    label: '🖌️ 粉刷匠',
    state: buildSequenceFromSpec({
      melody: ['5', '3', '5', '3', '5', '3', '1', '-', '2', '4', '3', '2', '5', '-', '-', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x-----',
        hihat: 'x-x-x-x-x-x-x---',
      },
      instrument: 'xylophone',
      bpm: 120,
      chordsEnabled: true,
    }),
  },
  {
    id: 'london',
    label: '🌉 伦敦桥',
    state: buildSequenceFromSpec({
      melody: ['5', '6', '5', '4', '3', '4', '5', '-', '2', '3', '4', '-', '3', '4', '5', '-'],
      drums: {
        kick: 'x---x---x---x---',
        snare: '--x---x---x---x-',
        hihat: 'xxxxxxxxxxxxxxxx',
      },
      instrument: 'brass',
      bpm: 122,
      chordsEnabled: true,
    }),
  },
  {
    id: 'blank',
    label: '🧹 空白画布',
    state: createEmptySequence({
      instrument: 'piano',
      bpm: 116,
      chordsEnabled: true,
    }),
  },
];
