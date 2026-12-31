/**
 * 叠抛 OVERTOSS — 7 种 Risograph 孔版颗粒有机图形与拟人表情绘制器
 * 采用“生成期离线缓存颗粒印章 + 主循环高速 multiply 叠印”架构，保证手机端 60fps
 */

export const SHAPE_TYPES = [
  'puffedStar',
  'softTriangle',
  'uArch',
  'wavyRibbon',
  'spikyBurst',
  'organicCircle',
  'softTicketRect'
];

export const FACE_MOODS = ['happy', 'calm', 'shy', 'pout'];

export function createSeededRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 各图形表情落点相对圆心偏移（以 radius 为单位）
 */
export function getFaceAnchor(shapeType, radius) {
  switch (shapeType) {
    case 'uArch':
      return { x: 0, y: radius * 0.43 };
    case 'softTriangle':
      return { x: 0, y: radius * 0.16 };
    case 'wavyRibbon':
      return { x: 0, y: -radius * 0.02 };
    case 'softTicketRect':
      return { x: 0, y: radius * 0.02 };
    default:
      return { x: 0, y: radius * 0.03 };
  }
}

/**
 * 构建闭合平滑路径或粗描边路径
 * 返回 { mode: 'fill' | 'stroke', lineWidth?: number }
 */
export function traceOrganicShape(ctx, shapeType, r, rng) {
  const jitter = (amp) => (rng() - 0.5) * 2 * amp;

  if (shapeType === 'puffedStar') {
    const lobes = 5;
    const steps = 60;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const wave = 0.78 + 0.25 * Math.cos(lobes * t - Math.PI / 2);
      const rad = r * (wave + jitter(0.014));
      const x = Math.cos(t) * rad;
      const y = Math.sin(t) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    return { mode: 'fill', edgeRadius: r * 0.92 };
  }

  if (shapeType === 'spikyBurst') {
    const points = 8;
    const steps = 64;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const wave = 0.72 + 0.30 * Math.pow(0.5 + 0.5 * Math.cos(points * t), 1.45);
      const rad = r * (wave + jitter(0.018));
      const x = Math.cos(t) * rad;
      const y = Math.sin(t) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    return { mode: 'fill', edgeRadius: r * 0.92 };
  }

  if (shapeType === 'softTriangle') {
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      pts.push({
        x: Math.cos(ang) * r * (1.06 + jitter(0.03)),
        y: Math.sin(ang) * r * (1.06 + jitter(0.03)) + r * 0.1
      });
    }
    const round = 0.24;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const p0 = pts[(i + 2) % 3];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % 3];
      const startX = p1.x + (p0.x - p1.x) * round;
      const startY = p1.y + (p0.y - p1.y) * round;
      const endX = p1.x + (p2.x - p1.x) * round;
      const endY = p1.y + (p2.y - p1.y) * round;
      if (i === 0) ctx.moveTo(startX, startY);
      else ctx.lineTo(startX, startY);
      ctx.quadraticCurveTo(p1.x, p1.y, endX, endY);
    }
    ctx.closePath();
    return { mode: 'fill', edgeRadius: r * 0.92 };
  }

  if (shapeType === 'uArch') {
    const w = r * 0.72;
    const topY = -r * 0.62;
    const botY = r * 0.44;
    ctx.beginPath();
    ctx.moveTo(-w, topY);
    ctx.lineTo(-w, botY - w * 0.25);
    ctx.bezierCurveTo(-w, botY + w * 0.78, w, botY + w * 0.78, w, botY - w * 0.25);
    ctx.lineTo(w, topY);
    return { mode: 'stroke', lineWidth: r * 0.56, edgeRadius: r * 0.95 };
  }

  if (shapeType === 'wavyRibbon') {
    const span = r * 1.18;
    const amp = r * 0.28;
    ctx.beginPath();
    ctx.moveTo(-span, amp * 0.65);
    ctx.bezierCurveTo(-span * 0.42, -amp * 1.25, span * 0.28, amp * 1.25, span, -amp * 0.7);
    return { mode: 'stroke', lineWidth: r * 0.40, edgeRadius: r * 1.05 };
  }

  if (shapeType === 'softTicketRect') {
    const hw = r * 0.96;
    const hh = r * 0.64;
    const cr = r * 0.16;
    ctx.beginPath();
    ctx.moveTo(-hw + cr, -hh);
    ctx.lineTo(hw - cr, -hh);
    ctx.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    ctx.lineTo(hw, hh - cr);
    ctx.quadraticCurveTo(hw, hh, hw - cr, hh);
    ctx.lineTo(-hw + cr, hh);
    ctx.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    ctx.lineTo(-hw, -hh + cr);
    ctx.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    ctx.closePath();
    return { mode: 'fill', edgeRadius: r * 0.92 };
  }

  // organicCircle（带柔和手工不规则起伏的柔圆）
  const steps = 48;
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const wobble = 1 + 0.045 * Math.sin(3 * t + p1) + 0.025 * Math.cos(5 * t + p2);
    const rad = r * (wobble + jitter(0.01));
    const x = Math.cos(t) * rad;
    const y = Math.sin(t) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  return { mode: 'fill', edgeRadius: r * 0.98 };
}

let cachedGrainPatternCanvas = null;

/**
 * 缓存纸纹孔版颗粒镂空噪点块（模拟 Risograph 大豆油墨透纸感）
 */
function getGrainNoiseCanvas() {
  if (cachedGrainPatternCanvas) return cachedGrainPatternCanvas;
  if (typeof document === 'undefined') return null;

  const size = 96;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rng = createSeededRng(20261231);

  for (let i = 0; i < img.data.length; i += 4) {
    const n = rng();
    // 稀疏微粒镂空，保留油墨饱满度的同时给出纸纹透气颗粒感
    const alpha = n > 0.72 ? Math.floor(((n - 0.72) / 0.28) * 118) : 0;
    img.data[i] = 0;
    img.data[i + 1] = 0;
    img.data[i + 2] = 0;
    img.data[i + 3] = alpha;
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainPatternCanvas = c;
  return c;
}

/**
 * 生成离线 Risograph 颗粒感图形 Sprite Canvas
 * 支持高倍率导出（scale = 1 用于实时画布，scale = 2 用于高清出票）
 */
export function createStampSprite({ shapeType, hex, radius, seed, scale = 1 }) {
  if (typeof document === 'undefined') return null;

  const pad = Math.ceil(radius * 0.62);
  const logicalSize = Math.ceil((radius + pad) * 2);
  const pixelSize = Math.max(32, Math.ceil(logicalSize * scale));
  const canvas = document.createElement('canvas');
  canvas.width = pixelSize;
  canvas.height = pixelSize;

  const ctx = canvas.getContext('2d');
  const rng = createSeededRng(seed);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(logicalSize / 2, logicalSize / 2);

  // 1. 主体油墨层
  const meta = traceOrganicShape(ctx, shapeType, radius, rng);
  ctx.fillStyle = hex;
  ctx.strokeStyle = hex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (meta.mode === 'stroke') {
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = meta.lineWidth;
    ctx.stroke();

    // 轻微蜡笔毛边二道错位压印
    for (let pass = 0; pass < 3; pass++) {
      ctx.save();
      ctx.translate((rng() - 0.5) * 3.4, (rng() - 0.5) * 3.4);
      ctx.globalAlpha = 0.21;
      ctx.lineWidth = meta.lineWidth + 2.4 - pass * 0.6;
      ctx.setLineDash([2.2 + rng() * 3.2, 2.0 + rng() * 2.8]);
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);
  } else {
    ctx.globalAlpha = 0.86;
    ctx.fill();

    // 蜡笔/孔版粗糙干笔边缘
    for (let pass = 0; pass < 4; pass++) {
      ctx.save();
      ctx.translate((rng() - 0.5) * 3.0, (rng() - 0.5) * 3.0);
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 3.2 - pass * 0.5;
      ctx.setLineDash([1.8 + rng() * 3.6, 2.2 + rng() * 3.0]);
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);
  }

  // 2. 边缘随机微飞墨点（增强手工印刷呼吸感）
  const speckCount = Math.min(180, Math.max(70, Math.floor(radius * 1.6)));
  ctx.fillStyle = hex;
  for (let i = 0; i < speckCount; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = (meta.edgeRadius || radius) * (0.76 + rng() * 0.34);
    const sx = Math.cos(ang) * dist + (rng() - 0.5) * 6;
    const sy = Math.sin(ang) * dist + (rng() - 0.5) * 6;
    const sr = 0.55 + rng() * 1.45;
    ctx.globalAlpha = 0.16 + rng() * 0.34;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 大豆油墨纸纹颗粒镂空（让棉纸微弱透出）
  const grainCanvas = getGrainNoiseCanvas();
  if (grainCanvas) {
    const pattern = ctx.createPattern(grainCanvas, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 0.48;
      ctx.translate((rng() - 0.5) * 64, (rng() - 0.5) * 64);
      ctx.fillStyle = pattern;
      ctx.fillRect(-logicalSize, -logicalSize, logicalSize * 2, logicalSize * 2);
      ctx.restore();
    }
  }

  ctx.restore();

  return {
    canvas,
    logicalSize,
    halfSize: logicalSize / 2
  };
}

/**
 * 绘制清晰的深炭墨色极简拟人表情（位于正片叠底色层之上）
 */
export function drawStampFace(ctx, {
  shapeType,
  radius,
  mood = 'happy',
  isBlinking = false,
  isReacting = false,
  rotation = 0,
  inkColor = '#2C2629'
}) {
  const anchor = getFaceAnchor(shapeType, radius);
  const s = Math.max(0.65, Math.min(1.45, radius / 64));

  ctx.save();
  // 先偏移到图形自身坐标系内的表情锚点，再适度抵消部分旋转使表情始终灵动可读
  ctx.rotate(rotation);
  ctx.translate(anchor.x, anchor.y);
  ctx.rotate(-rotation * 0.55);

  ctx.fillStyle = inkColor;
  ctx.strokeStyle = inkColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const eyeGap = 11.5 * s;
  const eyeY = -1.5 * s;
  const eyeR = 2.15 * s;
  const activeMood = isReacting ? 'smile' : mood;

  // 眼睛
  if (isBlinking) {
    ctx.lineWidth = 1.9 * s;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * eyeGap - 2.6 * s, eyeY);
      ctx.lineTo(dir * eyeGap + 2.6 * s, eyeY);
      ctx.stroke();
    }
  } else if (activeMood === 'smile') {
    ctx.lineWidth = 1.9 * s;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * eyeGap, eyeY + 1.5 * s, 3.0 * s, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  } else {
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * eyeGap, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 嘴巴
  ctx.lineWidth = 1.85 * s;
  const mouthY = 2.6 * s;

  if (activeMood === 'happy' || activeMood === 'smile') {
    ctx.beginPath();
    ctx.arc(0, mouthY - 1.2 * s, 3.8 * s, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
  } else if (activeMood === 'pout') {
    ctx.beginPath();
    ctx.arc(0, mouthY + 3.2 * s, 3.4 * s, 1.18 * Math.PI, 1.82 * Math.PI);
    ctx.stroke();
  } else if (activeMood === 'shy') {
    // 俏皮小猫嘴 w
    ctx.beginPath();
    ctx.moveTo(-4.6 * s, mouthY - 0.5 * s);
    ctx.quadraticCurveTo(-2.3 * s, mouthY + 3.2 * s, 0, mouthY - 0.2 * s);
    ctx.quadraticCurveTo(2.3 * s, mouthY + 3.2 * s, 4.6 * s, mouthY - 0.5 * s);
    ctx.stroke();
  } else if (activeMood === 'surprised') {
    ctx.beginPath();
    ctx.arc(0, mouthY + 0.6 * s, 2.7 * s, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // calm：克制萌系小短横或微弧
    ctx.beginPath();
    ctx.moveTo(-3.2 * s, mouthY + 0.4 * s);
    ctx.quadraticCurveTo(0, mouthY + 1.8 * s, 3.2 * s, mouthY + 0.4 * s);
    ctx.stroke();
  }

  ctx.restore();
}
