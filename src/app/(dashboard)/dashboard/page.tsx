'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PostIt, type PostItLine } from '@/components/ak'
import { SpreadsheetWindow } from '@/components/ak/spreadsheet-window'
import { useAllJobs, useClients, useCoverage, type Client } from '@/lib/query'
import {
  MONTHS_LONG,
  formatDate,
  formatNumber,
  monthIndex,
  monthLongLabel,
} from '@/lib/ak/coverage'
import { describeJob, formatCount, todaysProgress } from '@/lib/ak/progress'

/**
 * One line of "Necesita tu atención" per client: the month that most needs a
 * new listing, read from the coverage endpoint.
 */
function ClientAttention({ client }: { client: Client }) {
  const { data: coverage } = useCoverage(client.code || undefined)
  const months = coverage?.months || []
  const listings = coverage?.listings || []
  if (!client.code || client.is_pseudo || !coverage) return null

  if (listings.length === 0) {
    return (
      <div className="it">
        <i className="m" />
        <div>
          <b>{client.display_name}</b>
          <p>Todavía no has subido ningún listado de este cliente.</p>
        </div>
        <Link className="ak-link" href={`/descargar-documentos?cliente=${client.code}`}>
          Subir listado
        </Link>
      </div>
    )
  }
  if (months.length === 0) return null

  const partial = months.find((m) => m.status === 'parcial')
  const old = months.find((m) => m.status === 'listado_viejo')
  const noneMonths = months.filter((m) => m.status === 'sin_listado')

  let text: string | null = null
  let tone: 'coral' | 'mango' = 'coral'
  let label = 'Ver cliente'
  let month: string | null = null

  if (partial) {
    month = partial.month
    text = `${monthLongLabel(partial.month)} parcial: ${formatNumber(partial.stored)} de ${formatNumber(
      partial.expected,
    )} documentos guardados.`
    label = `Ver ${MONTHS_LONG[monthIndex(partial.month)]}`
  } else if (old) {
    month = old.month
    text = `${monthLongLabel(old.month)}: el listado se tomó el ${formatDate(
      old.last_listing_at,
    )}, antes de cerrar el mes. Pueden faltar notas de los últimos días.`
    label = 'Actualizar listado'
  } else if (noneMonths.length > 0) {
    month = noneMonths[0].month
    tone = 'mango'
    const names = noneMonths.map((m) => MONTHS_LONG[monthIndex(m.month)])
    text =
      names.length === 1
        ? `${monthLongLabel(noneMonths[0].month)} sin listado.`
        : `${names[0]} a ${names[names.length - 1]} sin listado.`
  }

  if (!text) return null

  return (
    <div className="it">
      <i className={tone === 'mango' ? 'm' : undefined} />
      <div>
        <b>{client.display_name}</b>
        <p>{text}</p>
      </div>
      <Link
        className="ak-link"
        href={`/clientes/${client.code}${month ? `#${month}` : ''}`}
      >
        {label}
      </Link>
    </div>
  )
}

export default function InicioPage() {
  const router = useRouter()
  const { clients } = useClients()
  const { data: jobsData, isLoading } = useAllJobs()
  const [openJob, setOpenJob] = useState<{ id: string; name: string } | null>(null)

  const jobs = jobsData?.jobs || []
  const progress = todaysProgress(jobs, clients)
  const excels = jobs.filter((j) => j.status === 'completed').slice(0, 8)

  const lines: PostItLine[] = progress.map((p) => ({
    key: p.job.id,
    name: p.name.replace(/ (SAS|S\.A\.S\.?)( - .*)?$/i, ''),
    value: p.finished
      ? `${formatCount(p.done)} ✓`
      : p.failed
        ? 'no terminó'
        : `${formatCount(p.done)} / ${formatCount(p.total)}`,
    tone: p.finished ? 'ok' : p.failed ? 'go' : 'go',
    onClick: () => router.push('/descargas'),
  }))

  const today = new Date().toLocaleDateString('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <section>
      <div className="ak-kick">Inicio · {today}</div>
      <h1 className="ak-h1">Así van tus clientes</h1>

      <div className="ak-home">
        <div>
          <PostIt
            title="Descargas de hoy"
            lines={lines}
            emptyText={isLoading ? 'cargando…' : 'Hoy no hay descargas.'}
            footer={
              lines.length ? (
                <button
                  className="more"
                  type="button"
                  onClick={() => router.push('/descargas')}
                >
                  ver detalle de cada uno
                </button>
              ) : null
            }
          />
        </div>
        <div>
          <div className="ak-row">
            <h2 className="ak-h2">Necesita tu atención</h2>
            <span className="ak-sp" />
            <span className="ak-mono" style={{ fontSize: 12, color: 'var(--mute)' }}>
              según la cobertura por mes de cada cliente
            </span>
          </div>
          <div className="ak-attn" style={{ marginTop: 12 }}>
            {clients.length === 0 ? (
              <p style={{ padding: '14px 0', fontSize: 14, color: 'var(--mute)' }}>
                Todavía no tienes clientes. Sube un listado y se crean solos.
              </p>
            ) : (
              <>
                {clients.map((c) => (
                  <ClientAttention key={c.id} client={c} />
                ))}
                <p
                  className="ak-attn-empty"
                  style={{ padding: '14px 0', fontSize: 14, color: 'var(--mute)' }}
                >
                  Nada pendiente: todos los meses cerrados están completos según tus
                  listados.
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="ak-drop">
        <div>
          <h2>Subir listados de la DIAN</h2>
          <p>
            Arrastra uno o varios Excel de listado (de uno o de varios clientes). Cada
            archivo se asigna a su cliente por el NIT que trae adentro; las fechas salen
            del archivo. Lo que ya está guardado no se vuelve a bajar.
          </p>
        </div>
        <Link className="ak-cta" href="/descargar-documentos">
          Subir listados
        </Link>
      </div>

      <div style={{ marginTop: 40 }}>
        <div className="ak-row">
          <h2 className="ak-h2">Excel generados</h2>
          <span className="ak-sp" />
          <Link className="ak-link" href="/clientes">
            Generar uno nuevo desde un cliente
          </Link>
        </div>
        <table className="ak-tbl">
          <thead>
            <tr>
              <th>Archivo</th>
              <th>Cliente</th>
              <th className="ak-hidem">Contenido</th>
              <th>Fecha</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {excels.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ color: 'var(--mute)', fontSize: 14 }}>
                  Todavía no hay Excel generados.
                </td>
              </tr>
            ) : (
              excels.map((j) => {
                const d = describeJob(j, clients)
                const cats = Array.isArray(j.document_categories)
                  ? j.document_categories.join(', ')
                  : j.document_categories || 'todo'
                return (
                  <tr key={j.id}>
                    <td className="ak-mono" style={{ fontSize: 13 }}>
                      {j.job_name}.xlsx
                    </td>
                    <td>
                      {d.code ? (
                        <Link href={`/clientes/${d.code}`}>{d.name}</Link>
                      ) : (
                        d.name
                      )}
                    </td>
                    <td className="ak-hidem" style={{ fontSize: 13, color: '#3d4b45' }}>
                      {formatNumber(d.done)} documentos · {cats}
                    </td>
                    <td className="ak-mono" style={{ fontSize: 13 }}>
                      {formatDate(j.completed_at || j.created_at)}
                    </td>
                    <td>
                      <button
                        className="ak-link"
                        type="button"
                        onClick={() => setOpenJob({ id: j.id, name: `${j.job_name}.xlsx` })}
                      >
                        Abrir
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {openJob ? (
        <SpreadsheetWindow
          jobId={openJob.id}
          fileName={openJob.name}
          startBig
          onClose={() => setOpenJob(null)}
        />
      ) : null}
    </section>
  )
}
