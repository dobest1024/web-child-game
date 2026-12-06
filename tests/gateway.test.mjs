import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createGateway } from '../server/gateway.mjs';
import { games } from '../portal/games.js';

function rawRequest(port, request) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.end(request));
    let response = '';
    socket.setTimeout(3000, () => socket.destroy(new Error('request timed out')));
    socket.on('data', (chunk) => { response += chunk; });
    socket.on('error', reject);
    socket.on('close', () => resolve(response));
  });
}

test('unified game gateway', async (t) => {
  const gateway = createGateway({
    root: fileURLToPath(new URL('../', import.meta.url)),
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${gateway.address().port}`;
  t.after(() => {
    gateway.closeAllConnections();
    gateway.close();
  });

  await t.test(
    'all 60 game entries open, including the built cube game',
    async () => {
      assert.equal(games.length, 60);
      assert.equal(new Set(games.map((game) => game.id)).size, games.length);
      for (const game of games) {
        const response = await fetch(`${base}${game.path}`);
        assert.equal(response.status, 200, game.title);
        const body = await response.text();
        assert.ok(
          /<title[>\s]/i.test(body),
          `${game.title} should return its HTML entry point`,
        );
      }
    },
  );
  await t.test('railway modules and styles are public, missing assets return 404', async () => {
    for (const asset of ['game.js', 'engine.js', 'levels.js', 'art.js', 'style.css', 'audio.js']) {
      const response = await fetch(`${base}/little-railway/${asset}`);
      assert.equal(response.status, 200, asset);
      assert.match(response.headers.get('content-type'), asset.endsWith('.css') ? /text\/css/ : /javascript/);
    }
    assert.equal((await fetch(`${base}/little-railway/missing.js`)).status, 404);
    assert.equal((await fetch(`${base}/little-railway/`, { method: 'POST' })).status, 405);
  });
  await t.test('robot rescue assets are served with correct MIME types and safe errors', async () => {
    for (const asset of ['game.js', 'engine.js', 'levels.js', 'art.js', 'audio.js', 'style.css']) {
      const response = await fetch(`${base}/robot-rescue/${asset}`);
      assert.equal(response.status, 200, asset);
      assert.match(response.headers.get('content-type'), asset.endsWith('.css') ? /text\/css/ : /javascript/);
    }
    assert.equal((await fetch(`${base}/robot-rescue/missing.js`)).status, 404);
    assert.equal((await fetch(`${base}/robot-rescue/`, { method: 'POST' })).status, 405);
  });
  await t.test('puzzle games expose their entry assets and reject missing paths', async () => {
    for (const game of ['water-rescue', 'potion-shop']) {
      const response = await fetch(`${base}/${game}/`);
      assert.equal(response.status, 200, game);
      const html = await response.text();
      const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)].map((match) => match[1]);
      assert.ok(assets.length >= 2, `${game} must link its logic and styles`);
      for (const asset of assets) {
        const url = new URL(asset, `${base}/${game}/`);
        assert.equal(url.origin, base, `${game} assets are self-contained`);
        const served = await fetch(url);
        assert.equal(served.status, 200, `${game}: ${asset}`);
        assert.match(served.headers.get('content-type'), asset.endsWith('.css') ? /text\/css/ : /javascript/);
      }
      assert.equal((await fetch(`${base}/${game}/missing.js`)).status, 404);
      assert.equal((await fetch(`${base}/${game}/`, { method: 'POST' })).status, 405);
    }
  });
  await t.test('forty-three reaction, science, thinking, learning, board, and puzzle games expose their entry assets', async () => {
    for (const game of [
      'mole-reflex',
      'stroop-dash',
      'schulte-sprint',
      'sky-catcher',
      'area-builder',
      'buoyancy-lab',
      'magnet-lab',
      'lever-pulley-lab',
      'acid-base-lab',
      'sound-wave-lab',
      'plant-greenhouse',
      'pendulum-friction-lab',
      'heat-transfer-lab',
      'shadow-eclipse-lab',
      'dissolve-filter-lab',
      'states-lab',
      'punctuation-theater',
      'world-atlas',
      'shape-counter',
      'mineral-scale',
      'wind-sailor',
      'gear-lab',
      'pet-reversi',
      'circuit-lab',
      'paper-cut',
      'cube-unfold',
      'rhythm-kitchen',
      'traffic-jam',
      'fraction-pizza',
      'laser-mirror',
      'animal-ludo',
      'xiangqi-master',
      'weiqi-academy',
      'chess-kingdom',
      'jungle-chess',
      'gomoku-adventure',
      'number-slide',
      'tangram',
      'one-stroke',
      'zoo-2048',
      'idiom-quest',
      'balance-scale',
      'maze-treasure',
    ]) {
      const response = await fetch(`${base}/${game}/`);
      assert.equal(response.status, 200, game);
      const html = await response.text();
      const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)].map((match) => match[1]);
      assert.ok(assets.length >= 2, `${game} must link its logic and styles`);
      for (const asset of assets) {
        const url = new URL(asset, `${base}/${game}/`);
        assert.equal(url.origin, base, `${game} assets are self-contained`);
        const served = await fetch(url);
        assert.equal(served.status, 200, `${game}: ${asset}`);
        assert.match(served.headers.get('content-type'), asset.endsWith('.css') ? /text\/css/ : /javascript/);
      }
      assert.equal((await fetch(`${base}/${game}/missing.js`)).status, 404);
      assert.equal((await fetch(`${base}/${game}/`, { method: 'POST' })).status, 405);
    }
  });
  await t.test('in-game links back to the portal leave the player iframe and do not block on external Google Fonts', async () => {
    for (const game of games) {
      const html = await (await fetch(`${base}${game.path}`)).text();
      assert.doesNotMatch(html, /fonts\.googleapis\.com/, `${game.title} should not block on Google Fonts`);
      for (const [anchor] of html.matchAll(/<a\s[^>]*href=["']\/["'][^>]*>/g))
        assert.match(anchor, /target=["']_top["']/, `${game.title}: ${anchor}`);
    }
  });
  await t.test('audio credit files are served as plain text', async () => {
    for (const game of ['word-adventure', 'pinyin-adventure', 'poetry-adventure', 'hanzi-blocks', 'tanke', 'shape-counter', 'area-builder', 'buoyancy-lab', 'magnet-lab', 'lever-pulley-lab', 'acid-base-lab', 'sound-wave-lab', 'plant-greenhouse', 'circuit-lab', 'laser-mirror', 'pendulum-friction-lab', 'heat-transfer-lab', 'shadow-eclipse-lab', 'dissolve-filter-lab', 'states-lab', 'punctuation-theater', 'world-atlas', 'mole-reflex', 'stroop-dash', 'schulte-sprint', 'sky-catcher', 'xiangqi-master', 'weiqi-academy', 'chess-kingdom', 'jungle-chess', 'gomoku-adventure']) {
      const response = await fetch(`${base}/${game}/audio/CREDITS.txt`);
      assert.equal(response.status, 200, game);
      assert.match(response.headers.get('content-type'), /^text\/plain/);
    }
  });
  await t.test(
    'home and player are served; HTML HEAD has no body',
    async () => {
      for (const route of ['/', '/play.html?game=cube']) {
        const response = await fetch(`${base}${route}`, { method: 'HEAD' });
        assert.equal(response.status, 200);
        assert.equal(await response.text(), '');
        assert.match(response.headers.get('content-type'), /text\/html/);
      }
    },
  );
  await t.test('malformed upgrade URLs are rejected without stopping the gateway', async () => {
    const response = await rawRequest(gateway.address().port,
      'GET http://[ HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    assert.match(response, /^HTTP\/1.1 400/);
    assert.equal((await fetch(`${base}/`)).status, 200);
  });
  await t.test(
    'directory redirects preserve relative asset loading',
    async () => {
      for (const route of [
        '/cube-game',
        '/earth',
        '/little-railway',
        '/robot-rescue',
        '/water-rescue',
        '/potion-shop',
        '/traffic-jam',
        '/fraction-pizza',
        '/laser-mirror',
        '/animal-ludo',
        '/xiangqi-master',
        '/weiqi-academy',
        '/chess-kingdom',
        '/jungle-chess',
        '/gomoku-adventure',
        '/circuit-lab',
        '/paper-cut',
        '/cube-unfold',
        '/rhythm-kitchen',
        '/gear-lab',
        '/pet-reversi',
        '/mineral-scale',
        '/wind-sailor',
        '/mole-reflex',
        '/stroop-dash',
        '/schulte-sprint',
        '/sky-catcher',
        '/area-builder',
        '/buoyancy-lab',
        '/magnet-lab',
        '/lever-pulley-lab',
        '/acid-base-lab',
        '/sound-wave-lab',
        '/plant-greenhouse',
        '/pendulum-friction-lab',
        '/heat-transfer-lab',
        '/shadow-eclipse-lab',
        '/dissolve-filter-lab',
        '/states-lab',
        '/punctuation-theater',
        '/world-atlas',
        '/shape-counter',
        '/number-slide',
        '/tangram',
        '/one-stroke',
        '/zoo-2048',
        '/idiom-quest',
        '/balance-scale',
        '/maze-treasure',
        '/mini-game/wuziqi',
      ]) {
        const response = await fetch(`${base}${route}`, { redirect: 'manual' });
        assert.equal(response.status, 302, route);
        assert.equal(response.headers.get('location'), `${route}/`);
      }
    },
  );
  await t.test(
    'private files, unknown routes and malformed paths are not served',
    async () => {
      for (const route of [
        '/package.json',
        '/.git/config',
        '/tanke/docs/01-设计理念.md',
        '/earth/%2e%2e%2fpackage.json',
        '/cube-game/node_modules/ws/package.json',
        '/food-chain/',
        '/ai-edu/',
        '/mini-game/weiqi/',
        '/missing',
      ]) {
        assert.equal((await fetch(`${base}${route}`)).status, 404, route);
      }
      assert.equal((await fetch(`${base}/%E0%A4`)).status, 400);
      assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
    },
  );
});

test('failed startup reports a nonzero exit status', async () => {
  const child = spawn(process.execPath, ['server/start.mjs'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, PORT: 'invalid' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(15000) });
  assert.equal(code, 1, stderr);
  assert.match(stderr, /port/);
});
