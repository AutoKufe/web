// Port of core/excel_engine/excel/coloring.py (row colors, alert states, zebra runs).
import { DISCARD_COLORS } from "./colors";
import { type Doc, pyFloat, truthy } from "../utils/py";

export type AlertState = [string, string];
export interface ZebraInfo {
  useZebra: boolean;
  zebraPosition: number;
}

/** doc_id -> discard reason; reasons without their own color show as application_response. */
export function precomputeRowColors(discarded: Map<string, { reason?: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [id, info] of discarded) {
    const reason = info.reason ?? "unknown";
    out.set(id, reason in DISCARD_COLORS ? reason : "application_response");
  }
  return out;
}

export function docIdOf(doc: Doc): unknown {
  return doc["CUFE/CUDE"] || doc["doc_id"];
}

/** doc_id -> (SOBRA|FALTA, source) for documents with an audit alert. */
export function precomputeAlertStates(docs: Doc[]): Map<string, AlertState> {
  const out = new Map<string, AlertState>();
  for (const doc of docs) {
    const id = docIdOf(doc);
    if (!truthy(id)) continue;
    const source = (doc["Origen Alerta"] as string) || "invoice";
    const alerta = doc["Alerta"];
    if (alerta === "SOBRA" || alerta === "FALTA") {
      out.set(String(id), [alerta, source]);
      continue;
    }
    const diff = pyFloat(doc["Diferencia"] ?? 0) ?? 0;
    if (diff > 1000) out.set(String(id), ["SOBRA", source]);
    else if (diff < -1000) out.set(String(id), ["FALTA", source]);
  }
  return out;
}

/** Runs of consecutive rows with the same special color alternate shades inside the run. */
export function precomputeSpecialZebraInfo(
  docs: Doc[],
  rowColors: Map<string, string>,
  alertStates: Map<string, AlertState>,
): Map<string, ZebraInfo> {
  const out = new Map<string, ZebraInfo>();
  let run: string[] = [];
  let runKey: string | null = null;
  const flush = () => {
    run.forEach((id, i) => out.set(id, { useZebra: run.length >= 2, zebraPosition: i }));
    run = [];
    runKey = null;
  };
  for (const doc of docs) {
    const id = String(docIdOf(doc) ?? "");
    const alert = alertStates.get(id);
    const reason = rowColors.get(id);
    const key = alert ? `alert_${alert[1]}_${alert[0]}` : reason ? `discard_${reason}` : null;
    if (key === null) {
      flush();
      continue;
    }
    if (key !== runKey) flush();
    runKey = key;
    run.push(id);
  }
  flush();
  return out;
}
