/**
 * Writes a workbook spec (Core excel_engine/excel/spec.py, version 1) straight
 * to .xlsx bytes: the OOXML parts are built as strings and zipped with fflate.
 *
 * Output matches Core's xlsxwriter painting of the same spec cell by cell and
 * style by style (values, number formats, fonts, fills, borders, alignment,
 * widths, heights, merges, tables, links, validations, autofilter, freeze
 * panes). Formulas are written without cached values; Excel computes them on
 * load (fullCalcOnLoad).
 */

import { strToU8, zipSync, type Zippable } from "fflate";
import type { SpecSheet, WorkbookSpec } from "../paint";
import { StyleSheet } from "./styles";
import { THEME_XML } from "./theme";
import { nativeDeflateRaw, packZip } from "./zip";
import {
  absCellRef,
  ByteWriter,
  cellRef,
  colName,
  escapeAttr,
  escapeControl,
  escapeData,
  numberText,
  rangeRef,
} from "./xml";

type Cell = [number, number, string, unknown, number | null];

export interface WriteXlsxOptions {
  /** Deflate level 0-9 (default 6). */
  level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const COL_MAX = 16384;
const PRESERVE_WS = /^\s|\s$/;

// Excel 365 functions xlsxwriter prefixes with _xlfn. (worksheet._prepare_formula).
const DYNAMIC_FUNCTIONS =
  /\b(ANCHORARRAY|BYCOL|BYROW|CHOOSECOLS|CHOOSEROWS|DROP|EXPAND|FILTER|HSTACK|LAMBDA|MAKEARRAY|MAP|RANDARRAY|REDUCE|SCAN|SEQUENCE|SORT|SORTBY|SWITCH|TAKE|TEXTSPLIT|TOCOL|TOROW|UNIQUE|VSTACK|WRAPCOLS|WRAPROWS|XLOOKUP)\(/g;
const XLWS_FUNCTIONS = new Set(["FILTER", "SORT"]);

class SharedStrings {
  private readonly ids = new Map<string, number>();
  private readonly parts: string[] = [];
  count = 0;

  id(s: string): number {
    this.count++;
    let id = this.ids.get(s);
    if (id === undefined) {
      id = this.parts.length;
      this.ids.set(s, id);
      const text = escapeData(escapeControl(s));
      this.parts.push(PRESERVE_WS.test(text) ? `<si><t xml:space="preserve">${text}</t></si>` : `<si><t>${text}</t></si>`);
    }
    return id;
  }

  toXml(): string {
    return (
      XML_DECL +
      `<sst xmlns="${NS_MAIN}" count="${this.count}" uniqueCount="${this.parts.length}">` +
      this.parts.join("") +
      "</sst>"
    );
  }
}

/** Formula text as stored in <f>: no leading "=", array braces removed, 365 functions prefixed. */
function prepareFormula(text: string): { formula: string; array: boolean } {
  let f = text;
  const array = f.startsWith("{") && f.endsWith("}");
  if (f.startsWith("{")) f = f.slice(1);
  if (f.startsWith("=")) f = f.slice(1);
  if (f.endsWith("}")) f = f.slice(0, -1);
  if (!f.includes("_xlfn.")) {
    f = f.replace(DYNAMIC_FUNCTIONS, (_m, name: string) =>
      XLWS_FUNCTIONS.has(name) ? `_xlfn._xlws.${name}(` : `_xlfn.${name}(`,
    );
  }
  return { formula: f, array };
}

const EPOCH_DAYS = Date.UTC(1899, 11, 31) / 86400000;

/** ISO date/datetime text from the spec -> Excel serial (xlsxwriter's 1900 system, with its leap-year bug). */
export function excelSerial(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?$/.exec(text);
  if (!m) throw new Error(`unsupported date ${text}`);
  const days = Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 - EPOCH_DAYS;
  const micro = m[7] ? Number(m[7].slice(0, 6).padEnd(6, "0")) : 0;
  const seconds = +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0);
  let serial = days + (seconds + micro / 1e6) / 86400;
  if (serial > 59) serial += 1;
  return serial;
}

/** Sheet name as a formula reference prefix: 'Name' with quotes doubled. */
function quoteSheet(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function listFormula(source: unknown): string {
  if (Array.isArray(source)) return `"${source.join(",")}"`;
  return String(source).replace(/^=/, "");
}

interface SheetOutput {
  xml: Uint8Array;
  rels: string | null;
  tables: { id: number; xml: string }[];
}

function writeSheet(
  sheet: SpecSheet,
  index: number,
  styles: StyleSheet,
  strings: SharedStrings,
  nextTableId: () => number,
): SheetOutput {
  const key = (r: number, c: number) => r * COL_MAX + c;
  let cells = sheet.cells as Cell[];

  // Cells a table header or link needs that the spec does not carry.
  const needed = new Map<number, Cell>();
  for (const [r1, c1, , c2] of sheet.tables) {
    for (let c = c1; c <= c2; c++) needed.set(key(r1, c), [r1, c, "s", "None", null]);
  }
  for (const [row, col, url, text] of sheet.links) {
    if (!needed.has(key(row, col))) needed.set(key(row, col), [row, col, "s", text ?? url, null]);
  }
  if (needed.size) for (const c of cells) needed.delete(key(c[0], c[1]));
  const extra = [...needed.values()];
  let sorted = extra.length === 0;
  if (sorted) {
    for (let i = 1; i < cells.length; i++) {
      const a = cells[i - 1];
      const b = cells[i];
      if (a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1])) {
        sorted = false;
        break;
      }
    }
  }
  if (!sorted) {
    const byKey = new Map<number, Cell>();
    for (const c of extra) byKey.set(key(c[0], c[1]), c);
    for (const c of cells) byKey.set(key(c[0], c[1]), c);
    cells = [...byKey.keys()].sort((a, b) => a - b).map((k) => byKey.get(k)!);
  }

  // A merged range shows only its first cell's value; the others keep their style.
  const mergedHidden = new Set<number>();
  for (const [r1, c1, r2, c2] of sheet.merges) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) mergedHidden.add(key(r, c));
    }
  }

  let minRow = Infinity;
  let maxRow = -1;
  let minCol = Infinity;
  let maxCol = -1;
  for (const c of cells) {
    if (c[0] < minRow) minRow = c[0];
    if (c[0] > maxRow) maxRow = c[0];
    if (c[1] < minCol) minCol = c[1];
    if (c[1] > maxCol) maxCol = c[1];
  }
  const dimension = maxRow < 0 ? "A1" : rangeRef(minRow, minCol, maxRow, maxCol);

  let xml = XML_DECL + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`;
  xml += `<dimension ref="${dimension}"/>`;

  xml += `<sheetViews><sheetView ${index === 0 ? 'tabSelected="1" ' : ""}workbookViewId="0"`;
  const [fRow, fCol] = sheet.freeze ?? [0, 0];
  if (fRow || fCol) {
    const topLeft = cellRef(fRow, fCol);
    let pane = "<pane";
    if (fCol) pane += ` xSplit="${fCol}"`;
    if (fRow) pane += ` ySplit="${fRow}"`;
    if (fRow && fCol) {
      pane += ` topLeftCell="${topLeft}" activePane="bottomRight" state="frozen"/>`;
      const colCell = cellRef(0, fCol);
      const rowCell = cellRef(fRow, 0);
      pane +=
        `<selection pane="topRight" activeCell="${colCell}" sqref="${colCell}"/>` +
        `<selection pane="bottomLeft" activeCell="${rowCell}" sqref="${rowCell}"/>` +
        '<selection pane="bottomRight"/>';
    } else if (fCol) {
      pane += ` topLeftCell="${topLeft}" activePane="topRight" state="frozen"/><selection pane="topRight"/>`;
    } else {
      pane += ` topLeftCell="${topLeft}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`;
    }
    xml += `>${pane}</sheetView></sheetViews>`;
  } else {
    xml += "/></sheetViews>";
  }
  xml += '<sheetFormatPr defaultRowHeight="15"/>';

  if (sheet.cols.length) {
    const cols = [...sheet.cols].sort((a, b) => a[0] - b[0]);
    xml += "<cols>";
    let i = 0;
    while (i < cols.length) {
      const [first, , width] = cols[i];
      let last = cols[i][1];
      let j = i + 1;
      while (j < cols.length && cols[j][0] === last + 1 && cols[j][2] === width) {
        last = cols[j][1];
        j++;
      }
      xml += `<col min="${first + 1}" max="${last + 1}" width="${numberText(width)}" customWidth="1"/>`;
      i = j;
    }
    xml += "</cols>";
  }

  const heights = new Map<number, number>();
  for (const [row, height] of sheet.rows) heights.set(row, height);
  const heightRows = [...heights.keys()].sort((a, b) => a - b);
  let hi = 0;
  const rowOpen = (r: number) => {
    const h = heights.get(r);
    return h === undefined
      ? `<row r="${r + 1}">`
      : `<row r="${r + 1}" ht="${numberText(h)}" customHeight="1">`;
  };

  const out = new ByteWriter(Math.max(1 << 16, cells.length * 40));
  out.text(xml);
  out.ascii("<sheetData>");
  const xfAttr: string[] = [];
  let currentRow = -1;
  let rowNum = "";
  for (const cell of cells) {
    const r = cell[0];
    if (r !== currentRow) {
      if (currentRow >= 0) out.ascii("</row>");
      while (hi < heightRows.length && heightRows[hi] < r) {
        if (heightRows[hi] !== currentRow) out.ascii(rowOpen(heightRows[hi]) + "</row>");
        hi++;
      }
      if (hi < heightRows.length && heightRows[hi] === r) hi++;
      currentRow = r;
      rowNum = String(r + 1);
      out.ascii(rowOpen(r));
    }
    const c = cell[1];
    const kind = cell[2];
    const xf = styles.xfFor(cell[4], kind === "d");
    const hidden = mergedHidden.size > 0 && mergedHidden.has(key(r, c));
    const empty =
      hidden || (kind !== "s" && kind !== "f" && kind !== "d" && kind !== "b" && !(kind === "n" && Number.isFinite(Number(cell[3]))));
    // An empty cell is written only to carry its style.
    if (empty && !xf) continue;
    let s = "";
    if (xf) {
      s = xfAttr[xf];
      if (s === undefined) s = xfAttr[xf] = ` s="${xf}"`;
    }
    out.ascii('<c r="');
    out.ascii(colName(c));
    out.ascii(rowNum);
    out.ascii('"');
    out.ascii(s);
    if (empty) {
      out.ascii("/>");
      continue;
    }
    const value = cell[3];
    switch (kind) {
      case "s":
        out.ascii(' t="s"><v>');
        out.uint(strings.id(String(value)));
        out.ascii("</v></c>");
        break;
      case "n":
        out.ascii("><v>");
        out.number(Number(value));
        out.ascii("</v></c>");
        break;
      case "f": {
        const { formula, array } = prepareFormula(String(value));
        out.ascii(array ? `><f t="array" ref="${colName(c)}${rowNum}">` : "><f>");
        out.text(escapeData(formula));
        out.ascii("</f></c>");
        break;
      }
      case "d":
        out.ascii("><v>");
        out.number(excelSerial(String(value)));
        out.ascii("</v></c>");
        break;
      case "b":
        out.ascii(value ? ' t="b"><v>1</v></c>' : ' t="b"><v>0</v></c>');
        break;
      default:
        out.ascii("/>");
    }
  }
  if (currentRow >= 0) out.ascii("</row>");
  for (; hi < heightRows.length; hi++) {
    if (heightRows[hi] !== currentRow) out.ascii(rowOpen(heightRows[hi]) + "</row>");
  }
  out.ascii("</sheetData>");

  let tail = "";
  if (sheet.autofilter) {
    const [r1, c1, r2, c2] = sheet.autofilter;
    tail += `<autoFilter ref="${rangeRef(r1, c1, r2, c2)}"/>`;
  }
  if (sheet.merges.length) {
    tail += `<mergeCells count="${sheet.merges.length}">`;
    for (const [r1, c1, r2, c2] of sheet.merges) tail += `<mergeCell ref="${rangeRef(r1, c1, r2, c2)}"/>`;
    tail += "</mergeCells>";
  }
  if (sheet.cond.length) throw new Error(`conditional formats not supported (${sheet.name})`);
  if (sheet.validations.length) {
    tail += `<dataValidations count="${sheet.validations.length}">`;
    for (const [r1, c1, r2, c2, options] of sheet.validations) {
      if (options.validate !== "list") throw new Error(`unsupported validation ${options.validate}`);
      let dv = '<dataValidation type="list"';
      if (options.ignore_blank !== false) dv += ' allowBlank="1"';
      if (options.show_input !== false) dv += ' showInputMessage="1"';
      if (options.show_error !== false) dv += ' showErrorMessage="1"';
      if (options.error_title) dv += ` errorTitle="${escapeAttr(String(options.error_title))}"`;
      if (options.error_message) dv += ` error="${escapeAttr(String(options.error_message))}"`;
      if (options.input_title) dv += ` promptTitle="${escapeAttr(String(options.input_title))}"`;
      if (options.input_message) dv += ` prompt="${escapeAttr(String(options.input_message))}"`;
      dv += ` sqref="${rangeRef(r1, c1, r2, c2)}"><formula1>${escapeData(listFormula(options.source))}</formula1></dataValidation>`;
      tail += dv;
    }
    tail += "</dataValidations>";
  }

  const rels: string[] = [];
  if (sheet.links.length) {
    const links = [...sheet.links].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    tail += "<hyperlinks>";
    for (const [r, c, url, text, tip] of links) {
      const tipAttr = tip ? ` tooltip="${escapeAttr(tip)}"` : "";
      if (url.startsWith("internal:")) {
        const location = url.slice("internal:".length);
        tail += `<hyperlink ref="${cellRef(r, c)}" location="${escapeAttr(location)}" display="${escapeAttr(text ?? location)}"${tipAttr}/>`;
      } else {
        const id = `rId${rels.length + 1}`;
        rels.push(
          `<Relationship Id="${id}" Type="${REL_TYPE}/hyperlink" Target="${escapeAttr(url)}" TargetMode="External"/>`,
        );
        tail += `<hyperlink ref="${cellRef(r, c)}" r:id="${id}"${tipAttr}/>`;
      }
    }
    tail += "</hyperlinks>";
  }
  tail += '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>';

  const tables: { id: number; xml: string }[] = [];
  if (sheet.tables.length) {
    const byKey = new Map<number, Cell>();
    for (const [r1, c1, , c2] of sheet.tables) {
      for (let c = c1; c <= c2; c++) byKey.set(key(r1, c), undefined as unknown as Cell);
    }
    for (const cell of cells) if (byKey.has(key(cell[0], cell[1]))) byKey.set(key(cell[0], cell[1]), cell);
    const tableRefs: string[] = [];
    for (const [r1, c1, r2, c2, name, style] of sheet.tables) {
      const id = nextTableId();
      const ref = rangeRef(r1, c1, r2, c2);
      let t =
        XML_DECL +
        `<table xmlns="${NS_MAIN}" id="${id}" name="${escapeAttr(name)}" displayName="${escapeAttr(name)}" ref="${ref}" totalsRowShown="0">` +
        `<autoFilter ref="${ref}"/><tableColumns count="${c2 - c1 + 1}">`;
      for (let c = c1; c <= c2; c++) {
        const header = byKey.get(key(r1, c));
        const columnName = header ? String(header[3]) : "None";
        t += `<tableColumn id="${c - c1 + 1}" name="${escapeAttr(columnName)}"/>`;
      }
      t +=
        `</tableColumns><tableStyleInfo name="${escapeAttr(style)}" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`;
      tables.push({ id, xml: t });
      const relId = `rId${rels.length + 1}`;
      rels.push(`<Relationship Id="${relId}" Type="${REL_TYPE}/table" Target="../tables/table${id}.xml"/>`);
      tableRefs.push(`<tablePart r:id="${relId}"/>`);
    }
    tail += `<tableParts count="${tableRefs.length}">${tableRefs.join("")}</tableParts>`;
  }
  tail += "</worksheet>";
  out.text(tail);

  return {
    xml: out.result(),
    rels: rels.length ? XML_DECL + `<Relationships xmlns="${NS_PKG_REL}">${rels.join("")}</Relationships>` : null,
    tables,
  };
}

/** Spec -> the package parts, in zip order ([Content_Types].xml first). */
function buildParts(spec: WorkbookSpec): [string, Uint8Array][] {
  if (spec.v !== 1) throw new Error(`unsupported spec version ${spec.v}`);
  const styles = new StyleSheet(spec.formats, spec.default_date_format);
  const strings = new SharedStrings();
  const files: Zippable = {};
  let tableCount = 0;
  const nextTableId = () => ++tableCount;

  const sheetEntries: string[] = [];
  const sheetRels: string[] = [];
  const definedNames: string[] = [];
  const overrides: string[] = [];

  spec.sheets.forEach((sheet, i) => {
    const out = writeSheet(sheet, i, styles, strings, nextTableId);
    const n = i + 1;
    files[`xl/worksheets/sheet${n}.xml`] = out.xml;
    if (out.rels) files[`xl/worksheets/_rels/sheet${n}.xml.rels`] = strToU8(out.rels);
    for (const t of out.tables) {
      files[`xl/tables/table${t.id}.xml`] = strToU8(t.xml);
      overrides.push(`<Override PartName="/xl/tables/table${t.id}.xml" ContentType="${CT}.table+xml"/>`);
    }
    sheetEntries.push(`<sheet name="${escapeAttr(sheet.name)}" sheetId="${n}" r:id="rId${n}"/>`);
    sheetRels.push(`<Relationship Id="rId${n}" Type="${REL_TYPE}/worksheet" Target="worksheets/sheet${n}.xml"/>`);
    if (sheet.autofilter) {
      const [r1, c1, r2, c2] = sheet.autofilter;
      const ref = `${quoteSheet(sheet.name)}!${absCellRef(r1, c1)}:${absCellRef(r2, c2)}`;
      definedNames.push(
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escapeData(ref)}</definedName>`,
      );
    }
  });

  const count = spec.sheets.length;
  files["xl/workbook.xml"] = strToU8(
    XML_DECL +
      `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
      '<workbookPr defaultThemeVersion="124226"/>' +
      '<bookViews><workbookView xWindow="240" yWindow="15" windowWidth="16095" windowHeight="9660"/></bookViews>' +
      `<sheets>${sheetEntries.join("")}</sheets>` +
      (definedNames.length ? `<definedNames>${definedNames.join("")}</definedNames>` : "") +
      '<calcPr calcId="124519" fullCalcOnLoad="1"/></workbook>',
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    XML_DECL +
      `<Relationships xmlns="${NS_PKG_REL}">` +
      sheetRels.join("") +
      `<Relationship Id="rId${count + 1}" Type="${REL_TYPE}/theme" Target="theme/theme1.xml"/>` +
      `<Relationship Id="rId${count + 2}" Type="${REL_TYPE}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId${count + 3}" Type="${REL_TYPE}/sharedStrings" Target="sharedStrings.xml"/>` +
      "</Relationships>",
  );
  files["xl/sharedStrings.xml"] = strToU8(strings.toXml());
  files["xl/styles.xml"] = strToU8(styles.toXml());
  files["xl/theme/theme1.xml"] = strToU8(THEME_XML);
  files["_rels/.rels"] = strToU8(
    XML_DECL +
      `<Relationships xmlns="${NS_PKG_REL}">` +
      `<Relationship Id="rId1" Type="${REL_TYPE}/officeDocument" Target="xl/workbook.xml"/>` +
      "</Relationships>",
  );

  let types =
    XML_DECL +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
    '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/>`;
  for (let n = 1; n <= count; n++) {
    types += `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${CT}.worksheet+xml"/>`;
  }
  types += overrides.join("") + "</Types>";
  files["[Content_Types].xml"] = strToU8(types);

  // [Content_Types].xml first, as Excel and most readers expect.
  const parts: [string, Uint8Array][] = [["[Content_Types].xml", files["[Content_Types].xml"] as Uint8Array]];
  for (const [name, data] of Object.entries(files)) {
    if (name !== "[Content_Types].xml") parts.push([name, data as Uint8Array]);
  }
  return parts;
}

/** Spec -> .xlsx file bytes, compressed with fflate (synchronous, any runtime). */
export function writeXlsx(spec: WorkbookSpec, options: WriteXlsxOptions = {}): Uint8Array {
  const files: Zippable = {};
  for (const [name, data] of buildParts(spec)) files[name] = data;
  return zipSync(files, { level: options.level ?? 6 });
}

/**
 * Spec -> .xlsx file bytes, compressing the parts in parallel with the
 * platform's native deflate (CompressionStream). Falls back to writeXlsx
 * where native deflate-raw is unavailable.
 */
export async function writeXlsxAsync(spec: WorkbookSpec): Promise<Uint8Array> {
  const parts = buildParts(spec);
  const deflated = await Promise.all(parts.map(([, data]) => nativeDeflateRaw(data)));
  if (deflated.some((d) => d === null)) {
    const files: Zippable = {};
    for (const [name, data] of parts) files[name] = data;
    return zipSync(files, { level: 6 });
  }
  return packZip(parts.map(([name, data], i) => ({ name, data, deflated: deflated[i] })));
}
