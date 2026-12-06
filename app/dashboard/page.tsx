import Link from "next/link";
import { cookies } from "next/headers";
import { getMessages } from "@/lib/messages";
import { pageText } from "@/lib/page-translations";
import { isLanguagePreference, type SupportedLocale } from "@/lib/locale";
import { redirect } from "next/navigation";
import {
  ArrowDownLeft, ArrowUpRight, Contact, CreditCard, FileText, Activity, CalendarClock,
  HelpCircle, LayoutDashboard, LogOut, Plus, Settings, ShieldCheck, Wallet, PiggyBank, Globe,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { setDashboardAccount } from "./actions";
import { BalanceVisibility } from "@/components/balance-visibility";
import { ProfilePhoto } from "@/components/profile-photo";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

export const dynamic = "force-dynamic";

function money(amountMinor: number, currency = "USD", locale: SupportedLocale = "en") {
  return new Intl.NumberFormat(locale, {
    style: "currency", currency, minimumFractionDigits: 2,
  }).format(Math.abs(amountMinor) / 100);
}

function dateLabel(value: string, locale: SupportedLocale = "en") {
  return new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", year: "numeric",
  }).format(new Date(value));
}

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const savedLocale = cookieStore.get("nexora_locale")?.value || "en";
  const locale = (isLanguagePreference(savedLocale) && savedLocale !== "auto" ? savedLocale : "en") as SupportedLocale;
  const messages = getMessages(locale);
  const t = (key: keyof typeof messages) => messages[key];
  const pt = (value: string) => pageText(locale, value);
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) redirect("/login");

  const [{ data: profile }, { data: accounts, error: accountError }, { count: unreadCount }] = await Promise.all([
    supabase.from("profiles").select("first_name,last_name,display_name,dashboard_account_id,avatar_path").eq("user_id", user.id).maybeSingle(),
    supabase.from("account_balances")
      .select("account_id,account_number,account_name,nickname,account_type,currency,status,balance_minor")
      .eq("user_id", user.id),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null),
  ]);

  const avatarUrl = profile?.avatar_path ? supabase.storage.from("profile-photos").getPublicUrl(profile.avatar_path).data.publicUrl : null;
  const displayName = profile?.display_name ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
    user.email?.split("@")[0] || "there";
  const { data: closureRows } = await supabase.from("bank_accounts").select("id,closed_at").eq("user_id", user.id);
  const closedAtById = new Map((closureRows ?? []).map(row => [row.id, row.closed_at]));
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const displayAccounts = (accounts ?? []).filter(account => account.status !== "closed" || (closedAtById.get(account.account_id) && new Date(closedAtById.get(account.account_id) as string).getTime() >= cutoff));
  const primary = displayAccounts.find(account => account.account_id === profile?.dashboard_account_id)
    ?? displayAccounts.find(account => account.status === "active")
    ?? displayAccounts[0]
    ?? null;
  const availableMinor = primary ? Number(primary.balance_minor ?? 0) : 0;
  const accountIds = primary ? [primary.account_id] : [];

  // Load the complete account ledger in bounded pages. The dashboard's monthly
  // totals must not silently become inaccurate after the first 100 records.
  const entries: Array<{ transaction_id: string; account_id: string; amount_minor: number; currency: string; created_at: string }> = [];
  let entriesError: unknown = null;
  if (accountIds.length) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from("ledger_entries")
        .select("transaction_id,account_id,amount_minor,currency,created_at")
        .in("account_id", accountIds)
        .order("created_at", { ascending: false })
        .order("transaction_id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) { entriesError = error; break; }
      entries.push(...(data ?? []));
      if (!data || data.length < pageSize) break;
    }
  }

  const transactionIds = [...new Set(entries.map(entry => entry.transaction_id))];
  const transactions: Array<{ id: string; reference: string; transaction_type: string; status: string; description: string | null; created_at: string; metadata: { review_required?: boolean; review_decision?: string; customer_hidden_account_ids?: string[]; amount_minor?: number; currency?: string; admin_reason?: string | null } | null }> = [];
  let transactionsError: unknown = null;
  // Chunk IDs to keep PostgREST request URLs within practical limits.
  for (let offset = 0; offset < transactionIds.length; offset += 300) {
    const batch = transactionIds.slice(offset, offset + 300);
    const { data, error } = await supabase.from("ledger_transactions")
      .select("id,reference,transaction_type,status,description,created_at,metadata")
      .in("id", batch);
    if (error) { transactionsError = error; break; }
    transactions.push(...(data ?? []));
  }
  const { data: externalRequests, error: externalRequestsError } = await supabase.from("external_transfer_requests")
    .select("id,reference,status,beneficiary_name,amount_minor,currency,created_at,admin_reason,metadata")
    .eq("user_id", user.id).in("status", ["pending", "rejected"]).order("created_at", { ascending: false });
  for (const request of externalRequests ?? []) {
    const requestMetadata = request.metadata as { customer_hidden_account_ids?: string[] } | null;
    if (primary && requestMetadata?.customer_hidden_account_ids?.includes(primary.account_id)) continue;
    transactions.push({ id: request.id, reference: request.reference, transaction_type: "international_transfer",
      status: request.status === "pending" ? "pending" : "declined",
      description: "International transfer to " + request.beneficiary_name, created_at: request.created_at,
      metadata: { review_required: request.status === "pending", amount_minor: Number(request.amount_minor), currency: request.currency, admin_reason: request.admin_reason } });
  }
  transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const { data: currencyHistory, error: currencyHistoryError } = primary
    ? await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.account_id })
    : { data: [], error: null };
  const hiddenHistoryIds = new Set<string>();
  let hiddenHistoryError: unknown = null;
  if (primary && transactionIds.length) {
    for (let offset = 0; offset < transactionIds.length; offset += 300) {
      const batch = transactionIds.slice(offset, offset + 300);
      const { data, error } = await supabase.from("account_history_hidden_transactions")
        .select("transaction_id").eq("account_id", primary.account_id).in("transaction_id", batch);
      if (error) { hiddenHistoryError = error; break; }
      for (const row of data ?? []) hiddenHistoryIds.add(row.transaction_id);
    }
  }
  const customerTransactions = (transactions ?? []).filter(transaction =>
    !isNonCustomerActivity(transaction.transaction_type) && !hiddenHistoryIds.has(transaction.id)
    && !(Array.isArray(transaction.metadata?.customer_hidden_account_ids) && primary && transaction.metadata.customer_hidden_account_ids.includes(primary.account_id))
  );
  const customerTransactionIds = new Set(customerTransactions.map(transaction => transaction.id));
  const transactionById = new Map(customerTransactions.map(transaction => [transaction.id, transaction]));
  const entryByTransaction = new Map<string, { amount_minor: number; currency: string }>();
  for (const entry of entries) {
    if (!customerTransactionIds.has(entry.transaction_id)) continue;
    const converted = convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []);
    if (primary && converted.currency !== primary.currency) continue;
    const current = entryByTransaction.get(entry.transaction_id);
    if (!current || Math.abs(converted.amount_minor) > Math.abs(current.amount_minor)) {
      entryByTransaction.set(entry.transaction_id, converted);
    }
  }
  for (const transaction of customerTransactions) {
    if (transaction.transaction_type === "transfer") {
      const debit = entries.find(entry => entry.transaction_id === transaction.id && Number(entry.amount_minor) < 0);
      if (debit) {
        const converted = convertAccountAmountToCurrentCurrency(Number(debit.amount_minor), debit.currency, debit.created_at, currencyHistory ?? []);
        if (!primary || converted.currency === primary.currency) entryByTransaction.set(transaction.id, converted);
      }
    }
  }
  for (const request of externalRequests ?? []) {
    const converted = convertAccountAmountToCurrentCurrency(-Math.abs(Number(request.amount_minor)), request.currency, request.created_at, currencyHistory ?? []);
    if (!primary || converted.currency === primary.currency) entryByTransaction.set(request.id, converted);
  }
  const recentTransactions = customerTransactions.slice(0, 5);
  const postedIds = new Set(customerTransactions.filter(transaction => transaction.status === "posted").map(transaction => transaction.id));
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthEntries = entries.filter(entry => postedIds.has(entry.transaction_id) && new Date(entry.created_at) >= monthStart)
    .map(entry => convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []))
    .filter(entry => !primary || entry.currency === primary.currency);
  const moneyIn = monthEntries.reduce((sum, entry) => sum + Math.max(0, entry.amount_minor), 0);
  const moneyOut = monthEntries.reduce((sum, entry) => sum + Math.max(0, -entry.amount_minor), 0);
  const activityError = Boolean(entriesError || transactionsError || externalRequestsError || currencyHistoryError || hiddenHistoryError);

  return (
    <div className="dashboard-shell">
      <section className="dashboard-main">
        <header className="dashboard-topbar">
          <div><span className="dashboard-eyebrow">{t("dashboard.eyebrow")}</span><h1>{t("nav.overview")}</h1></div>
          <div className="topbar-right"><span className="secure-indicator"><ShieldCheck size={15}/> {t("dashboard.secureSession")}</span></div>
        </header>

        <div className="dashboard-welcome"><div className="dashboard-welcome-identity"><ProfilePhoto userId={user.id} initialUrl={avatarUrl} locale={locale} /><div><p>{t("dashboard.welcomeEyebrow")}</p><h2>{t("dashboard.greeting")}, {displayName.split(" ")[0]}.</h2><span>{t("dashboard.welcome")}</span></div></div><div className="welcome-date">{new Intl.DateTimeFormat(locale,{weekday:"long",month:"long",day:"numeric"}).format(new Date())}</div></div>

        <section className="dashboard-summary-grid">
          <article className="summary-card balance-card">
            <div className="summary-label">{pt(primary && primary.status !== "active" ? "Account balance" : "Available balance")} <Wallet size={17}/></div>
            <div className="summary-amount"><BalanceVisibility value={primary ? money(availableMinor, primary.currency, locale) : "—"} /></div>
            <div className="summary-foot">{primary ? `${primary.nickname || primary.account_name} · ${primary.currency}` : pt("No active account selected")}</div>
          </article>
          <article className="summary-card">
            <div className="summary-label">{t("dashboard.moneyIn")} <ArrowDownLeft size={17}/></div>
            <div className="summary-amount">{money(moneyIn, primary?.currency ?? "USD", locale)}</div>
            <div className="summary-foot">{t("dashboard.postedCredits")}</div>
          </article>
          <article className="summary-card">
            <div className="summary-label">{t("dashboard.moneyOut")} <ArrowUpRight size={17}/></div>
            <div className="summary-amount">{money(moneyOut, primary?.currency ?? "USD", locale)}</div>
            <div className="summary-foot">{t("dashboard.postedDebits")}</div>
          </article>
        </section>

        <section className="dashboard-content-grid">
          <article className="dashboard-panel account-panel">
            <div className="panel-heading"><div><span className="panel-kicker">{t("dashboard.accounts")}</span><h3>{t("dashboard.accountOverview")}</h3></div><Link href="/dashboard/accounts">{t("dashboard.viewAccounts")} <ArrowUpRight size={15}/></Link></div>
            {accountError ? <p className="dashboard-empty">{t("dashboard.loadingAccounts")}</p> :
              primary ? <div className="account-row"><div className="account-symbol"><Wallet size={19}/></div><div className="account-details"><strong>{primary.nickname || primary.account_name}</strong><span>{primary.account_type} · {primary.account_number}</span></div><div className="account-balance"><BalanceVisibility value={money(Number(primary.balance_minor), primary.currency, locale)} className="account-balance-value" /><span>{primary.status}</span></div></div> :
              <div className="dashboard-empty">{t("dashboard.noAccount")}</div>}
            {primary && <div className="account-card-foot"><span>{t("dashboard.accountNumber")}</span><strong>{primary.account_number}</strong></div>}
            {displayAccounts.length > 1 && <form action={setDashboardAccount} className="overview-account-picker">
              <label htmlFor="overview-account-choice">{pt("Account shown on overview")}</label>
              <div><select id="overview-account-choice" name="account_id" defaultValue={primary?.account_id ?? ""}>
                {displayAccounts.map(account => <option key={account.account_id} value={account.account_id}>{account.nickname || account.account_name} · {account.currency} · {account.account_number} · {account.status}</option>)}
              </select><button type="submit">{pt("Save selection")}</button></div>
            </form>}
          </article>

          <article className="dashboard-panel quick-panel">
            <div className="panel-heading"><div><span className="panel-kicker">{t("dashboard.shortcuts")}</span><h3>{t("dashboard.quickActions")}</h3></div></div>
            <div className="quick-actions">
              <Link href="/dashboard/transfers"><span><ArrowUpRight size={18}/></span>{t("dashboard.sendMoney")}</Link>
              <Link href="/dashboard/beneficiaries"><span><Plus size={18}/></span>{t("dashboard.addBeneficiary")}</Link>
              <Link href="/dashboard/transactions"><span><FileText size={18}/></span>{t("nav.transactions")}</Link>
              <Link href="/dashboard/cards"><span><CreditCard size={18}/></span>{t("dashboard.manageCards")}</Link>
              <Link href="/dashboard/analytics"><span><Activity size={18}/></span>{pt("Spending analytics")}</Link>
              <Link href="/dashboard/scheduled-transfers"><span><CalendarClock size={18}/></span>{pt("Schedule a transfer")}</Link>
              <Link href="/dashboard/savings"><span><PiggyBank size={18}/></span>{pt("Savings goals")}</Link>
            </div>
          </article>
        </section>

        <section className="dashboard-panel activity-panel">
          <div className="panel-heading"><div><span className="panel-kicker">{t("dashboard.activity")}</span><h3>{t("dashboard.recentTransactions")}</h3></div><Link href="/dashboard/transactions">{t("dashboard.viewAll")} <ArrowUpRight size={15}/></Link></div>
          {activityError ? <p className="dashboard-empty">{t("dashboard.loadingActivity")}</p> :
            recentTransactions.length === 0 ? <div className="activity-empty"><div className="empty-icon"><FileText size={21}/></div><strong>{t("dashboard.noTransactions")}</strong><span>{t("dashboard.activityAppears")}</span></div> :
            <div className="dashboard-recent-list">
              {recentTransactions.map(transaction => {
                const entry = entryByTransaction.get(transaction.id);
                const metadata = transaction.metadata as { review_required?: boolean; synthetic_demo?: boolean; amount_minor?: number; currency?: string; review_decision?: string } | null;
                const amount = entry?.amount_minor ?? (metadata?.amount_minor ? -Math.abs(Number(metadata.amount_minor)) : 0);
                const incoming = amount > 0;
                const review = metadata?.review_required === true || transaction.status === "pending";
                const statusLabel = metadata?.review_decision === "reject" || transaction.status === "declined" ? "Declined" : metadata?.review_decision === "approve" ? "Approved" : review ? "Pending" : transaction.status;
                return <Link href={`/dashboard/transactions/${transaction.id}`} className="dashboard-recent-row dashboard-recent-row-link" key={transaction.id}>
                  <span className={incoming ? "recent-transaction-icon incoming" : "recent-transaction-icon"}>{incoming ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</span>
                  <div className="recent-transaction-description"><strong>{pt(transaction.description || transaction.transaction_type.replaceAll("_", " "))}</strong><span>{dateLabel(transaction.created_at, locale)} · Ref {transaction.reference}</span></div>
                  <div className="recent-transaction-amount"><strong className={incoming ? "positive" : ""}>{incoming ? "+" : "−"}{money(amount, entry?.currency ?? metadata?.currency ?? primary?.currency ?? "USD", locale)}</strong><span className={"transaction-status " + (review ? "review" : transaction.status)}>{pt(statusLabel)}</span></div>
                </Link>;
              })}
            </div>}
        </section>

      </section>
    </div>
  );
}
