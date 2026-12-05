// 浮沉与密度实验室 (buoyancy-lab) - Web Audio API 物理实验音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class BuoyancyAudioSystem {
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
      const len = Math.floor(sampleRate * 0.5);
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
        if (p && p.catch) p.catch(() => {
          if (text) this.speakFallback(text);
        });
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 1400, freqEnd = 600, q = 1.4, dur = 0.22, vol = 0.12, type = 'bandpass', delay = 0 }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(640, 0.05, 'triangle', 0.1);
  }

  playSplash(heavy = false) {
    // 水花扑通入水声：低频扑通 + 水花白噪 + 气泡上扬音
    const baseFreq = heavy ? 190 : 280;
    this.playTone(baseFreq, 0.14, 'sine', heavy ? 0.18 : 0.13, 0, baseFreq * 0.48);
    this.playNoise({
      freq: heavy ? 1200 : 1800,
      freqEnd: 420,
      q: 1.1,
      dur: heavy ? 0.26 : 0.18,
      vol: heavy ? 0.16 : 0.11,
      type: 'bandpass',
      delay: 0.015,
    });
    this.playTone(420, 0.09, 'sine', 0.09, 0.09, 920);
  }

  playSaltSprinkle() {
    // 细盐沙沙洒入水中声
    for (let i = 0; i < 4; i++) {
      this.playNoise({
        freq: 3600 + i * 420,
        freqEnd: 2200,
        q: 2.6,
        dur: 0.05,
        vol: 0.08,
        type: 'highpass',
        delay: i * 0.042,
      });
    }
    this.playTone(980, 0.08, 'sine', 0.06, 0.14, 1320);
  }

  playClaySquish() {
    // 橡皮泥揉捏塑形声
    this.playNoise({
      freq: 520,
      freqEnd: 260,
      q: 2.0,
      dur: 0.13,
      vol: 0.1,
      type: 'bandpass',
    });
    this.playTone(210, 0.11, 'triangle', 0.08, 0.01, 310);
  }

  playMarblePlink() {
    // 玻璃弹珠清脆叮咚入船声
    this.playTone(1860, 0.13, 'sine', 0.13, 0, 1680);
    this.playTone(2790, 0.15, 'triangle', 0.08, 0.025, 2500);
  }

  playLiquidPour() {
    // 液体倒入量筒的咕噜声
    this.playNoise({ freq: 900, freqEnd: 1500, q: 1.6, dur: 0.25, vol: 0.09, type: 'bandpass' });
    this.playTone(300, 0.12, 'sine', 0.09, 0.02, 540);
    this.playTone(420, 0.13, 'sine', 0.09, 0.12, 720);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.09);
  }

  playWrong() {
    this.playTone(235, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.18, i * 0.09);
    });
  }
}

export const sound = new BuoyancyAudioSystem();
