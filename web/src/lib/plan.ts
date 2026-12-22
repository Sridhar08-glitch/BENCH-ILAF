// Which dashboard a person gets: Personal, Company, Enterprise or Employee. Worked out from what the workspace context already
// says (role, workspace kind and the Enterprise feature list of the subscription), so there is one rule for the Home page,
// the upsell cards and the locked screens, and it can be tested without a screen.
import type { AccountType, EnterpriseFeature } from "@/lib/types";

export type PlanKind = "personal" | "company" | "enterprise" | "employee";

/** The Enterprise-only features, in the order the locked screens and the comparison list show them. */
export const ENTERPRISE_FEATURES: readonly EnterpriseFeature[] = ["departments", "directory", "field_rules", "activity_log", "custom_domain", "sign_in_rules", "integrations"];

export interface PlanInput {
  isManager: boolean;
  isCompany: boolean;
  has: (feature: EnterpriseFeature) => boolean;
}

/**
 * - an employee (not owner or admin) always gets the employee dashboard, whatever the plan;
 * - a personal workspace is Personal (it pays per card and has no team);
 * - a company workspace is Enterprise when its plan has any Enterprise feature, else Company.
 * A subscription without a feature list counts as having every feature (the server still decides), see lib/enterprise.ts.
 */
export function planKind({ isManager, isCompany, has }: PlanInput): PlanKind {
  if (!isManager) return "employee";
  if (!isCompany) return "personal";
  return ENTERPRISE_FEATURES.some((f) => has(f)) ? "enterprise" : "company";
}

/** The Enterprise features this plan does not have, in display order (empty on Enterprise). */
export function missingFeatures(has: (feature: EnterpriseFeature) => boolean): EnterpriseFeature[] {
  return ENTERPRISE_FEATURES.filter((f) => !has(f));
}

/** The Home sections a dashboard shows. One table, so each variant can be checked in a test. */
export interface HomeSections {
  /** The dismissible "turn this into a team" suggestion (personal only). */
  teamPrompt: boolean;
  /** The approvals inbox (company managers) instead of the next-step card. */
  approvals: boolean;
  /** The "Grow with a Company plan" card. */
  personalUpsell: boolean;
  /** The card that lists the Enterprise features this company does not have yet. */
  enterpriseTeaser: boolean;
  /** The employee's own-card home instead of the manager dashboard. */
  employeeHome: boolean;
  /** The "Your store" panel: products, orders and the store link (home business owners). */
  homeStore: boolean;
  /** The "Set up your company" panel for someone who signed up as a company or enterprise but is still on a personal workspace. */
  companySetup: boolean;
}

/** A personal workspace whose owner said they sell from home gets the Home Business dashboard. */
export function isHomeBusiness(kind: PlanKind, accountType?: AccountType): boolean {
  return kind === "personal" && accountType === "home_business";
}

export function homeSections(kind: PlanKind, accountType?: AccountType): HomeSections {
  const companyType = accountType === "company" || accountType === "enterprise";
  return {
    teamPrompt: kind === "personal" && !companyType && accountType !== "home_business",
    homeStore: isHomeBusiness(kind, accountType),
    companySetup: kind === "personal" && companyType,
    approvals: kind === "company" || kind === "enterprise",
    personalUpsell: kind === "personal" && accountType !== "home_business",
    enterpriseTeaser: kind === "company",
    employeeHome: kind === "employee",
  };
}
