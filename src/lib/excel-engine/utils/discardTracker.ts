// Port of core/utils/discard_tracker.py (discarded documents by id, for row coloring).

export interface DiscardInfo {
  reason: string;
  row: number;
}

export class DiscardTracker {
  readonly discarded = new Map<string, DiscardInfo>();

  discard(docId: string, reason: string, row = 0): void {
    let id = docId.toLowerCase().trim();
    if (id.endsWith(".xml")) id = id.slice(0, -4);
    this.discarded.set(id, { reason, row: row || 0 });
  }

  getForColoring(): Map<string, DiscardInfo> {
    const out = new Map<string, DiscardInfo>();
    for (const [id, info] of this.discarded) out.set(id, { reason: info.reason, row: info.row });
    return out;
  }
}
