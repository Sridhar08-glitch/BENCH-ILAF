// The Customers screen of a shop: how the list is asked for, who is a repeat customer, and the WhatsApp links the owner sends.
import type { MessageKey } from "@/lib/i18n";
import { tk } from "@/lib/i18n";
import type { Customer, DiscountCode } from "@/lib/api-commerce";

export const CUSTOMER_SORTS = ["last", "spent", "orders"] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export const SORT_NAME: Record<CustomerSort, MessageKey> = {
  last: tk("commerce.custSortLast"), spent: tk("commerce.custSortSpent"), orders: tk("commerce.custSortOrders"),
};

/** The query string of the customers list. */
export function customerQuery(v: { q: string; sort: CustomerSort; card: string; page: number; label?: string; offers?: boolean }, size = 50): string {
  const p = new URLSearchParams({ sort: v.sort, page: String(v.page), page_size: String(size) });
  if (v.q.trim()) p.set("q", v.q.trim());
  if (v.card) p.set("card", v.card);
  if (v.label) p.set("label", v.label);
  if (v.offers) p.set("offers", "1");
  return p.toString();
}

/** The label under a customer's name: someone who ordered more than once is a repeat customer. */
export function customerTag(c: Pick<Customer, "orders">): MessageKey {
  return c.orders > 1 ? tk("commerce.custRepeat") : tk("commerce.custFirst");
}

/** Codes the owner may hand out right now: switched on, not past their last day, not used up. */
export function activeCodes(codes: DiscountCode[], today: string): DiscountCode[] {
  return codes.filter((c) => c.on && (!c.expires_on || c.expires_on >= today) && (c.max_uses == null || c.used < c.max_uses));
}

/** What a code takes off, for the dropdown: "10%" or the fixed amount written by the caller. */
export function offerText(c: Pick<DiscountCode, "kind" | "value">, money: (v: string) => string): string {
  return c.kind === "percent" ? `${Number(c.value)}%` : money(c.value);
}

/** `https://wa.me/<digits>` (with `?text=` when there is a text), or null when the phone has no usable digits. */
export function whatsappTo(phone: string, text?: string): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 6) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export interface CodeMessage {
  name: string;
  code: string;
  offer: string;
  shop: string;
}

/** The "send discount code" link: the message holds the customer's name, the code and what it gives. */
export function discountCodeLink(phone: string, template: (v: CodeMessage) => string, v: CodeMessage): string | null {
  return whatsappTo(phone, template(v));
}

/** "120 QAR + 30 USD": each currency of a customer on its own, never added together. Falls back to the primary `spent`. */
export function totalsText(c: Pick<Customer, "totals" | "spent" | "currency">, fmt: (minorUnits: number, currency: string) => string): string {
  const list = c.totals && c.totals.length ? c.totals : [{ currency: c.currency, total: c.spent }];
  return list.map((i) => fmt(Math.round(Number(i.total) * 100), i.currency)).join(" + ");
}
