'use client'

/**
 * Public landing page, port of the approved prototype
 * ~/.claude/pages/autokufe-f3.html (direction "F3", web/DESIGN.md).
 *
 * The hero object is the Excel the product delivers: real sheet names, real
 * columns, clickable, with "Abrir en grande" over the page. No ad or analytics
 * tags here or anywhere else in the app.
 */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { LEGAL_PAGES_VISIBLE } from '@/lib/legal'
import { ChipPanelButton, Ledger, Overlay } from '@/components/ak'
import {
  EXOGENA_FORMS,
  PLANS,
  SAMPLE_SHEETS,
  type SampleSheet,
} from './sample-sheets'
import '@/app/landing.css'

const REGISTER = '/register'
const LOGIN = '/login'

const fmt = (n: number) => n.toLocaleString('es-CO')
const letter = (i: number) => String.fromCharCode(65 + i)

function SampleWindow({ big, onToggle }: { big: boolean; onToggle: () => void }) {
  const names = Object.keys(SAMPLE_SHEETS)
  const [sheetName, setSheetName] = useState(names[0])
  const [sel, setSel] = useState<{ ref: string; formula: string } | null>(null)
  const [formsOpen, setFormsOpen] = useState(false)
  const sheet: SampleSheet = SAMPLE_SHEETS[sheetName]

  const pick = (ref: string, formula: string) => setSel({ ref, formula })

  // Open each sheet on a cell that carries a real formula, so the formula bar
  // shows what the file actually holds instead of an empty A1.
  const firstFormula = useMemo(() => {
    if (sheet.tot && sheet.sumcols) {
      const col = Object.keys(sheet.sumcols).map(Number).sort((a, b) => a - b)[0]
      if (col !== undefined) {
        return {
          ref: `${letter(col)}${sheet.body.length + 2}`,
          formula: `=SUBTOTAL(109;${sheetName}[${sheet.sumcols[col]}])`,
        }
      }
    }
    if (sheet.formulas) {
      const row = sheet.body.findIndex((r) => sheet.formulas?.[String(r[0])])
      if (row >= 0) {
        return {
          ref: `B${row + 2}`,
          formula: sheet.formulas[String(sheet.body[row][0])],
        }
      }
    }
    return null
  }, [sheet, sheetName])

  useEffect(() => {
    setSel(firstFormula)
  }, [firstFormula])

  return (
    <div className="win">
      <div className="tb">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="fn">Ferreteria_El_Tornillo_noviembre_2026.xlsx</span>
        <span className="hide-m">412 facturas · ejemplo</span>
        <button className="big" type="button" onClick={onToggle}>
          {big ? 'Cerrar ✕' : 'Abrir en grande ⤢'}
        </button>
      </div>
      <div className="fx">
        <span className="ref">{sel?.ref || 'A1'}</span>
        <span className="f">fx</span>
        <span>{sel?.formula || ''}</span>
      </div>
      <div className={`grid${sheet.exo ? ' exo' : ''}`} style={big ? { height: 'auto', flex: 1 } : undefined}>
        <table>
          <tbody>
            <tr className="cl">
              <th className="rn" />
              {sheet.hd.map((_, i) => (
                <th key={i}>{letter(i)}</th>
              ))}
            </tr>
            <tr className="sec">
              <td className="rn" />
              {sheet.sec.map(([text, span], i) => (
                <td key={i} colSpan={span}>
                  {text}
                </td>
              ))}
            </tr>
            <tr className="hd">
              <td className="rn">1</td>
              {sheet.hd.map((h, i) => (
                <td key={i}>{h}</td>
              ))}
            </tr>
            {sheet.body.map((row, r) => (
              <tr key={r} className={r % 2 ? 'b' : ''}>
                <td className="rn">{r + 2}</td>
                {row.map((v, i) => {
                  const formula =
                    sheetName === 'Consolidado' && i === 1
                      ? sheet.formulas?.[String(row[0])] || ''
                      : ''
                  const classes = [
                    sheet.num.has(i) && v !== '' ? 'n' : '',
                    sheet.exo && sheet.gen?.has(i) ? 'xg-gen' : '',
                    sheet.exo && row[1] === '13' && i >= 3 && i <= 6 ? 'xg-heu' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <td
                      key={i}
                      className={classes}
                      onClick={() =>
                        pick(
                          `${letter(i)}${r + 2}`,
                          formula || (typeof v === 'number' ? fmt(v) : String(v)),
                        )
                      }
                    >
                      {typeof v === 'number' ? fmt(v) : v}
                    </td>
                  )
                })}
              </tr>
            ))}
            {sheet.tot ? (
              <tr className="tot">
                <td className="rn">{sheet.body.length + 2}</td>
                {sheet.tot.map((v, i) => {
                  const formula = sheet.sumcols?.[i]
                    ? `=SUBTOTAL(109;${sheetName}[${sheet.sumcols[i]}])`
                    : ''
                  return (
                    <td
                      key={i}
                      className={sheet.num.has(i) ? 'n' : ''}
                      onClick={() =>
                        pick(
                          `${letter(i)}${sheet.body.length + 2}`,
                          formula || (typeof v === 'number' ? fmt(v) : String(v)),
                        )
                      }
                    >
                      {typeof v === 'number' ? fmt(v) : v}
                    </td>
                  )
                })}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="tabs">
        {names.map((n) => (
          <span
            key={n}
            className={n === sheetName ? 'on' : ''}
            onClick={() => {
              setSheetName(n)
              setSel(null)
            }}
          >
            {n}
          </span>
        ))}
        <span className="st" onClick={() => sheet.exo && setFormsOpen(true)}>
          {sheet.exo
            ? '2 de 6 formatos en este ejemplo · ver todos'
            : '← cambia de hoja · desliza →'}
        </span>
      </div>
      {formsOpen ? (
        <Overlay onClose={() => setFormsOpen(false)}>
          <ExogenaPanel onClose={() => setFormsOpen(false)} />
        </Overlay>
      ) : null}
    </div>
  )
}

function ExogenaPanel({ onClose }: { onClose?: () => void }) {
  return (
    <div className="ak-panel">
      {onClose ? (
        <button className="x" type="button" aria-label="Cerrar" onClick={onClose}>
          ×
        </button>
      ) : null}
      <h3>Formatos de Exógena que AutoKufe llena hoy</h3>
      <p className="live">
        <i />
        Lista en vivo del producto · actualizada el 2 dic 2026
      </p>
      <table>
        <tbody>
          {EXOGENA_FORMS.map(([n, title, detail]) => (
            <tr key={n}>
              <td>F{n}</td>
              <td>
                {title}
                <small>{detail}</small>
              </td>
              <td className="ok">disponible</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fn2">
        Salen de las mismas facturas, notas y nóminas que AutoKufe ya descarga, sumadas
        por tercero y con las columnas del prevalidador de la DIAN. Lo que no viene en
        la factura (como el concepto) queda marcado en naranja para que lo revises.
      </p>
    </div>
  )
}

const FAQ: Array<[string, string]> = [
  [
    '¿Necesito el token DIAN o las claves de mis clientes?',
    'No. Solo el listado en Excel (con los CUFE, CUDE y CUNE) que el portal de la DIAN te da en dos clics. Nunca te pedimos usuario, clave ni token de nadie.',
  ],
  [
    '¿De dónde salen los valores del Excel?',
    'De cada documento tal como lo genera la DIAN, descargado uno por uno desde su consulta pública. Nadie los digita: lo que ves es lo que dice la DIAN.',
  ],
  [
    '¿Qué documentos incluye?',
    'Facturas de venta y compra, notas crédito y débito, documentos soporte, nómina electrónica y los documentos anulados, cada uno en su hoja.',
  ],
  [
    '¿Cuánto se demora?',
    'Un cliente de 200 facturas, 2 a 3 minutos. Una cuenta grande, de unas 20.000, una tarde. No tienes que estar mirando: te avisamos al terminar.',
  ],
  [
    '¿Qué pasa con los datos de mis clientes?',
    'Se guardan cifrados y solo los ve tu cuenta. Los usamos únicamente para armar tus reportes, conforme a la Ley 1581 de protección de datos.',
  ],
  ['¿Tengo que instalar algo?', 'No. Funciona desde el navegador, en Windows o Mac.'],
  [
    '¿Puedo cancelar cuando quiera?',
    'Sí. El plan mensual se cancela cuando quieras y no hay permanencia.',
  ],
]

export default function LandingPage() {
  const [big, setBig] = useState(false)
  const [mode, setMode] = useState<'m' | 'a'>('m')

  return (
    <div className="lp">
      <div className="navw">
        <div className="nav">
          <div className="brand">AutoKufe</div>
          <div className="links">
            <a href="#como">Cómo funciona</a>
            <a href="#precios">Precios</a>
            <a href="#faq">Preguntas</a>
            <Link className="in" href={LOGIN}>
              Entrar
            </Link>
          </div>
        </div>
      </div>

      <div className="top">
        <div className="hero">
          <div>
            <h1>
              Las facturas de <em>todos tus clientes</em>, en horas, no en semanas.
            </h1>
            <p className="sub">
              Subes el listado que la DIAN te da en dos clics. Nosotros bajamos cada
              factura y te devolvemos el Excel listo para declarar.
            </p>
            <p className="safe">Sin token DIAN. Sin claves de tus clientes.</p>
            <ChipPanelButton
              label="Exógena incluida"
              detail="6 formatos listos"
              title="Formatos de Exógena que AutoKufe llena hoy"
            >
              <p className="live">
                <i />
                Lista en vivo del producto · actualizada el 2 dic 2026
              </p>
              <table>
                <tbody>
                  {EXOGENA_FORMS.map(([n, title, detail]) => (
                    <tr key={n}>
                      <td>F{n}</td>
                      <td>
                        {title}
                        <small>{detail}</small>
                      </td>
                      <td className="ok">disponible</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="fn2">
                Salen de las mismas facturas, notas y nóminas que AutoKufe ya descarga,
                sumadas por tercero y con las columnas del prevalidador de la DIAN.
              </p>
            </ChipPanelButton>
            <Link className="cta" href={REGISTER}>
              Probar gratis con un cliente
            </Link>
            <p className="note">Sin tarjeta. Prueba con un cliente, hasta 200 facturas.</p>
          </div>
          <div className="case">
            <span className="tag">Cuenta real · su mes más pesado</span>
            <h2>44 clientes, 20.830 facturas en noviembre</h2>
            <div className="vs">
              <div className="man">
                <span className="k">A mano</span>
                <b>~350 horas</b>
                <ul>
                  <li>~$3,8 M al mes en sueldos</li>
                  <li>lo que te pagan 10 clientes</li>
                  <li>y revisar lo que no cuadra</li>
                </ul>
              </div>
              <div className="ak">
                <span className="k">Con AutoKufe</span>
                <b>44 listados</b>
                <ul>
                  <li>el Excel llega solo</li>
                  <li>valores tal cual la DIAN</li>
                  <li>sin límite semanal</li>
                </ul>
              </div>
            </div>
            <p className="fn">
              A mano: 1 minuto por factura; salario mínimo 2026 con auxilio de
              transporte, sin prestaciones; honorario de $400.000 por cliente.
            </p>
          </div>
        </div>
      </div>

      <div className="bottom">
        {big ? null : <SampleWindow big={false} onToggle={() => setBig(true)} />}
        <div className="postit">
          <h3>Noviembre</h3>
          <ul>
            <li>
              <span>Panadería La Espiga</span>
              <span className="ok">87 ✓</span>
            </li>
            <li>
              <span>Transportes Ruta 45</span>
              <span className="go">760 / 1.204</span>
            </li>
            <li>
              <span>Ferretería El Tornillo</span>
              <span className="ok">412 ✓</span>
            </li>
            <li>
              <span>Clínica Sonrisa</span>
              <span className="go">11 / 56</span>
            </li>
          </ul>
        </div>
      </div>

      {big ? (
        <Overlay onClose={() => setBig(false)}>
          <div className="lp" style={{ width: 'min(1400px,100%)', height: '100%', display: 'flex' }}>
            <SampleWindow big onToggle={() => setBig(false)} />
          </div>
        </Overlay>
      ) : null}

      <section className="sx" id="como">
        <p className="kick">Cómo funciona</p>
        <h2>Tres pasos. Lo lento lo hacemos nosotros.</h2>
        <div className="steps">
          <div className="step">
            <div className="n">1</div>
            <h3>Descarga el listado en la DIAN</h3>
            <p>
              El Excel con los CUFE, CUDE y CUNE que el portal de la DIAN te da en dos
              clics. Sin token, sin claves de tu cliente.
            </p>
            <div className="mini">
              <table>
                <tbody>
                  <tr className="h">
                    <td>Tipo de documento</td>
                    <td>CUFE/CUDE</td>
                    <td>Folio</td>
                    <td>Fecha</td>
                  </tr>
                  <tr>
                    <td>Factura electrónica</td>
                    <td>94e0017e0a4d…</td>
                    <td>1021</td>
                    <td>02-11-2026</td>
                  </tr>
                  <tr>
                    <td>Nota crédito</td>
                    <td>a6ae35c5f720…</td>
                    <td>12</td>
                    <td>18-11-2026</td>
                  </tr>
                  <tr>
                    <td>Nómina individual</td>
                    <td>3f1c90b2e8d1…</td>
                    <td>N-88</td>
                    <td>30-11-2026</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="step">
            <div className="n">2</div>
            <h3>Súbelo a AutoKufe</h3>
            <p>
              Uno o los de todos tus clientes a la vez. Ves cuántas facturas lleva cada
              uno y te avisamos al terminar.
            </p>
            <div className="mini pg">
              <div>
                <span>Panadería La Espiga</span>
                <span className="ok">87 ✓</span>
              </div>
              <div>
                <span>Transportes Ruta 45</span>
                <span className="go">760 / 1.204</span>
              </div>
              <div>
                <span>Clínica Sonrisa</span>
                <span className="go">11 / 56</span>
              </div>
            </div>
          </div>
          <div className="step">
            <div className="n">3</div>
            <h3>Recibe el Excel listo</h3>
            <p>
              Cada documento leído tal como lo genera la DIAN, con impuestos y
              retenciones en su columna. Y en temporada, la Exógena.
            </p>
            <div className="mini tb">
              <span>Ingresos</span>
              <span>Egresos</span>
              <span>Nominas</span>
              <span>Consolidado</span>
              <span className="e">F1001</span>
              <span className="e">F1007</span>
              <span className="e">+4</span>
            </div>
          </div>
        </div>
        <div className="time">
          <span>¿Cuánto tarda?</span>
          <span>
            <b>2–3 min</b> un cliente de 200 facturas
          </span>
          <span>·</span>
          <span>
            <b>una tarde</b> 20.000 facturas, sin que estés mirando
          </span>
        </div>
      </section>

      <section className="pz" id="precios">
        <div className="sx">
          <p className="kick">Precios</p>
          <h2>Pagas por tus clientes, no por factura.</h2>
          <p className="lead">
            Cada plan trae documentos de sobra para un cliente típico (unos 50 al mes).
            Lo que vuelvas a descargar no se cobra dos veces. Y en el plan anual el cupo
            es del año: un mes pesado se compensa con los livianos.
          </p>
          <div className="tog">
            <button
              type="button"
              className={mode === 'm' ? 'on' : ''}
              onClick={() => setMode('m')}
            >
              Mensual
            </button>
            <button
              type="button"
              className={mode === 'a' ? 'on' : ''}
              onClick={() => setMode('a')}
            >
              Anual <small>2 meses gratis</small>
            </button>
          </div>
          <Ledger plans={PLANS} mode={mode} ctaHref={REGISTER} />
          <div className="inc">
            <span>Exógena incluida</span>
            <span>Sin token DIAN</span>
            <span>Sin límite semanal</span>
            <span>Cancela cuando quieras</span>
          </div>
          <p className="pfn">
            ¿Un mes pesado? Documentos extra: 1.000 por $25.000, sin cambiar de plan.
            Precios en pesos colombianos.
          </p>
        </div>
      </section>

      <section className="sx" id="faq">
        <div className="faq">
          <div className="side">
            <p className="kick">Preguntas</p>
            <h2>Lo que te preguntarías antes de subir un listado.</h2>
            <p>¿Algo más? Escríbenos y te respondemos por correo.</p>
          </div>
          <div>
            {FAQ.map(([q, a], i) => (
              <details key={q} name="faq" open={i === 0}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="endcta">
        <div className="sx">
          <h2>Prueba con un cliente hoy.</h2>
          <div>
            <Link href={REGISTER}>Probar gratis con un cliente</Link>
            <small>Sin tarjeta · hasta 200 facturas</small>
          </div>
        </div>
      </section>

      <footer>
        <div className="sx">
          <div>
            <div className="brand">AutoKufe</div>
            <p>
              Las facturas electrónicas de todos tus clientes, en un Excel listo para
              declarar. Hecho en Colombia para contadores.
            </p>
          </div>
          <div>
            <h4>Producto</h4>
            <a href="#como">Cómo funciona</a>
            <a href="#precios">Precios</a>
            <a href="#faq">Preguntas</a>
          </div>
          {LEGAL_PAGES_VISIBLE && (
            <div>
              <h4>Legal</h4>
              <Link href="/terminos">Términos y condiciones</Link>
              <Link href="/tratamiento-datos">Tratamiento de datos (habeas data)</Link>
              <Link href="/privacidad">Privacidad</Link>
            </div>
          )}
          <div className="legal">
            <span>© 2026 AutoKufe</span>
            <span>AutoKufe no es una entidad de la DIAN.</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
