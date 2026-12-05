// 声音与振动示波台 (sound-wave-lab) - 纯声学物理与探究任务引擎（零 DOM）

export const DRUM_NATURAL_FREQ_HZ = 140;

export const SCALE_NOTES = [
  { id: 'do', solfege: 'Do', numeral: '1', name: 'C4', freqHz: 261.63, color: '#ef4444' },
  { id: 're', solfege: 'Re', numeral: '2', name: 'D4', freqHz: 293.66, color: '#f97316' },
  { id: 'mi', solfege: 'Mi', numeral: '3', name: 'E4', freqHz: 329.63, color: '#eab308' },
  { id: 'fa', solfege: 'Fa', numeral: '4', name: 'F4', freqHz: 349.23, color: '#22c55e' },
  { id: 'sol', solfege: 'Sol', numeral: '5', name: 'G4', freqHz: 392.00, color: '#06b6d4' },
  { id: 'la', solfege: 'La', numeral: '6', name: 'A4', freqHz: 440.00, color: '#3b82f6' },
  { id: 'si', solfege: 'Si', numeral: '7', name: 'B4', freqHz: 493.88, color: '#8b5cf6' },
  { id: 'do2', solfege: 'Do′', numeral: 'i', name: 'C5', freqHz: 523.25, color: '#ec4899' },
];

export const NOTE_BY_ID = Object.fromEntries(SCALE_NOTES.map((n) => [n.id, n]));

export const STRING_THICKNESSES = {
  thin: { id: 'thin', name: '细弦', value: 0.72, lineWidth: 2.2, color: '#38bdf8', desc: '质量最轻，振动最快，音调最高' },
  medium: { id: 'medium', name: '中弦', value: 1.0, lineWidth: 3.6, color: '#a855f7', desc: '粗细适中，音调柔和居中' },
  thick: { id: 'thick', name: '粗弦', value: 1.45, lineWidth: 5.4, color: '#f59e0b', desc: '质量较重，振动较慢，音调最低' },
};

export const MEDIA = {
  vacuum: {
    id: 'vacuum',
    name: '真空',
    shortName: '真空',
    emoji: '🌌',
    speedMs: 0,
    baseGain: 0,
    color: '#334155',
    desc: '没有任何气体、液体或固体介质，声音无法传播',
  },
  air: {
    id: 'air',
    name: '空气（气体）',
    shortName: '空气',
    emoji: '🌬️',
    speedMs: 340,
    baseGain: 0.65,
    color: '#38bdf8',
    desc: '空气分子间距较大，常温下声速约 340 米/秒',
  },
  water: {
    id: 'water',
    name: '清水（液体）',
    shortName: '清水',
    emoji: '💧',
    speedMs: 1480,
    baseGain: 0.84,
    color: '#0284c7',
    desc: '液体分子排列更紧密，声速约 1480 米/秒，比空气传得更快',
  },
  wood: {
    id: 'wood',
    name: '木桌（固体）',
    shortName: '木桌',
    emoji: '🪵',
    speedMs: 3400,
    baseGain: 1.0,
    color: '#d97706',
    desc: '固体分子紧密相连，声速约 3400 米/秒，传声最快最清晰',
  },
};

// 《小星星》前奏（对应 6 只编钟杯 Do=0, Re=1, Mi=2, Fa=3, Sol=4, La=5）
export const TWINKLE_MELODY = [
  { cupIndex: 0, noteId: 'do', beats: 1 },
  { cupIndex: 0, noteId: 'do', beats: 1 },
  { cupIndex: 4, noteId: 'sol', beats: 1 },
  { cupIndex: 4, noteId: 'sol', beats: 1 },
  { cupIndex: 5, noteId: 'la', beats: 1 },
  { cupIndex: 5, noteId: 'la', beats: 1 },
  { cupIndex: 4, noteId: 'sol', beats: 2 },
  { cupIndex: 3, noteId: 'fa', beats: 1 },
  { cupIndex: 3, noteId: 'fa', beats: 1 },
  { cupIndex: 2, noteId: 'mi', beats: 1 },
  { cupIndex: 2, noteId: 'mi', beats: 1 },
  { cupIndex: 1, noteId: 're', beats: 1 },
  { cupIndex: 1, noteId: 're', beats: 1 },
  { cupIndex: 0, noteId: 'do', beats: 2 },
];

// 杯身频率端点：覆盖完整 C4 (261.63Hz) .. C5 (523.25Hz) 且两端音符有充足调音宽容区间
const CUP_MIN_HZ = 248.0;
const CUP_MAX_HZ = 530.0;

// 弦频率比例系数：基准 L=40cm, thickness=1.0, tension=40 -> ~332 Hz (Mi4)
const STRING_K = 2100;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * 找到与给定频率最接近的 C 大调音阶音符（基于对数音高距离）。
 */
export function getClosestNote(freqHz) {
  const f = Number(freqHz);
  if (!Number.isFinite(f) || f <= 0) {
    return { ...SCALE_NOTES[0], centsOff: 0 };
  }
  let best = SCALE_NOTES[0];
  let bestDist = Infinity;
  for (const note of SCALE_NOTES) {
    const dist = Math.abs(Math.log2(f / note.freqHz));
    if (dist < bestDist) {
      bestDist = dist;
      best = note;
    }
  }
  const centsOff = Math.round(1200 * Math.log2(f / best.freqHz));
  return { ...best, centsOff };
}

/**
 * 水杯编钟频率模型：
 * - mode === 'tap'（敲击杯身）：杯壁与水柱整体振动，水越多总质量越大、振动越慢 -> 频率越低、音调越低！
 * - mode === 'blow'（吹瓶口）：杯内上方空气柱振动，水越多空气柱越短、振动越快 -> 频率越高、音调越高！
 */
export function computeCupFrequency({ waterPct = 50, mode = 'tap', quantize = false } = {}) {
  const rawW = Number(waterPct);
  const w = Number.isFinite(rawW) ? clamp(rawW, 0, 100) : 50;
  const resolvedMode = mode === 'blow' ? 'blow' : 'tap';
  const ratio = CUP_MAX_HZ / CUP_MIN_HZ;

  const continuousFreqHz = resolvedMode === 'tap'
    ? CUP_MAX_HZ * Math.pow(CUP_MIN_HZ / CUP_MAX_HZ, w / 100)
    : CUP_MIN_HZ * Math.pow(ratio, w / 100);

  const note = getClosestNote(continuousFreqHz);
  const freqHz = quantize ? note.freqHz : roundTo(continuousFreqHz, 2);

  let pitchLabel = '中音';
  if (continuousFreqHz < 310) pitchLabel = '低音';
  else if (continuousFreqHz >= 415) pitchLabel = '高音';

  return {
    waterPct: roundTo(w, 1),
    airColumnPct: roundTo(100 - w, 1),
    mode: resolvedMode,
    freqHz,
    continuousFreqHz: roundTo(continuousFreqHz, 2),
    quantizedFreqHz: note.freqHz,
    noteId: note.id,
    solfege: note.solfege,
    numeral: note.numeral,
    noteColor: note.color,
    pitchLabel,
  };
}

/**
 * 解析弦粗细参数：支持预设名称 ('thin' | 'medium' | 'thick') 或正数值。
 */
export function resolveStringThickness(thickness = 'medium') {
  if (typeof thickness === 'string' && STRING_THICKNESSES[thickness]) {
    return STRING_THICKNESSES[thickness];
  }
  const num = Number(thickness);
  if (Number.isFinite(num) && num > 0) {
    const clamped = clamp(num, 0.4, 3.0);
    let id = 'custom';
    if (clamped <= 0.82) id = 'thin';
    else if (clamped <= 1.2) id = 'medium';
    else id = 'thick';
    return {
      id,
      name: STRING_THICKNESSES[id]?.name || '自定义',
      value: roundTo(clamped, 3),
      lineWidth: roundTo(1.6 + clamped * 2.4, 1),
      color: STRING_THICKNESSES[id]?.color || '#a855f7',
    };
  }
  return STRING_THICKNESSES.medium;
}

/**
 * 橡皮筋吉他弦频率模型（梅森定律 Mersenne's Law）：
 * f ∝ sqrt(tension) / (lengthCm * thickness)
 * 弦越短、越细、拉得越紧 -> 振动越快 -> 频率越高、音调越高！
 */
export function computeStringFrequency({ lengthCm = 40, thickness = 'medium', tension = 40 } = {}) {
  const rawL = Number(lengthCm);
  const L = Number.isFinite(rawL) && rawL > 0 ? clamp(rawL, 10, 80) : 40;
  const rawT = Number(tension);
  const T = Number.isFinite(rawT) && rawT > 0 ? clamp(rawT, 5, 120) : 40;
  const thickInfo = resolveStringThickness(thickness);

  const freqHz = roundTo((STRING_K * Math.sqrt(T)) / (L * thickInfo.value), 1);
  const note = getClosestNote(freqHz);

  let pitchLabel = '中音';
  let waveDensityLabel = '波形适中（中频）';
  if (freqHz < 280) {
    pitchLabel = '低音';
    waveDensityLabel = '波形稀疏（低频）';
  } else if (freqHz >= 410) {
    pitchLabel = '高音';
    waveDensityLabel = '波形密集（高频）';
  }

  return {
    lengthCm: roundTo(L, 1),
    thickness: thickInfo.value,
    thicknessId: thickInfo.id,
    thicknessName: thickInfo.name,
    tension: roundTo(T, 1),
    freqHz,
    noteId: note.id,
    solfege: note.solfege,
    numeral: note.numeral,
    pitchLabel,
    waveDensityLabel,
  };
}

/**
 * 鼓面跳米粒与响度模型：
 * 敲击力度越大 -> 鼓面振幅越大 -> 声音越响（分贝越高）-> 米粒弹跳越高；
 * 同时鼓面固有频率保持不变（证明响度由振幅决定，而非频率）！
 */
export function computeDrumMetrics({ strikeForce = 0 } = {}) {
  const raw = Number(strikeForce);
  const force = Number.isFinite(raw) ? clamp(raw, 0, 100) : 0;

  if (force <= 0) {
    return {
      strikeForce: 0,
      amplitude: 0,
      decibels: 0,
      riceBouncePx: 0,
      freqHz: DRUM_NATURAL_FREQ_HZ,
      isVibrating: false,
      loudnessLabel: '静止无声',
    };
  }

  const ratio = force / 100;
  const amplitude = roundTo(ratio, 3);
  const decibels = roundTo(35 + 55 * Math.pow(ratio, 0.72), 1);
  const riceBouncePx = roundTo(4 + 68 * Math.pow(ratio, 1.15), 1);

  let loudnessLabel = '清脆适中';
  if (force < 35) loudnessLabel = '轻柔微弱';
  else if (force >= 70) loudnessLabel = '洪亮震撼';

  return {
    strikeForce: roundTo(force, 1),
    amplitude,
    decibels,
    riceBouncePx,
    freqHz: DRUM_NATURAL_FREQ_HZ,
    isVibrating: true,
    loudnessLabel,
  };
}

/**
 * 声音传播介质与真空罩衰减模型：
 * - 固体（木桌）> 液体（清水）> 气体（空气）> 真空（0，无法传播）
 * - 空气模式下随气压 airPressurePct 从 100% 抽至 0%，增益平滑降至 0，证明声音传播必须依赖介质！
 */
export function computeVacuumTransmission({ airPressurePct = 100, medium = 'air' } = {}) {
  const mediaKey = MEDIA[medium] ? medium : 'air';
  const info = MEDIA[mediaKey];
  const rawP = Number(airPressurePct);
  const pressure = Number.isFinite(rawP) ? clamp(rawP, 0, 100) : 100;

  if (mediaKey === 'vacuum') {
    return {
      medium: 'vacuum',
      mediumName: info.name,
      airPressurePct: 0,
      gain: 0,
      audibilityPct: 0,
      canHear: false,
      speedMs: 0,
      decibels: 0,
      statusLabel: '真空无声（无法传声）',
    };
  }

  if (mediaKey === 'air') {
    if (pressure <= 0) {
      return {
        medium: 'air',
        mediumName: '近似真空',
        airPressurePct: 0,
        gain: 0,
        audibilityPct: 0,
        canHear: false,
        speedMs: 0,
        decibels: 0,
        statusLabel: '空气抽干 · 听不到声音',
      };
    }
    const ratio = pressure / 100;
    const gain = roundTo(info.baseGain * Math.pow(ratio, 1.15), 3);
    const audibilityPct = Math.round(gain * 100);
    const canHear = gain > 0.01;
    const decibels = canHear ? roundTo(26 + 44 * ratio, 1) : 0;
    let statusLabel = '声音清晰可闻';
    if (!canHear) statusLabel = '空气极稀薄 · 几乎听不见';
    else if (pressure < 35) statusLabel = '声音非常微弱';
    else if (pressure < 75) statusLabel = '声音明显变小';
    return {
      medium: 'air',
      mediumName: info.name,
      airPressurePct: roundTo(pressure, 1),
      gain,
      audibilityPct,
      canHear,
      speedMs: info.speedMs,
      decibels,
      statusLabel,
    };
  }

  // 液体（清水）与固体（木桌）始终满介质传声
  const gain = info.baseGain;
  const audibilityPct = Math.round(gain * 100);
  const decibels = mediaKey === 'wood' ? 84 : 76;
  return {
    medium: mediaKey,
    mediumName: info.name,
    airPressurePct: 100,
    gain,
    audibilityPct,
    canHear: true,
    speedMs: info.speedMs,
    decibels,
    statusLabel: mediaKey === 'wood' ? '固体传声最快最响亮' : '液体传声快且清晰',
  };
}

/**
 * 纯数学示波器波形采样函数，便于渲染与单测验证波形疏密（频率）与高低（振幅）。
 */
export function sampleOscilloscopeWave({ freqHz = 330, amplitude = 0.6, phase = 0, sampleCount = 120 } = {}) {
  const count = Math.max(8, Math.floor(Number(sampleCount) || 120));
  const f = Math.max(0, Number(freqHz) || 0);
  const amp = clamp(Number(amplitude) || 0, 0, 1);
  // 将 100..600 Hz 映射到屏幕可见的 1.5..9 个完整波形周期
  const visibleCycles = (f / 65);
  const samples = new Array(count);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = amp * Math.sin(2 * Math.PI * visibleCycles * t + phase);
    samples[i] = roundTo(y, 4);
  }
  return samples;
}

/**
 * 计算当前实验台的完整物理状态快照。
 */
export function computeLabSnapshot(labState = {}) {
  const apparatus = labState.apparatus || 'drum';
  const drum = computeDrumMetrics({ strikeForce: labState.strikeForce || 0 });
  const vacuum = computeVacuumTransmission({
    airPressurePct: labState.airPressurePct !== undefined ? labState.airPressurePct : 100,
    medium: labState.medium || 'air',
  });
  const string = computeStringFrequency({
    lengthCm: labState.lengthCm !== undefined ? labState.lengthCm : 40,
    thickness: labState.thickness || 'medium',
    tension: labState.tension !== undefined ? labState.tension : 40,
  });

  const cupWaters = Array.isArray(labState.cups) && labState.cups.length > 0
    ? labState.cups
    : [93, 78, 63];
  const cupMode = labState.cupMode === 'blow' ? 'blow' : 'tap';
  const activeCupIndex = clamp(
    Math.floor(Number(labState.activeCupIndex) || 0),
    0,
    cupWaters.length - 1,
  );
  const cups = cupWaters.map((w, idx) => ({
    index: idx,
    ...computeCupFrequency({ waterPct: w, mode: cupMode }),
  }));
  const activeCup = cups[activeCupIndex] || cups[0];

  // 汇总供示波器显示的当前频率、振幅与分贝
  let scopeFreqHz = 0;
  let scopeAmp = 0;
  let scopeDb = 0;
  let scopeLabel = '静止';

  if (apparatus === 'drum') {
    scopeFreqHz = drum.freqHz;
    scopeAmp = drum.amplitude;
    scopeDb = drum.decibels;
    scopeLabel = drum.loudnessLabel;
  } else if (apparatus === 'vacuum') {
    const ringing = labState.bellRinging !== false;
    scopeFreqHz = 523.25;
    scopeAmp = ringing ? vacuum.gain : 0;
    scopeDb = ringing ? vacuum.decibels : 0;
    scopeLabel = ringing ? vacuum.statusLabel : '闹钟已关闭';
  } else if (apparatus === 'string') {
    scopeFreqHz = string.freqHz;
    scopeAmp = 0.72;
    scopeDb = 66;
    scopeLabel = `${string.solfege} (${string.numeral}) · ${string.pitchLabel}`;
  } else if (apparatus === 'cups') {
    scopeFreqHz = activeCup.freqHz;
    scopeAmp = 0.68;
    scopeDb = 64;
    scopeLabel = `杯 ${activeCupIndex + 1}: ${activeCup.solfege} (${activeCup.numeral})`;
  }

  return {
    apparatus,
    drum,
    vacuum,
    string,
    cupMode,
    cups,
    activeCupIndex,
    activeCup,
    scope: {
      freqHz: roundTo(scopeFreqHz, 1),
      amplitude: roundTo(scopeAmp, 3),
      decibels: roundTo(scopeDb, 1),
      label: scopeLabel,
    },
  };
}

/**
 * 评估当前实验状态是否完成关卡目标（零参数剧透反馈）。
 */
export function evaluateMission(labState, level) {
  if (!labState || !level || !level.goal) {
    return { passed: false, reason: 'invalid', feedback: '实验台还在准备中，请再试一次。', details: {} };
  }

  const goal = level.goal;
  const snapshot = computeLabSnapshot(labState);
  const details = {
    ...snapshot,
    selectedChoice: labState.selectedChoice || '',
  };

  // 1. 鼓面实验检查
  if (goal.minStrikes) {
    const strikes = Number(labState.strikeCount) || 0;
    if (strikes < goal.minStrikes) {
      return {
        passed: false,
        reason: 'notStruck',
        feedback: '你还没有敲响小鼓哦！点击鼓面或“敲响鼓面”按钮，观察米粒和示波器波形！',
        details,
      };
    }
  }

  if (goal.requireSoftAndLoud) {
    const forces = Array.isArray(labState.testedForces) ? labState.testedForces.map(Number) : [];
    const hasSoft = forces.some((f) => f > 0 && f <= 35);
    const hasLoud = forces.some((f) => f >= 70);
    if (!hasSoft) {
      return {
        passed: false,
        reason: 'missingSoftStrike',
        feedback: '还没有试过“轻轻敲鼓”呢！把力度调小再敲一下，对比看看米粒高度和波形高低！',
        details,
      };
    }
    if (!hasLoud) {
      return {
        passed: false,
        reason: 'missingLoudStrike',
        feedback: '还没有试过“用力重敲”呢！把力度加大再敲一下，感受一下大振幅带来的响亮鼓声吧！',
        details,
      };
    }
  }

  // 2. 介质与真空罩检查
  if (Array.isArray(goal.requiredTestedMedia) && goal.requiredTestedMedia.length > 0) {
    const testedMedia = Array.from(new Set([
      ...(Array.isArray(labState.testedMedia) ? labState.testedMedia : []),
      ...(labState.medium ? [labState.medium] : []),
    ]));
    const missing = goal.requiredTestedMedia.filter((m) => !testedMedia.includes(m));
    if (missing.length > 0) {
      const names = missing.map((id) => MEDIA[id]?.shortName || id).join('、');
      return {
        passed: false,
        reason: 'missingTestedMedia',
        feedback: `还没测试过 ${names} 传声呢！把几种介质都切换听一听，对比波形和声速后再验证吧！`,
        details,
      };
    }
  }

  if (goal.requiredMedium && snapshot.vacuum.medium !== goal.requiredMedium) {
    return {
      passed: false,
      reason: 'wrongMedium',
      feedback: '现在留在实验台上的介质还不是传声最快、最清晰的那一种哦！再仔细对比声速和音量吧！',
      details,
    };
  }

  if (goal.requireSilentVacuum) {
    if (snapshot.vacuum.canHear || snapshot.vacuum.audibilityPct > 0) {
      return {
        passed: false,
        reason: 'notVacuumYet',
        feedback: '玻璃罩里还有空气，小闹钟依然能听见声音！继续点击“抽气”把空气抽干，观察铃锤和示波器！',
        details,
      };
    }
  }

  // 3. 橡皮筋吉他弦实验检查
  if (goal.minPlucks) {
    const plucks = Number(labState.pluckCount) || 0;
    if (plucks < goal.minPlucks) {
      return {
        passed: false,
        reason: 'notPlucked',
        feedback: '调好琴弦后别忘了点击“拨动琴弦”亲自听一听音调高低、看看示波器波形哦！',
        details,
      };
    }
  }

  if (Array.isArray(goal.requiredTestedThicknesses) && goal.requiredTestedThicknesses.length > 0) {
    const tested = Array.from(new Set([
      ...(Array.isArray(labState.testedThicknesses) ? labState.testedThicknesses : []),
      ...(labState.thickness ? [snapshot.string.thicknessId] : []),
    ]));
    const missing = goal.requiredTestedThicknesses.filter((t) => !tested.includes(t));
    if (missing.length > 0) {
      const names = missing.map((id) => STRING_THICKNESSES[id]?.name || id).join('、');
      return {
        passed: false,
        reason: 'missingThicknesses',
        feedback: `还没换上 ${names} 拨弦对比呢！试试不同粗细的琴弦，仔细听音调并观察波形疏密！`,
        details,
      };
    }
  }

  if (goal.requiredThickness && snapshot.string.thicknessId !== goal.requiredThickness) {
    return {
      passed: false,
      reason: 'wrongThickness',
      feedback: goal.controlVariableRef
        ? '注意控制变量法！既然要专门研究“弦长”，琴弦的粗细必须和参考弦 A 保持完全一致哦！'
        : '当前留在吉他上的这根弦还不是音调最高、波形最密的那一根，再切换拨弦比一比！',
      details,
    };
  }

  if (goal.controlVariableRef) {
    const ref = goal.controlVariableRef;
    const refThick = resolveStringThickness(ref.thickness).id;
    if (snapshot.string.thicknessId !== refThick) {
      return {
        passed: false,
        reason: 'controlThicknessMismatch',
        feedback: '实验变量没控制住！要单独验证弦长的作用，琴弦粗细必须与参考弦 A 保持相同！',
        details,
      };
    }
    if (Math.abs(snapshot.string.tension - ref.tension) > 2) {
      return {
        passed: false,
        reason: 'controlTensionMismatch',
        feedback: '松紧度变了哦！为了只研究弦长对音调的影响，需要把松紧度调回和参考弦 A 一样！',
        details,
      };
    }
    if (snapshot.string.lengthCm > (goal.maxLengthCm || ref.lengthCm - 8)) {
      return {
        passed: false,
        reason: 'lengthNotShortened',
        feedback: '现在实验弦还没比参考弦 A 明显更短哦！移动琴码缩短振动弦长，让音调明显升高吧！',
        details,
      };
    }
  }

  if (goal.targetFreqHz !== undefined) {
    const tol = goal.freqToleranceHz || 22;
    const diff = snapshot.string.freqHz - goal.targetFreqHz;
    if (Math.abs(diff) > tol) {
      const direction = diff < 0
        ? '现在的音调还偏低、波形太稀疏！试着继续让琴弦振动得更快，追上金色目标音高线！'
        : '现在的音调稍微偏高了一点、波形过密啦！稍微往回调一点点，对准金色目标音高线！';
      return {
        passed: false,
        reason: 'freqMismatch',
        feedback: direction,
        details,
      };
    }
  }

  // 4. 水杯编钟实验检查
  if (goal.requiredCupMode && snapshot.cupMode !== goal.requiredCupMode) {
    return {
      passed: false,
      reason: 'wrongCupMode',
      feedback: goal.requiredCupMode === 'blow'
        ? '本关要体验“吹瓶口”的空气柱发声哦！先切换到吹瓶口模式再试听和调音吧！'
        : '本关要用小木槌“敲击杯身”演奏哦！先切换到敲击模式吧！',
      details,
    };
  }

  if (Array.isArray(goal.requiredTestedCupModes) && goal.requiredTestedCupModes.length > 0) {
    const testedModes = Array.from(new Set([
      ...(Array.isArray(labState.testedCupModes) ? labState.testedCupModes : []),
      snapshot.cupMode,
    ]));
    const missing = goal.requiredTestedCupModes.filter((m) => !testedModes.includes(m));
    if (missing.length > 0) {
      const modeName = missing[0] === 'blow' ? '吹瓶口' : '敲击杯身';
      return {
        passed: false,
        reason: 'missingCupModeTest',
        feedback: `别忘了同时体验“${modeName}”模式，亲耳听一听两种发声方式的音高顺序是怎么神奇反转的！`,
        details,
      };
    }
  }

  if (Array.isArray(goal.targetCupNotes) && goal.targetCupNotes.length > 0) {
    const evalMode = goal.evaluateCupMode || snapshot.cupMode;
    const evalCups = snapshot.cups.map((c) => computeCupFrequency({ waterPct: c.waterPct, mode: evalMode }));
    if (evalCups.length < goal.targetCupNotes.length) {
      return {
        passed: false,
        reason: 'cupCountMismatch',
        feedback: '水杯数量和本关曲谱不匹配，请重置后再试。',
        details,
      };
    }
    const mismatches = [];
    for (let i = 0; i < goal.targetCupNotes.length; i++) {
      const wantId = goal.targetCupNotes[i];
      const actual = evalCups[i];
      if (actual.noteId !== wantId) {
        const wantNote = NOTE_BY_ID[wantId];
        const hintDir = actual.continuousFreqHz < wantNote.freqHz ? '偏低' : '偏高';
        mismatches.push(`第 ${i + 1} 杯音调${hintDir}（目标 ${wantNote.solfege}）`);
      }
    }
    if (mismatches.length > 0) {
      return {
        passed: false,
        reason: 'cupTuningMismatch',
        feedback: `还有水杯没调准音高哦：${mismatches.slice(0, 2).join('；')}。微调水量并试听一下吧！`,
        details,
      };
    }
  }

  if (goal.requireAscendingOrder) {
    const evalMode = goal.evaluateCupMode || snapshot.cupMode;
    const freqs = snapshot.cups.map((c) => computeCupFrequency({ waterPct: c.waterPct, mode: evalMode }).continuousFreqHz);
    const minStepHz = goal.minStepHz || 25;
    for (let i = 1; i < freqs.length; i++) {
      if (freqs[i] - freqs[i - 1] < minStepHz) {
        return {
          passed: false,
          reason: 'cupsNotAscending',
          feedback: evalMode === 'blow'
            ? '从左到右“吹瓶口”的音高还没有一级级明显升高哦！想想怎样排布水量才能让空气柱越来越短！'
            : '从左到右“敲击杯身”的音高还没有一级级明显升高哦！检查相邻杯子的水量顺序吧！',
          details,
        };
      }
    }
  }

  // 5. 科学结论选择题检查
  if (goal.requiredChoice) {
    if (!labState.selectedChoice) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '实验现象已经非常明显啦！现在选出下方最符合实验事实的科学结论吧！',
        details,
      };
    }
    if (labState.selectedChoice !== goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '实验做得真棒，不过科学结论选偏了一点点！回忆刚才听到的声音和示波器变化再选一次吧！',
        details,
      };
    }
  }

  return {
    passed: true,
    reason: 'ok',
    feedback: level.winMessage || '实验大成功！你发现了隐藏在声波里的物理奥秘！',
    details,
  };
}

export function calculateStars(wrongAttempts, hintsUsed) {
  const wrongs = Math.max(0, Number(wrongAttempts) || 0);
  const hints = Math.max(0, Number(hintsUsed) || 0);
  if (wrongs === 0 && hints === 0) return 3;
  if (wrongs <= 1 && hints <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 12) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Math.floor(Number(v));
    if (Number.isInteger(id) && id >= 1 && id <= totalLevels && Number.isFinite(stars) && stars >= 1) {
      clean[id] = Math.min(3, stars);
    }
  }
  return clean;
}
