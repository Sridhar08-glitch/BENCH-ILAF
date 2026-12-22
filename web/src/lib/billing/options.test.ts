import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/types";
import { boughtExtrasTotal, choosablePlans, extraCardCeiling, extraCardsCost, extraName, extraRows, planIsRetired, type CardExtras } from "./options";

const card: CardExtras = {
  card_id: "c1", name: "Main",
  bought: [
    { id: "b1", code: "video", interval: "year", price_minor: 6000, cancelled: false, ends_at: "2027-12-01" },
    { id: "b2", code: "events", interval: "year", price_minor: 4000, cancelled: true, ends_at: "2027-03-01" },
  ],
  purchasable: [
    { code: "video", name_en: "Video", name_ar: "فيديو", price_month_minor: 600, price_year_minor: 6000, unit_price_minor: 6000 },
    { code: "products", name_en: "Products", name_ar: "", price_month_minor: 900, price_year_minor: 9000, unit_price_minor: 9000 },
    { code: "events", name_en: "Events", name_ar: "الفعاليات", price_month_minor: 400, price_year_minor: 4000, unit_price_minor: 4000 },
  ],
};
const plan = (o: Partial<Plan>): Plan => ({ code: "x", name: "X", kind: "personal", interval: "year", price_minor: 100, currency: "QAR", max_cards: 1, per_seat: false, min_seats: 1, features: [], ...o });

describe("extra rows of a card", () => {
  it("lists bought, then ending, then available, with their prices", () => {
    const rows = extraRows(card);
    expect(rows.map((r) => [r.code, r.state])).toEqual([["video", "bought"], ["events", "cancelled"], ["products", "available"]]);
    expect(rows[0]).toMatchObject({ boughtId: "b1", priceMinor: 6000 });
    expect(rows[2]).toMatchObject({ boughtId: null, priceMinor: 9000 });
    expect(rows[1].endsAt).toBe("2027-03-01");
  });
  it("keeps a bought extra that is no longer in the sale list", () => {
    const rows = extraRows({ ...card, purchasable: [] });
    expect(rows.map((r) => r.code)).toEqual(["video", "events"]);
    expect(rows[0].name.name_en).toBe("video");
  });
  it("names an extra in the UI language", () => {
    expect(extraName(card.purchasable[0], "ar")).toBe("فيديو");
    expect(extraName(card.purchasable[1], "ar")).toBe("Products");
    expect(extraName(card.purchasable[0], "en")).toBe("Video");
  });
  it("adds up only the extras that renew", () => {
    expect(boughtExtrasTotal([card, card])).toBe(12000);
  });
});

describe("extra cards", () => {
  it("costs unit price times the number and caps the stepper", () => {
    const o = { extra_cards: { offered: true, unit_price_minor: 1000, max_buy: 20 } };
    expect(extraCardsCost(o, 3)).toBe(3000);
    expect(extraCardsCost(o, -2)).toBe(0);
    expect(extraCardCeiling(o)).toBe(20);
    expect(extraCardCeiling({ extra_cards: { offered: true } })).toBe(50);
    expect(extraCardCeiling({ extra_cards: { offered: true, max_buy: 900 } })).toBe(50);
  });
});

describe("retired and choosable plans", () => {
  const list = [plan({ code: "professional" }), plan({ code: "team", kind: "company" }), plan({ code: "enterprise", kind: "company", by_quote: true })];
  it("knows a plan that is no longer sold", () => {
    expect(planIsRetired("company", list)).toBe(true);
    expect(planIsRetired("professional", list)).toBe(false);
    expect(planIsRetired("free", list)).toBe(false);
    expect(planIsRetired(null, list)).toBe(false);
    expect(planIsRetired("company", undefined)).toBe(false);
    expect(planIsRetired("old", [plan({ code: "old", legacy: true })])).toBe(true);
  });
  it("offers the sold plans of the workspace kind, never by quote or retired", () => {
    expect(choosablePlans(list, "personal").map((p) => p.code)).toEqual(["professional"]);
    expect(choosablePlans(list, "company").map((p) => p.code)).toEqual(["team"]);
    expect(choosablePlans([plan({ code: "old", legacy: true })], "personal")).toEqual([]);
  });
});
