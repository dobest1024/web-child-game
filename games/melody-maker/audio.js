// 小小作曲家与节拍乐队 (melody-maker) - 多乐器 Web Audio 合成器、打击乐鼓组、和弦伴奏与语音播报

import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';
import { getPitchFrequency, DRUM_LANES } from './engine.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

const HARMONIC_TABLES = {
  piano: [1.0, 0.44, 0.22, 0.11, 0.06, 0.03],
  ukulele: [1.0, 0.64, 0.32, 0.14, 0.07],
  brass: [0.85, 1.0, 0.68, 0.42, 0.24, 0.12],
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class BandAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.periodicWaves = new Map();
    this.muted = false;
    this.voiceEl = null;
  }

  init() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.88;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  getDestination() {
    this.init();
    return this.masterGain || (this.ctx ? this.ctx.destination : null);
  }

  getNoiseBuffer() {
    this.init();
    if (!this.ctx) return null;
    if (!this.noiseBuffer) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.4);
      const buf = this.ctx.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.noiseBuffer;
  }

  getPeriodicWave(name) {
    this.init();
    if (!this.ctx || typeof this.ctx.createPeriodicWave !== 'function') return null;
    if (this.periodicWaves.has(name)) return this.periodicWaves.get(name);
    const harmonics = HARMONIC_TABLES[name];
    if (!harmonics) return null;
    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    for (let i = 0; i < harmonics.length; i++) {
      imag[i + 1] = harmonics[i];
    }
    const wave = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.periodicWaves.set(name, wave);
    return wave;
  }

  stopVoice() {
    if (this.voiceEl) {
      try {
        this.voiceEl.pause();
        this.voiceEl.currentTime = 0;
      } catch {
        // ignore audio pause errors
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore speechSynthesis errors
    }
  }

  speakFallback(text) {
    if (this.muted || !text) return;
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1.03;
      utter.pitch = 1.08;
      utter.volume = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore fallback errors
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
        // fallback below
      }
    }
    if (text) this.speakFallback(text);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopVoice();
    }
    return this.muted;
  }

  /**
   * 演奏单个旋律音高（支持 piano / xylophone / brass / ukulele 四种主奏音色）
   */
  playNote(pitchIndex, instrument = 'piano', durationSec = 0.42, gainScale = 1.0) {
    if (this.muted) return;
    const dest = this.getDestination();
    if (!dest || !this.ctx) return;

    const freq = clamp(getPitchFrequency(pitchIndex), 110, 1200);
    const dur = clamp(durationSec, 0.16, 1.4);
    const t = this.ctx.currentTime;

    if (instrument === 'xylophone') {
      // 森林木琴：明亮基频 + 三倍频泛音叮当 + 木槌轻敲瞬态
      const mainOsc = this.ctx.createOscillator();
      const overtoneOsc = this.ctx.createOscillator();
      const mainGain = this.ctx.createGain();
      const overGain = this.ctx.createGain();

      mainOsc.type = 'sine';
      mainOsc.frequency.setValueAtTime(freq, t);

      overtoneOsc.type = 'triangle';
      overtoneOsc.frequency.setValueAtTime(freq * 3.0, t);

      const peak = 0.3 * gainScale;
      mainGain.gain.setValueAtTime(0.001, t);
      mainGain.gain.linearRampToValueAtTime(peak, t + 0.006);
      mainGain.gain.exponentialRampToValueAtTime(0.001, t + Math.min(dur * 0.95, 0.46));

      overGain.gain.setValueAtTime(0.001, t);
      overGain.gain.linearRampToValueAtTime(peak * 0.28, t + 0.004);
      overGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

      mainOsc.connect(mainGain);
      overtoneOsc.connect(overGain);
      mainGain.connect(dest);
      overGain.connect(dest);

      mainOsc.start(t);
      overtoneOsc.start(t);
      mainOsc.stop(t + 0.5);
      overtoneOsc.stop(t + 0.1);
      return;
    }

    if (instrument === 'brass') {
      // 温暖铜管 / 八音盒：柔和铜管包络 + 八音盒清亮泛音点缀
      const osc = this.ctx.createOscillator();
      const bell = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      const bellEnv = this.ctx.createGain();

      const wave = this.getPeriodicWave('brass');
      if (wave) osc.setPeriodicWave(wave);
      else osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);

      bell.type = 'sine';
      bell.frequency.setValueAtTime(freq * 2, t);

      filter.type = 'lowpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(freq * 1.5, t);
      filter.frequency.exponentialRampToValueAtTime(freq * 4.2, t + 0.055);
      filter.frequency.exponentialRampToValueAtTime(freq * 2.3, t + dur);

      const peak = 0.24 * gainScale;
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.03);
      env.gain.setValueAtTime(peak * 0.85, t + dur * 0.6);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.08);

      bellEnv.gain.setValueAtTime(0.001, t);
      bellEnv.gain.linearRampToValueAtTime(peak * 0.25, t + 0.008);
      bellEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

      osc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      bell.connect(bellEnv);
      bellEnv.connect(dest);

      osc.start(t);
      bell.start(t);
      osc.stop(t + dur + 0.1);
      bell.stop(t + 0.24);
      return;
    }

    if (instrument === 'ukulele') {
      // 欢快尤克里里：尼龙弦拨弦瞬态 + 快速滤波器收拢
      const osc = this.ctx.createOscillator();
      const bodyOsc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();

      const wave = this.getPeriodicWave('ukulele');
      if (wave) osc.setPeriodicWave(wave);
      else osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(freq, t);

      filter.type = 'lowpass';
      filter.Q.value = 1.8;
      filter.frequency.setValueAtTime(freq * 6.5, t);
      filter.frequency.exponentialRampToValueAtTime(freq * 1.9, t + 0.16);

      const peak = 0.28 * gainScale;
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.001, t + Math.min(dur + 0.12, 0.55));

      osc.connect(filter);
      bodyOsc.connect(filter);
      filter.connect(env);
      env.connect(dest);

      osc.start(t);
      bodyOsc.start(t);
      osc.stop(t + 0.58);
      bodyOsc.stop(t + 0.58);
      return;
    }

    // 默认 piano：清脆钢琴（双振子微合唱 + 动态低通琴槌感）
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    const wave = this.getPeriodicWave('piano');
    if (wave) osc1.setPeriodicWave(wave);
    else osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 1.0015, t);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 5.8, t);
    filter.frequency.exponentialRampToValueAtTime(freq * 2.1, t + dur);

    const peak = 0.26 * gainScale;
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.008);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, t + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.12);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.15);
    osc2.stop(t + dur + 0.15);
  }

  /**
   * 演奏打击乐轨道（0=底鼓 kick, 1=军鼓 snare, 2=沙锤 hihat）
   */
  playDrum(drumIndexOrId) {
    if (this.muted) return;
    const dest = this.getDestination();
    if (!dest || !this.ctx) return;

    const id =
      typeof drumIndexOrId === 'number'
        ? DRUM_LANES[drumIndexOrId]?.id || 'kick'
        : drumIndexOrId;

    const t = this.ctx.currentTime;

    if (id === 'kick') {
      const osc = this.ctx.createOscillator();
      const clickOsc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const clickEnv = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(152, t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.13);

      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.46, t + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.26);

      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(320, t);
      clickOsc.frequency.exponentialRampToValueAtTime(90, t + 0.02);
      clickEnv.gain.setValueAtTime(0.16, t);
      clickEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.022);

      osc.connect(env);
      clickOsc.connect(clickEnv);
      env.connect(dest);
      clickEnv.connect(dest);

      osc.start(t);
      clickOsc.start(t);
      osc.stop(t + 0.28);
      clickOsc.stop(t + 0.03);
      return;
    }

    if (id === 'snare') {
      const noiseBuf = this.getNoiseBuffer();
      if (noiseBuf) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1950, t);
        bp.Q.value = 1.1;

        const nEnv = this.ctx.createGain();
        nEnv.gain.setValueAtTime(0.32, t);
        nEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

        noise.connect(bp);
        bp.connect(nEnv);
        nEnv.connect(dest);
        noise.start(t);
        noise.stop(t + 0.15);
      }

      const body = this.ctx.createOscillator();
      const bEnv = this.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(215, t);
      body.frequency.exponentialRampToValueAtTime(125, t + 0.075);

      bEnv.gain.setValueAtTime(0.22, t);
      bEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.09);

      body.connect(bEnv);
      bEnv.connect(dest);
      body.start(t);
      body.stop(t + 0.1);
      return;
    }

    // hihat / 沙锤
    const noiseBuf = this.getNoiseBuffer();
    if (!noiseBuf) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6400, t);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.18, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.068);

    noise.connect(hp);
    hp.connect(env);
    env.connect(dest);
    noise.start(t);
    noise.stop(t + 0.075);
  }

  /**
   * 温暖 C - G - Am - F 和弦铺底伴奏
   */
  playChord(notesHz = [], durationSec = 0.9, isStrongDownbeat = true) {
    if (this.muted || !Array.isArray(notesHz) || notesHz.length === 0) return;
    const dest = this.getDestination();
    if (!dest || !this.ctx) return;

    const t = this.ctx.currentTime;
    const dur = clamp(durationSec, 0.2, 2.2);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isStrongDownbeat ? 920 : 760, t);

    const groupEnv = this.ctx.createGain();
    const peak = isStrongDownbeat ? 0.075 : 0.045;
    groupEnv.gain.setValueAtTime(0.001, t);
    groupEnv.gain.linearRampToValueAtTime(peak, t + 0.025);
    groupEnv.gain.exponentialRampToValueAtTime(0.001, t + dur);

    filter.connect(groupEnv);
    groupEnv.connect(dest);

    for (const freq of notesHz) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.04);
    }
  }

  /**
   * 过关欢庆琶音礼花音效
   */
  playWinFanfare() {
    if (this.muted) return;
    const arp = [0, 2, 4, 7];
    arp.forEach((pitchIdx, idx) => {
      setTimeout(() => {
        this.playNote(pitchIdx, 'xylophone', 0.36, 0.9);
      }, idx * 85);
    });
  }

  /**
   * 锁定格轻提示音效
   */
  playLockedTick() {
    if (this.muted) return;
    const dest = this.getDestination();
    if (!dest || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.linearRampToValueAtTime(190, t + 0.07);
    env.gain.setValueAtTime(0.12, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(env);
    env.connect(dest);
    osc.start(t);
    osc.stop(t + 0.09);
  }
}
