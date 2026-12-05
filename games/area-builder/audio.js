// 面积周长小建筑师 (area-builder) - Web Audio API 音效与语音朗读模块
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
      u.rate = 1.02;
      u.pitch = 1.12;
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

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.16, delay = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playClick() {
    this.playTone(640, 0.055, 'triangle', 0.13);
  }

  playPlace() {
    // 清脆的铺草坪木琴音
    this.playTone(523.25, 0.07, 'triangle', 0.16, 0);
    this.playTone(698.46, 0.09, 'sine', 0.14, 0.035);
  }

  playRemove() {
    // 柔和的收起草坪音
    this.playTone(440, 0.06, 'sine', 0.13, 0);
    this.playTone(329.63, 0.08, 'sine', 0.11, 0.03);
  }

  playBlocked() {
    // 碰到水塘或固定地基的轻咚提示
    this.playTone(260, 0.08, 'sine', 0.14, 0);
    this.playTone(210, 0.1, 'triangle', 0.1, 0.05);
  }

  playFenceStep(stepIndex) {
    // 巡检栅栏逐段计数的清亮音阶
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const freq = scale[stepIndex % scale.length];
    this.playTone(freq, 0.11, 'triangle', 0.15);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.16, 0);
    this.playTone(880, 0.18, 'sine', 0.16, 0.08);
  }

  playWrong() {
    this.playTone(240, 0.13, 'sawtooth', 0.1, 0);
    this.playTone(185, 0.2, 'sawtooth', 0.1, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.38 : 0.15, 'triangle', 0.2, i * 0.095);
    });
  }
}

export const sound = new AudioSystem();
