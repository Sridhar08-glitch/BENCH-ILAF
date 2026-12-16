// Pure logic of the "Needs you" inbox on Home: which waiting change requests to show, how many are left out,
// the total that needs the person, and the optimistic removal of a decided request from the cached list.
import type { ChangeRequest } from "@/lib/types";

export interface InboxList {
  /** the requests shown, oldest first (the one that has waited longest comes first) */
  shown: ChangeRequest[];
  /** how many more are waiting than shown */
  more: number;
}

/** The first `max` waiting requests, oldest first. Requests that are not pending are ignored. */
export function inboxList(requests: ChangeRequest[], max = 4): InboxList {
  const pending = requests.filter((r) => r.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { shown: pending.slice(0, max), more: Math.max(0, pending.length - max) };
}

/**
 * How many things wait for the person: the pending change requests (the server's own count when it sent one, which
 * also covers pages not loaded) and the design requests that need an answer or are in review.
 */
export function waitingTotal(pendingCount: number | undefined, listLength: number, design: { unread?: number; in_review?: number } | undefined): number {
  return (pendingCount ?? listLength) + (design?.unread ?? 0) + (design?.in_review ?? 0);
}

/** The design requests that need attention (unread messages and those in review). */
export function designAttention(design: { unread?: number; in_review?: number } | undefined): number {
  return (design?.unread ?? 0) + (design?.in_review ?? 0);
}

export interface PendingPage {
  results: ChangeRequest[];
  pending_count?: number;
}

/** The cached pending list without one request, with the server's count reduced by one (never below zero). */
export function withoutRequest<T extends PendingPage>(page: T, id: string): T {
  const results = page.results.filter((r) => r.id !== id);
  const removed = results.length !== page.results.length;
  return { ...page, results, ...(page.pending_count !== undefined ? { pending_count: removed ? Math.max(0, page.pending_count - 1) : page.pending_count } : {}) };
}
