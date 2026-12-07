// Port of core/excel_engine/excel/sheet_writers.py (generic, voided-txn, Consolidado and Exógena NIT helpers).
import { ALERT_COLOR, ALERT_LEGEND, WARNING_COLOR } from "./colors";
import { type AlertState, precomputeSpecialZebraInfo } from "./coloring";
import { type CellValue, PyDate, type SpecFormat, type SpecWorksheet } from "./spec";
import { getColumnLetter, StreamingExcelWriter } from "./writer";
import { buildColumnToSectionMap } from "./sectionStyles";
import { FIELDS, SHEETS, TABLES } from "../config/fieldNames";
import { TIPOS_IMPUESTOS } from "../config/codigosDian";
import { DEFAULT_TEXT, EXCEL_STYLES } from "../config/constants";
import { Dec } from "../utils/pyDecimal";
import { type Doc, get, pyFloat, pyStr, truthy } from "../utils/py";

export interface AlertRecord {
  doc_id: string;
  sheet_name: string;
  row: number;
  col_offset: number;
  auditoria: unknown;
  tipo_alerta: unknown;
  detalle_alerta: unknown;
  alerta: unknown;
  alert_source: string;
}

export interface VoidedGroup {
  invoice: Doc;
  note: Doc;
}

const cufe = (doc: Doc): string => (doc["CUFE/CUDE"] ?? "") as string;

function alertSourcesInSheet(alertStates: Map<string, AlertState>, data: Doc[]): Set<string> {
  const out = new Set<string>();
  if (alertStates.size === 0 || data.length === 0) return out;
  const ids = new Set(data.map(cufe));
  for (const [id, info] of alertStates) if (ids.has(id) && info) out.add(info[1]);
  return out;
}

function alertLegendItems(sources: Set<string>): [string, string | null, string][] {
  const items: [string, string | null, string][] = [];
  if (sources.size === 0) return items;
  items.push(["ALERTAS DE AUDITORIA", null, "header"]);
  if (sources.has("invoice")) items.push([...ALERT_LEGEND.invoice, "invoice"]);
  if (sources.has("system")) items.push([...ALERT_LEGEND.system, "system"]);
  return items;
}

const tableNameFor = (sheetName: string) => `Tabla_${sheetName.replace(/ /g, "_").replace(/-/g, "_")}`;

export function writeGenericSheet(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  headers: string[],
  data: Doc[],
  sheetName: string,
  aiuIndices: Set<number>,
  taxFormulas: Map<string, string>,
  retFormulas: Map<string, string>,
  sheetType = "income",
  rowColors: Map<string, string> = new Map(),
  alertStates: Map<string, AlertState> = new Map(),
  alertRowMap: Map<string, number> | null = null,
): AlertRecord[] {
  const records: AlertRecord[] = [];
  const sources = alertSourcesInSheet(alertStates, data);
  const hasAlerts = sources.size > 0;
  const colOffset = hasAlerts ? 3 : 0;
  if (hasAlerts) {
    ws.setColumn(0, 0, 16);
    ws.setColumn(1, 1, 50);
    ws.setColumn(2, 2, 2);
  }
  writer.setColumnWidths(ws, headers, data, colOffset);
  writer.writeSectionHeaders(ws, headers, sheetType, colOffset);
  writer.writeColumnHeaders(ws, headers, sheetType, colOffset);
  const colInfo = writer.precomputeColumnInfo(headers, taxFormulas, retFormulas, aiuIndices, sheetType);
  const legend = hasAlerts ? alertLegendItems(sources) : [];

  let legendHeader: SpecFormat | undefined;
  let invoiceFmt: SpecFormat | undefined;
  let invoiceDesc: SpecFormat | undefined;
  let systemFmt: SpecFormat | undefined;
  let systemDesc: SpecFormat | undefined;
  if (hasAlerts) {
    const wb = writer.workbook;
    legendHeader = wb.addFormat({
      bold: true, font_size: 11, bg_color: "#808080", font_color: "#FFFFFF", border: 1,
      border_color: "#666666", align: "center", valign: "vcenter",
    });
    const inv = { bg_color: `#${ALERT_COLOR}`, font_color: "#FFFFFF", bold: true, border: 1, border_color: "#CCCCCC" };
    invoiceFmt = wb.addFormat(inv);
    invoiceDesc = wb.addFormat(inv);
    const sys = { bg_color: `#${WARNING_COLOR}`, font_color: "#000000", bold: true, border: 1, border_color: "#CCCCCC" };
    systemFmt = wb.addFormat(sys);
    systemDesc = wb.addFormat(sys);
  }

  const zebra = precomputeSpecialZebraInfo(data, rowColors, alertStates);
  const total = Math.max(data.length, legend.length);
  for (let i = 0; i < total; i++) {
    const rowIdx = i + 2;
    if (hasAlerts && i < legend.length) {
      const [label, desc, type] = legend[i];
      if (type === "header") ws.mergeRange(rowIdx, 0, rowIdx, 1, label, legendHeader);
      else if (type === "invoice") {
        ws.write(rowIdx, 0, label, invoiceFmt);
        ws.write(rowIdx, 1, desc, invoiceDesc);
      } else if (type === "system") {
        ws.write(rowIdx, 0, label, systemFmt);
        ws.write(rowIdx, 1, desc, systemDesc);
      }
    }
    if (i < data.length) {
      const doc = data[i];
      const id = cufe(doc);
      const rowColor = rowColors.get(id) ?? null;
      const info = alertStates.get(id);
      const [hasAlert, source] = info ? info : [null, "invoice"];
      if (hasAlert) {
        records.push({
          doc_id: id,
          sheet_name: sheetName,
          row: rowIdx + 1,
          col_offset: colOffset,
          auditoria: doc["Diferencia"] ?? 0,
          tipo_alerta: doc["Tipo Alerta"] ?? "",
          detalle_alerta: doc["Detalle Alerta"] ?? "",
          alerta: "Alerta" in doc ? doc["Alerta"] : hasAlert,
          alert_source: source,
        });
      }
      writer.writeDataRowOptimized(ws, rowIdx, doc, colInfo, rowColor, hasAlert, false, colOffset, zebra, alertRowMap, source);
    }
  }
  ws.freezePanes(2, 0);
  const lastRow = data.length > 0 ? 1 + data.length : 1;
  if (data.length > 0) writer.addTable(ws, tableNameFor(sheetName), 1, lastRow, headers.length, headers, colOffset);
  return records;
}

export function writeVoidedTxnsSheet(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  headers: string[],
  groups: VoidedGroup[],
  sheetName: string,
  aiuIndices: Set<number>,
  taxFormulas: Map<string, string>,
  retFormulas: Map<string, string>,
  rowColors: Map<string, string> = new Map(),
): void {
  const flat: Doc[] = [];
  for (const g of groups) {
    if (g.invoice && Object.keys(g.invoice).length) flat.push(g.invoice);
    if (g.note && Object.keys(g.note).length) flat.push(g.note);
  }
  writer.setColumnWidths(ws, headers, flat);
  writer.writeSectionHeaders(ws, headers, "voided_txns");
  writer.writeColumnHeaders(ws, headers, "voided_txns");
  const colInfo = writer.precomputeColumnInfo(headers, taxFormulas, retFormulas, aiuIndices, "voided_txns");
  let row = 2;
  for (const g of groups) {
    const inv = g.invoice ?? {};
    const note = g.note ?? {};
    writer.writeDataRowOptimized(ws, row, inv, colInfo, rowColors.get(cufe(inv)) ?? null, null, false);
    row++;
    writer.writeDataRowOptimized(ws, row, note, colInfo, rowColors.get(cufe(note)) ?? null, null, true);
    row++;
  }
  ws.freezePanes(2, 0);
  if (groups.length) writer.addTable(ws, tableNameFor(sheetName), 1, row - 1, headers.length, headers);
}

const NOMINA_HEADERS = [
  "Tipo de Documento", "CUFE/CUDE", "Folio", "Prefijo", "Fecha Emisión",
  "Fecha Recepción", "NIT Emisor", "Nombre Emisor", "NIT Receptor", "Nombre Receptor",
  "Tipo Trabajador", "Tipo Contrato", "Sueldo Contractual", "Salario Integral",
  "Salario Basico", "Transporte", "Hras Extras Diarias", "Comisiones",
  "Primas", "Cesantias", "Intereses De Cesantias", "Vacaciones",
  "Incapacidades", "Bonificaciones", "Auxilios", "Otros Conceptos", "Bonos Electronicos",
  "Total Prestaciones", "Otros Ingresos", "Total Devengado",
  "Salud", "Pension", "Pension Voluntaria", "AFC",
  "Retencion Fuente", "Sindicatos", "Otras Deducciones",
  "Pagos A Terceros", "Anticipos", "Total Deduccion",
  "Total Neto A Pagar", "Total",
  "Periodo Nomina", "Fecha Ingreso", "Fecha Liquidacion Inicio",
  "Fecha Liquidacion Fin", "Fecha Pago", "Tiempo Laborado", "Fecha Retiro",
  "Estado", "Grupo",
];

const NOMINA_MONETARY = new Set([
  "Sueldo Contractual",
  "Salario Basico", "Transporte", "Hras Extras Diarias", "Comisiones",
  "Primas", "Cesantias", "Intereses De Cesantias", "Vacaciones",
  "Incapacidades", "Bonificaciones", "Auxilios", "Otros Conceptos", "Bonos Electronicos",
  "Total Prestaciones", "Otros Ingresos", "Total Devengado",
  "Salud", "Pension", "Pension Voluntaria", "AFC",
  "Retencion Fuente", "Sindicatos", "Otras Deducciones",
  "Pagos A Terceros", "Anticipos", "Total Deduccion",
  "Total Neto A Pagar", "Total",
]);

const isDictValue = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof PyDate);

/** write_nomina_sheet: payroll rows, monetary columns kept only when some document has a non-zero value. */
export function writeNominaSheet(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  data: Doc[],
  sheetName: string,
  rowColors: Map<string, string> = new Map(),
): void {
  if (data.length === 0) {
    ws.write(0, 0, "No se encontraron datos de nomina para procesar.");
    return;
  }
  const nonzero = new Set<string>();
  for (const doc of data) {
    for (const col of NOMINA_MONETARY) {
      const value = get(doc, col, 0);
      if ((typeof value === "number" || typeof value === "boolean") && Math.abs(Number(value)) > 0.01) nonzero.add(col);
    }
  }
  const headers = NOMINA_HEADERS.filter((h) => !NOMINA_MONETARY.has(h) || nonzero.has(h));
  writer.setColumnWidths(ws, headers, data);
  const columnToSection = buildColumnToSectionMap(headers, "payrolls");
  const headerMap = new Map(headers.map((h, i) => [h, i + 1]));
  writer.writeSectionHeaders(ws, headers, "payrolls");
  writer.writeColumnHeaders(ws, headers, "payrolls");
  data.forEach((doc, i) => {
    let id = get(doc, "doc_id", get(doc, "CUFE/CUDE", ""));
    if (truthy(id) && id !== DEFAULT_TEXT) id = pyStr(id).toLowerCase();
    const rowColor = rowColors.get(id as string) ?? null;
    writer.writeDataRow(ws, i + 2, doc, headers, columnToSection, new Set(), new Map(), new Map(), headerMap, rowColor, null, "invoice", false);
  });
  ws.freezePanes(2, 0);
  writer.addTable(ws, tableNameFor(sheetName), 1, data.length + 1, headers.length, headers);
}

/** write_voided_payrolls_sheet: (original, voiding adjustment) row pairs with the full payroll header set. */
export function writeVoidedPayrollsSheet(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  groups: unknown[],
  _sheetName: string,
  rowColors: Map<string, string> = new Map(),
): void {
  if (groups.length === 0) {
    ws.write(0, 0, "No se encontraron nominas anuladas para procesar.");
    return;
  }
  const headers = NOMINA_HEADERS;
  const flat: Doc[] = [];
  for (const g of groups) {
    if (!isDictValue(g)) continue;
    if (truthy(g.payroll_original)) flat.push(g.payroll_original as Doc);
    if (truthy(g.payroll_adjustment)) flat.push(g.payroll_adjustment as Doc);
  }
  writer.setColumnWidths(ws, headers, flat);
  const columnToSection = buildColumnToSectionMap(headers, "voided_payrolls");
  const headerMap = new Map(headers.map((h, i) => [h, i + 1]));
  writer.writeSectionHeaders(ws, headers, "voided_payrolls");
  writer.writeColumnHeaders(ws, headers, "voided_payrolls");
  const colorOf = (doc: Doc) => {
    const id = get(doc, "CUFE/CUDE", "");
    return rowColors.get(truthy(id) ? pyStr(id).toLowerCase() : "") ?? null;
  };
  let row = 2;
  for (const g of groups) {
    let original: Doc;
    let adjustment: Doc;
    if (isDictValue(g)) {
      original = get(g, "payroll_original", {}) as Doc;
      adjustment = get(g, "payroll_adjustment", {}) as Doc;
    } else if (Array.isArray(g) && g.length === 2) {
      original = isDictValue(g[0]) ? g[0] : {};
      adjustment = isDictValue(g[1]) ? g[1] : {};
    } else continue;
    writer.writeDataRow(ws, row, original, headers, columnToSection, new Set(), new Map(), new Map(), headerMap, colorOf(original), null, "invoice", false);
    row++;
    writer.writeDataRow(ws, row, adjustment, headers, columnToSection, new Set(), new Map(), new Map(), headerMap, colorOf(adjustment), null, "invoice", true);
    row++;
  }
  ws.freezePanes(2, 0);
  writer.addTable(ws, TABLES.voided_payrolls, 1, row - 1, headers.length, headers);
}

/**
 * write_alerts_sheet: one row per alert with a link back to the source row.
 * Python's ws.add_table on this sheet is dropped by the spec (constant_memory), so no table here.
 */
export function writeAlertsSheet(writer: StreamingExcelWriter, ws: SpecWorksheet, records: AlertRecord[]): void {
  if (records.length === 0) return;
  const headers = ["CUFE/CUDE", "Hoja", "Diferencia", "Tipo", "Detalle"];
  ws.setColumn(0, 0, 20);
  ws.setColumn(1, 1, 12);
  ws.setColumn(2, 2, 18);
  ws.setColumn(3, 3, 25);
  ws.setColumn(4, 4, 80);
  const wb = writer.workbook;
  const headerFmt = wb.addFormat({
    bold: true, font_size: 11, bg_color: "#4472C4", font_color: "#FFFFFF", border: 1,
    border_color: "#2F5496", align: "center", valign: "vcenter",
  });
  const border = { border: 1, border_color: "#E0E0E0" };
  const rowEven = wb.addFormat({ bg_color: "#FFFFFF", valign: "vcenter", ...border });
  const rowOdd = wb.addFormat({ bg_color: "#F5F5F5", valign: "vcenter", ...border });
  const linkEven = wb.addFormat({ font_color: "#0066CC", underline: true, bg_color: "#FFFFFF", valign: "vcenter", ...border });
  const linkOdd = wb.addFormat({ font_color: "#0066CC", underline: true, bg_color: "#F5F5F5", valign: "vcenter", ...border });
  const cop = EXCEL_STYLES["currency_format_cop"];
  const auditEven = wb.addFormat({ num_format: cop, bg_color: "#FFFFFF", align: "right", valign: "vcenter", ...border });
  const auditOdd = wb.addFormat({ num_format: cop, bg_color: "#F5F5F5", align: "right", valign: "vcenter", ...border });
  // SOBRA/FALTA formats are registered as in Python even though no cell uses them.
  wb.addFormat({ bg_color: "#F8D7DA", font_color: "#721C24", bold: true, align: "center", valign: "vcenter", ...border });
  wb.addFormat({ bg_color: "#F5C6CB", font_color: "#721C24", bold: true, align: "center", valign: "vcenter", ...border });
  wb.addFormat({ bg_color: "#FFF3CD", font_color: "#856404", bold: true, align: "center", valign: "vcenter", ...border });
  wb.addFormat({ bg_color: "#FFEEBA", font_color: "#856404", bold: true, align: "center", valign: "vcenter", ...border });
  const detailEven = wb.addFormat({ text_wrap: true, valign: "vcenter", bg_color: "#FFFFFF", ...border });
  const detailOdd = wb.addFormat({ text_wrap: true, valign: "vcenter", bg_color: "#F5F5F5", ...border });

  headers.forEach((h, i) => ws.write(0, i, h, headerFmt));
  records.forEach((rec, i) => {
    const r = i + 1;
    const odd = i % 2 === 1;
    const target = `'${rec.sheet_name}'!${getColumnLetter((rec.col_offset ?? 0) + 2)}${rec.row}`;
    ws.writeUrl(r, 0, `internal:${target}`, odd ? linkOdd : linkEven, rec.doc_id);
    ws.write(r, 1, rec.sheet_name, odd ? rowOdd : rowEven);
    const audit = truthy(rec.auditoria) ? pyFloat(rec.auditoria) ?? 0 : 0;
    ws.write(r, 2, audit, odd ? auditOdd : auditEven);
    ws.write(r, 3, rec.tipo_alerta as CellValue, odd ? rowOdd : rowEven);
    ws.write(r, 4, rec.detalle_alerta as CellValue, odd ? detailOdd : detailEven);
  });
  ws.freezePanes(1, 0);
}

/** text_utils.normalize_nit. */
export function normalizeNit(nit: unknown): string {
  if (!truthy(nit) || typeof nit !== "string") return truthy(nit) ? pyStr(nit) : "";
  return nit.replace(/\./g, "").replace(/,/g, "").replace(/ /g, "").replace(/-/g, "").trim();
}

export function collectExogenaNits(data: Doc[], isEgresos = false): Map<string, string> {
  const out = new Map<string, string>();
  const nitField = isEgresos ? "NIT Emisor" : "NIT Receptor";
  const nameField = isEgresos ? "Nombre Emisor" : "Nombre Receptor";
  for (const doc of data) {
    const raw = doc[nitField] ?? "";
    if (!truthy(raw)) continue;
    const nit = normalizeNit(raw);
    if (!nit) continue;
    const rawName = doc[nameField] ?? "";
    const name = truthy(rawName) ? pyStr(rawName).trim() : "";
    if (name || !out.has(nit)) out.set(nit, name);
  }
  return out;
}

export function filterNitsWithValues(
  data: Doc[],
  nitToName: Map<string, string>,
  nitField: string,
  valueColumns: string[],
): Map<string, string> {
  const withValues = new Set<string>();
  for (const doc of data) {
    const raw = doc[nitField] ?? "";
    if (!truthy(raw)) continue;
    const nit = normalizeNit(raw);
    if (!nit || !nitToName.has(nit)) continue;
    for (const col of valueColumns) {
      const val = col in doc ? doc[col] : 0;
      if (!truthy(val)) continue;
      const d = Dec.parse(pyStr(val));
      // Decimal(str(val)) raises InvalidOperation (not caught in Python) for non-numeric text.
      if (d === null) throw new Error(`InvalidOperation: Decimal(${JSON.stringify(pyStr(val))})`);
      if (!d.isZero()) {
        withValues.add(nit);
        break;
      }
    }
  }
  const out = new Map<string, string>();
  for (const [nit, name] of nitToName) if (withValues.has(nit)) out.set(nit, name);
  return out;
}

// ---------------------------------------------------------------------------
// Consolidado (sheet_writers.py write_consolidado_sheet and its helpers)
// ---------------------------------------------------------------------------

/** One consolidado period: title null means a single untitled block. */
export interface ConsolidadoPeriod {
  title: string | null;
  start: PyDate | null;
  end: PyDate | null;
  complete: boolean;
}

/** A dynamic section definition (generator.py dynamic_sections entry). */
export interface ConsolidadoDynamicSection {
  type?: string;
  group_by?: string;
  sheet?: string;
  title?: string;
  value_column?: string;
  aggregation?: string;
  data?: Doc[];
}

interface ConsolidadoSection {
  type: string;
  title: string;
  style: string;
  table?: string;
  value_column?: string;
  data?: Doc[];
}

/** (row, concept, value, is_formula, style, is_title, is_header, is_highlight, col_offset) */
type ConsolidadoItem = [number, string, CellValue | null, boolean, string, boolean, boolean, boolean, number];

const NAME_TO_CODE: Map<string, string> = new Map(Object.entries(TIPOS_IMPUESTOS).map(([k, v]) => [v, k]));

function dianCode(taxName: string): number {
  const code = NAME_TO_CODE.get(taxName) ?? "999";
  return /^\s*[+-]?\d+\s*$/.test(code) ? parseInt(code, 10) : 999;
}

const pySplit = (s: string): string[] => s.split(/\s+/).filter((p) => p.length > 0);

/** Python sorted() over str: code point order. */
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** _discover_consolidado_columns. */
export function discoverConsolidadoColumns(
  ingresosHeaders: string[] | null,
  egresosHeaders: string[] | null,
): { allColumns: string[]; taxTypeGroups: Map<string, string[]>; ingresosCols: Set<string>; egresosCols: Set<string> } {
  const taxPatterns = ["IVA", "INC", "ICA", "Exento", "Total"];
  const isTaxColumn = (col: string): boolean => {
    if (col === "Exento" || col === "Total") return true;
    return taxPatterns.some((p) => col.startsWith(p) || col.startsWith(`Base ${p}`));
  };
  const ingresosCols = new Set((ingresosHeaders ?? []).filter(isTaxColumn));
  const egresosCols = new Set((egresosHeaders ?? []).filter(isTaxColumn));
  const all = [...new Set([...ingresosCols, ...egresosCols])].sort(cmpStr);

  const groups = new Map<string, string[]>();
  const push = (k: string, col: string) => {
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(col);
  };
  for (const col of all) {
    if (col === "Exento" || col === "Total") push(col, col);
    else if (col.startsWith("Base ")) {
      const parts = pySplit(col.slice(5));
      if (parts.length) push(`Base ${parts[0]}`, col);
    } else {
      const parts = pySplit(col);
      if (parts.length) push(parts[0], col);
    }
  }

  const parseColumn = (col: string): [boolean, string, Dec] => {
    const isBase = col.startsWith("Base ");
    const namePart = isBase ? col.slice(5) : col;
    const parts = pySplit(namePart);
    if (parts.length >= 2) {
      const perc = Dec.parse(parts[1].replace(/%/g, "").trim()) ?? Dec.parse("-999")!;
      return [isBase, parts[0], perc];
    }
    return [isBase, namePart, Dec.parse("0")!];
  };

  // Python iterates a set here; ties between equal keys follow sorted order.
  const grouped: { tax: string; perc: Dec; slot: { tax: string | null; base: string | null } }[] = [];
  for (const col of all) {
    if (col === "Exento" || col === "Total") continue;
    const [isBase, taxName, perc] = parseColumn(col);
    let entry = grouped.find((g) => g.tax === taxName && g.perc.cmp(perc) === 0);
    if (!entry) {
      entry = { tax: taxName, perc, slot: { tax: null, base: null } };
      grouped.push(entry);
    }
    if (isBase) entry.slot.base = col;
    else entry.slot.tax = col;
  }
  grouped.sort((a, b) => dianCode(a.tax) - dianCode(b.tax) || b.perc.cmp(a.perc));

  const allColumns: string[] = [];
  for (const g of grouped) {
    if (g.slot.tax) allColumns.push(g.slot.tax);
    if (g.slot.base) allColumns.push(g.slot.base);
  }
  if (all.includes("Exento")) allColumns.push("Exento");
  if (all.includes("Total")) allColumns.push("Total");

  const position = new Map<string, number>();
  allColumns.forEach((c, i) => position.set(c, i));
  for (const [k, cols] of groups) {
    groups.set(k, [...cols].sort((a, b) => (position.get(a) ?? position.size) - (position.get(b) ?? position.size) || cmpStr(a, b)));
  }
  return { allColumns, taxTypeGroups: groups, ingresosCols, egresosCols };
}

/** _discover_retention_columns. */
export function discoverRetentionColumns(
  ingresosHeaders: string[] | null,
  egresosHeaders: string[] | null,
): { allRetColumns: string[]; ingresosRetCols: Set<string>; egresosRetCols: Set<string> } {
  const isRet = (col: string) => col.startsWith("Rete") || col.startsWith("Base Rete");
  const ingresosRetCols = new Set((ingresosHeaders ?? []).filter(isRet));
  const egresosRetCols = new Set((egresosHeaders ?? []).filter(isRet));
  const allRetColumns = [...new Set([...ingresosRetCols, ...egresosRetCols])].sort(cmpStr);
  return { allRetColumns, ingresosRetCols, egresosRetCols };
}

/** _format_date_for_sumifs for date objects. */
const sumifsDate = (d: PyDate | null): [string, string, string] | null => (d ? [String(d.year), String(d.month), String(d.day)] : null);

/** Python float(total) if total else 0, with 0 on ValueError/TypeError. */
function totalAsFloat(v: unknown): number {
  if (!truthy(v)) return 0;
  if (v instanceof Dec) return Number(v.toString());
  return pyFloat(v) ?? 0;
}

/** write_consolidado_sheet. */
export function writeConsolidadoSheet(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  ingresosData: Doc[],
  egresosData: Doc[],
  ingresosHeaders: string[] | null,
  egresosHeaders: string[] | null,
  dynamicSections: ConsolidadoDynamicSection[] | null = null,
  periods: ConsolidadoPeriod[] | null = null,
): void {
  const LEFT = 0;
  const RIGHT = 3;
  ws.setColumn(0, 0, 40);
  ws.setColumn(1, 1, 20);
  ws.setColumn(2, 2, 3);
  ws.setColumn(3, 3, 40);
  ws.setColumn(4, 4, 20);

  const periodList = periods ?? [{ title: null, start: null, end: null, complete: true }];

  const { allColumns, taxTypeGroups, ingresosCols, egresosCols } = discoverConsolidadoColumns(ingresosHeaders, egresosHeaders);
  const { allRetColumns, ingresosRetCols, egresosRetCols } = discoverRetentionColumns(ingresosHeaders, egresosHeaders);
  const ingresosOrdered = allColumns.filter((c) => ingresosCols.has(c));
  const egresosOrdered = allColumns.filter((c) => egresosCols.has(c));
  const egresosRetOrdered = allRetColumns.filter((c) => egresosRetCols.has(c));
  const practicadasOrdered = allRetColumns.filter((c) => ingresosRetCols.has(c) || egresosRetCols.has(c));

  const sections: ConsolidadoSection[] = [];
  const hasIngresos = ingresosData.length > 0 && ingresosOrdered.length > 0;
  const hasEgresos = egresosData.length > 0 && egresosOrdered.length > 0;
  if (hasIngresos) sections.push({ type: "income", title: SHEETS.income, style: "income" });
  if (hasEgresos) sections.push({ type: "expenses", title: SHEETS.expenses, style: "expenses" });
  if (hasIngresos || hasEgresos) sections.push({ type: "difference", title: "Diferencia", style: "difference" });
  if (practicadasOrdered.length) sections.push({ type: "rete_practicadas", title: "Rete Practicadas", style: "withholdings" });
  if (egresosRetOrdered.length) sections.push({ type: "rete_a_favor", title: "Rete a Favor", style: "withholdings" });
  for (const dyn of dynamicSections ?? []) {
    const source = dyn.sheet ?? "income";
    sections.push({
      type: dyn.type ?? "group_by_header",
      title: dyn.title ?? "Dynamic",
      style: source === "income" ? "income" : "expenses",
      table: TABLES[source] ?? TABLES.income,
      value_column: dyn.value_column ?? "Total",
      data: dyn.data ?? [],
    });
  }
  const leftCount = Math.floor((sections.length + 1) / 2);
  const leftSections = sections.slice(0, leftCount);
  const rightSections = sections.slice(leftCount);

  const leftContent: ConsolidadoItem[] = [];
  const rightContent: ConsolidadoItem[] = [];
  let ingresosRowMap = new Map<string, number>();
  let egresosRowMap = new Map<string, number>();

  const dateColumn = FIELDS.reception_date;
  const docTypeColumn = FIELDS.document_type;
  const SUPPORT_DOC_CRITERIA = "Documento Soporte*";

  const buildSection = (
    section: ConsolidadoSection,
    out: ConsolidadoItem[],
    startRow: number,
    colOffset: number,
    periodStart: PyDate | null,
    periodEnd: PyDate | null,
  ): [number, Map<string, number>] => {
    const style = section.style;
    const rowMap = new Map<string, number>();
    let row = startRow;
    const s = sumifsDate(periodStart);
    const e = sumifsDate(periodEnd);
    const hasDate = s !== null && e !== null;
    const dateRange = (table: string) =>
      `${table}[${dateColumn}],">="&DATE(${s![0]},${s![1]},${s![2]}),${table}[${dateColumn}],"<="&DATE(${e![0]},${e![1]},${e![2]})`;

    if (["income", "expenses", "rete_practicadas", "rete_a_favor"].includes(section.type)) {
      let tableName: string;
      let columns: string[];
      let available: Set<string>;
      if (section.type === "income") [tableName, columns, available] = [TABLES.income, ingresosOrdered, ingresosCols];
      else if (section.type === "expenses") [tableName, columns, available] = [TABLES.expenses, egresosOrdered, egresosCols];
      else if (section.type === "rete_practicadas") [tableName, columns, available] = [TABLES.income, practicadasOrdered, new Set([...ingresosRetCols, ...egresosRetCols])];
      else [tableName, columns, available] = [TABLES.expenses, egresosRetOrdered, egresosRetCols];

      out.push([row++, section.title, null, false, style, true, false, false, colOffset]);
      out.push([row++, "Concepto", "Valor", false, style, false, true, false, colOffset]);

      const sumifs = (table: string, col: string, extra = ""): string => {
        const criteria = ((hasDate ? dateRange(table) + "," : "") + extra).replace(/,+$/, "");
        return criteria ? `IFERROR(SUMIFS(${table}[${col}],${criteria}),0)` : `IFERROR(SUM(${table}[${col}]),0)`;
      };
      const supportCriteria = `${TABLES.expenses}[${docTypeColumn}],"${SUPPORT_DOC_CRITERIA}",`;

      for (const col of columns) {
        const highlight = col === "Total" || col === "Exento";
        if (available.has(col)) {
          let formula: string;
          if (section.type === "rete_practicadas") {
            const terms: string[] = [];
            if (ingresosRetCols.has(col)) terms.push(sumifs(TABLES.income, col));
            if (egresosRetCols.has(col)) terms.push(sumifs(TABLES.expenses, col, supportCriteria));
            formula = "=" + terms.join("+");
          } else if (section.type === "rete_a_favor") {
            formula = `=${sumifs(TABLES.expenses, col)}-${sumifs(TABLES.expenses, col, supportCriteria)}`;
          } else if (hasDate) {
            formula = `=IFERROR(SUMIFS(${tableName}[${col}],${dateRange(tableName)}),0)`;
          } else {
            formula = `=IFERROR(SUM(${tableName}[${col}]),0)`;
          }
          out.push([row, col, formula, true, style, false, false, highlight, colOffset]);
        } else {
          out.push([row, col, 0, false, style, false, false, highlight, colOffset]);
        }
        rowMap.set(col, row);
        row++;
      }
      row++;
    } else if (section.type === "difference") {
      out.push([row++, "Diferencia (Ingresos - Egresos)", null, false, "difference", true, false, false, colOffset]);
      out.push([row++, "Concepto", "Valor", false, "difference", false, true, false, colOffset]);
      const special = ["Exento", "Total"];
      const allTypes = [...taxTypeGroups.keys()];
      const baseTypes = allTypes.filter((t) => t.startsWith("Base ") && !special.includes(t));
      const taxTypes = allTypes.filter((t) => !t.startsWith("Base ") && !special.includes(t));
      const sortedTypes: string[] = [];
      for (const tax of [...taxTypes].sort((a, b) => dianCode(a) - dianCode(b))) {
        sortedTypes.push(tax);
        if (baseTypes.includes(`Base ${tax}`)) sortedTypes.push(`Base ${tax}`);
      }
      for (const base of [...baseTypes].sort((a, b) => dianCode(a.slice(5)) - dianCode(b.slice(5)))) {
        if (!sortedTypes.includes(base)) sortedTypes.push(base);
      }
      sortedTypes.push(...special.filter((t) => taxTypeGroups.has(t)));
      const letter = getColumnLetter(LEFT + 2);
      for (const taxType of sortedTypes) {
        const columns = taxTypeGroups.get(taxType) ?? [];
        if (!columns.length) continue;
        const ing: string[] = [];
        const egr: string[] = [];
        for (const col of columns) {
          if (ingresosRowMap.has(col)) ing.push(`${letter}${ingresosRowMap.get(col)! + 1}`);
          if (egresosRowMap.has(col)) egr.push(`${letter}${egresosRowMap.get(col)! + 1}`);
        }
        if (!ing.length && !egr.length) continue;
        let formula: string;
        if (ing.length && egr.length) formula = `=(${ing.join("+")})-(${egr.join("+")})`;
        else if (ing.length) formula = `=${ing.join("+")}`;
        else formula = `=-(${egr.join("+")})`;
        out.push([row++, taxType, formula, true, "difference", false, false, special.includes(taxType), colOffset]);
      }
      row++;
    } else if (section.type === "group_by_header") {
      const tableName = section.table ?? TABLES.income;
      const valueColumn = section.value_column ?? "Total";
      const municipalityColumn = FIELDS.municipality;
      const totals = new Map<string, number>();
      for (const doc of section.data ?? []) {
        const municipio = get(doc, "Municipio", get(doc, "Ciudad", ""));
        if (truthy(municipio) && municipio !== DEFAULT_TEXT) {
          const key = pyStr(municipio);
          totals.set(key, (totals.get(key) ?? 0) + totalAsFloat(get(doc, "Total", 0)));
        }
      }
      if (totals.size) {
        const sorted = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)!);
        out.push([row++, section.title, null, false, style, true, false, false, colOffset]);
        out.push([row++, "Municipio", "Total", false, style, false, true, false, colOffset]);
        for (const m of sorted) {
          const formula = hasDate
            ? `=IFERROR(SUMIFS(${tableName}[${valueColumn}],${tableName}[${municipalityColumn}],"${m}",${dateRange(tableName)}),0)`
            : `=IFERROR(SUMIFS(${tableName}[${valueColumn}],${tableName}[${municipalityColumn}],"${m}"),0)`;
          out.push([row++, m, formula, true, style, false, false, false, colOffset]);
        }
        const totalFormula = hasDate
          ? `=IFERROR(SUMIFS(${tableName}[${valueColumn}],${dateRange(tableName)}),0)`
          : `=IFERROR(SUM(${tableName}[${valueColumn}]),0)`;
        out.push([row++, "Total", totalFormula, true, style, false, false, true, colOffset]);
        row++;
      }
    }
    return [row, rowMap];
  };

  let globalRow = 0;
  periodList.forEach((period, idx) => {
    if (period.title) {
      leftContent.push([globalRow, period.title, null, false, "period_title", true, false, false, LEFT]);
      globalRow += 2;
    }
    ingresosRowMap = new Map();
    egresosRowMap = new Map();
    let leftRow = globalRow;
    for (const section of leftSections) {
      const [r, map] = buildSection(section, leftContent, leftRow, LEFT, period.start, period.end);
      leftRow = r;
      if (section.type === "income") ingresosRowMap = map;
      else if (section.type === "expenses") egresosRowMap = map;
    }
    let rightRow = globalRow;
    for (const section of rightSections) {
      const [r, map] = buildSection(section, rightContent, rightRow, RIGHT, period.start, period.end);
      rightRow = r;
      if (section.type === "income") ingresosRowMap = map;
      else if (section.type === "expenses") egresosRowMap = map;
    }
    globalRow = Math.max(leftRow, rightRow);
    if (idx < periodList.length - 1) globalRow += 2;
  });

  const byRow = (items: ConsolidadoItem[]) => {
    const m = new Map<number, ConsolidadoItem[]>();
    for (const it of items) {
      if (!m.has(it[0])) m.set(it[0], []);
      m.get(it[0])!.push(it);
    }
    return m;
  };
  const leftByRow = byRow(leftContent);
  const rightByRow = byRow(rightContent);
  for (let r = 0; r < globalRow; r++) {
    for (const it of leftByRow.get(r) ?? []) writeConsolidadoCell(writer, ws, r, ...restOf(it));
    for (const it of rightByRow.get(r) ?? []) writeConsolidadoCell(writer, ws, r, ...restOf(it));
  }
}

const restOf = (it: ConsolidadoItem): [number, string, CellValue | null, boolean, string, boolean, boolean, boolean] =>
  [it[8], it[1], it[2], it[3], it[4], it[5], it[6], it[7]];

/** _write_consolidado_cell. */
function writeConsolidadoCell(
  writer: StreamingExcelWriter,
  ws: SpecWorksheet,
  row: number,
  colOffset: number,
  concept: string,
  value: CellValue | null,
  isFormula: boolean,
  style: string,
  isTitle: boolean,
  isHeader: boolean,
  isHighlight: boolean,
): void {
  const valueCol = colOffset + 1;
  const fmt = (name: string) => writer.getFormat(`consolidado_${name}`);
  if (style === "period_title" && isTitle) {
    ws.mergeRange(row, 0, row, 4, concept, fmt("period_title"));
    return;
  }
  if (isTitle) {
    ws.mergeRange(row, colOffset, row, valueCol, concept, fmt(`${style}_title`));
  } else if (isHeader) {
    const f = fmt(`${style}_header`);
    ws.write(row, colOffset, concept, f);
    ws.write(row, valueCol, value, f);
  } else {
    const [cf, vf] = isHighlight
      ? [fmt(`${style}_highlight`), fmt(`${style}_value_highlight`)]
      : row % 2 === 1
        ? [fmt(`${style}_row_odd`), fmt(`${style}_value_odd`)]
        : [fmt(`${style}_row_even`), fmt(`${style}_value_even`)];
    ws.write(row, colOffset, concept, cf);
    if (isFormula) {
      ws.write(row, valueCol, 0, vf);
      writer.addLateFormula(ws, row, valueCol, value as string);
    } else {
      ws.write(row, valueCol, value ?? 0, vf);
    }
  }
}
