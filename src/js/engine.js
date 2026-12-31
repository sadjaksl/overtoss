/**
 * 叠抛 OVERTOSS — 重力甩抛物理、落纸软弹压印与实时叠印检测引擎
 * 保持纯逻辑与 DOM 解耦，方便 Node 单元测试与离线高清重绘
 */

import { KENDAMA_MAP, KENDAMAS, getMixRecipe } from './palette.js';
import { FACE_MOODS, SHAPE_TYPES } from './shapes.js';

export const DEFAULT_WIDTH = 960;
export const DEFAULT_HEIGHT = 640;
export const MAX_STAMPS = 44;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 将归一化横向瞄准 aimX ∈ [0, 1] 与甩抛力度 forceNorm ∈ [0, 1]
 * 映射到画布全区域安全落点（横 11%~89%，纵 13%~86%），让轻/中/重抛覆盖上中下全部位置
 */
export function mapForceToCanvasTarget({
  width,
  height,
  aimX = 0.5,
  forceNorm = 0.5,
  jitterX = 0,
  jitterY = 0
}) {
  const safeAimX = clamp(Number.isFinite(aimX) ? aimX : 0.5, 0, 1);
  const safeForce = clamp(Number.isFinite(forceNorm) ? forceNorm : 0.5, 0, 1);

  const minX = width * 0.11;
  const maxX = width * 0.89;
  const topY = height * 0.13;
  const bottomY = height * 0.86;

  const targetX = clamp(minX + (maxX - minX) * safeAimX + jitterX, minX, maxX);
  const targetY = clamp(bottomY - (bottomY - topY) * safeForce + jitterY, topY, bottomY);
  const stampEnergy = clamp(0.42 + safeForce * 0.54, 0.38, 0.98);

  return { targetX, targetY, stampEnergy };
}

export const GRID_CELL_LABELS = [
  '',
  '↖ 左上 · 1号格',
  '↑ 正上 · 2号格',
  '↗ 右上 · 3号格',
  '↖ 左中 · 4号格',
  '↑ 正中 · 5号格',
  '↗ 右中 · 6号格',
  '↖ 左下 · 7号格',
  '↑ 正下 · 8号格',
  '↗ 右下 · 9号格'
];

/**
 * 瞬发平面甩抛 → 1~9 九宫格落点映射：
 * - dirX ∈ [-1, 1] 决定左/中/右三列（deadzone ±0.38 约 ±22° 舒适扇区，直上与手机内扣稳落中列 2/5/8）
 * - forceNorm ∈ [0, 1] 决定高度（轻力落 7/8/9 底行、中力落 4/5/6 中行、大力冲 1/2/3 顶行）
 */
export function mapPlanarFlickToGridTarget({
  width,
  height,
  dirX = 0,
  forceNorm = 0.5,
  jitterX = 0,
  jitterY = 0
}) {
  const safeDirX = clamp(Number.isFinite(dirX) ? dirX : 0, -1, 1);
  const safeForce = clamp(Number.isFinite(forceNorm) ? forceNorm : 0.5, 0, 1);

  const deadzone = 0.38;
  let col = 1; // 0=左, 1=中, 2=右
  if (safeDirX < -deadzone) col = 0;
  else if (safeDirX > deadzone) col = 2;

  let row = 1; // 0=上(1/2/3), 1=中(4/5/6), 2=下(7/8/9)
  if (safeForce >= 0.66) row = 0;
  else if (safeForce < 0.33) row = 2;

  const cell = row * 3 + col + 1;

  // 三列中心分布在 20% / 50% / 80%，并按偏转幅度微调列内位置，手感更细腻自然
  const colCenters = [0.20, 0.50, 0.80];
  let subOffset = 0;
  if (col === 0) {
    const excess = (Math.abs(safeDirX) - deadzone) / (1 - deadzone);
    subOffset = (0.5 - excess) * 0.10; // 越明显向左越靠近左边缘
  } else if (col === 2) {
    const excess = (Math.abs(safeDirX) - deadzone) / (1 - deadzone);
    subOffset = (excess - 0.5) * 0.10; // 越明显向右越靠近右边缘
  } else {
    subOffset = (safeDirX / deadzone) * 0.05;
  }

  const minX = width * 0.11;
  const maxX = width * 0.89;
  const topY = height * 0.15;
  const bottomY = height * 0.84;

  const targetX = clamp(width * (colCenters[col] + subOffset) + jitterX, minX, maxX);
  const targetY = clamp(bottomY - (bottomY - topY) * safeForce + jitterY, topY, bottomY);
  const stampEnergy = clamp(0.42 + safeForce * 0.54, 0.38, 0.98);

  return {
    cell,
    row,
    col,
    label: GRID_CELL_LABELS[cell] || `${cell}号格`,
    targetX,
    targetY,
    stampEnergy
  };
}

export class OvertossEngine {
  constructor(options = {}) {
    this.width = options.width || DEFAULT_WIDTH;
    this.height = options.height || DEFAULT_HEIGHT;
    this.onStampLanded = options.onStampLanded || null;
    this.onOverlap = options.onOverlap || null;
    this.onTossLaunched = options.onTossLaunched || null;

    this.stamps = [];
    this.projectiles = [];
    this.particles = [];
    this.discoveredMixes = new Map(); // key -> { recipe, count, lastAt }
    this.latestMix = null;
    this.editionNumber = options.editionNumber || 1;
    this.playerModeLabel = '1P SOLO';
    this.tossCount = 0;
    this.overlapCount = 0;
    this.clock = 0;
    this._idSeq = 1;
    this._shapeCursor = 0;
  }

  /**
   * 视口尺寸变化时等比平移映射现有印记，避免切换横竖屏时图形错位出界
   */
  resize(nextWidth, nextHeight) {
    if (!nextWidth || !nextHeight) return;
    if (nextWidth === this.width && nextHeight === this.height) return;

    const sx = nextWidth / this.width;
    const sy = nextHeight / this.height;
    const sr = Math.sqrt(sx * sy);

    for (const st of this.stamps) {
      st.x = clamp(st.x * sx, 36, nextWidth - 36);
      st.y = clamp(st.y * sy, 36, nextHeight - 36);
      st.radius = clamp(st.radius * sr, 34, Math.min(nextWidth, nextHeight) * 0.23);
      st.spriteDirty = true;
    }

    for (const p of this.projectiles) {
      p.startX *= sx;
      p.startY *= sy;
      p.targetX = clamp(p.targetX * sx, 36, nextWidth - 36);
      p.targetY = clamp(p.targetY * sy, 36, nextHeight - 36);
    }

    this.width = nextWidth;
    this.height = nextHeight;
  }

  setPlayerMode(label) {
    this.playerModeLabel = label || '1P SOLO';
  }

  /**
   * 发起一次重力抛物甩抛
   * 支持：触屏/鼠标滑动、轻点直抛、摄像头抛物、体感甩抛与模拟多人
   */
  launchToss({
    colorId,
    startX,
    startY,
    vx = 0,
    vy = -780,
    targetX = null,
    targetY = null,
    energy = null,
    source = 'manual'
  }) {
    const kendama = KENDAMA_MAP[colorId] || KENDAMAS[0];
    const safeStartX = Number.isFinite(startX) ? startX : this.width * 0.5;
    const safeStartY = Number.isFinite(startY) ? startY : this.height * 0.86;
    const safeVx = Number.isFinite(vx) ? clamp(vx, -1400, 1400) : 0;
    const safeVy = Number.isFinite(vy) ? clamp(vy, -1800, 600) : -780;

    // 计算抛物能量 [0.25, 1.0]
    const speed = Math.hypot(safeVx, safeVy);
    const computedEnergy = energy != null
      ? clamp(energy, 0.2, 1.0)
      : clamp(speed / 1250, 0.28, 1.0);

    // 决定印章尺寸与形态（展陈级饱满比例）
    const baseMin = Math.min(this.width, this.height);
    const radius = clamp(
      baseMin * (0.125 + computedEnergy * 0.068 + (Math.random() - 0.5) * 0.025),
      44,
      baseMin * 0.22
    );

    const marginX = Math.max(58, radius * 0.85);
    const marginY = Math.max(58, radius * 0.85);

    // 计算目标落点：若未显式指定则按抛物速度矢量自然映射进画纸安全区
    let landX = targetX;
    let landY = targetY;
    if (!Number.isFinite(landX) || !Number.isFinite(landY)) {
      const flightScale = 0.36 + computedEnergy * 0.24;
      landX = safeStartX + safeVx * flightScale + (Math.random() - 0.5) * 44;
      landY = safeStartY + safeVy * flightScale + (Math.random() - 0.5) * 38;
    }

    // 轻微防重叠中心堆叠：若与已有印记圆心几乎完全重合，柔偏移出优雅局部交叠
    const tooClose = this.stamps.find((st) => Math.hypot(st.x - landX, st.y - landY) < 28);
    if (tooClose) {
      const ang = Math.random() * Math.PI * 2;
      const shift = Math.min(radius * 0.52, 42);
      landX += Math.cos(ang) * shift;
      landY += Math.sin(ang) * shift;
    }

    landX = clamp(landX, marginX, this.width - marginX);
    landY = clamp(landY, marginY, this.height - marginY);

    // 挑选形态：偏向该剑玉偏好形态，同时避免连续两次完全同形
    const pool = kendama.preferredShapes || SHAPE_TYPES;
    const shapeType = pool[(this._shapeCursor++ + Math.floor(Math.random() * 2)) % pool.length];

    const duration = clamp(0.42 + computedEnergy * 0.26, 0.38, 0.74);
    const arcHeight = clamp(90 + computedEnergy * 165, 85, this.height * 0.42);

    const proj = {
      id: this._idSeq++,
      colorId: kendama.id,
      hex: kendama.hex,
      shapeType,
      radius,
      startX: clamp(safeStartX, 16, this.width - 16),
      startY: clamp(safeStartY, 16, this.height + 40),
      targetX: landX,
      targetY: landY,
      x: safeStartX,
      y: safeStartY,
      arcHeight,
      duration,
      elapsed: 0,
      spin: (Math.random() - 0.5) * 0.9,
      targetRotation: (Math.random() - 0.5) * 0.58,
      energy: computedEnergy,
      source,
      trail: []
    };

    this.projectiles.push(proj);
    this.tossCount += 1;

    if (this.onTossLaunched) {
      this.onTossLaunched(proj);
    }

    return proj;
  }

  /**
   * 检测新印记与所有已有异色印记的重叠情况
   */
  detectOverlaps(newStamp, existingStamps = this.stamps) {
    const matches = [];
    for (const other of existingStamps) {
      if (other.id === newStamp.id) continue;
      if (other.colorId === newStamp.colorId) continue;

      const dx = newStamp.x - other.x;
      const dy = newStamp.y - other.y;
      const dist = Math.hypot(dx, dy);
      const threshold = (newStamp.radius + other.radius) * 0.88;

      if (dist < threshold) {
        const overlapRatio = 1 - dist / threshold;
        matches.push({
          other,
          dist,
          overlapRatio,
          midX: (newStamp.x + other.x) * 0.5,
          midY: (newStamp.y + other.y) * 0.5
        });
      }
    }

    matches.sort((a, b) => b.overlapRatio - a.overlapRatio);
    return matches;
  }

  /**
   * 落地定影并处理叠印配色与表情反馈
   */
  _commitProjectile(proj) {
    const mood = FACE_MOODS[Math.floor(Math.random() * FACE_MOODS.length)];
    const seed = (proj.id * 7919 + Math.floor(proj.targetX * 13) + Math.floor(proj.targetY * 31)) >>> 0;

    const stamp = {
      id: proj.id,
      colorId: proj.colorId,
      hex: proj.hex,
      shapeType: proj.shapeType,
      x: proj.targetX,
      y: proj.targetY,
      radius: proj.radius,
      rotation: proj.targetRotation,
      seed,
      mood,
      // 落纸阻尼软弹动画状态
      springPhase: 0,
      scaleX: 1.24,
      scaleY: 0.78,
      scaleVelX: 0,
      scaleVelY: 0,
      breathOffset: Math.random() * Math.PI * 2,
      blinkTimer: 1.8 + Math.random() * 3.8,
      blinkElapsed: 0,
      reactionTimer: 0,
      sprite: null,
      spriteDirty: true
    };

    const overlaps = this.detectOverlaps(stamp, this.stamps);

    this.stamps.push(stamp);
    if (this.stamps.length > MAX_STAMPS) {
      this.stamps.shift();
    }

    // 落纸细微墨点飞溅
    this._spawnParticles(stamp.x, stamp.y, stamp.hex, 7, stamp.radius * 0.45);

    let primaryRecipe = null;
    if (overlaps.length > 0) {
      this.overlapCount += overlaps.length;
      const top = overlaps[0];
      primaryRecipe = getMixRecipe(stamp.colorId, top.other.colorId);

      if (primaryRecipe) {
        this.latestMix = primaryRecipe;
        const prev = this.discoveredMixes.get(primaryRecipe.key);
        this.discoveredMixes.set(primaryRecipe.key, {
          recipe: primaryRecipe,
          count: (prev ? prev.count : 0) + 1,
          lastAt: this.clock
        });

        // 双方微弹 + 惊喜笑脸反馈 + 混色火花微粒
        stamp.reactionTimer = 1.65;
        for (const hit of overlaps.slice(0, 3)) {
          hit.other.reactionTimer = 1.65;
          hit.other.scaleX = 1.14;
          hit.other.scaleY = 0.88;
        }
        this._spawnParticles(top.midX, top.midY, primaryRecipe.swatch, 12, 26);

        if (this.onOverlap) {
          this.onOverlap({ stamp, other: top.other, recipe: primaryRecipe, midX: top.midX, midY: top.midY });
        }
      }
    }

    if (this.onStampLanded) {
      this.onStampLanded({ stamp, primaryRecipe });
    }

    return { stamp, overlaps, primaryRecipe };
  }

  _spawnParticles(x, y, hex, count, spread) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const spd = 42 + Math.random() * 110;
      this.particles.push({
        x: x + (Math.random() - 0.5) * spread * 0.3,
        y: y + (Math.random() - 0.5) * spread * 0.3,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 24,
        r: 2.2 + Math.random() * 3.4,
        hex,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35
      });
    }
  }

  /**
   * 轻触画布上已有图形触发柔和果冻互动，不改变版画构图
   */
  pokeAt(x, y) {
    for (let i = this.stamps.length - 1; i >= 0; i--) {
      const st = this.stamps[i];
      if (Math.hypot(x - st.x, y - st.y) <= st.radius * 0.96) {
        st.scaleX = 1.16;
        st.scaleY = 0.86;
        st.reactionTimer = 1.15;
        return st;
      }
    }
    return null;
  }

  /**
   * 推进一帧仿真（dt 单位秒）
   */
  step(dt) {
    const safeDt = clamp(dt, 0.001, 0.05);
    this.clock += safeDt;

    // 1. 更新飞行中抛物线剑玉
    const remaining = [];
    for (const p of this.projectiles) {
      p.elapsed += safeDt;
      const t = clamp(p.elapsed / p.duration, 0, 1);

      // 水平匀速缓动 + 竖直抛物弧线
      const easeX = 1 - Math.pow(1 - t, 1.35);
      const linearY = p.startY + (p.targetY - p.startY) * t;
      const parabola = 4 * t * (1 - t) * p.arcHeight;

      p.x = p.startX + (p.targetX - p.startX) * easeX;
      p.y = linearY - parabola;

      p.trail.push({ x: p.x, y: p.y, t });
      if (p.trail.length > 14) p.trail.shift();

      if (t >= 1) {
        this._commitProjectile(p);
      } else {
        remaining.push(p);
      }
    }
    this.projectiles = remaining;

    // 2. 更新已定印图形阻尼弹簧与眨眼/表情计时
    const stiffness = 195;
    const damping = 13.5;
    for (const st of this.stamps) {
      const ax = (1 - st.scaleX) * stiffness - st.scaleVelX * damping;
      const ay = (1 - st.scaleY) * stiffness - st.scaleVelY * damping;
      st.scaleVelX += ax * safeDt;
      st.scaleVelY += ay * safeDt;
      st.scaleX += st.scaleVelX * safeDt;
      st.scaleY += st.scaleVelY * safeDt;

      if (st.reactionTimer > 0) {
        st.reactionTimer = Math.max(0, st.reactionTimer - safeDt);
      }

      st.blinkTimer -= safeDt;
      if (st.blinkTimer <= 0) {
        st.blinkElapsed += safeDt;
        if (st.blinkElapsed >= 0.14) {
          st.blinkElapsed = 0;
          st.blinkTimer = 2.6 + Math.random() * 4.4;
        }
      }
    }

    // 3. 更新墨点微粒
    const aliveParticles = [];
    for (const pt of this.particles) {
      pt.life += safeDt;
      if (pt.life < pt.maxLife) {
        pt.x += pt.vx * safeDt;
        pt.y += pt.vy * safeDt;
        pt.vy += 180 * safeDt;
        pt.vx *= 0.96;
        aliveParticles.push(pt);
      }
    }
    this.particles = aliveParticles;
  }

  /**
   * 序列化当前作品（用于本地档案持久化与随时无损重绘双格式出票）
   */
  serializeArtwork() {
    return {
      width: this.width,
      height: this.height,
      editionNumber: this.editionNumber,
      playerModeLabel: this.playerModeLabel,
      tossCount: this.tossCount,
      overlapCount: this.overlapCount,
      latestMixKey: this.latestMix ? this.latestMix.key : null,
      mixSummary: Array.from(this.discoveredMixes.values())
        .sort((a, b) => b.count - a.count)
        .map((m) => ({
          key: m.recipe.key,
          fromAId: m.recipe.fromA.id,
          fromBId: m.recipe.fromB.id,
          name: m.recipe.name,
          mood: m.recipe.mood,
          swatch: m.recipe.swatch,
          count: m.count
        })),
      stamps: this.stamps.map((st) => ({
        id: st.id,
        colorId: st.colorId,
        hex: st.hex,
        shapeType: st.shapeType,
        x: st.x,
        y: st.y,
        radius: st.radius,
        rotation: st.rotation,
        seed: st.seed,
        mood: st.mood
      }))
    };
  }

  reset({ incrementEdition = false } = {}) {
    this.stamps = [];
    this.projectiles = [];
    this.particles = [];
    this.discoveredMixes.clear();
    this.latestMix = null;
    this.tossCount = 0;
    this.overlapCount = 0;
    if (incrementEdition) {
      this.editionNumber += 1;
    }
  }
}
