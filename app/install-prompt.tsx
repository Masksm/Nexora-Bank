"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type NativeRelease = { downloadUrl: string; version: string };

const RELEASE_API = "https://api.github.com/repos/Masksm/Nexora-Bank/releases/latest";
const APK_ASSET_NAME = "nexora-bank-android.apk";

export default function InstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "other">("other");
  const [deferredPrompt, setDeferredPrompt] = useState<InstallPromptEvent | null>(null);
  const [nativeRelease, setNativeRelease] = useState<NativeRelease | null>(null);
  const [releaseChecked, setReleaseChecked] = useState(false);

  useEffect(() => {
    // The Capacitor Android app loads this same website inside its WebView.
    // Do not show a website-install prompt inside the already-installed native app.
    if (Capacitor.isNativePlatform()) return;

    const ua = window.navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    if (!isIOS && !isAndroid) return;

    const isInstalled =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isInstalled) return;

    setPlatform(isIOS ? "ios" : "android");

    let active = true;
    // Chrome on Android can check whether the associated native package is already installed.
    // This prevents the website prompt from returning after the customer installs the APK.
    const showPromptIfNotInstalled = async () => {
      if (isAndroid) {
        const relatedAppsNavigator = window.navigator as Navigator & {
          getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>;
        };
        if (typeof relatedAppsNavigator.getInstalledRelatedApps === "function") {
          try {
            const installedApps = await relatedAppsNavigator.getInstalledRelatedApps();
            if (installedApps.some((app) => app.id === "com.nexorabank.app")) return;
          } catch {
            // If the browser does not support the check, keep the install option available.
          }
        }
      }
      if (active) setVisible(true);
    };
    void showPromptIfNotInstalled();
    if (isAndroid) {
      fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" })
        .then((response) => response.ok ? response.json() : null)
        .then((release) => {
          if (!active) return;
          if (!release || release.draft || release.prerelease) {
            setReleaseChecked(true);
            return;
          }
          const asset = Array.isArray(release.assets)
            ? release.assets.find((item: { name?: string; browser_download_url?: string }) =>
                item.name === APK_ASSET_NAME && typeof item.browser_download_url === "string")
            : null;
          if (asset) setNativeRelease({
            downloadUrl: asset.browser_download_url,
            version: "Latest version",
          });
          setReleaseChecked(true);
        })
        .catch(() => { if (active) setReleaseChecked(true); });
    }

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as InstallPromptEvent);
      // Keep the custom prompt visible; Android's primary action is the native APK.
    };
    const handleInstalled = () => {
      setVisible(false);
      setInstructionsOpen(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    setInstructionsOpen(false);
  };

  const installPwa = async () => {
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
  const isNativeAndroid = platform === "android" && Boolean(nativeRelease);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isNativeAndroid ? "Install Nexora Android app" : "Install Nexora"}
      style={{
        position: "fixed", zIndex: 10000, inset: 0, display: "grid", placeItems: "end center",
        padding: 16, paddingBottom: "max(16px, env(safe-area-inset-bottom))",
        background: "rgba(3, 12, 9, .58)", backdropFilter: "blur(5px)",
        fontFamily: "inherit",
      }}
    >
      <section style={{
        position: "relative", width: "min(460px, 100%)", padding: "21px 19px 17px",
        border: "1px solid rgba(255,255,255,.14)", borderRadius: 20,
        background: "#101b19", color: "#f5f7f6", boxShadow: "0 22px 70px rgba(0,0,0,.4)",
      }}>
        <button
          type="button" aria-label="Dismiss install prompt" onClick={dismiss}
          style={{ position: "absolute", top: 10, right: 12, border: 0, background: "transparent",
            color: "#aebbb7", fontSize: 24, padding: 4, cursor: "pointer" }}
        >×</button>

        <div style={{ display: "flex", alignItems: "center", gap: 13, paddingRight: 22 }}>
          <div aria-hidden="true" style={{
            width: 49, height: 49, flex: "0 0 49px", display: "grid", placeItems: "center",
            borderRadius: 14, background: "#d9f2e8", color: "#10251e", fontWeight: 800, fontSize: 21,
          }}>N</div>
          <div>
            <div style={{ fontWeight: 750, fontSize: 17 }}>
              {isNativeAndroid ? "Get the Nexora Android app" : "Install Nexora"}
            </div>
            <div style={{ color: "#bdc9c5", fontSize: 12.5, lineHeight: 1.5, marginTop: 4 }}>
              {isNativeAndroid
                ? "Install the official Android app for a dedicated mobile experience."
                : "Add Nexora to your phone for quick access from your home screen."}
            </div>
          </div>
        </div>

        {isNativeAndroid && nativeRelease ? (
          <>
            <a
              href={nativeRelease.downloadUrl}
              onClick={dismiss}
              download
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", width: "100%",
                minHeight: 47, marginTop: 17, borderRadius: 11, background: "#d9f2e8",
                color: "#10251e", fontWeight: 750, fontSize: 14, textDecoration: "none",
              }}
            >Download and install · {nativeRelease.version}</a>
            <p style={{ margin: "11px 2px 0", color: "#aebbb7", fontSize: 11, lineHeight: 1.55 }}>
              Android will ask you to confirm the APK installation. Only install Nexora packages downloaded from this official release.
            </p>
          </>
        ) : platform === "android" && !releaseChecked ? (
          <div style={{ marginTop: 17, minHeight: 47, display: "grid", placeItems: "center", color: "#d9f2e8", fontSize: 13 }}>
            Preparing the official Android download…
          </div>
        ) : (
          <>
            <button
              type="button" onClick={installPwa}
              style={{
                width: "100%", marginTop: 15, minHeight: 45, border: 0, borderRadius: 11,
                background: "#d9f2e8", color: "#10251e", fontWeight: 750, fontSize: 14, cursor: "pointer",
              }}
            >{deferredPrompt ? "Install app" : "How to install"}</button>

            {instructionsOpen && (
              <div style={{ marginTop: 12, color: "#e0e8e5", fontSize: 13, lineHeight: 1.6 }}>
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
                    <div style={{ color: "#aebbb7", marginTop: 6 }}>
                      The native Android download will appear here when an official signed release is published. The web app remains installable in the meantime.
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
        <button type="button" onClick={dismiss} style={{
          display: "block", margin: "12px auto 0", padding: "7px 12px", border: 0,
          background: "transparent", color: "#aebbb7", fontSize: 12, cursor: "pointer",
        }}>Maybe later</button>
      </section>
    </div>
  );
}
