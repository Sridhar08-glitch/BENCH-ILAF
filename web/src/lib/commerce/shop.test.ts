import { describe, expect, it } from "vitest";
import { basketFromSaved, basketToken, broadcastLink, labelProblem, loyaltyPreview, renderQuickReply } from "./shop";
import type { ProductDetail } from "./product-options";

const prod = (over: Partial<ProductDetail> = {}): ProductDetail => ({ id: "a", title: "Coffee", price: "12.50", currency: "QAR", image_url: null, ...over });

describe("the loyalty sentence", () => {
  it("works out the points for 100 spent", () => {
    expect(loyaltyPreview("1")).toEqual({ spend: 100, points: 100 });
    expect(loyaltyPreview("1.5")).toEqual({ spend: 100, points: 150 });
    expect(loyaltyPreview("0,25")).toEqual({ spend: 100, points: 25 });
    expect(loyaltyPreview("x").points).toBe(0);
  });
});

describe("quick replies", () => {
  it("fills the name (first word), number and total and leaves other words", () => {
    expect(renderQuickReply("Hi {name}, {number} {total} {other}", { name: "Vera Visitor", number: "B-1", total: "QAR 33.00" })).toBe("Hi Vera, B-1 QAR 33.00 {other}");
    expect(renderQuickReply("{name}{name}", { name: "", number: "B-1", total: "x" })).toBe("");
  });
});

describe("labels", () => {
  it("refuses empty, long, repeated and the eleventh", () => {
    expect(labelProblem("  ", [])).toBe("empty");
    expect(labelProblem("x".repeat(25), [])).toBe("long");
    expect(labelProblem("x".repeat(24), [])).toBeNull();
    expect(labelProblem("vip", ["VIP"])).toBe("same");
    expect(labelProblem("new", Array.from({ length: 10 }, (_, i) => `L${i}`))).toBe("many");
  });
});

describe("a saved basket", () => {
  it("reads the token from the address", () => {
    expect(basketToken("?basket=abc:def")).toBe("abc:def");
    expect(basketToken("?x=1")).toBeNull();
    expect(basketToken(`?basket=${"a".repeat(301)}`)).toBeNull();
  });
  it("rebuilds lines from the page's products and drops what is gone or sold out", () => {
    const r = basketFromSaved([{ product_id: "a", qty: 2 }, { product_id: "gone", qty: 1 }, { product_id: "s", qty: 1 }], [prod(), prod({ id: "s", sold_out: true })]);
    expect(r.cart.lines).toHaveLength(1);
    expect(r.cart.lines[0]).toMatchObject({ id: "a", qty: 2, minor: 1250 });
    expect(r.missing).toBe(2);
  });
  it("needs a valid choice for products with options and prices it with the extra", () => {
    const p = prod({ options: [{ name: "Size", type: "size", values: [{ label: "L", price_delta: "2.00" }] }] });
    expect(basketFromSaved([{ product_id: "a", qty: 1 }], [p]).missing).toBe(1);
    const ok = basketFromSaved([{ product_id: "a", qty: 1, options: { Size: "L" } }], [p]);
    expect(ok.cart.lines[0]).toMatchObject({ minor: 1450, options: { Size: "L" } });
  });
});

describe("the WhatsApp offers list", () => {
  it("builds a prefilled link per customer", () => {
    expect(broadcastLink("+974 5555 1234", "Hi {name}!", "Vera Visitor")).toBe("https://wa.me/97455551234?text=Hi%20Vera!");
    expect(broadcastLink("12", "x", "A")).toBeNull();
  });
});
