import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BENCH_TYPES,
  CAGE_ARCHETYPES,
  TREE_TOPOLOGIES,
  TREE_SCENE_THEMES,
  MOTION_MODES,
  computeCageModel,
  computeCageSwapSeries,
  computeTreeModel,
  computeTreeComparisonSeries,
  computeMotionModel,
  computeMotionChartSeries,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PREDICTIONS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(__dirname, '..');

test('1. BENCH_TYPES and archetypes expose all 3 interactive math benches and 4 variations each', () => {
  assert.ok(BENCH_TYPES.cage && BENCH_TYPES.tree && BENCH_TYPES.motion);
  assert.deepEqual(Object.keys(CAGE_ARCHETYPES), ['farm', 'tricycle', 'coin', 'squirrel']);
  assert.deepEqual(Object.keys(TREE_TOPOLOGIES), ['both', 'one', 'none', 'ring']);
  assert.deepEqual(Object.keys(TREE_SCENE_THEMES), ['road', 'wood', 'stairs']);
  assert.deepEqual(Object.keys(MOTION_MODES), ['meet', 'chase', 'ring', 'bridge']);
});

test('2. Chicken-rabbit Magic Whistle lifts 1 then 2 legs so chickens sit (0 ground legs) and bunnies stand on 2', () => {
  const step0 = computeCageModel({ archetype: 'farm', totalHeads: 8, countB: 3, whistleStep: 0, targetLegs: 22 });
  assert.equal(step0.countA, 5);
  assert.equal(step0.countB, 3);
  assert.equal(step0.currentTotal, 22);
  assert.equal(step0.groundCurrent, 22);
  assert.equal(step0.aSitting, false);
  assert.equal(step0.matchesTarget, true);
  assert.equal(step0.solvedCountB, 3);
  assert.equal(step0.solvedCountA, 5);

  const step1 = computeCageModel({ archetype: 'farm', totalHeads: 8, countB: 3, whistleStep: 1, targetLegs: 22 });
  assert.equal(step1.liftedTotal, 8);
  assert.equal(step1.groundCurrent, 14);
  assert.equal(step1.remPerA, 1);
  assert.equal(step1.remPerB, 3);
  assert.equal(step1.aSitting, false);

  const step2 = computeCageModel({ archetype: 'farm', totalHeads: 8, countB: 3, whistleStep: 2, targetLegs: 22 });
  assert.equal(step2.liftedTotal, 16);
  assert.equal(step2.groundCurrent, 6);
  assert.equal(step2.targetGround, 6);
  assert.equal(step2.remPerA, 0);
  assert.equal(step2.remPerB, 2);
  assert.equal(step2.aSitting, true);

  const chicks = step2.entities.filter((e) => e.kind === 'A');
  const bunnies = step2.entities.filter((e) => e.kind === 'B');
  assert.equal(chicks.length, 5);
  assert.equal(bunnies.length, 3);
  assert.ok(chicks.every((c) => c.sitting && c.groundLegs === 0));
  assert.ok(bunnies.every((b) => !b.sitting && b.groundLegs === 2));
});

test('3. Assumption swap math works across tricycle/car, 2c/5c coins, and rainy/sunny pinecone variations', () => {
  const tri = computeCageModel({ archetype: 'tricycle', totalHeads: 10, countB: 6, whistleStep: 3, targetLegs: 36 });
  assert.equal(tri.diffPerSwap, 1);
  assert.equal(tri.currentTotal, 36);
  assert.equal(tri.aSitting, true);
  assert.equal(tri.groundCurrent, 6);
  assert.equal(tri.matchesTarget, true);

  const coin = computeCageModel({ archetype: 'coin', totalHeads: 9, countB: 5, whistleStep: 2, targetLegs: 33 });
  assert.equal(coin.diffPerSwap, 3);
  assert.equal(coin.currentTotal, 33);
  assert.equal(coin.groundCurrent, 15);
  assert.equal(coin.matchesTarget, true);

  const sq = computeCageModel({ archetype: 'squirrel', totalHeads: 7, countB: 4, whistleStep: 3, targetLegs: 33 });
  assert.equal(sq.diffPerSwap, 3);
  assert.equal(sq.currentTotal, 33);
  assert.equal(sq.groundCurrent, 12);
  assert.equal(sq.matchesTarget, true);
});

test('4. computeCageSwapSeries generates exact linear slope points for LiveChart', () => {
  const series = computeCageSwapSeries('farm', 8, 22);
  assert.equal(series.swapPoints.length, 9);
  assert.equal(series.targetPoints.length, 9);
  assert.deepEqual(series.swapPoints[0], { x: 0, y: 16 });
  assert.deepEqual(series.swapPoints[3], { x: 3, y: 22 });
  assert.deepEqual(series.swapPoints[8], { x: 8, y: 32 });
});

test('5. Tree-planting interval engine models all 4 topologies (both +1, one =, none -1, ring =)', () => {
  const both = computeTreeModel({ topology: 'both', totalLength: 20, spacing: 4, sceneTheme: 'road' });
  assert.equal(both.intervals, 5);
  assert.equal(both.trees, 6);
  assert.equal(both.offsetDelta, 1);
  assert.deepEqual(both.positions, [0, 4, 8, 12, 16, 20]);

  const one = computeTreeModel({ topology: 'one', totalLength: 20, spacing: 4, sceneTheme: 'road' });
  assert.equal(one.intervals, 5);
  assert.equal(one.trees, 5);
  assert.equal(one.offsetDelta, 0);

  const none = computeTreeModel({ topology: 'none', totalLength: 20, spacing: 4, sceneTheme: 'road' });
  assert.equal(none.intervals, 5);
  assert.equal(none.trees, 4);
  assert.equal(none.offsetDelta, -1);
  assert.deepEqual(none.positions, [4, 8, 12, 16]);

  const ring = computeTreeModel({ topology: 'ring', totalLength: 30, spacing: 5, sceneTheme: 'road' });
  assert.equal(ring.intervals, 6);
  assert.equal(ring.trees, 6);
  assert.equal(ring.offsetDelta, 0);
});

test('6. Wood-sawing and stair-climbing interval traps enforce cuts = segments - 1 and flights = floor - 1', () => {
  const wood = computeTreeModel({ topology: 'none', totalLength: 15, spacing: 3, sceneTheme: 'wood' });
  assert.equal(wood.intervals, 5);
  assert.equal(wood.trees, 4);
  assert.equal(wood.offsetDelta, -1);

  const stairs = computeTreeModel({ sceneTheme: 'stairs', targetFloor: 5, spacing: 16 });
  assert.equal(stairs.intervals, 4);
  assert.equal(stairs.trees, 5);
  assert.equal(stairs.totalLength, 64);

  const rem = computeTreeModel({ topology: 'both', totalLength: 22, spacing: 5, sceneTheme: 'road' });
  assert.equal(rem.intervals, 4);
  assert.equal(rem.remainder, 2);
  assert.equal(rem.exactDivision, false);

  const cmp = computeTreeComparisonSeries(6);
  assert.equal(cmp.bothPts[4].y - cmp.equalPts[4].y, 1);
  assert.equal(cmp.equalPts[4].y - cmp.nonePts[4].y, 1);
});

test('7. Meet kinematics computes sum-of-speeds segment stacking and exact meeting time', () => {
  const mid = computeMotionModel({ motionMode: 'meet', distance: 450, speedA: 50, speedB: 40, elapsed: 2 });
  assert.equal(mid.effectiveSpeed, 90);
  assert.equal(mid.targetTime, 5);
  assert.equal(mid.distA, 100);
  assert.equal(mid.distB, 80);
  assert.equal(mid.remainingGap, 270);
  assert.equal(mid.completed, false);

  const end = computeMotionModel({ motionMode: 'meet', distance: 450, speedA: 50, speedB: 40, elapsed: 5 });
  assert.equal(end.completed, true);
  assert.equal(end.distA, 250);
  assert.equal(end.distB, 200);
  assert.equal(end.posA, end.posB);
  assert.equal(end.remainingGap, 0);
});

test('8. Chase kinematics computes difference-of-speeds catchup and handles impossible chase (vA <= vB)', () => {
  const chaseEnd = computeMotionModel({ motionMode: 'chase', distance: 48, speedA: 15, speedB: 9, elapsed: 8 });
  assert.equal(chaseEnd.canComplete, true);
  assert.equal(chaseEnd.targetTime, 8);
  assert.equal(chaseEnd.distA, 120);
  assert.equal(chaseEnd.distB, 72);
  assert.equal(chaseEnd.posA, chaseEnd.posB);
  assert.equal(chaseEnd.completed, true);

  const impossible = computeMotionModel({ motionMode: 'chase', distance: 48, speedA: 8, speedB: 10, elapsed: 10 });
  assert.equal(impossible.canComplete, false);
  assert.equal(impossible.completed, false);
  assert.ok(impossible.remainingGap > 48);
});

test('9. Ring track models both opposite-direction meeting and same-direction lapping (+1 circumference)', () => {
  const opp = computeMotionModel({ motionMode: 'ring', ringDir: 'opposite', distance: 120, speedA: 18, speedB: 12, elapsed: 4 });
  assert.equal(opp.targetTime, 4);
  assert.equal(opp.completed, true);
  assert.equal(opp.distA + opp.distB, 120);

  const lap = computeMotionModel({ motionMode: 'ring', ringDir: 'same', distance: 120, speedA: 18, speedB: 6, elapsed: 10 });
  assert.equal(lap.targetTime, 10);
  assert.equal(lap.completed, true);
  assert.equal(lap.distA - lap.distB, 120);
});

test('10. Bridge train kinematics proves total distance = bridge length + train length and s-t lines intersect', () => {
  const at6 = computeMotionModel({ motionMode: 'bridge', distance: 240, trainLength: 120, speedA: 40, elapsed: 6 });
  assert.equal(at6.nosePos, 240);
  assert.equal(at6.tailPos, 120);
  assert.equal(at6.noseReachedEnd, true);
  assert.equal(at6.completed, false);

  const at9 = computeMotionModel({ motionMode: 'bridge', distance: 240, trainLength: 120, speedA: 40, elapsed: 9 });
  assert.equal(at9.totalTargetDist, 360);
  assert.equal(at9.targetTime, 9);
  assert.equal(at9.nosePos, 360);
  assert.equal(at9.tailPos, 240);
  assert.equal(at9.completed, true);

  const meetModel = computeMotionModel({ motionMode: 'meet', distance: 450, speedA: 50, speedB: 40, elapsed: 2 });
  const chart = computeMotionChartSeries(meetModel);
  const lastA = chart.seriesA[chart.seriesA.length - 1];
  const lastB = chart.seriesB[chart.seriesB.length - 1];
  assert.equal(lastA.x, 5);
  assert.equal(lastA.y, lastB.y);
});

test('11. All 12 progressive missions across 3 chapters fail initialState, pass sampleSolution, and reject wrong choices', () => {
  assert.equal(CHAPTERS.length, 3);
  assert.equal(LEVELS.length, 12);

  const seenIds = new Set();
  for (const lv of LEVELS) {
    assert.ok(!seenIds.has(lv.id), `Duplicate level id ${lv.id}`);
    seenIds.add(lv.id);
    assert.ok(lv.question && lv.question.length >= 15);
    assert.ok(lv.hint && lv.hint.length >= 12);
    assert.ok(lv.scienceCard?.title && lv.scienceCard?.body && lv.scienceCard?.formula);
    assert.ok(POE_PREDICTIONS[lv.id], `Missing POE prediction for level ${lv.id}`);

    const initEval = evaluateMission(lv.initialState, lv);
    assert.equal(initEval.passed, false, `Level ${lv.id} (${lv.title}) must fail at initialState`);

    const solEval = evaluateMission(lv.sampleSolution, lv);
    assert.equal(solEval.passed, true, `Level ${lv.id} (${lv.title}) failed sampleSolution: ${solEval.feedback}`);

    if (lv.goal.requiredChoice) {
      const noChoice = evaluateMission({ ...lv.sampleSolution, selectedChoice: '' }, lv);
      assert.equal(noChoice.passed, false);
      assert.equal(noChoice.reason, 'choiceMissing');

      const wrongOpt = lv.choices.find((c) => c.id !== lv.goal.requiredChoice);
      assert.ok(wrongOpt, `Level ${lv.id} must include distractor choices`);
      const badChoice = evaluateMission({ ...lv.sampleSolution, selectedChoice: wrongOpt.id }, lv);
      assert.equal(badChoice.passed, false);
      assert.equal(badChoice.reason, 'choiceWrong');
    }
  }
});

test('12. Zero answer spoilers in all 12 mission question texts', () => {
  assert.doesNotMatch(LEVELS[0].question, /3\s*只.*兔|5\s*只.*鸡/);
  assert.doesNotMatch(LEVELS[1].question, /6\s*辆|4\s*辆/);
  assert.doesNotMatch(LEVELS[2].question, /5\s*枚|4\s*枚/);
  assert.doesNotMatch(LEVELS[3].question, /4\s*天|3\s*天/);
  assert.doesNotMatch(LEVELS[4].question, /6\s*棵|5\s*段/);
  assert.doesNotMatch(LEVELS[5].question, /6\s*棵/);
  assert.doesNotMatch(LEVELS[6].question, /4\s*次|16\s*分钟/);
  assert.doesNotMatch(LEVELS[7].question, /4\s*层|64\s*级/);
  assert.doesNotMatch(LEVELS[8].question, /5\s*秒|90\s*米/);
  assert.doesNotMatch(LEVELS[9].question, /8\s*秒|6\s*米/);
  assert.doesNotMatch(LEVELS[10].question, /10\s*秒|12\s*米/);
  assert.doesNotMatch(LEVELS[11].question, /9\s*秒|360\s*米/);
});

test('13. Sandbox mode and presets cover all 3 modeling benches', () => {
  assert.equal(SANDBOX_MODE.isSandbox, true);
  assert.ok(Array.isArray(SANDBOX_MODE.presets) && SANDBOX_MODE.presets.length >= 5);
  const benchesInPresets = new Set(SANDBOX_MODE.presets.map((p) => p.state.bench));
  assert.ok(benchesInPresets.has('cage'));
  assert.ok(benchesInPresets.has('tree'));
  assert.ok(benchesInPresets.has('motion'));
  assert.equal(evaluateMission(SANDBOX_MODE.initialState, SANDBOX_MODE).passed, false);
});

test('14. calculateStars and sanitizeProgress enforce strict rating and storage bounds', () => {
  assert.equal(calculateStars(0, 0), 3);
  assert.equal(calculateStars(1, 0), 2);
  assert.equal(calculateStars(0, 1), 2);
  assert.equal(calculateStars(1, 1), 2);
  assert.equal(calculateStars(2, 0), 1);
  assert.equal(calculateStars(0, 2), 1);

  const cleaned = sanitizeProgress({
    1: 3,
    5: '2',
    12: 9,
    0: 3,
    13: 2,
    bad: 3,
    7: 0,
    8: -1,
  }, 12);
  assert.deepEqual(cleaned, { 1: 3, 5: 2, 12: 3 });
  assert.deepEqual(sanitizeProgress(null, 12), {});
  assert.deepEqual(sanitizeProgress([1, 2], 12), {});
});

test('15. All 12 Neural TTS voiceover MP3s exist on disk (>1KB), zero .raw.mp3 leftovers, and CREDITS.txt exists', () => {
  assert.equal(VOICE_SCRIPTS.length, 12);
  assert.equal(Object.keys(VOICE_MAP).length, 12);

  const voiceDir = path.join(GAME_ROOT, 'audio', 'voice');
  const filesOnDisk = fs.readdirSync(voiceDir);
  assert.equal(filesOnDisk.filter((f) => f.endsWith('.mp3')).length, 12);
  assert.ok(!filesOnDisk.some((f) => f.endsWith('.raw.mp3')), 'Found leftover .raw.mp3 temporary file');

  for (const script of VOICE_SCRIPTS) {
    const rel = VOICE_MAP[script.key];
    assert.ok(rel, `VOICE_MAP missing key ${script.key}`);
    const fullPath = path.join(GAME_ROOT, rel);
    assert.ok(fs.existsSync(fullPath), `Missing MP3 file: ${rel}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 1024, `MP3 file ${rel} is too small (${stat.size} bytes)`);
  }

  const creditsPath = path.join(GAME_ROOT, 'audio', 'CREDITS.txt');
  assert.ok(fs.existsSync(creditsPath), 'Missing audio/CREDITS.txt');
  assert.match(fs.readFileSync(creditsPath, 'utf8'), /XiaoyiNeural/);
});

test('16. HTML/CSS/JS conform to repo standards (bench theme, lab-kit integration, back link, zero external URLs)', () => {
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(GAME_ROOT, 'style.css'), 'utf8');
  const gameJs = fs.readFileSync(path.join(GAME_ROOT, 'game.js'), 'utf8');

  assert.match(html, /data-lab-theme="bench"/);
  assert.match(html, /<a\s+href="\/"\s+target="_top"/);
  assert.match(html, /\/portal\/lab-kit\/lab-kit\.css/);
  assert.match(css, /overscroll-behavior:\s*none/);
  assert.match(gameJs, /\/portal\/lab-kit\/lab-kit\.js/);
  assert.match(gameJs, /MTH-01/);
  assert.match(gameJs, /＋ 记录本组推演/);

  for (const filename of ['index.html', 'style.css', 'engine.js', 'levels.js', 'audio.js', 'voice-map.js', 'game.js']) {
    const content = fs.readFileSync(path.join(GAME_ROOT, filename), 'utf8');
    assert.doesNotMatch(content, /https?:\/\//i, `${filename} must not reference external URLs/CDNs`);
  }
});
