// The closing claim bar and the footer: a colored strip, the logo and three columns of links, a huge ghost wordmark as the base, and the Powered by line.
// Every link of the old footer is still here once (privacy, terms, pricing, contact, security, status, directory, marketplace).
import Link from "next/link";
import { PoweredByIlaf } from "@/components/brand/PoweredByIlaf";
import { getI18n } from "@/lib/i18n/server";
import { ClaimBar } from "./ClaimBar";
import l from "./landing.module.css";

export async function Closing() {
  const { t } = await getI18n();
  return (
    <section className={l.closing} aria-labelledby="home-close-title">
      <div className={l.container}>
        <h2 className={l.title} id="home-close-title">{t("home.close.title")}</h2>
        <p>{t("home.close.note")}</p>
        <ClaimBar />
      </div>
    </section>
  );
}

export async function LandingFooter() {
  const { t } = await getI18n();
  const dot = (cls: string) => <i className={`${l.fdot} ${cls}`} aria-hidden="true" />;
  return (
    <footer className={l.foot}>
      <div className={l.fstrip} aria-hidden="true"><i className={l.o} /><i className={l.b} /><i className={l.g} /></div>
      <div className={`${l.container} ${l.fmain}`}>
        <div className={l.fbrand}>
          <svg className={l.flogo} viewBox="0 0 215 62" fill="none" role="img" aria-label="bench.">
            <circle className={l.ld} cx="62" cy="10" r="5.5" fill="#FF6B35" />
            <circle className={`${l.ld} ${l.ld2}`} cx="77" cy="10" r="5.5" fill="#3B82F6" />
            <circle className={`${l.ld} ${l.ld3}`} cx="92" cy="10" r="5.5" fill="#10B981" />
            <text x="0" y="52" fill="#fff" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }} fontWeight="800" fontSize="48" letterSpacing="-1.5">bench.</text>
          </svg>
          <a className={l.ftop} href="#top" aria-label={t("home.foot.top")}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </a>
        </div>
        <nav className={l.fcols} aria-label={t("landing.footAria")}>
          <div className={`${l.fcol} ${l.fcolTwo}`}>
            <h3>{dot(l.o)}{t("home.foot.nav")}</h3>
            <a href="#looks">{t("home.nav.designs")}</a>
            <a href="#start">{t("home.nav.start")}</a>
            <a href="#share">{t("home.nav.share")}</a>
            <a href="#store">{t("home.nav.store")}</a>
            <a href="#teams">{t("home.nav.teams")}</a>
            <Link href="/marketplace">{t("network.market.footLink")}</Link>
            <Link href="/directory">{t("network.dir.footLink")}</Link>
            <Link href="/demo">{t("demo.footLink")}</Link>
            <Link href="/developers">{t("home.foot.dev")}</Link>
          </div>
          <div className={l.fcol}>
            <h3>{dot(l.b)}{t("home.foot.company")}</h3>
            <Link href="/pricing">{t("landing.pricing")}</Link>
            <Link href="/contact">{t("landing.footContact")}</Link>
            <Link href="/request-access">{t("home.foot.request")}</Link>
            <Link href="/security">{t("landing.footSecurity")}</Link>
            <Link href="/status">{t("landing.footStatus")}</Link>
          </div>
          <div className={l.fcol}>
            <h3>{dot(l.g)}{t("home.foot.legal")}</h3>
            <Link href="/privacy">{t("common.privacy")}</Link>
            <Link href="/terms">{t("common.terms")}</Link>
          </div>
        </nav>
      </div>
      <div className={l.fghost} aria-hidden="true">
        <svg viewBox="-6 62 744 214" preserveAspectRatio="xMidYMid meet">
          <circle cx="288" cy="98" r="22" fill="#FF6B35" /><circle cx="358" cy="98" r="22" fill="#3B82F6" /><circle cx="428" cy="98" r="22" fill="#10B981" />
          <text x="0" y="262" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="2" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }} fontWeight="800" fontSize="223" letterSpacing="-7">bench.</text>
        </svg>
      </div>
      <div className={l.fbar}>
        <div className={`${l.container} ${l.fbarIn}`}>
          <PoweredByIlaf text={t("common.poweredBy")} tone="white" />
        </div>
      </div>
    </footer>
  );
}
