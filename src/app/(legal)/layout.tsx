import type { ReactNode } from 'react'
import './legal.css'

/**
 * Route group for the public legal pages. Only loads legal.css; the fonts and
 * design tokens come from the root layout and globals.css.
 */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
