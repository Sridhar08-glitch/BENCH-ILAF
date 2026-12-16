import Link from "next/link";
import styles from "./AuthShell.module.css";
import { AuthHero } from "./AuthHero";
import { BrandDots } from "@/components/app/BrandDots";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo, Lockup } from "@/components/Logo";
import { APP_NAME, COMPANY_NAME } from "@/lib/config";
import { dirOf, type Locale } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";

interface Props {
  title: string;
  lead?: string;
  children: React.ReactNode;
  /** Small line under the form, for example a link to the other sign-in page. */
  footer?: React.ReactNode;
  /** A language fixed for this page (an invitation's own language when the visitor has not chosen one). */
  locale?: Locale;
  /**
   * "split" (default): the animated brand panel next to the form. "wizard": no brand panel; a step line above the form
   * and an `aside` (the live card preview) next to it. Used by the sign-up page.
   */
  variant?: "split" | "wizard";
  /** The live preview shown next to the form in the wizard variant. */
  aside?: React.ReactNode;
}

/** The screen used by every sign-in page: an animated brand panel and the form (or, for sign-up, the form and a live card). */
export async function AuthShell({ title, lead, children, footer, locale, variant = "split", aside }: Props) {
  const { t, locale: use } = await getI18n(locale);
  const foot = (
    <div className={styles.foot}>
      <Lockup />
      <span>
        &copy; {COMPANY_NAME} &middot; <Link href="/">{APP_NAME}</Link>
      </span>
      <span>
        <Link href="/privacy">{t("common.privacy")}</Link> &middot; <Link href="/terms">{t("common.terms")}</Link> &middot; <Link href="/demo">{t("demo.footLink")}</Link>
      </span>
    </div>
  );
  const heading = (
    <div className={styles.heading}>
      <h1>{title}</h1>
      {lead && <p className="sub">{lead}</p>}
    </div>
  );

  if (variant === "wizard") {
    const steps = [t("auth.stepCreate"), t("auth.stepShare"), t("auth.stepConnect")];
    return (
      <div className={styles.wizard} lang={use} dir={dirOf(use)}>
        <header className={styles.wizTop}>
          <Logo />
          <LanguageSwitcher />
        </header>
        <div className={styles.wizBody}>
          <main className={styles.wizMain}>
            <ol className={styles.progress} aria-label={t("auth.stepsLabel")}>
              {steps.map((s, i) => (
                <li key={s} aria-current={i === 0 ? "step" : undefined} data-now={i === 0}>
                  <span className={styles.stepNo}>{i + 1}</span>
                  <span className={styles.stepName}>{s}</span>
                </li>
              ))}
            </ol>
            <div className={styles.wizBox}>
              {heading}
              {children}
              {footer && <div className="hint">{footer}</div>}
              {foot}
            </div>
          </main>
          <aside className={styles.wizSide}>{aside}</aside>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.shell} lang={use} dir={dirOf(use)}>
      <aside className={styles.panel}>
        <AuthHero steps={[t("auth.stepCreate"), t("auth.stepShare"), t("auth.stepConnect")]} />
        <div className={styles.panelTop}>
          <Logo />
        </div>
        <div className={styles.panelText}>
          <BrandDots size="m" hop />
          <h2>
            {t("auth.panelLine1")}<br /><b>{t("auth.panelLine2")}</b>
          </h2>
          <p>{t("auth.panelText", { app: APP_NAME })}</p>
        </div>
      </aside>
      <main className={styles.form}>
        <div className={styles.lang}><LanguageSwitcher /></div>
        <div className={styles.box}>
          <div className={styles.mobileLogo}><Logo /></div>
          {heading}
          {children}
          {footer && <div className="hint">{footer}</div>}
          {foot}
        </div>
      </main>
    </div>
  );
}
