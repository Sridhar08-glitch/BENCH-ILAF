import { describe, expect, it } from "vitest";
import { cleanOptions, dayOf, groupByDay, leadingOption, pollPercents, pollReady, questionsLeft, sessionInputOf, sessionProblem, shownQuestions, topQuestions } from "./agenda";
import type { OwnerQuestion, Session } from "./types";

const session = (id: string, starts_at: string, over: Partial<Session> = {}): Session => ({
  id, event_id: "e", title: id, description: "", speaker: "", room: "", starts_at, ends_at: starts_at, sort_order: 0, ...over,
});

describe("agenda by day", () => {
  it("reads the day in the event zone, not UTC", () => {
    expect(dayOf("2026-12-30T22:30:00Z", "Asia/Qatar")).toBe("2026-12-31"); // 01:30 the next day in Doha
    expect(dayOf("2026-12-30T22:30:00Z", "UTC")).toBe("2026-12-30");
    expect(dayOf("nope", "UTC")).toBe("");
  });

  it("groups sorted sessions by day and breaks ties with the order number", () => {
    const days = groupByDay([
      session("c", "2026-12-31T08:00:00Z"),
      session("b", "2026-12-30T08:00:00Z", { sort_order: 2 }),
      session("a", "2026-12-30T08:00:00Z", { sort_order: 1 }),
      session("late", "2026-12-30T21:30:00Z"), // 00:30 on the 31st in Doha
    ], "Asia/Qatar");
    expect(days.map((d) => d.day)).toEqual(["2026-12-30", "2026-12-31"]);
    expect(days[0].items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(days[1].items.map((i) => i.id)).toEqual(["late", "c"]);
    expect(groupByDay([], "UTC")).toEqual([]);
  });
});

describe("session form", () => {
  const event = { starts_at: "2026-12-30T08:00:00Z", ends_at: "2026-12-30T16:00:00Z", timezone: "UTC" };
  const ok = { title: "Keynote", description: "", speaker: "", room: "", starts: "2026-12-30T09:00", ends: "2026-12-30T10:00", order: "0" };

  it("finds the first problem", () => {
    expect(sessionProblem(ok, event)).toBeNull();
    expect(sessionProblem({ ...ok, title: " " }, event)).toBe("title");
    expect(sessionProblem({ ...ok, starts: "" }, event)).toBe("starts");
    expect(sessionProblem({ ...ok, ends: "2026-12-30T09:00" }, event)).toBe("ends");
    expect(sessionProblem({ ...ok, starts: "2026-12-30T07:00" }, event)).toBe("outside");
    expect(sessionProblem({ ...ok, ends: "2026-12-30T17:00" }, event)).toBe("outside");
    expect(sessionProblem({ ...ok, order: "x" }, event)).toBe("order");
  });

  it("allows a day for an event without an end", () => {
    const open = { ...event, ends_at: null };
    expect(sessionProblem({ ...ok, ends: "2026-12-31T07:00" }, open)).toBeNull();
    expect(sessionProblem({ ...ok, ends: "2026-12-31T09:00" }, open)).toBe("outside");
  });

  it("builds the body in UTC from the event wall clock", () => {
    const body = sessionInputOf({ ...ok, title: " Keynote ", order: "3" }, "Asia/Qatar");
    expect(body.starts_at).toBe("2026-12-30T06:00:00.000Z");
    expect(body.sort_order).toBe(3);
    expect(body.title).toBe("Keynote");
  });
});

describe("poll helpers", () => {
  it("percentages add up to 100", () => {
    expect(pollPercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(pollPercents([0, 0])).toEqual([0, 0]);
    expect(pollPercents([3, 1])).toEqual([75, 25]);
    expect(pollPercents([2, 1, 0]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(pollPercents([])).toEqual([]);
  });

  it("finds the leading option unless nobody voted or there is a tie", () => {
    expect(leadingOption([1, 4, 2])).toBe(1);
    expect(leadingOption([0, 0])).toBe(-1);
    expect(leadingOption([3, 3, 1])).toBe(-1);
  });

  it("needs a question and 2 to 8 different answers", () => {
    expect(cleanOptions([" a ", "", "b"])).toEqual(["a", "b"]);
    expect(pollReady("Q", ["a", "b"])).toBe(true);
    expect(pollReady("Q", ["a", "A"])).toBe(false);
    expect(pollReady("Q", ["a", " "])).toBe(false);
    expect(pollReady(" ", ["a", "b"])).toBe(false);
    expect(pollReady("Q", ["1", "2", "3", "4", "5", "6", "7", "8", "9"])).toBe(false);
  });
});

describe("question helpers", () => {
  const q = (id: string, upvotes: number, status: OwnerQuestion["status"] = "visible", created_at = "2026-12-30T08:00:00Z"): OwnerQuestion => ({ id, text: id, status, upvotes, asker: "x", created_at });

  it("hides hidden questions and sorts by upvotes", () => {
    const rows = [q("a", 1), q("b", 5), q("c", 9, "hidden"), q("d", 5, "answered", "2026-12-30T07:00:00Z")];
    expect(shownQuestions(rows).map((r) => r.id)).toEqual(["d", "b", "a"]);
  });

  it("the big screen shows only open questions, top first", () => {
    const rows = [q("a", 1), q("b", 5), q("c", 9, "hidden"), q("d", 7, "answered")];
    expect(topQuestions(rows, 1).map((r) => r.id)).toEqual(["b"]);
    expect(topQuestions(rows).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("counts the questions a person may still ask", () => {
    const rows = [{ mine: true }, { mine: false }, { mine: true }];
    expect(questionsLeft(rows, 3)).toBe(1);
    expect(questionsLeft(rows, 1)).toBe(0);
  });
});
