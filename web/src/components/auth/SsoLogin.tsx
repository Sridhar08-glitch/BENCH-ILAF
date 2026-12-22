"use client";

// "Sign in with SSO": a small link under the Google button. It opens an e-mail step, asks the API where the company's
// identity provider is, and sends the browser there. The provider sends the person back to /auth/sso/callback.
import { FloatField } from "@/components/ui/FloatField";
import { useState } from "react";
import { ApiError } from "@/lib/api";
import { ssoApi } from "@/lib/account-api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { SSO_BINDING_KEY, looksLikeEmail, newBinding } from "@/lib/sso";

export function SsoLogin({ onError }: { onError: (message: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function go() {
    onError("");
    setNote("");
    if (!looksLikeEmail(email)) return setNote(t("auth.ssoEmailBad"));
    setBusy(true);
    try {
      const binding = newBinding();
      try {
        window.sessionStorage.setItem(SSO_BINDING_KEY, binding);
      } catch {
        /* a browser that blocks storage cannot finish this sign-in; the API then refuses the callback */
      }
      const r = await ssoApi.start(email.trim(), binding);
      setNote(t("auth.ssoGoing"));
      window.location.assign(r.authorize_url);
    } catch (e) {
      setNote(e instanceof ApiError ? apiErrorText(e, t) : t("auth.generic"));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
        {t("auth.ssoLink")}
      </button>
    );
  }
  return (
    <div className="pane" role="group" aria-label={t("auth.ssoLink")}>
      <FloatField label={t("auth.ssoEmailLabel")}>
        <input
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          aria-invalid={!!note && !busy}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (!busy) void go();
            }
          }}
        />
      </FloatField>
      {note && <div className="hint" role="status">{note}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn" disabled={busy} onClick={() => void go()}>{t("auth.ssoContinue")}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setOpen(false); setNote(""); }}>{t("auth.ssoCancel")}</button>
      </div>
    </div>
  );
}
