// The WhatsApp message the owner can send when an order moves on: a wa.me link to the buyer's phone with the text filled in.
import type { MessageKey } from "@/lib/i18n";
import type { OrderStatus } from "@/lib/api-commerce";

/** The message text of each status that tells the buyer something (the other statuses have none). */
export const STATUS_MESSAGE: Partial<Record<OrderStatus, MessageKey>> = {
  confirmed: "commerce.waMsgConfirmed",
  ready: "commerce.waMsgReady",
  delivered: "commerce.waMsgDelivered",
  cancelled: "commerce.waMsgCancelled",
};

/** The text key for a status, or null when the status has no message (new). */
export function statusMessageKey(status: OrderStatus): MessageKey | null {
  return STATUS_MESSAGE[status] ?? null;
}

/** The buyer's status page for an order with the phone filled in, where a delivered order can be rated. */
export function orderPageLink(origin: string, number: string, phone: string): string {
  return `${origin.replace(/\/+$/, "")}/order/${encodeURIComponent(number)}?phone=${encodeURIComponent(phone)}`;
}

/** `https://wa.me/<digits>?text=<text>` for a phone number written any way, or null when the number has no usable digits. */
export function statusWhatsappLink(phone: string, text: string): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length < 6) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
