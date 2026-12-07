// Python value types JSON loses: which numbers were floats, and Decimal str() per key.
import { formatThousands2, pyStr } from "./py";

const FLOAT_KEYS = new WeakMap<object, Set<string>>();
const DECIMAL_STR = new WeakMap<object, Map<string, string>>();

export function markFloat(holder: object, key: string): void {
  let s = FLOAT_KEYS.get(holder);
  if (!s) FLOAT_KEYS.set(holder, (s = new Set()));
  s.add(key);
}

export function isFloatKey(holder: object, key: string): boolean {
  return FLOAT_KEYS.get(holder)?.has(key) ?? false;
}

export function setDecimalStr(holder: object, key: string, s: string): void {
  let m = DECIMAL_STR.get(holder);
  if (!m) DECIMAL_STR.set(holder, (m = new Map()));
  m.set(key, s);
}

export function decimalStr(holder: object, key: string): string | undefined {
  return DECIMAL_STR.get(holder)?.get(key);
}

/** Python str(float) for a number known to be a float. */
export function floatStr(x: number): string {
  if (Number.isInteger(x) && Math.abs(x) < 1e16) return `${x}.0`;
  return pyStr(x);
}

/** JSON.parse that remembers which numbers had a fraction or exponent (Python floats). */
export function parseJsonWithFloats(text: string): unknown {
  const reviver = function (this: object, key: string, value: unknown, context?: { source?: string }) {
    if (typeof value === "number" && context && typeof context.source === "string" && /[.eE]/.test(context.source)) {
      markFloat(this, key);
    }
    return value;
  };
  return JSON.parse(text, reviver as (this: unknown, key: string, value: unknown) => unknown);
}

/**
 * The text Python measures for a column width: f"{v:,.2f}" for a float,
 * str(v) for an int or Decimal, str(v) otherwise.
 */
export function widthText(holder: object, key: string, v: unknown): string {
  const d = decimalStr(holder, key);
  if (d !== undefined) return d;
  if (typeof v === "number") {
    if (isFloatKey(holder, key) || !Number.isInteger(v)) return formatThousands2(v);
    return String(v);
  }
  return pyStr(v);
}
