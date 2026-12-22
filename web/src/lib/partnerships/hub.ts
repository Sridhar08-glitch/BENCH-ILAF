// The four tiles of the Network hub, as plain data so the rules can be tested without a screen.
import { hrefVisible } from "@/lib/planFeatures";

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
