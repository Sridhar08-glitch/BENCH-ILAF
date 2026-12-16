import { describe, expect, it } from "vitest";
import type { BookingRow } from "../api-commerce";
import { bookingDays, clockOf, countByDay, dayKey, donutArcs, funnel, groupByDay, groupByKeys, initialsOf, monthGrid, orderStep, seriesPoints, smoothPath, stepStates } from "./view";

const b = (id: string, at: string): BookingRow => ({ id, card_id: null, card_name: "", start_at: at, end_at: at, local_start: at, timezone: "UTC", name: id, email: "", phone: "", note: "", status: "requested", consented_at: null, created_at: at });

describe("days", () => {
  it("reads the day and the clock out of a timestamp", () => {
    expect(dayKey("2026-12-15T10:30:00+03:00")).toBe("2026-12-15");
    expect(dayKey("nonsense")).toBe("");
    expect(clockOf("2026-12-15T10:30:00")).toBe("10:30");
    expect(clockOf("2026-12-15 09:05")).toBe("09:05");
    expect(clockOf("2026-12-15")).toBe("");
  });
  it("groups rows by day ascending and by time inside a day", () => {
    const g = bookingDays([b("c", "2026-12-16T09:00"), b("b", "2026-12-15T14:00"), b("a", "2026-12-15T09:30")]);
    expect(g.map((x) => x.day)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(g[0].rows.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("drops rows with no day", () => {
    expect(groupByDay([{ w: "" }, { w: "2026-01-02" }], (r) => r.w)).toHaveLength(1);
  });
  it("counts rows per day", () => {
    expect(countByDay([b("a", "2026-12-15T09:00"), b("b", "2026-12-15T10:00"), b("c", "2026-12-17T10:00")], (x) => x.local_start)).toEqual({ "2026-12-15": 2, "2026-12-17": 1 });
  });
});

describe("month grid", () => {
  it("puts the 1st under its weekday and pads to whole weeks", () => {
    const sun = monthGrid(2026, 11, 0); // December 2026 starts on a Tuesday
    expect(sun.findIndex((c) => c.date === "2026-12-01")).toBe(2);
    expect(sun.length % 7).toBe(0);
    expect(sun.filter((c) => c.date).length).toBe(31);
    const mon = monthGrid(2026, 11, 1);
    expect(mon.findIndex((c) => c.date === "2026-12-01")).toBe(1);
    const sat = monthGrid(2026, 11, 6);
    expect(sat.findIndex((c) => c.date === "2026-12-01")).toBe(3);
  });
  it("handles a month that starts on the first column", () => {
    const g = monthGrid(2026, 1, 0); // February 2026 starts on a Sunday and has 28 days
    expect(g[0].date).toBe("2026-02-01");
    expect(g.length).toBe(28);
  });
});

describe("order steps", () => {
  it("gives the position and the states on the happy path", () => {
    expect(orderStep("new")).toBe(0);
    expect(orderStep("delivered")).toBe(3);
    expect(orderStep("cancelled")).toBe(-1);
    expect(stepStates("ready")).toEqual(["done", "done", "now", "todo"]);
    expect(stepStates("cancelled")).toEqual(["off", "off", "off", "off"]);
  });
});

describe("grouping", () => {
  it("keeps the order of the keys and adds unknown keys at the end", () => {
    const g = groupByKeys([{ s: "a" }, { s: "c" }, { s: "a" }], ["a", "b"], (r) => r.s);
    expect(Object.keys(g)).toEqual(["a", "b", "c"]);
    expect(g.a).toHaveLength(2);
    expect(g.b).toEqual([]);
  });
  it("makes initials", () => {
    expect(initialsOf("Noura Al-Kuwari")).toBe("NA");
    expect(initialsOf("  sara  ")).toBe("S");
    expect(initialsOf("")).toBe("");
  });
});

describe("chart geometry", () => {
  it("spreads points evenly and flips y", () => {
    const p = seriesPoints([0, 5, 10], 100, 50, 10);
    expect(p.map((x) => x.x)).toEqual([0, 50, 100]);
    expect(p.map((x) => x.y)).toEqual([50, 25, 0]);
  });
  it("centres a single point and survives a zero top", () => {
    expect(seriesPoints([3], 100, 50, 0)[0].x).toBe(50);
  });
  it("draws a smooth path with one curve per gap", () => {
    const d = smoothPath(seriesPoints([1, 4, 2, 6], 90, 40, 6));
    expect(d.startsWith("M0.0")).toBe(true);
    expect((d.match(/C/g) ?? []).length).toBe(3);
    expect(smoothPath([])).toBe("");
  });
  it("splits a donut by value", () => {
    const arcs = donutArcs([1, 1, 2], 50);
    const circ = 2 * Math.PI * 50;
    expect(arcs[0].len).toBeCloseTo(circ / 4, 5);
    expect(arcs[2].len).toBeCloseTo(circ / 2, 5);
    expect(arcs[1].offset).toBeCloseTo(-circ / 4, 5);
    expect(donutArcs([0, 0], 10).every((a) => a.len === 0)).toBe(true);
  });
  it("builds a funnel", () => {
    const f = funnel([{ key: "views", value: 200 }, { key: "saves", value: 50 }, { key: "leads", value: 10 }]);
    expect(f.map((x) => x.pct)).toEqual([100, 25, 5]);
    expect(f[2].ofPrev).toBe(20);
    expect(funnel([{ key: "a", value: 0 }, { key: "b", value: 0 }]).map((x) => x.pct)).toEqual([0, 0]);
  });
});
