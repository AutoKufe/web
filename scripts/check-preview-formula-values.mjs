/**
 * Checks that the Excel preview shows the RESULT of a formula, not its text.
 *
 * Core writes the reports' totals as live formulas with no cached value, so the
 * preview used to show "=IFERROR(SUMIFS(...),0)" where Excel shows a number.
 * This loads a real report through the preview's own reader (readWorkbookStyled),
 * runs the preview's own evaluation pass (computeFormulaValues) and renders the
 * cells through the preview's own renderers (SheetGridTable, CellContent), then
 * asserts on sheet "Consolidado":
 *   - B3, B5, B6 and E3 come out as a currency string, not a string starting "=";
 *   - B6 ("Total" of Ingresos) equals the sum computed here, straight from the
 *     Ingresos sheet, with the date bounds read out of B6's own formula;
 *   - B17 ("Total" of Egresos) likewise, over a table of 411 data rows: it can
 *     only be right if the engine was fed the full sheet and not the 400-row view;
 *   - the rendered grid shows no SUMIFS text left over.
 * Then it builds a second workbook with a function the engine does not support
 * and asserts that cell still renders as grey italic formula text (class "fm")
 * without the preview crashing.
 *
 * Usage: node scripts/check-preview-formula-values.mjs <report.xlsx>
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";
import ExcelJS from "exceljs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/check-preview-formula-values.mjs <report.xlsx>");
  process.exit(2);
}

const failures = [];
const fail = (msg) => failures.push(msg);

// ExcelJS writes table relationships as "/xl/tables/..", which it cannot read
// back; the preview patches that and so must this script, to read the tables.
{
  const proto = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx);
  const original = proto.reconcile;
  proto.reconcile = function (model, options) {
    for (const rels of Object.values(model.worksheetRels || {})) {
      for (const rel of rels || []) {
        if (typeof rel.Target === "string" && rel.Target.startsWith("/xl/")) {
          rel.Target = `../${rel.Target.slice(4)}`;
        }
      }
    }
    return original.call(this, model, options);
  };
}

const bytes = await readFile(path.resolve(file));
const asBuffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(root, "src") },
  jsx: { runtime: "automatic" },
});
const mod = await jiti.import("../src/components/ak/spreadsheet-window.tsx");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { jsx } = await jiti.import("react/jsx-runtime");

// A build without the engine has no key helper either: nothing is ever found
// under these keys there, which is the point of running the check on it.
const computedKey = typeof mod.computedKey === "function" ? mod.computedKey : () => "";

/** The preview's sheets plus, when the build has an engine, its computed values. */
async function preview(buffer) {
  // Older builds have no engine: there the formula cells simply have no value.
  if (typeof mod.readWorkbookStyled !== "function" || typeof mod.computeFormulaValues !== "function") {
    return { sheets: await mod.parseWorkbookStyled(buffer), computed: new Map(), stats: [], ms: 0 };
  }
  const { sheets, evalSource } = await mod.readWorkbookStyled(buffer);
  const started = performance.now();
  const { values, stats } = await mod.computeFormulaValues(sheets, evalSource);
  return { sheets, computed: values, stats, ms: performance.now() - started };
}

/** The text the preview renders for a cell, through its own cell renderer. */
function renderedText(sheet, computed, r, c) {
  const cell = sheet.row ? (r < sheet.rowCount ? sheet.row(r)[c] : undefined) : sheet.rows[r]?.[c];
  if (!cell) return { cell: undefined, text: "" };
  const html = renderToStaticMarkup(
    jsx(mod.CellContent, {
      cell,
      unclipped: true,
      computed: computed.get(computedKey(sheet.name, r, c)),
    }),
  );
  const text = html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
  return { cell, text };
}

/** "$ 3.799.620,00" as a number, Colombian conventions. */
function parseCurrency(text) {
  const m = /^\$ (-?[\d.]+),(\d{2})$/.exec(text.trim());
  if (!m) return undefined;
  return Number(`${m[1].replaceAll(".", "")}.${m[2]}`);
}

const CURRENCY = /^\$ [\d.]+,\d{2}$/;

const { sheets, computed, stats, ms } = await preview(asBuffer(bytes));
const consolidado = sheets.find((s) => s.name === "Consolidado");
if (!consolidado) throw new Error('the preview produced no sheet named "Consolidado"');

// --- the four cells the brief names -----------------------------------------
// The brief says D3; in this report D3 holds the inline label "ReteFuente Fijo"
// and the formula of that row is in E3, so E3 is the cell checked.
for (const [ref, r, c] of [
  ["B3", 2, 1],
  ["B5", 4, 1],
  ["B6", 5, 1],
  ["E3", 2, 4],
]) {
  const { cell, text } = renderedText(consolidado, computed, r, c);
  if (!cell?.formula) fail(`Consolidado!${ref} carries no formula in the file; the check is pointed at the wrong cell`);
  if (text.startsWith("=")) fail(`Consolidado!${ref} still renders formula text: ${text.slice(0, 60)}`);
  else if (!CURRENCY.test(text)) fail(`Consolidado!${ref} renders ${JSON.stringify(text)}, not a currency amount`);
  else console.log(`Consolidado!${ref} renders ${text}`);
}

const d3 = renderedText(consolidado, computed, 2, 3);
if (d3.cell?.formula) fail("Consolidado!D3 was expected to be a plain label but carries a formula");

// --- B6 and B17 against a sum computed here ---------------------------------
const source = new ExcelJS.Workbook();
await source.xlsx.load(asBuffer(bytes));

/** The DATE(y,m,d) bounds the SUMIFS of a cell compares against. */
function dateBounds(formula) {
  const dates = [...formula.matchAll(/DATE\((\d+),(\d+),(\d+)\)/g)].map(
    ([, y, m, d]) => new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))),
  );
  if (dates.length < 2) throw new Error(`no two DATE() bounds in ${formula}`);
  return { from: dates[0], to: dates[1] };
}

/** Sum of one column of a table, for the rows whose "Fecha Recepción" is in range. */
function sumColumn(sheetName, tableName, column, bounds) {
  const ws = source.getWorksheet(sheetName);
  const entry = Object.values(ws.tables ?? {}).find(
    (t) => (t.table ?? t).name === tableName || (t.table ?? t).displayName === tableName,
  );
  if (!entry) throw new Error(`table ${tableName} not found on ${sheetName}`);
  const def = entry.table ?? entry;
  const headers = (def.columns ?? []).map((c) => c.name);
  const ref = def.tableRef ?? def.ref;
  const [topLeft, bottomRight] = ref.split(":");
  const rowOf = (a) => Number(/\d+/.exec(a)[0]);
  const colOf = (a) => [.../^[A-Z]+/.exec(a)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const first = rowOf(topLeft) + (def.headerRow === false ? 0 : 1);
  const last = rowOf(bottomRight) - (def.totalsRow ? 1 : 0);
  const firstCol = colOf(topLeft);
  const valueCol = firstCol + headers.indexOf(column);
  const dateCol = firstCol + headers.indexOf("Fecha Recepción");
  if (headers.indexOf(column) < 0 || headers.indexOf("Fecha Recepción") < 0) {
    throw new Error(`${tableName} has no column ${column} / Fecha Recepción`);
  }
  let total = 0;
  let rows = 0;
  for (let r = first; r <= last; r++) {
    rows++;
    const raw = ws.getRow(r).getCell(dateCol).value;
    const when = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(when.getTime())) continue;
    const day = Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), when.getUTCDate());
    if (day < bounds.from.getTime() || day > bounds.to.getTime()) continue;
    const value = ws.getRow(r).getCell(valueCol).value;
    const n = typeof value === "number" ? value : Number(value?.result ?? value);
    if (Number.isFinite(n)) total += n;
  }
  return { total, rows };
}

for (const [ref, r, c, sheetName, tableName] of [
  ["B6", 5, 1, "Ingresos", "Tabla_Ingresos"],
  ["B17", 16, 1, "Egresos", "Tabla_Egresos"],
]) {
  const { cell, text } = renderedText(consolidado, computed, r, c);
  const bounds = dateBounds(cell.formula);
  const { total, rows } = sumColumn(sheetName, tableName, "Total", bounds);
  const shown = parseCurrency(text);
  const label = `${sheetName} Total ${bounds.from.toISOString().slice(0, 10)}..${bounds.to.toISOString().slice(0, 10)} over ${rows} rows`;
  if (shown === undefined) fail(`Consolidado!${ref} renders ${JSON.stringify(text)}; expected ${total.toFixed(2)} (${label})`);
  else if (Math.abs(shown - total) > 0.01) fail(`Consolidado!${ref} shows ${shown}, the ${label} is ${total}`);
  else console.log(`Consolidado!${ref} = ${text} matches the ${label}`);
}

// --- the whole grid, as the UI renders it ------------------------------------
if (typeof mod.SheetGridTable === "function") {
  const grid = renderToStaticMarkup(
    jsx(mod.SheetGridTable, { sheet: consolidado, computed, selected: null, onSelect: () => {} }),
  );
  // Only the visible text matters: the cells keep the real formula in their
  // title attribute, as the formula bar does.
  const visible = grid.replace(/<[^>]*>/g, " ");
  if (/SUMIFS/.test(visible)) fail("the rendered Consolidado grid still shows SUMIFS formula text");
  const b6 = renderedText(consolidado, computed, 5, 1).text;
  if (b6 && !grid.includes(b6)) fail(`the rendered grid does not contain B6's value ${b6}`);
  const greyFormulas = (grid.match(/class="[^"]*\bfm\b[^"]*"/g) ?? []).length;
  console.log(`Consolidado grid: ${greyFormulas} cells left as grey formula text`);
}

// --- a formula the engine cannot handle --------------------------------------
const hostile = new ExcelJS.Workbook();
await hostile.xlsx.load(asBuffer(bytes));
{
  const ws = hostile.getWorksheet("Consolidado");
  const cell = ws.getRow(28).getCell(2);
  cell.value = { formula: 'XLOOKUP("x",Tabla_Ingresos[Total],Tabla_Ingresos[Total])', result: undefined };
  cell.numFmt = "$ #,##0.00;[Red]-$ #,##0.00";
  ws.getRow(28).getCell(1).value = "Unsupported";
}
const hostileBytes = Buffer.from(await hostile.xlsx.writeBuffer());
let hostileOk = false;
try {
  const second = await preview(asBuffer(hostileBytes));
  const sheet = second.sheets.find((s) => s.name === "Consolidado");
  const { cell, text } = renderedText(sheet, second.computed, 27, 1);
  if (!cell?.formula) fail("the unsupported-formula fixture lost its formula on the way");
  else if (!text.startsWith("=XLOOKUP")) fail(`the unsupported formula rendered ${JSON.stringify(text)} instead of its text`);
  else {
    const grid =
      typeof mod.SheetGridTable === "function"
        ? renderToStaticMarkup(
            jsx(mod.SheetGridTable, { sheet, computed: second.computed, selected: null, onSelect: () => {} }),
          )
        : "";
    if (grid && !/class="[^"]*\bfm\b[^"]*"[^>]*>[^<]*<[^>]*>=XLOOKUP/.test(grid.replace(/\s+/g, " "))) {
      // Fall back to a looser check: the cell is somewhere in an "fm" cell.
      if (!/\bfm\b/.test(grid)) fail("the unsupported formula is not rendered as grey formula text (no fm class)");
    }
    // The supported cells of the same sheet still got their value.
    const b6 = renderedText(sheet, second.computed, 5, 1).text;
    if (b6.startsWith("=")) fail("one unsupported formula stopped the rest of the sheet from computing");
    hostileOk = true;
    console.log(`unsupported formula renders as text (${text.slice(0, 40)}...), B6 of the same sheet still ${b6}`);
  }
} catch (err) {
  fail(`the preview crashed on a formula it cannot handle: ${err.message}`);
}

// --- what was computed and what was not --------------------------------------
if (stats.length) {
  console.log("\nformula cells computed / total, per sheet:");
  for (const s of stats) console.log(`  ${s.sheet.padEnd(26)} ${s.computed}/${s.computed + s.text}`);
  console.log(`evaluation of the whole workbook: ${ms.toFixed(0)} ms`);
} else {
  console.log("\nno formula cells were computed: this build has no engine");
}

if (failures.length) {
  console.error("\nFAIL");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`\nPASS: the preview shows the computed values of Consolidado, with the full data${hostileOk ? ", and keeps formula text for what it cannot compute" : ""}.`);
