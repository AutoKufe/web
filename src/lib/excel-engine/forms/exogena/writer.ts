// Port of core/excel_engine/forms/exogena/writer.py (DIAN Exogena F-form sheets).
import type { Props, SpecFormat, SpecWorkbook, SpecWorksheet } from "../../excel/spec";
import { type Doc, pyLen } from "../../utils/py";
import {
  CONCEPTOS_1001,
  CONCEPTOS_1003,
  CONCEPTOS_1007,
  EXOGENA_GENERIC_FILL_COLOR,
  EXOGENA_HEADER_FILL_COLOR,
  EXOGENA_HEURISTIC_FILL_COLOR,
  EXOGENA_MONETARY_FORMAT,
} from "./constants";

const NAMES = ["Primer Apellido", "Segundo Apellido", "Primer Nombre", "Otros Nombres"];

export const COLUMNS_1001 = [
  "Concepto", "Tipo Documento", "Numero Identificacion", ...NAMES, "Razon Social",
  "Direccion", "Cod Dpto", "Cod Mun", "Pais",
  "Pago Deducible", "Pago No Deducible",
  "IVA Mayor Valor Deducible", "IVA Mayor Valor No Deducible",
  "Retencion Renta Practicada", "Retencion Renta Asumida",
  "Retencion IVA Regimen Comun", "Retencion IVA No Domiciliados",
];
export const COLUMNS_1003 = [
  "Concepto", "Tipo Documento", "Numero Identificacion", "DV", ...NAMES, "Razon Social",
  "Direccion", "Cod Dpto", "Cod Mun", "Valor Acumulado Pago", "Retencion Practicada",
];
export const COLUMNS_1005 = [
  "Tipo Documento", "Numero Identificacion", "DV", ...NAMES, "Razon Social",
  "Impuesto Descontable", "IVA Devoluciones", "IVA Mayor Valor Costo",
];
export const COLUMNS_1006 = [
  "Tipo Documento", "Numero Identificacion", "DV", ...NAMES, "Razon Social",
  "Impuesto Generado", "IVA Recuperado Devoluciones", "Impuesto Consumo",
];
export const COLUMNS_1007 = [
  "Concepto", "Tipo Documento", "Numero Identificacion", ...NAMES, "Razon Social",
  "Pais", "Ingreso Bruto", "Devoluciones Descuentos",
];
export const COLUMNS_2276 = [
  "Entidad Informante", "Tipo Documento", "Numero Identificacion",
  "Primer Apellido", "Segundo Apellido", "Primer Nombre", "Otros Nombres",
  "Direccion", "Cod Dpto", "Cod Mun", "Pais",
  "Pagos Salarios", "Emolumentos Eclesiasticos", "Bonos Tarjetas Vales", "Exceso Alimentacion",
  "Honorarios", "Servicios", "Comisiones", "Prestaciones Sociales", "Viaticos",
  "Gastos Representacion", "Compensaciones Cooperativas", "Apoyos Economicos", "Otros Pagos",
  "Cesantias Pagadas", "Cesantias Consignadas Fondo", "Auxilio Cesantias Reg Trad",
  "Pensiones Jubilacion", "Total Ingresos Brutos", "Aportes Salud", "Aportes Pension Solidaridad",
  "Aportes Voluntarios RAIS", "Aportes Voluntarios Pensiones", "Aportes AFC", "Aportes AVC",
  "Retenciones Fuente", "IVA Mayor Valor", "Retencion IVA", "Alimentacion No Gravada",
  "Ingreso Laboral Promedio 6 Meses", "Tipo Documento Dependiente",
  "Numero Identificacion Dependiente", "Fideicomiso", "Tipo Documento Fideicomiso",
  "Contrato Colaboracion",
];

const MONETARY_1001 = new Set([
  "Pago Deducible", "Pago No Deducible",
  "IVA Mayor Valor Deducible", "IVA Mayor Valor No Deducible",
  "Retencion Renta Practicada", "Retencion Renta Asumida",
  "Retencion IVA Regimen Comun", "Retencion IVA No Domiciliados",
]);
const MONETARY_1003 = new Set(["Valor Acumulado Pago", "Retencion Practicada"]);
const MONETARY_1005 = new Set(["Impuesto Descontable", "IVA Devoluciones", "IVA Mayor Valor Costo"]);
const MONETARY_1006 = new Set(["Impuesto Generado", "IVA Recuperado Devoluciones", "Impuesto Consumo"]);
const MONETARY_1007 = new Set(["Ingreso Bruto", "Devoluciones Descuentos"]);
const MONETARY_2276 = new Set(COLUMNS_2276.slice(COLUMNS_2276.indexOf("Pagos Salarios"), COLUMNS_2276.indexOf("Tipo Documento Dependiente")));

const REVIEW_1001 = new Set([
  "Concepto", "Pago No Deducible",
  "IVA Mayor Valor Deducible", "IVA Mayor Valor No Deducible",
  "Retencion Renta Asumida", "Retencion IVA No Domiciliados",
]);
const REVIEW_1003 = new Set(["Concepto"]);
const REVIEW_1005 = new Set(["IVA Mayor Valor Costo"]);
const REVIEW_1006 = new Set<string>();
const REVIEW_1007 = new Set(["Concepto"]);
const REVIEW_2276 = new Set(["Entidad Informante", "Aportes Voluntarios RAIS", "Aportes AVC"]);

const NAME_COLUMNS = new Set(NAMES);

const LEGEND_COL_A_WIDTH = 20;
const LEGEND_COL_B_WIDTH = 60;
const LEGEND_SEPARATOR_WIDTH = 2;
const DATA_COL_OFFSET = 3;

type LegendItem = [string, string, "generic" | "heuristic"];
const HEURISTIC_ITEM: LegendItem = ["Dato Heuristico", "Nombres de persona natural separados automaticamente, verificar orden", "heuristic"];
const LEGEND_ITEMS_WITH_REVIEW: LegendItem[] = [
  ["Valor Por Defecto", "Valor asignado por defecto, revisar y corregir si es necesario", "generic"],
  HEURISTIC_ITEM,
];
const LEGEND_ITEMS_WITHOUT_REVIEW: LegendItem[] = [HEURISTIC_ITEM];

const fill = (color: string): Props => ({ bg_color: `#${color}`, pattern: 1 });

function writeLegendSidebar(workbook: SpecWorkbook, ws: SpecWorksheet, hasReviewCols: boolean): void {
  const border = { border: 1, border_color: "#404040" };
  ws.setColumnRaw(0, LEGEND_COL_A_WIDTH);
  ws.setColumnRaw(1, LEGEND_COL_B_WIDTH);
  ws.setColumnRaw(2, LEGEND_SEPARATOR_WIDTH);
  ws.merge(0, 0, 0, 1);
  ws.put(0, 0, "COLORES DE REFERENCIA", workbook.addFormat({
    bold: true, font_color: "#FFFFFF", font_size: 11, ...fill("808080"), align: "center", valign: "vcenter", ...border,
  }));
  ws.put(0, 1, null, workbook.addFormat({ ...border }));
  const items = hasReviewCols ? LEGEND_ITEMS_WITH_REVIEW : LEGEND_ITEMS_WITHOUT_REVIEW;
  items.forEach(([title, description, colorType], idx) => {
    const row = idx + 1;
    const f = fill(colorType === "generic" ? EXOGENA_GENERIC_FILL_COLOR : EXOGENA_HEURISTIC_FILL_COLOR);
    ws.put(row, 0, title, workbook.addFormat({ ...f, font_size: 11, bold: true, ...border, align: "center", valign: "vcenter" }));
    ws.put(row, 1, description, workbook.addFormat({ ...f, font_size: 11, ...border, align: "left", valign: "vcenter" }));
  });
}

/** Python str() of a record value. */
function pyText(v: unknown): string {
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}

function writeSheet(
  workbook: SpecWorkbook,
  ws: SpecWorksheet,
  columns: string[],
  records: Doc[],
  monetaryCols: Set<string>,
  reviewCols: Set<string>,
  conceptoCodes: Record<string, string> | null,
): void {
  const dataStartRow = 1;
  const colOffset = DATA_COL_OFFSET;
  writeLegendSidebar(workbook, ws, reviewCols.size > 0);

  const headerFmt = workbook.addFormat({
    bold: true, font_color: "#FFFFFF", font_size: 11, ...fill(EXOGENA_HEADER_FILL_COLOR),
    align: "center", valign: "vcenter", text_wrap: true, border: 1,
  });
  const cellFormats = new Map<string, SpecFormat>();
  const cellFormat = (isMoney: boolean, fillColor: string | null): SpecFormat => {
    const key = `${isMoney}|${fillColor ?? ""}`;
    let f = cellFormats.get(key);
    if (!f) {
      let props: Props = { border: 1 };
      if (isMoney) props = { ...props, num_format: EXOGENA_MONETARY_FORMAT, align: "right" };
      if (fillColor) props = { ...props, ...fill(fillColor) };
      f = workbook.addFormat(props);
      cellFormats.set(key, f);
    }
    return f;
  };

  columns.forEach((name, i) => ws.put(0, i + colOffset, name, headerFmt));
  const widths = columns.map((c) => pyLen(c));

  records.forEach((record, k) => {
    const rowIdx = k + dataStartRow;
    const hasSplitName = Boolean(record["Primer Apellido"] ?? "");
    columns.forEach((name, i) => {
      const value = name in record ? record[name] : "";
      let fillColor: string | null = null;
      if (reviewCols.has(name)) fillColor = EXOGENA_GENERIC_FILL_COLOR;
      if (hasSplitName && NAME_COLUMNS.has(name)) fillColor = EXOGENA_HEURISTIC_FILL_COLOR;
      ws.put(rowIdx, i + colOffset, value as string | number | null, cellFormat(monetaryCols.has(name), fillColor));
      if (value !== null && value !== undefined) widths[i] = Math.max(widths[i], pyLen(pyText(value)));
    });
  });

  widths.forEach((w, i) => ws.setColumnRaw(i + colOffset, Math.min(w + 2, 40)));
  ws.freezePanes(1, 0);

  if (conceptoCodes && records.length && columns.includes("Concepto")) {
    const col = columns.indexOf("Concepto") + colOffset;
    ws.dataValidation(dataStartRow, col, records.length + dataStartRow - 1, col, {
      validate: "list",
      source: Object.keys(conceptoCodes).sort(),
      ignore_blank: false,
      error_title: "Concepto Exogena",
      error_message: "Concepto invalido. Use codigos DIAN aplicables.",
      input_title: "Concepto",
      input_message: "Seleccione el concepto DIAN aplicable",
      show_input: false,
      show_error: false,
    });
  }
}

type FormSheet = [string, string, string[], Set<string>, Set<string>, Record<string, string> | null];
const FORM_SHEETS: FormSheet[] = [
  ["1001", "F1001-Pagos y Retenciones", COLUMNS_1001, MONETARY_1001, REVIEW_1001, CONCEPTOS_1001],
  ["1003", "F1003-Retenciones Practicadas", COLUMNS_1003, MONETARY_1003, REVIEW_1003, CONCEPTOS_1003],
  ["1005", "F1005-IVA Descontable", COLUMNS_1005, MONETARY_1005, REVIEW_1005, null],
  ["1006", "F1006-IVA Generado", COLUMNS_1006, MONETARY_1006, REVIEW_1006, null],
  ["1007", "F1007-Ingresos", COLUMNS_1007, MONETARY_1007, REVIEW_1007, CONCEPTOS_1007],
  ["2276", "F2276-Rentas Trabajo", COLUMNS_2276, MONETARY_2276, REVIEW_2276, null],
];

/** Append the F-form sheets that have records; all or nothing. */
export function writeExogenaSheets(workbook: SpecWorkbook, recordsByForm: Record<string, Doc[]>): void {
  if (!Object.values(recordsByForm).some((r) => r && r.length)) return;
  const added: string[] = [];
  try {
    for (const [form, sheetName, columns, monetary, review, conceptos] of FORM_SHEETS) {
      const records = recordsByForm[form] ?? [];
      if (!records.length) continue;
      const ws = workbook.addWorksheet(sheetName);
      added.push(sheetName);
      writeSheet(workbook, ws, columns, records, monetary, review, conceptos);
    }
  } catch (e) {
    for (const name of added) workbook.removeWorksheet(name);
    throw e;
  }
}
