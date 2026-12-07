// Python semantics the ported Excel engine relies on (truthiness, float(), format specs).
import { PyDate } from "../excel/spec";

export type Doc = Record<string, unknown>;

/** Python bool(value) for the JSON-shaped values the engine handles. */
export function truthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === "number") return v !== 0 && !Number.isNaN(v) ? true : Number.isNaN(v);
  if (typeof v === "string") return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof Map || v instanceof Set) return v.size > 0;
  if (v instanceof PyDate) return true;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}

/** dict.get(key, default): the default only when the key is absent. */
export function get<T = unknown>(d: Doc, key: string, dflt: T): unknown {
  return Object.prototype.hasOwnProperty.call(d, key) ? d[key] : dflt;
}

const FLOAT_RE = /^[+-]?(\d+(_\d+)*\.?(\d+(_\d+)*)?|\.\d+(_\d+)*)([eE][+-]?\d+(_\d+)*)?$/;

/** Python float(value); null where Python raises ValueError/TypeError. */
export function pyFloat(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v !== "string") return null;
  const s = v.trim();
  const low = s.toLowerCase().replace(/^[+-]/, "");
  if (low === "nan") return NaN;
  if (low === "inf" || low === "infinity") return s.startsWith("-") ? -Infinity : Infinity;
  if (!FLOAT_RE.test(s)) return null;
  return Number(s.replace(/_/g, ""));
}

/** Python isinstance(v, (int, float)) for JSON values (bool counts, as in Python). */
export function isNumber(v: unknown): v is number | boolean {
  return typeof v === "number" || typeof v === "boolean";
}

/** Python str(v) for JSON values. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return pyFloatRepr(v);
  if (v instanceof PyDate) return v.isoformat().replace("T", " ");
  return String(v);
}

/**
 * Python repr of a number as parsed from JSON. JSON integers arrive as JS
 * integers and print without ".0"; callers that hold Python floats use
 * pyFloatRepr(x, true).
 */
export function pyFloatRepr(x: number, isFloat = false): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
  if (Number.isInteger(x)) {
    if (!isFloat) return String(x);
    if (Math.abs(x) >= 1e16) return reprExp(x);
    return `${x}.0`;
  }
  const s = String(x);
  if (s.includes("e")) return reprExp(x);
  return s;
}

function reprExp(x: number): string {
  // JS "1e+21" -> Python "1e+21"; JS "1.5e-7" -> Python "1.5e-07".
  return String(x).replace(/e([+-])(\d)$/, "e$10$2");
}

/** Round half to even at 2 decimals where the binary value is an exact tie. */
function fixed2(x: number): string {
  const s = Math.abs(x).toFixed(2);
  const ax = Math.abs(x);
  if (Number.isInteger(ax * 8) && Math.abs((ax * 100) % 1) === 0.5) {
    const down = Math.floor(ax * 100);
    const n = down % 2 === 0 ? down : down + 1;
    const out = (n / 100).toFixed(2);
    return x < 0 ? `-${out}` : out;
  }
  return x < 0 || Object.is(x, -0) ? `-${s}` : s;
}

/** Python f"{x:,.2f}". */
export function formatThousands2(x: number): string {
  const s = fixed2(x);
  const neg = s.startsWith("-");
  const body = neg ? s.slice(1) : s;
  const [int, frac] = body.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${grouped}.${frac}`;
}

/** len() in code points, as Python counts a str. */
export function pyLen(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** Python sorted(..., key) is stable; Array.prototype.sort is stable too. Tuple compare helper. */
export function cmpTuple(a: unknown[], b: unknown[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (Array.isArray(x) && Array.isArray(y)) {
      const c = cmpTuple(x, y);
      if (c !== 0) return c;
      continue;
    }
    if (x instanceof PyDate && y instanceof PyDate) {
      const c = x.compare(y);
      if (c !== 0) return c;
      continue;
    }
    if (typeof x === "string" && typeof y === "string") {
      if (x !== y) return cmpStr(x, y);
      continue;
    }
    const nx = x as number;
    const ny = y as number;
    if (nx < ny) return -1;
    if (nx > ny) return 1;
  }
  return a.length - b.length;
}

/** Python str ordering (by code point, not UTF-16 unit). */
export function cmpStr(a: string, b: string): number {
  if (a === b) return 0;
  const ia = a[Symbol.iterator]();
  const ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next();
    const y = ib.next();
    if (x.done) return y.done ? 0 : -1;
    if (y.done) return 1;
    const cx = x.value.codePointAt(0)!;
    const cy = y.value.codePointAt(0)!;
    if (cx !== cy) return cx - cy;
  }
}
