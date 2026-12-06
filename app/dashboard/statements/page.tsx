import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { createClient } from "@/lib/supabase/server";
import PrintButton from "../print-button";
import { convertAccountAmountToCurrentCurrency, isNonCustomerActivity } from "@/lib/account-currency-display";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ from?: string; to?: string }> };
function money(minor:number,locale:SupportedLocale,currency:string){return new Intl.NumberFormat(locale,{style:"currency",currency}).format(minor/100);}

export default async function StatementsPage({searchParams}:Props){
  const locale=((await cookies()).get("nexora_locale")?.value||"en") as SupportedLocale;
  const t=(value:string)=>pageText(locale,value);
  const params=await searchParams;
  const validDate=(value?:string)=>{
    if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed=new Date(value+"T00:00:00.000Z");
    return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
  };
  const from=validDate(params.from)?params.from!:null;
  const to=validDate(params.to)?params.to!:null;
  const invalidRange=Boolean((params.from&&!validDate(params.from))||(params.to&&!validDate(params.to))||(from&&to&&from>to));
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)redirect("/login");
  const [{data:accounts,error:accountError},{data:profile}]=await Promise.all([
    supabase.from("bank_accounts").select("id,account_number,account_name,nickname,currency,status,account_type,closed_at").eq("user_id",user.id).eq("is_internal",false),
    supabase.from("profiles").select("dashboard_account_id").eq("user_id",user.id).maybeSingle(),
  ]);
  const cutoff=Date.now()-24*60*60*1000;
  const available=(accounts??[]).filter(a=>a.status!=="closed"||(a.closed_at&&new Date(a.closed_at).getTime()>=cutoff));
  const checking=available.filter(a=>a.account_type==="checking");
  const primary=checking.find(a=>a.id===profile?.dashboard_account_id)
    ??checking.find(a=>a.status==="active")
    ??checking[0]
    ??available.find(a=>a.status==="active")
    ??available[0]
    ??null;
  const ids=primary?[primary.id]:[];
  const currentCurrency=String(primary?.currency||"USD").trim().toUpperCase();
  const {data:currencyHistory,error:historyError}=primary?await supabase.rpc("get_my_account_currency_history",{p_account_id:primary.id}):{data:[],error:null};
  const entries:Array<{transaction_id:string;account_id:string;amount_minor:number;currency:string;created_at:string}>=[];
  let failed=Boolean(accountError||historyError||invalidRange);
  if(ids.length&&!failed){
    for(let offset=0;;offset+=1000){
      let query=supabase.from("ledger_entries").select("transaction_id,account_id,amount_minor,currency,created_at").in("account_id",ids).order("created_at",{ascending:false}).range(offset,offset+999);
      if(from)query=query.gte("created_at",new Date(from+"T00:00:00.000Z").toISOString());
      if(to)query=query.lt("created_at",new Date(new Date(to+"T00:00:00.000Z").getTime()+86400000).toISOString());
      const {data,error}=await query;
      if(error){failed=true;break;}
      entries.push(...(data??[]));
      if(!data||data.length<1000)break;
    }
  }
  const {data:hiddenHistoryRows,error:hiddenHistoryError}=primary
    ? await supabase.from("account_history_hidden_transactions").select("transaction_id").eq("account_id",primary.id)
    : {data:[],error:null};
  if(hiddenHistoryError)failed=true;
  const hiddenHistoryIds=new Set((hiddenHistoryRows??[]).map(r=>r.transaction_id));
  const txIds=[...new Set(entries.map(e=>e.transaction_id))];
  const transactions:Array<{id:string;reference:string;transaction_type:string;status:string;description:string|null;created_at:string;metadata:{customer_hidden_account_ids?:string[];review_decision?:string}|null}>=[];
  for(let offset=0;offset<txIds.length&&!failed;offset+=300){
    const {data,error}=await supabase.from("ledger_transactions").select("id,reference,transaction_type,status,description,created_at,metadata").in("id",txIds.slice(offset,offset+300));
    if(error){failed=true;break;}transactions.push(...(data??[]));
  }
  const tx=new Map(transactions.map(t=>[t.id,t]));
  const accountNames=new Map((accounts??[]).map(a=>[a.id,a.nickname||a.account_name]));
  const rows=entries.filter(e=>{const transaction=tx.get(e.transaction_id);if(!transaction)return false;const hidden=hiddenHistoryIds.has(e.transaction_id)||(Array.isArray(transaction.metadata?.customer_hidden_account_ids)&&transaction.metadata.customer_hidden_account_ids.includes(e.account_id));return !hidden&&["posted","rejected","declined"].includes(transaction.status)&&!isNonCustomerActivity(transaction.transaction_type);}).map(e=>{const transaction=tx.get(e.transaction_id)!;const converted=convertAccountAmountToCurrentCurrency(Number(e.amount_minor),e.currency,e.created_at,currencyHistory??[]);return {...e,amount_minor:converted.amount_minor,currency:converted.currency,transaction};}).filter(e=>e.currency===currentCurrency).sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  const {data:declinedExternal}=primary?await supabase.from("external_transfer_requests")
    .select("id,reference,status,beneficiary_name,amount_minor,currency,created_at,source_account_id,metadata")
    .eq("user_id",user.id).eq("source_account_id",primary.id).in("status",["rejected","declined"]):{data:[]};
  const declinedRows=(declinedExternal??[]).filter(r=>!(Array.isArray(r.metadata?.customer_hidden_account_ids)&&r.metadata.customer_hidden_account_ids.includes(primary!.id))).map(r=>{
    const converted=convertAccountAmountToCurrentCurrency(-Math.abs(Number(r.amount_minor)),r.currency,r.created_at,currencyHistory??[]);
    return {transaction_id:r.id,account_id:primary!.id,amount_minor:converted.amount_minor,currency:converted.currency,created_at:r.created_at,
      transaction:{id:r.id,reference:r.reference,transaction_type:"international_transfer",status:"rejected",description:"International transfer to "+r.beneficiary_name,created_at:r.created_at,metadata:null}};
  }).filter(r=>r.currency===currentCurrency);
  const statementRows=[...rows,...declinedRows].sort((a,b)=>new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
  const approvedRows=rows.filter(row=>row.transaction.status==="posted");
  const credits=approvedRows.reduce((s,e)=>s+Math.max(0,Number(e.amount_minor)),0);
  const debits=approvedRows.reduce((s,e)=>s+Math.max(0,-Number(e.amount_minor)),0);
  return <main className="workspace-shell statement-shell">
    <header className="workspace-header no-print"><Link href="/dashboard/transactions" className="workspace-back"><ArrowLeft size={16}/> {t("Transactions")}</Link><span className="workspace-overline">{t("NEXORA BANK · STATEMENTS")}</span></header>
    <section className="workspace-intro no-print"><div><span className="workspace-kicker">{t("ACCOUNT RECORDS")}</span><h1>{t("Statements")}</h1><p>{t("Review approved and declined account activity for a selected period.")}</p></div><PrintButton label="Save as PDF"/></section>
    <form className="statement-filter no-print" method="get"><label>{t("From")}<input type="date" name="from" defaultValue={from??""}/></label><label>{t("To")}<input type="date" name="to" defaultValue={to??""}/></label><button type="submit">{t("Apply dates")}</button><Link href="/dashboard/statements">{t("Clear")}</Link></form>
    <section className="statement-document">
      <div className="statement-brand"><div><strong>{t("NEXORA BANK")}</strong><span>{t("ACCOUNT STATEMENT")}</span></div><FileText size={28}/></div>
      <div className="statement-meta"><div><span>{t("ACCOUNT HOLDER")}</span><strong>{user.email}</strong></div><div><span>{t("STATEMENT PERIOD")}</span><strong>{from||"All available"} to {to||"Present"}</strong></div><div><span>{t("GENERATED")}</span><strong>{new Date().toLocaleDateString(locale,{dateStyle:"long"})}</strong></div></div>
      <p className="workspace-disclaimer">All account activity is displayed in your current preferred currency ({currentCurrency}). Historical amounts are translated using the exchange rates saved when you changed your account currency.</p><div className="statement-totals"><div><span>{t("Total credits")}</span><strong>{money(credits,locale,currentCurrency)}</strong></div><div><span>{t("Total debits")}</span><strong>{money(debits,locale,currentCurrency)}</strong></div><div><span>{t("Net movement")}</span><strong>{money(credits-debits,locale,currentCurrency)}</strong></div></div>
      {invalidRange?<div className="workspace-alert">{t("Enter valid dates and ensure the start date is on or before the end date.")}</div>:failed?<div className="workspace-alert">{t("We could not load a complete statement. Refresh and try again.")}</div>:rows.length===0?<div className="workspace-empty"><p>{t("No approved or declined transactions were found for this period.")}</p></div>:
      <div className="statement-table-wrap"><table className="statement-table"><thead><tr><th>{t("Date")}</th><th>{t("Account")}</th><th>{t("Description")}</th><th>{t("Reference")}</th><th>{t("Status")}</th><th className="numeric">{t("Amount")}</th></tr></thead><tbody>{statementRows.map((row,index)=><tr key={row.transaction_id+"-"+row.account_id+"-"+index}><td>{new Date(row.created_at).toLocaleDateString(locale)}</td><td>{accountNames.get(row.account_id)||"Account"}</td><td>{row.transaction.description||row.transaction.transaction_type.replaceAll("_"," ")}</td><td>{row.transaction.reference}</td><td>{t(row.transaction.status==="posted" ? "Approved" : "Declined")}</td><td className="numeric">{money(Number(row.amount_minor),locale,currentCurrency)}</td></tr>)}</tbody></table></div>}
      
    </section>
  </main>;
}
