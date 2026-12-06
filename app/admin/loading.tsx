export default function AdminLoading() {
  return (
    <main className="admin-shell" aria-busy="true" aria-live="polite">
      <style>{`@keyframes admin-loading-spin{to{transform:rotate(360deg)}}`}</style>
      <section className="admin-main" style={{ minHeight: "70vh", display: "grid", placeItems: "center" }}>
        <div className="admin-panel" style={{ width: "min(100%, 420px)", textAlign: "center", padding: "36px 24px" }}>
          <span aria-hidden="true" style={{ display: "inline-block", width: 28, height: 28, border: "3px solid #dce8e0", borderTopColor: "#246b4b", borderRadius: "50%", animation: "admin-loading-spin .7s linear infinite" }} />
          <h2>Loading administration</h2>
          <p>Please wait while Nexora prepares the control centre.</p>
        </div>
      </section>
    </main>
  );
}
