// Small pure helpers of the staff console's look: company initials for the tile, how full the seats are and the tone of that meter.

/** Up to two capital letters for a company tile ("Pearl Studio" -> "PS", "Acme" -> "AC"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? Array.from(words[0]).slice(0, 2) : [Array.from(words[0])[0], Array.from(words[1])[0]];
  return letters.join("").toUpperCase();
}

const TILES = [
  "linear-gradient(135deg, #FF6B35, #FF9A6B)",
  "linear-gradient(135deg, #3B82F6, #60A5FA)",
  "linear-gradient(135deg, #10B981, #34D399)",
] as const;

/** One of the three brand gradients for a company tile, always the same for the same name. */
export function tileColour(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILES[h % TILES.length];
}

/** How many companies sit in each country (rows without a country are left out), biggest first. */
export function countryCounts(rows: readonly { country?: string | null }[]): { country: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) if (r.country) m.set(r.country, (m.get(r.country) ?? 0) + 1);
  return [...m.entries()].map(([country, count]) => ({ country, count })).sort((a, b) => b.count - a.count || a.country.localeCompare(b.country));
}

/** The share of seats taken, 0 to 100 (an empty or missing total is 0). */
export function seatPercent(used: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / total) * 100)));
}

/** Meter tone: "bad" at 100%, "warn" from 90%, otherwise "ok". */
export function seatTone(used: number, total: number): "ok" | "warn" | "bad" {
  const p = seatPercent(used, total);
  return p >= 100 ? "bad" : p >= 90 ? "warn" : "ok";
}
