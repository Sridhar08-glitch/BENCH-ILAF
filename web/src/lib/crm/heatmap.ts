// Pure helpers for the weekday x hour heatmap: 7 rows (Monday first) of 24 hour counts.
export const HEAT_DAYS = 7;
export const HEAT_HOURS = 24;
export const HEAT_LEVELS = 5; // 0 = empty, 1..4 = darker

export type Heatmap = number[][];

/** A clean 7x24 grid of whole, non-negative numbers; anything missing or odd becomes 0. */
export function normalizeHeatmap(raw: unknown): Heatmap {
  const rows = Array.isArray(raw) ? raw : [];
  return Array.from({ length: HEAT_DAYS }, (_, d) => {
    const row = Array.isArray(rows[d]) ? (rows[d] as unknown[]) : [];
    return Array.from({ length: HEAT_HOURS }, (_, h) => {
      const v = Number(row[h]);
      return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
    });
  });
}

export function heatMax(grid: Heatmap): number {
  let m = 0;
  for (const row of grid) for (const v of row) if (v > m) m = v;
  return m;
}

export function heatTotal(grid: Heatmap): number {
  return grid.reduce((a, row) => a + row.reduce((b, v) => b + v, 0), 0);
}

/** Shade 0..4 for a count. Zero is always 0; any other value is at least 1; the busiest cell is 4. */
export function heatLevel(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.min(HEAT_LEVELS - 1, Math.max(1, Math.ceil((value / max) * (HEAT_LEVELS - 1))));
}

export interface Busiest {
  day: number; // 0 = Monday
  hour: number; // 0..23
  count: number;
}

/** The single busiest weekday and hour. The earliest day and hour wins a tie. Null when there are no views. */
export function busiestCell(grid: Heatmap): Busiest | null {
  let best: Busiest | null = null;
  grid.forEach((row, day) => row.forEach((count, hour) => {
    if (count > 0 && (!best || count > best.count)) best = { day, hour, count };
  }));
  return best;
}

/** The weekday with the most views in total (0 = Monday); null when there are none. */
export function busiestDay(grid: Heatmap): number | null {
  let best = -1;
  let top = 0;
  grid.forEach((row, day) => {
    const sum = row.reduce((a, v) => a + v, 0);
    if (sum > top) { top = sum; best = day; }
  });
  return best < 0 ? null : best;
}

/** A date that falls on the given weekday (0 = Monday), so Intl can name the day in any language. 2024-01-01 was a Monday. */
export function weekdayDate(day: number): Date {
  return new Date(Date.UTC(2024, 0, 1 + day));
}

/** A date at the given hour, for formatting "3 PM" in the reader's language. */
export function hourDate(hour: number): Date {
  return new Date(Date.UTC(2024, 0, 1, hour));
}
