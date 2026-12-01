"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

function parseTransfer(formData: FormData) {
 const accountId=String(formData.get("account_id")||"");
 const recipient=String(formData.get("recipient")||"").trim();
 const amountText=String(formData.get("amount")||"");
 const description=String(formData.get("description")||"").trim().slice(0,160);
 const pin=String(formData.get("pin")||"").trim();
 const quoteId=String(formData.get("quote_id")||"").trim();
 if(!accountId||!/^\d{10}$/.test(recipient)||!/^\d+(\.\d{1,2})?$/.test(amountText)||!/^\d{6}$/.test(pin)) {
  return {error:"Check the account number, amount and transaction PIN."};
 }
 const amountMinor=Math.round(Number(amountText)*100);
 if(!Number.isSafeInteger(amountMinor)||amountMinor<=0) return {error:"Enter a valid amount."};
 if(quoteId&&!/^[0-9a-f-]{36}$/i.test(quoteId)) return {error:"The exchange quote is invalid. Request a fresh quote."};
 return {accountId,recipient,amountMinor,description,pin,quoteId:quoteId||null};
}

async function pinFailureMessage(supabase:ServerSupabaseClient,status:string) {
 if(status==="pin_locked") return "Your transaction PIN is temporarily blocked after four incorrect attempts. Try again after 15 minutes.";
 const {data}=await supabase.rpc("get_transaction_pin_status");
 const row=Array.isArray(data)?data[0]:data;
 if(row?.is_locked) return "Your transaction PIN is temporarily blocked after four incorrect attempts. Try again after 15 minutes.";
 const remaining=Number(row?.attempts_remaining??3);
 return `Incorrect transaction PIN. ${remaining} attempt${remaining===1?"":"s"} remaining before a 15-minute block.`;
}

async function finishTransferViews() {
 revalidatePath("/dashboard");
 revalidatePath("/dashboard/accounts");
 revalidatePath("/dashboard/transactions");
 revalidatePath("/dashboard/transfers");
}

export async function submitTransferWithPin(formData:FormData) {
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user) redirect("/login");
 const parsed=parseTransfer(formData);
 if("error" in parsed) return {error:parsed.error};
 const {accountId,recipient,amountMinor,description,pin,quoteId}=parsed;
 const {data,error}=await supabase.rpc("transfer_funds_with_pin_fx",{
  p_from_account_id:accountId,p_recipient_account_number:recipient,p_amount_minor:amountMinor,
  p_description:description||null,p_idempotency_key:randomUUID(),p_pin:pin,p_quote_id:quoteId,
 });
 const result=Array.isArray(data)?data[0]:data;
 if(error) {
  await supabase.rpc("record_operations_event",{p_severity:"warning",p_category:"transfer",p_service:"Internal transfers",p_operation:"transfer_rejected",p_error_code:error.code||"TRANSFER_REJECTED",p_request_path:"/dashboard/transfers"});
  return {error:error.message};
 }
 if(result?.status==="pin_invalid"||result?.status==="pin_locked") return {error:await pinFailureMessage(supabase,result.status)};
 await finishTransferViews();
 if(result?.status==="review"&&result?.transaction_id&&result?.reference) {
  return {status:"submitted",transactionId:String(result.transaction_id),reference:String(result.reference),destinationAmountMinor:Number(result.destination_amount_minor??amountMinor),destinationCurrency:String(result.destination_currency??result.currency??""),exchangeRate:Number(result.exchange_rate??1),recipientName:String(result.recipient_name??"")};
 }
 return {status:"completed",reference:String(result?.reference??"")};
}

export async function getInternalTransferStatus(transactionId:string) {
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {error:"Authentication required."};
 if(!/^[0-9a-f-]{36}$/i.test(transactionId))return {error:"Invalid transfer reference."};
 const {data,error}=await supabase.from("ledger_transactions")
  .select("reference,status,metadata")
  .eq("id",transactionId).eq("initiated_by",user.id).maybeSingle();
 if(error||!data)return {error:"Transfer status is temporarily unavailable."};
 const reviewRequired=(data.metadata as Record<string,unknown>|null)?.review_required===true;
 const status=reviewRequired||data.status==="pending"?"pending":data.status==="posted"?"approved":"rejected";
 return {reference:data.reference,status,reason:((data.metadata as Record<string,unknown>|null)?.review_reason as string|null)??null};
}


export async function lookupInternalRecipient(accountNumber:string) {
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {error:"Authentication required."};
 if(!/^\\d{10}$/.test(accountNumber))return {error:"Enter a valid 10-digit Nexora account number."};
 const {data,error}=await supabase.rpc("lookup_internal_recipient",{p_account_number:accountNumber});
 if(error)return {error:error.message};
 const row=Array.isArray(data)?data[0]:data;
 if(!row)return {error:"No active Nexora checking account was found for that number."};
 return {accountName:String(row.account_name),currency:String(row.currency)};
}
