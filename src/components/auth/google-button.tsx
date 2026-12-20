'use client'

import { useEffect, useRef } from 'react'

type CredentialResponse = { credential: string }

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (opts: {
            client_id: string
            nonce: string
            callback: (response: CredentialResponse) => void
          }) => void
          renderButton: (el: HTMLElement, opts: Record<string, string | number>) => void
        }
      }
    }
  }
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID

/** Google receives the hash of the nonce; Supabase checks it against the raw value. */
async function createNonce() {
  const raw = crypto.randomUUID()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return { raw, hashed }
}

/**
 * Google Identity Services button. The sign-in happens between Google and this
 * origin, so Google shows the AutoKufe domain. Renders nothing without a client ID.
 */
export function GoogleButton({
  onCredential,
}: {
  onCredential: (idToken: string, nonce: string) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const handler = useRef(onCredential)

  useEffect(() => {
    handler.current = onCredential
  })

  useEffect(() => {
    if (!CLIENT_ID || !ref.current) return
    const el = ref.current
    let cancelled = false

    const mount = async () => {
      const { raw, hashed } = await createNonce()
      if (cancelled || !window.google) return
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        nonce: hashed,
        callback: ({ credential }) => handler.current(credential, raw),
      })
      window.google.accounts.id.renderButton(el, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        locale: 'es',
        width: Math.min(el.offsetWidth, 400),
      })
    }

    let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`)
    if (window.google) {
      mount()
    } else {
      if (!script) {
        script = document.createElement('script')
        script.src = SCRIPT_SRC
        script.async = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', mount)
    }

    return () => {
      cancelled = true
      script?.removeEventListener('load', mount)
    }
  }, [])

  if (!CLIENT_ID) return null
  return <div ref={ref} className="flex min-h-11 justify-center" />
}
