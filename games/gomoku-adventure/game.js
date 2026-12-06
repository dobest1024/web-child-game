// 萌宠魔法五子棋 (gomoku-adventure) — 60fps 奇幻世界画布渲染、萌宠矢量棋子、魔法特效与完整交互控制

import {
  EMPTY,
  P1,
  P2,
  ROCK,
  RAINBOW,
  STAR,
  MAX_ENERGY,
  HEROES,
  HERO_LIST,
  SKILLS,
  SKILL_LIST,
  cellKey,
  isFrozen,
  isPlayableCell,
  placeStone,
  useSkill,
  undoMove,
  canTargetBomb,
  canTargetFreeze,
  getSwapDestinations,
  detectUrgentThreats,
  chooseAiMove,
  getAdvisorHint,
  applyBossPower,
  calculateStars,
  sanitizeProgress,
} from './engine.js';

import {
  ADVENTURE_WORLDS,
  WORLD_BY_ID,
  ADVENTURE_STAGES,
  getStageById,
  createStageState,
  LESSONS,
  createLessonState,
  evaluateLessonGoal,
  BATTLE_MODES,
  createBattleState,
} from './levels.js';

import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:gomoku-adventure';
const COL_LABELS = 'ABCDEFGHIJKLM';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeProgress(null);
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return sanitizeProgress(null);
  }
}

function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // 忽略无痕模式或存储满异常
  }
}

// ==================== 全局运行状态 ====================
const progress = loadProgress();
sound.setMuted(progress.muted);

const app = {
  mode: 'adventure', // 'adventure' | 'lesson' | 'battle'
  stageId: 1,
  lessonId: 1,
  battleConfig: {
    ruleset: 'magic', // 'magic' | 'classic'
    opponent: 'ai',   // 'ai' | 'pvp'
    difficulty: 2,    // 1 | 2 | 3
    size: 11,         // 11 | 13
  },
  heroId: progress.heroId,
  threatHints: progress.threatHints,
  state: null,
  lessonSolved: false,

  // 技能瞄准状态
  activeSkill: null, // null | 'bomb' | 'freeze' | 'swap'
  swapSource: null,  // null | { r, c }

  // 交互反馈状态
  hoverCell: null,
  cursor: { r: 4, c: 4 },
  keyboardActive: false,
  hintMarker: null,  // { r, c, label, expiresAt }
  wrongFlash: null,  // { r, c, expiresAt }
  placeAnims: [],    // [{ r, c, start }]
  particles: [],
  floatingTexts: [],
  starField: [],

  // AI 计时与并发防重入令牌
  aiThinking: false,
  aiTimerId: null,
  sessionToken: 0,
  lastSpokenText: '',
  lastThreatAlertMove: -1,
};

// 预先生成星际世界背景星星坐标（确定性分布）
for (let i = 0; i < 42; i++) {
  app.starField.push({
    x: ((i * 73 + 17) % 100) / 100,
    y: ((i * 41 + 29) % 100) / 100,
    r: 1 + (i % 3) * 0.7,
    phase: i * 0.6,
  });
}

// ==================== DOM 引用 ====================
const el = {
  body: document.body,
  starsBadge: document.getElementById('stars-badge'),
  lessonBadgeTop: document.getElementById('lesson-badge-top'),
  btnThreat: document.getElementById('btn-threat'),
  btnSpeak: document.getElementById('btn-speak'),
  btnMute: document.getElementById('btn-mute'),

  modeTabs: document.querySelectorAll('.mode-tab'),
  turnPill: document.getElementById('turn-pill'),
  turnEmoji: document.getElementById('turn-emoji'),
  turnText: document.getElementById('turn-text'),
  bossBadge: document.getElementById('boss-badge'),
  stagePill: document.getElementById('stage-pill'),

  canvas: document.getElementById('board-canvas'),
  magicDock: document.getElementById('magic-dock'),
  energyText: document.getElementById('energy-text'),
  energyOwnerTag: document.getElementById('energy-owner-tag'),
  energyOrbs: document.getElementById('energy-orbs'),
  btnCancelSkill: document.getElementById('btn-cancel-skill'),
  skillGrid: document.getElementById('skill-grid'),

  btnUndo: document.getElementById('btn-undo'),
  btnHint: document.getElementById('btn-hint'),
  btnRestart: document.getElementById('btn-restart'),

  statusBanner: document.getElementById('status-banner'),

  adventurePanel: document.getElementById('adventure-panel'),
  adventureHeroList: document.getElementById('adventure-hero-list'),
  worldStageList: document.getElementById('world-stage-list'),
  briefWorldTag: document.getElementById('brief-world-tag'),
  briefTitle: document.getElementById('brief-title'),
  briefTip: document.getElementById('brief-tip'),
  briefBossBox: document.getElementById('brief-boss-box'),
  briefBossEmoji: document.getElementById('brief-boss-emoji'),
  briefBossName: document.getElementById('brief-boss-name'),
  briefBossDesc: document.getElementById('brief-boss-desc'),

  lessonPanel: document.getElementById('lesson-panel'),
  lessonGrid: document.getElementById('lesson-grid'),
  lessonTag: document.getElementById('lesson-tag'),
  lessonTitle: document.getElementById('lesson-title'),
  lessonPrompt: document.getElementById('lesson-prompt'),
  lessonExplain: document.getElementById('lesson-explain'),
  lessonExplainText: document.getElementById('lesson-explain-text'),
  btnNextLesson: document.getElementById('btn-next-lesson'),
  btnLessonToAdv: document.getElementById('btn-lesson-to-adv'),

  battlePanel: document.getElementById('battle-panel'),
  battleRecord: document.getElementById('battle-record'),
  battleDiffBlock: document.getElementById('battle-diff-block'),
  battleHeroList: document.getElementById('battle-hero-list'),
  fighterP1: document.getElementById('fighter-p1'),
  fighterP2: document.getElementById('fighter-p2'),
  p1Avatar: document.getElementById('p1-avatar'),
  p2Avatar: document.getElementById('p2-avatar'),
  p1Label: document.getElementById('p1-label'),
  p2Label: document.getElementById('p2-label'),
  p1EnergySub: document.getElementById('p1-energy-sub'),
  p2EnergySub: document.getElementById('p2-energy-sub'),

  resultModal: document.getElementById('result-modal'),
  modalEmblem: document.getElementById('modal-emblem'),
  modalStars: document.getElementById('modal-stars'),
  modalTitle: document.getElementById('modal-title'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  modalStats: document.getElementById('modal-stats'),
  btnModalNext: document.getElementById('btn-modal-next'),
  btnModalAgain: document.getElementById('btn-modal-again'),
  btnModalClose: document.getElementById('btn-modal-close'),
};

const ctx = el.canvas.getContext('2d');

// ==================== 辅助工具 ====================
function currentWorldId() {
  if (app.mode === 'adventure') {
    return getStageById(app.stageId).worldId;
  }
  if (app.mode === 'lesson') {
    const lesson = LESSONS.find((l) => l.id === app.lessonId) || LESSONS[0];
    return lesson.worldId || 'forest';
  }
  return app.battleConfig.ruleset === 'magic' ? 'rainbow' : 'forest';
}

function currentWorld() {
  return WORLD_BY_ID[currentWorldId()] || ADVENTURE_WORLDS[0];
}

function currentOpponentInfo() {
  if (app.mode === 'adventure') {
    return getStageById(app.stageId).opponent;
  }
  if (app.mode === 'lesson') {
    return { name: '课堂陪练', emoji: '🦉', color: '#2563eb' };
  }
  if (app.battleConfig.opponent === 'pvp') {
    return { name: '蓝·企鹅队', emoji: '🐧', color: '#2563eb' };
  }
  const diffLabel = app.battleConfig.difficulty === 1 ? '萌新' : app.battleConfig.difficulty === 3 ? '大师' : '进阶';
  return { name: `电脑·${diffLabel}`, emoji: '🤖', color: '#2563eb' };
}

function isAiControlledTurn() {
  if (!app.state || app.state.winner || app.state.isDraw) return false;
  if (app.mode === 'adventure') return app.state.turn === P2;
  if (app.mode === 'battle' && app.battleConfig.opponent === 'ai') return app.state.turn === P2;
  return false;
}

function clearPendingAi() {
  if (app.aiTimerId) {
    clearTimeout(app.aiTimerId);
    app.aiTimerId = null;
  }
  app.aiThinking = false;
  app.sessionToken++;
}

function setBanner(text, tone = 'normal') {
  el.statusBanner.textContent = text;
  el.statusBanner.className = 'status-banner';
  if (tone !== 'normal') el.statusBanner.classList.add(tone);
  app.lastSpokenText = text;
}

function hideModal() {
  el.resultModal.hidden = true;
}

function showModal({ emblem, stars = 0, title, subtitle, stats = [], showNext = false }) {
  el.modalEmblem.textContent = emblem;
  if (stars > 0) {
    el.modalStars.hidden = false;
    el.modalStars.textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  } else {
    el.modalStars.hidden = true;
  }
  el.modalTitle.textContent = title;
  el.modalSubtitle.textContent = subtitle;
  el.modalStats.innerHTML = stats
    .map((s) => `<span class="modal-stat-chip">${s}</span>`)
    .join('');
  el.btnModalNext.hidden = !showNext;
  el.resultModal.hidden = false;
}

function cancelSkillAim() {
  app.activeSkill = null;
  app.swapSource = null;
}

// ==================== 粒子与浮字动画 ====================
function getBoardMetrics() {
  const rect = el.canvas.getBoundingClientRect();
  const cssSize = Math.max(240, Math.round(rect.width || 600));
  const size = app.state ? app.state.size : 11;
  const pad = Math.round(cssSize * (size >= 13 ? 0.068 : 0.075));
  const gridSpan = cssSize - pad * 2;
  const cell = gridSpan / (size - 1);
  return { cssSize, size, pad, gridSpan, cell };
}

function cellToCanvas(r, c, m = getBoardMetrics()) {
  return {
    x: m.pad + c * m.cell,
    y: m.pad + r * m.cell,
  };
}

function addParticles(r, c, { count = 16, colors = ['#f59e0b', '#ef4444'], speed = 130, size = 5, shape = 'circle', life = 0.65 }) {
  if (prefersReducedMotion()) return;
  const m = getBoardMetrics();
  const { x, y } = cellToCanvas(r, c, m);
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const spd = speed * (0.45 + Math.random() * 0.75);
    app.particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      color: colors[i % colors.length],
      size: size * (0.7 + Math.random() * 0.7),
      shape,
      life,
      maxLife: life,
      gravity: shape === 'confetti' ? 140 : 60,
    });
  }
}

function addFloatingText(r, c, text, color = '#d97706') {
  if (prefersReducedMotion()) return;
  const m = getBoardMetrics();
  const { x, y } = cellToCanvas(r, c, m);
  app.floatingTexts.push({
    x,
    y: y - 8,
    text,
    color,
    life: 1.05,
    maxLife: 1.05,
  });
}

function spawnVictoryConfetti() {
  if (prefersReducedMotion()) return;
  const m = getBoardMetrics();
  const colors = ['#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899'];
  for (let i = 0; i < 48; i++) {
    app.particles.push({
      x: m.cssSize * (0.15 + Math.random() * 0.7),
      y: m.cssSize * (0.15 + Math.random() * 0.35),
      vx: (Math.random() - 0.5) * 220,
      vy: -90 - Math.random() * 140,
      color: colors[i % colors.length],
      size: 4 + Math.random() * 4,
      shape: 'confetti',
      life: 1.35 + Math.random() * 0.5,
      maxLife: 1.85,
      gravity: 210,
    });
  }
}

// ==================== 模式启动与切换 ====================
function startAdventureStage(stageId, speakIntro = false) {
  clearPendingAi();
  hideModal();
  cancelSkillAim();
  app.mode = 'adventure';
  app.lessonSolved = false;
  app.stageId = getStageById(stageId).id;
  const stage = getStageById(app.stageId);
  app.state = createStageState(stage, app.heroId);
  const mid = Math.floor(stage.size / 2);
  app.cursor = { r: mid, c: mid };
  app.hintMarker = null;
  app.wrongFlash = null;
  app.placeAnims = [];
  app.lastThreatAlertMove = -1;

  setBanner(
    stage.boss
      ? `Boss 战开启！迎战 ${stage.boss.emoji} ${stage.boss.name}：${stage.tip}`
      : `第 ${stage.id} 关「${stage.name}」开始！${stage.tip}`,
    stage.boss ? 'magic' : 'normal',
  );
  if (speakIntro) {
    sound.speak('adventure_start');
  }
  syncUi();
}

function startLesson(lessonId) {
  clearPendingAi();
  hideModal();
  cancelSkillAim();
  app.mode = 'lesson';
  app.lessonSolved = false;
  const lesson = LESSONS.find((l) => l.id === Number(lessonId)) || LESSONS[0];
  app.lessonId = lesson.id;
  app.state = createLessonState(lesson, app.heroId);
  const mid = Math.floor(app.state.size / 2);
  app.cursor = { r: mid, c: mid };
  app.hintMarker = null;
  app.wrongFlash = null;
  app.placeAnims = [];
  app.lastThreatAlertMove = -1;
  el.lessonExplain.hidden = true;

  setBanner(`${lesson.badge}：${lesson.prompt}`, lesson.setup.magicEnabled ? 'magic' : 'normal');
  syncUi();
}

function startBattle() {
  clearPendingAi();
  hideModal();
  cancelSkillAim();
  app.mode = 'battle';
  app.lessonSolved = false;
  app.state = createBattleState({
    ruleset: app.battleConfig.ruleset,
    size: app.battleConfig.size,
    heroId: app.heroId,
  });
  const mid = Math.floor(app.state.size / 2);
  app.cursor = { r: mid, c: mid };
  app.hintMarker = null;
  app.wrongFlash = null;
  app.placeAnims = [];
  app.lastThreatAlertMove = -1;

  const modeMeta = BATTLE_MODES[app.battleConfig.ruleset];
  const oppText = app.battleConfig.opponent === 'pvp' ? '双人同屏亲子对战' : '人机策略对战';
  setBanner(`${modeMeta.name} · ${oppText}开始！${modeMeta.desc}`, app.battleConfig.ruleset === 'magic' ? 'magic' : 'normal');
  syncUi();
}

function restartCurrent() {
  if (app.mode === 'adventure') startAdventureStage(app.stageId);
  else if (app.mode === 'lesson') startLesson(app.lessonId);
  else startBattle();
}

// ==================== 核心操作：落子 / 技能 / 教学 / AI / Boss ====================
function handleCellAction(r, c) {
  if (!app.state || app.aiThinking) return;
  if (app.state.winner || app.state.isDraw) return;
  if (app.mode === 'lesson' && app.lessonSolved) return;
  if (isAiControlledTurn()) return;

  app.cursor = { r, c };

  // 1. 若处于技能瞄准状态，先处理技能目标
  if (app.activeSkill) {
    handleSkillCellClick(r, c);
    return;
  }

  // 2. 普通落子
  const res = placeStone(app.state, r, c);
  if (!res.ok) {
    sound.playWrong();
    app.wrongFlash = { r, c, expiresAt: performance.now() + 550 };
    setBanner(res.message, 'danger');
    return;
  }

  // 3. 互动教学模式单独校验过关目标
  if (app.mode === 'lesson') {
    handleLessonPlacement(r, c, res);
    return;
  }

  // 4. 冒险 / 对战模式正式落子
  app.state = res.state;
  app.hintMarker = null;
  app.placeAnims.push({ r, c, start: performance.now() });
  sound.playStone(res.state.lastMove.side);

  if (res.hitStar) {
    sound.playStarBonus();
    addParticles(r, c, {
      count: 16,
      colors: ['#facc15', '#fb923c', '#fde047'],
      speed: 140,
      size: 5,
    });
    addFloatingText(r, c, `+${res.energyGained}⚡ 星格充能!`, '#d97706');
  }

  if (res.winInfo) {
    handleMatchEnd(res.winInfo, res.usedRainbowWin);
    return;
  }
  if (app.state.isDraw) {
    handleDraw();
    return;
  }

  if (app.state.extraMoves === 0 && !res.turnSwitched) {
    // 刚完成双连的第 1 步（实际上 placeStone 里 extraMoves 已减为 0 但 turn 未切换）
    setBanner('⚡ 闪电双连第 1 子已落下！快继续落下第 2 颗棋子！', 'magic');
    syncUi();
    return;
  }

  // 若还在同一回合（闪电双连）
  if (!res.turnSwitched) {
    setBanner('⚡ 闪电双连生效中！请继续落下一颗棋子！', 'magic');
    syncUi();
    return;
  }

  // 检查是否需要给人类玩家提示对手威胁（2P 或人机）
  if (isAiControlledTurn()) {
    const opp = currentOpponentInfo();
    setBanner(`${opp.emoji} ${opp.name} 正在观察棋局...`);
    syncUi();
    scheduleAiTurn();
  } else {
    const nextName = app.state.turn === P1 ? HEROES[app.heroId].name : currentOpponentInfo().name;
    setBanner(
      res.hitStar
        ? `踩中能量星格获得 +${res.energyGained}⚡！现在轮到 ${nextName} 落子！`
        : `漂亮的一步！现在轮到 ${nextName} 落子！`,
    );
    syncUi();
  }
}

function handleLessonPlacement(r, c, res) {
  const lesson = LESSONS.find((l) => l.id === app.lessonId) || LESSONS[0];
  const evalRes = evaluateLessonGoal(lesson, res.state);

  if (evalRes.passed) {
    app.state = res.state;
    app.lessonSolved = true;
    app.hintMarker = null;
    app.placeAnims.push({ r, c, start: performance.now() });
    sound.playStone(P1);
    sound.playWin();
    spawnVictoryConfetti();

    if (!progress.lessonsDone.includes(lesson.id)) {
      progress.lessonsDone = [...progress.lessonsDone, lesson.id].sort((a, b) => a - b);
      saveProgress(progress);
    }

    el.lessonExplainText.textContent = lesson.explain;
    el.lessonExplain.hidden = false;
    el.btnNextLesson.hidden = lesson.id >= LESSONS.length;

    const msg = res.usedRainbowWin
      ? `🌈 ${evalRes.reason} 完美借用彩虹万能格逆转获胜！`
      : `🎉 ${evalRes.reason}`;
    setBanner(msg, 'success');
    sound.speak(res.usedRainbowWin ? 'rainbow_bonus' : 'lesson_pass');
    syncUi();
    return;
  }

  // 教学走错：温情提示并立即回到落子前状态，让小朋友无负担马上再试！
  sound.playWrong();
  app.wrongFlash = { r, c, expiresAt: performance.now() + 700 };
  setBanner(`${evalRes.reason}（可点「💡 军师提示」查看发光黄金落点！）`, 'danger');
  syncUi();
}

function handleSkillButtonClick(skillId) {
  if (!app.state || app.aiThinking || app.state.winner || app.state.isDraw) return;
  if (app.mode === 'lesson' && app.lessonSolved) return;
  if (isAiControlledTurn()) return;
  if (!app.state.magicEnabled) return;

  const skill = SKILLS[skillId];
  if (!skill) return;

  // 再次点击当前瞄准中的技能 -> 取消瞄准
  if (app.activeSkill === skillId) {
    cancelSkillAim();
    setBanner('已取消技能瞄准，继续点击棋盘落子吧！');
    syncUi();
    return;
  }

  const side = app.state.turn;
  const energy = app.state.energy[side] || 0;
  if (energy < skill.cost) {
    sound.playWrong();
    setBanner(`魔法能量不足！${skill.name} 需要 ${skill.cost}⚡，当前仅有 ${energy}⚡。踩 ⭐ 星格可快速充能！`, 'danger');
    return;
  }

  // 闪电双连无需选格，直接施放！
  if (skillId === 'double') {
    const res = useSkill(app.state, 'double');
    if (!res.ok) {
      sound.playWrong();
      setBanner(res.message, 'danger');
      return;
    }
    app.state = res.state;
    cancelSkillAim();
    sound.playDouble();
    const mid = Math.floor(app.state.size / 2);
    addParticles(mid, mid, {
      count: 24,
      colors: ['#fde047', '#f59e0b', '#38bdf8'],
      speed: 220,
      size: 5,
    });
    addFloatingText(mid, mid, '⚡ 闪电双连！', '#eab308');
    setBanner('⚡ 闪电双连发动成功！本回合你可以连续落下 2 颗棋子！', 'magic');
    sound.speak('skill_double');
    syncUi();
    return;
  }

  // 进入棋盘选点瞄准
  app.activeSkill = skillId;
  app.swapSource = null;
  sound.playHint();
  setBanner(`${skill.icon} ${skill.name}已就绪：${skill.hint}`, 'magic');
  syncUi();
}

function handleSkillCellClick(r, c) {
  const skillId = app.activeSkill;
  const side = app.state.turn;

  if (skillId === 'swap') {
    // Step 1: 选己方棋子
    if (!app.swapSource) {
      if (app.state.board[r][c] !== side) {
        sound.playWrong();
        app.wrongFlash = { r, c, expiresAt: performance.now() + 500 };
        setBanner('请先点击一颗你自己的棋子，再选择它周围 8 个方向的空位！', 'danger');
        return;
      }
      const dests = getSwapDestinations(app.state, r, c, side);
      if (dests.length === 0) {
        sound.playWrong();
        setBanner('这颗棋子周围没有空位可以挪移，换一颗试试吧！', 'danger');
        return;
      }
      app.swapSource = { r, c };
      sound.playHint();
      setBanner('已选中棋子！现在点击周围发光的绿色空位完成「🔄 乾坤挪移」！（点原棋子可重选）', 'magic');
      syncUi();
      return;
    }

    // 点同一颗己方棋子 -> 取消重选；点另一颗己方棋子 -> 切换源棋子
    if (app.swapSource.r === r && app.swapSource.c === c) {
      app.swapSource = null;
      setBanner('已取消选中，请重新选择一颗己方棋子进行挪移！', 'magic');
      syncUi();
      return;
    }
    if (app.state.board[r][c] === side) {
      const dests = getSwapDestinations(app.state, r, c, side);
      if (dests.length > 0) {
        app.swapSource = { r, c };
        sound.playHint();
        setBanner('已切换选中棋子！现在点击它周围发光的空位完成挪移！', 'magic');
        syncUi();
        return;
      }
    }

    const res = useSkill(app.state, 'swap', { from: app.swapSource, to: { r, c } });
    if (!res.ok) {
      sound.playWrong();
      app.wrongFlash = { r, c, expiresAt: performance.now() + 500 };
      setBanner(res.message, 'danger');
      return;
    }

    app.state = res.state;
    const fromPos = app.swapSource;
    cancelSkillAim();
    app.hintMarker = null;
    app.placeAnims.push({ r, c, start: performance.now() });
    sound.playSwap();
    addParticles(fromPos.r, fromPos.c, { count: 12, colors: ['#a855f7', '#e879f9'], speed: 110, size: 4 });
    addParticles(r, c, { count: 16, colors: ['#a855f7', '#38bdf8', '#fde047'], speed: 140, size: 5 });
    addFloatingText(r, c, '🔄 乾坤挪移!', '#9333ea');
    sound.speak('skill_swap');

    if (res.winInfo) {
      handleMatchEnd(res.winInfo, res.usedRainbowWin);
      return;
    }

    setBanner('🔄 乾坤挪移完成！本回合你还可以继续落下一颗棋子！', 'magic');
    syncUi();
    return;
  }

  // bomb 或 freeze 单目标技能
  const res = useSkill(app.state, skillId, { r, c });
  if (!res.ok) {
    sound.playWrong();
    app.wrongFlash = { r, c, expiresAt: performance.now() + 500 };
    setBanner(res.message, 'danger');
    return;
  }

  app.state = res.state;
  cancelSkillAim();
  app.hintMarker = null;

  if (skillId === 'bomb') {
    sound.playBomb();
    addParticles(r, c, {
      count: 24,
      colors: ['#ef4444', '#f97316', '#facc15', '#78716c'],
      speed: 175,
      size: 6,
    });
    addFloatingText(r, c, '💥 砰!', '#dc2626');
    sound.speak('skill_bomb');

    if (app.mode === 'lesson' && app.lessonId === 6) {
      setBanner('💥 太棒啦！大岩石已被炸成空位！现在点击正中空位落子，借彩虹格 🌈 一招连五！', 'magic');
    } else {
      setBanner('💥 魔法炸弹破拆成功！现在可以继续落下一颗棋子！', 'magic');
    }
  } else if (skillId === 'freeze') {
    sound.playFreeze();
    addParticles(r, c, {
      count: 20,
      colors: ['#38bdf8', '#bae6fd', '#ffffff', '#0284c7'],
      speed: 135,
      size: 5,
    });
    addFloatingText(r, c, '❄️ 封印 2 回合', '#0284c7');
    sound.speak('skill_freeze');
    setBanner('❄️ 冰雪封印成功！该空位已冰封 2 回合，现在可以继续落下一颗棋子！', 'magic');
  }

  syncUi();
}

function scheduleAiTurn() {
  const token = ++app.sessionToken;
  app.aiThinking = true;

  app.aiTimerId = setTimeout(() => {
    if (token !== app.sessionToken) return;
    app.aiTimerId = null;

    if (!app.state || app.state.winner || app.state.isDraw || !isAiControlledTurn()) {
      app.aiThinking = false;
      syncUi();
      return;
    }

    const diff = app.mode === 'adventure'
      ? getStageById(app.stageId).difficulty
      : app.battleConfig.difficulty;

    const aiMove = chooseAiMove(app.state, diff);
    if (!aiMove) {
      app.aiThinking = false;
      handleDraw();
      return;
    }

    const res = placeStone(app.state, aiMove.r, aiMove.c);
    app.aiThinking = false;
    if (!res.ok) {
      syncUi();
      return;
    }

    app.state = res.state;
    app.placeAnims.push({ r: aiMove.r, c: aiMove.c, start: performance.now() });
    sound.playStone(P2);

    if (res.hitStar) {
      addParticles(aiMove.r, aiMove.c, { count: 12, colors: ['#38bdf8', '#facc15'], speed: 120, size: 4 });
    }

    if (res.winInfo) {
      handleMatchEnd(res.winInfo, res.usedRainbowWin);
      return;
    }
    if (app.state.isDraw) {
      handleDraw();
      return;
    }

    // 检查是否触发 Boss 大招！
    if (app.mode === 'adventure' && app.state.boss && app.state.bossCooldown === 0) {
      triggerBossAbility(token);
      return;
    }

    announceTurnAndThreats();
    syncUi();
  }, 310);
}

function triggerBossAbility(token) {
  app.aiThinking = true;
  app.aiTimerId = setTimeout(() => {
    if (token !== app.sessionToken) return;
    app.aiTimerId = null;
    app.aiThinking = false;

    const bossRes = applyBossPower(app.state);
    app.state = bossRes.state;
    if (bossRes.triggered) {
      const boss = app.state.boss;
      sound.playBossPower();
      const { r, c } = bossRes.target;
      if (bossRes.actionType === 'rock') {
        addParticles(r, c, { count: 22, colors: ['#d97706', '#92400e', '#fde68a'], speed: 150, size: 6 });
        addFloatingText(r, c, `${boss.emoji} 投放障碍!`, '#b45309');
      } else {
        addParticles(r, c, { count: 22, colors: ['#38bdf8', '#e0f2fe', '#0284c7'], speed: 145, size: 5 });
        addFloatingText(r, c, `${boss.emoji} 寒冰封印!`, '#0284c7');
      }
      if (bossRes.bonusStar) {
        addFloatingText(bossRes.bonusStar.r, bossRes.bonusStar.c, '⭐ 星格掉落!', '#d97706');
      }
      setBanner(
        `${boss.emoji} ${boss.name} 发动「${boss.powerName}」！${boss.speech}（可用 💥 炸弹破拆化解）`,
        'magic',
      );
      sound.speak('boss_warning');
    } else {
      announceTurnAndThreats();
    }
    syncUi();
  }, 280);
}

function announceTurnAndThreats() {
  const oppFours = detectUrgentThreats(app.state, P2).filter((t) => t.level === 'four');
  const oppThrees = detectUrgentThreats(app.state, P2).filter((t) => t.level === 'three');

  if (oppFours.length > 0) {
    setBanner('⚠️ 警报！对手已经四连（冲四）啦！快看红色警报圈，抢先堵住它或用技能反制！', 'danger');
    if (app.lastThreatAlertMove !== app.state.moveCount) {
      app.lastThreatAlertMove = app.state.moveCount;
      sound.playThreatAlert();
      sound.speak('threat_warning');
    }
    return;
  }
  if (oppThrees.length > 0 && app.threatHints) {
    setBanner('👀 注意观察！对手形成了「活三 / 跳三」威胁（橙色预警圈），可以及时拦截或强攻！', 'normal');
    return;
  }

  const hero = HEROES[app.heroId];
  setBanner(`轮到 ${hero.emoji} ${hero.name} 出手！观察连线与特殊格子，连成五子赢下胜利吧！`);
}

function handleMatchEnd(winInfo, usedRainbowWin) {
  clearPendingAi();
  cancelSkillAim();
  const winner = winInfo.winner;
  const hero = HEROES[app.heroId];
  const opp = currentOpponentInfo();
  const p1Moves = Math.ceil(app.state.moveCount / 2);

  if (app.mode === 'adventure') {
    const stage = getStageById(app.stageId);
    if (winner === P1) {
      const stars = calculateStars(p1Moves, app.state.undoCount);
      const prevStars = progress.adventureStars[String(stage.id)] || 0;
      if (stars > prevStars) {
        progress.adventureStars[String(stage.id)] = stars;
        saveProgress(progress);
      }
      sound.playWin();
      spawnVictoryConfetti();
      sound.speak(usedRainbowWin ? 'rainbow_bonus' : 'win');

      const stats = [`落子 ${p1Moves} 步`, `悔棋 ${app.state.undoCount} 次`];
      if (usedRainbowWin) stats.push('🌈 彩虹连五绝杀');
      if (stage.boss) stats.push(`👑 击败 ${stage.boss.name}`);

      setBanner(
        stage.boss
          ? `🏆 太强啦！成功击败 ${stage.boss.emoji} ${stage.boss.name}，赢取 ${stars} 颗星！`
          : `🎉 恭喜通关第 ${stage.id} 关「${stage.name}」，获得 ${stars} 颗星！`,
        'success',
      );
      showModal({
        emblem: stage.boss ? '👑' : hero.emoji,
        stars,
        title: stage.boss ? `击败 ${stage.boss.name}！` : `第 ${stage.id} 关通关！`,
        subtitle: usedRainbowWin
          ? '太神奇了！借着彩虹万能格 🌈 的力量完成华丽五连珠！'
          : `${hero.name}率领萌宠小队连成五子，戴上闪耀皇冠！`,
        stats,
        showNext: stage.id < ADVENTURE_STAGES.length,
      });
    } else {
      sound.playWrong();
      sound.speak('retry');
      setBanner(`${opp.emoji} ${opp.name} 抢先连成五子啦！点「↩️ 悔棋」或「🔄 重开」再来一局！`, 'danger');
      showModal({
        emblem: opp.emoji,
        title: `${opp.name} 险胜一筹`,
        subtitle: '别灰心！试试多踩 ⭐ 星格集能量，用 ❄️ 冰冻或 💥 炸弹打乱它的阵型！',
        stats: [`本局共 ${app.state.moveCount} 手`],
        showNext: false,
      });
    }
    syncUi();
    return;
  }

  // 对战模式结算
  if (app.battleConfig.opponent === 'ai') {
    if (winner === P1) progress.battleWins += 1;
    else progress.battleLosses += 1;
    saveProgress(progress);
  }

  if (winner === P1 || app.battleConfig.opponent === 'pvp') {
    sound.playWin();
    spawnVictoryConfetti();
    sound.speak(usedRainbowWin ? 'rainbow_bonus' : 'win');
  } else {
    sound.playWrong();
    sound.speak('retry');
  }

  const winName = winner === P1 ? `${hero.emoji} ${hero.name}（红队）` : `${opp.emoji} ${opp.name}（蓝队）`;
  const stats = [`共 ${app.state.moveCount} 手`, `${app.state.size}×${app.state.size}`];
  if (usedRainbowWin) stats.push('🌈 彩虹连五');

  setBanner(`🏆 ${winName} 五子连珠获胜！`, winner === P1 ? 'success' : 'danger');
  showModal({
    emblem: winner === P1 ? '🏆' : opp.emoji,
    title: `${winName} 获胜！`,
    subtitle: usedRainbowWin
      ? '惊艳的彩虹万能格连五绝杀！'
      : '精彩绝伦的五子棋对决，要不要再切磋一局？',
    stats,
    showNext: false,
  });
  syncUi();
}

function handleDraw() {
  clearPendingAi();
  cancelSkillAim();
  sound.playHint();
  setBanner('🤝 棋盘落满，双方势均力敌打成平局！再来一局分胜负吧！');
  showModal({
    emblem: '🤝',
    title: '势均力敌 · 和棋！',
    subtitle: '棋盘已经下满啦，双方都是五子棋小高手！',
    stats: [`共 ${app.state.moveCount} 手`],
    showNext: false,
  });
  syncUi();
}

function handleUndo() {
  if (!app.state || app.state.history.length === 0) return;
  clearPendingAi();
  cancelSkillAim();
  hideModal();

  // 人机模式下，如果当前轮到 P1 且上一步是 AI 落子，则连退 2 步回到 P1 落子前
  const isAiMode = app.mode === 'adventure' || (app.mode === 'battle' && app.battleConfig.opponent === 'ai');
  let res = undoMove(app.state);
  if (res.ok) {
    app.state = res.state;
    if (isAiMode && app.state.turn === P2 && app.state.history.length > 0) {
      const res2 = undoMove(app.state);
      if (res2.ok) app.state = res2.state;
    }
    sound.playUndo();
    app.hintMarker = null;
    if (app.mode === 'lesson') {
      app.lessonSolved = false;
      el.lessonExplain.hidden = true;
    }
    setBanner('↩️ 悔棋成功！仔细观察棋盘，想一步更妙的好棋吧！');
    syncUi();
  }
}

function handleHint() {
  if (!app.state || app.aiThinking || app.state.winner || app.state.isDraw) return;
  if (app.mode === 'lesson' && app.lessonSolved) return;

  if (app.mode === 'lesson') {
    const lesson = LESSONS.find((l) => l.id === app.lessonId) || LESSONS[0];
    // 第 6 关：如果岩石还在，先提示炸弹破拆岩石，再提示落子
    if (lesson.id === 6 && app.state.board[4][4] === ROCK) {
      app.hintMarker = { r: 4, c: 4, label: '💥 炸这里', expiresAt: performance.now() + 4500 };
      setBanner(`💡 提示：${lesson.hint}`, 'magic');
      sound.playHint();
      return;
    }
    const lastSample = lesson.sampleMoves[lesson.sampleMoves.length - 1];
    app.hintMarker = {
      r: lastSample.r,
      c: lastSample.c,
      label: '★ 落这里',
      expiresAt: performance.now() + 4500,
    };
    setBanner(`💡 提示：${lesson.hint}`, 'magic');
    sound.playHint();
    return;
  }

  const move = getAdvisorHint(app.state);
  if (!move) return;
  app.hintMarker = {
    r: move.r,
    c: move.c,
    label: move.reason === 'win5' ? '👑 绝杀!' : move.reason === 'block4' ? '🛡️ 必堵!' : '💡 好棋',
    expiresAt: performance.now() + 4200,
  };
  const coordText = `${COL_LABELS[move.c]}${move.r + 1}`;
  const reasonTip =
    move.reason === 'win5'
      ? `发现一招连五绝杀点 ${coordText}！`
      : move.reason === 'block4'
        ? `紧急！必须立刻堵住 ${coordText} 防对手连五！`
        : `军师推荐落点 ${coordText}（已用金色星圈标出）！`;
  setBanner(`💡 ${reasonTip}`, 'magic');
  sound.playHint();
}

// ==================== UI 同步渲染 ====================
function renderHeroSelectors() {
  el.adventureHeroList.innerHTML = HERO_LIST.map(
    (h) => `
      <button
        type="button"
        class="hero-mini-btn ${app.heroId === h.id ? 'active' : ''}"
        data-hero-id="${h.id}"
        title="${h.name} · ${h.tagline}"
      >
        <span>${h.emoji}</span>
        <span>${h.shortName}</span>
      </button>
    `,
  ).join('');

  el.battleHeroList.innerHTML = HERO_LIST.map(
    (h) => `
      <button
        type="button"
        class="hero-pick-btn ${app.heroId === h.id ? 'active' : ''}"
        data-hero-id="${h.id}"
      >
        <span style="font-size:20px">${h.emoji}</span>
        <span>${h.name}</span>
      </button>
    `,
  ).join('');
}

function renderAdventureMap() {
  const activeStage = getStageById(app.stageId);
  el.worldStageList.innerHTML = ADVENTURE_WORLDS.map((world) => {
    const stages = ADVENTURE_STAGES.filter((s) => s.worldId === world.id);
    const isCur = activeStage.worldId === world.id;
    const stageBtns = stages
      .map((s) => {
        const stars = progress.adventureStars[String(s.id)] || 0;
        const starStr = stars > 0 ? '⭐'.repeat(stars) : s.isBoss ? '👑 Boss' : '☆☆☆';
        return `
          <button
            type="button"
            class="stage-btn ${s.id === app.stageId ? 'active' : ''} ${s.isBoss ? 'boss-stage' : ''}"
            data-stage-id="${s.id}"
            title="第 ${s.id} 关 ${s.name} (${s.size}×${s.size})"
          >
            <span class="stage-num">${s.isBoss ? s.opponent.emoji : `第${s.id}关`}</span>
            <span class="stage-name-mini">${s.name}</span>
            <span class="stage-stars">${starStr}</span>
          </button>
        `;
      })
      .join('');
    return `
      <div class="world-row ${isCur ? 'current-world' : ''}">
        <div class="world-row-head">
          <span>${world.emoji} ${world.name}</span>
          <span class="world-row-sub">${stages[0].size}×${stages[0].size}${stages[2].size !== stages[0].size ? ` → ${stages[2].size}×${stages[2].size}` : ''}</span>
        </div>
        <div class="stage-btn-row">${stageBtns}</div>
      </div>
    `;
  }).join('');

  const world = WORLD_BY_ID[activeStage.worldId];
  el.briefWorldTag.textContent = `${world.emoji} ${world.name}`;
  el.briefTitle.textContent = `第 ${activeStage.id} 关 · ${activeStage.name}`;
  el.briefTip.textContent = activeStage.tip;

  if (activeStage.boss) {
    el.briefBossBox.hidden = false;
    el.briefBossEmoji.textContent = activeStage.boss.emoji;
    el.briefBossName.textContent = `${activeStage.boss.name} · ${activeStage.boss.powerName}`;
    el.briefBossDesc.textContent = `每 ${activeStage.boss.interval} 回合发动一次大招，可用 💥 炸弹破拆反制！`;
  } else {
    el.briefBossBox.hidden = true;
  }
}

function renderLessonGrid() {
  el.lessonGrid.innerHTML = LESSONS.map((l) => {
    const done = progress.lessonsDone.includes(l.id);
    const active = l.id === app.lessonId;
    return `
      <button
        type="button"
        class="lesson-btn ${active ? 'active' : ''} ${done ? 'done' : ''}"
        data-lesson-id="${l.id}"
      >
        <span>${l.id}. ${l.title.replace(/（.*?）/g, '')}</span>
        <span>${done ? '✅' : '▶'}</span>
      </button>
    `;
  }).join('');

  const lesson = LESSONS.find((l) => l.id === app.lessonId) || LESSONS[0];
  el.lessonTag.textContent = lesson.badge;
  el.lessonTitle.textContent = lesson.title;
  el.lessonPrompt.textContent = lesson.prompt;
}

function renderSkillDock() {
  if (!app.state || !app.state.magicEnabled) {
    el.magicDock.hidden = true;
    return;
  }
  el.magicDock.hidden = false;

  // 在 2P 对战中展示当前行动方能量；人机/冒险/教学始终展示玩家(P1)能量
  const isPvp = app.mode === 'battle' && app.battleConfig.opponent === 'pvp';
  const showSide = isPvp ? app.state.turn : P1;
  const energy = app.state.energy[showSide] || 0;
  const canCastNow =
    !app.aiThinking &&
    !app.state.winner &&
    !app.state.isDraw &&
    !(app.mode === 'lesson' && app.lessonSolved) &&
    !isAiControlledTurn();

  el.energyText.textContent = `${energy} / ${MAX_ENERGY}`;
  el.energyOwnerTag.textContent = showSide === P1 ? HEROES[app.heroId].shortName : '蓝队';
  el.energyOwnerTag.className = `energy-owner-tag ${showSide === P2 ? 'p2' : ''}`;

  el.energyOrbs.innerHTML = Array.from({ length: MAX_ENERGY }, (_, i) =>
    `<span class="energy-orb ${i < energy ? 'filled' : ''}"></span>`,
  ).join('');

  el.btnCancelSkill.hidden = !app.activeSkill;

  el.skillGrid.innerHTML = SKILL_LIST.map((skill) => {
    const enough = energy >= skill.cost && !(skill.id === 'double' && app.state.extraMoves > 0);
    const active = app.activeSkill === skill.id;
    const disabled = !canCastNow || !enough;
    return `
      <button
        type="button"
        class="skill-card ${enough ? 'ready' : ''} ${active ? 'active' : ''}"
        data-skill-id="${skill.id}"
        ${disabled && !active ? 'disabled' : ''}
        title="${skill.name} (${skill.cost}⚡ · 快捷键 ${skill.hotkey})：${skill.hint}"
      >
        <div class="skill-top">
          <span class="skill-icon">${skill.icon}</span>
          <span class="skill-name">${skill.name}</span>
        </div>
        <span class="skill-cost">${active ? '瞄准中' : `${skill.cost}⚡`}</span>
        <span class="skill-desc">${skill.shortDesc}</span>
      </button>
    `;
  }).join('');
}

function syncUi() {
  const world = currentWorld();
  el.body.dataset.world = world.id;

  // 顶部统计
  const totalStars = Object.values(progress.adventureStars).reduce((a, b) => a + b, 0);
  el.starsBadge.textContent = `⭐ ${totalStars} / ${ADVENTURE_STAGES.length * 3}`;
  el.lessonBadgeTop.textContent = `🎓 ${progress.lessonsDone.length} / ${LESSONS.length}`;
  el.btnThreat.classList.toggle('active', app.threatHints);
  el.btnThreat.setAttribute('aria-pressed', String(app.threatHints));
  el.btnThreat.textContent = app.threatHints ? '🛡️ 威胁提示: 开' : '🛡️ 威胁提示: 关';
  el.btnMute.classList.toggle('muted', sound.muted);
  el.btnMute.setAttribute('aria-pressed', String(sound.muted));
  el.btnMute.textContent = sound.muted ? '🔇 已静音' : '🔈 音效开';

  // 模式 Tab 与面板显示
  el.modeTabs.forEach((tab) => {
    const active = tab.dataset.mode === app.mode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  el.adventurePanel.hidden = app.mode !== 'adventure';
  el.lessonPanel.hidden = app.mode !== 'lesson';
  el.battlePanel.hidden = app.mode !== 'battle';

  // HUD 回合条与 Boss 倒计时
  const hero = HEROES[app.heroId];
  const opp = currentOpponentInfo();
  if (app.mode === 'lesson' && app.lessonSolved) {
    el.turnEmoji.textContent = '🎓';
    el.turnText.textContent = '本课闯关成功！';
    el.turnPill.classList.remove('double-active');
  } else if (app.state.winner) {
    el.turnEmoji.textContent = app.state.winner === P1 ? '👑' : opp.emoji;
    el.turnText.textContent = app.state.winner === P1 ? `${hero.name} 五子连珠获胜！` : `${opp.name} 获胜！`;
    el.turnPill.classList.remove('double-active');
  } else if (app.state.isDraw) {
    el.turnEmoji.textContent = '🤝';
    el.turnText.textContent = '棋盘已满 · 平局';
    el.turnPill.classList.remove('double-active');
  } else if (app.state.extraMoves > 0) {
    el.turnEmoji.textContent = '⚡';
    el.turnText.textContent = '闪电双连中 · 可连续落 2 子！';
    el.turnPill.classList.add('double-active');
  } else if (app.state.turn === P1) {
    el.turnEmoji.textContent = hero.emoji;
    el.turnText.textContent = `轮到 ${hero.name} 落子`;
    el.turnPill.classList.remove('double-active');
  } else {
    el.turnEmoji.textContent = opp.emoji;
    el.turnText.textContent = app.aiThinking ? `${opp.name} 思考中...` : `轮到 ${opp.name} 落子`;
    el.turnPill.classList.remove('double-active');
  }

  if (app.mode === 'adventure') {
    const stage = getStageById(app.stageId);
    el.stagePill.textContent = `${world.name} · 第 ${stage.id} 关 · ${stage.size}×${stage.size}`;
    if (stage.boss && typeof app.state.bossCooldown === 'number') {
      el.bossBadge.hidden = false;
      el.bossBadge.textContent =
        app.state.bossCooldown <= 1
          ? `${stage.boss.emoji} 下回合发动大招!`
          : `${stage.boss.emoji} 大招倒计时 ${app.state.bossCooldown}`;
      el.bossBadge.classList.toggle('urgent', app.state.bossCooldown <= 1);
    } else {
      el.bossBadge.hidden = true;
    }
  } else if (app.mode === 'lesson') {
    const lesson = LESSONS.find((l) => l.id === app.lessonId) || LESSONS[0];
    el.stagePill.textContent = `${lesson.badge} · 9×9`;
    el.bossBadge.hidden = true;
  } else {
    const ruleName = BATTLE_MODES[app.battleConfig.ruleset].name;
    el.stagePill.textContent = `${ruleName} · ${app.state.size}×${app.state.size}`;
    el.bossBadge.hidden = true;
  }

  // 工具栏状态
  el.btnUndo.disabled = !app.state || app.state.history.length === 0 || app.aiThinking;
  el.btnHint.disabled =
    !app.state ||
    Boolean(app.state.winner) ||
    app.state.isDraw ||
    (app.mode === 'lesson' && app.lessonSolved) ||
    app.aiThinking;

  // 渲染各模式面板
  renderHeroSelectors();
  if (app.mode === 'adventure') renderAdventureMap();
  if (app.mode === 'lesson') renderLessonGrid();
  if (app.mode === 'battle') syncBattlePanel();

  renderSkillDock();
}

function syncBattlePanel() {
  el.battleRecord.textContent = `胜 ${progress.battleWins} · 负 ${progress.battleLosses}`;
  el.battleDiffBlock.hidden = app.battleConfig.opponent === 'pvp';

  el.battlePanel.querySelectorAll('[data-ruleset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ruleset === app.battleConfig.ruleset);
  });
  el.battlePanel.querySelectorAll('[data-opponent]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.opponent === app.battleConfig.opponent);
  });
  el.battlePanel.querySelectorAll('[data-diff]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.diff) === app.battleConfig.difficulty);
  });
  el.battlePanel.querySelectorAll('[data-bsize]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.bsize) === app.battleConfig.size);
  });

  const hero = HEROES[app.heroId];
  const opp = currentOpponentInfo();
  el.p1Avatar.textContent = hero.emoji;
  el.p1Label.textContent = `${hero.shortName}（红队）`;
  el.p2Avatar.textContent = opp.emoji;
  el.p2Label.textContent = `${opp.name}（蓝队）`;

  if (app.state.magicEnabled) {
    el.p1EnergySub.textContent = `⚡ 能量 ${app.state.energy[P1]}/${MAX_ENERGY}`;
    el.p2EnergySub.textContent = `⚡ 能量 ${app.state.energy[P2]}/${MAX_ENERGY}`;
  } else {
    el.p1EnergySub.textContent = '经典先手';
    el.p2EnergySub.textContent = '经典后手';
  }

  el.fighterP1.classList.toggle('active', !app.state.winner && app.state.turn === P1);
  el.fighterP2.classList.toggle('active', !app.state.winner && app.state.turn === P2);
}

// ==================== 60fps 奇幻棋盘与萌宠矢量渲染 ====================
function resizeCanvasIfNeeded() {
  const rect = el.canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (el.canvas.width !== w || el.canvas.height !== h) {
    el.canvas.width = w;
    el.canvas.height = h;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { cssSize: rect.width, dpr };
}

function drawWorldBoardBackground(m, world, now) {
  const { cssSize, size, pad, gridSpan, cell } = m;
  const theme = world.theme;

  // 1. 棋盘底板渐变
  const bg = ctx.createLinearGradient(0, 0, cssSize, cssSize);
  bg.addColorStop(0, theme.boardBgA);
  bg.addColorStop(1, theme.boardBgB);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cssSize, cssSize);

  // 2. 四大世界专属氛围纹理
  if (world.id === 'forest') {
    ctx.save();
    ctx.strokeStyle = 'rgba(141, 92, 44, 0.09)';
    ctx.lineWidth = 2;
    for (let y = 14; y < cssSize; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(cssSize * 0.33, y + Math.sin(y) * 5, cssSize * 0.66, y - Math.cos(y) * 5, cssSize, y);
      ctx.stroke();
    }
    ctx.restore();
  } else if (world.id === 'ice') {
    ctx.save();
    const glow = ctx.createRadialGradient(cssSize * 0.25, cssSize * 0.2, 10, cssSize * 0.25, cssSize * 0.2, cssSize * 0.7);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cssSize, cssSize);
    ctx.restore();
  } else if (world.id === 'rainbow') {
    ctx.save();
    const g1 = ctx.createRadialGradient(cssSize * 0.82, cssSize * 0.18, 8, cssSize * 0.82, cssSize * 0.18, cssSize * 0.55);
    g1.addColorStop(0, 'rgba(244, 114, 182, 0.16)');
    g1.addColorStop(0.5, 'rgba(168, 85, 247, 0.08)');
    g1.addColorStop(1, 'transparent');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, cssSize, cssSize);
    ctx.restore();
  } else if (world.id === 'space') {
    ctx.save();
    const neb = ctx.createRadialGradient(cssSize * 0.5, cssSize * 0.5, 20, cssSize * 0.5, cssSize * 0.5, cssSize * 0.68);
    neb.addColorStop(0, 'rgba(99, 102, 241, 0.28)');
    neb.addColorStop(1, 'rgba(15, 23, 42, 0.25)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, cssSize, cssSize);
    for (const s of app.starField) {
      const tw = prefersReducedMotion() ? 0.75 : 0.45 + 0.55 * Math.sin(now * 0.0024 + s.phase);
      ctx.fillStyle = `rgba(224, 231, 255, ${tw * 0.7})`;
      ctx.beginPath();
      ctx.arc(s.x * cssSize, s.y * cssSize, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. 外框描边
  ctx.save();
  ctx.strokeStyle = theme.boardOuter;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, cssSize - 4, cssSize - 4);
  ctx.restore();

  // 4. 棋盘网格线
  ctx.save();
  ctx.strokeStyle = theme.gridColor;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < size; i++) {
    const pos = pad + i * cell;
    ctx.moveTo(pad, pos);
    ctx.lineTo(pad + gridSpan, pos);
    ctx.moveTo(pos, pad);
    ctx.lineTo(pos, pad + gridSpan);
  }
  ctx.stroke();

  // 棋盘内框加粗
  ctx.lineWidth = 2.2;
  ctx.strokeRect(pad, pad, gridSpan, gridSpan);

  // 星位与天元
  const mid = Math.floor(size / 2);
  const offset = size === 9 ? 2 : 3;
  const starPts = [
    [mid, mid],
    [offset, offset],
    [offset, size - 1 - offset],
    [size - 1 - offset, offset],
    [size - 1 - offset, size - 1 - offset],
  ];
  ctx.fillStyle = theme.gridColor;
  for (const [sr, sc] of starPts) {
    const p = cellToCanvas(sr, sc, m);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 边缘行列坐标
  ctx.fillStyle = theme.darkBoard ? 'rgba(224, 231, 255, 0.72)' : 'rgba(71, 85, 105, 0.75)';
  ctx.font = `700 ${Math.max(10, Math.round(cell * 0.24))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < size; i++) {
    const pos = pad + i * cell;
    ctx.fillText(COL_LABELS[i], pos, pad * 0.44);
    ctx.fillText(String(i + 1), pad * 0.42, pos);
  }
  ctx.restore();
}

function drawRock(x, y, radius, worldId) {
  ctx.save();
  ctx.translate(x, y);

  // 阴影
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.3, radius * 0.9, radius * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();

  const palette =
    worldId === 'ice'
      ? ['#93c5fd', '#3b82f6', '#1e3a8a']
      : worldId === 'rainbow'
        ? ['#d8b4fe', '#9333ea', '#581c87']
        : worldId === 'space'
          ? ['#94a3b8', '#475569', '#1e293b']
          : ['#a8a29e', '#78716c', '#44403c'];

  const grad = ctx.createRadialGradient(-radius * 0.28, -radius * 0.3, radius * 0.1, 0, 0, radius);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.65, palette[1]);
  grad.addColorStop(1, palette[2]);

  // 多边形岩石轮廓
  ctx.fillStyle = grad;
  ctx.beginPath();
  const pts = [
    [-0.85, 0.15],
    [-0.65, -0.58],
    [-0.1, -0.84],
    [0.58, -0.62],
    [0.86, 0.05],
    [0.64, 0.68],
    [-0.12, 0.82],
    [-0.72, 0.58],
  ];
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px * radius, py * radius);
    else ctx.lineTo(px * radius, py * radius);
  });
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 岩石高光与纹路
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.ellipse(-radius * 0.25, -radius * 0.32, radius * 0.26, radius * 0.14, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // 阳光森林岩石带一簇小青苔
  if (worldId === 'forest') {
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(-radius * 0.18, -radius * 0.55, radius * 0.18, 0, Math.PI * 2);
    ctx.arc(radius * 0.08, -radius * 0.58, radius * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStarTile(x, y, radius, now) {
  ctx.save();
  ctx.translate(x, y);
  const pulse = prefersReducedMotion() ? 1 : 0.94 + 0.08 * Math.sin(now * 0.005);
  const rot = prefersReducedMotion() ? 0 : Math.sin(now * 0.0022) * 0.18;

  // 金色光晕
  const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, radius * 1.12);
  aura.addColorStop(0, 'rgba(253, 224, 71, 0.68)');
  aura.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // 五角星
  ctx.save();
  ctx.scale(pulse, pulse);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius * 0.78 : radius * 0.38;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
    else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  ctx.closePath();
  const sg = ctx.createLinearGradient(0, -radius, 0, radius);
  sg.addColorStop(0, '#fef08a');
  sg.addColorStop(0.55, '#facc15');
  sg.addColorStop(1, '#ea580c');
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  // +2⚡ 高对比小标签（白描边 + 深棕加粗，13×13 棋盘依然清晰锐利）
  ctx.font = `900 ${Math.max(9.5, Math.round(radius * 0.5))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 3.2;
  ctx.strokeText('+2⚡', 0, radius * 0.08);
  ctx.fillStyle = '#7c2d12';
  ctx.fillText('+2⚡', 0, radius * 0.08);

  ctx.restore();
}

function drawRainbowTile(x, y, radius, now) {
  ctx.save();
  ctx.translate(x, y);
  const spin = prefersReducedMotion() ? 0 : now * 0.0014;
  const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];

  // 彩虹光环
  const aura = ctx.createRadialGradient(0, 0, radius * 0.25, 0, 0, radius * 1.25);
  aura.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
  aura.addColorStop(0.6, 'rgba(232, 121, 249, 0.35)');
  aura.addColorStop(1, 'transparent');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.25, 0, Math.PI * 2);
  ctx.fill();

  // 六色棱镜扇区
  ctx.save();
  ctx.rotate(spin);
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius * 0.9, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3);
    ctx.closePath();
    ctx.fillStyle = colors[i];
    ctx.fill();
  }
  ctx.restore();

  // 水晶核心 + 外描边
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.9, 0, Math.PI * 2);
  ctx.stroke();

  const core = ctx.createRadialGradient(-2, -2, 1, 0, 0, radius * 0.56);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(1, 'rgba(255, 255, 255, 0.84)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.54, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#7e22ce';
  ctx.font = `900 ${Math.max(9, Math.round(radius * 0.52))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('万', 0, 1);

  ctx.restore();
}

function drawIceOverlay(x, y, radius, entry, now) {
  ctx.save();
  ctx.translate(x, y);
  const pulse = prefersReducedMotion() ? 1 : 0.96 + 0.04 * Math.sin(now * 0.004);
  ctx.scale(pulse, pulse);

  const s = radius * 0.92;
  ctx.beginPath();
  ctx.roundRect(-s, -s, s * 2, s * 2, radius * 0.34);
  const grad = ctx.createLinearGradient(-s, -s, s, s);
  grad.addColorStop(0, 'rgba(224, 242, 254, 0.92)');
  grad.addColorStop(0.5, 'rgba(125, 211, 252, 0.82)');
  grad.addColorStop(1, 'rgba(14, 165, 233, 0.86)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 斜向冰晶光泽
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-s * 0.55, -s * 0.25);
  ctx.lineTo(-s * 0.15, -s * 0.65);
  ctx.moveTo(s * 0.1, s * 0.62);
  ctx.lineTo(s * 0.6, s * 0.12);
  ctx.stroke();

  // 倒计时数字
  ctx.fillStyle = '#0c4a6e';
  ctx.font = `900 ${Math.max(10, Math.round(radius * 0.62))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`❄${entry.turnsLeft}`, 0, 1);

  ctx.restore();
}

/**
 * 绘制 Q 萌矢量宠物棋子（红队 4 萌宠自定义耳朵/表情/眨眼；蓝队高对比度星蓝萌兽/魔王）
 */
function drawPetStone(x, y, radius, side, now, { isLast = false, isWinner = false, scale = 1, r = 0, c = 0 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const blinking = !prefersReducedMotion() && ((now + (r * 7 + c * 13) * 310) % 4200) < 130;

  // 棋子柔和阴影
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.beginPath();
  ctx.arc(1.5, 3, radius * 0.96, 0, Math.PI * 2);
  ctx.fill();

  if (side === P1) {
    const hero = HEROES[app.heroId];

    // 1. 专属萌宠小耳朵（画在棋子主圆后上方）
    if (hero.id === 'fox') {
      // 尖尖小狐狸耳
      drawTriangleEar(-radius * 0.68, -radius * 0.52, -radius * 0.92, -radius * 1.1, -radius * 0.22, -radius * 0.88, hero.primary, hero.light);
      drawTriangleEar(radius * 0.68, -radius * 0.52, radius * 0.92, -radius * 1.1, radius * 0.22, -radius * 0.88, hero.primary, hero.light);
    } else if (hero.id === 'cat') {
      // 灵动小猫耳
      drawTriangleEar(-radius * 0.65, -radius * 0.5, -radius * 0.86, -radius * 1.04, -radius * 0.22, -radius * 0.86, hero.primary, '#fbcfe8');
      drawTriangleEar(radius * 0.65, -radius * 0.5, radius * 0.86, -radius * 1.04, radius * 0.22, -radius * 0.86, hero.primary, '#fbcfe8');
    } else if (hero.id === 'panda') {
      // 圆圆黑熊猫耳
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-radius * 0.62, -radius * 0.72, radius * 0.34, 0, Math.PI * 2);
      ctx.arc(radius * 0.62, -radius * 0.72, radius * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else if (hero.id === 'rabbit') {
      // 长长粉兔耳
      ctx.save();
      ctx.fillStyle = hero.primary;
      ctx.beginPath();
      ctx.ellipse(-radius * 0.36, -radius * 0.92, radius * 0.22, radius * 0.44, -0.18, 0, Math.PI * 2);
      ctx.ellipse(radius * 0.36, -radius * 0.92, radius * 0.22, radius * 0.44, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.ellipse(-radius * 0.36, -radius * 0.9, radius * 0.11, radius * 0.27, -0.18, 0, Math.PI * 2);
      ctx.ellipse(radius * 0.36, -radius * 0.9, radius * 0.11, radius * 0.27, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. 棋子圆润球体
    const bodyGrad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.32, radius * 0.12, 0, 0, radius);
    if (hero.id === 'panda') {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.76, '#f1f5f9');
      bodyGrad.addColorStop(1, '#d1fae5');
    } else {
      bodyGrad.addColorStop(0, hero.light);
      bodyGrad.addColorStop(0.32, hero.primary);
      bodyGrad.addColorStop(1, hero.dark);
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // 亮金/主题外描边
    ctx.strokeStyle = isWinner ? '#fde047' : hero.id === 'panda' ? hero.dark : '#ffffff';
    ctx.lineWidth = isWinner ? 3 : 2;
    ctx.stroke();

    // 3. 萌宠面部细节
    if (hero.id === 'panda') {
      // 熊猫黑眼圈
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(-radius * 0.32, -radius * 0.08, radius * 0.24, radius * 0.19, -0.3, 0, Math.PI * 2);
      ctx.ellipse(radius * 0.32, -radius * 0.08, radius * 0.24, radius * 0.19, 0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (hero.id === 'fox') {
      // 小狐狸奶油腮帮
      ctx.fillStyle = 'rgba(255, 247, 237, 0.88)';
      ctx.beginPath();
      ctx.ellipse(0, radius * 0.34, radius * 0.56, radius * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (hero.id === 'cat') {
      // 小猫额头闪电纹
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.14, -radius * 0.66);
      ctx.lineTo(-radius * 0.14, -radius * 0.42);
      ctx.moveTo(0, -radius * 0.7);
      ctx.lineTo(0, -radius * 0.42);
      ctx.moveTo(radius * 0.14, -radius * 0.66);
      ctx.lineTo(radius * 0.14, -radius * 0.42);
      ctx.stroke();
    }

    // 眼睛（眨眼 / 亮晶晶圆眼）
    const eyeY = -radius * 0.1;
    const eyeColor = hero.id === 'panda' ? '#ffffff' : '#1e293b';
    if (blinking) {
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.42, eyeY);
      ctx.lineTo(-radius * 0.2, eyeY);
      ctx.moveTo(radius * 0.2, eyeY);
      ctx.lineTo(radius * 0.42, eyeY);
      ctx.stroke();
    } else {
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.arc(-radius * 0.31, eyeY, radius * 0.12, 0, Math.PI * 2);
      ctx.arc(radius * 0.31, eyeY, radius * 0.12, 0, Math.PI * 2);
      ctx.fill();
      if (hero.id !== 'panda') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-radius * 0.34, eyeY - radius * 0.04, radius * 0.045, 0, Math.PI * 2);
        ctx.arc(radius * 0.28, eyeY - radius * 0.04, radius * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 害羞粉红腮红
    ctx.fillStyle = 'rgba(251, 113, 133, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-radius * 0.46, radius * 0.16, radius * 0.14, radius * 0.09, 0, 0, Math.PI * 2);
    ctx.ellipse(radius * 0.46, radius * 0.16, radius * 0.14, radius * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    // 小鼻子 & 开心微笑
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, radius * 0.1, radius * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(-radius * 0.1, radius * 0.22, radius * 0.12, 0.15, Math.PI - 0.15);
    ctx.arc(radius * 0.1, radius * 0.22, radius * 0.12, 0.15, Math.PI - 0.15);
    ctx.stroke();
  } else {
    // 蓝队 / 电脑 / Boss 棋子：高对比深星蓝球体 + 酷萌眼眸
    const grad = ctx.createRadialGradient(-radius * 0.3, -radius * 0.32, radius * 0.1, 0, 0, radius);
    grad.addColorStop(0, '#93c5fd');
    grad.addColorStop(0.35, '#2563eb');
    grad.addColorStop(1, '#1e3a8a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.94, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = isWinner ? '#fde047' : '#e0f2fe';
    ctx.lineWidth = isWinner ? 3 : 2;
    ctx.stroke();

    // 蓝队小面罩底
    ctx.fillStyle = 'rgba(239, 246, 255, 0.9)';
    ctx.beginPath();
    ctx.ellipse(0, radius * 0.12, radius * 0.62, radius * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // 酷萌双眼
    const eyeY = -radius * 0.02;
    if (blinking) {
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.38, eyeY);
      ctx.lineTo(-radius * 0.16, eyeY);
      ctx.moveTo(radius * 0.16, eyeY);
      ctx.lineTo(radius * 0.38, eyeY);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-radius * 0.26, eyeY, radius * 0.12, 0, Math.PI * 2);
      ctx.arc(radius * 0.26, eyeY, radius * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-radius * 0.29, eyeY - radius * 0.04, radius * 0.045, 0, Math.PI * 2);
      ctx.arc(radius * 0.23, eyeY - radius * 0.04, radius * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    // 俏皮微笑嘴
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(0, radius * 0.16, radius * 0.18, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  // 最近落子标记亮圈
  if (isLast && !isWinner) {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.07, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 胜利五连金色小皇冠！
  if (isWinner) {
    const bob = prefersReducedMotion() ? 0 : Math.sin(now * 0.007) * 2.5;
    ctx.save();
    ctx.translate(0, -radius * 1.05 + bob);
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.42, radius * 0.2);
    ctx.lineTo(-radius * 0.5, -radius * 0.26);
    ctx.lineTo(-radius * 0.16, 0);
    ctx.lineTo(0, -radius * 0.36);
    ctx.lineTo(radius * 0.16, 0);
    ctx.lineTo(radius * 0.5, -radius * 0.26);
    ctx.lineTo(radius * 0.42, radius * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawTriangleEar(x1, y1, x2, y2, x3, y3, outerColor, innerColor) {
  ctx.save();
  ctx.fillStyle = outerColor;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.closePath();
  ctx.fill();

  const cx = (x1 + x2 + x3) / 3;
  const cy = (y1 + y2 + y3) / 3;
  ctx.fillStyle = innerColor;
  ctx.beginPath();
  ctx.moveTo(x1 + (cx - x1) * 0.35, y1 + (cy - y1) * 0.35);
  ctx.lineTo(x2 + (cx - x2) * 0.38, y2 + (cy - y2) * 0.38);
  ctx.lineTo(x3 + (cx - x3) * 0.35, y3 + (cy - y3) * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderFrame(now) {
  requestAnimationFrame(renderFrame);
  if (!app.state) return;

  const sized = resizeCanvasIfNeeded();
  if (!sized) return;

  const m = getBoardMetrics();
  const world = currentWorld();
  const state = app.state;
  const radius = Math.max(10, m.cell * 0.42);

  // 1. 棋盘底图与网格
  drawWorldBoardBackground(m, world, now);

  // 2. 威胁预警圈（开关开启且对局进行中，已通关的教学课不显示）
  const lessonFinished = app.mode === 'lesson' && app.lessonSolved;
  if (app.threatHints && !state.winner && !state.isDraw && !lessonFinished) {
    const oppSide = state.turn === P1 ? P2 : P1;
    const oppThreats = detectUrgentThreats(state, oppSide);
    const myWins = detectUrgentThreats(state, state.turn).filter((t) => t.level === 'four');
    const pulse = prefersReducedMotion() ? 1 : 0.88 + 0.14 * Math.sin(now * 0.008);

    for (const t of oppThreats) {
      const p = cellToCanvas(t.r, t.c, m);
      ctx.save();
      ctx.strokeStyle = t.level === 'four' ? 'rgba(239, 68, 68, 0.92)' : 'rgba(245, 158, 11, 0.85)';
      ctx.fillStyle = t.level === 'four' ? 'rgba(239, 68, 68, 0.16)' : 'rgba(245, 158, 11, 0.12)';
      ctx.lineWidth = t.level === 'four' ? 3 : 2.2;
      ctx.setLineDash(t.level === 'four' ? [] : [5, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 0.78 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (t.level === 'four') {
        ctx.fillStyle = '#dc2626';
        ctx.font = `900 ${Math.max(11, Math.round(radius * 0.65))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', p.x, p.y + 1);
      }
      ctx.restore();
    }

    for (const w of myWins) {
      const p = cellToCanvas(w.r, w.c, m);
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.92)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 0.8 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. 地形（岩石、星格、彩虹格）与棋子
  const winSet = new Set((state.winLine || []).map(([wr, wc]) => cellKey(wr, wc)));
  const animMap = new Map();
  app.placeAnims = app.placeAnims.filter((a) => now - a.start < 260);
  for (const a of app.placeAnims) {
    const t = Math.min(1, (now - a.start) / 260);
    // Q 弹回弹曲线
    const scale = prefersReducedMotion() ? 1 : 0.4 + 0.6 * (1 + Math.sin(t * Math.PI) * 0.22 * (1 - t));
    animMap.set(cellKey(a.r, a.c), scale);
  }

  for (let r = 0; r < state.size; r++) {
    for (let c = 0; c < state.size; c++) {
      const val = state.board[r][c];
      const p = cellToCanvas(r, c, m);

      if (val === ROCK) {
        drawRock(p.x, p.y, radius, world.id);
      } else if (val === STAR) {
        drawStarTile(p.x, p.y, radius, now);
      } else if (val === RAINBOW) {
        drawRainbowTile(p.x, p.y, radius, now);
      } else if (val === P1 || val === P2) {
        const key = cellKey(r, c);
        const isLast =
          state.lastMove &&
          ((state.lastMove.type === 'place' && state.lastMove.r === r && state.lastMove.c === c) ||
            (state.lastMove.skillId === 'swap' && state.lastMove.to?.r === r && state.lastMove.to?.c === c));
        drawPetStone(p.x, p.y, radius, val, now, {
          isLast,
          isWinner: winSet.has(key),
          scale: animMap.get(key) || 1,
          r,
          c,
        });
      }

      const iceEntry = state.frozenCells?.[cellKey(r, c)];
      if (iceEntry && iceEntry.turnsLeft > 0) {
        drawIceOverlay(p.x, p.y, radius, iceEntry, now);
      }
    }
  }

  // 4. 胜利五连金光连线
  if (state.winLine && state.winLine.length >= 5) {
    const first = cellToCanvas(state.winLine[0][0], state.winLine[0][1], m);
    const last = cellToCanvas(
      state.winLine[state.winLine.length - 1][0],
      state.winLine[state.winLine.length - 1][1],
      m,
    );
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.88)';
    ctx.lineWidth = Math.max(5, radius * 0.32);
    ctx.lineCap = 'round';
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
  }

  // 5. 技能瞄准高亮指引
  if (app.activeSkill && !state.winner && !state.isDraw) {
    const pulse = prefersReducedMotion() ? 1 : 0.9 + 0.12 * Math.sin(now * 0.009);
    if (app.activeSkill === 'bomb') {
      for (let r = 0; r < state.size; r++) {
        for (let c = 0; c < state.size; c++) {
          if (canTargetBomb(state, r, c, state.turn)) {
            const p = cellToCanvas(r, c, m);
            ctx.save();
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(p.x, p.y, radius * 1.05 * pulse, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    } else if (app.activeSkill === 'swap') {
      if (!app.swapSource) {
        for (let r = 0; r < state.size; r++) {
          for (let c = 0; c < state.size; c++) {
            if (state.board[r][c] === state.turn && getSwapDestinations(state, r, c, state.turn).length > 0) {
              const p = cellToCanvas(r, c, m);
              ctx.save();
              ctx.strokeStyle = '#a855f7';
              ctx.lineWidth = 3;
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.arc(p.x, p.y, radius * 1.06 * pulse, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      } else {
        const srcP = cellToCanvas(app.swapSource.r, app.swapSource.c, m);
        ctx.save();
        ctx.strokeStyle = '#9333ea';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(srcP.x, srcP.y, radius * 1.12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        for (const d of getSwapDestinations(state, app.swapSource.r, app.swapSource.c, state.turn)) {
          const dp = cellToCanvas(d.r, d.c, m);
          ctx.save();
          ctx.fillStyle = 'rgba(34, 197, 94, 0.32)';
          ctx.strokeStyle = '#16a34a';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, radius * 0.65 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  // 6. 军师提示金色光环
  if (app.hintMarker && now < app.hintMarker.expiresAt) {
    const hp = cellToCanvas(app.hintMarker.r, app.hintMarker.c, m);
    const pulse = prefersReducedMotion() ? 1 : 0.88 + 0.16 * Math.sin(now * 0.01);
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.fillStyle = 'rgba(253, 224, 71, 0.28)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(hp.x, hp.y, radius * 0.92 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#92400e';
    ctx.font = '900 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(app.hintMarker.label, hp.x, hp.y - radius * 1.15);
    ctx.restore();
  }

  // 7. 悬停落子预览 & 键盘光标
  const preview = app.hoverCell || (app.keyboardActive ? app.cursor : null);
  if (preview && !state.winner && !state.isDraw && !lessonFinished && !app.aiThinking) {
    const pp = cellToCanvas(preview.r, preview.c, m);
    if (app.activeSkill === 'freeze' && canTargetFreeze(state, preview.r, preview.c)) {
      ctx.save();
      ctx.globalAlpha = 0.6;
      drawIceOverlay(pp.x, pp.y, radius, { turnsLeft: 2 }, now);
      ctx.restore();
    } else if (!app.activeSkill && isPlayableCell(state, preview.r, preview.c)) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      drawPetStone(pp.x, pp.y, radius * 0.92, state.turn, now, {});
      ctx.restore();
    }

    if (app.keyboardActive) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(pp.x - radius * 1.1, pp.y - radius * 1.1, radius * 2.2, radius * 2.2);
      ctx.restore();
    }
  }

  // 8. 非法 / 教学错误轻闪红叉
  if (app.wrongFlash && now < app.wrongFlash.expiresAt) {
    const wp = cellToCanvas(app.wrongFlash.r, app.wrongFlash.c, m);
    ctx.save();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3.2;
    const s = radius * 0.52;
    ctx.beginPath();
    ctx.moveTo(wp.x - s, wp.y - s);
    ctx.lineTo(wp.x + s, wp.y + s);
    ctx.moveTo(wp.x + s, wp.y - s);
    ctx.lineTo(wp.x - s, wp.y + s);
    ctx.stroke();
    ctx.restore();
  }

  // 9. 更新并绘制粒子与浮字
  const dt = 0.016;
  app.particles = app.particles.filter((p) => {
    p.life -= dt;
    if (p.life <= 0) return false;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    if (p.shape === 'confetti') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.life * 7);
      ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return true;
  });

  app.floatingTexts = app.floatingTexts.filter((ft) => {
    ft.life -= dt;
    if (ft.life <= 0) return false;
    ft.y -= 28 * dt;
    const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '900 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
    return true;
  });
}

// ==================== 指针与键盘事件绑定 ====================
function clientPointToCell(clientX, clientY) {
  const rect = el.canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const m = getBoardMetrics();
  const c = Math.round((x - m.pad) / m.cell);
  const r = Math.round((y - m.pad) / m.cell);
  if (r < 0 || c < 0 || r >= m.size || c >= m.size) return null;
  const center = cellToCanvas(r, c, m);
  const dist = Math.hypot(x - center.x, y - center.y);
  if (dist > m.cell * 0.56) return null;
  return { r, c };
}

el.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  app.keyboardActive = false;
  app.hoverCell = clientPointToCell(e.clientX, e.clientY);
});

el.canvas.addEventListener('pointerleave', () => {
  app.hoverCell = null;
});

el.canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sound.init();
  app.keyboardActive = false;
  const hit = clientPointToCell(e.clientX, e.clientY);
  if (hit) handleCellAction(hit.r, hit.c);
});

window.addEventListener('keydown', (e) => {
  if (!el.resultModal.hidden) {
    if (e.key === 'Escape') hideModal();
    return;
  }
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const size = app.state ? app.state.size : 11;
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    app.keyboardActive = true;
    app.cursor.r = Math.max(0, app.cursor.r - 1);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    app.keyboardActive = true;
    app.cursor.r = Math.min(size - 1, app.cursor.r + 1);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    app.keyboardActive = true;
    app.cursor.c = Math.max(0, app.cursor.c - 1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    app.keyboardActive = true;
    app.cursor.c = Math.min(size - 1, app.cursor.c + 1);
  } else if ((e.key === 'Enter' || e.key === ' ') && document.activeElement === el.canvas) {
    e.preventDefault();
    app.keyboardActive = true;
    handleCellAction(app.cursor.r, app.cursor.c);
  } else if (e.key === '1') {
    handleSkillButtonClick('bomb');
  } else if (e.key === '2') {
    handleSkillButtonClick('freeze');
  } else if (e.key === '3') {
    handleSkillButtonClick('swap');
  } else if (e.key === '4') {
    handleSkillButtonClick('double');
  } else if (e.key === 'Escape' && app.activeSkill) {
    cancelSkillAim();
    setBanner('已取消技能瞄准。');
    syncUi();
  } else if (e.key === 'z' || e.key === 'Z') {
    handleUndo();
  } else if (e.key === 'h' || e.key === 'H') {
    handleHint();
  } else if (e.key === 'r' || e.key === 'R') {
    restartCurrent();
  }
});

// ==================== 按钮事件委托 ====================
el.modeTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const mode = tab.dataset.mode;
    if (mode === 'adventure') startAdventureStage(app.stageId);
    else if (mode === 'lesson') startLesson(app.lessonId);
    else if (mode === 'battle') startBattle();
  });
});

el.btnThreat.addEventListener('click', () => {
  app.threatHints = !app.threatHints;
  progress.threatHints = app.threatHints;
  saveProgress(progress);
  syncUi();
});

el.btnSpeak.addEventListener('click', () => {
  sound.init();
  sound.speak(null, app.lastSpokenText || '欢迎来到萌宠魔法五子棋！');
});

el.btnMute.addEventListener('click', () => {
  progress.muted = sound.toggleMute();
  saveProgress(progress);
  syncUi();
});

el.btnCancelSkill.addEventListener('click', () => {
  cancelSkillAim();
  setBanner('已取消技能瞄准，继续落子吧！');
  syncUi();
});

el.skillGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-skill-id]');
  if (!btn) return;
  sound.init();
  handleSkillButtonClick(btn.dataset.skillId);
});

el.btnUndo.addEventListener('click', handleUndo);
el.btnHint.addEventListener('click', handleHint);
el.btnRestart.addEventListener('click', restartCurrent);

function handleHeroPick(heroId) {
  if (!HEROES[heroId]) return;
  app.heroId = heroId;
  progress.heroId = heroId;
  saveProgress(progress);
  if (app.state) {
    app.state = { ...app.state, heroId };
  }
  sound.playHint();
  setBanner(`已切换出战萌宠：${HEROES[heroId].emoji} ${HEROES[heroId].name}！`);
  syncUi();
}

el.adventureHeroList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-hero-id]');
  if (btn) handleHeroPick(btn.dataset.heroId);
});

el.battleHeroList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-hero-id]');
  if (btn) handleHeroPick(btn.dataset.heroId);
});

el.worldStageList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-stage-id]');
  if (!btn) return;
  sound.init();
  startAdventureStage(Number(btn.dataset.stageId));
});

el.lessonGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-lesson-id]');
  if (!btn) return;
  sound.init();
  startLesson(Number(btn.dataset.lessonId));
});

el.btnNextLesson.addEventListener('click', () => {
  if (app.lessonId < LESSONS.length) startLesson(app.lessonId + 1);
});

el.btnLessonToAdv.addEventListener('click', () => {
  startAdventureStage(app.stageId);
});

el.battlePanel.addEventListener('click', (e) => {
  const ruleBtn = e.target.closest('[data-ruleset]');
  if (ruleBtn) {
    app.battleConfig.ruleset = ruleBtn.dataset.ruleset;
    startBattle();
    return;
  }
  const oppBtn = e.target.closest('[data-opponent]');
  if (oppBtn) {
    app.battleConfig.opponent = oppBtn.dataset.opponent;
    startBattle();
    return;
  }
  const diffBtn = e.target.closest('[data-diff]');
  if (diffBtn) {
    app.battleConfig.difficulty = Number(diffBtn.dataset.diff);
    startBattle();
    return;
  }
  const sizeBtn = e.target.closest('[data-bsize]');
  if (sizeBtn) {
    app.battleConfig.size = Number(sizeBtn.dataset.bsize);
    startBattle();
  }
});

el.btnModalNext.addEventListener('click', () => {
  hideModal();
  if (app.mode === 'adventure' && app.stageId < ADVENTURE_STAGES.length) {
    startAdventureStage(app.stageId + 1);
  }
});

el.btnModalAgain.addEventListener('click', () => {
  hideModal();
  restartCurrent();
});

el.btnModalClose.addEventListener('click', hideModal);

// ==================== 启动游戏 ====================
startAdventureStage(1, false);
requestAnimationFrame(renderFrame);
