// 应用题线段图实验室 (math-model-lab) - Web Audio API 数学建模交互音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class MathModelAudioSystem {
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
      const len = Math.floor(sampleRate * 0.45);
      const buffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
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
      u.rate = 1.03;
      u.pitch = 1.06;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略不支持朗读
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
        // 回退语音合成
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 1400, freqEnd = 700, q = 1.6, dur = 0.16, vol = 0.09, type = 'bandpass', delay = 0 }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.018);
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

  playWhistle(sitDown = false) {
    // 清脆体育哨音 + 小鸡噗通坐草地软音效
    this.playTone(2350, 0.12, 'sine', 0.14, 0, 2680);
    this.playTone(2680, 0.16, 'sine', 0.14, 0.09, 2520);
    this.playNoise({ freq: 2800, freqEnd: 2400, q: 4.5, dur: 0.22, vol: 0.06 });
    if (sitDown) {
      this.playTone(220, 0.16, 'sine', 0.17, 0.22, 95);
      this.playNoise({ freq: 480, freqEnd: 180, q: 1.2, dur: 0.14, vol: 0.1, delay: 0.23 });
    }
  }

  playSwap(up = true) {
    // 鸡兔替换弹性啵啵声
    if (up) {
      this.playTone(440, 0.08, 'triangle', 0.12, 0, 680);
    } else {
      this.playTone(620, 0.08, 'triangle', 0.12, 0, 420);
    }
  }

  playPlant() {
    // 种树/锯木头轻快节拍声
    this.playTone(520, 0.07, 'sine', 0.11, 0, 780);
    this.playNoise({ freq: 1800, freqEnd: 950, q: 2.0, dur: 0.08, vol: 0.06, delay: 0.02 });
  }

  playStepTick() {
    // 按秒推进线段咔哒声
    this.playTone(760, 0.055, 'triangle', 0.11, 0, 920);
  }

  playMeetBell() {
    // 相遇 / 追上 / 完全过桥庆祝双铃声
    this.playTone(880, 0.15, 'sine', 0.15, 0);
    this.playTone(1174.66, 0.24, 'triangle', 0.16, 0.09);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.13, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.09);
  }

  playWrong() {
    this.playTone(240, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(180, 0.2, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.17, i * 0.09);
    });
  }
}

export const sound = new MathModelAudioSystem();
