/**
 * 叠抛 OVERTOSS — 手机专属「体感甩抛」加速度 + 倾角传感模块
 * 升级特性：
 * 1) 65ms 峰值捕获窗口：等待甩腕真实峰值后再发射，精准区分轻甩（落下方）、中甩（落中部）、重抛（落上方）
 * 2) DeviceOrientation.gamma 标准左右倾角 + 平滑重力回退：手机左倾落左、居中落中、右倾落右，全画幅自由瞄准
 * 3) 兼容 iOS 13+ 同步权限申请与异步会话竞态保护
 */

export const SENSITIVITY_THRESHOLDS = {
  low: 14.5,
  medium: 10.2,
  high: 6.8
};

/**
 * 将甩动峰值加速度映射到 [0, 1] 力度区间（0 = 轻甩落画布下方，0.5 = 中等落中部，1 = 大力直达顶部）
 */
export function normalizeMotionForce(peakMag, threshold = SENSITIVITY_THRESHOLDS.medium) {
  if (!Number.isFinite(peakMag) || !Number.isFinite(threshold) || threshold <= 0) {
    return 0.5;
  }
  const raw = (peakMag - threshold * 0.94) / (threshold * 1.45);
  const clamped = Math.max(0, Math.min(1, raw));
  return Math.pow(clamped, 0.88);
}

/**
 * 将手机左右倾角（gamma 度数，左负右正）归一化到 [-1, 1]
 */
export function normalizeTiltGamma(gammaDeg, maxTiltDeg = 32) {
  if (!Number.isFinite(gammaDeg)) return 0;
  return Math.max(-1, Math.min(1, gammaDeg / maxTiltDeg));
}

export class MotionTossController {
  constructor({ onToss, onGauge, onStatus }) {
    this.onToss = onToss || (() => {});
    this.onGauge = onGauge || (() => {});
    this.onStatus = onStatus || (() => {});

    this.active = false;
    this.sensitivity = 'medium';
    this.cooldownUntil = 0;
    this.grav = { x: 0, y: 0, z: 0 };
    this.hasGrav = false;
    this.smoothGamma = null;
    this.hasEventData = false;
    this._sessionToken = 0;
    this._noDataTimer = null;
    this._peakState = null;
    this._peakTimer = null;
    this._isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent);
    this._boundHandler = this._handleMotion.bind(this);
    this._boundOrientationHandler = this._handleOrientation.bind(this);
  }

  static isSupported() {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  setSensitivity(level) {
    if (SENSITIVITY_THRESHOLDS[level]) {
      this.sensitivity = level;
    }
  }

  async start() {
    if (!MotionTossController.isSupported()) {
      const msg = '当前设备未检测到运动传感器，请在手机端体验体感甩抛';
      this.onStatus(msg, true);
      throw new Error(msg);
    }

    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      const msg = '体感传感器需要 HTTPS 链接，请使用在线 HTTPS 地址打开';
      this.onStatus(msg, true);
      throw new Error(msg);
    }

    this.stop();
    const token = ++this._sessionToken;

    // iOS 13+ 同步在用户手势内申请运动与方向权限
    const reqs = [];
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      reqs.push(DeviceMotionEvent.requestPermission().then((r) => ({ type: 'motion', state: r })));
    }
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      reqs.push(DeviceOrientationEvent.requestPermission().then((r) => ({ type: 'orientation', state: r })).catch(() => ({ type: 'orientation', state: 'denied' })));
    }

    if (reqs.length > 0) {
      const results = await Promise.all(reqs);
      if (token !== this._sessionToken) return;
      const motionRes = results.find((r) => r.type === 'motion');
      if (motionRes && motionRes.state !== 'granted') {
        const msg = '未授权运动与方向传感器，请允许后重试';
        this.onStatus(msg, true);
        throw new Error(msg);
      }
    }

    if (token !== this._sessionToken) return;

    this.active = true;
    this.hasEventData = false;
    this.hasGrav = false;
    this.smoothGamma = null;
    window.addEventListener('devicemotion', this._boundHandler, { passive: true });
    window.addEventListener('deviceorientation', this._boundOrientationHandler, { passive: true });
    this.onStatus('体感就绪：轻甩落下方 · 用力落上方 · 左右倾斜控方向（点 × 可藏框）');

    this._noDataTimer = setTimeout(() => {
      if (this.active && token === this._sessionToken && !this.hasEventData) {
        this.onStatus('当前电脑端无加速度计，请用手机打开 HTTPS 链接体验甩抛', false);
      }
    }, 1800);
  }

  stop() {
    this._sessionToken += 1;
    this.active = false;
    this._clearPeakCapture();
    if (this._noDataTimer) {
      clearTimeout(this._noDataTimer);
      this._noDataTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this._boundHandler);
      window.removeEventListener('deviceorientation', this._boundOrientationHandler);
    }
    this.onGauge(0);
  }

  _clearPeakCapture() {
    this._peakState = null;
    if (this._peakTimer) {
      clearTimeout(this._peakTimer);
      this._peakTimer = null;
    }
  }

  _handleOrientation(e) {
    if (!this.active) return;
    if (typeof e.gamma === 'number' && Number.isFinite(e.gamma)) {
      // 平滑滤波防止倾斜读数微颤
      this.smoothGamma = this.smoothGamma == null
        ? e.gamma
        : this.smoothGamma * 0.72 + e.gamma * 0.28;
    }
  }

  _getCurrentTiltX(peakLx = 0) {
    let baseTilt = 0;
    if (this.smoothGamma != null) {
      baseTilt = normalizeTiltGamma(this.smoothGamma, 30);
    } else if (this.hasGrav) {
      // 兼容无 deviceorientation 时的重力横向分量回退（区分 iOS 与 Android 符号约定）
      const signedX = this._isIOS ? this.grav.x : -this.grav.x;
      baseTilt = Math.max(-1, Math.min(1, signedX / 5.2));
    }

    // 轻微融合甩腕瞬间横向速度，让向左右挥甩也有自然偏转手感
    const signedLx = this._isIOS ? peakLx : -peakLx;
    const flickNudge = Math.max(-0.28, Math.min(0.28, signedLx / 26));
    return Math.max(-1, Math.min(1, baseTilt + flickNudge));
  }

  _commitPeakToss() {
    const st = this._peakState;
    if (!this.active || !st) {
      this._clearPeakCapture();
      return;
    }

    const token = this._sessionToken;
    this._clearPeakCapture();
    if (token !== this._sessionToken) return;

    const threshold = SENSITIVITY_THRESHOLDS[this.sensitivity] || SENSITIVITY_THRESHOLDS.medium;
    const forceNorm = normalizeMotionForce(st.peakMag, threshold);
    const tiltX = this._getCurrentTiltX(st.peakLx);
    this.cooldownUntil = performance.now() + 560;

    this.onToss({
      tiltX,
      forceNorm,
      energy: 0.42 + forceNorm * 0.54
    });
  }

  _handleMotion(e) {
    if (!this.active) return;
    const acc = e.acceleration;
    const accG = e.accelerationIncludingGravity;
    if (!acc && !accG) return;

    // 无论硬件是否提供纯线性加速度，只要有 accG 就持续维护平滑重力倾角
    if (accG && accG.x != null) {
      const alpha = this.hasGrav ? 0.82 : 0;
      this.grav.x = alpha * this.grav.x + (1 - alpha) * (accG.x || 0);
      this.grav.y = alpha * this.grav.y + (1 - alpha) * (accG.y || 0);
      this.grav.z = alpha * this.grav.z + (1 - alpha) * (accG.z || 0);
      this.hasGrav = true;
    }

    let lx = 0;
    let ly = 0;
    let lz = 0;

    if (acc && acc.x != null && acc.y != null && acc.z != null) {
      lx = acc.x;
      ly = acc.y;
      lz = acc.z;
    } else if (accG && accG.x != null) {
      lx = (accG.x || 0) - this.grav.x;
      ly = (accG.y || 0) - this.grav.y;
      lz = (accG.z || 0) - this.grav.z;
    } else {
      return;
    }

    this.hasEventData = true;
    const mag = Math.hypot(lx, ly, lz);
    const threshold = SENSITIVITY_THRESHOLDS[this.sensitivity] || SENSITIVITY_THRESHOLDS.medium;
    const gauge = Math.min(1, mag / (threshold * 2.1));
    this.onGauge(gauge);

    const now = performance.now();

    if (this._peakState) {
      if (mag > this._peakState.peakMag) {
        this._peakState.peakMag = mag;
        this._peakState.peakLx = lx;
      }
      const elapsed = now - this._peakState.startAt;
      // 过峰回落或达到 68ms 捕获窗即刻发射
      if (elapsed >= 68 || (elapsed >= 24 && mag < this._peakState.peakMag * 0.76)) {
        this._commitPeakToss();
      }
      return;
    }

    if (mag >= threshold && now >= this.cooldownUntil) {
      this._peakState = {
        startAt: now,
        peakMag: mag,
        peakLx: lx
      };
      // 兜底定时器：即使传感器帧率较低也能在 75ms 内准时发射
      this._peakTimer = setTimeout(() => this._commitPeakToss(), 75);
    }
  }
}
