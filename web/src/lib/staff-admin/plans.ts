// The staff plan editor (Billing > Plans): the form state of one plan, the checks, and the body sent to PATCH staff/plans/{code}.
// Prices are typed in QAR (decimals allowed) and travel as minor units. A price that is switched off is sent as null (not offered).
import { minorToText, textToMinor } from "./catalogue";
import type { BillingPlan } from "./api";
import type { PlanFeatureKey } from "@/lib/types";
import { monthsForYear, savingPercent } from "@/lib/billing/offer";

/** Typed QAR ("19", "19.50", "19,5") to minor units; null when it is not a price. */
export const toMinor = textToMinor;

export type ExtrasChoice = "all" | "none" | "pick";

export interface PlanForm {
  name: string;
  nameAr: string;
  features: string;
  featuresAr: string;
  monthOn: boolean; month: string;
  yearOn: boolean; year: string;
  extraMonthOn: boolean; extraMonth: string;
  extraYearOn: boolean; extraYear: string;
  maxCards: string;
  minSeats: string;
  /** Empty = no cap. */
  maxSeats: string;
  perSeat: boolean;
  extras: ExtrasChoice;
  extrasPick: string[];
  allowExtras: boolean;
  keys: PlanFeatureKey[];
  active: boolean;
  order: string;
}

const lines = (text: string): string[] => text.split("\n").map((x) => x.trim()).filter(Boolean);

/** A plan retired from sale: read-only except on or off. */
export const isRetired = (p: Pick<BillingPlan, "legacy">): boolean => !!p.legacy;

const priceText = (minor: number | null | undefined): string => (minor === null || minor === undefined ? "" : minorToText(minor));

export function planFormOf(p: BillingPlan): PlanForm {
  const included = p.included_extras;
  return {
    name: p.name, nameAr: p.name_ar ?? "", features: p.features.join("\n"), featuresAr: (p.features_ar ?? []).join("\n"),
    monthOn: p.price_month_minor !== null && p.price_month_minor !== undefined, month: priceText(p.price_month_minor),
    yearOn: p.price_year_minor !== null && p.price_year_minor !== undefined, year: priceText(p.price_year_minor),
    extraMonthOn: p.extra_card_month_minor !== null && p.extra_card_month_minor !== undefined, extraMonth: priceText(p.extra_card_month_minor),
    extraYearOn: p.extra_card_year_minor !== null && p.extra_card_year_minor !== undefined, extraYear: priceText(p.extra_card_year_minor),
    maxCards: String(p.max_cards), minSeats: String(p.min_seats), maxSeats: p.max_seats === null || p.max_seats === undefined ? "" : String(p.max_seats),
    perSeat: p.per_seat,
    extras: included === "all" ? "all" : Array.isArray(included) && included.length > 0 ? "pick" : "none",
    extrasPick: Array.isArray(included) ? [...included] : [],
    allowExtras: !!p.allow_extras,
    keys: p.feature_keys ?? [], active: p.active, order: String(p.sort_order),
  };
}

export type PlanProblem = "name" | "month" | "year" | "extraMonth" | "extraYear" | "numbers" | "seats" | "noPrice" | "pick";

export const PLAN_PROBLEM: Record<PlanProblem, string> = {
  name: "Give the plan a name.",
  month: "Enter the monthly price in QAR, for example 19 or 19.50, or switch the monthly price off.",
  year: "Enter the yearly price in QAR, for example 190 or 190.50, or switch the yearly price off.",
  extraMonth: "Enter the monthly price of an extra card in QAR, or switch it off.",
  extraYear: "Enter the yearly price of an extra card in QAR, or switch it off.",
  numbers: "Cards, minimum seats and order must be whole numbers (cards and minimum seats at least 1).",
  seats: "The most seats must be a whole number, not lower than the minimum seats. Leave it empty for no cap.",
  noPrice: "A plan on sale needs a monthly or a yearly price.",
  pick: "Pick at least one extra, or choose All or None.",
};

/** What is wrong with the form (empty = it can be sent). A by-quote plan has no list price, so its prices are not checked. */
export function planProblems(f: PlanForm, opts: { byQuote?: boolean; retired?: boolean } = {}): PlanProblem[] {
  if (opts.retired) return [];
  const out: PlanProblem[] = [];
  if (!f.name.trim()) out.push("name");
  const whole = (t: string, min: number) => /^\d{1,6}$/.test(t.trim()) && Number(t) >= min;
  if (!whole(f.maxCards, 1) || !whole(f.minSeats, 1) || !whole(f.order, 0)) out.push("numbers");
  if (f.maxSeats.trim() !== "" && (!whole(f.maxSeats, 1) || Number(f.maxSeats) < Number(f.minSeats))) out.push("seats");
  if (!opts.byQuote) {
    if (f.monthOn && toMinor(f.month) === null) out.push("month");
    if (f.yearOn && toMinor(f.year) === null) out.push("year");
    if (!f.perSeat) {
      if (f.extraMonthOn && toMinor(f.extraMonth) === null) out.push("extraMonth");
      if (f.extraYearOn && toMinor(f.extraYear) === null) out.push("extraYear");
    }
    if (f.active && !f.monthOn && !f.yearOn) out.push("noPrice");
  }
  if (f.extras === "pick" && f.extrasPick.length === 0) out.push("pick");
  return out;
}

/** The body of the save. A retired plan only sends on or off. Extra-card prices are never sent for a per-seat plan (the server refuses them). */
export function planBodyOf(f: PlanForm, opts: { byQuote?: boolean; retired?: boolean } = {}): Record<string, unknown> {
  if (opts.retired) return { active: f.active };
  const body: Record<string, unknown> = {
    name: f.name.trim(), name_ar: f.nameAr.trim(), features: lines(f.features), features_ar: lines(f.featuresAr),
    max_cards: Number(f.maxCards), min_seats: Number(f.minSeats), max_seats: f.maxSeats.trim() === "" ? null : Number(f.maxSeats),
    per_seat: f.perSeat, included_extras: f.extras === "all" ? "all" : f.extras === "none" ? [] : f.extrasPick,
    allow_extras: f.extras === "all" ? false : f.allowExtras, feature_keys: f.keys, active: f.active, sort_order: Number(f.order),
  };
  if (!opts.byQuote) {
    body.price_month_minor = f.monthOn ? toMinor(f.month) : null;
    body.price_year_minor = f.yearOn ? toMinor(f.year) : null;
    body.extra_card_month_minor = f.perSeat || !f.extraMonthOn ? null : toMinor(f.extraMonth);
    body.extra_card_year_minor = f.perSeat || !f.extraYearOn ? null : toMinor(f.extraYear);
  }
  return body;
}

/** "Yearly = 10 months of monthly (saves 17%)" or an empty text when either price is missing. */
export function savingHint(f: Pick<PlanForm, "monthOn" | "month" | "yearOn" | "year">): string {
  if (!f.monthOn || !f.yearOn) return "";
  const m = toMinor(f.month), y = toMinor(f.year);
  const months = monthsForYear(m, y);
  if (months === null) return "";
  const pct = savingPercent(m, y);
  const word = Number.isInteger(months) ? String(months) : months.toFixed(1);
  return pct > 0 ? `Yearly = ${word} months of monthly (saves ${pct}%).` : `Yearly = ${word} months of monthly (no saving).`;
}

/** The price cell of the plans table: "19.00 / month, 190.00 / year", "By quote" or "Not on sale". */
export function pricesWord(p: Pick<BillingPlan, "by_quote" | "price_month_minor" | "price_year_minor" | "per_seat">, money: (m: number) => string): string {
  if (p.by_quote) return "By quote";
  const seat = p.per_seat ? " per seat" : "";
  const parts = [
    p.price_month_minor != null ? `${money(p.price_month_minor)}${seat} / month` : "",
    p.price_year_minor != null ? `${money(p.price_year_minor)}${seat} / year` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Not on sale";
}

/** The seats column: "5 to 50", "from 1" (no cap) or "-" for a flat plan. */
export function seatsWord(p: Pick<BillingPlan, "per_seat" | "min_seats" | "max_seats">): string {
  if (!p.per_seat) return "-";
  return p.max_seats == null ? `from ${p.min_seats}` : `${p.min_seats} to ${p.max_seats}`;
}

/** The extras column: "All included", "Buy as needed", "Picked: video, events" or "None". */
export function extrasWord(p: Pick<BillingPlan, "included_extras" | "allow_extras">): string {
  if (p.included_extras === "all") return "All included";
  const list = Array.isArray(p.included_extras) ? p.included_extras : [];
  const base = list.length ? `Included: ${list.join(", ")}` : "None included";
  return p.allow_extras ? `${base}; can be bought` : base;
}
