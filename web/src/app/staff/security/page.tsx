"use client";

// My security: the two-step verification of this account and its recovery codes.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { BrandDots } from "@/components/app/BrandDots";
import { ROLE_KEYS } from "@/components/staff/StaffShell";
import { errorText, staffApi } from "@/lib/designs/api";
import { useI18n } from "@/lib/i18n/client";

export default function SecurityPage() {
  const { t, dateTime } = useI18n();
  const toast = useToast();
  const me = useQuery({ queryKey: ["staff-me"], queryFn: staffApi.me });
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  const m = me.data;
  if (!m) return null;
  return (
    <div className="view" style={{ maxWidth: 640 }}>
      <h1 className="sc-h1"><BrandDots size="m" />{t("staff.navSecurity")}</h1>
      <section className="panel sc-secure" style={{ padding: 20, display: "grid", gap: 8 }}>
        <div className="sc-ring" role="img" aria-label={t("staff.codesLeft", { n: m.recovery_codes_left })}>
          <svg viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="40" r="32" className="tr" />
            <circle cx="40" cy="40" r="32" className="fl" pathLength={100} strokeDasharray={`${Math.min(100, m.recovery_codes_left * 10)} 100`} />
          </svg>
          <b>{m.recovery_codes_left}</b>
        </div>
        <div><b>{m.email}</b> · {t(ROLE_KEYS[m.staff_role])}</div>
        <div className="hint">{t("staff.sessionUntil", { when: m.verified_until ? dateTime(m.verified_until) : "-" })}</div>
        <div className="hint">{t("staff.codesLeft", { n: m.recovery_codes_left })}</div>
        <div>
          <button className="btn ghost" onClick={async () => { setErr(""); try { setCodes((await staffApi.newRecoveryCodes()).recovery_codes); toast(t("staff.saved")); } catch (e) { setErr(errorText(e, t)); } }}>{t("staff.newCodes")}</button>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        {codes && (<><p className="sub">{t("staff.recoveryText")}</p><pre className="mono" style={{ columns: 2, margin: 0 }}>{codes.join("\n")}</pre></>)}
      </section>
    </div>
  );
}
