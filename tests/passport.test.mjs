import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories, games, gameLink } from '../portal/games.js';
import { illustration } from '../portal/art.js';
import {
  PASSPORT_KEY,
  SYNC_PREFIX,
  readPassportLedger,
  recordGameVisit,
  recordGamePlayTime,
  scanIslandProgress,
  getTodayKey,
  getDailyQuests,
  completeDailyQuest,
  isAllowedSyncKey,
  exportSyncCode,
  importSyncCode,
  mountPassportSection,
} from '../portal/passport.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function craftSignedSyncCode(rawJsonString) {
  const bytes = new TextEncoder().encode(rawJsonString);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64url = btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  let h = 0x811c9dc5;
  for (let i = 0; i < b64url.length; i += 1) {
    h ^= b64url.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const hex4 = (((h >>> 16) ^ (h & 0xffff)) & 0xffff).toString(16).padStart(4, '0');
  return `${SYNC_PREFIX}${hex4}.${b64url}`;
}

test('getTodayKey formats local Date as YYYY-MM-DD with zero-padding', () => {
  const localDate = new Date(2026, 4, 7, 9, 15, 0); // May 7, 2026 local time
  assert.equal(getTodayKey(localDate), '2026-05-07');

  const decDate = new Date(2026, 11, 19, 23, 59, 59); // Dec 19, 2026 local time
  assert.equal(getTodayKey(decDate), '2026-12-19');
});

test('recordGameVisit and recordGamePlayTime persist clean ledger under lpi:passport:v1', () => {
  const storage = createMemoryStorage();
  const t1 = new Date(2026, 5, 10, 16, 0, 0);
  const t2 = new Date(2026, 5, 10, 16, 2, 0);

  recordGameVisit('buoyancy-lab', storage, t1);
  recordGameVisit('buoyancy-lab', storage, t1);
  recordGamePlayTime('buoyancy-lab', 95, storage, t2);

  const raw = JSON.parse(storage.getItem(PASSPORT_KEY));
  assert.equal(raw.visited['buoyancy-lab'].opens, 2);
  assert.equal(raw.visited['buoyancy-lab'].playSeconds, 95);
  assert.equal(typeof raw.visited['buoyancy-lab'].lastAt, 'string');
  assert.deepEqual(raw.streak, { count: 0, lastCompleteDate: null });
});

test('scanIslandProgress returns empty state cleanly when storage has no progress', () => {
  const storage = createMemoryStorage();
  const summary = scanIslandProgress(games, storage);

  assert.deepEqual(summary.exploredIds, []);
  assert.equal(summary.completedLevelsCount, 0);
  assert.equal(summary.totalStars, 0);
  assert.equal(summary.zoneBadges.length, 7);

  const expectedZones = [
    '反应与动作',
    '数学与空间',
    '逻辑与思维',
    '科学探索',
    '语文英语',
    '音乐与魔方',
    '棋盘对战',
  ];
  assert.deepEqual(
    summary.zoneBadges.map((b) => b.name),
    expectedZones,
  );
  for (const badge of summary.zoneBadges) {
    assert.equal(badge.exploredCount, 0);
    assert.ok(badge.totalCount > 0);
    assert.equal(badge.unlocked, false);
    assert.equal(badge.mastered, false);
    assert.equal(badge.tier, 'none');
  }
});

test('scanIslandProgress aggregates passport visits, recent list, and diverse per-game save formats', () => {
  const storage = createMemoryStorage({
    // 科学探索 (5 games -> gold tier, mastered: true)
    'lpi:buoyancy-lab': JSON.stringify({ 1: 3, 2: 2 }), // 2 levels, 5 stars
    'states-lab-progress': JSON.stringify({ 1: { stars: 3 } }), // 1 level, 3 stars
    'planet-explorers-v1': JSON.stringify({ stars: 4, mission: 2 }), // 2 levels, 4 stars
    'gear_lab_progress': JSON.stringify({ 1: 2 }), // 1 level, 2 stars
    'lpi:magnet-lab': JSON.stringify({ 1: 3 }), // 1 level, 3 stars
    // 反应与动作 (3 games -> silver tier, mastered: true)
    'tanke-save-v2': JSON.stringify({ stars: [3, 2, 0, 1] }), // 3 levels, 6 stars
    'lpi:schulte-sprint': JSON.stringify({ 1: { stars: 3, bestMs: 9800 } }), // 1 level, 3 stars
    'lpi:recent': JSON.stringify(['mole-reflex']), // explored via recent
    // 数学与空间 (1 game -> bronze tier, unlocked: true, mastered: false)
    'math-defense-save-v1': JSON.stringify({
      grade: 2,
      levels: { '1-1': { stars: 3 }, '1-2': { stars: 2 } },
    }), // 2 levels, 5 stars
  });

  // 棋盘对战 visited via passport ledger
  recordGameVisit('gomoku-adventure', storage, new Date(2026, 5, 1, 10, 0, 0));

  const summary = scanIslandProgress(games, storage);
  assert.equal(summary.exploredIds.length, 10);
  assert.ok(summary.exploredIds.includes('buoyancy-lab'));
  assert.ok(summary.exploredIds.includes('states-lab'));
  assert.ok(summary.exploredIds.includes('earth'));
  assert.ok(summary.exploredIds.includes('gear-lab'));
  assert.ok(summary.exploredIds.includes('tanke'));
  assert.ok(summary.exploredIds.includes('mole-reflex'));
  assert.ok(summary.exploredIds.includes('math-defense'));
  assert.ok(summary.exploredIds.includes('gomoku-adventure'));

  // 2 + 1 + 2 + 1 + 1 + 3 + 1 + 2 = 13 completed levels
  assert.equal(summary.completedLevelsCount, 13);
  // Game stars (5+3+4+2+3+6+3+5 = 31) + 10 explored bonus stars = 41
  assert.equal(summary.totalStars, 41);

  const byZone = new Map(summary.zoneBadges.map((b) => [b.name, b]));
  assert.equal(byZone.get('科学探索').tier, 'gold');
  assert.equal(byZone.get('科学探索').unlocked, true);
  assert.equal(byZone.get('科学探索').mastered, true);

  assert.equal(byZone.get('反应与动作').tier, 'silver');
  assert.equal(byZone.get('反应与动作').exploredCount, 3);
  assert.equal(byZone.get('反应与动作').mastered, true);

  assert.equal(byZone.get('数学与空间').tier, 'bronze');
  assert.equal(byZone.get('数学与空间').unlocked, true);
  assert.equal(byZone.get('数学与空间').mastered, false);

  assert.equal(byZone.get('语文英语').tier, 'none');
  assert.equal(byZone.get('语文英语').unlocked, false);
});

test('getDailyQuests is deterministic per dateKey and picks balanced 3 brain-training slots', () => {
  const storage = createMemoryStorage();
  const q1 = getDailyQuests('2026-06-15', games, storage);
  const q2 = getDailyQuests('2026-06-15', games, storage);

  assert.equal(q1.length, 3);
  assert.deepEqual(
    q1.map((q) => q.game.id),
    q2.map((q) => q.game.id),
  );

  // Check slot titles & category balance across 10 consecutive dates
  const signatures = new Set();
  for (let day = 1; day <= 10; day += 1) {
    const dateKey = `2026-07-${String(day).padStart(2, '0')}`;
    const trio = getDailyQuests(dateKey, games, storage);
    assert.equal(trio.length, 3);
    assert.equal(trio[0].slotTitle, '⚡ 专注热身');
    assert.equal(trio[1].slotTitle, '📐 思维体操');
    assert.equal(trio[2].slotTitle, '🔬 探索与博弈');

    assert.equal(trio[0].game.category, '反应与动作');
    assert.ok(['数学与空间', '逻辑与思维'].includes(trio[1].game.category));
    assert.ok(
      ['科学探索', '语文英语', '音乐与魔方', '棋盘对战'].includes(
        trio[2].game.category,
      ),
    );
    assert.equal(new Set(trio.map((q) => q.game.id)).size, 3);
    signatures.add(trio.map((q) => q.game.id).join(','));
  }
  assert.ok(signatures.size >= 5, 'Daily quests should vary across different dates');
});

test('getDailyQuests marks quest done via >=90s play today or newly saved progress today', () => {
  const today = new Date(2026, 7, 20, 15, 30, 0);
  const dateKey = getTodayKey(today);
  const yesterday = new Date(2026, 7, 19, 15, 30, 0);

  const storage = createMemoryStorage();
  const initialQuests = getDailyQuests(dateKey, games, storage);
  assert.deepEqual(
    initialQuests.map((q) => q.done),
    [false, false, false],
  );

  const [slot1, slot2, slot3] = initialQuests;

  // Historical save from yesterday should NOT auto-complete today's quest
  recordGameVisit(slot3.game.id, storage, yesterday);
  storage.setItem(`lpi:${slot3.game.id}`, JSON.stringify({ 1: 3 }));

  // Slot 1 played >= 90s today -> done!
  recordGamePlayTime(slot1.game.id, 92, storage, today);

  // Slot 2 visited today (< 90s) + saved new progress -> done!
  recordGameVisit(slot2.game.id, storage, today);
  storage.setItem(`lpi:${slot2.game.id}`, JSON.stringify({ 1: 2 }));

  const updated = getDailyQuests(dateKey, games, storage);
  assert.equal(updated[0].done, true);
  assert.equal(updated[1].done, true);
  assert.equal(updated[2].done, false);
});

test('completeDailyQuest increments streak on consecutive full days and resets after a gap', () => {
  const storage = createMemoryStorage();

  // Day 1: 2026-09-01
  const d1 = '2026-09-01';
  const qDay1 = getDailyQuests(d1, games, storage);
  let res = completeDailyQuest(qDay1[0].game.id, d1, storage);
  assert.equal(res.allThreeDone, false);
  assert.equal(res.streak.count, 0);

  completeDailyQuest(qDay1[1].game.id, d1, storage);
  res = completeDailyQuest(qDay1[2].game.id, d1, storage);
  assert.equal(res.allThreeDone, true);
  assert.deepEqual(res.streak, { count: 1, lastCompleteDate: '2026-09-01' });

  // Duplicate completion on same day is idempotent
  res = completeDailyQuest(qDay1[2].game.id, d1, storage);
  assert.deepEqual(res.streak, { count: 1, lastCompleteDate: '2026-09-01' });

  // Day 2 (consecutive): 2026-09-02 -> streak becomes 2
  const d2 = '2026-09-02';
  for (const q of getDailyQuests(d2, games, storage)) {
    res = completeDailyQuest(q.game.id, d2, storage);
  }
  assert.deepEqual(res.streak, { count: 2, lastCompleteDate: '2026-09-02' });

  // Day 3 (consecutive): 2026-09-03 -> streak becomes 3
  const d3 = '2026-09-03';
  for (const q of getDailyQuests(d3, games, storage)) {
    res = completeDailyQuest(q.game.id, d3, storage);
  }
  assert.deepEqual(res.streak, { count: 3, lastCompleteDate: '2026-09-03' });

  // Gap! Skip 2026-09-04 and complete 2026-09-05 -> streak resets to 1
  const d5 = '2026-09-05';
  for (const q of getDailyQuests(d5, games, storage)) {
    res = completeDailyQuest(q.game.id, d5, storage);
  }
  assert.deepEqual(res.streak, { count: 1, lastCompleteDate: '2026-09-05' });
});

test('exportSyncCode and importSyncCode roundtrip progress and merge cleanly without wiping unrelated keys', () => {
  const sourceStorage = createMemoryStorage({
    'lpi:buoyancy-lab': JSON.stringify({ 1: 3, 2: 3 }),
    'tanke-save-v2': JSON.stringify({ stars: [3, 2, 1], note: '坦克小英雄' }),
    'balance-scale:progress': JSON.stringify({ 0: 3 }),
    'unrelated_local_pref': 'keep-out-of-export',
  });
  recordGameVisit('buoyancy-lab', sourceStorage, new Date(2026, 8, 10, 12, 0, 0));

  const code = exportSyncCode(sourceStorage);
  assert.match(code, /^LPI1\.[0-9a-f]{4}\.[A-Za-z0-9_-]+$/);

  const targetStorage = createMemoryStorage({
    'existing_parent_note': 'do-not-wipe-me',
  });
  recordGameVisit('gomoku-adventure', targetStorage, new Date(2026, 8, 9, 12, 0, 0));

  const result = importSyncCode(code, targetStorage);
  assert.equal(result.ok, true);
  assert.equal(result.importedKeys, 4); // lpi:passport:v1 + 3 game keys
  assert.equal(targetStorage.getItem('existing_parent_note'), 'do-not-wipe-me');
  assert.equal(targetStorage.getItem('unrelated_local_pref'), null);
  assert.deepEqual(
    JSON.parse(targetStorage.getItem('tanke-save-v2')),
    { stars: [3, 2, 1], note: '坦克小英雄' },
  );

  // Merged passport ledger keeps both buoyancy-lab and gomoku-adventure visits
  const mergedLedger = readPassportLedger(targetStorage);
  assert.ok(mergedLedger.visited['buoyancy-lab']);
  assert.ok(mergedLedger.visited['gomoku-adventure']);
});

test('importSyncCode rejects bad prefix, malformed structure, and tampered checksum', () => {
  const storage = createMemoryStorage({ 'lpi:view': 'card' });
  const validCode = exportSyncCode(storage);

  assert.equal(importSyncCode('', storage).ok, false);
  assert.equal(importSyncCode('LPI2.abcd.efgh', storage).ok, false);
  assert.equal(importSyncCode('LPI1.abcd', storage).ok, false);

  // Flip one hex nibble in checksum
  const [prefix, checksum, payload] = validCode.split('.');
  const flippedFirst = (parseInt(checksum[0], 16) ^ 0x1).toString(16);
  const tamperedChecksumCode = `${prefix}.${flippedFirst}${checksum.slice(1)}.${payload}`;
  const badCheck = importSyncCode(tamperedChecksumCode, storage);
  assert.equal(badCheck.ok, false);
  assert.match(badCheck.error, /校验/);

  // Tamper payload character while keeping checksum
  const lastChar = payload.at(-1) === 'A' ? 'B' : 'A';
  const tamperedPayloadCode = `${prefix}.${checksum}.${payload.slice(0, -1)}${lastChar}`;
  assert.equal(importSyncCode(tamperedPayloadCode, storage).ok, false);
});

test('importSyncCode rejects non-object JSON and oversized (>64KB) payloads', () => {
  const storage = createMemoryStorage();

  for (const nonObj of ['[1,2,3]', '"just-a-string"', '42', 'null']) {
    const crafted = craftSignedSyncCode(nonObj);
    const res = importSyncCode(crafted, storage);
    assert.equal(res.ok, false);
  }

  const hugeJson = JSON.stringify({ 'lpi:buoyancy-lab': 'x'.repeat(70 * 1024) });
  const hugeCode = craftSignedSyncCode(hugeJson);
  const hugeRes = importSyncCode(hugeCode, storage);
  assert.equal(hugeRes.ok, false);
  assert.match(hugeRes.error, /64KB|上限|长度/);
});

test('key whitelist blocks arbitrary, prototype, and credential keys on both export and import', () => {
  assert.equal(isAllowedSyncKey('lpi:passport:v1'), true);
  assert.equal(isAllowedSyncKey('lpi:buoyancy-lab'), true);
  assert.equal(isAllowedSyncKey('states-lab-progress'), true);
  assert.equal(isAllowedSyncKey('tanke-save-v2'), true);

  assert.equal(isAllowedSyncKey('auth_token'), false);
  assert.equal(isAllowedSyncKey('user_jwt'), false);
  assert.equal(isAllowedSyncKey('ecsyRemoteId'), false);
  assert.equal(isAllowedSyncKey('__proto__'), false);
  assert.equal(isAllowedSyncKey('constructor'), false);

  // Crafted valid-checksum code attempting to smuggle disallowed keys
  const smuggledJson = JSON.stringify({
    auth_token: 'stolen',
    admin_secret: '1',
    'lpi:mole-reflex': '{"1":3}',
  });
  const smuggledCode = craftSignedSyncCode(smuggledJson);
  const target = createMemoryStorage();
  const res = importSyncCode(smuggledCode, target);

  assert.equal(res.ok, true);
  assert.equal(res.importedKeys, 1);
  assert.equal(target.getItem('auth_token'), null);
  assert.equal(target.getItem('admin_secret'), null);
  assert.equal(target.getItem('lpi:mole-reflex'), '{"1":3}');
});

test('mountPassportSection renders quests, streak, modal badge wall, and handles quest completion', () => {
  const storage = createMemoryStorage();
  const fixedNow = () => new Date(2026, 9, 12, 10, 0, 0);
  const listeners = new Map();

  const container = {
    innerHTML: '',
    ownerDocument: {
      body: {
        classList: {
          classes: new Set(),
          toggle(cls, force) {
            if (force) this.classes.add(cls);
            else this.classes.delete(cls);
          },
        },
      },
      addEventListener() {},
      removeEventListener() {},
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
    querySelector() {
      return null;
    },
  };

  const controller = mountPassportSection(container, {
    games,
    categories,
    gameLink,
    illustration,
    storage,
    now: fixedNow,
  });

  assert.ok(container.innerHTML.includes('今日 15 分钟科学练脑（3 关）'));
  assert.ok(container.innerHTML.includes('小岛探险护照'));
  assert.ok(container.innerHTML.includes('去挑战 →'));
  assert.ok(container.innerHTML.includes('7 大主题岛徽章墙'));
  assert.ok(container.innerHTML.includes('跨设备存档口令'));

  // Simulate clicking Complete Check-in on today's first quest
  const todayQuests = getDailyQuests('2026-10-12', games, storage);
  const clickHandler = listeners.get('click');
  clickHandler({
    target: {
      closest(sel) {
        if (sel === '[data-quest-complete]') {
          return { getAttribute: () => todayQuests[0].game.id };
        }
        return null;
      },
    },
  });

  assert.ok(container.innerHTML.includes('✓ 已完成'));
  assert.ok(container.innerHTML.includes('今日进度 1/3'));

  controller.openModal();
  assert.equal(
    container.ownerDocument.body.classList.classes.has('has-passport-modal'),
    true,
  );
  controller.closeModal();
  assert.equal(
    container.ownerDocument.body.classList.classes.has('has-passport-modal'),
    false,
  );
  controller.destroy();
});

test('streak handles leap-year February 29 and year-end December 31 boundaries', () => {
  const storage = createMemoryStorage();

  for (const dateKey of ['2028-02-28', '2028-02-29', '2028-03-01']) {
    for (const q of getDailyQuests(dateKey, games, storage)) {
      completeDailyQuest(q.game.id, dateKey, storage);
    }
  }
  assert.deepEqual(readPassportLedger(storage).streak, {
    count: 3,
    lastCompleteDate: '2028-03-01',
  });

  for (const dateKey of ['2028-12-31', '2029-01-01']) {
    for (const q of getDailyQuests(dateKey, games, storage)) {
      completeDailyQuest(q.game.id, dateKey, storage);
    }
  }
  assert.deepEqual(readPassportLedger(storage).streak, {
    count: 2,
    lastCompleteDate: '2029-01-01',
  });
});

test('exportSyncCode caps at 120 keys and importSyncCode rejects >120 key payloads', () => {
  const manyEntries = {};
  for (let i = 1; i <= 135; i += 1) {
    manyEntries[`lpi:test-slot-${i}`] = JSON.stringify({ 1: 3 });
  }
  const source = createMemoryStorage(manyEntries);
  const exported = exportSyncCode(source);

  const dest = createMemoryStorage();
  const importRes = importSyncCode(exported, dest);
  assert.equal(importRes.ok, true);
  assert.equal(importRes.importedKeys, 120);

  // Crafted 125-key payload must be rejected by importSyncCode
  const tooManyCode = craftSignedSyncCode(JSON.stringify(manyEntries));
  const rejected = importSyncCode(tooManyCode, createMemoryStorage());
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /120|上限/);
});

test('passport helpers degrade gracefully when localStorage throws or holds corrupted JSON', () => {
  const brokenStorage = {
    getItem() {
      throw new Error('QuotaExceeded / SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceeded / SecurityError');
    },
  };

  assert.doesNotThrow(() => recordGameVisit('tanke', brokenStorage));
  assert.doesNotThrow(() => recordGamePlayTime('tanke', 120, brokenStorage));
  const scan = scanIslandProgress(games, brokenStorage);
  assert.equal(scan.exploredIds.length, 0);
  assert.equal(getDailyQuests('2026-12-06', games, brokenStorage).length, 3);

  const corruptStorage = createMemoryStorage({
    [PASSPORT_KEY]: '{not-valid-json',
    'lpi:buoyancy-lab': '{corrupt',
  });
  const scanCorrupt = scanIslandProgress(games, corruptStorage);
  assert.ok(scanCorrupt.exploredIds.includes('buoyancy-lab'));
  assert.equal(scanCorrupt.completedLevelsCount, 0);
});

test('portal/passport.js and portal/passport.css contain zero external URLs and support mobile/reduced-motion', async () => {
  const jsSource = await fs.readFile(path.join(rootDir, 'portal/passport.js'), 'utf8');
  const cssSource = await fs.readFile(path.join(rootDir, 'portal/passport.css'), 'utf8');

  // Strip official SVG namespace if any, then assert zero http:// or https:// URLs
  const jsWithoutSvgNs = jsSource.replaceAll('http://www.w3.org/2000/svg', '');
  assert.equal(/https?:\/\//i.test(jsWithoutSvgNs), false);
  assert.equal(/https?:\/\//i.test(cssSource), false);

  assert.match(cssSource, /@media\s*\(max-width:\s*639px\)/);
  assert.match(cssSource, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});
