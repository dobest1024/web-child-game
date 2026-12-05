// 彩虹接星星 (sky-catcher) - 60fps Canvas 渲染、触控/键盘交互与主循环
import {
  WORLD_W,
  WORLD_H,
  SHIELD_DURATION,
  MAGNET_DURATION,
  createGameState,
  setPlayerTargetX,
  movePlayerBy,
  toggleBasketColor,
  stepGame,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { VOICE_SCRIPTS } from './voice-map.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:sky-catcher';

const SKY_PALETTES = {
  morning: { top: '#38bdf8', mid: '#bae6fd', bottom: '#fef9c3', stars: false, aurora: false, rainbow: false },
  noon: { top: '#0ea5e9', mid: '#7dd3fc', bottom: '#e0f2fe', stars: false, aurora: false, rainbow: false },
  sunset: { top: '#fb7185', mid: '#fdba74', bottom: '#fef08a', stars: false, aurora: false, rainbow: false },
  dusk: { top: '#4f46e5', mid: '#a855f7', bottom: '#fbcfe8', stars: true, aurora: false, rainbow: false },
  twilight: { top: '#1e1b4b', mid: '#4338ca', bottom: '#818cf8', stars: true, aurora: false, rainbow: false },
  night: { top: '#0f172a', mid: '#1e3a8a', bottom: '#38bdf8', stars: true, aurora: false, rainbow: false },
  aurora: { top: '#0f172a', mid: '#1e1b4b', bottom: '#0f766e', stars: true, aurora: true, rainbow: false },
  rainbow: { top: '#38bdf8', mid: '#a5b4fc', bottom: '#fef3c7', stars: false, aurora: false, rainbow: true },
};

const VOICE_TEXT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

function makeParallaxClouds() {
  return [
    { x: 75, y: 66, scale: 0.95, speed: 12, alpha: 0.55 },
    { x: 280, y: 98, scale: 0.72, speed: 8, alpha: 0.42 },
    { x: 475, y: 62, scale: 1.05, speed: 14, alpha: 0.5 },
    { x: 185, y: 158, scale: 0.65, speed: 6, alpha: 0.34 },
    { x: 410, y: 145, scale: 0.8, speed: 9, alpha: 0.36 },
  ];
}

function makeTwinkleStars() {
  const arr = [];
  for (let i = 0; i < 34; i++) {
    arr.push({
      x: ((i * 173) % (WORLD_W - 20)) + 10,
      y: ((i * 97) % 230) + 18,
      r: (i % 3) * 0.7 + 1.1,
      phase: i * 0.85,
    });
  }
  return arr;
}

class SkyCatcherGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.level = LEVELS[0];
    this.state = createGameState(this.level, { status: 'ready' });

    this.keys = { left: false, right: false };
    this.activePointerId = null;
    this.clouds = makeParallaxClouds();
    this.bgStars = makeTwinkleStars();
    this.popups = [];
    this.particles = [];
    this.shakeTimer = 0;
    this.visualTime = 0;
    this.lastFrameTime = 0;
    this.announcedMeteor = false;
    this.announcedHighCombo = false;
    this.announcedColorTip = false;

    this.reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this.reducedMotion = Boolean(this.reducedMotionQuery && this.reducedMotionQuery.matches);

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
    this.elMissionText = document.getElementById('mission-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.elHudScore = document.getElementById('hud-score');
    this.elScoreFill = document.getElementById('score-progress-fill');
    this.elHudTimeTile = document.getElementById('hud-time-tile');
    this.elHudTime = document.getElementById('hud-time');
    this.elHudHearts = document.getElementById('hud-hearts');
    this.elHudCombo = document.getElementById('hud-combo');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elOverlay = document.getElementById('stage-overlay');
    this.elOverlayBadge = document.getElementById('overlay-badge');
    this.elOverlayTitle = document.getElementById('overlay-title');
    this.elOverlayStars = document.getElementById('overlay-stars');
    this.elOverlayDesc = document.getElementById('overlay-desc');
    this.elOverlayStats = document.getElementById('overlay-stats');
    this.elOverlayPrimary = document.getElementById('overlay-primary-btn');
    this.elOverlaySecondary = document.getElementById('overlay-secondary-btn');

    this.elColorBtn = document.getElementById('color-switch-btn');
    this.elColorIcon = document.getElementById('color-switch-icon');
    this.elColorTitle = document.getElementById('color-switch-title');
    this.elColorSub = document.getElementById('color-switch-sub');

    this.elBuffShield = document.getElementById('buff-shield');
    this.elBuffShieldTime = document.getElementById('buff-shield-time');
    this.elBuffShieldFill = document.getElementById('buff-shield-fill');
    this.elBuffMagnet = document.getElementById('buff-magnet');
    this.elBuffMagnetTime = document.getElementById('buff-magnet-time');
    this.elBuffMagnetFill = document.getElementById('buff-magnet-fill');

    this.elPauseBtn = document.getElementById('pause-btn');
    this.elRestartBtn = document.getElementById('restart-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.setupCanvasScale();
  }

  setupCanvasScale() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = WORLD_W * dpr;
    this.canvas.height = WORLD_H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  bindEvents() {
    if (this.reducedMotionQuery && this.reducedMotionQuery.addEventListener) {
      this.reducedMotionQuery.addEventListener('change', (e) => {
        this.reducedMotion = Boolean(e.matches);
      });
    }

    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.announceLevel();
    });

    this.elOverlayPrimary.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      if (this.state.status === 'ready') {
        this.beginPlay();
      } else if (this.state.status === 'paused') {
        this.resumePlay();
      } else if (this.state.status === 'won') {
        const nextIdx = (this.levelIdx + 1) % LEVELS.length;
        this.loadLevel(nextIdx, false);
        this.beginPlay();
      } else {
        this.restartCurrentLevel(true);
      }
    });

    this.elOverlaySecondary.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.restartCurrentLevel(true);
    });

    this.elPauseBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      if (this.state.status === 'ready') {
        this.beginPlay();
      } else if (this.state.status === 'playing') {
        this.pausePlay();
      } else if (this.state.status === 'paused') {
        this.resumePlay();
      } else {
        this.restartCurrentLevel(true);
      }
    });

    this.elRestartBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.restartCurrentLevel(true);
    });

    // 移动端触控与鼠标零延迟切色 + 键盘激活去重（严防 pointerdown + click 双触发）
    let skipNextColorClick = false;
    let skipColorClickTimer = null;
    this.elColorBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (this.elColorBtn.disabled) return;
      skipNextColorClick = true;
      if (skipColorClickTimer) clearTimeout(skipColorClickTimer);
      skipColorClickTimer = setTimeout(() => {
        skipNextColorClick = false;
        skipColorClickTimer = null;
      }, 450);
      this.handleToggleColor();
    });
    this.elColorBtn.addEventListener('click', (e) => {
      if (skipNextColorClick) {
        skipNextColorClick = false;
        if (skipColorClickTimer) {
          clearTimeout(skipColorClickTimer);
          skipColorClickTimer = null;
        }
        return;
      }
      if (e.detail !== 0) return;
      this.handleToggleColor();
    });

    // Canvas 直接指针/触控拖拽
    const clientToWorldX = (clientX) => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width) return WORLD_W / 2;
      return ((clientX - rect.left) / rect.width) * WORLD_W;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.init();
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // 忽略模拟指针无捕获上下文
      }
      setPlayerTargetX(this.state, clientToWorldX(e.clientX));
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointerId === e.pointerId) {
        e.preventDefault();
        setPlayerTargetX(this.state, clientToWorldX(e.clientX));
      } else if (e.pointerType === 'mouse' && e.buttons === 1) {
        setPlayerTargetX(this.state, clientToWorldX(e.clientX));
      }
    });

    const releasePointer = (e) => {
      if (this.activePointerId === e.pointerId) {
        this.activePointerId = null;
      }
    };
    this.canvas.addEventListener('pointerup', releasePointer);
    this.canvas.addEventListener('pointercancel', releasePointer);

    // 键盘操控：←/→ 或 A/D 移动，Space/Shift 切换颜色，P 暂停，Enter 开始/下一关
    window.addEventListener('keydown', (e) => {
      const key = e.key;
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') {
        e.preventDefault();
        this.keys.left = true;
      } else if (key === 'ArrowRight' || key === 'd' || key === 'D') {
        e.preventDefault();
        this.keys.right = true;
      } else if (key === ' ' || key === 'Spacebar' || key === 'Shift') {
        if (key === ' ' || key === 'Spacebar') e.preventDefault();
        if (!e.repeat) {
          this.handleToggleColor();
        }
      } else if (key === 'p' || key === 'P') {
        if (!e.repeat) {
          if (this.state.status === 'playing') this.pausePlay();
          else if (this.state.status === 'paused') this.resumePlay();
        }
      } else if (key === 'Enter') {
        const tag = document.activeElement?.tagName;
        const isNavOrControlBtn = tag === 'BUTTON' && document.activeElement !== this.elOverlayPrimary;
        if (!e.repeat && tag !== 'A' && !isNavOrControlBtn) {
          e.preventDefault();
          sound.init();
          if (this.state.status === 'ready') {
            this.beginPlay();
          } else if (this.state.status === 'paused') {
            this.resumePlay();
          } else if (this.state.status === 'won') {
            const nextIdx = (this.levelIdx + 1) % LEVELS.length;
            this.loadLevel(nextIdx, false);
            this.beginPlay();
          } else if (this.state.status === 'lost') {
            this.restartCurrentLevel(true);
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      const key = e.key;
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') this.keys.left = false;
      if (key === 'ArrowRight' || key === 'd' || key === 'D') this.keys.right = false;
    });

    window.addEventListener('blur', () => {
      this.keys.left = false;
      this.keys.right = false;
      this.activePointerId = null;
    });
  }

  announceLevel() {
    const ch = CHAPTERS.find((c) => c.id === this.level.chapter);
    sound.speak(ch?.voiceKey || null, this.level.mission);
  }

  handleToggleColor() {
    if (!this.level.colorSort) return;
    sound.init();
    const nextMode = toggleBasketColor(this.state);
    sound.playColorSwitch(nextMode);
    this.updateColorButton();
    if (this.state.status === 'playing') {
      const label = nextMode === 'gold' ? '切到金色篮子！' : '切到蓝色篮子！';
      this.addPopup(
        this.state.player.x,
        this.state.player.y - 34,
        label,
        nextMode === 'gold' ? '#b45309' : '#0369a1',
      );
    }
  }

  loadLevel(idx, announce = false) {
    sound.stopVoice();
    this.levelIdx = idx;
    this.level = LEVELS[idx];
    this.state = createGameState(this.level, { status: 'ready' });
    this.keys.left = false;
    this.keys.right = false;
    this.activePointerId = null;
    this.popups = [];
    this.particles = [];
    this.shakeTimer = 0;
    this.announcedMeteor = false;
    this.announcedHighCombo = false;
    this.announcedColorTip = false;

    this.elMissionText.textContent = this.level.mission;
    this.elLevelTag.textContent = `第 ${this.level.id} / ${LEVELS.length} 关 · ${this.level.title}`;
    this.setFeedback(this.level.tip, '');

    this.renderNavigation();
    this.updateStarBadge();
    this.updateColorButton();
    this.updateHUD();
    this.showReadyOverlay();
    this.render();

    if (announce) this.announceLevel();
  }

  restartCurrentLevel(autoStart = false) {
    this.loadLevel(this.levelIdx, false);
    if (autoStart) this.beginPlay();
  }

  beginPlay() {
    if (this.state.status !== 'ready') return;
    this.state.status = 'playing';
    this.elOverlay.classList.add('hidden');
    this.setFeedback(
      this.level.colorSort
        ? '双色分拣开始！金篮子接五角金星，蓝篮子接六角蓝星，按空格或大按钮切色！'
        : '出发接星星！拖动画布或按左右方向键移动云朵篮子！',
      'ok',
    );
    this.updatePauseButton();
  }

  pausePlay() {
    if (this.state.status !== 'playing') return;
    this.state.status = 'paused';
    this.keys.left = false;
    this.keys.right = false;
    this.showPauseOverlay();
    this.updatePauseButton();
  }

  resumePlay() {
    if (this.state.status !== 'paused') return;
    this.state.status = 'playing';
    this.elOverlay.classList.add('hidden');
    this.updatePauseButton();
  }

  setFeedback(text, tone = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = tone ? `feedback-box ${tone}` : 'feedback-box';
  }

  renderNavigation() {
    const activeChapter = this.level.chapter;
    this.elChapterStrip.innerHTML = '';
    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${ch.id === activeChapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name} (${ch.range[0]}–${ch.range[1]})`;
      btn.addEventListener('click', () => {
        sound.playClick();
        const firstIdx = LEVELS.findIndex((l) => l.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, false);
      });
      this.elChapterStrip.appendChild(btn);
    }

    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((l) => l.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `lv-pill${lv.id === this.level.id ? ' active' : ''}`;
      const stars = this.progress[lv.id] || 0;
      const starsText = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      pill.innerHTML = `<span class="lv-num">第${lv.id}关 · ${lv.title}</span><span class="lv-stars">${starsText}</span>`;
      pill.addEventListener('click', () => {
        sound.playClick();
        const idx = LEVELS.findIndex((x) => x.id === lv.id);
        if (idx >= 0) this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  updateColorButton() {
    const mode = this.state.player.colorMode;
    this.elColorBtn.classList.remove('mode-any', 'mode-gold', 'mode-cyan');

    if (!this.level.colorSort) {
      this.elColorBtn.disabled = true;
      this.elColorBtn.classList.add('mode-any');
      this.elColorIcon.textContent = '🌈';
      this.elColorTitle.textContent = '全能彩虹篮子';
      this.elColorSub.textContent = '本关无需换色（第 3 章开启双色切换）';
      return;
    }

    this.elColorBtn.disabled = false;
    if (mode === 'gold') {
      this.elColorBtn.classList.add('mode-gold');
      this.elColorIcon.textContent = '⭐';
      this.elColorTitle.textContent = '当前：金色篮子（接金星）';
      this.elColorSub.textContent = '点击或按空格 → 切换蓝色篮子';
    } else {
      this.elColorBtn.classList.add('mode-cyan');
      this.elColorIcon.textContent = '❄️';
      this.elColorTitle.textContent = '当前：蓝色篮子（接蓝星）';
      this.elColorSub.textContent = '点击或按空格 → 切换金色篮子';
    }
  }

  updatePauseButton() {
    if (this.state.status === 'playing') {
      this.elPauseBtn.textContent = '⏸ 暂停 (P)';
    } else if (this.state.status === 'paused') {
      this.elPauseBtn.textContent = '▶ 继续 (P)';
    } else if (this.state.status === 'ready') {
      this.elPauseBtn.textContent = '▶ 开始 (Enter)';
    } else {
      this.elPauseBtn.textContent = '🔄 再来一局';
    }
  }

  updateHUD() {
    const { score, timeLeft, hearts, maxHearts, combo, player, level } = this.state;
    this.elHudScore.textContent = `${score} / ${level.targetScore}`;
    const pct = Math.min(100, Math.round((score / Math.max(1, level.targetScore)) * 100));
    this.elScoreFill.style.width = `${pct}%`;

    this.elHudTime.textContent = `${timeLeft.toFixed(1)}s`;
    this.elHudTimeTile.classList.toggle('urgent', this.state.status === 'playing' && timeLeft <= 5.0);

    const fullHearts = '❤️'.repeat(Math.max(0, hearts));
    const emptyHearts = '🤍'.repeat(Math.max(0, maxHearts - hearts));
    this.elHudHearts.textContent = fullHearts + emptyHearts;
    this.elHudCombo.textContent = combo >= 5 ? `⚡ x${combo}` : `🔥 x${combo}`;

    // 护盾 & 磁铁状态条
    if (player.shieldTimer > 0) {
      this.elBuffShield.className = 'buff-pill active-shield';
      this.elBuffShieldTime.textContent = `${player.shieldTimer.toFixed(1)}s`;
      this.elBuffShieldFill.style.width = `${Math.min(100, (player.shieldTimer / SHIELD_DURATION) * 100)}%`;
    } else {
      this.elBuffShield.className = 'buff-pill inactive';
      this.elBuffShieldTime.textContent = '未开启';
      this.elBuffShieldFill.style.width = '0%';
    }

    if (player.magnetTimer > 0) {
      this.elBuffMagnet.className = 'buff-pill active-magnet';
      this.elBuffMagnetTime.textContent = `${player.magnetTimer.toFixed(1)}s`;
      this.elBuffMagnetFill.style.width = `${Math.min(100, (player.magnetTimer / MAGNET_DURATION) * 100)}%`;
    } else {
      this.elBuffMagnet.className = 'buff-pill inactive';
      this.elBuffMagnetTime.textContent = '未开启';
      this.elBuffMagnetFill.style.width = '0%';
    }

    this.updatePauseButton();
  }

  showReadyOverlay() {
    const ch = CHAPTERS.find((c) => c.id === this.level.chapter);
    this.elOverlay.classList.remove('hidden');
    this.elOverlayBadge.textContent = `${ch ? ch.icon : '🌈'} ${ch ? ch.name : ''} · 第 ${this.level.id} 关`;
    this.elOverlayTitle.textContent = this.level.title;
    this.elOverlayStars.textContent = '';
    this.elOverlayDesc.textContent = this.level.mission;
    this.elOverlayStats.innerHTML = `
      <span class="stat-chip">🎯 目标 ${this.level.targetScore} 分</span>
      <span class="stat-chip">⏱️ ${this.level.duration} 秒</span>
      <span class="stat-chip">❤️ ${this.level.hearts} 颗心</span>
    `;
    this.elOverlayPrimary.textContent = '🚀 开始挑战';
    this.elOverlaySecondary.style.display = 'none';
  }

  showPauseOverlay() {
    this.elOverlay.classList.remove('hidden');
    this.elOverlayBadge.textContent = '⏸ 已暂停';
    this.elOverlayTitle.textContent = `第 ${this.level.id} 关 · ${this.level.title}`;
    this.elOverlayStars.textContent = '';
    this.elOverlayDesc.textContent = '休息一下眼睛，准备好就继续接星星吧！';
    this.elOverlayStats.innerHTML = `
      <span class="stat-chip">⭐ 当前 ${this.state.score} / ${this.level.targetScore}</span>
      <span class="stat-chip">⏱️ 剩余 ${this.state.timeLeft.toFixed(1)}s</span>
    `;
    this.elOverlayPrimary.textContent = '▶ 继续游戏';
    this.elOverlaySecondary.style.display = 'inline-flex';
  }

  showEndOverlay(won) {
    this.elOverlay.classList.remove('hidden');
    if (won) {
      const stars = this.state.starsEarned;
      this.elOverlayBadge.textContent = '🎉 挑战成功！';
      this.elOverlayTitle.textContent = stars === 3 ? '完美三星通关！' : '顺利过关！';
      this.elOverlayStars.textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
      this.elOverlayDesc.textContent =
        stars === 3
          ? '你的动态追踪与躲避反应太惊人啦，继续向下一关冲刺！'
          : '成功达成目标分！零失误并拿下更高连击就能获得 3 颗星哦！';
      this.elOverlayStats.innerHTML = `
        <span class="stat-chip">🏆 得分 ${this.state.score}</span>
        <span class="stat-chip">🔥 最高连击 x${this.state.maxCombo}</span>
        <span class="stat-chip">⭐ 接星 ${this.state.starsCaught} 个</span>
      `;
      const isLast = this.levelIdx === LEVELS.length - 1;
      this.elOverlayPrimary.textContent = isLast ? '🎉 回到第 1 关' : '下一关 ➔';
      this.elOverlaySecondary.style.display = 'inline-flex';
    } else {
      const reasonHearts = this.state.loseReason === 'hearts';
      this.elOverlayBadge.textContent = '💪 差一点就过关啦';
      this.elOverlayTitle.textContent = reasonHearts ? '被雷雨小乌云电到啦' : '时间到，还差一点分！';
      this.elOverlayStars.textContent = '';
      this.elOverlayDesc.textContent = reasonHearts
        ? '盯紧天空顶部的 ⚡ 闪电预警提前躲开，再来一局一定能通关！'
        : `本局得到 ${this.state.score} 分，距离目标 ${this.level.targetScore} 分只差一点点，多追彩虹流星吧！`;
      this.elOverlayStats.innerHTML = `
        <span class="stat-chip">🎯 目标 ${this.level.targetScore}</span>
        <span class="stat-chip">⭐ 本局 ${this.state.score}</span>
        <span class="stat-chip">🔥 最高连击 x${this.state.maxCombo}</span>
      `;
      this.elOverlayPrimary.textContent = '🔄 再来一局';
      this.elOverlaySecondary.style.display = 'none';
    }
  }

  addPopup(x, y, text, color = '#0f172a') {
    this.popups.push({
      x: Math.max(48, Math.min(WORLD_W - 48, x)),
      y: Math.max(40, y),
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  burstParticles(x, y, colors, count = 12) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 65 + Math.random() * 135;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 35,
        r: 2.5 + Math.random() * 3,
        color: colors[i % colors.length],
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
      });
    }
  }

  handleEngineEvents(events) {
    for (const ev of events) {
      if (ev.type === 'spawn') {
        if (ev.itemType === 'meteor') {
          sound.playWarning('meteor');
          if (!this.announcedMeteor) {
            this.announcedMeteor = true;
            this.setFeedback('🌠 彩虹流星预警！看准顶部彩虹箭头，冲过去接住它（+25分）！', 'warn');
          }
        }
      } else if (ev.type === 'catch') {
        if (ev.itemType === 'meteor') {
          sound.playMeteor();
          this.burstParticles(ev.x, ev.y, ['#f43f5e', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7'], 18);
          this.addPopup(ev.x, ev.y - 16, `+${ev.points} 🌠`, '#9333ea');
        } else {
          sound.playStar(ev.combo);
          const col = ev.itemType === 'blueStar' ? '#0284c7' : '#d97706';
          this.burstParticles(
            ev.x,
            ev.y,
            ev.itemType === 'blueStar' ? ['#38bdf8', '#67e8f9', '#ffffff'] : ['#fde047', '#f59e0b', '#ffffff'],
            10,
          );
          const text = ev.bonus > 0 ? `+${ev.points} 连击!` : `+${ev.points}`;
          this.addPopup(ev.x, ev.y - 14, text, col);
        }

        if (ev.combo === 6 && !this.announcedHighCombo) {
          this.announcedHighCombo = true;
          this.setFeedback('🔥 太厉害啦！高连击触发额外加分，稳住节奏继续冲！', 'ok');
        }
      } else if (ev.type === 'pickup') {
        if (ev.itemType === 'shield') {
          sound.playShield();
          this.burstParticles(ev.x, ev.y, ['#22d3ee', '#34d399', '#ffffff'], 14);
          this.addPopup(ev.x, ev.y - 16, '🛡️ 彩虹护盾!', '#0e7490');
          this.setFeedback('🛡️ 彩虹护盾开启！6 秒内不怕雷雨小乌云！', 'ok');
          sound.speak('shield_on', VOICE_TEXT_BY_KEY.shield_on);
        } else if (ev.itemType === 'magnet') {
          sound.playMagnet();
          this.burstParticles(ev.x, ev.y, ['#ef4444', '#fbbf24', '#38bdf8'], 14);
          this.addPopup(ev.x, ev.y - 16, '🧲 吸星磁铁!', '#dc2626');
          this.setFeedback('🧲 吸星磁铁启动！星星自动飞进篮子啦！', 'ok');
          sound.speak('magnet_on', VOICE_TEXT_BY_KEY.magnet_on);
        } else if (ev.itemType === 'heart') {
          sound.playHeart();
          this.burstParticles(ev.x, ev.y, ['#fb7185', '#f43f5e', '#ffffff'], 12);
          this.addPopup(ev.x, ev.y - 16, ev.healed ? '❤️ +1 生命' : `+${ev.points} 满血奖`, '#e11d48');
        }
      } else if (ev.type === 'shieldBlock') {
        sound.playShieldBlock();
        this.burstParticles(ev.x, ev.y, ['#38bdf8', '#a5f3fc', '#fde047'], 14);
        this.addPopup(ev.x, ev.y - 18, '🛡️ 护盾挡住啦!', '#0284c7');
      } else if (ev.type === 'hazardHit') {
        sound.playHazard();
        if (!this.reducedMotion) this.shakeTimer = 0.28;
        this.burstParticles(ev.x, ev.y, ['#64748b', '#a855f7', '#facc15'], 14);
        this.addPopup(ev.x, ev.y - 18, '⚡ 小心乌云 -1❤️', '#dc2626');
        this.setFeedback('⚡ 碰到雷雨小乌云啦！提前看顶部 ⚡ 预警线闪开哦！', 'danger');
      } else if (ev.type === 'mismatch') {
        sound.playMismatch();
        if (!this.reducedMotion) this.shakeTimer = 0.16;
        this.addPopup(ev.x, ev.y - 18, '换颜色! -5', '#b45309');
        this.setFeedback(
          ev.expectedColor === 'gold'
            ? '💡 这是金色五角星！快按空格或大按钮切到【金色篮子】！'
            : '💡 这是蓝色六角星！快按空格或大按钮切到【蓝色篮子】！',
          'warn',
        );
        if (!this.announcedColorTip) {
          this.announcedColorTip = true;
          sound.speak('color_tip', VOICE_TEXT_BY_KEY.color_tip);
        }
      } else if (ev.type === 'win') {
        sound.playWin();
        this.saveProgress(this.level.id, ev.stars);
        this.updateStarBadge();
        this.renderNavigation();
        this.showEndOverlay(true);
        this.setFeedback(`🎉 恭喜以 ${ev.score} 分通关，获得 ${ev.stars} 颗星星！`, 'ok');
        const vKey = ev.stars === 3 ? 'win_3' : 'win_good';
        sound.speak(vKey, VOICE_TEXT_BY_KEY[vKey]);
      } else if (ev.type === 'lose') {
        sound.playLose();
        this.showEndOverlay(false);
        const vKey = ev.reason === 'hearts' ? 'retry_hearts' : 'retry_score';
        this.setFeedback(VOICE_TEXT_BY_KEY[vKey], 'warn');
        sound.speak(vKey, VOICE_TEXT_BY_KEY[vKey]);
      }
    }
  }

  startLoop() {
    const tick = (now) => {
      if (!this.lastFrameTime) this.lastFrameTime = now;
      const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;
      this.update(dt);
      this.render();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  update(dt) {
    this.visualTime += dt;

    // 背景视差云飘动
    if (!this.reducedMotion) {
      for (const c of this.clouds) {
        c.x += c.speed * dt;
        if (c.x > WORLD_W + 70) c.x = -70;
      }
    }

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    // 粒子与飘字更新
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life -= dt;
      p.y -= 36 * dt;
      if (p.life <= 0) this.popups.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 260 * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    if (this.state.status === 'playing') {
      const dir = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
      if (dir !== 0) {
        movePlayerBy(this.state, dir, dt);
      }
      const events = stepGame(this.state, dt);
      if (events.length > 0) this.handleEngineEvents(events);
      this.updateHUD();
    }
  }

  // ===== Canvas 绘制模块 =====
  render() {
    const ctx = this.ctx;
    ctx.save();

    if (this.shakeTimer > 0 && !this.reducedMotion) {
      const mag = (this.shakeTimer / 0.28) * 5;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    this.drawSkyBackground(ctx);
    this.drawTelegraphs(ctx);
    this.drawItems(ctx);
    this.drawPlayerBasket(ctx);
    this.drawParticles(ctx);
    this.drawPopups(ctx);

    ctx.restore();
  }

  drawSkyBackground(ctx) {
    const pal = SKY_PALETTES[this.level.skyTheme] || SKY_PALETTES.morning;
    const grad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    grad.addColorStop(0, pal.top);
    grad.addColorStop(0.58, pal.mid);
    grad.addColorStop(1, pal.bottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 极光波纹
    if (pal.aurora) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      const wave = this.reducedMotion ? 0 : Math.sin(this.visualTime * 0.9) * 18;
      const aGrad = ctx.createLinearGradient(0, 40, WORLD_W, 210);
      aGrad.addColorStop(0, '#34d399');
      aGrad.addColorStop(0.5, '#38bdf8');
      aGrad.addColorStop(1, '#c084fc');
      ctx.fillStyle = aGrad;
      ctx.beginPath();
      ctx.moveTo(0, 140 + wave);
      ctx.bezierCurveTo(160, 50 - wave, 420, 190 + wave, WORLD_W, 95 - wave);
      ctx.lineTo(WORLD_W, 185);
      ctx.bezierCurveTo(410, 240, 180, 120, 0, 200);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 柔和彩虹拱门
    if (pal.rainbow) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      const bands = ['#f43f5e', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a855f7'];
      bands.forEach((c, idx) => {
        ctx.strokeStyle = c;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(WORLD_W / 2, WORLD_H + 35, 290 - idx * 10, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      });
      ctx.restore();
    }

    // 闪烁夜空背景星
    if (pal.stars) {
      ctx.save();
      for (const st of this.bgStars) {
        const tw = this.reducedMotion ? 0.7 : 0.35 + 0.65 * Math.abs(Math.sin(this.visualTime * 2 + st.phase));
        ctx.globalAlpha = tw;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 漂浮视差云朵
    for (const c of this.clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = pal.stars ? `rgba(226, 232, 240, ${c.alpha * 0.45})` : `rgba(255, 255, 255, ${c.alpha})`;
      ctx.beginPath();
      ctx.arc(-22, 6, 16, 0, Math.PI * 2);
      ctx.arc(-4, -2, 21, 0, Math.PI * 2);
      ctx.arc(18, 4, 17, 0, Math.PI * 2);
      ctx.arc(32, 10, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 底部柔和草地/云海地平线
    const groundGrad = ctx.createLinearGradient(0, WORLD_H - 42, 0, WORLD_H);
    groundGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    groundGrad.addColorStop(1, 'rgba(255, 255, 255, 0.38)');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, WORLD_H - 42, WORLD_W, 42);
  }

  drawTelegraphs(ctx) {
    for (const item of this.state.items) {
      if (item.telegraph <= 0) continue;
      const total = Math.max(0.1, item.telegraphTotal || 0.7);
      const progress = Math.max(0, Math.min(1, 1 - item.telegraph / total));
      const isMeteor = item.type === 'meteor';
      const pulse = this.reducedMotion ? 1 : 0.85 + 0.2 * Math.sin(this.visualTime * 22);

      ctx.save();
      // 垂直预警虚线光束（帮助孩子预判落点）
      ctx.setLineDash([7, 7]);
      ctx.lineWidth = isMeteor ? 3 : 2.5;
      ctx.strokeStyle = isMeteor
        ? `rgba(250, 204, 21, ${0.35 + progress * 0.45})`
        : `rgba(239, 68, 68, ${0.3 + progress * 0.45})`;
      ctx.beginPath();
      ctx.moveTo(item.x, 36);
      ctx.lineTo(item.x, WORLD_H - 52);
      ctx.stroke();
      ctx.setLineDash([]);

      // 顶部预警徽章（🌠 或 ⚡）
      ctx.translate(item.x, 24);
      ctx.scale(pulse, pulse);

      ctx.fillStyle = isMeteor ? '#fef08a' : '#fee2e2';
      ctx.strokeStyle = isMeteor ? '#eab308' : '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 倒计时进度弧
      ctx.strokeStyle = isMeteor ? '#9333ea' : '#b91c1c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();

      // 向下指向小三角
      ctx.fillStyle = isMeteor ? '#eab308' : '#ef4444';
      ctx.beginPath();
      ctx.moveTo(-6, 17);
      ctx.lineTo(6, 17);
      ctx.lineTo(0, 25);
      ctx.closePath();
      ctx.fill();

      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(isMeteor ? '🌠' : '⚡', 0, 1);

      ctx.restore();
    }
  }

  drawItems(ctx) {
    for (const item of this.state.items) {
      if (item.telegraph > 0) continue;
      ctx.save();
      ctx.translate(item.x, item.y);

      if (item.type === 'star') {
        this.drawFiveStar(ctx, item.radius, '#fde047', '#f59e0b', item.rotation);
      } else if (item.type === 'goldStar') {
        this.drawFiveStar(ctx, item.radius + 1, '#fef08a', '#d97706', item.rotation, true);
      } else if (item.type === 'blueStar') {
        this.drawSixCrystalStar(ctx, item.radius + 1, '#a5f3fc', '#0284c7', item.rotation);
      } else if (item.type === 'meteor') {
        this.drawRainbowMeteor(ctx, item);
      } else if (item.type === 'hazard') {
        this.drawStormCloud(ctx, item.radius);
      } else if (item.type === 'heart') {
        this.drawHeartItem(ctx, item.radius);
      } else if (item.type === 'shield') {
        this.drawShieldItem(ctx, item.radius);
      } else if (item.type === 'magnet') {
        this.drawMagnetItem(ctx, item.radius);
      }

      ctx.restore();
    }
  }

  drawFiveStar(ctx, r, fill, stroke, rot, showRing = false) {
    if (showRing) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate(rot * 0.45);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.48;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    // 中心高光点
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(-r * 0.18, -r * 0.18, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  drawSixCrystalStar(ctx, r, fill, stroke, rot) {
    // 蓝色六角水晶星（颜色 + 形状双重区分，对色觉友好）
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(rot * 0.4);
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 6;
      const rad = i % 2 === 0 ? r + 1 : r * 0.5;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  drawRainbowMeteor(ctx, item) {
    const trailColors = ['#f43f5e', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a855f7'];
    const dx = -item.vx * 0.11;
    const dy = -Math.min(58, item.vy * 0.15);

    trailColors.forEach((col, i) => {
      const offset = (i - 2.5) * 3.8;
      ctx.strokeStyle = col;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.moveTo(offset * 0.4, 0);
      ctx.lineTo(dx + offset, dy);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // 发光核心
    ctx.fillStyle = 'rgba(254, 240, 138, 0.42)';
    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 6, 0, Math.PI * 2);
    ctx.fill();

    this.drawFiveStar(ctx, item.radius, '#ffffff', '#9333ea', item.rotation * 1.4, false);
  }

  drawStormCloud(ctx, r) {
    // 雷雨小乌云 + 小闪电
    ctx.fillStyle = 'rgba(139, 92, 246, 0.22)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-11, 2, 11, 0, Math.PI * 2);
    ctx.arc(0, -6, 13, 0, Math.PI * 2);
    ctx.arc(12, 2, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 生气小眉毛和眼睛
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, -5);
    ctx.lineTo(-3, -3);
    ctx.moveTo(8, -5);
    ctx.lineTo(3, -3);
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(-5, 0, 2, 0, Math.PI * 2);
    ctx.arc(5, 0, 2, 0, Math.PI * 2);
    ctx.fill();

    // 下方黄色闪电
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-2, 7);
    ctx.lineTo(4, 7);
    ctx.lineTo(0, 14);
    ctx.lineTo(5, 14);
    ctx.lineTo(-4, 24);
    ctx.lineTo(-1, 16);
    ctx.lineTo(-6, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  drawHeartItem(ctx, r) {
    ctx.fillStyle = 'rgba(251, 113, 133, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.bezierCurveTo(-15, 0, -14, -12, -5, -12);
    ctx.bezierCurveTo(-1, -12, 0, -8, 0, -6);
    ctx.bezierCurveTo(0, -8, 1, -12, 5, -12);
    ctx.bezierCurveTo(14, -12, 15, 0, 0, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  drawShieldItem(ctx, r) {
    ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#22d3ee';
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(13, -8);
    ctx.lineTo(11, 5);
    ctx.quadraticCurveTo(0, 16, 0, 16);
    ctx.quadraticCurveTo(0, 16, -11, 5);
    ctx.lineTo(-13, -8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -1, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  drawMagnetItem(ctx, r) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.fill();

    // U 型红银小磁铁
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 7;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(0, 1, 9, 0, Math.PI, false);
    ctx.moveTo(-9, 1);
    ctx.lineTo(-9, -9);
    ctx.moveTo(9, 1);
    ctx.lineTo(9, -9);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-12.5, -13, 7, 5);
    ctx.fillRect(5.5, -13, 7, 5);
  }

  drawPlayerBasket(ctx) {
    const { player } = this.state;
    const hw = player.width / 2;
    const tilt = this.reducedMotion ? 0 : Math.max(-0.14, Math.min(0.14, player.vx / 2600));
    const popScale = player.catchPopTimer > 0 && !this.reducedMotion
      ? 1 + Math.sin((player.catchPopTimer / 0.22) * Math.PI) * 0.08
      : 1;

    ctx.save();
    ctx.translate(player.x, player.y);

    // 磁铁向上吸引波纹
    if (player.magnetTimer > 0) {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const wave = this.reducedMotion ? 0.5 : ((this.visualTime * 1.8 + i * 0.33) % 1);
        ctx.strokeStyle = `rgba(239, 68, 68, ${(1 - wave) * 0.45})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, -8, 28 + wave * 64, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 底部轻投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, 24, hw * 0.82, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(tilt);
    ctx.scale(popScale, 2 - popScale);

    // 切色瞬间光环
    if (player.switchAnimTimer > 0 && !this.reducedMotion) {
      const a = player.switchAnimTimer / 0.28;
      ctx.strokeStyle = player.colorMode === 'gold'
        ? `rgba(245, 158, 11, ${a})`
        : `rgba(6, 182, 212, ${a})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 0, hw + (1 - a) * 20, 26 + (1 - a) * 14, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 云朵篮子配色（全能彩虹 / 金色 / 蓝色）
    let bodyFill = '#ffffff';
    let bodyStroke = '#38bdf8';
    let rimFill = '#f59e0b';
    let badgeText = '';
    if (player.colorMode === 'gold') {
      bodyFill = '#fef08a';
      bodyStroke = '#d97706';
      rimFill = '#f59e0b';
      badgeText = '金';
    } else if (player.colorMode === 'cyan') {
      bodyFill = '#cffafe';
      bodyStroke = '#0284c7';
      rimFill = '#0ea5e9';
      badgeText = '蓝';
    }

    if (player.hurtTimer > 0 && Math.floor(player.hurtTimer * 24) % 2 === 0) {
      bodyFill = '#fecaca';
      bodyStroke = '#ef4444';
    }

    // 篮口彩虹托盘
    ctx.fillStyle = rimFill;
    ctx.strokeStyle = bodyStroke;
    ctx.lineWidth = 2.5;
    this.traceRoundRect(ctx, -hw, -16, player.width, 13, 7);
    ctx.fill();
    ctx.stroke();

    // 蓬松云朵篮身
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = bodyStroke;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(-hw * 0.58, 2, 16, 0, Math.PI * 2);
    ctx.arc(-hw * 0.22, 6, 18, 0, Math.PI * 2);
    ctx.arc(hw * 0.22, 6, 18, 0, Math.PI * 2);
    ctx.arc(hw * 0.58, 2, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 内部柔化云底遮住内圆线
    ctx.fillStyle = bodyFill;
    ctx.beginPath();
    ctx.ellipse(0, 4, hw * 0.72, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // 可爱表情脸
    ctx.fillStyle = '#fb7185';
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(-18, 8, 5, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(18, 8, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = '#1e293b';
    ctx.fillStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    if (player.hurtTimer > 0) {
      // 惊讶 > < 眼
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(-8, 3);
      ctx.lineTo(-13, 6);
      ctx.moveTo(13, 0);
      ctx.lineTo(8, 3);
      ctx.lineTo(13, 6);
      ctx.stroke();
    } else if (player.catchPopTimer > 0) {
      // 开心 ^ ^ 眼
      ctx.beginPath();
      ctx.arc(-10, 4, 4, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, 4, 4, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-10, 3, 2.8, 0, Math.PI * 2);
      ctx.arc(10, 3, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 微笑嘴巴
    ctx.beginPath();
    if (player.hurtTimer > 0) {
      ctx.arc(0, 12, 4, Math.PI * 1.15, Math.PI * 1.85);
    } else {
      ctx.arc(0, 7, 5, Math.PI * 0.15, Math.PI * 0.85);
    }
    ctx.stroke();

    // 第 3 章清晰颜色徽标（“金”/“蓝”）
    if (badgeText) {
      ctx.fillStyle = player.colorMode === 'gold' ? '#b45309' : '#0369a1';
      this.traceRoundRect(ctx, -12, -23, 24, 15, 7);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, 0, -15);
    }

    // 彩虹护盾能量罩
    if (player.shieldTimer > 0) {
      const ratio = Math.min(1, player.shieldTimer / SHIELD_DURATION);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)';
      ctx.fillStyle = 'rgba(165, 243, 252, 0.24)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, hw + 12, 30, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 护盾剩余弧线
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, hw + 10, -Math.PI, -Math.PI + Math.PI * ratio);
      ctx.stroke();
    }

    ctx.restore();
  }

  traceRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  drawParticles(ctx) {
    for (const pt of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawPopups(ctx) {
    for (const p of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.font = '900 15px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }
}

new SkyCatcherGame();
