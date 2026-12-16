"use client";

// The owner's renewal buttons on the billing page: "Cancel renewal" (opens a calm confirm dialog) and "Keep my plan" when the
// renewal is off. Everyone else sees the state only. Errors come back as codes and are shown by the one error-code mechanism.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, useToast } from "@/components/app/ui";
import { ExtrasDialog } from "@/components/extras/ExtrasDialog";
import { api } from "@/lib/api";
import { CANCEL_REASONS, type CancelReason } from "@/lib/billing/plans";
import { keys } from "@/lib/hooks";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import b from "./billing.module.css";

const REASON_TEXT: Record<CancelReason, MessageKey> = {
  price: tk("billing.reasonPrice"), unused: tk("billing.reasonUnused"), switching: tk("billing.reasonSwitching"), short: tk("billing.reasonShort"), other: tk("billing.reasonOther"),
};

interface Props {
  wsId: string;
  action: "cancel" | "resume";
  /** The last paid day: the plan keeps working until then. */
  endsAt: string | null;
  /** The next payment day, when the renewal is on. */
  renewsAt: string | null;
  /** A failed payment blocks turning the renewal back on (the server says so too). */
  paymentFailed: boolean;
  onError: (e: unknown) => void;
}

export function RenewalControls({ wsId, action, endsAt, renewsAt, paymentFailed, onError }: Props) {
  const { t, date: formatDate } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<CancelReason | null>(null); // kept on this screen only: it is never sent anywhere
  const [dialogErr, setDialogErr] = useState<unknown>(null);
  const day = (d: string | null) => (d ? formatDate(d, { day: "numeric", month: "short", year: "numeric" }) : "-");

  const change = useMutation({
    mutationFn: (autoRenew: boolean) => api.setRenewal(wsId, autoRenew),
    onSuccess: (sub, autoRenew) => {
      void qc.invalidateQueries({ queryKey: keys.workspaces });
      setOpen(false);
      toast(autoRenew ? t("billing.resumedToast", { date: day(sub.renews_at ?? sub.ends_at ?? renewsAt ?? endsAt) }) : t("billing.cancelledToast", { date: day(sub.ends_at ?? endsAt) }));
    },
    onError: (e) => (open ? setDialogErr(e) : onError(e)),
  });

  const close = () => { if (!change.isPending) { setOpen(false); setDialogErr(null); } };

  if (action === "resume") {
    return (
      <div className={b.renewRow}>
        <button type="button" className="btn" data-testid="resume-renewal" disabled={change.isPending || paymentFailed} onClick={() => { onError(null); change.mutate(true); }}>
          {change.isPending ? t("billing.oneMoment") : t("billing.keepPlan")}
        </button>
        {paymentFailed && <span className="hint" style={{ margin: 0 }}>{t("billing.resumeBlocked")}</span>}
      </div>
    );
  }

  return (
    <>
      <div className={b.renewRow}>
        <button type="button" className="btn ghost" data-testid="cancel-renewal" onClick={() => { onError(null); setDialogErr(null); setOpen(true); }}>{t("billing.cancelRenewal")}</button>
      </div>
      {open && (
        <ExtrasDialog
          name="cancel-renewal"
          title={t("billing.cancelTitle")}
          sub={t("billing.cancelSub")}
          onClose={close}
          footer={
            <>
              {dialogErr ? <ErrorBox error={dialogErr} /> : null}
              <div className={b.actions}>
                <button type="button" className="btn" data-testid="keep-plan" onClick={close}>{t("billing.keepPlan")}</button>
                <button type="button" className="btn danger" data-testid="confirm-cancel" disabled={change.isPending} onClick={() => { setDialogErr(null); change.mutate(false); }}>
                  {change.isPending ? t("billing.oneMoment") : t("billing.cancelConfirm")}
                </button>
              </div>
            </>
          }
        >
          <ul className={b.points}>
            <li><Icon name="check" size="s" className={b.dot} /><span>{t("billing.cancelStays", { date: day(endsAt) })}</span></li>
            <li><Icon name="clock" size="s" className={b.dot} /><span>{t("billing.cancelAfter", { date: day(endsAt) })}</span></li>
            <li><Icon name="arrow" size="s" className={b.dot} /><span>{t("billing.cancelUndo", { date: day(endsAt) })}</span></li>
          </ul>
          <fieldset className={b.reasons}>
            <legend>{t("billing.cancelWhy")}</legend>
            {CANCEL_REASONS.map((r) => (
              <label className={b.reason} key={r}>
                <input type="radio" name="cancel-reason" checked={reason === r} onChange={() => setReason(r)} />
                <span>{t(REASON_TEXT[r])}</span>
              </label>
            ))}
            <small className="hint">{t("billing.cancelWhyNote")}</small>
          </fieldset>
        </ExtrasDialog>
      )}
    </>
  );
}
