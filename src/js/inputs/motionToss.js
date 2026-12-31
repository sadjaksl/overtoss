/**
 * 叠抛 OVERTOSS — 手机专属「体感甩抛」加速度传感模块
 * 兼容 iOS 13+ DeviceMotionEvent.requestPermission() 与 Android 原生传感
 */

const SENSITIVITY_THRESHOLDS = {
  low: 17.5,
  medium: 12.2,
  high: 8.4
};

export class MotionTossController {
  constructor({ onToss, onGauge, onStatus }) {
    this.onToss = onToss || (() => {});
    this.onGauge = onGauge || (() => {});
    this.onStatus = onStatus || (() => {});

    this.active = false;
    this.sensitivity = 'medium';
    this.cooldownUntil = 0;
    this.grav = { x: 0, y: 0, z: 0 };
    this.hasEventData = false;
    this._sessionToken = 0;
    this._noDataTimer = null;
    this._boundHandler = this._handleMotion.bind(this);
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

    // iOS 13+ 必须在用户点击手势内显式申请权限
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      const perm = await DeviceMotionEvent.requestPermission();
      // 若等待授权期间用户已切换到其他模式，立即中止且绝不注册监听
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
    window.addEventListener('devicemotion', this._boundHandler, { passive: true });
    this.onStatus('体感已就绪：点右上角 × 关掉此框不挡画布，握稳手机向上甩动即可抛印');

    // 若 1.8 秒后依然没有任何传感器数据（如台式机浏览器），给出温和提示
    this._noDataTimer = setTimeout(() => {
      if (this.active && token === this._sessionToken && !this.hasEventData) {
        this.onStatus('当前电脑端无加速度计，请用手机打开 HTTPS 链接体验甩抛', false);
      }
    }, 1800);
  }

  stop() {
    this._sessionToken += 1;
    this.active = false;
    if (this._noDataTimer) {
      clearTimeout(this._noDataTimer);
      this._noDataTimer = null;
    }
    window.removeEventListener('devicemotion', this._boundHandler);
    this.onGauge(0);
  }

  _handleMotion(e) {
    if (!this.active) return;
    const acc = e.acceleration;
    const accG = e.accelerationIncludingGravity;
    if (!acc && !accG) return;

    let lx = 0;
    let ly = 0;
    let lz = 0;

    if (acc && acc.x != null && acc.y != null && acc.z != null) {
      lx = acc.x;
      ly = acc.y;
      lz = acc.z;
    } else if (accG && accG.x != null) {
      // 一阶低通滤出重力，差值作为纯线性加速度
      const alpha = 0.8;
      this.grav.x = alpha * this.grav.x + (1 - alpha) * (accG.x || 0);
      this.grav.y = alpha * this.grav.y + (1 - alpha) * (accG.y || 0);
      this.grav.z = alpha * this.grav.z + (1 - alpha) * (accG.z || 0);
      lx = (accG.x || 0) - this.grav.x;
      ly = (accG.y || 0) - this.grav.y;
      lz = (accG.z || 0) - this.grav.z;
    } else {
      return;
    }

    this.hasEventData = true;
    const mag = Math.hypot(lx, ly, lz);
    const threshold = SENSITIVITY_THRESHOLDS[this.sensitivity] || 12.2;
    const gauge = Math.min(1, mag / (threshold * 1.45));
    this.onGauge(gauge);

    const now = performance.now();
    if (mag >= threshold && now >= this.cooldownUntil) {
      this.cooldownUntil = now + 620;
      const energy = Math.min(1, Math.max(0.36, mag / (threshold * 2.1)));
      // 结合手腕侧倾方向决定落点左右偏移
      const tiltX = accG && accG.x != null ? Math.max(-1, Math.min(1, -accG.x / 8)) : (Math.random() - 0.5) * 0.8;
      this.onToss({
        tiltX,
        energy
      });
    }
  }
}
