/** XML escaping and cell addressing shared by the xlsx part writers. */

const DATA_SPECIAL = /[&<>]/;
const ATTR_SPECIAL = /[&<>"\n]/;
// Characters XML 1.0 cannot carry, plus literal _xHHHH_ text that Excel would decode.
const CONTROL_TEST = /[\x00-\x08\x0b-\x1f￾￿]|_x[0-9a-fA-F]{4}_/;
const LITERAL_ESCAPE = /(_x[0-9a-fA-F]{4}_)/g;
const CONTROL_CHARS = /[\x00-\x08\x0b-\x1f￾￿]/g;

/** Text node content: escapes &, < and >. */
export function escapeData(s: string): string {
  if (!DATA_SPECIAL.test(s)) return s;
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Attribute value: escapes &, ", <, > and line feeds. */
export function escapeAttr(s: string): string {
  if (!ATTR_SPECIAL.test(s)) return s;
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "&#xA;");
}

/**
 * Excel's _xHHHH_ escape for control characters, and _x005F_ for literal
 * _xHHHH_ text (same rules as xlsxwriter's shared strings).
 */
export function escapeControl(s: string): string {
  if (!CONTROL_TEST.test(s)) return s;
  return s
    .replace(LITERAL_ESCAPE, "_x005F$1")
    .replace(CONTROL_CHARS, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`);
}

const columnNames: string[] = [];

/** 0-based column index -> Excel column letters (0 -> A). */
export function colName(col: number): string {
  let name = columnNames[col];
  if (name === undefined) {
    name = "";
    let n = col + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      name = String.fromCharCode(65 + rem) + name;
      n = Math.floor((n - 1) / 26);
    }
    columnNames[col] = name;
  }
  return name;
}

/** 0-based row/col -> A1 reference. */
export function cellRef(row: number, col: number): string {
  return colName(col) + (row + 1);
}

/** 0-based row/col -> absolute $A$1 reference. */
export function absCellRef(row: number, col: number): string {
  return `$${colName(col)}$${row + 1}`;
}

/** Range reference; a single cell collapses to its own reference. */
export function rangeRef(r1: number, c1: number, r2: number, c2: number): string {
  const a = cellRef(r1, c1);
  return r1 === r2 && c1 === c2 ? a : `${a}:${cellRef(r2, c2)}`;
}

/** Number as xlsxwriter writes it ("%.16G"): 16 significant digits. */
export function numberText(n: number): string {
  return String(Number(n.toPrecision(16)));
}

const encoder = new TextEncoder();

/** Growing UTF-8 byte buffer; avoids building one large string per part. */
export class ByteWriter {
  private buf: Uint8Array;
  private pos = 0;

  constructor(initialSize = 1 << 16) {
    this.buf = new Uint8Array(initialSize);
  }

  private reserve(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }

  /** Appends text the caller knows is ASCII (tags, references, digits). */
  ascii(s: string): void {
    const n = s.length;
    this.reserve(n);
    const buf = this.buf;
    let p = this.pos;
    for (let i = 0; i < n; i++) buf[p++] = s.charCodeAt(i);
    this.pos = p;
  }

  /** Appends any text as UTF-8. */
  text(s: string): void {
    this.reserve(s.length * 3);
    this.pos += encoder.encodeInto(s, this.buf.subarray(this.pos)).written ?? 0;
  }

  /** Appends a non-negative integer in decimal. */
  uint(n: number): void {
    let digits = 1;
    for (let v = n; v >= 10; v = Math.floor(v / 10)) digits++;
    this.reserve(digits);
    let p = this.pos + digits;
    this.pos = p;
    let v = n;
    do {
      this.buf[--p] = 48 + (v % 10);
      v = Math.floor(v / 10);
    } while (v > 0);
  }

  /** Appends a number as numberText() would write it. */
  number(n: number): void {
    if (Number.isInteger(n) && n < 1e15 && n > -1e15) {
      if (n < 0) {
        this.ascii("-");
        this.uint(-n);
      } else {
        this.uint(n);
      }
    } else {
      this.ascii(numberText(n));
    }
  }

  result(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }
}
