// 错别字与「的地得」大侦探 — 侦探局 Web Audio 音效与预生成语音播报系统
import { VOICE_MAP } from './voice-map.js';

class DetectiveAudio {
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
        // 忽略音频中断异常
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 忽略语音合成异常
    }
  }

  speakFallback(text, { rate = 0.98, pitch = 1.08 } = {}) {
    if (this.muted || !text) return;
    try {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = rate;
      utter.pitch = pitch;
      utter.volume = 0.92;
      window.speechSynthesis.speak(utter);
    } catch {
      // 忽略不支持 speechSynthesis 的环境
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
        // 回退至浏览器朗读
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  speakSentence(sentence) {
    if (this.muted || !sentence) return;
    this.stopVoice();
    this.speakFallback(sentence, { rate: 0.94, pitch: 1.08 });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.15, delay = 0) {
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
    this.playTone(720, 0.05, 'triangle', 0.12);
  }

  /** 放大镜透视扫描音效 */
  playLens() {
    this.playTone(587.33, 0.1, 'sine', 0.14, 0);
    this.playTone(783.99, 0.12, 'sine', 0.14, 0.06);
    this.playTone(1046.5, 0.18, 'sine', 0.15, 0.12);
  }

  /** 揪出错字小妖 / 诊断命中时的欢快弹跳音 */
  playCatch() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(380, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.12);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  /** 单题破案正确音效 */
  playCorrect() {
    this.playTone(523.25, 0.11, 'triangle', 0.16, 0);
    this.playTone(659.25, 0.11, 'triangle', 0.16, 0.07);
    this.playTone(783.99, 0.22, 'triangle', 0.18, 0.14);
  }

  /** 答错时的温和提示音 */
  playWrong() {
    this.playTone(310, 0.11, 'sine', 0.13, 0);
    this.playTone(235, 0.18, 'sine', 0.13, 0.09);
  }

  /** 倒计时读秒轻响 */
  playTick() {
    this.playTone(920, 0.04, 'sine', 0.09);
  }

  /** 结案通关胜利号角 */
  playCaseClear() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this.playTone(f, idx === 4 ? 0.42 : 0.15, 'triangle', 0.19, idx * 0.08);
    });
  }
}

export const sound = new DetectiveAudio();
