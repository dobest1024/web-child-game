// 面积周长小建筑师 (area-builder) - 纯网格几何与任务判定引擎（零 DOM 依赖）

export function createEmptyGrid(rows, cols) {
  const rCount = Math.max(0, Math.floor(rows));
  const cCount = Math.max(0, Math.floor(cols));
  return Array.from({ length: rCount }, () => Array(cCount).fill(0));
}

export function cloneGrid(grid) {
  if (!Array.isArray(grid)) return [];
  return grid.map((row) => (Array.isArray(row) ? row.map((v) => (v ? 1 : 0)) : []));
}

export function cellsToGrid(rows, cols, cells = []) {
  const grid = createEmptyGrid(rows, cols);
  if (!Array.isArray(cells)) return grid;
  for (const pair of cells) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const [r, c] = pair;
    if (Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < rows && c >= 0 && c < cols) {
      grid[r][c] = 1;
    }
  }
  return grid;
}

export function gridToCells(grid) {
  const cells = [];
  if (!Array.isArray(grid)) return cells;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (row[c]) cells.push([r, c]);
    }
  }
  return cells;
}

function isOccupied(grid, r, c) {
  if (!Array.isArray(grid) || r < 0 || r >= grid.length) return false;
  const row = grid[r];
  if (!Array.isArray(row) || c < 0 || c >= row.length) return false;
  return Boolean(row[c]);
}

export function computeArea(grid) {
  if (!Array.isArray(grid)) return 0;
  let count = 0;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (row[c]) count++;
    }
  }
  return count;
}

// 枚举所有暴露在外的单位栅栏边（外边界 + 内洞边界均精确计入）
// 每条边带定向端点 (x1, y1) -> (x2, y2)（按网格顶点坐标，顺时针绕占格内部）
export function computePerimeterEdges(grid) {
  const edges = [];
  if (!Array.isArray(grid)) return edges;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (!row[c]) continue;
      if (!isOccupied(grid, r - 1, c)) {
        edges.push({ r, c, side: 'top', x1: c, y1: r, x2: c + 1, y2: r });
      }
      if (!isOccupied(grid, r, c + 1)) {
        edges.push({ r, c, side: 'right', x1: c + 1, y1: r, x2: c + 1, y2: r + 1 });
      }
      if (!isOccupied(grid, r + 1, c)) {
        edges.push({ r, c, side: 'bottom', x1: c + 1, y1: r + 1, x2: c, y2: r + 1 });
      }
      if (!isOccupied(grid, r, c - 1)) {
        edges.push({ r, c, side: 'left', x1: c, y1: r + 1, x2: c, y2: r });
      }
    }
  }
  return edges;
}

export function computePerimeter(grid) {
  return computePerimeterEdges(grid).length;
}

// 将所有暴露单位边整理为连贯的巡检顺序（适合动画沿栅栏一步一步数周长）
export function orderPerimeterEdges(edges) {
  if (!Array.isArray(edges) || edges.length === 0) return [];
  const startMap = new Map();
  edges.forEach((edge, idx) => {
    const key = `${edge.x1},${edge.y1}`;
    if (!startMap.has(key)) startMap.set(key, []);
    startMap.get(key).push(idx);
  });

  const visited = new Uint8Array(edges.length);
  const ordered = [];

  for (let startIdx = 0; startIdx < edges.length; startIdx++) {
    if (visited[startIdx]) continue;
    let curr = startIdx;
    while (curr !== -1 && !visited[curr]) {
      visited[curr] = 1;
      const e = edges[curr];
      ordered.push(e);
      const nextKey = `${e.x2},${e.y2}`;
      const candidates = startMap.get(nextKey) || [];
      curr = -1;
      for (const cand of candidates) {
        if (!visited[cand]) {
          curr = cand;
          break;
        }
      }
    }
  }
  return ordered;
}

// 4 方向连通块分解（BFS）
export function findConnectedComponents(grid) {
  const components = [];
  if (!Array.isArray(grid) || grid.length === 0) return components;
  const rows = grid.length;
  const visited = grid.map((row) => (Array.isArray(row) ? new Uint8Array(row.length) : new Uint8Array(0)));
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (let r = 0; r < rows; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (!row[c] || visited[r][c]) continue;
      const comp = [];
      const queue = [[r, c]];
      visited[r][c] = 1;
      let head = 0;
      while (head < queue.length) {
        const [cr, cc] = queue[head++];
        comp.push([cr, cc]);
        for (const [dr, dc] of dirs) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (isOccupied(grid, nr, nc) && !visited[nr][nc]) {
            visited[nr][nc] = 1;
            queue.push([nr, nc]);
          }
        }
      }
      components.push(comp);
    }
  }
  return components;
}

export function isConnected(grid) {
  const components = findConnectedComponents(grid);
  return components.length === 1;
}

export function computeBoundingBox(grid) {
  if (!Array.isArray(grid)) return null;
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  let found = false;

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c++) {
      if (row[c]) {
        found = true;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  if (!found) return null;
  return {
    minR,
    maxR,
    minC,
    maxC,
    height: maxR - minR + 1,
    width: maxC - minC + 1,
  };
}

export function analyzeGrid(grid) {
  const area = computeArea(grid);
  const edges = computePerimeterEdges(grid);
  const perimeter = edges.length;
  const components = findConnectedComponents(grid);
  const componentCount = components.length;
  const connected = componentCount === 1;
  const boundingBox = computeBoundingBox(grid);

  return {
    area,
    perimeter,
    edges,
    components,
    componentCount,
    isConnected: connected,
    boundingBox,
  };
}

export function checkMission(grid, level) {
  const metrics = analyzeGrid(grid);
  const { area, perimeter, isConnected: connected, componentCount, boundingBox, edges } = metrics;
  const requireConnected = level?.requireConnected !== false;
  const blocked = Array.isArray(level?.blocked) ? level.blocked : [];
  const preset = Array.isArray(level?.preset) ? level.preset : [];

  const violatedBlocked = blocked.filter(([r, c]) => isOccupied(grid, r, c));
  const missingPreset = preset.filter(([r, c]) => !isOccupied(grid, r, c));

  const blockedOk = violatedBlocked.length === 0;
  const presetOk = missingPreset.length === 0;
  const nonEmpty = area > 0;
  const connectedOk = requireConnected ? connected : nonEmpty;

  const hasExactArea = Number.isInteger(level?.targetArea);
  const hasMinArea = Number.isInteger(level?.minArea);
  const hasMaxArea = Number.isInteger(level?.maxArea);
  let areaOk = nonEmpty;
  if (hasExactArea) areaOk = areaOk && area === level.targetArea;
  if (hasMinArea) areaOk = areaOk && area >= level.minArea;
  if (hasMaxArea) areaOk = areaOk && area <= level.maxArea;

  const hasExactPerim = Number.isInteger(level?.targetPerimeter);
  const hasMinPerim = Number.isInteger(level?.minPerimeter);
  const hasMaxPerim = Number.isInteger(level?.maxPerimeter);
  let perimeterOk = nonEmpty;
  if (hasExactPerim) perimeterOk = perimeterOk && perimeter === level.targetPerimeter;
  if (hasMinPerim) perimeterOk = perimeterOk && perimeter >= level.minPerimeter;
  if (hasMaxPerim) perimeterOk = perimeterOk && perimeter <= level.maxPerimeter;

  const passed = nonEmpty && blockedOk && presetOk && connectedOk && areaOk && perimeterOk;

  let reason = 'ok';
  let message = '完美达标！建筑验收通过！';

  if (!nonEmpty) {
    reason = 'empty';
    message = '草坪还是空的哦，快点击格子铺上小草坪吧！';
  } else if (!blockedOk) {
    reason = 'blocked';
    message = '不能把草坪铺在蓝色的水塘障碍格里哦！';
  } else if (!presetOk) {
    reason = 'preset';
    message = '金色固定地基必须保留在建筑里哦！';
  } else if (!connectedOk) {
    reason = 'disconnected';
    message = `草坪分成了 ${componentCount} 块，请把它们上下左右连成一整片家园！`;
  } else if (!areaOk && !perimeterOk) {
    reason = 'both';
    message = `面积和周长都还没对上哦：现在面积是 ${area}、周长是 ${perimeter}，再调整一下！`;
  } else if (!areaOk) {
    reason = 'area';
    if (hasExactArea) {
      const diff = level.targetArea - area;
      message =
        diff > 0
          ? `面积还差 ${diff} 格！现在是 ${area} 格，目标面积是 ${level.targetArea} 格。`
          : `面积多了 ${-diff} 格！现在是 ${area} 格，目标面积是 ${level.targetArea} 格。`;
    } else if (hasMinArea && area < level.minArea) {
      message = `面积太小啦！现在是 ${area} 格，至少需要 ${level.minArea} 格。`;
    } else {
      message = `面积太大啦！现在是 ${area} 格，最多只能 ${level.maxArea} 格。`;
    }
  } else if (!perimeterOk) {
    reason = 'perimeter';
    if (hasExactPerim) {
      const diff = level.targetPerimeter - perimeter;
      message =
        diff > 0
          ? `周长还短了 ${diff} 段！现在周长是 ${perimeter}，试着把图形拉长或凹凸一点，凑到 ${level.targetPerimeter}！`
          : `周长多了 ${-diff} 段！现在周长是 ${perimeter}，试着把格子靠紧抱成团，减到 ${level.targetPerimeter}！`;
    } else if (hasMinPerim && perimeter < level.minPerimeter) {
      message = `周长还不够长！现在周长是 ${perimeter}，至少需要 ${level.minPerimeter}。`;
    } else {
      message = `周长超过上限啦！现在周长是 ${perimeter}，最多不能超过 ${level.maxPerimeter}。`;
    }
  }

  return {
    passed,
    area,
    perimeter,
    isConnected: connected,
    componentCount,
    boundingBox,
    edges,
    areaOk,
    perimeterOk,
    connectedOk,
    blockedOk,
    presetOk,
    violatedBlocked,
    missingPreset,
    reason,
    message,
  };
}

export function calculateStars(attempts, hintsUsed = 0) {
  const wrong = Math.max(0, Math.floor(Number(attempts) || 0));
  const hints = Math.max(0, Math.floor(Number(hintsUsed) || 0));
  if (wrong === 0 && hints === 0) return 3;
  if (wrong <= 1 && hints <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 16) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const maxLv = Math.max(0, Math.floor(Number(totalLevels) || 0));
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Number(v);
    if (
      Number.isInteger(id) &&
      id >= 1 &&
      id <= maxLv &&
      Number.isFinite(stars) &&
      stars >= 1
    ) {
      clean[id] = Math.min(3, Math.floor(stars));
    }
  }
  return clean;
}
