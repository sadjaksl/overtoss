/**
 * 叠抛 OVERTOSS — 直观可视化摄像头追球引擎（下端 1/5 起抛线 + 最高点 1:1 全画布映射版）
 * 1) 阈值起抛线位于镜头下端五分之一（80% 高度处），上方整整 80% 空间作为精准指挥区
 * 2) 物体或手从底线下方越过 80% 起抛线后，实时追踪其到达的最高点 (apexX, apexY)：
 *    刚过线即回落 -> 落画布底部；抛到镜头中部 -> 落画布正中；抛到镜头顶部 -> 直达画布顶部；左右 1:1 随动
 * 3) 同时支持「挥手/追动态（内置手持防抖）」与「点球追色（HSV 选色）」双模式与前后摄切换
 */

import { KENDAMA_MAP } from '../palette.js';

export const LAUNCH_LINE_Y = 0.80; // 镜头下端五分之一（80% 高度处）为起抛阈值线

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hueDiff(h1, h2) {
  const diff = Math.abs(h1 - h2);
  return Math.min(diff, 360 - diff);
}

/**
 * 将镜头追踪区（0.08 ~ 0.78）内到达的最高点纵坐标 apexY 线性 1:1 映射为 forceNorm ∈ [0, 1]：
 * - apexY ≈ 0.75（刚越过下端 1/5 线就回落）-> forceNorm ≈ 0.04（画布最下方）
 * - apexY ≈ 0.43（抛到镜头正中）-> forceNorm ≈ 0.50（画布正中央）
 * - apexY <= 0.08（抛到镜头最顶端）-> forceNorm = 1.00（画布最上方）
 */
export function mapApexYToForceNorm(apexY) {
  if (!Number.isFinite(apexY)) return 0.5;
  const topBound = 0.08;
  const bottomBound = LAUNCH_LINE_Y - 0.02; // 0.78
  const raw = (bottomBound - apexY) / (bottomBound - topBound);
  return Math.max(0, Math.min(1, raw));
}

/**
 * 纯函数顶点落点判定器（供实时循环与 Node 单元测试共同使用）：
 * 给定飞行态（越过 80% 线后的最高点记录）与当前帧状态，判断是否到达最高点并应发射
 */
export function evaluateCameraApex({
  flight,
  currY,
  vy,
  now,
  cooldownPassed
}) {
  if (!cooldownPassed || !flight) {
    return { fired: false, forceNorm: 0, energy: 0, reason: null };
  }

  const minClimbReached = flight.apexY <= LAUNCH_LINE_Y - 0.025;
  if (!minClimbReached) {
    return { fired: false, forceNorm: 0, energy: 0, reason: null };
  }

  const elapsed = now - flight.startAt;
  const sinceApex = now - flight.apexAt;

  let reason = null;
  if (flight.apexY <= 0.09) {
    reason = 'top-edge';
  } else if (vy > 0.08 || currY > flight.apexY + 0.032) {
    reason = 'apex-turn';
  } else if (sinceApex >= 165 && vy > -0.06) {
    reason = 'apex-hover';
  } else if (elapsed >= 720) {
    reason = 'apex-timeout';
  }

  if (!reason) {
    return { fired: false, forceNorm: 0, energy: 0, reason: null };
  }

  const forceNorm = mapApexYToForceNorm(flight.apexY);
  const energy = 0.42 + forceNorm * 0.54;
  return {
    fired: true,
    forceNorm,
    energy,
    apexX: flight.apexX,
    apexY: flight.apexY,
    reason
  };
}

export class CameraTracker {
  constructor({ videoEl, overlayCanvas, onToss, onStatus, onActivity }) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.onToss = onToss || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onActivity = onActivity || (() => {});

    this.procW = 120;
    this.procH = 90;
    this.procCanvas = document.createElement('canvas');
    this.procCanvas.width = this.procW;
    this.procCanvas.height = this.procH;
    this.procCtx = this.procCanvas.getContext('2d', { willReadFrequently: true });

    this.active = false;
    this.stream = null;
    this.rafId = null;
    this._sessionToken = 0;
    this.facingMode = 'user'; // 'user' | 'environment'
    this.mode = 'motion'; // 'motion' | 'color'
    this.targetHsv = { h: 14, s: 0.54, v: 0.95 };
    this.targetHex = '#F28E70';

    this.prevGray = null;
    this.smoothX = null;
    this.smoothY = null;
    this.lastFrameTime = 0;
    this.risingFrames = 0;
    this.cooldownUntil = 0;
    this.lastBelowTime = 0;
    this.wasBelowLine = false;
    this.flight = null; // { startAt, apexX, apexY, apexAt }
    this.lostFrames = 0;
    this.lastDetectedPos = null;
    this.trail = [];
    this.flashUntil = 0;
    this.lastFiredApex = null;
    this.tapRipple = null;
    this.shakeNoticeUntil = 0;
  }

  setMode(mode) {
    this.mode = mode === 'color' ? 'color' : 'motion';
    this.prevGray = null;
    this.smoothX = null;
    this.smoothY = null;
    this.risingFrames = 0;
    this.wasBelowLine = false;
    this.flight = null;
    this.lostFrames = 0;
    this.trail = [];
    this.onStatus(
      this.mode === 'color'
        ? '追球色：点球取色 · 越过底线后抛到镜头哪一高度就落画布哪'
        : '追动态：从底部虚线往上抬手或抛球，最高点即画布落点'
    );
  }

  syncKendamaColor(colorId) {
    const k = KENDAMA_MAP[colorId];
    if (!k) return;
    this.targetHsv = { ...k.hsvTarget };
    this.targetHex = k.hex;
  }

  /**
   * 点按摄像头画面取样目标球色（自动处理前置镜像 + 显示取色光圈反馈）
   */
  sampleColorAt(normX, normY) {
    if (!this.active || !this.videoEl || this.videoEl.readyState < 2) return null;
    const mirror = this.facingMode === 'user';
    const px = Math.floor((mirror ? 1 - normX : normX) * (this.procW - 1));
    const py = Math.floor(normY * (this.procH - 1));

    this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
    const radius = 3;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const startX = Math.max(0, px - radius);
    const startY = Math.max(0, py - radius);
    const data = this.procCtx.getImageData(
      startX,
      startY,
      Math.min(this.procW - startX, radius * 2 + 1),
      Math.min(this.procH - startY, radius * 2 + 1)
    ).data;

    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count++;
    }
    if (!count) return null;

    const r = Math.round(rSum / count);
    const g = Math.round(gSum / count);
    const b = Math.round(bSum / count);
    this.targetHsv = rgbToHsv(r, g, b);
    this.targetHex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    this.mode = 'color';
    this.tapRipple = { nx: normX, ny: normY, hex: this.targetHex, until: performance.now() + 750 };
    this.onStatus('已锁定球色！从底部虚线往上抛，最高点就是画布落点');
    return this.targetHex;
  }

  async start(facingMode = this.facingMode) {
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      const msg = '摄像头需要 HTTPS 安全链接（请通过在线 HTTPS 网址打开）';
      this.onStatus(msg, true);
      throw new Error(msg);
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = '当前浏览器不支持摄像头接口，请使用手机系统浏览器或微信打开';
      this.onStatus(msg, true);
      throw new Error(msg);
    }

    this.stop();
    const token = ++this._sessionToken;
    this.facingMode = facingMode;

    let acquiredStream = null;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: this.facingMode },
          width: { ideal: 480 },
          height: { ideal: 360 }
        }
      });
    } catch {
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } catch (fallbackErr) {
        if (token !== this._sessionToken) return;
        const msg = fallbackErr.name === 'NotAllowedError'
          ? '未获得摄像头权限，请在浏览器设置中允许访问摄像头'
          : '未能启动摄像头，请检查设备是否被占用';
        this.onStatus(msg, true);
        throw new Error(msg);
      }
    }

    if (token !== this._sessionToken) {
      if (acquiredStream) {
        for (const track of acquiredStream.getTracks()) track.stop();
      }
      return;
    }

    this.stream = acquiredStream;
    this.videoEl.srcObject = this.stream;
    this.videoEl.playsInline = true;
    this.videoEl.muted = true;
    await this.videoEl.play();

    if (token !== this._sessionToken) {
      this.stop();
      return;
    }

    this.active = true;
    this.prevGray = null;
    this.smoothX = null;
    this.smoothY = null;
    this.trail = [];
    this.wasBelowLine = false;
    this.flight = null;
    this.lostFrames = 0;
    this.lastFrameTime = performance.now();
    this.onStatus(
      this.mode === 'color'
        ? '追球色就绪：从底部虚线往上抛，最高点即画布落点'
        : '追动态就绪：越过底部虚线，抬/抛到多高就落画布多高'
    );

    this._loop();
  }

  async toggleFacingMode() {
    const next = this.facingMode === 'user' ? 'environment' : 'user';
    if (this.active) {
      await this.start(next);
    } else {
      this.facingMode = next;
    }
    return this.facingMode;
  }

  stop() {
    this._sessionToken += 1;
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.prevGray = null;
    this.lastDetectedPos = null;
    this.flight = null;
    this.lostFrames = 0;
    this.trail = [];
    this.onActivity(0);
  }

  _fireFromApex(apexX, apexY, now) {
    const forceNorm = mapApexYToForceNorm(apexY);
    const energy = 0.42 + forceNorm * 0.54;
    this.cooldownUntil = now + 560;
    this.flashUntil = now + 380;
    this.lastFiredApex = { nx: apexX, ny: apexY, until: now + 550 };
    this.flight = null;
    this.wasBelowLine = false;
    this.risingFrames = 0;
    this.lostFrames = 0;

    this.onToss({
      normX: apexX,
      normY: apexY,
      vx: 0,
      vy: -forceNorm,
      forceNorm,
      energy
    });
  }

  _loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    if (!this.videoEl || this.videoEl.readyState < 2) return;

    const now = performance.now();
    const dt = Math.max(0.016, Math.min(0.1, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
    const frame = this.procCtx.getImageData(0, 0, this.procW, this.procH);
    const detected = this.mode === 'color'
      ? this._detectColorCentroid(frame.data)
      : this._detectMotionCentroid(frame.data);

    const mirror = this.facingMode === 'user';

    if (detected && detected.cameraShake) {
      this.risingFrames = 0;
      if (now > this.shakeNoticeUntil) {
        this.shakeNoticeUntil = now + 1500;
        this.onStatus('画面微晃，稳住手机再抬手/抛球会更准');
      }
      this.onActivity(0.1);
      this._drawOverlay(mirror, now);
      return;
    }

    if (detected) {
      this.lostFrames = 0;
      const nx = mirror ? 1 - detected.nx : detected.nx;
      const ny = detected.ny;

      if (this.smoothX == null) {
        this.smoothX = nx;
        this.smoothY = ny;
        if (ny > LAUNCH_LINE_Y - 0.02) {
          this.wasBelowLine = true;
          this.lastBelowTime = now;
        }
      } else {
        const prevY = this.smoothY;
        const alpha = 0.56;
        this.smoothX += (nx - this.smoothX) * alpha;
        this.smoothY += (ny - this.smoothY) * alpha;

        const vy = (this.smoothY - prevY) / dt; // 向上为负

        if (this.smoothY >= LAUNCH_LINE_Y - 0.015) {
          this.wasBelowLine = true;
          this.lastBelowTime = now;
        }

        if (vy < -0.18) {
          this.risingFrames += 1;
        } else if (vy > 0.14) {
          this.risingFrames = 0;
        }

        // 实时高度进度条：越往上抛进度条越满，与画布落点高度一一对应
        this.onActivity(this.smoothY <= LAUNCH_LINE_Y ? mapApexYToForceNorm(this.smoothY) : 0.04);

        const cooldownPassed = now >= this.cooldownUntil;

        // 1. 尚未进入追踪飞行态时，检测是否从底部 80% 线越线上抛（或在上方重新发起明显上抛）
        if (!this.flight && cooldownPassed) {
          const crossedFromBottom =
            this.wasBelowLine &&
            now - this.lastBelowTime <= 1300 &&
            prevY > LAUNCH_LINE_Y - 0.03 &&
            this.smoothY <= LAUNCH_LINE_Y &&
            vy < -0.06;

          const freshRiseAbove =
            this.risingFrames >= 2 &&
            this.smoothY < LAUNCH_LINE_Y - 0.03 &&
            vy < -0.26;

          if (crossedFromBottom || freshRiseAbove) {
            this.flight = {
              startAt: now,
              apexX: this.smoothX,
              apexY: this.smoothY,
              apexAt: now
            };
          }
        }

        // 2. 已进入追踪飞行态：持续更新到达的最高点，并在回落/停顿/触顶瞬间按最高点发射
        if (this.flight) {
          if (this.smoothY < this.flight.apexY) {
            this.flight.apexY = this.smoothY;
            this.flight.apexX = this.smoothX;
            this.flight.apexAt = now;
          } else if (this.smoothY <= this.flight.apexY + 0.025 && Math.abs(vy) < 0.25) {
            // 顶点附近水平微移同步跟手
            this.flight.apexX = this.flight.apexX * 0.65 + this.smoothX * 0.35;
          }

          const res = evaluateCameraApex({
            flight: this.flight,
            currY: this.smoothY,
            vy,
            now,
            cooldownPassed
          });

          if (res.fired) {
            this._fireFromApex(res.apexX, res.apexY, now);
          }
        }
      }

      this.lastDetectedPos = { nx: this.smoothX, ny: this.smoothY, weight: detected.weight };
      this.trail.push({ nx: this.smoothX, ny: this.smoothY, t: now });
      if (this.trail.length > 12) this.trail.shift();
    } else {
      // 目标消失（例如实体球用力抛出了镜头顶端，或手在目标高度瞬间停稳导致帧差归零）：
      // 若此时正处于越线后的上升追踪态，直接按已记录的最高点发射！
      this.risingFrames = 0;
      this.lastDetectedPos = null;
      this.lostFrames += 1;

      if (this.flight && this.lostFrames >= 2 && now >= this.cooldownUntil && this.flight.apexY <= LAUNCH_LINE_Y - 0.025) {
        this._fireFromApex(this.flight.apexX, this.flight.apexY, now);
      } else if (this.lostFrames >= 8) {
        this.flight = null;
      }

      this.onActivity(0);
      if (this.trail.length > 0 && now - this.trail[this.trail.length - 1].t > 280) {
        this.trail = [];
      }
    }

    this._drawOverlay(mirror, now);
  }

  _detectColorCentroid(data) {
    const { h: th, s: ts, v: tv } = this.targetHsv;
    const hTol = 28;
    const minSat = Math.max(0.16, ts * 0.42);
    const minVal = Math.max(0.20, tv * 0.38);

    let sumX = 0;
    let sumY = 0;
    let count = 0;

    for (let y = 0; y < this.procH; y += 2) {
      for (let x = 0; x < this.procW; x += 2) {
        const idx = (y * this.procW + x) * 4;
        const hsv = rgbToHsv(data[idx], data[idx + 1], data[idx + 2]);
        if (hsv.s >= minSat && hsv.v >= minVal && hueDiff(hsv.h, th) <= hTol) {
          sumX += x;
          sumY += y;
          count++;
        }
      }
    }

    if (count < 8) return null;
    return {
      nx: (sumX / count) / this.procW,
      ny: (sumY / count) / this.procH,
      weight: Math.min(1, count / 110)
    };
  }

  _detectMotionCentroid(data) {
    const total = this.procW * this.procH;
    const gray = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      gray[i] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    }

    if (!this.prevGray) {
      this.prevGray = gray;
      return null;
    }

    let sumX = 0;
    let sumY = 0;
    let sumW = 0;
    let changedPixels = 0;
    let sampledPixels = 0;

    for (let y = 2; y < this.procH - 2; y += 2) {
      for (let x = 2; x < this.procW - 2; x += 2) {
        sampledPixels += 1;
        const idx = y * this.procW + x;
        const diff = Math.abs(gray[idx] - this.prevGray[idx]);
        if (diff > 24) {
          changedPixels += 1;
          sumX += x * diff;
          sumY += y * diff;
          sumW += diff;
        }
      }
    }

    this.prevGray = gray;

    if (sampledPixels > 0 && changedPixels / sampledPixels > 0.46) {
      return { cameraShake: true };
    }

    if (sumW < 1200) return null;
    return {
      nx: (sumX / sumW) / this.procW,
      ny: (sumY / sumW) / this.procH,
      weight: Math.min(1, sumW / 14000)
    };
  }

  _drawOverlay(mirror, now) {
    if (!this.overlayCanvas || !this.overlayCtx) return;
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.videoEl) {
      this.videoEl.style.transform = mirror ? 'scaleX(-1)' : 'none';
    }

    const lineY = Math.round(h * LAUNCH_LINE_Y);
    const isFlashing = now < this.flashUntil;

    ctx.save();

    // 1. 底部 1/5 待机起抛区轻柔暗底，突出上方整块 80% 指挥区
    ctx.fillStyle = 'rgba(20, 18, 16, 0.28)';
    ctx.fillRect(0, lineY, w, h - lineY);

    if (isFlashing) {
      ctx.fillStyle = 'rgba(242, 142, 112, 0.20)';
      ctx.fillRect(0, 0, w, lineY);
    }

    // 2. 上方 80% 指挥区内的淡淡上/中/下参考分界线，辅助一眼瞄准画布高/中/低
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    const band1 = Math.round(h * 0.28);
    const band2 = Math.round(h * 0.54);
    ctx.beginPath();
    ctx.moveTo(8, band1);
    ctx.lineTo(w - 8, band1);
    ctx.moveTo(8, band2);
    ctx.lineTo(w - 8, band2);
    ctx.stroke();

    // 3. 镜头下端五分之一（80%）醒目起抛阈值线
    ctx.strokeStyle = isFlashing ? '#FFD36B' : 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = isFlashing ? 3 : 2.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(6, lineY);
    ctx.lineTo(w - 6, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. 底线提示胶囊（位于虚线上方紧贴，不遮挡中上部指挥区）
    ctx.font = '600 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    const labelText = isFlashing ? '✨ 已按最高点落印!' : '↑ 越过底线 · 最高点即落点';
    ctx.fillStyle = 'rgba(26, 22, 20, 0.62)';
    const pillW = Math.min(w - 16, 166);
    const px = (w - pillW) / 2;
    const py = Math.max(6, lineY - 23);
    const ph = 18;
    const pr = 9;
    ctx.beginPath();
    ctx.moveTo(px + pr, py);
    ctx.lineTo(px + pillW - pr, py);
    ctx.quadraticCurveTo(px + pillW, py, px + pillW, py + pr);
    ctx.lineTo(px + pillW, py + ph - pr);
    ctx.quadraticCurveTo(px + pillW, py + ph, px + pillW - pr, py + ph);
    ctx.lineTo(px + pr, py + ph);
    ctx.quadraticCurveTo(px, py + ph, px, py + ph - pr);
    ctx.lineTo(px, py + pr);
    ctx.quadraticCurveTo(px, py, px + pr, py);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = isFlashing ? '#FFE8A3' : '#FFFFFF';
    ctx.fillText(labelText, w / 2, py + 12.5);

    // 5. 实时追踪拖尾
    for (let i = 0; i < this.trail.length; i++) {
      const pt = this.trail[i];
      const ratio = (i + 1) / this.trail.length;
      ctx.fillStyle = this.mode === 'color' ? this.targetHex : '#F28E70';
      ctx.globalAlpha = ratio * 0.45;
      ctx.beginPath();
      ctx.arc(pt.nx * w, pt.ny * h, 3 + ratio * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. 追踪飞行态当前最高点瞄准准星
    if (this.flight) {
      const ax = this.flight.apexX * w;
      const ay = this.flight.apexY * h;
      ctx.strokeStyle = '#FFE8A3';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ax, ay, 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 7. 刚发射时的最高点扩散涟漪反馈
    if (this.lastFiredApex && now < this.lastFiredApex.until) {
      const remain = (this.lastFiredApex.until - now) / 550;
      const fx = this.lastFiredApex.nx * w;
      const fy = this.lastFiredApex.ny * h;
      ctx.strokeStyle = '#FFD36B';
      ctx.globalAlpha = remain;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(fx, fy, 8 + (1 - remain) * 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 8. 当前追踪质心点
    if (this.lastDetectedPos) {
      const x = this.lastDetectedPos.nx * w;
      const y = this.lastDetectedPos.ny * h;
      const r = 10 + this.lastDetectedPos.weight * 9;

      ctx.strokeStyle = this.mode === 'color' ? this.targetHex : '#F28E70';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. 点按取色反馈光圈
    if (this.tapRipple && now < this.tapRipple.until) {
      const remain = (this.tapRipple.until - now) / 750;
      const rx = this.tapRipple.nx * w;
      const ry = this.tapRipple.ny * h;
      ctx.strokeStyle = this.tapRipple.hex;
      ctx.globalAlpha = remain;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rx, ry, 8 + (1 - remain) * 20, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }
}
