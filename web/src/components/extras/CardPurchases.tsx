"use client";

// Billing for a personal workspace: every card bought on its own, with its extras, its renewal date and its invoices, a button to
// manage the extras of one card and a button to add (pay for) another card.
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Empty, ErrorBox, SkeletonBlocks } from "@/components/app/ui";
import { usePurchases } from "@/lib/extras/hooks";
import { extraName } from "@/lib/extras/logic";
import type { Purchase, PurchaseStatus } from "@/lib/extras/api";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { ManageExtras } from "./ManageExtras";
import { PayScreen } from "./PayScreen";
import x from "./extras.module.css";

const STATUS: Record<PurchaseStatus, { text: MessageKey; tone: string }> = {
  pending: { text: tk("extras.statusPending"), tone: "" },
  active: { text: tk("extras.statusActive"), tone: "ok" },
  expired: { text: tk("extras.statusExpired"), tone: "bad" },
  cancelled: { text: tk("extras.statusCancelled"), tone: "bad" },
};

export function CardPurchases({ wsId, canBuy }: { wsId: string; canBuy: boolean }) {
  const { t, locale, money, date } = useI18n();
  const q = usePurchases(wsId);
  const [manage, setManage] = useState<{ id: string; name: string } | null>(null);
  const [pay, setPay] = useState(false);
  const day = (d: string | null) => (d ? date(d, { day: "numeric", month: "short", year: "numeric" }) : "-");
  const list: Purchase[] = q.data ?? [];

  return (
    <section className="panel card" aria-labelledby="bill-cards" data-card-purchases>
      <div className="head">
        <h2 id="bill-cards"><span className="chip"><Icon name="card" size="s" /></span>{t("extras.billCardsTitle")}</h2>
        {canBuy && <button type="button" className="btn sm" onClick={() => setPay(true)}><Icon name="plus" size="s" />{t("extras.addCard")}</button>}
      </div>
      <p className="hint" style={{ margin: 0 }}>{t("extras.billCardsSub")}</p>
      {q.isLoading ? <SkeletonBlocks rows={2} /> : q.error ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : list.length === 0 ? (
        <Empty title={t("extras.billNoCards")}>{t("extras.billNoCardsText")}</Empty>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {list.map((p) => (
            <div key={p.id} className={x.billCard} data-purchase={p.card_id ?? p.id}>
              <div className={x.top}>
                <b dir="auto">{p.card_name || t("cards.thisCard")}</b>
                <span className={`pill ${STATUS[p.status].tone}`}>{t(STATUS[p.status].text)}</span>
              </div>
              <div className="hint" style={{ margin: 0 }}>{t("extras.tileRenews", { date: day(p.paid_until) })} &middot; {money(p.total_minor, p.currency)} {t("extras.perYear")}</div>
              <div className={x.chips}>
                {p.extras.filter((e) => e.live || e.pending).length === 0
                  ? <span>{t("extras.billExtrasNone")}</span>
                  : p.extras.filter((e) => e.live || e.pending).map((e) => <span key={e.code}>{extraName(e, locale)}</span>)}
              </div>
              {p.invoices.length > 0 && (
                <div className="hint" style={{ margin: 0 }}>{t("extras.billInvoices")}: {p.invoices.map((i) => `${i.number} (${money(i.amount_minor, i.currency)})`).join(", ")}</div>
              )}
              {p.card_id && canBuy && (
                <div><button type="button" className="btn ghost sm" onClick={() => setManage({ id: p.card_id as string, name: p.card_name })}>{t("extras.manageExtras")}</button></div>
              )}
            </div>
          ))}
        </div>
      )}
      {pay && <PayScreen wsId={wsId} onClose={() => setPay(false)} />}
      {manage && <ManageExtras wsId={wsId} card={manage} onClose={() => setManage(null)} />}
    </section>
  );
}
