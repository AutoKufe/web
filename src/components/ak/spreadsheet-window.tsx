"use client";

/**
 * Spreadsheet window: renders the Excel a job produced, inside the page.
 *
 * The file is fetched through the same authenticated download the rest of the
 * app uses (`/storage/download-excel/{job_id}`) and parsed in the browser with
 * ExcelJS (loaded only when a window opens), so the preview keeps the file's
 * fills, fonts, merged cells, column widths, number formats, borders and
 * frozen header rows. SheetJS is the fallback reader when ExcelJS cannot read
 * a file. Sheets are tabs, the formula bar shows the real formula of the
 * selected cell when the file has one, and "Descargar" is always in the title
 * bar.
 *
 * Core writes the reports' totals as live formulas with no cached value, so the
 * cells arrive empty. Their values are computed here, after the sheets are on
 * screen, by the preview's own engine (`@/lib/ak/formula-eval`) over the
 * workbook's full data -- not the capped view -- and rendered with the cell's
 * own number format. A formula the engine cannot compute keeps showing its
 * formula text, as it did before.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type {
  Border as ExcelBorder,
  Cell as ExcelCell,
  Color as ExcelColor,
  Fill as ExcelFill,
} from "exceljs";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { apiClient } from "@/lib/api/client";
// Type-only: the engine itself is imported with await import(), so nothing of
// it is downloaded until a preview window opens.
import type { CellValue, EvalSource, GridCell, SheetGrid, TableDef } from "@/lib/ak/formula-eval";

/** Above this the file is not parsed in the browser: it is offered as a download. */
const MAX_PARSE_BYTES = 15 * 1024 * 1024;
/** Rendering caps, so a 20k-row sheet does not freeze the tab. */
const MAX_ROWS = 400;
const MAX_COLS = 60;

/** Excel's default column width (characters) and row height (points). */
const DEFAULT_COL_WIDTH = 8.43;
const DEFAULT_ROW_HEIGHT_PT = 15;
/** Height of the column-letter header row, where frozen rows start sticking. */
const LETTER_ROW_PX = 23;

export interface Cell {
  text: string;
  formula?: string;
  numeric: boolean;
  /** The cell's own number format, kept for formula cells so the computed value is formatted like a literal one. */
  numFmt?: string;
  /** Inline style taken from the file (fill, font, alignment, borders). */
  style?: CSSProperties;
  colSpan?: number;
  rowSpan?: number;
  /** Covered by a merged range whose top-left cell renders it. */
  covered?: boolean;
  /** URL of the cell's hyperlink, when the file carries one a browser can open. */
  href?: string;
}

export interface Sheet {
  name: string;
  rows: Cell[][];
  cols: number;
  truncatedRows: number;
  truncatedCols: number;
  /** Column widths in px; absent when the file gives no layout (SheetJS fallback). */
  colWidths?: number[];
  rowHeights?: number[];
  /** Rows frozen at the top of the sheet ("Inmovilizar paneles"). */
  frozenRows?: number;
}

interface Workbook {
  sheets: Sheet[];
  filename: string;
  blob: Blob;
  tooBig?: boolean;
  /**
   * Every sheet's full, uncapped data plus the workbook's table definitions,
   * for the formula evaluator. Absent when the file was read by SheetJS, which
   * does not give the engine what it needs.
   */
  evalSource?: EvalSource;
}

function colLetter(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

/** Default Office theme, in the order SpreadsheetML theme indexes use. */
const THEME_COLORS = [
  "FFFFFF", "000000", "E7E6E6", "44546A", "4472C4",
  "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47",
];

/** Legacy indexed palette (indexes 8-63; 0-7 repeat 8-15). */
const INDEXED_COLORS = [
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF",
  "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF",
  "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
];

function applyTint(hex: string, tint: number): string {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h =
      max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p: number, q: number, t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  let rr = l;
  let gg = l;
  let bb = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rr = hue(p, q, h + 1 / 3);
    gg = hue(p, q, h);
    bb = hue(p, q, h - 1 / 3);
  }
  const to = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `${to(rr)}${to(gg)}${to(bb)}`;
}

/**
 * CSS colour of an ExcelJS colour. The alpha byte is ignored: some writers
 * store "00RRGGBB" for opaque colours and Excel itself ignores it.
 */
function cssColor(color: Partial<ExcelColor> | undefined): string | undefined {
  if (!color) return undefined;
  const c = color as { argb?: string; theme?: number; tint?: number; indexed?: number };
  let hex: string | undefined;
  if (typeof c.argb === "string" && c.argb.length >= 6) {
    hex = c.argb.slice(-6);
  } else if (typeof c.theme === "number") {
    hex = THEME_COLORS[c.theme];
  } else if (typeof c.indexed === "number") {
    hex = INDEXED_COLORS[c.indexed < 8 ? c.indexed : c.indexed - 8];
  }
  if (!hex) return undefined;
  if (typeof c.tint === "number" && c.tint !== 0) hex = applyTint(hex, c.tint);
  return `#${hex}`;
}

// ---------------------------------------------------------------------------
// Number formats (rendered the way Excel shows them in Colombia: "." for
// thousands, "," for decimals)
// ---------------------------------------------------------------------------

const FORMAT_COLORS: Record<string, string> = {
  black: "#000000",
  red: "#FF0000",
  green: "#008000",
  blue: "#0000FF",
  yellow: "#FFFF00",
  magenta: "#FF00FF",
  cyan: "#00FFFF",
  white: "#FFFFFF",
};

function splitSections(fmt: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '"') quoted = !quoted;
    if (ch === "\\" && i + 1 < fmt.length) {
      cur += ch + fmt[++i];
      continue;
    }
    if (ch === ";" && !quoted) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Excel "General": up to 10 significant decimals, decimal comma. */
function formatGeneral(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value) && Math.abs(value) < 1e11) return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) {
    return value.toExponential(5).replace(".", ",").replace(/e\+?/, "E+").replace("E+-", "E-");
  }
  return String(parseFloat(value.toPrecision(10))).replace(".", ",");
}

function isDateFormat(section: string): boolean {
  const bare = section.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  return /[dyhs]/i.test(bare) || (/m/i.test(bare) && !/[0#?]/.test(bare));
}

function formatDate(date: Date, section: string): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const bare = section.replace(/\[[^\]]*\]/g, "");
  let out = "";
  let prevWasHour = false;
  const re = /"([^"]*)"|\\(.)|(yyyy|yy|dd|d|mmmm|mmm|mm|m|hh|h|ss|s|AM\/PM)|(.)/gi;
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  let m: RegExpExecArray | null;
  while ((m = re.exec(bare))) {
    if (m[1] !== undefined) {
      out += m[1];
      continue;
    }
    if (m[2] !== undefined) {
      out += m[2];
      continue;
    }
    const tok = m[3]?.toLowerCase();
    if (!tok) {
      out += m[4];
      continue;
    }
    const rest = bare.slice(re.lastIndex);
    const minutes = (tok === "mm" || tok === "m") && (prevWasHour || /^[^a-z]*s/i.test(rest));
    switch (tok) {
      case "yyyy": out += date.getUTCFullYear(); break;
      case "yy": out += pad(date.getUTCFullYear() % 100); break;
      case "dd": out += pad(date.getUTCDate()); break;
      case "d": out += date.getUTCDate(); break;
      case "mmmm":
      case "mmm": out += months[date.getUTCMonth()]; break;
      case "mm": out += minutes ? pad(date.getUTCMinutes()) : pad(date.getUTCMonth() + 1); break;
      case "m": out += minutes ? date.getUTCMinutes() : date.getUTCMonth() + 1; break;
      case "hh": out += pad(date.getUTCHours()); break;
      case "h": out += date.getUTCHours(); break;
      case "ss": out += pad(date.getUTCSeconds()); break;
      case "s": out += date.getUTCSeconds(); break;
      case "am/pm": out += date.getUTCHours() < 12 ? "a. m." : "p. m."; break;
    }
    prevWasHour = tok === "hh" || tok === "h";
  }
  return out;
}

/** Literal text of a format section: quotes, escapes, padding and fill removed. */
function literalize(text: string): string {
  return text
    .replace(/"([^"]*)"/g, "$1")
    .replace(/\\(.)/g, "$1")
    .replace(/_./g, " ")
    .replace(/\*./g, "");
}

function formatNumber(value: number, fmt: string | undefined): { text: string; color?: string } {
  if (!fmt || /^general$/i.test(fmt.trim())) return { text: formatGeneral(value) };
  const sections = splitSections(fmt);
  let section = sections[0];
  let autoMinus = value < 0;
  if (value < 0 && sections.length >= 2) {
    section = sections[1];
    autoMinus = false;
  } else if (value === 0 && sections.length >= 3) {
    section = sections[2];
  }
  if (section.trim() === "") return { text: "" };
  if (/^@$/.test(section.trim())) return { text: formatGeneral(value) };

  let color: string | undefined;
  section = section.replace(/\[([A-Za-z]+)\]/g, (_, name: string) => {
    color = FORMAT_COLORS[name.toLowerCase()] ?? color;
    return "";
  });
  // [$€-x] / [$-240A]: currency symbol or locale tag.
  section = section.replace(/\[\$([^\]-]*)(?:-[^\]]*)?\]/g, (_, sym: string) => (sym ? `"${sym}"` : ""));
  section = section.replace(/\[[^\]]*\]/g, "");

  const abs = Math.abs(value);
  const pct = /%/.test(section.replace(/"[^"]*"/g, ""));
  const scaled = pct ? abs * 100 : abs;

  // Locate the numeric placeholder run outside quotes.
  const match = /[0#?][0#?,.]*|\.[0#?]+/.exec(section.replace(/"[^"]*"/g, (q) => " ".repeat(q.length)));
  if (!match) return { text: (autoMinus ? "-" : "") + literalize(section), color };
  const pattern = match[0];
  const dot = pattern.indexOf(".");
  const intPattern = dot >= 0 ? pattern.slice(0, dot) : pattern;
  const decPattern = dot >= 0 ? pattern.slice(dot + 1).replace(/[^0#?]/g, "") : "";
  const minDecimals = (decPattern.match(/0/g) || []).length;
  const maxDecimals = decPattern.length;
  const grouped = intPattern.includes(",");
  const minInt = (intPattern.match(/0/g) || []).length;

  let fixed = scaled.toFixed(maxDecimals);
  if (maxDecimals > minDecimals) {
    const [i, d = ""] = fixed.split(".");
    let dd = d;
    while (dd.length > minDecimals && dd.endsWith("0")) dd = dd.slice(0, -1);
    fixed = dd ? `${i}.${dd}` : i;
  }
  const [rawInt, decDigits = ""] = fixed.split(".");
  let intDigits = rawInt;
  if (intDigits === "0" && minInt === 0) intDigits = "";
  intDigits = intDigits.padStart(minInt, "0");
  if (grouped) intDigits = groupThousands(intDigits);
  const number = decDigits ? `${intDigits},${decDigits}` : intDigits;

  const before = literalize(section.slice(0, match.index));
  const after = literalize(section.slice(match.index + pattern.length));
  return { text: `${autoMinus ? "-" : ""}${before}${number}${after}`, color };
}

function formatValue(value: unknown, fmt: string | undefined): { text: string; color?: string; numeric: boolean } {
  if (value === null || value === undefined) return { text: "", numeric: false };
  if (typeof value === "number") {
    if (fmt && isDateFormat(splitSections(fmt)[0])) {
      // Excel serial date (1900 system).
      const date = new Date(Math.round((value - 25569) * 86400 * 1000));
      return { text: formatDate(date, splitSections(fmt)[0]), numeric: true };
    }
    return { ...formatNumber(value, fmt), numeric: true };
  }
  if (value instanceof Date) {
    const section = fmt && isDateFormat(splitSections(fmt)[0]) ? splitSections(fmt)[0] : "dd/mm/yyyy";
    return { text: formatDate(value, section), numeric: true };
  }
  if (typeof value === "boolean") return { text: value ? "VERDADERO" : "FALSO", numeric: false };
  if (typeof value === "string") return { text: value, numeric: false };
  if (typeof value === "object") {
    const v = value as {
      richText?: { text: string }[];
      text?: unknown;
      error?: string;
    };
    if (Array.isArray(v.richText)) return { text: v.richText.map((t) => t.text).join(""), numeric: false };
    if (v.error) return { text: v.error, numeric: false };
    if (v.text !== undefined) return formatValue(v.text, fmt);
  }
  return { text: String(value), numeric: false };
}

// ---------------------------------------------------------------------------
// Hyperlinks
// ---------------------------------------------------------------------------

/**
 * The URL a cell's hyperlink should open from the preview, or undefined when
 * the cell carries no hyperlink or carries one the browser must not follow.
 *
 * Core points the document column at the PDF of each document
 * (`{app_url}/pdf/{file_id}`), so those cells become links. Only absolute
 * http(s) URLs and root-relative app paths qualify: a `file://` target or a
 * relative path (reports whose PDFs lived on the machine that made them)
 * resolves to nothing from a browser, and an in-workbook target (`#'Hoja'!A1`)
 * is not a page, so both stay plain text.
 */
export function linkHref(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const url = raw.trim();
  if (/^https?:\/\/[^/]/i.test(url)) return url;
  if (/^\/[^/]/.test(url)) return url;
  return undefined;
}

// ---------------------------------------------------------------------------
// Cell styles
// ---------------------------------------------------------------------------

function borderCss(edge: Partial<ExcelBorder> | undefined): string | undefined {
  if (!edge || !edge.style) return undefined;
  const color = cssColor(edge.color) ?? "#000000";
  switch (edge.style) {
    case "medium":
    case "mediumDashed":
    case "mediumDashDot":
    case "mediumDashDotDot":
      return `2px ${edge.style === "medium" ? "solid" : "dashed"} ${color}`;
    case "thick":
      return `3px solid ${color}`;
    case "double":
      return `3px double ${color}`;
    case "dotted":
    case "hair":
      return `1px dotted ${color}`;
    case "dashed":
    case "dashDot":
    case "dashDotDot":
    case "slantDashDot":
      return `1px dashed ${color}`;
    default:
      return `1px solid ${color}`;
  }
}

function fillCss(fill: ExcelFill | undefined): string | undefined {
  if (!fill) return undefined;
  if (fill.type === "pattern") {
    if (!fill.pattern || fill.pattern === "none") return undefined;
    return cssColor(fill.fgColor) ?? cssColor(fill.bgColor);
  }
  if (fill.type === "gradient") return cssColor(fill.stops?.[0]?.color);
  return undefined;
}

function cellStyle(
  cell: ExcelCell,
  numeric: boolean,
  formatColor: string | undefined,
  rightEdge: Partial<ExcelBorder> | undefined,
  bottomEdge: Partial<ExcelBorder> | undefined,
): CSSProperties {
  const style: CSSProperties = {};
  const background = fillCss(cell.fill);
  if (background) style.background = background;

  const font = cell.font;
  if (font) {
    if (font.bold) style.fontWeight = 700;
    if (font.italic) style.fontStyle = "italic";
    const deco = [font.underline ? "underline" : "", font.strike ? "line-through" : ""].filter(Boolean);
    if (deco.length) style.textDecoration = deco.join(" ");
    if (font.size && font.size !== 11) style.fontSize = `${font.size}pt`;
    const color = cssColor(font.color);
    if (color) style.color = color;
  }
  if (formatColor) style.color = formatColor;

  const align = cell.alignment;
  const horizontal = align?.horizontal;
  if (horizontal === "center" || horizontal === "centerContinuous") style.textAlign = "center";
  else if (horizontal === "right") style.textAlign = "right";
  else if (horizontal === "left" || horizontal === "fill") style.textAlign = "left";
  else if (horizontal === "justify" || horizontal === "distributed") style.textAlign = "justify";
  else if (numeric) style.textAlign = "right";
  const vertical = align?.vertical;
  style.verticalAlign =
    vertical === "top" ? "top" : vertical === "middle" ? "middle" : "bottom";
  if (align?.wrapText) style.whiteSpace = "normal";
  if (align?.indent) style.paddingLeft = 7 + align.indent * 9;

  const right = borderCss(rightEdge);
  if (right) style.borderRight = right;
  const bottom = borderCss(bottomEdge);
  if (bottom) style.borderBottom = bottom;
  return style;
}

// ---------------------------------------------------------------------------
// Workbook parsing
// ---------------------------------------------------------------------------

type ExcelJSModule = typeof import("exceljs");

let excelJsPatched = false;

/**
 * Some writers (Core's report included) point a sheet at its table with an
 * absolute part name ("/xl/tables/table1.xml"); ExcelJS only resolves the
 * relative form ("../tables/table1.xml") and throws while loading. Both
 * forms are valid OOXML, so the relationship targets are normalised before
 * ExcelJS links the parts together.
 */
function patchExcelJs(ExcelJS: ExcelJSModule) {
  if (excelJsPatched) return;
  excelJsPatched = true;
  const proto = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx) as {
    reconcile?: (model: { worksheetRels?: Record<string, { Target?: string }[]> }, options: unknown) => unknown;
  };
  const original = proto.reconcile;
  if (typeof original !== "function") return;
  proto.reconcile = function (model, options) {
    for (const rels of Object.values(model.worksheetRels || {})) {
      for (const rel of rels || []) {
        if (typeof rel.Target === "string" && rel.Target.startsWith("/xl/")) {
          rel.Target = `../${rel.Target.slice(4)}`;
        }
      }
    }
    return original.call(this, model, options);
  };
}

/** Excel column width (characters of Calibri 11) to px. */
function colWidthPx(width: number | undefined): number {
  return Math.round((width ?? DEFAULT_COL_WIDTH) * 7 + 5);
}

// ---------------------------------------------------------------------------
// Formula evaluation: the data the engine runs over
// ---------------------------------------------------------------------------

/** ExcelJS's table model, as a worksheet exposes it. */
interface ExcelTableModel {
  name?: string;
  displayName?: string;
  tableRef?: string;
  ref?: string;
  headerRow?: boolean;
  totalsRow?: boolean;
  columns?: { name?: string }[];
}

/** "A2:U34" to 0-based corners. */
function parseRangeRef(ref: string): { r1: number; c1: number; r2: number; c2: number } | undefined {
  const m = /^\$?([A-Za-z]{1,3})\$?([0-9]+):\$?([A-Za-z]{1,3})\$?([0-9]+)$/.exec(ref.trim());
  if (!m) return undefined;
  const col = (letters: string) => {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  return {
    r1: Number(m[2]) - 1,
    c1: col(m[1]),
    r2: Number(m[4]) - 1,
    c2: col(m[3]),
  };
}

/**
 * The value of a cell as the evaluator sees it: dates become Excel serials
 * (what the formulas' DATE() comparisons are against) and everything the
 * engine cannot treat as a value becomes blank.
 */
function gridValue(value: unknown, dateToSerial: (d: Date) => number): CellValue | { error: string } {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") return value;
  if (value instanceof Date) return dateToSerial(value);
  const v = value as { richText?: { text: string }[]; text?: unknown; error?: string; result?: unknown };
  if (typeof v.error === "string") return { error: v.error };
  if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
  if (v.text !== undefined) return gridValue(v.text, dateToSerial);
  return null;
}

/**
 * Every sheet's data in full -- not the 400-row/60-column view -- plus the
 * workbook's tables, so a total over a sheet sees every row it sums.
 */
function buildEvalSource(
  wb: InstanceType<ExcelJSModule["Workbook"]>,
  ValueType: ExcelJSModule["ValueType"],
  dateToSerial: (d: Date) => number,
): EvalSource {
  const sheets: SheetGrid[] = [];
  const tables: TableDef[] = [];

  for (const ws of wb.worksheets) {
    const rows: (GridCell | undefined)[][] = [];
    const nRows = ws.rowCount;
    const nCols = ws.columnCount;
    for (let r = 1; r <= nRows; r++) {
      const row = ws.findRow(r);
      if (!row) {
        rows.push([]);
        continue;
      }
      const out: (GridCell | undefined)[] = [];
      for (let c = 1; c <= nCols; c++) {
        const cell = row.findCell(c);
        // A cell covered by a merge holds no value of its own in Excel.
        if (!cell || cell.type === ValueType.Merge) {
          out.push(undefined);
          continue;
        }
        if (cell.type === ValueType.Formula) {
          const value = gridValue(cell.result, dateToSerial);
          const formula = typeof cell.formula === "string" ? cell.formula : undefined;
          out.push(
            typeof value === "object" && value !== null
              ? { value: null, error: value.error, formula }
              : { value, formula },
          );
          continue;
        }
        const value = gridValue(cell.value, dateToSerial);
        if (typeof value === "object" && value !== null) {
          out.push({ value: null, error: value.error });
          continue;
        }
        out.push(value === null ? undefined : { value });
      }
      rows.push(out);
    }
    sheets.push({ name: ws.name, cells: rows });

    const wsTables = (ws as unknown as { tables?: Record<string, { table?: ExcelTableModel } | ExcelTableModel> })
      .tables;
    for (const entry of Object.values(wsTables || {})) {
      const model = ((entry as { table?: ExcelTableModel }).table ?? entry) as ExcelTableModel;
      const ref = model.tableRef ?? model.ref;
      const name = model.name ?? model.displayName;
      const headers = (model.columns || []).map((c) => c.name ?? "");
      if (!ref || !name || headers.length === 0) continue;
      const corners = parseRangeRef(ref);
      if (!corners) continue;
      tables.push({
        name,
        sheet: ws.name,
        headers,
        headerRow: model.headerRow ? corners.r1 : undefined,
        firstDataRow: model.headerRow ? corners.r1 + 1 : corners.r1,
        lastDataRow: model.totalsRow ? corners.r2 - 1 : corners.r2,
        totalsRow: model.totalsRow ? corners.r2 : undefined,
        firstCol: corners.c1,
      });
    }
  }

  return { sheets, tables };
}

/** The value a computed formula cell shows, formatted like a literal number. */
export interface ComputedCell {
  text: string;
  color?: string;
  numeric: boolean;
}

/** How many formula cells of a sheet got a value, and how many stayed as text. */
export interface FormulaStats {
  sheet: string;
  computed: number;
  text: number;
}

export function computedKey(sheet: string, row: number, col: number): string {
  return `${sheet}\u0000${row}:${col}`;
}

/**
 * The value of every formula cell the preview shows, computed in the browser
 * over the workbook's full data.
 *
 * The engine is imported here, so it is downloaded with the preview and not
 * with the page. A cell the engine cannot compute is simply absent from the
 * result and keeps showing its formula: never a wrong number.
 */
export async function computeFormulaValues(
  sheets: Sheet[],
  source: EvalSource,
): Promise<{ values: Map<string, ComputedCell>; stats: FormulaStats[] }> {
  const { createEvaluator } = await import("@/lib/ak/formula-eval");
  const evaluator = createEvaluator(source);
  const values = new Map<string, ComputedCell>();
  const stats: FormulaStats[] = [];
  const reasons = new Map<string, number>();

  for (const sheet of sheets) {
    let computed = 0;
    let text = 0;
    for (let r = 0; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (!cell.formula) continue;
        const value = evaluator.evaluate(sheet.name, r, c);
        if (value === undefined) {
          text++;
          const reason = evaluator.lastReason() ?? "unknown";
          reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
          continue;
        }
        const formatted = formatValue(value, cell.numFmt);
        values.set(computedKey(sheet.name, r, c), formatted);
        computed++;
      }
    }
    if (computed || text) stats.push({ sheet: sheet.name, computed, text });
  }

  if (stats.length) {
    console.debug(
      "preview formulas:",
      stats.map((s) => `${s.sheet} ${s.computed}/${s.computed + s.text}`).join(", "),
    );
  }
  for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    console.debug(`preview formulas left as text (${count}x): ${reason}`);
  }
  return { values, stats };
}

// ---------------------------------------------------------------------------
// Workbook parsing
// ---------------------------------------------------------------------------

export async function parseWorkbookStyled(buffer: ArrayBuffer): Promise<Sheet[]> {
  return (await readWorkbookStyled(buffer)).sheets;
}

export async function readWorkbookStyled(
  buffer: ArrayBuffer,
): Promise<{ sheets: Sheet[]; evalSource: EvalSource }> {
  const imported = (await import("exceljs")) as ExcelJSModule & { default?: ExcelJSModule };
  const ExcelJS = (imported.default ?? imported) as ExcelJSModule;
  patchExcelJs(ExcelJS);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const { ValueType } = ExcelJS;
  const { dateToSerial } = await import("@/lib/ak/formula-eval");

  const sheets = wb.worksheets
    .filter((ws) => ws.state !== "hidden" && ws.state !== "veryHidden")
    .map((ws): Sheet => {
      const totalRows = ws.rowCount;
      const totalCols = ws.columnCount;
      if (totalRows === 0 || totalCols === 0) {
        return { name: ws.name, rows: [], cols: 0, truncatedRows: 0, truncatedCols: 0 };
      }
      const nRows = Math.min(totalRows, MAX_ROWS);
      const nCols = Math.min(totalCols, MAX_COLS);
      const get = (r: number, c: number) => ws.findRow(r + 1)?.findCell(c + 1);

      // Merged ranges, found through the cells they cover.
      const spans = new Map<string, { r: number; c: number; bottom: number; right: number }>();
      for (let r = 0; r < nRows; r++) {
        const row = ws.findRow(r + 1);
        if (!row) continue;
        for (let c = 0; c < nCols; c++) {
          const cell = row.findCell(c + 1);
          if (!cell || cell.type !== ValueType.Merge) continue;
          const master = cell.master;
          const key = master.address;
          const mr = Number(master.row) - 1;
          const mc = Number(master.col) - 1;
          const span = spans.get(key) ?? { r: mr, c: mc, bottom: mr, right: mc };
          span.bottom = Math.max(span.bottom, r);
          span.right = Math.max(span.right, c);
          spans.set(key, span);
        }
      }
      const covered = new Set<string>();
      const spanAt = new Map<string, { rowSpan: number; colSpan: number; bottom: number; right: number }>();
      for (const s of spans.values()) {
        spanAt.set(`${s.r}:${s.c}`, {
          rowSpan: s.bottom - s.r + 1,
          colSpan: s.right - s.c + 1,
          bottom: s.bottom,
          right: s.right,
        });
        for (let r = s.r; r <= s.bottom; r++) {
          for (let c = s.c; c <= s.right; c++) {
            if (r !== s.r || c !== s.c) covered.add(`${r}:${c}`);
          }
        }
      }

      const rows: Cell[][] = [];
      for (let r = 0; r < nRows; r++) {
        const out: Cell[] = [];
        for (let c = 0; c < nCols; c++) {
          if (covered.has(`${r}:${c}`)) {
            out.push({ text: "", numeric: false, covered: true });
            continue;
          }
          const cell = get(r, c);
          const span = spanAt.get(`${r}:${c}`);
          // Excel draws the shared edge with either neighbour's border.
          const lastRow = span ? span.bottom : r;
          const lastCol = span ? span.right : c;
          const rightEdge =
            get(r, lastCol)?.border?.right?.style
              ? get(r, lastCol)?.border?.right
              : get(r, lastCol + 1)?.border?.left;
          const bottomEdge =
            get(lastRow, c)?.border?.bottom?.style
              ? get(lastRow, c)?.border?.bottom
              : get(lastRow + 1, c)?.border?.top;

          if (!cell) {
            const style: CSSProperties = {};
            const right = borderCss(rightEdge);
            const bottom = borderCss(bottomEdge);
            if (right) style.borderRight = right;
            if (bottom) style.borderBottom = bottom;
            out.push({ text: "", numeric: false, style });
            continue;
          }

          let formula: string | undefined;
          let shown: unknown = cell.value;
          if (cell.type === ValueType.Formula) {
            formula = `=${cell.formula}`;
            shown = cell.result;
          }
          const { text, color, numeric } = formatValue(shown, cell.numFmt);
          out.push({
            text,
            formula,
            numeric,
            numFmt: formula ? cell.numFmt : undefined,
            href: linkHref(cell.hyperlink),
            style: cellStyle(cell, numeric, color, rightEdge, bottomEdge),
            rowSpan: span && span.rowSpan > 1 ? span.rowSpan : undefined,
            colSpan: span && span.colSpan > 1 ? span.colSpan : undefined,
          });
        }
        rows.push(out);
      }

      const colWidths = Array.from({ length: nCols }, (_, c) => {
        const col = ws.getColumn(c + 1);
        return col.hidden ? 0 : colWidthPx(col.width ?? ws.properties.defaultColWidth);
      });
      const defaultRowPt = ws.properties.defaultRowHeight || DEFAULT_ROW_HEIGHT_PT;
      const rowHeights = Array.from({ length: nRows }, (_, r) => {
        const h = ws.findRow(r + 1)?.height;
        return Math.round(((h && h > 0 ? h : defaultRowPt) * 4) / 3);
      });
      const view = ws.views?.[0] as { state?: string; ySplit?: number } | undefined;
      const frozenRows =
        view?.state === "frozen" && view.ySplit ? Math.min(Math.floor(view.ySplit), nRows) : 0;

      return {
        name: ws.name,
        rows,
        cols: nCols,
        truncatedRows: Math.max(0, totalRows - MAX_ROWS),
        truncatedCols: Math.max(0, totalCols - MAX_COLS),
        colWidths,
        rowHeights,
        frozenRows,
      };
    });

  return { sheets, evalSource: buildEvalSource(wb, ValueType, dateToSerial) };
}

/** SheetJS reading: values and formulas only. Used when ExcelJS cannot read the file. */
function parseWorkbookPlain(buffer: ArrayBuffer): Sheet[] {
  // sheetStubs keeps the cells Core writes as a live formula with no cached
  // value: without it SheetJS drops them and the column looks empty.
  const wb = XLSX.read(buffer, {
    type: "array",
    cellFormula: true,
    cellNF: true,
    sheetStubs: true,
  });

  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws["!ref"];
    if (!ref) {
      return { name, rows: [], cols: 0, truncatedRows: 0, truncatedCols: 0 };
    }
    const range = XLSX.utils.decode_range(ref);
    const totalRows = range.e.r - range.s.r + 1;
    const totalCols = range.e.c - range.s.c + 1;
    const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS - 1);
    const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1);

    const rows: Cell[][] = [];
    for (let r = range.s.r; r <= lastRow; r++) {
      const row: Cell[] = [];
      for (let c = range.s.c; c <= lastCol; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as
          | { v?: unknown; w?: string; f?: string; t?: string; l?: { Target?: string } }
          | undefined;
        if (!cell) {
          row.push({ text: "", numeric: false });
          continue;
        }
        // A stub cell (t === "z") only exists because it carries a formula:
        // its v/w are placeholders, so the formula is what there is to show.
        const stub = cell.t === "z";
        const text =
          stub
            ? ""
            : cell.w !== undefined
              ? cell.w
              : cell.v === undefined || cell.v === null
                ? ""
                : String(cell.v);
        row.push({
          text,
          formula: cell.f ? `=${cell.f}` : undefined,
          numeric: cell.t === "n",
          href: linkHref(cell.l?.Target),
        });
      }
      rows.push(row);
    }

    return {
      name,
      rows,
      cols: lastCol - range.s.c + 1,
      truncatedRows: Math.max(0, totalRows - MAX_ROWS),
      truncatedCols: Math.max(0, totalCols - MAX_COLS),
    };
  });
}

function useWorkbook(jobId: string | undefined, enabled: boolean) {
  return useQuery<Workbook>({
    queryKey: ["job-excel", jobId],
    enabled: enabled && !!jobId,
    staleTime: 10 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const result = await apiClient.downloadExcel(jobId!);
      if (!result.success || !result.blob) {
        throw new Error(result.error || "No se pudo abrir el Excel");
      }
      const filename = result.filename || "reporte.xlsx";
      if (result.blob.size > MAX_PARSE_BYTES) {
        return { sheets: [], filename, blob: result.blob, tooBig: true };
      }
      const buffer = await result.blob.arrayBuffer();
      try {
        const { sheets, evalSource } = await readWorkbookStyled(buffer);
        return { sheets, filename, blob: result.blob, evalSource };
      } catch (err) {
        console.error("ExcelJS could not read the workbook; falling back to SheetJS", err);
        // Without ExcelJS there is no full data and no table definitions, so
        // formulas keep showing their text.
        return { sheets: parseWorkbookPlain(buffer), filename, blob: result.blob };
      }
    },
  });
}

/**
 * The computed value of the formula cells, filled in after the sheets are on
 * screen: the preview never waits for the engine, so a workbook with a
 * thousand formulas opens as fast as it did before.
 */
function useFormulaValues(jobId: string | undefined, workbook: Workbook | undefined) {
  const source = workbook?.evalSource;
  const sheets = workbook?.sheets;
  return useQuery<Map<string, ComputedCell>>({
    queryKey: ["job-excel-formulas", jobId],
    enabled: !!jobId && !!source && !!sheets,
    staleTime: Infinity,
    gcTime: 15 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      try {
        const { values } = await computeFormulaValues(sheets!, source!);
        return values;
      } catch (err) {
        console.error("the formula engine failed; formulas keep showing their text", err);
        return new Map<string, ComputedCell>();
      }
    },
  });
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Cell contents
// ---------------------------------------------------------------------------

/**
 * The visible content of one cell.
 *
 * Core writes live formulas without a cached value. `computed` is the value the
 * preview's own engine worked out for such a cell; without one the cell shows
 * its formula, as it did before the engine existed. `unclipped` is set when the
 * sheet gave real column widths: the column is then as wide as the file says,
 * so the text is not ellipsised into it.
 *
 * A cell whose hyperlink the browser can follow renders as an anchor, in the
 * colour and underline the file gives the cell, and opens in a new tab so the
 * preview stays where it is.
 */
export function CellContent({
  cell,
  unclipped,
  computed,
}: {
  cell: Cell;
  unclipped: boolean;
  computed?: ComputedCell;
}) {
  const style: CSSProperties | undefined = unclipped
    ? { maxWidth: "none", textOverflow: "clip", whiteSpace: cell.style?.whiteSpace }
    : undefined;
  const shown = cell.text || (computed ? computed.text : cell.formula) || "";
  if (cell.href) {
    return (
      <a className="cv" style={style} href={cell.href} target="_blank" rel="noopener noreferrer">
        {shown}
      </a>
    );
  }
  return (
    <span className="cv" style={style}>
      {shown}
    </span>
  );
}

/**
 * One sheet as a grid: the column letters, the row numbers, the file's own
 * widths, heights, frozen rows and merged cells.
 *
 * A formula cell shows the value `computed` holds for it, formatted by the
 * cell's own number format; without one it keeps the grey italic formula text
 * (class "fm"), which is what the preview showed before it could compute.
 */
export function SheetGridTable({
  sheet,
  computed,
  selected,
  onSelect,
  gridRef,
}: {
  sheet: Sheet;
  computed?: Map<string, ComputedCell>;
  selected?: { r: number; c: number } | null;
  onSelect?: (at: { r: number; c: number }) => void;
  gridRef?: React.Ref<HTMLDivElement>;
}) {
  const widths = sheet.colWidths;
  const tableWidth = widths ? widths.reduce((a, b) => a + b, 0) + 38 : undefined;
  const frozen = sheet.frozenRows ?? 0;
  const frozenTop: number[] = [];
  for (let r = 0, top = LETTER_ROW_PX; r < frozen; r++) {
    frozenTop.push(top);
    top += sheet.rowHeights?.[r] ?? 20;
  }
  return (
    <div className="grid" ref={gridRef}>
      {/* "grid" is also Tailwind's display:grid, which would stretch a short
          sheet's rows to fill the window; alignSelf keeps rows at their height. */}
      <table
        style={
          widths
            ? { tableLayout: "fixed", width: tableWidth, minWidth: 0, alignSelf: "start" }
            : { alignSelf: "start" }
        }
      >
        {widths ? (
          <colgroup>
            <col style={{ width: 38 }} />
            {widths.map((w, c) => (
              <col key={c} style={{ width: w }} />
            ))}
          </colgroup>
        ) : null}
        <thead>
          <tr className="cl">
            <th className="rn" />
            {Array.from({ length: sheet.cols }).map((_, c) => (
              <th key={c} style={widths ? { maxWidth: "none" } : undefined}>
                {colLetter(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row, r) => {
            const sticky: CSSProperties | undefined =
              r < frozen ? { position: "sticky", top: frozenTop[r], zIndex: 2 } : undefined;
            return (
              <tr key={r} style={sheet.rowHeights ? { height: sheet.rowHeights[r] } : undefined}>
                <td className="rn" style={sticky ? { ...sticky, zIndex: 3, left: 0 } : undefined}>
                  {r + 1}
                </td>
                {row.map((cell, c) => {
                  if (cell.covered) return null;
                  const value =
                    cell.formula && !cell.text
                      ? computed?.get(computedKey(sheet.name, r, c))
                      : undefined;
                  // A computed number takes the colour its format asks for
                  // ("[Red]" on negatives) and the right alignment a literal
                  // number gets, which the empty cell could not be given.
                  const valueStyle: CSSProperties | undefined = value
                    ? {
                        ...(value.color ? { color: value.color } : null),
                        ...(value.numeric && !cell.style?.textAlign
                          ? { textAlign: "right" as const }
                          : null),
                      }
                    : undefined;
                  return (
                    <td
                      key={c}
                      rowSpan={cell.rowSpan}
                      colSpan={cell.colSpan}
                      className={[
                        cell.numeric || value?.numeric ? "n" : "",
                        !cell.text && cell.formula && !value ? "fm" : "",
                        selected && selected.r === r && selected.c === c ? "sel" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={
                        widths
                          ? {
                              height: "auto",
                              maxWidth: "none",
                              textOverflow: "clip",
                              ...(sticky ? { ...sticky, background: "#fff" } : null),
                              ...cell.style,
                              ...valueStyle,
                            }
                          : valueStyle
                      }
                      onClick={() => onSelect?.({ r, c })}
                      title={cell.formula || cell.text}
                    >
                      <CellContent cell={cell} unclipped={!!widths} computed={value} />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface Props {
  jobId: string;
  /** Shown in the title bar until the real file name arrives. */
  fileName?: string;
  /** Inline height in px; the full-screen view always fills the viewport. */
  height?: number;
  /** Start in the full-screen view (used by "Abrir" links in tables). */
  startBig?: boolean;
  /** Called when the full-screen view is closed and it was the only view. */
  onClose?: () => void;
}

export function SpreadsheetWindow({
  jobId,
  fileName,
  height = 420,
  startBig = false,
  onClose,
}: Props) {
  const [big, setBig] = useState(startBig);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [selected, setSelected] = useState<{ r: number; c: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  const { data, isLoading, error } = useWorkbook(jobId, true);
  const sheet = data?.sheets[sheetIndex];
  const { data: computed } = useFormulaValues(jobId, data);

  const closeBig = useCallback(() => {
    if (startBig) {
      onClose?.();
    } else {
      setBig(false);
    }
  }, [startBig, onClose]);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeBig();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [big, closeBig]);

  useEffect(() => {
    setSelected(null);
    gridRef.current?.scrollTo(0, 0);
  }, [sheetIndex]);

  const title = data?.filename || fileName || "Excel";

  const formulaBar = useMemo(() => {
    if (!sheet || !selected) return { ref: "A1", value: "" };
    const cell = sheet.rows[selected.r]?.[selected.c];
    return {
      ref: `${colLetter(selected.c)}${selected.r + 1}`,
      value: cell?.formula || cell?.text || "",
    };
  }, [sheet, selected]);

  const body = () => {
    if (isLoading) {
      return (
        <div className="grid" ref={gridRef}>
          <table>
            <tbody>
              {Array.from({ length: 12 }).map((_, r) => (
                <tr key={r} className="skel">
                  <td className="rn">{r + 1}</td>
                  {Array.from({ length: 8 }).map((__, c) => (
                    <td key={c} style={{ minWidth: 110 }} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (error) {
      return (
        <div className="state">
          <p>
            No se pudo abrir este Excel aquí:{" "}
            {error instanceof Error ? error.message : "error desconocido"}.
          </p>
          <p style={{ marginTop: 12 }}>
            <button
              className="ak-ghost"
              type="button"
              onClick={() => apiClient.downloadExcel(jobId).then((r) =>
                r.success && r.blob ? saveBlob(r.blob, r.filename || title) : undefined,
              )}
            >
              Descargar
            </button>
          </p>
        </div>
      );
    }
    if (data?.tooBig) {
      return (
        <div className="state">
          <p>Este Excel es muy grande para verlo aquí.</p>
          <p style={{ marginTop: 12 }}>
            <button
              className="ak-ghost"
              type="button"
              onClick={() => saveBlob(data.blob, data.filename)}
            >
              Descargar
            </button>
          </p>
        </div>
      );
    }
    if (!sheet || sheet.rows.length === 0) {
      return <div className="state">Esta hoja está vacía.</div>;
    }
    return (
      <SheetGridTable
        sheet={sheet}
        computed={computed}
        selected={selected}
        onSelect={setSelected}
        gridRef={gridRef}
      />
    );
  };

  const truncNote = sheet && (sheet.truncatedRows || sheet.truncatedCols)
    ? `vista de las primeras ${MAX_ROWS} filas · descarga el archivo para verlo completo`
    : "← cambia de hoja · desliza →";

  const win = (
    <div className="ak-win" style={big ? undefined : { height }}>
      <div className="tb">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="fnm">{title}</span>
        <button
          type="button"
          onClick={() =>
            data?.blob
              ? saveBlob(data.blob, data.filename)
              : apiClient
                  .downloadExcel(jobId)
                  .then((r) =>
                    r.success && r.blob ? saveBlob(r.blob, r.filename || title) : undefined,
                  )
          }
        >
          Descargar
        </button>
        <button type="button" onClick={() => (big ? closeBig() : setBig(true))}>
          {big ? "Cerrar ✕" : "Abrir en grande ⤢"}
        </button>
      </div>
      <div className="fx">
        <span className="ref">{formulaBar.ref}</span>
        <span className="f">{formulaBar.value || "fx"}</span>
      </div>
      {body()}
      <div className="tabs">
        {(data?.sheets || []).map((s, i) => (
          <span
            key={s.name}
            className={i === sheetIndex ? "on" : ""}
            onClick={() => setSheetIndex(i)}
          >
            {s.name}
          </span>
        ))}
        {data?.sheets?.length ? <span className="st">{truncNote}</span> : null}
      </div>
    </div>
  );

  if (big) {
    if (!mounted) return null;
    return createPortal(
      <div
        className="ak-ov"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeBig();
        }}
      >
        {win}
      </div>,
      document.body,
    );
  }

  return win;
}
