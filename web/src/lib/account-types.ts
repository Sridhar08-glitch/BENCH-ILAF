// The four ways a person says they use BENCH (sign-up and Settings). The choice only picks the dashboard layout; the plan decides what is allowed.
import { tk, type MessageKey } from "@/lib/i18n";
import type { AccountType } from "@/lib/types";

export const ACCOUNT_CHOICES: { id: AccountType; label: MessageKey; text: MessageKey; /** The usual plan, said under the chosen tile at sign-up. */ plan: MessageKey }[] = [
  { id: "individual", label: tk("common.acctTypeIndividual"), text: tk("common.acctTypeIndividualText"), plan: tk("auth.usualIndividual") },
  { id: "home_business", label: tk("common.acctTypeHome"), text: tk("common.acctTypeHomeText"), plan: tk("auth.usualHome") },
  { id: "company", label: tk("common.acctTypeCompany"), text: tk("common.acctTypeCompanyText"), plan: tk("auth.usualCompany") },
  { id: "enterprise", label: tk("common.acctTypeEnterprise"), text: tk("common.acctTypeEnterpriseText"), plan: tk("auth.usualEnterprise") },
];

/** Company and Enterprise sign-ups give a company name: the company is created in the same step, so the person lands in it. */
export function needsCompanyName(type: AccountType): boolean {
  return type === "company" || type === "enterprise";
}
