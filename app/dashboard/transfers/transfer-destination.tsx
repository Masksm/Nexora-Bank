"use client";
import Link from "next/link";
import { useEffect,useMemo,useState } from "react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { ArrowUpRight,Globe2,Landmark,ShieldCheck,Wallet,PlusCircle,UserRound,CheckCircle2 } from "lucide-react";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { getInternalTransferStatus,submitTransferWithPin,lookupInternalRecipient } from "./secure-actions";
import { getExternalTransferStatus,submitExternalTransferRequest } from "./international-actions";
import { addBeneficiary } from "../beneficiaries/actions";
import { bankDirectory } from "@/lib/bank-directory";

type Account={account_id:string;account_number:string;account_name:string;status:string;balance_minor:number;currency:string};
type Beneficiary={id:string;beneficiary_name:string;bank_name:string;country_code:string;account_number:string|null;routing_number:string|null;sort_code:string|null;iban:string|null;bic:string|null;verification_status:string};
const countries=[["US","United States"],["NG","Nigeria"],["GB","United Kingdom"],["DE","Germany"],["FR","France"],["NL","Netherlands"],["ES","Spain"],["IE","Ireland"],["AT","Austria"],["BE","Belgium"],["CH","Switzerland"],["PT","Portugal"],["IT","Italy"],["SE","Sweden"],["DK","Denmark"],["FI","Finland"],["NO","Norway"],["PL","Poland"],["GR","Greece"],["LU","Luxembourg"],["CZ","Czechia"],["HU","Hungary"],["RO","Romania"],["BG","Bulgaria"],["HR","Croatia"],["SK","Slovakia"],["SI","Slovenia"],["CY","Cyprus"],["EE","Estonia"],["LV","Latvia"],["LT","Lithuania"],["MT","Malta"],["IS","Iceland"],["LI","Liechtenstein"],["MC","Monaco"],["RS","Serbia"],["TR","Türkiye"],["UA","Ukraine"]];
const ibanCountries=new Set(countries.map(([code])=>code).filter(code=>code!=="US"&&code!=="GB"&&code!=="NG"));
function money(minor:number,locale:SupportedLocale,currency:string){return new Intl.NumberFormat(locale,{style:"currency",currency}).format(minor/100);}
export function TransferDestination({accounts,beneficiaries,locale,preferredAccountId}:{accounts:Account[];beneficiaries:Beneficiary[];locale:SupportedLocale;preferredAccountId:string|null}){
 const router=useRouter();
 const [mode,setMode]=useState<"internal"|"international">("internal");
 const [country,setCountry]=useState("US");
 const [recipientMode,setRecipientMode]=useState<"manual"|"saved">("manual");
 const [beneficiaryId,setBeneficiaryId]=useState("");
 const [sourceId,setSourceId]=useState(accounts.find(a=>a.status==="active"&&a.account_id===preferredAccountId)?.account_id??accounts.find(a=>a.status==="active")?.account_id??accounts[0]?.account_id??"");
 const [bankName,setBankName]=useState("");
 const [recipientName,setRecipientName]=useState("");
 const [accountNumber,setAccountNumber]=useState("");
 const [routingNumber,setRoutingNumber]=useState("");
 const [sortCode,setSortCode]=useState("");
 const [iban,setIban]=useState("");
 const [bic,setBic]=useState("");
 const [amount,setAmount]=useState("");
 const [internalRecipientNumber,setInternalRecipientNumber]=useState("");
 const [recipientLookup,setRecipientLookup]=useState<{accountName:string;currency:string}|null>(null);
 const [recipientLookupBusy,setRecipientLookupBusy]=useState(false);
 const [fxQuote,setFxQuote]=useState<{quoteId:string;rate:number;expiresAt:string}|null>(null);
 const [verification,setVerification]=useState("");
 const [reviewed,setReviewed]=useState(false);
 const [transferBusy,setTransferBusy]=useState(false);
 const [transferMessage,setTransferMessage]=useState("");
 const [internalReview,setInternalReview]=useState<{transactionId:string;reference:string;status:"pending"|"approved"|"rejected";reason:string|null;amount:string;recipient:string;submittedAt:string;sourceCurrency:string;destinationAmountMinor:number;destinationCurrency:string;exchangeRate:number;recipientName:string}|null>(null);
 const [externalBusy,setExternalBusy]=useState(false);
 const [externalMessage,setExternalMessage]=useState("");
 const [showFrozenNotice,setShowFrozenNotice]=useState(false);
 const [externalReview,setExternalReview]=useState<{requestId:string;reference:string;status:"pending"|"approved"|"rejected";reason:string|null;amount:string;recipient:string;bank:string;country:string;submittedAt:string;currency:string}|null>(null);
 const t=(value:string)=>pageText(locale,value),preferredAccount=accounts.find(a=>a.account_id===preferredAccountId)??accounts.find(a=>a.status==="active")??null,preferredAccountRestricted=Boolean(preferredAccount&&(preferredAccount.status==="frozen"||preferredAccount.status==="blocked")),active=accounts.filter(a=>a.status==="active"),selectedSource=active.find(a=>a.account_id===sourceId)??active[0]??null;
 useEffect(()=>{setShowFrozenNotice(preferredAccountRestricted);},[preferredAccountRestricted]);
 const internalTransactionId=internalReview?.transactionId;
 const internalReviewStatus=internalReview?.status;
 useEffect(()=>{
  if(!internalTransactionId||internalReviewStatus!=="pending")return;
  let stopped=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const poll=async()=>{
   const result=await getInternalTransferStatus(internalTransactionId);
   if(stopped)return;
   if(result?.status==="approved"||result?.status==="rejected"){
    setInternalReview(current=>current&&current.transactionId===internalTransactionId?{...current,status:result.status as "approved"|"rejected",reason:result.reason??null}:current);
    return;
   }
   timer=setTimeout(()=>void poll(),1500);
  };
  void poll();
  return()=>{stopped=true;if(timer)clearTimeout(timer);};
 },[internalTransactionId,internalReviewStatus]);
 const externalRequestId=externalReview?.requestId;
 const externalReviewStatus=externalReview?.status;
 useEffect(()=>{
  if(!externalRequestId||externalReviewStatus!=="pending")return;
  let stopped=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const poll=async()=>{
   const result=await getExternalTransferStatus(externalRequestId);
   if(stopped)return;
   if(result?.status==="approved"||result?.status==="rejected"){
    setExternalReview(current=>current&&current.requestId===externalRequestId?{...current,status:result.status as "approved"|"rejected",reason:result.reason??null}:current);
    return;
   }
   timer=setTimeout(()=>void poll(),1500);
  };
  void poll();
  return()=>{stopped=true;if(timer)clearTimeout(timer);};
 },[externalRequestId,externalReviewStatus]);

 const countryRecipients=useMemo(()=>beneficiaries.filter(b=>b.country_code===country),[beneficiaries,country]);
 const bankOptions=useMemo(()=>bankDirectory.filter(bank=>bank.country===country),[country]);
 const chosen=countryRecipients.find(b=>b.id===beneficiaryId)??null;
 const usesIban=ibanCountries.has(country);
 const selectedBeneficiary=recipientMode==="saved"?chosen:null;
 const internationalReady=Boolean(
  active.some(a=>a.account_id===sourceId)&&
  recipientName.trim()&&bankName.trim()&&Number.isFinite(Number(amount))&&Number(amount)>0&&
  (selectedBeneficiary
   ? true
   : country==="US"
    ? /^\d{9}$/.test(routingNumber)&&/^\d{4,17}$/.test(accountNumber)
    : country==="GB"
     ? /^\d{6}$/.test(sortCode)&&/^\d{8}$/.test(accountNumber)
     : country==="NG"
      ? /^\d{10}$/.test(accountNumber)
      : usesIban
       ? /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban.replace(/\s/g,"").toUpperCase())
       : Boolean(accountNumber.trim()||iban.trim())
  )
 );
  function clearRecipient(){setBeneficiaryId("");setBankName("");setRecipientName("");setAccountNumber("");setRoutingNumber("");setSortCode("");setIban("");setBic("");setVerification("");setReviewed(false);}
 function changeCountry(value:string){setCountry(value);clearRecipient();setRecipientMode("manual");}
 function selectBeneficiary(id:string){
  setBeneficiaryId(id);
  const item=countryRecipients.find(b=>b.id===id);
  if(item){setBankName(item.bank_name);setRecipientName(item.beneficiary_name);setAccountNumber(item.account_number||"");setRoutingNumber(item.routing_number||"");setSortCode(item.sort_code||"");setIban(item.iban||"");setBic(item.bic||"");setVerification("");setReviewed(false);}
 }
 async function handleExternalTransferSubmit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(externalBusy)return;
  setExternalBusy(true);setExternalMessage("");
  try{
   const result=await submitExternalTransferRequest(new FormData(event.currentTarget));
   if(result?.status==="submitted"&&result.requestId&&result.reference){
    setExternalMessage("");
    setExternalReview({requestId:result.requestId,reference:result.reference,status:"pending",reason:null,amount,recipient:recipientName,bank:bankName,country:countries.find(([code])=>code===country)?.[1]??country,submittedAt:new Date().toLocaleString(),currency:selectedSource?.currency??active[0]?.currency??""});
   }else if(result?.error){
    setExternalMessage(result.error);
   }
  }catch(error){
   setExternalMessage(error instanceof Error?error.message:"The international transfer request could not be submitted.");
  }finally{
   setExternalBusy(false);
  }
 }
 async function handleInternalRecipientLookup(){
  if(recipientLookupBusy)return;
  setRecipientLookupBusy(true);setTransferMessage("");setRecipientLookup(null);setFxQuote(null);
  try{
   const found=await lookupInternalRecipient(internalRecipientNumber);
   if(found?.error){setTransferMessage(found.error);return;}
   if(!found?.accountName||!found.currency){setTransferMessage("Recipient account could not be verified.");return;}
   setRecipientLookup({accountName:found.accountName,currency:found.currency});
   const sourceCurrency=active.find(a=>a.account_id===sourceId)?.currency??"";
   if(sourceCurrency!==found.currency){
    const response=await fetch("/api/fx/quote",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({base:sourceCurrency,quote:found.currency})});
    const payload=await response.json();
    const quoteId=String(payload.quoteId??payload.quote_id??payload.id??"");
    const rate=Number(payload.rate);
    if(!response.ok||!quoteId||!Number.isFinite(rate)||rate<=0)throw new Error(payload.error||"A live exchange quote could not be created. Try again.");
    setFxQuote({quoteId,rate,expiresAt:String(payload.expiresAt??payload.expires_at??"")});
   }
  }catch(error){setTransferMessage(error instanceof Error?error.message:"Recipient verification failed.");}
  finally{setRecipientLookupBusy(false);}
 }
 async function handleInternalTransferSubmit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(transferBusy)return;
  setTransferBusy(true);setTransferMessage("");
  try{
   const formData=new FormData(event.currentTarget);
   const result=await submitTransferWithPin(formData);
   if(result?.status==="submitted"&&result.transactionId&&result.reference){
    setInternalReview({transactionId:result.transactionId,reference:result.reference,status:"pending",reason:null,amount:String(formData.get("amount")||"0"),recipient:String(formData.get("recipient")||""),submittedAt:new Date().toLocaleString(),sourceCurrency:active.find(a=>a.account_id===sourceId)?.currency??active[0]?.currency??"",destinationAmountMinor:Number(result.destinationAmountMinor??0),destinationCurrency:String(result.destinationCurrency??""),exchangeRate:Number(result.exchangeRate??1),recipientName:String(result.recipientName??recipientLookup?.accountName??"")});
   }else if(result?.error)setTransferMessage(result.error);
  }catch(error){
   setTransferMessage(error instanceof Error?error.message:"The transfer could not be submitted.");
  }finally{
   setTransferBusy(false);
  }
 }
 function reviewDetails(){
  if(!active.some(a=>a.account_id===sourceId)||!recipientName.trim()||!bankName.trim()||!amount||Number(amount)<=0){setVerification("Select an active source account, then complete the recipient name, bank and a valid amount.");return;}
  if(country==="US"&&(!/^\d{9}$/.test(routingNumber)||!/^\d{4,17}$/.test(accountNumber))){setVerification("Enter a valid 9-digit routing number and account number.");return;}
  if(country==="GB"&&(!/^\d{6}$/.test(sortCode)||!/^\d{8}$/.test(accountNumber))){setVerification("Enter a valid 6-digit sort code and 8-digit account number.");return;}
  if(usesIban&&!iban.trim()){setVerification("Enter the recipient IBAN.");return;}
  if(country==="NG"&&(!/^\d{10}$/.test(accountNumber)||!bankName.trim())){setVerification("Enter a 10-digit Nigerian account number and select the bank.");return;}
  setVerification("");setReviewed(true);
 }
 return (<section className="workspace-panel transfer-destination-panel">
  {showFrozenNotice&&preferredAccountRestricted&&<div className="frozen-account-overlay" role="dialog" aria-modal="true" aria-labelledby="frozen-account-title"><div className="frozen-account-dialog"><span className="frozen-account-icon"><ShieldCheck size={25}/></span><span className="workspace-kicker">{t("ACCOUNT SECURITY NOTICE")}</span><h2 id="frozen-account-title">{t("Your account has been frozen")}</h2><p>{t("Transfers cannot be made from this account. Your balance and transaction history remain visible. Please contact customer care for assistance.")}</p><div><Link href="/dashboard/help">{t("Contact customer care")} <ArrowUpRight size={15}/></Link><button type="button" onClick={()=>setShowFrozenNotice(false)}>{t("Continue")}</button></div></div></div>}
  <div className="transfer-mode-switch" role="tablist" aria-label={t("Transfer type")}>
   <button type="button" role="tab" aria-selected={mode==="internal"} className={mode==="internal"?"active":""} onClick={()=>setMode("internal")}><Wallet size={16}/><span><strong>{t("Internal transfer")}</strong><small>{t("Send to another Nexora account")}</small></span></button>
   <button type="button" role="tab" aria-selected={mode==="international"} className={mode==="international"?"active":""} onClick={()=>setMode("international")}><Globe2 size={16}/><span><strong>{t("International transfer")}</strong><small>{t("Prepare a transfer to an overseas bank")}</small></span></button>
  </div>
  {preferredAccountRestricted && <div className="workspace-alert" role="alert"><strong>{t("Your account is frozen")}</strong><p>{t("Transfers are unavailable from this frozen account. Contact customer care for assistance. You can still transfer from another active account.")}</p><Link href="/dashboard/help">{t("Contact customer care")} <ArrowUpRight size={14}/></Link></div>}
  {active.length===0 ? <div className="workspace-alert" role="alert"><strong>{t("No active account available")}</strong><p>{t("You need an active Nexora account before sending a transfer. Your frozen account balance and transaction history remain available.")}</p></div> : mode==="internal" ? (<><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t("NEW PAYMENT")}</span><h2>{t("Transfer details")}</h2></div></div>{active.length?<form onSubmit={handleInternalTransferSubmit} className="transfer-form">
   <label>{t("Pay from")}<select name="account_id" value={sourceId} onChange={e=>{setSourceId(e.target.value);setRecipientLookup(null);setFxQuote(null);}} required>{active.map(a=><option key={a.account_id} value={a.account_id}>{a.account_name} · {a.account_number} · {money(Number(a.balance_minor),locale,a.currency)}</option>)}</select></label>
   <label>{t("Recipient account number")}<input name="recipient" value={internalRecipientNumber} onChange={e=>{setInternalRecipientNumber(e.target.value.replace(/\D/g,"").slice(0,10));setRecipientLookup(null);setFxQuote(null);}} inputMode="numeric" pattern="[0-9]{10}" maxLength={10} placeholder={t("10-digit Nexora account number")} required/></label>
   <button type="button" className="secondary-action" onClick={handleInternalRecipientLookup} disabled={recipientLookupBusy||!/^\d{10}$/.test(internalRecipientNumber)}>{recipientLookupBusy?"Checking…":"Verify recipient and exchange rate"}</button>
   {recipientLookup&&<div className="recipient-name-preview"><span><UserRound size={16}/>{t("Verified Nexora recipient")}</span><strong>{recipientLookup.accountName} · {recipientLookup.currency}</strong></div>}
   {fxQuote&&recipientLookup&&<div className="recipient-name-preview"><span>{t("Live exchange rate")}</span><strong>1 {active.find(a=>a.account_id===sourceId)?.currency} = {fxQuote.rate.toLocaleString(undefined,{maximumFractionDigits:6})} {recipientLookup.currency}</strong><small>{t("No additional conversion fee. Rate locked when submitted.")}</small></div>}
   <label>{t("Amount")} ({active.find(a=>a.account_id===sourceId)?.currency??active[0]?.currency??"—"})<input name="amount" type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={t("250.00")} required/></label>
   {fxQuote&&recipientLookup&&Number(amount)>0&&<div className="recipient-name-preview"><span>{t("Recipient receives")}</span><strong>{money(Math.round(Number(amount)*100*fxQuote.rate),locale,recipientLookup.currency)}</strong></div>}
   <input type="hidden" name="quote_id" value={fxQuote?.quoteId??""}/>
   <label>{t("Description (optional)")}<input name="description" maxLength={160} placeholder={t("What is this transfer for?")}/></label>
   <label>Transaction PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required/></label>
   {transferMessage&&<p className="form-hint" role="status">{transferMessage}</p>}
   <button type="submit" disabled={transferBusy||!recipientLookup||(recipientLookup.currency!==(active.find(a=>a.account_id===sourceId)?.currency??"")&&!fxQuote)}>{transferBusy?"Processing…":t("Review and send transfer")} <ArrowUpRight size={15}/></button>

  </form>:<div className="workspace-alert">{t("You need an active Nexora account before sending an internal transfer.")}</div>}</>) : (<div className="international-transfer-content">
   <div className="international-transfer-heading"><span className="international-transfer-icon"><Globe2 size={22}/></span><div><span className="workspace-kicker">{t("GLOBAL PAYMENTS")}</span><h2>{t("International bank transfer")}</h2><p>{t("Enter recipient bank details manually or choose a saved beneficiary. Saving a new recipient is optional.")}</p></div></div>
   <div className="international-transfer-grid">
    <label>{t("Pay from")}<select value={sourceId} onChange={e=>{setSourceId(e.target.value);setReviewed(false);}} disabled={!active.length}><option value="">{t("Select a source account")}</option>{active.map(a=><option key={a.account_id} value={a.account_id}>{a.account_name} · {a.account_number} · {money(Number(a.balance_minor),locale,a.currency)}</option>)}</select></label>
    <label>{t("Destination country")}<select value={country} onChange={e=>changeCountry(e.target.value)}>{countries.map(([code,name])=><option key={code} value={code}>{t(name)}</option>)}</select></label>
    <div className="recipient-entry-mode"><button type="button" className={recipientMode==="manual"?"active":""} onClick={()=>{setRecipientMode("manual");clearRecipient();}}>{t("Enter details manually")}</button><button type="button" className={recipientMode==="saved"?"active":""} onClick={()=>{setRecipientMode("saved");clearRecipient();}}>{t("Use saved beneficiary")}</button></div>
   </div>
   {recipientMode==="saved"?<div className="international-transfer-grid">
    <label className="international-recipient-select">{t("Saved beneficiary")}<select value={beneficiaryId} onChange={e=>selectBeneficiary(e.target.value)}><option value="">{t("Select a saved recipient")}</option>{countryRecipients.map(b=><option key={b.id} value={b.id}>{b.bank_name} · {b.beneficiary_name}</option>)}</select></label>
    {chosen&&<div className="international-recipient-card"><div className="international-recipient-card-head"><span><Landmark size={17}/>{chosen.bank_name}</span><span className={chosen.verification_status==="verified"?"recipient-verified":"recipient-unverified"}><ShieldCheck size={13}/> {t(chosen.verification_status==="verified"?"Verified · customer confirmed":"Not verified")}</span></div><h3>{chosen.beneficiary_name}</h3><p>{t(countries.find(([code])=>code===chosen.country_code)?.[1]??chosen.country_code)}</p><dl>{chosen.iban&&<div><dt>IBAN</dt><dd>{chosen.iban.slice(0,4)}••••••••{chosen.iban.slice(-4)}</dd></div>}{chosen.account_number&&<div><dt>Account number</dt><dd>••••{chosen.account_number.slice(-4)}</dd></div>}{chosen.routing_number&&<div><dt>Routing number</dt><dd>{chosen.routing_number}</dd></div>}{chosen.sort_code&&<div><dt>Sort code</dt><dd>{chosen.sort_code}</dd></div>}{chosen.bic&&<div><dt>BIC / SWIFT</dt><dd>{chosen.bic}</dd></div>}</dl><Link href="/dashboard/beneficiaries">{t("Manage this beneficiary")} <ArrowUpRight size={14}/></Link></div>}
    {!countryRecipients.length&&<p className="form-hint">{t("No saved beneficiaries exist for this country. Switch to manual entry to continue.")}</p>}
   </div>:<div className="international-transfer-grid">
    <label>{t("Bank name")}<input value={bankName} onChange={e=>{setBankName(e.target.value);setReviewed(false);}} list="international-bank-options" maxLength={120} placeholder={t("Enter or select the recipient bank")}/><datalist id="international-bank-options">{bankOptions.map(bank=><option key={bank.name} value={bank.name}/>)}</datalist></label>
    {country==="NG"&&<label>{t("Account number")}<input value={accountNumber} onChange={e=>setAccountNumber(e.target.value.replace(/\D/g,"").slice(0,10))} inputMode="numeric" maxLength={10} placeholder="10-digit NUBAN account number"/></label>}
    {country==="US"&&<><label>{t("Routing number")}<input value={routingNumber} onChange={e=>setRoutingNumber(e.target.value.replace(/\D/g,"").slice(0,9))} inputMode="numeric" placeholder="9-digit ABA routing number"/></label><label>{t("Account number")}<input value={accountNumber} onChange={e=>setAccountNumber(e.target.value.replace(/\D/g,"").slice(0,17))} inputMode="numeric" placeholder={t("Recipient bank account number")}/></label></>}
    {country==="GB"&&<><label>{t("Sort code")}<input value={sortCode} onChange={e=>setSortCode(e.target.value.replace(/\D/g,"").slice(0,6))} inputMode="numeric" placeholder="6 digits"/></label><label>{t("Account number")}<input value={accountNumber} onChange={e=>setAccountNumber(e.target.value.replace(/\D/g,"").slice(0,8))} inputMode="numeric" placeholder="8 digits"/></label><label>{t("IBAN (optional)")}<input value={iban} onChange={e=>setIban(e.target.value.toUpperCase().replace(/\s/g,""))} autoCapitalize="characters" placeholder="GB…"/></label></>}
    {usesIban&&<label>{t("IBAN")}<input value={iban} onChange={e=>setIban(e.target.value.toUpperCase().replace(/\s/g,""))} autoCapitalize="characters" maxLength={34} placeholder={t("Enter recipient IBAN")}/></label>}
    <label>{t("BIC / SWIFT (optional)")}<input value={bic} onChange={e=>setBic(e.target.value.toUpperCase().replace(/\s/g,"").slice(0,11))} autoCapitalize="characters" placeholder="BIC / SWIFT"/></label>
    <label>{t("Recipient account-holder name")}<input value={recipientName} onChange={e=>{setRecipientName(e.target.value);setVerification("");setReviewed(false);}} maxLength={100} placeholder={t("Full name of the recipient")}/></label>
    <div className="recipient-name-preview"><span><UserRound size={16}/>{t("Recipient")}</span><strong>{recipientName.trim()||t("Recipient name will appear here")}</strong></div>
    <form action={addBeneficiary} className="save-manual-beneficiary">
     <input type="hidden" name="country_code" value={country}/><input type="hidden" name="name" value={recipientName}/><input type="hidden" name="bank_name" value={bankName}/><input type="hidden" name="account_number" value={accountNumber}/><input type="hidden" name="routing_number" value={routingNumber}/><input type="hidden" name="sort_code" value={sortCode}/><input type="hidden" name="iban" value={iban}/><input type="hidden" name="bic" value={bic}/>
     <button type="submit" disabled={!recipientName.trim()||!bankName.trim()}><PlusCircle size={15}/>{t("Save these details as a beneficiary (optional)")}</button>
    </form>
   </div>}
   <div className="international-transfer-actions"><label>{t("Transfer amount")} ({selectedSource?.currency??"—"})<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>{setAmount(e.target.value);setReviewed(false);}} placeholder="250.00"/></label><button type="button" className={internationalReady?"is-ready":"is-incomplete"} aria-label={t("Review transfer details")} onClick={reviewDetails}>{t("Review transfer details")} <ArrowUpRight size={15}/></button></div><div className={`transfer-readiness ${internationalReady?"is-ready":"is-incomplete"}`} aria-live="polite"><span className="transfer-readiness-dot"/>{internationalReady?t("Your transfer details are complete and ready for review."):t("Complete the required recipient and payment details to continue.")}</div>
   {verification&&!reviewed&&<p className="form-hint" role="status">{verification}</p>}
   {reviewed&&<div className="transfer-review-fullscreen" role="dialog" aria-modal="true" aria-labelledby="transfer-review-title"><div className="transfer-review-fullscreen-panel"><div className="transfer-review-fullscreen-header"><span className="workspace-kicker">{t("FINAL REVIEW")}</span><button type="button" onClick={()=>setReviewed(false)} aria-label={t("Close review")}>×</button></div><div className="international-recipient-card"><div className="international-recipient-card-head"><span><CheckCircle2 size={17}/><span id="transfer-review-title">{t("Review transfer")}</span></span></div><h3>{recipientName}</h3><p>{bankName} · {t(countries.find(([code])=>code===country)?.[1]??country)}</p><strong>{money(Math.round(Number(amount)*100),locale,selectedSource?.currency??active[0]?.currency??"USD")}</strong><p>{t("Confirm the recipient and amount, then submit your transfer request for administrator review.")}</p>
    <form onSubmit={handleExternalTransferSubmit} className="external-transfer-submit-form">
     <input type="hidden" name="source_account_id" value={sourceId}/>
     <input type="hidden" name="country" value={country}/>
     <input type="hidden" name="bank_name" value={bankName}/>
     <input type="hidden" name="beneficiary_name" value={recipientName}/>
     <input type="hidden" name="account_number" value={accountNumber}/>
     <input type="hidden" name="routing_number" value={routingNumber}/>
     <input type="hidden" name="sort_code" value={sortCode}/>
     <input type="hidden" name="iban" value={iban}/>
     <input type="hidden" name="bic" value={bic}/>
     <input type="hidden" name="amount" value={amount}/>
     <label>{t("Transaction PIN")}<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required placeholder={t("Enter your six-digit PIN")}/></label>
     {externalMessage&&<p className="form-hint" role="status">{externalMessage}</p>}
     <div><button type="button" className="external-transfer-back" onClick={()=>{setReviewed(false);setExternalMessage("");}}>{t("Edit details")}</button><button type="submit" disabled={externalBusy}>{externalBusy?"Processing…":t("Submit transfer")} <ArrowUpRight size={15}/></button></div>
    </form>
   </div></div></div>}
  </div>)}
  {internalReview&&<div className="external-review-overlay" role="dialog" aria-modal="true" aria-labelledby="internal-review-title">
   <div className="external-review-modal">
    {internalReview.status==="pending"?<div className="external-review-loader" role="status" aria-live="polite"><span className="external-review-spinner"/><h2 id="internal-review-title">{t("Transfer processing")}</h2><p>{t("Your Nexora transfer is being reviewed. This screen updates automatically when the administrator makes a decision.")}</p></div>:internalReview.status==="approved"?<div className="external-review-result"><span className="external-review-result-icon approved"><CheckCircle2 size={26}/></span><h2 id="internal-review-title">{t("Transfer approved")}</h2><p>{t("Your internal transfer has been posted to both Nexora accounts.")}</p><div className="external-transfer-slip"><div><small>{t("STATUS")}</small><strong className="slip-approved">{t("APPROVED")}</strong></div><div><small>{t("AMOUNT")}</small><strong>{money(Math.round(Number(internalReview.amount)*100),locale,internalReview.sourceCurrency)}</strong></div><div><small>{t("RECIPIENT ACCOUNT")}</small><strong>{internalReview.recipientName||internalReview.recipient}</strong></div>{internalReview.destinationCurrency&&internalReview.destinationCurrency!==internalReview.sourceCurrency&&<><div><small>{t("RECIPIENT RECEIVES")}</small><strong>{money(internalReview.destinationAmountMinor,locale,internalReview.destinationCurrency)}</strong></div><div><small>{t("EXCHANGE RATE")}</small><strong>1 {internalReview.sourceCurrency} = {internalReview.exchangeRate.toLocaleString(undefined,{maximumFractionDigits:6})} {internalReview.destinationCurrency}</strong></div></>}<div><small>{t("DATE")}</small><strong>{internalReview.submittedAt}</strong></div></div><button type="button" onClick={()=>{setInternalReview(null);router.refresh();}}>{t("Close")}</button></div>:<div className="external-review-result"><span className="external-review-result-icon declined"><ShieldCheck size={26}/></span><h2 id="internal-review-title">{t("Transfer declined")}</h2><p>{t("Your internal transfer was not approved. No funds were moved.")}</p><div className="external-transfer-slip"><div><small>{t("STATUS")}</small><strong className="slip-rejected">{t("DECLINED")}</strong></div><div><small>{t("AMOUNT")}</small><strong>{money(Math.round(Number(internalReview.amount)*100),locale,internalReview.sourceCurrency)}</strong></div><div><small>{t("RECIPIENT ACCOUNT")}</small><strong>{internalReview.recipientName||internalReview.recipient}</strong></div></div>{internalReview.reason?.trim()&&<div className="external-review-reason"><strong>{t("Reason")}</strong><span>{internalReview.reason.trim()}</span></div>}<button type="button" onClick={()=>{setInternalReview(null);router.refresh();}}>{t("Close")}</button></div>}
    <div className="external-review-reference">Reference: {internalReview.reference}</div>
   </div>
  </div>}
  {externalReview&&<div className="external-review-overlay" role="dialog" aria-modal="true" aria-labelledby="external-review-title">
   <div className="external-review-modal">
    {externalReview.status==="pending"?<div className="external-review-loader" role="status" aria-live="polite"><span className="external-review-spinner"/><h2 id="external-review-title">{t("Transfer processing")}</h2><p>{t("Transfer request is processing. Security bot scanning request and review screen updates automatically.")}</p></div>:externalReview.status==="approved"?<div className="external-review-result"><span className="external-review-result-icon approved"><CheckCircle2 size={26}/></span><h2 id="external-review-title">{t("Transfer approved")}</h2><p>{t("Your transfer request was approved.")}</p><div className="external-transfer-slip"><div><small>{t("STATUS")}</small><strong className="slip-approved">{t("APPROVED")}</strong></div><div><small>{t("AMOUNT")}</small><strong>{money(Math.round(Number(externalReview.amount)*100),locale,externalReview.currency)}</strong></div><div><small>{t("RECIPIENT")}</small><strong>{externalReview.recipient}</strong></div><div><small>{t("BANK")}</small><strong>{externalReview.bank}</strong></div><div><small>{t("COUNTRY")}</small><strong>{externalReview.country}</strong></div><div><small>{t("DATE")}</small><strong>{externalReview.submittedAt}</strong></div></div><button type="button" onClick={()=>setExternalReview(null)}>{t("Close")}</button></div>:<div className="external-review-result"><span className="external-review-result-icon declined"><ShieldCheck size={26}/></span><h2 id="external-review-title">{t("Transfer rejected")}</h2><p>{t("Your transfer request was not approved.")}</p><div className="external-transfer-slip"><div><small>{t("STATUS")}</small><strong className="slip-rejected">{t("REJECTED")}</strong></div><div><small>{t("AMOUNT")}</small><strong>{money(Math.round(Number(externalReview.amount)*100),locale,externalReview.currency)}</strong></div><div><small>{t("RECIPIENT")}</small><strong>{externalReview.recipient}</strong></div><div><small>{t("BANK")}</small><strong>{externalReview.bank}</strong></div><div><small>{t("COUNTRY")}</small><strong>{externalReview.country}</strong></div><div><small>{t("DATE")}</small><strong>{externalReview.submittedAt}</strong></div></div>{externalReview.reason?.trim()&&<div className="external-review-reason"><strong>{t("Reason")}</strong><span>{externalReview.reason.trim()}</span></div>}<button type="button" onClick={()=>setExternalReview(null)}>{t("Close")}</button></div>}
    <div className="external-review-reference">Reference: {externalReview.reference}</div>
   </div>
  </div>}
 </section>);
}
