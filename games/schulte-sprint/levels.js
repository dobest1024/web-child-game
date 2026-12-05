// 舒尔特闪电格 (schulte-sprint) - 12 关渐进式视觉扫视训练（4 大篇章）

export const CHAPTERS = [
  { id: 1, name: '极速热身 3×3', range: [1, 3], color: '#0284c7', icon: '⚡' },
  { id: 2, name: '专注进阶 4×4', range: [4, 6], color: '#059669', icon: '🎯' },
  { id: 3, name: '视觉大师 5×5', range: [7, 9], color: '#d97706', icon: '🦅' },
  { id: 4, name: '双色脑力闪电', range: [10, 12], color: '#7c3aed', icon: '🔴' },
];

export const LEVELS = [
  // ===== 篇章一：极速热身 3×3（1–3 关）=====
  {
    id: 1,
    chapter: 1,
    size: 3,
    mode: 'asc',
    title: '数字起跑 1–9',
    ruleText: '按从小到大顺序，飞快点完 1 到 9！',
    goldMs: 6500,
    silverMs: 10500,
    tip: '眼睛尽量盯住方格正中间，用余光扫视四周找数字会更快哦！',
    voiceKey: 'ch1',
  },
  {
    id: 2,
    chapter: 1,
    size: 3,
    mode: 'desc',
    title: '逆向冲刺 9–1',
    ruleText: '按从大到小顺序，从 9 倒数点到 1！',
    goldMs: 7500,
    silverMs: 12000,
    tip: '倒序搜索能激活大脑逆向视觉通道，心里默念 9、8、7 往前冲！',
    voiceKey: 'ch1',
  },
  {
    id: 3,
    chapter: 1,
    size: 3,
    mode: 'alpha',
    title: '字母热身 A–I',
    ruleText: '按字母表顺序，快速点完 A 到 I！',
    goldMs: 8000,
    silverMs: 13000,
    tip: '边点当前字母，边用余光提前锁定下一个字母的位置！',
    voiceKey: 'ch1',
  },

  // ===== 篇章二：专注进阶 4×4（4–6 关）=====
  {
    id: 4,
    chapter: 2,
    size: 4,
    mode: 'asc',
    title: '极速方阵 1–16',
    ruleText: '按顺序快速点完 1 到 16，挑战 4×4 专注阵！',
    goldMs: 13000,
    silverMs: 20000,
    tip: '16 格范围变大啦，试着稳住视线中心，减少眼球来回大幅跳转。',
    voiceKey: 'ch2',
  },
  {
    id: 5,
    chapter: 2,
    size: 4,
    mode: 'desc',
    title: '倒序疾走 16–1',
    ruleText: '从 16 一路倒序点到 1，注意别跳号！',
    goldMs: 15000,
    silverMs: 23000,
    tip: '倒数时节奏稳比猛冲更重要，保持均匀呼吸看清再点！',
    voiceKey: 'ch2',
  },
  {
    id: 6,
    chapter: 2,
    size: 4,
    mode: 'alpha',
    title: '字母风暴 A–P',
    ruleText: '按顺序点完 A 到 P，展现你的字母搜索力！',
    goldMs: 16000,
    silverMs: 25000,
    tip: '遇到 H、I、J、K 附近容易卡壳，可以提前默念下一小节字母！',
    voiceKey: 'ch2',
  },

  // ===== 篇章三：视觉大师 5×5（7–9 关）=====
  {
    id: 7,
    chapter: 3,
    size: 5,
    mode: 'asc',
    title: '经典舒尔特 1–25',
    ruleText: '标准 5×5 舒尔特方格！按顺序点完 1 到 25！',
    goldMs: 24000,
    silverMs: 36000,
    tip: '这是最经典的国际标准舒尔特训练表！眼睛盯住中心格，用周边视野扫全盘。',
    voiceKey: 'ch3',
  },
  {
    id: 8,
    chapter: 3,
    size: 5,
    mode: 'desc',
    title: '逆向大师 25–1',
    ruleText: '高阶逆向搜索！从 25 倒序点完到 1！',
    goldMs: 28000,
    silverMs: 42000,
    tip: '25 格倒序非常考验专注耐力，尽量一次锁定两三个相邻数字的位置！',
    voiceKey: 'ch3',
  },
  {
    id: 9,
    chapter: 3,
    size: 5,
    mode: 'asc',
    distraction: 'rainbow',
    title: '彩虹干扰 1–25',
    ruleText: '忽略五颜六色的彩虹底色，按顺序点完 1 到 25！',
    goldMs: 27000,
    silverMs: 40000,
    tip: '彩虹底色会故意分散注意力，练习“过滤无关颜色、只抓数字”的超能力！',
    voiceKey: 'ch3',
  },

  // ===== 篇章四：双色脑力闪电（10–12 关）=====
  {
    id: 10,
    chapter: 4,
    size: 3,
    mode: 'dualColor',
    title: '红蓝交替 3×3',
    ruleText: '红蓝双色交替点击：红1 → 蓝1 → 红2 → 蓝2 … 直到红5！',
    goldMs: 9500,
    silverMs: 15000,
    tip: '先点红色 1，再点蓝色 1，接着红色 2、蓝色 2……锻炼大脑双通道快速切换！',
    voiceKey: 'ch4',
  },
  {
    id: 11,
    chapter: 4,
    size: 4,
    mode: 'dualColor',
    title: '双通道闪电 4×4',
    ruleText: '红蓝两队各 1 到 8，严格按「红1 → 蓝1 → 红2 → 蓝2」交替点完！',
    goldMs: 19000,
    silverMs: 29000,
    tip: '每次点完红格立刻把注意力切到蓝格，别被同颜色的下一个数字带偏哦！',
    voiceKey: 'ch4',
  },
  {
    id: 12,
    chapter: 4,
    size: 5,
    mode: 'dualColor',
    title: '终极双色 5×5',
    ruleText: '终极 25 格双色极限切换：红1 → 蓝1 … 蓝12 → 红13！',
    goldMs: 36000,
    silverMs: 52000,
    tip: '大师级红蓝舒尔特终极考验！盯紧顶部“下一个目标”徽章，稳中求快！',
    voiceKey: 'ch4',
  },
];

export function getLevelById(id) {
  return LEVELS.find((lvl) => lvl.id === id) || null;
}

export function getLevelsByChapter(chapterId) {
  return LEVELS.filter((lvl) => lvl.chapter === chapterId);
}
