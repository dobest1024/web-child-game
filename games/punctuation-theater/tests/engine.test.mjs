import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUNCTUATION_CATALOG,
  getPunctuationInfo,
  renderSentence,
  evaluateSlots,
  previewStageMood,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

test('Punctuation Theater Engine', async (t) => {
  await t.test('exposes complete PUNCTUATION_CATALOG with names, roles, and kid-friendly rhymes', () => {
    const requiredMarks = ['。', '？', '！', '，', '、', '：', '“', '”', '；', '……'];
    for (const mark of requiredMarks) {
      const item = getPunctuationInfo(mark);
      assert.ok(item, `missing catalog entry for ${mark}`);
      assert.equal(item.mark, mark);
      assert.ok(typeof item.name === 'string' && item.name.length > 0);
      assert.ok(typeof item.role === 'string' && item.role.length > 0);
      assert.ok(typeof item.rhyme === 'string' && item.rhyme.length >= 6);
    }
    assert.equal(PUNCTUATION_CATALOG.length, 10);
    assert.equal(getPunctuationInfo('?'), null);
  });

  await t.test('renderSentence joins text segments and placed marks cleanly', () => {
    assert.equal(
      renderSentence(['今天早晨，花园里的向日葵开花了', ''], ['。']),
      '今天早晨，花园里的向日葵开花了。',
    );
    // 连续相邻标点（如提示语在前 ：“ 与 ！”）
    assert.equal(
      renderSentence(['老师笑着说', '', '大家今天的画画得真棒', '', ''], ['：', '“', '！', '”']),
      '老师笑着说：“大家今天的画画得真棒！”',
    );
    // 句首为前引号
    assert.equal(
      renderSentence(['', '明天我们去放风筝好不好', '', '小兔好奇地问', ''], ['“', '？', '”', '。']),
      '“明天我们去放风筝好不好？”小兔好奇地问。',
    );
    // 未填槽位默认跳过，提供占位符时正确显示
    assert.equal(renderSentence(['下雨天', '留客天', ''], ['，', '']), '下雨天，留客天');
    assert.equal(renderSentence(['下雨天', '留客天', ''], ['，', null], '▢'), '下雨天，留客天▢');
    assert.equal(renderSentence(['下雨天', '留客天', ''], [undefined, '！'], { placeholder: '_' }), '下雨天_留客天！');
  });

  await t.test('evaluateSlots reports exact matches, missing slots, and wrong-index diagnostics', () => {
    const lv9 = LEVELS.find((l) => l.id === 9);
    assert.ok(lv9);

    // 正确答案
    const ok = evaluateSlots(lv9, ['：', '“', '！', '”']);
    assert.equal(ok.correct, true);
    assert.deepEqual(ok.wrongIndices, []);
    assert.equal(ok.matchedEnding.id, 'expected');
    assert.equal(ok.matchedEnding.isFunnyAlt, false);
    assert.equal(ok.matchedEnding.sentence, '老师笑着说：“大家今天的画画得真棒！”');

    // 未填完整
    const partial = evaluateSlots(lv9, ['：', '', '！', '']);
    assert.equal(partial.correct, false);
    assert.deepEqual(partial.wrongIndices, [1, 3]);
    assert.equal(partial.mood, 'waiting');
    assert.equal(partial.matchedEnding, null);

    // 非预设彩蛋的常规错误：诊断具体错位索引与语法提示
    const unbalanced = evaluateSlots(lv9, ['：', '“', '！', '。']);
    assert.equal(unbalanced.correct, false);
    assert.deepEqual(unbalanced.wrongIndices, [3]);
    assert.match(unbalanced.reactionText, /引号/);
  });

  await t.test('evaluateSlots triggers alternate funny interpretations (altReactions)', () => {
    // 第一章：同一句话放 。 / ？ / ！ 情绪反转
    const lv1 = LEVELS.find((l) => l.id === 1);
    const lv1Question = evaluateSlots(lv1, ['？']);
    assert.equal(lv1Question.correct, false);
    assert.deepEqual(lv1Question.wrongIndices, [0]);
    assert.equal(lv1Question.mood, 'puzzled');
    assert.equal(lv1Question.matchedEnding.isFunnyAlt, true);
    assert.equal(lv1Question.matchedEnding.id, 'ch1_l1_question');

    const lv1Exclaim = evaluateSlots(lv1, ['！']);
    assert.equal(lv1Exclaim.correct, false);
    assert.equal(lv1Exclaim.mood, 'excited');
    assert.equal(lv1Exclaim.matchedEnding.isFunnyAlt, true);

    // 第四章经典：下雨天留客天留我不留（逐客令 vs 热情留客）
    const lv13 = LEVELS.find((l) => l.id === 13);
    const kickOut = evaluateSlots(lv13, ['，', '，', '，', '。']);
    assert.equal(kickOut.correct, false);
    assert.deepEqual(kickOut.wrongIndices, [2, 3]);
    assert.equal(kickOut.mood, 'comic');
    assert.equal(kickOut.matchedEnding.isFunnyAlt, true);
    assert.equal(kickOut.matchedEnding.sentence, '下雨天，留客天，留我不，留。');

    const welcome = evaluateSlots(lv13, ['，', '，', '？', '！']);
    assert.equal(welcome.correct, true);
    assert.deepEqual(welcome.wrongIndices, []);
    assert.equal(welcome.matchedEnding.sentence, '下雨天，留客天，留我不？留！');

    // 第四章经典：无鸡鸭也可无鱼肉也可青菜一碟足矣（清菜版 vs 丰盛大餐版）
    const lv14 = LEVELS.find((l) => l.id === 14);
    const veggieOnly = evaluateSlots(lv14, ['、', '，', '、', '，', '。']);
    assert.equal(veggieOnly.correct, false);
    assert.deepEqual(veggieOnly.wrongIndices, [0, 1, 2, 3]);
    assert.equal(veggieOnly.mood, 'comic');
    assert.equal(veggieOnly.matchedEnding.propMode, 'veggie');
    assert.equal(veggieOnly.matchedEnding.isFunnyAlt, true);

    const feast = evaluateSlots(lv14, ['，', '；', '，', '；', '。']);
    assert.equal(feast.correct, true);
    assert.equal(feast.matchedEnding.sentence, '无鸡，鸭也可；无鱼，肉也可；青菜一碟足矣。');
  });

  await t.test('previewStageMood switches expressions dynamically on placed punctuation', () => {
    const lv1 = LEVELS[0];
    assert.equal(previewStageMood(lv1, ['']), 'waiting');
    assert.equal(previewStageMood(lv1, ['。']), 'happy');
    assert.equal(previewStageMood(lv1, ['？']), 'puzzled');
    assert.equal(previewStageMood(lv1, ['！']), 'excited');
    const lv8 = LEVELS[7];
    assert.equal(previewStageMood(lv8, ['、', '、', '……']), 'dreamy');
  });

  await t.test('calculateStars and sanitizeProgress handle valid and invalid inputs', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);
    assert.equal(calculateStars(-1, 0), 3);

    const clean = sanitizeProgress(
      { 1: 3, 2: '2', 16: 5, 0: 3, 17: 3, 3: 0, 4: 'bad', 5: -1, foo: 2 },
      16,
    );
    assert.deepEqual(clean, { 1: 3, 2: 2, 16: 3 });
    assert.deepEqual(sanitizeProgress(null, 16), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 16), {});
  });

  await t.test('all 16 levels across 4 chapters have matching slot counts, valid palettes, and pass evaluateSlots', () => {
    assert.equal(CHAPTERS.length, 4);
    assert.equal(LEVELS.length, 16);

    for (let i = 0; i < LEVELS.length; i += 1) {
      const lv = LEVELS[i];
      assert.equal(lv.id, i + 1, `level index ${i} should have id ${i + 1}`);

      const ch = CHAPTERS.find((c) => c.id === lv.chapter);
      assert.ok(ch, `level ${lv.id} references unknown chapter ${lv.chapter}`);
      assert.ok(
        lv.id >= ch.range[0] && lv.id <= ch.range[1],
        `level ${lv.id} out of chapter ${ch.id} range`,
      );

      assert.ok(Array.isArray(lv.segments) && Array.isArray(lv.expected));
      assert.equal(
        lv.segments.length,
        lv.expected.length + 1,
        `level ${lv.id} (${lv.title}) segments length must equal expected.length + 1`,
      );

      assert.ok(Array.isArray(lv.palette) && lv.palette.length >= 2 && lv.palette.length <= 9);
      for (const mk of lv.palette) {
        assert.ok(getPunctuationInfo(mk), `level ${lv.id} palette mark ${mk} missing from catalog`);
      }
      for (const mk of lv.expected) {
        assert.ok(getPunctuationInfo(mk), `level ${lv.id} expected mark ${mk} missing from catalog`);
        assert.ok(
          lv.palette.includes(mk),
          `level ${lv.id} expected mark ${mk} must be included in level palette`,
        );
      }

      assert.ok(typeof lv.scenePrompt === 'string' && lv.scenePrompt.length > 0);
      assert.ok(typeof lv.explain === 'string' && lv.explain.length > 0);
      assert.ok(typeof lv.ruleBadge === 'string' && lv.ruleBadge.length > 0);
      assert.ok(typeof lv.hint === 'string' && lv.hint.length > 0);

      // 校验标准答案通关
      const res = evaluateSlots(lv, lv.expected);
      assert.equal(res.correct, true, `level ${lv.id} expected marks failed evaluateSlots`);
      assert.deepEqual(res.wrongIndices, []);
      assert.ok(res.matchedEnding && res.matchedEnding.sentence.length > 0);

      // 校验每个关卡的搞笑分支（altReactions）均配置正确且可触发
      assert.ok(Array.isArray(lv.altReactions) && lv.altReactions.length >= 2, `level ${lv.id} needs altReactions`);
      for (const alt of lv.altReactions) {
        assert.equal(
          alt.marks.length,
          lv.expected.length,
          `level ${lv.id} alt ${alt.id} marks length mismatch`,
        );
        const altRes = evaluateSlots(lv, alt.marks);
        assert.equal(altRes.correct, false, `level ${lv.id} alt ${alt.id} must not equal expected answer`);
        assert.ok(altRes.wrongIndices.length > 0);
        assert.ok(altRes.matchedEnding && altRes.matchedEnding.isFunnyAlt === true);
        assert.equal(altRes.matchedEnding.id, alt.id);
      }
    }
  });

  await t.test('voice-map exports VOICE_MAP stub and 10-12 Mandarin VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(VOICE_MAP !== null && !Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.ok(VOICE_SCRIPTS.length >= 10 && VOICE_SCRIPTS.length <= 12);

    const seen = new Set();
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(!seen.has(item.key), `duplicate voice script key: ${item.key}`);
      seen.add(item.key);
      assert.ok(typeof item.text === 'string' && item.text.length >= 6);
    }
  });
});
