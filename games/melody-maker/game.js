// 小小作曲家与节拍乐队 (melody-maker) - 交互音序器、森林动物乐队舞台动画与关卡编曲控制器

import {
  STEP_COUNT,
  BEATS_PER_BAR,
  BAR_COUNT,
  PITCHES,
  PITCH_ROWS_TOP_DOWN,
  DRUM_LANES,
  INSTRUMENTS,
  INSTRUMENT_IDS,
  CHORD_PROGRESSION,
  clampTempo,
  getBeatDurationSec,
  getTempoLabel,
  getChordForStep,
  cloneSequence,
  toggleNoteCell,
  toggleDrumCell,
  clearUnlockedCells,
  getActivePitchesAtStep,
  getActiveDrumsAtStep,
  encodeSongCode,
  decodeSongCode,
  generateInspirationSequence,
  evaluateMission,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, STUDIO_TEMPLATES } from './levels.js';
import { BandAudioEngine } from './audio.js';

const STORAGE_PROGRESS_KEY = 'lpi:melody-maker';
const STORAGE_STUDIO_KEY = 'lpi:melody-maker:studio';

const audio = new BandAudioEngine();

const reducedMotionQuery =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

// ==================== 全局运行状态 ====================
const app = {
  chapterId: 'ch1',
  levelId: 1,
  studioTemplateId: 'twinkle',
  seq: cloneSequence(LEVELS[0].initialState),
  studioBackup: cloneSequence(STUDIO_TEMPLATES[0].state),

  isPlaying: false,
  isDemoPlaying: false,
  currentStep: -1,
  stepTimer: null,

  attempts: 0,
  usedHint: false,
  wrongSteps: new Set(),
  progress: { starsByLevel: {}, totalStars: 0 },

  // 指针拖拽涂抹音格
  dragActive: false,
  dragTrackType: null, // 'note' | 'drum'
  dragTargetVal: true,
  dragVisited: new Set(),

  // 舞台动画状态
  musicianBounce: { bear: 0, bunny: 0, fox: 0, elephant: 0 },
  floatingNotes: [],
  rafId: null,
  lastFrameTime: 0,
};

// ==================== DOM 引用 ====================
const dom = {
  totalStars: document.getElementById('total-stars'),
  muteBtn: document.getElementById('mute-btn'),
  chapterStrip: document.getElementById('chapter-strip'),
  subStrip: document.getElementById('sub-strip'),
  missionBadge: document.getElementById('mission-badge'),
  missionTitle: document.getElementById('mission-title'),
  missionPrompt: document.getElementById('mission-prompt'),
  speakBtn: document.getElementById('speak-btn'),
  bandCanvas: document.getElementById('band-canvas'),
  beatReadout: document.getElementById('beat-readout'),
  chordReadout: document.getElementById('chord-readout'),
  demoBanner: document.getElementById('demo-banner'),
  seqHeaderRow: document.getElementById('seq-header-row'),
  pitchGrid: document.getElementById('pitch-grid'),
  drumGrid: document.getElementById('drum-grid'),
  playBtn: document.getElementById('play-btn'),
  demoBtn: document.getElementById('demo-btn'),
  resetBtn: document.getElementById('reset-btn'),
  checkBtn: document.getElementById('check-btn'),
  activeMusicianTag: document.getElementById('active-musician-tag'),
  instrumentGrid: document.getElementById('instrument-grid'),
  tempoLabel: document.getElementById('tempo-label'),
  tempoSlider: document.getElementById('tempo-slider'),
  tempoDec: document.getElementById('tempo-dec'),
  tempoInc: document.getElementById('tempo-inc'),
  chordProgChips: document.getElementById('chord-prog-chips'),
  chordBtn: document.getElementById('chord-btn'),
  auditionPiano: document.getElementById('audition-piano'),
  missionInspector: document.getElementById('mission-inspector'),
  theoryTitle: document.getElementById('theory-title'),
  theoryBody: document.getElementById('theory-body'),
  hintBtn: document.getElementById('hint-btn'),
  studioInspector: document.getElementById('studio-inspector'),
  inspireBtn: document.getElementById('inspire-btn'),
  studioClearBtn: document.getElementById('studio-clear-btn'),
  songCodeInput: document.getElementById('song-code-input'),
  copyCodeBtn: document.getElementById('copy-code-btn'),
  loadCodeBtn: document.getElementById('load-code-btn'),
  feedbackBox: document.getElementById('feedback-box'),
  nextLevelBtn: document.getElementById('next-level-btn'),
  winModal: document.getElementById('win-modal'),
  modalStars: document.getElementById('modal-stars'),
  modalMessage: document.getElementById('modal-message'),
  modalListenBtn: document.getElementById('modal-listen-btn'),
  modalNextBtn: document.getElementById('modal-next-btn'),
};

// DOM 缓存索引：加速 16 拍扫描与单元格刷新
const beatHeaderEls = new Array(STEP_COUNT);
const noteCellEls = Array.from({ length: PITCHES.length }, () => new Array(STEP_COUNT));
const drumCellEls = Array.from({ length: DRUM_LANES.length }, () => new Array(STEP_COUNT));
const pianoKeyEls = new Array(PITCHES.length);

// ==================== 本地存储 ====================
function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_PROGRESS_KEY) || '{}');
    app.progress = sanitizeProgress(raw, LEVELS.length);
  } catch {
    app.progress = { starsByLevel: {}, totalStars: 0 };
  }
  const savedCode = (() => {
    try {
      return localStorage.getItem(STORAGE_STUDIO_KEY) || '';
    } catch {
      return '';
    }
  })();
  if (savedCode) {
    const decoded = decodeSongCode(savedCode);
    if (decoded.ok) {
      app.studioBackup = decoded.state;
    }
  }
}

function saveProgress() {
  try {
    localStorage.setItem(
      STORAGE_PROGRESS_KEY,
      JSON.stringify({
        starsByLevel: app.progress.starsByLevel,
        stars: app.progress.starsByLevel,
        totalStars: app.progress.totalStars,
        completedLevels: Object.keys(app.progress.starsByLevel).length,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function saveStudioDraft() {
  if (app.chapterId !== 'studio') return;
  app.studioBackup = cloneSequence(app.seq);
  const code = encodeSongCode(app.seq);
  if (dom.songCodeInput && document.activeElement !== dom.songCodeInput) {
    dom.songCodeInput.value = code;
  }
  try {
    localStorage.setItem(STORAGE_STUDIO_KEY, code);
  } catch {
    // ignore
  }
}

function getCurrentLevel() {
  if (app.chapterId === 'studio') return null;
  return LEVELS.find((l) => l.id === app.levelId) || LEVELS[0];
}

// ==================== 构建固定网格与控件 ====================
function buildSequencerDOM() {
  // 1. 表头：4个小节 × 每小节4拍
  dom.seqHeaderRow.innerHTML = '';
  const corner = document.createElement('div');
  corner.className = 'seq-corner-label';
  corner.textContent = '简谱/唱名';
  dom.seqHeaderRow.appendChild(corner);

  for (let bar = 0; bar < BAR_COUNT; bar++) {
    const barWrap = document.createElement('div');
    barWrap.className = 'bar-header-group';

    const title = document.createElement('div');
    title.className = 'bar-title';
    title.textContent = `第${bar + 1}小节`;
    barWrap.appendChild(title);

    const beatsRow = document.createElement('div');
    beatsRow.className = 'bar-beats-row';
    for (let b = 0; b < BEATS_PER_BAR; b++) {
      const step = bar * BEATS_PER_BAR + b;
      const beatEl = document.createElement('div');
      beatEl.className = `beat-num${b === 0 ? ' is-downbeat' : ''}`;
      beatEl.textContent = String(step + 1);
      beatsRow.appendChild(beatEl);
      beatHeaderEls[step] = beatEl;
    }
    barWrap.appendChild(beatsRow);
    dom.seqHeaderRow.appendChild(barWrap);
  }

  // 2. 8行彩虹旋律网格（从高音 1̇ 到中音 1）
  dom.pitchGrid.innerHTML = '';
  for (let visualRow = 0; visualRow < PITCH_ROWS_TOP_DOWN.length; visualRow++) {
    const pitchIdx = PITCH_ROWS_TOP_DOWN[visualRow];
    const pitch = PITCHES[pitchIdx];

    const rowEl = document.createElement('div');
    rowEl.className = 'seq-track-row';
    rowEl.style.setProperty('--row-color', pitch.color);

    const headBtn = document.createElement('button');
    headBtn.type = 'button';
    headBtn.className = 'track-head pitch-head';
    headBtn.style.setProperty('--row-color', pitch.color);
    headBtn.title = `试听 ${pitch.nameZh} (${pitch.jianpu} / ${pitch.solfege})`;
    headBtn.setAttribute('aria-label', `试听音高 ${pitch.jianpu} ${pitch.solfege}`);
    headBtn.innerHTML = `<span class="head-jianpu">${pitch.jianpu}</span><span class="head-solfege">${pitch.solfege}</span>`;
    headBtn.addEventListener('click', () => {
      auditionPitch(pitchIdx);
    });
    rowEl.appendChild(headBtn);

    for (let bar = 0; bar < BAR_COUNT; bar++) {
      const barGroup = document.createElement('div');
      barGroup.className = 'bar-cells-group';
      for (let b = 0; b < BEATS_PER_BAR; b++) {
        const step = bar * BEATS_PER_BAR + b;
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'seq-cell note-cell';
        cell.style.setProperty('--row-color', pitch.color);
        cell.dataset.trackType = 'note';
        cell.dataset.pitch = String(pitchIdx);
        cell.dataset.step = String(step);
        cell.dataset.visualRow = String(visualRow);
        cell.setAttribute(
          'aria-label',
          `第${step + 1}拍 音高 ${pitch.jianpu} ${pitch.solfege}`,
        );
        cell.innerHTML = `<span class="cell-jianpu">${pitch.jianpu}</span><span class="cell-solfege">${pitch.solfege}</span>`;
        barGroup.appendChild(cell);
        noteCellEls[pitchIdx][step] = cell;
      }
      rowEl.appendChild(barGroup);
    }

    dom.pitchGrid.appendChild(rowEl);
  }

  // 3. 3行打击乐伴奏网格
  dom.drumGrid.innerHTML = '';
  for (let d = 0; d < DRUM_LANES.length; d++) {
    const lane = DRUM_LANES[d];
    const rowEl = document.createElement('div');
    rowEl.className = 'seq-track-row';
    rowEl.style.setProperty('--row-color', lane.color);

    const headBtn = document.createElement('button');
    headBtn.type = 'button';
    headBtn.className = 'track-head drum-head';
    headBtn.style.setProperty('--row-color', lane.color);
    headBtn.title = `试听 ${lane.label} (${lane.subLabel})`;
    headBtn.setAttribute('aria-label', `试听打击乐 ${lane.label}`);
    headBtn.innerHTML = `<span class="drum-head-icon">${lane.icon}</span><span class="drum-head-name">${lane.label}</span>`;
    headBtn.addEventListener('click', () => {
      auditionDrum(d);
    });
    rowEl.appendChild(headBtn);

    for (let bar = 0; bar < BAR_COUNT; bar++) {
      const barGroup = document.createElement('div');
      barGroup.className = 'bar-cells-group';
      for (let b = 0; b < BEATS_PER_BAR; b++) {
        const step = bar * BEATS_PER_BAR + b;
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'seq-cell drum-cell';
        cell.style.setProperty('--row-color', lane.color);
        cell.dataset.trackType = 'drum';
        cell.dataset.drum = String(d);
        cell.dataset.step = String(step);
        cell.dataset.visualRow = String(PITCHES.length + d);
        cell.setAttribute('aria-label', `第${step + 1}拍 ${lane.label}`);
        cell.innerHTML = `<span class="cell-jianpu">${lane.soundWord}</span><span class="cell-solfege">${lane.subLabel}</span>`;
        barGroup.appendChild(cell);
        drumCellEls[d][step] = cell;
      }
      rowEl.appendChild(barGroup);
    }

    dom.drumGrid.appendChild(rowEl);
  }
}

function buildControlsDOM() {
  // 主奏乐器切换
  dom.instrumentGrid.innerHTML = '';
  for (const id of INSTRUMENT_IDS) {
    const inst = INSTRUMENTS[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'inst-btn';
    btn.dataset.inst = id;
    btn.textContent = `${inst.icon} ${inst.shortLabel}`;
    btn.addEventListener('click', () => {
      app.seq.instrument = id;
      auditionPitch(4); // 试听清亮 5 (sol)
      saveStudioDraft();
      renderInstrumentAndTempo();
    });
    dom.instrumentGrid.appendChild(btn);
  }

  // 彩虹试音琴键（1 -> 1̇ 从左到右符合钢琴直觉）
  dom.auditionPiano.innerHTML = '';
  for (let p = 0; p < PITCHES.length; p++) {
    const pitch = PITCHES[p];
    const keyBtn = document.createElement('button');
    keyBtn.type = 'button';
    keyBtn.className = 'piano-key';
    keyBtn.style.setProperty('--key-color', pitch.color);
    keyBtn.setAttribute('aria-label', `试音琴键 ${pitch.jianpu} ${pitch.solfege}`);
    keyBtn.innerHTML = `<span class="key-jianpu">${pitch.jianpu}</span><span class="key-solfege">${pitch.solfege}</span>`;
    keyBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      auditionPitch(p);
    });
    dom.auditionPiano.appendChild(keyBtn);
    pianoKeyEls[p] = keyBtn;
  }
}

// ==================== 渲染视图 ====================
function renderNavigation() {
  dom.totalStars.textContent = `⭐ ${app.progress.totalStars} / ${LEVELS.length * 3}`;

  dom.chapterStrip.innerHTML = '';
  for (const ch of CHAPTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chapter-tab${ch.isStudio ? ' studio-tab' : ''}${app.chapterId === ch.id ? ' active' : ''}`;
    btn.textContent = ch.shortTitle;
    btn.addEventListener('click', () => switchChapter(ch.id));
    dom.chapterStrip.appendChild(btn);
  }

  dom.subStrip.innerHTML = '';
  if (app.chapterId === 'studio') {
    for (const tpl of STUDIO_TEMPLATES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sub-pill${app.studioTemplateId === tpl.id ? ' active' : ''}`;
      btn.textContent = tpl.label;
      btn.addEventListener('click', () => loadStudioTemplate(tpl.id));
      dom.subStrip.appendChild(btn);
    }
  } else {
    const chLevels = LEVELS.filter((l) => l.chapterId === app.chapterId);
    for (const lv of chLevels) {
      const stars = app.progress.starsByLevel[lv.id] || 0;
      const starStr = stars > 0 ? '⭐'.repeat(stars) : '☆';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sub-pill${app.levelId === lv.id ? ' active' : ''}`;
      btn.innerHTML = `<span>${lv.code} ${lv.title}</span><span class="sub-pill-stars">${starStr}</span>`;
      btn.addEventListener('click', () => selectLevel(lv.id, false));
      dom.subStrip.appendChild(btn);
    }
  }
}

function renderMissionAndPanels() {
  const isStudio = app.chapterId === 'studio';
  const lv = getCurrentLevel();

  if (isStudio) {
    dom.missionBadge.textContent = '自由创作';
    dom.missionTitle.textContent = '🎼 自由创作录音室';
    dom.missionPrompt.textContent =
      '自由点亮彩虹简谱音格与三轨打击乐，随时切换四种乐器与温暖和弦伴奏！满意后复制下方「乐谱口令」就能保存或分享给好朋友！';
    dom.demoBtn.hidden = true;
    dom.checkBtn.hidden = true;
    dom.resetBtn.textContent = '🧹 清空画布';
    dom.missionInspector.hidden = true;
    dom.studioInspector.hidden = false;
    dom.nextLevelBtn.hidden = true;
    dom.songCodeInput.value = encodeSongCode(app.seq);
  } else if (lv) {
    dom.missionBadge.textContent = lv.badge;
    dom.missionTitle.textContent = `${lv.code} ${lv.title}`;
    dom.missionPrompt.textContent = lv.prompt;
    dom.demoBtn.hidden = !lv.hasDemo;
    dom.checkBtn.hidden = false;
    dom.resetBtn.textContent = '🧹 重置待填格';
    dom.missionInspector.hidden = false;
    dom.studioInspector.hidden = true;
    dom.theoryTitle.textContent = lv.theoryCard.title;
    dom.theoryBody.textContent = lv.theoryCard.body;
  }

  renderInstrumentAndTempo();
  renderGridCells();
}

function renderInstrumentAndTempo() {
  const inst = INSTRUMENTS[app.seq.instrument] || INSTRUMENTS.piano;
  dom.activeMusicianTag.textContent = `${inst.icon} ${inst.musicianName}`;
  for (const btn of dom.instrumentGrid.querySelectorAll('.inst-btn')) {
    btn.classList.toggle('active', btn.dataset.inst === app.seq.instrument);
  }

  const bpm = clampTempo(app.seq.bpm);
  dom.tempoSlider.value = String(bpm);
  dom.tempoLabel.textContent = `${bpm} BPM · ${getTempoLabel(bpm)}`;

  const chordOn = Boolean(app.seq.chordsEnabled);
  dom.chordBtn.classList.toggle('on', chordOn);
  dom.chordBtn.setAttribute('aria-pressed', String(chordOn));
  dom.chordBtn.textContent = chordOn ? '✨ 已开启' : '关闭';

  updateHudReadout();
}

function updateHudReadout() {
  const displayStep = app.currentStep >= 0 ? app.currentStep + 1 : 1;
  dom.beatReadout.textContent = `🎵 节拍 ${displayStep} / ${STEP_COUNT}`;

  const activeBar = app.currentStep >= 0 ? Math.floor(app.currentStep / BEATS_PER_BAR) : -1;
  if (app.seq.chordsEnabled) {
    const chord = getChordForStep(app.currentStep >= 0 ? app.currentStep : 0);
    dom.chordReadout.textContent = `🌈 伴奏和弦：${chord.symbol} (${chord.label})`;
  } else {
    dom.chordReadout.textContent = '🌈 伴奏和弦：关闭';
  }

  for (const chip of dom.chordProgChips.querySelectorAll('em')) {
    const barIdx = Number(chip.dataset.bar);
    chip.classList.toggle('active-chord', Boolean(app.seq.chordsEnabled && barIdx === activeBar));
  }

  dom.demoBanner.hidden = !app.isDemoPlaying;
  dom.playBtn.classList.toggle('playing', app.isPlaying && !app.isDemoPlaying);
  dom.playBtn.textContent = app.isPlaying && !app.isDemoPlaying ? '⏹ 停止播放' : '▶ 播放乐曲';
  dom.demoBtn.classList.toggle('playing', app.isDemoPlaying);
  dom.demoBtn.textContent = app.isDemoPlaying ? '⏹ 停止示范' : '👂 听示范旋律';
}

function renderGridCells() {
  const lv = getCurrentLevel();
  const focusSet = new Set(lv?.focusSteps || []);

  for (let s = 0; s < STEP_COUNT; s++) {
    const isPlayhead = s === app.currentStep;
    const isFocus = focusSet.has(s);
    const isWrong = app.wrongSteps.has(s);

    const beatEl = beatHeaderEls[s];
    if (beatEl) {
      beatEl.classList.toggle('is-focus', isFocus);
      beatEl.classList.toggle('is-playhead', isPlayhead);
    }

    const lockWholeNoteStep = app.seq.lockedNoteSteps.includes(s);
    for (let p = 0; p < PITCHES.length; p++) {
      const cell = noteCellEls[p][s];
      const active = Boolean(app.seq.notes[p][s]);
      const locked = Boolean(app.seq.lockedNotes[p][s] || lockWholeNoteStep);
      cell.classList.toggle('is-active', active);
      cell.classList.toggle('is-locked', locked);
      cell.classList.toggle('is-focus', isFocus && !locked);
      cell.classList.toggle('is-playhead', isPlayhead);
      cell.classList.toggle('is-wrong', isWrong && !locked);
      cell.setAttribute('aria-pressed', String(active));
    }

    const lockWholeDrumStep = app.seq.lockedDrumSteps.includes(s);
    for (let d = 0; d < DRUM_LANES.length; d++) {
      const cell = drumCellEls[d][s];
      const active = Boolean(app.seq.drums[d][s]);
      const locked = Boolean(app.seq.lockedDrums[d][s] || lockWholeDrumStep);
      cell.classList.toggle('is-active', active);
      cell.classList.toggle('is-locked', locked);
      cell.classList.toggle('is-focus', isFocus && !locked && lv?.rule?.type !== 'exact_notes');
      cell.classList.toggle('is-playhead', isPlayhead);
      cell.classList.toggle('is-wrong', isWrong && !locked);
      cell.setAttribute('aria-pressed', String(active));
    }
  }
}

function setFeedback(text, tone = 'neutral') {
  dom.feedbackBox.textContent = text;
  dom.feedbackBox.classList.remove('ok', 'warn');
  if (tone === 'ok') dom.feedbackBox.classList.add('ok');
  if (tone === 'warn') dom.feedbackBox.classList.add('warn');
}

// ==================== 音频试听与舞台跳动触发 ====================
function triggerMusicianBounce(musicianId, color = '#fbbf24', symbol = '♪') {
  app.musicianBounce[musicianId] = 1.0;
  if (reducedMotionQuery.matches) return;
  const slotIndex = { bear: 0, bunny: 1, fox: 2, elephant: 3 }[musicianId] ?? 0;
  if (app.floatingNotes.length < 18) {
    app.floatingNotes.push({
      xRatio: 0.14 + slotIndex * 0.24 + (Math.random() - 0.5) * 0.05,
      y: 62,
      vy: 28 + Math.random() * 18,
      life: 1.0,
      color,
      symbol,
    });
  }
}

function auditionPitch(pitchIndex) {
  const pitch = PITCHES[pitchIndex];
  if (!pitch) return;
  const instId = app.seq.instrument;
  audio.playNote(pitchIndex, instId, 0.42, 1.0);

  const musicianId = INSTRUMENTS[instId]?.musicianId || 'bear';
  triggerMusicianBounce(musicianId, pitch.color, pitchIndex >= 4 ? '♫' : '♪');

  const keyEl = pianoKeyEls[pitchIndex];
  if (keyEl) {
    keyEl.classList.add('pressed');
    setTimeout(() => keyEl.classList.remove('pressed'), 150);
  }
}

function auditionDrum(drumIndex) {
  const lane = DRUM_LANES[drumIndex];
  if (!lane) return;
  audio.playDrum(drumIndex);
  triggerMusicianBounce('elephant', lane.color, '✦');
}

// ==================== 16拍循环播放器（支持学生作品与零剧透示范旋律） ====================
function stopPlayback() {
  if (app.stepTimer) {
    clearTimeout(app.stepTimer);
    app.stepTimer = null;
  }
  app.isPlaying = false;
  app.isDemoPlaying = false;
  app.currentStep = -1;
  updateHudReadout();
  renderGridCells();
}

function startPlayback(demoMode = false) {
  const lv = getCurrentLevel();
  if (demoMode && (!lv || !lv.targetState)) return;

  stopPlayback();
  audio.init();

  app.isPlaying = true;
  app.isDemoPlaying = demoMode;
  app.currentStep = -1;

  const scheduleNextBeat = () => {
    if (!app.isPlaying) return;
    const nextStep = app.currentStep + 1;

    // 示范旋律播放满 16 拍后自动停下，方便孩子立刻作答
    if (app.isDemoPlaying && nextStep >= STEP_COUNT) {
      stopPlayback();
      setFeedback('示范旋律播放完毕！回想刚才发光拍位的音高走向，点亮格子试试吧！', 'neutral');
      return;
    }

    app.currentStep = nextStep % STEP_COUNT;
    const activeState = app.isDemoPlaying && lv ? lv.targetState : app.seq;
    const bpm = clampTempo(activeState.bpm || app.seq.bpm);
    const beatDurSec = getBeatDurationSec(bpm);

    playSequenceStep(activeState, app.currentStep, beatDurSec);
    updateHudReadout();
    renderGridCells();

    app.stepTimer = setTimeout(scheduleNextBeat, beatDurSec * 1000);
  };

  scheduleNextBeat();
}

function playSequenceStep(sourceSeq, step, beatDurSec) {
  const pitches = getActivePitchesAtStep(sourceSeq, step);
  const instId = sourceSeq.instrument || 'piano';
  const musicianId = INSTRUMENTS[instId]?.musicianId || 'bear';

  if (pitches.length > 0) {
    const polyScale = pitches.length > 1 ? 0.82 : 1.0;
    for (const p of pitches) {
      audio.playNote(p, instId, beatDurSec * 0.92, polyScale);
    }
    const topPitch = PITCHES[pitches[pitches.length - 1]];
    triggerMusicianBounce(musicianId, topPitch.color, pitches.length > 1 ? '♬' : '♪');
  }

  const drums = getActiveDrumsAtStep(sourceSeq, step);
  if (drums.length > 0) {
    for (const d of drums) {
      audio.playDrum(d);
    }
    triggerMusicianBounce('elephant', '#f59e0b', '✦');
  }

  if (sourceSeq.chordsEnabled && (step % BEATS_PER_BAR === 0 || step % BEATS_PER_BAR === 2)) {
    const chord = getChordForStep(step);
    const isDownbeat = step % BEATS_PER_BAR === 0;
    audio.playChord(chord.notesHz, isDownbeat ? beatDurSec * 1.9 : beatDurSec * 0.85, isDownbeat);
    if (isDownbeat) {
      triggerMusicianBounce('fox', '#818cf8', '♫');
    }
  }
}

// ==================== 格子点击与拖拽涂画 ====================
function applyCellInteraction(cellEl, isInitialPress) {
  if (!cellEl) return;
  const trackType = cellEl.dataset.trackType;
  const step = Number(cellEl.dataset.step);
  if (!Number.isInteger(step)) return;

  if (isInitialPress) {
    app.dragTrackType = trackType;
    app.dragVisited.clear();
  } else if (trackType !== app.dragTrackType) {
    return;
  }

  const cellKey = `${trackType}:${cellEl.dataset.pitch ?? cellEl.dataset.drum}:${step}`;
  if (app.dragVisited.has(cellKey)) return;
  app.dragVisited.add(cellKey);

  app.wrongSteps.clear();
  dom.nextLevelBtn.hidden = true;

  if (trackType === 'note') {
    const pitchIdx = Number(cellEl.dataset.pitch);
    const forceVal = isInitialPress ? undefined : app.dragTargetVal;
    const res = toggleNoteCell(app.seq, pitchIdx, step, forceVal);
    if (res.locked) {
      if (isInitialPress) {
        if (res.active) auditionPitch(pitchIdx);
        else audio.playLockedTick();
        setFeedback('🔒 这一拍是原曲固定乐句，请在发光的待填拍位上点亮音符哦！', 'warn');
      }
      return;
    }
    app.seq = res.state;
    if (isInitialPress) {
      app.dragTargetVal = res.active;
    }
    if (res.active || isInitialPress) {
      auditionPitch(pitchIdx);
    }
    saveStudioDraft();
    renderGridCells();
    return;
  }

  if (trackType === 'drum') {
    const drumIdx = Number(cellEl.dataset.drum);
    const forceVal = isInitialPress ? undefined : app.dragTargetVal;
    const res = toggleDrumCell(app.seq, drumIdx, step, forceVal);
    if (res.locked) {
      if (isInitialPress) {
        if (res.active) auditionDrum(drumIdx);
        else audio.playLockedTick();
        setFeedback('🔒 这段示范鼓点已锁定，请在未锁定的小节编配鼓点吧！', 'warn');
      }
      return;
    }
    app.seq = res.state;
    if (isInitialPress) {
      app.dragTargetVal = res.active;
    }
    if (res.active || isInitialPress) {
      auditionDrum(drumIdx);
    }
    saveStudioDraft();
    renderGridCells();
  }
}

// ==================== 篇章、关卡与自由创作室逻辑 ====================
function switchChapter(chapterId) {
  stopPlayback();
  app.chapterId = chapterId;
  app.wrongSteps.clear();
  dom.winModal.hidden = true;

  const ch = CHAPTERS.find((c) => c.id === chapterId);
  if (ch?.voiceKey) {
    audio.speak(ch.voiceKey);
  }

  if (chapterId === 'studio') {
    app.seq = cloneSequence(app.studioBackup);
    renderNavigation();
    renderMissionAndPanels();
    setFeedback('欢迎来到自由创作录音室！选一首儿歌模板改造，或摇出随机灵感开始创作吧！', 'neutral');
    return;
  }

  const chLevels = LEVELS.filter((l) => l.chapterId === chapterId);
  const firstUnfinished = chLevels.find((l) => !app.progress.starsByLevel[l.id]) || chLevels[0];
  selectLevel(firstUnfinished.id, true);
}

function selectLevel(levelId, skipChapterVoice = false) {
  stopPlayback();
  const lv = LEVELS.find((l) => l.id === levelId) || LEVELS[0];
  app.chapterId = lv.chapterId;
  app.levelId = lv.id;
  app.seq = cloneSequence(lv.initialState);
  app.attempts = 0;
  app.usedHint = false;
  app.wrongSteps.clear();
  dom.winModal.hidden = true;
  dom.nextLevelBtn.hidden = true;

  renderNavigation();
  renderMissionAndPanels();
  setFeedback(
    lv.hasDemo
      ? '先点击「👂 听示范旋律」仔细听，再点亮发光拍位上的音符或鼓点吧！'
      : '点亮音符或鼓点后按「▶ 播放乐曲」试听，满意就点「✅ 检验作品」！',
    'neutral',
  );

  if (!skipChapterVoice && lv.voiceTipKey) {
    // 关卡切换保持安静轻巧，可随时点“读题”收听
  }
}

function loadStudioTemplate(templateId) {
  stopPlayback();
  const tpl = STUDIO_TEMPLATES.find((t) => t.id === templateId) || STUDIO_TEMPLATES[0];
  app.studioTemplateId = tpl.id;
  app.seq = cloneSequence(tpl.state);
  saveStudioDraft();
  renderNavigation();
  renderMissionAndPanels();
  setFeedback(`已载入「${tpl.label}」乐谱！点击「▶ 播放乐曲」听听看，也可以随意改编音符与乐器！`, 'ok');
}

function handleCheckMission() {
  const lv = getCurrentLevel();
  if (!lv) return;

  app.attempts += 1;
  const result = evaluateMission(lv, app.seq, {
    attempts: app.attempts,
    usedHint: app.usedHint,
  });

  if (!result.passed) {
    app.wrongSteps = new Set(result.wrongSteps || []);
    renderGridCells();
    setFeedback(`💡 ${result.feedback}`, 'warn');
    audio.speak('wrong');
    return;
  }

  app.wrongSteps.clear();
  renderGridCells();

  const prevStars = app.progress.starsByLevel[lv.id] || 0;
  if (result.stars > prevStars) {
    app.progress.starsByLevel[lv.id] = result.stars;
    app.progress = sanitizeProgress(app.progress, LEVELS.length);
    saveProgress();
  }

  renderNavigation();
  setFeedback(`🎉 ${result.feedback}`, 'ok');
  dom.nextLevelBtn.hidden = false;

  audio.playWinFanfare();
  audio.speak('win');

  dom.modalStars.textContent = '⭐'.repeat(result.stars) + '☆'.repeat(3 - result.stars);
  dom.modalMessage.textContent = result.feedback;
  dom.modalNextBtn.textContent = lv.id < LEVELS.length ? '下一关挑战 ➔' : '进入自由创作录音室 🎼';
  dom.winModal.hidden = false;
}

function goNextLevel() {
  dom.winModal.hidden = true;
  if (app.levelId < LEVELS.length) {
    selectLevel(app.levelId + 1, false);
  } else {
    switchChapter('studio');
  }
}

// ==================== 森林动物乐队 Canvas 舞台绘制 ====================
function drawBandStage(nowMs) {
  const canvas = dom.bandCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dt = Math.min(0.05, Math.max(0.001, (nowMs - (app.lastFrameTime || nowMs)) / 1000));
  app.lastFrameTime = nowMs;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 760;
  const cssH = canvas.clientHeight || Math.round((cssW * 120) / 760);
  const targetW = Math.max(300, Math.round(cssW * dpr));
  const targetH = Math.max(84, Math.round(cssH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(targetW / 760, targetH / 120);

  // 1. 星空天鹅绒幕布与木质舞台地板
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 92);
  skyGrad.addColorStop(0, '#171430');
  skyGrad.addColorStop(1, '#28224f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 760, 92);

  // 舞台星光点缀
  ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
  const stars = [
    [42, 18, 2], [136, 26, 1.6], [248, 14, 2.2], [380, 22, 1.8],
    [504, 16, 2.1], [622, 24, 1.7], [718, 17, 2],
  ];
  for (const [sx, sy, sr] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 桦木舞台地板
  const woodGrad = ctx.createLinearGradient(0, 90, 0, 120);
  woodGrad.addColorStop(0, '#6d4c3d');
  woodGrad.addColorStop(1, '#493127');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 90, 760, 30);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
  ctx.fillRect(0, 90, 760, 2);

  // 底部 16 拍舞台脚光灯带（与下方 16 格音序器拍点实时呼应）
  const stripLeft = 68;
  const stripWidth = 668;
  const lampGap = stripWidth / STEP_COUNT;
  for (let s = 0; s < STEP_COUNT; s++) {
    const lx = stripLeft + s * lampGap + lampGap * 0.5;
    const isNow = s === app.currentStep;
    ctx.beginPath();
    ctx.arc(lx, 111, isNow ? 4.8 : 2.9, 0, Math.PI * 2);
    ctx.fillStyle = isNow
      ? '#fbbf24'
      : s % 4 === 0
        ? 'rgba(253, 230, 138, 0.45)'
        : 'rgba(255, 255, 255, 0.18)';
    ctx.fill();
  }

  // 2. 四位动物乐手绘制与弹跳物理衰减
  const activeInst = app.seq.instrument;
  const musicians = [
    {
      id: 'bear',
      x: 118,
      title: '🎹 小熊钢琴手',
      fur: '#b4693e',
      ear: '#7c4324',
      cheek: '#fda4af',
      active: activeInst === 'piano',
    },
    {
      id: 'bunny',
      x: 292,
      title: '🔔 小兔木琴师',
      fur: '#f8fafc',
      ear: '#fbcfe8',
      cheek: '#f9a8d4',
      active: activeInst === 'xylophone',
    },
    {
      id: 'fox',
      x: 468,
      title: activeInst === 'brass' ? '🎺 小狐铜管手' : '🎸 小狐吉他手',
      fur: '#f97316',
      ear: '#7c2d12',
      cheek: '#fed7aa',
      active: activeInst === 'ukulele' || activeInst === 'brass',
    },
    {
      id: 'elephant',
      x: 642,
      title: '🥁 小象鼓手',
      fur: '#7dd3fc',
      ear: '#38bdf8',
      cheek: '#fda4af',
      active: true,
    },
  ];

  for (const m of musicians) {
    const bounceVal = app.musicianBounce[m.id] || 0;
    app.musicianBounce[m.id] = Math.max(0, bounceVal - dt * 3.8);
    const jumpY = reducedMotionQuery.matches ? 0 : Math.sin(bounceVal * Math.PI) * 11;
    const idleBob =
      !reducedMotionQuery.matches && app.isPlaying
        ? Math.sin(nowMs * 0.008 + m.x) * 1.8
        : 0;
    const cy = 62 - jumpY + idleBob;

    // 聚光灯柱
    if (m.active || bounceVal > 0.1) {
      const spot = ctx.createRadialGradient(m.x, 66, 8, m.x, 72, 62);
      spot.addColorStop(0, bounceVal > 0.1 ? 'rgba(251, 191, 36, 0.30)' : 'rgba(165, 180, 252, 0.14)');
      spot.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = spot;
      ctx.beginPath();
      ctx.arc(m.x, 68, 60, 0, Math.PI * 2);
      ctx.fill();
    }

    // 动物耳朵与可爱脸庞
    if (m.id === 'bear') {
      ctx.fillStyle = m.fur;
      ctx.beginPath();
      ctx.arc(m.x - 16, cy - 17, 8, 0, Math.PI * 2);
      ctx.arc(m.x + 16, cy - 17, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = m.ear;
      ctx.beginPath();
      ctx.arc(m.x - 16, cy - 17, 4.2, 0, Math.PI * 2);
      ctx.arc(m.x + 16, cy - 17, 4.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (m.id === 'bunny') {
      ctx.fillStyle = m.fur;
      ctx.beginPath();
      ctx.ellipse(m.x - 10, cy - 26, 5.5, 14, -0.12, 0, Math.PI * 2);
      ctx.ellipse(m.x + 10, cy - 26, 5.5, 14, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = m.ear;
      ctx.beginPath();
      ctx.ellipse(m.x - 10, cy - 26, 2.8, 9, -0.12, 0, Math.PI * 2);
      ctx.ellipse(m.x + 10, cy - 26, 2.8, 9, 0.12, 0, Math.PI * 2);
      ctx.fill();
    } else if (m.id === 'fox') {
      ctx.fillStyle = m.fur;
      ctx.beginPath();
      ctx.moveTo(m.x - 21, cy - 8);
      ctx.lineTo(m.x - 15, cy - 28);
      ctx.lineTo(m.x - 4, cy - 16);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(m.x + 21, cy - 8);
      ctx.lineTo(m.x + 15, cy - 28);
      ctx.lineTo(m.x + 4, cy - 16);
      ctx.fill();
    } else if (m.id === 'elephant') {
      ctx.fillStyle = m.ear;
      ctx.beginPath();
      ctx.ellipse(m.x - 23, cy - 2, 10, 14, -0.2, 0, Math.PI * 2);
      ctx.ellipse(m.x + 23, cy - 2, 10, 14, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 圆润头像
    ctx.fillStyle = m.fur;
    ctx.beginPath();
    ctx.arc(m.x, cy - 2, 20, 0, Math.PI * 2);
    ctx.fill();

    // 眼睛与开心笑脸
    ctx.fillStyle = '#1e1b38';
    if (bounceVal > 0.35) {
      // 演奏时弯弯笑眼
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#1e1b38';
      ctx.beginPath();
      ctx.arc(m.x - 7, cy - 4, 3.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(m.x + 7, cy - 4, 3.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(m.x - 7, cy - 5, 2.5, 0, Math.PI * 2);
      ctx.arc(m.x + 7, cy - 5, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 红扑扑脸颊
    ctx.fillStyle = m.cheek;
    ctx.beginPath();
    ctx.arc(m.x - 12, cy + 1, 3.4, 0, Math.PI * 2);
    ctx.arc(m.x + 12, cy + 1, 3.4, 0, Math.PI * 2);
    ctx.fill();

    // 鼻子/嘴巴
    if (m.id === 'elephant') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x, cy + 1);
      ctx.quadraticCurveTo(m.x + 6, cy + 11, m.x + 11, cy + 6);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#1e1b38';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(m.x, cy + 2, 4, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    // 前方迷你乐器台徽标与姓名牌
    ctx.fillStyle = m.active ? 'rgba(15, 23, 42, 0.86)' : 'rgba(15, 23, 42, 0.56)';
    ctx.beginPath();
    ctx.roundRect(m.x - 54, 79, 108, 18, 9);
    ctx.fill();
    if (m.active && m.id !== 'elephant') {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    ctx.fillStyle = m.active ? '#fef08a' : '#cbd5e1';
    ctx.font = 'bold 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.title, m.x, 88);
  }

  // 3. 飘浮彩色音符粒子
  for (let i = app.floatingNotes.length - 1; i >= 0; i--) {
    const fn = app.floatingNotes[i];
    fn.y -= fn.vy * dt;
    fn.life -= dt * 1.35;
    if (fn.life <= 0) {
      app.floatingNotes.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = Math.max(0, fn.life);
    ctx.fillStyle = fn.color;
    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(fn.symbol, fn.xRatio * 760, fn.y);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function startStageLoop() {
  const tick = (now) => {
    drawBandStage(now);
    app.rafId = requestAnimationFrame(tick);
  };
  app.rafId = requestAnimationFrame(tick);
}

// ==================== 事件绑定 ====================
function bindEvents() {
  // 网格点击与拖拽涂抹
  const seqCard = document.getElementById('sequencer-card');
  seqCard.addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('.seq-cell');
    if (!cell) return;
    e.preventDefault();
    app.dragActive = true;
    applyCellInteraction(cell, true);
  });

  window.addEventListener('pointermove', (e) => {
    if (!app.dragActive) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const cell = target?.closest?.('.seq-cell');
    if (cell) {
      applyCellInteraction(cell, false);
    }
  });

  const endDrag = () => {
    app.dragActive = false;
    app.dragTrackType = null;
    app.dragVisited.clear();
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // 点击舞台小动物切换乐器或打鼓互动
  dom.bandCanvas.addEventListener('click', (e) => {
    const rect = dom.bandCanvas.getBoundingClientRect();
    const ratioX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (ratioX < 0.26) {
      app.seq.instrument = 'piano';
      auditionPitch(0);
    } else if (ratioX < 0.5) {
      app.seq.instrument = 'xylophone';
      auditionPitch(2);
    } else if (ratioX < 0.74) {
      app.seq.instrument = app.seq.instrument === 'ukulele' ? 'brass' : 'ukulele';
      auditionPitch(4);
    } else {
      auditionDrum(0);
      setTimeout(() => auditionDrum(1), 110);
    }
    saveStudioDraft();
    renderInstrumentAndTempo();
  });

  // 静音开关与读题
  dom.muteBtn.addEventListener('click', () => {
    const muted = audio.toggleMute();
    dom.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
  });

  dom.speakBtn.addEventListener('click', () => {
    const lv = getCurrentLevel();
    if (app.chapterId === 'studio') {
      audio.speak('studio');
    } else if (lv) {
      audio.speak(lv.voiceTipKey, lv.prompt);
    }
  });

  // 底部播放、示范、重置、校验
  dom.playBtn.addEventListener('click', () => {
    if (app.isPlaying && !app.isDemoPlaying) {
      stopPlayback();
    } else {
      startPlayback(false);
    }
  });

  dom.demoBtn.addEventListener('click', () => {
    if (app.isDemoPlaying) {
      stopPlayback();
    } else {
      audio.stopVoice();
      startPlayback(true);
      setFeedback('👂 正在播放示范旋律，仔细听发光拍位的音高起伏，对比你的编曲吧！', 'neutral');
    }
  });

  dom.resetBtn.addEventListener('click', () => {
    stopPlayback();
    app.wrongSteps.clear();
    if (app.chapterId === 'studio') {
      loadStudioTemplate('blank');
    } else {
      app.seq = clearUnlockedCells(app.seq);
      renderGridCells();
      setFeedback('已清空所有待填格子，保留了原曲锁定音符，重新大展身手吧！', 'neutral');
    }
  });

  dom.checkBtn.addEventListener('click', handleCheckMission);
  dom.nextLevelBtn.addEventListener('click', goNextLevel);

  // 速度与和弦伴奏
  const updateBpm = (newBpm) => {
    app.seq.bpm = clampTempo(newBpm);
    saveStudioDraft();
    renderInstrumentAndTempo();
  };
  dom.tempoSlider.addEventListener('input', () => updateBpm(dom.tempoSlider.value));
  dom.tempoDec.addEventListener('click', () => updateBpm(app.seq.bpm - 5));
  dom.tempoInc.addEventListener('click', () => updateBpm(app.seq.bpm + 5));

  dom.chordBtn.addEventListener('click', () => {
    app.seq.chordsEnabled = !app.seq.chordsEnabled;
    if (app.seq.chordsEnabled) {
      audio.playChord(CHORD_PROGRESSION[0].notesHz, 0.75, true);
      triggerMusicianBounce('fox', '#818cf8', '♫');
    }
    saveStudioDraft();
    renderInstrumentAndTempo();
  });

  // 关卡提示按钮
  dom.hintBtn.addEventListener('click', () => {
    const lv = getCurrentLevel();
    if (!lv) return;
    app.usedHint = true;
    setFeedback(`💡 提示：${lv.hint}`, 'warn');
    audio.speak('hint');
  });

  // 自由创作室：随机灵感 & 口令复制导入
  dom.inspireBtn.addEventListener('click', () => {
    stopPlayback();
    app.studioTemplateId = '';
    app.seq = generateInspirationSequence();
    saveStudioDraft();
    renderNavigation();
    renderMissionAndPanels();
    setFeedback('🎲 已为你生成一段全新五声音阶灵感旋律与鼓点！按「▶ 播放乐曲」听听看吧！', 'ok');
    startPlayback(false);
  });

  dom.studioClearBtn.addEventListener('click', () => {
    loadStudioTemplate('blank');
  });

  dom.copyCodeBtn.addEventListener('click', async () => {
    const code = encodeSongCode(app.seq);
    dom.songCodeInput.value = code;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        dom.songCodeInput.select();
        document.execCommand('copy');
      }
      setFeedback('✅ 乐谱口令已复制！把口令发给同学粘贴导入，就能听见你的作品啦！', 'ok');
    } catch {
      dom.songCodeInput.select();
      setFeedback('已选中乐谱口令，按 Ctrl+C / ⌘+C 即可复制分享！', 'ok');
    }
  });

  dom.loadCodeBtn.addEventListener('click', () => {
    stopPlayback();
    const raw = dom.songCodeInput.value;
    const res = decodeSongCode(raw);
    if (!res.ok) {
      setFeedback(`⚠️ ${res.error}`, 'warn');
      return;
    }
    app.studioTemplateId = '';
    app.seq = res.state;
    saveStudioDraft();
    renderNavigation();
    renderMissionAndPanels();
    audio.playWinFanfare();
    setFeedback('🎉 乐谱口令导入成功！点击「▶ 播放乐曲」欣赏作品吧！', 'ok');
  });

  // 弹窗按钮
  dom.modalListenBtn.addEventListener('click', () => {
    dom.winModal.hidden = true;
    startPlayback(false);
  });
  dom.modalNextBtn.addEventListener('click', goNextLevel);

  // 全键盘支持：1~8 弹奏彩虹音阶，Z/X/C 打鼓，Space 播放/暂停，方向键网格导航
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (app.isPlaying) stopPlayback();
      else startPlayback(false);
      return;
    }

    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.key >= '1' && e.key <= '8') {
        e.preventDefault();
        const pitchIdx = Number(e.key) - 1;
        auditionPitch(pitchIdx);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'z') {
        auditionDrum(0);
        return;
      }
      if (lower === 'x') {
        auditionDrum(1);
        return;
      }
      if (lower === 'c') {
        auditionDrum(2);
        return;
      }
    }

    // 在网格单元格聚焦时支持上下左右方向键移动与回车点亮
    const focusedCell = document.activeElement?.classList?.contains('seq-cell')
      ? document.activeElement
      : null;
    if (focusedCell) {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyCellInteraction(focusedCell, true);
        return;
      }
      const row = Number(focusedCell.dataset.visualRow);
      const step = Number(focusedCell.dataset.step);
      let nextRow = row;
      let nextStep = step;
      if (e.key === 'ArrowLeft') nextStep = Math.max(0, step - 1);
      else if (e.key === 'ArrowRight') nextStep = Math.min(STEP_COUNT - 1, step + 1);
      else if (e.key === 'ArrowUp') nextRow = Math.max(0, row - 1);
      else if (e.key === 'ArrowDown') nextRow = Math.min(PITCHES.length + DRUM_LANES.length - 1, row + 1);
      else return;

      e.preventDefault();
      const selector = `.seq-cell[data-visual-row="${nextRow}"][data-step="${nextStep}"]`;
      const nextEl = document.querySelector(selector);
      if (nextEl) nextEl.focus();
    }
  });
}

// ==================== 启动入口 ====================
function init() {
  loadProgress();
  buildSequencerDOM();
  buildControlsDOM();
  bindEvents();
  selectLevel(1, true);
  startStageLoop();
}

init();
