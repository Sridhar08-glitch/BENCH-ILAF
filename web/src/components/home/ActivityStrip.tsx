"use client";

// A slow strip of the latest contacts ("Khalid left their details"). It only shows data that exists: no contacts, no strip.
// It stops on hover and focus, and does not move at all for people who prefer reduced motion (the list is then shown as it is).
import { useEffect, useState } from "react";
import { prefersReducedMotion } from "@/lib/useCountUp";
import { useI18n } from "@/lib/i18n/client";
import type { ContactChip } from "./kpi";
import s from "./home.module.css";

export function ActivityStrip({ chips }: { chips: ContactChip[] }) {
  const { t } = useI18n();
  const [still, setStill] = useState(false);
  useEffect(() => setStill(prefersReducedMotion()), []);
  if (chips.length === 0) return null;
  // The list is shown twice so the strip can loop without a jump; the copy is hidden from screen readers.
  const rows = still ? [chips] : [chips, chips];
  return (
    <div className={`${s.strip} ${still ? s.static : ""}`} role="group" aria-label={t("dash.homeStripAria")}>
      <div className={s.track}>
        {rows.flatMap((list, copy) =>
          list.map((c) => (
            <span key={`${copy}-${c.id}`} className={s.chipc} aria-hidden={copy > 0 ? true : undefined}>
              <i>{c.initials}</i>
              <b dir="auto">{c.name}</b>
              <span>{t("dash.homeStripSaved")}</span>
            </span>
          )),
        )}
      </div>
    </div>
  );
}
