/**
 * Checks the month status the UI shows for a coverage month
 * (classifyMonth in src/lib/ak/coverage.ts).
 *
 * Usage: node scripts/check-coverage-status.mjs
 * Prints one line per case and exits 1 when any case fails.
 */

import { fileURLToPath } from "node:url";
import path from "node:path";
import { createJiti } from "jiti";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(root, "src") },
});
const { classifyMonth, STATUS_LABEL } = await jiti.import("@/lib/ak/coverage");

const month = (status, stored, expected) => ({
  month: "2026-01",
  status,
  stored,
  expected,
  listing_count: 1,
  last_listing_at: "2026-11-01T00:00:00Z",
  missing_from_newest: 0,
});

const cases = [
  ["0 of 418 (backend parcial)", month("parcial", 0, 418), "nada"],
  ["5 of 418", month("parcial", 5, 418), "parcial"],
  ["418 of 418", month("completo", 418, 418), "completo"],
  ["0 of 0, no listing", month("sin_listado", 0, 0), "sin_listado"],
  ["0 of 0, open month", month("mes_abierto", 0, 0), "mes_abierto"],
];

let failed = 0;
for (const [name, m, want] of cases) {
  const got = classifyMonth(m);
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${got} (want ${want}) label="${STATUS_LABEL[got]}"`);
}
if (STATUS_LABEL.nada !== "no se bajó nada") {
  failed++;
  console.log(`FAIL label of nada: "${STATUS_LABEL.nada}"`);
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
