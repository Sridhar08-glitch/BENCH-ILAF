"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { AccountHero, Fact, UsageRing } from "@/components/account/AccountHero";
import a from "@/components/account/account.module.css";
import { Empty, ErrorBox, SkeletonBlocks, UpgradeNotice, useToast } from "@/components/app/ui";
import { EnterpriseCard } from "@/components/app/EnterpriseCard";
import { AnimatedMoney } from "@/components/billing/AnimatedMoney";
import b from "@/components/billing/billing.module.css";
import { RenewalControls } from "@/components/billing/RenewalControls";
import { CardPurchases } from "@/components/extras/CardPurchases";
import { useWs } from "@/components/app/WorkspaceContext";
import { api, isUpgradeError } from "@/lib/api";
import { bestSaving, effectiveInterval, hasMonthly, planTotal, renewalAction, unitPrice, type BillingInterval } from "@/lib/billing/plans";
import { keys, useInvoices, usePlans } from "@/lib/hooks";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import type { Plan } from "@/lib/types";

const PRICE_UNIT: Record<string, MessageKey> = {
  month: tk("billing.perMonth"), year: tk("billing.perYear"), "seat:month": tk("billing.perSeatMonth"), "seat:year": tk("billing.perSeatYear"),
};

export default function BillingPage() {
  return (
    <Suspense fallback={<SkeletonBlocks rows={3} />}>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const { current, role } = useWs();
  const { t, date: formatDate, money } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const plans = usePlans();
  const invoices = useInvoices(current.id);
  const paid = useSearchParams().get("paid");
  const sub = current.subscription;
  const [err, setErr] = useState<unknown>(null);
  const [seats, setSeats] = useState<Record<string, number>>({});
  const [interval, setIntervalChoice] = useState<BillingInterval>("year");
  const date = (d: string | null) => (d ? formatDate(d, { day: "numeric", month: "short", year: "numeric" }) : "-");

  // Back from the payment page: refresh the plan and tell the owner it worked.
  useEffect(() => {
    if (paid) {
      toast(t("billing.paidToast"));
      void qc.invalidateQueries({ queryKey: keys.workspaces });
      void qc.invalidateQueries({ queryKey: keys.invoices(current.id) });
    }
    // run once per return from checkout
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paid]);

  const checkout = useMutation({
    mutationFn: (v: { plan: Plan; seats?: number }) => api.checkout(current.id, v.plan.code, v.plan.per_seat ? v.seats : undefined, effectiveInterval(v.plan, interval)),
    onSuccess: (r) => window.location.assign(r.checkout_url),
    onError: setErr,
  });

  const portal = useMutation({
    mutationFn: () => api.billingPortal(current.id),
    onSuccess: (r) => window.location.assign(r.url),
    onError: setErr,
  });

  const available = (plans.data ?? []).filter((p) => p.kind === current.kind && p.purchasable !== false && !p.by_quote);
  const quotePlan = current.kind === "company" ? (plans.data ?? []).find((p) => p.by_quote && p.kind === "company") : undefined;
  const isOwner = role === "owner";
  const active = plans.data?.find((p) => p.code === sub.plan_code);
  const ended = sub.status === "expired";
  // A plan that renews by itself is changed in Manage billing: paying a second time would start a second subscription.
  const renewing = !!sub.auto_renew && !sub.cancel_at_period_end && sub.live && !ended;
  const showSwitch = hasMonthly(available);
  const saving = bestSaving(available);
  const action = renewalAction(sub, { isOwner, paidPlan: !!active && active.price_minor > 0 && active.code !== "free", byQuote: !!active?.by_quote });
  const cardsTotal = active ? (active.per_seat ? sub.seats_total : active.max_cards) : 0;

  return (
    <div className="view">
      <AccountHero
        title={t("billing.title")}
        sub={t("billing.sub")}
        facts={
          <>
            <Fact tone={sub.live ? (ended ? "warn" : "ok") : "bad"}>{active?.name ?? t("billing.none")} &middot; {sub.status === "none" ? t("billing.noPlan") : sub.live ? (ended ? t("billing.grace") : t("billing.active")) : t("billing.expired")}</Fact>
            {sub.ends_at && !ended && <Fact tone="ok">{sub.auto_renew && !sub.cancel_at_period_end ? t("billing.renewsOn") : t("billing.endsOn")} {date(sub.renews_at ?? sub.ends_at)}</Fact>}
            {sub.payment_failed && <Fact tone="bad">{t("billing.paymentFailed")}</Fact>}
          </>
        }
        side={
          <>
            {current.kind === "company" && sub.seats_total > 0 && <UsageRing used={sub.seats_used} total={sub.seats_total} label={t("billing.seats")} on="blue" />}
            {active && cardsTotal > 0 && cardsTotal <= 5000 && <UsageRing used={current.card_count} total={cardsTotal} label={t("dash.cardsUsed")} on="orange" />}
          </>
        }
      />

      {paid && (
        <div className="notice" role="status"><Icon name="check" /><div className="grow"><b>{t("billing.thanks")}</b>{t("billing.thanksText")}</div></div>
      )}
      {isUpgradeError(err) ? <UpgradeNotice error={err} /> : err ? <ErrorBox error={err} /> : null}

      <div className="g2 even">
        <div className="panel card">
          <div className="head">
            <h2><span className="chip ok"><Icon name="check" size="s" /></span>{t("billing.subscription")}</h2>
            <span className={`pill ${sub.live ? "ok" : ended ? "bad" : ""}`}>{sub.status === "none" ? t("billing.noPlan") : sub.live ? (ended ? t("billing.grace") : t("billing.active")) : t("billing.expired")}</span>
          </div>
          <div className="list">
            <div className="li"><div className="t"><small>{t("billing.plan")}</small><b dir="auto">{active?.name ?? (sub.plan_code && plans.isLoading ? "…" : t("billing.none"))}</b></div></div>
            {sub.ends_at && ended && <div className="li"><div className="t"><small>{t("billing.endedOn")}</small><b>{date(sub.ends_at)}</b></div></div>}
            {sub.ends_at && !ended && (
              <div className="li">
                <div className="t">
                  <small>{sub.auto_renew && !sub.cancel_at_period_end ? t("billing.renewsOn") : t("billing.endsOn")}</small>
                  <b data-testid="renewal-line">
                    {sub.auto_renew && !sub.cancel_at_period_end
                      ? t("billing.autoRenews", { date: date(sub.renews_at ?? sub.ends_at) })
                      : sub.plan_code === "free" ? t("billing.freeEnds", { date: date(sub.ends_at) }) : t("billing.endsAutoOff", { date: date(sub.ends_at) })}
                  </b>
                </div>
              </div>
            )}
            {current.kind === "company" && <div className="li"><div className="t"><small>{t("billing.seats")}</small><b>{t("billing.seatsUsed", { used: sub.seats_used, total: sub.seats_total })}</b></div></div>}
          </div>
          {sub.payment_failed && (
            <div className="notice bad" role="alert" data-testid="payment-failed"><Icon name="alert" /><div className="grow"><b>{t("billing.paymentFailed")}</b>{t("billing.paymentFailedText")}</div></div>
          )}
          {sub.cancel_at_period_end && !ended && (
            <div className="notice" role="status" data-testid="renewal-off">
              <Icon name="clock" />
              <div className="grow">
                <b>{t("billing.offTitle")}</b>{t("billing.offText", { date: date(sub.ends_at) })}
                {isOwner ? null : <div className="hint">{t("billing.offReadOnly")}</div>}
              </div>
            </div>
          )}
          {renewing && !action && isOwner && <div className="hint">{t("billing.renewingNote")}</div>}
          {active?.by_quote && sub.live && !ended && isOwner && <div className="hint">{t("billing.entByContact")}</div>}
          {action && <RenewalControls wsId={current.id} action={action} endsAt={sub.ends_at} renewsAt={sub.renews_at ?? null} paymentFailed={!!sub.payment_failed} onError={setErr} />}
          {renewing && !isOwner && <div className="hint">{t("billing.onOwnerOnly")}</div>}
          {isOwner && sub.can_manage_billing && (
            <div>
              <button type="button" className="btn" disabled={portal.isPending} onClick={() => { setErr(null); portal.mutate(); }}>{portal.isPending ? t("billing.oneMoment") : t("billing.manage")}</button>
              <div className="hint">{t("billing.manageHint")}</div>
            </div>
          )}
          {ended && sub.live && (
            <div className="notice warn" role="status"><Icon name="alert" /><div className="grow"><b>{t("billing.renewBefore", { date: date(sub.grace_ends_at) })}</b>{t("billing.renewBeforeText")}</div></div>
          )}
          {ended && !sub.live && (
            <div className="notice bad" role="status"><Icon name="alert" /><div className="grow"><b>{t("billing.offline")}</b>{t("billing.offlineText")}</div></div>
          )}
          <div className="hint">{t("billing.lateHint")}</div>
        </div>

        <div className="panel card">
          <div className="head"><h2><span className="chip"><Icon name="download" size="s" /></span>{t("billing.invoices")}</h2></div>
          {invoices.isLoading ? <SkeletonBlocks rows={2} /> : invoices.error ? <ErrorBox error={invoices.error} onRetry={() => void invoices.refetch()} /> : (invoices.data?.length ?? 0) === 0 ? (
            <Empty title={t("billing.noInvoices")}>{t("billing.noInvoicesText")}</Empty>
          ) : (
            <div className={a.tableWrap}>
              <table className={a.invoices}>
                <thead><tr><th scope="col">{t("billing.invoices")}</th><th scope="col">{t("billing.plan")}</th><th scope="col" aria-hidden="true">&nbsp;</th></tr></thead>
                <tbody>
                  {invoices.data?.map((i) => (
                    <tr key={i.id}>
                      <td><b className="ltr">{i.number}</b><br /><small>{date(i.paid_at)}</small></td>
                      <td><span className="ltr">{i.plan_code}</span></td>
                      <td style={{ textAlign: "end" }}><b>{money(i.amount_minor, i.currency)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {current.kind === "personal" && (role === "owner" || role === "admin") && <CardPurchases wsId={current.id} canBuy />}

      <div className="sechead">{sub.live && !ended ? t("billing.changeOrExtend") : t("billing.choosePlan")}</div>
      {showSwitch && (
        <div className={b.switchRow}>
          <div className={`seg ${b.switch}`} role="group" aria-label={t("billing.intervalAria")} data-testid="interval-switch">
            <button type="button" aria-pressed={interval === "month"} onClick={() => setIntervalChoice("month")}>{t("billing.monthly")}</button>
            <button type="button" aria-pressed={interval === "year"} onClick={() => setIntervalChoice("year")}>
              {t("billing.yearly")}{saving > 0 && <span className={b.save}>{t("billing.savePct", { n: saving })}</span>}
            </button>
          </div>
        </div>
      )}
      {plans.isLoading ? <SkeletonBlocks rows={2} /> : plans.error ? <ErrorBox error={plans.error} onRetry={() => void plans.refetch()} /> : (
        <div className="plans">
          {available.map((p) => {
            const n = Math.max(p.min_seats, seats[p.code] ?? Math.max(p.min_seats, sub.seats_total || 0));
            const eff = effectiveInterval(p, interval);
            const total = planTotal(p, interval, n);
            const perMonth = eff === "month";
            const isCurrent = sub.plan_code === p.code;
            const unit = PRICE_UNIT[`${p.per_seat ? "seat:" : ""}${eff}`];
            return (
              <div className={`plan ${isCurrent ? "current" : ""} ${a.planCard} ${isCurrent ? a.planCurrent : ""}`} key={p.code}>
                {isCurrent && <span className="pill dark" style={{ alignSelf: "flex-start" }}>{t("billing.currentPlan")}</span>}
                <h2 dir="auto">{p.name}</h2>
                <div className={`price ${b.price}`}><AnimatedMoney minor={unitPrice(p, interval)} currency={p.currency} /><small> {unit ? t(unit) : `/ ${eff}`}</small></div>
                <div className="hint">
                  {perMonth ? t("billing.renewsUntilCancelMonth") : t("billing.renewsUntilCancel")}
                  {!perMonth && !!p.yearly_saving_percent && p.yearly_saving_percent > 0 && <> <span className={b.save}>{t("billing.savePct", { n: p.yearly_saving_percent })}</span></>}
                  {showSwitch && interval === "month" && !perMonth && <> <span className={b.yearlyOnly}>{t("billing.yearlyOnly")}</span></>}
                </div>
                <ul>
                  <li><Icon name="check" size="s" />{p.per_seat ? t("billing.oneCardPerSeat") : t("billing.cardsEach", { n: p.max_cards })}</li>
                  {p.features.map((f) => <li key={f}><Icon name="check" size="s" />{f}</li>)}
                </ul>
                {p.per_seat && (
                  <label>
                    {t("billing.seatsMin", { min: p.min_seats })}
                    <input type="number" min={p.min_seats} max={5000} value={n} onChange={(e) => setSeats({ ...seats, [p.code]: Math.max(p.min_seats, parseInt(e.target.value || "0", 10) || p.min_seats) })} />
                  </label>
                )}
                <button type="button" className="btn" disabled={checkout.isPending || renewing} onClick={() => { setErr(null); checkout.mutate({ plan: p, seats: n }); }}>
                  {checkout.isPending ? t("billing.oneMoment") : t(perMonth ? "billing.subscribeForMonth" : "billing.subscribeFor", { price: money(total, p.currency) })}
                </button>
              </div>
            );
          })}
          {quotePlan && <EnterpriseCard plan={quotePlan} onError={setErr} />}
          {available.length === 0 && !quotePlan && current.kind !== "personal" && <div className="panel"><Empty title={t("billing.noPlans")}>{t("billing.noPlansText")}</Empty></div>}
        </div>
      )}
    </div>
  );
}
