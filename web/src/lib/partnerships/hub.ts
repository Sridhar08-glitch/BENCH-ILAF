// The four tiles of the Network hub, and the tabs of the one Network section, as plain data so the rules can be tested without a screen.
import { tk, type MessageKey } from "@/lib/i18n";
import { HUB_FEATURES, hrefVisible, visibleFor } from "@/lib/planFeatures";

export type HubTileId = "events" | "discover" | "partnerships" | "integrations";

export interface HubTile {
  id: HubTileId;
  href: string;
  /** Needs the "network" switch and it is off for this account: the tile says so and has no link. */
  off: boolean;
  /** An Enterprise feature the plan lacks: the tile keeps its link (the page explains) and shows the lock. */
  locked: boolean;
}

export function hubTiles(input: { network: boolean; integrationsLocked: boolean; features?: readonly string[] }): HubTile[] {
  // A place the plan leaves out is not shown at all.
  const tiles: HubTile[] = [
    { id: "events", href: "/app/events", off: false, locked: false },
    { id: "discover", href: "/app/discover", off: !input.network, locked: false },
    { id: "partnerships", href: "/app/partnerships", off: !input.network, locked: false },
    { id: "integrations", href: "/app/settings/integrations", off: false, locked: input.integrationsLocked },
  ];
  return tiles.filter((tile) => hrefVisible(tile.href, input.features));
}

export type NetworkTabId = "overview" | "discover" | "mine" | "events" | "partnerships" | "marketplace";

export interface NetworkTab {
  id: NetworkTabId;
  href: string;
  label: MessageKey;
  /** The tab carries the unread and pending count of My network. */
  counts?: boolean;
}

export interface NetworkTabsInput {
  isManager: boolean;
  /** The "network" switch (Discover, My network, Partnerships). */
  network?: boolean;
  /** The "marketplace" switch: browsing shops inside the app, open to every plan. */
  marketplace?: boolean;
  /** The plan's feature keys; undefined (loading, or none sent): everything shows. */
  features?: readonly string[];
}

/**
 * The tabs of the Network section for this person: the overview and Events for managers whose plan has them, Discover, My network and
 * Partnerships while the network switch is on and the plan includes them, Marketplace while its switch is on. A tab that is off or not
 * in the plan is simply not there.
 */
export function networkTabs(input: NetworkTabsInput): NetworkTab[] {
  const tabs: NetworkTab[] = [];
  if (input.isManager && visibleFor(HUB_FEATURES, input.features)) tabs.push({ id: "overview", href: "/app/ecosystem", label: tk("network.tabOverview") });
  if (input.network === true) {
    tabs.push({ id: "discover", href: "/app/discover", label: tk("network.tabDiscover") });
    tabs.push({ id: "mine", href: "/app/network", label: tk("network.tabMine"), counts: true });
  }
  if (input.isManager) tabs.push({ id: "events", href: "/app/events", label: tk("network.tabEvents") });
  if (input.network === true) tabs.push({ id: "partnerships", href: "/app/partnerships", label: tk("network.tabPartnerships") });
  if (input.marketplace === true) tabs.push({ id: "marketplace", href: "/app/marketplace", label: tk("network.tabMarketplace") });
  return tabs.filter((tab) => hrefVisible(tab.href, input.features));
}

/**
 * Where the one "Network" menu entry leads: the hub for a manager whose plan has any of its features; otherwise the first section that is
 * open (Marketplace is open on every plan, My network needs the switch and the plan). null: nothing to show, so no entry.
 */
export function networkEntryHref(input: NetworkTabsInput): string | null {
  const tabs = networkTabs(input);
  if (tabs.length === 0) return null;
  if (input.isManager && tabs.some((t) => t.id === "overview")) return "/app/ecosystem";
  const first = tabs.find((t) => t.id === "mine") ?? tabs.find((t) => t.id === "marketplace") ?? tabs[0];
  return first.href;
}
