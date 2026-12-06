// 森林斗兽棋 (jungle-chess) - Canvas 绘本棋盘渲染、7关互动教学与 AI/亲子双人对战主控制器
import {
  COLS,
  ROWS,
  RED,
  BLUE,
  ANIMALS,
  ANIMAL_LIST,
  DENS,
  isRiver,
  getDenOwner,
  getTrapOwner,
  createInitialState,
  getPieceLegalMoves,
  applyMove,
  countPieces,
  getGameStatus,
  chooseAiMove,
  sanitizeProgress,
} from './engine.js';
import { LESSONS, createLessonState, evaluateLessonMove } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:jungle-chess';
const CELL = 80;
const BOARD_W = COLS * CELL; // 560
const BOARD_H = ROWS * CELL; // 720
const DIFF_NAMES = { 1: '萌新', 2: '进阶', 3: '高手' };

const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

// ---------- 本地进度读写 ----------

function loadProgress() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeProgress(null, LESSONS.length);
    return sanitizeProgress(JSON.parse(raw), LESSONS.length);
  } catch {
    return sanitizeProgress(null, LESSONS.length);
  }
}

function saveProgress(progress) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // 忽略无痕模式或存储受限
  }
}

// ---------- 全局运行状态 ----------

const app = {
  mode: 'lesson', // 'lesson' | 'battle'
  battleType: 'ai', // 'ai' | 'pvp'
  aiDifficulty: 2,
  lessonIndex: 0,
  lessonSolved: false,
  state: createLessonState(LESSONS[0]),
  history: [],
  selected: null, // { r, c } | null
  legalForSelected: [],
  hintMove: null,
  highlightRank: null,
  cursor: { r: 5, c: 3, visible: false },
  aiThinking: false,
  aiTimer: null,
  lessonRevertTimer: null,
  sessionToken: 0,
  progress: loadProgress(),
  // 视觉动效状态
  animMove: null, // { move, startMs, durMs }
  ripples: [],    // [{ r, c, startMs, durMs, color }]
  particles: [],  // [{ x, y, vx, vy, color, size, life, maxLife }]
  hasSpokenWelcome: false,
};

// ---------- DOM 引用 ----------

const el = {
  canvas: document.getElementById('board-canvas'),
  progressBadge: document.getElementById('progress-badge'),
  btnSpeak: document.getElementById('btn-speak'),
  btnMute: document.getElementById('btn-mute'),
  tabLesson: document.getElementById('tab-lesson'),
  tabBattle: document.getElementById('tab-battle'),
  foodChainList: document.getElementById('food-chain-list'),
  blueSideLabel: document.getElementById('blue-side-label'),
  redSideLabel: document.getElementById('red-side-label'),
  blueCount: document.getElementById('blue-count'),
  redCount: document.getElementById('red-count'),
  lessonPanel: document.getElementById('lesson-panel'),
  lessonGrid: document.getElementById('lesson-grid'),
  lessonStatusPill: document.getElementById('lesson-status-pill'),
  lessonBadge: document.getElementById('lesson-badge'),
  lessonTitle: document.getElementById('lesson-title'),
  lessonPrompt: document.getElementById('lesson-prompt'),
  explainCard: document.getElementById('explain-card'),
  explainText: document.getElementById('explain-text'),
  btnNextLesson: document.getElementById('btn-next-lesson'),
  btnGoBattle: document.getElementById('btn-go-battle'),
  battlePanel: document.getElementById('battle-panel'),
  battleRecord: document.getElementById('battle-record'),
  btnModeAi: document.getElementById('btn-mode-ai'),
  btnModePvp: document.getElementById('btn-mode-pvp'),
  diffRow: document.getElementById('diff-row'),
  diffBtns: Array.from(document.querySelectorAll('.diff-btn')),
  turnCardRed: document.getElementById('turn-card-red'),
  turnCardBlue: document.getElementById('turn-card-blue'),
  redRoleTag: document.getElementById('red-role-tag'),
  blueRoleTag: document.getElementById('blue-role-tag'),
  redCaptured: document.getElementById('red-captured'),
  blueCaptured: document.getElementById('blue-captured'),
  statusBanner: document.getElementById('status-banner'),
  btnUndo: document.getElementById('btn-undo'),
  btnHint: document.getElementById('btn-hint'),
  btnRestart: document.getElementById('btn-restart'),
  victoryModal: document.getElementById('victory-modal'),
  modalEmblem: document.getElementById('modal-emblem'),
  modalTitle: document.getElementById('modal-title'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  btnModalAgain: document.getElementById('btn-modal-again'),
  btnModalClose: document.getElementById('btn-modal-close'),
};

const ctx = el.canvas.getContext('2d');

// ---------- 高分屏 Canvas 适配 ----------

function setupCanvasDpr() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  el.canvas.width = Math.round(BOARD_W * dpr);
  el.canvas.height = Math.round(BOARD_H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---------- UI 工具与反馈 ----------

function setStatus(text, tone = 'normal') {
  el.statusBanner.textContent = text;
  el.statusBanner.classList.remove('success', 'warn');
  if (tone === 'success') el.statusBanner.classList.add('success');
  else if (tone === 'warn') el.statusBanner.classList.add('warn');
}

function cancelPendingAi() {
  app.sessionToken++;
  if (app.aiTimer) {
    clearTimeout(app.aiTimer);
    app.aiTimer = null;
  }
  if (app.lessonRevertTimer) {
    clearTimeout(app.lessonRevertTimer);
    app.lessonRevertTimer = null;
  }
  app.aiThinking = false;
}

function cellCenter(r, c) {
  return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
}

function spawnRipple(r, c, color = '#e0f7ff') {
  if (prefersReducedMotion()) return;
  app.ripples.push({ r, c, startMs: performance.now(), durMs: 560, color });
}

function spawnBurst(r, c, colors = ['#f59e0b', '#fbbf24', '#ffffff', '#ef4444'], count = 18) {
  if (prefersReducedMotion()) return;
  const { x, y } = cellCenter(r, c);
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const speed = 1.6 + Math.random() * 3.4;
    app.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 0.8,
      color: colors[i % colors.length],
      size: 3.5 + Math.random() * 3.5,
      life: 0,
      maxLife: 28 + Math.random() * 18,
    });
  }
}

// ---------- 食物链图例条渲染 ----------

function buildFoodChainBar() {
  el.foodChainList.innerHTML = '';
  ANIMAL_LIST.forEach((animal, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chain-chip';
    btn.dataset.rank = String(animal.rank);
    btn.innerHTML = `<span>${animal.short}</span><span class="rank-num">${animal.rank}</span>`;
    btn.title = `${animal.name}(${animal.rank})：${animal.ruleNote}`;
    btn.addEventListener('click', () => {
      sound.playSelect();
      if (app.highlightRank === animal.rank) {
        app.highlightRank = null;
      } else {
        app.highlightRank = animal.rank;
        setStatus(`🐾 ${animal.name}(${animal.rank})：${animal.ruleNote}`);
      }
      updateFoodChainHighlight();
    });
    el.foodChainList.appendChild(btn);

    const arrow = document.createElement('span');
    arrow.className = 'chain-arrow';
    arrow.textContent = '>';
    arrow.setAttribute('aria-hidden', 'true');
    el.foodChainList.appendChild(arrow);

    if (idx === ANIMAL_LIST.length - 1) {
      const loopBtn = document.createElement('button');
      loopBtn.type = 'button';
      loopBtn.className = 'chain-chip special-loop';
      loopBtn.dataset.rank = '8';
      loopBtn.innerHTML = `<span>象</span><span class="rank-num">8</span>`;
      loopBtn.title = '经典特例：小鼠(1)可以吃掉大象(8)，大象不能吃小鼠！';
      loopBtn.addEventListener('click', () => {
        sound.playSelect();
        app.highlightRank = 1;
        setStatus('🐭 经典循环：小鼠(1)专门克制大象(8)，但河里的小鼠不能直接吃岸上大象哦！');
        updateFoodChainHighlight();
      });
      el.foodChainList.appendChild(loopBtn);
    }
  });
}

function updateFoodChainHighlight() {
  const chips = el.foodChainList.querySelectorAll('.chain-chip');
  chips.forEach((chip) => {
    const r = Number(chip.dataset.rank);
    chip.classList.toggle('selected', app.highlightRank === r && !chip.classList.contains('special-loop'));
  });
}

// ---------- 教学关卡列表渲染 ----------

function renderLessonGrid() {
  el.lessonGrid.innerHTML = '';
  const doneSet = new Set(app.progress.completedLessons);

  LESSONS.forEach((lesson, idx) => {
    const done = doneSet.has(lesson.id);
    const active = app.mode === 'lesson' && app.lessonIndex === idx;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lesson-btn${active ? ' active' : ''}${done ? ' done' : ''}`;
    btn.innerHTML = `<span class="lesson-num">${done ? '✓' : lesson.id}</span><span class="lesson-btn-label">${lesson.title}</span>`;
    btn.addEventListener('click', () => {
      sound.playSelect();
      startLesson(idx);
    });
    el.lessonGrid.appendChild(btn);
  });

  const completedCount = app.progress.completedLessons.length;
  el.progressBadge.textContent = `🎓 ${completedCount} / ${LESSONS.length} 关`;
  el.lessonStatusPill.textContent = completedCount === LESSONS.length
    ? '🌟 全部通关！'
    : `已完成 ${completedCount}/${LESSONS.length}`;
}

// ---------- 模式与关卡切换 ----------

function startLesson(index, announceVoice = false) {
  cancelPendingAi();
  app.mode = 'lesson';
  app.lessonIndex = Math.max(0, Math.min(LESSONS.length - 1, index));
  const lesson = LESSONS[app.lessonIndex];
  app.state = createLessonState(lesson);
  app.history = [];
  app.selected = null;
  app.legalForSelected = [];
  app.hintMove = null;
  app.lessonSolved = false;
  app.animMove = null;
  el.victoryModal.hidden = true;

  const firstSample = lesson.sampleMoves[0];
  if (firstSample) {
    app.cursor = { r: firstSample.from.r, c: firstSample.from.c, visible: false };
  }

  el.lessonBadge.textContent = `第 ${lesson.id} 关 · ${lesson.badge}`;
  el.lessonTitle.textContent = lesson.title;
  el.lessonPrompt.textContent = lesson.prompt;
  el.explainCard.hidden = true;

  setStatus(`🎯 ${lesson.prompt}`);
  syncAllUi();

  if (announceVoice) {
    sound.speak(lesson.voiceKey, lesson.prompt);
  }
}

function startBattle() {
  cancelPendingAi();
  app.mode = 'battle';
  app.state = createInitialState();
  app.history = [];
  app.selected = null;
  app.legalForSelected = [];
  app.hintMove = null;
  app.lessonSolved = false;
  app.animMove = null;
  app.cursor = { r: 6, c: 4, visible: false };
  el.victoryModal.hidden = true;

  const modeDesc = app.battleType === 'ai'
    ? `人机对战（电脑：${DIFF_NAMES[app.aiDifficulty]}）`
    : '亲子双人同屏对战';
  setStatus(`⚔️ ${modeDesc}开始！红队先手，点击下方红色动物出发吧！`);
  syncAllUi();
}

function switchMode(newMode) {
  if (newMode === 'lesson') {
    startLesson(app.lessonIndex);
  } else {
    startBattle();
  }
}

// ---------- UI 状态同步 ----------

function formatCapturedList(ranks) {
  if (!ranks || ranks.length === 0) return '尚未吃子';
  const sorted = [...ranks].sort((a, b) => b - a);
  return '已俘：' + sorted.map((r) => `${ANIMALS[r].short}${r}`).join(' ');
}

function syncAllUi() {
  const isLesson = app.mode === 'lesson';
  el.tabLesson.classList.toggle('active', isLesson);
  el.tabLesson.setAttribute('aria-selected', String(isLesson));
  el.tabBattle.classList.toggle('active', !isLesson);
  el.tabBattle.setAttribute('aria-selected', String(!isLesson));

  el.lessonPanel.hidden = !isLesson;
  el.battlePanel.hidden = isLesson;

  const counts = countPieces(app.state.board);
  el.blueCount.textContent = `${counts[BLUE]} 子`;
  el.redCount.textContent = `${counts[RED]} 子`;

  if (isLesson) {
    el.blueSideLabel.textContent = '蓝队靶标（上方）';
    el.redSideLabel.textContent = '红队操作（下方）';
  } else if (app.battleType === 'ai') {
    el.blueSideLabel.textContent = `蓝队 · 电脑（${DIFF_NAMES[app.aiDifficulty]}）`;
    el.redSideLabel.textContent = '红队 · 你（先手）';
  } else {
    el.blueSideLabel.textContent = '蓝队 · 玩家 2（上方）';
    el.redSideLabel.textContent = '红队 · 玩家 1（下方 · 先手）';
  }

  // 对战面板控件同步
  el.btnModeAi.classList.toggle('active', app.battleType === 'ai');
  el.btnModePvp.classList.toggle('active', app.battleType === 'pvp');
  el.diffRow.hidden = app.battleType !== 'ai';
  el.diffBtns.forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.diff) === app.aiDifficulty);
  });

  el.battleRecord.textContent = `人机胜 ${app.progress.aiWins} · 负 ${app.progress.aiLosses}`;
  el.redRoleTag.textContent = app.battleType === 'ai' ? '你（先手）' : '玩家 1';
  el.blueRoleTag.textContent = app.battleType === 'ai'
    ? (app.aiThinking ? '思考中...' : `电脑 · ${DIFF_NAMES[app.aiDifficulty]}`)
    : '玩家 2';

  const status = getGameStatus(app.state);
  el.turnCardRed.classList.toggle('active', !status.over && app.state.turn === RED);
  el.turnCardBlue.classList.toggle('active', !status.over && app.state.turn === BLUE);

  el.redCaptured.textContent = formatCapturedList(app.state.captured[RED]);
  el.blueCaptured.textContent = formatCapturedList(app.state.captured[BLUE]);

  // 悔棋按钮可用性
  el.btnUndo.disabled = app.history.length === 0;
  el.btnHint.disabled = (!isLesson && (status.over || app.aiThinking)) || (isLesson && app.lessonSolved);

  renderLessonGrid();
}

// ---------- 走法音效与动效 ----------

function triggerMoveFeedback(move) {
  if (!prefersReducedMotion()) {
    app.animMove = {
      move,
      startMs: performance.now(),
      durMs: move.isJump ? 320 : 185,
    };
  }

  if (move.winsDen) {
    sound.playVictory();
    spawnBurst(move.to.r, move.to.c, ['#f59e0b', '#fbbf24', '#ef4444', '#ffffff'], 28);
  } else if (move.trapCapture) {
    sound.playTrapSnap();
    spawnBurst(move.to.r, move.to.c, ['#f59e0b', '#fb7185', '#fef08a'], 20);
  } else if (move.ratKillsElephant) {
    sound.playChomp(true);
    spawnBurst(move.to.r, move.to.c, ['#fbbf24', '#38bdf8', '#f43f5e', '#ffffff'], 24);
  } else if (move.isJump) {
    sound.playLeap();
    if (move.captured) {
      setTimeout(() => sound.playChomp(false), 160);
      spawnBurst(move.to.r, move.to.c, ['#f59e0b', '#ef4444', '#fde047'], 16);
    }
  } else if (move.intoWater || isRiver(move.to.r, move.to.c)) {
    sound.playSplash();
    spawnRipple(move.to.r, move.to.c, '#e0f7ff');
    if (move.captured) {
      setTimeout(() => sound.playChomp(false), 90);
    }
  } else if (move.captured) {
    sound.playChomp(false);
    spawnBurst(move.to.r, move.to.c, ['#f97316', '#fde047', '#ffffff'], 14);
  } else {
    sound.playStep();
  }
}

// ---------- 解释为什么无法走到某格（温和寓教于乐） ----------

function explainIllegalTarget(fromR, fromC, toR, toC) {
  const piece = app.state.board[fromR][fromC];
  if (!piece) return;
  const animal = ANIMALS[piece.rank];
  const target = app.state.board[toR][toC];

  if (getDenOwner(toR, toC) === piece.side) {
    sound.playWrong();
    setStatus('🏠 任何动物都不能走进自己家的兽穴哦！去攻占对方的兽穴吧！', 'warn');
    return;
  }

  if (isRiver(toR, toC) && !animal.canSwim) {
    sound.playWrong();
    if (animal.canJump) {
      setStatus(`🌊 ${animal.name}(${animal.rank})不能停在河水里，但能直接点击河对岸一步飞跃过去（河道无小鼠时）！`, 'warn');
    } else {
      setStatus(`🌊 只有小鼠(1)会游泳！${animal.name}(${animal.rank})无法踏进蓝色小河哦！`, 'warn');
    }
    return;
  }

  // 检查狮虎跳河是否被河中小鼠挡住
  if (animal.canJump && ((fromR === toR && Math.abs(toC - fromC) === 3) || (fromC === toC && Math.abs(toR - fromR) === 4))) {
    const dr = Math.sign(toR - fromR);
    const dc = Math.sign(toC - fromC);
    let cr = fromR + dr;
    let cc = fromC + dc;
    let sawRiver = false;
    let sawBlocker = false;
    while (cr !== toR || cc !== toC) {
      if (isRiver(cr, cc)) {
        sawRiver = true;
        if (app.state.board[cr][cc]) sawBlocker = true;
      }
      cr += dr;
      cc += dc;
    }
    if (sawRiver && sawBlocker) {
      sound.playWrong();
      setStatus('🐭 河道里有小鼠挡路，狮子与老虎现在跳不过去哦！', 'warn');
      return;
    }
  }

  // 相邻目标吃不动原因说明
  if (target && target.side !== piece.side && Math.abs(fromR - toR) + Math.abs(fromC - toC) === 1) {
    const fromWater = isRiver(fromR, fromC);
    const toWater = isRiver(toR, toC);
    if (fromWater && !toWater) {
      sound.playWrong();
      setStatus('🌊 河里的小鼠不能直接吃岸上的动物！要先游上空地再吃哦！', 'warn');
      return;
    }
    if (!fromWater && toWater) {
      sound.playWrong();
      setStatus('🌊 岸上的小鼠不能吃河里的小鼠，得先跳进河里再捉它！', 'warn');
      return;
    }
    if (piece.rank === 8 && target.rank === 1) {
      sound.playWrong();
      setStatus('🐭 经典规则：大象(8)不能吃小鼠(1)，反而要小心被小鼠逆袭哦！', 'warn');
      return;
    }
    if (piece.rank < target.rank) {
      sound.playWrong();
      setStatus(`🛡️ ${animal.name}(${animal.rank})等级比${ANIMALS[target.rank].name}(${target.rank})低，打不过它哦！（除非对方掉进我方陷阱）`, 'warn');
      return;
    }
  }
}

// ---------- 执行一步走法 ----------

function executeMove(move) {
  const prevState = app.state;
  const nextState = applyMove(prevState, move);
  if (!nextState) return false;

  app.history.push(prevState);
  app.state = nextState;
  app.selected = null;
  app.legalForSelected = [];
  app.hintMove = null;
  app.highlightRank = null;
  updateFoodChainHighlight();

  triggerMoveFeedback(nextState.lastMove);

  if (app.mode === 'lesson') {
    handleAfterLessonMove(prevState, nextState, nextState.lastMove);
  } else {
    handleAfterBattleMove(nextState, nextState.lastMove);
  }

  syncAllUi();
  return true;
}

function handleAfterLessonMove(prevState, nextState, move) {
  const lesson = LESSONS[app.lessonIndex];
  const res = evaluateLessonMove(prevState, nextState, move, lesson);

  if (res.solved) {
    app.lessonSolved = true;
    if (!app.progress.completedLessons.includes(lesson.id)) {
      app.progress.completedLessons.push(lesson.id);
      app.progress.completedLessons.sort((a, b) => a - b);
      saveProgress(app.progress);
    }

    setStatus(`🎉 ${res.feedback}`, 'success');
    el.explainText.textContent = lesson.explain;
    el.explainCard.hidden = false;

    const isLast = app.lessonIndex === LESSONS.length - 1;
    el.btnNextLesson.hidden = isLast;
    el.btnGoBattle.hidden = !isLast;

    if (!move.winsDen) {
      setTimeout(() => sound.playVictory(), 180);
    }
    spawnBurst(move.to.r, move.to.c, ['#22c55e', '#f59e0b', '#38bdf8', '#ffffff'], 24);
    sound.speak(lesson.voiceKey, lesson.explain);
  } else {
    sound.playWrong();
    setStatus(`💡 ${res.feedback}（即将自动撤回，再试一次！）`, 'warn');
    sound.speak('wrong', res.feedback);
    const token = ++app.sessionToken;
    app.lessonRevertTimer = setTimeout(() => {
      app.lessonRevertTimer = null;
      if (token !== app.sessionToken || app.mode !== 'lesson' || app.lessonSolved) return;
      if (app.history.length > 0) {
        app.state = app.history.pop();
        app.selected = null;
        app.legalForSelected = [];
        syncAllUi();
      }
    }, prefersReducedMotion() ? 450 : 950);
  }
}

function describeMove(move) {
  const sideLabel = move.piece.side === RED ? '红队' : '蓝队';
  const moverName = `${ANIMALS[move.piece.rank].name}(${move.piece.rank})`;
  if (move.winsDen) {
    return `👑 ${sideLabel}${moverName}冲进对方兽穴，一击制胜！`;
  }
  if (move.trapCapture && move.captured) {
    return `⚡ ${sideLabel}${moverName}完成陷阱大反杀，吃掉${ANIMALS[move.captured.rank].name}(${move.captured.rank})！`;
  }
  if (move.ratKillsElephant) {
    return `🐭 不可思议！${sideLabel}小鼠(1)成功逆袭吃掉大象(8)！`;
  }
  if (move.isJump && move.captured) {
    return `🌊 ${sideLabel}${moverName}霸气跳河，一口吃掉${ANIMALS[move.captured.rank].name}(${move.captured.rank})！`;
  }
  if (move.isJump) {
    return `🌊 ${sideLabel}${moverName}帅气飞跃小河！`;
  }
  if (move.intoWater) {
    return `💧 ${sideLabel}小鼠(1)扑通跳进小河游泳！`;
  }
  if (move.captured) {
    return `🐾 ${sideLabel}${moverName}吃掉了${ANIMALS[move.captured.rank].name}(${move.captured.rank})！`;
  }
  return `🐾 ${sideLabel}${moverName}向前移动了一步。`;
}

function handleAfterBattleMove(nextState, move) {
  const status = getGameStatus(nextState);
  const moveDesc = describeMove(move);

  if (status.over) {
    const winnerText = status.winner === RED ? '红队' : '蓝队';
    let reasonText = '成功攻占对方兽穴！';
    if (status.reason === 'eliminated') reasonText = '吃光了对方全部动物！';
    else if (status.reason === 'no_moves') reasonText = '把对手困得无路可走！';

    if (app.battleType === 'ai') {
      if (status.winner === RED) app.progress.aiWins++;
      else if (status.winner === BLUE) app.progress.aiLosses++;
    } else {
      app.progress.pvpGames++;
    }
    saveProgress(app.progress);

    setStatus(`🏆 ${winnerText}获胜！${reasonText}`, 'success');
    el.modalEmblem.textContent = status.winner === RED ? '🏆🦁' : '🎉🐯';
    el.modalTitle.textContent = `${winnerText}大获全胜！`;
    el.modalSubtitle.textContent = `${moveDesc}（${reasonText}）`;
    el.victoryModal.hidden = false;

    if (!move.winsDen) sound.playVictory();
    sound.speak(status.winner === RED ? 'red_win' : 'blue_win');
    return;
  }

  // 特殊招式语音播报
  if (move.ratKillsElephant) sound.speak('rat_beats_elephant');
  else if (move.trapCapture) sound.speak('trap_capture');
  else if (move.isJump) sound.speak('river_jump');

  const nextTurnName = nextState.turn === RED ? '红队' : '蓝队';
  if (app.battleType === 'ai' && nextState.turn === BLUE) {
    setStatus(`${moveDesc} 电脑（${DIFF_NAMES[app.aiDifficulty]}）思考中...`);
    scheduleAiTurn();
  } else {
    setStatus(`${moveDesc} 轮到${nextTurnName}出手！`);
  }
}

function scheduleAiTurn() {
  const token = ++app.sessionToken;
  app.aiThinking = true;
  syncAllUi();

  app.aiTimer = setTimeout(() => {
    app.aiTimer = null;
    if (token !== app.sessionToken || app.mode !== 'battle' || app.battleType !== 'ai') return;
    if (app.state.turn !== BLUE || getGameStatus(app.state).over) {
      app.aiThinking = false;
      syncAllUi();
      return;
    }

    const aiMove = chooseAiMove(app.state, app.aiDifficulty);
    app.aiThinking = false;
    if (aiMove) {
      executeMove(aiMove);
    } else {
      syncAllUi();
    }
  }, prefersReducedMotion() ? 160 : 380);
}

// ---------- 玩家格子交互（点击与键盘共用） ----------

function handleCellInteraction(r, c) {
  if (app.aiThinking) return;

  if (app.mode === 'lesson' && app.lessonSolved) {
    setStatus('✅ 本关已顺利通过！点击“下一关”继续挑战吧！', 'success');
    return;
  }

  const status = getGameStatus(app.state);
  if (status.over) return;

  // 人机模式下只允许操控红队
  if (app.mode === 'battle' && app.battleType === 'ai' && app.state.turn !== RED) return;

  // 若已选中某棋子，先判断是否点击了其合法落点
  if (app.selected) {
    const matchedMove = app.legalForSelected.find((m) => m.to.r === r && m.to.c === c);
    if (matchedMove) {
      executeMove(matchedMove);
      return;
    }
    // 点击自身取消选中
    if (app.selected.r === r && app.selected.c === c) {
      app.selected = null;
      app.legalForSelected = [];
      return;
    }
  }

  // 若点击己方当前回合的棋子 -> 切换选中并高亮合法走法
  const clickedPiece = app.state.board[r][c];
  if (clickedPiece && clickedPiece.side === app.state.turn) {
    sound.playSelect();
    app.selected = { r, c };
    app.legalForSelected = getPieceLegalMoves(app.state, r, c);
    const animal = ANIMALS[clickedPiece.rank];
    if (app.legalForSelected.length === 0) {
      setStatus(`🐾 ${animal.name}(${animal.rank})暂时被挡住了，换一只动物看看吧！`, 'warn');
    } else {
      const hasJump = app.legalForSelected.some((m) => m.isJump);
      setStatus(
        hasJump
          ? `✨ 已选中${animal.name}(${animal.rank})，顺着金色弧线可以一步跳河哦！`
          : `✨ 已选中${animal.name}(${animal.rank})（${animal.ruleNote}）`,
      );
    }
    return;
  }

  // 若先前有选中的棋子但点了非法目标 -> 给孩子温和讲解原因
  if (app.selected) {
    explainIllegalTarget(app.selected.r, app.selected.c, r, c);
  }
}

// ---------- 悔棋 / 提示 / 重开 / 朗读 ----------

function handleUndo() {
  if (app.history.length === 0) return;
  cancelPendingAi();
  el.victoryModal.hidden = true;
  sound.playSelect();

  if (app.mode === 'battle' && app.battleType === 'ai') {
    // 人机模式回退到红队回合
    let restored = app.history.pop();
    while (restored && restored.turn !== RED && app.history.length > 0) {
      restored = app.history.pop();
    }
    app.state = restored || createInitialState();
    setStatus('↩️ 已悔棋！重新思考这一步吧！');
  } else {
    app.state = app.history.pop();
    if (app.mode === 'lesson') {
      app.lessonSolved = false;
      el.explainCard.hidden = true;
      setStatus(`↩️ 已撤销一步。${LESSONS[app.lessonIndex].prompt}`);
    } else {
      const turnName = app.state.turn === RED ? '红队' : '蓝队';
      setStatus(`↩️ 已悔棋！现在轮到${turnName}出手。`);
    }
  }

  app.selected = null;
  app.legalForSelected = [];
  app.hintMove = null;
  app.animMove = null;
  syncAllUi();
}

function handleHint() {
  if (app.aiThinking) return;
  sound.playHint();

  if (app.mode === 'lesson') {
    const lesson = LESSONS[app.lessonIndex];
    if (app.lessonSolved) return;
    cancelPendingAi();

    // 若玩家走错了一步，先帮他恢复到初始状态再演示提示
    if (app.history.length > 0) {
      app.state = createLessonState(lesson);
      app.history = [];
    }
    const sample = lesson.sampleMoves[0];
    if (sample) {
      app.selected = { r: sample.from.r, c: sample.from.c };
      app.legalForSelected = getPieceLegalMoves(app.state, sample.from.r, sample.from.c);
      app.hintMove = sample;
      app.cursor = { r: sample.from.r, c: sample.from.c, visible: false };
    }
    setStatus(`💡 提示：${lesson.hint}`, 'warn');
    sound.speak('hint', lesson.hint);
    syncAllUi();
    return;
  }

  if (getGameStatus(app.state).over) return;
  const suggested = chooseAiMove(app.state, 3);
  if (!suggested) return;

  app.selected = { r: suggested.from.r, c: suggested.from.c };
  app.legalForSelected = getPieceLegalMoves(app.state, suggested.from.r, suggested.from.c);
  app.hintMove = suggested;
  const animal = ANIMALS[suggested.piece.rank];
  const tipText = suggested.winsDen
    ? `好机会！让${animal.name}(${animal.rank})直接冲进对方兽穴拿下胜利！`
    : suggested.captured
      ? `推荐走法：用${animal.name}(${animal.rank})顺着金色箭头吃掉对方${ANIMALS[suggested.captured.rank].name}(${suggested.captured.rank})！`
      : suggested.isJump
        ? `推荐走法：让${animal.name}(${animal.rank})顺着金色弧线飞跃小河！`
        : `推荐走法：移动${animal.name}(${animal.rank})到金色箭头指向的位置！`;
  setStatus(`💡 ${tipText}`, 'warn');
  sound.speak('hint', tipText);
}

function handleRestart() {
  sound.playSelect();
  if (app.mode === 'lesson') {
    startLesson(app.lessonIndex);
  } else {
    startBattle();
  }
}

function handleSpeak() {
  if (app.mode === 'lesson') {
    const lesson = LESSONS[app.lessonIndex];
    if (app.lessonSolved) {
      sound.speak(lesson.voiceKey, lesson.explain);
    } else {
      sound.speak(lesson.voiceKey, lesson.prompt);
    }
  } else {
    sound.speak('welcome', el.statusBanner.textContent);
  }
}

// ---------- 绘本动物头像 Canvas 矢量绘制 ----------

function drawAnimalPortrait(g, rank, cx, cy, scale) {
  g.save();
  g.translate(cx, cy);
  g.scale(scale, scale);

  switch (rank) {
    case 8: { // 大象：大耳朵 + 灰色圆脸 + 弯弯长鼻 + 小象牙
      g.fillStyle = '#8b9eb3';
      g.beginPath();
      g.ellipse(-14, -1, 7.5, 10, -0.2, 0, Math.PI * 2);
      g.ellipse(14, -1, 7.5, 10, 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#e7b5c4';
      g.beginPath();
      g.ellipse(-14, 0, 4, 6.2, -0.2, 0, Math.PI * 2);
      g.ellipse(14, 0, 4, 6.2, 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#9db1c7';
      g.beginPath();
      g.arc(0, -1, 11.5, 0, Math.PI * 2);
      g.fill();
      // 弯鼻
      g.strokeStyle = '#7c92aa';
      g.lineWidth = 4.6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(0, 2);
      g.quadraticCurveTo(0, 11, 5.5, 10.5);
      g.stroke();
      // 小白象牙
      g.fillStyle = '#fffef9';
      g.beginPath();
      g.moveTo(-6, 5);
      g.lineTo(-9, 10);
      g.lineTo(-3.5, 7);
      g.closePath();
      g.moveTo(6, 5);
      g.lineTo(9, 10);
      g.lineTo(3.5, 7);
      g.closePath();
      g.fill();
      // 眼睛
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.5, -3, 1.7, 0, Math.PI * 2);
      g.arc(4.5, -3, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 7: { // 狮子：太阳花蓬松鬃毛 + 暖金脸 + 微笑鼻
      g.fillStyle = '#c96f18';
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12;
        g.beginPath();
        g.arc(Math.cos(a) * 11.5, Math.sin(a) * 11.5 - 1, 5.4, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f6bc52';
      g.beginPath();
      g.arc(-7.5, -9, 3.6, 0, Math.PI * 2);
      g.arc(7.5, -9, 3.6, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(0, -1, 10.2, 0, Math.PI * 2);
      g.fill();
      // 浅色口鼻
      g.fillStyle = '#fff1cc';
      g.beginPath();
      g.ellipse(0, 4, 5.5, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#7c2d12';
      g.beginPath();
      g.moveTo(-3, 1.5);
      g.lineTo(3, 1.5);
      g.lineTo(0, 4.5);
      g.closePath();
      g.fill();
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.2, -2.5, 1.7, 0, Math.PI * 2);
      g.arc(4.2, -2.5, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 6: { // 老虎：橘色圆脸 + 额头三道黑纹 + 白腮帮
      g.fillStyle = '#ea7b24';
      g.beginPath();
      g.arc(-9.5, -9.5, 4.2, 0, Math.PI * 2);
      g.arc(9.5, -9.5, 4.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ff9234';
      g.beginPath();
      g.arc(0, -1, 12, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff5e4';
      g.beginPath();
      g.ellipse(0, 4.5, 7, 4.6, 0, 0, Math.PI * 2);
      g.fill();
      // 额头虎纹
      g.strokeStyle = '#291c14';
      g.lineWidth = 2;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-4, -9.5);
      g.lineTo(4, -9.5);
      g.moveTo(-3, -6.5);
      g.lineTo(3, -6.5);
      g.moveTo(0, -11);
      g.lineTo(0, -5.5);
      g.moveTo(-11, -1);
      g.lineTo(-7.5, 0);
      g.moveTo(11, -1);
      g.lineTo(7.5, 0);
      g.stroke();
      // 鼻子与眼睛
      g.fillStyle = '#9a3412';
      g.beginPath();
      g.moveTo(-2.8, 2);
      g.lineTo(2.8, 2);
      g.lineTo(0, 4.8);
      g.closePath();
      g.fill();
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.5, -1.8, 1.7, 0, Math.PI * 2);
      g.arc(4.5, -1.8, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 5: { // 猎豹：亮金脸 + 棕色斑点 + 灵动泪纹
      g.fillStyle = '#eab308';
      g.beginPath();
      g.arc(-9, -9.5, 3.8, 0, Math.PI * 2);
      g.arc(9, -9.5, 3.8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#facc15';
      g.beginPath();
      g.arc(0, -1, 11.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fef9c3';
      g.beginPath();
      g.ellipse(0, 4.2, 5.5, 4, 0, 0, Math.PI * 2);
      g.fill();
      // 豹纹圆点
      g.fillStyle = '#713f12';
      [[-5.5, -7.5], [0, -9], [5.5, -7.5], [-8.2, -2], [8.2, -2]].forEach(([px, py]) => {
        g.beginPath();
        g.arc(px, py, 1.5, 0, Math.PI * 2);
        g.fill();
      });
      // 眼睛与鼻
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.2, -2, 1.7, 0, Math.PI * 2);
      g.arc(4.2, -2, 1.7, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(-2.4, 2);
      g.lineTo(2.4, 2);
      g.lineTo(0, 4.6);
      g.closePath();
      g.fill();
      break;
    }

    case 4: { // 灰狼：高尖耳 + 蓝灰脸 + 白色面颊
      g.fillStyle = '#64748b';
      g.beginPath();
      g.moveTo(-10, -4);
      g.lineTo(-11, -15);
      g.lineTo(-3, -10);
      g.closePath();
      g.moveTo(10, -4);
      g.lineTo(11, -15);
      g.lineTo(3, -10);
      g.closePath();
      g.fill();
      g.fillStyle = '#7e8fa6';
      g.beginPath();
      g.arc(0, -0.5, 11.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f1f5f9';
      g.beginPath();
      g.ellipse(-4.5, 3.8, 5, 4.5, 0.2, 0, Math.PI * 2);
      g.ellipse(4.5, 3.8, 5, 4.5, -0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.2, -2.2, 1.7, 0, Math.PI * 2);
      g.arc(4.2, -2.2, 1.7, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(0, 3.2, 2.2, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 3: { // 小狗：软萌耷拉双耳 + 暖棕脸 + 开心小舌头
      g.fillStyle = '#9a5b28';
      g.beginPath();
      g.ellipse(-11.5, 0.5, 4.5, 8.8, 0.25, 0, Math.PI * 2);
      g.ellipse(11.5, 0.5, 4.5, 8.8, -0.25, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#d49556';
      g.beginPath();
      g.arc(0, -1, 10.8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fef3dc';
      g.beginPath();
      g.ellipse(0, 3.8, 6.2, 4.6, 0, 0, Math.PI * 2);
      g.fill();
      // 小粉舌头
      g.fillStyle = '#fb7185';
      g.beginPath();
      g.ellipse(0, 7.6, 2.2, 2.6, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#291c14';
      g.beginPath();
      g.arc(-4, -2.2, 1.7, 0, Math.PI * 2);
      g.arc(4, -2.2, 1.7, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(0, 2.2, 2.7, 1.9, 0, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 2: { // 小猫：粉嫩尖尖耳 + 奶油橘脸 + 俏皮胡须
      g.fillStyle = '#f2a663';
      g.beginPath();
      g.moveTo(-10, -4);
      g.lineTo(-10.5, -14.5);
      g.lineTo(-2.5, -9.5);
      g.closePath();
      g.moveTo(10, -4);
      g.lineTo(10.5, -14.5);
      g.lineTo(2.5, -9.5);
      g.closePath();
      g.fill();
      g.fillStyle = '#fda4af';
      g.beginPath();
      g.moveTo(-8.5, -5.5);
      g.lineTo(-9, -11.5);
      g.lineTo(-4.2, -8.5);
      g.closePath();
      g.moveTo(8.5, -5.5);
      g.lineTo(9, -11.5);
      g.lineTo(4.2, -8.5);
      g.closePath();
      g.fill();
      g.fillStyle = '#fbd09c';
      g.beginPath();
      g.arc(0, -0.5, 10.6, 0, Math.PI * 2);
      g.fill();
      // 粉鼻与胡须
      g.fillStyle = '#f43f5e';
      g.beginPath();
      g.arc(0, 2.2, 1.8, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#78350f';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-6, 2);
      g.lineTo(-13, 0.8);
      g.moveTo(-6, 4.2);
      g.lineTo(-13, 4.8);
      g.moveTo(6, 2);
      g.lineTo(13, 0.8);
      g.moveTo(6, 4.2);
      g.lineTo(13, 4.8);
      g.stroke();
      g.fillStyle = '#1e293b';
      g.beginPath();
      g.arc(-4.2, -2, 1.7, 0, Math.PI * 2);
      g.arc(4.2, -2, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }

    case 1: { // 小鼠：超大圆耳朵 + 粉嫩耳芯 + 灵动尖鼻与胡须
      g.fillStyle = '#94a3b8';
      g.beginPath();
      g.arc(-10.5, -8.5, 6.8, 0, Math.PI * 2);
      g.arc(10.5, -8.5, 6.8, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f9a8d4';
      g.beginPath();
      g.arc(-10.5, -8.5, 4.1, 0, Math.PI * 2);
      g.arc(10.5, -8.5, 4.1, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#cbd5e1';
      g.beginPath();
      g.ellipse(0, 1, 9.8, 9.2, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ec4899';
      g.beginPath();
      g.arc(0, 5.2, 2.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#475569';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-5.5, 4.6);
      g.lineTo(-12.5, 3.4);
      g.moveTo(-5.5, 6.6);
      g.lineTo(-12.5, 7.6);
      g.moveTo(5.5, 4.6);
      g.lineTo(12.5, 3.4);
      g.moveTo(5.5, 6.6);
      g.lineTo(12.5, 7.6);
      g.stroke();
      g.fillStyle = '#0f172a';
      g.beginPath();
      g.arc(-3.8, -0.8, 1.7, 0, Math.PI * 2);
      g.arc(3.8, -0.8, 1.7, 0, Math.PI * 2);
      g.fill();
      break;
    }

    default:
      break;
  }

  g.restore();
}

// ---------- 棋盘绘制 ----------

function drawRoundedRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawMeadowAndRivers(now) {
  // 1. 草地格子底图
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = c * CELL;
      const y = r * CELL;
      const isAlt = (r + c) % 2 === 0;
      ctx.fillStyle = isAlt ? '#99ce75' : '#8dc368';
      ctx.fillRect(x, y, CELL, CELL);

      // 细腻的草地边框线
      ctx.strokeStyle = 'rgba(43, 88, 39, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);

      // 装饰性草芽小点（避开河流、陷阱和兽穴）
      if (!isRiver(r, c) && !getDenOwner(r, c) && !getTrapOwner(r, c)) {
        const seed = (r * 13 + c * 7) % 5;
        if (seed === 0 || seed === 3) {
          ctx.strokeStyle = 'rgba(54, 108, 42, 0.25)';
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          const gx = x + 14 + (seed * 13);
          const gy = y + 62;
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx - 3, gy - 6);
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + 3, gy - 5);
          ctx.stroke();
        }
      }
    }
  }

  // 2. 两条 2x3 森林清溪（左侧 cols 1..2, 右侧 cols 4..5, rows 3..5）
  const waveShift = prefersReducedMotion() ? 0 : Math.sin(now / 700) * 4;
  [1, 4].forEach((startCol) => {
    const rx = startCol * CELL;
    const ry = 3 * CELL;
    const rw = 2 * CELL;
    const rh = 3 * CELL;

    // 暖色沙岸边
    ctx.fillStyle = '#e7d5a3';
    drawRoundedRect(ctx, rx + 2, ry + 2, rw - 4, rh - 4, 18);
    ctx.fill();

    // 澄澈渐变溪水
    const grad = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    grad.addColorStop(0, '#4ec1eb');
    grad.addColorStop(0.5, '#2b9bd4');
    grad.addColorStop(1, '#1f7fb8');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, rx + 6, ry + 6, rw - 12, rh - 12, 14);
    ctx.fill();

    // 河流格子辅助虚线（让孩子清楚看出小河是 2×3 = 6 格）
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(rx + CELL, ry + 8);
    ctx.lineTo(rx + CELL, ry + rh - 8);
    ctx.moveTo(rx + 8, ry + CELL);
    ctx.lineTo(rx + rw - 8, ry + CELL);
    ctx.moveTo(rx + 8, ry + CELL * 2);
    ctx.lineTo(rx + rw - 8, ry + CELL * 2);
    ctx.stroke();
    ctx.restore();

    // 闪亮水波纹
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const wx = rx + col * CELL + 24 + (row % 2 === 0 ? waveShift : -waveShift);
        const wy = ry + row * CELL + 28 + col * 16;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + 11, wy - 4, wx + 22, wy);
        ctx.stroke();
      }
    }
    // 小荷叶装饰
    ctx.fillStyle = 'rgba(116, 204, 118, 0.72)';
    ctx.beginPath();
    ctx.arc(rx + 22, ry + rh - 22, 8, 0.35, Math.PI * 2 - 0.25);
    ctx.lineTo(rx + 22, ry + rh - 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // 3. 陷阱格（带警告条纹与“陷阱”标记）
  const allTraps = [
    { r: 0, c: 2, owner: BLUE },
    { r: 0, c: 4, owner: BLUE },
    { r: 1, c: 3, owner: BLUE },
    { r: 8, c: 2, owner: RED },
    { r: 8, c: 4, owner: RED },
    { r: 7, c: 3, owner: RED },
  ];
  for (const t of allTraps) {
    const x = t.c * CELL;
    const y = t.r * CELL;
    const isRed = t.owner === RED;

    ctx.save();
    drawRoundedRect(ctx, x + 5, y + 5, CELL - 10, CELL - 10, 11);
    ctx.fillStyle = isRed ? '#fbe5d6' : '#dcecf9';
    ctx.fill();

    // 警告斜纹裁剪背景
    ctx.clip();
    ctx.strokeStyle = isRed ? 'rgba(217, 56, 41, 0.17)' : 'rgba(31, 102, 193, 0.17)';
    ctx.lineWidth = 6;
    for (let d = -CELL; d < CELL * 2; d += 16) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - CELL, y + CELL);
      ctx.stroke();
    }
    ctx.restore();

    // 边框与陷阱网纹
    ctx.save();
    drawRoundedRect(ctx, x + 5, y + 5, CELL - 10, CELL - 10, 11);
    ctx.strokeStyle = isRed ? '#d9534f' : '#3176c9';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 中心捕兽网圈
    const cx = x + CELL / 2;
    const cy = y + CELL / 2 - 6;
    ctx.strokeStyle = isRed ? 'rgba(185, 28, 28, 0.45)' : 'rgba(29, 78, 216, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.moveTo(cx - 14, cy);
    ctx.lineTo(cx + 14, cy);
    ctx.moveTo(cx, cy - 14);
    ctx.lineTo(cx, cy + 14);
    ctx.stroke();

    ctx.fillStyle = isRed ? '#a82218' : '#1b4f9c';
    ctx.font = '800 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('陷阱', x + CELL / 2, y + CELL - 15);
    ctx.restore();
  }

  // 4. 蓝方兽穴 (0,3) 与 红方兽穴 (8,3)
  [
    { pos: DENS[BLUE], owner: BLUE, label: '蓝穴' },
    { pos: DENS[RED], owner: RED, label: '红穴' },
  ].forEach(({ pos, owner, label }) => {
    const x = pos.c * CELL;
    const y = pos.r * CELL;
    const cx = x + CELL / 2;
    const cy = y + CELL / 2;
    const isRed = owner === RED;
    const pulse = prefersReducedMotion() ? 0.5 : (Math.sin(now / 450) + 1) * 0.5;

    ctx.save();
    // 柔光外圈
    const aura = ctx.createRadialGradient(cx, cy, 10, cx, cy, 38);
    aura.addColorStop(0, isRed ? 'rgba(251, 191, 36, 0.55)' : 'rgba(147, 197, 253, 0.55)');
    aura.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(x, y, CELL, CELL);

    drawRoundedRect(ctx, x + 4, y + 4, CELL - 8, CELL - 8, 14);
    const bg = ctx.createLinearGradient(x, y, x, y + CELL);
    if (isRed) {
      bg.addColorStop(0, '#ef4444');
      bg.addColorStop(1, '#991b1b');
    } else {
      bg.addColorStop(0, '#3b82f6');
      bg.addColorStop(1, '#1e3a8a');
    }
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.72 + pulse * 0.28})`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // 皇冠图标
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 4);
    ctx.lineTo(cx - 17, cy - 11);
    ctx.lineTo(cx - 7, cy - 4);
    ctx.lineTo(cx, cy - 15);
    ctx.lineTo(cx + 7, cy - 4);
    ctx.lineTo(cx + 17, cy - 11);
    ctx.lineTo(cx + 14, cy + 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fffbeb';
    ctx.font = '900 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, y + CELL - 15);
    ctx.restore();
  });
}

function drawCurvedArc(fromPos, toPos, color, now, dashed = true, trimEnd = 24) {
  const p1 = cellCenter(fromPos.r, fromPos.c);
  const p2 = cellCenter(toPos.r, toPos.c);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;
  let cpx = mx;
  let cpy = my;
  if (Math.abs(dy) < 5) {
    cpy = my - Math.min(46, dist * 0.2);
  } else if (Math.abs(dx) < 5) {
    const bowDir = p1.x < BOARD_W / 2 ? 1 : -1;
    cpx = mx + bowDir * Math.min(44, dist * 0.16);
  } else {
    cpx = mx - (dy / dist) * 20;
    cpy = my + (dx / dist) * 20;
  }

  // 让起止端点避开棋子中心，箭头清晰落在目标棋子边缘
  const startAngle = Math.atan2(cpy - p1.y, cpx - p1.x);
  const endAngle = Math.atan2(p2.y - cpy, p2.x - cpx);
  const sx = p1.x + Math.cos(startAngle) * 20;
  const sy = p1.y + Math.sin(startAngle) * 20;
  const ex = p2.x - Math.cos(endAngle) * trimEnd;
  const ey = p2.y - Math.sin(endAngle) * trimEnd;

  ctx.save();
  ctx.lineCap = 'round';
  // 白色柔和外描边，保证在蓝河和绿地上都醒目
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 7.5;
  if (dashed) {
    ctx.setLineDash([10, 8]);
    if (!prefersReducedMotion()) {
      ctx.lineDashOffset = -(now / 32);
    }
  }
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(cpx, cpy, ex, ey);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(cpx, cpy, ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);

  // 末端方向箭头
  const headLen = 14;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(ex + Math.cos(endAngle) * 4, ey + Math.sin(endAngle) * 4);
  ctx.lineTo(ex - headLen * Math.cos(endAngle - 0.5), ey - headLen * Math.sin(endAngle - 0.5));
  ctx.lineTo(ex - headLen * Math.cos(endAngle + 0.5), ey - headLen * Math.sin(endAngle + 0.5));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawTopArrows(now) {
  // 第 5 关专项视觉教学：蓝虎威胁跳河虚线（拦住后自动消失！）
  if (app.mode === 'lesson' && LESSONS[app.lessonIndex].dangerArc) {
    const arc = LESSONS[app.lessonIndex].dangerArc;
    const tigerMoves = getPieceLegalMoves(app.state, arc.from.r, arc.from.c);
    const stillThreat = tigerMoves.some((m) => m.isJump && m.to.r === arc.to.r && m.to.c === arc.to.c);
    if (stillThreat) {
      drawCurvedArc(arc.from, arc.to, 'rgba(220, 38, 38, 0.92)', now, true, 30);
    }
  }

  // 选中狮/虎的跳河飞跃弧线
  for (const m of app.legalForSelected) {
    if (m.isJump) {
      drawCurvedArc(m.from, m.to, '#f59e0b', now, true, m.captured ? 30 : 14);
    }
  }

  // 提示指引箭头
  if (app.hintMove) {
    drawCurvedArc(app.hintMove.from, app.hintMove.to, '#10b981', now, false, 24);
  }
}

function drawOverlays(now) {
  const pulse = prefersReducedMotion() ? 0.6 : (Math.sin(now / 260) + 1) * 0.5;

  // 1. 上一步落子轨迹底色
  if (app.state.lastMove) {
    const { from, to } = app.state.lastMove;
    ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
    ctx.fillRect(from.c * CELL + 2, from.r * CELL + 2, CELL - 4, CELL - 4);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
    ctx.fillRect(to.c * CELL + 2, to.r * CELL + 2, CELL - 4, CELL - 4);
  }

  // 2. 选中格子高亮
  if (app.selected) {
    const { r, c } = app.selected;
    ctx.save();
    drawRoundedRect(ctx, c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 12);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
    ctx.fill();
    ctx.restore();
  }

  // 3. 合法走法目标高亮（可吃目标准星与空地光点）
  for (const m of app.legalForSelected) {
    const { x, y } = cellCenter(m.to.r, m.to.c);
    ctx.save();
    if (m.winsDen) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(x, y, 31 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (m.captured) {
      ctx.strokeStyle = m.ratKillsElephant || m.trapCapture ? '#f59e0b' : '#ef4444';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 31 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(254, 243, 199, ${0.55 + pulse * 0.3})`;
      ctx.beginPath();
      ctx.arc(x, y, 13 + pulse * 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. 水花扩散波纹
  app.ripples = app.ripples.filter((rp) => now - rp.startMs < rp.durMs);
  for (const rp of app.ripples) {
    const prog = (now - rp.startMs) / rp.durMs;
    const { x, y } = cellCenter(rp.r, rp.c);
    ctx.save();
    ctx.strokeStyle = rp.color;
    ctx.globalAlpha = 1 - prog;
    ctx.lineWidth = 3 * (1 - prog * 0.5);
    ctx.beginPath();
    ctx.arc(x, y, 14 + prog * 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawPieceToken(piece, cx, cy, opts = {}) {
  const {
    isSelected = false,
    inWater = false,
    trappedWeak = false,
    legendPulse = false,
    liftY = 0,
    shadowScale = 1,
    now = 0,
  } = opts;

  const isRed = piece.side === RED;
  const animal = ANIMALS[piece.rank];
  const radius = 31;
  const py = cy - liftY - (isSelected ? 4 : 0);

  ctx.save();

  // 河中游泳水环
  if (inWater && liftY === 0) {
    const wave = prefersReducedMotion() ? 0 : Math.sin(now / 300) * 1.8;
    ctx.strokeStyle = 'rgba(224, 247, 255, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy + 2, radius + 3.5 + wave, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 立体投影
  ctx.fillStyle = 'rgba(24, 38, 22, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 7, radius * 0.92 * shadowScale, radius * 0.72 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 图例点击高亮光环
  if (legendPulse) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, py, radius + 5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 棋子外圈（红队朱红 vs 蓝队宝蓝）
  const rimGrad = ctx.createLinearGradient(cx - radius, py - radius, cx + radius, py + radius);
  if (isRed) {
    rimGrad.addColorStop(0, '#f45b4e');
    rimGrad.addColorStop(0.55, '#d63327');
    rimGrad.addColorStop(1, '#991b1b');
  } else {
    rimGrad.addColorStop(0, '#4d92ec');
    rimGrad.addColorStop(0.55, '#1f64c2');
    rimGrad.addColorStop(1, '#153d82');
  }
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(cx, py, radius, 0, Math.PI * 2);
  ctx.fill();

  // 棋子边缘轮廓（色弱友好：蓝队外圈附精致虚线内环区分）
  ctx.strokeStyle = isSelected ? '#fde047' : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = isSelected ? 3 : 1.6;
  ctx.stroke();

  if (!isRed) {
    ctx.save();
    ctx.strokeStyle = 'rgba(219, 234, 254, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, py, radius - 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 暖象牙色内盘
  ctx.fillStyle = '#fffdf7';
  ctx.beginPath();
  ctx.arc(cx, py, radius - 5.2, 0, Math.PI * 2);
  ctx.fill();

  // 绘本动物卡通头像
  drawAnimalPortrait(ctx, piece.rank, cx, py - 6.5, 0.92);

  // 底部清晰汉字动物名
  ctx.fillStyle = isRed ? '#b91c1c' : '#1d4ed8';
  ctx.font = '900 15px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(animal.short, cx, py + 15.5);

  // 右上角圆润数字等级徽章 (1-8)
  const bx = cx + 21;
  const by = py - 21;
  ctx.fillStyle = isRed ? '#b91c1c' : '#1d4ed8';
  ctx.beginPath();
  ctx.arc(bx, by, 10.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fffdf7';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 12px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(piece.rank), bx, by + 0.5);

  // 敌方棋子掉进陷阱时显示醒目“力0”徽章，直观呈现陷阱削弱规则！
  if (trappedWeak) {
    const tx = cx - 20;
    const ty = py - 20;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(tx, ty, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#451a03';
    ctx.font = '900 10px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('力0', tx, ty + 0.5);
  }

  ctx.restore();
}

function drawPiecesAndEffects(now) {
  let activeAnim = null;
  if (app.animMove) {
    const elapsed = now - app.animMove.startMs;
    if (elapsed < app.animMove.durMs) {
      activeAnim = { ...app.animMove, t: Math.min(1, elapsed / app.animMove.durMs) };
    } else {
      app.animMove = null;
    }
  }

  // 绘制棋盘上静止棋子
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = app.state.board[r][c];
      if (!piece) continue;
      if (activeAnim && activeAnim.move.to.r === r && activeAnim.move.to.c === c) {
        continue; // 正在飞行的棋子最后绘制在最顶层
      }
      const { x, y } = cellCenter(r, c);
      const isSelected = Boolean(app.selected && app.selected.r === r && app.selected.c === c);
      const trapOwner = getTrapOwner(r, c);
      const trappedWeak = Boolean(trapOwner && trapOwner !== piece.side);
      drawPieceToken(piece, x, y, {
        isSelected,
        inWater: isRiver(r, c),
        trappedWeak,
        legendPulse: app.highlightRank === piece.rank,
        now,
      });
    }
  }

  // 绘制运动中棋子（跳河为优雅抛物线飞跃）
  if (activeAnim) {
    const { move, t } = activeAnim;
    const ease = 1 - Math.pow(1 - t, 3);
    const p1 = cellCenter(move.from.r, move.from.c);
    const p2 = cellCenter(move.to.r, move.to.c);
    const x = p1.x + (p2.x - p1.x) * ease;
    const y = p1.y + (p2.y - p1.y) * ease;
    const liftY = move.isJump ? Math.sin(t * Math.PI) * 44 : Math.sin(t * Math.PI) * 8;
    const shadowScale = move.isJump ? 1 - Math.sin(t * Math.PI) * 0.28 : 1;
    drawPieceToken(move.piece, x, y, {
      liftY,
      shadowScale,
      now,
    });
  }

  // 键盘导航光标
  if (app.cursor.visible) {
    const x = app.cursor.c * CELL + 4;
    const y = app.cursor.r * CELL + 4;
    ctx.save();
    drawRoundedRect(ctx, x, y, CELL - 8, CELL - 8, 12);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([8, 4]);
    ctx.stroke();
    ctx.restore();
  }

  // 粒子烟花特效
  const alive = [];
  for (const p of app.particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.12;
    p.life += 1;
    if (p.life < p.maxLife) {
      alive.push(p);
      ctx.save();
      ctx.globalAlpha = 1 - p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - p.life / p.maxLife * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  app.particles = alive;
}

function renderFrame(now) {
  ctx.clearRect(0, 0, BOARD_W, BOARD_H);
  drawMeadowAndRivers(now);
  drawOverlays(now);
  drawPiecesAndEffects(now);
  drawTopArrows(now);
  requestAnimationFrame(renderFrame);
}

// ---------- 事件绑定 ----------

function bindEvents() {
  // 画布指针点击
  el.canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.init();
    const rect = el.canvas.getBoundingClientRect();
    const scaleX = BOARD_W / rect.width;
    const scaleY = BOARD_H / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const c = Math.floor(x / CELL);
    const r = Math.floor(y / CELL);
    if (r >= 0 && r < ROWS && c >= 0 && c < COLS) {
      app.cursor = { r, c, visible: false };
      handleCellInteraction(r, c);
    }
  });

  // 键盘支持：方向键移动光标、Enter/Space 选子落子、Escape 取消、Z 悔棋、H 提示
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      app.cursor.visible = true;
      if (e.key === 'ArrowUp') app.cursor.r = (app.cursor.r + ROWS - 1) % ROWS;
      if (e.key === 'ArrowDown') app.cursor.r = (app.cursor.r + 1) % ROWS;
      if (e.key === 'ArrowLeft') app.cursor.c = (app.cursor.c + COLS - 1) % COLS;
      if (e.key === 'ArrowRight') app.cursor.c = (app.cursor.c + 1) % COLS;
      el.canvas.focus({ preventScroll: true });
      return;
    }

    const activeTag = document.activeElement?.tagName;
    if ((e.key === 'Enter' || e.key === ' ') && app.cursor.visible && activeTag !== 'BUTTON' && activeTag !== 'A') {
      e.preventDefault();
      sound.init();
      handleCellInteraction(app.cursor.r, app.cursor.c);
      return;
    }

    if (e.key === 'Escape') {
      app.selected = null;
      app.legalForSelected = [];
      app.hintMove = null;
      el.victoryModal.hidden = true;
      return;
    }

    if ((e.key === 'z' || e.key === 'Z') && !e.altKey) {
      e.preventDefault();
      handleUndo();
      return;
    }

    if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleHint();
    }
  });

  // 模式 Tabs
  el.tabLesson.addEventListener('click', () => {
    sound.playSelect();
    switchMode('lesson');
  });
  el.tabBattle.addEventListener('click', () => {
    sound.playSelect();
    switchMode('battle');
  });

  // 对战子模式与 3 档难度
  el.btnModeAi.addEventListener('click', () => {
    sound.playSelect();
    app.battleType = 'ai';
    startBattle();
  });
  el.btnModePvp.addEventListener('click', () => {
    sound.playSelect();
    app.battleType = 'pvp';
    startBattle();
  });
  el.diffBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playSelect();
      app.aiDifficulty = Number(btn.dataset.diff) || 2;
      startBattle();
    });
  });

  // 过关导航按钮
  el.btnNextLesson.addEventListener('click', () => {
    sound.playSelect();
    if (app.lessonIndex < LESSONS.length - 1) {
      startLesson(app.lessonIndex + 1, false);
    }
  });
  el.btnGoBattle.addEventListener('click', () => {
    sound.playSelect();
    switchMode('battle');
  });

  // 通用操作按钮
  el.btnUndo.addEventListener('click', handleUndo);
  el.btnHint.addEventListener('click', handleHint);
  el.btnRestart.addEventListener('click', handleRestart);
  el.btnSpeak.addEventListener('click', handleSpeak);
  el.btnMute.addEventListener('click', () => {
    const muted = sound.toggleMute();
    el.btnMute.textContent = muted ? '🔇 已静音' : '🔈 音效开';
    el.btnMute.setAttribute('aria-pressed', String(muted));
    el.btnMute.classList.toggle('muted', muted);
  });

  // 结算弹窗按钮
  el.btnModalAgain.addEventListener('click', () => {
    sound.playSelect();
    startBattle();
  });
  el.btnModalClose.addEventListener('click', () => {
    sound.playSelect();
    el.victoryModal.hidden = true;
  });

  window.addEventListener('resize', setupCanvasDpr);
}

// ---------- 初始化启动 ----------

function init() {
  setupCanvasDpr();
  buildFoodChainBar();
  bindEvents();

  // 默认定位到第一个未通关的教学关；全通关则从第 1 关方便回顾
  const doneSet = new Set(app.progress.completedLessons);
  const firstPending = LESSONS.findIndex((l) => !doneSet.has(l.id));
  startLesson(firstPending >= 0 ? firstPending : 0, false);

  requestAnimationFrame(renderFrame);
}

init();
