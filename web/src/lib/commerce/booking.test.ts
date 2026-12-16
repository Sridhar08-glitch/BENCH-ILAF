import { describe, expect, it } from "vitest";
import { addDays, dayLabel, minutes, openDays, replaceWindow, slotLabel, todayIn, weeklyProblem, windowsOf, withWindow, withoutWindow } from "./booking";

describe("opening windows", () => {
  it("reads clock times", () => {
    expect(minutes("09:30")).toBe(570);
    expect(minutes("9:05")).toBe(545);
    expect(minutes("24:00")).toBeNull();
    expect(minutes("nine")).toBeNull();
  });
  it("accepts good windows and finds the first mistake", () => {
    expect(weeklyProblem([{ d: 0, from: "09:00", to: "12:00" }, { d: 0, from: "13:00", to: "17:00" }])).toBeNull();
    expect(weeklyProblem([{ d: 1, from: "12:00", to: "09:00" }])).toEqual({ kind: "order", d: 1 });
    expect(weeklyProblem([{ d: 2, from: "09:00", to: "12:00" }, { d: 2, from: "11:00", to: "14:00" }])).toEqual({ kind: "overlap", d: 2 });
    expect(weeklyProblem([{ d: 3, from: "", to: "12:00" }])).toEqual({ kind: "time", d: 3 });
  });
  it("lets two windows touch without overlapping", () => {
    expect(weeklyProblem([{ d: 0, from: "09:00", to: "12:00" }, { d: 0, from: "12:00", to: "15:00" }])).toBeNull();
  });
  it("adds a window after the day's last one, and removes or edits one", () => {
    let w = withWindow([], 0);
    expect(windowsOf(w, 0)).toEqual([{ d: 0, from: "09:00", to: "11:00" }]);
    w = withWindow(w, 0);
    expect(windowsOf(w, 0)[1]).toEqual({ d: 0, from: "11:00", to: "13:00" });
    w = replaceWindow(w, 0, 1, { to: "18:00" });
    expect(windowsOf(w, 0)[1].to).toBe("18:00");
    w = withoutWindow(w, 0, 0);
    expect(windowsOf(w, 0)).toEqual([{ d: 0, from: "11:00", to: "18:00" }]);
    expect(withoutWindow(w, 0, 9)).toEqual(w);
  });
});

describe("the visitor's calendar", () => {
  it("names today in the card's time zone", () => {
    const t = new Date("2027-01-05T22:30:00Z");
    expect(todayIn("Asia/Qatar", t)).toBe("2027-01-06");
    expect(todayIn("UTC", t)).toBe("2027-01-05");
  });
  it("moves a date by whole days across month ends", () => {
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  });
  it("keeps only the days that have a free time", () => {
    expect(openDays([{ date: "a", slots: [] }, { date: "b", slots: ["09:00"] }]).map((d) => d.date)).toEqual(["b"]);
  });
  it("writes dates and times in the visitor's language", () => {
    expect(dayLabel("2027-01-05", "en")).toContain("5");
    expect(dayLabel("bad", "en")).toBe("bad");
    expect(slotLabel("14:30", "en")).toMatch(/2:30/);
    expect(slotLabel("oops", "en")).toBe("oops");
  });
});

import { clockText, copyDay, minutesNowIn, previewSlots, setDayOpen, weekdayOf } from "./booking";

describe("the live preview of free slots", () => {
  // Monday 5 January 2026, 08:00 in Doha (05:00 UTC).
  const monday = new Date("2026-01-05T05:00:00Z");
  const base = { timezone: "Asia/Qatar", slot_minutes: 30, days_ahead: 30, weekly: [{ d: 0, from: "09:00", to: "11:00" }, { d: 1, from: "10:00", to: "10:45" }] };

  it("counts Monday as 0", () => {
    expect(weekdayOf("2026-01-05")).toBe(0);
    expect(weekdayOf("2026-01-11")).toBe(6);
    expect(clockText(9 * 60 + 5)).toBe("09:05");
    expect(minutesNowIn("Asia/Qatar", monday)).toBe(8 * 60);
  });
  it("starts a slot every slot length and keeps each one inside its window", () => {
    const days = previewSlots(base, monday, 3);
    expect(days[0]).toEqual({ date: "2026-01-05", slots: ["09:00", "09:30", "10:00", "10:30"] });
    expect(days[1].slots).toEqual(["10:00"]);
    expect(days[2].slots).toEqual([]);
  });
  it("drops slots that already started today", () => {
    const later = new Date("2026-01-05T06:20:00Z");
    expect(previewSlots(base, later, 1)[0].slots).toEqual(["09:30", "10:00", "10:30"]);
  });
  it("stops at the booking horizon and skips broken windows", () => {
    expect(previewSlots({ ...base, days_ahead: 1 }, monday, 7)).toHaveLength(1);
    const broken = previewSlots({ ...base, weekly: [{ d: 0, from: "11:00", to: "09:00" }, { d: 0, from: "x", to: "12:00" }] }, monday, 1);
    expect(broken[0].slots).toEqual([]);
  });
  it("uses the card's time zone for what today is", () => {
    // 22:00 UTC on Sunday is already Monday morning in Doha.
    const sunNight = new Date("2026-01-04T22:00:00Z");
    expect(previewSlots(base, sunNight, 1)[0].date).toBe("2026-01-05");
  });
});

describe("copying and closing days", () => {
  const weekly = [{ d: 0, from: "09:00", to: "12:00" }, { d: 0, from: "13:00", to: "17:00" }, { d: 2, from: "08:00", to: "09:00" }];
  it("copies one day onto others and replaces what they had", () => {
    const out = copyDay(weekly, 0, [2, 3, 0]);
    expect(windowsOf(out, 2)).toEqual([{ d: 2, from: "09:00", to: "12:00" }, { d: 2, from: "13:00", to: "17:00" }]);
    expect(windowsOf(out, 3)).toHaveLength(2);
    expect(windowsOf(out, 0)).toHaveLength(2);
    expect(weeklyProblem(out)).toBeNull();
  });
  it("closes and opens a day", () => {
    expect(windowsOf(setDayOpen(weekly, 0, false), 0)).toEqual([]);
    expect(windowsOf(setDayOpen(weekly, 4, true), 4)).toEqual([{ d: 4, from: "09:00", to: "17:00" }]);
  });
});
