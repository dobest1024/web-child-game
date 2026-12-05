// 环游世界大冒险 (world-atlas) - Web Audio API 航海音效与语音播放
import { VOICE_MAP } from './voice-map.js';

class AtlasAudioSystem {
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
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1.0;
      utter.pitch = 1.1;
      utter.volume = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {
      // 忽略不支持 speechSynthesis 的运行环境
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
        if (p && p.catch) p.catch(() => {
          if (fallbackText) this.speakFallback(fallbackText);
        });
        return;
      } catch {
        // 音频回退
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.12, type = 'sine', vol = 0.16, delay = 0, freqEnd = null) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  // 罗盘清脆点击音
  playCompassClick() {
    this.playTone(740, 0.05, 'triangle', 0.14, 0, 520);
  }

  // 海浪轻溅音效（带通滤波噪声 + 气泡音）
  playOceanSplash() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.26);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(t);

    this.playTone(520, 0.11, 'sine', 0.1, 0.04, 780);
  }

  // 温暖轮船汽笛声（呜——）
  playShipHorn() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const freqs = [196, 246.94, 293.66];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.08);
      gain.gain.setValueAtTime(0.06, t + 0.34);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.56);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    }
  }

  // 航线站点连接上升叮咚音
  playStep(stepIndex = 0) {
    const scale = [523.25, 659.25, 783.99, 1046.5];
    const freq = scale[stepIndex % scale.length];
    this.playTone(freq, 0.18, 'triangle', 0.18, 0);
    this.playTone(freq * 1.5, 0.14, 'sine', 0.1, 0.05);
  }

  // 发现新大陆 / 通关庆祝号角
  playDiscovery() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.44 : 0.16, 'triangle', 0.2, i * 0.095);
    });
  }

  // 罗盘提示声呐
  playHint() {
    this.playTone(622.25, 0.12, 'sine', 0.15, 0);
    this.playTone(932.33, 0.22, 'sine', 0.15, 0.09);
  }

  // 柔和重试提示音
  playRetry() {
    this.playTone(310, 0.12, 'triangle', 0.13, 0, 260);
    this.playTone(230, 0.18, 'triangle', 0.11, 0.1, 195);
  }
}

export const sound = new AtlasAudioSystem();
