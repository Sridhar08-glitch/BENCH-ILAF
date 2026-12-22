import { describe, expect, it } from "vitest";
import { missingSteps } from "./marketplace-mine";

const done = { published_card: true, three_products: true, shop_open: true, plan_store: true, products: 5 };

describe("what is missing before a shop can be listed", () => {
  it("is nothing when everything is done", () => {
    expect(missingSteps(done)).toEqual([]);
  });
  it("lists the plan first, then the card, the products and the open switch", () => {
    expect(missingSteps({ published_card: false, three_products: false, shop_open: false, plan_store: false, products: 0 }))
      .toEqual(["checkPlan", "checkPublished", "checkProducts", "checkOpen"]);
  });
  it("names only what is missing", () => {
    expect(missingSteps({ ...done, three_products: false, products: 2 })).toEqual(["checkProducts"]);
  });
});
