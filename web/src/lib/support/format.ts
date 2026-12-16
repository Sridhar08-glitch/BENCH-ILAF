// Small formatting helpers for the staff screens: durations, SLA timers and their colours.
import type { SlaState } from "./types";

/** "2h 05m", "35m", "3d 4h" for a number of seconds (null gives a dash). */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "-";
  const total = Math.max(0, Math.round(seconds));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m`;
  return `${total}s`;
}

export type Tone = "ok" | "warn" | "bad" | "plain";
export const SLA_TONE: Record<SlaState, Tone> = { ok: "ok", at_risk: "warn", breached: "bad", paused: "plain", done: "plain" };

/** The time left (or overdue) against a deadline: { text: "1h 20m", late: false }. */
export function timeToDue(due: string | null, now: number): { text: string; late: boolean } | null {
  if (!due) return null;
  const diff = (new Date(due).getTime() - now) / 1000;
  if (!Number.isFinite(diff)) return null;
  return { text: formatDuration(Math.abs(diff)), late: diff < 0 };
}

/** The deadline a ticket is measured against: the first reply until one was sent, then the resolution. */
export function activeDeadline(t: { first_response_at: string | null; first_due_at: string | null; resolve_due_at: string | null }): string | null {
  return t.first_response_at ? t.resolve_due_at : t.first_due_at;
}

/** A request is "at risk" when its deadline is this close (the server uses the same two hours). */
export const AT_RISK_MS = 2 * 3600 * 1000;

export interface SlaFields {
  sla: SlaState;
  priority?: string;
  first_response_at: string | null;
  first_due_at: string | null;
  resolve_due_at: string | null;
  created_at?: string;
}

export interface SlaClock {
  /** The state now: the server's word, moved on by the clock (a request that was on track and is now late is "breached"). */
  state: SlaState;
  tone: Tone;
  /** Which deadline the timer counts: the first reply, then the resolution; null when paused, done or without a deadline. */
  target: "first" | "resolve" | null;
  /** Time left (negative when late), in milliseconds; null when there is no running deadline. */
  remainingMs: number | null;
  late: boolean;
  /** Short text of the distance to the deadline ("1h 20m"), empty when there is no running deadline. */
  text: string;
}

/** The live clock of one request. Pure: give it the request and "now" (milliseconds). */
export function slaClock(t: SlaFields, now: number): SlaClock {
  if (t.sla === "paused" || t.sla === "done") {
    return { state: t.sla, tone: SLA_TONE[t.sla], target: null, remainingMs: null, late: false, text: "" };
  }
  const target = t.first_response_at ? "resolve" : "first";
  const due = target === "resolve" ? t.resolve_due_at : t.first_due_at;
  const at = due ? new Date(due).getTime() : NaN;
  if (!Number.isFinite(at)) return { state: t.sla, tone: SLA_TONE[t.sla], target: null, remainingMs: null, late: false, text: "" };
  const remainingMs = at - now;
  const state: SlaState = remainingMs < 0 ? "breached" : remainingMs < AT_RISK_MS ? "at_risk" : "ok";
  return { state, tone: SLA_TONE[state], target, remainingMs, late: remainingMs < 0, text: formatDuration(Math.abs(remainingMs) / 1000) };
}

export interface SlaStep {
  key: "first" | "resolve";
  due: string | null;
  /** Reached: the first reply was sent, or the request is solved (resolution step). */
  done: boolean;
  /** Share of the time from creation to the deadline that has passed, 0 to 1 (1 when done or late); null without a deadline. */
  progress: number | null;
  late: boolean;
  text: string;
}

/** The two steps of a request's deadlines, for the bar on the detail page. */
export function slaSteps(t: SlaFields, now: number): [SlaStep, SlaStep] {
  const created = t.created_at ? new Date(t.created_at).getTime() : NaN;
  const step = (key: "first" | "resolve", due: string | null, done: boolean): SlaStep => {
    const at = due ? new Date(due).getTime() : NaN;
    if (!Number.isFinite(at)) return { key, due, done, progress: done ? 1 : null, late: false, text: "" };
    const diff = at - now;
    const span = Number.isFinite(created) && at > created ? at - created : null;
    const progress = done ? 1 : span ? Math.min(1, Math.max(0, (now - created) / span)) : diff < 0 ? 1 : 0;
    return { key, due, done, progress, late: !done && diff < 0, text: done ? "" : formatDuration(Math.abs(diff) / 1000) };
  };
  return [step("first", t.first_due_at, !!t.first_response_at), step("resolve", t.resolve_due_at, t.sla === "done")];
}
