import { describe, expect, it } from "vitest";
import { collageCards, contactChips, dayPart, initialsOf, sparkShape } from "./kpi";

describe("sparkShape", () => {
  it("gives no shape for fewer than two points", () => {
    expect(sparkShape([])).toEqual({ line: "", area: "", last: null });
    expect(sparkShape([4]).line).toBe("");
  });

  it("puts the highest value at the top and the lowest at the bottom, inside the padding", () => {
    const s = sparkShape([0, 10], 100, 32, 3);
    expect(s.line).toBe("M0.0 29.0 L100.0 3.0");
    expect(s.last).toEqual({ x: 100, y: 3 });
  });

  it("draws a flat series in the middle", () => {
    expect(sparkShape([5, 5, 5], 100, 30).line).toBe("M0.0 15.0 L50.0 15.0 L100.0 15.0");
  });

  it("closes the area down to the bottom edge", () => {
    const s = sparkShape([1, 2, 3], 100, 30, 3);
    expect(s.area.startsWith(s.line)).toBe(true);
    expect(s.area.endsWith("L0.0 30Z")).toBe(true);
  });

  it("runs from right to left in a right-to-left language", () => {
    const s = sparkShape([0, 10], 100, 32, 3, true);
    expect(s.line.startsWith("M100.0 29.0")).toBe(true);
    expect(s.last).toEqual({ x: 0, y: 3 });
  });
});

describe("dayPart", () => {
  it("splits the day into morning, afternoon and evening", () => {
    expect(dayPart(5)).toBe("morning");
    expect(dayPart(11)).toBe("morning");
    expect(dayPart(12)).toBe("afternoon");
    expect(dayPart(17)).toBe("afternoon");
    expect(dayPart(18)).toBe("evening");
    expect(dayPart(23)).toBe("evening");
    expect(dayPart(2)).toBe("evening");
  });
});

describe("collageCards", () => {
  const card = (id: string, cover: string | null, photo: string | null) => ({ id, name: `Card ${id}`, cover_url: cover, photo_url: photo });

  it("takes cards with a picture first and at most three", () => {
    const out = collageCards([card("a", null, null), card("b", "/b.jpg", null), card("c", null, "/c.jpg"), card("d", "/d.jpg", null), card("e", null, null)]);
    expect(out.map((c) => c.id)).toEqual(["b", "c", "d"]);
    expect(out.map((c) => c.tint)).toEqual([0, 1, 2]);
  });

  it("fills up with cards that have no picture, so there is always art to draw", () => {
    const out = collageCards([card("a", null, null), card("b", "/b.jpg", null)]);
    expect(out.map((c) => c.id)).toEqual(["b", "a"]);
    expect(out[1].cover).toBeNull();
    expect(out[1].photo).toBeNull();
  });

  it("returns nothing when there are no cards", () => {
    expect(collageCards([])).toEqual([]);
  });
});

describe("initialsOf", () => {
  it("takes the first letter of the first two words", () => {
    expect(initialsOf("Noura Al-Kuwari Hassan")).toBe("NA");
    expect(initialsOf("sara")).toBe("S");
    expect(initialsOf("  ")).toBe("?");
    expect(initialsOf("نورة الكواري")).toBe("نا");
  });
});

describe("contactChips", () => {
  const lead = (id: string, name: string, at: string, company = "") => ({ id, name, company, created_at: at });
  it("lists the newest contacts first, skips nameless ones and caps the list", () => {
    const out = contactChips([lead("1", "Old One", "2026-01-01T10:00:00Z"), lead("2", " ", "2026-03-01T10:00:00Z"), lead("3", "New Two", "2026-02-01T10:00:00Z", " Acme ")], 5);
    expect(out.map((c) => c.id)).toEqual(["3", "1"]);
    expect(out[0]).toEqual({ id: "3", name: "New Two", initials: "NT", source: "Acme" });
    expect(contactChips([lead("1", "A B", "2026-01-01T10:00:00Z"), lead("2", "C D", "2026-01-02T10:00:00Z")], 1)).toHaveLength(1);
  });
});
