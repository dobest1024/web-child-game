import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import {
  EYE_CARE_STORAGE_KEY,
  EYE_PRESETS,
  REST_DURATION_MS,
  createEyeCareController,
  formatRemainingMmSs,
  generateParentMathChallenge,
  playGentleEyeChime,
} from '../portal/eye-care.js';
import {
  isIosSafariInstallable,
  isStandaloneDisplay,
  isSwSupportedOrigin,
  mountInstallPromptButton,
  registerServiceWorker,
} from '../portal/pwa-register.js';

const root = fileURLToPath(new URL('../', import.meta.url));

class MockClassList {
  constructor(owner) {
    this.owner = owner;
    this.set = new Set();
  }
  syncFromString(str) {
    this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  syncToOwner() {
    this.owner._className = [...this.set].join(' ');
  }
  add(...names) {
    names.forEach((n) => {
      if (n) this.set.add(n);
    });
    this.syncToOwner();
  }
  remove(...names) {
    names.forEach((n) => this.set.delete(n));
    this.syncToOwner();
  }
  contains(name) {
    return this.set.has(name);
  }
  toggle(name, force) {
    const next = force === undefined ? !this.set.has(name) : Boolean(force);
    if (next) this.set.add(name);
    else this.set.delete(name);
    this.syncToOwner();
    return next;
  }
}

class MockElement {
  constructor(tagName = 'div') {
    this.tagName = String(tagName).toUpperCase();
    this.id = '';
    this._className = '';
    this.classList = new MockClassList(this);
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.hidden = false;
    this.textContent = '';
    this.value = '';
    this.type = '';
    this.href = '';
    this.listeners = new Map();
    this.focused = false;
  }
  get className() {
    return this._className;
  }
  set className(val) {
    this._className = String(val || '');
    this.classList.syncFromString(this._className);
  }
  get parentElement() {
    return this.parentNode;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, refNode) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    const idx = this.children.indexOf(refNode);
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    if (!this.listeners.has(type)) return;
    this.listeners.set(
      type,
      this.listeners.get(type).filter((item) => item !== fn),
    );
  }
  dispatch(type, extra = {}) {
    let defaultPrevented = false;
    const evt = {
      type,
      target: this,
      preventDefault() {
        defaultPrevented = true;
      },
      stopPropagation() {},
      ...extra,
    };
    for (const fn of [...(this.listeners.get(type) || [])]) {
      fn(evt);
    }
    return { defaultPrevented, event: evt };
  }
  click() {
    return this.dispatch('click');
  }
  focus() {
    this.focused = true;
  }
  matches(selector) {
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    const dataPreset = selector.match(/^\[data-preset="(\d+)"\]$/);
    if (dataPreset) return this.dataset.preset === dataPreset[1];
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  collectText() {
    return [this.textContent, ...this.children.map((c) => c.collectText())]
      .filter(Boolean)
      .join(' ');
  }
}

function createMockPlayerDom() {
  const docRoot = new MockElement('html');
  const head = new MockElement('head');
  const body = new MockElement('body');
  const bar = new MockElement('header');
  bar.className = 'player-bar';
  const actions = new MockElement('div');
  actions.className = 'player-actions';
  const fullscreenBtn = new MockElement('button');
  fullscreenBtn.id = 'fullscreen';
  actions.appendChild(fullscreenBtn);
  bar.appendChild(actions);

  const playerMain = new MockElement('main');
  playerMain.id = 'player';
  playerMain.className = 'player-main';

  body.appendChild(bar);
  body.appendChild(playerMain);
  docRoot.appendChild(head);
  docRoot.appendChild(body);

  const docTarget = new MockElement('document');
  const doc = {
    documentElement: docRoot,
    head,
    body,
    createElement: (tag) => new MockElement(tag),
    querySelector: (sel) => docRoot.querySelector(sel),
    getElementById: (id) => docRoot.querySelector(`#${id}`),
    addEventListener: (t, fn) => docTarget.addEventListener(t, fn),
    removeEventListener: (t, fn) => docTarget.removeEventListener(t, fn),
    dispatch: (t, extra) => docTarget.dispatch(t, extra),
  };

  return { doc, actions, playerMain };
}

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('EYE_PRESETS and generateParentMathChallenge obey exact bounds and arithmetic', () => {
  assert.deepEqual(EYE_PRESETS, [0, 15, 25, 40]);

  const minChallenge = generateParentMathChallenge(() => 0);
  assert.deepEqual(minChallenge, { prompt: '12 × 3 + 4 = ?', answer: 40 });

  const maxChallenge = generateParentMathChallenge(() => 0.999999);
  assert.deepEqual(maxChallenge, { prompt: '24 × 8 + 19 = ?', answer: 211 });

  for (let i = 0; i < 200; i += 1) {
    const { prompt, answer } = generateParentMathChallenge();
    const match = prompt.match(/^(\d+) × (\d+) \+ (\d+) = \?$/);
    assert.ok(match, `unexpected prompt format: ${prompt}`);
    const a = Number(match[1]);
    const b = Number(match[2]);
    const c = Number(match[3]);
    assert.ok(a >= 12 && a <= 24, `a out of range: ${a}`);
    assert.ok(b >= 3 && b <= 8, `b out of range: ${b}`);
    assert.ok(c >= 4 && c <= 19, `c out of range: ${c}`);
    assert.equal(answer, a * b + c);
  }
});

test('formatRemainingMmSs formats countdown durations cleanly with zero-padded tabular digits', () => {
  assert.equal(formatRemainingMmSs(0), '00:00');
  assert.equal(formatRemainingMmSs(-5000), '00:00');
  assert.equal(formatRemainingMmSs(Number.NaN), '00:00');
  assert.equal(formatRemainingMmSs(400), '00:01');
  assert.equal(formatRemainingMmSs(59_000), '00:59');
  assert.equal(formatRemainingMmSs(899_000), '14:59');
  assert.equal(formatRemainingMmSs(24 * 60_000 + 18_000), '24:18');
  assert.equal(formatRemainingMmSs(40 * 60_000), '40:00');
});

test('createEyeCareController injects pill, counts down, and persists timer across game switches', () => {
  let clock = 1_000_000;
  const storage = createMockStorage();
  const env1 = createMockPlayerDom();

  const ctrl1 = createEyeCareController({
    doc: env1.doc,
    storage,
    barActionsEl: env1.actions,
    playerMainEl: env1.playerMain,
    now: () => clock,
    autoTick: false,
  });

  assert.equal(ctrl1.pillBtn.textContent, '👀 护眼');
  assert.equal(ctrl1.overlayEl.hidden, true);
  assert.equal(ctrl1.popoverEl.hidden, true);

  ctrl1.pillBtn.click();
  assert.equal(ctrl1.popoverEl.hidden, false);

  const btn25 = ctrl1.popoverEl.querySelector('[data-preset="25"]');
  btn25.click();
  assert.equal(ctrl1.pillBtn.textContent, '👀 25:00');
  assert.equal(ctrl1.pillBtn.classList.contains('is-active'), true);
  assert.equal(ctrl1.popoverEl.hidden, true);

  clock += 42_000;
  ctrl1.tick();
  assert.equal(ctrl1.pillBtn.textContent, '👀 24:18');

  const rawSaved = JSON.parse(storage.getItem(EYE_CARE_STORAGE_KEY));
  assert.equal(rawSaved.limitMinutes, 25);
  assert.equal(rawSaved.endAt, 1_000_000 + 25 * 60_000);
  ctrl1.destroy();

  // Switching to another game 5 minutes later preserves remaining countdown without resetting
  clock = 1_000_000 + 5 * 60_000;
  const env2 = createMockPlayerDom();
  const ctrl2 = createEyeCareController({
    doc: env2.doc,
    storage,
    barActionsEl: env2.actions,
    playerMainEl: env2.playerMain,
    now: () => clock,
    autoTick: false,
  });
  assert.equal(ctrl2.pillBtn.textContent, '👀 20:00');
  assert.equal(ctrl2.getState().phase, 'running');
  ctrl2.destroy();
});

test('parent math lock gates turning off or extending when < 5 min remain in popover', () => {
  let clock = 10_000;
  const storage = createMockStorage();
  const { doc, actions, playerMain } = createMockPlayerDom();

  const ctrl = createEyeCareController({
    doc,
    storage,
    barActionsEl: actions,
    playerMainEl: playerMain,
    now: () => clock,
    autoTick: false,
  });

  ctrl.setPreset(15);
  assert.equal(ctrl.pillBtn.textContent, '👀 15:00');

  // With 12 minutes left (>= 5 min), switching preset is unlocked
  clock += 3 * 60_000;
  const switched = ctrl.setPreset(25);
  assert.equal(switched.applied, true);
  assert.equal(switched.locked, false);

  // Advance so only 3 minutes remain (< 5 min): turning OFF or extending requires parent math lock
  clock += 22 * 60_000;
  ctrl.tick();
  assert.equal(ctrl.pillBtn.textContent, '👀 03:00');
  assert.equal(ctrl.pillBtn.classList.contains('is-soon'), true);

  const lockTurnOff = ctrl.setPreset(0);
  assert.equal(lockTurnOff.applied, false);
  assert.equal(lockTurnOff.locked, true);
  assert.equal(ctrl.getState().phase, 'running');

  // Wrong answer rejected
  const wrong = ctrl.submitParentAnswer(lockTurnOff.challenge.answer + 5);
  assert.equal(wrong.ok, false);
  assert.equal(ctrl.getState().phase, 'running');

  // Exact parent math answer turns off timer cleanly
  const right = ctrl.submitParentAnswer(lockTurnOff.challenge.answer);
  assert.equal(right.ok, true);
  assert.equal(ctrl.getState().phase, 'off');
  assert.equal(ctrl.pillBtn.textContent, '👀 护眼');
  ctrl.destroy();
});

test('expiry triggers chime, sage rest overlay, 2:00 rest countdown, and replay after 2 min', () => {
  let clock = 50_000;
  let chimeCount = 0;
  let navigatedTo = null;
  const storage = createMockStorage();
  const { doc, actions, playerMain } = createMockPlayerDom();

  const ctrl = createEyeCareController({
    doc,
    storage,
    barActionsEl: actions,
    playerMainEl: playerMain,
    now: () => clock,
    autoTick: false,
    onChime: () => {
      chimeCount += 1;
    },
    onNavigateHome: (url) => {
      navigatedTo = url;
    },
  });

  ctrl.setPreset(15);
  clock += 15 * 60_000;
  ctrl.tick();

  assert.equal(chimeCount, 1);
  assert.equal(ctrl.overlayEl.hidden, false);
  assert.equal(ctrl.getState().phase, 'resting');
  assert.equal(ctrl.getState().restRemainingMs, REST_DURATION_MS);

  const overlayText = ctrl.overlayEl.collectText();
  assert.match(overlayText, /🌿 小眼睛休息站 · 看看远处的绿树吧！/);
  assert.match(overlayText, /眨眨眼 10 次 · 望望 6 米外的窗外 · 转转小肩膀/);
  assert.match(overlayText, /2:00 护眼倒计时/);
  assert.match(overlayText, /02:00/);

  // Halfway through 2-minute rest: replay button still hidden & blocked
  clock += 60_000;
  ctrl.tick();
  assert.equal(ctrl.overlayEl.querySelector('.eyecare-rest-timer').textContent, '01:00');
  assert.equal(ctrl.overlayEl.querySelector('.eyecare-rest-done-actions').hidden, true);
  assert.equal(ctrl.completeRestAndReplay(), false);

  // Rest complete at 2:00!
  clock += 60_000;
  ctrl.tick();
  assert.equal(ctrl.getState().phase, 'rest-complete');
  assert.equal(ctrl.overlayEl.querySelector('.eyecare-rest-timer').textContent, '00:00');
  assert.equal(ctrl.overlayEl.querySelector('.eyecare-rest-done-actions').hidden, false);

  // Clicking "✨ 眼睛休息好啦，再玩一轮" starts a fresh 15-min round and hides overlay
  ctrl.overlayEl.querySelector('#eyecare-replay-btn').click();
  assert.equal(ctrl.overlayEl.hidden, true);
  assert.equal(ctrl.getState().phase, 'running');
  assert.equal(ctrl.pillBtn.textContent, '👀 15:00');

  // Re-expire, finish 2-min rest, and verify home link navigation
  clock += 15 * 60_000;
  ctrl.tick();
  assert.equal(chimeCount, 2);
  clock += REST_DURATION_MS;
  ctrl.tick();
  ctrl.overlayEl.querySelector('#eyecare-home-link').click();
  assert.equal(navigatedTo, '/');
  ctrl.destroy();
});

test('overlay parent math lock supports wrong rejection, +15 min extension, and turn-off', () => {
  let clock = 200_000;
  const storage = createMockStorage();
  const { doc, actions, playerMain } = createMockPlayerDom();

  const ctrl = createEyeCareController({
    doc,
    storage,
    barActionsEl: actions,
    playerMainEl: playerMain,
    now: () => clock,
    autoTick: false,
  });

  ctrl.setPreset(15);
  clock += 15 * 60_000;
  ctrl.tick();
  assert.equal(ctrl.overlayEl.hidden, false);

  const input = ctrl.overlayEl.querySelector('#eyecare-overlay-input');
  const extendBtn = ctrl.overlayEl.querySelector('#eyecare-extend-15-btn');
  const turnOffBtn = ctrl.overlayEl.querySelector('#eyecare-turn-off-btn');
  const feedback = ctrl.overlayEl.querySelector('#eyecare-overlay-feedback');

  // Wrong answer keeps overlay locked
  input.value = '9999';
  extendBtn.click();
  assert.equal(ctrl.overlayEl.hidden, false);
  assert.match(feedback.textContent, /口算答案不对/);

  // Right answer on "+15 分钟" extends timer by 15 min and dismisses overlay
  input.value = String(ctrl.getChallenge().answer);
  extendBtn.click();
  assert.equal(ctrl.overlayEl.hidden, true);
  assert.equal(ctrl.getState().phase, 'running');
  assert.equal(ctrl.pillBtn.textContent, '👀 15:00');

  // Expire again and unlock via "关闭定时"
  clock += 15 * 60_000;
  ctrl.tick();
  assert.equal(ctrl.overlayEl.hidden, false);
  input.value = String(ctrl.getChallenge().answer);
  turnOffBtn.click();
  assert.equal(ctrl.overlayEl.hidden, true);
  assert.equal(ctrl.getState().phase, 'off');
  assert.equal(ctrl.pillBtn.textContent, '👀 护眼');
  ctrl.destroy();
});

test('eye-care.css layers rest overlay cleanly below #exit-fullscreen without touching fullscreen selectors', async () => {
  const eyeCss = await fs.readFile(path.join(root, 'portal/eye-care.css'), 'utf8');
  const playerCss = await fs.readFile(path.join(root, 'portal/player.css'), 'utf8');

  assert.doesNotMatch(eyeCss, /\.exit-fullscreen/);
  assert.doesNotMatch(eyeCss, /body\.is-fullscreen/);
  assert.doesNotMatch(eyeCss, /html\.is-fullscreen/);

  const overlayZMatch = eyeCss.match(/\.eyecare-rest-overlay\s*\{[^}]*z-index:\s*(\d+)/s);
  const exitZMatch = playerCss.match(/\.exit-fullscreen\s*\{[^}]*z-index:\s*(\d+)/s);
  assert.ok(overlayZMatch && exitZMatch);
  const overlayZ = Number(overlayZMatch[1]);
  const exitZ = Number(exitZMatch[1]);
  assert.ok(overlayZ > 100 && overlayZ < exitZ, `expected 100 < ${overlayZ} < ${exitZ}`);
});

function verifyPngBuffer(buf, expectedWidth, expectedHeight) {
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(buf.subarray(0, 8), pngMagic);

  // First chunk must be 13-byte IHDR
  const ihdrLen = buf.readUInt32BE(8);
  assert.equal(ihdrLen, 13);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  assert.equal(width, expectedWidth);
  assert.equal(height, expectedHeight);
  assert.equal(bitDepth, 8);
  assert.equal(colorType, 6);

  // Walk all chunks, verify IEND and inflate IDAT payload
  let offset = 8;
  const idatParts = [];
  let sawIend = false;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IDAT') idatParts.push(data);
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  assert.equal(sawIend, true);
  assert.equal(offset, buf.length);
  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  assert.equal(inflated.length, expectedHeight * (expectedWidth * 4 + 1));
}

test('icon-192.png, icon-512.png, and apple-touch-icon.png have valid PNG magic bytes, IHDR dimensions, and IDAT payloads', async () => {
  const icon192 = await fs.readFile(path.join(root, 'portal/icon-192.png'));
  const icon512 = await fs.readFile(path.join(root, 'portal/icon-512.png'));
  const apple180 = await fs.readFile(path.join(root, 'portal/apple-touch-icon.png'));

  verifyPngBuffer(icon192, 192, 192);
  verifyPngBuffer(icon512, 512, 512);
  verifyPngBuffer(apple180, 180, 180);
});

test('portal/manifest.webmanifest is valid JSON with all required Simplified Chinese standalone PWA fields', async () => {
  const raw = await fs.readFile(path.join(root, 'portal/manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.name, '小小游乐岛 · 儿童益智游戏与科学实验');
  assert.equal(manifest.short_name, '小小游乐岛');
  assert.equal(
    manifest.description,
    '64 个儿童益智游戏与交互科学实验室，点开即玩，支持离线畅玩。',
  );
  assert.equal(manifest.lang, 'zh-CN');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#f8f8f2');
  assert.equal(manifest.theme_color, '#f8f8f2');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  const sizes = new Map(manifest.icons.map((icon) => [icon.sizes, icon]));
  assert.equal(sizes.get('192x192')?.src, '/portal/icon-192.png');
  assert.equal(sizes.get('192x192')?.purpose, 'any maskable');
  assert.equal(sizes.get('512x512')?.src, '/portal/icon-512.png');
  assert.equal(sizes.get('512x512')?.purpose, 'any maskable');
});

test('sw.js contains zero external URLs, pre-caches core shell, and guards status === 200', async () => {
  const swSource = await fs.readFile(path.join(root, 'sw.js'), 'utf8');

  // Ensure zero external http(s) URLs in sw.js (only protocol string literals 'http:' / 'https:')
  assert.doesNotMatch(swSource, /https?:\/\//i);
  assert.match(swSource, /lpi-shell-v1/);
  assert.match(swSource, /lpi-runtime-v1/);
  assert.match(swSource, /skipWaiting/);
  assert.match(swSource, /clients\.claim/);
  assert.match(swSource, /response\.status !== 200/);

  const requiredShellAssets = [
    '/',
    '/index.html',
    '/play.html',
    '/portal/style.css',
    '/portal/passport.css',
    '/portal/player.css',
    '/portal/eye-care.css',
    '/portal/home.js',
    '/portal/passport.js',
    '/portal/player.js',
    '/portal/eye-care.js',
    '/portal/pwa-register.js',
    '/portal/games.js',
    '/portal/art.js',
    '/portal/favicon.svg',
    '/portal/manifest.webmanifest',
    '/portal/lab-kit/lab-kit.css',
    '/portal/lab-kit/lab-kit.js',
    '/portal/lab-kit/boot.js',
  ];
  for (const asset of requiredShellAssets) {
    assert.ok(swSource.includes(`'${asset}'`), `missing precache asset: ${asset}`);
  }
});

test('sw.js runtime execution: install precache, activate prune, Network-First HTML/JS, Cache-First media, and 206 Partial Content safety', async () => {
  const swSource = await fs.readFile(path.join(root, 'sw.js'), 'utf8');

  const store = new Map();
  let skipWaitingCalled = false;
  let claimCalled = false;
  const swListeners = new Map();
  let networkHandler = async () => new Response('ok', { status: 200 });

  function getBucket(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  function normalizeKey(reqOrUrl, opts) {
    const raw = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
    const u = new URL(raw, 'https://game.gundy.cn');
    return opts?.ignoreSearch ? `${u.origin}${u.pathname}` : u.href;
  }

  const mockCaches = {
    async open(name) {
      const bucket = getBucket(name);
      return {
        async put(req, res) {
          if (res.status === 206) {
            throw new TypeError('Partial response (status code 206) is unsupported');
          }
          bucket.set(normalizeKey(req), res);
        },
        async match(req, opts) {
          const target = normalizeKey(req, opts);
          for (const [k, v] of bucket.entries()) {
            const cmp = opts?.ignoreSearch ? normalizeKey(k, { ignoreSearch: true }) : k;
            if (cmp === target) return v.clone();
          }
          return undefined;
        },
      };
    },
    async keys() {
      return [...store.keys()];
    },
    async delete(name) {
      return store.delete(name);
    },
    async match(req, opts) {
      for (const name of store.keys()) {
        const cache = await mockCaches.open(name);
        const hit = await cache.match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    },
  };

  const sandbox = {
    self: {
      location: new URL('https://game.gundy.cn/sw.js'),
      addEventListener(type, fn) {
        swListeners.set(type, fn);
      },
      async skipWaiting() {
        skipWaitingCalled = true;
      },
      clients: {
        async claim() {
          claimCalled = true;
        },
      },
    },
    caches: mockCaches,
    fetch: (req, init) => networkHandler(req, init),
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(swSource, sandbox, { filename: 'sw.js' });

  // 1. Install pre-caches shell and calls skipWaiting
  store.set('lpi-shell-v0', new Map());
  let installPromise;
  swListeners.get('install')({
    waitUntil(p) {
      installPromise = p;
    },
  });
  await installPromise;
  assert.equal(skipWaitingCalled, true);
  assert.ok(store.get('lpi-shell-v1').size >= 13);

  // 2. Activate prunes lpi-shell-v0 while keeping lpi-shell-v1 and claims clients
  let activatePromise;
  swListeners.get('activate')({
    waitUntil(p) {
      activatePromise = p;
    },
  });
  await activatePromise;
  assert.equal(claimCalled, true);
  assert.equal(store.has('lpi-shell-v0'), false);
  assert.equal(store.has('lpi-shell-v1'), true);

  function dispatchFetch(url, method = 'GET', headers = {}) {
    let responded = null;
    swListeners.get('fetch')({
      request: {
        url,
        method,
        headers: {
          get: (k) => headers[k.toLowerCase()] ?? null,
        },
      },
      respondWith(p) {
        responded = p;
      },
    });
    return responded;
  }

  // 3. Network-First on JS/HTML updates cache when online and falls back to cache when offline
  networkHandler = async () => new Response('console.log("v2")', { status: 200 });
  const onlineJs = await dispatchFetch('https://game.gundy.cn/portal/home.js');
  assert.equal(await onlineJs.text(), 'console.log("v2")');

  networkHandler = async () => {
    throw new Error('offline');
  };
  const offlineJs = await dispatchFetch('https://game.gundy.cn/portal/home.js');
  assert.equal(await offlineJs.text(), 'console.log("v2")');

  // Query-string navigation /play.html?game=tanke falls back to pre-cached /play.html offline
  const offlinePlay = await dispatchFetch('https://game.gundy.cn/play.html?game=tanke');
  assert.equal(offlinePlay.status, 200);

  // 4. Cache-First on audio/images skips 206 Partial Content without throwing, caches 200
  networkHandler = async () => new Response('partial-audio', { status: 206 });
  const partialRes = await dispatchFetch('https://game.gundy.cn/audio/bgm.mp3');
  assert.equal(partialRes.status, 206);
  assert.equal(
    await mockCaches.match('https://game.gundy.cn/audio/bgm.mp3'),
    undefined,
  );

  let pngNetworkHits = 0;
  networkHandler = async () => {
    pngNetworkHits += 1;
    return new Response('PNGDATA', { status: 200 });
  };
  const firstPng = await dispatchFetch('https://game.gundy.cn/tanke/sprite.png');
  assert.equal(await firstPng.text(), 'PNGDATA');
  await new Promise((r) => setTimeout(r, 15));
  const secondPng = await dispatchFetch('https://game.gundy.cn/tanke/sprite.png');
  assert.equal(await secondPng.text(), 'PNGDATA');
  assert.equal(pngNetworkHits, 1);

  // 5. Cross-origin and POST requests are not intercepted
  assert.equal(dispatchFetch('https://example.com/other.js'), null);
  assert.equal(dispatchFetch('https://game.gundy.cn/portal/home.js', 'POST'), null);
});

test('pwa-register origin check, service worker registration, beforeinstallprompt, and iPad Safari guide modal', async () => {
  assert.equal(
    isSwSupportedOrigin({ protocol: 'https:', hostname: 'game.gundy.cn' }),
    true,
  );
  assert.equal(
    isSwSupportedOrigin({ protocol: 'http:', hostname: 'localhost' }),
    true,
  );
  assert.equal(
    isSwSupportedOrigin({ protocol: 'http:', hostname: '127.0.0.1' }),
    true,
  );
  assert.equal(
    isSwSupportedOrigin({ protocol: 'http:', hostname: '192.168.1.20' }),
    false,
  );

  // Registers /sw.js on window.load
  let registeredArgs = null;
  const winLoadTarget = new MockElement('window');
  const regPromise = registerServiceWorker({
    win: {
      document: { readyState: 'loading' },
      addEventListener: (t, fn) => winLoadTarget.addEventListener(t, fn),
    },
    nav: {
      serviceWorker: {
        register: async (url, opts) => {
          registeredArgs = { url, opts };
          return { scope: opts.scope };
        },
      },
    },
    loc: { protocol: 'https:', hostname: 'game.gundy.cn' },
  });
  winLoadTarget.dispatch('load');
  await regPromise;
  assert.deepEqual(registeredArgs, { url: '/sw.js', opts: { scope: '/' } });

  // Chrome/Android beforeinstallprompt flow
  const { doc } = createMockPlayerDom();
  const winMock = new MockElement('window');
  const installBtn = doc.createElement('button');
  installBtn.hidden = true;
  doc.body.appendChild(installBtn);

  const desktopNav = {
    userAgent: 'Mozilla/5.0 Chrome/131.0',
    platform: 'Win32',
    maxTouchPoints: 0,
  };
  const handle1 = mountInstallPromptButton(installBtn, {
    doc,
    win: winMock,
    nav: desktopNav,
  });
  assert.equal(installBtn.textContent, '📲 添加到平板桌面');
  assert.equal(installBtn.hidden, true);

  let promptCalls = 0;
  winMock.dispatch('beforeinstallprompt', {
    prompt: async () => {
      promptCalls += 1;
    },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  assert.equal(installBtn.hidden, false);

  installBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(promptCalls, 1);
  assert.equal(installBtn.hidden, true);
  handle1.destroy();

  // iPadOS Safari (!navigator.standalone) 2-step guide modal flow
  const ipadNav = {
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    standalone: false,
  };
  assert.equal(isIosSafariInstallable(ipadNav, {}), true);
  assert.equal(isStandaloneDisplay({}, { standalone: true }), true);

  const ipadBtn = doc.createElement('button');
  doc.body.appendChild(ipadBtn);
  const handle2 = mountInstallPromptButton(ipadBtn, {
    doc,
    win: new MockElement('window'),
    nav: ipadNav,
  });
  assert.equal(ipadBtn.hidden, false);
  ipadBtn.click();
  assert.ok(handle2.modalEl);
  assert.equal(handle2.modalEl.hidden, false);
  assert.match(handle2.modalEl.collectText(), /点分享按钮 \[↑\] → 添加到主屏幕/);
  assert.match(handle2.modalEl.collectText(), /添加到主屏幕/);

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(handle2.modalEl.hidden, true);
  handle2.destroy();
});

test('playGentleEyeChime safely handles missing AudioContext and schedules soft notes when available', () => {
  assert.equal(playGentleEyeChime({}), false);
  assert.equal(playGentleEyeChime(null), false);

  let startedNotes = 0;
  class MockAudioContext {
    constructor() {
      this.currentTime = 0;
      this.destination = {};
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {
          startedNotes += 1;
        },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
    async close() {}
  }

  assert.equal(playGentleEyeChime({ AudioContext: MockAudioContext }), true);
  assert.equal(startedNotes, 3);
});

test('sw.js aborts hung network requests at 4s timeout and answers offline HEAD preflights for cached games', async () => {
  const swSource = await fs.readFile(path.join(root, 'sw.js'), 'utf8');
  const cachedMap = new Map([
    ['https://game.gundy.cn/tanke/', new Response('<html>tank</html>', { status: 200 })],
  ]);
  const swListeners = new Map();
  let scheduledTimeoutMs = null;

  const sandbox = {
    self: {
      location: new URL('https://game.gundy.cn/sw.js'),
      addEventListener(type, fn) {
        swListeners.set(type, fn);
      },
      async skipWaiting() {},
      clients: { async claim() {} },
    },
    caches: {
      async open() {
        return { async put() {}, async match() { return undefined; } };
      },
      async keys() { return []; },
      async delete() { return false; },
      async match(req) {
        const key = typeof req === 'string' ? req : req.url;
        return cachedMap.get(key)?.clone();
      },
    },
    fetch: (req, init) =>
      new Promise((_, reject) => {
        if (req.method === 'HEAD') {
          reject(new Error('offline head'));
          return;
        }
        if (init?.signal?.aborted) {
          reject(new Error('aborted-by-timeout'));
          return;
        }
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted-by-timeout'));
        });
      }),
    URL,
    Response,
    AbortController,
    setTimeout: (fn, ms) => {
      scheduledTimeoutMs = ms;
      queueMicrotask(fn);
      return 1;
    },
    clearTimeout: () => {},
  };

  vm.runInNewContext(swSource, sandbox, { filename: 'sw.js' });

  let getResp = null;
  swListeners.get('fetch')({
    request: { url: 'https://game.gundy.cn/tanke/', method: 'GET', headers: { get: () => null } },
    respondWith(p) {
      getResp = p;
    },
  });
  const fallbackHtml = await getResp;
  assert.equal(scheduledTimeoutMs, 4000);
  assert.equal(await fallbackHtml.text(), '<html>tank</html>');

  let headResp = null;
  swListeners.get('fetch')({
    request: { url: 'https://game.gundy.cn/tanke/', method: 'HEAD', headers: { get: () => null } },
    respondWith(p) {
      headResp = p;
    },
  });
  const headOk = await headResp;
  assert.equal(headOk.status, 200);
});

