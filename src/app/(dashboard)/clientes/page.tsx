'use client'

import { Suspense, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  CoverageLegend,
  CoverageStrip,
  PostIt,
  TestDataChip,
  type PostItLine,
} from '@/components/ak'
import { useAllJobs, useClients, useCoverage } from '@/lib/query'
import {
  formatDate,
  formatNumber,
  last12Months,
  stripRangeLabel,
} from '@/lib/ak/coverage'
import { formatCount, todaysProgress } from '@/lib/ak/progress'
import {
  buildClientRows,
  matchesFilter,
  matchesSearch,
  sortClientRows,
  type ClientFilter,
  type ClientListRow,
  type ClientSort,
} from '@/lib/ak/client-list'
import { startNavProgress } from '@/components/nav/nav-progress'

const PAGE_SIZE = 25

const SORTS: { value: ClientSort; label: string }[] = [
  { value: 'name_asc', label: 'Nombre A-Z' },
  { value: 'name_desc', label: 'Nombre Z-A' },
  { value: 'last_listing', label: 'Último listado' },
]

function DownloadProgress({ row }: { row: ClientListRow }) {
  const a = row.active!
  const waitingOnly = a.count === 0
  const listings = a.count + a.waiting
  const waitLabel =
    a.waiting > 0 ? (waitingOnly ? null : `+${a.waiting} en espera`) : null
  return (
    <div className="ak-crow-prog" data-testid="client-progress">
      <div className="t">
        <span className="ak-run">
          {waitingOnly ? 'En espera' : `Descargando · ${a.percent} %`}
        </span>
        {a.count > 1 ? <span className="n">{a.count} listados</span> : null}
        {waitingOnly && listings > 1 ? <span className="n">{listings} listados</span> : null}
        {waitLabel ? <span className="n">{waitLabel}</span> : null}
      </div>
      {waitingOnly ? null : (
        <div className="ak-track">
          <i style={{ width: `${a.percent}%` }} />
        </div>
      )}
      <div className="s">
        {waitingOnly ? 'Esperando que termine el listado anterior' : a.phase}
        {waitingOnly ? '' : ` · ${formatCount(a.done)}${a.total ? ` de ${formatCount(a.total)}` : ''} documentos`}
        {' · '}
        <Link
          href={`/trabajos/${a.newestJob.id}`}
          onClick={(e) => e.stopPropagation()}
        >
          ver detalle
        </Link>
      </div>
    </div>
  )
}

function ClientRow({ row }: { row: ClientListRow }) {
  const { client } = row
  const router = useRouter()
  const { data: coverage, isLoading } = useCoverage(client.code || undefined)
  const months = last12Months(coverage?.months || [])
  const stored = (coverage?.months || []).reduce((a, m) => a + m.stored, 0)
  const lastListing = coverage?.listings?.[0]?.listed_at || null
  const href = client.code ? `/clientes/${client.code}` : null

  return (
    <tr
      className={href ? 'click' : undefined}
      onClick={href ? () => { startNavProgress(href); router.push(href) } : undefined}
      onMouseEnter={href ? () => router.prefetch(href) : undefined}
      data-client={client.display_name}
      data-state={row.active ? 'downloading' : row.failed ? 'failed' : 'idle'}
    >
      <td>
        <span className="nm">{client.display_name}</span>{' '}
        {client.is_pseudo ? <TestDataChip /> : null}
        <span className="sub">
          {client.type_code === 'natural' ? 'Persona natural' : 'Persona jurídica'} · NIT
          ****{client.identifier_suffix}
        </span>
      </td>
      <td>
        {row.active ? <DownloadProgress row={row} /> : null}
        {!client.code ? (
          <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
            sin cobertura: entidad importada
          </span>
        ) : isLoading ? (
          <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
            leyendo cobertura…
          </span>
        ) : (
          <CoverageStrip months={months} />
        )}
        {row.failed ? (
          <div className="ak-mono" style={{ fontSize: 12, marginTop: 6 }}>
            <span className="ak-att">no terminó</span>
            {' · '}
            <Link
              className="ak-link"
              style={{ fontSize: 12 }}
              href={`/descargar-documentos?cliente=${client.code ?? ''}`}
              onClick={(e) => e.stopPropagation()}
            >
              vuelve a subir el listado
            </Link>
          </div>
        ) : null}
      </td>
      <td className="ak-hidem ak-mono" style={{ fontSize: 13 }}>
        {formatDate(lastListing)}
      </td>
      <td className="ak-hidem ak-mono" style={{ fontSize: 13 }}>
        {formatNumber(stored)}
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        {href ? (
          <Link className="ak-link" href={href} onClick={(e) => e.stopPropagation()}>
            Abrir
          </Link>
        ) : null}
      </td>
    </tr>
  )
}

function ClientesInner() {
  const router = useRouter()
  const { clients, isLoading } = useClients()
  const { data: jobsData } = useAllJobs()
  const params = useSearchParams()
  const rangeLabel = stripRangeLabel(last12Months([]))

  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ClientSort>('name_asc')
  const [filter, setFilter] = useState<ClientFilter>('all')
  const [page, setPage] = useState(1)

  const jobs = useMemo(() => jobsData?.jobs || [], [jobsData])
  const rows = useMemo(() => buildClientRows(clients, jobs), [clients, jobs])
  const searched = useMemo(() => rows.filter((r) => matchesSearch(r, query)), [rows, query])
  const counts = {
    all: searched.length,
    downloading: searched.filter((r) => matchesFilter(r, 'downloading')).length,
    failed: searched.filter((r) => matchesFilter(r, 'failed')).length,
  }
  const visible = useMemo(
    () => sortClientRows(searched.filter((r) => matchesFilter(r, filter)), sort),
    [searched, filter, sort],
  )

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const start = (current - 1) * PAGE_SIZE
  const pageRows = visible.slice(start, start + PAGE_SIZE)

  const today = todaysProgress(jobs, clients)
  // A client with several running downloads shows the same summed numbers
  // as its row, not just its newest job.
  const activeByEntity = new Map(
    rows.filter((r) => r.active).map((r) => [r.client.id, r.active!]),
  )
  const todayLines: PostItLine[] = today.map((p) => {
    const active = activeByEntity.get(p.entityId)
    return {
      key: p.job.id,
      name: p.name.replace(/ (SAS|S\.A\.S\.?)( - .*)?$/i, ''),
      value: active
        ? `${formatCount(active.done)} / ${formatCount(active.total)}`
        : p.finished
          ? `${formatCount(p.done)} ✓`
          : p.failed
            ? 'no terminó'
            : `${formatCount(p.done)} / ${formatCount(p.total)}`,
      tone: p.finished && !active ? 'ok' : 'go',
      onClick: p.code
        ? () => {
            startNavProgress(`/clientes/${p.code}`)
            router.push(`/clientes/${p.code}`)
          }
        : undefined,
    }
  })

  const filters: { value: ClientFilter; label: string }[] = [
    { value: 'all', label: `Todos (${counts.all})` },
    { value: 'downloading', label: `Descargando (${counts.downloading})` },
    { value: 'failed', label: `Con error (${counts.failed})` },
  ]

  return (
    <section>
      <div className={todayLines.length ? 'ak-chead' : undefined}>
        <div>
          <div className="ak-kick">Clientes</div>
          <h1 className="ak-h1">Tus clientes</h1>
          <p className="ak-lead">
            Un cliente se crea solo la primera vez que subes un listado con su NIT. Los
            que están descargando van arriba. Cada cuadro es un mes.
          </p>
        </div>
        {todayLines.length ? (
          <div className="ak-today">
            <PostIt title="Hoy" lines={todayLines} />
          </div>
        ) : null}
      </div>

      {params.get('aviso') === 'no-encontrado' ? (
        <div className="ak-warn">
          Ese cliente ya no existe en tu cuenta. Aquí está tu lista.
        </div>
      ) : null}

      {isLoading ? (
        <p className="ak-mono" style={{ marginTop: 24, color: 'var(--mute)' }}>
          Cargando clientes…
        </p>
      ) : clients.length === 0 ? (
        <div className="ak-sheet ak-blk" style={{ marginTop: 24 }}>
          <h3 className="ak-h3">Todavía no tienes clientes</h3>
          <p style={{ marginTop: 8, fontSize: 14 }}>
            Sube el listado que exportas de la DIAN y el cliente se crea solo, con el
            NIT que trae el archivo.
          </p>
          <p style={{ marginTop: 14 }}>
            <Link className="ak-cta" href="/descargar-documentos">
              Subir listados
            </Link>
          </p>
        </div>
      ) : (
        <>
          <div className="ak-ctl">
            <input
              type="text"
              className="q"
              placeholder="Buscar por nombre o NIT"
              aria-label="Buscar cliente"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(1)
              }}
            />
            <div className="ak-seg" role="group" aria-label="Filtrar clientes">
              {filters.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  className={filter === f.value ? 'on' : ''}
                  onClick={() => {
                    setFilter(f.value)
                    setPage(1)
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="ak-sp" />
            <label className="ak-mono srt">
              Ordenar
              <select
                aria-label="Ordenar clientes"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as ClientSort)
                  setPage(1)
                }}
              >
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <table className="ak-tbl" style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Cobertura {rangeLabel}</th>
                <th className="ak-hidem">Último listado</th>
                <th className="ak-hidem">Documentos guardados</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--mute)', fontSize: 14 }}>
                    Ningún cliente coincide con la búsqueda o el filtro.
                  </td>
                </tr>
              ) : (
                pageRows.map((r) => <ClientRow key={r.client.id} row={r} />)
              )}
            </tbody>
          </table>

          <div className="ak-pager">
            <span className="ak-mono" data-testid="page-range">
              {visible.length === 0
                ? '0 de 0'
                : `${start + 1}-${start + pageRows.length} de ${visible.length}`}
            </span>
            <span className="ak-sp" />
            <button
              type="button"
              className="ak-ghost"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              Anterior
            </button>
            <span className="ak-mono">
              página {current} de {pages}
            </span>
            <button
              type="button"
              className="ak-ghost"
              disabled={current >= pages}
              onClick={() => setPage(current + 1)}
            >
              Siguiente
            </button>
          </div>
          <CoverageLegend />
        </>
      )}
    </section>
  )
}

export default function ClientesPage() {
  return (
    <Suspense fallback={<p className="ak-mono">Cargando…</p>}>
      <ClientesInner />
    </Suspense>
  )
}
