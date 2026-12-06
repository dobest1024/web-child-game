// 中国象棋大师 (xiangqi-master) — Web Audio 檀木落子音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class XiangqiAudioSystem {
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

  setMuted(muted) {
    this.muted = Boolean(muted);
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playWoodNoise({ freq = 1100, q = 2.4, dur = 0.055, vol = 0.18, delay = 0 }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // 选中棋子：清脆轻叩
  playSelect() {
    this.playWoodNoise({ freq: 1850, q: 3.2, dur: 0.032, vol: 0.1 });
    this.playTone(720, 0.04, 'triangle', 0.07, 0, 520);
  }

  // 落子：经典木质清脆叩盘声
  playMove() {
    this.playWoodNoise({ freq: 1350, q: 2.6, dur: 0.048, vol: 0.22 });
    this.playTone(430, 0.065, 'triangle', 0.16, 0, 175);
  }

  // 吃子：沉稳有力的木棋重击声
  playCapture() {
    this.playWoodNoise({ freq: 920, q: 1.9, dur: 0.085, vol: 0.28 });
    this.playTone(320, 0.095, 'triangle', 0.2, 0, 110);
    this.playTone(170, 0.12, 'sine', 0.18, 0.012, 82);
  }

  // 将军：古风铜锣鸣响
  playCheck() {
    this.playTone(392, 0.42, 'triangle', 0.2, 0, 382);
    this.playTone(587.33, 0.36, 'sine', 0.14, 0.01, 570);
    this.playTone(830.6, 0.3, 'sine', 0.09, 0.02, 790);
    this.playWoodNoise({ freq: 2400, q: 4.5, dur: 0.12, vol: 0.12, delay: 0 });
  }

  // 提示：清雅五声叮咚
  playHint() {
    this.playTone(523.25, 0.12, 'sine', 0.14, 0);
    this.playTone(659.25, 0.14, 'sine', 0.14, 0.08);
    this.playTone(783.99, 0.2, 'sine', 0.14, 0.16);
  }

  // 悔棋：轻巧回退嘀嗒
  playUndo() {
    this.playTone(560, 0.06, 'triangle', 0.11, 0, 400);
    this.playTone(420, 0.07, 'triangle', 0.09, 0.055, 310);
  }

  // 非法操作提示音
  playIllegal() {
    this.playTone(230, 0.11, 'sawtooth', 0.07, 0, 180);
    this.playTone(175, 0.14, 'sawtooth', 0.06, 0.09, 150);
  }

  // 胜利/闯关成功：欢快中国五声胜利号角
  playWin() {
    const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === notes.length - 1 ? 0.44 : 0.14, 'triangle', 0.18, i * 0.085);
    });
  }
}

export const sound = new XiangqiAudioSystem();
