'use client'

/**
 * Page side of the in-browser Excel build: owns the Web Worker, sends it build
 * and paint requests, keeps only the newest build's answer, and turns worker
 * failures into the Spanish messages the page shows.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiClient } from '@/lib/api/client'
import type { WorkbookParams } from '@/lib/excel-engine/batch/storedExcel'
import type { PrebuiltWorkbook } from '@/components/ak/spreadsheet-window'
import type { BuildFailure, WorkerRequest, WorkerResponse } from './excel-worker'

export interface BuildInput {
  entityCode: string
  params: WorkbookParams
}

export type BuilderError =
  | { kind: 'session'; message: string }
  | { kind: 'http'; message: string }
  | { kind: 'empty'; message: string }
  | { kind: 'missing'; message: string; count: number }
  | { kind: 'error'; message: string }

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const MESSAGES = {
  session: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  http: 'No se pudo traer los datos del cliente. Intenta de nuevo.',
  empty: 'No hay documentos guardados en ese periodo.',
  error: 'No se pudo armar el Excel. Intenta de nuevo.',
  download: 'No se pudo preparar el archivo. Intenta de nuevo.',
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

function toError(failure: BuildFailure): BuilderError {
  switch (failure.kind) {
    case 'http':
      return failure.status === 401
        ? { kind: 'session', message: MESSAGES.session }
        : { kind: 'http', message: MESSAGES.http }
    case 'empty':
      return { kind: 'empty', message: MESSAGES.empty }
    case 'missing':
      return {
        kind: 'missing',
        count: failure.count,
        message: `Faltan ${failure.count} documentos por leer en ese periodo; este Excel se arma como trabajo en el servidor.`,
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
  const sessionCb = useRef(onSessionExpired)
  useEffect(() => {
    sessionCb.current = onSessionExpired
  }, [onSessionExpired])

  const [workbook, setWorkbook] = useState<PrebuiltWorkbook | null>(null)
  const [building, setBuilding] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<BuilderError | null>(null)

  const fail = useCallback((failure: BuildFailure, stage: 'build' | 'paint') => {
    if (failure.kind === 'error') {
      void apiClient.logFrontendError(`excel ${stage} failed in the worker: ${failure.message}`, {
        stack: failure.stack,
      })
    }
    if (failure.kind === 'http' && failure.status === 401) sessionCb.current?.()
  }, [])

  const onMessage = useCallback(
    (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data
      if (msg.type === 'painted' || (msg.type === 'failed' && msg.id === pendingPaint.current?.id)) {
        const paint = pendingPaint.current
        if (!paint || paint.id !== msg.id) return
        pendingPaint.current = null
        setDownloading(false)
        if (msg.type === 'painted') {
          saveBlob(new Blob([msg.buffer], { type: XLSX_MIME }), paint.fileName)
        } else {
          fail(msg, 'paint')
          setError({ kind: 'error', message: MESSAGES.download })
        }
        return
      }
      if (msg.id !== latestBuild.current) return
      setBuilding(false)
      if (msg.type === 'built') {
        shownBuild.current = msg.id
        setWorkbook({ sheets: msg.sheets, computed: msg.computed })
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
      pendingPaint.current = null
      setBuilding(false)
      setDownloading(false)
      setError({ kind: 'error', message: MESSAGES.error })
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
      setBuilding(true)
      const request: WorkerRequest = {
        type: 'build',
        id,
        url: apiClient.excelDataUrl(input.entityCode, input.params.start, input.params.end),
        token: apiClient.getAccessToken(),
        params: input.params,
      }
      worker().postMessage(request)
    },
    [worker],
  )

  /** Paints the workbook on screen and downloads it as `fileName`. */
  const download = useCallback(
    (fileName: string) => {
      if (!shownBuild.current || pendingPaint.current) return
      const id = ++nextId.current
      pendingPaint.current = { id, fileName }
      setDownloading(true)
      const request: WorkerRequest = { type: 'paint', id, buildId: shownBuild.current }
      worker().postMessage(request)
    },
    [worker],
  )

  /** Forgets the shown workbook (another client was picked). */
  const reset = useCallback(() => {
    latestBuild.current = ++nextId.current
    shownBuild.current = 0
    setWorkbook(null)
    setBuilding(false)
    setError(null)
  }, [])

  return { workbook, building, downloading, error, build, download, reset }
}
