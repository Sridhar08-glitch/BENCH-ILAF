"use client";

// What a plan without an Enterprise feature sees instead of it. Three sizes:
//  - "screen": a whole page: an animated illustration, what the feature gives, the plan comparison and the way to ask for it;
//  - "panel": the same as a card inside a page (a tab, a section);
//  - "inline": the small note used inside a form.
// The owner is sent to the quote form; an admin is told to ask the owner. Nothing here decides access (the server does).
import Link from "next/link";
import { BrandDots } from "@/components/app/BrandDots";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { ENTERPRISE_FORM_HREF } from "@/lib/enterprise";
import { useI18n } from "@/lib/i18n/client";
import { ENTERPRISE_FEATURES } from "@/lib/plan";
import type { EnterpriseFeature } from "@/lib/types";
import { LOCKED_FEATURES } from "./lockedFeatures";
import s from "./lockedfeature.module.css";

export type LockedVariant = "screen" | "panel" | "inline";

export function LockedFeature({ feature, variant = "panel" }: { feature?: EnterpriseFeature; variant?: LockedVariant }) {
  const { t } = useI18n();
  const { role, has } = useWs();
  const info = feature ? LOCKED_FEATURES[feature] : null;
  const owner = role === "owner";
  const cta = owner ? (
    <Link className="btn" href={ENTERPRISE_FORM_HREF}>{t("billing.entLockCta")}</Link>
  ) : (
    <small>{t("billing.entLockAdmin")}</small>
  );

  if (variant === "inline") {
    return (
      <div className="notice warn" role="status" data-testid="enterprise-lock">
        <Icon name="lock" />
        <div className="grow">
          <b>{t("billing.entLockTitle")}</b>
          {info ? t(info.text) : null}
          <div style={{ marginBlockStart: 8 }}>{owner ? <Link className="btn sm" href={ENTERPRISE_FORM_HREF}>{t("billing.entLockCta")}</Link> : <small>{t("billing.entLockAdmin")}</small>}</div>
        </div>
      </div>
    );
  }

  const others = ENTERPRISE_FEATURES.filter((f) => f !== feature);
  return (
    <section className={`${s.box} ${variant === "screen" ? s.screen : ""}`} data-testid="enterprise-lock" aria-labelledby="locked-title">
      <div className={s.copy}>
        <span className={s.eyebrow}><Icon name="lock" size="s" />{t("dash.lockOpening")}</span>
        <h2 id="locked-title" className={s.title}>{info ? t(info.name) : t("billing.entLockTitle")}</h2>
        <p className={s.text}>{info ? t(info.text) : t("billing.entLockText")}</p>
        {info && <p className={s.ask}>{t("billing.entLockTitle")}</p>}
        {info && (
          <ul className={s.benefits} aria-label={t("dash.lockWhatYouGet")}>
            {info.benefits.map((b, i) => (
              <li key={b} style={{ animationDelay: `${0.12 * i}s` }}><span className={s.tick}><Icon name="check" size="s" /></span>{t(b)}</li>
            ))}
          </ul>
        )}
        <div className={s.acts}>
          {cta}
          <Link className="btn ghost" href="/app/billing">{t("dash.lockSeePlans")}</Link>
        </div>
      </div>
      {variant === "screen" && (
        <div className={s.art} aria-hidden="true">
          <span className={s.glow} />
          <span className={s.orbit}><i /><i /><i /></span>
          <span className={s.tile}>
            <Icon name={info?.icon ?? "lock"} />
            <span className={s.lockBadge}><Icon name="lock" size="s" /></span>
          </span>
          {others.slice(0, 3).map((f, i) => (
            <span key={f} className={`${s.chip} ${[s.c1, s.c2, s.c3][i]}`}><Icon name={LOCKED_FEATURES[f].icon} size="s" />{t(LOCKED_FEATURES[f].name)}</span>
          ))}
          <BrandDots size="m" hop className={s.dotsArt} />
        </div>
      )}
      <PlanCompare feature={feature} has={has} />
    </section>
  );
}

/** Your plan against Enterprise: every Enterprise feature with a lock or a check, the one that sent the person here marked. */
function PlanCompare({ feature, has }: { feature?: EnterpriseFeature; has: (f: EnterpriseFeature) => boolean }) {
  const { t } = useI18n();
  return (
    <div className={s.compare}>
      <div className={s.cmpHead}>
        <b>{t("dash.lockCompare")}</b>
        <span className={s.cmpPlans}><span className="pill">{t("dash.lockYourPlan")}</span><span aria-hidden="true" className="flip-rtl">→</span><span className="pill accent">{t("dash.lockEyebrow")}</span></span>
      </div>
      <ul className={s.cmpList}>
        {ENTERPRISE_FEATURES.map((f) => {
          const on = has(f);
          return (
            <li key={f} className={`${s.row} ${f === feature ? s.here : ""}`}>
              <span className={s.rowIcon}><Icon name={LOCKED_FEATURES[f].icon} size="s" /></span>
              <span className={s.rowName}>{t(LOCKED_FEATURES[f].name)}</span>
              <span className={on ? s.yes : s.no} title={on ? t("dash.lockIncluded") : t("dash.lockNotIncluded")}>
                <Icon name={on ? "check" : "lock"} size="s" />
                <span className="sr-only">{on ? t("dash.lockIncluded") : t("dash.lockNotIncluded")}</span>
              </span>
              <span className={s.yes} title={t("dash.lockIncluded")}><Icon name="check" size="s" /><span className="sr-only">{t("dash.lockIncluded")}</span></span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
