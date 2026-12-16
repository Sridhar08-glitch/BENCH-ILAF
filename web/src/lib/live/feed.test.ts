import { describe, expect, it } from "vitest";
import { flagOf, mergeLive, newIds, sinceOf, type LiveEvent } from "./feed";

const ev = (id: number, at: string): LiveEvent => ({ id, card_id: "c", card_name: "A", type: "view", at });

describe("live feed helpers", () => {
  it("merges newest first without doubles and trims", () => {
    const old = [ev(2, "2026-01-01T10:00:02Z"), ev(1, "2026-01-01T10:00:01Z")];
    const fresh = [ev(3, "2026-01-01T10:00:03Z"), ev(2, "2026-01-01T10:00:02Z")];
    const m = mergeLive(old, fresh);
    expect(m.map((e) => e.id)).toEqual([3, 2, 1]);
    expect([...newIds(old, m)]).toEqual(["3"]);
    expect(mergeLive(old, fresh, 2)).toHaveLength(2);
  });
  it("gives the time of the newest row", () => {
    expect(sinceOf([])).toBeNull();
    expect(sinceOf([ev(1, "2026-01-01T10:00:01Z"), ev(2, "2026-01-01T10:00:09Z")])).toBe("2026-01-01T10:00:09Z");
  });
  it("makes flags", () => {
    expect(flagOf("qa")).toBe("\u{1F1F6}\u{1F1E6}");
    expect(flagOf("unknown")).toBe("");
    expect(flagOf(undefined)).toBe("");
  });
});
