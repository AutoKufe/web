/**
 * Rows of the "Tus clientes" table: each client joined with its jobs.
 *
 * The only activity is downloading a client's documents, so a client's row
 * carries its running downloads (summed into one progress) and whether its
 * newest download failed. Everything is derived client-side from
 * useClients() and useAllJobs().
 */

import type { Client, ClientJob } from "@/lib/query";
import { describeJob, RUNNING_STATUSES } from "@/lib/ak/progress";

/** Job statuses that mean "a download for this client is still going". */
export const ACTIVE_DOWNLOAD_STATUSES = new Set<string>([
  "creating",
  "requesting_token",
  "waiting_token",
  "pending",
  "queued",
  "processing",
  ...RUNNING_STATUSES,
]);

export interface ActiveDownload {
  /** Number of running jobs folded into this one progress (0 when only queued jobs exist). */
  count: number;
  /** Jobs waiting for this client's running job to finish (status "queued"). */
  waiting: number;
  done: number;
  total: number;
  percent: number;
  /** Phase of the oldest running job. */
  phase: string;
  /** Newest running job: its page is the "detail" link. */
  newestJob: ClientJob;
}

export interface ClientListRow {
  client: Client;
  active: ActiveDownload | null;
  newestJob: ClientJob | null;
  /** No running job and the newest job failed or was cancelled. */
  failed: boolean;
}

export type ClientSort = "name_asc" | "name_desc" | "last_listing";
export type ClientFilter = "all" | "downloading" | "failed";

function summarizeActive(jobs: ClientJob[], clients: Client[]): ActiveDownload {
  const byAge = [...jobs].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  // A client runs one job at a time: "queued" jobs wait behind the running one and
  // never enter the progress sum.
  const running = byAge.filter((j) => j.status !== "queued");
  const waiting = byAge.length - running.length;
  const newestJob = byAge[byAge.length - 1];

  if (running.length === 0) {
    return { count: 0, waiting, done: 0, total: 0, percent: 0, phase: "En espera", newestJob };
  }

  const described = running.map((j) => describeJob(j, clients));
  const done = described.reduce((a, d) => a + d.done, 0);
  const total = described.reduce((a, d) => a + d.total, 0);
  const percent =
    total > 0
      ? Math.min(99, Math.round((done / total) * 100))
      : Math.round(described.reduce((a, d) => a + d.percent, 0) / described.length);
  return {
    count: running.length,
    waiting,
    done,
    total,
    percent,
    phase: described[0].phase,
    newestJob: running.length === 1 ? running[0] : newestJob,
  };
}

export function buildClientRows(clients: Client[], jobs: ClientJob[]): ClientListRow[] {
  const jobsByEntity = new Map<string, ClientJob[]>();
  for (const job of jobs) {
    if (!job.entity_id) continue;
    const list = jobsByEntity.get(job.entity_id);
    if (list) list.push(job);
    else jobsByEntity.set(job.entity_id, [job]);
  }

  return clients.map((client) => {
    const own = jobsByEntity.get(client.id) || [];
    const running = own.filter((j) => ACTIVE_DOWNLOAD_STATUSES.has(j.status));
    const newestJob = own.reduce<ClientJob | null>(
      (best, j) => (!best || best.created_at < j.created_at ? j : best),
      null,
    );
    const active = running.length > 0 ? summarizeActive(running, clients) : null;
    const failed =
      !active &&
      !!newestJob &&
      (newestJob.status === "failed" || newestJob.status === "cancelled");
    return { client, active, newestJob, failed };
  });
}

/** Lowercase, accents removed: "Ñandú" and "nandu" compare equal. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesSearch(row: ClientListRow, query: string): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  if (normalizeText(row.client.display_name).includes(q)) return true;
  // A query made only of digits (and the "*" mask) also matches the NIT
  // suffix the row shows.
  const digits = q.replace(/[\s*]/g, "");
  return /^\d+$/.test(digits) && (row.client.identifier_suffix || "").includes(digits);
}

export function matchesFilter(row: ClientListRow, filter: ClientFilter): boolean {
  if (filter === "downloading") return !!row.active;
  if (filter === "failed") return row.failed;
  return true;
}

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

/**
 * Downloading clients first (newest running job first), then the rest in the
 * chosen order. "last_listing" puts clients with no job at the end.
 */
export function sortClientRows(rows: ClientListRow[], sort: ClientSort): ClientListRow[] {
  const downloading = rows
    .filter((r) => r.active)
    .sort((a, b) =>
      a.active!.newestJob.created_at < b.active!.newestJob.created_at ? 1 : -1,
    );
  const rest = rows.filter((r) => !r.active);
  const byName = (a: ClientListRow, b: ClientListRow) =>
    collator.compare(a.client.display_name, b.client.display_name);

  rest.sort((a, b) => {
    if (sort === "name_desc") return -byName(a, b);
    if (sort === "last_listing") {
      const ta = a.newestJob?.created_at || "";
      const tb = b.newestJob?.created_at || "";
      if (ta !== tb) {
        if (!ta) return 1;
        if (!tb) return -1;
        return ta < tb ? 1 : -1;
      }
    }
    return byName(a, b);
  });
  return [...downloading, ...rest];
}
