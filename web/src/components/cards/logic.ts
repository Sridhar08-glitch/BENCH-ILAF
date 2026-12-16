// Pure helpers of the Cards gallery: totals for the welcome strip, the search and status filter, and the stable look of a card without a cover.
import type { Card } from "@/lib/types";

/** Which of the three brand gradients a card without a cover gets: stable per card, so the gallery does not flicker. */
export function coverTone(id: string): 0 | 1 | 2 {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return (h % 3) as 0 | 1 | 2;
}

/** Up to two capital letters for a person without a photo. */
export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase() || "?";
}

/** Sums that the welcome strip shows. */
export function cardTotals(cards: Card[]): { live: number; views: number; saves: number; contacts: number } {
  return cards.reduce(
    (t, c) => ({
      live: t.live + (c.status === "published" ? 1 : 0),
      views: t.views + c.stats.views,
      saves: t.saves + c.stats.saves,
      contacts: t.contacts + (c.stats.leads ?? 0),
    }),
    { live: 0, views: 0, saves: 0, contacts: 0 },
  );
}

export type StatusFilter = "all" | "published" | "draft";

/** The cards that match the search text (name, job, company or the private label) and the status filter. */
export function filterCards(cards: Card[], query: string, only: StatusFilter): Card[] {
  const q = query.trim().toLowerCase();
  return cards.filter((c) => (only === "all" || c.status === only) && (!q || `${c.name} ${c.title} ${c.company} ${c.label ?? ""}`.toLowerCase().includes(q)));
}
