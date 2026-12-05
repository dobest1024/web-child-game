// 杠杆与滑轮实验室 (lever-pulley-lab) - Web Audio API 机械音效与中文语音播报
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
      // 忽略浏览器不支持语音合成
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
      u.volume = 0.92;
      window.speechSynthesis.speak(u);
    } catch {
      // 忽略朗读异常
    }
  }

  speak(key, fallbackText = '') {
    if (this.muted) return;
    const text = fallbackText || (key ? SCRIPT_BY_KEY[key] || '' : '');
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
        // 回退至浏览器 speechSynthesis
      }
    }
    if (text) this.speakFallback(text);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopVoice();
    return this.muted;
  }

  playTone(freq, dur = 0.12, type = 'sine', vol = 0.14, delay = 0, slideTo = null) {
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

  playFilteredNoise({ freq = 900, freqEnd = null, q = 3, dur = 0.18, vol = 0.1, type = 'bandpass', delay = 0 }) {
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
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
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
    this.playTone(640, 0.045, 'triangle', 0.1);
  }

  playWoodCreak(tiltSign = 1) {
    // 木质跷跷板倾斜吱呀声
    const base = tiltSign >= 0 ? 190 : 230;
    const end = tiltSign >= 0 ? 135 : 165;
    this.playTone(base, 0.18, 'triangle', 0.08, 0, end);
    this.playFilteredNoise({
      freq: 520,
      freqEnd: 310,
      q: 4.5,
      dur: 0.16,
      vol: 0.06,
      type: 'bandpass',
    });
  }

  playWeightClink(massN = 4) {
    // 金属钩码挂上清脆叮当声（越重音色略沉稳）
    const base = Math.max(760, 1480 - massN * 48);
    this.playTone(base, 0.13, 'sine', 0.14, 0);
    this.playTone(base * 1.5, 0.16, 'triangle', 0.09, 0.025);
  }

  playWeightRemove() {
    // 取下钩码的轻巧嗒声
    this.playTone(520, 0.07, 'triangle', 0.1, 0, 320);
  }

  playFulcrumSlide() {
    // 移动三角形木支点的咔嗒卡位声
    this.playTone(340, 0.06, 'triangle', 0.12, 0, 460);
    this.playFilteredNoise({ freq: 880, freqEnd: 520, q: 2.5, dur: 0.06, vol: 0.05 });
  }

  playBalanceChime() {
    // 杠杆完美水平平衡的清亮和弦铃声
    this.playTone(587.33, 0.16, 'sine', 0.14, 0);
    this.playTone(739.99, 0.18, 'sine', 0.14, 0.07);
    this.playTone(880, 0.28, 'triangle', 0.16, 0.14);
  }

  playPulleyRatchet(segments = 2) {
    // 滑轮卡齿切换清脆棘轮声
    const clicks = Math.min(4, Math.max(1, segments));
    for (let i = 0; i < clicks; i++) {
      this.playTone(720 + i * 110, 0.045, 'square', 0.045, i * 0.04);
      this.playTone(980 + i * 90, 0.04, 'triangle', 0.07, i * 0.04);
    }
  }

  playRopeHoist(progress = 0.5) {
    // 麻绳拉动上升的轻快棘轮与绷绳声
    const freq = 360 + Math.max(0, Math.min(1, progress)) * 320;
    this.playTone(freq, 0.06, 'triangle', 0.07, 0, freq + 55);
    this.playFilteredNoise({ freq: 1100, freqEnd: 1400, q: 2, dur: 0.055, vol: 0.035 });
  }

  playOverloadBuzz() {
    // 弹簧测力计超量程告警嗡鸣
    this.playTone(195, 0.12, 'sawtooth', 0.09, 0, 150);
    this.playTone(170, 0.16, 'sawtooth', 0.09, 0.11, 130);
  }

  playHint() {
    this.playTone(587.33, 0.12, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.09);
  }

  playWrong() {
    this.playTone(235, 0.13, 'sawtooth', 0.085, 0);
    this.playTone(175, 0.2, 'sawtooth', 0.085, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 3 ? 0.42 : 0.16, 'triangle', 0.18, i * 0.09);
    });
  }
}

export const sound = new MechanicsAudioSystem();
