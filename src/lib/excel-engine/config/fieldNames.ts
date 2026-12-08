// Port of core/excel_engine/config/field_names.py (generated from the Python data).

export const FIELDS: Record<string, string> = {
  "document_type": "Tipo de Documento",
  "doc_id": "CUFE/CUDE",
  "folio": "Folio",
  "prefix": "Prefijo",
  "issue_date": "Fecha Emisión",
  "reception_date": "Fecha Recepción",
  "due_date": "Fecha Vencimiento",
  "ref_issue_date": "Fecha Emision Referencia",
  "issuer_nit": "NIT Emisor",
  "issuer_name": "Nombre Emisor",
  "receiver_nit": "NIT Receptor",
  "receiver_name": "Nombre Receptor",
  "third_party_type": "Tipo de P. Tercero",
  "person_type": "Persona",
  "total": "Total",
  "total_document": "Total Documento",
  "total_recalculated": "Total Recalculado",
  "total_gross": "Total Bruto Factura",
  "total_discounts": "Total Descuentos",
  "total_taxes": "Total Impuestos",
  "exempt": "Exento",
  "exempt_aiu": "Exento AIU",
  "obra_cost": "Costo de Obra",
  "administration": "Administracion",
  "unforeseen": "Imprevisto",
  "utility": "Utilidad",
  "total_aiu": "Total AIU",
  "audit": "Diferencia",
  "alert": "Alerta",
  "alert_type": "Tipo Alerta",
  "alert_detail": "Detalle Alerta",
  "alert_source": "Origen Alerta",
  "payment_method": "Medio de pago",
  "payment_form": "Forma de pago",
  "currency": "Moneda",
  "municipality": "Municipio",
  "email": "Correo",
  "reference": "Referencia",
  "event_code": "Evento Código",
  "event_name": "Evento Nombre",
  "event_description": "Evento Descripción",
  "original_doc_id": "Documento Original ID (Evento)",
  "original_doc_uuid": "Documento Original UUID (Evento)",
  "tax_breakdown": "Desglose Impuestos",
  "retention_breakdown": "Desglose Retenciones",
  "tax_bases": "Bases Impuestos",
  "retention_bases": "Bases Retenciones",
  "line_info": "Información por Línea",
  "global_charge": "Recargo Global",
  "detail_charge": "Recargo Detalle",
  "global_discount": "Descuento Global",
  "detail_discount": "Descuento Detalle",
  "unlisted_taxes": "Impuestos No Listados",
  "total_exempt": "Total Exento",
  "aiu": "AIU",
  "worker_nit": "NIT Trabajador",
  "worker_name": "Nombre Trabajador",
  "period_start": "Fecha Inicio Periodo",
  "period_end": "Fecha Fin Periodo",
  "total_earned": "Total Devengado",
  "total_deducted": "Total Deducido",
  "net_pay": "Total Neto A Pagar"
};

export const TABLES: Record<string, string> = {
  "income": "Tabla_Ingresos",
  "expenses": "Tabla_Egresos",
  "voided_txns": "Tabla_Anuladas",
  "payrolls": "Tabla_Nominas",
  "voided_payrolls": "Tabla_Nominas_Anuladas"
};

export const SHEETS: Record<string, string> = {
  "income": "Ingresos",
  "expenses": "Egresos",
  "voided_txns": "Anuladas",
  "payrolls": "Nominas",
  "voided_payrolls": "Nominas Anuladas",
  "consolidated": "Consolidado"
};

export const SECTIONS: Record<string, string> = {
  "document": "DOCUMENTO",
  "issuer": "EMISOR",
  "receiver": "RECEPTOR",
  "taxes": "IMPUESTOS",
  "retentions": "RETENCIONES",
  "aiu": "AIU",
  "totals": "TOTALES",
  "metadata": "METADATA",
  "audit": "AUDITORIA",
  "worker": "TRABAJADOR",
  "period": "PERIODO",
  "earnings": "DEVENGADOS",
  "deductions": "DEDUCCIONES"
};

export const GROUPS: Record<string, string> = {
  "emitted": "Emitido",
  "received": "Recibido"
};

export const BASE_COLUMNS_INGRESOS: string[] = [
  "Tipo de Documento",
  "CUFE/CUDE",
  "Folio",
  "Prefijo",
  "Fecha Emisión",
  "Fecha Recepción",
  "NIT Emisor",
  "Nombre Emisor",
  "NIT Receptor",
  "Nombre Receptor",
  "Tipo de P. Tercero"
];

export const BASE_COLUMNS_EGRESOS: string[] = [
  "Tipo de Documento",
  "CUFE/CUDE",
  "Folio",
  "Prefijo",
  "Fecha Emisión",
  "Fecha Recepción",
  "NIT Emisor",
  "Nombre Emisor",
  "Tipo de P. Tercero",
  "NIT Receptor",
  "Nombre Receptor"
];

export const AIU_COLUMNS: string[] = [
  "Costo de Obra",
  "Administracion",
  "Imprevisto",
  "Utilidad",
  "Total AIU"
];

