// 自然拼读小火车 (phonics-train) - 双语神经网络语音播放与蒸汽火车音效引擎
import { VOICE_MAP, WORD_AUDIO_MAP } from './voice-map.js';

class PhonicsTrainAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEl = null;
    this.wordEl = null;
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

  stopAllMedia() {
    for (const el of [this.voiceEl, this.wordEl]) {
      if (el) {
        try {
          el.pause();
          el.currentTime = 0;
        } catch {
          // 忽略中断异常
        }
      }
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopAllMedia();
    return this.muted;
  }

  /**
   * 播放预生成的中文列车长引导语音 (zh-CN-XiaoyiNeural)
   */
  playVoice(key) {
    if (this.muted || !key) return;
    const src = VOICE_MAP[key];
    if (!src || typeof Audio === 'undefined') return;
    try {
      this.stopAllMedia();
      if (!this.voiceEl) this.voiceEl = new Audio();
      this.voiceEl.src = src;
      this.voiceEl.volume = 0.92;
      const p = this.voiceEl.play();
      if (p && p.catch) p.catch(() => {});
    } catch {
      // 忽略自动播放限制
    }
  }

  /**
   * 播放预生成的美式英语单词真人级神经网络发音 (en-US-AnaNeural)
   */
  playWord(word, delayMs = 0) {
    if (this.muted || !word) return false;
    const key = String(word).trim().toLowerCase();
    const src = WORD_AUDIO_MAP[key];
    if (!src || typeof Audio === 'undefined') return false;

    const trigger = () => {
      if (this.muted) return;
      try {
        if (this.voiceEl) {
          this.voiceEl.pause();
        }
        if (this.wordEl) {
          this.wordEl.pause();
          this.wordEl.currentTime = 0;
        } else {
          this.wordEl = new Audio();
        }
        this.wordEl.src = src;
        this.wordEl.volume = 1.0;
        const p = this.wordEl.play();
        if (p && p.catch) p.catch(() => {});
      } catch {
        // 忽略播放异常
      }
    };

    if (delayMs > 0) {
      setTimeout(trigger, delayMs);
    } else {
      trigger();
    }
    return true;
  }

  playTone(freq, dur = 0.12, type = 'triangle', vol = 0.15, delay = 0) {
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

  playSteamBurst(dur = 0.11, vol = 0.07, delay = 0, centerFreq = 1500) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      const env = Math.sin((Math.PI * i) / sampleCount);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerFreq;
    filter.Q.value = 1.1;
    const gain = this.ctx.createGain();
    const t = this.ctx.currentTime + delay;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
  }

  /** 放置车厢字母块时的木质轨道咔哒声 */
  playTileSnap() {
    this.playTone(460, 0.06, 'triangle', 0.15, 0);
    this.playTone(740, 0.08, 'sine', 0.14, 0.035);
  }

  /** 撤回字母块时的轻柔回落声 */
  playRemove() {
    this.playTone(540, 0.06, 'triangle', 0.12, 0);
    this.playTone(340, 0.08, 'triangle', 0.1, 0.035);
  }

  /** 点按单节车厢 / 推动滑音器时的彩色蒸汽喷烟音效 */
  playCarPuff(slot = 'onset') {
    if (this.muted) return;
    this.playSteamBurst(0.09, 0.055, 0, 1650);
    if (slot === 'onset') {
      this.playTone(523.25, 0.14, 'triangle', 0.16, 0);
    } else if (slot === 'nucleus') {
      this.playTone(659.25, 0.16, 'sine', 0.18, 0);
    } else if (slot === 'coda') {
      this.playTone(783.99, 0.15, 'triangle', 0.16, 0);
    } else if (slot === 'magicE') {
      this.playTone(880, 0.1, 'sine', 0.13, 0);
      this.playTone(1174.66, 0.12, 'sine', 0.13, 0.055);
      this.playTone(1567.98, 0.18, 'sine', 0.14, 0.11);
    }
  }

  /** 魔法静音 e 切换变身音效 */
  playMagicSparkle(isLong = true) {
    if (isLong) {
      this.playTone(659.25, 0.1, 'sine', 0.14, 0);
      this.playTone(880, 0.11, 'sine', 0.14, 0.06);
      this.playTone(1318.5, 0.22, 'triangle', 0.16, 0.12);
    } else {
      this.playTone(880, 0.09, 'triangle', 0.13, 0);
      this.playTone(523.25, 0.14, 'triangle', 0.13, 0.07);
    }
  }

  /** 车厢磁吸合体 + 双音木制小火车汽笛声 */
  playCoupleAndWhistle() {
    if (this.muted) return;
    // 咔嚓挂钩声
    this.playTone(320, 0.05, 'square', 0.07, 0);
    this.playTone(640, 0.07, 'triangle', 0.14, 0.03);
    // 蒸汽节奏声
    this.playSteamBurst(0.11, 0.06, 0.08, 1200);
    this.playSteamBurst(0.11, 0.06, 0.22, 1400);
    // 经典双音和弦汽笛 (F5 + A5)
    this.playTone(698.46, 0.24, 'triangle', 0.14, 0.09);
    this.playTone(880.0, 0.24, 'sine', 0.12, 0.09);
  }

  /** 车厢拼错时的温和漏气弹簧声 */
  playWrongPuff() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    this.playSteamBurst(0.16, 0.065, 0, 900);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(290, t);
    osc.frequency.exponentialRampToValueAtTime(165, t + 0.24);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.13, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  /** 摩天轮棘轮转动轻响 */
  playWheelTick() {
    this.playTone(780, 0.038, 'triangle', 0.1, 0);
  }

  /** 摩天轮转出真实英语单词的欢快奖励音 */
  playRealWordChime() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this.playTone(f, idx === 3 ? 0.26 : 0.11, 'triangle', 0.16, idx * 0.065);
    });
  }

  /** 摩天轮转出外星搞笑假词的飞碟啵啵音效 */
  playAlienBlip() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.09);
    osc.frequency.exponentialRampToValueAtTime(410, t + 0.18);
    osc.frequency.exponentialRampToValueAtTime(1120, t + 0.28);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  /** 整站通关欢呼钟琴 */
  playStationWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.playTone(f, i === 4 ? 0.42 : 0.15, 'triangle', 0.19, i * 0.08);
    });
  }
}

export const sound = new PhonicsTrainAudio();
