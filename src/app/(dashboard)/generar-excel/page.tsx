'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { CoverageStrip } from '@/components/ak'
import { SpreadsheetWindow } from '@/components/ak/spreadsheet-window'
import { useClients, useCoverage, useCreateJob, useJob } from '@/lib/query'
import {
  MONTHS_LONG,
  STATUS_LABEL,
  firstDayOf,
  formatNumber,
  lastDayOf,
  monthIndex,
  previewJobName,
  type CoverageMonth,
} from '@/lib/ak/coverage'

type Category = 'ingresos' | 'egresos' | 'nominas'

function GenerarInner() {
  const params = useSearchParams()
  const { clients } = useClients()
  const createJob = useCreateJob()

  const [code, setCode] = useState<string>(params.get('cliente') || '')
  const [mode, setMode] = useState<'all' | 'pick'>(params.get('mes') ? 'pick' : 'all')
  const [from, setFrom] = useState(params.get('mes') || '')
  const [to, setTo] = useState(params.get('mes') || '')
  const [jobType, setJobType] = useState<'formularios' | 'detallado'>('formularios')
  const [categories, setCategories] = useState<Category[]>([
    'ingresos',
    'egresos',
    'nominas',
  ])
  const [consolidation, setConsolidation] = useState<'total' | 'month' | 'week'>('total')
  const [jobId, setJobId] = useState<string | null>(null)

  useEffect(() => {
    if (!code) {
      const first = clients.find((c) => !!c.code)
      if (first?.code) setCode(first.code)
    }
  }, [clients, code])

  const client = clients.find((c) => !!c.code && c.code === code) || null
  const { data: coverage } = useCoverage(code || undefined, !!code, { priority: true })
  const { data: job } = useJob(jobId || undefined)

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

  const toggleCategory = (c: Category) =>
    setCategories((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    )

  const generate = async () => {
    if (!client || !range) return
    try {
      const result = await createJob.mutateAsync({
        dianToken: '',
        jobData: {
          entity_id: client.code!,
          date_range: {
            start_date: firstDayOf(range.start),
            end_date: lastDayOf(range.end),
          },
          document_categories: categories,
          consolidation_interval:
            consolidation === 'total'
              ? 'total'
              : { value: 1, unit: consolidation === 'month' ? 'months' : 'weeks' },
          job_type: jobType,
          listing_source: 'stored_documents',
        },
      })
      setJobId(result.job_id)
      toast.success('Generando el Excel con lo que ya está guardado')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo generar el Excel')
    }
  }

  const done = job?.status === 'completed'
  const failed = job?.status === 'failed' || job?.status === 'cancelled'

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
              setJobId(null)
              setFrom('')
              setTo('')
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
            disabled={!client || !range || categories.length === 0 || createJob.isPending}
            onClick={generate}
          >
            {createJob.isPending ? 'Generando…' : 'Generar Excel'}
          </button>
          {jobId && !done && !failed ? (
            <span className="ak-mono ak-run" style={{ fontSize: 13 }}>
              {job?.progress_data?.message || 'Armando el Excel…'}{' '}
              {formatNumber(job?.docs_processed || 0)} documentos
            </span>
          ) : null}
          {failed ? (
            <span className="ak-mono ak-att" style={{ fontSize: 13 }}>
              {job?.error_message || 'El Excel no se pudo generar.'}{' '}
              <Link className="ak-link" href={`/trabajos/${jobId}`}>
                ver detalle
              </Link>
            </span>
          ) : null}
        </div>

        {jobId && done ? (
          <div style={{ marginTop: 26 }}>
            <div className="ak-row">
              <h2 className="ak-h2">Tu Excel</h2>
              <span className="ak-sp" />
              <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
                ábrelo aquí mismo, sin descargarlo
              </span>
            </div>
            <div style={{ marginTop: 12 }}>
              <SpreadsheetWindow
                jobId={jobId}
                fileName={`${job?.job_name || fileName}`}
                height={460}
              />
            </div>
          </div>
        ) : null}
      </div>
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
