"use client";

// Section 05: a before and after slider. On one side every card looks different; on the other, four team cards share one brand that follows
// the color you pick. Drag the line (or use the arrow keys). Three plain switches show what the company controls. Nothing is saved.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useI18n } from "@/lib/i18n/client";
import { openPanel } from "@/lib/landing/panel";
import { BRAND_COLORS, TEAM_PEOPLE } from "@/lib/landing/content";
import { DESIGNS, IMG_SM, designImage } from "@/lib/landing/designs";
import l from "./landing.module.css";
import s from "./sections.module.css";

/** Four designs that look nothing alike (positions in the design list). */
const MIXED = [1, 14, 27, 40] as const;
const TILT = [-3, 2, -1.5, 3] as const;

export function TeamBrand() {
  const { t, number, dir } = useI18n();
  const rtl = dir === "rtl";
  const [on, setOn] = useState(0);
  const [pos, setPos] = useState(50);
  const [locked, setLocked] = useState(true);
  const [photos, setPhotos] = useState(true);
  const [approval, setApproval] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const color = BRAND_COLORS[on].color;
  const other = BRAND_COLORS[(on + 1) % BRAND_COLORS.length].color;

  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  const fromPointer = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((e.clientX - r.left) / r.width) * 100;
    setPos(clamp(rtl ? 100 - x : x));
  };
  const keys = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 4;
    // Arrow keys move the line on the screen: right is toward the end of the line in left-to-right text, toward the start in right-to-left.
    const dirn = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (dirn) setPos((p) => clamp(p + dirn * step * (rtl ? -1 : 1)));
    else if (e.key === "Home") setPos(0);
    else if (e.key === "End") setPos(100);
    else return;
    e.preventDefault();
  };

  const switches = [
    { id: "lock", value: locked, set: setLocked, title: t("home.team.lockT"), text: locked ? t("home.team.lockOn") : t("home.team.lockOff") },
    { id: "photo", value: photos, set: setPhotos, title: t("home.team.photoT"), text: photos ? t("home.team.photoOn") : t("home.team.photoOff") },
    { id: "appr", value: approval, set: setApproval, title: t("home.team.apprT"), text: approval ? t("home.team.apprOn") : t("home.team.apprOff") },
  ];

  return (
    <section id="teams" className={`${l.block} ${l.bl}`} aria-labelledby="home-team-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.team.eyebrow")}</span>
          <h2 className={l.title} id="home-team-title">{t("home.team.title")}</h2>
          <p className={l.desc}>{t("home.team.lead")}</p>
          <div className={s.swatches}>
            {BRAND_COLORS.map((b, i) => (
              <button key={b.id} type="button" style={{ background: b.color }} aria-label={t(b.name)} aria-pressed={on === i} onClick={() => setOn(i)} />
            ))}
          </div>
          <div className={s.swName} aria-live="polite">{t("home.team.brand", { name: t(BRAND_COLORS[on].name) })}</div>
        </div>

        <div className={s.cmp} ref={box} style={{ ["--p" as string]: pos }}>
          {/* the brand layer is below; the mixed layer sits on top and is cut at the line */}
          <div className={`${s.cmpLayer} ${s.cmpBrand}`}>
            <span className={s.cmpTag}>{t("home.team.after")}</span>
            <div className={s.cmpRow}>
              {TEAM_PEOPLE.map((p, i) => {
                const c = !locked && i % 2 === 1 ? other : color;
                return (
                  <div className={s.tc} key={p.name}>
                    <div className={s.cv} style={{ background: c }} />
                    <div className={s.tcBody}>
                      <div className={s.pf} style={{ background: c }}>{t(p.initials)}</div>
                      <b>{t(p.name)}</b>
                      <small>{t(p.role)}</small>
                      <div className={s.sv} style={{ background: c }}>{t("home.team.save")}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className={`${s.cmpLayer} ${s.cmpMixed}`} aria-hidden="true">
            <span className={s.cmpTag}>{t("home.team.before")}</span>
            <div className={s.cmpRow}>
              {MIXED.map((n, i) => (
                <img key={n} className={s.cmpImg} style={{ rotate: `${TILT[i]}deg` }} src={designImage(DESIGNS[n].top, "sm")} alt="" width={IMG_SM.width} height={IMG_SM.height} loading="lazy" decoding="async" />
              ))}
            </div>
          </div>
          <div
            className={s.cmpHandle}
            role="slider"
            tabIndex={0}
            aria-label={t("home.team.slider")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pos)}
            aria-valuetext={t("home.team.sliderValue", { n: number(Math.round(pos)) })}
            onKeyDown={keys}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e); }}
          >
            <span className={s.cmpKnob} aria-hidden="true">‹ ›</span>
          </div>
        </div>

        <div className={s.switches} role="group" aria-label={t("home.team.controls")}>
          {switches.map((x) => (
            <div className={s.switchCard} key={x.id}>
              <div className={s.switchTop}>
                <span id={`home-sw-${x.id}`}>{x.title}</span>
                <button type="button" role="switch" aria-checked={x.value} aria-labelledby={`home-sw-${x.id}`} className={s.switchBtn} onClick={() => x.set(!x.value)}>
                  <i aria-hidden="true" />
                  <span className={s.srOnly}>{x.value ? t("home.team.on") : t("home.team.off")}</span>
                </button>
              </div>
              <p>{x.text}</p>
            </div>
          ))}
        </div>
        <a className={l.pill} href="#signin" onClick={(e) => { e.preventDefault(); openPanel("up"); }}>{t("home.team.cta")}</a>
      </div>
    </section>
  );
}
