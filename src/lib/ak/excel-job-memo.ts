/**
 * Remembers which documents a server job was launched for, per client and period.
 *
 * When the browser lacks a document's stored record it offers a server job. That
 * job may leave the document unreadable again, so once a completed job has tried
 * it, the next build leaves it out instead of asking for another job. Kept in the
 * browser's storage: a job launched from another device is not known here.
 */

export type MemoStorage = Pick<Storage, "getItem" | "setItem">;

interface Attempt {
  job: string;
  docs: string[];
}

const STORAGE_KEY = "ak:excel-job-attempts";
const ATTEMPTS_PER_PERIOD = 3;

/** Short form of a document id, so big periods fit in the storage quota. */
export const docKey = (docId: string) => docId.toLowerCase().slice(0, 16);

export const periodKey = (entity: string, range: { start: string; end: string }) =>
  `${entity}|${range.start}|${range.end}`;

function read(storage: MemoStorage): Record<string, Attempt[]> {
  try {
    return JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function recordJob(storage: MemoStorage, period: string, jobId: string, docIds: string[]) {
  if (!docIds.length) return;
  const all = read(storage);
  all[period] = [...(all[period] ?? []), { job: jobId, docs: docIds.map(docKey) }].slice(-ATTEMPTS_PER_PERIOD);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the next build asks for a job again.
  }
}

/** Keys (docKey) of the documents a completed job of this period already tried. */
export async function attemptedDocs(
  storage: MemoStorage,
  period: string,
  jobStatus: (jobId: string) => Promise<string | undefined>,
): Promise<Set<string>> {
  const attempts = read(storage)[period] ?? [];
  const statuses = await Promise.all(attempts.map((a) => jobStatus(a.job).catch(() => undefined)));
  return new Set(attempts.flatMap((a, i) => (statuses[i] === "completed" ? a.docs : [])));
}

export function hasAttempts(storage: MemoStorage, period: string): boolean {
  return !!read(storage)[period]?.length;
}
