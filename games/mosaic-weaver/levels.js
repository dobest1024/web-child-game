// 对称织锦与像素画坊 (mosaic-weaver) - 3 大篇章 × 4 关 = 12 个渐进几何艺术关卡蓝图
import {
  PALETTES,
  createEmptyGrid,
  buildGridFromStrokes,
  applySymmetryStroke,
  buildCoordinateClues,
} from './engine.js';

export const CHAPTERS = [
  {
    id: 1,
    title: '第1章 · 奇妙的左右镜像',
    shortTitle: '左右镜像',
    icon: '🪞',
    color: '#2563EB',
    voiceKey: 'ch1',
    desc: '观察竖直金色对称轴，体验双翼联动与等距镜像补全！',
  },
  {
    id: 2,
    title: '第2章 · 上下倒影与四向花砖',
    shortTitle: '倒影花砖',
    icon: '🌊',
    color: '#0D9488',
    voiceKey: 'ch2',
    desc: '探索湖面水平倒影与景德镇青花四角对称地砖！',
  },
  {
    id: 3,
    title: '第3章 · 八向万花筒与密码画',
    shortTitle: '万花筒密码',
    icon: '🔮',
    color: '#7C3AED',
    voiceKey: 'ch3',
    desc: '解锁八向旋转万花筒敦煌藻井，破译行列坐标密码画！',
  },
];

function extractHalfPreset(targetGrid, halfType) {
  const size = targetGrid.length;
  const half = size / 2;
  const presetGrid = createEmptyGrid(size);
  const lockedKeys = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inHalf =
        (halfType === 'left' && c < half) || (halfType === 'top' && r < half);
      if (inHalf && targetGrid[r][c]) {
        presetGrid[r][c] = { ...targetGrid[r][c] };
        lockedKeys.push(`${r},${c}`);
      }
    }
  }
  return { presetGrid, lockedKeys };
}

function buildPresetFromStrokes(size, strokes, mode = 'none') {
  const presetGrid = buildGridFromStrokes(size, strokes, mode);
  const lockedKeys = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (presetGrid[r][c]) lockedKeys.push(`${r},${c}`);
    }
  }
  return { presetGrid, lockedKeys };
}

function createSymmetricLevel(cfg) {
  const palette = PALETTES[cfg.paletteId];
  const bgTint = palette.defaultBgTint;
  const strokes = cfg.solutionStrokes.map((s) => ({
    ...s,
    bgColor: s.bgColor || bgTint,
  }));
  const targetGrid = buildGridFromStrokes(
    cfg.size,
    strokes,
    cfg.symmetryAxis,
  );

  let presetGrid = createEmptyGrid(cfg.size);
  let lockedKeys = [];

  if (cfg.presetHalf) {
    ({ presetGrid, lockedKeys } = extractHalfPreset(
      targetGrid,
      cfg.presetHalf,
    ));
  } else if (cfg.presetStrokes) {
    ({ presetGrid, lockedKeys } = buildPresetFromStrokes(
      cfg.size,
      cfg.presetStrokes.map((s) => ({ ...s, bgColor: s.bgColor || bgTint })),
      cfg.symmetryAxis,
    ));
  }

  return {
    ...cfg,
    defaultBgTint: bgTint,
    solutionStrokes: strokes,
    targetGrid,
    presetGrid,
    lockedKeys,
    cipherRows: cfg.isCipher ? buildCoordinateClues(targetGrid, palette) : null,
  };
}

// 第 12 关：萌宠小恐龙行列坐标笔刷定义
function buildDinoStrokes() {
  // 森林萌宠色盘：#EA580C(橘红背棘), #FACC15(柠檬肚皮), #16A34A(翠绿身体), #78350F(可可眼睛)
  const orange = '#EA580C';
  const yellow = '#FACC15';
  const green = '#16A34A';
  const brown = '#78350F';

  const rowSpecs = [
    // r=0 (第1行): D1 橘棘, E1-H1 翠绿头顶
    [
      [3, orange],
      [4, green],
      [5, green],
      [6, green],
      [7, green],
    ],
    // r=1 (第2行): D2 橘棘, E2 翠绿, F2 可可眼睛, G2-I2 翠绿鼻子
    [
      [3, orange],
      [4, green],
      [5, brown],
      [6, green],
      [7, green],
      [8, green],
    ],
    // r=2 (第3行): E3-I3 翠绿下巴
    [
      [4, green],
      [5, green],
      [6, green],
      [7, green],
      [8, green],
    ],
    // r=3 (第4行): D4 橘棘, E4-G4 翠绿脖子
    [
      [3, orange],
      [4, green],
      [5, green],
      [6, green],
    ],
    // r=4 (第5行): B5 翠绿尾尖, D5-E5 翠绿后背, F5-G5 柠檬肚皮, H5 翠绿小爪
    [
      [1, green],
      [3, green],
      [4, green],
      [5, yellow],
      [6, yellow],
      [7, green],
    ],
    // r=5 (第6行): B6-E6 翠绿身体, F6-G6 柠檬肚皮
    [
      [1, green],
      [2, green],
      [3, green],
      [4, green],
      [5, yellow],
      [6, yellow],
    ],
    // r=6 (第7行): C7-E7 翠绿身体, F7-G7 柠檬肚皮
    [
      [2, green],
      [3, green],
      [4, green],
      [5, yellow],
      [6, yellow],
    ],
    // r=7 (第8行): D8 左腿, G8 右腿
    [
      [3, green],
      [6, green],
    ],
    // r=8 (第9行): D9-E9 左脚丫, G9-H9 右脚丫
    [
      [3, green],
      [4, green],
      [6, green],
      [7, green],
    ],
  ];

  const strokes = [];
  rowSpecs.forEach((cols, r) => {
    cols.forEach(([c, color]) => {
      strokes.push({ r, c, color, shape: 'pixel', rot: 0, mode: 'none' });
    });
  });
  return strokes;
}

export const LEVELS = [
  // ==================== 第 1 章：奇妙的左右镜像 ====================
  createSymmetricLevel({
    id: 1,
    chapter: 1,
    title: '彩蝶双翼',
    mascot: '🦋',
    size: 8,
    paletteId: 'neon',
    symmetryAxis: 'mirror_v',
    brushMode: 'mirror_v',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '用「左右镜面魔法笔」沿虚线描出左边翅膀，右边翅膀就会同步绽放啦！',
    hint: '身体已经固定在中轴两侧啦！选草莓粉、苏打蓝和跳跳糖黄菱形，只画左半边就能一次完成双翼！',
    presetStrokes: [
      { r: 1, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 2, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 3, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 4, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 5, c: 3, color: '#8B5CF6', shape: 'pixel' },
    ],
    solutionStrokes: [
      { r: 0, c: 2, color: '#8B5CF6', shape: 'diamond' },
      { r: 1, c: 0, color: '#EC4899', shape: 'pixel' },
      { r: 1, c: 1, color: '#EC4899', shape: 'pixel' },
      { r: 1, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 2, c: 0, color: '#EC4899', shape: 'pixel' },
      { r: 2, c: 1, color: '#FDE047', shape: 'diamond' },
      { r: 2, c: 2, color: '#EC4899', shape: 'pixel' },
      { r: 2, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 3, c: 1, color: '#EC4899', shape: 'pixel' },
      { r: 3, c: 2, color: '#EC4899', shape: 'pixel' },
      { r: 3, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 4, c: 1, color: '#06B6D4', shape: 'pixel' },
      { r: 4, c: 2, color: '#10B981', shape: 'pixel' },
      { r: 4, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 5, c: 1, color: '#06B6D4', shape: 'pixel' },
      { r: 5, c: 2, color: '#06B6D4', shape: 'pixel' },
      { r: 5, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 6, c: 2, color: '#06B6D4', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 2,
    chapter: 1,
    title: '开心小狐狸脸谱',
    mascot: '🦊',
    size: 8,
    paletteId: 'forest',
    symmetryAxis: 'mirror_v',
    brushMode: 'none',
    presetHalf: 'left',
    allowedShapes: ['pixel'],
    showBlueprintDefault: false,
    prompt: '小狐狸左半张脸画好啦！数清每格离金色中轴有几格，亲手补全右半张脸吧！',
    hint: '轴对称秘诀：左边离金色对称轴第几格是什么颜色，右边离对称轴第几格也是同一种颜色！',
    solutionStrokes: [
      { r: 1, c: 1, color: '#EA580C', shape: 'pixel' },
      { r: 2, c: 1, color: '#EA580C', shape: 'pixel' },
      { r: 2, c: 2, color: '#FB7185', shape: 'pixel' },
      { r: 3, c: 1, color: '#EA580C', shape: 'pixel' },
      { r: 3, c: 2, color: '#EA580C', shape: 'pixel' },
      { r: 3, c: 3, color: '#EA580C', shape: 'pixel' },
      { r: 4, c: 0, color: '#EA580C', shape: 'pixel' },
      { r: 4, c: 1, color: '#78350F', shape: 'pixel' },
      { r: 4, c: 2, color: '#EA580C', shape: 'pixel' },
      { r: 4, c: 3, color: '#FACC15', shape: 'pixel' },
      { r: 5, c: 1, color: '#FB7185', shape: 'pixel' },
      { r: 5, c: 2, color: '#FACC15', shape: 'pixel' },
      { r: 5, c: 3, color: '#FACC15', shape: 'pixel' },
      { r: 6, c: 2, color: '#FACC15', shape: 'pixel' },
      { r: 6, c: 3, color: '#78350F', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 3,
    chapter: 1,
    title: '红灯笼剪影',
    mascot: '🏮',
    size: 8,
    paletteId: 'dunhuang',
    symmetryAxis: 'mirror_v',
    brushMode: 'mirror_v',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '喜庆红灯笼登场！注意灯笼肚和流苏上镶嵌着「💎 菱形花砖」，用镜面笔点亮它吧！',
    hint: '看到底图是菱形的格子（如 C4、C5、C8），记得先切换到「💎 菱形花砖」再涂泥金流光色哦！',
    presetStrokes: [{ r: 0, c: 3, color: '#F59E0B', shape: 'pixel' }],
    solutionStrokes: [
      { r: 0, c: 3, color: '#F59E0B', shape: 'pixel' },
      { r: 1, c: 2, color: '#F59E0B', shape: 'pixel' },
      { r: 1, c: 3, color: '#F59E0B', shape: 'pixel' },
      { r: 2, c: 1, color: '#B91C1C', shape: 'pixel' },
      { r: 2, c: 2, color: '#B91C1C', shape: 'pixel' },
      { r: 2, c: 3, color: '#EA580C', shape: 'pixel' },
      { r: 3, c: 0, color: '#B91C1C', shape: 'pixel' },
      { r: 3, c: 1, color: '#B91C1C', shape: 'pixel' },
      { r: 3, c: 2, color: '#F59E0B', shape: 'diamond' },
      { r: 3, c: 3, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 0, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 1, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 2, color: '#F59E0B', shape: 'diamond' },
      { r: 4, c: 3, color: '#B91C1C', shape: 'pixel' },
      { r: 5, c: 1, color: '#B91C1C', shape: 'pixel' },
      { r: 5, c: 2, color: '#B91C1C', shape: 'pixel' },
      { r: 5, c: 3, color: '#EA580C', shape: 'pixel' },
      { r: 6, c: 2, color: '#F59E0B', shape: 'pixel' },
      { r: 6, c: 3, color: '#F59E0B', shape: 'pixel' },
      { r: 7, c: 2, color: '#F59E0B', shape: 'diamond' },
      { r: 7, c: 3, color: '#B91C1C', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 4,
    chapter: 1,
    title: '小松树森林',
    mascot: '🌲',
    size: 10,
    paletteId: 'forest',
    symmetryAxis: 'mirror_v',
    brushMode: 'none',
    presetHalf: 'left',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: false,
    prompt: '升级到 10×10 森林画布！左半棵小松树已经长好，按等距规律画出右半棵对称松树吧！',
    hint: '树顶 E2 是黄色「💎 菱形星星」，镜像到 F2 也是黄色菱形！第 7 行最外侧 A7 是浅绿嫩芽，对应 J7 哦！',
    solutionStrokes: [
      { r: 1, c: 4, color: '#FACC15', shape: 'diamond' },
      { r: 2, c: 3, color: '#4ADE80', shape: 'pixel' },
      { r: 2, c: 4, color: '#4ADE80', shape: 'pixel' },
      { r: 3, c: 2, color: '#16A34A', shape: 'pixel' },
      { r: 3, c: 3, color: '#16A34A', shape: 'pixel' },
      { r: 3, c: 4, color: '#4ADE80', shape: 'pixel' },
      { r: 4, c: 3, color: '#16A34A', shape: 'pixel' },
      { r: 4, c: 4, color: '#16A34A', shape: 'pixel' },
      { r: 5, c: 1, color: '#16A34A', shape: 'pixel' },
      { r: 5, c: 2, color: '#16A34A', shape: 'pixel' },
      { r: 5, c: 3, color: '#16A34A', shape: 'pixel' },
      { r: 5, c: 4, color: '#16A34A', shape: 'pixel' },
      { r: 6, c: 0, color: '#4ADE80', shape: 'pixel' },
      { r: 6, c: 1, color: '#16A34A', shape: 'pixel' },
      { r: 6, c: 2, color: '#16A34A', shape: 'pixel' },
      { r: 6, c: 3, color: '#16A34A', shape: 'pixel' },
      { r: 6, c: 4, color: '#16A34A', shape: 'pixel' },
      { r: 7, c: 4, color: '#78350F', shape: 'pixel' },
      { r: 8, c: 3, color: '#4ADE80', shape: 'pixel' },
      { r: 8, c: 4, color: '#78350F', shape: 'pixel' },
    ],
  }),

  // ==================== 第 2 章：上下倒影与四向花砖 ====================
  createSymmetricLevel({
    id: 5,
    chapter: 2,
    title: '湖面小帆船倒影',
    mascot: '⛵',
    size: 8,
    paletteId: 'porcelain',
    symmetryAxis: 'mirror_h',
    brushMode: 'none',
    presetHalf: 'top',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: false,
    prompt: '清澈湖面上驶过一艘小帆船！观察水平波光对称轴，在下半部画出上下颠倒的湖水倒影吧！',
    hint: '紧贴水面的第 4 行深蓝船身，倒影就在紧贴水面下方的第 5 行；最顶第 1 行 B1 的金色菱形太阳，倒影在最底第 8 行 B8！',
    solutionStrokes: [
      { r: 0, c: 1, color: '#F59E0B', shape: 'diamond' },
      { r: 0, c: 4, color: '#2563EB', shape: 'pixel' },
      { r: 1, c: 3, color: '#DBEAFE', shape: 'pixel' },
      { r: 1, c: 4, color: '#DBEAFE', shape: 'pixel' },
      { r: 1, c: 5, color: '#60A5FA', shape: 'pixel' },
      { r: 2, c: 2, color: '#DBEAFE', shape: 'pixel' },
      { r: 2, c: 3, color: '#DBEAFE', shape: 'pixel' },
      { r: 2, c: 4, color: '#DBEAFE', shape: 'pixel' },
      { r: 2, c: 5, color: '#60A5FA', shape: 'pixel' },
      { r: 3, c: 1, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 2, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 3, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 4, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 5, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 6, color: '#1E3A8A', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 6,
    chapter: 2,
    title: '青花瓷四角纹样',
    mascot: '🏺',
    size: 8,
    paletteId: 'porcelain',
    symmetryAxis: 'quad',
    brushMode: 'quad',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '开启「❄️ 四向十字对称笔」！只需在左上角画 1 个象限，四角青花瓷盘纹样就会同时盛开！',
    hint: '中心 4 格描金已经点好！照着左上角虚线底图依次涂出苏麻离青、回青亮蓝和松石绿菱形花蕊吧！',
    presetStrokes: [{ r: 3, c: 3, color: '#F59E0B', shape: 'pixel' }],
    solutionStrokes: [
      { r: 0, c: 0, color: '#1E3A8A', shape: 'pixel' },
      { r: 0, c: 1, color: '#2563EB', shape: 'pixel' },
      { r: 1, c: 0, color: '#2563EB', shape: 'pixel' },
      { r: 1, c: 2, color: '#60A5FA', shape: 'pixel' },
      { r: 2, c: 1, color: '#60A5FA', shape: 'pixel' },
      { r: 2, c: 2, color: '#0F766E', shape: 'diamond' },
      { r: 2, c: 3, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 2, color: '#1E3A8A', shape: 'pixel' },
      { r: 3, c: 3, color: '#F59E0B', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 7,
    chapter: 2,
    title: '十字星徽章',
    mascot: '🌟',
    size: 10,
    paletteId: 'dunhuang',
    symmetryAxis: 'quad',
    brushMode: 'quad',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '用四向十字魔法笔锻造「十字星徽章」，把朱砂红星芒和石绿菱形宝石镶嵌到位吧！',
    hint: '只盯住左上角 5×5 区域操作就够啦！注意 A1、B2、D4 三处是「💎 菱形花砖」哦！',
    presetStrokes: [{ r: 4, c: 4, color: '#FDE68A', shape: 'pixel' }],
    solutionStrokes: [
      { r: 0, c: 0, color: '#F59E0B', shape: 'diamond' },
      { r: 1, c: 1, color: '#1D4ED8', shape: 'diamond' },
      { r: 1, c: 4, color: '#F59E0B', shape: 'pixel' },
      { r: 2, c: 4, color: '#B91C1C', shape: 'pixel' },
      { r: 3, c: 4, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 1, color: '#F59E0B', shape: 'pixel' },
      { r: 4, c: 2, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 3, color: '#B91C1C', shape: 'pixel' },
      { r: 3, c: 3, color: '#047857', shape: 'diamond' },
      { r: 4, c: 4, color: '#FDE68A', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 8,
    chapter: 2,
    title: '几何三角拼花地砖',
    mascot: '💠',
    size: 8,
    paletteId: 'porcelain',
    symmetryAxis: 'quad',
    brushMode: 'quad',
    allowedShapes: ['pixel', 'diamond', 'tri'],
    showBlueprintDefault: true,
    prompt: '新拼块「◢ 双色斜切三角」解锁！按旋转键调整斜面朝向，看四向对称如何拼出大菱形地砖！',
    hint: '在左上角 D4 放朝向右下角的「◢」，四向镜像会自动翻成 ◢◣◥◤ 拼成正中心大菱形；B2 放朝向左上角的「◤」哦！',
    solutionStrokes: [
      { r: 3, c: 3, color: '#1E3A8A', shape: 'tri', rot: 0 },
      { r: 2, c: 3, color: '#2563EB', shape: 'tri', rot: 0 },
      { r: 3, c: 2, color: '#2563EB', shape: 'tri', rot: 0 },
      { r: 1, c: 1, color: '#60A5FA', shape: 'tri', rot: 2 },
      { r: 2, c: 2, color: '#0F766E', shape: 'pixel' },
      { r: 1, c: 3, color: '#F59E0B', shape: 'diamond' },
      { r: 3, c: 1, color: '#F59E0B', shape: 'diamond' },
    ],
  }),

  // ==================== 第 3 章：八向万花筒与像素还原 ====================
  createSymmetricLevel({
    id: 9,
    chapter: 3,
    title: '晶莹八瓣雪花',
    mascot: '❄️',
    size: 10,
    paletteId: 'porcelain',
    symmetryAxis: 'kaleidoscope',
    brushMode: 'kaleidoscope',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '欢迎进入「🔮 八向万花筒」！落下一笔就会同时向 8 个方向旋转镜像，织出八瓣冰晶雪花！',
    hint: '观察金色米字八等分线，只需在最上方一块小扇形（如 E5、E4、E3、E2、D3、D4、B2）点 7 下就能完成整朵雪花！',
    presetStrokes: [{ r: 4, c: 4, color: '#DBEAFE', shape: 'pixel' }],
    solutionStrokes: [
      { r: 4, c: 4, color: '#DBEAFE', shape: 'pixel' },
      { r: 3, c: 4, color: '#2563EB', shape: 'pixel' },
      { r: 2, c: 4, color: '#60A5FA', shape: 'pixel' },
      { r: 1, c: 4, color: '#DBEAFE', shape: 'diamond' },
      { r: 2, c: 3, color: '#0F766E', shape: 'diamond' },
      { r: 3, c: 3, color: '#1E3A8A', shape: 'pixel' },
      { r: 1, c: 1, color: '#F59E0B', shape: 'diamond' },
    ],
  }),

  createSymmetricLevel({
    id: 10,
    chapter: 3,
    title: '敦煌藻井花纹',
    mascot: '🪷',
    size: 12,
    paletteId: 'dunhuang',
    symmetryAxis: 'kaleidoscope',
    brushMode: 'kaleidoscope',
    allowedShapes: ['pixel', 'diamond'],
    showBlueprintDefault: true,
    prompt: '挑战 12×12 皇家大织机！用八向万花筒复原莫高窟「敦煌藻井」宝相花锦缎！',
    hint: '藻井花心 F6 泥金菱形已点亮！沿着上方一瓣扇形由内向外点缀朱砂红、赭石橙、石绿菱形与青金石蓝即可！',
    presetStrokes: [{ r: 5, c: 5, color: '#F59E0B', shape: 'diamond' }],
    solutionStrokes: [
      { r: 5, c: 5, color: '#F59E0B', shape: 'diamond' },
      { r: 4, c: 5, color: '#B91C1C', shape: 'pixel' },
      { r: 4, c: 4, color: '#FDE68A', shape: 'pixel' },
      { r: 3, c: 5, color: '#EA580C', shape: 'pixel' },
      { r: 3, c: 4, color: '#047857', shape: 'diamond' },
      { r: 2, c: 5, color: '#1D4ED8', shape: 'pixel' },
      { r: 2, c: 3, color: '#F59E0B', shape: 'pixel' },
      { r: 1, c: 4, color: '#B91C1C', shape: 'diamond' },
      { r: 1, c: 1, color: '#047857', shape: 'pixel' },
    ],
  }),

  createSymmetricLevel({
    id: 11,
    chapter: 3,
    title: '中心旋转风车',
    mascot: '🎡',
    size: 10,
    paletteId: 'neon',
    symmetryAxis: 'kaleidoscope',
    brushMode: 'kaleidoscope',
    allowedShapes: ['pixel', 'diamond', 'tri'],
    showBlueprintDefault: true,
    prompt: '把「◢ 双色斜切三角」放进八向万花筒，看彩色叶片如何随对称轴旋转成炫酷大风车！',
    hint: 'E5 涂跳跳糖黄「◢」，E4 涂草莓粉「◢」，E3 切换成「◣」涂苏打冰蓝，再补上紫芋圆角块和菱形星点！',
    presetStrokes: [{ r: 4, c: 4, color: '#FDE047', shape: 'tri', rot: 0 }],
    solutionStrokes: [
      { r: 4, c: 4, color: '#FDE047', shape: 'tri', rot: 0 },
      { r: 3, c: 4, color: '#EC4899', shape: 'tri', rot: 0 },
      { r: 2, c: 4, color: '#06B6D4', shape: 'tri', rot: 1 },
      { r: 3, c: 3, color: '#8B5CF6', shape: 'pixel' },
      { r: 1, c: 3, color: '#10B981', shape: 'diamond' },
      { r: 2, c: 2, color: '#F97316', shape: 'diamond' },
    ],
  }),

  createSymmetricLevel({
    id: 12,
    chapter: 3,
    title: '神秘坐标密码画',
    mascot: '🦖',
    size: 10,
    paletteId: 'forest',
    symmetryAxis: 'none',
    brushMode: 'none',
    isCipher: true,
    revealTitle: '开心小恐龙 🦖',
    allowedShapes: ['pixel'],
    showBlueprintDefault: false,
    prompt: '终极解密挑战！对照格内色号与右侧「行列坐标密码卡」（A-J 列 × 1-10 行），涂出隐藏的神秘萌宠！',
    hint: '数字 ① 是狐狸橘红背棘，② 是暖阳柠檬肚皮，③ 是松针翠绿身体，⑤ 是树桩可可眼睛！按住鼠标或手指拖动可以整排飞快上色哦！',
    presetStrokes: [
      { r: 1, c: 5, color: '#78350F', shape: 'pixel', mode: 'none' },
      { r: 4, c: 1, color: '#16A34A', shape: 'pixel', mode: 'none' },
    ],
    solutionStrokes: buildDinoStrokes(),
  }),
];
