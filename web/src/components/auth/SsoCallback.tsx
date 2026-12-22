"use client";

// The page the identity provider sends the browser back to: it posts the code and state to the API, which finishes the
// sign-in (and asks for the second step when the account has one).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { ssoApi } from "@/lib/account-api";
import { isMfaChallenge } from "@/lib/security-api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { SSO_BINDING_KEY, callbackKind, parseCallback } from "@/lib/sso";
import { MfaStep } from "./MfaStep";

export function SsoCallback() {
  const { t } = useI18n();
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // a code works once, so a second effect run must not use it again
    started.current = true;
    const cb = parseCallback(window.location.search);
    const kind = callbackKind(cb);
    if (kind === "denied") return setMessage(t("auth.ssoDenied"));
    if (kind === "broken") return setMessage(t("auth.ssoBroken"));
    let binding = "";
    try {
      binding = window.sessionStorage.getItem(SSO_BINDING_KEY) ?? "";
      window.sessionStorage.removeItem(SSO_BINDING_KEY);
    } catch {
      /* no storage: the API decides */
    }
    if (!binding) return setMessage(t("auth.ssoOtherBrowser"));
    // The code and state leave the address bar at once, so they cannot be copied from history or a screenshot.
    window.history.replaceState(null, "", window.location.pathname);
    ssoApi
      .finish(cb.code, cb.state, binding)
      .then((r) => {
        if (isMfaChallenge(r)) setMfaToken(r.mfa_token);
        else {
          router.replace("/app");
          router.refresh();
        }
      })
      .catch((e) => setMessage(e instanceof ApiError ? apiErrorText(e, t) : t("auth.generic")));
  }, [router, t]);

  if (mfaToken) {
    return <MfaStep token={mfaToken} onDone={() => { router.replace("/app"); router.refresh(); }} onBack={() => router.replace("/login")} />;
  }
  if (message) {
    return (
      <div className="pane">
        <div className="notice bad" role="alert"><div className="grow">{message}</div></div>
        <Link className="btn" href="/login">{t("auth.ssoBack")}</Link>
      </div>
    );
  }
  return <div className="hint" role="status" aria-live="polite">{t("auth.ssoWorking")}</div>;
}
