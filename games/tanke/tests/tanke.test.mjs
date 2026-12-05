import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../', import.meta.url));

async function loadTankeRuntime(search = '') {
  const storage = new Map();
  const ctx = {
    location: { search },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    Input: {
      get: () => ({ x: 0, y: 0, dx: 0, dy: 0, fire: false, skill: false }),
      reset: () => {},
    },
    window: {},
    Math,
    console,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON,
    Int8Array,
    Uint8Array,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    escape,
    unescape,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const file of ['data.js', 'levels.js', 'meta.js', 'voice-map.js', 'audio.js', 'game.js', 'world.js', 'boss.js', 'tutorial.js']) {
    const src = await fs.readFile(path.join(dir, 'js', file), 'utf8');
    vm.runInContext(src, ctx, { filename: file });
  }
  return ctx;
}

test('Tank Adventure (200 levels + TTS + direct jump)', async (t) => {
  const ctx = await loadTankeRuntime();

  await t.test('has 200 levels, 20 worlds, 9 player tanks, and 80 unique bosses', () => {
    const stats = vm.runInContext(
      '({ levels: LEVELS.length, worlds: WORLDS.length, tanks: PLAYER_TANKS.length, bosses: BOSS_LIST.length })',
      ctx,
    );
    assert.equal(stats.levels, 200);
    assert.equal(stats.worlds, 20);
    assert.equal(stats.tanks, 9);
    assert.equal(stats.bosses, 80);
  });

  await t.test('checkLevels() passes on all 200 levels with zero errors', () => {
    const errs = vm.runInContext('checkLevels()', ctx);
    assert.deepEqual(Array.from(errs), []);
  });

  await t.test('every world has matching theme, BGM song, and trophy hat', () => {
    const issues = vm.runInContext(`(() => {
      const bad = [];
      for (const w of WORLDS) {
        if (!THEMES[w.theme]) bad.push('missing theme ' + w.theme);
        if (!SONGS[w.song]) bad.push('missing song ' + w.song);
        if (!SHOP.hat.some(h => h.id === w.trophy)) bad.push('missing hat ' + w.trophy);
      }
      return bad;
    })()`, ctx);
    assert.deepEqual(Array.from(issues), []);
  });

  await t.test('every boss skill is valid in boss.js doSkill()', async () => {
    const bossSrc = await fs.readFile(path.join(dir, 'js', 'boss.js'), 'utf8');
    const validSkills = new Set([...bossSrc.matchAll(/case\s+'([^']+)':/g)].map((m) => m[1]));
    const bossSkills = vm.runInContext(`(() => {
      const pairs = [];
      for (const [k, b] of Object.entries(BOSSES)) {
        const list = b.phases ? b.phases.flat() : (b.skills || []);
        for (const sk of list) pairs.push([k, sk]);
      }
      return pairs;
    })()`, ctx);
    for (const [bossKey, skill] of bossSkills) {
      assert.ok(validSkills.has(skill), `Boss ${bossKey} uses unsupported skill: ${skill}`);
    }
  });

  await t.test('can jump directly to and simulate levels across all 20 worlds (1..200) without errors', () => {
    const sampleLevels = [0, 9, 49, 99, 100, 112, 129, 149, 169, 189, 199];
    for (const li of sampleLevels) {
      vm.runInContext(`(() => {
        const g = buildGame(LEVELS[${li}], { tanks: [7, 8], diff: 1 });
        g.phase = 'play';
        for (let i = 0; i < 60; i++) updateGame(0.05);
        for (const p of g.players) { p.energy = 1; useSkill(p); }
        for (let i = 0; i < 20; i++) updateGame(0.05);
      })()`, ctx);
    }
  });

  await t.test('legacy v2/v3 saves migrate safely to v4 without losing stars, coins, or hats', () => {
    const migrated = vm.runInContext(`(() => {
      const old = {
        ver: 3,
        stars: Array.from({ length: 100 }, (_, i) => (i < 20 || i === 39 ? 3 : i === 99 ? 2 : 0)),
        coins: 420,
        tanks: [5, 6],
        diff: 1,
        mode: 2,
        lastLevel: 99,
        owned: { hat: { crown: 1 }, paint: { gold: 1 }, sticker: {} },
        up: { hp: 3, atk: 2, spd: 3, energy: 3 },
      };
      return fillSave(old);
    })()`, ctx);
    assert.equal(migrated.ver, 4);
    assert.equal(migrated.stars[0], 3);
    assert.equal(migrated.stars[19], 3);
    assert.equal(migrated.stars[99], 2);
    assert.equal(migrated.coins, 420);
    assert.equal(migrated.owned.hat.snailHat, 1);
    assert.equal(migrated.owned.hat.devilHorn, 1);
    assert.equal(migrated.tanks[0], 5);
  });

  await t.test('Gemini TTS voice manifest maps to real non-empty MP3 files and resolves dynamically', async () => {
    const map = vm.runInContext('VOICE_MAP', ctx);
    const entries = Object.entries(map);
    assert.ok(entries.length >= 100, `Expected >= 100 voice clips, got ${entries.length}`);
    for (const [text, relPath] of entries) {
      const fullPath = path.join(dir, relPath);
      const st = await fs.stat(fullPath);
      assert.ok(st.size > 800, `Voice file for "${text}" should be non-empty (${relPath})`);
    }
    assert.ok(vm.runInContext("resolveVoiceSrc('出发！')", ctx));
    assert.ok(vm.runInContext("resolveVoiceSrc('超级星河魔王来啦！')", ctx));
    assert.ok(vm.runInContext("resolveVoiceSrc('铁锤将军来啦！')", ctx), 'Non-world Boss falls back to Gemini generic boss intro');
    assert.ok(vm.runInContext("resolveVoiceSrc('打败铁锤将军啦！太棒了！')", ctx), 'Boss victory resolves to Gemini audio');
    assert.ok(vm.runInContext("resolveVoiceSrc('小兔得救啦！')", ctx), 'Friend rescue resolves to Gemini audio');
  });

  await t.test('index.html retains author credit, cache-busted v7 touch assets, and compliant portal back link', async () => {
    const html = await fs.readFile(path.join(dir, 'index.html'), 'utf8');
    assert.match(html, /作者：周逸卿/);
    assert.match(html, /<a\s[^>]*href=["']\/["'][^>]*target=["']_top["']/);
    assert.match(html, /href="style\.css\?v=7"/);
    assert.match(html, /src="js\/main\.js\?v=7"/);
    assert.doesNotMatch(html, /x-goog-api-key|AIzaSy|[?&]key=AQ\./);
  });

  await t.test('touch gameplay locks pull-down gestures while keeping menus scrollable and joystick clamped', async () => {
    const css = await fs.readFile(path.join(dir, 'style.css'), 'utf8');
    const mainJs = await fs.readFile(path.join(dir, 'js', 'main.js'), 'utf8');

    assert.match(css, /html,\s*body\s*\{[^}]*overscroll-behavior:\s*none[^}]*touch-action:\s*none/);
    assert.match(
      css,
      /body\.in-play,\s*#game,\s*#touchUI,\s*#joyBase,\s*#joyKnob,\s*#fireBtn,\s*#skillBtn\s*\{[^}]*touch-action:\s*none[^}]*overscroll-behavior:\s*none[^}]*-webkit-touch-callout:\s*none/s,
    );
    for (const selector of ['.panel', '#shopGrid', '#achGrid', '#bossGrid', '.all-worlds', '#tankGrid.many', '.ed-right', '#edThemes', '.card.wide']) {
      assert.ok(css.includes(selector), `Expected scrollable menu selector ${selector} in style.css`);
    }
    assert.match(css, /touch-action:\s*pan-y;\s*overscroll-behavior:\s*contain;\s*-webkit-overflow-scrolling:\s*touch;/);

    assert.match(mainJs, /document\.body\.classList\.toggle\('in-play',\s*id === 'play'\)/);
    assert.match(mainJs, /addEventListener\('touchstart',\s*preventPlayTouch,\s*\{\s*passive:\s*false\s*\}\)/);
    assert.match(mainJs, /addEventListener\('touchmove',\s*preventPlayTouch,\s*\{\s*passive:\s*false\s*\}\)/);
    assert.match(mainJs, /addEventListener\('gesturestart'/);
    assert.match(mainJs, /addEventListener\('gesturechange'/);

    // Extract and run clampJoyCenter directly against realistic touch-landscape dimensions.
    const clampFnMatch = mainJs.match(/function clampJoyCenter\(cx, cy\)\s*\{[\s\S]*?\n\}/);
    assert.ok(clampFnMatch, 'clampJoyCenter helper should exist in js/main.js');
    const clampCtx = { JOY_R: 60, innerWidth: 844, innerHeight: 390, Math, clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) };
    vm.createContext(clampCtx);
    vm.runInContext(clampFnMatch[0], clampCtx);
    assert.deepEqual({ ...clampCtx.clampJoyCenter(10, 5) }, { cx: 68, cy: 88 });
    assert.deepEqual({ ...clampCtx.clampJoyCenter(500, 600) }, { cx: 402, cy: 322 });
    assert.deepEqual({ ...clampCtx.clampJoyCenter(180, 220) }, { cx: 180, cy: 220 });
  });
});
