"use client";

// Views by weekday and hour: 7 rows (Monday first) of 24 cells, shaded by how busy the hour is.
import { useMemo } from "react";
import { useAlive } from "@/lib/alive";
import { busiestCell, busiestDay, heatLevel, heatMax, heatTotal, hourDate, normalizeHeatmap, weekdayDate } from "@/lib/crm/heatmap";
import { useI18n } from "@/lib/i18n/client";
import s from "./heatmap.module.css";

export function Heatmap({ data }: { data: unknown }) {
  const { t, number, tag } = useI18n();
  const alive = useAlive<HTMLDivElement>();
  const grid = useMemo(() => normalizeHeatmap(data), [data]);
  const max = heatMax(grid);
  const total = heatTotal(grid);
  const best = busiestCell(grid);
  const bestDay = busiestDay(grid);
  const fmt = useMemo(() => {
    const day = (style: "long" | "short") => (d: number) => new Intl.DateTimeFormat(tag, { weekday: style, timeZone: "UTC" }).format(weekdayDate(d));
    const hour = (h: number) => new Intl.DateTimeFormat(tag, { hour: "numeric", timeZone: "UTC" }).format(hourDate(h));
    return { long: day("long"), short: day("short"), hour };
  }, [tag]);

  if (total === 0) return <p className="hint">{t("analytics.heatEmpty")}</p>;

  return (
    <div ref={alive} className={s.wrap}>
      {best && (
        <p className={s.line} data-testid="heat-busiest">
          {t("analytics.heatBusiest", { day: fmt.long(best.day), hour: fmt.hour(best.hour), n: number(best.count) })}
          {bestDay !== null && bestDay !== best.day ? ` ${t("analytics.heatBusiestDay", { day: fmt.long(bestDay) })}` : ""}
        </p>
      )}
      <div className={s.scroll}>
        <div className={s.grid} role="table" aria-label={t("analytics.heatLabel")}>
          <span className={`${s.waveBox}`} aria-hidden="true"><i className="alive-wave" /></span>
          <div className={s.corner} aria-hidden="true" />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className={s.hourHead} role="columnheader" aria-hidden={h % 3 !== 0 ? "true" : undefined}>{h % 3 === 0 ? number(h) : ""}</span>
          ))}
          {grid.map((row, d) => (
            <div key={d} className={s.row} role="row">
              <span className={s.dayHead} role="rowheader">{fmt.short(d)}</span>
              {row.map((v, h) => {
                const label = t("analytics.heatCell", { day: fmt.long(d), hour: fmt.hour(h), n: number(v) });
                const peak = best && best.day === d && best.hour === h;
                return <span key={h} role="cell" className={peak ? `${s.cell} alive-peak` : s.cell} data-level={heatLevel(v, max)} title={label} aria-label={label} />;
              })}
            </div>
          ))}
        </div>
      </div>
      <div className={s.legend} aria-hidden="true">
        <span>{t("analytics.heatLess")}</span>
        {[0, 1, 2, 3, 4].map((l) => <i key={l} className={s.cell} data-level={l} />)}
        <span>{t("analytics.heatMore")}</span>
      </div>
    </div>
  );
}
