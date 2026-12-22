import { describe, expect, it } from "vitest";
import { hubTiles } from "./hub";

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
