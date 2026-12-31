/**
 * 叠抛 OVERTOSS V2 — 纯物理与全画布落点映射算法（零 DOM 依赖，便于单元测试）
 * - 支持 AI 摄像头全画布方向/速度落点映射
 * - 支持瞬发平面体感 1~9 九宫格落点映射
 * - 支持「快抛起、浮缓下落」双阶段重力抛物线计算，精准落入目标并留出充裕的接球开彩蛋窗口
 */

export function clampNum(v, min, max) {
  return Math.max(min, Math.min(max, v));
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
 * 摄像头挥动方向 aimX ∈ [0,1] + 力度 forceNorm ∈ [0,1] → 海报安全区全画布落点
 */
export function mapForceToCanvasTarget({
  width,
  height,
  aimX = 0.5,
  forceNorm = 0.5,
  jitterX = 0,
  jitterY = 0
}) {
  const safeAimX = clampNum(Number.isFinite(aimX) ? aimX : 0.5, 0, 1);
  const safeForce = clampNum(Number.isFinite(forceNorm) ? forceNorm : 0.5, 0, 1);

  const minX = width * 0.14;
  const maxX = width * 0.86;
  const topY = height * 0.19;
  const bottomY = height * 0.77;

  const targetX = clampNum(minX + (maxX - minX) * safeAimX + jitterX, minX, maxX);
  const targetY = clampNum(bottomY - (bottomY - topY) * safeForce + jitterY, topY, bottomY);
  const stampEnergy = clampNum(0.45 + safeForce * 0.52, 0.40, 0.98);

  return { targetX, targetY, stampEnergy };
}

/**
 * 手机瞬发体感 → 1~9 九宫格全画布落点
 */
export function mapPlanarFlickToGridTarget({
  width,
  height,
  dirX = 0,
  forceNorm = 0.5,
  jitterX = 0,
  jitterY = 0
}) {
  const safeDirX = clampNum(Number.isFinite(dirX) ? dirX : 0, -1, 1);
  const safeForce = clampNum(Number.isFinite(forceNorm) ? forceNorm : 0.5, 0, 1);

  const deadzone = 0.38;
  let col = 1;
  if (safeDirX < -deadzone) col = 0;
  else if (safeDirX > deadzone) col = 2;

  let row = 1;
  if (safeForce >= 0.66) row = 0;
  else if (safeForce < 0.33) row = 2;

  const cell = row * 3 + col + 1;
  const colCenters = [0.22, 0.50, 0.78];
  let subOffset = 0;
  if (col === 0) {
    const excess = (Math.abs(safeDirX) - deadzone) / (1 - deadzone);
    subOffset = (0.5 - excess) * 0.08;
  } else if (col === 2) {
    const excess = (Math.abs(safeDirX) - deadzone) / (1 - deadzone);
    subOffset = (excess - 0.5) * 0.08;
  } else {
    subOffset = (safeDirX / deadzone) * 0.05;
  }

  const minX = width * 0.14;
  const maxX = width * 0.86;
  const topY = height * 0.20;
  const bottomY = height * 0.76;

  const targetX = clampNum(width * (colCenters[col] + subOffset) + jitterX, minX, maxX);
  const targetY = clampNum(bottomY - (bottomY - topY) * safeForce + jitterY, topY, bottomY);
  const stampEnergy = clampNum(0.45 + safeForce * 0.52, 0.40, 0.98);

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

/**
 * 为「起抛点 -> 目标落印点」计算双阶段重力初速度（快上抛 + 纸片浮缓下落接球窗）：
 * - 上升重力 gravityUp 干脆有力（~0.34s–0.52s 冲顶）
 * - 过最高点后转为轻盈浮缓重力 gravityDown（~0.62s–0.85s 发光环接球窗），既方便触屏点环，
 *   也留足摄像头「下收接球」与手机体感「回顿接球」的自然节奏窗口！
 */
export function computeArcVelocityForTarget({
  width,
  height,
  startX,
  startY,
  targetX,
  targetY
}) {
  const safeW = Math.max(240, Number.isFinite(width) ? width : 960);
  const safeH = Math.max(240, Number.isFinite(height) ? height : 640);
  const sx = clampNum(Number.isFinite(startX) ? startX : safeW * 0.5, safeW * 0.10, safeW * 0.90);
  const sy = clampNum(Number.isFinite(startY) ? startY : safeH * 0.84, safeH * 0.22, safeH * 0.92);
  const tx = clampNum(Number.isFinite(targetX) ? targetX : sx, safeW * 0.14, safeW * 0.86);
  const ty = clampNum(Number.isFinite(targetY) ? targetY : safeH * 0.48, safeH * 0.18, safeH * 0.78);

  // 最高点至少高于目标落印点一段柔和下落距离，确保每个落点都能优雅亮起接球环
  const minDrop = Math.max(54, safeH * 0.14);
  const apexY = Math.max(safeH * 0.08, Math.min(sy - 52, ty - minDrop));
  const riseDist = Math.max(48, sy - apexY);
  const dropDist = Math.max(42, ty - apexY);

  const gravityUp = safeH * 2.55;    // px / s²
  const gravityDown = safeH * 0.52;  // px / s²（纸片浮缓下落，提供 ~0.65–0.88s 黄金接球窗）

  const vy = -Math.sqrt(2 * gravityUp * riseDist);
  const tUp = Math.abs(vy) / gravityUp;
  const tDown = Math.sqrt((2 * dropDist) / gravityDown);
  const totalTime = Math.max(0.55, tUp + tDown);
  const vx = (tx - sx) / totalTime;

  return {
    startX: sx,
    startY: sy,
    landX: tx,
    landY: ty,
    apexY,
    vx,
    vy,
    gravityUp,
    gravityDown,
    tUp,
    tDown,
    totalTime
  };
}
