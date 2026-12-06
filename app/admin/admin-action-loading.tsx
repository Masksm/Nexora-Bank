"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

function ActionLoadingOverlay() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const handleSubmit = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.getAttribute("method")?.toLowerCase() === "get" || form.dataset.noAdminLoader === "true") return;
      setLoading(true);
    };

    document.addEventListener("submit", handleSubmit, true);
    return () => document.removeEventListener("submit", handleSubmit, true);
  }, []);

  useEffect(() => {
    setLoading(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!loading) return;
    const timeout = window.setTimeout(() => setLoading(false), 45000);
    return () => window.clearTimeout(timeout);
  }, [loading]);

  if (!loading) return null;

  return (
    <div className="admin-action-loading" role="status" aria-live="assertive" aria-busy="true">
      <div className="admin-action-loading-card">
        <span className="admin-action-loading-mark">N</span>
        <span className="admin-action-loading-spinner" aria-hidden="true" />
        <strong>Processing your request</strong>
        <p>Nexora is applying your changes. Please keep this page open.</p>
        <div className="admin-action-loading-track"><span /></div>
      </div>
    </div>
  );
}

export default function AdminActionLoading() {
  return <Suspense fallback={null}><ActionLoadingOverlay /></Suspense>;
}
