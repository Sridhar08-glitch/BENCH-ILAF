"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWs } from "@/components/app/WorkspaceContext";
import { useI18n } from "@/lib/i18n/client";
import { tk, type MessageKey } from "@/lib/i18n";
import { hrefVisible } from "@/lib/planFeatures";
import s from "./account.module.css";

interface Tab {
  href: string;
  label: MessageKey;
  managersOnly?: boolean;
}

/** The sub-pages of Settings, in one row of tabs. Company-only pages show for owners and admins of a company. */
const TABS: Tab[] = [
  { href: "/app/settings", label: tk("settings.profile") },
  { href: "/app/settings/sign-in", label: tk("settings.signInMethods") },
  { href: "/app/settings/security", label: tk("security.pageTitle") },
  { href: "/app/settings/devices", label: tk("security.devicesTitle") },
  { href: "/app/settings/company", label: tk("security.companyTitle"), managersOnly: true },
  { href: "/app/settings/notifications", label: tk("settings.weeklyReport") },
  { href: "/app/settings/integrations", label: tk("settings.integrations"), managersOnly: true },
  { href: "/app/settings/developers", label: tk("dev.title"), managersOnly: true },
  { href: "/app/settings/privacy", label: tk("settings.privacyData") },
  { href: "/app/referrals", label: tk("referral.nav") },
];

export function SettingsNav() {
  const { t } = useI18n();
  const pathname = usePathname();
  const { isManager, isCompany, current } = useWs();
  // Integrations and Developers need the integrations switch of the plan; without it the tabs are not shown.
  const show = TABS.filter((x) => (!x.managersOnly || (isManager && isCompany)) && hrefVisible(x.href, current.subscription.feature_keys));
  return (
    <nav className={s.tabs} aria-label={t("settings.title")}>
      {show.map((x) => (
        <Link key={x.href} href={x.href} className={s.tab} aria-current={pathname === x.href ? "page" : undefined}>
          {t(x.label)}
        </Link>
      ))}
    </nav>
  );
}
