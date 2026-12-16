"use client";

// New charts of the redesigned Analytics: a KPI tile with a counting number and a drawn sparkline, a donut, a funnel and the
// world map of countries. Pure SVG/CSS (no chart library), theme tokens only, motion stops for reduced motion. Geometry is in lib/leads/view.ts.
import { useState } from "react";
import { WorldMap, type MapPin } from "@/components/app/WorldMap";
import { useI18n } from "@/lib/i18n/client";
import { donutArcs, funnel, seriesPoints, smoothPath, type FunnelStep } from "@/lib/leads/view";
import { useCountUp } from "@/lib/useCountUp";
import s from "./viz.module.css";

/** A KPI tile: label with a coloured dot, a number that counts up, the change text and a sparkline that draws itself. */
export function KpiTile({ label, icon, value, change, up, series, color }: { label: string; icon: React.ReactNode; value: number; change: string; up: boolean; series: number[]; color: string }) {
  const { number, dir } = useI18n();
  const n = useCountUp(value);
  const W = 120, H = 34;
  const pts = seriesPoints(dir === "rtl" ? [...series].reverse() : series, W, H - 4, Math.max(1, ...series));
  const d = smoothPath(pts.map((p) => ({ x: p.x, y: p.y + 2 })));
  return (
    <div className={`panel ${s.kpi}`} style={{ ["--c" as string]: color }}>
      <div className={s.kHead}><span>{label}</span><span className="chip">{icon}</span></div>
      <b>{number(n)}</b>
      <span className={`${s.kDelta} ${up ? s.up : s.dn}`}>{up ? "▲" : "▼"} {change}</span>
      {series.length > 1 ? (
        <svg className={s.spark} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className={s.sparkFill} d={`${d} L${W} ${H} L0 ${H} Z`} />
          <path className={s.sparkLine} pathLength={1} d={d} />
        </svg>
      ) : <div style={{ height: 34 }} />}
    </div>
  );
}

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** A donut with the total in the middle and a legend; hover or focus a legend row to lift its arc. */
export function Donut({ slices, label, totalLabel }: { slices: Slice[]; label: string; totalLabel: string }) {
  const { number, t } = useI18n();
  const [hot, setHot] = useState<string | null>(null);
  const R = 54;
  const total = slices.reduce((a, x) => a + x.value, 0);
  const arcs = donutArcs(slices.map((x) => x.value), R);
  const n = useCountUp(total);
  if (total === 0) return <p className="hint">{t("analytics.nothingYet")}</p>;
  return (
    <div className={s.donutWrap}>
      <div className={s.donut}>
        <svg viewBox="0 0 160 160" role="img" aria-label={label}>
          <g transform="rotate(-90 80 80)">
            {slices.map((x, i) => (
              <circle
                key={x.key} className={`${s.arc}${hot === x.key ? ` ${s.arcHot}` : ""}`} cx="80" cy="80" r={R} fill="none" strokeWidth={hot === x.key ? 26 : 22} stroke={x.color}
                style={{ ["--len" as string]: arcs[i].len, ["--gap" as string]: arcs[i].gap, ["--off" as string]: arcs[i].offset, ["--d" as string]: `${i * 0.12}s` }}
              />
            ))}
          </g>
        </svg>
        <div className={s.donutMid}><b>{number(n)}</b><small>{totalLabel}</small></div>
      </div>
      <ul className={s.legend}>
        {slices.map((x) => (
          <li key={x.key} onMouseEnter={() => setHot(x.key)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(x.key)} onBlur={() => setHot(null)} tabIndex={0}>
            <i style={{ background: x.color }} /><span>{x.label}</span><b>{number(x.value)} <small>({number(Math.round((x.value / total) * 100))}%)</small></b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The path from views to contacts: each step a bar as wide as its share of the first, with the share of the step before. */
export function Funnel({ steps, colors }: { steps: { key: string; label: string; value: number }[]; colors: string[] }) {
  const { number, t } = useI18n();
  const f: FunnelStep[] = funnel(steps);
  if (!f.length || f[0].value === 0) return <p className="hint">{t("analytics.nothingYet")}</p>;
  return (
    <ol className={s.funnel}>
      {f.map((x, i) => (
        <li key={x.key}>
          <div className={s.fRow}><span>{steps[i].label}</span><b>{number(x.value)}</b></div>
          <div className={s.fBar} aria-hidden="true"><i style={{ width: `${Math.max(2, x.pct)}%`, background: colors[i % colors.length], animationDelay: `${i * 0.12}s` }} /></div>
          {i > 0 && <small>{t("analytics.funnelOfPrev", { pct: `${number(x.ofPrev)}%` })}</small>}
        </li>
      ))}
    </ol>
  );
}

/** Countries on the world map: a pulsing pin for each country that opened a card, sized in the tooltip and listed for screen readers. */
export function CountryMap({ rows, name, label, unit }: { rows: { country: string; count: number }[]; name: (code: string) => string; label: string; unit: string }) {
  const pins: MapPin[] = rows.filter((r) => r.country && r.country !== "unknown").slice(0, 40).map((r) => ({ city: name(r.country), country: r.country, value: r.count }));
  return <WorldMap pins={pins} label={label} unit={unit} />;
}
