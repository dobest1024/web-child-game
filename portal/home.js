import {
  categories,
  games,
  gameLink,
  recentGames,
  matchesAudienceFilter,
} from './games.js';
import { illustration } from './art.js';
import { mountPassportSection } from './passport.js';
import { mountInstallPromptButton } from './pwa-register.js';

const VIEW_KEY = 'lpi:view';
const FEATURED_ORDER = [
  'tanke',
  'math-model-lab',
  'buoyancy-lab',
  'gomoku-adventure',
  'melody-maker',
  'shape-counter',
];
const AUDIENCE_OPTIONS = [
  { id: 'all', label: '全部适龄' },
  { id: 'low', label: '🌱 低年级(1-2)' },
  { id: 'high', label: '🚀 中高年级(3-6)' },
  { id: 'twoPlayer', label: '👨‍👩‍👧 亲子双人同屏' },
];

const grid = document.querySelector('#game-grid');
const search = document.querySelector('#search');
const clearSearchBtn = document.querySelector('#clear-search');
const tabsBox = document.querySelector('#category-tabs');
const audienceBox = document.querySelector('#audience-filters');
const featuredBox = document.querySelector('#featured-shelf');
const catalogBar = document.querySelector('#catalog-bar');
const catalogSentinel = document.querySelector('#catalog-sentinel');
const viewButtons = [...document.querySelectorAll('.view-btn')];

const categoryOrder = categories.map((item) => item.name);
const categoryMap = new Map(categories.map((item) => [item.name, item]));
const collapsed = new Set();

let category = '全部游戏';
let audience = 'all';
let view = loadView();

function loadView() {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return saved === 'compact' ? 'compact' : 'card';
  } catch {
    return 'card';
  }
}

function saveView(next) {
  try {
    localStorage.setItem(VIEW_KEY, next);
  } catch {
    // 隐私模式下无法保存，不影响切换
  }
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const seriesKey = (game) => game.series || game.id;
const firstSeen = (list, game) =>
  list.findIndex((item) => seriesKey(item) === seriesKey(game));
const sorted = [...games].sort(
  (a, b) =>
    categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category) ||
    firstSeen(games, a) - firstSeen(games, b),
);

const featuredGames = games
  .filter((game) => game.featured)
  .sort((a, b) => {
    const ai = FEATURED_ORDER.indexOf(a.id);
    const bi = FEATURED_ORDER.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

function matchesQuery(game, query) {
  if (!query) return true;
  return `${game.title} ${game.subtitle} ${game.tags} ${game.category} ${game.series || ''} ${game.note || ''} ${game.label || ''}`
    .toLowerCase()
    .includes(query);
}

function renderTabs() {
  const counts = new Map();
  for (const game of games) {
    counts.set(game.category, (counts.get(game.category) || 0) + 1);
  }
  const allTab = `<button type="button" class="filter" data-category="全部游戏" aria-pressed="true"><span>全部游戏</span><span class="tab-count">${games.length}</span></button>`;
  const zoneTabs = categories
    .map(
      (zone) =>
        `<button type="button" class="filter" data-category="${zone.name}" aria-pressed="false"><span class="tab-icon" aria-hidden="true">${zone.icon}</span><span>${zone.name}</span><span class="tab-count">${counts.get(zone.name) || 0}</span></button>`,
    )
    .join('');
  tabsBox.innerHTML = allTab + zoneTabs;
}

function renderAudienceFilters() {
  if (!audienceBox) return;
  audienceBox.innerHTML = AUDIENCE_OPTIONS.map(
    (opt) =>
      `<button type="button" class="audience-chip${opt.id === audience ? ' active' : ''}" data-audience="${opt.id}" aria-pressed="${String(opt.id === audience)}"><span>${opt.label}</span><span class="audience-count">${games.filter((g) => matchesAudienceFilter(g, opt.id)).length}</span></button>`,
  ).join('');
}

function syncTabs(query = '') {
  const pool = games.filter(
    (game) => matchesAudienceFilter(game, audience) && matchesQuery(game, query),
  );
  const counts = new Map();
  for (const game of pool) {
    counts.set(game.category, (counts.get(game.category) || 0) + 1);
  }
  const buttons = tabsBox.querySelectorAll('.filter');
  buttons.forEach((button) => {
    const tabCat = button.dataset.category;
    const active = tabCat === category;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    const countEl = button.querySelector('.tab-count');
    if (countEl) {
      countEl.textContent =
        tabCat === '全部游戏' ? pool.length : counts.get(tabCat) || 0;
    }
  });
}

function syncAudienceFilters(query = '') {
  if (!audienceBox) return;
  const pool = games.filter(
    (game) =>
      (category === '全部游戏' || game.category === category) &&
      matchesQuery(game, query),
  );
  audienceBox.querySelectorAll('.audience-chip').forEach((button) => {
    const id = button.dataset.audience;
    const active = id === audience;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    const countEl = button.querySelector('.audience-count');
    if (countEl) {
      countEl.textContent = pool.filter((game) =>
        matchesAudienceFilter(game, id),
      ).length;
    }
  });
}

function syncViewButtons() {
  grid.dataset.view = view;
  viewButtons.forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function syncClearButton() {
  clearSearchBtn.hidden = search.value.length === 0;
}

function cardTemplate(game, index) {
  const newBadge = game.isNew ? '<span class="card-new">上新</span>' : '';
  const duoBadge = game.twoPlayer ? '<span class="card-duo">双人</span>' : '';
  const bottomTag = game.series
    ? `<em class="series-tag">${game.series}</em>`
    : `<span class="card-note">${game.note}</span>`;
  return `<a class="game-card" href="${gameLink(game)}" style="--order:${Math.min(index, 7)}" aria-label="开始玩${game.title}"><div class="card-art ${game.color}"><span class="card-label">${game.label}</span>${newBadge}${illustration(game.art)}<span class="card-open" aria-hidden="true">↗</span></div><div class="card-body"><div class="card-title"><h3>${game.title}</h3>${duoBadge}<span class="category-dot ${game.color}" aria-hidden="true"></span></div><p class="card-desc">${game.subtitle}</p><div class="card-bottom">${bottomTag}<span class="play-word">开始玩 <b>→</b></span></div></div></a>`;
}

function compactTemplate(game) {
  const newBadge = game.isNew ? '<span class="compact-new">上新</span>' : '';
  const duoBadge = game.twoPlayer
    ? '<span class="compact-duo">双人</span>'
    : '';
  const seriesBadge = game.series
    ? `<em class="compact-series">${game.series}</em>`
    : '';
  return `<a class="compact-card" href="${gameLink(game)}" aria-label="开始玩${game.title}"><span class="compact-icon ${game.color}">${illustration(game.art)}</span><span class="compact-info"><span class="compact-title-row"><strong>${game.title}</strong>${newBadge}${duoBadge}${seriesBadge}</span><span class="compact-meta">${game.note || game.label}</span></span><span class="compact-arrow" aria-hidden="true">↗</span></a>`;
}

function featuredCardTemplate(game) {
  const zone = categoryMap.get(game.category);
  const newBadge = game.isNew ? '<span class="compact-new">上新</span>' : '';
  return `<a class="featured-card" href="${gameLink(game)}" aria-label="精选推荐：${game.title}"><span class="featured-art ${game.color}">${illustration(game.art)}</span><span class="featured-info"><span class="featured-title-row"><strong>${game.title}</strong>${newBadge}</span><span class="featured-desc">${game.subtitle}</span><span class="featured-foot"><span class="featured-zone">${zone ? `${zone.icon} ${zone.name}` : game.category}</span><span class="featured-go" aria-hidden="true">去玩 →</span></span></span></a>`;
}

function renderFeatured(show) {
  featuredBox.hidden = !show || featuredGames.length === 0;
  if (featuredBox.hidden) return;
  if (!featuredBox.dataset.ready) {
    featuredBox.innerHTML = `<div class="featured-head"><div class="featured-head-title"><h3 id="featured-title"><span aria-hidden="true">✨</span> 精选推荐</h3><p>小岛口碑人气王，第一次来先试试这些</p></div><span class="featured-count">${featuredGames.length} 款精选</span></div><div class="featured-grid">${featuredGames.map(featuredCardTemplate).join('')}</div>`;
    featuredBox.dataset.ready = 'true';
  }
}

function renderRecent() {
  const recent = recentGames();
  const box = document.querySelector('#recent');
  box.hidden = recent.length === 0;
  box.innerHTML = recent.length
    ? `<h3>继续玩</h3><div class="recent-list">${recent
        .map(
          (game) =>
            `<a class="recent-item ${game.color}" href="${gameLink(game)}" aria-label="继续玩${game.title}">${illustration(game.art)}<span>${game.title}</span></a>`,
        )
        .join('')}</div>`
    : '';
}

function scrollToCatalogIfStuck() {
  if (!catalogSentinel) return;
  const rect = catalogSentinel.getBoundingClientRect();
  if (rect.top < 0) {
    catalogSentinel.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}

function render() {
  const query = search.value.trim().toLowerCase();
  const isAllUnfiltered =
    category === '全部游戏' && audience === 'all' && query === '';
  const visible = sorted.filter(
    (game) =>
      (category === '全部游戏' || game.category === category) &&
      matchesAudienceFilter(game, audience) &&
      matchesQuery(game, query),
  );

  renderFeatured(isAllUnfiltered);

  let index = 0;
  const isCompact = view === 'compact';
  grid.innerHTML = categories
    .map((zone) => {
      const items = visible.filter((game) => game.category === zone.name);
      if (!items.length) return '';
      const isCollapsed = isAllUnfiltered && collapsed.has(zone.name);
      const panelId = `panel-${zone.id}`;
      const actions =
        category === '全部游戏'
          ? `<button type="button" class="group-action-btn group-only-btn" data-only-category="${zone.name}">只看本类 →</button>${
              isAllUnfiltered
                ? `<button type="button" class="group-action-btn group-toggle-btn" data-toggle-category="${zone.name}" aria-expanded="${String(!isCollapsed)}" aria-controls="${panelId}">${isCollapsed ? '展开 ▸' : '收起 ▾'}</button>`
                : ''
            }`
          : `<button type="button" class="group-action-btn group-back-btn" data-only-category="全部游戏">← 返回全部</button>`;
      const cardsHtml = isCollapsed
        ? ''
        : items
            .map((game) =>
              isCompact ? compactTemplate(game) : cardTemplate(game, index++),
            )
            .join('');
      return `<section class="game-group${isCollapsed ? ' is-collapsed' : ''}" id="${zone.id}" data-tone="${zone.tone}" aria-label="${zone.name}"><div class="group-heading"><div class="group-heading-main"><span class="group-icon" aria-hidden="true">${zone.icon}</span><div class="group-heading-text"><h3 class="group-title">${zone.name}<span class="group-count">${items.length} 个游戏</span></h3><p>${zone.description}</p></div></div><div class="group-actions">${actions}</div></div><div class="group-grid${isCompact ? ' is-compact' : ''}" id="${panelId}"${isCollapsed ? ' hidden' : ''}>${cardsHtml}</div></section>`;
    })
    .join('');

  document.querySelector('#empty').hidden = visible.length > 0;
  document.querySelector('#result-count').textContent =
    `找到 ${visible.length} 个游戏`;
  document.querySelector('.count-badge').textContent = visible.length;
  syncTabs(query);
  syncAudienceFilters(query);
  syncViewButtons();
  syncClearButton();
}

function selectCategory(nextCategory, { scroll = true } = {}) {
  category = nextCategory;
  render();
  const activeTab = tabsBox.querySelector(
    `.filter[data-category="${CSS.escape(category)}"]`,
  );
  activeTab?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    inline: 'nearest',
    block: 'nearest',
  });
  if (scroll) scrollToCatalogIfStuck();
}

function selectAudience(nextAudience, { scroll = true } = {}) {
  audience = nextAudience;
  render();
  const activeChip = audienceBox?.querySelector(
    `.audience-chip[data-audience="${CSS.escape(audience)}"]`,
  );
  activeChip?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    inline: 'nearest',
    block: 'nearest',
  });
  if (scroll) scrollToCatalogIfStuck();
}

renderTabs();
renderAudienceFilters();
document.querySelector('#total-count').textContent = games.length;

tabsBox.addEventListener('click', (event) => {
  const button = event.target.closest('.filter');
  if (!button) return;
  selectCategory(button.dataset.category);
});

audienceBox?.addEventListener('click', (event) => {
  const button = event.target.closest('.audience-chip');
  if (!button) return;
  selectAudience(button.dataset.audience);
});

viewButtons.forEach((button) =>
  button.addEventListener('click', () => {
    const next = button.dataset.view;
    if (next === view) return;
    view = next;
    saveView(view);
    render();
  }),
);

grid.addEventListener('click', (event) => {
  const toggleBtn = event.target.closest('[data-toggle-category]');
  if (toggleBtn) {
    const name = toggleBtn.dataset.toggleCategory;
    if (collapsed.has(name)) collapsed.delete(name);
    else collapsed.add(name);
    render();
    grid
      .querySelector(`[data-toggle-category="${CSS.escape(name)}"]`)
      ?.focus();
    return;
  }
  const onlyBtn = event.target.closest('[data-only-category]');
  if (onlyBtn) {
    selectCategory(onlyBtn.dataset.onlyCategory);
  }
});

search.addEventListener('input', render);
search.addEventListener('search', render);

clearSearchBtn.addEventListener('click', () => {
  search.value = '';
  render();
  search.focus();
});

document.querySelector('#reset-search').addEventListener('click', () => {
  search.value = '';
  category = '全部游戏';
  audience = 'all';
  render();
  search.focus();
});

document.querySelector('#random-game').addEventListener('click', () => {
  location.href = gameLink(games[Math.floor(Math.random() * games.length)]);
});

document
  .querySelector('a[href="#featured-shelf"]')
  ?.addEventListener('click', () => {
    if (
      category !== '全部游戏' ||
      audience !== 'all' ||
      search.value.trim() !== ''
    ) {
      search.value = '';
      category = '全部游戏';
      audience = 'all';
      render();
    }
  });

if (catalogSentinel && catalogBar && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    ([entry]) => {
      catalogBar.classList.toggle('is-stuck', !entry.isIntersecting);
    },
    { threshold: 0 },
  );
  observer.observe(catalogSentinel);
}

document
  .querySelectorAll('[data-art]')
  .forEach((tile) =>
    tile.insertAdjacentHTML('afterbegin', illustration(tile.dataset.art)),
  );

const passportController = mountPassportSection(
  document.querySelector('#passport-mount'),
  { games, categories, gameLink, illustration },
);
mountInstallPromptButton(document.querySelector('#pwa-install-btn'));

renderRecent();
render();
window.addEventListener('pageshow', () => {
  renderRecent();
  passportController?.refresh();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    renderRecent();
    passportController?.refresh();
  }
});
