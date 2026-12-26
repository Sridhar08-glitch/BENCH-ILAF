"use client";

// The tabs of the Network section (overview, Discover, My network, Events, Partnerships, Marketplace), shown at the top of each of its
// pages. Which tabs exist follows the plan and the product team's switches, the same rules as the menu entry (lib/partnerships/hub.ts).
import { PageTabs } from "@/components/app/PageTabs";
import { useWs } from "@/components/app/WorkspaceContext";
import { useFlags } from "@/lib/flags";
import { useI18n } from "@/lib/i18n/client";
import { useCounters } from "@/lib/network/hooks";
import { networkTabs } from "@/lib/partnerships/hub";

export function NetworkTabs() {
  const { t } = useI18n();
  const { current, isManager } = useWs();
  const flags = useFlags(current.id);
  const counters = useCounters();
  const waiting = counters.unread_total + counters.pending_requests;
  const tabs = networkTabs({ isManager, network: flags.network, marketplace: flags.marketplace, features: current.subscription.feature_keys });
  return <PageTabs label={t("network.navAria")} tabs={tabs.map((tab) => ({ href: tab.href, label: t(tab.label), count: tab.counts ? waiting : 0 }))} />;
}
