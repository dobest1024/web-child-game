// 彩虹光学实验室 (laser-mirror) - 3 大篇章 12 关科学探究实验 + 自由光学实验台
// 严格区分：平面镜 → 光的反射（入射角 = 反射角）；透镜与三棱镜 → 光的折射与色散；RGB → 光的加色混合

export const CHAPTERS = [
  { id: 1, name: '平面镜反射工坊', range: [1, 4], color: '#38bdf8', icon: '🪞' },
  { id: 2, name: '透镜折射与三棱镜色散', range: [5, 8], color: '#a855f7', icon: '🌈' },
  { id: 3, name: 'RGB 三原色混光大师', range: [9, 12], color: '#f59e0b', icon: '🎨' },
];

export const SANDBOX_MODE = {
  id: 'sandbox',
  isSandbox: true,
  title: '自由光学实验台',
  question: '自由光学实验台已就绪！随意添加平面镜、凸透镜、凹透镜、三棱镜和滤色片，切换光源颜色与平行光束，打开法线与角度尺自由探索光的反射、折射、色散与三原色混合吧！',
  initialState: {
    sources: [
      { id: 'sb_src1', x: 55, y: 190, angleDeg: 0, color: 'white', beamCount: 1, beamSpacing: 18, label: '主光源' },
    ],
    walls: [],
    sensors: [
      { id: 'sb_screen', x: 560, y: 260, radius: 28, requiredColor: 'any', kind: 'screen', label: '观察屏' },
    ],
    elements: [
      { id: 'sb_p1', type: 'prism', x: 260, y: 190, angleDeg: 0, radius: 44, movable: true, rotatable: true, label: '三棱镜' },
    ],
    selectedChoice: '',
  },
  presets: [
    {
      id: 'reflection_law',
      label: '🪞 平面镜反射角',
      showProtractor: true,
      tip: '拖动并旋转平面镜，打开“法线与角度”尺，观察入射角与反射角始终相等！',
      state: {
        sources: [
          { id: 'sb_src1', x: 55, y: 115, angleDeg: 0, color: 'white', beamCount: 1, beamSpacing: 18, label: '激光源' },
        ],
        walls: [
          { id: 'sb_w1', x: 295, y: 40, w: 26, h: 170, label: '挡板' },
        ],
        sensors: [
          { id: 'sb_s1', x: 545, y: 285, radius: 24, requiredColor: 'white', kind: 'crystal', label: '水晶靶' },
        ],
        elements: [
          { id: 'sb_m1', type: 'mirror', x: 205, y: 115, angleDeg: 45, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
          { id: 'sb_m2', type: 'mirror', x: 205, y: 285, angleDeg: 45, length: 78, movable: true, rotatable: true, label: '平面镜 2' },
        ],
      },
    },
    {
      id: 'lens_compare',
      label: '🔍 凸凹透镜对比',
      showProtractor: true,
      tip: '分别把凸透镜和凹透镜移进平行光束里，亲眼对比“实焦点会聚”与“虚焦点发散”！',
      state: {
        sources: [
          { id: 'sb_src1', x: 55, y: 190, angleDeg: 0, color: 'white', beamCount: 5, beamSpacing: 18, label: '平行太阳光' },
        ],
        walls: [],
        sensors: [
          { id: 'sb_sun', x: 470, y: 190, radius: 18, requiredColor: 'white', minRays: 5, requiresLens: 'convexLens', kind: 'sunflower', label: '焦点向日葵' },
        ],
        elements: [
          { id: 'sb_cvx', type: 'convexLens', x: 320, y: 190, angleDeg: 90, height: 118, focalLength: 150, movable: true, rotatable: true, label: '凸透镜' },
          { id: 'sb_ccv', type: 'concaveLens', x: 215, y: 310, angleDeg: 90, height: 112, focalLength: 110, movable: true, rotatable: true, label: '凹透镜' },
        ],
      },
    },
    {
      id: 'newton_prism',
      label: '🌈 三棱镜牛顿彩虹',
      showProtractor: true,
      tip: '旋转三棱镜或用平面镜接住七彩光，观察红光偏折最小、紫光偏折最大的色散规律！',
      state: {
        sources: [
          { id: 'sb_src1', x: 55, y: 130, angleDeg: 0, color: 'white', beamCount: 1, beamSpacing: 18, label: '太阳白光' },
        ],
        walls: [],
        sensors: [
          { id: 'sb_spec', x: 540, y: 262, halfHeight: 72, requiredColor: 'rainbow', kind: 'spectrum', label: '七彩光谱屏' },
        ],
        elements: [
          { id: 'sb_p1', type: 'prism', x: 270, y: 130, angleDeg: 0, radius: 44, movable: true, rotatable: true, label: '三棱镜' },
          { id: 'sb_m1', type: 'mirror', x: 455, y: 95, angleDeg: 135, length: 78, movable: true, rotatable: true, label: '平面镜' },
        ],
      },
    },
    {
      id: 'rgb_mixer',
      benchMode: 'raytrace',
      label: '🎨 RGB 三原色混光',
      showProtractor: false,
      tip: '调节三面平面镜与红绿蓝滤色片，把红、绿、蓝三束光在中间屏幕上自由混出黄、青、品红与纯白光！',
      state: {
        sources: [
          { id: 'sb_r', x: 55, y: 75, angleDeg: 0, color: 'red', beamCount: 1, beamSpacing: 18, label: '红光源' },
          { id: 'sb_g', x: 585, y: 130, angleDeg: 180, color: 'green', beamCount: 1, beamSpacing: 18, label: '绿光源' },
          { id: 'sb_b', x: 55, y: 310, angleDeg: 0, color: 'blue', beamCount: 1, beamSpacing: 18, label: '蓝光源' },
        ],
        walls: [],
        sensors: [
          { id: 'sb_scr', x: 320, y: 195, radius: 28, requiredColor: 'white', kind: 'screen', label: '混光接收屏' },
        ],
        elements: [
          { id: 'sb_mr', type: 'mirror', x: 320, y: 75, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
          { id: 'sb_mg', type: 'mirror', x: 432, y: 130, angleDeg: 165, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
          { id: 'sb_mb', type: 'mirror', x: 320, y: 310, angleDeg: 135, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
        ],
      },
    },
    {
      id: 'snell_tank',
      benchMode: 'snell',
      isProBench: true,
      label: '🌊 斯涅尔折射与全反射',
      showProtractor: true,
      question: '【进阶实验台 ①】斯涅尔折射水槽与全反射：切换上下介质（空气/水/玻璃/钻石）并拖动激光器改变入射角，观察折射光与反射光的分束变化，亲手触发光纤通信背后的“全反射”奇观！',
      tip: '提示：把上层设为水(1.33)或玻璃(1.52)、下层设为空气(1.00)，再缓慢增大入射角超过临界角 θc，见证折射光瞬间消失、光束 100% 反射！',
      benchConfig: {
        upperMedium: 'air',
        lowerMedium: 'water',
        incidentDeg: 40,
        laserColor: 'cyan',
      },
      scienceCard: {
        title: '斯涅尔折射定律与全反射（光纤原理）',
        body: '光从一种透明介质斜射入另一种透明介质时遵循斯涅尔定律 n₁·sinθ₁ = n₂·sinθ₂。当光从折射率大的光密介质射向光疏介质（n₁ > n₂），且入射角大于等于临界角 θc = arcsin(n₂/n₁) 时，折射光完全消失，光线全部反射回原介质，这就是光纤高速传输光信号的秘密！',
        formula: 'n₁ · sin θ₁ = n₂ · sin θ₂ ｜ 临界角 sin θc = n₂ / n₁',
      },
      state: { sources: [], walls: [], sensors: [], elements: [] },
    },
    {
      id: 'thin_lens_bench',
      benchMode: 'thinlens',
      isProBench: true,
      label: '🕯️ 凸透镜成像光具座',
      showProtractor: true,
      question: '【进阶实验台 ②】凸透镜成像光具座：在带厘米刻度的光具座上左右拖动发光蜡烛，跨越 >2f、=2f、f~2f 与 <f 区域，移动光屏寻找最清晰实像，或观察放大镜正立虚像！',
      tip: '提示：拖动左侧发光蜡烛和右侧光屏，观察 3 条特殊光线如何精准交汇，实时验证薄透镜公式 1/u + 1/v = 1/f！',
      benchConfig: {
        u: 24,
        f: 10,
        objectHeight: 4,
        screenPos: 17,
        showPrincipalRays: true,
      },
      scienceCard: {
        title: '凸透镜成像规律与薄透镜公式',
        body: '凸透镜能按物距 u 与焦距 f 的关系成不同性质的像：u > 2f 成倒立缩小实像（照相机）；u = 2f 成倒立等大实像；f < u < 2f 成倒立放大实像（投影仪）；u < f 时折射光反向延长交于同侧，成正立放大虚像（放大镜）！',
        formula: '1/u + 1/v = 1/f ｜ 放大率 m = -v/u',
      },
      state: { sources: [], walls: [], sensors: [], elements: [] },
    },
    {
      id: 'eye_optics',
      benchMode: 'eye',
      isProBench: true,
      label: '👁️ 近视与远视矫正',
      showProtractor: true,
      question: '【进阶实验台 ③】人眼屈光与眼镜矫正实验室：切换正常眼、近视眼（焦点落视网膜前）和远视眼（焦点落视网膜后），在眼前装上凹透镜或凸透镜并调节度数，让光线重新精准聚焦在视网膜上！',
      tip: '提示：观察右上角视网膜清晰度监测窗！先切换“近视眼”或“远视眼”，再挑选合适的凹/凸透镜并调节屈光度 D，直到视力表字母 E 变得 100% 清晰！',
      benchConfig: {
        eyeType: 'myopia',
        lensType: 'none',
        lensDiopter: 4.0,
        objectMode: 'far',
      },
      scienceCard: {
        title: '近视眼与远视眼的光学矫正',
        body: '正常人眼把远处平行光恰好聚焦在视网膜上。近视眼因晶状体过凸或眼轴偏长，焦点落在视网膜前方，需要配戴具有发散作用的凹透镜把焦点向后推回视网膜；远视眼焦点落在视网膜后方，需要配戴具有会聚作用的凸透镜把焦点提前拉回视网膜！',
        formula: '近视眼 + 凹透镜(发散, -D) ｜ 远视眼 + 凸透镜(会聚, +D)',
      },
      state: { sources: [], walls: [], sensors: [], elements: [] },
    },
  ],
};

export const PRO_BENCHES = SANDBOX_MODE.presets
  .map((preset, presetIndex) => ({ ...preset, presetIndex }))
  .filter((preset) => preset.isProBench);

export const LEVEL_PREDICTIONS = {
  1: {
    prompt: '动手前先猜一猜：把平面镜放进水平白光路径后，光线会怎么改变方向？',
    options: [
      { id: 'reflect', label: '在镜面弹回并满足 入射角 = 反射角' },
      { id: 'pass', label: '直接穿过平面镜向前直走' },
      { id: 'random', label: '朝任意方向散开' },
    ],
    correctId: 'reflect',
    explain: '平面镜不透光，光线会在镜面发生光的反射，且始终满足入射角等于反射角。',
  },
  2: {
    prompt: '潜望镜由两面平面镜组成，光束能成功绕过厚挡板靠的是什么？',
    options: [
      { id: 'double_reflect', label: '两面平行倾斜平面镜接力反射两次' },
      { id: 'bend_air', label: '红光在空气中自己弯曲绕过挡板' },
      { id: 'pierce', label: '红光直接穿透不透明挡板' },
    ],
    correctId: 'double_reflect',
    explain: '光在均匀空气里沿直线传播，必须借助两面平面镜连续反射两次才能绕开障碍物。',
  },
  3: {
    prompt: '如果你把平面镜顺时针转动一个小角度 Δθ，反射光线会转动多少？',
    options: [
      { id: 'double', label: '同向转动 2×Δθ（镜面转角的一倍变两倍）' },
      { id: 'same', label: '只转动相同的 Δθ' },
      { id: 'none', label: '反射光线方向完全不动' },
    ],
    correctId: 'double',
    explain: '法线随镜面转 Δθ，入射角和反射角各变 Δθ，因此反射光总偏转 2×Δθ！',
  },
  4: {
    prompt: '三镜迷宫中，每次改变光路方向都属于哪种光学现象？',
    options: [
      { id: 'refl', label: '全部是“光的反射”（光线未穿过镜面）' },
      { id: 'refr', label: '全部是“光的折射”' },
      { id: 'disp', label: '光的色散分解成七彩光' },
    ],
    correctId: 'refl',
    explain: '平面镜改变光路是典型的光的反射；折射只在光穿过透明介质时发生。',
  },
  5: {
    prompt: '五束平行太阳光穿过“中间厚、边缘薄”的凸透镜后，会发生什么？',
    options: [
      { id: 'converge', label: '发生折射并向中央会聚到同一个实焦点' },
      { id: 'diverge', label: '向四周散开，永远不会相交' },
      { id: 'bounce', label: '全部弹回光源方向' },
    ],
    correctId: 'converge',
    explain: '凸透镜对平行光有折射会聚作用，所有平行光都会精准汇集在实焦点 F 上。',
  },
  6: {
    prompt: '要在中央挡板后同时照亮上下两颗水晶，哪种透镜能把平行光“撑开”？',
    options: [
      { id: 'concave', label: '中间薄、边缘厚的凹透镜（折射发散）' },
      { id: 'convex', label: '中间厚、边缘薄的凸透镜（折射会聚）' },
      { id: 'neither', label: '两种透镜都会把光聚在挡板上' },
    ],
    correctId: 'concave',
    explain: '凹透镜使平行光向外折射发散，反向延长线交于虚焦点 F\'，刚好绕过中央挡板。',
  },
  7: {
    prompt: '太阳白光穿过透明玻璃三棱镜色散成彩虹时，红光和紫光谁偏折得更多？',
    options: [
      { id: 'violet', label: '紫光偏折最大，红光偏折最小' },
      { id: 'red', label: '红光偏折最大，紫光偏折最小' },
      { id: 'equal', label: '所有色光偏折角度一模一样' },
    ],
    correctId: 'violet',
    explain: '玻璃对紫光的折射率比红光更大，所以紫光向底边偏折最明显，红光偏折最小。',
  },
  8: {
    prompt: '先用平面镜改变白光路线、再用三棱镜分光，这两种器材分别利用了什么？',
    options: [
      { id: 'combo', label: '平面镜用光的反射，三棱镜用光的折射与色散' },
      { id: 'both_reflect', label: '两者都只利用了光的反射' },
      { id: 'dye', label: '三棱镜内部颜料把白光染成七色' },
    ],
    correctId: 'combo',
    explain: '平面镜负责反射转向，玻璃三棱镜负责双界面折射色散，各司其职！',
  },
  9: {
    prompt: '与画画调颜料不同，色光叠加越混越亮！猜猜把哪两种原色光叠加会变黄光？',
    options: [
      { id: 'rg', label: '红光与绿光叠加' },
      { id: 'gb', label: '绿光与蓝光叠加' },
      { id: 'rb', label: '红光与蓝光叠加' },
    ],
    correctId: 'rg',
    explain: '屏幕显色遵循 RGB 加色规律，红光与绿光同时射入人眼会合成明亮的黄光！',
  },
  10: {
    prompt: '当白光穿过一块纯绿色的透明滤色片后，射出的光线会变成什么颜色？',
    options: [
      { id: 'green_only', label: '只剩下绿光（其余色光被滤色片吸收）' },
      { id: 'still_white', label: '仍然是白光不变' },
      { id: 'black', label: '光线全部消失变黑' },
    ],
    correctId: 'green_only',
    explain: '彩色滤色片就像色光筛子，只允许与自身颜色相同的色光透过。',
  },
  11: {
    prompt: '如果把绿色滤色片错误地挡在纯蓝光前面，会发生什么现象？',
    options: [
      { id: 'blocked', label: '蓝光被完全阻挡，滤色片后没有光线通过' },
      { id: 'turn_green', label: '蓝光会被染成绿光继续前进' },
      { id: 'turn_cyan', label: '自动变成青光穿过' },
    ],
    correctId: 'blocked',
    explain: '纯蓝光不含绿光成分，遇到只透绿光的滤色片会被完全吸收阻挡！',
  },
  12: {
    prompt: '当红、绿、蓝三束原色光同时叠加在同一块白色屏幕上时，屏幕会呈现？',
    options: [
      { id: 'white', label: '耀眼的纯白光（加色混合）' },
      { id: 'black', label: '漆黑一片（像颜料一样变暗）' },
      { id: 'brown', label: '暗褐色' },
    ],
    correctId: 'white',
    explain: '红、绿、蓝三原色光等强叠加会重新合出纯白光，这就是电子显示屏的原理！',
  },
};

export const BENCH_PREDICTIONS = {
  raytrace: {
    prompt: '自由光学实验台猜想：如果在白光路径上先放红滤色片、再串联蓝滤色片，最后还能看到光吗？',
    options: [
      { id: 'none', label: '不能，红光无法穿过蓝滤色片，光路会被完全阻断' },
      { id: 'magenta', label: '会变成品红光继续前进' },
      { id: 'white', label: '还是白光' },
    ],
    correctId: 'none',
    explain: '串联滤色片是“逐层筛选”，红滤色片只留红光，后续蓝滤色片把红光吸收掉。',
  },
  snell: {
    prompt: '先猜一猜：当激光从折射率较大的水或玻璃射向空气（光密 → 光疏），不断增大入射角会发生什么？',
    options: [
      { id: 'tir', label: '折射角先增大到 90°，超过临界角后发生“全反射”' },
      { id: 'smaller', label: '折射角会比入射角更小，始终贴近法线' },
      { id: 'straight', label: '光线永远沿直线穿出，不会偏折' },
    ],
    correctId: 'tir',
    explain: '光密射向光疏时折射角大于入射角；一旦入射角 ≥ 临界角 θc，折射光彻底消失，实现 100% 全反射！',
  },
  thinlens: {
    prompt: '先猜一猜：把发光蜡烛慢慢移到凸透镜一倍焦距以内（u < f）时，右侧光屏还能接到清晰的像吗？',
    options: [
      { id: 'virtual', label: '光屏接不到像，但透过透镜能看到正立放大的虚像' },
      { id: 'tiny_real', label: '光屏上会出现一个倒立缩小的实像' },
      { id: 'black', label: '光线被凸透镜全部挡住' },
    ],
    correctId: 'virtual',
    explain: 'u < f 时折射光线向外发散，无法在光屏上会聚，但反向延长线在同侧形成正立放大虚像——这就是放大镜！',
  },
  eye: {
    prompt: '先猜一猜：近视眼看远处时，平行光线会聚焦在视网膜前方，应该戴哪种镜片矫正？',
    options: [
      { id: 'concave', label: '戴凹透镜（发散光线，把焦点往后推回视网膜）' },
      { id: 'convex', label: '戴凸透镜（更强会聚光线）' },
      { id: 'flat', label: '戴普通平光玻璃即可' },
    ],
    correctId: 'concave',
    explain: '近视眼会聚能力过强，凹透镜先让平行光轻微发散，再经晶状体会聚就能正好落在视网膜上！',
  },
};

export const LEVELS = [
  // ================= 篇章一：平面镜反射工坊（1–4 关）=================
  {
    id: 1,
    chapter: 1,
    title: '拐角传光：初识平面镜反射',
    question: '光在均匀空气里沿直线传播，直接飞过了右侧实验台！请移动并旋转平面镜，通过光的反射把白光精准照亮下方的水晶吧！',
    hint: '先把平面镜拖到光束所在的水平路径正上方，再慢慢旋转镜面角度，观察法线两侧的入射角与反射角，让光束竖直向下反射进水晶。',
    winMessage: '太棒了！你成功用平面镜的反射原理，让沿直线传播的光束优雅拐弯点亮了水晶！',
    sources: [
      { id: 'src1', x: 55, y: 110, angleDeg: 0, color: 'white', beamCount: 1, label: '白光源' },
    ],
    walls: [
      { id: 'wall1', x: 165, y: 180, w: 120, h: 26, label: '遮光挡板' },
    ],
    sensors: [
      { id: 's1', x: 420, y: 300, radius: 24, requiredColor: 'white', kind: 'crystal', label: '白光水晶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 240, y: 280, angleDeg: 10, length: 80, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 420, y: 110, angleDeg: 45, length: 80, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '光的直线传播与平面镜反射',
      body: '光在空气中沿直线传播，遇到平面镜时会发生“光的反射”，弹回原来的空间。垂直于镜面的虚线叫作法线，光线反射时始终遵守：入射角等于反射角！',
      formula: '平面镜 → 光的反射：∠入射角 = ∠反射角',
    },
  },
  {
    id: 2,
    chapter: 1,
    title: '潜望镜工坊：双镜绕过挡板',
    question: '一道厚厚的不透明挡板拦住了红光的去路！利用两面平面镜搭建光学潜望镜，把红光从挡板下方反射绕过去点亮右下的红水晶吧！',
    hint: '第一面平面镜放在挡板左侧的光路上，把红光向下反射；第二面平面镜放在下方对应位置，再把红光水平向右反射穿出挡板下方！',
    winMessage: '潜望镜大成功！潜水艇在水下能看到海面上的船只，靠的正是两面平面镜的连续反射！',
    sources: [
      { id: 'src1', x: 55, y: 100, angleDeg: 0, color: 'red', beamCount: 1, label: '红激光' },
    ],
    walls: [
      { id: 'wall1', x: 280, y: 40, w: 34, h: 195, label: '不透明挡板' },
    ],
    sensors: [
      { id: 's1', x: 545, y: 290, radius: 24, requiredColor: 'red', kind: 'crystal', label: '红光水晶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 185, y: 195, angleDeg: 10, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 390, y: 290, angleDeg: 120, length: 78, movable: true, rotatable: true, label: '平面镜 2' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 200, y: 100, angleDeg: 45, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 200, y: 290, angleDeg: 45, length: 78, movable: true, rotatable: true, label: '平面镜 2' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '潜望镜与多次反射',
      body: '光无法穿过不透明障碍物，但我们可以用两面平行倾斜摆放的平面镜接力反射光线，让光路像楼梯一样绕过障碍物。潜水艇潜望镜就是这样把海面景象传到舱内的！',
      formula: '两面平行平面镜 → 两次反射绕开障碍物',
    },
  },
  {
    id: 3,
    chapter: 1,
    title: '斜角狙击：任意角度反射定律',
    question: '蓝水晶藏在斜上方两道挡板之间的窄缝里！移动并精细旋转平面镜，打开“法线与角度”尺观察反射角的变化，把蓝光斜射进水晶吧！',
    hint: '把平面镜放在下方蓝色光束上，微调镜面倾斜角度——镜面每转动一点点，反射光线就会转动两倍的角度，很快就能瞄准斜上方的蓝水晶！',
    winMessage: '精准命中！不管光束以什么角度射向平面镜，反射角永远严格等于入射角！',
    sources: [
      { id: 'src1', x: 60, y: 290, angleDeg: 0, color: 'blue', beamCount: 1, label: '蓝激光' },
    ],
    walls: [
      { id: 'wall1', x: 245, y: 145, w: 85, h: 24, label: '上挡板' },
      { id: 'wall2', x: 470, y: 185, w: 28, h: 155, label: '右挡板' },
    ],
    sensors: [
      { id: 's1', x: 420, y: 100, radius: 24, requiredColor: 'blue', kind: 'crystal', label: '蓝光水晶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 185, y: 210, angleDeg: 85, length: 82, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 310, y: 290, angleDeg: 150, length: 82, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '任意角度的反射规律',
      body: '平面镜不只是能把光拐直角！改变平面镜的倾斜角度会同时改变法线方向和入射角。因为反射角始终等于入射角，镜面转动小角度就能灵活控制反射光瞄准任意目标。',
      formula: '镜面旋转 Δθ → 反射光线偏转 2×Δθ，且始终 ∠i = ∠r',
    },
  },
  {
    id: 4,
    chapter: 1,
    title: '三镜迷宫：光之反射大师',
    question: '绿色光束面前有两道交错的遮光墙！布置并旋转三面平面镜把绿光一路反射绕过迷宫照亮右上角水晶，再选出正确的光学原理结论！',
    hint: '第一面镜把绿光向下反射，第二面镜把绿光从第一道墙下面向右反射，第三面镜再把绿光斜向上反射越过第二道墙直达绿水晶！',
    winMessage: '第一篇章完美通关！你已经彻底掌握平面镜反射定律，绝不会再把反射和折射搞混啦！',
    sources: [
      { id: 'src1', x: 55, y: 85, angleDeg: 0, color: 'green', beamCount: 1, label: '绿激光' },
    ],
    walls: [
      { id: 'wall1', x: 225, y: 25, w: 28, h: 215, label: '左迷宫墙' },
      { id: 'wall2', x: 430, y: 175, w: 28, h: 185, label: '右迷宫墙' },
    ],
    sensors: [
      { id: 's1', x: 465, y: 80, radius: 24, requiredColor: 'green', kind: 'crystal', label: '绿光水晶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 140, y: 170, angleDeg: 15, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 270, y: 315, angleDeg: 100, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 365, y: 210, angleDeg: 80, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 150, y: 85, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 150, y: 305, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 335, y: 305, angleDeg: 150, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: 'reflection_law',
    },
    choices: [
      { id: 'reflection_law', label: 'A', text: '平面镜改变光路属于“光的反射”，光线未穿过镜子，且入射角等于反射角' },
      { id: 'wrong_refraction', label: 'B', text: '平面镜改变光路属于“光的折射”，光线穿过了透明镜面' },
      { id: 'curved_light', label: 'C', text: '激光会自动拐弯绕过障碍墙，不需要遵守固定角度规律' },
    ],
    goal: {
      requiredChoice: 'reflection_law',
    },
    scienceCard: {
      title: '牢记区分：平面镜是“反射”不是“折射”',
      body: '光线照在不透明的平面镜表面后被弹回空气，这种现象叫“光的反射”；只有当光线斜着穿过玻璃、水或透镜等透明介质并发生偏折时，才叫“光的折射”！',
      formula: '平面镜弹回光线 = 光的反射（∠i = ∠r）',
    },
  },

  // ================= 篇章二：透镜折射与三棱镜色散（5–8 关）=================
  {
    id: 5,
    chapter: 2,
    title: '阳光聚火：凸透镜折射会聚',
    question: '五束平行太阳光照向向日葵，但能量太分散没法点亮它！移动凸透镜进入平行光束并前后寻找合适位置，通过光的折射把阳光会聚到向日葵靶心吧！',
    hint: '把凸透镜拖到平行光束中间，观察折射后的光线在哪里汇聚成一个最亮的焦点——左右移动凸透镜，直到焦点正好落在向日葵花心上！',
    winMessage: '向日葵盛开啦！你亲手找到了凸透镜的实焦点，这就是放大镜能聚焦阳光的秘密！',
    sources: [
      { id: 'src1', x: 55, y: 190, angleDeg: 0, color: 'white', beamCount: 5, beamSpacing: 18, label: '平行太阳光' },
    ],
    walls: [],
    sensors: [
      { id: 's1', x: 510, y: 190, radius: 16, requiredColor: 'white', minRays: 5, requiresLens: 'convexLens', kind: 'sunflower', label: '向日葵焦点靶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'lens1', type: 'convexLens', x: 185, y: 85, angleDeg: 90, height: 118, focalLength: 150, movable: true, rotatable: false, label: '凸透镜' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'lens1', type: 'convexLens', x: 360, y: 190, angleDeg: 90, height: 118, focalLength: 150, movable: true, rotatable: false, label: '凸透镜' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '凸透镜的折射与会聚作用',
      body: '中间厚、边缘薄的透明玻璃叫凸透镜。平行光穿过凸透镜时会发生真正的“光的折射”，向中心弯折并精确会聚在同一个实焦点 F 上！（注意：千万不要用放大镜对着太阳看眼睛哦！）',
      formula: '平行光 + 凸透镜 → 光的折射会聚 → 实焦点 F',
    },
  },
  {
    id: 6,
    chapter: 2,
    title: '双靶点亮：凸凹透镜真对比',
    question: '平行光束正前方立着一块中央挡板，上下两侧各有一颗水晶！对比实验台上的凸透镜与凹透镜，把合适的透镜移入光路，让光线折射绕开挡板同时点亮上下两颗水晶吧！',
    hint: '凸透镜会把光线往中间聚拢，正好撞在中央挡板上；把凸透镜移开，换上凹透镜放进平行光束里，观察光线怎样向外发散绕过挡板！',
    winMessage: '太酷啦！凹透镜把平行光折射发散开来，像一把发光的伞一样同时照亮了上下两颗水晶！',
    sources: [
      { id: 'src1', x: 55, y: 190, angleDeg: 0, color: 'white', beamCount: 5, beamSpacing: 14, label: '平行光束' },
    ],
    walls: [
      { id: 'wall1', x: 355, y: 152, w: 30, h: 76, label: '中央挡板' },
    ],
    sensors: [
      { id: 's1', x: 535, y: 82, radius: 26, requiredColor: 'white', kind: 'crystal', label: '上方水晶' },
      { id: 's2', x: 535, y: 298, radius: 26, requiredColor: 'white', kind: 'crystal', label: '下方水晶' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'lens_cvx', type: 'convexLens', x: 220, y: 190, angleDeg: 90, height: 112, focalLength: 130, movable: true, rotatable: false, label: '凸透镜' },
        { id: 'lens_ccv', type: 'concaveLens', x: 220, y: 320, angleDeg: 90, height: 112, focalLength: 105, movable: true, rotatable: false, label: '凹透镜' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'lens_cvx', type: 'convexLens', x: 145, y: 75, angleDeg: 90, height: 112, focalLength: 130, movable: true, rotatable: false, label: '凸透镜' },
        { id: 'lens_ccv', type: 'concaveLens', x: 220, y: 190, angleDeg: 90, height: 112, focalLength: 105, movable: true, rotatable: false, label: '凹透镜' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '凹透镜的折射与发散作用',
      body: '中间薄、边缘厚的透明玻璃叫凹透镜。平行光穿过凹透镜发生折射后会向外发散，反向延长线相交于虚焦点 F\'。近视眼镜就是用凹透镜来帮眼睛把像推回视网膜上的！',
      formula: '凸透镜 = 折射会聚 ｜ 凹透镜 = 折射发散（近视镜原理）',
    },
  },
  {
    id: 7,
    chapter: 2,
    title: '牛顿的奇迹：三棱镜七彩色散',
    question: '白色的太阳光里其实藏着整条彩虹！把玻璃三棱镜放进白光路径中并调整朝向，让白光折射色散成红橙黄绿青蓝紫七彩光，完整落在右侧光谱屏上吧！',
    hint: '把三棱镜拖到白光束上，注意三棱镜的厚底边朝向哪边，彩虹就会向哪边偏折！旋转三棱镜让七彩扇面朝向右下方的光谱屏。',
    winMessage: '彩虹绽放！你重现了三百多年前牛顿著名的三棱镜色散实验，白光原来是七色光的合体！',
    sources: [
      { id: 'src1', x: 55, y: 130, angleDeg: 0, color: 'white', beamCount: 1, label: '太阳白光' },
    ],
    walls: [],
    sensors: [
      { id: 's1', x: 535, y: 268, halfHeight: 70, requiredColor: 'rainbow', kind: 'spectrum', label: '七彩光谱屏' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'prism1', type: 'prism', x: 260, y: 295, angleDeg: 180, radius: 42, movable: true, rotatable: true, label: '玻璃三棱镜' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'prism1', type: 'prism', x: 270, y: 130, angleDeg: 0, radius: 42, movable: true, rotatable: true, label: '玻璃三棱镜' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '光的色散：牛顿七彩光谱',
      body: '看似纯白的太阳光其实由红、橙、黄、绿、青、蓝、紫等多种色光复合而成。穿过玻璃三棱镜时，不同颜色的光折射偏折程度不同（红光偏折最小、紫光偏折最大），因此分散成了绚丽彩虹！',
      formula: '白光 + 三棱镜 → 折射与色散 → 红橙黄绿青蓝紫',
    },
  },
  {
    id: 8,
    chapter: 2,
    title: '反射接力色散：高空彩虹桥',
    question: '下方挡板挡住了白光的去路！先用可移动平面镜配合上方固定镜把白光反射到高空，再用三棱镜把白光折射色散到七彩光谱屏，最后选出正确的科学原理！',
    hint: '先将左下方的平面镜移到白光路线上并旋转，把白光竖直向上反射到左上角固定镜；白光向右水平穿过高空后，再用三棱镜把七彩光色散投到右侧光谱屏！',
    winMessage: '第二篇章大满贯！你既会用平面镜反射引路，又会用三棱镜折射色散造出彩虹！',
    sources: [
      { id: 'src1', x: 55, y: 280, angleDeg: 0, color: 'white', beamCount: 1, label: '太阳白光' },
    ],
    walls: [
      { id: 'wall1', x: 265, y: 195, w: 28, h: 170, label: '遮光墙' },
    ],
    sensors: [
      { id: 's1', x: 555, y: 230, halfHeight: 72, requiredColor: 'rainbow', kind: 'spectrum', label: '七彩光谱屏' },
    ],
    fixedElements: [
      { id: 'm_fix', type: 'mirror', x: 185, y: 105, angleDeg: 135, length: 76, movable: false, rotatable: false, fixed: true, label: '固定平面镜' },
    ],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 185, y: 205, angleDeg: 30, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'prism1', type: 'prism', x: 405, y: 305, angleDeg: 180, radius: 42, movable: true, rotatable: true, label: '玻璃三棱镜' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 185, y: 280, angleDeg: 135, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'prism1', type: 'prism', x: 315, y: 105, angleDeg: 0, radius: 42, movable: true, rotatable: true, label: '玻璃三棱镜' },
      ],
      selectedChoice: 'refraction_dispersion',
    },
    choices: [
      { id: 'refraction_dispersion', label: 'A', text: '光线穿过透镜和三棱镜发生偏折属于“光的折射”；白光在三棱镜中因各色光偏折不同而色散成七彩' },
      { id: 'paint_glass', label: 'B', text: '三棱镜玻璃内部涂了七种彩色颜料，把白光染成了彩虹' },
      { id: 'mirror_only', label: 'C', text: '只要用平面镜就能把白光直接拆成七色彩虹' },
    ],
    goal: {
      requiredChoice: 'refraction_dispersion',
    },
    scienceCard: {
      title: '反射与折射的默契配合',
      body: '光学仪器常常把“反射”和“折射”组合在一起：平面镜负责精准转向（反射），而透明透镜和三棱镜负责会聚、发散或色散分光（折射）。雨后天空的彩虹也是阳光在小水滴里折射色散的结果！',
      formula: '平面镜（反射转向） + 三棱镜（折射色散） = 🌈 高空彩虹',
    },
  },

  // ================= 篇章三：RGB 三原色混光大师（9–12 关）=================
  {
    id: 9,
    chapter: 3,
    title: '色光实验室：合成明亮黄光',
    question: '左侧有红、绿、蓝三束原色激光，但接收屏需要明亮的“黄光”！用两面平面镜挑选并反射两束合适的原色光叠加在屏幕上，探索哪两种色光混合会变成黄光吧！',
    hint: '光的三原色混合和画画调颜料不同哦！试试分别把不同组合的两束原色光反射到右下角屏幕上，观察实时混光预览色块的变化！',
    winMessage: '发现新大陆啦！红光和绿光叠加在一起，竟然合成了明亮灿烂的黄光！',
    sources: [
      { id: 'srcR', x: 55, y: 80, angleDeg: 0, color: 'red', beamCount: 1, label: '红光源' },
      { id: 'srcG', x: 55, y: 165, angleDeg: 0, color: 'green', beamCount: 1, label: '绿光源' },
      { id: 'srcB', x: 55, y: 250, angleDeg: 0, color: 'blue', beamCount: 1, label: '蓝光源' },
    ],
    walls: [],
    sensors: [
      { id: 's1', x: 475, y: 315, radius: 26, requiredColor: 'yellow', minDistinctSources: 2, kind: 'screen', label: '黄光接收屏' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 215, y: 315, angleDeg: 10, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 325, y: 315, angleDeg: 170, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 475, y: 80, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 388, y: 165, angleDeg: 30, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '光的加色混合：红 + 绿 = 黄',
      body: '色光的三原色是红（R）、绿（G）、蓝（B）。彩色电视和手机屏幕里的每个像素都只有红绿蓝三种小灯珠，把红光和绿光同时点亮叠加，人眼就会看到明亮的黄光！',
      formula: '🔴 红光 (R) + 🟢 绿光 (G) = 🟡 黄光',
    },
  },
  {
    id: 10,
    chapter: 3,
    title: '滤色魔法：白光筛出清澈青光',
    question: '台面上只有两束白光和红、绿、蓝三块彩色滤色片！请挑选合适的滤色片放进白光路径，再配合平面镜把过滤出的两束色光叠加在屏幕上，合成目标所需的“青光”吧！',
    hint: '白光里包含红绿蓝三种光，滤色片只会让与自己颜色相同的色光通过！试着分别用不同颜色的滤色片过滤两束白光，再叠加到屏幕上看哪种组合变青色。',
    winMessage: '滤色与混光双重精通！绿光和蓝光叠加就变成了清澈的青光（Cyan）！',
    sources: [
      { id: 'src1', x: 55, y: 110, angleDeg: 0, color: 'white', beamCount: 1, label: '白光源 A' },
      { id: 'src2', x: 55, y: 260, angleDeg: 0, color: 'white', beamCount: 1, label: '白光源 B' },
    ],
    walls: [],
    sensors: [
      { id: 's1', x: 490, y: 260, radius: 26, requiredColor: 'cyan', minDistinctSources: 2, kind: 'screen', label: '青光接收屏' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'fR', type: 'filter', filterColor: 'red', x: 145, y: 335, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '红滤色片' },
        { id: 'fG', type: 'filter', filterColor: 'green', x: 235, y: 335, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '绿滤色片' },
        { id: 'fB', type: 'filter', filterColor: 'blue', x: 325, y: 335, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '蓝滤色片' },
        { id: 'm1', type: 'mirror', x: 380, y: 175, angleDeg: 10, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'fR', type: 'filter', filterColor: 'red', x: 145, y: 335, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '红滤色片' },
        { id: 'fG', type: 'filter', filterColor: 'green', x: 220, y: 110, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '绿滤色片' },
        { id: 'fB', type: 'filter', filterColor: 'blue', x: 220, y: 260, angleDeg: 90, length: 74, movable: true, rotatable: false, label: '蓝滤色片' },
        { id: 'm1', type: 'mirror', x: 490, y: 110, angleDeg: 45, length: 78, movable: true, rotatable: true, label: '平面镜 1' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '滤色片原理与青光合成',
      body: '透明彩色滤色片就像“色光筛子”：只允许与它同色的光透过，其他颜色的光会被吸收阻挡。从两束白光中分别筛出绿光和蓝光后叠加，就会合成清澈的青光！',
      formula: '白光 → 滤色片只透同色光 ｜ 🟢 绿光 + 🔵 蓝光 = 🩵 青光',
    },
  },
  {
    id: 11,
    chapter: 3,
    title: '霓虹品红：滤色绕障双路汇合',
    question: '舞台灯光师需要一束炫酷的“品红光”！请用滤色片处理上方白光，同时用平面镜引导下方蓝光绕过遮光挡板，让两路光束在右侧屏幕上汇合出品红光吧！',
    hint: '品红光需要哪两种原色光叠加？先挑出正确颜色的滤色片过滤上方白光并用镜子折向屏幕，再用另外两面镜子把下方蓝光向上绕过挡板向右射向屏幕！',
    winMessage: '霓虹品红点亮全场！你把平面镜反射、障碍绕行、滤色筛选和色光叠加全都玩转啦！',
    sources: [
      { id: 'srcW', x: 55, y: 95, angleDeg: 0, color: 'white', beamCount: 1, label: '白光源' },
      { id: 'srcB', x: 55, y: 295, angleDeg: 0, color: 'blue', beamCount: 1, label: '蓝光源' },
    ],
    walls: [
      { id: 'wall1', x: 265, y: 245, w: 28, h: 115, label: '舞台挡板' },
    ],
    sensors: [
      { id: 's1', x: 515, y: 195, radius: 26, requiredColor: 'magenta', minDistinctSources: 2, kind: 'screen', label: '品红接收屏' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'fR', type: 'filter', filterColor: 'red', x: 115, y: 165, angleDeg: 90, length: 72, movable: true, rotatable: false, label: '红滤色片' },
        { id: 'fG', type: 'filter', filterColor: 'green', x: 360, y: 335, angleDeg: 90, length: 72, movable: true, rotatable: false, label: '绿滤色片' },
        { id: 'm1', type: 'mirror', x: 405, y: 95, angleDeg: 10, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 175, y: 295, angleDeg: 10, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 340, y: 195, angleDeg: 15, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'fR', type: 'filter', filterColor: 'red', x: 220, y: 95, angleDeg: 90, length: 72, movable: true, rotatable: false, label: '红滤色片' },
        { id: 'fG', type: 'filter', filterColor: 'green', x: 360, y: 335, angleDeg: 90, length: 72, movable: true, rotatable: false, label: '绿滤色片' },
        { id: 'm1', type: 'mirror', x: 515, y: 95, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 175, y: 295, angleDeg: 135, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 175, y: 195, angleDeg: 135, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: '',
    },
    goal: {},
    scienceCard: {
      title: '品红光合成与单色光滤色测试',
      body: '红光和蓝光叠加会合成鲜艳的品红光（Magenta）。如果把绿色滤色片放在纯蓝光面前，蓝光会被完全吸收挡住——因为纯蓝光里不含绿色成分！',
      formula: '🔴 红光 (R) + 🔵 蓝光 (B) = 🩷 品红光',
    },
  },
  {
    id: 12,
    chapter: 3,
    title: '光之交响：三原色合成纯白光',
    question: '终极光学大挑战！三束红、绿、蓝原色激光从不同方向射入实验台。请巧用三面平面镜让它们在中央接收屏精准汇聚，合成耀眼的“纯白光”，并选出三原色混光终极结论！',
    hint: '分别调整三面平面镜的位置和角度，把左上红光向下反射、右上绿光斜向左下反射、左下蓝光向上反射，三束光一起照进中央屏幕！',
    winMessage: '恭喜通关全部 12 关！你已经成为精通反射、折射、色散与三原色混光的光学大师！',
    sources: [
      { id: 'srcR', x: 55, y: 75, angleDeg: 0, color: 'red', beamCount: 1, label: '红光源' },
      { id: 'srcG', x: 585, y: 130, angleDeg: 180, color: 'green', beamCount: 1, label: '绿光源' },
      { id: 'srcB', x: 55, y: 310, angleDeg: 0, color: 'blue', beamCount: 1, label: '蓝光源' },
    ],
    walls: [],
    sensors: [
      { id: 's1', x: 320, y: 195, radius: 28, requiredColor: 'white', minRays: 3, minDistinctSources: 3, kind: 'screen', label: '白光合成屏' },
    ],
    fixedElements: [],
    initialState: {
      elements: [
        { id: 'm1', type: 'mirror', x: 205, y: 75, angleDeg: 15, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 480, y: 130, angleDeg: 110, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 210, y: 310, angleDeg: 165, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: '',
    },
    sampleSolution: {
      elements: [
        { id: 'm1', type: 'mirror', x: 320, y: 75, angleDeg: 45, length: 76, movable: true, rotatable: true, label: '平面镜 1' },
        { id: 'm2', type: 'mirror', x: 432, y: 130, angleDeg: 165, length: 76, movable: true, rotatable: true, label: '平面镜 2' },
        { id: 'm3', type: 'mirror', x: 320, y: 310, angleDeg: 135, length: 76, movable: true, rotatable: true, label: '平面镜 3' },
      ],
      selectedChoice: 'rgb_white',
    },
    choices: [
      { id: 'black_cancel', label: 'A', text: '红、绿、蓝三束色光叠加在一起会相互抵消，让屏幕变得漆黑' },
      { id: 'rgb_white', label: 'B', text: '红光、绿光、蓝光是色光三原色，按加色规律叠加会合成明亮的白光' },
      { id: 'only_red', label: 'C', text: '红光能量最强，所以屏幕上只会显示红光，绿光和蓝光会消失' },
    ],
    goal: {
      requiredChoice: 'rgb_white',
    },
    scienceCard: {
      title: '终极规律：色光三原色加色混合',
      body: '与颜料越混越暗不同，色光是“加色混合”——叠加的色光越多越明亮！红 + 绿 = 黄，绿 + 蓝 = 青，红 + 蓝 = 品红，而红 + 绿 + 蓝三束原色光叠在一起，就重新合出了耀眼的纯白光！',
      formula: '🔴 红 (R) + 🟢 绿 (G) + 🔵 蓝 (B) = ⚪ 纯白光',
    },
  },
];
