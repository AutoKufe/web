// Port of core/excel_engine/excel/processor/data.py (cell value lookup per header).
import { BASE_MONETARY_KEYS, DEFAULT_TEXT } from "../../config/constants";
import { Dec } from "../../utils/pyDecimal";
import { type Doc, get, pyFloat, pyFloatRepr, pyStr } from "../../utils/py";

const MONETARY_TOKENS = [
  "IVA", "IC", "ICA", "INC", "Rete", "FtoHorticultura", "Timbre", "INCarbono", "INCombustibles", "Sobretasa", "Sordicom",
];

export function isMonetaryColumn(header: string): boolean {
  if (BASE_MONETARY_KEYS.includes(header)) return true;
  if (header.startsWith("Base ")) return true;
  if (header.endsWith(" AIU") || header === "Exento AIU") return true;
  if (["Exento", "Total", "Diferencia", "Ajuste"].includes(header)) return true;
  if (MONETARY_TOKENS.some((t) => header.includes(t))) return true;
  return header.includes("Descuento") || header.includes("Recargo");
}

function fmtFixed(x: number, d: number): string {
  return x.toFixed(d);
}

function rateVariants(target: string): string[] {
  const variants = [target];
  let pv: number | null = null;
  if (target.includes("%")) {
    pv = pyFloat(target.replace("%", ""));
    if (pv !== null && Number.isFinite(pv)) {
      for (const d of [1, 2, 3, 4]) variants.push(`${fmtFixed(pv, d)}%`);
    } else pv = null;
  }
  if (target === "Fijo") {
    variants.push("Fijo", "Fijo/Otro");
  } else if (pv !== null) {
    const ip = Math.trunc(pv);
    const base = target.replace("%", "");
    variants.push(`${fmtFixed(pv, 0)}%`);
    for (const d of [1, 2, 3, 4]) variants.push(`${fmtFixed(pv, d)}%`);
    variants.push(`${ip}%`, base, pyFloatRepr(pv, true));
    for (const d of [1, 2, 3, 4]) variants.push(fmtFixed(pv, d));
    variants.push(String(ip));
    if (Number.isInteger(pv)) variants.push(`${ip}.00%`, `${ip}.000%`, `${ip}.0000%`, `${ip}.0%`);
    else for (const d of [1, 2, 3, 4, 5]) variants.push(`${fmtFixed(pv, d)}%`);
  }
  return [...new Set(variants)];
}

/** The value a document shows under a header: direct key, then the tax/retention breakdowns. */
export function findValueInDocument(doc: Doc, header: string): unknown {
  if (header === "Ajuste") {
    const f = pyFloat(doc["Ajuste"]);
    return f ?? 0;
  }
  if (header === "Total") {
    const t = doc["Total"];
    if (t !== null && t !== undefined) return t;
    return get(doc, "Total Documento", 0);
  }
  if (header === "Tipo de P. Tercero" || header === "Tipo Persona") return get(doc, "Persona", DEFAULT_TEXT);
  const raw = doc[header];
  if (raw !== null && raw !== undefined) return raw;

  const taxes = (get(doc, "Desglose Impuestos", {}) ?? {}) as Record<string, unknown>;
  const rets = (get(doc, "Desglose Retenciones", {}) ?? {}) as Record<string, unknown>;
  const parts = header.split(/\s+/).filter((p) => p !== "");
  if (parts.length === 0) return null;
  const isBase = header.startsWith("Base ");
  let name: string;
  let rest: string[];
  if (isBase && parts.length > 1) {
    name = parts[1];
    rest = parts.slice(2);
  } else {
    name = parts[0];
    rest = parts.slice(1);
  }
  const names = [name];
  let target: string | null;
  if (rest.length >= 2 && ["Fijo", "Fijo/Otro"].includes(rest[rest.length - 1])) {
    names.push(`${name} ${rest.slice(0, -1).join(" ")}`);
    target = rest[rest.length - 1];
  } else if (rest.length === 1) {
    target = rest[0];
  } else if (rest.length > 1) {
    names.push(`${name} ${rest.slice(0, -1).join(" ")}`);
    target = rest[rest.length - 1];
  } else target = null;

  for (const breakdown of [taxes, rets]) {
    if (!breakdown || typeof breakdown !== "object") continue;
    for (const n of names) {
      if (!Object.prototype.hasOwnProperty.call(breakdown, n)) continue;
      const rates = breakdown[n];
      if (!rates || typeof rates !== "object") continue;
      const entries = Object.entries(rates as Record<string, unknown>);
      if (target === null) {
        if (entries.length === 1) return entries[0][1];
        return null;
      }
      for (const v of rateVariants(target)) {
        if (!Object.prototype.hasOwnProperty.call(rates, v)) continue;
        const amount = (rates as Record<string, unknown>)[v];
        if (!isBase) return amount;
        if (v === "Fijo" || v === "Fijo/Otro" || target === "Fijo") return null;
        try {
          const a = Dec.parse(pyStr(amount));
          const p = Dec.parse(v.replace("%", ""));
          if (a === null || p === null || !p.gtZero()) continue;
          const d = a.div(p.div(Dec.parse("100")!));
          if (d.gtZero()) return Number(d.toString());
        } catch {
          continue;
        }
      }
    }
  }
  return null;
}
