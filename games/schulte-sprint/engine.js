// 舒尔特闪电格 (schulte-sprint) - 纯视觉搜索盘面与计时评估核心引擎（零 DOM）

export const MODES = {
  ASC: 'asc',
  DESC: 'desc',
  DUAL_COLOR: 'dualColor',
  ALPHA: 'alpha',
};

export const RAINBOW_TINTS = [
  { bg: '#fee2e2', border: '#fca5a5' },
  { bg: '#ffedd5', border: '#fdba74' },
  { bg: '#fef9c3', border: '#fde047' },
  { bg: '#dcfce7', border: '#86efac' },
  { bg: '#dbeafe', border: '#93c5fd' },
  { bg: '#f3e8ff', border: '#d8b4fe' },
];

export const SPEED_TIERS = {
  EAGLE: {
    tierId: 'eagle',
    tier: '闪电鹰眼',
    badge: '⚡',
    voiceKey: 'win_eagle',
    comment: '眼疾手快、一眼扫全盘，真正的视觉闪电侠！',
  },
  RADAR: {
    tierId: 'radar',
    tier: '超速雷达',
    badge: '🎯',
    voiceKey: 'win_radar',
    comment: '扫描速度非常快！盯紧中心点还能再提速！',
  },
  FOCUS: {
    tierId: 'focus',
    tier: '专注小能手',
    badge: '🌟',
    voiceKey: 'win_focus',
    comment: '节奏稳定很专注，再来一局冲刺金牌时间！',
  },
  EXPLORER: {
    tierId: 'explorer',
    tier: '稳健探险家',
    badge: '🧭',
    voiceKey: 'win_explorer',
    comment: '顺利找完所有目标！每天练 3 局，视野会越来越宽！',
  },
};

/**
 * 根据关卡配置生成有序目标序列。
 * 支持四种模式：'asc'（1..N）、'desc'（N..1）、'dualColor'（红1→蓝1→红2→蓝2…）、'alpha'（A..I/P/Y）。
 */
export function buildSequence(level) {
  if (!level || typeof level !== 'object') {
    throw new Error('Invalid level configuration');
  }
  const size = Number(level.size);
  if (!Number.isInteger(size) || size < 2 || size > 5) {
    throw new Error(`Unsupported grid size: ${level.size}`);
  }
  const total = size * size;
  const mode = level.mode || MODES.ASC;
  const sequence = [];

  if (mode === MODES.ASC) {
    for (let i = 0; i < total; i++) {
      const value = i + 1;
      const text = String(value);
      sequence.push({
        key: text,
        label: text,
        fullLabel: text,
        color: 'neutral',
        order: i,
      });
    }
    return sequence;
  }

  if (mode === MODES.DESC) {
    for (let i = 0; i < total; i++) {
      const value = total - i;
      const text = String(value);
      sequence.push({
        key: text,
        label: text,
        fullLabel: text,
        color: 'neutral',
        order: i,
      });
    }
    return sequence;
  }

  if (mode === MODES.ALPHA) {
    if (total > 26) {
      throw new Error(`Alpha mode supports at most 26 cells, got ${total}`);
    }
    for (let i = 0; i < total; i++) {
      const ch = String.fromCharCode(65 + i);
      sequence.push({
        key: ch,
        label: ch,
        fullLabel: ch,
        color: 'neutral',
        order: i,
      });
    }
    return sequence;
  }

  if (mode === MODES.DUAL_COLOR) {
    for (let i = 0; i < total; i++) {
      const isRed = i % 2 === 0;
      const color = isRed ? 'red' : 'blue';
      const prefix = isRed ? '红' : '蓝';
      const num = Math.floor(i / 2) + 1;
      sequence.push({
        key: `${color}-${num}`,
        label: String(num),
        fullLabel: `${prefix}${num}`,
        color,
        order: i,
      });
    }
    return sequence;
  }

  throw new Error(`Unknown Schulte mode: ${mode}`);
}

/**
 * 确定性 Fisher-Yates 洗牌生成舒尔特盘面，保证序列中每个元素恰好出现一次。
 */
export function createBoard(level, rng = Math.random) {
  const sequence = buildSequence(level);
  const size = level.size;
  const shuffled = sequence.slice();

  for (let i = shuffled.length - 1; i > 0; i--) {
    const r = rng();
    const clamped = Number.isFinite(r) ? Math.max(0, Math.min(0.9999999999, r)) : 0;
    const j = Math.floor(clamped * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const isRainbow = level.distraction === 'rainbow';
  const cells = shuffled.map((token, index) => {
    let tintIndex = -1;
    if (isRainbow) {
      const r = rng();
      const clamped = Number.isFinite(r) ? Math.max(0, Math.min(0.9999999999, r)) : 0;
      tintIndex = Math.floor(clamped * RAINBOW_TINTS.length);
    }
    return {
      index,
      row: Math.floor(index / size),
      col: index % size,
      key: token.key,
      label: token.label,
      fullLabel: token.fullLabel,
      color: token.color,
      order: token.order,
      tintIndex,
    };
  });

  return {
    size,
    total: sequence.length,
    cells,
    sequence,
  };
}

/**
 * 创建一局新的舒尔特训练会话状态。
 */
export function createSession(level, rng = Math.random) {
  const board = createBoard(level, rng);
  return {
    level,
    size: board.size,
    total: board.total,
    cells: board.cells,
    sequence: board.sequence,
    nextIndex: 0,
    status: 'ready', // 'ready' | 'running' | 'completed'
    startedAt: null,
    explicitStart: false,
    lastCorrectAt: null,
    finishedAt: null,
    elapsedMs: 0,
    splits: [],
    mistakes: 0,
    wrongTaps: [],
    completedKeys: [],
    completedCellIndices: [],
  };
}

/**
 * 显式开始计时（点击“开始计时”按钮时调用；未调用时首次点击格子也会自动开始）。
 */
export function startSession(session, nowMs) {
  if (!session || session.status !== 'ready') return session;
  session.status = 'running';
  session.startedAt = nowMs;
  session.lastCorrectAt = nowMs;
  session.explicitStart = true;
  session.elapsedMs = 0;
  return session;
}

/**
 * 获取当前应当点击的下一个目标元素。
 */
export function getNextTarget(session) {
  if (!session || session.nextIndex >= session.sequence.length) return null;
  return session.sequence[session.nextIndex];
}

/**
 * 根据总耗时、关卡金银阈值与失误数评定速度等级与星级（1–3 星）。
 */
export function evaluateSpeedTier(elapsedMs, level, mistakes = 0) {
  const safeMs = Math.max(0, Number(elapsedMs) || 0);
  const goldMs = Math.max(1000, Number(level?.goldMs) || 10000);
  const silverMs = Math.max(goldMs + 1000, Number(level?.silverMs) || goldMs * 1.6);
  const bronzeMs = Math.round(silverMs * 1.45);
  const safeMistakes = Math.max(0, Math.floor(Number(mistakes) || 0));

  let tierMeta;
  if (safeMs <= goldMs) {
    tierMeta = SPEED_TIERS.EAGLE;
  } else if (safeMs <= silverMs) {
    tierMeta = SPEED_TIERS.RADAR;
  } else if (safeMs <= bronzeMs) {
    tierMeta = SPEED_TIERS.FOCUS;
  } else {
    tierMeta = SPEED_TIERS.EXPLORER;
  }

  let stars = 1;
  if (safeMs <= goldMs) {
    stars = 3;
  } else if (safeMs <= silverMs) {
    stars = 2;
  }

  // 失误会影响星级上限：0 失误可拿满 3 星，1–2 次失误最高 2 星，3 次及以上失误 1 星
  if (safeMistakes >= 3) {
    stars = 1;
  } else if (safeMistakes >= 1 && stars === 3) {
    stars = 2;
  }

  return {
    tier: tierMeta.tier,
    tierId: tierMeta.tierId,
    badge: tierMeta.badge,
    voiceKey: tierMeta.voiceKey,
    comment: tierMeta.comment,
    stars,
  };
}

/**
 * 汇总整局速度分析报告。
 */
export function buildReport(session) {
  const elapsedMs = Math.max(0, Math.round(session.elapsedMs));
  const total = Math.max(1, session.total);
  const mistakes = Math.max(0, session.mistakes);
  const avgPerItemMs = Math.round(elapsedMs / total);

  // 如果是通过点击第一个目标自动启动计时，splits[0] 为 0，计算“最快间隔”时忽略该 0ms 触发项
  const intervalSplits = session.splits.filter((ms, idx) => idx > 0 || (session.explicitStart && ms > 0));
  const fastestSplitMs = intervalSplits.length > 0 ? Math.min(...intervalSplits) : 0;
  const slowestSplitMs = intervalSplits.length > 0 ? Math.max(...intervalSplits) : 0;
  const accuracy = Math.round((total / (total + mistakes)) * 100);
  const evaluation = evaluateSpeedTier(elapsedMs, session.level, mistakes);

  return {
    elapsedMs,
    total,
    mistakes,
    avgPerItemMs,
    fastestSplitMs,
    slowestSplitMs,
    accuracy,
    tier: evaluation.tier,
    tierId: evaluation.tierId,
    badge: evaluation.badge,
    voiceKey: evaluation.voiceKey,
    comment: evaluation.comment,
    stars: evaluation.stars,
  };
}

/**
 * 处理一次格子点击，推进状态机并记录分步耗时与失误。
 */
export function tapCell(session, cellIndex, nowMs) {
  if (!session) {
    return { ok: false, reason: 'invalid', completed: false, splitMs: null, expected: null, tapped: null, session, report: null };
  }
  if (session.status === 'completed') {
    return { ok: false, reason: 'completed', completed: true, splitMs: null, expected: null, tapped: null, session, report: buildReport(session) };
  }
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= session.cells.length) {
    return { ok: false, reason: 'invalid', completed: false, splitMs: null, expected: getNextTarget(session), tapped: null, session, report: null };
  }

  const tapped = session.cells[cellIndex];
  const expected = getNextTarget(session);

  if (session.completedCellIndices.includes(cellIndex)) {
    return {
      ok: false,
      reason: 'already-done',
      completed: false,
      splitMs: null,
      expected,
      tapped,
      session,
      report: null,
    };
  }

  // 未显式启动时，首次有效触格立即启动秒表
  let justStarted = false;
  if (session.status === 'ready') {
    session.status = 'running';
    session.startedAt = nowMs;
    session.lastCorrectAt = nowMs;
    session.elapsedMs = 0;
    justStarted = true;
  }

  if (tapped.key === expected.key) {
    const splitMs = Math.max(0, Math.round(nowMs - session.lastCorrectAt));
    session.splits.push(splitMs);
    session.lastCorrectAt = nowMs;
    session.completedKeys.push(tapped.key);
    session.completedCellIndices.push(cellIndex);
    session.nextIndex += 1;
    session.elapsedMs = Math.max(0, Math.round(nowMs - session.startedAt));

    let report = null;
    if (session.nextIndex >= session.total) {
      session.status = 'completed';
      session.finishedAt = nowMs;
      report = buildReport(session);
    }

    return {
      ok: true,
      reason: 'correct',
      justStarted,
      completed: session.status === 'completed',
      splitMs,
      expected,
      tapped,
      session,
      report,
    };
  }

  // 点击错误格子
  session.mistakes += 1;
  session.elapsedMs = Math.max(0, Math.round(nowMs - session.startedAt));
  session.wrongTaps.push({
    cellIndex,
    expectedKey: expected.key,
    tappedKey: tapped.key,
    atMs: session.elapsedMs,
  });

  return {
    ok: false,
    reason: 'wrong',
    justStarted,
    completed: false,
    splitMs: null,
    expected,
    tapped,
    session,
    report: null,
  };
}

/**
 * 清洗本地存档：每关同时保留历史最佳星级 (stars: 1..3) 与最快纪录 (bestMs: >0 整数毫秒)。
 */
export function sanitizeProgress(raw, totalLevels = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};

  for (const [key, value] of Object.entries(raw)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 1 || id > totalLevels) continue;

    // 兼容纯数字格式（仅星级）
    if (typeof value === 'number' || typeof value === 'string') {
      const stars = Math.floor(Number(value));
      if (Number.isFinite(stars) && stars >= 1) {
        clean[id] = { stars: Math.min(3, stars), bestMs: null };
      }
      continue;
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

    const rawStars = Math.floor(Number(value.stars));
    const hasValidStars = Number.isFinite(rawStars) && rawStars >= 1;
    const stars = hasValidStars ? Math.min(3, rawStars) : 0;

    const rawMs = value.bestMs === null || value.bestMs === undefined ? NaN : Math.round(Number(value.bestMs));
    const hasValidMs = Number.isFinite(rawMs) && rawMs > 0 && rawMs <= 3600000;
    const bestMs = hasValidMs ? rawMs : null;

    if (!hasValidStars && !hasValidMs) continue;

    clean[id] = {
      stars: hasValidStars ? stars : 1,
      bestMs,
    };
  }

  return clean;
}

/**
 * 合并单关通关成绩，返回更新后的纪录以及是否刷新最快纪录。
 */
export function mergeProgressRecord(prevRecord, { stars, elapsedMs }) {
  const safeStars = Math.max(1, Math.min(3, Math.floor(Number(stars) || 1)));
  const safeMs = Math.round(Number(elapsedMs) || 0);
  const validMs = Number.isFinite(safeMs) && safeMs > 0 ? safeMs : null;

  const prevStars = prevRecord?.stars || 0;
  const prevBestMs = prevRecord?.bestMs ?? null;

  const isNewRecord = validMs !== null && (prevBestMs === null || validMs < prevBestMs);
  const isNewStars = safeStars > prevStars;

  return {
    record: {
      stars: Math.max(prevStars, safeStars),
      bestMs: isNewRecord ? validMs : prevBestMs,
    },
    isNewRecord,
    isNewStars,
  };
}

/**
 * 将毫秒格式化为两位小数秒字符串，如 12450 -> '12.45'，6420 -> '06.42'。
 */
export function formatSeconds(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const sec = safe / 1000;
  const fixed = sec.toFixed(2);
  return sec < 10 ? `0${fixed}` : fixed;
}
