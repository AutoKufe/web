/**
 * Checks that the Excel preview turns a cell's hyperlink into a real link.
 *
 * Loads a report produced by Core through the preview's own ExcelJS reader
 * (parseWorkbookStyled) and renders the resulting cell through the preview's
 * own cell renderer (CellContent), then asserts that sheet "Ingresos" cell B3
 * -- the CUFE column, which Core points at the document's PDF -- comes out as
 * an <a> whose href is the URL the .xlsx carries, opening in a new tab.
 *
 * Usage: node scripts/check-preview-pdf-links.mjs <report.xlsx>
 * The expected href is read from the .xlsx itself, so any report with
 * hyperlinks on Ingresos!B3 works.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import JSZip from "jszip";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/check-preview-pdf-links.mjs <report.xlsx>");
  process.exit(2);
}

/** The hyperlink target the .xlsx itself carries for a cell, read from the raw parts. */
async function hyperlinkFromXlsx(bytes, sheetName, ref) {
  const zip = await JSZip.loadAsync(bytes);
  const parts = new Map();
  await Promise.all(
    Object.values(zip.files).map(async (f) => {
      if (!f.dir) parts.set(f.name, await f.async("string"));
    }),
  );
  const read = (name) => parts.get(name);

  const workbook = read("xl/workbook.xml");
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)];
  const entry = sheets.find(([, name]) => name === sheetName);
  if (!entry) throw new Error(`sheet "${sheetName}" not in the workbook`);

  const wbRels = read("xl/_rels/workbook.xml.rels");
  const relRe = new RegExp(`<Relationship [^>]*?Id="${entry[2]}"[^>]*?>`);
  const target = relRe.exec(wbRels)[0].match(/Target="([^"]+)"/)[1];
  const sheetPart = `xl/${target.replace(/^\/?xl\//, "").replace(/^\.\.\//, "")}`;

  const sheetXml = read(sheetPart);
  const link = new RegExp(`<hyperlink [^>]*?ref="${ref}"[^>]*?>`).exec(sheetXml);
  if (!link) throw new Error(`no hyperlink on ${sheetName}!${ref} in the file`);
  const relId = link[0].match(/r:id="([^"]+)"/)[1];

  const sheetRels = read(`${path.dirname(sheetPart)}/_rels/${path.basename(sheetPart)}.rels`);
  const rel = new RegExp(`<Relationship [^>]*?Id="${relId}"[^>]*?>`).exec(sheetRels);
  return rel[0].match(/Target="([^"]+)"/)[1];
}

const bytes = await readFile(path.resolve(file));
const expected = await hyperlinkFromXlsx(bytes, "Ingresos", "B3");

const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(root, "src") },
  jsx: { runtime: "automatic" },
});
const mod = await jiti.import("../src/components/ak/spreadsheet-window.tsx");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { jsx } = await jiti.import("react/jsx-runtime");

const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const sheets = await mod.parseWorkbookStyled(buffer);
const ingresos = sheets.find((s) => s.name === "Ingresos");
if (!ingresos) throw new Error('the preview did not produce a sheet named "Ingresos"');

// B3 = column index 1, row index 2.
const cell = ingresos.rows[2][1];
const html = renderToStaticMarkup(jsx(mod.CellContent, { cell, unclipped: true }));

const failures = [];
const anchor = /<a\b[^>]*>/.exec(html);
if (!anchor) failures.push(`Ingresos!B3 rendered no <a>; got: ${html}`);
else {
  const href = anchor[0].match(/href="([^"]*)"/)?.[1];
  const fileId = expected.split("/").pop();
  if (href !== expected) failures.push(`href is ${href}, the .xlsx carries ${expected}`);
  if (!href?.endsWith(fileId)) failures.push(`href does not end in the file_id ${fileId}`);
  if (!/target="_blank"/.test(anchor[0])) failures.push(`no target="_blank": ${anchor[0]}`);
  if (!/rel="[^"]*noopener/.test(anchor[0])) failures.push(`no rel=noopener: ${anchor[0]}`);
}
if (!html.includes(cell.text)) failures.push("the cell text is gone from the rendered output");

// A3 ("Factura electronica") carries no hyperlink: it must stay plain text.
const plainHtml = renderToStaticMarkup(
  jsx(mod.CellContent, { cell: ingresos.rows[2][0], unclipped: true }),
);
if (/<a/.test(plainHtml)) failures.push(`Ingresos!A3 carries no hyperlink but rendered ${plainHtml}`);

// Targets a browser cannot follow stay plain text.
for (const raw of [
  "file:///C:/pdfs/doc.pdf",
  "..\pdfs\doc.pdf",
  "pdfs/doc.pdf",
  "#'Ingresos'!A1",
  "",
  undefined,
]) {
  if (mod.linkHref(raw) !== undefined) failures.push(`linkHref(${JSON.stringify(raw)}) should not be a link`);
}
for (const raw of ["https://app.autokufe.com/pdf/abc", "/pdf/abc"]) {
  if (mod.linkHref(raw) !== raw) failures.push(`linkHref(${JSON.stringify(raw)}) should be a link`);
}

console.log(`Ingresos!B3 text : ${cell.text.slice(0, 24)}...`);
console.log(`.xlsx hyperlink  : ${expected}`);
console.log(`preview rendered : ${html}`);
if (failures.length) {
  console.error("\nFAIL");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("\nPASS: the preview renders Ingresos!B3 as a new-tab link to the PDF the .xlsx names.");
