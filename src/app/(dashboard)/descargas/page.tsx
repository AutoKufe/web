import { redirect } from 'next/navigation'

// Downloads in progress show inside each client's row on /clientes.
export default function DescargasRedirect() {
  redirect('/clientes')
}
