// 森林斗兽棋 (jungle-chess) - Web Audio API 动物棋音效与中文朗读播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class JungleAudioSystem {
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
      const len = Math.floor(sampleRate * 0.45);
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
      u.pitch = 1.08;
      u.volume = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略浏览器不支持语音合成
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
        // 回退浏览器 speechSynthesis
      }
    }
    if (text) this.speakFallback(text);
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
    try {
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
    } catch {
      // 忽略音频上下文未就绪异常
    }
  }

  playNoise({ freq = 1400, freqEnd = 500, q = 1.4, dur = 0.2, vol = 0.12, type = 'bandpass', delay = 0 }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    try {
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
    } catch {
      // 忽略噪声播放异常
    }
  }

  // 选中木棋轻敲声
  playSelect() {
    this.playTone(540, 0.055, 'triangle', 0.12, 0, 680);
  }

  // 动物草地轻盈落子声（爪步）
  playStep() {
    this.playTone(290, 0.08, 'sine', 0.16, 0, 140);
    this.playTone(460, 0.045, 'triangle', 0.07, 0.015, 280);
  }

  // 小鼠入河扑通水花声
  playSplash() {
    this.playTone(260, 0.13, 'sine', 0.15, 0, 115);
    this.playNoise({
      freq: 1850,
      freqEnd: 460,
      q: 1.2,
      dur: 0.22,
      vol: 0.14,
      type: 'bandpass',
      delay: 0.015,
    });
    this.playTone(460, 0.1, 'sine', 0.1, 0.08, 960);
  }

  // 狮虎跳河呼啸风声 + 霸气落地
  playLeap() {
    this.playNoise({
      freq: 480,
      freqEnd: 1700,
      q: 1.8,
      dur: 0.18,
      vol: 0.13,
      type: 'bandpass',
      delay: 0,
    });
    this.playTone(280, 0.17, 'triangle', 0.14, 0, 660);
    this.playTone(170, 0.12, 'sine', 0.18, 0.16, 85);
  }

  // 吃子咬击声（鼠吃象追加惊喜和弦）
  playChomp(epic = false) {
    this.playTone(220, 0.09, 'sawtooth', 0.13, 0, 95);
    this.playNoise({
      freq: 1400,
      freqEnd: 320,
      q: 1.6,
      dur: 0.09,
      vol: 0.14,
      type: 'bandpass',
      delay: 0.01,
    });
    this.playTone(420, 0.09, 'triangle', 0.12, 0.06, 260);
    if (epic) {
      this.playTone(587.33, 0.12, 'triangle', 0.15, 0.12);
      this.playTone(880, 0.22, 'triangle', 0.17, 0.2);
    }
  }

  // 陷阱反杀弹簧咔嗒声
  playTrapSnap() {
    this.playTone(820, 0.06, 'square', 0.1, 0, 210);
    this.playNoise({
      freq: 2600,
      freqEnd: 700,
      q: 2.2,
      dur: 0.09,
      vol: 0.15,
      type: 'bandpass',
      delay: 0.01,
    });
    this.playTone(523.25, 0.14, 'triangle', 0.15, 0.08, 783.99);
    this.playTone(1046.5, 0.2, 'triangle', 0.15, 0.17);
  }

  // 攻占兽穴 / 闯关大胜利号角
  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      this.playTone(freq, i === notes.length - 1 ? 0.45 : 0.15, 'triangle', 0.18, i * 0.095);
    });
  }

  // 提示音
  playHint() {
    this.playTone(587.33, 0.11, 'sine', 0.13, 0);
    this.playTone(880, 0.17, 'sine', 0.14, 0.09);
  }

  // 错误 / 非法操作轻柔嗡鸣
  playWrong() {
    this.playTone(220, 0.12, 'sawtooth', 0.08, 0, 175);
    this.playTone(165, 0.18, 'sawtooth', 0.08, 0.11, 130);
  }
}

export const sound = new JungleAudioSystem();
