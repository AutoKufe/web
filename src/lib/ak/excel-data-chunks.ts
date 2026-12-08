/**
 * Splits a client's excel-data download into date ranges and merges the
 * answers back into one payload for buildWorkbookSpec.
 *
 * One JSON response for a whole period stops working near 80k documents:
 * the response text (~6 KB per document) passes the largest string the
 * browser can hold (~512 MB). Each range here is fetched and parsed on its
 * own, so no single string grows with the client.
 */

import type { ExcelData } from "@/lib/excel-engine/batch/storedExcel";

/** One excel-data request: an issue-date range, both ends included ("YYYY-MM-DD"). */
export interface DateChunk {
  start: string;
  end: string;
}

/**
 * Documents per request. ~65 MB of JSON text at ~6.5 KB per document: an
 * eighth of the browser's string limit, so a coverage count that is off by
 * several times still fits, and a client with up to 10k documents in the
 * period (every production client as of 2026-12) keeps a single request.
 */
export const CHUNK_DOCS = 10_000;

/** excel-data as the backend sends it (GET /entities/{id}/excel-data). */
export interface ExcelDataResponse {
  status?: string;
  entity_id?: string;
  start?: string;
  end?: string;
  records?: { doc_id_hash: string; record?: Record<string, unknown> }[];
  listing_rows?: { doc_id_hash: string; is_event?: boolean; row_pairs?: unknown[][] }[];
}

const DAY_MS = 86_400_000;

function toTime(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function toDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return toDay(Date.UTC(y, m, 0));
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/**
 * Date ranges covering [start, end], in order, each expected to hold at most
 * `maxDocs` documents. `monthDocs` is the expected document count per month
 * ("YYYY-MM", from the client's coverage); consecutive months are grouped
 * while they fit, and a month above the cap is split into equal day ranges.
 * Without counts every month is its own request.
 */
export function planChunks(
  start: string,
  end: string,
  monthDocs?: Record<string, number> | null,
  maxDocs: number = CHUNK_DOCS,
): DateChunk[] {
  if (start > end) return [{ start, end }];
  const chunks: DateChunk[] = [];
  let current: { start: string; end: string; docs: number } | null = null;
  const flush = () => {
    if (current) chunks.push({ start: current.start, end: current.end });
    current = null;
  };

  for (let month = start.slice(0, 7); month <= end.slice(0, 7); month = nextMonth(month)) {
    const from = month === start.slice(0, 7) ? start : `${month}-01`;
    const to = month === end.slice(0, 7) ? end : monthEnd(month);
    const docs = monthDocs ? Math.max(0, monthDocs[month] ?? 0) : maxDocs;

    if (docs > maxDocs) {
      flush();
      const days = (toTime(to) - toTime(from)) / DAY_MS + 1;
      const parts = Math.min(days, Math.ceil(docs / maxDocs));
      let partStart = toTime(from);
      for (let i = 0; i < parts; i++) {
        const partEnd = i === parts - 1 ? toTime(to) : toTime(from) + (Math.round((days * (i + 1)) / parts) - 1) * DAY_MS;
        chunks.push({ start: toDay(partStart), end: toDay(partEnd) });
        partStart = partEnd + DAY_MS;
      }
      continue;
    }
    if (current && current.docs + docs > maxDocs) flush();
    if (current) {
      current.end = to;
      current.docs += docs;
    } else {
      current = { start: from, end: to, docs };
    }
  }
  flush();
  return chunks;
}

/**
 * One payload from the answers of every range, as a single request for the
 * whole period would have answered:
 * - per-client fields (status, entity_id) are taken once and must agree;
 * - records are concatenated, de-duplicated by doc_id_hash;
 * - listing rows are concatenated, de-duplicated by (is_event, doc_id_hash),
 *   and put in the order the backend sends them (documents, then events, each
 *   by doc_id_hash), so the workbook does not depend on how the period was split.
 */
export function mergeExcelData(parts: ExcelDataResponse[], start: string, end: string): ExcelData {
  if (parts.length === 1) return parts[0] as ExcelData;
  const first = parts[0] ?? {};
  const records: NonNullable<ExcelDataResponse["records"]> = [];
  const listing: NonNullable<ExcelDataResponse["listing_rows"]> = [];
  const seenRecords = new Set<string>();
  const seenListing = new Set<string>();
  for (const part of parts) {
    if (part.entity_id !== first.entity_id) {
      throw new Error(`excel-data chunks answered for different clients (${first.entity_id} vs ${part.entity_id})`);
    }
    for (const row of part.records ?? []) {
      if (seenRecords.has(row.doc_id_hash)) continue;
      seenRecords.add(row.doc_id_hash);
      records.push(row);
    }
    for (const row of part.listing_rows ?? []) {
      const key = `${row.is_event ? 1 : 0}:${row.doc_id_hash}`;
      if (seenListing.has(key)) continue;
      seenListing.add(key);
      listing.push(row);
    }
  }
  listing.sort((a, b) => {
    const ea = a.is_event ? 1 : 0;
    const eb = b.is_event ? 1 : 0;
    if (ea !== eb) return ea - eb;
    return a.doc_id_hash < b.doc_id_hash ? -1 : a.doc_id_hash > b.doc_id_hash ? 1 : 0;
  });
  return { status: first.status, entity_id: first.entity_id, start, end, records, listing_rows: listing } as ExcelData;
}
