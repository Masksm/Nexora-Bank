"use client";

import { useEffect } from "react";

export default function NativeSplash() {
  useEffect(() => {
    let cancelled = false;
    let hidden = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    const hideNativeSplash = async () => {
      if (cancelled || hidden) return;

      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;

        const { SplashScreen } = await import("@capacitor/splash-screen");
        const finish = () => {
          if (cancelled || hidden) return;
          hidden = true;
          if (fallbackTimer) clearTimeout(fallbackTimer);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              void SplashScreen.hide({ fadeOutDuration: 350 });
            });
          });
        };

        if (document.readyState === "complete") {
          finish();
        } else {
          window.addEventListener("load", finish, { once: true });
          fallbackTimer = setTimeout(finish, 15000);
        }
      } catch {
        // A plugin failure must not break the banking interface.
      }
    };

    void hideNativeSplash();

    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, []);

  return null;
}
