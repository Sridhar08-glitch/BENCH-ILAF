import { describe, expect, it } from "vitest";
import { eventDateOptions, fromZonedInput, toZonedInput, zoneOf } from "./time";

describe("event time zones", () => {
  it("falls back to Qatar for a missing or unknown zone", () => {
    expect(zoneOf(undefined)).toBe("Asia/Qatar");
    expect(zoneOf("Mars/Base")).toBe("Asia/Qatar");
    expect(zoneOf("Europe/London")).toBe("Europe/London");
  });

  it("reads and writes the form value in the event's zone", () => {
    expect(toZonedInput("2026-12-30T15:00:00.000Z", "Asia/Qatar")).toBe("2026-12-30T18:00");
    expect(fromZonedInput("2026-12-30T18:00", "Asia/Qatar")).toBe("2026-12-30T15:00:00.000Z");
    expect(fromZonedInput("2026-07-01T12:00", "Europe/London")).toBe("2026-07-01T11:00:00.000Z"); // summer time
    expect(fromZonedInput("2026-12-30T12:00", "UTC")).toBe("2026-12-30T12:00:00.000Z");
    expect(fromZonedInput("", "UTC")).toBeNull();
    expect(toZonedInput(null, "UTC")).toBe("");
  });

  it("formats the time in that zone with its name", () => {
    const text = new Intl.DateTimeFormat("en", eventDateOptions("Asia/Qatar")).format(new Date("2026-12-30T22:30:00Z"));
    expect(text).toContain("31"); // already the next day in Doha
    expect(text).toContain("1:30");
    expect(new Intl.DateTimeFormat("en", eventDateOptions("Asia/Qatar", false)).format(new Date("2026-12-30T22:30:00Z"))).not.toContain(":");
  });
});
