// The three plans in color. No prices on purpose: the plans and prices are decided and shown on the pricing page.
import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";
import l from "./landing.module.css";

export async function Plans() {
  const { t } = await getI18n();
  const plans = [
    { cls: l.plG, tag: t("home.plans.ind.tag"), name: t("home.plans.ind.name"), text: t("home.plans.ind.text"), list: [t("home.plans.ind.l1"), t("home.plans.ind.l2"), t("home.plans.ind.l3"), t("home.plans.ind.l4")], cta: t("home.plans.ind.cta"), href: "/register" },
    { cls: l.plO, tag: t("home.plans.biz.tag"), name: t("home.plans.biz.name"), text: t("home.plans.biz.text"), list: [t("home.plans.biz.l1"), t("home.plans.biz.l2"), t("home.plans.biz.l3"), t("home.plans.biz.l4")], cta: t("home.plans.biz.cta"), href: "/register" },
    { cls: l.plB, tag: t("home.plans.ent.tag"), name: t("home.plans.ent.name"), text: t("home.plans.ent.text"), list: [t("home.plans.ent.l1"), t("home.plans.ent.l2"), t("home.plans.ent.l3"), t("home.plans.ent.l4")], cta: t("home.plans.ent.cta"), href: "/request-access" },
  ];
  return (
    <section id="plans" className={`${l.block} ${l.wh}`} aria-labelledby="home-plans-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.plans.eyebrow")}</span>
          <h2 className={l.title} id="home-plans-title">{t("home.plans.title")}</h2>
          <p className={l.desc} style={{ color: "var(--muted)" }}>{t("home.plans.lead")}</p>
        </div>
        <div className={l.plans}>
          {plans.map((p) => (
            <article className={`${l.pl} ${p.cls}`} key={p.name}>
              <span className={l.plTag}>{p.tag}</span>
              <h3>{p.name}</h3>
              <p>{p.text}</p>
              <ul>{p.list.map((x) => <li key={x}>{x}</li>)}</ul>
              <Link className={l.pill} href={p.href}>{p.cta}</Link>
            </article>
          ))}
        </div>
        <p style={{ marginBlockStart: 22 }}><Link href="/pricing" style={{ fontWeight: 700, color: "var(--black)" }}>{t("landing.seePricing")}</Link></p>
      </div>
    </section>
  );
}
