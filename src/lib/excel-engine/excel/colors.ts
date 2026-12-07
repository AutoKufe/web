// Port of core/excel_engine/excel/colors.py (generated from the Python data).

export const ALERT_COLOR: string = "FF5050";

export const ALERT_COLORS: Record<string, string> = {
  "SOBRA": "FF5050",
  "FALTA": "FF5050"
};

export const ALERT_COLORS_ZEBRA: Record<string, Record<string, string>> = {
  "SOBRA": {
    "even": "FF5050",
    "odd": "E54545"
  },
  "FALTA": {
    "even": "FF5050",
    "odd": "E54545"
  }
};

export const ALERT_COLOR_ALT: string = "E54545";

export const ALERT_LEGEND: Record<string, [string, string]> = {
  "invoice": [
    "🔴 Factura",
    "Inconsistencia en la factura original de DIAN"
  ],
  "system": [
    "🟡 Sistema",
    "Posible error en la extraccion de datos"
  ]
};

export const CONSOLIDADO_COLORS: Record<string, Record<string, string>> = {
  "INCOME": {
    "section_title": "58D68D",
    "column_header": "82E0AA",
    "row_even": "EAFAF1",
    "row_odd": "D5F5E3",
    "highlight": "ABEBC6"
  },
  "EXPENSES": {
    "section_title": "E08080",
    "column_header": "ECA8A8",
    "row_even": "FCF0F0",
    "row_odd": "F8E0E0",
    "highlight": "F0C0C0"
  },
  "DIFFERENCE": {
    "section_title": "5DADE2",
    "column_header": "85C1E9",
    "row_even": "EBF5FB",
    "row_odd": "D6EAF8",
    "highlight": "AED6F1"
  },
  "WITHHOLDINGS": {
    "section_title": "D4956A",
    "column_header": "E8B896",
    "row_even": "FDF5F0",
    "row_odd": "FAE8DC",
    "highlight": "F0C8A8"
  }
};

export const DISCARD_COLORS: Record<string, string> = {
  "out_of_range": "FFCC99",
  "nc_ref_out_of_range": "FFFF99",
  "na_ref_out_of_range": "FFFF99",
  "application_response": "C8C8C8",
  "not_stored": "BDD7EE"
};

export const DISCARD_COLORS_ALT: Record<string, string> = {
  "out_of_range": "E6B88A",
  "nc_ref_out_of_range": "E6E68A",
  "na_ref_out_of_range": "E6E68A",
  "application_response": "D8D8D8",
  "not_stored": "A9C6E3"
};

export const DISCARD_LEGEND: Record<string, [string, string]> = {
  "out_of_range": [
    "🟧 Fuera de rango",
    "Documentos fuera del rango de fechas solicitado"
  ],
  "adj_ref_out_of_range": [
    "🟠 Ajuste ref. fuera",
    "Documentos de ajuste (NC/ND, Nóminas) con referencia fuera del rango"
  ],
  "application_response": [
    "⚪ Evento técnico",
    "Application Response - Eventos técnicos no descargables"
  ],
  "not_stored": [
    "🟦 Sin descargar",
    "En el listado pero aún no descargado en AutoKufe"
  ],
  "lost": [
    "🔴 Perdido",
    "No descargado/procesado"
  ]
};

export const FALLBACK_COLOR: string = "FF5050";

export const NOTE_ROW_COLOR: string = "FFF0F0";

export const SECTION_ALERT_COLORS: Record<string, Record<string, string>> = {
  "IMPUESTOS": {
    "alert_even": "E9CACD",
    "alert_odd": "DDC3CC",
    "alert_highlight": "C5B7C7"
  },
  "RETENCIONES": {
    "alert_even": "E9CDC7",
    "alert_odd": "DCCABF",
    "alert_highlight": "C3C4AE"
  },
  "TOTALES": {
    "alert_even": "EFC6CC",
    "alert_odd": "E9BCC7",
    "alert_highlight": "DDA8BE"
  },
  "AJUSTES_DETALLE": {
    "alert_even": "F4CAC7",
    "alert_odd": "F2C2BB",
    "alert_highlight": "ECAF9C"
  },
  "AJUSTES_GLOBALES": {
    "alert_even": "F3CAC6",
    "alert_odd": "EFC5BD",
    "alert_highlight": "E9B9AC"
  },
  "DOCUMENTO": {
    "alert_even": "FF5050",
    "alert_odd": "E54545",
    "alert_highlight": "FF5050"
  },
  "EMISOR": {
    "alert_even": "FF5050",
    "alert_odd": "E54545",
    "alert_highlight": "FF5050"
  },
  "RECEPTOR": {
    "alert_even": "FF5050",
    "alert_odd": "E54545",
    "alert_highlight": "FF5050"
  },
  "AUDITORIA": {
    "alert_even": "FF5050",
    "alert_odd": "E54545",
    "alert_highlight": "FF5050"
  },
  "METADATA": {
    "alert_even": "FF5050",
    "alert_odd": "E54545",
    "alert_highlight": "FF5050"
  },
  "AIU": {
    "alert_even": "F4CCC7",
    "alert_odd": "F2C7C1",
    "alert_highlight": "EFC1B5"
  },
  "IMPUESTOS_AIU": {
    "alert_even": "F3CAC6",
    "alert_odd": "EFC5BD",
    "alert_highlight": "E9B9AC"
  }
};

export const SECTION_COLORS: Record<string, Record<string, string>> = {
  "DOCUMENTO": {
    "section_header": "B0B0B0",
    "column_header": "D0D0D0",
    "row_even": "FAFAFA",
    "row_odd": "F0F0F0"
  },
  "EMISOR": {
    "section_header": "B0B0B0",
    "column_header": "D0D0D0",
    "row_even": "FAFAFA",
    "row_odd": "F0F0F0"
  },
  "RECEPTOR": {
    "section_header": "B0B0B0",
    "column_header": "D0D0D0",
    "row_even": "FAFAFA",
    "row_odd": "F0F0F0"
  },
  "IMPUESTOS": {
    "section_header": "5DADE2",
    "column_header": "85C1E9",
    "row_even": "EBF5FB",
    "row_odd": "D6EAF8",
    "highlight": "AED6F1"
  },
  "RETENCIONES": {
    "section_header": "58D68D",
    "column_header": "82E0AA",
    "row_even": "EAFAF1",
    "row_odd": "D5F5E3",
    "highlight": "ABEBC6"
  },
  "TOTALES": {
    "section_header": "A569BD",
    "column_header": "BB8FCE",
    "row_even": "F5EEF8",
    "row_odd": "EBDEF0",
    "highlight": "D7BDE2"
  },
  "AIU": {
    "section_header": "D4B896",
    "column_header": "E8D4B8",
    "row_even": "FDF8F0",
    "row_odd": "FAF0E6",
    "highlight": "F5E6D3"
  },
  "IMPUESTOS_AIU": {
    "section_header": "C9A86C",
    "column_header": "DBC19E",
    "row_even": "FBF6EF",
    "row_odd": "F5EDE0",
    "highlight": "EBD9C3"
  },
  "TRABAJADOR": {
    "section_header": "73C6B6",
    "column_header": "A3D9CC",
    "row_even": "E8F8F5",
    "row_odd": "D1F2EB",
    "highlight": "A9DFBF"
  },
  "DEVENGADO": {
    "section_header": "5DADE2",
    "column_header": "85C1E9",
    "row_even": "EBF5FB",
    "row_odd": "D6EAF8",
    "highlight": "AED6F1"
  },
  "DEDUCCIONES": {
    "section_header": "E67E22",
    "column_header": "F5B041",
    "row_even": "FEF9E7",
    "row_odd": "FCF3CF",
    "highlight": "F9E79F"
  },
  "AJUSTES_DETALLE": {
    "section_header": "D4956A",
    "column_header": "E8B896",
    "row_even": "FDF5F0",
    "row_odd": "FAE8DC",
    "highlight": "F0C8A8"
  },
  "AJUSTES_GLOBALES": {
    "section_header": "C9A86C",
    "column_header": "DBC19E",
    "row_even": "FBF6EF",
    "row_odd": "F5EDE0",
    "highlight": "EBD9C3"
  },
  "PERIODO": {
    "section_header": "7FB3D8",
    "column_header": "A8CCE4",
    "row_even": "EDF4FA",
    "row_odd": "DCEAF5"
  },
  "AUDITORIA": {
    "section_header": "B0B0B0",
    "column_header": "D0D0D0",
    "row_even": "FAFAFA",
    "row_odd": "F0F0F0"
  },
  "METADATA": {
    "section_header": "A0A0A0",
    "column_header": "C0C0C0",
    "row_even": "F8F8F8",
    "row_odd": "EFEFEF"
  }
};

export const SECTION_WARNING_COLORS: Record<string, Record<string, string>> = {
  "IMPUESTOS": {
    "warning_even": "F2E6A3",
    "warning_odd": "E8D98F",
    "warning_highlight": "D9C86B"
  },
  "RETENCIONES": {
    "warning_even": "F0EBA3",
    "warning_odd": "E6E08F",
    "warning_highlight": "D4D16B"
  },
  "TOTALES": {
    "warning_even": "F5E5AD",
    "warning_odd": "EBD999",
    "warning_highlight": "DFC875"
  },
  "AJUSTES_DETALLE": {
    "warning_even": "F8E8A8",
    "warning_odd": "F0DD94",
    "warning_highlight": "E5CD70"
  },
  "AJUSTES_GLOBALES": {
    "warning_even": "F7E7A6",
    "warning_odd": "EFDC92",
    "warning_highlight": "E4CC6E"
  },
  "DOCUMENTO": {
    "warning_even": "FFFF99",
    "warning_odd": "E6E68A",
    "warning_highlight": "FFFF99"
  },
  "EMISOR": {
    "warning_even": "FFFF99",
    "warning_odd": "E6E68A",
    "warning_highlight": "FFFF99"
  },
  "RECEPTOR": {
    "warning_even": "FFFF99",
    "warning_odd": "E6E68A",
    "warning_highlight": "FFFF99"
  },
  "AUDITORIA": {
    "warning_even": "FFFF99",
    "warning_odd": "E6E68A",
    "warning_highlight": "FFFF99"
  },
  "METADATA": {
    "warning_even": "FFFF99",
    "warning_odd": "E6E68A",
    "warning_highlight": "FFFF99"
  },
  "AIU": {
    "warning_even": "F7E7A6",
    "warning_odd": "EFDC92",
    "warning_highlight": "E4CC6E"
  },
  "IMPUESTOS_AIU": {
    "warning_even": "F7E7A6",
    "warning_odd": "EFDC92",
    "warning_highlight": "E4CC6E"
  }
};

export const WARNING_COLOR: string = "FFFF99";

export const WARNING_COLORS_ZEBRA: Record<string, string> = {
  "even": "FFFF99",
  "odd": "E6E68A"
};

export const WARNING_COLOR_ALT: string = "E6E68A";

