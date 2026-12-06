import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isLanguagePreference, type SupportedLocale } from "@/lib/locale";
import PwaRegister from "./pwa-register";
import InstallPrompt from "./install-prompt";
import NativeSplash from "./native-splash";
import PwaLaunchScreen from "./pwa-launch-screen";
import NativeUpdateGate from "./native-update-gate";
import ClientErrorReporter from "./client-error-reporter";
import "./globals.css";
import "./pwa-launch-screen.css";
import "./theme.css";
import "./auth.css";
import "./dashboard/dashboard.css";
import "./dashboard/workspace.css";
import "./admin/admin.css";

export const metadata: Metadata = {
  title: "Nexora Bank | Banking, made clear",
  description: "A modern digital banking experience.",
  applicationName: "Nexora Bank",
  manifest: "/manifest.webmanifest",
  themeColor: "#07110f",
  appleWebApp: {
    capable: true,
    title: "Nexora",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [{ url: "/nexora-icon.svg", type: "image/svg+xml" }],
    shortcut: ["/nexora-icon.svg"],
    apple: [{ url: "/nexora-icon.svg", type: "image/svg+xml" }],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const cookieStore = await cookies();
  const savedLocale = cookieStore.get("nexora_locale")?.value || "en";
  const theme = cookieStore.get("nexora_theme")?.value === "dark" ? "dark" : "light";
  const locale: SupportedLocale = isLanguagePreference(savedLocale) && savedLocale !== "auto"
    ? savedLocale
    : "en";

  return (
    <html lang={locale} data-theme={theme}>
      <body>
        <ClientErrorReporter />
        <NativeUpdateGate />
        <NativeSplash />
        <PwaLaunchScreen />
        <PwaRegister />
        <InstallPrompt />
        {children}
      </body>
    </html>
  );
}
