"use client";

// The side of the analytics map: lists, the details of a country or a continent, the country picker, and the bottom sheet for phones.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import type { CountryRow } from "@/lib/types";
import { CONTINENTS, continentOf, type ContinentKey } from "@/lib/geo/continents";
import {
  METRICS, changeOf, continentTotals, flagEmoji, hasDetail, metricTotal, metricValue, rankOf, searchCountries, shareOf, // i18n-ok
  type MetricKey, type PickerItem,
} from "@/lib/geo/geomap";
import s from "./geomap.module.css";

export const METRIC_LABEL: Record<MetricKey, MessageKey> = {
  views: tk("analytics.colViews"), unique_visitors: tk("analytics.totUnique"), scans: tk("analytics.colScans"),
  taps: tk("analytics.totTaps"), saves: tk("analytics.totSaves"), link_clicks: tk("analytics.totClicks"),
};
export const CONTINENT_LABEL: Record<ContinentKey, MessageKey> = {
  AF: tk("analytics.geoContinentAF"), AS: tk("analytics.geoContinentAS"), EU: tk("analytics.geoContinentEU"), NA: tk("analytics.geoContinentNA"), SA: tk("analytics.geoContinentSA"), OC: tk("analytics.geoContinentOC"),
};
const SOURCE_LABEL: Record<string, MessageKey> = {
  nfc: tk("analytics.srcNfc"), qr: tk("analytics.srcQr"), link: tk("analytics.srcLink"), email: tk("analytics.srcEmail"), embed: tk("analytics.srcEmbed"), other: tk("analytics.srcOther"),
};

/** What the panels need to know. */
export interface PanelData {
  byCode: Map<string, CountryRow>;
  metric: MetricKey;
  name: (code: string) => string;
}

export function useLowerMetric(metric: MetricKey): string {
  const { t, tag } = useI18n();
  return t(METRIC_LABEL[metric]).toLocaleLowerCase(tag);
}

// ------------------------------------------------------------------ lists

export interface ListItem {
  key: string;
  label: string;
  flag?: string;
  value: number;
  onPick: () => void;
}

export function RankList({ title, items, empty }: { title: string; items: ListItem[]; empty?: string }) {
  const { number } = useI18n();
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <section className={s.list} aria-label={title}>
      <h3 className={s.h3}>{title}</h3>
      {items.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <ul>
          {items.map((i) => (
            <li key={i.key}>
              <button type="button" className={s.item} onClick={i.onPick}>
                <span className={s.flag} aria-hidden="true">{i.flag}</span>
                <span className={s.itemName} dir="auto">{i.label}</span>
                <span className={s.itemBar} aria-hidden="true"><i style={{ inlineSize: `${(i.value / max) * 100}%` }} /></span>
                <b><bdi>{number(i.value)}</bdi></b>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ details of a country

function MiniBars({ title, rows, label }: { title: string; rows: { key: string; count: number }[]; label: (key: string) => string }) {
  const { number } = useI18n();
  const total = rows.reduce((a, r) => a + r.count, 0);
  if (!rows.length || total === 0) return null;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <section className={s.mini} aria-label={title}>
      <h4 className={s.h4}>{title}</h4>
      <ul>
        {rows.map((r) => (
          <li key={r.key}>
            <span>{label(r.key)}</span>
            <span className={s.itemBar} aria-hidden="true"><i style={{ inlineSize: `${(r.count / max) * 100}%` }} /></span>
            <b><bdi>{number(r.count)}</bdi></b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CountryDetails({
  code, data, headingId, onShow, onWorld, onBack, backLabel, onClose,
}: {
  code: string;
  data: PanelData;
  headingId: string;
  onShow?: () => void;
  onWorld?: () => void;
  onBack?: () => void;
  backLabel?: string;
  onClose?: () => void;
}) {
  const { t, number, tag } = useI18n();
  const { byCode, metric, name } = data;
  const row = byCode.get(code);
  const label = name(code);
  const total = metricTotal(byCode.values(), metric);
  const value = metricValue(row, metric);
  const rank = rankOf(code, byCode, metric);
  const withData = [...byCode.values()].filter((r) => metricValue(r, metric) > 0).length;
  const lower = t(METRIC_LABEL[metric]).toLocaleLowerCase(tag);
  const detail = hasDetail([...byCode.values()]);
  const change = row ? changeOf(row.count, row.prev_count) : null;
  const pct = (n: number) => number(n, { style: "percent", maximumFractionDigits: 1 });
  const cont = continentOf(code);
  return (
    <div className={s.details}>
      <header className={s.dHead}>
        <span className={s.bigFlag} aria-hidden="true">{flagEmoji(code)}</span>
        <div className={s.dTitle}>
          <h3 id={headingId} tabIndex={-1} dir="auto">{label}</h3>
          {cont && <small>{t(CONTINENT_LABEL[cont])}</small>}
        </div>
        {onClose && <button type="button" className={s.close} onClick={onClose} aria-label={t("analytics.geoClose")}><Icon name="x" size="s" /></button>}
      </header>
      {!row || row.count + (row.saves ?? 0) + (row.taps ?? 0) <= 0 ? (
        <p className="hint">{t("analytics.geoNoVisits", { name: label })}</p>
      ) : (
        <>
          <p className={s.rank}>
            <b><bdi>{number(value)}</bdi></b> {lower}
            <span>
              {rank !== null ? t("analytics.geoRank", { rank: number(rank), count: number(withData), metric: lower }) : t("analytics.geoRankNone", { metric: lower })}
              {rank !== null && total > 0 && <> · {t("analytics.geoShare", { pct: pct(shareOf(value, total)), metric: lower })}</>}
            </span>
          </p>
          <section aria-label={t("analytics.geoAllNumbers")}>
            <h4 className={s.h4}>{t("analytics.geoAllNumbers")}</h4>
            <dl className={s.nums}>
              {METRICS.filter((m) => m === "views" || detail).map((m) => (
                <div key={m} className={m === metric ? s.on : undefined}>
                  <dt>{t(METRIC_LABEL[m])}</dt>
                  <dd>
                    <bdi>{number(metricValue(row, m))}</bdi>
                    {m === "views" && change !== null && (
                      <small className={change >= 0 ? s.up : s.dn} title={t("analytics.geoChangeVs", { change: `${change >= 0 ? "+" : ""}${number(change)}%` })}>
                        <bdi>{`${change >= 0 ? "+" : ""}${number(change)}%`}</bdi>
                      </small>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {row.sources && <MiniBars title={t("analytics.geoSources")} rows={row.sources} label={(k) => (SOURCE_LABEL[k] ? t(SOURCE_LABEL[k]) : t("analytics.srcOther"))} />}
          {row.devices && (
            <MiniBars
              title={t("analytics.geoDevices")}
              rows={row.devices}
              label={(k) => (k === "ios" ? "iPhone" : k === "android" ? "Android" : k === "desktop" ? t("analytics.devDesktop") : t("analytics.srcOther"))}
            />
          )}
        </>
      )}
      <div className={s.actions}>
        {onBack && <button type="button" className="btn ghost" onClick={onBack}>{backLabel}</button>}
        {onShow && <button type="button" className="btn" onClick={onShow}><Icon name="pin" size="s" />{t("analytics.geoShowOnMap")}</button>}
        {onWorld && <button type="button" className="btn ghost" onClick={onWorld}>{t("analytics.geoBackToWorld")}</button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ details of a continent

export function ContinentDetails({
  continent, data, headingId, onPick, onClose, onBack,
}: { continent: ContinentKey; data: PanelData; headingId: string; onPick: (code: string) => void; onClose?: () => void; onBack: () => void }) {
  const { t, number, tag } = useI18n();
  const { byCode, metric, name } = data;
  const totals = continentTotals(byCode, metric);
  const all = CONTINENTS.reduce((a, k) => a + totals[k].total, 0);
  const mine = totals[continent];
  const lower = t(METRIC_LABEL[metric]).toLocaleLowerCase(tag);
  const label = t(CONTINENT_LABEL[continent]);
  return (
    <div className={s.details}>
      <header className={s.dHead}>
        <div className={s.dTitle}>
          <h3 id={headingId} tabIndex={-1}>{label}</h3>
          <small>{t("analytics.geoShare", { pct: number(shareOf(mine.total, all), { style: "percent", maximumFractionDigits: 1 }), metric: lower })}</small>
        </div>
        {onClose && <button type="button" className={s.close} onClick={onClose} aria-label={t("analytics.geoClose")}><Icon name="x" size="s" /></button>}
      </header>
      <p className={s.rank}><b><bdi>{number(mine.total)}</bdi></b> {lower}</p>
      <RankList
        title={t("analytics.geoContinentCountries", { name: label })}
        empty={t("analytics.geoContinentNone", { name: label })}
        items={mine.rows.filter((r) => metricValue(r, metric) > 0).map((r) => ({ key: r.country, label: name(r.country), flag: flagEmoji(r.country), value: metricValue(r, metric), onPick: () => onPick(r.country) }))}
      />
      <div className={s.actions}><button type="button" className="btn ghost" onClick={onBack}>{t("analytics.geoBackToWorld")}</button></div>
    </div>
  );
}

// ------------------------------------------------------------------ country picker

export function CountryPicker({
  items, selected, onPick,
}: { items: PickerItem[]; selected: string | null; onPick: (code: string) => void }) {
  const { t, tag } = useI18n();
  const [q, setQ] = useState("");
  const found = useMemo(() => searchCountries(items, q, tag), [items, q, tag]);
  const withData = found.filter((i) => i.value > 0);
  const others = found.filter((i) => i.value <= 0);
  const inputId = useRef(`pick-${Math.random().toString(36).slice(2, 8)}`).current;
  const { number } = useI18n();
  function option(i: PickerItem): ReactNode {
    return (
      <li key={i.code}>
        <button type="button" className={`${s.opt} ${i.code === selected ? s.optOn : ""}`} aria-pressed={i.code === selected} onClick={() => onPick(i.code)}>
          <span className={s.flag} aria-hidden="true">{flagEmoji(i.code)}</span>
          <span className={s.itemName} dir="auto">{i.name}</span>
          {i.value > 0 && <b><bdi>{number(i.value)}</bdi></b>}
        </button>
      </li>
    );
  }
  return (
    <div className={s.picker}>
      <label htmlFor={inputId} className={s.pickLabel}>{t("analytics.geoPickerLabel")}</label>
      <input
        id={inputId}
        type="search"
        className={s.search}
        value={q}
        placeholder={t("analytics.geoSearch")}
        autoComplete="off"
        enterKeyHint="go"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found[0]) {
            e.preventDefault();
            onPick(found[0].code);
          }
        }}
      />
      <div className={s.pickList} role="group" aria-label={t("analytics.geoPickerLabel")}>
        {found.length === 0 && <p className="hint" role="status">{t("analytics.geoSearchNone")}</p>}
        {withData.length > 0 && <><h4 className={s.h4}>{t("analytics.geoWithData")}</h4><ul>{withData.map(option)}</ul></>}
        {others.length > 0 && <><h4 className={s.h4}>{t("analytics.geoOthers")}</h4><ul>{others.map(option)}</ul></>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ bottom sheet

/** A bottom sheet for phones: a dialog over the page, closed by Escape, the button or a tap on the dim area. Focus goes in and comes back. */
export function Sheet({ labelledBy, onClose, children }: { labelledBy: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className={s.sheetWrap}>
      <div className={s.scrim} onClick={onClose} aria-hidden="true" />
      <div
        ref={box}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <span className={s.grip} aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
