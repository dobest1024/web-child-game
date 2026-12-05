// 舒尔特闪电格 - Web Audio API 音效合成与中文语音播放
import { VOICE_MAP } from './voice-map.js';

// 明亮的五声音阶（C5 - A6），随着连点推进节奏步步升高
const PENTATONIC_SCALE = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
  1760.0, // A6
];

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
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

  stopVoice() {
    if (this.voiceEl) {
      try {
        this.voiceEl.pause();
        this.voiceEl.currentTime = 0;
      } catch {
        // 忽略中断异常
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 忽略语音不可用
    }
  }

  speakFallback(text) {
    if (this.muted || !text) return;
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1.04;
      utter.pitch = 1.12;
      utter.volume = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {
      // 忽略朗读异常
    }
  }

  speak(key, fallbackText = '') {
    if (this.muted) return;
    const src = key && VOICE_MAP ? VOICE_MAP[key] : null;
    if (src && typeof Audio !== 'undefined') {
      try {
        this.stopVoice();
        if (!this.voiceEl) this.voiceEl = new Audio();
        this.voiceEl.src = src;
        this.voiceEl.volume = 0.95;
        this.voiceEl.onerror = () => {
          if (fallbackText) this.speakFallback(fallbackText);
        };
        const p = this.voiceEl.play();
        if (p && p.catch) p.catch(() => {});
        return;
      } catch {
        // 回退至语音合成
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.16, delay = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playClick() {
    this.playTone(680, 0.055, 'triangle', 0.13);
  }

  playShuffle() {
    this.playTone(440, 0.06, 'triangle', 0.12, 0);
    this.playTone(587.33, 0.06, 'triangle', 0.12, 0.045);
    this.playTone(783.99, 0.08, 'triangle', 0.14, 0.09);
  }

  playTap(stepIndex = 0, splitMs = 900) {
    // 随步数上升的清脆五声音阶；间隔越快音色越透亮
    const freq = PENTATONIC_SCALE[stepIndex % PENTATONIC_SCALE.length];
    const fastBonus = splitMs > 0 && splitMs < 650;
    this.playTone(freq, 0.11, 'triangle', 0.18, 0);
    if (fastBonus) {
      this.playTone(freq * 1.5, 0.075, 'sine', 0.08, 0.015);
    }
  }

  playWrong() {
    this.playTone(210, 0.12, 'sawtooth', 0.11, 0);
    this.playTone(160, 0.18, 'sawtooth', 0.1, 0.085);
  }

  playApplauseBurst() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    // 短促温暖的拍手颗粒感合成
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.045);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const offsets = [0.22, 0.31, 0.39, 0.48, 0.56, 0.66];
    offsets.forEach((delay, idx) => {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100 + (idx % 3) * 260;
      filter.Q.value = 1.4;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.08;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(this.ctx.currentTime + delay);
    });
  }

  playFinish() {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      this.playTone(f, i === chord.length - 1 ? 0.36 : 0.14, 'triangle', 0.2, i * 0.08);
    });
    this.playApplauseBurst();
  }

  playNewRecord() {
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    fanfare.forEach((f, i) => {
      this.playTone(f, i === fanfare.length - 1 ? 0.48 : 0.13, 'triangle', 0.21, i * 0.07);
    });
    this.playApplauseBurst();
  }
}

export const sound = new AudioSystem();
