/**
 * Checks that the preview built from a workbook spec equals the preview of
 * the painted .xlsx.
 *
 * Builds the spec in the browser engine (buildWorkbookSpec) from an
 * excel-data payload, turns it into preview sheets (previewFromSpec), and
 * compares them cell by cell -- text, formula, style, spans, links -- plus
 * each sheet's widths, heights, frozen rows and truncation, with what the
 * preview's ExcelJS reader (readWorkbookStyled) shows for a reference .xlsx
 * built from the same data by Core.
 *
 * Usage: node scripts/check-spec-preview.mjs <excel_data.json> <reference.xlsx> [params JSON]
 * Prints "compared_cells=N diffs=M" and exits 1 when M > 0.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [dataFile, xlsxFile, paramsJson] = process.argv.slice(2);
if (!dataFile || !xlsxFile) {
  console.error("usage: node scripts/check-spec-preview.mjs <excel_data.json> <reference.xlsx> [params JSON]");
  process.exit(2);
}
const params = paramsJson ? JSON.parse(paramsJson) : {};

const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(root, "src") },
  jsx: { runtime: "automatic" },
});
const { buildWorkbookSpec } = await jiti.import(path.join(root, "src/lib/excel-engine/batch/storedExcel.ts"));
const { previewFromSpec, openSpecPreview } = await jiti.import(path.join(root, "src/lib/ak/sheet-from-spec.ts"));
const { readWorkbookStyled } = await jiti.import(path.join(root, "src/lib/ak/sheet-model.ts"));

/** JSON with sorted keys and undefined dropped, so equal values print equally. */
function canon(value) {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

const data = JSON.parse(await readFile(dataFile, "utf8"));
const spec = buildWorkbookSpec(data, params);
if (!spec) {
  console.error("the engine built no workbook for this data");
  process.exit(1);
}
const actual = openSpecPreview(previewFromSpec(spec).preview);

const bytes = await readFile(xlsxFile);
const expected = (
  await readWorkbookStyled(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), {
    maxRows: Infinity,
    maxCols: Infinity,
  })
).sheets;

let compared = 0;
let diffs = 0;
const report = (where, a, b) => {
  diffs++;
  if (diffs <= 20) console.log(`DIFF ${where}\n  spec: ${a}\n  xlsx: ${b}`);
};

const names = (sheets) => sheets.map((s) => s.name).join("|");
if (names(actual) !== names(expected)) report("sheet names", names(actual), names(expected));

for (const want of expected) {
  const got = actual.find((s) => s.name === want.name);
  if (!got) continue;
  for (const key of ["cols", "truncatedRows", "truncatedCols", "colWidths", "rowHeights", "frozenRows"]) {
    const a = canon(got[key]);
    const b = canon(want[key]);
    if (a !== b) report(`${want.name} ${key}`, a, b);
  }
  if (got.rowCount !== want.rowCount) {
    report(`${want.name} row count`, got.rowCount, want.rowCount);
  }
  if (canon(got.rowSpans) !== canon(want.rowSpans)) {
    report(`${want.name} rowSpans`, canon(got.rowSpans), canon(want.rowSpans));
  }
  for (let r = 0; r < want.rowCount; r++) {
    const wantRow = want.row(r);
    const gotRow = r < got.rowCount ? got.row(r) : [];
    for (let c = 0; c < wantRow.length; c++) {
      compared++;
      const a = canon(gotRow[c]);
      const b = canon(wantRow[c]);
      if (a !== b) report(`${want.name}!R${r + 1}C${c + 1}`, a, b);
    }
  }
}

console.log(`sheets=${expected.length} compared_cells=${compared} diffs=${diffs}`);
process.exit(diffs ? 1 : 0);
