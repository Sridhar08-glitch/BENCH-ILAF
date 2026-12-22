"use client";

// Extra access for one employee: four boxes an owner or admin ticks. Owners and admins always have all of it.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ErrorBox, useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Dialog } from "@/components/ops/shared";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { ACCESS_FLAGS, type AccessFlag, type Member } from "@/lib/types";

const TEXT: Record<AccessFlag, { label: MessageKey; hint: MessageKey }> = {
  edit_brand: { label: tk("team.accessBrand"), hint: tk("team.accessBrandHint") },
  view_leads: { label: tk("team.accessLeads"), hint: tk("team.accessLeadsHint") },
  manage_team: { label: tk("team.accessTeam"), hint: tk("team.accessTeamHint") },
  view_billing: { label: tk("team.accessBilling"), hint: tk("team.accessBillingHint") },
};

export function AccessDialog({ member, onClose, onSaved }: { member: Member; onClose: () => void; onSaved: () => void }) {
  const { current } = useWs();
  const { t } = useI18n();
  const toast = useToast();
  const name = member.full_name || member.user?.full_name || member.email;
  const [flags, setFlags] = useState<AccessFlag[]>(member.permissions ?? []);
  const save = useMutation({
    mutationFn: () => api.updateMemberPermissions(current.id, member.id, flags),
    onSuccess: () => { toast(t("team.accessSaved")); onSaved(); },
  });
  const toggle = (f: AccessFlag) => setFlags((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));
  return (
    <Dialog
      title={t("team.accessTitle", { name })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="btn" disabled={save.isPending} onClick={() => save.mutate()}>{t("team.accessSave")}</button>
        </>
      }
    >
      <p className="hint">{t("team.accessIntro", { name })}</p>
      {ACCESS_FLAGS.map((f) => (
        <label key={f} className="chkrow" style={{ alignItems: "flex-start", display: "flex", gap: 10, marginBlock: 10 }}>
          <input type="checkbox" className="chk" checked={flags.includes(f)} onChange={() => toggle(f)} />
          <span><b>{t(TEXT[f].label)}</b><span className="hint" style={{ display: "block" }}>{t(TEXT[f].hint)}</span></span>
        </label>
      ))}
      {save.error !== null && <ErrorBox error={save.error} />}
    </Dialog>
  );
}
