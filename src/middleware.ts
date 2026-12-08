import { type NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'

// Domain configuration
const APP_DOMAIN = 'app.autokufe.com'
const ADMIN_DOMAIN = 'admin.autokufe.com'
const LANDING_DOMAINS = ['autokufe.com', 'www.autokufe.com']
const STAGING_DOMAIN = 'dev.autokufe.com'

// Admin routes (on localhost admin access is detected by path, in production by subdomain)
const ADMIN_ROUTES = ['/support', '/admin-jobs', '/users']

// Routes that require a signed-in user: every page of the (dashboard) group
const PROTECTED_ROUTES = [
  '/dashboard',
  '/clientes',
  '/entidades',
  '/trabajos',
  '/descargar-documentos',
  '/generar-excel',
  '/descargas',
  '/profile',
]

const isUnder = (pathname: string, routes: string[]) =>
  routes.some((route) => pathname === route || pathname.startsWith(`${route}/`))

/**
 * One Supabase client per request: the user is validated once (getUser checks
 * the JWT with Supabase Auth) and the roles are read once. Any refreshed
 * session cookies land on `state.response`, and every response this middleware
 * returns carries them, so a token refreshed here is never lost.
 */
function createRequestClient(request: NextRequest) {
  const state = { response: NextResponse.next({ request }) }
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          state.response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            state.response.cookies.set(name, value, options)
          )
        },
      },
    }
  )
  return { supabase, state }
}

/** Copies the session cookies set during this request onto another response. */
function withSessionCookies(target: NextResponse, source: NextResponse) {
  source.cookies.getAll().forEach((cookie) => target.cookies.set(cookie))
  return target
}

async function readRoles(
  supabase: ReturnType<typeof createServerClient>,
  userId: string
): Promise<string[] | null> {
  const { data: roles, error } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .is('revoked_at', null)
  if (error) {
    console.error('[middleware] roles query failed', error.message)
    return null
  }
  return (roles ?? []).map((r: { role: string }) => r.role)
}

const html = (body: string, status = 403) =>
  new NextResponse(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })

export async function middleware(request: NextRequest) {
  const hostname = request.headers.get('host') || ''
  const pathname = request.nextUrl.pathname
  const environment = process.env.NEXT_PUBLIC_ENVIRONMENT || 'production'

  // Redirect www to non-www
  if (hostname.startsWith('www.')) {
    const newUrl = new URL(request.url)
    newUrl.host = hostname.replace('www.', '')
    return NextResponse.redirect(newUrl, 301)
  }

  // STAGING: dev.autokufe.com hosts everything (landing + dashboard) on one domain.
  // SECURITY: only users with 'dev' or 'super_admin' role can use staging.
  const isStaging = hostname.includes(STAGING_DOMAIN) || environment === 'staging'

  if (!isStaging) {
    // PRODUCTION: landing domain (autokufe.com) only serves landing pages
    const isLandingDomain =
      LANDING_DOMAINS.some((d) => hostname.includes(d)) &&
      !hostname.includes('app.') &&
      !hostname.includes('admin.')

    if (isLandingDomain) {
      const isLandingRoute = pathname === '/' || pathname.startsWith('/api/')
      if (!isLandingRoute) {
        const appUrl = new URL(request.url)
        appUrl.host = APP_DOMAIN
        return NextResponse.redirect(appUrl, 302)
      }
      return NextResponse.next()
    }
  }

  const isLocalhost = hostname.includes('localhost')
  const isAdminRoute = isUnder(pathname, ADMIN_ROUTES)
  const isAdminAccess = isLocalhost ? isAdminRoute : hostname.includes(ADMIN_DOMAIN)

  const { supabase, state } = createRequestClient(request)
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const redirectTo = (path: string, status = 307) => {
    const url = request.nextUrl.clone()
    url.pathname = path
    return withSessionCookies(NextResponse.redirect(url, status), state.response)
  }

  if (user) {
    const roles = await readRoles(supabase, user.id)
    const userRoles = roles ?? []
    const hasDevRole = userRoles.includes('dev')
    const hasSuperAdminRole = userRoles.includes('super_admin')

    if (isStaging && !hasDevRole && !hasSuperAdminRole) {
      console.log('[middleware] staging: user without dev role blocked')
      return html(
        '<html><body style="font-family: system-ui; max-width: 600px; margin: 100px auto; text-align: center;"><h1>🔒 Acceso Restringido</h1><p style="color: #666;">El ambiente de staging está reservado para desarrolladores.</p><p style="color: #666;">Si necesitas acceso, contacta al equipo de desarrollo.</p><p style="margin-top: 40px;"><a href="https://app.autokufe.com" style="color: #0070f3; text-decoration: none;">← Ir a producción</a></p></body></html>'
      )
    }

    // SECURITY: dev role users can ONLY use staging; super_admin can use both.
    const isProductionApp = hostname.includes(APP_DOMAIN) && environment === 'production'
    if (hasDevRole && !hasSuperAdminRole && isProductionApp) {
      console.log('[middleware] production: dev user signed out and sent to staging')
      await supabase.auth.signOut()
      return withSessionCookies(
        html(
          `<html>
          <body style="font-family: system-ui; max-width: 600px; margin: 100px auto; text-align: center;">
            <h1>🧪 Rol Dev Detectado</h1>
            <p style="color: #666;">
              Tu cuenta tiene rol <strong>dev</strong>, por lo que solo puedes usar el ambiente de staging.
            </p>
            <p style="color: #666;">
              Has sido deslogueado de producción automáticamente.
            </p>
            <p style="margin-top: 40px;">
              <a href="https://${STAGING_DOMAIN}" style="background: #0070f3; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 500;">
                Ir a Staging →
              </a>
            </p>
          </body>
        </html>`
        ),
        state.response
      )
    }

    if (isAdminAccess) {
      // Any active role grants admin access; a failed roles query denies it.
      if (userRoles.length === 0) {
        console.log('[middleware] non-admin blocked from admin route')
        return html(
          '<html><body><h1>403 - Acceso Denegado</h1><p>Esta área está restringida solo para personal autorizado de AutoKufe.</p><p><a href="/">Volver al inicio</a></p></body></html>'
        )
      }
      if (pathname === '/') return redirectTo('/support', 302)
    }

    // app.autokufe.com/ opens the clients list (staging "/" shows the landing)
    if (!isAdminAccess && pathname === '/' && hostname.includes(APP_DOMAIN)) {
      return redirectTo('/clientes', 302)
    }
  }

  if (!user && isUnder(pathname, PROTECTED_ROUTES)) {
    return redirectTo('/login')
  }

  // Registration disabled (single-user mode)
  if (pathname === '/register') return redirectTo('/login')

  if (pathname === '/login' && user) return redirectTo('/clientes')

  return state.response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
