"use client";

// Section 04: three colored tiles with counting numbers, a follow-up board you can play with, countries, devices and the Monday e-mail.
// The numbers are examples, and the page says so.
import { useEffect, useRef, useState } from "react";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { DEVICES, FOLLOW_PEOPLE, FOLLOW_STAGES, FOLLOW_WHEN, GEO, KPIS } from "@/lib/landing/content";
import l from "./landing.module.css";
import s from "./sections.module.css";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function CountUp({ to }: { to: number }) {
  const { number } = useI18n();
  const [n, setN] = useState(to);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The final number is drawn first (so it reads without scripts); it counts up from zero once the tile is on screen.
    const node = ref.current;
    if (!node || reduced() || !("IntersectionObserver" in window)) return;
    setN(0);
    let raf = 0;
    const io = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const p = Math.min((now - start) / 1200, 1);
        setN(Math.round(to * p));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, { threshold: 0.2 });
    io.observe(node);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to]);
  return <div className={s.kv} ref={ref}>{number(n)}</div>;
}

interface Person { name: MessageKey; source: MessageKey; stage: number; when: string }

export function FollowUp() {
  const { t, number } = useI18n();
  const [people, setPeople] = useState<Person[]>(() => FOLLOW_PEOPLE.map((p) => ({ name: p.name, source: p.source, stage: p.stage, when: t(p.date) })));
  const [pick, setPick] = useState<number | null>(null);
  const [say, setSay] = useState(t("home.fu.tapHint"));
  const [chip, setChip] = useState<number | null>(null);
  const [bars, setBars] = useState(false);
  const geo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = geo.current;
    if (!node) return;
    if (reduced() || !("IntersectionObserver" in window)) return setBars(true);
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting) {
        setBars(true);
        io.disconnect();
      }
    }, { threshold: 0.2 });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const move = (i: number) => {
    setPick(i);
    setPeople((list) => list.map((p, k) => (k === i && p.stage < 3 ? { ...p, stage: p.stage + 1 } : p)));
    const p = people[i];
    const stage = Math.min(p.stage + 1, 3);
    setSay(stage === 3 ? t("home.fu.won", { name: t(p.name) }) : t("home.fu.moved", { name: t(p.name), stage: t(FOLLOW_STAGES[stage]) }));
  };
  const remind = (q: number) => {
    const target = pick === null ? people.findIndex((p) => p.stage < 3) : pick;
    if (target < 0) return;
    const when = t(FOLLOW_WHEN[q]);
    setPeople((list) => list.map((p, k) => (k === target ? { ...p, when } : p)));
    setChip(q);
    setSay(t("home.fu.reminder", { name: t(people[target].name), when: when.toLowerCase() }));
  };

  return (
    <section id="follow" className={`${l.block} ${l.wh}`} aria-labelledby="home-follow-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={`${l.eyebrow} ${l.eyeBlueSoft}`}>{t("home.fu.eyebrow")}</span>
          <h2 className={l.title} id="home-follow-title">{t("home.fu.title")}</h2>
          <p className={l.desc} style={{ color: "#3F3F46" }}>{t("home.fu.lead")}</p>
        </div>
        <div className={s.kpis}>
          {KPIS.map((k) => (
            <div className={`${s.kpi} ${s[k.tone]}`} key={k.label}>
              <div className={s.kt}><span>{t(k.label)}</span><em>{t("home.fu.delta", { n: number(k.delta) })}</em></div>
              <CountUp to={k.value} />
              <svg className={s.spark} viewBox="0 0 200 50" preserveAspectRatio="none" aria-hidden="true"><polyline points={k.points} /></svg>
            </div>
          ))}
        </div>
        <div className={s.dash}>
          <div className={s.hardBox}>
            <div className={s.bh}><b>{t("home.fu.people")}</b><span>{t("home.fu.tapHint")}</span></div>
            <div className={s.pipe}>
              {FOLLOW_STAGES.map((stage, si) => (
                <div className={s.col} key={stage}>
                  <h4>{t(stage)}<span>{number(people.filter((p) => p.stage === si).length)}</span></h4>
                  {people.map((p, i) => p.stage === si && (
                    <button type="button" className={s.ct} key={p.name} onClick={() => move(i)}>
                      <b>{t(p.name)}</b>
                      <small>{t(p.source)}</small>
                      <small>⏰ {p.when}</small>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className={s.quick}>
              <b>{t("home.fu.followUp")}</b>
              {FOLLOW_WHEN.map((q, i) => (
                <button type="button" key={q} aria-pressed={chip === i} onClick={() => remind(i)}>{t(q)}</button>
              ))}
            </div>
            <p className={s.pmsg} aria-live="polite">{say}</p>
          </div>
          <div className={s.side2}>
            <div className={`${s.hardBox} ${s.mini2}`}>
              <div className={s.bh}><b>{t("home.fu.where")}</b></div>
              <div className={s.geo} ref={geo}>
                {GEO.map((g) => (
                  <div key={g.label}>
                    <span>{t(g.label)}</span>
                    <div className={s.geoTr}><i style={{ background: g.color, inlineSize: bars ? `${g.pct}%` : 0 }} /></div>
                  </div>
                ))}
              </div>
            </div>
            <div className={`${s.hardBox} ${s.mini2}`}>
              <div className={s.bh}><b>{t("home.fu.use")}</b></div>
              <div className={s.donutw}>
                <div className={s.donut} aria-hidden="true" />
                <ul className={s.leg}>
                  {DEVICES.map((d) => <li key={d.label}><i style={{ background: d.color }} />{t(d.label)}</li>)}
                </ul>
              </div>
            </div>
            <div className={`${s.hardBox} ${s.mini2} ${s.mail2}`}>
              <div className={s.bh}><b>{t("home.fu.monday")}</b></div>
              <p>{t("home.fu.mondayText", { leads: number(94), saves: number(312), due: number(3) })}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
