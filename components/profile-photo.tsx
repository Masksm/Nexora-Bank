"use client";

import { useRef, useState } from "react";
import { Camera, LoaderCircle, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";

export function ProfilePhoto({ userId, initialUrl, locale }: { userId: string; initialUrl: string | null; locale: SupportedLocale }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [photoUrl, setPhotoUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = (value: string) => pageText(locale, value);

  async function upload(file?: File) {
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setError(t("Choose a JPG, PNG, WEBP or GIF image."));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(t("Profile photos must be 5 MB or smaller."));
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const path = `${userId}/avatar`;
    const { error: uploadError } = await supabase.storage.from("profile-photos").upload(path, file, {
      upsert: true,
      contentType: file.type,
      cacheControl: "3600",
    });
    if (uploadError) {
      setError(t("Your profile photo could not be uploaded. Please try again."));
      setBusy(false);
      return;
    }
    const { error: profileError } = await supabase.from("profiles").update({ avatar_path: path }).eq("user_id", userId);
    if (profileError) {
      setError(t("Your photo was uploaded, but your profile could not be updated. Please try again."));
      setBusy(false);
      return;
    }
    const { data } = supabase.storage.from("profile-photos").getPublicUrl(path);
    setPhotoUrl(`${data.publicUrl}?updated=${Date.now()}`);
    setBusy(false);
  }

  return (
    <div className="nexora-profile-photo">
      <button type="button" className="nexora-profile-photo-button" onClick={() => inputRef.current?.click()} disabled={busy} aria-label={t("Change profile photo")}>
        {photoUrl ? <img src={photoUrl} alt={t("Profile photo")} /> : <UserRound size={25} aria-hidden="true" />}
        <span className="nexora-profile-photo-camera">{busy ? <LoaderCircle size={13} className="nexora-profile-photo-spin" /> : <Camera size={13} />}</span>
      </button>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={event => { void upload(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      <span className="nexora-profile-photo-caption">{t("Profile photo")}</span>
      {error && <span className="nexora-profile-photo-error" role="alert">{error}</span>}
    </div>
  );
}
