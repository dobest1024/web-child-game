'use strict';

const SHELL_CACHE = 'lpi-shell-v1';
const RUNTIME_CACHE = 'lpi-runtime-v1';
const ACTIVE_CACHES = [SHELL_CACHE, RUNTIME_CACHE];
const NETWORK_TIMEOUT_MS = 4000;

const CORE_SHELL_URLS = [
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
  '/portal/icon-192.png',
  '/portal/apple-touch-icon.png',
  '/portal/manifest.webmanifest',
  '/portal/lab-kit/lab-kit.css',
  '/portal/lab-kit/lab-kit.js',
  '/portal/lab-kit/boot.js',
];

const STATIC_ASSET_RE =
  /\.(?:mp3|wav|ogg|svg|png|jpe?g|gif|ico|webp|woff2?|ttf|wasm)$/i;

function isCacheableResponse(response) {
  if (!response || response.status !== 200) return false;
  return (
    !response.type ||
    response.type === 'basic' ||
    response.type === 'default'
  );
}

async function matchFromCaches(request, url) {
  // Prefer RUNTIME_CACHE over install-time SHELL_CACHE so refreshed deployments win offline too.
  const runtimeCache = await caches.open(RUNTIME_CACHE);
  const runtimeExact = await runtimeCache.match(request);
  if (runtimeExact) return runtimeExact;

  const exact = await caches.match(request);
  if (exact) return exact;

  if (
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/play.html'
  ) {
    const runtimeByPath = await runtimeCache.match(url.pathname, {
      ignoreSearch: true,
    });
    if (runtimeByPath) return runtimeByPath;

    const byPath = await caches.match(url.pathname, { ignoreSearch: true });
    if (byPath) return byPath;
    if (url.pathname === '/') {
      const indexFallback = await caches.match('/index.html', {
        ignoreSearch: true,
      });
      if (indexFallback) return indexFallback;
    }
  }
  return undefined;
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  const hasRangeHeader =
    request.headers && typeof request.headers.get === 'function'
      ? Boolean(request.headers.get('range'))
      : false;

  // Never cache 206 Partial Content or non-200 responses.
  if (!hasRangeHeader && isCacheableResponse(response)) {
    const copy = response.clone();
    caches
      .open(RUNTIME_CACHE)
      .then((cache) => cache.put(request, copy))
      .catch(() => {});
  }
  return response;
}

async function networkFirst(request, url) {
  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => {
    if (controller) controller.abort();
  }, NETWORK_TIMEOUT_MS);

  try {
    const response = await fetch(
      request,
      controller ? { signal: controller.signal } : undefined,
    );
    clearTimeout(timer);

    if (isCacheableResponse(response)) {
      const copy = response.clone();
      const cache = await caches.open(RUNTIME_CACHE);
      await cache.put(request, copy);
      return response;
    }

    if (response && response.status >= 500) {
      const fallback = await matchFromCaches(request, url);
      if (fallback) return fallback;
    }
    return response;
  } catch (err) {
    clearTimeout(timer);
    const cached = await matchFromCaches(request, url);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        CORE_SHELL_URLS.map(async (assetUrl) => {
          const response = await fetch(assetUrl, { cache: 'no-cache' });
          if (isCacheableResponse(response)) {
            await cache.put(assetUrl, response);
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !ACTIVE_CACHES.includes(key))
          .map((staleKey) => caches.delete(staleKey)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!request || !request.url) return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js' || url.pathname.startsWith('/api/')) return;

  // Allow play.html's offline HEAD preflight to succeed when the target game is already cached.
  if (request.method === 'HEAD') {
    event.respondWith(
      fetch(request).catch(async (err) => {
        const cached = await caches.match(url.href, { ignoreSearch: true });
        if (cached) {
          return new Response(null, { status: 200, statusText: 'OK' });
        }
        throw err;
      }),
    );
    return;
  }

  if (request.method !== 'GET') return;

  if (STATIC_ASSET_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request, url));
  }
});
