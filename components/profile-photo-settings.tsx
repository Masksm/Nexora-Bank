"use client";

import { useRef, useState } from "react";
import { Camera, ImagePlus, LoaderCircle, Trash2, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";

export default function ProfilePhotoSettings({ userId, initialUrl, initialPath, locale }: { userId: string; initialUrl: string | null; initialPath: string | null; locale: SupportedLocale }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [photoUrl, setPhotoUrl] = useState(initialUrl);
  const [photoPath, setPhotoPath] = useState(initialPath);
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
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const nextPath = `${userId}/avatar-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from("profile-photos").upload(nextPath, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: "0",
    });
    if (uploadError) {
      setError(t("Your profile photo could not be uploaded. Please try again."));
      setBusy(false);
      return;
    }
    const { error: profileError } = await supabase.from("profiles").update({ avatar_path: nextPath }).eq("user_id", userId);
    if (profileError) {
      await supabase.storage.from("profile-photos").remove([nextPath]);
      setError(t("Your photo was uploaded, but your profile could not be updated. Please try again."));
      setBusy(false);
      return;
    }
    const { data } = supabase.storage.from("profile-photos").getPublicUrl(nextPath);
    const previousPath = photoPath;
    setPhotoUrl(data.publicUrl);
    setPhotoPath(nextPath);
    if (previousPath) await supabase.storage.from("profile-photos").remove([previousPath]);
    setBusy(false);
  }

  async function removePhoto() {
    setError("");
    setBusy(true);
    const supabase = createClient();
    const { error: profileError } = await supabase.from("profiles").update({ avatar_path: null }).eq("user_id", userId);
    if (profileError) {
      setError(t("Your profile photo could not be deleted. Please try again."));
      setBusy(false);
      return;
    }
    const previousPath = photoPath;
    setPhotoUrl(null);
    setPhotoPath(null);
    const { error: storageError } = previousPath
      ? await supabase.storage.from("profile-photos").remove([previousPath])
      : { error: null };
    if (storageError) setError(t("Your profile picture was removed, but its stored image could not be cleared."));
    setBusy(false);
  }

  return (
    <section className="profile-photo-settings">
      <div className="profile-photo-settings-preview">
        {photoUrl ? <img src={photoUrl} alt={t("Profile photo")} /> : <UserRound size={34} aria-hidden="true" />}
      </div>
      <div className="profile-photo-settings-copy">
        <strong>{t("Profile picture")}</strong>
        <span>{t("This picture appears beside your greeting on the home screen.")}</span>
        <small>{t("JPG, PNG, WEBP or GIF · Maximum 5 MB")}</small>
      </div>
      <div className="profile-photo-settings-actions">
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? <LoaderCircle className="nexora-profile-photo-spin" size={15}/> : photoUrl ? <Camera size={15}/> : <ImagePlus size={15}/>}
          {photoUrl ? t("Change profile picture") : t("Upload profile picture")}
        </button>
        {photoUrl && <button type="button" className="profile-photo-delete" onClick={() => void removePhoto()} disabled={busy}><Trash2 size={15}/>{t("Delete profile picture")}</button>}
      </div>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={event => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }}/>
      {error && <p className="profile-photo-settings-error" role="alert">{error}</p>}
    </section>
  );
}
