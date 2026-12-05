// 色彩闪电脑 (stroop-dash) - 纯 Stroop 抗干扰反应引擎（零 DOM 依赖）

export const COLORS = Object.freeze([
  Object.freeze({ id: 'red', label: '红', hex: '#ef4444', shortcut: '1', altKey: 'a' }),
  Object.freeze({ id: 'blue', label: '蓝', hex: '#2563eb', shortcut: '2', altKey: 's' }),
  Object.freeze({ id: 'green', label: '绿', hex: '#16a34a', shortcut: '3', altKey: 'd' }),
  Object.freeze({ id: 'yellow', label: '黄', hex: '#eab308', shortcut: '4', altKey: 'f' }),
  Object.freeze({ id: 'purple', label: '紫', hex: '#9333ea', shortcut: '5', altKey: 'g' }),
]);

export const COLOR_BY_ID = Object.freeze(
  Object.fromEntries(COLORS.map((color) => [color.id, color])),
);

export const MATCH_CHOICES = Object.freeze([
  Object.freeze({ id: 'yes', label: '一致', subLabel: '字色相同', shortcut: '1', altKey: 'y' }),
  Object.freeze({ id: 'no', label: '不一致', subLabel: '字色不同', shortcut: '2', altKey: 'n' }),
]);

export const VALID_RULES = Object.freeze(['ink', 'word', 'match']);

export function createSeededRng(seed = 123456789) {
  let state = (Number(seed) >>> 0) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getPaletteForLevel(level) {
  if (Array.isArray(level?.colorIds) && level.colorIds.length > 0) {
    const resolved = level.colorIds
      .map((id) => COLOR_BY_ID[id])
      .filter(Boolean);
    if (resolved.length > 0) return resolved;
  }
  const count = Math.max(2, Math.min(COLORS.length, Number(level?.colorCount) || 4));
  return COLORS.slice(0, count);
}

function clampUnit(value, fallback = 0.5) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function pickIndex(length, rng) {
  if (length <= 1) return 0;
  const raw = Number(rng());
  const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.9999999999, raw)) : 0;
  return Math.floor(clamped * length);
}

function resolveRule(level, rng, prevTrial = null) {
  const allowedRules = Array.isArray(level?.rules) && level.rules.length > 0
    ? level.rules.filter((r) => VALID_RULES.includes(r))
    : [VALID_RULES.includes(level?.rule) ? level.rule : (VALID_RULES.includes(level?.ruleMode) ? level.ruleMode : 'ink')];

  if (allowedRules.length === 1) {
    return allowedRules[0];
  }

  if (prevTrial && allowedRules.includes(prevTrial.rule) && level?.switchRate != null) {
    const shouldSwitch = rng() < clampUnit(level.switchRate, 0.6);
    if (!shouldSwitch) return prevTrial.rule;
    const others = allowedRules.filter((r) => r !== prevTrial.rule);
    return others[pickIndex(others.length, rng)];
  }

  return allowedRules[pickIndex(allowedRules.length, rng)];
}

/**
 * 确定性 Stroop 刺激生成器
 * @param {object} level - 关卡配置
 * @param {() => number} [rng=Math.random] - [0, 1) 随机数函数
 * @param {object|null} [prevTrial=null] - 上一题（用于双规则切换概率）
 * @returns {{ wordColorId: string, inkColorId: string, rule: 'ink'|'word'|'match', isCongruent: boolean, isIncongruent: boolean }}
 */
export function generateTrial(level, rng = Math.random, prevTrial = null) {
  const palette = getPaletteForLevel(level);
  const rule = resolveRule(level, rng, prevTrial);
  const incongruentRate = clampUnit(level?.incongruentRate, 0.7);

  const wordColor = palette[pickIndex(palette.length, rng)];
  const wantIncongruent = palette.length >= 2 && (incongruentRate >= 1 || (incongruentRate > 0 && rng() < incongruentRate));

  let inkColor = wordColor;
  if (wantIncongruent) {
    const others = palette.filter((c) => c.id !== wordColor.id);
    inkColor = others[pickIndex(others.length, rng)];
  }

  const isCongruent = wordColor.id === inkColor.id;
  return {
    wordColorId: wordColor.id,
    inkColorId: inkColor.id,
    rule,
    isCongruent,
    isIncongruent: !isCongruent,
  };
}

/**
 * 根据题目规则计算唯一正确答案
 * - 'ink': 返回 inkColorId（看墨水颜色，忽略字义）
 * - 'word': 返回 wordColorId（看文字意思，忽略颜色）
 * - 'match': 字色一致返回 'yes'，不一致返回 'no'
 */
export function getExpectedChoice(trial) {
  if (!trial || typeof trial !== 'object') {
    throw new Error('Invalid trial object');
  }
  switch (trial.rule) {
    case 'ink':
      return trial.inkColorId;
    case 'word':
      return trial.wordColorId;
    case 'match':
      return trial.wordColorId === trial.inkColorId ? 'yes' : 'no';
    default:
      throw new Error(`Unknown trial rule: ${trial.rule}`);
  }
}

/**
 * 评估单次作答（支持超时、速度档位、抗干扰加分）
 */
export function evaluateResponse(trial, choiceId, reactionMs, timeLimitMs = 3000) {
  const expectedChoice = getExpectedChoice(trial);
  const limit = Math.max(100, Number(timeLimitMs) || 3000);
  const rawMs = Number(reactionMs);
  const safeMs = Number.isFinite(rawMs) ? Math.max(0, Math.round(rawMs)) : limit;
  const timedOut = choiceId === null || choiceId === undefined || choiceId === '__timeout__' || safeMs > limit;
  const isIncongruent = trial.wordColorId !== trial.inkColorId;
  const correct = !timedOut && choiceId === expectedChoice;

  if (!correct) {
    return {
      correct: false,
      timedOut,
      expectedChoice,
      choiceId: timedOut ? null : choiceId,
      reactionMs: timedOut ? limit : safeMs,
      isIncongruent,
      basePoints: 0,
      speedBonus: 0,
      points: 0,
      speedTier: timedOut ? 'timeout' : 'wrong',
    };
  }

  const speedRatio = Math.max(0, Math.min(1, 1 - safeMs / limit));
  const basePoints = isIncongruent ? 120 : 100;
  const speedBonus = Math.round(speedRatio * 80);

  let speedTier = 'steady';
  if (safeMs <= Math.min(680, Math.round(limit * 0.34))) {
    speedTier = 'lightning';
  } else if (safeMs <= Math.min(1150, Math.round(limit * 0.6))) {
    speedTier = 'fast';
  }

  return {
    correct: true,
    timedOut: false,
    expectedChoice,
    choiceId,
    reactionMs: safeMs,
    isIncongruent,
    basePoints,
    speedBonus,
    points: basePoints + speedBonus,
    speedTier,
  };
}

/**
 * 生成整回合题目序列（在双规则切换关确保至少包含两种规则，并尽量避免完全相同的连续卡片）
 */
export function generateTrialSequence(level, rng = Math.random) {
  const totalTrials = Math.max(1, Math.floor(Number(level?.trialCount) || 10));
  const trials = [];

  for (let i = 0; i < totalTrials; i += 1) {
    const prev = i > 0 ? trials[i - 1] : null;
    let trial = generateTrial(level, rng, prev);

    // 若与上一张完全一模一样，尝试重抽最多 2 次以保持新鲜感（保持同等规则与干扰分布）
    for (let retry = 0; retry < 2 && prev && trial.wordColorId === prev.wordColorId && trial.inkColorId === prev.inkColorId && trial.rule === prev.rule; retry += 1) {
      trial = generateTrial(level, rng, prev);
    }
    trials.push(trial);
  }

  // 若为多规则切换关且整轮碰巧全为单一规则，强制切换中间一题的规则以保证真实训练效果
  if (Array.isArray(level?.rules) && level.rules.length > 1 && trials.length >= 2) {
    const distinctRules = new Set(trials.map((t) => t.rule));
    if (distinctRules.size < 2) {
      const altRule = level.rules.find((r) => r !== trials[0].rule);
      if (altRule) {
        const idx = Math.floor(trials.length / 2);
        trials[idx] = { ...trials[idx], rule: altRule };
      }
    }
  }

  return trials;
}

/**
 * 创建一轮新的闯关状态
 */
export function createRoundState(level, rng = Math.random) {
  const totalTrials = Math.max(1, Math.floor(Number(level?.trialCount) || 10));
  const maxLives = Math.max(1, Math.floor(Number(level?.lives) || 3));
  const trials = generateTrialSequence(level, rng);

  return {
    levelId: level?.id ?? 1,
    level,
    totalTrials,
    trialIndex: 0,
    trials,
    currentTrial: trials[0] || null,
    score: 0,
    streak: 0,
    maxStreak: 0,
    lives: maxLives,
    maxLives,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    reactionTimes: [],
    incongruentTotal: 0,
    incongruentCorrect: 0,
    switchTotal: 0,
    switchCorrect: 0,
    history: [],
    finished: false,
    failed: false,
    lastResult: null,
  };
}

/**
 * 纯函数状态推进：提交一次作答（或超时）并返回新状态
 */
export function applyAnswer(state, choiceId, reactionMs) {
  if (!state || state.finished || !state.currentTrial) {
    return state;
  }

  const trial = state.currentTrial;
  const prevTrial = state.trialIndex > 0 ? state.trials[state.trialIndex - 1] : null;
  const isRuleSwitch = Boolean(prevTrial && prevTrial.rule !== trial.rule);
  const evalRes = evaluateResponse(trial, choiceId, reactionMs, state.level?.timeLimitMs ?? 3000);

  const nextStreak = evalRes.correct ? state.streak + 1 : 0;
  const nextMaxStreak = Math.max(state.maxStreak, nextStreak);
  const comboBonus = evalRes.correct && nextStreak >= 2 ? Math.min(nextStreak - 1, 8) * 15 : 0;
  const totalPoints = evalRes.correct ? evalRes.points + comboBonus : 0;

  const nextLives = evalRes.correct ? state.lives : Math.max(0, state.lives - 1);
  const nextCorrectCount = state.correctCount + (evalRes.correct ? 1 : 0);
  const nextWrongCount = state.wrongCount + (evalRes.correct ? 0 : 1);
  const nextTimeoutCount = state.timeoutCount + (evalRes.timedOut ? 1 : 0);
  const nextReactionTimes = evalRes.correct
    ? [...state.reactionTimes, evalRes.reactionMs]
    : state.reactionTimes.slice();

  const nextIncongruentTotal = state.incongruentTotal + (evalRes.isIncongruent ? 1 : 0);
  const nextIncongruentCorrect = state.incongruentCorrect + (evalRes.isIncongruent && evalRes.correct ? 1 : 0);
  const nextSwitchTotal = state.switchTotal + (isRuleSwitch ? 1 : 0);
  const nextSwitchCorrect = state.switchCorrect + (isRuleSwitch && evalRes.correct ? 1 : 0);

  const record = {
    trialIndex: state.trialIndex,
    trial,
    isRuleSwitch,
    ...evalRes,
    streakAfter: nextStreak,
    comboBonus,
    totalPoints,
  };

  const nextTrialIndex = state.trialIndex + 1;
  const failed = nextLives <= 0;
  const finished = failed || nextTrialIndex >= state.totalTrials;

  return {
    ...state,
    trialIndex: nextTrialIndex,
    currentTrial: finished ? null : state.trials[nextTrialIndex],
    score: state.score + totalPoints,
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    lives: nextLives,
    correctCount: nextCorrectCount,
    wrongCount: nextWrongCount,
    timeoutCount: nextTimeoutCount,
    reactionTimes: nextReactionTimes,
    incongruentTotal: nextIncongruentTotal,
    incongruentCorrect: nextIncongruentCorrect,
    switchTotal: nextSwitchTotal,
    switchCorrect: nextSwitchCorrect,
    history: [...state.history, record],
    finished,
    failed,
    lastResult: record,
  };
}

/**
 * 计算星级（0 = 未过关，1–3 星 = 过关表现）
 */
export function calculateStars(summary) {
  if (!summary || !summary.passed) return 0;
  const accuracy = Number(summary.accuracy) || 0;
  const avgMs = summary.avgReactionMs;
  const goldMs = Number(summary.goldMs) || 1250;
  const silverMs = Number(summary.silverMs) || 1850;

  if (accuracy >= 0.9 && avgMs !== null && Number.isFinite(avgMs) && avgMs <= goldMs) {
    return 3;
  }
  if (accuracy >= 0.75 && (avgMs === null || !Number.isFinite(avgMs) || avgMs <= silverMs)) {
    return 2;
  }
  return 1;
}

/**
 * 汇总整轮认知速度报告
 */
export function computeSummary(state) {
  const totalTrials = Math.max(1, Number(state?.totalTrials) || 1);
  const correctCount = Number(state?.correctCount) || 0;
  const accuracy = correctCount / totalTrials;
  const reactionTimes = Array.isArray(state?.reactionTimes) ? state.reactionTimes : [];

  const avgReactionMs = reactionTimes.length > 0
    ? Math.round(reactionTimes.reduce((sum, ms) => sum + ms, 0) / reactionTimes.length)
    : null;
  const bestReactionMs = reactionTimes.length > 0
    ? Math.min(...reactionTimes)
    : null;

  const incongruentTotal = Number(state?.incongruentTotal) || 0;
  const incongruentCorrect = Number(state?.incongruentCorrect) || 0;
  const incongruentAccuracy = incongruentTotal > 0 ? incongruentCorrect / incongruentTotal : null;

  const switchTotal = Number(state?.switchTotal) || 0;
  const switchCorrect = Number(state?.switchCorrect) || 0;
  const switchAccuracy = switchTotal > 0 ? switchCorrect / switchTotal : null;

  const passAccuracy = Number(state?.level?.passAccuracy ?? 0.6);
  const goldMs = Number(state?.level?.goldMs ?? 1250);
  const silverMs = Number(state?.level?.silverMs ?? 1850);

  const passed = Boolean(
    !state?.failed
    && (Number(state?.lives) || 0) > 0
    && (Number(state?.trialIndex) || 0) >= totalTrials
    && accuracy >= passAccuracy,
  );

  const stars = calculateStars({ passed, accuracy, avgReactionMs, goldMs, silverMs });

  let grade = '继续加油热身';
  if (stars === 3) {
    grade = '⚡ 闪电抗干扰大师';
  } else if (stars === 2) {
    grade = '🌟 敏锐色彩先锋';
  } else if (stars === 1) {
    grade = '👍 稳健闯关小能手';
  }

  return {
    passed,
    accuracy,
    accuracyPct: Math.round(accuracy * 100),
    avgReactionMs,
    bestReactionMs,
    stars,
    grade,
    score: Number(state?.score) || 0,
    maxStreak: Number(state?.maxStreak) || 0,
    correctCount,
    wrongCount: Number(state?.wrongCount) || 0,
    timeoutCount: Number(state?.timeoutCount) || 0,
    totalTrials,
    livesRemaining: Number(state?.lives) || 0,
    incongruentTotal,
    incongruentCorrect,
    incongruentAccuracy,
    incongruentAccuracyPct: incongruentAccuracy === null ? null : Math.round(incongruentAccuracy * 100),
    switchTotal,
    switchCorrect,
    switchAccuracy,
    goldMs,
    silverMs,
  };
}

/**
 * 清洗本地存储的关卡星级进度
 */
export function sanitizeProgress(raw, totalLevels = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const maxId = Math.max(1, Math.floor(Number(totalLevels) || 12));
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id < 1 || id > maxId) continue;
    const stars = Math.floor(Number(v));
    if (!Number.isFinite(stars) || stars < 1) continue;
    clean[id] = Math.min(3, stars);
  }
  return clean;
}
