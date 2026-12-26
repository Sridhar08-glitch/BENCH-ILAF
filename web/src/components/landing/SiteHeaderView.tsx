"use client";

// The top bar shared by the home page and every public page: the animated "bench." logo, the section links, the language picker,
// and the Login and Claim yours buttons. On the home page the links jump within the page and the buttons open the sign-in panel;
// elsewhere they lead to the home page sections and to /login and /register. The words come from the server (SiteHeader.tsx).
import { useRef, type MouseEvent } from "react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { openPanel, type PanelTab } from "@/lib/landing/panel";
import s from "./landing.module.css";

export interface HeaderLabels {
  logo: string;
  menu: string;
  nav: string;
  start: string;
  designs: string;
  share: string;
  store: string;
  teams: string;
  market: string;
  more: string;
  login: string;
  claim: string;
}

export function SiteHeaderView({ onHome, labels }: { onHome: boolean; labels: HeaderLabels }) {
  // The phone menu is a checkbox and a label, so it opens before the page has finished loading; this code only closes it again after a link is chosen.
  const menu = useRef<HTMLInputElement>(null);
  const closeMenu = () => { if (menu.current) menu.current.checked = false; };
  const go = (tab: PanelTab) => (e: MouseEvent) => {
    if (!onHome) return;
    e.preventDefault();
    closeMenu();
    openPanel(tab);
  };
  const at = (id: string) => (onHome ? `#${id}` : `/#${id}`);
  const links: [string, string][] = [
    ["start", labels.start], ["looks", labels.designs], ["share", labels.share], ["store", labels.store], ["teams", labels.teams], ["market", labels.market], ["more", labels.more],
  ];
  return (
    <header className={s.header}>
      <div className={s.headerIn}>
        <a className={s.logoLink} href={onHome ? "#top" : "/"} aria-label={labels.logo}>
          <svg className={s.logo} viewBox="0 0 215 62" fill="none" aria-hidden="true" focusable="false">
            <circle className={s.ld} cx="62" cy="10" r="5.5" fill="#FF6B35" />
            <circle className={`${s.ld} ${s.ld2}`} cx="77" cy="10" r="5.5" fill="#3B82F6" />
            <circle className={`${s.ld} ${s.ld3}`} cx="92" cy="10" r="5.5" fill="#10B981" />
            <text x="0" y="52" fill="#0A0A0A" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }} fontWeight="800" fontSize="48" letterSpacing="-1.5">bench.</text>
          </svg>
        </a>
        <input ref={menu} type="checkbox" id="home-menu" className={s.menuChk} aria-label={labels.menu} />
        <nav className={s.navLinks} id="home-nav" aria-label={labels.nav}>
          {links.map(([id, name]) => <a key={id} href={at(id)} onClick={closeMenu}>{name}</a>)}
          <div className={s.navLang}><LanguageSwitcher className={s.hlang} label={false} /></div>
        </nav>
        <div className={s.actions}>
          <LanguageSwitcher className={s.hlang} label={false} />
          <a className={`${s.pill} ${s.pillLine}`} href={onHome ? "#signin" : "/login"} onClick={go("in")}>{labels.login}</a>
          <a className={`${s.pill} ${s.pillBlue}`} href={onHome ? "#signin" : "/register"} onClick={go("up")}>{labels.claim}</a>
          <label htmlFor="home-menu" className={s.menuBtn} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </label>
        </div>
      </div>
    </header>
  );
}
