import Link from "next/link";
import { cookies } from "next/headers";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { signOutOtherSessions } from "../actions";
import { saveTransactionPin, requestPinRecovery, completePinRecovery } from "./actions";
import { MfaManager } from "./mfa-manager";
import { SecuritySectionDialog } from "./security-section-dialog";

export const dynamic="force-dynamic";
type Props={searchParams:Promise<{error?:string;success?:string;pin_saved?:string;pin_recovery?:string}>};

export default async function SecurityPage({searchParams}:Props){
  const locale = ((await cookies()).get("nexora_locale")?.value || "en") as SupportedLocale;
  const t = (value: string) => pageText(locale, value);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)redirect("/login");
  const [{data:pinConfigured},params]=await Promise.all([
    supabase.rpc("has_transaction_pin"),
    searchParams,
  ]);
  return <main className="workspace-shell security-workspace"><header className="workspace-header"><Link href="/dashboard" className="workspace-back"><ArrowLeft size={16}/> {t("Overview")}</Link><span className="workspace-overline">{t("NEXORA BANK · PROTECTION")}</span></header><section className="workspace-intro"><div><span className="workspace-kicker">{t("ACCOUNT PROTECTION")}</span><h1>{t("Security")}</h1><p>{t("Manage transaction authorization and multi-factor protection.")}</p></div></section>
    {params.error&&<div className="workspace-alert">{params.error}</div>}{params.success&&<div className="transfer-success">{t("Other refresh-token sessions have been revoked. Existing access tokens may remain valid until they expire.")}</div>}{params.pin_saved&&<div className="transfer-success">Transaction PIN saved successfully.</div>}
{params.pin_recovery==="verify" ? (
      <SecuritySectionDialog kicker="TRANSACTION AUTHORIZATION" title="Recover transaction PIN" description="Verify the code sent to your registered email, then choose a new six-digit PIN.">
        <section className="workspace-panel security-authorization">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">EMAIL VERIFICATION</span><h2>Reset transaction PIN</h2></div><ShieldCheck size={18}/></div>
          <p className="admin-help">The code is valid for ten minutes and can only be used once.</p>
          <form action={completePinRecovery} className="transfer-form">
            <label>Email verification code<input name="code" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required/></label>
            <label>New six-digit PIN<input name="new_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required/></label>
            <label>Confirm new PIN<input name="confirm_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required/></label>
            <button type="submit">Verify code and reset PIN</button>
          </form>
        </section>
      </SecuritySectionDialog>
    ) : (
      <SecuritySectionDialog kicker="TRANSACTION AUTHORIZATION" title="Transaction PIN" description="Set or change the PIN used to authorize ledger transactions.">
        <section className="workspace-panel security-authorization">
          <div className="workspace-panel-heading"><div><span className="workspace-kicker">TRANSACTION AUTHORIZATION</span><h2>Transaction PIN</h2></div><ShieldCheck size={18}/></div>
          <p className="admin-help">A six-digit PIN is required by the ledger before transfers and currency conversions can be posted. Five incorrect attempts trigger a 15-minute lock.</p>
          <form action={saveTransactionPin} className="transfer-form">
            <label>{pinConfigured?"Current PIN":"Current PIN (leave blank for first setup)"}<input name="current_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required={Boolean(pinConfigured)}/></label>
            <label>New six-digit PIN<input name="new_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required/></label>
            <label>Confirm new PIN<input name="confirm_pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="new-password" required/></label>
            <button type="submit">{pinConfigured?"Change transaction PIN":"Set transaction PIN"}</button>
          </form>
          <form action={requestPinRecovery} className="transfer-form">
            <button type="submit" className="secondary">Forgot transaction PIN?</button>
          </form>
        </section>
      </SecuritySectionDialog>
    )}
    <SecuritySectionDialog kicker="MULTI-FACTOR AUTHENTICATION" title="Authenticator app" description="Manage the second sign-in factor for protected banking areas."><section className="workspace-panel security-mfa"><div className="workspace-panel-heading"><div><span className="workspace-kicker">MULTI-FACTOR AUTHENTICATION</span><h2>Authenticator app</h2></div><ShieldCheck size={18}/></div><p className="admin-help">Once enabled, Nexora requires an authenticator code when signing in to protected banking areas.</p><MfaManager/></section></SecuritySectionDialog>
    <SecuritySectionDialog kicker="ACTIVE SESSIONS" title="Sign out other devices" description="Revoke refresh-token sessions on other devices."><section className="workspace-panel session-panel"><div className="workspace-panel-heading"><div><span className="workspace-kicker">{t("ACTIVE SESSIONS")}</span><h2>{t("Sign out other devices")}</h2></div></div><p className="admin-help">{t("This revokes other refresh-token sessions. Access tokens already issued can remain valid until their expiry.")}</p><form action={signOutOtherSessions} className="transfer-form"><button type="submit">{t("Sign out other sessions")}</button></form></section></SecuritySectionDialog>
  </main>;
}
