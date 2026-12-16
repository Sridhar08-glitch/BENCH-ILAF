"use client";

// The bar that floats at the bottom of the screen once people are selected: how many, the actions that fit, and clear.
import { useI18n } from "@/lib/i18n/client";
import s from "./people.module.css";

export interface FloatingAction {
  id: string;
  label: string;
  danger?: boolean;
}

export function FloatingBar({ count, actions, onAction, onClear }: { count: number; actions: FloatingAction[]; onAction: (id: string) => void; onClear: () => void }) {
  const { t } = useI18n();
  if (count === 0) return null;
  return (
    <div className={s.floater} role="region" aria-label={t("team.floatingAria")}>
      <b aria-live="polite">{t("company.selectedCount", { n: count })}</b>
      {actions.map((a) => (
        <button key={a.id} type="button" className={`${s.act}${a.danger ? ` ${s.danger}` : ""}`} onClick={() => onAction(a.id)}>{a.label}</button>
      ))}
      <button type="button" className={s.clear} onClick={onClear}>{t("company.clear")}</button>
    </div>
  );
}
