// 神奇变色化学屋 (acid-base-lab) - Web Audio API 化学实验音效与语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_TEXT_BY_KEY = Object.fromEntries(
  VOICE_SCRIPTS.map((item) => [item.key, item.text]),
);

class ChemAudioSystem {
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
      const len = Math.floor(sampleRate * 0.8);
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
      u.volume = 0.92;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略浏览器不支持朗读
    }
  }

  speak(key, fallbackText = '') {
    if (this.muted) return;
    const text = fallbackText || (key ? SCRIPT_TEXT_BY_KEY[key] || '' : '');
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
        // 音频播放失败时回退朗读
      }
    }
    if (text) this.speakFallback(text);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.15, delay = 0, slideTo = null) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.025);
  }

  playFilteredNoise({
    freq = 2000,
    freqEnd = null,
    q = 1.4,
    dur = 0.3,
    vol = 0.12,
    type = 'bandpass',
    delay = 0,
  }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  playClick() {
    this.playTone(640, 0.05, 'triangle', 0.1);
  }

  playDrip() {
    // 液滴滴入烧杯的清脆水滴声（先降后扬的经典水滴“咕咚”感）
    this.playTone(460, 0.075, 'sine', 0.14, 0, 1080);
    this.playTone(720, 0.06, 'sine', 0.08, 0.055, 1340);
  }

  playGlassClink() {
    // 玻璃试管清脆叮咚声
    this.playTone(1860, 0.14, 'sine', 0.12, 0);
    this.playTone(2790, 0.18, 'triangle', 0.07, 0.025);
  }

  playFizz(intensity = 0.8) {
    // 二氧化碳剧烈冒泡嘶嘶声 + 密集小气泡咕噜声
    const level = Math.max(0.25, Math.min(1, Number(intensity) || 0.7));
    this.playFilteredNoise({
      freq: 3400,
      freqEnd: 2100,
      q: 0.9,
      dur: 0.52 + level * 0.2,
      vol: 0.08 + level * 0.07,
      type: 'highpass',
    });
    const pops = Math.round(4 + level * 5);
    for (let i = 0; i < pops; i++) {
      const f = 320 + ((i * 113) % 420);
      this.playTone(f, 0.06, 'sine', 0.07 + level * 0.04, i * 0.065, f * 1.9);
    }
  }

  playBalloonSqueak(ratio = 0.7) {
    // 气球膨胀弹性“吱呀”声
    const base = 520 + Math.min(1, Math.max(0, ratio)) * 280;
    this.playTone(base, 0.14, 'triangle', 0.09, 0.12, base * 1.38);
    this.playTone(base * 1.25, 0.12, 'sine', 0.07, 0.25, base * 1.55);
  }

  playCandlePuff() {
    // 蜡烛熄灭“噗”的一声轻烟气流
    this.playFilteredNoise({
      freq: 1400,
      freqEnd: 420,
      q: 1.6,
      dur: 0.22,
      vol: 0.14,
      type: 'bandpass',
    });
    this.playTone(260, 0.1, 'sine', 0.06, 0, 120);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.085, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.085, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.19, i * 0.09);
    });
  }

  playEffervescence() {
    // 抗酸药片温和起泡“沙沙”微气泡声
    this.playFilteredNoise({
      freq: 3800,
      freqEnd: 2400,
      q: 1.1,
      dur: 0.28,
      vol: 0.055,
      type: 'highpass',
    });
    this.playTone(620, 0.05, 'sine', 0.06, 0.03, 1180);
    this.playTone(820, 0.05, 'sine', 0.05, 0.11, 1460);
  }

  playIonNeutralize() {
    // 微观离子 H+ + OH- -> H2O 轻盈晶莹中和提示音
    this.playTone(880, 0.07, 'sine', 0.065, 0, 1318.5);
  }
}

export const sound = new ChemAudioSystem();
