// 日影、月相与日食实验室 (shadow-eclipse-lab) - Web Audio 天文音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class ShadowEclipseAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.lastOrbitalTick = 0;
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
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = 1.02;
      utterance.pitch = 1.06;
      utterance.volume = 0.92;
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

  playTone(freq, dur = 0.12, type = 'sine', vol = 0.14, delay = 0, slideTo = null) {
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
    osc.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(680, 0.05, 'triangle', 0.1);
  }

  // 日晷风铃清脆音（随太阳高度变化音高）
  playSunDialChime(altDeg = 45) {
    const now = performance.now();
    if (now - this.lastOrbitalTick < 85) return;
    this.lastOrbitalTick = now;
    const pitch = 440 + (Math.max(0, Math.min(75, altDeg)) / 75) * 440;
    this.playTone(pitch, 0.14, 'sine', 0.09, 0);
    this.playTone(pitch * 1.5, 0.1, 'triangle', 0.04, 0.02);
  }

  // 手电筒机械开关咔哒声
  playLampClick(magnification = 2) {
    const now = performance.now();
    if (now - this.lastOrbitalTick < 75) return;
    this.lastOrbitalTick = now;
    const pitch = 520 + Math.min(4, Math.max(1, magnification)) * 130;
    this.playTone(pitch, 0.045, 'square', 0.06, 0, pitch * 0.72);
    this.playTone(pitch * 1.4, 0.06, 'triangle', 0.05, 0.015);
  }

  // 太空月球轨道柔和嗡鸣音
  playOrbitalHum(angleDeg = 0) {
    const now = performance.now();
    if (now - this.lastOrbitalTick < 95) return;
    this.lastOrbitalTick = now;
    const rad = (angleDeg * Math.PI) / 180;
    const illum = (1 - Math.cos(rad)) / 2; // 0..1
    const base = 240 + illum * 220;
    this.playTone(base, 0.16, 'sine', 0.07, 0, base * 1.04);
    this.playTone(base * 2, 0.12, 'triangle', 0.035, 0.01);
  }

  // 日食 / 月食震撼天文和弦
  playEclipseChord(eclipseType = 'totalSolar') {
    if (this.muted) return;
    if (eclipseType === 'totalSolar') {
      // 神秘史诗深空大三和弦 + 高音星辉泛音
      this.playTone(130.81, 0.75, 'sine', 0.14, 0);
      this.playTone(196.0, 0.72, 'triangle', 0.11, 0.04);
      this.playTone(261.63, 0.72, 'sine', 0.11, 0.08);
      this.playTone(329.63, 0.78, 'sine', 0.1, 0.14);
      this.playTone(1046.5, 0.55, 'sine', 0.07, 0.22, 1318.5);
    } else if (eclipseType === 'annularSolar') {
      // 璀璨金环高频金属钟声和弦
      this.playTone(293.66, 0.6, 'triangle', 0.12, 0);
      this.playTone(440.0, 0.62, 'sine', 0.11, 0.06);
      this.playTone(587.33, 0.65, 'sine', 0.1, 0.12);
      this.playTone(880.0, 0.55, 'triangle', 0.07, 0.18);
    } else if (eclipseType === 'totalLunar') {
      // 红月亮深邃温暖铜管弦音
      this.playTone(146.83, 0.8, 'sine', 0.14, 0);
      this.playTone(220.0, 0.76, 'triangle', 0.1, 0.06);
      this.playTone(261.63, 0.74, 'sine', 0.1, 0.12);
      this.playTone(349.23, 0.7, 'sine', 0.08, 0.18);
    } else {
      // 日偏食轻巧提示音
      this.playTone(392.0, 0.22, 'sine', 0.09, 0);
      this.playTone(523.25, 0.24, 'triangle', 0.08, 0.07);
    }
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880.0, 0.2, 'sine', 0.14, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(170, 0.22, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.45 : 0.16, 'triangle', 0.18, i * 0.09);
    });
  }
}

export const sound = new ShadowEclipseAudioSystem();
