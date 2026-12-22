import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/types";
import { tweenValue } from "@/lib/useTween";
import { bestSaving, effectiveInterval, hasMonthly, planFeatures, planName, planTotal, renewalAction, renewalState, unitPrice } from "./plans";

const plan = (o: Partial<Plan> = {}): Plan => ({
  code: "p", name: "P", kind: "personal", interval: "year", price_minor: 12000, currency: "QAR", max_cards: 1, per_seat: false, min_seats: 1, features: [], ...o,
});

describe("plan prices", () => {
  it("shows the switch only when a plan has a monthly price", () => {
    expect(hasMonthly([plan(), plan({ monthly_price_minor: null })])).toBe(false);
    expect(hasMonthly([plan(), plan({ monthly_price_minor: 1200 })])).toBe(true);
  });
  it("keeps a yearly-only plan yearly when Monthly is chosen", () => {
    expect(effectiveInterval(plan(), "month")).toBe("year");
    expect(unitPrice(plan(), "month")).toBe(12000);
    expect(effectiveInterval(plan({ monthly_price_minor: 1200 }), "month")).toBe("month");
    expect(unitPrice(plan({ monthly_price_minor: 1200 }), "month")).toBe(1200);
    expect(unitPrice(plan({ monthly_price_minor: 1200 }), "year")).toBe(12000);
  });
  it("keeps a monthly plan monthly at its own price", () => {
    const m = plan({ interval: "month", price_minor: 5000 });
    expect(effectiveInterval(m, "year")).toBe("month");
    expect(unitPrice(m, "year")).toBe(5000);
    expect(planTotal(plan({ interval: "month", price_minor: 1900, per_seat: true }), "year", 3)).toBe(5700);
  });
  it("multiplies by seats only for a seat plan", () => {
    expect(planTotal(plan({ per_seat: true, monthly_price_minor: 500 }), "month", 4)).toBe(2000);
    expect(planTotal(plan({ monthly_price_minor: 500 }), "month", 4)).toBe(500);
  });
  it("finds the best yearly saving", () => {
    expect(bestSaving([plan(), plan({ yearly_saving_percent: 17 }), plan({ yearly_saving_percent: 25 })])).toBe(25);
    expect(bestSaving([plan()])).toBe(0);
  });
});

describe("renewal state", () => {
  const base = { status: "active" as const, ends_at: "2027-01-01T00:00:00Z", auto_renew: true, cancel_at_period_end: false };
  it("reads the state", () => {
    expect(renewalState(base)).toBe("renews");
    expect(renewalState({ ...base, cancel_at_period_end: true })).toBe("ends");
    expect(renewalState({ ...base, auto_renew: false })).toBe("ends");
    expect(renewalState({ ...base, status: "expired" })).toBe("ended");
    expect(renewalState({ ...base, status: "none" })).toBe("none");
  });
  it("gives the owner the right button", () => {
    const sub = { status: "active" as const, live: true, auto_renew: true, cancel_at_period_end: false };
    const o = { isOwner: true, paidPlan: true, byQuote: false };
    expect(renewalAction(sub, o)).toBe("cancel");
    expect(renewalAction({ ...sub, cancel_at_period_end: true }, o)).toBe("resume");
    expect(renewalAction({ ...sub, auto_renew: false }, o)).toBeNull();
    expect(renewalAction(sub, { ...o, isOwner: false })).toBeNull();
    expect(renewalAction(sub, { ...o, byQuote: true })).toBeNull();
    expect(renewalAction(sub, { ...o, paidPlan: false })).toBeNull();
    expect(renewalAction({ ...sub, live: false }, o)).toBeNull();
  });
});

describe("tweenValue", () => {
  it("starts, ends and stays in range", () => {
    expect(tweenValue(100, 200, 0)).toBe(100);
    expect(tweenValue(100, 200, 1)).toBe(200);
    expect(tweenValue(100, 200, 2)).toBe(200);
    expect(tweenValue(200, 100, 0.5)).toBeGreaterThan(100);
    expect(tweenValue(200, 100, 0.5)).toBeLessThan(200);
  });
});

describe("Arabic plan texts", () => {
  it("uses the Arabic name and lines in Arabic and falls back to English when empty", () => {
    const p = plan({ name: "Gold", features: ["One"], name_ar: "ذهبي", features_ar: ["واحد"] });
    expect(planName(p, "ar")).toBe("ذهبي");
    expect(planFeatures(p, "ar")).toEqual(["واحد"]);
    expect(planName(p, "en")).toBe("Gold");
    expect(planFeatures(p, "en")).toEqual(["One"]);
    const bare = plan({ name: "Gold", features: ["One"], name_ar: "", features_ar: [] });
    expect(planName(bare, "ar")).toBe("Gold");
    expect(planFeatures(bare, "ar")).toEqual(["One"]);
  });
});
