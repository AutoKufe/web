// Port of core/excel_engine/excel/writer.py (StreamingExcelWriter: rows, deferred tables, Exo sheets).
import { DATE_COLUMNS } from "../config/constants";
import { buildColumnToSectionMap, getSectionSpans } from "./sectionStyles";
import { PyDate, type CellValue, type SpecFormat, SpecWorkbook, type SpecWorksheet } from "./spec";
import { XlsxWriterStyleRegistry } from "./styles";
import type { ZebraInfo } from "./coloring";
import { findValueInDocument, isMonetaryColumn } from "./processor/data";
import { parseDateValue } from "../utils/textUtils";
import { type Doc, formatThousands2, isNumber, pyFloat, pyFloatRepr, pyLen, pyStr, truthy } from "../utils/py";
import { widthText } from "../utils/pyValues";

export type ColType = "tax_formula" | "ret_formula" | "difference" | "cufe_cude" | "direct";

export interface ColumnInfo {
  idx: number;
  header: string;
  section: string;
  isMonetary: boolean;
  isAiu: boolean;
  isDate: boolean;
  colType: ColType;
  sourceKey: string | null;
  sourceCol: number | null;
}

interface DeferredTable {
  ws: SpecWorksheet;
  name: string;
  firstRow: number;
  lastRow: number;
  nCols: number;
  headers: string[];
  colOffset: number;
}

export interface ExogenaConfig {
  sheetName: string;
  sourceSheet: string;
  tableName: string;
  nitColumn: string;
  taxColumns: string[];
  nitToName: Map<string, string>;
}

/** openpyxl get_column_letter (1-based). */
export function getColumnLetter(col: number): string {
  let s = "";
  let n = col;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** xlsxwriter xl_col_to_name (0-based). */
export function xlColToName(col: number): string {
  return getColumnLetter(col + 1);
}

const int = (x: number) => Math.trunc(x);

export class StreamingExcelWriter {
  readonly workbook: SpecWorkbook;
  readonly registry: XlsxWriterStyleRegistry;
  private deferredTables: DeferredTable[] = [];
  private exogenaConfigs: ExogenaConfig[] = [];
  private lateFormulas: [SpecWorksheet, number, number, string][] = [];

  constructor() {
    this.workbook = new SpecWorkbook("dd/mm/yyyy");
    this.registry = new XlsxWriterStyleRegistry(this.workbook);
  }

  addSheet(name: string): SpecWorksheet {
    return this.workbook.addWorksheet(name);
  }

  getFormat(name: string): SpecFormat | undefined {
    return this.registry.getFormat(name);
  }

  setColumnWidths(ws: SpecWorksheet, headers: string[], data: Doc[], colOffset = 0, defaultWidth = 15): void {
    const maxContent = new Map<string, number>();
    for (const doc of data) {
      for (const h of headers) {
        const v = Object.prototype.hasOwnProperty.call(doc, h) ? doc[h] : "";
        if (v === null || v === undefined) continue;
        const len = pyLen(widthText(doc, h, v));
        maxContent.set(h, Math.max(maxContent.get(h) ?? 0, len));
      }
    }
    headers.forEach((header, colIdx) => {
      let width = defaultWidth;
      const has = maxContent.has(header);
      const maxc = maxContent.get(header) ?? 0;
      if (header.includes("CUFE") || header.includes("CUDE")) {
        width = 20;
      } else if (header.includes("Nombre Emisor") || header.includes("Nombre Receptor")) {
        width = has ? Math.min(int(0.81 * maxc + 4), 40) : 30;
      } else if (isMonetaryColumn(header)) {
        const hw = int(0.81 * pyLen(header) + 4) + 4;
        width = has ? Math.max(hw, int(0.81 * maxc + 4), 15) : Math.max(hw, 18);
      } else {
        const hw = int(0.81 * pyLen(header) + 4);
        if (has && maxc > 0) {
          const cw = int(0.81 * maxc + 4);
          width = hw >= cw ? Math.max(hw + 4, 15) : Math.max(cw, 15);
        } else width = Math.max(hw + 4, 15);
      }
      width = Math.min(width, 50);
      ws.setColumn(colIdx + colOffset, colIdx + colOffset, width);
    });
  }

  writeSectionHeaders(ws: SpecWorksheet, headers: string[], sheetType: string, colOffset = 0): void {
    for (const [section, start, end] of getSectionSpans(headers, sheetType)) {
      const s0 = start - 1 + colOffset;
      const e0 = end - 1 + colOffset;
      const fmt = this.registry.getHeaderFormat(section, true);
      const display = section.replace(/_/g, " ");
      if (e0 > s0) ws.mergeRange(0, s0, 0, e0, display, fmt);
      else ws.write(0, s0, display, fmt);
    }
  }

  writeColumnHeaders(ws: SpecWorksheet, headers: string[], sheetType: string, colOffset = 0): void {
    const map = buildColumnToSectionMap(headers, sheetType);
    headers.forEach((h, i) => {
      const section = map.get(h) ?? "METADATA";
      ws.write(1, colOffset + i, h, this.registry.getHeaderFormat(section, false));
    });
  }

  precomputeColumnInfo(
    headers: string[],
    taxFormulas: Map<string, string>,
    retFormulas: Map<string, string>,
    aiuIndices: Set<number>,
    sheetType: string,
  ): ColumnInfo[] {
    const map = buildColumnToSectionMap(headers, sheetType);
    const headerMap = new Map<string, number>();
    headers.forEach((h, i) => headerMap.set(h, i + 1));
    return headers.map((header, idx) => {
      let colType: ColType = "direct";
      let sourceKey: string | null = null;
      let sourceCol: number | null = null;
      if (taxFormulas.has(header)) {
        colType = "tax_formula";
        sourceKey = taxFormulas.get(header)!;
        sourceCol = headerMap.get(sourceKey) ?? null;
      } else if (retFormulas.has(header)) {
        colType = "ret_formula";
        sourceKey = retFormulas.get(header)!;
        sourceCol = headerMap.get(sourceKey) ?? null;
      } else if (header === "Diferencia") colType = "difference";
      else if (header === "CUFE/CUDE") colType = "cufe_cude";
      return {
        idx,
        header,
        section: map.get(header) ?? "METADATA",
        isMonetary: isMonetaryColumn(header),
        isAiu: aiuIndices.has(idx + 1),
        isDate: DATE_COLUMNS.has(header),
        colType,
        sourceKey,
        sourceCol,
      };
    });
  }

  /** "={src}{row}/{rate}" so a base left empty follows its tax column. */
  createBaseFormula(originalKey: string, sourceCol: number, rowIdx: number): [string | number, boolean] {
    const tokens = originalKey.split(/\s+/).filter((t) => t.includes("%"));
    if (tokens.length === 0) return [0, false];
    const p = pyFloat(tokens[tokens.length - 1].replace("%", ""));
    if (p === null || !(p > 0)) return [0, false];
    return [`=${xlColToName(sourceCol - 1)}${rowIdx + 1}/${pyFloatRepr(p / 100, true)}`, true];
  }

  writeDataRowOptimized(
    ws: SpecWorksheet,
    rowIdx: number,
    doc: Doc,
    colInfo: ColumnInfo[],
    rowColor: string | null = null,
    hasAlert: string | null = null,
    isNoteRow = false,
    colOffset = 0,
    zebraInfo: Map<string, ZebraInfo> | null = null,
    alertRowMap: Map<string, number> | null = null,
    alertSource = "invoice",
  ): void {
    const docId = (doc["CUFE/CUDE"] ?? "") as string;
    let isOdd: boolean;
    const z = zebraInfo ? zebraInfo.get(String(docId)) : undefined;
    if (z) isOdd = z.useZebra ? z.zebraPosition % 2 === 1 : false;
    else isOdd = rowIdx % 2 === 1;
    if (!hasAlert && (doc["Alerta"] === "SOBRA" || doc["Alerta"] === "FALTA")) hasAlert = doc["Alerta"] as string;
    const rt = isOdd ? "odd" : "even";

    for (const info of colInfo) {
      const col = info.idx + colOffset;
      let value: unknown;
      let isFormula = false;
      if (info.colType === "tax_formula" || info.colType === "ret_formula") {
        const v = findValueInDocument(doc, info.header);
        if (v !== null && v !== undefined && v !== 0 && v !== false) value = v;
        else if (info.sourceCol) {
          const [f, ok] = this.createBaseFormula(info.sourceKey!, info.sourceCol, rowIdx);
          value = f;
          isFormula = ok;
        } else value = 0;
      } else if (info.colType === "difference") {
        value = truthy(doc["Diferencia"]) ? pyFloat(doc["Diferencia"]) ?? 0 : 0.0;
      } else if (info.colType === "cufe_cude") {
        value = docId;
      } else {
        value = findValueInDocument(doc, info.header);
        if (value === null || value === undefined) value = info.isMonetary ? 0 : "";
      }
      if (info.isDate && truthy(value)) {
        const parsed = value instanceof PyDate ? value : parseDateValue(pyStr(value));
        value = parsed ?? pyStr(value);
      } else if (info.isMonetary && typeof value === "string" && value) {
        // Python float() fails on a "=X5/0.19" formula string, so such a cell ends as 0.
        value = pyFloat(value.replace(/,/g, "")) ?? 0;
      } else if (!isFormula && !isNumber(value) && !(value instanceof PyDate)) {
        value = pyStr(value);
      }

      const numeric = typeof value === "number";
      const isHighlight = this.registry.has(`highlight_${info.section}`) && numeric && value !== 0;
      const isCurrency = info.isMonetary && (numeric || isFormula);
      const isDateFmt = info.isDate && value instanceof PyDate;
      const fmt = this.registry.getRowFormat(
        info.section, isOdd, isCurrency, hasAlert, isHighlight, info.isAiu, isNoteRow, rowColor, isDateFmt, alertSource,
      );

      if (isFormula && typeof value === "string") {
        ws.writeFormula(rowIdx, col, value as string, fmt);
      } else if (info.colType === "cufe_cude" && docId) {
        let linkFmt: SpecFormat | undefined;
        if (hasAlert) {
          linkFmt =
            alertSource === "system"
              ? this.registry.getFormat(`hyperlink_warning_${rt}`)
              : this.registry.getFormat(`hyperlink_alert_${hasAlert}_${rt}`);
          linkFmt = linkFmt ?? this.registry.getFormat(`hyperlink_${rt}`);
        } else {
          linkFmt = this.registry.getFormat(`hyperlink_${rt}`) ?? this.registry.getFormat("hyperlink");
        }
        ws.writeUrl(rowIdx, col, `https://app.autokufe.com/pdf/${docId}`, linkFmt, String(docId));
      } else if (info.colType === "difference" && hasAlert && docId && alertRowMap && alertRowMap.size > 0 && alertRowMap.has(String(docId))) {
        const target = alertRowMap.get(String(docId))!;
        const dfmt = this.registry.getFormat(`hyperlink_diferencia_${hasAlert}_${rt}`) ?? fmt;
        ws.writeUrl(rowIdx, col, `internal:'Alertas'!A${target}`, dfmt, `$ ${formatThousands2(value as number)}`);
      } else {
        ws.write(rowIdx, col, value as CellValue, fmt);
      }
    }
  }

  /** write_data_row: one data row with per-cell styling (the payroll sheets' path; no zebra, no alert links). */
  writeDataRow(
    ws: SpecWorksheet,
    rowIdx: number,
    doc: Doc,
    headers: string[],
    columnToSection: Map<string, string>,
    aiuIndices: Set<number>,
    taxBaseFormulas: Map<string, string>,
    retBaseFormulas: Map<string, string>,
    headerMap: Map<string, number>,
    rowColor: string | null = null,
    hasAlert: string | null = null,
    alertSource = "invoice",
    isNoteRow = false,
  ): void {
    const isOdd = rowIdx % 2 === 1;
    const docId = "CUFE/CUDE" in doc ? doc["CUFE/CUDE"] : "";
    headers.forEach((header, colIdx) => {
      const section = columnToSection.get(header) ?? "METADATA";
      const monetary = isMonetaryColumn(header);
      let value: unknown = null;
      let isFormula = false;
      const formulas = taxBaseFormulas.has(header) ? taxBaseFormulas : retBaseFormulas.has(header) ? retBaseFormulas : null;
      if (formulas) {
        const xml = findValueInDocument(doc, header);
        if (xml !== null && xml !== undefined && xml !== 0 && xml !== false) value = xml;
        else {
          const key = formulas.get(header)!;
          const src = headerMap.get(key);
          if (src !== undefined) [value, isFormula] = this.createBaseFormula(key, src, rowIdx);
          else value = 0;
        }
      } else {
        value = findValueInDocument(doc, header);
        if (value === null || value === undefined) value = monetary ? 0 : "";
      }

      if (DATE_COLUMNS.has(header) && truthy(value)) {
        value = parseDateValue(pyStr(value)) ?? pyStr(value);
      } else if (monetary && typeof value === "string" && value) {
        value = pyFloat(value.replace(/,/g, "")) ?? 0;
      } else if (!isFormula && !isNumber(value)) {
        value = value === null || value === undefined ? "" : pyStr(value);
      }
      if (header === "Diferencia") value = truthy(doc["Diferencia"]) ? pyFloat(doc["Diferencia"]) ?? 0 : 0.0;

      const isHighlight = this.registry.has(`highlight_${section}`) && isNumber(value) && Number(value) !== 0;
      const isCurrency = monetary && (isNumber(value) || isFormula);
      const isDate = DATE_COLUMNS.has(header) && value instanceof PyDate;
      const fmt = this.registry.getRowFormat(
        section, isOdd, isCurrency, hasAlert, isHighlight, aiuIndices.has(colIdx + 1), isNoteRow, rowColor, isDate, alertSource,
      );

      if (isFormula && typeof value === "string") {
        ws.writeFormula(rowIdx, colIdx, value, fmt);
      } else if (header === "CUFE/CUDE" && truthy(docId)) {
        const rt = isOdd ? "odd" : "even";
        let linkFmt: SpecFormat | undefined;
        if (hasAlert) {
          linkFmt =
            alertSource === "system"
              ? this.registry.getFormat(`hyperlink_warning_${rt}`)
              : this.registry.getFormat(`hyperlink_alert_${hasAlert}_${rt}`);
          linkFmt = linkFmt ?? this.registry.getFormat(`hyperlink_${rt}`);
        } else {
          linkFmt = this.registry.getFormat(`hyperlink_${rt}`) ?? this.registry.getFormat("hyperlink");
        }
        ws.writeUrl(rowIdx, colIdx, `https://app.autokufe.com/pdf/${pyStr(docId)}`, linkFmt, pyStr(docId));
      } else {
        ws.write(rowIdx, colIdx, value as CellValue, fmt);
      }
    });
  }

  addTable(ws: SpecWorksheet, name: string, firstRow: number, lastRow: number, nCols: number, headers: string[], colOffset = 0): void {
    if (lastRow > firstRow) this.deferredTables.push({ ws, name, firstRow, lastRow, nCols, headers, colOffset });
  }

  addExogenaConfig(config: ExogenaConfig): void {
    this.exogenaConfigs.push(config);
  }

  addLateFormula(ws: SpecWorksheet, row: number, col: number, formula: string): void {
    this.lateFormulas.push([ws, row, col, formula]);
  }

  applyDeferred(): void {
    for (const t of this.deferredTables) {
      t.ws.table(t.firstRow, t.colOffset, t.lastRow, t.colOffset + t.nCols - 1, t.name);
    }
    for (const cfg of this.exogenaConfigs) this.createExogenaSheet(cfg);
    for (const [ws, r, c, f] of this.lateFormulas) ws.setFormulaLate(r, c, f);
  }

  private createExogenaSheet(cfg: ExogenaConfig): void {
    const wb = this.workbook;
    if (cfg.nitToName.size === 0) return;
    const source = wb.getWorksheet(cfg.sourceSheet);
    if (!source) return;
    if (!source.tables.includes(cfg.tableName)) {
      const maxRow = source.maxRow();
      const maxCol = source.maxCol();
      if (maxRow > 0 && maxCol >= 0) source.table(0, 0, maxRow, maxCol, cfg.tableName);
    }
    if (wb.getWorksheet(cfg.sheetName)) wb.removeWorksheet(cfg.sheetName);
    const names = wb.sheetnames;
    const baseExo: Record<string, string> = { "Exo-Rete Practicadas": "Exo-Ingresos", "Exo-Rete a Favor": "Exo-Egresos" };
    let idx: number;
    const base = baseExo[cfg.sheetName];
    if (base && names.includes(base)) idx = names.indexOf(base) + 1;
    else idx = names.indexOf(cfg.sourceSheet) + 1;
    const ws = wb.insertWorksheet(cfg.sheetName, idx);

    const headerFmt = wb.addFormat({ bg_color: "#4472C4", pattern: 1, bold: true, font_color: "#FFFFFF", align: "center", border: 1 });
    const textFmt = wb.addFormat({ border: 1 });
    const moneyFmt = wb.addFormat({ border: 1, num_format: "$ #,##0.00" });
    const totalLabel = wb.addFormat({ bg_color: "#FFC000", pattern: 1, bold: true, border: 1 });
    const totalBlank = wb.addFormat({ bg_color: "#FFC000", pattern: 1, border: 1 });
    const totalMoney = wb.addFormat({ bg_color: "#FFC000", pattern: 1, bold: true, border: 1, num_format: "$ #,##0.00" });

    const headers = ["NIT", "Nombre", ...cfg.taxColumns, "Total"];
    headers.forEach((h, c) => ws.put(0, c, h, headerFmt));
    ws.setColumnRaw(0, 15);
    ws.setColumnRaw(1, 40);
    for (let c = 2; c < headers.length; c++) ws.setColumnRaw(c, 18);

    const nits = [...cfg.nitToName.keys()];
    const keyed = nits.map((n) => [/^\d+$/.test(n) ? [0, BigInt(n)] : [1, n], n] as const);
    keyed.sort((a, b) => {
      const [ka, kb] = [a[0], b[0]];
      if (ka[0] !== kb[0]) return (ka[0] as number) - (kb[0] as number);
      const x = ka[1] as bigint | string;
      const y = kb[1] as bigint | string;
      return x < y ? -1 : x > y ? 1 : 0;
    });
    const t = cfg.tableName;
    let r = 1;
    for (const [, nit] of keyed) {
      ws.put(r, 0, nit, textFmt);
      ws.put(r, 1, cfg.nitToName.get(nit) ?? "", textFmt);
      cfg.taxColumns.forEach((col, j) => {
        ws.put(r, 2 + j, `=SUMIFS(${t}[${col}],${t}[${cfg.nitColumn}],A${r + 1})`, moneyFmt);
      });
      ws.put(r, 2 + cfg.taxColumns.length, `=SUMIFS(${t}[Total],${t}[${cfg.nitColumn}],A${r + 1})`, moneyFmt);
      r++;
    }
    const totalExcelRow = r + 1;
    ws.put(r, 0, "Total general", totalLabel);
    ws.put(r, 1, "", totalBlank);
    for (let c = 2; c < headers.length; c++) {
      const L = getColumnLetter(c + 1);
      ws.put(r, c, `=SUBTOTAL(109,${L}2:${L}${totalExcelRow - 1})`, totalMoney);
    }
    ws.freezePanes(1, 0);
  }
}
