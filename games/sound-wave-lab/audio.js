// 声音与振动示波台 (sound-wave-lab) - 真实物理频率 Web Audio 声学合成器与语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';
import { TIMBRE_PROFILES } from './engine.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

class SoundWaveAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.noiseBuffer = null;
    this.periodicWaves = new Map();
    this.dopplerNodes = null;
  }

  init() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  getNoiseBuffer() {
    this.init();
    if (!this.ctx) return null;
    if (!this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 0.6);
      const buffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  stopVoice() {
    if (this.voiceEl) {
      try {
        this.voiceEl.pause();
        this.voiceEl.currentTime = 0;
      } catch {
        // 忽略播放中断异常
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 忽略语音合成不可用
    }
  }

  speakFallback(text) {
    if (this.muted || !text) return;
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.02;
      u.pitch = 1.08;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略浏览器不支持朗读
    }
  }

  speak(key, fallbackText = '') {
    if (this.muted) return;
    const text = fallbackText || (key ? SCRIPT_BY_KEY[key] : '') || '';
    const src = key && VOICE_MAP ? VOICE_MAP[key] : null;
    if (src && typeof Audio !== 'undefined') {
      try {
        this.stopVoice();
        if (!this.voiceEl) this.voiceEl = new Audio();
        this.voiceEl.src = src;
        this.voiceEl.volume = 0.95;
        this.voiceEl.onerror = () => {
          if (text) this.speakFallback(text);
        };
        const p = this.voiceEl.play();
        if (p && p.catch) {
          p.catch(() => {
            if (text) this.speakFallback(text);
          });
        }
        return;
      } catch {
        // 回退浏览器语音合成
      }
    }
    if (text) this.speakFallback(text);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopVoice();
      this.stopDopplerSiren();
    }
    return this.muted;
  }

  getPeriodicWave(timbre = 'sine') {
    this.init();
    if (!this.ctx || typeof this.ctx.createPeriodicWave !== 'function') return null;
    const key = TIMBRE_PROFILES[timbre] ? timbre : 'sine';
    if (this.periodicWaves.has(key)) return this.periodicWaves.get(key);
    const harmonics = TIMBRE_PROFILES[key].harmonics;
    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    for (let i = 0; i < harmonics.length; i++) {
      imag[i + 1] = harmonics[i];
    }
    const wave = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.periodicWaves.set(key, wave);
    return wave;
  }

  /**
   * 音色合成器演奏（八度钢琴台：正弦波/音叉、长笛、小提琴、方波/合成器）。
   * 采用 Fourier PeriodicWave + 乐器包络与滤波器，使同一音高呈现截然不同的真实音色！
   */
  playTimbreNote(freqHz, timbre = 'sine', gain = 0.24, duration = 0.62) {
    if (this.muted) return;
    const f = clamp(Number(freqHz) || 440, 65, 2400);
    const vol = clamp(Number(gain) || 0.24, 0, 0.48);
    const dur = clamp(Number(duration) || 0.62, 0.12, 2.0);
    if (vol <= 0.002) return;
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const wave = this.getPeriodicWave(timbre);

    if (wave) {
      osc.setPeriodicWave(wave);
    } else {
      osc.type = timbre === 'square' ? 'square' : (timbre === 'violin' ? 'sawtooth' : 'sine');
    }
    osc.frequency.setValueAtTime(f, t);

    filter.type = 'lowpass';
    if (timbre === 'sine') {
      filter.frequency.setValueAtTime(Math.min(4800, f * 3.2), t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.008);
      env.gain.exponentialRampToValueAtTime(vol * 0.55, t + dur * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else if (timbre === 'flute') {
      filter.frequency.setValueAtTime(Math.min(4200, f * 4.0), t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol * 0.92, t + 0.055);
      env.gain.exponentialRampToValueAtTime(vol * 0.68, t + dur * 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      // 柔和长笛吹气声
      this.playNoise({ freq: f * 2.4, freqEnd: f * 1.8, q: 5.0, dur: dur * 0.55, vol: vol * 0.14, type: 'bandpass' });
    } else if (timbre === 'violin') {
      filter.frequency.setValueAtTime(Math.min(6200, f * 6.5), t);
      filter.Q.value = 1.4;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol * 0.88, t + 0.075);
      env.gain.linearRampToValueAtTime(vol * 0.72, t + dur * 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      // 轻微揉弦颤音 LFO
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.setValueAtTime(5.6, t);
      lfoGain.gain.setValueAtTime(f * 0.0065, t);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.04);
    } else if (timbre === 'square') {
      filter.frequency.setValueAtTime(Math.min(5400, f * 5.4), t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(420, f * 2.2), t + dur * 0.85);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol * 0.76, t + 0.01);
      env.gain.exponentialRampToValueAtTime(vol * 0.48, t + dur * 0.6);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } else {
      filter.frequency.setValueAtTime(Math.min(5000, f * 4.5), t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  /**
   * 声呐/回声测距脉冲声：isEcho=false 发射清脆声呐脉冲，isEcho=true 播放柔和反射回声。
   */
  playSonarPing(freqHz = 1180, gain = 0.2, isEcho = false) {
    if (this.muted) return;
    const f = clamp(Number(freqHz) || 1180, 260, 2600);
    const vol = clamp(Number(gain) || 0.2, 0, 0.4);
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const dur = isEcho ? 0.28 : 0.22;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    if (!isEcho) {
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, t + dur);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isEcho ? f * 1.6 : f * 3.5, t);

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(isEcho ? vol * 0.62 : vol, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  /**
   * 多普勒警笛实时连续音频引擎：随观察者实测频率 f' 平滑变调！
   */
  startDopplerSiren(freqHz = 440, volume = 0.12) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    if (this.dopplerNodes) {
      this.updateDopplerSiren(freqHz, volume);
      return;
    }
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gainNode = this.ctx.createGain();
    const subGain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(clamp(freqHz, 80, 1800), t);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(clamp(freqHz * 2, 160, 3200), t);
    subGain.gain.value = 0.22;

    filter.type = 'lowpass';
    filter.frequency.value = 2200;

    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.linearRampToValueAtTime(clamp(volume, 0.001, 0.24), t + 0.06);

    osc.connect(filter);
    osc2.connect(subGain);
    subGain.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.ctx.destination);

    osc.start(t);
    osc2.start(t);
    this.dopplerNodes = { osc, osc2, gainNode, filter };
  }

  updateDopplerSiren(observedFreqHz, volume = 0.12) {
    if (this.muted) {
      this.stopDopplerSiren();
      return;
    }
    if (!this.dopplerNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const f = clamp(Number(observedFreqHz) || 440, 80, 1800);
    const v = clamp(Number(volume) || 0, 0.0001, 0.24);
    this.dopplerNodes.osc.frequency.setTargetAtTime(f, t, 0.025);
    this.dopplerNodes.osc2.frequency.setTargetAtTime(f * 2, t, 0.025);
    this.dopplerNodes.gainNode.gain.setTargetAtTime(v, t, 0.04);
  }

  stopDopplerSiren() {
    if (!this.dopplerNodes) return;
    const { osc, osc2, gainNode } = this.dopplerNodes;
    this.dopplerNodes = null;
    try {
      if (this.ctx) {
        const t = this.ctx.currentTime;
        gainNode.gain.cancelScheduledValues(t);
        gainNode.gain.setTargetAtTime(0.0001, t, 0.02);
        osc.stop(t + 0.09);
        osc2.stop(t + 0.09);
      } else {
        osc.stop();
        osc2.stop();
      }
    } catch {
      // 忽略已停止振荡器异常
    }
  }

  /**
   * 真实物理频率水杯声学合成：
   * - mode === 'tap'：清脆玻璃杯编钟敲击音（基频正弦 + 玻璃泛音 + 木槌瞬态）
   * - mode === 'blow'：温润空气柱吹瓶口笛声（带通气流噪声 + 基频共振）
   */
  playCupNote(freqHz, gain = 0.24, mode = 'tap') {
    if (this.muted) return;
    const f = clamp(Number(freqHz) || 330, 80, 2400);
    const vol = clamp(Number(gain) || 0, 0, 0.5);
    if (vol <= 0.002) return;
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    if (mode === 'blow') {
      // 吹瓶口：空气柱共鸣（柔和起振 + 气流嘶嘶声 + 温暖基频）
      const dur = 0.52;
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 0.985, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.055);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(f * 2, t);

      const g2 = this.ctx.createGain();
      g2.gain.value = 0.14;
      osc2.connect(g2);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.065);
      env.gain.exponentialRampToValueAtTime(vol * 0.72, t + 0.34);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(env);
      g2.connect(env);
      env.connect(this.ctx.destination);
      osc.start(t);
      osc2.start(t);
      osc.stop(t + dur + 0.03);
      osc2.stop(t + dur + 0.03);

      // 瓶口气流摩擦带通白噪
      const buf = this.getNoiseBuffer();
      if (buf) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f * 2.2, t);
        bp.Q.value = 5.5;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(vol * 0.24, t + 0.05);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.85);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.ctx.destination);
        src.start(t);
        src.stop(t + dur);
      }
      return;
    }

    // 敲击玻璃杯身：清澈晶莹的编钟延音
    const dur = 0.68;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(f, t);
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(vol, t + 0.006);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    // 玻璃杯标志性高频非谐泛音（迅速衰减）
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f * 2.756, t);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(vol * 0.26, t + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(this.ctx.destination);
    g2.connect(this.ctx.destination);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.03);
    osc2.stop(t + 0.2);

    // 小木槌轻敲瞬态
    this.playNoise({ freq: 3200, freqEnd: 1600, q: 2.2, dur: 0.025, vol: vol * 0.18, type: 'bandpass' });
  }

  /**
   * 真实物理频率橡皮筋吉他拨弦声：
   * 严格按 freqHz 发声，带弹拨低通滤波器自然衰落。
   */
  playStringPluck(freqHz, gain = 0.24) {
    if (this.muted) return;
    const f = clamp(Number(freqHz) || 330, 65, 2400);
    const vol = clamp(Number(gain) || 0, 0, 0.5);
    if (vol <= 0.002) return;
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const dur = 0.62;

    const oscMain = this.ctx.createOscillator();
    const oscHarm = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(f, t);
    oscHarm.type = 'triangle';
    oscHarm.frequency.setValueAtTime(f * 1.003, t); // 轻微弦乐厚度

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(5200, f * 5.2), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, f * 1.35), t + dur * 0.8);
    filter.Q.value = 1.8;

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + 0.007);
    env.gain.exponentialRampToValueAtTime(vol * 0.45, t + 0.14);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    oscMain.connect(filter);
    oscHarm.connect(filter);
    filter.connect(env);
    env.connect(this.ctx.destination);

    oscMain.start(t);
    oscHarm.start(t);
    oscMain.stop(t + dur + 0.03);
    oscHarm.stop(t + dur + 0.03);
  }

  /**
   * 鼓面敲击与小米粒弹跳声：
   * 音量随 amplitude (0..1) 真实增强，但鼓面固有基频保持恒定！
   */
  playDrumHit(amplitude = 0.6) {
    if (this.muted) return;
    const amp = clamp(Number(amplitude) || 0, 0, 1);
    if (amp <= 0.005) return;
    this.init();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const vol = 0.05 + amp * 0.34;
    const dur = 0.24 + amp * 0.18;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    // 恒定鼓皮基频（瞬态冲击略高后回落至 140Hz）
    osc.frequency.setValueAtTime(178, t);
    osc.frequency.exponentialRampToValueAtTime(132, t + 0.09);
    osc.frequency.exponentialRampToValueAtTime(118, t + dur);

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(env);
    env.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);

    // 鼓槌拍击与米粒簌簌弹跳高频颗粒声
    this.playNoise({
      freq: 1900,
      freqEnd: 700,
      q: 1.2,
      dur: 0.07 + amp * 0.08,
      vol: vol * 0.36,
      type: 'bandpass',
    });
  }

  /**
   * 真空罩/介质小闹钟响铃：
   * 音量直接由介质衰减增益 gain (0..1) 控制，真空时 gain=0 彻底无声！
   */
  playAlarmPing(gain = 0.24, medium = 'air') {
    if (this.muted) return;
    const g = clamp(Number(gain) || 0, 0, 1);
    if (g <= 0.008) return;
    this.init();
    if (!this.ctx) return;

    const vol = g * 0.26;
    const base = medium === 'water' ? 880 : (medium === 'wood' ? 1120 : 1046.5);
    const strikes = [0, 0.11, 0.22];

    strikes.forEach((delay, idx) => {
      const t = this.ctx.currentTime + delay;
      const dur = idx === 2 ? 0.28 : 0.12;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(base, t);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(base * 2.02, t);

      filter.type = 'lowpass';
      filter.frequency.value = medium === 'water' ? 1600 : (medium === 'wood' ? 5200 : 3400);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vol, t + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(env);
      env.connect(this.ctx.destination);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + dur + 0.02);
      osc2.stop(t + dur + 0.02);
    });
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.14, delay = 0, slideTo = null) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 1400, freqEnd = 600, q = 1.4, dur = 0.2, vol = 0.1, type = 'bandpass', delay = 0 }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), t + dur);
    }
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(660, 0.045, 'triangle', 0.09);
  }

  playPumpWhoosh(pumpingOut = true) {
    this.playNoise({
      freq: pumpingOut ? 2200 : 800,
      freqEnd: pumpingOut ? 550 : 2100,
      q: 1.5,
      dur: 0.22,
      vol: 0.11,
      type: 'bandpass',
    });
  }

  playWaterPour() {
    this.playNoise({ freq: 1100, freqEnd: 1700, q: 2.0, dur: 0.14, vol: 0.07, type: 'bandpass' });
  }

  playHint() {
    this.playTone(587.33, 0.11, 'sine', 0.14, 0);
    this.playTone(880, 0.17, 'sine', 0.14, 0.08);
  }

  playWrong() {
    this.playTone(240, 0.13, 'sawtooth', 0.07, 0);
    this.playTone(175, 0.19, 'sawtooth', 0.07, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.18, i * 0.09);
    });
  }
}

export const sound = new SoundWaveAudioSystem();
