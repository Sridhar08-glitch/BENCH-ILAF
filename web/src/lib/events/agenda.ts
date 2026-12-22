// Pure helpers of the agenda and the live page: sessions grouped by day, the session form, poll percentages and the questions list.
import { fromZonedInput, toZonedInput, zoneOf } from "./time";
import type { LiveQuestion, OwnerEvent, OwnerQuestion, Session, SessionInput } from "./types";

/** The calendar day (yyyy-mm-dd) of an ISO time in the given zone. */
export function dayOf(iso: string, tz: string | null | undefined): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(tz), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const v = (type: string) => p.find((x) => x.type === type)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")}`;
}

export interface AgendaDay {
  /** yyyy-mm-dd in the event's zone. */
  day: string;
  items: Session[];
}

/** Sessions in time order (then by their order number), grouped by the day they start in the event's own time zone. */
export function groupByDay(sessions: Session[], tz: string | null | undefined): AgendaDay[] {
  const sorted = [...sessions].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime() || a.sort_order - b.sort_order);
  const days: AgendaDay[] = [];
  for (const item of sorted) {
    const day = dayOf(item.starts_at, tz);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

/** A yyyy-mm-dd day as a local date at noon, so any zone shows that same calendar day. */
export function dayDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

// ---------------------------------------------------------------- session form
export interface SessionForm {
  title: string;
  description: string;
  speaker: string;
  room: string;
  starts: string;
  ends: string;
  order: string;
}

export const EMPTY_SESSION: SessionForm = { title: "", description: "", speaker: "", room: "", starts: "", ends: "", order: "0" };

export function sessionFormOf(s: Session | null, event: Pick<OwnerEvent, "starts_at" | "timezone">): SessionForm {
  if (!s) return { ...EMPTY_SESSION, starts: toZonedInput(event.starts_at, event.timezone) };
  return {
    title: s.title, description: s.description, speaker: s.speaker, room: s.room, order: String(s.sort_order),
    starts: toZonedInput(s.starts_at, event.timezone), ends: toZonedInput(s.ends_at, event.timezone),
  };
}

export type SessionProblem = "title" | "starts" | "ends" | "outside" | "order";

/** The first thing wrong with the session form, or null. The window is the event start and end (a day after the start when it has no end). */
export function sessionProblem(f: SessionForm, event: Pick<OwnerEvent, "starts_at" | "ends_at" | "timezone">): SessionProblem | null {
  if (!f.title.trim()) return "title";
  const start = fromZonedInput(f.starts, event.timezone);
  if (!start) return "starts";
  const end = fromZonedInput(f.ends, event.timezone);
  if (!end || new Date(end).getTime() <= new Date(start).getTime()) return "ends";
  const low = new Date(event.starts_at).getTime();
  const high = event.ends_at ? new Date(event.ends_at).getTime() : low + 86_400_000;
  if (new Date(start).getTime() < low || new Date(end).getTime() > high) return "outside";
  if (!/^\d{1,4}$/.test(f.order.trim()) || Number(f.order) > 1000) return "order";
  return null;
}

/** The body for the API. Call it only when sessionProblem() is null. */
export function sessionInputOf(f: SessionForm, tz: string): SessionInput {
  return {
    title: f.title.trim(), description: f.description.trim(), speaker: f.speaker.trim(), room: f.room.trim(),
    starts_at: fromZonedInput(f.starts, tz) ?? "", ends_at: fromZonedInput(f.ends, tz) ?? "", sort_order: Number(f.order.trim() || "0"),
  };
}

// ---------------------------------------------------------------- polls
/** Whole percents for the bars; they add up to 100 (largest remainder) when anybody voted, and are all 0 otherwise. */
export function pollPercents(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return counts.map(() => 0);
  const raw = counts.map((c) => (c / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/** The index of the option with the most votes, or -1 when nobody voted or two options tie for the top. */
export function leadingOption(counts: number[]): number {
  const top = Math.max(0, ...counts);
  if (top === 0) return -1;
  const at = counts.flatMap((c, i) => (c === top ? [i] : []));
  return at.length === 1 ? at[0] : -1;
}

/** The poll form answers: trimmed, empty ones dropped. */
export function cleanOptions(options: string[]): string[] {
  return options.map((o) => o.trim()).filter(Boolean);
}

/** True when the question and answers can be sent: a question, 2 to 8 different answers. */
export function pollReady(question: string, options: string[]): boolean {
  const clean = cleanOptions(options);
  return question.trim().length > 0 && clean.length >= 2 && clean.length <= 8 && new Set(clean.map((o) => o.toLowerCase())).size === clean.length;
}

// ---------------------------------------------------------------- questions
/** The questions to show: hidden ones removed, most upvoted first, older first on a tie; answered ones stay in the list. */
export function shownQuestions<T extends { status: string; upvotes: number; created_at: string }>(rows: T[]): T[] {
  return rows.filter((q) => q.status !== "hidden").sort((a, b) => b.upvotes - a.upvotes || a.created_at.localeCompare(b.created_at));
}

/** The questions for the big screen: not hidden, not answered yet, the top `n` by upvotes. */
export function topQuestions(rows: OwnerQuestion[], n = 5): OwnerQuestion[] {
  return shownQuestions(rows).filter((q) => q.status === "visible").slice(0, n);
}

/** How many questions of this person are still allowed. */
export function questionsLeft(rows: Pick<LiveQuestion, "mine">[], max: number): number {
  return Math.max(0, max - rows.filter((q) => q.mine).length);
}

// ---------------------------------------------------------------- attendee code
export const liveCodeKey = (eventId: string) => `evlive:${eventId}`;
