/**
 * 叠抛 OVERTOSS — 摄像头实时追球引擎
 * 支持：
 * 1) 选色追实球（HSV 色彩聚类，支持点按画面取色或自动匹配当前剑玉）
 * 2) 动态抛物追踪（帧差法，无需实体彩色剑玉，挥手/抛小物即可玩）
 * 3) 手机端前后摄一键切换（user / environment）
 */

import { KENDAMA_MAP } from '../palette.js';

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

export class CameraTracker {
  constructor({ videoEl, overlayCanvas, onToss, onStatus }) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.onToss = onToss || (() => {});
    this.onStatus = onStatus || (() => {});

    this.procW = 120;
    this.procH = 90;
    this.procCanvas = document.createElement('canvas');
    this.procCanvas.width = this.procW;
    this.procCanvas.height = this.procH;
    this.procCtx = this.procCanvas.getContext('2d', { willReadFrequently: true });

    this.active = false;
    this.stream = null;
    this.rafId = null;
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
    this.lastDetectedPos = null;
  }

  setMode(mode) {
    this.mode = mode === 'color' ? 'color' : 'motion';
    this.prevGray = null;
    this.smoothX = null;
    this.smoothY = null;
    this.risingFrames = 0;
    this.onStatus(this.mode === 'color' ? '追色模式：点预览画面可取球色' : '动态模式：向上挥手或抛球即可触发');
  }

  syncKendamaColor(colorId) {
    const k = KENDAMA_MAP[colorId];
    if (!k) return;
    this.targetHsv = { ...k.hsvTarget };
    this.targetHex = k.hex;
  }

  /**
   * 点按摄像头画面取样目标球色（自动处理前置镜像）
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
    const data = this.procCtx.getImageData(
      Math.max(0, px - radius),
      Math.max(0, py - radius),
      Math.min(this.procW - Math.max(0, px - radius), radius * 2 + 1),
      Math.min(this.procH - Math.max(0, py - radius), radius * 2 + 1)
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
    this.onStatus(`已锁定球色（色相 ${Math.round(this.targetHsv.h)}°），向上抛起试试`);
    return this.targetHex;
  }

  async start(facingMode = this.facingMode) {
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      const msg = '摄像头需要 HTTPS 安全链接（请通过在线 HTTPS 网址或 localhost 打开）';
      this.onStatus(msg, true);
      throw new Error(msg);
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = '当前浏览器不支持摄像头接口，请使用手机系统浏览器或微信打开';
      this.onStatus(msg, true);
      throw new Error(msg);
    }

    this.stop();
    this.facingMode = facingMode;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: this.facingMode },
          width: { ideal: 480 },
          height: { ideal: 360 }
        }
      });
    } catch (err) {
      // 若指定前后摄失败，退回默认摄像头重试一次
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } catch (fallbackErr) {
        const msg = fallbackErr.name === 'NotAllowedError'
          ? '未获得摄像头权限，请在浏览器设置中允许访问摄像头'
          : '未能启动摄像头，请检查设备是否被占用';
        this.onStatus(msg, true);
        throw new Error(msg);
      }
    }

    this.videoEl.srcObject = this.stream;
    this.videoEl.playsInline = true;
    this.videoEl.muted = true;
    await this.videoEl.play();

    this.active = true;
    this.prevGray = null;
    this.smoothX = null;
    this.smoothY = null;
    this.lastFrameTime = performance.now();
    this.onStatus(this.mode === 'color' ? '追色中：把实体剑玉举入画面向上抛' : '动态追踪中：向上抛球或挥手触发叠印');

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

    if (detected) {
      const nx = mirror ? 1 - detected.nx : detected.nx;
      const ny = detected.ny;

      if (this.smoothX == null) {
        this.smoothX = nx;
        this.smoothY = ny;
      } else {
        const prevX = this.smoothX;
        const prevY = this.smoothY;
        const alpha = 0.45;
        this.smoothX += (nx - this.smoothX) * alpha;
        this.smoothY += (ny - this.smoothY) * alpha;

        const vx = (this.smoothX - prevX) / dt;
        const vy = (this.smoothY - prevY) / dt; // 向上为负值

        // 识别明显向上抛起的连续加速与顶点释放
        if (vy < -0.52) {
          this.risingFrames += 1;
          this.risingPeakVy = Math.min(this.risingPeakVy, vy);
          this.risingVx = this.risingVx * 0.6 + vx * 0.4;
        } else if (this.risingFrames >= 2 && now >= this.cooldownUntil) {
          const strength = Math.min(1, Math.max(0.32, Math.abs(this.risingPeakVy) / 2.2));
          this.cooldownUntil = now + 560;
          this.risingFrames = 0;
          const fireVx = this.risingVx;
          this.risingPeakVy = 0;
          this.risingVx = 0;

          this.onToss({
            normX: this.smoothX,
            normY: this.smoothY,
            vx: fireVx,
            vy: -Math.abs(strength),
            energy: strength
          });
        } else if (vy > 0.15) {
          this.risingFrames = 0;
          this.risingPeakVy = 0;
        }
      }

      this.lastDetectedPos = { nx: this.smoothX, ny: this.smoothY, weight: detected.weight };
    } else {
      this.risingFrames = 0;
      this.risingPeakVy = 0;
      this.lastDetectedPos = null;
    }

    this._drawOverlay(mirror);
  }

  _detectColorCentroid(data) {
    const { h: th, s: ts, v: tv } = this.targetHsv;
    const hTol = 26;
    const minSat = Math.max(0.18, ts * 0.45);
    const minVal = Math.max(0.22, tv * 0.4);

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

    if (count < 10) return null;
    return {
      nx: (sumX / count) / this.procW,
      ny: (sumY / count) / this.procH,
      weight: Math.min(1, count / 120)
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

    for (let y = 2; y < this.procH - 2; y += 2) {
      for (let x = 2; x < this.procW - 2; x += 2) {
        const idx = y * this.procW + x;
        const diff = Math.abs(gray[idx] - this.prevGray[idx]);
        if (diff > 28) {
          sumX += x * diff;
          sumY += y * diff;
          sumW += diff;
        }
      }
    }

    this.prevGray = gray;

    if (sumW < 1800) return null;
    return {
      nx: (sumX / sumW) / this.procW,
      ny: (sumY / sumW) / this.procH,
      weight: Math.min(1, sumW / 18000)
    };
  }

  _drawOverlay(mirror) {
    if (!this.overlayCanvas || !this.overlayCtx) return;
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.videoEl) {
      this.videoEl.style.transform = mirror ? 'scaleX(-1)' : 'none';
    }

    if (this.lastDetectedPos) {
      const x = this.lastDetectedPos.nx * w;
      const y = this.lastDetectedPos.ny * h;
      const r = 12 + this.lastDetectedPos.weight * 12;

      ctx.save();
      ctx.strokeStyle = this.mode === 'color' ? this.targetHex : '#F28E70';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
