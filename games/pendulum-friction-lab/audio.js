// 摆锤与斜面摩擦实验室 (pendulum-friction-lab) - Web Audio API 物理实验音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class MechanicsAudioSystem {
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
      const len = Math.floor(sampleRate * 0.6);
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

  playNoise({ freq = 1400, freqEnd = 600, q = 1.4, dur = 0.24, vol = 0.12, type = 'bandpass', delay = 0 }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), t + dur);
    }
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(620, 0.045, 'triangle', 0.09);
  }

  // 摆钟滴答声（奇偶交替：清脆高“滴” / 沉稳低“答”）
  playTick(isTock = false) {
    const f = isTock ? 760 : 1040;
    this.playTone(f, 0.036, 'triangle', 0.11, 0, f * 0.62);
    this.playNoise({
      freq: isTock ? 1800 : 2600,
      freqEnd: 900,
      q: 3.0,
      dur: 0.024,
      vol: 0.055,
      type: 'bandpass',
    });
  }

  // 木块在不同表面上的摩擦滑行声
  playWoodSlide(mu = 0.22) {
    const rough = Math.max(0.05, Math.min(1, Number(mu) || 0.22));
    this.playNoise({
      freq: 650 + rough * 1700,
      freqEnd: 260 + rough * 500,
      q: 1.2 + rough * 1.4,
      dur: 0.34,
      vol: 0.08 + rough * 0.08,
      type: 'bandpass',
    });
    this.playTone(220 + rough * 120, 0.18, 'triangle', 0.06, 0.02, 130);
  }

  // 装轮子后的顺畅滚动风声
  playRollingWhoosh() {
    this.playNoise({
      freq: 540,
      freqEnd: 1450,
      q: 0.9,
      dur: 0.38,
      vol: 0.095,
      type: 'bandpass',
    });
    this.playTone(280, 0.26, 'sine', 0.075, 0.02, 520);
  }

  // 粗砂纸 / 急刹车刹停吱嘎声
  playBrakeScreech() {
    this.playTone(980, 0.16, 'sawtooth', 0.06, 0, 420);
    this.playNoise({
      freq: 2200,
      freqEnd: 650,
      q: 2.8,
      dur: 0.18,
      vol: 0.1,
      type: 'bandpass',
      delay: 0.01,
    });
    this.playTone(135, 0.11, 'sine', 0.11, 0.12, 80);
  }

  // 秒表计时完成 / 记录数据清脆铃声
  playTimerChime() {
    this.playTone(1046.5, 0.14, 'sine', 0.14, 0);
    this.playTone(1567.98, 0.24, 'triangle', 0.14, 0.08);
  }

  // 弹簧测力计拉动伸缩声
  playSpringStretch(forceN = 3) {
    const base = 240 + Math.min(16, Math.max(0, Number(forceN) || 0)) * 22;
    this.playTone(base, 0.2, 'triangle', 0.09, 0, base * 1.38);
    this.playNoise({
      freq: 1400,
      freqEnd: 800,
      q: 2.0,
      dur: 0.16,
      vol: 0.05,
      type: 'bandpass',
      delay: 0.04,
    });
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.13, 0);
    this.playTone(880, 0.18, 'sine', 0.13, 0.09);
  }

  playWrong() {
    this.playTone(230, 0.14, 'sawtooth', 0.075, 0);
    this.playTone(170, 0.2, 'sawtooth', 0.075, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.17, i * 0.09);
    });
  }
}

export const sound = new MechanicsAudioSystem();
