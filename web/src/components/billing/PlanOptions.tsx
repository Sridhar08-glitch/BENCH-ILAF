"use client";

// What the current plan lets the owner add: extra cards (Starter and Professional) and, on Professional, extras one card at a time.
// Prices come from GET workspaces/{ws}/billing/options. Extra cards and extras are charged in full for the current period and renew
// with the plan; lowering extra cards and cancelling an extra never refunds, they end at the renewal.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { ErrorBox, SkeletonBlocks, useToast } from "@/components/app/ui";
import { api } from "@/lib/api";
import { extraCardCeiling, extraCardsCost, extraName, extraRows, type BillingOptions } from "@/lib/billing/options";
import { keys } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { Stepper } from "./Stepper";
import b from "./billing.module.css";

/** After a change: go to the payment page when the API sends one, else refresh what the page shows. */
function useAfter(wsId: string) {
  const qc = useQueryClient();
  return async (r: { checkout_url?: string | null } | undefined): Promise<boolean> => {
    if (r?.checkout_url) {
      window.location.assign(r.checkout_url);
      return false;
    }
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["billing-options", wsId] }),
      qc.invalidateQueries({ queryKey: keys.workspaces }),
      qc.invalidateQueries({ queryKey: keys.invoices(wsId) }),
      qc.invalidateQueries({ queryKey: keys.cards(wsId) }),
    ]);
    return true;
  };
}

export function ExtraCardsPanel({ wsId, options, isOwner }: { wsId: string; options: BillingOptions; isOwner: boolean }) {
  const { t, money, number } = useI18n();
  const toast = useToast();
  const after = useAfter(wsId);
  const [err, setErr] = useState<unknown>(null);
  const [add, setAdd] = useState(1);
  const [keep, setKeep] = useState<number | null>(null);
  const bought = options.extra_cards.bought ?? 0;
  const next = options.extra_cards.next ?? bought;
  const ceiling = extraCardCeiling(options);
  const unit = options.extra_cards.unit_price_minor ?? 0;
  const currency = options.plan?.currency ?? "QAR";
  const word = options.interval === "month" ? t("billing.perMonth") : t("billing.perYear");

  const buy = useMutation({
    mutationFn: () => api.buyExtraCards(wsId, add),
    onSuccess: async (r) => { if (await after(r)) { setAdd(1); toast(t("billing.extraCardsAdded")); } },
    onError: setErr,
  });
  const lower = useMutation({
    mutationFn: (n: number) => api.setExtraCards(wsId, n),
    onSuccess: async () => { if (await after(undefined)) { setKeep(null); toast(t("billing.extraCardsSaved")); } },
    onError: setErr,
  });
  const keepValue = keep ?? next;

  return (
    <section className="panel card" aria-labelledby="bill-extra-cards" data-testid="extra-cards-panel">
      <div className="head"><h2 id="bill-extra-cards"><span className="chip"><Icon name="card" size="s" /></span>{t("billing.extraCards")}</h2></div>
      <p className="hint" style={{ margin: 0 }}>{t("billing.extraCardsText")}</p>
      <div className="list">
        <div className="li"><div className="t"><small>{t("billing.extraCardsHave")}</small><b>{t("billing.extraCardsCount", { n: bought })}</b></div></div>
        {next !== bought && <div className="li"><div className="t"><small>{t("billing.extraCardsNext", { n: number(next) })}</small></div></div>}
        <div className="li"><div className="t"><small>{t("billing.pricingExtraCard", { price: money(unit, currency) })} {word}</small></div></div>
      </div>
      {!!err && <ErrorBox error={err} />}
      <Stepper label={t("billing.extraCardsAddLabel")} value={add} min={1} max={Math.max(1, ceiling - bought)} onChange={setAdd} />
      <button type="button" className="btn" disabled={buy.isPending || bought + add > ceiling} onClick={() => { setErr(null); buy.mutate(); }}>
        {buy.isPending ? t("billing.oneMoment") : t("billing.extraCardsBuy", { price: money(extraCardsCost(options, add), currency) })}
      </button>
      {isOwner && bought > 0 && (
        <>
          <Stepper label={t("billing.extraCardsKeep")} value={keepValue} min={0} max={bought} onChange={setKeep} />
          <button type="button" className="btn ghost" disabled={lower.isPending || keepValue === next} onClick={() => { setErr(null); lower.mutate(keepValue); }}>{t("billing.extraCardsLower")}</button>
          <div className="hint">{t("billing.extraCardsLowerNote")}</div>
        </>
      )}
    </section>
  );
}

export function PlanExtrasPanel({ wsId, options }: { wsId: string; options: BillingOptions }) {
  const { t, money, locale, date } = useI18n();
  const toast = useToast();
  const after = useAfter(wsId);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const word = options.interval === "month" ? t("billing.perMonth") : t("billing.perYear");
  const currency = options.plan?.currency ?? "QAR";
  const day = (d: string | null) => (d ? date(d, { day: "numeric", month: "short", year: "numeric" }) : "-");

  const buy = useMutation({
    mutationFn: (v: { card: string; code: string }) => api.buyPlanExtra(wsId, v.card, v.code, options.interval ?? undefined),
    onMutate: (v) => setBusy(`${v.card}:${v.code}`),
    onSuccess: async (r) => { if (await after(r)) toast(t("billing.extraAdded")); },
    onError: setErr,
    onSettled: () => setBusy(null),
  });
  const cancel = useMutation({
    mutationFn: (v: { card: string; id: string; code: string }) => api.cancelPlanExtra(wsId, v.id),
    onMutate: (v) => setBusy(`${v.card}:${v.code}`),
    onSuccess: async (r) => { if (await after(undefined)) toast(t("billing.extraCancelled", { date: day(r.ends_at) })); },
    onError: setErr,
    onSettled: () => setBusy(null),
  });

  return (
    <section className="panel card" aria-labelledby="bill-extras" data-testid="plan-extras-panel">
      <div className="head"><h2 id="bill-extras"><span className="chip"><Icon name="plus" size="s" /></span>{t("billing.addExtrasTitle")}</h2></div>
      <p className="hint" style={{ margin: 0 }}>{t("billing.addExtrasText")}</p>
      {!!err && <ErrorBox error={err} />}
      {options.extras.cards.length === 0 && <div className="hint">{t("billing.addExtrasNoCards")}</div>}
      {options.extras.cards.map((c) => (
        <div className={b.optCard} key={c.card_id} data-card-extras={c.card_id}>
          <b dir="auto">{c.name || t("cards.thisCard")}</b>
          {extraRows(c).map((r) => {
            const mine = busy === `${c.card_id}:${r.code}`;
            return (
              <div className={b.optRow} key={r.code} data-extra={r.code} data-state={r.state}>
                <span>
                  <span dir="auto">{extraName(r.name, locale)}</span>{" "}
                  <small>{money(r.priceMinor, currency)} {word}{r.state === "cancelled" ? ` · ${t("billing.extraEnds", { date: day(r.endsAt) })}` : ""}</small>
                </span>
                {r.state === "available" && <button type="button" className="btn sm" disabled={mine || busy !== null} onClick={() => { setErr(null); buy.mutate({ card: c.card_id, code: r.code }); }}>{mine ? t("billing.oneMoment") : t("billing.extraBuy")}</button>}
                {r.state === "bought" && r.boughtId && <button type="button" className="btn ghost sm" disabled={mine || busy !== null} onClick={() => { setErr(null); cancel.mutate({ card: c.card_id, id: r.boughtId as string, code: r.code }); }}>{t("billing.extraCancel")}</button>}
                {r.state === "cancelled" && <span className="pill">{t("billing.extraEndsPill")}</span>}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** Loads the options and shows the panels the plan allows. */
export function PlanOptions({ wsId, options, loading, error, isOwner }: { wsId: string; options: BillingOptions | undefined; loading: boolean; error: unknown; isOwner: boolean }) {
  if (loading) return <SkeletonBlocks rows={2} />;
  if (error || !options) return error ? <ErrorBox error={error} /> : null;
  if (!options.live) return null;
  return (
    <>
      {options.extra_cards.offered && <ExtraCardsPanel wsId={wsId} options={options} isOwner={isOwner} />}
      {options.extras.allowed && <PlanExtrasPanel wsId={wsId} options={options} />}
    </>
  );
}
