// The top bar of the home page and of every public page (pricing, legal, marketplace, directory, sign-in screens ...).
// A server component: it reads the words in the visitor's language and hands them to the small client part that runs the menu.
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { getI18n } from "@/lib/i18n/server";
import { SiteHeaderView } from "./SiteHeaderView";

/** `onHome`: the home page itself, where the links jump within the page and the buttons open the sign-in panel. */
export async function SiteHeader({ onHome = false }: { onHome?: boolean }) {
  const { t } = await getI18n();
  const labels = {
    logo: t("home.logoAria"), menu: t("home.menuOpen"), nav: t("home.navAria"),
    start: t("home.nav.start"), designs: t("home.nav.designs"), share: t("home.nav.share"), store: t("home.nav.store"),
    teams: t("home.nav.teams"), market: t("home.nav.market"), more: t("home.nav.more"), login: t("home.login"), claim: t("home.claim"),
  };
  // The language picker inside the bar needs the shared words, also on pages that load no other texts for the browser.
  return (
    <I18nBoundary areas={["common"]}>
      <SiteHeaderView onHome={onHome} labels={labels} />
    </I18nBoundary>
  );
}
