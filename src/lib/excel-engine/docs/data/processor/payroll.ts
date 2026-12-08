// Port of core/excel_engine/docs/data/processor/payroll.py (voided payrolls by correction, partial adjustments).
import { type Doc, pyFloat, truthy } from "../../../utils/py";

const isDict = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const getStr = (d: Doc, key: string): unknown => (key in d ? d[key] : "");

/** datetime.strptime(s, '%d/%m/%Y'): day and month take 1 or 2 digits; null where Python raises. */
function parseDdMmYyyy(s: string): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  const t = Date.UTC(y, mo - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return t;
}

/** are_same_payroll_period: both dates DD/MM/YYYY (first word) within 45 days; False on any parse error. */
export function areSamePayrollPeriod(date1: unknown, date2: unknown): boolean {
  if (!truthy(date1) || !truthy(date2)) return false;
  // Non-string dates are datetimes in Python; stored data only carries strings, and any other value raises.
  if (typeof date1 !== "string" || typeof date2 !== "string") return false;
  const w1 = date1.split(/\s+/).filter(Boolean)[0];
  const w2 = date2.split(/\s+/).filter(Boolean)[0];
  if (w1 === undefined || w2 === undefined) return false;
  const t1 = parseDdMmYyyy(w1);
  const t2 = parseDdMmYyyy(w2);
  if (t1 === null || t2 === null) return false;
  return Math.abs(Math.round((t1 - t2) / 86400000)) <= 45;
}

/** get_payroll_total_value: first parseable of the total fields, 0.0 otherwise. */
export function getPayrollTotalValue(payrollData: Doc): number {
  for (const field of ["Total Neto A Pagar", "Total", "Total Devengado", "ComprobanteTotal"]) {
    let value = payrollData[field];
    if (value === null || value === undefined) continue;
    if (typeof value === "string") value = value.replace(/,/g, ".");
    const f = pyFloat(value);
    if (f !== null) return f;
  }
  return 0.0;
}

export type VoidedPayrollGroup = { payroll_original: Doc; payroll_adjustment: Doc; match_type: string };

/** detect_voided_payrolls_by_correction: (voided groups, remaining payrolls in input order). */
export function detectVoidedPayrollsByCorrection(payrollDocs: Map<string, unknown>): [VoidedPayrollGroup[], Map<string, unknown>] {
  const base = new Map<string, Doc>();
  const corr = new Map<string, Doc>();
  for (const [filename, data] of payrollDocs) {
    if (!isDict(data)) continue;
    const tipoDoc = String(getStr(data, "Tipo de Documento")).toLowerCase();
    const tag = String(getStr(data, "doc_type_tag")).toLowerCase();
    const isCorrection =
      tipoDoc.includes("ajuste") || tipoDoc.includes("nota de ajuste") || tag === "nominaindividualdeajuste" ||
      truthy(data.is_payroll_adjustment ?? false);
    (isCorrection ? corr : base).set(filename, data);
  }

  const voided: VoidedPayrollGroup[] = [];
  const processed = new Set<string>();
  for (const [corrName, corrData] of corr) {
    if (processed.has(corrName)) continue;
    const employerNit = getStr(corrData, "NIT Emisor");
    const employeeNit = getStr(corrData, "NIT Receptor");
    const corrDate = getStr(corrData, "Fecha Emisión");
    let found: [string, Doc] | null = null;
    for (const [baseName, baseData] of base) {
      if (processed.has(baseName)) continue;
      if (getStr(baseData, "NIT Emisor") === employerNit && getStr(baseData, "NIT Receptor") === employeeNit) {
        if (areSamePayrollPeriod(getStr(baseData, "Fecha Emisión"), corrDate)) {
          found = [baseName, baseData];
          break;
        }
      }
    }
    if (found) {
      const [baseName, baseData] = found;
      if (Math.abs(getPayrollTotalValue(baseData) + getPayrollTotalValue(corrData)) < 1.0) {
        voided.push({ payroll_original: baseData, payroll_adjustment: corrData, match_type: "total_void" });
        processed.add(baseName);
        processed.add(corrName);
      } else {
        corrData._is_partial_adjustment = true;
        corrData._base_payroll_reference = baseName;
      }
    } else {
      processed.add(corrName);
    }
  }

  const remaining = new Map<string, unknown>();
  for (const [filename, data] of payrollDocs) if (!processed.has(filename)) remaining.set(filename, data);
  return [voided, remaining];
}

/** excel/formatter.py aplicar_formato_ajuste_parcial: keyed on _es_ajuste_parcial, which nothing sets. */
export function aplicarFormatoAjusteParcial(nominaData: Doc): Doc {
  if (truthy(nominaData._es_ajuste_parcial)) {
    for (const campo of ["Salario Basico", "Total Devengado", "Salud", "Pension", "Total Deduccion", "Total Neto A Pagar", "Total"]) {
      if (campo in nominaData) nominaData[`_formato_${campo}`] = "ajuste_parcial";
    }
  }
  return nominaData;
}

/** process_payrolls_with_corrections: (normal payrolls and partial adjustments, voided groups). */
export function processPayrollsWithCorrections(payrollDocs: Map<string, unknown>): [Map<string, unknown>, VoidedPayrollGroup[]] {
  if (payrollDocs.size === 0) return [new Map(), []];
  const [voided, remaining] = detectVoidedPayrollsByCorrection(payrollDocs);
  for (const [filename, data] of remaining) {
    if (isDict(data) && truthy(data._is_partial_adjustment)) remaining.set(filename, aplicarFormatoAjusteParcial(data));
  }
  return [remaining, voided];
}
