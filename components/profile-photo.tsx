"use client";

import { UserRound } from "lucide-react";

export function ProfilePhoto({ initialUrl }: { userId: string; initialUrl: string | null; locale: "en" | "es" | "fr" | "pt" | "de" }) {
  return (
    <div className="nexora-profile-avatar" aria-label="Customer profile picture">
      <span className="nexora-profile-avatar-inner">
        {initialUrl ? <img src={initialUrl} alt="" /> : <UserRound size={25} aria-hidden="true" />}
      </span>
    </div>
  );
}
