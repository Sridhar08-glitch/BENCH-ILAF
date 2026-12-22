import { describe, expect, it } from "vitest";
import { MANAGER_ONLY, barSplit, isManagerOnlyBlocked, isNavActive, lockedItems, navItems, navSections, type NavInput } from "./nav";

const base: NavInput = { isManager: true, isCompany: true, directory: true };
const hrefs = (input: Partial<NavInput> = {}) => navItems({ ...base, ...input }).map((n) => n.href);

describe("navigation items", () => {
  it("shows Products, before Orders, for home business accounts only", () => {
    const personal = { isCompany: false };
    expect(hrefs({ ...personal, homeBusiness: true })).toEqual(["/app", "/app/cards", "/app/share", "/app/ecosystem", "/app/contacts", "/app/products", "/app/orders", "/app/customers", "/app/reviews", "/app/members", "/app/bookings", "/app/analytics", "/app/billing", "/app/settings", "/app/referrals"]);
    expect(hrefs(personal)).not.toContain("/app/products");
    expect(hrefs({ ...personal, homeBusiness: false })).not.toContain("/app/products");
    expect(hrefs({ isManager: false, isCompany: false, homeBusiness: true })).not.toContain("/app/products");
  });

  it("gives a company owner or admin five groups in the agreed order", () => {
    const sections = navSections(navItems(base));
    expect(sections.map((s) => s.id)).toEqual(["work", "sales", "brand", "insights", "account"]);
    expect(hrefs()).toEqual([
      "/app", "/app/cards", "/app/people", "/app/share", "/app/ecosystem", "/app/contacts", "/app/orders", "/app/bookings",
      "/app/brand", "/app/directory", "/app/analytics", "/app/activity", "/app/billing", "/app/settings", "/app/referrals",
    ]);
  });

  it("leaves out the company screens for a personal workspace", () => {
    const list = hrefs({ isCompany: false });
    expect(list).toEqual(["/app", "/app/cards", "/app/share", "/app/ecosystem", "/app/contacts", "/app/orders", "/app/bookings", "/app/analytics", "/app/billing", "/app/settings", "/app/referrals"]);
    for (const gone of ["/app/people", "/app/brand", "/app/directory", "/app/activity"]) expect(list).not.toContain(gone);
  });

  it("shows an employee only their card, share, contacts and settings, without headings", () => {
    const items = navItems({ isManager: false, isCompany: true, directory: true });
    expect(items.map((n) => n.href)).toEqual(["/app/cards", "/app/share", "/app/contacts", "/app/orders", "/app/bookings", "/app/settings", "/app/referrals"]);
    expect(items.every((n) => n.group === null || n.href === "/app/settings" || n.href === "/app/referrals")).toBe(true);
    expect(items.map((n) => n.label)).toContain("shell.navMyCard");
    expect(items.map((n) => n.label)).toContain("shell.navMyContacts");
  });

  it("adds a screen to an employee's menu only for each extra access flag they hold", () => {
    const emp = { isManager: false, isCompany: true, directory: true } as const;
    const list = (permissions: NavInput["permissions"]) => navItems({ ...emp, permissions }).map((n) => n.href);
    expect(list(undefined)).not.toEqual(expect.arrayContaining(["/app/people"]));
    expect(list(["manage_team"])).toContain("/app/people");
    expect(list(["manage_team"])).not.toContain("/app/brand");
    expect(list(["edit_brand"])).toContain("/app/brand");
    expect(list(["view_billing"])).toContain("/app/billing");
    expect(list(["view_leads"])).toEqual(list(undefined));
    expect(list(["manage_team", "edit_brand", "view_billing"]).at(-1)).toBe("/app/referrals");
    // a personal workspace never gets the company screens
    expect(navItems({ isManager: false, isCompany: false, directory: true, permissions: ["manage_team"] }).map((n) => n.href)).not.toContain("/app/people");
  });

  it("keeps manager screens closed to an employee except the one an extra access opens", () => {
    expect(isManagerOnlyBlocked("/app/people")).toBe(true);
    expect(isManagerOnlyBlocked("/app/people", ["manage_team"])).toBe(false);
    expect(isManagerOnlyBlocked("/app/brand/look", ["manage_team"])).toBe(true);
    expect(isManagerOnlyBlocked("/app/brand", ["edit_brand"])).toBe(false);
    expect(isManagerOnlyBlocked("/app/billing", ["view_billing"])).toBe(false);
    expect(isManagerOnlyBlocked("/app/analytics", ["manage_team", "edit_brand", "view_billing", "view_leads"])).toBe(true);
    expect(isManagerOnlyBlocked("/app/cards")).toBe(false);
  });

  it("hides Orders and Bookings only once the app knows there is no shop or booking page", () => {
    expect(hrefs({ orders: undefined, bookings: undefined })).toEqual(expect.arrayContaining(["/app/orders", "/app/bookings"]));
    expect(hrefs({ orders: false })).not.toContain("/app/orders");
    expect(hrefs({ orders: false })).toContain("/app/bookings");
    expect(hrefs({ bookings: false })).not.toContain("/app/bookings");
  });

  it("puts the Network hub after Share for managers, with or without the network switch, and never for an employee", () => {
    for (const network of [undefined, true]) {
      const list = hrefs({ network });
      expect(list[list.indexOf("/app/share") + 1]).toBe("/app/ecosystem");
    }
    expect(hrefs({ isCompany: false })).toContain("/app/ecosystem");
    expect(navItems({ isManager: false, isCompany: true, directory: true, network: true }).map((n) => n.href)).not.toContain("/app/ecosystem");
    const hub = navItems(base).find((n) => n.href === "/app/ecosystem");
    expect(hub?.group).toBe("work");
    expect(hub?.hiddenBy).toBeUndefined();
  });

  it("keeps the hub highlighted on the Events and Partnerships pages and puts it under More on the phone", () => {
    const hub = navItems(base).find((n) => n.href === "/app/ecosystem")!;
    expect(isNavActive("/app/events", hub)).toBe(true);
    expect(isNavActive("/app/partnerships", hub)).toBe(true);
    expect(isNavActive("/app/network", hub)).toBe(false);
    const { bar, more } = barSplit(navItems(base), base);
    expect(bar.map((n) => n.href)).not.toContain("/app/ecosystem");
    expect(more.map((n) => n.href)).toContain("/app/ecosystem");
  });

  it("drops the directory when the product team switched it off", () => {
    expect(hrefs({ directory: false })).not.toContain("/app/directory");
    expect(hrefs({ directory: true })).toContain("/app/directory");
  });

  it("marks the Enterprise screens with their feature so the menu can show a lock", () => {
    const lock = Object.fromEntries(navItems(base).filter((n) => n.lock).map((n) => [n.href, n.lock]));
    expect(lock).toEqual({ "/app/directory": "directory", "/app/activity": "activity_log" });
  });

  it("badges Brand center, which now holds the approvals and design requests", () => {
    expect(navItems(base).filter((n) => n.badge).map((n) => n.href)).toEqual(["/app/brand"]);
  });

  it("every item names its heading and phone-bar text", () => {
    for (const n of navItems(base)) {
      expect(n.label).toMatch(/^[a-z]+\.[A-Za-z]+$/);
      expect(n.bar).toMatch(/^[a-z]+\.[A-Za-z]+$/);
    }
  });
});

describe("active item", () => {
  const items = navItems(base);
  const active = (path: string) => items.filter((n) => isNavActive(path, n)).map((n) => n.href);

  it("matches exact pages and their sub-pages, and Home only exactly", () => {
    expect(active("/app")).toEqual(["/app"]);
    expect(active("/app/cards/c1")).toEqual(["/app/cards"]);
    expect(active("/app/settings/sign-in")).toEqual(["/app/settings"]);
  });

  it("keeps the new homes highlighted on the old routes", () => {
    expect(active("/app/team")).toEqual(["/app/people"]);
    expect(active("/app/departments")).toEqual(["/app/people"]);
    expect(active("/app/fields")).toEqual(["/app/brand"]);
    expect(active("/app/requests/abc")).toEqual(["/app/brand"]);
  });

  it("does not match a path that only starts with the same letters", () => {
    expect(active("/app/cardsx")).toEqual([]);
  });
});

describe("phone bar", () => {
  it("shows every item when there are five or fewer", () => {
    const items = navItems({ isManager: false, isCompany: false, directory: true, orders: false, bookings: false });
    const { bar, more } = barSplit(items, { isManager: false, isCompany: false });
    expect(bar).toHaveLength(items.length);
    expect(more).toEqual([]);
  });

  it("pins Home, Cards, People and Brand for a company manager and puts the rest under More", () => {
    const items = navItems(base);
    const { bar, more } = barSplit(items, base);
    expect(bar.map((n) => n.href)).toEqual(["/app", "/app/cards", "/app/people", "/app/brand"]);
    expect(more.map((n) => n.href)).toContain("/app/settings");
    expect(bar.length + more.length).toBe(items.length);
  });

  it("pins Home, Cards, Share and Contacts for a personal manager", () => {
    const input = { ...base, isCompany: false };
    const { bar } = barSplit(navItems(input), input);
    expect(bar.map((n) => n.href)).toEqual(["/app", "/app/cards", "/app/share", "/app/contacts"]);
  });

  it("pins Home, Cards, Products and Orders for a home business", () => {
    const input = { ...base, isCompany: false, homeBusiness: true };
    const { bar } = barSplit(navItems(input), input);
    expect(bar.map((n) => n.href)).toEqual(["/app", "/app/cards", "/app/products", "/app/orders"]);
  });

  it("keeps the first four for an employee with a long list", () => {
    const items = navItems({ isManager: false, isCompany: true, directory: true });
    const { bar, more } = barSplit(items, { isManager: false, isCompany: true });
    expect(bar.map((n) => n.href)).toEqual(items.slice(0, 4).map((n) => n.href));
    expect(more.map((n) => n.href)).toEqual(items.slice(4).map((n) => n.href));
  });
});

describe("manager-only screens", () => {
  it("covers the new and the old routes, and nothing an employee may open", () => {
    for (const p of ["/app/people", "/app/team", "/app/brand", "/app/departments", "/app/fields", "/app/requests/x", "/app/billing", "/app/analytics", "/app/directory", "/app/activity", "/app/events", "/app/ecosystem"]) expect(MANAGER_ONLY.test(p), p).toBe(true);
    for (const p of ["/app/cards", "/app/share", "/app/contacts", "/app/orders", "/app/bookings", "/app/settings", "/app/settings/company", "/app/partnerships", "/app/discover", "/app/network"]) expect(MANAGER_ONLY.test(p), p).toBe(false);
  });
});

describe("the menu of each plan", () => {
  const company = navItems(base);
  it("locks the Enterprise items on a Company plan and nothing on Enterprise", () => {
    expect(lockedItems(company, { isCompany: true, has: () => false }).map((n) => n.href)).toEqual(["/app/directory", "/app/activity"]);
    expect(lockedItems(company, { isCompany: true, has: () => true })).toEqual([]);
  });
  it("locks only what the plan lacks", () => {
    expect(lockedItems(company, { isCompany: true, has: (f) => f === "directory" }).map((n) => n.href)).toEqual(["/app/activity"]);
  });
  it("locks nothing for a personal workspace or an employee", () => {
    const personal = navItems({ ...base, isCompany: false });
    expect(lockedItems(personal, { isCompany: false, has: () => false })).toEqual([]);
    const employee = navItems({ isManager: false, isCompany: true, directory: true });
    expect(lockedItems(employee, { isCompany: true, has: () => false })).toEqual([]);
  });
  it("keeps People and Brand center open on every company plan (their locked parts are inside the pages)", () => {
    const open = (h: string) => company.find((n) => n.href === h);
    expect(open("/app/people")?.lock).toBeUndefined();
    expect(open("/app/brand")?.lock).toBeUndefined();
  });
});

describe("the kitchen board", () => {
  it("shows right after Orders for a manager with a restaurant card, and nowhere else", () => {
    const list = hrefs({ isCompany: false, restaurant: true });
    expect(list[list.indexOf("/app/orders") + 1]).toBe("/app/kitchen");
    expect(hrefs({ isCompany: false })).not.toContain("/app/kitchen");
    expect(hrefs({ isManager: false, isCompany: false, restaurant: true })).not.toContain("/app/kitchen");
  });
});

describe("navigation with the plan's features", () => {
  const FREE: string[] = [];
  const STARTER = ["store", "events", "analytics_full"];
  const hm = { isCompany: false, homeBusiness: true, network: true, bookings: true };
  it("shows everything with no feature list (loading or absent data)", () => {
    expect(hrefs({ ...hm, features: undefined })).toEqual(hrefs(hm));
    expect(hrefs({ ...hm, features: undefined })).toContain("/app/ecosystem");
  });
  it("a free trial home business has no store tools, no network and no hub", () => {
    const list = hrefs({ ...hm, features: FREE });
    for (const gone of ["/app/products", "/app/orders", "/app/customers", "/app/reviews", "/app/members", "/app/bookings", "/app/network", "/app/ecosystem"]) expect(list).not.toContain(gone);
    expect(list).toEqual(["/app", "/app/cards", "/app/share", "/app/contacts", "/app/analytics", "/app/billing", "/app/settings", "/app/referrals"]);
  });
  it("a free trial company has no People, Brand, hub or Network", () => {
    const list = hrefs({ network: true, features: FREE });
    for (const gone of ["/app/people", "/app/brand", "/app/ecosystem", "/app/network", "/app/orders"]) expect(list).not.toContain(gone);
    expect(list).toContain("/app/analytics");
  });
  it("Starter keeps the store and the hub (events) but not People, Brand or Network", () => {
    const list = hrefs({ ...hm, features: STARTER });
    expect(list).toEqual(expect.arrayContaining(["/app/products", "/app/orders", "/app/ecosystem"]));
    for (const gone of ["/app/people", "/app/brand", "/app/network"]) expect(list).not.toContain(gone);
  });
  it("the phone bar fills the places of pinned screens the plan removed", () => {
    const items = navItems({ ...base, features: STARTER, network: true });
    const { bar, more } = barSplit(items, { isManager: true, isCompany: true });
    expect(bar.map((i) => i.href)).toEqual(["/app", "/app/cards", "/app/share", "/app/ecosystem"]);
    expect(bar.length + more.length).toBe(items.length);
  });
  it("the hub item shows with any one of its four features and is hidden with none", () => {
    for (const k of ["events", "network", "partnerships", "integrations_basic"]) expect(hrefs({ features: [k] })).toContain("/app/ecosystem");
    expect(hrefs({ features: ["store", "team", "brand"] })).not.toContain("/app/ecosystem");
  });
});
