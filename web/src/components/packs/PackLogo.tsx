"use client";

// A company logo that is always readable: the colour logo sits on a white tile with the brand colour as a stripe under it
// (only logo.svg is guaranteed, and it is drawn in the brand colour, so it must never be put on that colour).
// When the picture does not load, the company name is written in its place.
import { useState, type CSSProperties } from "react";
import { cleanColors } from "@/lib/packs/bridge";
import type { PackColors } from "@/lib/types";
import styles from "./packs.module.css";

export function PackLogo({ logoUrl, name, colors, className, style }: { logoUrl?: string | null; name: string; colors?: Partial<PackColors>; className?: string; style?: CSSProperties }) {
  const [broken, setBroken] = useState(false);
  const c = cleanColors(colors);
  return (
    <span className={`${styles.logoBox} ${className ?? ""}`} style={{ "--stripe": c.primary, color: c.ink, ...style } as CSSProperties}>
      {logoUrl && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logoUrl} alt="" onError={() => setBroken(true)} />
        : <span className={styles.logoName}>{name}</span>}
    </span>
  );
}
