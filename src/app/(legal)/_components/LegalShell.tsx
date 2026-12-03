import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * Shared shell for the three public legal pages (web/DESIGN.md: paper
 * background, Fraunces headings, square corners, one coral accent).
 *
 * The "Última revisión / no revisado por un abogado" stamp is rendered by the
 * shell, not by each page, so no page can ship without it. It is removed only
 * when a lawyer has reviewed the text.
 */

/** Date of the last substantive revision of the three pages. */
export const LAST_REVIEW = '3 de diciembre de 2026'

/** Values that are not known yet. Rendered visibly, never invented. */
export const PENDING = {
  legalName: 'PENDIENTE: nombre del titular',
  taxId: 'PENDIENTE: NIT / cédula',
  address: 'PENDIENTE: dirección de notificación judicial',
  phone: 'PENDIENTE: teléfono',
  email: 'PENDIENTE: correo de contacto',
  privacyEmail: 'PENDIENTE: correo de habeas data',
} as const

const LINKS = [
  { href: '/terminos', label: 'Términos', key: 'terminos' },
  { href: '/privacidad', label: 'Privacidad', key: 'privacidad' },
  { href: '/tratamiento-datos', label: 'Tratamiento de datos', key: 'tratamiento-datos' },
] as const

export type LegalPageKey = (typeof LINKS)[number]['key']

export type TocItem = { id: string; label: string }

/** A value AutoKufe does not have yet. */
export function Todo({ children }: { children: ReactNode }) {
  return <span className="todo">[{children}]</span>
}

/** A numbered section, wired to the index on the left. */
export function Section({
  id,
  n,
  title,
  children,
}: {
  id: string
  n: number
  title: string
  children: ReactNode
}) {
  return (
    <section>
      <h2 id={id}>
        <span className="num">{String(n).padStart(2, '0')}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

/** The one block on a page that must not be skimmed past. */
export function Flag({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flag">
      <div className="label">{label}</div>
      {children}
    </div>
  )
}

/** Legal precision, kept out of the readable flow. */
export function Annex({ label = 'Precisión legal', children }: { label?: string; children: ReactNode }) {
  return (
    <div className="annex">
      <p className="label">{label}</p>
      {children}
    </div>
  )
}

export function LegalShell({
  current,
  kicker,
  title,
  lede,
  toc,
  children,
}: {
  current: LegalPageKey
  kicker: string
  title: ReactNode
  lede: ReactNode
  toc: TocItem[]
  children: ReactNode
}) {
  return (
    <div className="lg">
      <div className="top">
        <div className="sx">
          <Link href="/" className="brand">
            Auto<span>Kufe</span>
          </Link>
          <nav>
            <Link href="/">Inicio</Link>
            {LINKS.map((l) => (
              <Link
                key={l.key}
                href={l.href}
                aria-current={l.key === current ? 'page' : undefined}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      <header className="head">
        <div className="sx">
          <p className="kicker">{kicker}</p>
          <h1>{title}</h1>
          <p className="lede">{lede}</p>
          <p className="stamp">
            <b>Última revisión: {LAST_REVIEW}. Este texto no ha sido revisado por un abogado.</b>
            <br />
            Lo escribimos leyendo las normas colombianas que citamos, y dejamos anotado por escrito
            todo lo que no pudimos confirmar. Si algo aquí te parece mal, escribinos y lo corregimos.
          </p>
        </div>
      </header>

      <div className="sx">
        <div className="wrap">
          <aside className="toc">
            <p>En esta página</p>
            <ol>
              {toc.map((t) => (
                <li key={t.id}>
                  <a href={`#${t.id}`}>{t.label}</a>
                </li>
              ))}
            </ol>
          </aside>
          <main className="prose">{children}</main>
        </div>
      </div>

      <footer>
        <div className="sx">
          <div>
            <h4>Legal</h4>
            {LINKS.map((l) => (
              <Link key={l.key} href={l.href}>
                {l.label}
              </Link>
            ))}
          </div>
          <div>
            <h4>Producto</h4>
            <Link href="/">Inicio</Link>
            <Link href="/#precios">Precios</Link>
            <Link href="/#faq">Preguntas</Link>
          </div>
          <div>
            <h4>Autoridades</h4>
            <a href="https://www.sic.gov.co" target="_blank" rel="noopener noreferrer">
              Superintendencia de Industria y Comercio
            </a>
            <a href="https://www.dian.gov.co" target="_blank" rel="noopener noreferrer">
              DIAN
            </a>
          </div>
          <div className="fine">
            © 2026 AutoKufe. AutoKufe no es una entidad de la DIAN ni tiene vínculo con ella.
            Última revisión de los textos legales: {LAST_REVIEW}.
          </div>
        </div>
      </footer>
    </div>
  )
}
