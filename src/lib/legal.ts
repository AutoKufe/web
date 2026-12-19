/**
 * Whether the public legal pages (/terminos, /privacidad, /tratamiento-datos)
 * are served and linked in production. Previews and local builds always show
 * them. The operator identification lives in LegalShell (OWNER).
 */
const LEGAL_PAGES_PUBLISHED = true

export const LEGAL_PAGES_VISIBLE =
  LEGAL_PAGES_PUBLISHED || process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production'
