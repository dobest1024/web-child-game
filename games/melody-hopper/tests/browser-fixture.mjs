import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// A deterministic DOM/timer harness for game lifecycle regressions, not a layout simulator.
export async function gameFixture(name, className) {
  const root = new URL(`../../${name}/`, import.meta.url);
  const html = await readFile(new URL('index.html', root), 'utf8');
  const source = (await readFile(new URL('game.js', root), 'utf8'))
    .replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*/gm, '')
    .replace(/^export /gm, '');
  const engine = await import(new URL('engine.js', root));
  let levels = {};
  try { levels = await import(new URL('levels.js', root)); } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  const elements = new Map();
  const listeners = new Map();
  const timers = new Map();
  let clock = 0;
  let nextId = 0;
  const drawing = new Proxy({}, { get: (_, prop) => prop.startsWith('create') ? () => ({ addColorStop() {} }) : () => {} });
  const document = {
    activeElement: null,
    getElementById: id => elements.get(id) || null,
    querySelector: selector => selector === 'dialog[open]'
      ? [...elements.values()].find(el => el.open) || null
      : elements.get(selector.slice(1)) || null,
    querySelectorAll: () => [],
    createElement: tag => element(tag),
    createElementNS: (_, tag) => element(tag),
  };
  function element(tag = 'div') {
    const handlers = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [], value: '', textContent: '', width: 540, height: 360, clientWidth: 360,
      classList: { add: (...v) => v.forEach(x => classes.add(x)), remove: (...v) => v.forEach(x => classes.delete(x)), contains: v => classes.has(v), toggle: (v, on) => (on ?? !classes.has(v)) ? classes.add(v) : classes.delete(v) },
      addEventListener(type, fn) { handlers.set(type, [...(handlers.get(type) || []), fn]); },
      emit(type, data = {}) { for (const fn of handlers.get(type) || []) fn({ target: el, currentTarget: el, preventDefault() {}, button: 0, pointerId: 1, ...data }); },
      appendChild(child) { child.parentElement = el; el.children.push(child); },
      setAttribute(key, value) { el[key] = value; },
      getAttribute: key => el[key],
      getContext: () => drawing,
      getBoundingClientRect: () => ({ width: 360, height: 380, left: 0, top: 0 }),
      setPointerCapture() {},
      querySelectorAll: () => el.children,
      querySelector(selector) { const id = selector.match(/data-id="([^"]+)"/)?.[1]; return el.children.find(child => child.dataset.id === id) || null; },
      focus() { document.activeElement = el; el.emit('focus'); },
      showModal() { el.open = true; },
      close() { el.open = false; },
      remove() { if (el.parentElement) el.parentElement.children = el.parentElement.children.filter(child => child !== el); },
    };
    Object.defineProperty(el, 'innerHTML', { get: () => '', set: () => { el.children.forEach(child => child.parentElement = null); el.children = []; } });
    return el;
  }
  for (const [, tag, id] of html.matchAll(/<([\w-]+)[^>]*\bid="([^"]+)"/g)) elements.set(id, element(tag));
  const parent = element();
  for (const el of elements.values()) el.parentElement = parent;
  const sound = new Proxy({}, { get: () => () => {} });
  const context = vm.createContext({ ...engine, ...levels, document, sound, sfx: sound, console,
    localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => clock },
    window: { devicePixelRatio: 1, addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); } },
    getComputedStyle: () => ({ getPropertyValue: key => key === '--cell-size' ? '56px' : '4px' }),
    setTimeout(fn, delay = 0) { const id = ++nextId; timers.set(id, { fn, due: clock + delay }); return id; },
    clearTimeout: id => timers.delete(id),
    requestAnimationFrame: () => ++nextId, cancelAnimationFrame() {},
    setInterval: () => ++nextId, clearInterval() {}, alert() {},
  });
  vm.runInContext(source, context);
  if (className) vm.runInContext(`globalThis.game = new ${className}()`, context);
  return { game: context.game, elements, context,
    evaluate: code => vm.runInContext(code, context),
    emit: (type, data) => { for (const fn of listeners.get(type) || []) fn(data); },
    tick(ms) {
      const end = clock + ms;
      for (let i = 0; i < 1000; i++) {
        const next = [...timers].filter(([, t]) => t.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
        if (!next) break;
        timers.delete(next[0]); clock = next[1].due; next[1].fn();
      }
      clock = end;
    },
  };
}
