import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  enumerateGridSquares,
  enumerateGridRectangles,
  filterOverlappingShapes,
  enumerateStackedCubes,
  filterSolidShapes,
  solveLevel,
  checkAnswer,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';

const CANVAS_W = 600;
const CANVAS_H = 360;

function shapeBounds2D(s) {
  if (s.type === 'circle') {
    return { minX: s.cx - s.r, maxX: s.cx + s.r, minY: s.cy - s.r, maxY: s.cy + s.r };
  }
  if (s.type === 'square') {
    return { minX: s.x, maxX: s.x + s.size, minY: s.y, maxY: s.y + s.size };
  }
  if (s.type === 'rect') {
    return { minX: s.x, maxX: s.x + s.w, minY: s.y, maxY: s.y + s.h };
  }
  if (s.type === 'triangle') {
    const xs = s.points.map((p) => p[0]);
    const ys = s.points.map((p) => p[1]);
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }
  throw new Error(`Unknown 2D shape type: ${s.type}`);
}

function solidBounds3D(s) {
  if (s.type === 'cube' || s.type === 'cuboid') {
    const w = s.type === 'cube' ? s.size : s.w;
    const h = s.type === 'cube' ? s.size : s.h;
    const d = s.type === 'cube' ? s.size * 0.42 : (s.d || 32) * 0.6;
    const dx = d * 0.75;
    const dy = -d * 0.55;
    const x0 = s.x - w / 2;
    const y0 = s.y - h / 2;
    return {
      minX: x0,
      maxX: x0 + w + dx,
      minY: y0 + dy,
      maxY: y0 + h,
    };
  }
  if (s.type === 'cylinder') {
    const ry = Math.max(7, s.r * 0.36);
    return {
      minX: s.x - s.r,
      maxX: s.x + s.r,
      minY: s.y - s.h / 2 - ry,
      maxY: s.y + s.h / 2 + ry,
    };
  }
  if (s.type === 'sphere') {
    return {
      minX: s.x - s.r,
      maxX: s.x + s.r,
      minY: s.y - s.r,
      maxY: s.y + s.r,
    };
  }
  if (s.type === 'cone') {
    const ry = Math.max(7, s.r * 0.34);
    return {
      minX: s.x - s.r,
      maxX: s.x + s.r,
      minY: s.y - s.h / 2,
      maxY: s.y + s.h / 2 + ry,
    };
  }
  throw new Error(`Unknown 3D solid type: ${s.type}`);
}

function geometrySignature(level) {
  switch (level.kind) {
    case 'overlap2d':
      return JSON.stringify({ kind: level.kind, target: level.target, shapes: level.shapes });
    case 'gridSquares':
      return JSON.stringify({ kind: level.kind, rows: level.rows, cols: level.cols, mask: level.mask || null });
    case 'gridRects':
      return JSON.stringify({
        kind: level.kind,
        rows: level.rows,
        cols: level.cols,
        mask: level.mask || null,
        includeSquares: level.includeSquares !== false,
      });
    case 'triangleComposite':
      return JSON.stringify({
        kind: level.kind,
        outer: level.outer,
        triangles: level.triangles.map((tr) => tr.points),
      });
    case 'cubeStack':
      return JSON.stringify({ kind: level.kind, heights: level.heights });
    case 'solidMix':
      return JSON.stringify({ kind: level.kind, target: level.target, solids: level.solids });
    default:
      throw new Error(`Unknown kind: ${level.kind}`);
  }
}

// 独立几何线排布校验：从绘制出的所有边重构直线与交点，精确计数图中所有几何三角形
function countExactGeometricTriangles(outer, triangles) {
  const EPS = 0.6;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

  const rawEdges = [];
  const addPoly = (pts) => {
    for (let i = 0; i < pts.length; i++) {
      rawEdges.push([pts[i], pts[(i + 1) % pts.length]]);
    }
  };
  addPoly(outer);
  for (const tr of triangles) addPoly(tr.points);

  // 将所有线段按共线合并为最大直线段
  const lines = [];
  const ptOnLine = (p, a, b) => {
    const len = dist(a, b);
    if (len < 1e-6) return false;
    return Math.abs(cross(a, b, p)) / len < EPS;
  };
  const sameLine = (e1, e2) => ptOnLine(e2[0], e1[0], e1[1]) && ptOnLine(e2[1], e1[0], e1[1]);

  for (const edge of rawEdges) {
    if (dist(edge[0], edge[1]) < EPS) continue;
    let group = lines.find((g) => sameLine(g.ref, edge));
    if (!group) {
      group = { ref: edge, segs: [] };
      lines.push(group);
    }
    group.segs.push(edge);
  }

  // 在每条直线上合并重叠/相邻区间，得到极小无重绘线段集
  const mergedSegments = [];
  for (const g of lines) {
    const [a, b] = g.ref;
    const len = dist(a, b);
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const proj = (p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
    const intervals = g.segs
      .map(([p1, p2]) => {
        const t1 = proj(p1);
        const t2 = proj(p2);
        return t1 < t2 ? [t1, t2] : [t2, t1];
      })
      .sort((x, y) => x[0] - y[0]);

    const combined = [];
    for (const iv of intervals) {
      if (!combined.length || iv[0] > combined[combined.length - 1][1] + EPS) {
        combined.push([...iv]);
      } else {
        combined[combined.length - 1][1] = Math.max(combined[combined.length - 1][1], iv[1]);
      }
    }
    for (const [t1, t2] of combined) {
      mergedSegments.push([
        [a[0] + ux * t1, a[1] + uy * t1],
        [a[0] + ux * t2, a[1] + uy * t2],
      ]);
    }
  }

  // 收集全部端点与线段交点（去重聚类）
  const nodes = [];
  const addNode = (p) => {
    for (let i = 0; i < nodes.length; i++) {
      if (dist(nodes[i], p) < 1.2) return i;
    }
    nodes.push(p);
    return nodes.length - 1;
  };

  for (const [p1, p2] of mergedSegments) {
    addNode(p1);
    addNode(p2);
  }

  for (let i = 0; i < mergedSegments.length; i++) {
    for (let j = i + 1; j < mergedSegments.length; j++) {
      const [a, b] = mergedSegments[i];
      const [c, d] = mergedSegments[j];
      const denom = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]);
      if (Math.abs(denom) < 1e-6) continue;
      const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / denom;
      const u = -((a[0] - b[0]) * (a[1] - c[1]) - (a[1] - b[1]) * (a[0] - c[0])) / denom;
      if (t >= -0.005 && t <= 1.005 && u >= -0.005 && u <= 1.005) {
        addNode([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
  }

  // 两点连通当且仅当两者同时落在某条合并后的真实绘制线段上
  const onSegment = (p, a, b) => {
    if (!ptOnLine(p, a, b)) return false;
    const minX = Math.min(a[0], b[0]) - 1.2;
    const maxX = Math.max(a[0], b[0]) + 1.2;
    const minY = Math.min(a[1], b[1]) - 1.2;
    const maxY = Math.max(a[1], b[1]) + 1.2;
    return p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY;
  };

  const connected = (i, j) => mergedSegments.some(([a, b]) => onSegment(nodes[i], a, b) && onSegment(nodes[j], a, b));

  let count = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (!connected(i, j)) continue;
      for (let k = j + 1; k < nodes.length; k++) {
        if (!connected(i, k) || !connected(j, k)) continue;
        // 非共线（面积严格大于阈值）
        const area2 = Math.abs(cross(nodes[i], nodes[j], nodes[k]));
        if (area2 > 20) count++;
      }
    }
  }
  return count;
}

test('Shape Counter Engine', async (t) => {
  await t.test('enumerates grid squares accurately including composite sizes and masks', () => {
    assert.equal(enumerateGridSquares(2, 2).length, 5);
    assert.equal(enumerateGridSquares(2, 3).length, 8);
    assert.equal(enumerateGridSquares(3, 3).length, 14);
    assert.equal(enumerateGridSquares(4, 4).length, 30);
    const masked = enumerateGridSquares(3, 3, [
      [1, 1, 0],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    assert.equal(masked.length, 11);
  });

  await t.test('enumerates grid rectangles accurately', () => {
    assert.equal(enumerateGridRectangles(1, 3).length, 6);
    assert.equal(enumerateGridRectangles(2, 2, null, true).length, 9);
    assert.equal(enumerateGridRectangles(2, 2, null, false).length, 4);
    assert.equal(enumerateGridRectangles(3, 3, null, true).length, 36);
    assert.equal(enumerateGridRectangles(3, 3, null, false).length, 22);
  });

  await t.test('counts 3D stacked cubes including hidden support blocks and layer totals', () => {
    const stairs = enumerateStackedCubes([
      [3, 2, 1],
      [2, 1, 0],
      [1, 0, 0],
    ]);
    assert.equal(stairs.total, 10);
    assert.equal(stairs.hiddenCount, 4);
    assert.equal(stairs.visibleCount, 6);
    assert.deepEqual(stairs.byLayer, [
      { layer: 1, count: 6 },
      { layer: 2, count: 3 },
      { layer: 3, count: 1 },
    ]);
  });

  await t.test('filters overlapping 2D shapes and 3D solids accurately', () => {
    const shapes = [
      { type: 'circle' },
      { type: 'square' },
      { type: 'circle' },
      { type: 'rect' },
    ];
    assert.equal(filterOverlappingShapes(shapes, 'circle').length, 2);
    assert.equal(filterOverlappingShapes(shapes, 'all').length, 4);

    const solids = [{ type: 'cube' }, { type: 'cylinder' }, { type: 'cone' }];
    assert.equal(filterSolidShapes(solids, 'cylinder').length, 1);
    assert.equal(filterSolidShapes(solids, 'anySolid').length, 3);
  });

  await t.test('validates answers, star calculation, and progress sanitization up to 100 levels', () => {
    assert.ok(checkAnswer('14', 14));
    assert.ok(!checkAnswer('13', 14));
    assert.ok(!checkAnswer('abc', 14));

    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(3, 0), 1);

    const clean24 = sanitizeProgress({ 1: 3, 2: '2', 3: 0, 4: 'bad', 5: -1, 6: NaN, 0: 3, 99: 3, bad: 1 }, 24);
    assert.deepEqual(clean24, { 1: 3, 2: 2 });

    const clean100 = sanitizeProgress({ 1: 3, 50: 2, 100: 5, 101: 3, 0: 1 }, 100);
    assert.deepEqual(clean100, { 1: 3, 50: 2, 100: 3 });
  });

  await t.test('all 100 levels across 5 chapters (20 each) solve cleanly with unique geometry and valid answers', () => {
    assert.equal(CHAPTERS.length, 5);
    assert.equal(LEVELS.length, 100);

    for (let i = 0; i < CHAPTERS.length; i++) {
      const ch = CHAPTERS[i];
      assert.equal(ch.id, i + 1);
      assert.deepEqual(ch.range, [i * 20 + 1, (i + 1) * 20]);
      const chLevels = LEVELS.filter((l) => l.chapter === ch.id);
      assert.equal(chLevels.length, 20, `Chapter ${ch.id} should have 20 levels`);
    }

    const titles = new Set();
    const geomSigs = new Set();

    for (let idx = 0; idx < LEVELS.length; idx++) {
      const lvl = LEVELS[idx];
      const expectedId = idx + 1;
      assert.equal(lvl.id, expectedId, `Expected level ID ${expectedId}, got ${lvl.id}`);
      assert.equal(lvl.chapter, Math.floor(idx / 20) + 1, `Level ${lvl.id} chapter mismatch`);

      for (const field of ['title', 'question', 'hint', 'explain']) {
        assert.equal(typeof lvl[field], 'string', `Level ${lvl.id} missing ${field}`);
        assert.ok(lvl[field].trim().length > 0, `Level ${lvl.id} empty ${field}`);
      }

      assert.ok(!titles.has(lvl.title), `Duplicate title on level ${lvl.id}: ${lvl.title}`);
      titles.add(lvl.title);

      const sig = geometrySignature(lvl);
      assert.ok(!geomSigs.has(sig), `Duplicate geometry JSON on level ${lvl.id} (${lvl.title})`);
      geomSigs.add(sig);

      const res = solveLevel(lvl);
      assert.ok(
        Number.isInteger(res.answer) && res.answer >= 2 && res.answer <= 60,
        `Level ${lvl.id} (${lvl.title}) answer ${res.answer} out of [2, 60]`,
      );
      assert.equal(res.items.length, res.answer, `Level ${lvl.id} items length mismatch`);
      assert.ok(
        lvl.explain.includes(String(res.answer)),
        `Level ${lvl.id} (${lvl.title}) explain "${lvl.explain}" should mention answer ${res.answer}`,
      );
    }

    // Chapter 5 mixes all 6 puzzle kinds
    const ch5Kinds = new Set(LEVELS.filter((l) => l.chapter === 5).map((l) => l.kind));
    for (const kind of ['overlap2d', 'gridSquares', 'gridRects', 'triangleComposite', 'cubeStack', 'solidMix']) {
      assert.ok(ch5Kinds.has(kind), `Chapter 5 should include ${kind}`);
    }
  });

  await t.test('all overlap2d, triangleComposite, and solidMix coordinates stay strictly inside 600x360 canvas bounds', () => {
    for (const lvl of LEVELS) {
      if (lvl.kind === 'overlap2d') {
        const seenShapes = new Set();
        for (const s of lvl.shapes) {
          const b = shapeBounds2D(s);
          assert.ok(
            b.minX >= 25 && b.maxX <= CANVAS_W - 25 && b.minY >= 25 && b.maxY <= CANVAS_H - 25,
            `Lv ${lvl.id} (${lvl.title}) 2D shape out of [25..575]x[25..335]: ${JSON.stringify(s)} -> ${JSON.stringify(b)}`,
          );
          const key = JSON.stringify({ ...s, color: undefined });
          assert.ok(!seenShapes.has(key), `Lv ${lvl.id} has duplicate overlapping shape: ${key}`);
          seenShapes.add(key);
        }
      } else if (lvl.kind === 'triangleComposite') {
        for (const pt of lvl.outer) {
          assert.ok(
            pt[0] >= 25 && pt[0] <= CANVAS_W - 25 && pt[1] >= 25 && pt[1] <= CANVAS_H - 25,
            `Lv ${lvl.id} outer vertex out of bounds: ${JSON.stringify(pt)}`,
          );
        }
        const seenTris = new Set();
        for (const tr of lvl.triangles) {
          assert.equal(tr.points.length, 3);
          for (const pt of tr.points) {
            assert.ok(
              pt[0] >= 25 && pt[0] <= CANVAS_W - 25 && pt[1] >= 25 && pt[1] <= CANVAS_H - 25,
              `Lv ${lvl.id} triangle vertex out of bounds: ${JSON.stringify(pt)}`,
            );
          }
          const sortedPts = tr.points
            .map(([x, y]) => `${Math.round(x * 10)},${Math.round(y * 10)}`)
            .sort()
            .join('|');
          assert.ok(!seenTris.has(sortedPts), `Lv ${lvl.id} duplicate triangle: ${sortedPts}`);
          seenTris.add(sortedPts);
        }
        // 独立几何证明：枚举出的三角形数量与线段构成的真实几何三角形完全相等
        const exactCount = countExactGeometricTriangles(lvl.outer, lvl.triangles);
        assert.equal(
          lvl.triangles.length,
          exactCount,
          `Lv ${lvl.id} (${lvl.title}) triangle count ${lvl.triangles.length} != exact geometric count ${exactCount}`,
        );
      } else if (lvl.kind === 'solidMix') {
        const boxes = lvl.solids.map((s) => solidBounds3D(s));
        for (let i = 0; i < lvl.solids.length; i++) {
          const s = lvl.solids[i];
          const b = boxes[i];
          assert.ok(
            b.minX >= 15 && b.maxX <= CANVAS_W - 15 && b.minY >= 15 && b.maxY <= CANVAS_H - 15,
            `Lv ${lvl.id} (${lvl.title}) 3D solid "${s.label}" out of canvas bounds: ${JSON.stringify(b)}`,
          );
          const areaA = (b.maxX - b.minX) * (b.maxY - b.minY);
          for (let j = i + 1; j < lvl.solids.length; j++) {
            const b2 = boxes[j];
            const ix = Math.max(0, Math.min(b.maxX, b2.maxX) - Math.max(b.minX, b2.minX));
            const iy = Math.max(0, Math.min(b.maxY, b2.maxY) - Math.max(b.minY, b2.minY));
            const coverRatio = (ix * iy) / areaA;
            assert.ok(
              coverRatio <= 0.45,
              `Lv ${lvl.id} (${lvl.title}) solid "${s.label}" obscured ${Math.round(coverRatio * 100)}% by "${lvl.solids[j].label}"`,
            );
          }
        }
      }
    }
  });

  await t.test('cubeStack levels have exact explain breakdowns and rich hidden support blocks', () => {
    const ch3Cubes = LEVELS.filter((l) => l.chapter === 3);
    let ch3WithHidden = 0;
    for (const lvl of LEVELS.filter((l) => l.kind === 'cubeStack')) {
      const stats = enumerateStackedCubes(lvl.heights);
      assert.ok(lvl.explain.includes(`${stats.total} 个小正方体`), `Lv ${lvl.id} explain total mismatch`);
      assert.ok(lvl.explain.includes(`可见 ${stats.visibleCount} 块`), `Lv ${lvl.id} explain visibleCount mismatch`);
      if (stats.hiddenCount > 0) {
        assert.ok(
          lvl.explain.includes(`藏着 ${stats.hiddenCount} 块`),
          `Lv ${lvl.id} explain hiddenCount mismatch`,
        );
      }
      for (const layerInfo of stats.byLayer) {
        assert.ok(
          lvl.explain.includes(`第 ${layerInfo.layer} 层 ${layerInfo.count} 块`),
          `Lv ${lvl.id} explain missing layer ${layerInfo.layer} count ${layerInfo.count}`,
        );
      }
      if (lvl.chapter === 3 && stats.hiddenCount >= 1) ch3WithHidden++;
    }
    assert.equal(ch3Cubes.length, 20);
    assert.ok(ch3WithHidden >= 15, `Expected at least 15 Ch3 levels with hidden blocks, got ${ch3WithHidden}`);
  });

  await t.test('voice-map, audio assets and CREDITS.txt exist cleanly', async () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const gameDir = path.resolve(dir, '..');
    const { VOICE_MAP } = await import('../voice-map.js');
    const entries = Object.entries(VOICE_MAP);
    assert.ok(entries.length >= 10, `expected at least 10 voice clips, got ${entries.length}`);
    for (const [key, rel] of entries) {
      const st = await fs.stat(path.join(gameDir, rel));
      assert.ok(st.size > 800, `voice clip ${key} (${rel}) should be non-empty`);
    }
    const credits = await fs.readFile(path.join(gameDir, 'audio/CREDITS.txt'), 'utf8');
    assert.match(credits, /Gemini/);
  });
});
