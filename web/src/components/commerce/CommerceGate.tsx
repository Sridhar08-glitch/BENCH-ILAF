"use client";

// Orders and Bookings open only when the person has a shop or a booking page. When they do not, say why and what to do,
// instead of sending them back to Cards without a word.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n/client";

export function CommerceGate({ what, children }: { what: "orders" | "bookings"; children: React.ReactNode }) {
  const { current, user, can } = useWs();
  const { t } = useI18n();
  const q = useQuery({ queryKey: ["commerce-access", current.id], queryFn: () => api.commerceAccess(current.id), staleTime: 60_000 });
  if (!q.data || q.data[what] !== false) return <>{children}</>;
  const individual = (user.account_type ?? "individual") === "individual";
  const noStore = !can("store");
  return (
    <div className="view">
      <PageHead title={t(what === "orders" ? "dash.gateOrdersTitle" : "dash.gateBookingsTitle")} sub={t("dash.gateSub")} />
      <div className="panel card" data-testid="commerce-closed">
        <div className="head"><h2><span className="chip"><Icon name="lock" size="s" /></span>{t("dash.gateWhy")}</h2></div>
        <ul>
          {individual && <li>{t("dash.gateIndividual")} <Link href="/app/settings">{t("dash.gateOpenSettings")}</Link></li>}
          {noStore && <li>{t("dash.gatePlan")} <Link href="/app/billing">{t("dash.gateOpenBilling")}</Link></li>}
          <li>{t(what === "orders" ? "dash.gateNoShop" : "dash.gateNoBooking")} <Link href="/app/products">{t("dash.gateOpenProducts")}</Link></li>
        </ul>
      </div>
    </div>
  );
}
