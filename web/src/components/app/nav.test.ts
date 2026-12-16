import { describe, expect, it } from "vitest";
import { MANAGER_ONLY, barSplit, isNavActive, lockedItems, navItems, navSections, type NavInput } from "./nav";

const base: NavInput = { isManager: true, isCompany: true, directory: true };
const hrefs = (input: Partial<NavInput> = {}) => navItems({ ...base, ...input }).map((n) => n.href);

describe("navigation items", () => {
  it("gives a company owner or admin five groups in the agreed order", () => {
    const sections = navSections(navItems(base));
    expect(sections.map((s) => s.id)).toEqual(["work", "sales", "brand", "insights", "account"]);
    expect(hrefs()).toEqual([
      "/app", "/app/cards", "/app/people", "/app/share", "/app/contacts", "/app/orders", "/app/bookings",
      "/app/brand", "/app/directory", "/app/analytics", "/app/activity", "/app/billing", "/app/settings",
    ]);
  });

  it("leaves out the company screens for a personal workspace", () => {
    const list = hrefs({ isCompany: false });
    expect(list).toEqual(["/app", "/app/cards", "/app/share", "/app/contacts", "/app/orders", "/app/bookings", "/app/analytics", "/app/billing", "/app/settings"]);
    for (const gone of ["/app/people", "/app/brand", "/app/directory", "/app/activity"]) expect(list).not.toContain(gone);
  });

  it("shows an employee only their card, share, contacts and settings, without headings", () => {
    const items = navItems({ isManager: false, isCompany: true, directory: true });
    expect(items.map((n) => n.href)).toEqual(["/app/cards", "/app/share", "/app/contacts", "/app/orders", "/app/bookings", "/app/settings"]);
    expect(items.every((n) => n.group === null || n.href === "/app/settings")).toBe(true);
    expect(items.map((n) => n.label)).toContain("shell.navMyCard");
    expect(items.map((n) => n.label)).toContain("shell.navMyContacts");
  });

  it("hides Orders and Bookings only once the app knows there is no shop or booking page", () => {
    expect(hrefs({ orders: undefined, bookings: undefined })).toEqual(expect.arrayContaining(["/app/orders", "/app/bookings"]));
    expect(hrefs({ orders: false })).not.toContain("/app/orders");
    expect(hrefs({ orders: false })).toContain("/app/bookings");
    expect(hrefs({ bookings: false })).not.toContain("/app/bookings");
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

  it("keeps the first four for an employee with a long list", () => {
    const items = navItems({ isManager: false, isCompany: true, directory: true });
    const { bar, more } = barSplit(items, { isManager: false, isCompany: true });
    expect(bar.map((n) => n.href)).toEqual(items.slice(0, 4).map((n) => n.href));
    expect(more.map((n) => n.href)).toEqual(items.slice(4).map((n) => n.href));
  });
});

describe("manager-only screens", () => {
  it("covers the new and the old routes, and nothing an employee may open", () => {
    for (const p of ["/app/people", "/app/team", "/app/brand", "/app/departments", "/app/fields", "/app/requests/x", "/app/billing", "/app/analytics", "/app/directory", "/app/activity"]) expect(MANAGER_ONLY.test(p), p).toBe(true);
    for (const p of ["/app/cards", "/app/share", "/app/contacts", "/app/orders", "/app/bookings", "/app/settings", "/app/settings/company"]) expect(MANAGER_ONLY.test(p), p).toBe(false);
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