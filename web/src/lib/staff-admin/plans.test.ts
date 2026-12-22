import { describe, expect, it } from "vitest";
import type { BillingPlan } from "./api";
import { extrasWord, isRetired, planBodyOf, planFormOf, planProblems, pricesWord, savingHint, seatsWord, toMinor } from "./plans";

const base: BillingPlan = {
  code: "professional", name: "Professional", kind: "personal", interval: "year", price_minor: 19000, currency: "QAR", per_seat: false, max_cards: 1, min_seats: 1,
  active: true, purchasable: true, by_quote: false, companies: 3, features: ["A", "B"], name_ar: "احترافي", features_ar: ["ا"], monthly_price_minor: 1900, sort_order: 1,
  feature_keys: ["events"], price_month_minor: 1900, price_year_minor: 19000, extra_card_month_minor: 1000, extra_card_year_minor: 10000, max_seats: null,
  included_extras: [], allow_extras: true,
};
const team: BillingPlan = { ...base, code: "team", kind: "company", per_seat: true, min_seats: 5, max_seats: 50, price_month_minor: 3500, price_year_minor: 35000, extra_card_month_minor: null, extra_card_year_minor: null, included_extras: "all", allow_extras: false };
const money = (m: number) => (m / 100).toFixed(2);
const money2 = (m: number) => `${(m / 100).toFixed(2)} QAR`;

describe("toMinor", () => {
  it("sends QAR with decimals as minor units", () => {
    expect(toMinor("19")).toBe(1900);
    expect(toMinor("19.5")).toBe(1950);
    expect(toMinor("0.99")).toBe(99);
    expect(toMinor("abc")).toBeNull();
    expect(toMinor("1.999")).toBeNull();
  });
});

describe("plan form", () => {
  it("reads a plan and builds the same prices back", () => {
    const f = planFormOf(base);
    expect(f.month).toBe("19.00");
    expect(f.extras).toBe("none");
    expect(f.allowExtras).toBe(true);
    expect(planProblems(f)).toEqual([]);
    const b = planBodyOf(f);
    expect(b).toMatchObject({
      price_month_minor: 1900, price_year_minor: 19000, extra_card_month_minor: 1000, extra_card_year_minor: 10000, max_seats: null,
      included_extras: [], allow_extras: true, per_seat: false, feature_keys: ["events"], sort_order: 1,
    });
    expect("price_minor" in b).toBe(false);
  });
  it("sends null for a switched-off price and for extra cards of a seat plan", () => {
    const f = { ...planFormOf(base), monthOn: false, extraYearOn: false };
    expect(planBodyOf(f)).toMatchObject({ price_month_minor: null, price_year_minor: 19000, extra_card_year_minor: null });
    const t = planBodyOf({ ...planFormOf(team), extraMonthOn: true, extraMonth: "5" });
    expect(t).toMatchObject({ extra_card_month_minor: null, included_extras: "all", allow_extras: false, max_seats: 50, min_seats: 5, per_seat: true });
  });
  it("sends a picked list of extras", () => {
    const f = { ...planFormOf(base), extras: "pick" as const, extrasPick: ["video", "events"] };
    expect(planBodyOf(f)).toMatchObject({ included_extras: ["video", "events"] });
    expect(planProblems({ ...f, extrasPick: [] })).toEqual(["pick"]);
  });
  it("checks names, prices, seats and numbers", () => {
    const f = planFormOf(base);
    expect(planProblems({ ...f, name: " " })).toContain("name");
    expect(planProblems({ ...f, month: "x" })).toContain("month");
    expect(planProblems({ ...f, monthOn: false, yearOn: false })).toContain("noPrice");
    expect(planProblems({ ...f, monthOn: false, yearOn: false, active: false })).toEqual([]);
    expect(planProblems({ ...f, maxCards: "0" })).toContain("numbers");
    expect(planProblems({ ...planFormOf(team), maxSeats: "3" })).toContain("seats");
    expect(planProblems({ ...planFormOf(team), maxSeats: "" })).toEqual([]);
  });
  it("does not check or send prices for a by-quote plan", () => {
    const f = { ...planFormOf({ ...team, price_month_minor: null, price_year_minor: null, by_quote: true }), active: true };
    expect(planProblems(f, { byQuote: true })).toEqual([]);
    expect("price_month_minor" in planBodyOf(f, { byQuote: true })).toBe(false);
  });
  it("lets a retired plan change only on or off", () => {
    const f = { ...planFormOf({ ...base, legacy: true }), active: false, name: "" };
    expect(isRetired({ legacy: true })).toBe(true);
    expect(planProblems(f, { retired: true })).toEqual([]);
    expect(planBodyOf(f, { retired: true })).toEqual({ active: false });
  });
});

describe("words", () => {
  it("shows the saving hint", () => {
    expect(savingHint(planFormOf(base))).toBe("Yearly = 10 months of monthly (saves 17%).");
    expect(savingHint({ ...planFormOf(base), yearOn: false })).toBe("");
    expect(savingHint({ ...planFormOf(base), year: "228" })).toContain("no saving");
  });
  it("describes prices, seats and extras", () => {
    expect(pricesWord(base, money)).toBe("19.00 / month, 190.00 / year");
    expect(pricesWord(team, money)).toContain("per seat");
    expect(pricesWord({ ...base, by_quote: true }, money)).toBe("By quote");
    expect(pricesWord({ ...base, price_month_minor: null, price_year_minor: null }, money2)).toBe("Not on sale");
    expect(seatsWord(team)).toBe("5 to 50");
    expect(seatsWord({ ...team, max_seats: null })).toBe("from 5");
    expect(seatsWord(base)).toBe("-");
    expect(extrasWord(team)).toBe("All included");
    expect(extrasWord(base)).toBe("None included; can be bought");
    expect(extrasWord({ included_extras: ["video"], allow_extras: false })).toBe("Included: video");
  });
});
