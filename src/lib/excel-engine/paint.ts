/**
 * Paints a workbook spec (Core excel_engine/excel/spec.py, version 1) into an
 * .xlsx. The parts are written directly as OOXML by xlsx/writer.ts; the output
 * is checked against Core's xlsxwriter painting of the same spec cell by cell
 * and style by style.
 */

import { writeXlsxAsync } from "./xlsx/writer";

type Cell = [number, number, string, unknown, number | null];

export interface SpecSheet {
  name: string;
  cols: [number, number, number][];
  rows: [number, number][];
  cells: Cell[];
  links: [number, number, string, string | null, string | null][];
  merges: [number, number, number, number][];
  tables: [number, number, number, number, string, string][];
  cond: [number, number, number, number, Record<string, unknown>][];
  validations: [number, number, number, number, Record<string, unknown>][];
  autofilter: [number, number, number, number] | null;
  freeze: [number, number] | null;
}

export interface WorkbookSpec {
  v: number;
  default_date_format: string;
  formats: Record<string, unknown>[];
  sheets: SpecSheet[];
}

/**
 * Spec -> .xlsx bytes. The first argument is unused; it keeps the signature of
 * the former ExcelJS painter so existing callers need no change.
 */
export async function paintSpec(_ExcelJS: unknown, spec: WorkbookSpec): Promise<ArrayBuffer> {
  const bytes = await writeXlsxAsync(spec);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
