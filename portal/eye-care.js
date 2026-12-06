export const EYE_CARE_STORAGE_KEY = 'lpi:eyecare:v1';
export const EYE_PRESETS = [0, 15, 25, 40];
export const REST_DURATION_MS = 2 * 60 * 1000;
export const LOCK_THRESHOLD_MS = 5 * 60 * 1000;

function randInt(min, max, rng) {
  const raw = Number(rng());
  const clamped = Number.isFinite(raw)
    ? Math.min(0.999999999, Math.max(0, raw))
    : 0;
  return min + Math.floor(clamped * (max - min + 1));
}

export function generateParentMathChallenge(rng = Math.random) {
  const a = randInt(12, 24, rng);
  const b = randInt(3, 8, rng);
  const c = randInt(4, 19, rng);
  return {
    prompt: `${a} × ${b} + ${c} = ?`,
    answer: a * b + c,
  };
}

export function formatRemainingMmSs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function playGentleEyeChime(win = globalThis) {
  try {
    const AudioCtx = win?.AudioContext || win?.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return false;
    const ctx = new AudioCtx();
    const start = ctx.currentTime || 0;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start + idx * 0.16);
      gain.gain.setValueAtTime(0.0001, start + idx * 0.16);
      gain.gain.linearRampToValueAtTime(0.075, start + idx * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.16 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + idx * 0.16);
      osc.stop(start + idx * 0.16 + 0.7);
    });
    const cleanup = setTimeout(() => {
      if (typeof ctx.close === 'function') {
        Promise.resolve(ctx.close()).catch(() => {});
      }
    }, 1500);
    cleanup?.unref?.();
    return true;
  } catch {
    return false;
  }
}

function readStoredState(storage) {
  try {
    const raw = storage?.getItem?.(EYE_CARE_STORAGE_KEY);
    if (!raw) return { limitMinutes: 0, endAt: null, restUntil: null };
    const parsed = JSON.parse(raw);
    const limitMinutes =
      Number.isFinite(parsed?.limitMinutes) && parsed.limitMinutes > 0
        ? Number(parsed.limitMinutes)
        : 0;
    const endAt =
      limitMinutes > 0 && Number.isFinite(parsed?.endAt) && parsed.endAt > 0
        ? Number(parsed.endAt)
        : null;
    const restUntil =
      limitMinutes > 0 &&
      Number.isFinite(parsed?.restUntil) &&
      parsed.restUntil > 0
        ? Number(parsed.restUntil)
        : null;
    if (!limitMinutes || !endAt) {
      return { limitMinutes: 0, endAt: null, restUntil: null };
    }
    return { limitMinutes, endAt, restUntil };
  } catch {
    return { limitMinutes: 0, endAt: null, restUntil: null };
  }
}

function writeStoredState(storage, state) {
  try {
    storage?.setItem?.(
      EYE_CARE_STORAGE_KEY,
      JSON.stringify({
        limitMinutes: state.limitMinutes,
        endAt: state.endAt,
        restUntil: state.restUntil,
      }),
    );
  } catch {
    // Ignore private mode / quota errors without interrupting gameplay.
  }
}

function appendNode(parent, child) {
  if (!parent || !child) return child;
  if (typeof parent.appendChild === 'function') return parent.appendChild(child);
  if (typeof parent.append === 'function') {
    parent.append(child);
    return child;
  }
  return child;
}

function prependNode(parent, child) {
  if (!parent || !child) return child;
  if (typeof parent.insertBefore === 'function' && parent.firstChild) {
    return parent.insertBefore(child, parent.firstChild);
  }
  return appendNode(parent, child);
}

export function createEyeCareController({
  doc = globalThis.document,
  storage = globalThis.localStorage,
  barActionsEl,
  playerMainEl,
  now = () => Date.now(),
  rng = Math.random,
  autoTick = true,
  tickMs = 1000,
  onChime = () => playGentleEyeChime(globalThis),
  onNavigateHome,
} = {}) {
  const actionsHost = barActionsEl ?? doc?.querySelector?.('.player-actions') ?? null;
  const mainHost = playerMainEl ?? doc?.querySelector?.('#player') ?? null;

  actionsHost?.querySelector?.('#eyecare-pill')?.parentElement?.remove?.();
  mainHost?.querySelector?.('#eyecare-rest-overlay')?.remove?.();

  let state = readStoredState(storage);
  let popoverOpen = false;
  let pendingLockAction = null;
  let challenge = generateParentMathChallenge(rng);
  let chimedForEndAt = state.restUntil ? state.endAt : null;

  // Build toolbar pill + popover
  const anchorEl = doc ? doc.createElement('div') : null;
  const pillBtn = doc ? doc.createElement('button') : null;
  const popoverEl = doc ? doc.createElement('div') : null;
  const presetButtons = new Map();
  let popoverLockEl = null;
  let popoverPromptEl = null;
  let popoverInputEl = null;
  let popoverFeedbackEl = null;

  // Build rest overlay inside #player
  const overlayEl = doc ? doc.createElement('div') : null;
  let restCaptionEl = null;
  let restTimerEl = null;
  let restDoneActionsEl = null;
  let replayBtnEl = null;
  let homeLinkEl = null;
  let overlayPromptEl = null;
  let overlayInputEl = null;
  let overlayFeedbackEl = null;

  function syncChallengeText() {
    if (popoverPromptEl) popoverPromptEl.textContent = challenge.prompt;
    if (overlayPromptEl) overlayPromptEl.textContent = challenge.prompt;
  }

  function refreshChallenge() {
    challenge = generateParentMathChallenge(rng);
    syncChallengeText();
    return { ...challenge };
  }

  function isTimerActive() {
    return state.limitMinutes > 0 && state.endAt !== null;
  }

  function getRemainingMs(currentNow = now()) {
    if (!isTimerActive()) return 0;
    return Math.max(0, state.endAt - currentNow);
  }

  function getRestRemainingMs(currentNow = now()) {
    if (!state.restUntil) return 0;
    return Math.max(0, state.restUntil - currentNow);
  }

  function getPhase(currentNow = now()) {
    if (!isTimerActive()) return 'off';
    if (currentNow < state.endAt) return 'running';
    if (state.restUntil && currentNow >= state.restUntil) return 'rest-complete';
    return 'resting';
  }

  function requiresParentLock(targetMinutes, currentNow = now()) {
    if (!isTimerActive()) return false;
    const remainingMs = getRemainingMs(currentNow);
    const nearEndOrExpired = remainingMs < LOCK_THRESHOLD_MS || currentNow >= state.endAt;
    if (!nearEndOrExpired) return false;
    const isTurningOff = targetMinutes === 0;
    const isExtending = targetMinutes * 60 * 1000 > remainingMs;
    return isTurningOff || isExtending;
  }

  function applyDuration(minutes, currentNow = now()) {
    if (!minutes || minutes <= 0) {
      state = { limitMinutes: 0, endAt: null, restUntil: null };
      chimedForEndAt = null;
    } else {
      state = {
        limitMinutes: minutes,
        endAt: currentNow + minutes * 60 * 1000,
        restUntil: null,
      };
      chimedForEndAt = null;
    }
    pendingLockAction = null;
    if (popoverLockEl) popoverLockEl.hidden = true;
    if (popoverFeedbackEl) popoverFeedbackEl.textContent = '';
    if (overlayFeedbackEl) overlayFeedbackEl.textContent = '';
    if (popoverInputEl) popoverInputEl.value = '';
    if (overlayInputEl) overlayInputEl.value = '';
    writeStoredState(storage, state);
    tick(currentNow);
  }

  function closePopover() {
    popoverOpen = false;
    pendingLockAction = null;
    if (popoverEl) popoverEl.hidden = true;
    if (popoverLockEl) popoverLockEl.hidden = true;
    if (popoverFeedbackEl) popoverFeedbackEl.textContent = '';
    if (popoverInputEl) popoverInputEl.value = '';
    if (pillBtn) pillBtn.setAttribute('aria-expanded', 'false');
  }

  function openPopover() {
    popoverOpen = true;
    if (popoverEl) popoverEl.hidden = false;
    if (pillBtn) pillBtn.setAttribute('aria-expanded', 'true');
    syncUI(now());
  }

  function togglePopover() {
    if (popoverOpen) closePopover();
    else openPopover();
  }

  function setPreset(minutes) {
    if (!EYE_PRESETS.includes(minutes)) {
      return { applied: false, locked: false };
    }
    const currentNow = now();
    if (requiresParentLock(minutes, currentNow)) {
      pendingLockAction = { type: 'preset', minutes };
      refreshChallenge();
      if (popoverFeedbackEl) popoverFeedbackEl.textContent = '';
      if (popoverInputEl) popoverInputEl.value = '';
      if (popoverLockEl) popoverLockEl.hidden = false;
      if (!popoverOpen && popoverEl) {
        popoverOpen = true;
        popoverEl.hidden = false;
        pillBtn?.setAttribute?.('aria-expanded', 'true');
      }
      popoverInputEl?.focus?.();
      return { applied: false, locked: true, challenge: { ...challenge } };
    }
    applyDuration(minutes, currentNow);
    closePopover();
    return { applied: true, locked: false };
  }

  function submitParentAnswer(rawInput, actionOverride = null) {
    const cleaned = String(rawInput ?? '').trim();
    const parsed = cleaned === '' ? Number.NaN : Number(cleaned);
    if (!Number.isFinite(parsed) || parsed !== challenge.answer) {
      const msg = '口算答案不对哦，请家长帮忙算一算～';
      if (actionOverride) {
        if (overlayFeedbackEl) overlayFeedbackEl.textContent = msg;
      } else if (popoverFeedbackEl) {
        popoverFeedbackEl.textContent = msg;
      } else if (overlayFeedbackEl) {
        overlayFeedbackEl.textContent = msg;
      }
      return { ok: false };
    }

    const currentNow = now();
    const effectiveAction = actionOverride || pendingLockAction;
    if (effectiveAction === 'extend-15') {
      state = {
        limitMinutes: state.limitMinutes || 15,
        endAt: currentNow + 15 * 60 * 1000,
        restUntil: null,
      };
      chimedForEndAt = null;
      writeStoredState(storage, state);
    } else if (effectiveAction === 'turn-off') {
      state = { limitMinutes: 0, endAt: null, restUntil: null };
      chimedForEndAt = null;
      writeStoredState(storage, state);
    } else if (effectiveAction && effectiveAction.type === 'preset') {
      applyDuration(effectiveAction.minutes, currentNow);
    } else {
      state = {
        limitMinutes: state.limitMinutes || 15,
        endAt: currentNow + 15 * 60 * 1000,
        restUntil: null,
      };
      chimedForEndAt = null;
      writeStoredState(storage, state);
    }

    pendingLockAction = null;
    refreshChallenge();
    closePopover();
    if (overlayInputEl) overlayInputEl.value = '';
    if (overlayFeedbackEl) overlayFeedbackEl.textContent = '';
    tick(currentNow);
    return { ok: true };
  }

  function completeRestAndReplay() {
    const currentNow = now();
    if (getPhase(currentNow) !== 'rest-complete') return false;
    const nextMinutes = state.limitMinutes > 0 ? state.limitMinutes : 15;
    state = {
      limitMinutes: nextMinutes,
      endAt: currentNow + nextMinutes * 60 * 1000,
      restUntil: null,
    };
    chimedForEndAt = null;
    writeStoredState(storage, state);
    refreshChallenge();
    tick(currentNow);
    return true;
  }

  function syncUI(currentNow) {
    const phase = getPhase(currentNow);
    const remainingMs = getRemainingMs(currentNow);
    const restRemainingMs = getRestRemainingMs(currentNow);

    if (pillBtn) {
      if (phase === 'off') {
        pillBtn.textContent = '👀 护眼';
        pillBtn.classList.remove('is-active', 'is-soon', 'is-resting');
        pillBtn.setAttribute('aria-label', '护眼定时：已关闭');
      } else if (phase === 'running') {
        const formatted = formatRemainingMmSs(remainingMs);
        pillBtn.textContent = `👀 ${formatted}`;
        const isSoon = remainingMs < LOCK_THRESHOLD_MS;
        pillBtn.classList.toggle('is-active', !isSoon);
        pillBtn.classList.toggle('is-soon', isSoon);
        pillBtn.classList.remove('is-resting');
        pillBtn.setAttribute('aria-label', `护眼定时剩余 ${formatted}`);
      } else {
        pillBtn.textContent = '👀 00:00';
        pillBtn.classList.remove('is-active', 'is-soon');
        pillBtn.classList.add('is-resting');
        pillBtn.setAttribute('aria-label', '护眼休息站开启中');
      }
    }

    for (const [preset, btn] of presetButtons.entries()) {
      const selected =
        preset === 0 ? phase === 'off' : phase !== 'off' && state.limitMinutes === preset;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-pressed', String(selected));
    }

    const showOverlay = phase === 'resting' || phase === 'rest-complete';
    if (overlayEl) {
      overlayEl.hidden = !showOverlay;
    }
    if (showOverlay) {
      if (restTimerEl) {
        restTimerEl.textContent = formatRemainingMmSs(restRemainingMs);
      }
      if (restCaptionEl) {
        restCaptionEl.textContent =
          phase === 'rest-complete' ? '休息满 2 分钟啦' : '2:00 护眼倒计时';
      }
      if (restDoneActionsEl) {
        restDoneActionsEl.hidden = phase !== 'rest-complete';
      }
    }
  }

  function tick(currentNow = now()) {
    if (isTimerActive() && currentNow >= state.endAt && !state.restUntil) {
      state = {
        ...state,
        restUntil: currentNow + REST_DURATION_MS,
      };
      writeStoredState(storage, state);
      refreshChallenge();
      closePopover();
      if (chimedForEndAt !== state.endAt) {
        chimedForEndAt = state.endAt;
        try {
          onChime();
        } catch {
          // Ignore audio errors cleanly.
        }
      }
    }
    syncUI(currentNow);
    return getState(currentNow);
  }

  function getState(currentNow = now()) {
    const phase = getPhase(currentNow);
    return {
      limitMinutes: state.limitMinutes,
      endAt: state.endAt,
      restUntil: state.restUntil,
      phase,
      remainingMs: getRemainingMs(currentNow),
      restRemainingMs: getRestRemainingMs(currentNow),
      isOverlayVisible: Boolean(overlayEl ? !overlayEl.hidden : phase === 'resting' || phase === 'rest-complete'),
      isPopoverOpen: popoverOpen,
      pendingLockAction,
      challenge: { ...challenge },
    };
  }

  if (doc && anchorEl && pillBtn && popoverEl) {
    anchorEl.className = 'eyecare-anchor';

    pillBtn.id = 'eyecare-pill';
    pillBtn.className = 'eyecare-pill';
    pillBtn.type = 'button';
    pillBtn.setAttribute('aria-haspopup', 'dialog');
    pillBtn.setAttribute('aria-expanded', 'false');
    pillBtn.addEventListener('click', (event) => {
      event?.stopPropagation?.();
      togglePopover();
    });

    popoverEl.id = 'eyecare-popover';
    popoverEl.className = 'eyecare-popover';
    popoverEl.hidden = true;
    popoverEl.setAttribute('role', 'dialog');
    popoverEl.setAttribute('aria-label', '护眼定时设置');
    popoverEl.addEventListener('click', (event) => {
      event?.stopPropagation?.();
    });

    const headEl = doc.createElement('div');
    headEl.className = 'eyecare-popover-head';
    const titleEl = doc.createElement('h3');
    titleEl.className = 'eyecare-popover-title';
    titleEl.textContent = '👀 护眼小闹钟';
    appendNode(headEl, titleEl);
    appendNode(popoverEl, headEl);

    const subEl = doc.createElement('p');
    subEl.className = 'eyecare-popover-sub';
    subEl.textContent = '切换小游戏也会连续计时，到点温柔提醒远眺 2 分钟。';
    appendNode(popoverEl, subEl);

    const gridEl = doc.createElement('div');
    gridEl.className = 'eyecare-preset-grid';
    EYE_PRESETS.forEach((preset) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'eyecare-preset-btn';
      btn.dataset.preset = String(preset);
      btn.textContent = preset === 0 ? '关闭' : `${preset}分钟`;
      btn.addEventListener('click', () => {
        setPreset(preset);
      });
      presetButtons.set(preset, btn);
      appendNode(gridEl, btn);
    });
    appendNode(popoverEl, gridEl);

    popoverLockEl = doc.createElement('div');
    popoverLockEl.className = 'eyecare-popover-lock';
    popoverLockEl.hidden = true;

    const lockLabel = doc.createElement('span');
    lockLabel.className = 'eyecare-lock-label';
    lockLabel.textContent = '🔐 家长口算锁';
    appendNode(popoverLockEl, lockLabel);

    const lockRow = doc.createElement('div');
    lockRow.className = 'eyecare-lock-row';
    popoverPromptEl = doc.createElement('span');
    popoverPromptEl.className = 'eyecare-math-prompt';
    popoverPromptEl.textContent = challenge.prompt;

    popoverInputEl = doc.createElement('input');
    popoverInputEl.type = 'text';
    popoverInputEl.className = 'eyecare-math-input';
    popoverInputEl.setAttribute('inputmode', 'numeric');
    popoverInputEl.setAttribute('autocomplete', 'off');
    popoverInputEl.setAttribute('placeholder', '答案');
    popoverInputEl.setAttribute('aria-label', '家长口算答案');
    popoverInputEl.addEventListener('keydown', (event) => {
      if (event?.key === 'Enter') {
        event?.preventDefault?.();
        submitParentAnswer(popoverInputEl.value);
      }
    });

    appendNode(lockRow, popoverPromptEl);
    appendNode(lockRow, popoverInputEl);
    appendNode(popoverLockEl, lockRow);

    popoverFeedbackEl = doc.createElement('p');
    popoverFeedbackEl.className = 'eyecare-lock-feedback';
    popoverFeedbackEl.setAttribute('role', 'alert');
    appendNode(popoverLockEl, popoverFeedbackEl);

    const lockActions = doc.createElement('div');
    lockActions.className = 'eyecare-lock-actions';
    const cancelLockBtn = doc.createElement('button');
    cancelLockBtn.type = 'button';
    cancelLockBtn.className = 'eyecare-lock-btn';
    cancelLockBtn.textContent = '取消';
    cancelLockBtn.addEventListener('click', () => {
      pendingLockAction = null;
      popoverLockEl.hidden = true;
      popoverFeedbackEl.textContent = '';
      popoverInputEl.value = '';
    });

    const confirmLockBtn = doc.createElement('button');
    confirmLockBtn.type = 'button';
    confirmLockBtn.className = 'eyecare-lock-btn is-primary';
    confirmLockBtn.textContent = '确认解锁';
    confirmLockBtn.addEventListener('click', () => {
      submitParentAnswer(popoverInputEl.value);
    });

    appendNode(lockActions, cancelLockBtn);
    appendNode(lockActions, confirmLockBtn);
    appendNode(popoverLockEl, lockActions);
    appendNode(popoverEl, popoverLockEl);

    appendNode(anchorEl, pillBtn);
    appendNode(anchorEl, popoverEl);
    if (actionsHost) {
      prependNode(actionsHost, anchorEl);
    }
  }

  if (doc && overlayEl) {
    overlayEl.id = 'eyecare-rest-overlay';
    overlayEl.className = 'eyecare-rest-overlay';
    overlayEl.hidden = true;
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-labelledby', 'eyecare-rest-title');

    const cardEl = doc.createElement('div');
    cardEl.className = 'eyecare-rest-card';

    const titleEl = doc.createElement('h2');
    titleEl.id = 'eyecare-rest-title';
    titleEl.className = 'eyecare-rest-title';
    titleEl.textContent = '🌿 小眼睛休息站 · 看看远处的绿树吧！';
    appendNode(cardEl, titleEl);

    const breathStageEl = doc.createElement('div');
    breathStageEl.className = 'eyecare-breath-stage';
    breathStageEl.setAttribute('aria-hidden', 'true');
    const haloEl = doc.createElement('div');
    haloEl.className = 'eyecare-breath-halo';
    const circleEl = doc.createElement('div');
    circleEl.className = 'eyecare-breath-circle';

    restCaptionEl = doc.createElement('span');
    restCaptionEl.className = 'eyecare-rest-caption';
    restCaptionEl.textContent = '2:00 护眼倒计时';

    restTimerEl = doc.createElement('strong');
    restTimerEl.className = 'eyecare-rest-timer';
    restTimerEl.textContent = '02:00';

    appendNode(circleEl, restCaptionEl);
    appendNode(circleEl, restTimerEl);
    appendNode(breathStageEl, haloEl);
    appendNode(breathStageEl, circleEl);
    appendNode(cardEl, breathStageEl);

    const tipsEl = doc.createElement('p');
    tipsEl.className = 'eyecare-tips';
    tipsEl.textContent = '眨眨眼 10 次 · 望望 6 米外的窗外 · 转转小肩膀';
    appendNode(cardEl, tipsEl);

    restDoneActionsEl = doc.createElement('div');
    restDoneActionsEl.className = 'eyecare-rest-done-actions';
    restDoneActionsEl.hidden = true;

    replayBtnEl = doc.createElement('button');
    replayBtnEl.id = 'eyecare-replay-btn';
    replayBtnEl.type = 'button';
    replayBtnEl.className = 'eyecare-replay-btn';
    replayBtnEl.textContent = '✨ 眼睛休息好啦，再玩一轮';
    replayBtnEl.addEventListener('click', () => {
      completeRestAndReplay();
    });

    homeLinkEl = doc.createElement('a');
    homeLinkEl.id = 'eyecare-home-link';
    homeLinkEl.href = '/';
    homeLinkEl.className = 'eyecare-home-link';
    homeLinkEl.textContent = '🏠 返回游乐岛';
    homeLinkEl.addEventListener('click', (event) => {
      // Reset the completed rest break so picking another game starts fresh.
      if (getPhase(now()) === 'rest-complete' && state.limitMinutes > 0) {
        state = {
          limitMinutes: state.limitMinutes,
          endAt: now() + state.limitMinutes * 60 * 1000,
          restUntil: null,
        };
        writeStoredState(storage, state);
      }
      if (typeof onNavigateHome === 'function') {
        event?.preventDefault?.();
        onNavigateHome('/');
      }
    });

    appendNode(restDoneActionsEl, replayBtnEl);
    appendNode(restDoneActionsEl, homeLinkEl);
    appendNode(cardEl, restDoneActionsEl);

    // Parent Math Lock section directly on overlay
    const overlayLockEl = doc.createElement('div');
    overlayLockEl.className = 'eyecare-overlay-lock';

    const overlayLockHead = doc.createElement('div');
    overlayLockHead.className = 'eyecare-overlay-lock-head';
    const overlayLockTitle = doc.createElement('p');
    overlayLockTitle.className = 'eyecare-overlay-lock-title';
    overlayLockTitle.textContent = '🔐 家长延时 (+15 分钟 / 关闭定时)';

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'eyecare-refresh-math';
    refreshBtn.textContent = '↻ 换一题';
    refreshBtn.addEventListener('click', () => {
      refreshChallenge();
      if (overlayFeedbackEl) overlayFeedbackEl.textContent = '';
    });

    appendNode(overlayLockHead, overlayLockTitle);
    appendNode(overlayLockHead, refreshBtn);
    appendNode(overlayLockEl, overlayLockHead);

    const controlsRow = doc.createElement('div');
    controlsRow.className = 'eyecare-overlay-lock-controls';

    overlayPromptEl = doc.createElement('span');
    overlayPromptEl.id = 'eyecare-overlay-prompt';
    overlayPromptEl.className = 'eyecare-math-prompt';
    overlayPromptEl.textContent = challenge.prompt;

    overlayInputEl = doc.createElement('input');
    overlayInputEl.id = 'eyecare-overlay-input';
    overlayInputEl.type = 'text';
    overlayInputEl.className = 'eyecare-math-input';
    overlayInputEl.setAttribute('inputmode', 'numeric');
    overlayInputEl.setAttribute('autocomplete', 'off');
    overlayInputEl.setAttribute('placeholder', '口算答案');
    overlayInputEl.setAttribute('aria-label', '家长延时口算答案');
    overlayInputEl.addEventListener('keydown', (event) => {
      if (event?.key === 'Enter') {
        event?.preventDefault?.();
        submitParentAnswer(overlayInputEl.value, 'extend-15');
      }
    });

    const extendBtn = doc.createElement('button');
    extendBtn.id = 'eyecare-extend-15-btn';
    extendBtn.type = 'button';
    extendBtn.className = 'eyecare-overlay-btn is-primary';
    extendBtn.textContent = '+15 分钟';
    extendBtn.addEventListener('click', () => {
      submitParentAnswer(overlayInputEl.value, 'extend-15');
    });

    const turnOffBtn = doc.createElement('button');
    turnOffBtn.id = 'eyecare-turn-off-btn';
    turnOffBtn.type = 'button';
    turnOffBtn.className = 'eyecare-overlay-btn';
    turnOffBtn.textContent = '关闭定时';
    turnOffBtn.addEventListener('click', () => {
      submitParentAnswer(overlayInputEl.value, 'turn-off');
    });

    appendNode(controlsRow, overlayPromptEl);
    appendNode(controlsRow, overlayInputEl);
    appendNode(controlsRow, extendBtn);
    appendNode(controlsRow, turnOffBtn);
    appendNode(overlayLockEl, controlsRow);

    overlayFeedbackEl = doc.createElement('p');
    overlayFeedbackEl.id = 'eyecare-overlay-feedback';
    overlayFeedbackEl.className = 'eyecare-lock-feedback';
    overlayFeedbackEl.setAttribute('role', 'alert');
    appendNode(overlayLockEl, overlayFeedbackEl);

    appendNode(cardEl, overlayLockEl);
    appendNode(overlayEl, cardEl);

    if (mainHost) {
      appendNode(mainHost, overlayEl);
    }
  }

  const handleDocClick = () => {
    if (popoverOpen) closePopover();
  };
  const handleDocKeydown = (event) => {
    if (event?.key === 'Escape' && popoverOpen) {
      closePopover();
      pillBtn?.focus?.();
    }
  };

  doc?.addEventListener?.('click', handleDocClick);
  doc?.addEventListener?.('keydown', handleDocKeydown);

  tick(now());

  const intervalId =
    autoTick && tickMs > 0
      ? setInterval(() => {
          tick(now());
        }, tickMs)
      : null;
  intervalId?.unref?.();

  function destroy() {
    if (intervalId) clearInterval(intervalId);
    doc?.removeEventListener?.('click', handleDocClick);
    doc?.removeEventListener?.('keydown', handleDocKeydown);
    anchorEl?.remove?.();
    overlayEl?.remove?.();
  }

  return {
    pillBtn,
    popoverEl,
    overlayEl,
    getState,
    getChallenge: () => ({ ...challenge }),
    refreshChallenge,
    setPreset,
    submitParentAnswer,
    completeRestAndReplay,
    openPopover,
    closePopover,
    togglePopover,
    tick,
    destroy,
  };
}
