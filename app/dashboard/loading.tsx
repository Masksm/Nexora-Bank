export default function DashboardLoading() {
  return (
    <main className="nexora-route-loading" aria-busy="true" aria-live="polite">
      <div className="nexora-route-loading-card">
        <span className="nexora-route-spinner" aria-hidden="true" />
        <strong>Loading your Nexora page</strong>
        <span>Please wait while your account information is prepared.</span>
      </div>
    </main>
  );
}
