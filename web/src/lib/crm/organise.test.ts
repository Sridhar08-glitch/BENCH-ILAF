import { describe, expect, it } from "vitest";
import { NO_FILTERS, dateInputValue, filterCount, followUpState, leadQuery, whatsappUrl } from "./leads";

describe("whatsappUrl", () => {
  it("keeps the digits of an international number", () => {
    expect(whatsappUrl("+974 5555 1234")).toBe("https://wa.me/97455551234");
    expect(whatsappUrl("00974 5555 1234")).toBe("https://wa.me/97455551234");
  });
  it("gives nothing for a number too short or too long to be one", () => {
    expect(whatsappUrl("1234")).toBeNull();
    expect(whatsappUrl("")).toBeNull();
    expect(whatsappUrl("1".repeat(20))).toBeNull();
  });
});

describe("follow-up dates", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  it("says where a date stands", () => {
    expect(followUpState(null, now)).toBe("none");
    expect(followUpState("2026-12-21T09:00:00Z", now)).toBe("overdue");
    expect(followUpState("2026-12-22T09:00:00Z", now)).toBe("today");
    expect(followUpState("2026-12-27T09:00:00Z", now)).toBe("later");
  });
  it("makes the value for a date input", () => {
    expect(dateInputValue("2026-12-27T09:00:00Z")).toBe("2026-12-27");
    expect(dateInputValue(null)).toBe("");
  });
});

describe("filters for the new fields", () => {
  it("passes the category and the follow-up filter to the list and counts them as filters", () => {
    const f = { ...NO_FILTERS, category: "Potential client", follow_up: "overdue" as const };
    const q = leadQuery(f, "all", 0, 50);
    expect(q.category).toBe("Potential client");
    expect(q.follow_up).toBe("overdue");
    expect(filterCount(f)).toBe(2);
  });
  it("leaves them out when empty", () => {
    const q = leadQuery(NO_FILTERS, "all", 0, 50);
    expect(q.category).toBeUndefined();
    expect(q.follow_up).toBeUndefined();
  });
});
