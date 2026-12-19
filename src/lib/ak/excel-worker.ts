/**
 * Builds a client's Excel in a Web Worker, off the page's main thread.
 *
 * "build": fetch the client's stored documents for the period (excel-data,
 * split into date ranges fetched at most 3 at a time and parsed one by one),
 * build the workbook spec with the browser engine, and turn it into the
 * preview's sheets (whole, as compact arrays the page reads row by row) with
 * the values of all their formula cells. Right after the preview is sent, the
 * .xlsx of that same build is painted in the background ("prepared") so
 * "Descargar" can save it at once. "paint": paint the last built spec on
 * demand, when the background paint was skipped or failed.
 *
 * Each request carries an id; a build that a newer request superseded stops
 * at its next stage and answers nothing. The fetched excel-data is kept for
 * the next build of the same period, so changing an option rebuilds without
 * downloading again.
 */

/// <reference lib="webworker" />

import { buildWorkbookSpec, MissingRecordsError, type ExcelData, type WorkbookParams } from "@/lib/excel-engine/batch/storedExcel";
import { issueKinds, reportCounts, type ReconciliationResult } from "@/lib/excel-engine/batch/reconciliation";
import { computeFormulaTargets, type ComputedCell } from "@/lib/ak/sheet-model";
import {
  previewFromSpec,
  previewTransferables,
  type PreviewSpec,
  type SpecPreview,
} from "@/lib/ak/sheet-from-spec";
import { mergeExcelData, type ExcelDataResponse } from "@/lib/ak/excel-data-chunks";

/**
 * Above this many documents the .xlsx is painted only when "Descargar" is
 * clicked: painting holds the file's parts next to the fetched data and the
 * spec, and on big periods that extra peak is better paid only by who asks.
 */
export const BACKGROUND_PAINT_MAX_DOCS = 60_000;

/** excel-data requests in flight at once. */
const MAX_PARALLEL_FETCHES = 3;

/** Waits before each new try of a failed excel-data request; its length is the number of retries. */
const RETRY_DELAYS_MS = [500, 1500];

export type WorkerRequest =
  | { type: "build"; id: number; urls: string[]; token: string | null; params: WorkbookParams; acceptMissing: boolean; fresh: boolean }
  | { type: "paint"; id: number; buildId: number };

export type BuildFailure =
  | { kind: "http"; status: number }
  | { kind: "empty"; omitted?: number }
  | { kind: "missing"; docIds: string[] }
  | { kind: "too-big"; message: string }
  | { kind: "error"; message: string; stack?: string };

export type WorkerResponse =
  | { type: "progress"; id: number; phase: "fetch" | "build"; done: number; total: number }
  | { type: "built"; id: number; preview: SpecPreview; computed: Map<string, ComputedCell>; prepares: boolean; omitted: number }
  | { type: "prepared"; id: number; buffer: ArrayBuffer }
  | { type: "prepare-failed"; id: number; message?: string }
  | { type: "painted"; id: number; buffer: ArrayBuffer }
  | ({ type: "failed"; id: number } & BuildFailure);

const scope = self as unknown as DedicatedWorkerGlobalScope;

let latestBuild = 0;
let cached: { key: string; data: Promise<ExcelData>; abort: AbortController } | null = null;
let lastSpec: { buildId: number; spec: unknown } | null = null;

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`excel-data answered ${status}`);
  }
}

/** Lets queued messages (a newer build) arrive before the next stage. */
function yieldToQueue(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The browser ran out of room for a string, buffer or heap object. */
function isOutOfMemory(error: unknown): boolean {
  if (error instanceof RangeError) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /out of memory|allocation failed|invalid string length|invalid array length/i.test(message);
}

/** A network drop, a cut-off body or a server-side failure: worth another try. */
function isTransient(error: unknown): boolean {
  if (error instanceof HttpError) return error.status >= 500 || error.status === 429 || error.status === 408;
  return error instanceof TypeError || error instanceof SyntaxError;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

async function fetchChunk(url: string, token: string | null, signal: AbortSignal): Promise<ExcelDataResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
      if (!response.ok) throw new HttpError(response.status);
      return JSON.parse(await response.text()) as ExcelDataResponse;
    } catch (error) {
      if (signal.aborted || attempt >= RETRY_DELAYS_MS.length || !isTransient(error)) throw error;
      await wait(RETRY_DELAYS_MS[attempt], signal);
    }
  }
}

async function fetchChunks(urls: string[], token: string | null, signal: AbortSignal): Promise<ExcelDataResponse[]> {
  const parts: ExcelDataResponse[] = new Array(urls.length);
  let next = 0;
  let done = 0;
  const runner = async () => {
    while (next < urls.length && !signal.aborted) {
      const index = next++;
      parts[index] = await fetchChunk(urls[index], token, signal);
      done += 1;
      post({ type: "progress", id: latestBuild, phase: "fetch", done, total: urls.length });
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_FETCHES, urls.length) }, runner));
  return parts;
}

function excelData(urls: string[], token: string | null, params: WorkbookParams): Promise<ExcelData> {
  const key = urls.join("\n");
  if (cached?.key === key) return cached.data;
  cached?.abort.abort();
  const abort = new AbortController();
  const data = (async () => {
    try {
      const parts = await fetchChunks(urls, token, abort.signal);
      return mergeExcelData(parts, params.start, params.end);
    } catch (error) {
      abort.abort();
      throw error;
    }
  })();
  const entry = { key, data, abort };
  cached = entry;
  // A failed download is tried again on the next build.
  data.catch(() => {
    if (cached === entry) cached = null;
  });
  return data;
}

/** Reports already sent by this worker, so a rebuild of the same period does not send them again. */
const reported = new Set<string>();

/** POST /entities/{id}/reconciliation, next to the period's excel-data URL. */
function reconciliationUrl(excelDataUrl: string): string | null {
  try {
    const url = new URL(excelDataUrl);
    if (!/\/excel-data$/.test(url.pathname)) return null;
    url.pathname = url.pathname.replace(/\/excel-data$/, "/reconciliation");
    url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Sends one check B finding to the backend, which opens an automatic issue. Counts and
 * the peso delta only, never document ids. Never throws: a report must not change the build.
 */
function report(
  request: Extract<WorkerRequest, { type: "build" }>,
  kind: string,
  counts: Record<string, number> = {},
  pesoDiff?: number,
) {
  const url = request.urls.length ? reconciliationUrl(request.urls[0]) : null;
  if (!url) return;
  const body = JSON.stringify({
    kind,
    start: request.params.start,
    end: request.params.end,
    counts,
    ...(pesoDiff === undefined ? {} : { peso_diff: pesoDiff }),
  });
  const key = `${url}\n${body}`;
  if (reported.has(key)) return;
  reported.add(key);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (request.token) headers.Authorization = `Bearer ${request.token}`;
  fetch(url, { method: "POST", headers, body }).catch(() => reported.delete(key));
}

function reportReconciliation(request: Extract<WorkerRequest, { type: "build" }>, result: ReconciliationResult) {
  const counts = reportCounts(result);
  const pesoDiff = Number(result.peso_diff.toString());
  for (const kind of issueKinds(result, "excel")) report(request, kind, counts, pesoDiff);
}

function post(message: WorkerResponse, transfer?: Transferable[]) {
  scope.postMessage(message, transfer ?? []);
}

async function paintBytes(spec: unknown): Promise<ArrayBuffer> {
  const { paintSpec } = await import("@/lib/excel-engine/paint");
  const painted: ArrayBuffer | ArrayBufferView = await paintSpec(null, spec as Parameters<typeof paintSpec>[1]);
  // A typed-array view is copied into an exact ArrayBuffer so it can be transferred.
  return ArrayBuffer.isView(painted)
    ? (painted.buffer.slice(painted.byteOffset, painted.byteOffset + painted.byteLength) as ArrayBuffer)
    : painted;
}

/** Paints the build just shown; always answers, so the page never waits forever. */
async function prepare(buildId: number, spec: unknown) {
  await yieldToQueue();
  if (buildId !== latestBuild) {
    post({ type: "prepare-failed", id: buildId, message: "superseded" });
    return;
  }
  try {
    const buffer = await paintBytes(spec);
    post({ type: "prepared", id: buildId, buffer }, [buffer]);
  } catch (error) {
    post({ type: "prepare-failed", id: buildId, message: error instanceof Error ? error.message : String(error) });
  }
}

async function build(request: Extract<WorkerRequest, { type: "build" }>) {
  const { id } = request;
  const stale = () => id !== latestBuild;
  try {
    post({ type: "progress", id, phase: "fetch", done: 0, total: request.urls.length });
    // A server job may have added records since the period was last fetched.
    if (request.fresh) cached = null;
    const data = await excelData(request.urls, request.token, request.params);
    await yieldToQueue();
    if (stale()) return;
    post({ type: "progress", id, phase: "build", done: request.urls.length, total: request.urls.length });
    if (!data.records?.length && !data.listing_rows?.length) {
      post({ type: "failed", id, kind: "empty" });
      return;
    }

    let omitted = 0;
    const spec = buildWorkbookSpec(data, request.params, {
      wasAttempted: () => request.acceptMissing,
      onOmitted: (count) => (omitted = count),
      onReconciled: (result) => reportReconciliation(request, result),
    });
    await yieldToQueue();
    if (stale()) return;
    if (!spec) {
      post({ type: "failed", id, kind: "empty", omitted });
      return;
    }

    const { preview, formulas, evalSource } = previewFromSpec(spec as PreviewSpec);
    await yieldToQueue();
    if (stale()) return;
    const { values } = await computeFormulaTargets(formulas, evalSource);
    if (stale()) return;

    lastSpec = { buildId: id, spec };
    const prepares = (data.records?.length ?? 0) <= BACKGROUND_PAINT_MAX_DOCS;
    post({ type: "built", id, preview, computed: values, prepares, omitted }, previewTransferables(preview));
    if (prepares) await prepare(id, spec);
  } catch (error) {
    if (stale()) return;
    if (error instanceof HttpError) {
      post({ type: "failed", id, kind: "http", status: error.status });
    } else if (error instanceof MissingRecordsError) {
      post({ type: "failed", id, kind: "missing", docIds: error.missing });
    } else if (isOutOfMemory(error)) {
      report(request, "excel_error");
      post({ type: "failed", id, kind: "too-big", message: error instanceof Error ? error.message : String(error) });
    } else {
      report(request, "excel_error");
      const e = error instanceof Error ? error : new Error(String(error));
      post({ type: "failed", id, kind: "error", message: e.message, stack: e.stack });
    }
  }
}

async function paint(request: Extract<WorkerRequest, { type: "paint" }>) {
  const { id } = request;
  try {
    if (!lastSpec || lastSpec.buildId !== request.buildId) {
      throw new Error("the workbook to download is no longer the one shown");
    }
    const buffer = await paintBytes(lastSpec.spec);
    post({ type: "painted", id, buffer }, [buffer]);
  } catch (error) {
    const e = error instanceof Error ? error : new Error(String(error));
    post({ type: "failed", id, kind: "error", message: e.message, stack: e.stack });
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type === "build") {
    latestBuild = request.id;
    void build(request);
  } else {
    void paint(request);
  }
};
