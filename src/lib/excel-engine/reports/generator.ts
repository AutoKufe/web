// Port of core/excel_engine/reports/generator.py (organize_excel_data, Listado sheet, sheet headers).
import { AIU_BASE_COLUMNS, CALCULATION_TOLERANCES, DEFAULT_TEXT, DISPLAY_CONFIG, MESES_ESPANOL } from "../config/constants";
import { BASE_COLUMNS_EGRESOS, BASE_COLUMNS_INGRESOS, FIELDS } from "../config/fieldNames";
import { flatDocSortKey, listingSortKey, sortFlatDocs } from "../docs/data/ordering";
import {
  determineSheetColumnsGrouped,
  flatFromRecord,
  getTaxPercentagesMap,
  getValueFromDict,
} from "../docs/data/processor/txn";
import { type AlertState, precomputeAlertStates, precomputeRowColors } from "../excel/coloring";
import { ALERT_COLOR, DISCARD_LEGEND } from "../excel/colors";
import {
  type AlertRecord,
  collectExogenaNits,
  type ConsolidadoDynamicSection,
  type ConsolidadoPeriod,
  filterNitsWithValues,
  type VoidedGroup,
  writeGenericSheet,
  writeAlertsSheet,
  writeConsolidadoSheet,
  writeNominaSheet,
  writeVoidedPayrollsSheet,
  writeVoidedTxnsSheet,
} from "../excel/sheetWriters";
import { PyDate, type SpecFormat, type SpecWorksheet } from "../excel/spec";
import { aggregateForExogena, type ExoEntry } from "../forms/exogena/aggregator";
import { generate1001Records } from "../forms/exogena/format1001";
import { generate1003Records } from "../forms/exogena/format1003";
import { generate1005Records } from "../forms/exogena/format1005";
import { generate1006Records } from "../forms/exogena/format1006";
import { generate1007Records } from "../forms/exogena/format1007";
import { writeExogenaSheets } from "../forms/exogena/writer";
import { Dec } from "../utils/pyDecimal";
import { StreamingExcelWriter } from "../excel/writer";
import { cleanPercentageFormat, generateColumnName, rsplitOnce, sortKeysByCodeAndPercentage } from "../reports/formatter";
import type { DiscardInfo } from "../utils/discardTracker";
import { cmpTuple, type Doc, pyFloat, pyLen, pyStr, truthy } from "../utils/py";
import { decimalStr, floatStr, isFloatKey, markFloat } from "../utils/pyValues";

const isDict = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof PyDate);

/** _normalize_doc_number: letters and digits only, uppercased. */
export function normalizeDocNumber(value: unknown): string {
  if (!truthy(value)) return "";
  return pyStr(value).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** _get_month_end. */
export function getMonthEnd(year: number, month: number): PyDate {
  const d = new Date(Date.UTC(year, month, 0));
  return new PyDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

const sameDate = (a: PyDate, b: PyDate) => a.year === b.year && a.month === b.month && a.day === b.day && (a.hour ?? 0) === (b.hour ?? 0);

/** _format_period_title. */
export function formatPeriodTitle(start: PyDate, end: PyDate, intervalType: string, isComplete: boolean): string {
  const sm = MESES_ESPANOL[start.month];
  const em = MESES_ESPANOL[end.month];
  const endsOnLastDay = sameDate(end, getMonthEnd(end.year, end.month));
  if (intervalType === "weeks" || intervalType === "days") {
    if (start.month === end.month && start.year === end.year) {
      return endsOnLastDay && start.day === 1 ? `${sm} ${start.year}` : `${end.day} ${em} ${end.year}`;
    }
    if (start.year === end.year) {
      return endsOnLastDay ? `${sm} - ${em} ${start.year}` : `${sm} - ${end.day} ${em} ${start.year}`;
    }
    return endsOnLastDay ? `${sm} ${start.year} - ${em} ${end.year}` : `${sm} ${start.year} - ${end.day} ${em} ${end.year}`;
  }
  if (start.month === end.month && start.year === end.year) {
    return isComplete ? `${sm} ${start.year}` : `${end.day} ${em} ${end.year}`;
  }
  if (start.year === end.year) {
    return isComplete ? `${sm} - ${em} ${start.year}` : `${sm} - ${end.day} ${em} ${start.year}`;
  }
  return isComplete ? `${sm} ${start.year} - ${em} ${end.year}` : `${sm} ${start.year} - ${end.day} ${em} ${end.year}`;
}

/** _parse_interval. */
export function parseInterval(intervalStr: string): { type: "months" | "weeks" | "days" | "total"; count: number } {
  const s = intervalStr.toLowerCase().trim();
  if (s === "total" || !s) return { type: "total", count: 0 };
  const m = /^(\d+)_?(months?|weeks?|days?)$/.exec(s);
  if (m) {
    const count = parseInt(m[1], 10);
    if (m[2].startsWith("month")) return { type: "months", count };
    if (m[2].startsWith("week")) return { type: "weeks", count };
    return { type: "days", count };
  }
  return { type: "total", count: 0 };
}

const addDays = (d: PyDate, n: number): PyDate => {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return new PyDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};
const minDate = (a: PyDate, b: PyDate): PyDate => (b.ordinal() < a.ordinal() ? b : a);

/** _generate_periods. */
export function generatePeriods(start: PyDate, end: PyDate, interval: { type: string; count: number }): ConsolidadoPeriod[] {
  if (interval.type === "total") return [{ title: null, start, end, complete: true }];
  // Python loops forever on a zero count (the next start never advances).
  if (interval.count < 1) throw new Error(`Consolidation interval count must be >= 1, got ${interval.count}`);
  const periods: ConsolidadoPeriod[] = [];
  const n = interval.count;
  let cur = start;
  while (cur.ordinal() <= end.ordinal()) {
    let actualEnd: PyDate;
    let complete: boolean;
    if (interval.type === "months") {
      let tm = cur.month + n - 1;
      const ty = cur.year + Math.floor((tm - 1) / 12);
      tm = ((tm - 1) % 12) + 1;
      const naturalEnd = getMonthEnd(ty, tm);
      actualEnd = minDate(naturalEnd, end);
      complete = cur.day === 1 && actualEnd.ordinal() === naturalEnd.ordinal();
    } else {
      const span = interval.type === "weeks" ? n * 7 - 1 : n - 1;
      actualEnd = minDate(addDays(cur, span), end);
      complete = actualEnd.ordinal() - cur.ordinal() === span;
    }
    periods.push({ title: formatPeriodTitle(cur, actualEnd, interval.type, complete), start: cur, end: actualEnd, complete });
    cur = addDays(actualEnd, 1);
  }
  return periods;
}

/** A listing row: openpyxl cell values; float cells are marked with markFloat(row, String(index)). */
export type ListingRow = unknown[];

export interface ListadoData {
  headers: string[];
  rows: ListingRow[];
}

/**
 * _extract_listado_data over the listing sheet in memory: drops the span after
 * "Nombre Receptor" through "Total" and sorts rows like every other sheet.
 * Float markers of a kept cell move with it.
 */
export function extractListadoData(rawHeaderCells: unknown[], rawRows: ListingRow[]): ListadoData {
  const rawHeaders = rawHeaderCells.map((c) => (c === null || c === undefined ? "" : pyStr(c)));
  let nombre: number | null = null;
  let total: number | null = null;
  rawHeaders.forEach((h, i) => {
    const s = h.trim();
    if (s === "Nombre Receptor") nombre = i;
    else if (s === "Total") total = i;
  });
  const remove = new Set<number>();
  if (nombre !== null && total !== null && total > nombre) {
    for (let i = (nombre as number) + 1; i <= total; i++) remove.add(i);
  }
  const keep = rawHeaders.map((_, i) => i).filter((i) => !remove.has(i));
  const headers = keep.map((i) => rawHeaders[i]);
  const rows: ListingRow[] = rawRows.map((raw) => {
    const out: ListingRow = [];
    keep.forEach((src, dst) => {
      out.push(src < raw.length ? raw[src] : null);
      if (src < raw.length && isFloatKey(raw, String(src))) markFloatCell(out, dst);
    });
    return out;
  });
  const positions = new Map<string, number>();
  headers.forEach((h, i) => positions.set(h.trim(), i));
  const cell = (row: ListingRow, name: string) => {
    const idx = positions.get(name);
    return idx !== undefined && idx < row.length ? row[idx] : null;
  };
  const keyed = rows.map((r) => [listingSortKey(cell(r, "Fecha Recepción"), cell(r, "Fecha Emisión"), cell(r, "Folio"), cell(r, "CUFE/CUDE")), r] as const);
  keyed.sort((a, b) => cmpTuple(a[0], b[0]));
  return { headers, rows: keyed.map((k) => k[1]) };
}

function markFloatCell(row: ListingRow, index: number): void {
  markFloat(row, String(index));
}

/** Python str() of an openpyxl cell value. */
function cellStr(row: ListingRow, index: number): string {
  const v = row[index];
  if (typeof v === "number" && isFloatKey(row, String(index))) return floatStr(v);
  return pyStr(v);
}

const LEGEND_REASONS = ["out_of_range", "nc_ref_out_of_range", "na_ref_out_of_range", "application_response", "not_stored"];

/** _write_listado_sheet: legend in A-B, data from column D (A without legend), colors applied per row. */
export function writeListadoSheet(
  writer: StreamingExcelWriter,
  sheetName: string,
  headers: string[],
  dataRows: ListingRow[],
  docClassifications: Map<string, string>,
  rowColors: Map<string, string>,
  fechaInicio: PyDate | null = null,
  fechaFin: PyDate | null = null,
): void {
  const processed = docClassifications;
  const discarded = rowColors;
  const applied = new Set(rowColors.values());
  const hasDiscards = applied.size > 0;

  let cufeCol: number | null = null;
  for (let i = 0; i < headers.length; i++) {
    const hl = headers[i] ? headers[i].toLowerCase() : "";
    if (hl.includes("cufe") || hl.includes("cude") || hl === "cufe/cude") {
      cufeCol = i;
      break;
    }
  }
  const idOf = (row: ListingRow): string | null => {
    if (cufeCol === null || cufeCol >= row.length) return null;
    const v = row[cufeCol];
    return truthy(v) ? cellStr(row, cufeCol).trim().toLowerCase() : null;
  };

  let hasLost = false;
  if (cufeCol !== null) {
    for (const row of dataRows) {
      const id = idOf(row);
      if (id && !processed.has(id) && !discarded.has(id)) {
        hasLost = true;
        break;
      }
    }
  }
  const offset = hasDiscards || hasLost ? 3 : 0;
  const ws = writer.addSheet(sheetName);

  let title: string | null = null;
  if (fechaInicio && fechaFin) {
    title = formatPeriodTitle(fechaInicio, fechaFin, "months", true);
    const complete = fechaInicio.day === 1 && sameDate(fechaFin, getMonthEnd(fechaFin.year, fechaFin.month));
    if (!complete) title = formatPeriodTitle(fechaInicio, fechaFin, "months", false);
  }
  const legendRowOffset = title ? 2 : 0;

  const legend: [string, string | null, string][] = [];
  if (hasDiscards || hasLost) {
    legend.push(["REGLAS DE DESCARTE", null, "header"]);
    let shownAdj = false;
    for (const reason of LEGEND_REASONS) {
      if (!applied.has(reason)) continue;
      let key: string;
      if (reason === "nc_ref_out_of_range" || reason === "na_ref_out_of_range") {
        if (shownAdj) continue;
        key = "adj_ref_out_of_range";
        shownAdj = true;
      } else key = reason;
      if (key in DISCARD_LEGEND) {
        const [label, desc] = DISCARD_LEGEND[key];
        legend.push([label, desc, `legend_${reason}`]);
      }
    }
    if (hasLost && "lost" in DISCARD_LEGEND) {
      const [label, desc] = DISCARD_LEGEND.lost;
      legend.push([label, desc, "legend_lost"]);
    }
  }

  if (legend.length) {
    const descs = Object.values(DISCARD_LEGEND).map(([, d]) => d);
    const maxLen = descs.length ? Math.max(...descs.map((d) => pyLen(d))) : 22;
    ws.setColumn(0, 0, 16);
    ws.setColumn(1, 1, Math.trunc(0.81 * maxLen + 4));
    ws.setColumn(2, 2, 2);
  }

  const wb = writer.workbook;
  const legendHeaderFmt = wb.addFormat({
    bold: true, font_size: 11, bg_color: "#808080",
    font_color: "#FFFFFF", border: 1, border_color: "#666666",
    align: "center", valign: "vcenter",
  });
  const legendItemFmt = writer.getFormat("listado_legend_item");
  const headerFmt = writer.getFormat("column_header_DOCUMENTO");
  const dateTitleFmt = writer.getFormat("listado_date_title");
  const lostFmt = wb.addFormat({ bg_color: `#${ALERT_COLOR}`, font_color: "#FFFFFF", bold: true, border: 1, border_color: "#CCCCCC" });

  const totalRows = Math.max(legendRowOffset + legend.length, dataRows.length + 1);
  const discardCounts = new Map<string, number>();
  for (let r = 0; r < totalRows; r++) {
    ws.setRow(r, 14);
    if (r === 0 && title) ws.mergeRange(r, 0, r, 1, title, dateTitleFmt);
    const li = r - legendRowOffset;
    if (li >= 0 && li < legend.length) {
      const [label, desc, fmtKey] = legend[li];
      if (fmtKey === "header") ws.mergeRange(r, 0, r, 1, label, legendHeaderFmt);
      else {
        const itemFmt = writer.getFormat(fmtKey) ?? legendItemFmt;
        ws.write(r, 0, label, itemFmt);
        ws.write(r, 1, desc, itemFmt);
      }
    }
    if (r === 0) {
      headers.forEach((h, c) => ws.write(r, offset + c, h, headerFmt));
    } else if (r - 1 < dataRows.length) {
      const row = dataRows[r - 1];
      const id = idOf(row);
      let fmt: SpecFormat | undefined;
      if (id && !processed.has(id) && !discarded.has(id)) fmt = lostFmt;
      else if (id && rowColors.has(id)) {
        const reason = rowColors.get(id)!;
        const count = discardCounts.get(reason) ?? 0;
        fmt = writer.getFormat(count % 2 === 0 ? `discard_${reason}` : `discard_${reason}_alt`);
        discardCounts.set(reason, count + 1);
      } else {
        fmt = writer.getFormat(r % 2 === 1 ? "row_odd_DOCUMENTO" : "row_even_DOCUMENTO");
      }
      if (fmt === undefined) fmt = writer.getFormat("plain");
      row.forEach((v, c) => ws.write(r, offset + c, (v === null || v === undefined ? "" : v) as never, fmt));
    }
  }

  headers.forEach((header, c) => {
    const hl = header ? header.toLowerCase() : "";
    const hlen = header ? pyLen(header) : 0;
    let width: number;
    if (hl.includes("cufe") || hl.includes("cude")) width = 20;
    else {
      let maxLen = 0;
      for (const row of dataRows) {
        if (c < row.length && truthy(row[c])) maxLen = Math.max(maxLen, pyLen(cellStr(row, c)));
      }
      const cap = hl.includes("nombre") && (hl.includes("emisor") || hl.includes("receptor")) ? 40 : 50;
      width = hlen >= maxLen ? Math.trunc(0.81 * hlen + 4) + 4 : Math.trunc(0.81 * maxLen + 4);
      width = Math.min(width, cap);
    }
    ws.setColumn(offset + c, offset + c, width);
  });

  if (headers.length && dataRows.length) ws.autofilter(0, offset, dataRows.length, offset + headers.length - 1);
}

export interface SheetHeaders {
  headers: string[];
  aiuIndices: number[];
  taxFormulas: Map<string, string>;
  retFormulas: Map<string, string>;
}

function hasValidPercentage(perc: string): boolean {
  if (perc === "Fijo" || perc === "Fijo/Otro") return false;
  const v = pyFloat(perc.replace(/%/g, "").trim());
  return v !== null && v > 0;
}

/** verificar_ajuste_unificado_en_datos (reports/formatter.py). */
function hasUnifiedAdjustment(list: Doc[]): boolean {
  for (const doc of list) {
    if (!isDict(doc) || !truthy(doc)) continue;
    const a = doc.Ajuste ?? 0;
    if (truthy(a)) {
      const f = pyFloat(a);
      if (f !== null && Math.abs(f) > 0.01) return true;
    }
  }
  return false;
}

/** build_sheet_headers_and_formulas. */
export function buildSheetHeadersAndFormulas(
  taxGroups: Map<string, Set<string>>,
  retGroups: Map<string, Set<string>>,
  hasAiu: boolean,
  needsDivisa: boolean,
  _taxPercentagesMap: Map<string, Set<string>>,
  _isEgresos = false,
  dataList: Doc[] | null = null,
  sheetType = "income",
  aiuTaxGroups: Map<string, Set<string>> | null = null,
  hasAlerts = false,
): SheetHeaders {
  let base: string[];
  if (sheetType === "income") base = [...BASE_COLUMNS_INGRESOS];
  else if (sheetType === "expenses") base = [...BASE_COLUMNS_EGRESOS];
  else {
    base = ["document_type", "doc_id", "folio", "prefix", "issue_date", "reception_date", "issuer_nit", "issuer_name", "receiver_nit", "receiver_name"].map((k) => FIELDS[k]);
  }
  if (needsDivisa) base.push("Divisa");

  let aiuColumns: string[] = [];
  const aiuTaxSection: string[] = [];
  const taxFormulas = new Map<string, string>();
  const retFormulas = new Map<string, string>();

  if (hasAiu) {
    aiuColumns = [...AIU_BASE_COLUMNS];
    for (const key of sortKeysByCodeAndPercentage(aiuTaxGroups ?? new Map())) {
      const parts = rsplitOnce(key);
      if (parts.length !== 2) continue;
      const [name, perc] = parts;
      const tax = generateColumnName("Tax", name, perc, true);
      aiuTaxSection.push(tax);
      if (hasValidPercentage(perc)) {
        const b = generateColumnName("BaseTax", name, perc, true);
        aiuTaxSection.push(b);
        taxFormulas.set(b, tax);
      }
    }
    aiuTaxSection.push("Exento AIU");
  }

  const normalizedTax: [string, string][] = [];
  const seenTax = new Set<string>();
  for (const key of sortKeysByCodeAndPercentage(taxGroups)) {
    const parts = rsplitOnce(key);
    if (parts.length !== 2) continue;
    const cleaned = cleanPercentageFormat(parts[1]) as string;
    const nk = `${parts[0]} ${cleaned}`;
    if (!seenTax.has(nk)) {
      seenTax.add(nk);
      normalizedTax.push([parts[0], cleaned]);
    }
  }

  const sortedRet = sortKeysByCodeAndPercentage(retGroups);
  const retCols: string[] = [];
  for (const key of sortedRet) {
    const parts = rsplitOnce(key);
    if (parts.length !== 2) continue;
    const cleaned = cleanPercentageFormat(parts[1]) as string;
    const r = generateColumnName("Ret", parts[0], cleaned);
    retCols.push(r);
    if (hasValidPercentage(cleaned)) retFormulas.set(generateColumnName("BaseRet", parts[0], cleaned), r);
  }

  for (const [name, perc] of normalizedTax) {
    if (hasValidPercentage(perc)) taxFormulas.set(generateColumnName("BaseTax", name, perc), generateColumnName("Tax", name, perc));
  }

  const detailAdjustments: string[] = [];
  const globalAdjustments: string[] = [];
  if (DISPLAY_CONFIG.show_adjustment_columns && dataList && dataList.length) {
    const any = (k: string) => dataList.some((d) => (d[k] ?? 0) !== 0);
    if (any("Descuento Detalle")) detailAdjustments.push("Descuento Detalle");
    if (any("Recargo Detalle")) detailAdjustments.push("Recargo Detalle");
    if (any("Descuento Global")) globalAdjustments.push("Descuento Global");
    if (any("Recargo Global")) globalAdjustments.push("Recargo Global");
  } else if (dataList && dataList.length) {
    if (hasUnifiedAdjustment(dataList)) detailAdjustments.push("Ajuste");
  }

  const finals = sheetType === "voided_txns"
    ? ["Tipo de P. Tercero", "Medio de pago", "Estado", "Grupo", "Correo", "Municipio"]
    : ["Medio de pago", "Estado", "Grupo", "Correo", "Municipio"];

  const all: string[] = [...base, ...detailAdjustments];
  if (hasAiu) all.push(...aiuColumns, ...aiuTaxSection);
  for (const [name, perc] of normalizedTax) {
    if (hasValidPercentage(perc)) all.push(generateColumnName("Tax", name, perc), generateColumnName("BaseTax", name, perc));
  }
  all.push(...retCols, ...globalAdjustments, "Exento", "Total", "Diferencia");
  if (hasAlerts) all.push("Tipo Alerta", "Detalle Alerta");
  all.push(...finals);

  const seen = new Set<string>();
  const headers = all.filter((h) => (seen.has(h) ? false : (seen.add(h), true)));

  const styled: string[] = [];
  if (hasAiu) {
    styled.push(...aiuColumns);
    for (const h of headers) {
      if ((h.endsWith(" AIU") || h === "Exento AIU") && !styled.includes(h) && !aiuColumns.includes(h)) styled.push(h);
    }
  }
  const aiuIndices: number[] = [];
  headers.forEach((h, i) => {
    if (styled.includes(h)) aiuIndices.push(i + 1);
  });
  return { headers, aiuIndices, taxFormulas, retFormulas };
}

/** Art. 490 ET IVA deduction ratio (gravado / total net income), 1 when not IVA responsible. */
function ivaDeductionRatio(emitido: Map<string, ExoEntry>, isIvaResponsible: boolean): Dec {
  let ratio = Dec.parse("1")!;
  if (!isIvaResponsible || emitido.size === 0) return ratio;
  const zero = Dec.parse("0")!;
  let gravado = zero;
  let total = zero;
  for (const e of emitido.values()) {
    const net = e.ingreso_bruto.add(e.debit_notes_total).sub(e.devoluciones);
    if (net.cmp(zero) <= 0) continue;
    total = total.add(net);
    const netIva = e.iva_generado.add(e.iva_from_debit_notes).sub(e.iva_from_credit_notes);
    if (netIva.cmp(zero) > 0) gravado = gravado.add(net);
  }
  if (total.cmp(zero) > 0) ratio = gravado.div(total);
  return ratio;
}

export interface OrganizeInput {
  fe: Map<string, Doc>;
  ne: Map<string, Doc>;
  fr: Map<string, Doc>;
  nr: Map<string, Doc>;
  payrolls: Map<string, Doc>;
  voidedPayrolls: Doc[];
  consolidationInterval: string;
  start: PyDate | null;
  end: PyDate | null;
  discardedBeforeDownload: Map<string, DiscardInfo | { reason: string }>;
  listado: (ListadoData & { sheetName: string }) | null;
  isIvaResponsible: boolean;
  jobType: string;
  /** Filled with what the workbook holds, for the reconciliation check (check B). */
  placement?: Placement;
}

/**
 * The documents placed in the workbook: lower-cased doc id -> row "Total" (null for
 * payroll, whose amount is not compared), and the documents discarded after download
 * (lower-cased doc id -> reason).
 */
export interface Placement {
  totals?: Map<string, unknown>;
  discards?: Map<string, string>;
}

/** _collect_placed_totals. */
function collectPlacedTotals(
  placed: Map<string, unknown>,
  ingresos: Doc[],
  egresos: Doc[],
  voided: VoidedGroup[],
  payrolls: Map<string, Doc>,
  voidedPayrolls: Doc[],
): void {
  const add = (doc: unknown, withTotal = true) => {
    if (!isDict(doc)) return;
    const d = doc as Doc;
    const id = truthy(d["CUFE/CUDE"]) ? d["CUFE/CUDE"] : d.doc_id;
    if (!truthy(id)) return;
    const total = withTotal ? decimalStr(d, "Total") ?? d["Total"] ?? null : null;
    placed.set(pyStr(id).toLowerCase(), total);
  };
  for (const doc of [...ingresos, ...egresos]) add(doc);
  for (const group of voided) {
    if (!isDict(group)) continue;
    add(group.invoice);
    add(group.note);
  }
  for (const doc of payrolls.values()) add(doc, false);
  for (const group of voidedPayrolls) {
    if (!isDict(group)) continue;
    add(group.payroll_original, false);
    add(group.payroll_adjustment, false);
  }
}

const isTaxColumn = (h: string) => !h.includes("Rete") && (h.includes("%") || h.startsWith("Base "));
const isRetentionColumn = (h: string) => h.includes("Rete") && (h.includes("%") || h.startsWith("Base Rete"));

const flatId = (doc: Doc): unknown => ("CUFE/CUDE" in doc ? doc["CUFE/CUDE"] : doc.doc_id ?? "");

function flatOf(resumen: Doc, globalHasAiu: boolean, globalNeedsDivisa: boolean, negate: boolean): Doc {
  return flatFromRecord(
    resumen,
    {
      folio: (resumen.folio ?? "") as string,
      prefix: (resumen.prefix ?? "") as string,
      reception_date: (resumen.reception_date ?? "") as string,
      status: (resumen.status ?? "") as string,
    },
    globalHasAiu,
    globalNeedsDivisa,
    negate,
  );
}

/**
 * Total used to tell a full void from a partial note. Only XML-sourced documents
 * carry a recalculated total; PDF-sourced ones have just the document total.
 */
function comparableTotal(resumen: Doc): number {
  const recalculated = Number(getValueFromDict(resumen, "Total Recalculado", "0.0").toString());
  return recalculated || Number(getValueFromDict(resumen, "Total Documento", "0.0").toString());
}

/**
 * A failed Exogena step fails the whole build: a workbook silently missing its
 * F sheets would look complete to the user.
 */
function exogenaError(step: string, error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error);
  return new Error(`Exogena ${step} could not be built: ${detail}`, { cause: error });
}

/** organize_excel_data: classifies the documents and writes every sheet into a new writer. */
export function organizeExcelData(input: OrganizeInput): StreamingExcelWriter | null {
  const { fe, ne, fr, nr } = input;
  const all = [...fe.values(), ...ne.values(), ...fr.values(), ...nr.values()].filter((r) => isDict(r) && truthy(r));
  const hasNomina = [...input.payrolls.values()].some(isDict);
  if (!all.length && !hasNomina) return null;

  const byTxn = new Map<unknown, Doc>();
  const byNum = new Map<unknown, Doc[]>();
  let taxMap = new Map<string, Set<string>>();
  let globalHasAiu = false;
  let globalNeedsDivisa = false;
  if (all.length) {
    for (const r of all) {
      const id = r.doc_id;
      const num = r.invoice_number;
      if (truthy(id)) byTxn.set(id, r);
      if (truthy(num) && num !== DEFAULT_TEXT) {
        if (!byNum.has(num)) byNum.set(num, []);
        byNum.get(num)!.push(r);
        const n = normalizeDocNumber(num);
        if (n && n !== num) {
          if (!byNum.has(n)) byNum.set(n, []);
          byNum.get(n)!.push(r);
        }
      }
    }
    taxMap = getTaxPercentagesMap(all);
    const g = determineSheetColumnsGrouped(byTxn.values(), taxMap, true);
    globalHasAiu = g.hasAiu;
    globalNeedsDivisa = g.needsDivisa;
  }

  let ingresos: Doc[] = [];
  let egresos: Doc[] = [];
  let voided: VoidedGroup[] = [];
  const processed = new Set<unknown>();
  const notesWithNegatives = new Set<unknown>();
  const postDiscards = new Map<string, string>();

  const notes = [...ne.values(), ...nr.values()].filter((r) => isDict(r) && truthy(r));
  /** Document a note refers to, its id, and the cleaned reference. */
  const findReferenced = (note: Doc): { invoice: Doc | null; invoiceId: unknown; refClean: string | null } => {
    const ref = note.Referencia ?? null;
    const refClean = typeof ref === "string" ? ref.trim() : "";
    if (!refClean || refClean === DEFAULT_TEXT) return { invoice: null, invoiceId: null, refClean: null };
    if (pyLen(refClean) === 96) {
      const invoice = byTxn.get(refClean) ?? null;
      return { invoice, invoiceId: invoice ? refClean : null, refClean };
    }
    const direct = byNum.get(refClean);
    const matches = direct && direct.length ? direct : byNum.get(normalizeDocNumber(refClean)) ?? [];
    const invoice = matches[0] ?? null;
    return { invoice, invoiceId: invoice?.doc_id ?? null, refClean };
  };

  // What is left of each document after all its notes: document + debits - credits.
  const netById = new Map<unknown, number>();
  for (const note of notes) {
    const { invoice, invoiceId } = findReferenced(note);
    if (!invoice || !truthy(invoiceId)) continue;
    const net = netById.get(invoiceId) ?? Math.abs(comparableTotal(invoice));
    const amount = Math.abs(comparableTotal(note));
    netById.set(invoiceId, net + (note.doc_type_tag === "DebitNote" ? amount : -amount));
  }

  for (const note of notes) {
    const noteId = note.doc_id;
    if (!truthy(noteId) || processed.has(noteId)) continue;
    const { invoice, invoiceId, refClean } = findReferenced(note);
    if (invoice && truthy(invoice) && truthy(invoiceId) && !processed.has(invoiceId)) {
      const diff = Math.abs(Math.abs(comparableTotal(note)) - Math.abs(comparableTotal(invoice)));
      if (diff <= CALCULATION_TOLERANCES.total_void) {
        if (note.doc_type_tag === "DebitNote" && invoice.doc_type_tag === "CreditNote") {
          processed.add(noteId);
          processed.add(invoiceId);
        } else if (note.doc_type_tag !== "DebitNote") {
          // A debit note adds to the invoice: it never voids it nor turns negative.
          const invFlat = flatOf(invoice, globalHasAiu, globalNeedsDivisa, false);
          const noteFlat = flatOf(note, globalHasAiu, globalNeedsDivisa, true);
          if (truthy(invFlat) && truthy(noteFlat)) {
            voided.push({ invoice: invFlat, note: noteFlat });
            processed.add(noteId);
            processed.add(invoiceId);
          } else notesWithNegatives.add(noteId);
        }
      } else if (note.doc_type_tag !== "DebitNote") notesWithNegatives.add(noteId);
    } else if (!processed.has(noteId)) {
      // Its document is in the report, already paired with another note: this
      // note has an amount of its own and keeps its row. A credit note that takes
      // off more than the document was worth (the same void issued twice) is
      // discarded instead.
      const isDebit = note.doc_type_tag === "DebitNote";
      if (
        invoice &&
        truthy(invoice) &&
        (isDebit || (netById.get(invoiceId) ?? 0) >= -CALCULATION_TOLERANCES.total_void)
      ) {
        if (!isDebit) notesWithNegatives.add(noteId);
        continue;
      }
      if (refClean) {
        processed.add(noteId);
        const cat = pyStr(note.doc_category ?? "").toLowerCase();
        postDiscards.set(noteId as string, cat.includes("nomina") || cat.includes("nómina") ? "na_ref_out_of_range" : "nc_ref_out_of_range");
      } else if (note.doc_type_tag !== "DebitNote") notesWithNegatives.add(noteId);
    }
  }

  for (const [id, resumen] of byTxn) {
    if (!isDict(resumen) || !truthy(resumen) || processed.has(id)) continue;
    const flat = flatOf(resumen, globalHasAiu, globalNeedsDivisa, notesWithNegatives.has(id));
    if (!truthy(flat)) {
      processed.add(id);
      continue;
    }
    const group = resumen.group;
    if (group === "Emitido") ingresos.push(flat);
    else if (group === "Recibido") egresos.push(flat);
    processed.add(id);
  }

  ingresos = sortFlatDocs(ingresos);
  egresos = sortFlatDocs(egresos);
  voided = voided
    .map((g) => [flatDocSortKey(g.invoice ?? {}), g] as const)
    .sort((a, b) => cmpTuple(a[0], b[0]))
    .map((k) => k[1]);

  const classifications = new Map<string, string>();
  const classify = (doc: Doc, kind: string) => {
    const id = flatId(doc);
    if (truthy(id)) classifications.set(pyStr(id).toLowerCase(), kind);
  };
  for (const d of ingresos) classify(d, "income");
  for (const d of egresos) classify(d, "expenses");
  for (const g of voided) for (const k of ["invoice", "note"] as const) classify(g[k] ?? {}, "voided_txns");
  for (const doc of input.payrolls.values()) {
    if (!isDict(doc)) continue;
    const id = "doc_id" in doc ? doc.doc_id : doc["CUFE/CUDE"] ?? "";
    if (truthy(id)) classifications.set(pyStr(id).toLowerCase(), "payroll");
  }
  for (const group of input.voidedPayrolls) {
    if (!isDict(group)) continue;
    for (const k of ["base", "correction"]) {
      const doc = group[k] ?? {};
      if (!isDict(doc)) continue;
      const id = "doc_id" in doc ? doc.doc_id : doc["CUFE/CUDE"] ?? "";
      if (truthy(id)) classifications.set(pyStr(id).toLowerCase(), "payroll");
    }
  }

  if (input.placement) {
    input.placement.totals = new Map();
    input.placement.discards = new Map([...postDiscards].map(([id, reason]) => [pyStr(id).toLowerCase(), reason] as const));
    collectPlacedTotals(input.placement.totals, ingresos, egresos, voided, input.payrolls, input.voidedPayrolls);
  }

  const discardsForColoring = new Map<string, { reason?: string }>(input.discardedBeforeDownload);
  for (const [id, reason] of postDiscards) discardsForColoring.set(id, { reason });
  const rowColors = precomputeRowColors(discardsForColoring);
  const alertStates: Map<string, AlertState> = precomputeAlertStates([...ingresos, ...egresos]);
  const alertRecords: AlertRecord[] = [];
  const alertRowMap = new Map<string, number>();
  let alertRow = 2;
  for (const d of [...ingresos, ...egresos]) {
    const id = (d["CUFE/CUDE"] ?? "") as string;
    if (id && alertStates.get(id)) alertRowMap.set(id, alertRow++);
  }

  const writer = new StreamingExcelWriter();
  let ingresosHeaders: string[] | null = null;
  let egresosHeaders: string[] | null = null;

  const listado = input.listado;
  if (listado && listado.sheetName && listado.headers.length && listado.rows.length) {
    writeListadoSheet(
      writer, listado.sheetName, listado.headers, listado.rows, classifications, rowColors,
      input.start ? input.start.date() : null, input.end ? input.end.date() : null,
    );
  }

  const writeFlow = (data: Doc[], name: string, isEgresos: boolean, sheetType: string): string[] => {
    const ws = writer.addSheet(name);
    const g = determineSheetColumnsGrouped(data, taxMap);
    const h = buildSheetHeadersAndFormulas(g.tax, g.ret, g.hasAiu, g.needsDivisa, taxMap, isEgresos, data, sheetType, g.aiuTax, false);
    alertRecords.push(
      ...writeGenericSheet(writer, ws, h.headers, data, name, new Set(h.aiuIndices), h.taxFormulas, h.retFormulas, sheetType, rowColors, alertStates, alertRowMap),
    );
    return h.headers;
  };
  if (ingresos.length) ingresosHeaders = writeFlow(ingresos, "Ingresos", false, "income");
  if (egresos.length) egresosHeaders = writeFlow(egresos, "Egresos", true, "expenses");

  let exoIngresosNits: Map<string, string> | null = null;
  let exoEgresosNits: Map<string, string> | null = null;
  let exoIngresosTax: string[] = [];
  let exoEgresosTax: string[] = [];
  let exoIngresosRet: string[] = [];
  let exoEgresosRet: string[] = [];
  if (ingresos.length && ingresosHeaders) {
    exoIngresosNits = collectExogenaNits(ingresos, false);
    exoIngresosTax = ingresosHeaders.filter(isTaxColumn);
    exoIngresosRet = ingresosHeaders.filter(isRetentionColumn);
  }
  if (egresos.length && egresosHeaders) {
    exoEgresosNits = collectExogenaNits(egresos, true);
    exoEgresosTax = egresosHeaders.filter(isTaxColumn);
    exoEgresosRet = egresosHeaders.filter(isRetentionColumn);
  }

  const exoRecords: Record<string, Doc[]> = { "1001": [], "1003": [], "1005": [], "1006": [], "1007": [], "2276": [] };
  if (input.jobType !== "detallado") {
    try {
      const emitido = aggregateForExogena(fe, ne, "Emitido");
      const recibido = aggregateForExogena(fr, nr, "Recibido");
      const ratio = ivaDeductionRatio(emitido, input.isIvaResponsible);
      exoRecords["1003"] = generate1003Records(emitido);
      exoRecords["1006"] = generate1006Records(emitido);
      exoRecords["1007"] = generate1007Records(emitido);
      exoRecords["1001"] = generate1001Records(recibido, ratio);
      exoRecords["1005"] = generate1005Records(recibido, ratio);
    } catch (error) {
      throw exogenaError("formats", error);
    }
  }

  if (voided.length) {
    const ws = writer.addSheet("Anuladas");
    const list = [...voided.map((g) => g.invoice), ...voided.map((g) => g.note)];
    const g = determineSheetColumnsGrouped(list, taxMap);
    const h = buildSheetHeadersAndFormulas(g.tax, g.ret, g.hasAiu, g.needsDivisa, taxMap, false, list, "voided_txns", g.aiuTax, false);
    writeVoidedTxnsSheet(writer, ws, h.headers, voided, "Anuladas", new Set(h.aiuIndices), h.taxFormulas, h.retFormulas, rowColors);
  }

  const nominaList = sortFlatDocs([...input.payrolls.values()].filter(isDict));
  if (nominaList.length) writeNominaSheet(writer, writer.addSheet("Nominas"), nominaList, "Nominas", rowColors);
  if (input.voidedPayrolls.length) {
    const groups = input.voidedPayrolls
      .map((g) => [flatDocSortKey((g.payroll_original as Doc) || {}), g] as const)
      .sort((a, b) => cmpTuple(a[0], b[0]))
      .map((k) => k[1]);
    writeVoidedPayrollsSheet(writer, writer.addSheet("Nominas Anuladas"), groups, "Nominas Anuladas", rowColors);
  }
  if (ingresos.length || egresos.length) {
    const ws = writer.addSheet("Consolidado");
    const interval = parseInterval(input.consolidationInterval);
    const periods: ConsolidadoPeriod[] = input.start && input.end
      ? generatePeriods(input.start.date(), input.end.date(), interval)
      : [{ title: null, start: null, end: null, complete: true }];
    const dynamicSections: ConsolidadoDynamicSection[] = [];
    if (ingresos.length) {
      dynamicSections.push({
        type: "group_by_header", group_by: "Municipio", sheet: "income", title: "Ingresos por Municipio",
        value_column: "Total", aggregation: "sum", data: ingresos,
      });
    }
    writeConsolidadoSheet(writer, ws, ingresos, egresos, ingresosHeaders, egresosHeaders, dynamicSections, periods);
  }
  if (alertRecords.length) writeAlertsSheet(writer, writer.addSheet("Alertas"), alertRecords);

  if (input.jobType !== "detallado") {
    if (exoIngresosNits && exoIngresosNits.size) {
      writer.addExogenaConfig({ sheetName: "Exo-Ingresos", sourceSheet: "Ingresos", tableName: "Tabla_Ingresos", nitToName: exoIngresosNits, nitColumn: "NIT Receptor", taxColumns: exoIngresosTax });
    }
    if (exoEgresosNits && exoEgresosNits.size) {
      writer.addExogenaConfig({ sheetName: "Exo-Egresos", sourceSheet: "Egresos", tableName: "Tabla_Egresos", nitToName: exoEgresosNits, nitColumn: "NIT Emisor", taxColumns: exoEgresosTax });
    }
    if (exoIngresosNits && exoIngresosNits.size && exoIngresosRet.length) {
      const nits = filterNitsWithValues(ingresos, exoIngresosNits, "NIT Receptor", exoIngresosRet);
      if (nits.size) writer.addExogenaConfig({ sheetName: "Exo-Rete Practicadas", sourceSheet: "Ingresos", tableName: "Tabla_Ingresos", nitToName: nits, nitColumn: "NIT Receptor", taxColumns: exoIngresosRet });
    }
    if (exoEgresosNits && exoEgresosNits.size && exoEgresosRet.length) {
      const nits = filterNitsWithValues(egresos, exoEgresosNits, "NIT Emisor", exoEgresosRet);
      if (nits.size) writer.addExogenaConfig({ sheetName: "Exo-Rete a Favor", sourceSheet: "Egresos", tableName: "Tabla_Egresos", nitToName: nits, nitColumn: "NIT Emisor", taxColumns: exoEgresosRet });
    }
  }
  writer.applyDeferred();

  const anyExogena = Object.values(exoRecords).some((r) => r.length);
  if (anyExogena && input.jobType !== "detallado") {
    try {
      writeExogenaSheets(writer.workbook, exoRecords);
    } catch (error) {
      throw exogenaError("sheets", error);
    }
  }
  return writer;
}
