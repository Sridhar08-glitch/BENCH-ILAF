"use client";

// One number card of Home: the label with its brand dot, the figure counting up, the change against the previous period and
// a drawn sparkline (when there is a series). The soft light under the pointer follows the mouse.
import { useCountUp } from "@/lib/useCountUp";
import { useI18n } from "@/lib/i18n/client";
import { sparkShape } from "./kpi";
import s from "./home.module.css";

export function KpiCard({ label, value, change, up, series, color, icon }: {
  label: string;
  value: number;
  /** the change text ("+12.5%"), already formatted */
  change: string;
  up: boolean;
  series: number[];
  color: string;
  icon: React.ReactNode;
}) {
  const { t, number, dir } = useI18n();
  const shown = useCountUp(value);
  const shape = sparkShape(series.slice(-12), 100, 32, 3, dir === "rtl");
  return (
    <div
      className={`panel ${s.kpi}`}
      style={{ ["--c" as string]: color }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      <div className={s.kHead}><span><i />{label}</span><span className="chip">{icon}</span></div>
      <b className={s.kNum} aria-label={number(value)}>{number(shown)}</b>
      <span className={`${s.kDelta} ${up ? s.up : s.dn}`}>{up ? "▲" : "▼"} {t("dash.vsPrevious", { change })}</span>
      {shape.last ? (
        <div className={s.sparkWrap} aria-hidden="true">
          <svg className={s.spark} viewBox="0 0 100 32" preserveAspectRatio="none">
            <path className={s.area} d={shape.area} />
            <path className={s.line} pathLength={1} d={shape.line} />
          </svg>
          {/* the x position is already mirrored for right-to-left, so it is placed with a physical offset on purpose */}
          <i className={s.end} style={{ left: `${shape.last.x}%`, top: `${(shape.last.y / 32) * 100}%` }} />
        </div>
      ) : (
        <div className={s.sparkSpace} />
      )}
    </div>
  );
}
