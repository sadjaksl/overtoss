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
import { OvertossEngine, mapForceToCanvasTarget } from '../src/js/engine.js';
import { ArchiveStore } from '../src/js/archive.js';
import { evaluateCameraTrigger, LAUNCH_LINE_Y } from '../src/js/inputs/cameraTracker.js';
import {
  SENSITIVITY_THRESHOLDS,
  normalizeMotionForce,
  normalizeTiltGamma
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

test('摄像头追球「过线即发」与「快速上抛脉冲」触发判定准确且遵守冷却', () => {
  // 1. 从起抛线下方向上越过起抛线 -> 准确触发 cross-line
  const crossed = evaluateCameraTrigger({
    prevY: LAUNCH_LINE_Y + 0.08,
    currY: LAUNCH_LINE_Y - 0.03,
    vy: -0.65,
    wasBelowLine: true,
    belowAgeMs: 220,
    risingFrames: 1,
    peakVy: -0.65,
    cooldownPassed: true
  });
  assert.equal(crossed.fired, true);
  assert.equal(crossed.reason, 'cross-line');
  assert.ok(crossed.energy >= 0.45 && crossed.energy <= 1);

  // 2. 冷却期内禁止重复误触发
  const blocked = evaluateCameraTrigger({
    prevY: LAUNCH_LINE_Y + 0.08,
    currY: LAUNCH_LINE_Y - 0.03,
    vy: -0.9,
    wasBelowLine: true,
    belowAgeMs: 120,
    risingFrames: 3,
    peakVy: -1.1,
    cooldownPassed: false
  });
  assert.equal(blocked.fired, false);

  // 3. 向下回落动作不触发
  const falling = evaluateCameraTrigger({
    prevY: LAUNCH_LINE_Y - 0.04,
    currY: LAUNCH_LINE_Y + 0.06,
    vy: 0.72,
    wasBelowLine: true,
    belowAgeMs: 300,
    risingFrames: 0,
    peakVy: 0,
    cooldownPassed: true
  });
  assert.equal(falling.fired, false);

  // 4. 在画面上部做快速上抛脉冲并在顶点减速 -> 触发 fast-impulse
  const impulse = evaluateCameraTrigger({
    prevY: 0.28,
    currY: 0.24,
    vy: -0.2,
    wasBelowLine: false,
    belowAgeMs: 9999,
    risingFrames: 3,
    peakVy: -1.1,
    cooldownPassed: true
  });
  assert.equal(impulse.fired, true);
  assert.equal(impulse.reason, 'fast-impulse');
});

test('体感与摄像头力度 + 左右倾斜可精准覆盖画布上中下及左右全部区域', () => {
  const W = 390;
  const H = 560;
  const th = SENSITIVITY_THRESHOLDS.medium;

  // 1. 体感轻甩 -> 落在画布中下部 (y > 70% H)
  const gentleForce = normalizeMotionForce(th * 1.05, th);
  const gentlePos = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.5, forceNorm: gentleForce });
  assert.ok(gentleForce < 0.2, `Expected gentle forceNorm < 0.2, got ${gentleForce}`);
  assert.ok(gentlePos.targetY > H * 0.72, `Gentle toss should land in lower canvas, got y=${gentlePos.targetY}`);

  // 2. 体感中等甩抛 -> 落在画布中部 (40% ~ 62% H)
  const midForce = normalizeMotionForce(th * 1.65, th);
  const midPos = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.5, forceNorm: midForce });
  assert.ok(midPos.targetY >= H * 0.38 && midPos.targetY <= H * 0.62, `Mid toss y=${midPos.targetY}`);

  // 3. 体感大力上抛 -> 落在画布上部 (y < 22% H)
  const hardForce = normalizeMotionForce(th * 2.5, th);
  const hardPos = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.5, forceNorm: hardForce });
  assert.ok(hardForce > 0.92, `Expected hard forceNorm > 0.92, got ${hardForce}`);
  assert.ok(hardPos.targetY < H * 0.22, `Hard toss should land near top, got y=${hardPos.targetY}`);

  // 4. 手机左右倾斜 (-32° ~ +32°) 覆盖左下、右下与左上、右上角落
  const tiltLeft = normalizeTiltGamma(-32);
  const tiltRight = normalizeTiltGamma(32);
  const bottomLeft = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.5 + tiltLeft * 0.5, forceNorm: gentleForce });
  const bottomRight = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.5 + tiltRight * 0.5, forceNorm: gentleForce });
  assert.ok(bottomLeft.targetX < W * 0.16 && bottomLeft.targetY > H * 0.72);
  assert.ok(bottomRight.targetX > W * 0.84 && bottomRight.targetY > H * 0.72);

  // 5. 摄像头慢抬手过线 -> 落在画布下部；快抛过线 -> 落在画布上部
  const camGentle = evaluateCameraTrigger({
    prevY: LAUNCH_LINE_Y + 0.05,
    currY: LAUNCH_LINE_Y - 0.01,
    vy: -0.18,
    wasBelowLine: true,
    belowAgeMs: 200,
    risingFrames: 1,
    peakVy: -0.18,
    cooldownPassed: true
  });
  const camFast = evaluateCameraTrigger({
    prevY: LAUNCH_LINE_Y + 0.08,
    currY: LAUNCH_LINE_Y - 0.06,
    vy: -1.65,
    wasBelowLine: true,
    belowAgeMs: 120,
    risingFrames: 2,
    peakVy: -1.65,
    cooldownPassed: true
  });
  assert.equal(camGentle.fired, true);
  assert.equal(camFast.fired, true);
  const camGentleTarget = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.2, forceNorm: camGentle.forceNorm });
  const camFastTarget = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.8, forceNorm: camFast.forceNorm });
  assert.ok(camGentleTarget.targetY > H * 0.74, `Camera gentle toss should land near bottom, got y=${camGentleTarget.targetY}`);
  assert.ok(camFastTarget.targetY < H * 0.20, `Camera fast toss should land near top, got y=${camFastTarget.targetY}`);
  assert.ok(camGentleTarget.targetX < W * 0.30 && camFastTarget.targetX > W * 0.70);
});

test('体感峰值捕获窗口准确捕捉真实峰值并结合左右倾角发射', async () => {
  const { MotionTossController } = await import('../src/js/inputs/motionToss.js');
  const fired = [];
  const ctrl = new MotionTossController({
    onToss: (evt) => fired.push(evt)
  });
  ctrl.active = true;

  // 模拟手机向左倾斜 28° 后大力向上挥动（第 1 帧刚越阈值 11，第 2 帧达到峰值 25）
  ctrl._handleOrientation({ gamma: -28 });
  ctrl._handleMotion({ acceleration: { x: 0, y: 11.2, z: 0 }, accelerationIncludingGravity: { x: -4.5, y: 9.8, z: 0 } });
  assert.equal(fired.length, 0, 'Should wait briefly to capture true peak instead of firing on rising edge');
  ctrl._handleMotion({ acceleration: { x: 0, y: 25.5, z: 0 }, accelerationIncludingGravity: { x: -4.5, y: 9.8, z: 0 } });

  // 等待 95ms 让 65ms 峰值捕获窗口落定发射
  await new Promise((r) => setTimeout(r, 95));
  assert.equal(fired.length, 1);
  assert.ok(fired[0].forceNorm > 0.85, `Expected peak forceNorm > 0.85, got ${fired[0].forceNorm}`);
  assert.ok(fired[0].tiltX < -0.65, `Expected left tiltX < -0.65, got ${fired[0].tiltX}`);
  ctrl.stop();
});
