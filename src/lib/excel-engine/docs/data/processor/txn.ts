// Port of core/excel_engine/docs/data/processor/txn.py (tax map, sheet column groups, flat row from the stored _row).
import { DEFAULT_CURRENCY } from "../../../config/constants";
import { cleanPercentageFormat } from "../../../reports/formatter";
import { type Doc, get, pyFloatRepr, pyStr, truthy } from "../../../utils/py";
import { Dec } from "../../../utils/pyDecimal";
import { isFloatKey, markFloat, setDecimalStr } from "../../../utils/pyValues";
import { normalizeDateFormat } from "../../../utils/textUtils";

const FIXED = ["Fijo", "Fijo/Otro"];
const AIU_KEYS = ["Costo de Obra", "Administracion", "Imprevisto", "Utilidad", "Total AIU", "Exento AIU"];
const ZERO_0 = Dec.parse("0.0")!;
const HUNDRED = Dec.parse("100")!;

const isDict = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);

/** Python str(value) of a JSON value held at holder[key]. */
function strOf(holder: object, key: string, v: unknown): string {
  if (typeof v === "number") return pyFloatRepr(v, isFloatKey(holder, key));
  return pyStr(v);
}

/** get_value_from_dict: Decimal of d[key], default (a Decimal string) when missing or invalid. */
export function getValueFromDict(d: Doc, key: string, dflt = "0.0"): Dec {
  const fallback = () => Dec.parse(dflt) ?? Dec.parse("0")!;
  let v = get(d, key, null);
  if (v === null || v === undefined) return fallback();
  if (typeof v === "boolean") v = v ? 1 : 0;
  let s: string;
  if (typeof v === "string") s = v.replace(/,/g, ".");
  else if (typeof v === "number") s = Object.prototype.hasOwnProperty.call(d, key) ? strOf(d, key, v) : pyFloatRepr(v);
  else return fallback();
  return Dec.parse(s) ?? fallback();
}

/** Decimal(str(amount).replace(',', '.')), null on InvalidOperation. */
function decOfAmount(holder: object, key: string, v: unknown): Dec | null {
  return Dec.parse(strOf(holder, key, v).replace(/,/g, "."));
}

export function getTaxPercentagesMap(list: Doc[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const seen = new Set<unknown>();
  for (const r of list) {
    if (!isDict(r) || !truthy(r)) continue;
    const id = r.doc_id;
    if (truthy(id) && seen.has(id)) continue;
    if (truthy(id)) seen.add(id);
    for (const section of ["Desglose Impuestos", "Desglose Retenciones"]) {
      const taxes = get(r, section, {});
      if (!isDict(taxes)) continue;
      for (const [type, rates] of Object.entries(taxes)) {
        const clean = type.trim();
        if (!isDict(rates)) continue;
        if (!map.has(clean)) map.set(clean, new Set());
        for (const [rate, value] of Object.entries(rates)) {
          if (value === null || value === undefined) continue;
          const d = decOfAmount(rates, rate, value);
          if (d !== null && !d.isZero()) map.get(clean)!.add(rate.trim());
        }
      }
    }
  }
  return map;
}

export interface SheetColumnGroups {
  tax: Map<string, Set<string>>;
  ret: Map<string, Set<string>>;
  hasAiu: boolean;
  needsDivisa: boolean;
  aiuTax: Map<string, Set<string>>;
}

function addRates(target: Map<string, Set<string>>, breakdown: unknown): void {
  if (!isDict(breakdown)) return;
  for (const [type, rates] of Object.entries(breakdown)) {
    if (!isDict(rates)) continue;
    if (!target.has(type)) target.set(type, new Set());
    for (const [rate, amount] of Object.entries(rates)) {
      const d = decOfAmount(rates, rate, amount);
      if (d === null || !d.gtZero()) continue;
      const clean = !rate.endsWith("%") && rate !== "Fijo" ? `${rate}%` : rate;
      target.get(type)!.add(clean);
    }
  }
}

export function determineSheetColumnsGrouped(list: Iterable<Doc>, _map: Map<string, Set<string>>, isGlobal = false): SheetColumnGroups {
  const out: SheetColumnGroups = { tax: new Map(), ret: new Map(), hasAiu: false, needsDivisa: false, aiuTax: new Map() };
  const seen = new Set<unknown>();
  for (const doc of list) {
    if (!isDict(doc) || !truthy(doc)) continue;
    const id = doc.doc_id;
    if (truthy(id) && seen.has(id)) continue;
    if (truthy(id)) seen.add(id);
    let isAiu = false;
    if (isGlobal) {
      const aiu = doc.AIU;
      if (isDict(aiu) && truthy(aiu)) isAiu = true;
    } else if (truthy(doc.Administracion) || truthy(doc.Imprevisto) || truthy(doc.Utilidad)) {
      isAiu = true;
    }
    if (isAiu) out.hasAiu = true;
    addRates(isAiu ? out.aiuTax : out.tax, get(doc, "Desglose Impuestos", {}));
    addRates(out.ret, get(doc, "Desglose Retenciones", {}));
    if (get(doc, "Divisa", DEFAULT_CURRENCY) !== DEFAULT_CURRENCY) out.needsDivisa = true;
  }
  return out;
}

export interface ListingInfo {
  folio: string;
  prefix: string;
  reception_date: string;
  status: string;
}

/**
 * create_txn_flat_data(resumen, global_has_aiu, global_needs_divisa, negate) for a stored
 * record: the values come from record._row (built with both globals on), the listing
 * fields are overlaid, and the Decimal str() of every Decimal key is rebuilt from the
 * record because Python measures column widths with it.
 */
export function flatFromRecord(record: Doc, info: ListingInfo, globalHasAiu: boolean, globalNeedsDivisa: boolean, negate: boolean): Doc {
  const row = record._row as Doc;
  const src = row.flat as Doc;
  const negated = (row.negated ?? {}) as Doc;
  const flat: Doc = {};
  for (const [k, v] of Object.entries(src)) {
    flat[k] = v;
    if (isFloatKey(src, k)) markFloat(flat, k);
  }
  flat["Folio"] = info.folio ?? "";
  flat["Prefijo"] = info.prefix ?? "";
  flat["Fecha Recepción"] = normalizeDateFormat(info.reception_date ?? "");
  flat["Estado"] = info.status ?? "";

  const decs = new Map<string, Dec>();
  const isAiuDoc = isDict(record.AIU) && truthy(record.AIU);
  if (globalHasAiu) {
    if (isAiuDoc) {
      const aiu = record.AIU as Doc;
      for (const k of ["Costo de Obra", "Administracion", "Imprevisto", "Utilidad", "Exento AIU"]) decs.set(k, getValueFromDict(aiu, k));
      decs.set("Total AIU", decs.get("Administracion")!.add(decs.get("Imprevisto")!).add(decs.get("Utilidad")!));
    } else {
      for (const k of AIU_KEYS) decs.set(k, ZERO_0);
    }
  }
  const aiuSuffix = isAiuDoc ? " AIU" : "";
  const breakdown = (key: string, basesKey: string, suffix: string) => {
    const data = get(record, key, {});
    if (!isDict(data)) return;
    const bases = get(record, basesKey, {});
    for (const [name, rates] of Object.entries(data)) {
      if (!isDict(rates)) continue;
      for (const [rate, value] of Object.entries(rates)) {
        const cleaned = cleanPercentageFormat(rate) as string;
        const fixed = FIXED.includes(rate);
        const k = fixed ? `${name}${suffix}` : `${name} ${cleaned}${suffix}`;
        const d = Dec.parse(strOf(rates, rate, value));
        if (d !== null) decs.set(k, d);
        if (fixed || d === null) continue;
        const baseKey = `Base ${name} ${cleaned}${suffix}`;
        const xmlRates = isDict(bases) ? bases[name] : undefined;
        const xmlBase = isDict(xmlRates) ? xmlRates[rate] : undefined;
        if (xmlBase !== undefined && xmlBase !== null) {
          const b = Dec.parse(strOf(xmlRates as Doc, rate, xmlBase));
          if (b !== null) decs.set(baseKey, b);
          continue;
        }
        const pct = Dec.parse(rate.replace(/%/g, "").trim());
        if (pct === null) continue;
        const pctDec = pct.div(HUNDRED);
        if (pctDec.gtZero()) decs.set(baseKey, d.div(pctDec));
      }
    }
  };
  breakdown("Desglose Impuestos", "Bases Impuestos", aiuSuffix);
  breakdown("Desglose Retenciones", "Bases Retenciones", "");

  decs.set("Total", getValueFromDict(record, "Total Documento"));
  const exento = getValueFromDict(record, "Total Exento").add(Dec.parse("0")!);
  const adj = getValueFromDict(record, "Recargo Detalle")
    .add(getValueFromDict(record, "Recargo Global"))
    .sub(getValueFromDict(record, "Descuento Global"));
  decs.set("Exento", exento.add(adj));
  if (isAiuDoc && globalHasAiu) {
    const ex = decs.get("Exento")!;
    const exAiu = decs.get("Exento AIU") ?? ZERO_0;
    if (!ex.isZero() && exAiu.isZero()) {
      decs.set("Exento AIU", ex);
      decs.set("Exento", ZERO_0);
    } else if (!exAiu.isZero()) {
      decs.set("Exento", ZERO_0);
    }
  }

  for (const [k, d] of decs) {
    if (!(k in flat)) continue;
    const neg = negate && k in negated && d.gtZero();
    setDecimalStr(flat, k, (neg ? d.negate() : d).toString());
  }
  decs.clear();
  const diff = getValueFromDict(record, "Diferencia");
  if ("Diferencia" in flat) setDecimalStr(flat, "Diferencia", diff.toString());

  if (negate) {
    for (const [k, v] of Object.entries(negated)) {
      flat[k] = v;
      if (isFloatKey(negated, k)) markFloat(flat, k);
    }
  }
  if (!globalHasAiu) for (const k of AIU_KEYS) delete flat[k];
  if (!globalNeedsDivisa) delete flat["Divisa"];
  return flat;
}
