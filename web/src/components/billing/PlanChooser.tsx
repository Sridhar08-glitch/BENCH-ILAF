"use client";

// The plan chooser of the billing page: Monthly | Yearly switch, one card per sold plan with its price for the chosen period, a seat
// stepper (Team: 5 to 50, with the total), an extra-cards stepper (Starter and Professional) and the checkout button.
// Retired plans are never offered; an Enterprise company asks for a quote in its own card.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { EnterpriseCard } from "@/components/app/EnterpriseCard";
import { Empty, SkeletonBlocks } from "@/components/app/ui";
import { api } from "@/lib/api";
import { checkoutBody, clampExtraCards, clampSeats, extraCardPriceFor, extrasMode, intervalFor, MAX_EXTRA_CARDS, orderTotal, planSaving, priceFor, seatRange, sortPlans, bestPlanSaving, offeredIntervals, type Interval } from "@/lib/billing/offer";
import { choosablePlans } from "@/lib/billing/options";
import { planFeatures, planName } from "@/lib/billing/plans";
import { tk, type MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { includedFeatures, includesAll } from "@/lib/planFeatures";
import type { Plan, Subscription } from "@/lib/types";
import { AnimatedMoney } from "./AnimatedMoney";
import { Stepper } from "./Stepper";
import b from "./billing.module.css";
import a from "@/components/account/account.module.css";

const PRICE_UNIT: Record<string, MessageKey> = {
  month: tk("billing.perMonth"), year: tk("billing.perYear"), "seat:month": tk("billing.perSeatMonth"), "seat:year": tk("billing.perSeatYear"),
};

/** The plan most people of this account type choose, or null when there is no single answer (Enterprise asks for a quote). */
export function recommendedPlanCode(accountType: string | undefined, kind: "personal" | "company"): string | null {
  if (kind === "company") return "team";
  if (accountType === "home_business") return "starter";
  if (accountType === "individual" || accountType === undefined) return "professional";
  return null;
}

export function PlanChooser({ wsId, kind, sub, plans, loading, blocked, onError, accountType }: {
  /** The account type chosen at sign-up: its usual plan is shown first and the others sit behind "See all plans". */
  accountType?: string;
  wsId: string;
  kind: "personal" | "company";
  sub: Subscription;
  plans: Plan[] | undefined;
  loading: boolean;
  /** An automatic renewal runs: a second payment would start a second subscription, so the buttons wait for the billing portal. */
  blocked: boolean;
  onError: (e: unknown) => void;
}) {
  const { t, money, number, locale } = useI18n();
  const [interval, setIntervalChoice] = useState<Interval>(sub.interval === "month" ? "month" : "year");
  const [seats, setSeats] = useState<Record<string, number>>({});
  const [cards, setCards] = useState<Record<string, number>>({});
  const [showAll, setShowAll] = useState(false);
  const all = sortPlans(choosablePlans(plans ?? [], kind));
  const recCode = accountType === undefined ? null : recommendedPlanCode(accountType, kind);
  const rec = recCode ? all.find((p) => p.code === recCode) : undefined;
  // The recommended plan and the plan you are on stay in view; the others open with "See all plans".
  const hidden = rec && !showAll ? all.filter((p) => p.code !== rec.code && p.code !== sub.plan_code) : [];
  const list = rec ? [rec, ...all.filter((p) => p.code !== rec.code)].filter((p) => !hidden.includes(p)) : all;
  const quotePlan = kind === "company" ? (plans ?? []).find((p) => p.by_quote && p.kind === "company" && !p.legacy) : undefined;
  const showSwitch = list.some((p) => offeredIntervals(p).length > 1);
  const saving = bestPlanSaving(list);

  const checkout = useMutation({
    mutationFn: (v: { plan: Plan; seats: number; extra: number }) => {
      const body = checkoutBody(v.plan, intervalFor(v.plan, interval), v.seats, v.extra);
      return api.checkout(wsId, body.plan_code, body.seats, body.interval, body.extra_cards);
    },
    onSuccess: (r) => window.location.assign(r.checkout_url),
    onError,
  });

  if (loading) return <SkeletonBlocks rows={2} />;
  return (
    <>
      {showSwitch && (
        <div className={b.switchRow}>
          <div className={`seg ${b.switch}`} role="group" aria-label={t("billing.intervalAria")} data-testid="interval-switch">
            <button type="button" aria-pressed={interval === "month"} onClick={() => setIntervalChoice("month")}>{t("billing.monthly")}</button>
            <button type="button" aria-pressed={interval === "year"} onClick={() => setIntervalChoice("year")}>
              {t("billing.yearly")}{saving > 0 && <span className={b.save}>{t("billing.savePct", { n: number(saving) })}</span>}
            </button>
          </div>
        </div>
      )}
      {rec && all.length > (rec ? 1 : 0) && hidden.length + (showAll ? 1 : 0) > 0 && (
        <div className={b.switchRow}>
          <button type="button" className="btn ghost sm" data-testid="see-all-plans" onClick={() => setShowAll((v) => !v)}>{showAll ? t("billing.showFewerPlans") : t("billing.seeAllPlans")}</button>
        </div>
      )}
      <div className="plans">
        {list.map((p) => {
          const iv = intervalFor(p, interval);
          const range = seatRange(p);
          const inUse = sub.plan_code === p.code ? sub.seats_used : 0;
          const n = clampSeats(p, seats[p.code] ?? (sub.plan_code === p.code ? sub.seats_total : range.min), inUse);
          const extraUnit = extraCardPriceFor(p, iv);
          const extra = extraUnit === null ? 0 : clampExtraCards(cards[p.code] ?? (sub.plan_code === p.code ? sub.extra_cards ?? 0 : 0));
          const total = orderTotal(p, iv, n, extra) ?? 0;
          const unit = priceFor(p, iv) ?? 0;
          const isCurrent = sub.plan_code === p.code;
          const saved = planSaving(p);
          const mode = extrasMode(p);
          const word = PRICE_UNIT[`${p.per_seat ? "seat:" : ""}${iv}`];
          return (
            <div className={`plan ${isCurrent ? "current" : ""} ${a.planCard} ${isCurrent ? a.planCurrent : ""}`} key={p.code} data-plan={p.code}>
              {isCurrent && <span className="pill dark" style={{ alignSelf: "flex-start" }}>{t("billing.currentPlan")}</span>}
              {!isCurrent && rec?.code === p.code && <span className="pill accent" style={{ alignSelf: "flex-start" }} data-testid="recommended">{t("billing.recommended")}</span>}
              <h2 dir="auto">{planName(p, locale)}</h2>
              <div className={`price ${b.price}`}><AnimatedMoney minor={unit} currency={p.currency} /><small> {t(word)}</small></div>
              <div className="hint">
                {iv === "month" ? t("billing.renewsUntilCancelMonth") : t("billing.renewsUntilCancel")}
                {iv === "year" && saved > 0 && <> <span className={b.save}>{t("billing.savePct", { n: number(saved) })}</span></>}
                {iv !== interval && <> <span className={b.yearlyOnly}>{t(iv === "year" ? "billing.yearlyOnly" : "billing.monthlyOnly")}</span></>}
              </div>
              <ul>
                <li><Icon name="check" size="s" />{p.per_seat ? t("billing.oneCardPerSeat") : t("billing.cardsEach", { n: p.max_cards })}</li>
                {planFeatures(p, locale).map((f) => <li key={f}><Icon name="check" size="s" />{f}</li>)}
              </ul>
              {p.feature_keys && !includesAll(p.feature_keys) && <p className="hint">{t("billing.featIncludes")}: {includedFeatures(p.feature_keys).map((k) => t(k)).join(", ")}</p>}
              {mode !== "none" && <p className="hint"><b>{t(mode === "all" ? "billing.pricingExtrasAll" : "billing.pricingExtrasBuy")}</b></p>}
              {p.per_seat && (
                <div data-testid={`seats-${p.code}`}>
                  <small>{range.max === null ? t("billing.pricingMinSeats", { n: number(range.min) }) : t("billing.pricingSeatRange", { min: number(range.min), max: number(range.max) })}</small>
                  <Stepper label={t("billing.seats")} value={n} min={range.min} max={range.max ?? 5000} onChange={(v) => setSeats({ ...seats, [p.code]: clampSeats(p, v, inUse) })} />
                  <div className="hint" data-testid="seat-total">{t("billing.seatsTimes", { n: number(n), price: money(unit, p.currency) })}</div>
                </div>
              )}
              {extraUnit !== null && (
                <div data-testid={`extra-cards-${p.code}`}>
                  <small>{t("billing.pricingExtraCard", { price: money(extraUnit, p.currency) })}</small>
                  <Stepper label={t("billing.extraCards")} value={extra} min={0} max={MAX_EXTRA_CARDS} onChange={(v) => setCards({ ...cards, [p.code]: clampExtraCards(v) })} />
                </div>
              )}
              <button type="button" className="btn" disabled={checkout.isPending || blocked} onClick={() => { onError(null); checkout.mutate({ plan: p, seats: n, extra }); }}>
                {checkout.isPending ? t("billing.oneMoment") : t(iv === "month" ? "billing.subscribeForMonth" : "billing.subscribeFor", { price: money(total, p.currency) })}
              </button>
            </div>
          );
        })}
        {quotePlan && <EnterpriseCard plan={quotePlan} onError={onError} />}
        {list.length === 0 && !quotePlan && <div className="panel"><Empty title={t("billing.noPlans")}>{t("billing.noPlansText")}</Empty></div>}
      </div>
    </>
  );
}
