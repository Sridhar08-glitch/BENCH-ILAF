import type { Metadata } from "next";
import Link from "next/link";
import styles from "@/components/legal/legal.module.css";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo, Lockup } from "@/components/Logo";
import { APP_NAME, COMPANY_NAME, SECURITY_EMAIL, WEB_URL } from "@/lib/config";
import { dirOf } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  const title = t("legal.secTitle");
  const description = t("legal.secMeta", { app: APP_NAME });
  const url = `${WEB_URL}/security`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: APP_NAME, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

// Drawn per request: the language comes from the request.
export const dynamic = "force-dynamic";

const SECTIONS = [
  ["legal.secS1Title", "legal.secS1Text"],
  ["legal.secS2Title", "legal.secS2Text"],
  ["legal.secS3Title", "legal.secS3Text"],
  ["legal.secS4Title", "legal.secS4Text"],
  ["legal.secS5Title", "legal.secS5Text"],
  ["legal.secS6Title", "legal.secS6Text"],
  ["legal.secS7Title", "legal.secS7Text"],
  ["legal.secNoTitle", "legal.secNoText"],
] as const;

/** The public security page: plain words for customers. The long version for our own team is docs/SECURITY-OVERVIEW.md. */
export default async function SecurityPage() {
  const { t, locale } = await getI18n();
  // The sentence names the address in the middle; a marker holds its place so the address can be a link.
  const contact = t("legal.secContact", { email: "\u0000" }).split("\u0000");
  return (
    <div className={styles.page} lang={locale} dir={dirOf(locale)}>
      <header className={styles.top}>
        <Logo />
        <LanguageSwitcher />
      </header>
      <div className={styles.layout} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        <main className={styles.main}>
          <h1>{t("legal.secTitle")}</h1>
          <p className={styles.body}>{t("legal.secLead")}</p>
          <div className={styles.body}>
            {SECTIONS.map(([title, text]) => (
              <section key={title}>
                <h2>{t(title)}</h2>
                <p>{t(text)}</p>
              </section>
            ))}
            {SECURITY_EMAIL && (
              <p>
                {contact[0]}
                <a href={`mailto:${SECURITY_EMAIL}`} dir="ltr">{SECURITY_EMAIL}</a>
                {contact[1]}
              </p>
            )}
            <p><Link href="/privacy">{t("legal.secPrivacyLink")}</Link></p>
          </div>
        </main>
      </div>
      <footer className={styles.foot}>
        <nav aria-label={t("legal.navLabel")} className={styles.links}>
          <Link href="/privacy">{t("legal.privacyTitle")}</Link>
          <Link href="/terms">{t("legal.termsTitle")}</Link>
          <Link href="/">{t("legal.backHome", { app: APP_NAME })}</Link>
        </nav>
        <Lockup />
        <span>&copy; {COMPANY_NAME}</span>
      </footer>
    </div>
  );
}
