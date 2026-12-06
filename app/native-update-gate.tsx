"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";

const RELEASE_API = "https://api.github.com/repos/Masksm/Nexora-Bank/releases/latest";
const APK_NAME = "nexora-bank-android.apk";
type State = { status: "checking" } | { status: "current" } | { status: "required"; installed: string; latest: string; downloadUrl: string };

export default function NativeUpdateGate() {
  const [state, setState] = useState<State>({ status: "checking" });
  useEffect(() => {
    let active = true;
    let fallback: ReturnType<typeof setTimeout>;
    const check = async () => {
      if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
        if (active) setState({ status: "current" });
        return;
      }
      fallback = setTimeout(() => { if (active) setState({ status: "current" }); }, 12000);
      try {
        const [appModule, response] = await Promise.all([
          import("@capacitor/app"),
          fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" }),
        ]);
        if (!response.ok) throw new Error("Release check failed");
        const [installed, release] = await Promise.all([appModule.App.getInfo(), response.json()]);
        const match = typeof release?.tag_name === "string" ? release.tag_name.match(/^android-v(\d+)$/) : null;
        const latestBuild = match ? Number(match[1]) : 0;
        const installedBuild = Number(installed.build);
        const asset = Array.isArray(release?.assets) ? release.assets.find((item: { name?: string; browser_download_url?: string }) => item.name === APK_NAME && typeof item.browser_download_url === "string") : null;
        if (!active) return;
        if (latestBuild > 0 && Number.isFinite(installedBuild) && latestBuild > installedBuild && asset?.browser_download_url) {
          setState({ status: "required", installed: installed.version, latest: release.name || "Latest version", downloadUrl: asset.browser_download_url });
        } else setState({ status: "current" });
      } catch { if (active) setState({ status: "current" }); }
      finally { clearTimeout(fallback); }
    };
    void check();
    return () => { active = false; clearTimeout(fallback); };
  }, []);
  if (state.status === "current") return null;
  if (state.status === "checking") {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return null;
    return <div role="status" style={{ position: "fixed", inset: 0, zIndex: 2147483000, display: "grid", placeItems: "center", background: "#07110f", color: "#d9f2e8", fontFamily: "inherit", fontSize: 14 }}>Checking for required Nexora updates…</div>;
  }
  const downloadUrl = state.downloadUrl;
  const download = async () => { const { Browser } = await import("@capacitor/browser"); await Browser.open({ url: downloadUrl }); };
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="nexora-update-title" style={{ position: "fixed", inset: 0, zIndex: 2147483000, display: "grid", placeItems: "center", padding: 22, background: "#07110f", color: "#f5f7f6", fontFamily: "inherit" }}>
      <section style={{ width: "min(440px, 100%)", padding: "28px 23px", borderRadius: 22, border: "1px solid rgba(255,255,255,.13)", background: "#101b19", boxShadow: "0 24px 80px rgba(0,0,0,.4)", textAlign: "center" }}>
        <div aria-hidden="true" style={{ width: 58, height: 58, margin: "0 auto 18px", borderRadius: 17, display: "grid", placeItems: "center", background: "#d9f2e8", color: "#10251e", fontSize: 27, fontWeight: 850 }}>N</div>
        <div style={{ display: "inline-flex", padding: "6px 10px", borderRadius: 99, background: "rgba(242,177,76,.13)", color: "#f2b14c", fontSize: 11, fontWeight: 800, letterSpacing: ".08em" }}>UPDATE REQUIRED</div>
        <h1 id="nexora-update-title" style={{ margin: "14px 0 8px", fontSize: 23, lineHeight: 1.2 }}>Update Nexora to continue</h1>
        <p style={{ margin: "0 auto", maxWidth: 350, color: "#bdc9c5", fontSize: 13.5, lineHeight: 1.65 }}>A newer version of the Nexora Android app is available. You must install this update before you can use the app.</p>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 21, padding: "12px 13px", borderRadius: 12, background: "rgba(255,255,255,.045)", color: "#c9d4d0", fontSize: 12, textAlign: "left" }}><span>Installed: {state.installed}</span><strong style={{ color: "#d9f2e8" }}>Latest: {state.latest}</strong></div>
        <button type="button" onClick={() => void download()} style={{ width: "100%", minHeight: 49, marginTop: 19, border: 0, borderRadius: 12, background: "#d9f2e8", color: "#10251e", fontSize: 14, fontWeight: 800, cursor: "pointer" }}>Download update</button>
        <p style={{ margin: "12px 4px 0", color: "#92a39d", fontSize: 11.5, lineHeight: 1.55 }}>The official APK opens in your browser. Open the downloaded file and approve Android’s installation prompt. Your existing app data is preserved when the update uses the same signing key.</p>
      </section>
    </div>
  );
}