"use client";

// The 6-digit code as six boxes. One real input sits over the boxes, so typing, pasting and the phone's one-time-code suggestion all work
// as they do on a plain field; the boxes only draw what is in it. `value` may hold spaces or dashes (the parent cleans it before sending).
import { useRef } from "react";
import { useI18n } from "@/lib/i18n/client";
import styles from "./CodeBoxes.module.css";

export function CodeBoxes({ value, onChange, invalid, length = 6 }: { value: string; onChange: (v: string) => void; invalid?: boolean; length?: number }) {
  const { t, number } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const digits = value.replace(/\D/g, "").slice(0, length);
  return (
    <div className={styles.row} onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        className={styles.input}
        dir="ltr"
        autoFocus
        autoComplete="one-time-code"
        inputMode="numeric"
        maxLength={length + 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t("auth.codeBoxLabel")}
        aria-invalid={invalid}
      />
      {Array.from({ length }, (_, i) => (
        <span key={i} className={styles.box} data-filled={!!digits[i]} data-now={i === Math.min(digits.length, length - 1)} aria-hidden="true" title={t("auth.codeDigit", { n: number(i + 1) })}>
          {digits[i] ?? ""}
        </span>
      ))}
    </div>
  );
}
