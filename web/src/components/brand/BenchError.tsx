"use client";

// The Bench error screen: the logo and the three brand dots, with one dot rolled out of line. Used by every error.tsx and not-found.tsx.
// It never shows the error's message or stack (only the short reference code, when there is one).
import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { APP_NAME } from "@/lib/config";
import { BenchLogoImages } from "./BenchLoading";
import { OfflineGame } from "./OfflineGame";
import { benchTexts } from "./texts";
import s from "./bench-states.module.css";

const subscribe = () => () => {};
/** The page language as the server wrote it into <html lang> (English while the page is drawn on the server). */
export function usePageLang(): string {
  return useSyncExternalStore(subscribe, () => document.documentElement.lang || "en", () => "en");
}

/** Three dots in a row, the green one has rolled away. Decorative. */
function Scattered() {
  return (
    <svg className={s.scatter} viewBox="0 0 220 96" aria-hidden="true" focusable="false">
      <ellipse className={s.shadow} cx="168" cy="82" rx="16" ry="3.5" />
      <path className={s.trail} d="M102 36 Q128 20 150 54" />
      <circle className={s.a} cx="36" cy="36" r="14" />
      <circle className={s.b} cx="76" cy="36" r="14" />
      <circle className={`${s.c} ${s.rolled}`} cx="168" cy="66" r="14" />
    </svg>
  );
}

export interface BenchErrorProps {
  /** `offline`: the service cannot be reached (the backend is down or the connection is lost). */
  kind?: "error" | "notFound" | "offline";
  /** `screen` fills the window, `panel` sits in the main area of a frame that stays (the sidebar). */
  variant?: "screen" | "panel";
  /** The short code the server gives an error (never the message). */
  digest?: string;
  /** Shown as the "Try again" button when given (the `reset` of an error boundary). */
  onRetry?: () => void;
  /** The page language; read from the page when left out. */
  lang?: string;
  /** Where "Go to home" leads. The address root sends signed-in people to the app and others to the sign-in page. */
  homeHref?: string;
  /** Keeps the screen light (public pages) or dark (the staff page). */
  tone?: "auto" | "light" | "staff";
}

export function BenchError({ kind = "error", variant = "screen", digest, onRetry, lang, homeHref = "/", tone = "auto" }: BenchErrorProps) {
  const pageLang = usePageLang();
  const tx = benchTexts(lang ?? pageLang);
  const missing = kind === "notFound";
  const offline = kind === "offline";
  const title = missing ? tx.missingTitle : offline ? tx.offlineTitle : tx.errTitle;
  const root = `${s.root} ${variant === "panel" ? s.panel : `${s.screen} ${s.errScreen}`}${tone === "light" ? ` ${s.light}` : tone === "staff" ? ` ${s.staff}` : ""}`;
  return (
    <div className={root} role="alert" data-bench-error={kind} lang={lang}>
      {/* React puts this into the page head: the tab title follows the screen */}
      <title>{`${title} | ${APP_NAME}`}</title>
      {variant === "screen" && <span className={s.pattern} aria-hidden="true" />}
      <span className={s.glow} aria-hidden="true" />
      <div className={s.errBox}>
        {variant === "screen" && <span aria-hidden="true"><BenchLogoImages /></span>}
        <Scattered />
        <h1 className={s.errTitle}>{title}</h1>
        <p className={s.errBody}>{missing ? tx.missingBody : offline ? tx.offlineBody : tx.errBody}</p>
        <div className={s.actions}>
          {onRetry && !missing && (
            <button type="button" className={s.btn} onClick={onRetry}>{tx.retry}</button>
          )}
          {!offline && <Link className={onRetry && !missing ? s.btnGhost : s.btn} href={homeHref}>{tx.home}</Link>}
          <Link className={s.btnGhost} href="/contact">{tx.support}</Link>
        </div>
        {offline && <OfflineGame tx={tx} />}
        {digest && (
          <p className={s.ref}>{tx.refWord}: <bdi dir="ltr">{digest}</bdi></p>
        )}
      </div>
    </div>
  );
}

/** For error.tsx files: logs the error in development only (the screen itself never shows it). */
export function useDevLog(error: unknown) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") console.error(error);
  }, [error]);
}
