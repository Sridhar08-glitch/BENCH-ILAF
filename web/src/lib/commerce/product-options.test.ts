import { describe, expect, it } from "vitest";
import { EMPTY_CART, addProduct, orderItems, parseCart, removeLine, setQty, totals, keyOf } from "./cart";
import {
  canBuy, clampQty, defaultSelection, galleryOf, groupsOf, inkOn, lineKey, lineTotalMinor, maxQty, minQty, missingGroups, needsChoice, normaliseHex,
  optionsPayload, optionsSummary, pictureFor, select, unitMinor, type ProductDetail,
} from "./product-options";

const tee: ProductDetail = {
  id: "p1", title: "Tee", price: "100.00", currency: "QAR", image_url: "/cover.png", stock: 20,
  images: [{ id: "i1", url: "/a.png" }, { id: "i2", url: "/b.png" }, { id: "i3", url: "/c.png" }],
  options: [
    { name: "Colour", type: "colour", values: [
      { label: "Black", hex: "#000", price_delta: "0", stock: 0 },
      { label: "Red", hex: "#ff0000", price_delta: "5.00", stock: 3, image_id: "i2" },
      { label: "Blue", hex: "#0000ff", price_delta: 0, stock: null, image_id: "i3" },
    ] },
    { name: "Size", type: "size", values: [{ label: "S", price_delta: null }, { label: "M", price_delta: "2.5", stock: 10 }, { label: "L", price_delta: "-1" }] },
  ],
  min_qty: 2, max_qty: 8, sku: "TEE-1",
};
const plain: ProductDetail = { id: "p0", title: "Mug", price: 40, currency: "QAR", image_url: null };

describe("a product without the new fields", () => {
  it("has no groups, no choice to make and buys from quantity one", () => {
    expect(groupsOf(plain)).toEqual([]);
    expect(needsChoice(plain)).toBe(false);
    expect(minQty(plain)).toBe(1);
    expect(maxQty(plain, {})).toBe(99);
    expect(canBuy(plain, {})).toBe(true);
    expect(unitMinor(plain, {})).toBe(4000);
    expect(optionsPayload(plain, {})).toBeUndefined();
    expect(galleryOf(plain)).toEqual([]);
  });
  it("falls back to the single old picture", () => {
    expect(galleryOf({ images: undefined, image_url: "/x.png" })).toEqual([{ id: "cover", url: "/x.png" }]);
  });
});

describe("option selection", () => {
  it("starts on the first value that is not sold out", () => {
    expect(defaultSelection(tee)).toEqual({ Colour: "Red", Size: "S" });
  });
  it("refuses a sold-out or unknown value", () => {
    const sel = defaultSelection(tee);
    expect(select(tee, sel, "Colour", "Black")).toBe(sel);
    expect(select(tee, sel, "Colour", "Green")).toBe(sel);
    expect(select(tee, sel, "Shape", "Round")).toBe(sel);
    expect(select(tee, sel, "Colour", "Blue")).toEqual({ Colour: "Blue", Size: "S" });
  });
  it("lists groups still without a value", () => {
    expect(missingGroups(tee, {})).toEqual(["Colour", "Size"]);
    expect(missingGroups(tee, { Colour: "Red" })).toEqual(["Size"]);
    expect(canBuy(tee, { Colour: "Red" })).toBe(false);
  });
  it("shows the picture the chosen value links to, else the cover", () => {
    expect(pictureFor(tee, { Colour: "Red", Size: "S" })?.id).toBe("i2");
    expect(pictureFor(tee, { Colour: "Blue", Size: "M" })?.id).toBe("i3");
    expect(pictureFor(tee, { Size: "S" })?.id).toBe("i1");
  });
  it("sends { group name: value label } and a summary", () => {
    const o = optionsPayload(tee, { Colour: "Red", Size: "M" });
    expect(o).toEqual({ Colour: "Red", Size: "M" });
    expect(optionsSummary(o)).toBe("Red, M");
  });
});

describe("price", () => {
  it("adds the extra price of each chosen value", () => {
    expect(unitMinor(tee, { Colour: "Red", Size: "M" })).toBe(10000 + 500 + 250);
    expect(unitMinor(tee, { Colour: "Blue", Size: "L" })).toBe(10000 - 100);
  });
  it("is the base price while nothing is chosen, and never below zero", () => {
    expect(unitMinor(tee, {})).toBe(10000);
    expect(unitMinor({ ...plain, price: "1.00", options: [{ name: "X", type: "text", values: [{ label: "a", price_delta: "-5" }] }] }, { X: "a" })).toBe(0);
  });
  it("multiplies by the quantity without rounding noise", () => {
    expect(lineTotalMinor(tee, { Colour: "Red", Size: "M" }, 3)).toBe(3 * 10750);
    expect(lineTotalMinor({ ...plain, price: "abc" }, {}, 2)).toBeNull();
  });
});

describe("quantity and stock rules", () => {
  it("never goes below the minimum or above the seller's maximum", () => {
    const sel = { Colour: "Blue", Size: "S" };
    expect(clampQty(tee, sel, 0)).toBe(2);
    expect(clampQty(tee, sel, 50)).toBe(8);
    expect(clampQty(tee, sel, 5)).toBe(5);
    expect(clampQty(tee, sel, Number.NaN)).toBe(2);
  });
  it("is limited by the stock of the product and of each chosen value", () => {
    expect(maxQty(tee, { Colour: "Red", Size: "M" })).toBe(3);
    expect(maxQty({ ...tee, stock: 2 }, { Colour: "Blue", Size: "M" })).toBe(2);
    expect(maxQty(tee, { Colour: "Blue", Size: "M" })).toBe(8);
  });
  it("cannot be bought when stock is under the minimum or the product is sold out", () => {
    expect(canBuy({ ...tee, stock: 1 }, { Colour: "Blue", Size: "S" })).toBe(false);
    expect(clampQty({ ...tee, stock: 1 }, { Colour: "Blue", Size: "S" }, 2)).toBe(0);
    expect(maxQty({ ...plain, sold_out: true }, {})).toBe(0);
    expect(maxQty({ ...plain, stock: 0 }, {})).toBe(0);
  });
  it("treats a value with stock zero as sold out", () => {
    expect(maxQty(tee, { Colour: "Black", Size: "S" })).toBe(0);
  });
});

describe("colour helpers", () => {
  it("normalises hex and picks readable ink", () => {
    expect(normaliseHex("#ABC")).toBe("#aabbcc");
    expect(normaliseHex("00ff00")).toBe("#00ff00");
    expect(normaliseHex("blue")).toBeNull();
    expect(inkOn("#000000")).toBe("#ffffff");
    expect(inkOn("#ffffff")).toBe("#000000");
  });
});

describe("the basket with choices", () => {
  const item = (options?: Record<string, string>, price = "105.00", max?: number) => ({ id: "p1", title: "Tee", price, currency: "QAR", image_url: null, options, max_qty: max });
  it("keeps the same product with other choices as another line", () => {
    let c = addProduct(EMPTY_CART, item({ Colour: "Red", Size: "M" }), 2).cart;
    c = addProduct(c, item({ Colour: "Blue", Size: "M" })).cart;
    c = addProduct(c, item({ Colour: "Red", Size: "M" })).cart;
    expect(c.lines).toHaveLength(2);
    expect(c.lines[0].qty).toBe(3);
    expect(totals(c).minor).toBe(10500 * 4);
    expect(lineKey("p1", { Size: "M", Colour: "Red" })).toBe(lineKey("p1", { Colour: "Red", Size: "M" }));
  });
  it("sends the options with the order line, and nothing for a plain line", () => {
    const c = addProduct(addProduct(EMPTY_CART, item({ Colour: "Red" })).cart, { id: "p0", title: "Mug", price: 40, currency: "QAR", image_url: null }).cart;
    expect(orderItems(c)).toEqual([{ product_id: "p1", qty: 1, options: { Colour: "Red" } }, { product_id: "p0", qty: 1 }]);
  });
  it("caps a line at the product's limit and changes it by key", () => {
    let c = addProduct(EMPTY_CART, item({ Colour: "Red" }, "105.00", 3), 9).cart;
    expect(c.lines[0].qty).toBe(3);
    const key = keyOf(c.lines[0]);
    c = setQty(c, key, 50);
    expect(c.lines[0].qty).toBe(3);
    c = setQty(c, key, 2);
    expect(c.lines[0].qty).toBe(2);
    expect(removeLine(c, key).lines).toHaveLength(0);
  });
  it("survives saving and reading", () => {
    const c = addProduct(EMPTY_CART, item({ Colour: "Red" }, "105.00", 4), 2).cart;
    expect(parseCart(JSON.stringify(c))).toEqual(c);
  });
});
