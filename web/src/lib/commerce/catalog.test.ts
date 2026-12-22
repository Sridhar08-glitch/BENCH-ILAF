import { describe, expect, it } from "vitest";
import { categoryList, filterProducts, foldText, matchesQuery, productCategory, showSearch } from "./catalog";

const shop = [
  { title: "Flat white", description: "Smooth and strong", category: "Hot drinks" },
  { title: "Café crème", description: "", category: "hot drinks" },
  { title: "Iced tea", description: "Peach", category: "Cold drinks" },
  { title: "Brownie", description: "Chocolate", category: "" },
  { title: "قهوة عربية", description: "مع الهيل", category: "مشروبات ساخنة" },
  { title: "أُنُوثة", description: "", meta: { category: "Legacy" } },
];

describe("foldText", () => {
  it("ignores case, accents and spacing", () => {
    expect(foldText("  CAFÉ   Crème ")).toBe("cafe creme");
  });
  it("treats Arabic spellings alike and drops vowel marks", () => {
    expect(foldText("أَحْمَد")).toBe(foldText("احمد"));
    expect(foldText("مدرسة")).toBe(foldText("مدرسه"));
    expect(foldText("علىّ")).toBe(foldText("علي"));
    expect(foldText("إسلام")).toBe(foldText("اسلام"));
  });
});

describe("productCategory and categoryList", () => {
  it("prefers the own field and falls back to the menu group", () => {
    expect(productCategory({ category: " Drinks ", meta: { category: "Old" } })).toBe("Drinks");
    expect(productCategory({ category: "", meta: { category: " Old " } })).toBe("Old");
    expect(productCategory({ meta: { category: 5 } })).toBe("");
    expect(productCategory({})).toBe("");
  });
  it("lists each category once, in first-seen order, ignoring case", () => {
    expect(categoryList(shop)).toEqual(["Hot drinks", "Cold drinks", "مشروبات ساخنة", "Legacy"]);
    expect(categoryList([])).toEqual([]);
  });
});

describe("filterProducts", () => {
  it("filters by category without a search", () => {
    expect(filterProducts(shop, { category: "hot drinks" }).map((p) => p.title)).toEqual(["Flat white", "Café crème"]);
    expect(filterProducts(shop, { category: "" })).toHaveLength(shop.length);
    expect(filterProducts(shop, { category: "Nothing" })).toEqual([]);
  });
  it("searches title, description and category, accent-insensitive", () => {
    expect(filterProducts(shop, { query: "cafe" }).map((p) => p.title)).toEqual(["Café crème"]);
    expect(filterProducts(shop, { query: "PEACH" }).map((p) => p.title)).toEqual(["Iced tea"]);
    expect(filterProducts(shop, { query: "cold" }).map((p) => p.title)).toEqual(["Iced tea"]);
    expect(filterProducts(shop, { query: "legacy" }).map((p) => p.title)).toEqual(["أُنُوثة"]);
  });
  it("needs every word", () => {
    expect(filterProducts(shop, { query: "hot strong" }).map((p) => p.title)).toEqual(["Flat white"]);
    expect(matchesQuery(shop[0], "hot tea")).toBe(false);
  });
  it("works in Arabic", () => {
    expect(filterProducts(shop, { query: "قهوه" }).map((p) => p.title)).toEqual(["قهوة عربية"]);
    expect(filterProducts(shop, { query: "الهيل" }).map((p) => p.title)).toEqual(["قهوة عربية"]);
    expect(filterProducts(shop, { query: "هيل" }).map((p) => p.title)).toEqual(["قهوة عربية"]);
    expect(filterProducts(shop, { query: "ساخنه" }).map((p) => p.title)).toEqual(["قهوة عربية"]);
    expect(filterProducts(shop, { query: "انوثه" }).map((p) => p.title)).toEqual(["أُنُوثة"]);
  });
  it("combines search and category", () => {
    expect(filterProducts(shop, { query: "tea", category: "Hot drinks" })).toEqual([]);
    expect(filterProducts(shop, { query: "tea", category: "cold drinks" })).toHaveLength(1);
  });
  it("an empty or blank search matches everything", () => {
    expect(filterProducts(shop, { query: "   " })).toHaveLength(shop.length);
  });
});

describe("showSearch", () => {
  it("appears above eight products", () => {
    expect(showSearch(8)).toBe(false);
    expect(showSearch(9)).toBe(true);
  });
});
