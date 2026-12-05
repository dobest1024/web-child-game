// 森林地鼠大作战 (mole-reflex) - 视图渲染、即时交互与实时反应主控
import {
  MOLE_TYPES,
  createSession,
  spawnMole,
  hitHole,
  tickSession,
  computeMetrics,
  calculateStars,
  getComboMultiplier,
  getReactionGrade,
  pickNextSpawnDelay,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, FREE_MODE } from './levels.js';
import { VOICE_SCRIPTS } from './voice-map.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:mole-reflex';
const MAX_TOTAL_STARS = LEVELS.length * 3;

const KEY_LABELS_3X3 = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const KEY_LABELS_4X3 = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];

const KEY_MAP_3X3 = {
  '1': 0, '2': 1, '3': 2,
  '4': 3, '5': 4, '6': 5,
  '7': 6, '8': 7, '9': 8,
  q: 0, w: 1, e: 2,
  a: 3, s: 4, d: 5,
  z: 6, x: 7, c: 8,
};

const KEY_MAP_4X3 = {
  '1': 0, '2': 1, '3': 2, '4': 3,
  '5': 4, '6': 5, '7': 6, '8': 7,
  '9': 8, '0': 9, '-': 10, '=': 11,
  q: 0, w: 1, e: 2, r: 3,
  a: 4, s: 5, d: 6, f: 7,
  z: 8, x: 9, c: 10, v: 11,
};

const VOICE_TEXT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((s) => [s.key, s.text]));
let svgGradSeq = 0;

function renderCritterSvg(type, variant = 'default', helmetBroken = false) {
  if (type === 'golden') {
    const gradId = `g-gold-${++svgGradSeq}`;
    return `
      <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
        <defs>
          <radialGradient id="${gradId}" cx="45%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#fef08a"/>
            <stop offset="55%" stop-color="#f59e0b"/>
            <stop offset="100%" stop-color="#b45309"/>
          </radialGradient>
        </defs>
        <!-- 闪光星芒 -->
        <path d="M18 32 L22 24 L26 32 L34 36 L26 40 L22 48 L18 40 L10 36 Z" fill="#fef08a" stroke="#d97706" stroke-width="1.6"/>
        <path d="M98 28 L101 22 L104 28 L110 31 L104 34 L101 40 L98 34 L92 31 Z" fill="#fef08a" stroke="#d97706" stroke-width="1.5"/>
        <!-- 耳朵 -->
        <circle cx="33" cy="40" r="11" fill="#f59e0b" stroke="#78350f" stroke-width="3"/>
        <circle cx="33" cy="40" r="5.5" fill="#fde68a"/>
        <circle cx="87" cy="40" r="11" fill="#f59e0b" stroke="#78350f" stroke-width="3"/>
        <circle cx="87" cy="40" r="5.5" fill="#fde68a"/>
        <!-- 身体 -->
        <path d="M24 108 L24 62 C24 36 40 26 60 26 C80 26 96 36 96 62 L96 108 Z" fill="url(#${gradId})" stroke="#78350f" stroke-width="3.5"/>
        <!-- 皇冠 -->
        <path d="M38 30 L42 10 L53 21 L60 7 L67 21 L78 10 L82 30 Z" fill="#fde047" stroke="#92400e" stroke-width="2.8" stroke-linejoin="round"/>
        <circle cx="60" cy="21" r="3.5" fill="#ef4444"/>
        <circle cx="46" cy="23" r="2.6" fill="#38bdf8"/>
        <circle cx="74" cy="23" r="2.6" fill="#38bdf8"/>
        <!-- 脸部与大眼睛 -->
        <ellipse cx="60" cy="72" rx="22" ry="16" fill="#fef3c7"/>
        <circle cx="46" cy="54" r="6.5" fill="#2c1810"/>
        <circle cx="48" cy="52" r="2.4" fill="#ffffff"/>
        <circle cx="74" cy="54" r="6.5" fill="#2c1810"/>
        <circle cx="76" cy="52" r="2.4" fill="#ffffff"/>
        <ellipse cx="36" cy="64" rx="6" ry="3.8" fill="#fb7185" opacity="0.65"/>
        <ellipse cx="84" cy="64" rx="6" ry="3.8" fill="#fb7185" opacity="0.65"/>
        <ellipse cx="60" cy="64" rx="7" ry="4.8" fill="#ef4444" stroke="#78350f" stroke-width="2"/>
        <path d="M51 74 Q60 82 69 74" fill="none" stroke="#78350f" stroke-width="3" stroke-linecap="round"/>
        <!-- 小爪子 -->
        <ellipse cx="31" cy="94" rx="10" ry="7" fill="#fbbf24" stroke="#78350f" stroke-width="2.5"/>
        <ellipse cx="89" cy="94" rx="10" ry="7" fill="#fbbf24" stroke="#78350f" stroke-width="2.5"/>
      </svg>
    `;
  }

  if (type === 'helmet') {
    return `
      <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
        <!-- 耳朵 -->
        <circle cx="31" cy="48" r="10" fill="#8b5a2b" stroke="#3f220e" stroke-width="3"/>
        <circle cx="89" cy="48" r="10" fill="#8b5a2b" stroke="#3f220e" stroke-width="3"/>
        <!-- 身体 -->
        <path d="M24 108 L24 64 C24 38 40 28 60 28 C80 28 96 38 96 64 L96 108 Z" fill="#9a6436" stroke="#3f220e" stroke-width="3.5"/>
        <ellipse cx="60" cy="76" rx="22" ry="15" fill="#f3d6b3"/>
        ${
          helmetBroken
            ? `
            <!-- 帽子已被敲飞：眩晕星星 + 创可贴 -->
            <text x="60" y="21" text-anchor="middle" font-size="16" font-weight="900" fill="#f59e0b">✦ 💫 ✦</text>
            <rect x="48" y="34" width="24" height="9" rx="4" fill="#fde68a" stroke="#b45309" stroke-width="2" transform="rotate(-10 60 38)"/>
            <path d="M40 53 L50 61 M50 53 L40 61" stroke="#2c1810" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M70 53 L80 61 M80 53 L70 61" stroke="#2c1810" stroke-width="3.2" stroke-linecap="round"/>
            `
            : `
            <!-- 坚固黄色安全帽 -->
            <path d="M24 44 C26 16 42 8 60 8 C78 8 94 16 96 44 Z" fill="#facc15" stroke="#854d0e" stroke-width="3.2"/>
            <path d="M52 10 L68 10 L66 42 L54 42 Z" fill="#f97316" opacity="0.88"/>
            <rect x="18" y="40" width="84" height="10" rx="5" fill="#eab308" stroke="#854d0e" stroke-width="2.8"/>
            <circle cx="46" cy="59" r="5.5" fill="#2c1810"/>
            <circle cx="48" cy="57" r="2" fill="#ffffff"/>
            <circle cx="74" cy="59" r="5.5" fill="#2c1810"/>
            <circle cx="76" cy="57" r="2" fill="#ffffff"/>
            `
        }
        <ellipse cx="60" cy="69" rx="7" ry="4.5" fill="#e11d48" stroke="#3f220e" stroke-width="2"/>
        <path d="M52 79 Q60 85 68 79" fill="none" stroke="#3f220e" stroke-width="2.8" stroke-linecap="round"/>
        <ellipse cx="32" cy="95" rx="9.5" ry="6.5" fill="#b77944" stroke="#3f220e" stroke-width="2.5"/>
        <ellipse cx="88" cy="95" rx="9.5" ry="6.5" fill="#b77944" stroke="#3f220e" stroke-width="2.5"/>
      </svg>
    `;
  }

  if (type === 'clock') {
    return `
      <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
        <!-- 双铃铛 -->
        <circle cx="32" cy="30" r="14" fill="#38bdf8" stroke="#0c4a6e" stroke-width="3"/>
        <circle cx="88" cy="30" r="14" fill="#38bdf8" stroke="#0c4a6e" stroke-width="3"/>
        <path d="M54 14 L66 14" stroke="#0c4a6e" stroke-width="4" stroke-linecap="round"/>
        <line x1="60" y1="14" x2="60" y2="26" stroke="#0c4a6e" stroke-width="4"/>
        <!-- 表身 -->
        <circle cx="60" cy="62" r="36" fill="#0ea5e9" stroke="#0c4a6e" stroke-width="3.5"/>
        <circle cx="60" cy="62" r="28" fill="#f0f9ff" stroke="#7dd3fc" stroke-width="2.5"/>
        <!-- 刻度与指针 -->
        <circle cx="60" cy="39" r="2.2" fill="#0369a1"/>
        <circle cx="83" cy="62" r="2.2" fill="#0369a1"/>
        <circle cx="60" cy="85" r="2.2" fill="#0369a1"/>
        <circle cx="37" cy="62" r="2.2" fill="#0369a1"/>
        <line x1="60" y1="62" x2="60" y2="44" stroke="#0c4a6e" stroke-width="4" stroke-linecap="round"/>
        <line x1="60" y1="62" x2="74" y2="55" stroke="#ef4444" stroke-width="3.5" stroke-linecap="round"/>
        <circle cx="60" cy="62" r="4.5" fill="#f59e0b" stroke="#0c4a6e" stroke-width="2"/>
        <!-- +5s 标签 -->
        <rect x="35" y="84" width="50" height="20" rx="10" fill="#fef08a" stroke="#0c4a6e" stroke-width="2.2"/>
        <text x="60" y="98.5" text-anchor="middle" font-size="13" font-weight="900" fill="#0369a1">+5秒</text>
      </svg>
    `;
  }

  if (type === 'decoy') {
    if (variant === 'bunny') {
      return `
        <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
          <!-- 害羞小兔：高耸白兔耳 + 粉红内耳 -->
          <ellipse cx="44" cy="26" rx="10" ry="22" transform="rotate(-10 44 26)" fill="#ffffff" stroke="#475569" stroke-width="3"/>
          <ellipse cx="44" cy="27" rx="5" ry="14" transform="rotate(-10 44 27)" fill="#fbcfe8"/>
          <ellipse cx="76" cy="26" rx="10" ry="22" transform="rotate(10 76 26)" fill="#ffffff" stroke="#475569" stroke-width="3"/>
          <ellipse cx="76" cy="27" rx="5" ry="14" transform="rotate(10 76 27)" fill="#fbcfe8"/>
          <!-- 身体 -->
          <path d="M26 108 L26 68 C26 44 41 36 60 36 C79 36 94 44 94 68 L94 108 Z" fill="#ffffff" stroke="#475569" stroke-width="3.5"/>
          <!-- 害羞闭眼 -->
          <path d="M40 62 Q46 57 52 62" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/>
          <path d="M68 62 Q74 57 80 62" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/>
          <ellipse cx="36" cy="70" rx="6.5" ry="4" fill="#fda4af" opacity="0.8"/>
          <ellipse cx="84" cy="70" rx="6.5" ry="4" fill="#fda4af" opacity="0.8"/>
          <path d="M56 68 L64 68 L60 73 Z" fill="#f472b6"/>
          <path d="M54 77 Q60 81 66 77" fill="none" stroke="#475569" stroke-width="2.4" stroke-linecap="round"/>
          <!-- 禁止轻碰小牌 -->
          <rect x="34" y="85" width="52" height="19" rx="9.5" fill="#fee2e2" stroke="#ef4444" stroke-width="2"/>
          <text x="60" y="98.5" text-anchor="middle" font-size="11.5" font-weight="900" fill="#b91c1c">🚫 别碰</text>
        </svg>
      `;
    }

    // 默认：睡觉小刺猬
    return `
      <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
        <!-- 漂浮 Zzz -->
        <text x="86" y="23" font-size="15" font-weight="900" fill="#4f46e5">Z</text>
        <text x="97" y="15" font-size="11" font-weight="900" fill="#6366f1">z</text>
        <!-- 小刺猬蓝紫色刺冠 -->
        <path d="M18 74 L12 56 L26 52 L22 34 L38 36 L44 19 L58 28 L72 18 L78 35 L95 32 L92 50 L107 55 L100 74 Z" fill="#6366f1" stroke="#312e81" stroke-width="3" stroke-linejoin="round"/>
        <!-- 圆脸 -->
        <path d="M27 108 L27 70 C27 48 42 40 60 40 C78 40 93 48 93 70 L93 108 Z" fill="#e0e7ff" stroke="#312e81" stroke-width="3.2"/>
        <!-- 闭眼呼呼大睡 -->
        <path d="M40 62 Q46 68 52 62" fill="none" stroke="#312e81" stroke-width="3" stroke-linecap="round"/>
        <path d="M68 62 Q74 68 80 62" fill="none" stroke="#312e81" stroke-width="3" stroke-linecap="round"/>
        <ellipse cx="37" cy="70" rx="6" ry="3.6" fill="#fda4af" opacity="0.8"/>
        <ellipse cx="83" cy="70" rx="6" ry="3.6" fill="#fda4af" opacity="0.8"/>
        <circle cx="60" cy="70" r="4.5" fill="#312e81"/>
        <!-- 别点提示牌 -->
        <rect x="34" y="85" width="52" height="19" rx="9.5" fill="#fee2e2" stroke="#ef4444" stroke-width="2"/>
        <text x="60" y="98.5" text-anchor="middle" font-size="11.5" font-weight="900" fill="#b91c1c">🚫 别点</text>
      </svg>
    `;
  }

  // 默认：normal 调皮地鼠
  return `
    <svg class="mole-svg" viewBox="0 0 120 110" aria-hidden="true">
      <circle cx="32" cy="40" r="11" fill="#8b5a2b" stroke="#3f220e" stroke-width="3"/>
      <circle cx="32" cy="40" r="5.5" fill="#f3c69f"/>
      <circle cx="88" cy="40" r="11" fill="#8b5a2b" stroke="#3f220e" stroke-width="3"/>
      <circle cx="88" cy="40" r="5.5" fill="#f3c69f"/>
      <path d="M24 108 L24 62 C24 34 40 24 60 24 C80 24 96 34 96 62 L96 108 Z" fill="#a4693a" stroke="#3f220e" stroke-width="3.5"/>
      <ellipse cx="60" cy="73" rx="23" ry="16" fill="#f5d9b8"/>
      <!-- 亮晶晶大眼 -->
      <circle cx="45" cy="52" r="6.5" fill="#2c1810"/>
      <circle cx="47.2" cy="49.8" r="2.4" fill="#ffffff"/>
      <circle cx="75" cy="52" r="6.5" fill="#2c1810"/>
      <circle cx="77.2" cy="49.8" r="2.4" fill="#ffffff"/>
      <!-- 红脸颊与粉鼻 -->
      <ellipse cx="35" cy="63" rx="6.2" ry="3.8" fill="#fb7185" opacity="0.65"/>
      <ellipse cx="85" cy="63" rx="6.2" ry="3.8" fill="#fb7185" opacity="0.65"/>
      <ellipse cx="60" cy="63" rx="7.5" ry="5" fill="#f43f5e" stroke="#3f220e" stroke-width="2"/>
      <!-- 俏皮微笑与小门牙 -->
      <path d="M50 73 Q60 82 70 73" fill="none" stroke="#3f220e" stroke-width="3" stroke-linecap="round"/>
      <rect x="56.5" y="75" width="7" height="6" rx="1.8" fill="#ffffff" stroke="#3f220e" stroke-width="1.6"/>
      <!-- 小爪子 -->
      <ellipse cx="31" cy="94" rx="10" ry="7" fill="#bc7d4a" stroke="#3f220e" stroke-width="2.5"/>
      <ellipse cx="89" cy="94" rx="10" ry="7" fill="#bc7d4a" stroke="#3f220e" stroke-width="2.5"/>
    </svg>
  `;
}

class MoleReflexGame {
  constructor() {
    this.saveData = this.loadSaveData();
    this.progress = this.saveData.stars;
    this.currentLevel = LEVELS[0];
    this.phase = 'ready'; // 'ready' | 'countdown' | 'playing' | 'summary'
    this.session = null;
    this.rafId = null;
    this.countdownTimer = null;
    this.nextSpawnAt = 0;
    this.holeNodes = [];
    this.renderedMoleIds = [];
    this.announcedSpecial = new Set();
    this.summaryOpenedAt = 0;

    this.bindDOM();
    this.bindEvents();
    this.selectLevel(LEVELS[0], false);
  }

  loadSaveData() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { stars: {}, bestMs: null, freeBestScore: 0 };
      }
      const starsSource = raw.stars && typeof raw.stars === 'object' ? raw.stars : raw;
      const stars = sanitizeProgress(starsSource, LEVELS.length);
      const bestMs =
        Number.isFinite(Number(raw.bestMs)) && Number(raw.bestMs) >= 50
          ? Math.round(Number(raw.bestMs))
          : null;
      const freeBestScore =
        Number.isFinite(Number(raw.freeBestScore)) && Number(raw.freeBestScore) > 0
          ? Math.floor(Number(raw.freeBestScore))
          : 0;
      return { stars, bestMs, freeBestScore };
    } catch {
      return { stars: {}, bestMs: null, freeBestScore: 0 };
    }
  }

  persistSaveData() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          stars: this.progress,
          bestMs: this.saveData.bestMs,
          freeBestScore: this.saveData.freeBestScore,
        }),
      );
    } catch {
      // 隐私模式下忽略写入失败
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');
    this.elLevelTag = document.getElementById('level-tag');
    this.elMissionText = document.getElementById('mission-text');
    this.elRestartBtn = document.getElementById('restart-btn');

    this.elHudScore = document.getElementById('hud-score');
    this.elHudTarget = document.getElementById('hud-target');
    this.elScoreFill = document.getElementById('score-bar-fill');
    this.elHudTime = document.getElementById('hud-time');
    this.elTimeFill = document.getElementById('time-bar-fill');
    this.elHudTimeCard = document.querySelector('.hud-time');
    this.elHudCombo = document.getElementById('hud-combo');
    this.elHudMult = document.getElementById('hud-mult');
    this.elHudRt = document.getElementById('hud-rt');
    this.elHudShields = document.getElementById('hud-shields');

    this.elMeadowStage = document.getElementById('meadow-stage');
    this.elBoard = document.getElementById('meadow-board');

    this.elReadyOverlay = document.getElementById('ready-overlay');
    this.elReadyBadge = document.getElementById('ready-badge');
    this.elReadyTitle = document.getElementById('ready-title');
    this.elReadyDesc = document.getElementById('ready-desc');
    this.elReadyCritters = document.getElementById('ready-critters');
    this.elReadyRecord = document.getElementById('ready-record');
    this.elReadyTip = document.getElementById('ready-tip');
    this.elStartBtn = document.getElementById('start-btn');

    this.elCountdownOverlay = document.getElementById('countdown-overlay');
    this.elCountdownText = document.getElementById('countdown-text');

    this.elSummaryOverlay = document.getElementById('summary-overlay');
    this.elSummaryStars = document.getElementById('summary-stars');
    this.elSummaryTitle = document.getElementById('summary-title');
    this.elSummaryRank = document.getElementById('summary-rank');
    this.elSummaryHeadline = document.getElementById('summary-headline');
    this.elRepScore = document.getElementById('rep-score');
    this.elRepAvg = document.getElementById('rep-avg');
    this.elRepBest = document.getElementById('rep-best');
    this.elRepAcc = document.getElementById('rep-acc');
    this.elRepCombo = document.getElementById('rep-combo');
    this.elRepFalse = document.getElementById('rep-false');
    this.elSummaryAdvice = document.getElementById('summary-advice');
    this.elRetryBtn = document.getElementById('retry-btn');
    this.elNextBtn = document.getElementById('next-btn');

    this.elLegendList = document.getElementById('legend-list');
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      this.speakCurrentRule();
    });

    this.elStartBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.startCountdownAndPlay();
    });

    this.elRestartBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.startCountdownAndPlay();
    });

    this.elRetryBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.startCountdownAndPlay();
    });

    this.elNextBtn.addEventListener('click', () => {
      sound.init();
      sound.playClick();
      this.goNextLevel();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();

      if (e.key === ' ' || e.key === 'Enter') {
        const focusedInteractive = e.target && e.target.closest && e.target.closest('a, button');
        const isOverlayBtn =
          focusedInteractive === this.elStartBtn ||
          focusedInteractive === this.elNextBtn ||
          focusedInteractive === this.elRetryBtn;
        if (focusedInteractive && !isOverlayBtn) return;

        if (this.phase === 'ready') {
          e.preventDefault();
          sound.init();
          sound.playClick();
          this.startCountdownAndPlay();
          return;
        }
        if (this.phase === 'summary') {
          if (performance.now() - this.summaryOpenedAt < 450) return;
          e.preventDefault();
          sound.init();
          sound.playClick();
          const metrics = computeMetrics(this.session);
          if (metrics.passed && !this.currentLevel.isFreeMode && this.currentLevel.id < LEVELS.length) {
            this.goNextLevel();
          } else {
            this.startCountdownAndPlay();
          }
          return;
        }
      }

      if (this.phase !== 'playing' || !this.session) return;

      const map = this.currentLevel.cols === 4 ? KEY_MAP_4X3 : KEY_MAP_3X3;
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        e.preventDefault();
        this.handleHoleInput(map[key]);
      }
    });
  }

  speakCurrentRule() {
    if (this.currentLevel.isFreeMode) {
      sound.speak('free_mode', this.currentLevel.brief);
      return;
    }
    const ch = CHAPTERS.find((c) => c.id === this.currentLevel.chapter);
    const voiceKey = ch ? ch.voiceKey : 'welcome';
    sound.speak(voiceKey, `${this.currentLevel.title}。${this.currentLevel.brief}`);
  }

  stopActiveLoops() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.elCountdownOverlay.hidden = true;
  }

  selectLevel(level, announce = false) {
    this.stopActiveLoops();
    sound.stopVoice();
    this.currentLevel = level;
    this.phase = 'ready';
    this.session = null;
    this.announcedSpecial.clear();

    const ch = CHAPTERS.find((c) => c.id === level.chapter);
    const theme = level.isFreeMode ? level.theme : ch?.theme || 'meadow';
    document.body.dataset.theme = theme;

    this.elLevelTag.textContent = level.isFreeMode
      ? `🔥 自由模式 · ${level.title}`
      : `第 ${level.id} / ${LEVELS.length} 关 · ${level.title}`;
    this.elMissionText.textContent = level.brief;
    this.elRestartBtn.style.display = 'none';

    this.buildBoard(level);
    this.renderNavigation();
    this.renderLegend();
    this.updateStarBadge();
    this.resetHudPreview(level);
    this.showReadyOverlay(level);

    if (announce) {
      this.speakCurrentRule();
    }
  }

  buildBoard(level) {
    const holeCount = level.rows * level.cols;
    const labels = level.cols === 4 ? KEY_LABELS_4X3 : KEY_LABELS_3X3;
    this.elBoard.className = `meadow-board cols-${level.cols}`;
    this.elBoard.innerHTML = '';
    this.holeNodes = [];
    this.renderedMoleIds = Array(holeCount).fill(null);

    for (let i = 0; i < holeCount; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hole-cell';
      btn.dataset.index = String(i);
      btn.setAttribute('aria-label', `洞穴 ${i + 1}`);
      btn.innerHTML = `
        <span class="key-cap" aria-hidden="true">${labels[i] || ''}</span>
        <div class="hole-back" aria-hidden="true"></div>
        <div class="mole-mask" aria-hidden="true"><div class="mole-actor"></div></div>
        <div class="hole-mound" aria-hidden="true"></div>
        <div class="hit-fx" aria-hidden="true"></div>
      `;

      btn.addEventListener('pointerdown', (e) => {
        if (this.phase !== 'playing') return;
        e.preventDefault();
        sound.init();
        this.handleHoleInput(i);
      });

      // 支持无障碍焦点键盘点击（detail === 0）
      btn.addEventListener('click', (e) => {
        if (e.detail !== 0) return;
        if (this.phase !== 'playing') return;
        sound.init();
        this.handleHoleInput(i);
      });

      this.elBoard.appendChild(btn);
      this.holeNodes.push({
        cell: btn,
        actor: btn.querySelector('.mole-actor'),
        fx: btn.querySelector('.hit-fx'),
        bonkTimer: null,
      });
    }
  }

  renderNavigation() {
    const activeChapter = this.currentLevel.chapter;
    this.elChapterStrip.innerHTML = '';

    for (const ch of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${!this.currentLevel.isFreeMode && ch.id === activeChapter ? ' active' : ''}`;
      btn.style.setProperty('--cc', ch.color);
      btn.textContent = `${ch.icon} ${ch.name} (${ch.range[0]}–${ch.range[1]})`;
      btn.addEventListener('click', (e) => {
        if (e.detail > 0) btn.blur();
        sound.init();
        sound.playClick();
        const firstInChapter = LEVELS.find((l) => l.chapter === ch.id);
        if (firstInChapter) this.selectLevel(firstInChapter, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const freeBtn = document.createElement('button');
    freeBtn.type = 'button';
    freeBtn.className = `chap-btn free-btn${this.currentLevel.isFreeMode ? ' active' : ''}`;
    freeBtn.textContent = '🔥 极速挑战赛';
    freeBtn.addEventListener('click', (e) => {
      if (e.detail > 0) freeBtn.blur();
      sound.init();
      sound.playClick();
      this.selectLevel(FREE_MODE, true);
    });
    this.elChapterStrip.appendChild(freeBtn);

    // 关卡直选条（自由模式下展示极速挑战说明卡）
    this.elLevelStrip.innerHTML = '';
    if (this.currentLevel.isFreeMode) {
      const pill = document.createElement('div');
      pill.className = 'lv-pill active';
      pill.innerHTML = `
        <span class="lv-num">🔥 45 秒全元素动态加速</span>
        <span class="lv-stars">${this.saveData.freeBestScore > 0 ? `最高分 ${this.saveData.freeBestScore}` : '快来创造首个纪录！'}</span>
      `;
      this.elLevelStrip.appendChild(pill);
      return;
    }

    const chapterLevels = LEVELS.filter((l) => l.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const stars = this.progress[lv.id] || 0;
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `lv-pill${lv.id === this.currentLevel.id ? ' active' : ''}`;
      pill.innerHTML = `
        <span class="lv-num">${lv.id}. ${lv.title}</span>
        <span class="lv-stars" aria-label="${stars} 颗星">${starStr}</span>
      `;
      pill.addEventListener('click', (e) => {
        if (e.detail > 0) pill.blur();
        sound.init();
        sound.playClick();
        this.selectLevel(lv, false);
      });
      this.elLevelStrip.appendChild(pill);
    }
  }

  renderLegend() {
    const weights = this.currentLevel.weights || {};
    const order = ['normal', 'golden', 'helmet', 'clock', 'decoy'];
    this.elLegendList.innerHTML = '';
    for (const type of order) {
      const spec = MOLE_TYPES[type];
      const active = (weights[type] || 0) > 0;
      const item = document.createElement('div');
      item.className = `legend-item${active ? '' : ' inactive'}${spec.isDecoy ? ' decoy-item' : ''}`;
      item.title = spec.desc;
      item.innerHTML = `
        <div class="legend-icon">${renderCritterSvg(type, 'hedgehog', false)}</div>
        <div class="legend-text">
          <span class="legend-name">${spec.name}</span>
          <span class="legend-badge">${spec.badge}</span>
        </div>
      `;
      this.elLegendList.appendChild(item);
    }
  }

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${MAX_TOTAL_STARS}`;
  }

  resetHudPreview(level) {
    this.elHudScore.textContent = '0';
    this.elHudTarget.textContent = String(level.targetScore);
    this.elScoreFill.style.width = '0%';
    this.elHudTime.textContent = level.durationSec.toFixed(1);
    this.elTimeFill.style.width = '100%';
    this.elTimeFill.className = 'mini-bar-fill time-fill';
    this.elHudCombo.textContent = '0';
    this.elHudMult.textContent = '1×';
    this.elHudMult.className = 'mult-badge';
    this.elHudRt.textContent = '--';
    this.renderShields(level.shields, level.shields);
  }

  renderShields(current, max) {
    let html = '';
    for (let i = 0; i < max; i++) {
      html += `<span class="shield-icon${i >= current ? ' lost' : ''}" aria-hidden="true">🛡️</span>`;
    }
    this.elHudShields.innerHTML = html;
    this.elHudShields.setAttribute('aria-label', `剩余 ${current} / ${max} 面护盾`);
  }

  showReadyOverlay(level) {
    this.elSummaryOverlay.hidden = true;
    this.elReadyOverlay.hidden = false;

    const ch = CHAPTERS.find((c) => c.id === level.chapter);
    this.elReadyBadge.textContent = level.isFreeMode
      ? '🔥 自由冲刺 · 4×3 草地'
      : `${ch.icon} ${ch.name} · 第 ${level.id} 关 (${level.cols}×${level.rows})`;
    this.elReadyTitle.textContent = level.title;
    this.elReadyDesc.textContent = `目标 ${level.targetScore} 分 · 限时 ${level.durationSec} 秒 · ${level.brief}`;

    // 展示本关登场的角色小标签
    const chips = [];
    const w = level.weights || {};
    if (w.normal > 0) {
      chips.push({ type: 'normal', label: '地鼠 +10', cls: '' });
    }
    if (w.golden > 0) {
      chips.push({ type: 'golden', label: '金地鼠 +30', cls: 'is-golden' });
    }
    if (w.helmet > 0) {
      chips.push({ type: 'helmet', label: '安全帽 敲2下 +20', cls: '' });
    }
    if (w.clock > 0) {
      chips.push({ type: 'clock', label: '魔法闹钟 +5秒', cls: 'is-clock' });
    }
    if (w.decoy > 0) {
      chips.push({ type: 'decoy', variant: 'hedgehog', label: '睡觉小刺猬 🚫 别点', cls: 'is-decoy' });
      if (level.decoyVariants && level.decoyVariants.includes('bunny')) {
        chips.push({ type: 'decoy', variant: 'bunny', label: '害羞小兔 🚫 别碰', cls: 'is-decoy' });
      }
    }

    this.elReadyCritters.innerHTML = chips
      .map(
        (c) =>
          `<span class="preview-chip ${c.cls}">${renderCritterSvg(c.type, c.variant || 'default', false)}<span>${c.label}</span></span>`,
      )
      .join('');

    const parts = [];
    if (level.isFreeMode && this.saveData.freeBestScore > 0) {
      parts.push(`🏆 极速最高分：${this.saveData.freeBestScore} 分`);
    } else if (!level.isFreeMode && this.progress[level.id]) {
      parts.push(`已获 ${'★'.repeat(this.progress[level.id])}`);
    }
    if (this.saveData.bestMs) {
      parts.push(`⚡ 最快反应纪录：${this.saveData.bestMs} ms`);
    }
    this.elReadyRecord.textContent = parts.join('  ·  ');
    this.elReadyTip.textContent = `💡 小技巧：${level.tip}`;
  }

  startCountdownAndPlay() {
    this.stopActiveLoops();
    sound.stopVoice();
    this.elReadyOverlay.hidden = true;
    this.elSummaryOverlay.hidden = true;
    this.elRestartBtn.style.display = 'inline-block';
    this.clearAllHolesVisual();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      this.beginRound();
      return;
    }

    this.phase = 'countdown';
    this.elCountdownOverlay.hidden = false;
    const steps = [
      { text: '准备!', go: false, ms: 340 },
      { text: '出发! ⚡', go: true, ms: 300 },
    ];
    let idx = 0;

    const runStep = () => {
      if (this.phase !== 'countdown') return;
      const cur = steps[idx];
      this.elCountdownText.textContent = cur.text;
      // 触发重新弹跳
      this.elCountdownText.style.animation = 'none';
      void this.elCountdownText.offsetWidth;
      this.elCountdownText.style.animation = '';
      sound.playCountdown(cur.go);

      idx += 1;
      if (idx < steps.length) {
        this.countdownTimer = setTimeout(runStep, cur.ms);
      } else {
        this.countdownTimer = setTimeout(() => {
          this.elCountdownOverlay.hidden = true;
          this.beginRound();
        }, cur.ms);
      }
    };

    runStep();
  }

  beginRound() {
    const now = performance.now();
    this.session = createSession(this.currentLevel, now);
    this.phase = 'playing';
    this.announcedSpecial.clear();
    this.clearAllHolesVisual();

    // 开局立刻钻出第一只地鼠（非干扰项），手感干脆利落！
    const firstMole = spawnMole(this.session, Math.random, now, 'normal');
    if (firstMole) sound.playPop();
    this.nextSpawnAt = now + pickNextSpawnDelay(this.currentLevel, Math.random, 0);

    this.syncBoardVisuals();
    this.updateHud();

    const loop = (ts) => {
      if (this.phase !== 'playing' || !this.session) return;

      const tickRes = tickSession(this.session, ts);

      if (!tickRes.ended && ts >= this.nextSpawnAt) {
        const spawned = spawnMole(this.session, Math.random, ts);
        if (spawned) {
          sound.playPop();
          this.maybeVoiceOnSpawn(spawned);
        }
        this.nextSpawnAt =
          ts + pickNextSpawnDelay(this.currentLevel, Math.random, this.session.elapsedMs);
      }

      this.syncBoardVisuals();
      this.updateHud();

      if (tickRes.ended) {
        this.finishRound();
        return;
      }

      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  maybeVoiceOnSpawn(mole) {
    if (mole.type === 'golden' && !this.announcedSpecial.has('golden')) {
      this.announcedSpecial.add('golden');
      sound.speak('golden_mole', VOICE_TEXT_BY_KEY.golden_mole, { cooldownMs: 4200 });
    } else if (mole.type === 'helmet' && !this.announcedSpecial.has('helmet')) {
      this.announcedSpecial.add('helmet');
      sound.speak('helmet_mole', VOICE_TEXT_BY_KEY.helmet_mole, { cooldownMs: 4200 });
    }
  }

  clearAllHolesVisual() {
    for (let i = 0; i < this.holeNodes.length; i++) {
      const node = this.holeNodes[i];
      if (node.bonkTimer) {
        clearTimeout(node.bonkTimer);
        node.bonkTimer = null;
      }
      node.cell.classList.remove('is-up', 'is-bonked', 'is-cracked', 'is-miss');
      node.actor.innerHTML = '';
      node.fx.innerHTML = '';
      this.renderedMoleIds[i] = null;
    }
  }

  syncBoardVisuals() {
    if (!this.session) return;
    for (let i = 0; i < this.session.holeCount; i++) {
      const mole = this.session.holes[i];
      const node = this.holeNodes[i];
      const renderKey = mole ? `${mole.id}:${mole.helmetBroken ? 1 : 0}` : null;

      if (this.renderedMoleIds[i] === renderKey) continue;
      this.renderedMoleIds[i] = renderKey;

      if (mole) {
        if (node.bonkTimer) {
          clearTimeout(node.bonkTimer);
          node.bonkTimer = null;
        }
        node.actor.innerHTML = renderCritterSvg(mole.type, mole.variant, mole.helmetBroken);
        node.cell.classList.remove('is-bonked');
        node.cell.classList.add('is-up');
        node.cell.setAttribute('aria-label', `洞穴 ${i + 1}：${MOLE_TYPES[mole.type].name}`);
      } else {
        node.cell.classList.remove('is-up', 'is-cracked');
        node.cell.setAttribute('aria-label', `洞穴 ${i + 1}`);
      }
    }
  }

  handleHoleInput(holeIndex) {
    if (this.phase !== 'playing' || !this.session) return;
    const now = performance.now();
    const res = hitHole(this.session, holeIndex, now);
    const node = this.holeNodes[holeIndex];
    if (!node) return;

    if (res.outcome === 'miss') {
      sound.playMiss();
      node.cell.classList.remove('is-miss');
      void node.cell.offsetWidth;
      node.cell.classList.add('is-miss');
      this.spawnPopup(node.fx, '扑空啦', 'miss');
    } else if (res.outcome === 'decoy') {
      sound.playDecoyOops();
      const label = res.variant === 'bunny' ? '别碰小兔! -10' : '别碰刺猬! -10';
      this.spawnPopup(node.fx, label, 'decoy');
      this.spawnBurst(node.fx, 'decoy');
      this.triggerBoardShake();
      sound.speak('decoy_warn', VOICE_TEXT_BY_KEY.decoy_warn, { cooldownMs: 2800 });
    } else if (res.outcome === 'helmet_crack') {
      sound.playHelmetClink();
      node.cell.classList.remove('is-cracked');
      void node.cell.offsetWidth;
      node.cell.classList.add('is-cracked');
      this.spawnFlyingHelmet(node.fx);
      this.spawnPopup(node.fx, '帽子飞啦! 再敲!', 'helmet', res.reactionMs);
    } else if (res.outcome === 'hit') {
      if (node.bonkTimer) clearTimeout(node.bonkTimer);
      node.cell.classList.add('is-bonked');
      node.bonkTimer = setTimeout(() => {
        node.cell.classList.remove('is-bonked');
        node.bonkTimer = null;
      }, 115);
      if (res.moleType === 'golden') {
        sound.playGolden();
        this.spawnPopup(node.fx, `+${res.pointsDelta} 👑`, 'golden', res.reactionMs);
        this.spawnBurst(node.fx, 'hit');
      } else if (res.moleType === 'clock') {
        sound.playClockDing();
        this.spawnPopup(node.fx, `+${res.timeBonusSec}秒 ⏰`, 'clock', res.reactionMs);
        this.spawnBurst(node.fx, 'clock');
        this.flashTimeBonus();
        sound.speak('clock_bonus', VOICE_TEXT_BY_KEY.clock_bonus, { cooldownMs: 3600 });
      } else {
        sound.playBonk(res.combo);
        const cls = res.moleType === 'helmet' ? 'helmet' : 'hit';
        this.spawnPopup(node.fx, `+${res.pointsDelta}`, cls, res.reactionMs);
        this.spawnBurst(node.fx, 'hit');
      }

      if (res.combo === 6 || res.combo === 12) {
        sound.speak('combo_hot', VOICE_TEXT_BY_KEY.combo_hot, { cooldownMs: 4200 });
      }
    }

    this.syncBoardVisuals();
    this.updateHud();

    if (res.ended || this.session.status === 'ended') {
      this.finishRound();
    }
  }

  spawnPopup(container, text, kind, reactionMs = null) {
    const el = document.createElement('div');
    el.className = `float-pop ${kind}`;
    el.textContent = text;
    if (Number.isFinite(reactionMs) && reactionMs >= 0) {
      const rtSpan = document.createElement('span');
      rtSpan.className = 'pop-rt';
      rtSpan.textContent = `${reactionMs}ms!`;
      el.appendChild(rtSpan);
    }
    container.appendChild(el);
    setTimeout(() => el.remove(), 750);
  }

  spawnBurst(container, kind) {
    const ring = document.createElement('div');
    ring.className = `burst-ring ${kind}`;
    container.appendChild(ring);
    setTimeout(() => ring.remove(), 380);
  }

  spawnFlyingHelmet(container) {
    const el = document.createElement('div');
    el.className = 'flying-helmet';
    el.textContent = '⛑️';
    container.appendChild(el);
    setTimeout(() => el.remove(), 480);
  }

  triggerBoardShake() {
    this.elMeadowStage.classList.remove('shake');
    void this.elMeadowStage.offsetWidth;
    this.elMeadowStage.classList.add('shake');
  }

  flashTimeBonus() {
    this.elHudTimeCard.classList.add('bonus-flash');
    setTimeout(() => this.elHudTimeCard.classList.remove('bonus-flash'), 420);
  }

  updateHud() {
    if (!this.session) return;
    const s = this.session;
    this.elHudScore.textContent = String(s.score);
    this.elHudTarget.textContent = String(s.targetScore);

    const scorePct = s.targetScore > 0 ? Math.min(100, (s.score / s.targetScore) * 100) : 100;
    this.elScoreFill.style.width = `${scorePct.toFixed(1)}%`;

    const secLeft = s.remainingMs / 1000;
    this.elHudTime.textContent = secLeft.toFixed(1);
    const timePct = Math.min(100, (s.remainingMs / s.durationMs) * 100);
    this.elTimeFill.style.width = `${timePct.toFixed(1)}%`;
    this.elTimeFill.className =
      'mini-bar-fill time-fill' + (secLeft <= 5 ? ' urgent' : secLeft <= 10 ? ' warn' : '');

    this.elHudCombo.textContent = String(s.combo);
    const mult = getComboMultiplier(s.combo);
    this.elHudMult.textContent = `${mult}×`;
    this.elHudMult.className =
      'mult-badge' + (mult >= 1.5 ? ' fire' : mult > 1 ? ' hot' : '');

    const metrics = computeMetrics(s);
    this.elHudRt.textContent = metrics.avgReactionMs !== null ? String(metrics.avgReactionMs) : '--';
    this.renderShields(s.shields, s.maxShields);
  }

  finishRound() {
    this.stopActiveLoops();
    this.phase = 'summary';
    this.summaryOpenedAt = performance.now();
    this.syncBoardVisuals();
    this.updateHud();

    const metrics = computeMetrics(this.session);
    const stars = this.currentLevel.isFreeMode ? (metrics.passed ? 3 : 0) : calculateStars(metrics);
    const grade = getReactionGrade(metrics.avgReactionMs);

    // 持久化进度与个人反应纪录
    let dirty = false;
    if (!this.currentLevel.isFreeMode && stars > (this.progress[this.currentLevel.id] || 0)) {
      this.progress[this.currentLevel.id] = stars;
      dirty = true;
    }
    if (this.currentLevel.isFreeMode && metrics.score > this.saveData.freeBestScore) {
      this.saveData.freeBestScore = metrics.score;
      dirty = true;
    }
    if (
      metrics.bestReactionMs !== null &&
      metrics.bestReactionMs >= 50 &&
      (this.saveData.bestMs === null || metrics.bestReactionMs < this.saveData.bestMs)
    ) {
      this.saveData.bestMs = metrics.bestReactionMs;
      dirty = true;
    }
    if (dirty) {
      this.persistSaveData();
      this.updateStarBadge();
      this.renderNavigation();
    }

    // 渲染结算反应报告卡
    if (this.currentLevel.isFreeMode) {
      this.elSummaryStars.textContent = metrics.passed ? '🏆 ⚡ 🏆' : '🛡️ 💔 🛡️';
      this.elSummaryTitle.textContent =
        metrics.endReason === 'shieldsDepleted' ? '护盾用完啦！' : '极速挑战完成！';
    } else {
      this.elSummaryStars.textContent =
        stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      if (metrics.passed) {
        this.elSummaryTitle.textContent = stars === 3 ? '完美三星通关！🎉' : '闯关成功！🎉';
      } else if (metrics.endReason === 'shieldsDepleted') {
        this.elSummaryTitle.textContent = '专注护盾碎啦，再稳一稳！🛡️';
      } else {
        this.elSummaryTitle.textContent = '时间到，差一点点就过关啦！';
      }
    }

    this.elSummaryRank.textContent = grade.label;
    this.elSummaryRank.style.background = grade.color;

    const avgStr = metrics.avgReactionMs !== null ? `${metrics.avgReactionMs} ms` : '-- ms';
    const bestStr = metrics.bestReactionMs !== null ? `${metrics.bestReactionMs} ms` : '-- ms';
    this.elSummaryHeadline.textContent = `平均反应 ${avgStr} · 最快 ${bestStr} · 准确率 ${metrics.accuracy}%`;

    this.elRepScore.textContent = `${metrics.score} / ${metrics.targetScore}`;
    this.elRepAvg.textContent = avgStr;
    this.elRepBest.textContent = bestStr;
    this.elRepAcc.textContent = `${metrics.accuracy}%`;
    this.elRepCombo.textContent = `${metrics.maxCombo} 连击`;
    this.elRepFalse.textContent = `${metrics.falseAlarms} 次`;

    // 针对性成长建议
    if (metrics.falseAlarms >= 2) {
      this.elSummaryAdvice.textContent =
        '小建议：手速很快，但小刺猬/小兔冒头时先停 0.1 秒看清颜色和耳朵，就能守住护盾拿高星！';
    } else if (metrics.passed && metrics.falseAlarms === 0 && metrics.decoysAvoided > 0) {
      this.elSummaryAdvice.textContent = `太酷了！你成功放过了 ${metrics.decoysAvoided} 只休息中的小动物，零误触冲动抑制满分！`;
    } else if (metrics.passed && metrics.avgReactionMs !== null && metrics.avgReactionMs <= 380) {
      this.elSummaryAdvice.textContent = '闪电般的瞬时手眼反应！继续挑战更高关卡，解锁 4×3 闪电大师吧！';
    } else if (metrics.passed) {
      this.elSummaryAdvice.textContent = '发挥很稳健！尝试多打连击并盯紧皇冠金地鼠，反应速度和得分会再上一层楼！';
    } else {
      this.elSummaryAdvice.textContent = `本关需要 ${metrics.targetScore} 分（当前 ${metrics.score} 分），尽量不点空洞保持连击，再来一次一定行！`;
    }

    // 下一关按钮显示逻辑
    if (this.currentLevel.isFreeMode) {
      this.elNextBtn.style.display = 'none';
    } else if (this.currentLevel.id < LEVELS.length) {
      this.elNextBtn.style.display = 'inline-flex';
      this.elNextBtn.innerHTML = '下一关 ➔ <span class="key-hint-inline">Enter</span>';
    } else {
      this.elNextBtn.style.display = 'inline-flex';
      this.elNextBtn.innerHTML = '🔥 挑战极速赛 <span class="key-hint-inline">Enter</span>';
    }

    this.elSummaryOverlay.hidden = false;

    if (metrics.passed) {
      sound.playWin();
      sound.speak('win', VOICE_TEXT_BY_KEY.win);
    } else {
      sound.playRetry();
      sound.speak('retry', VOICE_TEXT_BY_KEY.retry);
    }
  }

  goNextLevel() {
    if (this.currentLevel.isFreeMode) {
      this.startCountdownAndPlay();
      return;
    }
    const next = LEVELS.find((l) => l.id === this.currentLevel.id + 1);
    if (next) {
      this.selectLevel(next, true);
    } else {
      this.selectLevel(FREE_MODE, true);
    }
  }
}

new MoleReflexGame();
