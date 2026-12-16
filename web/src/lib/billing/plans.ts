// Pure helpers for the plan chooser and the renewal state of the billing page.
import type { Plan, Subscription } from "@/lib/types";

export type BillingInterval = "year" | "month";

/** True when at least one plan can be bought month by month: only then the Monthly | Yearly switch is shown. */
export function hasMonthly(plans: readonly Plan[]): boolean {
  return plans.some((p) => !!p.monthly_price_minor && p.monthly_price_minor > 0);
}

/** The interval a plan is really sold at when the person picked `wanted`: a plan with no monthly price stays yearly. */
export function effectiveInterval(plan: Plan, wanted: BillingInterval): BillingInterval {
  return wanted === "month" && plan.monthly_price_minor ? "month" : "year";
}

/** The unit price (per seat for a seat plan) of a plan at the chosen interval, in minor units. */
export function unitPrice(plan: Plan, wanted: BillingInterval): number {
  return effectiveInterval(plan, wanted) === "month" ? (plan.monthly_price_minor ?? plan.price_minor) : plan.price_minor;
}

/** What one payment costs for `seats` seats (a plan that is not per seat ignores them). */
export function planTotal(plan: Plan, wanted: BillingInterval, seats: number): number {
  return unitPrice(plan, wanted) * (plan.per_seat ? Math.max(1, seats) : 1);
}

/** The biggest yearly saving among the plans, in whole percent (0 when no plan shows one). */
export function bestSaving(plans: readonly Plan[]): number {
  return plans.reduce((m, p) => Math.max(m, p.yearly_saving_percent ?? 0), 0);
}

/** What the person sees about the renewal: "renews" (auto-renew on), "ends" (switched off or paid once) or "none". */
export type RenewalState = "renews" | "ends" | "ended" | "none";

export function renewalState(sub: Pick<Subscription, "status" | "ends_at" | "auto_renew" | "cancel_at_period_end">): RenewalState {
  if (sub.status === "none" || !sub.ends_at) return "none";
  if (sub.status === "expired") return "ended";
  return sub.auto_renew && !sub.cancel_at_period_end ? "renews" : "ends";
}

/** Which renewal button the owner gets: switch it off, switch it back on, or none. */
export function renewalAction(
  sub: Pick<Subscription, "status" | "live" | "auto_renew" | "cancel_at_period_end">,
  opts: { isOwner: boolean; paidPlan: boolean; byQuote: boolean },
): "cancel" | "resume" | null {
  if (!opts.isOwner || !opts.paidPlan || opts.byQuote) return null;
  if (sub.status !== "active" || !sub.live) return null;
  if (sub.cancel_at_period_end) return "resume";
  return sub.auto_renew ? "cancel" : null;
}

export const CANCEL_REASONS = ["price", "unused", "switching", "short", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
