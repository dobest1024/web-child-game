// 彩虹接星星 (sky-catcher) - 纯固定时间步反应追踪与双色分拣物理引擎（零 DOM 依赖）

export const WORLD_W = 600;
export const WORLD_H = 420;
export const PLAYER_Y = 368;
export const PLAYER_HEIGHT = 34;
export const DEFAULT_PLAYER_WIDTH = 96;
export const DEFAULT_PLAYER_SPEED = 460;
export const MAGNET_RADIUS = 235;
export const MAGNET_PULL_SPEED = 390;
export const SHIELD_DURATION = 6.0;
export const MAGNET_DURATION = 6.0;

export const ITEM_SPECS = {
  star: {
    radius: 16,
    points: 10,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: null,
  },
  meteor: {
    radius: 18,
    points: 25,
    telegraph: 0.72,
    hazard: false,
    attractable: true,
    colorRequired: null,
  },
  goldStar: {
    radius: 17,
    points: 15,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: 'gold',
  },
  blueStar: {
    radius: 17,
    points: 15,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: 'cyan',
  },
  hazard: {
    radius: 19,
    points: 0,
    telegraph: 0.62,
    hazard: true,
    attractable: false,
    colorRequired: null,
  },
  heart: {
    radius: 16,
    points: 15,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: null,
  },
  shield: {
    radius: 17,
    points: 0,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: null,
  },
  magnet: {
    radius: 17,
    points: 0,
    telegraph: 0,
    hazard: false,
    attractable: true,
    colorRequired: null,
  },
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function clampPlayerX(x, width = DEFAULT_PLAYER_WIDTH) {
  const half = width / 2;
  return clamp(Number.isFinite(x) ? x : WORLD_W / 2, half, WORLD_W - half);
}

export function checkAABB(a, b) {
  return (
    a.left <= b.right &&
    a.right >= b.left &&
    a.top <= b.bottom &&
    a.bottom >= b.top
  );
}

export function createGameState(level, options = {}) {
  const cfg = level || {};
  const duration = Number(cfg.duration) > 0 ? Number(cfg.duration) : 35;
  const maxHearts = Number(cfg.hearts) > 0 ? Math.floor(Number(cfg.hearts)) : 3;
  const width = Number(cfg.basketWidth) > 0 ? Number(cfg.basketWidth) : DEFAULT_PLAYER_WIDTH;
  const speed = Number(cfg.playerSpeed) > 0 ? Number(cfg.playerSpeed) : DEFAULT_PLAYER_SPEED;
  const colorSort = Boolean(cfg.colorSort);
  const initialStatus = options.status || 'playing';

  return {
    level: {
      id: cfg.id ?? 1,
      chapter: cfg.chapter ?? 1,
      title: cfg.title ?? '晴空初遇',
      duration,
      targetScore: Number(cfg.targetScore) > 0 ? Number(cfg.targetScore) : 100,
      hearts: maxHearts,
      basketWidth: width,
      playerSpeed: speed,
      colorSort,
      spawnInterval: Number(cfg.spawnInterval) > 0 ? Number(cfg.spawnInterval) : 0.8,
      baseSpeed: Number(cfg.baseSpeed) > 0 ? Number(cfg.baseSpeed) : 155,
      meteorSpeed: Number(cfg.meteorSpeed) > 0 ? Number(cfg.meteorSpeed) : 340,
      hazardSpeed: Number(cfg.hazardSpeed) > 0 ? Number(cfg.hazardSpeed) : 195,
      meteorTelegraph: Number(cfg.meteorTelegraph) > 0 ? Number(cfg.meteorTelegraph) : ITEM_SPECS.meteor.telegraph,
      hazardTelegraph: Number(cfg.hazardTelegraph) > 0 ? Number(cfg.hazardTelegraph) : ITEM_SPECS.hazard.telegraph,
      drift: Number(cfg.drift) >= 0 ? Number(cfg.drift) : 0,
      maxHazards: Number(cfg.maxHazards) > 0 ? Number(cfg.maxHazards) : 3,
      weights: cfg.weights || { star: 0.82, hazard: 0.18 },
      skyTheme: cfg.skyTheme || 'morning',
    },
    status: initialStatus, // 'ready' | 'playing' | 'paused' | 'won' | 'lost'
    loseReason: null, // 'hearts' | 'score' | null
    player: {
      x: WORLD_W / 2,
      y: PLAYER_Y,
      width,
      height: PLAYER_HEIGHT,
      speed,
      vx: 0,
      targetX: null,
      colorMode: colorSort ? 'gold' : 'any',
      shieldTimer: 0,
      magnetTimer: 0,
      hurtTimer: 0,
      catchPopTimer: 0,
      switchAnimTimer: 0,
    },
    items: [],
    nextItemId: 1,
    spawnTimer: 0.35,
    elapsed: 0,
    timeLeft: duration,
    score: 0,
    combo: 0,
    maxCombo: 0,
    hearts: maxHearts,
    maxHearts,
    starsCaught: 0,
    meteorsCaught: 0,
    colorMatches: 0,
    mismatches: 0,
    hitsTaken: 0,
    shieldBlocks: 0,
    missedStars: 0,
    starsEarned: 0,
    lastEvents: [],
  };
}

export function setPlayerTargetX(state, x) {
  if (x === null || x === undefined) {
    state.player.targetX = null;
    return state.player.x;
  }
  const clamped = clampPlayerX(x, state.player.width);
  state.player.targetX = clamped;
  if (state.status !== 'playing') {
    state.player.x = clamped;
  }
  return clamped;
}

export function movePlayerBy(state, dir, dt) {
  const stepDt = clamp(Number(dt) || 0, 0, 0.1);
  const clampedDir = clamp(Number(dir) || 0, -1, 1);
  if (clampedDir === 0 || stepDt === 0) {
    state.player.vx = 0;
    return state.player.x;
  }
  state.player.targetX = null;
  const prevX = state.player.x;
  const nextX = clampPlayerX(prevX + clampedDir * state.player.speed * stepDt, state.player.width);
  state.player.x = nextX;
  state.player.vx = (nextX - prevX) / stepDt;
  return nextX;
}

export function toggleBasketColor(state) {
  if (!state.level.colorSort || state.player.colorMode === 'any') {
    return state.player.colorMode;
  }
  state.player.colorMode = state.player.colorMode === 'gold' ? 'cyan' : 'gold';
  state.player.switchAnimTimer = 0.28;
  return state.player.colorMode;
}

function pickWeightedType(weights, rng) {
  const entries = Object.entries(weights).filter(([, w]) => Number(w) > 0);
  if (entries.length === 0) return 'star';
  const total = entries.reduce((sum, [, w]) => sum + Number(w), 0);
  let r = rng() * total;
  for (const [type, w] of entries) {
    r -= Number(w);
    if (r <= 0) return type;
  }
  return entries[entries.length - 1][0];
}

function pickSafeSpawnX(state, radius, type, rng) {
  const margin = Math.max(36, radius + 16);
  const span = WORLD_W - margin * 2;
  let bestX = margin + rng() * span;
  let bestDist = -1;

  for (let attempt = 0; attempt < 6; attempt++) {
    const cand = margin + rng() * span;
    let minDist = Infinity;
    for (const other of state.items) {
      if (other.y > 110 && other.telegraph <= 0) continue;
      const dist = Math.abs(cand - other.x);
      if (dist < minDist) minDist = dist;
    }
    // 优先保证与顶部附近物品拉开水平间距，雷雨云尤其不与星星重叠
    const desired = type === 'hazard' ? 78 : 58;
    if (minDist >= desired) {
      return cand;
    }
    if (minDist > bestDist) {
      bestDist = minDist;
      bestX = cand;
    }
  }
  return bestX;
}

export function spawnItem(state, rng = Math.random, forcedType = null) {
  const { level } = state;
  let type = forcedType;

  if (!type) {
    const activeHazards = state.items.filter((it) => it.type === 'hazard').length;
    const weights = { ...level.weights };
    if (activeHazards >= level.maxHazards) {
      delete weights.hazard;
    }
    // 满血时大幅降低爱心刷出概率，避免浪费道具位
    if (weights.heart && state.hearts >= state.maxHearts) {
      weights.heart *= 0.25;
    }
    type = pickWeightedType(weights, rng);
  }

  const spec = ITEM_SPECS[type] || ITEM_SPECS.star;
  const x = pickSafeSpawnX(state, spec.radius, type, rng);
  const speedVariance = 0.88 + rng() * 0.24;

  let vy = level.baseSpeed * speedVariance;
  let telegraph = spec.telegraph;
  let vx = 0;

  if (type === 'meteor') {
    vy = level.meteorSpeed * (0.94 + rng() * 0.14);
    telegraph = level.meteorTelegraph;
    // 流星可以有轻微斜掠角度，增强落点预判感
    vx = (rng() - 0.5) * 34;
  } else if (type === 'hazard') {
    vy = level.hazardSpeed * speedVariance;
    telegraph = level.hazardTelegraph;
    if (level.drift > 0) {
      vx = (rng() - 0.5) * level.drift * 1.4;
    }
  } else if (type === 'shield' || type === 'magnet' || type === 'heart') {
    vy = Math.max(125, level.baseSpeed * 0.86);
  } else if (level.drift > 0) {
    vx = (rng() - 0.5) * level.drift;
  }

  const item = {
    id: state.nextItemId++,
    type,
    x,
    y: -spec.radius - 4,
    vx,
    vy,
    radius: spec.radius,
    telegraph,
    telegraphTotal: telegraph,
    age: 0,
    rotation: rng() * Math.PI * 2,
    spin: (rng() - 0.5) * 2.6,
  };

  state.items.push(item);
  return item;
}

export function comboBonus(combo) {
  if (combo < 5) return 0;
  return Math.min(15, Math.floor(combo / 5) * 5);
}

function isAttractableForPlayer(item, player) {
  const spec = ITEM_SPECS[item.type];
  if (!spec || !spec.attractable) return false;
  if (spec.colorRequired && player.colorMode !== 'any' && spec.colorRequired !== player.colorMode) {
    return false;
  }
  return true;
}

export function calculateStars(state) {
  if (!state || !state.level) return 0;
  const target = state.level.targetScore || 100;
  if (state.status === 'lost' || state.score < target) return 0;

  const hits = state.hitsTaken || 0;
  const mismatches = state.mismatches || 0;

  if (state.score >= Math.round(target * 1.35) && hits === 0 && mismatches <= 1) {
    return 3;
  }
  if (state.score >= Math.round(target * 1.5) && hits <= 1) {
    return 3;
  }
  if (state.score >= Math.round(target * 1.15) || hits <= 1) {
    return 2;
  }
  return 1;
}

export function stepGame(state, dt, rng = Math.random) {
  const events = [];
  if (!state || state.status !== 'playing') {
    if (state) state.lastEvents = events;
    return events;
  }

  const stepDt = clamp(Number(dt) || 0, 0, 0.1);
  if (stepDt <= 0) {
    state.lastEvents = events;
    return events;
  }

  const { player, level } = state;

  // 1. 计时器与状态衰减
  state.elapsed += stepDt;
  state.timeLeft = Math.max(0, level.duration - state.elapsed);

  if (player.shieldTimer > 0) player.shieldTimer = Math.max(0, player.shieldTimer - stepDt);
  if (player.magnetTimer > 0) player.magnetTimer = Math.max(0, player.magnetTimer - stepDt);
  if (player.hurtTimer > 0) player.hurtTimer = Math.max(0, player.hurtTimer - stepDt);
  if (player.catchPopTimer > 0) player.catchPopTimer = Math.max(0, player.catchPopTimer - stepDt);
  if (player.switchAnimTimer > 0) player.switchAnimTimer = Math.max(0, player.switchAnimTimer - stepDt);

  // 2. 指针/触控跟手追踪
  if (player.targetX !== null) {
    const prevX = player.x;
    const diff = player.targetX - prevX;
    if (Math.abs(diff) < 0.5) {
      player.x = player.targetX;
      player.vx = 0;
    } else {
      const alpha = Math.min(1, stepDt * 34);
      player.x = clampPlayerX(prevX + diff * alpha, player.width);
      player.vx = (player.x - prevX) / stepDt;
    }
  } else {
    player.vx *= Math.max(0, 1 - stepDt * 12);
  }

  // 3. 节奏刷物（倒计时最后 1.1 秒停止刷物，避免落不完）
  if (state.timeLeft > 1.1) {
    state.spawnTimer -= stepDt;
    if (state.spawnTimer <= 0) {
      const spawned = spawnItem(state, rng);
      events.push({ type: 'spawn', itemType: spawned.type, x: spawned.x, telegraph: spawned.telegraph });
      const jitter = 0.8 + rng() * 0.4;
      state.spawnTimer = Math.max(0.28, level.spawnInterval * jitter);
    }
  }

  // 4. 更新掉落物位置、磁铁吸附与 AABB 碰撞
  const basketBox = {
    left: player.x - player.width / 2,
    right: player.x + player.width / 2,
    top: player.y - player.height / 2,
    bottom: player.y + player.height / 2,
  };

  const remaining = [];
  for (const item of state.items) {
    item.age += stepDt;

    if (item.telegraph > 0) {
      item.telegraph = Math.max(0, item.telegraph - stepDt);
      if (item.telegraph === 0) {
        events.push({ type: 'launch', itemType: item.type, x: item.x });
      }
      remaining.push(item);
      continue;
    }

    // 磁铁吸附：仅吸引有益道具和颜色匹配的星星，绝不吸引雷雨云
    if (player.magnetTimer > 0 && isAttractableForPlayer(item, player)) {
      const dx = player.x - item.x;
      const dy = player.y - item.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist <= MAGNET_RADIUS) {
        const strength = (1 - dist / MAGNET_RADIUS) * 0.65 + 0.35;
        item.x += (dx / dist) * MAGNET_PULL_SPEED * strength * stepDt;
        item.y += (dy / dist) * MAGNET_PULL_SPEED * strength * 0.72 * stepDt;
      }
    }

    item.x += item.vx * stepDt;
    item.y += item.vy * stepDt;
    item.rotation += item.spin * stepDt;

    const minX = item.radius + 8;
    const maxX = WORLD_W - item.radius - 8;
    if (item.x < minX) {
      item.x = minX;
      item.vx = Math.abs(item.vx);
    } else if (item.x > maxX) {
      item.x = maxX;
      item.vx = -Math.abs(item.vx);
    }

    // 碰撞箱（雷雨云适当内缩，让擦边闪避更公平爽快）
    const spec = ITEM_SPECS[item.type] || ITEM_SPECS.star;
    const hitR = spec.hazard ? item.radius * 0.76 : item.radius * 1.05;
    const itemBox = {
      left: item.x - hitR,
      right: item.x + hitR,
      top: item.y - hitR,
      bottom: item.y + hitR,
    };

    if (checkAABB(basketBox, itemBox)) {
      if (spec.hazard) {
        if (player.shieldTimer > 0) {
          state.shieldBlocks += 1;
          player.catchPopTimer = 0.22;
          events.push({ type: 'shieldBlock', itemType: item.type, x: item.x, y: item.y });
        } else {
          state.combo = 0;
          state.hearts = Math.max(0, state.hearts - 1);
          state.hitsTaken += 1;
          player.hurtTimer = 0.45;
          events.push({ type: 'hazardHit', itemType: item.type, x: item.x, y: item.y, heartsLeft: state.hearts });
        }
      } else if (item.type === 'shield') {
        player.shieldTimer = SHIELD_DURATION;
        player.catchPopTimer = 0.24;
        events.push({ type: 'pickup', itemType: 'shield', duration: SHIELD_DURATION, x: item.x, y: item.y });
      } else if (item.type === 'magnet') {
        player.magnetTimer = MAGNET_DURATION;
        player.catchPopTimer = 0.24;
        events.push({ type: 'pickup', itemType: 'magnet', duration: MAGNET_DURATION, x: item.x, y: item.y });
      } else if (item.type === 'heart') {
        player.catchPopTimer = 0.24;
        if (state.hearts < state.maxHearts) {
          state.hearts += 1;
          events.push({ type: 'pickup', itemType: 'heart', healed: true, points: 0, x: item.x, y: item.y });
        } else {
          state.score += spec.points;
          events.push({ type: 'pickup', itemType: 'heart', healed: false, points: spec.points, x: item.x, y: item.y });
        }
      } else if (spec.colorRequired && player.colorMode !== 'any' && spec.colorRequired !== player.colorMode) {
        // 双色分拣颜色不匹配：断连击、扣 5 分（最低 0），触发提醒
        state.combo = 0;
        state.mismatches += 1;
        const penalty = Math.min(5, state.score);
        state.score = Math.max(0, state.score - 5);
        player.hurtTimer = 0.32;
        events.push({
          type: 'mismatch',
          itemType: item.type,
          expectedColor: spec.colorRequired,
          actualColor: player.colorMode,
          penalty,
          x: item.x,
          y: item.y,
        });
      } else {
        // 成功接住星星 / 彩虹流星 / 匹配双色星星
        state.combo += 1;
        if (state.combo > state.maxCombo) state.maxCombo = state.combo;
        const bonus = comboBonus(state.combo);
        const gained = spec.points + bonus;
        state.score += gained;
        state.starsCaught += 1;
        if (item.type === 'meteor') state.meteorsCaught += 1;
        if (spec.colorRequired) state.colorMatches += 1;
        player.catchPopTimer = 0.2;
        events.push({
          type: 'catch',
          itemType: item.type,
          points: gained,
          basePoints: spec.points,
          bonus,
          combo: state.combo,
          x: item.x,
          y: item.y,
        });
      }
      continue;
    }

    // 超出底边移除
    if (item.y - item.radius > WORLD_H + 12) {
      if (!spec.hazard && item.type !== 'shield' && item.type !== 'magnet' && item.type !== 'heart') {
        state.missedStars += 1;
      }
      continue;
    }

    remaining.push(item);
  }
  state.items = remaining;

  // 5. 胜负判定
  if (state.hearts <= 0) {
    state.status = 'lost';
    state.loseReason = 'hearts';
    state.starsEarned = 0;
    events.push({ type: 'lose', reason: 'hearts' });
  } else if (state.timeLeft <= 0) {
    if (state.score >= level.targetScore) {
      state.status = 'won';
      state.loseReason = null;
      state.starsEarned = calculateStars(state);
      events.push({ type: 'win', stars: state.starsEarned, score: state.score });
    } else {
      state.status = 'lost';
      state.loseReason = 'score';
      state.starsEarned = 0;
      events.push({ type: 'lose', reason: 'score', score: state.score, targetScore: level.targetScore });
    }
  }

  state.lastEvents = events;
  return events;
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
