import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as circuit from '../games/circuit-lab/engine.js';
import * as cube from '../games/cube-unfold/engine.js';
import { CIRCUIT_LEVELS } from '../games/circuit-lab/levels.js';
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
    ...circuit, ...cube, CIRCUIT_LEVELS, CUBE_LEVELS,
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

test('circuit-lab: solving, duplicate input, reset and switching levels preserve lifecycle', () => {
  const h = load('circuit-lab');
  const rotations = { w1: 1, w2: 1, w3: 1, w4: 2, w5: 3, w6: 1, w7: 1, w8: 0 };
  for (const [id, rot] of Object.entries(rotations)) {
    while (h.run(`components.find((c) => c.id === '${id}').rot`) !== rot)
      h.get('#circuit-board').children.find((button) => button.dataset.componentId === id).click();
  }
  assert.equal(h.run('progress.cleared[1]'), 3);
  assert.equal(h.timers.size, 1);
  h.get('#circuit-board').children.find((button) => button.dataset.componentId === 'w1').click();
  assert.equal(h.timers.size, 1, 'duplicate victory cannot schedule another dialog');
  h.get('#btn-restart').click();
  assert.equal(h.timers.size, 0);
  assert.equal(h.get('#win-dialog').open, false);
  h.run('initLevel(5)');
  assert.equal(h.run('solved'), false);
});
