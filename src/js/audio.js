/**
 * 叠抛 OVERTOSS — 纯 Web Audio API 合成声音引擎（零外部音频资源依赖）
 * 木质剑玉轻磕、甩抛柔风、落印五声音阶马林巴、叠印双音和弦与出票走纸声
 */

import { KENDAMA_MAP } from './palette.js';

export class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureContext() {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._ensureContext();
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      this._ensureContext();
    }
  }

  /**
   * 拿起 / 放回剑玉的清脆木球磕击声
   */
  playWoodClack(isPutDown = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    const base = isPutDown ? 520 : 680;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.42, now + 0.055);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isPutDown ? 900 : 1250, now);
    filter.Q.setValueAtTime(2.6, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * 甩抛起飞时的轻柔气流呼啸声
   */
  playTossWhoosh(energy = 0.6) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.16 + energy * 0.08;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(860 + energy * 520, now + dur * 0.75);
    filter.Q.setValueAtTime(1.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08 + energy * 0.05, now + dur * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  /**
   * 落纸定影：低频柔印闷响 + 对应剑玉音高马林巴轻音
   */
  playStamp(colorId) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const k = KENDAMA_MAP[colorId];
    const freq = k ? k.noteFreq : 329.63;
    const now = ctx.currentTime;

    // 纸面柔压低频
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(150, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.08);
    thumpGain.gain.setValueAtTime(0.14, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.1);

    // 温柔音阶余韵
    this._playMarimbaNote(ctx, freq, now, 0.13, 0.34);
  }

  /**
   * 叠印触发双音和弦与高八度微晶铃音
   */
  playOverlapChord(colorIdA, colorIdB) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const kA = KENDAMA_MAP[colorIdA];
    const kB = KENDAMA_MAP[colorIdB];
    const fA = kA ? kA.noteFreq : 329.63;
    const fB = kB ? kB.noteFreq : 440.0;
    const now = ctx.currentTime;

    this._playMarimbaNote(ctx, fA * 1.5, now + 0.02, 0.09, 0.45);
    this._playMarimbaNote(ctx, fB * 2.0, now + 0.07, 0.08, 0.52);
  }

  /**
   * 出票走纸与展厅完成铃音
   */
  playTicketPrint() {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // 走纸细微齿轮质感
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(160 + i * 18, t);
      gain.gain.setValueAtTime(0.018, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.04);
    }

    // 温暖三和弦收尾
    this._playMarimbaNote(ctx, 523.25, now + 0.34, 0.11, 0.42);
    this._playMarimbaNote(ctx, 659.25, now + 0.42, 0.11, 0.48);
    this._playMarimbaNote(ctx, 783.99, now + 0.5, 0.12, 0.62);
  }

  _playMarimbaNote(ctx, freq, startTime, volume, duration) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}
