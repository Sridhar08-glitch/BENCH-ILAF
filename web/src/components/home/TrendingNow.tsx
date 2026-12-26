"use client";

// "Trending now" on the dashboard home: the few cards people are opening most this week, for every signed-in person while the Network
// switch is on. Nothing shows while the row is empty or the server says no. "See all" leads to Discover, or to the plans when the
// workspace plan does not include it.
import Link from "next/link";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { initialsOf } from "@/components/home/kpi";
import { useFlags } from "@/lib/flags";
import { useI18n } from "@/lib/i18n/client";
import { useTrendingHome } from "@/lib/network/hooks";
import s from "./home.module.css";

export function TrendingNow() {
  const { t, number } = useI18n();
  const { current, can } = useWs();
  const on = useFlags(current.id).network === true;
  const q = useTrendingHome(on);
  const rows = q.data?.results ?? [];
  if (!on || q.isLoading || q.error || rows.length === 0) return null;
  const discover = can("network");
  return (
    <section className={`panel card ${s.trend}`} aria-labelledby="home-trending-title">
      <div className="head">
        <h2 id="home-trending-title"><Icon name="star" size="s" />{t("dash.trendingTitle")}</h2>
        <span className="hint">{t("dash.trendingSub")}</span>
      </div>
      <ul className={s.trendRow}>
        {rows.map((r) => (
          <li key={r.card_id} className={s.trendTile}>
            <span className={s.trendRank} aria-label={t("dash.trendingRank", { n: number(r.rank) })}>{t("dash.trendingRank", { n: number(r.rank) })}</span>
            <span className={s.trendPhoto} style={r.photo_url ? { backgroundImage: `url("${r.photo_url}")` } : undefined} aria-hidden="true">{!r.photo_url && initialsOf(r.name)}</span>
            <b dir="auto">{r.name}</b>
            <small dir="auto">{[r.title, r.company].filter(Boolean).join(" · ")}</small>
            <a className="btn ghost sm" href={r.public_url} target="_blank" rel="noopener noreferrer">{t("dash.trendingOpen")}</a>
          </li>
        ))}
      </ul>
      <div className={s.trendFoot}>
        {discover ? (
          <Link className="btn sm" href="/app/discover">{t("dash.trendingAll")}</Link>
        ) : (
          <>
            <span className="hint">{t("dash.trendingUpgrade")}</span>
            <Link className="btn sm" href="/app/billing">{t("dash.trendingPlans")}</Link>
          </>
        )}
      </div>
    </section>
  );
}
