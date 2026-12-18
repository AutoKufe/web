/**
 * Browser engine checks on synthetic documents (no client data):
 *   - a debit note is never subtracted nor used to void its invoice; a credit note is
 *   - a debit note keeps its row when a credit note voided the same document,
 *     whichever note is read first
 *   - every note of a document counts: row amounts add up to document - credits + debits
 *   - a missing document launches a job first; once a completed job for that period
 *     already tried it, the workbook is built without it and the count is reported
 *
 * Usage: node scripts/check-debit-and-missing.mjs
 */

import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") } });
const load = (p) => jiti.import(path.join(root, "src", p));
const { buildWorkbookSpec, MissingRecordsError } = await load("lib/excel-engine/batch/storedExcel.ts");

const params = { start: "2026-01-01", end: "2026-01-31", jobType: "detallado" };
const id = (c) => c.repeat(96);
const INVOICE = id("a");
const NOTE = id("b");
const LOST = id("c");

const listingRow = (docId, type, folio) => ({
  row_pairs: Object.entries({
    "Tipo de documento": type,
    "CUFE/CUDE": docId,
    Folio: folio,
    "Fecha Emisión": "10-01-2026",
    "Fecha Recepción": "10-01-2026 10:00:00",
    Total: 50000,
    Estado: "Aprobado",
    Grupo: "Recibido",
  }),
});

const record = (docId, tag, total, extra = {}) => ({
  record: {
    doc_id: docId,
    doc_type_tag: tag,
    group: "Recibido",
    "Total Documento": total,
    _row: {
      v: 2,
      flat: { "CUFE/CUDE": docId, "NIT Emisor": "900000001", "Fecha Emisión": "10/01/2026", Total: total },
      negated: { Total: -total },
    },
    ...extra,
  },
});

function noteCase(tag, noteTotal) {
  return {
    listing_rows: [listingRow(INVOICE, "Factura electrónica", "1"), listingRow(NOTE, "Nota", "2")],
    records: [record(INVOICE, "Invoice", 50000), record(NOTE, tag, noteTotal, { Referencia: INVOICE })],
  };
}

/** Amounts written on a sheet, sorted; [] when the sheet is not there. */
function amounts(spec, sheetName) {
  const sheet = spec.sheets.find((s) => s.name === sheetName);
  const found = [];
  const walk = (v) => {
    if (typeof v === "number") {
      if ([20000, 50000, 100000].includes(Math.abs(v))) found.push(v);
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(sheet);
  return found.sort((a, b) => a - b);
}

let failed = 0;
async function check(name, fn) {
  try {
    const [ok, detail] = await fn();
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

for (const [name, tag, total, egresos, voided] of [
  ["debit_partial", "DebitNote", 20000, [20000, 50000], false],
  ["debit_equal_total", "DebitNote", 50000, [50000, 50000], false],
  ["credit_partial", "CreditNote", 20000, [-20000, 50000], false],
  ["credit_equal_total", "CreditNote", 50000, [], true],
]) {
  await check(name, () => {
    const spec = buildWorkbookSpec(noteCase(tag, total), params);
    const got = amounts(spec, "Egresos");
    const hasVoided = spec.sheets.some((s) => s.name === "Anuladas");
    return [String(got) === String(egresos) && hasVoided === voided, `Egresos=[${got}] Anuladas=${hasVoided}`];
  });
}

for (const reversed of [false, true]) {
  await check(`several_credits_and_debit_${reversed ? "reversed" : "in_order"}`, () => {
    const notes = [
      ["b", "CreditNote", 50000],
      ["d", "DebitNote", 100000],
      ["e", "CreditNote", 50000],
      ["f", "CreditNote", 50000],
    ];
    if (reversed) notes.reverse();
    const spec = buildWorkbookSpec(
      {
        listing_rows: [
          listingRow(INVOICE, "Factura electrónica", "1"),
          ...notes.map(([c], i) => listingRow(id(c), "Nota", String(i + 2))),
        ],
        records: [
          record(INVOICE, "Invoice", 50000),
          ...notes.map(([c, tag, total]) => record(id(c), tag, total, { Referencia: INVOICE })),
        ],
      },
      params,
    );
    const got = amounts(spec, "Egresos");
    const net = got.reduce((a, b) => a + b, 0);
    return [got.length === 3 && net === 0, `Egresos=[${got}] net=${net}`];
  });
}

await check("second_full_credit_discarded", () => {
  const SECOND = id("d");
  const spec = buildWorkbookSpec(
    {
      listing_rows: [
        listingRow(INVOICE, "Factura electrónica", "1"),
        listingRow(NOTE, "Nota", "2"),
        listingRow(SECOND, "Nota", "3"),
      ],
      records: [
        record(INVOICE, "Invoice", 50000),
        record(NOTE, "CreditNote", 50000, { Referencia: INVOICE }),
        record(SECOND, "CreditNote", 50000, { Referencia: INVOICE }),
      ],
    },
    params,
  );
  const got = amounts(spec, "Egresos");
  return [got.length === 0, `Egresos=[${got}]`];
});

for (const order of ["credit_first", "debit_first"]) {
  await check(`debit_after_void_${order}`, () => {
    const DEBIT = id("d");
    const notes = [
      record(NOTE, "CreditNote", 50000, { Referencia: INVOICE }),
      record(DEBIT, "DebitNote", 20000, { Referencia: INVOICE }),
    ];
    if (order === "debit_first") notes.reverse();
    const spec = buildWorkbookSpec(
      {
        listing_rows: [
          listingRow(INVOICE, "Factura electrónica", "1"),
          listingRow(NOTE, "Nota", "2"),
          listingRow(DEBIT, "Nota", "3"),
        ],
        records: [record(INVOICE, "Invoice", 50000), ...notes],
      },
      params,
    );
    const got = amounts(spec, "Egresos");
    const hasVoided = spec.sheets.some((s) => s.name === "Anuladas");
    return [String(got) === "20000" && hasVoided, `Egresos=[${got}] Anuladas=${hasVoided}`];
  });
}

const lostCase = () => ({
  listing_rows: [listingRow(INVOICE, "Factura electrónica", "1"), listingRow(LOST, "Factura electrónica", "3")],
  records: [record(INVOICE, "Invoice", 50000)],
});

await check("accept_missing", async () => {
  let missing = [];
  try {
    buildWorkbookSpec(lostCase(), params);
  } catch (error) {
    if (!(error instanceof MissingRecordsError)) throw error;
    missing = error.missing;
  }
  let omitted = 0;
  const spec = buildWorkbookSpec(lostCase(), params, {
    wasAttempted: () => true,
    onOmitted: (n) => (omitted = n),
  });
  const sheets = JSON.stringify(spec);
  const egresos = amounts(spec, "Egresos");
  const ok =
    missing.length === 1 &&
    omitted === 1 &&
    String(egresos) === "50000" &&
    sheets.includes("Perdido") &&
    sheets.includes("#FF5050") &&
    !sheets.includes("Sin descargar");
  return [ok, `missing=${missing.length} omitted=${omitted}`];
});

console.log(`failed=${failed}`);
process.exit(failed ? 1 : 0);
