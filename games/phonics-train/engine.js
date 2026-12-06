// 自然拼读小火车 (phonics-train) - 核心拼读规则引擎与状态纯函数模块
import {
  WORLDS,
  STATIONS,
  MAGIC_E_PAIRS,
  WHEEL_ONSETS,
  WHEEL_RIMES,
  ONSET_IPA,
  WHEEL_BONUS_WORDS,
} from './levels.js';
import { WORD_AUDIO_MAP } from './voice-map.js';

export const SLOT_LABELS = {
  onset: '🚂 车头音',
  nucleus: '🚃 元音核心',
  coda: '🚋 车尾音',
  magicE: '🪄 魔法静音 e',
};

// 汇总全部 48 个核心车站单词
export const ALL_CORE_WORDS = STATIONS.flatMap((station) =>
  station.words.map((item, idx) => ({
    ...item,
    stationId: station.id,
    stationCode: station.code,
    worldId: station.worldId,
    orderInStation: idx,
  })),
);

export const CORE_WORD_MAP = Object.fromEntries(
  ALL_CORE_WORDS.map((item) => [item.word, item]),
);

const MAGIC_PAIR_BY_SHORT = Object.fromEntries(
  MAGIC_E_PAIRS.map((p) => [p.shortWord, p]),
);

const MAGIC_PAIR_BY_LONG = Object.fromEntries(
  MAGIC_E_PAIRS.map((p) => [p.longWord, p]),
);

/**
 * 将车头 (onset)、元音核 (nucleus)、车尾 (coda) 与可选静音魔法 e 拼合为完整英语单词。
 * 同时支持显式 magicE: true 以及分离双元音标记（如 nucleus: 'a_e', coda: 'k' → 'cake'）。
 */
export function blendParts({ onset = '', nucleus = '', coda = '', magicE = false } = {}) {
  const o = String(onset || '').trim().toLowerCase();
  const n = String(nucleus || '').trim().toLowerCase();
  const c = String(coda || '').trim().toLowerCase();

  if (n.includes('_')) {
    const [vowel, tailE = 'e'] = n.split('_');
    return `${o}${vowel}${c}${tailE}`;
  }

  const suffixE = magicE === true || magicE === 'e' ? 'e' : '';
  return `${o}${n}${c}${suffixE}`;
}

/**
 * 车头 + 韵尾直接拼合（用于自由拼读摩天轮与押韵词族练习）
 */
export function blendOnsetRime(onset = '', rime = '') {
  return `${String(onset || '').trim().toLowerCase()}${String(rime || '').trim().toLowerCase()}`;
}

/**
 * 魔法静音 e 变身器：输入短元音 CVC（如 cap / kit / hop / cub）返回长元音魔法词详情
 */
export function applyMagicE(shortWord) {
  const key = String(shortWord || '').trim().toLowerCase();
  if (!key) return null;
  const matched = MAGIC_PAIR_BY_SHORT[key];
  if (matched) {
    return {
      shortWord: matched.shortWord,
      longWord: matched.longWord,
      pair: matched,
    };
  }
  if (key.endsWith('e')) {
    return { shortWord: key.slice(0, -1), longWord: key, pair: MAGIC_PAIR_BY_LONG[key] || null };
  }
  const candidate = `${key}e`;
  return {
    shortWord: key,
    longWord: candidate,
    pair: MAGIC_PAIR_BY_LONG[candidate] || null,
  };
}

/**
 * 拔掉句尾魔法静音 e，观察长元音词退回短元音词（如 cape → cap, kite → kit）
 */
export function stripMagicE(longWord) {
  const key = String(longWord || '').trim().toLowerCase();
  const matched = MAGIC_PAIR_BY_LONG[key];
  if (matched) {
    return {
      shortWord: matched.shortWord,
      longWord: matched.longWord,
      pair: matched,
    };
  }
  if (key.length > 2 && key.endsWith('e')) {
    return {
      shortWord: key.slice(0, -1),
      longWord: key,
      pair: null,
    };
  }
  return null;
}

/**
 * 获取单词对应的火车槽位序列与标准答案映射
 */
export function getTrainSlots(wordItem) {
  return wordItem && wordItem.magicE
    ? ['onset', 'nucleus', 'coda', 'magicE']
    : ['onset', 'nucleus', 'coda'];
}

export function getExpectedSlotMap(wordItem) {
  const map = {
    onset: wordItem.onset,
    nucleus: wordItem.nucleus,
    coda: wordItem.coda,
  };
  if (wordItem.magicE) {
    map.magicE = 'e';
  }
  return map;
}

/**
 * 创建单个单词拼读关卡的初始状态
 */
export function createChallengeState(wordItem) {
  const slots = getTrainSlots(wordItem);
  const expected = getExpectedSlotMap(wordItem);
  const missingSet = new Set(wordItem.missingSlots || []);
  const placed = {};
  const lockedSlots = [];

  for (const slot of slots) {
    if (missingSet.has(slot)) {
      placed[slot] = '';
    } else {
      placed[slot] = expected[slot];
      lockedSlots.push(slot);
    }
  }

  const firstEmpty = (wordItem.missingSlots || [])[0] || null;
  return {
    placed,
    lockedSlots,
    activeSlot: firstEmpty,
    placementOrder: [],
    mistakes: 0,
    hintUsed: false,
    magicPreviewShort: false,
    completed: false,
  };
}

/**
 * 将零件放入当前选中（或指定）的可编辑车厢槽位，并自动跳向下一个空槽
 */
export function placeCarTile(state, wordItem, tileValue, targetSlot = null) {
  if (!state || state.completed) return state;
  const missing = wordItem.missingSlots || [];
  if (missing.length === 0) return state;

  const chosenSlot =
    targetSlot && missing.includes(targetSlot)
      ? targetSlot
      : state.activeSlot && missing.includes(state.activeSlot)
        ? state.activeSlot
        : missing[0];

  const nextPlaced = {
    ...state.placed,
    [chosenSlot]: String(tileValue || '').trim().toLowerCase(),
  };

  const nextOrder = state.placementOrder.filter((s) => s !== chosenSlot);
  nextOrder.push(chosenSlot);

  const nextEmpty = missing.find((s) => !nextPlaced[s]) || chosenSlot;

  return {
    ...state,
    placed: nextPlaced,
    activeSlot: nextEmpty,
    placementOrder: nextOrder,
  };
}

/**
 * 清空指定车厢，或撤回最近一次放入的车厢零件
 */
export function removeCarTile(state, wordItem, slotName = null) {
  if (!state || state.completed) return state;
  const missing = wordItem.missingSlots || [];
  let target = slotName;

  if (!target) {
    for (let i = state.placementOrder.length - 1; i >= 0; i -= 1) {
      const candidate = state.placementOrder[i];
      if (missing.includes(candidate) && state.placed[candidate]) {
        target = candidate;
        break;
      }
    }
  }

  if (!target || !missing.includes(target)) return state;

  return {
    ...state,
    placed: {
      ...state.placed,
      [target]: '',
    },
    activeSlot: target,
    placementOrder: state.placementOrder.filter((s) => s !== target),
  };
}

/**
 * 清空当前单词所有待填车厢
 */
export function clearAllUnlockedTiles(state, wordItem) {
  if (!state || state.completed) return state;
  const missing = wordItem.missingSlots || [];
  const nextPlaced = { ...state.placed };
  for (const s of missing) {
    nextPlaced[s] = '';
  }
  return {
    ...state,
    placed: nextPlaced,
    activeSlot: missing[0] || null,
    placementOrder: [],
  };
}

/**
 * 判断所有待填车厢是否已装满零件，可进行滑音合体发车
 */
export function isTrainReadyToBlend(state, wordItem) {
  const missing = wordItem.missingSlots || [];
  return missing.every((slot) => Boolean(state.placed && state.placed[slot]));
}

/**
 * 评估玩家拼装的车厢并发车验证
 */
export function evaluateTrainBlend(wordItem, placedInput) {
  const expected = getExpectedSlotMap(wordItem);
  const slots = getTrainSlots(wordItem);
  const missing = wordItem.missingSlots || [];

  const emptySlots = missing.filter((s) => !placedInput || !placedInput[s]);
  if (emptySlots.length > 0) {
    const names = emptySlots.map((s) => SLOT_LABELS[s]).join('、');
    return {
      ready: false,
      correct: false,
      emptySlots,
      wrongSlots: [],
      spelled: '',
      feedback: `还有 ${names} 空着呢！先从零件台选好字母装上车厢吧！`,
    };
  }

  const effective = {};
  for (const s of slots) {
    effective[s] = placedInput && s in placedInput ? placedInput[s] : expected[s];
  }

  const spelled = blendParts({
    onset: effective.onset,
    nucleus: effective.nucleus,
    coda: effective.coda,
    magicE: wordItem.magicE ? effective.magicE === 'e' : false,
  });

  const wrongSlots = slots.filter((s) => effective[s] !== expected[s]);

  if (wrongSlots.length === 0 && spelled === wordItem.word) {
    return {
      ready: true,
      correct: true,
      emptySlots: [],
      wrongSlots: [],
      spelled,
      word: wordItem.word,
      audioPath: WORD_AUDIO_MAP[wordItem.word] || null,
      feedback: `🎉 合体成功！${wordItem.word} ${wordItem.ipa} · ${wordItem.emoji} ${wordItem.zh}！${wordItem.tip}`,
    };
  }

  const firstWrong = wrongSlots[0];
  const slotName = SLOT_LABELS[firstWrong] || '车厢';
  let detail = `噗嗤～${slotName}放了「${effective[firstWrong]}」，拼成了「${spelled}」，还不是「${wordItem.zh}」哦！`;
  if (firstWrong === 'magicE') {
    detail = '句尾需要请出不发音的「魔法小 e」，才能把前面的元音变成字母本音哦！';
  } else if (firstWrong === 'nucleus') {
    detail = `仔细听听中间的元音声音，${slotName}换一张卡片再试试吧！`;
  }

  return {
    ready: true,
    correct: false,
    emptySlots: [],
    wrongSlots,
    spelled,
    word: wordItem.word,
    audioPath: WORD_AUDIO_MAP[wordItem.word] || null,
    feedback: detail,
  };
}

const ALIEN_MASCOTS = ['👾', '🛸', '👽', '🐙', '🤖'];
const ALIEN_PLANETS = ['咕噜星', '啵啵星', '奇奇星', '叮当星', '泡泡星'];

/**
 * 自由拼读摩天轮查询：区分 48 核心真词、附加词典真词 与 搞笑外星假词
 */
export function spinWordWheel(onset, rimeInput) {
  const cleanOnset = String(onset || '').trim().toLowerCase();
  const rimeObj =
    typeof rimeInput === 'string'
      ? WHEEL_RIMES.find((r) => r.rime === rimeInput.trim().toLowerCase()) || {
          rime: rimeInput.trim().toLowerCase(),
          nucleus: rimeInput.trim().toLowerCase(),
          coda: '',
          magicE: false,
          ipaRime: rimeInput.trim().toLowerCase(),
        }
      : rimeInput;

  if (!WHEEL_ONSETS.includes(cleanOnset) || !rimeObj || !rimeObj.rime) {
    return null;
  }

  const word = blendOnsetRime(cleanOnset, rimeObj.rime);
  const onsetIpa = ONSET_IPA[cleanOnset] || cleanOnset;
  const decodedIpa = `/${onsetIpa}${rimeObj.ipaRime}/`;

  const coreHit = CORE_WORD_MAP[word];
  if (coreHit) {
    return {
      word,
      kind: 'core',
      isRealWord: true,
      emoji: coreHit.emoji,
      zh: coreHit.zh,
      ipa: coreHit.ipa,
      onset: cleanOnset,
      nucleus: rimeObj.nucleus,
      coda: rimeObj.coda,
      magicE: rimeObj.magicE,
      audioPath: WORD_AUDIO_MAP[word] || null,
      message: `🌟 拼出核心图鉴真词！${word} ${coreHit.ipa} —— ${coreHit.emoji} ${coreHit.zh}！`,
    };
  }

  const bonusHit = WHEEL_BONUS_WORDS[word];
  if (bonusHit) {
    return {
      word,
      kind: 'bonus',
      isRealWord: true,
      emoji: bonusHit.emoji,
      zh: bonusHit.zh,
      ipa: bonusHit.ipa,
      onset: cleanOnset,
      nucleus: rimeObj.nucleus,
      coda: rimeObj.coda,
      magicE: rimeObj.magicE,
      audioPath: WORD_AUDIO_MAP[word] || null,
      message: `✨ 发现隐藏真词彩蛋！${word} ${bonusHit.ipa} —— ${bonusHit.emoji} ${bonusHit.zh}！`,
    };
  }

  // 计算稳定有趣的搞笑外星词吉祥物
  let hash = 0;
  for (let i = 0; i < word.length; i += 1) {
    hash = (hash * 31 + word.charCodeAt(i)) >>> 0;
  }
  const alienEmoji = ALIEN_MASCOTS[hash % ALIEN_MASCOTS.length];
  const planet = ALIEN_PLANETS[hash % ALIEN_PLANETS.length];

  return {
    word,
    kind: 'alien',
    isRealWord: false,
    emoji: alienEmoji,
    zh: `${planet}搞笑外星词`,
    ipa: decodedIpa,
    onset: cleanOnset,
    nucleus: rimeObj.nucleus,
    coda: rimeObj.coda,
    magicE: rimeObj.magicE,
    audioPath: null,
    message: `${alienEmoji} 噗噜噜！拼出${planet}语「${word}」${decodedIpa}！地球词典里没有它，但你能按规则读出来就超棒！`,
  };
}

/**
 * 根据整站（4 个词）累计失误与提示次数评定 1–3 星
 */
export function calculateStationStars(mistakes = 0, hintsUsed = 0) {
  const m = Math.max(0, Number(mistakes) || 0);
  const h = Math.max(0, Number(hintsUsed) || 0);
  const penalty = m + h;
  if (penalty === 0) return 3;
  if (penalty <= 2) return 2;
  return 1;
}

/**
 * 校验并清洗本地存档（星星记录 + 图鉴已收集真词）
 */
export function sanitizeSaveData(raw) {
  const fallback = {
    stationStars: {},
    collectedWords: [],
    wheelRealWords: [],
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const stationStars = {};
  if (raw.stationStars && typeof raw.stationStars === 'object' && !Array.isArray(raw.stationStars)) {
    for (const [k, v] of Object.entries(raw.stationStars)) {
      const id = Number(k);
      const stars = Number(v);
      if (Number.isInteger(id) && id >= 1 && id <= STATIONS.length && stars >= 1 && stars <= 3) {
        stationStars[id] = Math.min(3, Math.floor(stars));
      }
    }
  }

  const collectedSet = new Set();
  if (Array.isArray(raw.collectedWords)) {
    for (const w of raw.collectedWords) {
      if (typeof w === 'string' && CORE_WORD_MAP[w]) {
        collectedSet.add(w);
      }
    }
  }

  const wheelSet = new Set();
  if (Array.isArray(raw.wheelRealWords)) {
    for (const w of raw.wheelRealWords) {
      if (typeof w === 'string' && (CORE_WORD_MAP[w] || WHEEL_BONUS_WORDS[w])) {
        wheelSet.add(w);
      }
    }
  }

  return {
    stationStars,
    collectedWords: [...collectedSet],
    wheelRealWords: [...wheelSet],
  };
}

export function getWorldById(worldId) {
  return WORLDS.find((w) => w.id === worldId) || WORLDS[0];
}

export function getStationById(stationId) {
  return STATIONS.find((s) => s.id === Number(stationId)) || STATIONS[0];
}
