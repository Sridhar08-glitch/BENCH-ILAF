// One shape for the printed receipt, filled from the owner's order or from what the buyer's status page knows.
import type { Order, OrderLine, OrderStatusView, PaymentMethod, PaymentStatus } from "@/lib/api-commerce";

export interface ReceiptData {
  number: string;
  created_at: string;
  shop: string;
  customer_name: string;
  customer_phone: string;
  address: string;
  note: string;
  items: OrderLine[];
  subtotal: string;
  discount_code: string;
  discount_amount: string;
  delivery_fee: string;
  total: string;
  currency: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  /** Loyalty points this order earned (once delivered) or will earn; the buyer's receipt only. */
  points_earned?: number | null;
  points_pending?: number | null;
}

export const fromOrder = (o: Order): ReceiptData => ({
  number: o.number, created_at: o.created_at, shop: o.card_name, customer_name: o.customer_name, customer_phone: o.customer_phone,
  address: o.address, note: o.note, items: o.items, subtotal: o.subtotal, discount_code: o.discount_code ?? "", discount_amount: o.discount_amount ?? "0.00",
  delivery_fee: o.delivery_fee ?? "0.00", total: o.total, currency: o.currency, payment_method: o.payment_method, payment_status: o.payment_status,
});

export const fromStatus = (o: OrderStatusView, phone: string): ReceiptData => ({
  number: o.number, created_at: o.created_at, shop: o.card_name, customer_name: o.customer_name ?? "", customer_phone: phone,
  address: o.address ?? "", note: o.note ?? "", items: o.items, subtotal: o.subtotal, discount_code: o.discount_code ?? "", discount_amount: o.discount_amount ?? "0.00",
  delivery_fee: o.delivery_fee ?? "0.00", total: o.total, currency: o.currency, payment_method: o.payment_method, payment_status: o.payment_status,
  points_earned: o.points?.earned ?? null, points_pending: o.points?.pending ?? null,
});

/** Money text ("12.50") in minor units for the formatter. */
export const minor = (v: string | undefined): number => Math.round(Number(v ?? 0) * 100);
