"use client";

import { CreateCompanyCard } from "@/components/app/CreateCompanyCard";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { AccountHero, Fact, UsageRing } from "@/components/account/AccountHero";
import a from "@/components/account/account.module.css";
import { Empty, ErrorBox, SkeletonBlocks, UpgradeNotice, useToast } from "@/components/app/ui";
import { PlanChooser } from "@/components/billing/PlanChooser";
import { PlanOptions } from "@/components/billing/PlanOptions";
import { BillingProfileForm } from "@/components/billing/BillingProfileForm";
import { RenewalControls } from "@/components/billing/RenewalControls";
import { CardPurchases } from "@/components/extras/CardPurchases";
import { useWs } from "@/components/app/WorkspaceContext";
import { api, isUpgradeError } from "@/lib/api";
import { canChangeBilling } from "@/lib/billing/access";
import { boughtExtrasTotal, extraName, planIsRetired, type PurchasableExtra } from "@/lib/billing/options";
import { planName, renewalAction } from "@/lib/billing/plans";
import { keys, useBillingOptions, useInvoices, usePlans } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";

export default function BillingPage() {
  return (
    <Suspense fallback={<SkeletonBlocks rows={3} />}>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const { current, role, user } = useWs();
  const { t, date: formatDate, money, locale } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const plans = usePlans();
  const invoices = useInvoices(current.id);
  const paid = useSearchParams().get("paid");
  const sub = current.subscription;
  const [err, setErr] = useState<unknown>(null);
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

  const portal = useMutation({
    mutationFn: () => api.billingPortal(current.id),
    onSuccess: (r) => window.location.assign(r.url),
    onError: setErr,
  });

  const isOwner = role === "owner";
  const canChange = canChangeBilling(role);
  const options = useBillingOptions(current.id, canChange && sub.status !== "none");
  const retired = planIsRetired(sub.plan_code, plans.data);
  const active = plans.data?.find((p) => p.code === sub.plan_code);
  const planLabel = active ? planName(active, locale) : sub.plan_name || null;
  const ended = sub.status === "expired";
  // A plan that renews by itself is changed in Manage billing: paying a second time would start a second subscription.
  const renewing = !!sub.auto_renew && !sub.cancel_at_period_end && sub.live && !ended;
  const action = renewalAction(sub, { isOwner, paidPlan: !!active && active.price_minor > 0 && active.code !== "free", byQuote: !!active?.by_quote });
  const cardsTotal = active ? (active.per_seat ? sub.seats_total : active.max_cards) : 0;

  return (
    <div className="view">
      <AccountHero
        title={t("billing.title")}
        sub={t("billing.sub")}
        facts={
          <>
            <Fact tone={sub.live ? (ended ? "warn" : "ok") : "bad"}>{planLabel ?? t("billing.none")} &middot; {sub.status === "none" ? t("billing.noPlan") : sub.live ? (ended ? t("billing.grace") : t("billing.active")) : t("billing.expired")}</Fact>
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
            <div className="li"><div className="t"><small>{t("billing.plan")}</small><b dir="auto">{planLabel ?? (sub.plan_code && plans.isLoading ? "…" : t("billing.none"))}</b></div></div>
            {sub.interval && sub.status !== "none" && <div className="li"><div className="t"><small>{t("billing.intervalAria")}</small><b data-testid="plan-interval">{t(sub.interval === "month" ? "billing.billedMonth" : "billing.billedYear")}</b></div></div>}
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
            {!!sub.extra_cards && <div className="li"><div className="t"><small>{t("billing.extraCards")}</small><b data-testid="plan-extra-cards">{t("billing.extraCardsCount", { n: sub.extra_cards })}{sub.extra_cards_next != null && sub.extra_cards_next !== sub.extra_cards ? ` · ${t("billing.extraCardsNext", { n: sub.extra_cards_next })}` : ""}</b></div></div>}
            {options.data?.extras.cards.flatMap((c) => c.bought.filter((x) => !x.cancelled).map((x) => (
              <div className="li" key={x.id} data-testid="bought-extra"><div className="t"><small>{t("billing.extraLabel")}</small><b dir="auto">{(c.purchasable.find((e) => e.code === x.code) ? extraName(c.purchasable.find((e) => e.code === x.code) as PurchasableExtra, locale) : x.code)}<span className="hint"> {c.name} &middot; {money(x.price_minor, x.currency ?? "QAR")} {t(x.interval === "month" ? "billing.perMonth" : "billing.perYear")}</span></b></div></div>
            )))}
            {!!options.data?.live && boughtExtrasTotal(options.data.extras.cards) > 0 && <div className="li"><div className="t"><small>{t("billing.extrasTotal")}</small><b>{money(boughtExtrasTotal(options.data.extras.cards), active?.currency ?? "QAR")} {t(sub.interval === "month" ? "billing.perMonth" : "billing.perYear")}</b></div></div>}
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
                <thead><tr><th scope="col">{t("billing.invoices")}</th><th scope="col">{t("billing.plan")}</th><th scope="col" aria-hidden="true">&nbsp;</th><th scope="col" aria-hidden="true">&nbsp;</th></tr></thead>
                <tbody>
                  {invoices.data?.map((i) => (
                    <tr key={i.id}>
                      <td><b className="ltr">{i.number}</b><br /><small>{date(i.paid_at)}</small></td>
                      <td><span className="ltr">{i.plan_code}</span></td>
                      <td style={{ textAlign: "end" }}><b>{money(i.amount_minor, i.currency)}</b></td>
                      <td style={{ textAlign: "end" }}><Link className="btn ghost sm" href={`/app/billing/invoice/${i.id}`}>{t("billing.invoiceView")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <BillingProfileForm wsId={current.id} readOnly={!canChange} />

      {canChange && sub.status !== "none" && <PlanOptions wsId={current.id} options={options.data} loading={options.isLoading} error={options.error} isOwner={isOwner} />}

      {current.kind === "personal" && canChange && sub.plan_code === "card" && <CardPurchases wsId={current.id} canBuy />}

      {!canChange && <div className="notice" role="status" data-testid="billing-read-only"><Icon name="lock" /><div className="grow">{t("billing.readOnlyNote")}</div></div>}
      {canChange && <CreateCompanyCard />}
      {canChange && <div className="sechead">{sub.live && !ended ? t("billing.changeOrExtend") : t("billing.choosePlan")}</div>}
      {canChange && retired && (
        <div className="notice" role="status" data-testid="retired-plan"><Icon name="clock" /><div className="grow"><b>{t("billing.retiredNote")}</b> {t("billing.retiredPick")}</div></div>
      )}
      {canChange && (plans.error ? <ErrorBox error={plans.error} onRetry={() => void plans.refetch()} /> : (
        <PlanChooser wsId={current.id} accountType={user.account_type} kind={current.kind} sub={sub} plans={plans.data} loading={plans.isLoading} blocked={renewing} onError={setErr} />
      ))}
    </div>
  );
}
