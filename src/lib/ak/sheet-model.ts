/**
 * The preview's sheet model: what a spreadsheet window renders, and the
 * readers that produce it.
 *
 * Two sources feed the same renderer (`renderSheet`): an .xlsx read with
 * ExcelJS (old jobs' files, `readWorkbookStyled`) and a workbook spec built in
 * the browser (`sheet-from-spec.ts`). Both are reduced to the same cell model
 * (`SourceCell`, the subset of ExcelJS's cell the preview uses), so a sheet
 * looks the same whichever way it arrives.
 *
 * No React and no DOM here: this module also runs inside the Excel Web Worker.
 */

import type { CSSProperties } from "react";
import type {
  Alignment as ExcelAlignment,
  Border as ExcelBorder,
  Borders as ExcelBorders,
  Cell as ExcelCell,
  Color as ExcelColor,
  Fill as ExcelFill,
  Font as ExcelFont,
} from "exceljs";
// Type-only: the engine itself is imported with await import(), so nothing of
// it is downloaded until a preview needs it.
import type { CellValue, EvalSource, GridCell, SheetGrid, TableDef } from "@/lib/ak/formula-eval";

/** Above this the file is not parsed in the browser: it is offered as a download. */
export const MAX_PARSE_BYTES = 15 * 1024 * 1024;
/**
 * Caps of a job's file read with ExcelJS or SheetJS, where every shown cell is
 * built up front. A workbook built in the browser has no cap: its rows are
 * built as they scroll into view.
 */
export const MAX_ROWS = 400;
export const MAX_COLS = 60;

/** Rows of a lazily built sheet kept in memory; the grid shows a few dozen at a time. */
const ROW_CACHE_SIZE = 500;

/** Excel's default column width (characters) and row height (points). */
const DEFAULT_COL_WIDTH = 8.43;
export const DEFAULT_ROW_HEIGHT_PT = 15;
/** Height of the column-letter header row, where frozen rows start sticking. */
export const LETTER_ROW_PX = 23;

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
  /** Rows the preview shows: all of the sheet's rows, less `truncatedRows`. */
  rowCount: number;
  cols: number;
  /** The cells of row `r` (0-based, below `rowCount`), built on first use. */
  row(r: number): Cell[];
  /** Merged ranges taller than one row, as [first row, last row]. */
  rowSpans: [number, number][];
  truncatedRows: number;
  truncatedCols: number;
  /** Column widths in px; absent when the file gives no layout (SheetJS fallback). */
  colWidths?: number[];
  rowHeights?: number[];
  /** Rows frozen at the top of the sheet ("Inmovilizar paneles"). */
  frozenRows?: number;
}

/** A sheet whose cells are all built already. */
export function sheetFromRows(
  meta: Omit<Sheet, "rowCount" | "row" | "rowSpans">,
  rows: Cell[][],
): Sheet {
  const rowSpans: [number, number][] = [];
  rows.forEach((row, r) => {
    for (const cell of row) {
      if (cell.rowSpan && cell.rowSpan > 1) rowSpans.push([r, r + cell.rowSpan - 1]);
    }
  });
  return { ...meta, rowCount: rows.length, row: (r) => rows[r] ?? [], rowSpans };
}


export function colLetter(index: number): string {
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
export function cssColor(color: Partial<ExcelColor> | undefined): string | undefined {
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

export function formatValue(value: unknown, fmt: string | undefined): { text: string; color?: string; numeric: boolean } {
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

/**
 * A cell as the renderer reads it: the subset of ExcelJS's cell model the
 * preview uses. An ExcelJS cell is one as it is; the spec reader builds them.
 *
 * `kind` mirrors ExcelJS's value types: "null" is a cell that exists only for
 * its style, "merge" one covered by a merged range (its `master` is the
 * range's top-left cell, 0-based), "formula" carries `formula` (no leading
 * "=") and its cached `result`.
 */
export interface SourceCell {
  kind: "null" | "value" | "formula" | "merge";
  value?: unknown;
  formula?: string;
  result?: unknown;
  numFmt?: string;
  font?: Partial<ExcelFont>;
  fill?: ExcelFill;
  border?: Partial<ExcelBorders>;
  alignment?: Partial<ExcelAlignment>;
  hyperlink?: string;
  master?: { row: number; col: number };
}

export function borderCss(edge: Partial<ExcelBorder> | undefined): string | undefined {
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
  cell: SourceCell,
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
export function colWidthPx(width: number | undefined): number {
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
export function parseRangeRef(ref: string): { r1: number; c1: number; r2: number; c2: number } | undefined {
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
  const targets: FormulaTarget[] = [];
  for (const sheet of sheets) {
    for (let r = 0; r < sheet.rowCount; r++) {
      const row = sheet.row(r);
      for (let c = 0; c < row.length; c++) {
        if (row[c].formula) targets.push({ sheet: sheet.name, r, c, numFmt: row[c].numFmt });
      }
    }
  }
  return computeFormulaTargets(targets, source);
}

/** A formula cell to compute, with the number format its value is shown in. */
export interface FormulaTarget {
  sheet: string;
  r: number;
  c: number;
  numFmt?: string;
}

/** The value of each given formula cell; see computeFormulaValues. */
export async function computeFormulaTargets(
  targets: Iterable<FormulaTarget>,
  source: EvalSource,
): Promise<{ values: Map<string, ComputedCell>; stats: FormulaStats[] }> {
  const { createEvaluator } = await import("@/lib/ak/formula-eval");
  const evaluator = createEvaluator(source);
  const values = new Map<string, ComputedCell>();
  const reasons = new Map<string, number>();
  const bySheet = new Map<string, FormulaStats>();

  for (const { sheet, r, c, numFmt } of targets) {
    let stat = bySheet.get(sheet);
    if (!stat) bySheet.set(sheet, (stat = { sheet, computed: 0, text: 0 }));
    const value = evaluator.evaluate(sheet, r, c);
    if (value === undefined) {
      stat.text++;
      const reason = evaluator.lastReason() ?? "unknown";
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      continue;
    }
    values.set(computedKey(sheet, r, c), formatValue(value, numFmt));
    stat.computed++;
  }
  const stats = [...bySheet.values()];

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

/**
 * One sheet as the renderer reads it, whatever it was read from. Rows and
 * columns are 0-based; `rowCount`/`columnCount` are the sheet's full extent
 * the way ExcelJS counts it (the view is capped at MAX_ROWS x MAX_COLS).
 */
export interface SheetSource {
  name: string;
  rowCount: number;
  columnCount: number;
  cell(r: number, c: number): SourceCell | undefined;
  /** Width in characters, undefined for the default width. */
  colWidth(c: number): number | undefined;
  colHidden(c: number): boolean;
  /** Height in points, undefined for the default height. */
  rowHeight(r: number): number | undefined;
  defaultColWidth?: number;
  defaultRowHeight?: number;
  /** Rows above the frozen split, 0 when the sheet freezes none. */
  frozenRows: number;
  /**
   * The sheet's merged ranges as [first row, first col, last row, last col],
   * 0-based, when the source knows them; otherwise they are found by scanning
   * the shown cells.
   */
  merges?: [number, number, number, number][];
}

export interface RenderOptions {
  /** Rows and columns shown at most; the rest is counted as truncated. */
  maxRows?: number;
  maxCols?: number;
  /** Build each row when it is first asked for, instead of all of them now. */
  lazy?: boolean;
}

/**
 * The styled view of one sheet. By default capped at MAX_ROWS x MAX_COLS and
 * built at once (the source can then be dropped); `lazy` keeps the source and
 * builds rows on demand, which is what lets an uncapped sheet open at once.
 */
export function renderSheet(src: SheetSource, options: RenderOptions = {}): Sheet {
  const { maxRows = MAX_ROWS, maxCols = MAX_COLS, lazy = false } = options;
  const totalRows = src.rowCount;
  const totalCols = src.columnCount;
  if (totalRows === 0 || totalCols === 0) {
    return sheetFromRows({ name: src.name, cols: 0, truncatedRows: 0, truncatedCols: 0 }, []);
  }
  const nRows = Math.min(totalRows, maxRows);
  const nCols = Math.min(totalCols, maxCols);
  const get = (r: number, c: number) => src.cell(r, c);

  // Merged ranges, clipped to the shown area.
  const spans = new Map<string, { r: number; c: number; bottom: number; right: number }>();
  if (src.merges) {
    for (const [r1, c1, r2, c2] of src.merges) {
      if (r1 >= nRows || c1 >= nCols) continue;
      const bottom = Math.min(r2, nRows - 1);
      const right = Math.min(c2, nCols - 1);
      if (bottom === r1 && right === c1) continue;
      spans.set(`${r1}:${c1}`, { r: r1, c: c1, bottom, right });
    }
  } else {
    // Found through the cells they cover.
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nCols; c++) {
        const cell = get(r, c);
        if (!cell || cell.kind !== "merge" || !cell.master) continue;
        const mr = cell.master.row;
        const mc = cell.master.col;
        const key = `${mr}:${mc}`;
        const span = spans.get(key) ?? { r: mr, c: mc, bottom: mr, right: mc };
        span.bottom = Math.max(span.bottom, r);
        span.right = Math.max(span.right, c);
        spans.set(key, span);
      }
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

  const merged = spans.size > 0;
  const buildRow = (r: number): Cell[] => {
    const out: Cell[] = [];
    for (let c = 0; c < nCols; c++) {
      if (merged && covered.has(`${r}:${c}`)) {
        out.push({ text: "", numeric: false, covered: true });
        continue;
      }
      const cell = get(r, c);
      const span = merged ? spanAt.get(`${r}:${c}`) : undefined;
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
      if (cell.kind === "formula") {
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
    return out;
  };

  const colWidths = Array.from({ length: nCols }, (_, c) =>
    src.colHidden(c) ? 0 : colWidthPx(src.colWidth(c) ?? src.defaultColWidth),
  );
  const defaultRowPt = src.defaultRowHeight || DEFAULT_ROW_HEIGHT_PT;
  const rowHeights = Array.from({ length: nRows }, (_, r) => {
    const h = src.rowHeight(r);
    return Math.round(((h && h > 0 ? h : defaultRowPt) * 4) / 3);
  });
  const meta = {
    name: src.name,
    cols: nCols,
    truncatedRows: Math.max(0, totalRows - maxRows),
    truncatedCols: Math.max(0, totalCols - maxCols),
    colWidths,
    rowHeights,
    frozenRows: Math.min(src.frozenRows, nRows),
  };

  if (!lazy) {
    return sheetFromRows(meta, Array.from({ length: nRows }, (_, r) => buildRow(r)));
  }

  // Least recently used rows are dropped past ROW_CACHE_SIZE; a row asked for
  // again is rebuilt identical.
  const cache = new Map<number, Cell[]>();
  const rowSpans: [number, number][] = [];
  for (const s of spans.values()) if (s.bottom > s.r) rowSpans.push([s.r, s.bottom]);
  return {
    ...meta,
    rowCount: nRows,
    rowSpans,
    row(r) {
      if (r < 0 || r >= nRows) return [];
      let out = cache.get(r);
      if (out) {
        cache.delete(r);
      } else {
        out = buildRow(r);
        if (cache.size >= ROW_CACHE_SIZE) cache.delete(cache.keys().next().value as number);
      }
      cache.set(r, out);
      return out;
    },
  };
}

export async function parseWorkbookStyled(buffer: ArrayBuffer): Promise<Sheet[]> {
  return (await readWorkbookStyled(buffer)).sheets;
}

/** An ExcelJS worksheet as a SheetSource. */
function excelJsSource(
  ws: InstanceType<ExcelJSModule["Workbook"]>["worksheets"][number],
  ValueType: ExcelJSModule["ValueType"],
): SheetSource {
  const cache = new Map<string, SourceCell | undefined>();
  const toSource = (cell: ExcelCell): SourceCell => {
    const kind: SourceCell["kind"] =
      cell.type === ValueType.Merge
        ? "merge"
        : cell.type === ValueType.Formula
          ? "formula"
          : cell.type === ValueType.Null
            ? "null"
            : "value";
    return {
      kind,
      value: cell.value,
      formula: kind === "formula" ? cell.formula : undefined,
      result: kind === "formula" ? cell.result : undefined,
      numFmt: cell.numFmt,
      font: cell.font,
      fill: cell.fill,
      border: cell.border,
      alignment: cell.alignment,
      hyperlink: cell.hyperlink,
      master:
        kind === "merge"
          ? { row: Number(cell.master.row) - 1, col: Number(cell.master.col) - 1 }
          : undefined,
    };
  };
  const view = ws.views?.[0] as { state?: string; ySplit?: number } | undefined;
  return {
    name: ws.name,
    rowCount: ws.rowCount,
    columnCount: ws.columnCount,
    cell(r, c) {
      const key = `${r}:${c}`;
      if (cache.has(key)) return cache.get(key);
      const cell = ws.findRow(r + 1)?.findCell(c + 1);
      const out = cell ? toSource(cell) : undefined;
      cache.set(key, out);
      return out;
    },
    colWidth: (c) => ws.getColumn(c + 1).width,
    colHidden: (c) => !!ws.getColumn(c + 1).hidden,
    rowHeight: (r) => ws.findRow(r + 1)?.height,
    defaultColWidth: ws.properties.defaultColWidth,
    defaultRowHeight: ws.properties.defaultRowHeight,
    frozenRows: view?.state === "frozen" && view.ySplit ? Math.floor(view.ySplit) : 0,
  };
}

export async function readWorkbookStyled(
  buffer: ArrayBuffer,
  options?: RenderOptions,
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
    .map((ws) => renderSheet(excelJsSource(ws, ValueType), options));

  return { sheets, evalSource: buildEvalSource(wb, ValueType, dateToSerial) };
}
