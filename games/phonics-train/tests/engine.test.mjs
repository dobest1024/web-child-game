import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WORLDS,
  STATIONS,
  MAGIC_E_PAIRS,
  WHEEL_ONSETS,
  WHEEL_RIMES,
} from '../levels.js';
import {
  VOICE_MAP,
  VOICE_SCRIPTS,
  CORE_WORD_LIST,
  WORD_AUDIO_MAP,
} from '../voice-map.js';
import {
  ALL_CORE_WORDS,
  CORE_WORD_MAP,
  blendParts,
  blendOnsetRime,
  applyMagicE,
  stripMagicE,
  getExpectedSlotMap,
  createChallengeState,
  placeCarTile,
  removeCarTile,
  clearAllUnlockedTiles,
  isTrainReadyToBlend,
  evaluateTrainBlend,
  spinWordWheel,
  calculateStationStars,
  sanitizeSaveData,
} from '../engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(__dirname, '..');

test('Phonics Train Engine & Assets', async (t) => {
  await t.test('1. blendParts combines CVC short-vowel cars cleanly', () => {
    assert.equal(blendParts({ onset: 'c', nucleus: 'a', coda: 't' }), 'cat');
    assert.equal(blendParts({ onset: 'p', nucleus: 'i', coda: 'g' }), 'pig');
    assert.equal(blendParts({ onset: 'b', nucleus: 'u', coda: 'g' }), 'bug');
  });

  await t.test('2. blendParts combines digraphs, consonant blends, and open vowel teams', () => {
    assert.equal(blendParts({ onset: 'sh', nucleus: 'o', coda: 'p' }), 'shop');
    assert.equal(blendParts({ onset: 'd', nucleus: 'u', coda: 'ck' }), 'duck');
    assert.equal(blendParts({ onset: 'tr', nucleus: 'ai', coda: 'n' }), 'train');
    assert.equal(blendParts({ onset: 'pl', nucleus: 'ay', coda: '' }), 'play');
    assert.equal(blendParts({ onset: 'sn', nucleus: 'ow', coda: '' }), 'snow');
  });

  await t.test('3. blendParts supports both explicit magicE flag and split-digraph notation', () => {
    assert.equal(blendParts({ onset: 'c', nucleus: 'a', coda: 'p', magicE: true }), 'cape');
    assert.equal(blendParts({ onset: 'k', nucleus: 'i', coda: 't', magicE: 'e' }), 'kite');
    assert.equal(blendParts({ onset: 'c', nucleus: 'a_e', coda: 'k' }), 'cake');
    assert.equal(blendParts({ onset: 'b', nucleus: 'i_e', coda: 'k' }), 'bike');
    assert.equal(blendParts({ onset: 'n', nucleus: 'o_e', coda: 's' }), 'nose');
  });

  await t.test('4. blendOnsetRime joins onset and rime strings accurately', () => {
    assert.equal(blendOnsetRime('c', 'at'), 'cat');
    assert.equal(blendOnsetRime('tr', 'ain'), 'train');
    assert.equal(blendOnsetRime('PL', 'AY'), 'play');
  });

  await t.test('5. applyMagicE and stripMagicE handle minimal pairs (cap↔cape, kit↔kite, hop↔hope, cub↔cube)', () => {
    const expectedPairs = [
      ['cap', 'cape'],
      ['kit', 'kite'],
      ['hop', 'hope'],
      ['cub', 'cube'],
      ['cut', 'cute'],
      ['can', 'cane'],
      ['pin', 'pine'],
      ['not', 'note'],
      ['tub', 'tube'],
    ];
    assert.equal(MAGIC_E_PAIRS.length, expectedPairs.length);

    for (const [shortW, longW] of expectedPairs) {
      const forward = applyMagicE(shortW);
      assert.ok(forward && forward.pair, `missing Magic-e pair for ${shortW}`);
      assert.equal(forward.shortWord, shortW);
      assert.equal(forward.longWord, longW);

      const backward = stripMagicE(longW);
      assert.ok(backward && backward.pair, `missing reverse Magic-e pair for ${longW}`);
      assert.equal(backward.shortWord, shortW);
      assert.equal(backward.longWord, longW);
    }
  });

  await t.test('6. 4 Worlds × 3 Stations = 12 Stations and 48 unique core words', () => {
    assert.equal(WORLDS.length, 4);
    assert.equal(STATIONS.length, 12);
    assert.equal(ALL_CORE_WORDS.length, 48);
    assert.equal(CORE_WORD_LIST.length, 48);

    const uniqueWords = new Set(ALL_CORE_WORDS.map((w) => w.word));
    assert.equal(uniqueWords.size, 48, 'all 48 core station words must be unique');

    for (const w of WORLDS) {
      assert.equal(w.stationIds.length, 3);
      for (const stId of w.stationIds) {
        const st = STATIONS.find((s) => s.id === stId);
        assert.ok(st, `missing station ${stId}`);
        assert.equal(st.worldId, w.id);
        assert.equal(st.words.length, 4);
      }
    }
  });

  await t.test('7. every one of the 48 words blends cleanly to its target spelling with complete metadata', () => {
    for (const item of ALL_CORE_WORDS) {
      const blended = blendParts({
        onset: item.onset,
        nucleus: item.nucleus,
        coda: item.coda,
        magicE: item.magicE,
      });
      assert.equal(blended, item.word, `car parts for ${item.word} blended to ${blended}`);
      assert.ok(typeof item.emoji === 'string' && item.emoji.length > 0);
      assert.ok(typeof item.zh === 'string' && item.zh.length > 0);
      assert.ok(typeof item.ipa === 'string' && item.ipa.startsWith('/') && item.ipa.endsWith('/'));
      assert.ok(typeof item.tip === 'string' && item.tip.length >= 8);
      assert.equal(item.magicE, item.worldId === 'world3');
    }
  });

  await t.test('8. every word has valid missingSlots and non-duplicate choices containing expected answers', () => {
    for (const item of ALL_CORE_WORDS) {
      assert.ok(Array.isArray(item.missingSlots) && item.missingSlots.length >= 1 && item.missingSlots.length <= 2);
      assert.ok(Array.isArray(item.choices) && item.choices.length >= 5);
      const uniqueChoices = new Set(item.choices);
      assert.equal(uniqueChoices.size, item.choices.length, `duplicate choices in ${item.word}`);

      const expectedMap = getExpectedSlotMap(item);
      for (const slot of item.missingSlots) {
        assert.ok(slot in expectedMap, `${item.word} references invalid slot ${slot}`);
        const expectedTile = expectedMap[slot];
        assert.ok(expectedTile.length > 0, `${item.word} cannot have empty expected value in missing slot ${slot}`);
        assert.ok(
          item.choices.includes(expectedTile),
          `${item.word} choices missing expected tile "${expectedTile}" for slot ${slot}`,
        );
      }
    }
  });

  await t.test('9. challenge state placement, undo, and clear preserve locked cars and advance activeSlot', () => {
    const fanItem = CORE_WORD_MAP.fan; // missingSlots: ['onset', 'coda']
    let st = createChallengeState(fanItem);
    assert.equal(st.placed.onset, '');
    assert.equal(st.placed.nucleus, 'a');
    assert.equal(st.placed.coda, '');
    assert.equal(st.activeSlot, 'onset');
    assert.equal(isTrainReadyToBlend(st, fanItem), false);

    st = placeCarTile(st, fanItem, 'f');
    assert.equal(st.placed.onset, 'f');
    assert.equal(st.activeSlot, 'coda');
    assert.equal(isTrainReadyToBlend(st, fanItem), false);

    st = placeCarTile(st, fanItem, 'n');
    assert.equal(st.placed.coda, 'n');
    assert.equal(isTrainReadyToBlend(st, fanItem), true);

    st = removeCarTile(st, fanItem);
    assert.equal(st.placed.coda, '');
    assert.equal(st.placed.onset, 'f');
    assert.equal(st.activeSlot, 'coda');

    st = clearAllUnlockedTiles(st, fanItem);
    assert.equal(st.placed.onset, '');
    assert.equal(st.placed.nucleus, 'a');
    assert.equal(st.placed.coda, '');
  });

  await t.test('10. evaluateTrainBlend passes expected slot answers for all 48 core words', () => {
    for (const item of ALL_CORE_WORDS) {
      const expected = getExpectedSlotMap(item);
      const res = evaluateTrainBlend(item, expected);
      assert.equal(res.ready, true, `${item.word} should be ready`);
      assert.equal(res.correct, true, `${item.word} expected answer failed`);
      assert.deepEqual(res.wrongSlots, []);
      assert.equal(res.spelled, item.word);
      assert.equal(res.audioPath, `audio/words/${item.word}.mp3`);
    }
  });

  await t.test('11. evaluateTrainBlend diagnoses empty slots and wrong tiles accurately', () => {
    const capeItem = CORE_WORD_MAP.cape; // missingSlots: ['nucleus', 'magicE']
    const init = createChallengeState(capeItem);
    const incomplete = evaluateTrainBlend(capeItem, init.placed);
    assert.equal(incomplete.ready, false);
    assert.equal(incomplete.correct, false);
    assert.deepEqual(incomplete.emptySlots, ['nucleus', 'magicE']);

    const wrongVowel = evaluateTrainBlend(capeItem, {
      onset: 'c',
      nucleus: 'i',
      coda: 'p',
      magicE: 'e',
    });
    assert.equal(wrongVowel.ready, true);
    assert.equal(wrongVowel.correct, false);
    assert.deepEqual(wrongVowel.wrongSlots, ['nucleus']);
    assert.equal(wrongVowel.spelled, 'cipe');
  });

  await t.test('12. spinWordWheel identifies core dictionary words with native MP3 paths', () => {
    const catRes = spinWordWheel('c', 'at');
    assert.equal(catRes.kind, 'core');
    assert.equal(catRes.isRealWord, true);
    assert.equal(catRes.word, 'cat');
    assert.equal(catRes.audioPath, 'audio/words/cat.mp3');

    const trainRes = spinWordWheel('tr', 'ain');
    assert.equal(trainRes.kind, 'core');
    assert.equal(trainRes.word, 'train');

    const kiteRes = spinWordWheel('k', 'ite');
    assert.equal(kiteRes.kind, 'core');
    assert.equal(kiteRes.magicE, true);
  });

  await t.test('13. spinWordWheel identifies bonus real English words accurately', () => {
    for (const [onset, rime, expectedWord] of [
      ['b', 'at', 'bat'],
      ['r', 'ing', 'ring'],
      ['pl', 'an', 'plan'],
      ['m', 'ake', 'make'],
    ]) {
      const res = spinWordWheel(onset, rime);
      assert.ok(res);
      assert.equal(res.word, expectedWord);
      assert.equal(res.kind, 'bonus');
      assert.equal(res.isRealWord, true);
      assert.ok(res.zh.length > 0);
    }
  });

  await t.test('14. spinWordWheel classifies alien nonsense words with decoded IPA', () => {
    for (const [onset, rime, expectedWord] of [
      ['c', 'ug', 'cug'],
      ['h', 'ing', 'hing'],
      ['tr', 'ake', 'trake'],
      ['pl', 'ee', 'plee'],
    ]) {
      const res = spinWordWheel(onset, rime);
      assert.ok(res);
      assert.equal(res.word, expectedWord);
      assert.equal(res.kind, 'alien');
      assert.equal(res.isRealWord, false);
      assert.equal(res.audioPath, null);
      assert.ok(res.ipa.startsWith('/') && res.ipa.endsWith('/'));
    }
    assert.equal(spinWordWheel('invalid', 'at'), null);
  });

  await t.test('15. all 110 Word-Wheel combinations are child-safe and deterministic', () => {
    const bannedWords = new Set(['shat', 'fap', 'cig', 'ass', 'shit', 'fuck', 'damn', 'hell', 'pee']);
    let realCount = 0;
    let alienCount = 0;
    for (const onset of WHEEL_ONSETS) {
      for (const rimeObj of WHEEL_RIMES) {
        const res = spinWordWheel(onset, rimeObj);
        assert.ok(res, `wheel returned null for ${onset} + ${rimeObj.rime}`);
        assert.ok(!bannedWords.has(res.word), `unsafe word generated: ${res.word}`);
        if (res.isRealWord) realCount += 1;
        else alienCount += 1;
      }
    }
    assert.equal(realCount + alienCount, WHEEL_ONSETS.length * WHEEL_RIMES.length);
    assert.ok(realCount >= 35, `expected >=35 real words on wheel, got ${realCount}`);
    assert.ok(alienCount >= 40, `expected >=40 alien words on wheel, got ${alienCount}`);
  });

  await t.test('16. calculateStationStars and sanitizeSaveData handle valid and corrupted data', () => {
    assert.equal(calculateStationStars(0, 0), 3);
    assert.equal(calculateStationStars(1, 0), 2);
    assert.equal(calculateStationStars(1, 1), 2);
    assert.equal(calculateStationStars(3, 0), 1);

    const cleaned = sanitizeSaveData({
      stationStars: { 1: 3, 2: 2, 12: 5, 0: 3, 99: 2, bad: 1 },
      collectedWords: ['cat', 'train', 'not_a_core_word', 123],
      wheelRealWords: ['cat', 'bat', 'cug_alien_not_real'],
    });
    assert.deepEqual(cleaned.stationStars, { 1: 3, 2: 2 });
    assert.deepEqual(cleaned.collectedWords, ['cat', 'train']);
    assert.deepEqual(cleaned.wheelRealWords, ['cat', 'bat']);
    assert.deepEqual(sanitizeSaveData(null), {
      stationStars: {},
      collectedWords: [],
      wheelRealWords: [],
    });
  });

  await t.test('17. all 8 Mandarin MP3s in VOICE_MAP and 48 English MP3s in WORD_AUDIO_MAP exist >1KB with zero .raw.mp3', () => {
    const voiceKeys = Object.keys(VOICE_MAP);
    assert.equal(voiceKeys.length, 8);
    assert.equal(VOICE_SCRIPTS.length, 8);

    for (const key of voiceKeys) {
      const fullPath = path.join(GAME_ROOT, VOICE_MAP[key]);
      assert.ok(fs.existsSync(fullPath), `missing Mandarin MP3: ${VOICE_MAP[key]}`);
      const stat = fs.statSync(fullPath);
      assert.ok(stat.size > 1024, `Mandarin MP3 too small (${stat.size}B): ${VOICE_MAP[key]}`);
    }

    const wordKeys = Object.keys(WORD_AUDIO_MAP);
    assert.equal(wordKeys.length, 48);
    for (const word of ALL_CORE_WORDS.map((w) => w.word)) {
      const rel = WORD_AUDIO_MAP[word];
      assert.ok(rel, `missing WORD_AUDIO_MAP entry for ${word}`);
      const fullPath = path.join(GAME_ROOT, rel);
      assert.ok(fs.existsSync(fullPath), `missing English word MP3: ${rel}`);
      const stat = fs.statSync(fullPath);
      assert.ok(stat.size > 1024, `English word MP3 too small (${stat.size}B): ${rel}`);
    }

    // Ensure zero temporary .raw.mp3 files remain anywhere in audio/
    for (const sub of ['audio/voice', 'audio/words']) {
      const files = fs.readdirSync(path.join(GAME_ROOT, sub));
      const rawLeftovers = files.filter((f) => f.includes('.raw.'));
      assert.deepEqual(rawLeftovers, [], `leftover .raw files found in ${sub}`);
    }
  });

  await t.test('18. repo standards: back-link target="_top", overscroll-behavior: none, and zero external URLs', () => {
    const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(GAME_ROOT, 'style.css'), 'utf8');

    assert.match(html, /<a\s+href="\/"\s+target="_top"/);
    assert.match(css, /overscroll-behavior:\s*none/);

    const sourceFiles = [
      'index.html',
      'style.css',
      'engine.js',
      'levels.js',
      'audio.js',
      'voice-map.js',
      'game.js',
    ];
    for (const file of sourceFiles) {
      const content = fs.readFileSync(path.join(GAME_ROOT, file), 'utf8');
      assert.doesNotMatch(
        content,
        /https?:\/\//i,
        `unexpected external URL found in ${file}`,
      );
    }
  });
});
