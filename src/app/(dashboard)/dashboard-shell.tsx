'use client'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/lib/auth/context'
import { useClients, useSubscription } from '@/lib/query'
import { NotificationBell } from '@/components/notification-bell'
import { JOBS_LABEL } from '@/lib/ak/labels'

// Nav of the client-centric app (docs/ideas/app-ia-redesign.md).
// `match` decides which tab is lit for the screens that hang off a section.
const navigation = [
  { name: 'Inicio', href: '/dashboard', match: ['/dashboard'] },
  {
    name: 'Clientes',
    href: '/clientes',
    match: ['/clientes', '/generar-excel', '/descargar-documentos'],
  },
  { name: JOBS_LABEL, href: '/descargas', match: ['/descargas', '/trabajos'] },
  { name: 'Cuenta', href: '/profile', match: ['/profile'] },
]

function DashboardContent({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const { clients } = useClients()
  const { data: subscription } = useSubscription()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login')
    }
  }, [loading, user, router])

  if (loading) {
    return (
      <div className="ak" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <span className="ak-mono" style={{ color: 'var(--mute)' }}>Cargando…</span>
      </div>
    )
  }

  if (!user) {
    return null
  }

  const realClients = clients.filter((c) => !c.is_pseudo).length
  const planName = subscription?.plan
    ? subscription.plan.charAt(0).toUpperCase() + subscription.plan.slice(1)
    : null

  return (
    <div className="ak" style={{ minHeight: '100vh', background: 'var(--paper)' }}>
      <header className="ak-bar">
        <div className="in">
          <Link className="ak-brand" href="/dashboard">
            AutoKufe
          </Link>
          <nav className="ak-nav">
            {navigation.map((item) => {
              const active = item.match.some(
                (m) => pathname === m || pathname.startsWith(m + '/'),
              )
              return (
                <Link key={item.name} href={item.href} className={active ? 'on' : undefined}>
                  {item.name}
                </Link>
              )
            })}
          </nav>
          <div className="ak-acct">
            {user.email}
            <br />
            {planName ? (
              <>
                <b>Plan {planName}</b>
                {' · '}
              </>
            ) : null}
            {realClients} {realClients === 1 ? 'cliente' : 'clientes'}
          </div>
          <NotificationBell />
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Menú de la cuenta"
              style={{
                background: 'var(--mango)',
                color: 'var(--green)',
                border: 0,
                width: 32,
                height: 32,
                fontFamily: 'var(--font-fraunces), serif',
                fontWeight: 900,
              }}
            >
              {user.email.charAt(0).toUpperCase()}
            </button>
            {menuOpen ? (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 38,
                  background: 'var(--sheet-paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                  boxShadow: '0 12px 28px rgba(0,0,0,.2)',
                  minWidth: 190,
                  zIndex: 50,
                }}
              >
                <Link
                  href="/profile"
                  onClick={() => setMenuOpen(false)}
                  style={{ display: 'block', padding: '10px 14px', textDecoration: 'none', fontSize: 14 }}
                >
                  Cuenta
                </Link>
                <button
                  type="button"
                  onClick={signOut}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 14px',
                    border: 0,
                    borderTop: '1px solid var(--line)',
                    background: 'none',
                    color: 'var(--coral)',
                    fontSize: 14,
                  }}
                >
                  Cerrar sesión
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="ak-main">{children}</main>
    </div>
  )
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return <DashboardContent>{children}</DashboardContent>
}
