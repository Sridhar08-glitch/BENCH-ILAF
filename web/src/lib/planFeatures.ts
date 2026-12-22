// The per-plan product switches (backend billing/features.py): what a plan includes, the words for each, and which screen belongs
// to which switch. The server refuses (403 plan_feature); this only locks the menu and explains on the screen. A subscription
// without the list (an older answer, or a workspace with no plan row) is treated as having every feature.
import { tk, type MessageKey } from "@/lib/i18n";
import type { PlanFeatureKey, Subscription } from "@/lib/types";

/** Every key, in the order the lists show them (the same order as the server). */
export const PLAN_FEATURE_KEYS: readonly PlanFeatureKey[] = ["store", "events", "network", "suggestions", "partnerships", "analytics_full", "team", "brand", "integrations_basic"];

export const PLAN_FEATURE_LABEL: Record<PlanFeatureKey, MessageKey> = {
  store: tk("billing.feat.store"),
  events: tk("billing.feat.events"),
  network: tk("billing.feat.network"),
  suggestions: tk("billing.feat.suggestions"),
  partnerships: tk("billing.feat.partnerships"),
  analytics_full: tk("billing.feat.analytics_full"),
  team: tk("billing.feat.team"),
  brand: tk("billing.feat.brand"),
  integrations_basic: tk("billing.feat.integrations_basic"),
};

/** Does the plan include the feature? True when the server sent no list. */
export function hasPlanFeature(sub: Pick<Subscription, "feature_keys"> | null | undefined, key: PlanFeatureKey): boolean {
  const keys = sub?.feature_keys;
  return keys === undefined ? true : keys.includes(key);
}

/** The labels of the features a plan includes, in display order (unknown keys are ignored). */
export function includedFeatures(keys: readonly string[] | undefined): MessageKey[] {
  return PLAN_FEATURE_KEYS.filter((k) => keys?.includes(k)).map((k) => PLAN_FEATURE_LABEL[k]);
}

/** A list with every feature is shown as one line ("everything"), not nine. */
export const includesAll = (keys: readonly string[] | undefined): boolean => PLAN_FEATURE_KEYS.every((k) => keys?.includes(k));

/** The screens that need a switch: the first matching prefix decides. Analytics stays open (only its detail views are full analytics). */
const PATH_FEATURE: readonly [RegExp, PlanFeatureKey][] = [
  [/^\/app\/events(\/|$)/, "events"],
  [/^\/app\/partnerships(\/|$)/, "partnerships"],
  [/^\/app\/(network|discover)(\/|$)/, "network"],
  [/^\/app\/(people|team)(\/|$)/, "team"],
  [/^\/app\/brand(\/|$)/, "brand"],
  [/^\/app\/(products|customers|reviews|members|kitchen|orders|bookings)(\/|$)/, "store"],
  [/^\/app\/settings\/(developers|integrations)(\/|$)/, "integrations_basic"],
];

/** The switch a screen belongs to, or null when the screen is open to every plan. */
export function planFeatureForPath(pathname: string): PlanFeatureKey | null {
  const hit = PATH_FEATURE.find(([re]) => re.test(pathname));
  return hit ? hit[1] : null;
}

// ---- what is shown at all
// A workspace without a feature does not see its things (no menu entry, no Home panel, no search result); only a page opened by its
// address still explains itself (PlanFeatureLock). One rule, here, so the menus, the search, Home and the tours agree.

/** The feature list a workspace has: undefined when the server sent none (loading or absent data: then everything is allowed). */
export type AllowedKeys = readonly string[] | undefined;

/** One switch, or any of several (none needed: shown). With no list at all everything shows. */
export function visibleFor(feature: PlanFeatureKey | readonly PlanFeatureKey[] | null | undefined, allowed: AllowedKeys): boolean {
  if (allowed === undefined || feature === null || feature === undefined) return true;
  const need = typeof feature === "string" ? [feature] : feature;
  return need.length === 0 || need.some((k) => allowed.includes(k));
}

/** The Network hub (Events, Discover, Partnerships, Integrations) shows when any one of these is there. */
export const HUB_FEATURES: readonly PlanFeatureKey[] = ["events", "network", "partnerships", "integrations_basic"];

/** The switch (or switches, any of) a menu entry or search result needs, from its address (query and hash are ignored). */
export function featureForHref(href: string): PlanFeatureKey | readonly PlanFeatureKey[] | null {
  const path = href.split(/[?#]/)[0];
  if (/^\/app\/ecosystem(\/|$)/.test(path)) return HUB_FEATURES;
  return planFeatureForPath(path);
}

/** Is the screen at this address shown (in menus, search, tours) to a workspace with these features? */
export const hrefVisible = (href: string, allowed: AllowedKeys): boolean => visibleFor(featureForHref(href), allowed);

/** A free trial (or an account with no plan): a list that is there and holds none of the nine switches. */
export const hasNoPaidFeatures = (allowed: AllowedKeys): boolean => allowed !== undefined && !PLAN_FEATURE_KEYS.some((k) => allowed.includes(k));
