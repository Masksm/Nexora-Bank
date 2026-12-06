"use client";

import { useEffect } from "react";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Nexora customer dashboard rendering failed:", error);
    void fetch("/api/client-diagnostics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "dashboard.react-error-boundary",
        name: error.name,
        message: error.message,
        stack: error.stack,
        digest: error.digest,
        pathname: window.location.pathname,
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [error]);

  return (
    <main style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24, background: "var(--nx-canvas, #f2f6f3)" }}>
      <section style={{ width: "min(440px, 100%)", padding: 26, borderRadius: 18, background: "var(--nx-surface, #fff)", color: "var(--nx-ink, #172b25)", textAlign: "center", boxShadow: "0 12px 40px rgba(0,0,0,.08)" }}>
        <h1 style={{ margin: "0 0 10px", fontSize: 21 }}>We couldn’t load this page</h1>
        <p style={{ margin: "0 0 20px", lineHeight: 1.6, color: "var(--nx-muted, #82938a)", fontSize: 14 }}>Your account data has not been changed. Try loading the page again.</p>
        <button type="button" onClick={() => reset()} style={{ minHeight: 44, padding: "0 20px", border: 0, borderRadius: 10, background: "#1e694c", color: "#fff", fontWeight: 700 }}>Try again</button>
      </section>
    </main>
  );
}
