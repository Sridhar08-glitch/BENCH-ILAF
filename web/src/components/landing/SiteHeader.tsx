"use client";

// The sticky top bar of the home page: the animated "bench." logo, the section links, and the Login and Claim yours buttons.
import { useRef, type MouseEvent } from "react";
import { useI18n } from "@/lib/i18n/client";
import { openPanel, type PanelTab } from "@/lib/landing/panel";
import s from "./landing.module.css";

export function SiteHeader() {
  const { t } = useI18n();
  // The phone menu is a checkbox and a label, so it opens before the page has finished loading; this code only closes it again after a link is chosen.
  const menu = useRef<HTMLInputElement>(null);
  const closeMenu = () => { if (menu.current) menu.current.checked = false; };
  const go = (tab: PanelTab) => (e: MouseEvent) => {
    e.preventDefault();
    closeMenu();
    openPanel(tab);
  };
  return (
    <header className={s.header}>
      <div className={s.headerIn}>
        <a className={s.logoLink} href="#top" aria-label={t("home.logoAria")}>
          <svg className={s.logo} viewBox="0 0 215 62" fill="none" aria-hidden="true" focusable="false">
            <circle className={s.ld} cx="62" cy="10" r="5.5" fill="#FF6B35" />
            <circle className={`${s.ld} ${s.ld2}`} cx="77" cy="10" r="5.5" fill="#3B82F6" />
            <circle className={`${s.ld} ${s.ld3}`} cx="92" cy="10" r="5.5" fill="#10B981" />
            <text x="0" y="52" fill="#0A0A0A" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }} fontWeight="800" fontSize="48" letterSpacing="-1.5">bench.</text>
          </svg>
        </a>
        <input ref={menu} type="checkbox" id="home-menu" className={s.menuChk} aria-label={t("home.menuOpen")} />
        <nav className={s.navLinks} id="home-nav" aria-label={t("home.navAria")}>
          <a href="#start" onClick={closeMenu}>{t("home.nav.start")}</a>
          <a href="#looks" onClick={closeMenu}>{t("home.nav.designs")}</a>
          <a href="#share" onClick={closeMenu}>{t("home.nav.share")}</a>
          <a href="#store" onClick={closeMenu}>{t("home.nav.store")}</a>
          <a href="#teams" onClick={closeMenu}>{t("home.nav.teams")}</a>
          <a href="#market" onClick={closeMenu}>{t("home.nav.market")}</a>
          <a href="#more" onClick={closeMenu}>{t("home.nav.more")}</a>
        </nav>
        <div className={s.actions}>
          <a className={`${s.pill} ${s.pillLine}`} href="#signin" onClick={go("in")}>{t("home.login")}</a>
          <a className={`${s.pill} ${s.pillBlue}`} href="#signin" onClick={go("up")}>{t("home.claim")}</a>
          <label htmlFor="home-menu" className={s.menuBtn} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </label>
        </div>
      </div>
    </header>
  );
}
