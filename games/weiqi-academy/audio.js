// 围棋小博士 (weiqi-academy) - Web Audio API 围棋落子音效与中文语音播报
import { VOICE_MAP, VOICE_SCRIPTS } from './voice-map.js';

const SCRIPT_BY_KEY = Object.fromEntries(VOICE_SCRIPTS.map((item) => [item.key, item.text]));

class WeiqiAudioSystem {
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
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = 1.03;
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
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoise({ freq = 2400, freqEnd = 900, q = 1.8, dur = 0.04, vol = 0.16, type = 'bandpass', delay = 0 }) {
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
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, freqEnd), t + dur);
    }
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /**
   * 清脆云子敲击榧木棋盘声（短促陶瓷脆响 + 温润木腔共鸣）
   */
  playStoneSnap() {
    const jitter = 0.94 + Math.random() * 0.12;
    this.playNoise({
      freq: 2900 * jitter,
      freqEnd: 1150 * jitter,
      q: 2.2,
      dur: 0.032,
      vol: 0.22,
      type: 'bandpass',
    });
    this.playTone(460 * jitter, 0.055, 'triangle', 0.18, 0, 175 * jitter);
    this.playTone(1240 * jitter, 0.028, 'sine', 0.09, 0.002, 780 * jitter);
  }

  /**
   * 提子入钵的清脆连响（根据提子颗数播放多声错落石子声 + 欢快上扬和弦）
   */
  playCapture(count = 1) {
    const clacks = Math.min(Math.max(1, count), 6);
    for (let i = 0; i < clacks; i++) {
      const d = 0.05 + i * 0.048;
      const pitch = 1 + i * 0.07;
      this.playNoise({
        freq: 3600 * pitch,
        freqEnd: 1800,
        q: 3.0,
        dur: 0.028,
        vol: 0.16,
        type: 'bandpass',
        delay: d,
      });
      this.playTone(980 * pitch, 0.05, 'sine', 0.1, d, 680 * pitch);
    }
    this.playTone(587.33, 0.11, 'triangle', 0.11, 0.08);
    this.playTone(880, 0.16, 'triangle', 0.12, 0.15);
  }

  /**
   * 叫吃提示清亮叮咚音
   */
  playAtari() {
    this.playTone(880, 0.09, 'sine', 0.13, 0.04);
    this.playTone(1174.66, 0.14, 'sine', 0.14, 0.12);
  }

  /**
   * 虚着（停一手）木鱼轻叩声
   */
  playPass() {
    this.playTone(520, 0.08, 'triangle', 0.12, 0, 420);
    this.playTone(392, 0.12, 'sine', 0.1, 0.07, 330);
  }

  /**
   * 提示轻铃
   */
  playHint() {
    this.playTone(659.25, 0.1, 'sine', 0.12, 0);
    this.playTone(987.77, 0.16, 'sine', 0.13, 0.08);
  }

  /**
   * 禁着点 / 错误走法轻柔提醒音
   */
  playWrong() {
    this.playTone(230, 0.12, 'sawtooth', 0.075, 0, 195);
    this.playTone(170, 0.17, 'sawtooth', 0.075, 0.1, 145);
  }

  /**
   * 胜利五声调式欢呼旋律（宫商角徵羽清亮上扬）
   */
  playWin() {
    const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === notes.length - 1 ? 0.42 : 0.14, 'triangle', 0.16, i * 0.085);
    });
  }
}

export const sound = new WeiqiAudioSystem();
