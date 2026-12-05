import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('starting or cancelling a Morse sequence stops its queued notes and completes its control callback', async () => {
  const source = (await readFile(new URL('../audio.js', import.meta.url), 'utf8'))
    .replace('export const sound =', 'globalThis.sound =');
  const tasks = new Map();
  let id = 0;
  const context = vm.createContext({ window: {}, setTimeout: fn => { tasks.set(++id, fn); return id; }, clearTimeout: id => tasks.delete(id) });
  vm.runInContext(source, context);
  const { sound } = context;
  let played = 0;
  let completed = 0;
  sound.playMorseTone = () => played++;
  sound.playMorseSequence('... --- ...', () => completed++);
  sound.playMorseSequence('.');
  assert.equal(completed, 1);
  for (const [id, fn] of [...tasks]) { tasks.delete(id); fn(); }
  assert.equal(played, 1);
  sound.playMorseSequence('---');
  sound.stopMorseSequence();
  assert.equal(tasks.size, 0);
});
