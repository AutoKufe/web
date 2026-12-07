/**
 * Builds a client's Excel in a Web Worker, off the page's main thread.
 *
 * "build": fetch the client's stored documents for the period (excel-data),
 * build the workbook spec with the browser engine, and turn it into preview
 * sheets with their formula values. "paint": paint the last built spec into
 * .xlsx bytes for the download.
 *
 * Each request carries an id; a build that a newer request superseded stops
 * at its next stage and answers nothing. The fetched excel-data is kept for
 * the next build of the same period, so changing an option rebuilds without
 * downloading again.
 */

/// <reference lib="webworker" />

import { buildWorkbookSpec, MissingRecordsError, type ExcelData, type WorkbookParams } from "@/lib/excel-engine/batch/storedExcel";
import { computeFormulaValues, type ComputedCell, type Sheet } from "@/lib/ak/sheet-model";
import { previewFromSpec, type PreviewSpec } from "@/lib/ak/sheet-from-spec";

export type WorkerRequest =
  | { type: "build"; id: number; url: string; token: string | null; params: WorkbookParams }
  | { type: "paint"; id: number; buildId: number };

export type BuildFailure =
  | { kind: "http"; status: number }
  | { kind: "empty" }
  | { kind: "missing"; count: number }
  | { kind: "error"; message: string; stack?: string };

export type WorkerResponse =
  | { type: "built"; id: number; sheets: Sheet[]; computed: Map<string, ComputedCell> }
  | { type: "painted"; id: number; buffer: ArrayBuffer }
  | ({ type: "failed"; id: number } & BuildFailure);

const scope = self as unknown as DedicatedWorkerGlobalScope;

let latestBuild = 0;
let cached: { url: string; data: Promise<ExcelData> } | null = null;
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

function excelData(url: string, token: string | null): Promise<ExcelData> {
  if (cached?.url === url) return cached.data;
  const data = (async () => {
    const response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new HttpError(response.status);
    return JSON.parse(await response.text()) as ExcelData;
  })();
  const entry = { url, data };
  cached = entry;
  // A failed download is tried again on the next build.
  data.catch(() => {
    if (cached === entry) cached = null;
  });
  return data;
}

function post(message: WorkerResponse, transfer?: Transferable[]) {
  scope.postMessage(message, transfer ?? []);
}

async function build(request: Extract<WorkerRequest, { type: "build" }>) {
  const { id } = request;
  const stale = () => id !== latestBuild;
  try {
    const data = await excelData(request.url, request.token);
    await yieldToQueue();
    if (stale()) return;
    if (!data.records?.length && !data.listing_rows?.length) {
      post({ type: "failed", id, kind: "empty" });
      return;
    }

    const spec = buildWorkbookSpec(data, request.params);
    await yieldToQueue();
    if (stale()) return;
    if (!spec) {
      post({ type: "failed", id, kind: "empty" });
      return;
    }

    const { sheets, evalSource } = previewFromSpec(spec as PreviewSpec);
    await yieldToQueue();
    if (stale()) return;
    const { values } = await computeFormulaValues(sheets, evalSource);
    if (stale()) return;

    lastSpec = { buildId: id, spec };
    post({ type: "built", id, sheets, computed: values });
  } catch (error) {
    if (stale()) return;
    if (error instanceof HttpError) {
      post({ type: "failed", id, kind: "http", status: error.status });
    } else if (error instanceof MissingRecordsError) {
      post({ type: "failed", id, kind: "missing", count: error.missing.length });
    } else {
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
    const imported = (await import("exceljs")) as typeof import("exceljs") & {
      default?: typeof import("exceljs");
    };
    const ExcelJS = imported.default ?? imported;
    const { paintSpec } = await import("@/lib/excel-engine/paint");
    const painted: ArrayBuffer | ArrayBufferView = await paintSpec(
      ExcelJS,
      lastSpec.spec as Parameters<typeof paintSpec>[1],
    );
    // ExcelJS returns a Uint8Array view in the browser; transfer an exact ArrayBuffer.
    const buffer = ArrayBuffer.isView(painted)
      ? (painted.buffer.slice(painted.byteOffset, painted.byteOffset + painted.byteLength) as ArrayBuffer)
      : painted;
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
