import { describe, expect, it } from "vitest";
import { averageText, barPercent, draftOf, draftProblem, filledStars, ratableProducts, reviewBody } from "./reviews";

describe("review helpers", () => {
  it("rounds the stars to fill and keeps them in range", () => {
    expect(filledStars(4.6)).toBe(5);
    expect(filledStars(4.4)).toBe(4);
    expect(filledStars(-2)).toBe(0);
    expect(filledStars(9)).toBe(5);
    expect(filledStars(Number.NaN)).toBe(0);
  });
  it("writes an average with one decimal and nothing when nobody rated", () => {
    expect(averageText({ average: 4.55, count: 3 })).toBe("4.6");
    expect(averageText({ average: 5, count: 1 })).toBe("5.0");
    expect(averageText({ average: 0, count: 0 })).toBe("");
    expect(averageText(null)).toBe("");
  });
  it("gives each star its share of the bars", () => {
    const d = { "1": 0, "2": 0, "3": 1, "4": 1, "5": 2 };
    expect(barPercent(d, 5)).toBe(50);
    expect(barPercent(d, 3)).toBe(25);
    expect(barPercent(d, 1)).toBe(0);
    expect(barPercent({ "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }, 5)).toBe(0);
  });
  it("builds the request without unchosen product stars", () => {
    const body = reviewBody({ rating: 4, title: " Good ", text: " Nice ", products: { a: 5, b: 0 } }, "5555", 123, "");
    expect(body).toEqual({ phone: "5555", rating: 4, title: "Good", text: "Nice", product_ratings: { a: 5 }, opened_at: 123, website_url: "" });
  });
  it("starts from the earlier review, or empty", () => {
    expect(draftOf(null)).toEqual({ rating: 0, title: "", text: "", products: {} });
    const d = draftOf({ rating: 3, title: "t", text: "x", product_ratings: { a: 2 }, owner_reply: "", can_edit: true, created_at: "" });
    expect(d).toEqual({ rating: 3, title: "t", text: "x", products: { a: 2 } });
  });
  it("checks a draft", () => {
    expect(draftProblem({ rating: 0, title: "", text: "", products: {} })).toBe("rvNeedRating");
    expect(draftProblem({ rating: 5, title: "", text: "x".repeat(601), products: {} })).toBe("rvTooLong");
    expect(draftProblem({ rating: 5, title: "", text: "fine", products: {} })).toBeNull();
  });
  it("lists each product once", () => {
    expect(ratableProducts([{ product_id: "a", title: "A" }, { product_id: "a", title: "A" }, { product_id: "b", title: "B" }, { product_id: "", title: "x" }])).toEqual([
      { product_id: "a", title: "A" }, { product_id: "b", title: "B" },
    ]);
  });
});
