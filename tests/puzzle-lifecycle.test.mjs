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

test('动物数独：帮助弹窗和后台都暂停计时，包括题目延迟生成时', async () => {
  const h = await loadGame('animal-sudoku');
  h.node('#help').fire();
  h.flush(30);
  assert.equal(h.intervals.size, 0, '题目加载完成不能绕过帮助暂停');
  h.node('#help-dialog').close();
  assert.equal(h.intervals.size, 1);
  h.node('#help').fire();
  h.scope.document.hidden = true;
  h.scope.document.listeners.visibilitychange();
  h.scope.document.hidden = false;
  h.scope.document.listeners.visibilitychange();
  assert.equal(h.intervals.size, 0, '切回页面时帮助尚未关闭');
  h.node('#help-dialog').close();
  assert.equal(h.intervals.size, 1);
});

test('拼音小火车：返回首页或重新选关会取消旧题目和播音回调', async () => {
  const h = await loadGame('mini-game/pinyin', { inline: true });
  h.run('startLevel(0); choose(document.createElement("button"), currentTarget()); showHome(); startLevel(0)');
  h.flush(1400);
  assert.equal(h.run('qIndex'), 0, '旧局答对回调不能跳过新局第一题');
  h.run('showHome()');
  h.flush(400); h.flush(60);
  assert.deepEqual(h.spoken, [], '退出后不能播旧题目');
});

test('拼音小火车：存档损坏或存储被禁止时仍可完成游戏', async () => {
  for (const raw of ['broken', 'null', '{"0":999999,"1":"abc"}']) {
    const h = await loadGame('mini-game/pinyin', {
      inline: true,
      storage: { getItem: () => raw, setItem() { throw new Error('blocked'); } },
    });
    h.run('startLevel(0); finishLevel()');
    assert.equal(h.run('progress[0]'), 3);
  }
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

test('魔方小老师：坏存档不会阻止课堂启动，无法持久化时仍能记星', async () => {
  const html = await readFile(new URL('../games/mini-game/mofang/index.html', import.meta.url), 'utf8');
  const section = html.slice(html.indexOf('let stars = [];'), html.indexOf('/* ================= 界面'));
  for (const raw of ['null', 'broken', '{}', '[true,false,true]']) {
    const scope = {
      LESSONS: Array(8).fill(null),
      localStorage: { getItem: () => raw, setItem() { throw new Error('blocked'); } },
    };
    vm.createContext(scope);
    vm.runInContext(section, scope);
    assert.equal(vm.runInContext('Array.isArray(stars)', scope), true);
    if (raw.startsWith('[')) assert.equal(vm.runInContext('stars[2]', scope), true);
    vm.runInContext('stars[0] = true; saveStars()', scope);
    assert.equal(vm.runInContext('stars[0]', scope), true);
  }
});
