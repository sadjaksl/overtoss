/**
 * 叠抛 OVERTOSS — 全平台移动端增强版 Web Audio 合成声音引擎
 * 针对 iOS Safari / 微信内置浏览器 / Android 优化：
 * 1) 在 touchstart / touchend / click / WeixinJSBridgeReady 中持续解锁直至 running
 * 2) 启用 navigator.audioSession = 'playback' 并配合极短静音 WAV 激活媒体声道（突破 iPhone 静音拨片）
 * 3) 主压缩器 + 温暖泛音配音，确保手机外放清脆悦耳、不破音
 */

import { KENDAMA_MAP } from './palette.js';

// 极短有效 PCM 静音 WAV（8kHz 8-bit mono，用于在 iOS/微信中把音频会话切换到媒体播放通道）
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.unlocked = false;
    this._silentAudio = null;
    this._sessionPrimed = false;
  }

  _primeMediaSession() {
    if (this._sessionPrimed || typeof window === 'undefined') return;

    // iOS 17+ Safari AudioSession API：让 Web Audio 走媒体通道，不被侧边静音开关屏蔽
    try {
      if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // 忽略不支持 audioSession 的浏览器
    }

    // 兼容旧版 iOS / 微信 WKWebView：在用户手势中播一段极短静音 <audio>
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

  _ensureContext() {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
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
      this.masterGain.gain.setValueAtTime(0.92, this.ctx.currentTime);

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

  /**
   * 应在 touchend / click / touchstart / WeixinJSBridgeReady 内同步调用
   */
  unlock() {
    if (!this.enabled) return false;
    this._primeMediaSession();
    const ctx = this._ensureContext();
    if (!ctx) return false;

    try {
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        ctx.resume().catch(() => {});
      }
      // 播放 1 采样静音缓冲触发 Apple WebKit 底层音频硬件激活
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // 忽略
    }

    if (ctx.state === 'running') {
      this.unlocked = true;
    }
    return this.unlocked;
  }

  isRunning() {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      this.unlock();
    }
  }

  /**
   * 拿起 / 放回剑玉的清脆木球磕击声（增强手机外放清晰度）
   */
  playWoodClack(isPutDown = false) {
    const ctx = this._ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;

    // 主木腔敲击音
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    const base = isPutDown ? 560 : 760;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.44, now + 0.065);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isPutDown ? 980 : 1420, now);
    filter.Q.setValueAtTime(2.2, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.46, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    osc.start(now);
    osc.stop(now + 0.095);

    // 清脆高音木壳泛音点缀
    const ping = ctx.createOscillator();
    const pingGain = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(isPutDown ? 1120 : 1580, now);
    pingGain.gain.setValueAtTime(0.001, now);
    pingGain.gain.linearRampToValueAtTime(0.16, now + 0.003);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    ping.connect(pingGain);
    pingGain.connect(out);
    ping.start(now);
    ping.stop(now + 0.06);
  }

  /**
   * 甩抛起飞时的轻柔气流呼啸声
   */
  playTossWhoosh(energy = 0.6) {
    const ctx = this._ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const dur = 0.16 + energy * 0.08;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.65;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1080 + energy * 620, now + dur * 0.72);
    filter.Q.setValueAtTime(1.6, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2 + energy * 0.12, now + dur * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  /**
   * 落纸定影：低频柔印闷响 + 对应剑玉音高温暖马林巴（带二次泛音适配手机扬声器）
   */
  playStamp(colorId) {
    const ctx = this._ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;

    const k = KENDAMA_MAP[colorId];
    const freq = k ? k.noteFreq : 329.63;
    const now = ctx.currentTime;

    // 纸面柔压低频
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(190, now);
    thump.frequency.exponentialRampToValueAtTime(78, now + 0.085);
    thumpGain.gain.setValueAtTime(0.28, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    thump.connect(thumpGain);
    thumpGain.connect(out);
    thump.start(now);
    thump.stop(now + 0.11);

    // 主基音 + 柔和明亮泛音（让小尺寸手机扬声器轻松听清温暖木琴感）
    this._playMarimbaNote(ctx, out, freq, now, 0.30, 0.38);
    this._playMarimbaNote(ctx, out, freq * 2, now + 0.004, 0.11, 0.18, 'triangle');
  }

  /**
   * 叠印触发双音和弦与高八度微晶铃音
   */
  playOverlapChord(colorIdA, colorIdB) {
    const ctx = this._ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;

    const kA = KENDAMA_MAP[colorIdA];
    const kB = KENDAMA_MAP[colorIdB];
    const fA = kA ? kA.noteFreq : 329.63;
    const fB = kB ? kB.noteFreq : 440.0;
    const now = ctx.currentTime;

    this._playMarimbaNote(ctx, out, fA * 1.5, now + 0.015, 0.22, 0.48);
    this._playMarimbaNote(ctx, out, fB * 2.0, now + 0.065, 0.20, 0.56);
    this._playMarimbaNote(ctx, out, fB * 3.0, now + 0.095, 0.08, 0.32, 'triangle');
  }

  /**
   * 出票走纸与展厅完成铃音
   */
  playTicketPrint() {
    const ctx = this._ensureContext();
    const out = this._outNode();
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220 + i * 26, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.045);
    }

    this._playMarimbaNote(ctx, out, 523.25, now + 0.34, 0.24, 0.44);
    this._playMarimbaNote(ctx, out, 659.25, now + 0.42, 0.24, 0.50);
    this._playMarimbaNote(ctx, out, 783.99, now + 0.50, 0.26, 0.65);
  }

  _playMarimbaNote(ctx, out, freq, startTime, volume, duration, type = 'sine') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}
