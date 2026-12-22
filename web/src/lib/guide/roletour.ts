// The role tours: one short journey per audience that moves between screens. Plain data and pure functions here;
// the runner is components/guide/RoleTour.tsx, which reuses the page-tour pieces (position.ts, the bubble styles,
// the focus trap). Nothing in this file touches the browser except `startTour`, which only sends an event.
//
// How a step works: it may carry a `route`; the runner opens it, waits for one of the `targets` (CSS selectors, the
// first one that is on screen wins) and points at it. A step whose target never shows up (a feature that is locked
// or hidden for the plan, a menu that is folded on a phone) is skipped, never blocking. A step with no targets is a
// centred note (the first one of each tour).
import { STAFF_ROUTES } from "./roletour-staff";
import { tk, type MessageKey } from "@/lib/i18n";
import { visibleFor } from "@/lib/planFeatures";
import type { EnterpriseFeature, PlanFeatureKey } from "@/lib/types";
import type { PlanKind } from "@/lib/plan";
import type { AccountType } from "@/lib/types";
import { nextIndex } from "./position";
import { stateOf } from "./engine";
import type { ProgressItem } from "./types";

export type RoleTourId = "personal" | "business" | "setup" | "company" | "enterprisestart" | "enterprise" | "employee" | "staff";
export const ROLE_TOUR_IDS: readonly RoleTourId[] = ["personal", "business", "setup", "company", "enterprisestart", "enterprise", "employee", "staff"];

/** The saved rows use this guide id: step_id is the tour id, state is shown (started), done or dismissed. */
export const ROLE_TOUR = "roletour";
/** The id the Assistant's "Take the tour" quick-start chip should carry. */
export const TOUR_QUICK_START = "take_the_tour";
/** The window event `startTour` sends (the guide root listens). */
export const ROLE_TOUR_EVENT = "bench:start-role-tour";
/** Where the position of an unfinished tour is kept on this device. */
export const ROLE_TOUR_STORE = "bench.roletour.v1";
/** The storage key for one person, so two people on one device do not share a position. */
export const localKey = (userId: string | number): string => `${ROLE_TOUR_STORE}.${userId}`;

export interface RoleStep {
  id: string;
  title: MessageKey;
  text: MessageKey;
  /** The page to open first; omitted means "stay where you are". */
  route?: string;
  /** Selectors to point at, in order of preference; the first one on screen is used. None means a centred note. */
  targets?: string[];
  /** A selector to click first (a tab that is closed). */
  openFirst?: string;
  /** Skipped (before it starts) when the plan lacks this Enterprise feature. */
  needs?: EnterpriseFeature;
  /** Left out when the plan's feature list lacks this switch (the screen is not in the menu then). */
  plan?: PlanFeatureKey;
}

/** The sidebar and phone-bar links carry data-guide="app-cards", "staff-support" and so on: the path without slashes. */
export function navGuide(href: string): string {
  return href.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\//g, "-") || "home";
}
const g = (name: string) => `[data-guide="${name}"]`;
const nav = (href: string) => g(navGuide(href));
/** Last-resort pointer: the page title, so a phone (no sidebar) still gets a highlight on the right screen. */
const HEAD = "main h1";

/** The texts of every step, spelled out so each key can be found in the source. */
const TEXTS = {
  introPersonal: [tk("guide.rt.s.introPersonal.title"), tk("guide.rt.s.introPersonal.text")],
  introCompany: [tk("guide.rt.s.introCompany.title"), tk("guide.rt.s.introCompany.text")],
  introEnterprise: [tk("guide.rt.s.introEnterprise.title"), tk("guide.rt.s.introEnterprise.text")],
  introEmployee: [tk("guide.rt.s.introEmployee.title"), tk("guide.rt.s.introEmployee.text")],
  introStaff: [tk("guide.rt.s.introStaff.title"), tk("guide.rt.s.introStaff.text")],
  introBusiness: [tk("guide.rt.s.introBusiness.title"), tk("guide.rt.s.introBusiness.text")],
  introSetup: [tk("guide.rt.s.introSetup.title"), tk("guide.rt.s.introSetup.text")],
  introEntStart: [tk("guide.rt.s.introEntStart.title"), tk("guide.rt.s.introEntStart.text")],
  bStore: [tk("guide.rt.s.bStore.title"), tk("guide.rt.s.bStore.text")],
  bProducts: [tk("guide.rt.s.bProducts.title"), tk("guide.rt.s.bProducts.text")],
  bWhatsapp: [tk("guide.rt.s.bWhatsapp.title"), tk("guide.rt.s.bWhatsapp.text")],
  bOrders: [tk("guide.rt.s.bOrders.title"), tk("guide.rt.s.bOrders.text")],
  sSetup: [tk("guide.rt.s.sSetup.title"), tk("guide.rt.s.sSetup.text")],
  nQuote: [tk("guide.rt.s.nQuote.title"), tk("guide.rt.s.nQuote.text")],
  pCreate: [tk("guide.rt.s.pCreate.title"), tk("guide.rt.s.pCreate.text")],
  pDesign: [tk("guide.rt.s.pDesign.title"), tk("guide.rt.s.pDesign.text")],
  share: [tk("guide.rt.s.share.title"), tk("guide.rt.s.share.text")],
  contacts: [tk("guide.rt.s.contacts.title"), tk("guide.rt.s.contacts.text")],
  analytics: [tk("guide.rt.s.analytics.title"), tk("guide.rt.s.analytics.text")],
  pBilling: [tk("guide.rt.s.pBilling.title"), tk("guide.rt.s.pBilling.text")],
  help: [tk("guide.rt.s.help.title"), tk("guide.rt.s.help.text")],
  cInvite: [tk("guide.rt.s.cInvite.title"), tk("guide.rt.s.cInvite.text")],
  cBrand: [tk("guide.rt.s.cBrand.title"), tk("guide.rt.s.cBrand.text")],
  cRules: [tk("guide.rt.s.cRules.title"), tk("guide.rt.s.cRules.text")],
  cBilling: [tk("guide.rt.s.cBilling.title"), tk("guide.rt.s.cBilling.text")],
  nStructure: [tk("guide.rt.s.nStructure.title"), tk("guide.rt.s.nStructure.text")],
  nActivity: [tk("guide.rt.s.nActivity.title"), tk("guide.rt.s.nActivity.text")],
  nDomain: [tk("guide.rt.s.nDomain.title"), tk("guide.rt.s.nDomain.text")],
  nIntegrations: [tk("guide.rt.s.nIntegrations.title"), tk("guide.rt.s.nIntegrations.text")],
  nEveryday: [tk("guide.rt.s.nEveryday.title"), tk("guide.rt.s.nEveryday.text")],
  eCard: [tk("guide.rt.s.eCard.title"), tk("guide.rt.s.eCard.text")],
  eLocked: [tk("guide.rt.s.eLocked.title"), tk("guide.rt.s.eLocked.text")],
  eShare: [tk("guide.rt.s.eShare.title"), tk("guide.rt.s.eShare.text")],
  eContacts: [tk("guide.rt.s.eContacts.title"), tk("guide.rt.s.eContacts.text")],
  sCompanies: [tk("guide.rt.s.sCompanies.title"), tk("guide.rt.s.sCompanies.text")],
  sSupport: [tk("guide.rt.s.sSupport.title"), tk("guide.rt.s.sSupport.text")],
  sAssistant: [tk("guide.rt.s.sAssistant.title"), tk("guide.rt.s.sAssistant.text")],
  sRequests: [tk("guide.rt.s.sRequests.title"), tk("guide.rt.s.sRequests.text")],
  sBilling: [tk("guide.rt.s.sBilling.title"), tk("guide.rt.s.sBilling.text")],
  sHealth: [tk("guide.rt.s.sHealth.title"), tk("guide.rt.s.sHealth.text")],
} as const;

const step = (id: string, key: keyof typeof TEXTS, rest: Omit<RoleStep, "id" | "title" | "text">): RoleStep => ({
  id,
  title: TEXTS[key][0],
  text: TEXTS[key][1],
  ...rest,
});

// The Brand center tabs carry ids (brand-tab-rules, brand-tab-domain); a tab that is not offered is simply absent.
const BRAND_TABS = [`main [role="tablist"]`, g("brand-steps"), nav("/app/brand"), HEAD];
const HELP = [g("help-menu")];

const S = {
  introPersonal: step("intro", "introPersonal", { route: "/app" }),
  introCompany: step("intro", "introCompany", { route: "/app" }),
  introEnterprise: step("intro", "introEnterprise", { route: "/app" }),
  introEmployee: step("intro", "introEmployee", { route: "/app/cards" }),
  introStaff: step("intro", "introStaff", { route: STAFF_ROUTES.home }),
  introBusiness: step("intro", "introBusiness", { route: "/app" }),
  introSetup: step("intro", "introSetup", { route: "/app" }),
  introEntStart: step("intro", "introEntStart", { route: "/app" }),

  // Home business: the store link on Home, products, the WhatsApp button, orders.
  bStore: step("store", "bStore", { route: "/app", targets: [g("home-store")], plan: "store" }),
  bProducts: step("products", "bProducts", { route: "/app/products", targets: [nav("/app/products"), HEAD], plan: "store" }),
  bWhatsapp: step("whatsapp", "bWhatsapp", { route: "/app/cards", targets: [g("cards-actions"), g("cards-list"), nav("/app/cards")] }),
  bOrders: step("orders", "bOrders", { route: "/app/orders", targets: [nav("/app/orders"), HEAD], plan: "store" }),
  // A company or Enterprise sign-up that is still on a personal workspace: the set-up card on Home; the quote form on the plans page.
  sSetup: step("setup", "sSetup", { route: "/app", targets: [g("company-setup")] }),
  nQuote: step("quote", "nQuote", { route: "/app/billing", targets: [g("enterprise-quote"), nav("/app/billing"), HEAD] }),

  pCreate: step("create", "pCreate", { route: "/app/cards", targets: [g("cards-new")] }),
  pDesign: step("design", "pDesign", { route: "/app/cards", targets: [g("cards-actions"), g("cards-list")] }),
  share: step("share", "share", { route: "/app/share", targets: [g("share-tabs"), nav("/app/share"), HEAD] }),
  contacts: step("contacts", "contacts", { route: "/app/contacts", targets: [g("contacts-tabs"), nav("/app/contacts"), HEAD] }),
  analytics: step("analytics", "analytics", { route: "/app/analytics", targets: [g("analytics-tabs"), nav("/app/analytics"), HEAD] }),
  pBilling: step("billing", "pBilling", { route: "/app/billing", targets: [nav("/app/billing"), HEAD] }),
  help: step("help", "help", { targets: HELP }),

  cInvite: step("invite", "cInvite", { route: "/app/people", targets: [g("team-invite"), nav("/app/people")], plan: "team" }),
  cBrand: step("brand", "cBrand", { route: "/app/brand", targets: BRAND_TABS, plan: "brand" }),
  cRules: step("rules", "cRules", { route: "/app/brand", targets: ["#brand-tab-rules", ...BRAND_TABS], plan: "brand" }),
  cBilling: step("billing", "cBilling", { route: "/app/billing", targets: [nav("/app/billing"), HEAD] }),

  nStructure: step("structure", "nStructure", { route: "/app/people", needs: "departments", targets: [g("departments-main"), nav("/app/directory")], plan: "team" }),
  nActivity: step("activity", "nActivity", { route: "/app/activity", needs: "activity_log", targets: [nav("/app/activity"), HEAD] }),
  nDomain: step("domain", "nDomain", { route: "/app/brand", needs: "custom_domain", targets: ["#brand-tab-domain", ...BRAND_TABS], plan: "brand" }),
  nIntegrations: step("integrations", "nIntegrations", { route: "/app/settings/integrations", needs: "integrations", targets: [g("integrations-list"), g("integrations-add")], plan: "integrations_basic" }),
  nEveryday: step("everyday", "nEveryday", { route: "/app/analytics", targets: [g("analytics-tabs"), nav("/app/analytics"), HEAD] }),

  eCard: step("card", "eCard", { route: "/app/cards", targets: [g("cards-list"), nav("/app/cards")] }),
  eLocked: step("locked", "eLocked", { route: "/app/cards", targets: [g("cards-actions"), g("cards-list")] }),
  eShare: step("share", "eShare", { route: "/app/share", targets: [g("share-tabs"), nav("/app/share"), HEAD] }),
  eContacts: step("contacts", "eContacts", { route: "/app/contacts", targets: [g("contacts-tabs"), nav("/app/contacts"), HEAD] }),

  sCompanies: step("companies", "sCompanies", { route: STAFF_ROUTES.companies, targets: [nav(STAFF_ROUTES.companies), HEAD] }),
  sSupport: step("support", "sSupport", { route: STAFF_ROUTES.support, targets: [nav(STAFF_ROUTES.support), HEAD] }),
  sAssistant: step("assistant", "sAssistant", { route: STAFF_ROUTES.assistant, targets: [`a[href="${STAFF_ROUTES.assistant}"]`, HEAD] }),
  sRequests: step("requests", "sRequests", { route: STAFF_ROUTES.requests, targets: [nav(STAFF_ROUTES.requests), HEAD] }),
  sBilling: step("billing", "sBilling", { route: STAFF_ROUTES.billing, targets: [nav(STAFF_ROUTES.billing), HEAD] }),
  sHealth: step("health", "sHealth", { route: STAFF_ROUTES.health, targets: [nav(STAFF_ROUTES.health), HEAD] }),
};

export interface RoleTourDef {
  id: RoleTourId;
  title: MessageKey;
  steps: RoleStep[];
}

export const ROLE_TOURS: Record<RoleTourId, RoleTourDef> = {
  business: { id: "business", title: tk("guide.rt.title.business"), steps: [S.introBusiness, S.bStore, S.bProducts, S.bWhatsapp, S.bOrders, S.share, S.help] },
  setup: { id: "setup", title: tk("guide.rt.title.setup"), steps: [S.introSetup, S.sSetup, S.nQuote, S.pCreate, S.share, S.help] },
  enterprisestart: { id: "enterprisestart", title: tk("guide.rt.title.enterprisestart"), steps: [S.introEntStart, S.cInvite, S.cBrand, S.nQuote, S.nStructure, S.nIntegrations, S.cBilling] },
  personal: { id: "personal", title: tk("guide.rt.title.personal"), steps: [S.introPersonal, S.pCreate, S.pDesign, S.share, S.contacts, S.analytics, S.pBilling, S.help] },
  company: { id: "company", title: tk("guide.rt.title.company"), steps: [S.introCompany, S.cInvite, S.cBrand, S.cRules, S.share, S.contacts, S.analytics, S.cBilling, S.help] },
  enterprise: { id: "enterprise", title: tk("guide.rt.title.enterprise"), steps: [S.introEnterprise, S.cInvite, S.cBrand, S.nStructure, S.nActivity, S.nDomain, S.nIntegrations, S.nEveryday, S.cBilling] },
  employee: { id: "employee", title: tk("guide.rt.title.employee"), steps: [S.introEmployee, S.eCard, S.eLocked, S.eShare, S.eContacts, S.help] },
  staff: { id: "staff", title: tk("guide.rt.title.staff"), steps: [S.introStaff, S.sCompanies, S.sSupport, S.sAssistant, S.sRequests, S.sBilling, S.sHealth] },
};

export function isRoleTourId(v: unknown): v is RoleTourId {
  return typeof v === "string" && (ROLE_TOUR_IDS as readonly string[]).includes(v);
}

/**
 * The tour that fits a person: the plan kind (the same four kinds the Home page uses) refined by the account type they chose
 * when they signed up. Home business owners get the store tour, a company or Enterprise sign-up still on a personal workspace
 * gets the set-up tour, and an Enterprise sign-up whose company is not on Enterprise yet gets the way to the quote.
 */
export function roleTourFor(kind: PlanKind, accountType?: AccountType): RoleTourId {
  if (kind === "personal") {
    if (accountType === "home_business") return "business";
    if (accountType === "company" || accountType === "enterprise") return "setup";
  }
  if (kind === "company" && accountType === "enterprise") return "enterprisestart";
  return kind;
}

/** The steps of a tour that make sense for this plan: a step that needs an Enterprise feature, or a switch the plan lacks, is left out. */
export function stepsFor(id: RoleTourId, has: (f: EnterpriseFeature) => boolean = () => true, features?: readonly string[]): RoleStep[] {
  return ROLE_TOURS[id].steps.filter((s) => (!s.needs || has(s.needs)) && visibleFor(s.plan, features));
}

// ---- progress

export type TourStatus = "new" | "started" | "done" | "dismissed";

/** What the saved rows say about a tour (the server rows follow the person across devices). */
export function tourStatus(progress: ProgressItem[] | undefined, id: RoleTourId): TourStatus {
  const s = progress ? stateOf(progress, ROLE_TOUR, id) : null;
  return s === "done" ? "done" : s === "dismissed" ? "dismissed" : s === "shown" ? "started" : "new";
}

/** The "Take the tour" card on Home shows until the tour is finished or put away. */
export const tourCardVisible = (status: TourStatus): boolean => status === "new" || status === "started";

/** The local copy (this device): where the person stopped. Never trusted over the saved rows for "done". */
export interface LocalTour {
  id: RoleTourId;
  step: string;
}
export function parseLocal(raw: string | null): LocalTour | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<LocalTour>;
    return isRoleTourId(v.id) && typeof v.step === "string" ? { id: v.id, step: v.step } : null;
  } catch {
    return null;
  }
}
export const serializeLocal = (v: LocalTour): string => JSON.stringify(v);

/** Where to begin: the saved step when it still exists in the (plan-filtered) list, else the first one. */
export function startIndex(steps: RoleStep[], savedStep: string | null | undefined): number {
  const i = savedStep ? steps.findIndex((s) => s.id === savedStep) : -1;
  return i > 0 ? i : 0;
}

// ---- stepping

/** The path part of a route, for comparing "where I am" with "where this step wants me". */
export const pathOf = (route: string): string => route.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
export const needsNavigation = (current: string, step: RoleStep): boolean => !!step.route && pathOf(current) !== pathOf(step.route);

/** After `from`, the next step to try in a direction, passing over the indexes already found to be missing. null when none is left. */
export function stepAfter(from: number, dir: 1 | -1, total: number, skipped: ReadonlySet<number>): number | null {
  return nextIndex(from, dir, Array.from({ length: total }, (_, i) => !skipped.has(i)));
}

/** "Step n of m" counts only the steps that are not skipped. */
export function progressLabel(index: number, total: number, skipped: ReadonlySet<number>): { n: number; total: number } {
  let n = 0;
  for (let i = 0; i <= index && i < total; i++) if (!skipped.has(i)) n++;
  return { n, total: total - skipped.size };
}

/** First element of the list of selectors that `isShown` accepts (the DOM lookup is passed in so this stays testable). */
export function firstShown(targets: string[] | undefined, isShown: (selector: string) => boolean): string | null {
  for (const t of targets ?? []) if (isShown(t)) return t;
  return null;
}

// ---- starting from anywhere

/** Ask the app to start a tour: the person's own one, or a given one. The Assistant chip calls `startTour()`. */
export function startTour(id?: RoleTourId): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ROLE_TOUR_EVENT, { detail: id ?? null }));
}
