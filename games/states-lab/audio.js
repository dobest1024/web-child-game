// 水滴变形实验室 (states-lab) - Web Audio API 物理实验音效与语音播报
import { VOICE_MAP } from './voice-map.js';

class LabAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.noiseBuffer = null;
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
      u.pitch = 1.1;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略浏览器不支持朗读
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
        // 音频播放失败时回退朗读
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.16, delay = 0, slideTo = null) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playFilteredNoise({ freq = 1800, q = 1.2, dur = 0.25, vol = 0.12, type = 'bandpass', freqEnd = null }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    }
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(620, 0.05, 'triangle', 0.11);
  }

  playIceClink() {
    // 晶莹冰块清脆叮咚声
    this.playTone(1760, 0.14, 'sine', 0.14, 0);
    this.playTone(2349, 0.2, 'triangle', 0.1, 0.04);
  }

  playBubbles() {
    // 沸腾水泡咕噜声
    this.playTone(320, 0.08, 'sine', 0.12, 0, 680);
    this.playTone(410, 0.09, 'sine', 0.11, 0.07, 860);
    this.playTone(360, 0.08, 'sine', 0.1, 0.14, 740);
  }

  playSteamHiss() {
    // 蒸汽嘶嘶声
    this.playFilteredNoise({ freq: 2800, freqEnd: 1600, q: 0.9, dur: 0.34, vol: 0.11, type: 'highpass' });
  }

  playWindWhoosh(level = 2) {
    // 微风到强风的呼啸声
    const fStart = 320 + level * 160;
    const fEnd = 680 + level * 220;
    this.playFilteredNoise({
      freq: fStart,
      freqEnd: fEnd,
      q: 2.2,
      dur: 0.32,
      vol: 0.08 + level * 0.025,
      type: 'bandpass',
    });
  }

  playDropPlink() {
    // 水珠凝结滴落声
    this.playTone(540, 0.09, 'sine', 0.12, 0, 1180);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.15, 0);
    this.playTone(880, 0.18, 'sine', 0.15, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.09, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.09, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.4 : 0.16, 'triangle', 0.2, i * 0.09);
    });
  }
}

export const sound = new LabAudioSystem();
