import { games, rememberGame } from './games.js';

export function isAppleTouchDevice(nav = globalThis.navigator) {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  const platform = nav.platform || '';
  const touchPoints = Number(nav.maxTouchPoints) || 0;
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    ((/Macintosh/i.test(ua) || platform === 'MacIntel') && touchPoints > 1)
  );
}

export function createFullscreenController({
  doc = document,
  nav = navigator,
  enterBtn,
  exitBtn,
  getFrame = () => null,
}) {
  let isFullscreen = false;
  let exitingByButton = false;
  const isAppleTouch = isAppleTouchDevice(nav);

  function syncFullscreenUI(active) {
    isFullscreen = active;
    doc.documentElement.classList.toggle('is-fullscreen', active);
    doc.body.classList.toggle('is-fullscreen', active);
    if (exitBtn) exitBtn.hidden = !active;
    if (enterBtn) enterBtn.setAttribute('aria-pressed', String(active));
  }

  function focusFrame() {
    const frame = getFrame();
    if (frame && typeof frame.focus === 'function') frame.focus();
  }

  async function enterFullscreen() {
    syncFullscreenUI(true);
    focusFrame();
    if (
      !isAppleTouch &&
      doc.fullscreenEnabled !== false &&
      typeof doc.documentElement.requestFullscreen === 'function' &&
      !doc.fullscreenElement
    ) {
      try {
        await doc.documentElement.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        // Stay smoothly in CSS immersive fullscreen without degrading button text.
      }
      focusFrame();
    }
  }

  async function exitFullscreen() {
    exitingByButton = true;
    syncFullscreenUI(false);
    try {
      if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      }
    } catch {
      // Ignore if native fullscreen was already dismissed.
    } finally {
      exitingByButton = false;
      focusFrame();
    }
  }

  if (enterBtn) {
    enterBtn.addEventListener('click', () => {
      void enterFullscreen();
    });
  }
  if (exitBtn) {
    exitBtn.addEventListener('click', () => {
      void exitFullscreen();
    });
  }

  doc.addEventListener('fullscreenchange', () => {
    // Only explicit clicks on #exit-fullscreen leave immersive fullscreen.
    if (!doc.fullscreenElement && isFullscreen && !exitingByButton) {
      syncFullscreenUI(true);
    }
  });

  const blockFullscreenGesture = (event) => {
    if (isFullscreen) event.preventDefault();
  };
  doc.addEventListener('touchmove', blockFullscreenGesture, { passive: false });
  doc.addEventListener('gesturestart', blockFullscreenGesture, { passive: false });
  doc.addEventListener('gesturechange', blockFullscreenGesture, { passive: false });

  return {
    get isFullscreen() {
      return isFullscreen;
    },
    get isAppleTouch() {
      return isAppleTouch;
    },
    enterFullscreen,
    exitFullscreen,
  };
}

async function initPlayer() {
  const params = new URLSearchParams(location.search);
  const game = games.find((item) => item.id === params.get('game'));
  const status = document.querySelector('#player-status');
  const player = document.querySelector('#player');
  const title = document.querySelector('#game-title');
  const fullscreen = document.querySelector('#fullscreen');
  const exitFullscreenBtn = document.querySelector('#exit-fullscreen');

  function showError(message) {
    status.hidden = false;
    status.classList.add('player-error');
    status.replaceChildren();
    const heading = document.createElement('h2');
    heading.textContent = message;
    const back = document.createElement('a');
    back.href = '/';
    back.className = 'primary-button';
    back.textContent = '回游乐岛看看';
    status.append(heading);
    if (game) {
      const retry = document.createElement('button');
      retry.className = 'primary-button';
      retry.textContent = '再试一次';
      retry.addEventListener('click', () => location.reload());
      status.append(retry);
    }
    status.append(back);
  }

  if (!game) {
    title.textContent = '游戏未找到';
    showError('这个小世界还不存在');
    return;
  }

  title.textContent = game.title;
  document.title = `${game.title} · 小小游乐岛`;
  const source = new URL(game.path, location.origin);
  if (game.id === 'crown' && params.has('room'))
    source.searchParams.set('room', params.get('room'));
  const open = document.querySelector('#open-game');
  open.href = source.href;
  open.hidden = false;
  fullscreen.hidden = false;

  let activeFrame = null;
  createFullscreenController({
    doc: document,
    nav: navigator,
    enterBtn: fullscreen,
    exitBtn: exitFullscreenBtn,
    getFrame: () => activeFrame,
  });

  try {
    const response = await fetch(source, {
      method: 'HEAD',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('unavailable');
    const frame = document.createElement('iframe');
    frame.title = game.title;
    frame.allow = 'autoplay; fullscreen';
    activeFrame = frame;
    const loadTimeout = setTimeout(() => {
      showError('加载有点久，可以重试或单独打开');
    }, 20000);
    frame.addEventListener('load', () => {
      clearTimeout(loadTimeout);
      rememberGame(game.id);
      status.hidden = true;
      frame.focus();
    });
    frame.src = source.href;
    player.append(frame);
  } catch {
    showError('游戏暂时没有打开，稍后再试试吧');
  }
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') {
  void initPlayer();
}
