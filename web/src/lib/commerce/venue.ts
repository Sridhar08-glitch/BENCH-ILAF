// Restaurant and cafe mode as plain data and pure functions (so the rules can be tested without a screen): the dish tags, tickets, the table
// link of a QR code, opening hours "open now", the kitchen board columns, pickup times and the wording of an order's stages.
import { tk, type MessageKey } from "../i18n";
import type { Order, OrderStatus } from "../api-commerce";

// ---------------------------------------------------------------- dish tags
export const PRODUCT_TAGS = [
  "vegetarian", "vegan", "halal", "gluten_free", "dairy_free", "nut_free", "spicy", "new", "popular", "chef_special",
] as const;
export type ProductTag = (typeof PRODUCT_TAGS)[number];
export const MAX_TAGS = 6;

/** The words of each tag (every key is written out so the checks can see it is used). */
export const TAG_LABEL: Record<ProductTag, MessageKey> = {
  vegetarian: tk("commerce.tagVegetarian"),
  vegan: tk("commerce.tagVegan"),
  halal: tk("commerce.tagHalal"),
  gluten_free: tk("commerce.tagGlutenFree"),
  dairy_free: tk("commerce.tagDairyFree"),
  nut_free: tk("commerce.tagNutFree"),
  spicy: tk("commerce.tagSpicy"),
  new: tk("commerce.tagNew"),
  popular: tk("commerce.tagPopular"),
  chef_special: tk("commerce.tagChefSpecial"),
};

/** A small drawing for each tag (SVG path data on a 24 by 24 grid, stroked like the app's icons). */
export const TAG_ICON: Record<ProductTag, string> = {
  vegetarian: "M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19l8-8",
  vegan: "M12 21v-8M12 13c0-4-3-6-7-6 0 4 3 6 7 6zM12 11c0-3 2-5 6-5 0 3-2 5-6 5z",
  halal: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  gluten_free: "M12 3v18M8 7c0 2 1.5 3 4 3M16 7c0 2-1.5 3-4 3M8 13c0 2 1.5 3 4 3M16 13c0 2-1.5 3-4 3M4 4l16 16",
  dairy_free: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11zM4 4l16 16",
  nut_free: "M12 4c4 0 7 3 7 8s-3 8-7 8-7-3-7-8 3-8 7-8zM4 4l16 16",
  spicy: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  new: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  popular: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
  chef_special: "M5 18h14M6 18l-1-9 4 3 3-6 3 6 4-3-1 9z",
};

/** The tags of a product from the API: only the known ones, each once, at most six (an older answer has none). */
export function tagsOf(p: { tags?: readonly string[] | null }): ProductTag[] {
  const out: ProductTag[] = [];
  for (const t of p.tags ?? []) if ((PRODUCT_TAGS as readonly string[]).includes(t) && !out.includes(t as ProductTag)) out.push(t as ProductTag);
  return out.slice(0, MAX_TAGS);
}

/** Switch a tag on or off in a list; a seventh tag is not added. */
export function toggleTag(tags: readonly ProductTag[], tag: ProductTag): ProductTag[] {
  if (tags.includes(tag)) return tags.filter((t) => t !== tag);
  return tags.length >= MAX_TAGS ? [...tags] : [...tags, tag];
}

// ---------------------------------------------------------------- tickets and tables
/** "#17" for a ticket number; nothing for an order without one. */
export function ticketLabel(n: number | null | undefined): string {
  return typeof n === "number" && n > 0 ? `#${n}` : "";
}

/** The code in `?table=` of an address: lower-case letters and digits, 1 to 12 of them; anything else is ignored. */
export function tableFromSearch(search: string): string {
  try {
    const v = new URLSearchParams(search).get("table") ?? "";
    return /^[a-z0-9]{1,12}$/.test(v) ? v : "";
  } catch {
    return "";
  }
}

/** The address a table's QR code opens: the card's public address with ?table=<code>. */
export function tableLink(publicUrl: string, code: string): string {
  const base = publicUrl.replace(/#.*$/, "");
  const safe = encodeURIComponent(code);
  try {
    const u = new URL(base);
    u.searchParams.set("table", code);
    return u.toString();
  } catch {
    return `${base}${base.includes("?") ? "&" : "?"}table=${safe}`;
  }
}

/** Where an order is served: its table, a pickup, or a delivery (an order without a type is a delivery). */
export function orderPlace(o: Pick<Order, "order_type" | "table_name">): { kind: "dine_in" | "pickup" | "delivery"; table: string } {
  const kind = o.order_type === "dine_in" || o.order_type === "pickup" ? o.order_type : "delivery";
  return { kind, table: kind === "dine_in" ? o.table_name ?? "" : "" };
}

/** Whole minutes from `iso` to `now` (never negative). */
export function minutesSince(iso: string, now: number): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : 0;
}

// ---------------------------------------------------------------- opening hours
export interface HoursDay { d: number; open: string; close: string; closed: boolean }
export interface HoursNow { open: boolean | null; /** The closing time of the window that is open now, "HH:MM". */ until: string | null }

const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** The weekday (Monday 0) and minute of the day in a time zone. */
export function localClock(at: Date, timeZone: string): { weekday: number; minute: number } {
  let tz = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "UTC";
  }
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { weekday: WEEKDAY[get("weekday")] ?? 0, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

function windowOf(days: readonly HoursDay[], weekday: number): { start: number; end: number; close: string } | null {
  const day = days.find((x) => x.d === weekday);
  if (!day || day.closed || !HHMM.test(day.open) || !HHMM.test(day.close)) return null;
  return { start: minutes(day.open), end: minutes(day.close), close: day.close };
}

/** Is the place open at `at`? `open` is null when the card has no hours. A window that ends after midnight covers the next morning too;
 *  the same open and close time means open all day. */
export function hoursNow(days: readonly HoursDay[] | null | undefined, timeZone: string, at: Date): HoursNow {
  if (!days || days.length === 0) return { open: null, until: null };
  const { weekday, minute } = localClock(at, timeZone);
  const today = windowOf(days, weekday);
  if (today) {
    if (today.end > today.start && minute >= today.start && minute < today.end) return { open: true, until: today.close };
    if (today.end === today.start) return { open: true, until: null };
    if (today.end < today.start && minute >= today.start) return { open: true, until: today.close };
  }
  const yesterday = windowOf(days, (weekday + 6) % 7);
  if (yesterday && yesterday.end < yesterday.start && minute < yesterday.end) return { open: true, until: yesterday.close };
  return { open: false, until: null };
}

/** Pickup times a buyer may choose today: every `step` minutes from `ready` minutes after now until the place closes (or midnight).
 *  Empty when the card has no hours, or it is closed for the rest of the day. */
export function pickupSlots(days: readonly HoursDay[] | null | undefined, timeZone: string, at: Date, ready = 0, step = 15): string[] {
  if (!days || days.length === 0) return [];
  const { weekday, minute } = localClock(at, timeZone);
  const win = windowOf(days, weekday);
  if (!win) return [];
  const end = win.end > win.start ? win.end : 24 * 60;
  const first = Math.max(win.start, Math.ceil((minute + Math.max(0, ready)) / step) * step);
  const out: string[] = [];
  for (let m = first; m < end && out.length < 48; m += step) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return out;
}

// ---------------------------------------------------------------- the menu page
export interface MenuItem { id: string; category?: string | null; tags?: readonly string[] | null; sold_out?: boolean; meta?: Record<string, unknown> | null }
export interface MenuGroup<T> { id: string; name: string | null; items: T[] }

/** The category of a menu item: its own, or the one older items kept in their free details. */
function categoryOf(p: MenuItem): string {
  const own = (p.category ?? "").trim();
  if (own) return own;
  const old = p.meta?.category;
  return typeof old === "string" ? old.trim() : "";
}

/** The items under their category headings, in the order the categories first appear; items without one come last under a null name. */
export function menuGroups<T extends MenuItem>(items: readonly T[]): MenuGroup<T>[] {
  const named = new Map<string, T[]>();
  const rest: T[] = [];
  for (const p of items) {
    const c = categoryOf(p);
    if (!c) rest.push(p);
    else named.set(c, [...(named.get(c) ?? []), p]);
  }
  const groups: MenuGroup<T>[] = [...named.entries()].map(([name, list], i) => ({ id: `c${i}`, name, items: list }));
  if (rest.length > 0) groups.push({ id: "c-", name: null, items: rest });
  return groups;
}

/** The items tagged chef special ("Today's specials"). */
export function specialsOf<T extends MenuItem>(items: readonly T[]): T[] {
  return items.filter((p) => tagsOf(p).includes("chef_special"));
}

// ---------------------------------------------------------------- order stages
/** The words of an order's status for a restaurant (received, preparing, ready, served); other shops keep their own words. */
export const RESTAURANT_STATUS: Record<OrderStatus, MessageKey> = {
  new: tk("commerce.vsReceived"),
  confirmed: tk("commerce.vsPreparing"),
  ready: tk("commerce.vsReady"),
  delivered: tk("commerce.vsServed"),
  cancelled: tk("commerce.vsCancelled"),
};

/** The next status one tap on a ticket moves to; nothing after served or cancelled. */
export function advanceStatus(status: OrderStatus): OrderStatus | null {
  switch (status) {
    case "new": return "confirmed";
    case "confirmed": return "ready";
    case "ready": return "delivered";
    default: return null;
  }
}

// ---------------------------------------------------------------- the kitchen board
export const KITCHEN_COLUMNS = ["new", "confirmed", "ready", "delivered"] as const;
export type KitchenColumn = (typeof KITCHEN_COLUMNS)[number];

/** Today's orders in the four columns. Waiting columns show the oldest first (it is next); served shows the latest first.
 *  Cancelled orders are left out (they are listed apart). */
export function kitchenColumns(orders: readonly Order[]): Record<KitchenColumn, Order[]> {
  const cols: Record<KitchenColumn, Order[]> = { new: [], confirmed: [], ready: [], delivered: [] };
  for (const o of orders) if (o.status in cols) cols[o.status as KitchenColumn].push(o);
  const at = (o: Order) => Date.parse(o.created_at) || 0;
  for (const k of ["new", "confirmed", "ready"] as const) cols[k].sort((a, b) => at(a) - at(b));
  cols.delivered.sort((a, b) => at(b) - at(a));
  return cols;
}

/** The ticket numbers of the orders that were not there the last time (the chime plays when this is not empty). */
export function newTickets(before: ReadonlySet<string>, orders: readonly Order[]): Order[] {
  return orders.filter((o) => o.status === "new" && !before.has(o.id));
}

/** The note the order gets when the kitchen cancels it with a reason: the buyer's own text stays, the reason is added, 500 letters at most. */
export function cancelNote(note: string, reason: string, label: string): string {
  const tail = `[${label}: ${reason.trim().slice(0, 60)}]`;
  const head = note.trim();
  if (!head) return tail;
  const room = 500 - tail.length - 1;
  return `${head.length > room ? head.slice(0, Math.max(0, room - 1)) + "…" : head}\n${tail}`;
}
