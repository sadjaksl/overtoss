import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  KENDAMAS,
  getAllMixRecipes,
  getMixRecipe,
  multiplyHex
} from '../src/js/palette.js';
import { OvertossEngine, mapForceToCanvasTarget, mapPlanarFlickToGridTarget } from '../src/js/engine.js';
import { ArchiveStore } from '../src/js/archive.js';
import {
  computeCameraFlickTarget,
  extractHandFocusPoint,
  LAUNCH_LINE_Y,
  stepStrictLineLauncher
} from '../src/js/inputs/cameraTracker.js';
import {
  SENSITIVITY_THRESHOLDS,
  normalizeMotionForce,
  computePlanarFlickDirX,
  MotionTossController
} from '../src/js/inputs/motionToss.js';
import { buildStandalone } from '../scripts/build-standalone.mjs';

test('6 支情绪剑玉与全部 15 组两两叠印配方对称完备', () => {
  assert.equal(KENDAMAS.length, 6);
  const all = getAllMixRecipes();
  assert.equal(all.length, 15);

  for (let i = 0; i < KENDAMAS.length; i++) {
    assert.equal(getMixRecipe(KENDAMAS[i].id, KENDAMAS[i].id), null);
    for (let j = i + 1; j < KENDAMAS.length; j++) {
      const a = KENDAMAS[i].id;
      const b = KENDAMAS[j].id;
      const ab = getMixRecipe(a, b);
      const ba = getMixRecipe(b, a);
      assert.ok(ab, `Missing recipe for ${a} + ${b}`);
      assert.deepEqual(ab.name, ba.name);
      assert.deepEqual(ab.mood, ba.mood);
      assert.match(ab.swatch, /^#[0-9A-Fa-f]{6}$/);
    }
  }

  // 精确核对参考图核心配方
  const starry = getMixRecipe('wisteria', 'mist');
  assert.equal(starry.name, '星夜靛蓝');
  assert.equal(starry.mood, '深呼吸');

  // 正片叠底输出合法色值
  const mul = multiplyHex('#A99EDD', '#89C2D6');
  assert.match(mul, /^#[0-9A-F]{6}$/);
});

test('物理甩抛在极端速度/角度下安全落入画纸且不出现 NaN', () => {
  const engine = new OvertossEngine({ width: 960, height: 640 });

  const cases = [
    { colorId: 'coral', startX: 480, startY: 600, vx: 99999, vy: -99999 },
    { colorId: 'mint', startX: -200, startY: 900, vx: -5000, vy: 5000 },
    { colorId: 'butter', startX: NaN, startY: NaN, vx: NaN, vy: NaN }
  ];

  for (const c of cases) {
    const p = engine.launchToss(c);
    assert.ok(Number.isFinite(p.targetX) && Number.isFinite(p.targetY));
    assert.ok(p.targetX >= 36 && p.targetX <= engine.width - 36);
    assert.ok(p.targetY >= 36 && p.targetY <= engine.height - 36);
  }

  // 推进足够时间使所有抛物落纸定影
  for (let i = 0; i < 60; i++) {
    engine.step(0.03);
  }

  assert.equal(engine.projectiles.length, 0);
  assert.equal(engine.stamps.length, 3);
  for (const st of engine.stamps) {
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.y) && Number.isFinite(st.radius));
  }
});

test('叠印重叠检测准确区分相交异色与分离图形，并正确累加混色谱', () => {
  let overlapEvents = 0;
  const engine = new OvertossEngine({
    width: 960,
    height: 640,
    onOverlap: () => {
      overlapEvents += 1;
    }
  });

  // 投入第一颗：紫藤微风在中心偏左
  engine.launchToss({ colorId: 'wisteria', startX: 400, startY: 580, targetX: 400, targetY: 320, energy: 0.6 });
  for (let i = 0; i < 40; i++) engine.step(0.03);
  assert.equal(engine.stamps.length, 1);
  assert.equal(overlapEvents, 0);

  // 投入第二颗：雾蓝海盐落在很远位置（不重叠）
  engine.launchToss({ colorId: 'mist', startX: 800, startY: 580, targetX: 820, targetY: 320, energy: 0.6 });
  for (let i = 0; i < 40; i++) engine.step(0.03);
  assert.equal(engine.stamps.length, 2);
  assert.equal(overlapEvents, 0);

  // 投入第三颗：雾蓝海盐紧邻紫藤微风（触发 星夜靛蓝 · 深呼吸）
  engine.launchToss({ colorId: 'mist', startX: 430, startY: 580, targetX: 440, targetY: 325, energy: 0.6 });
  for (let i = 0; i < 40; i++) engine.step(0.03);
  assert.equal(engine.stamps.length, 3);
  assert.equal(overlapEvents, 1);
  assert.equal(engine.latestMix.name, '星夜靛蓝');
  assert.equal(engine.overlapCount, 1);

  const serialized = engine.serializeArtwork();
  assert.equal(serialized.stamps.length, 3);
  assert.equal(serialized.mixSummary[0].name, '星夜靛蓝');
});

test('本地档案柜持久化与期号递增逻辑正确', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v))
  };

  const store = new ArchiveStore(mockStorage);
  assert.equal(store.getNextEditionNumber(), 1);
  assert.equal(store.list().length, 0);

  const saved = store.save(
    {
      width: 960,
      height: 640,
      editionNumber: 1,
      playerModeLabel: '1P SOLO',
      overlapCount: 2,
      mixSummary: [{ name: '星夜靛蓝', mood: '深呼吸', swatch: '#5E79B8', count: 2 }],
      stamps: []
    },
    'data:image/jpeg;base64,test'
  );

  assert.equal(store.getNextEditionNumber(), 2);
  assert.equal(store.list().length, 1);
  assert.equal(store.list()[0].topMixLabel, '星夜靛蓝 · 深呼吸');

  store.remove(saved.id);
  assert.equal(store.list().length, 0);
});

test('单文件打包产物零外链且内联脚本通过语法检查', () => {
  const { outputFile, sizeBytes } = buildStandalone();
  assert.ok(fs.existsSync(outputFile));
  assert.ok(sizeBytes > 20_000, 'Standalone bundle unexpectedly small');

  const html = fs.readFileSync(outputFile, 'utf8');
  assert.ok(!html.includes('./src/styles.css'), 'CSS link should be inlined');
  assert.ok(!html.includes('./src/js/main.js'), 'JS module link should be inlined');
  assert.ok(!/https?:\/\/fonts\.googleapis\.com/i.test(html), 'Must not depend on external CDN fonts');

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Inline script block must exist');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1], { filename: path.basename(outputFile) }));
});

test('AI 21 点手部关键点提取与严格「一越线发一球」彻底杜绝上方连发误触', () => {
  assert.equal(LAUNCH_LINE_Y, 0.80);

  // 1. 21 点骨架提取：指尖取 #8，拳头取掌心核心，无手返回 null（绝不误追人脸/鼻子）
  const fakeHand = Array.from({ length: 21 }, (_, idx) => ({
    x: idx === 8 ? 0.2 : 0.4,
    y: idx === 8 ? 0.3 : 0.6,
    z: 0
  }));
  const tip = extractHandFocusPoint(fakeHand, 'fingertip', true);
  assert.ok(Math.abs(tip.nx - 0.8) < 1e-6 && Math.abs(tip.ny - 0.3) < 1e-6);
  const fist = extractHandFocusPoint(fakeHand, 'fist', false);
  assert.ok(Math.abs(fist.nx - 0.4) < 1e-6 && Math.abs(fist.ny - 0.6) < 1e-6);
  assert.equal(extractHandFocusPoint([], 'fingertip', true), null);

  // 2. 手一直在虚线上方（0.55 -> 0.25）晃动，未从底部 1/5 虚线下方上膛 -> 绝不误发球！
  let st = { armed: false, cooldownUntil: 0, flick: null, lostFrames: 0 };
  let res = stepStrictLineLauncher(st, { nx: 0.5, ny: 0.55, prevX: null, prevY: null, dt: 0.03, now: 100 });
  st = res.state;
  assert.equal(st.armed, false);
  res = stepStrictLineLauncher(st, { nx: 0.45, ny: 0.35, prevX: 0.5, prevY: 0.55, dt: 0.05, now: 150 });
  st = res.state;
  assert.equal(res.fired, null);
  assert.equal(st.flick, null, 'Waving above dashed line without arming below 80% must NEVER fire');

  // 3. 手放回虚线下方（0.86）-> 上膛 armed = true；随后向左上轻挥过线 -> 精准发射 1 球并立刻解除上膛！
  res = stepStrictLineLauncher(st, { nx: 0.5, ny: 0.86, prevX: 0.45, prevY: 0.72, dt: 0.04, now: 300 });
  st = res.state;
  assert.equal(st.armed, true);

  res = stepStrictLineLauncher(st, { nx: 0.44, ny: 0.76, prevX: 0.5, prevY: 0.86, dt: 0.05, now: 350 });
  st = res.state;
  assert.equal(st.armed, false, 'Must disarm immediately upon starting flick');
  assert.ok(st.flick !== null);

  // 继续轻微上移到 0.71 再回落 0.75 -> 触发发射第 1 球（左下方）
  res = stepStrictLineLauncher(st, { nx: 0.41, ny: 0.71, prevX: 0.44, prevY: 0.76, dt: 0.05, now: 400 });
  st = res.state;
  res = stepStrictLineLauncher(st, { nx: 0.40, ny: 0.75, prevX: 0.41, prevY: 0.71, dt: 0.05, now: 450 });
  st = res.state;
  assert.ok(res.fired, 'Crossing upward from below 80% must fire exactly 1 ball');
  assert.ok(res.fired.aimX < 0.42, `Left flick aimX=${res.fired.aimX}`);
  assert.equal(st.armed, false);

  // 4. 冷却结束后手仍停在虚线上方剧烈上挥（0.60 -> 0.20）-> 未落回底线，绝不连发第 2 球！
  res = stepStrictLineLauncher(st, { nx: 0.5, ny: 0.60, prevX: 0.40, prevY: 0.70, dt: 0.04, now: 1200 });
  st = res.state;
  res = stepStrictLineLauncher(st, { nx: 0.7, ny: 0.20, prevX: 0.5, prevY: 0.60, dt: 0.05, now: 1250 });
  st = res.state;
  assert.equal(res.fired, null);
  assert.equal(st.flick, null, 'Must NOT autofire again until returning below 80% line');

  // 5. 手落回 80% 虚线下方（0.85）重新上膛 -> 向右上高速挥过线 -> 发射第 2 球到右上方！
  res = stepStrictLineLauncher(st, { nx: 0.52, ny: 0.85, prevX: 0.6, prevY: 0.70, dt: 0.05, now: 1400 });
  st = res.state;
  assert.equal(st.armed, true);
  res = stepStrictLineLauncher(st, { nx: 0.64, ny: 0.72, prevX: 0.52, prevY: 0.85, dt: 0.05, now: 1450 });
  st = res.state;
  res = stepStrictLineLauncher(st, { nx: 0.78, ny: 0.08, prevX: 0.64, prevY: 0.72, dt: 0.08, now: 1530 });
  st = res.state;
  assert.ok(res.fired, 'Second clean crossing after re-arming must fire');
  assert.ok(res.fired.aimX > 0.68 && res.fired.forceNorm > 0.85);
});

test('瞬发平面甩抛 1~9 九宫格全区域落点与摄像头速度全高映射精准', () => {
  const W = 390;
  const H = 560;
  const th = SENSITIVITY_THRESHOLDS.medium;

  // 1. 验证 1~9 全部 9 个格子：左列(1/4/7)、中列(2/5/8)、右列(3/6/9) × 力度(重/中/轻)
  const cases = [
    { dirX: -0.72, forceNorm: 0.92, expectedCell: 1 },
    { dirX: 0.05, forceNorm: 0.92, expectedCell: 2 },
    { dirX: 0.72, forceNorm: 0.92, expectedCell: 3 },
    { dirX: -0.72, forceNorm: 0.50, expectedCell: 4 },
    { dirX: -0.08, forceNorm: 0.50, expectedCell: 5 },
    { dirX: 0.72, forceNorm: 0.50, expectedCell: 6 },
    { dirX: -0.72, forceNorm: 0.12, expectedCell: 7 },
    { dirX: 0.0, forceNorm: 0.12, expectedCell: 8 },
    { dirX: 0.72, forceNorm: 0.12, expectedCell: 9 }
  ];

  for (const c of cases) {
    const res = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: c.dirX, forceNorm: c.forceNorm });
    assert.equal(res.cell, c.expectedCell, `dirX=${c.dirX}, force=${c.forceNorm} should hit cell ${c.expectedCell}, got ${res.cell}`);
  }

  // 精确核对用户举例：往左上大力落 1 号格（左上），力度减小仍往左上落 4 号格（左中），再轻落 7 号格（左下）
  const hardLeft = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: -0.7, forceNorm: normalizeMotionForce(th * 2.5, th) });
  const midLeft = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: -0.7, forceNorm: normalizeMotionForce(th * 1.65, th) });
  const lightLeft = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: -0.7, forceNorm: normalizeMotionForce(th * 1.05, th) });
  assert.equal(hardLeft.cell, 1);
  assert.equal(midLeft.cell, 4);
  assert.equal(lightLeft.cell, 7);
  assert.ok(hardLeft.targetY < midLeft.targetY && midLeft.targetY < lightLeft.targetY);
  assert.ok(lightLeft.targetY > H * 0.72 && hardLeft.targetY < H * 0.25);

  // 2. 左右镜像反转逻辑准确
  const leftDir = computePlanarFlickDirX({ impX: -0.6, impY: 0.7, gyroSum: 0, mirrorX: false });
  const mirrored = computePlanarFlickDirX({ impX: -0.6, impY: 0.7, gyroSum: 0, mirrorX: true });
  assert.ok(leftDir < -0.5);
  assert.equal(mirrored, -leftDir);

  // 3. 摄像头挥指方向（左/中/右）+ 速度（慢/中/快）映射到画布全区域
  const camLowLeft = computeCameraFlickTarget({ flickVx: -0.42, flickVy: -0.32, peakSpeed: 0.52, startX: 0.45, apexY: 0.72 });
  const camMidCenter = computeCameraFlickTarget({ flickVx: 0.02, flickVy: -1.60, peakSpeed: 1.60, startX: 0.50, apexY: 0.44 });
  const camTopRight = computeCameraFlickTarget({ flickVx: 2.1, flickVy: -2.0, peakSpeed: 2.95, startX: 0.55, apexY: 0.12 });
  const tLowLeft = mapForceToCanvasTarget({ width: W, height: H, aimX: camLowLeft.aimX, forceNorm: camLowLeft.forceNorm });
  const tMidCenter = mapForceToCanvasTarget({ width: W, height: H, aimX: camMidCenter.aimX, forceNorm: camMidCenter.forceNorm });
  const tTopRight = mapForceToCanvasTarget({ width: W, height: H, aimX: camTopRight.aimX, forceNorm: camTopRight.forceNorm });
  assert.ok(tLowLeft.targetX < W * 0.36 && tLowLeft.targetY > H * 0.74, `Low-left flick landed at (${tLowLeft.targetX}, ${tLowLeft.targetY})`);
  assert.ok(tMidCenter.targetX > W * 0.40 && tMidCenter.targetX < W * 0.60 && tMidCenter.targetY > H * 0.40 && tMidCenter.targetY < H * 0.60);
  assert.ok(tTopRight.targetX > W * 0.68 && tTopRight.targetY < H * 0.20, `Top-right flick landed at (${tTopRight.targetX}, ${tTopRight.targetY})`);
});

test('瞬发体感首半波积分免疫急停回刹反向力，且防回手冷却生效', async () => {
  const fired = [];
  const ctrl = new MotionTossController({
    onToss: (evt) => fired.push(evt)
  });
  ctrl.active = true;
  ctrl.mirrorX = false;

  // 模拟一次往左上（↖）的大力瞬发甩抛：
  // 1) 起手爬坡（-X 左、+Y 上）
  ctrl._handleMotion({ acceleration: { x: -4.2, y: 3.8, z: 0.5 }, rotationRate: { alpha: 60, beta: 0, gamma: -20 } });
  // 2) 越过触发阈值继续向左上方加速
  ctrl._handleMotion({ acceleration: { x: -10.5, y: 8.6, z: 0.8 }, rotationRate: { alpha: 110, beta: 0, gamma: -40 } });
  assert.equal(fired.length, 0, 'Should wait briefly to capture peak & lock onset lobe');
  // 3) 急停回刹阶段出现极强反向加速度（+X 右 24 m/s²，比起手还强！）
  ctrl._handleMotion({ acceleration: { x: 24.0, y: -18.0, z: -1.0 }, rotationRate: { alpha: -140, beta: 0, gamma: 60 } });

  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 1);
  // 关键验证：方向必须锁定为起手的“左（dirX < -0.35）”，绝不能被更强的急停回刹反转成右！
  assert.ok(fired[0].dirX < -0.35, `Braking deceleration must NOT flip direction; got dirX=${fired[0].dirX}`);
  // 同时峰值力度应反映大力甩抛 -> 落入 1 号格（左上）
  assert.ok(fired[0].forceNorm > 0.85, `Expected strong forceNorm > 0.85, got ${fired[0].forceNorm}`);
  const hit = mapPlanarFlickToGridTarget({ width: 390, height: 560, dirX: fired[0].dirX, forceNorm: fired[0].forceNorm });
  assert.equal(hit.cell, 1);

  // 4) 紧接着 150ms 后模拟收手拉回动作 -> 必须在 650ms 冷却期内被屏蔽，不产生误抛
  await new Promise((r) => setTimeout(r, 50));
  ctrl._handleMotion({ acceleration: { x: 18.0, y: -12.0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(fired.length, 1, 'Return-hand motion within 650ms cooldown must be ignored');

  ctrl.stop();
});

test('手机内扣动作（带轻微手腕侧偏）稳锁中列 2/5/8，慢速翻转不误触发', async () => {
  const W = 390;
  const H = 560;

  // 1. 手机内扣（主要沿 Y/Z 平面发力 + 高 beta 俯仰角速度，同时故意带一点手腕侧偏 impX = 0.24）
  const inwardDirX = computePlanarFlickDirX({
    impX: 0.24,
    impY: 0.48,
    impZ: 0.72,
    gyroSum: 1.4,
    gyroPitchAbs: 14.0,
    mirrorX: false
  });
  const midCenterHit = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: inwardDirX, forceNorm: 0.50 });
  assert.equal(midCenterHit.cell, 5, `Inward curl with mild hand drift should stay in center cell 5, got ${midCenterHit.cell} (dirX=${inwardDirX})`);

  // 2. 端平慢速翻转手机（linearMag 仅 1.1，beta 仅 95 deg/s）绝不能误触发
  const fired = [];
  const ctrl = new MotionTossController({ onToss: (evt) => fired.push(evt) });
  ctrl.active = true;
  ctrl._handleMotion({ acceleration: { x: 0.3, y: 0.8, z: 0.7 }, rotationRate: { alpha: 10, beta: 95, gamma: 5 } });
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 0, 'Slow phone tilt must NOT trigger motion toss');

  // 3. 轻度手机内扣 -> 稳触发并落入 8 号格（正下）
  ctrl._handleMotion({ acceleration: { x: 1.5, y: 4.5, z: 6.2 }, rotationRate: { alpha: 15, beta: 235, gamma: 10 } });
  ctrl._handleMotion({ acceleration: { x: 1.8, y: 4.8, z: 6.5 }, rotationRate: { alpha: 12, beta: 250, gamma: 8 } });
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 1, 'Gentle inward curl should trigger cleanly');
  const gentleCenterHit = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: fired[0].dirX, forceNorm: fired[0].forceNorm });
  assert.equal(gentleCenterHit.cell, 8, `Gentle inward curl should hit cell 8 (bottom-center), got ${gentleCenterHit.cell} (dirX=${fired[0].dirX}, force=${fired[0].forceNorm})`);

  // 4. 大力手机内扣（模拟冷却结束后）-> 稳落入 2 号格（正上）
  ctrl.cooldownUntil = 0;
  ctrl._armed = true;
  ctrl._handleMotion({ acceleration: { x: -3.2, y: 11.0, z: 16.5 }, rotationRate: { alpha: -20, beta: 460, gamma: 15 } });
  ctrl._handleMotion({ acceleration: { x: -2.8, y: 12.2, z: 18.0 }, rotationRate: { alpha: -18, beta: 480, gamma: 10 } });
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 2);
  const hardCenterHit = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: fired[1].dirX, forceNorm: fired[1].forceNorm });
  assert.equal(hardCenterHit.cell, 2, `Strong inward curl should hit cell 2 (top-center), got ${hardCenterHit.cell} (dirX=${fired[1].dirX}, force=${fired[1].forceNorm})`);

  // 5. 依然保证刻意斜向右甩清晰落入右列（3 号格）
  ctrl.cooldownUntil = 0;
  ctrl._armed = true;
  ctrl._handleMotion({ acceleration: { x: 16.0, y: 10.0, z: 2.0 }, rotationRate: { alpha: -160, beta: 40, gamma: 80 } });
  ctrl._handleMotion({ acceleration: { x: 20.0, y: 12.0, z: 2.5 }, rotationRate: { alpha: -190, beta: 50, gamma: 95 } });
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 3);
  const hardRightHit = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: fired[2].dirX, forceNorm: fired[2].forceNorm });
  assert.equal(hardRightHit.cell, 3, `Deliberate right-up flick should still hit cell 3, got ${hardRightHit.cell} (dirX=${fired[2].dirX})`);

  ctrl.stop();
});
