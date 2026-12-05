// 小小电路工坊 (circuit-lab) - Web Audio API 电路物理音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class CircuitAudioSystem {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.noiseBuffer = null;
    this.lastBuzzerAt = 0;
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
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 0.45);
      const buffer = this.ctx.createBuffer(1, len, sr);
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
        // 忽略播放停止异常
      }
    }
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // 忽略浏览器语音接口异常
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
      // 忽略不支持朗读环境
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

  playNoise({ freq = 1800, freqEnd = 500, q = 1.6, dur = 0.18, vol = 0.12, type = 'bandpass', delay = 0 }) {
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.025);
  }

  playClick() {
    this.playTone(620, 0.045, 'triangle', 0.09);
  }

  playWireSnap() {
    // 清脆导线卡扣插入接线柱声
    this.playTone(540, 0.05, 'triangle', 0.13, 0, 880);
    this.playTone(1120, 0.04, 'sine', 0.07, 0.025);
  }

  playErase() {
    this.playTone(420, 0.07, 'triangle', 0.09, 0, 210);
  }

  playSwitchClick(closed = true) {
    // 机械单刀开关咔嗒通断声
    this.playNoise({ freq: closed ? 2600 : 1800, freqEnd: 900, q: 2.2, dur: 0.04, vol: 0.11, type: 'bandpass' });
    this.playTone(closed ? 760 : 460, 0.06, 'square', 0.07, 0.005, closed ? 980 : 320);
  }

  playBulbHum(brightness = 1.0) {
    // 小灯泡亮起时的温暖嗡鸣和弦
    const base = brightness > 1.35 ? 523.25 : 440;
    this.playTone(base, 0.18, 'sine', 0.08, 0, base * 1.03);
    this.playTone(base * 1.5, 0.22, 'triangle', 0.055, 0.02);
  }

  playBuzzerTone() {
    const now = Date.now();
    if (now - this.lastBuzzerAt < 500) return;
    this.lastBuzzerAt = now;
    // 蜂鸣器脉冲鸣叫声
    this.playTone(880, 0.11, 'sawtooth', 0.085, 0);
    this.playTone(1046.5, 0.14, 'sawtooth', 0.085, 0.13);
  }

  playShortZap() {
    // 短路电火花噼啪声 + 保险丝啪一声熔断
    this.playNoise({ freq: 3800, freqEnd: 600, q: 1.2, dur: 0.22, vol: 0.18, type: 'bandpass' });
    this.playTone(190, 0.2, 'sawtooth', 0.14, 0, 75);
    this.playTone(1450, 0.06, 'square', 0.1, 0.05, 320);
  }

  playFuseReset() {
    // 保险丝合闸复位声
    this.playTone(480, 0.07, 'triangle', 0.13, 0, 720);
    this.playTone(960, 0.11, 'sine', 0.11, 0.06);
  }

  playConductorDing() {
    // 导体接通清脆提示音
    this.playTone(784, 0.1, 'sine', 0.13, 0);
    this.playTone(1174.66, 0.18, 'triangle', 0.12, 0.07);
  }

  playInsulatorThud() {
    // 绝缘体阻断电流沉闷咚声
    this.playTone(220, 0.09, 'triangle', 0.09, 0, 150);
  }

  playHint() {
    this.playTone(587.33, 0.11, 'sine', 0.13, 0);
    this.playTone(880, 0.17, 'sine', 0.13, 0.085);
  }

  playWrong() {
    this.playTone(240, 0.13, 'sawtooth', 0.08, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.08, 0.11);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playTone(freq, i === 3 ? 0.42 : 0.15, 'triangle', 0.17, i * 0.09);
    });
  }
}

export const sound = new CircuitAudioSystem();
