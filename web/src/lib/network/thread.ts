// Pure helpers of the chat pane: day groups for the date separators, and the unread bookkeeping when a chat is read.
import type { Conversation, Counters, Message } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day of a time in the reader's own time zone, as YYYY-MM-DD. */
export function dayKey(iso: string | number | Date): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 0 for today, 1 for yesterday, more for older days (never negative). */
export function dayDistance(iso: string | number | Date, now: number | Date = Date.now()): number {
  const a = new Date(iso);
  const b = new Date(now);
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((db - da) / 86_400_000));
}

export interface DayGroup<T> { day: string; at: string; items: T[] }

/** Messages (oldest first) in groups of one day each. */
export function groupByDay<T extends { created_at: string }>(items: T[]): DayGroup<T>[] {
  const out: DayGroup<T>[] = [];
  for (const m of items) {
    const day = dayKey(m.created_at);
    const last = out[out.length - 1];
    if (last && last.day === day) last.items.push(m);
    else out.push({ day, at: m.created_at, items: [m] });
  }
  return out;
}

/** The newest message of the other person: what "read up to here" refers to. */
export function lastTheirs(items: Message[]): Message | undefined {
  for (let i = items.length - 1; i >= 0; i--) if (!items[i].mine && !items[i].deleted) return items[i];
  return undefined;
}

/** Counters after a conversation was read (its unread messages leave the total) or a request was answered. */
export function adjustCounters(c: Counters, change: { unread?: number; pending?: number }): Counters {
  return {
    unread_total: Math.max(0, c.unread_total + (change.unread ?? 0)),
    pending_requests: Math.max(0, c.pending_requests + (change.pending ?? 0)),
  };
}

export function unreadOf(list: Conversation[], id: string): number {
  return list.find((c) => c.id === id)?.unread_count ?? 0;
}

/** Is the reader close enough to the bottom to be taken down when a new message arrives? */
export function nearBottom(el: { scrollHeight: number; scrollTop: number; clientHeight: number }, slack = 80): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= slack;
}

export interface PendingMessage { key: string; body: string; failed: boolean; at: string }
