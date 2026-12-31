/**
 * 叠抛 OVERTOSS V2 — 治愈原木剑玉 & 风铃彩蛋全平台 Web Audio 引擎
 * 融合：
 * 1) demo 原汁原味音色：原木轻叩（拿剑玉）、纸风起抛、五声音阶马林巴双音落印、
 *    真实榉木「咔嗒」+ 风铃四连琶音彩蛋、热敏小票走纸声
 * 2) 全平台 iOS Safari / 微信内置浏览器强力解锁（audioSession='playback' + 静音 WAV + 主压缩器增益）
 */

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export class V2SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.enabled = true;
    this.unlocked = false;
    this._silentAudio = null;
    this._sessionPrimed = false;
    // 温暖治愈 C 大调五声音阶
    this.scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
    this.noteCursor = 0;
  }

  _primeMediaSession() {
    if (this._sessionPrimed || typeof window === 'undefined') return;
    try {
      if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // 忽略
    }

    try {
      if (!this._silentAudio && typeof Audio !== 'undefined') {
        const audio = new Audio(SILENT_WAV_DATA_URI);
        audio.setAttribute('playsinline', '');
        audio.setAttribute('webkit-playsinline', '');
        audio.muted = false;
        audio.volume = 0.01;
        this._silentAudio = audio;
      }
      if (this._silentAudio) {
        const p = this._silentAudio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            this._sessionPrimed = true;
          }).catch(() => {});
        }
      }
    } catch {
      // 静默容错
    }
  }

  ensureContext() {
    if (!this.enabled || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.95, this.ctx.currentTime);

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx.state === 'running') {
      this.unlocked = true;
    }
    return this.ctx;
  }

  _outNode() {
    return this.masterGain || (this.ctx ? this.ctx.destination : null);
  }

  unlock() {
    if (!this.enabled) return false;
    this._primeMediaSession();
    const ctx = this.ensureContext();
    if (!ctx) return false;

    try {
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        ctx.resume().catch(() => {});
      }
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // 忽略
    }
    if (ctx.state === 'running') this.unlocked = true;
    return this.unlocked;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.unlock();
    return this.enabled;
  }

  // 拿起 / 放下剑玉：温润的原木敲击声
  playPickup(slotIndex = 0) {
    const ctx = this.ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const baseFreq = 440 + slotIndex * 72;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq * 1.25, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.048);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // 抛球起手：柔和纸张/空气拂动声
  playToss() {
    const ctx = this.ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.16);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufferSize) * Math.PI);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(1420, now + 0.14);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    noise.start(now);
  }

  // 色块落印：温暖马林巴木琴音（发生重叠时带柔和双音和弦）
  playStamp(hasOverlap = false) {
    const ctx = this.ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;

    const freq1 = this.scale[this.noteCursor % this.scale.length];
    this.noteCursor += 1 + Math.floor(Math.random() * 2);

    this._playMarimbaNote(ctx, out, freq1, now, 0.28, 0.34);
    if (hasOverlap) {
      const freq2 = this.scale[(this.noteCursor + 1) % this.scale.length];
      this._playMarimbaNote(ctx, out, freq2, now + 0.045, 0.22, 0.42);
    }
  }

  // 稳稳接住剑玉 / 多人共振：清脆榉木「咔嗒」撞击 + 治愈风铃四连琶音
  playCatchEasterEgg() {
    const ctx = this.ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;

    this._playWoodClack(ctx, out, now, 920, 0.36);
    this._playWoodClack(ctx, out, now + 0.012, 1840, 0.22);

    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, idx) => {
      const t = now + 0.05 + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.17, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.65);

      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  // 热敏小票出纸声
  playReceiptPrint() {
    const ctx = this.ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;

    for (let i = 0; i < 8; i++) {
      const t = now + i * 0.062;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150 + (i % 2) * 35, t);
      gain.gain.setValueAtTime(0.055, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.054);
    }
    this._playMarimbaNote(ctx, out, 659.25, now + 0.54, 0.22, 0.36);
  }

  _playWoodClack(ctx, out, startTime, freq, volume) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.18, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, startTime + 0.032);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.068);

    osc.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + 0.075);
  }

  _playMarimbaNote(ctx, out, freq, startTime, volume, duration) {
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.22, startTime);
    overGain.gain.exponentialRampToValueAtTime(0.001, startTime + duration * 0.45);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(out);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.02);
    overtone.stop(startTime + duration + 0.02);
  }
}
