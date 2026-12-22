"use client";

// What shows instead of a screen the plan does not include (Plan.feature_keys on the server): a short explanation and the way to
// the plans. Nothing here decides access, the server answers 403 plan_feature.
import Link from "next/link";
import { PageHead } from "@/components/app/ui";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";
import { PLAN_FEATURE_LABEL } from "@/lib/planFeatures";
import type { PlanFeatureKey } from "@/lib/types";

export function PlanFeatureLock({ feature }: { feature: PlanFeatureKey }) {
  const { t } = useI18n();
  const name = t(PLAN_FEATURE_LABEL[feature]);
  return (
    <div className="view" data-testid="plan-feature-lock">
      <PageHead title={name} />
      <div className="notice warn" role="status">
        <Icon name="lock" />
        <div className="grow">
          <b>{t("billing.featLockTitle", { feature: name })}</b>
          {t("billing.featLockText")}
          <div style={{ marginBlockStart: 8 }}><Link className="btn sm" href="/app/billing">{t("billing.featLockCta")}</Link></div>
        </div>
      </div>
    </div>
  );
}
