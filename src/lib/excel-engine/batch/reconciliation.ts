// Port of core/batch/reconciliation.py: every listing row must end somewhere.
//
// Compares the left side (the stored records selected for the workbook, with their
// listing "Total") against the right side (the rows placed in the workbook). Each
// listing id ends as exactly one of: stored (placed), discarded (an explicit discard
// with its recorded reason) or missing (a silent loss).
//
// Amounts are compared per document on absolute values, with a 1 peso tolerance, and
// also summed. Only the document types in COMPARABLE_DOC_TYPES are compared; every
// other type counts as not_compared, never as ok.
//
// The result holds counts, peso amounts and DIAN document type labels only: no doc
// ids, NITs or names.
import { Dec } from "../utils/pyDecimal";

export const AMOUNT_TOLERANCE = Dec.parse("1")!;

/** Same allowlist as core COMPARABLE_DOC_TYPES (lower-cased listing "Tipo de documento"). */
export const COMPARABLE_DOC_TYPES: ReadonlySet<string> = new Set([
  "factura electrónica",
  "factura electrónica de contingencia",
  "documento soporte con no obligados",
  "nota de crédito electrónica",
  "nota de ajuste crédito del documento equivalente",
  "nota de ajuste débito del documento equivalente",
  "nota de ajuste del documento soporte",
  "documento equivalente - cobro de peajes",
  "documento equivalente - transporte pasajeros terrestre",
  "contingencia documentos equivalentes",
]);

export const KIND_MISSING = "missing";
export const KIND_AMOUNT_DIFF = "amount_diff";
export const KIND_EXCEL_MISSING = "excel_missing";
export const KIND_EXCEL_AMOUNT_DIFF = "excel_amount_diff";

const ZERO = Dec.parse("0")!;

function abs(d: Dec): Dec {
  return d.neg ? d.negate() : d;
}

function decToNumber(d: Dec): number {
  return Number(d.toString());
}

/** parse_amount: a listing or record amount; null when absent or unreadable. */
export function parseAmount(value: unknown): Dec | null {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (value instanceof Dec) return value;
  if (typeof value === "number") return Number.isFinite(value) ? Dec.parse(String(value)) : null;
  if (typeof value === "bigint") return Dec.parse(value.toString());
  const text = String(value).trim().replace(/\$/g, "").replace(/ /g, "");
  if (!text || text.toLowerCase() === "nan") return null;
  const direct = Dec.parse(text);
  if (direct) return direct;
  // Colombian format: 1.234.567,89
  return Dec.parse(text.replace(/\./g, "").replace(/,/g, "."));
}

/** normalize_doc_id. */
export function normalizeDocId(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim().toLowerCase();
  return text === "nan" || text === "none" ? "" : text;
}

export interface ReconcileRow {
  doc_id: unknown;
  total?: unknown;
  doc_type?: unknown;
}

export interface ReconciliationResult {
  listed: number;
  stored: number;
  discarded: number;
  missing: number;
  duplicates: number;
  unmatched: number;
  compared: number;
  not_compared: number;
  amount_diff_docs: number;
  /** Sum over compared documents of abs(right) - abs(left), in pesos. */
  peso_diff: Dec;
  /** Sum of per-document absolute differences above tolerance, in pesos. */
  peso_diff_abs: Dec;
  dropped_listing_files: number;
  discarded_by_reason: Record<string, number>;
  not_compared_types: string[];
}

export function hasAmountDiff(result: ReconciliationResult): boolean {
  return result.amount_diff_docs > 0 || abs(result.peso_diff).cmp(AMOUNT_TOLERANCE) > 0;
}

export function hasMissing(result: ReconciliationResult): boolean {
  return result.missing > 0 || result.dropped_listing_files > 0;
}

/** ReconciliationResult.to_payload: same keys and values as the Python payload. */
export function toPayload(result: ReconciliationResult): Record<string, unknown> {
  const byReason: Record<string, number> = {};
  for (const k of Object.keys(result.discarded_by_reason).sort()) byReason[k] = result.discarded_by_reason[k];
  return {
    listed: result.listed,
    stored: result.stored,
    discarded: result.discarded,
    missing: result.missing,
    duplicates: result.duplicates,
    unmatched: result.unmatched,
    compared: result.compared,
    not_compared: result.not_compared,
    amount_diff_docs: result.amount_diff_docs,
    peso_diff: decToNumber(result.peso_diff),
    peso_diff_abs: decToNumber(result.peso_diff_abs),
    dropped_listing_files: result.dropped_listing_files,
    discarded_by_reason: byReason,
    not_compared_types: [...result.not_compared_types],
  };
}

/** The integer counts of a result: what the backend reconciliation endpoint accepts. */
export function reportCounts(result: ReconciliationResult): Record<string, number> {
  return {
    listed: result.listed,
    stored: result.stored,
    discarded: result.discarded,
    missing: result.missing,
    duplicates: result.duplicates,
    unmatched: result.unmatched,
    compared: result.compared,
    not_compared: result.not_compared,
    amount_diff_docs: result.amount_diff_docs,
    dropped_listing_files: result.dropped_listing_files,
  };
}

function entries<V>(m: Map<string, V> | Record<string, V> | undefined | null): [string, V][] {
  if (!m) return [];
  return m instanceof Map ? [...m.entries()] : Object.entries(m);
}

/** Python sorted() on str: code point order. */
function sortCodePoints(values: Iterable<string>): string[] {
  return [...values].sort((a, b) => {
    const x = [...a];
    const y = [...b];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
      if (d) return d;
    }
    return x.length - y.length;
  });
}

/**
 * reconcile: listing rows against what the job (or the workbook) holds.
 *
 * rightTotals: doc id -> total on the right side (null when the right side has no
 * comparable amount). discarded: doc id -> discard reason recorded by the code.
 */
export function reconcile(
  listingRows: Iterable<ReconcileRow>,
  rightTotals: Map<string, unknown> | Record<string, unknown>,
  discarded?: Map<string, string> | Record<string, string> | null,
  comparableTypes: Iterable<string> = COMPARABLE_DOC_TYPES,
  droppedListingFiles = 0,
): ReconciliationResult {
  const comparable = new Set([...comparableTypes].map((t) => t.trim().toLowerCase()));
  const right = new Map<string, unknown>();
  for (const [k, v] of entries(rightTotals)) right.set(normalizeDocId(k), v);
  const discards = new Map<string, string>();
  for (const [k, v] of entries(discarded)) discards.set(normalizeDocId(k), String(v));

  const result: ReconciliationResult = {
    listed: 0,
    stored: 0,
    discarded: 0,
    missing: 0,
    duplicates: 0,
    unmatched: 0,
    compared: 0,
    not_compared: 0,
    amount_diff_docs: 0,
    peso_diff: ZERO,
    peso_diff_abs: ZERO,
    dropped_listing_files: droppedListingFiles,
    discarded_by_reason: {},
    not_compared_types: [],
  };
  const seen = new Set<string>();
  const notComparedTypes = new Set<string>();
  let leftSum = ZERO;
  let rightSum = ZERO;

  for (const row of listingRows) {
    const docId = normalizeDocId(row.doc_id);
    if (!docId) {
      result.unmatched += 1;
      continue;
    }
    if (seen.has(docId)) {
      result.duplicates += 1;
      continue;
    }
    seen.add(docId);
    result.listed += 1;

    if (right.has(docId)) {
      result.stored += 1;
    } else if (discards.has(docId)) {
      result.discarded += 1;
      const reason = discards.get(docId)!;
      result.discarded_by_reason[reason] = (result.discarded_by_reason[reason] ?? 0) + 1;
      continue;
    } else {
      result.missing += 1;
      continue;
    }

    const docType = row.doc_type === null || row.doc_type === undefined ? "" : String(row.doc_type).trim();
    const leftAmount = parseAmount(row.total);
    const rightAmount = parseAmount(right.get(docId));
    if (!comparable.has(docType.toLowerCase()) || leftAmount === null || rightAmount === null) {
      result.not_compared += 1;
      notComparedTypes.add(docType || "(sin tipo)");
      continue;
    }

    result.compared += 1;
    const leftAbs = abs(leftAmount);
    const rightAbs = abs(rightAmount);
    leftSum = leftSum.add(leftAbs);
    rightSum = rightSum.add(rightAbs);
    const diff = abs(leftAbs.sub(rightAbs));
    if (diff.cmp(AMOUNT_TOLERANCE) > 0) {
      result.amount_diff_docs += 1;
      result.peso_diff_abs = result.peso_diff_abs.add(diff);
    }
  }

  for (const docId of right.keys()) if (!seen.has(docId)) result.unmatched += 1;
  result.peso_diff = rightSum.sub(leftSum);
  result.not_compared_types = sortCodePoints(notComparedTypes);
  return result;
}

/** issue_kinds: kinds that open an issue. stage is "job" (check A) or "excel" (check B). */
export function issueKinds(result: ReconciliationResult, stage: "job" | "excel" = "job"): string[] {
  const kinds: string[] = [];
  if (hasMissing(result)) kinds.push(stage === "job" ? KIND_MISSING : KIND_EXCEL_MISSING);
  if (hasAmountDiff(result)) kinds.push(stage === "job" ? KIND_AMOUNT_DIFF : KIND_EXCEL_AMOUNT_DIFF);
  return kinds;
}
