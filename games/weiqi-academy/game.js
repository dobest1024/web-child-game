// 围棋小博士 (weiqi-academy) - 榧木棋盘 Canvas 渲染、互动教学与人机/双人对弈控制器
import {
  SIZE,
  EMPTY,
  BLACK,
  WHITE,
  STAR_POINTS,
  createGameState,
  cloneGameState,
  getAllGroups,
  playMove,
  passTurn,
  scoreBoard,
  chooseAiMove,
  sanitizeProgress,
  isLegalMove,
} from './engine.js';
import { LESSONS, createLessonState, stepLesson } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:weiqi-academy';
const COL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];

class WeiqiAcademyApp {
  constructor() {
    this.mode = 'lesson'; // 'lesson' | 'capture' | 'standard'
    this.opponentType = 'ai-1'; // 'ai-1' | 'ai-2' | 'pvp'
    this.captureTarget = 3; // 3 | 5
    this.lessonIdx = 0;

    this.state = createLessonState(LESSONS[0]);
    this.history = [];
    this.lessonStepIndex = 0;
    this.lessonMistakes = 0;
    this.lessonHintsUsed = 0;
    this.lessonRefuted = false;
    this.lessonClearedNow = false;

    this.showLiberties = true;
    this.showTerritory = false;
    this.isBusy = false;
    this.aiTimer = null;
    this.toastTimer = null;

    this.hoverCell = null; // { r, c }
    this.cursorCell = { r: 4, c: 4 };
    this.cursorActive = false;
    this.hintCell = null; // { r, c }
    this.lastSpokenText = '';
    this.lastSpokenKey = 'welcome';

    this.captureEffects = []; // [{ r, c, color, start }]
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.woodCache = null;
    this.woodCacheSize = 0;

    this.progress = this.loadProgress();
    this.cacheDOM();
    this.bindEvents();
    this.renderLessonList();
    this.startLesson(0, false);
    this.startRenderLoop();
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LESSONS.length);
    } catch {
      return sanitizeProgress(null, LESSONS.length);
    }
  }

  saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // 忽略隐私模式存储限制
    }
  }

  cacheDOM() {
    this.progressBadge = document.getElementById('progress-badge');
    this.btnMute = document.getElementById('btn-mute');

    this.tabButtons = Array.from(document.querySelectorAll('.mode-tab'));

    this.lessonBanner = document.getElementById('lesson-banner');
    this.lessonStepBadge = document.getElementById('lesson-step-badge');
    this.lessonStarsView = document.getElementById('lesson-stars-view');
    this.lessonGoalText = document.getElementById('lesson-goal-text');

    this.battleBanner = document.getElementById('battle-banner');
    this.cardBlack = document.getElementById('card-black');
    this.cardWhite = document.getElementById('card-white');
    this.labelBlack = document.getElementById('label-black');
    this.subBlack = document.getElementById('sub-black');
    this.scoreBlack = document.getElementById('score-black');
    this.labelWhite = document.getElementById('label-white');
    this.subWhite = document.getElementById('sub-white');
    this.scoreWhite = document.getElementById('score-white');
    this.turnPill = document.getElementById('turn-pill');

    this.canvas = document.getElementById('goban-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.boardToast = document.getElementById('board-toast');

    this.btnLiberties = document.getElementById('btn-liberties');
    this.btnUndo = document.getElementById('btn-undo');
    this.btnPass = document.getElementById('btn-pass');
    this.btnHint = document.getElementById('btn-hint');
    this.btnSpeak = document.getElementById('btn-speak');
    this.btnRestart = document.getElementById('btn-restart');

    this.panelLesson = document.getElementById('panel-lesson');
    this.lessonGrid = document.getElementById('lesson-grid');
    this.lessonFeedback = document.getElementById('lesson-feedback');
    this.explainCard = document.getElementById('explain-card');
    this.explainTitle = document.getElementById('explain-title');
    this.explainBody = document.getElementById('explain-body');
    this.btnNextLesson = document.getElementById('btn-next-lesson');
    this.btnReplayLesson = document.getElementById('btn-replay-lesson');

    this.panelBattle = document.getElementById('panel-battle');
    this.battlePanelTitle = document.getElementById('battle-panel-title');
    this.battleRecordBadge = document.getElementById('battle-record-badge');
    this.opponentBtns = Array.from(document.querySelectorAll('[data-opponent]'));
    this.captureTargetGroup = document.getElementById('capture-target-group');
    this.targetBtns = Array.from(document.querySelectorAll('[data-target]'));
    this.captureProgressBox = document.getElementById('capture-progress-box');
    this.capBarBlack = document.getElementById('cap-bar-black');
    this.capBarWhite = document.getElementById('cap-bar-white');
    this.capNumBlack = document.getElementById('cap-num-black');
    this.capNumWhite = document.getElementById('cap-num-white');

    this.standardInfoBox = document.getElementById('standard-info-box');
    this.stdCapBlack = document.getElementById('std-cap-black');
    this.stdCapWhite = document.getElementById('std-cap-white');
    this.stdMoveCount = document.getElementById('std-move-count');
    this.btnTerritoryToggle = document.getElementById('btn-territory-toggle');
    this.btnScoreNow = document.getElementById('btn-score-now');
    this.battleFeedback = document.getElementById('battle-feedback');
    this.battleTipsList = document.getElementById('battle-tips-list');

    this.resultModal = document.getElementById('result-modal');
    this.modalEmoji = document.getElementById('modal-emoji');
    this.modalTitle = document.getElementById('modal-title');
    this.modalSummary = document.getElementById('modal-summary');
    this.modalBreakdown = document.getElementById('modal-breakdown');
    this.btnModalInspect = document.getElementById('btn-modal-inspect');
    this.btnModalAgain = document.getElementById('btn-modal-again');
  }

  bindEvents() {
    this.btnMute.addEventListener('click', () => {
      sound.init();
      const muted = sound.toggleMute();
      this.btnMute.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    for (const tab of this.tabButtons) {
      tab.addEventListener('click', () => {
        sound.init();
        this.switchMode(tab.dataset.mode);
      });
    }

    for (const btn of this.opponentBtns) {
      btn.addEventListener('click', () => {
        sound.init();
        this.opponentType = btn.dataset.opponent;
        this.updateSettingButtons();
        this.startBattle(this.mode);
      });
    }

    for (const btn of this.targetBtns) {
      btn.addEventListener('click', () => {
        sound.init();
        this.captureTarget = Number(btn.dataset.target) || 3;
        this.updateSettingButtons();
        this.startBattle('capture');
      });
    }

    this.btnLiberties.addEventListener('click', () => {
      sound.init();
      this.toggleLiberties();
    });

    this.btnUndo.addEventListener('click', () => {
      sound.init();
      this.undo();
    });

    this.btnPass.addEventListener('click', () => {
      sound.init();
      this.handlePass();
    });

    this.btnHint.addEventListener('click', () => {
      sound.init();
      this.showHint();
    });

    this.btnSpeak.addEventListener('click', () => {
      sound.init();
      this.speakCurrentPrompt();
    });

    this.btnRestart.addEventListener('click', () => {
      sound.init();
      if (this.mode === 'lesson') {
        this.startLesson(this.lessonIdx, false);
      } else {
        this.startBattle(this.mode);
      }
    });

    this.btnNextLesson.addEventListener('click', () => {
      sound.init();
      const next = (this.lessonIdx + 1) % LESSONS.length;
      this.startLesson(next, true);
    });

    this.btnReplayLesson.addEventListener('click', () => {
      sound.init();
      this.startLesson(this.lessonIdx, false);
    });

    this.btnTerritoryToggle.addEventListener('click', () => {
      sound.init();
      this.showTerritory = !this.showTerritory;
      this.btnTerritoryToggle.classList.toggle('active', this.showTerritory);
      this.btnTerritoryToggle.textContent = this.showTerritory ? '🗺️ 关闭地盘' : '🗺️ 预览地盘';
      this.draw();
    });

    this.btnScoreNow.addEventListener('click', () => {
      sound.init();
      this.finishStandardByScore();
    });

    this.btnModalInspect.addEventListener('click', () => {
      this.resultModal.hidden = true;
    });

    this.btnModalAgain.addEventListener('click', () => {
      sound.init();
      this.resultModal.hidden = true;
      this.startBattle(this.mode);
    });

    this.resultModal.addEventListener('click', (e) => {
      if (e.target === this.resultModal) {
        this.resultModal.hidden = true;
      }
    });

    // Canvas 指针交互（兼容触摸与鼠标）
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const cell = this.pointerToCell(e);
      if (
        (cell && (!this.hoverCell || cell.r !== this.hoverCell.r || cell.c !== this.hoverCell.c)) ||
        (!cell && this.hoverCell)
      ) {
        this.hoverCell = cell;
        this.draw();
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (this.hoverCell) {
        this.hoverCell = null;
        this.draw();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.init();
      const cell = this.pointerToCell(e);
      if (!cell) return;
      this.cursorCell = { r: cell.r, c: cell.c };
      this.cursorActive = false;
      this.handleBoardClick(cell.r, cell.c);
    });

    // 键盘操作支持：方向键 + Enter/Space 落子，P 虚着，Z 悔棋，H 提示，L 气数
    window.addEventListener('keydown', (e) => {
      if (!this.resultModal.hidden) {
        if (e.key === 'Escape') {
          this.resultModal.hidden = true;
        }
        return;
      }

      const tag = document.activeElement?.tagName;
      const isControlFocused = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT';

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.cursorActive = true;
        if (e.key === 'ArrowUp') this.cursorCell.r = (this.cursorCell.r + SIZE - 1) % SIZE;
        if (e.key === 'ArrowDown') this.cursorCell.r = (this.cursorCell.r + 1) % SIZE;
        if (e.key === 'ArrowLeft') this.cursorCell.c = (this.cursorCell.c + SIZE - 1) % SIZE;
        if (e.key === 'ArrowRight') this.cursorCell.c = (this.cursorCell.c + 1) % SIZE;
        this.draw();
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && !isControlFocused) {
        e.preventDefault();
        sound.init();
        this.cursorActive = true;
        this.handleBoardClick(this.cursorCell.r, this.cursorCell.c);
        return;
      }

      if (e.key === 'z' || e.key === 'Z') {
        if (!e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          sound.init();
          this.undo();
        }
        return;
      }

      if ((e.key === 'p' || e.key === 'P') && this.mode !== 'lesson') {
        e.preventDefault();
        sound.init();
        this.handlePass();
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        sound.init();
        this.showHint();
        return;
      }

      if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        sound.init();
        this.toggleLiberties();
      }
    });

    window.addEventListener('resize', () => {
      this.woodCache = null;
      this.draw();
    });

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => {
        this.woodCache = null;
        this.draw();
      });
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  switchMode(newMode) {
    clearTimeout(this.aiTimer);
    this.isBusy = false;
    this.resultModal.hidden = true;
    this.mode = newMode;

    for (const tab of this.tabButtons) {
      const active = tab.dataset.mode === newMode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }

    if (newMode === 'lesson') {
      this.startLesson(this.lessonIdx, false);
    } else {
      this.startBattle(newMode);
    }
  }

  startLesson(idx, speakIntro = false) {
    clearTimeout(this.aiTimer);
    this.isBusy = false;
    this.mode = 'lesson';
    this.lessonIdx = Math.max(0, Math.min(LESSONS.length - 1, idx));
    const lesson = LESSONS[this.lessonIdx];

    this.state = createLessonState(lesson);
    this.history = [];
    this.lessonStepIndex = 0;
    this.lessonMistakes = 0;
    this.lessonHintsUsed = 0;
    this.lessonRefuted = false;
    this.lessonClearedNow = false;
    this.showTerritory = false;
    this.hintCell = null;
    this.captureEffects = [];

    this.lessonBanner.hidden = false;
    this.battleBanner.hidden = true;
    this.panelLesson.hidden = false;
    this.panelBattle.hidden = true;
    this.btnPass.hidden = true;
    this.explainCard.hidden = true;

    this.lessonStepBadge.textContent = `第 ${lesson.id} / ${LESSONS.length} 关 · ${lesson.concept}`;
    this.lessonGoalText.textContent = lesson.goalText;
    this.setLessonFeedback('点击棋盘交叉点落子！亮着红字「1」的棋子表示只剩最后 1 口气哦。', '');

    this.lastSpokenKey = lesson.voiceKey;
    this.lastSpokenText = `${lesson.title}。${lesson.goalText}`;
    if (speakIntro) {
      sound.speak(null, this.lastSpokenText);
    }

    this.updateHeaderProgress();
    this.renderLessonList();
    this.updateActionButtons();
    this.draw();
  }

  startBattle(battleMode) {
    clearTimeout(this.aiTimer);
    this.isBusy = false;
    this.mode = battleMode; // 'capture' | 'standard'
    this.showTerritory = false;
    this.hintCell = null;
    this.captureEffects = [];
    this.history = [];
    this.resultModal.hidden = true;

    this.state = createGameState({
      mode: battleMode,
      captureTarget: this.captureTarget,
      komi: 5.5,
    });

    this.lessonBanner.hidden = true;
    this.battleBanner.hidden = false;
    this.panelLesson.hidden = true;
    this.panelBattle.hidden = false;
    this.btnPass.hidden = false;

    const isCapture = battleMode === 'capture';
    this.battlePanelTitle.textContent = isCapture ? '⚔️ 吃子大战设置' : '🏁 9×9 标准对弈';
    this.captureTargetGroup.hidden = !isCapture;
    this.captureProgressBox.hidden = !isCapture;
    this.standardInfoBox.hidden = isCapture;

    this.btnTerritoryToggle.classList.remove('active');
    this.btnTerritoryToggle.textContent = '🗺️ 预览地盘';

    this.battleTipsList.innerHTML = isCapture
      ? `<li>亮起红字 <strong>1</strong> 代表被叫吃！抓紧吃掉对手或连回同伴长气。</li>
         <li>不能下在没气又提不到子的「禁着点」，也不能违反「打劫禁手」。</li>
         <li>方向键移动、回车落子；按 <strong>Z</strong> 悔棋，<strong>H</strong> 请博士提示。</li>`
      : `<li>双方各占地盘：棋子数 + 围住的空交叉点数，白棋贴 <strong>5.5 目</strong>。</li>
         <li>觉得棋盘地盘都围稳了，双方连续点 <strong>⏭️ 虚着</strong> 或直接点 <strong>📊 结束点目</strong> 算胜负。</li>
         <li>记得做出「两只真眼」保护自己的大龙，不要填掉自己的真眼哦！</li>`;

    const initMsg = isCapture
      ? `吃子大战开始！黑棋先手，率先提掉对方 ${this.captureTarget} 颗棋子即可获胜！`
      : '9×9 标准对弈开始！黑棋先手，可先占星位和角部，围出更大的地盘吧！';
    this.setBattleFeedback(initMsg, '');
    this.lastSpokenKey = 'welcome';
    this.lastSpokenText = initMsg;

    this.updateSettingButtons();
    this.updateBattleUI();
    this.updateHeaderProgress();
    this.updateActionButtons();
    this.draw();
  }

  updateSettingButtons() {
    for (const btn of this.opponentBtns) {
      btn.classList.toggle('active', btn.dataset.opponent === this.opponentType);
    }
    for (const btn of this.targetBtns) {
      btn.classList.toggle('active', Number(btn.dataset.target) === this.captureTarget);
    }
  }

  updateHeaderProgress() {
    const clearedCount = Object.keys(this.progress.lessons).length;
    this.progressBadge.textContent = `🎓 ${clearedCount} / ${LESSONS.length} 关`;

    if (this.mode === 'lesson') {
      const lesson = LESSONS[this.lessonIdx];
      const stars = this.progress.lessons[lesson.id] || 0;
      this.lessonStarsView.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    } else if (this.mode === 'capture') {
      this.battleRecordBadge.textContent = `已胜 ${this.progress.captureWins} 局`;
    } else {
      this.battleRecordBadge.textContent = `已胜 ${this.progress.standardWins} 局`;
    }
  }

  renderLessonList() {
    this.lessonGrid.innerHTML = '';
    LESSONS.forEach((lesson, idx) => {
      const stars = this.progress.lessons[lesson.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lesson-item';
      if (idx === this.lessonIdx) btn.classList.add('active');
      if (stars > 0) btn.classList.add('cleared');

      const main = document.createElement('span');
      main.className = 'lesson-item-main';

      const num = document.createElement('span');
      num.className = 'lesson-num';
      num.textContent = String(lesson.id);

      const name = document.createElement('span');
      name.className = 'lesson-name';
      name.textContent = lesson.shortTitle;

      main.appendChild(num);
      main.appendChild(name);

      const mark = document.createElement('span');
      mark.className = 'lesson-mark';
      mark.textContent = stars > 0 ? '★'.repeat(stars) : '挑战';

      btn.appendChild(main);
      btn.appendChild(mark);

      btn.addEventListener('click', () => {
        sound.init();
        this.startLesson(idx, false);
      });

      this.lessonGrid.appendChild(btn);
    });
  }

  updateActionButtons() {
    this.btnUndo.disabled = this.isBusy || this.history.length === 0;
    this.btnPass.disabled = this.isBusy || this.state.gameOver || this.mode === 'lesson';
    this.btnHint.disabled = this.isBusy || this.state.gameOver;
    this.btnLiberties.classList.toggle('active', this.showLiberties);
    this.btnLiberties.setAttribute('aria-pressed', String(this.showLiberties));
    this.btnLiberties.textContent = this.showLiberties ? '👁️ 气数：开' : '👁️ 气数：关';
  }

  updateBattleUI() {
    const isPvp = this.opponentType === 'pvp';
    const isAi2 = this.opponentType === 'ai-2';
    this.labelBlack.textContent = isPvp ? '黑棋（玩家 1）' : '黑棋（我方）';
    this.subBlack.textContent = '先手执黑';
    this.labelWhite.textContent = isPvp ? '白棋（玩家 2）' : '白棋（小博士 AI）';
    this.subWhite.textContent = isPvp ? '后手执白' : isAi2 ? '进阶棋手' : '入门萌新';

    const score = scoreBoard(this.state.board, this.state.komi);
    if (this.mode === 'capture') {
      this.scoreBlack.textContent = String(this.state.captures[BLACK]);
      this.scoreWhite.textContent = String(this.state.captures[WHITE]);
      const bPct = Math.min(100, (this.state.captures[BLACK] / this.captureTarget) * 100);
      const wPct = Math.min(100, (this.state.captures[WHITE] / this.captureTarget) * 100);
      this.capBarBlack.style.width = `${bPct}%`;
      this.capBarWhite.style.width = `${wPct}%`;
      this.capNumBlack.textContent = `${this.state.captures[BLACK]} / ${this.captureTarget}`;
      this.capNumWhite.textContent = `${this.state.captures[WHITE]} / ${this.captureTarget}`;
    } else {
      this.scoreBlack.textContent = String(score.blackStones);
      this.scoreWhite.textContent = String(score.whiteStones);
      this.stdCapBlack.textContent = `${this.state.captures[BLACK]} 颗`;
      this.stdCapWhite.textContent = `${this.state.captures[WHITE]} 颗`;
      this.stdMoveCount.textContent = `第 ${this.state.moveCount} 手`;
    }

    this.cardBlack.classList.toggle('active', !this.state.gameOver && this.state.turn === BLACK);
    this.cardWhite.classList.toggle('active', !this.state.gameOver && this.state.turn === WHITE);

    if (this.state.gameOver) {
      this.turnPill.textContent = '本局已结束';
    } else if (this.isBusy) {
      this.turnPill.textContent = 'AI 思考中...';
    } else {
      this.turnPill.textContent = this.state.turn === BLACK ? '黑方回合' : '白方回合';
    }
  }

  toggleLiberties() {
    this.showLiberties = !this.showLiberties;
    this.updateActionButtons();
    this.draw();
  }

  setLessonFeedback(text, tone = '') {
    this.lessonFeedback.textContent = text;
    this.lessonFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  setBattleFeedback(text, tone = '') {
    this.battleFeedback.textContent = text;
    this.battleFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  showToast(text, duration = 1700) {
    clearTimeout(this.toastTimer);
    this.boardToast.textContent = text;
    this.boardToast.hidden = false;
    this.toastTimer = setTimeout(() => {
      this.boardToast.hidden = true;
    }, duration);
  }

  pushCaptureEffects(captured, victimColor) {
    if (!captured || captured.length === 0 || this.reducedMotion) return;
    const now = performance.now();
    for (const pt of captured) {
      this.captureEffects.push({ r: pt.r, c: pt.c, color: victimColor, start: now });
    }
  }

  handleBoardClick(r, c) {
    if (this.isBusy || this.state.gameOver) return;
    if (this.mode === 'lesson') {
      this.handleLessonMove(r, c);
    } else {
      this.handleBattleMove(r, c);
    }
  }

  handleLessonMove(r, c) {
    const lesson = LESSONS[this.lessonIdx];
    if (this.lessonRefuted) {
      sound.playWrong();
      this.showToast('请先点「悔棋」或「重开」再试哦！');
      return;
    }

    const prevSnapshot = {
      state: cloneGameState(this.state),
      lessonStepIndex: this.lessonStepIndex,
      lessonRefuted: this.lessonRefuted,
    };

    const res = stepLesson(lesson, this.state, r, c);
    if (!res.ok) {
      sound.playWrong();
      if (res.reason === 'suicide') {
        this.setLessonFeedback(res.message, 'warn');
        this.showToast('🚫 禁着点！落子后没有气哦！');
        this.lastSpokenKey = 'illegal_suicide';
        this.lastSpokenText = res.message;
        sound.speak('illegal_suicide');
      } else if (res.reason === 'ko') {
        this.setLessonFeedback(res.message, 'warn');
        this.showToast('🚫 打劫禁手！');
        this.lastSpokenKey = 'illegal_ko';
        this.lastSpokenText = res.message;
        sound.speak('illegal_ko');
      } else if (res.reason === 'occupied') {
        this.showToast('这里已经有棋子啦，点空交叉点吧！');
      }
      return;
    }

    this.hintCell = null;
    this.history.push(prevSnapshot);

    // 先呈现黑棋落子与提子特效
    this.state = res.stateAfterBlack;
    sound.playStoneSnap();
    if (res.captured.length > 0) {
      this.pushCaptureEffects(res.captured, WHITE);
      sound.playCapture(res.captured.length);
      this.showToast(`🎉 提子成功！吃掉 ${res.captured.length} 颗白棋！`);
    } else if (res.atariGroups.length > 0) {
      sound.playAtari();
    }

    if (res.solved) {
      this.state = res.state;
      this.lessonClearedNow = true;
      const penalty = this.lessonMistakes + this.lessonHintsUsed;
      const earnedStars = penalty === 0 ? 3 : penalty === 1 ? 2 : 1;
      const oldStars = this.progress.lessons[lesson.id] || 0;
      if (earnedStars > oldStars) {
        this.progress.lessons[lesson.id] = earnedStars;
        this.saveProgress();
      }

      this.setLessonFeedback(`太棒了！你成功掌握了「${lesson.concept}」！获得 ${'★'.repeat(earnedStars)}！`, 'good');
      this.explainTitle.textContent = lesson.title;
      this.explainBody.textContent = lesson.explain;
      this.btnNextLesson.textContent = this.lessonIdx === LESSONS.length - 1 ? '回到第 1 关 ↺' : '下一关 ➔';
      this.explainCard.hidden = false;

      sound.playWin();
      this.lastSpokenKey = lesson.id === 8 ? 'two_eyes' : res.captured.length > 0 ? 'capture' : 'win';
      this.lastSpokenText = lesson.explain;
      sound.speak(this.lastSpokenKey);

      this.updateHeaderProgress();
      this.renderLessonList();
      this.updateActionButtons();
      this.draw();
      return;
    }

    // 多步互动或错误反驳：短暂停顿后白棋走应手，让孩子清楚看懂变化
    this.isBusy = true;
    this.updateActionButtons();
    this.draw();

    this.aiTimer = setTimeout(() => {
      this.isBusy = false;
      this.state = res.state;
      if (res.aiMove) {
        sound.playStoneSnap();
        if (res.aiMove.captured && res.aiMove.captured.length > 0) {
          this.pushCaptureEffects(res.aiMove.captured, BLACK);
          sound.playCapture(res.aiMove.captured.length);
        }
      }

      if (res.refuted) {
        this.lessonMistakes += 1;
        this.lessonRefuted = true;
        this.setLessonFeedback(res.feedback, 'warn');
        this.showToast('💡 看看白棋怎么应的，点「悔棋」再试！');
        sound.playWrong();
        this.lastSpokenKey = 'wrong';
        this.lastSpokenText = res.feedback;
      } else {
        this.lessonStepIndex += 1;
        this.setLessonFeedback(res.feedback, 'good');
        this.showToast('👏 好棋！继续下一手！');
        this.lastSpokenKey = 'atari';
        this.lastSpokenText = res.feedback;
      }

      this.updateActionButtons();
      this.draw();
    }, 360);
  }

  handleBattleMove(r, c) {
    const isAiOpponent = this.opponentType !== 'pvp';
    if (isAiOpponent && this.state.turn === WHITE) return;

    const moverColor = this.state.turn;
    const res = playMove(this.state, r, c);
    if (!res.ok) {
      sound.playWrong();
      if (res.reason === 'suicide') {
        this.setBattleFeedback(res.message, 'warn');
        this.showToast('🚫 禁着点！落子后没有气！');
        sound.speak('illegal_suicide');
      } else if (res.reason === 'ko') {
        this.setBattleFeedback(res.message, 'warn');
        this.showToast('🚫 打劫禁手！先走别处找劫材！');
        sound.speak('illegal_ko');
      } else if (res.reason === 'occupied') {
        this.showToast('这里已经有棋子了哦！');
      }
      return;
    }

    this.hintCell = null;
    this.history.push({ state: cloneGameState(this.state) });
    this.state = res.state;

    this.playMoveFeedback(res, moverColor);
    this.updateBattleUI();
    this.updateActionButtons();
    this.draw();

    if (this.state.gameOver) {
      this.handleBattleGameOver();
      return;
    }

    if (isAiOpponent && this.state.turn === WHITE) {
      this.scheduleAiTurn();
    }
  }

  playMoveFeedback(res, moverColor) {
    const sideName = moverColor === BLACK ? '黑棋' : '白棋';
    const victimColor = moverColor === BLACK ? WHITE : BLACK;
    sound.playStoneSnap();

    if (res.captured.length > 0) {
      this.pushCaptureEffects(res.captured, victimColor);
      sound.playCapture(res.captured.length);
      const msg = `${sideName}提子成功！一口气吃掉对方 ${res.captured.length} 颗棋子！`;
      this.setBattleFeedback(msg, 'good');
      this.showToast(`💥 提子 +${res.captured.length}！`);
      this.lastSpokenKey = 'capture';
      this.lastSpokenText = msg;
      if (moverColor === BLACK) sound.speak('capture');
    } else if (res.atariGroups.length > 0) {
      sound.playAtari();
      const msg = `${sideName}叫吃啦！对方棋子只剩最后 1 口气！`;
      this.setBattleFeedback(msg, '');
      this.showToast('⚡ 叫吃啦！（红字 1）');
      this.lastSpokenKey = 'atari';
      this.lastSpokenText = msg;
      if (moverColor === BLACK) sound.speak('atari');
    } else {
      const nextName = this.state.turn === BLACK ? '黑棋' : '白棋';
      const msg = `轮到 ${nextName} 落子！`;
      this.setBattleFeedback(msg, '');
      this.lastSpokenText = msg;
    }
  }

  handlePass() {
    if (this.mode === 'lesson' || this.isBusy || this.state.gameOver) return;
    const isAiOpponent = this.opponentType !== 'pvp';
    if (isAiOpponent && this.state.turn === WHITE) return;

    const moverName = this.state.turn === BLACK ? '黑棋' : '白棋';
    this.history.push({ state: cloneGameState(this.state) });
    const res = passTurn(this.state);
    if (!res.ok) return;

    this.hintCell = null;
    this.state = res.state;
    sound.playPass();
    this.showToast(`${moverName}选择虚着（停一手）`);
    this.setBattleFeedback(`${moverName}虚着停一手。若双方连续虚着将立即点目结算！`, '');

    this.updateBattleUI();
    this.updateActionButtons();
    this.draw();

    if (this.state.gameOver) {
      this.handleBattleGameOver(res.score);
      return;
    }

    if (isAiOpponent && this.state.turn === WHITE) {
      this.scheduleAiTurn();
    }
  }

  scheduleAiTurn() {
    this.isBusy = true;
    this.updateBattleUI();
    this.updateActionButtons();

    const diff = this.opponentType === 'ai-2' ? 2 : 1;
    this.aiTimer = setTimeout(() => {
      this.isBusy = false;
      if (this.state.gameOver || this.mode === 'lesson') return;

      const aiMove = chooseAiMove(this.state, diff, this.mode);
      this.history.push({ state: cloneGameState(this.state) });

      if (!aiMove) {
        const res = passTurn(this.state);
        if (res.ok) {
          this.state = res.state;
          sound.playPass();
          this.showToast('白棋（AI）选择虚着！');
          this.setBattleFeedback('白棋（AI）选择虚着。如果你也点「虚着」或「结束点目」，就会结算胜负！', '');
          this.updateBattleUI();
          this.updateActionButtons();
          this.draw();
          if (this.state.gameOver) {
            this.handleBattleGameOver(res.score);
          }
        }
        return;
      }

      const res = playMove(this.state, aiMove.r, aiMove.c);
      if (res.ok) {
        this.state = res.state;
        this.playMoveFeedback(res, WHITE);
      }
      this.updateBattleUI();
      this.updateActionButtons();
      this.draw();

      if (this.state.gameOver) {
        this.handleBattleGameOver();
      }
    }, 460);
  }

  finishStandardByScore() {
    if (this.mode !== 'standard' || this.isBusy) return;
    if (!this.state.gameOver) {
      const score = scoreBoard(this.state.board, this.state.komi);
      this.state = {
        ...this.state,
        gameOver: true,
        winner: score.winner,
        winReason: 'score',
      };
      this.updateBattleUI();
      this.updateActionButtons();
      this.handleBattleGameOver(score);
    } else {
      this.handleBattleGameOver(scoreBoard(this.state.board, this.state.komi));
    }
  }

  handleBattleGameOver(existingScore = null) {
    const isPvp = this.opponentType === 'pvp';
    const blackWon = this.state.winner === BLACK;
    const whiteWon = this.state.winner === WHITE;

    if (this.mode === 'capture') {
      if (blackWon && !isPvp) {
        this.progress.captureWins += 1;
        this.saveProgress();
      }
      this.modalEmoji.textContent = blackWon ? '🏆' : whiteWon ? '🤖' : '🤝';
      this.modalTitle.textContent = blackWon
        ? isPvp
          ? '黑棋赢得吃子大战！'
          : '太棒了，吃子大战获胜！'
        : whiteWon
          ? isPvp
            ? '白棋赢得吃子大战！'
            : '白棋小博士险胜一筹！'
          : '势均力敌，握手言和！';
      this.modalSummary.textContent = `最终提子数：黑棋 ${this.state.captures[BLACK]} 颗 vs 白棋 ${this.state.captures[WHITE]} 颗（目标 ${this.captureTarget} 颗）`;
      this.modalBreakdown.hidden = true;
    } else {
      const score = existingScore || scoreBoard(this.state.board, this.state.komi);
      this.showTerritory = true;
      this.btnTerritoryToggle.classList.add('active');
      this.btnTerritoryToggle.textContent = '🗺️ 关闭地盘';
      if (blackWon && !isPvp) {
        this.progress.standardWins += 1;
        this.saveProgress();
      }

      const diffPts = Math.abs(score.blackTotal - score.whiteTotal).toFixed(1);
      this.modalEmoji.textContent = blackWon ? '🏆' : whiteWon ? '🎉' : '🤝';
      this.modalTitle.textContent = blackWon
        ? `黑棋胜 ${diffPts} 目！`
        : whiteWon
          ? `白棋胜 ${diffPts} 目！`
          : '平局和棋！';
      this.modalSummary.textContent = '采用中国数子规则（棋子 + 围住的空地，白贴 5.5 目），棋盘上已高亮双方地盘！';
      this.modalBreakdown.hidden = false;
      this.modalBreakdown.innerHTML =
        `<div>⚫ 黑棋：棋子 ${score.blackStones} + 空地 ${score.blackTerritory} = <strong>${score.blackTotal} 目</strong></div>` +
        `<div>⚪ 白棋：棋子 ${score.whiteStones} + 空地 ${score.whiteTerritory} + 贴目 ${score.komi} = <strong>${score.whiteTotal} 目</strong></div>`;
    }

    sound.playWin();
    if (blackWon || isPvp) {
      sound.speak('win');
    }

    this.updateHeaderProgress();
    this.draw();
    this.resultModal.hidden = false;
  }

  undo() {
    if (this.isBusy || this.history.length === 0) return;
    clearTimeout(this.aiTimer);
    this.hintCell = null;
    this.resultModal.hidden = true;

    if (this.mode === 'lesson') {
      const snap = this.history.pop();
      this.state = snap.state;
      this.lessonStepIndex = snap.lessonStepIndex;
      this.lessonRefuted = snap.lessonRefuted;
      this.lessonClearedNow = false;
      this.explainCard.hidden = true;
      this.setLessonFeedback('已悔棋！仔细观察棋盘气数，再想一想最佳落点吧。', '');
      this.updateActionButtons();
      this.draw();
      return;
    }

    if (this.opponentType !== 'pvp') {
      // 人机模式回退到玩家黑棋回合
      let snap = this.history.pop();
      while (snap && snap.state.turn !== BLACK && this.history.length > 0) {
        snap = this.history.pop();
      }
      if (snap) this.state = snap.state;
    } else {
      const snap = this.history.pop();
      if (snap) this.state = snap.state;
    }

    this.showTerritory = false;
    this.btnTerritoryToggle.classList.remove('active');
    this.btnTerritoryToggle.textContent = '🗺️ 预览地盘';
    this.setBattleFeedback('已悔棋！重新思考下一步吧！', '');
    this.updateBattleUI();
    this.updateActionButtons();
    this.draw();
  }

  showHint() {
    if (this.isBusy || this.state.gameOver) return;
    sound.playHint();

    if (this.mode === 'lesson') {
      const lesson = LESSONS[this.lessonIdx];
      if (this.lessonRefuted) {
        this.setLessonFeedback('刚刚这步被白棋抓住破绽啦，先点「↩️ 悔棋」退回上一步再看提示哦！', 'warn');
        this.showToast('请先点「↩️ 悔棋」再看提示！');
        return;
      }
      this.lessonHintsUsed += 1;
      const sample = lesson.sampleMoves[Math.min(this.lessonStepIndex, lesson.sampleMoves.length - 1)];
      if (sample && isLegalMove(this.state, sample[0], sample[1])) {
        this.hintCell = { r: sample[0], c: sample[1] };
      }
      this.setLessonFeedback(`💡 提示：${lesson.hint}`, '');
      this.lastSpokenKey = 'hint';
      this.lastSpokenText = lesson.hint;
      sound.speak(null, lesson.hint);
      this.draw();
      return;
    }

    const suggested = chooseAiMove(this.state, 2, this.mode);
    if (suggested) {
      this.hintCell = { r: suggested.r, c: suggested.c };
      const colName = COL_LABELS[suggested.c];
      const rowName = SIZE - suggested.r;
      const msg = `💡 小博士建议：可以试试绿圈标记的 ${colName}${rowName} 交叉点哦！`;
      this.setBattleFeedback(msg, '');
      this.showToast(`💡 建议落点：${colName}${rowName}`);
      sound.speak('hint');
    } else {
      const msg = '💡 棋盘已经基本收官稳固啦，可以点击「⏭️ 虚着」或「📊 结束点目」！';
      this.setBattleFeedback(msg, '');
      sound.speak('hint');
    }
    this.draw();
  }

  speakCurrentPrompt() {
    if (this.mode === 'lesson') {
      const lesson = LESSONS[this.lessonIdx];
      const text = this.lessonClearedNow ? lesson.explain : `${lesson.title}。${lesson.goalText}`;
      sound.speak(null, text);
    } else {
      sound.speak(this.lastSpokenKey, this.lastSpokenText);
    }
  }

  // ==================== Canvas 高清榧木棋盘渲染 ====================

  getBoardGeometry(pixelSize) {
    const pad = pixelSize * 0.088;
    const gridSpan = pixelSize - pad * 2;
    const step = gridSpan / (SIZE - 1);
    return { pad, gridSpan, step };
  }

  pointerToCell(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { pad, step } = this.getBoardGeometry(rect.width);
    const c = Math.round((x - pad) / step);
    const r = Math.round((y - pad) / step);
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;

    // 校验点击距离是否在交叉点合理吸附半径内
    const cx = pad + c * step;
    const cy = pad + r * step;
    const dist = Math.hypot(x - cx, y - cy);
    if (dist > step * 0.54) return null;
    return { r, c };
  }

  ensureWoodCache(sizePx) {
    if (this.woodCache && this.woodCacheSize === sizePx) return this.woodCache;
    const off = document.createElement('canvas');
    off.width = sizePx;
    off.height = sizePx;
    const c = off.getContext('2d');

    // 温润榧木基底渐变
    const grad = c.createLinearGradient(0, 0, sizePx, sizePx);
    grad.addColorStop(0, '#ecc378');
    grad.addColorStop(0.5, '#dea954');
    grad.addColorStop(1, '#ce923d');
    c.fillStyle = grad;
    c.fillRect(0, 0, sizePx, sizePx);

    // 细腻手绘木纹（确定性伪随机，不闪烁）
    c.save();
    for (let i = 0; i < 42; i++) {
      const yBase = (i / 42) * sizePx;
      c.beginPath();
      c.moveTo(0, yBase);
      for (let x = 0; x <= sizePx; x += sizePx / 12) {
        const wave = Math.sin(x * 0.012 + i * 0.7) * (sizePx * 0.008) + Math.cos(i * 1.9) * 2;
        c.lineTo(x, yBase + wave);
      }
      c.strokeStyle = i % 2 === 0 ? 'rgba(128, 72, 20, 0.055)' : 'rgba(255, 244, 214, 0.06)';
      c.lineWidth = Math.max(1, sizePx * 0.004);
      c.stroke();
    }
    c.restore();

    // 内边缘温润光泽
    c.strokeStyle = 'rgba(255, 247, 224, 0.45)';
    c.lineWidth = Math.max(2, sizePx * 0.006);
    c.strokeRect(1, 1, sizePx - 2, sizePx - 2);

    const { pad, step } = this.getBoardGeometry(sizePx);

    // 9×9 棋盘墨线
    c.strokeStyle = '#3b2410';
    for (let i = 0; i < SIZE; i++) {
      const pos = pad + i * step;
      const isEdge = i === 0 || i === SIZE - 1;
      c.lineWidth = isEdge ? Math.max(1.8, sizePx * 0.0042) : Math.max(1, sizePx * 0.0024);

      c.beginPath();
      c.moveTo(pad, pos);
      c.lineTo(pad + (SIZE - 1) * step, pos);
      c.stroke();

      c.beginPath();
      c.moveTo(pos, pad);
      c.lineTo(pos, pad + (SIZE - 1) * step);
      c.stroke();
    }

    // 5 颗星位（四角星 + 天元）
    c.fillStyle = '#311d0c';
    const starRadius = Math.max(3, step * 0.095);
    for (const [sr, sc] of STAR_POINTS) {
      c.beginPath();
      c.arc(pad + sc * step, pad + sr * step, starRadius, 0, Math.PI * 2);
      c.fill();
    }

    // 棋盘边沿坐标（A-I / 1-9）
    c.fillStyle = 'rgba(72, 42, 16, 0.72)';
    const coordFont = Math.max(9, Math.round(sizePx * 0.023));
    c.font = `700 ${coordFont}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const topCoordY = pad * 0.44;
    const botCoordY = sizePx - pad * 0.44;
    const leftCoordX = pad * 0.42;
    const rightCoordX = sizePx - pad * 0.42;
    for (let i = 0; i < SIZE; i++) {
      const pos = pad + i * step;
      c.fillText(COL_LABELS[i], pos, topCoordY);
      c.fillText(COL_LABELS[i], pos, botCoordY);
      const rowText = String(SIZE - i);
      c.fillText(rowText, leftCoordX, pos);
      c.fillText(rowText, rightCoordX, pos);
    }

    this.woodCache = off;
    this.woodCacheSize = sizePx;
    return off;
  }

  startRenderLoop() {
    const tick = (now) => {
      const needsAnim =
        !this.reducedMotion &&
        (this.captureEffects.length > 0 ||
          this.hintCell !== null ||
          (this.showLiberties && this.hasAnyAtari()));
      if (needsAnim) {
        this.draw(now);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  hasAnyAtari() {
    const groups = getAllGroups(this.state.board);
    return groups.some((g) => g.liberties.length === 1);
  }

  draw(now = performance.now()) {
    const rect = this.canvas.getBoundingClientRect();
    const cssSize = Math.max(240, Math.round(rect.width || 520));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(cssSize * dpr);

    if (this.canvas.width !== pxSize || this.canvas.height !== pxSize) {
      this.canvas.width = pxSize;
      this.canvas.height = pxSize;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, pxSize, pxSize);

    // 1. 绘制缓存榧木棋盘底图
    const wood = this.ensureWoodCache(pxSize);
    ctx.drawImage(wood, 0, 0);

    const { pad, step } = this.getBoardGeometry(pxSize);
    const stoneR = step * 0.445;

    // 2. 地盘归属高亮层（标准模式点目/预览时）
    if (this.showTerritory && this.mode === 'standard') {
      const score = scoreBoard(this.state.board, this.state.komi);
      const boxSize = step * 0.42;
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          const owner = score.territoryMap[r][c];
          if (owner === EMPTY) continue;
          const cx = pad + c * step;
          const cy = pad + r * step;
          ctx.save();
          if (owner === BLACK) {
            ctx.fillStyle = 'rgba(20, 18, 16, 0.56)';
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
            ctx.strokeStyle = 'rgba(71, 85, 105, 0.72)';
          }
          ctx.lineWidth = Math.max(1.5, dpr * 1.4);
          ctx.fillRect(cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize);
          ctx.strokeRect(cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize);
          ctx.restore();
        }
      }
    }

    // 3. 打劫禁手标记（劫）
    if (this.state.koPoint) {
      const kx = pad + this.state.koPoint.c * step;
      const ky = pad + this.state.koPoint.r * step;
      const ks = step * 0.34;
      ctx.save();
      ctx.strokeStyle = '#dc2626';
      ctx.fillStyle = 'rgba(254, 226, 226, 0.85)';
      ctx.lineWidth = Math.max(2, dpr * 1.8);
      ctx.fillRect(kx - ks / 2, ky - ks / 2, ks, ks);
      ctx.strokeRect(kx - ks / 2, ky - ks / 2, ks, ks);
      ctx.fillStyle = '#b91c1c';
      ctx.font = `900 ${Math.round(step * 0.24)}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('劫', kx, ky + 0.5 * dpr);
      ctx.restore();
    }

    // 4. 提示脉动光圈
    if (this.hintCell && this.state.board[this.hintCell.r][this.hintCell.c] === EMPTY) {
      const hx = pad + this.hintCell.c * step;
      const hy = pad + this.hintCell.r * step;
      const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.007);
      ctx.save();
      ctx.beginPath();
      ctx.arc(hx, hy, stoneR * (0.68 + pulse * 0.28), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(22, 163, 74, ${0.22 + pulse * 0.18})`;
      ctx.fill();
      ctx.lineWidth = Math.max(2.5, dpr * 2.4);
      ctx.strokeStyle = '#15803d';
      ctx.stroke();
      ctx.restore();
    }

    // 5. 悬停 / 键盘光标预览（若为禁着点或打劫禁手则显示红色 ×）
    const previewCell = this.cursorActive ? this.cursorCell : this.hoverCell;
    if (previewCell && !this.isBusy && !this.state.gameOver) {
      const { r, c } = previewCell;
      const px = pad + c * step;
      const py = pad + r * step;

      if (this.cursorActive) {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = Math.max(2, dpr * 2);
        const box = step * 0.48;
        ctx.strokeRect(px - box, py - box, box * 2, box * 2);
        ctx.restore();
      }

      if (this.state.board[r][c] === EMPTY) {
        const probe = playMove(this.state, r, c);
        if (probe.ok) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          this.drawStone(ctx, px, py, stoneR, this.state.turn, false);
          ctx.restore();
        } else if (probe.reason === 'suicide' || probe.reason === 'ko') {
          ctx.save();
          const xr = step * 0.22;
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = Math.max(2.5, dpr * 2.2);
          ctx.beginPath();
          ctx.moveTo(px - xr, py - xr);
          ctx.lineTo(px + xr, py + xr);
          ctx.moveTo(px + xr, py - xr);
          ctx.lineTo(px - xr, py + xr);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 6. 计算棋块气数并绘制所有棋子
    const groups = getAllGroups(this.state.board);
    const libCountMatrix = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
    for (const grp of groups) {
      const count = grp.liberties.length;
      for (const s of grp.stones) {
        libCountMatrix[s.r][s.c] = count;
      }
    }

    const pulseAtari = this.reducedMotion ? 1 : 0.55 + 0.45 * Math.sin(now * 0.009);

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const val = this.state.board[r][c];
        if (val === EMPTY) continue;
        const cx = pad + c * step;
        const cy = pad + r * step;
        const libs = libCountMatrix[r][c];

        // 叫吃危险光晕（开启显示气数且只剩 1 口气）
        if (this.showLiberties && libs === 1) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, stoneR * (1.07 + pulseAtari * 0.1), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(239, 68, 68, ${0.22 + pulseAtari * 0.28})`;
          ctx.fill();
          ctx.restore();
        }

        this.drawStone(ctx, cx, cy, stoneR, val, true);

        // 最新落子标记圈
        const isLast =
          this.state.lastMove &&
          !this.state.lastMove.pass &&
          this.state.lastMove.r === r &&
          this.state.lastMove.c === c;
        if (isLast) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, stoneR * (this.showLiberties ? 0.84 : 0.46), 0, Math.PI * 2);
          ctx.lineWidth = Math.max(2, dpr * 2.1);
          ctx.strokeStyle = val === BLACK ? '#fbbf24' : '#dc2626';
          ctx.stroke();
          ctx.restore();
        }

        // 气数叠加显示（直观易懂，1 气脉冲红徽章，2 气琥珀，3 气翠绿，4+ 柔和灰）
        if (this.showLiberties) {
          this.drawLibertyBadge(ctx, cx, cy, stoneR, libs, val, pulseAtari, dpr);
        }
      }
    }

    // 7. 提子消散光环特效
    if (this.captureEffects.length > 0) {
      const remaining = [];
      for (const fx of this.captureEffects) {
        const t = (now - fx.start) / 420;
        if (t >= 1) continue;
        remaining.push(fx);
        const cx = pad + fx.c * step;
        const cy = pad + fx.r * step;
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.beginPath();
        ctx.arc(cx, cy, stoneR * (0.55 + t * 0.8), 0, Math.PI * 2);
        ctx.strokeStyle = fx.color === WHITE ? '#f59e0b' : '#ef4444';
        ctx.lineWidth = Math.max(2, dpr * 2.4 * (1 - t));
        ctx.stroke();
        ctx.restore();
      }
      this.captureEffects = remaining;
    }

    ctx.restore();
  }

  drawStone(ctx, cx, cy, r, color, withShadow) {
    ctx.save();
    if (withShadow) {
      ctx.shadowColor = 'rgba(35, 18, 5, 0.42)';
      ctx.shadowBlur = r * 0.32;
      ctx.shadowOffsetX = r * 0.1;
      ctx.shadowOffsetY = r * 0.14;
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);

    if (color === BLACK) {
      const grad = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.34, r * 0.08, cx, cy, r);
      grad.addColorStop(0, '#5a5856');
      grad.addColorStop(0.32, '#242322');
      grad.addColorStop(1, '#09090b');
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.08, cx, cy, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.68, '#f0ede6');
      grad.addColorStop(1, '#cfc8bb');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(130, 118, 100, 0.55)';
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLibertyBadge(ctx, cx, cy, stoneR, libs, stoneColor, pulseAtari, dpr) {
    ctx.save();
    const label = libs >= 4 ? '4+' : String(libs);
    const fontSize = Math.max(10, Math.round(stoneR * (libs === 1 ? 0.92 : 0.76)));
    ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (libs === 1) {
      const badgeR = stoneR * (0.56 + pulseAtari * 0.08);
      ctx.beginPath();
      ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.2, dpr * 1.2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText('1', cx, cy + 0.5 * dpr);
    } else {
      const badgeR = stoneR * 0.48;
      ctx.beginPath();
      ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
      if (libs === 2) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else if (libs === 3) {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = stoneColor === BLACK ? 'rgba(255, 255, 255, 0.16)' : 'rgba(30, 41, 59, 0.12)';
        ctx.fill();
        ctx.fillStyle = stoneColor === BLACK ? 'rgba(241, 245, 249, 0.78)' : 'rgba(51, 65, 85, 0.75)';
      }
      ctx.fillText(label, cx, cy + 0.5 * dpr);
    }
    ctx.restore();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new WeiqiAcademyApp();
});
