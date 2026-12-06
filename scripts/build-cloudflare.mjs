import { cp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import './build-static.mjs';

// cf deploy --prebuilt consumes Cloudflare's v0 Build Output Specification.
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.cloudflare/output');
const worker = path.join(output, 'v0/workers/default');
await rm(output, { recursive: true, force: true });
await mkdir(worker, { recursive: true });
await cp(path.join(root, 'dist'), path.join(worker, 'assets'), { recursive: true });
for (const asset of [
  'sw.js',
  'portal/manifest.webmanifest',
  'portal/icon-192.png',
  'portal/icon-512.png',
  'portal/apple-touch-icon.png',
  'math-model-lab/index.html',
  'typo-detective/index.html',
  'phonics-train/index.html',
  'melody-maker/index.html',
  'mosaic-weaver/index.html',
]) {
  await stat(path.join(worker, 'assets', asset));
}
await writeFile(path.join(output, 'v0/config.json'), JSON.stringify({
  accountId: 'f182db92caee55b876494571e9103c0a',
  buildContext: { isPreview: false },
}, null, 2));
await writeFile(path.join(worker, 'worker.config.json'), JSON.stringify({
  name: 'web-child-game',
  compatibilityDate: '2026-10-01',
  domains: ['game.930316.xyz'],
  assets: {
    htmlHandling: 'auto-trailing-slash',
    notFoundHandling: 'none',
  },
}, null, 2));
console.log('Cloudflare assets ready; deploy with cf deploy --prebuilt --profile work');
