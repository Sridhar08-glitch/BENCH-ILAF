import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/types";
import { sellablePlans } from "./pricing";

const plan = (over: Partial<Plan> & { legacy?: boolean; per_card?: boolean }): Plan & { legacy?: boolean; per_card?: boolean } => ({
  code: "x", name: "X", kind: "personal", interval: "month", price_minor: 1900, currency: "QAR", max_cards: 1, per_seat: false, min_seats: 1, features: [], purchasable: true, ...over,
});

describe("sellablePlans", () => {
  it("keeps paid, purchasable plans", () => {
    expect(sellablePlans([plan({ code: "starter" }), plan({ code: "growth", price_minor: 10000 })]).map((p) => p.code)).toEqual(["starter", "growth"]);
  });
  it("drops free, quote-only, retired, per-card and not purchasable plans", () => {
    const all = [plan({ code: "free", price_minor: 0 }), plan({ code: "enterprise", by_quote: true }), plan({ code: "business", legacy: true }), plan({ code: "card", per_card: true }), plan({ code: "off", purchasable: false })];
    expect(sellablePlans(all)).toEqual([]);
  });
});
