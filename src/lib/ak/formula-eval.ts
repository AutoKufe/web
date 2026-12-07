/**
 * Formula evaluator for the Excel preview.
 *
 * Core writes the reports' totals as live formulas with no cached value: Excel
 * computes them when the file opens, so the preview had nothing to show but the
 * formula text. This evaluates them in the browser, over the workbook's own
 * data, so the preview shows the same numbers Excel does.
 *
 * It covers the subset the reports use -- SUMIFS/SUMIF, SUM, SUBTOTAL, IFERROR,
 * DATE, arithmetic and comparisons between cells, and Excel structured table
 * references (`Tabla_Ingresos[IVA 19%]`) -- and nothing else. Anything outside
 * that subset raises `UnsupportedFormula`, which the caller renders as the
 * formula text it showed before: a cell is either the number Excel would show
 * or the formula, never a guess.
 *
 * Two kinds of failure are kept apart on purpose:
 *   - an Excel error value (#VALUE!, #DIV/0!, ...) is a value the sheet itself
 *     produces, so IFERROR catches it, exactly as in Excel;
 *   - `UnsupportedFormula` means this evaluator does not know what the formula
 *     means. It is NOT catchable by IFERROR -- `IFERROR(FOO(),0)` must not
 *     become 0 when FOO is unknown -- and it aborts the cell.
 *
 * Dates are Excel serial numbers (1900 system, the same base the preview's own
 * date rendering uses), so a date cell and `DATE(2026,1,1)` compare directly.
 */

/** A literal cell value. Dates arrive as Excel serial numbers. */
export type CellValue = number | string | boolean | null;

export interface GridCell {
  /** The cached value, when the file carries one. */
  value: CellValue;
  /** The formula without its leading "=", when the cell is a formula. */
  formula?: string;
  /**
   * The cell already holds an Excel error (#VALUE!, ...). Kept apart from a
   * blank so a sum over it fails the way Excel's does instead of quietly
   * dropping a row.
   */
  error?: string;
}

/** One sheet's full data, uncapped: a total over a sheet must see every row. */
export interface SheetGrid {
  name: string;
  /** cells[row][col], 0-based; holes are allowed. */
  cells: (GridCell | undefined)[][];
}

/** An Excel table ("Tabla_Ingresos"), in 0-based coordinates of its sheet. */
export interface TableDef {
  name: string;
  sheet: string;
  /** Column names in sheet order, starting at `firstCol`. */
  headers: string[];
  headerRow?: number;
  firstDataRow: number;
  lastDataRow: number;
  firstCol: number;
  totalsRow?: number;
}

export interface EvalSource {
  sheets: SheetGrid[];
  tables: TableDef[];
}

/** The evaluator does not know what this formula means. Never shown as a value. */
export class UnsupportedFormula extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFormula";
  }
}

/** An Excel error value, the kind IFERROR catches. */
class ExcelError {
  constructor(readonly code: string) {}
}

const VALUE_ERROR = new ExcelError("#VALUE!");
const DIV0_ERROR = new ExcelError("#DIV/0!");
const REF_ERROR = new ExcelError("#REF!");
const NA_ERROR = new ExcelError("#N/A");

interface RangeValue {
  kind: "range";
  sheet: string;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

type Value = CellValue | ExcelError | RangeValue;

function isRange(v: Value): v is RangeValue {
  return typeof v === "object" && v !== null && (v as RangeValue).kind === "range";
}

function isError(v: unknown): v is ExcelError {
  return v instanceof ExcelError;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** Excel serial 25569 is 1970-01-01, the epoch the preview's date rendering uses. */
const SERIAL_EPOCH_OFFSET = 25569;
const MS_PER_DAY = 86400 * 1000;

export function dateToSerial(date: Date): number {
  return date.getTime() / MS_PER_DAY + SERIAL_EPOCH_OFFSET;
}

function serialFromYmd(year: number, month: number, day: number): number {
  // Excel's DATE rolls months and days over, and treats a 2-digit year as 19xx/20xx.
  const y = year < 0 ? NaN : year < 1900 ? year + 1900 : year;
  if (!Number.isFinite(y)) return NaN;
  return Date.UTC(y, month - 1, day) / MS_PER_DAY + SERIAL_EPOCH_OFFSET;
}

// ---------------------------------------------------------------------------
// Coercion
// ---------------------------------------------------------------------------

/** Excel's General rendering of a number, as "&" and text comparisons see it. */
function numberToText(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  return String(parseFloat(value.toPrecision(15)));
}

function toText(value: CellValue): string {
  if (value === null) return "";
  if (typeof value === "number") return numberToText(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return value;
}

/** A text that is entirely a number, the way Excel coerces "1.234" in arithmetic. */
function textAsNumber(text: string): number | undefined {
  const t = text.trim();
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

function toNumber(value: CellValue): number | ExcelError {
  if (value === null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const n = textAsNumber(value);
  return n === undefined ? VALUE_ERROR : n;
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

function colFromLetters(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const A1_RE = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})$/;

function parseA1(text: string): { row: number; col: number } | undefined {
  const m = A1_RE.exec(text);
  if (!m) return undefined;
  return { row: Number(m[2]) - 1, col: colFromLetters(m[1]) };
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = "num" | "str" | "op" | "name" | "ref" | "struct" | "(" | ")" | "," | ":";

interface Token {
  type: TokenType;
  text: string;
  /** For a "ref" token: the sheet it names, when it is sheet-qualified. */
  sheet?: string;
  /** For a "struct" token: the table name and the bracketed selector. */
  table?: string;
  selector?: string;
}

const OPERATORS = ["<=", ">=", "<>", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%"];

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const isNameStart = (ch: string) => /[A-Za-z_\\¡-￿]/.test(ch);
  const isNameChar = (ch: string) => /[A-Za-z0-9_.\\¡-￿]/.test(ch);

  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (ch === '"') {
      let out = "";
      i++;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            out += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        out += src[i++];
      }
      tokens.push({ type: "str", text: out });
      continue;
    }
    if (ch === "'") {
      // 'Sheet Name'!A1 -- a quoted sheet name.
      let name = "";
      i++;
      while (i < src.length) {
        if (src[i] === "'") {
          if (src[i + 1] === "'") {
            name += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        name += src[i++];
      }
      if (src[i] !== "!") throw new UnsupportedFormula(`quoted name without "!": '${name}'`);
      i++;
      let ref = "";
      while (i < src.length && /[A-Za-z0-9$]/.test(src[i])) ref += src[i++];
      tokens.push({ type: "ref", text: ref, sheet: name });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let out = "";
      while (i < src.length && /[0-9.]/.test(src[i])) out += src[i++];
      if (/[eE]/.test(src[i] ?? "") && /[0-9+-]/.test(src[i + 1] ?? "")) {
        out += src[i++];
        if (/[+-]/.test(src[i])) out += src[i++];
        while (i < src.length && /[0-9]/.test(src[i])) out += src[i++];
      }
      tokens.push({ type: "num", text: out });
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "(", text: ch });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: ")", text: ch });
      i++;
      continue;
    }
    if (ch === "," || ch === ";") {
      tokens.push({ type: ",", text: "," });
      i++;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: ":", text: ch });
      i++;
      continue;
    }
    if (ch === "#") {
      // #REF!, #VALUE!, #NAME? ... written into the formula itself.
      throw new UnsupportedFormula("error literal in the formula");
    }
    if (ch === "$" || isNameStart(ch)) {
      let out = "";
      while (i < src.length && (isNameChar(src[i]) || src[i] === "$")) out += src[i++];
      if (src[i] === "[") {
        // Structured reference: Table[Col], Table[[#Data],[Col]], ...
        let depth = 0;
        let selector = "";
        while (i < src.length) {
          const c = src[i];
          if (c === "[") depth++;
          else if (c === "]") depth--;
          selector += c;
          i++;
          if (depth === 0) break;
        }
        if (depth !== 0) throw new UnsupportedFormula("unbalanced [] in a table reference");
        tokens.push({ type: "struct", text: out + selector, table: out, selector });
        continue;
      }
      if (src[i] === "!") {
        i++;
        let ref = "";
        while (i < src.length && /[A-Za-z0-9$]/.test(src[i])) ref += src[i++];
        tokens.push({ type: "ref", text: ref, sheet: out.replace(/\\/g, "") });
        continue;
      }
      tokens.push({ type: parseA1(out) ? "ref" : "name", text: out });
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    if (op) {
      tokens.push({ type: "op", text: op });
      i += op.length;
      continue;
    }
    throw new UnsupportedFormula(`unexpected character ${JSON.stringify(ch)}`);
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

type Node =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "ref"; sheet?: string; row: number; col: number }
  | { kind: "range"; sheet?: string; r1: number; c1: number; r2: number; c2: number }
  | { kind: "struct"; table: string; selector: string }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "unary"; op: string; arg: Node }
  | { kind: "binary"; op: string; left: Node; right: Node }
  | { kind: "percent"; arg: Node };

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.comparison();
    if (this.pos < this.tokens.length) {
      throw new UnsupportedFormula(`trailing token ${this.tokens[this.pos].text}`);
    }
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private eatOp(...ops: string[]): string | undefined {
    const t = this.peek();
    if (t && t.type === "op" && ops.includes(t.text)) {
      this.pos++;
      return t.text;
    }
    return undefined;
  }

  private expect(type: TokenType): Token {
    const t = this.peek();
    if (!t || t.type !== type) throw new UnsupportedFormula(`expected ${type}`);
    this.pos++;
    return t;
  }

  private comparison(): Node {
    let left = this.concat();
    for (;;) {
      const op = this.eatOp("=", "<>", "<=", ">=", "<", ">");
      if (!op) return left;
      left = { kind: "binary", op, left, right: this.concat() };
    }
  }

  private concat(): Node {
    let left = this.additive();
    for (;;) {
      const op = this.eatOp("&");
      if (!op) return left;
      left = { kind: "binary", op, left, right: this.additive() };
    }
  }

  private additive(): Node {
    let left = this.multiplicative();
    for (;;) {
      const op = this.eatOp("+", "-");
      if (!op) return left;
      left = { kind: "binary", op, left, right: this.multiplicative() };
    }
  }

  private multiplicative(): Node {
    let left = this.power();
    for (;;) {
      const op = this.eatOp("*", "/");
      if (!op) return left;
      left = { kind: "binary", op, left, right: this.power() };
    }
  }

  private power(): Node {
    const left = this.unary();
    const op = this.eatOp("^");
    if (!op) return left;
    return { kind: "binary", op, left, right: this.power() };
  }

  private unary(): Node {
    const op = this.eatOp("-", "+");
    if (op) return op === "-" ? { kind: "unary", op, arg: this.unary() } : this.unary();
    return this.postfix();
  }

  private postfix(): Node {
    let node = this.primary();
    while (this.eatOp("%")) node = { kind: "percent", arg: node };
    return node;
  }

  private primary(): Node {
    const t = this.peek();
    if (!t) throw new UnsupportedFormula("formula ends early");
    if (t.type === "num") {
      this.pos++;
      return { kind: "num", value: Number(t.text) };
    }
    if (t.type === "str") {
      this.pos++;
      return { kind: "str", value: t.text };
    }
    if (t.type === "(") {
      this.pos++;
      const node = this.comparison();
      this.expect(")");
      return node;
    }
    if (t.type === "struct") {
      this.pos++;
      return { kind: "struct", table: t.table!, selector: t.selector! };
    }
    if (t.type === "ref") {
      this.pos++;
      const start = parseA1(t.text);
      if (!start) throw new UnsupportedFormula(`not a cell reference: ${t.text}`);
      if (this.peek()?.type === ":") {
        this.pos++;
        const next = this.expect("ref");
        if (next.sheet && next.sheet !== t.sheet) {
          throw new UnsupportedFormula("a range across two sheets");
        }
        const end = parseA1(next.text);
        if (!end) throw new UnsupportedFormula(`not a cell reference: ${next.text}`);
        return {
          kind: "range",
          sheet: t.sheet,
          r1: Math.min(start.row, end.row),
          c1: Math.min(start.col, end.col),
          r2: Math.max(start.row, end.row),
          c2: Math.max(start.col, end.col),
        };
      }
      return { kind: "ref", sheet: t.sheet, row: start.row, col: start.col };
    }
    if (t.type === "name") {
      const upper = t.text.toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") {
        this.pos++;
        // TRUE/FALSE may be written with or without parentheses.
        if (this.peek()?.type === "(") {
          this.pos++;
          this.expect(")");
        }
        return { kind: "bool", value: upper === "TRUE" };
      }
      this.pos++;
      if (this.peek()?.type !== "(") {
        throw new UnsupportedFormula(`defined name "${t.text}"`);
      }
      this.pos++;
      const args: Node[] = [];
      if (this.peek()?.type !== ")") {
        for (;;) {
          args.push(this.comparison());
          if (this.peek()?.type === ",") {
            this.pos++;
            continue;
          }
          break;
        }
      }
      this.expect(")");
      return { kind: "call", name: upper, args };
    }
    throw new UnsupportedFormula(`unexpected token ${t.text}`);
  }
}

// ---------------------------------------------------------------------------
// SUMIFS / COUNTIFS criteria
// ---------------------------------------------------------------------------

type Comparison = "=" | "<>" | "<" | "<=" | ">" | ">=";

interface Criterion {
  op: Comparison;
  /** Compared as a number when set, as text otherwise. */
  number?: number;
  text?: string;
  /** The text carries * or ? and is matched as a pattern (only for = and <>). */
  pattern?: RegExp;
}

function wildcardToRegExp(text: string): RegExp | undefined {
  if (!/[*?]/.test(text.replace(/~[*?~]/g, ""))) return undefined;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "~" && (text[i + 1] === "*" || text[i + 1] === "?" || text[i + 1] === "~")) {
      out += text[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      continue;
    }
    if (ch === "*") {
      out += ".*";
      continue;
    }
    if (ch === "?") {
      out += ".";
      continue;
    }
    out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`, "i");
}

function parseCriterion(raw: CellValue): Criterion {
  if (typeof raw === "number") return { op: "=", number: raw };
  if (typeof raw === "boolean") return { op: "=", text: raw ? "TRUE" : "FALSE" };
  if (raw === null) return { op: "=", text: "" };
  let text = raw;
  let op: Comparison = "=";
  for (const candidate of ["<=", ">=", "<>", "=", "<", ">"] as Comparison[]) {
    if (text.startsWith(candidate)) {
      op = candidate;
      text = text.slice(candidate.length);
      break;
    }
  }
  const n = textAsNumber(text);
  if (n !== undefined && text.trim() !== "") return { op, number: n };
  if (op === "=" || op === "<>") {
    const pattern = wildcardToRegExp(text);
    if (pattern) return { op, text, pattern };
  }
  return { op, text };
}

function matchesCriterion(value: CellValue, criterion: Criterion): boolean {
  const { op } = criterion;
  if (criterion.number !== undefined) {
    const target = criterion.number;
    let n: number | undefined;
    if (typeof value === "number") n = value;
    else if (typeof value === "string") n = textAsNumber(value);
    else if (typeof value === "boolean") n = undefined;
    if (n === undefined) return op === "<>";
    switch (op) {
      case "=": return n === target;
      case "<>": return n !== target;
      case "<": return n < target;
      case "<=": return n <= target;
      case ">": return n > target;
      case ">=": return n >= target;
    }
  }
  const target = criterion.text ?? "";
  if (target === "" && (op === "=" || op === "<>")) {
    // "=" with an empty criterion matches blank cells.
    const blank = value === null || value === "";
    return op === "=" ? blank : !blank;
  }
  if (typeof value === "number" || value === null) {
    // A number never equals a text criterion, and is never ordered against one.
    return op === "<>";
  }
  const text = toText(value);
  if (criterion.pattern) {
    const hit = criterion.pattern.test(text);
    return op === "=" ? hit : !hit;
  }
  const a = text.toUpperCase();
  const b = target.toUpperCase();
  switch (op) {
    case "=": return a === b;
    case "<>": return a !== b;
    case "<": return a < b;
    case "<=": return a <= b;
    case ">": return a > b;
    case ">=": return a >= b;
  }
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

/** A range's values, plus the "=" indexes built over them on demand. */
interface RangeData {
  values: (CellValue | ExcelError)[];
  hasError: boolean;
  numbers?: Map<number, number[]>;
  texts?: Map<string, number[]>;
}

export interface Evaluator {
  /**
   * The value of the formula in `sheet`!(row, col), 0-based, or undefined when
   * it cannot be computed: an unsupported formula, an error value, or a
   * dependency that itself cannot be computed.
   */
  evaluate(sheet: string, row: number, col: number): number | string | boolean | undefined;
  /** Why the last `evaluate` returned undefined, for the console. */
  lastReason(): string | undefined;
}

export function createEvaluator(source: EvalSource): Evaluator {
  const sheets = new Map<string, SheetGrid>();
  for (const s of source.sheets) sheets.set(s.name.toUpperCase(), s);
  const tables = new Map<string, TableDef>();
  for (const t of source.tables) tables.set(t.name.toUpperCase(), t);

  const parsed = new Map<string, Node>();
  const memo = new Map<string, Value>();
  const computing = new Set<string>();
  const ranges = new Map<string, RangeData>();
  let circularHits = 0;
  let reason: string | undefined;

  const key = (sheet: string, row: number, col: number) => `${sheet.toUpperCase()}!${row}:${col}`;

  function grid(name: string): SheetGrid | undefined {
    return sheets.get(name.toUpperCase());
  }

  function rawCell(sheet: string, row: number, col: number): GridCell | undefined {
    return grid(sheet)?.cells[row]?.[col];
  }

  /** The value of one cell, computing its formula first when it has one. */
  function cellValue(sheet: string, row: number, col: number): CellValue | ExcelError {
    const g = grid(sheet);
    if (!g) return REF_ERROR;
    const cell = g.cells[row]?.[col];
    if (!cell) return null;
    if (cell.formula === undefined) {
      return cell.error ? new ExcelError(cell.error) : cell.value;
    }
    const k = key(g.name, row, col);
    const cached = memo.get(k);
    if (cached !== undefined) return isRange(cached) ? REF_ERROR : cached;
    if (computing.has(k)) {
      circularHits++;
      return REF_ERROR; // circular reference
    }
    computing.add(k);
    try {
      const value = reduce(evalNode(parseFormula(cell.formula), g.name, row));
      const scalar = isRange(value) ? REF_ERROR : value;
      memo.set(k, scalar);
      return scalar;
    } finally {
      computing.delete(k);
    }
  }

  function parseFormula(formula: string): Node {
    const cached = parsed.get(formula);
    if (cached) return cached;
    const node = new Parser(tokenize(formula)).parse();
    parsed.set(formula, node);
    return node;
  }

  /** A range to a single value: a 1x1 range is its cell, anything else #VALUE!. */
  function reduce(value: Value): CellValue | ExcelError {
    if (!isRange(value)) return value;
    if (value.r1 === value.r2 && value.c1 === value.c2) {
      return cellValue(value.sheet, value.r1, value.c1);
    }
    return VALUE_ERROR;
  }

  function structRange(table: TableDef, selector: string, currentRow: number): RangeValue {
    // Strip the outer [ ] and normalise [[#Data],[Col]] to its parts.
    const inner = selector.slice(1, -1).trim();
    const parts: string[] = [];
    if (inner.startsWith("[")) {
      const re = /\[([^\]]*)\]/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(inner))) parts.push(m[1].trim());
    } else {
      parts.push(inner);
    }

    let thisRow = false;
    let section: "data" | "all" | "headers" | "totals" = "data";
    const names: string[] = [];
    for (const part of parts) {
      const tag = part.toLowerCase();
      if (tag === "#data") section = "data";
      else if (tag === "#all") section = "all";
      else if (tag === "#headers") section = "headers";
      else if (tag === "#totals") section = "totals";
      else if (tag === "#this row") thisRow = true;
      else if (part.startsWith("@")) {
        thisRow = true;
        if (part.length > 1) names.push(part.slice(1).trim());
      } else names.push(part);
    }
    if (names.length > 1) throw new UnsupportedFormula(`a column span in ${table.name}${selector}`);

    let c1 = table.firstCol;
    let c2 = table.firstCol + table.headers.length - 1;
    if (names.length === 1) {
      const wanted = names[0].replace(/'([[\]#@'])/g, "$1");
      const index = table.headers.findIndex((h) => h.toUpperCase() === wanted.toUpperCase());
      if (index < 0) throw new UnsupportedFormula(`${table.name} has no column "${wanted}"`);
      c1 = table.firstCol + index;
      c2 = c1;
    }

    let r1 = table.firstDataRow;
    let r2 = table.lastDataRow;
    if (thisRow) {
      r1 = currentRow;
      r2 = currentRow;
    } else if (section === "headers") {
      if (table.headerRow === undefined) throw new UnsupportedFormula(`${table.name} has no header row`);
      r1 = table.headerRow;
      r2 = table.headerRow;
    } else if (section === "totals") {
      if (table.totalsRow === undefined) throw new UnsupportedFormula(`${table.name} has no totals row`);
      r1 = table.totalsRow;
      r2 = table.totalsRow;
    } else if (section === "all") {
      r1 = table.headerRow ?? table.firstDataRow;
      r2 = table.totalsRow ?? table.lastDataRow;
    }
    return { kind: "range", sheet: table.sheet, r1, c1, r2, c2 };
  }

  /**
   * A range's values, read once per evaluator: the workbook does not change
   * while it is evaluated, and the preview's formulas sum the same table
   * columns hundreds of times.
   */
  function rangeData(range: RangeValue): RangeData {
    const g = grid(range.sheet);
    const k = `${g ? g.name.toUpperCase() : range.sheet.toUpperCase()}!${range.r1}:${range.c1}:${range.r2}:${range.c2}`;
    const hit = ranges.get(k);
    if (hit) return hit;
    const before = circularHits;
    const values: (CellValue | ExcelError)[] = [];
    let hasError = false;
    for (let r = range.r1; r <= range.r2; r++) {
      const row = g?.cells[r];
      for (let c = range.c1; c <= range.c2; c++) {
        let v: CellValue | ExcelError;
        if (!g) v = REF_ERROR;
        else {
          const cell = row?.[c];
          if (!cell) v = null;
          else if (cell.formula === undefined) v = cell.error ? new ExcelError(cell.error) : cell.value;
          else v = cellValue(g.name, r, c);
        }
        if (isError(v)) hasError = true;
        values.push(v);
      }
    }
    const data: RangeData = { values, hasError };
    // A range read through a circular reference holds a #REF! that is only
    // right for the formula being computed: it is not kept.
    if (circularHits === before) ranges.set(k, data);
    return data;
  }

  function rangeCells(range: RangeValue): (CellValue | ExcelError)[] {
    return rangeData(range).values;
  }

  /**
   * The positions in `data` an "=" criterion matches, through an index built
   * on the range's first use: the same cells matchesCriterion would accept.
   */
  function equalMatches(data: RangeData, criterion: Criterion): number[] {
    if (criterion.number !== undefined) {
      if (!data.numbers) {
        const index = new Map<number, number[]>();
        data.values.forEach((v, i) => {
          const n = typeof v === "number" ? v : typeof v === "string" ? textAsNumber(v) : undefined;
          if (n === undefined) return;
          const list = index.get(n);
          if (list) list.push(i);
          else index.set(n, [i]);
        });
        data.numbers = index;
      }
      return data.numbers.get(criterion.number) ?? [];
    }
    if (!data.texts) {
      const index = new Map<string, number[]>();
      data.values.forEach((v, i) => {
        if (typeof v !== "string" && typeof v !== "boolean") return;
        const key = toText(v).toUpperCase();
        const list = index.get(key);
        if (list) list.push(i);
        else index.set(key, [i]);
      });
      data.texts = index;
    }
    return data.texts.get((criterion.text ?? "").toUpperCase()) ?? [];
  }

  function rangeSize(range: RangeValue): number {
    return (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1);
  }

  /** The numbers a SUM-style argument contributes. */
  function numbersOf(value: Value): number[] | ExcelError {
    if (isError(value)) return value;
    if (isRange(value)) {
      const out: number[] = [];
      for (const cell of rangeCells(value)) {
        if (isError(cell)) return cell;
        // Excel's SUM ignores text and blanks inside a range.
        if (typeof cell === "number") out.push(cell);
      }
      return out;
    }
    const n = toNumber(value);
    return isError(n) ? n : [n];
  }

  function argNumber(value: Value): number | ExcelError {
    const scalar = reduce(value);
    if (isError(scalar)) return scalar;
    return toNumber(scalar);
  }

  function sumIfs(
    sumRange: RangeValue,
    pairs: { range: RangeValue; criterion: Criterion }[],
    count: boolean,
  ): number | ExcelError {
    const size = rangeSize(sumRange);
    for (const p of pairs) {
      if (rangeSize(p.range) !== size) return VALUE_ERROR;
    }
    const sumData = count ? undefined : rangeData(sumRange);
    const sumCells = sumData ? sumData.values : [];
    const critData = pairs.map((p) => rangeData(p.range));
    const critCells = critData.map((d) => d.values);

    // With no error value in any range, the rows an "=" criterion picks
    // through its index give the same total, in the same order, as the scan.
    const indexed = pairs.findIndex(({ criterion: k }) =>
      k.op === "=" &&
      (k.number !== undefined ? Number.isFinite(k.number) : !!k.text && !k.pattern),
    );
    if (indexed >= 0 && !sumData?.hasError && !critData.some((d) => d.hasError)) {
      let total = 0;
      for (const i of equalMatches(critData[indexed], pairs[indexed].criterion)) {
        let ok = true;
        for (let p = 0; p < pairs.length; p++) {
          if (p !== indexed && !matchesCriterion(critCells[p][i] as CellValue, pairs[p].criterion)) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        if (count) {
          total += 1;
          continue;
        }
        const cell = sumCells[i];
        if (typeof cell === "number") total += cell;
      }
      return total;
    }

    let total = 0;
    for (let i = 0; i < size; i++) {
      let ok = true;
      for (let p = 0; p < pairs.length; p++) {
        const cell = critCells[p][i];
        if (isError(cell)) return cell;
        if (!matchesCriterion(cell, pairs[p].criterion)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (count) {
        total += 1;
        continue;
      }
      const cell = sumCells[i];
      if (isError(cell)) return cell;
      if (typeof cell === "number") total += cell;
    }
    return total;
  }

  function asRange(value: Value): RangeValue | ExcelError {
    if (isError(value)) return value;
    if (isRange(value)) return value;
    throw new UnsupportedFormula("a range was expected");
  }

  function callFunction(name: string, args: Node[], sheet: string, row: number): Value {
    // IFERROR is the one function that must see its argument's error value.
    if (name === "IFERROR") {
      if (args.length !== 2) throw new UnsupportedFormula("IFERROR takes 2 arguments");
      const value = reduce(evalNode(args[0], sheet, row));
      if (!isError(value)) return value;
      return reduce(evalNode(args[1], sheet, row));
    }
    if (name === "IF") {
      if (args.length < 2 || args.length > 3) throw new UnsupportedFormula("IF takes 2 or 3 arguments");
      const cond = reduce(evalNode(args[0], sheet, row));
      if (isError(cond)) return cond;
      let truthy: boolean;
      if (typeof cond === "boolean") truthy = cond;
      else if (typeof cond === "number") truthy = cond !== 0;
      else if (cond === null) truthy = false;
      else return VALUE_ERROR;
      if (truthy) return reduce(evalNode(args[1], sheet, row));
      return args.length === 3 ? reduce(evalNode(args[2], sheet, row)) : false;
    }

    const values = args.map((a) => evalNode(a, sheet, row));

    switch (name) {
      case "SUM":
      case "AVERAGE":
      case "MIN":
      case "MAX":
      case "COUNT": {
        const all: number[] = [];
        for (const v of values) {
          const ns = numbersOf(v);
          if (isError(ns)) return ns;
          all.push(...ns);
        }
        if (name === "SUM") return all.reduce((a, b) => a + b, 0);
        if (name === "COUNT") return all.length;
        if (all.length === 0) return name === "AVERAGE" ? DIV0_ERROR : 0;
        if (name === "AVERAGE") return all.reduce((a, b) => a + b, 0) / all.length;
        return name === "MIN" ? Math.min(...all) : Math.max(...all);
      }
      case "COUNTA": {
        let n = 0;
        for (const v of values) {
          if (isRange(v)) {
            for (const cell of rangeCells(v)) {
              if (isError(cell)) return cell;
              if (cell !== null && cell !== "") n++;
            }
          } else {
            const scalar = reduce(v);
            if (isError(scalar)) return scalar;
            if (scalar !== null && scalar !== "") n++;
          }
        }
        return n;
      }
      case "SUBTOTAL": {
        if (values.length < 2) throw new UnsupportedFormula("SUBTOTAL takes a code and a range");
        const code = argNumber(values[0]);
        if (isError(code)) return code;
        const base = code > 100 ? code - 100 : code;
        // Hidden rows are not tracked, so only the aggregations that ignore
        // nothing else are supported; SUBTOTAL over a filtered sheet would
        // need the row visibility Excel keeps.
        const map: Record<number, string> = {
          1: "AVERAGE", 2: "COUNT", 3: "COUNTA", 4: "MAX", 5: "MIN", 9: "SUM",
        };
        const fn = map[base];
        if (!fn) throw new UnsupportedFormula(`SUBTOTAL code ${code}`);
        return callFunction(fn, args.slice(1), sheet, row);
      }
      case "SUMIFS":
      case "COUNTIFS": {
        const count = name === "COUNTIFS";
        const first = count ? 0 : 1;
        if (values.length < first + 2 || (values.length - first) % 2 !== 0) {
          throw new UnsupportedFormula(`${name} argument count`);
        }
        const sumRange = asRange(values[count ? 0 : 0]);
        if (isError(sumRange)) return sumRange;
        const pairs: { range: RangeValue; criterion: Criterion }[] = [];
        for (let i = first; i < values.length; i += 2) {
          const range = asRange(values[i]);
          if (isError(range)) return range;
          const crit = reduce(values[i + 1]);
          if (isError(crit)) return crit;
          pairs.push({ range, criterion: parseCriterion(crit) });
        }
        return sumIfs(sumRange, pairs, count);
      }
      case "SUMIF":
      case "COUNTIF": {
        const count = name === "COUNTIF";
        if (values.length < 2 || values.length > (count ? 2 : 3)) {
          throw new UnsupportedFormula(`${name} argument count`);
        }
        const critRange = asRange(values[0]);
        if (isError(critRange)) return critRange;
        const crit = reduce(values[1]);
        if (isError(crit)) return crit;
        let sumRange = critRange;
        if (!count && values.length === 3) {
          const given = asRange(values[2]);
          if (isError(given)) return given;
          // Excel sizes the sum range from its top-left corner.
          sumRange = {
            kind: "range",
            sheet: given.sheet,
            r1: given.r1,
            c1: given.c1,
            r2: given.r1 + (critRange.r2 - critRange.r1),
            c2: given.c1 + (critRange.c2 - critRange.c1),
          };
        }
        return sumIfs(sumRange, [{ range: critRange, criterion: parseCriterion(crit) }], count);
      }
      case "DATE": {
        if (values.length !== 3) throw new UnsupportedFormula("DATE takes 3 arguments");
        const nums: number[] = [];
        for (const v of values) {
          const n = argNumber(v);
          if (isError(n)) return n;
          nums.push(Math.trunc(n));
        }
        const serial = serialFromYmd(nums[0], nums[1], nums[2]);
        return Number.isFinite(serial) ? serial : VALUE_ERROR;
      }
      case "ROUND":
      case "ROUNDUP":
      case "ROUNDDOWN": {
        if (values.length !== 2) throw new UnsupportedFormula(`${name} takes 2 arguments`);
        const n = argNumber(values[0]);
        if (isError(n)) return n;
        const d = argNumber(values[1]);
        if (isError(d)) return d;
        const factor = Math.pow(10, Math.trunc(d));
        const scaled = n * factor;
        const rounded =
          name === "ROUND"
            ? Math.sign(scaled) * Math.round(Math.abs(scaled))
            : name === "ROUNDUP"
              ? Math.sign(scaled) * Math.ceil(Math.abs(scaled))
              : Math.sign(scaled) * Math.floor(Math.abs(scaled));
        return rounded / factor;
      }
      case "ABS": {
        if (values.length !== 1) throw new UnsupportedFormula("ABS takes 1 argument");
        const n = argNumber(values[0]);
        return isError(n) ? n : Math.abs(n);
      }
      case "NA":
        return NA_ERROR;
      default:
        throw new UnsupportedFormula(`function ${name}`);
    }
  }

  function binary(op: string, leftNode: Node, rightNode: Node, sheet: string, row: number): Value {
    const left = reduce(evalNode(leftNode, sheet, row));
    if (isError(left)) return left;
    const right = reduce(evalNode(rightNode, sheet, row));
    if (isError(right)) return right;

    if (op === "&") return toText(left) + toText(right);

    if (op === "=" || op === "<>" || op === "<" || op === "<=" || op === ">" || op === ">=") {
      const bothText = typeof left === "string" && typeof right === "string";
      let cmp: number;
      if (bothText) {
        const a = left.toUpperCase();
        const b = right.toUpperCase();
        cmp = a === b ? 0 : a < b ? -1 : 1;
      } else if (typeof left === "string" || typeof right === "string") {
        // Excel orders a number before any text.
        if (op === "=") return false;
        if (op === "<>") return true;
        cmp = typeof left === "string" ? 1 : -1;
      } else {
        const a = toNumber(left);
        const b = toNumber(right);
        if (isError(a)) return a;
        if (isError(b)) return b;
        cmp = a === b ? 0 : a < b ? -1 : 1;
      }
      switch (op) {
        case "=": return cmp === 0;
        case "<>": return cmp !== 0;
        case "<": return cmp < 0;
        case "<=": return cmp <= 0;
        case ">": return cmp > 0;
        default: return cmp >= 0;
      }
    }

    const a = toNumber(left);
    if (isError(a)) return a;
    const b = toNumber(right);
    if (isError(b)) return b;
    switch (op) {
      case "+": return a + b;
      case "-": return a - b;
      case "*": return a * b;
      case "/": return b === 0 ? DIV0_ERROR : a / b;
      case "^": {
        const p = Math.pow(a, b);
        return Number.isFinite(p) ? p : VALUE_ERROR;
      }
      default:
        throw new UnsupportedFormula(`operator ${op}`);
    }
  }

  function evalNode(node: Node, sheet: string, row: number): Value {
    switch (node.kind) {
      case "num":
        return node.value;
      case "str":
        return node.value;
      case "bool":
        return node.value;
      case "ref":
        return {
          kind: "range",
          sheet: node.sheet ?? sheet,
          r1: node.row,
          c1: node.col,
          r2: node.row,
          c2: node.col,
        };
      case "range":
        return { kind: "range", sheet: node.sheet ?? sheet, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 };
      case "struct": {
        const table = tables.get(node.table.toUpperCase());
        if (!table) throw new UnsupportedFormula(`unknown table ${node.table}`);
        return structRange(table, node.selector, row);
      }
      case "call":
        return callFunction(node.name, node.args, sheet, row);
      case "unary": {
        const value = reduce(evalNode(node.arg, sheet, row));
        if (isError(value)) return value;
        const n = toNumber(value);
        return isError(n) ? n : -n;
      }
      case "percent": {
        const value = reduce(evalNode(node.arg, sheet, row));
        if (isError(value)) return value;
        const n = toNumber(value);
        return isError(n) ? n : n / 100;
      }
      case "binary":
        return binary(node.op, node.left, node.right, sheet, row);
    }
  }

  return {
    evaluate(sheetName, row, col) {
      reason = undefined;
      const g = grid(sheetName);
      if (!g) {
        reason = `no sheet named ${sheetName}`;
        return undefined;
      }
      const cell = rawCell(g.name, row, col);
      if (!cell?.formula) {
        reason = "not a formula cell";
        return undefined;
      }
      try {
        const value = cellValue(g.name, row, col);
        if (isError(value)) {
          reason = `the formula evaluates to ${value.code}`;
          return undefined;
        }
        if (value === null) return 0;
        return value;
      } catch (err) {
        if (err instanceof UnsupportedFormula) {
          reason = err.message;
          return undefined;
        }
        reason = err instanceof Error ? err.message : String(err);
        return undefined;
      }
    },
    lastReason() {
      return reason;
    },
  };
}
