// The choices on a product's detail popup, as pure functions: which option values are on offer, what the price is once
// they are chosen, how many can be bought and what an order line carries. No React, no browser, so the popup, the cart
// and the tests share one set of rules. The server prices and checks every line again; nothing here decides what is charged.
import { toMinor } from "./cart";

export { lineKey } from "./cart";

export type OptionType = "colour" | "size" | "text";
export const OPTION_TYPES: readonly OptionType[] = ["colour", "size", "text"];

export interface OptionValue {
  /** Given by the server. */
  id?: string;
  label: string;
  /** Colour swatches only: "#RRGGBB". */
  hex?: string | null;
  /** Extra price of this value, in the main unit as text ("5.00") or a number; may be negative. */
  price_delta?: string | number | null;
  /** Units left of this value; null or missing means not counted. Zero or less is sold out. Only the owner's answer has it. */
  stock?: number | null;
  /** The public answer says this instead of the stock figure. */
  sold_out?: boolean;
  /** The product picture that shows when this value is chosen. */
  image_id?: string | null;
}

export interface OptionGroup {
  name: string;
  type: OptionType;
  values: OptionValue[];
}

export interface ProductImage { id: string; url: string; order?: number; is_cover?: boolean }

/** The detail fields of a product. Every one is optional: a product from before they existed has none of them. */
export interface ProductDetail {
  id: string;
  title: string;
  description?: string;
  long_description?: string;
  price: string | number;
  currency: string;
  image_url: string | null;
  badge?: string;
  stock?: number | null;
  sold_out?: boolean;
  images?: ProductImage[] | null;
  options?: OptionGroup[] | null;
  min_qty?: number | null;
  max_qty?: number | null;
  sku?: string | null;
  /** What is sold (missing: physical), the membership length and the name and size of a download's file. */
  kind?: import("./digital").ProductKind;
  duration_days?: number | null;
  file_name?: string;
  file_size?: number;
  /** The product's category, or the menu group older products kept in meta.category. */
  category?: string | null;
  meta?: Record<string, unknown> | null;
  /** The stars from the buyers' reviews (public answers only). */
  rating?: { average: number; count: number };
}

/** A choice per option group: group name -> value label. */
export type Selection = Record<string, string>;

export const HARD_MAX_QTY = 99;

export function groupsOf(p: Pick<ProductDetail, "options">): OptionGroup[] {
  if (!Array.isArray(p.options)) return [];
  return p.options
    .filter((g) => g && typeof g.name === "string" && g.name.trim() !== "" && Array.isArray(g.values))
    .map((g) => ({ ...g, values: g.values.filter((v) => v && String(v.label ?? "").trim() !== "") }))
    .filter((g) => g.values.length > 0);
}

/** True when the product has anything to choose before it can be bought (options or a minimum above one). */
export function needsChoice(p: ProductDetail): boolean {
  return groupsOf(p).length > 0 || minQty(p) > 1;
}

/** The pictures of a product: its gallery, or the single old picture when it has no gallery. */
export function galleryOf(p: Pick<ProductDetail, "images" | "image_url">): ProductImage[] {
  const list = Array.isArray(p.images) ? p.images.filter((i) => i && i.url) : [];
  if (list.length > 0) return list;
  return p.image_url ? [{ id: "cover", url: p.image_url }] : [];
}

export function deltaMinor(v: Pick<OptionValue, "price_delta"> | undefined): number {
  const raw = v?.price_delta;
  if (raw === null || raw === undefined || raw === "") return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function valueSoldOut(v: Pick<OptionValue, "stock" | "sold_out">): boolean {
  return v.sold_out === true || (v.stock !== null && v.stock !== undefined && v.stock <= 0);
}

export function productSoldOut(p: Pick<ProductDetail, "sold_out" | "stock">): boolean {
  return p.sold_out === true || (p.stock !== null && p.stock !== undefined && p.stock <= 0);
}

export function minQty(p: Pick<ProductDetail, "min_qty">): number {
  const n = Math.floor(Number(p.min_qty ?? 1));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, HARD_MAX_QTY) : 1;
}

/** The value a group currently has chosen, if it is one of its values. */
export function chosenValue(group: OptionGroup, sel: Selection): OptionValue | undefined {
  const label = sel[group.name];
  return label === undefined ? undefined : group.values.find((v) => v.label === label);
}

/** The first value of each group that is not sold out: what the popup starts with. A group with only sold-out values stays empty. */
export function defaultSelection(p: ProductDetail): Selection {
  const sel: Selection = {};
  for (const g of groupsOf(p)) {
    const first = g.values.find((v) => !valueSoldOut(v));
    if (first) sel[g.name] = first.label;
  }
  return sel;
}

/** Choose a value. A sold-out or unknown value changes nothing. */
export function select(p: ProductDetail, sel: Selection, group: string, label: string): Selection {
  const g = groupsOf(p).find((x) => x.name === group);
  const v = g?.values.find((x) => x.label === label);
  if (!g || !v || valueSoldOut(v)) return sel;
  return { ...sel, [group]: label };
}

/** The groups that still have no chosen value. */
export function missingGroups(p: ProductDetail, sel: Selection): string[] {
  return groupsOf(p).filter((g) => !chosenValue(g, sel)).map((g) => g.name);
}

/** Unit price in minor units: the base price plus the extra price of every chosen value. Null when the base price is unusable. */
export function unitMinor(p: ProductDetail, sel: Selection): number | null {
  const base = toMinor(p.price);
  if (base === null) return null;
  let sum = base;
  for (const g of groupsOf(p)) sum += deltaMinor(chosenValue(g, sel));
  return Math.max(0, sum);
}

/** The picture to show: the one the last chosen value links to, else the cover. */
export function pictureFor(p: ProductDetail, sel: Selection): ProductImage | null {
  const pics = galleryOf(p);
  const wanted = groupsOf(p).map((g) => chosenValue(g, sel)?.image_id).filter(Boolean) as string[];
  for (let i = wanted.length - 1; i >= 0; i--) {
    const hit = pics.find((x) => x.id === wanted[i]);
    if (hit) return hit;
  }
  return pics[0] ?? null;
}

/**
 * The most that can be bought at once: the product's own maximum, its stock and the stock of each chosen value, whichever
 * is lowest (never above 99). Zero when the product or a chosen value is sold out.
 */
export function maxQty(p: ProductDetail, sel: Selection): number {
  if (productSoldOut(p)) return 0;
  let max = HARD_MAX_QTY;
  const own = Math.floor(Number(p.max_qty));
  if (p.max_qty !== null && p.max_qty !== undefined && Number.isFinite(own) && own >= 1) max = Math.min(max, own);
  if (p.stock !== null && p.stock !== undefined) max = Math.min(max, Math.max(0, p.stock));
  for (const g of groupsOf(p)) {
    const v = chosenValue(g, sel);
    if (v && v.stock !== null && v.stock !== undefined) max = Math.min(max, Math.max(0, v.stock));
  }
  return max;
}

/** True when the product can be bought at all with this choice (stock covers the minimum, every group has a value). */
export function canBuy(p: ProductDetail, sel: Selection): boolean {
  return maxQty(p, sel) >= minQty(p) && missingGroups(p, sel).length === 0 && unitMinor(p, sel) !== null;
}

/** Keep a quantity between the minimum and what can be bought. When stock is below the minimum nothing can be bought: 0. */
export function clampQty(p: ProductDetail, sel: Selection, qty: number): number {
  const lo = minQty(p);
  const hi = maxQty(p, sel);
  if (hi < lo) return 0;
  const q = Math.floor(Number.isFinite(qty) ? qty : lo);
  return Math.min(hi, Math.max(lo, q));
}

export function lineTotalMinor(p: ProductDetail, sel: Selection, qty: number): number | null {
  const unit = unitMinor(p, sel);
  return unit === null ? null : unit * Math.max(0, qty);
}

/** What an order line sends for the choices: { group name: value label } for the groups that have a value; undefined when none. */
export function optionsPayload(p: ProductDetail, sel: Selection): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const g of groupsOf(p)) {
    const v = chosenValue(g, sel);
    if (v) out[g.name] = v.label;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The text of the choices for a basket line: "Black, M". */
export function optionsSummary(options: Record<string, string> | undefined): string {
  return options ? Object.values(options).join(", ") : "";
}

/** "#abc" or "#aabbcc" as "#aabbcc"; null when it is not a colour. */
export function normaliseHex(raw: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((raw ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** Black or white text for a swatch of this colour. */
export function inkOn(hex: string): "#000000" | "#ffffff" {
  const h = normaliseHex(hex) ?? "#888888";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#000000" : "#ffffff";
}
