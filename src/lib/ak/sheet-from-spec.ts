/**
 * A workbook spec (the engine's buildWorkbookSpec output) read the way the
 * preview reads a painted .xlsx.
 *
 * The preview of a finished job loads the .xlsx with ExcelJS. Here the same
 * workbook is read straight from its spec, without painting and re-reading
 * it: each cell is what xlsxwriter (Core's painter) would write for the spec
 * and what ExcelJS would then give back for it -- which cells exist, their
 * value types, styles, merges and the sheet's extent. The result feeds the
 * same renderer, so both routes show the same grid.
 *
 * No React, no DOM: this runs in a Web Worker.
 */

import type {
  Alignment as ExcelAlignment,
  Borders as ExcelBorders,
  BorderStyle,
  Fill as ExcelFill,
  Font as ExcelFont,
} from "exceljs";
import type { CellValue, EvalSource, GridCell, SheetGrid, TableDef } from "@/lib/ak/formula-eval";
import { renderSheet, type Sheet, type SheetSource, type SourceCell } from "@/lib/ak/sheet-model";

type SpecCell = [number, number, string, unknown, number | null];
type SpecLink = [number, number, string, string | null, string | null];

/** The parts of a workbook spec (v1) the preview reads. */
export interface PreviewSpec {
  v: number;
  default_date_format?: string;
  formats: Record<string, unknown>[];
  sheets: {
    name: string;
    cols: [number, number, number][];
    rows: [number, number][];
    cells: SpecCell[];
    links: SpecLink[];
    merges: [number, number, number, number][];
    tables: [number, number, number, number, string, string][];
    freeze: [number, number] | null;
  }[];
}

const DEFAULT_ROW_HEIGHT = 15;
const UNIX_EPOCH_SERIAL = 25569;
const MS_PER_DAY = 86400000;

// xlsxwriter's colour names.
const NAMED_COLORS: Record<string, string> = {
  black: "000000",
  blue: "0000FF",
  brown: "800000",
  cyan: "00FFFF",
  gray: "808080",
  green: "008000",
  lime: "00FF00",
  magenta: "FF00FF",
  navy: "000080",
  orange: "FF6600",
  pink: "FF00FF",
  purple: "800080",
  red: "FF0000",
  silver: "C0C0C0",
  white: "FFFFFF",
  yellow: "FFFF00",
};

const BORDER_STYLES: Record<number, BorderStyle> = {
  1: "thin",
  2: "medium",
  3: "dashed",
  4: "dotted",
  5: "thick",
  6: "double",
  7: "hair",
  8: "mediumDashed",
  9: "dashDot",
  10: "mediumDashDot",
  11: "dashDotDot",
  12: "mediumDashDotDot",
  13: "slantDashDot",
};

const H_ALIGN: Record<string, ExcelAlignment["horizontal"]> = {
  left: "left",
  center: "center",
  centre: "center",
  right: "right",
  fill: "fill",
  justify: "justify",
  center_across: "centerContinuous",
  centre_across: "centerContinuous",
  distributed: "distributed",
};

const V_ALIGN: Record<string, ExcelAlignment["vertical"]> = {
  top: "top",
  vcenter: "middle",
  vcentre: "middle",
  bottom: "bottom",
  vjustify: "justify",
  vdistributed: "distributed",
};

/** The style ExcelJS reads back for a cell painted with one spec format. */
interface CellFormat {
  numFmt?: string;
  font?: Partial<ExcelFont>;
  fill?: ExcelFill;
  border?: Partial<ExcelBorders>;
  alignment?: Partial<ExcelAlignment>;
}

function argb(color: unknown): { argb: string } | undefined {
  if (typeof color !== "string") return undefined;
  const named = NAMED_COLORS[color.toLowerCase()];
  const hex = named ?? (color.startsWith("#") ? color.slice(1) : undefined);
  return hex ? { argb: `FF${hex.toUpperCase()}` } : undefined;
}

function toFormat(props: Record<string, unknown>): CellFormat {
  // A format with no properties is xlsxwriter's default: the cell gets no style.
  if (Object.keys(props).length === 0) return {};
  const out: CellFormat = {};

  const numFmt = props.num_format;
  if (typeof numFmt === "string" && numFmt !== "General" && numFmt !== "") out.numFmt = numFmt;

  const font: Partial<ExcelFont> = {
    size: typeof props.font_size === "number" ? props.font_size : 11,
    color: argb(props.font_color) ?? ({ theme: 1 } as ExcelFont["color"]),
    name: typeof props.font_name === "string" ? props.font_name : "Calibri",
  };
  if (props.bold) font.bold = true;
  if (props.italic) font.italic = true;
  if (props.underline) font.underline = props.underline === 2 ? "double" : true;
  if (props.font_strikeout) font.strike = true;
  out.font = font;

  const bg = argb(props.bg_color);
  const fg = argb(props.fg_color);
  const pattern = typeof props.pattern === "number" ? props.pattern : bg || fg ? 1 : 0;
  if (pattern > 0) {
    // xlsxwriter paints a solid fill with the background colour as its foreground.
    const fgColor = fg ?? (pattern <= 1 ? bg : undefined);
    out.fill = {
      type: "pattern",
      pattern: pattern <= 1 ? "solid" : "gray125",
      fgColor,
      bgColor: pattern > 1 ? bg : undefined,
    } as ExcelFill;
  }

  const border: Partial<ExcelBorders> = {};
  for (const side of ["left", "right", "top", "bottom"] as const) {
    const style = props[side] ?? props.border;
    if (typeof style !== "number" || !BORDER_STYLES[style]) continue;
    const color = argb(props[`${side}_color`] ?? props.border_color);
    border[side] = color ? { style: BORDER_STYLES[style], color } : { style: BORDER_STYLES[style] };
  }
  if (Object.keys(border).length) out.border = border;

  const alignment: Partial<ExcelAlignment> = {};
  if (typeof props.align === "string" && H_ALIGN[props.align]) alignment.horizontal = H_ALIGN[props.align];
  if (typeof props.valign === "string" && V_ALIGN[props.valign]) alignment.vertical = V_ALIGN[props.valign];
  if (props.text_wrap) alignment.wrapText = true;
  if (typeof props.indent === "number" && props.indent > 0) alignment.indent = props.indent;
  if (Object.keys(alignment).length) out.alignment = alignment;
  return out;
}

/** ExcelJS's test for a date number format: it turns the cell's number into a Date. */
function isDateFmt(fmt: string | undefined): boolean {
  if (!fmt) return false;
  const stripped = fmt.replace(/\[[^\]]*]/g, "").replace(/"[^"]*"/g, "");
  return /[ymdhMsb]+/.test(stripped);
}

/** The Excel serial xlsxwriter writes for an ISO date, datetime or time. */
function isoToSerial(text: string): number {
  const time = (t: string) => {
    const [h = "0", m = "0", s = "0"] = t.split(":");
    return (Number(h) * 3600 + Number(m) * 60 + Number(s)) / 86400;
  };
  if (!text.includes("T") && !text.includes(" ") && text.includes(":")) return time(text);
  const [datePart, timePart] = text.split(/[T ]/);
  const [y, mo, d] = datePart.split("-").map(Number);
  const days = Date.UTC(y, mo - 1, d) / MS_PER_DAY + UNIX_EPOCH_SERIAL;
  return timePart ? days + time(timePart) : days;
}

/** A number the way xlsxwriter stores it ("%.16G"). */
function storedNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toPrecision(16)) : n;
}

/** One cell as xlsxwriter leaves it: what was written last at that position. */
interface Written {
  kind: "s" | "n" | "f" | "d" | "b" | "blank";
  value: unknown;
  fmt: CellFormat | undefined;
  link?: { url: string; text: string };
}

/** A cell position as one number, so per-cell lookups allocate no key string. */
const MAX_COLUMNS = 16384;
const pos = (r: number, c: number) => r * MAX_COLUMNS + c;

interface SpecSheetData {
  name: string;
  /** rows[r][c], 0-based; holes where nothing was written. */
  rows: Written[][];
  /** Top-left corner of the merge covering a cell, keyed by `pos` (covered cells only). */
  masters: Map<number, { row: number; col: number }>;
  rowCount: number;
  columnCount: number;
  heights: Map<number, number>;
  widths: Map<number, number>;
  frozenRows: number;
  tables: TableDef[];
}

function readSheet(
  sheet: PreviewSpec["sheets"][number],
  formats: CellFormat[],
  dateFormat: CellFormat,
  linkFormat: CellFormat,
): SpecSheetData {
  const rows: Written[][] = [];
  const put = (r: number, c: number, w: Written) => {
    (rows[r] ??= [])[c] = w;
  };
  const has = (r: number, c: number) => rows[r]?.[c] !== undefined;
  const fmtOf = (id: number | null) => (id === null || id === undefined ? undefined : formats[id]);

  // The spec cell at each table header and link position; the last one written wins.
  const wanted = new Set<number>();
  for (const [r1, c1, , c2] of sheet.tables) {
    for (let c = c1; c <= c2; c++) wanted.add(pos(r1, c));
  }
  for (const [row, col] of sheet.links) wanted.add(pos(row, col));
  const index = new Map<number, SpecCell>();
  if (wanted.size) {
    for (const cell of sheet.cells) {
      const k = pos(cell[0], cell[1]);
      if (wanted.has(k)) index.set(k, cell);
    }
  }

  // Order matches Core's painter: table headers, merges, cells, links.
  const tables: TableDef[] = [];
  for (const [r1, c1, r2, c2, name] of sheet.tables) {
    const headers: string[] = [];
    for (let c = c1; c <= c2; c++) {
      const header = index.get(pos(r1, c));
      const text = header ? pyStr(header[3]) : "None";
      headers.push(text);
      put(r1, c, { kind: "s", value: text, fmt: undefined });
    }
    tables.push({
      name,
      sheet: sheet.name,
      headers,
      headerRow: r1,
      firstDataRow: r1 + 1,
      lastDataRow: r2,
      firstCol: c1,
    });
  }

  for (const [row, col, kind, value, fmtId] of sheet.cells) {
    const fmt = fmtOf(fmtId);
    switch (kind) {
      case "s":
        put(row, col, { kind: "s", value: String(value), fmt });
        break;
      case "n":
        put(row, col, { kind: "n", value: storedNumber(value), fmt });
        break;
      case "f":
        put(row, col, { kind: "f", value: String(value).replace(/^[={]/, ""), fmt });
        break;
      case "d":
        put(row, col, { kind: "d", value: isoToSerial(String(value)), fmt: fmt ?? dateFormat });
        break;
      case "b":
        put(row, col, { kind: "b", value: !!value, fmt });
        break;
      default:
        // xlsxwriter keeps a blank cell only when it has a format.
        if (fmt) put(row, col, { kind: "blank", value: null, fmt });
    }
  }

  for (const [row, col, url, text] of sheet.links) {
    const cell = index.get(pos(row, col));
    put(row, col, {
      kind: "s",
      value: text ?? url,
      fmt: cell ? fmtOf(cell[4]) : linkFormat,
      link: { url, text: text ?? url },
    });
  }

  // ExcelJS creates every cell of a merged range when it loads the merge.
  const masters = new Map<number, { row: number; col: number }>();
  for (const [r1, c1, r2, c2] of sheet.merges) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r === r1 && c === c1) {
          if (!has(r, c)) put(r, c, { kind: "blank", value: null, fmt: undefined });
          continue;
        }
        masters.set(pos(r, c), { row: r1, col: c1 });
        if (!has(r, c)) put(r, c, { kind: "blank", value: null, fmt: undefined });
      }
    }
  }

  const heights = new Map<number, number>();
  for (const [row, height] of sheet.rows) heights.set(row, height);
  const widths = new Map<number, number>();
  for (const [first, last, raw] of sheet.cols) {
    for (let c = first; c <= last; c++) widths.set(c, raw);
  }

  // ExcelJS's extent: the last row it read, and the widest row holding a value.
  let rowCount = 0;
  for (const r of heights.keys()) rowCount = Math.max(rowCount, r + 1);
  let columnCount = 0;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    rowCount = Math.max(rowCount, r + 1);
    // A row array's length is one past the last column written in it.
    const width = row.length;
    let hasValues = false;
    for (let c = 0; c < width && !hasValues; c++) {
      const w = row[c];
      if (w && (w.kind !== "blank" || masters.has(pos(r, c)))) hasValues = true;
    }
    if (hasValues) columnCount = Math.max(columnCount, width);
  }

  const freezeRows = sheet.freeze?.[0] ?? 0;
  return {
    name: sheet.name,
    rows,
    masters,
    rowCount,
    columnCount,
    heights,
    widths,
    frozenRows: freezeRows > 0 ? freezeRows : 0,
    tables,
  };
}

/** Python's str() of a header cell value. */
function pyStr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0)) return String(value);
  return String(value);
}

function sourceCell(data: SpecSheetData, r: number, c: number, w: Written): SourceCell {
  const style = w.fmt ?? {};
  const base = {
    numFmt: style.numFmt,
    font: style.font,
    fill: style.fill,
    border: style.border,
    alignment: style.alignment,
  };
  const master = data.masters.get(pos(r, c));
  if (master) return { kind: "merge", master, ...base };
  switch (w.kind) {
    case "blank":
      return { kind: "null", value: null, ...base };
    case "f":
      return { kind: "formula", formula: w.value as string, result: "", ...base };
    case "n":
    case "d": {
      const n = w.value as number;
      const value = isDateFmt(style.numFmt)
        ? new Date(Math.round((n - UNIX_EPOCH_SERIAL) * MS_PER_DAY))
        : n;
      return { kind: "value", value, ...base };
    }
    default:
      if (w.link) {
        return {
          kind: "value",
          value: { text: w.link.text, hyperlink: w.link.url },
          hyperlink: w.link.url,
          ...base,
        };
      }
      return { kind: "value", value: w.value, ...base };
  }
}

function sheetSource(data: SpecSheetData): SheetSource {
  const cache = new Map<string, SourceCell | undefined>();
  return {
    name: data.name,
    rowCount: data.rowCount,
    columnCount: data.columnCount,
    cell(r, c) {
      const key = `${r}:${c}`;
      if (cache.has(key)) return cache.get(key);
      const w = data.rows[r]?.[c];
      const out = w ? sourceCell(data, r, c, w) : undefined;
      cache.set(key, out);
      return out;
    },
    colWidth: (c) => {
      const w = data.widths.get(c);
      return w === undefined || w <= 0 ? undefined : w;
    },
    colHidden: (c) => (data.widths.get(c) ?? 1) <= 0,
    rowHeight: (r) => data.heights.get(r),
    defaultRowHeight: DEFAULT_ROW_HEIGHT,
    frozenRows: data.frozenRows,
  };
}

function gridCell(w: Written | undefined, covered: boolean): GridCell | undefined {
  if (!w || covered) return undefined;
  switch (w.kind) {
    case "blank":
      return undefined;
    case "f":
      return { value: "", formula: w.value as string };
    case "s":
      return { value: (w.link ? w.link.text : w.value) as CellValue };
    default:
      return { value: w.value as CellValue };
  }
}

function readSpec(spec: PreviewSpec): SpecSheetData[] {
  const formats = spec.formats.map(toFormat);
  const dateFormat = toFormat({ num_format: spec.default_date_format || "dd/mm/yyyy" });
  const linkFormat = toFormat({ font_color: "theme10", underline: 1 });
  linkFormat.font = { ...linkFormat.font, color: { theme: 10 } as ExcelFont["color"] };
  return spec.sheets.map((sheet) => readSheet(sheet, formats, dateFormat, linkFormat));
}

/**
 * The preview of a spec: its capped, styled sheets plus every sheet's full
 * data for the formula evaluator.
 */
export function previewFromSpec(spec: PreviewSpec): { sheets: Sheet[]; evalSource: EvalSource } {
  const data = readSpec(spec);
  const sheets = data.map((d) => renderSheet(sheetSource(d)));

  // A sheet's full grid is built the first time a formula reads it: most
  // formulas read one or two tables, never the listing.
  const grids: SheetGrid[] = data.map((d) => {
    let cells: (GridCell | undefined)[][] | undefined;
    return {
      name: d.name,
      get cells() {
        if (!cells) {
          cells = [];
          for (let r = 0; r < d.rowCount; r++) {
            const row = d.rows[r];
            const out: (GridCell | undefined)[] = [];
            if (row) {
              for (let c = 0; c < d.columnCount; c++) {
                out.push(gridCell(row[c], d.masters.has(pos(r, c))));
              }
            }
            cells.push(out);
          }
        }
        return cells;
      },
    };
  });
  return { sheets, evalSource: { sheets: grids, tables: data.flatMap((d) => d.tables) } };
}
