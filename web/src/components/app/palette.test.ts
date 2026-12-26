import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/messages";
import { destinations, fold, matchDestinations, type PaletteInput } from "./palette";

const t = (key: string) => (en as Record<string, string>)[key] ?? key;
const base: PaletteInput = { isManager: true, isCompany: true, directory: true, customDesigns: true };
const ids = (input: Partial<PaletteInput> = {}) => destinations({ ...base, ...input }).map((d) => d.id);
const find = (query: string, input: Partial<PaletteInput> = {}) => matchDestinations(destinations({ ...base, ...input }), query, t as never).map((m) => m.dest.id);

describe("palette destinations", () => {
  it("lists the company screens and key settings for a company manager", () => {
    expect(ids()).toEqual(expect.arrayContaining(["home", "cards", "people", "invite", "departments", "approvals", "brand", "look", "domain", "rules", "templates", "directory", "share", "contacts", "analytics", "activity", "billing", "settings", "signin", "verified"]));
  });

  it("points the settings that moved at their new homes", () => {
    const by = Object.fromEntries(destinations(base).map((d) => [d.id, d.href]));
    expect(by.domain).toBe("/app/brand?tab=domain");
    expect(by.rules).toBe("/app/brand?tab=rules");
    expect(by.invite).toBe("/app/people?invite=1");
    expect(by.departments).toBe("/app/people?view=departments");
    expect(by.verified).toBe("/app/settings/company");
    expect(by.signin).toBe("/app/settings/sign-in");
  });

  it("marks the Enterprise destinations so the palette can show a lock", () => {
    const lock = Object.fromEntries(destinations(base).filter((d) => d.lock).map((d) => [d.id, d.lock]));
    expect(lock).toEqual({ departments: "departments", domain: "custom_domain", rules: "field_rules", directory: "directory", activity: "activity_log" });
  });

  it("gives an employee only their own screens", () => {
    const list = ids({ isManager: false });
    expect(list).toEqual(expect.arrayContaining(["cards", "share", "contacts", "settings", "signin"]));
    for (const gone of ["home", "people", "brand", "domain", "rules", "analytics", "billing", "activity", "directory", "verified"]) expect(list, gone).not.toContain(gone);
  });

  it("leaves out company screens in a personal workspace", () => {
    const list = ids({ isCompany: false });
    expect(list).toContain("analytics");
    for (const gone of ["people", "invite", "brand", "domain", "directory", "activity", "verified"]) expect(list, gone).not.toContain(gone);
  });

  it("honours the directory and custom design switches and a missing shop", () => {
    expect(ids({ directory: false })).not.toContain("directory");
    expect(ids({ customDesigns: false })).not.toContain("templates");
    expect(ids({ orders: false })).not.toContain("orders");
    expect(ids({ bookings: false })).not.toContain("bookings");
    expect(ids()).toContain("orders");
  });

  it("has a name, a hidden-word list and a destination for every entry", () => {
    for (const d of destinations(base)) {
      expect(t(d.label), d.id).not.toBe(d.label);
      expect(t(d.words), d.id).not.toBe(d.words);
      expect(d.href.startsWith("/app")).toBe(true);
    }
  });
});

describe("palette matching", () => {
  it("suggests the whole list in its own order for an empty query", () => {
    expect(find("")).toEqual(ids());
    expect(find("   ")).toEqual(ids());
  });

  it("finds the custom domain by plain words, best match first", () => {
    expect(find("domain")[0]).toBe("domain");
    expect(find("dns")).toContain("domain");
    expect(find("cname")).toContain("domain");
  });

  it("finds invite, approvals, rules and templates by what people say", () => {
    expect(find("invite")[0]).toBe("invite");
    expect(find("csv")).toContain("invite");
    expect(find("approve")).toContain("approvals");
    expect(find("lock")).toContain("rules");
    expect(find("template")).toContain("templates");
  });

  it("needs every word to match, in any order", () => {
    expect(find("company domain")).toContain("verified");
    expect(find("domain company")).toContain("verified");
    expect(find("domain zzzz")).toEqual([]);
  });

  it("ignores case and accents", () => {
    expect(find("DOMAIN")[0]).toBe("domain");
    expect(find("Dômáin")[0]).toBe("domain");
  });

  it("puts a name that starts with the word before one that only contains it", () => {
    const order = find("share");
    expect(order[0]).toBe("share");
    expect(order.indexOf("share")).toBeLessThan(order.indexOf("signature"));
  });

  it("finds nothing for a word that is not there", () => {
    expect(find("qqqq")).toEqual([]);
  });
});

describe("fold", () => {
  it("lower-cases, strips accents, Arabic vowel marks and the letter hamza forms", () => {
    expect(fold("Café ÉCOLE")).toBe("cafe ecole");
    expect(fold("النِّطَاق")).toBe("النطاق");
    expect(fold("أحمد إبراهيم آمنة")).toBe("احمد ابراهيم امنة");
  });
});

describe("palette: Network hub, Events and Partnerships", () => {
  it("lists the hub and Events for managers whatever the network switch says", () => {
    expect(ids()).toEqual(expect.arrayContaining(["hub", "events"]));
    expect(ids({ network: true })).toEqual(expect.arrayContaining(["hub", "events"]));
    const by = Object.fromEntries(destinations(base).map((d) => [d.id, d.href]));
    expect(by.hub).toBe("/app/ecosystem");
    expect(by.events).toBe("/app/events");
  });
  it("keeps them from employees and lists Partnerships only with the network switch", () => {
    expect(ids({ isManager: false })).not.toEqual(expect.arrayContaining(["hub"]));
    expect(ids({ isManager: false })).not.toContain("events");
    expect(ids()).not.toContain("partnerships");
    expect(ids({ network: true })).toContain("partnerships");
  });
  it("finds them by plain words", () => {
    expect(find("events")[0]).toBe("events");
    expect(find("network hub")).toContain("hub");
  });
});

describe("palette restaurant screens", () => {
  it("lists the kitchen board and the tables only for a restaurant", () => {
    expect(ids({ restaurant: true })).toEqual(expect.arrayContaining(["kitchen", "tables"]));
    expect(ids()).not.toContain("kitchen");
    expect(ids({ isManager: false, restaurant: true })).not.toContain("tables");
  });
  it("finds them by their words", () => {
    expect(find("kitchen", { restaurant: true })).toContain("kitchen");
    expect(find("qr", { restaurant: true })).toContain("tables");
  });
});

describe("palette with the plan's features", () => {
  const FREE: string[] = [];
  it("lists everything with no feature list", () => {
    expect(ids({ network: true, homeBusiness: true, features: undefined })).toEqual(ids({ network: true, homeBusiness: true }));
  });
  it("a free trial lists no store, event, team, brand, network, partnership or hub destination", () => {
    const list = ids({ network: true, homeBusiness: true, restaurant: true, customers: true, features: FREE });
    for (const gone of ["people", "invite", "departments", "brand", "look", "domain", "rules", "templates", "hub", "events", "network", "discover", "messages", "partnerships", "products", "orders", "kitchen", "tables", "customers", "reviews", "members", "bookings"]) expect(list).not.toContain(gone);
    expect(list).toEqual(expect.arrayContaining(["home", "cards", "share", "contacts", "analytics", "billing", "settings"]));
  });
  it("Starter lists the store and events but not people or brand", () => {
    const list = ids({ homeBusiness: true, features: ["store", "events", "analytics_full"] });
    expect(list).toEqual(expect.arrayContaining(["products", "orders", "events", "hub"]));
    expect(list).not.toContain("people");
    expect(list).not.toContain("brand");
  });
});

describe("palette: settings by name", () => {
  it("lists the settings people look for, each at its own tab or heading", () => {
    const by = Object.fromEntries(destinations(base).map((d) => [d.id, d.href]));
    expect(by.logo).toBe("/app/brand?tab=look");
    expect(by.colours).toBe("/app/brand?tab=look");
    expect(by.cardstyle).toBe("/app/brand?tab=look");
    expect(by.twofactor).toBe("/app/settings/security#2fa-h");
    expect(by.devices).toBe("/app/settings/devices");
    expect(by.language).toBe("/app/settings#lang-h");
    expect(by.notifications).toBe("/app/settings/notifications");
    expect(by.integrations).toBe("/app/settings/integrations");
    expect(by.apikeys).toBe("/app/settings/developers");
    expect(by.export).toBe("/app/settings/privacy#exp-me");
    expect(by.delete).toBe("/app/settings/privacy#del-me");
  });
  it("sends a personal account's card style to Cards and keeps the brand items for companies", () => {
    const personal = Object.fromEntries(destinations({ ...base, isCompany: false }).map((d) => [d.id, d.href]));
    expect(personal.cardstyle).toBe("/app/cards");
    expect(personal.logo).toBeUndefined();
    expect(personal.twofactor).toBe("/app/settings/security#2fa-h");
  });
  it("finds them by plain words", () => {
    expect(find("2fa")).toContain("twofactor");
    expect(find("authenticator")).toContain("twofactor");
    expect(find("api key")).toContain("apikeys");
    expect(find("delete account")[0]).toBe("delete");
    expect(find("export")).toContain("export");
    expect(find("logo")).toContain("logo");
    expect(find("language")).toContain("language");
  });
});
