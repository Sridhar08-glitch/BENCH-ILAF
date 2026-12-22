import { describe, expect, it } from "vitest";
import { bodyOf, emptyForm, formOf, formProblems, limitWord, minorToText, priceChanged, priceWarning, textToMinor, type CatalogueRow } from "./catalogue";

const row: CatalogueRow = {
  code: "products", name_en: "Products", name_ar: "المنتجات", description_en: "Shop", description_ar: "", kind: "section", price_minor: 6000, currency: "QAR", interval: "year",
  limit_value: 5, limit_unit: "products", applies_to: "personal", active: true, sort_order: 4, cards: 12, revenue_minor: 72000,
};
const money = (m: number) => `${(m / 100).toFixed(2)} QAR`;

describe("money in the catalogue form", () => {
  it("turns typed QAR into minor units and back", () => {
    expect(textToMinor("60")).toBe(6000);
    expect(textToMinor("60,5")).toBe(6050);
    expect(textToMinor("0.99")).toBe(99);
    expect(textToMinor("19.99")).toBe(1999);
    expect(textToMinor("-1")).toBeNull();
    expect(textToMinor("1.234")).toBeNull();
    expect(textToMinor("")).toBeNull();
    expect(minorToText(6050)).toBe("60.50");
  });
});

describe("the form of an extra", () => {
  it("starts empty and invalid, and a saved row round-trips", () => {
    expect(formProblems(emptyForm(), true)).toEqual(expect.arrayContaining(["code", "name", "price"]));
    const f = formOf(row);
    expect(formProblems(f, false)).toEqual([]);
    expect(f.price).toBe("60.00");
    expect(f.limit_value).toBe("5");
  });
  it("needs a unit when there is a limit, and a well-formed code when creating", () => {
    const f = { ...formOf(row), limit_unit: "" };
    expect(formProblems(f, false)).toContain("unit");
    expect(formProblems({ ...formOf(row), code: "Bad Code" }, true)).toContain("code");
    expect(formProblems({ ...formOf(row), code: "video_pack" }, true)).not.toContain("code");
  });
  it("builds the body: minor units, empty limit as null, Arabic name kept, personal only", () => {
    const f = { ...formOf(row), price: "65.50", limit_value: "", name_ar: " المنتجات " };
    const b = bodyOf(f, false);
    expect(b).toMatchObject({ price_minor: 6550, limit_value: null, limit_unit: "", name_ar: "المنتجات", applies_to: "personal", interval: "year", active: true });
    expect("code" in b).toBe(false);
    expect(bodyOf({ ...f, code: "x_pack", kind: "limit_pack" }, true)).toMatchObject({ code: "x_pack", kind: "limit_pack" });
  });
});

describe("a price change", () => {
  it("warns that existing buyers keep their price until renewal", () => {
    const f = { ...formOf(row), price: "70" };
    expect(priceChanged(row, f)).toBe(true);
    const w = priceWarning(row, f, money) ?? "";
    expect(w).toContain("yearly price from 60.00 QAR to 70.00 QAR");
    expect(w).toContain("12 cards have this extra");
    expect(w).toContain("until their next renewal");
    expect(w).toContain("renewals pay it later");
  });
  it("says nobody is affected when no card has the extra, and stays silent when the price is the same", () => {
    expect(priceWarning({ ...row, cards: 0 }, { ...formOf(row), price: "70" }, money)).toContain("nobody is affected");
    expect(priceWarning(row, formOf(row), money)).toBeNull();
  });
  it("shows a limit in words", () => {
    expect(limitWord(row)).toBe("5 products");
    expect(limitWord({ limit_value: null, limit_unit: "" })).toBe("All");
  });
});

describe("monthly and yearly price of an extra", () => {
  it("reads both prices into the form and sends both", () => {
    const r = { ...row, price_month_minor: 600, price_year_minor: 6000 };
    const f = formOf(r);
    expect(f.priceMonth).toBe("6.00");
    expect(f.price).toBe("60.00");
    expect(bodyOf(f, false)).toMatchObject({ price_month_minor: 600, price_year_minor: 6000, price_minor: 6000 });
    expect(bodyOf({ ...f, priceMonth: "" }, false)).toMatchObject({ price_month_minor: null });
  });
  it("rejects a bad monthly price but allows it empty", () => {
    expect(formProblems({ ...formOf(row), priceMonth: "x" }, false)).toContain("priceMonth");
    expect(formProblems({ ...formOf(row), priceMonth: "" }, false)).toEqual([]);
  });
  it("warns about a monthly price change on its own", () => {
    const r = { ...row, price_month_minor: 600, price_year_minor: 6000 };
    expect(priceChanged(r, formOf(r))).toBe(false);
    const w = priceWarning(r, { ...formOf(r), priceMonth: "7" }, money) ?? "";
    expect(w).toContain("monthly price from 6.00 QAR to 7.00 QAR");
    expect(priceChanged(row, { ...formOf(row), priceMonth: "5" })).toBe(true);
  });
});
