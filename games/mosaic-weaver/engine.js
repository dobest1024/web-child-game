// 对称织锦与像素画坊 (mosaic-weaver) - 几何对称群变换、拼块模型与蓝图校验核心引擎

export const GRID_SIZES = [8, 10, 12];

export const SYMMETRY_MODES = {
  mirror_v: {
    id: 'mirror_v',
    name: '左右镜面对称',
    shortName: '左右镜面',
    icon: '🪞',
    desc: '沿金色竖直中轴左右镜像翻转，对称格离中轴距离相等',
  },
  mirror_h: {
    id: 'mirror_h',
    name: '上下倒影对称',
    shortName: '上下倒影',
    icon: '🌊',
    desc: '沿水平水面中轴上下倒影反射，上下格距水面格数相同',
  },
  quad: {
    id: 'quad',
    name: '四向十字对称',
    shortName: '四向十字',
    icon: '❄️',
    desc: '同时沿横竖两条中轴四象限镜像，一笔绽放四角花砖',
  },
  kaleidoscope: {
    id: 'kaleidoscope',
    name: '八向万花筒旋转对称',
    shortName: '八向万花筒',
    icon: '🔮',
    desc: '八向二面体群 D4 旋转与镜像联动，落笔化作曼陀罗织锦',
  },
  none: {
    id: 'none',
    name: '单格坐标精绘',
    shortName: '单格精绘',
    icon: '🖌️',
    desc: '逐格精准填涂，适合镜像补全测距与坐标密码画还原',
  },
};

export const TILE_SHAPES = {
  pixel: {
    id: 'pixel',
    name: '圆角像素块',
    shortName: '圆角像素',
    icon: '🟩',
    rotatable: false,
  },
  diamond: {
    id: 'diamond',
    name: '菱形花砖',
    shortName: '菱形花砖',
    icon: '💎',
    rotatable: false,
  },
  tri: {
    id: 'tri',
    name: '双色斜切三角拼块',
    shortName: '双色三角',
    icon: '◢',
    rotatable: true,
    rotGlyphs: ['◢', '◣', '◤', '◥'],
  },
};

export const PALETTES = {
  porcelain: {
    id: 'porcelain',
    name: '青花瓷蓝白',
    icon: '🏺',
    defaultBgTint: '#EFF6FF',
    colors: [
      { hex: '#1E3A8A', name: '苏麻离青' },
      { hex: '#2563EB', name: '回青亮蓝' },
      { hex: '#60A5FA', name: '天青水蓝' },
      { hex: '#DBEAFE', name: '影青瓷白' },
      { hex: '#0F766E', name: '松石釉绿' },
      { hex: '#F59E0B', name: '描金暖黄' },
    ],
  },
  dunhuang: {
    id: 'dunhuang',
    name: '敦煌暖金',
    icon: '🐪',
    defaultBgTint: '#FFFBEB',
    colors: [
      { hex: '#B91C1C', name: '朱砂丹红' },
      { hex: '#EA580C', name: '赭石暖橙' },
      { hex: '#F59E0B', name: '泥金流光' },
      { hex: '#047857', name: '石绿藻井' },
      { hex: '#1D4ED8', name: '青金石蓝' },
      { hex: '#FDE68A', name: '胡粉米金' },
    ],
  },
  forest: {
    id: 'forest',
    name: '森林萌宠',
    icon: '🦊',
    defaultBgTint: '#F0FDF4',
    colors: [
      { hex: '#EA580C', name: '狐狸橘红' },
      { hex: '#FACC15', name: '暖阳柠檬' },
      { hex: '#16A34A', name: '松针翠绿' },
      { hex: '#4ADE80', name: '嫩芽浅绿' },
      { hex: '#78350F', name: '树桩可可' },
      { hex: '#FB7185', name: '蜜桃粉腮' },
    ],
  },
  neon: {
    id: 'neon',
    name: '霓虹糖果',
    icon: '🍬',
    defaultBgTint: '#FDF4FF',
    colors: [
      { hex: '#EC4899', name: '草莓波波' },
      { hex: '#8B5CF6', name: '紫芋星云' },
      { hex: '#06B6D4', name: '苏打冰蓝' },
      { hex: '#10B981', name: '薄荷青柠' },
      { hex: '#F97316', name: '阳光甜橙' },
      { hex: '#FDE047', name: '跳跳糖黄' },
    ],
  },
};

export function normalizeHex(hex) {
  if (typeof hex !== 'string' || !hex.trim()) return '#2563EB';
  return hex.trim().toUpperCase();
}

export function normalizeRot(rot) {
  const n = Number.isFinite(rot) ? Math.trunc(rot) : 0;
  return ((n % 4) + 4) % 4;
}

/**
 * 双色斜切三角拼块 4 个朝向定义：
 * 0: ◢ (主色填右下角)
 * 1: ◣ (主色填左下角)
 * 2: ◤ (主色填左上角)
 * 3: ◥ (主色填右上角)
 */
export function rotateTriCW(rot, steps = 1) {
  return normalizeRot(normalizeRot(rot) + steps);
}

export function flipTriH(rot) {
  // 左右翻转：◢(0)<->◣(1), ◤(2)<->◥(3)
  return [1, 0, 3, 2][normalizeRot(rot)];
}

export function flipTriV(rot) {
  // 上下翻转：◢(0)<->◥(3), ◣(1)<->◤(2)
  return [3, 2, 1, 0][normalizeRot(rot)];
}

export function flipTriDiagMain(rot) {
  // 主对角线 \ (r,c)->(c,r)：◢(0)与◤(2)不变，◣(1)<->◥(3)
  return [0, 3, 2, 1][normalizeRot(rot)];
}

export function flipTriDiagAnti(rot) {
  // 副对角线 / (r,c)->(N-1-c,N-1-r)：◣(1)与◥(3)不变，◢(0)<->◤(2)
  return [2, 1, 0, 3][normalizeRot(rot)];
}

export function normalizeCell(cell) {
  if (!cell || typeof cell !== 'object') return null;
  const shape = TILE_SHAPES[cell.shape] ? cell.shape : 'pixel';
  const color = normalizeHex(cell.color);
  if (shape === 'tri') {
    const bgColor = cell.bgColor ? normalizeHex(cell.bgColor) : '#EFF6FF';
    return {
      color,
      bgColor,
      shape: 'tri',
      rot: normalizeRot(cell.rot),
    };
  }
  return {
    color,
    bgColor: null,
    shape,
    rot: 0,
  };
}

export function cloneCell(cell) {
  return cell ? { ...cell } : null;
}

export function createEmptyGrid(size = 8) {
  return Array.from({ length: size }, () => Array(size).fill(null));
}

export function cloneGrid(grid) {
  return grid.map((row) => row.map((cell) => cloneCell(cell)));
}

export function cellsEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const na = normalizeCell(a);
  const nb = normalizeCell(b);
  if (na.color !== nb.color || na.shape !== nb.shape) return false;
  if (na.shape === 'tri') {
    return na.rot === nb.rot && na.bgColor === nb.bgColor;
  }
  return true;
}

/**
 * 计算 (r, c) 在指定对称模式下的所有联动坐标及对应拼块朝向 rot
 */
export function getSymmetricTargets(r, c, size, mode = 'mirror_v', rot = 0) {
  if (
    !Number.isInteger(r) ||
    !Number.isInteger(c) ||
    !Number.isInteger(size) ||
    r < 0 ||
    r >= size ||
    c < 0 ||
    c >= size
  ) {
    return [];
  }

  const r0 = normalizeRot(rot);
  const mc = size - 1 - c;
  const mr = size - 1 - r;
  let raw = [];

  switch (mode) {
    case 'mirror_v':
      raw = [
        { r, c, rot: r0 },
        { r, c: mc, rot: flipTriH(r0) },
      ];
      break;
    case 'mirror_h':
      raw = [
        { r, c, rot: r0 },
        { r: mr, c, rot: flipTriV(r0) },
      ];
      break;
    case 'quad':
      raw = [
        { r, c, rot: r0 },
        { r, c: mc, rot: flipTriH(r0) },
        { r: mr, c, rot: flipTriV(r0) },
        { r: mr, c: mc, rot: rotateTriCW(r0, 2) },
      ];
      break;
    case 'kaleidoscope':
      // 二面体群 D4 8 个对称变换（优先保持 4 次旋转对称序，再补 4 条反射轴）
      raw = [
        { r, c, rot: r0 },
        { r: c, c: mr, rot: rotateTriCW(r0, 1) },
        { r: mr, c: mc, rot: rotateTriCW(r0, 2) },
        { r: mc, c: r, rot: rotateTriCW(r0, 3) },
        { r, c: mc, rot: flipTriH(r0) },
        { r: mr, c, rot: flipTriV(r0) },
        { r: c, c: r, rot: flipTriDiagMain(r0) },
        { r: mc, c: mr, rot: flipTriDiagAnti(r0) },
      ];
      break;
    case 'none':
    default:
      raw = [{ r, c, rot: r0 }];
      break;
  }

  const seen = new Set();
  const unique = [];
  for (const item of raw) {
    const key = `${item.r},${item.c}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }
  return unique;
}

/**
 * 在网格上执行一次对称落笔（或擦除 tileOrNull = null）
 */
export function applySymmetryStroke(grid, r, c, tileOrNull, mode = 'mirror_v', lockedSet = null) {
  const size = grid.length;
  const next = cloneGrid(grid);
  const norm = tileOrNull ? normalizeCell(tileOrNull) : null;
  const baseRot = norm ? norm.rot : 0;
  const targets = getSymmetricTargets(r, c, size, mode, baseRot);
  const changed = [];

  for (const t of targets) {
    const key = `${t.r},${t.c}`;
    if (lockedSet && lockedSet.has(key)) continue;

    const placed = norm
      ? {
          color: norm.color,
          bgColor: norm.shape === 'tri' ? norm.bgColor : null,
          shape: norm.shape,
          rot: norm.shape === 'tri' ? t.rot : 0,
        }
      : null;

    if (!cellsEqual(next[t.r][t.c], placed)) {
      next[t.r][t.c] = placed;
      changed.push({ r: t.r, c: t.c, cell: placed });
    }
  }

  return { grid: next, changed, targets };
}

/**
 * 由笔画序列确定性构建目标蓝图网格
 */
export function buildGridFromStrokes(size, strokes, defaultMode = 'none') {
  let grid = createEmptyGrid(size);
  for (const s of strokes) {
    const mode = s.mode || defaultMode;
    const tile = s.erase
      ? null
      : {
          color: s.color,
          bgColor: s.bgColor || '#EFF6FF',
          shape: s.shape || 'pixel',
          rot: s.rot || 0,
        };
    grid = applySymmetryStroke(grid, s.r, s.c, tile, mode).grid;
  }
  return grid;
}

/**
 * 校验网格自身是否严格满足指定对称性
 */
export function verifyGridSymmetry(grid, mode) {
  if (!Array.isArray(grid) || grid.length === 0 || mode === 'none') return true;
  const size = grid.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const src = grid[r][c];
      const baseRot = src && src.shape === 'tri' ? src.rot : 0;
      const targets = getSymmetricTargets(r, c, size, mode, baseRot);
      for (const t of targets) {
        const dst = grid[t.r][t.c];
        if (!src && !dst) continue;
        if (!src || !dst) return false;
        const expected =
          src.shape === 'tri'
            ? { ...normalizeCell(src), rot: t.rot }
            : normalizeCell(src);
        if (!cellsEqual(dst, expected)) return false;
      }
    }
  }
  return true;
}

/**
 * 计算格子距离对称轴的等距格数（从紧贴中轴的第 1 格起算）
 */
export function computeAxisDistance(r, c, size, mode = 'mirror_v') {
  const half = size / 2;
  const colDist = c < half ? half - c : c - half + 1;
  const rowDist = r < half ? half - r : r - half + 1;

  if (mode === 'mirror_v') {
    return { colDist, rowDist: null, mirrorR: r, mirrorC: size - 1 - c };
  }
  if (mode === 'mirror_h') {
    return { colDist: null, rowDist, mirrorR: size - 1 - r, mirrorC: c };
  }
  return { colDist, rowDist, mirrorR: size - 1 - r, mirrorC: size - 1 - c };
}

/**
 * 比对玩家画布与目标蓝图，输出完成度百分比与温和错格诊断
 */
export function evaluateBlueprint(grid, targetGrid) {
  const size = targetGrid.length;
  let totalTarget = 0;
  let matched = 0;
  const missingCells = [];
  const mismatchedCells = [];
  const extraCells = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const cur = grid[r]?.[c] || null;
      const tgt = targetGrid[r]?.[c] || null;

      if (tgt) {
        totalTarget++;
        if (!cur) {
          missingCells.push({ r, c });
        } else if (cellsEqual(cur, tgt)) {
          matched++;
        } else {
          let reason = 'wrong_color';
          if (normalizeCell(cur).shape !== normalizeCell(tgt).shape) {
            reason = 'wrong_shape';
          } else if (normalizeCell(cur).rot !== normalizeCell(tgt).rot) {
            reason = 'wrong_rot';
          }
          mismatchedCells.push({ r, c, reason });
        }
      } else if (cur) {
        extraCells.push({ r, c, reason: 'extra' });
      }
    }
  }

  const wrongCells = [...mismatchedCells, ...extraCells];
  const perfect =
    totalTarget > 0 &&
    matched === totalTarget &&
    missingCells.length === 0 &&
    wrongCells.length === 0;

  const rawRatio = totalTarget > 0 ? matched / totalTarget : 0;
  const matchedPct = Math.round(rawRatio * 100);
  const progressPct = perfect ? 100 : Math.min(99, Math.max(0, matchedPct));

  return {
    perfect,
    totalTarget,
    matched,
    matchedPct,
    progressPct,
    missingCells,
    mismatchedCells,
    extraCells,
    wrongCells,
  };
}

export function colToLetter(c) {
  return String.fromCharCode(65 + c);
}

export function formatCoord(r, c) {
  return `${colToLetter(c)}${r + 1}`;
}

/**
 * 为隐藏坐标涂色密码画生成逐行色标区间提示（如 E1-H1 松针翠绿）
 */
export function buildCoordinateClues(targetGrid, palette) {
  const size = targetGrid.length;
  const colorMap = new Map();
  if (palette && Array.isArray(palette.colors)) {
    palette.colors.forEach((item, idx) => {
      colorMap.set(normalizeHex(item.hex), {
        index: idx + 1,
        name: item.name,
        hex: normalizeHex(item.hex),
      });
    });
  }

  const rows = [];
  for (let r = 0; r < size; r++) {
    const runs = [];
    let c = 0;
    while (c < size) {
      const cell = targetGrid[r][c];
      if (!cell) {
        c++;
        continue;
      }
      const norm = normalizeCell(cell);
      let end = c;
      while (end + 1 < size && cellsEqual(targetGrid[r][end + 1], norm)) {
        end++;
      }
      const meta = colorMap.get(norm.color) || {
        index: 1,
        name: norm.color,
        hex: norm.color,
      };
      const coordLabel =
        c === end
          ? formatCoord(r, c)
          : `${formatCoord(r, c)}-${formatCoord(r, end)}`;

      runs.push({
        row: r,
        startCol: c,
        endCol: end,
        coordLabel,
        colorHex: meta.hex,
        colorIndex: meta.index,
        colorName: meta.name,
        shape: norm.shape,
        rot: norm.rot,
      });
      c = end + 1;
    }
    rows.push({ row: r, rowLabel: `第 ${r + 1} 行`, runs });
  }
  return rows;
}

export function calculateStars(wrongChecks = 0, hintsUsed = 0) {
  const w = Math.max(0, wrongChecks);
  const h = Math.max(0, hintsUsed);
  if (w === 0 && h === 0) return 3;
  if (w <= 2 && h <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, maxLevel = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Number(v);
    if (
      Number.isInteger(id) &&
      id >= 1 &&
      id <= maxLevel &&
      Number.isFinite(stars) &&
      stars >= 1
    ) {
      clean[id] = Math.min(3, Math.floor(stars));
    }
  }
  return clean;
}
