// 舒尔特闪电格 (schulte-sprint) - 视图渲染、毫秒计时与键盘/触控交互主控
import {
  createSession,
  startSession,
  tapCell,
  getNextTarget,
  sanitizeProgress,
  mergeProgressRecord,
  formatSeconds,
  RAINBOW_TINTS,
  MODES,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:schulte-sprint';

class SchulteSprintGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.level = LEVELS[0];
    this.session = null;

    // 训练辅助选项
    this.showFocalDot = true;
    this.hardcoreMode = false;

    // 交互与计时器状态
    this.rafId = null;
    this.focusedCellIndex = 0;
    this.skipNextClickCell = -1;
    this.skipNextClickTimer = null;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
  }

  loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return sanitizeProgress(raw, LEVELS.length);
    } catch {
      return {};
    }
  }

  persistProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // 隐私模式下忽略写入失败
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elLevelTag = document.getElementById('level-tag');
    this.elRuleText = document.getElementById('rule-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elNextTarget = document.getElementById('next-target');
    this.elStopwatch = document.getElementById('stopwatch');
    this.elProgressBadge = document.getElementById('progress-badge');
    this.elBestBadge = document.getElementById('best-badge');
    this.elMistakeBadge = document.getElementById('mistake-badge');
    this.elBoard = document.getElementById('schulte-board');
    this.elFocalOverlay = document.getElementById('focal-overlay');
    this.elStatusLine = document.getElementById('status-line');

    this.elStartBtn = document.getElementById('start-btn');
    this.elReshuffleBtn = document.getElementById('reshuffle-btn');
    this.elFocalToggle = document.getElementById('focal-toggle');
    this.elFadeToggle = document.getElementById('fade-toggle');
    this.elThresholdBar = document.getElementById('threshold-bar');

    this.elTipPanel = document.getElementById('tip-panel');
    this.elTipText = document.getElementById('tip-text');
    this.elDualLegend = document.getElementById('dual-legend');

    this.elReportPanel = document.getElementById('report-panel');
    this.elRepTier = document.getElementById('rep-tier');
    this.elRepStars = document.getElementById('rep-stars');
    this.elNewRecordBadge = document.getElementById('new-record-badge');
    this.elRepTotal = document.getElementById('rep-total');
    this.elRepAvg = document.getElementById('rep-avg');
    this.elRepFastest = document.getElementById('rep-fastest');
    this.elRepAcc = document.getElementById('rep-acc');
    this.elRepComment = document.getElementById('rep-comment');
    this.elRetryBtn = document.getElementById('retry-btn');
    this.elNextBtn = document.getElementById('next-btn');
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.announceLevel();
    });

    this.elStartBtn.addEventListener('click', () => {
      if (!this.session) return;
      if (this.session.status === 'ready') {
        sound.playClick();
        startSession(this.session, performance.now());
        this.startStopwatchLoop();
        this.elStartBtn.disabled = true;
        this.elStartBtn.textContent = '⏱️ 计时中…';
        this.setStatus('计时已启动！眼睛盯住中心，飞快点击目标！', '');
        sound.speak('start', '准备好了吗？开始计时，冲呀！');
      } else if (this.session.status === 'completed') {
        this.reshuffleCurrentLevel(true);
      }
    });

    this.elReshuffleBtn.addEventListener('click', () => {
      this.reshuffleCurrentLevel(true);
    });

    this.elRetryBtn.addEventListener('click', () => {
      this.reshuffleCurrentLevel(true);
    });

    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    });

    this.elFocalToggle.addEventListener('click', () => {
      sound.playClick();
      this.showFocalDot = !this.showFocalDot;
      this.syncToggleUI();
      if (this.showFocalDot) {
        sound.speak('eye_tip', '眼睛盯着正中间，用余光扫视全盘，寻找目标会又稳又快哦！');
      }
    });

    this.elFadeToggle.addEventListener('click', () => {
      sound.playClick();
      this.hardcoreMode = !this.hardcoreMode;
      this.syncToggleUI();
      this.elBoard.classList.toggle('hardcore-mode', this.hardcoreMode);
      this.setStatus(
        this.hardcoreMode
          ? '已开启硬核训练：已点过的格子保持原样不变暗，考验纯记忆与扫视！'
          : '已切换淡出标记：点过的格子会自动淡出，方便快速观察进度。',
        '',
      );
    });

    // 极速响应触控与鼠标（pointerdown 零延迟触发，click 兜底键盘回车/空格及无 pointer 事件）
    this.elBoard.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const btn = e.target.closest('.grid-cell');
      if (!btn) return;
      const idx = Number(btn.dataset.index);
      if (!Number.isInteger(idx)) return;
      this.focusedCellIndex = idx;
      this.markSkipNextClick(idx);
      this.handleCellTap(idx, btn);
    });

    this.elBoard.addEventListener('click', (e) => {
      const btn = e.target.closest('.grid-cell');
      if (!btn) return;
      const idx = Number(btn.dataset.index);
      if (!Number.isInteger(idx)) return;
      if (this.skipNextClickCell === idx) {
        this.clearSkipNextClick();
        return;
      }
      this.focusedCellIndex = idx;
      this.handleCellTap(idx, btn);
    });

    // 键盘方向键网格导航 + R 重排 + 通关回车下一关
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.reshuffleCurrentLevel(true);
        return;
      }

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        this.moveKeyboardFocus(e.key);
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && this.session?.status === 'completed') {
        const active = document.activeElement;
        if (!active || active === document.body || active.classList.contains('grid-cell')) {
          e.preventDefault();
          sound.playClick();
          const nextIdx = (this.levelIdx + 1) % LEVELS.length;
          this.loadLevel(nextIdx, true);
        }
      }
    });
  }

  markSkipNextClick(idx) {
    this.skipNextClickCell = idx;
    if (this.skipNextClickTimer) clearTimeout(this.skipNextClickTimer);
    this.skipNextClickTimer = setTimeout(() => {
      this.skipNextClickCell = -1;
      this.skipNextClickTimer = null;
    }, 350);
  }

  clearSkipNextClick() {
    this.skipNextClickCell = -1;
    if (this.skipNextClickTimer) {
      clearTimeout(this.skipNextClickTimer);
      this.skipNextClickTimer = null;
    }
  }

  moveKeyboardFocus(key) {
    if (!this.session) return;
    const size = this.session.size;
    const total = this.session.total;
    const activeEl = document.activeElement;
    let idx = this.focusedCellIndex;

    if (activeEl && activeEl.classList.contains('grid-cell')) {
      idx = Number(activeEl.dataset.index);
    } else if (idx < 0 || idx >= total) {
      idx = 0;
    }

    let row = Math.floor(idx / size);
    let col = idx % size;

    if (activeEl && activeEl.classList.contains('grid-cell')) {
      if (key === 'ArrowUp') row = (row - 1 + size) % size;
      if (key === 'ArrowDown') row = (row + 1) % size;
      if (key === 'ArrowLeft') col = (col - 1 + size) % size;
      if (key === 'ArrowRight') col = (col + 1) % size;
    }

    const nextIdx = row * size + col;
    this.focusedCellIndex = nextIdx;
    const targetBtn = this.elBoard.querySelector(`.grid-cell[data-index="${nextIdx}"]`);
    if (targetBtn) targetBtn.focus({ preventScroll: true });
  }

  syncToggleUI() {
    this.elFocalToggle.classList.toggle('active', this.showFocalDot);
    this.elFocalToggle.setAttribute('aria-pressed', String(this.showFocalDot));
    this.elFocalToggle.querySelector('.toggle-state').textContent = this.showFocalDot ? '开' : '关';
    this.elFocalOverlay.classList.toggle('hidden', !this.showFocalDot);

    this.elFadeToggle.classList.toggle('hardcore-active', this.hardcoreMode);
    this.elFadeToggle.setAttribute('aria-pressed', String(this.hardcoreMode));
    this.elFadeToggle.querySelector('.toggle-state').textContent = this.hardcoreMode
      ? '保持原样（硬核）'
      : '淡出标记';
  }

  stopStopwatchLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  startStopwatchLoop() {
    this.stopStopwatchLoop();
    const tick = () => {
      if (!this.session || this.session.status !== 'running') {
        this.rafId = null;
        return;
      }
      const liveMs = Math.max(0, performance.now() - this.session.startedAt);
      this.elStopwatch.textContent = `${formatSeconds(liveMs)} 秒`;
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  announceLevel() {
    if (!this.level) return;
    sound.speak(this.level.voiceKey, `${this.level.title}。${this.level.ruleText}${this.level.tip}`);
  }

  loadLevel(idx, announce = false) {
    this.stopStopwatchLoop();
    this.clearSkipNextClick();
    this.levelIdx = ((idx % LEVELS.length) + LEVELS.length) % LEVELS.length;
    this.level = LEVELS[this.levelIdx];
    this.session = createSession(this.level);
    this.focusedCellIndex = Math.floor(this.session.total / 2);

    this.renderNavigation();
    this.renderLevelMeta();
    this.renderBoard();
    this.updateHUD();
    this.syncToggleUI();

    this.elTipPanel.hidden = false;
    this.elReportPanel.hidden = true;
    this.elStartBtn.disabled = false;
    this.elStartBtn.textContent = '▶ 开始计时';
    this.setStatus(
      `已就绪！直接点击【${getNextTarget(this.session)?.fullLabel || ''}】立即启动秒表，或按 R 键重排。`,
      '',
    );

    if (announce) {
      this.announceLevel();
    }
  }

  reshuffleCurrentLevel(playSfx = true) {
    if (playSfx) sound.playShuffle();
    this.loadLevel(this.levelIdx, false);
  }

  renderNavigation() {
    // 顶部总星数（12 关 × 3 星 = 36）
    const totalStars = Object.values(this.progress).reduce((sum, rec) => sum + (rec?.stars || 0), 0);
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;

    // 4 大篇章切换（全部解锁）
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn';
      btn.style.setProperty('--cc', ch.color);
      if (this.level.chapter === ch.id) btn.classList.add('active');
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lvl) => lvl.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    // 当前篇章 3 关直选
    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((lvl) => lvl.chapter === this.level.chapter);
    for (const lvl of chapterLevels) {
      const rec = this.progress[lvl.id];
      const stars = rec?.stars || 0;
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      const bestStr = rec?.bestMs ? `${formatSeconds(rec.bestMs)}秒` : '未挑战';

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'lv-pill';
      if (lvl.id === this.level.id) pill.classList.add('active');
      pill.innerHTML = `
        <span class="lv-title">${lvl.id}. ${lvl.title}</span>
        <span class="lv-sub">
          <span class="lv-stars">${starStr}</span>
          <span>${bestStr}</span>
        </span>
      `;
      pill.addEventListener('click', () => {
        sound.playClick();
        const targetIdx = LEVELS.findIndex((item) => item.id === lvl.id);
        if (targetIdx >= 0) this.loadLevel(targetIdx, false);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  renderLevelMeta() {
    this.elLevelTag.textContent = `第 ${this.level.id} / ${LEVELS.length} 关`;
    this.elRuleText.textContent = this.level.ruleText;
    this.elTipText.textContent = this.level.tip;
    this.elDualLegend.hidden = this.level.mode !== MODES.DUAL_COLOR;
    this.elThresholdBar.innerHTML = `
      <span>⭐⭐⭐ 金牌 ≤ ${formatSeconds(this.level.goldMs)} 秒（0失误）</span>
      <span>⭐⭐ 银牌 ≤ ${formatSeconds(this.level.silverMs)} 秒</span>
    `;
  }

  renderBoard() {
    const size = this.session.size;
    this.elBoard.className = `schulte-board grid-${size}`;
    if (this.hardcoreMode) this.elBoard.classList.add('hardcore-mode');
    this.elBoard.innerHTML = '';

    for (const cell of this.session.cells) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'grid-cell';
      btn.dataset.index = String(cell.index);
      btn.dataset.key = cell.key;
      btn.setAttribute('aria-label', cell.fullLabel);

      if (cell.color === 'red') {
        btn.classList.add('cell-red');
        const tag = document.createElement('span');
        tag.className = 'cell-color-tag';
        tag.textContent = '红';
        btn.appendChild(tag);
      } else if (cell.color === 'blue') {
        btn.classList.add('cell-blue');
        const tag = document.createElement('span');
        tag.className = 'cell-color-tag';
        tag.textContent = '蓝';
        btn.appendChild(tag);
      } else if (cell.tintIndex >= 0) {
        const tint = RAINBOW_TINTS[cell.tintIndex % RAINBOW_TINTS.length];
        btn.style.backgroundColor = tint.bg;
        btn.style.borderColor = tint.border;
      }

      const numSpan = document.createElement('span');
      numSpan.className = 'cell-value';
      numSpan.textContent = cell.label;
      btn.appendChild(numSpan);

      this.elBoard.appendChild(btn);
    }
  }

  updateHUD() {
    const next = getNextTarget(this.session);
    this.elNextTarget.className = 'target-chip';

    if (next) {
      this.elNextTarget.textContent = next.fullLabel;
      if (next.color === 'red') this.elNextTarget.classList.add('target-red');
      if (next.color === 'blue') this.elNextTarget.classList.add('target-blue');
    } else {
      this.elNextTarget.textContent = '完成!';
      this.elNextTarget.classList.add('target-done');
    }

    if (this.session.status === 'ready') {
      this.elStopwatch.textContent = '00.00 秒';
    } else if (this.session.status === 'completed') {
      this.elStopwatch.textContent = `${formatSeconds(this.session.elapsedMs)} 秒`;
    }

    this.elProgressBadge.textContent = `进度 ${this.session.nextIndex} / ${this.session.total}`;

    const rec = this.progress[this.level.id];
    this.elBestBadge.textContent = rec?.bestMs
      ? `🏆 最佳 ${formatSeconds(rec.bestMs)} 秒`
      : '🏆 最佳 --';

    this.elMistakeBadge.textContent = `失误 ${this.session.mistakes}`;
    this.elMistakeBadge.classList.toggle('has-mistake', this.session.mistakes > 0);
  }

  setStatus(text, tone = '') {
    this.elStatusLine.textContent = text;
    this.elStatusLine.className = 'status-line';
    if (tone) this.elStatusLine.classList.add(tone);
  }

  triggerFlash(el, className) {
    if (!el) return;
    if (el._flashTimer) {
      clearTimeout(el._flashTimer);
      el._flashTimer = null;
    }
    el.classList.remove('hit-flash', 'wrong-flash');
    // 触发重排以允许连续点击重复播放短反馈动画
    void el.offsetWidth;
    el.classList.add(className);
    el._flashTimer = setTimeout(() => {
      el.classList.remove(className);
      el._flashTimer = null;
    }, 280);
  }

  handleCellTap(cellIndex, cellBtn) {
    if (!this.session || this.session.status === 'completed') return;

    const now = performance.now();
    const res = tapCell(this.session, cellIndex, now);

    if (res.reason === 'already-done' || res.reason === 'invalid') {
      return;
    }

    if (res.justStarted) {
      this.startStopwatchLoop();
      this.elStartBtn.disabled = true;
      this.elStartBtn.textContent = '⏱️ 计时中…';
    }

    if (res.ok) {
      sound.playTap(this.session.nextIndex - 1, res.splitMs);
      if (cellBtn) {
        cellBtn.classList.add('is-done');
        this.triggerFlash(cellBtn, 'hit-flash');
      }

      this.updateHUD();

      if (res.completed && res.report) {
        this.finishRound(res.report);
      } else {
        const next = getNextTarget(this.session);
        const speedNote = res.splitMs > 0 ? `（间隔 ${res.splitMs} ms）` : '';
        this.setStatus(`命中【${res.tapped.fullLabel}】${speedNote} → 快找【${next.fullLabel}】！`, 'ok');
      }
    } else if (res.reason === 'wrong') {
      sound.playWrong();
      this.triggerFlash(cellBtn, 'wrong-flash');
      this.updateHUD();
      this.setStatus(
        `点成了【${res.tapped.fullLabel}】，现在要找的是【${res.expected.fullLabel}】哦！`,
        'warn',
      );
      if (this.session.mistakes === 1 || this.session.mistakes % 3 === 0) {
        sound.speak('wrong', `现在要找的是${res.expected.fullLabel}`);
      }
    }
  }

  finishRound(report) {
    this.stopStopwatchLoop();

    const prevRecord = this.progress[this.level.id] || null;
    const { record, isNewRecord } = mergeProgressRecord(prevRecord, {
      stars: report.stars,
      elapsedMs: report.elapsedMs,
    });
    this.progress[this.level.id] = record;
    this.persistProgress();

    this.renderNavigation();
    this.updateHUD();

    this.elStartBtn.disabled = false;
    this.elStartBtn.textContent = '🔄 再挑战一次';

    this.elTipPanel.hidden = true;
    this.elReportPanel.hidden = false;

    this.elRepTier.textContent = `${report.badge} ${report.tier}`;
    this.elRepStars.textContent = '⭐'.repeat(report.stars) + '☆'.repeat(3 - report.stars);
    this.elNewRecordBadge.hidden = !isNewRecord;

    this.elRepTotal.textContent = `${formatSeconds(report.elapsedMs)} 秒`;
    this.elRepAvg.textContent = `${report.avgPerItemMs} ms/格`;
    this.elRepFastest.textContent = `${report.fastestSplitMs} ms`;
    this.elRepAcc.textContent = `${report.accuracy}% · ${report.mistakes} 失误`;
    this.elRepComment.textContent = report.comment;

    const nextIsWrap = this.levelIdx === LEVELS.length - 1;
    this.elNextBtn.textContent = nextIsWrap ? '回到第 1 关 ↺' : '下一关 ➔';

    this.setStatus(
      `通关完成！总耗时 ${formatSeconds(report.elapsedMs)} 秒，评定【${report.tier}】${isNewRecord ? ' · 🎉 刷新最佳纪录！' : ''}`,
      'ok',
    );

    if (isNewRecord) {
      sound.playNewRecord();
      sound.speak('new_record', `哇塞！刷新个人最佳纪录啦！总耗时${formatSeconds(report.elapsedMs)}秒！`);
    } else {
      sound.playFinish();
      sound.speak(report.voiceKey, `${report.tier}！${report.comment}`);
    }

    if (window.innerWidth <= 780 && this.elReportPanel.scrollIntoView) {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.elReportPanel.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new SchulteSprintGame();
});
