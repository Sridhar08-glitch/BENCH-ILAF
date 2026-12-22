// The next-step checklists of a Company and of an Enterprise owner on Home. Pure rules: what is done comes from facts the
// dashboard already loads (guide context, workspace detail, activity log count), so each rule is tested without a screen.
import type { MessageKey } from "@/lib/i18n";
import { tk } from "@/lib/i18n";
import { visibleFor } from "@/lib/planFeatures";
import type { PlanFeatureKey } from "@/lib/types";

export type PlanStepId = "company-brand" | "invite" | "first-lead" | "departments" | "directory" | "integrations" | "domain" | "activity";

/** What the rules look at. A value that has not loaded yet reads as "not done" (null / 0 / false). */
export interface PlanFacts {
  brandLogo: boolean;
  brandColours: boolean;
  /** Other people in the company: invited, active or suspended. */
  teamSize: number;
  leads: number;
  departments: number;
  directoryEnabled: boolean;
  webhooks: number;
  /** The company's verified custom domain, or null. */
  customDomain: string | null;
  /** How many entries the activity log holds. */
  auditEvents: number;
}

export interface PlanStep {
  id: PlanStepId;
  title: MessageKey;
  text: MessageKey;
  href: string;
  done: boolean;
  /** The plan switch the step's screen needs: the step is not listed without it. */
  plan?: PlanFeatureKey;
}

export const EMPTY_FACTS: PlanFacts = {
  brandLogo: false, brandColours: false, teamSize: 0, leads: 0, departments: 0, directoryEnabled: false, webhooks: 0, customDomain: null, auditEvents: 0,
};

/** Company: set the brand, bring people in, get the first contact. */
export function companySteps(f: PlanFacts): PlanStep[] {
  return [
    { id: "company-brand", title: tk("dash.planStepBrand"), text: tk("dash.planStepBrandText"), href: "/app/brand", done: f.brandLogo || f.brandColours, plan: "brand" },
    { id: "invite", title: tk("dash.planStepInvite"), text: tk("dash.planStepInviteText"), href: "/app/people", done: f.teamSize > 0, plan: "team" },
    { id: "first-lead", title: tk("dash.planStepLead"), text: tk("dash.planStepLeadText"), href: "/app/share", done: f.leads > 0 },
  ];
}

/** Enterprise: departments, the public directory, integrations, the company's own domain and a look at the activity log. */
export function enterpriseSteps(f: PlanFacts): PlanStep[] {
  return [
    { id: "departments", title: tk("dash.planStepDepartments"), text: tk("dash.planStepDepartmentsText"), href: "/app/departments", done: f.departments > 0, plan: "team" },
    { id: "directory", title: tk("dash.planStepDirectory"), text: tk("dash.planStepDirectoryText"), href: "/app/directory", done: f.directoryEnabled },
    { id: "integrations", title: tk("dash.planStepIntegrations"), text: tk("dash.planStepIntegrationsText"), href: "/app/settings/integrations", done: f.webhooks > 0, plan: "integrations_basic" },
    { id: "domain", title: tk("dash.planStepDomain"), text: tk("dash.planStepDomainText"), href: "/app/directory", done: !!f.customDomain },
    { id: "activity", title: tk("dash.planStepActivity"), text: tk("dash.planStepActivityText"), href: "/app/activity", done: f.auditEvents > 0 },
  ];
}

/** The checklist for a plan kind. With the plan's feature keys, only the steps whose screens the plan has are listed. */
export function planSteps(kind: "company" | "enterprise", f: PlanFacts, features?: readonly string[]): PlanStep[] {
  return (kind === "enterprise" ? enterpriseSteps(f) : companySteps(f)).filter((x) => visibleFor(x.plan, features));
}

/** The first step that is not done yet (what to do next), or null when everything is. */
export function nextStep(steps: readonly PlanStep[]): PlanStep | null {
  return steps.find((s) => !s.done) ?? null;
}

export function stepsDone(steps: readonly PlanStep[]): number {
  return steps.filter((s) => s.done).length;
}
