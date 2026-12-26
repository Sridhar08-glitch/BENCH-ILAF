"use client";

// "Ways to start": three tall colour cards side by side (individual, business, home business). Each one says who it is for, lists
// what you get, links to sign-up, and has a real card design rising from its bottom edge with a small floating note.
import Link from "next/link";
import { useI18n } from "@/lib/i18n/client";
import { WAY_DESIGNS, designByTop, designFull } from "@/lib/landing/designs";
import s from "./landing.module.css";

export function WaysToStart() {
  const { t } = useI18n();
  const ways = [
    { cls: s.pathO, dot: s.o, chip: s.pc1, chipDot: s.g, chipText: t("home.ways.saved"), title: t("landing.individualTitle"), text: t("landing.individualText"), list: [t("home.ways.ind1"), t("home.ways.ind2"), t("home.ways.ind3")] },
    { cls: s.pathB, dot: s.b, chip: s.pc2, chipDot: s.o, chipText: t("home.ways.lead"), title: t("landing.businessTitle"), text: t("landing.businessText"), list: [t("home.ways.biz1"), t("home.ways.biz2"), t("home.ways.biz3")] },
    { cls: s.pathG, dot: s.g, chip: s.pc3, chipDot: s.b, chipText: t("home.ways.paid"), title: t("landing.homeTitle"), text: t("landing.homeText"), list: [t("home.ways.home1"), t("home.ways.home2"), t("home.ways.home3")] },
  ];
  return (
    <section id="start" className={`${s.block} ${s.soft}`} aria-labelledby="home-start-title">
      <div className={s.container}>
        <div className={s.secHead}>
          <span className={s.eyebrow}>{t("home.ways.eyebrow")}</span>
          <h2 className={s.title} id="home-start-title">{t("home.ways.title")}</h2>
          <p className={s.desc} style={{ color: "var(--muted)" }}>{t("landing.chooseLead")}</p>
        </div>
        <div className={s.paths}>
          {ways.map((w, i) => (
            <article key={i} className={`${s.path} ${w.cls}`}>
              <div className={s.pathBody}>
                <span className={s.pathTag}><i className={w.dot} aria-hidden="true" />{w.title}</span>
                <p className={s.pathText}>{w.text}</p>
                <ul className={s.pathList}>{w.list.map((x) => <li key={x}>{x}</li>)}</ul>
                <Link className={s.pathCta} href="/register">{t("landing.chooseCta")}</Link>
              </div>
              <div className={s.pathArt} aria-hidden="true">
                <div className={s.pathPhone}>
                  <span className={s.pathNotch} />
                  <div className={s.pathScreen}>
                    <img src={designFull(WAY_DESIGNS[i])} alt="" width={designByTop(WAY_DESIGNS[i]).fw} height={designByTop(WAY_DESIGNS[i]).fh} loading="lazy" decoding="async" />
                  </div>
                </div>
                <span className={`${s.pathChip} ${w.chip}`}><i className={w.chipDot} />{w.chipText}</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
