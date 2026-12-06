import {Suspense} from "react";
import {MfaChallenge} from "./mfa-challenge";
export const dynamic="force-dynamic";
export default function MfaPage(){return <Suspense fallback={<main className="mfa-challenge-shell" aria-busy="true"><div className="mfa-challenge-card"><span aria-hidden="true" className="nexora-submit-spinner" />Loading secure verification…</div></main>}><MfaChallenge/></Suspense>;}
