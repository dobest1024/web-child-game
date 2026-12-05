import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCube,
  rollCube,
  checkOppositePair,
  sanitizeProgress,
} from '../engine.js';
import { CUBE_LEVELS } from '../levels.js';

test('cube-unfold engine: 3D cube rolling mechanics', () => {
  let cube = createCube({ top: 1, bottom: 6, front: 2, back: 5, left: 3, right: 4 });

  // Roll North: front becomes bottom, top becomes back, etc.
  cube = rollCube(cube, 'N');
  assert.equal(cube.top, 2);
  assert.equal(cube.bottom, 5);

  // Roll South back to initial
  cube = rollCube(cube, 'S');
  assert.equal(cube.top, 1);
  assert.equal(cube.bottom, 6);

  // Roll East: left becomes bottom, top becomes right, etc.
  cube = rollCube(cube, 'E');
  assert.equal(cube.top, 3);
  assert.equal(cube.bottom, 4);

  // Roll West back to initial
  cube = rollCube(cube, 'W');
  assert.equal(cube.top, 1);
  assert.equal(cube.bottom, 6);
});

test('cube-unfold engine: checkOppositePair', () => {
  const pairs = [
    ['A', 'C'],
    ['B', 'D'],
    ['U', 'D2'],
  ];

  assert.equal(checkOppositePair(pairs, 'A', 'C'), true);
  assert.equal(checkOppositePair(pairs, 'C', 'A'), true);
  assert.equal(checkOppositePair(pairs, 'A', 'B'), false);
  assert.equal(checkOppositePair(pairs, 'U', 'D2'), true);
});

test('cube-unfold levels: all 12 levels are valid', () => {
  assert.equal(CUBE_LEVELS.length, 12);
  CUBE_LEVELS.forEach((lvl) => {
    assert.ok(lvl.id >= 1 && lvl.id <= 12);
    if (lvl.type === 'net') {
      assert.equal(lvl.faces.length, 6);
      assert.ok(lvl.correctAnswer);
      assert.ok(lvl.oppositePairs.length === 3);
    } else {
      assert.ok(lvl.gridSize >= 3);
      assert.ok(lvl.targetTop);
      assert.ok(lvl.start && lvl.end);
    }
  });
});

// Independently fold each adjacent square 90 degrees in 3D.
function foldNet(faces) {
  const negative = (v) => v.map((n) => -n);
  const orientations = new Map([[faces[0].id, { n: [0, 0, 1], r: [1, 0, 0], d: [0, 1, 0] }]]);
  const queue = [faces[0]];
  while (queue.length) {
    const face = queue.shift();
    const { n, r, d } = orientations.get(face.id);
    for (const [dr, dc, next] of [
      [0, 1, { n: r, r: negative(n), d }],
      [0, -1, { n: negative(r), r: n, d }],
      [1, 0, { n: d, r, d: negative(n) }],
      [-1, 0, { n: negative(d), r, d: n }],
    ]) {
      const neighbor = faces.find((f) => f.r === face.r + dr && f.c === face.c + dc);
      if (!neighbor) continue;
      if (orientations.has(neighbor.id)) {
        const actual = orientations.get(neighbor.id);
        for (const axis of ['n', 'r', 'd'])
          assert.ok(actual[axis].every((v, i) => v === next[axis][i]), 'folds must be consistent');
      } else {
        orientations.set(neighbor.id, next);
        queue.push(neighbor);
      }
    }
  }
  assert.equal(orientations.size, 6, 'all faces must be connected');
  assert.equal(new Set([...orientations.values()].map((o) => o.n.join(','))).size, 6, 'faces must not overlap');
  return orientations;
}

for (const level of CUBE_LEVELS.filter((l) => l.type === 'net')) {
  test(`cube-unfold level ${level.id}: valid cube net with correct and selectable answer`, () => {
    const folded = foldNet(level.faces);
    for (const [a, b] of level.oppositePairs) {
      assert.ok(folded.get(a).n.every((v, i) => v === -folded.get(b).n[i]), `${a} and ${b} must be opposite`);
    }
    if (level.answerOptions) {
      assert.ok(level.answerOptions.includes(level.correctAnswer));
      const partner = level.oppositePairs.find((pair) => pair.includes(level.targetQuestionFace))
        .find((face) => face !== level.targetQuestionFace);
      assert.equal(Number(partner) + Number(level.correctAnswer), 7);
    } else {
      assert.ok(level.faces.some((face) => face.label === level.correctAnswer && face.label !== level.targetQuestionFace));
      assert.ok(checkOppositePair(level.oppositePairs, level.targetQuestionFace, level.correctAnswer));
    }
  });
}

for (const level of CUBE_LEVELS.filter((l) => l.type === 'roll')) {
  test(`cube-unfold level ${level.id}: target reachable in the advertised minimum rolls`, () => {
    const queue = [{ ...level.start, cube: level.initialCube, steps: 0 }];
    const seen = new Set();
    let solution;
    while (queue.length) {
      const state = queue.shift();
      const key = `${state.r},${state.c},${Object.values(state.cube).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (state.r === level.end.r && state.c === level.end.c && state.cube.top === level.targetTop) {
        solution = state.steps;
        break;
      }
      for (const [dir, dr, dc] of [['N', -1, 0], ['S', 1, 0], ['E', 0, 1], ['W', 0, -1]]) {
        const r = state.r + dr, c = state.c + dc;
        if (r >= 0 && c >= 0 && r < level.gridSize && c < level.gridSize)
          queue.push({ r, c, cube: rollCube(state.cube, dir), steps: state.steps + 1 });
      }
    }
    assert.equal(solution, level.minRolls);
  });
}
