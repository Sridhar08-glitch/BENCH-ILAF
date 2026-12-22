import { describe, expect, it } from "vitest";
import { LEGACY_REQUESTS_HREF, badgeState, availableTabs, domainPaused, domainSteps, fieldMarks, legacyFieldsHref, parseBrandTab, tabHref } from "./center";
import type { CustomDomainInfo, CustomDomainStatus } from "@/lib/types";

const info = (status: CustomDomainStatus, over: Partial<CustomDomainInfo> = {}): CustomDomainInfo => ({
  domain: "cards.acme.com", status, serving: false, verified_at: null, last_checked_at: null, last_error: null, last_error_message: null,
  expires_at: null, grace_ends_at: null, records: { txt: { type: "TXT", name: "_bench.cards", value: "x" }, cname: { type: "CNAME", name: "cards", value: "y" }, a: [], apex: false },
  url: "https://cards.acme.com", ...over,
});
const states = (i: CustomDomainInfo | null) => domainSteps(i).map((s) => s.state);

describe("tabs of the Brand center", () => {
  it("gives a personal workspace only its Look, a company four tabs, and drops Templates when custom designs are off", () => {
    expect(availableTabs({ company: false, customDesigns: true })).toEqual(["look"]);
    expect(availableTabs({ company: true, customDesigns: true })).toEqual(["look", "domain", "rules", "templates"]);
    // The design templates belong to every company, so the Templates tab no longer waits for the custom designs switch.
    expect(availableTabs({ company: true, customDesigns: false })).toEqual(["look", "domain", "rules", "templates"]);
    expect(availableTabs({ company: true })).toEqual(["look", "domain", "rules", "templates"]);
  });

  it("reads the tab from the address and falls back to Look", () => {
    expect(parseBrandTab(null)).toEqual({ tab: "look", view: "rules" });
    expect(parseBrandTab("domain")).toEqual({ tab: "domain", view: "rules" });
    expect(parseBrandTab(" Templates ")).toEqual({ tab: "templates", view: "rules" });
    expect(parseBrandTab("nonsense")).toEqual({ tab: "look", view: "rules" });
  });

  it("keeps the approvals view of the Rules tab, also from the old ?tab=approvals link of the waiting-changes e-mail", () => {
    expect(parseBrandTab("rules", "approvals")).toEqual({ tab: "rules", view: "approvals" });
    expect(parseBrandTab("approvals")).toEqual({ tab: "rules", view: "approvals" });
    expect(parseBrandTab("domain", "approvals")).toEqual({ tab: "domain", view: "rules" });
    expect(parseBrandTab("rules", "x")).toEqual({ tab: "rules", view: "rules" });
  });

  it("falls back to the first tab the workspace has", () => {
    expect(parseBrandTab("domain", null, ["look"])).toEqual({ tab: "look", view: "rules" });
    expect(parseBrandTab("templates", null, ["look", "domain", "rules"])).toEqual({ tab: "look", view: "rules" });
  });

  it("builds an address that reads back to the same tab", () => {
    for (const s of [{ tab: "look", view: "rules" }, { tab: "domain", view: "rules" }, { tab: "rules", view: "rules" }, { tab: "rules", view: "approvals" }, { tab: "templates", view: "rules" }] as const) {
      const url = new URL(tabHref(s), "https://x.test");
      expect(parseBrandTab(url.searchParams.get("tab"), url.searchParams.get("view"))).toEqual(s);
    }
    expect(tabHref({ tab: "look", view: "rules" })).toBe("/app/brand");
  });

  it("sends the old pages to their new place", () => {
    expect(legacyFieldsHref(null)).toBe("/app/brand?tab=rules");
    expect(legacyFieldsHref("rules")).toBe("/app/brand?tab=rules");
    expect(legacyFieldsHref("approvals")).toBe("/app/brand?tab=rules&view=approvals");
    expect(LEGACY_REQUESTS_HREF).toBe("/app/brand?tab=templates");
  });
});

describe("the four steps of a custom domain", () => {
  it("starts at the address when nothing was added", () => {
    expect(states(null)).toEqual(["current", "todo", "todo", "todo"]);
  });
  it("waits for the DNS records after the address was added", () => {
    expect(states(info("pending"))).toEqual(["done", "current", "todo", "todo"]);
  });
  it("marks the records step as the problem when a check failed with a record to fix, or the claim expired", () => {
    expect(states(info("failed", { last_error: "txt_missing" }))).toEqual(["done", "problem", "todo", "todo"]);
    expect(states(info("expired"))).toEqual(["done", "problem", "todo", "todo"]);
  });
  it("waits for the check when the DNS lookup itself failed", () => {
    expect(states(info("failed", { last_error: "dns_error" }))).toEqual(["done", "done", "current", "todo"]);
  });
  it("marks the check as the problem when a verified domain's DNS broke", () => {
    expect(states(info("dns_broken"))).toEqual(["done", "done", "problem", "todo"]);
  });
  it("is live when verified and answering, and waits on the last step when verified but not answering", () => {
    expect(states(info("verified", { serving: true }))).toEqual(["done", "done", "done", "done"]);
    expect(states(info("verified", { serving: false }))).toEqual(["done", "done", "done", "current"]);
    expect(domainPaused(info("verified", { serving: false }))).toBe(true);
    expect(domainPaused(info("verified", { serving: true }))).toBe(false);
    expect(domainPaused(info("pending"))).toBe(false);
    expect(domainPaused(null)).toBe(false);
  });
  it("always lists the same four steps in order", () => {
    expect(domainSteps(null).map((s) => s.id)).toEqual(["address", "records", "verify", "live"]);
  });
});

describe("the fields the preview marks", () => {
  it("lists locked and approval fields in the order of the rules table and skips free ones", () => {
    expect(fieldMarks({ name: "locked", title: "approval", photo: "free", company: "locked", address: "free" })).toEqual([
      { field: "name", permission: "locked" }, { field: "title", permission: "approval" }, { field: "company", permission: "locked" },
    ]);
    expect(fieldMarks(undefined)).toEqual([]);
    expect(fieldMarks({ name: "free", title: "free", photo: "free", company: "free", address: "free" })).toEqual([]);
  });
});

describe("the Verified company badge state", () => {
  it("is verified when any domain is proven, waiting while a confirmation is open, else not started", () => {
    expect(badgeState(undefined)).toBe("none");
    expect(badgeState([])).toBe("none");
    expect(badgeState([{ status: "expired" }])).toBe("none");
    expect(badgeState([{ status: "expired" }, { status: "pending" }])).toBe("waiting");
    expect(badgeState([{ status: "pending" }, { status: "verified" }])).toBe("verified");
  });
});
