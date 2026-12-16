"use client";

import { countryXY } from "@/lib/geo/project";
import { WORLD } from "@/lib/geo/world";
import styles from "./worldmap.module.css";

export interface MapPin {
  /** A city name from WORLD.cities (for example "Doha"). Unknown names are skipped. */
  city: string;
  /** Alternative to a known city: a country code (QA, GB...) pinned at its representative point, shown under `city` as its label. */
  country?: string;
  /** The number shown in the tooltip and the list for screen readers (taps, sign-ins, companies). */
  value?: number;
  /** Which of the three brand colours the pin uses. Default: cycles through them. */
  tone?: "orange" | "blue" | "green" | "red";
}

/**
 * The world map of the dashboard: real country outlines (Natural Earth), a dot grid on land and pulsing pins at real
 * city positions. Decorative graphic with a text alternative: `label` names it and the pins are listed for screen readers.
 * Motion (pulsing rings) stops for people who prefer reduced motion. Colours come from the theme tokens, so it works in dark.
 */
export function WorldMap({ pins, label, unit = "", className = "" }: { pins: MapPin[]; label: string; unit?: string; className?: string }) {
  const placed = pins
    .map((p, i) => ({ p, xy: p.country ? countryXY(p.country) : WORLD.cities[p.city], i }))
    .filter((x): x is { p: MapPin; xy: [number, number]; i: number } => !!x.xy);
  const tones = ["orange", "blue", "green"] as const;
  return (
    <figure className={`${styles.map} ${className}`}>
      <svg viewBox={`0 0 ${WORLD.w} ${WORLD.h}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
        <path className={styles.land} d={WORLD.land} />
        <g className={styles.dots}>
          {WORLD.dots.map((d, i) => (
            <circle key={i} cx={d[0]} cy={d[1]} r="1.8" />
          ))}
        </g>
        {placed.map(({ p, xy, i }) => {
          const tone = p.tone ?? tones[i % 3];
          const text = `${p.city}${p.value !== undefined ? `: ${p.value}${unit}` : ""}`;
          return (
            <g key={p.city} className={`${styles.pin} ${styles[tone]}`} transform={`translate(${xy[0]} ${xy[1]})`} style={{ animationDelay: `${(i % 8) * 0.35}s` }} tabIndex={0}>
              <title>{text}</title>
              <circle className={styles.ring} r="7" />
              <circle className={`${styles.ring} ${styles.ring2}`} r="7" />
              <circle className={styles.core} r="5" />
            </g>
          );
        })}
      </svg>
      <figcaption className="sr-only">
        <ul>
          {placed.map(({ p }) => (
            <li key={p.city}>{`${p.city}${p.value !== undefined ? `: ${p.value}${unit}` : ""}`}</li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
