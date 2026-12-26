// The one short footer of the public pages (legal, pricing, contact, status, request access, developers, demo and the sign-in screens):
// a thin three-colour strip, one row of links, and one "Powered by" with the iLAF logo.
// No product logo or name here: the page header already has it. `tone="white"` is for the black sign-in panel.
import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";
import { PoweredByIlaf } from "./PoweredByIlaf";
import s from "./public-footer.module.css";

export async function PublicFooter({ tone = "ink", few = false }: { tone?: "ink" | "white"; /** Only privacy, terms and the demo (for the narrow sign-in panel). */ few?: boolean }) {
  const { t } = await getI18n();
  const links = few
    ? [["/privacy", t("common.privacy")], ["/terms", t("common.terms")], ["/demo", t("demo.footLink")]]
    : [
        ["/pricing", t("landing.pricing")], ["/contact", t("landing.footContact")], ["/security", t("landing.footSecurity")], ["/status", t("landing.footStatus")],
        ["/privacy", t("common.privacy")], ["/terms", t("common.terms")], ["/marketplace", t("network.market.footLink")], ["/directory", t("network.dir.footLink")],
        ["/developers", t("home.foot.dev")], ["/demo", t("demo.footLink")],
      ];
  return (
    <footer className={`${s.foot} ${tone === "white" ? s.dark : ""} ${few ? s.few : ""}`}>
      <div className={s.strip} aria-hidden="true"><i /><i /><i /></div>
      <div className={s.in}>
        <nav className={s.links} aria-label={t("landing.footAria")}>
          {links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
        </nav>
        <div className={s.row}>
          <PoweredByIlaf text={t("common.poweredBy")} tone={tone} />
        </div>
      </div>
    </footer>
  );
}
