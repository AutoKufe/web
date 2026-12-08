// Port of core/excel_engine/utils/text_utils.py (date helpers the sheet writers use).
import { PyDate } from "../excel/spec";

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** datetime.date(y, m, d), or null where Python raises ValueError. */
export function makeDate(y: number, m: number, d: number): PyDate | null {
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return new PyDate(y, m, d);
}

/** Dates as dd/mm/yyyy: yyyy-mm-dd and yyyy/mm/dd are rewritten, anything else kept. */
export function normalizeDateFormat(value: unknown): unknown {
  if (typeof value !== "string" || value === "") return value || "";
  const s = value.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(s);
  if (m && (/^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{4}\/\d{2}\/\d{2}$/.test(s))) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

/** A date from yyyy-mm-dd[...], dd/mm/yyyy or yyyy/mm/dd; null otherwise. */
export function parseDateValue(value: string): PyDate | null {
  const s = value.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return makeDate(+m[3], +m[2], +m[1]);
  m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(s);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  return null;
}
