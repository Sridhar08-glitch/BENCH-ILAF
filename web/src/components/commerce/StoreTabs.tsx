"use client";

// The tabs of the Store section (Orders, Kitchen, Customers, Reviews, Members) at the top of each of its pages, for managers. The same
// rules as the menu (components/app/nav.ts): Kitchen for a restaurant card, the customer pages once the person sells.
import { useQuery } from "@tanstack/react-query";
import { PageTabs } from "@/components/app/PageTabs";
import { storeTabs } from "@/components/app/nav";
import { useWs } from "@/components/app/WorkspaceContext";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n/client";
import { isHomeBusiness, planKind } from "@/lib/plan";

export function StoreTabs() {
  const { t } = useI18n();
  const { current, user, isManager, isCompany, has, can } = useWs();
  const commerce = useQuery({ queryKey: ["commerce-access", current.id], queryFn: () => api.commerceAccess(current.id), staleTime: 60_000, enabled: isManager }).data;
  const homeBusiness = isHomeBusiness(planKind({ isManager, isCompany, has }), user.account_type);
  const tabs = storeTabs({
    isManager,
    homeBusiness,
    orders: commerce?.orders,
    bookings: commerce?.bookings,
    customers: isManager && can("store") && commerce?.orders === true,
    restaurant: isManager && can("store") && commerce?.restaurant === true,
    features: current.subscription.feature_keys,
  });
  return <PageTabs label={t("shell.navStore")} tabs={tabs.map((tab) => ({ href: tab.href, label: t(tab.label) }))} />;
}
