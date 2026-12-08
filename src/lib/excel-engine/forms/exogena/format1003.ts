// Port of core/excel_engine/forms/exogena/format_1003.py (Retenciones que le practicaron, from Emitido).
import type { Doc } from "../../utils/py";
import { Dec } from "../../utils/pyDecimal";
import type { ExoEntry } from "./aggregator";
import { DEFAULT_CONCEPTO_1003 } from "./constants";

const ZERO = Dec.parse("0")!;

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

export function generate1003Records(aggregated: Map<string, ExoEntry>): Doc[] {
  const records: Doc[] = [];
  for (const data of aggregated.values()) {
    const rf = clamp(data.rete_fuente.sub(data.rete_fuente_from_credit_notes));
    const ri = clamp(data.rete_iva.sub(data.rete_iva_from_credit_notes));
    if (rf.isZero() && ri.isZero()) continue;
    const pago = data.ingreso_bruto.add(data.debit_notes_total);
    const n = data.name_parts;
    records.push({
      Concepto: DEFAULT_CONCEPTO_1003,
      "Tipo Documento": data.tipo_id_codigo,
      "Numero Identificacion": data.nit,
      DV: data.dv,
      "Primer Apellido": n.primer_apellido,
      "Segundo Apellido": n.segundo_apellido,
      "Primer Nombre": n.primer_nombre,
      "Otros Nombres": n.otros_nombres,
      "Razon Social": n.razon_social,
      Direccion: data.direccion,
      "Cod Dpto": data.departamento,
      "Cod Mun": data.municipio,
      "Valor Acumulado Pago": roundToInteger(pago),
      "Retencion Practicada": roundToInteger(rf.add(ri)),
    });
  }
  return records.sort(byNit);
}
