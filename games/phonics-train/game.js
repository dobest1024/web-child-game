// 自然拼读小火车 (phonics-train) - 浏览器端交互控制器
import {
  WORLDS,
  STATIONS,
  WHEEL_ONSETS,
  WHEEL_RIMES,
} from './levels.js';
import {
  SLOT_LABELS,
  ALL_CORE_WORDS,
  getTrainSlots,
  getExpectedSlotMap,
  createChallengeState,
  placeCarTile,
  removeCarTile,
  clearAllUnlockedTiles,
  isTrainReadyToBlend,
  evaluateTrainBlend,
  spinWordWheel,
  calculateStationStars,
  sanitizeSaveData,
  getWorldById,
  getStationById,
} from './engine.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:phonics-train';

const ROLE_SHORT_LABELS = {
  onset: '🚂 车头',
  nucleus: '🚃 元音',
  coda: '🚋 车尾',
  magicE: '🪄 静音e',
};

let saveData = loadSave();
let currentMode = 'adventure';
let currentWorldId = 'world1';
let currentStationId = 1;
let currentWordIdx = 0;

let stationDoneIndices = new Set();
let stationMistakes = 0;
let stationHints = 0;
let challengeState = null;
let lastSliderZone = 0;
let isAnimatingBlend = false;
let retryVoicePlayedForWord = false;

// 摩天轮状态
let wheelOnsetIdx = 0;
let wheelRimeIdx = 0;

// 图鉴筛选状态
let bookFilter = 'all';

function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeSaveData(null);
    return sanitizeSaveData(JSON.parse(raw));
  } catch {
    return sanitizeSaveData(null);
  }
}

function persistSave() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...saveData,
        stars: saveData.stationStars,
      }),
    );
  } catch {
    // 忽略隐私模式存储限制
  }
  updateHeaderBadges();
}

function getCurrentStation() {
  return getStationById(currentStationId);
}

function getCurrentWordItem() {
  const st = getCurrentStation();
  return st.words[currentWordIdx] || st.words[0];
}

function updateHeaderBadges() {
  const totalStarsEl = document.getElementById('total-stars');
  const bookBadgeEl = document.getElementById('book-badge');
  const sumStars = Object.values(saveData.stationStars).reduce((acc, v) => acc + Number(v || 0), 0);
  totalStarsEl.textContent = `⭐ ${sumStars} / ${STATIONS.length * 3}`;
  bookBadgeEl.textContent = `${saveData.collectedWords.length}/${ALL_CORE_WORDS.length}`;
}

/* ==================== 模式切换 ==================== */
function switchMode(mode) {
  currentMode = mode;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  document.getElementById('view-adventure').hidden = mode !== 'adventure';
  document.getElementById('view-wheel').hidden = mode !== 'wheel';
  document.getElementById('view-book').hidden = mode !== 'book';

  if (mode === 'wheel') {
    renderWheelView(false);
  } else if (mode === 'book') {
    renderBookView();
  }
}

/* ==================== 闯关模式渲染 ==================== */
function selectWorld(worldId, speakIntro = true) {
  const world = getWorldById(worldId);
  currentWorldId = world.id;
  if (!world.stationIds.includes(currentStationId)) {
    selectStation(world.stationIds[0], false);
  } else {
    renderWorldStrip();
    renderStationStrip();
  }
  if (speakIntro) {
    sound.playVoice(world.voiceKey);
  }
}

function selectStation(stationId, autoSpeakWord = true) {
  const station = getStationById(stationId);
  currentStationId = station.id;
  currentWorldId = station.worldId;
  currentWordIdx = 0;
  stationDoneIndices = new Set();
  stationMistakes = 0;
  stationHints = 0;
  loadWordChallenge(0, autoSpeakWord);
}

function loadWordChallenge(wordIdx, autoSpeak = true) {
  const station = getCurrentStation();
  currentWordIdx = Math.max(0, Math.min(station.words.length - 1, wordIdx));
  const wordItem = getCurrentWordItem();
  challengeState = createChallengeState(wordItem);
  lastSliderZone = 0;
  isAnimatingBlend = false;
  retryVoicePlayedForWord = false;

  const slider = document.getElementById('blend-slider');
  slider.value = '0';
  document.getElementById('slider-step-hint').textContent = '准备就绪';
  document.getElementById('smoke-banner').textContent = '点点任意车厢喷出音素蒸汽烟圈 ✨';

  renderWorldStrip();
  renderStationStrip();
  renderWordStage();
  setFeedback(
    `听听「${wordItem.zh}」的发音，选好空车厢的字母，再推动滑杆或点「合体发车」！`,
    'normal',
  );

  if (autoSpeak) {
    sound.playWord(wordItem.word, 140);
  }
}

function renderWorldStrip() {
  const wrap = document.getElementById('world-strip');
  wrap.innerHTML = '';
  for (const w of WORLDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `world-ticket${w.id === currentWorldId ? ' active' : ''}`;
    const worldStars = w.stationIds.reduce((s, id) => s + (saveData.stationStars[id] || 0), 0);
    btn.innerHTML = `
      <span class="world-icon" aria-hidden="true">${w.icon}</span>
      <div class="world-meta">
        <div class="world-name">第${w.index}站 · ${w.title}</div>
        <div class="world-sub">${w.subtitle} · ⭐${worldStars}/9</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      sound.playTileSnap();
      selectWorld(w.id, true);
    });
    wrap.appendChild(btn);
  }
}

function renderStationStrip() {
  const world = getWorldById(currentWorldId);
  const stationWrap = document.getElementById('station-strip');
  stationWrap.innerHTML = '';

  for (const stId of world.stationIds) {
    const st = getStationById(stId);
    const stars = saveData.stationStars[st.id] || 0;
    const starText = stars > 0 ? '⭐'.repeat(stars) : '○';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `station-pill${st.id === currentStationId ? ' active' : ''}`;
    btn.textContent = `${st.code} ${st.title} ${starText}`;
    btn.addEventListener('click', () => {
      sound.playTileSnap();
      selectStation(st.id, true);
    });
    stationWrap.appendChild(btn);
  }

  const station = getCurrentStation();
  const progWrap = document.getElementById('word-progress');
  progWrap.innerHTML = '';
  station.words.forEach((w, idx) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    const isDone = stationDoneIndices.has(idx) || saveData.collectedWords.includes(w.word);
    dot.className = `word-dot${idx === currentWordIdx ? ' active' : isDone ? ' done' : ''}`;
    dot.textContent = `${idx + 1}. ${w.emoji}`;
    dot.title = `${w.zh}`;
    dot.addEventListener('click', () => {
      sound.playTileSnap();
      loadWordChallenge(idx, true);
    });
    progWrap.appendChild(dot);
  });
}

function renderWordStage() {
  const world = getWorldById(currentWorldId);
  const station = getCurrentStation();
  const wordItem = getCurrentWordItem();

  document.getElementById('clue-emoji').textContent = wordItem.emoji;
  document.getElementById('station-tag').textContent = `第 ${station.code} 站 · ${station.pattern}`;
  document.getElementById('clue-ipa').textContent = wordItem.ipa;
  document.getElementById('clue-zh').textContent = `目标单词：${wordItem.zh}`;

  // 魔法静音 e 对比栏
  const magicBar = document.getElementById('magic-pair-bar');
  const magicText = document.getElementById('magic-pair-text');
  const magicBtn = document.getElementById('magic-toggle-btn');
  if (wordItem.magicE) {
    magicBar.hidden = false;
    if (wordItem.minimalPair) {
      const p = wordItem.minimalPair;
      magicBtn.hidden = false;
      if (challengeState.magicPreviewShort) {
        magicText.textContent = `🔍 已暂时拔掉魔法 e：${p.shortEmoji} ${p.shortWord} ${p.shortIpa}（${p.shortZh} · 短元音 ${p.shortVowelSound}）`;
        magicBtn.textContent = '🪄 加上魔法 e 变回长音';
      } else {
        magicText.textContent = `✨ 魔法对比：${p.shortEmoji} ${p.shortWord} ${p.shortIpa}（${p.shortZh}） ➔ 加上静音 e 变 ${p.longEmoji} ${p.longWord} ${p.longIpa}（${p.longZh}）！`;
        magicBtn.textContent = '🪄 拔掉魔法 e 对比短音';
      }
    } else {
      magicBtn.hidden = true;
      magicText.textContent = '✨ 句尾小魔法师 e 静悄悄不发音，却把前面的元音变成响亮的字母本音！';
    }
  } else {
    magicBar.hidden = true;
  }

  renderTrainCars(wordItem);
  renderDispatcherTiles(wordItem);

  // 列车长口诀卡
  document.getElementById('rule-title').textContent = `🚂 ${world.ruleTitle}`;
  document.getElementById('rule-rhyme').textContent = world.ruleRhyme;
  document.getElementById('station-tip').textContent = `💡 本站贴士：${station.coachTip}`;

  // 合体横幅显隐
  const coupledBanner = document.getElementById('coupled-banner');
  if (challengeState.completed) {
    coupledBanner.hidden = false;
    document.getElementById('coupled-emoji').textContent = wordItem.emoji;
    document.getElementById('coupled-word').textContent = wordItem.word;
    document.getElementById('coupled-ipa').textContent = wordItem.ipa;
    document.getElementById('coupled-zh').textContent = `${wordItem.zh} · 已点亮拼读图鉴！`;

    const nextBtn = document.getElementById('next-word-btn');
    const allFourDone = stationDoneIndices.size >= station.words.length;
    nextBtn.textContent = allFourDone ? '🎉 领取本站星级奖章 ➔' : '下一列小火车 ➔';
  } else {
    coupledBanner.hidden = true;
  }
}

function renderTrainCars(wordItem) {
  const trainWrap = document.getElementById('train-assembly');
  trainWrap.className = `train-assembly${challengeState.completed ? ' coupled' : ''}`;
  trainWrap.innerHTML = '';

  const slots = getTrainSlots(wordItem);
  const missingSet = new Set(wordItem.missingSlots || []);
  const magicArc = document.getElementById('magic-arc');
  const hasActiveMagicE =
    wordItem.magicE &&
    challengeState.placed.magicE === 'e' &&
    !challengeState.magicPreviewShort;
  magicArc.hidden = !hasActiveMagicE;

  slots.forEach((slot, idx) => {
    if (idx > 0) {
      const link = document.createElement('span');
      link.className = 'coupler-link';
      link.setAttribute('aria-hidden', 'true');
      link.textContent = challengeState.completed ? '🔗' : '••';
      trainWrap.appendChild(link);
    }

    const val = challengeState.placed[slot];
    const isUnlocked = missingSet.has(slot);
    const isEmpty = isUnlocked && !val;
    const isSelected = !challengeState.completed && isUnlocked && challengeState.activeSlot === slot;

    const car = document.createElement('button');
    car.type = 'button';
    car.dataset.slot = slot;
    car.className = [
      'train-car',
      `car-${slot}`,
      isEmpty ? 'slot-empty' : '',
      isSelected ? 'slot-selected' : '',
      slot === 'magicE' && challengeState.magicPreviewShort ? 'dimmed' : '',
    ]
      .filter(Boolean)
      .join(' ');

    let displayLetters = val;
    if (isEmpty) {
      displayLetters = '?';
    } else if (slot === 'coda' && val === '') {
      displayLetters = '🎶';
    }

    let phonemeLabel = wordItem.phonemeHints?.[slot] || '';
    if (isEmpty) {
      phonemeLabel = '待装车厢';
    } else if (isUnlocked && !challengeState.completed) {
      phonemeLabel = '点我试听';
    } else if (slot === 'nucleus' && wordItem.minimalPair && challengeState.magicPreviewShort) {
      phonemeLabel = wordItem.minimalPair.shortVowelSound;
    } else if (slot === 'coda' && val === '') {
      phonemeLabel = '长音畅行';
    }

    car.innerHTML = `
      <span class="car-role">${ROLE_SHORT_LABELS[slot]}</span>
      <span class="car-letters">${displayLetters}</span>
      <span class="car-phoneme">${phonemeLabel}</span>
      <div class="car-wheels" aria-hidden="true">
        <span class="wheel"></span>
        <span class="wheel"></span>
      </div>
    `;

    car.addEventListener('click', () => handleCarClick(slot, wordItem, car));
    trainWrap.appendChild(car);
  });
}

function handleCarClick(slot, wordItem, carEl) {
  const missingSet = new Set(wordItem.missingSlots || []);
  const val = challengeState.placed[slot];

  if (!challengeState.completed && missingSet.has(slot)) {
    challengeState = {
      ...challengeState,
      activeSlot: slot,
    };
    renderWordStage();
  }

  // 喷出彩色音素烟圈
  if (val || (slot === 'coda' && wordItem.coda === '')) {
    puffSingleCar(slot, wordItem, carEl);
  } else {
    sound.playTileSnap();
    showSmokeText(`👉 已选中 ${SLOT_LABELS[slot]}，请从右侧零件台挑选字母装上！`);
  }
}

function puffSingleCar(slot, wordItem, carEl = null) {
  sound.playCarPuff(slot);
  const targetEl =
    carEl || document.querySelector(`#train-assembly .train-car[data-slot="${slot}"]`);
  if (targetEl) {
    targetEl.classList.remove('puffing');
    void targetEl.offsetWidth;
    targetEl.classList.add('puffing');
    setTimeout(() => targetEl.classList.remove('puffing'), 240);
  }

  const val = challengeState.placed[slot];
  const expected = getExpectedSlotMap(wordItem);
  const hintIpa =
    val === expected[slot] && wordItem.phonemeHints?.[slot]
      ? ` ${wordItem.phonemeHints[slot]}`
      : '';

  if (slot === 'coda' && val === '') {
    showSmokeText('💨 车尾畅行无阻：元音长音自然延伸 🎶');
  } else if (slot === 'magicE') {
    showSmokeText('🪄 魔法小 e 静悄悄不说话，把能量传给前面的元音！');
  } else {
    showSmokeText(`💨 ${ROLE_SHORT_LABELS[slot]}喷出音素烟圈：「${val}」${hintIpa}`);
  }
}

function showSmokeText(text) {
  const banner = document.getElementById('smoke-banner');
  banner.textContent = text;
  banner.classList.remove('puff-active');
  void banner.offsetWidth;
  banner.classList.add('puff-active');
  setTimeout(() => banner.classList.remove('puff-active'), 280);
}

function renderDispatcherTiles(wordItem) {
  const tipEl = document.getElementById('active-slot-tip');
  if (challengeState.completed) {
    tipEl.textContent = '✅ 车厢已合体发车！可点下一列继续闯关';
  } else if (challengeState.activeSlot) {
    tipEl.textContent = `当前选中槽位：${SLOT_LABELS[challengeState.activeSlot]}`;
  }

  const grid = document.getElementById('tile-grid');
  grid.innerHTML = '';

  const usedValues = new Set(
    (wordItem.missingSlots || []).map((s) => challengeState.placed[s]).filter(Boolean),
  );

  wordItem.choices.forEach((choice, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tile-btn${usedValues.has(choice) ? ' used' : ''}`;
    btn.disabled = challengeState.completed;
    btn.innerHTML = `
      <span class="tile-key">${idx + 1}</span>
      <span class="tile-letters">${choice}</span>
    `;
    btn.addEventListener('click', () => handleTileSelect(choice));
    grid.appendChild(btn);
  });
}

function handleTileSelect(tileValue) {
  if (!challengeState || challengeState.completed || isAnimatingBlend) return;
  const wordItem = getCurrentWordItem();
  challengeState = {
    ...placeCarTile(challengeState, wordItem, tileValue),
    magicPreviewShort: false,
  };
  sound.playTileSnap();
  renderWordStage();

  if (isTrainReadyToBlend(challengeState, wordItem)) {
    setFeedback('车厢零件装满啦！拖动「滑音拼读器」或点「🚂 合体发车 Blend!」试试看！', 'normal');
  }
}

function setFeedback(text, status = 'normal') {
  const box = document.getElementById('feedback-box');
  box.textContent = text;
  box.className = `feedback-box${status === 'ok' ? ' ok' : status === 'warn' ? ' warn' : ''}`;
}

/* ==================== 滑音拼读器与合体发车验证 ==================== */
function handleSliderInput(e) {
  if (isAnimatingBlend || !challengeState) return;
  const val = Number(e.target.value);
  const wordItem = getCurrentWordItem();
  const stepHint = document.getElementById('slider-step-hint');

  let zone = 0;
  if (val >= 12 && val < 42) zone = 1;
  else if (val >= 42 && val < 72) zone = 2;
  else if (val >= 72 && val < 93) zone = 3;
  else if (val >= 93) zone = 4;

  if (zone !== lastSliderZone) {
    lastSliderZone = zone;
    if (zone === 1 && challengeState.placed.onset) {
      stepHint.textContent = `1 车头：${challengeState.placed.onset}`;
      puffSingleCar('onset', wordItem);
    } else if (zone === 2 && challengeState.placed.nucleus) {
      stepHint.textContent = `2 元音：${challengeState.placed.nucleus}`;
      puffSingleCar('nucleus', wordItem);
    } else if (zone === 3) {
      const slot = wordItem.magicE ? 'magicE' : 'coda';
      stepHint.textContent = `3 收尾：${challengeState.placed.coda || '🎶'}`;
      puffSingleCar(slot, wordItem);
    } else if (zone === 4) {
      stepHint.textContent = '🚂 合体发车！';
      executeBlendEvaluation();
    }
  }
}

function triggerAnimatedBlendButton() {
  if (isAnimatingBlend || !challengeState) return;
  const wordItem = getCurrentWordItem();

  if (challengeState.completed) {
    sound.playCoupleAndWhistle();
    sound.playWord(wordItem.word, 160);
    return;
  }

  if (!isTrainReadyToBlend(challengeState, wordItem)) {
    const res = evaluateTrainBlend(wordItem, challengeState.placed);
    sound.playWrongPuff();
    setFeedback(res.feedback, 'warn');
    return;
  }

  isAnimatingBlend = true;
  const slider = document.getElementById('blend-slider');
  const stepHint = document.getElementById('slider-step-hint');

  slider.value = '25';
  stepHint.textContent = `1 车头：${challengeState.placed.onset}`;
  puffSingleCar('onset', wordItem);

  setTimeout(() => {
    slider.value = '56';
    stepHint.textContent = `2 元音：${challengeState.placed.nucleus}`;
    puffSingleCar('nucleus', wordItem);
  }, 150);

  setTimeout(() => {
    slider.value = '84';
    stepHint.textContent = `3 车尾：${challengeState.placed.coda || '🎶'}`;
    puffSingleCar(wordItem.magicE ? 'magicE' : 'coda', wordItem);
  }, 300);

  setTimeout(() => {
    slider.value = '100';
    isAnimatingBlend = false;
    executeBlendEvaluation();
  }, 460);
}

function executeBlendEvaluation() {
  const wordItem = getCurrentWordItem();
  const slider = document.getElementById('blend-slider');
  const res = evaluateTrainBlend(wordItem, challengeState.placed);

  if (!res.ready) {
    slider.value = '0';
    lastSliderZone = 0;
    sound.playWrongPuff();
    setFeedback(res.feedback, 'warn');
    return;
  }

  if (res.correct) {
    challengeState = {
      ...challengeState,
      completed: true,
      magicPreviewShort: false,
    };
    stationDoneIndices.add(currentWordIdx);

    if (!saveData.collectedWords.includes(wordItem.word)) {
      saveData.collectedWords.push(wordItem.word);
      persistSave();
    }

    document.getElementById('slider-step-hint').textContent = `🎉 ${wordItem.word}!`;
    setFeedback(res.feedback, 'ok');
    renderStationStrip();
    renderWordStage();

    sound.playCoupleAndWhistle();
    sound.playWord(wordItem.word, 220);
    showSmokeText(`🌈 咔嚓合体！${wordItem.word} · ${wordItem.emoji} ${wordItem.zh}！`);
  } else {
    challengeState = {
      ...challengeState,
      mistakes: challengeState.mistakes + 1,
      activeSlot: res.wrongSlots[0] || challengeState.activeSlot,
    };
    stationMistakes += 1;
    slider.value = '0';
    lastSliderZone = 0;
    document.getElementById('slider-step-hint').textContent = '请调整车厢重试';

    setFeedback(res.feedback, 'warn');
    renderWordStage();

    const trainWrap = document.getElementById('train-assembly');
    trainWrap.classList.add('wrong-shake');
    setTimeout(() => trainWrap.classList.remove('wrong-shake'), 380);

    sound.playWrongPuff();
    if (!retryVoicePlayedForWord) {
      retryVoicePlayedForWord = true;
      setTimeout(() => sound.playVoice('retry'), 260);
    }
  }
}

function goToNextWordOrFinishStation() {
  const station = getCurrentStation();
  if (stationDoneIndices.size >= station.words.length) {
    openStationCompleteModal();
    return;
  }

  for (let offset = 1; offset <= station.words.length; offset += 1) {
    const candidate = (currentWordIdx + offset) % station.words.length;
    if (!stationDoneIndices.has(candidate)) {
      loadWordChallenge(candidate, true);
      return;
    }
  }
  openStationCompleteModal();
}

function openStationCompleteModal() {
  const station = getCurrentStation();
  const earnedStars = calculateStationStars(stationMistakes, stationHints);
  const prevStars = saveData.stationStars[station.id] || 0;
  if (earnedStars > prevStars) {
    saveData.stationStars[station.id] = earnedStars;
  }
  persistSave();
  renderWorldStrip();
  renderStationStrip();

  document.getElementById('modal-title').textContent = `${station.code} ${station.title} · 准点通关！`;
  document.getElementById('modal-stars').textContent = '⭐'.repeat(earnedStars) + '☆'.repeat(3 - earnedStars);

  const wordsWrap = document.getElementById('modal-words');
  wordsWrap.innerHTML = '';
  for (const w of station.words) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'modal-word-chip';
    chip.textContent = `${w.emoji} ${w.word} · ${w.zh}`;
    chip.addEventListener('click', () => sound.playWord(w.word));
    wordsWrap.appendChild(chip);
  }

  const nextBtn = document.getElementById('modal-next-btn');
  const hasNext = station.id < STATIONS.length;
  nextBtn.textContent = hasNext ? '前往下一站 ➔' : '🎡 去玩自由摩天轮 ➔';

  document.getElementById('station-modal').hidden = false;
  sound.playStationWin();
  setTimeout(() => sound.playVoice('win_station'), 320);
}

/* ==================== 模式 2：自由拼读摩天轮 ==================== */
function renderWheelView(playFeedbackAudio = true) {
  const onset = WHEEL_ONSETS[wheelOnsetIdx];
  const rimeObj = WHEEL_RIMES[wheelRimeIdx];

  document.getElementById('onset-display').textContent = onset;
  document.getElementById('rime-display').textContent = `-${rimeObj.rime}`;

  const onsetChips = document.getElementById('onset-chips');
  onsetChips.innerHTML = '';
  WHEEL_ONSETS.forEach((o, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `spoke-chip${idx === wheelOnsetIdx ? ' active' : ''}`;
    b.textContent = o;
    b.addEventListener('click', () => {
      wheelOnsetIdx = idx;
      sound.playWheelTick();
      renderWheelView(true);
    });
    onsetChips.appendChild(b);
  });

  const rimeChips = document.getElementById('rime-chips');
  rimeChips.innerHTML = '';
  WHEEL_RIMES.forEach((r, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `spoke-chip${idx === wheelRimeIdx ? ' active' : ''}`;
    b.textContent = `-${r.rime}`;
    b.addEventListener('click', () => {
      wheelRimeIdx = idx;
      sound.playWheelTick();
      renderWheelView(true);
    });
    rimeChips.appendChild(b);
  });

  const res = spinWordWheel(onset, rimeObj);
  if (!res) return;

  const card = document.getElementById('wheel-result-card');
  card.className = `wheel-result-card ${res.isRealWord ? 'real' : 'alien'}`;

  const badge = document.getElementById('wheel-badge');
  if (res.kind === 'core') {
    badge.textContent = '🌟 核心图鉴真词 · 真人美式发音';
  } else if (res.kind === 'bonus') {
    badge.textContent = '✨ 隐藏英语真词彩蛋';
  } else {
    badge.textContent = '🛸 外星搞笑假词 · 自然拼读解码挑战';
  }

  const miniTrain = document.getElementById('wheel-mini-train');
  miniTrain.innerHTML = `
    <span class="mini-car onset">🚂 ${res.onset}</span>
    <span>+</span>
    <span class="mini-car nucleus">🚃 ${res.nucleus}</span>
    ${res.coda ? `<span>+</span><span class="mini-car coda">🚋 ${res.coda}</span>` : ''}
    ${res.magicE ? `<span>+</span><span class="mini-car magic">🪄 e(静音)</span>` : ''}
  `;

  document.getElementById('wheel-emoji').textContent = res.emoji;
  document.getElementById('wheel-word').textContent = res.word;
  document.getElementById('wheel-ipa').textContent = res.ipa;
  document.getElementById('wheel-zh').textContent = res.zh;
  document.getElementById('wheel-message').textContent = res.message;

  const speakBtn = document.getElementById('wheel-speak-btn');
  if (res.audioPath) {
    speakBtn.textContent = '🔊 听美式发音';
    speakBtn.onclick = () => sound.playWord(res.word);
  } else if (res.isRealWord) {
    speakBtn.textContent = '🔔 庆祝真词铃声';
    speakBtn.onclick = () => sound.playRealWordChime();
  } else {
    speakBtn.textContent = '🛸 听列车长点评外星词';
    speakBtn.onclick = () => sound.playVoice('alien_word');
  }

  if (res.isRealWord) {
    let changed = false;
    if (!saveData.wheelRealWords.includes(res.word)) {
      saveData.wheelRealWords.push(res.word);
      changed = true;
    }
    if (res.kind === 'core' && !saveData.collectedWords.includes(res.word)) {
      saveData.collectedWords.push(res.word);
      changed = true;
    }
    if (changed) persistSave();
  }

  document.getElementById('wheel-stats').textContent = `摩天轮已发现真词：${saveData.wheelRealWords.length} 个`;

  if (playFeedbackAudio) {
    if (res.audioPath) {
      sound.playRealWordChime();
      sound.playWord(res.word, 160);
    } else if (res.isRealWord) {
      sound.playRealWordChime();
    } else {
      sound.playAlienBlip();
    }
  }
}

/* ==================== 模式 3：拼读单词图鉴 ==================== */
function renderBookView() {
  document.getElementById('book-summary').textContent =
    `已点亮 ${saveData.collectedWords.length} / ${ALL_CORE_WORDS.length} 核心词 · 摩天轮发现 ${saveData.wheelRealWords.length} 个真词`;

  const filterWrap = document.getElementById('book-filters');
  filterWrap.innerHTML = '';
  const filters = [
    { id: 'all', label: `全部 (${ALL_CORE_WORDS.length})` },
    ...WORLDS.map((w) => ({ id: w.id, label: `${w.icon} ${w.title}` })),
  ];

  for (const f of filters) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `filter-btn${bookFilter === f.id ? ' active' : ''}`;
    b.textContent = f.label;
    b.addEventListener('click', () => {
      bookFilter = f.id;
      sound.playTileSnap();
      renderBookView();
    });
    filterWrap.appendChild(b);
  }

  const grid = document.getElementById('book-grid');
  grid.innerHTML = '';
  const items =
    bookFilter === 'all'
      ? ALL_CORE_WORDS
      : ALL_CORE_WORDS.filter((w) => w.worldId === bookFilter);

  for (const item of items) {
    const collected = saveData.collectedWords.includes(item.word);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `book-card${collected ? ' collected' : ''}`;
    card.innerHTML = `
      <div class="book-card-top">
        <span class="book-emoji">${item.emoji}</span>
        <span class="book-stamp">${collected ? '⭐ 已收集' : '🔊 点我听音'}</span>
      </div>
      <div class="book-word">${item.word}</div>
      <div class="book-meaning">${item.ipa} · ${item.zh}</div>
      <div class="book-parts">
        <span class="part-tag o">${item.onset}</span>
        <span class="part-tag n">${item.nucleus}</span>
        ${item.coda ? `<span class="part-tag c">${item.coda}</span>` : ''}
        ${item.magicE ? `<span class="part-tag e">e(静音)</span>` : ''}
      </div>
    `;
    card.addEventListener('click', () => {
      sound.playTileSnap();
      sound.playWord(item.word, 60);
    });
    grid.appendChild(card);
  }
}

/* ==================== 事件绑定与键盘支持 ==================== */
function bindEvents() {
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playTileSnap();
      switchMode(btn.dataset.mode);
    });
  });

  document.getElementById('mute-btn').addEventListener('click', (e) => {
    const muted = sound.toggleMute();
    e.currentTarget.textContent = muted ? '🔇 静音' : '🔊 声音';
  });

  document.getElementById('speak-word-btn').addEventListener('click', () => {
    const w = getCurrentWordItem();
    sound.playWord(w.word);
  });

  document.getElementById('replay-win-btn').addEventListener('click', () => {
    const w = getCurrentWordItem();
    sound.playWord(w.word);
  });

  document.getElementById('next-word-btn').addEventListener('click', () => {
    sound.playTileSnap();
    goToNextWordOrFinishStation();
  });

  document.getElementById('magic-toggle-btn').addEventListener('click', () => {
    if (!challengeState) return;
    const w = getCurrentWordItem();
    const nextShort = !challengeState.magicPreviewShort;
    challengeState = {
      ...challengeState,
      magicPreviewShort: nextShort,
    };
    sound.playMagicSparkle(!nextShort);
    if (nextShort && w.minimalPair) {
      sound.playWord(w.minimalPair.shortWord, 120);
    } else {
      sound.playWord(w.word, 120);
    }
    renderWordStage();
  });

  document.getElementById('blend-slider').addEventListener('input', handleSliderInput);
  document.getElementById('blend-btn').addEventListener('click', triggerAnimatedBlendButton);

  document.getElementById('undo-btn').addEventListener('click', () => {
    if (!challengeState || challengeState.completed) return;
    const w = getCurrentWordItem();
    challengeState = removeCarTile(challengeState, w);
    sound.playRemove();
    renderWordStage();
  });

  document.getElementById('clear-btn').addEventListener('click', () => {
    if (!challengeState || challengeState.completed) return;
    const w = getCurrentWordItem();
    challengeState = clearAllUnlockedTiles(challengeState, w);
    sound.playRemove();
    renderWordStage();
  });

  document.getElementById('hint-btn').addEventListener('click', () => {
    if (!challengeState) return;
    const w = getCurrentWordItem();
    if (!challengeState.completed && !challengeState.hintUsed) {
      challengeState = { ...challengeState, hintUsed: true };
      stationHints += 1;
    }
    sound.playCarPuff('magicE');
    setFeedback(`💡 拼读提示：${w.tip}`, 'normal');
  });

  document.getElementById('coach-voice-btn').addEventListener('click', () => {
    const world = getWorldById(currentWorldId);
    sound.playVoice(world.voiceKey);
  });

  // 摩天轮控制
  document.getElementById('onset-prev').addEventListener('click', () => {
    wheelOnsetIdx = (wheelOnsetIdx - 1 + WHEEL_ONSETS.length) % WHEEL_ONSETS.length;
    sound.playWheelTick();
    renderWheelView(true);
  });
  document.getElementById('onset-next').addEventListener('click', () => {
    wheelOnsetIdx = (wheelOnsetIdx + 1) % WHEEL_ONSETS.length;
    sound.playWheelTick();
    renderWheelView(true);
  });
  document.getElementById('rime-prev').addEventListener('click', () => {
    wheelRimeIdx = (wheelRimeIdx - 1 + WHEEL_RIMES.length) % WHEEL_RIMES.length;
    sound.playWheelTick();
    renderWheelView(true);
  });
  document.getElementById('rime-next').addEventListener('click', () => {
    wheelRimeIdx = (wheelRimeIdx + 1) % WHEEL_RIMES.length;
    sound.playWheelTick();
    renderWheelView(true);
  });
  document.getElementById('wheel-random-btn').addEventListener('click', () => {
    wheelOnsetIdx = Math.floor(Math.random() * WHEEL_ONSETS.length);
    wheelRimeIdx = Math.floor(Math.random() * WHEEL_RIMES.length);
    renderWheelView(true);
  });

  // 通关弹窗控制
  document.getElementById('modal-replay-btn').addEventListener('click', () => {
    document.getElementById('station-modal').hidden = true;
    selectStation(currentStationId, true);
  });
  document.getElementById('modal-next-btn').addEventListener('click', () => {
    document.getElementById('station-modal').hidden = true;
    if (currentStationId < STATIONS.length) {
      selectStation(currentStationId + 1, true);
    } else {
      switchMode('wheel');
    }
  });

  // 全局键盘支持
  window.addEventListener('keydown', (e) => {
    const modal = document.getElementById('station-modal');
    if (!modal.hidden) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        document.getElementById('modal-next-btn').click();
      }
      return;
    }

    if (currentMode !== 'adventure') return;
    const w = getCurrentWordItem();

    if (e.key >= '1' && e.key <= '9') {
      const idx = Number(e.key) - 1;
      if (idx < w.choices.length && !challengeState.completed) {
        e.preventDefault();
        handleTileSelect(w.choices[idx]);
      }
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      document.getElementById('undo-btn').click();
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      document.getElementById('hint-btn').click();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      sound.playWord(w.word);
    } else if (e.key === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      if (challengeState.completed) {
        goToNextWordOrFinishStation();
      } else {
        triggerAnimatedBlendButton();
      }
    }
  });
}

function initGame() {
  updateHeaderBadges();
  bindEvents();
  selectStation(1, false);
  // 首次点击前不强行打断，保留清爽开场；用户点击列车长或发车即可听双语配音
}

initGame();
