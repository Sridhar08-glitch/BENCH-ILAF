"use client";

// The Network hub: the four places that connect a business with other people (Events, Business discovery, Partnerships, Integrations).
// A tile whose switch is off for the account says so in plain words and has no link; Integrations shows the usual lock on a plan without it.
import Link from "next/link";
import { PageHead } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { Icon } from "@/components/Icon";
import { useFlagsState } from "@/lib/flags";
import type { MessageKey } from "@/lib/i18n";
import { tk } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { hubTiles, type HubTileId } from "@/lib/partnerships/hub";
import { NetworkTabs } from "./NetworkTabs";
import s from "@/components/events/events.module.css";

const TEXT: Record<HubTileId, { name: MessageKey; text: MessageKey; icon: string }> = {
  events: { name: tk("network.hubEvents"), text: tk("network.hubEventsText"), icon: "clock" },
  discover: { name: tk("network.hubDiscover"), text: tk("network.hubDiscoverText"), icon: "search" },
  partnerships: { name: tk("network.hubPartnerships"), text: tk("network.hubPartnershipsText"), icon: "users" },
  integrations: { name: tk("network.hubIntegrations"), text: tk("network.hubIntegrationsText"), icon: "link" },
};

export function HubView() {
  const { t } = useI18n();
  const { current, isCompany, has } = useWs();
  const { flags, ready } = useFlagsState(current.id);
  const tiles = hubTiles({ network: flags.network === true, integrationsLocked: isCompany && !has("integrations"), features: current.subscription.feature_keys });
  return (
    <div className={`view ${s.page}`}>
      <PageHead title={t("network.hubTitle")} sub={t("network.hubSub")} />
      <NetworkTabs />
      <div className={s.hub}>
        {tiles.map((tile) => {
          const info = TEXT[tile.id];
          const body = (
            <>
              <span className={s.tileIcon} aria-hidden="true"><Icon name={info.icon} /></span>
              <h2>
                {t(info.name)}
                {tile.locked && <span title={t("billing.entLockedNav")} aria-label={t("billing.entLockedNav")}><Icon name="lock" size="s" /></span>}
              </h2>
              <p>{tile.off ? (ready ? t("network.hubOff") : "") : t(info.text)}</p>
              {!tile.off && <span className={s.tileGo}>{t("network.hubOpen")}<Icon name="arrow" size="s" /></span>}
            </>
          );
          return tile.off ? (
            <div key={tile.id} className={s.tile} data-off="true" data-testid={`hub-${tile.id}`}>{body}</div>
          ) : (
            <Link key={tile.id} href={tile.href} className={s.tile} data-testid={`hub-${tile.id}`}>{body}</Link>
          );
        })}
      </div>
    </div>
  );
}
