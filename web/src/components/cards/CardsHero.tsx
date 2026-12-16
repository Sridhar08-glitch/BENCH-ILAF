"use client";

import { BrandDots } from "@/components/app/BrandDots";
import { useCountUp } from "@/lib/useCountUp";
import { useI18n } from "@/lib/i18n/client";
import type { Card } from "@/lib/types";
import { cardTotals, coverTone, initialsOf } from "./logic";
import s from "./cards.module.css";

function Stat({ n, label }: { n: number; label: string }) {
  const { number } = useI18n();
  const shown = useCountUp(n);
  return <div><b>{number(shown)}</b><small>{label}</small></div>;
}

/** The welcome strip of the Cards page: drifting brand-colour blobs, real card photos floating, and the totals counting up. */
export function CardsHero({ cards, mine }: { cards: Card[]; mine: boolean }) {
  const { t } = useI18n();
  const totals = cardTotals(cards);
  const shown = cards.slice(0, 4);
  return (
    <section className={s.hero} aria-label={mine ? t("cards.heroMineTitle") : t("cards.heroTitle")}>
      <span className={`${s.blob} ${s.b1}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b2}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b3}`} aria-hidden="true" />
      <div className={s.heroText}>
        <span className={s.heroDots}><BrandDots size="m" hop /></span>
        <h2>{mine ? t("cards.heroMineTitle") : t("cards.heroTitle")}</h2>
        <p>{mine ? t("cards.heroMineText") : t("cards.heroText")}</p>
        <div className={s.stats}>
          <Stat n={totals.live} label={t("cards.heroLive", { n: totals.live })} />
          <Stat n={totals.views} label={t("cards.heroViews")} />
          <Stat n={totals.saves} label={t("cards.heroSaves")} />
        </div>
      </div>
      <div className={s.collage} aria-hidden="true">
        {shown.map((c, i) => (
          <span
            key={c.id}
            className={`${s.fl} ${s[`fl${i + 1}` as "fl1"]} ${c.cover_url || c.photo_url ? "" : s[`c${coverTone(c.id)}` as "c0"]}`}
            style={c.cover_url || c.photo_url ? { backgroundImage: `url(${c.cover_url ?? c.photo_url})` } : undefined}
          >
            {c.cover_url || c.photo_url ? null : initialsOf(c.name)}
          </span>
        ))}
      </div>
    </section>
  );
}
