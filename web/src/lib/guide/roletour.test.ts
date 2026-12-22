import { describe, expect, it } from "vitest";
import { CATALOGUES } from "@/lib/i18n/messages";

const { en, ar } = CATALOGUES;
import {
  ROLE_TOURS, ROLE_TOUR, ROLE_TOUR_EVENT, ROLE_TOUR_IDS, firstShown, isRoleTourId, localKey, navGuide, needsNavigation, parseLocal,
  pathOf, progressLabel, roleTourFor, serializeLocal, startIndex, startTour, stepAfter, stepsFor, tourCardVisible, tourStatus,
} from "./roletour";
import { planKind } from "@/lib/plan";
import type { ProgressItem } from "./types";

const row = (step_id: string, state: ProgressItem["state"]): ProgressItem => ({ guide_id: ROLE_TOUR, step_id, state });

describe("which tour", () => {
  it("follows the plan kind", () => {
    const has = (v: boolean) => () => v;
    expect(roleTourFor(planKind({ isManager: true, isCompany: false, has: has(false) }))).toBe("personal");
    expect(roleTourFor(planKind({ isManager: true, isCompany: true, has: has(false) }))).toBe("company");
    expect(roleTourFor(planKind({ isManager: true, isCompany: true, has: has(true) }))).toBe("enterprise");
    expect(roleTourFor(planKind({ isManager: false, isCompany: true, has: has(true) }))).toBe("employee");
  });
  it("follows the account type chosen at sign-up", () => {
    expect(roleTourFor("personal", "home_business")).toBe("business");
    expect(roleTourFor("personal", "company")).toBe("setup");
    expect(roleTourFor("personal", "enterprise")).toBe("setup");
    expect(roleTourFor("personal", "individual")).toBe("personal");
    expect(roleTourFor("personal")).toBe("personal");
    expect(roleTourFor("company", "enterprise")).toBe("enterprisestart");
    expect(roleTourFor("company", "company")).toBe("company");
    expect(roleTourFor("enterprise", "enterprise")).toBe("enterprise");
    expect(roleTourFor("employee", "home_business")).toBe("employee");
  });
  it("gives each account type the steps it was promised", () => {
    const ids = (t: keyof typeof ROLE_TOURS) => ROLE_TOURS[t].steps.map((s) => s.id);
    expect(ids("business")).toEqual(expect.arrayContaining(["products", "whatsapp", "store", "orders"]));
    expect(ids("setup")).toEqual(expect.arrayContaining(["setup", "quote"]));
    expect(ids("enterprisestart")).toEqual(expect.arrayContaining(["invite", "brand", "quote", "structure", "integrations"]));
    // an Enterprise start without the Enterprise features still has a useful tour (the locked steps drop out)
    expect(stepsFor("enterprisestart", () => false).map((s) => s.id)).toEqual(["intro", "invite", "brand", "quote", "billing"]);
  });
  it("knows its ids", () => {
    for (const id of ROLE_TOUR_IDS) expect(isRoleTourId(id)).toBe(true);
    expect(isRoleTourId("nope")).toBe(false);
    expect(isRoleTourId(null)).toBe(false);
  });
});

describe("the tours", () => {
  it("are short: 6 to 9 steps, unique step ids", () => {
    for (const id of ROLE_TOUR_IDS) {
      const steps = ROLE_TOURS[id].steps;
      expect(steps.length).toBeGreaterThanOrEqual(6);
      expect(steps.length).toBeLessThanOrEqual(9);
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    }
  });
  it("start with a note that has no target, and every later step can be pointed at", () => {
    for (const id of ROLE_TOUR_IDS) {
      const [first, ...rest] = ROLE_TOURS[id].steps;
      expect(first.targets).toBeUndefined();
      for (const s of rest) expect(s.targets?.length ?? 0).toBeGreaterThan(0);
    }
  });
  it("keep the staff tour in /staff and the customer tours out of it", () => {
    for (const s of ROLE_TOURS.staff.steps) expect(s.route?.startsWith("/staff")).toBe(true);
    for (const id of ROLE_TOUR_IDS.filter((x) => x !== "staff")) for (const s of ROLE_TOURS[id].steps) expect(s.route?.startsWith("/staff") ?? false).toBe(false);
  });
  it("have the texts in English and Arabic", () => {
    for (const id of ROLE_TOUR_IDS) {
      for (const k of [ROLE_TOURS[id].title, ...ROLE_TOURS[id].steps.flatMap((s) => [s.title, s.text])]) {
        const key = k as unknown as string;
        expect((en as Record<string, string>)[key], key).toBeTruthy();
        expect((ar as Record<string, string>)[key], key).toBeTruthy();
      }
    }
  });
});

describe("plan filtering", () => {
  it("drops steps that need an Enterprise feature the plan lacks", () => {
    const all = stepsFor("enterprise");
    const none = stepsFor("enterprise", () => false);
    expect(none.length).toBeLessThan(all.length);
    expect(none.every((s) => !s.needs)).toBe(true);
    const onlyDomain = stepsFor("enterprise", (f) => f === "custom_domain");
    expect(onlyDomain.some((s) => s.needs === "custom_domain")).toBe(true);
    expect(onlyDomain.some((s) => s.needs === "activity_log")).toBe(false);
  });
  it("keeps the plain tours whole", () => {
    expect(stepsFor("personal", () => false)).toHaveLength(ROLE_TOURS.personal.steps.length);
  });
});

describe("stepping", () => {
  it("steps over steps already found missing, both ways", () => {
    const skipped = new Set([1, 2]);
    expect(stepAfter(0, 1, 5, skipped)).toBe(3);
    expect(stepAfter(3, -1, 5, skipped)).toBe(0);
    expect(stepAfter(4, 1, 5, skipped)).toBeNull();
    expect(stepAfter(0, -1, 5, skipped)).toBeNull();
  });
  it("counts only the steps that are not skipped", () => {
    expect(progressLabel(3, 5, new Set([1, 2]))).toEqual({ n: 2, total: 3 });
    expect(progressLabel(0, 5, new Set())).toEqual({ n: 1, total: 5 });
  });
  it("picks the first selector that is on screen", () => {
    expect(firstShown(["a", "b", "c"], (s) => s !== "a")).toBe("b");
    expect(firstShown(["a"], () => false)).toBeNull();
    expect(firstShown(undefined, () => true)).toBeNull();
  });
});

describe("routes", () => {
  it("compares paths without the query, hash or a trailing slash", () => {
    expect(pathOf("/app/brand?tab=rules#x")).toBe("/app/brand");
    expect(pathOf("/app/cards/")).toBe("/app/cards");
    expect(pathOf("/")).toBe("/");
  });
  it("navigates only when the step wants another screen", () => {
    const step = { id: "x", title: "t", text: "t", route: "/app/share" } as never;
    expect(needsNavigation("/app/share/", step)).toBe(false);
    expect(needsNavigation("/app/cards", step)).toBe(true);
    expect(needsNavigation("/app/cards", { id: "y", title: "t", text: "t" } as never)).toBe(false);
  });
  it("names the sidebar hooks from the link", () => {
    expect(navGuide("/app/cards")).toBe("app-cards");
    expect(navGuide("/staff/support/")).toBe("staff-support");
    expect(navGuide("/")).toBe("home");
  });
});

describe("progress", () => {
  it("reads the saved rows", () => {
    expect(tourStatus(undefined, "personal")).toBe("new");
    expect(tourStatus([], "personal")).toBe("new");
    expect(tourStatus([row("personal", "shown")], "personal")).toBe("started");
    expect(tourStatus([row("personal", "done")], "personal")).toBe("done");
    expect(tourStatus([row("personal", "dismissed")], "personal")).toBe("dismissed");
    expect(tourStatus([row("company", "done")], "personal")).toBe("new");
  });
  it("shows the Home card until the tour is finished or put away", () => {
    expect(tourCardVisible("new")).toBe(true);
    expect(tourCardVisible("started")).toBe(true);
    expect(tourCardVisible("done")).toBe(false);
    expect(tourCardVisible("dismissed")).toBe(false);
  });
  it("keeps the place on this device and ignores bad data", () => {
    expect(parseLocal(serializeLocal({ id: "company", step: "brand" }))).toEqual({ id: "company", step: "brand" });
    expect(parseLocal(null)).toBeNull();
    expect(parseLocal("{not json")).toBeNull();
    expect(parseLocal(JSON.stringify({ id: "zzz", step: "a" }))).toBeNull();
    expect(localKey(7)).not.toBe(localKey(8));
  });
  it("resumes at a saved step that still exists, else at the start", () => {
    const steps = stepsFor("company");
    expect(startIndex(steps, steps[3].id)).toBe(3);
    expect(startIndex(steps, "gone")).toBe(0);
    expect(startIndex(steps, null)).toBe(0);
  });
});

describe("startTour", () => {
  it("is safe without a window", () => {
    expect(() => startTour("personal")).not.toThrow();
  });
  it("sends the window event with the tour id", () => {
    const seen: unknown[] = [];
    const target = new EventTarget();
    const g = globalThis as unknown as { window?: unknown; CustomEvent?: unknown };
    const old = { window: g.window, CE: g.CustomEvent };
    g.window = Object.assign(target, { dispatchEvent: target.dispatchEvent.bind(target) });
    g.CustomEvent = class extends Event { detail: unknown; constructor(t: string, i?: { detail?: unknown }) { super(t); this.detail = i?.detail; } };
    target.addEventListener(ROLE_TOUR_EVENT, (e) => seen.push((e as unknown as { detail: unknown }).detail));
    try {
      startTour("staff");
      startTour();
    } finally {
      g.window = old.window;
      g.CustomEvent = old.CE;
    }
    expect(seen).toEqual(["staff", null]);
  });
});

describe("tour steps with the plan's features", () => {
  it("leaves out the steps of screens the plan lacks and keeps the rest", () => {
    const ids = (f?: string[]) => stepsFor("company", () => true, f).map((s) => s.id);
    expect(ids(undefined)).toContain("invite");
    expect(ids([])).not.toContain("invite");
    expect(ids([])).not.toContain("brand");
    expect(ids([])).toContain("share");
    expect(ids(["team"])).toContain("invite");
    expect(stepsFor("business", () => true, []).map((s) => s.id)).toEqual(["intro", "whatsapp", "share", "help"]);
  });
});
