// 色彩闪电脑 (stroop-dash) - Web Audio API 音效合成器与配音朗读模块
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
  }

  init() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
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
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = 1.06;
      utterance.pitch = 1.12;
      utterance.volume = 0.9;
      window.speechSynthesis.speak(utterance);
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
        const playPromise = this.voiceEl.play();
        if (playPromise && playPromise.catch) {
          playPromise.catch(() => {
            if (text) this.speakFallback(text);
          });
        }
        return;
      } catch {
        // 回退到浏览器语音合成
      }
    }
    if (text) this.speakFallback(text);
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
    this.playTone(620, 0.05, 'triangle', 0.12);
  }

  playStart() {
    this.playTone(523.25, 0.08, 'triangle', 0.15, 0);
    this.playTone(783.99, 0.14, 'triangle', 0.18, 0.07);
  }

  playTick(urgent = false) {
    this.playTone(urgent ? 940 : 720, 0.04, 'sine', urgent ? 0.11 : 0.07);
  }

  playCorrect(streak = 1, speedTier = 'steady') {
    const scale = [523.25, 587.33, 659.25, 739.99, 783.99, 880, 987.77, 1046.5];
    const base = scale[Math.min(Math.max(0, streak - 1), scale.length - 1)];
    this.playTone(base, 0.11, 'triangle', 0.18, 0);
    if (speedTier === 'lightning') {
      this.playTone(base * 1.5, 0.14, 'sine', 0.15, 0.05);
    } else {
      this.playTone(base * 1.25, 0.11, 'sine', 0.12, 0.05);
    }
  }

  playCombo() {
    const notes = [659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.13, 'triangle', 0.15, idx * 0.055);
    });
  }

  playRuleSwitch() {
    this.playTone(698.46, 0.07, 'sine', 0.13, 0);
    this.playTone(1046.5, 0.1, 'triangle', 0.14, 0.06);
  }

  playWrong() {
    this.playTone(230, 0.12, 'sawtooth', 0.11, 0, 185);
    this.playTone(170, 0.18, 'sawtooth', 0.1, 0.09, 130);
  }

  playTimeout() {
    this.playTone(392, 0.1, 'triangle', 0.12, 0, 311);
    this.playTone(261.63, 0.2, 'triangle', 0.12, 0.1, 210);
  }

  playWin(stars = 3) {
    const notes = stars >= 3
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const isLast = idx === notes.length - 1;
      this.playTone(f, isLast ? 0.42 : 0.14, 'triangle', 0.19, idx * 0.085);
    });
  }
}

export const sound = new AudioSystem();
