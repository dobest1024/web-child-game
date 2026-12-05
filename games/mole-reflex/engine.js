// 森林地鼠大作战 (mole-reflex) - 纯逻辑反应力与冲动抑制引擎（零 DOM 依赖）

export const MOLE_TYPES = {
  normal: {
    type: 'normal',
    name: '调皮地鼠',
    shortName: '地鼠',
    points: 10,
    hp: 1,
    timeBonusSec: 0,
    isDecoy: false,
    lifetimeScale: 1.0,
    badge: '+10分',
    desc: '冒头就敲！基础得分 +10',
  },
  golden: {
    type: 'golden',
    name: '皇冠金地鼠',
    shortName: '金地鼠',
    points: 30,
    hp: 1,
    timeBonusSec: 0,
    isDecoy: false,
    lifetimeScale: 0.72,
    badge: '+30分',
    desc: '速度超快！敲中直接 +30 分',
  },
  helmet: {
    type: 'helmet',
    name: '安全帽地鼠',
    shortName: '安全帽',
    points: 20,
    hp: 2,
    timeBonusSec: 0,
    isDecoy: false,
    lifetimeScale: 1.35,
    badge: '连敲2下 +20',
    desc: '先敲飞安全帽，再敲第 2 下得分！',
  },
  clock: {
    type: 'clock',
    name: '魔法闹钟',
    shortName: '闹钟',
    points: 0,
    hp: 1,
    timeBonusSec: 5,
    isDecoy: false,
    lifetimeScale: 0.92,
    badge: '+5秒',
    desc: '敲中立刻增加 5 秒倒计时！',
  },
  decoy: {
    type: 'decoy',
    name: '睡觉小刺猬',
    shortName: '别点!',
    points: -10,
    hp: 1,
    timeBonusSec: 0,
    isDecoy: true,
    lifetimeScale: 1.05,
    badge: '🚫 别点',
    desc: '小刺猬/害羞小兔在休息，点到会扣 1 护盾并 -10 分！',
  },
};

const MIN_LIFETIME_MS = 480;
const DECOY_PENALTY_POINTS = 10;
const HELMET_CRACK_GRACE_MS = 900;

function clampRng(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  if (n <= 0) return 0;
  if (n >= 1) return 0.999999999;
  return n;
}

export function getComboMultiplier(combo) {
  const c = Math.max(0, Math.floor(Number(combo) || 0));
  if (c >= 10) return 2;
  if (c >= 6) return 1.5;
  if (c >= 3) return 1.2;
  return 1;
}

export function getReactionGrade(avgReactionMs) {
  if (!Number.isFinite(avgReactionMs) || avgReactionMs <= 0) {
    return { label: '准备出发 🌟', color: '#64748b', tier: 'none' };
  }
  if (avgReactionMs <= 320) {
    return { label: '闪电反应王 ⚡', color: '#d97706', tier: 'lightning' };
  }
  if (avgReactionMs <= 460) {
    return { label: '森林敏捷手 🦊', color: '#059669', tier: 'swift' };
  }
  if (avgReactionMs <= 640) {
    return { label: '专注小卫士 🛡️', color: '#0284c7', tier: 'steady' };
  }
  return { label: '稳步成长星 🌱', color: '#7c3aed', tier: 'growing' };
}

export function createSession(level, nowMs = 0) {
  const cfg = level && typeof level === 'object' ? level : {};
  const rows = Math.max(1, Math.floor(cfg.rows || 3));
  const cols = Math.max(1, Math.floor(cfg.cols || 3));
  const holeCount = rows * cols;
  const durationSec = Math.max(5, Number(cfg.durationSec) || 30);
  const durationMs = Math.round(durationSec * 1000);
  const maxShields = Math.max(1, Math.floor(cfg.shields ?? 3));

  return {
    levelId: cfg.id ?? 1,
    level: cfg,
    isFreeMode: Boolean(cfg.isFreeMode),
    rows,
    cols,
    holeCount,
    holes: Array(holeCount).fill(null),
    status: 'playing',
    startedAt: nowMs,
    lastTickAt: nowMs,
    durationMs,
    remainingMs: durationMs,
    maxTimeMs: durationMs + 30000,
    elapsedMs: 0,
    nextMoleId: 1,
    score: 0,
    targetScore: Math.max(0, Math.floor(cfg.targetScore ?? 100)),
    shields: maxShields,
    maxShields,
    combo: 0,
    maxCombo: 0,
    hits: 0,
    helmetCracks: 0,
    emptyClicks: 0,
    missedTargets: 0,
    misses: 0,
    falseAlarms: 0,
    decoysAvoided: 0,
    totalSpawned: 0,
    reactionTimes: [],
    endReason: null,
  };
}

function pickWeightedType(weights, rng, hasActiveClock) {
  const entries = [];
  let total = 0;
  for (const [type, rawWeight] of Object.entries(weights || {})) {
    if (!MOLE_TYPES[type]) continue;
    const w = Number(rawWeight) || 0;
    if (w <= 0) continue;
    if (type === 'clock' && hasActiveClock) continue;
    entries.push([type, w]);
    total += w;
  }
  if (entries.length === 0 || total <= 0) return 'normal';

  let r = clampRng(rng()) * total;
  for (const [type, w] of entries) {
    r -= w;
    if (r < 0) return type;
  }
  return entries[entries.length - 1][0];
}

export function pickNextSpawnDelay(level, rng = Math.random, elapsedMs = 0) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const minMs = Math.max(220, Number(level?.minSpawnMs) || 550);
  const maxMs = Math.max(minMs, Number(level?.maxSpawnMs) || 850);
  const raw = minMs + clampRng(rand()) * (maxMs - minMs);
  if (level?.isFreeMode && elapsedMs > 0) {
    const progress = Math.min(1, elapsedMs / ((level.durationSec || 45) * 1000));
    const speedScale = 1 - progress * 0.24;
    return Math.max(260, Math.round(raw * speedScale));
  }
  return Math.round(raw);
}

export function spawnMole(state, rng = Math.random, nowMs = null, forcedType = null) {
  if (!state || state.status !== 'playing') return null;
  const rand = typeof rng === 'function' ? rng : Math.random;
  const ts = nowMs === null || nowMs === undefined ? state.lastTickAt : nowMs;
  const maxSimultaneous = Math.max(1, Math.floor(state.level?.maxSimultaneous || 1));

  const emptyHoles = [];
  let activeCount = 0;
  let hasActiveClock = false;
  for (let i = 0; i < state.holeCount; i++) {
    const m = state.holes[i];
    if (m) {
      activeCount += 1;
      if (m.type === 'clock') hasActiveClock = true;
    } else {
      emptyHoles.push(i);
    }
  }

  if (emptyHoles.length === 0) return null;
  if (!forcedType && activeCount >= maxSimultaneous) return null;

  const holeIndex = emptyHoles[Math.floor(clampRng(rand()) * emptyHoles.length)];
  const type =
    forcedType && MOLE_TYPES[forcedType]
      ? forcedType
      : pickWeightedType(state.level?.weights, rand, hasActiveClock);

  const spec = MOLE_TYPES[type];
  const minLife = Math.max(MIN_LIFETIME_MS, Number(state.level?.minLifetimeMs) || 950);
  const maxLife = Math.max(minLife, Number(state.level?.maxLifetimeMs) || 1350);
  let baseLife = minLife + clampRng(rand()) * (maxLife - minLife);

  if (state.isFreeMode && state.elapsedMs > 0) {
    const progress = Math.min(1, state.elapsedMs / Math.max(1, state.durationMs));
    baseLife *= 1 - progress * 0.22;
  }

  const lifetimeMs = Math.max(MIN_LIFETIME_MS, Math.round(baseLife * spec.lifetimeScale));

  let variant = 'default';
  if (type === 'decoy') {
    const variants =
      Array.isArray(state.level?.decoyVariants) && state.level.decoyVariants.length > 0
        ? state.level.decoyVariants
        : ['hedgehog'];
    variant = variants[Math.floor(clampRng(rand()) * variants.length)];
  }

  const mole = {
    id: state.nextMoleId++,
    holeIndex,
    type,
    variant,
    hp: spec.hp,
    maxHp: spec.hp,
    helmetBroken: false,
    reactionRecorded: false,
    spawnedAt: ts,
    expiresAt: ts + lifetimeMs,
    lifetimeMs,
  };

  state.holes[holeIndex] = mole;
  state.totalSpawned += 1;
  return mole;
}

export function hitHole(state, holeIndex, nowMs = null) {
  if (!state || state.status !== 'playing') {
    return {
      outcome: 'ignored',
      holeIndex,
      moleType: null,
      pointsDelta: 0,
      timeBonusSec: 0,
      reactionMs: null,
      combo: state?.combo || 0,
      score: state?.score || 0,
      shields: state?.shields || 0,
    };
  }

  if (!Number.isInteger(holeIndex) || holeIndex < 0 || holeIndex >= state.holeCount) {
    return {
      outcome: 'invalid',
      holeIndex,
      moleType: null,
      pointsDelta: 0,
      timeBonusSec: 0,
      reactionMs: null,
      combo: state.combo,
      score: state.score,
      shields: state.shields,
    };
  }

  const ts = nowMs === null || nowMs === undefined ? state.lastTickAt : nowMs;
  const mole = state.holes[holeIndex];

  // 空洞误点
  if (!mole) {
    state.emptyClicks += 1;
    state.misses += 1;
    state.combo = 0;
    return {
      outcome: 'miss',
      holeIndex,
      moleType: null,
      pointsDelta: 0,
      timeBonusSec: 0,
      reactionMs: null,
      combo: state.combo,
      score: state.score,
      shields: state.shields,
    };
  }

  const reactionMs = Math.max(0, Math.round(ts - mole.spawnedAt));
  const spec = MOLE_TYPES[mole.type];

  // No-Go 干扰项：睡觉小刺猬 / 害羞小兔
  if (spec.isDecoy) {
    state.holes[holeIndex] = null;
    state.falseAlarms += 1;
    state.combo = 0;
    state.shields = Math.max(0, state.shields - 1);
    const prevScore = state.score;
    state.score = Math.max(0, state.score - DECOY_PENALTY_POINTS);
    const pointsDelta = state.score - prevScore;

    if (state.shields <= 0) {
      state.status = 'ended';
      state.endReason = 'shieldsDepleted';
      state.holes.fill(null);
    }

    return {
      outcome: 'decoy',
      holeIndex,
      moleType: mole.type,
      variant: mole.variant,
      pointsDelta,
      penalty: DECOY_PENALTY_POINTS,
      shieldLost: 1,
      timeBonusSec: 0,
      reactionMs,
      combo: state.combo,
      score: state.score,
      shields: state.shields,
      ended: state.status === 'ended',
    };
  }

  // 安全帽地鼠第一击：敲飞安全帽，等待第二击得分
  if (mole.hp > 1) {
    mole.hp -= 1;
    mole.helmetBroken = true;
    mole.expiresAt = Math.max(mole.expiresAt, ts + HELMET_CRACK_GRACE_MS);
    if (!mole.reactionRecorded) {
      state.reactionTimes.push(reactionMs);
      mole.reactionRecorded = true;
    }
    state.helmetCracks += 1;
    return {
      outcome: 'helmet_crack',
      holeIndex,
      moleType: mole.type,
      variant: mole.variant,
      pointsDelta: 0,
      timeBonusSec: 0,
      reactionMs,
      hpLeft: mole.hp,
      combo: state.combo,
      score: state.score,
      shields: state.shields,
    };
  }

  // 有效命中得分（调皮地鼠 / 皇冠金地鼠 / 安全帽第2击 / 魔法闹钟）
  if (!mole.reactionRecorded) {
    state.reactionTimes.push(reactionMs);
    mole.reactionRecorded = true;
  }
  state.holes[holeIndex] = null;
  state.hits += 1;
  state.combo += 1;
  if (state.combo > state.maxCombo) {
    state.maxCombo = state.combo;
  }

  const multiplier = getComboMultiplier(state.combo);
  const pointsDelta = spec.points > 0 ? Math.round(spec.points * multiplier) : 0;
  state.score += pointsDelta;

  const timeBonusSec = spec.timeBonusSec || 0;
  if (timeBonusSec > 0) {
    state.remainingMs = Math.min(state.maxTimeMs, state.remainingMs + timeBonusSec * 1000);
  }

  return {
    outcome: 'hit',
    holeIndex,
    moleType: mole.type,
    variant: mole.variant,
    basePoints: spec.points,
    multiplier,
    pointsDelta,
    timeBonusSec,
    reactionMs,
    combo: state.combo,
    score: state.score,
    shields: state.shields,
  };
}

export function tickSession(state, nowMs) {
  if (!state || state.status !== 'playing') {
    return {
      expired: [],
      ended: state?.status === 'ended',
      endReason: state?.endReason || null,
      remainingMs: state?.remainingMs || 0,
    };
  }

  const dt = Math.max(0, nowMs - state.lastTickAt);
  state.lastTickAt = nowMs;
  state.elapsedMs += dt;
  state.remainingMs = Math.max(0, state.remainingMs - dt);

  const expired = [];
  for (let i = 0; i < state.holeCount; i++) {
    const mole = state.holes[i];
    if (!mole || nowMs < mole.expiresAt) continue;

    state.holes[i] = null;
    const spec = MOLE_TYPES[mole.type];
    if (spec.isDecoy) {
      state.decoysAvoided += 1;
      expired.push({ holeIndex: i, mole, escaped: false, decoyAvoided: true });
    } else if (mole.type === 'clock') {
      expired.push({ holeIndex: i, mole, escaped: true, bonusExpired: true });
    } else {
      state.missedTargets += 1;
      state.misses += 1;
      state.combo = 0;
      expired.push({ holeIndex: i, mole, escaped: true, decoyAvoided: false });
    }
  }

  if (state.remainingMs <= 0) {
    state.status = 'ended';
    state.endReason = 'timeUp';
    state.holes.fill(null);
  }

  return {
    expired,
    ended: state.status === 'ended',
    endReason: state.endReason,
    remainingMs: state.remainingMs,
  };
}

export function computeMetrics(state) {
  if (!state) {
    return {
      score: 0,
      targetScore: 0,
      passed: false,
      avgReactionMs: null,
      bestReactionMs: null,
      accuracy: 0,
      maxCombo: 0,
      falseAlarms: 0,
      hits: 0,
      misses: 0,
      missedTargets: 0,
      emptyClicks: 0,
      decoysAvoided: 0,
      shieldsLeft: 0,
      maxShields: 0,
      endReason: null,
      isFreeMode: false,
    };
  }

  const rts = Array.isArray(state.reactionTimes) ? state.reactionTimes : [];
  let avgReactionMs = null;
  let bestReactionMs = null;
  if (rts.length > 0) {
    let sum = 0;
    let best = Infinity;
    for (const rt of rts) {
      sum += rt;
      if (rt < best) best = rt;
    }
    avgReactionMs = Math.round(sum / rts.length);
    bestReactionMs = Math.round(best);
  }

  const totalEvaluated = state.hits + state.misses + state.falseAlarms;
  const accuracy = totalEvaluated > 0 ? Math.round((state.hits / totalEvaluated) * 100) : 0;

  const passed = state.isFreeMode
    ? state.endReason !== 'shieldsDepleted' && state.score > 0
    : state.endReason !== 'shieldsDepleted' && state.score >= state.targetScore;

  return {
    score: state.score,
    targetScore: state.targetScore,
    passed,
    avgReactionMs,
    bestReactionMs,
    accuracy,
    maxCombo: state.maxCombo,
    falseAlarms: state.falseAlarms,
    hits: state.hits,
    misses: state.misses,
    missedTargets: state.missedTargets,
    emptyClicks: state.emptyClicks,
    decoysAvoided: state.decoysAvoided,
    shieldsLeft: state.shields,
    maxShields: state.maxShields,
    endReason: state.endReason,
    isFreeMode: state.isFreeMode,
  };
}

export function calculateStars(metrics) {
  if (!metrics || !metrics.passed) return 0;
  const target = Math.max(1, Number(metrics.targetScore) || 1);
  const accuracy = Number(metrics.accuracy) || 0;
  const falseAlarms = Number(metrics.falseAlarms) || 0;
  const score = Number(metrics.score) || 0;

  if (falseAlarms === 0 && (accuracy >= 85 || score >= Math.round(target * 1.35))) {
    return 3;
  }
  if (falseAlarms <= 1 && (accuracy >= 65 || score >= Math.round(target * 1.15))) {
    return 2;
  }
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id < 1 || id > totalLevels) continue;
    const stars = Math.floor(Number(v));
    if (!Number.isFinite(stars) || stars < 1) continue;
    clean[id] = Math.min(3, stars);
  }
  return clean;
}
