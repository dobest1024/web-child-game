import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
function run(script, cwd) {
  const result = spawnSync(process.execPath, [script], { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Build failed: ${script}`);
}
run('scripts/build.mjs', root);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'play.html', 'sw.js', 'portal']) {
  await cp(path.join(root, file), path.join(output, file), { recursive: true });
}
const publicExtensions = new Set(['.html', '.js', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.mp3', '.wav', '.ogg', '.woff', '.woff2', '.ttf', '.wasm', '.txt']);
async function copyPublic(source, target) {
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'dist', 'docs', 'tests', 'tools', 'artifacts'].includes(entry.name)) continue;
    const from = path.join(source, entry.name), to = path.join(target, entry.name);
    if (entry.isDirectory()) await copyPublic(from, to);
    else if (entry.isFile() && publicExtensions.has(path.extname(entry.name))) await cp(from, to);
  }
}
for (const game of ['earth', 'edu-game', 'fanyingnengli', 'mole-reflex', 'stroop-dash', 'schulte-sprint', 'sky-catcher', 'area-builder', 'buoyancy-lab', 'magnet-lab', 'lever-pulley-lab', 'acid-base-lab', 'sound-wave-lab', 'plant-greenhouse', 'pendulum-friction-lab', 'heat-transfer-lab', 'shadow-eclipse-lab', 'dissolve-filter-lab', 'states-lab', 'punctuation-theater', 'world-atlas', 'shape-counter', 'mineral-scale', 'wind-sailor', 'traffic-jam', 'fraction-pizza', 'laser-mirror', 'animal-ludo', 'xiangqi-master', 'weiqi-academy', 'chess-kingdom', 'jungle-chess', 'gomoku-adventure', 'melody-maker', 'mosaic-weaver', 'math-model-lab', 'typo-detective', 'phonics-train', 'circuit-lab', 'paper-cut', 'cube-unfold', 'rhythm-kitchen', 'gear-lab', 'pet-reversi', 'balance-scale', 'idiom-quest', 'maze-treasure', 'number-slide', 'one-stroke', 'tangram', 'zoo-2048', 'hanzi-blocks', 'little-shop', 'little-railway', 'robot-rescue', 'potion-shop', 'water-rescue', 'math-defense', 'mini-game', 'pinyin-adventure', 'poetry-adventure', 'tanke', 'word-adventure', 'zhili']) {
  await copyPublic(path.join(root, 'games', game), path.join(output, game));
}
await cp(path.join(root, '.cache/cube-game'), path.join(output, 'cube-game'), { recursive: true });
// The original voice manifest uses /audio, shared by all Cube Island lessons.
await cp(path.join(root, '.cache/cube-game/audio'), path.join(output, 'audio'), { recursive: true });
console.log(`Static preview ready: ${output} (64 games)`);
