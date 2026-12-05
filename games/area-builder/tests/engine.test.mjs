import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyGrid,
  cellsToGrid,
  gridToCells,
  computeArea,
  computePerimeter,
  computePerimeterEdges,
  orderPerimeterEdges,
  findConnectedComponents,
  isConnected,
  computeBoundingBox,
  analyzeGrid,
  checkMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Area Builder Engine', async (t) => {
  await t.test('computes area, perimeter, and bounding box for canonical shapes', () => {
    // 空网格
    const empty = createEmptyGrid(4, 4);
    assert.equal(computeArea(empty), 0);
    assert.equal(computePerimeter(empty), 0);
    assert.equal(isConnected(empty), false);
    assert.equal(computeBoundingBox(empty), null);

    // 1x1 单格
    const single = cellsToGrid(4, 4, [[1, 2]]);
    assert.equal(computeArea(single), 1);
    assert.equal(computePerimeter(single), 4);
    assert.equal(isConnected(single), true);
    assert.deepEqual(computeBoundingBox(single), {
      minR: 1,
      maxR: 1,
      minC: 2,
      maxC: 2,
      height: 1,
      width: 1,
    });

    // 2x2 正方形 -> 面积 4，周长 8
    const sq2 = cellsToGrid(4, 4, [
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
    ]);
    assert.equal(computeArea(sq2), 4);
    assert.equal(computePerimeter(sq2), 8);
    assert.deepEqual(computeBoundingBox(sq2), {
      minR: 1,
      maxR: 2,
      minC: 1,
      maxC: 2,
      height: 2,
      width: 2,
    });

    // 1x6 长条 -> 面积 6，周长 14
    const strip1x6 = cellsToGrid(3, 6, [
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
    ]);
    assert.equal(computeArea(strip1x6), 6);
    assert.equal(computePerimeter(strip1x6), 14);

    // 2x3 长方形 -> 面积 6，周长 10（同面积不同周长）
    const rect2x3 = cellsToGrid(4, 5, [
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 1],
      [2, 2],
      [2, 3],
    ]);
    assert.equal(computeArea(rect2x3), 6);
    assert.equal(computePerimeter(rect2x3), 10);

    // L 形（5 格）-> 面积 5，周长 12
    const lShape = cellsToGrid(5, 5, [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
      [2, 2],
    ]);
    assert.equal(computeArea(lShape), 5);
    assert.equal(computePerimeter(lShape), 12);
    assert.equal(isConnected(lShape), true);
  });

  await t.test('counts both outer and inner exposed edges for hollow rings and orders perimeter loops', () => {
    // 3x3 空心回字环（中心缺 1 格）-> 面积 8，外周 12 + 内洞 4 = 周长 16
    const ring = cellsToGrid(5, 5, [
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 1],
      [2, 3],
      [3, 1],
      [3, 2],
      [3, 3],
    ]);
    const metrics = analyzeGrid(ring);
    assert.equal(metrics.area, 8);
    assert.equal(metrics.perimeter, 16);
    assert.equal(metrics.isConnected, true);
    assert.equal(metrics.componentCount, 1);

    // 巡检边排序应不重不漏覆盖所有 16 条暴露边
    const ordered = orderPerimeterEdges(metrics.edges);
    assert.equal(ordered.length, 16);
    const uniqueKeys = new Set(ordered.map((e) => `${e.r},${e.c},${e.side}`));
    assert.equal(uniqueKeys.size, 16);
  });

  await t.test('enforces strict 4-directional connectivity via BFS', () => {
    // 仅对角接触不算 4-连通
    const diag = cellsToGrid(4, 4, [
      [0, 0],
      [1, 1],
    ]);
    assert.equal(isConnected(diag), false);
    assert.equal(findConnectedComponents(diag).length, 2);

    // 两个分离岛屿
    const islands = cellsToGrid(4, 5, [
      [0, 0],
      [0, 1],
      [2, 3],
      [2, 4],
    ]);
    assert.equal(isConnected(islands), false);
    assert.equal(findConnectedComponents(islands).length, 2);

    // gridToCells 往返一致
    assert.deepEqual(gridToCells(diag), [
      [0, 0],
      [1, 1],
    ]);
  });

  await t.test('checkMission validates targetArea, targetPerimeter, min/maxPerimeter, blocked, preset, and connectivity', () => {
    const levelBounds = {
      rows: 5,
      cols: 5,
      targetArea: 4,
      minPerimeter: 8,
      maxPerimeter: 10,
      blocked: [[0, 0]],
      preset: [[2, 2]],
    };

    // 空图失败
    const emptyRes = checkMission(createEmptyGrid(5, 5), levelBounds);
    assert.equal(emptyRes.passed, false);
    assert.equal(emptyRes.reason, 'empty');

    // 踩到障碍格失败
    const blockedGrid = cellsToGrid(5, 5, [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 2],
    ]);
    const blockedRes = checkMission(blockedGrid, levelBounds);
    assert.equal(blockedRes.passed, false);
    assert.equal(blockedRes.blockedOk, false);
    assert.equal(blockedRes.reason, 'blocked');

    // 缺少固定地基失败
    const noPresetGrid = cellsToGrid(5, 5, [
      [3, 1],
      [3, 2],
      [4, 1],
      [4, 2],
    ]);
    const presetRes = checkMission(noPresetGrid, levelBounds);
    assert.equal(presetRes.passed, false);
    assert.equal(presetRes.presetOk, false);
    assert.equal(presetRes.reason, 'preset');

    // 不连通失败
    const disconnGrid = cellsToGrid(5, 5, [
      [2, 2],
      [2, 3],
      [4, 1],
      [4, 2],
    ]);
    const disconnRes = checkMission(disconnGrid, levelBounds);
    assert.equal(disconnRes.passed, false);
    assert.equal(disconnRes.connectedOk, false);
    assert.equal(disconnRes.reason, 'disconnected');

    // 2x2 正方形（面积 4，周长 8，含 [2,2]，避开 [0,0]）-> 在 minPerimeter=8..maxPerimeter=10 内，通过！
    const passSq = cellsToGrid(5, 5, [
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
    ]);
    const passRes = checkMission(passSq, levelBounds);
    assert.equal(passRes.passed, true);
    assert.equal(passRes.reason, 'ok');

    // 若要求 minPerimeter=10，则 2x2 (周长 8) 不通过，1x4 (周长 10) 通过
    const minPOnly = { ...levelBounds, minPerimeter: 10, maxPerimeter: 10 };
    const failMinP = checkMission(passSq, minPOnly);
    assert.equal(failMinP.passed, false);
    assert.equal(failMinP.reason, 'perimeter');

    const strip4 = cellsToGrid(5, 5, [
      [2, 1],
      [2, 2],
      [2, 3],
      [2, 4],
    ]);
    const passMinP = checkMission(strip4, minPOnly);
    assert.equal(passMinP.passed, true);
    assert.equal(passMinP.perimeter, 10);

    // 若超出 maxPerimeter
    const maxPFailLevel = { rows: 5, cols: 5, targetArea: 4, maxPerimeter: 8, preset: [[2, 2]] };
    const failMaxP = checkMission(strip4, maxPFailLevel);
    assert.equal(failMaxP.passed, false);
    assert.equal(failMaxP.reason, 'perimeter');
  });

  await t.test('calculates stars and sanitizes persisted progress safely', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);
    assert.equal(calculateStars(-1, 0), 3);

    assert.deepEqual(
      sanitizeProgress(
        {
          1: 3,
          2: '2',
          3: 9,
          4: 0,
          5: -2,
          0: 3,
          17: 3,
          bad: 2,
          6: 'abc',
        },
        16,
      ),
      { 1: 3, 2: 2, 3: 3 },
    );
    assert.deepEqual(sanitizeProgress(null, 16), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 16), {});
  });

  await t.test('all 16 authored levels across 4 chapters are well-formed and sampleSolutions pass checkMission()', () => {
    assert.equal(CHAPTERS.length, 4);
    assert.equal(LEVELS.length, 16);

    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      assert.equal(lv.id, i + 1, `Level index ${i} should have id ${i + 1}`);
      assert.ok(Array.isArray(lv.sampleSolution) && lv.sampleSolution.length > 0, `Level ${lv.id} needs sampleSolution`);

      // 检查所有解格均在网格边界内且无重复
      const seen = new Set();
      for (const [r, c] of lv.sampleSolution) {
        assert.ok(r >= 0 && r < lv.rows && c >= 0 && c < lv.cols, `Level ${lv.id} cell [${r},${c}] out of bounds`);
        const k = `${r},${c}`;
        assert.ok(!seen.has(k), `Level ${lv.id} duplicate cell [${r},${c}]`);
        seen.add(k);
      }

      const grid = cellsToGrid(lv.rows, lv.cols, lv.sampleSolution);
      const res = checkMission(grid, lv);
      assert.equal(
        res.passed,
        true,
        `Level ${lv.id} (${lv.title}) sampleSolution failed: reason=${res.reason}, area=${res.area}, perimeter=${res.perimeter}, msg=${res.message}`,
      );
      assert.equal(res.isConnected, true, `Level ${lv.id} sampleSolution must be 4-connected`);
      assert.equal(res.blockedOk, true, `Level ${lv.id} sampleSolution must avoid blocked cells`);
      assert.equal(res.presetOk, true, `Level ${lv.id} sampleSolution must include preset cells`);
    }

    // 校验第 3 篇章经典奥数对比数值与第 15 关回字内洞
    const lv9 = checkMission(cellsToGrid(LEVELS[8].rows, LEVELS[8].cols, LEVELS[8].sampleSolution), LEVELS[8]);
    const lv10 = checkMission(cellsToGrid(LEVELS[9].rows, LEVELS[9].cols, LEVELS[9].sampleSolution), LEVELS[9]);
    assert.equal(lv9.area, 6);
    assert.equal(lv9.perimeter, 10);
    assert.equal(lv10.area, 6);
    assert.equal(lv10.perimeter, 14);

    const lv11 = checkMission(cellsToGrid(LEVELS[10].rows, LEVELS[10].cols, LEVELS[10].sampleSolution), LEVELS[10]);
    const lv12 = checkMission(cellsToGrid(LEVELS[11].rows, LEVELS[11].cols, LEVELS[11].sampleSolution), LEVELS[11]);
    assert.equal(lv11.perimeter, 12);
    assert.equal(lv11.area, 9);
    assert.equal(lv12.perimeter, 12);
    assert.equal(lv12.area, 5);

    const lv15 = checkMission(cellsToGrid(LEVELS[14].rows, LEVELS[14].cols, LEVELS[14].sampleSolution), LEVELS[14]);
    assert.equal(lv15.area, 8);
    assert.equal(lv15.perimeter, 16);
  });

  await t.test('voice-map exports valid VOICE_MAP stub and 10–12 kid-friendly Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(
      VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12,
      `expected 10-12 voice scripts, got ${VOICE_SCRIPTS.length}`,
    );
    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.equal(typeof item.key, 'string');
      assert.ok(item.key.length > 0);
      assert.ok(!keys.has(item.key), `duplicate voice script key: ${item.key}`);
      keys.add(item.key);
      assert.equal(typeof item.text, 'string');
      assert.ok(item.text.trim().length >= 6);
    }
  });
});
