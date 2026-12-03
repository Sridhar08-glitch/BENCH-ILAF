// The rules of the pay screen and the extras locks as pure functions: which extras can be ticked together, what the total is,
// which sections need which extra and how a counter or an error reads. No React and no network, so tests can run them.
import type { Catalogue, Entitlements, Extra, ExtraFlag, LimitRow, LimitUnit, Purchase } from "./api";

/** The name of an extra in the screen's language (Arabic falls back to English when staff left it empty). */
export function extraName(e: { name_en: string; name_ar: string }, locale: string): string {
  return locale === "ar" && e.name_ar.trim() ? e.name_ar : e.name_en;
}

export function extraDescription(e: Pick<Extra, "description_en" | "description_ar">, locale: string): string {
  return locale === "ar" && e.description_ar.trim() ? e.description_ar : e.description_en;
}

/** The section extra a limit pack builds on: "products_pack" -> "products". Null for any other extra. */
export function parentCode(e: Pick<Extra, "code" | "kind">, all: readonly Pick<Extra, "code">[]): string | null {
  if (e.kind !== "limit_pack") return null;
  const guess = e.code.replace(/_pack$/, "");
  return all.some((x) => x.code === guess) ? guess : null;
}

/** The packs of a section extra: "products" -> ["products_pack"]. */
export function packsOf(code: string, all: readonly Pick<Extra, "code" | "kind">[]): string[] {
  return all.filter((x) => x.kind === "limit_pack" && parentCode(x, all) === code).map((x) => x.code);
}

/** What is ticked: a set of codes. Ticking a pack ticks the section it builds on; unticking a section unticks its packs. */
export function toggleExtra(selected: readonly string[], code: string, all: readonly Extra[]): string[] {
  const set = new Set(selected);
  const extra = all.find((x) => x.code === code);
  if (!extra) return [...set];
  if (set.has(code)) {
    set.delete(code);
    for (const p of packsOf(code, all)) set.delete(p);
  } else {
    set.add(code);
    const parent = parentCode(extra, all);
    if (parent) set.add(parent);
  }
  return order(Array.from(set), all);
}

/** In the order of the catalogue. */
export function order(codes: readonly string[], all: readonly Extra[]): string[] {
  const rank = new Map(all.map((x, i) => [x.code, i]));
  return codes.filter((c) => rank.has(c)).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
}

/** True when a pack cannot be ticked because the section it builds on is neither ticked nor already on the card. */
export function packBlocked(extra: Extra, selected: readonly string[], owned: readonly string[], all: readonly Extra[]): boolean {
  const parent = parentCode(extra, all);
  return !!parent && !selected.includes(parent) && !owned.includes(parent);
}

/** The total of the base card and the ticked extras, in minor units (one year). Only extras sold per year add to the yearly total. */
export function totals(base: Extra | null, selected: readonly string[], all: readonly Extra[], includeBase = true): { total: number; recurring: number } {
  let total = includeBase && base ? base.price_minor : 0;
  let recurring = includeBase && base && base.interval === "year" ? base.price_minor : 0;
  for (const code of selected) {
    const e = all.find((x) => x.code === code);
    if (!e) continue;
    total += e.price_minor;
    if (e.interval === "year") recurring += e.price_minor;
  }
  return { total, recurring };
}

/** The body the quote and buy calls take. */
export function buyExtras(selected: readonly string[]): { code: string }[] {
  return selected.map((code) => ({ code }));
}

// ---------------------------------------------------------------- locks in the editor
export type SectionExtra = "video" | "products" | "booking" | "gallery" | "event" | "team";

/** The extra each section kind needs. Hours and map belong to the base card. */
export const SECTION_EXTRA: Record<string, ExtraFlag | null> = {
  video: "video", products: "products", booking: "booking", gallery: "gallery", event: "event", team: "team", hours: null, map: null,
};

/** The limit a section's content counts against. */
export const SECTION_UNIT: Partial<Record<string, LimitUnit>> = { video: "videos", products: "products", booking: "bookings", gallery: "photos", event: "events", team: "people" };

/** Does this card have the extra a section needs? Without entitlements (an older API, or still loading) nothing is locked. */
export function sectionLocked(kind: string, ent: Entitlements | null | undefined): boolean {
  if (!ent || ent.unlimited) return false;
  const need = SECTION_EXTRA[kind];
  if (!need) return false;
  return ent.extras[need] === false;
}

export function featureLocked(flag: ExtraFlag, ent: Entitlements | null | undefined): boolean {
  if (!ent || ent.unlimited) return false;
  return ent.extras[flag] === false;
}

/** The catalogue entry for the extra a flag stands for. */
export function extraFor(flag: string, cat: Catalogue | null | undefined): Extra | null {
  return cat?.extras.find((e) => e.code === flag) ?? null;
}

/** "3 of 5": the counter row of a limit, or null when the card has no number for it (unlimited or unknown). */
export function counterOf(ent: Entitlements | null | undefined, unit: LimitUnit): LimitRow | null {
  if (!ent || ent.unlimited) return null;
  const row = ent.limits[unit];
  return row && row.limit !== null ? row : null;
}

export function atLimit(row: LimitRow | null): boolean {
  return !!row && row.limit !== null && row.used >= row.limit;
}

/** Trial and unpaid cards have no extras: the pay screen is the way in. */
export function isTrial(ent: Entitlements | null | undefined): boolean {
  return !!ent && (ent.mode === "trial" || ent.mode === "none");
}

// ---------------------------------------------------------------- what a purchase holds
export function ownedCodes(p: Purchase | null | undefined): string[] {
  return (p?.extras ?? []).filter((x) => x.live || x.pending).map((x) => x.code);
}

/** The extras still on sale for a card: not owned yet, a pack only when its section is owned. */
export function addable(cat: Catalogue, p: Purchase | null | undefined): Extra[] {
  const owned = ownedCodes(p);
  return cat.extras.filter((e) => e.active && !owned.includes(e.code) && (e.kind !== "limit_pack" || !packBlocked(e, [], owned, cat.extras)));
}

/** Can the card still be bought or changed? A card that never was bought has no purchase. */
export function isPaid(p: Purchase | null | undefined): boolean {
  return !!p && (p.status === "active" || (p.status === "expired" && p.live));
}

// ---------------------------------------------------------------- errors
export interface ExtraErrorInfo {
  kind: "extra_required" | "extra_limit" | "subscription_required";
  /** The code of the extra to buy (extra_required) or of the pack (extra_limit), when known. */
  extra: string | null;
}

/** What an API error asks for, when it is one of the extra errors; null for any other error. */
export function extraErrorInfo(e: unknown): ExtraErrorInfo | null {
  const err = e as { code?: unknown; data?: Record<string, unknown> } | null;
  const code = err?.code;
  if (code === "subscription_required") return { kind: "subscription_required", extra: null };
  if (code === "extra_required") return { kind: "extra_required", extra: typeof err?.data?.extra === "string" ? err.data.extra : null };
  if (code === "extra_limit") {
    const pack = err?.data?.pack as { code?: unknown } | null | undefined;
    return { kind: "extra_limit", extra: pack && typeof pack.code === "string" ? pack.code : null };
  }
  return null;
}
