// Port of core/excel_engine/config/constants.py (generated from the Python data).

export const RESUMEN_KEYS: Record<string, string> = {
  "group": "group",
  "doc_category": "doc_category",
  "reception_date": "reception_date",
  "folio": "folio",
  "prefix": "prefix",
  "status": "status"
};

export const EXCEL_STYLES: Record<string, string> = {
  "aiu_fill_color": "D5E8D4",
  "default_table_style": "TableStyleMedium9",
  "currency_format_cop": "$ #,##0.00;[Red]-$ #,##0.00",
  "hyperlink_color": "0563C1",
  "date_format": "dd/mm/yyyy"
};

export const CALCULATION_TOLERANCES = { total_void: 200.0, audit_tolerance: 200.0 };

export const MESES_ESPANOL: Record<number, string> = {
  "1": "Enero",
  "2": "Febrero",
  "3": "Marzo",
  "4": "Abril",
  "5": "Mayo",
  "6": "Junio",
  "7": "Julio",
  "8": "Agosto",
  "9": "Septiembre",
  "10": "Octubre",
  "11": "Noviembre",
  "12": "Diciembre"
};

export const DISPLAY_CONFIG = { show_adjustment_columns: false };

export const DEFAULT_TEXT = "No Encontrado";

export const DEFAULT_CURRENCY = "COP";

export const BASE_MONETARY_KEYS: string[] = [
  "Exento",
  "Total",
  "Costo de Obra",
  "Administracion",
  "Imprevisto",
  "Utilidad",
  "Total AIU",
  "Exento AIU",
  "Sueldo Contractual",
  "Salario Basico",
  "Transporte",
  "Hras Extras Diarias",
  "Comisiones",
  "Primas",
  "Cesantias",
  "Intereses De Cesantias",
  "Vacaciones",
  "Incapacidades",
  "Bonificaciones",
  "Auxilios",
  "Otros Conceptos",
  "Bonos Electronicos",
  "Total Prestaciones",
  "Otros Ingresos",
  "Total Devengado",
  "Salud",
  "Pension",
  "Retencion Fuente",
  "Sindicatos",
  "Otras Deducciones",
  "Pagos A Terceros",
  "Anticipos",
  "Total Deduccion",
  "Total Neto A Pagar"
];

export const AIU_BASE_COLUMNS: string[] = [
  "Costo de Obra",
  "Administracion",
  "Imprevisto",
  "Utilidad",
  "Total AIU"
];

export const AUDIT_TOLERANCE_COP = 1000.0;

export const DATE_COLUMNS: Set<string> = new Set([
  "Fecha Emisión",
  "Fecha Recepción"
]);
