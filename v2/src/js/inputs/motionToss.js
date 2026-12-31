/**
 * 叠抛 OVERTOSS V2 — 瞬发平面甩抛体感引擎 + 真剑玉「一抛一接」回顿接球检测
 * 完整继承 V1 实测算法：
 * 1) 起手前 60ms 环形缓存 + 首半波加速度积分（免疫急停回刹反向力）
 * 2) 3D 纵向分母归一化 + 手机内扣（beta 俯仰角速度）稳锁中列 2/5/8
 * 3) 68ms 峰值力度窗口 → 1~9 九宫格全区域落点 + 650ms 防回手冷却
 * 4) V2 新增「一抛一接」回顿接球：当空中球过最高点亮起接球发光环时，
 *    手腕顺手轻顿一下即判定稳稳接住开暗纹彩蛋，且不会重复抛第二球！
 */

export const SENSITIVITY_THRESHOLDS = {
  low: 14.0,
  medium: 9.8,
  high: 6.6
};

const MIRROR_STORAGE_KEY = 'overtoss_motion_mirror_x_v1';

export function normalizeMotionForce(peakMag, threshold = SENSITIVITY_THRESHOLDS.medium) {
  if (!Number.isFinite(peakMag) || !Number.isFinite(threshold) || threshold <= 0) {
    return 0.5;
  }
  const raw = (peakMag - threshold * 0.92) / (threshold * 1.48);
  const clamped = Math.max(0, Math.min(1, raw));
  return Math.pow(clamped, 0.88);
}

export function computePlanarFlickDirX({
  impX = 0,
  impY = 0,
  impZ = 0,
  gyroSum = 0,
  gyroPitchAbs = 0,
  mirrorX = false
}) {
  const totalNorm = Math.max(0.08, Math.hypot(impX, impY, impZ));
  const linearDirX = Math.max(-1, Math.min(1, impX / totalNorm));

  const absGyroHoriz = Math.abs(gyroSum);
  const hasGyro = absGyroHoriz > 1.0;
  const gyroDirX = Math.max(-1, Math.min(1, gyroSum / 16));
  let blended = hasGyro
    ? Math.max(-1, Math.min(1, linearDirX * 0.74 + gyroDirX * 0.26))
    : linearDirX;

  const pitchRatio =
    gyroPitchAbs > 1.2 ? gyroPitchAbs / (gyroPitchAbs + absGyroHoriz + 1.2) : 0;
  if (pitchRatio > 0.54 && Math.abs(linearDirX) < 0.58) {
    const damp = Math.max(0.28, 1 - (pitchRatio - 0.52) * 1.65);
    blended *= damp;
  }

  return mirrorX ? -blended : blended;
}

/**
 * 纯函数：V2 手机体感「一抛一接」回顿接球检测器
 * - 距上次抛球至少 300ms 后（确保急停回刹已完全结束）且空中存在亮环接球窗时才监听
 * - 需要手腕先短暂回稳（mag < threshold * 0.44 或距起抛 >= 420ms），随后轻顿一收（mag >= threshold * 0.50）即稳接！
 */
export function stepMotionCatchDetector(
  state,
  { mag, now, threshold = SENSITIVITY_THRESHOLDS.medium, lastTossAt = 0, catchWindowActive = false }
) {
  const next = {
    settled: Boolean(state.settled),
    cooldownUntil: state.cooldownUntil || 0
  };

  if (!catchWindowActive || now < next.cooldownUntil || now - lastTossAt < 300) {
    next.settled = false;
    return { state: next, caught: null };
  }

  if (mag < threshold * 0.44 || now - lastTossAt >= 420) {
    next.settled = true;
  }

  if (next.settled && mag >= threshold * 0.50) {
    next.settled = false;
    next.cooldownUntil = now + 520;
    return { state: next, caught: { reason: 'motion-catch' } };
  }

  return { state: next, caught: null };
}

export class V2MotionTossController {
  constructor({ onToss, onCatch, isCatchWindowActive, onGauge, onStatus }) {
    this.onToss = onToss || (() => {});
    this.onCatch = onCatch || (() => {});
    this.isCatchWindowActive = isCatchWindowActive || (() => false);
    this.onGauge = onGauge || (() => {});
    this.onStatus = onStatus || (() => {});

    this.active = false;
    this.sensitivity = 'medium';
    this.mirrorX = this._loadMirrorSetting();
    this.cooldownUntil = 0;
    this._lastTossAt = 0;
    this._armed = true;
    this._catchState = { settled: false, cooldownUntil: 0 };
    this.grav = { x: 0, y: 0, z: 0 };
    this.hasGrav = false;
    this.hasEventData = false;
    this._sessionToken = 0;
    this._noDataTimer = null;
    this._recentSamples = [];
    this._lastSampleTime = 0;
    this._peakState = null;
    this._peakTimer = null;
    this._boundHandler = this._handleMotion.bind(this);
  }

  static isSupported() {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  _loadMirrorSetting() {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(MIRROR_STORAGE_KEY) === '1';
      }
    } catch {
      // 忽略
    }
    return false;
  }

  setMirrorX(flag) {
    this.mirrorX = Boolean(flag);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MIRROR_STORAGE_KEY, this.mirrorX ? '1' : '0');
      }
    } catch {
      // 忽略
    }
  }

  setSensitivity(level) {
    if (SENSITIVITY_THRESHOLDS[level]) {
      this.sensitivity = level;
    }
  }

  async start() {
    if (!V2MotionTossController.isSupported()) {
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

    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const perm = await DeviceMotionEvent.requestPermission();
      if (token !== this._sessionToken) return;
      if (perm !== 'granted') {
        const msg = '未授权运动与方向传感器，请允许后重试';
        this.onStatus(msg, true);
        throw new Error(msg);
      }
    }

    if (token !== this._sessionToken) return;

    this.active = true;
    this.hasEventData = false;
    this.hasGrav = false;
    this._armed = true;
    this._lastTossAt = 0;
    this._catchState = { settled: false, cooldownUntil: 0 };
    this._recentSamples = [];
    this._lastSampleTime = 0;
    window.addEventListener('devicemotion', this._boundHandler, { passive: true });
    this.onStatus('↖左甩 / ↑内扣 / ↗右甩 抛球；下落亮环时轻顿一下即可稳接开彩蛋（点 × 藏框）');

    this._noDataTimer = setTimeout(() => {
      if (this.active && token === this._sessionToken && !this.hasEventData) {
        this.onStatus('当前电脑端无加速度计，请用手机打开 HTTPS 链接体验瞬发甩抛与回顿接球', false);
      }
    }, 1800);
  }

  stop() {
    this._sessionToken += 1;
    this.active = false;
    this._clearPeakCapture();
    this._recentSamples = [];
    this._catchState = { settled: false, cooldownUntil: 0 };
    if (this._noDataTimer) {
      clearTimeout(this._noDataTimer);
      this._noDataTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this._boundHandler);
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
    const dirX = computePlanarFlickDirX({
      impX: st.impX,
      impY: st.impY,
      impZ: st.impZ,
      gyroSum: st.gyroSum,
      gyroPitchAbs: st.gyroPitchAbs,
      mirrorX: this.mirrorX
    });

    const now = performance.now();
    this._lastTossAt = now;
    this.cooldownUntil = now + 650;
    this._armed = false;
    this._catchState = { settled: false, cooldownUntil: 0 };
    this._recentSamples = [];

    this.onToss({
      dirX,
      forceNorm,
      energy: 0.42 + forceNorm * 0.54
    });
  }

  _handleMotion(e, nowOverride = null) {
    if (!this.active) return;
    const acc = e.acceleration;
    const accG = e.accelerationIncludingGravity;
    if (!acc && !accG) return;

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

    const now = nowOverride != null ? nowOverride : performance.now();
    const dt =
      this._lastSampleTime > 0
        ? Math.max(0.008, Math.min(0.04, (now - this._lastSampleTime) / 1000))
        : 0.016;
    this._lastSampleTime = now;

    const rot = e.rotationRate || null;
    const rotAlpha = rot && Number.isFinite(rot.alpha) ? rot.alpha : 0;
    const rotBeta = rot && Number.isFinite(rot.beta) ? rot.beta : 0;
    const rotGamma = rot && Number.isFinite(rot.gamma) ? rot.gamma : 0;
    const gyroRightRate = -rotAlpha * 0.65 + rotGamma * 0.35;
    const gyroPitchRateAbs = Math.abs(rotBeta);

    this.hasEventData = true;
    const linearMag = Math.hypot(lx, ly, lz);
    const pitchAssist = linearMag >= 2.2 ? linearMag * 0.72 + gyroPitchRateAbs * 0.024 : 0;
    const mag = Math.max(linearMag, pitchAssist);

    const threshold = SENSITIVITY_THRESHOLDS[this.sensitivity] || SENSITIVITY_THRESHOLDS.medium;
    this.onGauge(Math.min(1, mag / (threshold * 2.1)));

    const sample = { t: now, dt, lx, ly, lz, mag, gyroRightRate, gyroPitchRateAbs };

    // 1. 正在捕获抛动峰值窗口
    if (this._peakState) {
      const st = this._peakState;
      if (mag > st.peakMag) st.peakMag = mag;

      const elapsed = now - st.startAt;
      if (!st.lobeLocked) {
        const seedMag = Math.max(0.001, Math.hypot(st.seedX, st.seedY, st.seedZ));
        const dot =
          (lx * st.seedX + ly * st.seedY + lz * st.seedZ) /
          (seedMag * Math.max(0.001, linearMag));
        if (elapsed <= 52 && dot >= -0.15) {
          st.impX += lx * dt;
          st.impY += ly * dt;
          st.impZ += lz * dt;
          st.gyroSum += gyroRightRate * dt;
          st.gyroPitchAbs += gyroPitchRateAbs * dt;
        } else {
          st.lobeLocked = true;
        }
      }

      if (elapsed >= 68 || (elapsed >= 28 && st.lobeLocked && mag < st.peakMag * 0.72)) {
        this._commitPeakToss();
      }
      return;
    }

    // 2. V2「一抛一接」回顿接球检测：仅在球过最高点进入下落接球窗时优先响应！
    const catchActive = Boolean(this.isCatchWindowActive());
    const catchStep = stepMotionCatchDetector(this._catchState, {
      mag,
      now,
      threshold,
      lastTossAt: this._lastTossAt,
      catchWindowActive: catchActive
    });
    this._catchState = catchStep.state;
    if (catchStep.caught) {
      // 接球手势立即延长防连抛冷却，绝不顺带误抛第二球
      this.cooldownUntil = Math.max(this.cooldownUntil, now + 460);
      this._armed = false;
      this._recentSamples = [];
      this.onCatch({ source: 'motion', reason: catchStep.caught.reason });
      return;
    }

    // 3. 冷却或回稳检查
    if (now < this.cooldownUntil) return;
    if (!this._armed) {
      if (mag < threshold * 0.56) {
        this._armed = true;
      }
      return;
    }

    this._recentSamples.push(sample);
    if (this._recentSamples.length > 6) {
      this._recentSamples.shift();
    }

    if (mag >= threshold) {
      const onsetFloor = Math.max(1.8, threshold * 0.22);
      const onsetSamples = [];
      for (let i = this._recentSamples.length - 1; i >= 0; i--) {
        const s = this._recentSamples[i];
        if (now - s.t > 62) break;
        if (s.mag < onsetFloor && onsetSamples.length > 0) break;
        onsetSamples.unshift(s);
      }

      let impX = 0;
      let impY = 0;
      let impZ = 0;
      let gyroSum = 0;
      let gyroPitchAbs = 0;
      let seedX = 0;
      let seedY = 0;
      let seedZ = 0;
      for (const s of onsetSamples) {
        impX += s.lx * s.dt;
        impY += s.ly * s.dt;
        impZ += s.lz * s.dt;
        gyroSum += s.gyroRightRate * s.dt;
        gyroPitchAbs += s.gyroPitchRateAbs * s.dt;
        seedX += s.lx;
        seedY += s.ly;
        seedZ += s.lz;
      }

      this._peakState = {
        startAt: now,
        peakMag: mag,
        impX,
        impY,
        impZ,
        gyroSum,
        gyroPitchAbs,
        seedX: seedX || lx,
        seedY: seedY || ly,
        seedZ: seedZ || lz,
        lobeLocked: false
      };

      this._peakTimer = setTimeout(() => this._commitPeakToss(), 75);
    }
  }
}
