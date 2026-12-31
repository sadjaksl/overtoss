/**
 * 叠抛 OVERTOSS — 双格式高分辨率出票生成器
 * 1) print : 经典 Risograph 版画卡（四角对位十字 + 混色配方条 + 落款）
 * 2) ticket: 展厅竖版纪念票根（顶部/底部锯齿撕纸 + 完整混色光谱 + 展厅椭圆印章）
 */

import { KENDAMA_MAP } from './palette.js';
import { createStampSprite, drawStampFace } from './shapes.js';
import { getPaperTextureTile } from './renderer.js';

export function padEdition(num) {
  return String(num || 1).padStart(4, '0');
}

function formatTimestamp(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${day} ${hh}:${mm}`;
}

function drawRegistrationCross(ctx, x, y, size = 14) {
  ctx.save();
  ctx.strokeStyle = 'rgba(138, 126, 114, 0.58)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.restore();
}

/**
 * 将序列化 artwork 按目标矩形高清重绘（棉纸 + 正片叠底油墨 + 清晰拟人表情）
 */
function renderArtworkIntoRect(ctx, artwork, dx, dy, dw, dh, qualityScale = 2) {
  const srcW = artwork.width || 960;
  const srcH = artwork.height || 640;

  // 计算等比适配缩放，使画面在目标框内完整美观居中
  const scale = Math.min(dw / srcW, dh / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const ox = dx + (dw - drawW) / 2;
  const oy = dy + (dh - drawH) / 2;

  // 独立高清油墨叠印层
  const inkCanvas = document.createElement('canvas');
  inkCanvas.width = Math.max(64, Math.round(dw));
  inkCanvas.height = Math.max(64, Math.round(dh));
  const inkCtx = inkCanvas.getContext('2d');
  inkCtx.fillStyle = '#FFFFFF';
  inkCtx.fillRect(0, 0, inkCanvas.width, inkCanvas.height);
  inkCtx.globalCompositeOperation = 'multiply';

  const stamps = artwork.stamps || [];
  for (const st of stamps) {
    const r = st.radius * scale;
    const sprite = createStampSprite({
      shapeType: st.shapeType,
      hex: st.hex,
      radius: r,
      seed: st.seed,
      scale: Math.max(1, qualityScale * 0.75)
    });
    if (!sprite) continue;

    const px = (st.x * scale) + (dw - drawW) / 2;
    const py = (st.y * scale) + (dh - drawH) / 2;

    inkCtx.save();
    inkCtx.translate(px, py);
    inkCtx.rotate(st.rotation || 0);
    inkCtx.drawImage(sprite.canvas, -sprite.halfSize, -sprite.halfSize, sprite.logicalSize, sprite.logicalSize);
    inkCtx.restore();
  }

  // 先填暖棉纸底，再叠合油墨层
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();

  const paperTile = getPaperTextureTile();
  if (paperTile) {
    ctx.fillStyle = ctx.createPattern(paperTile, 'repeat');
    ctx.fillRect(dx, dy, dw, dh);
  } else {
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(dx, dy, dw, dh);
  }

  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.94;
  ctx.drawImage(inkCanvas, dx, dy, dw, dh);
  ctx.restore();

  // 在最上层绘制高清炭墨表情
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  for (const st of stamps) {
    const px = ox + st.x * scale;
    const py = oy + st.y * scale;
    const r = st.radius * scale;
    ctx.save();
    ctx.translate(px, py);
    drawStampFace(ctx, {
      shapeType: st.shapeType,
      radius: r,
      mood: st.mood || 'happy',
      isBlinking: false,
      isReacting: false,
      rotation: st.rotation || 0
    });
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 导出经典 Risograph 版画卡高清 PNG DataURL
 */
export function exportPrintCardDataUrl(artwork) {
  const isPortrait = (artwork.height || 640) > (artwork.width || 960) * 1.05;
  const W = isPortrait ? 1280 : 1600;
  const H = isPortrait ? 1600 : 1220;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 外框棉纸底纹
  const paperTile = getPaperTextureTile();
  if (paperTile) {
    ctx.fillStyle = ctx.createPattern(paperTile, 'repeat');
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(0, 0, W, H);
  }

  // 外圈极细暖灰展陈描边
  ctx.strokeStyle = 'rgba(180, 168, 152, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  const padX = 88;
  const topY = 98;
  const bottomY = H - 108;

  // 四角孔版对位十字
  drawRegistrationCross(ctx, padX - 24, topY - 12, 16);
  drawRegistrationCross(ctx, W - padX + 24, topY - 12, 16);
  drawRegistrationCross(ctx, padX - 24, bottomY + 12, 16);
  drawRegistrationCross(ctx, W - padX + 24, bottomY + 12, 16);

  // 顶部栏
  ctx.fillStyle = '#8F857B';
  ctx.font = '600 22px "SF Mono", "Consolas", "Menlo", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('OVERTOSS · SOFT GRAVITY PRINT', padX, topY - 18);

  ctx.textAlign = 'right';
  ctx.fillText(
    `EDITION NO. ${padEdition(artwork.editionNumber)}  ·  ${artwork.playerModeLabel || '1P SOLO'}`,
    W - padX,
    topY - 18
  );

  // 顶部细分割线
  ctx.strokeStyle = 'rgba(155, 145, 134, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, topY + 4);
  ctx.lineTo(W - padX, topY + 4);
  ctx.stroke();

  // 中央高清叠印作品区
  const artX = padX;
  const artY = topY + 22;
  const artW = W - padX * 2;
  const artH = bottomY - artY - 22;
  renderArtworkIntoRect(ctx, artwork, artX, artY, artW, artH, 2);

  // 底部细分割线
  ctx.strokeStyle = 'rgba(155, 145, 134, 0.25)';
  ctx.beginPath();
  ctx.moveTo(padX, bottomY - 4);
  ctx.lineTo(W - padX, bottomY - 4);
  ctx.stroke();

  // 左下角主混色配方条
  const topMix = artwork.mixSummary && artwork.mixSummary[0];
  let cursorX = padX;
  const footerTextY = bottomY + 38;
  ctx.textAlign = 'left';

  if (topMix) {
    const kA = KENDAMA_MAP[topMix.fromAId];
    const kB = KENDAMA_MAP[topMix.fromBId];

    const drawDotText = (color, text) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cursorX + 9, footerTextY - 8, 9, 0, Math.PI * 2);
      ctx.fill();
      cursorX += 26;
      ctx.fillStyle = '#5D544E';
      ctx.font = '500 22px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
      ctx.fillText(text, cursorX, footerTextY);
      cursorX += ctx.measureText(text).width + 14;
    };

    drawDotText(kA ? kA.hex : '#A99EDD', kA ? kA.name : '原色A');
    ctx.fillStyle = '#9D938A';
    ctx.fillText('+', cursorX, footerTextY);
    cursorX += 24;
    drawDotText(kB ? kB.hex : '#89C2D6', kB ? kB.name : '原色B');
    ctx.fillStyle = '#9D938A';
    ctx.fillText('→', cursorX, footerTextY);
    cursorX += 32;
    drawDotText(topMix.swatch, `${topMix.name} · ${topMix.mood}`);
  } else {
    ctx.fillStyle = '#8C8279';
    ctx.font = '500 22px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
    ctx.fillText(`共压印 ${(artwork.stamps || []).length} 枚情绪原色`, padX, footerTextY);
  }

  // 右下角诗意落款
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7E746B';
  ctx.font = 'italic 22px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif';
  ctx.fillText('We All Overlap · 独行原色，交叠生色', W - padX, footerTextY);

  return canvas.toDataURL('image/png');
}

/**
 * 导出展厅竖版纪念票根高清 PNG DataURL
 */
export function exportGalleryTicketDataUrl(artwork, createdAt = null) {
  const W = 1080;
  const H = 1780;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 票根外柔和暖底
  ctx.fillStyle = '#EAE3D6';
  ctx.fillRect(0, 0, W, H);

  const marginX = 68;
  const marginY = 58;
  const cardX = marginX;
  const cardY = marginY;
  const cardW = W - marginX * 2;
  const cardH = H - marginY * 2;
  const toothR = 14;
  const toothCount = Math.floor(cardW / (toothR * 2));
  const toothStep = cardW / toothCount;

  // 绘制带上下锯齿撕边造型的展厅棉纸票根路径
  ctx.save();
  ctx.shadowColor = 'rgba(72, 58, 44, 0.16)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;

  ctx.beginPath();
  ctx.moveTo(cardX, cardY + toothR);
  for (let i = 0; i < toothCount; i++) {
    const cx = cardX + (i + 0.5) * toothStep;
    ctx.arc(cx, cardY + toothR, toothR * 0.72, Math.PI, 0, true);
  }
  ctx.lineTo(cardX + cardW, cardY + cardH - toothR);
  for (let i = toothCount - 1; i >= 0; i--) {
    const cx = cardX + (i + 0.5) * toothStep;
    ctx.arc(cx, cardY + cardH - toothR, toothR * 0.72, 0, Math.PI, true);
  }
  ctx.closePath();

  const paperTile = getPaperTextureTile();
  ctx.fillStyle = paperTile ? ctx.createPattern(paperTile, 'repeat') : '#FAF8F3';
  ctx.fill();
  ctx.restore();

  const innerX = cardX + 58;
  const innerW = cardW - 116;

  // 票头品牌与期号
  ctx.fillStyle = '#8F8479';
  ctx.font = '600 22px "SF Mono", "Consolas", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('OVERTOSS GALLERY · EDITION TICKET', innerX, cardY + 86);

  ctx.fillStyle = '#2F2927';
  ctx.font = '700 54px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  ctx.fillText('叠抛 · 重力叠印', innerX, cardY + 154);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#D97558';
  ctx.font = '700 32px "SF Mono", "Consolas", monospace';
  ctx.fillText(`NO.${padEdition(artwork.editionNumber)}`, innerX + innerW, cardY + 148);

  // 元信息行
  ctx.textAlign = 'left';
  ctx.fillStyle = '#877D73';
  ctx.font = '500 21px "SF Mono", "Consolas", monospace';
  ctx.fillText(`${formatTimestamp(createdAt)}   ·   ${artwork.playerModeLabel || '1P SOLO'}`, innerX, cardY + 196);

  // 虚线撕票线
  const drawDashedLine = (y) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 138, 126, 0.42)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(innerX, y);
    ctx.lineTo(innerX + innerW, y);
    ctx.stroke();
    ctx.restore();
  };

  drawDashedLine(cardY + 226);

  // 中部高清版画预览区
  const artY = cardY + 258;
  const artH = 680;
  ctx.save();
  ctx.strokeStyle = 'rgba(165, 152, 138, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(innerX - 2, artY - 2, innerW + 4, artH + 4);
  renderArtworkIntoRect(ctx, artwork, innerX, artY, innerW, artH, 2);
  ctx.restore();

  drawRegistrationCross(ctx, innerX + 16, artY + 16, 10);
  drawRegistrationCross(ctx, innerX + innerW - 16, artY + 16, 10);
  drawRegistrationCross(ctx, innerX + 16, artY + artH - 16, 10);
  drawRegistrationCross(ctx, innerX + innerW - 16, artY + artH - 16, 10);

  // 统计数据条
  const statsY = artY + artH + 62;
  const uniqueColors = new Set((artwork.stamps || []).map((s) => s.colorId)).size;
  const statItems = [
    { label: '压印图形', val: String((artwork.stamps || []).length) },
    { label: '色彩交叠', val: String(artwork.overlapCount || 0) },
    { label: '情绪原色', val: `${uniqueColors} / 6` },
    { label: '共创模式', val: artwork.playerModeLabel || '1P SOLO' }
  ];

  const colW = innerW / statItems.length;
  statItems.forEach((item, idx) => {
    const cx = innerX + colW * idx;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#998E83';
    ctx.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(item.label, cx, statsY);

    ctx.fillStyle = '#2F2927';
    ctx.font = '700 30px "SF Mono", "Consolas", sans-serif';
    ctx.fillText(item.val, cx, statsY + 42);
  });

  drawDashedLine(statsY + 72);

  // 叠印混色光谱配方清单
  const recipeTitleY = statsY + 120;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7C7268';
  ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('COLOR OVERPRINT RECIPE · 叠印混色谱', innerX, recipeTitleY);

  const mixes = (artwork.mixSummary || []).slice(0, 5);
  let rowY = recipeTitleY + 54;

  if (mixes.length > 0) {
    for (const m of mixes) {
      const kA = KENDAMA_MAP[m.fromAId];
      const kB = KENDAMA_MAP[m.fromBId];

      ctx.fillStyle = kA ? kA.hex : '#A99EDD';
      ctx.beginPath();
      ctx.arc(innerX + 12, rowY - 8, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = kB ? kB.hex : '#89C2D6';
      ctx.beginPath();
      ctx.arc(innerX + 30, rowY - 8, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#534B45';
      ctx.font = '500 24px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${kA ? kA.name : ''} + ${kB ? kB.name : ''}`, innerX + 54, rowY);

      ctx.fillStyle = m.swatch;
      ctx.beginPath();
      ctx.arc(innerX + innerW - 252, rowY - 8, 10, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2F2927';
      ctx.font = '600 24px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${m.name} · ${m.mood}`, innerX + innerW - 232, rowY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#9C9186';
      ctx.font = '500 20px "SF Mono", monospace';
      ctx.fillText(`×${m.count}`, innerX + innerW, rowY);

      rowY += 54;
    }
  } else {
    ctx.fillStyle = '#93897E';
    ctx.font = '500 23px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('本次为纯净单色留白版画，下次试试两色叠抛生出新情绪。', innerX, rowY);
  }

  // 底部诗意落款与复古展厅椭圆形朱红印章
  const footerY = cardY + cardH - 110;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6D645C';
  ctx.font = 'italic 26px "Noto Serif SC", "Songti SC", Georgia, serif';
  ctx.fillText('We All Overlap', innerX, footerY - 8);
  ctx.font = '500 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('独行原色，交叠生色', innerX, footerY + 28);

  // 复古椭圆纪念戳
  ctx.save();
  ctx.translate(innerX + innerW - 112, footerY + 2);
  ctx.rotate(-0.14);
  ctx.strokeStyle = 'rgba(226, 109, 86, 0.78)';
  ctx.fillStyle = 'rgba(226, 109, 86, 0.84)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 102, 48, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 92, 40, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = '700 20px "SF Mono", "Consolas", monospace';
  ctx.fillText('OVERTOSS', 0, -4);
  ctx.font = '600 15px "PingFang SC", sans-serif';
  ctx.fillText('已入档 · 检印', 0, 20);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

/**
 * 生成轻量缩略图用于本地档案柜列表展示（体积小，避免占满 localStorage）
 */
export function renderArchiveThumbnail(artwork) {
  const w = 360;
  const h = 250;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  renderArtworkIntoRect(ctx, artwork, 0, 0, w, h, 1);
  return c.toDataURL('image/jpeg', 0.76);
}
