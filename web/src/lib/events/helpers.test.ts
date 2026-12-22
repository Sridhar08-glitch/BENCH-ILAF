import { describe, expect, it } from "vitest";
import { attendanceRate, barHeights, boothLink, checkedInCount, fillDays, filterDirectory, kioskCodeReady, KIOSK_RESET_MS, localDay, cleanCode, filterRegistrations, thankRecipients, EMPTY_FORM, eventUrl, formOf, formProblem, fromLocalInput, inputOf, sortEvents, spotsOf, toLocalInput, upcomingCount } from "./helpers";
import type { OwnerEvent, Registration } from "./types";

const ev = (id: string, starts_at: string, upcoming: boolean, over: Partial<OwnerEvent> = {}): OwnerEvent => ({
  id, workspace_id: "w", title: id, description: "", starts_at, ends_at: null, timezone: "Asia/Qatar", location: "", city: "", country: "", capacity: null, spots_left: null,
  public: true, registration_count: 0, upcoming, created_at: starts_at, checked_in_count: 0, follow_up_sent_at: null, follow_up_count: 0, directory_enabled: false, reminders_enabled: true, session_count: 0, ...over,
});

describe("event helpers", () => {
  it("builds the public address", () => {
    expect(eventUrl("https://bench.qa/", "abc")).toBe("https://bench.qa/e/abc");
  });

  it("turns a time into a form value and back", () => {
    const iso = "2026-12-30T18:00:00.000Z";
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe("");
    expect(fromLocalInput("")).toBeNull();
    expect(fromLocalInput("nonsense")).toBeNull();
  });

  it("checks the form in order", () => {
    const ok = { ...EMPTY_FORM, title: "Launch", starts: "2026-12-30T18:00" };
    expect(formProblem(EMPTY_FORM)).toBe("title");
    expect(formProblem({ ...ok, starts: "" })).toBe("starts");
    expect(formProblem({ ...ok, ends: "2026-12-30T17:00" })).toBe("ends");
    expect(formProblem({ ...ok, ends: "2026-12-30T19:00" })).toBeNull();
    expect(formProblem({ ...ok, country: "Qatar" })).toBe("country");
    expect(formProblem({ ...ok, country: "qa" })).toBeNull();
    expect(formProblem({ ...ok, capacity: "0" })).toBe("capacity");
    expect(formProblem({ ...ok, capacity: "ten" })).toBe("capacity");
    expect(formProblem({ ...ok, capacity: "50" })).toBeNull();
  });

  it("makes the API body: trimmed, upper-case country, empty end and capacity as null", () => {
    const body = inputOf({ ...EMPTY_FORM, title: "  Launch ", starts: "2026-12-30T18:00", country: "qa", capacity: " 40 " });
    expect(body).toMatchObject({ title: "Launch", country: "QA", ends_at: null, capacity: 40, public: true });
    expect(body.starts_at).toMatch(/^2026-12-/);
    expect(inputOf({ ...EMPTY_FORM, title: "x", starts: "2026-12-30T18:00" }).capacity).toBeNull();
  });

  it("fills the form from an event", () => {
    const f = formOf(ev("a", "2026-12-30T18:00:00.000Z", true, { capacity: 20, country: "QA" }));
    expect(f.capacity).toBe("20");
    expect(f.country).toBe("QA");
    expect(formOf(null)).toEqual(EMPTY_FORM);
  });

  it("puts upcoming events soonest first and past ones newest first", () => {
    const list = [ev("p1", "2026-01-01T10:00:00Z", false), ev("u2", "2027-02-01T10:00:00Z", true), ev("p2", "2026-03-01T10:00:00Z", false), ev("u1", "2027-01-01T10:00:00Z", true)];
    expect(sortEvents(list, "upcoming").map((e) => e.id)).toEqual(["u1", "u2"]);
    expect(sortEvents(list, "past").map((e) => e.id)).toEqual(["p2", "p1"]);
    expect(sortEvents(list, "all").map((e) => e.id)).toEqual(["u1", "u2", "p2", "p1"]);
    expect(upcomingCount(list)).toBe(2);
  });

  it("tells open, some left and full", () => {
    expect(spotsOf({ capacity: null, spots_left: null })).toEqual({ kind: "open" });
    expect(spotsOf({ capacity: 10, spots_left: 4 })).toEqual({ kind: "left", n: 4 });
    expect(spotsOf({ capacity: 10, spots_left: 0 })).toEqual({ kind: "full" });
  });
});

const reg = (name: string, over: Partial<Registration> = {}): Registration => ({
  id: name, event_id: "e", name, email: `${name.toLowerCase()}@x.test`, phone: "", company: "", note: "", consented: true, consented_at: null,
  lead_id: null, created_at: "2026-01-01T00:00:00Z", checkin_code: "ABCD2345", checked_in_at: null, directory_opt_in: false, ...over,
});

describe("check-in helpers", () => {
  const rows = [reg("Amal", { company: "Doha Labs", checkin_code: "KKKK2222" }), reg("Omar", { checked_in_at: "2026-01-02T10:00:00Z" })];
  it("searches name, e-mail, company and code", () => {
    expect(filterRegistrations(rows, "").length).toBe(2);
    expect(filterRegistrations(rows, " amal ").map((r) => r.name)).toEqual(["Amal"]);
    expect(filterRegistrations(rows, "doha").map((r) => r.name)).toEqual(["Amal"]);
    expect(filterRegistrations(rows, "omar@").map((r) => r.name)).toEqual(["Omar"]);
    expect(filterRegistrations(rows, "kkkk").map((r) => r.name)).toEqual(["Amal"]);
    expect(filterRegistrations(rows, "nobody")).toEqual([]);
  });
  it("counts who is in", () => {
    expect(checkedInCount(rows)).toBe(1);
    expect(thankRecipients(rows, false)).toBe(2);
    expect(thankRecipients(rows, true)).toBe(1);
  });
  it("cleans a typed or pasted code", () => {
    expect(cleanCode(" ab-cd 2345 ")).toBe("ABCD2345");
    expect(cleanCode("")).toBe("");
  });
});

describe("organiser, booth, kiosk and directory helpers", () => {
  it("fills the empty days of the chart", () => {
    const days = fillDays([{ date: "2026-12-29", count: 2 }, { date: "2027-01-01", count: 1 }]);
    expect(days.map((d) => d.date)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(days.map((d) => d.count)).toEqual([2, 0, 0, 1]);
    expect(fillDays([])).toEqual([]);
    expect(fillDays([{ date: "2026-12-01", count: 1 }, { date: "2026-12-31", count: 1 }], 5)).toHaveLength(5);
  });

  it("keeps a calendar day the same day", () => {
    const d = localDay("2026-12-31");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 31]);
  });

  it("scales the bars", () => {
    expect(barHeights([{ count: 10 }, { count: 5 }, { count: 0 }, { count: 1 }])).toEqual([100, 50, 0, 10]);
    expect(barHeights([{ count: 100 }, { count: 1 }])[1]).toBe(4);
    expect(barHeights([{ count: 0 }])).toEqual([0]);
    expect(barHeights([])).toEqual([]);
  });

  it("computes the attendance rate", () => {
    expect(attendanceRate(1, 3)).toBe(33);
    expect(attendanceRate(0, 0)).toBe(0);
    expect(attendanceRate(9, 3)).toBe(100);
  });

  it("picks the address of the booth sign", () => {
    const cards = [{ id: "c1", public_url: "https://bench.qa/c/one" }, { id: "c2", public_url: "https://bench.qa/c/two?x=1" }];
    expect(boothLink({ target: "event", cardId: "" }, "https://bench.qa/", "e1", cards)).toBe("https://bench.qa/e/e1");
    expect(boothLink({ target: "card", cardId: "c1" }, "https://bench.qa", "e1", cards)).toBe("https://bench.qa/c/one?s=qr");
    expect(boothLink({ target: "card", cardId: "c2" }, "https://bench.qa", "e1", cards)).toBe("https://bench.qa/c/two?x=1&s=qr");
    expect(boothLink({ target: "card", cardId: "zzz" }, "https://bench.qa", "e1", cards)).toBe("https://bench.qa/c/one?s=qr");
    expect(boothLink({ target: "card", cardId: "c1" }, "https://bench.qa", "e1", [])).toBe("https://bench.qa/e/e1");
  });

  it("knows when the kiosk code box has something", () => {
    expect(kioskCodeReady(" - ")).toBe(false);
    expect(kioskCodeReady("ab 12")).toBe(true);
    expect(KIOSK_RESET_MS).toBe(4000);
  });

  it("filters the directory by name or company", () => {
    const rows = [{ name: "Ann", company: "Acme" }, { name: "Ben", company: "Zed" }];
    expect(filterDirectory(rows, "")).toHaveLength(2);
    expect(filterDirectory(rows, " ZE ")).toEqual([rows[1]]);
    expect(filterDirectory(rows, "ann")).toEqual([rows[0]]);
  });

  it("sends the directory switch with the event", () => {
    expect(inputOf({ ...EMPTY_FORM, title: "x", starts: "2026-12-30T18:00", directory: true }).directory_enabled).toBe(true);
    expect(formOf(ev("a", "2026-12-30T18:00:00.000Z", true, { directory_enabled: true })).directory).toBe(true);
  });
});
