'use client'

import { Suspense, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import {
  useClientByCode,
  useCreateJob,
  useRenameClient,
  useUploadListingExcel,
  type ListingUploadResult,
} from '@/lib/query'
import { formatDate, formatNumber } from '@/lib/ak/coverage'

type Category = 'ingresos' | 'egresos' | 'nominas'

interface UploadedFile {
  name: string
  result: ListingUploadResult
}

/** Files are grouped per client: several files of one NIT become one job. */
interface Group {
  entityId: string
  entityCode?: string
  entityName: string
  created: boolean
  files: UploadedFile[]
  fileIds: string[]
  distinct: number
  stored: number | null
  toDownload: number | null
  startDate: string
  endDate: string
  suffix: string | null
}

function groupByClient(files: UploadedFile[]): Group[] {
  const map = new Map<string, Group>()
  for (const f of files) {
    const id = f.result.entity?.id || f.result.entity_code || f.name
    const existing = map.get(id)
    const start = f.result.date_range?.start_date || ''
    const end = f.result.date_range?.end_date || ''
    if (!existing) {
      map.set(id, {
        entityId: f.result.entity?.id || '',
        entityCode: f.result.entity_code,
        entityName:
          f.result.entity_name || f.result.entity?.display_name || 'Cliente sin nombre',
        created: !!f.result.entity_created,
        files: [f],
        fileIds: [f.result.file_id],
        distinct: f.result.distinct_doc_count ?? f.result.row_count ?? 0,
        stored: f.result.already_stored ?? null,
        toDownload: f.result.to_download ?? null,
        startDate: start,
        endDate: end,
        suffix: f.result.entity?.identifier_suffix ?? null,
      })
    } else {
      existing.files.push(f)
      existing.fileIds.push(f.result.file_id)
      existing.distinct += f.result.distinct_doc_count ?? f.result.row_count ?? 0
      if (f.result.already_stored != null && existing.stored != null) {
        existing.stored += f.result.already_stored
      }
      if (f.result.to_download != null && existing.toDownload != null) {
        existing.toDownload += f.result.to_download
      }
      if (start && (!existing.startDate || start < existing.startDate)) {
        existing.startDate = start
      }
      if (end && end > existing.endDate) existing.endDate = end
      existing.created = existing.created || !!f.result.entity_created
    }
  }
  return [...map.values()]
}

function DescargarInner() {
  const router = useRouter()
  const params = useSearchParams()
  const code = params.get('cliente') || undefined
  const { client } = useClientByCode(code)

  const upload = useUploadListingExcel()
  const createJob = useCreateJob()
  const rename = useRenameClient()
  const inputRef = useRef<HTMLInputElement>(null)

  const [files, setFiles] = useState<UploadedFile[]>([])
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})
  const [jobType, setJobType] = useState<'formularios' | 'detallado'>('formularios')
  const [categories, setCategories] = useState<Category[]>([
    'ingresos',
    'egresos',
    'nominas',
  ])
  const [consolidation, setConsolidation] = useState<'total' | 'month' | 'week'>('total')

  const groups = groupByClient(files)
  const totalToDownload = groups.reduce(
    (a, g) => a + (g.toDownload ?? g.distinct),
    0,
  )

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    setBusy(true)
    const added: UploadedFile[] = []
    for (const file of Array.from(list)) {
      try {
        const result = await upload.mutateAsync({ file, entityId: client?.id })
        added.push({ name: file.name, result })
      } catch (err) {
        toast.error(
          `${file.name}: ${err instanceof Error ? err.message : 'no se pudo leer'}`,
        )
      }
    }
    setFiles((prev) => [...prev, ...added])
    setBusy(false)
  }

  const start = async () => {
    setBusy(true)
    const createdIds: string[] = []
    for (const g of groups) {
      try {
        const ref = g.entityCode || g.entityId
        const result = await createJob.mutateAsync({
          dianToken: '',
          jobData: {
            entity_id: ref,
            date_range: { start_date: g.startDate, end_date: g.endDate },
            document_categories: categories,
            consolidation_interval:
              consolidation === 'total'
                ? 'total'
                : { value: 1, unit: consolidation === 'month' ? 'months' : 'weeks' },
            job_type: jobType,
            listing_source: 'user_uploaded_excel',
            download_mode: 'public_portal_captcha',
            listing_excel_file_id: g.fileIds[g.fileIds.length - 1],
            ...(g.fileIds.length > 1 ? { listing_excel_file_ids: g.fileIds } : {}),
          },
        })
        createdIds.push(result.job_id)
      } catch (err) {
        toast.error(
          `${g.entityName}: ${err instanceof Error ? err.message : 'no se pudo iniciar'}`,
        )
      }
    }
    setBusy(false)
    const created = createdIds.length
    if (created > 0) {
      toast.success(
        created === 1 ? 'Descarga iniciada' : `${created} descargas iniciadas`,
      )
      // One job: its own progress page. Several: the clients list, which shows them all.
      router.push(
        created === 1 && createdIds[0] ? `/trabajos/${createdIds[0]}` : '/clientes',
      )
    }
  }

  const toggleCategory = (c: Category) =>
    setCategories((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    )

  return (
    <section>
      <div className="ak-crumb">
        {client ? (
          <>
            <Link href="/clientes">Clientes</Link> /{' '}
            <Link href={`/clientes/${client.code}`}>{client.display_name}</Link> /
            descargar
          </>
        ) : (
          <>
            <Link href="/clientes">Clientes</Link> / descargar
          </>
        )}
      </div>
      <h1 className="ak-h1">Descargar documentos</h1>
      <p className="ak-lead">
        Sube el Excel de listado que exportas de la DIAN. No eliges cliente ni fechas: se
        leen del archivo. Puedes subir varios a la vez.
      </p>

      <div className="ak-form">
        <div className="ak-sheet ak-blk">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls"
            multiple
            hidden
            onChange={(e) => {
              void handleFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className={`ak-dz${over ? ' over' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              void handleFiles(e.dataTransfer.files)
            }}
          >
            <b>Suelta aquí los listados (.xlsx)</b>
            <span>o haz clic para elegirlos · uno o varios clientes</span>
          </button>

          {busy && upload.isPending ? (
            <p className="ak-hand" style={{ marginTop: 10, fontSize: 16 }}>
              leyendo el NIT y las fechas del archivo…
            </p>
          ) : null}

          {groups.length > 0 ? (
            <div style={{ marginTop: 16 }}>
              {groups.map((g) => (
                <div className="ak-fl" key={g.entityId || g.entityName}>
                  <span className="ic" />
                  <div>
                    <b>{names[g.entityId] ?? g.entityName}</b>
                    <div className="m">
                      {g.files.map((f) => f.name).join(' + ')}
                      <br />
                      {g.suffix ? `NIT ****${g.suffix} · ` : ''}rango leído del archivo:{' '}
                      <b>
                        {formatDate(g.startDate)} – {formatDate(g.endDate)}
                      </b>
                      <br />
                      {formatNumber(g.distinct)} documentos
                      {g.stored != null ? (
                        <>
                          {' · '}
                          <em>{formatNumber(g.stored)} ya guardados</em>
                        </>
                      ) : null}
                      {g.toDownload != null ? (
                        <>
                          {' · '}
                          <u>{formatNumber(g.toDownload)} por bajar</u>
                        </>
                      ) : null}
                    </div>
                    {g.created ? (
                      <div className="ak-newc">
                        <span className="ak-mono" style={{ fontSize: 12 }}>
                          Nombre del cliente
                        </span>
                        <input
                          type="text"
                          value={names[g.entityId] ?? g.entityName}
                          onChange={(e) =>
                            setNames((p) => ({ ...p, [g.entityId]: e.target.value }))
                          }
                          onBlur={async (e) => {
                            const value = e.target.value.trim()
                            if (!value || value === g.entityName) return
                            try {
                              await rename.mutateAsync({
                                ref: g.entityCode || g.entityId,
                                name: value,
                              })
                              toast.success('Nombre guardado')
                            } catch {
                              toast.error('No se pudo guardar el nombre')
                            }
                          }}
                        />
                        <span className="ak-mono" style={{ fontSize: 12 }}>
                          NIT del archivo
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <span className={`ak-pill ${g.created ? 'new' : 'ok'}`}>
                    {g.created
                      ? 'cliente nuevo'
                      : g.files.length > 1
                        ? `${g.files.length} archivos`
                        : 'cliente encontrado'}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="ak-sheet ak-blk">
          <details className="ak-det">
            <summary>
              Opciones <small>todas opcionales · por defecto: todo</small>
            </summary>
            <div className="ak-opt">
              <label>Al terminar</label>
              <div>
                <label
                  style={{
                    textTransform: 'none',
                    letterSpacing: 0,
                    fontSize: 14,
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <input type="checkbox" checked readOnly disabled /> generar también el
                  Excel de este rango
                </label>
                <span
                  className="ak-mono"
                  style={{ fontSize: 12, color: 'var(--mute)' }}
                >
                  hoy el Excel se genera siempre al terminar la descarga
                </span>
              </div>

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

        <div className="ak-foot">
          <button
            className="ak-cta"
            type="button"
            disabled={groups.length === 0 || busy || categories.length === 0}
            onClick={start}
          >
            {busy && createJob.isPending
              ? 'Iniciando…'
              : groups.length === 0
                ? 'Bajar documentos'
                : `Bajar ${formatNumber(totalToDownload)} documentos`}
          </button>
          <span className="ak-mono" style={{ fontSize: 13, color: 'var(--mute)' }}>
            {groups.length === 0
              ? 'sube al menos un listado'
              : `${groups.length} ${groups.length === 1 ? 'cliente' : 'clientes'} · una línea por cliente en el progreso`}
          </span>
        </div>
      </div>
    </section>
  )
}

export default function DescargarDocumentosPage() {
  return (
    <Suspense fallback={<p className="ak-mono">Cargando…</p>}>
      <DescargarInner />
    </Suspense>
  )
}
