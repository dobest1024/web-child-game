// 磁铁与电磁铁实验室 (magnet-lab) - Web Audio API 实验音效与语音播报
import { VOICE_MAP } from './voice-map.js';

class MagnetAudioSystem {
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
      const len = Math.floor(sampleRate * 0.5);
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
      // 忽略浏览器语音合成不可用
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
      u.pitch = 1.08;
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

  playTone(freq, dur = 0.1, type = 'sine', vol = 0.15, delay = 0, slideTo = null) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    }
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playFilteredNoise({ freq = 1400, q = 1.5, dur = 0.22, vol = 0.11, type = 'bandpass', freqEnd = null }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    }
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playClick() {
    this.playTone(640, 0.045, 'triangle', 0.1);
  }

  playSnapClack() {
    // 金属清脆磁吸“啪嗒”声
    this.playTone(1350, 0.055, 'triangle', 0.16, 0, 520);
    this.playTone(2180, 0.045, 'sine', 0.11, 0.012, 980);
    this.playFilteredNoise({ freq: 2600, q: 2.0, dur: 0.05, vol: 0.09, type: 'highpass' });
  }

  playRepelWhoosh() {
    // 同极相斥弹性推力呼啸声
    this.playTone(280, 0.22, 'sine', 0.14, 0, 560);
    this.playFilteredNoise({ freq: 420, freqEnd: 1180, q: 2.6, dur: 0.24, vol: 0.11, type: 'bandpass' });
  }

  playSwitchClick(closed = true) {
    // 刀开关“咔嗒”机械合闸/断开声
    if (closed) {
      this.playTone(480, 0.04, 'square', 0.09, 0, 960);
      this.playTone(1040, 0.05, 'triangle', 0.12, 0.025);
    } else {
      this.playTone(860, 0.04, 'square', 0.08, 0, 340);
      this.playTone(320, 0.06, 'triangle', 0.1, 0.02);
    }
  }

  playElectricHum(strength = 1) {
    // 通电线圈低频电磁嗡鸣声
    const baseFreq = 110 + Math.min(3, Math.max(0.5, strength)) * 24;
    this.playTone(baseFreq, 0.26, 'sawtooth', 0.055, 0, baseFreq * 1.06);
    this.playTone(baseFreq * 2, 0.22, 'sine', 0.06, 0.02);
  }

  playPinClink(count = 1) {
    // 回形针清脆叮当落盘/吸起声
    const n = Math.min(4, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      this.playTone(1760 + i * 240, 0.08, 'sine', 0.09, i * 0.038, 1480 + i * 180);
    }
  }

  playHint() {
    this.playTone(587.33, 0.11, 'sine', 0.14, 0);
    this.playTone(880, 0.16, 'sine', 0.14, 0.08);
  }

  playWrong() {
    this.playTone(220, 0.13, 'sawtooth', 0.085, 0);
    this.playTone(165, 0.19, 'sawtooth', 0.085, 0.09);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.38 : 0.15, 'triangle', 0.19, i * 0.085);
    });
  }

  playInductionPulse(intensity = 0.5, positive = true) {
    // 法拉第感应电流脉冲微弱蜂鸣（音高随电动势方向与强度微调）
    const level = Math.max(0.1, Math.min(1, Number(intensity) || 0.4));
    const startFreq = positive ? 360 + level * 260 : 280 + level * 160;
    const endFreq = positive ? startFreq * 1.18 : startFreq * 0.84;
    this.playTone(startFreq, 0.11, 'sine', 0.05 + level * 0.06, 0, endFreq);
  }

  playFilingsScatter() {
    // 铁屑撒落细碎金属沙沙声
    this.playFilteredNoise({ freq: 3400, freqEnd: 1800, q: 1.8, dur: 0.18, vol: 0.09, type: 'bandpass' });
  }
}

export const sound = new MagnetAudioSystem();
