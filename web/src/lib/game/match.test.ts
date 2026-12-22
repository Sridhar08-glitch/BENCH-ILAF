import { describe, expect, it } from "vitest";
import { DESIGN_COUNT, canFlip, designSrc, fill, flip, isMismatch, isWon, newGame, settle, shuffled } from "./match";

/** A deterministic "random": cycles through the given numbers. */
const seq = (...n: number[]) => { let i = 0; return () => n[i++ % n.length]; };

describe("Match the designs", () => {
  it("builds two cards of each design, in the number of pairs asked for", () => {
    for (const pairs of [6, 8] as const) {
      const g = newGame(pairs, Math.random);
      expect(g.cards).toHaveLength(pairs * 2);
      const count = new Map<number, number>();
      for (const c of g.cards) count.set(c.design, (count.get(c.design) ?? 0) + 1);
      expect(count.size).toBe(pairs);
      expect([...count.values()].every((n) => n === 2)).toBe(true);
      expect(g.cards.every((c) => c.design >= 0 && c.design < DESIGN_COUNT && !c.matched)).toBe(true);
    }
  });

  it("shuffles without losing or repeating an item", () => {
    const out = shuffled([1, 2, 3, 4, 5, 6], seq(0.1, 0.9, 0.5, 0.3, 0.7));
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("two cards of the same design match: the move counts, nothing stays up", () => {
    let g = newGame(6, Math.random);
    const a = 0, b = g.cards.findIndex((c, i) => i !== 0 && c.design === g.cards[0].design);
    g = flip(g, a);
    expect(g.moves).toBe(0);
    g = flip(g, b);
    expect(g.moves).toBe(1);
    expect(g.matched).toBe(1);
    expect(g.up).toEqual([]);
    expect(g.cards[a].matched && g.cards[b].matched).toBe(true);
  });

  it("two different cards stay up until settled, and cannot be joined by a third", () => {
    let g = newGame(6, Math.random);
    const other = g.cards.findIndex((c) => c.design !== g.cards[0].design);
    g = flip(flip(g, 0), other);
    expect(isMismatch(g)).toBe(true);
    expect(g.moves).toBe(1);
    expect(g.matched).toBe(0);
    const third = g.cards.findIndex((_, i) => i !== 0 && i !== other);
    expect(canFlip(g, third)).toBe(false);
    expect(flip(g, third)).toBe(g);
    g = settle(g);
    expect(g.up).toEqual([]);
    expect(canFlip(g, third)).toBe(true);
  });

  it("ignores a second tap on the same card, a matched card, and a position that does not exist", () => {
    let g = newGame(6, Math.random);
    g = flip(g, 0);
    expect(flip(g, 0)).toBe(g);
    expect(canFlip(g, -1)).toBe(false);
    expect(canFlip(g, 99)).toBe(false);
    const mate = g.cards.findIndex((c, i) => i !== 0 && c.design === g.cards[0].design);
    g = flip(g, mate);
    expect(canFlip(g, 0)).toBe(false);
  });

  it("is won when every pair is matched", () => {
    let g = newGame(6, Math.random);
    expect(isWon(g)).toBe(false);
    const seen = new Map<number, number>();
    g.cards.forEach((c, i) => {
      if (seen.has(c.design)) { g = flip(flip(g, seen.get(c.design)!), i); } else seen.set(c.design, i);
    });
    expect(isWon(g)).toBe(true);
    expect(g.moves).toBe(6);
  });

  it("points at the picture files and fills texts", () => {
    expect(designSrc(0)).toBe("/game/card-1.jpg");
    expect(designSrc(7)).toBe("/game/card-8.jpg");
    expect(fill("All {n} in {moves} moves, {secs}s, {x}", { n: 8, moves: 12, secs: 40 })).toBe("All 8 in 12 moves, 40s, {x}");
  });
});
