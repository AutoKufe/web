// Port of core/batch/stored_excel.py build_workbook (plus fast_records.overlay_job_fields and
// raw_excel_cache.order_listing_columns): the workbook spec v1 from GET /entities/{id}/excel-data.
import { DEFAULT_TEXT } from "../config/constants";
import { FIELDS } from "../config/fieldNames";
import { processPayrollsWithCorrections, type VoidedPayrollGroup } from "../docs/data/processor/payroll";
import { type ListingDocInfo, pandasCellStr, processExcel } from "../excel/reader";
import { PyDate } from "../excel/spec";
import { extractListadoData, type ListingRow, organizeExcelData, type Placement } from "../reports/generator";
import { normalizeDocId, reconcile, type ReconcileRow, type ReconciliationResult } from "./reconciliation";
import type { DiscardInfo } from "../utils/discardTracker";
import type { Doc } from "../utils/py";
import { isFloatKey, markFloat } from "../utils/pyValues";
import { makeDate, normalizeDateFormat } from "../utils/textUtils";

const PAYROLL_TAGS = ["NominaIndividual", "NominaIndividualDeAjuste"];
const NOTE_TAGS = ["CreditNote", "DebitNote"];
const FILTER_TO_CATEGORY: Record<string, string> = { income: "income", expenses: "expenses", payroll: "payrolls" };
const DISCARD_REASON_BY_FILTER: Record<string, string> = {
  income: "out_of_filter_income",
  expenses: "out_of_filter_expenses",
  payroll: "out_of_filter_payroll",
};
const FIRST_LISTING_COLUMN = "tipo de documento";
const LISTING_COLUMN_ORDER = [
  "Tipo de documento", "CUFE/CUDE", "Folio", "Prefijo", "Divisa", "Forma de Pago",
  "Medio de Pago", "Fecha Emisión", "Fecha Recepción", "NIT Emisor", "Nombre Emisor",
  "NIT Receptor", "Nombre Receptor", "IVA", "ICA", "IC", "INC", "Timbre", "INC Bolsas",
  "IN Carbono", "IN Combustibles", "IC Datos", "ICL", "INPP", "IBUA", "ICUI",
  "Rete IVA", "Rete Renta", "Rete ICA", "Total", "Estado", "Grupo",
];
const REF_ISSUE_DATE_KEY = FIELDS["ref_issue_date"];

export interface WorkbookParams {
  /** "YYYY-MM-DD" */
  start: string;
  /** "YYYY-MM-DD" */
  end: string;
  categories?: string[];
  listadoSheet?: string;
  reportName?: string;
  isIvaResponsible?: boolean;
  consolidationInterval?: string;
  jobType?: string;
}

export interface ExcelData {
  records?: { record?: Doc }[];
  listing_rows?: { row_pairs?: unknown[][] }[];
}

/** A selected document with no stored record: the caller falls back to a job. */
export class MissingRecordsError extends Error {
  constructor(readonly missing: string[]) {
    super(`${missing.length} selected documents have no stored record`);
    this.name = "LookupError";
  }
}

/**
 * Version of the classified row (core docs/data/doc_row.py ROW_VERSION) this engine reads:
 * v2 is the first that carries _row.exo, which the Exogena formats are built from.
 */
const MIN_ROW_VERSION = 2;
const TXN_TAGS = ["Invoice", ...NOTE_TAGS];

/**
 * An invoice/note record without a usable classified row: the browser cannot build its
 * sheets, so it counts as missing and the workbook is built as a job. Payroll records
 * are written from the record itself and need no _row.
 */
function needsRowRebuild(record: Doc): boolean {
  if (!TXN_TAGS.includes(String(record.doc_type_tag ?? ""))) return false;
  const version = (record._row as Doc | undefined)?.v;
  return typeof version !== "number" || version < MIN_ROW_VERSION;
}

/** raw_excel_cache.order_listing_columns. */
export function orderListingColumns(columns: string[]): string[] {
  const rank = new Map(LISTING_COLUMN_ORDER.map((n, i) => [n, i] as const));
  const known = columns.filter((c) => rank.has(c)).sort((a, b) => rank.get(a)! - rank.get(b)!);
  return [...known, ...columns.filter((c) => !rank.has(c))];
}

/** listing_index_check._decode_cell. */
function decodeCell(value: unknown): unknown {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const v = value as Doc;
    if (typeof v.$dt === "string") return parseIso(v.$dt, true);
    if (typeof v.$d === "string") return parseIso(v.$d, false);
  }
  return value;
}

function parseIso(s: string, withTime: boolean): PyDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) throw new Error(`Invalid isoformat string: '${s}'`);
  if (!withTime) return new PyDate(+m[1], +m[2], +m[3]);
  return new PyDate(+m[1], +m[2], +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
}

/**
 * write_listing_xlsx, in memory: the merged listing sheet (header row + rows of
 * openpyxl cell values) a stored_documents job builds. Float cells keep their marker.
 */
export function writeListingRows(listingRows: { row_pairs?: unknown[][] }[]): { headers: string[]; rows: ListingRow[] } {
  let headers: string[] = [];
  const seen = new Set<string>();
  const decoded: Map<string, [unknown, boolean]>[] = [];
  for (const row of listingRows) {
    const pairs = row.row_pairs;
    if (!pairs || !pairs.length) continue;
    const names = pairs.map(([h]) => (h === null || h === undefined || h === "" ? "" : String(h)).trim());
    const lowered = names.map((n) => n.toLowerCase());
    const firstIdx = lowered.indexOf(FIRST_LISTING_COLUMN);
    const first = firstIdx >= 0 ? firstIdx : 0;
    const values = new Map<string, [unknown, boolean]>();
    for (let i = first; i < pairs.length; i++) {
      const name = names[i];
      if (!name) continue;
      if (!seen.has(name)) {
        seen.add(name);
        headers.push(name);
      }
      values.set(name, [decodeCell(pairs[i][1]), isFloatKey(pairs[i], "1")]);
    }
    decoded.push(values);
  }
  headers = orderListingColumns(headers);
  const rows = decoded.map((values) => {
    const out: ListingRow = [];
    headers.forEach((h, i) => {
      const cell = values.get(h);
      out.push(cell ? cell[0] : null);
      if (cell && cell[1]) markFloat(out, String(i));
    });
    return out;
  });
  return { headers, rows };
}

/** batch/manager.determine_filter. */
function determineFilter(info: ListingDocInfo, isIssued: boolean): string {
  if (info.is_payroll) return "payroll";
  if (isIssued) return info.swap_filter ? "expenses" : "income";
  return info.swap_filter ? "income" : "expenses";
}

/** _select: category filter of batch/workflow.py (keep_selected_categories). */
function select(
  pending: Map<string, string>,
  infoDocs: Map<string, ListingDocInfo>,
  categories: Set<string>,
  isIssued: boolean,
  discarded: Map<string, DiscardInfo>,
): Map<string, string> {
  const kept = new Map<string, string>();
  for (const [id, data] of pending) {
    const info = infoDocs.get(id);
    if (!info) continue;
    const f = determineFilter(info, isIssued);
    if (categories.has(FILTER_TO_CATEGORY[f] ?? f)) kept.set(id, data);
    else discarded.set(id, { reason: DISCARD_REASON_BY_FILTER[f] ?? "out_of_filter", row: info.excel_row ?? 0 });
  }
  return kept;
}

const DATE_FORMATS: [RegExp, (m: RegExpExecArray) => PyDate | null][] = [
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (m) => makeDate(+m[3], +m[2], +m[1])],
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m) => makeDate(+m[1], +m[2], +m[3])],
  [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, (m) => makeDate(+m[3], +m[2], +m[1])],
];

/** shadow_excel._reference_in_period. */
function referenceInPeriod(refDate: unknown, start: PyDate, end: PyDate): boolean {
  if (!refDate || typeof refDate !== "string") return false;
  const head = refDate.split(" ")[0];
  for (const [re, mk] of DATE_FORMATS) {
    const m = re.exec(head);
    const d = m ? mk(m) : null;
    if (!d) continue;
    const dt = new PyDate(d.year, d.month, d.day, 0);
    return start.compare(dt) <= 0 && dt.compare(end) <= 0;
  }
  return false;
}

/** fast_records.overlay_job_fields: the record as this job's parse would have written it. */
function overlayJobFields(record: Doc, listing: Partial<ListingDocInfo>, start: PyDate, end: PyDate): Doc {
  const out: Doc = { ...record };
  delete out.es_ajuste_valido;
  const tag = (out.doc_type_tag ?? "") as string;
  const l = listing as Record<string, unknown>;
  if (PAYROLL_TAGS.includes(tag)) {
    for (const [k, v] of Object.entries(l)) if (k in out) out[k] = v;
    const spanish: Doc = {
      Folio: l.folio || DEFAULT_TEXT,
      Prefijo: l.prefix ?? "",
      "Fecha Recepción": l.reception_date ?? "",
      Estado: l.status ?? "",
      Grupo: l.group ?? "Recibido",
    };
    for (const [k, v] of Object.entries(spanish)) if (k in out) out[k] = v;
    return out;
  }
  out.folio = l.folio ?? "";
  out.prefix = l.prefix ?? "";
  out.status = l.status ?? "";
  out.reception_date = normalizeDateFormat(l.reception_date ?? "");
  if (NOTE_TAGS.includes(tag)) out.es_ajuste_valido = referenceInPeriod(out[REF_ISSUE_DATE_KEY], start, end);
  return out;
}

function parseDay(s: string): PyDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid date '${s}', expected YYYY-MM-DD`);
  return new PyDate(+m[1], +m[2], +m[3], 0);
}

export interface MissingOptions {
  /** True for a document a server job already tried: it is left out instead of asking again. */
  wasAttempted: (docId: string) => boolean;
  /** How many documents were left out of the workbook. */
  onOmitted: (count: number) => void;
  /**
   * Check B (batch/reconciliation): the selected documents with their listing "Total"
   * against the rows placed in the workbook. Left-out documents count as missing.
   */
  onReconciled?: (result: ReconciliationResult) => void;
}

const LISTING_ID_COLUMN = "CUFE/CUDE";
const LISTING_TYPE_COLUMN = "Tipo de documento";
const LISTING_TOTAL_COLUMN = "Total";

/** Listing rows (id, type, Total) of the selected documents: the left side of check B. */
function selectedListingRows(listing: { headers: string[]; rows: ListingRow[] }, selected: Set<string>): ReconcileRow[] {
  const idCol = listing.headers.indexOf(LISTING_ID_COLUMN);
  if (idCol < 0) return [];
  const typeCol = listing.headers.indexOf(LISTING_TYPE_COLUMN);
  const totalCol = listing.headers.indexOf(LISTING_TOTAL_COLUMN);
  const out: ReconcileRow[] = [];
  for (const row of listing.rows) {
    if (!selected.has(normalizeDocId(row[idCol]))) continue;
    out.push({
      doc_id: row[idCol],
      doc_type: typeCol >= 0 ? row[typeCol] : "",
      total: totalCol >= 0 ? row[totalCol] : null,
    });
  }
  return out;
}

/**
 * build_workbook: workbook spec v1 (SpecWorkbook.toDict) for a range of stored data.
 * Throws MissingRecordsError when a selected document has no stored record, unless
 * a server job already tried every such document: then they are left out, reported
 * through onOmitted. They have no discard reason, so the listing sheet paints
 * their rows red as lost.
 */
export function buildWorkbookSpec(excelData: ExcelData, params: WorkbookParams, options?: MissingOptions): unknown {
  const start = parseDay(params.start);
  const end = parseDay(params.end);
  const categories = new Set(params.categories ?? ["income", "expenses", "payrolls"]);
  const listadoSheet = params.listadoSheet ?? "Listado";

  const listing = writeListingRows(excelData.listing_rows ?? []);
  const pandasRows = listing.rows.map((row) => {
    const m = new Map<string, string>();
    listing.headers.forEach((h, i) => m.set(h, pandasCellStr(row[i], isFloatKey(row, String(i)))));
    return m;
  });
  const result = processExcel(pandasRows, end);
  const infoDocs = result.infoDocs;
  const discarded = new Map(result.discardedBeforeDownload);
  const pending = new Map([
    ...select(result.pendingIssued, infoDocs, categories, true, discarded),
    ...select(result.pendingReceived, infoDocs, categories, false, discarded),
  ]);
  const selected = new Set([...pending.keys()].map(normalizeDocId));

  const records = new Map<string, Doc>();
  for (const row of excelData.records ?? []) {
    const record = row.record ?? {};
    const id = String(record.doc_id || "").toLowerCase();
    if (id) records.set(id, record);
  }
  const missing = [...pending.keys()].filter((d) => {
    const record = records.get(d.toLowerCase());
    return !record || needsRowRebuild(record);
  });
  if (missing.length) {
    if (!options || !missing.every(options.wasAttempted)) throw new MissingRecordsError(missing);
    for (const id of missing) {
      pending.delete(id);
    }
    options.onOmitted(missing.length);
  }

  const invoices = new Map<string, Doc>();
  const notes = new Map<string, Doc>();
  let payrolls = new Map<string, Doc>();
  let voidedPayrolls: VoidedPayrollGroup[] = [];
  for (const id of pending.keys()) {
    const data = overlayJobFields(records.get(id.toLowerCase())!, infoDocs.get(id) ?? {}, start, end);
    const tag = data.doc_type_tag ?? "";
    const docId = data.doc_id as string;
    if (PAYROLL_TAGS.includes(tag as string)) payrolls.set(docId, data);
    else if (NOTE_TAGS.includes(tag as string)) notes.set(docId, data);
    else if (tag === "Invoice") invoices.set(docId, data);
  }
  if (payrolls.size) {
    const [remaining, voided] = processPayrollsWithCorrections(payrolls);
    payrolls = remaining as Map<string, Doc>;
    voidedPayrolls = voided;
  }

  const split = { fe: new Map<string, Doc>(), fr: new Map<string, Doc>(), ne: new Map<string, Doc>(), nr: new Map<string, Doc>() };
  for (const [source, kind] of [[invoices, "f"], [notes, "n"]] as const) {
    for (const [id, doc] of source) {
      const issued = String(doc.group || "").toLowerCase().includes("emitido");
      split[`${kind}${issued ? "e" : "r"}` as keyof typeof split].set(id, doc);
    }
  }

  const listado = extractListadoData(listing.headers, listing.rows);
  const placement: Placement = {};
  const writer = organizeExcelData({
    ...split,
    payrolls,
    voidedPayrolls,
    consolidationInterval: params.consolidationInterval ?? "total",
    start,
    end,
    discardedBeforeDownload: discarded,
    listado: { sheetName: listadoSheet.slice(0, 31), ...listado },
    isIvaResponsible: params.isIvaResponsible ?? false,
    jobType: params.jobType ?? "formularios",
    placement,
  });
  if (options?.onReconciled) {
    // A reconciliation failure never changes the workbook.
    try {
      const discards = new Map<string, string>();
      for (const [id, info] of discarded) discards.set(id, info.reason ?? "");
      for (const [id, reason] of placement.discards ?? []) discards.set(id, reason);
      options.onReconciled(reconcile(selectedListingRows(listing, selected), placement.totals ?? new Map(), discards));
    } catch (error) {
      console.warn("[reconciliation] failed, workbook unaffected:", error);
    }
  }
  return writer ? writer.workbook.toDict() : null;
}
