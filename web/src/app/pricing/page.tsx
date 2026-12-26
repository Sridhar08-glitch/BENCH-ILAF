import type { Metadata } from "next";
import Link from "next/link";
import { AnimatedLogo } from "@/components/brand/AnimatedLogo";
import { PublicFooter } from "@/components/brand/PublicFooter";
import { API_SERVER_URL, APP_NAME } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";
import { planFeatures, planName } from "@/lib/billing/plans";
import { bestPlanSaving, extraCardPriceFor, extrasMode, intervalFor, planSaving, priceFor, seatRange, type Interval } from "@/lib/billing/offer";
import { includedFeatures, includesAll } from "@/lib/planFeatures";
import { pricingPlans } from "@/lib/pricing";
import type { Plan } from "@/lib/types";
import s from "./pricing.module.css";

// The public price list. The plans come from the same API the staff edit (Billing > Plans), so a price or a feature line changed
// there shows here at once; nothing is hard-coded except the Free trial card. The Monthly | Yearly switch is two radio buttons and CSS
// (:has), so it works without script and the page opens on Yearly.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("billing.pricingTitle") };
}

async function loadPlans(): Promise<Plan[]> {
  try {
    const res = await fetch(`${API_SERVER_URL}/plans`, { cache: "no-store" });
    if (!res.ok) return [];
    const data: unknown = await res.json();
    return Array.isArray(data) ? (data as Plan[]) : [];
  } catch {
    return [];
  }
}

export default async function PricingPage() {
  const { t, money, number, locale } = await getI18n();
  const plans = pricingPlans(await loadPlans());
  const sold = plans.filter((p) => !p.by_quote);
  const quote = plans.filter((p) => p.by_quote);
  const hasMonth = sold.some((p) => priceFor(p, "month") !== null);
  const saving = bestPlanSaving(sold);

  function Block({ p, wanted }: { p: Plan; wanted: Interval }) {
    const iv = intervalFor(p, wanted);
    const unit = priceFor(p, iv) ?? 0;
    const extra = extraCardPriceFor(p, iv);
    const word = p.per_seat ? (iv === "month" ? t("billing.perSeatMonth") : t("billing.perSeatYear")) : iv === "month" ? t("billing.perMonth") : t("billing.perYear");
    return (
      <div className={s.priceBox} data-iv={wanted}>
        <p className={s.price}>
          {money(unit, p.currency)}
          <small> {word}</small>
        </p>
        {iv !== wanted ? <p className={s.small}>{t(iv === "year" ? "billing.yearlyOnly" : "billing.monthlyOnly")}</p>
          : iv === "year" && planSaving(p) > 0 ? <p className={s.small}><span className={s.save}>{t("billing.savePct", { n: number(planSaving(p)) })}</span></p> : null}
        {extra !== null && extra > 0 && <p className={s.small} data-testid="extra-card-price">{t("billing.pricingExtraCard", { price: money(extra, p.currency) })}</p>}
      </div>
    );
  }

  return (
    <div className={s.shell}>
    <main className={s.page}>
      <header className={s.top}>
        <AnimatedLogo label={t("common.homeOf", { app: APP_NAME })} />
        <span style={{ display: "flex", gap: 8 }}><Link className="btn ghost sm" href="/login">{t("auth.signIn")}</Link><Link className="btn sm" href="/register">{t("landing.startFree")}</Link></span>
      </header>
      <div className={s.head}>
        <h1>{t("billing.pricingTitle")}</h1>
        <p>{t("billing.pricingLead")}</p>
      </div>
      {plans.length === 0 && <p className={s.note}>{t("billing.pricingEmpty")}</p>}
      <div className={s.wrap}>
        <input className={s.radio} type="radio" name="interval" id="iv-month" aria-label={t("billing.monthly")} />
        <input className={s.radio} type="radio" name="interval" id="iv-year" defaultChecked aria-label={t("billing.yearly")} />
        {hasMonth && (
          <div className={s.switch} role="group" aria-label={t("billing.intervalAria")} data-testid="interval-switch">
            <label htmlFor="iv-month">{t("billing.monthly")}</label>
            <label htmlFor="iv-year">{t("billing.yearly")}{saving > 0 && <span className={s.save}>{t("billing.savePct", { n: number(saving) })}</span>}</label>
          </div>
        )}
        <div className={s.grid}>
          <section className={s.plan} data-plan="free">
            <h2>{t("billing.pricingFree")}</h2>
            <p className={s.price}>{t("billing.pricingFreePrice")}</p>
            <p className={s.note}>{t("billing.pricingFreeText")}</p>
            <Link className="btn ghost" href="/register">{t("billing.pricingFreeCta")}</Link>
          </section>
          {sold.map((p) => {
            const { min, max } = seatRange(p);
            const mode = extrasMode(p);
            return (
              <section className={s.plan} key={p.code} data-plan={p.code}>
                <h2>{planName(p, locale)}</h2>
                <Block p={p} wanted="year" />
                <Block p={p} wanted="month" />
                <p className={s.note}>
                  {p.per_seat ? t("billing.pricingCardsSeat", { n: number(p.max_cards) }) : t("billing.cardsEach", { n: p.max_cards })}
                </p>
                {p.per_seat && <p className={s.note} data-testid="seat-range">{max === null ? t("billing.pricingMinSeats", { n: number(min) }) : t("billing.pricingSeatRange", { min: number(min), max: number(max) })}</p>}
                <ul>{planFeatures(p, locale).map((f) => <li key={f}>{f}</li>)}</ul>
                {p.feature_keys && <p className={s.note} data-testid="plan-includes">{t("billing.featIncludes")}: {includesAll(p.feature_keys) ? t("billing.featAll") : includedFeatures(p.feature_keys).map((k) => t(k)).join(", ")}</p>}
                {mode !== "none" && <p className={s.strong} data-testid="plan-extras">{t(mode === "all" ? "billing.pricingExtrasAll" : "billing.pricingExtrasBuy")}</p>}
                <Link className="btn" href="/register">{t("billing.pricingChoose")}</Link>
              </section>
            );
          })}
          {quote.map((p) => (
            <section className={`${s.plan} ${s.dark}`} key={p.code} data-plan={p.code}>
              <h2>{planName(p, locale)}</h2>
              <p className={s.price}>{t("billing.pricingQuote")}</p>
              <p className={s.note}>{t("billing.pricingQuoteText")}</p>
              <ul>{planFeatures(p, locale).map((f) => <li key={f}>{f}</li>)}</ul>
              {extrasMode(p) === "all" && <p className={s.strong}>{t("billing.pricingExtrasAll")}</p>}
              <Link className="btn" href="/request-access">{t("billing.pricingQuote")}</Link>
            </section>
          ))}
          {quote.length === 0 && (
            <section className={`${s.plan} ${s.dark} ${s.band}`}>
              <h2>{t("billing.pricingCorpTitle")}</h2>
              <p className={s.price}>{t("billing.pricingCustom")}</p>
              <p className={s.note}>{t("billing.pricingCorpText")}</p>
              <Link className="btn" href="/request-access">{t("billing.pricingCorpCta")}</Link>
            </section>
          )}
        </div>
      </div>
    </main>
    <PublicFooter />
    </div>
  );
}
