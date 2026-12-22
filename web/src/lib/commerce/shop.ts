// Loyalty points, saved baskets, customer labels and quick replies: the rules the shop screens share, as pure functions.
// The server decides every number (points, balances, limits); this only reads and words them.
import { MAX_LINES, addProduct, EMPTY_CART, type Cart } from "./cart";
import { groupsOf, unitMinor, type ProductDetail } from "./product-options";

export const MAX_LABELS = 10;
export const LABEL_MAX = 24;
export const SUBJECT_MAX = 120;
export const MESSAGE_MAX = 1000;
export const QUICK_NAME_MAX = 40;
export const QUICK_TEXT_MAX = 600;
export const MAX_QUICK_REPLIES = 20;

/** The two numbers of the settings sentence: "Spend 100, earn 100 points". */
export function loyaltyPreview(pointsPerUnit: string | number, spend = 100): { spend: number; points: number } {
  const ppu = Number(String(pointsPerUnit).replace(",", "."));
  return { spend, points: Number.isFinite(ppu) && ppu > 0 ? Math.floor(spend * ppu) : 0 };
}

/** The reply text with {name} (first name), {number} and {total} filled in; other {words} stay as they are. */
export function renderQuickReply(text: string, v: { name: string; number: string; total: string }): string {
  const first = (v.name || "").trim().split(/\s+/)[0] ?? "";
  const values: Record<string, string> = { name: first, number: v.number, total: v.total };
  return text.replace(/\{(name|number|total)\}/g, (_, k: string) => values[k]);
}

/** Why a new label cannot be added, or null: empty, too long, a copy of one the customer has, or the tenth was already given. */
export function labelProblem(raw: string, have: string[]): "empty" | "long" | "same" | "many" | null {
  const label = raw.replace(/\s+/g, " ").trim();
  if (!label) return "empty";
  if ([...label].length > LABEL_MAX) return "long";
  if (have.some((l) => l.toLowerCase() === label.toLowerCase())) return "same";
  if (have.length >= MAX_LABELS) return "many";
  return null;
}

export function cleanLabel(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/** The signed token of a "back to my basket" link (?basket=...), or null. */
export function basketToken(search: string): string | null {
  const v = new URLSearchParams(search).get("basket");
  return v && v.length <= 300 ? v : null;
}

export interface SavedLine { product_id: string; qty: number; options?: Record<string, string> }

/** A basket from the lines the server sent back and the products on the page. Products that are gone, sold out or need a choice
 *  that no longer exists are left out; `missing` counts them. */
export function basketFromSaved(lines: SavedLine[], products: ProductDetail[]): { cart: Cart; missing: number } {
  let cart: Cart = EMPTY_CART;
  let missing = 0;
  for (const l of lines.slice(0, MAX_LINES)) {
    const p = products.find((x) => x.id === l.product_id);
    if (!p || p.sold_out) { missing++; continue; }
    const groups = groupsOf(p);
    const sel = l.options ?? {};
    if (groups.some((g) => !g.values.some((v) => v.label === sel[g.name]))) { missing++; continue; }
    const unit = unitMinor(p, sel);
    if (unit === null) { missing++; continue; }
    const r = addProduct(cart, { id: p.id, title: p.title, price: (unit / 100).toFixed(2), currency: p.currency, image_url: p.image_url, options: groups.length ? sel : undefined, max_qty: p.max_qty ?? undefined }, Math.max(1, l.qty));
    if (r.problem) { missing++; continue; }
    cart = r.cart;
  }
  return { cart, missing };
}

/** A wa.me link with the message filled in for one customer of the offers list, or null without a usable number. */
export function broadcastLink(phone: string, message: string, name: string): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 6) return null;
  const text = message.replace(/\{name\}/g, (name || "").trim().split(/\s+/)[0] ?? "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
