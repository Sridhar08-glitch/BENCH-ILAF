import { describe, expect, it } from "vitest";
import type { Card } from "@/lib/types";
import { cardTotals, coverTone, filterCards, initialsOf } from "./logic";

const card = (over: Partial<Card> & { id: string }): Card =>
  ({ name: "", title: "", company: "", status: "draft", stats: { views: 0, saves: 0, leads: 0, scans: 0 }, ...over }) as unknown as Card;

describe("cards gallery logic", () => {
  const list = [
    card({ id: "a", name: "Sara Al Thani", title: "Head of Sales", status: "published", stats: { views: 321, saves: 12, leads: 4, scans: 0 } }),
    card({ id: "b", name: "Jasir Vadakkedath", company: "Gulf Studio", label: "Work", status: "draft", stats: { views: 389, saves: 12, leads: null, scans: 0 } }),
    card({ id: "c", name: "Omar Ali", status: "suspended" }),
  ];

  it("adds up the live cards, views, saves and contacts (a card without contact counts adds none)", () => {
    expect(cardTotals(list)).toEqual({ live: 1, views: 710, saves: 24, contacts: 4 });
    expect(cardTotals([])).toEqual({ live: 0, views: 0, saves: 0, contacts: 0 });
  });

  it("searches name, job, company and the private label without caring about case", () => {
    expect(filterCards(list, "sara", "all").map((c) => c.id)).toEqual(["a"]);
    expect(filterCards(list, "HEAD OF", "all").map((c) => c.id)).toEqual(["a"]);
    expect(filterCards(list, "gulf", "all").map((c) => c.id)).toEqual(["b"]);
    expect(filterCards(list, "work", "all").map((c) => c.id)).toEqual(["b"]);
    expect(filterCards(list, "  ", "all")).toHaveLength(3);
  });

  it("filters by status and combines with the search", () => {
    expect(filterCards(list, "", "published").map((c) => c.id)).toEqual(["a"]);
    expect(filterCards(list, "", "draft").map((c) => c.id)).toEqual(["b"]);
    expect(filterCards(list, "jasir", "published")).toEqual([]);
  });

  it("gives a card without a cover the same gradient every time, one of three", () => {
    for (const id of ["a", "b", "cb257a63-c2ec-4bf5-9b32-23bb7d186fbf", ""]) {
      expect(coverTone(id)).toBe(coverTone(id));
      expect([0, 1, 2]).toContain(coverTone(id));
    }
    const seen = new Set(Array.from({ length: 30 }, (_, i) => coverTone(`card-${i}`)));
    expect(seen.size).toBe(3);
  });

  it("makes initials from the first two words, in any script, or a question mark", () => {
    expect(initialsOf("Sara Al Thani")).toBe("SA");
    expect(initialsOf("  omar  ")).toBe("O");
    expect(initialsOf("نورة الكواري")).toBe("نا");
    expect(initialsOf("")).toBe("?");
  });
});
