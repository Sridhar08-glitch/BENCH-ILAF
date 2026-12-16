"use client";

// The map of where people open the card: World, Continents, Gulf or one Country, shaded by a metric, with a details panel for the
// region you pick (beside the map, or a bottom sheet on a phone). The outlines load on demand (they are about 200 KB) and the
// logic (colours, zoom, selection, search) lives in lib/geo/geomap.ts.
import { memo, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import type { CountryRow } from "@/lib/types";
import type { CountryShapeRaw } from "@/lib/geo/countries";
import { CONTINENTS, GCC, GULF_NEIGHBOURS, continentOf, type ContinentKey } from "@/lib/geo/continents";
import {
  INITIAL_STATE, METRICS, MODES, WORLD_BOX, colorStep, continentTotals, countryName, flagEmoji, hasDetail, isTiny, mapReducer, metricValue, mixBox,
  normalizeRows, stepStarts, unionBox, viewBoxFor, STEPS, detailsOpen, type Box, type MapMode, type MetricKey, type PickerItem,
} from "@/lib/geo/geomap";
import { CONTINENT_LABEL, ContinentDetails, CountryDetails, CountryPicker, METRIC_LABEL, RankList, Sheet, type ListItem, type PanelData } from "./GeoPanel";
import s from "./geomap.module.css";

type Shape = CountryShapeRaw & { continent: ContinentKey | null };

const MODE_LABEL: Record<MapMode, MessageKey> = {
  world: tk("analytics.geoModeWorld"), continents: tk("analytics.geoModeContinents"), gulf: tk("analytics.geoModeGulf"), country: tk("analytics.geoModeCountry"),
};
const ZOOM_MS = 600;
const VB = (b: Box) => b.map((n) => Math.round(n * 100) / 100).join(" ");

function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 720px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

function useShapes(): Shape[] | null {
  const [shapes, setShapes] = useState<Shape[] | null>(null);
  useEffect(() => {
    let off = false;
    import("@/lib/geo/countries").then((m) => {
      if (!off) setShapes(m.COUNTRY_SHAPES.map((c) => ({ ...c, continent: continentOf(c.iso2) })));
    });
    return () => {
      off = true;
    };
  }, []);
  return shapes;
}

interface RegionProps {
  shapes: Shape[];
  mode: MapMode;
  steps: Map<string, number>;
  contSteps: Record<string, number>;
  selected: string | null;
  continent: ContinentKey | null;
  vbw: number;
  label: (code: string) => string;
  regionLabel: (code: string) => string;
  continentLabel: (k: ContinentKey) => string;
  onCountry: (code: string) => void;
  onContinent: (k: ContinentKey) => void;
  markers: Set<string>;
  fine: boolean;
}

function activate(fn: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };
}

/** The drawn regions. Memoised: it only redraws when the data, the mode or the selection change, not on every frame of the zoom. */
const Regions = memo(function Regions(p: RegionProps) {
  const { shapes, mode, steps, selected, continent, vbw } = p;
  const dOf = (c: Shape) => (p.fine && c.dd ? c.dd : c.d);
  const shown = mode === "gulf" ? shapes.filter((c) => GCC.includes(c.iso2) || GULF_NEIGHBOURS.includes(c.iso2)) : shapes;
  const mark = vbw * (mode === "gulf" ? 0.014 : 0.0048);

  if (mode === "continents") {
    return (
      <>
        {CONTINENTS.map((k) => {
          const step = p.contSteps[k] ?? 0;
          const on = continent === k;
          return (
            <g
              key={k}
              className={`${s.cont} ${s[`s${step}`]} ${on ? s.on : ""} ${continent && !on ? s.faded : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={p.continentLabel(k)}
              onClick={() => p.onContinent(k)}
              onKeyDown={activate(() => p.onContinent(k))}
            >
              {shapes.filter((c) => c.continent === k).map((c) => <path key={c.iso2} d={c.d} />)}
            </g>
          );
        })}
      </>
    );
  }

  return (
    <>
      {shown.map((c) => {
        const step = steps.get(c.iso2) ?? 0;
        const isSel = selected === c.iso2;
        const gcc = GCC.includes(c.iso2);
        const marked = p.markers.has(c.iso2);
        const interactive = !marked && (mode !== "gulf" || gcc);
        const dim = (mode === "country" && selected && !isSel) || (mode === "gulf" && !gcc);
        const cls = `${s.region} ${s[`s${dim ? 0 : step}`]} ${isSel ? s.sel : ""} ${dim ? s.dim : ""} ${interactive ? s.hit : ""}`;
        if (!interactive) return <path key={c.iso2} className={cls} d={dOf(c)} aria-hidden="true" />;
        const focusable = step > 0 || (mode === "gulf" && gcc) || isSel;
        return (
          <path
            key={c.iso2}
            className={cls}
            d={dOf(c)}
            role="button"
            tabIndex={focusable ? 0 : -1}
            aria-pressed={isSel}
            aria-label={p.regionLabel(c.iso2)}
            onClick={() => p.onCountry(c.iso2)}
            onKeyDown={activate(() => p.onCountry(c.iso2))}
          >
            <title>{p.regionLabel(c.iso2)}</title>
          </path>
        );
      })}
      {shown.filter((c) => p.markers.has(c.iso2)).map((c) => {
        const step = steps.get(c.iso2) ?? 0;
        const isSel = selected === c.iso2;
        return (
          <circle
            key={`m-${c.iso2}`}
            className={`${s.marker} ${s[`s${step}`]} ${isSel ? s.sel : ""}`}
            cx={c.centroid[0]}
            cy={c.centroid[1]}
            r={mark}
            role="button"
            tabIndex={step > 0 || mode === "gulf" || isSel ? 0 : -1}
            aria-pressed={isSel}
            aria-label={p.regionLabel(c.iso2)}
            onClick={() => p.onCountry(c.iso2)}
            onKeyDown={activate(() => p.onCountry(c.iso2))}
          >
            <title>{p.regionLabel(c.iso2)}</title>
          </circle>
        );
      })}
    </>
  );
});

/**
 * `variant` "full" is the map with everything; "idle" is only the greyed outline (an empty state draws over it); "locked" is the full map
 * with example rows, which the caller blurs. The last two are not interactive. `unknown` is the number of visits without a country.
 */
export function GeoMap({ rows, title, className = "", variant = "full", unknown: unknownCount }: { rows: CountryRow[]; title?: string; className?: string; variant?: "full" | "idle" | "locked"; unknown?: number }) {
  const { t, number, tag } = useI18n();
  const uid = useId();
  const headingId = `${uid}-geo-h`;
  const shapes = useShapes();
  const phone = usePhone();
  const [metric, setMetric] = useState<MetricKey>("views");
  const [state, dispatch] = useReducer(mapReducer, INITIAL_STATE);
  const { mode, country, continent } = state;

  const { byCode, unknown: unknownRow } = useMemo(() => normalizeRows(rows), [rows]);
  const unknownN = unknownCount ?? unknownRow?.count ?? 0;
  const idle = variant === "idle";
  const detail = useMemo(() => hasDetail(rows), [rows]);
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([tag], { type: "region" });
    } catch {
      return null;
    }
  }, [tag]);
  const fallback = useMemo(() => new Map((shapes ?? []).map((c) => [c.iso2, c.name])), [shapes]);
  const name = useCallback((code: string) => (code === "unknown" ? t("analytics.unknown") : countryName(code, tag, fallback.get(code), names)), [t, tag, fallback, names]);
  const metricName = t(METRIC_LABEL[metric]);
  const lower = metricName.toLocaleLowerCase(tag);
  const data: PanelData = useMemo(() => ({ byCode, metric, name }), [byCode, metric, name]);

  // ---- colours
  const contTotals = useMemo(() => continentTotals(byCode, metric), [byCode, metric]);
  const maxCountry = useMemo(() => Math.max(0, ...[...byCode.values()].map((r) => metricValue(r, metric))), [byCode, metric]);
  const maxCont = Math.max(0, ...CONTINENTS.map((k) => contTotals[k].total));
  const max = mode === "continents" ? maxCont : maxCountry;
  const steps = useMemo(() => new Map([...byCode].map(([code, r]) => [code, colorStep(metricValue(r, metric), maxCountry)])), [byCode, metric, maxCountry]);
  const contSteps = useMemo(() => Object.fromEntries(CONTINENTS.map((k) => [k, colorStep(contTotals[k].total, maxCont)])), [contTotals, maxCont]);

  // ---- zoom
  const shape = country ? shapes?.find((c) => c.iso2 === country) ?? null : null;
  const target: Box = useMemo(() => {
    if (!shapes) return WORLD_BOX;
    if (mode === "gulf") {
      const boxes = shapes.filter((c) => GCC.includes(c.iso2)).map((c) => c.bbox as Box);
      return boxes.length ? viewBoxFor(unionBox(boxes), { pad: 0.18, aspect: 2 }) : WORLD_BOX;
    }
    if (mode === "country" && shape) return viewBoxFor(shape.bbox, { pad: 0.45, minWidth: 30, aspect: 2 });
    return WORLD_BOX;
  }, [shapes, mode, shape]);
  const svgRef = useRef<SVGSVGElement>(null);
  const current = useRef<Box>(WORLD_BOX);
  const first = useRef(true);
  const key = target.join(",");
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const set = (b: Box) => {
      current.current = b;
      svg.setAttribute("viewBox", VB(b));
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (first.current || reduce) {
      first.current = false;
      set(target);
      return;
    }
    const from = current.current;
    const started = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - started) / ZOOM_MS);
      const e = p < 0.5 ? 4 * p * p * p : 1 - ((-2 * p + 2) ** 3) / 2;
      set(mixBox(from, target, e));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!shapes]);
  const vbw = target[2];

  // ---- selection
  const pickCountry = useCallback((code: string) => dispatch({ type: "country", code }), []);
  const pickContinent = useCallback((k: ContinentKey) => dispatch({ type: "continent", key: k }), []);
  const regionLabel = useCallback(
    (code: string) => {
      const row = byCode.get(code);
      return metricValue(row, metric) > 0 ? t("analytics.geoRegion", { name: name(code), metric: metricName, n: number(metricValue(row, metric)) }) : t("analytics.geoRegionNone", { name: name(code) });
    },
    [byCode, metric, name, t, number, metricName],
  );
  const continentLabel = useCallback(
    (k: ContinentKey) => t("analytics.geoContinentRegion", { name: t(CONTINENT_LABEL[k]), metric: metricName, n: number(contTotals[k].total) }),
    [t, metricName, number, contTotals],
  );

  // tiny countries are drawn with a circle so they can be tapped: the ones with data (and the Gulf states in Gulf mode)
  const markers = useMemo(() => {
    const m = new Set<string>();
    if (!shapes) return m;
    for (const c of shapes) {
      if (!c.tiny) continue;
      if (mode === "world" && metricValue(byCode.get(c.iso2), metric) > 0) m.add(c.iso2);
      // in the Gulf the outlines are big enough, except the smallest island state
      if (mode === "gulf" && GCC.includes(c.iso2) && Math.max(c.bbox[2] - c.bbox[0], c.bbox[3] - c.bbox[1]) / target[2] < 0.025) m.add(c.iso2);
      if (mode === "country" && (c.iso2 === country || metricValue(byCode.get(c.iso2), metric) > 0)) m.add(c.iso2);
    }
    return m;
  }, [shapes, mode, byCode, metric, country, target]);

  // ---- the picker of Country mode
  const pickerItems: PickerItem[] = useMemo(() => {
    const list = shapes ?? [];
    return list.map((c) => ({ code: c.iso2, name: name(c.iso2), alt: [c.name, c.iso2], value: metricValue(byCode.get(c.iso2), metric) }));
  }, [shapes, name, byCode, metric]);

  const open = detailsOpen(state);
  const countryOnly = mode === "country" && !!country;
  const headingTarget = `${headingId}-${country ?? continent ?? "x"}`;

  function details(inSheet: boolean) {
    const close = inSheet ? () => dispatch({ type: "clear" }) : undefined;
    if (country) {
      const cont = continentOf(country);
      const backToContinent = mode === "continents" && continent && cont === continent;
      return (
        <CountryDetails
          code={country}
          data={data}
          headingId={headingTarget}
          onClose={close}
          onShow={mode !== "country" ? () => dispatch({ type: "show", code: country }) : undefined}
          onWorld={() => dispatch({ type: "world" })}
          onBack={backToContinent ? () => dispatch({ type: "clear" }) : undefined}
          backLabel={backToContinent ? t("analytics.geoBackTo", { name: t(CONTINENT_LABEL[continent!]) }) : undefined}
        />
      );
    }
    if (mode === "continents" && continent) {
      return <ContinentDetails continent={continent} data={data} headingId={headingTarget} onClose={close} onPick={pickCountry} onBack={() => dispatch({ type: "world" })} />;
    }
    return null;
  }

  function overview() {
    if (mode === "world") {
      const items: ListItem[] = [...byCode.values()]
        .filter((r) => metricValue(r, metric) > 0)
        .sort((a, b) => metricValue(b, metric) - metricValue(a, metric))
        .slice(0, 8)
        .map((r) => ({ key: r.country, label: name(r.country), flag: flagEmoji(r.country), value: metricValue(r, metric), onPick: () => pickCountry(r.country) }));
      return <RankList title={t("analytics.geoTopList", { metric: lower })} items={items} empty={t("dash.chartNoData")} />;
    }
    if (mode === "continents") {
      const items: ListItem[] = CONTINENTS.map((k) => ({ key: k, label: t(CONTINENT_LABEL[k]), value: contTotals[k].total, onPick: () => pickContinent(k) })).sort((a, b) => b.value - a.value);
      return <RankList title={t("analytics.geoContinentList", { metric: lower })} items={items} />;
    }
    if (mode === "gulf") {
      const items: ListItem[] = GCC.map((c) => ({ key: c, label: name(c), flag: flagEmoji(c), value: metricValue(byCode.get(c), metric), onPick: () => pickCountry(c) })).sort((a, b) => b.value - a.value);
      return <RankList title={t("analytics.geoGulfList", { metric: lower })} items={items} />;
    }
    return <p className="hint">{t("analytics.geoPickerHint")}</p>;
  }

  const legendStarts = stepStarts(max);
  const showTiny = countryOnly && shape && isTiny(shape.bbox);

  return (
    <div
      className={`${s.geo} ${idle ? s.idleMap : ""} ${className}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) dispatch({ type: "clear" });
      }}
    >
      {!idle && <div className={s.top}>
        {title && <h2 className={s.title}>{title}</h2>}
        <div className={s.seg} role="group" aria-label={t("analytics.geoModes")}>
          {MODES.map((m) => (
            <button key={m} type="button" className={s.segBtn} aria-pressed={mode === m} onClick={() => dispatch({ type: "mode", mode: m })}>
              {t(MODE_LABEL[m])}
            </button>
          ))}
        </div>
      </div>}
      {!idle && <div className={s.chips} role="group" aria-label={t("analytics.geoMetrics")}>
        {METRICS.map((m) => (
          <button key={m} type="button" className={s.chip} aria-pressed={metric === m} disabled={!detail && m !== "views"} onClick={() => setMetric(m)}>
            {t(METRIC_LABEL[m])}
          </button>
        ))}
      </div>}
      {!idle && !detail && rows.length > 0 && <p className="hint">{t("analytics.geoMoreAfterUpdate")}</p>}
      {!idle && mode === "country" && <CountryPicker items={pickerItems} selected={country} onPick={pickCountry} />}

      <div className={s.body}>
        <div className={s.mapCol}>
          <figure className={s.fig}>
            {shapes ? (
              <svg
                ref={svgRef}
                className={s.svg}
                viewBox={VB(WORLD_BOX)}
                role="group"
                aria-label={t("analytics.geoMapLabel", { metric: lower })}
                preserveAspectRatio="xMidYMid meet"
              >
                <rect className={s.sea} x={-2000} y={-2000} width={5000} height={5000} onClick={() => dispatch({ type: "clear" })} />
                <Regions
                  shapes={shapes}
                  mode={mode}
                  steps={steps}
                  contSteps={contSteps}
                  selected={country}
                  continent={continent}
                  vbw={vbw}
                  label={name}
                  regionLabel={regionLabel}
                  continentLabel={continentLabel}
                  onCountry={pickCountry}
                  onContinent={pickContinent}
                  markers={markers}
                  fine={vbw < 260}
                />
                {mode === "gulf" && <GulfLabels shapes={shapes} name={name} vbw={vbw} target={target} />}
                {mode === "country" && shape && (
                  <g className={s.labels} aria-hidden="true">
                    {showTiny && <circle className={s.halo} cx={shape.centroid[0]} cy={shape.centroid[1]} r={vbw * 0.045} />}
                    <text x={(shape.bbox[0] + shape.bbox[2]) / 2} y={shape.bbox[3] + vbw * 0.05} fontSize={vbw * 0.034} textAnchor="middle">{name(shape.iso2)}</text>
                  </g>
                )}
              </svg>
            ) : (
              <div className={s.skeleton} role="status" aria-label={t("analytics.geoLoading")} />
            )}
          </figure>
          {showTiny && <p className={`hint ${s.note}`} role="note">{t("analytics.geoTooSmall", { name: name(country!) })}</p>}
          {!idle && <div className={s.legendRow}>
            <div className={s.legend} role="img" aria-label={t("analytics.geoLegend", { metric: lower })}>
              <span>{t("analytics.geoLegendFew")}</span>
              <span className={s.scale} aria-hidden="true">
                {Array.from({ length: STEPS }, (_, i) => (
                  <i key={i} className={s[`s${i + 1}`]} title={legendStarts[i] ? `≥ ${number(legendStarts[i])}` : undefined} />
                ))}
              </span>
              <span>{t("analytics.geoLegendMore")}{max > 0 && <> <bdi>{number(max)}</bdi></>}</span>
            </div>
            <div className={s.legend} aria-hidden="true">
              <span className={s.scale}><i className={s.s0} /></span>
              <span>{t("analytics.geoLegendNone")}</span>
            </div>
          </div>}
          {!idle && unknownN > 0 && <p className={`hint ${s.note}`}>{t("analytics.geoUnknownNote", { n: number(unknownN) })}</p>}
        </div>

        {!idle && (
          <aside className={s.side}>
            {open && !phone ? details(false) : overview()}
          </aside>
        )}
      </div>

      {open && phone && (
        <Sheet labelledBy={headingTarget} onClose={() => dispatch({ type: "clear" })}>
          {details(true)}
        </Sheet>
      )}

      {!idle && <div className="sr-only"><table>
        <caption>{t("analytics.geoTableCaption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("analytics.geoColCountry")}</th>
            {METRICS.filter((m) => m === "views" || detail).map((m) => <th key={m} scope="col">{t(METRIC_LABEL[m])}</th>)}
          </tr>
        </thead>
        <tbody>
          {[...byCode.values()].map((r) => (
            <tr key={r.country}>
              <th scope="row">{name(r.country)}</th>
              {METRICS.filter((m) => m === "views" || detail).map((m) => <td key={m}>{number(metricValue(r, m))}</td>)}
            </tr>
          ))}
        </tbody>
      </table></div>}
    </div>
  );
}

/** Names on the Gulf countries (and fainter ones on the neighbours that are big enough to hold them). */
function GulfLabels({ shapes, name, vbw, target }: { shapes: Shape[]; name: (code: string) => string; vbw: number; target: Box }) {
  const size = vbw * 0.021;
  const offset: Record<string, [number, number, "start" | "middle" | "end"]> = {
    BH: [-0.022, -0.03, "end"], QA: [-0.03, 0.045, "end"], KW: [0, -0.04, "middle"], AE: [-0.004, 0.045, "start"], OM: [0.0, 0.01, "middle"],
  };
  const inside = (x: number, y: number) => x > target[0] && x < target[0] + target[2] && y > target[1] && y < target[1] + target[3];
  return (
    <g className={s.labels} aria-hidden="true">
      {shapes
        .filter((c) => GCC.includes(c.iso2) || (GULF_NEIGHBOURS.includes(c.iso2) && !c.tiny && inside(c.centroid[0], c.centroid[1])))
        .map((c) => {
          const gcc = GCC.includes(c.iso2);
          const [dx, dy, anchor] = offset[c.iso2] ?? [0, 0, "middle"];
          return (
            <text key={c.iso2} className={gcc ? s.gccLabel : s.nbLabel} x={c.centroid[0] + dx * vbw} y={c.centroid[1] + dy * vbw} fontSize={gcc ? size : size * 0.8} strokeWidth={size * 0.3} textAnchor={anchor} dominantBaseline="middle">
              {name(c.iso2)}
            </text>
          );
        })}
    </g>
  );
}
