import { describe, expect, it } from "vitest";
import type { ChangeRequest } from "@/lib/types";
import { designAttention, inboxList, waitingTotal, withoutRequest } from "./inbox";

const req = (id: string, at: string, status: ChangeRequest["status"] = "pending"): ChangeRequest => ({
  id, card_id: "c" + id, card_name: "Card " + id, field: "title", old: "a", new: "b", status,
  requested_by: null, decided_by: null, decided_at: null, reason: "", created_at: at,
});

describe("inboxList", () => {
  it("shows the oldest waiting requests first and counts the rest", () => {
    const list = inboxList([req("3", "2026-03-01"), req("1", "2026-01-01"), req("2", "2026-02-01"), req("4", "2026-04-01"), req("5", "2026-05-01")], 3);
    expect(list.shown.map((r) => r.id)).toEqual(["1", "2", "3"]);
    expect(list.more).toBe(2);
  });

  it("ignores requests that are already decided", () => {
    const list = inboxList([req("1", "2026-01-01", "approved"), req("2", "2026-01-02")]);
    expect(list.shown.map((r) => r.id)).toEqual(["2"]);
    expect(list.more).toBe(0);
  });

  it("handles an empty list", () => {
    expect(inboxList([])).toEqual({ shown: [], more: 0 });
  });
});

describe("waitingTotal", () => {
  it("adds the server's pending count and the design requests that need an answer", () => {
    expect(waitingTotal(5, 3, { unread: 1, in_review: 2 })).toBe(8);
  });

  it("falls back to the length of the loaded list", () => {
    expect(waitingTotal(undefined, 3, undefined)).toBe(3);
  });

  it("is zero when nothing waits", () => {
    expect(waitingTotal(0, 0, { unread: 0, in_review: 0 })).toBe(0);
    expect(designAttention(undefined)).toBe(0);
    expect(designAttention({ unread: 2, in_review: 1 })).toBe(3);
  });
});

describe("withoutRequest", () => {
  it("removes the request and lowers the server count", () => {
    const page = { results: [req("1", "2026-01-01"), req("2", "2026-01-02")], pending_count: 7 };
    const next = withoutRequest(page, "1");
    expect(next.results.map((r) => r.id)).toEqual(["2"]);
    expect(next.pending_count).toBe(6);
  });

  it("changes nothing when the request is not in the list, and never goes below zero", () => {
    const page = { results: [req("1", "2026-01-01")], pending_count: 0 };
    expect(withoutRequest(page, "9")).toEqual(page);
    expect(withoutRequest(page, "1").pending_count).toBe(0);
  });

  it("leaves a page without a count without one", () => {
    expect("pending_count" in withoutRequest({ results: [req("1", "2026-01-01")] }, "1")).toBe(false);
  });
});
