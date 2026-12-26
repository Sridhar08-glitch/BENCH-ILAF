"use client";

// The black panel in the hero. Sign in is the real sign-in form of the app (same checks, same Google and company sign-in);
// Create account lists the four ways to use Bench and sends the person to the real sign-up page.
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { LoginForm } from "@/components/auth/AuthForms";
import { BenchCharacter } from "@/components/support/BenchCharacter";
import { ACCOUNT_CHOICES } from "@/lib/account-types";
import { useI18n } from "@/lib/i18n/client";
import { OPEN_PANEL_EVENT, type PanelTab } from "@/lib/landing/panel";
import s from "./landing.module.css";

export function SignInPanel() {
  const { t } = useI18n();
  const [tab, setTab] = useState<PanelTab>("in");

  useEffect(() => {
    const on = (e: Event) => setTab((e as CustomEvent<{ tab: PanelTab }>).detail.tab);
    window.addEventListener(OPEN_PANEL_EVENT, on);
    if (window.location.hash === "#signup") setTab("up");
    return () => window.removeEventListener(OPEN_PANEL_EVENT, on);
  }, []);

  const up = tab === "up";
  return (
    <div className={`${s.auth} ${s.signin}`} id="signin">
      <div className={s.glow1} aria-hidden="true" />
      <div className={s.glow2} aria-hidden="true" />
      <div className={s.ahead}>
        <div className={s.mini}><BenchCharacter width={34} height={38} expr={up ? "focused" : "welcome"} label={false} /></div>
        <div>
          <b>{t("home.panel.welcome")}</b>
          <small>● {t("landing.heroNote")}</small>
        </div>
      </div>
      <div className={s.tabs} role="tablist" aria-label={t("home.panel.tabsAria")}>
        <button type="button" className={s.tab} role="tab" id="home-tab-in" aria-selected={!up} aria-controls="home-panel-in" tabIndex={up ? -1 : 0} onClick={() => setTab("in")}>{t("home.panel.tabIn")}</button>
        <button type="button" className={s.tab} role="tab" id="home-tab-up" aria-selected={up} aria-controls="home-panel-up" tabIndex={up ? 0 : -1} onClick={() => setTab("up")}>{t("home.panel.tabUp")}</button>
      </div>

      <div role="tabpanel" id="home-panel-in" aria-labelledby="home-tab-in" hidden={up}>
        <h2 className={s.authTitle}>{t("home.panel.inTitle")}</h2>
        <p className={s.sub}>{t("home.panel.inSub")}</p>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>

      <div role="tabpanel" id="home-panel-up" aria-labelledby="home-tab-up" hidden={!up}>
        <h2 className={s.authTitle}>{t("home.panel.upTitle")}</h2>
        <p className={s.sub}>{t("home.panel.upSub")}</p>
        <div className={s.kinds}>
          {ACCOUNT_CHOICES.map((c) => (
            <Link key={c.id} href="/register" className={s.kind}>
              <b>{t(c.label)}</b>
              <small>{t(c.text)}</small>
            </Link>
          ))}
        </div>
      </div>
      <div className={s.panelFoot}>
        <Link className={s.demoLink} href="/demo">{t("home.panel.seeDemo")}</Link>
      </div>
    </div>
  );
}
