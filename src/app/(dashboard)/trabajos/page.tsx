import { redirect } from 'next/navigation'

// The jobs list lives at /descargas (tab named by JOBS_LABEL).
export default function TrabajosRedirect() {
  redirect('/descargas')
}
