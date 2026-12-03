'use client'

import { useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useClients } from '@/lib/query'

/**
 * Old entity URL carried the entity UUID. Client URLs now use the short code,
 * so this looks the code up and forwards; if it cannot be found, it sends the
 * user to the clients list with a short notice.
 */
export default function EntidadRedirect() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const { clients, isLoading } = useClients()

  useEffect(() => {
    if (isLoading) return
    const client = clients.find((c) => c.id === id || c.code === id)
    router.replace(client ? `/clientes/${client.code}` : '/clientes?aviso=no-encontrado')
  }, [clients, isLoading, id, router])

  return (
    <p className="ak-mono" style={{ color: 'var(--mute)' }}>
      Abriendo el cliente…
    </p>
  )
}
