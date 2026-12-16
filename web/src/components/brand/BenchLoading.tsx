// The Bench loading screens: the logo, the three brand dots hopping one after the other, a faint dot pattern and a soft glow.
// Plain markup with no hooks, so server pages (loading.tsx) and client frames can both draw it. The words come in every language and
// CSS shows the one that matches <html lang>, so the screen is right on the very first paint, before any script runs.
import { APP_NAME, BRAND_WORDMARK } from "@/lib/config";
import { LOCALES } from "@/lib/i18n/config";
import { BENCH_TEXTS } from "./texts";
import s from "./bench-states.module.css";

export type BenchLoadingVariant =
  /** The whole window, for the first load and for switching between the user area and the staff page. */
  | "screen"
  /** The main area inside the app frame (the sidebar stays). */
  | "panel"
  /** The whole window in the dark staff look. */
  | "staff"
  /** A public card page: a neutral card-shaped sheet. */
  | "card";

/** The three dots. `hop` makes them bounce in turn (switched off for people who prefer reduced motion). */
export function BenchDots({ hop = true }: { hop?: boolean }) {
  return (
    <span className={`${s.dots}${hop ? ` ${s.hop}` : ""}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** The logo for light and dark pages (the right one shows by CSS, so there is no flash). Another product name keeps a text wordmark. */
export function BenchLogoImages({ height }: { height?: number }) {
  if (APP_NAME.trim().toLowerCase() !== "bench") return <span className={s.wordmark}>{APP_NAME}</span>;
  const w = (h: number) => Math.round((h * BRAND_WORDMARK.width) / BRAND_WORDMARK.height);
  const h = height ?? 44;
  return (
    <>
      <img className={s.logoLight} src={BRAND_WORDMARK.ink} alt="" width={w(h)} height={h} />
      <img className={s.logoDark} src={BRAND_WORDMARK.white} alt="" width={w(h)} height={h} />
    </>
  );
}

/** The word "Loading" in every language; CSS shows the one for the page language. */
function Words({ label }: { label?: string }) {
  if (label) return <span>{label}</span>;
  return (
    <>
      {LOCALES.map((l) => (
        <span key={l} className={s.lbl} data-l={l} lang={l}>{BENCH_TEXTS[l].loading}</span>
      ))}
    </>
  );
}

/**
 * `label` replaces the default word with a sentence the caller already translated (such as "Loading your workspace").
 * `instant` shows the dots at once (use it when nothing else is on the screen, so there is no blank moment); otherwise they appear after a
 * short pause so a fast page change never flashes a loader. `tone="light"` keeps a public page light even when the app theme is dark.
 */
export function BenchLoading({ variant = "screen", label, instant = false, tone = "auto" }: { variant?: BenchLoadingVariant; label?: string; instant?: boolean; tone?: "auto" | "light" }) {
  const late = instant ? s.instant : s.late;
  const light = tone === "light" || variant === "card" ? ` ${s.light}` : "";
  const kind = variant === "panel" ? s.panel : variant === "staff" ? s.staff : variant === "card" ? s.card : s.screen;
  return (
    <div className={`${s.root} ${kind}${light}`} role="status" aria-live="polite" data-bench-loading={variant}>
      <span className={s.pattern} aria-hidden="true" />
      <span className={s.glow} aria-hidden="true" />
      {variant === "card" ? (
        <div className={`${s.sheet} ${late}`}>
          <span className={s.avatar} aria-hidden="true" />
          <span className={s.bar} aria-hidden="true" />
          <span className={`${s.bar} ${s.short}`} aria-hidden="true" />
          <BenchLogoImages height={34} />
          <BenchDots />
          <p className={s.label}><Words label={label} /></p>
        </div>
      ) : (
        <div className={`${s.center} ${late}`}>
          {variant !== "panel" && <span aria-hidden="true"><BenchLogoImages /></span>}
          <BenchDots />
          <p className={s.label}><Words label={label} /></p>
        </div>
      )}
    </div>
  );
}
