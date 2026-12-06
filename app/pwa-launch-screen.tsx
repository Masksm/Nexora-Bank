"use client";

import { useEffect } from "react";

export default function PwaLaunchScreen() {
  useEffect(() => {
    const screen = document.getElementById("nexora-pwa-launch-screen");
    if (!screen) return;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (!isStandalone) {
      screen.remove();
      return;
    }

    document.body.classList.add("nexora-pwa-standalone");
    let finished = false;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    let removeTimer: ReturnType<typeof setTimeout> | undefined;

    const revealApp = () => {
      if (finished) return;
      finished = true;
      if (fallback) clearTimeout(fallback);
      screen.classList.add("is-leaving");
      removeTimer = setTimeout(() => {
        screen.remove();
        document.body.classList.remove("nexora-pwa-standalone");
      }, 650);
    };

    fallback = setTimeout(revealApp, 12000);
    if (document.readyState === "complete") {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        removeTimer = setTimeout(revealApp, 420);
      }));
    } else {
      window.addEventListener("load", revealApp, { once: true });
    }

    return () => {
      if (fallback) clearTimeout(fallback);
      if (removeTimer) clearTimeout(removeTimer);
      window.removeEventListener("load", revealApp);
    };
  }, []);

  return (
    <div id="nexora-pwa-launch-screen" aria-hidden="true">
      <div className="nexora-pwa-launch-content">
        <span className="nexora-pwa-launch-orbit" />
        <img src="/nexora-icon-512.png" alt="" width="88" height="88" />
        <strong>NEXORA</strong>
        <span className="nexora-pwa-launch-caption">BANKING, MADE CLEAR</span>
        <span className="nexora-pwa-launch-progress"><i /></span>
      </div>
    </div>
  );
}
