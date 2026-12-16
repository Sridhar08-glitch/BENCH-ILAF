"use client";

import { useEffect, useState } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import { useAlive } from "@/lib/alive";
import { useCountUp } from "@/lib/useCountUp";
import s from "./account.module.css";

/**
 * The banner at the top of the redesigned account screens (Directory, Activity, Plan and billing, Settings, Help):
 * a dark panel with the three BENCH colours drifting behind a heading, a line of text, optional actions and optional rings.
 * It renders the page's one <h1>, like PageHead does.
 */
export function AccountHero({ title, sub, actions, side, facts }: { title: string; sub?: string; actions?: React.ReactNode; side?: React.ReactNode; facts?: React.ReactNode }) {
  return (
    <section className={s.hero} aria-labelledby="account-hero-title">
      <span className={`${s.blob} ${s.b1}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b2}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b3}`} aria-hidden="true" />
      <div>
        <span className={s.dots}><BrandDots size="m" hop /></span>
        <h1 id="account-hero-title">{title}</h1>
        {sub && <p>{sub}</p>}
        {facts && <div className={s.facts}>{facts}</div>}
        {actions && <div className={s.heroActs}>{actions}</div>}
      </div>
      {side && <div className={s.heroSide}>{side}</div>}
    </section>
  );
}

/** A small pill of the hero's fact row: a coloured dot and a short text. */
export function Fact({ tone = "ok", children }: { tone?: "ok" | "warn" | "bad"; children: React.ReactNode }) {
  return (
    <span className={`${s.fact} ${tone === "ok" ? s.factOk : tone === "warn" ? s.factWarn : s.factBad}`}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * A ring that fills to used / total, with the used number counting up in the middle. Drawn with SVG so it is crisp and
 * works in both themes. `on` chooses the colour from the three BENCH dots; `light` is for use on a normal (not dark) surface.
 */
export function UsageRing({ used, total, label, on = "orange", light = false }: { used: number; total: number; label: string; on?: "orange" | "blue" | "green"; light?: boolean }) {
  const shown = useCountUp(used, 1000);
  const alive = useAlive<HTMLDivElement>();
  const r = 44;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, used / total) : 0;
  const [on1, setOn1] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOn1(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const len = on1 ? c * frac : 0;
  const tone = on === "orange" ? s.ringOrange : on === "blue" ? s.ringBlue : s.ringGreen;
  return (
    <div ref={alive} className={`${s.ring} ${tone}${light ? ` ${s.ringLight}` : ""}`} role="img" aria-label={`${label}: ${used} / ${total}`}>
      <svg viewBox="0 0 112 112" aria-hidden="true">
        <circle className={s.track} cx="56" cy="56" r={r} />
        <circle className={`${s.fill} alive-fade`} cx="56" cy="56" r={r} strokeDasharray={`${len} ${c - len}`} />
      </svg>
      <div className={s.ringBody}>
        <b className="alive-number">{shown}</b>
        <small>{label}</small>
      </div>
    </div>
  );
}
