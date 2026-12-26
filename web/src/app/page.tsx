import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Closing, LandingFooter } from "@/components/landing/ClosingAndFooter";
import { DesignGallery } from "@/components/landing/DesignGallery";
import { EventsNetwork } from "@/components/landing/EventsNetwork";
import { FeatureMosaic } from "@/components/landing/FeatureMosaic";
import { FollowUp } from "@/components/landing/FollowUp";
import { Hero } from "@/components/landing/Hero";
import { MarketDirectory } from "@/components/landing/MarketDirectory";
import { Marquee } from "@/components/landing/Marquee";
import { Plans } from "@/components/landing/Plans";
import { ShareStage } from "@/components/landing/ShareStage";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { StoreDemo } from "@/components/landing/StoreDemo";
import { TeamBrand } from "@/components/landing/TeamBrand";
import { WaysToStart } from "@/components/landing/WaysToStart";
import s from "@/components/landing/landing.module.css";
import { ChatLauncher } from "@/components/support/ChatLauncher";
import { WEB_URL } from "@/lib/config";
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { getI18n } from "@/lib/i18n/server";

// The address root: signed-in people go to the dashboard, everyone else sees this page. It is drawn per request
// (the sign-in cookie and the visitor's language decide). The card pictures are small files in /landing, loaded as they come into view.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { absolute: t("landing.metaTitle") },
    description: t("landing.metaDescription"),
    alternates: { canonical: WEB_URL },
    openGraph: { type: "website", url: WEB_URL, title: t("landing.metaTitle"), description: t("landing.metaDescription") },
    twitter: { card: "summary", title: t("landing.metaTitle"), description: t("landing.metaDescription") },
  };
}

// The texts the interactive parts of the page need in the browser: the sign-in form (auth), the popup (common) and the helper (support).
const AREAS = ["common", "err", "apiError", "auth", "support", "security", "landing", "home"] as const;

export default async function Home() {
  const jar = await cookies();
  const signedIn = jar.has("ilaf_rt") || jar.has("ilaf_at");
  if (signedIn) redirect("/app");

  return (
    <I18nBoundary areas={AREAS}>
      <div className={s.page} id="top">
        <SiteHeader onHome />
        <main>
          <Hero />
          <Marquee />
          <WaysToStart />
          <DesignGallery />
          <ShareStage />
          <StoreDemo />
          <FollowUp />
          <TeamBrand />
          <EventsNetwork />
          <MarketDirectory />
          <FeatureMosaic />
          <Plans />
          <Closing />
        </main>
        <LandingFooter />
        <ChatLauncher greeting large />
      </div>
    </I18nBoundary>
  );
}
