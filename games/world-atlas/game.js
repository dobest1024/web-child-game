// 环游世界大冒险 (world-atlas) - Canvas 世界地图渲染与主交互控制
import {
  MAP_WIDTH,
  MAP_HEIGHT,
  CONTINENTS,
  OCEANS,
  ALL_REGIONS,
  getRegionById,
  hitTestRegion,
  evaluateAnswer,
  buildVoyageSegments,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:world-atlas';

const REDUCED_MOTION_QUERY = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

function prefersReducedMotion() {
  return Boolean(REDUCED_MOTION_QUERY && REDUCED_MOTION_QUERY.matches);
}

function drawPolygonPath(ctx, poly) {
  if (!poly || poly.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i][0], poly[i][1]);
  }
  ctx.closePath();
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
}

function sampleSegments(segments, t) {
  if (!segments.length) return null;
  // 计算所有折线段的总长度，按比例 t ∈ [0, 1] 取位置与朝向角
  const subSegs = [];
  let totalLen = 0;
  for (const pts of segments) {
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0];
      const dy = pts[i + 1][1] - pts[i][1];
      const len = Math.hypot(dx, dy);
      if (len > 0.001) {
        subSegs.push({ x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], len, angle: Math.atan2(dy, dx) });
        totalLen += len;
      }
    }
  }
  if (!subSegs.length || totalLen <= 0) return null;
  let dist = Math.max(0, Math.min(1, t)) * totalLen;
  for (const seg of subSegs) {
    if (dist <= seg.len || seg === subSegs[subSegs.length - 1]) {
      const ratio = seg.len > 0 ? Math.min(1, dist / seg.len) : 1;
      return {
        x: seg.x1 + (seg.x2 - seg.x1) * ratio,
        y: seg.y1 + (seg.y2 - seg.y1) * ratio,
        angle: seg.angle,
      };
    }
    dist -= seg.len;
  }
  return null;
}

class WorldAtlasGame {
  constructor() {
    this.progress = this.loadProgress();
    this.levelIdx = 0;
    this.level = LEVELS[0];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.showLabels = true;
    this.hintTargetId = null;

    // 交互与动画状态
    this.hoveredRegionId = null;
    this.keyboardRegionIdx = -1;
    this.flashRegionId = null;
    this.flashKind = null; // 'ok' | 'wrong'
    this.flashUntil = 0;

    // 航线任务状态
    this.routeSteps = [];
    this.shipAnimStart = 0;
    this.shipAnimActive = false;
    this.shipProgress = 0;
    this.shipDuration = 2600;

    // 浮层提示定时器
    this.toastTimer = null;
    this.rafId = null;
    this.waveTime = 0;

    this.bindDOM();
    this.buildQuickButtons();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startAnimationLoop();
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
        // 隐私模式下忽略存储异常
      }
    }
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elCardCount = document.getElementById('card-count');
    this.elAtlasBtn = document.getElementById('atlas-btn');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elMissionBadge = document.getElementById('mission-badge');
    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('world-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.elMapToast = document.getElementById('map-toast');

    this.elToggleLabelsBtn = document.getElementById('toggle-labels-btn');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetRouteBtn = document.getElementById('reset-route-btn');
    this.elReplayVoyageBtn = document.getElementById('replay-voyage-btn');
    this.elHoverStatus = document.getElementById('hover-status');

    this.elMissionFocus = document.getElementById('mission-focus');
    this.elFeedback = document.getElementById('feedback-box');
    this.elNextBar = document.getElementById('next-bar');
    this.elOpenCardBtn = document.getElementById('open-card-btn');
    this.elNextBtn = document.getElementById('next-btn');

    this.elContinentButtons = document.getElementById('continent-buttons');
    this.elOceanButtons = document.getElementById('ocean-buttons');

    // 百科卡弹窗
    this.elCardModal = document.getElementById('card-modal');
    this.elCardEmoji = document.getElementById('card-emoji');
    this.elCardTitle = document.getElementById('card-modal-title');
    this.elCardStars = document.getElementById('card-stars');
    this.elCardSummary = document.getElementById('card-summary');
    this.elCardFacts = document.getElementById('card-facts');
    this.elCardStayBtn = document.getElementById('card-stay-btn');
    this.elCardNextBtn = document.getElementById('card-next-btn');

    // 收集图鉴弹窗
    this.elAtlasModal = document.getElementById('atlas-modal');
    this.elAtlasProgressText = document.getElementById('atlas-progress-text');
    this.elAtlasGrid = document.getElementById('atlas-grid');
    this.elCloseAtlasBtn = document.getElementById('close-atlas-btn');

    // 高清 Canvas 缩放
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = MAP_WIDTH * dpr;
    this.canvas.height = MAP_HEIGHT * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  buildQuickButtons() {
    this.regionButtonMap = new Map();
    const makeBtn = (region) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'region-btn';
      btn.dataset.regionId = region.id;
      btn.innerHTML = `<span class="region-dot" style="background:${region.color}"></span><span>${region.name}</span>`;
      btn.addEventListener('mouseenter', () => {
        this.hoveredRegionId = region.id;
        this.updateHoverStatus(region);
      });
      btn.addEventListener('mouseleave', () => {
        if (this.hoveredRegionId === region.id) {
          this.hoveredRegionId = null;
          this.updateHoverStatus(null);
        }
      });
      btn.addEventListener('focus', () => {
        this.hoveredRegionId = region.id;
        this.updateHoverStatus(region);
      });
      btn.addEventListener('blur', () => {
        if (this.hoveredRegionId === region.id) {
          this.hoveredRegionId = null;
          this.updateHoverStatus(null);
        }
      });
      btn.addEventListener('click', () => {
        this.handleRegionSelection(region);
      });
      this.regionButtonMap.set(region.id, btn);
      return btn;
    };

    this.elContinentButtons.innerHTML = '';
    for (const c of CONTINENTS) {
      this.elContinentButtons.appendChild(makeBtn(c));
    }
    this.elOceanButtons.innerHTML = '';
    for (const o of OCEANS) {
      this.elOceanButtons.appendChild(makeBtn(o));
    }
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.announceLevel();
    });

    this.elToggleLabelsBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.showLabels = !this.showLabels;
      this.syncLabelToggle();
    });

    this.elHintBtn.addEventListener('click', () => {
      this.triggerHint();
    });

    this.elResetRouteBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.routeSteps = [];
      this.shipAnimActive = false;
      this.shipProgress = 0;
      this.refreshQuickButtonStates();
      this.renderMissionFocus();
      this.setFeedback('航线已重置，请重新从出发地开始按顺序点击！', '');
    });

    this.elReplayVoyageBtn.addEventListener('click', () => {
      sound.playShipHorn();
      this.startShipAnimation();
    });

    this.elOpenCardBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.openKnowledgeCard(this.level, this.progress[this.level.id] || 3, true);
    });

    const goNext = () => {
      sound.playCompassClick();
      this.closeModals();
      const nextIdx = (this.levelIdx + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    };

    this.elNextBtn.addEventListener('click', goNext);
    this.elCardNextBtn.addEventListener('click', goNext);
    this.elCardStayBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.closeModals();
    });

    this.elAtlasBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.openAtlasGallery();
    });
    this.elCloseAtlasBtn.addEventListener('click', () => {
      sound.playCompassClick();
      this.closeModals();
    });

    // 点击遮罩空白处关闭弹窗
    for (const modal of [this.elCardModal, this.elAtlasModal]) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeModals();
      });
    }

    // Canvas 鼠标/触摸坐标转换与点击命中
    this.canvas.addEventListener('pointermove', (e) => {
      const pt = this.getCanvasPoint(e);
      const region = hitTestRegion(pt.x, pt.y);
      this.hoveredRegionId = region ? region.id : null;
      this.updateHoverStatus(region);
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoveredRegionId = null;
      this.updateHoverStatus(null);
    });

    this.canvas.addEventListener('click', (e) => {
      const pt = this.getCanvasPoint(e);
      const region = hitTestRegion(pt.x, pt.y);
      if (region) {
        this.handleRegionSelection(region);
      }
    });

    // Canvas 键盘方向键巡航 + 回车确认
    this.canvas.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.keyboardRegionIdx = (this.keyboardRegionIdx + 1) % ALL_REGIONS.length;
        const r = ALL_REGIONS[this.keyboardRegionIdx];
        this.hoveredRegionId = r.id;
        this.updateHoverStatus(r);
        this.showToast(`键盘聚焦：${this.showLabels ? r.name : '当前高亮区域'}（按回车确认）`);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.keyboardRegionIdx = (this.keyboardRegionIdx - 1 + ALL_REGIONS.length) % ALL_REGIONS.length;
        const r = ALL_REGIONS[this.keyboardRegionIdx];
        this.hoveredRegionId = r.id;
        this.updateHoverStatus(r);
        this.showToast(`键盘聚焦：${this.showLabels ? r.name : '当前高亮区域'}（按回车确认）`);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (this.keyboardRegionIdx >= 0) {
          this.handleRegionSelection(ALL_REGIONS[this.keyboardRegionIdx]);
        }
      }
    });

    // 全局键盘 ESC 关闭弹窗
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeModals();
      }
    });
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * MAP_WIDTH;
    const y = ((e.clientY - rect.top) / rect.height) * MAP_HEIGHT;
    return { x, y };
  }

  updateHoverStatus(region) {
    if (!region) {
      this.elHoverStatus.textContent = '直接点击地图，或用右侧快捷按钮作答';
      return;
    }
    if (this.showLabels || this.solved) {
      const kindText = region.type === 'continent' ? '大洲' : '大洋';
      this.elHoverStatus.textContent = `当前指向：${region.emoji} ${region.name}（${kindText}）`;
    } else {
      const kindText = region.type === 'continent' ? '一片大陆' : '一片海域';
      this.elHoverStatus.textContent = `当前指向：${kindText}（点击确认选择）`;
    }
  }

  showToast(msg) {
    this.elMapToast.textContent = msg;
    this.elMapToast.classList.add('show');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.elMapToast.classList.remove('show');
    }, 2000);
  }

  setFeedback(text, tone = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = tone ? `feedback-box ${tone}` : 'feedback-box';
  }

  syncLabelToggle() {
    this.elToggleLabelsBtn.classList.toggle('active', this.showLabels);
    this.elToggleLabelsBtn.setAttribute('aria-pressed', String(this.showLabels));
    this.elToggleLabelsBtn.textContent = this.showLabels ? '🏷️ 隐藏名称标签' : '🏷️ 显示名称标签';
  }

  announceLevel() {
    if (!this.level) return;
    const key = this.level.type === 'voyageRoute' ? 'voyage_start' : `chapter_${this.level.chapter}`;
    sound.speak(key, this.level.question);
  }

  loadLevel(idx, announce = false) {
    sound.stopVoice();
    this.closeModals();
    this.levelIdx = idx;
    this.level = LEVELS[idx];
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.hintTargetId = null;
    this.flashRegionId = null;
    this.routeSteps = [];
    this.shipAnimActive = false;
    this.shipProgress = 0;

    // 挑战关默认关闭地名标签，热身首关默认开启
    this.showLabels = Boolean(this.level.showLabelsDefault);
    this.syncLabelToggle();

    const badgeMap = {
      findRegion: '🧭 大洲大洋定位',
      matchItem: '🐾 动物地标回家',
      voyageRoute: '⛵ 船长环球航线',
    };
    this.elMissionBadge.textContent = badgeMap[this.level.type] || '🧭 探索任务';
    this.elQuestion.textContent = this.level.question;
    this.elLevelTag.textContent = `第 ${this.level.id} / ${LEVELS.length} 关`;

    this.elResetRouteBtn.style.display = this.level.type === 'voyageRoute' ? 'inline-block' : 'none';
    this.elReplayVoyageBtn.style.display = 'none';
    this.elNextBar.style.display = 'none';

    if (this.level.type === 'voyageRoute') {
      this.setFeedback('按顺序点击出发地 → 必经大洋 → 目的地，画出完整航海路线吧！');
    } else if (this.level.type === 'matchItem') {
      this.setFeedback('看看右边卡片里的小线索，把它们送到地图上正确的大洲吧！');
    } else {
      this.setFeedback(
        this.showLabels
          ? '热身关已开启地名标签，快在地图上点击目标区域起航吧！'
          : '挑战关已隐藏地名！凭方位记忆点击地图，需要帮助可点「💡 航海提示」。',
      );
    }

    this.renderNavigation();
    this.renderMissionFocus();
    this.refreshQuickButtonStates();
    this.updateStatsBadges();

    if (announce) this.announceLevel();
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
        sound.playCompassClick();
        const firstIdx = LEVELS.findIndex((l) => l.chapter === ch.id);
        if (firstIdx >= 0) this.loadLevel(firstIdx, true);
      });
      this.elChapterStrip.appendChild(btn);
    }

    this.elLevelStrip.innerHTML = '';
    const chapterLevels = LEVELS.filter((l) => l.chapter === activeChapter);
    for (const lv of chapterLevels) {
      const idx = LEVELS.findIndex((x) => x.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}${stars > 0 ? ' cleared' : ''}`;
      const starStr = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      btn.innerHTML = `
        <span class="lv-num">第 ${lv.id} 关</span>
        <span class="lv-sub">${lv.title}</span>
        <span class="lv-stars">${starStr}</span>
      `;
      btn.addEventListener('click', () => {
        sound.playCompassClick();
        this.loadLevel(idx, false);
      });
      this.elLevelStrip.appendChild(btn);
    }
  }

  renderMissionFocus() {
    if (this.level.type === 'matchItem' && this.level.item) {
      const it = this.level.item;
      this.elMissionFocus.innerHTML = `
        <div class="focus-item-row">
          <div class="focus-emoji" aria-hidden="true">${it.emoji}</div>
          <div>
            <span class="focus-tag">${it.category}</span>
            <div class="focus-title">${it.name}</div>
            <p class="focus-sub">${it.clue}</p>
          </div>
        </div>
      `;
      return;
    }

    if (this.level.type === 'voyageRoute') {
      const labels = ['① 出发地', '② 必经大洋', '③ 目的地'];
      const slotsHtml = this.level.route.map((id, i) => {
        const done = i < this.routeSteps.length;
        const current = !this.solved && i === this.routeSteps.length;
        const region = getRegionById(id);
        const text = done ? `${region.emoji} ${region.name}` : (region ? region.name : labels[i]);
        const cls = done ? 'voyage-slot done' : (current ? 'voyage-slot current' : 'voyage-slot');
        return `<div class="${cls}"><div>${labels[i] || `第${i + 1}站`}</div><div>${text}</div></div>`;
      }).join('<span class="voyage-arrow">➜</span>');

      this.elMissionFocus.innerHTML = `
        <span class="focus-tag">⛵ 船长航海日志</span>
        <div class="focus-title">按顺序点亮航线节点（${this.routeSteps.length} / ${this.level.route.length}）</div>
        <div class="voyage-steps">${slotsHtml}</div>
      `;
      return;
    }

    const targetRegion = getRegionById(this.level.targetIds[0]);
    const targetTypeLabel = targetRegion && targetRegion.type === 'ocean' ? '寻找四大洋' : '寻找七大洲';
    this.elMissionFocus.innerHTML = `
      <div class="focus-item-row">
        <div class="focus-emoji" aria-hidden="true">🧭</div>
        <div>
          <span class="focus-tag">${targetTypeLabel}</span>
          <div class="focus-title">${this.level.title}</div>
          <p class="focus-sub">${this.showLabels ? '当前已显示名称标签，找到目标点击即可！' : '观察轮廓与方位，直接点击地图找出目标区域！'}</p>
        </div>
      </div>
    `;
  }

  refreshQuickButtonStates() {
    for (const [id, btn] of this.regionButtonMap.entries()) {
      btn.classList.remove('selected-step', 'correct-hit');
      if (this.level.type === 'voyageRoute' && this.routeSteps.includes(id)) {
        btn.classList.add(this.solved ? 'correct-hit' : 'selected-step');
      } else if (this.solved && this.level.targetIds && this.level.targetIds.includes(id)) {
        btn.classList.add('correct-hit');
      }
    }
  }

  updateStatsBadges() {
    const totalStars = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    const unlockedCount = Object.keys(this.progress).length;
    this.elTotalStars.textContent = `⭐ ${totalStars} / ${LEVELS.length * 3}`;
    this.elCardCount.textContent = `${unlockedCount}/${LEVELS.length}`;
  }

  triggerHint() {
    if (this.solved) return;
    this.hintsUsed += 1;
    sound.playHint();

    // 确定需要高亮闪烁的目标区域
    if (this.level.type === 'voyageRoute') {
      const nextStepIdx = Math.min(this.routeSteps.length, this.level.route.length - 1);
      this.hintTargetId = this.level.route[nextStepIdx];
    } else {
      this.hintTargetId = this.level.targetIds[0];
    }

    // 提示同时临时显示文字线索，若连续请求两次提示则贴心打开地名标签
    if (this.hintsUsed >= 2 && !this.showLabels) {
      this.showLabels = true;
      this.syncLabelToggle();
    }

    this.setFeedback(`💡 航海提示：${this.level.hint}`, 'warn');
    sound.speak('hint', this.level.hint);
    this.showToast('✨ 罗盘已标记目标方位！');
  }

  handleRegionSelection(region) {
    if (!region) return;

    // 过关后点击地图可自由探索各地区趣味百科
    if (this.solved) {
      if (region.type === 'ocean') sound.playOceanSplash();
      else sound.playCompassClick();
      this.setFeedback(`${region.emoji} ${region.name}：${region.funFact}`, 'ok');
      this.showToast(`${region.emoji} ${region.name}`);
      return;
    }

    if (this.level.type === 'voyageRoute') {
      const candidateRoute = [...this.routeSteps, region.id];
      const res = evaluateAnswer(this.level, candidateRoute);

      if (!res.correct) {
        this.wrongAttempts += 1;
        sound.playRetry();
        this.flashRegion(region.id, 'wrong');
        const expectedRegion = getRegionById(res.expectedStep);
        const stepNo = res.stepIndex + 1;
        this.setFeedback(
          `你点到的是【${region.name}】，第 ${stepNo} 站应该是【${expectedRegion ? expectedRegion.name : '目标站'}】哦！再试一次吧！`,
          'warn',
        );
        this.showToast(`点到了 ${region.name}，再看看第 ${stepNo} 站！`);
        sound.speak('wrong', '差点就找对啦，再看看这一站的位置吧！');
        return;
      }

      // 站点正确！
      this.routeSteps = candidateRoute;
      this.hintTargetId = null;
      this.flashRegion(region.id, 'ok');
      this.refreshQuickButtonStates();
      this.renderMissionFocus();

      if (res.complete) {
        this.completeLevel(region);
      } else {
        if (region.type === 'ocean') sound.playOceanSplash();
        else sound.playStep(this.routeSteps.length - 1);
        const nextRegion = getRegionById(res.nextExpected);
        this.setFeedback(
          `✅ 第 ${res.progress} 站【${region.name}】连接成功！下一站请点击【${nextRegion ? nextRegion.name : ''}】！`,
          'ok',
        );
        this.showToast(`第 ${res.progress} 站：${region.name} ✓`);
        sound.speak('voyage_step', `太棒了，继续点击${nextRegion ? nextRegion.name : '下一站'}吧！`);
      }
      return;
    }

    // findRegion 或 matchItem 模式
    const res = evaluateAnswer(this.level, region.id);
    if (res.correct && res.complete) {
      this.flashRegion(region.id, 'ok');
      this.completeLevel(region);
    } else {
      this.wrongAttempts += 1;
      sound.playRetry();
      this.flashRegion(region.id, 'wrong');
      this.setFeedback(
        `你点击的是【${region.name}】哦！${region.funFact} 再找找题目中的目标吧！`,
        'warn',
      );
      this.showToast(`这是 ${region.name}，继续寻找目标！`);
      sound.speak('wrong', `你点到的是${region.name}，再试一次吧！`);
    }
  }

  flashRegion(regionId, kind) {
    this.flashRegionId = regionId;
    this.flashKind = kind;
    this.flashUntil = performance.now() + 900;
  }

  completeLevel(lastRegion) {
    this.solved = true;
    this.hintTargetId = null;
    const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
    this.saveProgress(this.level.id, stars);

    this.refreshQuickButtonStates();
    this.renderNavigation();
    this.updateStatsBadges();

    this.elNextBar.style.display = 'flex';
    const isAllCleared = Object.keys(this.progress).length === LEVELS.length && this.level.id === LEVELS.length;

    const solvedLevel = this.level;
    const solvedLevelId = solvedLevel.id;

    if (solvedLevel.type === 'voyageRoute') {
      sound.playShipHorn();
      setTimeout(() => sound.playDiscovery(), 260);
      this.elReplayVoyageBtn.style.display = 'inline-block';
      this.startShipAnimation();
      this.setFeedback(
        `⛵ 航线贯通！小帆船正在沿着你的航线扬帆航行！获得 ${'⭐'.repeat(stars)}！`,
        'ok',
      );
      sound.speak(isAllCleared ? 'all_clear' : 'win_voyage', solvedLevel.cardSummary);
      // 留出时间欣赏帆船动画后再展开百科卡
      const delay = prefersReducedMotion() ? 450 : 1500;
      setTimeout(() => {
        if (this.solved && this.level.id === solvedLevelId) {
          this.openKnowledgeCard(solvedLevel, stars, false);
        }
      }, delay);
    } else {
      if (lastRegion && lastRegion.type === 'ocean') {
        sound.playOceanSplash();
        setTimeout(() => sound.playDiscovery(), 160);
      } else {
        sound.playDiscovery();
      }
      this.setFeedback(
        `🎉 探索成功！【${lastRegion ? lastRegion.name : ''}】已点亮，解锁新百科卡，获得 ${'⭐'.repeat(stars)}！`,
        'ok',
      );
      const voiceKey = isAllCleared
        ? 'all_clear'
        : (lastRegion && lastRegion.type === 'ocean' ? 'discover_ocean' : 'discover_continent');
      sound.speak(voiceKey, solvedLevel.cardSummary);
      setTimeout(() => {
        if (this.solved && this.level.id === solvedLevelId) {
          this.openKnowledgeCard(solvedLevel, stars, false);
        }
      }, prefersReducedMotion() ? 200 : 520);
    }
  }

  startShipAnimation() {
    if (prefersReducedMotion()) {
      this.shipAnimActive = false;
      this.shipProgress = 1;
      return;
    }
    this.shipAnimStart = performance.now();
    this.shipAnimActive = true;
    this.shipProgress = 0;
  }

  openKnowledgeCard(level, stars, isReview) {
    this.closeModals();
    this.elCardEmoji.textContent = level.cardBadge || '🌍';
    this.elCardTitle.textContent = level.cardTitle;
    const starLabel = stars === 3 ? '完美探索！' : (stars === 2 ? '表现很棒！' : '完成探索！');
    this.elCardStars.textContent = `${'⭐'.repeat(stars)} ${starLabel}`;
    this.elCardSummary.textContent = level.cardSummary;
    this.elCardFacts.innerHTML = level.cardFacts.map((f) => `<li>${f}</li>`).join('');
    this.elCardNextBtn.textContent = level.id === LEVELS.length ? '🎉 回到第 1 关重温' : '下一关出发 ➔';
    this.elCardNextBtn.style.display = isReview ? 'none' : 'block';
    this.elCardModal.hidden = false;
    (isReview ? this.elCardStayBtn : this.elCardNextBtn).focus();
  }

  openAtlasGallery() {
    this.closeModals();
    const unlockedCount = Object.keys(this.progress).length;
    this.elAtlasProgressText.textContent = `已点亮 ${unlockedCount} / ${LEVELS.length} 张世界百科知识卡（点击卡片可查看详情或前往挑战）`;
    this.elAtlasGrid.innerHTML = '';

    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      const stars = this.progress[lv.id] || 0;
      const unlocked = stars > 0;
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `atlas-tile ${unlocked ? 'unlocked' : 'locked'}`;
      tile.innerHTML = `
        <div class="atlas-tile-top">
          <span>${unlocked ? lv.cardBadge : '🔒'}</span>
          <span class="atlas-tile-stars">${unlocked ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : `第 ${lv.id} 关`}</span>
        </div>
        <div class="atlas-tile-name">${unlocked ? lv.cardTitle : `未解锁 · ${lv.title}`}</div>
        <div class="atlas-tile-desc">${unlocked ? lv.cardSummary : '点击立即前往本关探索并解锁卡片！'}</div>
      `;
      tile.addEventListener('click', () => {
        sound.playCompassClick();
        if (unlocked) {
          this.openKnowledgeCard(lv, stars, true);
        } else {
          this.loadLevel(i, false);
        }
      });
      this.elAtlasGrid.appendChild(tile);
    }

    this.elAtlasModal.hidden = false;
    this.elCloseAtlasBtn.focus();
  }

  closeModals() {
    this.elCardModal.hidden = true;
    this.elAtlasModal.hidden = true;
  }

  // ===== Canvas 渲染循环 =====
  startAnimationLoop() {
    const tick = (now) => {
      if (!prefersReducedMotion()) {
        this.waveTime = now * 0.001;
        if (this.shipAnimActive) {
          const elapsed = now - this.shipAnimStart;
          this.shipProgress = Math.min(1, elapsed / this.shipDuration);
          if (this.shipProgress >= 1) {
            this.shipAnimActive = false;
          }
        }
      } else {
        this.waveTime = 0;
      }

      this.drawMap(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  drawMap(now) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

    // 1. 深邃明朗的海域渐变背景
    const oceanGrad = ctx.createRadialGradient(450, 230, 60, 450, 240, 520);
    oceanGrad.addColorStop(0, '#5bc0eb');
    oceanGrad.addColorStop(0.55, '#2b8cc4');
    oceanGrad.addColorStop(1, '#185b8c');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

    // 2. 选中/悬停/提示的大洋高光覆盖层
    this.drawOceanHighlights(ctx, now);

    // 3. 精致经纬线与赤道
    this.drawGraticule(ctx);

    // 4. 柔和海浪波纹装饰
    this.drawWaveAccents(ctx);

    // 5. 七大洲陆地多边形
    this.drawContinents(ctx, now);

    // 6. 航海罗盘玫瑰（左下太平洋空旷海域）
    this.drawCompassRose(ctx, 64, 382, 27);

    // 7. 航线路径与动态小帆船
    if (this.level.type === 'voyageRoute') {
      this.drawVoyageOverlay(ctx, now);
    }

    // 8. 动物/地标送回家后的大洲徽章
    if (this.level.type === 'matchItem' && this.solved && this.level.item) {
      const home = getRegionById(this.level.targetIds[0]);
      if (home) {
        this.drawStickerBadge(ctx, home.centroid[0], home.centroid[1] - 18, this.level.item.emoji);
      }
    }

    // 9. 地名标签与罗盘提示闪烁光圈
    this.drawLabelsAndHints(ctx, now);
  }

  drawOceanHighlights(ctx, now) {
    for (const ocean of OCEANS) {
      const isHovered = this.hoveredRegionId === ocean.id;
      const isHint = this.hintTargetId === ocean.id;
      const isFlash = this.flashRegionId === ocean.id && now < this.flashUntil;
      const isStep = this.level.type === 'voyageRoute' && this.routeSteps.includes(ocean.id);
      const isSolvedTarget = this.solved && this.level.targetIds && this.level.targetIds.includes(ocean.id);

      if (!isHovered && !isHint && !isFlash && !isStep && !isSolvedTarget) continue;

      ctx.save();
      for (const poly of ocean.polygons) {
        drawPolygonPath(ctx, poly);
        if (isFlash && this.flashKind === 'wrong') {
          ctx.fillStyle = 'rgba(248, 113, 113, 0.32)';
        } else if (isSolvedTarget || isStep) {
          ctx.fillStyle = 'rgba(125, 211, 252, 0.34)';
        } else if (isHint) {
          const pulse = 0.2 + 0.16 * Math.sin(this.waveTime * 5);
          ctx.fillStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawGraticule(ctx) {
    ctx.save();
    // 经线（每 30° 一条）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    for (let x = 75; x < MAP_WIDTH; x += 75) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, MAP_HEIGHT);
      ctx.stroke();
    }
    // 纬线
    const latYs = [64, 128, 190, 312, 374, 422];
    for (const y of latYs) {
      ctx.beginPath();
      ctx.setLineDash(y === 64 || y === 422 ? [5, 5] : []);
      ctx.moveTo(0, y);
      ctx.lineTo(MAP_WIDTH, y);
      ctx.stroke();
    }

    // 赤道高亮虚线
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 250);
    ctx.lineTo(MAP_WIDTH, 250);
    ctx.stroke();
    ctx.setLineDash([]);

    // 赤道小标注
    ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
    ctx.font = '700 10px sans-serif';
    ctx.fillText('赤道 0°', 10, 245);
    ctx.restore();
  }

  drawWaveAccents(ctx) {
    const waveSpots = [
      [88, 195], [148, 336], [344, 152], [380, 312],
      [604, 278], [662, 362], [834, 168], [842, 286],
      [196, 36], [625, 26], [385, 386],
    ];
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < waveSpots.length; i++) {
      const [bx, by] = waveSpots[i];
      const dx = Math.sin(this.waveTime * 1.4 + i) * 3;
      ctx.beginPath();
      ctx.moveTo(bx - 12 + dx, by);
      ctx.quadraticCurveTo(bx - 6 + dx, by - 4, bx + dx, by);
      ctx.quadraticCurveTo(bx + 6 + dx, by + 4, bx + 12 + dx, by);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawContinents(ctx, now) {
    for (const c of CONTINENTS) {
      const isHovered = this.hoveredRegionId === c.id;
      const isHint = this.hintTargetId === c.id;
      const isFlash = this.flashRegionId === c.id && now < this.flashUntil;
      const isRouteStep = this.level.type === 'voyageRoute' && this.routeSteps.includes(c.id);
      const isSolvedTarget = this.solved && this.level.targetIds && this.level.targetIds.includes(c.id);

      const polys = c.polygons || [c.polygon];

      ctx.save();
      // 柔和海陆浅滩阴影
      ctx.shadowColor = isHovered || isSolvedTarget
        ? 'rgba(254, 240, 138, 0.72)'
        : 'rgba(12, 54, 84, 0.35)';
      ctx.shadowBlur = isHovered || isSolvedTarget ? 14 : 6;
      ctx.shadowOffsetY = isHovered ? 0 : 2;

      for (const poly of polys) {
        drawPolygonPath(ctx, poly);
        ctx.fillStyle = c.color;
        ctx.fill();

        // 交互叠色
        if (isFlash && this.flashKind === 'wrong') {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
          ctx.fill();
        } else if (isHovered || isSolvedTarget || isRouteStep) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.fill();
        } else if (isHint) {
          const pulse = 0.16 + 0.18 * Math.sin(this.waveTime * 5.5);
          ctx.fillStyle = `rgba(254, 240, 138, ${pulse.toFixed(2)})`;
          ctx.fill();
        }

        ctx.shadowColor = 'transparent';
        ctx.lineJoin = 'round';
        ctx.lineWidth = isHovered || isSolvedTarget || isRouteStep ? 3 : 1.8;
        ctx.strokeStyle = isHovered || isSolvedTarget
          ? '#fef08a'
          : (isRouteStep ? '#f59e0b' : c.stroke);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 亚欧乌拉尔山分界点虚线
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(538, 72);
    ctx.lineTo(538, 114);
    ctx.lineTo(532, 150);
    ctx.stroke();
    ctx.restore();
  }

  drawCompassRose(ctx, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);

    // 外圈底盘
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(12, 74, 110, 0.52)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.8)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 四方星芒
    const dirs = [
      { ang: -Math.PI / 2, color: '#f87171', label: '北', lx: 0, ly: -r - 8 },
      { ang: Math.PI / 2, color: '#fef3c7', label: '南', lx: 0, ly: r + 14 },
      { ang: 0, color: '#fef3c7', label: '东', lx: r + 12, ly: 3 },
      { ang: Math.PI, color: '#fef3c7', label: '西', lx: -r - 12, ly: 3 },
    ];
    for (const d of dirs) {
      ctx.save();
      ctx.rotate(d.ang);
      ctx.beginPath();
      ctx.moveTo(r - 2, 0);
      ctx.lineTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.closePath();
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.restore();
    }

    // 中心铆钉
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();

    // 东南西北字标
    ctx.fillStyle = '#fef9c3';
    ctx.font = '800 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('北', 0, -r - 10);
    ctx.fillText('南', 0, r + 10);
    ctx.fillText('东', r + 11, 0);
    ctx.fillText('西', -r - 11, 0);

    ctx.restore();
  }

  drawVoyageOverlay(ctx) {
    if (this.routeSteps.length === 0) return;

    const segments = buildVoyageSegments(this.routeSteps);
    if (segments.length > 0) {
      ctx.save();
      // 航线暗边底色 + 金色虚线
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const pts of segments) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.strokeStyle = 'rgba(120, 53, 15, 0.55)';
        ctx.lineWidth = 6;
        ctx.setLineDash([10, 8]);
        ctx.stroke();

        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3.2;
        ctx.lineDashOffset = -this.waveTime * 28;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 编号航点大头针
    for (let i = 0; i < this.routeSteps.length; i++) {
      const region = getRegionById(this.routeSteps[i]);
      if (!region) continue;
      // 跨太平洋时给太平洋站点选靠近出发地那一侧的锚点展示
      let [px, py] = region.centroid;
      if (region.id === 'pacific' && i > 0) {
        const prev = getRegionById(this.routeSteps[i - 1]);
        if (prev && prev.centroid[0] > 500 && region.anchors[1]) {
          [px, py] = region.anchors[1];
        }
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), px, py + 1);
      ctx.restore();
    }

    // 绘制扬帆航行的小帆船
    if (this.solved && segments.length > 0) {
      const sample = sampleSegments(segments, this.shipProgress);
      if (sample) {
        this.drawSailingShip(ctx, sample.x, sample.y, Math.cos(sample.angle) < 0 ? -1 : 1);
      }
    }
  }

  drawSailingShip(ctx, x, y, dir = 1) {
    ctx.save();
    const bob = Math.sin(this.waveTime * 6) * 2.2;
    ctx.translate(x, y + bob);
    ctx.scale(dir, 1);

    // 白色浪花尾迹
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-22, 10);
    ctx.quadraticCurveTo(-12, 13, -4, 10);
    ctx.stroke();

    // 船体
    ctx.beginPath();
    ctx.moveTo(-16, 4);
    ctx.lineTo(17, 4);
    ctx.lineTo(12, 12);
    ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.fillStyle = '#92400e';
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 桅杆
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.lineTo(0, -18);
    ctx.stroke();

    // 主白帆
    ctx.beginPath();
    ctx.moveTo(1, -16);
    ctx.quadraticCurveTo(15, -6, 12, 2);
    ctx.lineTo(1, 2);
    ctx.closePath();
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 副帆
    ctx.beginPath();
    ctx.moveTo(-1, -13);
    ctx.lineTo(-11, 2);
    ctx.lineTo(-1, 2);
    ctx.closePath();
    ctx.fillStyle = '#fef3c7';
    ctx.fill();

    // 船顶小红旗
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(9, -15);
    ctx.lineTo(0, -12);
    ctx.closePath();
    ctx.fillStyle = '#ef4444';
    ctx.fill();

    ctx.restore();
  }

  drawStickerBadge(ctx, x, y, emoji) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();

    ctx.font = '20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, x, y + 1);
    ctx.restore();
  }

  drawLabelsAndHints(ctx) {
    // 1. 提示目标脉冲环
    if (this.hintTargetId) {
      const target = getRegionById(this.hintTargetId);
      if (target) {
        const points = target.anchors || [target.centroid];
        const pulse = (this.waveTime * 1.4) % 1;
        const radius = 14 + pulse * 26;
        const alpha = 1 - pulse;
        ctx.save();
        for (const [px, py] of points) {
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(254, 240, 138, ${alpha.toFixed(2)})`;
          ctx.lineWidth = 3.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#fde047';
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 2. 地名标签（在开启「显示名称标签」或已通关状态下显示）
    const drawPill = (x, y, text, isOcean, isHighlight) => {
      ctx.save();
      ctx.font = isOcean ? '800 12px sans-serif' : '900 12.5px sans-serif';
      const w = ctx.measureText(text).width + 14;
      const h = 21;
      const rx = x - w / 2;
      const ry = y - h / 2;

      drawRoundedRect(ctx, rx, ry, w, h, 10);
      if (isHighlight) {
        ctx.fillStyle = 'rgba(254, 243, 199, 0.96)';
        ctx.strokeStyle = '#d97706';
      } else if (isOcean) {
        ctx.fillStyle = 'rgba(12, 74, 110, 0.72)';
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      }
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isHighlight ? '#92400e' : (isOcean ? '#e0f2fe' : '#0f172a');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    };

    for (const c of CONTINENTS) {
      const isSolvedTarget = this.solved && this.level.targetIds && this.level.targetIds.includes(c.id);
      const isRouteNode = this.level.type === 'voyageRoute' && this.routeSteps.includes(c.id);
      if (this.showLabels || isSolvedTarget || isRouteNode) {
        const yOffset = isRouteNode ? 22 : (this.level.type === 'matchItem' && isSolvedTarget ? 14 : 0);
        drawPill(c.centroid[0], c.centroid[1] + yOffset, `${c.emoji} ${c.name}`, false, isSolvedTarget || isRouteNode);
      }
    }

    for (const o of OCEANS) {
      const isSolvedTarget = this.solved && this.level.targetIds && this.level.targetIds.includes(o.id);
      const isRouteNode = this.level.type === 'voyageRoute' && this.routeSteps.includes(o.id);
      if (this.showLabels || isSolvedTarget || isRouteNode) {
        for (const [ax, ay] of o.anchors) {
          const yOffset = isRouteNode ? 22 : 0;
          drawPill(ax, ay + yOffset, o.name, true, isSolvedTarget || isRouteNode);
        }
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new WorldAtlasGame();
});
