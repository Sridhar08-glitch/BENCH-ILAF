"use client";

// Section 02: pick a way to share and watch a small scene play on the stage. The scenes are one lazy-loaded file.
import dynamic from "next/dynamic";
import { useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/lib/i18n/client";
import { SHARE_SCENES, TONE_COLOR } from "@/lib/landing/content";
import l from "./landing.module.css";
import s from "./share.module.css";

const Scene = dynamic(() => import("./ShareScenes"), { loading: () => <div className={s.xs} style={{ minBlockSize: 320 }} aria-hidden="true" /> });

export function ShareStage() {
  const { t } = useI18n();
  const [on, setOn] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const scene = SHARE_SCENES[on];

  // Arrow keys move between the ways, like any tab list.
  const keys = (e: KeyboardEvent) => {
    const down = e.key === "ArrowDown" || e.key === "ArrowRight";
    const up = e.key === "ArrowUp" || e.key === "ArrowLeft";
    if (!down && !up && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = SHARE_SCENES.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (on + (down ? 1 : -1) + n) % n;
    setOn(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="share" className={`${l.block} ${l.or}`} aria-labelledby="home-share-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.share.eyebrow")}</span>
          <h2 className={l.title} id="home-share-title">{t("home.share.title")}</h2>
          <p className={l.desc}>{t("home.share.lead")}</p>
        </div>
        <div className={s.shgrid}>
          <div className={s.shlist} role="tablist" aria-label={t("home.share.listAria")} aria-orientation="vertical" onKeyDown={keys}>
            {SHARE_SCENES.map((x, i) => (
              <button
                key={x.id}
                ref={(el) => { tabs.current[i] = el; }}
                type="button"
                role="tab"
                id={`home-share-tab-${x.id}`}
                aria-selected={on === i}
                aria-controls="home-share-stage"
                tabIndex={on === i ? 0 : -1}
                className={s.shb}
                onClick={() => setOn(i)}
              >
                <i style={{ background: TONE_COLOR[x.tone] }} aria-hidden="true" />
                <span><b>{t(x.title)}</b><small>{t(x.short)}</small></span>
              </button>
            ))}
          </div>
          <div className={`${l.hard} ${s.stage}`} id="home-share-stage" role="tabpanel" aria-labelledby={`home-share-tab-${scene.id}`}>
            <div className={s.stbar} aria-hidden="true"><i /><i /><i /><span>{t(scene.title)}</span></div>
            <div className={s.stbody}><Scene id={scene.id} key={scene.id} /></div>
            <p className={s.stcap} aria-live="polite">{t(scene.long)}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
