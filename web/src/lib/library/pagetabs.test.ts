import { describe, expect, it } from "vitest";
import { nextTabIndex, pillShown, tabForScroll } from "./pagetabs";

describe("pill tabs", () => {
  it("is hidden when there is no extra section", () => {
    expect(pillShown(0)).toBe(false);
    expect(pillShown(1)).toBe(true);
  });

  it("moves with the arrow keys, Home and End", () => {
    expect(nextTabIndex("ArrowRight", 0, 2)).toBe(1);
    expect(nextTabIndex("ArrowRight", 1, 2)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 2)).toBe(1);
    expect(nextTabIndex("ArrowLeft", 1, 2)).toBe(0);
    expect(nextTabIndex("Home", 1, 2)).toBe(0);
    expect(nextTabIndex("End", 0, 2)).toBe(1);
    expect(nextTabIndex("a", 0, 2)).toBeNull();
    expect(nextTabIndex("Home", 0, 0)).toBeNull();
  });

  it("turns the arrows round in a right-to-left page", () => {
    expect(nextTabIndex("ArrowRight", 1, 2, true)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 2, true)).toBe(1);
  });

  const view = { viewTop: 0, viewHeight: 800, atEnd: false };
  it("selects the links while the sections are still low on the screen", () => {
    expect(tabForScroll({ ...view, sectionsTop: 1200, sectionsBottom: 1800 })).toBe(0);
    expect(tabForScroll({ ...view, sectionsTop: 441, sectionsBottom: 900 })).toBe(0);
  });
  it("selects the sections once they come up the screen or are passed", () => {
    expect(tabForScroll({ ...view, sectionsTop: 440, sectionsBottom: 900 })).toBe(1);
    expect(tabForScroll({ ...view, sectionsTop: -300, sectionsBottom: 500 })).toBe(1);
    expect(tabForScroll({ ...view, sectionsTop: -900, sectionsBottom: -100 })).toBe(1);
  });
  it("selects the sections at the end of the page when they are in view", () => {
    expect(tabForScroll({ ...view, atEnd: true, sectionsTop: 600, sectionsBottom: 700 })).toBe(1);
    expect(tabForScroll({ ...view, atEnd: true, sectionsTop: 900, sectionsBottom: 1000 })).toBe(0);
  });
  it("works inside a scrolling preview that does not start at the top of the window", () => {
    expect(tabForScroll({ viewTop: 100, viewHeight: 600, atEnd: false, sectionsTop: 700, sectionsBottom: 900 })).toBe(0);
    expect(tabForScroll({ viewTop: 100, viewHeight: 600, atEnd: false, sectionsTop: 420, sectionsBottom: 900 })).toBe(1);
  });
});
