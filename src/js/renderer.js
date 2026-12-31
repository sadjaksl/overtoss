/**
 * 叠抛 OVERTOSS — 分层 Risograph 棉纸版画渲染器
 * Layer 1: 缓存暖棉纸肌理底板
 * Layer 2: 独立离线 Multiply 油墨叠印层（纯白底 + 正片叠底，避免叠色发灰）
 * Layer 3: 深炭墨色表情、飞行抛物球体、虚线瞄准弧与墨点微粒
 */

import { KENDAMA_MAP } from './palette.js';
import { createSeededRng, createStampSprite, drawStampFace } from './shapes.js';

let cachedPaperTile = null;

/**
 * 程序化生成暖米白手工棉纸纤维纹理块
 */
export function getPaperTextureTile() {
  if (cachedPaperTile) return cachedPaperTile;
  if (typeof document === 'undefined') return null;

  const size = 220;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = createSeededRng(884813);

  ctx.fillStyle = '#FAF8F3';
  ctx.fillRect(0, 0, size, size);

  // 柔和微粒纸面质感
  for (let i = 0; i < 1600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const warm = rng() > 0.5;
    ctx.fillStyle = warm ? 'rgba(182, 168, 148, 0.08)' : 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(x, y, 1.4, 1.4);
  }

  // 极细棉纤维短绒
  ctx.lineWidth = 0.65;
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 3 + rng() * 8;
    ctx.strokeStyle = rng() > 0.4 ? 'rgba(165, 152, 134, 0.085)' : 'rgba(255, 252, 245, 0.24)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  cachedPaperTile = c;
  return c;
}

export class RisographRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 960;
    this.height = 640;

    // 独立油墨叠印离线层
    this.inkCanvas = document.createElement('canvas');
    this.inkCtx = this.inkCanvas.getContext('2d');
    this.paperPattern = null;
  }

  resize(logicalWidth, logicalHeight, dpr = window.devicePixelRatio || 1) {
    this.width = Math.max(240, Math.round(logicalWidth));
    this.height = Math.max(220, Math.round(logicalHeight));
    this.dpr = Math.min(2, Math.max(1, dpr));

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    this.inkCanvas.width = this.canvas.width;
    this.inkCanvas.height = this.canvas.height;

    const tile = getPaperTextureTile();
    if (tile) {
      this.paperPattern = this.ctx.createPattern(tile, 'repeat');
    }
  }

  /**
   * 渲染完整一帧
   */
  render(engine, dragPreview = null) {
    const ctx = this.ctx;
    const inkCtx = this.inkCtx;
    const w = this.width;
    const h = this.height;

    // 1. 绘制暖米白棉纸底板
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.paperPattern) {
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#FAF8F3';
      ctx.fillRect(0, 0, w, h);
    }

    // 2. 在独立油墨层执行正片叠底（Multiply）
    inkCtx.save();
    inkCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    inkCtx.globalCompositeOperation = 'source-over';
    inkCtx.fillStyle = '#FFFFFF';
    inkCtx.fillRect(0, 0, w, h);
    inkCtx.globalCompositeOperation = 'multiply';

    for (const st of engine.stamps) {
      if (!st.sprite || st.spriteDirty) {
        st.sprite = createStampSprite({
          shapeType: st.shapeType,
          hex: st.hex,
          radius: st.radius,
          seed: st.seed,
          scale: this.dpr
        });
        st.spriteDirty = false;
      }

      const breath = 1 + Math.sin(engine.clock * 2.1 + st.breathOffset) * 0.011;
      const sx = st.scaleX * breath;
      const sy = st.scaleY * (2 - breath);

      inkCtx.save();
      inkCtx.translate(st.x, st.y);
      inkCtx.rotate(st.rotation);
      inkCtx.scale(sx, sy);
      inkCtx.drawImage(
        st.sprite.canvas,
        -st.sprite.halfSize,
        -st.sprite.halfSize,
        st.sprite.logicalSize,
        st.sprite.logicalSize
      );
      inkCtx.restore();
    }
    inkCtx.restore();

    // 3. 将油墨叠印层正片叠底合入棉纸底板
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.94;
    ctx.drawImage(this.inkCanvas, 0, 0, w, h);
    ctx.restore();

    // 4. 在叠印之上绘制清晰的炭墨色拟人表情
    for (const st of engine.stamps) {
      const breath = 1 + Math.sin(engine.clock * 2.1 + st.breathOffset) * 0.011;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.scale(st.scaleX * breath, st.scaleY * (2 - breath));
      drawStampFace(ctx, {
        shapeType: st.shapeType,
        radius: st.radius,
        mood: st.mood,
        isBlinking: st.blinkTimer <= 0,
        isReacting: st.reactionTimer > 0,
        rotation: st.rotation
      });
      ctx.restore();
    }

    // 5. 绘制拖拽/上滑瞄准抛物预览虚线
    if (dragPreview && dragPreview.active) {
      this._drawDragPreview(ctx, dragPreview);
    }

    // 6. 绘制空中飞行中的剑玉球与尾迹
    for (const p of engine.projectiles) {
      this._drawProjectile(ctx, p);
    }

    // 7. 绘制落印/叠印细碎墨点微粒
    for (const pt of engine.particles) {
      const alpha = Math.max(0, 1 - pt.life / pt.maxLife) * 0.85;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.hex;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - pt.life / pt.maxLife * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawDragPreview(ctx, drag) {
    const kendama = KENDAMA_MAP[drag.colorId];
    if (!kendama) return;

    const dx = drag.currentX - drag.startX;
    const dy = drag.currentY - drag.startY;
    const dist = Math.hypot(dx, dy);

    ctx.save();
    // 软抛物指示虚线（从手指起始/当前点沿预测抛出方向延伸）
    if (dist > 14) {
      const vx = drag.previewVx;
      const vy = drag.previewVy;
      const targetX = Math.max(48, Math.min(this.width - 48, drag.startX + vx * 0.48));
      const targetY = Math.max(48, Math.min(this.height - 48, drag.startY + vy * 0.48));
      const arcH = Math.min(180, Math.max(60, Math.hypot(vx, vy) * 0.14));

      ctx.strokeStyle = kendama.hex;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = drag.currentX + (targetX - drag.currentX) * t;
        const py = drag.currentY + (targetY - drag.currentY) * t - 4 * t * (1 - t) * arcH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // 预测落点柔和光圈
      ctx.beginPath();
      ctx.arc(targetX, targetY, 16, 0, Math.PI * 2);
      ctx.fillStyle = kendama.hex;
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 手指处实时拖拽剑玉小玉球
    const ballR = 16 + Math.min(8, dist * 0.04);
    const grad = ctx.createRadialGradient(
      drag.currentX - ballR * 0.3,
      drag.currentY - ballR * 0.3,
      ballR * 0.15,
      drag.currentX,
      drag.currentY,
      ballR
    );
    grad.addColorStop(0, kendama.ballLight);
    grad.addColorStop(1, kendama.hex);

    ctx.globalAlpha = 0.95;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(drag.currentX, drag.currentY, ballR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawProjectile(ctx, p) {
    const t = Math.min(1, p.elapsed / p.duration);
    const kendama = KENDAMA_MAP[p.colorId];

    // 柔和抛物尾迹圆点
    ctx.save();
    for (let i = 0; i < p.trail.length; i++) {
      const pt = p.trail[i];
      const ratio = (i + 1) / p.trail.length;
      ctx.globalAlpha = ratio * 0.34;
      ctx.fillStyle = p.hex;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4 + ratio * 11, 0, Math.PI * 2);
      ctx.fill();
    }

    // 投影在纸面的温柔落影
    const shadowScale = 0.45 + 0.55 * (1 - 4 * t * (1 - t));
    ctx.globalAlpha = 0.11 * shadowScale;
    ctx.fillStyle = '#4B3F39';
    ctx.beginPath();
    ctx.ellipse(p.targetX, p.targetY + 8, p.radius * 0.45 * shadowScale, p.radius * 0.18 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // 飞行中的剑玉球（临近落点时温柔舒展放大）
    const orbR = 18 + (p.radius * 0.42 - 18) * Math.pow(t, 1.8) + 8 * Math.sin(t * Math.PI);
    const grad = ctx.createRadialGradient(p.x - orbR * 0.28, p.y - orbR * 0.28, orbR * 0.1, p.x, p.y, orbR);
    grad.addColorStop(0, kendama ? kendama.ballLight : '#FFFFFF');
    grad.addColorStop(1, p.hex);

    ctx.globalAlpha = 0.96;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, orbR, 0, Math.PI * 2);
    ctx.fill();

    // 飞行中惊讶小表情
    drawStampFace(ctx, {
      shapeType: 'organicCircle',
      radius: orbR * 1.45,
      mood: 'surprised',
      isBlinking: false,
      isReacting: false,
      rotation: p.spin * t
    });

    ctx.restore();
  }
}
