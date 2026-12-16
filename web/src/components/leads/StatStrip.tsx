"use client";

import { useAlive } from "@/lib/alive";
import { useI18n } from "@/lib/i18n/client";
import { useCountUp } from "@/lib/useCountUp";
import s from "./leads.module.css";

export type Tone = "orange" | "blue" | "green" | "red" | "ink";

/** Class of each tone: sets --tone for the dot, the share bar and the pills inside. */
export const TONE: Record<Tone, string> = { orange: s.tOrange, blue: s.tBlue, green: s.tGreen, red: s.tRed, ink: s.tInk };

export interface Stat {
  key: string;
  label: string;
  value: number;
  tone: Tone;
  /** Share of a total, 0 to 100: drawn as a bar under the number. Left out when there is no total. */
  share?: number;
  /** Makes the tile a toggle button (a filter); `pressed` marks the active one. */
  onClick?: () => void;
  pressed?: boolean;
}

function Tile({ stat, index }: { stat: Stat; index: number }) {
  const { number } = useI18n();
  const n = useCountUp(stat.value);
  const inner = (
    <>
      <small><i className="alive-live" style={{ ["--i" as string]: index }} aria-hidden="true" />{stat.label}</small>
      <b>{number(n)}</b>
      {stat.share !== undefined && <span className={s.share} aria-hidden="true"><i className="alive-shim" style={{ ["--i" as string]: index, ["--w" as string]: `${Math.max(0, Math.min(100, stat.share))}%` }} /></span>}
    </>
  );
  return stat.onClick ? (
    <button type="button" className={`${s.stat} ${TONE[stat.tone]}`} aria-pressed={stat.pressed} onClick={stat.onClick}>{inner}</button>
  ) : (
    <div className={`${s.stat} ${TONE[stat.tone]}`}>{inner}</div>
  );
}

/** A row of count tiles with a count-up number and a share bar. Tiles with `onClick` filter the list below. */
export function StatStrip({ stats, label }: { stats: Stat[]; label: string }) {
  const alive = useAlive<HTMLDivElement>();
  return (
    <div ref={alive} className={s.strip} role="group" aria-label={label}>
      {stats.map((x, i) => <Tile key={x.key} stat={x} index={i} />)}
    </div>
  );
}
