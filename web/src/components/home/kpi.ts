// Pure helpers of the Home numbers: the drawn sparkline of a KPI card, the greeting by time of day, the cards shown in
// the welcome collage and the contact chips of the activity strip.
import type { Card, Lead } from "@/lib/types";

export interface SparkShape {
  /** the line, as an SVG path */
  line: string;
  /** the same line closed down to the bottom, for the soft fill under it */
  area: string;
  /** the last point, where the dot sits */
  last: { x: number; y: number } | null;
}

/**
 * The sparkline of a series in a `w` by `h` box, with `pad` of room around it. In a right-to-left language the time runs
 * from right to left, as in the app's other charts. Fewer than two points give no shape.
 */
export function sparkShape(data: number[], w = 100, h = 32, pad = 3, rtl = false): SparkShape {
  if (data.length < 2) return { line: "", area: "", last: null };
  const max = Math.max(...data);
  const min = Math.min(...data);
  const span = max - min || 1;
  const x = (i: number) => {
    const v = (w * i) / (data.length - 1);
    return rtl ? w - v : v;
  };
  const y = (v: number) => (max === min ? h / 2 : h - pad - ((h - 2 * pad) * (v - min)) / span);
  const pts = data.map((v, i) => [x(i), y(v)] as const);
  const f = (n: number) => n.toFixed(1);
  const line = `M${pts.map(([px, py]) => `${f(px)} ${f(py)}`).join(" L")}`;
  const first = pts[0];
  const last = pts[pts.length - 1];
  return { line, area: `${line} L${f(last[0])} ${h} L${f(first[0])} ${h}Z`, last: { x: last[0], y: last[1] } };
}

export type DayPart = "morning" | "afternoon" | "evening";

/** The greeting to use for an hour of the day (0 to 23). */
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

export interface CollageCard {
  id: string;
  name: string;
  cover: string | null;
  photo: string | null;
  /** 0 to 2: which of the three drawn backgrounds a card without a cover gets */
  tint: number;
}

/** Up to `max` cards for the welcome collage: the ones with a picture first, then the others, in their own order. */
export function collageCards(cards: Pick<Card, "id" | "name" | "cover_url" | "photo_url">[], max = 3): CollageCard[] {
  const withPicture = cards.filter((c) => c.cover_url || c.photo_url);
  const without = cards.filter((c) => !(c.cover_url || c.photo_url));
  return [...withPicture, ...without].slice(0, max).map((c, i) => ({ id: c.id, name: c.name, cover: c.cover_url ?? null, photo: c.photo_url ?? null, tint: i % 3 }));
}

/** Two capital letters from a name ("Noura Al-Kuwari" gives "NA"); "?" for an empty name. */
export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase() || "?";
}

export interface ContactChip {
  id: string;
  name: string;
  initials: string;
  source: string;
}

/** The recent contacts for the activity strip, newest first, only those that have a name, at most `max`. */
export function contactChips(leads: Pick<Lead, "id" | "name" | "company" | "created_at">[], max = 8): ContactChip[] {
  return [...leads]
    .filter((l) => l.name.trim() !== "")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, max)
    .map((l) => ({ id: l.id, name: l.name.trim(), initials: initialsOf(l.name), source: l.company?.trim() ?? "" }));
}
