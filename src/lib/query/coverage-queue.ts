/**
 * The clients list asks for one coverage per client. The backend allows 60
 * requests a minute per IP, so these are run a few at a time instead of all
 * at once; with a 5-minute staleTime, moving between screens reuses them.
 */
const COVERAGE_CONCURRENCY = 6;
let coverageRunning = 0;
const coverageWaiting: Array<{ ref: string; resolve: () => void }> = [];
// Coverages the user is looking at right now (an open client page): they skip
// the queue, so opening a client never waits behind the whole clients list.
const coverageFirst = new Set<string>();

export async function withCoverageSlot<T>(ref: string, run: () => Promise<T>): Promise<T> {
  if (!coverageFirst.has(ref) && coverageRunning >= COVERAGE_CONCURRENCY) {
    await new Promise<void>((resolve) => coverageWaiting.push({ ref, resolve }));
  }
  coverageRunning += 1;
  try {
    return await run();
  } finally {
    coverageRunning -= 1;
    coverageWaiting.shift()?.resolve();
  }
}

/** Lets one coverage skip the queue, including a request already waiting in it. */
export function prioritizeCoverage(ref: string) {
  coverageFirst.add(ref);
  const i = coverageWaiting.findIndex((w) => w.ref === ref);
  if (i >= 0) coverageWaiting.splice(i, 1)[0].resolve();
}

export function releaseCoveragePriority(ref: string) {
  coverageFirst.delete(ref);
}
