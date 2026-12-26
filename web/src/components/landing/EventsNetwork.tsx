"use client";

// Section 06: an event page with registration and a live poll, and Discover with "ask in your own words". Everything is a sample.
import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { AGENDA, DISCOVER_PEOPLE, DISCOVER_TAGS, EVENT_TAGS, POLL_OPTIONS } from "@/lib/landing/content";
import { CARD_HOST } from "@/lib/landing/designs";
import l from "./landing.module.css";
import s from "./sections.module.css";

export function EventsNetwork() {
  const { t, number } = useI18n();
  const [registered, setRegistered] = useState(false);
  const [voted, setVoted] = useState<number | null>(null);
  const [query, setQuery] = useState(() => t("home.ev.askValue"));
  const [shown, setShown] = useState<number[]>([0, 1, 2]);
  const [asked, setAsked] = useState<Set<number>>(new Set());

  const votes = POLL_OPTIONS.map((o, i) => o.votes + (voted === i ? 1 : 0));
  const total = votes.reduce((a, b) => a + b, 0);

  const find = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.toLowerCase();
    const hits = DISCOVER_PEOPLE.map((p, i) => ({ i, words: t(p.words).split(",") })).filter((p) => p.words.some((w) => w && q.includes(w.toLowerCase()))).map((p) => p.i);
    setShown(hits.length ? hits : [0, 1, 2]);
  };

  return (
    <section id="events" className={`${l.block} ${l.bk}`} aria-labelledby="home-events-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={`${l.eyebrow} ${l.eyeGreen}`}>{t("home.ev.eyebrow")}</span>
          <h2 className={l.title} id="home-events-title">{t("home.ev.title")}</h2>
          <p className={l.desc} style={{ color: "#D4D4D8" }}>{t("home.ev.lead")}</p>
        </div>
        <div className={l.two} style={{ alignItems: "start" }}>
          <div className={s.hardBox}>
            <div className={s.evTop}>
              <div>
                <div className={s.evName}>{t("home.ev.name")}</div>
                <div className={s.evMeta}><bdi>{CARD_HOST}/e/doha-expo</bdi> · {t("home.ev.meta")}</div>
              </div>
              <button type="button" className={`${s.btnDark} ${registered ? s.btnGreen : ""}`} onClick={() => setRegistered(true)} aria-pressed={registered}>
                {registered ? t("home.ev.registered") : t("home.ev.register")}
              </button>
            </div>
            <div className={s.agenda}>
              {AGENDA.map((a) => <div key={a.time}><b>{a.time}</b><span>{t(a.title)}</span></div>)}
            </div>
            <div className={s.pollTitle} id="home-poll">{t("home.ev.poll")}</div>
            <div className={s.vote} role="group" aria-labelledby="home-poll">
              {POLL_OPTIONS.map((o, i) => {
                const pct = Math.round((votes[i] / total) * 100);
                return (
                  <button type="button" key={o.label} disabled={voted !== null} aria-pressed={voted === i} onClick={() => setVoted(i)}>
                    <i style={{ inlineSize: voted === null ? 0 : `${pct}%` }} />
                    <span>{t(o.label)}</span>
                    <span>{voted === null ? "" : `${number(pct)}%`}</span>
                  </button>
                );
              })}
            </div>
            <div className={s.tags2}>{EVENT_TAGS.map((x) => <span key={x}>{t(x)}</span>)}</div>
          </div>
          <div className={s.hardBox}>
            <div className={s.discTop}><b>{t("home.ev.discover")}</b><span>{t("home.ev.ownFirst")}</span></div>
            <form className={s.ask} onSubmit={find}>
              <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("home.ev.askAria")} dir="auto" />
              <button type="submit" className={s.btnDark}>{t("home.ev.find")}</button>
            </form>
            <div aria-live="polite">
              <div className={s.pr}>
                <div className={s.av} style={{ background: "#0A0A0A" }}>{t("home.ev.you").slice(0, 2)}</div>
                <div className={s.tx}><b>{t("home.ev.you")}<span className={s.you}>{t("home.ev.yourCard")}</span></b></div>
              </div>
              {shown.map((i) => {
                const p = DISCOVER_PEOPLE[i];
                const sent = asked.has(i);
                return (
                  <div className={s.pr} key={p.name}>
                    <div className={s.av} style={{ background: p.color }}>{t(p.name).split(" ").map((w) => w[0]).slice(0, 2).join("")}</div>
                    <div className={s.tx}><b>{t(p.name)}</b><small>{t(p.role)}</small></div>
                    <button type="button" aria-pressed={sent} onClick={() => setAsked((a) => { const n = new Set(a); if (n.has(i)) n.delete(i); else n.add(i); return n; })}>
                      {sent ? t("home.ev.requested") : t("home.ev.connect")}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className={s.tags2}>{DISCOVER_TAGS.map((x) => <span key={x}>{t(x)}</span>)}</div>
          </div>
        </div>
      </div>
    </section>
  );
}
