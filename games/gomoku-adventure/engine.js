// 萌宠魔法五子棋 (gomoku-adventure) — 零 DOM 纯规则引擎、威胁检测与智能 AI

export const EMPTY = 0;
export const P1 = 1;
export const P2 = 2;
export const ROCK = 3;
export const RAINBOW = 4;
export const STAR = 5;

export const VALID_SIZES = Object.freeze([9, 11, 13]);
export const MAX_ENERGY = 6;
export const NORMAL_ENERGY_GAIN = 1;
export const STAR_ENERGY_BONUS = 2;

export const DIRS = Object.freeze([
  Object.freeze([0, 1]),
  Object.freeze([1, 0]),
  Object.freeze([1, 1]),
  Object.freeze([1, -1]),
]);

export const HEROES = Object.freeze({
  fox: Object.freeze({
    id: 'fox',
    name: '火焰小狐狸',
    shortName: '小狐狸',
    emoji: '🦊',
    primary: '#f97316',
    dark: '#c2410c',
    light: '#ffedd5',
    ring: '#fbbf24',
    cheek: '#fb7185',
    startingEnergy: 1,
    tagline: '热情机敏 · 魔法模式开局 +1⚡',
  }),
  panda: Object.freeze({
    id: 'panda',
    name: '功夫小熊猫',
    shortName: '小熊猫',
    emoji: '🐼',
    primary: '#10b981',
    dark: '#047857',
    light: '#ecfdf5',
    ring: '#34d399',
    cheek: '#fda4af',
    startingEnergy: 1,
    tagline: '沉稳大将 · 魔法模式开局 +1⚡',
  }),
  cat: Object.freeze({
    id: 'cat',
    name: '闪电小猫咪',
    shortName: '小猫咪',
    emoji: '🐱',
    primary: '#eab308',
    dark: '#a16207',
    light: '#fef9c3',
    ring: '#facc15',
    cheek: '#fb7185',
    startingEnergy: 1,
    tagline: '灵动迅捷 · 魔法模式开局 +1⚡',
  }),
  rabbit: Object.freeze({
    id: 'rabbit',
    name: '冰晶小兔兔',
    shortName: '小兔兔',
    emoji: '🐰',
    primary: '#ec4899',
    dark: '#be185d',
    light: '#fce7f3',
    ring: '#f472b6',
    cheek: '#fda4af',
    startingEnergy: 1,
    tagline: '聪慧甜美 · 魔法模式开局 +1⚡',
  }),
});

export const HERO_LIST = Object.freeze(Object.values(HEROES));

export const SKILLS = Object.freeze({
  bomb: Object.freeze({
    id: 'bomb',
    name: '炸弹破拆',
    icon: '💥',
    cost: 3,
    hotkey: '1',
    targetMode: 'single',
    shortDesc: '炸碎 1 颗敌子、岩石或冰块',
    hint: '点击一颗对手棋子、岩石障碍或冰封格，将它炸成空位！',
  }),
  freeze: Object.freeze({
    id: 'freeze',
    name: '冰冻封印',
    icon: '❄️',
    cost: 3,
    hotkey: '2',
    targetMode: 'single',
    shortDesc: '冰封 1 个空位 2 回合',
    hint: '点击一个空交叉点，用寒冰封印 2 回合，拖住对手进攻！',
  }),
  swap: Object.freeze({
    id: 'swap',
    name: '乾坤挪移',
    icon: '🔄',
    cost: 4,
    hotkey: '3',
    targetMode: 'pair',
    shortDesc: '把己方 1 子挪到相邻空位',
    hint: '先点一颗己方棋子，再点周围 8 方向任意空位瞬间挪移！',
  }),
  double: Object.freeze({
    id: 'double',
    name: '闪电双连',
    icon: '⚡',
    cost: 5,
    hotkey: '4',
    targetMode: 'instant',
    shortDesc: '本回合连续落 2 颗子！',
    hint: '释放后本回合获得额外 1 次落子机会，一鼓作气连五！',
  }),
});

export const SKILL_LIST = Object.freeze([
  SKILLS.bomb,
  SKILLS.freeze,
  SKILLS.swap,
  SKILLS.double,
]);

export function cellKey(r, c) {
  return `${r},${c}`;
}

export function parseCellKey(key) {
  const [r, c] = String(key).split(',').map(Number);
  return { r, c };
}

export function otherSide(side) {
  return side === P1 ? P2 : P1;
}

export function inBounds(size, r, c) {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < size && c < size;
}

export function createEmptyBoard(size = 11) {
  const s = VALID_SIZES.includes(size) ? size : 11;
  return Array.from({ length: s }, () => Array(s).fill(EMPTY));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function cloneFrozenCells(frozenCells = {}) {
  const out = {};
  for (const [k, v] of Object.entries(frozenCells || {})) {
    if (v && v.turnsLeft > 0) {
      out[k] = {
        turnsLeft: v.turnsLeft,
        owner: v.owner ?? 0,
        kind: v.kind || 'seal',
      };
    }
  }
  return out;
}

export function isFrozen(state, r, c) {
  const entry = state.frozenCells?.[cellKey(r, c)];
  return Boolean(entry && entry.turnsLeft > 0);
}

export function isPlayableCell(state, r, c) {
  if (!inBounds(state.size, r, c)) return false;
  const val = state.board[r][c];
  if (val !== EMPTY && val !== STAR) return false;
  if (isFrozen(state, r, c)) return false;
  return true;
}

function makeSnapshot(state) {
  return {
    board: cloneBoard(state.board),
    frozenCells: cloneFrozenCells(state.frozenCells),
    turn: state.turn,
    energy: { 1: state.energy[1], 2: state.energy[2] },
    extraMoves: state.extraMoves,
    moveCount: state.moveCount,
    winner: state.winner,
    winLine: state.winLine ? state.winLine.map((p) => p.slice()) : null,
    isDraw: state.isDraw,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    bossCooldown: state.bossCooldown,
    bossTriggerCount: state.bossTriggerCount,
  };
}

/**
 * 创建一局完整的五子棋游戏状态（纯数据对象，零 DOM 依赖）
 */
export function createGameState(options = {}) {
  const size = VALID_SIZES.includes(options.size) ? options.size : 11;
  const magicEnabled = options.magicEnabled !== undefined ? Boolean(options.magicEnabled) : true;
  const heroId = HEROES[options.heroId] ? options.heroId : 'fox';
  const board = options.board ? cloneBoard(options.board) : createEmptyBoard(size);

  if (Array.isArray(options.rocks)) {
    for (const [r, c] of options.rocks) {
      if (inBounds(size, r, c)) board[r][c] = ROCK;
    }
  }
  if (Array.isArray(options.rainbows)) {
    for (const [r, c] of options.rainbows) {
      if (inBounds(size, r, c)) board[r][c] = RAINBOW;
    }
  }
  if (Array.isArray(options.stars)) {
    for (const [r, c] of options.stars) {
      if (inBounds(size, r, c) && board[r][c] === EMPTY) board[r][c] = STAR;
    }
  }
  if (Array.isArray(options.stones)) {
    for (const stone of options.stones) {
      const r = stone.r ?? stone[0];
      const c = stone.c ?? stone[1];
      const side = stone.side ?? stone[2];
      if (inBounds(size, r, c) && (side === P1 || side === P2)) {
        board[r][c] = side;
      }
    }
  }

  const frozenCells = cloneFrozenCells(options.frozenCells);
  if (Array.isArray(options.ice)) {
    for (const item of options.ice) {
      const r = Array.isArray(item) ? item[0] : item.r;
      const c = Array.isArray(item) ? item[1] : item.c;
      const turnsLeft = Array.isArray(item) ? (item[2] ?? 4) : (item.turnsLeft ?? 4);
      if (inBounds(size, r, c) && turnsLeft > 0) {
        frozenCells[cellKey(r, c)] = {
          turnsLeft,
          owner: 0,
          kind: 'stage',
        };
      }
    }
  }

  const defaultP1Energy = magicEnabled
    ? Math.min(MAX_ENERGY, options.startingEnergy ?? HEROES[heroId].startingEnergy)
    : 0;
  const defaultP2Energy = magicEnabled ? Math.min(MAX_ENERGY, options.p2StartingEnergy ?? 0) : 0;

  const energy = options.energy
    ? {
        1: magicEnabled ? Math.max(0, Math.min(MAX_ENERGY, Number(options.energy[1]) || 0)) : 0,
        2: magicEnabled ? Math.max(0, Math.min(MAX_ENERGY, Number(options.energy[2]) || 0)) : 0,
      }
    : { 1: defaultP1Energy, 2: defaultP2Energy };

  const boss = options.boss ? { ...options.boss } : null;
  const bossCooldown = boss ? (options.bossCooldown ?? boss.interval ?? 4) : null;

  const state = {
    size,
    board,
    frozenCells,
    turn: options.turn === P2 ? P2 : P1,
    magicEnabled,
    heroId,
    energy,
    extraMoves: Math.max(0, Number(options.extraMoves) || 0),
    moveCount: Math.max(0, Number(options.moveCount) || 0),
    undoCount: Math.max(0, Number(options.undoCount) || 0),
    winner: null,
    winLine: null,
    isDraw: false,
    lastMove: null,
    boss,
    bossCooldown,
    bossTriggerCount: 0,
    history: [],
  };

  const initialWin = checkWinner(state);
  if (initialWin) {
    state.winner = initialWin.winner;
    state.winLine = initialWin.line;
  }

  return state;
}

/**
 * 统计剩余可落子空位（不含冰封格）与总空位（含冰封格）
 */
export function countAvailableCells(state) {
  let playable = 0;
  let totalEmpty = 0;
  for (let r = 0; r < state.size; r++) {
    for (let c = 0; c < state.size; c++) {
      const val = state.board[r][c];
      if (val === EMPTY || val === STAR) {
        totalEmpty++;
        if (!isFrozen(state, r, c)) playable++;
      }
    }
  }
  return { playable, totalEmpty };
}

/**
 * 检查是否有一方连成五子（彩虹万能格 RAINBOW 同时计入双方连子，要求连线中至少含 1 颗本方棋子）
 */
export function checkWinner(state, preferredSide = null) {
  const { board, size } = state;
  const sides = preferredSide === P2 ? [P2, P1] : [P1, P2];

  for (const side of sides) {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const cell = board[r][c];
        if (cell !== side && cell !== RAINBOW) continue;

        for (const [dr, dc] of DIRS) {
          const pr = r - dr;
          const pc = c - dc;
          if (inBounds(size, pr, pc)) {
            const prev = board[pr][pc];
            if (prev === side || prev === RAINBOW) continue;
          }

          const line = [];
          let ownCount = 0;
          let nr = r;
          let nc = c;
          while (inBounds(size, nr, nc)) {
            const cur = board[nr][nc];
            if (cur !== side && cur !== RAINBOW) break;
            line.push([nr, nc]);
            if (cur === side) ownCount++;
            nr += dr;
            nc += dc;
          }

          if (line.length >= 5 && ownCount >= 1) {
            return { winner: side, line };
          }
        }
      }
    }
  }

  return null;
}

/**
 * 冰封倒计时推进（每当行动权正式切换时调用）
 */
function tickFrozenCells(frozenCells) {
  const next = {};
  const melted = [];
  for (const [key, entry] of Object.entries(frozenCells || {})) {
    const remaining = (entry?.turnsLeft || 0) - 1;
    if (remaining > 0) {
      next[key] = { ...entry, turnsLeft: remaining };
    } else {
      melted.push(parseCellKey(key));
    }
  }
  return { nextFrozen: next, melted };
}

/**
 * 落子纯状态转移
 */
export function placeStone(state, r, c) {
  if (state.winner || state.isDraw) {
    return { ok: false, reason: 'game_over', message: '本局已经分出胜负啦！', state };
  }
  if (!inBounds(state.size, r, c)) {
    return { ok: false, reason: 'out_of_bounds', message: '落点超出棋盘范围啦！', state };
  }

  const cell = state.board[r][c];
  if (isFrozen(state, r, c)) {
    return {
      ok: false,
      reason: 'frozen',
      message: '这里被寒冰封印了！等冰块融化或用「💥 炸弹破拆」击碎吧！',
      state,
    };
  }
  if (cell === ROCK) {
    return {
      ok: false,
      reason: 'rock',
      message: '这块大岩石挡路啦！换个空位，或者用「💥 炸弹破拆」炸碎它！',
      state,
    };
  }
  if (cell === RAINBOW) {
    return {
      ok: false,
      reason: 'rainbow',
      message: '彩虹万能格已经激活啦！在它旁边落子就能借它连成五子哦！',
      state,
    };
  }
  if (cell !== EMPTY && cell !== STAR) {
    return { ok: false, reason: 'occupied', message: '这个位置已经有棋子啦，换个空点落子吧！', state };
  }

  const side = state.turn;
  const hitStar = cell === STAR;
  const board = cloneBoard(state.board);
  board[r][c] = side;

  const energy = { 1: state.energy[1], 2: state.energy[2] };
  let energyGained = 0;
  if (state.magicEnabled) {
    const rawGain = NORMAL_ENERGY_GAIN + (hitStar ? STAR_ENERGY_BONUS : 0);
    const before = energy[side];
    energy[side] = Math.min(MAX_ENERGY, before + rawGain);
    energyGained = energy[side] - before;
  }

  const history = [...state.history, makeSnapshot(state)];
  const nextMoveCount = state.moveCount + 1;

  // 检查是否使用了闪电双连的第一次落子
  let nextTurn = otherSide(side);
  let nextExtraMoves = state.extraMoves;
  let turnSwitched = true;
  if (nextExtraMoves > 0) {
    nextExtraMoves -= 1;
    nextTurn = side;
    turnSwitched = false;
  }

  let nextFrozen = cloneFrozenCells(state.frozenCells);
  let melted = [];

  // 检查获胜
  const tempState = {
    ...state,
    board,
    frozenCells: nextFrozen,
  };
  const winInfo = checkWinner(tempState, side);

  // 检查是否借彩虹格连成五子
  const usedRainbowWin = Boolean(
    winInfo && winInfo.line.some(([lr, lc]) => state.board[lr][lc] === RAINBOW),
  );

  // 仅在未决胜负且行动权切换时推进冰封倒计时与 Boss 冷却
  let nextBossCooldown = state.bossCooldown;
  if (!winInfo && turnSwitched) {
    const ticked = tickFrozenCells(nextFrozen);
    nextFrozen = ticked.nextFrozen;
    melted = ticked.melted;

    if (state.boss && side === P1 && typeof nextBossCooldown === 'number') {
      nextBossCooldown = Math.max(0, nextBossCooldown - 1);
    }
  }

  // 若未获胜但剩余空位全部被冰封，自动提前融化最早解封的一层以防死局
  let isDraw = false;
  if (!winInfo) {
    const counts = countAvailableCells({ size: state.size, board, frozenCells: nextFrozen });
    if (counts.totalEmpty === 0) {
      isDraw = true;
    } else if (counts.playable === 0 && Object.keys(nextFrozen).length > 0) {
      let minTurns = Infinity;
      for (const entry of Object.values(nextFrozen)) {
        if (entry.turnsLeft < minTurns) minTurns = entry.turnsLeft;
      }
      const forced = {};
      for (const [k, entry] of Object.entries(nextFrozen)) {
        const rem = entry.turnsLeft - minTurns;
        if (rem > 0) forced[k] = { ...entry, turnsLeft: rem };
        else melted.push(parseCellKey(k));
      }
      nextFrozen = forced;
    }
  }

  const nextState = {
    ...state,
    board,
    frozenCells: nextFrozen,
    turn: winInfo ? side : nextTurn,
    energy,
    extraMoves: winInfo ? 0 : nextExtraMoves,
    moveCount: nextMoveCount,
    winner: winInfo ? winInfo.winner : null,
    winLine: winInfo ? winInfo.line : null,
    isDraw,
    lastMove: {
      type: 'place',
      side,
      r,
      c,
      hitStar,
      energyGained,
      usedRainbowWin,
    },
    bossCooldown: nextBossCooldown,
    history,
  };

  return {
    ok: true,
    state: nextState,
    hitStar,
    energyGained,
    melted,
    winInfo,
    usedRainbowWin,
    turnSwitched: !winInfo && turnSwitched,
  };
}

/**
 * 校验某技能目标是否合法
 */
export function canTargetBomb(state, r, c, side = state.turn) {
  if (!inBounds(state.size, r, c)) return false;
  if (isFrozen(state, r, c)) return true;
  const val = state.board[r][c];
  if (val === ROCK) return true;
  if (val === otherSide(side)) return true;
  return false;
}

export function canTargetFreeze(state, r, c) {
  if (!inBounds(state.size, r, c)) return false;
  if (isFrozen(state, r, c)) return false;
  const val = state.board[r][c];
  return val === EMPTY || val === STAR;
}

export function getSwapDestinations(state, r, c, side = state.turn) {
  if (!inBounds(state.size, r, c)) return [];
  if (state.board[r][c] !== side) return [];
  const dests = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (isPlayableCell(state, nr, nc)) {
        dests.push({ r: nr, c: nc });
      }
    }
  }
  return dests;
}

/**
 * 使用 4 大魔法技能：'bomb' / 'freeze' / 'swap' / 'double'
 */
export function useSkill(state, skillId, target = null) {
  if (state.winner || state.isDraw) {
    return { ok: false, reason: 'game_over', message: '本局已经结束啦！', state };
  }
  if (!state.magicEnabled) {
    return { ok: false, reason: 'magic_disabled', message: '当前为经典五子棋模式，未启用魔法技能！', state };
  }

  const skill = SKILLS[skillId];
  if (!skill) {
    return { ok: false, reason: 'unknown_skill', message: '未知的魔法技能！', state };
  }

  const side = state.turn;
  const currentEnergy = state.energy[side] || 0;
  if (currentEnergy < skill.cost) {
    return {
      ok: false,
      reason: 'insufficient_energy',
      message: `魔法能量不足！需要 ${skill.cost}⚡，当前仅有 ${currentEnergy}⚡。多落子或踩中 ⭐ 星格可以快速充能哦！`,
      state,
    };
  }

  const history = [...state.history, makeSnapshot(state)];
  const energy = { 1: state.energy[1], 2: state.energy[2] };

  if (skillId === 'double') {
    if (state.extraMoves > 0) {
      return {
        ok: false,
        reason: 'already_double',
        message: '闪电双连已经激活啦！快连续落两颗棋子吧！',
        state,
      };
    }
    energy[side] = currentEnergy - skill.cost;
    const nextState = {
      ...state,
      energy,
      extraMoves: state.extraMoves + 1,
      lastMove: { type: 'skill', skillId: 'double', side },
      history,
    };
    return { ok: true, state: nextState, effect: { skillId: 'double', side } };
  }

  if (skillId === 'bomb') {
    const r = target?.r;
    const c = target?.c;
    if (!canTargetBomb(state, r, c, side)) {
      return {
        ok: false,
        reason: 'invalid_target',
        message: '请选择一颗对手棋子、岩石障碍或冰封格来破拆！',
        state,
      };
    }

    const board = cloneBoard(state.board);
    const frozenCells = cloneFrozenCells(state.frozenCells);
    const key = cellKey(r, c);
    const wasFrozen = Boolean(frozenCells[key]);
    const prevCell = board[r][c];

    if (wasFrozen) {
      delete frozenCells[key];
    }
    if (prevCell === ROCK || prevCell === otherSide(side)) {
      board[r][c] = EMPTY;
    }

    energy[side] = currentEnergy - skill.cost;
    const nextState = {
      ...state,
      board,
      frozenCells,
      energy,
      lastMove: {
        type: 'skill',
        skillId: 'bomb',
        side,
        r,
        c,
        destroyed: wasFrozen ? 'ice' : prevCell === ROCK ? 'rock' : 'stone',
      },
      history,
    };
    return {
      ok: true,
      state: nextState,
      effect: {
        skillId: 'bomb',
        side,
        r,
        c,
        destroyed: nextState.lastMove.destroyed,
      },
    };
  }

  if (skillId === 'freeze') {
    const r = target?.r;
    const c = target?.c;
    if (!canTargetFreeze(state, r, c)) {
      return {
        ok: false,
        reason: 'invalid_target',
        message: '请选择一个没有棋子且未被冰封的空交叉点进行冰冻封印！',
        state,
      };
    }

    const frozenCells = cloneFrozenCells(state.frozenCells);
    frozenCells[cellKey(r, c)] = {
      turnsLeft: 2,
      owner: side,
      kind: 'seal',
    };
    energy[side] = currentEnergy - skill.cost;

    const nextState = {
      ...state,
      frozenCells,
      energy,
      lastMove: { type: 'skill', skillId: 'freeze', side, r, c, turnsLeft: 2 },
      history,
    };
    return {
      ok: true,
      state: nextState,
      effect: { skillId: 'freeze', side, r, c, turnsLeft: 2 },
    };
  }

  if (skillId === 'swap') {
    const from = target?.from;
    const to = target?.to;
    if (!from || !to || !inBounds(state.size, from.r, from.c) || !inBounds(state.size, to.r, to.c)) {
      return {
        ok: false,
        reason: 'invalid_target',
        message: '乾坤挪移需要指定一颗己方棋子和周围相邻的一个空位！',
        state,
      };
    }
    if (state.board[from.r][from.c] !== side) {
      return {
        ok: false,
        reason: 'invalid_source',
        message: '只能挪移自己的棋子哦！',
        state,
      };
    }
    const dr = Math.abs(to.r - from.r);
    const dc = Math.abs(to.c - from.c);
    if (dr > 1 || dc > 1 || (dr === 0 && dc === 0)) {
      return {
        ok: false,
        reason: 'not_adjacent',
        message: '乾坤挪移只能移动到周围 8 个相邻交叉点！',
        state,
      };
    }
    if (!isPlayableCell(state, to.r, to.c)) {
      return {
        ok: false,
        reason: 'invalid_destination',
        message: '目标位置必须是未冰封的空位！',
        state,
      };
    }

    const board = cloneBoard(state.board);
    const hitStar = board[to.r][to.c] === STAR;
    board[from.r][from.c] = EMPTY;
    board[to.r][to.c] = side;

    energy[side] = currentEnergy - skill.cost;
    let bonusEnergy = 0;
    if (hitStar) {
      const before = energy[side];
      energy[side] = Math.min(MAX_ENERGY, before + STAR_ENERGY_BONUS);
      bonusEnergy = energy[side] - before;
    }

    const tempState = { ...state, board };
    const winInfo = checkWinner(tempState, side);
    const usedRainbowWin = Boolean(
      winInfo && winInfo.line.some(([lr, lc]) => state.board[lr][lc] === RAINBOW),
    );

    const nextState = {
      ...state,
      board,
      energy,
      winner: winInfo ? winInfo.winner : null,
      winLine: winInfo ? winInfo.line : null,
      lastMove: {
        type: 'skill',
        skillId: 'swap',
        side,
        from: { r: from.r, c: from.c },
        to: { r: to.r, c: to.c },
        hitStar,
        bonusEnergy,
        usedRainbowWin,
      },
      history,
    };

    return {
      ok: true,
      state: nextState,
      winInfo,
      usedRainbowWin,
      effect: {
        skillId: 'swap',
        side,
        from: { r: from.r, c: from.c },
        to: { r: to.r, c: to.c },
        hitStar,
      },
    };
  }

  return { ok: false, reason: 'unknown_skill', message: '未知技能', state };
}

/**
 * 悔棋：弹出最近一步状态快照，无损恢复岩石/星格/冰封/能量/Boss 倒计时
 */
export function undoMove(state) {
  if (!state.history || state.history.length === 0) {
    return { ok: false, reason: 'empty_history', state };
  }
  const history = state.history.slice(0, -1);
  const prev = state.history[state.history.length - 1];

  const nextState = {
    ...state,
    board: cloneBoard(prev.board),
    frozenCells: cloneFrozenCells(prev.frozenCells),
    turn: prev.turn,
    energy: { 1: prev.energy[1], 2: prev.energy[2] },
    extraMoves: prev.extraMoves,
    moveCount: prev.moveCount,
    winner: prev.winner,
    winLine: prev.winLine ? prev.winLine.map((p) => p.slice()) : null,
    isDraw: prev.isDraw,
    lastMove: prev.lastMove ? { ...prev.lastMove } : null,
    bossCooldown: prev.bossCooldown,
    bossTriggerCount: prev.bossTriggerCount,
    undoCount: (state.undoCount || 0) + 1,
    history,
  };

  return { ok: true, state: nextState };
}

/**
 * 构造在某空位 (r,c) 沿方向 (dr,dc) 假设落子 side 后的 9 格视窗字符串（index 4 为落点）
 * 'X' = 友方或彩虹, '.' = 可落空位, '#' = 边界/对手/岩石/冰封
 */
function buildLineWindow(state, r, c, dr, dc, side, simulatePlace = true) {
  let str = '';
  let ownBefore = 0;
  for (let offset = -4; offset <= 4; offset++) {
    if (offset === 0 && simulatePlace) {
      str += 'X';
      continue;
    }
    const nr = r + dr * offset;
    const nc = c + dc * offset;
    if (!inBounds(state.size, nr, nc) || isFrozen(state, nr, nc)) {
      str += '#';
      continue;
    }
    const cell = state.board[nr][nc];
    if (cell === side) {
      str += 'X';
      ownBefore++;
    } else if (cell === RAINBOW) {
      str += 'X';
    } else if (cell === EMPTY || cell === STAR) {
      str += '.';
    } else {
      str += '#';
    }
  }
  return { str, ownBefore };
}

/**
 * 检查假设落子在 index 4 后是否构成 5 连（包含 index 4）
 */
function countContiguousAtCenter(str) {
  let left = 0;
  for (let i = 3; i >= 0 && str[i] === 'X'; i--) left++;
  let right = 0;
  for (let i = 5; i <= 8 && str[i] === 'X'; i++) right++;
  return { total: 1 + left + right, left, right };
}

/**
 * 检测在某空点 (r, c) 落子 side 后，沿 4 个方向各自形成的威胁级别
 */
function analyzePlacementAt(state, r, c, side) {
  let wins = false;
  let openFours = 0;
  let rushFours = 0;
  let openThrees = 0;
  let gappedThrees = 0;
  let openTwos = 0;
  const winDirs = [];
  const openFourDirs = [];
  const openThreeDirs = [];

  for (let dIdx = 0; dIdx < DIRS.length; dIdx++) {
    const [dr, dc] = DIRS[dIdx];
    const { str } = buildLineWindow(state, r, c, dr, dc, side, true);
    const { total, left, right } = countContiguousAtCenter(str);

    // 1. 立即五连胜（注意：因为 center 落子是本方实子，ownCount 必然 >= 1）
    if (total >= 5) {
      wins = true;
      winDirs.push(dIdx);
      continue;
    }

    // 2. 落子后形成活四 (.XXXX.) -> 说明落子前这里就是活三或跳活三的致命延展点！
    const startIdx = 4 - left;
    const endIdx = 4 + right;
    const leftOpen = startIdx > 0 && str[startIdx - 1] === '.';
    const rightOpen = endIdx < 8 && str[endIdx + 1] === '.';

    if (total === 4) {
      if (leftOpen && rightOpen) {
        openFours++;
        openFourDirs.push(dIdx);
        // 区分落子前是连三 (_●●●_) 还是跳三 (_●●_●_)
        if (left >= 1 && right >= 1) {
          gappedThrees++;
        }
      } else if (leftOpen || rightOpen) {
        rushFours++;
      }
      continue;
    }

    // 检查落子后形成跳冲四（如 XX.XX / XXX.X），即在 5 格窗口内包含 index 4 且恰好 4 个 X 与 1 个 .
    let formsGappedRushFour = false;
    let formsGappedOpenThree = false;
    for (let s = 0; s <= 4; s++) {
      if (s > 4 || s + 4 < 4) continue;
      const seg = str.slice(s, s + 5);
      let xCnt = 0;
      let dotCnt = 0;
      for (let i = 0; i < 5; i++) {
        if (seg[i] === 'X') xCnt++;
        else if (seg[i] === '.') dotCnt++;
      }
      if (xCnt === 4 && dotCnt === 1) {
        formsGappedRushFour = true;
      }
    }
    if (formsGappedRushFour) {
      rushFours++;
      continue;
    }

    // 3. 落子后形成活三 (.XXX. 且外侧至少有一格空间凑足 5 连) 或跳活三 (.XX.X. / .X.XX.)
    if (total === 3 && leftOpen && rightOpen) {
      const canExpandLeft = startIdx - 2 >= 0 && str[startIdx - 2] === '.';
      const canExpandRight = endIdx + 2 <= 8 && str[endIdx + 2] === '.';
      if (canExpandLeft || canExpandRight) {
        openThrees++;
        openThreeDirs.push(dIdx);
        continue;
      }
    }

    // 检查落子后形成跳活三（6 格窗口 .XX.X. 或 .X.XX. 包含 index 4）
    for (let s = 0; s <= 3; s++) {
      if (s > 4 || s + 5 < 4) continue;
      const seg = str.slice(s, s + 6);
      if (seg === '.XX.X.' || seg === '.X.XX.') {
        formsGappedOpenThree = true;
        break;
      }
    }
    if (formsGappedOpenThree) {
      openThrees++;
      openThreeDirs.push(dIdx);
      continue;
    }

    // 4. 活二（用于发育评分）
    if (total === 2 && leftOpen && rightOpen) {
      const canExpand =
        (startIdx - 2 >= 0 && str[startIdx - 2] === '.') ||
        (endIdx + 2 <= 8 && str[endIdx + 2] === '.');
      if (canExpand) openTwos++;
    }
  }

  return {
    wins,
    openFours,
    rushFours,
    openThrees,
    gappedThrees,
    openTwos,
    winDirs,
    openFourDirs,
    openThreeDirs,
  };
}

/**
 * 精准威胁检测器：识别 attackerSide 当前在棋盘上的全部紧急威胁点！
 * - level === 'four': 冲四 / 活四 / 跳冲四（●●●_●、●●_●●、含彩虹格）——对手下一步落在这些点就立即五连胜！
 * - level === 'three': 活三（_●●●_）与跳活三（_●●_●_）的关键进攻点——对手落在这里就会变成无解活四！
 */
export function detectUrgentThreats(state, attackerSide) {
  const { size, board } = state;
  const threatMap = new Map();

  // 先找出所有已有四连 / 活三的候选空位
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isPlayableCell(state, r, c)) continue;

      // 快速过滤：周围 2 格内没有任何 attackerSide 或 RAINBOW 棋子则不可能是 3/4 威胁点
      let nearbyFriendly = false;
      for (let dr = -2; dr <= 2 && !nearbyFriendly; dr++) {
        for (let dc = -2; dc <= 2 && !nearbyFriendly; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(size, nr, nc)) continue;
          const v = board[nr][nc];
          if (v === attackerSide || v === RAINBOW) nearbyFriendly = true;
        }
      }
      if (!nearbyFriendly) continue;

      const info = analyzePlacementAt(state, r, c, attackerSide);
      if (info.wins) {
        // 判断是活四端点还是普通冲四/跳冲四
        let pattern = 'rush4';
        for (const dIdx of info.winDirs) {
          const [dr, dc] = DIRS[dIdx];
          const { str } = buildLineWindow(state, r, c, dr, dc, attackerSide, false);
          // 落子前若一侧紧贴 XXXX. 则属于活四端点
          if (str.includes('.XXXX.') || str.slice(0, 5) === '.XXXX' || str.slice(4, 9) === 'XXXX.') {
            const { left, right } = countContiguousAtCenter(
              str.slice(0, 4) + 'X' + str.slice(5),
            );
            if ((left === 4 && str[0] === '.') || (right === 4 && str[8] === '.')) {
              pattern = 'open4';
            }
          }
        }
        threatMap.set(cellKey(r, c), {
          r,
          c,
          level: 'four',
          pattern,
          dirs: info.winDirs,
          score: pattern === 'open4' ? 100000 : 80000,
        });
      } else if (info.openFours > 0) {
        const pattern = info.gappedThrees > 0 ? 'gapped3' : 'open3';
        threatMap.set(cellKey(r, c), {
          r,
          c,
          level: 'three',
          pattern,
          dirs: info.openFourDirs,
          score: pattern === 'gapped3' ? 14000 : 12000,
        });
      }
    }
  }

  return Array.from(threatMap.values()).sort((a, b) => b.score - a.score || a.r - b.r || a.c - b.c);
}

/**
 * 统计指定方当前棋盘上具有独立方向的强威胁数量（用于教学第 5 关「双三 / 四三杀」判定）
 */
export function countThreatDirections(state, side) {
  const threats = detectUrgentThreats(state, side);
  const dirSet = new Set();
  for (const t of threats) {
    if (t.level === 'four' || t.level === 'three') {
      for (const d of t.dirs || []) dirSet.add(d);
    }
  }
  return dirSet.size;
}

/**
 * 收集 AI 候选落点（现有棋子 / 彩虹格 2 格邻域内 + 中心点 + 附近星格）
 */
export function getCandidateMoves(state, radius = 2) {
  const { size, board } = state;
  const chosen = new Set();
  let hasAnyStone = false;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const v = board[r][c];
      if (v === P1 || v === P2 || v === RAINBOW) {
        if (v === P1 || v === P2) hasAnyStone = true;
        for (let dr = -radius; dr <= radius; dr++) {
          for (let dc = -radius; dc <= radius; dc++) {
            const nr = r + dr;
            const nc = c + dc;
            if (isPlayableCell(state, nr, nc)) {
              chosen.add(cellKey(nr, nc));
            }
          }
        }
      }
    }
  }

  const center = Math.floor(size / 2);
  if (!hasAnyStone) {
    // 棋盘开局：优先中心及中心周边 2 格内空位（含星格和彩虹格旁）
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nr = center + dr;
        const nc = center + dc;
        if (isPlayableCell(state, nr, nc)) {
          chosen.add(cellKey(nr, nc));
        }
      }
    }
  }

  // 若依然为空（例如极端残局），兜底收集所有可落空位
  if (chosen.size === 0) {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (isPlayableCell(state, r, c)) chosen.add(cellKey(r, c));
      }
    }
  }

  return Array.from(chosen).map(parseCellKey);
}

/**
 * 评估单个空点 (r, c) 对 side 的攻防战术综合分
 */
function scoreCandidateMove(state, r, c, side, difficulty) {
  const opp = otherSide(side);
  const myInfo = analyzePlacementAt(state, r, c, side);
  const oppInfo = analyzePlacementAt(state, r, c, opp);
  const center = (state.size - 1) / 2;
  const centerDist = Math.abs(r - center) + Math.abs(c - center);

  let score = 0;

  // 进攻价值
  if (myInfo.wins) score += 1_000_000;
  if (myInfo.openFours >= 2) score += 160_000;
  else if (myInfo.openFours === 1) score += 95_000;
  if (myInfo.openFours >= 1 && myInfo.rushFours >= 1) score += 80_000;
  if (myInfo.rushFours >= 2) score += 74_000;
  else if (myInfo.rushFours === 1 && myInfo.openThrees >= 1) score += 72_000; // 四三杀（强制进攻）
  else if (myInfo.rushFours === 1) score += 6_500;
  if (myInfo.openThrees >= 2) score += 54_000; // 双三杀（非强制，次于堵对手活三）
  else if (myInfo.openThrees === 1) score += 4_800;
  score += myInfo.openTwos * 480;

  // 防守价值
  const defScale = difficulty === 1 ? 0.85 : 1.0;
  if (oppInfo.wins) score += 450_000;
  if (oppInfo.openFours >= 1) score += Math.round(64_000 * defScale);
  if (oppInfo.rushFours >= 2) score += Math.round(45_000 * defScale);
  else if (oppInfo.rushFours === 1 && oppInfo.openThrees >= 1) score += Math.round(44_000 * defScale);
  else if (oppInfo.rushFours === 1) score += Math.round(3_200 * defScale);
  if (oppInfo.openThrees >= 2) score += Math.round(38_000 * defScale);
  else if (oppInfo.openThrees === 1) score += Math.round(2_400 * defScale);
  score += Math.round(oppInfo.openTwos * 240 * defScale);

  // 特殊地形加成：能量星格 STAR 与 彩虹万能格 RAINBOW 邻近度
  if (state.magicEnabled && state.board[r][c] === STAR) {
    score += 720;
  }

  let adjacentRainbow = 0;
  let adjacentFriendly = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(state.size, nr, nc)) continue;
      const v = state.board[nr][nc];
      if (v === RAINBOW) adjacentRainbow++;
      else if (v === side) adjacentFriendly++;
    }
  }
  score += adjacentRainbow * 1150;
  score += adjacentFriendly * 120;

  // 中心偏好（柔和打破平局）
  score += Math.max(0, 60 - centerDist * 7);

  return { score, myInfo, oppInfo };
}

/**
 * 静态全盘局面评估（供大师难度 2-ply Minimax 叶子节点打分，极速 < 0.05ms）
 */
function evaluateLineForSide(lineStr) {
  let total = 0;
  const len = lineStr.length;
  let i = 0;
  while (i < len) {
    if (lineStr[i] !== 'X') {
      i++;
      continue;
    }
    let j = i;
    while (j < len && lineStr[j] === 'X') j++;
    const run = j - i;
    const leftOpen = i > 0 && lineStr[i - 1] === '.';
    const rightOpen = j < len && lineStr[j] === '.';

    if (run >= 5) {
      total += 500_000;
    } else if (run === 4) {
      if (leftOpen && rightOpen) total += 60_000;
      else if (leftOpen || rightOpen) total += 8_000;
    } else if (run === 3) {
      if (leftOpen && rightOpen) total += 4_200;
      else if (leftOpen || rightOpen) total += 450;
    } else if (run === 2) {
      if (leftOpen && rightOpen) total += 360;
      else if (leftOpen || rightOpen) total += 45;
    }
    i = j;
  }

  // 补充跳四与跳三扫描
  for (let k = 0; k <= len - 5; k++) {
    const s5 = lineStr.slice(k, k + 5);
    if (s5 === 'XX.XX' || s5 === 'XXX.X' || s5 === 'X.XXX') {
      total += 7_200;
    }
  }
  for (let k = 0; k <= len - 6; k++) {
    const s6 = lineStr.slice(k, k + 6);
    if (s6 === '.XX.X.' || s6 === '.X.XX.') {
      total += 3_600;
    }
  }
  return total;
}

function evaluateBoardStatic(state, perspectiveSide) {
  const { size, board } = state;
  const opp = otherSide(perspectiveSide);

  function scoreSide(side) {
    let score = 0;
    const toChar = (r, c) => {
      if (isFrozen(state, r, c)) return '#';
      const v = board[r][c];
      if (v === side || v === RAINBOW) return 'X';
      if (v === EMPTY || v === STAR) return '.';
      return '#';
    };

    // 行
    for (let r = 0; r < size; r++) {
      let s = '';
      for (let c = 0; c < size; c++) s += toChar(r, c);
      score += evaluateLineForSide(s);
    }
    // 列
    for (let c = 0; c < size; c++) {
      let s = '';
      for (let r = 0; r < size; r++) s += toChar(r, c);
      score += evaluateLineForSide(s);
    }
    // 主对角线 (\)
    for (let start = -(size - 5); start <= size - 5; start++) {
      let s = '';
      const r0 = start < 0 ? -start : 0;
      const c0 = start < 0 ? 0 : start;
      for (let r = r0, c = c0; r < size && c < size; r++, c++) s += toChar(r, c);
      if (s.length >= 5) score += evaluateLineForSide(s);
    }
    // 副对角线 (/)
    for (let sum = 4; sum <= 2 * (size - 1) - 4; sum++) {
      let s = '';
      const r0 = Math.max(0, sum - (size - 1));
      const r1 = Math.min(size - 1, sum);
      for (let r = r0; r <= r1; r++) s += toChar(r, sum - r);
      if (s.length >= 5) score += evaluateLineForSide(s);
    }
    return score;
  }

  return scoreSide(perspectiveSide) - scoreSide(opp) * 1.08;
}

/**
 * 智能五子棋 AI 选点（支持难度 1 萌新 / 2 进阶 / 3 大师 2-ply Minimax，响应极快）
 */
export function chooseAiMove(state, difficulty = 2) {
  if (state.winner || state.isDraw) return null;
  const side = state.turn;
  const opp = otherSide(side);
  const diff = difficulty === 1 || difficulty === 3 ? difficulty : 2;

  const candidates = getCandidateMoves(state, 2);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return { r: candidates[0].r, c: candidates[0].c, reason: 'only' };

  const scored = candidates.map((pos) => {
    const evalRes = scoreCandidateMove(state, pos.r, pos.c, side, diff);
    return { ...pos, ...evalRes };
  });

  scored.sort((a, b) => b.score - a.score || a.r - b.r || a.c - b.c);

  // 1. 必胜五连：任何难度立即拿下！
  const winMove = scored.find((m) => m.myInfo.wins);
  if (winMove) {
    return { r: winMove.r, c: winMove.c, reason: 'win5' };
  }

  // 2. 必防冲四 / 跳冲四：任何难度立即堵截！
  const blockFours = scored.filter((m) => m.oppInfo.wins);
  if (blockFours.length > 0) {
    return { r: blockFours[0].r, c: blockFours[0].c, reason: 'block4' };
  }

  // 3. 创造己方无解活四（对手当前无四连）
  const openFourMove = scored.find((m) => m.myInfo.openFours >= 1);
  if (openFourMove) {
    return { r: openFourMove.r, c: openFourMove.c, reason: 'open4' };
  }

  // 4. 己方强制四三杀 / 双冲四（自带冲四先手，可打断对手活三）
  const forcingFork = scored.find(
    (m) =>
      m.myInfo.rushFours >= 2 ||
      (m.myInfo.rushFours >= 1 && m.myInfo.openThrees >= 1),
  );
  if (forcingFork && diff >= 2) {
    return { r: forcingFork.r, c: forcingFork.c, reason: 'fork43' };
  }

  // 5. 防守对手活三 / 跳活三（对手下步即将成无解活四，必须优先于非强制双三）
  const oppOpenThreeBlock = scored.find((m) => m.oppInfo.openFours >= 1);
  if (oppOpenThreeBlock && diff >= 2) {
    return { r: oppOpenThreeBlock.r, c: oppOpenThreeBlock.c, reason: 'block3' };
  }

  // 6. 己方双三绝杀（确认对手无现成活三威胁后发动）
  const doubleThreeFork = scored.find((m) => m.myInfo.openThrees >= 2);
  if (doubleThreeFork && diff >= 2) {
    return { r: doubleThreeFork.r, c: doubleThreeFork.c, reason: 'fork33' };
  }

  // 难度 1（萌新）：直接采用 1-ply 启发式最佳点（保留对活五/堵四/双三/彩虹格的识别，但无深搜）
  if (diff === 1) {
    return { r: scored[0].r, c: scored[0].c, reason: 'heuristic1' };
  }

  // 难度 2（进阶）：直接采用强战术启发式最佳点
  if (diff === 2) {
    return { r: scored[0].r, c: scored[0].c, reason: 'heuristic2' };
  }

  // 难度 3（大师）：对前 K=10 候选点执行 2-ply Alpha-Beta 极小极大搜索
  const topK = scored.slice(0, Math.min(10, scored.length));
  let bestMove = topK[0];
  let bestVal = -Infinity;
  let alpha = -Infinity;

  for (const cand of topK) {
    const simBoard = cloneBoard(state.board);
    simBoard[cand.r][cand.c] = side;
    const afterMy = { ...state, board: simBoard, turn: opp };

    // 生成对手最优前 8 个反击候选
    const oppCands = getCandidateMoves(afterMy, 2);
    const oppScored = oppCands
      .map((op) => ({
        ...op,
        ...scoreCandidateMove(afterMy, op.r, op.c, opp, 3),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(8, oppCands.length));

    let worstReply = Infinity;
    if (oppScored.length === 0) {
      worstReply = evaluateBoardStatic(afterMy, side) + cand.score * 0.08;
    } else {
      for (const reply of oppScored) {
        if (reply.myInfo.wins) {
          worstReply = -900_000;
          break;
        }
        const replyBoard = cloneBoard(simBoard);
        replyBoard[reply.r][reply.c] = opp;
        const leafState = { ...afterMy, board: replyBoard, turn: side };
        let val = evaluateBoardStatic(leafState, side);
        if (state.magicEnabled && state.board[cand.r][cand.c] === STAR) val += 500;
        if (val < worstReply) worstReply = val;
        if (worstReply <= alpha) break; // Alpha 剪枝
      }
    }

    // 轻微融合本地启发式分数以保持彩虹/星格敏锐度
    const totalVal = worstReply + cand.score * 0.05;
    if (totalVal > bestVal) {
      bestVal = totalVal;
      bestMove = cand;
    }
    if (totalVal > alpha) alpha = totalVal;
  }

  return { r: bestMove.r, c: bestMove.c, reason: 'minimax3' };
}

/**
 * 军师提示：为当前行动方推荐最佳落点
 */
export function getAdvisorHint(state) {
  return chooseAiMove(state, 3);
}

/**
 * Boss 大招纯状态转移（完全公平、可反制、绝不破坏已完成的胜局或玩家必胜冲四点！）
 */
export function applyBossPower(state, rng = Math.random) {
  if (!state.boss || state.winner || state.isDraw) {
    return { triggered: false, state };
  }

  const { size, board, boss } = state;
  // 严禁遮挡 P1 的任意一步连五必胜点
  const p1WinningPoints = new Set(
    detectUrgentThreats(state, P1)
      .filter((t) => t.level === 'four')
      .map((t) => cellKey(t.r, t.c)),
  );

  // 优先从活跃区域（距离棋子 1-3 格）挑选纯 EMPTY 格（绝不覆盖棋子、彩虹格、星格或已有冰封格）
  const activePool = [];
  const fallbackPool = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c] !== EMPTY || isFrozen(state, r, c)) continue;
      if (p1WinningPoints.has(cellKey(r, c))) continue;

      let minDist = Infinity;
      for (let rr = 0; rr < size; rr++) {
        for (let cc = 0; cc < size; cc++) {
          if (board[rr][cc] === P1 || board[rr][cc] === P2) {
            const d = Math.max(Math.abs(rr - r), Math.abs(cc - c));
            if (d < minDist) minDist = d;
          }
        }
      }
      if (minDist >= 1 && minDist <= 3) activePool.push({ r, c });
      else fallbackPool.push({ r, c });
    }
  }

  const pool = activePool.length > 0 ? activePool : fallbackPool;
  if (pool.length === 0) {
    return {
      triggered: false,
      state: { ...state, bossCooldown: boss.interval || 4 },
    };
  }

  const rand = typeof rng === 'function' ? rng() : 0;
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rand * pool.length)));
  const chosen = pool[idx];

  const triggerNum = (state.bossTriggerCount || 0) + 1;
  let actionType = 'freeze';
  if (boss.powerType === 'honey_rock') {
    actionType = 'rock';
  } else if (boss.powerType === 'frost_seal') {
    actionType = 'freeze';
  } else if (boss.powerType === 'witch_mix' || boss.powerType === 'dragon_mix') {
    actionType = triggerNum % 2 === 1 ? 'freeze' : 'rock';
  }

  const nextBoard = cloneBoard(board);
  const nextFrozen = cloneFrozenCells(state.frozenCells);
  let bonusStar = null;

  if (actionType === 'rock') {
    nextBoard[chosen.r][chosen.c] = ROCK;
  } else {
    nextFrozen[cellKey(chosen.r, chosen.c)] = {
      turnsLeft: 2,
      owner: P2,
      kind: 'boss',
    };
  }

  // 星河机甲龙大招额外掉落 1 颗能量星格，鼓励玩家用魔法技能反击！
  if (boss.powerType === 'dragon_mix') {
    let starCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (nextBoard[r][c] === STAR) starCount++;
      }
    }
    if (starCount < 2) {
      const starSpot = pool.find((p) => p.r !== chosen.r || p.c !== chosen.c);
      if (starSpot && nextBoard[starSpot.r][starSpot.c] === EMPTY && !nextFrozen[cellKey(starSpot.r, starSpot.c)]) {
        nextBoard[starSpot.r][starSpot.c] = STAR;
        bonusStar = starSpot;
      }
    }
  }

  const nextState = {
    ...state,
    board: nextBoard,
    frozenCells: nextFrozen,
    bossCooldown: boss.interval || 4,
    bossTriggerCount: triggerNum,
  };

  return {
    triggered: true,
    actionType,
    target: chosen,
    bonusStar,
    state: nextState,
  };
}

/**
 * 闯关星级评价（1~3 星）
 */
export function calculateStars(moves, undoUsed = 0) {
  const m = Math.max(1, Number(moves) || 1);
  const u = Math.max(0, Number(undoUsed) || 0);
  if (u === 0 && m <= 16) return 3;
  if (u <= 2 && m <= 28) return 2;
  return 1;
}

/**
 * 清洗并规范化 localStorage 存档数据
 */
export function sanitizeProgress(raw) {
  const defaults = {
    adventureStars: {},
    lessonsDone: [],
    heroId: 'fox',
    battleWins: 0,
    battleLosses: 0,
    threatHints: true,
    muted: false,
  };

  if (!raw || typeof raw !== 'object') return defaults;

  const adventureStars = {};
  if (raw.adventureStars && typeof raw.adventureStars === 'object') {
    for (const [k, v] of Object.entries(raw.adventureStars)) {
      const id = Number(k);
      const stars = Math.floor(Number(v));
      if (Number.isInteger(id) && id >= 1 && id <= 12 && stars >= 1 && stars <= 3) {
        adventureStars[String(id)] = stars;
      }
    }
  }

  const lessonSet = new Set();
  if (Array.isArray(raw.lessonsDone)) {
    for (const item of raw.lessonsDone) {
      const id = Number(item);
      if (Number.isInteger(id) && id >= 1 && id <= 6) {
        lessonSet.add(id);
      }
    }
  }

  return {
    adventureStars,
    lessonsDone: Array.from(lessonSet).sort((a, b) => a - b),
    heroId: HEROES[raw.heroId] ? raw.heroId : 'fox',
    battleWins: Math.max(0, Math.floor(Number(raw.battleWins) || 0)),
    battleLosses: Math.max(0, Math.floor(Number(raw.battleLosses) || 0)),
    threatHints: raw.threatHints === undefined ? true : Boolean(raw.threatHints),
    muted: Boolean(raw.muted),
  };
}
