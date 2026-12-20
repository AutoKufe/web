/**
 * Checks that the browser reconciliation (src/lib/excel-engine/batch/reconciliation.ts)
 * gives the same verdicts as core/batch/reconciliation.py.
 *
 * Part 1, always: the cases of core/test_reconciliation.py run through both engines
 * (Python via `python`, from ../core). Each case compares the full payload and the
 * issue kinds of both stages (job, excel) between the two engines, and checks the
 * verdict the core test asserts.
 *
 * Part 2, with a payload: check B wired through buildWorkbookSpec on one excel-data
 * payload (GET /entities/{id}/excel-data, e.g. testing/e2e/full_evar.json):
 *   as_given       -> missing == documents left out for lack of a record (every other
 *                     selected document is placed or discarded)
 *   omitted        -> one placed invoice without record, left out -> excel_missing
 *   total_changed  -> one compared listing Total + 1000 pesos     -> excel_amount_diff
 *
 * Usage: node scripts/check-reconciliation.mjs [excel_data.json] [params JSON]
 * Prints one PASS/FAIL line per case and diffs=M (engine disagreements); exits 1 on any failure.
 */

import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const coreDir = path.resolve(root, "..", "core");
const [dataFile, paramsJson] = process.argv.slice(2);

const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") } });
const { reconcile, issueKinds, toPayload } = await jiti.import(
  path.join(root, "src/lib/excel-engine/batch/reconciliation.ts"),
);

const INVOICE = "Factura electrónica";
const PAYROLL = "Nomina Individual";
const rows = (...items) => items.map(([doc_id, total, doc_type]) => ({ doc_id, total, doc_type }));

// [name, listing rows, right totals, discarded, dropped files, verdict on the TS payload]
const CASES = [
  ["clean_job", rows(["AAA", "1000.00", INVOICE], ["bbb", "250.5", INVOICE]), { aaa: "1000", bbb: 250.5 }, {}, 0,
    (p, k) => p.listed === 2 && p.stored === 2 && p.missing === 0 && p.compared === 2 && p.amount_diff_docs === 0 && p.peso_diff === 0 && k.job.length === 0],
  ["lost_document", rows(["aaa", "1000", INVOICE], ["bbb", "500", INVOICE]), { aaa: "1000" }, {}, 0,
    (p, k) => p.missing === 1 && p.stored === 1 && same(k.job, ["missing"]) && same(k.excel, ["excel_missing"])],
  ["peso_difference", rows(["aaa", "1000", INVOICE], ["bbb", "500", INVOICE]), { aaa: "1000", bbb: "-450" }, {}, 0,
    (p, k) => p.amount_diff_docs === 1 && p.peso_diff === -50 && same(k.job, ["amount_diff"])],
  ["within_one_peso", rows(["a", "100", INVOICE], ["b", "100", INVOICE], ["c", "100", INVOICE]), { a: "100.6", b: "100", c: "100" }, {}, 0,
    (p, k) => k.job.length === 0],
  ["summed_drift", rows(["a", "100", INVOICE], ["b", "100", INVOICE], ["c", "100", INVOICE]), { a: "100.9", b: "100.9", c: "100.9" }, {}, 0,
    (p, k) => p.amount_diff_docs === 0 && same(k.job, ["amount_diff"])],
  ["explicit_discard", rows(["aaa", "1000", INVOICE], ["ccc", "0", "Application response"]), { aaa: "1000" }, { CCC: "application_response" }, 0,
    (p, k) => p.stored === 1 && p.discarded === 1 && p.missing === 0 && p.discarded_by_reason.application_response === 1 && k.job.length === 0],
  ["not_compared_type", rows(["p1", "900", PAYROLL]), { p1: "100" }, {}, 0,
    (p, k) => p.compared === 0 && p.not_compared === 1 && same(p.not_compared_types, [PAYROLL]) && k.job.length === 0],
  ["duplicates_and_unmatched", rows(["aaa", "1", INVOICE], ["AAA", "1", INVOICE], ["", "5", INVOICE]), { aaa: "1", zzz: "7" }, {}, 0,
    (p, k) => p.duplicates === 1 && p.unmatched === 2 && k.job.length === 0],
  ["dropped_listing_file", [], {}, {}, 1, (p, k) => same(k.job, ["missing"])],
  ["payload_counts_only", rows(["cufe-secret", "1000", INVOICE]), {}, {}, 0, (p) => !JSON.stringify(p).includes("cufe-secret")],
  ["colombian_format", rows(["aaa", "1.234.567,89", INVOICE]), { aaa: "-1234567.89" }, {}, 0,
    (p, k) => p.compared === 1 && p.amount_diff_docs === 0 && k.job.length === 0],
];

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function runTs([, listing, right, discarded, dropped]) {
  const result = reconcile(listing, right, discarded, undefined, dropped);
  return { payload: toPayload(result), kinds: { job: issueKinds(result, "job"), excel: issueKinds(result, "excel") } };
}

const PY = `
import json, sys
from batch.reconciliation import issue_kinds, reconcile
out = []
for listing, right, discarded, dropped in json.load(sys.stdin):
    r = reconcile(listing, right, discarded=discarded, dropped_listing_files=dropped)
    out.append({"payload": r.to_payload(), "kinds": {"job": issue_kinds(r, "job"), "excel": issue_kinds(r, "excel")}})
print(json.dumps(out, ensure_ascii=False))
`;

function runPython() {
  const input = JSON.stringify(CASES.map(([, l, r, d, n]) => [l, r, d, n]));
  for (const exe of ["python", "py"]) {
    const out = spawnSync(exe, ["-c", PY], { cwd: coreDir, input, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    if (out.error) continue;
    if (out.status !== 0) throw new Error(`core reconciliation failed: ${out.stderr}`);
    return JSON.parse(out.stdout);
  }
  throw new Error("python not found");
}

let failed = 0;
let diffs = 0;
const py = runPython();
CASES.forEach((c, i) => {
  const ts = runTs(c);
  const agree = same(ts.payload, py[i].payload) && same(ts.kinds, py[i].kinds);
  const verdict = c[5](ts.payload, ts.kinds);
  if (!agree) diffs++;
  if (!agree || !verdict) failed++;
  const kinds = `job=[${ts.kinds.job}] excel=[${ts.kinds.excel}]`;
  console.log(`${agree && verdict ? "PASS" : "FAIL"} ${c[0]}: ${kinds}${agree ? "" : ` | core: job=[${py[i].kinds.job}] excel=[${py[i].kinds.excel}] payload ts=${JSON.stringify(ts.payload)} core=${JSON.stringify(py[i].payload)}`}${verdict ? "" : " (verdict differs from core test)"}`);
});
let cases = CASES.length;

if (dataFile) {
  const { buildWorkbookSpec } = await jiti.import(path.join(root, "src/lib/excel-engine/batch/storedExcel.ts"));
  const base = JSON.parse(await readFile(dataFile, "utf8"));
  const params = paramsJson ? JSON.parse(paramsJson) : { start: base.start, end: base.end };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const pairValue = (row, name) => row.row_pairs?.find((p) => p[0] === name)?.[1];

  let lastOmitted = 0;
  const build = (data) => {
    let result = null;
    lastOmitted = 0;
    buildWorkbookSpec(data, params, {
      wasAttempted: () => true,
      onOmitted: (n) => (lastOmitted = n),
      onReconciled: (r) => (result = r),
    });
    return result;
  };
  const describe = (r) =>
    r
      ? `listed=${r.listed} stored=${r.stored} discarded=${r.discarded} missing=${r.missing} compared=${r.compared} ` +
        `not_compared=${r.not_compared} amount_diff_docs=${r.amount_diff_docs} peso_diff=${r.peso_diff} kinds=[${issueKinds(r, "excel")}]`
      : "no result";

  const given = build(base);
  const givenOmitted = lastOmitted;
  // An invoice that the as-given build compared: listing type in the allowlist, placed.
  const recordIds = new Set(base.records.filter((r) => r.record?.doc_type_tag === "Invoice").map((r) => String(r.record.doc_id).toLowerCase()));
  const target = base.listing_rows.find(
    (row) => pairValue(row, "Tipo de documento") === INVOICE && recordIds.has(String(pairValue(row, "CUFE/CUDE")).toLowerCase()),
  );
  const targetId = target ? String(pairValue(target, "CUFE/CUDE")).toLowerCase() : null;

  const omittedData = clone(base);
  omittedData.records = omittedData.records.filter((r) => String(r.record?.doc_id).toLowerCase() !== targetId);
  const changedData = clone(base);
  for (const row of changedData.listing_rows) {
    if (String(pairValue(row, "CUFE/CUDE")).toLowerCase() !== targetId) continue;
    const pair = row.row_pairs.find((p) => p[0] === "Total");
    pair[1] = Number(pair[1]) + (Number(pair[1]) < 0 ? -1000 : 1000);
  }

  const omitted = targetId ? build(omittedData) : null;
  const changed = targetId ? build(changedData) : null;
  const real = [
    ["as_given", given, (r) => r && r.missing === givenOmitted && issueKinds(r, "excel").includes("excel_missing") === givenOmitted > 0],
    ["omitted", omitted, (r) => r && given && r.missing === given.missing + 1 && issueKinds(r, "excel").includes("excel_missing")],
    ["total_changed", changed, (r) => r && given && r.amount_diff_docs === given.amount_diff_docs + 1 && issueKinds(r, "excel").includes("excel_amount_diff")],
  ];
  for (const [name, r, ok] of real) {
    const pass = Boolean(ok(r));
    if (!pass) failed++;
    console.log(`${pass ? "PASS" : "FAIL"} ${name}: ${describe(r)}${name === "as_given" ? ` omitted=${givenOmitted}` : ""}`);
  }
  cases += real.length;
}

console.log(`cases=${cases} failed=${failed} diffs=${diffs}`);
process.exit(failed ? 1 : 0);
