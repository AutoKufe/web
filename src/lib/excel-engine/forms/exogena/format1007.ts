// Port of core/excel_engine/forms/exogena/format_1007.py (Ingresos recibidos, from Emitido).
import type { Doc } from "../../utils/py";
import { Dec } from "../../utils/pyDecimal";
import type { ExoEntry } from "./aggregator";
import { DEFAULT_CONCEPTO_1007 } from "./constants";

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

export function generate1007Records(aggregated: Map<string, ExoEntry>): Doc[] {
  const records: Doc[] = [];
  for (const data of aggregated.values()) {
    const ingreso = data.ingreso_bruto.add(data.debit_notes_total);
    const dev = data.devoluciones;
    if (ingreso.isZero() && dev.isZero()) continue;
    const n = data.name_parts;
    records.push({
      Concepto: DEFAULT_CONCEPTO_1007,
      "Tipo Documento": data.tipo_id_codigo,
      "Numero Identificacion": data.nit,
      "Primer Apellido": n.primer_apellido,
      "Segundo Apellido": n.segundo_apellido,
      "Primer Nombre": n.primer_nombre,
      "Otros Nombres": n.otros_nombres,
      "Razon Social": n.razon_social,
      Pais: data.pais,
      "Ingreso Bruto": roundToInteger(ingreso),
      "Devoluciones Descuentos": roundToInteger(dev),
    });
  }
  return records.sort(byNit);
}
