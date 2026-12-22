"use client";

// Two things for owners and admins of a company on the People page: the QR codes of the whole team in one file,
// and the list of people whose place in the company has ended.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { crm } from "@/lib/crm/api";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

export function TeamQrButton() {
  const { current } = useWs();
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      await crm.downloadTeamQr(current.id);
    } catch (e) {
      toast(apiErrorText(e, t, "team.qrFailed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className="btn ghost" disabled={busy} onClick={() => void download()}>
      <Icon name="qr" size="s" />{t("team.downloadQr")}
    </button>
  );
}

export function FormerMembers() {
  const { current, isManager, isCompany } = useWs();
  const { t, date } = useI18n();
  const q = useQuery({ queryKey: ["former-members", current.id], queryFn: () => crm.formerMembers(current.id), enabled: isManager && isCompany });
  if (!isManager || !isCompany) return null;
  const rows = q.data?.results ?? [];
  return (
    <div className="panel card">
      <div className="head"><h2><span className="chip"><Icon name="users" size="s" /></span>{t("team.formerTitle")}</h2></div>
      <p className="hint">{t("team.formerText")}</p>
      {q.isLoading ? null : rows.length === 0 ? (
        <p className="hint">{t("team.formerNone")}</p>
      ) : (
        rows.map((r) => (
          <div className="trow" key={r.id} style={{ ["--cols" as string]: "minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr)" }}>
            <div style={{ minWidth: 0 }}>
              <b dir="auto">{r.name}</b>
              <div className="hint" dir="auto">{[r.title, r.department].filter(Boolean).join(" · ")}</div>
            </div>
            <span className="hint">{t("team.formerLeft", { date: date(r.left_at, { day: "numeric", month: "short", year: "numeric" }) })}{r.left_by ? ` · ${t("team.formerBy", { name: r.left_by })}` : ""}</span>
            <span>{r.has_account && <span className="pill">{t("team.formerAccount")}</span>}</span>
          </div>
        ))
      )}
    </div>
  );
}
