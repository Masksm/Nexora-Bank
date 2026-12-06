"use client";

import { useEffect } from "react";

type Diagnostic = {
  type: string;
  name?: string;
  message?: string;
  stack?: string;
  pathname: string;
};

function sendDiagnostic(diagnostic: Diagnostic) {
  try {
    void fetch("/api/client-diagnostics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(diagnostic),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Diagnostics must never interfere with the banking interface.
  }
}

export default function ClientErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      sendDiagnostic({
        type: "window.error",
        name: event.error instanceof Error ? event.error.name : undefined,
        message: event.message || "Unspecified browser error",
        stack: event.error instanceof Error ? event.error.stack : undefined,
        pathname: window.location.pathname,
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      sendDiagnostic({
        type: "unhandledrejection",
        name: reason instanceof Error ? reason.name : typeof reason,
        message: reason instanceof Error ? reason.message : String(reason ?? "Unknown rejection"),
        stack: reason instanceof Error ? reason.stack : undefined,
        pathname: window.location.pathname,
      });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
