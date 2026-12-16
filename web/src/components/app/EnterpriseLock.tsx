"use client";

// What shows instead of an Enterprise-only screen (or part of one) on a plan that does not have it. The look lives in
// LockedFeature (an illustration, what the feature gives, a plan comparison); these two keep the names and props the screens use.
import { LockedFeature } from "@/components/app/LockedFeature";
import { PageHead } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import type { EnterpriseFeature } from "@/lib/types";

/** A locked part of a page. `compact` is the small note for inside a form; `feature` names what is locked for the richer card. */
export function EnterpriseLock({ compact, feature }: { compact?: boolean; feature?: EnterpriseFeature }) {
  return <LockedFeature feature={feature} variant={compact ? "inline" : "panel"} />;
}

/** A whole screen that needs Enterprise: the locked screen under the page title, or the screen itself. */
export function EnterpriseGate({ feature, title, sub, children }: { feature: EnterpriseFeature; title: string; sub?: string; children?: React.ReactNode }) {
  const { has, isCompany } = useWs();
  if (!isCompany || has(feature)) return <>{children}</>;
  return (
    <div className="view">
      <PageHead title={title} sub={sub} />
      <LockedFeature feature={feature} variant="screen" />
    </div>
  );
}
