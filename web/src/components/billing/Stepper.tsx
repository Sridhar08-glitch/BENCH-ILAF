"use client";

// A number with minus and plus buttons, clamped to min and max. Used for seats and extra cards on the billing page.
import { useI18n } from "@/lib/i18n/client";
import b from "./billing.module.css";

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const { t } = useI18n();
  const clamp = (v: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? Math.floor(v) : min));
  return (
    <div className={b.stepper} role="group" aria-label={label}>
      <span className={b.stepLabel}>{label}</span>
      <button type="button" className="btn ghost sm" aria-label={t("billing.stepLess")} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>&minus;</button>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} aria-label={label} onChange={(e) => onChange(clamp(parseInt(e.target.value || "0", 10)))} />
      <button type="button" className="btn ghost sm" aria-label={t("billing.stepMore")} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
    </div>
  );
}
