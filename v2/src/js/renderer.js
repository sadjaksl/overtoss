/**
 * 叠抛 OVERTOSS V2 — 干蜡笔 / Risograph 颗粒艺术渲染引擎
 * 1. 复刻干蜡笔 / 孔版多色渐变颗粒质感 + 棉纸底纹
 * 2. 9 种手绘有机造型 + 灵动小表情（支持眼神追球、自然眨眼、重叠欢喜腮红）
 * 3. 像素级几何交集检测 + 4 种严格裁切在交集内部的手工版画暗纹彩蛋图层
 * 4. Floyd-Steinberg 1-bit 拟真热敏网点票根生成 & 交互式半透明 PVC 透卡绘制
 */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE_SIZE = 256;
const stippleNoise = new Float32Array(NOISE_SIZE * NOISE_SIZE);

(function initStippleNoise() {
  const rng = mulberry32(20261231);
  const coarse = new Float32Array(64 * 64);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rng();

  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const fine = rng();
      const cx = (x >> 2) & 63;
      const cy = (y >> 2) & 63;
      const cx2 = (cx + 1) & 63;
      const cy2 = (cy + 1) & 63;
      const fx = (x & 3) / 4;
      const fy = (y & 3) / 4;
      const top = coarse[cy * 64 + cx] * (1 - fx) + coarse[cy * 64 + cx2] * fx;
      const bot = coarse[cy2 * 64 + cx] * (1 - fx) + coarse[cy2 * 64 + cx2] * fx;
      const medium = top * (1 - fy) + bot * fy;
      stippleNoise[y * NOISE_SIZE + x] = fine * 0.58 + medium * 0.42;
    }
  }
})();

export function createPaperPatternCanvas() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(0, 0, 256, 256);

  const img = ctx.getImageData(0, 0, 256, 256);
  const d = img.data;
  const rng = mulberry32(99173);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 11;
    d[i] = Math.min(255, Math.max(0, 252 + n));
    d[i + 1] = Math.min(255, Math.max(0, 250 + n * 0.95));
    d[i + 2] = Math.min(255, Math.max(0, 245 + n * 0.9));
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  ctx.strokeStyle = 'rgba(185, 175, 158, 0.14)';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 48; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const len = 4 + rng() * 9;
    const ang = rng() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  return c;
}

function drawSmoothClosedLoop(ctx, pts) {
  const n = pts.length;
  const firstMidX = (pts[n - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[n - 1].y + pts[0].y) * 0.5;
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const mx = (curr.x + next.x) * 0.5;
    const my = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
  }
  ctx.closePath();
}

function drawSoftPolygon(ctx, corners, cornerRadius) {
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const prev = corners[(i - 1 + n) % n];
    const curr = corners[i];
    const next = corners[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const d1 = Math.hypot(v1x, v1y) || 1;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const d2 = Math.hypot(v2x, v2y) || 1;

    const r = Math.min(cornerRadius, d1 * 0.35, d2 * 0.35);
    const sx = curr.x + (v1x / d1) * r;
    const sy = curr.y + (v1y / d1) * r;
    const ex = curr.x + (v2x / d2) * r;
    const ey = curr.y + (v2y / d2) * r;

    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
    ctx.quadraticCurveTo(curr.x, curr.y, ex, ey);
  }
  ctx.closePath();
}

export function traceShapePath(ctx, type, radius, seed) {
  const rng = mulberry32(seed);
  ctx.beginPath();

  switch (type) {
    case 'amoeba': {
      const lobes = 5 + Math.floor(rng() * 2);
      const phase = rng() * Math.PI * 2;
      const pts = [];
      const steps = 42;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wobble =
          1 +
          0.22 * Math.sin(a * lobes + phase) +
          0.11 * Math.cos(a * (lobes - 2) - phase * 0.7);
        const r = radius * 0.9 * wobble;
        pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
      drawSmoothClosedLoop(ctx, pts);
      break;
    }
    case 'sunburst': {
      const spikes = 7 + Math.floor(rng() * 3);
      const rot = rng() * Math.PI * 2;
      const pts = [];
      for (let i = 0; i < spikes * 2; i++) {
        const isOuter = i % 2 === 0;
        const baseA = rot + (i / (spikes * 2)) * Math.PI * 2;
        const jitterA = (rng() - 0.5) * 0.12;
        const r = isOuter
          ? radius * (1.06 + (rng() - 0.5) * 0.24)
          : radius * (0.36 + (rng() - 0.5) * 0.08);
        pts.push({ x: Math.cos(baseA + jitterA) * r, y: Math.sin(baseA + jitterA) * r });
      }
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length; i++) {
        const curr = pts[i];
        const next = pts[(i + 1) % pts.length];
        ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
      }
      ctx.closePath();
      break;
    }
    case 'softSquare': {
      const s = radius * 0.84;
      const jitter = () => (rng() - 0.5) * radius * 0.14;
      const corners = [
        { x: -s + jitter(), y: -s + jitter() },
        { x: s + jitter(), y: -s + jitter() },
        { x: s + jitter(), y: s + jitter() },
        { x: -s + jitter(), y: s + jitter() }
      ];
      drawSoftPolygon(ctx, corners, radius * 0.14);
      break;
    }
    case 'softRect': {
      const w = radius * 1.12;
      const h = radius * 0.68;
      const jitter = () => (rng() - 0.5) * radius * 0.1;
      const corners = [
        { x: -w + jitter(), y: -h + jitter() },
        { x: w + jitter(), y: -h + jitter() },
        { x: w + jitter(), y: h + jitter() },
        { x: -w + jitter(), y: h + jitter() }
      ];
      drawSoftPolygon(ctx, corners, radius * 0.11);
      break;
    }
    case 'softTriangle': {
      const rot = -Math.PI / 2 + (rng() - 0.5) * 0.5;
      const corners = [];
      for (let i = 0; i < 3; i++) {
        const a = rot + (i * Math.PI * 2) / 3 + (rng() - 0.5) * 0.15;
        const r = radius * (1.06 + (rng() - 0.5) * 0.12);
        corners.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
      drawSoftPolygon(ctx, corners, radius * 0.16);
      break;
    }
    case 'uArch': {
      const outerR = radius * 0.96;
      const innerR = radius * 0.44;
      const topY = -radius * 0.72;
      ctx.moveTo(-outerR, topY);
      ctx.lineTo(-outerR, 0);
      ctx.arc(0, 0, outerR, Math.PI, 0, true);
      ctx.lineTo(outerR, topY);
      ctx.quadraticCurveTo((outerR + innerR) * 0.5, topY - radius * 0.18, innerR, topY);
      ctx.lineTo(innerR, 0);
      ctx.arc(0, 0, innerR, 0, Math.PI, false);
      ctx.lineTo(-innerR, topY);
      ctx.quadraticCurveTo(-(outerR + innerR) * 0.5, topY - radius * 0.18, -outerR, topY);
      ctx.closePath();
      break;
    }
    case 'waveRibbon': {
      const w = radius * 1.15;
      const amp = radius * 0.34;
      const thick = radius * 0.42;
      ctx.moveTo(-w, amp - thick * 0.4);
      ctx.bezierCurveTo(-w * 0.45, -amp * 1.6, w * 0.2, amp * 1.4, w, -amp * 0.3);
      ctx.lineTo(w * 0.96, amp * 0.95);
      ctx.bezierCurveTo(w * 0.2, amp * 2.1, -w * 0.4, -amp * 0.4, -w, amp + thick * 0.8);
      ctx.closePath();
      break;
    }
    case 'hillCluster': {
      const w = radius * 1.05;
      const baseY = radius * 0.56;
      const h1 = -radius * (0.45 + rng() * 0.25);
      const h2 = -radius * (0.88 + rng() * 0.22);
      const h3 = -radius * (0.52 + rng() * 0.25);
      ctx.moveTo(-w, baseY);
      ctx.quadraticCurveTo(-w * 0.92, h1, -w * 0.52, h1);
      ctx.quadraticCurveTo(-w * 0.32, h1, -w * 0.26, -radius * 0.15);
      ctx.quadraticCurveTo(-w * 0.18, h2, 0, h2);
      ctx.quadraticCurveTo(w * 0.22, h2, w * 0.28, -radius * 0.12);
      ctx.quadraticCurveTo(w * 0.38, h3, w * 0.62, h3);
      ctx.quadraticCurveTo(w * 0.95, h3, w, baseY);
      ctx.quadraticCurveTo(0, baseY + radius * 0.16, -w, baseY);
      ctx.closePath();
      break;
    }
    case 'circle':
    default: {
      const pts = [];
      const steps = 20;
      const rx = radius * (0.86 + (rng() - 0.5) * 0.1);
      const ry = radius * (0.86 + (rng() - 0.5) * 0.1);
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const bump = 1 + (rng() - 0.5) * 0.06;
        pts.push({ x: Math.cos(a) * rx * bump, y: Math.sin(a) * ry * bump });
      }
      drawSmoothClosedLoop(ctx, pts);
      break;
    }
  }
}

export function getFaceOffset(type, radius) {
  switch (type) {
    case 'uArch':
      return { x: 0, y: radius * 0.65 };
    case 'hillCluster':
      return { x: 0, y: -radius * 0.25 };
    case 'softTriangle':
      return { x: 0, y: radius * 0.14 };
    case 'waveRibbon':
      return { x: -radius * 0.18, y: radius * 0.08 };
    default:
      return { x: 0, y: 0 };
  }
}

export function bakeShapeSprite(shapeType, radius, palette, seed) {
  const pad = 26;
  const size = Math.ceil((radius * 1.32 + pad) * 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const rng = mulberry32(seed + 77);

  const gradAngle = rng() * Math.PI * 2;
  const gx = Math.cos(gradAngle) * radius * 1.05;
  const gy = Math.sin(gradAngle) * radius * 1.05;
  const grad = ctx.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
  grad.addColorStop(0, palette.stops[0]);
  grad.addColorStop(0.55, palette.stops[1]);
  grad.addColorStop(1, palette.stops[2]);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = palette.stops[1];
  ctx.shadowBlur = 9;
  ctx.fillStyle = grad;
  traceShapePath(ctx, shapeType, radius, seed);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.85;
  ctx.translate((rng() - 0.5) * 2.4, (rng() - 0.5) * 2.4);
  ctx.fill();
  ctx.restore();

  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const offX = Math.floor(rng() * NOISE_SIZE);
  const offY = Math.floor(rng() * NOISE_SIZE);

  for (let y = 0; y < size; y++) {
    const ny = (y + offY) & 255;
    const rowOffset = ny * NOISE_SIZE;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const a = data[idx + 3];
      if (a === 0) continue;

      const n = stippleNoise[rowOffset + ((x + offX) & 255)];
      if (a < 238) {
        const normA = a / 238;
        const threshold = 1 - normA;
        if (n < threshold * 0.96) {
          data[idx + 3] = 0;
        } else {
          const boosted = Math.min(1, (n - threshold * 0.65) * 1.85);
          data[idx + 3] = Math.floor(boosted * 228);
        }
      } else {
        const grainAlpha = 0.70 + n * 0.22;
        const pigmentShift = (n - 0.5) * 24;
        data[idx] = Math.min(255, Math.max(0, data[idx] + pigmentShift));
        data[idx + 1] = Math.min(255, Math.max(0, data[idx + 1] + pigmentShift * 0.85));
        data[idx + 2] = Math.min(255, Math.max(0, data[idx + 2] + pigmentShift * 0.75));
        data[idx + 3] = n < 0.16 ? Math.floor(a * 0.44) : Math.floor(a * grainAlpha);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return { canvas, size };
}

export function drawFace(ctx, item, lookTarget, timeSec) {
  const offset = getFaceOffset(item.shapeType, item.radius);
  const scale = Math.max(0.68, Math.min(1.22, item.radius / 86));
  const eyeSpread = 11.5 * scale;
  const eyeR = 2.6 * scale;

  let gx = 0;
  let gy = 0;
  if (lookTarget && !item.isFlying) {
    const dx = lookTarget.x - item.x;
    const dy = lookTarget.y - item.y;
    const dist = Math.hypot(dx, dy) || 1;
    const pull = Math.min(1, dist / 240);
    gx = (dx / dist) * 2.4 * scale * pull;
    gy = (dy / dist) * 2.2 * scale * pull;
  }

  const blinkCycle = (timeSec + item.blinkOffset) % 4.6;
  const isBlinking = !item.isFlying && blinkCycle > 4.46;

  ctx.save();
  ctx.translate(offset.x, offset.y);
  ctx.rotate(-item.rotation * 0.45);

  ctx.strokeStyle = 'rgba(34, 46, 86, 0.88)';
  ctx.fillStyle = 'rgba(34, 46, 86, 0.88)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.15 * scale;

  const expr = item.isFlying ? 'whoa' : item.joyTimer > 0 ? 'joy' : item.expression;

  if (expr === 'joy') {
    [-eyeSpread, eyeSpread].forEach((ex) => {
      ctx.beginPath();
      ctx.arc(ex, 1 * scale, 3.6 * scale, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(255, 92, 128, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-eyeSpread - 5.5 * scale, 4.5 * scale, 3.8 * scale, 2.3 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(eyeSpread + 5.5 * scale, 4.5 * scale, 3.8 * scale, 2.3 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(34, 46, 86, 0.88)';
  } else if (isBlinking) {
    [-eyeSpread, eyeSpread].forEach((ex) => {
      ctx.beginPath();
      ctx.moveTo(ex - 2.6 * scale, 0);
      ctx.lineTo(ex + 2.6 * scale, 0);
      ctx.stroke();
    });
  } else {
    [-eyeSpread, eyeSpread].forEach((ex) => {
      ctx.beginPath();
      ctx.arc(ex + gx, gy, eyeR, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const my = 4.2 * scale;
  ctx.beginPath();
  switch (expr) {
    case 'happy':
    case 'joy':
      ctx.arc(gx * 0.4, my - 1 * scale, 4.5 * scale, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
      break;
    case 'cheeky':
      ctx.moveTo(-3.6 * scale + gx * 0.3, my - 1 * scale);
      ctx.lineTo(gx * 0.3, my + 3.4 * scale);
      ctx.lineTo(3.6 * scale + gx * 0.3, my - 1 * scale);
      ctx.stroke();
      break;
    case 'curious':
      ctx.moveTo(-4.2 * scale, my + 3.2 * scale);
      ctx.lineTo(0, my - 1.5 * scale);
      ctx.lineTo(4.2 * scale, my + 3.2 * scale);
      ctx.stroke();
      break;
    case 'squiggle':
      ctx.moveTo(-6.5 * scale, my + 1.2 * scale);
      ctx.quadraticCurveTo(-4.2 * scale, my - 2.5 * scale, -2.1 * scale, my + 1.2 * scale);
      ctx.quadraticCurveTo(0, my + 4.2 * scale, 2.1 * scale, my + 1.2 * scale);
      ctx.quadraticCurveTo(4.2 * scale, my - 2.5 * scale, 6.5 * scale, my + 1.2 * scale);
      ctx.stroke();
      break;
    case 'frownCute':
      ctx.arc(0, my + 4.8 * scale, 4.4 * scale, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      break;
    case 'shy':
      ctx.moveTo(-3.8 * scale, my - 1.5 * scale);
      ctx.lineTo(-3.8 * scale, my + 2.5 * scale);
      ctx.moveTo(-3.8 * scale, my + 0.5 * scale);
      ctx.lineTo(3.8 * scale, my + 0.5 * scale);
      ctx.moveTo(3.8 * scale, my - 1.5 * scale);
      ctx.lineTo(3.8 * scale, my + 2.5 * scale);
      ctx.stroke();
      break;
    case 'whoa':
      ctx.arc(0, my + 1.5 * scale, 3.2 * scale, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'chill':
    default:
      ctx.moveTo(-4.5 * scale, my + 1 * scale);
      ctx.lineTo(4.5 * scale, my + 1 * scale);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

function drawShapeMask(ctx, item) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.rotation);
  ctx.scale(item.scaleX || 1, item.scaleY || 1);
  ctx.fillStyle = '#000';
  traceShapePath(ctx, item.shapeType, item.radius, item.seed);
  ctx.fill();
  ctx.restore();
}

export function drawHandcraftedPrintTexture(ctx, w, h, patternId, cx, cy, seed) {
  const rng = mulberry32(seed + 404);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 252, 244, 0.18)';
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';

  if (patternId === 'crosshatch') {
    ctx.strokeStyle = 'rgba(254, 252, 246, 0.88)';
    ctx.lineWidth = 2.1;
    const step = 11;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(i + (rng() - 0.5) * 2, 0);
      ctx.lineTo(i - h * 0.75 + (rng() - 0.5) * 2, h);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(38, 48, 86, 0.26)';
    ctx.lineWidth = 1.25;
    for (let i = -h; i < w + h; i += step * 1.45) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h * 0.72, h);
      ctx.stroke();
    }
  } else if (patternId === 'starburst') {
    const spacing = 22;
    for (let y = 10; y < h; y += spacing) {
      for (let x = 10; x < w; x += spacing) {
        const sx = x + (rng() - 0.5) * 8;
        const sy = y + (rng() - 0.5) * 8;
        const r = 4.0 + rng() * 3.8;
        ctx.strokeStyle = 'rgba(254, 252, 246, 0.92)';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(sx - r, sy);
        ctx.lineTo(sx + r, sy);
        ctx.moveTo(sx, sy - r);
        ctx.lineTo(sx, sy + r);
        ctx.stroke();

        ctx.fillStyle = 'rgba(254, 252, 246, 0.86)';
        ctx.beginPath();
        ctx.arc(sx + spacing * 0.42, sy + spacing * 0.35, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (patternId === 'ripples') {
    const maxR = Math.hypot(w, h);
    for (let r = 8; r < maxR; r += 12) {
      ctx.strokeStyle = r % 24 === 8 ? 'rgba(254, 252, 246, 0.9)' : 'rgba(38, 48, 86, 0.25)';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wr = r + Math.sin(a * 5 + r * 0.1) * 2.2;
        const px = cx + Math.cos(a) * wr;
        const py = cy + Math.sin(a) * wr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  } else {
    const step = 14;
    ctx.strokeStyle = 'rgba(254, 252, 246, 0.88)';
    ctx.lineWidth = 2.0;
    for (let y = 6; y < h; y += step) {
      for (let x = 6; x < w; x += step) {
        const flip = (Math.floor(x / step) + Math.floor(y / step)) % 2 === 0;
        ctx.beginPath();
        if (flip) {
          ctx.moveTo(x - 4.5, y - 3);
          ctx.quadraticCurveTo(x, y - 5.5, x + 4.5, y + 3);
        } else {
          ctx.moveTo(x - 4.5, y + 3);
          ctx.quadraticCurveTo(x, y + 5.5, x + 4.5, y - 3);
        }
        ctx.stroke();
      }
    }
  }
}

export function computeOverlapAndBakeEaster(itemA, itemB, patternDef, canvasW, canvasH) {
  const minX = Math.max(0, Math.floor(Math.min(itemA.x - itemA.radius * 1.35, itemB.x - itemB.radius * 1.35)));
  const minY = Math.max(0, Math.floor(Math.min(itemA.y - itemA.radius * 1.35, itemB.y - itemB.radius * 1.35)));
  const maxX = Math.min(canvasW, Math.ceil(Math.max(itemA.x + itemA.radius * 1.35, itemB.x + itemB.radius * 1.35)));
  const maxY = Math.min(canvasH, Math.ceil(Math.max(itemA.y + itemA.radius * 1.35, itemB.y + itemB.radius * 1.35)));

  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 8 || h < 8) return { overlapped: false, area: 0, overlay: null };

  const sampleScale = 0.25;
  const sw = Math.max(12, Math.ceil(w * sampleScale));
  const sh = Math.max(12, Math.ceil(h * sampleScale));
  const hitC = document.createElement('canvas');
  hitC.width = sw;
  hitC.height = sh;
  const hctx = hitC.getContext('2d');

  hctx.save();
  hctx.scale(sampleScale, sampleScale);
  hctx.translate(-minX, -minY);
  drawShapeMask(hctx, itemA);
  hctx.globalCompositeOperation = 'source-in';
  drawShapeMask(hctx, itemB);
  hctx.restore();

  const hitData = hctx.getImageData(0, 0, sw, sh).data;
  let hitPixels = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (hitData[(y * sw + x) * 4 + 3] > 60) {
        hitPixels++;
        sumX += x;
        sumY += y;
      }
    }
  }

  if (hitPixels < 14) {
    return { overlapped: false, area: 0, overlay: null };
  }

  const cx = minX + (sumX / hitPixels) / sampleScale;
  const cy = minY + (sumY / hitPixels) / sampleScale;

  if (!patternDef) {
    return { overlapped: true, area: hitPixels, center: { x: cx, y: cy }, overlay: null };
  }

  const overC = document.createElement('canvas');
  overC.width = w;
  overC.height = h;
  const octx = overC.getContext('2d');

  octx.save();
  octx.translate(-minX, -minY);
  drawShapeMask(octx, itemA);
  octx.globalCompositeOperation = 'source-in';
  drawShapeMask(octx, itemB);
  octx.restore();

  octx.save();
  octx.globalCompositeOperation = 'source-in';
  drawHandcraftedPrintTexture(octx, w, h, patternDef.id, cx - minX, cy - minY, itemA.seed ^ itemB.seed);
  octx.restore();

  return {
    overlapped: true,
    area: hitPixels,
    center: { x: cx, y: cy },
    overlay: {
      canvas: overC,
      x: minX,
      y: minY,
      w,
      h,
      pattern: patternDef,
      opacity: 0,
      targetOpacity: 0.92
    }
  };
}

function wrapReceiptLines(ctx, text, maxWidth) {
  const lines = [];
  let current = '';
  for (const ch of text) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawDashedLine(ctx, x1, y1, x2, y2) {
  ctx.save();
  ctx.strokeStyle = '#8c90a0';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawDecorativeQR(ctx, x, y, size, seed) {
  const cells = 21;
  const cell = size / cells;
  const rng = mulberry32(seed);

  ctx.fillStyle = '#FFFDF8';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#222634';

  const drawFinder = (fx, fy) => {
    ctx.fillRect(x + fx * cell, y + fy * cell, 7 * cell, 7 * cell);
    ctx.fillStyle = '#FFFDF8';
    ctx.fillRect(x + (fx + 1) * cell, y + (fy + 1) * cell, 5 * cell, 5 * cell);
    ctx.fillStyle = '#222634';
    ctx.fillRect(x + (fx + 2) * cell, y + (fy + 2) * cell, 3 * cell, 3 * cell);
  };

  drawFinder(0, 0);
  drawFinder(cells - 7, 0);
  drawFinder(0, cells - 7);

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const inFinder =
        (r < 8 && c < 8) ||
        (r < 8 && c >= cells - 8) ||
        (r >= cells - 8 && c < 8);
      if (inFinder) continue;
      if (rng() > 0.48) {
        ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

/**
 * 渲染 80mm 拟真 1-bit Floyd-Steinberg 网点热敏票根（2x 高清输出供微信长按保存）
 */
export function renderThermalReceipt(artworkCanvas, sessionInfo) {
  const W = 384;
  const scale = 2;
  const maxTextW = W - 44;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  mctx.font = "12px 'PingFang SC', 'Microsoft YaHei', sans-serif";

  const uniqueNames = sessionInfo.usedPalettes.map((p) => `${p.name}(${p.mood.split('·')[0].trim()})`);
  const usedLineText = `使用原色：${uniqueNames.join(' + ') || '珊瑚粉橘'}`;
  const recipeText =
    sessionInfo.recipes.length > 0
      ? `诞生新色：${sessionInfo.recipes
          .slice(-3)
          .map((r) => `${r.name}·${r.mood.split(' ')[0]}`)
          .join(' / ')}`
      : '诞生新色：纯粹原色初印';
  const easterText =
    sessionInfo.easterEggs.length > 0
      ? `彩蛋暗纹：${sessionInfo.easterEggs.map((e) => `${e.icon}${e.name}`).join('  ')}`
      : '彩蛋暗纹：接住剑玉或多人同叠即可解锁手工暗纹！';
  const cardNames = sessionInfo.recommendedCards.map((p) => `【${p.name}】`).join(' + ');
  const cardLine1 = `请从色卡架带走：${cardNames} 透卡`;
  const cardLine2 =
    sessionInfo.easterEggs.length > 0
      ? `彩蛋加领：【${sessionInfo.easterEggs[0].name}】透明肌理卡 ×1`
      : '将 2 张半透明透卡叠进卡套对着光看，即可变色！';

  const usedLines = wrapReceiptLines(mctx, usedLineText, maxTextW);
  const recipeLines = wrapReceiptLines(mctx, recipeText, maxTextW);
  const easterLines = wrapReceiptLines(mctx, easterText, maxTextW);
  const cardLines1 = wrapReceiptLines(mctx, cardLine1, maxTextW);
  const cardLines2 = wrapReceiptLines(mctx, cardLine2, maxTextW);

  const cropX = artworkCanvas.width * 0.05;
  const cropY = artworkCanvas.height * 0.07;
  const cropW = artworkCanvas.width * 0.90;
  const cropH = artworkCanvas.height * 0.84;

  const thumbW = 340;
  const thumbH = Math.round(Math.max(216, Math.min(340, thumbW * (cropH / Math.max(1, cropW)))));
  const thumbX = (W - thumbW) / 2;
  const thumbY = 90;

  const lineH = 19;
  const textBlockH =
    26 +
    (usedLines.length + recipeLines.length + easterLines.length) * lineH +
    36 +
    (cardLines1.length + cardLines2.length) * lineH +
    26;
  const H = Math.max(700, thumbY + thumbH + 22 + textBlockH + 150);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = W * scale;
  outCanvas.height = H * scale;
  const ctx = outCanvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#FFFDF8';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#222634';
  ctx.textAlign = 'center';
  ctx.font = '700 22px Georgia, serif';
  ctx.fillText('OVERTOSS · 叠抛印刷所', W / 2, 42);

  ctx.font = '11px monospace';
  ctx.fillStyle = '#626675';
  const dateStr = new Date().toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
  ctx.fillText(
    `EDITION NO.${String(sessionInfo.edition).padStart(4, '0')}  |  ${sessionInfo.playerCount}P 共创  |  ${dateStr}`,
    W / 2,
    62
  );

  drawDashedLine(ctx, 20, 76, W - 20, 76);

  const tmp = document.createElement('canvas');
  tmp.width = thumbW;
  tmp.height = thumbH;
  const tctx = tmp.getContext('2d');
  tctx.fillStyle = '#FFFFFF';
  tctx.fillRect(0, 0, thumbW, thumbH);
  // 等比缩放居中绘制，彻底避免竖屏手机端小精灵被横向拉扁
  const fitRatio = Math.min(thumbW / Math.max(1, cropW), thumbH / Math.max(1, cropH));
  const drawW = cropW * fitRatio;
  const drawH = cropH * fitRatio;
  const drawX = (thumbW - drawW) / 2;
  const drawY = (thumbH - drawH) / 2;
  tctx.drawImage(artworkCanvas, cropX, cropY, cropW, cropH, drawX, drawY, drawW, drawH);

  const img = tctx.getImageData(0, 0, thumbW, thumbH);
  const d = img.data;
  const gray = new Float32Array(thumbW * thumbH);
  for (let i = 0; i < thumbW * thumbH; i++) {
    const r = d[i * 4];
    const g = d[i * 4 + 1];
    const b = d[i * 4 + 2];
    let l = 0.299 * r + 0.587 * g + 0.114 * b;
    l = Math.max(0, Math.min(255, (l - 154) * 1.55 + 154));
    gray[i] = l;
  }

  for (let y = 0; y < thumbH; y++) {
    for (let x = 0; x < thumbW; x++) {
      const i = y * thumbW + x;
      const oldVal = gray[i];
      const newVal = oldVal < 164 ? 0 : 255;
      const err = oldVal - newVal;
      gray[i] = newVal;

      if (x + 1 < thumbW) gray[i + 1] += err * (7 / 16);
      if (y + 1 < thumbH) {
        if (x > 0) gray[i + thumbW - 1] += err * (3 / 16);
        gray[i + thumbW] += err * (5 / 16);
        if (x + 1 < thumbW) gray[i + thumbW + 1] += err * (1 / 16);
      }

      const p = i * 4;
      if (newVal === 0) {
        d[p] = 36;
        d[p + 1] = 40;
        d[p + 2] = 56;
        d[p + 3] = 255;
      } else {
        d[p] = 255;
        d[p + 1] = 253;
        d[p + 2] = 248;
        d[p + 3] = 255;
      }
    }
  }
  tctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, thumbX, thumbY, thumbW, thumbH);
  ctx.imageSmoothingEnabled = true;

  ctx.strokeStyle = '#33384a';
  ctx.lineWidth = 1;
  ctx.strokeRect(thumbX, thumbY, thumbW, thumbH);

  let y = thumbY + thumbH + 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#222634';
  ctx.font = "700 13px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillText('✦ 今日叠色配方 / OVERPRINT RECIPE', 22, y);

  y += 22;
  ctx.font = "12px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = '#3a3f54';

  const drawLines = (lines) => {
    lines.forEach((ln) => {
      ctx.fillText(ln, 22, y);
      y += lineH;
    });
  };

  drawLines(usedLines);
  y += 3;
  drawLines(recipeLines);
  y += 3;
  drawLines(easterLines);

  y += 4;
  drawDashedLine(ctx, 20, y, W - 20, y);

  y += 22;
  ctx.fillStyle = '#222634';
  ctx.font = "700 13px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillText('🎟️ 实体叠色透卡领取指引', 22, y);

  y += 20;
  ctx.font = "12px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = '#3a3f54';
  drawLines(cardLines1);
  drawLines(cardLines2);

  y += 4;
  drawDashedLine(ctx, 20, y, W - 20, y);

  const qrSize = 96;
  const qrX = 24;
  const qrY = y + 18;
  drawDecorativeQR(ctx, qrX, qrY, qrSize, sessionInfo.edition * 131 + sessionInfo.shapeCount);

  ctx.fillStyle = '#222634';
  ctx.font = "700 13px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillText('扫码保存真彩高清海报', qrX + qrSize + 18, qrY + 26);

  ctx.fillStyle = '#5a5f72';
  ctx.font = "11px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.fillText(`本局共抛印 ${sessionInfo.shapeCount} 个色块小精灵`, qrX + qrSize + 18, qrY + 48);
  ctx.fillText(`叠色交集 ${sessionInfo.overlapCount} 处 · 彩蛋 ${sessionInfo.easterEggs.length} 枚`, qrX + qrSize + 18, qrY + 67);
  ctx.fillText('独行是原色，交叠才生新色。', qrX + qrSize + 18, qrY + 89);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#7a7e8f';
  ctx.font = 'italic 11px Georgia, serif';
  ctx.fillText('We All Overlap. We All Matter.', W / 2, H - 20);

  return outCanvas;
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function paintPVCCardCanvas(canvas, config) {
  const w = (canvas.width = 312);
  const h = (canvas.height = 444);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  if (config.isEasterCard) {
    ctx.fillStyle = 'rgba(255, 253, 248, 0.22)';
    ctx.fillRect(0, 0, w, h);
    drawHandcraftedPrintTexture(ctx, w, h, config.pattern.id, w / 2, h / 2, 777);
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = '#2b3962';
    ctx.lineWidth = 1.6;
    if (config.pattern.id === 'ripples') {
      for (let r = 24; r < 220; r += 26) {
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.46, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (config.pattern.id === 'starburst') {
      for (let y = 38; y < h - 40; y += 52) {
        for (let x = 36; x < w - 24; x += 52) {
          ctx.beginPath();
          ctx.moveTo(x - 10, y);
          ctx.lineTo(x + 10, y);
          ctx.moveTo(x, y - 10);
          ctx.lineTo(x, y + 10);
          ctx.stroke();
        }
      }
    } else {
      for (let i = -h; i < w + h; i += 22) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i - h * 0.6, h);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  const pal = config.palette;
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, hexToRgba(pal.stops[0], 0.24));
  grad.addColorStop(1, hexToRgba(pal.stops[2], 0.24));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const sprite = bakeShapeSprite(config.shapeType || 'amoeba', 96, pal, config.seed || 101);
  ctx.drawImage(sprite.canvas, w / 2 - sprite.size / 2, h * 0.46 - sprite.size / 2);

  ctx.save();
  ctx.translate(w / 2, h * 0.46);
  drawFace(
    ctx,
    {
      shapeType: config.shapeType || 'amoeba',
      radius: 96,
      rotation: 0,
      expression: 'happy',
      blinkOffset: 0,
      isFlying: false,
      joyTimer: 0
    },
    null,
    1
  );
  ctx.restore();
}
