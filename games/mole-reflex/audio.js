// 森林地鼠大作战 (mole-reflex) - Web Audio API 音效合成器与语音播报
import { VOICE_MAP } from './voice-map.js';

class MoleAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.lastVoiceAt = 0;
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
      u.rate = 1.06;
      u.pitch = 1.12;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略浏览器不支持朗读
    }
  }

  speak(key, fallbackText = '', opts = {}) {
    if (this.muted) return;
    const now = Date.now();
    if (opts.cooldownMs && now - this.lastVoiceAt < opts.cooldownMs) return;
    this.lastVoiceAt = now;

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

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.18, delay = 0, endFreq = null) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.025);
  }

  playClick() {
    this.playTone(620, 0.055, 'triangle', 0.13, 0, 740);
  }

  playPop() {
    this.playTone(260, 0.06, 'sine', 0.055, 0, 420);
  }

  playBonk(combo = 1) {
    const step = Math.min(10, Math.max(0, combo - 1));
    const base = 360 * Math.pow(1.045, step);
    this.playTone(base * 1.35, 0.085, 'triangle', 0.22, 0, base * 0.72);
    this.playTone(base * 1.9, 0.09, 'sine', 0.14, 0.03, base * 2.25);
  }

  playGolden() {
    const notes = [659.25, 880, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.24 : 0.1, 'triangle', 0.2, i * 0.045);
    });
  }

  playHelmetClink() {
    this.playTone(1180, 0.075, 'square', 0.12, 0, 880);
    this.playTone(1640, 0.11, 'triangle', 0.16, 0.02, 1320);
  }

  playClockDing() {
    this.playTone(880, 0.14, 'sine', 0.2, 0);
    this.playTone(1318.5, 0.28, 'triangle', 0.22, 0.08);
    this.playTone(1760, 0.22, 'sine', 0.12, 0.14);
  }

  playDecoyOops() {
    this.playTone(340, 0.16, 'sawtooth', 0.13, 0, 180);
    this.playTone(240, 0.24, 'triangle', 0.16, 0.1, 130);
  }

  playMiss() {
    this.playTone(170, 0.07, 'sine', 0.09, 0, 115);
  }

  playCountdown(go = false) {
    if (go) {
      this.playTone(880, 0.18, 'triangle', 0.22, 0, 1046.5);
    } else {
      this.playTone(523.25, 0.1, 'triangle', 0.15);
    }
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.42 : 0.15, 'triangle', 0.22, i * 0.085);
    });
  }

  playRetry() {
    const notes = [392, 349.23, 329.63, 392];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.28 : 0.13, 'sine', 0.15, i * 0.11);
    });
  }
}

export const sound = new MoleAudioSystem();
