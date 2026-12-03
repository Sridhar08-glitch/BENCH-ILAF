import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "@/lib/i18n";
import { CATALOGUES } from "@/lib/i18n/messages";
import type { ProductDetail } from "@/lib/commerce/product-options";

const lang = { current: "en" as "en" | "ar" };
vi.mock("@/lib/i18n/client", () => ({ useI18n: () => createI18n(lang.current, "latn", CATALOGUES[lang.current]) }));

const { ProductDialog } = await import("./ProductDialog");

const tee: ProductDetail = {
  id: "p1", title: "Linen shirt", description: "Short text", long_description: "Soft linen.\nMade in Doha.", price: "100.00", currency: "QAR", image_url: null, badge: "New", stock: 20,
  images: [{ id: "i1", url: "/a.png" }, { id: "i2", url: "/b.png" }],
  options: [
    { name: "Colour", type: "colour", values: [{ label: "Black", hex: "#000000", stock: 0 }, { label: "Red", hex: "#ff0000", price_delta: "5.00", image_id: "i2" }] },
    { name: "Size", type: "size", values: [{ label: "S" }, { label: "M", stock: 2 }] },
  ],
  min_qty: 2, max_qty: 6, sku: "LS-1",
};
const noop = () => undefined;
const render = (p: ProductDetail) => renderToStaticMarkup(createElement(ProductDialog, { product: p, onClose: noop, onAdd: noop, onBuyNow: noop })).replace(/[  ]/g, " ");

describe("the product popup", () => {
  it("is a labelled modal dialog with a close button", () => {
    const html = render(tee);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="pd-title"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain("Linen shirt");
    expect(html).toContain("Soft linen.");
  });
  it("starts on the first colour in stock with its extra price, and shows the total for the minimum quantity", () => {
    const html = render(tee);
    expect(html).toMatch(/aria-label="Red"[^>]*aria-checked="true"|aria-checked="true"[^>]*aria-label="Red"/);
    expect(html).toContain("QAR 105");
    expect(html).toContain("QAR 210");
    expect(html).toContain("Minimum 2 per order");
    expect(html).toContain("Up to 6 per order");
  });
  it("disables sold-out values and says so", () => {
    const html = render(tee);
    expect(html).toMatch(/<button[^>]*disabled[^>]*title="Black \(sold out\)"|<button[^>]*title="Black \(sold out\)"[^>]*disabled/);
  });
  it("shows thumbnails for several pictures and the two buy buttons", () => {
    const html = render(tee);
    expect(html).toContain("Picture 2 of 2");
    expect(html).toContain("Buy now");
    expect(html).toContain("Add to cart");
  });
  it("works for an old product with no options: quantity and buy only", () => {
    const html = render({ id: "p0", title: "Mug", description: "Plain mug", price: 40, currency: "QAR", image_url: null });
    expect(html).toContain("Plain mug");
    expect(html).toContain("Quantity");
    expect(html).toContain("QAR 40");
    expect(html).not.toContain("radiogroup");
    expect(html).not.toContain("Minimum");
    expect(html).toContain("Buy now");
  });
  it("disables the buttons when the product is sold out", () => {
    const html = render({ id: "p0", title: "Mug", price: 40, currency: "QAR", image_url: null, sold_out: true });
    expect(html).toContain("This product is sold out.");
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(2);
  });
  it("warns when only a few are left", () => {
    expect(render({ id: "p0", title: "Mug", price: 40, currency: "QAR", image_url: null, stock: 3 })).toContain("Only 3 left");
  });
  it("speaks Arabic with Arabic digits when the page is Arabic", () => {
    lang.current = "ar";
    const html = render(tee);
    lang.current = "en";
    expect(html).toContain("اشترِ الآن");
    expect(html).toContain("أضف إلى السلة");
    expect(html).toContain("الحد الأدنى");
  });
});
