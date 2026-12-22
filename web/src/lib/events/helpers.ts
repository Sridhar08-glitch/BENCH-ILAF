// Pure helpers of Events: the form to the API shape, the public address, which tab an event belongs to.
import { DEFAULT_ZONE, fromZonedInput, toZonedInput } from "./time";
import type { EventInput, EventReport, OwnerEvent, Registration } from "./types";

export type EventsWhen = "upcoming" | "past" | "all";

/** The public page of an event, on the address of this web app. */
export function eventUrl(origin: string, id: string): string {
  return `${origin.replace(/\/+$/, "")}/e/${encodeURIComponent(id)}`;
}

/** The value of a datetime-local field for an ISO time, in the browser's own time zone ("" for nothing). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** An ISO time (UTC) for the value of a datetime-local field, or null when it is empty or not a date. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface EventForm {
  title: string;
  starts: string;
  ends: string;
  location: string;
  city: string;
  country: string;
  description: string;
  public: boolean;
  capacity: string;
  directory: boolean;
  reminders: boolean;
  /** IANA zone: the start and end fields are the wall clock of this zone. */
  timezone: string;
}

export const EMPTY_FORM: EventForm = { title: "", starts: "", ends: "", location: "", city: "", country: "", description: "", public: true, capacity: "", directory: false, reminders: true, timezone: DEFAULT_ZONE };

export function formOf(e: OwnerEvent | null): EventForm {
  if (!e) return { ...EMPTY_FORM };
  return {
    title: e.title, starts: toZonedInput(e.starts_at, e.timezone), ends: toZonedInput(e.ends_at, e.timezone), timezone: e.timezone || DEFAULT_ZONE, location: e.location, city: e.city, country: e.country,
    description: e.description, public: e.public, capacity: e.capacity === null ? "" : String(e.capacity), directory: e.directory_enabled, reminders: e.reminders_enabled !== false,
  };
}

export type FormProblem = "title" | "starts" | "ends" | "country" | "capacity";

/** The first thing wrong with the form, or null. */
export function formProblem(f: EventForm): FormProblem | null {
  if (!f.title.trim()) return "title";
  const start = fromZonedInput(f.starts, f.timezone);
  if (!start) return "starts";
  if (f.ends) {
    const end = fromZonedInput(f.ends, f.timezone);
    if (!end || new Date(end).getTime() <= new Date(start).getTime()) return "ends";
  }
  if (f.country.trim() && !/^[a-z]{2}$/i.test(f.country.trim())) return "country";
  const cap = f.capacity.trim();
  if (cap && (!/^\d+$/.test(cap) || Number(cap) < 1 || Number(cap) > 100000)) return "capacity";
  return null;
}

/** The body for the API. Call it only when formProblem() is null. */
export function inputOf(f: EventForm): EventInput {
  return {
    title: f.title.trim(),
    starts_at: fromZonedInput(f.starts, f.timezone) ?? "",
    ends_at: f.ends ? fromZonedInput(f.ends, f.timezone) : null,
    timezone: f.timezone || DEFAULT_ZONE,
    description: f.description.trim(),
    location: f.location.trim(),
    city: f.city.trim(),
    country: f.country.trim().toUpperCase(),
    public: f.public,
    capacity: f.capacity.trim() ? Number(f.capacity) : null,
    directory_enabled: f.directory,
    reminders_enabled: f.reminders,
  };
}

/** Upcoming events soonest first, past events newest first. */
export function sortEvents(list: OwnerEvent[], when: EventsWhen): OwnerEvent[] {
  const time = (e: OwnerEvent) => new Date(e.starts_at).getTime();
  const up = list.filter((e) => e.upcoming).sort((a, b) => time(a) - time(b));
  const past = list.filter((e) => !e.upcoming).sort((a, b) => time(b) - time(a));
  return when === "upcoming" ? up : when === "past" ? past : [...up, ...past];
}

/** How many upcoming events the list holds (what counts against the plan limit). */
export function upcomingCount(list: OwnerEvent[]): number {
  return list.filter((e) => e.upcoming).length;
}

export type SpotsState = { kind: "open" } | { kind: "left"; n: number } | { kind: "full" };

/** Spots of an event: no limit, some left, or full. */
export function spotsOf(e: { capacity: number | null; spots_left: number | null }): SpotsState {
  if (e.capacity === null) return { kind: "open" };
  const left = e.spots_left ?? e.capacity;
  return left <= 0 ? { kind: "full" } : { kind: "left", n: left };
}

/** The sign-ups that match what was typed in the search box (name, e-mail, company, phone or code); everyone for an empty box. */
export function filterRegistrations(rows: Registration[], query: string): Registration[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => [r.name, r.email, r.company, r.phone, r.checkin_code].some((v) => v.toLowerCase().includes(q)));
}

export function checkedInCount(rows: Registration[]): number {
  return rows.filter((r) => r.checked_in_at).length;
}

/** What the door staff typed or pasted, cleaned like the server does: no spaces or dashes, upper case. */
export function cleanCode(value: string): string {
  return value.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

/** How many people a thank-you goes to: all sign-ups, or only those checked in. */
export function thankRecipients(rows: Registration[], onlyCheckedIn: boolean): number {
  return onlyCheckedIn ? checkedInCount(rows) : rows.length;
}

// ---------------------------------------------------------------- organiser pack
/** The days of the chart: every day from the first to the last sign-up (days without sign-ups count 0), at most `max` days (the latest). */
export function fillDays(perDay: EventReport["per_day"], max = 60): { date: string; count: number }[] {
  if (perDay.length === 0) return [];
  const counts = new Map(perDay.map((d) => [d.date, d.count]));
  const out: { date: string; count: number }[] = [];
  const [y1, m1, d1] = perDay[0].date.split("-").map(Number);
  const [y2, m2, d2] = perDay[perDay.length - 1].date.split("-").map(Number);
  const end = Date.UTC(y2, m2 - 1, d2);
  for (let t = Date.UTC(y1, m1 - 1, d1); t <= end; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push({ date, count: counts.get(date) ?? 0 });
  }
  return out.slice(-max);
}

/** A calendar day (yyyy-mm-dd) as a local date, so it is shown as that same day in every time zone. */
export function localDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Bar heights in percent (0 to 100) for the chart; the biggest day is 100, a day with sign-ups is at least 4 so it is visible. */
export function barHeights(days: { count: number }[]): number[] {
  const top = Math.max(0, ...days.map((d) => d.count));
  if (top === 0) return days.map(() => 0);
  return days.map((d) => (d.count === 0 ? 0 : Math.max(4, Math.round((d.count / top) * 100))));
}

/** Share of the registered people who arrived, in whole percent (0 for nobody registered). */
export function attendanceRate(checkedIn: number, registered: number): number {
  return registered <= 0 ? 0 : Math.round((Math.min(checkedIn, registered) / registered) * 100);
}

// ---------------------------------------------------------------- booth kit
export type BoothTarget = "card" | "event";

export interface BoothChoice {
  target: BoothTarget;
  /** Card id when the target is a card. */
  cardId: string;
}

/** The address the booth sign's QR opens: the card's public address (with the QR source) or the event page. */
export function boothLink(choice: BoothChoice, origin: string, eventId: string, cards: { id: string; public_url: string }[]): string {
  if (choice.target === "event") return eventUrl(origin, eventId);
  const card = cards.find((c) => c.id === choice.cardId) ?? cards[0];
  return card ? `${card.public_url}${card.public_url.includes("?") ? "&" : "?"}s=qr` : eventUrl(origin, eventId);
}

// ---------------------------------------------------------------- kiosk
/** How long the kiosk shows a result before it is ready for the next person. */
export const KIOSK_RESET_MS = 4000;

export type KioskState = { kind: "idle" } | { kind: "welcome"; name: string; again: boolean } | { kind: "saved" } | { kind: "error"; text: string };

/** The kiosk's code box accepts what the door staff or the visitor typed (spaces and dashes are ignored); true when there is something to send. */
export function kioskCodeReady(raw: string): boolean {
  return cleanCode(raw).length > 0;
}

// ---------------------------------------------------------------- attendee directory
/** The directory entries that match what was typed (name or company); everyone for an empty box. */
export function filterDirectory<T extends { name: string; company: string }>(rows: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => `${r.name} ${r.company}`.toLowerCase().includes(q)) : rows;
}
