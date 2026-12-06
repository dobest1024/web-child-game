// 小小作曲家与节拍乐队 (melody-maker) - 纯逻辑音序器、简谱乐理、关卡评估与口令编解码引擎

export const STEP_COUNT = 16;
export const BEATS_PER_BAR = 4;
export const BAR_COUNT = 4;
export const PITCH_COUNT = 8;
export const DRUM_COUNT = 3;

export const TEMPO_MIN = 70;
export const TEMPO_MAX = 150;
export const TEMPO_DEFAULT = 116;

// 8 级彩虹音筒 (Boomwhackers) 标准 C 大调音阶：index 0 (中音 1=C4) -> index 7 (高音 1̇=C5)
export const PITCHES = [
  {
    index: 0,
    id: 'C4',
    jianpu: '1',
    solfege: 'do',
    nameZh: '中音哆',
    freqHz: 261.63,
    color: '#e11d48',
    softBg: 'rgba(225, 29, 72, 0.16)',
    keyShortcut: '1',
  },
  {
    index: 1,
    id: 'D4',
    jianpu: '2',
    solfege: 're',
    nameZh: '唻',
    freqHz: 293.66,
    color: '#f97316',
    softBg: 'rgba(249, 115, 22, 0.16)',
    keyShortcut: '2',
  },
  {
    index: 2,
    id: 'E4',
    jianpu: '3',
    solfege: 'mi',
    nameZh: '咪',
    freqHz: 329.63,
    color: '#eab308',
    softBg: 'rgba(234, 179, 8, 0.18)',
    keyShortcut: '3',
  },
  {
    index: 3,
    id: 'F4',
    jianpu: '4',
    solfege: 'fa',
    nameZh: '发',
    freqHz: 349.23,
    color: '#16a34a',
    softBg: 'rgba(22, 163, 74, 0.16)',
    keyShortcut: '4',
  },
  {
    index: 4,
    id: 'G4',
    jianpu: '5',
    solfege: 'sol',
    nameZh: '嗦',
    freqHz: 392.00,
    color: '#0d9488',
    softBg: 'rgba(13, 148, 136, 0.16)',
    keyShortcut: '5',
  },
  {
    index: 5,
    id: 'A4',
    jianpu: '6',
    solfege: 'la',
    nameZh: '啦',
    freqHz: 440.00,
    color: '#4f46e5',
    softBg: 'rgba(79, 70, 229, 0.16)',
    keyShortcut: '6',
  },
  {
    index: 6,
    id: 'B4',
    jianpu: '7',
    solfege: 'si',
    nameZh: '西',
    freqHz: 493.88,
    color: '#9333ea',
    softBg: 'rgba(147, 51, 234, 0.16)',
    keyShortcut: '7',
  },
  {
    index: 7,
    id: 'C5',
    jianpu: '1̇',
    solfege: "do'",
    nameZh: '高音哆',
    freqHz: 523.25,
    color: '#ef4444',
    softBg: 'rgba(239, 68, 68, 0.18)',
    keyShortcut: '8',
  },
];

// 视觉从上到下排列（高音 1̇ 在最顶行，中音 1 在最底行）
export const PITCH_ROWS_TOP_DOWN = [7, 6, 5, 4, 3, 2, 1, 0];

// 3 轨打击乐伴奏通道
export const DRUM_LANES = [
  {
    index: 0,
    id: 'kick',
    label: '底鼓',
    subLabel: 'Kick',
    icon: '🥁',
    soundWord: '咚',
    color: '#d97706',
    keyShortcut: 'z',
  },
  {
    index: 1,
    id: 'snare',
    label: '军鼓',
    subLabel: 'Snare',
    icon: '👏',
    soundWord: '啪',
    color: '#0284c7',
    keyShortcut: 'x',
  },
  {
    index: 2,
    id: 'hihat',
    label: '沙锤',
    subLabel: 'Hat',
    icon: '✨',
    soundWord: '嚓',
    color: '#0d9488',
    keyShortcut: 'c',
  },
];

// 4 种主奏音色与动物乐手对应
export const INSTRUMENTS = {
  piano: {
    id: 'piano',
    label: '🎹 清脆钢琴',
    shortLabel: '清脆钢琴',
    icon: '🎹',
    musicianId: 'bear',
    musicianName: '小熊钢琴手',
  },
  xylophone: {
    id: 'xylophone',
    label: '🔔 森林木琴',
    shortLabel: '森林木琴',
    icon: '🔔',
    musicianId: 'bunny',
    musicianName: '小兔木琴师',
  },
  brass: {
    id: 'brass',
    label: '🎺 温暖铜管/八音盒',
    shortLabel: '温暖铜管',
    icon: '🎺',
    musicianId: 'fox',
    musicianName: '小狐吉他手',
  },
  ukulele: {
    id: 'ukulele',
    label: '🎸 欢快尤克里里',
    shortLabel: '尤克里里',
    icon: '🎸',
    musicianId: 'fox',
    musicianName: '小狐吉他手',
  },
};

export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS);

export const BAND_MUSICIANS = [
  { id: 'bear', name: '小熊钢琴手', emoji: '🐻', instrumentIcon: '🎹', role: 'piano', accent: '#f43f5e' },
  { id: 'bunny', name: '小兔木琴师', emoji: '🐰', instrumentIcon: '🔔', role: 'xylophone', accent: '#f59e0b' },
  { id: 'fox', name: '小狐吉他手', emoji: '🦊', instrumentIcon: '🎸', role: 'strings', accent: '#14b8a6' },
  { id: 'elephant', name: '小象鼓手', emoji: '🐘', instrumentIcon: '🥁', role: 'drums', accent: '#6366f1' },
];

// 经典 C - G - Am - F 四小节温暖和弦伴奏频率（低八度柔和铺底）
export const CHORD_PROGRESSION = [
  { bar: 0, symbol: 'C', label: 'C 大三和弦', notesHz: [130.81, 164.81, 196.00] },
  { bar: 1, symbol: 'G', label: 'G 大三和弦', notesHz: [98.00, 123.47, 146.83] },
  { bar: 2, symbol: 'Am', label: 'Am 小三和弦', notesHz: [110.00, 130.81, 164.81] },
  { bar: 3, symbol: 'F', label: 'F 大三和弦', notesHz: [87.31, 110.00, 130.81] },
];

export function clampTempo(bpm) {
  const n = Math.round(Number(bpm) || TEMPO_DEFAULT);
  return Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, n));
}

export function getBeatDurationSec(bpm) {
  return 60 / clampTempo(bpm);
}

export function getTempoLabel(bpm) {
  const t = clampTempo(bpm);
  if (t < 88) return '悠闲慢板';
  if (t < 108) return '温和行板';
  if (t < 128) return '轻快中速';
  return '活力快板';
}

export function getPitchFrequency(pitchIndex) {
  const p = PITCHES[pitchIndex];
  return p ? p.freqHz : 261.63;
}

export function getChordForStep(step) {
  const bar = Math.floor(Math.max(0, Math.min(STEP_COUNT - 1, step)) / BEATS_PER_BAR);
  return CHORD_PROGRESSION[bar] || CHORD_PROGRESSION[0];
}

export function createEmptyBoolMatrix(rows, cols) {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => false));
}

export function cloneBoolMatrix(matrix, rows, cols) {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (__, c) => Boolean(matrix?.[r]?.[c])),
  );
}

export function createEmptySequence({
  instrument = 'piano',
  bpm = TEMPO_DEFAULT,
  chordsEnabled = false,
} = {}) {
  return {
    notes: createEmptyBoolMatrix(PITCH_COUNT, STEP_COUNT),
    drums: createEmptyBoolMatrix(DRUM_COUNT, STEP_COUNT),
    lockedNotes: createEmptyBoolMatrix(PITCH_COUNT, STEP_COUNT),
    lockedDrums: createEmptyBoolMatrix(DRUM_COUNT, STEP_COUNT),
    lockedNoteSteps: [],
    lockedDrumSteps: [],
    instrument: INSTRUMENTS[instrument] ? instrument : 'piano',
    bpm: clampTempo(bpm),
    chordsEnabled: Boolean(chordsEnabled),
  };
}

export function cloneSequence(seq) {
  return {
    notes: cloneBoolMatrix(seq?.notes, PITCH_COUNT, STEP_COUNT),
    drums: cloneBoolMatrix(seq?.drums, DRUM_COUNT, STEP_COUNT),
    lockedNotes: cloneBoolMatrix(seq?.lockedNotes, PITCH_COUNT, STEP_COUNT),
    lockedDrums: cloneBoolMatrix(seq?.lockedDrums, DRUM_COUNT, STEP_COUNT),
    lockedNoteSteps: Array.isArray(seq?.lockedNoteSteps) ? [...seq.lockedNoteSteps] : [],
    lockedDrumSteps: Array.isArray(seq?.lockedDrumSteps) ? [...seq.lockedDrumSteps] : [],
    instrument: INSTRUMENTS[seq?.instrument] ? seq.instrument : 'piano',
    bpm: clampTempo(seq?.bpm),
    chordsEnabled: Boolean(seq?.chordsEnabled),
  };
}

/**
 * 解析简谱符号（'1'~'7', '8'/'1̇'/"1'", '-', 或多音数组 [1, 3]）为 pitchIndex 数组 (0..7)
 */
export function parseJianpuToken(token) {
  if (token === null || token === undefined || token === '-' || token === 0 || token === '0' || token === '') {
    return [];
  }
  if (Array.isArray(token)) {
    const set = new Set();
    for (const item of token) {
      for (const idx of parseJianpuToken(item)) {
        set.add(idx);
      }
    }
    return [...set].sort((a, b) => a - b);
  }
  const str = String(token).trim();
  if (str === '-' || str === '0' || str === '') return [];
  if (str === '8' || str === '1̇' || str === "1'" || str === 'C5') return [7];
  const n = Number(str);
  if (Number.isInteger(n) && n >= 1 && n <= 7) {
    return [n - 1];
  }
  return [];
}

/**
 * 用简谱拍位数组与鼓谱字符串快速构建 16 拍序列状态
 * drumStrings: { kick: 'x---x---x---x---', snare: '----x-------x---', hihat: 'x-x-x-x-x-x-x-x-' }
 */
export function buildSequenceFromSpec({
  melody = [],
  drums = {},
  lockedMelodySteps = [],
  lockedDrumSteps = [],
  lockAllExistingNotes = false,
  lockAllExistingDrums = false,
  instrument = 'piano',
  bpm = TEMPO_DEFAULT,
  chordsEnabled = false,
} = {}) {
  const seq = createEmptySequence({ instrument, bpm, chordsEnabled });
  for (let step = 0; step < STEP_COUNT; step++) {
    const pitches = parseJianpuToken(melody[step]);
    for (const p of pitches) {
      seq.notes[p][step] = true;
      if (lockAllExistingNotes) {
        seq.lockedNotes[p][step] = true;
      }
    }
  }

  const laneKeys = ['kick', 'snare', 'hihat'];
  for (let d = 0; d < DRUM_COUNT; d++) {
    const pattern = drums[laneKeys[d]];
    if (typeof pattern === 'string') {
      const compact = pattern.replace(/\s|\|/g, '');
      for (let step = 0; step < Math.min(STEP_COUNT, compact.length); step++) {
        const ch = compact[step];
        if (ch && ch !== '-' && ch !== '.' && ch !== '0') {
          seq.drums[d][step] = true;
          if (lockAllExistingDrums) {
            seq.lockedDrums[d][step] = true;
          }
        }
      }
    } else if (Array.isArray(pattern)) {
      for (const step of pattern) {
        if (Number.isInteger(step) && step >= 0 && step < STEP_COUNT) {
          seq.drums[d][step] = true;
          if (lockAllExistingDrums) {
            seq.lockedDrums[d][step] = true;
          }
        }
      }
    }
  }

  seq.lockedNoteSteps = lockedMelodySteps.filter((s) => Number.isInteger(s) && s >= 0 && s < STEP_COUNT);
  seq.lockedDrumSteps = lockedDrumSteps.filter((s) => Number.isInteger(s) && s >= 0 && s < STEP_COUNT);
  for (const s of seq.lockedNoteSteps) {
    for (let p = 0; p < PITCH_COUNT; p++) {
      if (seq.notes[p][s]) seq.lockedNotes[p][s] = true;
    }
  }
  for (const s of seq.lockedDrumSteps) {
    for (let d = 0; d < DRUM_COUNT; d++) {
      if (seq.drums[d][s]) seq.lockedDrums[d][s] = true;
    }
  }
  return seq;
}

export function isNoteCellLocked(seq, pitchIndex, step) {
  if (pitchIndex < 0 || pitchIndex >= PITCH_COUNT || step < 0 || step >= STEP_COUNT) return true;
  if (seq?.lockedNotes?.[pitchIndex]?.[step]) return true;
  if (Array.isArray(seq?.lockedNoteSteps) && seq.lockedNoteSteps.includes(step)) return true;
  return false;
}

export function isDrumCellLocked(seq, drumIndex, step) {
  if (drumIndex < 0 || drumIndex >= DRUM_COUNT || step < 0 || step >= STEP_COUNT) return true;
  if (seq?.lockedDrums?.[drumIndex]?.[step]) return true;
  if (Array.isArray(seq?.lockedDrumSteps) && seq.lockedDrumSteps.includes(step)) return true;
  return false;
}

/**
 * 切换单个旋律格子（纯函数更新器：返回新状态与动作结果）
 */
export function toggleNoteCell(seq, pitchIndex, step, forceValue = undefined) {
  const next = cloneSequence(seq);
  if (pitchIndex < 0 || pitchIndex >= PITCH_COUNT || step < 0 || step >= STEP_COUNT) {
    return { state: next, changed: false, locked: true, active: false };
  }
  if (isNoteCellLocked(next, pitchIndex, step)) {
    return {
      state: next,
      changed: false,
      locked: true,
      active: Boolean(next.notes[pitchIndex][step]),
    };
  }
  const current = Boolean(next.notes[pitchIndex][step]);
  const target = typeof forceValue === 'boolean' ? forceValue : !current;
  next.notes[pitchIndex][step] = target;
  return {
    state: next,
    changed: target !== current,
    locked: false,
    active: target,
  };
}

/**
 * 切换单个打击乐格子
 */
export function toggleDrumCell(seq, drumIndex, step, forceValue = undefined) {
  const next = cloneSequence(seq);
  if (drumIndex < 0 || drumIndex >= DRUM_COUNT || step < 0 || step >= STEP_COUNT) {
    return { state: next, changed: false, locked: true, active: false };
  }
  if (isDrumCellLocked(next, drumIndex, step)) {
    return {
      state: next,
      changed: false,
      locked: true,
      active: Boolean(next.drums[drumIndex][step]),
    };
  }
  const current = Boolean(next.drums[drumIndex][step]);
  const target = typeof forceValue === 'boolean' ? forceValue : !current;
  next.drums[drumIndex][step] = target;
  return {
    state: next,
    changed: target !== current,
    locked: false,
    active: target,
  };
}

/**
 * 清空所有未锁定的音符与鼓点（保留关卡预置锁定的格子）
 */
export function clearUnlockedCells(seq) {
  const next = cloneSequence(seq);
  for (let s = 0; s < STEP_COUNT; s++) {
    for (let p = 0; p < PITCH_COUNT; p++) {
      if (!isNoteCellLocked(next, p, s)) {
        next.notes[p][s] = false;
      }
    }
    for (let d = 0; d < DRUM_COUNT; d++) {
      if (!isDrumCellLocked(next, d, s)) {
        next.drums[d][s] = false;
      }
    }
  }
  return next;
}

export function getActivePitchesAtStep(seq, step) {
  if (!seq || step < 0 || step >= STEP_COUNT) return [];
  const list = [];
  for (let p = 0; p < PITCH_COUNT; p++) {
    if (seq.notes?.[p]?.[step]) list.push(p);
  }
  return list;
}

export function getActiveDrumsAtStep(seq, step) {
  if (!seq || step < 0 || step >= STEP_COUNT) return [];
  const list = [];
  for (let d = 0; d < DRUM_COUNT; d++) {
    if (seq.drums?.[d]?.[step]) list.push(d);
  }
  return list;
}

export function computeSequenceStats(seq) {
  let noteCount = 0;
  let drumCount = 0;
  const distinctPitches = new Set();
  const distinctDrums = new Set();
  const barNoteSteps = [0, 0, 0, 0];
  const barDrumHits = [0, 0, 0, 0];
  let lastMelodyStep = -1;

  for (let s = 0; s < STEP_COUNT; s++) {
    const bar = Math.floor(s / BEATS_PER_BAR);
    const pitches = getActivePitchesAtStep(seq, s);
    if (pitches.length > 0) {
      barNoteSteps[bar]++;
      lastMelodyStep = s;
    }
    for (const p of pitches) {
      noteCount++;
      distinctPitches.add(p);
    }

    const drums = getActiveDrumsAtStep(seq, s);
    for (const d of drums) {
      drumCount++;
      barDrumHits[bar]++;
      distinctDrums.add(d);
    }
  }

  return {
    noteCount,
    drumCount,
    distinctPitchCount: distinctPitches.size,
    distinctDrumCount: distinctDrums.size,
    barNoteSteps,
    barDrumHits,
    lastMelodyStep,
    lastStepPitches: lastMelodyStep >= 0 ? getActivePitchesAtStep(seq, lastMelodyStep) : [],
  };
}

/**
 * 乐谱口令序列化（支持多音和声、3轨鼓组、乐器、BPM 与和弦开关）
 * 格式：MM1-<instrument>-<bpm>-<chordFlag>-<32位十六进制音高掩码>-<16位八进制鼓组掩码>
 */
export function encodeSongCode(seq) {
  const inst = INSTRUMENTS[seq?.instrument] ? seq.instrument : 'piano';
  const bpm = clampTempo(seq?.bpm);
  const chordFlag = seq?.chordsEnabled ? '1' : '0';

  let noteHex = '';
  let drumOct = '';
  for (let s = 0; s < STEP_COUNT; s++) {
    let pMask = 0;
    for (let p = 0; p < PITCH_COUNT; p++) {
      if (seq?.notes?.[p]?.[s]) pMask |= (1 << p);
    }
    noteHex += pMask.toString(16).padStart(2, '0');

    let dMask = 0;
    for (let d = 0; d < DRUM_COUNT; d++) {
      if (seq?.drums?.[d]?.[s]) dMask |= (1 << d);
    }
    drumOct += dMask.toString(8);
  }

  return `MM1-${inst}-${bpm}-${chordFlag}-${noteHex}-${drumOct}`;
}

export function decodeSongCode(rawCode) {
  if (typeof rawCode !== 'string') {
    return { ok: false, error: '请输入有效的乐谱口令文本' };
  }
  const trimmed = rawCode.trim();
  const match = trimmed.match(/^MM1-(piano|xylophone|brass|ukulele)-(\d{2,3})-([01])-([0-9a-fA-F]{32})-([0-7]{16})$/);
  if (!match) {
    return { ok: false, error: '口令格式不正确，请粘贴以 MM1- 开头的完整乐谱口令' };
  }

  const [, inst, bpmStr, chordFlag, noteHex, drumOct] = match;
  const seq = createEmptySequence({
    instrument: inst,
    bpm: clampTempo(Number(bpmStr)),
    chordsEnabled: chordFlag === '1',
  });

  for (let s = 0; s < STEP_COUNT; s++) {
    const pMask = parseInt(noteHex.slice(s * 2, s * 2 + 2), 16);
    for (let p = 0; p < PITCH_COUNT; p++) {
      seq.notes[p][s] = Boolean(pMask & (1 << p));
    }
    const dMask = parseInt(drumOct[s], 8);
    for (let d = 0; d < DRUM_COUNT; d++) {
      seq.drums[d][s] = Boolean(dMask & (1 << d));
    }
  }

  return { ok: true, state: seq };
}

/**
 * 随机生成悦耳的中国五声音阶/大调灵感旋律 + 鼓点伴奏（结尾自动回到主音 do）
 */
export function generateInspirationSequence(rng = Math.random) {
  const pentatonic = [0, 1, 2, 4, 5, 7]; // 1, 2, 3, 5, 6, 1̇
  const instList = INSTRUMENT_IDS;
  const inst = instList[Math.floor(rng() * instList.length)] || 'piano';
  const bpm = 104 + Math.floor(rng() * 7) * 4; // 104 ~ 128 BPM

  const seq = createEmptySequence({
    instrument: inst,
    bpm,
    chordsEnabled: true,
  });

  let prevIdx = 2; // 从 mi/sol 附近自然起步
  for (let s = 0; s < STEP_COUNT; s++) {
    // 第 7 拍与第 15 拍留白呼吸，第 14 拍稳稳回到主音 do (index 0)
    if (s === 7 || s === 15) continue;
    if (s === 14) {
      seq.notes[0][s] = true;
      continue;
    }
    if (s === 0) {
      const startPool = [0, 2, 4];
      prevIdx = startPool[Math.floor(rng() * startPool.length)];
      const p = pentatonic[prevIdx];
      seq.notes[p][s] = true;
      continue;
    }
    // 级进为主，偶有小跳，旋律自然顺耳
    const deltaChoices = [-2, -1, -1, 0, 1, 1, 2];
    const delta = deltaChoices[Math.floor(rng() * deltaChoices.length)];
    prevIdx = Math.max(0, Math.min(pentatonic.length - 1, prevIdx + delta));
    const pitch = pentatonic[prevIdx];
    seq.notes[pitch][s] = true;

    // 偶尔在每小节强拍叠一个三度和声
    if (s % 4 === 0 && pitch + 2 < PITCH_COUNT && rng() < 0.35) {
      seq.notes[pitch + 2][s] = true;
    }
  }

  // 动感四四拍鼓组
  for (let bar = 0; bar < BAR_COUNT; bar++) {
    const base = bar * BEATS_PER_BAR;
    seq.drums[0][base] = true; // 第1拍底鼓
    if (rng() < 0.5) seq.drums[0][base + 2] = true;
    seq.drums[1][base + 1] = false;
    seq.drums[1][base + 2] = !seq.drums[0][base + 2] || rng() < 0.4;
    if (!seq.drums[1][base + 2]) seq.drums[1][base + 3] = true;
    else if (rng() < 0.5) seq.drums[1][base + 3] = true;

    for (let b = 0; b < BEATS_PER_BAR; b++) {
      if (b % 2 === 0 || rng() < 0.65) {
        seq.drums[2][base + b] = true;
      }
    }
  }

  return seq;
}

export function calculateStars({ attempts = 1, usedHint = false } = {}) {
  if (!usedHint && attempts <= 2) return 3;
  if (attempts <= 4) return 2;
  return 2;
}

/**
 * 核心关卡判定器：零剧透温和反馈 + 高亮提示出错拍位
 */
export function evaluateMission(level, state, { attempts = 1, usedHint = false } = {}) {
  if (!level || !state) {
    return {
      passed: false,
      stars: 0,
      feedback: '请先选择一个音乐关卡再检验作品哦！',
      wrongSteps: [],
    };
  }

  const rule = level.rule || {};

  if (rule.type === 'exact_drums') {
    const lanes = Array.isArray(rule.lanes) ? rule.lanes : [0, 1, 2];
    const targetDrums = level.targetState?.drums || [];
    const wrongSteps = [];

    for (let s = 0; s < STEP_COUNT; s++) {
      let stepOk = true;
      for (const d of lanes) {
        if (Boolean(state.drums?.[d]?.[s]) !== Boolean(targetDrums?.[d]?.[s])) {
          stepOk = false;
          break;
        }
      }
      if (!stepOk) wrongSteps.push(s);
    }

    if (wrongSteps.length === 0) {
      return {
        passed: true,
        stars: calculateStars({ attempts, usedHint }),
        feedback: level.winCopy || '鼓点节奏稳极啦！小象鼓手开心得直甩鼻子！',
        wrongSteps: [],
      };
    }

    const firstStep = wrongSteps[0] + 1;
    return {
      passed: false,
      stars: 0,
      feedback: `第 ${firstStep} 拍等共 ${wrongSteps.length} 拍的鼓点还不完全匹配哦！观察小节强弱规律再调一调吧。`,
      wrongSteps,
    };
  }

  if (rule.type === 'exact_notes') {
    const targetNotes = level.targetState?.notes || [];
    const wrongSteps = [];
    let emptyFocusCount = 0;
    let directionHint = '';

    const focusSet = new Set(level.focusSteps || []);

    for (let s = 0; s < STEP_COUNT; s++) {
      const actual = getActivePitchesAtStep(state, s);
      const expected = getActivePitchesAtStep(level.targetState, s);
      const same =
        actual.length === expected.length &&
        actual.every((val, idx) => val === expected[idx]);

      if (!same) {
        wrongSteps.push(s);
        if (focusSet.has(s) && actual.length === 0 && expected.length > 0) {
          emptyFocusCount++;
        } else if (!directionHint && expected.length === 1 && actual.length === 1) {
          if (actual[0] < expected[0]) {
            directionHint = `第 ${s + 1} 拍现在的音偏低了一点，往上方更高的音格试试看！`;
          } else {
            directionHint = `第 ${s + 1} 拍现在的音偏高了一点，往下方更低的音格试试看！`;
          }
        } else if (!directionHint && expected.length === 2 && actual.length < 2) {
          directionHint = `第 ${s + 1} 拍需要在锁定底音上方再点亮一个三度和声音符哦！`;
        } else if (!directionHint && actual.length > expected.length && expected.length > 0) {
          directionHint = `第 ${s + 1} 拍点亮了多余的音符，保留正确的音高就可以啦！`;
        }
      }
    }

    if (wrongSteps.length === 0) {
      return {
        passed: true,
        stars: calculateStars({ attempts, usedHint }),
        feedback: level.winCopy || '旋律一个音都不差，小动物乐队为你起立鼓掌！',
        wrongSteps: [],
      };
    }

    if (emptyFocusCount > 0) {
      return {
        passed: false,
        stars: 0,
        feedback: `还有 ${emptyFocusCount} 个发光待填拍位没有放上音符哦！边点格子边听音高试试吧。`,
        wrongSteps,
      };
    }

    return {
      passed: false,
      stars: 0,
      feedback: directionHint || `第 ${wrongSteps[0] + 1} 拍的音符还需要再校准一下，点「👂 听示范旋律」对比听听看！`,
      wrongSteps,
    };
  }

  if (rule.type === 'drum_arrangement') {
    const missingKickSteps = [];
    for (let bar = 0; bar < BAR_COUNT; bar++) {
      const beat1 = bar * BEATS_PER_BAR;
      if (!state.drums?.[0]?.[beat1]) {
        missingKickSteps.push(beat1);
      }
    }
    if (missingKickSteps.length > 0) {
      return {
        passed: false,
        stars: 0,
        feedback: `第 ${Math.floor(missingKickSteps[0] / 4) + 1} 小节的第 1 拍（第 ${missingKickSteps[0] + 1} 拍）还没有放上「🥁 底鼓」稳住强拍哦！`,
        wrongSteps: missingKickSteps,
      };
    }

    for (let bar = 0; bar < BAR_COUNT; bar++) {
      let snareInBar = 0;
      for (let b = 0; b < BEATS_PER_BAR; b++) {
        if (state.drums?.[1]?.[bar * BEATS_PER_BAR + b]) snareInBar++;
      }
      if (snareInBar === 0) {
        const barSteps = [0, 1, 2, 3].map((b) => bar * BEATS_PER_BAR + b);
        return {
          passed: false,
          stars: 0,
          feedback: `第 ${bar + 1} 小节还没有加入「👏 军鼓」节拍，快给这小节添上清脆拍手声吧！`,
          wrongSteps: barSteps,
        };
      }
    }

    let hihatTotal = 0;
    for (let s = 0; s < STEP_COUNT; s++) {
      if (state.drums?.[2]?.[s]) hihatTotal++;
    }
    if (hihatTotal < 4) {
      return {
        passed: false,
        stars: 0,
        feedback: `目前只有 ${hihatTotal} 声「✨ 沙锤」，再多点缀几拍沙锤（至少 4 声）让伴奏更轻快吧！`,
        wrongSteps: [1, 3, 5, 7],
      };
    }

    return {
      passed: true,
      stars: calculateStars({ attempts, usedHint }),
      feedback: level.winCopy || '底鼓稳、军鼓脆、沙锤亮，这组乐队打击乐配器太带感啦！',
      wrongSteps: [],
    };
  }

  if (rule.type === 'cadence_ending') {
    const endingSteps = [12, 13, 14, 15];
    const activeEndingSteps = endingSteps.filter((s) => getActivePitchesAtStep(state, s).length > 0);

    if (activeEndingSteps.length < 3) {
      return {
        passed: false,
        stars: 0,
        feedback: `第 4 小节目前只写了 ${activeEndingSteps.length} 拍音符，请至少创作 3 拍音符把收尾乐句写饱满哦！`,
        wrongSteps: endingSteps,
      };
    }

    for (const s of activeEndingSteps) {
      if (getActivePitchesAtStep(state, s).length > 2) {
        return {
          passed: false,
          stars: 0,
          feedback: `第 ${s + 1} 拍同时叠了太多音符，收尾旋律保持单音或双音和声会更清晰好听哦！`,
          wrongSteps: [s],
        };
      }
    }

    const finalStep = activeEndingSteps[activeEndingSteps.length - 1];
    const finalPitches = getActivePitchesAtStep(state, finalStep);
    if (!finalPitches.includes(0)) {
      return {
        passed: false,
        stars: 0,
        feedback: `全曲最后一个音（第 ${finalStep + 1} 拍）还没有落回最低的主音行哦！试着让结尾回到最低音感受圆满感吧。`,
        wrongSteps: [finalStep],
      };
    }

    return {
      passed: true,
      stars: calculateStars({ attempts, usedHint }),
      feedback: level.winCopy || '稳稳回到主音的家！听，整首曲子收尾得多么圆满动听！',
      wrongSteps: [],
    };
  }

  if (rule.type === 'theme_composition') {
    const stats = computeSequenceStats(state);

    for (let bar = 0; bar < BAR_COUNT; bar++) {
      if (stats.barNoteSteps[bar] < 2) {
        const barSteps = [0, 1, 2, 3].map((b) => bar * BEATS_PER_BAR + b);
        return {
          passed: false,
          stars: 0,
          feedback: `第 ${bar + 1} 小节只有 ${stats.barNoteSteps[bar]} 拍旋律，请让每个小节都至少有 2 拍音符吧！`,
          wrongSteps: barSteps,
        };
      }
    }

    if (stats.noteCount < 10) {
      return {
        passed: false,
        stars: 0,
        feedback: `全曲目前共有 ${stats.noteCount} 个音符，再丰富几拍（至少 10 个音符）让主题曲更完整吧！`,
        wrongSteps: [],
      };
    }

    if (stats.distinctPitchCount < 4) {
      return {
        passed: false,
        stars: 0,
        feedback: `目前只用到了 ${stats.distinctPitchCount} 种音高，请至少用上 4 种不同高低的彩虹音符写出起伏旋律吧！`,
        wrongSteps: [],
      };
    }

    if (stats.distinctDrumCount < 2 || stats.drumCount < 6) {
      return {
        passed: false,
        stars: 0,
        feedback: '别忘了给毕业主题曲配上至少 2 种打击乐器（共至少 6 声鼓点），让小象鼓手一起合奏吧！',
        wrongSteps: [0, 4, 8, 12],
      };
    }

    const endsOnTonic =
      stats.lastStepPitches.includes(0) || stats.lastStepPitches.includes(7);
    if (!endsOnTonic) {
      return {
        passed: false,
        stars: 0,
        feedback: `最后一个旋律音（第 ${stats.lastMelodyStep + 1} 拍）请落在主音（最低行或最高行）帅气收尾吧！`,
        wrongSteps: stats.lastMelodyStep >= 0 ? [stats.lastMelodyStep] : [15],
      };
    }

    return {
      passed: true,
      stars: calculateStars({ attempts, usedHint }),
      feedback: level.winCopy || '全场沸腾！你的四小节原创毕业主题曲既有起伏旋律又有动感伴奏，太精彩啦！',
      wrongSteps: [],
    };
  }

  return {
    passed: false,
    stars: 0,
    feedback: '未知关卡规则',
    wrongSteps: [],
  };
}

export function sanitizeProgress(raw, totalLevels = 12) {
  const starsByLevel = {};
  if (raw && typeof raw === 'object' && raw.starsByLevel && typeof raw.starsByLevel === 'object') {
    for (let i = 1; i <= totalLevels; i++) {
      const v = Number(raw.starsByLevel[i] || 0);
      if (Number.isFinite(v) && v > 0) {
        starsByLevel[i] = Math.min(3, Math.max(1, Math.round(v)));
      }
    }
  }
  const totalStars = Object.values(starsByLevel).reduce((sum, s) => sum + s, 0);
  return { starsByLevel, totalStars };
}
