// Pure logic of the People page: the two views, the combined filters, the bulk "resend invites" plan and the department roster.
// The selection and the bulk actions that the API runs come from ../ops/bulk; the single-field filters from ../team/team and ../ops/departments.
import type { BulkItemResult, BulkResult, Card, Department, Member, Role } from "../types";
import { filterMembers, type StatusFilter } from "../team/team";
import { matchesDepartment, type DepartmentFilter } from "../ops/departments";

export type PeopleView = "list" | "departments";

/** The view named by the `?view=` address part; anything else is the list. */
export function parseView(v: string | null | undefined): PeopleView {
  return v === "departments" ? "departments" : "list";
}

export type RoleFilter = "all" | Role;

export interface PeopleFilters {
  query: string;
  status: StatusFilter;
  dept: DepartmentFilter;
  role: RoleFilter;
}

export const NO_FILTERS: PeopleFilters = { query: "", status: "all", dept: "all", role: "all" };

/** Members that pass every filter at once (search text, status, department, role). */
export function filterPeople(members: Member[], f: PeopleFilters): Member[] {
  return filterMembers(members, f.query, f.status).filter((m) => matchesDepartment(m, f.dept) && (f.role === "all" || m.role === f.role));
}

/** How many people hold each role (for the role chips). */
export function roleCounts(members: Pick<Member, "role">[]): Record<RoleFilter, number> {
  const out: Record<RoleFilter, number> = { all: members.length, owner: 0, admin: 0, employee: 0 };
  for (const m of members) out[m.role] += 1;
  return out;
}

/** A department filter from the address (`?dept=`): only an existing department id counts, "none" means no department. */
export function departmentFromParam(param: string | null | undefined, departments: Pick<Department, "id">[]): DepartmentFilter {
  if (!param) return "all";
  if (param === "none") return "none";
  return departments.some((d) => d.id === param) ? param : "all";
}

/** How many times the member's card was opened, or null when they have no card or the card list is not loaded. */
export function cardViews(m: Pick<Member, "card_id">, cards: Pick<Card, "id" | "stats">[] | undefined): number | null {
  if (!m.card_id || !cards) return null;
  const c = cards.find((x) => x.id === m.card_id);
  return c ? c.stats.views : null;
}

/** Whole minutes before the invite of `m` may be sent again (0 when it may be sent now). */
export function resendWait(m: Pick<Member, "can_resend_at">, now: number): number {
  if (!m.can_resend_at) return 0;
  return Math.max(0, Math.ceil((new Date(m.can_resend_at).getTime() - now) / 60_000));
}

export interface ResendSplit {
  /** Invited people whose invite may be sent again now. */
  ready: Member[];
  /** Invited people who must wait a little first. */
  waiting: Member[];
  /** People who are not in the invited state (nothing to send). */
  skipped: Member[];
}

/** Sort the picked members into those that can get a new invite, those that must wait and those that cannot. */
export function splitResend(picked: Member[], now: number): ResendSplit {
  const out: ResendSplit = { ready: [], waiting: [], skipped: [] };
  for (const m of picked) {
    if (m.status !== "invited") out.skipped.push(m);
    else if (resendWait(m, now) > 0) out.waiting.push(m);
    else out.ready.push(m);
  }
  return out;
}

const nameOf = (m: Member) => m.full_name || m.user?.full_name || m.email;

/**
 * The result of a "resend invites" run in the shape of a bulk result, so the same results dialog can show it.
 * `outcomes` are the answers of the people that were tried; waiting and skipped people are refused with the given reasons.
 */
export function resendResult(
  split: ResendSplit,
  outcomes: { id: string; ok: boolean; reason: string | null; code?: string | null }[],
  reasons: { waiting: string; skipped: string },
): BulkResult {
  const byId = new Map(outcomes.map((o) => [o.id, o]));
  const results: BulkItemResult[] = [
    ...split.ready.map((m) => {
      const o = byId.get(m.id);
      return { id: m.id, name: nameOf(m), ok: !!o?.ok, reason: o && !o.ok ? o.reason : null, code: o && !o.ok ? o.code ?? null : null };
    }),
    ...split.waiting.map((m) => ({ id: m.id, name: nameOf(m), ok: false, reason: reasons.waiting, code: null })),
    ...split.skipped.map((m) => ({ id: m.id, name: nameOf(m), ok: false, reason: reasons.skipped, code: null })),
  ];
  const ok = results.filter((r) => r.ok).length;
  return { action: "resend", total: results.length, ok, failed: results.length - ok, results };
}

export interface RosterGroup {
  /** The department, or null for people without one. */
  department: Department | null;
  members: Member[];
}

/** Everybody grouped by department (the list order of `departments`), people without a department last (only when there are some). */
export function rosterByDepartment(members: Member[], departments: Department[]): RosterGroup[] {
  const groups: RosterGroup[] = departments.map((d) => ({ department: d, members: members.filter((m) => m.department_id === d.id) }));
  const none = members.filter((m) => !m.department_id || !departments.some((d) => d.id === m.department_id));
  if (none.length) groups.push({ department: null, members: none });
  return groups;
}

/** The first `max` members for an avatar stack and how many more there are. */
export function avatarStack<T>(members: T[], max = 4): { shown: T[]; extra: number } {
  return { shown: members.slice(0, max), extra: Math.max(0, members.length - max) };
}
