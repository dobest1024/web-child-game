// 声音与振动示波台 (sound-wave-lab) - Pro 暗室声学实验室 + 双通道示波器 + FFT 频谱 + 钢琴/声呐/多普勒
import {
  DRUM_NATURAL_FREQ_HZ,
  SPEED_OF_SOUND_AIR_MS,
  MEDIA,
  NOTE_BY_ID,
  PIANO_NOTES,
  PIANO_NOTE_BY_ID,
  TIMBRE_PROFILES,
  STRING_THICKNESSES,
  TWINKLE_MELODY,
  computeCupFrequency,
  computeDrumMetrics,
  computeLabSnapshot,
  computeStringFrequency,
  computeVacuumTransmission,
  computeWavelength,
  computeHarmonicSpectrum,
  computeEchoSonar,
  computeDopplerShift,
  sampleOscilloscopeWave,
  sampleComplexWave,
  sampleOscilloscopeProbe,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from './engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE, POE_PROMPTS, ACOUSTIC_REFERENCE_CARDS } from './levels.js';
import { sound } from './audio.js';
import {
  initLabWorkbench,
  createTimeController,
  createLiveChart,
  createDataNotebook,
  createPredictGate,
  createCanvasProbe,
} from '/portal/lab-kit/lab-kit.js';

const STORAGE_KEY = 'lpi:sound-wave-lab';
const W = 640;
const H = 440;
const SPLIT_Y = 276; // 上半区：暗室实验舞台 (0..276)；下半区：双通道实时示波器 (276..440)
const SCOPE_PLOT_X = 16;
const SCOPE_PLOT_W = W - 32;

const APPARATUS_NAMES = {
  drum: '跳米粒大鼓',
  vacuum: '真空罩传声',
  string: '橡皮筋吉他',
  cups: '水杯编钟',
  piano: '八度音色钢琴',
  sonar: '回声与多普勒',
};

const PIANO_KEY_MAP = Object.fromEntries(PIANO_NOTES.map((n) => [n.keyHint.toLowerCase(), n.id]));

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

class SoundWaveLabGame {
  constructor() {
    this.progress = this.loadProgress();
    this.isSandbox = false;
    this.levelIdx = 0;
    this.lastMissionIdx = 0;
    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;

    this.reducedMotion = typeof window !== 'undefined'
      && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.lab = this.cloneState(LEVELS[0].initialState);
    this.melodyTimers = [];
    this.cupRects = [];
    this.pianoKeyRects = [];
    this.draggingFret = false;
    this.draggingWall = false;

    // 双通道示波器 A 通道锁定快照
    this.pinnedTraceA = null;
    this.testedPianoTimbres = new Set();

    // 实时动画状态
    this.time = 0;
    this.lastFrame = 0;
    this.rafId = null;
    this.lastFftSyncKey = '';

    this.anim = {
      drumVibAmp: 0,
      drumHoldAmp: 0,
      drumStickSwing: 0,
      drumLastPeakPx: 0,
      drumHoldTimer: 0,
      bellPulseTimer: 0,
      pumpPistonPos: 0,
      pumpAnimTimer: 0,
      airParticles: this.createAirParticles(56),
      stringVibAmp: 0,
      stringPluckTimer: 0,
      cupRipples: [0, 0, 0, 0, 0, 0],
      cupStrikeIdx: -1,
      cupStrikeTimer: 0,
      pianoGlow: 0,
      // 回声脉冲状态
      echoPulse: null, // { phase: 'out' | 'back' | 'done', progress: 0..1, elapsedSec: 0, roundTripSec, distanceM, speedMs }
      echoWallFlash: 0,
      echoReceiveFlash: 0,
      // 多普勒波前环与状态
      dopplerWaves: [],
      dopplerEmitAccum: 0,
      dopplerCrossedObserver: false,
      // 示波器平滑参数
      scopePhase: 0,
      scopeAmp: 0,
      scopeFreq: DRUM_NATURAL_FREQ_HZ,
      scopeColor: '#22d3ee',
      scopeTimbre: 'percussion',
      soundRings: [],
    };

    this.riceGrains = this.createRiceGrains(28);

    this.bindDOM();
    this.initProToolkit();
    this.buildPianoKeyboardDOM();
    this.renderReferenceEncyclopedia();
    this.bindEvents();
    this.loadLevel(0, false);
    this.startLoop();
  }

  createRiceGrains(count) {
    const list = [];
    for (let i = 0; i < count; i++) {
      const spread = (i / (count - 1)) * 2 - 1;
      list.push({
        xOffset: spread * 86 + (Math.sin(i * 12.7) * 5),
        y: 0,
        vy: 0,
        rot: (i * 0.7) % Math.PI,
        vrot: 0,
        rx: 4.1 + (i % 3) * 0.45,
        ry: 2.1 + (i % 2) * 0.35,
      });
    }
    return list;
  }

  createAirParticles(count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = Math.sqrt((i + 0.5) / count);
      arr.push({
        baseAngle: a,
        baseRadius: r,
        speed: 0.7 + (i % 5) * 0.25,
        phase: i * 1.13,
      });
    }
    return arr;
  }

  cloneState(src) {
    return {
      apparatus: src.apparatus || 'drum',
      strikeForce: Number(src.strikeForce) || 0,
      strikeCount: Number(src.strikeCount) || 0,
      testedForces: Array.isArray(src.testedForces) ? [...src.testedForces] : [],
      medium: src.medium || 'air',
      airPressurePct: src.airPressurePct !== undefined ? Number(src.airPressurePct) : 100,
      bellRinging: src.bellRinging !== false,
      testedMedia: Array.isArray(src.testedMedia) ? [...src.testedMedia] : ['air'],
      lengthCm: src.lengthCm !== undefined ? Number(src.lengthCm) : 40,
      thickness: src.thickness || 'medium',
      tension: src.tension !== undefined ? Number(src.tension) : 40,
      pluckCount: Number(src.pluckCount) || 0,
      testedThicknesses: Array.isArray(src.testedThicknesses) ? [...src.testedThicknesses] : ['medium'],
      cupMode: src.cupMode === 'blow' ? 'blow' : 'tap',
      testedCupModes: Array.isArray(src.testedCupModes) ? [...src.testedCupModes] : ['tap'],
      cups: Array.isArray(src.cups) ? [...src.cups] : [93, 78, 63],
      activeCupIndex: Number(src.activeCupIndex) || 0,
      pianoNoteId: src.pianoNoteId || 'a4',
      pianoTimbre: src.pianoTimbre || 'sine',
      sonarMode: src.sonarMode === 'doppler' ? 'doppler' : 'echo',
      echoDistanceM: src.echoDistanceM !== undefined ? Number(src.echoDistanceM) : 170,
      echoMedium: src.echoMedium === 'water' ? 'water' : 'air',
      dopplerSpeedMs: src.dopplerSpeedMs !== undefined ? Number(src.dopplerSpeedMs) : 55,
      dopplerDir: src.dopplerDir === -1 ? -1 : 1,
      dopplerFreqHz: src.dopplerFreqHz !== undefined ? Number(src.dopplerFreqHz) : 440,
      dopplerCarX: src.dopplerCarX !== undefined ? Number(src.dopplerCarX) : -140,
      dopplerRunning: src.dopplerRunning !== false,
      dopplerAudioOn: Boolean(src.dopplerAudioOn),
      selectedChoice: src.selectedChoice || '',
    };
  }

  currentConfig() {
    return this.isSandbox ? SANDBOX_MODE : LEVELS[this.levelIdx];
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

  clearMelodyTimers() {
    for (const id of this.melodyTimers) {
      clearTimeout(id);
    }
    this.melodyTimers = [];
  }

  bindDOM() {
    this.elTotalStars = document.getElementById('total-stars');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elChapterStrip = document.getElementById('chapter-strip');
    this.elLevelStrip = document.getElementById('level-strip');

    this.elQuestion = document.getElementById('question-text');
    this.elSpeakBtn = document.getElementById('speak-btn');
    this.elLevelTag = document.getElementById('level-tag');

    this.canvas = document.getElementById('stage-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elTimeMount = document.getElementById('time-controller-mount');
    this.elPredictMount = document.getElementById('predict-gate-mount');
    this.elFftMount = document.getElementById('fft-chart-mount');
    this.elNotebookMount = document.getElementById('notebook-mount');

    this.elFreqBadge = document.getElementById('freq-badge');
    this.elDbBadge = document.getElementById('db-badge');
    this.elLambdaBadge = document.getElementById('lambda-badge');
    this.elStateBadge = document.getElementById('state-badge');
    this.elTraceABadge = document.getElementById('trace-a-badge');

    // Tab 1 控件组
    this.ctrlSandboxApp = document.getElementById('ctrl-sandbox-apparatus');
    this.elSandboxAppVal = document.getElementById('sandbox-app-val');

    this.ctrlDrum = document.getElementById('ctrl-drum');
    this.elDrumForceSlider = document.getElementById('drum-force-slider');
    this.elDrumForceVal = document.getElementById('drum-force-val');
    this.elDrumForceDec = document.getElementById('drum-force-dec');
    this.elDrumForceInc = document.getElementById('drum-force-inc');
    this.elDrumSoftBtn = document.getElementById('drum-soft-btn');
    this.elDrumMidBtn = document.getElementById('drum-mid-btn');
    this.elDrumHardBtn = document.getElementById('drum-hard-btn');
    this.elDrumStrikeBtn = document.getElementById('drum-strike-btn');
    this.elDrumStopBtn = document.getElementById('drum-stop-btn');

    this.ctrlMedium = document.getElementById('ctrl-medium');
    this.elMediumVal = document.getElementById('medium-val');
    this.elMediumButtons = document.getElementById('medium-buttons');

    this.ctrlVacuumPump = document.getElementById('ctrl-vacuum-pump');
    this.elAirPressureSlider = document.getElementById('air-pressure-slider');
    this.elAirPressureVal = document.getElementById('air-pressure-val');
    this.elPumpOutBtn = document.getElementById('pump-out-btn');
    this.elPumpInBtn = document.getElementById('pump-in-btn');
    this.elPumpVacuumBtn = document.getElementById('pump-vacuum-btn');
    this.elPumpRefillBtn = document.getElementById('pump-refill-btn');

    this.ctrlBellPlay = document.getElementById('ctrl-bell-play');
    this.elBellAudibilityVal = document.getElementById('bell-audibility-val');
    this.elBellRingBtn = document.getElementById('bell-ring-btn');

    this.ctrlStringLength = document.getElementById('ctrl-string-length');
    this.elStringLengthSlider = document.getElementById('string-length-slider');
    this.elStringLengthVal = document.getElementById('string-length-val');
    this.elLengthDec = document.getElementById('length-dec');
    this.elLengthInc = document.getElementById('length-inc');

    this.ctrlStringTension = document.getElementById('ctrl-string-tension');
    this.elStringTensionSlider = document.getElementById('string-tension-slider');
    this.elStringTensionVal = document.getElementById('string-tension-val');
    this.elTensionDec = document.getElementById('tension-dec');
    this.elTensionInc = document.getElementById('tension-inc');

    this.ctrlStringThickness = document.getElementById('ctrl-string-thickness');
    this.elStringThickVal = document.getElementById('string-thick-val');
    this.elThicknessButtons = document.getElementById('thickness-buttons');

    this.ctrlStringPluck = document.getElementById('ctrl-string-pluck');
    this.elStringPluckBtn = document.getElementById('string-pluck-btn');

    this.ctrlCupsMode = document.getElementById('ctrl-cups-mode');
    this.elCupsModeVal = document.getElementById('cups-mode-val');
    this.elCupModeTapBtn = document.getElementById('cup-mode-tap-btn');
    this.elCupModeBlowBtn = document.getElementById('cup-mode-blow-btn');

    this.ctrlCupsWater = document.getElementById('ctrl-cups-water');
    this.elActiveCupVal = document.getElementById('active-cup-val');
    this.elCupSelectorRow = document.getElementById('cup-selector-row');
    this.elCupWaterSlider = document.getElementById('cup-water-slider');
    this.elCupWaterDec = document.getElementById('cup-water-dec');
    this.elCupWaterInc = document.getElementById('cup-water-inc');
    this.elCupScaleLabels = document.getElementById('cup-scale-labels');

    this.ctrlCupsPlay = document.getElementById('ctrl-cups-play');
    this.elCupPlayOneBtn = document.getElementById('cup-play-one-btn');
    this.elCupPlayAllBtn = document.getElementById('cup-play-all-btn');
    this.elCupPlayTwinkleBtn = document.getElementById('cup-play-twinkle-btn');

    // Pro 钢琴台控件
    this.ctrlPiano = document.getElementById('ctrl-piano');
    this.elPianoNoteVal = document.getElementById('piano-note-val');
    this.elTimbreButtons = document.getElementById('timbre-buttons');
    this.elPianoKeyboard = document.getElementById('piano-keyboard');
    this.elPianoDemoTimbreBtn = document.getElementById('piano-demo-timbre-btn');
    this.elPianoDemoScaleBtn = document.getElementById('piano-demo-scale-btn');

    // Pro 声呐回声 & 多普勒控件
    this.ctrlSonarDoppler = document.getElementById('ctrl-sonar-doppler');
    this.elSonarModeVal = document.getElementById('sonar-mode-val');
    this.elSonarEchoBtn = document.getElementById('sonar-mode-echo-btn');
    this.elSonarDopplerBtn = document.getElementById('sonar-mode-doppler-btn');
    this.ctrlEchoPanel = document.getElementById('ctrl-echo-panel');
    this.elEchoMedAirBtn = document.getElementById('echo-med-air-btn');
    this.elEchoMedWaterBtn = document.getElementById('echo-med-water-btn');
    this.elEchoDistSlider = document.getElementById('echo-dist-slider');
    this.elEchoDistVal = document.getElementById('echo-dist-val');
    this.elEchoDistDec = document.getElementById('echo-dist-dec');
    this.elEchoDistInc = document.getElementById('echo-dist-inc');
    this.elEchoFormulaReadout = document.getElementById('echo-formula-readout');
    this.elEchoPingBtn = document.getElementById('echo-ping-btn');

    this.ctrlDopplerPanel = document.getElementById('ctrl-doppler-panel');
    this.elDopplerSpeedSlider = document.getElementById('doppler-speed-slider');
    this.elDopplerSpeedVal = document.getElementById('doppler-speed-val');
    this.elDopplerSpeedDec = document.getElementById('doppler-speed-dec');
    this.elDopplerSpeedInc = document.getElementById('doppler-speed-inc');
    this.elDopplerFreqSlider = document.getElementById('doppler-freq-slider');
    this.elDopplerFreqVal = document.getElementById('doppler-freq-val');
    this.elDopplerDirLeftBtn = document.getElementById('doppler-dir-left-btn');
    this.elDopplerDirRightBtn = document.getElementById('doppler-dir-right-btn');
    this.elDopplerToggleRunBtn = document.getElementById('doppler-toggle-run-btn');
    this.elDopplerAudioBtn = document.getElementById('doppler-audio-btn');
    this.elDopplerReadout = document.getElementById('doppler-readout');

    this.ctrlChoice = document.getElementById('ctrl-choice');
    this.elChoiceList = document.getElementById('choice-list');

    this.elSandboxTelemetry = document.getElementById('sandbox-telemetry');
    this.elTeleFreq = document.getElementById('tele-freq');
    this.elTeleDb = document.getElementById('tele-db');
    this.elTeleLambda = document.getElementById('tele-lambda');
    this.elTeleNote = document.getElementById('tele-note');

    this.elSubmitBtn = document.getElementById('submit-btn');
    this.elHelperRow = document.querySelector('.helper-row');
    this.elHintBtn = document.getElementById('hint-btn');
    this.elResetBtn = document.getElementById('reset-btn');
    this.elFeedback = document.getElementById('feedback-box');

    this.elScienceCard = document.getElementById('science-card');
    this.elScienceTitle = document.getElementById('science-title');
    this.elScienceBody = document.getElementById('science-body');
    this.elScienceFormula = document.getElementById('science-formula');
    this.elNextBtn = document.getElementById('next-btn');

    // Tab 2 双通道 A/B 对比 + FFT 说明
    this.elAbPinBtn = document.getElementById('ab-pin-btn');
    this.elAbClearBtn = document.getElementById('ab-clear-btn');
    this.elAbAMain = document.getElementById('ab-a-main');
    this.elAbASub = document.getElementById('ab-a-sub');
    this.elAbBMain = document.getElementById('ab-b-main');
    this.elAbBSub = document.getElementById('ab-b-sub');
    this.elAbDeltaLine = document.getElementById('ab-delta-line');
    this.elFftSummaryLine = document.getElementById('fft-summary-line');

    // Tab 3 声学百科与新实验
    this.elReturnMissionBtn = document.getElementById('return-mission-btn');
    this.elLaunchPianoBtn = document.getElementById('launch-piano-btn');
    this.elLaunchEchoBtn = document.getElementById('launch-echo-btn');
    this.elLaunchDopplerBtn = document.getElementById('launch-doppler-btn');
    this.elAcousticRefList = document.getElementById('acoustic-ref-list');
    this.elUnlockedCountVal = document.getElementById('unlocked-count-val');
    this.elUnlockedCardsList = document.getElementById('unlocked-cards-list');
  }

  initProToolkit() {
    // 1. 暗室声学示波工作台 + 右侧 3 标签栏
    this.workbench = initLabWorkbench({
      theme: 'dark',
      labCode: 'PHY-03',
      discipline: '声学与振动',
      mountRoot: '#rail-tabs-mount',
      tabs: {
        controlEl: '#pane-control',
        dataEl: '#pane-data',
        guideEl: '#pane-guide',
        defaultTab: 'control',
        labels: {
          control: '🎛️ 声学操控',
          data: '📊 频谱与数据',
          guide: '📖 声学百科与新实验',
        },
        onTabChange: (tabId) => {
          if (tabId === 'data') {
            this.fftChart?.render();
            this.updateAbCompareUI();
          } else if (tabId === 'guide') {
            this.renderUnlockedCards();
          }
        },
      },
    });

    // 2. 仿真时间控制栏（慢放 / 暂停 / 单步 / 定格A通道对比 / 波形游标）
    this.timeCtrl = createTimeController(this.elTimeMount, {
      speeds: [0.25, 0.5, 1, 2],
      defaultSpeed: 1,
      stepDt: 1 / 60,
      allowSnapshot: true,
      snapshotLabel: '定格A通道对比',
      allowProbeToggle: true,
      probeLabel: '波形游标',
      keyboardShortcuts: true,
      spaceKey: false,
      onChange: ({ paused }) => {
        if (paused) {
          sound.stopDopplerSiren();
        } else if (this.lab.apparatus === 'sonar' && this.lab.sonarMode === 'doppler' && this.lab.dopplerAudioOn && this.lab.dopplerRunning) {
          const snap = computeLabSnapshot(this.lab);
          sound.startDopplerSiren(snap.doppler.observedFreqHz, 0.12);
        }
      },
      onStep: (dt) => {
        this.stepSimulation(dt);
        this.render();
      },
      onSnapshot: (active) => {
        if (active) {
          this.pinChannelA();
        } else {
          this.clearChannelA();
        }
      },
      onProbeToggle: (active) => {
        this.probe.setEnabled(active);
        sound.playClick();
      },
    });

    // 3. 实时 FFT 谐波频谱柱状图 (基频 + 2~6次谐波)
    this.fftChart = createLiveChart(this.elFftMount, {
      title: '实时谐波频谱 (FFT 1–6次谐波)',
      type: 'bar',
      xLabel: '谐波次数',
      xUnit: '×f₀',
      yLabel: '相对振幅',
      yUnit: '%',
      xRange: [0.4, 6.6],
      yRange: [0, 105],
      height: 175,
      theme: 'dark',
      series: [{ id: 'fft', label: '谐波能量', color: '#38bdf8' }],
    });

    // 4. 声学实验数据记录本 + 报告卡
    this.notebook = createDataNotebook(this.elNotebookMount, {
      title: '声学实验数据记录本',
      labTitle: '声音与振动示波台 (PHY-03)',
      columns: [
        { key: 'source', label: '声源/实验' },
        { key: 'freq', label: '频率', unit: 'Hz' },
        { key: 'db', label: '响度', unit: 'dB' },
        { key: 'wavelength', label: '波长', unit: 'cm' },
        { key: 'timbre', label: '音色/介质' },
      ],
      onRecord: () => {
        const snap = computeLabSnapshot(this.lab);
        const prof = TIMBRE_PROFILES[snap.timbre] || TIMBRE_PROFILES.sine;
        let sourceLabel = APPARATUS_NAMES[this.lab.apparatus] || this.lab.apparatus;
        let timbreOrMedium = prof.shortName;

        if (this.lab.apparatus === 'piano') {
          sourceLabel = `钢琴 ${snap.piano.note.name}(${snap.piano.note.solfege})`;
          timbreOrMedium = snap.piano.profile.name;
        } else if (this.lab.apparatus === 'string') {
          sourceLabel = `吉他 ${snap.string.lengthCm}cm/${snap.string.thicknessName}`;
          timbreOrMedium = `张力${snap.string.tension} · 弦乐`;
        } else if (this.lab.apparatus === 'cups') {
          sourceLabel = `${this.lab.activeCupIndex + 1}号杯(${snap.activeCup.waterPct}%水)`;
          timbreOrMedium = this.lab.cupMode === 'blow' ? '吹口·长笛' : '敲杯·编钟';
        } else if (this.lab.apparatus === 'vacuum') {
          sourceLabel = `闹钟(${snap.vacuum.airPressurePct}%气压)`;
          timbreOrMedium = `${snap.vacuum.mediumName}(${snap.vacuum.speedMs}m/s)`;
        } else if (this.lab.apparatus === 'drum') {
          sourceLabel = `大鼓(力${snap.drum.strikeForce})`;
          timbreOrMedium = `米粒${snap.drum.riceBouncePx.toFixed(0)}mm`;
        } else if (this.lab.apparatus === 'sonar') {
          if (this.lab.sonarMode === 'echo') {
            sourceLabel = `回声 d=${snap.echo.distanceM}m`;
            timbreOrMedium = `${snap.echo.mediumName} t=${snap.echo.roundTripSec.toFixed(2)}s`;
          } else {
            sourceLabel = `多普勒 v=${snap.doppler.sourceSpeedMs}m/s`;
            timbreOrMedium = snap.doppler.state === 'approaching' ? '靠近压缩' : (snap.doppler.state === 'receding' ? '远离拉伸' : '原频');
          }
        }

        const row = {
          source: sourceLabel,
          freq: snap.scope.freqHz.toFixed(1),
          db: snap.scope.decibels.toFixed(0),
          wavelength: snap.wavelength.wavelengthCm > 0 ? snap.wavelength.wavelengthCm.toFixed(1) : '—',
          timbre: timbreOrMedium,
        };
        sound.playClick();
        setTimeout(() => {
          this.workbench?.setDataBadge(this.notebook.getRows().length);
        }, 0);
        return row;
      },
      onClear: () => {
        this.workbench?.setDataBadge(0);
      },
      summaryBuilder: (rows) => {
        if (!rows.length) return '暂未记录声学数据，请先在实验台上调节参数并点击「＋ 记录本次数据」。';
        const freqs = rows.map((r) => Number(r.freq)).filter((v) => Number.isFinite(v) && v > 0);
        const minF = freqs.length ? Math.min(...freqs) : 0;
        const maxF = freqs.length ? Math.max(...freqs) : 0;
        const pinned = rows.find((r) => r._pinned);
        const extra = pinned
          ? ` 对比基准 A 组为「${pinned.source}」（${pinned.freq} Hz，波长 ${pinned.wavelength} cm）。`
          : '';
        return `本次共记录 ${rows.length} 组声学实验数据，频率覆盖 ${minF.toFixed(1)} Hz ～ ${maxF.toFixed(1)} Hz，验证了“频率越高→音调越高且波长 λ = v/f 越短，振幅越大→响度越大，谐波结构决定音色”的核心声学规律。${extra}`;
      },
    });

    // 5. Brilliant 风格非阻塞 POE 猜想条
    this.predictGate = createPredictGate(this.elPredictMount, {
      onLock: () => sound.playClick(),
    });

    // 6. 可拖动高精度声波游标探针 (CanvasProbe)
    this.probe = createCanvasProbe(this.canvas, {
      label: '声波游标',
      style: 'crosshair',
      enabled: false,
      defaultPos: { nx: 0.44, ny: 0.80 },
      onSample: (nx, ny) => this.sampleProbeAt(nx, ny),
    });
  }

  sampleProbeAt(nx, ny) {
    const x = nx * W;
    const y = ny * H;
    const snap = computeLabSnapshot(this.lab);
    const speedMs = snap.scope.speedMs || SPEED_OF_SOUND_AIR_MS;

    // 下半区：示波器精测游标（时间 t ms、瞬时声压 y、频率 f Hz、波长 λ m）
    if (y >= SPLIT_Y) {
      const u = clamp((x - SCOPE_PLOT_X) / SCOPE_PLOT_W, 0, 1);
      const res = sampleOscilloscopeProbe({
        u,
        freqHz: this.anim.scopeFreq,
        amplitude: this.anim.scopeAmp,
        phase: this.anim.scopePhase,
        timbre: this.anim.scopeTimbre,
        speedMs,
        channelA: this.pinnedTraceA,
      });
      const sign = res.yValue >= 0 ? '+' : '';
      const wlTxt = res.wavelengthM > 0 ? `λ=${res.wavelengthM.toFixed(2)}m` : '无介质';
      const subText = this.pinnedTraceA
        ? `${res.freqHz.toFixed(0)}Hz · ${wlTxt} · Δf=${res.deltaFreqHz >= 0 ? '+' : ''}${res.deltaFreqHz.toFixed(0)}`
        : `${res.freqHz.toFixed(0)}Hz · ${wlTxt} · T=${res.periodMs.toFixed(1)}ms`;
      return {
        valueText: `t=${res.tMs.toFixed(1)}ms · y=${sign}${res.yValue.toFixed(2)}`,
        subText,
        accent: '#38bdf8',
      };
    }

    // 上半区：根据装置智能读数
    if (this.lab.apparatus === 'sonar' && this.lab.sonarMode === 'echo') {
      const distM = clamp(((x - 95) / 470) * 340, 0, 340);
      const echo = computeEchoSonar({ distanceM: Math.max(17, distM), medium: this.lab.echoMedium });
      const rt = (2 * distM) / echo.speedMs;
      return {
        valueText: `位置 d = ${distM.toFixed(0)} m`,
        subText: `往返 t=${rt.toFixed(2)}s · v=${echo.speedMs}m/s`,
        accent: '#2dd4bf',
      };
    }

    if (this.lab.apparatus === 'sonar' && this.lab.sonarMode === 'doppler') {
      const carCanvasX = W / 2 + this.lab.dopplerCarX;
      const ahead = (this.lab.dopplerDir > 0 && x >= carCanvasX) || (this.lab.dopplerDir < 0 && x <= carCanvasX);
      const dop = computeDopplerShift({
        sourceFreqHz: this.lab.dopplerFreqHz,
        sourceSpeedMs: this.lab.dopplerRunning ? this.lab.dopplerSpeedMs : 0,
        waveSpeedMs: SPEED_OF_SOUND_AIR_MS,
        approach: ahead,
      });
      return {
        valueText: `局域 f′ = ${dop.observedFreqHz.toFixed(1)} Hz`,
        subText: `${ahead ? '波前压缩' : '波前拉伸'} · λ=${dop.wavelengthObservedM.toFixed(2)}m`,
        accent: ahead ? '#a855f7' : '#fb923c',
      };
    }

    const wl = computeWavelength({ freqHz: this.anim.scopeFreq, speedMs });
    return {
      valueText: `f = ${this.anim.scopeFreq.toFixed(1)} Hz`,
      subText: wl.wavelengthM > 0
        ? `λ = ${wl.wavelengthM.toFixed(2)} m · ${snap.scope.decibels.toFixed(0)} dB`
        : `真空无传播 · ${snap.scope.decibels.toFixed(0)} dB`,
      accent: '#22d3ee',
    };
  }

  pinChannelA() {
    const snap = computeLabSnapshot(this.lab);
    const prof = TIMBRE_PROFILES[snap.timbre] || TIMBRE_PROFILES.sine;
    this.pinnedTraceA = {
      label: snap.scope.label,
      freqHz: this.anim.scopeFreq || snap.scope.freqHz,
      amplitude: Math.max(0.18, this.anim.scopeAmp || snap.scope.amplitude),
      decibels: snap.scope.decibels,
      timbre: this.anim.scopeTimbre || snap.timbre,
      timbreName: prof.shortName,
      speedMs: snap.scope.speedMs || SPEED_OF_SOUND_AIR_MS,
      wavelengthCm: snap.wavelength.wavelengthCm,
      phase: this.anim.scopePhase,
    };
    this.timeCtrl?.setSnapshotActive(true);
    // 同步在 FFT 图表锁定当前谐波参考轮廓
    this.fftChart?.pinGhost('fft', `A通道(${prof.shortName})`);
    sound.playClick();
    this.updateAbCompareUI();
    this.syncAllUI();
  }

  clearChannelA() {
    this.pinnedTraceA = null;
    this.timeCtrl?.setSnapshotActive(false);
    this.fftChart?.clearGhost();
    sound.playClick();
    this.updateAbCompareUI();
    this.syncAllUI();
  }

  updateAbCompareUI() {
    const snap = computeLabSnapshot(this.lab);
    const profB = TIMBRE_PROFILES[snap.timbre] || TIMBRE_PROFILES.sine;
    const wlB = snap.wavelength.wavelengthCm > 0 ? `λ=${snap.wavelength.wavelengthCm.toFixed(1)}cm` : '无声波';

    this.elAbBMain.textContent = `${snap.scope.freqHz.toFixed(1)} Hz · ${snap.scope.decibels.toFixed(0)} dB`;
    this.elAbBSub.textContent = `${profB.shortName} · ${wlB}`;

    if (this.pinnedTraceA) {
      const a = this.pinnedTraceA;
      const wlA = a.wavelengthCm > 0 ? `λ=${a.wavelengthCm.toFixed(1)}cm` : '无声波';
      this.elAbAMain.textContent = `${a.freqHz.toFixed(1)} Hz · ${a.decibels.toFixed(0)} dB`;
      this.elAbASub.textContent = `${a.timbreName} · ${wlA}`;
      const df = snap.scope.freqHz - a.freqHz;
      const ddb = snap.scope.decibels - a.decibels;
      this.elAbDeltaLine.textContent = `Δf = ${df >= 0 ? '+' : ''}${df.toFixed(1)} Hz ｜ Δ响度 = ${ddb >= 0 ? '+' : ''}${ddb.toFixed(0)} dB ｜ 琥珀虚线(A) vs 青色实线(B)`;
      this.elTraceABadge.hidden = false;
      this.elTraceABadge.textContent = `📌 CH-A ${a.freqHz.toFixed(0)}Hz·${a.timbreName}`;
    } else {
      this.elAbAMain.textContent = '尚未锁定参考波';
      this.elAbASub.textContent = '点击 📌 定格当前波形作对比';
      this.elAbDeltaLine.textContent = 'Δf = — ｜ 提示：锁定 A 通道后再改音调、响度或音色，两道波同屏对比！';
      this.elTraceABadge.hidden = true;
    }
  }

  updateFftChart(snap, force = false) {
    if (!this.fftChart) return;
    const amp = clamp(this.anim.scopeAmp > 0.01 ? this.anim.scopeAmp : snap.scope.amplitude, 0, 1);
    const freq = Math.round(snap.scope.freqHz * 10) / 10;
    const timbre = snap.timbre;
    const key = `${timbre}:${Math.round(freq)}:${Math.round(amp * 20)}`;
    if (!force && key === this.lastFftSyncKey) return;
    this.lastFftSyncKey = key;

    const spec = computeHarmonicSpectrum({
      freqHz: freq,
      timbre,
      amplitude: amp,
      harmonicCount: 6,
    });
    const points = spec.harmonics.map((h) => ({ x: h.order, y: h.energyPct }));
    this.fftChart.setSeriesData('fft', points);

    const h1 = spec.harmonics[0]?.freqHz || 0;
    const h2 = spec.harmonics[1]?.freqHz || 0;
    const h3 = spec.harmonics[2]?.freqHz || 0;
    this.elFftSummaryLine.textContent = `${spec.timbreName}：f₀=${h1}Hz · 2次=${h2}Hz · 3次=${h3}Hz ｜ ${spec.desc}`;
  }

  buildPianoKeyboardDOM() {
    this.elPianoKeyboard.innerHTML = '';
    const whiteNotes = PIANO_NOTES.filter((n) => !n.isBlack);
    // 按白键顺序定位 5 个黑键在 8 个白键中的横向百分比中心
    const blackLeftPct = {
      cs4: 12.5,
      ds4: 25.0,
      fs4: 50.0,
      gs4: 62.5,
      as4: 75.0,
    };

    for (const n of whiteNotes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'piano-key-white';
      btn.dataset.noteId = n.id;
      btn.setAttribute('aria-label', `${n.name} ${n.solfege} ${n.freqHz} Hz`);
      btn.innerHTML = `<span class="pk-sol">${n.solfege}</span><span class="pk-name">${n.name}</span>`;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.playPianoNote(n.id);
      });
      this.elPianoKeyboard.appendChild(btn);
    }

    for (const n of PIANO_NOTES.filter((item) => item.isBlack)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'piano-key-black';
      btn.dataset.noteId = n.id;
      btn.style.left = `${blackLeftPct[n.id]}%`;
      btn.setAttribute('aria-label', `${n.name} ${n.freqHz} Hz`);
      btn.textContent = n.name.replace('4', '');
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.playPianoNote(n.id);
      });
      this.elPianoKeyboard.appendChild(btn);
    }
  }

  renderReferenceEncyclopedia() {
    this.elAcousticRefList.innerHTML = '';
    for (const item of ACOUSTIC_REFERENCE_CARDS) {
      const card = document.createElement('div');
      card.className = 'ref-item';
      card.innerHTML = `
        <div class="ref-item-head">${item.icon} ${item.title}</div>
        <div class="ref-item-formula">${item.formula}</div>
        <div class="ref-item-desc">${item.desc}</div>
      `;
      this.elAcousticRefList.appendChild(card);
    }
  }

  renderUnlockedCards() {
    const solvedLevels = LEVELS.filter((lv) => (this.progress[lv.id] || 0) > 0);
    this.elUnlockedCountVal.textContent = `${solvedLevels.length} / ${LEVELS.length}`;
    this.workbench?.setGuideBadge(solvedLevels.length);
    this.elUnlockedCardsList.innerHTML = '';

    if (solvedLevels.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'unlocked-empty';
      empty.textContent = '通关各关科学探究后，解锁的声学原理卡将自动收藏在这里！';
      this.elUnlockedCardsList.appendChild(empty);
      return;
    }

    for (const lv of solvedLevels) {
      const stars = this.progress[lv.id] || 1;
      const item = document.createElement('div');
      item.className = 'ref-item';
      item.innerHTML = `
        <div class="ref-item-head">第 ${lv.id} 关 · ${lv.scienceCard.title} ${'⭐'.repeat(stars)}</div>
        <div class="ref-item-formula">${lv.scienceCard.formula}</div>
        <div class="ref-item-desc">${lv.scienceCard.body}</div>
      `;
      this.elUnlockedCardsList.appendChild(item);
    }
  }

  syncPredictGateForContext() {
    if (!this.predictGate) return;
    if (!this.isSandbox) {
      const level = LEVELS[this.levelIdx];
      const poe = POE_PROMPTS[level.id];
      if (poe) this.predictGate.setQuestion(poe);
      return;
    }
    if (this.lab.apparatus === 'piano') {
      this.predictGate.setQuestion(POE_PROMPTS.piano);
    } else if (this.lab.apparatus === 'sonar') {
      this.predictGate.setQuestion(this.lab.sonarMode === 'doppler' ? POE_PROMPTS.doppler : POE_PROMPTS.echo);
    } else if (this.lab.apparatus === 'drum') {
      this.predictGate.setQuestion(POE_PROMPTS[2]);
    } else if (this.lab.apparatus === 'vacuum') {
      this.predictGate.setQuestion(POE_PROMPTS[4]);
    } else if (this.lab.apparatus === 'string') {
      this.predictGate.setQuestion(POE_PROMPTS[5]);
    } else {
      this.predictGate.setQuestion(POE_PROMPTS[12]);
    }
  }

  bindEvents() {
    this.elMuteBtn.addEventListener('click', () => {
      const muted = sound.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
      this.elMuteBtn.classList.toggle('active', muted);
      if (muted && this.lab.dopplerAudioOn) {
        this.lab.dopplerAudioOn = false;
        this.syncAllUI();
      }
    });

    this.elSpeakBtn.addEventListener('click', () => {
      sound.playClick();
      sound.speak(null, this.currentConfig().question);
    });

    // Tab 2 双通道 A/B 快捷按钮
    this.elAbPinBtn.addEventListener('click', () => this.pinChannelA());
    this.elAbClearBtn.addEventListener('click', () => this.clearChannelA());

    // Tab 3 快捷启动 Pro 新实验台
    this.elLaunchPianoBtn.addEventListener('click', () => this.launchProBench('piano'));
    this.elLaunchEchoBtn.addEventListener('click', () => this.launchProBench('sonar', 'echo'));
    this.elLaunchDopplerBtn.addEventListener('click', () => this.launchProBench('sonar', 'doppler'));
    this.elReturnMissionBtn.addEventListener('click', () => {
      this.loadLevel(this.lastMissionIdx, true);
      this.workbench?.setTab('control');
    });

    // 沙盒六大装置切换
    this.ctrlSandboxApp.querySelectorAll('[data-app]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.isSandbox) return;
        this.clearMelodyTimers();
        sound.stopDopplerSiren();
        const app = btn.dataset.app;
        this.lab.apparatus = app;
        this.anim.soundRings = [];
        this.anim.echoPulse = null;
        if (app === 'vacuum' && !this.lab.medium) this.lab.medium = 'air';
        if (app === 'sonar' && this.lab.sonarMode === 'doppler') {
          this.anim.dopplerWaves = [];
        }
        sound.playClick();
        this.syncPredictGateForContext();
        this.syncAllUI();
        if (app === 'piano') this.playPianoNote(this.lab.pianoNoteId);
        else if (app === 'sonar' && this.lab.sonarMode === 'echo') this.fireEchoPulse();
      });
    });

    // 跳米粒大鼓事件
    this.elDrumForceSlider.addEventListener('input', () => {
      this.triggerDrumStrike(Number(this.elDrumForceSlider.value));
    });
    this.elDrumForceDec.addEventListener('click', () => {
      const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
      this.triggerDrumStrike(clamp(cur - 10, 10, 100));
    });
    this.elDrumForceInc.addEventListener('click', () => {
      const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
      this.triggerDrumStrike(clamp(cur + 10, 10, 100));
    });
    this.elDrumSoftBtn.addEventListener('click', () => this.triggerDrumStrike(20));
    this.elDrumMidBtn.addEventListener('click', () => this.triggerDrumStrike(55));
    this.elDrumHardBtn.addEventListener('click', () => this.triggerDrumStrike(90));
    this.elDrumStrikeBtn.addEventListener('click', () => {
      this.triggerDrumStrike(Number(this.elDrumForceSlider.value) || 60);
    });
    this.elDrumStopBtn.addEventListener('click', () => this.stopDrumVibration());

    // 真空罩抽气泵事件
    this.elAirPressureSlider.addEventListener('input', () => {
      const prev = this.lab.airPressurePct;
      const next = Number(this.elAirPressureSlider.value);
      this.setAirPressure(next, next < prev);
    });
    this.elPumpOutBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct - 20, true));
    this.elPumpInBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct + 20, false));
    this.elPumpVacuumBtn.addEventListener('click', () => this.setAirPressure(this.lab.airPressurePct - 25, true));
    this.elPumpRefillBtn.addEventListener('click', () => this.setAirPressure(100, false));
    this.elBellRingBtn.addEventListener('click', () => this.triggerBellPing(true));

    // 橡皮筋吉他事件
    this.elStringLengthSlider.addEventListener('input', () => {
      this.lab.lengthCm = Number(this.elStringLengthSlider.value);
      this.triggerStringPluck(false);
    });
    this.elLengthDec.addEventListener('click', () => {
      this.lab.lengthCm = clamp(this.lab.lengthCm - 2, 18, 60);
      this.triggerStringPluck(true);
    });
    this.elLengthInc.addEventListener('click', () => {
      this.lab.lengthCm = clamp(this.lab.lengthCm + 2, 18, 60);
      this.triggerStringPluck(true);
    });

    this.elStringTensionSlider.addEventListener('input', () => {
      this.lab.tension = Number(this.elStringTensionSlider.value);
      this.triggerStringPluck(false);
    });
    this.elTensionDec.addEventListener('click', () => {
      this.lab.tension = clamp(this.lab.tension - 5, 10, 100);
      this.triggerStringPluck(true);
    });
    this.elTensionInc.addEventListener('click', () => {
      this.lab.tension = clamp(this.lab.tension + 5, 10, 100);
      this.triggerStringPluck(true);
    });

    this.elThicknessButtons.querySelectorAll('[data-thick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const thick = btn.dataset.thick;
        this.lab.thickness = thick;
        if (!this.lab.testedThicknesses.includes(thick)) {
          this.lab.testedThicknesses.push(thick);
        }
        this.triggerStringPluck(true);
      });
    });

    this.elStringPluckBtn.addEventListener('click', () => this.triggerStringPluck(true));

    // 水杯编钟事件
    this.elCupModeTapBtn.addEventListener('click', () => this.setCupMode('tap'));
    this.elCupModeBlowBtn.addEventListener('click', () => this.setCupMode('blow'));

    this.elCupWaterSlider.addEventListener('input', () => {
      this.setActiveCupWater(Number(this.elCupWaterSlider.value), false);
    });
    this.elCupWaterSlider.addEventListener('change', () => {
      this.playCup(this.lab.activeCupIndex);
    });
    this.elCupWaterDec.addEventListener('click', () => {
      const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
      this.setActiveCupWater(clamp(cur - 5, 0, 100), true);
    });
    this.elCupWaterInc.addEventListener('click', () => {
      const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
      this.setActiveCupWater(clamp(cur + 5, 0, 100), true);
    });

    this.elCupPlayOneBtn.addEventListener('click', () => this.playCup(this.lab.activeCupIndex));
    this.elCupPlayAllBtn.addEventListener('click', () => this.playAllCupsSequential());
    this.elCupPlayTwinkleBtn.addEventListener('click', () => this.playTwinkleMelody());

    // Pro 新实验台 ①：八度音色钢琴事件
    this.elTimbreButtons.querySelectorAll('[data-timbre]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lab.pianoTimbre = btn.dataset.timbre;
        this.playPianoNote(this.lab.pianoNoteId);
      });
    });
    this.elPianoDemoTimbreBtn.addEventListener('click', () => this.playTimbreCompareDemo());
    this.elPianoDemoScaleBtn.addEventListener('click', () => this.playPianoScaleDemo());

    // Pro 新实验台 ②：声呐回声 & 多普勒小车事件
    this.elSonarEchoBtn.addEventListener('click', () => this.setSonarMode('echo'));
    this.elSonarDopplerBtn.addEventListener('click', () => this.setSonarMode('doppler'));

    this.elEchoMedAirBtn.addEventListener('click', () => {
      this.lab.echoMedium = 'air';
      this.anim.echoPulse = null;
      sound.playClick();
      this.syncAllUI();
    });
    this.elEchoMedWaterBtn.addEventListener('click', () => {
      this.lab.echoMedium = 'water';
      this.anim.echoPulse = null;
      sound.playClick();
      this.syncAllUI();
    });
    this.elEchoDistSlider.addEventListener('input', () => {
      this.lab.echoDistanceM = clamp(Number(this.elEchoDistSlider.value), 17, 340);
      this.syncAllUI();
    });
    this.elEchoDistDec.addEventListener('click', () => {
      this.lab.echoDistanceM = clamp(this.lab.echoDistanceM - 17, 17, 340);
      sound.playClick();
      this.syncAllUI();
    });
    this.elEchoDistInc.addEventListener('click', () => {
      this.lab.echoDistanceM = clamp(this.lab.echoDistanceM + 17, 17, 340);
      sound.playClick();
      this.syncAllUI();
    });
    this.elEchoPingBtn.addEventListener('click', () => this.fireEchoPulse());

    this.elDopplerSpeedSlider.addEventListener('input', () => {
      this.lab.dopplerSpeedMs = clamp(Number(this.elDopplerSpeedSlider.value), 0, 120);
      this.syncAllUI();
    });
    this.elDopplerSpeedDec.addEventListener('click', () => {
      this.lab.dopplerSpeedMs = clamp(this.lab.dopplerSpeedMs - 10, 0, 120);
      sound.playClick();
      this.syncAllUI();
    });
    this.elDopplerSpeedInc.addEventListener('click', () => {
      this.lab.dopplerSpeedMs = clamp(this.lab.dopplerSpeedMs + 10, 0, 120);
      sound.playClick();
      this.syncAllUI();
    });
    this.elDopplerFreqSlider.addEventListener('input', () => {
      this.lab.dopplerFreqHz = clamp(Number(this.elDopplerFreqSlider.value), 300, 600);
      this.syncAllUI();
    });
    this.elDopplerDirLeftBtn.addEventListener('click', () => {
      this.lab.dopplerDir = -1;
      if (this.lab.dopplerCarX < -180) this.lab.dopplerCarX = 240;
      sound.playClick();
      this.syncAllUI();
    });
    this.elDopplerDirRightBtn.addEventListener('click', () => {
      this.lab.dopplerDir = 1;
      if (this.lab.dopplerCarX > 180) this.lab.dopplerCarX = -240;
      sound.playClick();
      this.syncAllUI();
    });
    this.elDopplerToggleRunBtn.addEventListener('click', () => {
      this.lab.dopplerRunning = !this.lab.dopplerRunning;
      if (!this.lab.dopplerRunning) sound.stopDopplerSiren();
      else if (this.lab.dopplerAudioOn) {
        const snap = computeLabSnapshot(this.lab);
        sound.startDopplerSiren(snap.doppler.observedFreqHz, 0.12);
      }
      sound.playClick();
      this.syncAllUI();
    });
    this.elDopplerAudioBtn.addEventListener('click', () => {
      this.lab.dopplerAudioOn = !this.lab.dopplerAudioOn;
      if (this.lab.dopplerAudioOn && this.lab.dopplerRunning && !this.timeCtrl?.getState().paused) {
        const snap = computeLabSnapshot(this.lab);
        sound.startDopplerSiren(snap.doppler.observedFreqHz, 0.12);
      } else {
        sound.stopDopplerSiren();
      }
      sound.playClick();
      this.syncAllUI();
    });

    // 主按钮事件
    this.elSubmitBtn.addEventListener('click', () => this.handleSubmit());
    this.elHintBtn.addEventListener('click', () => this.handleHint());
    this.elResetBtn.addEventListener('click', () => this.handleReset());
    this.elNextBtn.addEventListener('click', () => this.goNextLevel());

    // 画布直接交互
    this.canvas.addEventListener('pointerdown', (e) => this.handleCanvasPointerDown(e));
    window.addEventListener('pointermove', (e) => this.handleCanvasPointerMove(e));
    window.addEventListener('pointerup', () => {
      if (this.draggingFret) {
        this.draggingFret = false;
        this.triggerStringPluck(true);
      }
      if (this.draggingWall) {
        this.draggingWall = false;
      }
    });

    // 键盘快捷键
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  handleCanvasPointerDown(e) {
    const { x, y } = this.getCanvasPoint(e);
    if (y > SPLIT_Y) {
      // 点击示波器区域可快速暂停/继续波形
      const paused = this.timeCtrl?.getState().paused;
      this.timeCtrl?.setPaused(!paused);
      sound.playClick();
      return;
    }

    const app = this.lab.apparatus;
    if (app === 'drum') {
      this.triggerDrumStrike(Number(this.elDrumForceSlider.value) || 60);
    } else if (app === 'vacuum') {
      const cfg = this.currentConfig();
      const canPump = this.isSandbox || cfg.controls.includes('vacuumPump');
      if (canPump && x > 430) {
        this.setAirPressure(this.lab.airPressurePct - 20, true);
      } else {
        this.triggerBellPing(true);
      }
    } else if (app === 'string') {
      const cfg = this.currentConfig();
      const canLength = this.isSandbox || cfg.controls.includes('stringLength');
      const fretX = this.lengthToFretX(this.lab.lengthCm);
      if (canLength && Math.abs(x - fretX) < 28 && y > 90 && y < 235) {
        this.draggingFret = true;
      } else {
        this.triggerStringPluck(true);
      }
    } else if (app === 'cups') {
      for (const rect of this.cupRects) {
        if (x >= rect.x - 8 && x <= rect.x + rect.w + 8 && y >= rect.y - 30 && y <= rect.y + rect.h + 18) {
          this.lab.activeCupIndex = rect.index;
          this.playCup(rect.index);
          this.syncAllUI();
          return;
        }
      }
    } else if (app === 'piano') {
      // 先检测黑键（上层），再检测白键
      for (const kr of this.pianoKeyRects.filter((r) => r.isBlack)) {
        if (x >= kr.x && x <= kr.x + kr.w && y >= kr.y && y <= kr.y + kr.h) {
          this.playPianoNote(kr.id);
          return;
        }
      }
      for (const kr of this.pianoKeyRects.filter((r) => !r.isBlack)) {
        if (x >= kr.x && x <= kr.x + kr.w && y >= kr.y && y <= kr.y + kr.h) {
          this.playPianoNote(kr.id);
          return;
        }
      }
      this.playPianoNote(this.lab.pianoNoteId);
    } else if (app === 'sonar') {
      if (this.lab.sonarMode === 'echo') {
        const wallX = this.echoDistToX(this.lab.echoDistanceM);
        if (Math.abs(x - wallX) < 34 && y > 50 && y < SPLIT_Y - 22) {
          this.draggingWall = true;
        } else {
          this.fireEchoPulse();
        }
      } else {
        // 多普勒小车：点击画布切换行驶方向或重新发车
        this.lab.dopplerRunning = !this.lab.dopplerRunning;
        if (!this.lab.dopplerRunning) sound.stopDopplerSiren();
        else if (this.lab.dopplerAudioOn) {
          const snap = computeLabSnapshot(this.lab);
          sound.startDopplerSiren(snap.doppler.observedFreqHz, 0.12);
        }
        sound.playClick();
        this.syncAllUI();
      }
    }
  }

  handleCanvasPointerMove(e) {
    if (this.draggingFret) {
      const { x } = this.getCanvasPoint(e);
      const lengthCm = this.fretXToLength(x);
      if (lengthCm !== this.lab.lengthCm) {
        this.lab.lengthCm = lengthCm;
        this.syncAllUI();
      }
    } else if (this.draggingWall) {
      const { x } = this.getCanvasPoint(e);
      const dist = this.echoXToDist(x);
      if (dist !== this.lab.echoDistanceM) {
        this.lab.echoDistanceM = dist;
        this.syncAllUI();
      }
    }
  }

  lengthToFretX(lengthCm) {
    const pxPerCm = 6.8;
    return clamp(560 - lengthCm * pxPerCm, 140, 445);
  }

  fretXToLength(x) {
    const pxPerCm = 6.8;
    return clamp(Math.round((560 - x) / pxPerCm), 18, 60);
  }

  echoDistToX(distM) {
    // 发射器在 x=104；距离 17..340m 映射到 x=156..576
    return clamp(134 + (distM / 340) * 442, 156, 576);
  }

  echoXToDist(x) {
    return clamp(Math.round(((x - 134) / 442) * 340), 17, 340);
  }

  handleKeyDown(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    // 钢琴模式电脑键盘弹奏 A W S E D F T G Y H U J K
    if (this.lab.apparatus === 'piano' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const noteId = PIANO_KEY_MAP[e.key.toLowerCase()];
      if (noteId) {
        e.preventDefault();
        this.playPianoNote(noteId);
        return;
      }
    }

    if (e.key === ' ') {
      e.preventDefault();
      if (this.lab.apparatus === 'drum') {
        this.triggerDrumStrike(Number(this.elDrumForceSlider.value) || 60);
      } else if (this.lab.apparatus === 'vacuum') {
        this.triggerBellPing(true);
      } else if (this.lab.apparatus === 'string') {
        this.triggerStringPluck(true);
      } else if (this.lab.apparatus === 'cups') {
        this.playCup(this.lab.activeCupIndex);
      } else if (this.lab.apparatus === 'piano') {
        this.playPianoNote(this.lab.pianoNoteId);
      } else if (this.lab.apparatus === 'sonar') {
        if (this.lab.sonarMode === 'echo') this.fireEchoPulse();
        else this.elDopplerToggleRunBtn.click();
      }
      return;
    }

    if (e.key === 'Enter') {
      if (this.isSandbox) return;
      e.preventDefault();
      if (this.solved) this.goNextLevel();
      else this.handleSubmit();
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const cfg = this.currentConfig();
      const ctrls = cfg.controls || [];
      if (this.lab.apparatus === 'drum') {
        e.preventDefault();
        const cur = this.lab.strikeForce || Number(this.elDrumForceSlider.value) || 50;
        this.triggerDrumStrike(clamp(cur + dir * 10, 10, 100));
      } else if (this.lab.apparatus === 'vacuum' && (this.isSandbox || ctrls.includes('vacuumPump'))) {
        e.preventDefault();
        this.setAirPressure(this.lab.airPressurePct + dir * 10, dir < 0);
      } else if (this.lab.apparatus === 'string') {
        e.preventDefault();
        if (this.isSandbox || ctrls.includes('stringLength')) {
          this.lab.lengthCm = clamp(this.lab.lengthCm + dir * 2, 18, 60);
          this.triggerStringPluck(true);
        } else if (ctrls.includes('stringTension')) {
          this.lab.tension = clamp(this.lab.tension + dir * 5, 10, 100);
          this.triggerStringPluck(true);
        }
      } else if (this.lab.apparatus === 'cups') {
        e.preventDefault();
        const cur = this.lab.cups[this.lab.activeCupIndex] ?? 50;
        this.setActiveCupWater(clamp(cur + dir * 5, 0, 100), true);
      } else if (this.lab.apparatus === 'sonar') {
        e.preventDefault();
        if (this.lab.sonarMode === 'echo') {
          this.lab.echoDistanceM = clamp(this.lab.echoDistanceM + dir * 17, 17, 340);
          this.syncAllUI();
        } else {
          this.lab.dopplerSpeedMs = clamp(this.lab.dopplerSpeedMs + dir * 10, 0, 120);
          this.syncAllUI();
        }
      }
      return;
    }

    if (this.lab.apparatus === 'cups' && /^[1-6]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < this.lab.cups.length) {
        this.lab.activeCupIndex = idx;
        this.playCup(idx);
        this.syncAllUI();
      }
    }
  }

  // ==================== 物理实验动作 ====================

  triggerDrumStrike(force) {
    const f = clamp(Math.round(force), 10, 100);
    this.lab.strikeForce = f;
    this.lab.strikeCount = (this.lab.strikeCount || 0) + 1;
    this.lab.testedForces.push(f);
    this.elDrumForceSlider.value = String(f);

    const metrics = computeDrumMetrics({ strikeForce: f });
    this.anim.drumVibAmp = metrics.amplitude;
    this.anim.drumHoldAmp = metrics.amplitude;
    this.anim.drumHoldTimer = 2.8;
    this.anim.drumStickSwing = 1.0;
    this.anim.drumLastPeakPx = metrics.riceBouncePx;
    this.anim.scopeFreq = metrics.freqHz;
    this.anim.scopeAmp = metrics.amplitude;
    this.anim.scopeColor = '#fb923c';
    this.anim.scopeTimbre = 'percussion';

    const g = 680;
    const baseV = Math.sqrt(2 * g * metrics.riceBouncePx);
    for (let i = 0; i < this.riceGrains.length; i++) {
      const grain = this.riceGrains[i];
      const radialFactor = 1 - 0.35 * Math.abs(grain.xOffset / 92);
      const jitter = 0.86 + ((i * 19) % 10) * 0.028;
      grain.vy = -baseV * radialFactor * jitter;
      grain.vrot = ((i % 2 === 0 ? 1 : -1) * (4 + metrics.amplitude * 10));
    }

    this.anim.soundRings.push({
      x: 320,
      y: 146,
      r: 34,
      maxR: 130 + metrics.amplitude * 95,
      alpha: 0.35 + metrics.amplitude * 0.55,
      color: '#fb923c',
    });

    sound.playDrumHit(metrics.amplitude);
    this.syncAllUI();
  }

  stopDrumVibration() {
    this.lab.strikeForce = 0;
    this.anim.drumVibAmp = 0;
    this.anim.drumHoldAmp = 0;
    this.anim.drumHoldTimer = 0;
    this.anim.drumLastPeakPx = 0;
    this.anim.scopeAmp = 0;
    for (const grain of this.riceGrains) {
      grain.y = 0;
      grain.vy = 0;
      grain.vrot = 0;
    }
    sound.playClick();
    this.setFeedback('✋ 你按住了鼓面！振动立刻停止，小米粒安静躺下，示波器变成直线，声音也马上消失啦！', 'warn');
    this.syncAllUI();
  }

  setMedium(mediumId) {
    this.lab.medium = mediumId;
    if (mediumId === 'vacuum') {
      this.lab.airPressurePct = 0;
    } else if (mediumId !== 'air') {
      this.lab.airPressurePct = 100;
    } else if (this.lab.airPressurePct === 0) {
      this.lab.airPressurePct = 100;
    }
    if (!this.lab.testedMedia.includes(mediumId)) {
      this.lab.testedMedia.push(mediumId);
    }
    this.triggerBellPing(true);
    this.syncAllUI();
  }

  setAirPressure(nextPct, pumpingOut = true) {
    const p = clamp(Math.round(nextPct), 0, 100);
    if (this.lab.medium === 'vacuum' && p > 0) {
      this.lab.medium = 'air';
    }
    this.lab.airPressurePct = p;
    this.anim.pumpAnimTimer = 0.38;
    this.anim.pumpPistonPos = pumpingOut ? 1 : -1;
    sound.playPumpWhoosh(pumpingOut);

    const tx = computeVacuumTransmission({ airPressurePct: p, medium: this.lab.medium });
    this.anim.scopeAmp = tx.gain;
    this.anim.scopeFreq = 523.25;
    this.anim.scopeColor = tx.canHear ? '#38bdf8' : '#64748b';
    this.anim.scopeTimbre = 'sine';
    if (tx.canHear) {
      setTimeout(() => {
        if (this.lab.apparatus === 'vacuum') {
          this.triggerBellPing(false);
        }
      }, 150);
    }
    this.syncAllUI();
  }

  triggerBellPing(playAudio = true) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    this.anim.bellPulseTimer = 0.65;
    this.anim.scopeFreq = 523.25;
    this.anim.scopeAmp = tx.gain;
    this.anim.scopeColor = tx.medium === 'wood' ? '#fbbf24' : (tx.medium === 'water' ? '#0ea5e9' : '#38bdf8');
    this.anim.scopeTimbre = 'sine';

    if (tx.canHear) {
      const originX = this.isMediumChamberView() ? 185 : 265;
      const originY = this.isMediumChamberView() ? 148 : 166;
      this.anim.soundRings.push({
        x: originX,
        y: originY,
        r: 22,
        maxR: 90 + tx.gain * 115,
        alpha: 0.25 + tx.gain * 0.65,
        color: this.anim.scopeColor,
      });
      if (playAudio) {
        sound.playAlarmPing(tx.gain, tx.medium);
      }
    } else if (playAudio) {
      this.setFeedback('🔇 玻璃罩内已是真空！你看闹钟铃锤还在剧烈抖动，但没有空气做介质，耳朵一点儿也听不到声音！', 'warn');
    }
    this.syncAllUI();
  }

  triggerStringPluck(countAsPluck = true) {
    const info = computeStringFrequency({
      lengthCm: this.lab.lengthCm,
      thickness: this.lab.thickness,
      tension: this.lab.tension,
    });
    if (countAsPluck) {
      this.lab.pluckCount = (this.lab.pluckCount || 0) + 1;
      if (!this.lab.testedThicknesses.includes(info.thicknessId)) {
        this.lab.testedThicknesses.push(info.thicknessId);
      }
    }
    this.anim.stringVibAmp = 1.0;
    this.anim.stringPluckTimer = 1.2;
    this.anim.scopeFreq = info.freqHz;
    this.anim.scopeAmp = 0.85;
    this.anim.scopeColor = '#c084fc';
    this.anim.scopeTimbre = 'violin';
    sound.playStringPluck(info.freqHz, 0.24);
    this.syncAllUI();
  }

  setCupMode(mode) {
    this.clearMelodyTimers();
    const resolved = mode === 'blow' ? 'blow' : 'tap';
    this.lab.cupMode = resolved;
    if (!this.lab.testedCupModes.includes(resolved)) {
      this.lab.testedCupModes.push(resolved);
    }
    this.playCup(this.lab.activeCupIndex);
    this.syncAllUI();
  }

  setActiveCupWater(waterPct, playAfter = true) {
    const idx = clamp(this.lab.activeCupIndex, 0, this.lab.cups.length - 1);
    this.lab.cups[idx] = clamp(Math.round(waterPct), 0, 100);
    if (playAfter) {
      this.playCup(idx);
    } else {
      const info = computeCupFrequency({ waterPct: this.lab.cups[idx], mode: this.lab.cupMode });
      this.anim.scopeFreq = info.freqHz;
      this.anim.scopeAmp = 0.52;
      this.anim.scopeColor = info.noteColor;
      this.anim.scopeTimbre = this.lab.cupMode === 'blow' ? 'flute' : 'glass';
      this.anim.cupRipples[idx] = 0.55;
      sound.playWaterPour();
    }
    this.syncAllUI();
  }

  playCup(idx) {
    const safeIdx = clamp(idx, 0, this.lab.cups.length - 1);
    const waterPct = this.lab.cups[safeIdx];
    const info = computeCupFrequency({ waterPct, mode: this.lab.cupMode });
    this.anim.cupRipples[safeIdx] = 1.0;
    this.anim.cupStrikeIdx = safeIdx;
    this.anim.cupStrikeTimer = 0.42;
    this.anim.scopeFreq = info.freqHz;
    this.anim.scopeAmp = 0.82;
    this.anim.scopeColor = info.noteColor;
    this.anim.scopeTimbre = this.lab.cupMode === 'blow' ? 'flute' : 'glass';
    sound.playCupNote(info.freqHz, 0.25, this.lab.cupMode);
  }

  playAllCupsSequential() {
    this.clearMelodyTimers();
    const count = this.lab.cups.length;
    for (let i = 0; i < count; i++) {
      const timerId = setTimeout(() => {
        if (this.lab.apparatus !== 'cups') return;
        this.lab.activeCupIndex = i;
        this.playCup(i);
        this.syncAllUI();
      }, i * 380);
      this.melodyTimers.push(timerId);
    }
  }

  playTwinkleMelody() {
    this.clearMelodyTimers();
    if (this.lab.cups.length < 6) {
      this.playAllCupsSequential();
      return;
    }
    let elapsedMs = 0;
    for (const step of TWINKLE_MELODY) {
      const timerId = setTimeout(() => {
        if (this.lab.apparatus !== 'cups') return;
        this.lab.activeCupIndex = step.cupIndex;
        this.playCup(step.cupIndex);
        this.syncAllUI();
      }, elapsedMs);
      this.melodyTimers.push(timerId);
      elapsedMs += step.beats * 340;
    }
  }

  // -------------------- Pro 新实验台 ①：八度音色钢琴 --------------------

  playPianoNote(noteId) {
    const note = PIANO_NOTE_BY_ID[noteId] || PIANO_NOTE_BY_ID.a4;
    const timbre = TIMBRE_PROFILES[this.lab.pianoTimbre] ? this.lab.pianoTimbre : 'sine';
    const prof = TIMBRE_PROFILES[timbre];
    this.lab.pianoNoteId = note.id;
    this.anim.pianoGlow = 1.0;
    this.anim.scopeFreq = note.freqHz;
    this.anim.scopeAmp = 0.88;
    this.anim.scopeColor = prof.color;
    this.anim.scopeTimbre = timbre;

    this.anim.soundRings.push({
      x: 320,
      y: 88,
      r: 18,
      maxR: 130,
      alpha: 0.72,
      color: prof.color,
    });

    sound.playTimbreNote(note.freqHz, timbre, 0.26, 0.68);
    this.testedPianoTimbres.add(timbre);
    if (this.testedPianoTimbres.size >= 2 && this.isSandbox && this.lab.apparatus === 'piano') {
      this.predictGate?.reveal('diff_shape');
    }
    this.syncAllUI();
  }

  playTimbreCompareDemo() {
    this.clearMelodyTimers();
    const timbres = ['sine', 'flute', 'violin', 'square'];
    timbres.forEach((tm, idx) => {
      const tid = setTimeout(() => {
        if (this.lab.apparatus !== 'piano') return;
        this.lab.pianoTimbre = tm;
        this.playPianoNote('a4');
        this.setFeedback(`🎼 同一音高 A4 (440 Hz) · 当前音色：${TIMBRE_PROFILES[tm].name} — 观察示波器波形与 FFT 谐波剧变！`, 'ok');
      }, idx * 780);
      this.melodyTimers.push(tid);
    });
  }

  playPianoScaleDemo() {
    this.clearMelodyTimers();
    const scaleIds = ['c4', 'd4', 'e4', 'f4', 'g4', 'a4', 'b4', 'c5'];
    scaleIds.forEach((id, idx) => {
      const tid = setTimeout(() => {
        if (this.lab.apparatus !== 'piano') return;
        this.playPianoNote(id);
      }, idx * 320);
      this.melodyTimers.push(tid);
    });
  }

  // -------------------- Pro 新实验台 ②：声呐回声 & 多普勒小车 --------------------

  setSonarMode(mode) {
    this.clearMelodyTimers();
    sound.stopDopplerSiren();
    this.lab.sonarMode = mode === 'doppler' ? 'doppler' : 'echo';
    this.anim.echoPulse = null;
    this.anim.dopplerWaves = [];
    this.anim.dopplerCrossedObserver = false;
    sound.playClick();
    this.syncPredictGateForContext();
    this.syncAllUI();
    if (this.lab.sonarMode === 'echo') {
      this.fireEchoPulse();
    }
  }

  fireEchoPulse() {
    const echo = computeEchoSonar({
      distanceM: this.lab.echoDistanceM,
      medium: this.lab.echoMedium,
    });
    // 为了孩子清晰看清慢动作波前（尤其海底声呐 1480 m/s 很快），视觉飞行时长做合理慢放映射，而计时器严格按真实物理时间 t 累加！
    const visualDurSec = clamp(echo.roundTripSec * (echo.medium === 'water' ? 5.2 : 1.55), 0.72, 2.8);
    this.anim.echoPulse = {
      phase: 'out',
      progress: 0, // 0..1 单程进度
      visualHalfDur: visualDurSec / 2,
      elapsedSec: 0,
      roundTripSec: echo.roundTripSec,
      distanceM: echo.distanceM,
      speedMs: echo.speedMs,
      medium: echo.medium,
    };
    this.anim.scopeFreq = echo.medium === 'water' ? 620 : 520;
    this.anim.scopeAmp = 0.88;
    this.anim.scopeColor = '#22d3ee';
    this.anim.scopeTimbre = 'sine';
    sound.playSonarPing(echo.medium === 'water' ? 1480 : 1080, 0.22, false);
    this.setFeedback(`📡 已向 ${echo.distanceM} m 处发射声波脉冲！观察波前撞击反射面并返回，计时器正在实时测算往返时间 t...`, '');
    this.syncAllUI();
  }

  launchProBench(apparatus, sonarMode = 'echo') {
    if (!this.isSandbox) {
      this.lastMissionIdx = this.levelIdx;
    }
    this.clearMelodyTimers();
    sound.stopDopplerSiren();
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState({
      ...SANDBOX_MODE.initialState,
      apparatus,
      sonarMode,
      pianoNoteId: 'a4',
      pianoTimbre: 'violin',
      dopplerCarX: -180,
      dopplerDir: 1,
      dopplerRunning: true,
    });
    this.resetAnimForState();
    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');
    this.renderChapterNav();
    this.renderLevelNav();
    this.syncPredictGateForContext();
    this.workbench?.setTab('control');
    this.syncAllUI();

    if (apparatus === 'piano') {
      this.playPianoNote('a4');
      this.setFeedback('🎹 欢迎来到八度音色合成钢琴台！弹奏 C4–C5 并切换 4 种乐器音色，去「📊 频谱与数据」看 FFT 谐波变化吧！', 'ok');
    } else if (sonarMode === 'echo') {
      this.fireEchoPulse();
    } else {
      this.setFeedback('🚑 欢迎来到多普勒警笛车实验台！观察前方压缩波前与后方拉伸波前，点击「警笛声」亲耳听变调！', 'ok');
    }
  }

  // ==================== 关卡与沙盒切换 ====================

  loadLevel(idx, announce = true) {
    this.clearMelodyTimers();
    sound.stopDopplerSiren();
    this.isSandbox = false;
    this.levelIdx = clamp(idx, 0, LEVELS.length - 1);
    this.lastMissionIdx = this.levelIdx;
    const level = LEVELS[this.levelIdx];

    this.wrongAttempts = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.lab = this.cloneState(level.initialState);
    this.resetAnimForState();

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = false;
    this.elHintBtn.hidden = false;
    this.elHelperRow.classList.remove('single');

    this.setFeedback('动手操作实验装置，一边听真实声音变化，一边盯着底部双通道示波器与游标探针吧！');
    this.renderChapterNav();
    this.renderLevelNav();
    this.syncPredictGateForContext();
    this.renderUnlockedCards();
    this.syncAllUI();

    if (announce) {
      sound.playClick();
    }
  }

  enterSandbox() {
    this.clearMelodyTimers();
    sound.stopDopplerSiren();
    this.isSandbox = true;
    this.solved = false;
    this.lab = this.cloneState(SANDBOX_MODE.initialState);
    this.resetAnimForState();

    this.elScienceCard.hidden = true;
    this.elSubmitBtn.hidden = true;
    this.elHintBtn.hidden = true;
    this.elHelperRow.classList.add('single');

    this.setFeedback('🧪 自由实验台已就绪！除四大经典装置外，全新开放「🎹 音色合成钢琴」与「📡 回声/多普勒实验室」！');
    this.renderChapterNav();
    this.renderLevelNav();
    this.syncPredictGateForContext();
    this.syncAllUI();
    sound.speak('sandbox');
  }

  applySandboxPreset(preset) {
    this.clearMelodyTimers();
    sound.stopDopplerSiren();
    this.lab = this.cloneState({ ...this.lab, ...preset.state });
    this.resetAnimForState();
    this.setFeedback(`🧪 ${preset.tip}`, 'ok');
    this.syncPredictGateForContext();
    this.syncAllUI();
    if (this.lab.apparatus === 'drum') {
      this.triggerDrumStrike(this.lab.strikeForce || 75);
    } else if (this.lab.apparatus === 'string') {
      this.triggerStringPluck(true);
    } else if (this.lab.apparatus === 'vacuum') {
      this.triggerBellPing(true);
    } else if (this.lab.apparatus === 'cups') {
      this.playTwinkleMelody();
    } else if (this.lab.apparatus === 'piano') {
      this.playPianoNote(this.lab.pianoNoteId || 'a4');
    } else if (this.lab.apparatus === 'sonar') {
      if (this.lab.sonarMode === 'echo') this.fireEchoPulse();
    }
  }

  resetAnimForState() {
    const snap = computeLabSnapshot(this.lab);
    this.anim.drumVibAmp = 0;
    this.anim.drumHoldAmp = this.lab.strikeForce > 0 ? snap.drum.amplitude : 0;
    this.anim.drumHoldTimer = 0;
    this.anim.drumLastPeakPx = this.lab.strikeForce > 0 ? snap.drum.riceBouncePx : 0;
    this.anim.stringVibAmp = 0;
    this.anim.cupRipples = [0, 0, 0, 0, 0, 0];
    this.anim.cupStrikeIdx = -1;
    this.anim.cupStrikeTimer = 0;
    this.anim.pianoGlow = 0;
    this.anim.echoPulse = null;
    this.anim.echoWallFlash = 0;
    this.anim.echoReceiveFlash = 0;
    this.anim.dopplerWaves = [];
    this.anim.dopplerEmitAccum = 0;
    this.anim.soundRings = [];
    this.anim.scopeFreq = snap.scope.freqHz || 261.6;
    this.anim.scopeTimbre = snap.timbre;
    this.anim.scopeAmp = this.lab.apparatus === 'drum'
      ? snap.drum.amplitude
      : (this.lab.apparatus === 'vacuum' ? snap.vacuum.gain : 0.45);
    for (const grain of this.riceGrains) {
      grain.y = 0;
      grain.vy = 0;
      grain.vrot = 0;
    }
  }

  handleSubmit() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    const res = evaluateMission(this.lab, level);

    if (res.passed) {
      this.solved = true;
      const stars = calculateStars(this.wrongAttempts, this.hintsUsed);
      this.saveProgress(level.id, stars);
      this.setFeedback(`🎉 ${res.feedback}（获得 ${'⭐'.repeat(stars)}）`, 'ok');

      this.predictGate?.reveal();

      this.elScienceTitle.textContent = level.scienceCard.title;
      this.elScienceBody.textContent = level.scienceCard.body;
      this.elScienceFormula.textContent = level.scienceCard.formula;
      this.elNextBtn.textContent = this.levelIdx < LEVELS.length - 1 ? '下一关 ➔' : '🧪 前往自由实验台 ➔';
      this.elScienceCard.hidden = false;

      sound.playWin();
      sound.speak('win');
      this.renderLevelNav();
      this.renderUnlockedCards();
      this.updateStarBadge();
      return;
    }

    this.wrongAttempts += 1;
    this.setFeedback(res.feedback, 'err');
    sound.playWrong();
  }

  handleHint() {
    if (this.isSandbox) return;
    const level = LEVELS[this.levelIdx];
    this.hintsUsed += 1;
    this.setFeedback(`💡 提示：${level.hint}`, 'warn');
    sound.playHint();
  }

  handleReset() {
    sound.playClick();
    if (this.isSandbox) {
      this.enterSandbox();
    } else {
      this.loadLevel(this.levelIdx, false);
    }
  }

  goNextLevel() {
    if (this.levelIdx < LEVELS.length - 1) {
      this.loadLevel(this.levelIdx + 1, true);
    } else {
      this.enterSandbox();
    }
  }

  setFeedback(text, tone = '') {
    this.elFeedback.textContent = text;
    this.elFeedback.className = `feedback-box${tone ? ` ${tone}` : ''}`;
  }

  // ==================== UI 渲染同步 ====================

  updateStarBadge() {
    const total = Object.values(this.progress).reduce((sum, s) => sum + s, 0);
    this.elTotalStars.textContent = `⭐ ${total} / ${LEVELS.length * 3}`;
  }

  renderChapterNav() {
    const currentChap = this.isSandbox ? null : LEVELS[this.levelIdx].chapter;
    this.elChapterStrip.innerHTML = '';

    for (const chap of CHAPTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chap-btn${currentChap === chap.id ? ' active' : ''}`;
      btn.style.setProperty('--cc', chap.color);
      btn.textContent = `${chap.icon} ${chap.name}`;
      btn.addEventListener('click', () => {
        const firstIdx = LEVELS.findIndex((lv) => lv.chapter === chap.id);
        this.loadLevel(firstIdx >= 0 ? firstIdx : 0, true);
        sound.speak(`chapter_${chap.id}`);
      });
      this.elChapterStrip.appendChild(btn);
    }

    const sbBtn = document.createElement('button');
    sbBtn.type = 'button';
    sbBtn.className = `chap-btn sandbox-tab${this.isSandbox ? ' active' : ''}`;
    sbBtn.textContent = '🧪 自由实验台 & Pro新实验';
    sbBtn.addEventListener('click', () => this.enterSandbox());
    this.elChapterStrip.appendChild(sbBtn);
  }

  renderLevelNav() {
    this.elLevelStrip.innerHTML = '';
    if (this.isSandbox) {
      for (const preset of SANDBOX_MODE.presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sandbox-preset-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => this.applySandboxPreset(preset));
        this.elLevelStrip.appendChild(btn);
      }
      return;
    }

    const currentChap = LEVELS[this.levelIdx].chapter;
    const chapLevels = LEVELS.filter((lv) => lv.chapter === currentChap);
    for (const lv of chapLevels) {
      const idx = LEVELS.findIndex((item) => item.id === lv.id);
      const stars = this.progress[lv.id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lv-pill${idx === this.levelIdx ? ' active' : ''}`;
      btn.innerHTML = `
        <span class="lv-num">第 ${lv.id} 关 · ${lv.title.split('：')[0]}</span>
        <span class="lv-stars">${stars > 0 ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆'}</span>
      `;
      btn.addEventListener('click', () => this.loadLevel(idx, true));
      this.elLevelStrip.appendChild(btn);
    }
  }

  isMediumChamberView() {
    const cfg = this.currentConfig();
    if (!this.isSandbox) return cfg.sceneVariant === 'medium';
    return this.lab.medium === 'water' || this.lab.medium === 'wood';
  }

  syncAllUI() {
    const cfg = this.currentConfig();
    const ctrls = cfg.controls || [];
    const snap = computeLabSnapshot(this.lab);
    const app = this.lab.apparatus;

    this.updateStarBadge();
    this.elQuestion.textContent = cfg.question;
    this.elLevelTag.textContent = this.isSandbox ? '🧪 自由实验室' : `第 ${cfg.id} / ${LEVELS.length} 关`;
    this.elLevelTag.classList.toggle('sandbox', this.isSandbox);
    this.elReturnMissionBtn.hidden = !this.isSandbox;

    // 底部状态胶囊
    this.elFreqBadge.textContent = `〰️ ${snap.scope.freqHz.toFixed(1)} Hz`;
    this.elDbBadge.textContent = `🔊 ${snap.scope.decibels.toFixed(0)} dB`;
    this.elLambdaBadge.textContent = snap.wavelength.wavelengthCm > 0
      ? `📏 λ ${snap.wavelength.wavelengthCm.toFixed(1)} cm`
      : '📏 λ 无介质';
    this.elStateBadge.textContent = `🎵 ${snap.scope.label}`;

    // 显隐各控制面板
    this.ctrlSandboxApp.hidden = !this.isSandbox;
    this.elSandboxTelemetry.hidden = !this.isSandbox;

    const showDrum = app === 'drum' && (this.isSandbox || ctrls.includes('drumStrike'));
    const showMedium = app === 'vacuum' && (this.isSandbox || ctrls.includes('mediumSelect'));
    const showPump = app === 'vacuum' && (
      (this.isSandbox && (this.lab.medium === 'air' || this.lab.medium === 'vacuum'))
      || ctrls.includes('vacuumPump')
    );
    const showBell = app === 'vacuum' && (this.isSandbox || ctrls.includes('bellPlay'));
    const showStrLen = app === 'string' && (this.isSandbox || ctrls.includes('stringLength'));
    const showStrTen = app === 'string' && (this.isSandbox || ctrls.includes('stringTension'));
    const showStrThk = app === 'string' && (this.isSandbox || ctrls.includes('stringThickness'));
    const showStrPlk = app === 'string' && (this.isSandbox || ctrls.includes('stringPluck'));
    const showCupMode = app === 'cups' && (this.isSandbox || ctrls.includes('cupsMode'));
    const showCupWater = app === 'cups' && (this.isSandbox || ctrls.includes('cupsWater'));
    const showCupPlay = app === 'cups' && (this.isSandbox || ctrls.includes('cupsPlay'));
    const showPiano = app === 'piano' && this.isSandbox;
    const showSonar = app === 'sonar' && this.isSandbox;
    const showChoice = !this.isSandbox && ctrls.includes('choice') && Array.isArray(cfg.choices);

    this.ctrlDrum.hidden = !showDrum;
    this.ctrlMedium.hidden = !showMedium;
    this.ctrlVacuumPump.hidden = !showPump;
    this.ctrlBellPlay.hidden = !showBell;
    this.ctrlStringLength.hidden = !showStrLen;
    this.ctrlStringTension.hidden = !showStrTen;
    this.ctrlStringThickness.hidden = !showStrThk;
    this.ctrlStringPluck.hidden = !showStrPlk;
    this.ctrlCupsMode.hidden = !showCupMode;
    this.ctrlCupsWater.hidden = !showCupWater;
    this.ctrlCupsPlay.hidden = !showCupPlay;
    this.ctrlPiano.hidden = !showPiano;
    this.ctrlSonarDoppler.hidden = !showSonar;
    this.ctrlChoice.hidden = !showChoice;

    if (this.isSandbox) {
      this.elSandboxAppVal.textContent = APPARATUS_NAMES[app] || app;
      this.ctrlSandboxApp.querySelectorAll('[data-app]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.app === app);
      });
      this.elTeleFreq.textContent = `${snap.scope.freqHz.toFixed(1)} Hz`;
      this.elTeleDb.textContent = `${snap.scope.decibels.toFixed(0)} dB`;
      this.elTeleLambda.textContent = snap.wavelength.wavelengthCm > 0
        ? `${snap.wavelength.wavelengthCm.toFixed(1)} cm`
        : '—';
      this.elTeleNote.textContent = app === 'string'
        ? `${snap.string.solfege} (${snap.string.numeral})`
        : (app === 'cups'
          ? `${snap.activeCup.solfege} (${snap.activeCup.numeral})`
          : (app === 'piano' ? `${snap.piano.note.name} · ${snap.piano.profile.shortName}` : snap.scope.label));
    }

    if (showDrum) {
      if (this.lab.strikeForce > 0) this.elDrumForceSlider.value = String(this.lab.strikeForce);
      this.elDrumForceVal.textContent = `${this.lab.strikeForce} · ${snap.drum.loudnessLabel}`;
      this.elDrumSoftBtn.classList.toggle('active', this.lab.strikeForce > 0 && this.lab.strikeForce <= 35);
      this.elDrumMidBtn.classList.toggle('active', this.lab.strikeForce > 35 && this.lab.strikeForce < 70);
      this.elDrumHardBtn.classList.toggle('active', this.lab.strikeForce >= 70);
    }

    if (showMedium) {
      const avail = cfg.availableMedia || ['air', 'water', 'wood'];
      this.elMediumButtons.className = `seg-group ${avail.length === 4 ? 'four' : 'three'}`;
      this.elMediumButtons.innerHTML = '';
      for (const mId of avail) {
        const info = MEDIA[mId];
        const btn = document.createElement('button');
        btn.type = 'button';
        const tested = this.lab.testedMedia.includes(mId);
        btn.className = `seg-btn${this.lab.medium === mId ? ' active' : ''}${tested ? ' tested' : ''}`;
        btn.textContent = `${info.emoji} ${info.shortName}`;
        btn.addEventListener('click', () => this.setMedium(mId));
        this.elMediumButtons.appendChild(btn);
      }
      this.elMediumVal.textContent = `${snap.vacuum.mediumName} · ${snap.vacuum.speedMs} m/s`;
    }

    if (showPump) {
      const p = this.lab.medium === 'vacuum' ? 0 : this.lab.airPressurePct;
      this.elAirPressureSlider.value = String(p);
      this.elAirPressureVal.textContent = p === 0 ? '0%（真空）' : `${p}% 空气`;
    }

    if (showBell) {
      this.elBellAudibilityVal.textContent = snap.vacuum.canHear
        ? `可听度 ${snap.vacuum.audibilityPct}%`
        : '🔇 0%（无声）';
    }

    if (showStrLen) {
      this.elStringLengthSlider.value = String(this.lab.lengthCm);
      this.elStringLengthVal.textContent = `${this.lab.lengthCm} cm`;
    }
    if (showStrTen) {
      this.elStringTensionSlider.value = String(this.lab.tension);
      this.elStringTensionVal.textContent = `张力 ${this.lab.tension}`;
    }
    if (showStrThk) {
      this.elStringThickVal.textContent = snap.string.thicknessName;
      this.elThicknessButtons.querySelectorAll('[data-thick]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.thick === snap.string.thicknessId);
      });
    }

    if (showCupMode) {
      this.elCupsModeVal.textContent = this.lab.cupMode === 'blow' ? '💨 吹瓶口' : '🔨 敲击杯身';
      this.elCupModeTapBtn.classList.toggle('active', this.lab.cupMode === 'tap');
      this.elCupModeBlowBtn.classList.toggle('active', this.lab.cupMode === 'blow');
    }

    if (showCupWater) {
      const idx = clamp(this.lab.activeCupIndex, 0, this.lab.cups.length - 1);
      const curWater = this.lab.cups[idx];
      this.elActiveCupVal.textContent = `${idx + 1} 号杯 · 水量 ${curWater}%`;
      this.elCupWaterSlider.value = String(curWater);
      this.elCupScaleLabels.innerHTML = this.lab.cupMode === 'blow'
        ? '<span>◀ 少水 · 空气柱长</span><span>满水 · 空气柱短 ▶</span>'
        : '<span>◀ 少水（0%）</span><span>满水（100%） ▶</span>';

      this.elCupSelectorRow.innerHTML = '';
      const targets = cfg.targetCupNotes || null;
      snap.cups.forEach((cup, i) => {
        const wantId = targets ? targets[i] : null;
        const matched = Boolean(wantId && cup.noteId === wantId);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cup-chip${i === idx ? ' active' : ''}${matched ? ' matched' : ''}`;
        const targetLabel = wantId
          ? `<span class="chip-target">${matched ? '✓ ' : '目标 '}${NOTE_BY_ID[wantId].solfege}</span>`
          : `<span class="chip-target">水 ${cup.waterPct}%</span>`;
        btn.innerHTML = `
          <span class="chip-id">${i + 1} 号杯</span>
          <span class="chip-note" style="color:${cup.noteColor}">${cup.solfege}</span>
          ${targetLabel}
        `;
        btn.addEventListener('click', () => {
          this.lab.activeCupIndex = i;
          this.playCup(i);
          this.syncAllUI();
        });
        this.elCupSelectorRow.appendChild(btn);
      });
    }

    if (showCupPlay) {
      this.elCupPlayOneBtn.textContent = this.lab.cupMode === 'blow' ? '💨 吹响当前杯' : '🔨 敲响当前杯';
      const showTwinkle = Boolean(cfg.hasMelody === 'twinkle' && this.lab.cups.length >= 6);
      this.elCupPlayTwinkleBtn.hidden = !showTwinkle;
    }

    // 同步 Pro 钢琴面板
    if (showPiano) {
      const note = snap.piano.note;
      this.elPianoNoteVal.textContent = `${note.name} (${note.solfege}) · ${note.freqHz} Hz`;
      this.elTimbreButtons.querySelectorAll('[data-timbre]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.timbre === this.lab.pianoTimbre);
      });
      this.elPianoKeyboard.querySelectorAll('[data-note-id]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.noteId === note.id);
      });
    }

    // 同步 Pro 声呐回声 & 多普勒面板
    if (showSonar) {
      const isEcho = this.lab.sonarMode === 'echo';
      this.elSonarModeVal.textContent = isEcho ? '📡 回声测距' : '🚑 多普勒效应';
      this.elSonarEchoBtn.classList.toggle('active', isEcho);
      this.elSonarDopplerBtn.classList.toggle('active', !isEcho);
      this.ctrlEchoPanel.hidden = !isEcho;
      this.ctrlDopplerPanel.hidden = isEcho;

      if (isEcho) {
        const echo = snap.echo;
        this.elEchoMedAirBtn.classList.toggle('active', echo.medium === 'air');
        this.elEchoMedWaterBtn.classList.toggle('active', echo.medium === 'water');
        this.elEchoDistSlider.value = String(this.lab.echoDistanceM);
        this.elEchoDistVal.textContent = `${echo.distanceM} m · t=${echo.roundTripSec.toFixed(2)}s`;
        this.elEchoFormulaReadout.textContent = `d = v·t / 2 = ${echo.speedMs} × ${echo.roundTripSec.toFixed(3)} / 2 = ${echo.distanceM.toFixed(1)} m (${echo.echoStatusLabel})`;
      } else {
        const dop = snap.doppler;
        this.elDopplerSpeedSlider.value = String(this.lab.dopplerSpeedMs);
        this.elDopplerSpeedVal.textContent = `${this.lab.dopplerSpeedMs} m/s`;
        this.elDopplerFreqSlider.value = String(this.lab.dopplerFreqHz);
        this.elDopplerFreqVal.textContent = `${this.lab.dopplerFreqHz} Hz`;
        this.elDopplerDirLeftBtn.classList.toggle('active', this.lab.dopplerDir === -1);
        this.elDopplerDirRightBtn.classList.toggle('active', this.lab.dopplerDir === 1);
        this.elDopplerToggleRunBtn.textContent = this.lab.dopplerRunning ? '⏸ 暂停小车' : '▶ 启动小车';
        this.elDopplerAudioBtn.textContent = this.lab.dopplerAudioOn ? '🔊 警笛声：开' : '🔇 警笛声：关';
        this.elDopplerAudioBtn.classList.toggle('active', this.lab.dopplerAudioOn);
        const sign = dop.shiftHz >= 0 ? '+' : '';
        this.elDopplerReadout.textContent = `f₀=${dop.sourceFreqHz}Hz → f′=${dop.observedFreqHz.toFixed(1)}Hz (${sign}${dop.shiftHz.toFixed(1)}Hz) ｜ λ前=${dop.wavelengthFrontM.toFixed(2)}m · λ后=${dop.wavelengthBackM.toFixed(2)}m`;
      }
    }

    if (showChoice) {
      this.elChoiceList.innerHTML = '';
      for (const ch of cfg.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.role = 'radio';
        const active = this.lab.selectedChoice === ch.id;
        btn.setAttribute('aria-checked', String(active));
        btn.className = `choice-btn${active ? ' active' : ''}`;
        btn.innerHTML = `<span class="choice-tag">${ch.label}</span><span>${ch.text}</span>`;
        btn.addEventListener('click', () => {
          this.lab.selectedChoice = ch.id;
          sound.playClick();
          this.syncAllUI();
        });
        this.elChoiceList.appendChild(btn);
      }
    }

    this.updateAbCompareUI();
    this.updateFftChart(snap, true);
  }

  // ==================== 60fps 物理模拟与画布渲染 ====================

  startLoop() {
    this.lastFrame = performance.now();
    const tick = (now) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      const dt = this.timeCtrl ? this.timeCtrl.effectiveDt(rawDt) : rawDt;
      if (dt > 0) {
        this.stepSimulation(dt);
      }
      this.render();
      if (this.probe?.isEnabled()) {
        this.probe.refresh();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stepSimulation(dt) {
    this.time += dt;
    const snap = computeLabSnapshot(this.lab);

    // 1. 鼓面与跳米粒物理更新
    if (this.anim.drumStickSwing > 0) {
      this.anim.drumStickSwing = Math.max(0, this.anim.drumStickSwing - dt * 4.5);
    }
    if (this.anim.drumVibAmp > 0.004) {
      this.anim.drumVibAmp *= Math.exp(-dt * 2.8);
    } else {
      this.anim.drumVibAmp = 0;
    }
    if (this.anim.drumHoldTimer > 0) {
      this.anim.drumHoldTimer = Math.max(0, this.anim.drumHoldTimer - dt);
    }

    const g = 680;
    for (const grain of this.riceGrains) {
      if (grain.y < 0 || grain.vy !== 0) {
        grain.vy += g * dt;
        grain.y += grain.vy * dt;
        grain.rot += grain.vrot * dt;
        if (grain.y >= 0) {
          grain.y = 0;
          if (Math.abs(grain.vy) > 55) {
            grain.vy = -grain.vy * 0.34;
            grain.vrot *= 0.6;
          } else {
            grain.vy = 0;
            grain.vrot = 0;
          }
        }
      }
    }

    // 2. 真空罩周期性声波视觉脉冲
    if (this.lab.apparatus === 'vacuum') {
      if (this.anim.pumpAnimTimer > 0) {
        this.anim.pumpAnimTimer = Math.max(0, this.anim.pumpAnimTimer - dt);
        if (this.anim.pumpAnimTimer === 0) this.anim.pumpPistonPos = 0;
      }
      if (this.anim.bellPulseTimer > 0) {
        this.anim.bellPulseTimer = Math.max(0, this.anim.bellPulseTimer - dt);
      } else if (!this.reducedMotion && snap.vacuum.canHear && Math.floor(this.time * 1.4) !== Math.floor((this.time - dt) * 1.4)) {
        const originX = this.isMediumChamberView() ? 185 : 265;
        const originY = this.isMediumChamberView() ? 148 : 166;
        this.anim.soundRings.push({
          x: originX,
          y: originY,
          r: 22,
          maxR: 85 + snap.vacuum.gain * 105,
          alpha: 0.22 + snap.vacuum.gain * 0.48,
          color: snap.vacuum.medium === 'wood' ? '#fbbf24' : (snap.vacuum.medium === 'water' ? '#0ea5e9' : '#38bdf8'),
        });
      }
    }

    // 3. 琴弦、水杯、钢琴衰减
    if (this.anim.stringVibAmp > 0.005) this.anim.stringVibAmp *= Math.exp(-dt * 2.4);
    else this.anim.stringVibAmp = 0;

    if (this.anim.pianoGlow > 0.005) this.anim.pianoGlow *= Math.exp(-dt * 2.3);
    else this.anim.pianoGlow = 0;

    for (let i = 0; i < this.anim.cupRipples.length; i++) {
      if (this.anim.cupRipples[i] > 0.005) this.anim.cupRipples[i] *= Math.exp(-dt * 2.5);
      else this.anim.cupRipples[i] = 0;
    }
    if (this.anim.cupStrikeTimer > 0) {
      this.anim.cupStrikeTimer = Math.max(0, this.anim.cupStrikeTimer - dt);
      if (this.anim.cupStrikeTimer === 0) this.anim.cupStrikeIdx = -1;
    }

    // 4. 声呐回声脉冲动画与真实物理往返计时
    if (this.anim.echoWallFlash > 0) this.anim.echoWallFlash = Math.max(0, this.anim.echoWallFlash - dt * 2.4);
    if (this.anim.echoReceiveFlash > 0) this.anim.echoReceiveFlash = Math.max(0, this.anim.echoReceiveFlash - dt * 2.0);
    if (this.lab.apparatus === 'sonar' && this.lab.sonarMode === 'echo' && this.anim.echoPulse) {
      const ep = this.anim.echoPulse;
      if (ep.phase === 'out' || ep.phase === 'back') {
        ep.progress += dt / ep.visualHalfDur;
        const totalFrac = ep.phase === 'out'
          ? clamp(ep.progress, 0, 1) * 0.5
          : 0.5 + clamp(ep.progress, 0, 1) * 0.5;
        ep.elapsedSec = totalFrac * ep.roundTripSec;
        if (ep.progress >= 1) {
          if (ep.phase === 'out') {
            ep.phase = 'back';
            ep.progress = 0;
            this.anim.echoWallFlash = 1.0;
          } else {
            ep.phase = 'done';
            ep.progress = 1;
            ep.elapsedSec = ep.roundTripSec;
            this.anim.echoReceiveFlash = 1.0;
            sound.playSonarPing(ep.medium === 'water' ? 1480 : 1080, 0.2, true);
            this.setFeedback(
              `✅ 收到回声！测得往返时间 t = ${ep.roundTripSec.toFixed(3)} s，代入公式 d = v·t / 2 = ${ep.speedMs} × ${ep.roundTripSec.toFixed(3)} / 2 = ${ep.distanceM.toFixed(1)} m！`,
              'ok',
            );
            this.predictGate?.reveal('double');
          }
        }
      }
    }

    // 5. 多普勒小车运动、波前扩散与实时变调音频
    if (this.lab.apparatus === 'sonar' && this.lab.sonarMode === 'doppler') {
      const waveSpeedPx = 155; // 对应 340 m/s 声速的画布视觉扩散速率
      const carSpeedPx = this.lab.dopplerRunning
        ? waveSpeedPx * (this.lab.dopplerSpeedMs / SPEED_OF_SOUND_AIR_MS)
        : 0;
      const prevX = this.lab.dopplerCarX;
      this.lab.dopplerCarX += this.lab.dopplerDir * carSpeedPx * dt;

      // 经过中心观察者 x=0 时自动揭示 POE 猜想！
      if ((prevX < 0 && this.lab.dopplerCarX >= 0) || (prevX > 0 && this.lab.dopplerCarX <= 0)) {
        this.anim.dopplerCrossedObserver = true;
        this.predictGate?.reveal('high_to_low');
      }

      if (this.lab.dopplerCarX > 275) {
        this.lab.dopplerCarX = -275;
        this.anim.dopplerWaves = [];
      } else if (this.lab.dopplerCarX < -275) {
        this.lab.dopplerCarX = 275;
        this.anim.dopplerWaves = [];
      }

      // 周期发射波前圆环（圆心固定在发射点，真实产生前方压缩、后方拉伸！）
      const emitInterval = 0.24 * (440 / Math.max(260, this.lab.dopplerFreqHz));
      this.anim.dopplerEmitAccum += dt;
      if (this.anim.dopplerEmitAccum >= emitInterval) {
        this.anim.dopplerEmitAccum -= emitInterval;
        this.anim.dopplerWaves.push({
          x: W / 2 + this.lab.dopplerCarX,
          y: 162,
          r: 8,
          alpha: 0.92,
          dir: this.lab.dopplerDir,
        });
      }

      for (let i = this.anim.dopplerWaves.length - 1; i >= 0; i--) {
        const wv = this.anim.dopplerWaves[i];
        wv.r += waveSpeedPx * dt;
        wv.alpha = clamp(1 - wv.r / 290, 0, 0.95);
        if (wv.r > 290) {
          this.anim.dopplerWaves.splice(i, 1);
        }
      }

      // 更新实时多普勒频率读数与音频变调
      const liveDop = computeLabSnapshot(this.lab).doppler;
      if (this.lab.dopplerAudioOn && this.lab.dopplerRunning) {
        const distNorm = Math.abs(this.lab.dopplerCarX) / 275;
        const vol = clamp(0.18 * (1 - 0.65 * distNorm), 0.04, 0.18);
        sound.startDopplerSiren(liveDop.observedFreqHz, vol);
      }
      // 实时刷新多普勒遥测文字
      const sign = liveDop.shiftHz >= 0 ? '+' : '';
      this.elFreqBadge.textContent = `〰️ ${liveDop.observedFreqHz.toFixed(1)} Hz`;
      this.elLambdaBadge.textContent = `📏 λ ${(liveDop.wavelengthObservedM * 100).toFixed(1)} cm`;
      this.elStateBadge.textContent = `🚑 ${liveDop.state === 'approaching' ? '靠近变高' : (liveDop.state === 'receding' ? '远离变低' : '原音调')}`;
      this.elDopplerReadout.textContent = `f₀=${liveDop.sourceFreqHz}Hz → f′=${liveDop.observedFreqHz.toFixed(1)}Hz (${sign}${liveDop.shiftHz.toFixed(1)}Hz) ｜ λ前=${liveDop.wavelengthFrontM.toFixed(2)}m · λ后=${liveDop.wavelengthBackM.toFixed(2)}m`;
      if (this.isSandbox) {
        this.elTeleFreq.textContent = `${liveDop.observedFreqHz.toFixed(1)} Hz`;
        this.elTeleLambda.textContent = `${(liveDop.wavelengthObservedM * 100).toFixed(1)} cm`;
      }
    }

    // 6. 扩散声波环
    for (let i = this.anim.soundRings.length - 1; i >= 0; i--) {
      const ring = this.anim.soundRings[i];
      ring.r += dt * 135;
      ring.alpha -= dt * 0.62;
      if (ring.alpha <= 0.01 || ring.r >= ring.maxR) {
        this.anim.soundRings.splice(i, 1);
      }
    }

    // 7. 示波器平滑目标与相位滚动
    let targetAmp = 0;
    let targetFreq = snap.scope.freqHz || 261.6;
    this.anim.scopeTimbre = snap.timbre;

    if (this.lab.apparatus === 'drum') {
      const activeAmp = Math.max(this.anim.drumVibAmp, this.anim.drumHoldTimer > 0 ? this.anim.drumHoldAmp * 0.65 : 0);
      targetAmp = this.lab.strikeForce > 0 ? Math.max(activeAmp, snap.drum.amplitude * 0.48) : 0;
      targetFreq = DRUM_NATURAL_FREQ_HZ;
      this.anim.scopeColor = '#fb923c';
    } else if (this.lab.apparatus === 'vacuum') {
      const pulseBoost = 0.85 + 0.15 * Math.sin(this.time * 9);
      targetAmp = snap.vacuum.canHear ? snap.vacuum.gain * pulseBoost : 0;
      targetFreq = 523.25;
      this.anim.scopeColor = snap.vacuum.medium === 'wood' ? '#fbbf24' : '#38bdf8';
    } else if (this.lab.apparatus === 'string') {
      targetAmp = 0.36 + this.anim.stringVibAmp * 0.52;
      targetFreq = snap.string.freqHz;
      this.anim.scopeColor = '#c084fc';
    } else if (this.lab.apparatus === 'cups') {
      const cupRipple = this.anim.cupRipples[this.lab.activeCupIndex] || 0;
      targetAmp = 0.34 + cupRipple * 0.52;
      targetFreq = snap.activeCup.freqHz;
      this.anim.scopeColor = snap.activeCup.noteColor || '#2dd4bf';
    } else if (this.lab.apparatus === 'piano') {
      targetAmp = 0.36 + this.anim.pianoGlow * 0.54;
      targetFreq = snap.piano.note.freqHz;
      this.anim.scopeColor = snap.piano.profile.color;
    } else if (this.lab.apparatus === 'sonar') {
      if (this.lab.sonarMode === 'echo') {
        const ep = this.anim.echoPulse;
        const burst = ep && (ep.phase === 'out' || ep.phase === 'back')
          ? 0.72
          : Math.max(0.22, this.anim.echoReceiveFlash * 0.85);
        targetAmp = burst;
        targetFreq = snap.echo.medium === 'water' ? 620 : 520;
        this.anim.scopeColor = ep?.phase === 'back' ? '#fbbf24' : '#22d3ee';
      } else {
        targetAmp = this.lab.dopplerRunning ? 0.78 : 0.42;
        targetFreq = snap.doppler.observedFreqHz;
        this.anim.scopeColor = snap.doppler.state === 'approaching'
          ? '#a855f7'
          : (snap.doppler.state === 'receding' ? '#fb923c' : '#38bdf8');
      }
    }

    this.anim.scopeFreq = lerp(this.anim.scopeFreq, targetFreq, clamp(dt * 12, 0, 1));
    this.anim.scopeAmp = lerp(this.anim.scopeAmp, targetAmp, clamp(dt * 10, 0, 1));
    if (!this.reducedMotion) {
      this.anim.scopePhase += dt * (4.2 + (this.anim.scopeFreq / 180));
    }

    // 在数据页打开时实时跟随振动衰减更新 FFT
    if (this.workbench?.getTab() === 'data') {
      this.updateFftChart(snap, false);
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 上半区：暗室声学实验舞台背景
    const bgGrad = ctx.createLinearGradient(0, 0, 0, SPLIT_Y);
    bgGrad.addColorStop(0, '#0a1426');
    bgGrad.addColorStop(0.7, '#10203a');
    bgGrad.addColorStop(1, '#0c182c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, SPLIT_Y);

    // 暗室精密蓝图格栅纹理
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 32; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, SPLIT_Y - 26);
      ctx.stroke();
    }
    for (let y = 32; y < SPLIT_Y - 26; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 暗室抗震金属声学实验台桌面
    const benchGrad = ctx.createLinearGradient(0, SPLIT_Y - 28, 0, SPLIT_Y);
    benchGrad.addColorStop(0, '#1e2f4d');
    benchGrad.addColorStop(1, '#0e1729');
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, SPLIT_Y - 28, W, 28);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.fillRect(0, SPLIT_Y - 28, W, 2);

    // 渲染当前实验装置
    if (this.lab.apparatus === 'drum') {
      this.drawDrumStage(ctx);
    } else if (this.lab.apparatus === 'vacuum') {
      if (this.isMediumChamberView()) this.drawMediumChamberStage(ctx);
      else this.drawVacuumJarStage(ctx);
    } else if (this.lab.apparatus === 'string') {
      this.drawGuitarStringStage(ctx);
    } else if (this.lab.apparatus === 'cups') {
      this.drawWaterCupsStage(ctx);
    } else if (this.lab.apparatus === 'piano') {
      this.drawPianoStage(ctx);
    } else if (this.lab.apparatus === 'sonar') {
      if (this.lab.sonarMode === 'echo') this.drawEchoSonarStage(ctx);
      else this.drawDopplerStage(ctx);
    }

    // 渲染扩散声波环（限制在上半区）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, SPLIT_Y);
    ctx.clip();
    for (const ring of this.anim.soundRings) {
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = clamp(ring.alpha, 0, 1);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();

    // 下半区：双通道实时示波器面板
    this.drawOscilloscope(ctx);
  }

  // -------------------- 装置 1：跳米粒大鼓 --------------------
  drawDrumStage(ctx) {
    const metrics = computeDrumMetrics({ strikeForce: this.lab.strikeForce });
    const cx = 320;
    const drumTopY = 152;
    const drumW = 228;
    const drumH = 88;
    const vibOffset = this.reducedMotion ? 0 : Math.sin(this.time * 58) * this.anim.drumVibAmp * 11;

    this.drawStageBadge(ctx, 16, 14, 184, 72, 'rgba(7,13,24,0.88)', 'rgba(251,146,60,0.65)', [
      { text: `🥁 状态：${metrics.loudnessLabel}`, color: '#fdba74', bold: true },
      { text: `响度：${metrics.decibels.toFixed(0)} dB · 140 Hz`, color: '#e2e8f0' },
      { text: `米粒最大弹跳：${metrics.riceBouncePx.toFixed(0)} mm`, color: '#fb923c', bold: true },
    ]);

    this.drawStagePill(ctx, W - 182, 16, '👆 点击鼓面直接敲响', 'rgba(15,26,45,0.9)', '#7dd3fc');

    // 鼓架支撑脚
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 86, drumTopY + drumH - 6);
    ctx.lineTo(cx - 104, SPLIT_Y - 12);
    ctx.moveTo(cx + 86, drumTopY + drumH - 6);
    ctx.lineTo(cx + 104, SPLIT_Y - 12);
    ctx.stroke();

    // 红色大鼓鼓身
    const bodyGrad = ctx.createLinearGradient(cx - drumW / 2, 0, cx + drumW / 2, 0);
    bodyGrad.addColorStop(0, '#991b1b');
    bodyGrad.addColorStop(0.25, '#ef4444');
    bodyGrad.addColorStop(0.55, '#dc2626');
    bodyGrad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = bodyGrad;
    roundRectPath(ctx, cx - drumW / 2, drumTopY, drumW, drumH, 16);
    ctx.fill();
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 金色装饰箍与铆钉
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - drumW / 2 - 3, drumTopY + 10, drumW + 6, 8);
    ctx.fillRect(cx - drumW / 2 - 3, drumTopY + drumH - 18, drumW + 6, 8);
    for (let i = -3; i <= 3; i++) {
      const lx = cx + i * 32;
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, drumTopY + 18);
      ctx.lineTo(lx, drumTopY + drumH - 18);
      ctx.stroke();
    }

    // 弹性振动的鼓皮顶面
    ctx.fillStyle = '#fef3c7';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - drumW / 2, drumTopY + 2);
    ctx.quadraticCurveTo(cx, drumTopY - 12 + vibOffset, cx + drumW / 2, drumTopY + 2);
    ctx.quadraticCurveTo(cx, drumTopY + 18 + vibOffset * 0.5, cx - drumW / 2, drumTopY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 振幅标尺
    if (this.anim.drumLastPeakPx > 2) {
      const refX = cx + drumW / 2 + 28;
      const baseLineY = drumTopY;
      const peakY = Math.max(40, baseLineY - this.anim.drumLastPeakPx * 1.35);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx + drumW / 2 + 8, peakY);
      ctx.lineTo(refX + 26, peakY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(refX, baseLineY);
      ctx.lineTo(refX, peakY);
      ctx.stroke();
      ctx.fillStyle = '#fdba74';
      ctx.font = 'bold 11.5px sans-serif';
      ctx.fillText('弹跳高度', refX + 8, (baseLineY + peakY) / 2 + 4);
    }

    // 28 粒小米粒
    for (const grain of this.riceGrains) {
      const gx = cx + grain.xOffset;
      const surfaceCurve = vibOffset * (1 - Math.abs(grain.xOffset) / 120);
      const gy = drumTopY + 1 + surfaceCurve + grain.y;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(grain.rot);
      ctx.fillStyle = '#fef9c3';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, grain.rx, grain.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 动画鼓槌
    const stickAngle = -0.52 + Math.sin(this.anim.drumStickSwing * Math.PI) * 0.55;
    ctx.save();
    ctx.translate(cx + 150, drumTopY - 46);
    ctx.rotate(stickAngle);
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-108, 34);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-112, 35, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // -------------------- 装置 2A：真空罩闹钟 --------------------
  drawVacuumJarStage(ctx) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    const pressure = this.lab.medium === 'vacuum' ? 0 : this.lab.airPressurePct;
    const jarCx = 265;
    const baseY = SPLIT_Y - 24;

    const baseGrad = ctx.createLinearGradient(jarCx - 126, baseY - 18, jarCx + 126, baseY);
    baseGrad.addColorStop(0, '#334155');
    baseGrad.addColorStop(0.5, '#64748b');
    baseGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = baseGrad;
    roundRectPath(ctx, jarCx - 126, baseY - 18, 252, 22, 8);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const vacuumRatio = 1 - pressure / 100;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(jarCx - 102, baseY - 18);
    ctx.lineTo(jarCx - 102, 120);
    ctx.arc(jarCx, 120, 102, Math.PI, 0, false);
    ctx.lineTo(jarCx + 102, baseY - 18);
    ctx.closePath();

    const domeGrad = ctx.createRadialGradient(jarCx - 25, 98, 16, jarCx, 144, 140);
    domeGrad.addColorStop(0, `rgba(56, 189, 248, ${0.18 - vacuumRatio * 0.14})`);
    domeGrad.addColorStop(1, `rgba(2, 6, 23, ${0.42 + vacuumRatio * 0.52})`);
    ctx.fillStyle = domeGrad;
    ctx.fill();
    ctx.clip();

    const visibleAirCount = Math.round((pressure / 100) * this.anim.airParticles.length);
    for (let i = 0; i < visibleAirCount; i++) {
      const p = this.anim.airParticles[i];
      const wobble = this.reducedMotion ? 0 : this.time * p.speed * 1.4;
      const px = jarCx + Math.cos(p.baseAngle + wobble * 0.35) * p.baseRadius * 88 + Math.sin(wobble + p.phase) * 5;
      const py = 152 + Math.sin(p.baseAngle + wobble * 0.25) * p.baseRadius * 72 + Math.cos(wobble + p.phase) * 4;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.beginPath();
      ctx.arc(px, py, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }

    if (pressure <= 5) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
      const stars = [[200, 72], [322, 68], [240, 48], [304, 96], [218, 106]];
      for (const [sx, sy] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    this.drawAlarmClock(ctx, jarCx, baseY - 64, this.lab.bellRinging);

    ctx.strokeStyle = 'rgba(148, 184, 232, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(jarCx - 102, baseY - 18);
    ctx.lineTo(jarCx - 102, 120);
    ctx.arc(jarCx, 120, 102, Math.PI, 0, false);
    ctx.lineTo(jarCx + 102, baseY - 18);
    ctx.stroke();

    ctx.fillStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.beginPath();
    ctx.arc(jarCx, 18, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(jarCx, 120, 89, Math.PI * 1.15, Math.PI * 1.48);
    ctx.stroke();

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(jarCx + 120, baseY - 8);
    ctx.bezierCurveTo(jarCx + 158, baseY - 8, 435, baseY - 36, 466, baseY - 36);
    ctx.stroke();

    this.drawVacuumPump(ctx, 470, 112, baseY - 4, pressure);

    this.drawStageBadge(
      ctx,
      14,
      14,
      154,
      86,
      'rgba(7,13,24,0.9)',
      tx.canHear ? 'rgba(56,189,248,0.65)' : 'rgba(248,113,113,0.72)',
      [
        { text: '🔔 铃锤：高速振动中！', color: '#fde047', bold: true },
        { text: `罩内空气：${pressure}%`, color: '#cbd5e1' },
        { text: tx.canHear ? `可听音量：${tx.audibilityPct}%` : '🔇 真空无声！', color: tx.canHear ? '#38bdf8' : '#f87171', bold: true },
      ],
    );
  }

  drawVacuumPump(ctx, x, y, bottomY, pressure) {
    const h = bottomY - y;
    const pistonOffset = this.anim.pumpPistonPos * Math.sin((this.anim.pumpAnimTimer / 0.38) * Math.PI) * 26;

    const gx = x + 64;
    const gy = y - 22;
    ctx.fillStyle = '#070d18';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(gx, gy, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const needleAngle = Math.PI * 0.8 + (pressure / 100) * Math.PI * 1.4;
    ctx.strokeStyle = pressure <= 5 ? '#f87171' : '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(needleAngle) * 19, gy + Math.sin(needleAngle) * 19);
    ctx.stroke();
    ctx.fillStyle = '#eaf2ff';
    ctx.font = 'bold 9.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${pressure}%`, gx, gy + 16);
    ctx.textAlign = 'left';

    const pumpGrad = ctx.createLinearGradient(x + 28, 0, x + 100, 0);
    pumpGrad.addColorStop(0, '#4338ca');
    pumpGrad.addColorStop(0.5, '#6366f1');
    pumpGrad.addColorStop(1, '#312e81');
    ctx.fillStyle = pumpGrad;
    roundRectPath(ctx, x + 32, y + 26, 64, h - 26, 10);
    ctx.fill();
    ctx.strokeStyle = '#818cf8';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const handleY = y + 8 + pistonOffset;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 60, handleY, 8, 28 - pistonOffset);
    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, x + 28, handleY - 8, 72, 13, 6);
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('真空抽气泵', x + 64, y + 66);
    ctx.fillStyle = '#c7d2fe';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('点击抽气', x + 64, y + 84);
    ctx.textAlign = 'left';
  }

  // -------------------- 装置 2B：固/液/气介质传声对比箱 --------------------
  drawMediumChamberStage(ctx) {
    const tx = computeVacuumTransmission({
      airPressurePct: this.lab.airPressurePct,
      medium: this.lab.medium,
    });
    const mInfo = MEDIA[tx.medium] || MEDIA.air;

    const boxX = 94;
    const boxY = 68;
    const boxW = 452;
    const boxH = 162;

    if (tx.medium === 'wood') {
      const woodGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
      woodGrad.addColorStop(0, '#d97706');
      woodGrad.addColorStop(0.5, '#b45309');
      woodGrad.addColorStop(1, '#78350f');
      ctx.fillStyle = woodGrad;
    } else if (tx.medium === 'water') {
      const waterGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
      waterGrad.addColorStop(0, '#0284c7');
      waterGrad.addColorStop(0.5, '#0369a1');
      waterGrad.addColorStop(1, '#0c4a6e');
      ctx.fillStyle = waterGrad;
    } else {
      ctx.fillStyle = 'rgba(30, 58, 95, 0.52)';
    }
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.save();
    roundRectPath(ctx, boxX + 2, boxY + 2, boxW - 4, boxH - 4, 14);
    ctx.clip();

    if (tx.medium === 'wood') {
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.22)';
      ctx.lineWidth = 2;
      for (let row = 0; row < 6; row++) {
        ctx.beginPath();
        ctx.moveTo(boxX, boxY + 18 + row * 26);
        ctx.bezierCurveTo(boxX + 150, boxY + 10 + row * 26, boxX + 310, boxY + 28 + row * 26, boxX + boxW, boxY + 18 + row * 26);
        ctx.stroke();
      }
    } else if (tx.medium === 'water') {
      ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
      for (let i = 0; i < 14; i++) {
        const bx = boxX + 60 + i * 28;
        const by = boxY + 30 + ((i * 37 + this.time * 28) % (boxH - 46));
        ctx.beginPath();
        ctx.arc(bx, by, 3 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const speedPx = tx.medium === 'wood' ? 320 : (tx.medium === 'water' ? 185 : 92);
    const waveCount = 5;
    for (let i = 0; i < waveCount; i++) {
      const offset = this.reducedMotion
        ? (i / waveCount) * 260
        : ((this.time * speedPx + i * (260 / waveCount)) % 260);
      const wx = 210 + offset;
      const alpha = (1 - offset / 260) * tx.gain;
      ctx.strokeStyle = tx.medium === 'wood' ? '#fde047' : '#7dd3fc';
      ctx.globalAlpha = clamp(alpha, 0.12, 0.95);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(wx - 22, 148, 34, -0.75, 0.75);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    this.drawAlarmClock(ctx, 165, 156, true);

    ctx.fillStyle = '#070d18';
    roundRectPath(ctx, 466, 118, 58, 62, 12);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎧', 495, 152);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`${tx.audibilityPct}%`, 495, 170);
    ctx.textAlign = 'left';

    this.drawStageBadge(ctx, 18, 12, 232, 46, 'rgba(7,13,24,0.9)', 'rgba(125,211,252,0.55)', [
      { text: `${mInfo.emoji} 当前介质：${mInfo.name}`, color: '#eaf2ff', bold: true },
      { text: `⚡ 声音传播速度：约 ${tx.speedMs} m/s`, color: '#38bdf8', bold: true },
    ]);

    const barX = 274;
    const barY = 14;
    const barW = 344;
    ctx.fillStyle = 'rgba(7,13,24,0.9)';
    roundRectPath(ctx, barX, barY, barW, 42, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,184,232,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#9eb4d4';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('声速相对指示条（木桌 3400 m/s 满格）', barX + 10, barY + 16);
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, barX + 10, barY + 23, barW - 20, 10, 5);
    ctx.fill();
    const fillW = Math.max(12, ((tx.speedMs / 3400) * (barW - 20)));
    ctx.fillStyle = tx.medium === 'wood' ? '#fb923c' : (tx.medium === 'water' ? '#0ea5e9' : '#38bdf8');
    roundRectPath(ctx, barX + 10, barY + 23, fillW, 10, 5);
    ctx.fill();
  }

  drawAlarmClock(ctx, cx, cy, ringing) {
    const jitter = ringing && !this.reducedMotion ? Math.sin(this.time * 52) * 2.5 : 0;
    const hammerSwing = ringing && !this.reducedMotion ? Math.sin(this.time * 48) * 0.45 : 0;

    ctx.save();
    ctx.translate(cx + jitter * 0.4, cy);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-18, 22);
    ctx.lineTo(-24, 34);
    ctx.moveTo(18, 22);
    ctx.lineTo(24, 34);
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-20, -24, 12, Math.PI * 0.85, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(20, -24, 12, Math.PI * 1.05, Math.PI * 2.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(0, -20);
    ctx.rotate(hammerSwing);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -16);
    ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(0, -18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -11);
    ctx.moveTo(0, 0);
    ctx.lineTo(9, 4);
    ctx.stroke();

    if (ringing) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-10, -34, 8, Math.PI * 0.7, Math.PI * 1.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, -34, 8, -Math.PI * 0.3, Math.PI * 0.3);
      ctx.stroke();
    }

    ctx.restore();
  }

  // -------------------- 装置 3：橡皮筋吉他 --------------------
  drawGuitarStringStage(ctx) {
    const cfg = this.currentConfig();
    const info = computeStringFrequency({
      lengthCm: this.lab.lengthCm,
      thickness: this.lab.thickness,
      tension: this.lab.tension,
    });
    const thickStyle = STRING_THICKNESSES[info.thicknessId] || STRING_THICKNESSES.medium;

    const boxX = 64;
    const boxY = 96;
    const boxW = 520;
    const boxH = 128;
    const woodGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
    woodGrad.addColorStop(0, '#b45309');
    woodGrad.addColorStop(0.5, '#92400e');
    woodGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = woodGrad;
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#0b1220';
    ctx.beginPath();
    ctx.arc(415, 160, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(415, 160, 45, 0, Math.PI * 2);
    ctx.stroke();

    const stringY = 160;
    const leftPegX = 104;
    const rightBridgeX = 560;
    const fretX = this.lengthToFretX(this.lab.lengthCm);

    ctx.fillStyle = 'rgba(7, 13, 24, 0.85)';
    roundRectPath(ctx, 134, 198, 430, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    for (let cm = 20; cm <= 60; cm += 10) {
      const tx = this.lengthToFretX(cm);
      ctx.fillRect(tx, 198, 1.5, 6);
      ctx.fillText(`${cm}cm`, tx, 214);
    }
    ctx.textAlign = 'left';

    // 调音弦钮
    ctx.save();
    ctx.translate(leftPegX, stringY);
    const pegAngle = ((this.lab.tension - 10) / 90) * Math.PI * 2.5;
    ctx.rotate(pegAngle);
    ctx.fillStyle = '#94a3b8';
    roundRectPath(ctx, -16, -6, 32, 12, 5);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(leftPegX, stringY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 固定琴桥
    ctx.fillStyle = '#0f172a';
    roundRectPath(ctx, rightBridgeX - 5, stringY - 24, 12, 48, 4);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 左侧非振动段
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = Math.max(2, thickStyle.lineWidth * 0.75);
    ctx.beginPath();
    ctx.moveTo(leftPegX, stringY);
    ctx.lineTo(fretX, stringY);
    ctx.stroke();

    // 右侧有效振动段
    const activeLenPx = rightBridgeX - fretX;
    const vibMax = this.reducedMotion ? 0 : this.anim.stringVibAmp * 16;
    const vibFreq = 26 + (info.freqHz / 18);

    if (vibMax > 0.4) {
      ctx.fillStyle = 'rgba(192, 132, 252, 0.34)';
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const sx = fretX + u * activeLenPx;
        const sy = stringY - Math.sin(Math.PI * u) * vibMax;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      for (let i = 32; i >= 0; i--) {
        const u = i / 32;
        const sx = fretX + u * activeLenPx;
        const sy = stringY + Math.sin(Math.PI * u) * vibMax;
        ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = thickStyle.color;
    ctx.lineWidth = thickStyle.lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const sx = fretX + u * activeLenPx;
      const disp = Math.sin(Math.PI * u) * vibMax * Math.sin(this.time * vibFreq)
        + Math.sin(2 * Math.PI * u) * vibMax * 0.16 * Math.cos(this.time * vibFreq * 1.9);
      const sy = stringY + disp;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fretX + 4, 118);
    ctx.lineTo(rightBridgeX - 4, 118);
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`有效振动弦长 ${info.lengthCm} cm`, (fretX + rightBridgeX) / 2, 112);
    ctx.textAlign = 'left';

    // 可移动三角琴码
    ctx.fillStyle = '#14b8a6';
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(fretX, stringY - 2);
    ctx.lineTo(fretX - 13, stringY + 28);
    ctx.lineTo(fretX + 13, stringY + 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#07131e';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('琴码', fretX, stringY + 22);
    ctx.textAlign = 'left';

    if (cfg.controlVariableRef) {
      const ref = cfg.controlVariableRef;
      const refFreq = computeStringFrequency(ref).freqHz;
      const thickOk = info.thicknessId === ref.thickness;
      const tensionOk = Math.abs(info.tension - ref.tension) <= 2;
      const lenOk = info.lengthCm <= (cfg.goal?.maxLengthCm || 35);
      this.drawStageBadge(ctx, 16, 12, 348, 66, 'rgba(7,13,24,0.9)', 'rgba(192,132,252,0.65)', [
        { text: `📌 ${ref.label}：中弦 · 松紧 ${ref.tension} · 弦长 ${ref.lengthCm} cm (${refFreq} Hz)`, color: '#e9d5ff', bold: true },
        { text: `对比状态：${thickOk ? '✅ 粗细一致' : '⚠️ 粗细不同'}  ${tensionOk ? '✅ 松紧一致' : '⚠️ 松紧不同'}`, color: thickOk && tensionOk ? '#34d399' : '#fbbf24' },
        { text: `研究变量：${lenOk ? '✅ 弦长已明显缩短！' : '📏 请缩短实验弦长'}`, color: lenOk ? '#34d399' : '#c084fc' },
      ]);
    } else if (cfg.targetFreqHz) {
      const tol = cfg.freqToleranceHz || 24;
      const diff = info.freqHz - cfg.targetFreqHz;
      const locked = Math.abs(diff) <= tol;
      const statusTxt = locked
        ? '🎯 精准对准金色目标音高线！'
        : (diff < 0 ? '📉 当前音调偏低（波形偏疏），需要提高频率！' : '📈 当前音调偏高（波形偏密），稍微调低一点！');
      this.drawStageBadge(ctx, 16, 12, 342, 60, 'rgba(7,13,24,0.9)', locked ? 'rgba(52,211,153,0.7)' : 'rgba(251,191,36,0.7)', [
        { text: '🎯 调音目标：让示波器青色波形与金色虚线重合', color: '#eaf2ff', bold: true },
        { text: statusTxt, color: locked ? '#34d399' : '#fde047', bold: true },
      ]);
    } else {
      this.drawStageBadge(ctx, 16, 12, 248, 60, 'rgba(7,13,24,0.9)', 'rgba(192,132,252,0.55)', [
        { text: `🎸 ${info.thicknessName} · 张力 ${info.tension} · 弦长 ${info.lengthCm} cm`, color: '#e9d5ff', bold: true },
        { text: `音高：${info.solfege} (${info.freqHz} Hz) · ${info.waveDensityLabel}`, color: '#c084fc' },
      ]);
    }

    this.drawStagePill(ctx, W - 186, 16, '👆 点击琴弦直接拨弦', 'rgba(15,26,45,0.9)', '#d8b4fe');
  }

  // -------------------- 装置 4：彩虹水杯编钟 --------------------
  drawWaterCupsStage(ctx) {
    const cfg = this.currentConfig();
    const snap = computeLabSnapshot(this.lab);
    const count = snap.cups.length;
    const targets = cfg.targetCupNotes || null;
    const isBlow = this.lab.cupMode === 'blow';

    this.drawStagePill(
      ctx,
      16,
      12,
      isBlow ? '💨 当前模式：吹瓶口（点击水杯吹响，观察上方空气柱）' : '🔨 当前模式：敲击杯身（点击任意水杯直接敲响试听）',
      'rgba(7,13,24,0.9)',
      isBlow ? '#38bdf8' : '#2dd4bf',
    );

    const totalSpan = Math.min(540, count * 98);
    const cupW = count >= 6 ? 62 : (count === 5 ? 68 : 74);
    const cupH = 128;
    const gap = count > 1 ? (totalSpan - cupW * count) / (count - 1) : 0;
    const startX = (W - totalSpan) / 2;
    const cupBottomY = SPLIT_Y - 26;
    const cupTopY = cupBottomY - cupH;

    this.cupRects = [];

    for (let i = 0; i < count; i++) {
      const cup = snap.cups[i];
      const cx = startX + i * (cupW + gap);
      const isSelected = i === this.lab.activeCupIndex;
      const wantId = targets ? targets[i] : null;
      const matched = Boolean(wantId && cup.noteId === wantId);
      const ripple = this.anim.cupRipples[i] || 0;

      this.cupRects.push({ index: i, x: cx, y: cupTopY, w: cupW, h: cupH });

      if (isSelected) {
        ctx.fillStyle = 'rgba(45, 212, 191, 0.16)';
        roundRectPath(ctx, cx - 7, cupTopY - 8, cupW + 14, cupH + 14, 14);
        ctx.fill();
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.save();
      roundRectPath(ctx, cx + 3, cupTopY + 3, cupW - 6, cupH - 6, 8);
      ctx.clip();

      const waterH = (cup.waterPct / 100) * (cupH - 12);
      const waterY = cupBottomY - 4 - waterH;

      if (isBlow && cup.airColumnPct > 4) {
        const airGrad = ctx.createLinearGradient(cx, cupTopY, cx, waterY);
        airGrad.addColorStop(0, `rgba(56, 189, 248, ${0.22 + ripple * 0.3})`);
        airGrad.addColorStop(1, `rgba(125, 211, 252, ${0.1 + ripple * 0.2})`);
        ctx.fillStyle = airGrad;
        ctx.fillRect(cx + 3, cupTopY + 3, cupW - 6, Math.max(0, waterY - cupTopY - 3));

        if (waterY - cupTopY > 26) {
          const midX = cx + cupW / 2;
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(midX, cupTopY + 10);
          ctx.lineTo(midX, waterY - 8);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      if (waterH > 1) {
        ctx.fillStyle = cup.noteColor;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.moveTo(cx, cupBottomY);
        ctx.lineTo(cx, waterY);
        const amp = this.reducedMotion ? 0 : ripple * 4.5;
        for (let sx = 0; sx <= cupW; sx += 6) {
          const wy = waterY + Math.sin(sx * 0.28 + this.time * 22) * amp;
          ctx.lineTo(cx + sx, wy);
        }
        ctx.lineTo(cx + cupW, cupBottomY);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + 5, waterY + 1);
        ctx.lineTo(cx + cupW - 5, waterY + 1);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = isSelected ? '#5eead4' : 'rgba(148, 184, 232, 0.65)';
      ctx.lineWidth = isSelected ? 2.8 : 2;
      roundRectPath(ctx, cx, cupTopY, cupW, cupH, 9);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(cx + 6, cupTopY + 10, 4, cupH - 22);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${cup.waterPct}%`, cx + cupW / 2, cupBottomY + 16);

      const badgeY = cupTopY - 34;
      ctx.fillStyle = matched ? 'rgba(16, 185, 129, 0.28)' : 'rgba(7, 13, 24, 0.9)';
      roundRectPath(ctx, cx + 2, badgeY, cupW - 4, 28, 8);
      ctx.fill();
      ctx.strokeStyle = matched ? '#34d399' : cup.noteColor;
      ctx.lineWidth = matched ? 2.2 : 1.6;
      ctx.stroke();

      ctx.fillStyle = cup.noteColor;
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(`${cup.solfege}`, cx + cupW / 2, badgeY + 14);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 9.5px monospace';
      ctx.fillText(`${Math.round(cup.freqHz)}Hz`, cx + cupW / 2, badgeY + 25);

      if (wantId) {
        const wantNote = NOTE_BY_ID[wantId];
        ctx.fillStyle = matched ? '#34d399' : '#9eb4d4';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.fillText(matched ? `✓ ${wantNote.solfege}` : `目标 ${wantNote.solfege}`, cx + cupW / 2, badgeY - 6);
      }
      ctx.textAlign = 'left';

      if (this.anim.cupStrikeIdx === i && this.anim.cupStrikeTimer > 0) {
        const p = this.anim.cupStrikeTimer / 0.42;
        if (!isBlow) {
          ctx.save();
          ctx.translate(cx + cupW + 20, cupTopY + 52);
          ctx.rotate(-0.35 + Math.sin(p * Math.PI) * 0.48);
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(16, 16);
          ctx.lineTo(-18, -6);
          ctx.stroke();
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(-20, -7, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.strokeStyle = `rgba(56, 189, 248, ${p * 0.95})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(cx - 12, cupTopY - 4);
          ctx.quadraticCurveTo(cx + cupW * 0.5, cupTopY - 12 + Math.sin(this.time * 20) * 3, cx + cupW + 10, cupTopY - 2);
          ctx.stroke();
        }
      }
    }
  }

  // -------------------- Pro 新实验台 ①：八度音色合成钢琴 --------------------
  drawPianoStage(ctx) {
    const snap = computeLabSnapshot(this.lab);
    const note = snap.piano.note;
    const prof = snap.piano.profile;
    const glow = this.anim.pianoGlow;

    // 顶部信息徽章
    this.drawStageBadge(ctx, 16, 12, 238, 62, 'rgba(7,13,24,0.9)', prof.color, [
      { text: `${prof.emoji} 音色：${prof.name}`, color: prof.color, bold: true },
      { text: `音符：${note.name} (${note.solfege}) · ${note.freqHz} Hz`, color: '#eaf2ff', bold: true },
    ]);

    // 右上角：当前音色微型 6 谐波能量指示卡
    const spec = computeHarmonicSpectrum({ freqHz: note.freqHz, timbre: prof.id, amplitude: 0.45 + glow * 0.55 });
    const miniX = W - 190;
    const miniY = 12;
    const miniW = 174;
    const miniH = 62;
    ctx.fillStyle = 'rgba(7,13,24,0.9)';
    roundRectPath(ctx, miniX, miniY, miniW, miniH, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#9eb4d4';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.fillText('实时 1–6 次谐波特征', miniX + 10, miniY + 14);
    spec.harmonics.forEach((h, idx) => {
      const bx = miniX + 14 + idx * 25;
      const barH = Math.max(3, (h.energyPct / 100) * 32);
      ctx.fillStyle = idx === 0 ? prof.color : 'rgba(125, 211, 252, 0.78)';
      roundRectPath(ctx, bx, miniY + 52 - barH, 14, barH, 3);
      ctx.fill();
    });

    // 中央发声乐器动态共振视窗
    const rx = 272;
    const ry = 22;
    const rw = 166;
    const rh = 114;
    ctx.fillStyle = 'rgba(7,13,24,0.75)';
    roundRectPath(ctx, rx, ry, rw, rh, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,184,232,0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const vib = this.reducedMotion ? 0 : Math.sin(this.time * 42) * glow * 6;
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;

    if (prof.id === 'sine') {
      // 发光音叉
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 22 - vib * 0.5, ry + 20);
      ctx.lineTo(cx - 22, cy + 12);
      ctx.arc(cx, cy + 12, 22, Math.PI, 0, true);
      ctx.lineTo(cx + 22 + vib * 0.5, ry + 20);
      ctx.moveTo(cx, cy + 34);
      ctx.lineTo(cx, ry + rh - 12);
      ctx.stroke();
    } else if (prof.id === 'flute') {
      // 银色长笛 + 驻波气流
      ctx.fillStyle = '#cbd5e1';
      roundRectPath(ctx, rx + 16, cy - 8, rw - 32, 16, 8);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(rx + 42 + i * 19, cy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 28; i++) {
        const u = i / 28;
        const px = rx + 20 + u * (rw - 40);
        const py = cy + Math.sin(u * Math.PI * 3) * (6 + vib * 1.4);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (prof.id === 'violin') {
      // 提琴弦与琴弓动画
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 6, 52, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = '#e9d5ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(rx + 18, cy + 6);
      ctx.quadraticCurveTo(cx, cy + 6 + vib * 2.2, rx + rw - 18, cy + 6);
      ctx.stroke();
      // 移动琴弓
      const bowY = cy - 18 + Math.sin(this.time * 5) * 14 * Math.max(0.2, glow);
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 28, bowY - 12);
      ctx.lineTo(cx + 28, bowY + 26);
      ctx.stroke();
    } else {
      // 电子合成器方波屏
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      const sw = rw - 34;
      for (let i = 0; i <= 40; i++) {
        const u = i / 40;
        const sq = Math.sin(u * Math.PI * 6 + this.time * 12) >= 0 ? -1 : 1;
        const px = rx + 17 + u * sw;
        const py = cy + sq * (14 + glow * 16);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 舞台底部可点击 1 八度钢琴键盘 (C4-C5)
    const kbX = 64;
    const kbY = 148;
    const kbW = 512;
    const kbH = 104;
    const whiteNotes = PIANO_NOTES.filter((n) => !n.isBlack);
    const keyW = kbW / whiteNotes.length;
    this.pianoKeyRects = [];

    whiteNotes.forEach((n, idx) => {
      const kx = kbX + idx * keyW;
      const active = n.id === note.id;
      this.pianoKeyRects.push({ id: n.id, x: kx, y: kbY, w: keyW - 2, h: kbH, isBlack: false });

      ctx.fillStyle = active ? prof.color : '#e2e8f0';
      roundRectPath(ctx, kx + 1, kbY, keyW - 3, kbH, 7);
      ctx.fill();
      ctx.strokeStyle = active ? '#ffffff' : '#475569';
      ctx.lineWidth = active ? 2.2 : 1.4;
      ctx.stroke();

      ctx.fillStyle = active ? '#07131e' : '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n.solfege, kx + keyW / 2, kbY + kbH - 22);
      ctx.font = 'bold 10px monospace';
      ctx.fillStyle = active ? '#07131e' : '#475569';
      ctx.fillText(n.name, kx + keyW / 2, kbY + kbH - 8);
    });

    // 5 个黑键
    const blackOffsets = { cs4: 1, ds4: 2, fs4: 4, gs4: 5, as4: 6 };
    for (const n of PIANO_NOTES.filter((item) => item.isBlack)) {
      const bW = keyW * 0.58;
      const bH = kbH * 0.6;
      const bx = kbX + blackOffsets[n.id] * keyW - bW / 2;
      const active = n.id === note.id;
      this.pianoKeyRects.push({ id: n.id, x: bx, y: kbY, w: bW, h: bH, isBlack: true });

      ctx.fillStyle = active ? '#a855f7' : '#0f172a';
      roundRectPath(ctx, bx, kbY, bW, bH, 5);
      ctx.fill();
      ctx.strokeStyle = active ? '#e9d5ff' : '#475569';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = active ? '#ffffff' : '#94a3b8';
      ctx.font = 'bold 9.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(n.name.replace('4', ''), bx + bW / 2, kbY + bH - 8);
    }
    ctx.textAlign = 'left';
  }

  // -------------------- Pro 新实验台 ②A：声呐回声测距 --------------------
  drawEchoSonarStage(ctx) {
    const echo = computeEchoSonar({
      distanceM: this.lab.echoDistanceM,
      medium: this.lab.echoMedium,
    });
    const isWater = echo.medium === 'water';
    const emitterX = 94;
    const emitterY = 152;
    const wallX = this.echoDistToX(echo.distanceM);

    // 海底声呐深海氛围叠层
    if (isWater) {
      const seaGrad = ctx.createLinearGradient(0, 56, 0, SPLIT_Y - 28);
      seaGrad.addColorStop(0, 'rgba(2, 132, 199, 0.22)');
      seaGrad.addColorStop(1, 'rgba(12, 74, 110, 0.48)');
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, 56, W, SPLIT_Y - 84);
    }

    // 顶部信息卡 + 实时往返秒表
    const ep = this.anim.echoPulse;
    const inFlight = ep && (ep.phase === 'out' || ep.phase === 'back');
    const shownT = ep ? ep.elapsedSec : echo.roundTripSec;
    const line2 = inFlight
      ? `计时中 t = ${shownT.toFixed(3)} s (${ep.phase === 'out' ? '去程发射中' : '回声返回中'})`
      : `往返 t = ${echo.roundTripSec.toFixed(3)} s ｜ d = v·t/2 = ${echo.distanceM.toFixed(1)} m`;
    this.drawStageBadge(ctx, 16, 12, 290, 62, 'rgba(7,13,24,0.9)', isWater ? '#38bdf8' : '#2dd4bf', [
      { text: `${isWater ? '🌊 海底声呐' : '🏔️ 峡谷回声'} · 声速 v = ${echo.speedMs} m/s`, color: '#7dd3fc', bold: true },
      { text: line2, color: '#fde047', bold: true },
    ]);

    this.drawStagePill(ctx, W - 216, 14, '↔ 拖动右侧反射墙或点击发脉冲', 'rgba(7,13,24,0.9)', '#5eead4');

    // 发射站 / 声呐探头
    ctx.fillStyle = this.anim.echoReceiveFlash > 0.05 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(15, 26, 45, 0.92)';
    roundRectPath(ctx, 28, emitterY - 36, 66, 72, 12);
    ctx.fill();
    ctx.strokeStyle = this.anim.echoReceiveFlash > 0.05 ? '#34d399' : '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isWater ? '🚢' : '📡', 61, emitterY + 2);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(this.anim.echoReceiveFlash > 0.05 ? '收到回声!' : '声呐收发', 61, emitterY + 24);
    ctx.textAlign = 'left';

    // 距离双箭头标线
    ctx.strokeStyle = 'rgba(148, 184, 232, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(emitterX + 4, 218);
    ctx.lineTo(wallX - 4, 218);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11.5px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`距离 d = ${echo.distanceM.toFixed(0)} m`, (emitterX + wallX) / 2, 212);
    ctx.textAlign = 'left';

    // 可拖动悬崖 / 海底暗礁反射墙
    const wallGrad = ctx.createLinearGradient(wallX, 74, wallX + 42, SPLIT_Y - 28);
    if (isWater) {
      wallGrad.addColorStop(0, '#0f766e');
      wallGrad.addColorStop(1, '#134e4a');
    } else {
      wallGrad.addColorStop(0, '#64748b');
      wallGrad.addColorStop(1, '#334155');
    }
    ctx.fillStyle = wallGrad;
    ctx.beginPath();
    ctx.moveTo(wallX, 82);
    ctx.lineTo(wallX + 26, 76);
    ctx.lineTo(wallX + 42, SPLIT_Y - 28);
    ctx.lineTo(wallX, SPLIT_Y - 28);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = this.anim.echoWallFlash > 0.05 ? '#fbbf24' : '#94a3b8';
    ctx.lineWidth = this.anim.echoWallFlash > 0.05 ? 3.5 : 2;
    ctx.stroke();

    // 墙面反射高亮标签
    ctx.fillStyle = '#eaf2ff';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isWater ? '海底墙' : '反射崖', wallX + 19, 152);
    ctx.fillStyle = '#5eead4';
    ctx.fillText('↔', wallX + 19, 168);
    ctx.textAlign = 'left';

    // 底部距离刻度尺 (0..340m)
    ctx.fillStyle = '#9eb4d4';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    for (let dm = 0; dm <= 340; dm += 68) {
      const tx = dm === 0 ? emitterX : this.echoDistToX(dm);
      ctx.fillRect(tx, SPLIT_Y - 28, 1.5, 6);
      ctx.fillText(`${dm}m`, tx, SPLIT_Y - 10);
    }
    ctx.textAlign = 'left';

    // 飞行中的声波脉冲（去程青色右行弧，回程琥珀色左行弧！）
    if (ep && (ep.phase === 'out' || ep.phase === 'back')) {
      const span = wallX - emitterX;
      const curX = ep.phase === 'out'
        ? emitterX + ep.progress * span
        : wallX - ep.progress * span;
      const isReturn = ep.phase === 'back';
      const color = isReturn ? '#fbbf24' : '#22d3ee';

      // 三道层叠脉冲波前
      for (let k = 0; k < 3; k++) {
        const offset = (isReturn ? 1 : -1) * k * 14;
        const arcX = curX + offset;
        if (arcX < emitterX || arcX > wallX) continue;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.95 - k * 0.25;
        ctx.lineWidth = 3.6 - k * 0.7;
        ctx.beginPath();
        if (!isReturn) {
          ctx.arc(arcX - 28, emitterY, 34, -0.78, 0.78);
        } else {
          ctx.arc(arcX + 28, emitterY, 34, Math.PI - 0.78, Math.PI + 0.78);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = color;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isReturn ? '◀ 反射回声波' : '发射声波 ▶', curX, emitterY - 42);
      ctx.textAlign = 'left';
    }
  }

  // -------------------- Pro 新实验台 ②B：多普勒警笛小车 --------------------
  drawDopplerStage(ctx) {
    const snap = computeLabSnapshot(this.lab);
    const dop = snap.doppler;
    const obsX = W / 2;
    const roadY = 186;
    const carX = obsX + this.lab.dopplerCarX;
    const carY = 162;

    // 渲染所有正在扩散的多普勒同心波前（真实呈现前方压缩 vs 后方拉伸！）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, SPLIT_Y - 28);
    ctx.clip();
    for (const wv of this.anim.dopplerWaves) {
      // 前方半圆（压缩·高频紫青）
      ctx.lineWidth = 2.1;
      ctx.strokeStyle = `rgba(168, 85, 247, ${wv.alpha * 0.92})`;
      ctx.beginPath();
      if (wv.dir > 0) ctx.arc(wv.x, wv.y, wv.r, -Math.PI / 2, Math.PI / 2);
      else ctx.arc(wv.x, wv.y, wv.r, Math.PI / 2, Math.PI * 1.5);
      ctx.stroke();

      // 后方半圆（拉伸·低频琥珀）
      ctx.strokeStyle = `rgba(251, 146, 60, ${wv.alpha * 0.85})`;
      ctx.beginPath();
      if (wv.dir > 0) ctx.arc(wv.x, wv.y, wv.r, Math.PI / 2, Math.PI * 1.5);
      else ctx.arc(wv.x, wv.y, wv.r, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
    }
    ctx.restore();

    // 公路车道线
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, roadY, W, 38);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.moveTo(0, roadY + 19);
    ctx.lineTo(W, roadY + 19);
    ctx.stroke();
    ctx.setLineDash([]);

    // 中央静止观察者 + 实时频移气泡
    ctx.fillStyle = 'rgba(7,13,24,0.92)';
    roundRectPath(ctx, obsX - 58, roadY + 4, 116, 46, 10);
    ctx.fill();
    ctx.strokeStyle = dop.state === 'approaching' ? '#a855f7' : (dop.state === 'receding' ? '#fb923c' : '#38bdf8');
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = '18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🧑‍🔬', obsX - 34, roadY + 29);
    ctx.fillStyle = '#eaf2ff';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`f′=${dop.observedFreqHz.toFixed(0)}Hz`, obsX + 14, roadY + 22);
    ctx.fillStyle = dop.state === 'approaching' ? '#d8b4fe' : (dop.state === 'receding' ? '#fdba74' : '#7dd3fc');
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(dop.state === 'approaching' ? '变尖(高)' : (dop.state === 'receding' ? '变沉(低)' : '原频'), obsX + 14, roadY + 38);
    ctx.textAlign = 'left';

    // 疾驰的警笛救护车
    ctx.save();
    ctx.translate(carX, carY);
    if (this.lab.dopplerDir < 0) ctx.scale(-1, 1);
    ctx.fillStyle = '#f8fafc';
    roundRectPath(ctx, -30, -16, 60, 28, 7);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 红色急救十字
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-16, -8, 12, 4);
    ctx.fillRect(-12, -12, 4, 12);
    // 驾驶窗
    ctx.fillStyle = '#0ea5e9';
    roundRectPath(ctx, 8, -12, 16, 11, 3);
    ctx.fill();
    // 车顶红蓝爆闪警灯
    const flash = Math.floor(this.time * 10) % 2 === 0;
    ctx.fillStyle = flash ? '#ef4444' : '#38bdf8';
    roundRectPath(ctx, -6, -23, 14, 7, 3);
    ctx.fill();
    // 车轮
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-16, 14, 7, 0, Math.PI * 2);
    ctx.arc(16, 14, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 顶部信息卡（清晰标示前方压缩 vs 后方拉伸）
    const sign = dop.shiftHz >= 0 ? '+' : '';
    this.drawStageBadge(ctx, 16, 12, 276, 62, 'rgba(7,13,24,0.9)', '#a855f7', [
      { text: `🚑 车速 ${dop.sourceSpeedMs} m/s · 源频 f₀=${dop.sourceFreqHz} Hz`, color: '#eaf2ff', bold: true },
      { text: `实测 f′=${dop.observedFreqHz.toFixed(1)} Hz (${sign}${dop.shiftHz.toFixed(1)} Hz)`, color: dop.shiftHz > 1 ? '#d8b4fe' : (dop.shiftHz < -1 ? '#fdba74' : '#7dd3fc'), bold: true },
    ]);

    this.drawStageBadge(ctx, W - 216, 12, 200, 62, 'rgba(7,13,24,0.9)', 'rgba(148,184,232,0.45)', [
      { text: `🟣 前方压缩 λ前 = ${dop.wavelengthFrontM.toFixed(2)} m`, color: '#d8b4fe', bold: true },
      { text: `🟠 后方拉伸 λ后 = ${dop.wavelengthBackM.toFixed(2)} m`, color: '#fdba74', bold: true },
    ]);
  }

  // -------------------- 底部双通道 A/B 实时示波器 --------------------
  drawOscilloscope(ctx) {
    const cfg = this.currentConfig();
    const snap = computeLabSnapshot(this.lab);
    const scopeY = SPLIT_Y;
    const scopeH = H - SPLIT_Y;
    const paused = Boolean(this.timeCtrl?.getState().paused);

    // 示波器暗黑仪器面板底座
    ctx.fillStyle = '#070d18';
    ctx.fillRect(0, scopeY, W, scopeH);
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, scopeY, W, 2.5);

    const plotX = SCOPE_PLOT_X;
    const plotY = scopeY + 30;
    const plotW = SCOPE_PLOT_W;
    const plotH = scopeH - 50;
    const midY = plotY + plotH / 2;

    ctx.fillStyle = '#040a14';
    roundRectPath(ctx, plotX, plotY, plotW, plotH, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 示波器刻度网格（12 格 = 15.38 ms -> 约 1.28 ms/格）
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.12)';
    ctx.lineWidth = 1;
    const cols = 12;
    for (let i = 1; i < cols; i++) {
      const gx = plotX + (plotW / cols) * i;
      ctx.beginPath();
      ctx.moveTo(gx, plotY);
      ctx.lineTo(gx, plotY + plotH);
      ctx.stroke();
    }
    for (let r = 1; r <= 3; r++) {
      const gy = plotY + (plotH / 4) * r;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.beginPath();
    ctx.moveTo(plotX, midY);
    ctx.lineTo(plotX + plotW, midY);
    ctx.stroke();

    // 顶栏 OLED 读数
    ctx.fillStyle = this.anim.scopeAmp > 0.02 ? (paused ? '#fbbf24' : '#34d399') : '#64748b';
    ctx.beginPath();
    ctx.arc(24, scopeY + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#eaf2ff';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(
      paused ? '📈 双通道示波器 (已暂停)' : '📈 双通道实时示波器 (15.4 ms)',
      35,
      scopeY + 21,
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11.5px monospace';
    ctx.fillText(`CH-B ${this.anim.scopeFreq.toFixed(1)}Hz`, W - 240, scopeY + 21, 115);
    ctx.fillStyle = '#fb923c';
    ctx.fillText(`${snap.scope.decibels.toFixed(0)}dB`, W - 180, scopeY + 21, 55);
    ctx.fillStyle = '#2dd4bf';
    const wlStr = snap.wavelength.wavelengthCm > 0 ? `λ=${snap.wavelength.wavelengthCm.toFixed(0)}cm` : 'λ=0';
    ctx.fillText(wlStr, W - 110, scopeY + 21, 66);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(TIMBRE_PROFILES[this.anim.scopeTimbre]?.shortName || '正弦', W - 16, scopeY + 21, 90);
    ctx.textAlign = 'left';

    ctx.save();
    roundRectPath(ctx, plotX + 2, plotY + 2, plotW - 4, plotH - 4, 8);
    ctx.clip();

    // 1. 关卡 5/6 目标音高金色虚线
    if (!this.isSandbox && cfg.targetFreqHz && this.lab.apparatus === 'string') {
      const refSamples = sampleOscilloscopeWave({
        freqHz: cfg.targetFreqHz,
        amplitude: 0.72,
        phase: this.anim.scopePhase * (cfg.targetFreqHz / Math.max(80, this.anim.scopeFreq)),
        sampleCount: 180,
      });
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (let i = 0; i < refSamples.length; i++) {
        const sx = plotX + (i / (refSamples.length - 1)) * plotW;
        const sy = midY - refSamples[i] * (plotH * 0.42);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.fillText('--- 🎯 目标音高线', plotX + 10, plotY + 15);
    }

    // 2. 双通道 A 通道（琥珀虚线参考波）
    if (this.pinnedTraceA) {
      const chA = this.pinnedTraceA;
      const samplesA = sampleComplexWave({
        freqHz: chA.freqHz,
        amplitude: chA.amplitude,
        phase: chA.phase,
        timbre: chA.timbre,
        sampleCount: 200,
      });
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let i = 0; i < samplesA.length; i++) {
        const sx = plotX + (i / (samplesA.length - 1)) * plotW;
        const sy = midY - samplesA[i] * (plotH * 0.42);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // CH-A 铭牌水印
      ctx.fillStyle = 'rgba(7, 13, 24, 0.82)';
      roundRectPath(ctx, plotX + 8, plotY + 6, 212, 18, 5);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(
        `CH-A(参考): ${chA.freqHz.toFixed(1)}Hz · ${chA.decibels.toFixed(0)}dB · ${chA.timbreName}`,
        plotX + 14,
        plotY + 18,
      );
    }

    // 3. 双通道 B 通道（实时多谐波主波形，带发光光晕）
    const liveSamples = sampleComplexWave({
      freqHz: this.anim.scopeFreq,
      amplitude: this.anim.scopeAmp,
      phase: this.anim.scopePhase,
      timbre: this.anim.scopeTimbre,
      sampleCount: 220,
    });

    ctx.strokeStyle = this.anim.scopeColor;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let i = 0; i < liveSamples.length; i++) {
      const sx = plotX + (i / (liveSamples.length - 1)) * plotW;
      const sy = midY - liveSamples[i] * (plotH * 0.42);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.anim.scopeColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 4. 如果启用了声波游标探针且位于示波器区域，绘制精确垂直测量准线与交点！
    if (this.probe?.isEnabled()) {
      const { nx, ny } = this.probe.getNormPos();
      const px = nx * W;
      const py = ny * H;
      if (py >= SPLIT_Y - 12 && px >= plotX && px <= plotX + plotW) {
        const u = clamp((px - plotX) / plotW, 0, 1);
        const speedMs = snap.scope.speedMs || SPEED_OF_SOUND_AIR_MS;
        const pRes = sampleOscilloscopeProbe({
          u,
          freqHz: this.anim.scopeFreq,
          amplitude: this.anim.scopeAmp,
          phase: this.anim.scopePhase,
          timbre: this.anim.scopeTimbre,
          speedMs,
          channelA: this.pinnedTraceA,
        });
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(px, plotY);
        ctx.lineTo(px, plotY + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const dotY = midY - pRes.yValue * (plotH * 0.42);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(px, dotY, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (this.pinnedTraceA && pRes.yValueA !== null) {
          const dotYA = midY - pRes.yValueA * (plotH * 0.42);
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(px, dotYA, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    if (this.anim.scopeAmp < 0.015) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const silentText = this.lab.apparatus === 'vacuum'
        ? '━━━ 真空无介质，声波振幅 = 0（一片寂静） ━━━'
        : '━━━ 当前静止无振动（振幅 = 0） ━━━';
      ctx.fillText(silentText, W / 2, midY - 12);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    ctx.fillStyle = '#8ea7c7';
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('波形越密 = 音调越高 (λ越短) ｜ 波形越高 = 响度越大 ｜ 波形形状 = 音色谐波', W / 2, H - 6);
    ctx.textAlign = 'left';
  }

  // -------------------- 画布辅助标签 --------------------
  drawStageBadge(ctx, x, y, w, h, bg, border, lines) {
    ctx.fillStyle = bg;
    roundRectPath(ctx, x, y, w, h, 11);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    lines.forEach((line, idx) => {
      ctx.fillStyle = line.color || '#eaf2ff';
      ctx.font = `${line.bold ? 'bold ' : ''}11.5px sans-serif`;
      ctx.fillText(line.text, x + 10, y + 20 + idx * 20);
    });
  }

  drawStagePill(ctx, x, y, text, bg, color) {
    ctx.font = 'bold 11.5px sans-serif';
    const tw = ctx.measureText(text).width;
    const w = tw + 20;
    ctx.fillStyle = bg;
    roundRectPath(ctx, x, y, w, 26, 13);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 10, y + 17);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__soundWaveLab = new SoundWaveLabGame();
  });
}
