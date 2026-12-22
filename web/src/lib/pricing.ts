// The plans the public price list shows. `sellablePlans` is the flat, paid, not-by-quote set (kept for older callers);
// `pricingPlans` is the whole list of the page: sold plans cheapest first, Enterprise (by quote) last.
import { listedPlans, sortPlans } from "@/lib/billing/offer";
import type { Plan } from "@/lib/types";

export function sellablePlans(plans: readonly (Plan & { legacy?: boolean; per_card?: boolean })[]): Plan[] {
  return plans.filter((p) => p.purchasable !== false && !p.by_quote && !p.legacy && !p.per_card && p.price_minor > 0);
}

/** Every plan a visitor may see, cheapest first: retired, free, per-card and switched-off plans are left out. */
export function pricingPlans(plans: readonly Plan[]): Plan[] {
  return sortPlans(listedPlans(plans));
}
