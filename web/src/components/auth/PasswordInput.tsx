"use client";

// A password field with a show/hide button. It forwards its ref and props, so it works with react-hook-form's register() like a plain input.
import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { passwordStrength, type StrengthLevel } from "@/lib/password-strength";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import styles from "./PasswordInput.module.css";

const WORD = {
  weak: tk("auth.strengthWeak"),
  fair: tk("auth.strengthFair"),
  good: tk("auth.strengthGood"),
  strong: tk("auth.strengthStrong"),
} satisfies Partial<Record<StrengthLevel, string>>;

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(function PasswordInput(props, ref) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <span className={styles.wrap}>
      <input {...props} ref={ref} type={shown ? "text" : "password"} />
      <button type="button" className={styles.eye} aria-pressed={shown} aria-label={shown ? t("auth.hidePassword") : t("auth.showPassword")} onClick={() => setShown((s) => !s)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {shown ? (
            <>
              <path d="M3 3l18 18" />
              <path d="M10.6 6.2A9.8 9.8 0 0112 6c5 0 8.5 4.2 9.5 6-.4.8-1.4 2.2-2.9 3.5M6.3 7.6C4.2 9 2.9 10.9 2.5 12c1 1.8 4.5 6 9.5 6 1.5 0 2.8-.4 4-1" />
              <path d="M9.9 10a3 3 0 004.1 4.1" />
            </>
          ) : (
            <>
              <path d="M2.5 12c1-1.8 4.5-6 9.5-6s8.5 4.2 9.5 6c-1 1.8-4.5 6-9.5 6s-8.5-4.2-9.5-6z" />
              <circle cx="12" cy="12" r="3" />
            </>
          )}
        </svg>
      </button>
    </span>
  );
});

/** The strength meter under a new-password field: four segments that fill and change colour, with the word for screen readers and sighted people. */
export function PasswordMeter({ value }: { value: string }) {
  const { t } = useI18n();
  const s = passwordStrength(value);
  const word = s.level === "empty" ? "" : t(WORD[s.level]);
  return (
    <div className={styles.meter} data-level={s.level}>
      <div className={styles.bars} aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} data-on={s.score >= n} />
        ))}
      </div>
      <div className={styles.note}>
        <span>{t("auth.passwordHint")}</span>
        <b role="status" aria-live="polite" aria-label={word ? `${t("auth.strengthLabel")}: ${word}` : undefined}>{word}</b>
      </div>
    </div>
  );
}

/** What a good password has, ticked off as it is typed: the help comes while typing, not after the button. */
export function PasswordChecks({ value }: { value: string }) {
  const { t } = useI18n();
  const rules = [
    { ok: value.length >= 8, text: t("auth.checkLength") },
    { ok: /\d/.test(value), text: t("auth.checkNumber") },
    { ok: /[a-z]/.test(value) && /[A-Z]/.test(value), text: t("auth.checkCase") },
  ];
  return (
    <ul className="pwChecks" aria-label={t("auth.checkLabel")}>
      {rules.map((r) => (
        <li key={r.text} data-ok={r.ok ? "1" : undefined}><span aria-hidden="true">{r.ok ? "\u2713" : "\u25CB"}</span> {r.text}</li>
      ))}
    </ul>
  );
}
