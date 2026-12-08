/**
 * Month coverage of a client, as `GET /entities/{ref}/coverage` returns it
 * (backend/docs/clients-api.md). The basis is the union of every listing the
 * user uploaded, so the UI always states that.
 */

export type CoverageStatus =
  | "completo"
  | "parcial"
  | "nada"
  | "listado_viejo"
  | "sin_listado"
  | "mes_abierto"
  | "bajando";

export interface CoverageMonth {
  month: string; // YYYY-MM
  status: CoverageStatus;
  stored: number;
  expected: number;
  listing_count: number;
  last_listing_at: string | null;
  missing_from_newest: number;
}

export interface CoverageListing {
  file_id: string;
  listed_at: string;
  start_date: string;
  end_date: string;
  doc_count: number;
}

export interface Coverage {
  entity_id: string;
  basis: string;
  timezone: string;
  months: CoverageMonth[];
  listings: CoverageListing[];
}

export const MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export const MONTHS_LONG = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export const STATUS_LABEL: Record<CoverageStatus, string> = {
  completo: "completo",
  parcial: "parcial",
  nada: "no se bajó nada",
  listado_viejo: "listado viejo",
  sin_listado: "sin listado",
  mes_abierto: "mes sin cerrar",
  bajando: "bajando ahora",
};

export const LEGEND: Array<[CoverageStatus, string]> = [
  ["completo", "completo"],
  ["parcial", "parcial (n de m)"],
  ["nada", "no se bajó nada"],
  ["listado_viejo", "listado viejo"],
  ["bajando", "bajando ahora"],
  ["sin_listado", "sin listado"],
  ["mes_abierto", "mes sin cerrar"],
];

/**
 * The status the UI shows for a month. The backend reports any month with
 * fewer documents stored than listed as "parcial"; one with none stored at
 * all is its own state ("nada"), so "parcial" always means some arrived.
 */
export function classifyMonth(
  m: Pick<CoverageMonth, "status" | "stored" | "expected">,
): CoverageStatus {
  if (m.status === "parcial" && m.stored === 0 && m.expected > 0) return "nada";
  return m.status;
}

export function monthIndex(month: string): number {
  return parseInt(month.slice(5, 7), 10) - 1;
}

export function monthYear(month: string): number {
  return parseInt(month.slice(0, 4), 10);
}

export function monthLongLabel(month: string): string {
  const name = MONTHS_LONG[monthIndex(month)] ?? month;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${monthYear(month)}`;
}

export function shortCell(m: CoverageMonth): string {
  switch (m.status) {
    case "completo":
      return "✓";
    case "parcial":
      return `${m.stored}`;
    case "nada":
      return "0";
    case "listado_viejo":
      return "viejo";
    case "bajando":
      return "…";
    case "mes_abierto":
      return "";
    default:
      return "–";
  }
}

export function statusTitle(m: CoverageMonth): string {
  const base = `${monthLongLabel(m.month)}: ${STATUS_LABEL[m.status]}`;
  if (m.status === "parcial" || m.status === "nada")
    return `${base} (${m.stored} de ${m.expected})`;
  return base;
}

/** Months the client has anything stored in, newest last. */
export function storedMonths(months: CoverageMonth[]): CoverageMonth[] {
  return months.filter((m) => m.stored > 0);
}

/** The last day of a YYYY-MM month, as YYYY-MM-DD. */
export function lastDayOf(month: string): string {
  const year = monthYear(month);
  const index = monthIndex(month);
  const day = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}`;
}

export function firstDayOf(month: string): string {
  return `${month}-01`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  // A plain YYYY-MM-DD is parsed as UTC midnight and would show the day
  // before in Bogota, so date-only values are read as local.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00`)
    : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatNumber(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString("es-CO");
}

/**
 * The 12 calendar months ending in the current one, filled from the coverage
 * response. Months the backend did not report (before the first listing) come
 * back as `sin_listado`, so every client's strip covers the same window and
 * they can be compared at a glance.
 */
export function last12Months(
  months: CoverageMonth[],
  today = new Date(),
): CoverageMonth[] {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const out: CoverageMonth[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push(
      byMonth.get(key) ?? {
        month: key,
        status: "sin_listado",
        stored: 0,
        expected: 0,
        listing_count: 0,
        last_listing_at: null,
        missing_from_newest: 0,
      },
    );
  }
  return out;
}

/**
 * January to December of one calendar year, filled from the coverage
 * response. Months the backend did not report come back as `sin_listado`,
 * so every client's strip shows the same year.
 */
export function yearMonths(months: CoverageMonth[], year: number): CoverageMonth[] {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const out: CoverageMonth[] = [];
  for (let i = 1; i <= 12; i++) {
    const key = `${year}-${String(i).padStart(2, "0")}`;
    out.push(
      byMonth.get(key) ?? {
        month: key,
        status: "sin_listado",
        stored: 0,
        expected: 0,
        listing_count: 0,
        last_listing_at: null,
        missing_from_newest: 0,
      },
    );
  }
  return out;
}

/** Earliest calendar year any listing of this coverage reaches, or null. */
export function earliestListingYear(coverage: Coverage | undefined): number | null {
  let year: number | null = null;
  for (const m of coverage?.months || []) {
    if (m.listing_count > 0 || m.stored > 0) {
      const y = monthYear(m.month);
      if (year === null || y < year) year = y;
    }
  }
  for (const l of coverage?.listings || []) {
    const y = parseInt(l.start_date.slice(0, 4), 10);
    if (Number.isFinite(y) && (year === null || y < year)) year = y;
  }
  return year;
}

/** Compact date for tables, e.g. "3 dic 2026". */
export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00`)
    : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** Label for the window a 12-month strip covers, e.g. "ene – dic 2026". */
export function stripRangeLabel(months: CoverageMonth[]): string {
  if (months.length === 0) return "";
  const first = months[0];
  const last = months[months.length - 1];
  const a = MONTHS_SHORT[monthIndex(first.month)];
  const b = MONTHS_SHORT[monthIndex(last.month)];
  const ya = monthYear(first.month);
  const yb = monthYear(last.month);
  return ya === yb ? `${a} – ${b} ${yb}` : `${a} ${ya} – ${b} ${yb}`;
}

/**
 * Preview of the file name the backend will give the job
 * (mirror of `generate_job_name` in backend/jobs/utils.py: name capped at 10
 * chars + a compact date suffix where A=year, M=month, D=day).
 */
export function previewJobName(
  displayName: string,
  typeCode: string,
  startDate: string,
  endDate: string,
): string {
  let short = displayName;
  if (typeCode === "natural") {
    const parts = displayName.split(/\s+/).filter(Boolean);
    if (parts.length >= 3) short = `${parts[2]}${parts[0]}`;
    else if (parts.length === 2) short = `${parts[1]}${parts[0]}`;
  }
  short = short
    .replace(/\s+/g, "")
    .replace(/[<>:"/\|?*]/g, "")
    .replace(/[-_]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "");
  short = short.length > 10 ? short.slice(0, 10) : short.padEnd(3, "x");

  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  const lastDayEnd = new Date(e.getFullYear(), e.getMonth() + 1, 0).getDate();
  const crossYear = s.getFullYear() !== e.getFullYear();
  const firstDayStart = s.getDate() === 1;
  const lastDay = e.getDate() === lastDayEnd;
  const yy = (d: Date) => d.getFullYear() % 100;
  const fullStart = s.getMonth() === 0 && s.getDate() === 1;
  const fullEnd = e.getMonth() === 11 && e.getDate() === 31;

  let suffix: string;
  if (fullStart && fullEnd && !crossYear) suffix = `_A${yy(e)}`;
  else if (fullStart && fullEnd) suffix = `_A${yy(s)}A${yy(e)}`;
  else if (crossYear) {
    const a = `${firstDayStart ? "" : `D${s.getDate()}`}M${s.getMonth() + 1}A${yy(s)}`;
    const b = `${lastDay ? "" : `D${e.getDate()}`}M${e.getMonth() + 1}A${yy(e)}`;
    suffix = `_${a}${b}`;
  } else if (s.getMonth() === e.getMonth()) {
    suffix = firstDayStart && lastDay
      ? `_M${e.getMonth() + 1}A${yy(e)}`
      : `_D${e.getDate()}M${e.getMonth() + 1}A${yy(e)}`;
  } else {
    const a = `${firstDayStart ? "" : `D${s.getDate()}`}M${s.getMonth() + 1}`;
    const b = `${lastDay ? "" : `D${e.getDate()}`}M${e.getMonth() + 1}`;
    suffix = `_${a}${b}A${yy(e)}`;
  }
  return `${short}${suffix}.xlsx`;
}
