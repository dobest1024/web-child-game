// 彩虹光学实验室 (laser-mirror) - Web Audio API 光学实验音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class OpticsAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.lastPrismAt = 0;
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

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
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

  playClick() {
    this.playTone(680, 0.045, 'triangle', 0.09);
  }

  playMirrorClick() {
    // 精密光学镜架轻微咔哒与旋转音
    this.playTone(860, 0.045, 'triangle', 0.085, 0, 1120);
  }

  playLensChime() {
    // 玻璃透镜与滤色片清脆晶莹音
    this.playTone(1318.5, 0.13, 'sine', 0.1, 0, 1480);
    this.playTone(1975.5, 0.14, 'triangle', 0.06, 0.02);
  }

  playPrismShimmer() {
    // 七彩三棱镜牛顿色散星光琶音（节流防连发）
    const now = Date.now();
    if (now - this.lastPrismAt < 650) return;
    this.lastPrismAt = now;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5];
    scale.forEach((freq, i) => {
      this.playTone(freq, 0.16, 'sine', 0.075, i * 0.036);
    });
  }

  playBeamLock() {
    // 水晶/接收屏锁定点亮和弦
    this.playTone(659.25, 0.24, 'sine', 0.12, 0);
    this.playTone(987.77, 0.28, 'triangle', 0.1, 0.04);
    this.playTone(1318.5, 0.34, 'sine', 0.09, 0.09);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.12, 0);
    this.playTone(880, 0.18, 'sine', 0.12, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.07, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.07, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.44 : 0.16, 'triangle', 0.15, i * 0.085);
    });
  }
}

export const sound = new OpticsAudioSystem();
