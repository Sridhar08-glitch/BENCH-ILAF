import { describe, expect, it } from "vitest";
import type { CountryRow } from "@/lib/types";
import { CONTINENTS, CONTINENT_OF, GCC, continentOf } from "./continents";
import {
  INITIAL_STATE, STEPS, geoSection, changeOf, colorStep, continentTotals, countryName, detailsOpen, flagEmoji, hasDetail, mapReducer, metricTotal, metricValue, normalizeRows,
  rankOf, searchCountries, shareOf, stepStarts, unionBox, viewBoxFor, mixBox, type PickerItem,
} from "./geomap";

const row = (country: string, count: number, more: Partial<CountryRow> = {}): CountryRow => ({ country, count, ...more });

describe("continents", () => {
  it("knows the six populated continents and the Gulf", () => {
    expect(CONTINENTS).toHaveLength(6);
    expect([...GCC].sort()).toEqual(["AE", "BH", "KW", "OM", "QA", "SA"]);
    for (const c of GCC) expect(continentOf(c)).toBe("AS");
  });
  it("maps well known countries and is case blind", () => {
    expect(continentOf("gb")).toBe("EU");
    expect(continentOf("US")).toBe("NA");
    expect(continentOf("BR")).toBe("SA");
    expect(continentOf("EG")).toBe("AF");
    expect(continentOf("AU")).toBe("OC");
    expect(continentOf("TR")).toBe("AS");
    expect(continentOf("RU")).toBe("EU");
    expect(continentOf("unknown")).toBeNull();
    expect(continentOf("AQ")).toBeNull();
  });
  it("lists every country once", () => {
    expect(Object.keys(CONTINENT_OF).length).toBeGreaterThan(235);
  });
});

describe("the drawn countries", () => {
  it("every outline has a continent, a box and a centre, and the Gulf is complete", async () => {
    const { COUNTRY_SHAPES } = await import("./countries");
    expect(COUNTRY_SHAPES.length).toBeGreaterThan(200);
    const seen = new Set<string>();
    for (const s of COUNTRY_SHAPES) {
      expect(s.iso2).toMatch(/^[A-Z]{2}$/);
      expect(seen.has(s.iso2)).toBe(false);
      seen.add(s.iso2);
      expect(continentOf(s.iso2), s.iso2).not.toBeNull();
      expect(s.d.length).toBeGreaterThan(10);
      expect(s.bbox[2]).toBeGreaterThanOrEqual(s.bbox[0]);
      expect(s.bbox[3]).toBeGreaterThanOrEqual(s.bbox[1]);
      expect(s.centroid[0]).toBeGreaterThan(0);
      expect(s.centroid[0]).toBeLessThan(1000);
    }
    for (const c of GCC) expect(seen.has(c), c).toBe(true);
    for (const c of ["GB", "US", "FR", "DE", "IN", "CN", "BR", "AU", "ZA", "EG", "SG", "XK"]) expect(seen.has(c), c).toBe(true);
  });
  it("stays small enough to load on demand", async () => {
    const { COUNTRY_SHAPES } = await import("./countries");
    expect(JSON.stringify(COUNTRY_SHAPES).length).toBeLessThan(250_000);
  });
  it("lands the pins of project.ts inside the outline boxes", async () => {
    const { COUNTRY_SHAPES } = await import("./countries");
    const { countryXY } = await import("./project");
    for (const code of ["QA", "AE", "SA", "GB", "FR", "DE", "IN", "JP", "EG", "BR"]) {
      const s = COUNTRY_SHAPES.find((c) => c.iso2 === code)!;
      const [x, y] = countryXY(code)!;
      expect(x, code).toBeGreaterThanOrEqual(s.bbox[0] - 2);
      expect(x, code).toBeLessThanOrEqual(s.bbox[2] + 2);
      expect(y, code).toBeGreaterThanOrEqual(s.bbox[1] - 2);
      expect(y, code).toBeLessThanOrEqual(s.bbox[3] + 2);
    }
  });
});

describe("metrics", () => {
  it("reads views from count and leaves unknown numbers at 0", () => {
    const r = row("QA", 10, { scans: 4 });
    expect(metricValue(r, "views")).toBe(10);
    expect(metricValue(r, "scans")).toBe(4);
    expect(metricValue(r, "taps")).toBe(0);
    expect(metricValue(undefined, "views")).toBe(0);
  });
  it("tells an old answer from a new one", () => {
    expect(hasDetail([row("QA", 1)])).toBe(false);
    expect(hasDetail([row("QA", 1, { unique_visitors: 1 })])).toBe(true);
  });
  it("adds duplicate codes and keeps unknown apart", () => {
    const { byCode, unknown } = normalizeRows([row("qa", 3, { scans: 1, sources: [{ key: "qr", count: 1 }] }), row("QA", 2, { scans: 2, sources: [{ key: "qr", count: 2 }, { key: "nfc", count: 1 }] }), row("unknown", 5)]);
    expect(byCode.get("QA")?.count).toBe(5);
    expect(byCode.get("QA")?.scans).toBe(3);
    expect(byCode.get("QA")?.sources).toEqual([{ key: "qr", count: 3 }, { key: "nfc", count: 1 }]);
    expect(unknown?.count).toBe(5);
  });
});

describe("colour steps", () => {
  it("0 is no data, the largest is the top step, the smallest value is at least step 1", () => {
    expect(colorStep(0, 100)).toBe(0);
    expect(colorStep(5, 0)).toBe(0);
    expect(colorStep(100, 100)).toBe(STEPS);
    expect(colorStep(1, 100000)).toBe(1);
  });
  it("never goes down when the value goes up and stays in 1..5", () => {
    let last = 0;
    for (let v = 1; v <= 400; v++) {
      const s = colorStep(v, 400);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s).toBeLessThanOrEqual(STEPS);
      last = s;
    }
    expect(last).toBe(STEPS);
  });
  it("shows the middle of the range lighter than the top (square root scale)", () => {
    expect(colorStep(25, 100)).toBe(3);
    expect(colorStep(4, 100)).toBe(1);
  });
  it("legend starts agree with colorStep", () => {
    const max = 1000;
    const starts = stepStarts(max);
    expect(starts).toHaveLength(STEPS);
    starts.forEach((v, i) => {
      expect(colorStep(v, max)).toBe(i + 1);
      if (i > 0) expect(colorStep(v - 1, max)).toBe(i);
    });
    expect(stepStarts(0)).toEqual([]);
  });
});

describe("continent totals", () => {
  const rows = [row("QA", 10, { scans: 2 }), row("AE", 30, { scans: 5 }), row("GB", 7, { scans: 1 }), row("US", 3), row("ZZ", 9), row("EG", 4)];
  const { byCode } = normalizeRows(rows);
  it("adds the countries of a continent for the chosen metric and sorts them", () => {
    const t = continentTotals(byCode, "views");
    expect(t.AS.total).toBe(40);
    expect(t.AS.rows.map((r) => r.country)).toEqual(["AE", "QA"]);
    expect(t.EU.total).toBe(7);
    expect(t.NA.total).toBe(3);
    expect(t.AF.total).toBe(4);
    expect(t.SA.total).toBe(0);
    expect(continentTotals(byCode, "scans").AS.total).toBe(7);
  });
  it("counts a country with a code we do not know in no continent", () => {
    const t = continentTotals(byCode, "views");
    const all = CONTINENTS.reduce((a, k) => a + t[k].total, 0);
    expect(all).toBe(metricTotal(byCode.values(), "views") - 9);
  });
  it("ranks and shares", () => {
    expect(rankOf("AE", byCode, "views")).toBe(1);
    expect(rankOf("QA", byCode, "views")).toBe(2);
    expect(rankOf("GB", byCode, "views")).toBe(4);
    expect(rankOf("US", byCode, "scans")).toBeNull();
    expect(shareOf(10, 40)).toBe(0.25);
    expect(shareOf(1, 0)).toBe(0);
  });
  it("change against the previous window", () => {
    expect(changeOf(15, 10)).toBe(50);
    expect(changeOf(5, 10)).toBe(-50);
    expect(changeOf(5, null)).toBeNull();
    expect(changeOf(5, 0)).toBeNull();
  });
});

describe("view box", () => {
  it("shows the whole world without a box", () => {
    expect(viewBoxFor(null)).toEqual([0, 0, 1000, 500]);
  });
  it("keeps the aspect ratio, pads and centres", () => {
    const [x, y, w, h] = viewBoxFor([100, 100, 200, 150], { pad: 0.1 });
    expect(w / h).toBeCloseTo(2, 1);
    expect(x + w / 2).toBeCloseTo(150, 0);
    expect(y + h / 2).toBeCloseTo(125, 0);
    expect(w).toBeGreaterThanOrEqual(120);
  });
  it("grows a tall box to the frame and a tiny box to the minimum width", () => {
    const tall = viewBoxFor([500, 100, 520, 300], { pad: 0 });
    expect(tall[3]).toBeCloseTo(200, 0);
    expect(tall[2]).toBeCloseTo(400, 0);
    const tiny = viewBoxFor([637.9, 205.5, 639.1, 208], { minWidth: 36 });
    expect(tiny[2]).toBeGreaterThanOrEqual(36);
    expect(tiny[2] / tiny[3]).toBeCloseTo(2, 1);
  });
  it("stays inside the world", () => {
    const [x, y, w, h] = viewBoxFor([0, 0, 40, 40], { pad: 0.3 });
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    const [a, b, c, d] = viewBoxFor([900, 450, 1000, 500]);
    expect(a + c).toBeLessThanOrEqual(1000.01);
    expect(b + d).toBeLessThanOrEqual(500.01);
    expect(w / h).toBeCloseTo(2, 1);
    expect(viewBoxFor([0, 0, 1000, 500])).toEqual([0, 0, 1000, 500]);
  });
  it("unions and mixes", () => {
    expect(unionBox([[0, 0, 10, 10], [5, -5, 20, 8]])).toEqual([0, -5, 20, 10]);
    expect(mixBox([0, 0, 100, 50], [100, 50, 200, 100], 0.5)).toEqual([50, 25, 150, 75]);
  });
});

describe("selection across modes", () => {
  it("opens a country, clears with Escape, then clears the continent", () => {
    let s = mapReducer(INITIAL_STATE, { type: "country", code: "qa" });
    expect(s).toEqual({ mode: "world", country: "QA", continent: null });
    expect(detailsOpen(s)).toBe(true);
    s = mapReducer(s, { type: "clear" });
    expect(s.country).toBeNull();
    expect(detailsOpen(s)).toBe(false);
  });
  it("selects a continent only in Continents mode and drops the country", () => {
    expect(mapReducer(INITIAL_STATE, { type: "continent", key: "AS" })).toBe(INITIAL_STATE);
    let s = mapReducer({ ...INITIAL_STATE, country: "GB" }, { type: "mode", mode: "continents" });
    expect(s).toEqual({ mode: "continents", country: null, continent: null });
    s = mapReducer(s, { type: "continent", key: "EU" });
    expect(detailsOpen(s)).toBe(true);
    s = mapReducer(s, { type: "country", code: "FR" });
    expect(s.country).toBe("FR");
    expect(s.continent).toBe("EU");
    s = mapReducer(s, { type: "clear" });
    expect(s).toEqual({ mode: "continents", country: null, continent: "EU" });
    s = mapReducer(s, { type: "clear" });
    expect(s.continent).toBeNull();
  });
  it("keeps the open country when the mode changes, and drops the continent", () => {
    const s = mapReducer({ mode: "world", country: "QA", continent: null }, { type: "mode", mode: "gulf" });
    expect(s).toEqual({ mode: "gulf", country: "QA", continent: null });
    expect(mapReducer(s, { type: "mode", mode: "country" }).country).toBe("QA");
    expect(mapReducer(s, { type: "mode", mode: "gulf" })).toBe(s);
  });
  it("Show on the map zooms to the country and Back to world resets", () => {
    const s = mapReducer({ mode: "continents", country: "GB", continent: "EU" }, { type: "show", code: "gb" });
    expect(s).toEqual({ mode: "country", country: "GB", continent: null });
    expect(mapReducer(s, { type: "world" })).toEqual(INITIAL_STATE);
  });
});

describe("names and search", () => {
  it("names a country in English and Arabic", () => {
    expect(countryName("QA", "en")).toBe("Qatar");
    expect(countryName("qa", "ar")).toBe("قطر");
    expect(countryName("GB", "en")).toMatch(/United Kingdom/);
    expect(countryName("XK", "en", "Kosovo")).toBe("Kosovo");
    expect(countryName("not a code", "en", "Nowhere")).toBe("Nowhere");
  });
  it("makes a flag", () => {
    expect(flagEmoji("QA")).toBe("\u{1F1F6}\u{1F1E6}");
    expect(flagEmoji("unknown")).toBe("");
  });
  const items: PickerItem[] = [
    { code: "QA", name: "Qatar", value: 20 },
    { code: "AE", name: "United Arab Emirates", value: 50 },
    { code: "GB", name: "United Kingdom", value: 0 },
    { code: "US", name: "United States", value: 9 },
    { code: "AR", name: "Argentina", value: 0 },
    { code: "AM", name: "Armenia", value: 0 },
    { code: "SA", name: "Saudi Arabia", value: 30 },
    { code: "ES", name: "España", alt: ["Spain"], value: 0 },
  ];
  it("lists all with data first when nothing is typed", () => {
    const r = searchCountries(items, "");
    expect(r.slice(0, 4).map((x) => x.code)).toEqual(["AE", "SA", "QA", "US"]);
    expect(r).toHaveLength(items.length);
  });
  it("puts names that start with the text before words and containing, data first inside a group", () => {
    expect(searchCountries(items, "un").map((x) => x.code)).toEqual(["AE", "US", "GB"]);
    expect(searchCountries(items, "ar").map((x) => x.code)).toEqual(["AR", "AM", "AE", "SA", "QA"]);
  });
  it("finds by code, by the other spelling, ignoring accents and case", () => {
    expect(searchCountries(items, "qa")[0].code).toBe("QA");
    expect(searchCountries(items, "spain")[0].code).toBe("ES");
    expect(searchCountries(items, "espana")[0].code).toBe("ES");
    expect(searchCountries(items, "ARAB").map((x) => x.code)).toEqual(["AE", "SA"]);
    expect(searchCountries(items, "zzz")).toEqual([]);
  });
});

describe("what the map section shows", () => {
  const totals = (views: number) => ({ views, unique_visitors: 0, scans: 0, taps: 0, saves: 0, leads: 0, link_clicks: 0 });
  it("a map when countries are known, and counts the visits without one", () => {
    const r = geoSection({ locations: [row("QA", 5), row("unknown", 2)], locations_unknown: { count: 2, unique_visitors: 1, scans: 0, taps: 0, saves: 0, link_clicks: 0 }, totals: totals(7) });
    expect(r.section).toBe("map");
    expect(r.known.map((x) => x.country)).toEqual(["QA"]);
    expect(r.unknown).toBe(2);
  });
  it("an explanation when visits exist but none has a country", () => {
    expect(geoSection({ locations: [row("unknown", 4)], totals: totals(4) })).toMatchObject({ section: "none", unknown: 4 });
    expect(geoSection({ locations: [], locations_unknown: { count: 0, unique_visitors: 0, scans: 0, taps: 0, saves: 0, link_clicks: 0 }, totals: totals(9) })).toMatchObject({ section: "none", unknown: 9 });
  });
  it("an empty state without visits, a lock for a personal card without the extra", () => {
    expect(geoSection({ locations: [], totals: totals(0) }).section).toBe("empty");
    expect(geoSection({ locations: [], full: false, totals: totals(3) }).section).toBe("locked");
    expect(geoSection({ locations: [row("QA", 1)], full: false, totals: totals(1) }).section).toBe("locked");
  });
});
