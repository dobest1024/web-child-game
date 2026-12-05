import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as circuit from '../games/circuit-lab/engine.js';
import * as cube from '../games/cube-unfold/engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, TOOLS_META } from '../games/circuit-lab/levels.js';
import { CUBE_LEVELS } from '../games/cube-unfold/levels.js';

function load(name) {
  const nodes = new Map(), timers = new Map(), keys = {};
  let timerId = 0;
  class Element {
    constructor() {
      this.children = []; this.listeners = {}; this.dataset = {}; this.style = {};
      this.classList = { add() {} }; this.open = false;
    }
    addEventListener(event, fn) { this.listeners[event] = fn; }
    click() { this.listeners.click?.(); }
    appendChild(child) { child.parent = this; this.children.push(child); }
    replaceChildren() { this.children = []; }
    set innerHTML(html) { this.html = html; this.children = []; }
    querySelectorAll() { return this.children; }
    remove() { this.parent.children = this.parent.children.filter((child) => child !== this); }
    setAttribute() {}
    focus() { context.document.activeElement = this; }
    close() { this.open = false; }
    showModal() { this.open = true; }
  }
  function get(selector) {
    if (selector === 'dialog[open]') return [...nodes.entries()].find(([key, el]) => key.endsWith('-dialog') && el.open)?.[1] || null;
    if (!nodes.has(selector)) nodes.set(selector, new Element());
    return nodes.get(selector);
  }
  const directions = ['N', 'W', 'S', 'E'].map((direction) => {
    const el = new Element(); el.dataset.direction = direction; return el;
  });
  const context = {
    ...cube, CUBE_LEVELS,
    document: { querySelector: get, querySelectorAll: () => directions, createElement: () => new Element() },
    window: { addEventListener: (event, fn) => { keys[event] = fn; } },
    localStorage: { getItem() { return null; }, setItem() {} },
    sound: new Proxy({}, { get: () => () => {} }),
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  };
  vm.createContext(context);
  const source = readFileSync(new URL(`../games/${name}/game.js`, import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
  vm.runInContext(source, context);
  return { get, timers, directions, keys, run: (code) => vm.runInContext(code, context) };
}

function loadCircuitLab() {
  const nodes = new Map();
  const storage = new Map();
  const gradientStub = { addColorStop() {} };
  const ctx2d = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradientStub;
      if (prop === 'measureText') return () => ({ width: 20 });
      return () => {};
    },
  });
  class MockElement {
    constructor(id = '') {
      this.id = id;
      this.children = [];
      this.listeners = {};
      this.dataset = {};
      this.style = { setProperty() {} };
      this.hidden = false;
      this.textContent = '';
      this.className = '';
      this.width = 640;
      this.height = 400;
      this.classList = { add() {}, remove() {}, toggle() {} };
    }
    addEventListener(event, fn) { this.listeners[event] = fn; }
    click() { this.listeners.click?.(); }
    append(...items) { this.children.push(...items); }
    appendChild(child) { this.children.push(child); return child; }
    set innerHTML(html) { this.html = html; this.children = []; }
    setAttribute() {}
    getContext() { return ctx2d; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 640, height: 400 }; }
  }
  function getById(id) {
    if (!nodes.has(id)) nodes.set(id, new MockElement(id));
    return nodes.get(id);
  }
  const context = {
    ...circuit, CHAPTERS, LEVELS, SANDBOX_MODE, TOOLS_META,
    document: {
      getElementById: getById,
      createElement: (tag) => new MockElement(tag),
      activeElement: null,
    },
    window: {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
    },
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, val) => { storage.set(key, String(val)); },
    },
    sound: new Proxy({}, { get: () => () => {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  vm.createContext(context);
  const source = readFileSync(new URL('../games/circuit-lab/game.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\n?/gm, '');
  vm.runInContext(source, context);
  const game = vm.runInContext('new CircuitLabGame()', context);
  return { game, getById, storage };
}

test('cube-unfold: missing die face can be answered and reset cancels delayed victory', () => {
  const h = load('cube-unfold');
  h.run('initLevel(1)');
  const answer = h.get('#answer-options').children.find((button) => button.textContent === '5');
  assert.ok(answer, 'the required answer must actually be clickable');
  answer.click(); answer.click();
  assert.equal(h.timers.size, 1);
  assert.equal(h.run('progress.cleared[2]'), 3);
  h.get('#btn-restart').click();
  assert.equal(h.timers.size, 0);
  assert.equal(h.get('#win-dialog').open, false);
});

test('cube-unfold: touch controls complete rolling levels and dialogs block arrow movement', () => {
  const h = load('cube-unfold');
  h.run('initLevel(7)');
  const right = h.directions.find((button) => button.dataset.direction === 'E');
  right.click(); right.click();
  assert.equal(h.run('progress.cleared[8]'), 3);
  right.click();
  assert.equal(h.run('currentPos.c'), 2, 'no movement after winning');
  h.run('initLevel(8)');
  assert.equal(h.timers.size, 0, 'changing levels cancels the old win callback');
  h.get('#levels-dialog').showModal();
  h.keys.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(h.run('currentPos.c'), 0);
});

test('circuit-lab: breadboard solve, fuse reset, level reset and switching preserve lifecycle', () => {
  const { game, getById } = loadCircuitLab();

  // Level 1 initial state: unlit bulb, floating wire carries 0A, verify fails
  assert.equal(game.solved, false);
  assert.equal(game.solvedCircuit.poweredBulbCount, 0);
  assert.equal(game.solvedCircuit.branches.w_loose.energized, false);
  assert.equal(game.solvedCircuit.branches.w_loose.amps, 0);
  getById('submit-btn').click();
  assert.equal(game.solved, false);
  assert.equal(game.wrongAttempts, 1);
  assert.equal(getById('science-card').hidden, true);

  // Reset restores clean attempt counter before solving cleanly
  getById('reset-btn').click();
  assert.equal(game.wrongAttempts, 0);
  assert.equal(game.solved, false);

  // Wire the two missing gaps on Level 1 breadboard and verify
  game.applyActiveToolOnEdge('1,1', '2,1');
  game.applyActiveToolOnEdge('2,2', '3,2');
  assert.equal(game.solvedCircuit.poweredBulbCount, 1);
  getById('submit-btn').click();
  assert.equal(game.solved, true);
  assert.equal(game.progress[1], 3);
  assert.equal(getById('science-card').hidden, false);

  // Duplicate verify keeps earned stars stable
  getById('submit-btn').click();
  assert.equal(game.progress[1], 3);

  // Resetting after victory clears solved state & hides science card while keeping progress
  getById('reset-btn').click();
  assert.equal(game.solved, false);
  assert.equal(game.solvedCircuit.poweredBulbCount, 0);
  assert.equal(getById('science-card').hidden, true);
  assert.equal(game.progress[1], 3);

  // Level 3 short-circuit fuse protection lifecycle: cannot reset fuse until short wire is removed
  game.loadLevel(2, false);
  assert.equal(game.lab.fuseTripped, true);
  assert.equal(game.solvedCircuit.shortCircuit, true);
  assert.equal(getById('fuse-reset-btn').hidden, false);
  getById('fuse-reset-btn').click();
  assert.equal(game.lab.fuseTripped, true, 'fuse must re-trip while short wire remains');
  game.eraseAtEdge('1,1', '1,2');
  getById('fuse-reset-btn').click();
  assert.equal(game.lab.fuseTripped, false);
  assert.equal(game.solvedCircuit.poweredBulbCount, 1);
  getById('submit-btn').click();
  assert.equal(game.solved, true);
  assert.equal(game.progress[3], 3);

  // Switching to Level 5 and Sandbox resets solved/fuse state cleanly
  game.loadLevel(4, false);
  assert.equal(game.solved, false);
  assert.equal(game.lab.fuseTripped, false);
  assert.equal(getById('science-card').hidden, true);

  game.enterSandbox();
  assert.equal(game.isSandbox, true);
  assert.equal(getById('submit-btn').hidden, true);
  assert.equal(getById('sandbox-telemetry').hidden, false);
  assert.equal(game.solvedCircuit.poweredBulbCount, 2);
  getById('reset-btn').click();
  assert.equal(game.isSandbox, true);
  assert.equal(game.solvedCircuit.poweredBulbCount, 2);
});
