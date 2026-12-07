// Port of core/excel_engine/forms/exogena/constants.py (the codes the form writers use).

export const CONCEPTOS_1001: Record<string, string> = {
  "5002": "Honorarios",
  "5003": "Comisiones",
  "5004": "Servicios",
  "5005": "Arrendamientos",
  "5006": "Intereses y rendimientos financieros",
  "5007": "Compra de activos movibles",
  "5008": "Compra de activos fijos",
  "5015": "Impuestos como deduccion",
  "5016": "Demas costos y deducciones",
  "5020": "Compra activos fijos reales productivos",
  "5028": "Devolucion pagos anos anteriores",
  "5058": "Aportes, tasas, contribuciones",
  "5066": "Impuesto al consumo como deduccion",
};

export const DEFAULT_CONCEPTO_1001 = "5016";

export const CONCEPTOS_1003: Record<string, string> = {
  "1302": "Retenciones por ventas",
  "1303": "Retenciones por servicios",
  "1304": "Retenciones por honorarios",
  "1305": "Retenciones por comisiones",
  "1306": "Retenciones por intereses y rendimientos",
  "1307": "Retenciones por arrendamientos",
  "1308": "Retenciones por otros conceptos",
  "1309": "Retenciones a titulo de IVA",
  "1313": "Retenciones sobre ingresos tarjetas D/C",
  "1314": "Retenciones a titulo de timbre",
  "1315": "Retenciones por pagos al exterior",
};

export const DEFAULT_CONCEPTO_1003 = "1308";

export const CONCEPTOS_1007: Record<string, string> = {
  "4001": "Ingresos brutos operacionales",
  "4002": "Ingresos no operacionales",
  "4003": "Ingresos por intereses y rendimientos financieros",
  "4004": "Ingresos por comisiones",
  "4005": "Ingresos por honorarios",
  "4006": "Ingresos por servicios",
  "4007": "Ingresos por arrendamientos",
  "4008": "Ingresos por exportaciones",
  "4010": "Ingresos obtenidos en el exterior",
  "4016": "Ingresos como mandatario o contratista",
  "4019": "Ingresos por devoluciones, rebajas y descuentos",
  "4020": "Ingresos por venta de activos fijos",
  "4021": "Otros ingresos",
};

export const DEFAULT_CONCEPTO_1007 = "4001";

export const COUNTRY_COLOMBIA = "169";

export const EXOGENA_HEADER_FILL_COLOR = "4472C4";
export const EXOGENA_GENERIC_FILL_COLOR = "FFCC99";
export const EXOGENA_HEURISTIC_FILL_COLOR = "FFFF99";
export const EXOGENA_MONETARY_FORMAT = "$ #,##0.00;[Red]-$ #,##0.00";
