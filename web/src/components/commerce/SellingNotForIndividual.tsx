"use client";

// A calm panel for an Individual account on a selling screen (products, store settings): selling is for Home business, Company and
// Enterprise accounts, and the account type is changed in Settings. The server says the same with 403 store_not_for_individual.
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";

export function SellingNotForIndividual() {
  const { t } = useI18n();
  return (
    <section className="panel card" role="status" data-testid="selling-not-for-individual">
      <div className="head"><h2><span className="chip"><Icon name="lock" size="s" /></span>{t("commerce.notForIndividualTitle")}</h2></div>
      <p style={{ margin: 0 }}>{t("commerce.notForIndividual")}</p>
      <div><Link className="btn" href="/app/settings">{t("commerce.changeAccountType")}</Link></div>
    </section>
  );
}

/** True for the 403 the server sends when an Individual account tries to sell. */
export function isNotForIndividual(e: unknown): boolean {
  return e instanceof Error && (e as { code?: unknown }).code === "store_not_for_individual";
}
