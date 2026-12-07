// Port of core/excel_engine/excel/section_styles.py.
import { AIU_COLUMNS, FIELDS } from "../config/fieldNames";

const F_DETAIL_DISCOUNT = FIELDS.detail_discount;
const F_DETAIL_CHARGE = FIELDS.detail_charge;
const F_GLOBAL_DISCOUNT = FIELDS.global_discount;
const F_GLOBAL_CHARGE = FIELDS.global_charge;

export const SECTION_DEFINITIONS: [string, string[]][] = [
  ["DOCUMENTO", [FIELDS.document_type, FIELDS.doc_id, FIELDS.folio, FIELDS.prefix, FIELDS.issue_date, FIELDS.reception_date]],
  ["EMISOR", [FIELDS.issuer_nit, FIELDS.issuer_name]],
  ["RECEPTOR", [FIELDS.receiver_nit, FIELDS.receiver_name]],
  ["IMPUESTOS", []],
  ["RETENCIONES", []],
  ["AIU", AIU_COLUMNS],
  ["IMPUESTOS_AIU", []],
  ["AJUSTES_DETALLE", [F_DETAIL_DISCOUNT, F_DETAIL_CHARGE]],
  ["AJUSTES_GLOBALES", [F_GLOBAL_DISCOUNT, F_GLOBAL_CHARGE]],
  ["TOTALES", [FIELDS.exempt, FIELDS.total]],
  ["AUDITORIA", [FIELDS.audit, FIELDS.alert_type, FIELDS.alert_detail]],
  ["METADATA", [FIELDS.payment_method, "Estado", "Grupo", FIELDS.email, FIELDS.municipality]],
];

export const NOMINA_SECTION_DEFINITIONS: [string, string[]][] = [
  ["DOCUMENTO", [FIELDS.document_type, FIELDS.doc_id, FIELDS.folio, FIELDS.prefix, FIELDS.issue_date, FIELDS.reception_date]],
  ["EMISOR", [FIELDS.issuer_nit, FIELDS.issuer_name]],
  ["RECEPTOR", [FIELDS.receiver_nit, FIELDS.receiver_name]],
  ["TRABAJADOR", ["Tipo Trabajador", "Tipo Contrato", "Sueldo Contractual", "Salario Integral"]],
  [
    "DEVENGADO",
    [
      "Salario Basico", "Transporte", "Hras Extras Diarias", "Comisiones",
      "Primas", "Cesantias", "Intereses De Cesantias", "Vacaciones",
      "Incapacidades", "Bonificaciones", "Auxilios", "Otros Conceptos", "Bonos Electronicos",
      "Total Prestaciones", "Otros Ingresos", FIELDS.total_earned,
    ],
  ],
  [
    "DEDUCCIONES",
    [
      "Salud", "Pension", "Pension Voluntaria", "AFC",
      "Retencion Fuente", "Sindicatos", "Otras Deducciones",
      "Pagos A Terceros", "Anticipos", "Total Deduccion",
    ],
  ],
  ["TOTALES", [FIELDS.net_pay, FIELDS.total]],
  [
    "PERIODO",
    [
      "Periodo Nomina", "Fecha Ingreso", "Fecha Liquidacion Inicio",
      "Fecha Liquidacion Fin", "Fecha Pago", "Tiempo Laborado", "Fecha Retiro",
    ],
  ],
  ["METADATA", ["Estado", "Grupo"]],
];

export const IMPUESTOS_PREFIXES = [
  "IVA", "INC", "ICUI", "ICU", "ICL", "ADV", "IBUA",
  "IC Porcentual", "IC Datos", "IC ",
  "FtoHort", "Timbre", "INCarbono", "INCombust", "Sobretasa", "Sordicom",
  "Base IVA", "Base INC", "Base ICUI", "Base ICU", "Base ICL", "Base ADV", "Base IBUA",
  "Base IC", "Base FtoHort", "Base Timbre",
  "Base",
];

export const RETENCIONES_PREFIXES = ["Rete", "ReteIVA", "ReteFuente", "ReteRenta", "ReteICA", "AutoRete", "Base Rete"];

export function buildColumnToSectionMap(headers: string[], sheetType = "income"): Map<string, string> {
  const out = new Map<string, string>();
  for (const h of headers) out.set(h, determineSection(h, sheetType));
  return out;
}

export function determineSection(header: string, sheetType: string): string {
  if (sheetType === "payrolls" || sheetType === "voided_payrolls") {
    for (const [section, cols] of NOMINA_SECTION_DEFINITIONS) if (cols.includes(header)) return section;
    return "METADATA";
  }
  if (header === "Tipo de P. Tercero") {
    if (sheetType === "income") return "RECEPTOR";
    if (sheetType === "expenses") return "EMISOR";
    return "METADATA";
  }
  for (const [section, cols] of SECTION_DEFINITIONS) if (cols.includes(header)) return section;
  if (header.endsWith(" AIU") || header === "Exento AIU") return "IMPUESTOS_AIU";
  for (const p of RETENCIONES_PREFIXES) if (header.startsWith(p)) return "RETENCIONES";
  for (const p of IMPUESTOS_PREFIXES) if (header.startsWith(p)) return "IMPUESTOS";
  if ([F_DETAIL_DISCOUNT, F_DETAIL_CHARGE, "Descuento Detalle", "Recargo Detalle"].includes(header)) return "AJUSTES_DETALLE";
  if ([F_GLOBAL_DISCOUNT, F_GLOBAL_CHARGE, "Descuento Global", "Recargo Global"].includes(header)) return "AJUSTES_GLOBALES";
  if (header === "Ajuste") return "AJUSTES_DETALLE";
  if (header === "Divisa") return "DOCUMENTO";
  return "METADATA";
}

/** [(section, start_col, end_col)] with 1-based inclusive columns. */
export function getSectionSpans(headers: string[], sheetType = "income"): [string, number, number][] {
  const map = buildColumnToSectionMap(headers, sheetType);
  const spans: [string, number, number][] = [];
  let current: string | null = null;
  let start = 1;
  headers.forEach((h, i) => {
    const idx = i + 1;
    const section = map.get(h)!;
    if (section !== current) {
      if (current !== null) spans.push([current, start, idx - 1]);
      current = section;
      start = idx;
    }
  });
  if (current !== null) spans.push([current, start, headers.length]);
  return spans;
}
