"use client";

// The two plan cards of Home: "Grow with a Company plan" for a personal owner, and the list of Enterprise features a Company plan
// does not have yet. They only explain and link: choosing a plan happens on the billing page, the quote form is there too.
import Link from "next/link";
import { BrandDots } from "@/components/app/BrandDots";
import { LOCKED_FEATURES } from "@/components/app/lockedFeatures";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { ENTERPRISE_FORM_HREF } from "@/lib/enterprise";
import { useI18n } from "@/lib/i18n/client";
import { missingFeatures } from "@/lib/plan";
import s from "./home.module.css";

export function PersonalUpsell() {
  const { t } = useI18n();
  const benefits = [t("dash.planPersonal1"), t("dash.planPersonal2"), t("dash.planPersonal3")];
  return (
    <section className={`panel card ${s.plan}`} aria-labelledby="plan-up-title" data-testid="personal-upsell">
      <div className={s.planCopy}>
        <h2 id="plan-up-title"><BrandDots size="s" />{t("dash.planPersonalTitle")}</h2>
        <p>{t("dash.planPersonalText")}</p>
        <ul className={s.planList}>
          {benefits.map((b) => (
            <li key={b}><span className={s.planTick}><Icon name="check" size="s" /></span>{b}</li>
          ))}
        </ul>
        <Link className="btn" href="/app/billing">{t("dash.planPersonalCta")}</Link>
      </div>
      <div className={s.team} aria-hidden="true">
        <span className={s.teamCard}><i /><b /><b /></span>
        <span className={`${s.teamCard} ${s.teamCard2}`}><i /><b /><b /></span>
        <span className={`${s.teamCard} ${s.teamCard3}`}><i /><b /><b /></span>
        <span className={s.teamRing} />
      </div>
    </section>
  );
}

export function EnterpriseTeaser() {
  const { t, number } = useI18n();
  const { role, has } = useWs();
  const missing = missingFeatures(has);
  if (missing.length === 0) return null;
  return (
    <section className={`panel card ${s.plan} ${s.planDark}`} aria-labelledby="plan-ent-title" data-testid="enterprise-teaser">
      <div className={s.planCopy}>
        <h2 id="plan-ent-title"><BrandDots size="s" />{t("dash.planTeaserTitle")}</h2>
        <p>{t("dash.planTeaserText", { n: number(missing.length) })}</p>
        <ul className={s.featChips}>
          {missing.map((f) => (
            <li key={f}><Icon name={LOCKED_FEATURES[f].icon} size="s" />{t(LOCKED_FEATURES[f].name)}<Icon name="lock" size="s" /></li>
          ))}
        </ul>
        <div className={s.planActs}>
          {role === "owner" ? <Link className="btn" href={ENTERPRISE_FORM_HREF}>{t("dash.planTeaserCta")}</Link> : <small>{t("dash.planTeaserAdmin")}</small>}
          <Link className="btn ghost" href="/app/billing">{t("dash.lockSeePlans")}</Link>
        </div>
      </div>
    </section>
  );
}
