import { describe, expect, it } from "vitest";
import { activeCodes, customerQuery, customerTag, discountCodeLink, offerText, totalsText, whatsappTo } from "./customers";
import type { DiscountCode } from "@/lib/api-commerce";

const code = (o: Partial<DiscountCode>): DiscountCode => ({ id: "1", code: "TEN", kind: "percent", value: "10.00", min_order: "0.00", expires_on: null, max_uses: null, used: 0, on: true, created_at: "", ...o });

describe("customers list", () => {
  it("asks for the page, the sort and only the filters that are set", () => {
    expect(customerQuery({ q: " vera ", sort: "spent", card: "", page: 2 })).toBe("sort=spent&page=2&page_size=50&q=vera");
    expect(customerQuery({ q: "", sort: "last", card: "c1", page: 1 }, 20)).toBe("sort=last&page=1&page_size=20&card=c1");
  });
  it("labels a customer with one order as first-time and more as repeat", () => {
    expect(customerTag({ orders: 1 })).toBe("commerce.custFirst");
    expect(customerTag({ orders: 3 })).toBe("commerce.custRepeat");
  });
});

describe("discount code message", () => {
  it("lists only codes that are on, not expired and not used up", () => {
    const list = [code({ code: "A" }), code({ code: "B", on: false }), code({ code: "C", expires_on: "2026-01-01" }), code({ code: "D", max_uses: 2, used: 2 }), code({ code: "E", expires_on: "2026-12-20", max_uses: 3, used: 1 })];
    expect(activeCodes(list, "2026-12-20").map((c) => c.code)).toEqual(["A", "E"]);
  });
  it("shows a percent or a fixed amount", () => {
    expect(offerText(code({}), (v) => `QAR ${v}`)).toBe("10%");
    expect(offerText(code({ kind: "fixed", value: "5.00" }), (v) => `QAR ${v}`)).toBe("QAR 5.00");
  });
  it("builds the wa.me link with the code in the text, and none without a phone", () => {
    const link = discountCodeLink("+974 5555-1234", (v) => `Hi ${v.name}, use ${v.code} for ${v.offer} at ${v.shop}`, { name: "Vera", code: "TEN", offer: "10%", shop: "Cafe" });
    expect(link).toBe(`https://wa.me/97455551234?text=${encodeURIComponent("Hi Vera, use TEN for 10% at Cafe")}`);
    expect(discountCodeLink("n/a", () => "x", { name: "", code: "", offer: "", shop: "" })).toBeNull();
    expect(whatsappTo("+974 5555 1234")).toBe("https://wa.me/97455551234");
  });
});

describe("totalsText", () => {
  const fmt = (m: number, c: string) => `${m / 100} ${c}`;
  it("joins each currency on its own", () => {
    expect(totalsText({ spent: "30.00", currency: "USD", totals: [{ currency: "QAR", total: "120.00" }, { currency: "USD", total: "30.00" }] }, fmt)).toBe("120 QAR + 30 USD");
  });
  it("falls back to the primary total", () => {
    expect(totalsText({ spent: "15.50", currency: "QAR", totals: [] }, fmt)).toBe("15.5 QAR");
  });
});
