// Port of core/excel_engine/forms/exogena/aggregator.py, fed by each record's _row.exo
// (docs/data/doc_row.py build_exo_contribution) instead of the raw party info.
import { FIELDS } from "../../config/fieldNames";
import { docSortKey } from "../../docs/data/ordering";
import { cmpTuple, type Doc, pyFloatRepr } from "../../utils/py";
import { Dec } from "../../utils/pyDecimal";

export interface NameParts {
  primer_apellido: string;
  segundo_apellido: string;
  primer_nombre: string;
  otros_nombres: string;
  razon_social: string;
}

/** One party side of _row.exo.parties. */
export interface ExoParty {
  nit: string;
  dv: string;
  tipo_id_codigo: string;
  nombre: string;
  direccion: string;
  departamento: string;
  municipio: string;
  pais: string;
  correo: string;
  name_parts: NameParts;
}

export interface ExoEntry {
  nit: string;
  dv: string;
  tipo_id_codigo: string;
  nombre: string;
  direccion: string;
  departamento: string;
  municipio: string;
  pais: string;
  correo: string;
  name_parts: NameParts;
  /** False when no stored party carries the merged (nombre, tipo_id_codigo) pair. */
  name_parts_exact: boolean;
  iva_generado: Dec;
  iva_from_credit_notes: Dec;
  iva_from_debit_notes: Dec;
  impuesto_consumo: Dec;
  inc_from_credit_notes: Dec;
  ingreso_bruto: Dec;
  devoluciones: Dec;
  debit_notes_total: Dec;
  rete_fuente: Dec;
  rete_iva: Dec;
  rete_ica: Dec;
  rete_fuente_from_credit_notes: Dec;
  rete_iva_from_credit_notes: Dec;
  invoice_count: number;
  credit_note_count: number;
  debit_note_count: number;
}

const ZERO = (): Dec => Dec.parse("0")!;

// Party side of each listing group: Emitido -> receiver, Recibido -> issuer.
const SIDE: Record<string, "issuer" | "receiver"> = { Emitido: "receiver", Recibido: "issuer" };

const IDENTITY_FIELDS = ["nombre", "direccion", "departamento", "municipio", "pais", "correo", "tipo_id_codigo"] as const;

interface Contribution {
  party: ExoParty;
  sums: Record<string, number>;
}

function contributionOf(resumen: Doc, targetGroup: string): Contribution {
  const row = resumen._row as Doc | undefined;
  const exo = row?.exo as { parties: Record<string, ExoParty>; sums: Record<string, number> } | undefined;
  if (!exo) throw new Error(`record ${String(resumen.doc_id ?? "")} has no _row.exo`);
  return { party: exo.parties[SIDE[targetGroup]], sums: exo.sums };
}

/** Decimal(str(float)) of a stored sum. */
function dec(v: unknown): Dec {
  if (typeof v !== "number") return ZERO();
  return Dec.parse(pyFloatRepr(v, true)) ?? ZERO();
}

function nameKey(nombre: string, tipo: string): string {
  return `${nombre}\u0000${tipo}`;
}

function initEntry(p: ExoParty): ExoEntry {
  return {
    nit: p.nit,
    dv: p.dv,
    tipo_id_codigo: p.tipo_id_codigo,
    nombre: p.nombre,
    direccion: p.direccion,
    departamento: p.departamento,
    municipio: p.municipio,
    pais: p.pais,
    correo: p.correo,
    name_parts: p.name_parts,
    name_parts_exact: true,
    iva_generado: ZERO(),
    iva_from_credit_notes: ZERO(),
    iva_from_debit_notes: ZERO(),
    impuesto_consumo: ZERO(),
    inc_from_credit_notes: ZERO(),
    ingreso_bruto: ZERO(),
    devoluciones: ZERO(),
    debit_notes_total: ZERO(),
    rete_fuente: ZERO(),
    rete_iva: ZERO(),
    rete_ica: ZERO(),
    rete_fuente_from_credit_notes: ZERO(),
    rete_iva_from_credit_notes: ZERO(),
    invoice_count: 0,
    credit_note_count: 0,
    debit_note_count: 0,
  };
}

function isDict(v: unknown): v is Doc {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Each third party's identity from its most recent document (truthy fields only). */
function applyLatestPartyIdentity(
  aggregated: Map<string, ExoEntry>,
  invoices: Map<string, Doc>,
  notes: Map<string, Doc>,
  targetGroup: string,
  namePartsByNit: Map<string, Map<string, NameParts>>,
): void {
  const combined = new Map(invoices);
  for (const [k, v] of notes) combined.set(k, v);
  const keyed = [...combined].map(([id, r]) => {
    const key = isDict(r)
      ? docSortKey(r.reception_date, r[FIELDS.issue_date], r.folio, r.doc_id || id)
      : docSortKey(null, null, null, id);
    return [key, r] as const;
  });
  keyed.sort((a, b) => cmpTuple(a[0], b[0]));

  const latest = new Map<string, ExoParty>();
  for (const [, r] of keyed) {
    if (!isDict(r) || (r.group ?? "") !== targetGroup) continue;
    const party = contributionOf(r, targetGroup).party;
    latest.set(party.nit, party);
  }

  for (const [nit, party] of latest) {
    const entry = aggregated.get(nit);
    if (!entry) continue;
    for (const field of IDENTITY_FIELDS) {
      if (party[field]) entry[field] = party[field];
    }
    // get_name_parts runs on the merged entry: take the parts of a stored party
    // with the same (nombre, tipo_id_codigo).
    const parts = namePartsByNit.get(nit)?.get(nameKey(entry.nombre, entry.tipo_id_codigo));
    if (parts) entry.name_parts = parts;
    else {
      entry.name_parts = party.name_parts;
      entry.name_parts_exact = false;
    }
  }
}

/** Documents summed per third party NIT (Emitido -> receiver, Recibido -> issuer). */
export function aggregateForExogena(invoices: Map<string, Doc>, notes: Map<string, Doc>, targetGroup = "Emitido"): Map<string, ExoEntry> {
  const aggregated = new Map<string, ExoEntry>();
  const namePartsByNit = new Map<string, Map<string, NameParts>>();

  const entryFor = (party: ExoParty): ExoEntry => {
    let entry = aggregated.get(party.nit);
    if (!entry) {
      entry = initEntry(party);
      aggregated.set(party.nit, entry);
    }
    let parts = namePartsByNit.get(party.nit);
    if (!parts) namePartsByNit.set(party.nit, (parts = new Map()));
    parts.set(nameKey(party.nombre, party.tipo_id_codigo), party.name_parts);
    return entry;
  };

  for (const r of invoices.values()) {
    if (!isDict(r) || (r.group ?? "") !== targetGroup) continue;
    const { party, sums } = contributionOf(r, targetGroup);
    const e = entryFor(party);
    e.iva_generado = e.iva_generado.add(dec(sums.iva));
    e.impuesto_consumo = e.impuesto_consumo.add(dec(sums.inc));
    e.rete_fuente = e.rete_fuente.add(dec(sums.rete_fuente));
    e.rete_iva = e.rete_iva.add(dec(sums.rete_iva));
    e.rete_ica = e.rete_ica.add(dec(sums.rete_ica));
    e.ingreso_bruto = e.ingreso_bruto.add(dec(sums.total));
    e.invoice_count += 1;
  }

  for (const r of notes.values()) {
    if (!isDict(r) || (r.group ?? "") !== targetGroup) continue;
    const { party, sums } = contributionOf(r, targetGroup);
    const e = entryFor(party);
    const tag = r.doc_type_tag ?? "";
    if (tag === "CreditNote") {
      e.devoluciones = e.devoluciones.add(dec(sums.total));
      e.iva_from_credit_notes = e.iva_from_credit_notes.add(dec(sums.iva));
      e.inc_from_credit_notes = e.inc_from_credit_notes.add(dec(sums.inc));
      e.rete_fuente_from_credit_notes = e.rete_fuente_from_credit_notes.add(dec(sums.rete_fuente));
      e.rete_iva_from_credit_notes = e.rete_iva_from_credit_notes.add(dec(sums.rete_iva));
      e.credit_note_count += 1;
    } else if (tag === "DebitNote") {
      e.debit_notes_total = e.debit_notes_total.add(dec(sums.total));
      e.iva_from_debit_notes = e.iva_from_debit_notes.add(dec(sums.iva));
      e.debit_note_count += 1;
    }
  }

  applyLatestPartyIdentity(aggregated, invoices, notes, targetGroup, namePartsByNit);
  return aggregated;
}
