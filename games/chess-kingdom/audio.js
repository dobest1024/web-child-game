// 国际象棋王国 (chess-kingdom) - Web Audio API 木质棋子音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class ChessAudioSystem {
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
      const len = Math.floor(sampleRate * 0.25);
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
        // 忽略音频中断异常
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
      utter.rate = 1.03;
      utter.pitch = 1.06;
      utter.volume = 0.92;
      window.speechSynthesis.speak(utter);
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

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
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

  playNoise({ freq = 900, freqEnd = 350, q = 1.8, dur = 0.07, vol = 0.12, type = 'bandpass', delay = 0 }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  playSelect() {
    this.playTone(540, 0.045, 'triangle', 0.08, 0, 620);
  }

  playMove(delay = 0) {
    // 温润木质落子声（木头轻叩 + 短滤波噪声）
    this.playTone(210, 0.065, 'triangle', 0.17, delay, 95);
    this.playNoise({ freq: 860, freqEnd: 320, q: 2.2, dur: 0.045, vol: 0.11, delay });
  }

  playCapture() {
    // 清脆木质吃子撞击声
    this.playTone(320, 0.07, 'triangle', 0.2, 0, 120);
    this.playNoise({ freq: 1450, freqEnd: 460, q: 1.6, dur: 0.075, vol: 0.18, delay: 0 });
    this.playTone(580, 0.055, 'sine', 0.11, 0.025, 290);
  }

  playCastling() {
    // 王车易位经典木质双响：国王落定 + 战车跃入
    this.playMove(0);
    this.playMove(0.11);
    this.playTone(523.25, 0.12, 'triangle', 0.11, 0.18);
    this.playTone(659.25, 0.16, 'triangle', 0.12, 0.26);
  }

  playCheck() {
    // 将军号角警报
    this.playTone(587.33, 0.11, 'triangle', 0.18, 0);
    this.playTone(880, 0.2, 'triangle', 0.2, 0.1);
    this.playTone(1174.66, 0.16, 'sine', 0.1, 0.12);
  }

  playPromotion() {
    // 升变魔法闪耀琶音
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.34 : 0.12, 'triangle', 0.16, i * 0.065);
      this.playTone(f * 2, 0.09, 'sine', 0.05, i * 0.065 + 0.01);
    });
  }

  playHint() {
    this.playTone(659.25, 0.1, 'sine', 0.13, 0);
    this.playTone(987.77, 0.16, 'sine', 0.13, 0.08);
  }

  playWrong() {
    this.playTone(230, 0.13, 'sawtooth', 0.07, 0, 190);
    this.playTone(175, 0.18, 'sawtooth', 0.07, 0.1, 145);
  }

  playWin() {
    // 皇室凯旋号角
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.44 : 0.15, 'triangle', 0.18, i * 0.095);
    });
    this.playTone(523.25, 0.42, 'sine', 0.1, 0.285);
    this.playTone(783.99, 0.42, 'sine', 0.1, 0.285);
  }
}

export const sound = new ChessAudioSystem();
