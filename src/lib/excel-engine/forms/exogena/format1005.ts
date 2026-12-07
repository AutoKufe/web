// Port of core/excel_engine/forms/exogena/format_1005.py (IVA Descontable, from Recibido).
import type { Doc } from "../../utils/py";
import { Dec } from "../../utils/pyDecimal";
import type { ExoEntry } from "./aggregator";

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

export function generate1005Records(aggregated: Map<string, ExoEntry>, ivaDeductionRatio: Dec = ONE): Doc[] {
  const records: Doc[] = [];
  for (const data of aggregated.values()) {
    const ivaBruto = clamp(data.iva_generado.add(data.iva_from_debit_notes));
    const ivaDev = clamp(data.iva_from_credit_notes);
    if (ivaBruto.isZero() && ivaDev.isZero()) continue;
    const n = data.name_parts;
    records.push({
      "Tipo Documento": data.tipo_id_codigo,
      "Numero Identificacion": data.nit,
      DV: data.dv,
      "Primer Apellido": n.primer_apellido,
      "Segundo Apellido": n.segundo_apellido,
      "Primer Nombre": n.primer_nombre,
      "Otros Nombres": n.otros_nombres,
      "Razon Social": n.razon_social,
      "Impuesto Descontable": roundToInteger(ivaBruto.mul(ivaDeductionRatio)),
      "IVA Devoluciones": roundToInteger(ivaDev),
      "IVA Mayor Valor Costo": roundToInteger(ivaBruto.mul(ONE.sub(ivaDeductionRatio))),
    });
  }
  return records.sort(byNit);
}
