// The first screen: the headline, the claim bar and the black sign-in panel.
import { getI18n } from "@/lib/i18n/server";
import { ClaimBar } from "./ClaimBar";
import { SignInPanel } from "./SignInPanel";
import s from "./landing.module.css";

export async function Hero() {
  const { t } = await getI18n();
  return (
    <section className={s.hero}>
      <div className={`${s.container} ${s.heroGrid}`}>
        <div>
          <div className={s.badge}>
            <span className={s.badgeDots} aria-hidden="true"><b className={s.o} /><b className={s.b} /><b className={s.g} /></span>
            <span>{t("landing.eyebrow")}</span>
          </div>
          <h1 className={s.heroTitle}>{t("home.hero.a")} <em>{t("home.hero.em")}</em></h1>
          <p className={s.lead}>{t("home.hero.lead")}</p>
          <ClaimBar />
          <ul className={s.caps}>
            <li className={s.cap}>{t("home.pill.cards")}</li>
            <li className={s.cap}>{t("home.pill.teams")}</li>
            <li className={s.cap}>{t("home.pill.discover")}</li>
            <li className={s.cap}>{t("home.pill.follow")}</li>
            <li className={s.cap}>{t("home.pill.analytics")}</li>
            <li className={s.cap}>{t("home.pill.store")}</li>
          </ul>
        </div>
        <SignInPanel />
      </div>
    </section>
  );
}
