/**
 * 叠抛 OVERTOSS V2 — 独立持久化本地档案存储（与 V1 数据彻底隔离）
 */

export const V2_ARCHIVE_KEY = 'overtoss_v2_archive_v1';
export const V2_EDITION_KEY = 'overtoss_v2_edition_v1';
const V2_MAX_ITEMS = 24;

export function padEdition(n) {
  return String(Math.max(1, Math.floor(Number(n) || 1))).padStart(4, '0');
}

export class V2ArchiveStore {
  constructor(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
  }

  list() {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(V2_ARCHIVE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  getNextEditionNumber() {
    if (!this.storage) return 1;
    try {
      const val = parseInt(this.storage.getItem(V2_EDITION_KEY) || '1', 10);
      return Number.isFinite(val) && val > 0 ? val : 1;
    } catch {
      return 1;
    }
  }

  save({ summary, posterDataUrl, receiptDataUrl }) {
    const edition = summary.edition || this.getNextEditionNumber();
    const record = {
      id: `v2_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      edition,
      playerCount: summary.playerCount || 1,
      shapeCount: summary.shapeCount || 0,
      overlapCount: summary.overlapCount || 0,
      topRecipe:
        summary.recipes && summary.recipes.length > 0
          ? summary.recipes[summary.recipes.length - 1].name
          : summary.usedPalettes?.[0]?.name || '珊瑚粉橘',
      topColor:
        summary.recipes && summary.recipes.length > 0
          ? summary.recipes[summary.recipes.length - 1].color
          : summary.usedPalettes?.[0]?.solid || '#FF7262',
      easterNames: (summary.easterEggs || []).map((e) => `${e.icon}${e.name}`),
      posterDataUrl,
      receiptDataUrl: receiptDataUrl || '',
      createdAt: Date.now()
    };

    const items = this.list();
    items.unshift(record);
    const trimmed = items.slice(0, V2_MAX_ITEMS);

    this._writeAll(trimmed);
    if (this.storage) {
      try {
        this.storage.setItem(V2_EDITION_KEY, String(edition + 1));
      } catch {
        // 忽略
      }
    }
    return record;
  }

  remove(id) {
    const items = this.list().filter((r) => r.id !== id);
    this._writeAll(items);
    return items;
  }

  clear() {
    this._writeAll([]);
  }

  _writeAll(items) {
    if (!this.storage) return;
    let copy = items.slice();
    while (copy.length > 0) {
      try {
        this.storage.setItem(V2_ARCHIVE_KEY, JSON.stringify(copy));
        return;
      } catch {
        // localStorage 满容时丢弃最旧一条（或先释放最旧条目的热敏图缓存）
        if (copy.length > 1) {
          copy.pop();
        } else {
          copy[0] = { ...copy[0], receiptDataUrl: '' };
          try {
            this.storage.setItem(V2_ARCHIVE_KEY, JSON.stringify(copy));
          } catch {
            // 极端隐私模式忽略
          }
          return;
        }
      }
    }
    try {
      this.storage.setItem(V2_ARCHIVE_KEY, '[]');
    } catch {
      // 忽略
    }
  }
}
