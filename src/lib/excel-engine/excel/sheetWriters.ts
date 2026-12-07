// Port of core/excel_engine/excel/sheet_writers.py (generic, voided-txn and Exógena NIT helpers).
import { ALERT_COLOR, ALERT_LEGEND, WARNING_COLOR } from "./colors";
import { type AlertState, precomputeSpecialZebraInfo } from "./coloring";
import type { SpecFormat, SpecWorksheet } from "./spec";
import { StreamingExcelWriter } from "./writer";
import { Dec } from "../utils/pyDecimal";
import { type Doc, pyStr, truthy } from "../utils/py";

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
