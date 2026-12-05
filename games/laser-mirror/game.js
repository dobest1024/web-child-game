// 彩虹光学实验室 (laser-mirror) - 深靛蓝 2D 光线追踪 Canvas 舞台与互动实验控制器
import {
  BENCH_WIDTH,
  BENCH_HEIGHT,
  COLOR_INFO,
  SPECTRUM_COLORS,
  clamp,
  normalizeAngle,
  getSegmentEndpoints,
  getPrismVertices,
  traceOptics,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from './levels.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:laser-mirror';
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const $ = (sel) => document.querySelector(sel);

const dom = {
  totalStars: $('#total-stars'),
  muteBtn: $('#mute-btn'),
  chapterStrip: $('#chapter-strip'),
  levelStrip: $('#level-strip'),
  questionText: $('#question-text'),
  speakBtn: $('#speak-btn'),
  levelTag: $('#level-tag'),
  canvas: $('#stage-canvas'),
  protractorBtn: $('#protractor-btn'),
  phenomenonBadge: $('#phenomenon-badge'),
  targetBadge: $('#target-badge'),
  ctrlPieces: $('#ctrl-pieces'),
  selectedPieceTag: $('#selected-piece-tag'),
  pieceList: $('#piece-list'),
  ctrlTransform: $('#ctrl-transform'),
  angleBlock: $('#angle-control-block'),
  angleVal: $('#angle-val'),
  angleSlider: $('#angle-slider'),
  rotDec15: $('#rot-dec-15'),
  rotDec5: $('#rot-dec-5'),
  rotInc5: $('#rot-inc-5'),
  rotInc15: $('#rot-inc-15'),
  moveLeft: $('#move-left'),
  moveUp: $('#move-up'),
  moveDown: $('#move-down'),
  moveRight: $('#move-right'),
  ctrlTargetPreview: $('#ctrl-target-preview'),
  mixFormulaVal: $('#mix-formula-val'),
  targetCards: $('#target-cards'),
  ctrlSandbox: $('#ctrl-sandbox'),
  sbDeleteBtn: $('#sb-delete-btn'),
  sbBeamToggle: $('#sb-beam-toggle'),
  sbColorStrip: $('#sb-color-strip'),
  ctrlChoice: $('#ctrl-choice'),
  choiceList: $('#choice-list'),
  submitBtn: $('#submit-btn'),
  helperRow: $('.helper-row'),
  hintBtn: $('#hint-btn'),
  resetBtn: $('#reset-btn'),
  feedbackBox: $('#feedback-box'),
  scienceCard: $('#science-card'),
  scienceTitle: $('#science-title'),
  scienceBody: $('#science-body'),
  scienceFormula: $('#science-formula'),
  nextBtn: $('#next-btn'),
};

const ctx = dom.canvas.getContext('2d');
const reducedMotionQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

const state = {
  isSandbox: false,
  currentChapter: 1,
  currentLevelIndex: 0,
  progress: {},
  showProtractor: true,
  selectedId: null,
  wrongAttempts: 0,
  hintsUsed: 0,
  solvedCurrent: false,
  sandboxPresetIndex: 0,
  sandboxSeq: 1,
  // 当前实验台可变状态
  sources: [],
  walls: [],
  sensors: [],
  fixedElements: [],
  elements: [],
  selectedChoice: '',
  lastTrace: null,
  prevSatisfiedMap: {},
  prevDispersionCount: 0,
  // 指针交互状态
  dragMode: null, // 'move' | 'rotate'
  dragOffsetX: 0,
  dragOffsetY: 0,
  lastTickSoundAt: 0,
  animTime: 0,
  sparkles: [],
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    state.progress = sanitizeProgress(raw, LEVELS.length);
  } catch {
    state.progress = {};
  }
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch {
    // 忽略隐私模式存储限制
  }
}

function getCurrentLevel() {
  return state.isSandbox ? SANDBOX_MODE : LEVELS[state.currentLevelIndex];
}

function getSelectedElement() {
  return state.elements.find((el) => el.id === state.selectedId) || null;
}

function getElementIcon(el) {
  if (el.type === 'mirror') return '🪞';
  if (el.type === 'convexLens') return '🔍';
  if (el.type === 'concaveLens') return '👓';
  if (el.type === 'prism') return '🔺';
  if (el.type === 'filter') {
    if (el.filterColor === 'red') return '🔴';
    if (el.filterColor === 'green') return '🟢';
    return '🔵';
  }
  return '✨';
}

function updateTotalStars() {
  const total = Object.values(state.progress).reduce((sum, s) => sum + s, 0);
  dom.totalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
}

function setFeedback(text, kind = '') {
  dom.feedbackBox.textContent = text;
  dom.feedbackBox.className = 'feedback-box' + (kind ? ` ${kind}` : '');
}

function renderChapterStrip() {
  dom.chapterStrip.innerHTML = '';
  for (const chap of CHAPTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chap-btn' + (!state.isSandbox && state.currentChapter === chap.id ? ' active' : '');
    btn.style.setProperty('--cc', chap.color);
    btn.textContent = `${chap.icon} ${chap.name}`;
    btn.addEventListener('click', () => {
      sound.playClick();
      const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
      if (firstIdx >= 0) loadLevel(firstIdx, true);
    });
    dom.chapterStrip.appendChild(btn);
  }

  const sbBtn = document.createElement('button');
  sbBtn.type = 'button';
  sbBtn.className = 'chap-btn sandbox-tab' + (state.isSandbox ? ' active' : '');
  sbBtn.textContent = '🧪 自由实验台';
  sbBtn.addEventListener('click', () => {
    sound.playClick();
    loadSandbox(state.sandboxPresetIndex, true);
  });
  dom.chapterStrip.appendChild(sbBtn);
}

function renderLevelStrip() {
  dom.levelStrip.innerHTML = '';
  if (state.isSandbox) {
    SANDBOX_MODE.presets.forEach((preset, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sandbox-preset-btn';
      if (idx === state.sandboxPresetIndex) {
        btn.style.borderColor = '#fde047';
        btn.style.background = 'rgba(245, 158, 11, 0.34)';
      }
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        sound.playClick();
        loadSandbox(idx, false);
      });
      dom.levelStrip.appendChild(btn);
    });
    return;
  }

  const chapLevels = LEVELS.filter((lv) => lv.chapter === state.currentChapter);
  for (const lv of chapLevels) {
    const idx = LEVELS.findIndex((item) => item.id === lv.id);
    const stars = state.progress[lv.id] || 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lv-pill' + (idx === state.currentLevelIndex ? ' active' : '');
    btn.innerHTML = `
      <span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span>
      <span class="lv-stars">${stars ? '⭐'.repeat(stars) : '☆☆☆'}</span>
    `;
    btn.addEventListener('click', () => {
      sound.playClick();
      loadLevel(idx, false);
    });
    dom.levelStrip.appendChild(btn);
  }
}

function renderPieceList() {
  dom.pieceList.innerHTML = '';
  if (state.elements.length === 0) {
    dom.selectedPieceTag.textContent = '无元件';
    const empty = document.createElement('span');
    empty.className = 'shortcut-tip';
    empty.textContent = '点击下方器材箱添加光学元件';
    dom.pieceList.appendChild(empty);
    return;
  }

  const sel = getSelectedElement();
  dom.selectedPieceTag.textContent = sel ? `${getElementIcon(sel)} ${sel.label || sel.id}` : '未选中';

  for (const el of state.elements) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'piece-chip' + (el.id === state.selectedId ? ' active' : '');
    btn.textContent = `${getElementIcon(el)} ${el.label || el.id}`;
    btn.addEventListener('click', () => {
      sound.playClick();
      selectElement(el.id);
    });
    dom.pieceList.appendChild(btn);
  }
}

function syncTransformControls() {
  const sel = getSelectedElement();
  if (!sel) {
    dom.ctrlTransform.hidden = true;
    return;
  }
  dom.ctrlTransform.hidden = false;
  dom.selectedPieceTag.textContent = `${getElementIcon(sel)} ${sel.label || sel.id}`;

  const canRotate = Boolean(sel.rotatable);
  dom.angleBlock.hidden = !canRotate;
  if (canRotate) {
    const deg = Math.round(normalizeAngle(sel.angleDeg ?? 0));
    dom.angleVal.textContent = `${deg}°`;
    dom.angleSlider.value = String(deg);
  }
}

function renderChoices(level) {
  if (!level.choices || level.choices.length === 0 || state.isSandbox) {
    dom.ctrlChoice.hidden = true;
    dom.choiceList.innerHTML = '';
    return;
  }
  dom.ctrlChoice.hidden = false;
  dom.choiceList.innerHTML = '';

  for (const ch of level.choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-btn' + (state.selectedChoice === ch.id ? ' active' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.selectedChoice === ch.id));
    btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
    btn.addEventListener('click', () => {
      sound.playClick();
      state.selectedChoice = ch.id;
      renderChoices(level);
    });
    dom.choiceList.appendChild(btn);
  }
}

function renderSandboxControls() {
  dom.ctrlSandbox.hidden = !state.isSandbox;
  dom.submitBtn.hidden = state.isSandbox;
  dom.hintBtn.hidden = state.isSandbox;
  dom.helperRow.classList.toggle('single', state.isSandbox);

  if (!state.isSandbox) return;
  const primary = state.sources[0];
  if (primary) {
    const isParallel = (primary.beamCount || 1) > 1;
    dom.sbBeamToggle.textContent = isParallel ? '⚡ 切单激光' : '⚡ 切5束平行光';
    dom.sbColorStrip.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.srcColor === primary.color);
    });
  }
}

function updateLiveTelemetry(trace) {
  // 1. 阶段光学现象徽章（严格区分反射、折射、色散、滤色）
  const { reflectionCount, refractionCount, dispersionCount, filterCount } = trace.stats;
  const tags = [];
  if (reflectionCount > 0) tags.push(`🪞 反射 ${reflectionCount}`);
  if (dispersionCount > 0) tags.push('🌈 折射色散');
  else if (refractionCount > 0) tags.push(`🔍 折射 ${refractionCount}`);
  if (filterCount > 0) tags.push(`🎨 滤色 ${filterCount}`);
  dom.phenomenonBadge.textContent = tags.length > 0 ? tags.join(' · ') : '📏 光沿直线传播';

  // 2. 目标达成计数徽章
  const sensors = state.sensors;
  let metCount = 0;
  for (const s of sensors) {
    if (trace.sensorStates[s.id]?.satisfied) metCount += 1;
  }
  dom.targetBadge.textContent = `🎯 目标 ${metCount} / ${sensors.length}`;
  dom.targetBadge.classList.toggle('ok', sensors.length > 0 && metCount === sensors.length);

  // 3. 右侧实时目标 & RGB 混光监测卡片
  dom.targetCards.innerHTML = '';
  let formulaBanner = '等待光束命中';

  for (const s of sensors) {
    const st = trace.sensorStates[s.id];
    if (!st) continue;
    const row = document.createElement('div');
    row.className = 'target-row' + (st.satisfied ? ' met' : '');

    const targetInfo = COLOR_INFO[s.requiredColor] || COLOR_INFO.white;
    const curInfo = st.mixedColor;

    if (s.kind === 'spectrum') {
      const dotsHtml = SPECTRUM_COLORS.map((c) => {
        const lit = st.hitSpectrumColors.has(c.key);
        return `<span class="spec-dot${lit ? ' lit' : ''}" style="background:${c.hex};color:${c.hex}" title="${c.name}"></span>`;
      }).join('');
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '🌈'} ${s.label}</span>
        <span class="spec-dots">${dotsHtml}</span>
        <span class="swatch-pair">${st.spectrumCount}/7 色</span>
      `;
      formulaBanner = st.spectrumCount > 0 ? `已捕获 ${st.spectrumCount} / 7 色光谱` : '白光经三棱镜色散';
    } else if (s.kind === 'sunflower') {
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '🌻' : '🌱'} ${s.label}</span>
        <span class="swatch-pair">聚焦光线 ${st.lensHitCount} / ${s.minRays || 3} 束</span>
      `;
      formulaBanner = st.lensHitCount >= (s.minRays || 3) ? '凸透镜实焦点已聚焦！' : `需会聚 ≥ ${s.minRays || 3} 束光`;
    } else if (s.kind === 'screen') {
      const [r, g, b] = st.receivedRGB;
      const rgbHtml = `
        <span class="rgb-dots">
          <span class="rgb-dot${r ? ' on-r' : ''}">R</span>
          <span class="rgb-dot${g ? ' on-g' : ''}">G</span>
          <span class="rgb-dot${b ? ' on-b' : ''}">B</span>
        </span>
      `;
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '🎯'} ${s.label}</span>
        ${rgbHtml}
        <span class="swatch-pair">
          <span class="color-swatch" style="background:${curInfo.hex}"></span>
          <span>${curInfo.name}</span>
        </span>
      `;
      if (st.hitCount > 0) formulaBanner = curInfo.formula;
    } else {
      row.innerHTML = `
        <span class="target-name">${st.satisfied ? '✅' : '💎'} ${s.label}</span>
        <span class="swatch-pair">
          <span>目标</span>
          <span class="color-swatch" style="background:${targetInfo.hex}"></span>
          <span>当前：${curInfo.name}</span>
        </span>
      `;
      if (st.hitCount > 0) formulaBanner = `${curInfo.name}已照亮`;
    }
    dom.targetCards.appendChild(row);
  }
  dom.mixFormulaVal.textContent = formulaBanner;
}

function recomputeAndSync(triggerCues = true) {
  const allElements = [...state.fixedElements, ...state.elements];
  const trace = traceOptics({
    sources: state.sources,
    walls: state.walls,
    sensors: state.sensors,
    elements: allElements,
  });
  state.lastTrace = trace;
  updateLiveTelemetry(trace);

  if (triggerCues) {
    // 检测传感器新点亮音效与庆祝粒子
    for (const s of state.sensors) {
      const wasOk = Boolean(state.prevSatisfiedMap[s.id]);
      const nowOk = Boolean(trace.sensorStates[s.id]?.satisfied);
      if (nowOk && !wasOk) {
        sound.playBeamLock();
        spawnSparkles(s.x, s.y, COLOR_INFO[s.requiredColor]?.hex || '#facc15', 14);
      }
      state.prevSatisfiedMap[s.id] = nowOk;
    }
    // 检测三棱镜首次出现七彩色散音效
    if (trace.stats.dispersionCount > 0 && state.prevDispersionCount === 0) {
      sound.playPrismShimmer();
    }
    state.prevDispersionCount = trace.stats.dispersionCount;
  } else {
    state.prevSatisfiedMap = {};
    for (const s of state.sensors) {
      state.prevSatisfiedMap[s.id] = Boolean(trace.sensorStates[s.id]?.satisfied);
    }
    state.prevDispersionCount = trace.stats.dispersionCount;
  }
}

function spawnSparkles(x, y, hex = '#fde047', count = 14) {
  if (reducedMotionQuery && reducedMotionQuery.matches) return;
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const spd = 1.1 + Math.random() * 2.2;
    state.sparkles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 1,
      hex,
      size: 2 + Math.random() * 2.5,
    });
  }
}

function selectElement(id) {
  state.selectedId = id;
  renderPieceList();
  syncTransformControls();
}

function selectNextPiece(dir = 1) {
  if (state.elements.length === 0) return;
  const idx = state.elements.findIndex((el) => el.id === state.selectedId);
  const next = idx < 0 ? 0 : (idx + dir + state.elements.length) % state.elements.length;
  selectElement(state.elements[next].id);
  sound.playClick();
}

function rotateSelected(deltaDeg) {
  const sel = getSelectedElement();
  if (!sel || !sel.rotatable) return;
  sel.angleDeg = Math.round(normalizeAngle((sel.angleDeg ?? 0) + deltaDeg));
  playMoveAudio(sel);
  syncTransformControls();
  recomputeAndSync(true);
}

function setSelectedAngle(deg) {
  const sel = getSelectedElement();
  if (!sel || !sel.rotatable) return;
  sel.angleDeg = Math.round(normalizeAngle(deg));
  playMoveAudio(sel);
  syncTransformControls();
  recomputeAndSync(true);
}

function moveSelected(dx, dy) {
  const sel = getSelectedElement();
  if (!sel || !sel.movable) return;
  sel.x = clamp(Math.round(sel.x + dx), 36, BENCH_WIDTH - 36);
  sel.y = clamp(Math.round(sel.y + dy), 32, BENCH_HEIGHT - 32);
  playMoveAudio(sel);
  recomputeAndSync(true);
}

function playMoveAudio(el) {
  const now = Date.now();
  if (now - state.lastTickSoundAt < 90) return;
  state.lastTickSoundAt = now;
  if (el.type === 'mirror') sound.playMirrorClick();
  else sound.playLensChime();
}

function loadLevel(index, speakIntro = false) {
  state.isSandbox = false;
  state.currentLevelIndex = clamp(index, 0, LEVELS.length - 1);
  const level = LEVELS[state.currentLevelIndex];
  state.currentChapter = level.chapter;
  state.wrongAttempts = 0;
  state.hintsUsed = 0;
  state.solvedCurrent = false;

  state.sources = deepClone(level.sources || []);
  state.walls = deepClone(level.walls || []);
  state.sensors = deepClone(level.sensors || []);
  state.fixedElements = deepClone(level.fixedElements || []);
  state.elements = deepClone(level.initialState.elements || []);
  state.selectedChoice = level.initialState.selectedChoice || '';
  state.selectedId = state.elements[0]?.id || null;

  dom.questionText.textContent = level.question;
  dom.levelTag.textContent = `第 ${level.id} / ${LEVELS.length} 关`;
  dom.levelTag.classList.remove('sandbox');
  dom.scienceCard.hidden = true;

  // 第一、二篇章默认打开法线/焦点辅助尺，第三篇章混光默认简洁视野（随时可切换）
  state.showProtractor = level.chapter !== 3;
  dom.protractorBtn.classList.toggle('active', state.showProtractor);
  dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));

  renderChapterStrip();
  renderLevelStrip();
  renderPieceList();
  syncTransformControls();
  renderChoices(level);
  renderSandboxControls();
  recomputeAndSync(false);

  setFeedback('拖动光学元件位置或转动旋转手柄，点击下方“验证实验结果”检验你的光路！');

  if (speakIntro) {
    sound.speak(`chapter_${level.chapter}`);
  }
}

function loadSandbox(presetIndex = 0, speakIntro = false) {
  state.isSandbox = true;
  state.sandboxPresetIndex = clamp(presetIndex, 0, SANDBOX_MODE.presets.length - 1);
  const preset = SANDBOX_MODE.presets[state.sandboxPresetIndex];
  state.wrongAttempts = 0;
  state.hintsUsed = 0;
  state.solvedCurrent = false;

  state.sources = deepClone(preset.state.sources || []);
  state.walls = deepClone(preset.state.walls || []);
  state.sensors = deepClone(preset.state.sensors || []);
  state.fixedElements = [];
  state.elements = deepClone(preset.state.elements || []);
  state.selectedChoice = '';
  state.selectedId = state.elements[0]?.id || null;

  if (typeof preset.showProtractor === 'boolean') {
    state.showProtractor = preset.showProtractor;
    dom.protractorBtn.classList.toggle('active', state.showProtractor);
    dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));
  }

  dom.questionText.textContent = SANDBOX_MODE.question;
  dom.levelTag.textContent = '🧪 自由实验台';
  dom.levelTag.classList.add('sandbox');
  dom.scienceCard.hidden = true;

  renderChapterStrip();
  renderLevelStrip();
  renderPieceList();
  syncTransformControls();
  renderChoices(SANDBOX_MODE);
  renderSandboxControls();
  recomputeAndSync(false);

  setFeedback(preset.tip || '自由添加、移动或旋转光学元件，尽情做光学实验吧！', 'ok');
  if (speakIntro) {
    sound.speak('sandbox');
  }
}

function addSandboxElement(kind) {
  if (!state.isSandbox) return;
  if (state.elements.length >= 10) {
    setFeedback('实验台最多同时摆放 10 个光学元件，先删掉一个再添加吧！', 'warn');
    return;
  }
  const n = state.sandboxSeq++;
  const offsetX = 240 + ((n * 37) % 180);
  const offsetY = 120 + ((n * 43) % 140);
  let item = null;

  if (kind === 'mirror') {
    item = { id: `sb_add_${n}`, type: 'mirror', x: offsetX, y: offsetY, angleDeg: 45, length: 76, movable: true, rotatable: true, label: `平面镜 ${n}` };
  } else if (kind === 'convexLens') {
    item = { id: `sb_add_${n}`, type: 'convexLens', x: offsetX, y: offsetY, angleDeg: 90, height: 114, focalLength: 145, movable: true, rotatable: true, label: `凸透镜 ${n}` };
  } else if (kind === 'concaveLens') {
    item = { id: `sb_add_${n}`, type: 'concaveLens', x: offsetX, y: offsetY, angleDeg: 90, height: 110, focalLength: 105, movable: true, rotatable: true, label: `凹透镜 ${n}` };
  } else if (kind === 'prism') {
    item = { id: `sb_add_${n}`, type: 'prism', x: offsetX, y: offsetY, angleDeg: 0, radius: 42, movable: true, rotatable: true, label: `三棱镜 ${n}` };
  } else if (kind.startsWith('filter-')) {
    const c = kind.split('-')[1];
    const cName = c === 'red' ? '红' : c === 'green' ? '绿' : '蓝';
    item = { id: `sb_add_${n}`, type: 'filter', filterColor: c, x: offsetX, y: offsetY, angleDeg: 90, length: 74, movable: true, rotatable: true, label: `${cName}滤色片` };
  }
  if (!item) return;

  state.elements.push(item);
  sound.playLensChime();
  selectElement(item.id);
  recomputeAndSync(true);
}

function deleteSelectedSandboxElement() {
  if (!state.isSandbox || !state.selectedId) return;
  const idx = state.elements.findIndex((el) => el.id === state.selectedId);
  if (idx < 0) return;
  state.elements.splice(idx, 1);
  state.selectedId = state.elements[0]?.id || null;
  sound.playClick();
  renderPieceList();
  syncTransformControls();
  recomputeAndSync(false);
}

function handleValidate() {
  if (state.isSandbox) return;
  const level = LEVELS[state.currentLevelIndex];
  const res = evaluateMission({
    elements: state.elements,
    selectedChoice: state.selectedChoice,
  }, level);

  if (!res.passed) {
    state.wrongAttempts += 1;
    sound.playWrong();
    setFeedback(res.feedback, 'err');
    sound.speak('wrong');
    return;
  }

  state.solvedCurrent = true;
  const stars = calculateStars(state.wrongAttempts, state.hintsUsed);
  const prev = state.progress[level.id] || 0;
  if (stars > prev) {
    state.progress[level.id] = stars;
    saveProgress();
  }
  updateTotalStars();
  renderLevelStrip();

  sound.playWin();
  for (const s of state.sensors) {
    spawnSparkles(s.x, s.y, '#fde047', 22);
  }
  setFeedback(`${res.feedback} 获得 ${'⭐'.repeat(stars)}！`, 'ok');

  dom.scienceTitle.textContent = level.scienceCard.title;
  dom.scienceBody.textContent = level.scienceCard.body;
  dom.scienceFormula.textContent = level.scienceCard.formula;
  dom.nextBtn.textContent = state.currentLevelIndex < LEVELS.length - 1 ? '下一关 ➔' : '🎉 去自由光学实验台 ➔';
  dom.scienceCard.hidden = false;

  // 播报对应主题的科学语音
  if (level.chapter === 1) sound.speak('reflection');
  else if (level.id === 5) sound.speak('convex_focus');
  else if (level.id === 6) sound.speak('concave_diverge');
  else if (level.id === 7 || level.id === 8) sound.speak('prism_rainbow');
  else if (level.chapter === 3) sound.speak('rgb_mix');
  else sound.speak('win');
}

// =========================================================================
// Canvas 坐标与指针命中逻辑（支持桌面鼠标 & 移动端触摸）
// =========================================================================
function getCanvasCoords(ev) {
  const rect = dom.canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * BENCH_WIDTH,
    y: ((ev.clientY - rect.top) / rect.height) * BENCH_HEIGHT,
  };
}

function getRotateHandlePos(el) {
  if (!el || !el.rotatable) return null;
  if (el.type === 'prism') {
    const rad = (normalizeAngle(el.angleDeg ?? 0) - 90) * DEG2RAD;
    const dist = (el.radius ?? 42) + 22;
    return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
  }
  if (el.type === 'convexLens' || el.type === 'concaveLens' || el.type === 'filter') {
    // 透镜与滤色片的旋转手柄放在上端，避免与底部中文标签重叠
    const rad = (normalizeAngle(el.angleDeg ?? 90) + 180) * DEG2RAD;
    const dist = ((el.length ?? el.height ?? 76) / 2) + 16;
    return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
  }
  const rad = normalizeAngle(el.angleDeg ?? 45) * DEG2RAD;
  const dist = ((el.length ?? el.height ?? 76) / 2) + 18;
  return { x: el.x + Math.cos(rad) * dist, y: el.y + Math.sin(rad) * dist };
}

function findHitElement(pt) {
  // 优先检测当前选中元件的旋转手柄
  const sel = getSelectedElement();
  if (sel && sel.rotatable) {
    const handle = getRotateHandlePos(sel);
    if (handle && Math.hypot(pt.x - handle.x, pt.y - handle.y) <= 20) {
      return { element: sel, mode: 'rotate' };
    }
  }

  // 从后往前检测元件本体
  let best = null;
  let bestDist = Infinity;
  for (let i = state.elements.length - 1; i >= 0; i--) {
    const el = state.elements[i];
    if (!el.movable && !el.rotatable) continue;
    let d = Math.hypot(pt.x - el.x, pt.y - el.y);
    if (el.type === 'mirror' || el.type === 'convexLens' || el.type === 'concaveLens' || el.type === 'filter') {
      const seg = getSegmentEndpoints(el);
      d = distPointToSegment(pt.x, pt.y, seg.ax, seg.ay, seg.bx, seg.by);
    }
    const threshold = el.type === 'prism' ? (el.radius ?? 42) + 8 : 26;
    if (d <= threshold && d < bestDist) {
      bestDist = d;
      best = el;
    }
  }
  if (best) {
    return { element: best, mode: best.movable ? 'move' : 'rotate' };
  }
  return null;
}

function distPointToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

dom.canvas.addEventListener('pointerdown', (ev) => {
  const pt = getCanvasCoords(ev);
  const hit = findHitElement(pt);
  if (!hit) return;
  ev.preventDefault();
  dom.canvas.focus({ preventScroll: true });
  dom.canvas.setPointerCapture(ev.pointerId);
  dom.canvas.classList.add('dragging');

  selectElement(hit.element.id);
  state.dragMode = hit.mode;
  state.dragOffsetX = hit.element.x - pt.x;
  state.dragOffsetY = hit.element.y - pt.y;
  playMoveAudio(hit.element);
});

dom.canvas.addEventListener('pointermove', (ev) => {
  if (!state.dragMode) return;
  const sel = getSelectedElement();
  if (!sel) return;
  ev.preventDefault();
  const pt = getCanvasCoords(ev);

  if (state.dragMode === 'move' && sel.movable) {
    sel.x = clamp(Math.round(pt.x + state.dragOffsetX), 36, BENCH_WIDTH - 36);
    sel.y = clamp(Math.round(pt.y + state.dragOffsetY), 32, BENCH_HEIGHT - 32);
    recomputeAndSync(true);
  } else if (state.dragMode === 'rotate' && sel.rotatable) {
    let rawDeg = Math.atan2(pt.y - sel.y, pt.x - sel.x) * RAD2DEG;
    if (sel.type === 'prism') rawDeg += 90;
    else if (sel.type === 'convexLens' || sel.type === 'concaveLens' || sel.type === 'filter') rawDeg += 180;
    const norm = normalizeAngle(rawDeg);
    // 接近 15° 整数倍时轻度吸附，方便小朋友对准标准角，同时保留自由角精细调节
    const nearest15 = Math.round(norm / 15) * 15;
    const snapped = Math.abs(norm - nearest15) <= 2.2 ? normalizeAngle(nearest15) : Math.round(norm);
    if (snapped !== sel.angleDeg) {
      sel.angleDeg = snapped;
      playMoveAudio(sel);
      syncTransformControls();
      recomputeAndSync(true);
    }
  }
});

function endPointerDrag(ev) {
  if (!state.dragMode) return;
  state.dragMode = null;
  dom.canvas.classList.remove('dragging');
  try {
    dom.canvas.releasePointerCapture(ev.pointerId);
  } catch {
    // 忽略未捕获的指针
  }
}

dom.canvas.addEventListener('pointerup', endPointerDrag);
dom.canvas.addEventListener('pointercancel', endPointerDrag);

// =========================================================================
// 60fps 深靛蓝光学实验台 Canvas 渲染器
// =========================================================================
function syncCanvasDPR() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(BENCH_WIDTH * dpr);
  const h = Math.round(BENCH_HEIGHT * dpr);
  if (dom.canvas.width !== w || dom.canvas.height !== h) {
    dom.canvas.width = w;
    dom.canvas.height = h;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawOpticalBenchBackground() {
  const bg = ctx.createRadialGradient(BENCH_WIDTH * 0.45, BENCH_HEIGHT * 0.4, 30, BENCH_WIDTH * 0.5, BENCH_HEIGHT * 0.5, 420);
  bg.addColorStop(0, '#121d46');
  bg.addColorStop(0.55, '#0b1230');
  bg.addColorStop(1, '#060a1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, BENCH_WIDTH, BENCH_HEIGHT);

  // 精密光学面包板螺孔点阵
  ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
  for (let gx = 20; gx < BENCH_WIDTH; gx += 20) {
    for (let gy = 20; gy < BENCH_HEIGHT; gy += 20) {
      ctx.beginPath();
      ctx.arc(gx, gy, (gx % 100 === 0 && gy % 100 === 0) ? 1.5 : 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 淡蓝色辅助刻度线
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 80; gx < BENCH_WIDTH; gx += 80) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, BENCH_HEIGHT);
  }
  for (let gy = 80; gy < BENCH_HEIGHT; gy += 80) {
    ctx.moveTo(0, gy);
    ctx.lineTo(BENCH_WIDTH, gy);
  }
  ctx.stroke();
}

function drawWalls() {
  for (const w of state.walls) {
    ctx.save();
    const grad = ctx.createLinearGradient(w.x, w.y, w.x + w.w, w.y + w.h);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, w.x, w.y, w.w, w.h, 6);
    ctx.fill();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 警示斜纹表示不透明挡板
    ctx.clip();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.08)';
    ctx.lineWidth = 3;
    for (let d = -w.h; d < w.w + w.h; d += 12) {
      ctx.beginPath();
      ctx.moveTo(w.x + d, w.y);
      ctx.lineTo(w.x + d - w.h, w.y + w.h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBeams(trace) {
  const isReduced = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  // 凹透镜虚焦点反向延长虚线
  if (state.showProtractor && trace.virtualRays.length > 0) {
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.4;
    for (const vr of trace.virtualRays) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
      ctx.beginPath();
      ctx.moveTo(vr.x1, vr.y1);
      ctx.lineTo(vr.x2, vr.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 使用 lighter 加色混合模式渲染激光束——红+绿交叉自动发黄，红+绿+蓝自动发纯白！
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';

  for (const seg of trace.segments) {
    const hex = seg.hex || '#ffffff';
    const isSpec = Boolean(seg.spectrumColor);
    const outerW = seg.isInternal ? 4.5 : (isSpec ? 7.5 : 12);
    const midW = seg.isInternal ? 2.2 : (isSpec ? 3.2 : 4.6);
    const coreW = seg.isInternal ? 1.0 : (isSpec ? 1.3 : 1.8);

    // 外层光晕
    ctx.strokeStyle = hexToRgba(hex, seg.isInternal ? 0.25 : 0.24);
    ctx.lineWidth = outerW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // 主光束
    ctx.strokeStyle = hexToRgba(hex, seg.isInternal ? 0.65 : 0.9);
    ctx.lineWidth = midW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // 高亮中心纤芯
    ctx.strokeStyle = seg.colorKey === 'white' ? 'rgba(255,255,255,0.95)' : hexToRgba(hex, 0.72);
    ctx.lineWidth = coreW;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();

    // 动态光子脉冲点
    if (!isReduced && !seg.isInternal) {
      const len = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
      if (len > 30) {
        const step = 64;
        const phase = (state.animTime * 95) % step;
        for (let d = phase; d < len - 6; d += step) {
          const px = seg.x1 + ((seg.x2 - seg.x1) * d) / len;
          const py = seg.y1 + ((seg.y2 - seg.y1) * d) / len;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
          ctx.beginPath();
          ctx.arc(px, py, isSpec ? 1.5 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}

function drawSources() {
  for (const src of state.sources) {
    const rad = normalizeAngle(src.angleDeg ?? 0) * DEG2RAD;
    const info = COLOR_INFO[src.color] || COLOR_INFO.white;
    const isParallel = (src.beamCount || 1) > 1;
    const bodyH = isParallel ? Math.max(46, (src.beamCount - 1) * (src.beamSpacing || 18) + 22) : 30;

    ctx.save();
    ctx.translate(src.x, src.y);
    ctx.rotate(rad);

    // 发射器金属外壳
    const grad = ctx.createLinearGradient(-28, -bodyH / 2, 6, bodyH / 2);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    roundRectPath(ctx, -30, -bodyH / 2, 34, bodyH, 7);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 色环与发光出射孔
    ctx.fillStyle = info.hex;
    ctx.shadowColor = info.hex;
    ctx.shadowBlur = 12;
    roundRectPath(ctx, -2, -bodyH / 2 + 5, 6, bodyH - 10, 3);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 平行光格栅缝
    if (isParallel) {
      ctx.fillStyle = '#0f172a';
      const count = src.beamCount;
      const sp = src.beamSpacing || 18;
      for (let i = 0; i < count; i++) {
        const yOff = (i - (count - 1) / 2) * sp;
        ctx.fillStyle = info.hex;
        ctx.beginPath();
        ctx.arc(2, yOff, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 简短标签
    if (src.label) {
      ctx.save();
      ctx.font = '700 10.5px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText(src.label, clamp(src.x, 34, BENCH_WIDTH - 34), src.y + bodyH / 2 + 14);
      ctx.restore();
    }
  }
}

function drawOpticalElements() {
  const all = [...state.fixedElements, ...state.elements];
  for (const el of all) {
    const isSelected = el.id === state.selectedId;
    if (el.type === 'mirror') drawMirror(el, isSelected);
    else if (el.type === 'convexLens') drawConvexLens(el, isSelected);
    else if (el.type === 'concaveLens') drawConcaveLens(el, isSelected);
    else if (el.type === 'prism') drawPrism(el, isSelected);
    else if (el.type === 'filter') drawFilter(el, isSelected);

    // 绘制选中元件旋转手柄
    if (isSelected && el.rotatable) {
      const h = getRotateHandlePos(el);
      if (h) {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(el.x, el.y);
        ctx.lineTo(h.x, h.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#facc15';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 4, 0.4, Math.PI * 1.7);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

function drawMirror(el, isSelected) {
  const len = el.length ?? 76;
  const half = len / 2;
  const rad = normalizeAngle(el.angleDeg ?? 45) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad);

  if (isSelected) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    ctx.lineTo(half, 0);
    ctx.stroke();
  }

  // 金属镜框托架
  ctx.strokeStyle = el.fixed ? '#64748b' : '#38bdf8';
  ctx.lineWidth = 8.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.lineTo(half, 0);
  ctx.stroke();

  // 镀银高反光镜面
  const mirrorGrad = ctx.createLinearGradient(-half, -3, half, 3);
  mirrorGrad.addColorStop(0, '#bae6fd');
  mirrorGrad.addColorStop(0.5, '#ffffff');
  mirrorGrad.addColorStop(1, '#7dd3fc');
  ctx.strokeStyle = mirrorGrad;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-half + 2, 0);
  ctx.lineTo(half - 2, 0);
  ctx.stroke();

  // 中心转轴点
  ctx.fillStyle = el.fixed ? '#cbd5e1' : '#facc15';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  drawElementMiniTag(el, el.fixed ? '固定镜' : (el.label || '平面镜'), isSelected);
}

function drawConvexLens(el, isSelected) {
  const h = el.height ?? 114;
  const half = h / 2;
  const bulge = 18;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad - Math.PI / 2);

  // 辅助光轴与实焦点 F 标记
  if (state.showProtractor || isSelected) {
    const f = el.focalLength ?? 150;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-f - 20, 0);
    ctx.lineTo(f + 20, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const sign of [-1, 1]) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(sign * f, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '800 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('F', sign * f, -8);
    }
    ctx.restore();
  }

  // 双凸晶莹玻璃体（中间厚、边缘薄）
  const grad = ctx.createLinearGradient(-bulge, 0, bulge, 0);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
  grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0.25)');

  ctx.beginPath();
  ctx.moveTo(0, -half);
  ctx.quadraticCurveTo(bulge, 0, 0, half);
  ctx.quadraticCurveTo(-bulge, 0, 0, -half);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : '#7dd3fc';
  ctx.lineWidth = isSelected ? 2.6 : 1.8;
  ctx.stroke();

  // 玻璃高光弧线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-3, -half * 0.65);
  ctx.quadraticCurveTo(-9, 0, -3, half * 0.65);
  ctx.stroke();
  ctx.restore();

  drawElementMiniTag(el, el.label || '凸透镜', isSelected, half + 14);
}

function drawConcaveLens(el, isSelected) {
  const h = el.height ?? 112;
  const half = h / 2;
  const edgeW = 13;
  const waistW = 4;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad - Math.PI / 2);

  // 虚焦点 F' 标记
  if (state.showProtractor || isSelected) {
    const f = el.focalLength ?? 105;
    ctx.save();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-f - 20, 0);
    ctx.lineTo(f + 20, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const sign of [-1, 1]) {
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(sign * f, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '800 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText("F'", sign * f, -8);
    }
    ctx.restore();
  }

  // 双凹玻璃体（中间薄、边缘厚）
  const grad = ctx.createLinearGradient(-edgeW, 0, edgeW, 0);
  grad.addColorStop(0, 'rgba(168, 85, 247, 0.32)');
  grad.addColorStop(0.5, 'rgba(233, 213, 255, 0.35)');
  grad.addColorStop(1, 'rgba(168, 85, 247, 0.32)');

  ctx.beginPath();
  ctx.moveTo(-edgeW, -half);
  ctx.lineTo(edgeW, -half);
  ctx.quadraticCurveTo(waistW, 0, edgeW, half);
  ctx.lineTo(-edgeW, half);
  ctx.quadraticCurveTo(-waistW, 0, -edgeW, -half);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : '#c084fc';
  ctx.lineWidth = isSelected ? 2.6 : 1.8;
  ctx.stroke();

  ctx.restore();
  drawElementMiniTag(el, el.label || '凹透镜', isSelected, half + 14);
}

function drawPrism(el, isSelected) {
  const [v0, v1, v2] = getPrismVertices(el);

  ctx.save();
  const grad = ctx.createLinearGradient(v2.x, v0.y, v1.x, v1.y);
  grad.addColorStop(0, 'rgba(186, 230, 253, 0.36)');
  grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.18)');
  grad.addColorStop(1, 'rgba(192, 132, 252, 0.32)');

  ctx.beginPath();
  ctx.moveTo(v0.x, v0.y);
  ctx.lineTo(v1.x, v1.y);
  ctx.lineTo(v2.x, v2.y);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = isSelected ? '#fde047' : '#e0f2fe';
  ctx.lineWidth = isSelected ? 2.8 : 2.1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 内部晶莹折射高光棱线
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(v0.x, v0.y);
  ctx.lineTo(el.x, el.y);
  ctx.lineTo(v1.x, v1.y);
  ctx.moveTo(el.x, el.y);
  ctx.lineTo(v2.x, v2.y);
  ctx.stroke();
  ctx.restore();

  drawElementMiniTag(el, el.label || '三棱镜', isSelected, (el.radius ?? 42) + 14);
}

function drawFilter(el, isSelected) {
  const len = el.length ?? 74;
  const half = len / 2;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;
  const info = COLOR_INFO[el.filterColor] || COLOR_INFO.red;

  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate(rad);

  // 彩色半透明滤光片玻璃
  ctx.fillStyle = hexToRgba(info.hex, 0.38);
  roundRectPath(ctx, -half, -6, len, 12, 5);
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#fde047' : info.hex;
  ctx.lineWidth = isSelected ? 2.6 : 2;
  ctx.stroke();

  // 两端固定夹具
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-half - 2, -7, 6, 14);
  ctx.fillRect(half - 4, -7, 6, 14);
  ctx.restore();

  drawElementMiniTag(el, el.label || `${info.shortName}滤片`, isSelected, half + 14);
}

function drawElementMiniTag(el, text, isSelected, yOffset = 34) {
  ctx.save();
  ctx.font = '800 10.5px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  const y = clamp(el.y + yOffset, 16, BENCH_HEIGHT - 6);
  ctx.fillStyle = isSelected ? '#fde047' : 'rgba(226, 232, 240, 0.78)';
  ctx.fillText(text, clamp(el.x, 36, BENCH_WIDTH - 36), y);
  ctx.restore();
}

function drawSensors(trace) {
  for (const s of state.sensors) {
    const st = trace.sensorStates[s.id];
    if (!st) continue;
    if (s.kind === 'spectrum') drawSpectrumSensor(s, st);
    else if (s.kind === 'sunflower') drawSunflowerSensor(s, st);
    else if (s.kind === 'screen') drawMixingScreenSensor(s, st);
    else drawCrystalSensor(s, st);
  }
}

function drawCrystalSensor(s, st) {
  const r = s.radius ?? 24;
  const targetHex = (COLOR_INFO[s.requiredColor] || COLOR_INFO.white).hex;
  const pulse = (reducedMotionQuery && reducedMotionQuery.matches) ? 1 : (1 + Math.sin(state.animTime * 4.5) * 0.06);

  ctx.save();
  ctx.translate(s.x, s.y);

  // 外围光环
  if (st.satisfied) {
    ctx.fillStyle = hexToRgba(targetHex, 0.25);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  // 底座虚线目标环
  ctx.strokeStyle = hexToRgba(targetHex, st.satisfied ? 0.95 : 0.55);
  ctx.lineWidth = st.satisfied ? 2.5 : 1.6;
  ctx.setLineDash(st.satisfied ? [] : [4, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 六边形水晶宝石
  const cr = r * 0.68;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const px = Math.cos(a) * cr;
    const py = Math.sin(a) * cr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = st.satisfied ? targetHex : hexToRgba(targetHex, 0.22);
  if (st.satisfied) {
    ctx.shadowColor = targetHex;
    ctx.shadowBlur = 18;
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = st.satisfied ? '#bbf7d0' : '#cbd5e1';
  ctx.fillText(s.label || '目标水晶', 0, r + 15);
  ctx.restore();
}

function drawSunflowerSensor(s, st) {
  const r = s.radius ?? 16;
  const bloom = st.satisfied;

  ctx.save();
  ctx.translate(s.x, s.y);

  // 聚焦成功金光绽放
  if (bloom) {
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.9)');
    g.addColorStop(0.5, 'rgba(250, 204, 21, 0.35)');
    g.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();
  }

  // 绿色花茎与叶片
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, r);
  ctx.lineTo(0, r + 34);
  ctx.stroke();

  // 向日葵花瓣
  const petalCount = 12;
  for (let i = 0; i < petalCount; i++) {
    const a = (Math.PI * 2 * i) / petalCount + (bloom ? state.animTime * 0.3 : 0);
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = bloom ? '#facc15' : '#64748b';
    ctx.beginPath();
    ctx.ellipse(r + 6, 0, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 花盘靶心
  ctx.fillStyle = bloom ? '#92400e' : '#334155';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = bloom ? '#fde047' : '#94a3b8';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 十字聚焦准星
  ctx.strokeStyle = bloom ? '#ffffff' : 'rgba(226,232,240,0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.stroke();

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = bloom ? '#fde047' : '#cbd5e1';
  ctx.fillText(bloom ? '🌻 焦点已点燃！' : `${s.label} (${st.lensHitCount}/${s.minRays || 3})`, 0, r + 49);
  ctx.restore();
}

function drawSpectrumSensor(s, st) {
  const halfH = s.halfHeight ?? 70;
  const w = 18;

  ctx.save();
  // 光谱屏底板
  ctx.fillStyle = st.satisfied ? 'rgba(255, 255, 255, 0.2)' : 'rgba(30, 41, 59, 0.85)';
  roundRectPath(ctx, s.x - 4, s.y - halfH, w, halfH * 2, 7);
  ctx.fill();
  ctx.strokeStyle = st.satisfied ? '#fde047' : '#94a3b8';
  ctx.lineWidth = st.satisfied ? 2.4 : 1.6;
  ctx.stroke();

  // 7 色光谱槽指示灯（红橙黄绿青蓝紫）
  const slotH = (halfH * 2 - 12) / 7;
  SPECTRUM_COLORS.forEach((c, i) => {
    const sy = s.y - halfH + 6 + i * slotH;
    const lit = st.hitSpectrumColors.has(c.key);
    ctx.fillStyle = lit ? c.hex : hexToRgba(c.hex, 0.22);
    if (lit) {
      ctx.shadowColor = c.hex;
      ctx.shadowBlur = 10;
    }
    roundRectPath(ctx, s.x - 1, sy + 1, 12, slotH - 3, 3);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.font = '800 10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
    ctx.fillText(c.name, s.x + 18, sy + slotH * 0.72);
  });

  ctx.font = '800 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = st.satisfied ? '#fde047' : '#cbd5e1';
  ctx.fillText(`${s.label} (${st.spectrumCount}/7)`, s.x + 5, s.y - halfH - 9);
  ctx.restore();
}

function drawMixingScreenSensor(s, st) {
  const r = s.radius ?? 26;
  const targetInfo = COLOR_INFO[s.requiredColor] || COLOR_INFO.white;
  const liveInfo = st.mixedColor;

  ctx.save();
  ctx.translate(s.x, s.y);

  // 目标色外虚线环
  ctx.strokeStyle = s.requiredColor === 'any' ? '#94a3b8' : targetInfo.hex;
  ctx.lineWidth = st.satisfied ? 3.5 : 2.2;
  ctx.setLineDash(st.satisfied ? [] : [5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 磨砂白色接收屏内部实时显色
  ctx.fillStyle = st.hitCount > 0 ? liveInfo.hex : '#1e293b';
  if (st.hitCount > 0) {
    ctx.shadowColor = liveInfo.hex;
    ctx.shadowBlur = st.satisfied ? 24 : 14;
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 中央当前颜色名（自动反转明暗保证高对比度）
  const brightFill = ['white', 'yellow', 'cyan'].includes(liveInfo.key) && st.hitCount > 0;
  ctx.font = '900 11.5px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = brightFill ? '#0f172a' : '#f8fafc';
  ctx.fillText(st.hitCount > 0 ? liveInfo.shortName : '无光', 0, 0);

  // 下方目标提示
  ctx.textBaseline = 'alphabetic';
  ctx.font = '800 10.5px -apple-system, sans-serif';
  ctx.fillStyle = st.satisfied ? '#bbf7d0' : '#e2e8f0';
  const labelText = s.requiredColor === 'any' ? s.label : `目标：${targetInfo.name}`;
  ctx.fillText(labelText, 0, r + 18);
  ctx.restore();
}

function drawProtractorOverlay(trace) {
  if (!state.showProtractor) return;

  let drawnRefrLabels = new Set();
  for (const ev of trace.interactions) {
    if (ev.type === 'reflection') {
      const { x, y, normal, incoming, outgoing, incidenceDeg, reflectionDeg } = ev;
      const nLen = 44;

      ctx.save();
      // 法线（垂直于平面镜表面的虚线）
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + normal.x * nLen, y + normal.y * nLen);
      ctx.stroke();
      ctx.setLineDash([]);

      // 入射角与反射角双弧线
      const nAng = Math.atan2(normal.y, normal.x);
      const inBackAng = Math.atan2(-incoming.y, -incoming.x);
      const outAng = Math.atan2(outgoing.y, outgoing.x);

      drawShortestAngleArc(ctx, x, y, 22, nAng, inBackAng, '#38bdf8');
      drawShortestAngleArc(ctx, x, y, 26, nAng, outAng, '#4ade80');

      // 反射角数值标签（严格标注“反射”！）
      const degI = Math.round(incidenceDeg);
      const degR = Math.round(reflectionDeg);
      const lx = clamp(x + normal.x * 50, 62, BENCH_WIDTH - 62);
      const ly = clamp(y + normal.y * 42, 20, BENCH_HEIGHT - 14);
      drawBadgePill(ctx, lx, ly, `反射 ∠i=${degI}° ∠r=${degR}°`, '#fde047');
      ctx.restore();
    } else if (ev.type === 'refraction' && !drawnRefrLabels.has(ev.elementId)) {
      drawnRefrLabels.add(ev.elementId);
      const txt = ev.subtype === 'convexLens' ? '折射 · 会聚' : '折射 · 发散';
      drawBadgePill(ctx, clamp(ev.x, 54, BENCH_WIDTH - 54), clamp(ev.y - 68, 18, BENCH_HEIGHT - 16), txt, '#7dd3fc');
    } else if (ev.type === 'dispersion' && !drawnRefrLabels.has(ev.elementId)) {
      drawnRefrLabels.add(ev.elementId);
      const txt = ev.bandCount >= 7 ? '折射 · 七彩色散' : '光的折射';
      drawBadgePill(ctx, clamp(ev.x + 74, 62, BENCH_WIDTH - 62), clamp(ev.y - 34, 18, BENCH_HEIGHT - 16), txt, '#e9d5ff');
    }
  }
}

function drawShortestAngleArc(context, cx, cy, radius, a1, a2, color) {
  let diff = a2 - a1;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.beginPath();
  context.arc(cx, cy, radius, a1, a1 + diff, diff < 0);
  context.stroke();
}

function drawBadgePill(context, cx, cy, text, accentColor) {
  context.save();
  context.font = '800 10.5px -apple-system, sans-serif';
  const tw = context.measureText(text).width;
  const pw = tw + 12;
  const ph = 18;
  context.fillStyle = 'rgba(9, 14, 36, 0.86)';
  roundRectPath(context, cx - pw / 2, cy - ph / 2, pw, ph, 9);
  context.fill();
  context.strokeStyle = accentColor;
  context.lineWidth = 1;
  context.stroke();

  context.fillStyle = accentColor;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, cx, cy + 0.5);
  context.restore();
}

function drawSparkles(dt) {
  for (let i = state.sparkles.length - 1; i >= 0; i--) {
    const p = state.sparkles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life -= dt * 1.8;
    if (p.life <= 0) {
      state.sparkles.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.fillStyle = hexToRgba(p.hex, Math.max(0, p.life));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function roundRectPath(context, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + rr, y);
  context.arcTo(x + w, y, x + w, y + h, rr);
  context.arcTo(x + w, y + h, x, y + h, rr);
  context.arcTo(x, y + h, x, y, rr);
  context.arcTo(x, y, x + w, y, rr);
  context.closePath();
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#ffffff').replace('#', '');
  const num = parseInt(clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

let lastFrameTs = 0;
function renderFrame(ts) {
  const dt = lastFrameTs ? Math.min(0.05, (ts - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = ts;
  state.animTime += dt;

  syncCanvasDPR();
  drawOpticalBenchBackground();
  drawWalls();
  if (state.lastTrace) {
    drawBeams(state.lastTrace);
  }
  drawSources();
  drawOpticalElements();
  if (state.lastTrace) {
    drawSensors(state.lastTrace);
    drawProtractorOverlay(state.lastTrace);
  }
  drawSparkles(dt);

  requestAnimationFrame(renderFrame);
}

// =========================================================================
// 按钮与键盘事件绑定
// =========================================================================
dom.muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  dom.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
  dom.muteBtn.classList.toggle('active', muted);
});

dom.speakBtn.addEventListener('click', () => {
  const level = getCurrentLevel();
  sound.speak(null, level.question);
});

dom.protractorBtn.addEventListener('click', () => {
  sound.playClick();
  state.showProtractor = !state.showProtractor;
  dom.protractorBtn.classList.toggle('active', state.showProtractor);
  dom.protractorBtn.setAttribute('aria-pressed', String(state.showProtractor));
});

dom.rotDec15.addEventListener('click', () => rotateSelected(-15));
dom.rotDec5.addEventListener('click', () => rotateSelected(-5));
dom.rotInc5.addEventListener('click', () => rotateSelected(5));
dom.rotInc15.addEventListener('click', () => rotateSelected(15));
dom.angleSlider.addEventListener('input', (ev) => {
  setSelectedAngle(Number(ev.target.value));
});

dom.moveLeft.addEventListener('click', () => moveSelected(-10, 0));
dom.moveRight.addEventListener('click', () => moveSelected(10, 0));
dom.moveUp.addEventListener('click', () => moveSelected(0, -10));
dom.moveDown.addEventListener('click', () => moveSelected(0, 10));

dom.submitBtn.addEventListener('click', handleValidate);

dom.hintBtn.addEventListener('click', () => {
  if (state.isSandbox) return;
  const level = LEVELS[state.currentLevelIndex];
  state.hintsUsed += 1;
  sound.playHint();
  setFeedback(`💡 科学提示：${level.hint}`, 'warn');
  sound.speak('hint', level.hint);
});

dom.resetBtn.addEventListener('click', () => {
  sound.playClick();
  if (state.isSandbox) loadSandbox(state.sandboxPresetIndex, false);
  else loadLevel(state.currentLevelIndex, false);
});

dom.nextBtn.addEventListener('click', () => {
  sound.playClick();
  if (state.currentLevelIndex < LEVELS.length - 1) {
    loadLevel(state.currentLevelIndex + 1, false);
  } else {
    loadSandbox(0, true);
  }
});

// 自由实验台器材箱按钮
dom.ctrlSandbox.querySelectorAll('.sb-add-btn[data-add-type]').forEach((btn) => {
  btn.addEventListener('click', () => {
    addSandboxElement(btn.dataset.addType);
  });
});

dom.sbDeleteBtn.addEventListener('click', deleteSelectedSandboxElement);

dom.sbBeamToggle.addEventListener('click', () => {
  if (!state.isSandbox || state.sources.length === 0) return;
  const src = state.sources[0];
  src.beamCount = (src.beamCount || 1) > 1 ? 1 : 5;
  src.beamSpacing = 18;
  sound.playLensChime();
  renderSandboxControls();
  recomputeAndSync(true);
});

dom.sbColorStrip.querySelectorAll('.seg-btn[data-src-color]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!state.isSandbox || state.sources.length === 0) return;
    state.sources[0].color = btn.dataset.srcColor;
    sound.playClick();
    renderSandboxControls();
    recomputeAndSync(true);
  });
});

// 键盘操作：←/→ 旋转选中元件，WASD/上下箭头移动，Tab 切换元件，Enter 验证
window.addEventListener('keydown', (ev) => {
  const activeTag = document.activeElement?.tagName;
  const isSlider = document.activeElement === dom.angleSlider;
  if (isSlider) return;

  const sel = getSelectedElement();
  const fine = ev.shiftKey;
  const rotStep = fine ? 1 : 5;
  const moveStep = fine ? 2 : 10;

  if (ev.key === 'Tab' && (document.activeElement === document.body || document.activeElement === dom.canvas)) {
    ev.preventDefault();
    selectNextPiece(ev.shiftKey ? -1 : 1);
    return;
  }

  if (ev.key === 'Enter' && activeTag !== 'BUTTON' && activeTag !== 'A') {
    ev.preventDefault();
    if (!state.isSandbox) handleValidate();
    return;
  }

  if (!sel) return;

  if (ev.key === 'ArrowLeft') {
    ev.preventDefault();
    if (sel.rotatable) rotateSelected(-rotStep);
    else moveSelected(-moveStep, 0);
  } else if (ev.key === 'ArrowRight') {
    ev.preventDefault();
    if (sel.rotatable) rotateSelected(rotStep);
    else moveSelected(moveStep, 0);
  } else if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    moveSelected(0, -moveStep);
  } else if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    moveSelected(0, moveStep);
  } else if (ev.key === 'w' || ev.key === 'W') {
    ev.preventDefault();
    moveSelected(0, -moveStep);
  } else if (ev.key === 's' || ev.key === 'S') {
    ev.preventDefault();
    moveSelected(0, moveStep);
  } else if (ev.key === 'a' || ev.key === 'A') {
    ev.preventDefault();
    moveSelected(-moveStep, 0);
  } else if (ev.key === 'd' || ev.key === 'D') {
    ev.preventDefault();
    moveSelected(moveStep, 0);
  } else if (ev.key === 'q' || ev.key === 'Q') {
    ev.preventDefault();
    rotateSelected(-rotStep);
  } else if (ev.key === 'e' || ev.key === 'E') {
    ev.preventDefault();
    rotateSelected(rotStep);
  }
});

// 初始化启动
loadProgress();
updateTotalStars();
loadLevel(0, false);
requestAnimationFrame(renderFrame);
