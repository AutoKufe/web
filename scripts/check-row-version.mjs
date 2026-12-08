/**
 * Checks that the browser engine refuses stored invoice/note records whose
 * classified row (_row) is missing or older than version 2, instead of
 * building a workbook without the Exogena sheets or crashing.
 *
 * From one excel-data payload whose invoice/note records carry _row v2
 * (GET /entities/{id}/excel-data), runs buildWorkbookSpec on:
 *   v2         as given                    -> builds, with Exogena sheets (F1001-..., F1005-...)
 *   v1         _row without exo, v=1       -> MissingRecordsError listing every invoice/note
 *   no_row     _row removed                -> MissingRecordsError listing every invoice/note
 *   mixed      first 3 records set to v1   -> MissingRecordsError listing exactly those 3
 *   payroll    one payroll doc, no _row    -> builds (payroll records need no _row)
 *   exo_fails  one v2 row without exo      -> the build throws an Exogena error (no workbook missing F sheets)
 *
 * Usage: node scripts/check-row-version.mjs <excel_data_v2.json> [params JSON]
 * Prints one PASS/FAIL line per case and exits 1 when any case fails.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [dataFile, paramsJson] = process.argv.slice(2);
if (!dataFile) {
  console.error("usage: node scripts/check-row-version.mjs <excel_data_v2.json> [params JSON]");
  process.exit(2);
}

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") } });
const { buildWorkbookSpec, MissingRecordsError } = await jiti.import(
  path.join(root, "src/lib/excel-engine/batch/storedExcel.ts"),
);

const base = JSON.parse(await readFile(dataFile, "utf8"));
const params = paramsJson ? JSON.parse(paramsJson) : { start: base.start, end: base.end };
const TXN_TAGS = new Set(["Invoice", "CreditNote", "DebitNote"]);
const txnIds = base.records
  .map((r) => r.record)
  .filter((r) => TXN_TAGS.has(r.doc_type_tag))
  .map((r) => String(r.doc_id).toLowerCase());
const notV2 = base.records.filter((r) => TXN_TAGS.has(r.record.doc_type_tag) && r.record._row?.v !== 2);
if (!txnIds.length || notV2.length) {
  console.error(`payload must hold invoice/note records with _row v2 (txn=${txnIds.length}, not v2=${notV2.length})`);
  process.exit(2);
}

const clone = (v) => JSON.parse(JSON.stringify(v));
function withRecords(edit) {
  const data = clone(base);
  data.records.forEach((r, i) => edit(r.record, i));
  return data;
}
const toV1 = (rec) => {
  if (!rec._row) return;
  delete rec._row.exo;
  rec._row.v = 1;
};

/** One payroll listing row + its record, with no _row; everything else dropped. */
function payrollOnly() {
  const listingRow = clone(base.listing_rows.find((r) => r.row_pairs?.length));
  const id = "payrollcheck0000000000000000000000000000000000000000000000000000000000000000000000000000000000";
  for (const pair of listingRow.row_pairs) {
    if (pair[0] === "Tipo de documento") pair[1] = "Nómina Individual";
    if (pair[0] === "CUFE/CUDE") pair[1] = id;
    if (pair[0] === "Grupo") pair[1] = "Emitido";
  }
  const record = {
    doc_id: id,
    doc_type_tag: "NominaIndividual",
    "Tipo de Documento": "Nómina Individual",
    "Fecha Emisión": params.end.split("-").reverse().join("/"),
    "Total Devengado": 1000000,
    "Total Deduccion": 80000,
    "Total Neto A Pagar": 920000,
  };
  return { ...clone(base), listing_rows: [listingRow], records: [{ record }] };
}

function run(data) {
  try {
    const spec = buildWorkbookSpec(data, params);
    return { sheets: spec ? spec.sheets.map((s) => s.name) : [] };
  } catch (error) {
    return { error };
  }
}

const sameSet = (a, b) => a.length === b.length && new Set(a).size === new Set([...a, ...b]).size;
const missingOf = (out) => (out.error instanceof MissingRecordsError ? out.error.missing.map((d) => d.toLowerCase()) : null);
const describe = (out) =>
  out.error
    ? `${out.error.constructor?.name}: ${out.error.message}`
    : `${out.sheets.length} sheets [${out.sheets.join(", ")}]`;

const mixedIds = [];
const cases = [
  ["v2", () => base, (o) => !o.error && o.sheets.some((n) => /^F\d{4}-/.test(n))],
  ["v1", () => withRecords(toV1), (o) => sameSet(missingOf(o) ?? [], txnIds)],
  ["no_row", () => withRecords((rec) => delete rec._row), (o) => sameSet(missingOf(o) ?? [], txnIds)],
  [
    "mixed",
    () =>
      withRecords((rec, i) => {
        if (i < 3) {
          toV1(rec);
          mixedIds.push(String(rec.doc_id).toLowerCase());
        }
      }),
    (o) => sameSet(missingOf(o) ?? [], mixedIds),
  ],
  ["payroll", payrollOnly, (o) => !o.error && o.sheets.includes("Nominas")],
  [
    "exo_fails",
    () => withRecords((rec, i) => i === 0 && delete rec._row.exo),
    (o) => o.error && !(o.error instanceof MissingRecordsError) && /^Exogena /.test(o.error.message),
  ],
];

let failed = 0;
for (const [name, make, ok] of cases) {
  const out = run(make());
  const pass = ok(out);
  if (!pass) failed++;
  const missing = missingOf(out);
  console.log(`${pass ? "PASS" : "FAIL"} ${name}: ${describe(out)}${missing ? ` (missing=${missing.length})` : ""}`);
}
console.log(`cases=${cases.length} failed=${failed}`);
process.exit(failed ? 1 : 0);
