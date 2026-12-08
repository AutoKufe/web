// Port of core/excel_engine/reports/formatter.py (tax column names and their order).
import { TIPOS_IMPUESTOS } from "../config/codigosDian";
import { Dec } from "../utils/pyDecimal";
import { pyFloat } from "../utils/py";

const FIXED_RATES = ["Fijo", "Fijo/Otro"];

/** Python f"{x:g}" for the percentages seen in tax keys. */
function formatG(x: number): string {
  if (x === 0) return "0";
  const exp = Math.floor(Math.log10(Math.abs(x)));
  if (exp < -4 || exp >= 6) {
    const s = x.toExponential(5).replace(/\.?0+e/, "e");
    return s.replace(/e([+-])(\d)$/, "e$10$2");
  }
  const s = x.toPrecision(6);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/** "19.00%" -> "19%", "2.5%" -> "2.5%"; anything else unchanged. */
export function cleanPercentageFormat(perc: unknown): unknown {
  if (typeof perc !== "string" || !perc.includes("%")) return perc;
  const num = pyFloat(perc.replace("%", ""));
  if (num === null || !Number.isFinite(num)) {
    if (num !== null && Number.isNaN(num)) return "nan%";
    return perc;
  }
  if (Number.isInteger(num)) return `${num}%`;
  return `${formatG(num)}%`;
}

export function generateColumnName(colType: string, name: string, perc: string, isAiu = false): string {
  const prefix = colType.startsWith("Base") ? "Base " : "";
  const suffix = FIXED_RATES.includes(perc) ? " Fijo" : ` ${cleanPercentageFormat(perc) as string}`;
  return `${prefix}${name.trim()}${suffix}${isAiu ? " AIU" : ""}`;
}

/** "{type} {perc}" keys ordered by DIAN tax code, then by percentage descending. */
export function sortKeysByCodeAndPercentage(groups: Map<string, Set<string>>): string[] {
  const nameToCode = new Map<string, string>();
  for (const [code, name] of Object.entries(TIPOS_IMPUESTOS)) nameToCode.set(name, code);
  const codeOf = (t: string): number => {
    const raw = nameToCode.get(t) ?? "999";
    const n = /^\s*[+-]?\d+\s*$/.test(raw) ? parseInt(raw, 10) : NaN;
    return Number.isNaN(n) ? 999 : n;
  };
  const types = [...groups.keys()].map((t, i) => [codeOf(t), i, t] as const);
  types.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: string[] = [];
  for (const [, , t] of types) {
    const percs = [...groups.get(t)!].map((p, i) => {
      const d = Dec.parse(p.replace("%", ""));
      return [d === null ? -Infinity : Number(d.toString()), i, p] as const;
    });
    percs.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] > b[0] ? -1 : 1));
    for (const [, , p] of percs) out.push(`${t} ${p}`);
  }
  return out;
}

/** Python str.rsplit(" ", 1). */
export function rsplitOnce(s: string): string[] {
  const i = s.lastIndexOf(" ");
  if (i < 0) return [s];
  return [s.slice(0, i), s.slice(i + 1)];
}
