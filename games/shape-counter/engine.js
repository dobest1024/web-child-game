// 立体图形侦探 (shape-counter) - 纯几何与立体计数核心引擎

export const SHAPE_LABELS = {
  square: '正方形',
  rect: '长方形',
  circle: '圆形',
  triangle: '三角形',
  cube: '正方体',
  cuboid: '长方体',
  cylinder: '圆柱体',
  sphere: '球体',
  cone: '圆锥体',
  anySolid: '立体积木',
};

// 1. 枚举网格中所有由小格组合而成的正方形（支持缺角 mask）
// mask: 可选二维数组 rows x cols，1 表示有格子，0 表示空缺
export function enumerateGridSquares(rows, cols, mask = null) {
  const hasCell = (r, c) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return false;
    return mask ? Boolean(mask[r]?.[c]) : true;
  };
  const squares = [];
  const maxSize = Math.min(rows, cols);
  for (let size = 1; size <= maxSize; size++) {
    for (let r = 0; r <= rows - size; r++) {
      for (let c = 0; c <= cols - size; c++) {
        let full = true;
        for (let dr = 0; dr < size && full; dr++) {
          for (let dc = 0; dc < size; dc++) {
            if (!hasCell(r + dr, c + dc)) {
              full = false;
              break;
            }
          }
        }
        if (full) {
          squares.push({ r, c, size, h: size, w: size });
        }
      }
    }
  }
  return squares;
}

// 2. 枚举网格中所有轴对齐长方形（小学教学默认包含或不包含正方形，通过 includeSquares 控制）
export function enumerateGridRectangles(rows, cols, mask = null, includeSquares = true) {
  const hasCell = (r, c) => {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return false;
    return mask ? Boolean(mask[r]?.[c]) : true;
  };
  const rects = [];
  for (let h = 1; h <= rows; h++) {
    for (let w = 1; w <= cols; w++) {
      if (!includeSquares && h === w) continue;
      for (let r = 0; r <= rows - h; r++) {
        for (let c = 0; c <= cols - w; c++) {
          let full = true;
          for (let dr = 0; dr < h && full; dr++) {
            for (let dc = 0; dc < w; dc++) {
              if (!hasCell(r + dr, c + dc)) {
                full = false;
                break;
              }
            }
          }
          if (full) {
            rects.push({ r, c, h, w });
          }
        }
      }
    }
  }
  return rects;
}

// 3. 统计平面叠加图形列表中符合目标类型的图形
// targetType: 'square' | 'rect' | 'circle' | 'triangle' | 'all'
export function filterOverlappingShapes(shapes, targetType) {
  if (!Array.isArray(shapes)) return [];
  if (targetType === 'all') return shapes.slice();
  return shapes.filter((s) => s.type === targetType);
}

// 4. 枚举等轴测 3D 堆叠小正方体（按层与从后到前绘制顺序排序）
// heights: 二维高度矩阵 heights[r][c] >= 0（r 越大越靠前下，c 越大越靠前右）
export function enumerateStackedCubes(heights) {
  const cubes = [];
  const rows = heights.length;
  const cols = rows > 0 ? heights[0].length : 0;
  let maxLayer = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h = Math.max(0, Math.floor(heights[r][c] || 0));
      if (h > maxLayer) maxLayer = h;
      for (let z = 0; z < h; z++) {
        // 判断该方块是否完全被遮挡（正面右侧/下侧/上方全被挡住）
        const blockedTop = z + 1 < h;
        const blockedFrontRight = c + 1 < cols && (heights[r][c + 1] || 0) > z;
        const blockedFrontLeft = r + 1 < rows && (heights[r + 1][c] || 0) > z;
        const hidden = blockedTop && blockedFrontRight && blockedFrontLeft;
        cubes.push({
          r,
          c,
          z,
          layer: z + 1,
          hidden,
          depthKey: (r + c) * 100 + z,
        });
      }
    }
  }

  // 画家算法排序：先画后方 (r+c 小)，同一柱子先画底层 (z 小)
  cubes.sort((a, b) => a.depthKey - b.depthKey || a.r - b.r || a.c - b.c);

  const byLayer = [];
  for (let l = 1; l <= maxLayer; l++) {
    byLayer.push({
      layer: l,
      count: cubes.filter((cb) => cb.layer === l).length,
    });
  }

  return {
    total: cubes.length,
    hiddenCount: cubes.filter((cb) => cb.hidden).length,
    visibleCount: cubes.filter((cb) => !cb.hidden).length,
    maxLayer,
    byLayer,
    cubes,
  };
}

// 5. 统计 3D 立体几何家族组合物体
export function filterSolidShapes(solids, targetType) {
  if (!Array.isArray(solids)) return [];
  if (targetType === 'anySolid' || targetType === 'all') return solids.slice();
  return solids.filter((s) => s.type === targetType);
}

// 6. 根据关卡配置计算标准答案与可高亮展示的元素列表
export function solveLevel(level) {
  switch (level.kind) {
    case 'overlap2d': {
      const matched = filterOverlappingShapes(level.shapes, level.target);
      return { answer: matched.length, items: matched };
    }
    case 'gridSquares': {
      const squares = enumerateGridSquares(level.rows, level.cols, level.mask || null);
      const breakdown = {};
      for (const sq of squares) {
        const key = `${sq.size}×${sq.size}`;
        breakdown[key] = (breakdown[key] || 0) + 1;
      }
      return { answer: squares.length, items: squares, breakdown };
    }
    case 'gridRects': {
      const rects = enumerateGridRectangles(
        level.rows,
        level.cols,
        level.mask || null,
        level.includeSquares !== false,
      );
      return { answer: rects.length, items: rects };
    }
    case 'triangleComposite': {
      return { answer: level.triangles.length, items: level.triangles };
    }
    case 'cubeStack': {
      const res = enumerateStackedCubes(level.heights);
      return {
        answer: res.total,
        items: res.cubes,
        hiddenCount: res.hiddenCount,
        visibleCount: res.visibleCount,
        maxLayer: res.maxLayer,
        byLayer: res.byLayer,
      };
    }
    case 'solidMix': {
      const matched = filterSolidShapes(level.solids, level.target);
      return { answer: matched.length, items: matched };
    }
    default:
      throw new Error(`Unknown level kind: ${level.kind}`);
  }
}

export function checkAnswer(userValue, expectedValue) {
  const n = Number(userValue);
  return Number.isInteger(n) && n === expectedValue;
}

export function calculateStars(wrongAttempts, hintsUsed) {
  if (wrongAttempts === 0 && hintsUsed === 0) return 3;
  if (wrongAttempts <= 1 && hintsUsed <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, maxLevels = 100) {
  if (!raw || typeof raw !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id < 1 || id > maxLevels) continue;
    const stars = Math.floor(Number(v));
    if (!Number.isFinite(stars) || stars < 1) continue;
    clean[id] = Math.min(3, stars);
  }
  return clean;
}
