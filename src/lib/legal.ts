/**
 * Whether the public legal pages (/terminos, /privacidad, /tratamiento-datos)
 * are served and linked.
 *
 * They still carry PENDIENTE placeholders for the owner's identification
 * (name, NIT, notification address, phone, contact email), so production keeps
 * them hidden; previews and local builds show them for review. Set
 * LEGAL_PAGES_PUBLISHED to true once those values are filled in LegalShell.
 */
const LEGAL_PAGES_PUBLISHED = false

export const LEGAL_PAGES_VISIBLE =
  LEGAL_PAGES_PUBLISHED || process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production'
