// Port of core/excel_engine/forms/exogena/format_1001.py (Pagos y Retenciones, from Recibido).
import type { Doc } from "../../utils/py";
import { Dec } from "../../utils/pyDecimal";
import type { ExoEntry } from "./aggregator";
import { COUNTRY_COLOMBIA, DEFAULT_CONCEPTO_1001 } from "./constants";

const ZERO = Dec.parse("0")!;
const ONE = Dec.parse("1")!;

/** Python max(value, Decimal(0)). */
const clamp = (v: Dec): Dec => (ZERO.cmp(v) > 0 ? ZERO : v);

/** Nearest integer peso, ROUND_HALF_UP. */
function roundToInteger(v: Dec): number {
  return v.isZero() ? 0 : v.quantizeHalfUpInt();
}

const byNit = (a: Doc, b: Doc): number => {
  const x = a["Numero Identificacion"] as string;
  const y = b["Numero Identificacion"] as string;
  return x < y ? -1 : x > y ? 1 : 0;
};

export function generate1001Records(aggregated: Map<string, ExoEntry>, ivaDeductionRatio: Dec = ONE): Doc[] {
  const records: Doc[] = [];
  for (const data of aggregated.values()) {
    const pago = clamp(data.ingreso_bruto.add(data.debit_notes_total).sub(data.devoluciones));
    const rf = clamp(data.rete_fuente.sub(data.rete_fuente_from_credit_notes));
    const ri = clamp(data.rete_iva.sub(data.rete_iva_from_credit_notes));
    const ivaNeto = clamp(data.iva_generado.add(data.iva_from_debit_notes).sub(data.iva_from_credit_notes));
    if (pago.isZero() && rf.isZero() && ri.isZero()) continue;
    const n = data.name_parts;
    const ivaMayor = ivaNeto.mul(ONE.sub(ivaDeductionRatio));
    const colombia = data.pais === COUNTRY_COLOMBIA;
    records.push({
      Concepto: DEFAULT_CONCEPTO_1001,
      "Tipo Documento": data.tipo_id_codigo,
      "Numero Identificacion": data.nit,
      "Primer Apellido": n.primer_apellido,
      "Segundo Apellido": n.segundo_apellido,
      "Primer Nombre": n.primer_nombre,
      "Otros Nombres": n.otros_nombres,
      "Razon Social": n.razon_social,
      Direccion: data.direccion,
      "Cod Dpto": data.departamento,
      "Cod Mun": data.municipio,
      Pais: data.pais,
      "Pago Deducible": roundToInteger(pago),
      "Pago No Deducible": 0,
      "IVA Mayor Valor Deducible": roundToInteger(ivaMayor),
      "IVA Mayor Valor No Deducible": 0,
      "Retencion Renta Practicada": roundToInteger(rf),
      "Retencion Renta Asumida": 0,
      "Retencion IVA Regimen Comun": colombia ? roundToInteger(ri) : 0,
      "Retencion IVA No Domiciliados": colombia ? 0 : roundToInteger(ri),
    });
  }
  return records.sort(byNit);
}
