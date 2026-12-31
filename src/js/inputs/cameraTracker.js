/**
 * 叠抛 OVERTOSS — 直观可视化摄像头追球引擎（双栖稳定版）
 * 1) 追动态（默认）：零门槛，对着镜头抬手或抛任意小物冲过「虚线起抛线」即刻发射！内置手持防抖过滤
 * 2) 追球色：点按画面中的实体剑玉球即可锁定球色，同样支持过线发射与快抛脉冲双触发
 * 3) 叠加高清 HUD：实时追踪光标、轨迹拖尾、起抛虚线区与触发闪光反馈，支持隐藏预览窗后继续后台追踪
 */

import { KENDAMA_MAP } from '../palette.js';

export const LAUNCH_LINE_Y = 0.50; // 画面正中 50% 处为直观起抛线，上下留足空间精准区分轻/重抛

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
 * 纯函数触发判定器（抽离以便 Node 单元测试验证过线触发、快抛脉冲与全画幅力度分级）
 */
export function evaluateCameraTrigger({
  prevY,
  currY,
  vy,
  wasBelowLine,
  belowAgeMs,
  risingFrames,
  peakVy,
  cooldownPassed
}) {
  if (!cooldownPassed) return { fired: false, forceNorm: 0, energy: 0, reason: null };

  const computeForce = (upSpeed) => {
    // 慢抬手/轻抛 (|v| ≈ 0.16) -> forceNorm ≈ 0.04（画布中下部）
    // 中速抛起 (|v| ≈ 0.80) -> forceNorm ≈ 0.50（画布正中）
    // 快速大力上抛 (|v| >= 1.52) -> forceNorm = 1.0（画布顶部）
    const raw = (upSpeed - 0.12) / 1.38;
    const clamped = Math.max(0, Math.min(1, raw));
    return Math.pow(clamped, 0.86);
  };

  // 方式 A：直观过线触发（支持极轻缓抬手过线落画布下方，也支持高速抛球直达画布上方）
  const crossedUp = wasBelowLine && belowAgeMs <= 950 && prevY > LAUNCH_LINE_Y - 0.02 && currY <= LAUNCH_LINE_Y;
  if (crossedUp && vy < -0.10) {
    const upSpeed = Math.max(Math.abs(vy), Math.abs(peakVy || 0) * 0.92);
    const forceNorm = computeForce(upSpeed);
    const energy = 0.42 + forceNorm * 0.54;
    return { fired: true, forceNorm, energy, reason: 'cross-line' };
  }

  // 方式 B：快速上抛脉冲（即便起始位置已在画面偏上方，快速向上抛也能触发）
  if (risingFrames >= 2 && peakVy < -0.52 && vy > peakVy * 0.45) {
    const forceNorm = computeForce(Math.abs(peakVy));
    const energy = 0.42 + forceNorm * 0.54;
    return { fired: true, forceNorm, energy, reason: 'fast-impulse' };
  }

  return { fired: false, forceNorm: 0, energy: 0, reason: null };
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
    this.risingPeakVy = 0;
    this.risingVx = 0;
    this.risingFrames = 0;
    this.cooldownUntil = 0;
    this.lastBelowTime = 0;
    this.wasBelowLine = false;
    this.lastDetectedPos = null;
    this.trail = [];
    this.flashUntil = 0;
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
    this.trail = [];
    this.onStatus(
      this.mode === 'color'
        ? '追球色：点球取色 · 轻抛落下方、快抛落上方、左右位置控落点'
        : '追动态：轻抬手落下方 · 快上抛落上方 · 左右位置控落点'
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
    this.onStatus('已锁定球色！把球从虚线下方往上抛即可发射');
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

    // 若授权等待期间已切换到其他模式，立即释放刚拿到的视频流防止泄漏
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
    this.lastFrameTime = performance.now();
    this.onStatus(
      this.mode === 'color'
        ? '追球色就绪：点球取色 · 轻抛落下方、快抛落上方'
        : '追动态就绪：轻抬手落下方 · 快抛落上方 · 左右随手瞄准'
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
    this.trail = [];
    this.onActivity(0);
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
      // 整屏抖动（手机本身晃动）：忽略触发避免误判或质心拉偏
      this.risingFrames = 0;
      this.risingPeakVy = 0;
      if (now > this.shakeNoticeUntil) {
        this.shakeNoticeUntil = now + 1500;
        this.onStatus('画面微晃，稳住手机再抬手/抛球过线会更准');
      }
      this.onActivity(0.12);
      this._drawOverlay(mirror, now);
      return;
    }

    if (detected) {
      const nx = mirror ? 1 - detected.nx : detected.nx;
      const ny = detected.ny;

      if (this.smoothX == null) {
        this.smoothX = nx;
        this.smoothY = ny;
      } else {
        const prevX = this.smoothX;
        const prevY = this.smoothY;
        const alpha = 0.52;
        this.smoothX += (nx - this.smoothX) * alpha;
        this.smoothY += (ny - this.smoothY) * alpha;

        const vx = (this.smoothX - prevX) / dt;
        const vy = (this.smoothY - prevY) / dt; // 向上为负

        if (this.smoothY > LAUNCH_LINE_Y + 0.03) {
          this.wasBelowLine = true;
          this.lastBelowTime = now;
        }

        if (vy < -0.35) {
          this.risingFrames += 1;
          this.risingPeakVy = Math.min(this.risingPeakVy, vy);
          this.risingVx = this.risingVx * 0.55 + vx * 0.45;
        } else if (vy > 0.25) {
          this.risingFrames = 0;
          this.risingPeakVy = 0;
        }

        // 实时高度/速度进度反馈
        const proximity = Math.max(0, Math.min(1, (0.85 - this.smoothY) / 0.55));
        this.onActivity(Math.max(proximity * 0.85, Math.min(1, Math.abs(Math.min(0, vy)) / 1.4)));

        const result = evaluateCameraTrigger({
          prevY,
          currY: this.smoothY,
          vy,
          wasBelowLine: this.wasBelowLine,
          belowAgeMs: now - this.lastBelowTime,
          risingFrames: this.risingFrames,
          peakVy: this.risingPeakVy,
          cooldownPassed: now >= this.cooldownUntil
        });

        if (result.fired) {
          this.cooldownUntil = now + 560;
          this.flashUntil = now + 380;
          this.wasBelowLine = false;
          this.risingFrames = 0;
          const fireVx = this.risingVx;
          this.risingPeakVy = 0;
          this.risingVx = 0;

          this.onToss({
            normX: this.smoothX,
            normY: this.smoothY,
            vx: fireVx,
            vy: -result.forceNorm,
            forceNorm: result.forceNorm,
            energy: result.energy
          });
        }
      }

      this.lastDetectedPos = { nx: this.smoothX, ny: this.smoothY, weight: detected.weight };
      this.trail.push({ nx: this.smoothX, ny: this.smoothY, t: now });
      if (this.trail.length > 10) this.trail.shift();
    } else {
      this.risingFrames = 0;
      this.risingPeakVy = 0;
      this.lastDetectedPos = null;
      this.onActivity(0);
      if (this.trail.length > 0 && now - this.trail[this.trail.length - 1].t > 260) {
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
          // 轻微偏向画面中上/挥手前沿区域，让抬手过线更跟手
          const w = diff;
          sumX += x * w;
          sumY += y * w;
          sumW += w;
        }
      }
    }

    this.prevGray = gray;

    // 手持防抖：如果超过 46% 的画面同时大幅变动，多半是手机自身在剧烈晃动
    if (sampledPixels > 0 && changedPixels / sampledPixels > 0.46) {
      return { cameraShake: true };
    }

    if (sumW < 1350) return null;
    return {
      nx: (sumX / sumW) / this.procW,
      ny: (sumY / sumW) / this.procH,
      weight: Math.min(1, sumW / 15000)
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

    // 1. 顶部“发射触发区”轻柔和底光
    ctx.save();
    ctx.fillStyle = isFlashing ? 'rgba(242, 142, 112, 0.34)' : 'rgba(242, 142, 112, 0.12)';
    ctx.fillRect(0, 0, w, lineY);

    // 2. 醒目水平虚线起抛线
    ctx.strokeStyle = isFlashing ? '#FFD36B' : 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = isFlashing ? 3 : 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(6, lineY);
    ctx.lineTo(w - 6, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. 线旁简明提示文字（在迷你小窗与展开窗下都清晰易读）
    ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    const labelText = isFlashing ? '✨ 已发射叠印!' : '↑ 挥手 / 抛球过线发射';
    ctx.fillStyle = 'rgba(26, 22, 20, 0.58)';
    const pillW = Math.min(w - 16, 158);
    const px = (w - pillW) / 2;
    const py = Math.max(6, lineY - 24);
    const ph = 19;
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
    ctx.fillText(labelText, w / 2, py + 13);

    // 4. 实时追踪拖尾与高亮圆点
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

    if (this.lastDetectedPos) {
      const x = this.lastDetectedPos.nx * w;
      const y = this.lastDetectedPos.ny * h;
      const r = 11 + this.lastDetectedPos.weight * 10;

      ctx.strokeStyle = this.mode === 'color' ? this.targetHex : '#F28E70';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 点按取色反馈光圈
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
