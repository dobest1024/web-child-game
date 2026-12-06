import {
  categories as defaultCategories,
  games as defaultGames,
  gameLink as defaultGameLink,
} from './games.js';
import { illustration as defaultIllustration } from './art.js';

export const PASSPORT_KEY = 'lpi:passport:v1';
export const SYNC_PREFIX = 'LPI1.';

const RECENT_KEY = 'lpi:recent';
const MAX_SYNC_KEYS = 120;
const MAX_SYNC_BYTES = 64 * 1024;
const DAILY_PLAY_THRESHOLD_SECONDS = 90;

export const ZONE_DEFINITIONS = [
  { name: '反应与动作', icon: '⚡', tone: 'amber', badgeTitle: '闪电反应章' },
  { name: '数学与空间', icon: '📐', tone: 'mint', badgeTitle: '几何空间章' },
  { name: '逻辑与思维', icon: '🧩', tone: 'indigo', badgeTitle: '巧思逻辑章' },
  { name: '科学探索', icon: '🔬', tone: 'sky', badgeTitle: '科学发现章' },
  { name: '语文英语', icon: '📖', tone: 'rose', badgeTitle: '语林博学章' },
  { name: '音乐与魔方', icon: '🎨', tone: 'peach', badgeTitle: '色彩魔方章' },
  { name: '棋盘对战', icon: '♟️', tone: 'slate', badgeTitle: '棋道博弈章' },
];

const QUEST_SLOTS = [
  {
    slot: 1,
    slotTitle: '⚡ 专注热身',
    minutes: 5,
    categories: ['反应与动作'],
  },
  {
    slot: 2,
    slotTitle: '📐 思维体操',
    minutes: 5,
    categories: ['数学与空间', '逻辑与思维'],
  },
  {
    slot: 3,
    slotTitle: '🔬 探索与博弈',
    minutes: 5,
    categories: ['科学探索', '语文英语', '音乐与魔方', '棋盘对战'],
  },
];

const SPECIAL_GAME_SAVE_KEYS = {
  earth: ['planet-explorers-v1'],
  cube: ['cube-island-v1', 'cube-island-learning-v1'],
  zoo: ['gezi-zoo-v1'],
  island: ['zhili-island-v1'],
  tanke: ['tanke-save-v2'],
};

const LEGACY_EXACT_SYNC_KEYS = new Set([
  'planet-explorers-v1',
  'cube-island-v1',
  'cube-island-learning-v1',
  'gezi-zoo-v1',
  'zhili-island-v1',
  'tanke-save-v2',
]);

const STORAGE_METHOD_NAMES = new Set([
  'getItem',
  'setItem',
  'removeItem',
  'clear',
  'key',
  'length',
]);

function safeGetItem(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function listStorageKeys(storage) {
  if (!storage || typeof storage !== 'object') return [];
  const found = new Set();
  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (typeof k === 'string') found.add(k);
      }
    }
  } catch {
    // 忽略受限存储枚举异常
  }
  try {
    for (const k of Object.keys(storage)) {
      if (!STORAGE_METHOD_NAMES.has(k) && safeGetItem(storage, k) !== null) {
        found.add(k);
      }
    }
  } catch {
    // 忽略枚举异常
  }
  return [...found].sort();
}

export function getTodayKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return getTodayKey(fallback);
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toLocalDateKey(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return getTodayKey(d);
}

function previousDateKey(dateKey) {
  if (typeof dateKey !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const prev = new Date(Date.UTC(year, month - 1, day - 1));
  const py = prev.getUTCFullYear();
  const pm = String(prev.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(prev.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

function emptyLedger() {
  return {
    visited: {},
    dailyDone: {},
    streak: {
      count: 0,
      lastCompleteDate: null,
    },
  };
}

function sanitizeLedger(raw) {
  const clean = emptyLedger();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;

  if (raw.visited && typeof raw.visited === 'object' && !Array.isArray(raw.visited)) {
    for (const [gameId, entry] of Object.entries(raw.visited)) {
      if (
        !gameId ||
        gameId === '__proto__' ||
        gameId === 'constructor' ||
        gameId === 'prototype' ||
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry)
      ) {
        continue;
      }
      const opens = Math.max(0, Math.floor(Number(entry.opens) || 0));
      const playSeconds = Math.max(0, Math.round(Number(entry.playSeconds) || 0));
      const lastAt =
        typeof entry.lastAt === 'string' || typeof entry.lastAt === 'number'
          ? entry.lastAt
          : null;
      if (opens > 0 || playSeconds > 0 || lastAt) {
        clean.visited[gameId] = { opens, playSeconds, lastAt };
      }
    }
  }

  if (raw.dailyDone && typeof raw.dailyDone === 'object' && !Array.isArray(raw.dailyDone)) {
    for (const [dateKey, list] of Object.entries(raw.dailyDone)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Array.isArray(list)) continue;
      const ids = [
        ...new Set(
          list.filter((item) => typeof item === 'string' && item.trim().length > 0),
        ),
      ];
      if (ids.length > 0) {
        clean.dailyDone[dateKey] = ids;
      }
    }
  }

  if (raw.streak && typeof raw.streak === 'object' && !Array.isArray(raw.streak)) {
    const count = Math.max(0, Math.floor(Number(raw.streak.count) || 0));
    const lastCompleteDate =
      typeof raw.streak.lastCompleteDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.streak.lastCompleteDate)
        ? raw.streak.lastCompleteDate
        : null;
    clean.streak = {
      count: lastCompleteDate ? count : 0,
      lastCompleteDate,
    };
  }

  return clean;
}

export function readPassportLedger(storage = globalThis.localStorage) {
  const raw = safeGetItem(storage, PASSPORT_KEY);
  if (!raw) return emptyLedger();
  try {
    return sanitizeLedger(JSON.parse(raw));
  } catch {
    return emptyLedger();
  }
}

function writePassportLedger(ledger, storage = globalThis.localStorage) {
  const clean = sanitizeLedger(ledger);
  safeSetItem(storage, PASSPORT_KEY, JSON.stringify(clean));
  return clean;
}

function mergePassportLedgers(localRaw, incomingRaw) {
  const a = sanitizeLedger(localRaw);
  const b = sanitizeLedger(incomingRaw);
  const merged = emptyLedger();

  const gameIds = new Set([...Object.keys(a.visited), ...Object.keys(b.visited)]);
  for (const id of gameIds) {
    const va = a.visited[id];
    const vb = b.visited[id];
    if (!va) {
      merged.visited[id] = { ...vb };
    } else if (!vb) {
      merged.visited[id] = { ...va };
    } else {
      const ta = va.lastAt ? new Date(va.lastAt).getTime() || 0 : 0;
      const tb = vb.lastAt ? new Date(vb.lastAt).getTime() || 0 : 0;
      merged.visited[id] = {
        opens: Math.max(va.opens, vb.opens),
        playSeconds: Math.max(va.playSeconds, vb.playSeconds),
        lastAt: tb >= ta ? vb.lastAt : va.lastAt,
      };
    }
  }

  const dates = new Set([...Object.keys(a.dailyDone), ...Object.keys(b.dailyDone)]);
  for (const d of dates) {
    merged.dailyDone[d] = [
      ...new Set([...(a.dailyDone[d] || []), ...(b.dailyDone[d] || [])]),
    ];
  }

  const sa = a.streak;
  const sb = b.streak;
  if (!sa.lastCompleteDate) {
    merged.streak = { ...sb };
  } else if (!sb.lastCompleteDate) {
    merged.streak = { ...sa };
  } else if (sb.lastCompleteDate > sa.lastCompleteDate) {
    merged.streak = { ...sb };
  } else if (sa.lastCompleteDate > sb.lastCompleteDate) {
    merged.streak = { ...sa };
  } else {
    merged.streak = {
      count: Math.max(sa.count, sb.count),
      lastCompleteDate: sa.lastCompleteDate,
    };
  }

  return merged;
}

export function recordGameVisit(
  gameId,
  storage = globalThis.localStorage,
  now = new Date(),
) {
  if (typeof gameId !== 'string' || !gameId.trim()) {
    return readPassportLedger(storage);
  }
  const id = gameId.trim();
  const ledger = readPassportLedger(storage);
  const prev = ledger.visited[id] || { opens: 0, playSeconds: 0, lastAt: null };
  const stamp = (now instanceof Date ? now : new Date(now)).toISOString();
  ledger.visited[id] = {
    opens: prev.opens + 1,
    playSeconds: prev.playSeconds,
    lastAt: stamp,
  };
  return writePassportLedger(ledger, storage);
}

export function recordGamePlayTime(
  gameId,
  addSeconds,
  storage = globalThis.localStorage,
  now = new Date(),
) {
  if (typeof gameId !== 'string' || !gameId.trim()) {
    return readPassportLedger(storage);
  }
  const delta = Math.max(0, Math.round(Number(addSeconds) || 0));
  const id = gameId.trim();
  const ledger = readPassportLedger(storage);
  const prev = ledger.visited[id] || { opens: 1, playSeconds: 0, lastAt: null };
  const nowDate = now instanceof Date ? now : new Date(now);
  ledger.visited[id] = {
    opens: Math.max(1, prev.opens),
    playSeconds: prev.playSeconds + delta,
    lastAt: nowDate.toISOString(),
  };
  writePassportLedger(ledger, storage);

  const dateKey = getTodayKey(nowDate);
  if (ledger.visited[id].playSeconds >= DAILY_PLAY_THRESHOLD_SECONDS) {
    maybeAdvanceStreakForDate(dateKey, storage, defaultGames);
  }
  return readPassportLedger(storage);
}

function getCandidateKeysForGame(gameId, allStorageKeys = []) {
  const underscoreId = gameId.replace(/-/g, '_');
  const keys = [
    `lpi:${gameId}`,
    `lpi:${gameId}:v1`,
    `${gameId}:progress`,
    `${gameId}:progress:v1`,
    `${gameId}:stars:v1`,
    `${gameId}-progress`,
    `${underscoreId}_progress`,
    `${gameId}-save-v1`,
    `${gameId}-save-v2`,
    ...(SPECIAL_GAME_SAVE_KEYS[gameId] || []),
  ];
  if (gameId === 'cube') {
    for (const k of allStorageKeys) {
      if (k.startsWith('cube-island-journey-')) keys.push(k);
    }
  }
  if (gameId === 'reaction') {
    for (const k of allStorageKeys) {
      if (k.startsWith('xsd_') && !k.includes('mute') && !k.includes('sound')) {
        keys.push(k);
      }
    }
  }
  return [...new Set(keys)];
}

function sumStarMap(mapObj) {
  let completed = 0;
  let stars = 0;
  if (!mapObj || typeof mapObj !== 'object' || Array.isArray(mapObj)) {
    return { completed, stars };
  }
  for (const val of Object.values(mapObj)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      completed += 1;
      stars += Math.min(3, Math.floor(val));
    } else if (val === true) {
      completed += 1;
      stars += 1;
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      const s = Math.floor(Number(val.stars) || 0);
      if (
        s > 0 ||
        val.cleared === true ||
        val.completed === true ||
        val.solved === true ||
        val.done === true
      ) {
        completed += 1;
        stars += Math.min(3, Math.max(1, s));
      }
    }
  }
  return { completed, stars };
}

function extractGameProgressFromRaw(rawString) {
  if (typeof rawString !== 'string' || !rawString.trim()) {
    return { exists: false, hasProgress: false, completedLevels: 0, stars: 0, savedDateKey: '' };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawString);
  } catch {
    return { exists: true, hasProgress: false, completedLevels: 0, stars: 0, savedDateKey: '' };
  }

  if (Array.isArray(parsed)) {
    let completedLevels = 0;
    let stars = 0;
    for (const item of parsed) {
      if (typeof item === 'number' && item > 0) {
        completedLevels += 1;
        stars += Math.min(3, Math.floor(item));
      } else if (typeof item === 'string' && item.trim()) {
        completedLevels += 1;
        stars += 1;
      } else if (item && typeof item === 'object' && (item.stars > 0 || item.done || item.cleared)) {
        completedLevels += 1;
        stars += Math.min(3, Math.max(1, Math.floor(Number(item.stars) || 0)));
      }
    }
    return {
      exists: true,
      hasProgress: completedLevels > 0 || stars > 0,
      completedLevels,
      stars,
      savedDateKey: '',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { exists: true, hasProgress: false, completedLevels: 0, stars: 0, savedDateKey: '' };
  }

  let completedLevels = 0;
  let stars = 0;
  const savedDateKey = toLocalDateKey(
    parsed.updatedAt || parsed.savedAt || parsed.lastPlayed || parsed.timestamp || '',
  );

  // 1. 直接以关卡号作为顶层键的存档（如 { "1": 3, "2": { stars: 2 } }）
  const levelKeyEntries = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (/^\d+(-\d+)?$/.test(k) || /^level[-_]\w+$/i.test(k)) {
      levelKeyEntries[k] = v;
    }
  }
  const directRes = sumStarMap(levelKeyEntries);
  completedLevels += directRes.completed;
  stars += directRes.stars;

  // 2. 结构化 stars 字段（数字、数组或关卡映射表）
  if (typeof parsed.stars === 'number' && Number.isFinite(parsed.stars) && parsed.stars > 0) {
    stars += Math.floor(parsed.stars);
    if (completedLevels === 0) {
      const missionCount = Math.max(0, Math.floor(Number(parsed.mission) || 0));
      completedLevels += Math.max(1, missionCount);
    }
  } else if (Array.isArray(parsed.stars)) {
    for (const s of parsed.stars) {
      const n = Math.floor(Number(s) || 0);
      if (n > 0) {
        completedLevels += 1;
        stars += Math.min(3, n);
      }
    }
  } else if (parsed.stars && typeof parsed.stars === 'object') {
    const starMapRes = sumStarMap(parsed.stars);
    completedLevels += starMapRes.completed;
    stars += starMapRes.stars;
  }

  // 3. 结构化关卡字典（levels / adventureStars / levelStars / puzzleStars）
  for (const prop of ['levels', 'adventureStars', 'levelStars', 'puzzleStars', 'stageStars']) {
    if (parsed[prop] && typeof parsed[prop] === 'object' && !Array.isArray(parsed[prop])) {
      const sub = sumStarMap(parsed[prop]);
      completedLevels += sub.completed;
      stars += sub.stars;
    }
  }

  // 4. 教学与题库完成列表（lessonsDone / completedLessons / clearedLevels / solvedIds）
  for (const arrProp of [
    'lessonsDone',
    'completedLessons',
    'completedLevels',
    'clearedLevels',
    'solvedLevels',
    'solvedIds',
  ]) {
    if (Array.isArray(parsed[arrProp]) && parsed[arrProp].length > 0) {
      const count = parsed[arrProp].length;
      completedLevels += count;
      stars += count;
    }
  }

  // 5. 自由沙盒或对局胜场（battleWins / done === true）
  const battleWins = Math.max(0, Math.floor(Number(parsed.battleWins) || 0));
  if (battleWins > 0) {
    completedLevels += battleWins;
    stars += Math.min(9, battleWins);
  }
  if (parsed.done === true && completedLevels === 0) {
    completedLevels += 1;
    stars += 1;
  }

  const hasProgress =
    completedLevels > 0 ||
    stars > 0 ||
    (Array.isArray(parsed.stickers) && parsed.stickers.length > 0) ||
    (Array.isArray(parsed.badges) && parsed.badges.length > 0);

  return {
    exists: true,
    hasProgress,
    completedLevels,
    stars,
    savedDateKey,
  };
}

function inspectSingleGameProgress(gameId, storage, allStorageKeys) {
  const candidates = getCandidateKeysForGame(gameId, allStorageKeys);
  let anyKeyExists = false;
  let hasProgress = false;
  let bestLevels = 0;
  let bestStars = 0;
  let savedDateKey = '';

  for (const key of candidates) {
    const raw = safeGetItem(storage, key);
    if (raw === null) continue;
    const info = extractGameProgressFromRaw(raw);
    if (info.exists) anyKeyExists = true;
    if (info.hasProgress) hasProgress = true;
    bestLevels += info.completedLevels;
    bestStars += info.stars;
    if (info.savedDateKey && info.savedDateKey > savedDateKey) {
      savedDateKey = info.savedDateKey;
    }
  }

  return {
    anyKeyExists,
    hasProgress,
    completedLevels: bestLevels,
    stars: bestStars,
    savedDateKey,
  };
}

function readRecentIds(storage) {
  const raw = safeGetItem(storage, RECENT_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

function computeBadgeTier(exploredCount, totalCount) {
  if (exploredCount <= 0) return 'none';
  if (exploredCount >= 5 || (totalCount >= 2 && exploredCount >= totalCount)) {
    return 'gold';
  }
  if (exploredCount >= 3) return 'silver';
  return 'bronze';
}

export function scanIslandProgress(
  catalogGames = defaultGames,
  storage = globalThis.localStorage,
) {
  const list = Array.isArray(catalogGames) ? catalogGames : defaultGames;
  const ledger = readPassportLedger(storage);
  const recentIds = new Set(readRecentIds(storage));
  const allStorageKeys = listStorageKeys(storage);

  const exploredSet = new Set();
  let completedLevelsCount = 0;
  let gameStarsSum = 0;

  for (const game of list) {
    if (!game || typeof game.id !== 'string') continue;
    const visitEntry = ledger.visited[game.id];
    const visitedInLedger = Boolean(
      visitEntry && (visitEntry.opens > 0 || visitEntry.playSeconds > 0),
    );
    const inRecent = recentIds.has(game.id);
    const savedInfo = inspectSingleGameProgress(game.id, storage, allStorageKeys);

    if (visitedInLedger || inRecent || savedInfo.anyKeyExists || savedInfo.hasProgress) {
      exploredSet.add(game.id);
    }

    completedLevelsCount += savedInfo.completedLevels;
    gameStarsSum += savedInfo.stars;
  }

  const exploredIds = list
    .map((g) => g.id)
    .filter((id) => exploredSet.has(id));

  // 每个已探索小世界额外奖励 1 颗探险星，兼顾自由探索型实验与闯关型游戏
  const totalStars = gameStarsSum + exploredIds.length;

  const zoneBadges = ZONE_DEFINITIONS.map((zone) => {
    const zoneGames = list.filter((g) => g.category === zone.name);
    const totalCount = zoneGames.length;
    const exploredCount = zoneGames.filter((g) => exploredSet.has(g.id)).length;
    return {
      name: zone.name,
      icon: zone.icon,
      tone: zone.tone,
      badgeTitle: zone.badgeTitle,
      exploredCount,
      totalCount,
      unlocked: exploredCount >= 1,
      mastered: exploredCount >= 3,
      tier: computeBadgeTier(exploredCount, totalCount),
    };
  });

  return {
    exploredIds,
    exploredCount: exploredIds.length,
    totalGamesCount: list.length,
    completedLevelsCount,
    totalStars,
    zoneBadges,
    streak: { ...ledger.streak },
  };
}

function hashStringFnv1a(input) {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Murmur-style avalanche mixing so consecutive date strings distribute evenly
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function getDailyQuests(
  dateKey = getTodayKey(),
  catalogGames = defaultGames,
  storage = globalThis.localStorage,
) {
  const safeDateKey =
    typeof dateKey === 'string' && dateKey.trim() ? dateKey.trim() : getTodayKey();
  const list = Array.isArray(catalogGames) ? catalogGames : defaultGames;
  if (list.length === 0) return [];

  const ledger = readPassportLedger(storage);
  const doneSet = new Set(ledger.dailyDone[safeDateKey] || []);
  const allStorageKeys = listStorageKeys(storage);
  const pickedIds = new Set();

  return QUEST_SLOTS.map((slotSpec) => {
    let pool = list.filter(
      (g) => slotSpec.categories.includes(g.category) && !pickedIds.has(g.id),
    );
    if (pool.length === 0) {
      pool = list.filter((g) => !pickedIds.has(g.id));
    }
    if (pool.length === 0) {
      pool = list;
    }

    const hash = hashStringFnv1a(`${safeDateKey}#slot-${slotSpec.slot}`);
    const game = pool[hash % pool.length];
    pickedIds.add(game.id);

    const visit = ledger.visited[game.id];
    const visitedToday = Boolean(visit && toLocalDateKey(visit.lastAt) === safeDateKey);
    const playedEnoughToday = Boolean(
      visitedToday && visit.playSeconds >= DAILY_PLAY_THRESHOLD_SECONDS,
    );

    const savedInfo = inspectSingleGameProgress(game.id, storage, allStorageKeys);
    const hasNewSavedProgress = Boolean(
      (visitedToday && savedInfo.hasProgress) ||
        (savedInfo.savedDateKey === safeDateKey && savedInfo.hasProgress),
    );

    const done =
      doneSet.has(game.id) || playedEnoughToday || hasNewSavedProgress;

    return {
      slot: slotSpec.slot,
      title: slotSpec.slotTitle,
      slotTitle: slotSpec.slotTitle,
      minutes: slotSpec.minutes,
      gameId: game.id,
      game,
      done,
    };
  });
}

function maybeAdvanceStreakForDate(dateKey, storage, catalogGames) {
  const ledger = readPassportLedger(storage);
  const quests = getDailyQuests(dateKey, catalogGames, storage);
  const doneListCount = (ledger.dailyDone[dateKey] || []).length;
  const allThreeDone =
    (quests.length >= 3 && quests.every((quest) => quest.done === true)) ||
    doneListCount >= 3;

  if (!allThreeDone) {
    return { allThreeDone: false, ledger };
  }

  if (ledger.streak.lastCompleteDate === dateKey) {
    return { allThreeDone: true, ledger };
  }

  const yesterday = previousDateKey(dateKey);
  if (ledger.streak.lastCompleteDate === yesterday && ledger.streak.count > 0) {
    ledger.streak = {
      count: ledger.streak.count + 1,
      lastCompleteDate: dateKey,
    };
  } else {
    ledger.streak = {
      count: 1,
      lastCompleteDate: dateKey,
    };
  }

  const saved = writePassportLedger(ledger, storage);
  return { allThreeDone: true, ledger: saved };
}

export function completeDailyQuest(
  gameId,
  dateKey = getTodayKey(),
  storage = globalThis.localStorage,
  catalogGames = defaultGames,
) {
  const safeDateKey =
    typeof dateKey === 'string' && dateKey.trim() ? dateKey.trim() : getTodayKey();
  if (typeof gameId !== 'string' || !gameId.trim()) {
    const ledger = readPassportLedger(storage);
    return {
      completed: false,
      dateKey: safeDateKey,
      doneIds: ledger.dailyDone[safeDateKey] || [],
      allThreeDone: false,
      streak: { ...ledger.streak },
    };
  }

  const id = gameId.trim();
  const ledger = readPassportLedger(storage);
  const existing = ledger.dailyDone[safeDateKey] || [];
  if (!existing.includes(id)) {
    ledger.dailyDone[safeDateKey] = [...existing, id];
  }
  writePassportLedger(ledger, storage);

  const { allThreeDone, ledger: finalLedger } = maybeAdvanceStreakForDate(
    safeDateKey,
    storage,
    catalogGames,
  );

  return {
    completed: true,
    dateKey: safeDateKey,
    doneIds: [...(finalLedger.dailyDone[safeDateKey] || [])],
    allThreeDone,
    streak: { ...finalLedger.streak },
  };
}

export function isAllowedSyncKey(key, catalogGames = defaultGames) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 96) {
    return false;
  }
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return false;
  }
  if (/^lpi:[a-z0-9:_-]{1,80}$/i.test(key)) {
    return true;
  }
  if (LEGACY_EXACT_SYNC_KEYS.has(key)) {
    return true;
  }
  if (/^cube-island-[a-z0-9:_-]{1,64}$/i.test(key)) {
    return true;
  }
  if (/^xsd_[a-z0-9_-]{1,48}$/i.test(key)) {
    return true;
  }

  const list = Array.isArray(catalogGames) ? catalogGames : defaultGames;
  for (const game of list) {
    if (!game || typeof game.id !== 'string') continue;
    const id = game.id;
    const under = id.replace(/-/g, '_');
    if (
      key === id ||
      key.startsWith(`${id}:`) ||
      key.startsWith(`${id}-`) ||
      key.startsWith(`${id}_`) ||
      key.startsWith(`${under}:`) ||
      key.startsWith(`${under}_`)
    ) {
      return true;
    }
  }

  return false;
}

function computeChecksumHex4(payload) {
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const folded = ((h >>> 16) ^ (h & 0xffff)) & 0xffff;
  return folded.toString(16).padStart(4, '0');
}

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlToBytes(b64url) {
  if (typeof b64url !== 'string' || !/^[A-Za-z0-9_-]*$/.test(b64url)) {
    throw new Error('Invalid base64url payload');
  }
  const padLen = (4 - (b64url.length % 4)) % 4;
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function exportSyncCode(storage = globalThis.localStorage) {
  const encoder = new TextEncoder();
  const keys = listStorageKeys(storage).filter((k) => isAllowedSyncKey(k));

  // 优先保留小岛探险护照主账本与最近游玩记录
  keys.sort((a, b) => {
    if (a === PASSPORT_KEY) return -1;
    if (b === PASSPORT_KEY) return 1;
    return a.localeCompare(b);
  });

  const payloadObj = Object.create(null);
  let count = 0;
  let runningBytes = 2; // "{}"

  for (const key of keys) {
    if (count >= MAX_SYNC_KEYS) break;
    const val = safeGetItem(storage, key);
    if (typeof val !== 'string') continue;

    const entryBytes = encoder.encode(JSON.stringify(key) + ':' + JSON.stringify(val)).byteLength + 1;
    if (runningBytes + entryBytes > MAX_SYNC_BYTES) continue;

    payloadObj[key] = val;
    runningBytes += entryBytes;
    count += 1;
  }

  const json = JSON.stringify(payloadObj);
  const utf8Bytes = encoder.encode(json);
  const base64Payload = bytesToBase64Url(utf8Bytes);
  const checksum = computeChecksumHex4(base64Payload);
  return `${SYNC_PREFIX}${checksum}.${base64Payload}`;
}

export function importSyncCode(codeString, storage = globalThis.localStorage) {
  if (typeof codeString !== 'string' || !codeString.trim()) {
    return { ok: false, error: '请先粘贴存档口令再点击导入。' };
  }

  const trimmed = codeString.trim();
  if (trimmed.length > 96 * 1024) {
    return { ok: false, error: '存档口令长度超出安全上限，已拒绝导入。' };
  }

  if (!trimmed.startsWith(SYNC_PREFIX)) {
    return { ok: false, error: '口令格式无效：必须以 LPI1. 开头。' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'LPI1' || !/^[0-9a-f]{4}$/i.test(parts[1]) || !parts[2]) {
    return { ok: false, error: '口令结构不完整，请确认复制了整段口令。' };
  }

  const [, givenChecksum, encodedPayload] = parts;
  const expectedChecksum = computeChecksumHex4(encodedPayload);
  if (givenChecksum.toLowerCase() !== expectedChecksum) {
    return { ok: false, error: '口令校验码不匹配，可能漏复制了字符或内容被修改。' };
  }

  let bytes;
  try {
    bytes = base64UrlToBytes(encodedPayload);
  } catch {
    return { ok: false, error: '口令编码损坏，无法解码存档内容。' };
  }

  if (bytes.byteLength > MAX_SYNC_BYTES) {
    return { ok: false, error: '存档体积超过 64KB 安全限制，已拒绝导入。' };
  }

  let parsed;
  try {
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: '存档 JSON 解析失败，请检查口令是否完整。' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '存档数据结构无效，仅支持标准键值对对象。' };
  }

  const ownKeys = Object.keys(parsed);
  if (ownKeys.length > MAX_SYNC_KEYS) {
    return { ok: false, error: '存档包含的条目数量超过 120 项安全上限。' };
  }

  const encoder = new TextEncoder();
  let totalWrittenBytes = 0;
  let importedKeys = 0;

  for (const key of ownKeys) {
    if (!Object.prototype.hasOwnProperty.call(parsed, key)) continue;
    if (!isAllowedSyncKey(key)) continue;

    const rawVal = parsed[key];
    if (typeof rawVal !== 'string') continue;

    const valBytes = encoder.encode(rawVal).byteLength;
    if (totalWrittenBytes + valBytes > MAX_SYNC_BYTES) {
      return { ok: false, error: '存档累计写入内容超出 64KB 限制，已中止后续导入。' };
    }

    if (key === PASSPORT_KEY) {
      try {
        const incomingLedger = JSON.parse(rawVal);
        const currentLedger = readPassportLedger(storage);
        const merged = mergePassportLedgers(currentLedger, incomingLedger);
        if (safeSetItem(storage, PASSPORT_KEY, JSON.stringify(merged))) {
          importedKeys += 1;
          totalWrittenBytes += valBytes;
        }
      } catch {
        // 损坏的护照账本跳过，不影响其余游戏存档导入
      }
      continue;
    }

    if (safeSetItem(storage, key, rawVal)) {
      importedKeys += 1;
      totalWrittenBytes += valBytes;
    }
  }

  return { ok: true, importedKeys };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getDisplayStreak(streak, todayKey) {
  if (!streak || !streak.lastCompleteDate || streak.count <= 0) return 0;
  if (
    streak.lastCompleteDate === todayKey ||
    streak.lastCompleteDate === previousDateKey(todayKey)
  ) {
    return streak.count;
  }
  return 0;
}

function badgeTierMeta(tier, exploredCount) {
  if (tier === 'gold') {
    return { label: '🥇 金章', hint: '✨ 已获主题最高金章！' };
  }
  if (tier === 'silver') {
    const need = Math.max(1, 5 - exploredCount);
    return { label: '🥈 银章', hint: `再玩 ${need} 款升金章` };
  }
  if (tier === 'bronze') {
    const need = Math.max(1, 3 - exploredCount);
    return { label: '🥉 铜章', hint: `再玩 ${need} 款升银章` };
  }
  return { label: '🔒 待点亮', hint: '探索 1 款解锁铜章' };
}

export function mountPassportSection(
  container,
  {
    games = defaultGames,
    categories = defaultCategories,
    gameLink = defaultGameLink,
    illustration = defaultIllustration,
    storage = globalThis.localStorage,
    now = () => new Date(),
  } = {},
) {
  if (!container) return null;

  let isCollapsed = false;
  let isModalOpen = false;
  let syncFeedback = null;
  let exportedCodeText = '';

  const categoryMap = new Map(
    (Array.isArray(categories) ? categories : defaultCategories).map((c) => [c.name, c]),
  );

  function buildQuestCardHtml(quest) {
    const { game, done, slotTitle, minutes } = quest;
    const zone = categoryMap.get(game.category);
    const zoneTag = zone ? `${zone.icon} ${zone.name}` : game.category;
    const actionLabel = done ? '再玩一局 →' : '去挑战 →';
    const checkPart = done
      ? '<span class="passport-done-stamp" aria-label="本关已完成">✓ 已完成</span>'
      : `<button type="button" class="passport-check-btn" data-quest-complete="${escapeHtml(game.id)}" aria-label="标记完成：${escapeHtml(game.title)}">✔ 完成打卡</button>`;

    return `<article class="passport-quest-card${done ? ' is-done' : ''}" data-quest-slot="${quest.slot}">
      <div class="passport-quest-top">
        <span class="passport-slot-tag">${escapeHtml(slotTitle)} · ${minutes} 分钟</span>
        <span class="passport-quest-zone">${escapeHtml(zoneTag)}</span>
      </div>
      <div class="passport-quest-main">
        <a class="passport-quest-art ${escapeHtml(game.color || 'mint')}" href="${escapeHtml(gameLink(game))}" data-quest-play="${escapeHtml(game.id)}" aria-label="去挑战：${escapeHtml(game.title)}">${illustration(game.art)}</a>
        <div class="passport-quest-info">
          <strong class="passport-quest-title">${escapeHtml(game.title)}</strong>
          <p class="passport-quest-desc">${escapeHtml(game.note || game.label || game.subtitle)}</p>
        </div>
      </div>
      <div class="passport-quest-actions">
        <a class="passport-play-btn" href="${escapeHtml(gameLink(game))}" data-quest-play="${escapeHtml(game.id)}">${actionLabel}</a>
        ${checkPart}
      </div>
    </article>`;
  }

  function buildBadgeWallHtml(zoneBadges) {
    return zoneBadges
      .map((badge) => {
        const meta = badgeTierMeta(badge.tier, badge.exploredCount);
        const pct =
          badge.totalCount > 0
            ? Math.min(100, Math.round((badge.exploredCount / badge.totalCount) * 100))
            : 0;
        return `<div class="passport-badge-card" data-tier="${badge.tier}" data-tone="${escapeHtml(badge.tone || 'mint')}">
          <div class="passport-badge-head">
            <span class="passport-badge-icon" aria-hidden="true">${escapeHtml(badge.icon)}</span>
            <div class="passport-badge-titles">
              <strong>${escapeHtml(badge.name)}</strong>
              <span>${escapeHtml(badge.badgeTitle || '主题探险章')}</span>
            </div>
            <span class="passport-medal-pill tier-${badge.tier}">${meta.label}</span>
          </div>
          <div class="passport-badge-bar" aria-hidden="true">
            <span style="width:${pct}%"></span>
          </div>
          <div class="passport-badge-foot">
            <span>已探索 <b>${badge.exploredCount}</b> / ${badge.totalCount}</span>
            <span class="passport-badge-hint">${escapeHtml(meta.hint)}</span>
          </div>
        </div>`;
      })
      .join('');
  }

  function render() {
    const todayKey = getTodayKey(now());
    const progress = scanIslandProgress(games, storage);
    const quests = getDailyQuests(todayKey, games, storage);
    const doneCount = quests.filter((q) => q.done).length;
    const unlockedBadges = progress.zoneBadges.filter((b) => b.unlocked).length;
    const streakDays = getDisplayStreak(progress.streak, todayKey);
    const explorePct =
      progress.totalGamesCount > 0
        ? Math.min(
            100,
            Math.round((progress.exploredCount / progress.totalGamesCount) * 100),
          )
        : 0;

    const statusBanner = syncFeedback
      ? `<p class="passport-sync-status ${syncFeedback.ok ? 'is-ok' : 'is-err'}" role="status" aria-live="polite">${escapeHtml(syncFeedback.text)}</p>`
      : '<p class="passport-sync-status" role="status" aria-live="polite" hidden></p>';

    container.innerHTML = `<section class="passport-hub" aria-label="科学练脑与小岛探险护照">
      <div class="passport-bar">
        <div class="passport-bar-left">
          <div class="passport-heading-row">
            <h3 class="passport-title"><span aria-hidden="true">🎯</span> 今日 15 分钟科学练脑（3 关）</h3>
            <span class="passport-streak-pill${streakDays > 0 ? ' is-lit' : ''}">🔥 连续打卡 <b>${streakDays}</b> 天</span>
            <span class="passport-progress-pill">${doneCount === 3 ? '🎉 今日满贯 3/3' : `今日进度 ${doneCount}/3`}</span>
          </div>
          <p class="passport-subtitle">每天精选专注、思维与探索各 1 关，循序渐进唤醒小脑袋</p>
        </div>
        <div class="passport-bar-right">
          <button type="button" class="passport-open-btn" data-passport-open aria-haspopup="dialog" aria-expanded="${String(isModalOpen)}">
            <span aria-hidden="true">🛂</span>
            <span>小岛探险护照</span>
            <span class="passport-open-chip">${unlockedBadges}/7 章 · ⭐${progress.totalStars}</span>
          </button>
          <button type="button" class="passport-fold-btn" data-passport-fold aria-expanded="${String(!isCollapsed)}">
            ${isCollapsed ? '展开 ▾' : '收起 ▴'}
          </button>
        </div>
      </div>

      <div class="passport-quests-grid"${isCollapsed ? ' hidden' : ''}>
        ${quests.map(buildQuestCardHtml).join('')}
      </div>

      <div class="passport-modal-backdrop" data-passport-backdrop${isModalOpen ? '' : ' hidden'}>
        <div class="passport-modal" role="dialog" aria-modal="true" aria-labelledby="passport-dialog-title">
          <div class="passport-modal-head">
            <div>
              <p class="passport-modal-eyebrow">LITTLE PLAY ISLAND PASSPORT</p>
              <h3 id="passport-dialog-title"><span aria-hidden="true">🛂</span> 小岛探险护照</h3>
            </div>
            <button type="button" class="passport-close-btn" data-passport-close aria-label="关闭小岛探险护照">✕ 关闭</button>
          </div>

          <div class="passport-modal-body">
            <div class="passport-summary-card">
              <div class="passport-summary-metrics">
                <div class="passport-metric">
                  <span class="passport-metric-label">🗺️ 小岛足迹</span>
                  <strong>已探索 ${progress.exploredCount} / ${progress.totalGamesCount} 个小世界</strong>
                </div>
                <div class="passport-metric">
                  <span class="passport-metric-label">🌟 智慧星与闯关</span>
                  <strong>${progress.totalStars} 颗星 · ${progress.completedLevelsCount} 关通过</strong>
                </div>
                <div class="passport-metric">
                  <span class="passport-metric-label">🔥 坚持练脑</span>
                  <strong>连续打卡 ${streakDays} 天</strong>
                </div>
              </div>
              <div class="passport-world-bar" aria-hidden="true">
                <span style="width:${explorePct}%"></span>
              </div>
            </div>

            <section class="passport-section-block" aria-labelledby="passport-badges-heading">
              <div class="passport-section-head">
                <h4 id="passport-badges-heading">🏅 7 大主题岛徽章墙</h4>
                <span>探索 1 款铜章 · 3 款银章 · 5 款（或全满）金章</span>
              </div>
              <div class="passport-badge-grid">
                ${buildBadgeWallHtml(progress.zoneBadges)}
              </div>
            </section>

            <section class="passport-section-block passport-sync-box" aria-labelledby="passport-sync-heading">
              <div class="passport-section-head">
                <h4 id="passport-sync-heading">📦 跨设备存档口令</h4>
                <span>无需注册账号 · 本地加密校验同步</span>
              </div>
              <p class="passport-sync-desc">换平板或电脑继续玩？点击一键导出复制口令，在另一台设备粘贴导入，即可合并全部闯关星星与护照徽章。</p>
              <div class="passport-sync-grid">
                <div class="passport-sync-col">
                  <button type="button" class="passport-sync-btn is-export" data-sync-export>📋 一键复制导出存档口令</button>
                  <textarea class="passport-sync-textarea" data-sync-output rows="2" readonly aria-label="导出的存档口令" placeholder="点击上方按钮生成 LPI1. 存档口令…">${escapeHtml(exportedCodeText)}</textarea>
                </div>
                <div class="passport-sync-col">
                  <textarea class="passport-sync-textarea" data-sync-input rows="2" aria-label="粘贴要导入的存档口令" placeholder="在此粘贴 LPI1. 开头的存档口令…"></textarea>
                  <button type="button" class="passport-sync-btn is-import" data-sync-import>📥 粘贴并导入存档</button>
                </div>
              </div>
              ${statusBanner}
            </section>
          </div>
        </div>
      </div>
    </section>`;
  }

  function setBodyModalLock(locked) {
    const doc = container.ownerDocument || globalThis.document;
    doc?.body?.classList?.toggle('has-passport-modal', Boolean(locked));
  }

  function openModal() {
    isModalOpen = true;
    syncFeedback = null;
    exportedCodeText = exportSyncCode(storage);
    setBodyModalLock(true);
    render();
    container.querySelector?.('[data-passport-close]')?.focus?.();
  }

  function closeModal() {
    if (!isModalOpen) return;
    isModalOpen = false;
    setBodyModalLock(false);
    render();
    container.querySelector?.('[data-passport-open]')?.focus?.();
  }

  async function handleExportCopy() {
    exportedCodeText = exportSyncCode(storage);
    let copied = false;
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(exportedCodeText);
        copied = true;
      }
    } catch {
      copied = false;
    }
    syncFeedback = {
      ok: true,
      text: copied
        ? '✅ 存档口令已生成并复制到剪贴板！快去新设备粘贴吧。'
        : '✅ 存档口令已生成在左侧文本框，请全选复制。',
    };
    render();
    const out = container.querySelector?.('[data-sync-output]');
    out?.focus?.();
    out?.select?.();
  }

  function handleImport() {
    const inputEl = container.querySelector?.('[data-sync-input]');
    const rawCode = inputEl ? inputEl.value : '';
    const res = importSyncCode(rawCode, storage);
    if (res.ok) {
      exportedCodeText = exportSyncCode(storage);
      syncFeedback = {
        ok: true,
        text: `🎉 导入成功！已安全合并 ${res.importedKeys} 项游戏与护照进度。`,
      };
      render();
    } else {
      syncFeedback = {
        ok: false,
        text: `⚠️ ${res.error}`,
      };
      render();
      const nextInput = container.querySelector?.('[data-sync-input]');
      if (nextInput) {
        nextInput.value = rawCode;
        nextInput.focus?.();
      }
    }
  }

  function onClick(event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    const openBtn = target.closest('[data-passport-open]');
    if (openBtn) {
      openModal();
      return;
    }

    const closeBtn = target.closest('[data-passport-close]');
    if (closeBtn) {
      closeModal();
      return;
    }

    if (target.hasAttribute?.('data-passport-backdrop')) {
      closeModal();
      return;
    }

    const foldBtn = target.closest('[data-passport-fold]');
    if (foldBtn) {
      isCollapsed = !isCollapsed;
      render();
      container.querySelector?.('[data-passport-fold]')?.focus?.();
      return;
    }

    const completeBtn = target.closest('[data-quest-complete]');
    if (completeBtn) {
      const gameId = completeBtn.getAttribute('data-quest-complete');
      completeDailyQuest(gameId, getTodayKey(now()), storage, games);
      render();
      return;
    }

    const playLink = target.closest('[data-quest-play]');
    if (playLink) {
      const gameId = playLink.getAttribute('data-quest-play');
      if (gameId) recordGameVisit(gameId, storage, now());
      return;
    }

    const exportBtn = target.closest('[data-sync-export]');
    if (exportBtn) {
      handleExportCopy();
      return;
    }

    const importBtn = target.closest('[data-sync-import]');
    if (importBtn) {
      handleImport();
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && isModalOpen) {
      event.preventDefault?.();
      closeModal();
    }
  }

  function onWindowRefresh() {
    render();
  }

  container.addEventListener?.('click', onClick);
  const doc = container.ownerDocument || globalThis.document;
  doc?.addEventListener?.('keydown', onKeyDown);
  globalThis.window?.addEventListener?.('pageshow', onWindowRefresh);
  globalThis.window?.addEventListener?.('storage', onWindowRefresh);

  render();

  return {
    refresh: render,
    openModal,
    closeModal,
    destroy() {
      setBodyModalLock(false);
      container.removeEventListener?.('click', onClick);
      doc?.removeEventListener?.('keydown', onKeyDown);
      globalThis.window?.removeEventListener?.('pageshow', onWindowRefresh);
      globalThis.window?.removeEventListener?.('storage', onWindowRefresh);
    },
  };
}
