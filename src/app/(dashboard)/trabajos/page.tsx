import { redirect } from 'next/navigation'

// The jobs list became "Descargas en curso".
export default function TrabajosRedirect() {
  redirect('/descargas')
}
