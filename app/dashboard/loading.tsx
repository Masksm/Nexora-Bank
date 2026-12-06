import { cookies } from "next/headers";
import { isLanguagePreference, type SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";

export default async function DashboardLoading() {
  const cookieStore = await cookies();
  const savedLocale = cookieStore.get("nexora_locale")?.value || "en";
  const locale: SupportedLocale = isLanguagePreference(savedLocale) && savedLocale !== "auto" ? savedLocale : "en";
  const t = (value: string) => pageText(locale, value);
  return (
    <main className="nexora-route-loading" aria-busy="true" aria-live="polite">
      <div className="nexora-route-loading-card">
        <span className="nexora-route-spinner" aria-hidden="true" />
        <strong>{t("Loading your Nexora page")}</strong>
        <span>{t("Please wait while your account information is prepared.")}</span>
      </div>
    </main>
  );
}
