"use client";

// In the owner's order dialog: the download rights of the order's digital lines, with "Send again" (a fresh link and fresh limits, by
// e-mail) and "Revoke". The secret link is never shown here; it only exists in the buyer's e-mail.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { commerceApi, type Order, type OrderGrant } from "@/lib/api-commerce";
import { GRANT_STATE_NAME, fileSize } from "@/lib/commerce/digital";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";

export function OrderDownloads({ wsId, order }: { wsId: string; order: Order }) {
  const { t, number, date } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [grants, setGrants] = useState<OrderGrant[]>(order.downloads ?? []);
  const [busy, setBusy] = useState("");
  const closed = order.status === "cancelled" || order.payment_status === "refunded";
  if (grants.length === 0) return null;

  async function act(g: OrderGrant, action: "resend" | "revoke") {
    setBusy(g.id);
    try {
      const next = await commerceApi.grantAction(wsId, order.id, g.id, action);
      setGrants((all) => all.map((x) => (x.id === g.id ? next : x)));
      toast(action === "resend" ? t("commerce.dgResent") : t("commerce.dgRevoked"));
      void qc.invalidateQueries({ queryKey: ["orders", wsId] });
    } catch (e) {
      toast(apiErrorText(e, t, "commerce.saveFailed"));
    } finally {
      setBusy("");
    }
  }

  return (
    <div data-order-downloads>
      <b>{t("commerce.dgYourDownloads")}</b>
      {grants.map((g) => (
        <div key={g.id} className="row" style={{ justifyContent: "space-between", gap: 8, padding: "4px 0", flexWrap: "wrap" }} data-grant={g.state}>
          <span dir="auto">
            {g.file_name || g.title} · {fileSize(g.file_size)}
            <small className="hint"> · {t(GRANT_STATE_NAME[g.state])} · {t("commerce.dgUsed", { n: number(g.downloads), max: number(g.max_downloads) })} · {t("commerce.dgUntil", { date: date(g.expires_at) })}</small>
          </span>
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="btn ghost sm" disabled={busy === g.id || closed} onClick={() => void act(g, "resend")}>{t("commerce.dgSendAgain")}</button>
            <button type="button" className="btn ghost sm" disabled={busy === g.id || g.state === "revoked"} onClick={() => void act(g, "revoke")}>{t("commerce.dgRevoke")}</button>
          </span>
        </div>
      ))}
      {!order.customer_email && <p className="hint">{t("commerce.dgNoEmail")}</p>}
    </div>
  );
}
