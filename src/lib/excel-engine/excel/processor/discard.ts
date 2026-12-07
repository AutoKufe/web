// Port of core/excel/processor/discard.py (pre-download filter: application responses, out of range).
import { PyDate } from "../spec";
import type { DiscardInfo } from "../../utils/discardTracker";
import { makeDate } from "../../utils/textUtils";
import type { ListingDocInfo } from "../reader";

export function isAdjustmentDoc(docCategory: string): boolean {
  if (!docCategory) return false;
  const t = docCategory.toLowerCase().trim();
  const s = docCategory.trim();
  const credit = (t.includes("nota") && (t.includes("crédito") || t.includes("credito"))) || s === "91";
  const debit = (t.includes("nota") && (t.includes("débito") || t.includes("debito"))) || s === "92";
  const payrollAdj = (t.includes("nomina") || t.includes("nómina")) && t.includes("ajuste");
  return credit || debit || payrollAdj;
}

/** datetime.strptime(s, "%d/%m/%Y").date(), null on ValueError. */
function parseDmy(s: string): PyDate | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  return m ? makeDate(+m[3], +m[2], +m[1]) : null;
}

export function filterDocsBeforeDownload(
  docs: Map<string, string>,
  infoDocs: Map<string, ListingDocInfo>,
  endDate: PyDate,
): [Map<string, string>, Map<string, DiscardInfo>] {
  const kept = new Map<string, string>();
  const discarded = new Map<string, DiscardInfo>();
  for (const [id, data] of docs) {
    const info = infoDocs.get(id);
    const tipo = info?.doc_category ?? "";
    const fecha = info?.reception_date ?? "";
    const row = info?.excel_row ?? 0;
    if (tipo.toLowerCase().includes("application response")) {
      discarded.set(id, { reason: "application_response", row });
      continue;
    }
    if (fecha) {
      const first = fecha.trim().split(/\s+/)[0] ?? "";
      const d = parseDmy(first);
      if (d && d.compare(endDate) > 0) {
        if (isAdjustmentDoc(tipo)) kept.set(id, data);
        else discarded.set(id, { reason: "out_of_range", row });
      } else kept.set(id, data);
    } else kept.set(id, data);
  }
  return [kept, discarded];
}
