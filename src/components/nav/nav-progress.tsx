'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

const START_EVENT = 'ak:nav-start'
// After this long without the route changing, the bar is hidden so it never sticks.
const GIVE_UP_MS = 20000

/** Shows the navigation bar for a programmatic navigation (router.push). */
export function startNavProgress(href: string) {
  if (typeof window === 'undefined') return
  const target = new URL(href, window.location.href)
  if (target.origin !== window.location.origin) return
  if (target.pathname + target.search === window.location.pathname + window.location.search) return
  window.dispatchEvent(new Event(START_EVENT))
}

function isInternalNavClick(event: MouseEvent): boolean {
  if (event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!anchor) return false
  if (anchor.target && anchor.target !== '_self') return false
  if (anchor.hasAttribute('download')) return false
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return false
  return url.pathname + url.search !== window.location.pathname + window.location.search
}

function Bar() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const routeKey = `${pathname}?${searchParams.toString()}`
  // The route the navigation started from; the bar shows while we are still on it.
  const [startedOn, setStartedOn] = useState<string | null>(null)
  const routeRef = useRef(routeKey)
  const giveUp = useRef<ReturnType<typeof setTimeout> | null>(null)
  const active = startedOn !== null && startedOn === routeKey

  useEffect(() => {
    routeRef.current = routeKey
  }, [routeKey])

  useEffect(() => {
    const start = () => {
      setStartedOn(routeRef.current)
      if (giveUp.current) clearTimeout(giveUp.current)
      giveUp.current = setTimeout(() => setStartedOn(null), GIVE_UP_MS)
    }
    // Capture phase: runs before Next's Link handler calls preventDefault.
    const onClick = (event: MouseEvent) => {
      if (isInternalNavClick(event)) start()
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener(START_EVENT, start)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener(START_EVENT, start)
      if (giveUp.current) clearTimeout(giveUp.current)
    }
  }, [])

  return <div className="ak-navbar" data-active={active ? 'true' : 'false'} aria-hidden="true" />
}

/** Thin bar at the top of the window, shown from the click until the new route renders. */
export function NavProgress() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  )
}
