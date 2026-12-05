import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function loadGame(name, { inline = false, storage = null } = {}) {
  const nodes = new Map();
  class Element {
    constructor() {
      this.children = []; this.dataset = {}; this.style = {}; this.listeners = {};
      this.open = false;
      const classes = new Set();
      this.classList = {
        add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        contains: name => classes.has(name),
        toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      };
    }
    addEventListener(name, listener) { this.listeners[name] = listener; }
    fire(name = 'click', event = {}) { return this.listeners[name]?.(event); }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.append(child); }
    replaceChildren(...children) { this.children = children; }
    set innerHTML(value) { this.children = []; }
    querySelectorAll() { return this.children; }
    setAttribute() {}
    focus() {}
    remove() {}
    showModal() { this.open = true; }
    close() { this.open = false; this.fire('close'); }
  }
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, new Element());
    return nodes.get(selector);
  };
  const timers = new Map(), intervals = new Map(), spoken = [];
  let nextTimer = 0;
  const document = {
    hidden: false, body: new Element(), listeners: {},
    querySelector(selector) {
      return selector === 'dialog[open]' ? [...nodes.values()].find(el => el.open) ?? null : node(selector);
    },
    querySelectorAll: () => [],
    getElementById: id => node('#' + id),
    createElement: () => new Element(),
    addEventListener(name, listener) { this.listeners[name] = listener; },
  };
  const scope = {
    document, window: { addEventListener() {} },
    localStorage: storage || { getItem() { return null; }, setItem() {} },
    matchMedia: () => ({ matches: false }),
    setTimeout(fn, delay) { timers.set(++nextTimer, { fn, delay }); return nextTimer; },
    clearTimeout: id => timers.delete(id),
    setInterval(fn) { intervals.set(++nextTimer, fn); return nextTimer; },
    clearInterval: id => intervals.delete(id),
    speechSynthesis: { getVoices: () => [], cancel() {}, speak: utterance => spoken.push(utterance.text) },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
  };
  const url = new URL(`../games/${name}/${inline ? 'index.html' : 'game.js'}`, import.meta.url);
  let source = await readFile(url, 'utf8');
  if (inline) source = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  else {
    const imports = [...source.matchAll(/import\s+\{([^}]+)\}\s+from\s+'([^']+)';/g)];
    for (const [, names, relative] of imports) {
      const module = await import(new URL(relative, url));
      for (const binding of names.split(',').map(value => value.trim()).filter(Boolean)) {
        const [original, alias = original] = binding.split(/\s+as\s+/);
        scope[alias] = /Audio$/.test(original)
          ? class { enabled = false; play() {} unlock() {} stop() {} }
          : module[original];
      }
    }
    source = source.replace(/import\s+\{[^}]+\}\s+from\s+'[^']+';/g, '');
  }
  vm.createContext(scope);
  vm.runInContext(source, scope, { filename: url.pathname });
  return {
    node, scope, intervals, timers, spoken,
    run: code => vm.runInContext(code, scope),
    flush(delay) {
      for (const [id, timer] of [...timers]) {
        if (delay !== undefined && timer.delay !== delay) continue;
        timers.delete(id); timer.fn();
      }
    },
  };
}

test('一笔画：通关动画期间重新开始不会弹出上一局结算', async () => {
  const h = await loadGame('one-stroke');
  h.run('for (const point of [0, 1, 2, 3, 4, 5, 0]) activate(point)');
  assert.equal(h.run('phase'), 'done');
  h.node('#reset').fire();
  h.flush();
  assert.equal(h.run('phase'), 'drawing');
  assert.equal(h.node('#result-dialog').open, false);
});

test('五子棋：电脑思考时重新开始不会让旧回调在新棋盘落子', async () => {
  const timers = new Map();
  let timerId = 0;
  const scope = {
    document: { getElementById: () => ({ style: {} }) },
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout: id => timers.delete(id),
    Board: class {
      size = 13;
      constructor() { this.clear(); }
      clear() { this.stones = Array.from({ length: this.size }, () => Array(this.size).fill(0)); }
      set(row, col, color) { this.stones[row][col] = color; }
      draw() {}
    },
  };
  vm.createContext(scope);
  const base = new URL('../games/mini-game/wuziqi/', import.meta.url);
  vm.runInContext(await readFile(new URL('js/ai.js', base), 'utf8'), scope);
  const html = await readFile(new URL('play.html', base), 'utf8');
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], scope);
  const run = code => vm.runInContext(code, scope);
  run('humanMove(6, 6); newGame()');
  for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
  assert.equal(run('history.length'), 0);
  run('humanMove(6, 6); setLevel(2); humanMove(5, 5)');
  for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
  assert.equal(run('history.length'), 2, '新局只允许一人一子');
  assert.equal(run('history.filter(move => move.color === AI).length'), 1);
});
