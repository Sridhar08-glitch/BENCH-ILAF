import { describe, expect, it } from "vitest";
import { hubTiles, networkEntryHref, networkTabs } from "./hub";

describe("the Network hub", () => {
  it("has the four places in the order of the product diagram", () => {
    expect(hubTiles({ network: true, integrationsLocked: false }).map((t) => t.id)).toEqual(["events", "discover", "partnerships", "integrations"]);
  });
  it("links everything when Network is on", () => {
    const tiles = hubTiles({ network: true, integrationsLocked: false });
    expect(tiles.map((t) => t.href)).toEqual(["/app/events", "/app/discover", "/app/partnerships", "/app/settings/integrations"]);
    expect(tiles.some((t) => t.off || t.locked)).toBe(false);
  });
  it("switches Discover and Partnerships off with Network, never Events or Integrations", () => {
    const tiles = hubTiles({ network: false, integrationsLocked: false });
    expect(tiles.filter((t) => t.off).map((t) => t.id)).toEqual(["discover", "partnerships"]);
  });
  it("shows the lock on Integrations for a plan without it, and keeps the link", () => {
    const tile = hubTiles({ network: true, integrationsLocked: true }).find((t) => t.id === "integrations");
    expect(tile).toMatchObject({ locked: true, off: false, href: "/app/settings/integrations" });
  });
});

describe("the Network hub with the plan's features", () => {
  const ids = (features?: string[]) => hubTiles({ network: true, integrationsLocked: false, features }).map((t) => t.id);
  it("shows every place with no list, or with all features", () => {
    expect(ids(undefined)).toHaveLength(4);
    expect(ids(["events", "network", "partnerships", "integrations_basic"])).toHaveLength(4);
  });
  it("drops the places whose feature is missing", () => {
    expect(ids(["events"])).toEqual(["events"]);
    expect(ids(["network", "integrations_basic"])).toEqual(["discover", "integrations"]);
    expect(ids([])).toEqual([]);
  });
});

describe("the tabs of the Network section and where its menu entry leads", () => {
  const ids = (input: Parameters<typeof networkTabs>[0]) => networkTabs(input).map((t) => t.id);
  it("gives a manager every tab with both switches on and no feature list", () => {
    expect(ids({ isManager: true, network: true, marketplace: true })).toEqual(["overview", "discover", "mine", "events", "partnerships", "marketplace"]);
    expect(networkEntryHref({ isManager: true, network: true, marketplace: true })).toBe("/app/ecosystem");
  });
  it("drops Discover, My network and Partnerships with the network switch, and the Marketplace with its switch", () => {
    expect(ids({ isManager: true, marketplace: true })).toEqual(["overview", "events", "marketplace"]);
    expect(ids({ isManager: true, network: true })).toEqual(["overview", "discover", "mine", "events", "partnerships"]);
    expect(ids({ isManager: true })).toEqual(["overview", "events"]);
  });
  it("follows the plan: a free trial keeps only the Marketplace, Starter the overview and Events", () => {
    expect(ids({ isManager: true, network: true, marketplace: true, features: [] })).toEqual(["marketplace"]);
    expect(networkEntryHref({ isManager: true, network: true, marketplace: true, features: [] })).toBe("/app/marketplace");
    expect(ids({ isManager: true, network: true, features: ["events"] })).toEqual(["overview", "events"]);
    expect(networkEntryHref({ isManager: true, network: true, features: [] })).toBeNull();
  });
  it("never shows the overview or Events to an employee, who lands on My network or the Marketplace", () => {
    expect(ids({ isManager: false, network: true, marketplace: true })).toEqual(["discover", "mine", "partnerships", "marketplace"]);
    expect(networkEntryHref({ isManager: false, network: true, marketplace: true })).toBe("/app/network");
    expect(networkEntryHref({ isManager: false, marketplace: true })).toBe("/app/marketplace");
    expect(networkEntryHref({ isManager: false })).toBeNull();
  });
  it("marks My network as the tab that carries the counts, and names every tab through a message key", () => {
    const tabs = networkTabs({ isManager: true, network: true, marketplace: true });
    expect(tabs.filter((t) => t.counts).map((t) => t.id)).toEqual(["mine"]);
    for (const t of tabs) expect(t.label).toMatch(/^network\.tab[A-Z][a-z]+$/);
  });
});
