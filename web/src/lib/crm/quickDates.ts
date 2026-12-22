// The one-tap follow-up dates of the contact form: tomorrow, next week, in two weeks. Dates are plain calendar days (YYYY-MM-DD) in the
// person's own time zone; the server reminds at 09:00 UTC on that day.
export type QuickWhen = "tomorrow" | "week" | "two_weeks";

const DAYS: Record<QuickWhen, number> = { tomorrow: 1, week: 7, two_weeks: 14 };

const pad = (n: number) => String(n).padStart(2, "0");

/** A local calendar day as YYYY-MM-DD. */
export function dayString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The day a quick choice stands for, counted from `now`. */
export function quickDate(key: QuickWhen, now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + DAYS[key]);
  return dayString(d);
}

/** Which quick choice the date is, or "" when it is some other day (or empty). */
export function quickKeyOf(date: string, now: Date = new Date()): QuickWhen | "" {
  if (!date) return "";
  return (Object.keys(DAYS) as QuickWhen[]).find((k) => quickDate(k, now) === date) ?? "";
}

/** True when the day is today or earlier: a reminder for it would go out at once. */
export function isPastOrToday(date: string, now: Date = new Date()): boolean {
  return !!date && date <= dayString(now);
}
