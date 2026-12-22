"use client";

// A person who said "Company" or "Enterprise" at sign-up but has no company yet: one button opens the new-company form.
// Shown on Home and on Billing (the Team plan is only offered inside a company).
import { Icon } from "@/components/Icon";
import { useWs } from "@/components/app/WorkspaceContext";
import { NEW_COMPANY_EVENT } from "@/lib/guide/api";
import { useI18n } from "@/lib/i18n/client";

export function needsCompany(accountType: string | undefined, kinds: string[]): boolean {
  return (accountType === "company" || accountType === "enterprise") && !kinds.includes("company");
}

export function CreateCompanyCard() {
  const { user, workspaces } = useWs();
  const { t } = useI18n();
  if (!needsCompany(user.account_type, workspaces.map((w) => w.kind))) return null;
  return (
    <div className="notice" role="note" data-testid="create-company">
      <Icon name="users" />
      <div className="grow">
        <b>{t("dash.createCompanyTitle")}</b>
        {t("dash.createCompanyText")}
        <div className="row" style={{ marginBlockStart: 8 }}>
          <button type="button" className="btn sm" onClick={() => window.dispatchEvent(new CustomEvent(NEW_COMPANY_EVENT, { detail: { name: "" } }))}>{t("dash.createCompanyAction")}</button>
        </div>
      </div>
    </div>
  );
}
