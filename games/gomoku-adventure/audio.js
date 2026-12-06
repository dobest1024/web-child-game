// 萌宠魔法五子棋 (gomoku-adventure) — Web Audio 趣味魔法音效与中文语音播报

import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class GomokuAudioSystem {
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
      const len = Math.floor(sampleRate * 0.35);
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
      u.rate = 1.05;
      u.pitch = 1.1;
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
        // 回退浏览器语音合成
      }
    }
    if (text) this.speakFallback(text);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 900, q = 2, dur = 0.12, vol = 0.18, delay = 0, type = 'bandpass' }) {
    if (this.muted) return;
    const buf = this.getNoiseBuffer();
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // Q弹木晶落子声（玩家 / 对手微调音高）
  playStone(side = 1) {
    const base = side === 1 ? 520 : 410;
    this.playNoise({ freq: side === 1 ? 1550 : 1200, q: 2.8, dur: 0.04, vol: 0.16 });
    this.playTone(base, 0.085, 'triangle', 0.16, 0, base * 0.45);
    this.playTone(base * 1.45, 0.045, 'sine', 0.08, 0.01, base * 1.8);
  }

  // 踩中能量星格：清脆星光连音
  playStarBonus() {
    this.playTone(659.25, 0.09, 'sine', 0.14, 0);
    this.playTone(880, 0.1, 'sine', 0.14, 0.06);
    this.playTone(1318.5, 0.18, 'triangle', 0.15, 0.12);
  }

  // 炸弹破拆：嘭！低频轰鸣 + 碎裂声
  playBomb() {
    this.playNoise({ freq: 260, q: 0.9, dur: 0.28, vol: 0.28, type: 'lowpass' });
    this.playTone(160, 0.24, 'sawtooth', 0.18, 0, 42);
    this.playNoise({ freq: 1900, q: 2.2, dur: 0.12, vol: 0.14, delay: 0.04 });
  }

  // 冰冻封印：叮铃冰晶凝结
  playFreeze() {
    this.playTone(1244, 0.14, 'sine', 0.13, 0, 1660);
    this.playTone(1568, 0.16, 'triangle', 0.12, 0.05, 2093);
    this.playNoise({ freq: 3200, q: 5, dur: 0.15, vol: 0.1, delay: 0.02 });
  }

  // 乾坤挪移：魔法旋转呼啸
  playSwap() {
    this.playTone(340, 0.16, 'sine', 0.14, 0, 880);
    this.playTone(880, 0.16, 'triangle', 0.12, 0.11, 520);
  }

  // 闪电双连：滋啦双连雷鸣
  playDouble() {
    this.playTone(740, 0.07, 'sawtooth', 0.11, 0, 1480);
    this.playTone(987, 0.09, 'sawtooth', 0.12, 0.07, 1975);
    this.playNoise({ freq: 2600, q: 1.8, dur: 0.11, vol: 0.13, delay: 0.03 });
  }

  // 危险警报：短促清亮双叮
  playThreatAlert() {
    this.playTone(880, 0.08, 'triangle', 0.12, 0);
    this.playTone(698.46, 0.11, 'triangle', 0.12, 0.09);
  }

  // Boss 蓄力发动大招
  playBossPower() {
    this.playTone(220, 0.22, 'sawtooth', 0.13, 0, 130);
    this.playTone(311, 0.24, 'triangle', 0.12, 0.12, 185);
    this.playNoise({ freq: 650, q: 1.5, dur: 0.2, vol: 0.16, delay: 0.08 });
  }

  // 提示 / 悔棋 / 报错
  playHint() {
    this.playTone(523.25, 0.1, 'sine', 0.13, 0);
    this.playTone(659.25, 0.12, 'sine', 0.13, 0.07);
    this.playTone(783.99, 0.18, 'sine', 0.14, 0.14);
  }

  playUndo() {
    this.playTone(540, 0.06, 'triangle', 0.1, 0, 390);
    this.playTone(410, 0.07, 'triangle', 0.09, 0.055, 300);
  }

  playWrong() {
    this.playTone(240, 0.1, 'sawtooth', 0.07, 0, 185);
    this.playTone(180, 0.14, 'sawtooth', 0.06, 0.09, 145);
  }

  // 胜利号角
  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this.playTone(f, idx === notes.length - 1 ? 0.42 : 0.12, 'triangle', 0.16, idx * 0.08);
    });
  }
}

export const sound = new GomokuAudioSystem();
