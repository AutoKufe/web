'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  CoverageLegend,
  CoverageStrip,
  PostIt,
  TestDataChip,
  type PostItLine,
} from '@/components/ak'
import { useAllJobs, useClients, useCoverage, type ClientJob } from '@/lib/query'
import {
  earliestListingYear,
  formatNumber,
  formatShortDate,
  yearMonths,
  type Coverage,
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

/**
 * Quick actions of one client row. Lives inside the clickable row, so every
 * event it handles stops there and never opens the client page.
 */
function RowMenu({ code, name }: { code: string; name: string }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLAnchorElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    items.current[0]?.focus()
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = items.current.filter(Boolean) as HTMLAnchorElement[]
    const i = list.indexOf(document.activeElement as HTMLAnchorElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      list[(i + 1) % list.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      list[(i - 1 + list.length) % list.length]?.focus()
    } else if (e.key === 'Tab' && ((e.shiftKey && i === 0) || (!e.shiftKey && i === list.length - 1))) {
      setOpen(false)
    }
  }

  const actions = [
    { label: 'Generar Excel', href: `/generar-excel?cliente=${code}` },
    { label: 'Descargar documentos', href: `/descargar-documentos?cliente=${code}` },
  ]

  return (
    <div
      ref={wrap}
      className="ak-rowmenu"
      onClick={(e) => e.stopPropagation()}
      onAuxClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        ref={button}
        type="button"
        className="ak-rowmenu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Acciones de ${name}`}
        title="Acciones"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          } else if (e.key === 'Escape' && open) {
            close(true)
          }
        }}
      >
        …
      </button>
      {open ? (
        <div className="ak-rowmenu-list" role="menu" aria-label={`Acciones de ${name}`} onKeyDown={onMenuKey}>
          {actions.map((a, i) => (
            <Link
              key={a.href}
              ref={(el) => {
                items.current[i] = el
              }}
              href={a.href}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              {a.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** True when the event started on a control of its own inside the row. */
function fromInnerControl(e: React.SyntheticEvent): boolean {
  const target = e.target as HTMLElement
  const control = target.closest('a, button, input, select, [role="menu"]')
  return !!control && control !== e.currentTarget && e.currentTarget.contains(control)
}

function ClientRow({ row, year }: { row: ClientListRow; year: number }) {
  const { client } = row
  const router = useRouter()
  const { data: coverage, isLoading } = useCoverage(client.code || undefined)
  const months = yearMonths(coverage?.months || [], year)
  const stored = (coverage?.months || []).reduce((a, m) => a + m.stored, 0)
  const lastListing = coverage?.listings?.[0]?.listed_at || null
  const href = client.code ? `/clientes/${client.code}` : null
  const now = new Date()
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

  // The whole row is the link to the client: plain click navigates,
  // Ctrl/Cmd/middle click opens a new tab, Enter opens it from the keyboard.
  const open = (newTab: boolean) => {
    if (!href) return
    if (newTab) window.open(href, '_blank', 'noopener')
    else {
      startNavProgress(href)
      router.push(href)
    }
  }

  return (
    <tr
      className={href ? 'click' : undefined}
      tabIndex={href ? 0 : undefined}
      aria-label={href ? `Abrir ${client.display_name}` : undefined}
      onClick={
        href
          ? (e) => {
              if (fromInnerControl(e)) return
              open(e.ctrlKey || e.metaKey)
            }
          : undefined
      }
      // Middle press would start Chrome's autoscroll, which swallows auxclick.
      onMouseDown={
        href
          ? (e) => {
              if (e.button === 1 && !fromInnerControl(e)) e.preventDefault()
            }
          : undefined
      }
      onAuxClick={
        href
          ? (e) => {
              if (e.button !== 1 || fromInnerControl(e)) return
              open(true)
            }
          : undefined
      }
      onKeyDown={
        href
          ? (e) => {
              if (e.target !== e.currentTarget || e.key !== 'Enter') return
              e.preventDefault()
              open(e.ctrlKey || e.metaKey)
            }
          : undefined
      }
      onMouseEnter={href ? () => router.prefetch(href) : undefined}
      data-client={client.display_name}
      data-state={row.active ? 'downloading' : row.failed ? 'failed' : 'idle'}
    >
      <td className="cl">
        {href ? (
          <Link className="nm" href={href} tabIndex={-1}>
            {client.display_name}
          </Link>
        ) : (
          <span className="nm">{client.display_name}</span>
        )}{' '}
        {client.is_pseudo ? <TestDataChip /> : null}
        <span className="sub">
          {client.type_code === 'natural' ? 'Persona natural' : 'Persona jurídica'} · NIT
          ****{client.identifier_suffix}
        </span>
      </td>
      <td>
        {row.active ? <DownloadProgress row={row} /> : null}
        {client.code && isLoading ? (
          <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
            leyendo cobertura…
          </span>
        ) : (
          <CoverageStrip months={months} dimOutside={(m) => m.month > currentKey} />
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
      <td className="ak-hidem ak-mono" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
        {formatShortDate(lastListing)}
      </td>
      <td className="ak-hidem ak-mono" style={{ fontSize: 13 }}>
        {formatNumber(stored)}
      </td>
      <td className="act">
        {client.code ? <RowMenu code={client.code} name={client.display_name} /> : null}
      </td>
    </tr>
  )
}

/**
 * Earliest year with any listing, across the coverage already loaded and the
 * date ranges of the recent jobs (every job comes from an uploaded listing).
 * Grows as more clients' coverage loads; null while nothing is known.
 */
function useEarliestListingYear(jobs: ClientJob[]): number | null {
  const queryClient = useQueryClient()
  const [fromCoverage, setFromCoverage] = useState<number | null>(null)

  useEffect(() => {
    const compute = () => {
      let year: number | null = null
      for (const [, data] of queryClient.getQueriesData<Coverage>({ queryKey: ['coverage'] })) {
        const y = earliestListingYear(data)
        if (y !== null && (year === null || y < year)) year = y
      }
      setFromCoverage(year)
    }
    compute()
    return queryClient.getQueryCache().subscribe(compute)
  }, [queryClient])

  return useMemo(() => {
    let year = fromCoverage
    for (const j of jobs) {
      const y = j.start_date ? parseInt(j.start_date.slice(0, 4), 10) : NaN
      if (Number.isFinite(y) && (year === null || y < year)) year = y
    }
    return year
  }, [fromCoverage, jobs])
}

function ClientesInner() {
  const router = useRouter()
  const { clients, isLoading } = useClients()
  const { data: jobsData } = useAllJobs()
  const params = useSearchParams()
  const jobs = useMemo(() => jobsData?.jobs || [], [jobsData])

  // One year for the whole table, kept in the URL so a reload keeps it.
  const currentYear = new Date().getFullYear()
  const earliestYear = useEarliestListingYear(jobs)
  const askedYear = parseInt(params.get('anio') || '', 10)
  const year = Number.isFinite(askedYear) ? Math.min(askedYear, currentYear) : currentYear
  const setYear = (y: number) => {
    const next = new URLSearchParams(params.toString())
    if (y === currentYear) next.delete('anio')
    else next.set('anio', String(y))
    const qs = next.toString()
    router.replace(qs ? `/clientes?${qs}` : '/clientes', { scroll: false })
  }

  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ClientSort>('name_asc')
  const [filter, setFilter] = useState<ClientFilter>('all')
  const [page, setPage] = useState(1)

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
  // Each line is a sentence. A finished download carries no number: the job's
  // own count is the size of that job's report, which the client page never
  // shows, so it could not be checked there.
  const docs = (done: number, total: number) =>
    `${formatCount(done)}${total ? ` de ${formatCount(total)}` : ''} documentos`
  const todayLines: PostItLine[] = today.map((p) => {
    const active = activeByEntity.get(p.entityId)
    const name = p.name.replace(/ (SAS|S\.A\.S\.?)( - .*)?$/i, '')
    const text = active
      ? active.count === 0
        ? `En espera: ${name}`
        : `Descargando: ${name}, ${docs(active.done, active.total)}`
      : p.finished
        ? `Bajado hoy: ${name}`
        : p.failed
          ? `No terminó: ${name}`
          : `Descargando: ${name}, ${docs(p.done, p.total)}`
    return {
      key: p.job.id,
      name: text,
      value: '',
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
          <h3 className="ak-h3">Empieza con el listado de un cliente</h3>
          <p style={{ marginTop: 8, fontSize: 14 }}>
            El listado es el Excel que te deja descargar la DIAN con todos los documentos
            electrónicos de un cliente (facturas y demás). AutoKufe lo lee, baja los
            documentos que trae y te devuelve tu Excel listo.
          </p>
          <ol style={{ marginTop: 14, paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>
            <li>
              <b>Descarga el listado en la DIAN.</b> Entra al portal de facturación
              electrónica con el acceso de tu cliente, abre los documentos recibidos o
              emitidos, elige las fechas y exporta a Excel.
            </li>
            <li>
              <b>Súbelo aquí.</b> El cliente se crea solo con el NIT que trae el archivo.
            </li>
            <li>
              <b>Recibe tu Excel.</b> Cuando termine la descarga lo ves en este cliente, mes
              por mes.
            </li>
          </ol>
          <p style={{ marginTop: 14 }}>
            <Link className="ak-cta" href="/descargar-documentos">
              Subir listado de la DIAN (Excel)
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

          <table className="ak-tbl ak-clients" style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>
                  <span className="ak-covhead">
                    Cobertura
                    {earliestYear !== null ? (
                      <>
                        <button
                          type="button"
                          aria-label="Año anterior"
                          disabled={year <= Math.min(earliestYear, currentYear)}
                          onClick={() => setYear(year - 1)}
                        >
                          ‹
                        </button>
                        <span data-testid="cov-year">{year}</span>
                        <button
                          type="button"
                          aria-label="Año siguiente"
                          disabled={year >= currentYear}
                          onClick={() => setYear(year + 1)}
                        >
                          ›
                        </button>
                      </>
                    ) : (
                      <span data-testid="cov-year">{year}</span>
                    )}
                  </span>
                </th>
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
                pageRows.map((r) => <ClientRow key={r.client.id} row={r} year={year} />)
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
