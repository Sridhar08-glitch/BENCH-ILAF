import { describe, expect, it } from "vitest";
import { canChangeBilling } from "./access";

describe("canChangeBilling", () => {
  it("is for owners and admins only", () => {
    expect(canChangeBilling("owner")).toBe(true);
    expect(canChangeBilling("admin")).toBe(true);
    expect(canChangeBilling("employee")).toBe(false);
  });
});
