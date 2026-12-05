// 彩虹接星星 (sky-catcher) - Web Audio API 音效合成与中文语音播报
import { VOICE_MAP } from './voice-map.js';

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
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
      u.rate = 1.04;
      u.pitch = 1.14;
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

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.16, delay = 0, endFreq = null) {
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
    osc.stop(t + dur + 0.02);
  }

  playClick() {
    this.playTone(680, 0.055, 'triangle', 0.13);
  }

  playStar(combo = 1) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
    const idx = Math.min(scale.length - 1, Math.max(0, (combo - 1) % scale.length));
    const f = scale[idx];
    this.playTone(f, 0.12, 'triangle', 0.18, 0);
    this.playTone(f * 1.5, 0.09, 'sine', 0.09, 0.03);
  }

  playMeteor() {
    const notes = [659.25, 880, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, i) => {
      this.playTone(f, 0.14, 'triangle', 0.18, i * 0.042);
    });
  }

  playShield() {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      this.playTone(f, 0.22, 'sine', 0.15, i * 0.05);
    });
  }

  playMagnet() {
    this.playTone(330, 0.14, 'sine', 0.14, 0, 660);
    this.playTone(523.25, 0.18, 'triangle', 0.14, 0.08, 987.77);
  }

  playHeart() {
    this.playTone(587.33, 0.12, 'sine', 0.16, 0);
    this.playTone(880, 0.2, 'triangle', 0.18, 0.09);
  }

  playColorSwitch(mode) {
    if (mode === 'cyan') {
      this.playTone(540, 0.08, 'triangle', 0.16, 0, 820);
    } else {
      this.playTone(460, 0.08, 'triangle', 0.16, 0, 690);
    }
  }

  playHazard() {
    this.playTone(250, 0.16, 'sawtooth', 0.13, 0, 110);
    this.playTone(170, 0.22, 'triangle', 0.14, 0.06, 85);
  }

  playShieldBlock() {
    this.playTone(720, 0.09, 'sine', 0.15, 0, 1080);
    this.playTone(960, 0.12, 'triangle', 0.11, 0.05);
  }

  playMismatch() {
    this.playTone(280, 0.09, 'square', 0.08, 0, 210);
    this.playTone(210, 0.13, 'square', 0.08, 0.09, 165);
  }

  playWarning(itemType) {
    if (itemType === 'meteor') {
      this.playTone(987.77, 0.07, 'sine', 0.07, 0, 1244.5);
    } else {
      this.playTone(392, 0.06, 'triangle', 0.06, 0);
    }
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === notes.length - 1 ? 0.38 : 0.14, 'triangle', 0.2, i * 0.085);
    });
  }

  playLose() {
    const notes = [440, 392, 329.63, 261.63];
    notes.forEach((f, i) => {
      this.playTone(f, 0.18, 'triangle', 0.15, i * 0.1);
    });
  }
}

export const sound = new AudioSystem();
