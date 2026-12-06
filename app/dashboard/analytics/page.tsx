import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, Activity } from "lucide-react";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { createClient } from "@/lib/supabase/server";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

export const dynamic = "force-dynamic";

function money(minor: number, locale: SupportedLocale, currency: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
}
function category(type: string, description: string | null) {
  const value = (type + " " + (description || "")).toLowerCase();
  if (value.includes("bill") || value.includes("electric") || value.includes("utility")) return "Bills & utilities";
  if (value.includes("card")) return "Card spending";
  if (value.includes("fee") || value.includes("charge")) return "Fees";
  if (value.includes("transfer")) return "Transfers";
  if (value.includes("deposit") || value.includes("credit")) return "Deposits";
  return "Other activity";
}

export default async function AnalyticsPage() {
  const locale = ((await cookies()).get("nexora_locale")?.value || "en") as SupportedLocale;
  const t = (value: string) => pageText(locale, value);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: accounts, error: accountError }, { data: profile }] = await Promise.all([
    supabase.from("bank_accounts").select("id,currency,status,account_type,closed_at").eq("user_id", user.id).eq("is_internal", false),
    supabase.from("profiles").select("dashboard_account_id").eq("user_id", user.id).maybeSingle(),
  ]);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const availableAccounts = (accounts ?? []).filter(account => account.status !== "closed" || (account.closed_at && new Date(account.closed_at).getTime() >= cutoff));
  const checkingAccounts = availableAccounts.filter(account => account.account_type === "checking");
  const primary = checkingAccounts.find(account => account.id === profile?.dashboard_account_id)
    ?? checkingAccounts.find(account => account.status === "active")
    ?? checkingAccounts[0]
    ?? availableAccounts.find(account => account.status === "active")
    ?? availableAccounts[0]
    ?? null;
  const selectedCurrency = String(primary?.currency || "USD").trim().toUpperCase();
  const accountIds = primary ? [primary.id] : [];

  const entries: Array<{ transaction_id: string; account_id: string; amount_minor: number; currency: string; created_at: string }> = [];
  let failed = Boolean(accountError);
  if (accountIds.length && !failed) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("ledger_entries")
        .select("transaction_id,account_id,amount_minor,currency,created_at")
        .in("account_id", accountIds).order("created_at", { ascending: false }).range(offset, offset + 999);
      if (error) { failed = true; break; }
      entries.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
  }

  const { data: currencyHistory, error: historyError } = primary
    ? await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.id })
    : { data: [], error: null };
  if (historyError) failed = true;

  const { data: hiddenHistoryRows, error: hiddenHistoryError } = primary
    ? await supabase.from("account_history_hidden_transactions").select("transaction_id").eq("account_id", primary.id)
    : { data: [], error: null };
  if (hiddenHistoryError) failed = true;
  const hiddenHistoryIds = new Set((hiddenHistoryRows ?? []).map(row => row.transaction_id));
  const ids = [...new Set(entries.map(entry => entry.transaction_id))];
  const transactions: Array<{ id: string; transaction_type: string; status: string; description: string | null; created_at: string; metadata: { customer_hidden_account_ids?: string[] } | null }> = [];
  for (let offset = 0; offset < ids.length && !failed; offset += 300) {
    const { data, error } = await supabase.from("ledger_transactions")
      .select("id,transaction_type,status,description,created_at,metadata").in("id", ids.slice(offset, offset + 300));
    if (error) { failed = true; break; }
    transactions.push(...(data ?? []));
  }

  const tx = new Map(transactions.map(item => [item.id, item]));
  const posted = entries.filter(entry => {
    const transaction = tx.get(entry.transaction_id);
    return transaction?.status === "posted" && !isNonCustomerActivity(transaction.transaction_type) && !hiddenHistoryIds.has(entry.transaction_id) && !(Array.isArray(transaction.metadata?.customer_hidden_account_ids) && primary && transaction.metadata.customer_hidden_account_ids.includes(primary.id));
  }).map(entry => ({
    ...entry,
    ...convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []),
  })).filter(entry => entry.currency === selectedCurrency);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthEntries = posted.filter(entry => new Date(entry.created_at) >= monthStart);
  const income = monthEntries.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount_minor)), 0);
  const spending = monthEntries.reduce((sum, entry) => sum + Math.max(0, -Number(entry.amount_minor)), 0);

  const categories = new Map<string, number>();
  for (const entry of posted) {
    if (Number(entry.amount_minor) >= 0) continue;
    const transaction = tx.get(entry.transaction_id);
    const name = category(transaction?.transaction_type || "", transaction?.description || null);
    categories.set(name, (categories.get(name) || 0) + Math.abs(Number(entry.amount_minor)));
  }
  const sortedCategories = [...categories.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxCategory = Math.max(1, ...sortedCategories.map(([, value]) => value));
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (5 - index));
    return { key: date.getFullYear() + "-" + date.getMonth(), label: date.toLocaleDateString(locale, { month: "short" }), start: new Date(date.getFullYear(), date.getMonth(), 1), end: new Date(date.getFullYear(), date.getMonth() + 1, 1) };
  });
  const trend = months.map(month => {
    const rows = posted.filter(entry => {
      const date = new Date(entry.created_at);
      return date >= month.start && date < month.end;
    });
    return { ...month, in: rows.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount_minor)), 0), out: rows.reduce((sum, entry) => sum + Math.max(0, -Number(entry.amount_minor)), 0) };
  });
  const maxTrend = Math.max(1, ...trend.flatMap(month => [month.in, month.out]));

  return <main className="workspace-shell">
    <header className="workspace-header"><Link href="/dashboard" className="workspace-back"><ArrowLeft size={16}/> {t("Overview")}</Link><span className="workspace-overline">{t("NEXORA BANK · INSIGHTS")}</span></header>
    <section className="workspace-intro"><div><span className="workspace-kicker">{t("YOUR MONEY, AT A GLANCE")}</span><h1>{t("Spending analytics")}</h1><p>{t("Understand how money moves across your account.")}</p></div><Link href="/dashboard/statements" className="workspace-download">{t("View statements")}</Link></section>
    {failed ? <div className="workspace-alert">{t("We couldn’t load complete account activity. Refresh and try again.")}</div> : <>
      <div className="analytics-currency-filter"><span>{t("Your preferred account currency")}</span><strong>{selectedCurrency}</strong><small>{t("All historical activity is displayed in this currency using the rates recorded when you changed it.")}</small></div>
      <section className="analytics-summary">
        <article className="analytics-stat"><span>{t("This month · Money in")}</span><strong>{money(income, locale, selectedCurrency)}</strong><small><ArrowDownLeft size={14}/> {t("Posted credits")}</small></article>
        <article className="analytics-stat"><span>{t("This month · Money out")}</span><strong>{money(spending, locale, selectedCurrency)}</strong><small><ArrowUpRight size={14}/> {t("Posted debits")}</small></article>
        <article className="analytics-stat"><span>{t("This month · Net movement")}</span><strong className={income - spending >= 0 ? "positive" : ""}>{money(income - spending, locale, selectedCurrency)}</strong><small>{t("Credits less debits")}</small></article>
      </section>
      <section className="analytics-grid">
        <article className="workspace-panel analytics-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t("SIX-MONTH VIEW")}</span><h2>{t("Income and spending")}</h2></div></div>
          <div className="trend-chart">{trend.map(month => <div className="trend-column" key={month.key}><div className="trend-bars"><span className="trend-in" style={{ height: Math.max(2, month.in / maxTrend * 100) + "%" }}/><span className="trend-out" style={{ height: Math.max(2, month.out / maxTrend * 100) + "%" }}/></div><small>{month.label}</small></div>)}</div>
          <div className="analytics-legend"><span><i className="legend-in"/> {t("Money in")}</span><span><i className="legend-out"/> {t("Money out")}</span></div>
        </article>
        <article className="workspace-panel analytics-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t("POSTED DEBITS")}</span><h2>{t("Spending categories")}</h2></div></div>
          {sortedCategories.length ? <div className="category-list">{sortedCategories.map(([name, value]) => <div className="category-row" key={name}><div><strong>{name}</strong><b>{money(value, locale, selectedCurrency)}</b></div><span className="category-track"><i style={{ width: value / maxCategory * 100 + "%" }}/></span></div>)}</div> : <div className="workspace-empty"><Activity size={24}/><p>{t("Spending categories will appear after posted debits are recorded.")}</p></div>}
        </article>
      </section>
    </>}
  </main>;
}
