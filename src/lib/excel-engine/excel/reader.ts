// Port of core/excel/reader.py process_excel, over the listing sheet already in memory
// (pandas read_excel(dtype=str) + fillna("") cell semantics).
import { PyDate } from "./spec";
import { filterDocsBeforeDownload } from "./processor/discard";
import { DiscardTracker, type DiscardInfo } from "../utils/discardTracker";
import { pyFloatRepr } from "../utils/py";
import { makeDate } from "../utils/textUtils";

export interface ListingDocInfo {
  folio: string;
  prefix: string;
  reception_date: string;
  status: string;
  group: string;
  is_payroll: boolean;
  swap_filter: boolean;
  doc_category: string;
  excel_row: number;
}

export interface ListingResult {
  pendingIssued: Map<string, string>;
  pendingReceived: Map<string, string>;
  infoDocs: Map<string, ListingDocInfo>;
  discardedBeforeDownload: Map<string, DiscardInfo>;
}

const PAYROLL_PATTERNS = ["nomina", "nómina", "payroll", "documento soporte de pago", "nota de ajuste de documento soporte"];

export function detectIsPayroll(docType: string): boolean {
  if (!docType) return false;
  const t = docType.toLowerCase().trim();
  return PAYROLL_PATTERNS.some((p) => t.includes(p));
}

/** The str pandas gives a cell read with dtype=str (integral floats become ints). */
export function pandasCellStr(v: unknown, isFloat = false): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : pyFloatRepr(v, isFloat);
  if (typeof v === "boolean") return v ? "True" : "False";
  if (v instanceof PyDate) return v.hour === null ? `${v.isoformat()} 00:00:00` : v.isoformat().replace("T", " ");
  return String(v);
}

const DATE_FORMATS: [RegExp, (m: RegExpExecArray) => PyDate | null][] = [
  [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, (m) => makeDate(+m[3], +m[2], +m[1])],
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (m) => makeDate(+m[3], +m[2], +m[1])],
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m) => makeDate(+m[1], +m[2], +m[3])],
  [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (m) => makeDate(+m[1], +m[2], +m[3])],
];

function formatReception(s: string): string {
  if (!s || s.startsWith("No")) return s;
  const first = s.split(" ")[0];
  for (const [re, mk] of DATE_FORMATS) {
    const m = re.exec(first);
    const d = m ? mk(m) : null;
    if (d) return `${String(d.day).padStart(2, "0")}/${String(d.month).padStart(2, "0")}/${String(d.year).padStart(4, "0")}`;
  }
  return s;
}

/**
 * process_excel(listing, expenses, income, payroll folders all set, end_date).
 * rows hold pandas cell strings keyed by stripped header.
 */
export function processExcel(rows: Map<string, string>[], endDate: PyDate | null): ListingResult {
  const tracker = new DiscardTracker();
  let pendingIssued = new Map<string, string>();
  let pendingReceived = new Map<string, string>();
  const infoDocs = new Map<string, ListingDocInfo>();
  const col = (row: Map<string, string>, k: string) => row.get(k) ?? "";

  rows.forEach((row, index) => {
    const excelRow = index + 2;
    const cufe = col(row, "CUFE/CUDE").trim().toLowerCase();
    const grupo = col(row, "Grupo").trim().toLowerCase();
    const tipo = col(row, "Tipo de documento").trim();
    if (!cufe) {
      tracker.discard(`no_cufe_row_${excelRow}`, "no_cufe", excelRow);
      return;
    }
    const isPayroll = detectIsPayroll(tipo);
    const swap = tipo.toLowerCase().includes("documento soporte en adquisiciones");
    const reception = formatReception(col(row, "Fecha Recepción").trim());
    if (!isPayroll && !grupo.includes("emitido") && !grupo.includes("recibido")) return;
    infoDocs.set(cufe, {
      folio: col(row, "Folio").trim(),
      prefix: col(row, "Prefijo").trim(),
      reception_date: reception,
      status: col(row, "Estado").trim(),
      group: isPayroll ? col(row, "Grupo").trim() : grupo.includes("emitido") ? "Emitido" : "Recibido",
      is_payroll: isPayroll,
      swap_filter: swap,
      doc_category: tipo,
      excel_row: excelRow,
    });
    if (isPayroll || grupo.includes("emitido")) pendingIssued.set(cufe, "pendiente");
    else pendingReceived.set(cufe, "pendiente");
  });

  if (endDate) {
    const end = endDate.date();
    const [fi, di] = filterDocsBeforeDownload(pendingIssued, infoDocs, end);
    const [fr, dr] = filterDocsBeforeDownload(pendingReceived, infoDocs, end);
    for (const [id, info] of di) tracker.discard(id, info.reason, info.row);
    for (const [id, info] of dr) tracker.discard(id, info.reason, info.row);
    pendingIssued = fi;
    pendingReceived = fr;
  }
  return { pendingIssued, pendingReceived, infoDocs, discardedBeforeDownload: tracker.getForColoring() };
}
