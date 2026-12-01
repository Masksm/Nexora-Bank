import type { ReactNode } from "react";
import { cookies } from "next/headers";
import type { SupportedLocale } from "@/lib/locale";
import { CustomerAppShell } from "@/components/customer-app-shell";
import "./customer-shell.css";

export default async function CustomerDashboardLayout({ children }: { children: ReactNode }) {
  const locale = ((await cookies()).get("nexora_locale")?.value || "en") as SupportedLocale;
  return <CustomerAppShell locale={locale}>{children}</CustomerAppShell>;
}
