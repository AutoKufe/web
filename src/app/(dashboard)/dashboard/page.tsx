import { redirect } from 'next/navigation'

// The home page is the clients list; downloads show inside each client's row.
export default function DashboardRedirect() {
  redirect('/clientes')
}
