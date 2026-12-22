import { describe, expect, it } from "vitest";
import {
  MARKET_CATEGORIES, categoryName, cityFromSlug, isMarketCategory, marketMeta, marketPagePath, marketQuery, parseFilters, schemaType, shopListJsonLd,
  shouldIndex, slugify, type ShopItem,
} from "./marketplace";
import { network as en } from "./i18n/en/network";
import { network as ar } from "./i18n/ar/network";

const EN = en as Record<string, string>;
const AR = ar as Record<string, string>;
const t = ((key: string, vars?: Record<string, string | number>) => {
  let s = EN[key] ?? key;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, String(v));
  return s;
}) as never;

const shop = (over: Partial<ShopItem> = {}): ShopItem => ({
  slug: "sweet-home", name: "Sweet Home", tagline: "Cakes", category: "sweets_bakery", city: "Doha", country: "QA", cover_url: "https://x.test/c.jpg", photo_url: null,
  rating: { average: 4.5, count: 3 }, product_count: 5, sample_products: [], open_now: true, order_options: { delivery: true, pickup: true }, featured: false,
  public_url: "/c/sweet-home", report_url: "/c/sweet-home/report", ...over,
});

describe("marketplace helpers", () => {
  it("has 14 categories, each with an English and an Arabic name", () => {
    expect(MARKET_CATEGORIES).toHaveLength(14);
    for (const c of MARKET_CATEGORIES) {
      expect(EN[`network.market.cat.${c}`], c).toBeTruthy();
      expect(AR[`network.market.cat.${c}`], c).toBeTruthy();
      expect(categoryName(t, c)).toBe(EN[`network.market.cat.${c}`]);
    }
    expect(categoryName(t, "unknown_thing")).toBe("unknown_thing");
    expect(isMarketCategory("food")).toBe(true);
    expect(isMarketCategory("../x")).toBe(false);
  });

  it("builds addresses with a slug for the city", () => {
    expect(marketPagePath()).toBe("/marketplace");
    expect(marketPagePath("food")).toBe("/marketplace/food");
    expect(marketPagePath("food", "Al Khor")).toBe("/marketplace/food/al-khor");
    expect(marketPagePath(undefined, "Doha")).toBe("/marketplace");
    expect(slugify("  الدوحة  ")).toBe("الدوحة");
    expect(cityFromSlug("al-khor", [{ city: "Doha" }, { city: "Al Khor" }])).toBe("Al Khor");
    expect(cityFromSlug("nowhere", [{ city: "Doha" }])).toBeNull();
  });

  it("writes the query string without empty values", () => {
    expect(marketQuery({})).toBe("");
    expect(marketQuery({ q: " cake ", page: 1, sort: "popular", min_rating: 0 })).toBe("?q=cake");
    expect(marketQuery({ category: "food", city: "Doha", open: true, min_rating: 4, sort: "rating", page: 3, combos: true })).toBe(
      "?category=food&city=Doha&open=1&min_rating=4&sort=rating&page=3&combos=1",
    );
  });

  it("cleans the filters of the address bar", () => {
    expect(parseFilters({})).toEqual({ q: "", category: "", city: "", open: false, min_rating: 0, sort: "popular", page: 1 });
    const f = parseFilters({ q: "  tea ", category: "nope", city: "Doha", open: "1", min_rating: "4", sort: "new", page: "2" });
    expect(f).toEqual({ q: "tea", category: "", city: "Doha", open: true, min_rating: 4, sort: "new", page: 2 });
    expect(parseFilters({ min_rating: "9", sort: "evil", page: "-3" })).toMatchObject({ min_rating: 0, sort: "popular", page: 1 });
    expect(parseFilters({ page: ["5", "6"], q: "x".repeat(200) }).q).toHaveLength(80);
  });

  it("titles and descriptions in both languages", () => {
    const main = marketMeta(t, 12);
    expect(main.title).toContain("BENCH");
    expect(main.description).toContain("12");
    expect(marketMeta(t, 4, "Food", "Doha").h1).toBe("Food in Doha");
    expect(marketMeta(t, 4, "Food").h1).toBe("Food shops");
    for (const key of ["network.market.metaTitle", "network.market.metaDesc", "network.market.metaTitleCat", "network.market.metaDescCat", "network.market.metaTitleCity", "network.market.metaDescCity", "network.market.h1Cat", "network.market.h1City"]) {
      expect(AR[key], key).toBeTruthy();
    }
  });

  it("indexes only plain first pages that have shops", () => {
    expect(shouldIndex(3, false, 1)).toBe(true);
    expect(shouldIndex(0, false, 1)).toBe(false);
    expect(shouldIndex(3, true, 1)).toBe(false);
    expect(shouldIndex(30, false, 2)).toBe(false);
  });

  it("describes shops with a fitting schema.org type", () => {
    expect(schemaType("sweets_bakery")).toBe("Bakery");
    expect(schemaType("restaurants_cafes")).toBe("Restaurant");
    expect(schemaType("other")).toBe("Store");
    const bare = shop({ slug: "b", name: "B", category: "fashion", rating: { average: 0, count: 0 }, cover_url: null, tagline: "", city: "", country: "", public_url: "/c/b" });
    const ld = shopListJsonLd("Shops", [shop(), bare], "https://x.test/marketplace");
    expect(ld["@type"]).toBe("ItemList");
    expect(ld.numberOfItems).toBe(2);
    const a = ld.itemListElement[0].item as Record<string, unknown>;
    expect(a["@type"]).toBe("Bakery");
    expect(a.aggregateRating).toEqual({ "@type": "AggregateRating", ratingValue: 4.5, reviewCount: 3 });
    expect(a.address).toEqual({ "@type": "PostalAddress", addressLocality: "Doha", addressCountry: "QA" });
    const b = ld.itemListElement[1].item as Record<string, unknown>;
    expect(b["@type"]).toBe("ClothingStore");
    expect(b.aggregateRating).toBeUndefined();
    expect(b.address).toBeUndefined();
    expect(JSON.stringify(ld)).not.toMatch(/email|phone/i);
  });
});
