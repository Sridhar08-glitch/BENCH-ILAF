// Event times in the event's own time zone (an IANA name such as "Asia/Qatar"), never the viewer's or UTC.

export const DEFAULT_ZONE = "Asia/Qatar";
/** The zones the owner can choose from; the event keeps its zone name, so another one saved earlier is still shown correctly. */
export const COMMON_ZONES = ["Asia/Qatar", "Asia/Riyadh", "Asia/Dubai", "Asia/Kuwait", "Asia/Bahrain", "Asia/Muscat", "Africa/Cairo", "Asia/Amman", "Europe/Istanbul", "Europe/London", "Europe/Paris", "Asia/Kolkata", "America/New_York", "UTC"];

/** The zone to use: the event's own when it is a real zone, else the default (an old or odd value never breaks the page). */
export function zoneOf(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_ZONE;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_ZONE;
  }
}

/** Options for Intl.DateTimeFormat (or the i18n `date()`): the date, with the time and the zone's short name ("GMT+3") when asked. */
export function eventDateOptions(tz: string | null | undefined, withTime = true, withZone = true): Intl.DateTimeFormatOptions {
  const o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", timeZone: zoneOf(tz) };
  if (withTime) { o.hour = "numeric"; o.minute = "2-digit"; }
  if (withTime && withZone) o.timeZoneName = "short";
  return o;
}

/** How far the zone is ahead of UTC at that moment, in minutes. */
function offsetMinutes(ms: number, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(ms));
  const n = (type: string) => Number(p.find((x) => x.type === type)?.value);
  return (Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(ms / 1000) * 1000) / 60000;
}

/** The value of a datetime-local field ("2026-12-30T18:00") for an ISO time, as the wall clock of the event's zone. */
export function toZonedInput(iso: string | null | undefined, tz: string | null | undefined): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return "";
  const zone = zoneOf(tz);
  return new Date(ms + offsetMinutes(ms, zone) * 60000).toISOString().slice(0, 16);
}

/** The ISO time (UTC) of a datetime-local value read as the wall clock of the event's zone; null for an empty or broken value. */
export function fromZonedInput(value: string, tz: string | null | undefined): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const wall = Date.parse(`${value.slice(0, 16)}:00Z`);
  if (Number.isNaN(wall)) return null;
  const zone = zoneOf(tz);
  let guess = wall - offsetMinutes(wall, zone) * 60000;
  guess = wall - offsetMinutes(guess, zone) * 60000; // second pass settles zones whose offset changes near that time
  return new Date(guess).toISOString();
}
