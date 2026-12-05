// 色彩闪电脑 (stroop-dash) - 视图渲染、计时循环与交互控制器
import {
  COLOR_BY_ID,
  MATCH_CHOICES,
  getPaletteForLevel,
  createRoundState,
  applyAnswer,
  computeSummary,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:stroop-dash';
const MAX_STARS = LEVELS.length * 3;

const RULE_META = {
  ink: {
    icon: '🎨',
    title: '选墨水颜色！',
    sub: '只看文字涂了什么颜色，别被字骗啦',
  },
  word: {
    icon: '🔤',
    title: '选文字意思！',
    sub: '只读这个字本身的意思，忽略它的颜色',
  },
  match: {
    icon: '⚖️',
    title: '字色一致吗？',
    sub: '字面意思和墨水颜色相同选「一致」，不同选「不一致」',
  },
  switch: {
    icon: '⚡',
    title: '双规则实时切换！',
    sub: '每题先看本栏信号灯：蓝灯看颜色 · 橙灯看字义',
  },
};

function formatStars(count) {
  const n = Math.max(0, Math.min(3, Math.floor(Number(count) || 0)));
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

function formatBigStars(count) {
  const n = Math.max(0, Math.min(3, Math.floor(Number(count) || 0)));
  return '⭐'.repeat(n) + '☆'.repeat(3 - n);
}

class StroopDashGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.phase = 'ready'; // 'ready' | 'playing' | 'feedback' | 'report'
    this.round = null;
    this.lastRule = null;
    this.trialStartMs = 0;
    this.rafId = null;
    this.nextTimer = null;
    this.ticked1000 = false;
    this.ticked500 = false;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0);
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LEVELS.length);
    } catch {
      return {};
    }
  }

  saveProgress(levelId, stars) {
    const prev = this.progress[levelId] || 0;
    if (stars > prev) {
      this.progress[levelId] = stars;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
      } catch {
        // 隐私模式下忽略本地存储写入失败
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elLevelTag = document.getElementById('level-tag');
    this.elLevelName = document.getElementById('level-name');
    this.elTrialCounter = document.getElementById('trial-counter');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elRestartBtn = document.getElementById('restart-btn');

    this.elRuleBanner = document.getElementById('rule-banner');
    this.elRuleIcon = document.getElementById('rule-icon');
    this.elRuleTitle = document.getElementById('rule-title');
    this.elRuleSub = document.getElementById('rule-sub');
    this.elSwitchChip = document.getElementById('switch-chip');

    this.elTimerFill = document.getElementById('timer-fill');
    this.elTimerText = document.getElementById('timer-text');

    this.elStimulusWell = document.getElementById('stimulus-well');
    this.elViewReady = document.getElementById('view-ready');
    this.elViewPlay = document.getElementById('view-play');
    this.elViewReport = document.getElementById('view-report');

    this.elDemoBox = document.getElementById('demo-box');
    this.elLevelSpecs = document.getElementById('level-specs');
    this.elStartBtn = document.getElementById('start-btn');

    this.elStimulusWord = document.getElementById('stimulus-word');
    this.elPopFeedback = document.getElementById('pop-feedback');

    this.elReportStars = document.getElementById('report-stars');
    this.elReportTitle = document.getElementById('report-title');
    this.elReportGrade = document.getElementById('report-grade');
    this.elRepAvgMs = document.getElementById('rep-avg-ms');
    this.elRepBestMs = document.getElementById('rep-best-ms');
    this.elRepIncong = document.getElementById('rep-incong');
    this.elRepStreak = document.getElementById('rep-streak');
    this.elReportNote = document.getElementById('report-note');
    this.elReportRetryBtn = document.getElementById('report-retry-btn');
    this.elReportNextBtn = document.getElementById('report-next-btn');

    this.elAnswerPad = document.getElementById('answer-pad');

    this.elHudLives = document.getElementById('hud-lives');
    this.elHudScore = document.getElementById('hud-score');
    this.elHudStreak = document.getElementById('hud-streak');
    this.elStreakBox = document.getElementById('streak-box');
    this.elHudMs = document.getElementById('hud-ms');
    this.elSpeedBox = document.getElementById('speed-box');
    this.elHudAccuracy = document.getElementById('hud-accuracy');
    this.elTrialDots = document.getElementById('trial-dots');
    this.elLevelTip = document.getElementById('level-tip');
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.setAttribute('aria-pressed', String(muted));
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.announceLevel();
    });

    this.elRestartBtn.addEventListener('click', () => {
      sound.playClick();
      this.startRound();
    });

    this.elStartBtn.addEventListener('click', () => {
      this.elStartBtn.blur();
      this.startRound();
    });

    this.elReportRetryBtn.addEventListener('click', () => {
      this.elReportRetryBtn.blur();
      this.startRound();
    });

    this.elReportNextBtn.addEventListener('click', () => {
      this.elReportNextBtn.blur();
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx);
    });

    this.elAnswerPad.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-choice]');
      if (!btn || btn.disabled) return;
      this.handleAnswer(btn.dataset.choice);
    });

    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  get currentLevel() {
    return LEVELS[this.levelIdx];
  }

  clearTimers() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.nextTimer !== null) {
      clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
  }

  announceLevel() {
    const level = this.currentLevel;
    const ruleText = this.phase === 'playing' && this.round?.currentTrial
      ? (this.round.currentTrial.rule === 'ink'
        ? '只看文字颜色，别被字骗啦！'
        : this.round.currentTrial.rule === 'word'
          ? '只看文字意思，别管涂了什么颜色！'
          : '字和颜色一样吗？一样选一致，不一样选不一致！')
      : level.tip;
    const key = this.phase === 'playing' && this.round?.currentTrial
      ? `rule_${this.round.currentTrial.rule}`
      : level.voiceKey;
    sound.speak(key, ruleText);
  }

  renderNav() {
    const level = this.currentLevel;
    const totalEarned = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${totalEarned} / ${MAX_STARS}`;

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${ch.id === level.chapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((l) => l.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const activeChapter = CHAPTERS.find((c) => c.id === level.chapter) || CHAPTERS[0];
    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((l) => l.chapter === level.chapter);
    for (const lv of chapterLevels) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${lv.id === level.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', activeChapter.color);
      const stars = this.progress[lv.id] || 0;
      btn.innerHTML = `<span class="lv-title">${lv.id}. ${lv.title}</span><span class="lv-stars">${formatStars(stars)}</span>`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const idx = LEVELS.findIndex((item) => item.id === lv.id);
        if (idx >= 0) this.loadLevel(idx);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderDemoBox(level) {
    if (level.ruleMode === 'ink') {
      this.elDemoBox.innerHTML = `
        <span class="demo-card" style="color: #ef4444;">蓝</span>
        <div class="demo-explain">字写着「蓝」，但墨水是 <strong>红色</strong><br>本关只看墨水颜色 ➔ 选 <strong>「红」</strong>！</div>
      `;
    } else if (level.ruleMode === 'word') {
      this.elDemoBox.innerHTML = `
        <span class="demo-card" style="color: #2563eb;">绿</span>
        <div class="demo-explain">字涂成了蓝色，但写的是 <strong>「绿」</strong><br>本关只看文字意思 ➔ 选 <strong>「绿」</strong>！</div>
      `;
    } else if (level.ruleMode === 'match') {
      this.elDemoBox.innerHTML = `
        <span class="demo-card" style="color: #ef4444;">红</span>
        <span class="demo-explain">字色相同 ➔ <strong>一致 ✓</strong></span>
        <span class="demo-card" style="color: #16a34a;">红</span>
        <span class="demo-explain">字色不同 ➔ <strong>不一致 ✕</strong></span>
      `;
    } else {
      this.elDemoBox.innerHTML = `
        <div class="demo-beacons">
          <span class="demo-beacon ink">🎨 蓝灯 ➔ 选墨水颜色</span>
          <span class="demo-beacon word">🔤 橙灯 ➔ 选文字意思</span>
        </div>
        <div class="demo-explain" style="text-align:center; max-width:none;">每题规则可能瞬间切换，先看信号灯再闪电出手！</div>
      `;
    }

    const sec = (level.timeLimitMs / 1000).toFixed(1);
    const incongPct = Math.round(level.incongruentRate * 100);
    const chips = [
      `共 ${level.trialCount} 题`,
      `限时 ${sec} 秒/题`,
      `${level.colorIds.length} 种颜色`,
      level.ruleMode === 'match' ? `约 ${incongPct}% 不一致` : `干扰率 ${incongPct}%`,
    ];
    this.elLevelSpecs.innerHTML = chips.map((c) => `<span class="spec-chip">${c}</span>`).join('');
  }

  renderRuleBanner(ruleKey, switched = false) {
    const meta = RULE_META[ruleKey] || RULE_META.ink;
    this.elRuleBanner.dataset.rule = ruleKey;
    this.elRuleIcon.textContent = meta.icon;
    this.elRuleTitle.textContent = meta.title;
    this.elRuleSub.textContent = meta.sub;
    this.elSwitchChip.hidden = !switched;

    this.elRuleBanner.classList.remove('rule-switched');
    if (switched) {
      void this.elRuleBanner.offsetWidth;
      this.elRuleBanner.classList.add('rule-switched');
    }
  }

  renderAnswerPad(level, enabled) {
    this.elAnswerPad.innerHTML = '';
    if (level.ruleMode === 'match') {
      this.elAnswerPad.className = 'answer-pad cols-2';
      for (const ch of MATCH_CHOICES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'answer-btn';
        btn.dataset.choice = ch.id;
        btn.disabled = !enabled;
        btn.style.setProperty('--btn-accent', ch.id === 'yes' ? '#16a34a' : '#ef4444');
        const icon = ch.id === 'yes' ? '✓' : '✕';
        btn.innerHTML = `
          <span class="keycap-hint">${ch.shortcut} / ${ch.altKey.toUpperCase()}</span>
          <div class="swatch-row">
            <span class="match-icon" aria-hidden="true">${icon}</span>
            <span class="answer-label">${ch.label}</span>
          </div>
          <span class="answer-sub">${ch.subLabel}</span>
        `;
        this.elAnswerPad.appendChild(btn);
      }
      return;
    }

    const palette = getPaletteForLevel(level);
    this.elAnswerPad.className = `answer-pad cols-${palette.length}`;
    for (const color of palette) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'answer-btn';
      btn.dataset.choice = color.id;
      btn.disabled = !enabled;
      btn.style.setProperty('--btn-accent', color.hex);
      btn.setAttribute('aria-label', `${color.label}色，快捷键 ${color.shortcut}`);
      btn.innerHTML = `
        <span class="keycap-hint">${color.shortcut} / ${color.altKey.toUpperCase()}</span>
        <div class="swatch-row">
          <span class="color-swatch" aria-hidden="true"></span>
          <span class="answer-label">${color.label}</span>
        </div>
      `;
      this.elAnswerPad.appendChild(btn);
    }
  }

  setPadEnabled(enabled, clearState = enabled) {
    const buttons = this.elAnswerPad.querySelectorAll('.answer-btn');
    for (const btn of buttons) {
      btn.disabled = !enabled;
      if (clearState) {
        btn.classList.remove('is-correct', 'is-wrong');
      }
    }
  }

  renderTrialDots() {
    const level = this.currentLevel;
    const total = this.round ? this.round.totalTrials : level.trialCount;
    const history = this.round ? this.round.history : [];
    const currentIdx = this.round && !this.round.finished ? this.round.trialIndex : -1;

    this.elTrialDots.innerHTML = '';
    for (let i = 0; i < total; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'trial-dot';
      if (i < history.length) {
        const rec = history[i];
        if (!rec.correct) {
          dot.classList.add('bad');
        } else if (rec.speedTier === 'lightning') {
          dot.classList.add('lightning');
        } else {
          dot.classList.add('ok');
        }
      } else if (i === currentIdx && (this.phase === 'playing' || this.phase === 'feedback')) {
        dot.classList.add('current');
      }
      this.elTrialDots.appendChild(dot);
    }
  }

  renderHud() {
    const level = this.currentLevel;
    const lives = this.round ? this.round.lives : level.lives;
    const maxLives = this.round ? this.round.maxLives : level.lives;
    const score = this.round ? this.round.score : 0;
    const streak = this.round ? this.round.streak : 0;
    const last = this.round?.lastResult || null;

    this.elHudLives.textContent = '❤️'.repeat(lives) + '🤍'.repeat(Math.max(0, maxLives - lives));
    this.elHudScore.textContent = String(score);
    this.elHudStreak.textContent = streak >= 3 ? `🔥 ${streak} 连击` : `🔥 ${streak}`;
    this.elStreakBox.classList.toggle('hot', streak >= 3);

    if (last && last.correct) {
      const bolt = last.speedTier === 'lightning' ? ' ⚡' : '';
      this.elHudMs.textContent = `${last.reactionMs} ms${bolt}`;
      this.elSpeedBox.classList.toggle('lightning', last.speedTier === 'lightning');
    } else if (last && last.timedOut) {
      this.elHudMs.textContent = '超时';
      this.elSpeedBox.classList.remove('lightning');
    } else if (last && !last.correct) {
      this.elHudMs.textContent = `${last.reactionMs} ms`;
      this.elSpeedBox.classList.remove('lightning');
    } else {
      this.elHudMs.textContent = '-- ms';
      this.elSpeedBox.classList.remove('lightning');
    }

    if (this.round && this.round.history.length > 0) {
      const pct = Math.round((this.round.correctCount / this.round.history.length) * 100);
      this.elHudAccuracy.textContent = `正确率 ${pct}%`;
    } else if (this.phase === 'playing' || this.phase === 'feedback') {
      this.elHudAccuracy.textContent = '挑战中';
    } else {
      this.elHudAccuracy.textContent = '准备就绪';
    }

    this.renderTrialDots();
  }

  resetTimerBar(limitMs) {
    this.elTimerFill.style.transform = 'scaleX(1)';
    this.elTimerFill.classList.remove('warn', 'danger');
    this.elTimerText.classList.remove('danger');
    this.elTimerText.textContent = `${(limitMs / 1000).toFixed(1)}s`;
  }

  loadLevel(idx) {
    this.clearTimers();
    this.levelIdx = ((idx % LEVELS.length) + LEVELS.length) % LEVELS.length;
    this.phase = 'ready';
    this.round = null;
    this.lastRule = null;

    const level = this.currentLevel;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elLevelName.textContent = level.title;
    this.elTrialCounter.textContent = `共 ${level.trialCount} 题`;
    this.elLevelTip.textContent = `💡 ${level.tip}`;
    this.elRestartBtn.hidden = true;

    this.elStimulusWell.classList.remove('flash-correct', 'flash-wrong');
    this.elViewReady.hidden = false;
    this.elViewPlay.hidden = true;
    this.elViewReport.hidden = true;

    this.renderNav();
    this.renderDemoBox(level);
    this.renderRuleBanner(level.ruleMode === 'switch' ? 'switch' : level.rules[0], false);
    this.resetTimerBar(level.timeLimitMs);
    this.renderAnswerPad(level, false);
    this.renderHud();
  }

  startRound() {
    this.clearTimers();
    const level = this.currentLevel;
    this.round = createRoundState(level);
    this.lastRule = null;
    this.phase = 'playing';

    this.elRestartBtn.hidden = false;
    this.elViewReady.hidden = true;
    this.elViewReport.hidden = true;
    this.elViewPlay.hidden = false;
    this.elPopFeedback.className = 'pop-feedback';
    this.elPopFeedback.textContent = '';

    sound.playStart();
    this.renderAnswerPad(level, true);
    this.presentCurrentTrial();
  }

  presentCurrentTrial() {
    if (!this.round || this.round.finished || !this.round.currentTrial) {
      this.finishRound();
      return;
    }

    const level = this.currentLevel;
    const trial = this.round.currentTrial;
    const switched = this.lastRule !== null && this.lastRule !== trial.rule;
    this.lastRule = trial.rule;

    this.phase = 'playing';
    this.elStimulusWell.classList.remove('flash-correct', 'flash-wrong');
    this.elTrialCounter.textContent = `第 ${this.round.trialIndex + 1} / ${this.round.totalTrials} 题`;

    this.renderRuleBanner(trial.rule, switched);
    if (switched) {
      sound.playRuleSwitch();
    }

    const wordColor = COLOR_BY_ID[trial.wordColorId];
    const inkColor = COLOR_BY_ID[trial.inkColorId];
    this.elStimulusWord.textContent = wordColor.label;
    this.elStimulusWord.style.color = inkColor.hex;
    this.elStimulusWord.dataset.ink = inkColor.id;
    this.elStimulusWord.classList.remove('pop-in');
    void this.elStimulusWord.offsetWidth;
    this.elStimulusWord.classList.add('pop-in');

    this.elPopFeedback.className = 'pop-feedback';
    this.elPopFeedback.textContent = '';
    this.setPadEnabled(true);
    this.renderHud();

    this.trialStartMs = performance.now();
    this.ticked1000 = false;
    this.ticked500 = false;
    this.startTrialCountdown(level.timeLimitMs);
  }

  startTrialCountdown(limitMs) {
    this.clearTimers();
    const step = (now) => {
      if (this.phase !== 'playing') return;
      const elapsed = now - this.trialStartMs;
      const remaining = Math.max(0, limitMs - elapsed);
      const ratio = Math.max(0, Math.min(1, remaining / limitMs));

      this.elTimerFill.style.transform = `scaleX(${ratio})`;
      this.elTimerFill.classList.toggle('warn', ratio < 0.45 && ratio >= 0.22);
      this.elTimerFill.classList.toggle('danger', ratio < 0.22);
      this.elTimerText.classList.toggle('danger', ratio < 0.22);
      this.elTimerText.textContent = `${(remaining / 1000).toFixed(1)}s`;

      if (remaining <= 1000 && !this.ticked1000) {
        this.ticked1000 = true;
        sound.playTick(false);
      }
      if (remaining <= 500 && !this.ticked500) {
        this.ticked500 = true;
        sound.playTick(true);
      }

      if (remaining <= 0) {
        this.handleAnswer(null, limitMs);
        return;
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  describeChoice(choiceId, rule) {
    if (rule === 'match') {
      return choiceId === 'yes' ? '一致' : '不一致';
    }
    const color = COLOR_BY_ID[choiceId];
    return color ? `${color.label}色` : String(choiceId);
  }

  handleAnswer(choiceId, forcedReactionMs = null) {
    if (this.phase !== 'playing' || !this.round || this.round.finished) return;

    this.clearTimers();
    this.phase = 'feedback';
    const reactionMs = forcedReactionMs !== null
      ? forcedReactionMs
      : Math.max(1, Math.round(performance.now() - this.trialStartMs));

    const prevTrial = this.round.currentTrial;
    this.round = applyAnswer(this.round, choiceId, reactionMs);
    const res = this.round.lastResult;

    this.setPadEnabled(false);

    // 标亮所选与正确答案按键
    if (res.choiceId) {
      const pickedBtn = this.elAnswerPad.querySelector(`[data-choice="${res.choiceId}"]`);
      if (pickedBtn) pickedBtn.classList.add(res.correct ? 'is-correct' : 'is-wrong');
    }
    if (!res.correct && res.expectedChoice) {
      const expectedBtn = this.elAnswerPad.querySelector(`[data-choice="${res.expectedChoice}"]`);
      if (expectedBtn) expectedBtn.classList.add('is-correct');
    }

    if (res.correct) {
      this.elStimulusWell.classList.add('flash-correct');
      if (res.streakAfter > 0 && res.streakAfter % 5 === 0) {
        sound.playCombo();
      } else {
        sound.playCorrect(res.streakAfter, res.speedTier);
      }

      const tag = res.speedTier === 'lightning'
        ? `${res.reactionMs} ms ⚡ 闪电！+${res.totalPoints}`
        : `${res.reactionMs} ms ✓ +${res.totalPoints}`;
      const comboText = res.streakAfter >= 3 ? ` · 🔥${res.streakAfter}连击` : '';
      this.elPopFeedback.textContent = `${tag}${comboText}`;
      this.elPopFeedback.className = `pop-feedback show ${res.speedTier === 'lightning' ? 'lightning' : 'good'}`;
    } else {
      this.elStimulusWell.classList.add('flash-wrong');
      if (res.timedOut) {
        sound.playTimeout();
      } else {
        sound.playWrong();
      }
      const expectedLabel = this.describeChoice(res.expectedChoice, prevTrial.rule);
      const reason = prevTrial.rule === 'ink'
        ? `墨水颜色是「${expectedLabel}」`
        : prevTrial.rule === 'word'
          ? `文字意思是「${expectedLabel}」`
          : `正确答案是「${expectedLabel}」`;
      this.elPopFeedback.textContent = res.timedOut ? `⏱️ 超时！${reason}` : `✕ ${reason}`;
      this.elPopFeedback.className = 'pop-feedback show bad';
    }

    this.renderHud();

    const pauseMs = res.correct ? 360 : 680;
    this.nextTimer = setTimeout(() => {
      if (this.round.finished) {
        this.finishRound();
      } else {
        this.presentCurrentTrial();
      }
    }, pauseMs);
  }

  finishRound() {
    this.clearTimers();
    this.phase = 'report';
    const level = this.currentLevel;
    const summary = computeSummary(this.round);

    if (summary.passed && summary.stars > 0) {
      this.saveProgress(level.id, summary.stars);
      sound.playWin(summary.stars);
      sound.speak('win');
    } else {
      sound.playWrong();
    }

    this.renderNav();
    this.renderHud();
    this.setPadEnabled(false, true);
    this.elTimerFill.style.transform = 'scaleX(1)';
    this.elTimerFill.classList.remove('warn', 'danger');
    this.elTimerText.classList.remove('danger');
    this.elTimerText.textContent = summary.passed ? '完成' : '结束';
    this.elStimulusWell.classList.remove('flash-correct', 'flash-wrong');

    this.elViewReady.hidden = true;
    this.elViewPlay.hidden = true;
    this.elViewReport.hidden = false;

    this.elReportStars.textContent = formatBigStars(summary.stars);
    this.elReportTitle.textContent = summary.passed ? '🎉 闯关成功！' : '💪 差一点点，再冲一次！';
    this.elReportGrade.textContent = summary.grade;

    this.elRepAvgMs.textContent = summary.avgReactionMs !== null ? `${summary.avgReactionMs} ms` : '-- ms';
    this.elRepBestMs.textContent = summary.bestReactionMs !== null ? `${summary.bestReactionMs} ms ⚡` : '-- ms';
    this.elRepIncong.textContent = summary.incongruentAccuracyPct !== null
      ? `${summary.incongruentAccuracyPct}%`
      : `${summary.accuracyPct}%`;
    this.elRepStreak.textContent = `${summary.maxStreak} 连击`;

    const parts = [
      `总分 ${summary.score}`,
      `答对 ${summary.correctCount}/${summary.totalTrials} 题`,
    ];
    if (summary.switchTotal > 0) {
      const swPct = Math.round((summary.switchCorrect / summary.switchTotal) * 100);
      parts.push(`规则切换正确率 ${swPct}%`);
    }
    this.elReportNote.textContent = parts.join(' · ');

    const hasNext = this.levelIdx + 1 < LEVELS.length;
    this.elReportNextBtn.hidden = !hasNext;
    this.elReportNextBtn.textContent = summary.passed ? '下一关 ➔' : '跳去下一关 ➔';
  }

  handleKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();

    if (this.phase === 'playing' && this.round?.currentTrial) {
      const rule = this.round.currentTrial.rule;
      if (rule === 'match') {
        if (key === '1' || key === 'y') {
          e.preventDefault();
          this.handleAnswer('yes');
          return;
        }
        if (key === '2' || key === 'n') {
          e.preventDefault();
          this.handleAnswer('no');
          return;
        }
      } else {
        const palette = getPaletteForLevel(this.currentLevel);
        const match = palette.find((c) => c.shortcut === key || c.altKey === key);
        if (match) {
          e.preventDefault();
          this.handleAnswer(match.id);
          return;
        }
      }
    }

    if (key === 'r' && this.phase !== 'ready') {
      e.preventDefault();
      this.startRound();
      return;
    }

    if (e.key === ' ' || e.key === 'Enter') {
      const active = document.activeElement;
      const isNavControl = active && active.closest('.top-bar, .chapter-strip, .level-strip, .stage-actions');
      if (isNavControl) return;

      if (this.phase === 'ready') {
        e.preventDefault();
        this.startRound();
      } else if (this.phase === 'report') {
        e.preventDefault();
        const summary = computeSummary(this.round);
        if (summary.passed && this.levelIdx + 1 < LEVELS.length) {
          this.loadLevel(this.levelIdx + 1);
          this.startRound();
        } else {
          this.startRound();
        }
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new StroopDashGame();
});
