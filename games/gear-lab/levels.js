// 12 Authored Levels for Gear Lab (齿轮连动坊)

export const LEVELS = [
  {
    id: 1,
    title: '初识齿轮传动',
    desc: '放置一个中齿轮，将动力电机的旋转传递给右侧的目标齿轮。',
    tip: '两个咬合的齿轮，转向必定相反！',
    optimalGears: 1,
    tray: ['M', 'S'],
    pegs: [
      { id: 'p_motor', x: 180, y: 200, fixedGear: 'S', isMotor: true, motorDir: 1 },
      { id: 'p_mid', x: 255, y: 200 }, // dist from motor: 75 (S 30 + M 45)
      { id: 'p_target', x: 345, y: 200, fixedGear: 'M', isTarget: true, targetReq: { dir: 1 } }, // dist from mid: 90 (M 45 + M 45)
    ],
  },
  {
    id: 2,
    title: '转向变换器',
    desc: '目标齿轮要求逆时针(⟲)旋转，利用齿轮链完成转向控制！',
    tip: '每增加一个中间齿轮（介轮），输出端的转向就会翻转一次。',
    optimalGears: 2,
    tray: ['S', 'S', 'M'],
    pegs: [
      { id: 'p_motor', x: 160, y: 200, fixedGear: 'M', isMotor: true, motorDir: 1 },
      { id: 'p_1', x: 235, y: 200 }, // M 45 + S 30 = 75
      { id: 'p_2', x: 295, y: 200 }, // S 30 + S 30 = 60
      { id: 'p_target', x: 370, y: 200, fixedGear: 'M', isTarget: true, targetReq: { dir: -1 } }, // S 30 + M 45 = 75
    ],
  },
  {
    id: 3,
    title: '齿轮加速器',
    desc: '用大齿轮带动小齿轮，让终点风车达到 2 倍以上转速！',
    tip: '大齿轮齿数多，转一圈会让小齿轮转好多圈！',
    optimalGears: 1,
    tray: ['S', 'M', 'L'],
    pegs: [
      { id: 'p_motor', x: 200, y: 200, fixedGear: 'L', isMotor: true, motorDir: 1 }, // 24 teeth
      { id: 'p_target', x: 290, y: 200, isTarget: true, targetReq: { minSpeed: 2.0 } }, // L 60 + S 30 = 90 (ratio = 24/12 = 2.0)
    ],
  },
  {
    id: 4,
    title: '齿轮减速器',
    desc: '小马达转得太快啦！请让吊车齿轮慢悠悠平稳转动（转速 ≤ 0.5）。',
    tip: '小齿轮带动大齿轮可以减速并增大力量（扭矩）！',
    optimalGears: 1,
    tray: ['L', 'M', 'S'],
    pegs: [
      { id: 'p_motor', x: 200, y: 200, fixedGear: 'S', isMotor: true, motorDir: 1 }, // 12 teeth
      { id: 'p_target', x: 290, y: 200, isTarget: true, targetReq: { dir: -1, maxSpeed: 0.5 } }, // S 30 + L 60 = 90 (ratio = 0.5)
    ],
  },
  {
    id: 5,
    title: '三角折线避障',
    desc: '中间有固定障碍物阻挡，请将齿轮向上折线排列搭桥绕过去。',
    tip: '齿轮可以在任意角度咬合，不一定要排成一条直线哦！',
    optimalGears: 2,
    tray: ['M', 'M', 'S'],
    pegs: [
      { id: 'p_motor', x: 180, y: 260, fixedGear: 'S', isMotor: true, motorDir: -1 },
      { id: 'p_bridge1', x: 233, y: 207 }, // dx=53, dy=-53, dist=75 (S 30 + M 45)
      { id: 'p_bridge2', x: 323, y: 207 }, // dist=90 (M 45 + M 45)
      { id: 'p_target', x: 376, y: 260, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // dist=75 (M 45 + S 30)
    ],
  },
  {
    id: 6,
    title: '双路动力分流',
    desc: '中央电机要同时带动左右两个不同方向的快乐风车！',
    tip: '一个主动轮可以同时与多个齿轮咬合分流动力。',
    optimalGears: 1,
    tray: ['S', 'M', 'L'],
    pegs: [
      { id: 'p_motor', x: 270, y: 200, fixedGear: 'M', isMotor: true, motorDir: 1 },
      { id: 'p_left', x: 195, y: 200 }, // dist=75 (M 45 + S 30)
      { id: 'p_target_left', x: 135, y: 200, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // dist=60 (S 30 + S 30)
      { id: 'p_target_right', x: 345, y: 200, fixedGear: 'S', isTarget: true, targetReq: { dir: -1 } }, // dist=75 (M 45 + S 30)
    ],
  },
  {
    id: 7,
    title: '破解死锁之谜',
    desc: '小心！如果三个齿轮互相咬合就会发生机械卡死，找一条顺畅路径！',
    tip: '奇数个齿轮闭合成环会产生矛盾转向导致卡死，要避开死锁空位！',
    optimalGears: 2,
    tray: ['S', 'M', 'L'],
    pegs: [
      { id: 'p_motor', x: 180, y: 160, fixedGear: 'S', isMotor: true, motorDir: -1 },
      { id: 'p_trap', x: 233, y: 213 }, // trap peg forming triangle with motor & mid
      { id: 'p_bypass', x: 240, y: 160 }, // S 30 + S 30 = 60
      { id: 'p_mid', x: 315, y: 160 }, // S 30 + M 45 = 75
      { id: 'p_target', x: 390, y: 160, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // M 45 + S 30 = 75
    ],
  },
  {
    id: 8,
    title: '跨越深谷',
    desc: '两端距离较远，巧妙组合不同尺寸的齿轮连成长桥。',
    tip: '大齿轮跨度大，小齿轮更灵活！',
    optimalGears: 2,
    tray: ['L', 'M', 'S', 'S'],
    pegs: [
      { id: 'p_motor', x: 140, y: 200, fixedGear: 'S', isMotor: true, motorDir: 1 },
      { id: 'p_1', x: 230, y: 200 }, // S 30 + L 60 = 90
      { id: 'p_2', x: 335, y: 200 }, // L 60 + M 45 = 105
      { id: 'p_target', x: 410, y: 200, fixedGear: 'S', isTarget: true, targetReq: { dir: -1 } }, // M 45 + S 30 = 75
    ],
  },
  {
    id: 9,
    title: '精准时钟转速',
    desc: '钟表师傅需要秒针以 2.0 倍速度顺时针(↻)快速转动！',
    tip: '兼顾传动方向和放大转速两项指标。',
    optimalGears: 2,
    tray: ['L', 'S', 'M'],
    pegs: [
      { id: 'p_motor', x: 145, y: 200, fixedGear: 'L', isMotor: true, motorDir: -1 }, // 24 teeth
      { id: 'p_1', x: 265, y: 200 }, // L 60 + L 60 = 120 (24 teeth)
      { id: 'p_2', x: 355, y: 200 }, // L 60 + S 30 = 90 (S 12 teeth)
      { id: 'p_target', x: 415, y: 200, fixedGear: 'S', isTarget: true, targetReq: { dir: 1, minSpeed: 2 } }, // S 30 + S 30 = 60; output speed 2.0
    ],
  },
  {
    id: 10,
    title: '竖直提升机',
    desc: '动力源在底部，通过垂直搭接的齿轮列把动力送到顶层吊篮。',
    tip: '齿轮垂直向上排列同样能稳定传递动力。',
    optimalGears: 2,
    tray: ['M', 'L', 'S'],
    pegs: [
      { id: 'p_motor', x: 270, y: 310, fixedGear: 'S', isMotor: true, motorDir: -1 },
      { id: 'p_up1', x: 270, y: 235 }, // S 30 + M 45 = 75
      { id: 'p_up2', x: 270, y: 130 }, // M 45 + L 60 = 105
      { id: 'p_target', x: 270, y: 40, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // L 60 + S 30 = 90
    ],
  },
  {
    id: 11,
    title: '音乐八音盒',
    desc: '同时驱动两个高低音铃铛，创造轻快的机械交响乐！',
    tip: '主轴齿轮通过两个支路分别连接上方与右侧的乐器。',
    optimalGears: 2,
    tray: ['S', 'M', 'L', 'M'],
    pegs: [
      { id: 'p_motor', x: 240, y: 240, fixedGear: 'L', isMotor: true, motorDir: 1 }, // 24 teeth
      { id: 'p_top', x: 240, y: 150 }, // L 60 + S 30 = 90
      { id: 'p_target_top', x: 240, y: 90, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // S 30 + S 30 = 60
      { id: 'p_right', x: 345, y: 240 }, // L 60 + M 45 = 105
      { id: 'p_target_right', x: 420, y: 240, fixedGear: 'S', isTarget: true, targetReq: { dir: 1 } }, // M 45 + S 30 = 75
    ],
  },
  {
    id: 12,
    title: '大师齿轮工坊',
    desc: '终极挑战！连通两端的游乐设施，让整个奇幻工坊一起运转！',
    tip: '全面运用不同尺寸齿轮，合理规划路径，创造完美的工业奇迹！',
    optimalGears: 4,
    tray: ['S', 'M', 'L', 'S', 'M'],
    pegs: [
      { id: 'p_motor', x: 120, y: 200, fixedGear: 'M', isMotor: true, motorDir: 1 },
      { id: 'p_1', x: 195, y: 200 }, // M 45 + S 30 = 75
      { id: 'p_2', x: 285, y: 200 }, // S 30 + L 60 = 90
      { id: 'p_3', x: 375, y: 200 }, // L 60 + S 30 = 90
      { id: 'p_4', x: 450, y: 200 }, // S 30 + M 45 = 75
      { id: 'p_target1', x: 285, y: 110, fixedGear: 'S', isTarget: true, targetReq: { dir: -1 } }, // L 60 + S 30 = 90
      { id: 'p_target2', x: 450, y: 125, fixedGear: 'S', isTarget: true, targetReq: { dir: -1 } }, // M 45 + S 30 = 75
    ],
  },
];

export const CHAPTERS = [
  {
    id: 'basics',
    label: '⚙️ 一、啮合与齿比',
    color: '#0284c7',
    levelIndices: [0, 1, 2, 3],
  },
  {
    id: 'routing',
    label: '🏗️ 二、避障与防死锁',
    color: '#0f766e',
    levelIndices: [4, 5, 6, 7],
  },
  {
    id: 'workshop',
    label: '🏭 三、精密机械工坊',
    color: '#7c3aed',
    levelIndices: [8, 9, 10, 11],
  },
];

export const LEVEL_POE = {
  1: {
    prompt: '主动小齿轮顺时针(↻)转动，经过 1 个中间齿轮传给终点齿轮，终点齿轮会怎么转？',
    options: [
      { id: 'cw', label: '↻ 顺时针（与动力同向）' },
      { id: 'ccw', label: '⟲ 逆时针（与动力反向）' },
      { id: 'stop', label: '⏹ 静止不动' },
    ],
    correctId: 'cw',
    explain: '相邻咬合反向一次，经过 1 个介轮连续反转两次（正→反→正），终点与动力马达同向！',
  },
  2: {
    prompt: '如果动力马达顺时针转，中间放 2 个咬合齿轮传到终点，终点齿轮的转向会……',
    options: [
      { id: 'ccw', label: '⟲ 逆时针（反向）' },
      { id: 'cw', label: '↻ 顺时针（同向）' },
      { id: 'fast', label: '⚡ 无限加速' },
    ],
    correctId: 'ccw',
    explain: '共 4 个齿轮串联（3 次咬合），奇数次翻转使输出端与马达转向相反。',
  },
  3: {
    prompt: '大齿轮（24齿）带动小齿轮（12齿）转动时，小齿轮的转速和方向会……',
    options: [
      { id: 'fast_rev', label: '⚡ 转速变快(2倍)、方向相反' },
      { id: 'slow_rev', label: '🐢 转速变慢(一半)、方向相反' },
      { id: 'fast_same', label: '⚡ 转速变快(2倍)、方向相同' },
    ],
    correctId: 'fast_rev',
    explain: 'ω从 = -ω主 × (Z主/Z从) = -ω主 × (24/12) = -2ω主：转速翻倍、外啮合方向相反！',
  },
  4: {
    prompt: '小齿轮（12齿）带动大齿轮（24齿）转动时，大齿轮的转速和输出扭矩（力气）会……',
    options: [
      { id: 'slow_strong', label: '💪 转速减半、扭矩放大 2 倍' },
      { id: 'fast_strong', label: '⚡ 转速翻倍、扭矩放大 2 倍' },
      { id: 'slow_weak', label: '🐢 转速减半、扭矩也减半' },
    ],
    correctId: 'slow_strong',
    explain: '减速器以速度换力量：传动比 i = 24/12 = 2，转速变为 0.5×，输出扭矩放大为 2.0×！',
  },
  5: {
    prompt: '齿轮沿折线绕过障碍物咬合时，只要中心距等于两半径之和，传动规律会改变吗？',
    options: [
      { id: 'same', label: '📐 不变，仍遵循齿比与反向规律' },
      { id: 'drop', label: '📉 折线会让转速损失一半' },
      { id: 'same_dir', label: '↻ 折线会让相邻齿轮同向转' },
    ],
    correctId: 'same',
    explain: '齿轮咬合只取决于中心距 R1+R2 与齿数比，和排列成直线还是折线无关！',
  },
  6: {
    prompt: '一个中央主动齿轮同时咬合左右两个支路时，两个支路的齿轮能否朝不同方向转？',
    options: [
      { id: 'yes', label: '✅ 可以，由各自经过的级数决定' },
      { id: 'no', label: '❌ 不行，所有分流必定同向' },
      { id: 'jam', label: '⚠️ 分流一定会导致卡死' },
    ],
    correctId: 'yes',
    explain: '右侧直接咬合反转 1 次（逆时针），左侧再经 1 个介轮反转 2 次（顺时针）！',
  },
  7: {
    prompt: '如果把三个齿轮两两互相咬合围成一个封闭三角形，通电后会发生什么？',
    options: [
      { id: 'jam', label: '⚠️ 转向冲突，全部卡死' },
      { id: 'spin', label: '⚡ 互相推动，越转越快' },
      { id: 'one', label: '🔁 只有马达能继续转' },
    ],
    correctId: 'jam',
    explain: '奇数个外啮合齿轮形成闭环时，第 3 个齿轮同时被要求顺时针与逆时针，必然机械死锁！',
  },
  8: {
    prompt: '在动力源(12齿)与终点(12齿)之间插入大齿轮(24齿)和中齿轮(18齿)，终点转速会比马达……',
    options: [
      { id: 'equal', label: '⚖️ 完全相同（介轮不改总齿比）' },
      { id: 'slower', label: '🐢 明显变慢' },
      { id: 'faster', label: '⚡ 明显变快' },
    ],
    correctId: 'equal',
    explain: '单排串联的中间介轮齿数在连乘中互相抵消：i = (24/12)×(18/24)×(12/18) = 12/12 = 1！',
  },
  9: {
    prompt: '主动大轮(24齿)经一串外啮合齿轮传到终点小轮(12齿)，总传动比 i 是多少？',
    options: [
      { id: 'half', label: '⚡ i = 0.5（输出 2 倍速）' },
      { id: 'two', label: '💪 i = 2.0（输出 0.5 倍速）' },
      { id: 'one', label: '⚖️ i = 1.0（等速传动）' },
    ],
    correctId: 'half',
    explain: '简单齿轮列总传动比只由首尾齿数决定：i = Z尾/Z首 = 12/24 = 0.5，输出速度为 2.0×！',
  },
  10: {
    prompt: '把齿轮竖直向上搭接把动力送到顶部时，每级扭矩放大倍数与该级转速倍率的关系是……',
    options: [
      { id: 'inv', label: '⚖️ 互为倒数（快则力小，慢则力大）' },
      { id: 'same', label: '📈 同增同减' },
      { id: 'none', label: '❓ 毫无关系' },
    ],
    correctId: 'inv',
    explain: '根据功率守恒 P = τ·ω，理想传动下转速与扭矩成反比，减速即增扭！',
  },
  11: {
    prompt: '主轴 24 齿分别经 12 齿支路与 18 齿支路带动两个 12 齿铃铛，两只铃铛的转速相比……',
    options: [
      { id: 'same', label: '🎵 完全一样（都是 2 倍速）' },
      { id: 'top_fast', label: '⬆️ 上方支路更快' },
      { id: 'right_fast', label: '➡️ 右侧支路更快' },
    ],
    correctId: 'same',
    explain: '两条支路首尾都是 24齿 → 12齿，中间介轮齿数完全抵消，两只铃铛同为 2.0× 转速！',
  },
  12: {
    prompt: '复杂分流工坊中，中间主轴齿轮同时驱动主干线与上方支路，要让两个目标都逆时针转需满足……',
    options: [
      { id: 'odd', label: '🔢 各自从马达起经过偶数个介轮（奇数次咬合）' },
      { id: 'even', label: '🔢 各自经过奇数个介轮（偶数次咬合）' },
      { id: 'size', label: '⚙️ 只靠选大齿轮就能改变转向' },
    ],
    correctId: 'odd',
    explain: '马达顺时针转，只有经过奇数次外啮合翻转，目标端才会逆时针旋转！',
  },
};

export const SANDBOX_PRESETS = [
  {
    id: 'accelerator',
    name: '⚡ 加速变速箱 (1:6)',
    shortName: '加速变速箱',
    badge: '1:6 复合增速',
    desc: '双层同轴复合齿轮把两级增速相乘：Z24→Z8 (3×) 同轴串联 Z24→Z12 (2×)，实现 6 倍超高速输出！',
    tip: '普通单排齿轮链中间介轮会抵消齿比，只有「同轴复合双齿轮」才能把两级增速连乘（3×2 = 6×）！',
    motorRpm: 30,
    motorDir: 1,
    pegs: [
      { id: 'sb_1', x: 230, y: 205, isMotor: true, motorDir: 1, label: '动力马达' },
      { id: 'sb_2', x: 310, y: 205, label: '复合增速轴' },
      { id: 'sb_3', x: 400, y: 205, isOutput: true, label: '高速输出轴' },
    ],
    placedGears: { sb_1: 'L', sb_2: 'XS', sb_3: 'S' },
    compoundGears: { sb_2: 'L' },
    gearLayers: { sb_1: 0, sb_2: 0, sb_3: 1 },
    belts: [],
    poe: {
      prompt: '大齿轮(24齿)带小齿轮(8齿)加速 3 倍，再用同轴大齿轮(24齿)带 12 齿输出，总转速变为马达的……',
      options: [
        { id: 'x6', label: '⚡ 6 倍速（3×2 = 6，同向）' },
        { id: 'x2', label: '🔁 2 倍速（24÷12 = 2）' },
        { id: 'x5', label: '➕ 5 倍速（3+2 = 5）' },
      ],
      correctId: 'x6',
      explain: '同轴复合齿轮各级速比相乘：(24/8) × (24/12) = 3 × 2 = 6 倍速，两次反转后与马达同向！',
    },
  },
  {
    id: 'reducer',
    name: '🏗️ 大力起重减速箱 (6:1)',
    shortName: '大力起重减速箱',
    badge: '6:1 复合增扭',
    desc: '起重机减速核心！Z8→Z24 (3×扭矩) 同轴串联 Z12→Z24 (2×扭矩)，输出慢 6 倍、力量放大 6 倍！',
    tip: '小马达力气不够吊起重物？用两级复合减速箱把传动比拉到 i = 6:1，输出扭矩立刻放大 6 倍！',
    motorRpm: 60,
    motorDir: 1,
    pegs: [
      { id: 'sb_1', x: 195, y: 205, isMotor: true, motorDir: 1, label: '动力马达' },
      { id: 'sb_2', x: 275, y: 205, label: '复合减速轴' },
      { id: 'sb_3', x: 365, y: 205, isOutput: true, label: '大力绞盘轴' },
    ],
    placedGears: { sb_1: 'XS', sb_2: 'L', sb_3: 'L' },
    compoundGears: { sb_2: 'S' },
    gearLayers: { sb_1: 0, sb_2: 0, sb_3: 1 },
    belts: [],
    poe: {
      prompt: '在 6:1 复合减速箱中，输入 60 RPM 时，末端起重轴的转速与输出扭矩倍数是……',
      options: [
        { id: 'r6', label: '💪 10 RPM · 扭矩放大 6.0×' },
        { id: 'r3', label: '⚙️ 20 RPM · 扭矩放大 3.0×' },
        { id: 'r1', label: '⚡ 360 RPM · 扭矩减小为 1/6' },
      ],
      correctId: 'r6',
      explain: '两级复合总传动比 i = (24/8)×(24/12) = 6，输出 60÷6 = 10 RPM，理想扭矩放大 6.0 倍！',
    },
  },
  {
    id: 'belt',
    name: '🔗 同向皮带传输机',
    shortName: '同向皮带传输机',
    badge: '开式皮带 · 同向',
    desc: '两轴相距较远无法直接咬合时，使用开式皮带传动：不仅跨越远距离，还保持所有滚轮同向转动！',
    tip: '开式皮带传动中，主动轮与从动轮转向完全相同（ω从 = +ω主 × Z主/Z从），且同样遵循齿比规律！',
    motorRpm: 60,
    motorDir: 1,
    pegs: [
      { id: 'sb_1', x: 145, y: 210, isMotor: true, motorDir: 1, label: '主动带轮' },
      { id: 'sb_2', x: 335, y: 210, label: '高速中继轮' },
      { id: 'sb_3', x: 480, y: 210, isOutput: true, label: '末端传送轮' },
    ],
    placedGears: { sb_1: 'L', sb_2: 'S', sb_3: 'N' },
    compoundGears: {},
    gearLayers: { sb_1: 0, sb_2: 0, sb_3: 0 },
    belts: [
      { from: 'sb_1', to: 'sb_2' },
      { from: 'sb_2', to: 'sb_3' },
    ],
    poe: {
      prompt: '用不交叉的皮带连接主动轮(↻顺时针)与远处的从动轮时，从动轮的转向会……',
      options: [
        { id: 'same', label: '↻ 同向旋转（也是顺时针）' },
        { id: 'rev', label: '⟲ 反向旋转（变成逆时针）' },
        { id: 'half', label: '⏹ 没接触牙齿，不能转动' },
      ],
      correctId: 'same',
      explain: '开式皮带包裹两轮外侧，线速度同向拉动，因此所有带轮保持完全相同的旋转方向！',
    },
  },
  {
    id: 'blank',
    name: '🧰 自由机械底板',
    shortName: '空白底板',
    badge: '自由搭建',
    desc: '自由点击画布放置 Z=8/12/16/24 齿轮（靠近已有齿轮自动磁吸咬合），可叠加同轴复合双齿或拉皮带！',
    tip: '试试先放几个齿轮磁吸咬合，再切换到「复合双齿」或「皮带传动」工具，打造你自己的 1:6 变速箱！',
    motorRpm: 60,
    motorDir: 1,
    pegs: [
      { id: 'sb_1', x: 155, y: 205, isMotor: true, motorDir: 1, label: '动力马达' },
    ],
    placedGears: { sb_1: 'N' },
    compoundGears: {},
    gearLayers: { sb_1: 0 },
    belts: [],
    poe: {
      prompt: '大齿轮带小齿轮转动时，小齿轮的转速和方向会……',
      options: [
        { id: 'fast_rev', label: '⚡ 转速更快、外啮合方向相反' },
        { id: 'slow_rev', label: '🐢 转速更慢、方向相反' },
        { id: 'fast_same', label: '⚡ 转速更快、外啮合方向相同' },
      ],
      correctId: 'fast_rev',
      explain: '外啮合时小齿轮转得更快且反向；若改用开式皮带连接，则转得更快且与主动轮同向！',
    },
  },
];

