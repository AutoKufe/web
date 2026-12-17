'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { CoverageStrip } from '@/components/ak'
import { SpreadsheetWindow } from '@/components/ak/spreadsheet-window'
import { useAuth } from '@/lib/auth/context'
import { useClients, useCoverage, useCreateJob } from '@/lib/query'
import { ACTIVE_JOB_STATUSES } from '@/lib/query/config'
import { apiClient } from '@/lib/api/client'
import { useExcelBuilder, type BuildInput, type FetchProgress } from '@/lib/ak/use-excel-builder'
import {
  MONTHS_LONG,
  STATUS_LABEL,
  firstDayOf,
  lastDayOf,
  monthIndex,
  previewJobName,
  type CoverageMonth,
} from '@/lib/ak/coverage'

type Category = 'ingresos' | 'egresos' | 'nominas'
type Consolidation = 'total' | 'month' | 'week'

/** Page chips to the engine's category names. */
const ENGINE_CATEGORY: Record<Category, string> = {
  ingresos: 'income',
  egresos: 'expenses',
  nominas: 'payrolls',
}

/** Consolidado to the engine's interval (Core `_parse_consolidation` format). */
const ENGINE_INTERVAL: Record<Consolidation, string> = {
  total: 'total',
  month: '1_months',
  week: '1_weeks',
}

/** Wait after the last input change before rebuilding a shown Excel. */
const REBUILD_DELAY_MS = 400

/** How often the repair job is asked for its status, and when the page stops waiting for it. */
const REPAIR_POLL_MS = 3000
const REPAIR_TIMEOUT_MS = 10 * 60 * 1000

/** Waits until the job leaves the active statuses (or the deadline passes). */
async function waitForJob(jobId: string, cancelled: () => boolean) {
  const deadline = Date.now() + REPAIR_TIMEOUT_MS
  while (!cancelled() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, REPAIR_POLL_MS))
    try {
      const response = (await apiClient.getJobStatus(jobId)) as { job_data?: { status?: string } }
      const status = response.job_data?.status
      if (status && !(ACTIVE_JOB_STATUSES as readonly string[]).includes(status)) return
    } catch {
      // A dropped request: ask again on the next turn.
    }
  }
}

function GenerarInner() {
  const params = useSearchParams()
  const { clients } = useClients()
  const createJob = useCreateJob()
  const { signOut } = useAuth()
  const onSessionExpired = useCallback(() => {
    toast.error('Tu sesión expiró. Vuelve a iniciar sesión.')
    void signOut()
  }, [signOut])
  const builder = useExcelBuilder({ onSessionExpired })
  const [started, setStarted] = useState(false)
  const lastBuiltKey = useRef<string | null>(null)
  /** Builds whose missing documents already had their repair attempt. */
  const repaired = useRef(new Set<string>())
  /** Bumped to drop a repair in progress (inputs changed or page left). */
  const repairRun = useRef(0)
  const [repairing, setRepairing] = useState<number | null>(null)

  const [code, setCode] = useState<string>(params.get('cliente') || '')
  // Preselection from the URL: ?mes=YYYY-MM (one month) or ?desde=&hasta= (a range).
  const initialFrom = params.get('desde') || params.get('mes') || ''
  const initialTo = params.get('hasta') || params.get('mes') || initialFrom
  const [mode, setMode] = useState<'all' | 'pick'>(initialFrom ? 'pick' : 'all')
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [jobType, setJobType] = useState<'formularios' | 'detallado'>('formularios')
  const [categories, setCategories] = useState<Category[]>([
    'ingresos',
    'egresos',
    'nominas',
  ])
  const [consolidation, setConsolidation] = useState<Consolidation>('total')

  useEffect(() => {
    if (!code) {
      const first = clients.find((c) => !!c.code)
      if (first?.code) setCode(first.code)
    }
  }, [clients, code])

  const client = clients.find((c) => !!c.code && c.code === code) || null
  const { data: coverage } = useCoverage(code || undefined, !!code, { priority: true })

  const months = coverage?.months || []
  const stored = months.filter((m) => m.stored > 0)

  const range = useMemo(() => {
    if (mode === 'all') {
      if (stored.length === 0) return null
      return { start: stored[0].month, end: stored[stored.length - 1].month }
    }
    if (!from || !to) return null
    return from <= to ? { start: from, end: to } : { start: to, end: from }
  }, [mode, from, to, stored])

  useEffect(() => {
    if (mode === 'pick' && !from && stored.length > 0) {
      setFrom(stored[0].month)
      setTo(stored[stored.length - 1].month)
    }
  }, [mode, from, stored])

  const inRange = (m: CoverageMonth) =>
    !!range && m.month >= range.start && m.month <= range.end
  const incomplete = months.filter((m) => inRange(m) && m.status !== 'completo')

  const fileName =
    client && range
      ? previewJobName(
          client.display_name,
          client.type_code,
          firstDayOf(range.start),
          lastDayOf(range.end),
        )
      : '—'

  const buildInput: BuildInput | null =
    client?.code && range && categories.length > 0
      ? {
          entityCode: client.code,
          params: {
            start: firstDayOf(range.start),
            end: lastDayOf(range.end),
            categories: (['ingresos', 'egresos', 'nominas'] as Category[])
              .filter((c) => categories.includes(c))
              .map((c) => ENGINE_CATEGORY[c]),
            consolidationInterval: ENGINE_INTERVAL[consolidation],
            jobType,
            isIvaResponsible: client.is_iva_responsible === true,
            reportName: fileName.replace(/\.xlsx$/, ''),
            listadoSheet: 'Listado',
          },
          monthDocs: Object.fromEntries(months.map((m) => [m.month, Math.max(m.stored, m.expected)])),
        }
      : null
  // Keyed by what changes the workbook; a coverage refetch alone does not rebuild.
  const buildKey = buildInput
    ? JSON.stringify({ entityCode: buildInput.entityCode, params: buildInput.params })
    : null

  // Once a first Excel exists, any input change rebuilds it on its own.
  // Keyed by the inputs' text so a re-render with equal inputs keeps the timer.
  const { build } = builder
  const inputRef = useRef(buildInput)
  useEffect(() => {
    inputRef.current = buildInput
  })
  useEffect(() => {
    if (!started || !buildKey || buildKey === lastBuiltKey.current) return
    const timer = setTimeout(() => {
      if (!inputRef.current) return
      lastBuiltKey.current = buildKey
      repairRun.current += 1
      setRepairing(null)
      build(inputRef.current, { acceptMissing: repaired.current.has(buildKey) })
    }, REBUILD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [started, buildKey, build])

  const toggleCategory = (c: Category) =>
    setCategories((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    )

  const generate = () => {
    if (!buildInput || !buildKey) return
    lastBuiltKey.current = buildKey
    // Every click tries to repair again.
    repaired.current.delete(buildKey)
    setStarted(true)
    build(buildInput)
  }

  /**
   * Documents the browser cannot read: a server job reads them again from what
   * is stored, then the Excel is built here. Whatever it could not fix is left
   * out and painted red, so the Excel is always delivered.
   */
  const repair = async (input: BuildInput, key: string) => {
    const run = ++repairRun.current
    const cancelled = () => run !== repairRun.current
    try {
      const result = await createJob.mutateAsync({
        dianToken: '',
        jobData: {
          entity_id: input.entityCode,
          date_range: { start_date: input.params.start, end_date: input.params.end },
          document_categories: categories,
          consolidation_interval:
            consolidation === 'total'
              ? 'total'
              : { value: 1, unit: consolidation === 'month' ? 'months' : 'weeks' },
          job_type: jobType,
          listing_source: 'stored_documents',
        },
      })
      if (result.job_id) await waitForJob(result.job_id, cancelled)
    } catch (err) {
      void apiClient.logFrontendError(
        `excel repair job failed: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
    if (cancelled()) return
    repaired.current.add(key)
    setRepairing(null)
    build(input, { acceptMissing: true, fresh: true })
  }

  const repairRef = useRef(repair)
  useEffect(() => {
    repairRef.current = repair
  })
  useEffect(() => {
    const failure = builder.error
    const key = lastBuiltKey.current
    if (failure?.kind !== 'missing' || !key || !inputRef.current) return
    setRepairing(failure.docIds.length)
    void repairRef.current(inputRef.current, key)
  }, [builder.error])
  useEffect(
    () => () => {
      repairRun.current += 1
    },
    [],
  )

  const showPreview = started && !!builder.workbook
  const firstBuild = builder.building && !builder.workbook

  return (
    <section>
      <div className="ak-crumb">
        <Link href="/clientes">Clientes</Link>
        {client ? (
          <>
            {' / '}
            <Link href={`/clientes/${client.code}`}>{client.display_name}</Link>
          </>
        ) : null}
        {' / generar Excel'}
      </div>
      <h1 className="ak-h1">Generar Excel</h1>
      <p className="ak-lead">
        Con los documentos que ya están guardados. No hace falta subir listado ni volver
        a bajar nada.
      </p>

      <div className="ak-form">
        <div className="ak-sheet ak-blk">
          <h3 className="ak-h3">Cliente</h3>
          <select
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setFrom('')
              setTo('')
              repairRun.current += 1
              setRepairing(null)
              builder.reset()
            }}
            style={{ marginTop: 10, width: '100%', maxWidth: 420 }}
          >
            {clients
              .filter((c) => !!c.code)
              .map((c) => (
                <option key={c.id} value={c.code!}>
                  {c.display_name}
                </option>
              ))}
          </select>
        </div>

        <div className="ak-sheet ak-blk">
          <h3 className="ak-h3">Periodo</h3>
          <div className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)', marginTop: 2 }}>
            Por defecto: todo lo guardado de este cliente
          </div>
          <div className="ak-seg">
            <button
              type="button"
              className={mode === 'all' ? 'on' : ''}
              onClick={() => setMode('all')}
            >
              Todo lo guardado
            </button>
            <button
              type="button"
              className={mode === 'pick' ? 'on' : ''}
              onClick={() => setMode('pick')}
            >
              Elegir meses
            </button>
          </div>
          {mode === 'pick' ? (
            <div className="ak-row" style={{ marginTop: 12 }}>
              <span className="ak-mono" style={{ fontSize: 13 }}>
                desde
              </span>
              <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="ak-mono" style={{ fontSize: 13 }}>
                hasta
              </span>
              <input type="month" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          ) : null}

          <div className="ak-mono" style={{ marginTop: 12, fontSize: 13 }}>
            {range ? (
              <>
                Rango:{' '}
                <b>
                  1 {MONTHS_LONG[monthIndex(range.start)]} –{' '}
                  {lastDayOf(range.end).slice(8)} {MONTHS_LONG[monthIndex(range.end)]}{' '}
                  {range.end.slice(0, 4)}
                </b>{' '}
                · {mode === 'all' ? 'todo lo guardado' : 'elegido a mano'}
              </>
            ) : (
              'Este cliente aún no tiene documentos guardados.'
            )}
          </div>

          {months.length > 0 ? (
            <CoverageStrip
              months={months}
              dimOutside={(m) => !inRange(m)}
              style={{ marginTop: 10, maxWidth: 520 }}
            />
          ) : null}

          {incomplete.length > 0 ? (
            <div className="ak-warn">
              <b>No todo el rango está completo:</b>{' '}
              {incomplete
                .map(
                  (m) =>
                    `${MONTHS_LONG[monthIndex(m.month)]} (${STATUS_LABEL[m.status]})`,
                )
                .join(', ')}
              . El Excel sale con lo que hay guardado y marca en la hoja Listado los
              documentos sin descargar.{' '}
              <Link className="ak-link" href={`/descargar-documentos?cliente=${code}`}>
                Actualizar listado primero
              </Link>
            </div>
          ) : null}
        </div>

        <div className="ak-sheet ak-blk">
          <details className="ak-det">
            <summary>
              Opciones{' '}
              <small>
                todas opcionales · por defecto: Formularios, todas las categorías, todo
                junto
              </small>
            </summary>
            <div className="ak-opt">
              <label>Tipo de Excel</label>
              <div className="ak-seg">
                <button
                  type="button"
                  className={jobType === 'formularios' ? 'on' : ''}
                  onClick={() => setJobType('formularios')}
                >
                  Formularios (incluye Exógena)
                </button>
                <button
                  type="button"
                  className={jobType === 'detallado' ? 'on' : ''}
                  onClick={() => setJobType('detallado')}
                >
                  Detallado
                </button>
              </div>
              <label>Categorías</label>
              <div className="ak-row" style={{ gap: 8 }}>
                {(['ingresos', 'egresos', 'nominas'] as Category[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ak-chip${categories.includes(c) ? ' on' : ''}`}
                    onClick={() => toggleCategory(c)}
                  >
                    {c === 'nominas' ? 'Nóminas' : c.charAt(0).toUpperCase() + c.slice(1)}
                  </button>
                ))}
              </div>
              <label>Consolidado</label>
              <div className="ak-seg">
                {(
                  [
                    ['total', 'Todo junto'],
                    ['month', 'Por mes'],
                    ['week', 'Por semana'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={consolidation === value ? 'on' : ''}
                    onClick={() => setConsolidation(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </details>
        </div>

        <div className="ak-fname">
          Se llamará <b>{fileName}</b>{' '}
          <span style={{ color: 'var(--mute)' }}>(automático: cliente + periodo)</span>
        </div>

        <div className="ak-foot">
          <button
            className="ak-cta"
            type="button"
            disabled={!buildInput || firstBuild || repairing !== null}
            onClick={generate}
          >
            {firstBuild || repairing !== null ? 'Generando Excel...' : 'Generar Excel'}
          </button>
          {repairing !== null ? (
            <span className="ak-mono" role="status" style={{ fontSize: 13, color: 'var(--mute)' }}>
              Arreglando {repairing} {repairing === 1 ? 'documento' : 'documentos'}... puede tardar
              unos minutos.
            </span>
          ) : firstBuild ? (
            <BuildStage progress={builder.progress} />
          ) : null}
        </div>

        {started && builder.error && builder.error.kind !== 'missing' ? (
          <div className="ak-warn" role="alert">
            {builder.error.message}
            {builder.error.kind === 'error' ||
            builder.error.kind === 'http' ||
            (builder.error.kind === 'too-big' && !builder.error.beforeStart) ||
            builder.error.kind === 'download' ? (
              <>
                {' '}
                <button
                  type="button"
                  className="ak-link"
                  onClick={() => (builder.error?.kind === 'download' ? builder.download(fileName) : generate())}
                >
                  Reintentar
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {showPreview && builder.workbook ? (
        <div style={{ marginTop: 22 }}>
          {builder.omitted > 0 ? (
            <div className="ak-warn" role="alert" style={{ marginBottom: 12 }}>
              <b>Este Excel tiene algunos problemas:</b>{' '}
              {builder.omitted === 1
                ? '1 documento no se pudo leer. No está sumado y queda marcado en rojo en la hoja Listado.'
                : `${builder.omitted} documentos no se pudieron leer. No están sumados y quedan marcados en rojo en la hoja Listado.`}
            </div>
          ) : null}
          <SpreadsheetWindow
            workbook={builder.workbook}
            fileName={fileName}
            height={520}
            updating={builder.building}
            downloading={builder.downloading || builder.preparing}
            onDownload={() => builder.download(fileName)}
          />
        </div>
      ) : null}
    </section>
  )
}

export default function GenerarExcelPage() {
  return (
    <Suspense fallback={<p className="ak-mono">Cargando…</p>}>
      <GenerarInner />
    </Suspense>
  )
}

/** First-build status line: which stage it is in, with a seconds counter so a long stage never looks frozen. */
function BuildStage({ progress }: { progress: FetchProgress | null }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const started = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  const stage =
    progress?.phase === 'build'
      ? 'Armando el Excel...'
      : progress && progress.total > 1
        ? `Trayendo documentos: parte ${Math.min(progress.done + 1, progress.total)} de ${progress.total}`
        : 'Trayendo documentos...'
  return (
    <span className="ak-mono" role="status" style={{ fontSize: 13, color: 'var(--mute)' }}>
      {stage} {seconds > 0 ? `${seconds} s` : ''}
    </span>
  )
}
