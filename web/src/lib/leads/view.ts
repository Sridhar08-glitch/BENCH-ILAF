// Pure helpers behind the redesigned Contacts, Orders, Bookings and Analytics screens: grouping, calendar grid, order steps,
// chart geometry. No React here, so every rule can be tested on its own.
import type { BookingRow, OrderStatus } from "../api-commerce";

/** "2026-12-15T10:30:00+03:00" or "2026-12-15 10:30" -> "2026-12-15" (the day as the booking page shows it). */
export function dayKey(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}/.exec(iso)?.[0] ?? "";
}

/** "2026-12-15T10:30" -> "10:30" (empty when there is no time in the text). */
export function clockOf(iso: string): string {
  return /[T ](\d{2}:\d{2})/.exec(iso)?.[1] ?? "";
}

export interface DayGroup<T> {
  day: string;
  rows: T[];
}

/** Rows grouped by day, days ascending, rows inside a day by time. */
export function groupByDay<T>(rows: T[], when: (r: T) => string): DayGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const d = dayKey(when(r));
    if (!d) continue;
    map.set(d, [...(map.get(d) ?? []), r]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, list]) => ({ day, rows: [...list].sort((x, y) => (when(x) < when(y) ? -1 : when(x) > when(y) ? 1 : 0)) }));
}

/** The bookings of the list as agenda days. */
export function bookingDays(rows: BookingRow[]): DayGroup<BookingRow>[] {
  return groupByDay(rows, (b) => b.local_start || b.start_at);
}

export interface MonthCell {
  /** "YYYY-MM-DD", or "" for a blank cell before the 1st or after the last day. */
  date: string;
  day: number;
}

/** The cells of a month grid: blank cells first so the 1st falls under its weekday. `weekStart` 0 = Sunday, 1 = Monday, 6 = Saturday. */
export function monthGrid(year: number, month: number, weekStart = 0): MonthCell[] {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: MonthCell[] = Array.from({ length: lead }, () => ({ date: "", day: 0 }));
  const mm = String(month + 1).padStart(2, "0");
  for (let d = 1; d <= days; d++) cells.push({ date: `${year}-${mm}-${String(d).padStart(2, "0")}`, day: d });
  while (cells.length % 7 !== 0) cells.push({ date: "", day: 0 });
  return cells;
}

/** How many rows fall on each day ("YYYY-MM-DD" -> count). */
export function countByDay<T>(rows: T[], when: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const d = dayKey(when(r));
    if (d) out[d] = (out[d] ?? 0) + 1;
  }
  return out;
}

/** The steps an order goes through on the happy path; cancelled is off the path. */
export const ORDER_FLOW: readonly OrderStatus[] = ["new", "confirmed", "ready", "delivered"];

/** Position of an order on the path: -1 for cancelled, else 0..3. */
export function orderStep(status: OrderStatus): number {
  return status === "cancelled" ? -1 : ORDER_FLOW.indexOf(status);
}

export type StepState = "done" | "now" | "todo" | "off";

/** The state of each step of the path for an order: done before the current one, now, todo after; all "off" when cancelled. */
export function stepStates(status: OrderStatus): StepState[] {
  const at = orderStep(status);
  return ORDER_FLOW.map((_, i) => (at < 0 ? "off" : i < at ? "done" : i === at ? "now" : "todo"));
}

/** Rows grouped by a key, keeping the order of `keys` (keys with no rows give an empty list). */
export function groupByKeys<T>(rows: T[], keys: readonly string[], key: (r: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = Object.fromEntries(keys.map((k) => [k, [] as T[]]));
  for (const r of rows) (out[key(r)] ??= []).push(r);
  return out;
}

/** Two-letter initials of a name ("Noura Al-Kuwari" -> "NA"). */
export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => Array.from(w)[0]).join("").slice(0, 2).toUpperCase();
}

// ---- chart geometry

export interface Pt {
  x: number;
  y: number;
}

/** Points of a series inside a box: x spread evenly, y from 0 to `top` (top = bottom edge of the box when v = 0). */
export function seriesPoints(values: number[], w: number, h: number, top: number): Pt[] {
  const n = values.length;
  return values.map((v, i) => ({ x: n <= 1 ? w / 2 : (w * i) / (n - 1), y: h - (h * Math.min(v, top)) / (top || 1) }));
}

/** A smooth path through the points (Catmull-Rom turned into cubic curves), for the area chart. */
export function smoothPath(pts: Pt[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export interface DonutArc {
  /** Length of the arc along the circle and the gap to the next one, for stroke-dasharray. */
  len: number;
  gap: number;
  /** stroke-dashoffset that starts the arc where the previous one ended. */
  offset: number;
}

/** The arcs of a donut: each value gets a share of the circumference (zero values get none). */
export function donutArcs(values: number[], radius: number): DonutArc[] {
  const circ = 2 * Math.PI * radius;
  const total = values.reduce((a, v) => a + Math.max(0, v), 0);
  let used = 0;
  return values.map((v) => {
    const len = total > 0 ? (Math.max(0, v) / total) * circ : 0;
    const arc = { len, gap: circ - len, offset: -used };
    used += len;
    return arc;
  });
}

export interface FunnelStep {
  key: string;
  value: number;
  /** Share of the first step, 0..100. */
  pct: number;
  /** Share of the step before, 0..100 (100 for the first). */
  ofPrev: number;
}

/** A funnel: every step as a percentage of the first and of the one before it. */
export function funnel(steps: { key: string; value: number }[]): FunnelStep[] {
  const first = steps[0]?.value ?? 0;
  return steps.map((s, i) => ({
    key: s.key,
    value: s.value,
    pct: first > 0 ? Math.round((s.value / first) * 1000) / 10 : 0,
    ofPrev: i === 0 ? 100 : steps[i - 1].value > 0 ? Math.round((s.value / steps[i - 1].value) * 1000) / 10 : 0,
  }));
}
