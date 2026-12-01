"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, ShieldCheck } from "lucide-react";
import { consolidateCustomerAccounts } from "../actions";
import type { SupportedLocale } from "@/lib/locale";

type Account = { account_id: string; account_number: string; account_name: string; currency: string; balance_minor: number };
type Quote = { quoteId: string; rate: number };

function money(minor: number, locale: SupportedLocale, currency: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 100);
}

export function AccountConsolidator({ accounts, primaryAccountId, locale }: {
  accounts: Account[]; primaryAccountId: string; locale: SupportedLocale;
}) {
  const router = useRouter();
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const primary = accounts.find(a => a.account_id === primaryAccountId);
  const secondary = accounts.filter(a => a.account_id !== primaryAccountId);

  async function prepare() {
    if (!primary || preparing) return;
    setPreparing(true); setMessage(""); setQuotes({}); setPrepared(false);
    try {
      const next: Record<string, Quote> = {};
      for (const account of secondary) {
        if (Number(account.balance_minor) <= 0 || account.currency === primary.currency) continue;
        const response = await fetch("/api/fx/quote", {
          method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ base: account.currency, quote: primary.currency }),
        });
        const payload = await response.json();
        const quoteId = String(payload.quoteId ?? "");
        const rate = Number(payload.rate);
        if (!response.ok || !quoteId || !Number.isFinite(rate) || rate <= 0) {
          throw new Error(payload.error || "A live exchange quote could not be created. Try again.");
        }
        next[account.account_id] = { quoteId, rate };
      }
      setQuotes(next); setPrepared(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not prepare account consolidation.");
    } finally {
      setPreparing(false);
    }
  }

  async function submit() {
    if (!prepared || busy || !primary) return;
    setBusy(true); setMessage("");
    const form = new FormData();
    form.set("primary_account_id", primary.account_id);
    form.set("quote_ids", JSON.stringify(Object.fromEntries(Object.entries(quotes).map(([id, quote]) => [id, quote.quoteId]))));
    form.set("pin", pin);
    try {
      const result = await consolidateCustomerAccounts(form);
      if (!result.success) { setMessage(result.error || "Consolidation failed."); return; }
      setMessage(`Account consolidation completed. Your account number remains ${result.accountNumber} and your primary currency is ${result.currency}.`);
      setPrepared(false); setPin(""); setQuotes({});
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Account consolidation failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!primary || secondary.length === 0) return null;
  return (
    <section className="account-consolidation-panel">
      <div className="account-consolidation-heading">
        <span className="account-consolidation-icon"><ArrowRightLeft size={19}/></span>
        <div><span className="workspace-kicker">ONE NEXORA ACCOUNT</span><h2>Consolidate your checking accounts</h2>
          <p>Your selected overview account stays as your single account. Other checking balances are converted into its currency and their old accounts are closed without deleting transaction history.</p>
        </div>
      </div>
      <div className="account-consolidation-primary">
        <span>Primary account · {primary.currency}</span>
        <strong>{primary.account_name}</strong>
        <small>{primary.account_number} · {money(Number(primary.balance_minor), locale, primary.currency)}</small>
      </div>
      <div className="account-consolidation-list">
        {secondary.map(account => {
          const quote = quotes[account.account_id];
          const converted = quote ? Math.round(Number(account.balance_minor) * quote.rate) : Number(account.balance_minor);
          return <div className="account-consolidation-item" key={account.account_id}>
            <div><strong>{account.currency} · {account.account_number}</strong><small>{money(Number(account.balance_minor), locale, account.currency)}</small></div>
            {account.currency === primary.currency ? <span>Same currency</span> :
              Number(account.balance_minor) === 0 ? <span>Zero balance · no conversion needed</span> :
              quote ? <span>{money(converted, locale, primary.currency)} · rate {quote.rate.toLocaleString(undefined, { maximumFractionDigits: 6 })}</span> :
              <span>Live quote required</span>}
          </div>;
        })}
      </div>
      <button type="button" className="account-consolidation-prepare" onClick={prepare} disabled={preparing || busy}>
        {preparing ? "Preparing live exchange quotes…" : "Prepare consolidation"}
      </button>
      {prepared && <div className="account-consolidation-confirm">
        <label>Transaction PIN<input value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" type="password" maxLength={6} autoComplete="off" placeholder="Six-digit PIN"/></label>
        <p><ShieldCheck size={15}/> All conversions use the displayed locked rates with no extra conversion fee. Pending transactions or active cards may prevent consolidation.</p>
        <button type="button" onClick={submit} disabled={busy || pin.length !== 6}>{busy ? "Consolidating…" : "Confirm and consolidate accounts"}</button>
      </div>}
      {message && <p className="account-consolidation-message" role="status">{message}</p>}
    </section>
  );
}
