import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALL_QUESTIONS,
  CASES,
  CHAPTERS,
  DEDIDE_RULES,
  LEVELS,
  QUESTION_BY_ID,
  SCENE_THEMES,
  SICK_SYMPTOMS,
} from '../levels.js';
import {
  calculateCaseStars,
  createBlitzDeck,
  evaluateDedideChoice,
  evaluateSickDiagnosis,
  evaluateSickPrescription,
  evaluateTypoCatch,
  evaluateTypoFix,
  getBlitzRank,
  getMistakeQuestions,
  inspectDedideHint,
  isClickableChar,
  recordMistakeInVault,
  resolveMistakeInVault,
  sanitizeCaseStars,
  sanitizeMistakeVault,
  scoreBlitzResult,
  splitSickSentence,
  tokenizeSentence,
} from '../engine.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.resolve(__dirname, '..');

test('Typo Detective (错别字与「的地得」大侦探) Suite', async (t) => {
  await t.test('1. exposes 3 chapters, 15 cases, and 60 unique curated questions', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(CASES.length, 15);
    assert.equal(LEVELS.length, 15);
    assert.equal(ALL_QUESTIONS.length, 60);
    assert.equal(Object.keys(QUESTION_BY_ID).length, 60);

    const seenQuestionIds = new Set();
    for (let i = 0; i < CASES.length; i += 1) {
      const c = CASES[i];
      assert.equal(c.id, i + 1);
      const ch = CHAPTERS.find((item) => item.id === c.chapter);
      assert.ok(ch, `case ${c.id} missing valid chapter`);
      assert.ok(c.id >= ch.range[0] && c.id <= ch.range[1]);
      assert.equal(c.mode, ch.mode);
      assert.equal(c.questions.length, 4, `case ${c.id} must have 4 questions`);

      for (const q of c.questions) {
        assert.ok(!seenQuestionIds.has(q.id), `duplicate question id ${q.id}`);
        seenQuestionIds.add(q.id);
        assert.ok(SCENE_THEMES[q.sceneType], `question ${q.id} has unknown sceneType ${q.sceneType}`);
        assert.ok(typeof q.sceneTitle === 'string' && q.sceneTitle.length >= 4);
        assert.ok(typeof q.mnemonic === 'string' && q.mnemonic.length >= 10);
      }
    }
  });

  await t.test('2. uses all 4 illustrated town scene types across the 60 questions', () => {
    const counts = { shop: 0, diary: 0, broadcast: 0, chalkboard: 0 };
    for (const q of ALL_QUESTIONS) {
      counts[q.sceneType] += 1;
    }
    for (const [sceneKey, count] of Object.entries(counts)) {
      assert.ok(count >= 10, `sceneType ${sceneKey} should appear frequently, got ${count}`);
    }
  });

  await t.test('3. validates all 20 Chapter 1 (的/地/得) questions and rule consistency', () => {
    const ch1 = ALL_QUESTIONS.filter((q) => q.chapter === 1);
    assert.equal(ch1.length, 20);

    const answerDist = { 的: 0, 地: 0, 得: 0 };
    for (const q of ch1) {
      assert.equal(q.type, 'dedide');
      assert.deepEqual(q.options, ['的', '地', '得']);
      assert.ok(['的', '地', '得'].includes(q.answer));
      assert.equal(q.answerIndex, q.options.indexOf(q.answer));
      answerDist[q.answer] += 1;

      const rule = DEDIDE_RULES[q.ruleType];
      assert.ok(rule, `missing ruleType for ${q.id}`);
      assert.equal(rule.mark, q.answer, `${q.id} ruleType ${q.ruleType} disagrees with answer ${q.answer}`);
      assert.ok(q.before.length > 0 && q.afterWord.length > 0);
      if (q.ruleType === 'de3') {
        assert.ok(q.beforeAnchor && q.before.endsWith(q.beforeAnchor), `${q.id} de3 must end before with beforeAnchor`);
      }

      const okRes = evaluateDedideChoice(q, q.answer);
      assert.equal(okRes.correct, true);
      assert.equal(okRes.previewSentence, q.correctSentence);

      for (const wrongOpt of q.options) {
        if (wrongOpt === q.answer) continue;
        const badRes = evaluateDedideChoice(q, wrongOpt);
        assert.equal(badRes.correct, false);
        assert.notEqual(badRes.previewSentence, q.correctSentence);
        assert.ok(badRes.feedback.length > 8);
      }
    }

    assert.ok(answerDist['的'] >= 5 && answerDist['地'] >= 5 && answerDist['得'] >= 5);
  });

  await t.test('4. inspectDedideHint classifies post-blank word and rule formula accurately', () => {
    const qDe1 = QUESTION_BY_ID.q_1_1;
    const h1 = inspectDedideHint(qDe1);
    assert.equal(h1.mark, '的');
    assert.equal(h1.wordAfter, '草莓蛋糕');
    assert.match(h1.formula, /名词前用「白勺的」/);
    assert.equal(h1.voiceKey, 'rule_de1');

    const qDe2 = QUESTION_BY_ID.q_2_1;
    const h2 = inspectDedideHint(qDe2);
    assert.equal(h2.mark, '地');
    assert.equal(h2.wordAfter, '跳');
    assert.match(h2.formula, /动词前用「土也地」/);

    const qDe3 = QUESTION_BY_ID.q_2_2;
    const h3 = inspectDedideHint(qDe3);
    assert.equal(h3.mark, '得');
    assert.equal(h3.beforeAnchor, '跳');
    assert.equal(h3.wordAfter, '真高');
    assert.match(h3.formula, /双人得/);

    assert.equal(inspectDedideHint(QUESTION_BY_ID.q_6_1), null);
  });

  await t.test('5. validates all 20 Chapter 2 (错别字抓捕) indices, unique wrongChar, and 4 twin options', () => {
    const ch2 = ALL_QUESTIONS.filter((q) => q.chapter === 2);
    assert.equal(ch2.length, 20);

    const requiredFamilies = [
      '在 / 再',
      '坐 / 座',
      '汽 / 气',
      '园 / 圆',
      '晴 / 睛 / 情 / 蜻',
      '辩 / 辨 / 辫',
      '已 / 己',
      '戴 / 带',
      '做 / 作',
      '进 / 近',
      '象 / 像',
      '蓝 / 篮',
    ];
    const presentFamilies = new Set(ch2.map((q) => q.pairTag));
    for (const fam of requiredFamilies) {
      assert.ok(presentFamilies.has(fam), `missing required homophone/twin family: ${fam}`);
    }

    for (const q of ch2) {
      assert.equal(q.type, 'typo');
      assert.equal(q.wrongChar.length, 1);
      assert.equal(q.correctChar.length, 1);
      assert.notEqual(q.wrongChar, q.correctChar);
      assert.ok(isClickableChar(q.wrongChar));

      // 错别字必须在目标索引处且在句中唯一出现，杜绝歧义
      assert.ok(q.typoIndex >= 0 && q.typoIndex < q.wrongSentence.length, `${q.id} invalid typoIndex`);
      assert.equal(q.wrongSentence[q.typoIndex], q.wrongChar, `${q.id} wrongChar mismatch at typoIndex`);
      assert.equal(
        q.wrongSentence.indexOf(q.wrongChar),
        q.wrongSentence.lastIndexOf(q.wrongChar),
        `${q.id} wrongChar ${q.wrongChar} appears multiple times in wrongSentence`,
      );

      // 替换后生成的正确句子必须与原句不同且仅该字变化
      assert.notEqual(q.correctSentence, q.wrongSentence);
      assert.equal(q.correctSentence.length, q.wrongSentence.length);
      assert.equal(q.correctSentence[q.typoIndex], q.correctChar);

      // 4 个不重复单字选项，且包含唯一正确答案
      assert.equal(q.options.length, 4, `${q.id} must have 4 options`);
      assert.equal(new Set(q.options).size, 4, `${q.id} has duplicate options`);
      assert.ok(q.answerIndex >= 0 && q.answerIndex < 4, `${q.id} invalid answerIndex`);
      assert.equal(q.options[q.answerIndex], q.correctChar);
    }
  });

  await t.test('6. evaluateTypoCatch & evaluateTypoFix handle hits, misses, punctuation, and bounds', () => {
    const q = QUESTION_BY_ID.q_7_1; // 大睛天 -> 大晴天

    const outOfBounds = evaluateTypoCatch(q, 999);
    assert.equal(outOfBounds.caught, false);
    assert.equal(outOfBounds.validTap, false);

    const commaIdx = q.wrongSentence.indexOf('，');
    const punctTap = evaluateTypoCatch(q, commaIdx);
    assert.equal(punctTap.caught, false);
    assert.equal(punctTap.validTap, false);

    const innocentTap = evaluateTypoCatch(q, 0);
    assert.equal(innocentTap.caught, false);
    assert.equal(innocentTap.validTap, true);

    const caught = evaluateTypoCatch(q, q.typoIndex);
    assert.equal(caught.caught, true);
    assert.equal(caught.wrongChar, '睛');

    const pickedSameWrong = evaluateTypoFix(q, '睛');
    assert.equal(pickedSameWrong.correct, false);
    assert.equal(pickedSameWrong.isSameWrongChar, true);

    const pickedOtherWrong = evaluateTypoFix(q, '蜻');
    assert.equal(pickedOtherWrong.correct, false);
    assert.equal(pickedOtherWrong.isSameWrongChar, false);

    const pickedRight = evaluateTypoFix(q, q.answerIndex);
    assert.equal(pickedRight.correct, true);
    assert.equal(pickedRight.correctSentence, q.correctSentence);
  });

  await t.test('7. tokenizeSentence separates clickable characters from Chinese punctuation', () => {
    const tokens = tokenizeSentence('你好，世界！');
    assert.equal(tokens.length, 6);
    assert.equal(tokens[0].clickable, true);
    assert.equal(tokens[2].char, '，');
    assert.equal(tokens[2].clickable, false);
    assert.equal(tokens[5].char, '！');
    assert.equal(tokens[5].clickable, false);
  });

  await t.test('8. validates all 20 Chapter 3 (病句急诊室) symptoms, sickSpan substrings, and prescriptions', () => {
    const ch3 = ALL_QUESTIONS.filter((q) => q.chapter === 3);
    assert.equal(ch3.length, 20);

    const validSymptoms = new Set(SICK_SYMPTOMS.map((s) => s.id));
    const symptomCounts = { missing: 0, contradiction: 0, collocation: 0, redundancy: 0 };

    for (const q of ch3) {
      assert.equal(q.type, 'sick');
      assert.ok(validSymptoms.has(q.symptom), `${q.id} invalid symptom ${q.symptom}`);
      symptomCounts[q.symptom] += 1;

      assert.ok(q.wrongSentence.includes(q.sickSpan), `${q.id} sickSpan not found in wrongSentence`);
      const parts = splitSickSentence(q);
      assert.equal(parts.head + parts.sick + parts.tail, q.wrongSentence);

      assert.notEqual(q.correctSentence, q.wrongSentence);
      assert.ok(q.correctSentence.length >= 8);

      assert.equal(q.options.length, 4);
      assert.equal(new Set(q.options).size, 4, `${q.id} duplicate prescription options`);
      assert.ok(q.answerIndex >= 0 && q.answerIndex < 4);

      const diagOk = evaluateSickDiagnosis(q, q.symptom);
      assert.equal(diagOk.correct, true);
      for (const symId of validSymptoms) {
        if (symId === q.symptom) continue;
        assert.equal(evaluateSickDiagnosis(q, symId).correct, false);
      }

      const rxOk = evaluateSickPrescription(q, q.answerIndex);
      assert.equal(rxOk.correct, true);
      assert.equal(rxOk.correctSentence, q.correctSentence);
      for (let idx = 0; idx < 4; idx += 1) {
        if (idx === q.answerIndex) continue;
        assert.equal(evaluateSickPrescription(q, idx).correct, false);
      }
    }

    assert.equal(symptomCounts.missing, 5);
    assert.equal(symptomCounts.contradiction, 5);
    assert.equal(symptomCounts.collocation, 5);
    assert.equal(symptomCounts.redundancy, 5);
  });

  await t.test('9. answerIndex varies across 0..3 in Chapters 2 and 3 (never fixed to one slot)', () => {
    const ch2Indices = new Set(ALL_QUESTIONS.filter((q) => q.chapter === 2).map((q) => q.answerIndex));
    const ch3Indices = new Set(ALL_QUESTIONS.filter((q) => q.chapter === 3).map((q) => q.answerIndex));
    assert.deepEqual([...ch2Indices].sort(), [0, 1, 2, 3]);
    assert.deepEqual([...ch3Indices].sort(), [0, 1, 2, 3]);
  });

  await t.test('10. Mistake Vault records misses, increments counts, sorts priority, and resolves mastered items', () => {
    let vault = sanitizeMistakeVault(null);
    assert.deepEqual(vault, {});

    vault = recordMistakeInVault(vault, 'q_1_1', 1000);
    vault = recordMistakeInVault(vault, 'q_7_2', 2000);
    vault = recordMistakeInVault(vault, 'q_1_1', 3000);
    vault = recordMistakeInVault(vault, 'non_existent_id', 4000);

    assert.equal(Object.keys(vault).length, 2);
    assert.equal(vault.q_1_1.wrongCount, 2);
    assert.equal(vault.q_7_2.wrongCount, 1);

    const ordered = getMistakeQuestions(vault);
    assert.equal(ordered.length, 2);
    assert.equal(ordered[0].id, 'q_1_1');
    assert.equal(ordered[1].id, 'q_7_2');

    vault = resolveMistakeInVault(vault, 'q_1_1');
    assert.equal(Object.keys(vault).length, 1);
    assert.equal(vault.q_1_1, undefined);
    assert.equal(vault.q_7_2.wrongCount, 1);
  });

  await t.test('11. sanitizeMistakeVault and sanitizeCaseStars reject corrupted localStorage data', () => {
    const dirtyVault = {
      q_2_1: { wrongCount: '3', lastMissedAt: 500 },
      bad_id: { wrongCount: 9 },
      q_3_1: 'invalid',
    };
    const cleanVault = sanitizeMistakeVault(dirtyVault);
    assert.deepEqual(Object.keys(cleanVault), ['q_2_1']);
    assert.equal(cleanVault.q_2_1.wrongCount, 3);

    const dirtyStars = { 1: 3, 2: '2', 15: 9, 0: 3, 16: 2, foo: 1, 4: 0 };
    assert.deepEqual(sanitizeCaseStars(dirtyStars, 15), { 1: 3, 2: 2, 15: 3 });
    assert.deepEqual(sanitizeCaseStars([], 15), {});
  });

  await t.test('12. calculateCaseStars awards 1-3 detective stars accurately', () => {
    assert.equal(calculateCaseStars(0, 0), 3);
    assert.equal(calculateCaseStars(0, 1), 3);
    assert.equal(calculateCaseStars(1, 0), 2);
    assert.equal(calculateCaseStars(0, 2), 2);
    assert.equal(calculateCaseStars(2, 0), 1);
    assert.equal(calculateCaseStars(4, 3), 1);
  });

  await t.test('13. 60s Blitz deck shuffles all 60 questions and computes combo scores & ranks', () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const deck = createBlitzDeck(rng);
    assert.equal(deck.length, 60);
    assert.equal(new Set(deck.map((q) => q.id)).size, 60);
    assert.notDeepEqual(
      deck.map((q) => q.id),
      ALL_QUESTIONS.map((q) => q.id),
    );

    const s1 = scoreBlitzResult({ combo: 0, mistakesOnQuestion: 0 });
    assert.equal(s1.nextCombo, 1);
    assert.equal(s1.pointsEarned, 140);

    const s2 = scoreBlitzResult({ combo: 4, mistakesOnQuestion: 0 });
    assert.equal(s2.nextCombo, 5);
    assert.equal(s2.pointsEarned, 200);

    const sMiss = scoreBlitzResult({ combo: 5, mistakesOnQuestion: 2 });
    assert.equal(sMiss.nextCombo, 1);
    assert.equal(sMiss.cleanSolve, false);

    assert.equal(getBlitzRank(1800, 13).badge, '🥇');
    assert.equal(getBlitzRank(1100, 8).badge, '🥈');
    assert.equal(getBlitzRank(600, 5).badge, '🥉');
    assert.equal(getBlitzRank(120, 1).badge, '🔍');
  });

  await t.test('14. verifies all 12 VOICE_MAP MP3 files exist >1KB, CREDITS.txt present, and zero .raw.mp3 leftovers', () => {
    const keys = Object.keys(VOICE_MAP);
    assert.equal(keys.length, 12);
    assert.equal(VOICE_SCRIPTS.length, 12);

    for (const script of VOICE_SCRIPTS) {
      assert.ok(VOICE_MAP[script.key], `missing VOICE_MAP entry for ${script.key}`);
      const mp3Path = path.join(GAME_DIR, VOICE_MAP[script.key]);
      assert.ok(fs.existsSync(mp3Path), `missing MP3 file on disk: ${mp3Path}`);
      const stat = fs.statSync(mp3Path);
      assert.ok(stat.size > 1024, `MP3 ${script.key} too small (${stat.size} bytes)`);
    }

    const voiceDir = path.join(GAME_DIR, 'audio', 'voice');
    const voiceFiles = fs.readdirSync(voiceDir);
    const rawLeftovers = voiceFiles.filter((f) => f.endsWith('.raw.mp3'));
    assert.deepEqual(rawLeftovers, [], 'temporary .raw.mp3 files must be deleted');

    const creditsPath = path.join(GAME_DIR, 'audio', 'CREDITS.txt');
    assert.ok(fs.existsSync(creditsPath));
    const creditsText = fs.readFileSync(creditsPath, 'utf8');
    assert.match(creditsText, /zh-CN-XiaoyiNeural/);
  });

  await t.test('15. enforces portal standards: back-link target=_top, overscroll-behavior:none, and zero external URLs', () => {
    const html = fs.readFileSync(path.join(GAME_DIR, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(GAME_DIR, 'style.css'), 'utf8');
    assert.match(html, /<a[^>]+href="\/"[^>]+target="_top"/);
    assert.match(css, /overscroll-behavior:\s*none/);

    const codeFiles = [
      'index.html',
      'style.css',
      'levels.js',
      'engine.js',
      'audio.js',
      'voice-map.js',
      'game.js',
    ];
    for (const rel of codeFiles) {
      const content = fs.readFileSync(path.join(GAME_DIR, rel), 'utf8');
      assert.doesNotMatch(
        content,
        /https?:\/\//i,
        `${rel} must not reference external http/https URLs`,
      );
    }
  });
});
