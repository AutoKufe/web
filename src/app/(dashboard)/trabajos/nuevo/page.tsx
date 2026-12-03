import { redirect } from 'next/navigation'

// Creating a job is now "Descargar documentos" (upload a listing).
export default function NuevoTrabajoRedirect() {
  redirect('/descargar-documentos')
}
