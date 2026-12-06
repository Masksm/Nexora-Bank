"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const DISMISS_KEY = "nexora-install-dismissed-until";

export default function InstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "other">("other");
  const [deferredPrompt, setDeferredPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const ua = window.navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isMobile = isIOS || isAndroid;

    if (!isMobile) return;

    const isInstalled =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    if (isInstalled) return;

    try {
      const dismissedUntil = Number(window.localStorage.getItem(DISMISS_KEY) || "0");
      if (dismissedUntil > Date.now()) return;
    } catch {
      // Storage may be unavailable; the install prompt can still work.
    }

    setPlatform(isIOS ? "ios" : isAndroid ? "android" : "other");

    const showTimer = window.setTimeout(() => {
      if (isIOS) setVisible(true);
      else if (isAndroid) setVisible(true);
    }, 1200);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as InstallPromptEvent);
      setVisible(true);
    };

    const handleInstalled = () => {
      setVisible(false);
      setInstructionsOpen(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);

    return () => {
      window.clearTimeout(showTimer);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    setInstructionsOpen(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } catch {
      // Dismiss for this visit even when storage is unavailable.
    }
  };

  const install = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") setVisible(false);
      return;
    }
    setInstructionsOpen((open) => !open);
  };

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Install Nexora"
      style={{
        position: "fixed",
        zIndex: 10000,
        left: 16,
        right: 16,
        bottom: "max(16px, env(safe-area-inset-bottom))",
        maxWidth: 520,
        margin: "0 auto",
        padding: "15px 16px",
        border: "1px solid rgba(255,255,255,.14)",
        borderRadius: 18,
        background: "#101b19",
        color: "#f5f7f6",
        boxShadow: "0 16px 48px rgba(0,0,0,.32)",
        fontFamily: "inherit",
      }}
    >
      <button
        type="button"
        aria-label="Dismiss install prompt"
        onClick={dismiss}
        style={{
          position: "absolute",
          top: 9,
          right: 11,
          border: 0,
          background: "transparent",
          color: "#aebbb7",
          fontSize: 22,
          lineHeight: 1,
          padding: 4,
          cursor: "pointer",
        }}
      >
        ×
      </button>

      <div style={{ display: "flex", alignItems: "center", gap: 12, paddingRight: 22 }}>
        <div
          aria-hidden="true"
          style={{
            width: 44,
            height: 44,
            flex: "0 0 44px",
            display: "grid",
            placeItems: "center",
            borderRadius: 13,
            background: "#d9f2e8",
            color: "#10251e",
            fontWeight: 800,
            fontSize: 19,
          }}
        >
          N
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Install Nexora</div>
          <div style={{ color: "#bdc9c5", fontSize: 12.5, lineHeight: 1.45, marginTop: 3 }}>
            Add Nexora to your phone for quick access from your home screen.
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={install}
        style={{
          width: "100%",
          marginTop: 13,
          minHeight: 43,
          border: 0,
          borderRadius: 11,
          background: "#d9f2e8",
          color: "#10251e",
          fontWeight: 700,
          fontSize: 14,
          cursor: "pointer",
        }}
      >
        {deferredPrompt ? "Install app" : "How to install"}
      </button>

      {instructionsOpen && (
        <div style={{ marginTop: 12, color: "#e0e8e5", fontSize: 13, lineHeight: 1.55 }}>
          {platform === "ios" ? (
            <>
              <strong>On iPhone or iPad</strong>
              <ol style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                <li>Open this page in Safari.</li>
                <li>Tap the Share button.</li>
                <li>Choose “Add to Home Screen”, then tap “Add”.</li>
              </ol>
            </>
          ) : (
            <>
              <strong>On Android</strong>
              <ol style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                <li>Open the browser menu (⋮).</li>
                <li>Choose “Install app” or “Add to Home screen”.</li>
                <li>Confirm the installation.</li>
              </ol>
              {!deferredPrompt && (
                <div style={{ color: "#aebbb7", marginTop: 5 }}>
                  If the install option is missing, try Chrome and make sure you are visiting the secure Nexora website.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
