import { describe, expect, it } from "vitest";
import { hasNoPaidFeatures, hasPlanFeature, hrefVisible, includedFeatures, includesAll, PLAN_FEATURE_KEYS, planFeatureForPath, visibleFor } from "./planFeatures";
import type { Subscription } from "./types";

const base: Subscription = { status: "active", plan_code: "starter", seats_total: 1, seats_used: 1, starts_at: null, ends_at: null, grace_ends_at: null, live: true };

describe("plan features", () => {
  it("locks only what the server list leaves out", () => {
    const sub: Subscription = { ...base, feature_keys: ["store", "events"] };
    expect(hasPlanFeature(sub, "store")).toBe(true);
    expect(hasPlanFeature(sub, "brand")).toBe(false);
    expect(hasPlanFeature({ ...base, feature_keys: [...PLAN_FEATURE_KEYS] }, "partnerships")).toBe(true);
  });

  it("locks nothing when the server sent no list", () => {
    expect(hasPlanFeature(base, "team")).toBe(true);
    expect(hasPlanFeature(undefined, "brand")).toBe(true);
  });

  it("maps a screen to its switch and leaves the open screens alone", () => {
    expect(planFeatureForPath("/app/events/abc")).toBe("events");
    expect(planFeatureForPath("/app/partnerships")).toBe("partnerships");
    expect(planFeatureForPath("/app/discover")).toBe("network");
    expect(planFeatureForPath("/app/people")).toBe("team");
    expect(planFeatureForPath("/app/brand")).toBe("brand");
    expect(planFeatureForPath("/app/products")).toBe("store");
    expect(planFeatureForPath("/app/settings/developers")).toBe("integrations_basic");
    for (const open of ["/app", "/app/cards", "/app/analytics", "/app/billing", "/app/ecosystem", "/app/eventsx"]) expect(planFeatureForPath(open)).toBeNull();
  });

  it("lists the labels of the included features in order", () => {
    expect(includedFeatures(["events", "store", "nope"])).toEqual(["billing.feat.store", "billing.feat.events"]);
    expect(includesAll([...PLAN_FEATURE_KEYS])).toBe(true);
    expect(includesAll(["store"])).toBe(false);
  });
});

describe("restaurant screens", () => {
  it("the kitchen board and the tables page need the store switch", () => {
    expect(planFeatureForPath("/app/kitchen")).toBe("store");
    expect(planFeatureForPath("/app/products/tables")).toBe("store");
  });
});

// What each plan sees. The free trial has no keys at all; Starter and Professional follow the seeded plans.
const FREE: string[] = [];
const STARTER = ["store", "events", "analytics_full"];
const PROFESSIONAL = PLAN_FEATURE_KEYS.filter((k) => k !== "suggestions" && k !== "partnerships");
const ALL = [...PLAN_FEATURE_KEYS];
const SCREENS = ["/app/products", "/app/orders", "/app/customers", "/app/reviews", "/app/members", "/app/kitchen", "/app/products/tables", "/app/bookings", "/app/events", "/app/people", "/app/brand", "/app/network", "/app/discover", "/app/partnerships", "/app/ecosystem", "/app/settings/developers", "/app/settings/integrations", "/app/analytics", "/app/cards", "/app/share", "/app/billing", "/app"];
const SHOWN = (keys: string[] | undefined) => SCREENS.filter((h) => hrefVisible(h, keys));

describe("what is shown at all", () => {
  it("shows everything when the list is absent (loading or no data)", () => {
    expect(visibleFor("store", undefined)).toBe(true);
    expect(visibleFor(["events", "network"], undefined)).toBe(true);
    expect(SHOWN(undefined)).toEqual(SCREENS);
    expect(hasNoPaidFeatures(undefined)).toBe(false);
  });

  it("needs one switch, or any of several, and nothing for an open screen", () => {
    expect(visibleFor("team", ["store"])).toBe(false);
    expect(visibleFor("store", ["store"])).toBe(true);
    expect(visibleFor(["events", "network"], ["network"])).toBe(true);
    expect(visibleFor(["events", "network"], [])).toBe(false);
    expect(visibleFor(null, [])).toBe(true);
  });

  it("hides every paid screen on the free trial and keeps the open ones", () => {
    expect(SHOWN(FREE)).toEqual(["/app/analytics", "/app/cards", "/app/share", "/app/billing", "/app"]);
    expect(hasNoPaidFeatures(FREE)).toBe(true);
  });

  it("Starter shows the store and events, not team, brand, network, partnerships or integrations", () => {
    expect(SHOWN(STARTER)).toEqual(["/app/products", "/app/orders", "/app/customers", "/app/reviews", "/app/members", "/app/kitchen", "/app/products/tables", "/app/bookings", "/app/events", "/app/ecosystem", "/app/analytics", "/app/cards", "/app/share", "/app/billing", "/app"]);
    expect(hasNoPaidFeatures(STARTER)).toBe(false);
  });

  it("the hub is there when any one of events, network, partnerships or integrations is", () => {
    for (const k of ["events", "network", "partnerships", "integrations_basic"]) expect(hrefVisible("/app/ecosystem", [k])).toBe(true);
    expect(hrefVisible("/app/ecosystem", ["store", "team", "brand"])).toBe(false);
  });

  it("Professional hides only partnerships among the screens", () => {
    expect(SCREENS.filter((h) => !SHOWN(PROFESSIONAL).includes(h))).toEqual(["/app/partnerships"]);
  });

  it("every switch shows everything", () => {
    expect(SHOWN(ALL)).toEqual(SCREENS);
  });

  it("ignores the query and the hash of an address", () => {
    expect(hrefVisible("/app/people?invite=1", FREE)).toBe(false);
    expect(hrefVisible("/app/brand?tab=look", FREE)).toBe(false);
    expect(hrefVisible("/app#needs-you", FREE)).toBe(true);
  });
});
