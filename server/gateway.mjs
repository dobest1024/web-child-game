import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};
const staticGames = new Set([
  'earth',
  'edu-game',
  'fanyingnengli',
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
  'circuit-lab',
  'paper-cut',
  'cube-unfold',
  'rhythm-kitchen',
  'gear-lab',
  'pet-reversi',
  'balance-scale',
  'idiom-quest',
  'maze-treasure',
  'number-slide',
  'one-stroke',
  'tangram',
  'zoo-2048',
  'hanzi-blocks',
  'little-shop',
  'little-railway',
  'robot-rescue',
  'potion-shop',
  'water-rescue',
  'math-defense',
  'mini-game',
  'pinyin-adventure',
  'poetry-adventure',
  'tanke',
  'word-adventure',
  'zhili',
]);
const reply = (res, code, text) => {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
};

export function createGateway({ root }) {
  const server = http.createServer(async (req, res) => {
    let url, route;
    try {
      url = new URL(req.url, 'http://localhost');
      route = decodeURIComponent(url.pathname);
    } catch {
      return reply(res, 400, '无效的地址');
    }
    if (
      route
        .split('/')
        .some((part) => part.startsWith('.') || part === 'node_modules') ||
      route.includes('\\') ||
      route.includes('\0')
    ) {
      return reply(res, 404, '页面不存在');
    }
    if (route === '/cube-game' || staticGames.has(route.slice(1))) {
      res.writeHead(302, { Location: `${url.pathname}/${url.search}` });
      return res.end();
    }
    if (!['GET', 'HEAD'].includes(req.method))
      return reply(res, 405, '不支持的请求方式');
    let base, relative;
    const first = route.split('/')[1];
    if (
      route === '/' ||
      route === '/index.html' ||
      route === '/play.html' ||
      route === '/sw.js'
    ) {
      base = root;
      relative = route === '/' ? 'index.html' : route.slice(1);
    } else if (first === 'portal') {
      base = path.join(root, 'portal');
      relative = route.slice('/portal/'.length);
    } else if (first === 'cube-game' || first === 'audio') {
      base = path.join(root, '.cache/cube-game');
      relative =
        first === 'audio' ? route.slice(1) : route.slice('/cube-game/'.length);
    } else if (staticGames.has(first)) {
      base = path.join(root, 'games', first);
      relative = route.slice(first.length + 2);
    } else {
      return reply(res, 404, '页面不存在');
    }
    try {
      let filename = path.resolve(base, relative || '.');
      let info = await stat(filename);
      if (info.isDirectory()) {
        if (!route.endsWith('/')) {
          res.writeHead(302, { Location: `${url.pathname}/${url.search}` });
          return res.end();
        }
        filename = path.join(filename, 'index.html');
        info = await stat(filename);
      }
      const actual = await realpath(filename);
      const basePath = await realpath(base);
      const type = types[path.extname(actual)];
      if (
        !actual.startsWith(`${basePath}${path.sep}`) ||
        !info.isFile() ||
        !type
      )
        return reply(res, 404, '页面不存在');
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(actual)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch {
      reply(res, 404, '页面不存在');
    }
  });
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => socket.destroy());
    try {
      new URL(req.url, 'http://localhost');
    } catch {
      return socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    }
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  });
  return server;
}
