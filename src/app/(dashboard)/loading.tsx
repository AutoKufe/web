/** Placeholder shown inside the shell while the next dashboard page loads. */
export default function DashboardLoading() {
  return (
    <div className="ak-loading" role="status" aria-label="Cargando">
      <div className="sk h1" />
      <div className="sk ln" />
      <div className="sk blk" />
    </div>
  )
}
