import { describe, expect, it } from "vitest";
import { busiestCell, busiestDay, heatLevel, heatMax, heatTotal, hourDate, normalizeHeatmap, weekdayDate } from "./heatmap";

describe("heatmap helpers", () => {
  it("makes a 7x24 grid of zeros from nothing or rubbish", () => {
    for (const raw of [undefined, null, "x", [], [[1]], [["a", -3, NaN]]]) {
      const g = normalizeHeatmap(raw);
      expect(g).toHaveLength(7);
      expect(g.every((r) => r.length === 24)).toBe(true);
    }
    expect(heatTotal(normalizeHeatmap(undefined))).toBe(0);
    expect(normalizeHeatmap([[1.6, -2]])[0].slice(0, 3)).toEqual([2, 0, 0]);
  });
  it("shades from 0 to 4", () => {
    expect(heatLevel(0, 10)).toBe(0);
    expect(heatLevel(5, 0)).toBe(0);
    expect(heatLevel(1, 1000)).toBe(1);
    expect(heatLevel(10, 10)).toBe(4);
    expect(heatLevel(5, 10)).toBe(2);
  });
  it("finds the busiest cell and day", () => {
    const g = normalizeHeatmap([]);
    expect(busiestCell(g)).toBeNull();
    expect(busiestDay(g)).toBeNull();
    g[2][14] = 9;
    g[4][10] = 9;
    g[4][11] = 5;
    expect(busiestCell(g)).toEqual({ day: 2, hour: 14, count: 9 });
    expect(busiestDay(g)).toBe(4);
    expect(heatMax(g)).toBe(9);
  });
  it("gives a Monday first date", () => {
    expect(weekdayDate(0).getUTCDay()).toBe(1);
    expect(weekdayDate(6).getUTCDay()).toBe(0);
    expect(hourDate(15).getUTCHours()).toBe(15);
  });
});
