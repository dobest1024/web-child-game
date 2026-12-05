// 标点小剧场 (punctuation-theater) - 漫画剧场 Canvas 舞台与互动主控
import {
  PUNCTUATION_CATALOG,
  getPunctuationInfo,
  renderSentence,
  evaluateSlots,
  previewStageMood,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:punctuation-theater';
const W = 640;
const H = 310;

function drawRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawStar(ctx, cx, cy, outerR, innerR, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

class PunctuationTheaterGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.placedMarks = [];
    this.activeSlot = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lastWrongIndices = new Set();

    // 舞台演出动画状态
    this.stageMood = 'waiting';
    this.stageBanner = '';
    this.stageBannerTone = 'neutral';
    this.propMode = 'normal';
    this.animTime = 0;
    this.confetti = [];
    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rafId = null;

    this.bindDOM();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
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
        // 隐私模式下忽略写入失败
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elScenePrompt = document.getElementById('scene-prompt');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');
    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elSlotStatus = document.getElementById('slot-status');
    this.elSentenceBoard = document.getElementById('sentence-board');
    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elUndoBtn = document.getElementById('undo-btn');
    this.elClearBtn = document.getElementById('clear-btn');
    this.elPaletteGrid = document.getElementById('palette-grid');
    this.elRhymeMark = document.getElementById('rhyme-mark');
    this.elRhymeName = document.getElementById('rhyme-name');
    this.elRhymeText = document.getElementById('rhyme-text');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elFeedback = document.getElementById('feedback-box');
    this.elNextBar = document.getElementById('next-bar');
    this.elNextBtn = document.getElementById('next-btn');

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.readCurrentSentence();
    });

    this.elSubmitBtn.addEventListener('click', () => this.performStage());
    this.elUndoBtn.addEventListener('click', () => this.undoSlot());
    this.elClearBtn.addEventListener('click', () => this.clearAllSlots());
    this.elHintBtn.addEventListener('click', () => this.showHint());

    this.elNextBtn.addEventListener('click', () => {
      sound.playClick();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    });

    this.elSentenceBoard.addEventListener('click', (e) => {
      const btn = e.target.closest('.slot-btn');
      if (!btn) return;
      const idx = Number(btn.dataset.slot);
      if (!Number.isInteger(idx)) return;
      this.handleSlotClick(idx);
    });

    this.elPaletteGrid.addEventListener('click', (e) => {
      const card = e.target.closest('.mark-card');
      if (!card) return;
      const mark = card.dataset.mark;
      if (mark) this.placeMark(mark);
    });

    this.elPaletteGrid.addEventListener('mouseover', (e) => {
      const card = e.target.closest('.mark-card');
      if (card && card.dataset.mark) this.updateRhymeCard(card.dataset.mark);
    });

    this.elPaletteGrid.addEventListener('focusin', (e) => {
      const card = e.target.closest('.mark-card');
      if (card && card.dataset.mark) this.updateRhymeCard(card.dataset.mark);
    });

    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const level = this.currentLevel();

      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (idx < level.palette.length) {
          e.preventDefault();
          this.placeMark(level.palette[idx]);
        }
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        this.undoSlot();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.activeSlot = (this.activeSlot - 1 + level.expected.length) % level.expected.length;
        this.renderSentenceBoard();
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.activeSlot = (this.activeSlot + 1) % level.expected.length;
        this.renderSentenceBoard();
        return;
      }

      if (e.key === 'Enter') {
        const activeEl = document.activeElement;
        const isNativeControl = activeEl && (
          activeEl.tagName === 'A'
          || activeEl.id === 'mute-btn'
          || activeEl.id === 'speak-btn'
          || activeEl.id === 'hint-btn'
          || activeEl.id === 'undo-btn'
          || activeEl.id === 'clear-btn'
          || activeEl.id === 'next-btn'
          || activeEl.classList.contains('chap-btn')
          || activeEl.classList.contains('lv-pill')
        );
        if (isNativeControl) return;
        e.preventDefault();
        if (this.solved) {
          const nextIdx = (this.levelIdx + 1) % LEVELS.length;
          this.loadLevel(nextIdx, true);
        } else {
          this.performStage();
        }
      }
    });
  }

  currentLevel() {
    return LEVELS[this.levelIdx];
  }

  loadLevel(index, announceChapter = false) {
    const prevChapter = LEVELS[this.levelIdx]?.chapter;
    this.levelIdx = Math.max(0, Math.min(LEVELS.length - 1, index));
    const level = this.currentLevel();

    this.placedMarks = new Array(level.expected.length).fill('');
    this.activeSlot = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lastWrongIndices = new Set();
    this.stageMood = 'waiting';
    this.stageBanner = '';
    this.stageBannerTone = 'neutral';
    this.propMode = 'normal';
    this.confetti = [];

    this.elScenePrompt.textContent = level.scenePrompt;
    this.elLevelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
    this.elNextBar.style.display = 'none';
    this.elSubmitBtn.textContent = '🎬 开演看效果！';

    this.setFeedback(
      'neutral',
      '',
      '放上不同标点，小演员表情会立刻切换哦！全部放好后点击“开演看效果”！',
    );

    this.renderNav();
    this.renderPalette();
    this.renderSentenceBoard();
    this.updateRhymeCard(level.palette[0] || '。');
    this.updateTotalStars();

    if (announceChapter && level.chapter !== prevChapter) {
      const ch = CHAPTERS.find((c) => c.id === level.chapter);
      if (ch) sound.speak(`ch${ch.id}`, `进入第${ch.id}篇章，${ch.name}！`);
    }

    this.renderStage();
  }

  renderNav() {
    const cur = this.currentLevel();

    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chap-btn' + (ch.id === cur.chapter ? ' active' : '');
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name}`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    this.elLevelStrip.innerHTML = '';
    const chapLevels = LEVELS.filter((lv) => lv.chapter === cur.chapter);
    for (const lv of chapLevels) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lv-pill' + (lv.id === cur.id ? ' active' : '');
      const stars = this.progress[lv.id] || 0;
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);

      const numSpan = document.createElement('span');
      numSpan.className = 'lv-num';
      numSpan.textContent = `${lv.id}. ${lv.title}`;
      const starSpan = document.createElement('span');
      starSpan.className = 'lv-stars';
      starSpan.textContent = starStr;
      btn.append(numSpan, starSpan);

      btn.addEventListener('click', () => {
        sound.playClick();
        this.loadLevel(lv.id - 1, false);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderPalette() {
    const level = this.currentLevel();
    this.elPaletteGrid.innerHTML = '';

    level.palette.forEach((mark, i) => {
      const info = getPunctuationInfo(mark) || {
        mark,
        name: mark,
        color: '#475569',
        bg: '#f1f5f9',
      };
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mark-card';
      btn.dataset.mark = mark;
      btn.style.setProperty('--mk-color', info.color);
      btn.style.setProperty('--mk-bg', info.bg);
      btn.setAttribute('aria-label', `${info.name} ${mark}，快捷键 ${i + 1}`);

      const keySpan = document.createElement('span');
      keySpan.className = 'mark-key';
      keySpan.textContent = String(i + 1);

      const symSpan = document.createElement('span');
      symSpan.className = 'mark-symbol';
      symSpan.textContent = mark;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'mark-name';
      nameSpan.textContent = info.name;

      btn.append(keySpan, symSpan, nameSpan);
      this.elPaletteGrid.appendChild(btn);
    });
  }

  renderSentenceBoard() {
    const level = this.currentLevel();
    this.elSentenceBoard.innerHTML = '';

    const filledCount = this.placedMarks.filter(Boolean).length;
    this.elSlotStatus.textContent = `已放 ${filledCount} / ${level.expected.length}`;

    level.segments.forEach((seg, i) => {
      if (seg) {
        const span = document.createElement('span');
        span.className = 'seg-text';
        span.textContent = seg;
        this.elSentenceBoard.appendChild(span);
      }
      if (i < level.expected.length) {
        const mark = this.placedMarks[i];
        const info = mark ? getPunctuationInfo(mark) : null;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot-btn';
        btn.dataset.slot = String(i);
        if (i === this.activeSlot && !this.solved) btn.classList.add('active');
        if (mark) {
          btn.classList.add('filled');
          if (info) {
            btn.style.setProperty('--slot-color', info.color);
            btn.style.setProperty('--slot-bg', info.bg);
          }
          btn.textContent = mark;
          btn.setAttribute('aria-label', `第 ${i + 1} 个空位，已放${info ? info.name : mark}，点击可选中或清除`);
        } else {
          const idxSpan = document.createElement('span');
          idxSpan.className = 'slot-index';
          idxSpan.textContent = `${i + 1}`;
          btn.appendChild(idxSpan);
          btn.setAttribute('aria-label', `第 ${i + 1} 个标点空位，未填写`);
        }

        if (this.solved) {
          btn.classList.add('correct');
        } else if (this.lastWrongIndices.has(i)) {
          btn.classList.add('wrong');
        }

        this.elSentenceBoard.appendChild(btn);
      }
    });
  }

  updateRhymeCard(mark) {
    const info = getPunctuationInfo(mark) || PUNCTUATION_CATALOG[0];
    this.elRhymeMark.textContent = info.mark;
    this.elRhymeMark.style.color = info.color;
    this.elRhymeMark.style.background = info.bg;
    this.elRhymeMark.style.borderColor = info.color;
    this.elRhymeName.textContent = `${info.name} · ${info.role}`;
    this.elRhymeText.textContent = info.rhyme;
  }

  updateTotalStars() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  setFeedback(tone, badgeText, bodyText, ruleText = '') {
    this.elFeedback.className = 'feedback-box' + (tone && tone !== 'neutral' ? ` ${tone}` : '');
    this.elFeedback.innerHTML = '';

    if (badgeText) {
      const badge = document.createElement('div');
      badge.className = 'fb-badge';
      badge.textContent = badgeText;
      this.elFeedback.appendChild(badge);
    }

    const body = document.createElement('div');
    body.textContent = bodyText;
    this.elFeedback.appendChild(body);

    if (ruleText) {
      const rule = document.createElement('div');
      rule.className = 'fb-rule';
      rule.textContent = `📌 考点口诀：${ruleText}`;
      this.elFeedback.appendChild(rule);
    }
  }

  handleSlotClick(idx) {
    if (this.solved) {
      this.solved = false;
      this.elNextBar.style.display = 'none';
      this.elSubmitBtn.textContent = '🎬 开演看效果！';
    }
    this.lastWrongIndices.clear();
    // 若点击的就是当前已激活且有内容的空位，则清空它；否则切换激活空位
    if (this.activeSlot === idx && this.placedMarks[idx]) {
      this.placedMarks[idx] = '';
      sound.playRemove();
      this.updateLivePreview();
    } else {
      sound.playClick();
      this.activeSlot = idx;
      if (this.placedMarks[idx]) {
        this.updateRhymeCard(this.placedMarks[idx]);
      }
    }
    this.renderSentenceBoard();
    this.renderStage();
  }

  placeMark(mark) {
    if (this.solved) {
      // 允许通关后继续换标点玩搞笑彩蛋！
      this.solved = false;
      this.elNextBar.style.display = 'none';
      this.elSubmitBtn.textContent = '🎬 开演看效果！';
      this.confetti = [];
    }

    const level = this.currentLevel();
    this.lastWrongIndices.clear();
    this.placedMarks[this.activeSlot] = mark;
    sound.playPop();
    this.updateRhymeCard(mark);

    // 自动跳到下一个空位，便于孩子流畅连续填完
    const nextEmpty = this.placedMarks.findIndex((m, idx) => idx > this.activeSlot && !m);
    const anyEmpty = this.placedMarks.findIndex((m) => !m);
    if (nextEmpty !== -1) {
      this.activeSlot = nextEmpty;
    } else if (anyEmpty !== -1) {
      this.activeSlot = anyEmpty;
    } else {
      this.activeSlot = Math.min(this.activeSlot, level.expected.length - 1);
    }

    this.updateLivePreview();
    this.renderSentenceBoard();
    this.renderStage();
  }

  undoSlot() {
    if (this.solved) {
      this.solved = false;
      this.elNextBar.style.display = 'none';
      this.elSubmitBtn.textContent = '🎬 开演看效果！';
      this.confetti = [];
    }
    this.lastWrongIndices.clear();

    if (this.placedMarks[this.activeSlot]) {
      this.placedMarks[this.activeSlot] = '';
      sound.playRemove();
    } else {
      // 往前找最近一个已填的空位撤销
      let target = -1;
      for (let i = this.activeSlot - 1; i >= 0; i -= 1) {
        if (this.placedMarks[i]) {
          target = i;
          break;
        }
      }
      if (target === -1) {
        for (let i = this.placedMarks.length - 1; i >= 0; i -= 1) {
          if (this.placedMarks[i]) {
            target = i;
            break;
          }
        }
      }
      if (target !== -1) {
        this.placedMarks[target] = '';
        this.activeSlot = target;
        sound.playRemove();
      }
    }

    this.updateLivePreview();
    this.renderSentenceBoard();
    this.renderStage();
  }

  clearAllSlots() {
    const level = this.currentLevel();
    this.placedMarks = new Array(level.expected.length).fill('');
    this.activeSlot = 0;
    this.solved = false;
    this.lastWrongIndices.clear();
    this.confetti = [];
    this.elNextBar.style.display = 'none';
    this.elSubmitBtn.textContent = '🎬 开演看效果！';
    sound.playRemove();
    this.updateLivePreview();
    this.renderSentenceBoard();
    this.renderStage();
  }

  updateLivePreview() {
    const level = this.currentLevel();
    this.stageMood = previewStageMood(level, this.placedMarks);
    this.stageBanner = '';
    this.stageBannerTone = 'neutral';
    this.propMode = 'normal';

    // 如果所有空位填满且恰好是一个彩蛋组合，提前切换对应道具画面增加趣味
    if (this.placedMarks.every(Boolean) && Array.isArray(level.altReactions)) {
      const evalRes = evaluateSlots(level, this.placedMarks);
      if (evalRes.matchedEnding && evalRes.matchedEnding.propMode) {
        this.propMode = evalRes.matchedEnding.propMode;
      }
    }
  }

  readCurrentSentence() {
    const level = this.currentLevel();
    const sentence = renderSentence(level.segments, this.placedMarks);
    if (this.placedMarks.every(Boolean)) {
      sound.speakSentence(sentence, this.stageMood);
    } else {
      sound.speakSentence(`${level.scenePrompt} ${sentence}`, 'happy');
    }
  }

  showHint() {
    const level = this.currentLevel();
    this.hintsUsed += 1;
    sound.playHint();
    this.setFeedback('hint', '💡 语法小口诀', level.hint, level.ruleBadge);
    sound.speak(`rhyme_${level.chapter === 1 ? 'end' : level.chapter === 2 ? 'pause' : 'quote'}`, level.hint);
  }

  spawnConfetti() {
    const colors = ['#f43f5e', '#f59e0b', '#10b981', '#0ea5e9', '#a855f7', '#fb7185'];
    this.confetti = Array.from({ length: 34 }, (_, i) => ({
      x: 60 + ((i * 53) % (W - 120)),
      y: 28 + (i % 5) * 16,
      vx: (Math.sin(i * 2.1) * 0.9),
      vy: 1.0 + (i % 4) * 0.45,
      size: 5 + (i % 4) * 2,
      rot: i * 0.7,
      vrot: (i % 2 === 0 ? 1 : -1) * 0.08,
      color: colors[i % colors.length],
    }));
  }

  performStage() {
    const level = this.currentLevel();
    const result = evaluateSlots(level, this.placedMarks);
    this.stageMood = result.mood;
    this.lastWrongIndices = new Set(result.wrongIndices);

    if (result.correct) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(level.id, stars);
      this.updateTotalStars();
      this.renderNav();
      this.propMode = result.matchedEnding?.propMode || level.successProp || 'normal';
      this.stageBanner = `🌟 ${result.matchedEnding?.title || '完美演出！'} ${'⭐'.repeat(stars)}`;
      this.stageBannerTone = 'ok';
      this.spawnConfetti();

      sound.playApplause();
      const sentence = renderSentence(level.segments, this.placedMarks);
      setTimeout(() => {
        sound.speakSentence(sentence, result.mood);
      }, 260);

      this.setFeedback(
        'ok',
        `🎉 ${result.matchedEnding?.title || '完美演出！'}（获得 ${'⭐'.repeat(stars)}）`,
        `${result.reactionText} ${level.explain}`,
        level.ruleBadge,
      );
      this.elNextBar.style.display = 'flex';
      this.elNextBtn.textContent = this.levelIdx === LEVELS.length - 1 ? '🏆 重温第一幕 ➔' : '下一幕好戏 ➔';
      this.elSubmitBtn.textContent = '🔁 再演一遍';
    } else {
      const isIncomplete = this.placedMarks.some((m) => !m);
      if (!isIncomplete) this.wrongAttempts += 1;

      if (result.matchedEnding && result.matchedEnding.isFunnyAlt) {
        this.propMode = result.matchedEnding.propMode || 'comic';
        this.stageBanner = `🎭 彩蛋：${result.matchedEnding.title}`;
        this.stageBannerTone = 'comic';
        sound.playBoing();
        const sentence = renderSentence(level.segments, this.placedMarks);
        setTimeout(() => {
          sound.speakSentence(sentence, result.mood);
        }, 280);
        this.setFeedback('comic', `🎭 搞笑反转：${result.matchedEnding.title}`, result.reactionText);
      } else if (isIncomplete) {
        sound.playClick();
        this.stageBanner = '请把所有空位填满再开演哦！';
        this.stageBannerTone = 'warn';
        this.setFeedback('warn', '⏳ 还有小演员没登台', result.reactionText);
      } else {
        sound.playBoing();
        this.stageBanner = '哎呀，小标点站错位置啦！';
        this.stageBannerTone = 'comic';
        this.setFeedback('comic', '🤔 再听听语气调一调', result.reactionText);
      }

      // 将光标跳回第一个错误空位方便修正
      if (result.wrongIndices.length > 0) {
        this.activeSlot = result.wrongIndices[0];
      }
    }

    this.renderSentenceBoard();
    this.renderStage();
  }

  startLoop() {
    if (this.reducedMotion) {
      this.renderStage();
      return;
    }
    const tick = () => {
      this.animTime += 0.04;
      if (this.confetti.length > 0) {
        for (const p of this.confetti) {
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vrot;
          if (p.y > H - 20) {
            p.y = 26;
            p.x = 60 + Math.random() * (W - 120);
          }
        }
      }
      this.renderStage();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  // ===================== Canvas 漫画剧场绘制 =====================

  renderStage() {
    const ctx = this.ctx;
    const level = this.currentLevel();
    const t = this.reducedMotion ? 0 : this.animTime;

    ctx.clearRect(0, 0, W, H);

    // 1. 剧场背景布景
    this.drawBackdrop(ctx, level.backdrop, t);

    // 2. 木质舞台地板与脚灯
    this.drawStageFloor(ctx, t);

    // 3. 特殊剧情道具（如伙食账大餐/青菜，或下雨天热茶）
    this.drawSceneProps(ctx, level, t);

    // 4. 舞台卡通小演员
    const hasCo = Boolean(level.coActor);
    const mainX = hasCo ? 235 : 320;
    const coX = 435;
    if (hasCo) {
      this.drawActor(ctx, level.coActor, coX, 254, this.getCoActorMood(), t + 1.4, true);
    }
    this.drawActor(ctx, level.actor, mainX, 256, this.stageMood, t, false);

    // 5. 漫画情绪特效（问号云、星星、冷汗、Zzz、音符等）
    this.drawMoodVfx(ctx, mainX, 168, this.stageMood, t);

    // 6. 漫画对白气泡（实时显示学生拼出的句子！）
    this.drawSpeechBubble(ctx, level, mainX);

    // 7. 彩纸礼花（过关欢呼）
    if (this.confetti.length > 0) {
      this.drawConfetti(ctx);
    }

    // 8. 红色丝绒剧场大幕与金色帘头（前景框）
    this.drawCurtains(ctx);

    // 9. 演出结果小横幅
    if (this.stageBanner) {
      this.drawStageBanner(ctx, this.stageBanner, this.stageBannerTone);
    }
  }

  getCoActorMood() {
    if (this.stageMood === 'celebrate' || this.stageMood === 'excited') return 'excited';
    if (this.stageMood === 'comic' || this.stageMood === 'shocked') return 'shocked';
    if (this.stageMood === 'puzzled') return 'puzzled';
    return 'happy';
  }

  drawBackdrop(ctx, kind, t) {
    ctx.save();
    if (kind === 'night') {
      const g = ctx.createLinearGradient(0, 24, 0, 242);
      g.addColorStop(0, '#0f172a');
      g.addColorStop(1, '#312e81');
      ctx.fillStyle = g;
      ctx.fillRect(32, 24, W - 64, 220);

      // 弯月
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(510, 82, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(520, 76, 21, 0, Math.PI * 2);
      ctx.fill();

      // 闪烁星星与北斗七星连线
      const dipper = [
        [105, 85], [142, 74], [176, 88], [208, 102],
        [244, 114], [250, 144], [212, 148],
      ];
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      dipper.forEach(([sx, sy], idx) => {
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();

      const allStars = [...dipper, [380, 66], [420, 96], [462, 126], [552, 118], [132, 134], [326, 78]];
      allStars.forEach(([sx, sy], idx) => {
        const pulse = 0.65 + 0.35 * Math.sin(t * 2.2 + idx);
        ctx.fillStyle = `rgba(254, 240, 138, ${pulse})`;
        drawStar(ctx, sx, sy, 4.5, 2, 4);
        ctx.fill();
      });
    } else if (kind === 'rain') {
      const g = ctx.createLinearGradient(0, 24, 0, 242);
      g.addColorStop(0, '#475569');
      g.addColorStop(1, '#94a3b8');
      ctx.fillStyle = g;
      ctx.fillRect(32, 24, W - 64, 220);

      // 传统屋檐与红灯笼
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(350, 28);
      ctx.lineTo(608, 28);
      ctx.lineTo(608, 86);
      ctx.lineTo(395, 86);
      ctx.closePath();
      ctx.fill();

      // 温暖红灯笼
      const sway = Math.sin(t * 1.4) * 3;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(430, 86);
      ctx.lineTo(430 + sway, 102);
      ctx.stroke();
      ctx.fillStyle = this.propMode === 'welcome' ? '#ef4444' : '#dc2626';
      ctx.beginPath();
      ctx.ellipse(430 + sway, 118, 15, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.fillRect(423 + sway, 100, 14, 4);
      ctx.fillRect(423 + sway, 134, 14, 4);

      // 动态细雨
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 24; i += 1) {
        const rx = 56 + ((i * 29) % 320);
        const ry = 36 + (((i * 43) + t * 85) % 195);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 14);
        ctx.stroke();
      }
    } else if (kind === 'banquet') {
      const g = ctx.createLinearGradient(0, 24, 0, 242);
      g.addColorStop(0, '#7f1d1d');
      g.addColorStop(1, '#b45309');
      ctx.fillStyle = g;
      ctx.fillRect(32, 24, W - 64, 220);

      // 古风圆窗花
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(320, 128, 56, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(264, 128);
      ctx.lineTo(376, 128);
      ctx.moveTo(320, 72);
      ctx.lineTo(320, 184);
      ctx.stroke();
    } else if (kind === 'seasons') {
      // 左春右秋分屏舞台
      const gL = ctx.createLinearGradient(0, 24, 0, 242);
      gL.addColorStop(0, '#bae6fd');
      gL.addColorStop(1, '#dcfce7');
      ctx.fillStyle = gL;
      ctx.fillRect(32, 24, (W - 64) / 2, 220);

      const gR = ctx.createLinearGradient(0, 24, 0, 242);
      gR.addColorStop(0, '#fed7aa');
      gR.addColorStop(1, '#fef3c7');
      ctx.fillStyle = gR;
      ctx.fillRect(W / 2, 24, (W - 64) / 2, 220);

      // 中央优雅虚线分界
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, 28);
      ctx.lineTo(W / 2, 240);
      ctx.stroke();
      ctx.setLineDash([]);

      // 左侧垂柳与粉花
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i += 1) {
        const bx = 76 + i * 38;
        ctx.beginPath();
        ctx.moveTo(bx, 30);
        ctx.quadraticCurveTo(bx + Math.sin(t + i) * 8, 95, bx + 6, 155);
        ctx.stroke();
      }
      // 右侧飘落枫叶
      ctx.fillStyle = '#ea580c';
      for (let i = 0; i < 6; i += 1) {
        const lx = 360 + i * 38;
        const ly = 58 + (((i * 31) + t * 22) % 150);
        ctx.beginPath();
        ctx.ellipse(lx, ly, 7, 4, t + i, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'classroom') {
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(32, 24, W - 64, 220);
      // 教室黑板
      drawRoundRect(ctx, 130, 56, 380, 148, 10);
      ctx.fillStyle = '#14532d';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#b45309';
      ctx.stroke();
      // 黑板粉笔小装饰
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('：“ ！”  “ ？”', 158, 96);
    } else if (kind === 'stage') {
      const g = ctx.createLinearGradient(0, 24, 0, 242);
      g.addColorStop(0, '#1e1b4b');
      g.addColorStop(1, '#4c1d95');
      ctx.fillStyle = g;
      ctx.fillRect(32, 24, W - 64, 220);

      // 聚光灯光束
      const sway = Math.sin(t * 0.9) * 24;
      ctx.fillStyle = 'rgba(254, 240, 138, 0.14)';
      ctx.beginPath();
      ctx.moveTo(150, 24);
      ctx.lineTo(240 + sway, 244);
      ctx.lineTo(395 + sway, 244);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(490, 24);
      ctx.lineTo(255 - sway, 244);
      ctx.lineTo(410 - sway, 244);
      ctx.closePath();
      ctx.fill();
    } else {
      // 明亮晴空草地类（garden / forest / rainbow / picnic）
      const g = ctx.createLinearGradient(0, 24, 0, 242);
      g.addColorStop(0, '#7dd3fc');
      g.addColorStop(0.7, '#e0f2fe');
      g.addColorStop(1, '#bbf7d0');
      ctx.fillStyle = g;
      ctx.fillRect(32, 24, W - 64, 220);

      // 彩虹布景
      if (kind === 'rainbow') {
        const bands = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
        bands.forEach((col, i) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.arc(320, 242, 198 - i * 8, Math.PI, 0);
          ctx.stroke();
        });
      }

      // 太阳与白云
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(536, 72, 22, 0, Math.PI * 2);
      ctx.fill();

      const drawCloud = (cx, cy, s) => {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(cx, cy, 18 * s, 0, Math.PI * 2);
        ctx.arc(cx + 18 * s, cy - 6 * s, 21 * s, 0, Math.PI * 2);
        ctx.arc(cx + 38 * s, cy, 16 * s, 0, Math.PI * 2);
        ctx.fill();
      };
      drawCloud(96 + Math.sin(t * 0.5) * 6, 72, 0.9);
      drawCloud(420 - Math.sin(t * 0.4) * 5, 84, 0.78);

      // 远山草坡
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.ellipse(170, 242, 180, 56, 0, Math.PI, 0);
      ctx.ellipse(470, 244, 190, 62, 0, Math.PI, 0);
      ctx.fill();

      if (kind === 'garden') {
        // 向日葵
        const drawSunflower = (fx, fy) => {
          ctx.strokeStyle = '#15803d';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx, fy + 44);
          ctx.stroke();
          ctx.fillStyle = '#facc15';
          for (let a = 0; a < 8; a += 1) {
            const ang = (a * Math.PI) / 4;
            ctx.beginPath();
            ctx.arc(fx + Math.cos(ang) * 11, fy + Math.sin(ang) * 11, 6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#78350f';
          ctx.beginPath();
          ctx.arc(fx, fy, 8, 0, Math.PI * 2);
          ctx.fill();
        };
        drawSunflower(116, 194);
        drawSunflower(526, 190);
      } else if (kind === 'forest') {
        // 小松树
        const drawPine = (px, py, sc) => {
          ctx.fillStyle = '#78350f';
          ctx.fillRect(px - 6 * sc, py, 12 * sc, 28 * sc);
          ctx.fillStyle = '#15803d';
          for (let k = 0; k < 2; k += 1) {
            ctx.beginPath();
            ctx.moveTo(px, py - (52 + k * 22) * sc);
            ctx.lineTo(px - (30 - k * 6) * sc, py - k * 24 * sc);
            ctx.lineTo(px + (30 - k * 6) * sc, py - k * 24 * sc);
            ctx.closePath();
            ctx.fill();
          }
        };
        drawPine(106, 212, 0.9);
        drawPine(538, 210, 0.95);
      } else if (kind === 'picnic') {
        // 红白格野餐布与水果篮
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(118, 240);
        ctx.lineTo(222, 226);
        ctx.lineTo(246, 244);
        ctx.lineTo(100, 244);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(138, 232, 18, 8);
        ctx.fillRect(178, 230, 18, 8);
        // 水果篮
        ctx.fillStyle = '#d97706';
        drawRoundRect(ctx, 472, 206, 60, 32, 8);
        ctx.fill();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(488, 204, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(504, 201, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(518, 205, 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawStageFloor(ctx, t) {
    // 舞台木地板
    const g = ctx.createLinearGradient(0, 240, 0, H);
    g.addColorStop(0, '#d97706');
    g.addColorStop(0.25, '#b45309');
    g.addColorStop(1, '#78350f');
    ctx.fillStyle = g;
    ctx.fillRect(28, 240, W - 56, H - 240);

    // 舞台前缘高光条
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(28, 240, W - 56, 3);

    // 柔和脚灯小灯泡
    for (let i = 0; i < 9; i += 1) {
      const lx = 78 + i * 60;
      const glow = 0.65 + 0.35 * Math.sin(t * 2 + i * 0.8);
      ctx.fillStyle = `rgba(254, 240, 138, ${glow})`;
      ctx.beginPath();
      ctx.arc(lx, 296, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawSceneProps(ctx, level, t) {
    // 第14关：美味伙食账餐桌道具（清菜 vs 大餐！）
    if (level.backdrop === 'banquet') {
      ctx.save();
      // 餐桌
      ctx.fillStyle = '#92400e';
      drawRoundRect(ctx, 276, 224, 118, 36, 8);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(284, 224, 102, 5);

      if (this.propMode === 'veggie') {
        // 只有一盘孤零零的小青菜
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(335, 222, 24, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.ellipse(331, 218, 9, 5, -0.3, 0, Math.PI * 2);
        ctx.ellipse(340, 218, 9, 5, 0.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (this.propMode === 'feast') {
        // 烤鸭 + 红烧肉 + 青菜三盘大餐 + 热气
        const dishes = [
          { x: 300, col: '#ea580c', r: 14 },
          { x: 335, col: '#b91c1c', r: 15 },
          { x: 370, col: '#16a34a', r: 12 },
        ];
        dishes.forEach((d, i) => {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.ellipse(d.x, 222, 18, 6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = d.col;
          ctx.beginPath();
          ctx.arc(d.x, 216, d.r * 0.72, Math.PI, 0);
          ctx.fill();
          // 袅袅热气
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const st = Math.sin(t * 2 + i) * 3;
          ctx.moveTo(d.x, 206);
          ctx.quadraticCurveTo(d.x + st, 196, d.x - st, 186);
          ctx.stroke();
        });
      }
      ctx.restore();
    }

    // 第13关：下雨天留客（留客热茶 vs 撑伞欲走）
    if (level.backdrop === 'rain') {
      if (this.propMode === 'welcome') {
        ctx.save();
        ctx.fillStyle = '#b45309';
        ctx.fillRect(310, 230, 52, 26);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(336, 224, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(336, 211);
        ctx.quadraticCurveTo(340, 202, 333, 194);
        ctx.stroke();
        ctx.restore();
      } else if (this.propMode === 'leave') {
        // 给书生头顶画一把油纸伞准备冒雨离开
        ctx.save();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(205, 168);
        ctx.lineTo(205, 226);
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(205, 172, 34, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  drawActor(ctx, type, cx, footY, mood, t, isCoActor = false) {
    ctx.save();
    const isExcited = mood === 'excited' || mood === 'celebrate';
    const isComic = mood === 'comic' || mood === 'shocked';
    const isPuzzled = mood === 'puzzled';
    const isSleepy = mood === 'sleepy';

    const bounce = isExcited
      ? Math.abs(Math.sin(t * 4.2)) * -12
      : mood === 'rhythm'
        ? Math.sin(t * 4.5) * 4
        : Math.sin(t * 1.8) * 2.5;
    const tilt = isPuzzled ? -0.1 : isComic ? Math.sin(t * 10) * 0.06 : 0;

    // 地面投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(cx, footY + 4, 34, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(cx, footY + bounce);
    ctx.rotate(tilt);

    const palette = {
      rabbit: { fur: '#ffffff', stroke: '#cbd5e1', belly: '#ffe4e6', outfit: '#fb7185' },
      bear: { fur: '#c08457', stroke: '#7c4a21', belly: '#fde68a', outfit: '#ef4444' },
      squirrel: { fur: '#ea580c', stroke: '#9a3412', belly: '#ffedd5', outfit: '#16a34a' },
      cat: { fur: '#fed7aa', stroke: '#c2410c', belly: '#fff7ed', outfit: '#8b5cf6' },
      scholar: { fur: '#fde68a', stroke: '#92400e', belly: '#0284c7', outfit: '#0284c7' },
    }[type] || { fur: '#ffffff', stroke: '#94a3b8', belly: '#fef3c7', outfit: '#0ea5e9' };

    // 松鼠大尾巴
    if (type === 'squirrel') {
      ctx.save();
      ctx.rotate(Math.sin(t * (isExcited ? 5 : 2)) * 0.14);
      ctx.fillStyle = '#ea580c';
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(34, -36, 20, 32, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 身体
    ctx.fillStyle = type === 'scholar' ? '#0ea5e9' : palette.fur;
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.5;
    drawRoundRect(ctx, -26, -54, 52, 50, 22);
    ctx.fill();
    ctx.stroke();

    // 肚皮/服饰细节
    if (type === 'scholar') {
      // 古装书生长袍金边与腰带
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(-26, -26, 52, 8);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-6, -27, 12, 10);
    } else {
      ctx.fillStyle = palette.belly;
      ctx.beginPath();
      ctx.ellipse(0, -26, 15, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      // 小领结
      ctx.fillStyle = palette.outfit;
      ctx.beginPath();
      ctx.moveTo(0, -48);
      ctx.lineTo(-10, -54);
      ctx.lineTo(-10, -42);
      ctx.closePath();
      ctx.moveTo(0, -48);
      ctx.lineTo(10, -54);
      ctx.lineTo(10, -42);
      ctx.closePath();
      ctx.fill();
    }

    // 表情联动小手臂
    ctx.strokeStyle = palette.stroke;
    ctx.fillStyle = type === 'scholar' ? '#0ea5e9' : palette.fur;
    ctx.lineWidth = 2.5;
    const armUp = isExcited ? -18 : isComic ? -10 : 0;
    ctx.beginPath();
    ctx.ellipse(-28, -34 + armUp, 8, 13, isExcited ? 0.8 : 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(28, -34 + armUp, 8, 13, isExcited ? -0.8 : -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 耳朵（头部后方）
    const earDroop = isSleepy ? 0.35 : isPuzzled ? 0.2 : 0;
    if (type === 'rabbit') {
      const drawEar = (side) => {
        ctx.save();
        ctx.translate(side * 14, -92);
        ctx.rotate(side * (0.14 + earDroop));
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, -20, 9, 24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fda4af';
        ctx.beginPath();
        ctx.ellipse(0, -18, 4.5, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      drawEar(-1);
      drawEar(1);
    } else if (type === 'bear') {
      [-22, 22].forEach((ex) => {
        ctx.fillStyle = palette.fur;
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ex, -95, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(ex, -95, 5.5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (type === 'cat' || type === 'squirrel') {
      [-1, 1].forEach((side) => {
        ctx.fillStyle = palette.fur;
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(side * 10, -96);
        ctx.lineTo(side * 26, -114);
        ctx.lineTo(side * 28, -86);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fda4af';
        ctx.beginPath();
        ctx.moveTo(side * 14, -95);
        ctx.lineTo(side * 24, -106);
        ctx.lineTo(side * 24, -90);
        ctx.closePath();
        ctx.fill();
      });
    }

    // 圆滚滚脑袋
    ctx.fillStyle = type === 'scholar' ? '#ffedd5' : palette.fur;
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -76, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 书生小乌纱帽
    if (type === 'scholar') {
      ctx.fillStyle = '#1e293b';
      drawRoundRect(ctx, -20, -114, 40, 18, 6);
      ctx.fill();
      // 帽翅
      ctx.beginPath();
      ctx.ellipse(-28, -104, 12, 4, -0.15, 0, Math.PI * 2);
      ctx.ellipse(28, -104, 12, 4, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(0, -104, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 腮红
    ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-16, -68, 6, 3.8, 0, 0, Math.PI * 2);
    ctx.ellipse(16, -68, 6, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 猫胡须
    if (type === 'cat') {
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 1.5;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(s * 18, -70);
        ctx.lineTo(s * 33, -72);
        ctx.moveTo(s * 18, -66);
        ctx.lineTo(s * 33, -64);
        ctx.stroke();
      });
    }

    // 动态表情五官（眼、眉、嘴）
    this.drawFace(ctx, mood, t, isCoActor);

    ctx.restore();
  }

  drawFace(ctx, mood, t, isCoActor) {
    const blink = !this.reducedMotion && Math.sin(t * 0.9 + (isCoActor ? 2 : 0)) > 0.96;

    ctx.strokeStyle = '#1e293b';
    ctx.fillStyle = '#1e293b';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';

    // 眼睛
    if (mood === 'excited' || mood === 'celebrate') {
      // 闪亮星星眼
      ctx.fillStyle = '#f59e0b';
      drawStar(ctx, -11, -78, 6.5, 3, 5);
      ctx.fill();
      drawStar(ctx, 11, -78, 6.5, 3, 5);
      ctx.fill();
    } else if (mood === 'happy' || mood === 'rhythm') {
      // 笑眯眯弯月眼
      [-11, 11].forEach((ex) => {
        ctx.beginPath();
        ctx.arc(ex, -76, 5.5, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      });
    } else if (mood === 'sleepy') {
      // 半睁困倦眼
      [-11, 11].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(ex - 5, -77);
        ctx.lineTo(ex + 5, -77);
        ctx.stroke();
      });
    } else if (mood === 'proud') {
      // 一只眨眼 + 一只亮眼
      ctx.beginPath();
      ctx.arc(-11, -78, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(7, -81);
      ctx.lineTo(15, -78);
      ctx.lineTo(7, -75);
      ctx.stroke();
    } else if (mood === 'comic' || mood === 'shocked') {
      // 漫画大白眼+小黑瞳
      [-11, 11].forEach((ex) => {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex, -78, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(ex, -78, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (blink) {
      [-11, 11].forEach((ex) => {
        ctx.beginPath();
        ctx.moveTo(ex - 4, -78);
        ctx.lineTo(ex + 4, -78);
        ctx.stroke();
      });
    } else {
      // 灵动大眼（含高光点）
      const lookY = mood === 'dreamy' ? -80 : -78;
      [-11, 11].forEach((ex) => {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(ex, lookY, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex - 1.5, lookY - 1.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 眉毛（疑问 / 搞笑 / 汗颜）
    if (mood === 'puzzled') {
      ctx.beginPath();
      ctx.moveTo(-16, -86);
      ctx.lineTo(-6, -88);
      ctx.moveTo(6, -85);
      ctx.quadraticCurveTo(11, -92, 17, -87);
      ctx.stroke();
    } else if (mood === 'sweat' || mood === 'comic') {
      ctx.beginPath();
      ctx.moveTo(-16, -88);
      ctx.lineTo(-6, -85);
      ctx.moveTo(16, -88);
      ctx.lineTo(6, -85);
      ctx.stroke();
    }

    // 嘴巴
    ctx.strokeStyle = '#1e293b';
    if (mood === 'excited' || mood === 'celebrate') {
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, -65, 8.5, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (mood === 'puzzled' || mood === 'shocked') {
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.ellipse(0, -62, 4.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (mood === 'comic' || mood === 'sweat') {
      // 波浪囧嘴
      ctx.beginPath();
      ctx.moveTo(-8, -62);
      ctx.quadraticCurveTo(-4, -66, 0, -62);
      ctx.quadraticCurveTo(4, -58, 8, -62);
      ctx.stroke();
    } else if (mood === 'sleepy') {
      ctx.beginPath();
      ctx.arc(0, -62, 3.2, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // 温暖微笑
      ctx.beginPath();
      ctx.arc(0, -66, 6.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
  }

  drawMoodVfx(ctx, cx, cy, mood, t) {
    ctx.save();
    if (mood === 'puzzled') {
      // 飘动的大问号云朵
      const qy = cy - 12 + Math.sin(t * 2.5) * 4;
      ctx.fillStyle = '#ede9fe';
      ctx.strokeStyle = '#7c3aed';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + 56, qy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6d28d9';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('？', cx + 57, qy + 1);

      ctx.fillStyle = '#7c3aed';
      ctx.font = '900 16px sans-serif';
      ctx.fillText('？', cx - 54, qy + 10);
    } else if (mood === 'excited' || mood === 'celebrate') {
      // 感叹号星星爆发
      ctx.fillStyle = '#f59e0b';
      drawStar(ctx, cx - 56, cy - 6 + Math.sin(t * 4) * 4, 10, 4.5, 5);
      ctx.fill();
      drawStar(ctx, cx + 58, cy - 10 + Math.cos(t * 4) * 4, 11, 5, 5);
      ctx.fill();
      ctx.fillStyle = '#e11d48';
      ctx.font = '900 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('！', cx + 62, cy + 22);
    } else if (mood === 'comic' || mood === 'sweat') {
      // 经典卡通蓝汗滴
      const dy = cy - 2 + ((t * 14) % 10);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx + 38, dy - 10);
      ctx.quadraticCurveTo(cx + 46, dy, cx + 38, dy + 6);
      ctx.quadraticCurveTo(cx + 30, dy, cx + 38, dy - 10);
      ctx.fill();
      ctx.stroke();
    } else if (mood === 'shocked') {
      // 惊吓闪电波纹
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(cx + s * 42, cy - 16);
        ctx.lineTo(cx + s * 54, cy - 8);
        ctx.lineTo(cx + s * 46, cy);
        ctx.lineTo(cx + s * 58, cy + 8);
        ctx.stroke();
      });
    } else if (mood === 'sleepy') {
      ctx.fillStyle = '#64748b';
      ctx.font = '900 16px sans-serif';
      ctx.fillText('Z', cx + 44, cy - 4 - ((t * 8) % 14));
      ctx.font = '900 12px sans-serif';
      ctx.fillText('z', cx + 56, cy - 16 - ((t * 8) % 14));
    } else if (mood === 'dreamy') {
      ctx.fillStyle = '#fde047';
      for (let i = 0; i < 6; i += 1) {
        const dx = cx + 38 + i * 9;
        const dy = cy - 8 + Math.sin(t * 2 + i) * 3;
        ctx.beginPath();
        ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mood === 'rhythm') {
      ctx.fillStyle = '#0284c7';
      ctx.font = '900 20px sans-serif';
      ctx.fillText('♪', cx - 54, cy + Math.sin(t * 4) * 5);
      ctx.fillStyle = '#ea580c';
      ctx.fillText('♫', cx + 50, cy - Math.sin(t * 4) * 5);
    } else if (mood === 'chat') {
      ctx.fillStyle = '#db2777';
      ctx.font = '900 22px sans-serif';
      ctx.fillText('“', cx - 54, cy - 4);
      ctx.fillText('”', cx + 44, cy - 4);
    }
    ctx.restore();
  }

  drawSpeechBubble(ctx, level, pointerX) {
    ctx.save();
    const bx = 58;
    const by = 38;
    const bw = W - 116;
    const bh = 58;

    // 气泡阴影与白底
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    drawRoundRect(ctx, bx + 2, by + 4, bw, bh, 16);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.strokeStyle = this.solved ? '#16a34a' : this.stageBannerTone === 'comic' ? '#f97316' : '#f59e0b';
    ctx.lineWidth = 2.6;
    drawRoundRect(ctx, bx, by, bw, bh, 16);
    ctx.fill();
    ctx.stroke();

    // 气泡小尖角指向主角
    const tipX = Math.max(bx + 36, Math.min(bx + bw - 36, pointerX));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.moveTo(tipX - 10, by + bh - 1);
    ctx.lineTo(tipX, by + bh + 13);
    ctx.lineTo(tipX + 10, by + bh - 1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tipX - 10, by + bh);
    ctx.lineTo(tipX, by + bh + 13);
    ctx.lineTo(tipX + 10, by + bh);
    ctx.stroke();

    // 渲染对白文字（高亮每个放入的标点！）
    const tokens = [];
    level.segments.forEach((seg, i) => {
      if (seg) tokens.push({ text: seg, isMark: false });
      if (i < level.expected.length) {
        const m = this.placedMarks[i];
        tokens.push({
          text: m || '▢',
          isMark: true,
          filled: Boolean(m),
          color: m ? (getPunctuationInfo(m)?.color || '#e11d48') : '#d97706',
        });
      }
    });

    const fullText = tokens.map((tk) => tk.text).join('');
    const fontSize = fullText.length > 22 ? 15 : fullText.length > 16 ? 17 : 19;
    ctx.font = `900 ${fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // 计算总宽，若超出单行则自动均匀折为两行
    const maxLineW = bw - 34;
    const lines = [[]];
    let curW = 0;
    for (const tk of tokens) {
      // 拆分普通文本逐字排布以支持精准换行
      const units = tk.isMark ? [tk] : Array.from(tk.text).map((ch) => ({ text: ch, isMark: false }));
      for (const u of units) {
        const uw = ctx.measureText(u.text).width + (u.isMark ? 2 : 0);
        if (curW + uw > maxLineW && lines[lines.length - 1].length > 0 && lines.length < 2) {
          lines.push([]);
          curW = 0;
        }
        lines[lines.length - 1].push({ ...u, w: uw });
        curW += uw;
      }
    }

    const lineGap = fontSize + 8;
    const startY = by + bh / 2 - ((lines.length - 1) * lineGap) / 2;
    lines.forEach((line, lineIdx) => {
      const totalLineW = line.reduce((s, u) => s + u.w, 0);
      let drawX = bx + (bw - totalLineW) / 2;
      const drawY = startY + lineIdx * lineGap;
      for (const u of line) {
        ctx.fillStyle = u.isMark ? u.color : '#1e293b';
        ctx.fillText(u.text, drawX, drawY);
        drawX += u.w;
      }
    });

    ctx.restore();
  }

  drawConfetti(ctx) {
    ctx.save();
    for (const p of this.confetti) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
    ctx.restore();
  }

  drawCurtains(ctx) {
    ctx.save();
    // 左右丝绒大幕
    const drawSide = (isRight) => {
      ctx.save();
      if (isRight) {
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
      }
      const g = ctx.createLinearGradient(0, 0, 44, 0);
      g.addColorStop(0, '#881337');
      g.addColorStop(0.5, '#be123c');
      g.addColorStop(1, '#9f1239');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(46, 0);
      ctx.quadraticCurveTo(32, 130, 22, 195);
      ctx.quadraticCurveTo(34, 245, 38, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();

      // 金色束带
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 196);
      ctx.quadraticCurveTo(14, 202, 24, 194);
      ctx.stroke();
      ctx.restore();
    };
    drawSide(false);
    drawSide(true);

    // 顶部波浪幕帘
    ctx.fillStyle = '#9f1239';
    ctx.fillRect(0, 0, W, 11);
    const scallops = 14;
    const sw = W / scallops;
    for (let i = 0; i < scallops; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#be123c' : '#9f1239';
      ctx.beginPath();
      ctx.arc(i * sw + sw / 2, 11, sw / 2 + 1, 0, Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(i * sw + sw / 2, 11, sw / 2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawStageBanner(ctx, text, tone) {
    ctx.save();
    ctx.font = '900 13.5px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    const tw = Math.min(W - 120, ctx.measureText(text).width + 28);
    const bx = (W - tw) / 2;
    const by = H - 30;
    drawRoundRect(ctx, bx, by, tw, 24, 99);
    ctx.fillStyle = tone === 'ok'
      ? 'rgba(22, 163, 74, 0.94)'
      : tone === 'comic'
        ? 'rgba(234, 88, 12, 0.94)'
        : 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, by + 12.5, tw - 16);
    ctx.restore();
  }
}

new PunctuationTheaterGame();
