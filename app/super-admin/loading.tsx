export default function SuperAdminLoading() {
  return (
    <main className="admin-shell" aria-busy="true" aria-live="polite">
      <style>{`@keyframes super-admin-loading-spin{to{transform:rotate(360deg)}}`}</style>
      <section className="admin-main" style={{ minHeight: "70vh", display: "grid", placeItems: "center" }}>
        <div className="admin-panel" style={{ width: "min(100%, 440px)", textAlign: "center", padding: "36px 24px" }}>
          <span aria-hidden="true" style={{ display: "inline-block", width: 28, height: 28, border: "3px solid #dce8e0", borderTopColor: "#246b4b", borderRadius: "50%", animation: "super-admin-loading-spin .7s linear infinite" }} />
          <h2>Loading executive control</h2>
          <p>Please wait while Nexora prepares global administration.</p>
        </div>
      </section>
    </main>
  );
}
