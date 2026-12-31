/**
 * 叠抛 OVERTOSS — 模拟多人同抛协同调度器
 * 虚拟 2P / 3P 伙伴以自然节律抛入互补剑玉色，引导自然叠印与混色发现
 */

import { KENDAMAS } from '../palette.js';

export class CoplaySimulator {
  constructor({ engine, onSimulatedToss }) {
    this.engine = engine;
    this.onSimulatedToss = onSimulatedToss || (() => {});
    this.active = false;
    this._timer = null;
    this._turn = 0;
  }

  start(currentHeldColorId) {
    if (this.active) return;
    this.active = true;
    this.engine.setPlayerMode('3P CO-OP');

    // 启动后 320ms 立即来一发伙伴共抛，给用户即时反馈
    this._scheduleNext(320, currentHeldColorId);
  }

  stop() {
    this.active = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this.engine.setPlayerMode('1P SOLO');
  }

  _scheduleNext(delayMs, avoidColorId) {
    if (!this.active) return;
    this._timer = setTimeout(() => {
      if (!this.active) return;
      this._fireOne(avoidColorId);
      const nextDelay = 1150 + Math.random() * 1250;
      this._scheduleNext(nextDelay, null);
    }, delayMs);
  }

  _fireOne(avoidColorId) {
    const w = this.engine.width;
    const h = this.engine.height;

    // 优先选择与当前画布最近印记不同的颜色，增强叠印层次
    const lastStamp = this.engine.stamps[this.engine.stamps.length - 1];
    const candidates = KENDAMAS.filter(
      (k) => k.id !== avoidColorId && (!lastStamp || k.id !== lastStamp.colorId)
    );
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] || KENDAMAS[this._turn % KENDAMAS.length];
    this._turn += 1;

    // 从左右两侧或底部偏角优雅抛入
    const side = this._turn % 3;
    let startX = w * (0.2 + Math.random() * 0.6);
    let startY = h * 0.94;
    if (side === 1) {
      startX = w * 0.06;
      startY = h * (0.55 + Math.random() * 0.32);
    } else if (side === 2) {
      startX = w * 0.94;
      startY = h * (0.55 + Math.random() * 0.32);
    }

    // 55% 概率在已有异色印记外缘产生轻盈局部叠印，45% 概率向空白留白区自然铺展构图
    let targetX = w * (0.15 + Math.random() * 0.70);
    let targetY = h * (0.17 + Math.random() * 0.66);
    const diffStamps = this.engine.stamps.filter((s) => s.colorId !== chosen.id);
    if (diffStamps.length > 0 && Math.random() < 0.55) {
      // 优先挑选周围邻居较少的印记，避免多色糊成一团
      const ranked = [...diffStamps].sort((a, b) => {
        const na = this.engine.stamps.filter((s) => Math.hypot(s.x - a.x, s.y - a.y) < a.radius * 1.4).length;
        const nb = this.engine.stamps.filter((s) => Math.hypot(s.x - b.x, s.y - b.y) < b.radius * 1.4).length;
        return na - nb;
      });
      const anchor = ranked[Math.floor(Math.random() * Math.min(3, ranked.length))];
      const ang = Math.random() * Math.PI * 2;
      const dist = anchor.radius * (1.02 + Math.random() * 0.42);
      targetX = anchor.x + Math.cos(ang) * dist;
      targetY = anchor.y + Math.sin(ang) * dist;
    }

    const energy = 0.42 + Math.random() * 0.44;
    const proj = this.engine.launchToss({
      colorId: chosen.id,
      startX,
      startY,
      targetX,
      targetY,
      energy,
      source: 'coplay'
    });

    this.onSimulatedToss(proj, chosen);
  }
}
