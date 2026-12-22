import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/types";
import {
  bestPlanSaving, checkoutBody, clampExtraCards, clampSeats, extrasMode, intervalFor, listedPlans, monthsForYear, offeredIntervals, orderTotal, planSaving,
  priceFor, savingPercent, sortPlans, usualPlanCodes,
} from "./offer";
import { pricingPlans } from "../pricing";

const plan = (o: Partial<Plan> = {}): Plan => ({
  code: "p", name: "P", kind: "personal", interval: "year", price_minor: 19000, currency: "QAR", max_cards: 1, per_seat: false, min_seats: 1, features: [],
  price_month_minor: 1900, price_year_minor: 19000, ...o,
});
const professional = plan({ code: "professional", extra_card_month_minor: 1000, extra_card_year_minor: 10000 });
const starter = plan({ code: "starter", price_month_minor: 5000, price_year_minor: 50000, extra_card_month_minor: 2500, extra_card_year_minor: 25000, included_extras: "all" });
const team = plan({ code: "team", kind: "company", per_seat: true, min_seats: 5, max_seats: 50, price_month_minor: 3500, price_year_minor: 35000, included_extras: "all" });
const enterprise = plan({ code: "enterprise", kind: "company", per_seat: true, by_quote: true, price_month_minor: null, price_year_minor: null, price_minor: 0 });

describe("priceFor and intervals", () => {
  it("reads the new prices and null means not sold", () => {
    expect(priceFor(professional, "month")).toBe(1900);
    expect(priceFor(plan({ price_year_minor: null }), "year")).toBeNull();
    expect(offeredIntervals(plan({ price_month_minor: null }))).toEqual(["year"]);
    expect(offeredIntervals(professional)).toEqual(["month", "year"]);
  });
  it("falls back to the old fields", () => {
    const old = { interval: "year" as const, price_minor: 12000, monthly_price_minor: 1200 };
    expect(priceFor(old, "year")).toBe(12000);
    expect(priceFor(old, "month")).toBe(1200);
    expect(priceFor({ interval: "month", price_minor: 900 }, "year")).toBeNull();
  });
  it("keeps the wanted interval only when sold", () => {
    expect(intervalFor(professional, "month")).toBe("month");
    expect(intervalFor(plan({ price_month_minor: null }), "month")).toBe("year");
  });
});

describe("saving", () => {
  it("works out the percent", () => {
    expect(savingPercent(1900, 19000)).toBe(17);
    expect(savingPercent(5000, 50000)).toBe(17);
    expect(savingPercent(1000, 12000)).toBe(0);
    expect(savingPercent(null, 100)).toBe(0);
  });
  it("prefers the number from the API", () => {
    expect(planSaving(plan({ yearly_saving_percent: 20 }))).toBe(20);
    expect(planSaving(professional)).toBe(17);
    expect(bestPlanSaving([professional, plan({ yearly_saving_percent: 25 })])).toBe(25);
  });
  it("counts months for the staff hint", () => {
    expect(monthsForYear(1900, 19000)).toBe(10);
    expect(monthsForYear(0, 100)).toBeNull();
  });
});

describe("listing and order", () => {
  it("lists only sold plans, cheapest first, Enterprise last", () => {
    const all = [enterprise, team, starter, professional, plan({ code: "free", price_month_minor: 0, price_year_minor: 0 }), plan({ code: "company", legacy: true }), plan({ code: "x", purchasable: false })];
    expect(listedPlans(all).map((p) => p.code).sort()).toEqual(["enterprise", "professional", "starter", "team"]);
    expect(pricingPlans(all).map((p) => p.code)).toEqual(["professional", "starter", "team", "enterprise"]);
  });
  it("counts the minimum seats when ordering", () => {
    expect(sortPlans([team, starter]).map((p) => p.code)).toEqual(["starter", "team"]);
  });
});

describe("seats and totals", () => {
  it("clamps seats to 5..50", () => {
    expect(clampSeats(team, 2)).toBe(5);
    expect(clampSeats(team, 80)).toBe(50);
    expect(clampSeats(team, 12)).toBe(12);
    expect(clampSeats(team, 12.9)).toBe(12);
    expect(clampSeats(team, NaN)).toBe(5);
    expect(clampSeats(plan({ max_seats: null, min_seats: 1 }), 9999)).toBe(9999);
  });
  it("never goes below the seats in use (but still not above the cap)", () => {
    expect(clampSeats(team, 6, 9)).toBe(9);
    expect(clampSeats(team, 6, 70)).toBe(50);
  });
  it("clamps extra cards", () => {
    expect(clampExtraCards(-3)).toBe(0);
    expect(clampExtraCards(4.7)).toBe(4);
    expect(clampExtraCards(500)).toBe(50);
  });
  it("totals plan plus seats plus extra cards", () => {
    expect(orderTotal(team, "year", 10, 0)).toBe(350000);
    expect(orderTotal(team, "month", 5, 3)).toBe(17500);
    expect(orderTotal(professional, "month", 1, 2)).toBe(1900 + 2000);
    expect(orderTotal(starter, "year", 1, 1)).toBe(75000);
    expect(orderTotal(plan({ price_month_minor: null }), "month", 1, 0)).toBeNull();
  });
  it("builds the checkout body", () => {
    expect(checkoutBody(team, "year", 2, 3)).toEqual({ plan_code: "team", interval: "year", seats: 5, extra_cards: undefined });
    expect(checkoutBody(professional, "month", 1, 2)).toEqual({ plan_code: "professional", interval: "month", seats: undefined, extra_cards: 2 });
    expect(checkoutBody(professional, "month", 1, 0).extra_cards).toBeUndefined();
  });
});

describe("extras and account types", () => {
  it("names the extras mode", () => {
    expect(extrasMode(starter)).toBe("all");
    expect(extrasMode({ included_extras: [], allow_extras: true })).toBe("buy");
    expect(extrasMode({ included_extras: [], allow_extras: false })).toBe("none");
  });
  it("picks the usual plan", () => {
    expect(usualPlanCodes("individual")).toEqual(["professional", "starter"]);
    expect(usualPlanCodes("home_business")).toEqual(["starter"]);
    expect(usualPlanCodes("company")).toEqual(["team"]);
    expect(usualPlanCodes("enterprise")).toEqual(["enterprise"]);
    expect(usualPlanCodes(undefined)).toEqual(["professional", "starter"]);
  });
});

describe("the plan named on the trial card", () => {
  const list = [professional, starter, team, enterprise];
  it("recommends by account type", async () => {
    const { recommendedPlan } = await import("./offer");
    expect(recommendedPlan(list, "individual")?.code).toBe("professional");
    expect(recommendedPlan(list, "home_business")?.code).toBe("starter");
    expect(recommendedPlan(list, "company")?.code).toBe("team");
    expect(recommendedPlan(list, "enterprise")?.code).toBe("enterprise");
    expect(recommendedPlan([starter], "individual")?.code).toBe("starter");
    expect(recommendedPlan([team], "home_business")).toBeUndefined();
    expect(recommendedPlan(undefined, "company")).toBeUndefined();
  });
  it("gives the monthly price, else the yearly one, and none for a quote", async () => {
    const { fromPrice } = await import("./offer");
    expect(fromPrice(professional)).toEqual({ minor: 1900, interval: "month", perSeat: false });
    expect(fromPrice(team)).toEqual({ minor: 3500, interval: "month", perSeat: true });
    expect(fromPrice(plan({ price_month_minor: null }))).toEqual({ minor: 19000, interval: "year", perSeat: false });
    expect(fromPrice(enterprise)).toBeNull();
  });
});
