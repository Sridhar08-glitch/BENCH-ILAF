import { eventDateOptions } from "@/lib/events/time";
import type { PublicEvent } from "@/lib/events/types";
import { SectionHead } from "./Head";
import type { SectionContext } from "./types";
import s from "./sections.module.css";

/** The next public events of the card's owner (at most three), drawn on the server. Nothing is drawn when there are none. */
export function UpcomingEvents({ events, ctx, card }: { events: PublicEvent[]; ctx: SectionContext; card: string }) {
  if (events.length === 0) return null;
  const { t, locale } = ctx;
  return (
    <div className={s.list} data-upcoming-events>
      <section className={s.sec} data-section="upcoming-events">
        <SectionHead title={t("network.evUpcomingTitle")} />
        <ul className={s.evList}>
          {events.slice(0, 3).map((e) => (
            <li key={e.id} className={`${s.panel} ${s.evRow}`}>
              <div className={s.evText}>
                <b dir="auto">{e.title}</b>
                <small><time dateTime={e.starts_at}>{new Intl.DateTimeFormat(locale, eventDateOptions(e.timezone)).format(new Date(e.starts_at))}</time>{e.city ? ` · ${e.city}` : ""}</small>
              </div>
              <a className={`${s.btn} ${s.sm} ${s.ink}`} href={`/e/${encodeURIComponent(e.id)}?card=${encodeURIComponent(card)}`}>{t("network.evRegister")}</a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
