"use client";

// Section 01: filter chips and a sideways rail of real card designs. Pressing one opens a preview (downloaded only then).
import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { DESIGNS, DESIGN_GROUPS, designFull, type DesignGroup, type LandingDesign } from "@/lib/landing/designs";
import s from "./landing.module.css";

const DesignPreview = dynamic(() => import("./DesignPreview"), { ssr: false });

const GROUP_KEY = {
  business: "home.cat.business", creative: "home.cat.creative", health: "home.cat.health", events: "home.cat.events", objects: "home.cat.objects",
  gulf: "home.cat.gulf", digital: "home.cat.digital", editorial: "home.cat.editorial", unique: "home.cat.unique",
} as const satisfies Record<DesignGroup, string>;

const Arrow = ({ back }: { back?: boolean }) => (
  <svg className={back ? s.flip : undefined} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export function DesignGallery() {
  const { t } = useI18n();
  const [group, setGroup] = useState<DesignGroup | "all">("all");
  const [open, setOpen] = useState<LandingDesign | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const list = useMemo(() => (group === "all" ? DESIGNS : DESIGNS.filter((d) => d.group === group)), [group]);

  const pick = (g: DesignGroup | "all") => {
    setGroup(g);
    rail.current?.scrollTo({ left: 0 });
  };
  const scroll = (dir: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * (rtl ? -1 : 1) * 520, behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section id="looks" className={`${s.block} ${s.bk}`} aria-labelledby="home-looks-title">
      <div className={s.container}>
        <div className={s.galHead}>
          <div className={s.secHead}>
            <span className={`${s.eyebrow} ${s.eyeOrange}`}>{t("home.gal.eyebrow")}</span>
            <h2 className={s.title} id="home-looks-title">{t("home.gal.title")}</h2>
            <p className={s.desc} style={{ color: "#D4D4D8" }}>{t("home.gal.lead")}</p>
          </div>
          <div className={s.railnav}>
            <button type="button" aria-label={t("home.gal.prev")} onClick={() => scroll(-1)}><Arrow back /></button>
            <button type="button" aria-label={t("home.gal.next")} onClick={() => scroll(1)}><Arrow /></button>
          </div>
        </div>
        <div className={s.filters} role="group" aria-label={t("home.gal.filters")}>
          <button type="button" aria-pressed={group === "all"} onClick={() => pick("all")}>{t("home.gal.all")}</button>
          {DESIGN_GROUPS.map((g) => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => pick(g)}>{t(GROUP_KEY[g])}</button>
          ))}
        </div>
        <div className={s.rail} ref={rail} role="region" aria-label={t("home.gal.railAria")} tabIndex={0}>
          {list.map((d, i) => (
            <a key={d.top} href="/register" className={s.gc} aria-label={t("home.gal.open", { name: d.name, style: d.style })} aria-haspopup="dialog" onClick={(e) => { e.preventDefault(); setOpen(d); }}>
              <span className={s.gcPic}>
                <img src={designFull(d.top)} alt="" width={d.fw} height={d.fh} loading={i < 8 ? "eager" : "lazy"} decoding="async" style={{ animationDelay: `${-(i % 7) * 4.6}s` }} />
              </span>
              <span className={s.gcCap}>
                <b dir="auto">{d.name}</b>
                <span dir="auto">{t("home.gal.caption", { role: d.role, style: d.style })}</span>
              </span>
            </a>
          ))}
        </div>
      </div>
      {open && <DesignPreview design={open} group={t(GROUP_KEY[open.group])} onClose={() => setOpen(null)} />}
    </section>
  );
}
