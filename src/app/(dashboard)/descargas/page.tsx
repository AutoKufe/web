'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PostIt, type PostItLine } from '@/components/ak'
import { SpreadsheetWindow } from '@/components/ak/spreadsheet-window'
import { useAllJobs, useClients } from '@/lib/query'
import { formatDate } from '@/lib/ak/coverage'
import { JOBS_LABEL } from '@/lib/ak/labels'
import { describeJob, formatCount, todaysProgress } from '@/lib/ak/progress'

export default function DescargasPage() {
  const router = useRouter()
  const { clients } = useClients()
  const { data, isLoading } = useAllJobs()
  const [openJob, setOpenJob] = useState<{ id: string; name: string } | null>(null)

  const jobs = data?.jobs || []
  const today = todaysProgress(jobs, clients)

  // One line per client (the prototype's shape): the client's newest job,
  // with the ones still running on top.
  const byClient = new Map<string, (typeof jobs)[number]>()
  for (const job of jobs) {
    const key = job.entity_id || job.id
    const current = byClient.get(key)
    if (!current || current.created_at < job.created_at) byClient.set(key, job)
  }
  // Running first, then the ones that finished, and only then the ones that
  // did not: a failed job is a line that says what to do, not a red wall.
  const rank = (p: ReturnType<typeof describeJob>) =>
    p.failed ? 2 : p.finished ? 1 : 0
  const recent = [...byClient.values()]
    .map((j) => describeJob(j, clients))
    .sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b)
      return a.job.created_at < b.job.created_at ? 1 : -1
    })

  const lines: PostItLine[] = today.map((p) => ({
    key: p.job.id,
    name: p.name.replace(/ (SAS|S\.A\.S\.?)( - .*)?$/i, ''),
    value: p.finished
      ? `${formatCount(p.done)} ✓`
      : p.failed
        ? 'no terminó'
        : `${formatCount(p.done)} / ${formatCount(p.total)}`,
    tone: p.finished ? 'ok' : 'go',
  }))

  return (
    <section>
      <div className="ak-kick">{JOBS_LABEL}</div>
      <h1 className="ak-h1">Una línea por cliente</h1>

      <div className="ak-prog">
        <PostIt
          title="Hoy"
          lines={lines}
          emptyText={isLoading ? 'cargando…' : 'Hoy no hay descargas.'}
        />
        <div className="ak-bars">
          {recent.length === 0 ? (
            <p className="ak-mono" style={{ color: 'var(--mute)' }}>
              {isLoading ? 'Cargando…' : 'Todavía no hay descargas.'}
            </p>
          ) : (
            recent.map((p) => (
              <div className="b" key={p.job.id}>
                <div className="t">
                  <b>
                    <Link href={`/trabajos/${p.job.id}`} style={{ textDecoration: 'none' }}>
                      {p.name}
                    </Link>
                  </b>
                  <span
                    className={p.finished ? 'ak-done' : p.failed ? 'ak-att' : 'ak-run'}
                  >
                    {p.finished ? 'listo' : p.failed ? 'no terminó' : `${p.percent} %`}
                  </span>
                </div>
                <div className="ak-track">
                  <i
                    className={p.finished ? 'd' : undefined}
                    style={{ width: `${p.percent}%` }}
                  />
                </div>
                <div className="s">
                  {p.job.job_name}.xlsx · {p.phase} · {formatCount(p.done)}
                  {p.total ? ` de ${formatCount(p.total)}` : ''} documentos ·{' '}
                  {formatDate(p.job.completed_at || p.job.created_at)}
                  {p.finished ? (
                    <>
                      {' · '}
                      <button
                        className="ak-link"
                        type="button"
                        onClick={() =>
                          setOpenJob({ id: p.job.id, name: `${p.job.job_name}.xlsx` })
                        }
                      >
                        Abrir Excel
                      </button>
                    </>
                  ) : null}
                  {p.failed ? (
                    <>
                      {' · '}
                      <Link
                        className="ak-link"
                        href={`/descargar-documentos?cliente=${p.code ?? ''}`}
                      >
                        vuelve a subir el listado
                      </Link>
                    </>
                  ) : null}
                  {p.code ? (
                    <>
                      {' · '}
                      <Link href={`/clientes/${p.code}`}>ver cliente</Link>
                    </>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <p style={{ marginTop: 30 }}>
        <button
          className="ak-link"
          type="button"
          onClick={() => router.push('/descargar-documentos')}
        >
          Subir más listados
        </button>
      </p>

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
