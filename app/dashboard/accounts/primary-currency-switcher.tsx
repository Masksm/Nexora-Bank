"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, CheckCircle2, LoaderCircle, RefreshCw, ShieldCheck } from "lucide-react";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";

const currencies = ["USD","EUR","GBP","NGN","CAD","AUD","CHF","SGD","ZAR"] as const;
type Quote = { quoteId:string; base:string; quote:string; rate:number; expiresAt:string; source?:string; indicative?:boolean };
type Props = { accountId:string; currency:string; balanceMinor:number; locale:SupportedLocale };

function money(minor:number,currency:string,locale:SupportedLocale){
  return new Intl.NumberFormat(locale,{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(minor/100);
}

export function PrimaryCurrencySwitcher({accountId,currency,balanceMinor,locale}:Props){
  const router=useRouter();
  const [target,setTarget]=useState(currency);
  const [quote,setQuote]=useState<Quote|null>(null);
  const [pin,setPin]=useState("");
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const t=(value:string)=>pageText(locale,value);
  const destinationMinor=quote?Math.floor((balanceMinor*quote.rate)+0.5):0;

  async function getQuote(){
    if(target===currency){setMessage(t("Choose a different primary currency."));return;}
    setLoading(true);setMessage("");setQuote(null);
    try{
      const response=await fetch("/api/fx/quote",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({base:currency,quote:target})});
      const payload=await response.json();
      if(!response.ok)throw new Error(payload?.error||t("A live exchange quote is temporarily unavailable."));
      setQuote(payload as Quote);
    }catch(error){
      setMessage(error instanceof Error?error.message:t("A live exchange quote is temporarily unavailable."));
    }finally{setLoading(false);}
  }

  async function confirmSwitch(){
    if(!quote||!/^\d{6}$/.test(pin))return;
    setSaving(true);setMessage("");
    try{
      const form=new FormData();
      form.set("account_id",accountId);
      form.set("quote_id",quote.quoteId);
      form.set("pin",pin);
      const {switchPrimaryCurrency}=await import("../actions");
      const result=await switchPrimaryCurrency(form);
      if(!result?.success)throw new Error(result?.error||t("The currency change could not be completed."));
      setQuote(null);setPin("");setMessage(t("Your account currency has been changed successfully."));
      router.refresh();
    }catch(error){
      setQuote(null);
      setMessage(error instanceof Error?error.message:t("The currency change could not be completed."));
    }finally{setSaving(false);}
  }

  return <section className="primary-currency-switcher">
    <div className="primary-currency-heading">
      <span className="primary-currency-icon"><ArrowLeftRight size={17}/></span>
      <div><strong>{t("Change primary currency")}</strong><p>{t("Convert your entire account balance while keeping the same account number.")}</p></div>
    </div>
    <div className="primary-currency-controls">
      <label>{t("New primary currency")}
        <select value={target} onChange={event=>{setTarget(event.target.value);setQuote(null);setMessage("");}}>
          {currencies.map(code=><option key={code} value={code}>{code}</option>)}
        </select>
      </label>
      <button type="button" className="primary-currency-quote" onClick={getQuote} disabled={loading||saving||target===currency}>
        {loading?<LoaderCircle size={16} className="spin"/>:<RefreshCw size={16}/>} {t("Get live quote")}
      </button>
    </div>
    {quote&&<div className="primary-currency-preview">
      <div className="primary-currency-preview-line"><span>{t("Current balance")}</span><strong>{money(balanceMinor,currency,locale)}</strong></div>
      <div className="primary-currency-preview-line"><span>{t("Live exchange rate")}</span><strong>1 {currency} = {quote.rate.toLocaleString(locale,{maximumFractionDigits:8})} {target}</strong></div>
      <div className="primary-currency-preview-line"><span>{t("Conversion fee")}</span><strong>{money(0,target,locale)}</strong></div>
      <div className="primary-currency-result"><span>{t("New account balance")}</span><strong>{money(destinationMinor,target,locale)}</strong></div>
      <p>{t("The quoted rate is indicative and expires shortly. Confirming this change converts the entire balance. Future currency changes use a new live rate.")}</p>
      <label>{t("Six-digit transaction PIN")}<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={event=>setPin(event.target.value.replace(/\D/g,"").slice(0,6))} placeholder="••••••"/></label>
      <button type="button" className="primary-currency-confirm" disabled={saving||pin.length!==6} onClick={confirmSwitch}>
        {saving?<LoaderCircle size={16} className="spin"/>:<ShieldCheck size={16}/>} {t("Confirm currency change")}
      </button>
    </div>}
    {message&&<div className={message===t("Your account currency has been changed successfully.")?"primary-currency-message success":"primary-currency-message"}>{message===t("Your account currency has been changed successfully.")&&<CheckCircle2 size={16}/>} {message}</div>}
  </section>;
}
