import Link from "next/link";
import { cookies } from "next/headers";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock3, FileText, ShieldCheck, ArrowDownLeft, ArrowUpRight, CalendarDays, Landmark, Wallet, CircleX } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import PrintButton from "../../print-button";
import { CopyButton } from "../../copy-button";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

function money(amountMinor: number, currency = "USD", locale: SupportedLocale = "en") {
  return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2 }).format(Math.abs(amountMinor) / 100);
}

export default async function TransactionReceiptPage({ params }: Props) {
  const locale = ((await cookies()).get("nexora_locale")?.value || "en") as SupportedLocale;
  const t = (value: string) => pageText(locale, value);
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: accounts }, { data: profile }] = await Promise.all([
    supabase.from("bank_accounts").select("id,account_number,account_name,currency,status,account_type").eq("user_id", user.id).eq("is_internal", false),
    supabase.from("profiles").select("dashboard_account_id").eq("user_id", user.id).maybeSingle(),
  ]);
  const active = (accounts ?? []).filter(account => account.status === "active");
  const checking = active.filter(account => account.account_type === "checking");
  const primary = checking.find(account => account.id === profile?.dashboard_account_id) ?? checking[0] ?? active[0] ?? null;
  const accountIds = primary ? [primary.id] : [];
  const currentCurrency = String(primary?.currency || "USD").trim().toUpperCase();
  if (!accountIds.length) notFound();

  const { data: entries } = await supabase.from("ledger_entries")
    .select("account_id,amount_minor,currency,created_at")
    .eq("transaction_id", id).in("account_id", accountIds);
  if (!entries?.length) {
    const { data: request } = await supabase.from("external_transfer_requests")
      .select("id,reference,status,beneficiary_name,amount_minor,currency,created_at,admin_reason,bank_name,account_number,destination_country")
      .eq("id", id).eq("user_id", user.id).maybeSingle();
    if (!request) notFound();
    const { data: requestCurrencyHistory } = primary
      ? await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.id })
      : { data: [] };
    const convertedRequest = convertAccountAmountToCurrentCurrency(
      Number(request.amount_minor), request.currency, request.created_at, requestCurrencyHistory ?? [],
    );
    if (convertedRequest.currency !== currentCurrency) notFound();
    const pending = request.status === "pending";
    const declined = request.status === "rejected";
    const status = pending ? t("Pending") : declined ? t("Declined") : t("Approved");
    return <main className="workspace-shell receipt-shell">
      <header className="workspace-header no-print"><Link href="/dashboard/transactions" className="workspace-back"><ArrowLeft size={16}/> {t("Transactions")}</Link><span className="workspace-overline">{t("NEXORA BANK · TRANSACTION RECORD")}</span></header>
      <section className="workspace-intro no-print"><div><span className="workspace-kicker">{t("TRANSACTION DETAILS")}</span><h1>{t("Transfer receipt")}</h1><p>{t("Your transfer request, status and destination details.")}</p></div><PrintButton label={t("Download receipt")}/></section>
      <article className="workspace-panel receipt-card receipt-premium">
        <div className="receipt-brandline"><span className="receipt-brandmark">N</span><div><strong>NEXORA BANK</strong><small>{t("OFFICIAL TRANSACTION RECEIPT")}</small></div><span className="receipt-secure"><ShieldCheck size={14}/> {t("SECURE RECORD")}</span></div>
        <div className={"receipt-hero " + (pending ? "is-pending" : declined ? "is-declined" : "is-approved")}>
          <div className="receipt-hero-top"><span className="receipt-status-icon">{pending ? <Clock3 size={21}/> : declined ? <CircleX size={21}/> : <CheckCircle2 size={21}/>}</span><span className="receipt-status-pill">{status}</span></div>
          <span className="receipt-hero-label">{t("INTERNATIONAL TRANSFER")}</span><strong className="receipt-hero-amount">{money(convertedRequest.amount_minor,currentCurrency,locale)}</strong>
          <span className="receipt-hero-caption">{pending ? t("Awaiting administrator review") : declined ? t("This transfer request was declined") : t("Transfer request approved")}</span>
          <div className="receipt-hero-meta"><span><CalendarDays size={14}/> {new Date(request.created_at).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"})}</span><span><ArrowUpRight size={14}/> {t("To")} {request.beneficiary_name}</span></div>
        </div>
        <section className="receipt-section"><div className="receipt-section-heading"><span>01</span><div><strong>{t("Transfer destination")}</strong><small>{t("Where this transfer was intended to go")}</small></div></div>
          <div className="receipt-beneficiary"><span className="receipt-beneficiary-icon"><Landmark size={20}/></span><div><strong>{request.beneficiary_name}</strong><small>{request.bank_name}</small></div><span className="receipt-country">{request.destination_country}</span></div>
          <div className="receipt-detail-grid"><div><span>{t("BENEFICIARY")}</span><strong>{request.beneficiary_name}</strong></div><div><span>{t("BANK")}</span><strong>{request.bank_name}</strong></div><div><span>{t("DESTINATION COUNTRY")}</span><strong>{request.destination_country}</strong></div><div><span>{t("ACCOUNT NUMBER")}</span><strong>•••• •••• {String(request.account_number ?? "").slice(-4)}</strong></div></div>
        </section>
        <section className="receipt-section"><div className="receipt-section-heading"><span>02</span><div><strong>{t("Transaction information")}</strong><small>{t("Identifiers and processing details")}</small></div></div>
          <div className="receipt-detail-grid"><div className="receipt-reference-field"><span>{t("REFERENCE NUMBER")}</span><strong>{request.reference}</strong><CopyButton value={request.reference} locale={locale}/></div><div><span>{t("REQUEST ID")}</span><strong className="receipt-mono">{request.id}</strong></div><div><span>{t("AMOUNT")}</span><strong>{money(Number(request.amount_minor),request.currency,locale)}</strong></div><div><span>{t("CURRENCY")}</span><strong>{currentCurrency}</strong></div><div><span>{t("SUBMITTED")}</span><strong>{new Date(request.created_at).toLocaleString(locale)}</strong></div><div><span>{t("CURRENT STATUS")}</span><strong>{status}</strong></div>
          {declined && request.admin_reason && <div className="receipt-reason"><span>ADMINISTRATOR&apos;S REASON</span><strong>{request.admin_reason}</strong></div>}</div>
        </section>
        <section className="receipt-section receipt-progress-section"><div className="receipt-section-heading"><span>03</span><div><strong>{t("Processing timeline")}</strong><small>{t("Current progress of this request")}</small></div></div>
          <div className="receipt-timeline"><div className="receipt-timeline-item complete"><span><CheckCircle2 size={15}/></span><div><strong>{t("Request submitted")}</strong><small>{new Date(request.created_at).toLocaleString(locale)}</small></div></div>
          <div className={"receipt-timeline-item " + (pending ? "current" : declined ? "declined" : "complete")}><span>{pending ? <Clock3 size={15}/> : declined ? <CircleX size={15}/> : <CheckCircle2 size={15}/>}</span><div><strong>{pending ? t("Awaiting administrator review") : declined ? t("Request declined") : t("Request approved")}</strong><small>{pending ? t("A decision has not yet been recorded") : declined ? t("The administrator declined this request") : t("The administrator approved this request")}</small></div></div></div>
        </section>
        <div className={"receipt-ledger receipt-outcome " + (pending ? "is-pending" : declined ? "is-declined" : "is-approved")}><div className="receipt-ledger-heading"><FileText size={15}/> {t("IMPORTANT ACCOUNTING NOTE")}</div><p>{pending ? t("This transfer is awaiting administrator review. No amount has been debited from your account at this stage.") : declined ? t("This transfer was declined. No amount was debited from your account.") : t("This transfer request was approved. Approval status does not by itself confirm external bank settlement.")}</p></div>
        <footer className="receipt-footer"><span><ShieldCheck size={14}/> {t("Generated securely by Nexora Bank")}</span><span>{t("Keep this reference for your records")}</span></footer>
      </article>
    </main>;
  }

  const { data: transaction } = await supabase.from("ledger_transactions")
    .select("id,reference,transaction_type,status,description,created_at,posted_at,metadata")
    .eq("id", id).maybeSingle();
  if (!transaction || isNonCustomerActivity(transaction.transaction_type)) notFound();
  const { data: currencyHistory } = primary
    ? await supabase.rpc("get_my_account_currency_history", { p_account_id: primary.id })
    : { data: [] };
  const displayEntries = entries.map(entry => ({
    ...entry,
    ...convertAccountAmountToCurrentCurrency(Number(entry.amount_minor), entry.currency, entry.created_at, currencyHistory ?? []),
  })).filter(entry => entry.currency === currentCurrency);

  const accountById = new Map((accounts ?? []).map(account => [account.id, account]));
  const metadata = transaction.metadata as { review_required?: boolean; review_decision?: string; review_reason?: string; source_account?: string; destination_account_number?: string; scheduled_execution?: boolean; amount_minor?: number; source_currency?: string; destination_currency?: string; destination_amount_minor?: number; exchange_rate?: number; cross_currency_internal?: boolean; account_currency_switch?: boolean; account_consolidation?: boolean; source_amount_minor?: number; conversion_fee_minor?: number } | null;
  const debitEntry = displayEntries.find(entry => Number(entry.amount_minor) < 0);
  const creditEntry = displayEntries.find(entry => Number(entry.amount_minor) > 0);
  const receiptCurrency = (debitEntry ?? creditEntry ?? displayEntries[0])?.currency ?? currentCurrency;
  const incoming = !debitEntry && Boolean(creditEntry);
  const total = Math.abs(Number((debitEntry ?? creditEntry)?.amount_minor ?? metadata?.amount_minor ?? 0));
  const review = metadata?.review_required === true;
  const statusLabel = metadata?.review_decision === "reject" ? t("Declined") : metadata?.review_decision === "approve" ? t("Approved") : review || transaction.status === "pending" ? t("Pending") : t(transaction.status.replaceAll("_", " "));

  return <main className="workspace-shell receipt-shell">
    <header className="workspace-header no-print"><Link href="/dashboard/transactions" className="workspace-back"><ArrowLeft size={16}/> {t("Transactions")}</Link><span className="workspace-overline">{t("NEXORA BANK · TRANSACTION RECORD")}</span></header>
    <section className="workspace-intro no-print"><div><span className="workspace-kicker">{t("TRANSACTION DETAILS")}</span><h1>{t("Transaction receipt")}</h1><p>{t("A detailed record of this account activity.")}</p></div><PrintButton label={t("Download receipt")}/></section>
    <article className="workspace-panel receipt-card receipt-premium">
      <div className="receipt-brandline"><span className="receipt-brandmark">N</span><div><strong>NEXORA BANK</strong><small>{t("OFFICIAL TRANSACTION RECEIPT")}</small></div><span className="receipt-secure"><ShieldCheck size={14}/> {t("SECURE RECORD")}</span></div>
      <div className={"receipt-hero " + (review || transaction.status === "pending" ? "is-pending" : statusLabel.toLowerCase().includes("declin") ? "is-declined" : "is-approved")}>
        <span className="receipt-hero-label">{transaction.description ? t(transaction.description) : t(transaction.transaction_type.replaceAll("_", " "))}</span>
        <strong className="receipt-hero-amount">{incoming ? "+" : "−"}{money(total, receiptCurrency, locale)}</strong>
        <div className="receipt-hero-top"><span className="receipt-status-pill">{statusLabel}</span></div>
        <div className="receipt-hero-meta"><span><CalendarDays size={14}/> {new Date(transaction.created_at).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"})}</span><span>{incoming ? <ArrowDownLeft size={14}/> : <ArrowUpRight size={14}/>} {incoming ? t("Money received") : t("Money sent")}</span></div>
      </div>
      <section className="receipt-section receipt-progress-section"><div className="receipt-section-heading"><span>01</span><div><strong>{t("Transaction progress")}</strong><small>{t("Follow the transaction through Nexora")}</small></div></div>
        <div className="receipt-timeline">
          <div className="receipt-timeline-item complete"><span><CheckCircle2 size={15}/></span><div><strong>{t("Initiated")}</strong><small>{new Date(transaction.created_at).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"})}</small></div></div>
          <div className={"receipt-timeline-item " + (review || transaction.status === "pending" ? "current" : statusLabel.toLowerCase().includes("declin") ? "declined" : "complete")}><span>{review || transaction.status === "pending" ? <Clock3 size={15}/> : statusLabel.toLowerCase().includes("declin") ? <CircleX size={15}/> : <CheckCircle2 size={15}/>}</span><div><strong>{t("Processed by Nexora")}</strong><small>{transaction.posted_at ? new Date(transaction.posted_at).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"}) : t("Awaiting review")}</small></div></div>
          <div className={"receipt-timeline-item " + (transaction.status === "posted" ? "complete" : review || transaction.status === "pending" ? "current" : "declined")}><span>{transaction.status === "posted" ? <CheckCircle2 size={15}/> : transaction.status === "pending" || review ? <Clock3 size={15}/> : <CircleX size={15}/>}</span><div><strong>{incoming ? t("Credited to your account") : t("Account updated")}</strong><small>{transaction.status === "posted" ? t("Posting confirmed") : t("Not yet completed")}</small></div></div>
        </div>
      </section>
      <section className="receipt-section"><div className="receipt-section-heading"><span>02</span><div><strong>{t("Transaction information")}</strong><small>{t("Reference and processing details")}</small></div></div>
        <div className="receipt-detail-grid"><div className="receipt-reference-field"><span>{t("REFERENCE NUMBER")}</span><strong>{transaction.reference}</strong><CopyButton value={transaction.reference} locale={locale}/></div><div><span>{t("TRANSACTION TYPE")}</span><strong>{t(transaction.transaction_type.replaceAll("_", " "))}</strong></div><div><span>{t("DATE & TIME")}</span><strong>{new Date(transaction.created_at).toLocaleString(locale)}</strong></div><div><span>{t("STATUS")}</span><strong>{statusLabel}</strong></div><div><span>{t("POSTING TIME")}</span><strong>{transaction.posted_at ? new Date(transaction.posted_at).toLocaleString(locale) : t("Awaiting approval")}</strong></div><div><span>{t("CURRENCY")}</span><strong>{receiptCurrency}</strong></div>{(metadata?.cross_currency_internal || metadata?.account_currency_switch || metadata?.account_consolidation) && metadata.destination_currency !== metadata.source_currency&&<><div><span>{t("SOURCE AMOUNT")}</span><strong>{money(Number(metadata.source_amount_minor??metadata.amount_minor??0),String(metadata.source_currency??"USD"),locale)}</strong></div><div><span>{t("DESTINATION AMOUNT")}</span><strong>{money(Number(metadata.destination_amount_minor??0),String(metadata.destination_currency??receiptCurrency),locale)}</strong></div><div><span>{t("EXCHANGE RATE")}</span><strong>1 {metadata.source_currency} = {Number(metadata.exchange_rate??1).toLocaleString(undefined,{maximumFractionDigits:6})} {metadata.destination_currency}</strong></div><div><span>{t("CONVERSION FEE")}</span><strong>{money(Number(metadata.conversion_fee_minor??0),String(metadata.source_currency??"USD"),locale)}</strong></div></>}
        {metadata?.scheduled_execution && <div><span>{t("PAYMENT METHOD")}</span><strong>{t("Scheduled transfer")}</strong></div>}{metadata?.review_reason && <div className="receipt-reason"><span>{t("ADMINISTRATOR REASON")}</span><strong>{metadata.review_reason}</strong></div>}</div>
      </section>
      <section className="receipt-section"><div className="receipt-section-heading"><span>03</span><div><strong>{t("Account details")}</strong><small>{t("Accounts affected by this transaction")}</small></div></div>
        <div className="receipt-account-list">{displayEntries.map((entry,index)=>{const account=accountById.get(entry.account_id);const amount=Number(entry.amount_minor);return <div className="receipt-account-row" key={index}><span className="receipt-account-icon"><Wallet size={18}/></span><div className="receipt-account-name"><strong>{account?.account_name ?? t("Account")}</strong><small>{t("Account ending")} {account?.account_number?.slice(-4) ?? "••••"} · {entry.currency}</small></div><strong className={amount>0?"receipt-credit":"receipt-debit"}>{amount>0?"+":"−"}{money(amount,entry.currency,locale)}</strong></div>})}</div>
        <div className="receipt-ledger-total"><span>{t("Transaction amount")}</span><strong>{incoming ? "+" : "−"}{money(total, receiptCurrency, locale)}</strong></div>
      </section>
      <div className="receipt-ledger receipt-outcome"><div className="receipt-ledger-heading"><FileText size={15}/> {t("ACCOUNTING DETAILS")}</div><p>{t("This receipt reflects the account entries recorded for this transaction. Use the reference number above when contacting Nexora Bank support.")}</p></div>
      <footer className="receipt-footer"><span><ShieldCheck size={14}/> {t("Generated securely by Nexora Bank")}</span><span>{t("Keep this reference for your records")}</span></footer>
    </article>
  </main>;
}
