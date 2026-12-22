// The staff Catalogue of per-card extras: the shapes of its API, and the pure helpers of its form (money text, checks, the price-change note).
// Shapes follow EXTRAS_API_CONTRACT.md. Prices travel in minor units (fils); staff type them in QAR with two decimals.
import type { Extra, ExtraKind } from "@/lib/extras/api";

export interface CatalogueRow extends Extra {
  /** How many cards have this extra now. */
  cards: number;
  /** Yearly revenue of the extra at the snapshot prices the buyers pay, in minor units. */
  revenue_minor: number;
}

export interface CatalogueList { extras: CatalogueRow[]; applies_note?: string }

export interface PriceChange { from: number; to: number; applies: "next_renewal"; existing_buyers: number }
export type SavedExtra = CatalogueRow & { price_change: PriceChange | null };

export interface UsageRow { code: string; name_en: string; name_ar: string; currency: string; cards: number; revenue_minor: number }
export interface UsageReport { rows: UsageRow[]; currency: string; total_cards: number; total_revenue_minor: number }

export interface ExtraForm {
  code: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  kind: Exclude<ExtraKind, "base">;
  /** The yearly price as typed, in QAR ("60" or "60.50"). */
  price: string;
  /** The monthly price as typed; empty = not sold monthly. */
  priceMonth: string;
  currency: string;
  interval: "year" | "one_time";
  /** Empty = no number (all, or not applicable). */
  limit_value: string;
  limit_unit: string;
  active: boolean;
  sort_order: string;
}

export const LIMIT_UNITS = ["buttons", "videos", "products", "bookings", "photos", "events", "people", "domains"] as const;

export function emptyForm(): ExtraForm {
  return { code: "", name_en: "", name_ar: "", description_en: "", description_ar: "", kind: "section", price: "", priceMonth: "", currency: "QAR", interval: "year", limit_value: "", limit_unit: "", active: true, sort_order: "100" };
}

export function formOf(row: CatalogueRow): ExtraForm {
  return {
    code: row.code, name_en: row.name_en, name_ar: row.name_ar, description_en: row.description_en, description_ar: row.description_ar,
    kind: row.kind === "base" ? "section" : row.kind, price: minorToText(row.price_year_minor ?? row.price_minor), priceMonth: row.price_month_minor == null ? "" : minorToText(row.price_month_minor), currency: row.currency, interval: row.interval,
    limit_value: row.limit_value === null ? "" : String(row.limit_value), limit_unit: row.limit_unit, active: row.active, sort_order: String(row.sort_order),
  };
}

/** 6000 -> "60.00". */
export function minorToText(minor: number): string {
  return (minor / 100).toFixed(2);
}

/** "60" or "60,5" or "60.50" as minor units (6000, 6050); null when it is not an amount (digits, at most two decimals, not negative). */
export function textToMinor(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

export type FormProblem = "code" | "name" | "price" | "priceMonth" | "limit" | "unit" | "order" | "currency";

/** What is wrong with the form (an empty list means it can be sent). `creating` also checks the code. */
export function formProblems(f: ExtraForm, creating: boolean): FormProblem[] {
  const out: FormProblem[] = [];
  if (creating && !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(f.code.trim())) out.push("code");
  if (!f.name_en.trim()) out.push("name");
  if (textToMinor(f.price) === null) out.push("price");
  if (f.priceMonth.trim() !== "" && textToMinor(f.priceMonth) === null) out.push("priceMonth");
  if (f.limit_value.trim() !== "" && !/^\d{1,6}$/.test(f.limit_value.trim())) out.push("limit");
  if (f.limit_value.trim() !== "" && !f.limit_unit.trim()) out.push("unit");
  if (!/^\d{1,5}$/.test(f.sort_order.trim())) out.push("order");
  if (!/^[A-Za-z]{3}$/.test(f.currency.trim())) out.push("currency");
  return out;
}

/** The body of a create or update call. */
export function bodyOf(f: ExtraForm, creating: boolean) {
  const base = {
    name_en: f.name_en.trim(), name_ar: f.name_ar.trim(), description_en: f.description_en.trim(), description_ar: f.description_ar.trim(),
    price_minor: textToMinor(f.price) ?? 0, price_year_minor: textToMinor(f.price) ?? 0,
    price_month_minor: f.priceMonth.trim() === "" ? null : textToMinor(f.priceMonth), currency: f.currency.trim().toUpperCase(), interval: f.interval,
    limit_value: f.limit_value.trim() === "" ? null : Number(f.limit_value), limit_unit: f.limit_value.trim() === "" ? "" : f.limit_unit.trim(),
    active: f.active, sort_order: Number(f.sort_order), applies_to: "personal" as const,
  };
  return creating ? { code: f.code.trim(), kind: f.kind, ...base } : base;
}

/** True when saving would change the yearly or the monthly price of an extra that cards already have. */
export function priceChanged(row: CatalogueRow, f: ExtraForm): boolean {
  const year = textToMinor(f.price);
  const yearChanged = year !== null && year !== (row.price_year_minor ?? row.price_minor);
  const month = f.priceMonth.trim() === "" ? null : textToMinor(f.priceMonth);
  const monthChanged = (f.priceMonth.trim() === "" || month !== null) && month !== (row.price_month_minor ?? null);
  return yearChanged || monthChanged;
}

/** The warning shown before saving a price: it applies to new purchases now and to renewals later. */
export function priceWarning(row: CatalogueRow, f: ExtraForm, currencyText: (minor: number) => string): string | null {
  if (!priceChanged(row, f)) return null;
  const word = (m: number | null) => (m === null ? "not sold" : currencyText(m));
  const year = textToMinor(f.price) ?? (row.price_year_minor ?? row.price_minor);
  const month = f.priceMonth.trim() === "" ? null : textToMinor(f.priceMonth) ?? row.price_month_minor ?? null;
  const parts: string[] = [];
  if (year !== (row.price_year_minor ?? row.price_minor)) parts.push(`the yearly price from ${currencyText(row.price_year_minor ?? row.price_minor)} to ${currencyText(year)}`);
  if (month !== (row.price_month_minor ?? null)) parts.push(`the monthly price from ${word(row.price_month_minor ?? null)} to ${word(month)}`);
  const buyers = row.cards;
  const who = buyers === 0 ? "No card has this extra yet, so nobody is affected." : `${buyers} ${buyers === 1 ? "card has" : "cards have"} this extra and keep${buyers === 1 ? "s" : ""} the old price until ${buyers === 1 ? "its" : "their"} next renewal.`;
  return `This changes ${parts.join(" and ")}. New purchases pay the new price now; renewals pay it later. ${who}`;
}

/** "5 products", "1 video" or "All" for the limit column. */
export function limitWord(row: Pick<Extra, "limit_value" | "limit_unit">): string {
  return row.limit_value === null ? "All" : `${row.limit_value}${row.limit_unit ? ` ${row.limit_unit}` : ""}`;
}
