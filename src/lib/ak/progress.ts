/**
 * Per-client download progress, derived from the jobs list.
 *
 * The jobs endpoint carries no client name, so every screen joins it by
 * entity_id against the clients list.
 */

import type { Client, ClientJob } from "@/lib/query";

export const RUNNING_STATUSES = [
  "pending",
  "queued",
  "processing",
  "downloading",
  "generating",
  "waiting_token",
];

export interface ClientProgress {
  client: Client | null;
  entityId: string;
  name: string;
  code: string | null;
  job: ClientJob;
  done: number;
  total: number;
  percent: number;
  finished: boolean;
  failed: boolean;
  phase: string;
}

const PHASE_LABEL: Record<string, string> = {
  pending: "En cola",
  queued: "En cola",
  processing: "Procesando documentos",
  downloading: "Bajando documentos del portal",
  generating: "Armando el Excel",
  completed: "Listo",
  failed: "No terminó",
  cancelled: "Cancelado",
  waiting_token: "En espera",
};

export function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function describeJob(job: ClientJob, clients: Client[]): ClientProgress {
  const client = clients.find((c) => c.id === job.entity_id) || null;
  const finished = job.status === "completed";
  const failed = job.status === "failed" || job.status === "cancelled";
  const total =
    job.total_documents && job.total_documents > 0
      ? job.total_documents
      : job.final_document_count || job.processed_documents || 0;
  const done = finished
    ? job.final_document_count || job.processed_documents || total
    : job.processed_documents || 0;
  const percent = finished
    ? 100
    : total > 0
      ? Math.min(99, Math.round((done / total) * 100))
      : (job.progress_percentage ?? 0);

  return {
    client,
    entityId: job.entity_id || "",
    name: client?.display_name || job.job_name,
    code: client?.code || null,
    job,
    done,
    total,
    percent,
    finished,
    failed,
    phase:
      PHASE_LABEL[job.stage || job.status] ||
      PHASE_LABEL[job.status] ||
      job.status,
  };
}

/** One line per client for the Post-it: today's downloads. */
export function todaysProgress(
  jobs: ClientJob[],
  clients: Client[],
): ClientProgress[] {
  const byClient = new Map<string, ClientJob>();
  for (const job of jobs) {
    const key = job.entity_id || job.id;
    const running = RUNNING_STATUSES.includes(job.status);
    if (!running && !isToday(job.created_at)) continue;
    const current = byClient.get(key);
    if (!current || current.created_at < job.created_at) {
      byClient.set(key, job);
    }
  }
  return [...byClient.values()]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .map((job) => describeJob(job, clients));
}

export function formatCount(n: number): string {
  return n.toLocaleString("es-CO");
}

/**
 * Percent a running job shows on its own page (/trabajos/[id]): documents
 * downloaded over the listing count while downloading, otherwise the stage
 * percentage the worker reports. null when no number is known yet.
 */
export function runningJobPercent(job: {
  listing_doc_count?: number;
  docs_downloaded?: number;
  progress_percentage?: number;
}): number | null {
  const total = job.listing_doc_count ?? 0;
  const downloaded = job.docs_downloaded ?? 0;
  if (total > 0) {
    return downloaded > 0
      ? Math.min(Math.round((downloaded / total) * 100), 100)
      : null;
  }
  const pct = job.progress_percentage || 0;
  return pct > 0 ? pct : null;
}
