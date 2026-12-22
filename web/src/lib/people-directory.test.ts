import { describe, expect, it } from "vitest";
import { createI18n } from "./i18n";
import { en } from "./i18n/messages";
import { cityFromSlug, dirMeta, dirQuery, directoryPagePath, isIndustry, itemListJsonLd, jsonLdText, shouldIndex, slugify } from "./people-directory";

const t = createI18n("en", "latn", en as Record<string, string>).t;

describe("directory addresses", () => {
  it("makes plain slugs, also for Arabic and mixed text", () => {
    expect(slugify("  Doha ")).toBe("doha");
    expect(slugify("Al Khor / Al-Wakrah")).toBe("al-khor-al-wakrah");
    expect(slugify("الدوحة")).toBe("الدوحة");
    expect(slugify("---")).toBe("");
  });
  it("builds the three page paths", () => {
    expect(directoryPagePath()).toBe("/directory");
    expect(directoryPagePath("technology")).toBe("/directory/technology");
    expect(directoryPagePath("technology", "Al Khor")).toBe("/directory/technology/al-khor");
    expect(directoryPagePath(undefined, "Doha")).toBe("/directory");
  });
  it("leaves empty values and page 1 out of the query", () => {
    expect(dirQuery({})).toBe("");
    expect(dirQuery({ q: " ali ", industry: "finance", page: 1 })).toBe("?q=ali&industry=finance");
    expect(dirQuery({ city: "Doha", page: 3 })).toBe("?city=Doha&page=3");
  });
  it("takes a city only from the real list", () => {
    const cities = [{ city: "Doha" }, { city: "Al Khor" }];
    expect(cityFromSlug("al-khor", cities)).toBe("Al Khor");
    expect(cityFromSlug("DOHA", cities)).toBe("Doha");
    expect(cityFromSlug("paris", cities)).toBeNull();
    expect(cityFromSlug("%E0%A4%A", cities)).toBeNull();
    expect(cityFromSlug("", cities)).toBeNull();
  });
  it("knows the industries", () => {
    expect(isIndustry("real-estate")).toBe(true);
    expect(isIndustry("pirates")).toBe(false);
  });
});

describe("directory titles and structured data", () => {
  it("writes a title and description for each kind of page", () => {
    const all = dirMeta(t, 12);
    const ind = dirMeta(t, 4, "Finance");
    const city = dirMeta(t, 2, "Finance", "Doha");
    expect(all.title).toContain("BENCH");
    expect(ind.title).toContain("Finance");
    expect(city.title).toContain("Doha");
    expect(city.h1).toContain("Finance");
    expect(ind.description).toContain("4");
    expect(new Set([all.title, ind.title, city.title]).size).toBe(3);
  });
  it("indexes only plain first pages that have people", () => {
    expect(shouldIndex(5, false, 1)).toBe(true);
    expect(shouldIndex(0, false, 1)).toBe(false);
    expect(shouldIndex(5, true, 1)).toBe(false);
    expect(shouldIndex(50, false, 2)).toBe(false);
  });
  it("builds an ItemList with only public facts and escapes tag endings", () => {
    const ld = itemListJsonLd("X", [{ name: "A </script>", title: "CEO", company: "Acme", city: "Doha", country: "QA", industry: "finance", photo_url: null, slug: "a", public_url: "https://x/c/a" }], "https://x/directory");
    expect(ld.itemListElement[0].item.worksFor?.name).toBe("Acme");
    expect(JSON.stringify(ld)).not.toContain("email");
    expect(jsonLdText(ld)).not.toContain("</script>");
  });
});
