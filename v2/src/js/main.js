/**
 * 叠抛 OVERTOSS V2 — 主应用交互与视觉控制器
 * 完整融合：
 * 1) 「重叠demo」核心玩法：原木剑玉架 1–3 把共创、干蜡笔渐变 9 形态小精灵（眼神追球+眨眼）、
 *    抛球随机惊喜色、超 9 块柔退防脏、下落发光环接球 & 多人共振解锁 4 种交集手工暗纹彩蛋、
 *    80mm 1-bit 网点热敏票根 + 背光可拖拽半透明 PVC 透卡灯箱 + 真彩高清海报
 * 2) V1 实测打磨基建：AI 21 点手部骨架摄像头（微信可拖拽磁吸小窗 PiP + 共享 17MB 模型缓存）、
 *    瞬发九宫格体感甩抛、严格三模式互斥、真剑玉「一抛一接」动作接球判定、
 *    iOS/微信全平台音频解锁与独立 localStorage 档案持久化
 */

import {
  KENDAMA_PALETTES,
  EASTER_PATTERNS,
  REST_EXPRESSIONS,
  getOverlapRecipe,
  pickRandomThrowPalette,
  pickRandomShapeType
} from './palette.js';
import {
  clampNum,
  mapForceToCanvasTarget,
  mapPlanarFlickToGridTarget,
  computeArcVelocityForTarget
} from './physics.js';
import {
  createPaperPatternCanvas,
  bakeShapeSprite,
  drawFace,
  computeOverlapAndBakeEaster,
  renderThermalReceipt,
  paintPVCCardCanvas
} from './renderer.js';
import { V2SoundEngine } from './audio.js';
import { V2ArchiveStore, padEdition } from './archive.js';
import { V2CameraTracker } from './inputs/cameraTracker.js';
import { V2MotionTossController } from './inputs/motionToss.js';

function triggerHaptic(ms = 14) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // 忽略
    }
  }
}

class OvertossV2App {
  constructor() {
    // 脚本正常运行即立刻移除微信禁用脚本兜底卡片
    const jsBlockedTip = document.getElementById('jsBlockedTip');
    if (jsBlockedTip) jsBlockedTip.remove();

    this.dom = {
      posterStage: document.getElementById('posterStage'),
      canvas: document.getElementById('artCanvas'),
      stageHint: document.getElementById('stageHint'),
      hintText: document.getElementById('hintText'),
      easterToast: document.getElementById('easterToast'),
      kendamaRack: document.getElementById('kendamaRack'),
      dockStatus: document.getElementById('dockStatus'),

      btnModeManual: document.getElementById('btnModeManual'),
      btnModeCam: document.getElementById('btnModeCam'),
      btnModeMotion: document.getElementById('btnModeMotion'),
      manualModeLabel: document.getElementById('manualModeLabel'),
      cameraModeLabel: document.getElementById('cameraModeLabel'),
      motionModeLabel: document.getElementById('motionModeLabel'),
      btnMultiToss: document.getElementById('btnMultiToss'),
      btnSound: document.getElementById('btnSound'),
      soundIcon: document.getElementById('soundIcon'),
      btnArchive: document.getElementById('btnArchive'),
      archiveCount: document.getElementById('archiveCount'),
      btnClear: document.getElementById('btnClear'),
      btnFinish: document.getElementById('btnFinish'),
      btnMobileFinish: document.getElementById('btnMobileFinish'),

      cameraHud: document.getElementById('cameraHud'),
      camDragHandle: document.getElementById('camDragHandle'),
      camMiniBtn: document.getElementById('camMiniBtn'),
      camMiniHideBtn: document.getElementById('camMiniHideBtn'),
      camFlipBtn: document.getElementById('camFlipBtn'),
      camCloseBtn: document.getElementById('camCloseBtn'),
      camStopBtn: document.getElementById('camStopBtn'),
      camPreviewWrap: document.getElementById('camPreviewWrap'),
      camVideo: document.getElementById('camVideo'),
      camOverlay: document.getElementById('camOverlay'),
      camLoadWrap: document.getElementById('camLoadWrap'),
      camLoadFill: document.getElementById('camLoadFill'),
      camRetryAiBtn: document.getElementById('camRetryAiBtn'),
      camFocusBtn: document.getElementById('camFocusBtn'),
      camStatusText: document.getElementById('camStatusText'),

      motionHud: document.getElementById('motionHud'),
      motionCloseBtn: document.getElementById('motionCloseBtn'),
      motionStopBtn: document.getElementById('motionStopBtn'),
      motionGridMini: document.getElementById('motionGridMini'),
      motionCellBadge: document.getElementById('motionCellBadge'),
      motionMirrorBtn: document.getElementById('motionMirrorBtn'),
      motionMeterFill: document.getElementById('motionMeterFill'),
      motionStatusText: document.getElementById('motionStatusText'),

      takeawayModal: document.getElementById('takeawayModal'),
      btnCloseModal: document.getElementById('btnCloseModal'),
      modalKicker: document.getElementById('modalKicker'),
      takeawayTabs: document.getElementById('takeawayTabs'),
      takeawayGrid: document.getElementById('takeawayGrid'),
      receiptPaper: document.getElementById('receiptPaper'),
      receiptImg: document.getElementById('receiptImg'),
      posterImg: document.getElementById('posterImg'),
      pvcPlayground: document.getElementById('pvcPlayground'),
      cardPickupGuide: document.getElementById('cardPickupGuide'),
      recipeSummary: document.getElementById('recipeSummary'),
      btnDownloadPoster: document.getElementById('btnDownloadPoster'),
      btnDownloadTicket: document.getElementById('btnDownloadTicket'),
      btnShareCurrent: document.getElementById('btnShareCurrent'),
      btnNextSession: document.getElementById('btnNextSession'),
      btnMobileDownload: document.getElementById('btnMobileDownload'),
      btnMobileShare: document.getElementById('btnMobileShare'),
      btnMobileNext: document.getElementById('btnMobileNext'),

      archiveModal: document.getElementById('archiveModal'),
      btnCloseArchive: document.getElementById('btnCloseArchive'),
      btnClearArchive: document.getElementById('btnClearArchive'),
      archiveGrid: document.getElementById('archiveGrid')
    };

    this.ctx = this.dom.canvas.getContext('2d');
    this.paperTile = createPaperPatternCanvas();
    this.paperPattern = null;

    this.audio = new V2SoundEngine();
    this.archive = new V2ArchiveStore();

    this.activeInputMode = 'manual'; // 严格单选互斥：'manual' | 'camera' | 'motion'
    this._modeSeq = 0;
    this.cameraHudVisible = false;
    this.cameraHudMini = false;
    this.cameraPipPos = null;
    this.motionHudVisible = false;
    this._motionCellTimer = null;
    this._toastTimer = null;

    this.currentTakeaway = null;
    this.activeTakeawayTab = 'pvc';

    this.state = {
      edition: this.archive.getNextEditionNumber(),
      pickedSlots: [0],
      activeThrowSlot: 0,
      stampedShapes: [],
      easterOverlays: [],
      flyingShapes: [],
      recipes: [],
      unlockedEasters: [],
      sparkles: [],
      overlapCount: 0,
      hasInteracted: false,
      width: 960,
      height: 640,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      nextSeed: 1001,
      easterCursor: 0
    };

    this.drag = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      currX: 0,
      currY: 0,
      startTime: 0
    };

    this._initHardwareInputs();
    this._init();
  }

  _initHardwareInputs() {
    this.cameraTracker = new V2CameraTracker({
      videoEl: this.dom.camVideo,
      overlayCanvas: this.dom.camOverlay,
      isCatchWindowActive: () => this.hasCatchableFlying('camera'),
      onToss: ({ aimX, forceNorm }) => {
        if (this.activeInputMode !== 'camera') return;
        const slot = this.state.activeThrowSlot;
        const { targetX, targetY } = mapForceToCanvasTarget({
          width: this.state.width,
          height: this.state.height,
          aimX,
          forceNorm,
          jitterX: (Math.random() - 0.5) * this.state.width * 0.03,
          jitterY: (Math.random() - 0.5) * this.state.height * 0.03
        });
        const startX = clampNum(targetX + (Math.random() - 0.5) * 32, this.state.width * 0.14, this.state.width * 0.86);
        const startY = this.state.height * 0.86;
        this.launchTossToTarget({
          startX,
          startY,
          targetX,
          targetY,
          ownerSlot: slot,
          powerFactor: 0.78 + forceNorm * 0.45,
          source: 'camera'
        });
        this._advanceThrowSlot();
        triggerHaptic(15);
      },
      onCatch: ({ reason }) => {
        if (this.activeInputMode !== 'camera') return;
        const label = reason === 'steady-catch' ? '摄像头空中稳停接住' : '摄像头一抛一接稳接';
        if (this.tryCatchFlying(null, null, label)) {
          triggerHaptic(24);
        }
      },
      onStatus: (msg, isErr) => {
        this.dom.camStatusText.textContent = msg;
        if (isErr) this.showToast(msg, 3200);
      },
      onStateChange: ({ isAiMode, aiError, ballFocused }) => {
        const cleanLens = isAiMode || ballFocused;
        this.dom.cameraHud.classList.toggle('is-clean-lens', cleanLens);
        this.dom.camRetryAiBtn.classList.toggle('hidden', !(isAiMode && aiError));
        this.dom.camFocusBtn.classList.toggle('hidden', isAiMode);
        this.dom.camFocusBtn.classList.toggle('is-locked', Boolean(ballFocused));
        this.dom.camFocusBtn.textContent = ballFocused ? '🎯 重新聚焦球体' : '🎯 聚焦锁定球体';
      },
      onLoadProgress: ({ visible, percent }) => {
        this.dom.camLoadWrap.classList.toggle('hidden', !visible);
        this.dom.camLoadFill.style.width = `${clampNum(percent || 0, 0, 100)}%`;
      }
    });

    this.motionController = new V2MotionTossController({
      isCatchWindowActive: () => this.hasCatchableFlying('motion'),
      onToss: ({ dirX, forceNorm }) => {
        if (this.activeInputMode !== 'motion') return;
        const slot = this.state.activeThrowSlot;
        const gridHit = mapPlanarFlickToGridTarget({
          width: this.state.width,
          height: this.state.height,
          dirX,
          forceNorm,
          jitterX: (Math.random() - 0.5) * this.state.width * 0.04,
          jitterY: (Math.random() - 0.5) * this.state.height * 0.035
        });
        this._flashMotionGridCell(gridHit.cell, gridHit.label);
        this.launchTossToTarget({
          startX: this.state.width * (0.5 + dirX * 0.14),
          startY: this.state.height * 0.87,
          targetX: gridHit.targetX,
          targetY: gridHit.targetY,
          ownerSlot: slot,
          powerFactor: 0.78 + forceNorm * 0.45,
          source: 'motion'
        });
        this._advanceThrowSlot();
        triggerHaptic(20);
      },
      onCatch: () => {
        if (this.activeInputMode !== 'motion') return;
        if (this.tryCatchFlying(null, null, '体感回顿稳稳接住')) {
          triggerHaptic(28);
        }
      },
      onGauge: (ratio) => {
        this.dom.motionMeterFill.style.width = `${Math.round(clampNum(ratio, 0, 1) * 100)}%`;
      },
      onStatus: (msg, isErr) => {
        this.dom.motionStatusText.textContent = msg;
        if (isErr) this.showToast(msg, 3000);
      }
    });
  }

  _init() {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (isTouch && this.dom.manualModeLabel) {
      this.dom.manualModeLabel.textContent = '触屏甩抛';
    }

    this._resizeCanvas();
    this._renderKendamaRack();
    this._syncArchiveBadge();
    this._syncModeUI();
    this._bindEvents();

    // 开场自动绽放第一把原木剑玉的底色小精灵，让画布第一眼充满手作呼吸感
    this.spawnBaseShapeForSlot(0);

    window.addEventListener('resize', () => {
      const prevW = this.state.width;
      const prevH = this.state.height;
      this._resizeCanvas();
      if (prevW > 0 && prevH > 0) {
        const sx = this.state.width / prevW;
        const sy = this.state.height / prevH;
        this.state.stampedShapes.forEach((s) => {
          s.x *= sx;
          s.y *= sy;
        });
        this.state.easterOverlays.forEach((o) => {
          o.x *= sx;
          o.y *= sy;
          o.w *= sx;
          o.h *= sy;
        });
      }
      this._clampCameraPipPosition(false);
    });

    this._lastFrameTime = performance.now();
    const tick = (now) => {
      const dtSec = Math.min(0.05, Math.max(0.004, (now - this._lastFrameTime) / 1000));
      this._lastFrameTime = now;
      this._updatePhysics(dtSec);
      this._drawPosterScene(this.ctx, this.state.width, this.state.height, now / 1000, false);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _resizeCanvas() {
    const rect = this.dom.posterStage.getBoundingClientRect();
    this.state.width = Math.max(280, Math.floor(rect.width));
    this.state.height = Math.max(260, Math.floor(rect.height));
    this.state.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.dom.canvas.width = Math.floor(this.state.width * this.state.dpr);
    this.dom.canvas.height = Math.floor(this.state.height * this.state.dpr);
    this.ctx.setTransform(this.state.dpr, 0, 0, this.state.dpr, 0, 0);
    this.paperPattern = this.ctx.createPattern(this.paperTile, 'repeat');
  }

  // --------------------------------------------------------------------------
  // 原木剑玉架：支持 1–3 把同时拿起共创
  // --------------------------------------------------------------------------
  _renderKendamaRack() {
    this.dom.kendamaRack.innerHTML = '';
    KENDAMA_PALETTES.forEach((pal) => {
      const isPicked = this.state.pickedSlots.includes(pal.slot);
      const isCurrent = this.state.activeThrowSlot === pal.slot && isPicked;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `kendama-slot${isPicked ? ' picked' : ''}${isCurrent ? ' current' : ''}`;
      btn.style.setProperty('--slot-color', pal.solid);
      btn.innerHTML = `
        <div class="kendama-icon">
          <div class="k-ball" style="background: linear-gradient(135deg, ${pal.stops[0]}, ${pal.stops[2]})"></div>
          <div class="k-handle"></div>
        </div>
        <div class="k-meta">
          <span class="k-name">${pal.num} ${pal.name}</span>
          <span class="k-mood">${pal.mood}</span>
          <span class="k-state">${isPicked ? (isCurrent ? '已拿起 · 点击放下' : '共创中 · 点击切换') : '点击拿起选色'}</span>
        </div>
      `;
      btn.addEventListener('click', () => this._handleSlotClick(pal.slot));
      this.dom.kendamaRack.appendChild(btn);
    });

    const n = this.state.pickedSlots.length;
    const modeLabel = n === 1 ? '单人创作模式' : `${n} 人同屏共创中`;
    this.dom.dockStatus.innerHTML = `已拿起 <strong>${n}</strong> 把剑玉 · ${modeLabel}（最多 3 人）`;
    this.cameraTracker.syncKendamaSlot(this.state.activeThrowSlot);
  }

  _handleSlotClick(slot) {
    this.audio.unlock();
    const idx = this.state.pickedSlots.indexOf(slot);
    if (idx === -1) {
      if (this.state.pickedSlots.length >= 3) {
        this.state.pickedSlots.shift();
      }
      this.state.pickedSlots.push(slot);
      this.state.activeThrowSlot = slot;
      this.audio.playPickup(slot);
      this.spawnBaseShapeForSlot(slot);
    } else if (this.state.activeThrowSlot !== slot) {
      this.state.activeThrowSlot = slot;
      this.audio.playPickup(slot);
    } else if (this.state.pickedSlots.length > 1) {
      this.state.pickedSlots.splice(idx, 1);
      this.state.activeThrowSlot = this.state.pickedSlots[this.state.pickedSlots.length - 1];
      this.audio.playPickup(slot);
    }
    triggerHaptic(10);
    this._renderKendamaRack();
  }

  _advanceThrowSlot() {
    if (this.state.pickedSlots.length > 1) {
      const curIdx = this.state.pickedSlots.indexOf(this.state.activeThrowSlot);
      this.state.activeThrowSlot = this.state.pickedSlots[(curIdx + 1) % this.state.pickedSlots.length];
      this._renderKendamaRack();
    }
  }

  spawnBaseShapeForSlot(slot) {
    const pal = KENDAMA_PALETTES[slot] || KENDAMA_PALETTES[0];
    const seed = ++this.state.nextSeed;
    const shapeType = pal.preferredShapes[seed % pal.preferredShapes.length];
    const baseR = Math.min(this.state.width, this.state.height) * (0.145 + Math.random() * 0.03);

    const spreadPositions = [
      { x: 0.34, y: 0.44 },
      { x: 0.62, y: 0.40 },
      { x: 0.46, y: 0.64 },
      { x: 0.68, y: 0.62 }
    ];
    const anchor = spreadPositions[slot % spreadPositions.length];
    const x = this.state.width * (anchor.x + (Math.random() - 0.5) * 0.1);
    const y = this.state.height * (anchor.y + (Math.random() - 0.5) * 0.1);

    const shape = this._createShapeObject({
      x,
      y,
      radius: baseR,
      palette: pal,
      shapeType,
      seed,
      ownerSlot: slot,
      rotation: (Math.random() - 0.5) * 0.45
    });
    shape.animScale = 0.15;
    shape.scaleVel = 0.12;
    this.stampShapeToPoster(shape, false);
  }

  _createShapeObject({ x, y, radius, palette, shapeType, seed, ownerSlot, rotation }) {
    const sprite = bakeShapeSprite(shapeType, radius, palette, seed);
    const expr = REST_EXPRESSIONS[seed % REST_EXPRESSIONS.length];
    return {
      id: seed,
      seed,
      ownerSlot,
      palette,
      shapeType,
      radius,
      sprite,
      x,
      y,
      rotation: rotation || 0,
      scaleX: 1,
      scaleY: 1,
      animScale: 1,
      scaleVel: 0,
      opacity: 1,
      targetOpacity: 1,
      expression: expr,
      blinkOffset: Math.random() * 5,
      breathOffset: Math.random() * Math.PI * 2,
      joyTimer: 0,
      isFlying: false
    };
  }

  // --------------------------------------------------------------------------
  // 统一浮缓重力抛球（快起抛 + 约 0.7s 发光环下落接球窗）
  // --------------------------------------------------------------------------
  launchTossToTarget({
    startX,
    startY,
    targetX,
    targetY,
    ownerSlot,
    powerFactor = 0.95,
    source = 'manual',
    autoCatch = false
  }) {
    if (!this.state.hasInteracted) {
      this.state.hasInteracted = true;
      this.dom.stageHint.classList.add('faded');
    }

    const basePal = KENDAMA_PALETTES[ownerSlot] || KENDAMA_PALETTES[0];
    const pal = pickRandomThrowPalette(basePal.id);
    const seed = ++this.state.nextSeed;
    const shapeType = pickRandomShapeType(pal);
    const radius = Math.min(this.state.width, this.state.height) * (0.105 + 0.042 * clampNum(powerFactor, 0.72, 1.25));

    const arc = computeArcVelocityForTarget({
      width: this.state.width,
      height: this.state.height,
      startX,
      startY,
      targetX,
      targetY
    });

    const shape = this._createShapeObject({
      x: arc.startX,
      y: arc.startY,
      radius,
      palette: pal,
      shapeType,
      seed,
      ownerSlot,
      rotation: (Math.random() - 0.5) * 0.65
    });
    shape.isFlying = true;

    const flyObj = {
      shape,
      x: arc.startX,
      y: arc.startY,
      vx: arc.vx,
      vy: arc.vy,
      gravityUp: arc.gravityUp,
      gravityDown: arc.gravityDown,
      landX: arc.landX,
      landY: arc.landY,
      age: 0,
      hasPeaked: false,
      catchable: false,
      autoCatch,
      source,
      ghosts: [],
      ghostTick: 0
    };

    this.state.flyingShapes.push(flyObj);
    this.audio.playToss();
    return flyObj;
  }

  hasCatchableFlying(sourceFilter = null) {
    return this.state.flyingShapes.some(
      (f) => f.catchable && (!sourceFilter || f.source === sourceFilter)
    );
  }

  tryCatchFlying(clickX, clickY, customReason = '稳稳接住剑玉') {
    for (let i = this.state.flyingShapes.length - 1; i >= 0; i--) {
      const f = this.state.flyingShapes[i];
      if (!f.catchable) continue;

      const hit =
        clickX === null ||
        Math.hypot(clickX - f.x, clickY - f.y) <= f.shape.radius * 1.48;
      if (hit) {
        f.shape.x = clampNum(f.x, this.state.width * 0.14, this.state.width * 0.86);
        f.shape.y = clampNum(f.y, this.state.height * 0.18, this.state.height * 0.78);
        this.state.flyingShapes.splice(i, 1);
        this.stampShapeToPoster(f.shape, true, customReason);
        return true;
      }
    }
    return false;
  }

  triggerMultiplayerDemoToss() {
    this.audio.unlock();
    if (this.state.pickedSlots.length < 2) {
      const nextSlots = [0, 1, 2, 3].filter((s) => !this.state.pickedSlots.includes(s));
      const addCount = this.state.pickedSlots.length === 0 ? 3 : 2 - this.state.pickedSlots.length + 1;
      for (let i = 0; i < Math.min(addCount, nextSlots.length); i++) {
        const slot = nextSlots[i];
        this.state.pickedSlots.push(slot);
        this.spawnBaseShapeForSlot(slot);
      }
      this._renderKendamaRack();
    }

    const count = this.state.pickedSlots.length;
    const collageTargets = [
      { x: 0.30, y: 0.32 },
      { x: 0.54, y: 0.34 },
      { x: 0.72, y: 0.42 },
      { x: 0.36, y: 0.66 },
      { x: 0.62, y: 0.66 }
    ];
    const offsetSeed = this.state.stampedShapes.length % collageTargets.length;

    this.state.pickedSlots.forEach((slot, idx) => {
      const startX = this.state.width * (0.20 + (idx / Math.max(1, count - 1)) * 0.60);
      const startY = this.state.height * 0.86;
      const target = collageTargets[(offsetSeed + idx * 2) % collageTargets.length];
      const tx = this.state.width * (target.x + (Math.random() - 0.5) * 0.12);
      const ty = this.state.height * (target.y + (Math.random() - 0.5) * 0.12);

      setTimeout(() => {
        this.launchTossToTarget({
          startX,
          startY,
          targetX: tx,
          targetY: ty,
          ownerSlot: slot,
          powerFactor: 0.96 + Math.random() * 0.22,
          source: 'coplay',
          autoCatch: idx === count - 1
        });
      }, idx * 140);
    });
  }

  // --------------------------------------------------------------------------
  // 落印、精确叠色检测、手工版画暗纹彩蛋与超 9 块柔退防叠脏
  // --------------------------------------------------------------------------
  stampShapeToPoster(shape, triggerEasterBonus, bonusReason = '') {
    shape.isFlying = false;
    shape.scaleX = 1;
    shape.scaleY = 1;
    shape.animScale = 1.14;
    shape.scaleVel = -0.02;

    let overlappedAny = false;
    let bestPartner = null;
    let bestArea = 0;
    let bestCenter = null;

    for (let i = this.state.stampedShapes.length - 1; i >= 0; i--) {
      const other = this.state.stampedShapes[i];
      const check = computeOverlapAndBakeEaster(other, shape, null, this.state.width, this.state.height);
      if (check.overlapped) {
        overlappedAny = true;
        if (check.area > bestArea) {
          bestArea = check.area;
          bestPartner = other;
          bestCenter = check.center;
        }
        other.animScale = 1.09;
        other.joyTimer = triggerEasterBonus ? 2.8 : 1.3;
      }
    }

    let finalEaster = triggerEasterBonus;
    let reasonLabel = bonusReason;
    if (
      !finalEaster &&
      bestPartner &&
      bestPartner.ownerSlot !== shape.ownerSlot &&
      this.state.pickedSlots.length > 1
    ) {
      if (Math.random() < 0.72) {
        finalEaster = true;
        reasonLabel = '多人交叠共振';
      }
    }

    if (overlappedAny && bestPartner) {
      this.state.overlapCount++;
      const recipe = getOverlapRecipe(bestPartner.palette, shape.palette);
      this.state.recipes.push({
        fromA: bestPartner.palette,
        fromB: shape.palette,
        result: recipe
      });

      if (finalEaster) {
        const pattern = EASTER_PATTERNS[this.state.easterCursor % EASTER_PATTERNS.length];
        this.state.easterCursor++;

        const baked = computeOverlapAndBakeEaster(bestPartner, shape, pattern, this.state.width, this.state.height);
        if (baked.overlay) {
          this.state.easterOverlays.push(baked.overlay);
        }

        if (!this.state.unlockedEasters.some((e) => e.id === pattern.id)) {
          this.state.unlockedEasters.push(pattern);
        }
        shape.joyTimer = 3.2;
        bestPartner.joyTimer = 3.2;

        if (bestCenter) this._spawnSparkles(bestCenter.x, bestCenter.y, shape.palette.solid);
        this.audio.playCatchEasterEgg();
        triggerHaptic(24);
        this.showToast(`${pattern.icon} ${reasonLabel || '稳稳接住剑玉'}！解锁手工暗纹【${pattern.name}】· ${recipe.name}`, 3000);
      } else {
        this.audio.playStamp(true);
      }
    } else if (finalEaster) {
      shape.joyTimer = 2.4;
      this._spawnSparkles(shape.x, shape.y, shape.palette.solid);
      this.audio.playCatchEasterEgg();
      this.showToast('✦ 稳稳接住剑玉！往已有色块上抛就能印出手工暗纹彩蛋～', 2600);
    } else {
      this.audio.playStamp(false);
    }

    this.state.stampedShapes.push(shape);

    // 防叠脏保护：超 9 块柔退，最多留 15 块
    const maxBright = 9;
    if (this.state.stampedShapes.length > maxBright) {
      for (let i = 0; i < this.state.stampedShapes.length - maxBright; i++) {
        this.state.stampedShapes[i].targetOpacity = Math.max(
          0.24,
          0.68 - (this.state.stampedShapes.length - maxBright - i) * 0.14
        );
      }
    }
    if (this.state.stampedShapes.length > 15) {
      this.state.stampedShapes.shift();
    }
  }

  _spawnSparkles(cx, cy, color) {
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 110 + Math.random() * 210;
      this.state.sparkles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 4,
        alpha: 1,
        color: i % 2 === 0 ? '#2b3962' : color
      });
    }
  }

  showToast(msg, duration = 2600) {
    this.dom.easterToast.textContent = msg;
    this.dom.easterToast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.dom.easterToast.classList.remove('show');
    }, duration);
  }

  // --------------------------------------------------------------------------
  // 物理步进 & 60fps 渲染
  // --------------------------------------------------------------------------
  _updatePhysics(dtSec) {
    const frameFactor = dtSec * 60;

    for (const item of this.state.stampedShapes) {
      const force = (1 - item.animScale) * 0.18 * frameFactor;
      item.scaleVel = (item.scaleVel + force) * Math.pow(0.74, frameFactor);
      item.animScale += item.scaleVel;
      item.opacity += (item.targetOpacity - item.opacity) * Math.min(1, 0.08 * frameFactor);
      if (item.joyTimer > 0) item.joyTimer = Math.max(0, item.joyTimer - dtSec);
    }

    for (const ov of this.state.easterOverlays) {
      ov.opacity += (ov.targetOpacity - ov.opacity) * Math.min(1, 0.12 * frameFactor);
    }

    for (let i = this.state.flyingShapes.length - 1; i >= 0; i--) {
      const f = this.state.flyingShapes[i];
      f.age += dtSec;

      const g = f.vy < 0 ? f.gravityUp : f.gravityDown;
      f.vy += g * dtSec;
      f.x += f.vx * dtSec;
      f.y += f.vy * dtSec;

      const minX = this.state.width * 0.11;
      const maxX = this.state.width * 0.89;
      if (f.x < minX) {
        f.x = minX;
        f.vx = Math.abs(f.vx) * 0.55;
      } else if (f.x > maxX) {
        f.x = maxX;
        f.vx = -Math.abs(f.vx) * 0.55;
      }
      if (f.y < this.state.height * 0.09) {
        f.y = this.state.height * 0.09;
        f.vy = Math.abs(f.vy) * 0.35;
      }

      if (f.vy >= 0) {
        f.hasPeaked = true;
        f.catchable = true;
      }

      const speed = Math.hypot(f.vx, f.vy) / 60;
      const stretch = Math.min(0.22, speed * 0.012);
      f.shape.scaleX = 1 - stretch * 0.5;
      f.shape.scaleY = 1 + stretch;
      f.shape.rotation += (f.vx / 60) * 0.004 * frameFactor;

      f.ghostTick++;
      if (f.ghostTick % 2 === 0) {
        f.ghosts.push({
          x: f.x,
          y: f.y,
          rotation: f.shape.rotation,
          scaleX: f.shape.scaleX,
          scaleY: f.shape.scaleY,
          alpha: 0.30
        });
        if (f.ghosts.length > 7) f.ghosts.shift();
      }
      for (const ghost of f.ghosts) ghost.alpha *= Math.pow(0.86, frameFactor);

      if (f.hasPeaked) {
        if (f.autoCatch && f.y >= f.landY - 18) {
          f.shape.x = clampNum(f.x, this.state.width * 0.14, this.state.width * 0.86);
          f.shape.y = clampNum(f.y, this.state.height * 0.18, this.state.height * 0.78);
          this.state.flyingShapes.splice(i, 1);
          this.stampShapeToPoster(f.shape, true, '多人同抛空中交叠');
          continue;
        }
        if (f.y >= f.landY || f.age > 2.8) {
          f.shape.x = clampNum(f.x, this.state.width * 0.14, this.state.width * 0.86);
          f.shape.y = clampNum(f.landY, this.state.height * 0.18, this.state.height * 0.78);
          this.state.flyingShapes.splice(i, 1);
          this.stampShapeToPoster(f.shape, false);
        }
      }
    }

    for (let i = this.state.sparkles.length - 1; i >= 0; i--) {
      const sp = this.state.sparkles[i];
      sp.x += sp.vx * dtSec;
      sp.y += sp.vy * dtSec;
      sp.vx *= Math.pow(0.94, frameFactor);
      sp.vy *= Math.pow(0.94, frameFactor);
      sp.alpha -= 0.022 * frameFactor;
      if (sp.alpha <= 0) this.state.sparkles.splice(i, 1);
    }
  }

  _drawPosterScene(targetCtx, W, H, timeSec, cleanExport = false) {
    targetCtx.save();
    targetCtx.fillStyle = this.paperPattern || '#FCFBF8';
    targetCtx.fillRect(0, 0, W, H);

    const padX = Math.max(16, Math.round(W * 0.052));
    const padTop = Math.max(30, Math.round(H * 0.072));
    const padBot = Math.max(36, Math.round(H * 0.092));

    this._drawRegistrationCross(targetCtx, padX - 8, padTop - 8);
    this._drawRegistrationCross(targetCtx, W - padX + 8, padTop - 8);
    this._drawRegistrationCross(targetCtx, padX - 8, H - padBot + 8);
    this._drawRegistrationCross(targetCtx, W - padX + 8, H - padBot + 8);

    targetCtx.strokeStyle = 'rgba(42, 47, 69, 0.08)';
    targetCtx.lineWidth = 1;
    targetCtx.strokeRect(padX, padTop, W - padX * 2, H - padTop - padBot);

    const metaSize = Math.max(9.5, Math.min(12.5, Math.round(W * 0.0115)));
    targetCtx.fillStyle = 'rgba(68, 72, 92, 0.58)';
    targetCtx.font = `600 ${metaSize}px Georgia, serif`;
    targetCtx.textAlign = 'left';
    targetCtx.fillText(W < 420 ? 'OVERTOSS · V2' : 'OVERTOSS · SOFT GRAVITY PRINT', padX, padTop - 10);

    targetCtx.textAlign = 'right';
    targetCtx.font = `600 ${metaSize}px monospace`;
    const pText = this.state.pickedSlots.length === 1 ? '1P SOLO' : `${this.state.pickedSlots.length}P CO-CREATE`;
    targetCtx.fillText(`NO.${padEdition(this.state.edition)} · ${pText}`, W - padX, padTop - 10);

    // 裁切画幅内部
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.rect(padX, padTop, W - padX * 2, H - padTop - padBot);
    targetCtx.clip();

    const lookTarget = this.state.flyingShapes.length > 0 ? this.state.flyingShapes[0] : null;

    // 1) 正片叠底层
    targetCtx.save();
    targetCtx.globalCompositeOperation = 'multiply';

    for (const item of this.state.stampedShapes) {
      const breath = cleanExport ? 1 : 1 + Math.sin(timeSec * 1.9 + item.breathOffset) * 0.012;
      const sc = item.animScale * breath;
      targetCtx.save();
      targetCtx.globalAlpha = item.opacity;
      targetCtx.translate(item.x, item.y);
      targetCtx.rotate(item.rotation);
      targetCtx.scale(sc, sc);
      targetCtx.drawImage(item.sprite.canvas, -item.sprite.size / 2, -item.sprite.size / 2);
      targetCtx.restore();
    }

    if (!cleanExport) {
      for (const f of this.state.flyingShapes) {
        for (const g of f.ghosts) {
          targetCtx.save();
          targetCtx.globalAlpha = g.alpha;
          targetCtx.translate(g.x, g.y);
          targetCtx.rotate(g.rotation);
          targetCtx.scale(g.scaleX, g.scaleY);
          targetCtx.drawImage(f.shape.sprite.canvas, -f.shape.sprite.size / 2, -f.shape.sprite.size / 2);
          targetCtx.restore();
        }
        targetCtx.save();
        targetCtx.globalAlpha = 0.94;
        targetCtx.translate(f.x, f.y);
        targetCtx.rotate(f.shape.rotation);
        targetCtx.scale(f.shape.scaleX, f.shape.scaleY);
        targetCtx.drawImage(f.shape.sprite.canvas, -f.shape.sprite.size / 2, -f.shape.sprite.size / 2);
        targetCtx.restore();
      }
    }
    targetCtx.restore();

    // 2) 手工版画暗纹彩蛋层（严格裁切于两色交集）
    for (const ov of this.state.easterOverlays) {
      targetCtx.save();
      targetCtx.globalAlpha = cleanExport ? ov.targetOpacity : ov.opacity;
      targetCtx.drawImage(ov.canvas, ov.x, ov.y, ov.w || ov.canvas.width, ov.h || ov.canvas.height);
      targetCtx.restore();
    }

    // 3) 灵动小表情层
    for (const item of this.state.stampedShapes) {
      const breath = cleanExport ? 1 : 1 + Math.sin(timeSec * 1.9 + item.breathOffset) * 0.012;
      const sc = item.animScale * breath;
      targetCtx.save();
      targetCtx.globalAlpha = Math.min(1, item.opacity + 0.12);
      targetCtx.translate(item.x, item.y);
      targetCtx.rotate(item.rotation);
      targetCtx.scale(sc, sc);
      drawFace(targetCtx, item, cleanExport ? null : lookTarget, timeSec);
      targetCtx.restore();
    }

    if (!cleanExport) {
      for (const f of this.state.flyingShapes) {
        targetCtx.save();
        targetCtx.translate(f.x, f.y);
        targetCtx.rotate(f.shape.rotation);
        targetCtx.scale(f.shape.scaleX, f.shape.scaleY);
        drawFace(targetCtx, f.shape, null, timeSec);
        targetCtx.restore();

        if (f.catchable) {
          const pulse = 1 + Math.sin(timeSec * 12) * 0.08;
          targetCtx.save();
          targetCtx.strokeStyle = 'rgba(44, 53, 84, 0.78)';
          targetCtx.lineWidth = 2.2;
          targetCtx.setLineDash([6, 5]);
          targetCtx.beginPath();
          targetCtx.arc(f.x, f.y, f.shape.radius * 1.06 * pulse, 0, Math.PI * 2);
          targetCtx.stroke();

          targetCtx.setLineDash([]);
          targetCtx.fillStyle = 'rgba(44, 53, 84, 0.9)';
          targetCtx.font = "700 11px 'PingFang SC', sans-serif";
          targetCtx.textAlign = 'center';
          const cueText =
            f.source === 'camera'
              ? '收手 / 点环 接住开彩蛋 ✦'
              : f.source === 'motion'
              ? '轻顿手机 / 点环 接住开彩蛋 ✦'
              : '点我 / 空格 接住开彩蛋 ✦';
          const labelY = Math.max(padTop + 16, f.y - f.shape.radius * 1.14);
          targetCtx.fillText(cueText, f.x, labelY);
          targetCtx.restore();
        }
      }

      if (this.drag.active) {
        const dist = Math.hypot(this.drag.currX - this.drag.startX, this.drag.currY - this.drag.startY);
        if (dist > 10) {
          const pal = KENDAMA_PALETTES[this.state.activeThrowSlot] || KENDAMA_PALETTES[0];
          targetCtx.save();
          targetCtx.strokeStyle = pal.solid;
          targetCtx.lineWidth = 2.5;
          targetCtx.setLineDash([5, 6]);
          targetCtx.beginPath();
          targetCtx.moveTo(this.drag.startX, this.drag.startY);
          targetCtx.lineTo(this.drag.currX, this.drag.currY);
          targetCtx.stroke();

          targetCtx.setLineDash([]);
          targetCtx.fillStyle = pal.solid;
          targetCtx.beginPath();
          targetCtx.arc(this.drag.currX, this.drag.currY, 7, 0, Math.PI * 2);
          targetCtx.fill();
          targetCtx.restore();
        }
      }

      for (const sp of this.state.sparkles) {
        targetCtx.save();
        targetCtx.globalAlpha = sp.alpha;
        targetCtx.fillStyle = sp.color;
        targetCtx.beginPath();
        targetCtx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }
    }

    targetCtx.restore();

    this._drawBottomRecipeBar(targetCtx, padX, H - Math.round(padBot * 0.48), W - padX * 2, W);
    targetCtx.restore();
  }

  _drawRegistrationCross(c, x, y) {
    c.save();
    c.strokeStyle = 'rgba(42, 47, 69, 0.24)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x - 5, y);
    c.lineTo(x + 5, y);
    c.moveTo(x, y - 5);
    c.lineTo(x, y + 5);
    c.stroke();
    c.restore();
  }

  _drawBottomRecipeBar(c, x, y, availW, canvasW) {
    const isNarrow = canvasW < 460;
    const fontSize = isNarrow ? 10.5 : Math.max(11, Math.min(13, Math.round(canvasW * 0.0118)));
    c.save();
    c.font = `600 ${fontSize}px 'PingFang SC', 'Microsoft YaHei', sans-serif`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';

    let curX = x;
    const latest = this.state.recipes[this.state.recipes.length - 1];
    if (latest) {
      if (isNarrow) {
        curX = this._drawMiniSwatch(c, curX, y, latest.fromA.solid, '', fontSize);
        curX = this._drawMiniSwatch(c, curX - 6, y, latest.fromB.solid, '→', fontSize);
        this._drawMiniSwatch(
          c,
          curX + 2,
          y,
          latest.result.color,
          `${latest.result.name} · ${latest.result.mood.split(' ')[0]}`,
          fontSize,
          true
        );
      } else {
        curX = this._drawMiniSwatch(c, curX, y, latest.fromA.solid, latest.fromA.name, fontSize);
        curX = this._drawTinyText(c, curX + 4, y, '+', '#8e887e');
        curX = this._drawMiniSwatch(c, curX + 6, y, latest.fromB.solid, latest.fromB.name, fontSize);
        curX = this._drawTinyText(c, curX + 4, y, '➔', '#8e887e');
        this._drawMiniSwatch(
          c,
          curX + 6,
          y,
          latest.result.color,
          `${latest.result.name} · ${latest.result.mood.split(' ')[0]}`,
          fontSize,
          true
        );
      }
    } else {
      const p = KENDAMA_PALETTES[this.state.activeThrowSlot] || KENDAMA_PALETTES[0];
      this._drawMiniSwatch(
        c,
        curX,
        y,
        p.solid,
        isNarrow ? `${p.name} · 抛起叠出新色` : `${p.name}（${p.mood}）· 抛起剑玉叠加新色`,
        fontSize
      );
    }

    if (this.state.unlockedEasters.length > 0) {
      const stamps = isNarrow
        ? this.state.unlockedEasters.map((e) => e.icon).join(' ')
        : this.state.unlockedEasters.map((e) => `${e.icon} ${e.name}`).join('  ');
      c.textAlign = 'right';
      c.fillStyle = '#415078';
      c.font = `600 ${fontSize}px 'PingFang SC', 'Microsoft YaHei', sans-serif`;
      c.fillText(stamps, x + availW, y);
    } else if (!isNarrow) {
      c.textAlign = 'right';
      c.fillStyle = 'rgba(110, 106, 98, 0.72)';
      c.font = `italic ${fontSize}px Georgia, serif`;
      c.fillText('We All Overlap · 独行原色，交叠生色', x + availW, y);
    }
    c.restore();
  }

  _drawMiniSwatch(c, x, y, color, label, fontSize, bold = false) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x + 5, y, 4.8, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = bold ? '#2a2f45' : '#5e5c57';
    c.font = `${bold ? 700 : 500} ${fontSize}px 'PingFang SC', 'Microsoft YaHei', sans-serif`;
    if (label) {
      c.fillText(label, x + 13, y);
      return x + 15 + c.measureText(label).width;
    }
    return x + 14;
  }

  _drawTinyText(c, x, y, text, color) {
    c.fillStyle = color;
    c.fillText(text, x, y);
    return x + c.measureText(text).width + 4;
  }

  // --------------------------------------------------------------------------
  // 模式切换（严格三模式互斥）& PiP 悬浮窗控制
  // --------------------------------------------------------------------------
  _syncModeUI() {
    const isManual = this.activeInputMode === 'manual';
    const isCam = this.activeInputMode === 'camera';
    const isMotion = this.activeInputMode === 'motion';

    this.dom.btnModeManual.classList.toggle('active', isManual);
    this.dom.btnModeCam.classList.toggle('active', isCam);
    this.dom.btnModeCam.classList.toggle('is-running', isCam);
    this.dom.btnModeMotion.classList.toggle('active', isMotion);
    this.dom.btnModeMotion.classList.toggle('is-running', isMotion);

    this.dom.cameraModeLabel.textContent = isCam ? '追球中' : '摄像头追球';
    this.dom.motionModeLabel.textContent = isMotion ? '体感中' : '体感甩抛';
    this.dom.posterStage.classList.toggle('is-non-manual', !isManual);

    if (isCam) {
      this.dom.hintText.innerHTML =
        '📷 AI 追球已开启：手/球先放虚线下方上膛→<strong>上挥过线发 1 球</strong>→下落亮环时<strong>回落收手 / 稳停</strong>即接球开暗纹！';
    } else if (isMotion) {
      this.dom.hintText.innerHTML =
        '📱 瞬发体感已开启：<strong>↖左甩 / ↑内扣 / ↗右甩</strong>抛球→下落亮环时<strong>轻顿一下手机</strong>即稳接开暗纹！';
    } else {
      this.dom.hintText.innerHTML =
        '在下方拿起 1–3 把剑玉，画布上<strong>向上一甩</strong>抛球；下落亮环时<strong>点圆环 / 按空格</strong>即可接住开暗纹彩蛋！';
    }
  }

  async _handleModeTap(mode) {
    this.audio.unlock();
    if (mode === 'camera' && this.activeInputMode === 'camera') {
      this._setCameraHudVisible(!this.cameraHudVisible, true);
      return;
    }
    if (mode === 'motion' && this.activeInputMode === 'motion') {
      this._setMotionHudVisible(!this.motionHudVisible, true);
      return;
    }
    await this._switchMode(mode);
  }

  async _switchMode(mode) {
    this.audio.unlock();
    const seq = ++this._modeSeq;

    this.drag.active = false;
    this.drag.pointerId = null;
    this.cameraTracker.stop();
    this._setCameraHudVisible(false);
    this.motionController.stop();
    this._setMotionHudVisible(false);

    if (mode === 'camera') {
      this.activeInputMode = 'camera';
      this._syncModeUI();
      this._setCameraHudMini(false, false);
      this._setCameraHudVisible(true);
      this.dom.camStatusText.textContent = '正在申请摄像头权限…';
      try {
        await this.cameraTracker.start();
        if (seq !== this._modeSeq) {
          this.cameraTracker.stop();
          return;
        }
        this.showToast('已切换 AI 摄像头追球（上挥抛球 · 下落亮环回落收手开彩蛋）', 2400);
      } catch {
        if (seq !== this._modeSeq) return;
        this.cameraTracker.stop();
        this._setCameraHudVisible(false);
        this.activeInputMode = 'manual';
      }
    } else if (mode === 'motion') {
      this.activeInputMode = 'motion';
      this._syncModeUI();
      this._setMotionHudVisible(true);
      try {
        await this.motionController.start();
        if (seq !== this._modeSeq) {
          this.motionController.stop();
          return;
        }
        this.showToast('已切换瞬发体感（甩动抛球 · 下落亮环轻顿接球开彩蛋）', 2400);
      } catch {
        if (seq !== this._modeSeq) return;
        this.motionController.stop();
        this._setMotionHudVisible(false);
        this.activeInputMode = 'manual';
      }
    } else {
      const wasOther = this.activeInputMode !== 'manual';
      this.activeInputMode = 'manual';
      if (wasOther) this.showToast('已切回触屏 / 鼠标甩抛模式', 1600);
    }

    if (seq === this._modeSeq) {
      this._syncModeUI();
    }
  }

  _setCameraHudVisible(visible, showHint = false) {
    this.cameraHudVisible = Boolean(visible);
    this.dom.cameraHud.classList.toggle('hidden', !this.cameraHudVisible);
    if (this.cameraHudVisible) {
      requestAnimationFrame(() => this._clampCameraPipPosition(this.cameraHudMini));
    }
    if (!this.cameraHudVisible && showHint && this.activeInputMode === 'camera') {
      this.showToast('已隐藏预览窗，AI 追球仍在后台运行 · 点顶栏「追球中」可重开', 2400);
    }
  }

  _setCameraHudMini(mini, showHint = false) {
    const hud = this.dom.cameraHud;
    const prevRect = this.cameraHudVisible && hud ? hud.getBoundingClientRect() : null;
    const prevCenterX = prevRect ? prevRect.left + prevRect.width / 2 : null;

    this.cameraHudMini = Boolean(mini);
    hud.classList.toggle('is-mini', this.cameraHudMini);
    if (this.cameraHudVisible) {
      requestAnimationFrame(() => {
        if (this.cameraHudMini && prevCenterX != null) {
          const w = hud.offsetWidth || 122;
          const pad = 10;
          const targetLeft =
            prevCenterX >= window.innerWidth / 2 ? Math.max(pad, window.innerWidth - w - pad) : pad;
          this.cameraPipPos = {
            left: targetLeft,
            top: this.cameraPipPos ? this.cameraPipPos.top : prevRect.top
          };
        }
        this._clampCameraPipPosition(this.cameraHudMini);
      });
    }
    if (this.cameraHudMini && showHint) {
      this.showToast('已缩成微信通话小窗，可自由拖动贴边 · 轻点展开', 2200);
    }
  }

  _clampCameraPipPosition(snapToEdge = false) {
    const hud = this.dom.cameraHud;
    if (!hud || !this.cameraHudVisible) return;

    const pad = 10;
    const rect = hud.getBoundingClientRect();
    const w = hud.offsetWidth || rect.width || 122;
    const h = hud.offsetHeight || rect.height || 148;
    const curLeft = this.cameraPipPos ? this.cameraPipPos.left : rect.left;
    const curTop = this.cameraPipPos ? this.cameraPipPos.top : rect.top;

    const maxLeft = Math.max(pad, window.innerWidth - w - pad);
    const maxTop = Math.max(pad + 56, window.innerHeight - h - pad);

    let nextLeft = clampNum(curLeft, pad, maxLeft);
    const nextTop = clampNum(curTop, pad, maxTop);

    if (snapToEdge) {
      nextLeft = nextLeft + w / 2 < window.innerWidth / 2 ? pad : maxLeft;
      hud.classList.add('is-snapping');
    } else {
      hud.classList.remove('is-snapping');
    }

    hud.style.right = 'auto';
    hud.style.left = `${Math.round(nextLeft)}px`;
    hud.style.top = `${Math.round(nextTop)}px`;
    this.cameraPipPos = { left: Math.round(nextLeft), top: Math.round(nextTop) };
  }

  _bindCameraPipDrag() {
    const hud = this.dom.cameraHud;
    const handle = this.dom.camDragHandle;
    const preview = this.dom.camPreviewWrap;
    let dragState = null;

    hud.addEventListener(
      'touchmove',
      (e) => {
        if (dragState) e.preventDefault();
      },
      { passive: false }
    );

    const startPipDrag = (e, allowTapExpand) => {
      if (e.button && e.button !== 0) return;
      if (e.target.closest('button')) return;

      const rect = hud.getBoundingClientRect();
      hud.classList.remove('is-snapping');
      hud.style.right = 'auto';
      hud.style.left = `${rect.left}px`;
      hud.style.top = `${rect.top}px`;

      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        moved: false,
        allowTapExpand
      };
      try {
        hud.setPointerCapture(e.pointerId);
      } catch {
        // 忽略
      }
      e.stopPropagation();
    };

    handle.addEventListener('pointerdown', (e) => {
      if (!this.cameraHudMini) startPipDrag(e, false);
    });
    const controlsBody = hud.querySelector('.cam-controls-body');
    if (controlsBody) {
      controlsBody.addEventListener('pointerdown', (e) => {
        if (!this.cameraHudMini && !e.target.closest('button')) startPipDrag(e, false);
      });
    }
    preview.addEventListener('pointerdown', (e) => {
      if (this.cameraHudMini) startPipDrag(e, true);
    });

    hud.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) > 6) {
        dragState.moved = true;
        hud.classList.add('is-dragging');
      }
      if (!dragState.moved) return;

      e.preventDefault();
      e.stopPropagation();
      const pad = 8;
      const maxLeft = Math.max(pad, window.innerWidth - hud.offsetWidth - pad);
      const maxTop = Math.max(pad, window.innerHeight - hud.offsetHeight - pad);
      const nextLeft = clampNum(dragState.originLeft + dx, pad, maxLeft);
      const nextTop = clampNum(dragState.originTop + dy, pad, maxTop);
      hud.style.left = `${nextLeft}px`;
      hud.style.top = `${nextTop}px`;
      this.cameraPipPos = { left: nextLeft, top: nextTop };
    });

    const endPipDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const { moved, allowTapExpand } = dragState;
      dragState = null;
      hud.classList.remove('is-dragging');
      if (!moved && allowTapExpand && this.cameraHudMini) {
        this._setCameraHudMini(false, false);
        return;
      }
      if (moved) this._clampCameraPipPosition(this.cameraHudMini);
    };
    hud.addEventListener('pointerup', endPipDrag);
    hud.addEventListener('pointercancel', endPipDrag);
  }

  _setMotionHudVisible(visible, showHint = false) {
    this.motionHudVisible = Boolean(visible);
    this.dom.motionHud.classList.toggle('hidden', !this.motionHudVisible);
    if (!this.motionHudVisible && showHint && this.activeInputMode === 'motion') {
      this.showToast('已隐藏设置框，体感甩抛与回顿接球仍在后台运行', 2200);
    }
  }

  _syncMotionMirrorBtn() {
    const on = Boolean(this.motionController.mirrorX);
    this.dom.motionMirrorBtn.classList.toggle('is-on', on);
    this.dom.motionMirrorBtn.setAttribute('aria-pressed', String(on));
    this.dom.motionMirrorBtn.textContent = on ? '⇄ 左右镜像：开' : '⇄ 左右镜像：关';
  }

  _flashMotionGridCell(cell, label) {
    this.dom.motionCellBadge.textContent = label || `${cell}号格`;
    const dots = this.dom.motionGridMini.querySelectorAll('.grid-dot');
    dots.forEach((d) => d.classList.toggle('is-hit', Number(d.dataset.cell) === cell));
    clearTimeout(this._motionCellTimer);
    this._motionCellTimer = setTimeout(() => {
      dots.forEach((d) => d.classList.remove('is-hit'));
    }, 1300);
  }

  // --------------------------------------------------------------------------
  // 出票带走物（80mm 1-bit 网点热敏票根 + 背光可拖拽 PVC 透卡灯箱 + 真彩高清海报）
  // --------------------------------------------------------------------------
  _buildSessionSummary() {
    const palMap = new Map();
    this.state.stampedShapes.forEach((s) => palMap.set(s.palette.id, s.palette));
    const usedPalettes = Array.from(palMap.values());
    if (usedPalettes.length === 0) usedPalettes.push(KENDAMA_PALETTES[0]);

    const recommendedCards = usedPalettes.slice(0, 2);
    if (recommendedCards.length < 2) {
      const fallback = KENDAMA_PALETTES.find((p) => p.id !== recommendedCards[0].id) || KENDAMA_PALETTES[1];
      recommendedCards.push(fallback);
    }

    const ownerSet = new Set(this.state.stampedShapes.map((s) => s.ownerSlot));
    const playerCount = Math.max(this.state.pickedSlots.length, ownerSet.size, 1);

    return {
      edition: this.state.edition,
      playerCount,
      shapeCount: this.state.stampedShapes.length,
      overlapCount: this.state.overlapCount,
      usedPalettes,
      recommendedCards,
      recipes: this.state.recipes.map((r) => r.result),
      easterEggs: this.state.unlockedEasters
    };
  }

  _settleFlyingShapesForExport() {
    while (this.state.flyingShapes.length > 0) {
      const f = this.state.flyingShapes.shift();
      f.shape.x = clampNum(f.landX, this.state.width * 0.14, this.state.width * 0.86);
      f.shape.y = clampNum(f.landY, this.state.height * 0.18, this.state.height * 0.78);
      this.stampShapeToPoster(f.shape, Boolean(f.autoCatch), f.autoCatch ? '多人同抛空中交叠' : '');
    }
  }

  _exportCleanPosterCanvas(targetLongEdge = 1600) {
    const w = Math.max(280, this.state.width);
    const h = Math.max(260, this.state.height);
    const scale = targetLongEdge / Math.max(w, h);
    const exportW = Math.round(w * scale);
    const exportH = Math.round(h * scale);
    const off = document.createElement('canvas');
    off.width = exportW;
    off.height = exportH;
    const octx = off.getContext('2d');
    octx.save();
    octx.scale(scale, scale);
    this._drawPosterScene(octx, w, h, 0, true);
    octx.restore();
    return off;
  }

  _openTakeawayModal() {
    this.audio.unlock();
    this._settleFlyingShapesForExport();
    const summary = this._buildSessionSummary();
    const posterCanvas = this._exportCleanPosterCanvas(1600);
    const receiptCanvas = renderThermalReceipt(posterCanvas, summary);

    const posterDataUrl = posterCanvas.toDataURL('image/png');
    const receiptDataUrl = receiptCanvas.toDataURL('image/png');

    this.currentTakeaway = {
      summary,
      posterDataUrl,
      receiptDataUrl,
      archivePosterThumb: this._exportCleanPosterCanvas(900).toDataURL('image/jpeg', 0.86)
    };

    this.dom.modalKicker.textContent = `EXHIBITION TAKEAWAY PREVIEW · EDITION NO.${padEdition(summary.edition)} · ${summary.playerCount}P`;
    this.dom.receiptImg.src = receiptDataUrl;
    this.dom.posterImg.src = posterDataUrl;

    // 重播纸张吐出动画
    this.dom.receiptPaper.style.animation = 'none';
    void this.dom.receiptPaper.offsetWidth;
    this.dom.receiptPaper.style.animation = '';
    this.audio.playReceiptPrint();
    triggerHaptic(22);

    this._buildDraggablePVCCards(summary);
    this._renderRecipePills(summary);
    this._setTakeawayTab('pvc');

    const canShare =
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function';
    this.dom.btnShareCurrent.classList.toggle('hidden', !canShare);
    this.dom.btnMobileShare.classList.toggle('hidden', !canShare);

    this.dom.takeawayModal.classList.remove('hidden');
  }

  _setTakeawayTab(tab) {
    this.activeTakeawayTab = tab;
    this.dom.takeawayGrid.dataset.activeTab = tab;
    this.dom.takeawayTabs.querySelectorAll('.takeaway-tab').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    if (tab === 'receipt') {
      this.dom.btnMobileDownload.textContent = '⬇ 下载热敏票根 PNG';
    } else if (tab === 'poster') {
      this.dom.btnMobileDownload.textContent = '⬇ 下载高清海报 PNG';
    } else {
      this.dom.btnMobileDownload.textContent = '⬇ 下载高清海报 PNG';
    }
  }

  _buildDraggablePVCCards(summary) {
    const pg = this.dom.pvcPlayground;
    pg.innerHTML = '';
    const isNarrow = window.innerWidth <= 860;
    const cardW = isNarrow ? 118 : 154;
    const cardH = isNarrow ? 168 : 220;

    const cardsToMake = [];
    summary.recommendedCards.forEach((pal, idx) => {
      const matchedShape = this.state.stampedShapes.find((s) => s.palette.id === pal.id);
      cardsToMake.push({
        isEasterCard: false,
        palette: pal,
        shapeType: matchedShape ? matchedShape.shapeType : pal.preferredShapes[0],
        seed: matchedShape ? matchedShape.seed : 200 + idx * 17,
        labelLeft: pal.name,
        labelRight: `PVC #0${idx + 1}`,
        initX: isNarrow ? (idx === 0 ? 22 : 112) : idx === 0 ? 74 : 194,
        initY: isNarrow ? (idx === 0 ? 34 : 62) : idx === 0 ? 52 : 82,
        initRot: idx === 0 ? -6 : 5
      });
    });

    if (summary.easterEggs.length > 0) {
      const pat = summary.easterEggs[0];
      cardsToMake.push({
        isEasterCard: true,
        pattern: pat,
        labelLeft: `${pat.icon} ${pat.name}`,
        labelRight: '暗纹卡',
        initX: isNarrow ? 196 : 330,
        initY: isNarrow ? 44 : 64,
        initRot: 8
      });
      this.dom.cardPickupGuide.innerHTML = `恭喜触发彩蛋！可带走 <strong>【${summary.recommendedCards[0].name}】+【${summary.recommendedCards[1].name}】</strong> 透卡，外加限定 <strong>【${pat.name}】透明肌理卡</strong>。把卡片拖到一起叠加试试！`;
    } else {
      this.dom.cardPickupGuide.innerHTML = `推荐搭配 <strong>【${summary.recommendedCards[0].name}】+【${summary.recommendedCards[1].name}】</strong> 半透明透卡。按住拖动卡片重叠，立刻看到真实正片叠底变色！`;
    }

    let zTop = 5;
    cardsToMake.forEach((cfg) => {
      const card = document.createElement('div');
      card.className = 'pvc-card';
      card.style.left = `${cfg.initX}px`;
      card.style.top = `${cfg.initY}px`;
      card.style.transform = `rotate(${cfg.initRot}deg)`;
      card.style.zIndex = String(++zTop);

      const c = document.createElement('canvas');
      paintPVCCardCanvas(c, cfg);
      card.appendChild(c);

      const label = document.createElement('div');
      label.className = 'pvc-label';
      label.innerHTML = `<span>${cfg.labelLeft}</span><span>${cfg.labelRight}</span>`;
      card.appendChild(label);

      let dragging = false;
      let ox = 0;
      let oy = 0;
      card.addEventListener('pointerdown', (e) => {
        dragging = true;
        card.style.zIndex = String(++zTop);
        const cardRect = card.getBoundingClientRect();
        ox = e.clientX - cardRect.left;
        oy = e.clientY - cardRect.top;
        try {
          card.setPointerCapture(e.pointerId);
        } catch {
          // 忽略
        }
        e.stopPropagation();
      });
      card.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        e.preventDefault();
        const pRect = pg.getBoundingClientRect();
        const nx = clampNum(e.clientX - pRect.left - ox, -16, Math.max(20, pRect.width - cardW + 16));
        const ny = clampNum(e.clientY - pRect.top - oy, -16, Math.max(20, pRect.height - cardH + 16));
        card.style.left = `${nx}px`;
        card.style.top = `${ny}px`;
      });
      const stopDrag = () => {
        dragging = false;
      };
      card.addEventListener('pointerup', stopDrag);
      card.addEventListener('pointercancel', stopDrag);

      pg.appendChild(card);
    });
  }

  _renderRecipePills(summary) {
    this.dom.recipeSummary.innerHTML = '';
    const addPill = (color, text) => {
      const el = document.createElement('span');
      el.className = 'recipe-pill';
      el.innerHTML = `<i class="recipe-dot" style="background:${color}"></i>${text}`;
      this.dom.recipeSummary.appendChild(el);
    };

    summary.usedPalettes.forEach((p) => addPill(p.solid, `原色 · ${p.name}`));
    const seen = new Set();
    summary.recipes.forEach((r) => {
      if (!seen.has(r.name)) {
        seen.add(r.name);
        addPill(r.color, `叠出 · ${r.name}（${r.mood.split(' ')[0]}）`);
      }
    });
    summary.easterEggs.forEach((e) => addPill('#2b3962', `${e.icon} 彩蛋 · ${e.name}`));
  }

  _downloadDataUrl(dataUrl, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
    this.showToast('已开始下载（手机 / 微信可直接长按图片保存至相册）', 2400);
  }

  async _shareDataUrl(dataUrl, filename) {
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: '叠抛 OVERTOSS V2',
          text: 'We All Overlap · 独行原色，交叠生色',
          files: [file]
        });
      } else {
        this._downloadDataUrl(dataUrl, filename);
      }
    } catch {
      // 用户取消分享
    }
  }

  _archiveCurrentAndStartNext() {
    if (!this.currentTakeaway) return;
    const { summary, archivePosterThumb } = this.currentTakeaway;

    this.archive.save({
      summary,
      posterDataUrl: archivePosterThumb
    });
    this._syncArchiveBadge();

    this.state.edition = this.archive.getNextEditionNumber();
    this._resetCanvasSession(true);
    this.dom.takeawayModal.classList.add('hidden');
    this.showToast(`已归档 NO.${padEdition(summary.edition)}，开启新一局叠抛！`, 2400);
  }

  _syncArchiveBadge() {
    this.dom.archiveCount.textContent = String(this.archive.list().length);
  }

  _renderArchiveModal() {
    const items = this.archive.list();
    this.dom.archiveGrid.innerHTML = '';
    if (items.length === 0) {
      this.dom.archiveGrid.innerHTML =
        '<p class="archive-empty">还没有归档作品哦～完成一局并点击「归档并开启下一局」后，作品会持久保存在当前设备。</p>';
      return;
    }

    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'archive-item';
      const easterBadge = item.easterNames && item.easterNames.length > 0 ? ` · ${item.easterNames[0]}` : '';
      card.innerHTML = `
        <img class="saveable-img" src="${item.posterDataUrl}" alt="Edition ${item.edition}" />
        <div class="archive-item-meta">
          <span>NO.${padEdition(item.edition)} · ${item.playerCount}P</span>
          <span style="display:inline-flex;align-items:center;gap:4px;">
            <i class="recipe-dot" style="background:${item.topColor || '#FF7262'}"></i>${item.topRecipe}
          </span>
        </div>
        <div class="archive-item-sub">
          <span>${item.shapeCount} 印 · ${item.overlapCount} 叠${easterBadge}</span>
          <div class="archive-item-actions">
            <a href="${item.posterDataUrl}" download="OVERTOSS_V2_NO${padEdition(item.edition)}.jpg">下载</a>
            <button type="button" class="del-btn">删除</button>
          </div>
        </div>
      `;
      card.querySelector('.del-btn').addEventListener('click', () => {
        this.archive.remove(item.id);
        this._syncArchiveBadge();
        this._renderArchiveModal();
      });
      this.dom.archiveGrid.appendChild(card);
    });
  }

  _resetCanvasSession(spawnInitial = true) {
    this.state.stampedShapes = [];
    this.state.easterOverlays = [];
    this.state.flyingShapes = [];
    this.state.recipes = [];
    this.state.unlockedEasters = [];
    this.state.sparkles = [];
    this.state.overlapCount = 0;

    if (spawnInitial) {
      this.state.pickedSlots.forEach((slot) => this.spawnBaseShapeForSlot(slot));
    }
    this._renderKendamaRack();
  }

  // --------------------------------------------------------------------------
  // 事件绑定
  // --------------------------------------------------------------------------
  _bindEvents() {
    const tryUnlockAudio = () => {
      if (this.audio.enabled) this.audio.unlock();
    };
    ['touchstart', 'touchend', 'click', 'pointerdown'].forEach((evt) => {
      window.addEventListener(evt, tryUnlockAudio, { capture: true, passive: true });
    });
    document.addEventListener('WeixinJSBridgeReady', tryUnlockAudio, false);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') tryUnlockAudio();
    });

    // 顶栏按钮
    this.dom.btnModeManual.addEventListener('click', () => this._switchMode('manual'));
    this.dom.btnModeCam.addEventListener('click', () => this._handleModeTap('camera'));
    this.dom.btnModeMotion.addEventListener('click', () => this._handleModeTap('motion'));
    this.dom.btnMultiToss.addEventListener('click', () => this.triggerMultiplayerDemoToss());

    this.dom.btnSound.addEventListener('click', () => {
      const on = this.audio.toggle();
      this.dom.soundIcon.textContent = on ? '🔊' : '🔇';
      this.dom.btnSound.setAttribute('aria-pressed', String(on));
      if (on) {
        this.audio.playPickup(0);
        this.showToast('音效已开启（如无声请调大手机媒体音量）', 1800);
      } else {
        this.showToast('已静音', 1200);
      }
    });

    this.dom.btnClear.addEventListener('click', () => {
      this._resetCanvasSession(true);
      this.audio.playPickup(0);
      this.showToast('画布已重置，重新开始叠抛创作！', 1600);
    });

    this.dom.btnFinish.addEventListener('click', () => this._openTakeawayModal());
    this.dom.btnMobileFinish.addEventListener('click', () => this._openTakeawayModal());

    // 摄像头 PiP 浮窗控制
    this.dom.camCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setCameraHudVisible(false, true);
    });
    this.dom.camMiniHideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setCameraHudVisible(false, true);
    });
    this.dom.camMiniBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setCameraHudMini(true, true);
    });
    this.dom.camStopBtn.addEventListener('click', () => this._switchMode('manual'));
    this.dom.camFlipBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const next = await this.cameraTracker.toggleFacingMode();
        this.showToast(next === 'environment' ? '已切换后置摄像头' : '已切换前置摄像头', 1600);
      } catch {
        // 状态已在 tracker 中提示
      }
    });

    this.dom.cameraHud.querySelectorAll('.cam-target-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.dom.cameraHud.querySelectorAll('.cam-target-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.cameraTracker.setTargetType(btn.dataset.target);
      });
    });

    this.dom.camRetryAiBtn.addEventListener('click', () => this.cameraTracker.retryAiLoad());
    this.dom.camFocusBtn.addEventListener('click', () => {
      if (this.cameraTracker.ballFocused) {
        this.cameraTracker.resetBallFocus();
        this.showToast('已重置对焦圈，请对准彩色球体重新聚焦', 1800);
      } else {
        const hex = this.cameraTracker.focusBallAt(0.5, 0.48);
        if (hex) this.showToast('球体聚焦成功！放虚线下方上膛→上抛→下落收接开彩蛋', 2200);
      }
    });

    this.dom.camPreviewWrap.addEventListener('click', (e) => {
      if (this.cameraHudMini) return;
      if (e.target.closest('button')) return;
      if (this.cameraTracker.targetType !== 'ball') return;
      const rect = this.dom.camPreviewWrap.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      if (this.cameraTracker.focusBallAt(nx, ny)) {
        this.showToast('球体已锁定！放底线下方上膛，抛过虚线发 1 球', 1900);
      }
    });
    this._bindCameraPipDrag();

    // 体感浮窗控制
    this.dom.motionCloseBtn.addEventListener('click', () => this._setMotionHudVisible(false, true));
    this.dom.motionStopBtn.addEventListener('click', () => this._switchMode('manual'));
    this._syncMotionMirrorBtn();
    this.dom.motionMirrorBtn.addEventListener('click', () => {
      this.motionController.setMirrorX(!this.motionController.mirrorX);
      this._syncMotionMirrorBtn();
      this.showToast(this.motionController.mirrorX ? '已开启左右镜像修正' : '已关闭左右镜像修正', 1600);
    });
    this.dom.motionHud.querySelectorAll('.motion-sens-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.motionController.setSensitivity(btn.dataset.sens);
        this.dom.motionHud.querySelectorAll('.motion-sens-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.showToast(`体感灵敏度已切为「${btn.textContent}」`, 1600);
      });
    });

    // 出票弹窗控制
    this.dom.btnCloseModal.addEventListener('click', () => this.dom.takeawayModal.classList.add('hidden'));
    this.dom.takeawayModal.addEventListener('click', (e) => {
      if (e.target === this.dom.takeawayModal) this.dom.takeawayModal.classList.add('hidden');
    });

    this.dom.takeawayTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.takeaway-tab');
      if (!btn) return;
      this._setTakeawayTab(btn.dataset.tab);
    });

    this.dom.btnDownloadPoster.addEventListener('click', () => {
      if (!this.currentTakeaway) return;
      const hd = this._exportCleanPosterCanvas(2000).toDataURL('image/png');
      this._downloadDataUrl(hd, `OVERTOSS_V2_叠抛海报_NO${padEdition(this.currentTakeaway.summary.edition)}.png`);
    });

    this.dom.btnDownloadTicket.addEventListener('click', () => {
      if (!this.currentTakeaway) return;
      this._downloadDataUrl(
        this.currentTakeaway.receiptDataUrl,
        `OVERTOSS_V2_热敏票根_NO${padEdition(this.currentTakeaway.summary.edition)}.png`
      );
    });

    const handleShare = () => {
      if (!this.currentTakeaway) return;
      const isReceipt = this.activeTakeawayTab === 'receipt';
      const url = isReceipt ? this.currentTakeaway.receiptDataUrl : this.currentTakeaway.posterDataUrl;
      const name = isReceipt
        ? `OVERTOSS_V2_热敏票根_NO${padEdition(this.currentTakeaway.summary.edition)}.png`
        : `OVERTOSS_V2_叠抛海报_NO${padEdition(this.currentTakeaway.summary.edition)}.png`;
      this._shareDataUrl(url, name);
    };
    this.dom.btnShareCurrent.addEventListener('click', handleShare);
    this.dom.btnMobileShare.addEventListener('click', handleShare);

    this.dom.btnMobileDownload.addEventListener('click', () => {
      if (!this.currentTakeaway) return;
      if (this.activeTakeawayTab === 'receipt') {
        this._downloadDataUrl(
          this.currentTakeaway.receiptDataUrl,
          `OVERTOSS_V2_热敏票根_NO${padEdition(this.currentTakeaway.summary.edition)}.png`
        );
      } else {
        const hd = this._exportCleanPosterCanvas(2000).toDataURL('image/png');
        this._downloadDataUrl(hd, `OVERTOSS_V2_叠抛海报_NO${padEdition(this.currentTakeaway.summary.edition)}.png`);
      }
    });

    this.dom.btnNextSession.addEventListener('click', () => this._archiveCurrentAndStartNext());
    this.dom.btnMobileNext.addEventListener('click', () => this._archiveCurrentAndStartNext());

    // 档案弹窗控制
    this.dom.btnArchive.addEventListener('click', () => {
      this._renderArchiveModal();
      this.dom.archiveModal.classList.remove('hidden');
    });
    this.dom.btnCloseArchive.addEventListener('click', () => this.dom.archiveModal.classList.add('hidden'));
    this.dom.archiveModal.addEventListener('click', (e) => {
      if (e.target === this.dom.archiveModal) this.dom.archiveModal.classList.add('hidden');
    });
    this.dom.btnClearArchive.addEventListener('click', () => {
      if (this.archive.list().length === 0) return;
      this.archive.clear();
      this._syncArchiveBadge();
      this._renderArchiveModal();
      this.showToast('已清空 V2 本地档案', 1600);
    });

    // 画布触屏/鼠标甩抛 + 全局点击接球环兜底
    this._bindCanvasEvents();

    // 键盘快捷键：空格接球开彩蛋、1-4 拿放剑玉、ESC 关闭弹窗
    window.addEventListener('keydown', (e) => {
      if (!this.dom.takeawayModal.classList.contains('hidden') || !this.dom.archiveModal.classList.contains('hidden')) {
        if (e.key === 'Escape') {
          this.dom.takeawayModal.classList.add('hidden');
          this.dom.archiveModal.classList.add('hidden');
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.tryCatchFlying(null, null, '空格稳稳接住剑玉');
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        this._handleSlotClick(Number(e.key) - 1);
      }
    });
  }

  _bindCanvasEvents() {
    const canvas = this.dom.canvas;
    const getPos = (evt) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((evt.clientX - rect.left) / Math.max(1, rect.width)) * this.state.width,
        y: ((evt.clientY - rect.top) / Math.max(1, rect.height)) * this.state.height
      };
    };

    canvas.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      e.preventDefault();
      this.audio.unlock();
      const pos = getPos(e);

      // 1) 所有模式下都优先允许轻点下落发光圆环兜底接球开彩蛋！
      if (this.tryCatchFlying(pos.x, pos.y, '稳稳接住剑玉')) {
        triggerHaptic(18);
        return;
      }

      // 2) 严格单模式互斥：非触屏/鼠标模式不启动画布拖拽甩抛
      if (this.activeInputMode !== 'manual') {
        const msg =
          this.activeInputMode === 'camera'
            ? '当前为 AI 摄像头追球模式（触屏甩抛已暂停，下落亮环仍可点环接球）'
            : '当前为体感甩抛模式（触屏甩抛已暂停，下落亮环仍可点环接球）';
        this.showToast(msg, 1900);
        return;
      }

      this.drag = {
        active: true,
        pointerId: e.pointerId,
        startX: pos.x,
        startY: pos.y,
        currX: pos.x,
        currY: pos.y,
        startTime: performance.now()
      };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // 忽略
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      const pos = getPos(e);
      this.drag.currX = pos.x;
      this.drag.currY = pos.y;
    });

    const endDrag = (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      this.drag.active = false;
      this.drag.pointerId = null;
      if (this.activeInputMode !== 'manual') return;

      const pos = getPos(e);
      const dx = pos.x - this.drag.startX;
      const dy = pos.y - this.drag.startY;
      const dist = Math.hypot(dx, dy);
      const dt = Math.max(40, performance.now() - this.drag.startTime);
      const slot = this.state.activeThrowSlot;

      if (dist < 18) {
        const startX = clampNum(pos.x + (Math.random() - 0.5) * 120, this.state.width * 0.18, this.state.width * 0.82);
        const startY = this.state.height * 0.85;
        this.launchTossToTarget({
          startX,
          startY,
          targetX: pos.x,
          targetY: clampNum(pos.y, this.state.height * 0.2, this.state.height * 0.76),
          ownerSlot: slot,
          powerFactor: 0.92 + Math.random() * 0.18,
          source: 'manual'
        });
      } else {
        const speedScale = clampNum(240 / dt, 0.78, 1.85);
        const vxEst = clampNum((dx / 15) * speedScale, -12, 12);
        const upMag = dy < -12 ? Math.abs(dy) : Math.max(95, dist);
        const vyEst = clampNum((upMag / 11) * speedScale, 12.5, 20.5);
        const landX = clampNum(this.drag.startX + vxEst * 26, this.state.width * 0.14, this.state.width * 0.86);
        const landY = clampNum(
          this.drag.startY - vyEst * 14 + (Math.random() - 0.45) * 90,
          this.state.height * 0.18,
          this.state.height * 0.76
        );
        const powerFactor = clampNum(Math.hypot(vxEst, vyEst) / 16, 0.74, 1.24);
        this.launchTossToTarget({
          startX: this.drag.startX,
          startY: clampNum(this.drag.startY, this.state.height * 0.40, this.state.height * 0.88),
          targetX: landX,
          targetY: landY,
          ownerSlot: slot,
          powerFactor,
          source: 'manual'
        });
      }

      triggerHaptic(12);
      this._advanceThrowSlot();
    };

    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', () => {
      this.drag.active = false;
      this.drag.pointerId = null;
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__overtossV2App = new OvertossV2App();
});
