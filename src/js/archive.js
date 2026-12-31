/**
 * 叠抛 OVERTOSS — 本地档案柜持久化（localStorage）
 */

const ARCHIVE_KEY = 'overtoss_archive_v1';
const SEQ_KEY = 'overtoss_edition_seq_v1';
const MAX_ITEMS = 24;

export class ArchiveStore {
  constructor(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
  }

  getNextEditionNumber() {
    if (!this.storage) return 1;
    try {
      const raw = parseInt(this.storage.getItem(SEQ_KEY) || '1', 10);
      return Number.isFinite(raw) && raw >= 1 ? raw : 1;
    } catch {
      return 1;
    }
  }

  setNextEditionNumber(num) {
    if (!this.storage) return;
    try {
      this.storage.setItem(SEQ_KEY, String(Math.max(1, Math.floor(num))));
    } catch {
      // 隐私模式下静默降级
    }
  }

  list() {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(ARCHIVE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  save(artwork, thumbnailDataUrl) {
    const items = this.list();
    const record = {
      id: `ed_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      editionNumber: artwork.editionNumber,
      playerModeLabel: artwork.playerModeLabel || '1P SOLO',
      stampCount: (artwork.stamps || []).length,
      overlapCount: artwork.overlapCount || 0,
      topMixLabel: artwork.mixSummary && artwork.mixSummary[0]
        ? `${artwork.mixSummary[0].name} · ${artwork.mixSummary[0].mood}`
        : '原色留白',
      topMixSwatch: artwork.mixSummary && artwork.mixSummary[0]
        ? artwork.mixSummary[0].swatch
        : '#EF8465',
      thumbnail: thumbnailDataUrl,
      artwork
    };

    items.unshift(record);
    const trimmed = items.slice(0, MAX_ITEMS);
    this._persist(trimmed);
    this.setNextEditionNumber((artwork.editionNumber || 1) + 1);
    return record;
  }

  remove(id) {
    const next = this.list().filter((item) => item.id !== id);
    this._persist(next);
    return next;
  }

  clear() {
    this._persist([]);
  }

  _persist(items) {
    if (!this.storage) return;
    let working = [...items];
    while (working.length >= 0) {
      try {
        this.storage.setItem(ARCHIVE_KEY, JSON.stringify(working));
        return;
      } catch {
        // 容量不足时自动淘汰最旧记录
        if (working.length <= 1) return;
        working.pop();
      }
    }
  }
}
