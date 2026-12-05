// 溶解、分离与净水实验室 (dissolve-filter-lab) - Web Audio API 实验音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class DissolveLabAudioSystem {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(660, 0.05, 'triangle', 0.1);
  }

  // 倒水 / 撒入水中水花声
  playPourSplash() {
    this.playNoise({ freq: 1500, freqEnd: 520, q: 1.2, dur: 0.24, vol: 0.13, type: 'bandpass' });
    this.playTone(320, 0.12, 'sine', 0.1, 0.02, 580);
    this.playTone(460, 0.1, 'sine', 0.08, 0.11, 840);
  }

  // 玻璃棒清脆碰壁搅拌声
  playSpoonStir() {
    this.playTone(1960, 0.08, 'sine', 0.1, 0, 1840);
    this.playTone(2340, 0.07, 'triangle', 0.08, 0.09, 2180);
    this.playNoise({ freq: 950, freqEnd: 1350, q: 1.8, dur: 0.16, vol: 0.06, type: 'bandpass', delay: 0.04 });
  }

  // 研钵碾碎方糖沙沙嘎嘣声
  playMortarCrush() {
    for (let i = 0; i < 4; i++) {
      this.playNoise({
        freq: 2800 + i * 350,
        freqEnd: 900,
        q: 1.6,
        dur: 0.055,
        vol: 0.11,
        type: 'bandpass',
        delay: i * 0.048,
      });
    }
    this.playTone(440, 0.06, 'triangle', 0.07, 0.02, 240);
  }

  // 磁铁咔哒吸铁声
  playMagnetClick() {
    this.playTone(1240, 0.06, 'square', 0.08, 0, 1780);
    this.playTone(2200, 0.08, 'triangle', 0.1, 0.04, 1650);
    this.playTone(880, 0.07, 'sine', 0.08, 0.09, 1320);
  }

  // 漏斗滤纸滴滴答答渗滤声
  playFilterDrip() {
    const freqs = [960, 1140, 1020];
    freqs.forEach((f, idx) => {
      this.playTone(f, 0.075, 'sine', 0.1, idx * 0.11, f * 1.45);
    });
  }

  // 酒精灯蒸发嘶嘶沸腾结晶声
  playEvaporateSizzle() {
    this.playNoise({ freq: 3400, freqEnd: 1800, q: 0.9, dur: 0.36, vol: 0.11, type: 'highpass' });
    this.playTone(540, 0.12, 'sine', 0.07, 0.05, 820);
    this.playTone(1560, 0.14, 'triangle', 0.08, 0.22, 1980);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.13, 0);
    this.playTone(880, 0.18, 'sine', 0.13, 0.09);
  }

  playWrong() {
    this.playTone(235, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(170, 0.2, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.17, i * 0.09);
    });
  }
}

export const sound = new DissolveLabAudioSystem();
