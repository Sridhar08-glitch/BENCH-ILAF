import styles from "./AuthShell.module.css";
import { AuthWall } from "./AuthWall";
import { AnimatedLogo } from "@/components/brand/AnimatedLogo";
import { PublicFooter } from "@/components/brand/PublicFooter";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { APP_NAME } from "@/lib/config";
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
  /** Another headline and text for the left panel (the contact page has its own); the sign-in words are used when it is left out. */
  panel?: { line1: string; line2: string; text: string };
}

/** The screen used by every sign-in page: an animated brand panel and the form (or, for sign-up, the form and a live card). */
export async function AuthShell({ title, lead, children, footer, locale, variant = "split", aside, panel }: Props) {
  const { t, locale: use } = await getI18n(locale);
  const homeLabel = t("common.homeOf", { app: APP_NAME });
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
          <AnimatedLogo label={homeLabel} />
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
            </div>
          </main>
          <aside className={styles.wizSide}>{aside}</aside>
        </div>
        <PublicFooter />
      </div>
    );
  }

  return (
    <div className={styles.shell} lang={use} dir={dirOf(use)}>
      <aside className={styles.panel}>
        <div className={styles.panelTop}>
          <AnimatedLogo label={homeLabel} />
        </div>
        <div className={styles.panelText}>
          <h2>
            {panel?.line1 ?? t("auth.panelLine1")}<br /><b>{panel?.line2 ?? t("auth.panelLine2")}</b>
          </h2>
          <p>{panel?.text ?? t("auth.panelText", { app: APP_NAME })}</p>
        </div>
        <AuthWall />
      </aside>
      <main className={styles.form}>
        <div className={styles.lang}><LanguageSwitcher /></div>
        <div className={`${styles.box} ${styles.dark}`}>
          <span className={styles.glow1} aria-hidden="true" />
          <span className={styles.glow2} aria-hidden="true" />
          <div className={styles.boxIn}>
            <div className={styles.mobileLogo}><AnimatedLogo tone="white" label={homeLabel} /></div>
            {heading}
            {children}
            {footer && <div className="hint">{footer}</div>}
            <div className={styles.foot}><PublicFooter tone="white" few /></div>
          </div>
        </div>
      </main>
    </div>
  );
}
