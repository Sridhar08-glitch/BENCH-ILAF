// Pure helpers of the plan set that has a monthly and a yearly price: what a plan costs at an interval, the cheapest-first order,
// seat limits, the total of an order and the saving of the year. Used by the public price list and the billing page.
// Money is always minor units of QAR. Prices are never written here: they come from the API.
import type { Plan } from "@/lib/types";

export type Interval = "month" | "year";

type PlanPrices = Pick<Plan, "interval" | "price_minor" | "monthly_price_minor" | "price_month_minor" | "price_year_minor">;

/** The price of one period at `interval` (per seat for a seat plan); null when the plan is not sold at that interval. */
export function priceFor(plan: PlanPrices, interval: Interval): number | null {
  if (interval === "month") {
    if (plan.price_month_minor !== undefined) return plan.price_month_minor;
    return plan.interval === "month" ? plan.price_minor : plan.monthly_price_minor ?? null;
  }
  if (plan.price_year_minor !== undefined) return plan.price_year_minor;
  return plan.interval === "year" ? plan.price_minor : null;
}

/** The price of one extra card at `interval`; null when the plan sells none. */
export function extraCardPriceFor(plan: Pick<Plan, "extra_card_month_minor" | "extra_card_year_minor">, interval: Interval): number | null {
  const v = interval === "month" ? plan.extra_card_month_minor : plan.extra_card_year_minor;
  return v ?? null;
}

/** The intervals a plan is sold at, month first. */
export function offeredIntervals(plan: PlanPrices): Interval[] {
  return (["month", "year"] as const).filter((i) => (priceFor(plan, i) ?? 0) > 0);
}

/** The interval to show when the person picked `wanted`: the wanted one when the plan sells it, else the one it sells. */
export function intervalFor(plan: PlanPrices, wanted: Interval): Interval {
  const offered = offeredIntervals(plan);
  if (offered.includes(wanted)) return wanted;
  return offered[0] ?? wanted;
}

/** The whole percent a year saves against twelve months; 0 when either price is missing or the year is not cheaper. */
export function savingPercent(monthMinor: number | null | undefined, yearMinor: number | null | undefined): number {
  if (!monthMinor || !yearMinor || monthMinor <= 0 || yearMinor <= 0) return 0;
  const p = Math.round((1 - yearMinor / (monthMinor * 12)) * 100);
  return p > 0 ? p : 0;
}

/** The saving of a plan: the number the API sends, else worked out from its two prices. */
export function planSaving(plan: PlanPrices & Pick<Plan, "yearly_saving_percent">): number {
  return plan.yearly_saving_percent ?? savingPercent(priceFor(plan, "month"), priceFor(plan, "year"));
}

/** The best saving among the plans (for the Yearly tab). */
export function bestPlanSaving(plans: readonly (PlanPrices & Pick<Plan, "yearly_saving_percent">)[]): number {
  return plans.reduce((m, p) => Math.max(m, planSaving(p)), 0);
}

/** Staff side: how many months of the monthly price the yearly price equals (one decimal), or null. */
export function monthsForYear(monthMinor: number | null | undefined, yearMinor: number | null | undefined): number | null {
  if (!monthMinor || !yearMinor || monthMinor <= 0 || yearMinor <= 0) return null;
  return Math.round((yearMinor / monthMinor) * 10) / 10;
}

type Listed = Pick<Plan, "code" | "purchasable" | "by_quote" | "legacy" | "min_seats" | "per_seat"> & { per_card?: boolean } & PlanPrices;

/** Plans a customer may see: not retired, not the free trial, not per-card, not switched off. By-quote plans stay (their own card). */
export function listedPlans<T extends Listed>(plans: readonly T[]): T[] {
  return plans.filter((p) => p.purchasable !== false && !p.legacy && !p.per_card && p.code !== "free" && (p.by_quote || offeredIntervals(p).length > 0));
}

/** The cheapest possible month of a plan: a seat plan counts its minimum seats; by-quote plans last. */
export function cheapestMonth(plan: Listed): number {
  if (plan.by_quote) return Number.MAX_SAFE_INTEGER;
  const unit = priceFor(plan, "month") ?? (priceFor(plan, "year") ?? 0) / 12;
  return unit * (plan.per_seat ? Math.max(1, plan.min_seats) : 1);
}

/** Cheapest first (what GET plans already does; this keeps the page right when it does not). */
export function sortPlans<T extends Listed>(plans: readonly T[]): T[] {
  return [...plans].sort((a, b) => cheapestMonth(a) - cheapestMonth(b));
}

/** The seats allowed: min (at least 1) and max (null = no cap). */
export function seatRange(plan: Pick<Plan, "min_seats" | "max_seats">): { min: number; max: number | null } {
  return { min: Math.max(1, plan.min_seats || 1), max: plan.max_seats ?? null };
}

/** Keeps a seat count inside the plan's range (and never below `inUse`, the seats already taken). */
export function clampSeats(plan: Pick<Plan, "min_seats" | "max_seats">, wanted: number, inUse = 0): number {
  const { min, max } = seatRange(plan);
  let n = Number.isFinite(wanted) ? Math.floor(wanted) : min;
  n = Math.max(n, min, inUse);
  if (max !== null) n = Math.min(n, max);
  return n;
}

/** The most extra cards one order may ask for. */
export const MAX_EXTRA_CARDS = 50;

export function clampExtraCards(wanted: number, max = MAX_EXTRA_CARDS): number {
  if (!Number.isFinite(wanted)) return 0;
  return Math.min(Math.max(0, Math.floor(wanted)), max);
}

/** What one payment costs: price x seats (flat plans x1) plus extra cards. Null when the plan is not sold at that interval. */
export function orderTotal(
  plan: PlanPrices & Pick<Plan, "per_seat" | "extra_card_month_minor" | "extra_card_year_minor">,
  interval: Interval,
  seats: number,
  extraCards: number,
): number | null {
  const unit = priceFor(plan, interval);
  if (unit === null) return null;
  const extra = extraCardPriceFor(plan, interval);
  return unit * (plan.per_seat ? Math.max(1, seats) : 1) + (extra ? extra * Math.max(0, extraCards) : 0);
}

/** What extras a plan carries: all of them, none but they can be bought, or none. */
export type ExtrasMode = "all" | "buy" | "none";

export function extrasMode(plan: Pick<Plan, "included_extras" | "allow_extras">): ExtrasMode {
  if (plan.included_extras === "all") return "all";
  return plan.allow_extras ? "buy" : "none";
}

/** The body of a checkout call for the new plan set. */
export function checkoutBody(
  plan: Pick<Plan, "code" | "per_seat" | "min_seats" | "max_seats" | "extra_card_month_minor" | "extra_card_year_minor">,
  interval: Interval,
  seats: number,
  extraCards: number,
) {
  return {
    plan_code: plan.code,
    interval,
    seats: plan.per_seat ? clampSeats(plan, seats) : undefined,
    extra_cards: extraCardPriceFor(plan, interval) !== null && extraCards > 0 ? clampExtraCards(extraCards) : undefined,
  };
}

/** The usual plan codes for an account type, best first (the name is read from the plans API). */
export function usualPlanCodes(accountType: string | undefined): string[] {
  switch (accountType) {
    case "home_business": return ["starter"];
    case "company": return ["team"];
    case "enterprise": return ["enterprise"];
    default: return ["professional", "starter"];
  }
}

/** The plan named to a person on a free trial: the first usual plan for their account type that is on the list. */
export function recommendedPlan<T extends Pick<Plan, "code">>(plans: readonly T[] | undefined, accountType: string | undefined): T | undefined {
  if (!plans) return undefined;
  for (const code of usualPlanCodes(accountType)) {
    const found = plans.find((p) => p.code === code);
    if (found) return found;
  }
  return undefined;
}

/** The cheapest price line of a plan for a sentence: the monthly price when there is one, else the yearly price; null for a plan by quote. */
export function fromPrice(plan: PlanPrices & Pick<Plan, "by_quote" | "per_seat">): { minor: number; interval: Interval; perSeat: boolean } | null {
  if (plan.by_quote) return null;
  const month = priceFor(plan, "month");
  if (month !== null && month > 0) return { minor: month, interval: "month", perSeat: plan.per_seat };
  const year = priceFor(plan, "year");
  return year !== null && year > 0 ? { minor: year, interval: "year", perSeat: plan.per_seat } : null;
}
