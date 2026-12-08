// Port of core/excel_engine/excel/spec.py (workbook spec v1 recorder).
import type { SpecSheet, WorkbookSpec } from "../paint";

export const SPEC_VERSION = 1;

const STR_MAX = 32767;
const ROW_MAX = 1048576;
const COL_MAX = 16384;

/** A calendar date (Python datetime.date), optionally with a time (datetime.datetime). */
export class PyDate {
  constructor(
    public readonly year: number,
    public readonly month: number,
    public readonly day: number,
    public readonly hour: number | null = null,
    public readonly minute = 0,
    public readonly second = 0,
  ) {}

  isoformat(): string {
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    const d = `${p(this.year, 4)}-${p(this.month)}-${p(this.day)}`;
    if (this.hour === null) return d;
    return `${d}T${p(this.hour)}:${p(this.minute)}:${p(this.second)}`;
  }

  /** Date part only (Python .date()). */
  date(): PyDate {
    return new PyDate(this.year, this.month, this.day);
  }

  ordinal(): number {
    return Date.UTC(this.year, this.month - 1, this.day) / 86400000;
  }

  compare(other: PyDate): number {
    const a = [this.year, this.month, this.day, this.hour ?? 0, this.minute, this.second];
    const b = [other.year, other.month, other.day, other.hour ?? 0, other.minute, other.second];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  }
}

export type CellValue = string | number | boolean | PyDate | null | undefined;
export type SpecCell = [number, number, string, unknown, number | null];
export type Props = Record<string, unknown>;

/** Stored Excel width for a width given to xlsxwriter.set_column(). */
export function xlsxwriterColumnWidth(width: number): number {
  const maxDigitWidth = 7;
  const padding = 5;
  if (width > 0) {
    let pixels: number;
    if (width < 1) pixels = Math.trunc(width * (maxDigitWidth + padding) + 0.5);
    else pixels = Math.trunc(width * maxDigitWidth + 0.5) + padding;
    return Math.trunc((pixels / maxDigitWidth) * 256.0) / 256.0;
  }
  return 0.0;
}

export class SpecFormat {
  constructor(
    public readonly id: number,
    public readonly props: Props,
  ) {}
}

function fmtId(fmt: SpecFormat | null | undefined): number | null {
  return fmt instanceof SpecFormat ? fmt.id : null;
}

/** Python repr() of a format property value, for format dedup keys. */
function pyRepr(v: unknown): string {
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "string") return `'${v}'`;
  return JSON.stringify(v);
}

const key2 = (r: number, c: number) => r * COL_MAX + c;

export class SpecWorksheet {
  private cells = new Map<number, SpecCell>();
  private links = new Map<number, [number, number, string, string, string | null]>();
  private cols = new Map<number, number>();
  private rows = new Map<number, number>();
  private merges: [number, number, number, number][] = [];
  private tablesList: [number, number, number, number, string, string][] = [];
  private cond: [number, number, number, number, Props][] = [];
  private validations: [number, number, number, number, Props][] = [];
  private autofilterRange: [number, number, number, number] | null = null;
  private freeze: [number, number] | null = null;
  private previousRow = 0;
  droppedWrites = 0;

  constructor(
    private readonly workbook: SpecWorkbook,
    public readonly name: string,
  ) {}

  private accept(row: number, col: number): boolean {
    if (row < 0 || col < 0 || row >= ROW_MAX || col >= COL_MAX) return false;
    if (row < this.previousRow) {
      this.droppedWrites += 1;
      return false;
    }
    return true;
  }

  private advance(row: number): void {
    if (row > this.previousRow) this.previousRow = row;
  }

  private store(row: number, col: number, kind: string, value: unknown, fmt: SpecFormat | null | undefined): void {
    this.cells.set(key2(row, col), [row, col, kind, value, fmtId(fmt)]);
  }

  write(row: number, col: number, token: CellValue, fmt?: SpecFormat | null): number {
    if (token === null || token === undefined) return this.writeBlank(row, col, fmt);
    if (typeof token === "boolean") return this.writeBoolean(row, col, token, fmt);
    if (typeof token === "number") return this.writeNumber(row, col, token, fmt);
    if (typeof token === "string") {
      if (token === "") return this.writeBlank(row, col, fmt);
      if (token.startsWith("=")) return this.writeFormula(row, col, token, fmt);
      if (token.startsWith("{=") && token.endsWith("}")) return this.writeFormula(row, col, token, fmt);
      return this.writeString(row, col, token, fmt);
    }
    return this.writeDatetime(row, col, token, fmt);
  }

  writeString(row: number, col: number, s: string, fmt?: SpecFormat | null): number {
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "s", s.slice(0, STR_MAX), fmt);
    return 0;
  }

  writeNumber(row: number, col: number, n: number, fmt?: SpecFormat | null): number {
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "n", n, fmt);
    return 0;
  }

  writeBoolean(row: number, col: number, b: boolean, fmt?: SpecFormat | null): number {
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "b", b, fmt);
    return 0;
  }

  /** xlsxwriter ignores a blank without a format. */
  writeBlank(row: number, col: number, fmt?: SpecFormat | null): number {
    if (fmt === null || fmt === undefined) return 0;
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "", null, fmt);
    return 0;
  }

  writeFormula(row: number, col: number, formula: string, fmt?: SpecFormat | null): number {
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "f", formula, fmt);
    return 0;
  }

  writeDatetime(row: number, col: number, date: PyDate, fmt?: SpecFormat | null): number {
    if (!this.accept(row, col)) return -1;
    this.advance(row);
    this.store(row, col, "d", date.isoformat(), fmt);
    return 0;
  }

  writeUrl(
    row: number,
    col: number,
    url: string,
    fmt?: SpecFormat | null,
    string?: string | null,
    tip: string | null = null,
  ): number {
    if (!this.accept(row, col)) return -1;
    const text = string ?? url;
    this.advance(row);
    this.store(row, col, "s", text.slice(0, STR_MAX), fmt ?? this.workbook.defaultUrlFormat);
    this.links.set(key2(row, col), [row, col, url, text, tip]);
    return 0;
  }

  mergeRange(r1: number, c1: number, r2: number, c2: number, data: CellValue, fmt?: SpecFormat | null): number {
    if (r1 === r2 && c1 === c2) return -1;
    [r1, r2] = [Math.min(r1, r2), Math.max(r1, r2)];
    [c1, c2] = [Math.min(c1, c2), Math.max(c1, c2)];
    if (!this.accept(r1, c1) || !this.accept(r2, c2)) return -1;
    this.merges.push([r1, c1, r2, c2]);
    this.write(r1, c1, data, fmt);
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r === r1 && c === c1) continue;
        this.writeBlank(r, c, fmt);
      }
    }
    return 0;
  }

  setColumn(firstCol: number, lastCol: number, width?: number | null): number {
    if (width === null || width === undefined) return 0;
    const raw = xlsxwriterColumnWidth(width);
    for (let c = firstCol; c <= lastCol; c++) this.cols.set(c, raw);
    return 0;
  }

  merge(r1: number, c1: number, r2: number, c2: number): void {
    this.merges.push([r1, c1, r2, c2]);
  }

  /** Write a cell outside the streaming rule. */
  put(row: number, col: number, value: CellValue, fmt?: SpecFormat | null): number {
    if (value === null || value === undefined || value === "") {
      if (!fmt) this.cells.delete(key2(row, col));
      else this.store(row, col, "", null, fmt);
      return 0;
    }
    const saved = this.previousRow;
    this.previousRow = 0;
    try {
      return this.write(row, col, value, fmt);
    } finally {
      this.previousRow = saved;
    }
  }

  setFormulaLate(row: number, col: number, formula: string): void {
    const existing = this.cells.get(key2(row, col));
    this.cells.set(key2(row, col), [row, col, "f", formula, existing ? existing[4] : null]);
  }

  getCell(row: number, col: number): SpecCell | undefined {
    return this.cells.get(key2(row, col));
  }

  setColumnRaw(col: number, rawWidth: number): void {
    this.cols.set(col, rawWidth);
  }

  setRow(row: number, height?: number | null): number {
    if (row < this.previousRow) {
      this.droppedWrites += 1;
      return -1;
    }
    if (height !== null && height !== undefined) this.rows.set(row, height);
    return 0;
  }

  freezePanes(row: number, col: number): void {
    this.freeze = [row, col];
  }

  autofilter(r1: number, c1: number, r2: number, c2: number): void {
    this.autofilterRange = [r1, c1, r2, c2];
  }

  conditionalFormat(r1: number, c1: number, r2: number, c2: number, options: Props): number {
    const opts: Props = { ...options };
    if ("format" in opts) opts.format = fmtId(opts.format as SpecFormat);
    this.cond.push([r1, c1, r2, c2, opts]);
    return 0;
  }

  dataValidation(r1: number, c1: number, r2: number, c2: number, options: Props): number {
    this.validations.push([r1, c1, r2, c2, { ...options }]);
    return 0;
  }

  table(r1: number, c1: number, r2: number, c2: number, name: string, style = "TableStyleLight1"): void {
    this.tablesList.push([r1, c1, r2, c2, name, style]);
  }

  get tables(): string[] {
    return this.tablesList.map((t) => t[4]);
  }

  maxRow(): number {
    let m = -1;
    for (const c of this.cells.values()) if (c[0] > m) m = c[0];
    return m;
  }

  maxCol(): number {
    let m = -1;
    for (const c of this.cells.values()) if (c[1] > m) m = c[1];
    return m;
  }

  toDict(): SpecSheet {
    const sortedKeys = <T>(m: Map<number, T>) => [...m.keys()].sort((a, b) => a - b);
    return {
      name: this.name,
      cols: sortedKeys(this.cols).map((c) => [c, c, this.cols.get(c)!] as [number, number, number]),
      rows: sortedKeys(this.rows).map((r) => [r, this.rows.get(r)!] as [number, number]),
      cells: sortedKeys(this.cells).map((k) => this.cells.get(k)!),
      links: sortedKeys(this.links).map((k) => this.links.get(k)!),
      merges: this.merges,
      tables: this.tablesList,
      cond: this.cond,
      validations: this.validations,
      autofilter: this.autofilterRange,
      freeze: this.freeze,
    };
  }
}

export class SpecWorkbook {
  private formats: Props[] = [];
  private formatIds = new Map<string, SpecFormat>();
  private sheets: SpecWorksheet[] = [];
  readonly defaultUrlFormat: SpecFormat;

  constructor(public readonly defaultDateFormat = "dd/mm/yyyy") {
    this.defaultUrlFormat = this.addFormat({ font_color: "#0563C1", underline: 1 });
  }

  addFormat(properties?: Props | null): SpecFormat {
    const props: Props = { ...(properties ?? {}) };
    const key = Object.keys(props)
      .sort()
      .map((k) => `${k}=${pyRepr(props[k])}`)
      .join("\u0000");
    let fmt = this.formatIds.get(key);
    if (!fmt) {
      fmt = new SpecFormat(this.formats.length, props);
      this.formats.push(props);
      this.formatIds.set(key, fmt);
    }
    return fmt;
  }

  addWorksheet(name: string): SpecWorksheet {
    if (this.sheets.some((s) => s.name === name)) throw new Error(`Sheetname '${name}' is already in use`);
    const ws = new SpecWorksheet(this, name);
    this.sheets.push(ws);
    return ws;
  }

  insertWorksheet(name: string, index: number): SpecWorksheet {
    const ws = this.addWorksheet(name);
    this.sheets.pop();
    this.sheets.splice(index, 0, ws);
    return ws;
  }

  get sheetnames(): string[] {
    return this.sheets.map((s) => s.name);
  }

  getWorksheet(name: string): SpecWorksheet | undefined {
    return this.sheets.find((s) => s.name === name);
  }

  removeWorksheet(name: string): void {
    this.sheets = this.sheets.filter((s) => s.name !== name);
  }

  worksheets(): SpecWorksheet[] {
    return [...this.sheets];
  }

  droppedWrites(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const s of this.sheets) if (s.droppedWrites) out[s.name] = s.droppedWrites;
    return out;
  }

  toDict(): WorkbookSpec {
    return {
      v: SPEC_VERSION,
      default_date_format: this.defaultDateFormat,
      formats: this.formats,
      sheets: this.sheets.map((s) => s.toDict()),
    };
  }
}
