/**
 * Paints a workbook spec (Core excel_engine/excel/spec.py, version 1) into an
 * .xlsx with ExcelJS. Mirrors Core's spec_painter.py: per sheet, tables, then
 * merges, then cells, so a cell's own value and format win.
 *
 * The output is checked against Core's xlsxwriter painting of the same spec
 * cell by cell and style by style (values, number formats, fonts, fills,
 * borders, alignment, widths, heights, merges, tables, links, validations,
 * autofilter, freeze panes).
 */

import type ExcelJSType from "exceljs";

type Cell = [number, number, string, unknown, number | null];

export interface SpecSheet {
  name: string;
  cols: [number, number, number][];
  rows: [number, number][];
  cells: Cell[];
  links: [number, number, string, string | null, string | null][];
  merges: [number, number, number, number][];
  tables: [number, number, number, number, string, string][];
  cond: [number, number, number, number, Record<string, unknown>][];
  validations: [number, number, number, number, Record<string, unknown>][];
  autofilter: [number, number, number, number] | null;
  freeze: [number, number] | null;
}

export interface WorkbookSpec {
  v: number;
  default_date_format: string;
  formats: Record<string, unknown>[];
  sheets: SpecSheet[];
}

type Style = Partial<ExcelJSType.Style>;

const BORDER_STYLES: Record<number, ExcelJSType.BorderStyle> = {
  1: "thin",
  2: "medium",
  3: "dashed",
  4: "dotted",
  5: "thick",
  6: "double",
  7: "hair",
};

const H_ALIGN: Record<string, ExcelJSType.Alignment["horizontal"]> = {
  left: "left",
  center: "center",
  right: "right",
  fill: "fill",
  justify: "justify",
  center_across: "centerContinuous",
  distributed: "distributed",
};

const V_ALIGN: Record<string, ExcelJSType.Alignment["vertical"]> = {
  top: "top",
  vcenter: "middle",
  vjustify: "justify",
  bottom: "bottom",
  vdistributed: "distributed",
};

function argb(hex: unknown): string {
  return "FF" + String(hex).replace("#", "").toUpperCase();
}

/** xlsxwriter format properties -> ExcelJS style. Unknown keys throw. */
export function toStyle(props: Record<string, unknown>): Style {
  const style: Style = {};
  const font: Partial<ExcelJSType.Font> = {};
  const alignment: Partial<ExcelJSType.Alignment> = {};
  let border: number | undefined;
  let borderColor: string | undefined;

  for (const [key, value] of Object.entries(props)) {
    switch (key) {
      case "bold":
        if (value) font.bold = true;
        break;
      case "italic":
        if (value) font.italic = true;
        break;
      case "font_color":
        font.color = { argb: argb(value) };
        break;
      case "font_size":
        font.size = Number(value);
        break;
      case "font_name":
        font.name = String(value);
        break;
      case "underline":
        if (value) font.underline = Number(value) === 2 ? "double" : "single";
        break;
      case "bg_color":
        style.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(value) } };
        break;
      case "pattern":
        if (Number(value) !== 1) throw new Error(`unsupported pattern ${value}`);
        break;
      case "border":
        border = Number(value);
        break;
      case "border_color":
        borderColor = argb(value);
        break;
      case "align":
        alignment.horizontal = H_ALIGN[String(value)];
        break;
      case "valign":
        alignment.vertical = V_ALIGN[String(value)];
        break;
      case "text_wrap":
        if (value) alignment.wrapText = true;
        break;
      case "num_format":
        style.numFmt = String(value);
        break;
      default:
        throw new Error(`unsupported format property ${key}`);
    }
  }

  if (Object.keys(font).length) style.font = font;
  if (Object.keys(alignment).length) style.alignment = alignment;
  if (border) {
    const side: Partial<ExcelJSType.Border> = { style: BORDER_STYLES[border] };
    if (borderColor) side.color = { argb: borderColor };
    style.border = { top: side, left: side, bottom: side, right: side };
  }
  return style;
}

/** ISO text from the spec -> Date whose UTC fields are the wall-clock value (ExcelJS writes UTC). */
function parseSpecDate(text: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?$/.exec(text);
  if (!m) throw new Error(`unsupported date ${text}`);
  const ms = m[7] ? Math.round(Number(`0.${m[7]}`) * 1000) : 0;
  return new Date(
    Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), ms),
  );
}

function cellValue(kind: string, value: unknown): ExcelJSType.CellValue {
  switch (kind) {
    case "s":
      return String(value);
    case "n":
      // xlsxwriter stores numbers with 16 significant digits ("%.16G").
      return Number(Number(value).toPrecision(16));
    case "f": {
      const text = String(value);
      return { formula: text.startsWith("=") ? text.slice(1) : text } as ExcelJSType.CellFormulaValue;
    }
    case "d":
      return parseSpecDate(String(value));
    case "b":
      return Boolean(value);
    default:
      return null;
  }
}

function listFormula(source: unknown): string {
  if (Array.isArray(source)) return `"${source.join(",")}"`;
  return String(source).replace(/^=/, "");
}

export async function paintSpec(
  ExcelJS: typeof ExcelJSType,
  spec: WorkbookSpec,
): Promise<ArrayBuffer> {
  if (spec.v !== 1) throw new Error(`unsupported spec version ${spec.v}`);
  const wb = new ExcelJS.Workbook();
  const styles = spec.formats.map(toStyle);
  const dateStyle: Style = { numFmt: spec.default_date_format };

  for (const sheet of spec.sheets) {
    const ws = wb.addWorksheet(sheet.name);

    for (const [first, last, raw] of sheet.cols) {
      // ExcelJS omits a column whose width equals its default (9); the
      // offset keeps it written, below the 6 decimals Excel shows.
      const width = raw === 9 ? 9 + 1e-9 : raw;
      for (let c = first; c <= last; c++) ws.getColumn(c + 1).width = width;
    }
    for (const [row, height] of sheet.rows) ws.getRow(row + 1).height = height;

    const index = new Map<string, Cell>();
    for (const cell of sheet.cells) index.set(`${cell[0]},${cell[1]}`, cell);

    for (const [r1, c1, r2, c2, name, style] of sheet.tables) {
      const columns: ExcelJSType.TableColumnProperties[] = [];
      for (let c = c1; c <= c2; c++) {
        const header = index.get(`${r1},${c}`);
        columns.push({ name: header ? String(header[3]) : "None", filterButton: true });
      }
      const rows: ExcelJSType.CellValue[][] = [];
      for (let r = r1 + 1; r <= r2; r++) {
        const row: ExcelJSType.CellValue[] = [];
        for (let c = c1; c <= c2; c++) {
          const cell = index.get(`${r},${c}`);
          row.push(cell ? cellValue(cell[2], cell[3]) : null);
        }
        rows.push(row);
      }
      ws.addTable({
        name,
        ref: ws.getCell(r1 + 1, c1 + 1).address,
        headerRow: true,
        style: { theme: style as ExcelJSType.TableStyleProperties["theme"], showRowStripes: true },
        columns,
        rows,
      });
    }

    // ExcelJS routes a write to any cell of a merged range to its first cell,
    // so the other cells of the range only take their style.
    const merged = new Set<string>();
    for (const [r1, c1, r2, c2] of sheet.merges) {
      ws.mergeCells(r1 + 1, c1 + 1, r2 + 1, c2 + 1);
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) merged.add(`${r},${c}`);
      }
    }

    for (const [row, col, kind, value, fmtId] of sheet.cells) {
      const cell = ws.getCell(row + 1, col + 1);
      if (!merged.has(`${row},${col}`)) cell.value = cellValue(kind, value);
      const style = fmtId !== null ? styles[fmtId] : kind === "d" ? dateStyle : undefined;
      if (style) {
        cell.style = kind === "d" && !style.numFmt ? { ...style, numFmt: dateStyle.numFmt } : style;
      }
    }

    for (const [row, col, url, text, tip] of sheet.links) {
      const cell = ws.getCell(row + 1, col + 1);
      const target = url.startsWith("internal:") ? `#${url.slice("internal:".length)}` : url;
      const value: ExcelJSType.CellHyperlinkValue = {
        text: text ?? url,
        hyperlink: target,
      };
      if (tip) value.tooltip = tip;
      cell.value = value;
    }

    if (sheet.cond.length) throw new Error(`conditional formats not supported (${sheet.name})`);

    for (const [r1, c1, r2, c2, options] of sheet.validations) {
      if (options.validate !== "list") throw new Error(`unsupported validation ${options.validate}`);
      const range = `${ws.getCell(r1 + 1, c1 + 1).address}:${ws.getCell(r2 + 1, c2 + 1).address}`;
      const validation: ExcelJSType.DataValidation = {
        type: "list",
        allowBlank: options.ignore_blank !== false,
        formulae: [listFormula(options.source)],
        showErrorMessage: options.show_error !== false,
        showInputMessage: options.show_input !== false,
      };
      if (options.error_title) validation.errorTitle = String(options.error_title);
      if (options.error_message) validation.error = String(options.error_message);
      if (options.input_title) validation.promptTitle = String(options.input_title);
      if (options.input_message) validation.prompt = String(options.input_message);
      (ws as unknown as { dataValidations: { add(r: string, v: ExcelJSType.DataValidation): void } })
        .dataValidations.add(range, validation);
    }

    if (sheet.autofilter) {
      const [r1, c1, r2, c2] = sheet.autofilter;
      ws.autoFilter = {
        from: { row: r1 + 1, column: c1 + 1 },
        to: { row: r2 + 1, column: c2 + 1 },
      };
    }
    if (sheet.freeze) {
      const [row, col] = sheet.freeze;
      ws.views = [{ state: "frozen", xSplit: col, ySplit: row }];
    }
  }

  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
