import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_WIDTH,
  MAP_HEIGHT,
  CONTINENTS,
  OCEANS,
  ALL_REGIONS,
  getRegionById,
  pointInPolygon,
  hitTestRegion,
  evaluateAnswer,
  buildVoyageSegments,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('World Atlas Engine', async (t) => {
  await t.test('pointInPolygon handles convex, concave, outside, and invalid polygons', () => {
    const square = [[10, 10], [50, 10], [50, 50], [10, 50]];
    assert.equal(pointInPolygon(30, 30, square), true);
    assert.equal(pointInPolygon(5, 30, square), false);
    assert.equal(pointInPolygon(55, 55, square), false);

    // 凹多边形（C字形）
    const concave = [[0, 0], [100, 0], [100, 30], [30, 30], [30, 70], [100, 70], [100, 100], [0, 100]];
    assert.equal(pointInPolygon(15, 50, concave), true);
    assert.equal(pointInPolygon(60, 50, concave), false);

    // 非法输入保护
    assert.equal(pointInPolygon(NaN, 10, square), false);
    assert.equal(pointInPolygon(10, 10, []), false);
    assert.equal(pointInPolygon(10, 10, null), false);
  });

  await t.test('all 7 continents and 4 oceans are defined with complete geography metadata', () => {
    assert.equal(CONTINENTS.length, 7);
    assert.equal(OCEANS.length, 4);
    assert.equal(ALL_REGIONS.length, 11);

    const areaRanks = CONTINENTS.map((c) => c.areaRank).sort((a, b) => a - b);
    assert.deepEqual(areaRanks, [1, 2, 3, 4, 5, 6, 7]);

    const pacific = getRegionById('pacific');
    assert.ok(pacific, 'Pacific ocean should exist');
    assert.ok(pacific.anchors.length >= 2, 'Pacific should have both west and east map edge anchors');
    assert.ok(pacific.anchors[0][0] < 200, 'Pacific west anchor should be near west edge');
    assert.ok(pacific.anchors[1][0] > 750, 'Pacific east anchor should be near east edge');
  });

  await t.test('every continent centroid hit-tests back to its own continent', () => {
    for (const c of CONTINENTS) {
      const [cx, cy] = c.centroid;
      assert.ok(cx >= 0 && cx <= MAP_WIDTH && cy >= 0 && cy <= MAP_HEIGHT, `${c.id} centroid in bounds`);
      assert.equal(
        pointInPolygon(cx, cy, c.polygon),
        true,
        `${c.id} centroid [${cx},${cy}] must lie inside its primary polygon`,
      );
      const hit = hitTestRegion(cx, cy);
      assert.ok(hit, `${c.id} centroid should hit a region`);
      assert.equal(hit.id, c.id, `${c.id} centroid hit-tested to ${hit.id} instead of ${c.id}`);
      assert.equal(hit.type, 'continent');
    }
  });

  await t.test('every ocean anchor (including both Pacific edges) hit-tests back to its own ocean', () => {
    for (const o of OCEANS) {
      for (const [ax, ay] of o.anchors) {
        assert.ok(ax >= 0 && ax <= MAP_WIDTH && ay >= 0 && ay <= MAP_HEIGHT, `${o.id} anchor in bounds`);
        const hit = hitTestRegion(ax, ay);
        assert.ok(hit, `${o.id} anchor [${ax},${ay}] should hit a region`);
        assert.equal(hit.id, o.id, `${o.id} anchor [${ax},${ay}] hit-tested to ${hit.id} instead of ${o.id}`);
        assert.equal(hit.type, 'ocean');
      }
    }

    // 越界坐标返回 null
    assert.equal(hitTestRegion(-5, 100), null);
    assert.equal(hitTestRegion(MAP_WIDTH + 5, 100), null);
    assert.equal(hitTestRegion(100, -1), null);
    assert.equal(hitTestRegion(100, MAP_HEIGHT + 1), null);
  });

  await t.test('continents never overlap and map interior has zero dead-zone holes', () => {
    for (let x = 3; x < MAP_WIDTH; x += 6) {
      for (let y = 3; y < MAP_HEIGHT; y += 6) {
        const landHits = CONTINENTS.filter((c) => c.polygons.some((p) => pointInPolygon(x, y, p)));
        assert.ok(landHits.length <= 1, `Overlap at [${x},${y}]: ${landHits.map((c) => c.id).join(',')}`);
        const hit = hitTestRegion(x, y);
        assert.ok(hit, `Unexpected null dead-zone at [${x},${y}]`);
      }
    }
  });

  await t.test('evaluateAnswer validates findRegion, matchItem, and voyageRoute missions cleanly', () => {
    // 1. findRegion
    const findLvl = { type: 'findRegion', targetIds: ['asia'] };
    assert.deepEqual(
      { correct: evaluateAnswer(findLvl, 'asia').correct, complete: evaluateAnswer(findLvl, 'asia').complete },
      { correct: true, complete: true },
    );
    assert.equal(evaluateAnswer(findLvl, 'europe').correct, false);
    assert.equal(evaluateAnswer(findLvl, '').correct, false);

    // 2. matchItem
    const matchLvl = { type: 'matchItem', targetIds: ['oceania'] };
    assert.equal(evaluateAnswer(matchLvl, 'oceania').complete, true);
    assert.equal(evaluateAnswer(matchLvl, ['oceania']).complete, true);
    assert.equal(evaluateAnswer(matchLvl, 'africa').correct, false);

    // 3. voyageRoute
    const voyageLvl = { type: 'voyageRoute', route: ['asia', 'pacific', 'north_america'] };
    const step1 = evaluateAnswer(voyageLvl, ['asia']);
    assert.equal(step1.correct, true);
    assert.equal(step1.complete, false);
    assert.equal(step1.nextExpected, 'pacific');

    const step2 = evaluateAnswer(voyageLvl, ['asia', 'pacific']);
    assert.equal(step2.correct, true);
    assert.equal(step2.complete, false);
    assert.equal(step2.nextExpected, 'north_america');

    const done = evaluateAnswer(voyageLvl, ['asia', 'pacific', 'north_america']);
    assert.equal(done.correct, true);
    assert.equal(done.complete, true);
    assert.equal(done.reason, 'voyage_complete');

    const wrongMid = evaluateAnswer(voyageLvl, ['asia', 'atlantic']);
    assert.equal(wrongMid.correct, false);
    assert.equal(wrongMid.stepIndex, 1);
    assert.equal(wrongMid.expectedStep, 'pacific');
    assert.equal(wrongMid.actualStep, 'atlantic');

    const tooMany = evaluateAnswer(voyageLvl, ['asia', 'pacific', 'north_america', 'europe']);
    assert.equal(tooMany.correct, false);
    assert.equal(tooMany.reason, 'too_many_steps');
  });

  await t.test('buildVoyageSegments wraps cleanly across map edges for trans-Pacific voyages', () => {
    const transPacific = buildVoyageSegments(['asia', 'pacific', 'north_america']);
    assert.equal(transPacific.length, 2, 'Trans-Pacific route should split across east/west map edge');
    assert.equal(transPacific[0][transPacific[0].length - 1][0], MAP_WIDTH);
    assert.equal(transPacific[1][0][0], 0);

    const atlanticRoute = buildVoyageSegments(['europe', 'atlantic', 'south_america']);
    assert.equal(atlanticRoute.length, 1, 'Trans-Atlantic route should be one continuous polyline');
    assert.equal(atlanticRoute[0].length, 3);
  });

  await t.test('calculateStars and sanitizeProgress handle edge cases properly', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);

    const sanitized = sanitizeProgress({
      1: 3,
      2: '2',
      3: 9,
      4: 0,
      5: -2,
      0: 3,
      17: 3,
      bad: 2,
      6: 'abc',
    }, 16);
    assert.deepEqual(sanitized, { 1: 3, 2: 2, 3: 3 });
    assert.deepEqual(sanitizeProgress(null, 16), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 16), {});
  });

  await t.test('all 16 levels across 3 chapters reference valid regions and solve cleanly via hitTestRegion', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 16);

    const seenIds = new Set();
    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      assert.equal(lv.id, i + 1, `Level index ${i} should have sequential id ${i + 1}`);
      assert.ok(!seenIds.has(lv.id));
      seenIds.add(lv.id);
      assert.ok(lv.question && lv.hint && lv.cardTitle && lv.cardSummary, `Level ${lv.id} missing text`);
      assert.ok(Array.isArray(lv.cardFacts) && lv.cardFacts.length >= 2, `Level ${lv.id} needs cardFacts`);
      assert.ok(getRegionById(lv.cardRegionId), `Level ${lv.id} cardRegionId must exist`);

      if (lv.type === 'findRegion' || lv.type === 'matchItem') {
        assert.ok(Array.isArray(lv.targetIds) && lv.targetIds.length >= 1, `Level ${lv.id} targetIds invalid`);
        if (lv.type === 'matchItem') {
          assert.ok(lv.item && lv.item.name && lv.item.emoji, `Level ${lv.id} matchItem missing item metadata`);
        }
        const target = getRegionById(lv.targetIds[0]);
        assert.ok(target, `Level ${lv.id} target ${lv.targetIds[0]} must exist`);
        const [x, y] = target.centroid;
        const hit = hitTestRegion(x, y);
        assert.equal(hit?.id, target.id, `Level ${lv.id} target centroid must hit-test back to itself`);
        const res = evaluateAnswer(lv, hit.id);
        assert.equal(res.correct, true, `Level ${lv.id} should evaluate correct`);
        assert.equal(res.complete, true, `Level ${lv.id} should complete`);
      } else if (lv.type === 'voyageRoute') {
        assert.ok(Array.isArray(lv.route) && lv.route.length >= 2, `Level ${lv.id} route needs >=2 steps`);
        const clicked = [];
        for (let stepIdx = 0; stepIdx < lv.route.length; stepIdx++) {
          const r = getRegionById(lv.route[stepIdx]);
          assert.ok(r, `Level ${lv.id} route step ${lv.route[stepIdx]} must exist`);
          const [x, y] = r.centroid;
          const hit = hitTestRegion(x, y);
          assert.equal(hit?.id, r.id, `Level ${lv.id} route step ${r.id} centroid must hit-test to itself`);
          clicked.push(hit.id);
          const res = evaluateAnswer(lv, clicked);
          assert.equal(res.correct, true, `Level ${lv.id} step ${stepIdx + 1} should be correct`);
          assert.equal(res.complete, stepIdx === lv.route.length - 1);
        }
      } else {
        assert.fail(`Unexpected level type ${lv.type} on level ${lv.id}`);
      }
    }
  });

  await t.test('voice-map exports VOICE_MAP object and 10-12 unique kid-friendly VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null);
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12, `Expected 10-12 scripts, got ${VOICE_SCRIPTS.length}`);
    const keys = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 8);
      assert.ok(!keys.has(item.key), `Duplicate voice key: ${item.key}`);
      keys.add(item.key);
    }
  });
});
