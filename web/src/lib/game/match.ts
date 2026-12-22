// "Match the designs", the small game on the "cannot reach the service" screen. The rules are plain functions (no React, no clock, no
// randomness of their own), so they can be tested; the screen only draws them. The cards are BENCH's own designs
// (web/public/game/card-1.jpg ... card-8.jpg), shown with a sample name, never a real company.
export const DESIGN_COUNT = 8;
export type Pairs = 6 | 8;

/** The picture of one design. */
export const designSrc = (design: number) => `/game/card-${design + 1}.jpg`;

export interface Card {
  /** Which design this card shows (0 to DESIGN_COUNT - 1); two cards share each design. */
  design: number;
  matched: boolean;
}

export interface Game {
  cards: Card[];
  /** The positions of the cards turned up now (zero, one or two). */
  up: number[];
  moves: number;
  matched: number;
  pairs: Pairs;
}

/** Fisher-Yates with a caller-given `rand` in [0, 1) (Math.random in the game, a fixed list in tests). */
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A new game: `pairs` different designs picked at random, two cards of each, shuffled. */
export function newGame(pairs: Pairs, rand: () => number): Game {
  const designs = shuffled(Array.from({ length: DESIGN_COUNT }, (_, i) => i), rand).slice(0, pairs);
  const cards = shuffled([...designs, ...designs], rand).map((design) => ({ design, matched: false }));
  return { cards, up: [], moves: 0, matched: 0, pairs };
}

/** Can this position be turned up now? Not when two are already up, when it is up, or when it is already matched. */
export const canFlip = (g: Game, i: number) => i >= 0 && i < g.cards.length && g.up.length < 2 && !g.up.includes(i) && !g.cards[i].matched;

/** Turn one card up. When it is the second one, the move is counted and the pair is matched or left for `settle` to turn back. */
export function flip(g: Game, i: number): Game {
  if (!canFlip(g, i)) return g;
  const up = [...g.up, i];
  if (up.length < 2) return { ...g, up };
  const [a, b] = up;
  const same = g.cards[a].design === g.cards[b].design;
  const cards = same ? g.cards.map((c, k) => (k === a || k === b ? { ...c, matched: true } : c)) : g.cards;
  return { ...g, cards, up: same ? [] : up, moves: g.moves + 1, matched: g.matched + (same ? 1 : 0) };
}

/** Two cards that do not match stay up for a moment; then this turns them back. */
export const settle = (g: Game): Game => (g.up.length === 2 ? { ...g, up: [] } : g);

export const isWon = (g: Game) => g.matched === g.pairs;
/** A pair of cards is showing that does not match (the screen waits, then calls `settle`). */
export const isMismatch = (g: Game) => g.up.length === 2;

/** The best (fewest) moves per mode, kept in the browser. Reads and writes are guarded: storage can be missing or full. */
const KEY = "bench:match:best";
export function readBest(pairs: Pairs): number {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, unknown>;
    const n = Number(all[String(pairs)]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
export function saveBest(pairs: Pairs, moves: number): number {
  const best = readBest(pairs);
  if (best && best <= moves) return best;
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, number>;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [String(pairs)]: moves }));
  } catch {
    /* storage unavailable: the best score just is not kept */
  }
  return moves;
}

/** Fills "{n}", "{moves}" and "{secs}" in a text. */
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
