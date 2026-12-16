"use client";

// The map section of the Analytics overview. It picks what to show: the map, an example behind a lock (a personal card without Full
// analytics), an explanation when the visits carry no country, or an empty state when nobody opened the card yet.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { geoSection } from "@/lib/geo/geomap";
import type { Analytics, CountryRow } from "@/lib/types";
import { AnalyticsEmpty } from "./AnalyticsEmpty";
import { GeoMap } from "./GeoMap";
import { METRIC_LABEL } from "./GeoPanel";
import s from "./geomap.module.css";

/** Rows shown behind the lock: an example, never the numbers of the signed-in person. */
export const SAMPLE_ROWS: CountryRow[] = [
  { country: "AE", count: 420, unique_visitors: 310, scans: 150, taps: 190, saves: 40, link_clicks: 120, prev_count: 360, sources: [{ key: "nfc", count: 190 }, { key: "qr", count: 150 }, { key: "link", count: 80 }], devices: [{ key: "ios", count: 260 }, { key: "android", count: 150 }, { key: "desktop", count: 10 }] },
  { country: "QA", count: 260, unique_visitors: 200, scans: 90, taps: 120, saves: 25, link_clicks: 70, prev_count: 210, sources: [{ key: "nfc", count: 120 }, { key: "qr", count: 90 }, { key: "link", count: 50 }], devices: [{ key: "ios", count: 160 }, { key: "android", count: 95 }, { key: "desktop", count: 5 }] },
  { country: "SA", count: 180, unique_visitors: 140, scans: 60, taps: 80, saves: 14, link_clicks: 50, prev_count: 150 },
  { country: "GB", count: 120, unique_visitors: 100, scans: 40, taps: 50, saves: 12, link_clicks: 30, prev_count: 130 },
  { country: "US", count: 90, unique_visitors: 80, scans: 30, taps: 30, saves: 8, link_clicks: 22, prev_count: 60 },
  { country: "IN", count: 70, unique_visitors: 60, scans: 25, taps: 20, saves: 6, link_clicks: 18, prev_count: 55 },
  { country: "EG", count: 50, unique_visitors: 44, scans: 18, taps: 14, saves: 4, link_clicks: 10, prev_count: 40 },
  { country: "DE", count: 30, unique_visitors: 26, scans: 10, taps: 9, saves: 2, link_clicks: 6, prev_count: 28 },
];

export function GeoCard({ data, onUnlock, hasCards }: { data: Analytics & { full?: boolean }; onUnlock: () => void; hasCards: boolean }) {
  const { t, number } = useI18n();
  const { section, known, unknown } = geoSection(data);

  if (section === "map") return <GeoMap rows={known} unknown={unknown} />;

  if (section === "locked") {
    return (
      <div className={s.stage}>
        <div className={s.blurred} aria-hidden="true" {...({ inert: true } as object)}><GeoMap rows={SAMPLE_ROWS} variant="locked" /></div>
        <div className={s.overlay}>
          <div className={s.overlayBox} data-testid="geo-locked">
            <span className={s.example}>{t("analytics.geoExample")}</span>
            <Icon name="lock" />
            <h3>{t("analytics.geoLockTitle")}</h3>
            <p>{t("analytics.geoLockText")}</p>
            {hasCards
              ? <button type="button" className="btn" onClick={onUnlock}>{t("analytics.geoLockButton")}</button>
              : <Link className="btn" href="/app/cards">{t("analytics.geoLockButton")}</Link>}
          </div>
        </div>
      </div>
    );
  }

  const u = data.locations_unknown;
  return (
    <div className={s.geo}>
      <div aria-hidden="true" {...({ inert: true } as object)}><GeoMap rows={[]} variant="idle" /></div>
      {section === "none" ? (
        <AnalyticsEmpty title={t("analytics.geoNoLocTitle")}>{t("analytics.geoNoLocText", { n: number(unknown) })}</AnalyticsEmpty>
      ) : (
        <AnalyticsEmpty title={t("analytics.geoEmptyTitle")} action={<Link className="btn" href="/app/share"><Icon name="share" size="s" />{t("analytics.geoEmptyShare")}</Link>}>
          {t("analytics.geoEmptyText")}
        </AnalyticsEmpty>
      )}
      {section === "none" && u && u.count > 0 && (
        <ul className={s.stateNums}>
          {(["views", "unique_visitors", "scans", "taps"] as const).map((m) => (
            <li key={m}>{t(METRIC_LABEL[m])} <b><bdi>{number(m === "views" ? u.count : u[m])}</bdi></b></li>
          ))}
        </ul>
      )}
    </div>
  );
}
