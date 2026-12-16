"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar, useToast } from "@/components/app/ui";
import { ApiError, api } from "@/lib/api";
import { keys } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { IMAGE_ACCEPT, isAllowedImage } from "@/lib/images";

const MAX_BYTES = 8 * 1024 * 1024;

/** The person's own profile photo: shows it large, and lets them upload, change or remove it. */
export function ProfilePhoto({ name, url }: { name: string; url?: string | null }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  // Everything that shows the person (side bar, member lists) reads these queries, so one refresh updates them all.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.me });
    void qc.invalidateQueries({ queryKey: ["members"] });
  };

  async function pick(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    setError("");
    if (!isAllowedImage(file)) return setError(t("common.useImage"));
    if (file.size > MAX_BYTES) return setError(t("settings.photoTooBig"));
    setBusy(true);
    try {
      await api.uploadMyPhoto(file);
      refresh();
      toast(t("settings.photoSaved"));
    } catch (e) {
      setError(apiErrorText(e, t, "settings.photoFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError("");
    setBusy(true);
    try {
      await api.removeMyPhoto();
      setAsking(false);
      refresh();
      toast(t("settings.photoRemoved"));
    } catch (e) {
      setError(e instanceof ApiError ? apiErrorText(e, t, "settings.photoFailed") : t("settings.photoFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pphoto" aria-busy={busy}>
      <Avatar name={name} url={url} size="lg" />
      <span className="sechead">{t("settings.photo")}</span>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} tabIndex={-1} aria-hidden="true" data-testid="profile-photo-input" onChange={(e) => void pick(e.target.files?.[0])} />
      {asking ? (
        <div className="acts" role="group" aria-label={t("settings.photoRemoveAsk")}>
          <span>{t("settings.photoRemoveAsk")}</span>
          <button type="button" className="btn danger sm" disabled={busy} onClick={() => void remove()}>{t("settings.photoRemoveYes")}</button>
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setAsking(false)}>{t("common.cancel")}</button>
        </div>
      ) : (
        <div className="acts">
          <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? t("settings.photoWorking") : url ? t("settings.photoChange") : t("settings.photoUpload")}
          </button>
          {url && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setAsking(true)}>{t("settings.photoRemove")}</button>}
        </div>
      )}
      <div className="hint">{t("settings.photoHint")}</div>
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}
