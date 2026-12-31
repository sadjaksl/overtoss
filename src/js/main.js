/**
 * 叠抛 OVERTOSS — 主应用交互与界面控制器
 */

import { KENDAMA_MAP, KENDAMAS } from './palette.js';
import { OvertossEngine, mapForceToCanvasTarget, mapPlanarFlickToGridTarget } from './engine.js';
import { RisographRenderer } from './renderer.js';
import { SoundEngine } from './audio.js';
import { CameraTracker } from './inputs/cameraTracker.js';
import { MotionTossController } from './inputs/motionToss.js';
import { CoplaySimulator } from './inputs/coplaySimulator.js';
import {
  exportGalleryTicketDataUrl,
  exportPrintCardDataUrl,
  padEdition,
  renderArchiveThumbnail
} from './exporter.js';
import { ArchiveStore } from './archive.js';

function buildKendamaSvg(k) {
  return `
    <svg viewBox="0 0 36 44" fill="none" aria-hidden="true">
      <path d="M18 22L18 39" stroke="${k.stemColor}" stroke-width="4.2" stroke-linecap="round"/>
      <path d="M11 26.5C13.5 29 22.5 29 25 26.5" stroke="#C59E74" stroke-width="4" stroke-linecap="round"/>
      <circle cx="18" cy="14" r="11" fill="url(#ball_${k.id})"/>
      <circle cx="14.5" cy="10.2" r="2.6" fill="rgba(255,255,255,0.45)"/>
      <defs>
        <radialGradient id="ball_${k.id}" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(14 10) rotate(48) scale(16)">
          <stop stop-color="${k.ballLight}"/>
          <stop offset="0.7" stop-color="${k.hex}"/>
          <stop offset="1" stop-color="${k.ballDark}"/>
        </radialGradient>
      </defs>
    </svg>
  `;
}

function triggerHaptic(ms = 12) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // 静默忽略不支持振动的设备
    }
  }
}

class OvertossApp {
  constructor() {
    this.dom = {
      manualModeLabel: document.getElementById('manualModeLabel'),
      cameraModeLabel: document.getElementById('cameraModeLabel'),
      motionModeLabel: document.getElementById('motionModeLabel'),
      modeManualBtn: document.getElementById('modeManualBtn'),
      modeCameraBtn: document.getElementById('modeCameraBtn'),
      modeMotionBtn: document.getElementById('modeMotionBtn'),
      coplayBtn: document.getElementById('coplayBtn'),
      soundBtn: document.getElementById('soundBtn'),
      soundIcon: document.getElementById('soundIcon'),
      archiveBtn: document.getElementById('archiveBtn'),
      archiveCountBadge: document.getElementById('archiveCountBadge'),
      resetBtn: document.getElementById('resetBtn'),
      ticketBtn: document.getElementById('ticketBtn'),
      mobileTicketBtn: document.getElementById('mobileTicketBtn'),

      editionText: document.getElementById('editionText'),
      playerModeText: document.getElementById('playerModeText'),
      canvasHost: document.getElementById('canvasHost'),
      printCanvas: document.getElementById('printCanvas'),
      gestureHint: document.getElementById('gestureHint'),
      gestureIcon: document.getElementById('gestureIcon'),
      gestureTitle: document.getElementById('gestureTitle'),
      gestureSub: document.getElementById('gestureSub'),
      statusToast: document.getElementById('statusToast'),
      mixLegend: document.getElementById('mixLegend'),
      kendamaDock: document.getElementById('kendamaDock'),

      cameraHud: document.getElementById('cameraHud'),
      camDragHandle: document.getElementById('camDragHandle'),
      camMiniBtn: document.getElementById('camMiniBtn'),
      camMiniHideBtn: document.getElementById('camMiniHideBtn'),
      camVideo: document.getElementById('camVideo'),
      camOverlay: document.getElementById('camOverlay'),
      camPreviewWrap: document.getElementById('camPreviewWrap'),
      camFlipBtn: document.getElementById('camFlipBtn'),
      camCloseBtn: document.getElementById('camCloseBtn'),
      camStopBtn: document.getElementById('camStopBtn'),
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

      ticketModal: document.getElementById('ticketModal'),
      ticketModalSub: document.getElementById('ticketModalSub'),
      closeTicketModalBtn: document.getElementById('closeTicketModalBtn'),
      fmtPrintBtn: document.getElementById('fmtPrintBtn'),
      fmtTicketBtn: document.getElementById('fmtTicketBtn'),
      ticketSheetAnim: document.getElementById('ticketSheetAnim'),
      exportPreviewImg: document.getElementById('exportPreviewImg'),
      downloadPngBtn: document.getElementById('downloadPngBtn'),
      sharePngBtn: document.getElementById('sharePngBtn'),
      newCanvasBtn: document.getElementById('newCanvasBtn'),

      archiveModal: document.getElementById('archiveModal'),
      archiveList: document.getElementById('archiveList'),
      closeArchiveModalBtn: document.getElementById('closeArchiveModalBtn'),
      closeArchiveFooterBtn: document.getElementById('closeArchiveFooterBtn'),
      clearArchiveBtn: document.getElementById('clearArchiveBtn')
    };

    this.archive = new ArchiveStore();
    this.sound = new SoundEngine();

    this.heldColorId = KENDAMAS[0].id;
    this.lastColorId = KENDAMAS[0].id;
    this.activeInputMode = 'manual'; // 严格单选互斥：'manual' | 'camera' | 'motion'
    this._modeSeq = 0;
    this.cameraHudVisible = false;
    this.cameraHudMini = false;
    this.cameraPipPos = null; // { left, top }，记住用户拖到的位置
    this.motionHudVisible = false;

    this.engine = new OvertossEngine({
      editionNumber: this.archive.getNextEditionNumber(),
      onTossLaunched: (proj) => {
        this.sound.playTossWhoosh(proj.energy);
        this.dom.gestureHint.classList.add('is-faded');
      },
      onStampLanded: ({ stamp, primaryRecipe }) => {
        this.sound.playStamp(stamp.colorId);
        if (!primaryRecipe) {
          this._renderMixLegend(this.engine.latestMix);
        }
      },
      onOverlap: ({ stamp, other, recipe }) => {
        this.sound.playOverlapChord(stamp.colorId, other.colorId);
        triggerHaptic(18);
        this._renderMixLegend(recipe);
      }
    });

    this.renderer = new RisographRenderer(this.dom.printCanvas);

    this.coplay = new CoplaySimulator({
      engine: this.engine,
      onSimulatedToss: () => {}
    });

    this.cameraTracker = new CameraTracker({
      videoEl: this.dom.camVideo,
      overlayCanvas: this.dom.camOverlay,
      onToss: ({ aimX, forceNorm }) => {
        if (this.activeInputMode !== 'camera') return;
        const colorId = this._ensureHeldColor();
        const w = this.engine.width;
        const h = this.engine.height;
        // 按挥指/挥球方向与速度精准落点全画布
        const { targetX, targetY, stampEnergy } = mapForceToCanvasTarget({
          width: w,
          height: h,
          aimX,
          forceNorm,
          jitterX: (Math.random() - 0.5) * w * 0.03,
          jitterY: (Math.random() - 0.5) * h * 0.03
        });
        const startX = Math.max(w * 0.1, Math.min(w * 0.9, targetX));
        const startY = h * 0.95;
        this.engine.launchToss({
          colorId,
          startX,
          startY,
          targetX,
          targetY,
          energy: stampEnergy,
          source: 'camera'
        });
        triggerHaptic(15);
      },
      onStatus: (msg, isErr) => {
        this.dom.camStatusText.textContent = msg;
        if (isErr) this.showToast(msg, 3200);
      },
      onStateChange: ({ isAiMode, aiError, ballFocused }) => {
        // AI 指尖/拳头模式，或球体已聚焦时：镜头画面彻底极简，只保留单条虚线与聚焦点
        const cleanLens = isAiMode || ballFocused;
        this.dom.cameraHud.classList.toggle('is-clean-lens', cleanLens);
        if (this.dom.camRetryAiBtn) {
          this.dom.camRetryAiBtn.classList.toggle('is-hidden', !(isAiMode && aiError));
        }
        if (this.dom.camFocusBtn) {
          this.dom.camFocusBtn.classList.toggle('is-hidden', isAiMode);
          this.dom.camFocusBtn.classList.toggle('is-locked', Boolean(ballFocused));
          this.dom.camFocusBtn.textContent = ballFocused ? '🎯 重新聚焦球体' : '🎯 聚焦锁定球体';
        }
      },
      onLoadProgress: ({ visible, percent }) => {
        if (this.dom.camLoadWrap) {
          this.dom.camLoadWrap.classList.toggle('is-hidden', !visible);
        }
        if (this.dom.camLoadFill) {
          this.dom.camLoadFill.style.width = `${Math.max(0, Math.min(100, percent || 0))}%`;
        }
      }
    });

    this.motionController = new MotionTossController({
      onToss: ({ dirX, forceNorm }) => {
        if (this.activeInputMode !== 'motion') return;
        const colorId = this._ensureHeldColor();
        const w = this.engine.width;
        const h = this.engine.height;
        // 瞬发平面甩抛：位移方向定左中右三列（1/4/7、2/5/8、3/6/9），力度定上中下高度
        const gridHit = mapPlanarFlickToGridTarget({
          width: w,
          height: h,
          dirX,
          forceNorm,
          jitterX: (Math.random() - 0.5) * w * 0.045,
          jitterY: (Math.random() - 0.5) * h * 0.04
        });
        this._flashMotionGridCell(gridHit.cell, gridHit.label);
        this.engine.launchToss({
          colorId,
          startX: w * (0.5 + dirX * 0.14),
          startY: h * 0.95,
          targetX: gridHit.targetX,
          targetY: gridHit.targetY,
          energy: gridHit.stampEnergy,
          source: 'motion'
        });
        triggerHaptic(22);
      },
      onGauge: (ratio) => {
        this.dom.motionMeterFill.style.width = `${Math.round(ratio * 100)}%`;
      },
      onStatus: (msg, isErr) => {
        this.dom.motionStatusText.textContent = msg;
        if (isErr) this.showToast(msg, 3000);
      }
    });
    this._motionCellTimer = null;

    // 拖拽甩抛实时状态
    this.drag = {
      active: false,
      pointerId: null,
      colorId: this.heldColorId,
      startX: 0,
      startY: 0,
      currentX: 0,
      currentY: 0,
      previewVx: 0,
      previewVy: -680,
      samples: []
    };

    // 当前出票弹窗状态
    this.currentExportRecord = null;
    this.currentExportFormat = 'print'; // 'print' | 'ticket'
    this.currentExportDataUrl = '';
    this._toastTimer = null;
    this._lastRafTime = performance.now();

    this._init();
  }

  _init() {
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (isTouch && this.dom.manualModeLabel) {
      this.dom.manualModeLabel.textContent = '触屏甩抛';
    }

    this._buildKendamaDock();
    this._bindEvents();
    this._syncHeaderMeta();
    this._syncArchiveBadge();
    this._resizeCanvas();

    window.addEventListener('resize', () => {
      this._resizeCanvas();
      this._clampCameraPipPosition(false);
    });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this._resizeCanvas()).observe(this.dom.canvasHost);
    }

    this._startLoop();
  }

  _ensureHeldColor() {
    if (!this.heldColorId) {
      this.heldColorId = this.lastColorId || KENDAMAS[0].id;
      this._renderDockState();
    }
    return this.heldColorId;
  }

  _buildKendamaDock() {
    this.dom.kendamaDock.innerHTML = KENDAMAS.map((k) => `
      <button class="kendama-card" type="button" data-color-id="${k.id}" style="--card-accent:${k.hex}">
        <span class="kendama-svg-wrap">${buildKendamaSvg(k)}</span>
        <span class="kendama-info">
          <div class="kendama-name">${k.num} ${k.name}</div>
          <div class="kendama-mood">${k.mood}</div>
          <div class="kendama-state" data-state-label>点击拿起选色</div>
        </span>
      </button>
    `).join('');
    this._renderDockState();
  }

  _renderDockState() {
    const cards = this.dom.kendamaDock.querySelectorAll('.kendama-card');
    cards.forEach((card) => {
      const id = card.dataset.colorId;
      const isHeld = id === this.heldColorId;
      card.classList.toggle('is-held', isHeld);
      const label = card.querySelector('[data-state-label]');
      if (label) {
        label.textContent = isHeld ? '已拿起 · 点击放下' : '点击拿起选色';
      }
    });

    if (this.heldColorId) {
      this.cameraTracker.syncKendamaColor(this.heldColorId);
    }
  }

  _syncHeaderMeta() {
    this.dom.editionText.textContent = `EDITION NO. ${padEdition(this.engine.editionNumber)}`;
    this.dom.playerModeText.textContent = this.engine.playerModeLabel;
    this.dom.playerModeText.classList.toggle('is-coop', this.coplay.active);
  }

  _syncArchiveBadge() {
    const count = this.archive.list().length;
    this.dom.archiveCountBadge.textContent = String(count);
  }

  _renderMixLegend(recipe) {
    if (!recipe) {
      if (this.engine.stamps.length === 0) {
        this.dom.mixLegend.innerHTML = `
          <span class="legend-placeholder">
            <span class="legend-dot" style="background:#F28E70"></span>
            <span>甩抛两支不同剑玉，让色彩在纸面交叠生色</span>
          </span>
        `;
      }
      return;
    }

    this.dom.mixLegend.innerHTML = `
      <span class="legend-chip">
        <span class="legend-dot" style="background:${recipe.fromA.hex}"></span>
        <span>${recipe.fromA.name}</span>
        <span class="legend-op">+</span>
        <span class="legend-dot" style="background:${recipe.fromB.hex}"></span>
        <span>${recipe.fromB.name}</span>
        <span class="legend-op">→</span>
        <span class="legend-dot" style="background:${recipe.swatch}"></span>
        <span class="legend-result">${recipe.name} · ${recipe.mood}</span>
      </span>
    `;
  }

  showToast(message, duration = 2200) {
    this.dom.statusToast.textContent = message;
    this.dom.statusToast.classList.add('is-visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.dom.statusToast.classList.remove('is-visible');
    }, duration);
  }

  _resizeCanvas() {
    const rect = this.dom.canvasHost.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    this.renderer.resize(w, h, window.devicePixelRatio || 1);
    this.engine.resize(w, h);
  }

  _bindEvents() {
    // 全平台移动端音频解锁（持续在 touchstart / touchend / click / 微信桥接下唤醒，切回前台自动续命）
    const tryUnlockAudio = () => {
      if (!this.sound.enabled) return;
      this.sound.unlock();
    };
    ['touchstart', 'touchend', 'click', 'pointerdown'].forEach((evt) => {
      window.addEventListener(evt, tryUnlockAudio, { capture: true, passive: true });
    });
    document.addEventListener('WeixinJSBridgeReady', tryUnlockAudio, false);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        tryUnlockAudio();
      }
    });

    // 底部剑玉色卡点击：拿起/放下
    this.dom.kendamaDock.addEventListener('click', (e) => {
      const card = e.target.closest('.kendama-card');
      if (!card) return;
      this.sound.unlock();
      const id = card.dataset.colorId;
      if (this.heldColorId === id) {
        this.heldColorId = null;
        this.sound.playWoodClack(true);
        this.showToast('已放下剑玉，点任一色卡再次拿起', 1500);
      } else {
        this.heldColorId = id;
        this.lastColorId = id;
        this.sound.playWoodClack(false);
        triggerHaptic(10);
      }
      this._renderDockState();
    });

    // 交互模式按钮
    this.dom.modeManualBtn.addEventListener('click', () => this._switchMode('manual'));
    this.dom.modeCameraBtn.addEventListener('click', () => this._handleModeButtonTap('camera'));
    this.dom.modeMotionBtn.addEventListener('click', () => this._handleModeButtonTap('motion'));

    // 模拟多人同抛开关
    this.dom.coplayBtn.addEventListener('click', () => {
      this.sound.unlock();
      if (this.coplay.active) {
        this.coplay.stop();
        this.dom.coplayBtn.classList.remove('is-coplay');
        this.showToast('已切回单人独创模式', 1500);
      } else {
        this.coplay.start(this.heldColorId);
        this.dom.coplayBtn.classList.add('is-coplay');
        this.showToast('多人共创已开启：伙伴正与你同抛叠印', 2000);
      }
      this._syncHeaderMeta();
    });

    // 音效开关（开启时同步解锁并立即播放试音）
    this.dom.soundBtn.addEventListener('click', () => {
      const next = !this.sound.enabled;
      this.sound.setEnabled(next);
      this.dom.soundBtn.classList.toggle('is-on', next);
      this.dom.soundBtn.setAttribute('aria-pressed', String(next));
      this.dom.soundIcon.textContent = next ? '🔊' : '🔇';
      if (next) {
        this.sound.unlock();
        this.sound.playWoodClack(false);
        this.showToast('音效已开启（如无声请调大手机媒体音量）', 2000);
      } else {
        this.showToast('已静音', 1200);
      }
    });

    // 重置画布
    this.dom.resetBtn.addEventListener('click', () => {
      this.engine.reset({ incrementEdition: false });
      this.dom.gestureHint.classList.remove('is-faded');
      this._renderMixLegend(null);
      this.sound.playWoodClack(true);
      this.showToast('已清空当前画纸', 1400);
    });

    // 放回剑玉 · 出票（桌面与手机双入口）
    const handleIssueTicket = () => this._issueTicketFromLiveCanvas();
    this.dom.ticketBtn.addEventListener('click', handleIssueTicket);
    this.dom.mobileTicketBtn.addEventListener('click', handleIssueTicket);

    // 档案柜
    this.dom.archiveBtn.addEventListener('click', () => this._openArchiveModal());
    this.dom.closeArchiveModalBtn.addEventListener('click', () => this._closeArchiveModal());
    this.dom.closeArchiveFooterBtn.addEventListener('click', () => this._closeArchiveModal());
    this.dom.clearArchiveBtn.addEventListener('click', () => {
      if (this.archive.list().length === 0) return;
      this.archive.clear();
      this._syncArchiveBadge();
      this._renderArchiveList();
      this.showToast('已清空全部本地档案', 1600);
    });

    // 摄像头微信通话式悬浮窗控制：× = 隐藏并后台追球；小窗 = 缩为磁吸贴边迷你框；底部按钮 = 彻底关闭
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
        const mode = await this.cameraTracker.toggleFacingMode();
        this.showToast(mode === 'environment' ? '已切换至后置摄像头' : '已切换至前置摄像头', 1600);
      } catch {
        // 状态提示已在 tracker 回调处理
      }
    });
    this.dom.cameraHud.querySelectorAll('.cam-target-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.target;
        this.dom.cameraHud.querySelectorAll('.cam-target-btn').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        this.cameraTracker.setTargetType(target);
      });
    });

    if (this.dom.camRetryAiBtn) {
      this.dom.camRetryAiBtn.addEventListener('click', () => {
        this.cameraTracker.retryAiLoad();
      });
    }

    if (this.dom.camFocusBtn) {
      this.dom.camFocusBtn.addEventListener('click', () => {
        if (this.cameraTracker.ballFocused) {
          this.cameraTracker.resetBallFocus();
          this.showToast('已重置对焦圈，请对准彩色球体重新聚焦', 1800);
        } else {
          const hex = this.cameraTracker.focusBallAt(0.5, 0.48);
          if (hex) {
            this.showToast('球体聚焦成功！放到虚线下方上膛，往上抛过线发 1 球', 2000);
          }
        }
      });
    }

    this.dom.camPreviewWrap.addEventListener('click', (e) => {
      // 迷你小窗形态下由拖拽手势负责「轻点展开」；仅球体模式展开态点画面直接锁定该球颜色
      if (this.cameraHudMini) return;
      if (e.target.closest('button')) return;
      if (this.cameraTracker.targetType !== 'ball') return;
      const rect = this.dom.camPreviewWrap.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const locked = this.cameraTracker.focusBallAt(nx, ny);
      if (locked) {
        this.showToast('球体已锁定！放底线下方上膛，抛过虚线发 1 球', 1800);
      }
    });
    this._bindCameraPipDrag();

    // 手机瞬发体感悬浮窗控制：× = 隐藏设置框不挡画布、体感继续后台运行；底部按钮 = 彻底停止
    this.dom.motionCloseBtn.addEventListener('click', () => this._setMotionHudVisible(false, true));
    this.dom.motionStopBtn.addEventListener('click', () => this._switchMode('manual'));
    this._syncMotionMirrorBtn();
    if (this.dom.motionMirrorBtn) {
      this.dom.motionMirrorBtn.addEventListener('click', () => {
        this.motionController.setMirrorX(!this.motionController.mirrorX);
        this._syncMotionMirrorBtn();
        this.showToast(
          this.motionController.mirrorX ? '已开启左右镜像修正，请再试甩验证' : '已关闭左右镜像修正',
          1700
        );
      });
    }
    this.dom.motionHud.querySelectorAll('.motion-sens-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.motionController.setSensitivity(btn.dataset.sens);
        this.dom.motionHud.querySelectorAll('.motion-sens-btn').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        this.showToast(`灵敏度已切为「${btn.textContent}」，点 × 收起面板即可畅玩`, 1800);
      });
    });

    // 出票弹窗交互
    this.dom.closeTicketModalBtn.addEventListener('click', () => this._closeTicketModal());
    this.dom.ticketModal.addEventListener('click', (e) => {
      if (e.target === this.dom.ticketModal) this._closeTicketModal();
    });
    this.dom.archiveModal.addEventListener('click', (e) => {
      if (e.target === this.dom.archiveModal) this._closeArchiveModal();
    });

    this.dom.fmtPrintBtn.addEventListener('click', () => this._setExportFormat('print'));
    this.dom.fmtTicketBtn.addEventListener('click', () => this._setExportFormat('ticket'));
    this.dom.downloadPngBtn.addEventListener('click', () => this._downloadCurrentExport());
    this.dom.sharePngBtn.addEventListener('click', () => this._shareCurrentExport());
    this.dom.newCanvasBtn.addEventListener('click', () => {
      this._closeTicketModal();
      this.engine.reset({ incrementEdition: false });
      this.engine.editionNumber = this.archive.getNextEditionNumber();
      this.dom.gestureHint.classList.remove('is-faded');
      this._renderMixLegend(null);
      this._syncHeaderMeta();
      this.showToast(`已开启第 ${padEdition(this.engine.editionNumber)} 号新画幅`, 1800);
    });

    // 画布触屏 / 鼠标甩抛交互（彻底阻止手机下拉刷新）
    this._bindCanvasPointerEvents();
  }

  _bindCanvasPointerEvents() {
    const canvas = this.dom.printCanvas;
    const toLocal = (e) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    };

    // 额外在 iOS / 微信里阻止画布区域的 touchmove 滚动
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      e.preventDefault();
      this.sound.unlock();

      // 严格单模式互斥：处于摄像头追球或体感甩抛时禁用画布触屏甩抛，避免误触干扰
      if (this.activeInputMode !== 'manual') {
        const modeHint = this.activeInputMode === 'camera'
          ? '当前为摄像头追球模式（触屏甩抛已暂停），点顶栏「触屏甩抛」可切回'
          : '当前为体感甩抛模式（触屏甩抛已暂停），点顶栏「触屏甩抛」可切回';
        this.showToast(modeHint, 1800);
        return;
      }

      canvas.setPointerCapture(e.pointerId);

      const pos = toLocal(e);
      const colorId = this._ensureHeldColor();
      this.drag = {
        active: true,
        pointerId: e.pointerId,
        colorId,
        startX: pos.x,
        startY: pos.y,
        currentX: pos.x,
        currentY: pos.y,
        previewVx: 0,
        previewVy: -680,
        samples: [{ x: pos.x, y: pos.y, t: performance.now() }]
      };
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      const pos = toLocal(e);
      const now = performance.now();
      this.drag.currentX = pos.x;
      this.drag.currentY = pos.y;
      this.drag.samples.push({ x: pos.x, y: pos.y, t: now });

      // 仅保留最近 130ms 轨迹点用于实时瞬时甩动速度估算
      while (this.drag.samples.length > 2 && now - this.drag.samples[0].t > 130) {
        this.drag.samples.shift();
      }

      const { vx, vy } = this._computeSwipeVelocity();
      this.drag.previewVx = vx;
      this.drag.previewVy = vy;
    });

    const finishDrag = (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      e.preventDefault();
      this.sound.unlock();
      if (this.activeInputMode !== 'manual') {
        this.drag.active = false;
        this.drag.pointerId = null;
        return;
      }
      const pos = toLocal(e);
      const totalDist = Math.hypot(pos.x - this.drag.startX, pos.y - this.drag.startY);
      const colorId = this.drag.colorId;

      if (totalDist < 16) {
        // 轻点画布：温和抛入点击落点，若点在已有图形上也顺带轻弹互动
        this.engine.pokeAt(pos.x, pos.y);
        this.engine.launchToss({
          colorId,
          startX: this.engine.width * 0.5,
          startY: this.engine.height * 0.94,
          targetX: pos.x,
          targetY: pos.y,
          energy: 0.52 + Math.random() * 0.22,
          source: 'tap'
        });
      } else {
        const { vx, vy, energy } = this._computeSwipeVelocity();
        this.engine.launchToss({
          colorId,
          startX: this.drag.currentX,
          startY: this.drag.currentY,
          vx,
          vy,
          energy,
          source: 'flick'
        });
      }

      triggerHaptic(12);
      this.drag.active = false;
      this.drag.pointerId = null;
    };

    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', () => {
      this.drag.active = false;
      this.drag.pointerId = null;
    });
  }

  _computeSwipeVelocity() {
    const samples = this.drag.samples;
    const first = samples[0] || { x: this.drag.startX, y: this.drag.startY, t: performance.now() - 50 };
    const last = samples[samples.length - 1] || { x: this.drag.currentX, y: this.drag.currentY, t: performance.now() };
    const dt = Math.max(0.025, (last.t - first.t) / 1000);

    // 混合近期瞬时甩速与总位移方向，让手机短距离上滑也拥有顺手抛物手感
    const instVx = (last.x - first.x) / dt;
    const instVy = (last.y - first.y) / dt;
    const overallDx = this.drag.currentX - this.drag.startX;
    const overallDy = this.drag.currentY - this.drag.startY;

    const vx = instVx * 0.55 + overallDx * 2.2;
    const vy = instVy * 0.55 + overallDy * 2.2;
    const speed = Math.hypot(vx, vy);
    const energy = Math.max(0.32, Math.min(1.0, speed / 1200));
    return { vx, vy, energy };
  }

  _bindCameraPipDrag() {
    const hud = this.dom.cameraHud;
    const handle = this.dom.camDragHandle;
    const preview = this.dom.camPreviewWrap;
    if (!hud || !handle || !preview) return;

    let dragState = null;

    // 阻止拖拽小窗时触发微信/Safari 页面滚动
    hud.addEventListener('touchmove', (e) => {
      if (dragState) e.preventDefault();
    }, { passive: false });

    const startPipDrag = (e, allowTapExpand) => {
      if (e.button && e.button !== 0) return;
      if (e.target.closest('button')) return;

      // 仅在“展开态按住标题栏”或“迷你小窗态按住任意画面处”开启拖拽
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
      const nextLeft = Math.max(pad, Math.min(maxLeft, dragState.originLeft + dx));
      const nextTop = Math.max(pad, Math.min(maxTop, dragState.originTop + dy));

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
        // 迷你小窗轻点（未拖动）→ 展开完整设置与点球取色面板
        this._setCameraHudMini(false, false);
        return;
      }

      if (moved) {
        // 迷你小窗松手后像微信通话窗一样丝滑左右磁吸贴边；展开态只做视口防越界收纳
        this._clampCameraPipPosition(this.cameraHudMini);
      }
    };

    hud.addEventListener('pointerup', endPipDrag);
    hud.addEventListener('pointercancel', endPipDrag);
  }

  _clampCameraPipPosition(snapToEdge = false) {
    const hud = this.dom.cameraHud;
    if (!hud || !this.cameraHudVisible) return;

    const pad = 10;
    const rect = hud.getBoundingClientRect();
    const w = hud.offsetWidth || rect.width || 120;
    const h = hud.offsetHeight || rect.height || 148;
    const curLeft = this.cameraPipPos ? this.cameraPipPos.left : rect.left;
    const curTop = this.cameraPipPos ? this.cameraPipPos.top : rect.top;

    const maxLeft = Math.max(pad, window.innerWidth - w - pad);
    const maxTop = Math.max(pad + 56, window.innerHeight - h - pad);

    let nextLeft = Math.max(pad, Math.min(maxLeft, curLeft));
    const nextTop = Math.max(pad, Math.min(maxTop, curTop));

    if (snapToEdge) {
      const center = nextLeft + w / 2;
      nextLeft = center < window.innerWidth / 2 ? pad : maxLeft;
      hud.classList.add('is-snapping');
    } else {
      hud.classList.remove('is-snapping');
    }

    hud.style.right = 'auto';
    hud.style.left = `${Math.round(nextLeft)}px`;
    hud.style.top = `${Math.round(nextTop)}px`;
    this.cameraPipPos = { left: Math.round(nextLeft), top: Math.round(nextTop) };
  }

  _setCameraHudMini(mini, showHint = false) {
    const hud = this.dom.cameraHud;
    const prevRect = this.cameraHudVisible && hud ? hud.getBoundingClientRect() : null;
    const prevCenterX = prevRect ? prevRect.left + prevRect.width / 2 : null;

    this.cameraHudMini = Boolean(mini);
    hud.classList.toggle('is-mini', this.cameraHudMini);
    if (this.cameraHudVisible) {
      // 等一帧拿到新尺寸后自动贴合原所在侧边缘（避免缩小或展开时跨屏跳动）
      requestAnimationFrame(() => {
        if (this.cameraHudMini && prevCenterX != null) {
          const w = hud.offsetWidth || 112;
          const pad = 10;
          const targetLeft = prevCenterX >= window.innerWidth / 2
            ? Math.max(pad, window.innerWidth - w - pad)
            : pad;
          this.cameraPipPos = {
            left: targetLeft,
            top: this.cameraPipPos ? this.cameraPipPos.top : prevRect.top
          };
        }
        this._clampCameraPipPosition(this.cameraHudMini);
      });
    }
    if (this.cameraHudMini && showHint) {
      this.showToast('已缩成微信通话式小窗，按住可任意拖动贴边 · 轻点展开', 2200);
    }
  }

  _setCameraHudVisible(visible, showHint = false) {
    this.cameraHudVisible = Boolean(visible);
    this.dom.cameraHud.classList.toggle('is-hidden', !this.cameraHudVisible);
    if (this.cameraHudVisible) {
      requestAnimationFrame(() => this._clampCameraPipPosition(this.cameraHudMini));
    }
    if (!this.cameraHudVisible && showHint && this.activeInputMode === 'camera') {
      this.showToast('已隐藏预览窗，摄像头仍在后台追球 · 再点顶栏「追球中」可重开', 2400);
    }
  }

  _syncMotionMirrorBtn() {
    if (!this.dom.motionMirrorBtn) return;
    const on = Boolean(this.motionController.mirrorX);
    this.dom.motionMirrorBtn.classList.toggle('is-on', on);
    this.dom.motionMirrorBtn.setAttribute('aria-pressed', String(on));
    this.dom.motionMirrorBtn.textContent = on ? '⇄ 左右镜像：开' : '⇄ 左右镜像：关';
  }

  _flashMotionGridCell(cell, label) {
    if (this.dom.motionCellBadge) {
      this.dom.motionCellBadge.textContent = label || `${cell}号格`;
    }
    if (!this.dom.motionGridMini) return;
    const dots = this.dom.motionGridMini.querySelectorAll('.grid-dot');
    dots.forEach((d) => {
      d.classList.toggle('is-hit', Number(d.dataset.cell) === cell);
    });
    clearTimeout(this._motionCellTimer);
    this._motionCellTimer = setTimeout(() => {
      dots.forEach((d) => d.classList.remove('is-hit'));
    }, 1300);
  }

  _setMotionHudVisible(visible, showHint = false) {
    this.motionHudVisible = Boolean(visible);
    this.dom.motionHud.classList.toggle('is-hidden', !this.motionHudVisible);
    if (!this.motionHudVisible && showHint && this.activeInputMode === 'motion') {
      this.showToast('已隐藏设置框，体感甩抛后台运行中 · 轻甩手机即可抛印', 2400);
    }
  }

  _syncModeButtons() {
    const isManual = this.activeInputMode === 'manual';
    const isCamera = this.activeInputMode === 'camera';
    const isMotion = this.activeInputMode === 'motion';

    this.dom.modeManualBtn.classList.toggle('is-active', isManual);
    this.dom.modeCameraBtn.classList.toggle('is-active', isCamera);
    this.dom.modeCameraBtn.classList.toggle('is-running', isCamera);
    this.dom.modeMotionBtn.classList.toggle('is-active', isMotion);
    this.dom.modeMotionBtn.classList.toggle('is-running', isMotion);

    if (this.dom.cameraModeLabel) {
      this.dom.cameraModeLabel.textContent = isCamera ? '追球中' : '摄像头追球';
    }
    if (this.dom.motionModeLabel) {
      this.dom.motionModeLabel.textContent = isMotion ? '体感中' : '体感甩抛';
    }

    // 同步画布光标与空画布引导语，明确当前唯一生效模式
    this.dom.canvasHost.classList.toggle('is-non-manual', !isManual);
    if (this.dom.gestureIcon && this.dom.gestureTitle && this.dom.gestureSub) {
      if (isCamera) {
        this.dom.gestureIcon.textContent = '📷';
        this.dom.gestureTitle.textContent = 'AI 手部追球已启用 · 先把手放到底部虚线下方';
        this.dom.gestureSub.textContent = '往上挥过虚线发 1 球（方向定左右、速度定高低），回落再上膛';
      } else if (isMotion) {
        this.dom.gestureIcon.textContent = '📱';
        this.dom.gestureTitle.textContent = '瞬发体感已启用 · ↖左甩 / ↑内扣居中 / ↗右甩';
        this.dom.gestureSub.textContent = '力度定上中下、位移与内扣定左中右（1~9 格），点 × 可藏框';
      } else {
        this.dom.gestureIcon.textContent = '↑';
        this.dom.gestureTitle.textContent = '向上滑动甩出剑玉 · 或轻点画布落印';
        this.dom.gestureSub.textContent = '两种原色交叠时，会诞生新的情绪色彩';
      }
    }
  }

  async _handleModeButtonTap(mode) {
    this.sound.unlock();
    if (mode === 'camera' && this.activeInputMode === 'camera') {
      // 运行中再点顶栏按钮：若已隐藏则展开显示，若已显示则隐藏（不中断追球）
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
    this.sound.unlock();
    const seq = ++this._modeSeq;

    // 严格单模式互斥：切换前无条件彻底停止所有硬件输入并取消当前手势拖拽
    this.drag.active = false;
    this.drag.pointerId = null;
    this.cameraTracker.stop();
    this._setCameraHudVisible(false);
    this.motionController.stop();
    this._setMotionHudVisible(false);

    if (mode === 'camera') {
      this.activeInputMode = 'camera';
      this._syncModeButtons();
      this._setCameraHudMini(false, false);
      this._setCameraHudVisible(true);
      this.dom.camStatusText.textContent = '正在申请摄像头权限…';
      try {
        await this.cameraTracker.start();
        if (seq !== this._modeSeq) {
          this.cameraTracker.stop();
          return;
        }
        this.showToast('已切换至摄像头追球（触屏与体感已自动关闭）', 2000);
      } catch {
        if (seq !== this._modeSeq) return;
        this.cameraTracker.stop();
        this._setCameraHudVisible(false);
        this.activeInputMode = 'manual';
      }
    } else if (mode === 'motion') {
      this.activeInputMode = 'motion';
      this._syncModeButtons();
      this._setMotionHudVisible(true);
      try {
        await this.motionController.start();
        if (seq !== this._modeSeq) {
          this.motionController.stop();
          return;
        }
        this.showToast('已切换至体感甩抛（触屏与摄像头已自动关闭）', 2000);
      } catch {
        if (seq !== this._modeSeq) return;
        this.motionController.stop();
        this._setMotionHudVisible(false);
        this.activeInputMode = 'manual';
      }
    } else {
      const wasOther = this.activeInputMode !== 'manual';
      this.activeInputMode = 'manual';
      if (wasOther) {
        this.showToast('已切回触屏 / 鼠标甩抛模式', 1500);
      }
    }

    if (seq === this._modeSeq) {
      this._syncModeButtons();
    }
  }

  _issueTicketFromLiveCanvas() {
    if (this.engine.stamps.length === 0) {
      this.showToast('画纸还是空白的，先向上甩出几颗剑玉吧', 2000);
      return;
    }

    // 放回剑玉动作感 + 出票音效
    this.heldColorId = null;
    this._renderDockState();
    this.sound.playWoodClack(true);
    setTimeout(() => this.sound.playTicketPrint(), 110);
    triggerHaptic(24);

    const artwork = this.engine.serializeArtwork();
    const thumb = renderArchiveThumbnail(artwork);
    const saved = this.archive.save(artwork, thumb);

    // 期号同步递增供下一幅使用
    this.engine.editionNumber = this.archive.getNextEditionNumber();
    this._syncHeaderMeta();
    this._syncArchiveBadge();

    this._openTicketModal(saved);
  }

  _openTicketModal(record) {
    this.currentExportRecord = record;
    this.dom.ticketModalSub.textContent = `EDITION NO. ${padEdition(record.editionNumber)} · ${record.playerModeLabel || '1P SOLO'}`;
    this.dom.ticketModal.classList.remove('is-hidden');

    // 检查是否支持原生图片分享
    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
    this.dom.sharePngBtn.classList.toggle('is-hidden', !canShare);

    this._setExportFormat(this.currentExportFormat, true);
  }

  _closeTicketModal() {
    this.dom.ticketModal.classList.add('is-hidden');
  }

  _setExportFormat(format, animate = false) {
    this.currentExportFormat = format === 'ticket' ? 'ticket' : 'print';
    this.dom.fmtPrintBtn.classList.toggle('is-active', this.currentExportFormat === 'print');
    this.dom.fmtPrintBtn.setAttribute('aria-selected', String(this.currentExportFormat === 'print'));
    this.dom.fmtTicketBtn.classList.toggle('is-active', this.currentExportFormat === 'ticket');
    this.dom.fmtTicketBtn.setAttribute('aria-selected', String(this.currentExportFormat === 'ticket'));

    if (!this.currentExportRecord) return;
    const art = this.currentExportRecord.artwork;
    this.currentExportDataUrl = this.currentExportFormat === 'ticket'
      ? exportGalleryTicketDataUrl(art, this.currentExportRecord.createdAt)
      : exportPrintCardDataUrl(art);

    this.dom.exportPreviewImg.src = this.currentExportDataUrl;

    if (animate) {
      this.dom.ticketSheetAnim.classList.remove('is-printing');
      void this.dom.ticketSheetAnim.offsetWidth;
      this.dom.ticketSheetAnim.classList.add('is-printing');
    }
  }

  _downloadCurrentExport() {
    if (!this.currentExportDataUrl || !this.currentExportRecord) return;
    const num = padEdition(this.currentExportRecord.editionNumber);
    const suffix = this.currentExportFormat === 'ticket' ? '展厅票根' : '版画卡';
    const filename = `OVERTOSS_叠抛_NO${num}_${suffix}.png`;

    const link = document.createElement('a');
    link.href = this.currentExportDataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    this.showToast('已开始下载高清 PNG（微信用户可直接长按图片保存）', 2400);
  }

  async _shareCurrentExport() {
    if (!this.currentExportDataUrl || !this.currentExportRecord) return;
    try {
      const res = await fetch(this.currentExportDataUrl);
      const blob = await res.blob();
      const num = padEdition(this.currentExportRecord.editionNumber);
      const file = new File([blob], `OVERTOSS_NO${num}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `叠抛 OVERTOSS · NO.${num}`,
          text: 'We All Overlap · 独行原色，交叠生色',
          files: [file]
        });
      } else {
        this._downloadCurrentExport();
      }
    } catch {
      // 用户取消分享时静默处理
    }
  }

  _openArchiveModal() {
    this._renderArchiveList();
    this.dom.archiveModal.classList.remove('is-hidden');
  }

  _closeArchiveModal() {
    this.dom.archiveModal.classList.add('is-hidden');
  }

  _renderArchiveList() {
    const items = this.archive.list();
    if (items.length === 0) {
      this.dom.archiveList.innerHTML = `
        <div class="archive-empty">
          还没有保存过叠印作品～<br/>甩抛几颗剑玉后，点击「放回剑玉 · 出票」即可收藏到这里。
        </div>
      `;
      return;
    }

    this.dom.archiveList.innerHTML = items.map((item) => `
      <article class="archive-item" data-record-id="${item.id}">
        <img class="archive-thumb" src="${item.thumbnail}" alt="NO.${padEdition(item.editionNumber)}" />
        <div class="archive-meta">
          <span>NO.${padEdition(item.editionNumber)}</span>
          <span>${item.playerModeLabel || '1P SOLO'}</span>
        </div>
        <div class="archive-mix">
          <span class="legend-dot" style="background:${item.topMixSwatch}"></span>
          <span>${item.topMixLabel}</span>
        </div>
        <div class="archive-item-actions">
          <button class="pill-btn pill-primary" type="button" data-action="view">查看出票</button>
          <button class="pill-btn pill-danger-ghost" type="button" data-action="delete">删除</button>
        </div>
      </article>
    `).join('');

    this.dom.archiveList.querySelectorAll('.archive-item').forEach((card) => {
      const id = card.dataset.recordId;
      card.querySelector('[data-action="view"]').addEventListener('click', () => {
        const found = this.archive.list().find((r) => r.id === id);
        if (found) {
          this._closeArchiveModal();
          this._openTicketModal(found);
        }
      });
      card.querySelector('[data-action="delete"]').addEventListener('click', () => {
        this.archive.remove(id);
        this._syncArchiveBadge();
        this._renderArchiveList();
      });
    });
  }

  _startLoop() {
    const tick = (now) => {
      const dt = (now - this._lastRafTime) / 1000;
      this._lastRafTime = now;

      this.engine.step(dt);
      this.renderer.render(this.engine, this.drag.active ? this.drag : null);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__overtossApp = new OvertossApp();
});
