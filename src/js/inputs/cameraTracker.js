/**
 * 叠抛 OVERTOSS — 21 点 AI 手部骨架 + 实体球追色摄像头引擎
 * 核心升级：
 * 1) 「☝️ 指尖（比一）」与「✊ 拳头」接入自托管 MediaPipe HandLandmarker 21 点手部骨架识别：
 *    - 指尖死锁 Landmark #8（食指尖），拳头死锁掌心/指节核心（#9/#5/#13/#0）
 *    - 100% 只认人手，彻底杜绝把鼻子、人脸或墙面误认成焦点！手离开画面焦点立刻消失
 * 2) 「🔴 球体」采用严格高饱和 HSV 追色（点画面球体或对准圆圈聚焦）
 * 3) 严格「一越线发一球」：焦点必须先落到底部 1/5（80%）虚线下方上膛，往上挥过虚线才发射 1 球；
 *    发完立即锁止，上方怎么晃动都不连发，落回底线下方才再次上膛；镜头内仅保留单条虚线与聚焦点
 */

import { KENDAMA_MAP } from '../palette.js';

export const LAUNCH_LINE_Y = 0.80; // 镜头下端五分之一（80% 处）单条简洁虚线

const MEDIAPIPE_REMOTE_FALLBACK = 'https://sadjaksl.github.io/overtoss/vendor/mediapipe/';
const MEDIAPIPE_CACHE_NAME = 'overtoss-mediapipe-v1';
let sharedHandLandmarkerPromise = null;

function resolveMediaPipeBaseUrl() {
  if (typeof window === 'undefined') return null;
  if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
    return new URL('./vendor/mediapipe/', window.location.href).href;
  }
  return MEDIAPIPE_REMOTE_FALLBACK;
}

function withTimeout(promise, ms, errMsg) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(errMsg)), ms);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * 带浏览器 Cache Storage 本地持久化 + ReadableStream 实时字节进度 + 超时中断的二进制拉取器
 */
async function fetchBinaryWithProgress(url, { fallbackSize = 8_000_000, timeoutMs = 45_000, onBytes } = {}) {
  // 1. 优先命中本地 Cache Storage（二次打开直接从手机磁盘秒读，免再下载 17MB）
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(MEDIAPIPE_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const buf = new Uint8Array(await cached.arrayBuffer());
        if (onBytes) onBytes(buf.byteLength, buf.byteLength);
        return buf;
      }
    }
  } catch {
    // 隐私模式或不支持 Cache API 时直接走网络
  }

  // 2. 网络流式下载并实时汇报字节进度
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => {
    if (controller) controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      mode: 'cors',
      cache: 'force-cache',
      signal: controller ? controller.signal : undefined
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const headerLen = parseInt(res.headers.get('content-length') || '0', 10);
    const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : fallbackSize;

    let bytes;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          if (onBytes) onBytes(loaded, Math.max(total, loaded));
        }
      }
      bytes = new Uint8Array(loaded);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      bytes = new Uint8Array(await res.arrayBuffer());
      if (onBytes) onBytes(bytes.byteLength, bytes.byteLength);
    }

    // 3. 写入本地 Cache Storage 供后续秒开
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(MEDIAPIPE_CACHE_NAME);
        const contentType = url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
        await cache.put(url, new Response(bytes, { headers: { 'Content-Type': contentType } }));
      }
    } catch {
      // 容量受限时静默忽略
    }

    return bytes;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('模型下载超时（当前网络较慢）');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function loadSharedHandLandmarker(onProgress) {
  if (sharedHandLandmarkerPromise) return sharedHandLandmarkerPromise;

  const report = (percent, text) => {
    if (typeof onProgress === 'function') {
      onProgress({ percent: Math.max(0, Math.min(100, Math.round(percent))), text });
    }
  };

  sharedHandLandmarkerPromise = (async () => {
    const baseUrl = resolveMediaPipeBaseUrl();
    if (!baseUrl) throw new Error('非浏览器环境无法加载手部骨架模型');

    report(6, '正在加载 AI 引擎脚本…');
    const vision = await withTimeout(
      import(/* @vite-ignore */ `${baseUrl}vision_bundle.mjs`),
      18_000,
      'AI 脚本加载超时'
    );

    const simdOk = typeof vision.FilesetResolver?.isSimdSupported === 'function'
      ? await vision.FilesetResolver.isSimdSupported()
      : true;
    const wasmFlavor = simdOk ? 'wasm_internal' : 'wasm_nosimd_internal';
    const wasmLoaderUrl = `${baseUrl}wasm/vision_${wasmFlavor}.js`;
    const wasmBinaryUrl = `${baseUrl}wasm/vision_${wasmFlavor}.wasm`;
    const modelUrl = `${baseUrl}hand_landmarker.task`;

    // 并行流式拉取 WASM（~9.5MB）与手部骨架模型（~7.8MB），实时刷新真实进度百分比
    const progressState = {
      wasmLoaded: 0,
      wasmTotal: 9_500_000,
      modelLoaded: 0,
      modelTotal: 7_820_000
    };
    const emitDownloadProgress = () => {
      const loaded = progressState.wasmLoaded + progressState.modelLoaded;
      const total = Math.max(1, progressState.wasmTotal + progressState.modelTotal);
      const ratio = Math.min(1, loaded / total);
      const pct = 10 + ratio * 76; // 10% -> 86%
      const loadedMB = (loaded / (1024 * 1024)).toFixed(1);
      const totalMB = (total / (1024 * 1024)).toFixed(1);
      report(pct, `正在加载 AI 手部模型 ${Math.round(ratio * 100)}% (${loadedMB}/${totalMB}MB)…`);
    };

    emitDownloadProgress();
    const [wasmBytes, modelBytes] = await Promise.all([
      fetchBinaryWithProgress(wasmBinaryUrl, {
        fallbackSize: 9_500_000,
        timeoutMs: 55_000,
        onBytes: (l, t) => {
          progressState.wasmLoaded = l;
          progressState.wasmTotal = t;
          emitDownloadProgress();
        }
      }),
      fetchBinaryWithProgress(modelUrl, {
        fallbackSize: 7_820_000,
        timeoutMs: 55_000,
        onBytes: (l, t) => {
          progressState.modelLoaded = l;
          progressState.modelTotal = t;
          emitDownloadProgress();
        }
      })
    ]);

    report(90, '正在初始化手部骨架引擎…');
    const wasmBlobUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
    try {
      const customFileset = {
        wasmLoaderPath: wasmLoaderUrl,
        wasmBinaryPath: wasmBlobUrl
      };

      // 统一使用稳健的 CPU WASM Delegate：彻底避开 iOS Safari / 微信 WebView 的 WebGL2 GPU 永久假死 Bug
      const landmarker = await withTimeout(
        vision.HandLandmarker.createFromOptions(customFileset, {
          baseOptions: {
            modelAssetBuffer: modelBytes,
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45
        }),
        20_000,
        'AI 引擎初始化超时'
      );

      report(100, 'AI 手部骨架已就绪');
      return landmarker;
    } finally {
      URL.revokeObjectURL(wasmBlobUrl);
    }
  })().catch((err) => {
    sharedHandLandmarkerPromise = null;
    throw err;
  });

  return sharedHandLandmarkerPromise;
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hueDiff(h1, h2) {
  const diff = Math.abs(h1 - h2);
  return Math.min(diff, 360 - diff);
}

/**
 * 从 21 点 MediaPipe 手部骨架中提取焦点坐标：
 * - fingertip: Landmark #8（食指指尖）
 * - fist: 掌心/指节核心加权中心（#9 / #5 / #13 / #0）
 */
export function extractHandFocusPoint(landmarks, targetType = 'fingertip', mirror = true) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return null;

  let rawX = 0.5;
  let rawY = 0.5;
  if (targetType === 'fist') {
    const p0 = landmarks[0];
    const p5 = landmarks[5];
    const p9 = landmarks[9];
    const p13 = landmarks[13];
    rawX = p9.x * 0.42 + p5.x * 0.24 + p13.x * 0.24 + p0.x * 0.10;
    rawY = p9.y * 0.42 + p5.y * 0.24 + p13.y * 0.24 + p0.y * 0.10;
  } else {
    const tip = landmarks[8];
    rawX = tip.x;
    rawY = tip.y;
  }

  return {
    nx: Math.max(0.02, Math.min(0.98, mirror ? 1 - rawX : rawX)),
    ny: Math.max(0.02, Math.min(0.98, rawY))
  };
}

export function mapApexYToForceNorm(apexY) {
  if (!Number.isFinite(apexY)) return 0.5;
  const topBound = 0.08;
  const bottomBound = LAUNCH_LINE_Y - 0.02;
  const raw = (bottomBound - apexY) / (bottomBound - topBound);
  return Math.max(0, Math.min(1, raw));
}

/**
 * 根据挥指/挥拳/抛球的方向矢量 (flickVx, flickVy)、速度峰值 peakSpeed、到达高度 apexY 与起挥点 startX，
 * 映射全画布目标 (aimX ∈ [0, 1], forceNorm ∈ [0, 1])
 */
export function computeCameraFlickTarget({
  flickVx = 0,
  flickVy = -0.8,
  peakSpeed = 0.8,
  startX = 0.5,
  apexX = null,
  apexY = 0.45
}) {
  const upMag = Math.max(0.18, Math.abs(Math.min(0, flickVy)));
  const vecNorm = Math.max(0.22, Math.hypot(flickVx, upMag));
  const dirRatioX = Math.max(-1, Math.min(1, flickVx / (vecNorm * 0.76)));
  const dirAimX = Math.max(0, Math.min(1, 0.5 + dirRatioX * 0.54));
  const endX = Number.isFinite(apexX) ? apexX : startX;
  const posAimX = Math.max(0, Math.min(1, (endX - 0.10) / 0.80));

  // 挥动方向角占 55% + 焦点实际挥达横坐标占 45%，短挥看方向、长挥指哪打哪
  const aimX = Math.max(0, Math.min(1, dirAimX * 0.55 + posAimX * 0.45));

  // 速度（轻缓 ~0.35 落底部 -> 疾挥 >= 2.85 冲顶部）+ 到达高度联合决定纵坐标
  const safeSpeed = Number.isFinite(peakSpeed) ? peakSpeed : Math.hypot(flickVx, flickVy);
  const speedNorm = Math.max(0, Math.min(1, (safeSpeed - 0.26) / 2.65));
  const heightNorm = mapApexYToForceNorm(apexY);
  const forceNorm = Math.max(0, Math.min(1, speedNorm * 0.72 + heightNorm * 0.28));

  return {
    aimX,
    forceNorm,
    energy: 0.42 + forceNorm * 0.54
  };
}

/**
 * 纯函数：严格「一越线发一球」状态机单步推进（供实时循环与 Node 单元测试共用）
 * - 只有焦点进入底部 1/5（>= 0.785）待机区且过了冷却期才会 armed = true
 * - 处于 armed 时向上越过 0.80 线才会开启一次 flick，同时立刻 armed = false（绝不连发！）
 * - 手在虚线上方怎么晃动、停留都不会触发第二球，必须落回底线下方才重新上膛
 */
export function stepStrictLineLauncher(state, { nx, ny, prevX, prevY, dt, now, lost = false }) {
  const next = {
    armed: Boolean(state.armed),
    cooldownUntil: state.cooldownUntil || 0,
    flick: state.flick ? { ...state.flick } : null,
    lostFrames: state.lostFrames || 0
  };

  const cooldownPassed = now >= next.cooldownUntil;

  // 目标短暂移出镜头：若正在一次已越线的挥动中，则按已捕获的方向速度发射收尾；否则清空不误触发
  if (lost || nx == null || ny == null) {
    next.lostFrames += 1;
    if (next.flick && next.lostFrames >= 2 && cooldownPassed) {
      const mapped = computeCameraFlickTarget({
        flickVx: next.flick.peakVx,
        flickVy: next.flick.peakVy,
        peakSpeed: next.flick.peakSpeed,
        startX: next.flick.startX,
        apexX: next.flick.apexX,
        apexY: next.flick.apexY
      });
      const firedPayload = {
        ...mapped,
        apexX: next.flick.apexX,
        apexY: next.flick.apexY,
        reason: 'exit-top'
      };
      next.flick = null;
      next.armed = false;
      next.cooldownUntil = now + 450;
      return { state: next, fired: firedPayload };
    }
    if (next.lostFrames >= 5) {
      next.flick = null;
      next.armed = false;
    }
    return { state: next, fired: null };
  }

  next.lostFrames = 0;

  // 首帧出现（没有 prevY）
  if (prevX == null || prevY == null) {
    if (ny >= LAUNCH_LINE_Y - 0.015 && cooldownPassed) {
      next.armed = true;
    }
    return { state: next, fired: null };
  }

  const safeDt = Math.max(0.016, Math.min(0.1, dt || 0.033));
  const vx = (nx - prevX) / safeDt;
  const vy = (ny - prevY) / safeDt; // 向上为负
  const speed = Math.hypot(vx, vy);

  // 1. 正在一次已越线挥动捕获窗内：只累积向上推力半波，到达峰值/转向/触顶/满窗即发射 1 球并锁止
  if (next.flick) {
    const f = next.flick;
    if (ny < f.apexY) {
      f.apexY = ny;
      f.apexX = nx;
    }
    if (vy < -0.05 && speed >= f.peakSpeed * 0.86) {
      if (speed > f.peakSpeed) {
        f.peakSpeed = speed;
        f.peakAt = now;
      }
      f.peakVx = f.peakVx * 0.45 + vx * 0.55;
      f.peakVy = Math.min(f.peakVy, vy);
    }

    const elapsed = now - f.startAt;
    const sincePeak = now - f.peakAt;
    let reason = null;
    if (f.apexY <= 0.09) {
      reason = 'top-edge';
    } else if (elapsed >= 70 && (vy > 0.06 || ny > f.apexY + 0.03)) {
      reason = 'flick-turn';
    } else if (elapsed >= 90 && sincePeak >= 65 && Math.abs(vy) < f.peakSpeed * 0.45) {
      reason = 'flick-peak-done';
    } else if (elapsed >= 240) {
      reason = 'flick-window';
    }

    if (reason) {
      const mapped = computeCameraFlickTarget({
        flickVx: f.peakVx,
        flickVy: f.peakVy,
        peakSpeed: f.peakSpeed,
        startX: f.startX,
        apexX: f.apexX,
        apexY: f.apexY
      });
      next.flick = null;
      next.armed = false;
      next.cooldownUntil = now + 450;
      return {
        state: next,
        fired: {
          ...mapped,
          apexX: f.apexX,
          apexY: f.apexY,
          reason
        }
      };
    }

    return { state: next, fired: null };
  }

  // 2. 非挥动状态：只有落到底部 1/5 虚线下方（>= 0.785）且过了冷却，才允许上膛（armed = true）
  if (ny >= LAUNCH_LINE_Y - 0.015) {
    if (cooldownPassed) {
      next.armed = true;
    }
    return { state: next, fired: null };
  }

  // 3. 只有已上膛（armed === true）且明确向上越过 80% 虚线，才开启本次挥动，并立刻解除上膛防止连发！
  if (next.armed && cooldownPassed && ny < LAUNCH_LINE_Y && vy < -0.12) {
    next.armed = false;
    next.flick = {
      startAt: now,
      startX: prevX,
      startY: Math.max(prevY, LAUNCH_LINE_Y),
      apexX: nx,
      apexY: ny,
      peakVx: vx,
      peakVy: vy,
      peakSpeed: speed,
      peakAt: now
    };
  }

  return { state: next, fired: null };
}

export class CameraTracker {
  constructor({ videoEl, overlayCanvas, onToss, onStatus, onStateChange, onLoadProgress }) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.onToss = onToss || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.onLoadProgress = onLoadProgress || (() => {});

    this.procW = 120;
    this.procH = 90;
    this.procCanvas = document.createElement('canvas');
    this.procCanvas.width = this.procW;
    this.procCanvas.height = this.procH;
    this.procCtx = this.procCanvas.getContext('2d', { willReadFrequently: true });

    this.active = false;
    this.stream = null;
    this.rafId = null;
    this._sessionToken = 0;
    this.facingMode = 'user'; // 'user' | 'environment'

    // 目标类型：'fingertip'（AI 食指尖）| 'fist'（AI 拳头）| 'ball'（实体高饱和球体）
    this.targetType = 'fingertip';
    this.handLandmarker = null;
    this.aiLoading = false;
    this.aiError = null;
    this._lastVideoTime = -1;
    this._lastDetectTs = 0;
    this._lastInferAt = 0;

    // 球体追色态
    this.ballFocused = false;
    this.targetHsv = { h: 14, s: 0.62, v: 0.90 };
    this.targetHex = '#F28E70';

    // 追踪焦点与严格「一越线发一球」状态机
    this.focusX = null;
    this.focusY = null;
    this.lastFrameTime = 0;
    this.launchState = { armed: false, cooldownUntil: 0, flick: null, lostFrames: 0 };
    this.flashUntil = 0;
    this.focusPulseUntil = 0;
  }

  isAiMode() {
    return this.targetType === 'fingertip' || this.targetType === 'fist';
  }

  isTrackingReady() {
    if (this.isAiMode()) return Boolean(this.handLandmarker);
    return Boolean(this.ballFocused);
  }

  _emitState() {
    this.onStateChange({
      targetType: this.targetType,
      isAiMode: this.isAiMode(),
      aiLoading: this.aiLoading,
      aiError: Boolean(this.aiError),
      ready: this.isTrackingReady(),
      ballFocused: this.ballFocused,
      armed: this.launchState.armed
    });
  }

  _resetLauncher() {
    this.focusX = null;
    this.focusY = null;
    this.launchState = { armed: false, cooldownUntil: 0, flick: null, lostFrames: 0 };
  }

  async setTargetType(type) {
    if (type !== 'fingertip' && type !== 'fist' && type !== 'ball') return;
    this.targetType = type;
    this._resetLauncher();
    this._emitState();

    if (this.isAiMode()) {
      if (this.active) {
        await this._ensureAiReady();
      } else {
        this._updateReadyStatus();
      }
    } else {
      this._updateReadyStatus();
    }
  }

  resetBallFocus() {
    this.ballFocused = false;
    this._resetLauncher();
    this._emitState();
    this._updateReadyStatus();
  }

  syncKendamaColor(colorId) {
    const k = KENDAMA_MAP[colorId];
    if (!k || this.ballFocused) return;
    this.targetHsv = { ...k.hsvTarget };
    this.targetHex = k.hex;
  }

  _updateReadyStatus() {
    if (this.isAiMode()) {
      if (this.aiLoading) {
        this.onStatus('正在加载 AI 手部骨架模型（首次下载后将本地缓存秒开）…');
      } else if (this.aiError) {
        const reason = this.aiError.message ? `（${this.aiError.message}）` : '';
        this.onStatus(`AI 加载失败${reason}，可点下方重试或先切「🔴 球体」`, true);
      } else if (this.targetType === 'fingertip') {
        this.onStatus('AI 指尖已就绪：食指先放底线下方上膛，往上挥过虚线发 1 球');
      } else {
        this.onStatus('AI 拳头已就绪：拳头先放底线下方上膛，往上挥过虚线发 1 球');
      }
    } else if (this.ballFocused) {
      this.onStatus('球体已聚焦：球放底线下方上膛，向上抛过虚线发 1 球');
    } else {
      this.onStatus('把彩色剑玉球对准圆圈点「聚焦球体」，或直接点画面中的球');
    }
  }

  async retryAiLoad() {
    sharedHandLandmarkerPromise = null;
    this.handLandmarker = null;
    this.aiError = null;
    return this._ensureAiReady();
  }

  async _ensureAiReady() {
    if (this.handLandmarker) {
      this.aiLoading = false;
      this.aiError = null;
      this.onLoadProgress({ visible: false, percent: 100 });
      this._emitState();
      this._updateReadyStatus();
      return true;
    }

    const token = this._sessionToken;
    this.aiLoading = true;
    this.aiError = null;
    this.onLoadProgress({ visible: true, percent: 4 });
    this._emitState();
    this._updateReadyStatus();

    try {
      const landmarker = await loadSharedHandLandmarker(({ percent, text }) => {
        if (token !== this._sessionToken) return;
        this.onLoadProgress({ visible: true, percent });
        if (text) this.onStatus(text);
      });
      if (token !== this._sessionToken) return false;
      this.handLandmarker = landmarker;
      this.aiLoading = false;
      this.onLoadProgress({ visible: false, percent: 100 });
      this._emitState();
      this._updateReadyStatus();
      return true;
    } catch (err) {
      if (token !== this._sessionToken) return false;
      this.aiLoading = false;
      this.aiError = err;
      this.onLoadProgress({ visible: false, percent: 0 });
      this._emitState();
      this._updateReadyStatus();
      return false;
    }
  }

  /**
   * 实体球体模式：点击画面坐标 (normX, normY) 锁定高饱和彩色球体
   */
  focusBallAt(normX = 0.5, normY = 0.48) {
    if (!this.active || !this.videoEl || this.videoEl.readyState < 2) return null;
    const safeX = Math.max(0.05, Math.min(0.95, normX));
    const safeY = Math.max(0.05, Math.min(0.95, normY));
    const mirror = this.facingMode === 'user';
    const px = Math.floor((mirror ? 1 - safeX : safeX) * (this.procW - 1));
    const py = Math.floor(safeY * (this.procH - 1));

    this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
    const radius = 5;
    const startX = Math.max(0, px - radius);
    const startY = Math.max(0, py - radius);
    const data = this.procCtx.getImageData(
      startX,
      startY,
      Math.min(this.procW - startX, radius * 2 + 1),
      Math.min(this.procH - startY, radius * 2 + 1)
    ).data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count++;
    }
    if (!count) return null;

    const r = Math.round(rSum / count);
    const g = Math.round(gSum / count);
    const b = Math.round(bSum / count);
    this.targetHsv = rgbToHsv(r, g, b);
    this.targetHex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    this.targetType = 'ball';
    this.ballFocused = true;
    this._resetLauncher();
    this.focusX = safeX;
    this.focusY = safeY;
    this.focusPulseUntil = performance.now() + 500;

    this._emitState();
    if (this.targetHsv.s < 0.22) {
      this.onStatus('已聚焦球体（颜色较淡，建议用鲜艳球或切换 AI 指尖/拳头）');
    } else {
      this._updateReadyStatus();
    }
    return this.targetHex;
  }

  async start(facingMode = this.facingMode) {
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      const msg = '摄像头需要 HTTPS 安全链接（请通过在线 HTTPS 网址打开）';
      this.onStatus(msg, true);
      throw new Error(msg);
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = '当前浏览器不支持摄像头接口，请使用手机系统浏览器或微信打开';
      this.onStatus(msg, true);
      throw new Error(msg);
    }

    this.stop();
    const token = ++this._sessionToken;
    this.facingMode = facingMode;

    let acquiredStream = null;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: this.facingMode },
          width: { ideal: 480 },
          height: { ideal: 360 }
        }
      });
    } catch {
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } catch (fallbackErr) {
        if (token !== this._sessionToken) return;
        const msg = fallbackErr.name === 'NotAllowedError'
          ? '未获得摄像头权限，请在浏览器设置中允许访问摄像头'
          : '未能启动摄像头，请检查设备是否被占用';
        this.onStatus(msg, true);
        throw new Error(msg);
      }
    }

    if (token !== this._sessionToken) {
      if (acquiredStream) {
        for (const track of acquiredStream.getTracks()) track.stop();
      }
      return;
    }

    this.stream = acquiredStream;
    this.videoEl.srcObject = this.stream;
    this.videoEl.playsInline = true;
    this.videoEl.muted = true;
    await this.videoEl.play();

    if (token !== this._sessionToken) {
      this.stop();
      return;
    }

    this.active = true;
    this.ballFocused = false;
    this._lastVideoTime = -1;
    this._resetLauncher();
    this.lastFrameTime = performance.now();
    this._emitState();
    this._loop();

    if (this.isAiMode()) {
      this._ensureAiReady();
    } else {
      this._updateReadyStatus();
    }
  }

  async toggleFacingMode() {
    const next = this.facingMode === 'user' ? 'environment' : 'user';
    if (this.active) {
      await this.start(next);
    } else {
      this.facingMode = next;
    }
    return this.facingMode;
  }

  stop() {
    this._sessionToken += 1;
    this.active = false;
    this.ballFocused = false;
    this.aiLoading = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this._resetLauncher();
    this._emitState();
  }

  _loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    if (!this.videoEl || this.videoEl.readyState < 2) return;

    const now = performance.now();
    const dt = Math.max(0.016, Math.min(0.1, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    const mirror = this.facingMode === 'user';

    if (!this.isTrackingReady()) {
      this._drawOverlay(mirror, now);
      return;
    }

    // 手机 CPU WASM 节流至 ~24fps（40ms 间隔），顺滑跟手且不卡死浏览器主线程
    let tracked = null;
    let processedNewFrame = false;
    if (this.isAiMode()) {
      const vt = this.videoEl.currentTime;
      if (vt !== this._lastVideoTime && now - this._lastInferAt >= 40) {
        this._lastVideoTime = vt;
        this._lastInferAt = now;
        processedNewFrame = true;
        const detectTs = Math.max(this._lastDetectTs + 1, Math.round(now));
        this._lastDetectTs = detectTs;
        try {
          const result = this.handLandmarker.detectForVideo(this.videoEl, detectTs);
          if (result && result.landmarks && result.landmarks.length > 0) {
            tracked = extractHandFocusPoint(result.landmarks[0], this.targetType, mirror);
          }
        } catch {
          tracked = null;
        }
      }
    } else {
      processedNewFrame = true;
      this.procCtx.drawImage(this.videoEl, 0, 0, this.procW, this.procH);
      const frame = this.procCtx.getImageData(0, 0, this.procW, this.procH);
      tracked = this._trackColoredBall(frame.data, mirror);
    }

    if (processedNewFrame) {
      const prevArmed = this.launchState.armed;
      if (tracked) {
        const prevX = this.focusX;
        const prevY = this.focusY;
        if (this.focusX == null) {
          this.focusX = tracked.nx;
          this.focusY = tracked.ny;
        } else {
          // AI 21 点骨架本身很稳，用高跟手系数 0.72 既零滞后又平滑不抖
          const alpha = this.isAiMode() ? 0.72 : 0.62;
          this.focusX += (tracked.nx - this.focusX) * alpha;
          this.focusY += (tracked.ny - this.focusY) * alpha;
        }

        const step = stepStrictLineLauncher(this.launchState, {
          nx: this.focusX,
          ny: this.focusY,
          prevX,
          prevY,
          dt,
          now,
          lost: false
        });
        this.launchState = step.state;
        if (step.fired) {
          this.flashUntil = now + 280;
          this.onToss({
            aimX: step.fired.aimX,
            forceNorm: step.fired.forceNorm,
            energy: step.fired.energy,
            normX: step.fired.apexX,
            normY: step.fired.apexY
          });
        }
      } else {
        const step = stepStrictLineLauncher(this.launchState, {
          nx: null,
          ny: null,
          prevX: this.focusX,
          prevY: this.focusY,
          dt,
          now,
          lost: true
        });
        this.launchState = step.state;
        // 手离开镜头时干净清空聚焦点（绝不乱跳去鼻子或墙壁）
        if (this.launchState.lostFrames >= 2) {
          this.focusX = null;
          this.focusY = null;
        }
        if (step.fired) {
          this.flashUntil = now + 280;
          this.onToss({
            aimX: step.fired.aimX,
            forceNorm: step.fired.forceNorm,
            energy: step.fired.energy,
            normX: step.fired.apexX,
            normY: step.fired.apexY
          });
        }
      }

      if (prevArmed !== this.launchState.armed) {
        this._emitState();
      }
    }

    this._drawOverlay(mirror, now);
  }

  /**
   * 实体球体模式：严格高饱和色相追踪（绝不回退去抓低饱和度肤色人脸）
   */
  _trackColoredBall(data, mirror) {
    const { h: th, s: ts, v: tv } = this.targetHsv;
    const hTol = 20;
    const sTol = 0.28;
    const minSat = Math.max(0.22, ts * 0.52);
    const minVal = Math.max(0.20, tv * 0.42);

    const scan = (useRoi) => {
      let minX = 2;
      let maxX = this.procW - 2;
      let minY = 2;
      let maxY = this.procH - 2;

      if (useRoi && this.focusX != null && this.focusY != null) {
        const rx = this.procW * 0.24;
        const ry = this.procH * 0.28;
        const rawLastX = (mirror ? 1 - this.focusX : this.focusX) * this.procW;
        const rawLastY = this.focusY * this.procH;
        minX = Math.max(2, Math.floor(rawLastX - rx));
        maxX = Math.min(this.procW - 2, Math.ceil(rawLastX + rx));
        minY = Math.max(2, Math.floor(rawLastY - ry));
        maxY = Math.min(this.procH - 2, Math.ceil(rawLastY + ry));
      }

      let sumX = 0;
      let sumY = 0;
      let count = 0;

      for (let y = minY; y < maxY; y += 2) {
        for (let x = minX; x < maxX; x += 2) {
          const idx = (y * this.procW + x) * 4;
          const hsv = rgbToHsv(data[idx], data[idx + 1], data[idx + 2]);
          if (
            hsv.s >= minSat &&
            hsv.v >= minVal &&
            hueDiff(hsv.h, th) <= hTol &&
            Math.abs(hsv.s - ts) <= sTol
          ) {
            sumX += x;
            sumY += y;
            count += 1;
          }
        }
      }

      if (count < 10) return null;
      const normRawX = (sumX / count) / this.procW;
      return {
        nx: mirror ? 1 - normRawX : normRawX,
        ny: (sumY / count) / this.procH
      };
    };

    return scan(true) || scan(false);
  }

  /**
   * 极简镜头叠加层：
   * - 就绪状态（AI 指尖/拳头加载完毕，或球体聚焦完成）：画面内**只保留下端 1/5 虚线 + 清晰聚焦点**
   *   - 底部 1/5 虚线亮白 = 已上膛（可挥过线发 1 球）；淡灰 = 已发球待落回底线下方重上膛；短闪金 = 发射瞬间
   * - 仅在球体未聚焦前显示居中对焦圆圈
   */
  _drawOverlay(mirror, now) {
    if (!this.overlayCanvas || !this.overlayCtx) return;
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.videoEl) {
      this.videoEl.style.transform = mirror ? 'scaleX(-1)' : 'none';
    }

    const lineY = Math.round(h * LAUNCH_LINE_Y);
    const isFlashing = now < this.flashUntil;
    const isArmed = this.launchState.armed;
    const isReady = this.isTrackingReady();

    ctx.save();

    // 1. 唯一保留的下端 1/5 虚线（上膛亮白，已发球未回落淡灰，发射瞬间闪暖金）
    if (isFlashing) {
      ctx.strokeStyle = '#FFD36B';
      ctx.lineWidth = 2.8;
    } else if (!isReady || isArmed) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = 2.2;
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = 1.8;
    }
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(8, lineY);
    ctx.lineTo(w - 8, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. 球体模式未聚焦前：显示极简居中对焦圆圈
    if (this.targetType === 'ball' && !this.ballFocused) {
      const cx = w / 2;
      const cy = h * 0.48;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#F28E70';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // 3. 极简清晰的聚焦追踪点（手在画面中时实时精准吸附于食指尖 / 拳心 / 球体，手离开立刻消失）
    if (isReady && this.focusX != null && this.focusY != null) {
      const fx = this.focusX * w;
      const fy = this.focusY * h;

      if (now < this.focusPulseUntil) {
        const remain = (this.focusPulseUntil - now) / 500;
        ctx.strokeStyle = '#FFD36B';
        ctx.globalAlpha = remain;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(fx, fy, 10 + (1 - remain) * 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = isFlashing ? '#FFD36B' : '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fx, fy, 9.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = isFlashing ? '#FFD36B' : (isArmed ? '#4CD97B' : '#F26B4E');
      ctx.beginPath();
      ctx.arc(fx, fy, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
