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

test('Shape Counter Engine', async (t) => {
  await t.test('enumerates grid squares accurately including composite sizes and masks', () => {
    // 2x2 田字格 = 4 + 1 = 5
    assert.equal(enumerateGridSquares(2, 2).length, 5);
    // 2x3 = 6 + 2 = 8
    assert.equal(enumerateGridSquares(2, 3).length, 8);
    // 3x3 九宫格 = 9 + 4 + 1 = 14
    assert.equal(enumerateGridSquares(3, 3).length, 14);
    // 缺右上角 3x3 = 8 + 3 = 11
    const masked = enumerateGridSquares(3, 3, [
      [1, 1, 0],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    assert.equal(masked.length, 11);
  });

  await t.test('enumerates grid rectangles accurately', () => {
    // 1x3 巧克力长条 = 3 + 2 + 1 = 6
    assert.equal(enumerateGridRectangles(1, 3).length, 6);
    // 2x2 包含正方形共 9 个长方形，不含正方形共 4 个
    assert.equal(enumerateGridRectangles(2, 2, null, true).length, 9);
    assert.equal(enumerateGridRectangles(2, 2, null, false).length, 4);
  });

  await t.test('counts 3D stacked cubes including hidden support blocks and layer totals', () => {
    // 经典三层阶梯: [[3,2,1],[2,1,0],[1,0,0]] -> 共 10 块，其中 4 块完全被遮挡、6 块可见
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

  await t.test('validates answers, star calculation, and progress sanitization', () => {
    assert.ok(checkAnswer('14', 14));
    assert.ok(!checkAnswer('13', 14));
    assert.ok(!checkAnswer('abc', 14));

    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(3, 0), 1);

    const clean = sanitizeProgress({ 1: 3, 2: '2', 3: 0, 4: 'bad', 5: -1, 6: NaN, 0: 3, 99: 3, bad: 1 }, 24);
    assert.deepEqual(clean, { 1: 3, 2: 2 });
  });

  await t.test('all 24 authored levels solve cleanly across 4 chapters with positive answers', () => {
    assert.equal(CHAPTERS.length, 4);
    assert.equal(LEVELS.length, 24);
    const expectedAnswers = {
      1: 5, 2: 4, 3: 5, 4: 4, 5: 4, 6: 5,
      7: 5, 8: 6, 9: 8, 10: 14, 11: 11, 12: 5,
      13: 4, 14: 5, 15: 7, 16: 10, 17: 10, 18: 15,
      19: 4, 20: 3, 21: 4, 22: 5, 23: 5, 24: 10,
    };
    for (const lvl of LEVELS) {
      const res = solveLevel(lvl);
      assert.equal(res.answer, expectedAnswers[lvl.id], `Level ${lvl.id} (${lvl.title}) answer mismatch`);
      assert.equal(res.items.length, res.answer);
    }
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
