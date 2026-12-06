// 错别字与「的地得」大侦探 (typo-detective) — 纯逻辑核心引擎（无 DOM 依赖，支持 Node 单元测试）

import {
  ALL_QUESTIONS,
  CASES,
  DEDIDE_RULES,
  QUESTION_BY_ID,
  SICK_SYMPTOMS,
} from './levels.js';

const NON_CLICKABLE_RE = /[\s，。！？、；：“”‘’《》（）【】—…·,.!?;:'"()\-]/;

export function isClickableChar(ch) {
  if (typeof ch !== 'string' || ch.length === 0) return false;
  return !NON_CLICKABLE_RE.test(ch[0]);
}

export function tokenizeSentence(sentence) {
  if (typeof sentence !== 'string') return [];
  return Array.from(sentence).map((char, index) => ({
    index,
    char,
    clickable: isClickableChar(char),
  }));
}

/**
 * 第1章：「的、地、得」口诀放大镜透视信息
 */
export function inspectDedideHint(question) {
  if (!question || question.type !== 'dedide') return null;
  const rule = DEDIDE_RULES[question.ruleType];
  if (!rule) return null;
  return {
    ruleId: rule.id,
    mark: rule.mark,
    name: rule.name,
    formula: rule.formula,
    wordAfter: question.afterWord,
    wordClass: question.wordClass,
    beforeAnchor: question.beforeAnchor || '',
    voiceKey: rule.voiceKey,
    detail:
      rule.id === 'de3'
        ? `看空位前面「${question.beforeAnchor}」和后面「${question.afterWord}」（${question.wordClass}）：${rule.formula}！`
        : `放大镜锁定空位后面的「${question.afterWord}」（${question.wordClass}）：${rule.formula}！`,
  };
}

/**
 * 第1章：判定「的、地、得」选择结果并生成对比纠错提示
 */
export function evaluateDedideChoice(question, chosenMark) {
  if (!question || question.type !== 'dedide') {
    throw new Error('Invalid dedide question');
  }
  const previewSentence = `${question.before}${chosenMark || '？'}${question.afterWord}${question.afterRest}`;
  const correct = chosenMark === question.answer;

  if (correct) {
    const rule = DEDIDE_RULES[question.ruleType];
    return {
      correct: true,
      chosenMark,
      expectedMark: question.answer,
      previewSentence,
      correctSentence: question.correctSentence,
      feedback: `🎉 破案成功！${question.mnemonic}`,
      mnemonic: question.mnemonic,
      voiceKey: rule ? rule.voiceKey : null,
    };
  }

  let contrast = `再看一眼空位前后的词语吧！`;
  if (chosenMark === '的') {
    contrast =
      question.answer === '地'
        ? `「白勺的」要站在名词前，可后面「${question.afterWord}」是动作，应该用修饰动作的勋章哦！`
        : `「白勺的」用来修饰事物名称，这里是在「${question.beforeAnchor}」后面补充程度哦！`;
  } else if (chosenMark === '地') {
    contrast =
      question.answer === '的'
        ? `「土也地」专门站在动词前，可后面「${question.afterWord}」是名称（名词）呀！`
        : `「土也地」要站在动作前面，这里空位在「${question.beforeAnchor}」后面表程度哦！`;
  } else if (chosenMark === '得') {
    contrast =
      question.answer === '的'
        ? `「双人得」用来在动作后补程度，这里后面「${question.afterWord}」是名词哦！`
        : `「双人得」要放在动作后面，这里后面「${question.afterWord}」正是动作本身呀！`;
  }

  return {
    correct: false,
    chosenMark,
    expectedMark: question.answer,
    previewSentence,
    correctSentence: question.correctSentence,
    feedback: `🤔 勋章戴错啦：${contrast}`,
    mnemonic: question.mnemonic,
    voiceKey: 'mistake_saved',
  };
}

/**
 * 第2章 Step 1：用放大镜点击句子中的某个字，判断是否揪出错字小妖
 */
export function evaluateTypoCatch(question, charIndex) {
  if (!question || question.type !== 'typo') {
    throw new Error('Invalid typo question');
  }
  const chars = Array.from(question.wrongSentence);
  if (
    !Number.isInteger(charIndex) ||
    charIndex < 0 ||
    charIndex >= chars.length
  ) {
    return {
      caught: false,
      validTap: false,
      charIndex,
      tappedChar: '',
      feedback: '请点击句子里的汉字方块来搜查错字小妖！',
    };
  }

  const tappedChar = chars[charIndex];
  if (!isClickableChar(tappedChar)) {
    return {
      caught: false,
      validTap: false,
      charIndex,
      tappedChar,
      feedback: '标点符号不是错字小妖哦，点汉字试试看！',
    };
  }

  if (charIndex === question.typoIndex) {
    return {
      caught: true,
      validTap: true,
      charIndex,
      wrongChar: question.wrongChar,
      radicalHint: question.radicalHint,
      feedback: `👾 抓到伪装的错字小妖「${question.wrongChar}」啦！${question.radicalHint}`,
      voiceKey: 'catch_typo',
    };
  }

  return {
    caught: false,
    validTap: true,
    charIndex,
    tappedChar,
    feedback: `🔍 「${tappedChar}」在这里用得很规范，错字小妖藏在别的字里，再找找！`,
  };
}

/**
 * 第2章 Step 2：从 4 个形近/同音字中选出正确的替换字
 */
export function evaluateTypoFix(question, choice) {
  if (!question || question.type !== 'typo') {
    throw new Error('Invalid typo question');
  }
  const chosenChar =
    typeof choice === 'number' ? question.options[choice] : String(choice || '');

  if (chosenChar === question.correctChar) {
    return {
      correct: true,
      chosenChar,
      expectedChar: question.correctChar,
      correctSentence: question.correctSentence,
      mnemonic: question.mnemonic,
      feedback: `✨ 替换成功！「${question.wrongChar}」→「${question.correctChar}」：${question.mnemonic}`,
    };
  }

  if (chosenChar === question.wrongChar) {
    return {
      correct: false,
      chosenChar,
      expectedChar: question.correctChar,
      isSameWrongChar: true,
      correctSentence: question.correctSentence,
      mnemonic: question.mnemonic,
      feedback: `🙈 「${chosenChar}」正是刚才被抓包的错字小妖呀！${question.radicalHint}`,
      voiceKey: 'mistake_saved',
    };
  }

  return {
    correct: false,
    chosenChar,
    expectedChar: question.correctChar,
    isSameWrongChar: false,
    correctSentence: question.correctSentence,
    mnemonic: question.mnemonic,
    feedback: `🤔 换上「${chosenChar}」还是不太对哦！小提示：${question.radicalHint}`,
    voiceKey: 'mistake_saved',
  };
}

/**
 * 第3章：切分病句中的高亮病灶片段，供放大镜/听诊器高亮展示
 */
export function splitSickSentence(question) {
  if (!question || question.type !== 'sick') return null;
  const full = question.wrongSentence;
  const span = question.sickSpan || '';
  const idx = span ? full.indexOf(span) : -1;
  if (idx < 0) {
    return { head: '', sick: full, tail: '' };
  }
  return {
    head: full.slice(0, idx),
    sick: span,
    tail: full.slice(idx + span.length),
  };
}

/**
 * 第3章 Step 1：诊断病句症状类型
 */
export function evaluateSickDiagnosis(question, symptomId) {
  if (!question || question.type !== 'sick') {
    throw new Error('Invalid sick question');
  }
  const expectedObj = SICK_SYMPTOMS.find((s) => s.id === question.symptom);
  const chosenObj = SICK_SYMPTOMS.find((s) => s.id === symptomId);

  if (symptomId === question.symptom) {
    return {
      correct: true,
      chosenSymptom: symptomId,
      expectedSymptom: question.symptom,
      feedback: `🩺 诊断精准！病因正是「${expectedObj ? expectedObj.label : symptomId}」，快点选处方胶囊治好它吧！`,
    };
  }

  return {
    correct: false,
    chosenSymptom: symptomId,
    expectedSymptom: question.symptom,
    feedback: `🩺 这句不是「${chosenObj ? chosenObj.short : '这个病因'}」哦！重点读读「${question.sickSpan}」这部分，再诊断一次！`,
    voiceKey: 'mistake_saved',
  };
}

/**
 * 第3章 Step 2：选择修改处方胶囊
 */
export function evaluateSickPrescription(question, optionIndex) {
  if (!question || question.type !== 'sick') {
    throw new Error('Invalid sick question');
  }
  const chosenOption = question.options[optionIndex] || '';
  if (optionIndex === question.answerIndex) {
    return {
      correct: true,
      optionIndex,
      chosenOption,
      correctSentence: question.correctSentence,
      mnemonic: question.mnemonic,
      feedback: `💊 妙手回春！病句已康复：${question.mnemonic}`,
    };
  }

  return {
    correct: false,
    optionIndex,
    chosenOption,
    correctSentence: question.correctSentence,
    mnemonic: question.mnemonic,
    feedback: `💊 这粒处方没对准病根「${question.sickSpan}」哦，再仔细挑一粒处方胶囊！`,
    voiceKey: 'mistake_saved',
  };
}

/**
 * 案件星级评定（4 题一案）
 * 0 失误（且提示不超过 1 次）= 3 星；失误 1 次或多次提示 = 2 星；其余通关 = 1 星
 */
export function calculateCaseStars(mistakeCount = 0, hintsUsed = 0) {
  const m = Math.max(0, Number(mistakeCount) || 0);
  const h = Math.max(0, Number(hintsUsed) || 0);
  if (m === 0 && h <= 1) return 3;
  if (m <= 1 && h <= 3) return 2;
  return 1;
}

export function sanitizeCaseStars(raw, totalCases = CASES.length) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Number(v);
    if (
      Number.isInteger(id) &&
      id >= 1 &&
      id <= totalCases &&
      Number.isFinite(stars) &&
      stars >= 1
    ) {
      out[id] = Math.min(3, Math.floor(stars));
    }
  }
  return out;
}

/**
 * 📒 探长错题证物箱（Mistake Vault）纯状态管理
 */
export function sanitizeMistakeVault(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [qid, entry] of Object.entries(raw)) {
    if (!QUESTION_BY_ID[qid]) continue;
    if (!entry || typeof entry !== 'object') continue;
    const wrongCount = Math.max(1, Math.floor(Number(entry.wrongCount) || 1));
    const lastMissedAt = Math.max(0, Math.floor(Number(entry.lastMissedAt) || 0));
    clean[qid] = {
      id: qid,
      wrongCount,
      lastMissedAt,
    };
  }
  return clean;
}

export function recordMistakeInVault(vault, questionId, timestamp = Date.now()) {
  const base = sanitizeMistakeVault(vault);
  if (!QUESTION_BY_ID[questionId]) return base;
  const prev = base[questionId];
  return {
    ...base,
    [questionId]: {
      id: questionId,
      wrongCount: prev ? prev.wrongCount + 1 : 1,
      lastMissedAt: Math.max(0, Math.floor(Number(timestamp) || 0)),
    },
  };
}

export function resolveMistakeInVault(vault, questionId) {
  const base = sanitizeMistakeVault(vault);
  if (!base[questionId]) return base;
  const next = { ...base };
  delete next[questionId];
  return next;
}

export function getMistakeQuestions(vault) {
  const base = sanitizeMistakeVault(vault);
  return Object.values(base)
    .sort((a, b) => {
      if (b.wrongCount !== a.wrongCount) return b.wrongCount - a.wrongCount;
      return b.lastMissedAt - a.lastMissedAt;
    })
    .map((item) => ({
      ...item,
      question: QUESTION_BY_ID[item.id],
    }))
    .filter((item) => Boolean(item.question));
}

/**
 * ⚡ 60秒闪电纠错挑战赛：洗牌发题、连击计分与称号评定
 */
export function createBlitzDeck(rng = Math.random) {
  const list = [...ALL_QUESTIONS];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function scoreBlitzResult({ combo = 0, mistakesOnQuestion = 0 } = {}) {
  const cleanSolve = mistakesOnQuestion === 0;
  const nextCombo = cleanSolve ? combo + 1 : 1;
  const base = 100;
  const comboBonus = Math.min(nextCombo, 8) * 15;
  const perfectBonus = cleanSolve ? 25 : 0;
  return {
    pointsEarned: base + comboBonus + perfectBonus,
    nextCombo,
    cleanSolve,
  };
}

export function getBlitzRank(score = 0, solvedCount = 0) {
  if (solvedCount >= 12 || score >= 1650) {
    return {
      badge: '🥇',
      title: '糊涂镇神探王',
      comment: '火眼金睛百发百中，错字小妖见了你都绕道走！',
    };
  }
  if (solvedCount >= 8 || score >= 1050) {
    return {
      badge: '🥈',
      title: '金牌文字探长',
      comment: '反应神速、口诀娴熟，侦探局主力就是你！',
    };
  }
  if (solvedCount >= 4 || score >= 500) {
    return {
      badge: '🥉',
      title: '精英见习探员',
      comment: '越战越勇！再去错题证物箱练两招就能冲击金牌啦！',
    };
  }
  return {
    badge: '🔍',
    title: '萌新侦探学徒',
    comment: '热身完毕！记住放大镜口诀，下一局一定大爆发！',
  };
}
