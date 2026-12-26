import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Providers } from "@/components/app/Providers";
import { WorkspaceProvider } from "@/components/app/WorkspaceContext";
import { Shell } from "@/components/app/Shell";
import { AREAS } from "@/lib/i18n/messages";
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { getI18n } from "@/lib/i18n/server";
import { THEME_COOKIE, normalizeTheme } from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("shell.dashboardTitle"), robots: { index: false, follow: false } };
}

// The signed-in app ships every area except the sign-in pages' own texts.
const APP_AREAS = AREAS.filter((a) => a !== "auth" && a !== "home");

// Before the first paint: tell the page whether the dark colours apply (the saved choice, else the device setting), so a dark
// theme never flashes white. globals.css reads html[data-bd="dark"] inside .app only. The Shell keeps it up to date afterwards.
const THEME_BOOT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);var t=m?m[1]:"system";document.documentElement.dataset.bd=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"}catch(e){}})();`;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const theme = normalizeTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <I18nBoundary areas={APP_AREAS}>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <Providers>
        <WorkspaceProvider>
          <Shell theme={theme}>{children}</Shell>
        </WorkspaceProvider>
      </Providers>
    </I18nBoundary>
  );
}
