'use client'

/**
 * Page side of the in-browser Excel build: owns the Web Worker, sends it build
 * and paint requests, keeps only the newest build's answer, and turns worker
 * failures into the Spanish messages the page shows.
 *
 * The worker paints the .xlsx of each shown build in the background; its bytes
 * wait here until "Descargar", which then saves them at once. Without them
 * (skipped on big periods, or the background paint failed) "Descargar" paints
 * on click.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiClient } from '@/lib/api/client'
import { planChunks } from '@/lib/ak/excel-data-chunks'
import { attemptedDocs, hasAttempts, periodKey, recordJob } from '@/lib/ak/excel-job-memo'
import { openSpecPreview } from '@/lib/ak/sheet-from-spec'
import type { WorkbookParams } from '@/lib/excel-engine/batch/storedExcel'
import type { PrebuiltWorkbook } from '@/components/ak/spreadsheet-window'
import type { BuildFailure, WorkerRequest, WorkerResponse } from './excel-worker'

export interface BuildInput {
  entityCode: string
  params: WorkbookParams
  /** Expected documents per month ("YYYY-MM"), to split the download into requests. */
  monthDocs?: Record<string, number> | null
}

/** Where the first build is: downloading the documents (request `done` of `total`) or building the workbook. */
export interface FetchProgress {
  phase: 'fetch' | 'build'
  done: number
  total: number
}

/**
 * Above this many documents in the period (coverage count: per month the
 * larger of stored and expected) the browser is not asked to build the Excel.
 * Measured worker heap on synthetic clients, by that count: 57k ~0.9 GB,
 * 115k ~1.8 GB, 230k ~2.7 GB. Past ~2 GB a laptop with 8 GB of RAM can kill
 * the tab without any message.
 */
export const MAX_BROWSER_DOCS = 125_000

export type BuilderError =
  | { kind: 'session'; message: string }
  | { kind: 'http'; message: string }
  | { kind: 'empty'; message: string }
  | { kind: 'missing'; message: string; docIds: string[] }
  /** `beforeStart`: refused from the period's document count, so trying again gives the same answer. */
  | { kind: 'too-big'; message: string; beforeStart?: boolean }
  | { kind: 'download'; message: string }
  | { kind: 'error'; message: string }

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const MESSAGES = {
  session: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  http: 'No se pudo traer los datos del cliente. Intenta de nuevo.',
  empty: 'No hay documentos guardados en ese periodo.',
  error: 'No se pudo armar el Excel. Intenta de nuevo.',
  download: 'No se pudo preparar el archivo. Intenta de nuevo.',
  tooBig:
    'Este cliente tiene demasiados documentos para armar el Excel en el navegador; prueba con un periodo más corto.',
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

async function jobStatus(jobId: string): Promise<string | undefined> {
  const response = (await apiClient.getJobStatus(jobId)) as { job_data?: { status?: string } }
  return response.job_data?.status
}

function toError(failure: BuildFailure): BuilderError {
  switch (failure.kind) {
    case 'http':
      return failure.status === 401
        ? { kind: 'session', message: MESSAGES.session }
        : { kind: 'http', message: MESSAGES.http }
    case 'empty':
      return {
        kind: 'empty',
        message: failure.omitted
          ? `No hay nada que mostrar: ${failure.omitted} documentos siguen sin poder leerse después del trabajo en el servidor y quedaron fuera.`
          : MESSAGES.empty,
      }
    case 'too-big':
      return { kind: 'too-big', message: MESSAGES.tooBig }
    case 'missing':
      return {
        kind: 'missing',
        docIds: failure.docIds,
        message: `Faltan ${failure.docIds.length} documentos por leer en ese periodo; este Excel se arma como trabajo en el servidor.`,
      }
    default:
      return { kind: 'error', message: MESSAGES.error }
  }
}

interface Options {
  /** Called when excel-data answers 401: the session is over. */
  onSessionExpired?: () => void
}

export function useExcelBuilder({ onSessionExpired }: Options = {}) {
  const workerRef = useRef<Worker | null>(null)
  const nextId = useRef(0)
  const latestBuild = useRef(0)
  const shownBuild = useRef(0)
  const pendingPaint = useRef<{ id: number; fileName: string } | null>(null)
  const prepared = useRef<{ buildId: number; buffer: ArrayBuffer } | null>(null)
  const sessionCb = useRef(onSessionExpired)
  useEffect(() => {
    sessionCb.current = onSessionExpired
  }, [onSessionExpired])

  const [workbook, setWorkbook] = useState<PrebuiltWorkbook | null>(null)
  const [building, setBuilding] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [progress, setProgress] = useState<FetchProgress | null>(null)
  const [error, setError] = useState<BuilderError | null>(null)
  /** Documents left out of the shown workbook. */
  const [omitted, setOmitted] = useState(0)

  const fail = useCallback((failure: BuildFailure, stage: 'build' | 'paint') => {
    if (failure.kind === 'error' || failure.kind === 'too-big') {
      void apiClient.logFrontendError(`excel ${stage} failed in the worker: ${failure.message}`, {
        stack: failure.kind === 'error' ? failure.stack : undefined,
      })
    }
    if (failure.kind === 'http' && failure.status === 401) sessionCb.current?.()
  }, [])

  const onMessage = useCallback(
    (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data
      if (msg.type === 'progress') {
        if (msg.id === latestBuild.current) setProgress({ phase: msg.phase, done: msg.done, total: msg.total })
        return
      }
      if (msg.type === 'prepared' || msg.type === 'prepare-failed') {
        if (msg.id !== shownBuild.current) return
        prepared.current = msg.type === 'prepared' ? { buildId: msg.id, buffer: msg.buffer } : null
        if (msg.type === 'prepare-failed' && msg.message !== 'superseded') {
          void apiClient.logFrontendError(`excel background paint failed: ${msg.message}`)
        }
        setPreparing(false)
        return
      }
      if (msg.type === 'painted' || (msg.type === 'failed' && msg.id === pendingPaint.current?.id)) {
        const paint = pendingPaint.current
        if (!paint || paint.id !== msg.id) return
        pendingPaint.current = null
        setDownloading(false)
        if (msg.type === 'painted') {
          saveBlob(new Blob([msg.buffer], { type: XLSX_MIME }), paint.fileName)
        } else {
          fail(msg, 'paint')
          setError({ kind: 'download', message: MESSAGES.download })
        }
        return
      }
      if (msg.id !== latestBuild.current) return
      setBuilding(false)
      setProgress(null)
      if (msg.type === 'built') {
        shownBuild.current = msg.id
        prepared.current = null
        setPreparing(msg.prepares)
        setOmitted(msg.omitted)
        setWorkbook({ sheets: openSpecPreview(msg.preview), computed: msg.computed })
        setError(null)
      } else if (msg.type === 'failed') {
        fail(msg, 'build')
        setError(toError(msg))
      }
    },
    [fail],
  )

  const worker = useCallback(() => {
    if (workerRef.current) return workerRef.current
    const w = new Worker(new URL('./excel-worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = onMessage
    w.onerror = (event) => {
      event.preventDefault()
      void apiClient.logFrontendError(`excel worker crashed: ${event.message || 'unknown error'}`, {
        filename: event.filename,
        line: event.lineno,
      })
      w.terminate()
      workerRef.current = null
      latestBuild.current = 0
      shownBuild.current = 0
      pendingPaint.current = null
      prepared.current = null
      // The crashed worker held the shown workbook's spec, so its Descargar could no longer answer.
      setWorkbook(null)
      setBuilding(false)
      setDownloading(false)
      setPreparing(false)
      setProgress(null)
      setError(
        /memory|allocation|invalid (string|array) length/i.test(event.message || '')
          ? { kind: 'too-big', message: MESSAGES.tooBig }
          : { kind: 'error', message: MESSAGES.error },
      )
    }
    workerRef.current = w
    return w
  }, [onMessage])

  useEffect(
    () => () => {
      workerRef.current?.terminate()
      workerRef.current = null
    },
    [],
  )

  const build = useCallback(
    (input: BuildInput) => {
      const id = ++nextId.current
      latestBuild.current = id
      setProgress(null)
      const { start, end } = input.params
      const months = input.monthDocs
      const expected = months
        ? Object.entries(months).reduce((sum, [m, n]) => (m >= start.slice(0, 7) && m <= end.slice(0, 7) ? sum + n : sum), 0)
        : 0
      if (expected > MAX_BROWSER_DOCS) {
        setBuilding(false)
        setError({ kind: 'too-big', message: MESSAGES.tooBig, beforeStart: true })
        return
      }
      setBuilding(true)
      setError(null)
      const send = (attempted: string[]) => {
        const request: WorkerRequest = {
          type: 'build',
          id,
          urls: planChunks(start, end, months).map((c) => apiClient.excelDataUrl(input.entityCode, c.start, c.end)),
          token: apiClient.getAccessToken(),
          params: input.params,
          attempted,
        }
        worker().postMessage(request)
      }
      const period = periodKey(input.entityCode, input.params)
      if (!hasAttempts(window.localStorage, period)) {
        send([])
        return
      }
      void attemptedDocs(window.localStorage, period, jobStatus).then((docs) => {
        if (latestBuild.current === id) send([...docs])
      })
    },
    [worker],
  )

  /** Downloads the workbook on screen as `fileName`: at once when its file is ready, else painted now. */
  const download = useCallback(
    (fileName: string) => {
      if (!shownBuild.current || pendingPaint.current) return
      setError((e) => (e?.kind === 'download' ? null : e))
      const ready = prepared.current
      if (ready && ready.buildId === shownBuild.current) {
        saveBlob(new Blob([ready.buffer], { type: XLSX_MIME }), fileName)
        return
      }
      const id = ++nextId.current
      pendingPaint.current = { id, fileName }
      setDownloading(true)
      const request: WorkerRequest = { type: 'paint', id, buildId: shownBuild.current }
      worker().postMessage(request)
    },
    [worker],
  )

  /** A server job was launched for the documents this period lacks. */
  const rememberJob = useCallback((entityCode: string, range: { start: string; end: string }, jobId: string, docIds: string[]) => {
    recordJob(window.localStorage, periodKey(entityCode, range), jobId, docIds)
  }, [])

  /** Forgets the shown workbook (another client was picked). */
  const reset = useCallback(() => {
    latestBuild.current = ++nextId.current
    shownBuild.current = 0
    prepared.current = null
    setWorkbook(null)
    setOmitted(0)
    setBuilding(false)
    setPreparing(false)
    setProgress(null)
    setError(null)
  }, [])

  return { workbook, building, downloading, preparing, progress, error, omitted, build, download, rememberJob, reset }
}
