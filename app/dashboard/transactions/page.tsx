import Link from "next/link";
import { cookies } from "next/headers";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { redirect } from "next/navigation";
import { ArrowLeft, Download, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import TransactionHistory from "./transaction-history";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

export const dynamic = "force-dynamic";

export default async function TransactionsPage() {
  const locale = ((await cookies()).get("nexora_locale")?.value || "en") as SupportedLocale;
  const t = (value: string) => pageText(locale, value);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: accounts, error: accountError }, { data: profile }] = await Promise.all([
    supabase.from("bank_accounts").select("id,account_number,currency,status,account_type,closed_at").eq("user_id", user.id).eq("is_internal", false),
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
  const accountIds = primary ? [primary.id] : [];
  const currentCurrency = String(primary?.currency || "USD").trim().toUpperCase();
  const { data: currencyHistory, error: currencyHistoryError } = primary
    ? await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.id })
    : { data: [], error: null };

  // Read the ledger in pages. Supabase's default response cap must never silently
  // turn a customer's older history into missing records.
  const allEntries: Array<{ transaction_id: string; account_id: string; amount_minor: number; currency: string; created_at: string }> = [];
  let entriesError: unknown = accountError || currencyHistoryError;
  if (!accountError && accountIds.length) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from("ledger_entries")
        .select("transaction_id,account_id,amount_minor,currency,created_at")
        .in("account_id", accountIds)
        .order("created_at", { ascending: false })
        .order("transaction_id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) { entriesError = error; break; }
      allEntries.push(...(data ?? []));
      if (!data || data.length < pageSize) break;
    }
  }

  const transactionIds = [...new Set(allEntries.map((entry) => entry.transaction_id))];
  const { data: hiddenHistoryRows, error: hiddenHistoryError } = primary
    ? await supabase.from("account_history_hidden_transactions").select("transaction_id").eq("account_id", primary.id)
    : { data: [], error: null };
  if (hiddenHistoryError) entriesError = hiddenHistoryError;
  const hiddenHistoryIds = new Set((hiddenHistoryRows ?? []).map(row => row.transaction_id));
  const allTransactions: Array<{
    id: string; reference: string; transaction_type: string; status: string;
    description: string | null; created_at: string; metadata: { review_required?: boolean; review_decision?: string; customer_hidden_account_ids?: string[]; account_currency_switch?: boolean; account_consolidation?: boolean; destination_amount_minor?: number; destination_currency?: string } | null;
  }> = [];
  let transactionsError: unknown = null;
  // Chunk .in() requests to avoid oversized PostgREST URLs for long histories.
  for (let offset = 0; offset < transactionIds.length; offset += 300) {
    const batch = transactionIds.slice(offset, offset + 300);
    const { data, error } = await supabase.from("ledger_transactions")
      .select("id,reference,transaction_type,status,description,created_at,metadata")
      .in("id", batch);
    if (error) { transactionsError = error; break; }
    allTransactions.push(...(data ?? []));
  }

  const entryByTransaction = new Map<string, { amount_minor: number; currency: string }>();
  for (const entry of allEntries) {
    const converted = convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []);
    if (converted.currency !== currentCurrency) continue;
    const current = entryByTransaction.get(entry.transaction_id);
    if (!current || Math.abs(converted.amount_minor) > Math.abs(current.amount_minor)) {
      entryByTransaction.set(entry.transaction_id, converted);
    }
  }

  const { data: externalRequests, error: externalRequestsError } = await supabase.from("external_transfer_requests")
    .select("id,reference,status,beneficiary_name,amount_minor,currency,created_at,metadata")
    .eq("user_id", user.id).eq("source_account_id", primary?.id ?? "00000000-0000-0000-0000-000000000000").in("status", ["pending", "rejected"]);
  for (const transaction of allTransactions) {
    if (hiddenHistoryIds.has(transaction.id) || (Array.isArray(transaction.metadata?.customer_hidden_account_ids) && primary && transaction.metadata.customer_hidden_account_ids.includes(primary.id))) continue;
    if (transaction.transaction_type === "transfer") {
      const debit = allEntries.find(entry => entry.transaction_id === transaction.id && Number(entry.amount_minor) < 0);
      if (debit) {
        const converted = convertAccountAmountToCurrentCurrency(Number(debit.amount_minor), debit.currency, debit.created_at, currencyHistory ?? []);
        if (converted.currency === currentCurrency) entryByTransaction.set(transaction.id, converted);
      }
    }
  }
  const failed = Boolean(entriesError || transactionsError || externalRequestsError);
  const history = allTransactions
    .filter(transaction => !isNonCustomerActivity(transaction.transaction_type) && !hiddenHistoryIds.has(transaction.id) && !(Array.isArray(transaction.metadata?.customer_hidden_account_ids) && primary && transaction.metadata.customer_hidden_account_ids.includes(primary.id)))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(transaction => {
      const entry = entryByTransaction.get(transaction.id);
      return {
        id: transaction.id,
        reference: transaction.reference,
        transaction_type: transaction.transaction_type,
        status: transaction.status,
        description: transaction.description,
        created_at: transaction.created_at,
        review_required: transaction.metadata?.review_required === true,
        review_decision: transaction.metadata?.review_decision ?? null,
        amount_minor: entry?.amount_minor ?? 0,
        currency: entry?.currency ?? currentCurrency,
      };
    });
  for (const request of (externalRequests ?? []).filter(request => !(Array.isArray(request.metadata?.customer_hidden_account_ids) && primary && request.metadata.customer_hidden_account_ids.includes(primary.id)))) {
    const converted = convertAccountAmountToCurrentCurrency(-Math.abs(Number(request.amount_minor)), request.currency, request.created_at, currencyHistory ?? []);
    if (converted.currency !== currentCurrency) continue;
    history.push({
      id: request.id, reference: request.reference, transaction_type: "international_transfer",
      status: request.status === "pending" ? "pending" : "declined",
      description: "International transfer to " + request.beneficiary_name,
      created_at: request.created_at, review_required: request.status === "pending", review_decision: null,
      amount_minor: converted.amount_minor, currency: currentCurrency,
    });
  }
  history.sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  history.splice(1000);

  return (
    <main className="workspace-shell">
      <header className="workspace-header"><Link href="/dashboard" className="workspace-back"><ArrowLeft size={16}/> {t("Overview")}</Link><span className="workspace-overline">{t("NEXORA BANK · PERSONAL")}</span></header>
      <section className="workspace-intro"><div><span className="workspace-kicker">{t("A CLEAR RECORD")}</span><h1>{t("Transactions")}</h1><p>{t("Review all activity recorded against your accounts.")}</p></div></section>
      <section className="workspace-panel">
        <div className="workspace-panel-heading"><div><span className="workspace-kicker">{t("ACCOUNT ACTIVITY")}</span><h2>{t("Transaction history")}</h2></div><div className="transaction-tools"><span className="workspace-count">{history.length} {t("records")}</span><Link href="/dashboard/statements" className="workspace-download"><FileText size={14}/> {t("Statements")}</Link><Link href="/dashboard/transactions/export" className="workspace-download"><Download size={14}/> {t("Export CSV")}</Link></div></div>
        {failed ? <div className="workspace-alert">{t("We couldn’t load the complete transaction history. Please refresh and try again.")}</div> :
          history.length === 0 ? <div className="workspace-empty"><FileText size={25}/><h2>{t("No transactions yet")}</h2><p>{t("Once a transaction is posted, it will appear here.")}</p></div> :
          <TransactionHistory transactions={history} locale={locale}/>}
      </section>
    </main>
  );
}
