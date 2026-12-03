import { redirect } from 'next/navigation'

// "Entidades" became "Clientes" in the client-centric structure.
export default function EntidadesRedirect() {
  redirect('/clientes')
}
