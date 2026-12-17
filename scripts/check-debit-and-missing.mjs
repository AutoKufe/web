/**
 * Browser engine checks on synthetic documents (no client data):
 *   - a debit note is never subtracted nor used to void its invoice; a credit note is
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
    "Total Recalculado": total,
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
      if ([20000, 50000].includes(Math.abs(v))) found.push(v);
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

const lostCase = () => ({
  listing_rows: [listingRow(INVOICE, "Factura electrónica", "1"), listingRow(LOST, "Factura electrónica", "3")],
  records: [record(INVOICE, "Invoice", 50000)],
});

await check("second_attempt", async () => {
  const memo = await load("lib/ak/excel-job-memo.ts");
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const period = memo.periodKey("CLIENT", params);
  let status = "processing";
  const attempt = async () => {
    const tried = await memo.attemptedDocs(storage, period, async () => status);
    let omitted = 0;
    try {
      const spec = buildWorkbookSpec(lostCase(), params, {
        wasAttempted: (d) => tried.has(memo.docKey(d)),
        onOmitted: (n) => (omitted = n),
      });
      return { omitted, egresos: amounts(spec, "Egresos"), sheets: JSON.stringify(spec) };
    } catch (error) {
      if (!(error instanceof MissingRecordsError)) throw error;
      return { missing: error.missing };
    }
  };

  const first = await attempt();
  memo.recordJob(storage, period, "job-1", first.missing ?? []);
  const running = await attempt();
  status = "completed";
  const second = await attempt();
  const other = await memo.attemptedDocs(storage, memo.periodKey("CLIENT", { ...params, end: "2026-02-28" }), async () => status);
  const ok =
    first.missing?.length === 1 &&
    running.missing?.length === 1 &&
    second.omitted === 1 &&
    String(second.egresos) === "50000" &&
    other.size === 0 &&
    second.sheets.includes("Perdido") &&
    second.sheets.includes("#FF5050") &&
    !second.sheets.includes("Sin descargar");
  return [ok, `first missing=${first.missing?.length} running missing=${running.missing?.length} after job omitted=${second.omitted}`];
});

console.log(`failed=${failed}`);
process.exit(failed ? 1 : 0);
