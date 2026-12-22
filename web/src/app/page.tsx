import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BrandDots } from "@/components/app/BrandDots";
import { Lockup } from "@/components/Logo";
import { COMPANY_NAME, WEB_URL } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";
import { tk } from "@/lib/i18n";
import s from "./landing.module.css";

// The address root: signed-in people go to the dashboard, everyone else sees this page. It is drawn per request
// (the sign-in cookie and the visitor's language decide), and it carries no pictures: only text, CSS shapes and the brand dots.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { absolute: t("landing.metaTitle") },
    description: t("landing.metaDescription"),
    alternates: { canonical: WEB_URL },
    openGraph: { type: "website", url: WEB_URL, title: t("landing.metaTitle"), description: t("landing.metaDescription") },
    twitter: { card: "summary", title: t("landing.metaTitle"), description: t("landing.metaDescription") },
  };
}

const EXPERIENCES = [
  { id: "individual", dot: s.c0, title: tk("landing.individualTitle"), text: tk("landing.individualText") },
  { id: "business", dot: s.c1, title: tk("landing.businessTitle"), text: tk("landing.businessText") },
  { id: "home", dot: s.c2, title: tk("landing.homeTitle"), text: tk("landing.homeText") },
] as const;

const LAYERS = [
  { id: "identity", title: tk("landing.layerIdentityTitle"), text: tk("landing.layerIdentityText") },
  { id: "connect", title: tk("landing.layerConnectTitle"), text: tk("landing.layerConnectText") },
  { id: "manage", title: tk("landing.layerManageTitle"), text: tk("landing.layerManageText") },
  { id: "engage", title: tk("landing.layerEngageTitle"), text: tk("landing.layerEngageText") },
  { id: "intelligence", title: tk("landing.layerIntelTitle"), text: tk("landing.layerIntelText") },
  { id: "network", title: tk("landing.layerNetworkTitle"), text: tk("landing.layerNetworkText") },
] as const;

export default async function Home() {
  const jar = await cookies();
  const signedIn = jar.has("ilaf_rt") || jar.has("ilaf_at");
  if (signedIn) redirect("/app");

  const { t, number } = await getI18n();
  return (
    <div className={s.page}>
      <div className={`${s.wrap} ${s.top}`}>
        <Link href="/" aria-label="BENCH"><Lockup /></Link>
        <nav className={s.nav} aria-label={t("landing.menuAria")}>
          <Link className={s.navLink} href="/pricing">{t("landing.pricing")}</Link>
          <Link className="btn ghost sm" href="/login">{t("auth.signIn")}</Link>
          <Link className="btn sm" href="/register">{t("landing.startFree")}</Link>
        </nav>
      </div>

      <main>
        <section className={`${s.wrap} ${s.hero}`}>
          <div className={s.heroCopy}>
            <span className="eyebrow pilled"><BrandDots size="s" />{t("landing.eyebrow")}</span>
            <h1>{t("landing.heroTitle")}</h1>
            <p>{t("landing.heroText")}</p>
            <div className={s.acts}>
              <Link className="btn" href="/register">{t("landing.startFree")}</Link>
              <Link className="btn ghost" href="/pricing">{t("landing.seePricing")}</Link>
            </div>
            <p className={s.note}>{t("landing.heroNote")}</p>
          </div>
          <div className={s.shapes} aria-hidden="true">
            <span className={`${s.dot} ${s.d4}`} />
            <span className={`${s.dot} ${s.d1}`} />
            <span className={`${s.dot} ${s.d2}`} />
            <span className={`${s.dot} ${s.d3}`} />
          </div>
        </section>

        <section className={`${s.wrap} ${s.section}`} aria-labelledby="choose-title">
          <div>
            <h2 id="choose-title">{t("landing.chooseTitle")}</h2>
            <p className={s.lead}>{t("landing.chooseLead")}</p>
          </div>
          <div className={s.three}>
            {EXPERIENCES.map((x) => (
              <article className={s.card} key={x.id} data-experience={x.id}>
                <span className={`${s.chip} ${x.dot}`} aria-hidden="true" />
                <h3>{t(x.title)}</h3>
                <p>{t(x.text)}</p>
                <Link className="btn ghost sm" href="/register">{t("landing.chooseCta")}</Link>
              </article>
            ))}
          </div>
        </section>

        <section className={`${s.wrap} ${s.section}`} aria-labelledby="layers-title">
          <div>
            <h2 id="layers-title">{t("landing.layersTitle")}</h2>
            <p className={s.lead}>{t("landing.layersLead")}</p>
          </div>
          <div className={s.six}>
            {LAYERS.map((x, i) => (
              <article className={s.card} key={x.id} data-layer={x.id}>
                <span className={s.num}>{number(i + 1)}</span>
                <h3>{t(x.title)}</h3>
                <p>{t(x.text)}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${s.wrap} ${s.section}`} aria-labelledby="corp-title">
          <div className={s.band}>
            <h2 id="corp-title">{t("landing.corpTitle")}</h2>
            <p>{t("landing.corpText")}</p>
            <Link className="btn" href="/request-access">{t("landing.corpCta")}</Link>
          </div>
        </section>
      </main>

      <footer className={s.foot}>
        <div className={`${s.wrap} ${s.footIn}`}>
          <nav className={s.footLinks} aria-label={t("landing.footAria")}>
            <Link href="/privacy">{t("common.privacy")}</Link>
            <Link href="/terms">{t("common.terms")}</Link>
            <Link href="/pricing">{t("landing.pricing")}</Link>
            <Link href="/contact">{t("landing.footContact")}</Link>
            <Link href="/security">{t("landing.footSecurity")}</Link>
            <Link href="/status">{t("landing.footStatus")}</Link>
            <Link href="/directory">{t("network.dir.footLink")}</Link>
            <Link href="/marketplace">{t("network.market.footLink")}</Link>
          </nav>
          <p className={s.small}>{t("landing.footNote", { company: COMPANY_NAME })}</p>
        </div>
      </footer>
    </div>
  );
}
