// 热传导与保温实验室 (heat-transfer-lab) - Web Audio API 物理实验音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class HeatLabAudioSystem {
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
      u.pitch = 1.06;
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
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.13, delay = 0, slideTo = null) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 900, freqEnd = 320, q = 1.2, dur = 0.28, vol = 0.13, type = 'bandpass', delay = 0 }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(660, 0.05, 'triangle', 0.09);
  }

  playFlameWhoosh() {
    // 酒精灯/热气球燃烧器呼呼点燃声
    this.playNoise({
      freq: 420,
      freqEnd: 1150,
      q: 0.9,
      dur: 0.22,
      vol: 0.15,
      type: 'bandpass',
      delay: 0,
    });
    this.playNoise({
      freq: 980,
      freqEnd: 280,
      q: 0.8,
      dur: 0.28,
      vol: 0.11,
      type: 'lowpass',
      delay: 0.11,
    });
    this.playTone(190, 0.14, 'triangle', 0.08, 0.01, 310);
  }

  playMatchDrop(rankIndex = 0) {
    // 蜡熔火柴掉落托盘的清脆叮咚声（略微随次序变化音高）
    const base = 1180 + (rankIndex % 5) * 110;
    this.playTone(base, 0.09, 'sine', 0.13, 0, base * 0.82);
    this.playTone(base * 1.5, 0.11, 'triangle', 0.07, 0.025, base * 1.25);
  }

  playConvectionBubble() {
    // 烧杯加热水泡咕噜上升声
    this.playTone(280, 0.09, 'sine', 0.1, 0, 560);
    this.playTone(390, 0.11, 'sine', 0.09, 0.08, 760);
    this.playNoise({
      freq: 1200,
      freqEnd: 700,
      q: 2.0,
      dur: 0.15,
      vol: 0.05,
      type: 'bandpass',
      delay: 0.02,
    });
  }

  playBalloonLift() {
    // 热气球升空清亮轻盈和弦音
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.24, 'sine', 0.11, idx * 0.075, f * 1.03);
    });
  }

  playThermometerBeep() {
    // 电子温度计双短鸣滴-滴声
    this.playTone(2093, 0.065, 'sine', 0.09, 0);
    this.playTone(2637, 0.085, 'sine', 0.09, 0.09);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.13, 0);
    this.playTone(880, 0.18, 'sine', 0.13, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(170, 0.2, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.44 : 0.16, 'triangle', 0.17, i * 0.09);
    });
  }
}

export const sound = new HeatLabAudioSystem();
