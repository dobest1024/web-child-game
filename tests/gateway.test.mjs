import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createGateway } from '../server/gateway.mjs';
import { categories, games, matchesAudienceFilter } from '../portal/games.js';
import { illustration } from '../portal/art.js';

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
    'all 64 game entries open, including the built cube game',
    async () => {
      assert.equal(games.length, 64);
      assert.equal(new Set(games.map((game) => game.id)).size, games.length);
      assert.equal(games.some((game) => game.id === 'wuziqi'), false);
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
  await t.test('forty-eight reaction, science, thinking, learning, music, board, and puzzle games expose their entry assets', async () => {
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
      'melody-maker',
      'mosaic-weaver',
      'math-model-lab',
      'typo-detective',
      'phonics-train',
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
  await t.test('audio credit files and phonics word audio are served with expected MIME types', async () => {
    for (const game of ['word-adventure', 'pinyin-adventure', 'poetry-adventure', 'hanzi-blocks', 'tanke', 'shape-counter', 'area-builder', 'buoyancy-lab', 'magnet-lab', 'lever-pulley-lab', 'acid-base-lab', 'sound-wave-lab', 'plant-greenhouse', 'circuit-lab', 'laser-mirror', 'pendulum-friction-lab', 'heat-transfer-lab', 'shadow-eclipse-lab', 'dissolve-filter-lab', 'states-lab', 'punctuation-theater', 'world-atlas', 'mole-reflex', 'stroop-dash', 'schulte-sprint', 'sky-catcher', 'xiangqi-master', 'weiqi-academy', 'chess-kingdom', 'jungle-chess', 'gomoku-adventure', 'melody-maker', 'mosaic-weaver', 'math-model-lab', 'typo-detective', 'phonics-train']) {
      const response = await fetch(`${base}/${game}/audio/CREDITS.txt`);
      assert.equal(response.status, 200, game);
      assert.match(response.headers.get('content-type'), /^text\/plain/);
    }
    const catAudio = await fetch(`${base}/phonics-train/audio/words/cat.mp3`);
    assert.equal(catAudio.status, 200);
    assert.match(catAudio.headers.get('content-type'), /^audio\/mpeg/);
    assert.ok(Number(catAudio.headers.get('content-length')) > 1000);
  });
  await t.test(
    'PWA service worker, webmanifest, and app icons are served with proper MIME types',
    async () => {
      const swRes = await fetch(`${base}/sw.js`);
      assert.equal(swRes.status, 200);
      assert.match(swRes.headers.get('content-type'), /^text\/javascript/);

      const manifestRes = await fetch(`${base}/portal/manifest.webmanifest`);
      assert.equal(manifestRes.status, 200);
      assert.match(
        manifestRes.headers.get('content-type'),
        /^application\/manifest\+json/,
      );

      for (const iconPath of [
        '/portal/icon-192.png',
        '/portal/icon-512.png',
        '/portal/apple-touch-icon.png',
      ]) {
        const iconRes = await fetch(`${base}${iconPath}`);
        assert.equal(iconRes.status, 200, iconPath);
        assert.equal(iconRes.headers.get('content-type'), 'image/png', iconPath);
      }
    },
  );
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
        '/melody-maker',
        '/mosaic-weaver',
        '/math-model-lab',
        '/typo-detective',
        '/phonics-train',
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
  await t.test(
    'matchesAudienceFilter and 64-game ageBand / twoPlayer metadata stay consistent',
    () => {
      assert.equal(categories.length, 7);
      const musicZone = categories.find((c) => c.name === '音乐与魔方');
      assert.ok(musicZone);
      assert.equal(
        musicZone.description,
        '旋律编曲、对称织锦、调色魔法与魔方，感受音乐与空间艺术之美。',
      );

      const cubeSvg = illustration('cube');
      for (const game of games) {
        assert.ok(
          ['low', 'high', 'all'].includes(game.ageBand),
          `${game.id} must declare valid ageBand`,
        );
        if (game.art !== 'cube') {
          assert.notEqual(
            illustration(game.art),
            cubeSvg,
            `${game.id} must have dedicated cover illustration (${game.art})`,
          );
        }
      }

      assert.equal(
        games.filter((g) => matchesAudienceFilter(g, 'all')).length,
        64,
      );
      const lowGames = games.filter((g) => matchesAudienceFilter(g, 'low'));
      const highGames = games.filter((g) => matchesAudienceFilter(g, 'high'));
      const twoPlayerGames = games.filter((g) =>
        matchesAudienceFilter(g, 'twoPlayer'),
      );

      assert.ok(lowGames.some((g) => g.id === 'phonics-train'));
      assert.equal(lowGames.some((g) => g.id === 'math-model-lab'), false);
      assert.ok(highGames.some((g) => g.id === 'math-model-lab'));
      assert.equal(highGames.some((g) => g.id === 'phonics-train'), false);
      assert.ok(lowGames.some((g) => g.id === 'typo-detective'));
      assert.ok(highGames.some((g) => g.id === 'typo-detective'));

      assert.deepEqual(
        twoPlayerGames.map((g) => g.id).sort(),
        [
          'animal-ludo',
          'chess-kingdom',
          'gomoku-adventure',
          'jungle-chess',
          'pet-reversi',
          'tanke',
          'weiqi-academy',
          'xiangqi-master',
        ],
      );
      assert.equal(matchesAudienceFilter(null, 'all'), false);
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
