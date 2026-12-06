// 对称织锦与像素画坊 (mosaic-weaver) - Web Audio 瓷韵音效与中文配音模块
import { VOICE_MAP } from './voice-map.js';

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.noteCursor = 0;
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
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.03;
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
        if (p && p.catch) {
          p.catch(() => {
            if (fallbackText) this.speakFallback(fallbackText);
          });
        }
        return;
      } catch {
        // 回退至浏览器语音
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.09, type = 'sine', vol = 0.14, delay = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playClick() {
    this.playTone(660, 0.055, 'triangle', 0.12);
  }

  playPaint(mirrorCount = 1) {
    // 东方五声音阶青花瓷落子音；多向万花筒联动叠加泛音晶铃
    const base = PENTATONIC[this.noteCursor % PENTATONIC.length];
    this.noteCursor = (this.noteCursor + 1) % PENTATONIC.length;
    this.playTone(base, 0.075, 'triangle', 0.14, 0);
    if (mirrorCount >= 2) {
      this.playTone(base * 1.25, 0.08, 'sine', 0.09, 0.028);
    }
    if (mirrorCount >= 4) {
      this.playTone(base * 1.5, 0.1, 'sine', 0.08, 0.052);
    }
  }

  playRotate() {
    this.playTone(587.33, 0.055, 'triangle', 0.12, 0);
    this.playTone(783.99, 0.07, 'sine', 0.11, 0.03);
  }

  playErase() {
    this.playTone(415, 0.06, 'sine', 0.11, 0);
    this.playTone(311, 0.075, 'sine', 0.09, 0.028);
  }

  playEyedropper() {
    this.playTone(880, 0.06, 'sine', 0.12, 0);
    this.playTone(1174.66, 0.08, 'triangle', 0.11, 0.032);
  }

  playLocked() {
    this.playTone(250, 0.07, 'sine', 0.11, 0);
    this.playTone(210, 0.08, 'triangle', 0.09, 0.04);
  }

  playHint() {
    this.playTone(587.33, 0.11, 'sine', 0.15, 0);
    this.playTone(880, 0.16, 'sine', 0.15, 0.075);
  }

  playWrong() {
    this.playTone(260, 0.12, 'triangle', 0.12, 0);
    this.playTone(196, 0.18, 'triangle', 0.12, 0.09);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 880, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.36 : 0.14, 'triangle', 0.18, i * 0.085);
    });
  }
}

export const sound = new AudioSystem();
