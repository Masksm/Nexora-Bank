"use client";

import { useEffect, useState } from "react";

export default function PwaLaunchScreen() {
  const [visible, setVisible] = useState(true);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (!isStandalone) {
      setVisible(false);
      return;
    }

    document.body.classList.add("nexora-pwa-standalone");
    let finished = false;
    let removeTimer: ReturnType<typeof setTimeout> | undefined;

    const revealApp = () => {
      if (finished) return;
      finished = true;
      clearTimeout(fallback);
      setLeaving(true);
      removeTimer = setTimeout(() => setVisible(false), 650);
    };

    const fallback = setTimeout(revealApp, 12000);
    if (document.readyState === "complete") {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        removeTimer = setTimeout(revealApp, 420);
      }));
    } else {
      window.addEventListener("load", revealApp, { once: true });
    }

    return () => {
      clearTimeout(fallback);
      if (removeTimer) clearTimeout(removeTimer);
      window.removeEventListener("load", revealApp);
      document.body.classList.remove("nexora-pwa-standalone");
    };
  }, []);

  if (!visible) return null;

  return (
    <div id="nexora-pwa-launch-screen" className={leaving ? "is-leaving" : undefined} aria-hidden="true">
      <div className="nexora-pwa-launch-content">
        <span className="nexora-pwa-launch-orbit" />
        <div className="nexora-pwa-launch-brand">
          <img src="/nexora-icon-512.png" alt="" width="88" height="88" />
          <strong>NEXORA</strong>
          <span className="nexora-pwa-launch-caption">BANKING, MADE CLEAR</span>
        </div>
        <span className="nexora-pwa-launch-progress"><i /></span>
      </div>
    </div>
  );
}
