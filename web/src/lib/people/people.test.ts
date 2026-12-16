import { describe, expect, it } from "vitest";
import {
  NO_FILTERS, avatarStack, cardViews, departmentFromParam, filterPeople, parseView, resendResult, resendWait, roleCounts, rosterByDepartment, splitResend,
} from "./people";
import { pruneSelection, selectAll, toggleId } from "../ops/bulk";
import type { Card, Department, Member } from "../types";

const NOW = Date.parse("2026-01-01T12:00:00Z");

function member(over: Partial<Member> & { id: string }): Member {
  return {
    user: null, email: `${over.id}@x.test`, full_name: over.id, role: "employee", status: "active", card_id: null,
    invited_at: "2025-12-01T00:00:00Z", joined_at: null, ...over,
  };
}
const dept = (id: string, name = id): Department => ({ id, name, design: {}, items: [], mandatory_items: [], member_count: 0, created_at: "" });

const people: Member[] = [
  member({ id: "owner", role: "owner", full_name: "Nora Owner", department_id: "exec" }),
  member({ id: "ann", role: "admin", full_name: "Ann Admin", department_id: "exec" }),
  member({ id: "bob", full_name: "Bob Sales", department_id: "sales", card_id: "c1" }),
  member({ id: "cy", full_name: "Cy Sales", department_id: "sales", status: "invited" }),
  member({ id: "di", full_name: "Di Nobody", status: "suspended" }),
];

describe("view and filters", () => {
  it("reads the view from the address", () => {
    expect(parseView("departments")).toBe("departments");
    expect(parseView("list")).toBe("list");
    expect(parseView("zzz")).toBe("list");
    expect(parseView(null)).toBe("list");
  });

  it("combines search, status, department and role", () => {
    expect(filterPeople(people, NO_FILTERS)).toHaveLength(5);
    expect(filterPeople(people, { ...NO_FILTERS, query: "sales" }).map((m) => m.id)).toEqual(["bob", "cy"]);
    expect(filterPeople(people, { ...NO_FILTERS, status: "invited" }).map((m) => m.id)).toEqual(["cy"]);
    expect(filterPeople(people, { ...NO_FILTERS, dept: "sales" }).map((m) => m.id)).toEqual(["bob", "cy"]);
    expect(filterPeople(people, { ...NO_FILTERS, dept: "none" }).map((m) => m.id)).toEqual(["di"]);
    expect(filterPeople(people, { ...NO_FILTERS, role: "admin" }).map((m) => m.id)).toEqual(["ann"]);
    expect(filterPeople(people, { query: "bob", status: "active", dept: "sales", role: "employee" }).map((m) => m.id)).toEqual(["bob"]);
    expect(filterPeople(people, { ...NO_FILTERS, query: "bob", role: "admin" })).toEqual([]);
  });

  it("counts roles", () => {
    expect(roleCounts(people)).toEqual({ all: 5, owner: 1, admin: 1, employee: 3 });
  });

  it("accepts only an existing department in the address", () => {
    const ds = [dept("sales"), dept("exec")];
    expect(departmentFromParam("sales", ds)).toBe("sales");
    expect(departmentFromParam("none", ds)).toBe("none");
    expect(departmentFromParam("gone", ds)).toBe("all");
    expect(departmentFromParam(null, ds)).toBe("all");
  });

  it("reads the views of a member's card", () => {
    const cards = [{ id: "c1", stats: { views: 12 } }] as unknown as Pick<Card, "id" | "stats">[];
    expect(cardViews(people[2], cards)).toBe(12);
    expect(cardViews(people[3], cards)).toBeNull();
    expect(cardViews(people[2], undefined)).toBeNull();
    expect(cardViews({ card_id: "missing" }, cards)).toBeNull();
  });
});

describe("selection", () => {
  it("keeps the selection to what is still shown", () => {
    let sel = toggleId([], "bob");
    sel = toggleId(sel, "cy");
    expect(sel).toEqual(["bob", "cy"]);
    const shown = filterPeople(people, { ...NO_FILTERS, status: "invited" }).map((m) => m.id);
    expect(pruneSelection(sel, shown)).toEqual(["cy"]);
    expect(selectAll(shown, true)).toEqual(["cy"]);
    expect(selectAll(shown, false)).toEqual([]);
  });
});

describe("resending invites in bulk", () => {
  const soon = new Date(NOW + 5 * 60_000).toISOString();
  const earlier = new Date(NOW - 60_000).toISOString();
  const picked = [
    member({ id: "a", status: "invited" }),
    member({ id: "b", status: "invited", can_resend_at: soon }),
    member({ id: "c", status: "invited", can_resend_at: earlier }),
    member({ id: "d", status: "active" }),
  ];

  it("measures the wait in whole minutes", () => {
    expect(resendWait({ can_resend_at: null }, NOW)).toBe(0);
    expect(resendWait({ can_resend_at: earlier }, NOW)).toBe(0);
    expect(resendWait({ can_resend_at: soon }, NOW)).toBe(5);
    expect(resendWait({ can_resend_at: new Date(NOW + 61_000).toISOString() }, NOW)).toBe(2);
  });

  it("splits the picked people into ready, waiting and skipped", () => {
    const s = splitResend(picked, NOW);
    expect(s.ready.map((m) => m.id)).toEqual(["a", "c"]);
    expect(s.waiting.map((m) => m.id)).toEqual(["b"]);
    expect(s.skipped.map((m) => m.id)).toEqual(["d"]);
  });

  it("builds a bulk-shaped result with a reason for every refusal", () => {
    const s = splitResend(picked, NOW);
    const r = resendResult(s, [{ id: "a", ok: true, reason: null }, { id: "c", ok: false, reason: "Mail server said no", code: "mail" }], { waiting: "Wait a few minutes", skipped: "Not invited" });
    expect(r).toMatchObject({ action: "resend", total: 4, ok: 1, failed: 3 });
    const by = Object.fromEntries(r.results.map((x) => [x.id, x]));
    expect(by.a.ok).toBe(true);
    expect(by.c).toMatchObject({ ok: false, reason: "Mail server said no", code: "mail" });
    expect(by.b.reason).toBe("Wait a few minutes");
    expect(by.d.reason).toBe("Not invited");
  });

  it("counts a person with no answer as failed", () => {
    const s = splitResend([member({ id: "a", status: "invited" })], NOW);
    expect(resendResult(s, [], { waiting: "w", skipped: "s" })).toMatchObject({ total: 1, ok: 0, failed: 1 });
  });
});

describe("department roster", () => {
  const ds = [dept("exec", "Executive"), dept("sales", "Sales"), dept("empty", "Empty")];

  it("groups people by department in list order and puts those without one last", () => {
    const g = rosterByDepartment(people, ds);
    expect(g.map((x) => x.department?.id ?? null)).toEqual(["exec", "sales", "empty", null]);
    expect(g[0].members.map((m) => m.id)).toEqual(["owner", "ann"]);
    expect(g[2].members).toEqual([]);
    expect(g[3].members.map((m) => m.id)).toEqual(["di"]);
  });

  it("leaves out the no-department group when everyone has one, and treats a removed department as none", () => {
    expect(rosterByDepartment([people[0]], ds).some((x) => x.department === null)).toBe(false);
    const orphan = member({ id: "o", department_id: "deleted" });
    expect(rosterByDepartment([orphan], ds).at(-1)).toMatchObject({ department: null });
  });

  it("builds an avatar stack", () => {
    expect(avatarStack([1, 2, 3, 4, 5, 6], 4)).toEqual({ shown: [1, 2, 3, 4], extra: 2 });
    expect(avatarStack([1, 2], 4)).toEqual({ shown: [1, 2], extra: 0 });
  });
});
