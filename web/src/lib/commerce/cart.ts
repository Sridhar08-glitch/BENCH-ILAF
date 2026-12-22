// The visitor's basket on a card page. It lives in the browser (sessionStorage) and is sent as product ids and
// quantities at checkout: the server prices every line again, so nothing here decides what is charged.

import { PRODUCT_KINDS, type ProductKind } from "./digital";

export const MAX_QTY = 99;
export const MAX_LINES = 30;

export interface CartLine {
  id: string;
  /** Product plus choices (see lineKey); missing on a line saved before choices existed, then it is the id. */
  key?: string;
  /** The chosen option values, { group name: value label }. */
  options?: Record<string, string>;
  /** The most of this line that can be bought (stock and the seller's limit). */
  max?: number;
  title: string;
  /** Price in the smallest unit (cents, fils), so sums never carry rounding noise. */
  minor: number;
  currency: string;
  qty: number;
  image_url: string | null;
  /** Digital goods and memberships (missing: a physical item). They need no delivery address. */
  kind?: ProductKind;
}

export interface Cart {
  lines: CartLine[];
}

export const EMPTY_CART: Cart = { lines: [] };

export type AddResult = { cart: Cart; problem: null } | { cart: Cart; problem: "currency" | "lines" };

/** "12.50" or 12.5 as whole minor units (1250); null when it is not a usable amount. */
export function toMinor(price: string | number | null | undefined): number | null {
  const text = typeof price === "number" ? String(price) : String(price ?? "").trim();
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

/** Minor units as a plain number of the main unit (1250 -> 12.5), for the number formatter. */
export function fromMinor(minor: number): number {
  return minor / 100;
}

/** A line of the basket is the product plus its choices: the same product with other choices is another line. */
export function lineKey(productId: string, options?: Record<string, string>): string {
  if (!options || Object.keys(options).length === 0) return productId;
  const parts = Object.keys(options).sort().map((k) => `${k}=${options[k]}`);
  return `${productId}|${parts.join("&")}`;
}

export const keyOf = (l: Pick<CartLine, "id" | "key">) => l.key ?? l.id;

export interface CartProduct {
  id: string;
  /** The chosen option values; the price then already includes their extra price. */
  options?: Record<string, string>;
  max_qty?: number;
  title: string;
  price: string | number;
  currency: string;
  image_url: string | null;
  kind?: ProductKind;
}

/** Put one more of a product in the basket. A basket holds one currency and up to MAX_LINES different products. */
export function addProduct(cart: Cart, product: CartProduct, qty = 1): AddResult {
  const minor = toMinor(product.price);
  if (minor === null) return { cart, problem: null };
  const key = lineKey(product.id, product.options);
  const cap = Math.min(MAX_QTY, product.max_qty && product.max_qty > 0 ? product.max_qty : MAX_QTY);
  const existing = cart.lines.find((l) => keyOf(l) === key);
  if (existing) {
    const next = Math.min(cap, existing.qty + qty);
    return { cart: { lines: cart.lines.map((l) => (keyOf(l) === key ? { ...l, qty: next, max: product.max_qty ?? l.max } : l)) }, problem: null };
  }
  if (cart.lines.length > 0 && cart.lines[0].currency !== product.currency) return { cart, problem: "currency" };
  if (cart.lines.length >= MAX_LINES) return { cart, problem: "lines" };
  const line: CartLine = { id: product.id, title: product.title, minor, currency: product.currency, qty: Math.min(cap, Math.max(1, qty)), image_url: product.image_url };
  if (key !== product.id) { line.key = key; line.options = product.options; }
  if (product.max_qty && product.max_qty > 0) line.max = product.max_qty;
  if (product.kind && product.kind !== "physical") line.kind = product.kind;
  return { cart: { lines: [...cart.lines, line] }, problem: null };
}

/** Set a line's quantity; zero or less removes it. */
export function setQty(cart: Cart, key: string, qty: number): Cart {
  const q = Math.floor(qty);
  if (!Number.isFinite(q) || q <= 0) return removeLine(cart, key);
  return { lines: cart.lines.map((l) => (keyOf(l) === key ? { ...l, qty: Math.min(l.max && l.max > 0 ? Math.min(MAX_QTY, l.max) : MAX_QTY, q) } : l)) };
}

export function removeLine(cart: Cart, key: string): Cart {
  return { lines: cart.lines.filter((l) => keyOf(l) !== key) };
}

export function totals(cart: Cart): { count: number; minor: number; currency: string } {
  let count = 0;
  let minor = 0;
  for (const l of cart.lines) {
    count += l.qty;
    minor += l.minor * l.qty;
  }
  return { count, minor, currency: cart.lines[0]?.currency ?? "" };
}

/** What the order request carries: ids and quantities only. */
export function orderItems(cart: Cart): { product_id: string; qty: number; options?: Record<string, string> }[] {
  return cart.lines.map((l) => (l.options && Object.keys(l.options).length > 0 ? { product_id: l.id, qty: l.qty, options: l.options } : { product_id: l.id, qty: l.qty }));
}

export const cartKey = (code: string) => `bench:cart:${code}`;

/** Read a saved basket; anything unreadable is an empty basket. */
export function parseCart(raw: string | null): Cart {
  if (!raw) return EMPTY_CART;
  try {
    const data = JSON.parse(raw) as { lines?: unknown };
    if (!Array.isArray(data.lines)) return EMPTY_CART;
    const lines: CartLine[] = [];
    for (const l of data.lines as Partial<CartLine>[]) {
      if (typeof l?.id !== "string" || typeof l.title !== "string" || typeof l.currency !== "string") continue;
      const minor = Number(l.minor);
      const qty = Math.floor(Number(l.qty));
      if (!Number.isFinite(minor) || minor < 0 || !Number.isFinite(qty) || qty < 1) continue;
      const line: CartLine = { id: l.id, title: l.title, minor, currency: l.currency, qty: Math.min(MAX_QTY, qty), image_url: typeof l.image_url === "string" ? l.image_url : null };
      if (typeof l.key === "string" && l.options && typeof l.options === "object") {
        line.key = l.key;
        line.options = Object.fromEntries(Object.entries(l.options).filter(([, v]) => typeof v === "string")) as Record<string, string>;
      }
      if (typeof l.max === "number" && l.max > 0) line.max = l.max;
      if (l.kind && l.kind !== "physical" && PRODUCT_KINDS.includes(l.kind)) line.kind = l.kind;
      lines.push(line);
      if (lines.length >= MAX_LINES) break;
    }
    return { lines };
  } catch {
    return EMPTY_CART;
  }
}

export function loadCart(code: string): Cart {
  try {
    return parseCart(window.sessionStorage.getItem(cartKey(code)));
  } catch {
    return EMPTY_CART;
  }
}

export function saveCart(code: string, cart: Cart): void {
  try {
    if (cart.lines.length === 0) window.sessionStorage.removeItem(cartKey(code));
    else window.sessionStorage.setItem(cartKey(code), JSON.stringify(cart));
  } catch {
    /* private mode: the basket just lives on the screen */
  }
}
