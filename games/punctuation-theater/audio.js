// 标点小剧场 - Web Audio API 剧场音效与语音朗读系统
import { VOICE_MAP } from './voice-map.js';

class TheaterAudio {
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
        // 忽略中断异常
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

  speakFallback(text, { rate = 1.0, pitch = 1.12 } = {}) {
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
      // 忽略浏览器不支持语音朗读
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
        // 回退至浏览器语音朗读
      }
    }
    if (fallbackText) this.speakFallback(fallbackText);
  }

  /**
   * 朗读学生拼出的完整句子，根据标点语气微调语速与音调，让孩子听出语调变化！
   */
  speakSentence(sentence, mood = 'happy') {
    if (this.muted || !sentence) return;
    let rate = 0.96;
    let pitch = 1.1;
    if (mood === 'excited' || mood === 'celebrate') {
      rate = 1.05;
      pitch = 1.24;
    } else if (mood === 'puzzled') {
      rate = 0.95;
      pitch = 1.18;
    } else if (mood === 'sleepy') {
      rate = 0.84;
      pitch = 0.95;
    } else if (mood === 'comic' || mood === 'shocked') {
      rate = 1.06;
      pitch = 1.22;
    }
    this.speakFallback(sentence, { rate, pitch });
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

  /** 放入标点时的清脆泡泡弹跳音 */
  playPop() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(780, t + 0.075);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  /** 移除/撤回标点时的柔和回落音 */
  playRemove() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.09);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  /** 搞笑误读时的卡通弹簧 Boing 音效 */
  playBoing() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(430, t + 0.09);
    osc.frequency.exponentialRampToValueAtTime(210, t + 0.19);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.28);
    osc.frequency.exponentialRampToValueAtTime(170, t + 0.38);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.15, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.44);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.16, 0);
    this.playTone(880, 0.2, 'sine', 0.16, 0.09);
  }

  /** 演出成功时的欢呼和弦与剧场掌声 */
  playApplause() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    // 明快胜利钟琴
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.45 : 0.16, 'triangle', 0.2, i * 0.085);
    });
    // 轻微掌声沙沙声（短促带通滤波噪声拍手脉冲）
    const clapTimes = [0.16, 0.24, 0.31, 0.39, 0.47, 0.56];
    for (const offset of clapTimes) {
      const dur = 0.065;
      const sampleCount = Math.floor(this.ctx.sampleRate * dur);
      const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400 + Math.random() * 500;
      filter.Q.value = 1.4;
      const gain = this.ctx.createGain();
      const t = this.ctx.currentTime + offset;
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(t);
    }
  }
}

export const sound = new TheaterAudio();
