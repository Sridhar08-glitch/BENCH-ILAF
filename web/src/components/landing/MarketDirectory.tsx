// Section 07: a real way into the public Marketplace and Business directory. The search forms send the visitor to the real pages
// (GET /marketplace?q=... and /directory?q=...), and the tiles are the real category and industry pages. Nothing here is sample data.
// Those pages can be switched off by the platform; the links are then a normal "not found", as everywhere else.
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";
import { MARKET_CATEGORIES, categoryName, marketPagePath } from "@/lib/marketplace";
import { INDUSTRIES } from "@/lib/network/types";
import { directoryPagePath, industryName } from "@/lib/people-directory";
import { MarketTabs } from "./MarketTabs";
import l from "./landing.module.css";
import s from "./sections.module.css";

export async function MarketDirectory() {
  const { t } = await getI18n();

  const shops = (
    <div>
      <h3 className={s.pgt}>{t("network.market.title")}</h3>
      <p className={s.pgs}>{t("network.market.sub", { app: APP_NAME })}</p>
      <form className={s.srch} method="get" action="/marketplace" role="search">
        <input type="search" name="q" dir="auto" placeholder={t("network.market.searchPh")} aria-label={t("network.market.searchPh")} autoComplete="off" maxLength={80} />
        <button type="submit">{t("network.market.searchBtn")}</button>
      </form>
      <h4 className={s.mkHead}>{t("home.mk.browseCat")}</h4>
      <div className={s.tiles2}>
        {MARKET_CATEGORIES.map((c) => <Link key={c} href={marketPagePath(c)}>{categoryName(t, c)}</Link>)}
      </div>
      <div className={s.mkFoot}>
        <span>{t("home.mk.free")}</span>
        <Link href="/marketplace">{t("home.mk.openMarket")}</Link>
      </div>
    </div>
  );

  const people = (
    <div>
      <h3 className={s.pgt}>{t("network.dir.title")}</h3>
      <p className={s.pgs}>{t("network.dir.sub", { app: APP_NAME })}</p>
      <form className={s.srch} method="get" action="/directory" role="search">
        <input type="search" name="q" dir="auto" placeholder={t("network.dir.searchPh")} aria-label={t("network.dir.searchPh")} autoComplete="off" maxLength={80} />
        <button type="submit">{t("network.dir.searchBtn")}</button>
      </form>
      <h4 className={s.mkHead}>{t("home.mk.browseInd")}</h4>
      <div className={s.chips2}>
        {INDUSTRIES.map((i) => <Link key={i} href={directoryPagePath(i)}>{industryName(t, i)}</Link>)}
      </div>
      <div className={s.mkFoot}>
        <span>{t("home.mk.free")}</span>
        <Link href="/directory">{t("home.mk.openDir")}</Link>
      </div>
    </div>
  );

  return (
    <section id="market" className={`${l.block} ${l.gr}`} aria-labelledby="home-market-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.mk.eyebrow")}</span>
          <h2 className={l.title} id="home-market-title">{t("home.mk.title")}</h2>
          <p className={l.desc}>{t("home.mk.lead")}</p>
        </div>
        <div className={`${s.hardBox} ${s.mkx}`}>
          <MarketTabs label={t("home.mk.tabs")} tabs={[t("network.market.title"), t("network.dir.title")]} panes={[shops, people]} />
        </div>
      </div>
    </section>
  );
}
