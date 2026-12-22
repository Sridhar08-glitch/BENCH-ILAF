// The Brand center: its tabs, how a tab is read from the address, where the old addresses lead, the four steps of a custom domain and the
// fields the preview marks. Plain functions (no React) so they are tested; the screens only draw what they return.
import { nextStep } from "@/lib/domains/panel";
import type { CustomDomainInfo, FieldPermission, FieldRules } from "@/lib/types";
import type { PlainField } from "@/lib/ops/fields";

export const BRAND_TABS = ["look", "domain", "rules", "templates"] as const;
export type BrandTab = (typeof BRAND_TABS)[number];
/** The Rules tab holds two views: the rules themselves and the changes waiting for approval. */
export type RulesView = "rules" | "approvals";
export interface TabState {
  tab: BrandTab;
  view: RulesView;
}

/**
 * The tabs a workspace has: a personal workspace only has its Look; a company has all four. Templates holds the company's design templates
 * (which every company has) and, with the product team's custom designs switch, the design requests too.
 */
export function availableTabs(o: { company: boolean; customDesigns?: boolean }): BrandTab[] {
  return o.company ? [...BRAND_TABS] : ["look"];
}

/**
 * The tab named in the address (`?tab=` and `?view=`). `?tab=approvals` is kept for the waiting-changes e-mail, which used to link to the
 * fields page with that value. Anything unknown, or a tab this workspace does not have, becomes the first tab (Look).
 */
export function parseBrandTab(tab: string | null | undefined, view?: string | null, available: readonly BrandTab[] = BRAND_TABS): TabState {
  let t = (tab ?? "").trim().toLowerCase();
  let v = (view ?? "").trim().toLowerCase();
  if (t === "approvals") {
    t = "rules";
    v = "approvals";
  }
  const known = (BRAND_TABS as readonly string[]).includes(t) ? (t as BrandTab) : "look";
  const shown = available.includes(known) ? known : (available[0] ?? "look");
  return { tab: shown, view: shown === "rules" && v === "approvals" ? "approvals" : "rules" };
}

/** The address of a tab (Look is the page itself). */
export function tabHref(s: TabState): string {
  if (s.tab === "look") return "/app/brand";
  if (s.tab === "rules" && s.view === "approvals") return "/app/brand?tab=rules&view=approvals";
  return `/app/brand?tab=${s.tab}`;
}

/** Where the old fields page leads now. Its own `?tab=approvals` is kept. */
export function legacyFieldsHref(tab: string | null | undefined): string {
  return tabHref(parseBrandTab(tab === "approvals" ? "approvals" : "rules"));
}

/** Where the old design requests list leads now. */
export const LEGACY_REQUESTS_HREF = "/app/brand?tab=templates";

// ---------------------------------------------------------------- the four steps of a custom domain

export type StepState = "todo" | "current" | "done" | "problem";
export type DomainStepId = "address" | "records" | "verify" | "live";
export interface DomainStep {
  id: DomainStepId;
  state: StepState;
}

/**
 * Where a company is on the way to its own address, only from what the API says:
 *  address: a domain was chosen. records: the DNS records are published. verify: the check has passed. live: the address answers visitors.
 * A failed or expired claim shows the records step as the one to fix; a verified domain whose DNS broke shows the check as the problem;
 * a verified domain that does not answer yet (the plan is not live) leaves the last step as the one to wait for.
 */
export function domainSteps(info: CustomDomainInfo | null): DomainStep[] {
  const mk = (a: StepState, b: StepState, c: StepState, d: StepState): DomainStep[] => [
    { id: "address", state: a },
    { id: "records", state: b },
    { id: "verify", state: c },
    { id: "live", state: d },
  ];
  if (!info) return mk("current", "todo", "todo", "todo");
  switch (nextStep(info)) {
    case "add_records": return mk("done", "current", "todo", "todo");
    case "fix":
    case "retry": return mk("done", "problem", "todo", "todo");
    case "wait": return mk("done", "done", "current", "todo");
    case "repair": return mk("done", "done", "problem", "todo");
    case "done": return mk("done", "done", "done", info.serving ? "done" : "current");
  }
}

/** True when a verified domain does not answer visitors (the plan is not live), so the last step waits. */
export function domainPaused(info: CustomDomainInfo | null): boolean {
  return !!info && info.status === "verified" && !info.serving;
}

// ---------------------------------------------------------------- the fields the preview marks

export const PREVIEW_FIELDS: PlainField[] = ["name", "title", "company", "address", "photo"];
export interface FieldMark {
  field: PlainField;
  permission: Exclude<FieldPermission, "free">;
}

/** The profile fields an employee cannot change freely, for the chips beside the preview (in the order of the rules table). */
export function fieldMarks(rules: Pick<FieldRules, PlainField> | null | undefined): FieldMark[] {
  if (!rules) return [];
  return PREVIEW_FIELDS.flatMap((field) => {
    const permission = rules[field];
    return permission === "locked" || permission === "approval" ? [{ field, permission }] : [];
  });
}

// ---------------------------------------------------------------- the Verified company badge
export type BadgeState = "none" | "waiting" | "verified";

/** Where a company stands on the Verified company badge, from its proven e-mail domains: any verified one wins, else a confirmation still open, else not started. */
export function badgeState(rows: readonly { status: string }[] | null | undefined): BadgeState {
  const list = rows ?? [];
  if (list.some((r) => r.status === "verified")) return "verified";
  return list.some((r) => r.status === "pending") ? "waiting" : "none";
}
