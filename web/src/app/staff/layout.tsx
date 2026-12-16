import type { Metadata } from "next";
import { cookies } from "next/headers";
import { StaffShell } from "@/components/staff/StaffShell";
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { THEME_COOKIE, normalizeTheme } from "@/lib/theme";

// Not linked from the customer app and never indexed.
export const metadata: Metadata = { title: "Staff", robots: { index: false, follow: false } };

// Before the first paint: tell the page whether the dark colours apply (the saved choice, else the device setting), as in the customer app.
// globals.css reads html[data-bd="dark"] inside .app only. The shell keeps it up to date afterwards.
const THEME_BOOT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);var t=m?m[1]:"system";document.documentElement.dataset.bd=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"}catch(e){}})();`;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const theme = normalizeTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <I18nBoundary areas={["common", "err", "apiError", "card", "editor", "dash", "designs", "staff", "bo", "shell", "guide"]}>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <StaffShell theme={theme}>{children}</StaffShell>
    </I18nBoundary>
  );
}
