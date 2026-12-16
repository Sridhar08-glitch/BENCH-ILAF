// Pure helpers of the Network screens: the Discover filters, the button a person card shows, and the message length.
import type { ConnectedState, DiscoverPeriod, DiscoverQuery, DiscoverTab } from "./types";
import { INDUSTRIES } from "./types";

export const MESSAGE_MAX = 2000;
export const NOTE_MAX = 300;
export const HEADLINE_MAX = 120;
export const TAGS_MAX = 5;
export const TAG_LEN = 24;
/** The counter next to the composer shows once the text is this close to the limit. */
export const COUNT_FROM = 1800;

export const DEFAULT_QUERY: DiscoverQuery = { tab: "trending", period: "week", industry: "", city: "", country: "", q: "" };

const TABS: DiscoverTab[] = ["trending", "new", "all"];
const PERIODS: DiscoverPeriod[] = ["week", "month"];

/** The address parameters of a Discover query. Empty filters are left out; the period only matters for Trending. */
export function discoverParams(q: DiscoverQuery, page: number, pageSize: number): Record<string, string | undefined> {
  return {
    tab: q.tab,
    period: q.tab === "trending" ? q.period : undefined,
    industry: q.industry || undefined,
    city: q.city.trim() || undefined,
    country: q.country || undefined,
    q: q.q.trim() || undefined,
    page: String(Math.max(1, page)),
    page_size: String(Math.min(24, Math.max(1, pageSize))),
  };
}

/** The same filters as a string for the page address (so a filtered view can be shared or reloaded). */
export function queryToSearch(q: DiscoverQuery): string {
  const p = new URLSearchParams();
  const base = DEFAULT_QUERY;
  if (q.tab !== base.tab) p.set("tab", q.tab);
  if (q.tab === "trending" && q.period !== base.period) p.set("period", q.period);
  if (q.industry) p.set("industry", q.industry);
  if (q.city.trim()) p.set("city", q.city.trim());
  if (q.country) p.set("country", q.country);
  if (q.q.trim()) p.set("q", q.q.trim());
  return p.toString();
}

/** Read the filters back from an address; anything unknown falls back to the default. */
export function searchToQuery(search: string | URLSearchParams): DiscoverQuery {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const tab = p.get("tab") as DiscoverTab | null;
  const period = p.get("period") as DiscoverPeriod | null;
  const industry = p.get("industry") ?? "";
  return {
    tab: tab && TABS.includes(tab) ? tab : DEFAULT_QUERY.tab,
    period: period && PERIODS.includes(period) ? period : DEFAULT_QUERY.period,
    industry: (INDUSTRIES as readonly string[]).includes(industry) ? industry : "",
    city: (p.get("city") ?? "").slice(0, 80),
    country: /^[A-Za-z]{2}$/.test(p.get("country") ?? "") ? (p.get("country") as string).toUpperCase() : "",
    q: (p.get("q") ?? "").slice(0, 80),
  };
}

export type ConnectAction = "connect" | "cancel" | "respond" | "message";

/** What the primary button of a person card does for each state of the connection. */
export function connectAction(state: ConnectedState): ConnectAction {
  switch (state) {
    case "pending_out": return "cancel";
    case "pending_in": return "respond";
    case "connected": return "message";
    default: return "connect";
  }
}

/** Characters left, and whether the counter should show at all. */
export function charCount(text: string, max: number = MESSAGE_MAX): { used: number; left: number; show: boolean; over: boolean } {
  const used = [...text].length;
  return { used, left: max - used, show: used >= Math.min(COUNT_FROM, Math.floor(max * 0.9)), over: used > max };
}

/** A message may be sent when it has text other than spaces and is not too long. */
export function canSend(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && [...text].length <= MESSAGE_MAX;
}

/** Tags: trimmed, no leading "#", no empty or repeated ones (ignoring case), at most 5 of at most 24 characters. */
export function cleanTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#+/, "").trim().slice(0, TAG_LEN);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= TAGS_MAX) break;
  }
  return out;
}

/** The label of a Trending badge: only the top 10 carry a rank. */
export function trendingRank(rank: number | null | undefined): number | null {
  return typeof rank === "number" && rank >= 1 && rank <= 10 ? rank : null;
}
