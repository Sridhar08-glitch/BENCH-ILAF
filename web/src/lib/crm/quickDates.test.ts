import { describe, expect, it } from "vitest";
import { dayString, isPastOrToday, quickDate, quickKeyOf } from "./quickDates";

const now = new Date(2026, 11, 22, 10, 0, 0); // 22 Dec 2026, local time

describe("the one-tap follow-up dates", () => {
  it("counts from today", () => {
    expect(quickDate("tomorrow", now)).toBe("2026-12-23");
    expect(quickDate("week", now)).toBe("2026-12-29");
    expect(quickDate("two_weeks", now)).toBe("2027-01-05");
  });
  it("knows a date that is one of them", () => {
    expect(quickKeyOf("2026-12-29", now)).toBe("week");
    expect(quickKeyOf("2026-12-23", now)).toBe("tomorrow");
  });
  it("says nothing for another day or an empty one", () => {
    expect(quickKeyOf("2026-12-30", now)).toBe("");
    expect(quickKeyOf("", now)).toBe("");
  });
  it("tells a past day from a future one", () => {
    expect(isPastOrToday("2026-12-22", now)).toBe(true);
    expect(isPastOrToday("2026-12-21", now)).toBe(true);
    expect(isPastOrToday("2026-12-23", now)).toBe(false);
    expect(isPastOrToday("", now)).toBe(false);
  });
  it("writes a day with two digits for month and day", () => {
    expect(dayString(new Date(2027, 0, 5))).toBe("2027-01-05");
  });
});
