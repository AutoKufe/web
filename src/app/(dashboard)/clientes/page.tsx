'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CoverageLegend, CoverageStrip, TestDataChip } from '@/components/ak'
import { useClients, useCoverage, type Client } from '@/lib/query'
import {
  formatDate,
  formatNumber,
  last12Months,
  stripRangeLabel,
} from '@/lib/ak/coverage'

function ClientRow({ client }: { client: Client }) {
  const router = useRouter()
  const { data: coverage, isLoading } = useCoverage(client.code || undefined)
  const months = last12Months(coverage?.months || [])
  const stored = (coverage?.months || []).reduce((a, m) => a + m.stored, 0)
  const lastListing = coverage?.listings?.[0]?.listed_at || null
  const href = client.code ? `/clientes/${client.code}` : null

  return (
    <tr
      className={href ? 'click' : undefined}
      onClick={href ? () => router.push(href) : undefined}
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
      </td>
      <td className="ak-hidem ak-mono" style={{ fontSize: 13 }}>
        {formatDate(lastListing)}
      </td>
      <td className="ak-hidem ak-mono" style={{ fontSize: 13 }}>
        {formatNumber(stored)}
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        {href ? (
          <Link className="ak-link" href={href}>
            Abrir
          </Link>
        ) : null}
      </td>
    </tr>
  )
}

function ClientesInner() {
  const { clients, isLoading } = useClients()
  const params = useSearchParams()
  const rangeLabel = stripRangeLabel(last12Months([]))

  return (
    <section>
      <div className="ak-kick">Clientes</div>
      <div className="ak-row" style={{ alignItems: 'end' }}>
        <h1 className="ak-h1">Tus clientes</h1>
        <span className="ak-sp" />
        <Link className="ak-cta" href="/descargar-documentos">
          Subir listados
        </Link>
      </div>
      <p className="ak-lead">
        Un cliente se crea solo la primera vez que subes un listado con su NIT. Cada
        cuadro es un mes.
      </p>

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
          <table className="ak-tbl" style={{ marginTop: 20 }}>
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
              {clients.map((c) => (
                <ClientRow key={c.id} client={c} />
              ))}
            </tbody>
          </table>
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
