// Port of core/docs/data/ordering.py (row order shared by every document sheet).
import { PyDate } from "../../excel/spec";
import { makeDate } from "../../utils/textUtils";
import { type Doc, cmpTuple, pyStr } from "../../utils/py";

const FAR_DATE = new PyDate(9999, 12, 31);

/** Date part of a datetime/date or of an ISO / day-first string; null when unparseable. */
export function parseDocDate(value: unknown): PyDate | null {
  if (value instanceof PyDate) return value.date();
  if (typeof value !== "string") return null;
  const s = value.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
  if (m) return makeDate(+m[3], +m[2], +m[1]);
  return null;
}

function folioKey(value: unknown): unknown[] {
  const text = (value === null || value === undefined || value === "" || value === 0 || value === false ? "" : pyStr(value)).trim();
  if (text === "") return [2, 0, ""];
  if (/^\d+$/.test(text)) return [0, BigInt(text), ""];
  return [1, 0, text.toLowerCase()];
}

/** (reception, issue, folio, id) sort key: undated rows last. */
export function docSortKey(reception: unknown, issue: unknown, folio: unknown, docId: unknown): unknown[] {
  const rec = parseDocDate(reception);
  const iss = parseDocDate(issue);
  const id = docId === null || docId === undefined || docId === "" ? "" : pyStr(docId);
  return [rec === null ? 1 : 0, rec ?? FAR_DATE, iss === null ? 1 : 0, iss ?? FAR_DATE, folioKey(folio), id.toLowerCase()];
}

export function flatDocSortKey(doc: Doc): unknown[] {
  return docSortKey(doc["Fecha Recepción"], doc["Fecha Emisión"], doc["Folio"], doc["CUFE/CUDE"] || doc["doc_id"]);
}

export function listingSortKey(reception: unknown, issue: unknown, folio: unknown, docId: unknown): unknown[] {
  return docSortKey(reception, issue, folio, docId);
}

export function sortFlatDocs(docs: Doc[]): Doc[] {
  const keyed = docs.map((d) => [flatDocSortKey(d), d] as const);
  keyed.sort((a, b) => cmpTuple(a[0], b[0]));
  return keyed.map((k) => k[1]);
}
