// "Everything inside": ten colored tiles. Each tile is a plain link to its own slide-in list on the same page (a:target), and the lists are
// drawn by the server, so they open the moment the page is on screen, with no script. DrawerEnhance adds focus handling and Escape.
import { getI18n } from "@/lib/i18n/server";
import { FEATURE_GROUPS, MOSAIC_CARDS, TONE_COLOR } from "@/lib/landing/content";
import { DESIGNS, designImage } from "@/lib/landing/designs";
import { FEATURE_TEXT } from "@/lib/landing/features";
import { DrawerEnhance } from "./DrawerEnhance";
import l from "./landing.module.css";
import s from "./sections.module.css";

const HEAD: Record<string, { bg: string; fg: string }> = {
  co: { bg: "#FF6B35", fg: "#0A0A0A" }, cb: { bg: "#3B82F6", fg: "#fff" }, cg: { bg: "#10B981", fg: "#0A0A0A" }, ck: { bg: "#0A0A0A", fg: "#fff" }, cw: { bg: "#fff", fg: "#0A0A0A" },
};

export async function FeatureMosaic() {
  const { t } = await getI18n();
  return (
    <section id="more" className={`${l.block} ${l.soft}`} aria-labelledby="home-more-title">
      <div className={l.container}>
        <div className={l.secHead}>
          <span className={l.eyebrow}>{t("home.more.eyebrow")}</span>
          <h2 className={l.title} id="home-more-title">{t("home.more.title")}</h2>
          <p className={l.desc} style={{ color: "var(--muted)" }}>{t("home.more.lead")}</p>
        </div>
        <div className={s.mos}>
          {FEATURE_GROUPS.map((g) => {
            const text = FEATURE_TEXT[g.id];
            return (
              <a key={g.id} href={`#more-${g.id}`} className={`${s.mt} ${s[g.tile]} ${g.size ? s[g.size] : ""}`} data-drawer={g.id}>
                <span className={s.mtHead}><h3>{t(text.title)}</h3><p>{t(text.sub)}</p></span>
                <span className={s.ch}>{text.chips.map((c) => <span key={c}>{t(c)}</span>)}</span>
                <span className={s.go}>{t("home.more.see")}</span>
                {"art" in g && g.art === "cards" && (
                  <span className={s.art} aria-hidden="true">
                    {MOSAIC_CARDS.map((n) => <img key={n} src={designImage(DESIGNS[n].top, "sm")} alt="" width={120} height={255} loading="lazy" decoding="async" />)}
                  </span>
                )}
                {"art" in g && g.art === "bars" && (
                  <span className={s.art} style={{ alignItems: "flex-end" }} aria-hidden="true">
                    <span className={s.bars2}>
                      {[40, 70, 55, 90].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${-0.5 * i}s` }} />)}
                    </span>
                  </span>
                )}
                {"art" in g && g.art === "dots" && (
                  <span className={s.art} style={{ alignItems: "center", insetBlockEnd: 22 }} aria-hidden="true">
                    <span className={s.dots3}>
                      {["#FF6B35", "#3B82F6", "#10B981", "#0A0A0A"].map((c) => <i key={c} style={{ background: c }} />)}
                    </span>
                  </span>
                )}
              </a>
            );
          })}
        </div>
      </div>

      {FEATURE_GROUPS.map((g) => {
        const text = FEATURE_TEXT[g.id];
        const head = HEAD[g.tile];
        return (
          <div key={g.id} id={`more-${g.id}`} className={s.dwrap} role="dialog" aria-modal="true" aria-labelledby={`more-${g.id}-title`}>
            <a className={s.shade} href="#more" tabIndex={-1} aria-hidden="true" />
            <div className={s.drawer}>
              <div className={s.dh} style={{ background: head.bg, color: head.fg }}>
                <div><small>{t("home.more.kicker")}</small><h3 id={`more-${g.id}-title`}>{t(text.title)}</h3></div>
                <a className={s.dclose} href="#more" aria-label={t("home.more.close")}>×</a>
              </div>
              <div className={s.dbody}>
                {text.items.map((f, k) => (
                  <div className={s.df} key={f.title} style={{ animationDelay: `${k * 35}ms` }}>
                    <b><i style={{ background: TONE_COLOR[g.tone] }} aria-hidden="true" />{t(f.title)}</b>
                    <p>{t(f.text)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <DrawerEnhance />
    </section>
  );
}
