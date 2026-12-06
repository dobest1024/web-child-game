const GUIDE_STYLE_ID = 'pwa-ios-guide-style';
const GUIDE_MODAL_ID = 'pwa-ios-guide-modal';

let sharedDeferredPrompt = null;
let sharedInstalled = false;
const promptSubscribers = new Set();

export function isSwSupportedOrigin(loc = globalThis.location) {
  if (!loc) return false;
  if (loc.protocol === 'https:') return true;
  if (loc.protocol === 'http:') {
    return (
      loc.hostname === 'localhost' ||
      loc.hostname === '127.0.0.1' ||
      loc.hostname === '[::1]'
    );
  }
  return false;
}

export function isStandaloneDisplay(
  win = globalThis.window,
  nav = globalThis.navigator,
) {
  if (nav?.standalone === true) return true;
  try {
    if (win?.matchMedia?.('(display-mode: standalone)')?.matches) return true;
  } catch {
    // Ignore unsupported matchMedia environments.
  }
  return false;
}

export function isIosSafariInstallable(
  nav = globalThis.navigator,
  win = globalThis.window,
) {
  if (!nav || isStandaloneDisplay(win, nav)) return false;
  const ua = nav.userAgent || '';
  const platform = nav.platform || '';
  const touchPoints = Number(nav.maxTouchPoints) || 0;
  const isAppleTouch =
    /iPhone|iPad|iPod/i.test(ua) ||
    ((/Macintosh/i.test(ua) || platform === 'MacIntel') && touchPoints > 1);
  if (!isAppleTouch) return false;
  // Exclude embedded third-party iOS browsers that lack the system Safari share sheet flow if needed
  if (/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) return false;
  return true;
}

export function registerServiceWorker({
  win = globalThis.window,
  nav = globalThis.navigator,
  loc = globalThis.location,
  swUrl = '/sw.js',
} = {}) {
  if (!win || !nav?.serviceWorker || !isSwSupportedOrigin(loc)) {
    return null;
  }

  const doRegister = () =>
    Promise.resolve(nav.serviceWorker.register(swUrl, { scope: '/' })).catch(
      () => null,
    );

  if (win.document?.readyState === 'complete') {
    return doRegister();
  }

  return new Promise((resolve) => {
    win.addEventListener?.(
      'load',
      () => {
        resolve(doRegister());
      },
      { once: true },
    );
  });
}

function ensureGuideStyles(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  if (doc.getElementById?.(GUIDE_STYLE_ID) || doc.querySelector?.(`#${GUIDE_STYLE_ID}`)) {
    return;
  }
  const styleEl = doc.createElement('style');
  styleEl.id = GUIDE_STYLE_ID;
  styleEl.textContent = `
.pwa-guide-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9800;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(24, 52, 42, 0.42);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.pwa-guide-backdrop[hidden] { display: none !important; }
.pwa-guide-card {
  width: 100%;
  max-width: 400px;
  padding: 22px 22px 18px;
  border-radius: 22px;
  background: #fffefb;
  border: 1px solid #d5e1d1;
  box-shadow: 0 18px 40px rgba(25, 62, 48, 0.2);
  color: #213e34;
}
.pwa-guide-title {
  margin: 0 0 6px;
  font-size: 18px;
  font-weight: 850;
  color: #1d5542;
}
.pwa-guide-lead {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 700;
  color: #3c6953;
}
.pwa-guide-steps {
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: 14px;
  background: #eef4ea;
  border: 1px solid #d7e4d2;
  list-style: none;
  display: grid;
  gap: 8px;
  font-size: 13.5px;
  line-height: 1.55;
}
.pwa-guide-close {
  width: 100%;
  min-height: 42px;
  padding: 9px 16px;
  border-radius: 12px;
  border: 1px solid #22634f;
  background: #22634f;
  color: #fffef5;
  font-size: 14px;
  font-weight: 750;
  cursor: pointer;
}
`;
  const target = doc.head || doc.body || doc.documentElement;
  if (target?.appendChild) target.appendChild(styleEl);
}

function getOrCreateIosGuideModal(doc, onCloseFocusEl) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  const existing =
    doc.getElementById?.(GUIDE_MODAL_ID) ||
    doc.querySelector?.(`#${GUIDE_MODAL_ID}`);
  if (existing) return existing;

  ensureGuideStyles(doc);

  const backdrop = doc.createElement('div');
  backdrop.id = GUIDE_MODAL_ID;
  backdrop.className = 'pwa-guide-backdrop';
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'pwa-ios-guide-title');

  const card = doc.createElement('div');
  card.className = 'pwa-guide-card';
  card.addEventListener?.('click', (event) => {
    event?.stopPropagation?.();
  });

  const title = doc.createElement('h3');
  title.id = 'pwa-ios-guide-title';
  title.className = 'pwa-guide-title';
  title.textContent = '📲 添加到平板桌面';

  const lead = doc.createElement('p');
  lead.className = 'pwa-guide-lead';
  lead.textContent = '点分享按钮 [↑] → 添加到主屏幕';

  const steps = doc.createElement('ol');
  steps.className = 'pwa-guide-steps';

  const step1 = doc.createElement('li');
  step1.textContent = '1. 轻点 Safari 浏览器栏上的「分享按钮 [↑]」';

  const step2 = doc.createElement('li');
  step2.textContent =
    '2. 在弹出菜单中轻点「添加到主屏幕」，再点右上角「添加」即可全屏离线畅玩！';

  steps.appendChild(step1);
  steps.appendChild(step2);

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pwa-guide-close';
  closeBtn.textContent = '知道了';

  const hideModal = () => {
    backdrop.hidden = true;
    onCloseFocusEl?.focus?.();
  };

  closeBtn.addEventListener?.('click', hideModal);
  backdrop.addEventListener?.('click', hideModal);

  card.appendChild(title);
  card.appendChild(lead);
  card.appendChild(steps);
  card.appendChild(closeBtn);
  backdrop.appendChild(card);

  const host = doc.body || doc.documentElement;
  if (host?.appendChild) host.appendChild(backdrop);

  return backdrop;
}

export function mountInstallPromptButton(
  buttonEl,
  {
    doc = globalThis.document,
    win = globalThis.window,
    nav = globalThis.navigator,
  } = {},
) {
  if (!buttonEl) {
    return {
      syncVisibility() {},
      openIosGuide() {},
      closeIosGuide() {},
      destroy() {},
    };
  }

  let localPrompt = win === globalThis.window ? sharedDeferredPrompt : null;
  let installed = win === globalThis.window ? sharedInstalled : false;
  let modalEl = null;

  if (!String(buttonEl.textContent || '').trim()) {
    buttonEl.textContent = '📲 添加到平板桌面';
  }

  function syncVisibility() {
    if (installed || isStandaloneDisplay(win, nav)) {
      buttonEl.hidden = true;
      return;
    }
    const canInstallNative = Boolean(localPrompt);
    const canInstallIos = isIosSafariInstallable(nav, win);
    buttonEl.hidden = !(canInstallNative || canInstallIos);
  }

  function openIosGuide() {
    modalEl = getOrCreateIosGuideModal(doc, buttonEl);
    if (modalEl) modalEl.hidden = false;
    return modalEl;
  }

  function closeIosGuide() {
    if (modalEl) modalEl.hidden = true;
  }

  const onBeforeInstallPrompt = (event) => {
    event?.preventDefault?.();
    localPrompt = event;
    installed = false;
    syncVisibility();
  };

  const onAppInstalled = () => {
    localPrompt = null;
    installed = true;
    closeIosGuide();
    syncVisibility();
  };

  const onKeydown = (event) => {
    if (event?.key === 'Escape' && modalEl && !modalEl.hidden) {
      closeIosGuide();
      buttonEl?.focus?.();
    }
  };

  const onButtonClick = async () => {
    if (localPrompt && typeof localPrompt.prompt === 'function') {
      const promptEvent = localPrompt;
      localPrompt = null;
      if (win === globalThis.window) sharedDeferredPrompt = null;
      try {
        await promptEvent.prompt();
        if (promptEvent.userChoice) {
          const choice = await promptEvent.userChoice;
          if (choice?.outcome === 'accepted') {
            installed = true;
          }
        }
      } catch {
        // Ignore dismissed prompt errors.
      }
      syncVisibility();
      return;
    }

    if (isIosSafariInstallable(nav, win)) {
      openIosGuide();
    }
  };

  buttonEl.addEventListener?.('click', onButtonClick);
  doc?.addEventListener?.('keydown', onKeydown);

  let unsubShared = null;
  if (win === globalThis.window) {
    const sub = () => {
      localPrompt = sharedDeferredPrompt;
      installed = sharedInstalled;
      syncVisibility();
    };
    promptSubscribers.add(sub);
    unsubShared = () => promptSubscribers.delete(sub);
  } else if (win) {
    win.addEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
    win.addEventListener?.('appinstalled', onAppInstalled);
  }

  syncVisibility();

  return {
    syncVisibility,
    openIosGuide,
    closeIosGuide,
    get modalEl() {
      return modalEl;
    },
    destroy() {
      unsubShared?.();
      win?.removeEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
      win?.removeEventListener?.('appinstalled', onAppInstalled);
      doc?.removeEventListener?.('keydown', onKeydown);
    },
  };
}

if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    sharedDeferredPrompt = event;
    sharedInstalled = false;
    promptSubscribers.forEach((fn) => fn());
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    sharedInstalled = true;
    promptSubscribers.forEach((fn) => fn());
  });

  void registerServiceWorker();
}
