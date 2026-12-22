// What a workspace can buy on its plan (GET workspaces/{id}/billing/options): the shapes, and pure helpers that map them to rows
// for the billing page (extras of one card with their price lines, extra-card totals, which renewal date applies).
import type { Interval } from "./offer";
import type { Plan } from "@/lib/types";

export interface BoughtExtra { id: string; code: string; interval: Interval; price_minor: number; currency?: string; cancelled: boolean; ends_at: string | null }

export interface PurchasableExtra {
  code: string;
  name_en: string;
  name_ar: string;
  kind?: string;
  price_month_minor: number | null;
  price_year_minor: number | null;
  /** The price for the subscription's own interval. */
  unit_price_minor: number;
  interval?: Interval;
  limit_value?: number | null;
  limit_unit?: string;
}

export interface CardExtras { card_id: string; name: string; bought: BoughtExtra[]; purchasable: PurchasableExtra[] }

export interface BillingOptions {
  live: boolean;
  plan: Plan | null;
  interval: Interval | null;
  intervals?: Interval[];
  seats?: { per_seat: boolean; min: number; max: number | null; current: number };
  cards?: { per_seat_included: number; allowed: number; used: number };
  extra_cards: { offered: boolean; unit_price_minor?: number; month_minor?: number | null; year_minor?: number | null; bought?: number; next?: number | null; max_buy?: number | null };
  extras: { allowed: boolean; included: "all" | string[]; cards: CardExtras[] };
  ends_at?: string | null;
}

/** The name of an extra in the UI language (Arabic when set, else English). */
export function extraName(e: Pick<PurchasableExtra, "name_en" | "name_ar">, locale: string): string {
  return locale === "ar" && e.name_ar?.trim() ? e.name_ar : e.name_en;
}

export interface ExtraRow {
  code: string;
  name: PurchasableExtra;
  /** "bought" runs now, "cancelled" runs to `endsAt` and stops, "available" can be bought. */
  state: "bought" | "cancelled" | "available";
  priceMinor: number;
  /** The id of the bought row (to cancel it). */
  boughtId: string | null;
  endsAt: string | null;
}

/** Every extra the card can have, with its state: bought ones first (live, then ending), then the ones that can be bought. */
export function extraRows(card: CardExtras): ExtraRow[] {
  const byCode = new Map(card.purchasable.map((p) => [p.code, p]));
  const rows: ExtraRow[] = [];
  const seen = new Set<string>();
  for (const b of card.bought) {
    const info = byCode.get(b.code);
    seen.add(b.code);
    rows.push({
      code: b.code, name: info ?? { code: b.code, name_en: b.code, name_ar: "", price_month_minor: null, price_year_minor: null, unit_price_minor: b.price_minor },
      state: b.cancelled ? "cancelled" : "bought", priceMinor: b.price_minor, boughtId: b.id, endsAt: b.ends_at,
    });
  }
  for (const p of card.purchasable) {
    if (seen.has(p.code)) continue;
    rows.push({ code: p.code, name: p, state: "available", priceMinor: p.unit_price_minor, boughtId: null, endsAt: null });
  }
  const rank = { bought: 0, cancelled: 1, available: 2 } as const;
  return rows.sort((a, b) => rank[a.state] - rank[b.state]);
}

/** What the bought extras of the whole workspace cost for one period (cancelled ones still run to their end but do not renew). */
export function boughtExtrasTotal(cards: readonly CardExtras[]): number {
  return cards.reduce((sum, c) => sum + c.bought.filter((b) => !b.cancelled).reduce((s, b) => s + b.price_minor, 0), 0);
}

/** The number of extra cards the stepper may reach: the plan's most, or the global cap. */
export function extraCardCeiling(o: Pick<BillingOptions, "extra_cards">, cap = 50): number {
  const max = o.extra_cards.max_buy;
  return typeof max === "number" ? Math.min(max, cap) : cap;
}

/** The total of N extra cards for one period at the subscription's interval. */
export function extraCardsCost(o: Pick<BillingOptions, "extra_cards">, n: number): number {
  return (o.extra_cards.unit_price_minor ?? 0) * Math.max(0, n);
}

/** True when the plan the owner has is no longer sold (the plans list holds only sold plans). Waits for the list. */
export function planIsRetired(code: string | null | undefined, plans: readonly Plan[] | undefined): boolean {
  if (!code || code === "free" || !plans || plans.length === 0) return false;
  const found = plans.find((p) => p.code === code);
  return !found || !!found.legacy;
}

/** Which of the live plans the owner can choose at renewal: right kind of workspace, not by quote (it has its own card), sold. */
export function choosablePlans(plans: readonly Plan[], kind: "personal" | "company"): Plan[] {
  return plans.filter((p) => p.kind === kind && p.purchasable !== false && !p.by_quote && !p.legacy && p.code !== "free");
}
