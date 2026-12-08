'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { CoverageLegend, TestDataChip } from '@/components/ak'
import {
  isRunning,
  useAllJobs,
  useClientByCode,
  useClients,
  useCoverage,
  useJob,
  useRenameClient,
  useUpdateEntityTaxConfig,
} from '@/lib/query'
import {
  MONTHS_LONG,
  MONTHS_SHORT,
  STATUS_LABEL,
  formatDate,
  formatNumber,
  formatShortDate,
  monthIndex,
  monthLongLabel,
  monthYear,
  shortCell,
  statusTitle,
  type CoverageListing,
  type CoverageMonth,
} from '@/lib/ak/coverage'
import { startNavProgress } from '@/components/nav/nav-progress'
import {
  RUNNING_STATUSES,
  describeJob,
  runningJobPercent,
  type ClientProgress,
} from '@/lib/ak/progress'

/** Months inside the date range of a running job are shown as "bajando ahora". */
function withRunning(
  months: CoverageMonth[],
  ranges: Array<{ start?: string; end?: string }>,
): CoverageMonth[] {
  if (ranges.length === 0) return months
  return months.map((m) => {
    const inside = ranges.some(
      (r) =>
        r.start &&
        r.end &&
        m.month >= r.start.slice(0, 7) &&
        m.month <= r.end.slice(0, 7),
    )
    return inside && m.status !== 'completo' ? { ...m, status: 'bajando' as const } : m
  })
}

function MonthDetail({
  month,
  code,
}: {
  month: CoverageMonth
  code: string
}) {
  const name = MONTHS_LONG[monthIndex(month.month)]
  const title = monthLongLabel(month.month)
  const missing = month.expected - month.stored

  let body: React.ReactNode = null
  let action: React.ReactNode = null

  if (month.status === 'completo') {
    body = (
      <>
        <p>
          Los <b>{formatNumber(month.expected)}</b> documentos de {name} que traen tus
          listados están guardados. El último listado que cubre el mes se tomó después
          de cerrarlo.
        </p>
        <p className="ak-fn">
          Completo <b>según tus listados</b>: AutoKufe solo conoce lo que el listado
          trae. Una nota crédito emitida hoy sobre una factura de {name} solo aparece
          si subes un listado nuevo que llegue hasta hoy.
        </p>
      </>
    )
    action = (
      <Link className="ak-ghost" href={`/generar-excel?cliente=${code}&mes=${month.month}`}>
        Excel de {name}
      </Link>
    )
  } else if (month.status === 'parcial') {
    body = (
      <>
        <p>
          <b>
            {formatNumber(month.stored)} de {formatNumber(month.expected)}
          </b>{' '}
          documentos de {name} están guardados. {formatNumber(missing)} no se pudieron
          bajar del portal.
        </p>
        <div className="ak-how">
          Vuelve a subir el listado de {name}: solo se bajan los documentos que faltan,
          los que ya están no se repiten ni se vuelven a cobrar.
        </div>
      </>
    )
    action = (
      <Link className="ak-cta" href={`/descargar-documentos?cliente=${code}`}>
        Subir listado de nuevo
      </Link>
    )
  } else if (month.status === 'nada') {
    body = (
      <>
        <p>
          <b>0 de {formatNumber(month.expected)}</b> documentos de {name} están
          guardados: no se pudo bajar ninguno del portal.
        </p>
        <div className="ak-how">
          Vuelve a subir el listado de {name}: se intenta bajar todo de nuevo, y lo que
          ya quede guardado no se repite ni se vuelve a cobrar.
        </div>
      </>
    )
    action = (
      <Link className="ak-cta" href={`/descargar-documentos?cliente=${code}`}>
        Subir listado de nuevo
      </Link>
    )
  } else if (month.status === 'listado_viejo') {
    body = (
      <>
        <p>
          El último listado que cubre {name} se tomó el{' '}
          <b>{formatDate(month.last_listing_at)}</b>, antes de que cerrara el mes. Los{' '}
          {formatNumber(month.stored)} documentos de ese listado están guardados, pero
          una nota que anule o modifique una factura de {name} después de esa fecha no
          aparece.
        </p>
        <div className="ak-how">
          Actualizar listado: en el portal de la DIAN exporta el listado desde el 1 de{' '}
          {name} hasta hoy y súbelo. Solo se bajan los documentos nuevos; los que ya
          están no se repiten.
        </div>
      </>
    )
    action = (
      <Link className="ak-cta" href={`/descargar-documentos?cliente=${code}`}>
        Actualizar listado
      </Link>
    )
  } else if (month.status === 'bajando') {
    body = <p>Hay una descarga en curso que cubre {name}.</p>
    action = (
      <Link className="ak-ghost" href="/clientes">
        Ver progreso
      </Link>
    )
  } else if (month.status === 'sin_listado') {
    body = (
      <>
        <p>No has subido ningún listado que cubra {name}.</p>
        <div className="ak-how">
          Exporta el listado de {name} en el portal de la DIAN (o de {name} hasta hoy) y
          súbelo.
        </div>
      </>
    )
    action = (
      <Link className="ak-cta" href={`/descargar-documentos?cliente=${code}`}>
        Subir listado
      </Link>
    )
  } else {
    body = (
      <p>
        El mes aún no termina. Lo que subas ahora quedará como “listado viejo” hasta que
        subas uno tomado después del último día de {name}.
      </p>
    )
  }

  return (
    <div className="ak-mdet">
      <div>
        <h3>
          {title} · {STATUS_LABEL[month.status]}
        </h3>
        {body}
        {month.missing_from_newest > 0 ? (
          <p className="ak-fn" style={{ color: 'var(--coral)' }}>
            Faltan {formatNumber(month.missing_from_newest)} que traía el listado
            anterior: el listado más nuevo no los incluye.
          </p>
        ) : null}
      </div>
      <div>{action}</div>
    </div>
  )
}

/**
 * One running job of this client: the title the downloads list shows, and the
 * percent its own page shows (read from the polled job detail). Without a
 * number yet, the phase word stands in for the percent.
 */
function RunningJobLine({ progress }: { progress: ClientProgress }) {
  const { data: detail } = useJob(progress.job.id)
  const pct = detail ? runningJobPercent(detail) : null
  return (
    <div className="b">
      <div className="t">
        <b>
          <Link href={`/trabajos/${progress.job.id}`} style={{ textDecoration: 'none' }}>
            {progress.name}
          </Link>
        </b>
        <span className="ak-run">{pct === null ? progress.phase : `${pct} %`}</span>
      </div>
      <div className="ak-track">
        <i style={{ width: `${pct ?? 0}%` }} />
      </div>
      <div className="s">{progress.job.job_name}.xlsx</div>
    </div>
  )
}

/** Uploads of the same listing: same period and same document count. */
interface ListingGroup {
  key: string
  start_date: string
  end_date: string
  doc_count: number
  uploads: number
  last_listed_at: string
}

const LISTINGS_COLLAPSED = 5

/**
 * Collapses repeated uploads of one listing into a single row, newest upload
 * first. Documents are stored once per doc_id, so re-uploading a listing never
 * adds documents; one row per upload would read as if it did.
 */
function groupListings(listings: CoverageListing[]): ListingGroup[] {
  const groups = new Map<string, ListingGroup>()
  for (const l of listings) {
    const key = `${l.start_date}|${l.end_date}|${l.doc_count}`
    const g = groups.get(key)
    if (!g) {
      groups.set(key, {
        key,
        start_date: l.start_date,
        end_date: l.end_date,
        doc_count: l.doc_count,
        uploads: 1,
        last_listed_at: l.listed_at,
      })
    } else {
      g.uploads += 1
      if (l.listed_at > g.last_listed_at) g.last_listed_at = l.listed_at
    }
  }
  return [...groups.values()].sort((a, b) => b.last_listed_at.localeCompare(a.last_listed_at))
}

function ListingsTable({ listings }: { listings: CoverageListing[] }) {
  const [showAll, setShowAll] = useState(false)
  const groups = useMemo(() => groupListings(listings), [listings])
  const visible = showAll ? groups : groups.slice(0, LISTINGS_COLLAPSED)
  const repeated = groups.some((g) => g.uploads > 1)

  return (
    <div className="ak-lst">
      <h2 className="ak-h2">Listados subidos</h2>
      <table className="ak-tbl">
        <thead>
          <tr>
            <th>Último subido</th>
            <th>Cubre</th>
            <th>Docs</th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr>
              <td colSpan={3} style={{ color: 'var(--mute)', fontSize: 14 }}>
                Aún no has subido listados de este cliente.
              </td>
            </tr>
          ) : (
            visible.map((g) => (
              <tr key={g.key}>
                <td className="ak-mono" style={{ fontSize: 13 }}>
                  {formatShortDate(g.last_listed_at)}
                  {g.uploads > 1 ? <span className="ak-lst-n"> · {g.uploads} veces</span> : null}
                </td>
                <td style={{ fontSize: 14 }}>
                  {formatShortDate(g.start_date)} – {formatShortDate(g.end_date)}
                </td>
                <td className="ak-mono" style={{ fontSize: 13 }}>
                  {formatNumber(g.doc_count)}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {groups.length > LISTINGS_COLLAPSED ? (
        <button className="ak-link ak-lst-more" type="button" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Ver menos' : `Ver todos (${groups.length})`}
        </button>
      ) : null}
      {repeated ? (
        <p className="ak-fn">
          Subir el mismo listado otra vez no duplica nada: cada documento se guarda una
          sola vez.
        </p>
      ) : null}
    </div>
  )
}

function TaxConfig({ entityId }: { entityId: string }) {
  const { clients } = useClients()
  const client = clients.find((c) => c.id === entityId)
  const mutation = useUpdateEntityTaxConfig()
  const [form, setForm] = useState({
    ciiu: '',
    contributor_type: '' as '' | 'ordinario' | 'gran_contribuyente' | 'regimen_simple',
    is_iva_responsible: false,
    is_withholding_agent: false,
    is_self_withholder: false,
  })
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!client) return
    setForm({
      ciiu: client.ciiu || '',
      contributor_type: client.contributor_type || '',
      is_iva_responsible: client.is_iva_responsible === true,
      is_withholding_agent: client.is_withholding_agent === true,
      is_self_withholder: client.is_self_withholder === true,
    })
    setDirty(false)
  }, [client])

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((p) => ({ ...p, [k]: v }))
    setDirty(true)
  }

  return (
    <details className="ak-det ak-sheet ak-blk" style={{ marginTop: 34 }}>
      <summary>
        Datos tributarios <small>CIIU y tipo de contribuyente · afectan el Excel</small>
      </summary>
      <div className="ak-opt">
        <label htmlFor="ciiu">CIIU</label>
        <input
          id="ciiu"
          type="text"
          value={form.ciiu}
          placeholder="Ej. 5511"
          onChange={(e) => set('ciiu', e.target.value)}
          style={{ maxWidth: 160 }}
        />
        <label htmlFor="ctype">Contribuyente</label>
        <select
          id="ctype"
          value={form.contributor_type}
          onChange={(e) =>
            set('contributor_type', e.target.value as typeof form.contributor_type)
          }
        >
          <option value="">Sin definir</option>
          <option value="ordinario">Ordinario</option>
          <option value="gran_contribuyente">Gran contribuyente</option>
          <option value="regimen_simple">Régimen simple</option>
        </select>
        <label>Marcas</label>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 14 }}>
          {(
            [
              ['is_iva_responsible', 'Responsable de IVA'],
              ['is_withholding_agent', 'Agente retenedor'],
              ['is_self_withholder', 'Autorretenedor'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={form[key]}
                onChange={(e) => set(key, e.target.checked)}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div className="ak-foot">
        <button
          className="ak-cta"
          type="button"
          disabled={!dirty || mutation.isPending}
          onClick={async () => {
            try {
              await mutation.mutateAsync({
                entityId,
                config: {
                  ciiu: form.ciiu || null,
                  contributor_type: form.contributor_type || undefined,
                  is_iva_responsible: form.is_iva_responsible,
                  is_withholding_agent: form.is_withholding_agent,
                  is_self_withholder: form.is_self_withholder,
                },
              })
              toast.success('Datos tributarios actualizados')
              setDirty(false)
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'No se pudo guardar')
            }
          }}
        >
          {mutation.isPending ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </details>
  )
}

export default function ClientePage() {
  const params = useParams()
  const router = useRouter()
  const code = params.code as string
  const { client, isLoading: loadingClient } = useClientByCode(code)
  const { clients } = useClients()
  const { data: coverage, isLoading: loadingCoverage } = useCoverage(code, true, { priority: true })
  const { data: jobsData } = useAllJobs()
  const rename = useRenameClient()

  const [selected, setSelected] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [newName, setNewName] = useState('')

  const clientJobs = useMemo(
    () => (jobsData?.jobs || []).filter((j) => j.entity_id === client?.id),
    [jobsData, client],
  )
  const runningJobs = clientJobs
    .filter((j) => isRunning(j.status))
    .map((j) => describeJob(j, clients))
  const runningRanges = clientJobs
    .filter((j) => RUNNING_STATUSES.includes(j.status))
    .map((j) => ({ start: j.start_date, end: j.end_date }))

  const months = useMemo(
    () => withRunning(coverage?.months || [], runningRanges),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coverage, JSON.stringify(runningRanges)],
  )

  const byYear = useMemo(() => {
    const map = new Map<number, CoverageMonth[]>()
    for (const m of months) {
      const y = monthYear(m.month)
      if (!map.has(y)) map.set(y, [])
      map.get(y)!.push(m)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  }, [months])

  useEffect(() => {
    if (!selected && months.length) {
      const attention = months.find(
        (m) =>
          m.status === 'listado_viejo' || m.status === 'parcial' || m.status === 'nada',
      )
      setSelected((attention || months[months.length - 1]).month)
    }
  }, [months, selected])

  if (loadingClient) {
    return (
      <p className="ak-mono" style={{ color: 'var(--mute)' }}>
        Cargando cliente…
      </p>
    )
  }

  if (!client) {
    return (
      <section>
        <div className="ak-crumb">
          <Link href="/clientes">Clientes</Link>
        </div>
        <h1 className="ak-h1">Cliente no encontrado</h1>
        <p className="ak-lead">
          No hay ningún cliente con el código <b>{code}</b> en tu cuenta.
        </p>
      </section>
    )
  }

  const stored = months.reduce((a, m) => a + m.stored, 0)
  const closedComplete = months.filter((m) => m.status === 'completo').length
  const closedMonths = months.filter((m) => m.status !== 'mes_abierto').length
  const selectedMonth = months.find((m) => m.month === selected) || null

  return (
    <section>
      <div className="ak-crumb">
        <Link href="/clientes">Clientes</Link> / {client.display_name}
      </div>
      <div className="ak-chead">
        <div>
          {renaming ? (
            <div className="ak-row" style={{ marginTop: 6 }}>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                style={{ minWidth: 320 }}
              />
              <button
                className="ak-cta"
                type="button"
                disabled={rename.isPending || newName.trim().length < 1}
                onClick={async () => {
                  try {
                    await rename.mutateAsync({ ref: code, name: newName.trim() })
                    toast.success('Nombre actualizado')
                    setRenaming(false)
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'No se pudo renombrar')
                  }
                }}
              >
                Guardar
              </button>
              <button className="ak-ghost" type="button" onClick={() => setRenaming(false)}>
                Cancelar
              </button>
            </div>
          ) : (
            <h1 className="ak-h1">
              {client.display_name}{' '}
              {client.is_pseudo ? <TestDataChip /> : null}{' '}
              <button
                className="ak-link"
                type="button"
                style={{ fontSize: 13, marginLeft: 8, verticalAlign: 'middle' }}
                onClick={() => {
                  setNewName(client.display_name)
                  setRenaming(true)
                }}
              >
                renombrar
              </button>
            </h1>
          )}
          <div className="ak-facts">
            <span>
              <b>{formatNumber(stored)}</b>documentos guardados
            </span>
            <span>
              <b>
                {closedComplete} de {closedMonths}
              </b>
              meses cerrados completos
            </span>
            <span>
              <b>{formatDate(coverage?.listings?.[0]?.listed_at)}</b>último listado
            </span>
            <span>
              <b>NIT ****{client.identifier_suffix}</b>
              {client.type_code === 'natural' ? 'Persona natural' : 'Persona jurídica'}
            </span>
          </div>
        </div>
        <div className="ak-row">
          <Link className="ak-ghost" href={`/generar-excel?cliente=${code}`}>
            Generar Excel
          </Link>
          <Link className="ak-cta" href={`/descargar-documentos?cliente=${code}`}>
            Descargar documentos
          </Link>
        </div>
      </div>

      {runningJobs.length > 0 ? (
        <div style={{ marginTop: 28 }}>
          <h2 className="ak-h2">En curso ahora</h2>
          <div className="ak-bars" style={{ marginTop: 6 }}>
            {runningJobs.map((p) => (
              <RunningJobLine key={p.job.id} progress={p} />
            ))}
          </div>
        </div>
      ) : null}

      <div className="ak-sheet ak-cal">
        <div className="ak-row">
          <h2 className="ak-h2">¿Qué meses están completos?</h2>
          <span className="ak-sp" />
          <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
            Toca un mes para ver el detalle
          </span>
        </div>

        {loadingCoverage ? (
          <p className="ak-mono" style={{ marginTop: 14, color: 'var(--mute)' }}>
            Leyendo la cobertura…
          </p>
        ) : months.length === 0 ? (
          <p style={{ marginTop: 14, fontSize: 14 }}>
            Todavía no hay listados de este cliente, así que no hay cobertura que medir.
          </p>
        ) : (
          <>
            <div className="ak-yr ak-yr-head">
              <span />
              {MONTHS_SHORT.map((m) => (
                <span className="hd" key={m}>
                  {m}
                </span>
              ))}
            </div>
            {byYear.map(([year, list]) => {
              const slots: Array<CoverageMonth | null> = Array.from({ length: 12 }, () => null)
              for (const m of list) slots[monthIndex(m.month)] = m
              return (
                <div className="ak-yr" key={year}>
                  <span className="y">{year}</span>
                  {slots.map((m, i) =>
                    m ? (
                      <button
                        key={i}
                        type="button"
                        className={`m c-${m.status}${m.month === selected ? ' sel' : ''}`}
                        title={statusTitle(m)}
                        onClick={() => setSelected(m.month)}
                      >
                        <b>{MONTHS_SHORT[i]}</b>
                        <span>{shortCell(m)}</span>
                      </button>
                    ) : (
                      <span key={i} />
                    ),
                  )}
                </div>
              )
            })}
            <CoverageLegend />
            {selectedMonth ? <MonthDetail month={selectedMonth} code={code} /> : null}
          </>
        )}
      </div>

      <TaxConfig entityId={client.id} />

      <ListingsTable listings={coverage?.listings || []} />

      <p style={{ marginTop: 30 }}>
        <button className="ak-link" type="button" onClick={() => { startNavProgress('/clientes'); router.push('/clientes') }}>
          ← Volver a clientes
        </button>
      </p>

    </section>
  )
}
