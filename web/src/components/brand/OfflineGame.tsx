"use client";

// "Match the designs": the small game under the buttons of the "cannot reach the service" screen. It stays closed until someone taps
// "Play while you wait". The rules are in lib/game/match.ts; this file draws the cards, counts the seconds and keeps the best score
// in this browser. The cards are BENCH's own designs with a sample name; nothing is sent anywhere.
import { useCallback, useEffect, useState } from "react";
import { designSrc, fill, flip, isMismatch, isWon, newGame, readBest, saveBest, settle, type Game, type Pairs } from "@/lib/game/match";
import type { BenchTexts } from "./texts";
import s from "./match.module.css";

/** How long two cards that do not match stay up before they turn back. */
const MISMATCH_MS = 850;

export function OfflineGame({ tx }: { tx: BenchTexts }) {
  const [open, setOpen] = useState(false);
  const [pairs, setPairs] = useState<Pairs>(8);
  const [game, setGame] = useState<Game | null>(null);
  const [secs, setSecs] = useState(0);
  const [best, setBest] = useState(0);

  const start = useCallback((p: Pairs) => {
    setPairs(p);
    setGame(newGame(p, Math.random));
    setSecs(0);
    setBest(readBest(p));
  }, []);

  const won = game ? isWon(game) : false;
  const started = !!game && (game.moves > 0 || game.up.length > 0);

  // the clock runs from the first card until the last pair is found
  useEffect(() => {
    if (!started || won) return;
    const id = window.setInterval(() => setSecs((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [started, won]);

  // two different cards turn back after a moment
  useEffect(() => {
    if (!game || !isMismatch(game)) return;
    const id = window.setTimeout(() => setGame((g) => (g ? settle(g) : g)), MISMATCH_MS);
    return () => window.clearTimeout(id);
  }, [game]);

  // a finished game may set a new best score
  useEffect(() => {
    if (game && won) setBest(saveBest(game.pairs, game.moves));
  }, [game, won]);

  if (!open) {
    return (
      <div className={s.wrap} data-bench-game>
        <button type="button" className={s.play} onClick={() => { setOpen(true); start(8); }}>
          <span className={s.dots} aria-hidden="true"><i /><i /><i /></span>
          {tx.playLabel}
        </button>
      </div>
    );
  }
  if (!game) return null;

  return (
    <div className={s.wrap} data-bench-game>
      <div className={s.game}>
        <div className={s.modes}>
          <div className={s.seg} role="group" aria-label={tx.playLabel}>
            <button type="button" aria-pressed={pairs === 6} onClick={() => start(6)}>{tx.easyLabel}</button>
            <button type="button" aria-pressed={pairs === 8} onClick={() => start(8)}>{tx.fullLabel}</button>
          </div>
          <button type="button" className={s.ghost} onClick={() => start(pairs)}>{tx.newGame}</button>
        </div>
        <div className={s.stats}>
          <span>{tx.movesWord}: <b>{game.moves}</b></span>
          <span>{tx.timeWord}: <b>{secs}</b></span>
          <span>{tx.bestWord}: <b>{best || "–"}</b></span>
        </div>
        <div className={s.grid}>
          {game.cards.map((c, i) => {
            const up = game.up.includes(i) || c.matched;
            return (
              <button
                key={i}
                type="button"
                className={s.tile}
                data-up={up}
                data-done={c.matched}
                aria-label={up ? tx.cardFace : fill(tx.cardBack, { n: i + 1 })}
                onClick={() => setGame((g) => (g ? flip(g, i) : g))}
              >
                <span className={s.in}>
                  <span className={s.back} aria-hidden="true"><span className={s.d}><i /><i /><i /></span></span>
                  <span className={s.face} aria-hidden="true"><img src={designSrc(c.design)} alt="" decoding="async" /></span>
                </span>
              </button>
            );
          })}
        </div>
        {won ? (
          <div className={s.win} role="status">
            <span>{fill(tx.winText, { n: game.pairs, moves: game.moves, secs })}</span>
            <button type="button" className={s.again} onClick={() => start(pairs)}>{tx.playAgain}</button>
          </div>
        ) : (
          <p className={s.hint}>{tx.playHint}</p>
        )}
      </div>
    </div>
  );
}
