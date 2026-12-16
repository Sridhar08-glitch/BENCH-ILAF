// Pure helpers for the event-mode live feed: merging new events, the "since" time and the flag.
export type LiveType = "view" | "tap" | "save" | "link_click";

export interface LiveEvent {
  id: string | number;
  card_id: string;
  card_name: string;
  type: LiveType;
  source?: string;
  kind?: string;
  country?: string;
  count?: number;
  at: string;
}

export interface LiveAnswer {
  now: string;
  events: LiveEvent[];
}

export const LIVE_MAX_ROWS = 50;
export const LIVE_POLL_MS = 5000;
export const LIVE_FIRST_LIMIT = 30;

/** New rows first, then the old ones; a row seen twice (same id) is kept once. Newest first by time, trimmed to `max`. */
export function mergeLive(old: LiveEvent[], fresh: LiveEvent[], max = LIVE_MAX_ROWS): LiveEvent[] {
  const seen = new Set<string>();
  const out: LiveEvent[] = [];
  for (const e of [...fresh, ...old]) {
    const key = String(e.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return out.slice(0, max);
}

/** The ids that are not in the old list: the rows to slide in. */
export function newIds(old: LiveEvent[], merged: LiveEvent[]): Set<string> {
  const had = new Set(old.map((e) => String(e.id)));
  return new Set(merged.filter((e) => !had.has(String(e.id))).map((e) => String(e.id)));
}

/** The `since` for the next call: the time of the newest row, or null before the first row. */
export function sinceOf(events: LiveEvent[]): string | null {
  let best: string | null = null;
  let t = -Infinity;
  for (const e of events) {
    const x = Date.parse(e.at);
    if (x > t) { t = x; best = e.at; }
  }
  return best;
}

/** The flag emoji of a two-letter country code; "" for anything else. */
export function flagOf(code: string | null | undefined): string {
  const c = (code ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return "";
  return String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
