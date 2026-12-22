import { describe, expect, it } from "vitest";
import { fromStatus, minor } from "./receipt";
import type { OrderStatusView } from "@/lib/api-commerce";

describe("receipt data", () => {
  it("turns money text into minor units", () => {
    expect(minor("12.50")).toBe(1250);
    expect(minor(undefined)).toBe(0);
  });
  it("fills the buyer's receipt with the phone they typed and empty text for fields an older API leaves out", () => {
    const o = { number: "B-ABC234", status: "new", payment_status: "unpaid", payment_method: "cod", pay_url: null, items: [], subtotal: "10.00", total: "10.00", currency: "QAR", card_name: "Cafe", created_at: "2026-12-01T10:00:00Z" } as OrderStatusView;
    const r = fromStatus(o, "55551234");
    expect([r.customer_phone, r.address, r.note, r.discount_amount, r.delivery_fee]).toEqual(["55551234", "", "", "0.00", "0.00"]);
  });
});
