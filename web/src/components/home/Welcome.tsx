"use client";

// The welcome banner of Home: a dark field with three drifting brand-colour blobs, the greeting, the main actions and a
// floating collage of the company's own cards (their cover and photo when they have them, drawn art otherwise).
import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandDots } from "@/components/app/BrandDots";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { tk } from "@/lib/i18n";
import type { Card } from "@/lib/types";
import { collageCards, dayPart, initialsOf, type DayPart } from "./kpi";
import s from "./home.module.css";

const GREETING = {
  morning: tk("dash.homeGreetMorning"),
  afternoon: tk("dash.homeGreetAfternoon"),
  evening: tk("dash.homeGreetEvening"),
} as const satisfies Record<DayPart, string>;

const url = (u: string) => `url("${u.replace(/"/g, "%22")}")`;

export function Welcome({ firstName, fullName, sub, waiting, cards, isCompany, team = true, brand = true }: {
  firstName: string;
  fullName: string;
  /** the line under the greeting (views in the chosen period) */
  sub: string;
  /** how many things need the person; null while it is still loading */
  waiting: number | null;
  cards: Pick<Card, "id" | "name" | "cover_url" | "photo_url">[];
  isCompany: boolean;
  /** The plan has the team / brand switch (default yes): without it the invite and Brand buttons are not shown. */
  team?: boolean;
  brand?: boolean;
}) {
  const { t } = useI18n();
  // The hour is read after mount: the server does not know this person's clock.
  const [part, setPart] = useState<DayPart | null>(null);
  useEffect(() => setPart(dayPart(new Date().getHours())), []);
  const greeting = part ? t(GREETING[part], { name: firstName }) : t("dash.hello", { name: firstName });

  // Three mini cards: real ones first, then drawn placeholders so the collage is never empty.
  const real = collageCards(cards, 3);
  const minis = [0, 1, 2].map((i) => real[i] ?? { id: `art-${i}`, name: i === 0 ? fullName : "", cover: null, photo: null, tint: i % 3 });

  return (
    <section className={s.wel} aria-label={greeting}>
      <span className={`${s.blob} ${s.b1}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b2}`} aria-hidden="true" />
      <span className={`${s.blob} ${s.b3}`} aria-hidden="true" />
      <div className={s.welText}>
        <BrandDots size="m" hop />
        <h1 style={{ marginBlockStart: 12 }}>{greeting}</h1>
        <p>{sub}{waiting !== null && <> {t("dash.homeWaiting", { n: waiting })}</>}</p>
        <div className={s.acts}>
          {isCompany && team ? (
            <Link className={`btn ${s.btnPri}`} href="/app/people?invite=1"><Icon name="plus" size="s" />{t("dash.homeInvite")}</Link>
          ) : (
            <Link className={`btn ${s.btnPri}`} href="/app/cards"><Icon name="card" size="s" />{t("dash.editCards")}</Link>
          )}
          {isCompany && brand && <Link className={`btn ${s.btnGlass}`} href="/app/brand"><Icon name="brand" size="s" />{t("dash.homeBrand")}</Link>}
          <Link className={`btn ${s.btnGlass}`} href="/app/share"><Icon name="share" size="s" />{t("common.share")}</Link>
          {isCompany && team && <Link className={`btn ${s.btnGlass}`} href="/app/cards"><Icon name="card" size="s" />{t("dash.editCards")}</Link>}
        </div>
      </div>
      <div className={s.collage} aria-hidden="true">
        {minis.map((c, i) => (
          <div key={c.id} className={`${s.mini} ${[s.m1, s.m2, s.m3][i]}`}>
            <div className={`${s.miniCv} ${c.cover || c.photo ? "" : [s.art0, s.art1, s.art2][c.tint]}`} style={c.cover || c.photo ? { backgroundImage: url((c.cover ?? c.photo) as string) } : undefined} />
            <span className={s.miniPf} style={c.photo ? { backgroundImage: url(c.photo) } : undefined}>{!c.photo && initialsOf(c.name)}</span>
            <b className={s.miniName}>{c.name || " "}</b>
            <i className={`${s.miniBar} ${[s.mb0, s.mb1, s.mb2][i]}`} />
            <i className={`${s.miniBar} ${s.mbInk}`} />
          </div>
        ))}
        <span className={`${s.ping} ${s.p1}`} />
        <span className={`${s.ping} ${s.p2}`} />
        <span className={`${s.ping} ${s.p3}`} />
      </div>
    </section>
  );
}
