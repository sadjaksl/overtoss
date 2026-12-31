/**
 * 叠抛 OVERTOSS — 聚焦式极简摄像头追球/指尖/拳头引擎
 * 流程：
 * 1) 聚焦阶段（calibrating）：选择「指尖（比一） / 拳头 / 球体」，对准圆框点聚焦或直接点画面目标锁定颜色与初始焦点
 * 2) 游玩阶段（locked）：镜头内极简呈现——仅保留下端 1/5（80%）一条干净虚线与清晰的聚焦追踪点，无文字遮挡
 * 3) 落点物理：焦点越过底部虚线后，捕获挥指/挥球的方向矢量 (vx, vy) 与速度峰值，由方向决定左右、由速度与高度决定上中下
 */

import { KENDAMA_MAP } from '../palette.js';

export const LAUNCH_LINE_Y = 0.80; // 镜头下端五分之一（80% 处）单条简洁虚线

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
 * 将镜头内焦点高度 apexY (0.08 ~ 0.78) 归一化为 [0, 1]
 */
export function mapApexYToForceNorm(apexY) {
  if (!Number.isFinite(apexY)) return 0.5;
  const topBound = 0.08;
  const bottomBound = LAUNCH_LINE_Y - 0.02;
  const raw = (bottomBound - apexY) / (bottomBound - topBound);
  return Math.max(0, Math.min(1, raw));
}

/**
 * 根据挥指/挥球的方向矢量 (flickVx, flickVy)、速度峰值 peakSpeed、最高点 apexY 以及起挥横向位置 startX，
 * 计算全画布归一化目标 (aimX ∈ [0, 1], forceNorm ∈ [0, 1])：
 * - 方向决定左右：向左挥 (vx < 0) 落左侧、直上挥 (vx ≈ 0) 落居中、向右挥 (vx > 0) 落右侧（轻度融合起点位置防错位）
 * - 速度决定高低：轻慢抬指落画布下方、中速挥动落中央、快速有力挥指直达顶部
 */
export function computeCameraFlickTarget({
  flickVx = 0,
  flickVy = -0.8,
  peakSpeed = 0.8,
  startX = 0.5,
  apexY = 0.45
}) {
  const upMag = Math.max(0.18, Math.abs(Math.min(0, flickVy)));
  const vecNorm = Math.max(0.22, Math.hypot(flickVx, upMag));
  // 水平挥动方向比 [-1, 1]（左负右正）
  const dirRatioX = Math.max(-1, Math.min(1, flickVx / (vecNorm * 0.82)));
  const dirAimX = Math.max(0, Math.min(1, 0.5 + dirRatioX * 0.52));
  const posAimX = Math.max(0, Math.min(1, (startX - 0.10) / 0.80));

  // 挥动方向占 72% 主导权，起点位置占 28% 自然锚定，挥指指哪打哪
  const aimX = Math.max(0, Math.min(1, dirAimX * 0.72 + posAimX * 0.28));

  // 速度主导纵向高度（轻缓 ~0.35 -> 底部；中速 ~1.5 -> 中央；疾挥 >= 2.9 -> 顶部），适度参考到达高度
  const safeSpeed = Number.isFinite(peakSpeed) ? peakSpeed : Math.hypot(flickVx, flickVy);
  const speedNorm = Math.max(0, Math.min(1, (safeSpeed - 0.26) / 2.65));
  const heightNorm = mapApexYToForceNorm(apexY);
  const forceNorm = Math.max(0, Math.min(1, speedNorm * 0.72 + heightNorm * 0.28));

  return {
    aimX,
    forceNorm,
    energy: 0.42 + forceNorm * 0.54
  };
}

/**
 * 纯函数挥动完成判定器（供实时循环与 Node 单元测试共用）
 */
export function evaluateCameraFlick({
  flick,
  currY,
  vy,
  now,
  cooldownPassed
}) {
  if (!cooldownPassed || !flick) {
    return { fired: false, aimX: 0.5, forceNorm: 0, energy: 0, reason: null };
  }

  const climb = flick.startY - flick.apexY;
  const elapsed = now - flick.startAt;
  const sincePeak = now - flick.peakAt;

  // 至少有明确的向上起挥幅度才发射，避免微小抖动误触发
  if (climb < 0.03 && flick.peakSpeed < 0.35) {
    return { fired: false, aimX: 0.5, forceNorm: 0, energy: 0, reason: null };
  }

  let reason = null;
  if (flick.apexY <= 0.09) {
    reason = 'top-edge';
  } else if (elapsed >= 75 && (vy > 0.08 || currY > flick.apexY + 0.03)) {
    reason = 'flick-turn';
  } else if (elapsed >= 95 && sincePeak >= 70 && Math.abs(vy) < flick.peakSpeed * 0.42) {
    reason = 'flick-peak-done';
  } else if (elapsed >= 260) {
    reason = 'flick-window';
  }

  if (!reason) {
    return { fired: false, aimX: 0.5, forceNorm: 0, energy: 0, reason: null };
  }

  const mapped = computeCameraFlickTarget({
    flickVx: flick.peakVx,
    flickVy: flick.peakVy,
    peakSpeed: flick.peakSpeed,
    startX: flick.startX,
    apexY: flick.apexY
  });

  return {
    fired: true,
    aimX: mapped.aimX,
    forceNorm: mapped.forceNorm,
    energy: mapped.energy,
    apexX: flick.apexX,
    apexY: flick.apexY,
    reason
  };
}

export class CameraTracker {
  constructor({ videoEl, overlayCanvas, onToss, onStatus, onFocusChange }) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.onToss = onToss || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onFocusChange = onFocusChange || (() => {});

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

    // 目标聚焦类型：'fingertip'（手指比一指尖）| 'fist'（拳头）| 'ball'（实体球体）
    this.targetType = 'fingertip';
    this.isFocused = false;
    this.targetHsv = { h: 18, s: 0.32, v: 0.78 };
    this.targetHex = '#F28E70';

    this.prevGray = null;
    this.focusX = null;
    this.focusY = null;
    this.lastFrameTime = 0;
    this.risingFrames = 0;
    this.cooldownUntil = 0;
    this.lastBelowTime = 0;
    this.wasBelowLine = false;
    this.flick = null;
    this.lostFrames = 0;
    this.flashUntil = 0;
    this.focusPulseUntil = 0;
  }

  setTargetType(type) {
    if (type === 'fingertip' || type === 'fist' || type === 'ball') {
      this.targetType = type;
    }
    this.flick = null;
    this.risingFrames = 0;
    const tipMap = {
      fingertip: this.isFocused
        ? '已聚焦指尖：越过底部虚线，按挥指方向和速度定落点'
        : '伸出食指比「一」对准圆圈，点聚焦或直接点指尖',
      fist: this.isFocused
        ? '已聚焦拳头：越过底部虚线，按挥拳方向和速度定落点'
        : '握拳对准画面圆圈，点聚焦或直接点拳头锁定',
      ball: this.isFocused
        ? '已聚焦球体：越过底部虚线，按抛球方向和速度定落点'
        : '把剑玉球放进画面圆圈，点聚焦或直接点球体锁定'
    };
    this.onStatus(tipMap[this.targetType]);
  }

  /**
   * 退出锁定态，回到聚焦准备圆圈
   */
  resetFocus() {
    this.isFocused = false;
    this.flick = null;
    this.focusX = null;
    this.focusY = null;
    this.wasBelowLine = false;
    this.risingFrames = 0;
    this.lostFrames = 0;
    this.onFocusChange(false, this.targetType);
    this.setTargetType(this.targetType);
  }

  syncKendamaColor(colorId) {
    const k = KENDAMA_MAP[colorId];
    if (!k || this.isFocused) return;
    if (this.targetType === 'ball') {
      this.targetHsv = { ...k.hsvTarget };
      this.targetHex = k.hex;
    }
  }

  /**
   * 聚焦锁定：对画面坐标 (normX, normY) 采样目标色并锁定为当前焦点（默认 0.5, 0.5 居中圆圈）
   */
  focusAt(normX = 0.5, normY = 0.5) {
    if (!this.active || !this.videoEl || this.videoEl.readyState < 2) return null;
    const safeX = Math.max(0.05, Math.min(0.95, normX));
    const safeY = Math.max(0.05, Math.min(0.95, normY));
    const mirror = this.facingMode === 'user';
    const px = Math.floor((mirror ? 1 - safeX : safeX) * (this.procW - 1));
    const py = Math.floor(safeY * (this.procH - 1));

    this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
    const radius = this.targetType === 'fingertip' ? 3 : 5;
    const startX = Math.max(0, px - radius);
    const startY = Math.max(0, py - radius);
    const data = this.procCtx.getImageData(
      startX,
      startY,
      Math.min(this.procW - startX, radius * 2 + 1),
      Math.min(this.procH - startY, radius * 2 + 1)
    ).data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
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

    this.isFocused = true;
    this.focusX = safeX;
    this.focusY = safeY;
    this.flick = null;
    this.wasBelowLine = safeY >= LAUNCH_LINE_Y - 0.04;
    this.lastBelowTime = performance.now();
    this.risingFrames = 0;
    this.lostFrames = 0;
    this.focusPulseUntil = performance.now() + 550;

    this.onFocusChange(true, this.targetType, this.targetHex);
    this.setTargetType(this.targetType);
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
    this.isFocused = false;
    this.prevGray = null;
    this.focusX = null;
    this.focusY = null;
    this.wasBelowLine = false;
    this.flick = null;
    this.lostFrames = 0;
    this.lastFrameTime = performance.now();
    this.onFocusChange(false, this.targetType);
    this.setTargetType(this.targetType);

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
    this.isFocused = false;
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
    this.focusX = null;
    this.focusY = null;
    this.flick = null;
    this.lostFrames = 0;
  }

  _fireFromFlick(res, now) {
    this.cooldownUntil = now + 540;
    this.flashUntil = now + 300;
    this.flick = null;
    this.wasBelowLine = false;
    this.risingFrames = 0;
    this.lostFrames = 0;

    this.onToss({
      aimX: res.aimX,
      forceNorm: res.forceNorm,
      energy: res.energy,
      normX: res.apexX,
      normY: res.apexY
    });
  }

  _loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    if (!this.videoEl || this.videoEl.readyState < 2) return;

    const now = performance.now();
    const dt = Math.max(0.016, Math.min(0.1, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    const mirror = this.facingMode === 'user';

    // 未聚焦前只刷新极简取景框，不误触发任何抛球
    if (!this.isFocused) {
      this._drawOverlay(mirror, now);
      return;
    }

    this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
    const frame = this.procCtx.getImageData(0, 0, this.procW, this.procH);
    const tracked = this._trackFocusedTarget(frame.data, mirror);

    if (tracked && tracked.cameraShake) {
      this.risingFrames = 0;
      this._drawOverlay(mirror, now);
      return;
    }

    if (tracked) {
      this.lostFrames = 0;
      const nx = tracked.nx;
      const ny = tracked.ny;

      if (this.focusX == null) {
        this.focusX = nx;
        this.focusY = ny;
      } else {
        const prevX = this.focusX;
        const prevY = this.focusY;
        const alpha = 0.62;
        this.focusX += (nx - this.focusX) * alpha;
        this.focusY += (ny - this.focusY) * alpha;

        const vx = (this.focusX - prevX) / dt;
        const vy = (this.focusY - prevY) / dt; // 向上为负
        const speed = Math.hypot(vx, vy);

        if (this.focusY >= LAUNCH_LINE_Y - 0.02) {
          this.wasBelowLine = true;
          this.lastBelowTime = now;
        }

        if (vy < -0.20) {
          this.risingFrames += 1;
        } else if (vy > 0.14) {
          this.risingFrames = 0;
        }

        const cooldownPassed = now >= this.cooldownUntil;

        // 1. 检测焦点越过底部 1/5 虚线开始挥指/挥球，或已在虚线上方发起一次干脆的上挥
        if (!this.flick && cooldownPassed) {
          const crossedFromBottom =
            this.wasBelowLine &&
            now - this.lastBelowTime <= 1400 &&
            prevY > LAUNCH_LINE_Y - 0.03 &&
            this.focusY <= LAUNCH_LINE_Y &&
            vy < -0.08;

          const briskFlickAbove =
            this.risingFrames >= 2 &&
            this.focusY < LAUNCH_LINE_Y - 0.03 &&
            vy < -0.32;

          if (crossedFromBottom || briskFlickAbove) {
            this.flick = {
              startAt: now,
              startX: prevX,
              startY: prevY,
              apexX: this.focusX,
              apexY: this.focusY,
              peakVx: vx,
              peakVy: vy,
              peakSpeed: speed,
              peakAt: now
            };
          }
        }

        // 2. 持续追踪本次挥动的真实方向矢量 (peakVx, peakVy) 与最高速度/最高点
        if (this.flick) {
          if (this.focusY < this.flick.apexY) {
            this.flick.apexY = this.focusY;
            this.flick.apexX = this.focusX;
          }
          // 仅在向上推进半波中更新挥动方向与峰值速度，避免回落反向干扰方向
          if (vy < -0.05 && speed >= this.flick.peakSpeed * 0.86) {
            if (speed > this.flick.peakSpeed) {
              this.flick.peakSpeed = speed;
              this.flick.peakAt = now;
            }
            this.flick.peakVx = this.flick.peakVx * 0.45 + vx * 0.55;
            this.flick.peakVy = Math.min(this.flick.peakVy, vy);
          }

          const res = evaluateCameraFlick({
            flick: this.flick,
            currY: this.focusY,
            vy,
            now,
            cooldownPassed
          });

          if (res.fired) {
            this._fireFromFlick(res, now);
          }
        }
      }
    } else {
      // 目标短时移出镜头顶边（高速挥出画外）时，按已捕获的挥动方向与速度立刻发射
      this.risingFrames = 0;
      this.lostFrames += 1;
      if (this.flick && this.lostFrames >= 2 && now >= this.cooldownUntil) {
        const mapped = computeCameraFlickTarget({
          flickVx: this.flick.peakVx,
          flickVy: this.flick.peakVy,
          peakSpeed: this.flick.peakSpeed,
          startX: this.flick.startX,
          apexY: this.flick.apexY
        });
        this._fireFromFlick({
          ...mapped,
          apexX: this.flick.apexX,
          apexY: this.flick.apexY
        }, now);
      } else if (this.lostFrames >= 6) {
        this.flick = null;
      }
    }

    this._drawOverlay(mirror, now);
  }

  /**
   * 联合「目标 HSV 颜色 + 帧差运动权重 + 局部 ROI 锁跟」追踪指尖 / 拳头 / 球体
   */
  _trackFocusedTarget(data, mirror) {
    const total = this.procW * this.procH;
    const gray = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      gray[i] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    }

    const prev = this.prevGray;
    this.prevGray = gray;

    // 检测全局镜头抖动
    let changedPixels = 0;
    let sampledPixels = 0;
    if (prev) {
      for (let y = 2; y < this.procH - 2; y += 2) {
        for (let x = 2; x < this.procW - 2; x += 2) {
          sampledPixels += 1;
          if (Math.abs(gray[y * this.procW + x] - prev[y * this.procW + x]) > 26) {
            changedPixels += 1;
          }
        }
      }
      if (sampledPixels > 0 && changedPixels / sampledPixels > 0.48) {
        return { cameraShake: true };
      }
    }

    const isBall = this.targetType === 'ball';
    const isFingertip = this.targetType === 'fingertip';
    const { h: th, s: ts, v: tv } = this.targetHsv;

    // 球体要求更精准的色相饱和度；指尖/拳头（肤色或手部）对明暗变化宽容度更高并重点加权动态像素防误锁静止人脸
    const hTol = isBall ? 24 : 30;
    const sTol = isBall ? 0.34 : 0.38;
    const minSat = isBall ? Math.max(0.16, ts * 0.42) : Math.max(0.06, ts * 0.32);
    const minVal = Math.max(0.16, tv * 0.35);

    const searchPass = (useRoi) => {
      let minX = 2;
      let maxX = this.procW - 2;
      let minY = 2;
      let maxY = this.procH - 2;

      if (useRoi && this.focusX != null && this.focusY != null) {
        const lastRawX = (mirror ? 1 - this.focusX : this.focusX) * this.procW;
        const lastRawY = this.focusY * this.procH;
        const rx = this.procW * (this.lostFrames > 0 ? 0.36 : 0.25);
        const ry = this.procH * (this.lostFrames > 0 ? 0.42 : 0.30);
        minX = Math.max(2, Math.floor(lastRawX - rx));
        maxX = Math.min(this.procW - 2, Math.ceil(lastRawX + rx));
        minY = Math.max(2, Math.floor(lastRawY - ry));
        maxY = Math.min(this.procH - 2, Math.ceil(lastRawY + ry));
      }

      let sumX = 0;
      let sumY = 0;
      let sumW = 0;
      let count = 0;
      // 指尖模式额外收集匹配像素，以便提取手部最顶端 12% 尖端作为“比一指尖”聚焦点
      const tipCandidates = isFingertip ? [] : null;

      for (let y = minY; y < maxY; y += 2) {
        for (let x = minX; x < maxX; x += 2) {
          const pIdx = y * this.procW + x;
          const idx = pIdx * 4;
          const hsv = rgbToHsv(data[idx], data[idx + 1], data[idx + 2]);
          const diff = prev ? Math.abs(gray[pIdx] - prev[pIdx]) : 0;

          const colorOk =
            hsv.s >= minSat &&
            hsv.v >= minVal &&
            hueDiff(hsv.h, th) <= hTol &&
            Math.abs(hsv.s - ts) <= sTol;

          if (isBall) {
            if (!colorOk) continue;
            const w = 1 + (diff > 18 ? 1.8 : 0);
            sumX += x * w;
            sumY += y * w;
            sumW += w;
            count += 1;
          } else {
            // 指尖与拳头：优先“既符合聚焦色又在运动”的像素；静止时靠 ROI 内的聚焦色保活不乱跳
            if (!colorOk && diff < 28) continue;
            if (!colorOk && useRoi) continue;
            const motionWeight = diff > 16 ? 1 + diff / 14 : (useRoi ? 0.55 : 0.12);
            const w = colorOk ? motionWeight : diff / 36;
            if (w < 0.25) continue;

            sumX += x * w;
            sumY += y * w;
            sumW += w;
            count += 1;
            if (tipCandidates) {
              tipCandidates.push({ x, y, w, moving: diff > 16 });
            }
          }
        }
      }

      const minCount = isFingertip ? 5 : 8;
      if (count < minCount || sumW <= 0) return null;

      let rawX = sumX / sumW;
      let rawY = sumY / sumW;

      // 指尖模式：优先仅从“正在移动的匹配手部像素”中取最顶端 14%（彻底过滤静止暖色墙面/人脸），静止时再用局部 ROI 保活
      if (isFingertip && tipCandidates && tipCandidates.length >= 6) {
        const movingOnly = tipCandidates.filter((pt) => pt.moving);
        const pool = movingOnly.length >= 5 ? movingOnly : tipCandidates;
        pool.sort((a, b) => a.y - b.y);
        const topK = Math.max(3, Math.min(18, Math.ceil(pool.length * 0.14)));
        let tx = 0;
        let ty = 0;
        let tw = 0;
        for (let i = 0; i < topK; i++) {
          tx += pool[i].x * pool[i].w;
          ty += pool[i].y * pool[i].w;
          tw += pool[i].w;
        }
        if (tw > 0) {
          rawX = tx / tw;
          rawY = ty / tw;
        }
      }

      const normRawX = rawX / this.procW;
      return {
        nx: mirror ? 1 - normRawX : normRawX,
        ny: rawY / this.procH
      };
    };

    // 先在聚焦点局部窗口内追踪（牢牢跟住手/球不乱跳），若丢帧则自动全画面找回
    return searchPass(true) || searchPass(false);
  }

  /**
   * 极简镜头叠加层：
   * - 未聚焦前：仅显示居中对焦圆圈 + 底部简洁虚线
   * - 聚焦完成后：画面中只保留「下端 1/5 虚线」与「清晰聚焦追踪点」，无任何多余文字或遮罩
   */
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

    // 1. 唯一保留的干净下端 1/5（80%）水平虚线
    ctx.strokeStyle = isFlashing ? '#FFD36B' : 'rgba(255, 255, 255, 0.90)';
    ctx.lineWidth = isFlashing ? 2.8 : 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(8, lineY);
    ctx.lineTo(w - 8, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. 未聚焦前：简洁居中对焦圆框，引导用户把指尖/拳头/球放入后点击聚焦
    if (!this.isFocused) {
      const cx = w / 2;
      const cy = h * 0.48;
      const r = this.targetType === 'fingertip' ? 20 : 28;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#F28E70';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      return;
    }

    // 3. 聚焦完成后：画面内只额外绘制清晰的聚焦点，零遮挡看清手与焦点位置
    if (this.focusX != null && this.focusY != null) {
      const fx = this.focusX * w;
      const fy = this.focusY * h;

      // 刚完成聚焦时的柔和确认涟漪
      if (now < this.focusPulseUntil) {
        const remain = (this.focusPulseUntil - now) / 550;
        ctx.strokeStyle = '#FFD36B';
        ctx.globalAlpha = remain;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(fx, fy, 10 + (1 - remain) * 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 清晰外环 + 高对比白边实心焦点，深浅背景都能一眼看清
      ctx.strokeStyle = isFlashing ? '#FFD36B' : '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fx, fy, 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = isFlashing ? '#FFD36B' : '#F26B4E';
      ctx.beginPath();
      ctx.arc(fx, fy, 4.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
