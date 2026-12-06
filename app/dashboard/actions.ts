"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { resolveLocale } from "@/lib/locale";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function updateProfile(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const displayName = String(formData.get("display_name") || "").trim().slice(0, 100);
  const firstName = String(formData.get("first_name") || "").trim().slice(0, 80);
  const lastName = String(formData.get("last_name") || "").trim().slice(0, 80);
  const phone = String(formData.get("phone") || "").trim().slice(0, 30);
  const dateOfBirth = String(formData.get("date_of_birth") || "").trim();
  const countryCode = String(formData.get("country_code") || "").trim().toUpperCase();
  const addressLine1 = String(formData.get("address_line1") || "").trim().slice(0, 160);
  const addressLine2 = String(formData.get("address_line2") || "").trim().slice(0, 160);
  const city = String(formData.get("city") || "").trim().slice(0, 100);
  const region = String(formData.get("region") || "").trim().slice(0, 100);
  const postalCode = String(formData.get("postal_code") || "").trim().slice(0, 24);
  const timezone = String(formData.get("preferred_timezone") || "").trim().slice(0, 80);
  const preferredLanguage = String(formData.get("preferred_language") || "auto").trim();

  if (displayName.length < 2) redirect("/dashboard/settings?error=Enter%20a%20valid%20display%20name.");
  if (!/^[A-Z]{2}$/.test(countryCode)) redirect("/dashboard/settings?error=Choose%20a%20valid%20two-letter%20country%20code.");
  if (dateOfBirth && (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || dateOfBirth > new Date().toISOString().slice(0, 10))) {
    redirect("/dashboard/settings?error=Enter%20a%20valid%20date%20of%20birth.");
  }
  if (timezone && !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(timezone)) {
    redirect("/dashboard/settings?error=Enter%20a%20valid%20time%20zone%20identifier.");
  }

  const { error } = await supabase.from("profiles").update({
    display_name: displayName,
    first_name: firstName || null,
    last_name: lastName || null,
    phone: phone || null,
    date_of_birth: dateOfBirth || null,
    country_code: countryCode,
    address_line1: addressLine1 || null,
    address_line2: addressLine2 || null,
    city: city || null,
    region: region || null,
    postal_code: postalCode || null,
    preferred_timezone: timezone || null,
    preferred_language: preferredLanguage,
    updated_at: new Date().toISOString(),
  }).eq("user_id", user.id);

  if (error) redirect("/dashboard/settings?error=Unable%20to%20save%20your%20profile%20details.");
  const requestHeaders = await headers();
  const locale = resolveLocale(preferredLanguage, requestHeaders.get("accept-language"), countryCode);
  const cookieStore = await cookies();
  cookieStore.set("nexora_locale", locale, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/settings");
  redirect("/dashboard/settings?success=1");
}

export async function markNotificationsRead() {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/login");
  const {error}=await supabase.from("notifications").update({read_at:new Date().toISOString()}).eq("user_id",user.id).is("read_at",null);
  if(error) redirect("/dashboard/notifications?error=Unable%20to%20update%20notifications.");
  revalidatePath("/dashboard/notifications");
  redirect("/dashboard/notifications?success=1");
}

export async function createCard(formData:FormData) {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/login");
  const accountId=String(formData.get("account_id")||"");
  const {error}=await supabase.rpc("create_virtual_card",{p_account_id:accountId});
  if(error) redirect(`/dashboard/cards?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/dashboard/cards");
  redirect("/dashboard/cards?success=1");
}

export async function updateCardStatus(formData:FormData) {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/login");
  const cardId=String(formData.get("card_id")||"");
  const status=String(formData.get("status")||"");
  if(!cardId||!["active","frozen"].includes(status)) redirect("/dashboard/cards?error=Invalid%20card%20request.");
  const rpc = status === "active"
    ? await supabase.rpc("request_virtual_card_unfreeze", { p_card_id: cardId })
    : await supabase.rpc("set_virtual_card_status", { p_card_id: cardId, p_status: "frozen" });
  const error = rpc.error;
  if(error) redirect(`/dashboard/cards?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/dashboard/cards");
  redirect(status === "active" ? "/dashboard/cards?request=pending" : "/dashboard/cards?success=1");
}

export async function signOutOtherSessions() {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/login");
  const {error:recordError}=await supabase.rpc("revoke_other_user_sessions");
  if(recordError) redirect("/dashboard/security?error=Unable%20to%20record%20session%20revocation.");
  const {error}=await supabase.auth.signOut({scope:"others"});
  if(error) redirect("/dashboard/security?error=Unable%20to%20revoke%20other%20sessions.");
  revalidatePath("/dashboard/security");
  redirect("/dashboard/security?success=1");
}


export async function updateAccountNickname(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const accountId = String(formData.get("account_id") || "");
  const nickname = String(formData.get("nickname") || "").trim().slice(0, 40);
  if (!accountId || (nickname && nickname.length < 2)) {
    redirect("/dashboard/accounts?error=Enter%20a%20nickname%20between%202%20and%2040%20characters.");
  }
  const { error } = await supabase.from("bank_accounts")
    .update({ nickname: nickname || null })
    .eq("id", accountId).eq("user_id", user.id).eq("is_internal", false);
  if (error) redirect("/dashboard/accounts?error=Unable%20to%20update%20the%20account%20nickname.");
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard");
  redirect("/dashboard/accounts?success=nickname");
}


export async function setDashboardAccount(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const accountId = String(formData.get("account_id") || "");
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) {
    redirect("/dashboard/accounts?error=Choose%20a%20valid%20account.");
  }

  const { data: account, error: accountError } = await supabase
    .from("account_balances")
    .select("account_id,status")
    .eq("account_id", accountId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (accountError || !account || !["active", "frozen"].includes(account.status)) {
    redirect("/dashboard/accounts?error=Only%20your%20active%20or%20frozen%20accounts%20can%20be%20shown%20on%20the%20overview.");
  }

  const { error } = await supabase.from("profiles")
    .update({ dashboard_account_id: accountId, updated_at: new Date().toISOString() })
    .eq("user_id", user.id);

  if (error) redirect("/dashboard/accounts?error=Unable%20to%20save%20your%20overview%20account.");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/accounts");
  redirect("/dashboard/accounts?success=overview");
}


export async function switchPrimaryCurrency(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Your session has expired. Sign in again." };

  const accountId = String(formData.get("account_id") || "");
  const quoteId = String(formData.get("quote_id") || "");
  const pin = String(formData.get("pin") || "");
  if (!/^[0-9a-f-]{36}$/i.test(accountId) || !/^[0-9a-f-]{36}$/i.test(quoteId) || !/^\d{6}$/.test(pin)) {
    return { success: false, error: "Enter a valid account, fresh exchange quote and six-digit transaction PIN." };
  }

  const { data, error } = await supabase.rpc("switch_primary_currency", {
    p_account_id: accountId,
    p_quote_id: quoteId,
    p_pin: pin,
  });

  if (error) {
    await supabase.rpc("record_operations_event", {
      p_severity: "warning",
      p_category: "account",
      p_service: "Currency switching",
      p_operation: "primary_currency_switch_failed",
      p_error_code: error.code || "CURRENCY_SWITCH_FAILED",
      p_request_path: "/dashboard/accounts",
    });
    return { success: false, error: error.message };
  }

  const result = Array.isArray(data) ? data[0] : data;
  if (!result) {
    const { data: pinStatus } = await supabase.rpc("get_transaction_pin_status");
    const status = Array.isArray(pinStatus) ? pinStatus[0] : pinStatus;
    if (status?.is_locked) return { success: false, error: "Your transaction PIN is temporarily blocked. Try again after 15 minutes." };
    const remaining = Number(status?.attempts_remaining ?? 3);
    return { success: false, error: `Incorrect transaction PIN. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before a 15-minute block.` };
  }

  for (const path of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/analytics", "/dashboard/cards", "/dashboard/transfers"]) {
    revalidatePath(path);
  }
  return { success: true, reference: result.reference, currency: result.destination_currency };
}

export async function consolidateCustomerAccounts(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Your session has expired. Sign in again." };
  const primaryAccountId = String(formData.get("primary_account_id") || "");
  const pin = String(formData.get("pin") || "");
  let quoteIds: Record<string, string>;
  try { quoteIds = JSON.parse(String(formData.get("quote_ids") || "{}")); } catch { return { success: false, error: "Invalid exchange quotes. Prepare again." }; }
  if (!/^[0-9a-f-]{36}$/i.test(primaryAccountId) || !/^\d{6}$/.test(pin) || !quoteIds || typeof quoteIds !== "object" || Array.isArray(quoteIds)) return { success: false, error: "Choose a primary account and enter your six-digit transaction PIN." };
  const { data, error } = await supabase.rpc("consolidate_customer_checking_accounts", { p_primary_account_id: primaryAccountId, p_quote_ids: quoteIds, p_pin: pin });
  if (error) return { success: false, error: error.message };
  const result = Array.isArray(data) ? data[0] : data;
  if (!result) return { success: false, error: "Account consolidation could not be completed." };
  for (const path of ["/dashboard", "/dashboard/accounts", "/dashboard/transactions", "/dashboard/analytics", "/dashboard/cards", "/dashboard/transfers"]) revalidatePath(path);
  return { success: true, accountNumber: result.primary_account_number, currency: result.primary_currency, closedAccounts: result.closed_accounts };
}
