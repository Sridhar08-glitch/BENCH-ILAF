"use client";

// The home of an employee: their own card, large, with the two things they do most (edit it, share it), how it is doing and a
// note about what the company looks after. Employees have no company dashboard; the app opens their card screen, and this is
// the same view for the places that show an employee a start page.
import Link from "next/link";
import { BrandDots, DotsLoader } from "@/components/app/BrandDots";
import { Empty, ErrorBox, QrPreview } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { RoleTourCard } from "@/components/guide/RoleTour";
import { TrendingNow } from "@/components/home/TrendingNow";
import { useAlive } from "@/lib/alive";
import { useCountUp } from "@/lib/useCountUp";
import { useCards } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { initialsOf } from "./kpi";
import s from "./home.module.css";

const url = (u: string) => `url("${u.replace(/"/g, "%22")}")`;

function Stat({ label, value, tone }: { label: string; value: number; tone: "o" | "b" | "g" }) {
  const { number } = useI18n();
  const n = useCountUp(value);
  const alive = useAlive<HTMLDivElement>();
  return (
    <div ref={alive} className={`${s.empStat} ${s[`tone_${tone}`]}`}>
      <small><i className={`${s.empDot} alive-live`} aria-hidden="true" />{label}</small>
      <b>{number(n)}</b>
    </div>
  );
}

export function EmployeeHome() {
  const { t } = useI18n();
  const { user, current } = useWs();
  const cards = useCards(current.id);
  const card = cards.data?.[0] ?? null;
  const first = user.full_name.split(" ")[0];
  return (
    <div className={`view ${s.page}`}>
      <section className={s.emp} aria-labelledby="emp-title">
        <span className={`${s.blob} ${s.b1}`} aria-hidden="true" />
        <span className={`${s.blob} ${s.b3}`} aria-hidden="true" />
        <div className={s.empText}>
          <BrandDots size="m" hop />
          <h1 id="emp-title" style={{ marginBlockStart: 12 }}>{t("dash.hello", { name: first })}</h1>
          <p>{t("dash.empSub")}</p>
          <div className={s.acts}>
            <Link className={`btn ${s.btnPri}`} href="/app/cards"><Icon name="card" size="s" />{t("dash.empEdit")}</Link>
            <Link className={`btn ${s.btnGlass}`} href={card ? `/app/share?card=${card.id}` : "/app/share"}><Icon name="share" size="s" />{t("dash.empShare")}</Link>
          </div>
        </div>
        {card && (
          <div className={s.empCard} aria-hidden="true">
            <div className={s.empCover} style={card.cover_url ? { backgroundImage: url(card.cover_url) } : undefined} />
            <span className={s.empPhoto} style={card.photo_url ? { backgroundImage: url(card.photo_url) } : undefined}>{!card.photo_url && initialsOf(card.name)}</span>
            <b dir="auto">{card.name}</b>
            <small dir="auto">{card.title || card.company}</small>
          </div>
        )}
      </section>

      <RoleTourCard />
      <TrendingNow />

      {cards.isLoading ? (
        <DotsLoader label={t("dash.homeLoading")} />
      ) : cards.error ? (
        <ErrorBox error={cards.error} onRetry={() => void cards.refetch()} />
      ) : !card ? (
        <div className="panel card"><Empty title={t("dash.empNoCard")}>{t("dash.empNoCardText")}</Empty></div>
      ) : (
        <div className="g2">
          <div className={s.empStats}>
            <Stat label={t("dash.empViews")} value={card.stats.views} tone="o" />
            <Stat label={t("dash.empSaves")} value={card.stats.saves} tone="b" />
            <Stat label={t("dash.empContacts")} value={card.stats.leads ?? 0} tone="g" />
          </div>
          <div className="panel card">
            <div className="head"><h2><BrandDots size="s" />{t("dash.empLockedTitle")}</h2></div>
            <div className={s.empLocked}>
              <span className="mq"><QrPreview text={card.public_url} label={t("dash.uiQrFor", { text: card.name })} /></span>
              <p><Icon name="lock" size="s" />{t("dash.empLockedText")}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
