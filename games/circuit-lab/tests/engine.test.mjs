import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getComponentPorts,
  solveCircuit,
  isLevelSolved,
  sanitizeProgress,
} from '../engine.js';
import { CIRCUIT_LEVELS } from '../levels.js';

test('circuit-lab engine: component ports calculation', () => {
  // Battery: rot 1 (+ East, - West)
  const bat = { type: 'battery', rot: 1 };
  assert.deepEqual(getComponentPorts(bat), [1, 3]);

  // Bulb H: [1, 3]
  const bulbH = { type: 'bulb', dir: 'H' };
  assert.deepEqual(getComponentPorts(bulbH), [1, 3]);

  // Switch: open returns [], closed returns [1, 3]
  const swOpen = { type: 'switch', dir: 'H', closed: false };
  assert.deepEqual(getComponentPorts(swOpen), []);
  const swClosed = { type: 'switch', dir: 'H', closed: true };
  assert.deepEqual(getComponentPorts(swClosed), [1, 3]);

  // Wire straight: rot 0 is [0, 2] (V), rot 1 is [1, 3] (H)
  const wireStraight = { type: 'wire', wireType: 'straight', rot: 0 };
  assert.deepEqual(getComponentPorts(wireStraight), [0, 2]);

  // Wire corner: rot 0 is N-E [0, 1]
  const wireCorner = { type: 'wire', wireType: 'corner', rot: 0 };
  assert.deepEqual(getComponentPorts(wireCorner), [0, 1]);
});

test('circuit-lab engine: solving a simple closed circuit', () => {
  // Loop: Battery at (2, 1) rot 0 (+ is North, - is South)
  // (2,1) -> North to (1,1) -> East to (1,2) -> East to (1,3) -> South to (2,3) [bulb] -> South to (3,3) -> West to (3,2) -> West to (3,1) -> North to (2,1)
  const comps = [
    { id: 'bat', type: 'battery', row: 2, col: 1, rot: 0 },
    { id: 'w1', type: 'wire', wireType: 'corner', row: 1, col: 1, rot: 1 }, // E-S (enters S from bat, leaves E)
    { id: 'w2', type: 'wire', wireType: 'straight', row: 1, col: 2, rot: 1 }, // H (enters W, leaves E)
    { id: 'w3', type: 'wire', wireType: 'corner', row: 1, col: 3, rot: 2 }, // S-W (enters W, leaves S)
    { id: 'bulb1', type: 'bulb', row: 2, col: 3, dir: 'V' }, // V [0, 2] (enters N, leaves S)
    { id: 'w4', type: 'wire', wireType: 'corner', row: 3, col: 3, rot: 3 }, // W-N (enters N, leaves W)
    { id: 'w5', type: 'wire', wireType: 'straight', row: 3, col: 2, rot: 1 }, // H (enters E, leaves W)
    { id: 'w6', type: 'wire', wireType: 'corner', row: 3, col: 1, rot: 0 }, // N-E (enters E, leaves N to bat)
  ];

  const res = solveCircuit(comps);
  assert.equal(res.isShortCircuit, false);
  assert.equal(res.poweredItems.has('bulb1'), true);
  assert.equal(isLevelSolved(['bulb1'], res.poweredItems, res.isShortCircuit), true);
});

test('circuit-lab engine: detects short circuit when wire connects battery directly without load', () => {
  // Loop with no load directly connecting battery + and -
  const shortComps = [
    { id: 'bat', type: 'battery', row: 2, col: 1, rot: 0 },
    { id: 'w1', type: 'wire', wireType: 'corner', row: 1, col: 1, rot: 1 }, // E-S
    { id: 'w2', type: 'wire', wireType: 'corner', row: 1, col: 2, rot: 2 }, // S-W
    { id: 'w3', type: 'wire', wireType: 'straight', row: 2, col: 2, rot: 0 }, // V
    { id: 'w4', type: 'wire', wireType: 'corner', row: 3, col: 2, rot: 3 }, // W-N
    { id: 'w5', type: 'wire', wireType: 'corner', row: 3, col: 1, rot: 0 }, // N-E
  ];

  const res = solveCircuit(shortComps);
  assert.equal(res.isShortCircuit, true);
  assert.equal(isLevelSolved(['bulb1'], res.poweredItems, res.isShortCircuit), false);
});

test('circuit-lab levels: all 12 levels have battery and target items', () => {
  assert.equal(CIRCUIT_LEVELS.length, 12);
  CIRCUIT_LEVELS.forEach((lvl) => {
    assert.ok(lvl.id >= 1 && lvl.id <= 12);
    assert.ok(lvl.components.some((c) => c.type === 'battery'));
    assert.ok(lvl.targetItems.length > 0);
  });
});

// Recorded legal rotations; no pieces are moved or added by the solver.
const solutions = {
  1: { w1: 1, w2: 1, w3: 1, w4: 2, w5: 3, w6: 1, w7: 1, w8: 0 },
  2: { w1: 1, w2: 1, w3: 2, w4: 3, w5: 1, w6: 1, w7: 0 },
  3: { w1: 1, w2: 1, w3: 2, w4: 0, w5: 3, w6: 1, w7: 0 },
  4: { return: 0, feed: 3, feed2: 1, left1: 1, right1: 2, branch1: 1, left2: 0, right2: 0, left3: 1, right3: 3, branch3: 1, left4: 0, right4: 0 },
  5: { w1: 1, w2: 2, w3: 2, w4: 3, w5: 1, w6: 0, w7: 0, w8: 0 },
  6: { return: 0, feed: 3, left1: 1, right1: 2, branch1: 1, left2: 0, right2: 0, left3: 1, right3: 3, branch3: 1, left4: 0, right4: 0 },
  7: { w1: 1, w2: 2, w3: 3, w4: 1, w5: 1, w6: 0 },
  8: { w1: 1, w2: 1, w3: 2, w4: 0, w5: 3, w6: 1, w7: 0 },
  9: { cross1: 0, w1: 0, w2: 1, w3: 1, w4: 3, w5: 0, w6: 2, w7: 1, w8: 0, w9: 0, w10: 3, w11: 0 },
  10: { return: 0, feed: 3, feed2: 1, left0: 1, right0: 2, branch0: 1, left1: 0, right1: 0, left2: 1, right2: 3, branch2: 1, left3: 0, right3: 0, left4: 1, right4: 3, branch4: 1 },
  11: { w1: 1, w2: 1, w3: 3, w4: 0, w5: 2, w6: 1 },
  12: { return: 0, feed: 3, left0: 1, right0: 2, branch0: 1, left1: 0, right1: 0, left2: 1, right2: 3, branch2: 1, left3: 0, right3: 0, left4: 1, right4: 3, branch4: 1 },
};

function solvedComponents(id) {
  return CIRCUIT_LEVELS[id - 1].components.map((c) => ({
    ...c,
    ...(c.type === 'wire' ? { rot: solutions[id][c.id] } : {}),
    ...(c.type === 'switch' ? { closed: c.id !== 'sw_short' } : {}),
  }));
}

for (const level of CIRCUIT_LEVELS) {
  test(`circuit-lab level ${level.id}: solvable using only available controls`, () => {
    assert.equal(new Set(level.components.map((c) => `${c.row},${c.col}`)).size, level.components.length);
    assert.ok(level.components.every((c) => c.row >= 0 && c.row < 6 && c.col >= 0 && c.col < 6));
    const result = solveCircuit(solvedComponents(level.id));
    assert.equal(isLevelSolved(level.targetItems, result.poweredItems, result.isShortCircuit), true);
    const initial = solveCircuit(level.components);
    assert.equal(isLevelSolved(level.targetItems, initial.poweredItems, initial.isShortCircuit), false);
  });
}

test('parallel branches stay independent and insulated crossings never join the two axes', () => {
  const parallel = solvedComponents(4).filter((c) => c.id !== 'bulb1');
  assert.deepEqual([...solveCircuit(parallel).poweredItems], ['fan1']);
  const crossing = solvedComponents(9).filter((c) => c.id !== 'bulb1');
  assert.equal(solveCircuit(crossing).poweredItems.size, 0, 'crossing cannot bypass the missing bulb');
});

test('OR, AND, short-circuit and main-switch lessons obey their stated rules', () => {
  for (const a of [false, true]) for (const b of [false, true]) {
    for (const id of [6, 7]) {
      const components = solvedComponents(id);
      components.find((c) => c.id === 'sw1').closed = a;
      components.find((c) => c.id === 'sw2').closed = b;
      assert.equal(solveCircuit(components).poweredItems.has('bulb1'), id === 6 ? a || b : a && b);
    }
  }
  const short = solvedComponents(5);
  short.find((c) => c.id === 'sw_short').closed = true;
  assert.equal(solveCircuit(short).isShortCircuit, true);
  const house = solvedComponents(12);
  house.find((c) => c.id === 'sw_main').closed = false;
  assert.equal(solveCircuit(house).poweredItems.size, 0);
});
