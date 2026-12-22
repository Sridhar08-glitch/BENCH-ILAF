"use client";

// Confirms a bulk "resend invites": says how many invites go out and who is skipped (already joined, or must wait a little first).
import { useState } from "react";
import { ErrorBox } from "@/components/app/ui";
import { Dialog } from "@/components/ops/shared";
import { useI18n } from "@/lib/i18n/client";
import { splitResend } from "@/lib/people/people";
import type { Member } from "@/lib/types";

export function ResendDialog({ picked, pending, error, onCancel, onRun }: { picked: Member[]; pending: boolean; error: unknown; onCancel: () => void; onRun: (ready: Member[]) => void }) {
  const { t } = useI18n();
  const [now] = useState(() => Date.now());
  const split = splitResend(picked, now);
  const n = split.ready.length;
  return (
    <Dialog
      title={t("team.resendDialogTitle", { n: picked.length })}
      icon="mail"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onCancel}>{t("common.cancel")}</button>
          <button type="button" className="btn" disabled={pending || n === 0} onClick={() => onRun(split.ready)}>
            {pending ? t("team.sending") : t("team.resendRun", { n })}
          </button>
        </>
      }
    >
      {n > 0 ? <p>{t("team.resendReady", { n })}</p> : <p>{t("team.resendNone")}</p>}
      {split.waiting.length > 0 && <p className="hint">{t("team.resendWaiting", { n: split.waiting.length })}</p>}
      {split.skipped.length > 0 && <p className="hint">{t("team.resendSkipped", { n: split.skipped.length })}</p>}
      {error !== null && error !== undefined && <ErrorBox error={error} />}
    </Dialog>
  );
}
