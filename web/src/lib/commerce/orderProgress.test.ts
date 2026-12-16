import { describe, expect, it } from "vitest";
import { progressPct } from "./orderProgress";

describe("progressPct", () => {
  it("is 0 at the first step and for an unknown status", () => {
    expect(progressPct(0)).toBe(0);
    expect(progressPct(-1)).toBe(0);
  });
  it("fills in thirds across four steps", () => {
    expect(progressPct(1)).toBe(33);
    expect(progressPct(2)).toBe(67);
    expect(progressPct(3)).toBe(100);
  });
  it("never goes past 100", () => {
    expect(progressPct(9)).toBe(100);
  });
});
