import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  KENDAMA_PALETTES,
  BONUS_PALETTES,
  ALL_PALETTES,
  ALL_SHAPES,
  EASTER_PATTERNS,
  getOverlapRecipe,
  pickRandomThrowPalette
} from '../v2/src/js/palette.js';
import {
  mapForceToCanvasTarget,
  mapPlanarFlickToGridTarget,
  computeArcVelocityForTarget
} from '../v2/src/js/physics.js';
import {
  V2_ARCHIVE_KEY,
  V2_EDITION_KEY,
  V2ArchiveStore
} from '../v2/src/js/archive.js';
import {
  LAUNCH_LINE_Y,
  resolveV2MediaPipeBaseUrl,
  stepStrictLineLauncher,
  stepCameraCatchDetector
} from '../v2/src/js/inputs/cameraTracker.js';
import {
  SENSITIVITY_THRESHOLDS,
  stepMotionCatchDetector,
  V2MotionTossController
} from '../v2/src/js/inputs/motionToss.js';
import { buildV2Standalone } from '../scripts/build-v2-standalone.mjs';

test('V2 色系（4原木+3扩展）、9 形态、4 手工暗纹与全部两两叠色配方完备', () => {
  assert.equal(KENDAMA_PALETTES.length, 4);
  assert.equal(BONUS_PALETTES.length, 3);
  assert.equal(ALL_PALETTES.length, 7);
  assert.equal(ALL_SHAPES.length, 9);
  assert.equal(EASTER_PATTERNS.length, 4);

  // 所有两两不同色组合均应产出对称诗意配方，且无缺失
  for (let i = 0; i < ALL_PALETTES.length; i++) {
    const selfMix = getOverlapRecipe(ALL_PALETTES[i], ALL_PALETTES[i]);
    assert.ok(selfMix.name.includes('双倍'));
    for (let j = i + 1; j < ALL_PALETTES.length; j++) {
      const ab = getOverlapRecipe(ALL_PALETTES[i], ALL_PALETTES[j]);
      const ba = getOverlapRecipe(ALL_PALETTES[j], ALL_PALETTES[i]);
      assert.deepEqual(ab, ba);
      assert.notEqual(ab.name, '偶遇叠色', `Expected dedicated recipe for ${ALL_PALETTES[i].id}+${ALL_PALETTES[j].id}`);
      assert.match(ab.color, /^#[0-9A-Fa-f]{6}$/);
    }
  }

  // 抛球避开当前剑玉底色，确保天然叠出惊喜新色
  for (const base of KENDAMA_PALETTES) {
    for (let k = 0; k < 20; k++) {
      const picked = pickRandomThrowPalette(base.id, () => (k % 6) / 6);
      assert.notEqual(picked.id, base.id);
    }
  }
});

test('V2 双阶段重力抛物线精准落入目标并留出充裕下落接球窗', () => {
  const W = 390;
  const H = 600;
  const targets = [
    { x: 80, y: 120 },  // 左上
    { x: 195, y: 300 }, // 正中
    { x: 320, y: 450 }  // 右下
  ];

  for (const t of targets) {
    const arc = computeArcVelocityForTarget({
      width: W,
      height: H,
      startX: W * 0.5,
      startY: H * 0.86,
      targetX: t.x,
      targetY: t.y
    });
    assert.ok(arc.vy < 0, 'Initial vertical velocity must launch upward');
    assert.ok(arc.tUp > 0.2 && arc.tUp < 0.9, `Reasonable rise time tUp=${arc.tUp}`);
    assert.ok(arc.tDown >= 0.45 && arc.tDown <= 1.2, `Generous catch window tDown=${arc.tDown}`);

    // 数值模拟验证最终落点精确命中目标
    let x = arc.startX;
    let y = arc.startY;
    let vy = arc.vy;
    const dt = 0.004;
    let peaked = false;
    for (let step = 0; step < 1000; step++) {
      const g = vy < 0 ? arc.gravityUp : arc.gravityDown;
      vy += g * dt;
      x += arc.vx * dt;
      y += vy * dt;
      if (vy >= 0) peaked = true;
      if (peaked && y >= arc.landY) break;
    }
    assert.ok(peaked, 'Projectile must peak before landing');
    assert.ok(Math.abs(x - arc.landX) < 12, `Expected landing X near ${arc.landX}, got ${x}`);
  }

  // 验证摄像头与体感全画布落点映射不越界
  const camTarget = mapForceToCanvasTarget({ width: W, height: H, aimX: 0.9, forceNorm: 0.95 });
  assert.ok(camTarget.targetX > W * 0.7 && camTarget.targetY < H * 0.25);
  const gridHit = mapPlanarFlickToGridTarget({ width: W, height: H, dirX: -0.75, forceNorm: 0.9 });
  assert.equal(gridHit.cell, 1);
});

test('V2 共享 MediaPipe 模型路径在子路径 /v2/、/v2、index.html 与 file:// 下均解析正确', () => {
  assert.equal(
    resolveV2MediaPipeBaseUrl('https://sadjaksl.github.io/overtoss/v2/'),
    'https://sadjaksl.github.io/overtoss/vendor/mediapipe/'
  );
  assert.equal(
    resolveV2MediaPipeBaseUrl('https://sadjaksl.github.io/overtoss/v2'),
    'https://sadjaksl.github.io/overtoss/vendor/mediapipe/'
  );
  assert.equal(
    resolveV2MediaPipeBaseUrl('https://sadjaksl.github.io/overtoss/v2/index.html'),
    'https://sadjaksl.github.io/overtoss/vendor/mediapipe/'
  );
  assert.equal(
    resolveV2MediaPipeBaseUrl('http://localhost:4173/v2/'),
    'http://localhost:4173/vendor/mediapipe/'
  );
  assert.equal(
    resolveV2MediaPipeBaseUrl('file:///D:/gemini/overtoss/dist/v2.html'),
    'https://sadjaksl.github.io/overtoss/vendor/mediapipe/'
  );
});

test('V2 摄像头「一抛一接」：下落亮环内回落收手或空中稳停触发稳接，非接球窗绝不误触', () => {
  assert.equal(LAUNCH_LINE_Y, 0.80);

  // 1) 未进入接球窗时，手部回落或静止绝不触发接球
  let cst = { cooldownUntil: 0, active: false, peakY: null, steadyMs: 0 };
  let res = stepCameraCatchDetector(cst, {
    nx: 0.5,
    ny: 0.84,
    prevX: 0.5,
    prevY: 0.72,
    dt: 0.05,
    now: 200,
    catchWindowActive: false
  });
  assert.equal(res.caught, null);

  // 2) 进入接球窗后，手部向下收接过底线 -> 触发 down-catch！
  res = stepCameraCatchDetector(res.state, {
    nx: 0.5,
    ny: 0.55,
    prevX: 0.5,
    prevY: 0.54,
    dt: 0.05,
    now: 500,
    catchWindowActive: true
  });
  cst = res.state;
  assert.equal(res.caught, null);

  res = stepCameraCatchDetector(cst, {
    nx: 0.5,
    ny: 0.65,
    prevX: 0.5,
    prevY: 0.55,
    dt: 0.05,
    now: 550,
    catchWindowActive: true
  });
  assert.ok(res.caught, 'Downward catch dip during falling window should trigger catch');
  assert.equal(res.caught.reason, 'down-catch');

  // 3) 冷却过后，手在虚线上方空中稳停 >= 210ms -> 触发 steady-catch！
  cst = res.state;
  let caughtSteady = null;
  let t = 1200;
  for (let i = 0; i < 8; i++) {
    const r = stepCameraCatchDetector(cst, {
      nx: 0.52,
      ny: 0.48,
      prevX: 0.52,
      prevY: 0.48,
      dt: 0.04,
      now: t,
      catchWindowActive: true
    });
    cst = r.state;
    t += 40;
    if (r.caught) {
      caughtSteady = r.caught;
      break;
    }
  }
  assert.ok(caughtSteady, 'Steady mid-air hold during catch window should trigger catch');
  assert.equal(caughtSteady.reason, 'steady-catch');

  // 4) 同时严格一越线发一球仍保持免疫上方连发
  let lst = { armed: false, cooldownUntil: 0, flick: null, lostFrames: 0 };
  const waveAbove = stepStrictLineLauncher(lst, { nx: 0.5, ny: 0.30, prevX: 0.5, prevY: 0.55, dt: 0.04, now: 100 });
  assert.equal(waveAbove.fired, null);
});

test('V2 体感「一抛一接」：起抛回刹不误接，下落亮环内回顿接球且不误发第二球', () => {
  const th = SENSITIVITY_THRESHOLDS.medium;

  // 1) 刚抛出 120ms 内的强烈回刹绝不触发接球
  let mst = { settled: false, cooldownUntil: 0 };
  let r = stepMotionCatchDetector(mst, {
    mag: 15,
    now: 1120,
    threshold: th,
    lastTossAt: 1000,
    catchWindowActive: true
  });
  assert.equal(r.caught, null, 'Recoil within 300ms of toss must never false-trigger catch');

  // 2) 抛球 450ms 后球正在下落亮环，手腕回稳后轻顿一下 -> 精准触发接球！
  r = stepMotionCatchDetector(r.state, {
    mag: 2.0,
    now: 1420,
    threshold: th,
    lastTossAt: 1000,
    catchWindowActive: true
  });
  assert.equal(r.caught, null);
  r = stepMotionCatchDetector(r.state, {
    mag: th * 0.62,
    now: 1480,
    threshold: th,
    lastTossAt: 1000,
    catchWindowActive: true
  });
  assert.ok(r.caught && r.caught.reason === 'motion-catch');

  // 3) 在控制器端验证：回顿接球触发 onCatch，同时延长冷却绝不顺带误抛第二球
  let tossCount = 0;
  let catchCount = 0;
  let catchWindow = true;
  const ctrl = new V2MotionTossController({
    onToss: () => {
      tossCount++;
    },
    onCatch: () => {
      catchCount++;
      catchWindow = false;
    },
    isCatchWindowActive: () => catchWindow
  });
  ctrl.active = true;
  ctrl._lastTossAt = 1000;
  ctrl.cooldownUntil = 1650;
  ctrl._armed = false;

  // 回稳帧
  ctrl._handleMotion({ acceleration: { x: 0.4, y: 0.5, z: 0.4 } }, 1400);
  // 下落窗内轻顿接球（即便力度接近抛球阈值，也应判定为接球而非抛第二球）
  ctrl._handleMotion({ acceleration: { x: 1.0, y: -6.8, z: 3.5 } }, 1460);
  assert.equal(catchCount, 1);
  assert.equal(tossCount, 0, 'Catch wrist tug must not trigger a duplicate toss');
  ctrl.stop();
});

test('V2 持久化档案键名与旧版彻底隔离且刷新不丢数据', () => {
  assert.equal(V2_ARCHIVE_KEY, 'overtoss_v2_archive_v1');
  assert.equal(V2_EDITION_KEY, 'overtoss_v2_edition_v1');

  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v))
  };

  const store = new V2ArchiveStore(storage);
  assert.equal(store.getNextEditionNumber(), 1);
  const rec = store.save({
    summary: {
      edition: 1,
      playerCount: 2,
      shapeCount: 5,
      overlapCount: 3,
      usedPalettes: [KENDAMA_PALETTES[0], KENDAMA_PALETTES[2]],
      recipes: [{ name: '烟熏梅紫', mood: '黄昏 Dusk', color: '#7B4A8B' }],
      easterEggs: [EASTER_PATTERNS[0]]
    },
    posterDataUrl: 'data:image/jpeg;base64,v2test'
  });

  // 模拟页面刷新重新实例化
  const reloaded = new V2ArchiveStore(storage);
  assert.equal(reloaded.getNextEditionNumber(), 2);
  assert.equal(reloaded.list().length, 1);
  assert.equal(reloaded.list()[0].topRecipe, '烟熏梅紫');
  assert.deepEqual(reloaded.list()[0].easterNames, ['▦手绘交叉排线']);

  reloaded.remove(rec.id);
  assert.equal(reloaded.list().length, 0);
});

test('V2 独立单文件构建产物完整、零外链且与 V1 单文件互不覆盖', () => {
  const { outputFile, sizeBytes } = buildV2Standalone();
  assert.ok(fs.existsSync(outputFile));
  assert.ok(outputFile.endsWith('叠抛_OVERTOSS_V2_单文件版.html'));
  assert.ok(sizeBytes > 30_000, `V2 bundle unexpectedly small: ${sizeBytes}`);

  // 核实旧版 V1 单文件依然完整存在
  const v1Bundle = path.join(process.cwd(), 'dist', '叠抛_OVERTOSS_单文件版.html');
  assert.ok(fs.existsSync(v1Bundle), 'V1 standalone bundle must remain untouched');

  const html = fs.readFileSync(outputFile, 'utf8');
  assert.ok(!html.includes('./src/styles.css'), 'V2 CSS should be inlined');
  assert.ok(!html.includes('./src/js/main.js'), 'V2 JS should be inlined');
  assert.ok(!/https?:\/\/fonts\.googleapis\.com/i.test(html), 'Must not depend on external CDN fonts');

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Inline script block must exist');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1], { filename: path.basename(outputFile) }));
});
