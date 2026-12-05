import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAppleTouchDevice,
  createFullscreenController,
} from '../portal/player.js';

const root = fileURLToPath(new URL('../', import.meta.url));

function createClassList() {
  const set = new Set();
  return {
    add: (name) => set.add(name),
    remove: (name) => set.delete(name),
    contains: (name) => set.has(name),
    toggle: (name, force) => {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    },
  };
}

function createTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, opts });
    },
    dispatch(type, event = {}) {
      let prevented = false;
      const evt = {
        ...event,
        preventDefault() {
          prevented = true;
        },
      };
      for (const entry of listeners.get(type) || []) entry.fn(evt);
      return { prevented, event: evt };
    },
    getListeners(type) {
      return listeners.get(type) || [];
    },
  };
}

function createMockEnv({
  fullscreenEnabled = true,
  requestFullscreenImpl,
  exitFullscreenImpl,
  nav = { userAgent: 'Mozilla/5.0 Chrome/130.0', platform: 'Win32', maxTouchPoints: 0 },
} = {}) {
  const docTarget = createTarget();
  const enterTarget = createTarget();
  const exitTarget = createTarget();
  let requestCalls = 0;
  let exitCalls = 0;
  let focusCalls = 0;

  const doc = {
    ...docTarget,
    fullscreenEnabled,
    fullscreenElement: null,
    documentElement: {
      classList: createClassList(),
      async requestFullscreen(options) {
        requestCalls += 1;
        if (requestFullscreenImpl) {
          return requestFullscreenImpl(options, doc);
        }
        doc.fullscreenElement = doc.documentElement;
        doc.dispatch('fullscreenchange');
      },
    },
    body: {
      classList: createClassList(),
    },
    async exitFullscreen() {
      exitCalls += 1;
      if (exitFullscreenImpl) {
        return exitFullscreenImpl(doc);
      }
      doc.fullscreenElement = null;
      doc.dispatch('fullscreenchange');
    },
  };

  const enterAttrs = new Map();
  const enterBtn = {
    ...enterTarget,
    hidden: false,
    textContent: '全屏 ⛶',
    setAttribute: (k, v) => enterAttrs.set(k, String(v)),
    getAttribute: (k) => enterAttrs.get(k),
  };
  const exitBtn = {
    ...exitTarget,
    hidden: true,
    textContent: '✕ 退出全屏',
  };
  const frame = {
    focus() {
      focusCalls += 1;
    },
  };

  const controller = createFullscreenController({
    doc,
    nav,
    enterBtn,
    exitBtn,
    getFrame: () => frame,
  });

  return {
    doc,
    enterBtn,
    exitBtn,
    controller,
    get requestCalls() {
      return requestCalls;
    },
    get exitCalls() {
      return exitCalls;
    },
    get focusCalls() {
      return focusCalls;
    },
  };
}

test('isAppleTouchDevice detects iOS and iPadOS touch devices without flagging desktop Macs', () => {
  assert.equal(
    isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5 }),
    true,
  );
  assert.equal(
    isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 }),
    true,
  );
  assert.equal(
    isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }),
    true,
  );
  assert.equal(
    isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }),
    false,
  );
  assert.equal(
    isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l', maxTouchPoints: 5 }),
    false,
  );
});

test('desktop fullscreen enters, ignores involuntary fullscreenchange, and exits only via exit button', async () => {
  let receivedOpts = null;
  const env = createMockEnv({
    requestFullscreenImpl: async (opts, doc) => {
      receivedOpts = opts;
      doc.fullscreenElement = doc.documentElement;
      doc.dispatch('fullscreenchange');
    },
  });

  await env.controller.enterFullscreen();
  assert.equal(env.controller.isFullscreen, true);
  assert.equal(env.requestCalls, 1);
  assert.deepEqual(receivedOpts, { navigationUI: 'hide' });
  assert.equal(env.doc.documentElement.classList.contains('is-fullscreen'), true);
  assert.equal(env.doc.body.classList.contains('is-fullscreen'), true);
  assert.equal(env.exitBtn.hidden, false);
  assert.ok(env.focusCalls >= 1);

  // Touchmove and gesture events on the player shell are blocked while fullscreen.
  assert.equal(env.doc.dispatch('touchmove').prevented, true);
  assert.equal(env.doc.dispatch('gesturestart').prevented, true);
  assert.equal(env.doc.dispatch('gesturechange').prevented, true);
  assert.equal(env.doc.getListeners('touchmove')[0].opts?.passive, false);

  // Involuntary browser drop (e.g. downward swipe / Esc) must NOT leave immersive fullscreen.
  env.doc.fullscreenElement = null;
  env.doc.dispatch('fullscreenchange');
  assert.equal(env.controller.isFullscreen, true);
  assert.equal(env.doc.documentElement.classList.contains('is-fullscreen'), true);
  assert.equal(env.doc.body.classList.contains('is-fullscreen'), true);
  assert.equal(env.exitBtn.hidden, false);

  // Explicit exit button leaves fullscreen cleanly.
  await env.controller.exitFullscreen();
  assert.equal(env.controller.isFullscreen, false);
  assert.equal(env.doc.documentElement.classList.contains('is-fullscreen'), false);
  assert.equal(env.doc.body.classList.contains('is-fullscreen'), false);
  assert.equal(env.exitBtn.hidden, true);
  assert.equal(env.doc.dispatch('touchmove').prevented, false);
});

test('explicit exit button also calls document.exitFullscreen when native fullscreen is still active', async () => {
  const env = createMockEnv();
  await env.controller.enterFullscreen();
  assert.equal(env.doc.fullscreenElement, env.doc.documentElement);

  await env.controller.exitFullscreen();
  assert.equal(env.exitCalls, 1);
  assert.equal(env.doc.fullscreenElement, null);
  assert.equal(env.controller.isFullscreen, false);
  assert.equal(env.exitBtn.hidden, true);
});

test('Apple touch devices skip native requestFullscreen and stay locked in immersive fullscreen', async () => {
  const env = createMockEnv({
    fullscreenEnabled: true,
    nav: {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    },
  });

  assert.equal(env.controller.isAppleTouch, true);
  await env.controller.enterFullscreen();
  assert.equal(env.requestCalls, 0);
  assert.equal(env.controller.isFullscreen, true);
  assert.equal(env.doc.documentElement.classList.contains('is-fullscreen'), true);
  assert.equal(env.doc.body.classList.contains('is-fullscreen'), true);
  assert.equal(env.exitBtn.hidden, false);
  assert.equal(env.enterBtn.textContent, '全屏 ⛶');

  await env.controller.exitFullscreen();
  assert.equal(env.exitCalls, 0);
  assert.equal(env.controller.isFullscreen, false);
  assert.equal(env.exitBtn.hidden, true);
});

test('failed native requestFullscreen falls back smoothly to immersive fullscreen without altering button label', async () => {
  const env = createMockEnv({
    requestFullscreenImpl: async () => {
      throw new Error('blocked');
    },
  });

  await env.controller.enterFullscreen();
  assert.equal(env.requestCalls, 1);
  assert.equal(env.controller.isFullscreen, true);
  assert.equal(env.doc.documentElement.classList.contains('is-fullscreen'), true);
  assert.equal(env.exitBtn.hidden, false);
  assert.equal(env.enterBtn.textContent, '全屏 ⛶');
});

test('play.html, portal/player.js, and portal/player.css uphold fullscreen lock contracts', async () => {
  const html = await fs.readFile(path.join(root, 'play.html'), 'utf8');
  const js = await fs.readFile(path.join(root, 'portal/player.js'), 'utf8');
  const css = await fs.readFile(path.join(root, 'portal/player.css'), 'utf8');

  assert.match(html, /id="fullscreen"/);
  assert.match(html, /id="exit-fullscreen"[^>]*class="exit-fullscreen"[^>]*hidden[^>]*aria-label="退出全屏"/s);
  assert.doesNotMatch(js, /if\s*\(\s*document\.fullscreenEnabled\s*\)\s*fullscreen\.hidden\s*=\s*false/);
  assert.doesNotMatch(js, /请使用单独打开/);
  assert.match(css, /html:has\(\.player-page\)[^{]*\{[^}]*overscroll-behavior:\s*none/);
  assert.match(css, /html\.is-fullscreen,\s*body\.is-fullscreen\s*\{[^}]*position:\s*fixed[^}]*100dvh[^}]*overscroll-behavior:\s*none[^}]*touch-action:\s*none/s);
  assert.match(css, /body\.is-fullscreen\s+\.player-bar\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.exit-fullscreen\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*9999/s);
  assert.match(css, /\.exit-fullscreen\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
});
