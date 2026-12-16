// What each Enterprise-only feature is, in words: its name, one sentence, three things the owner gets and the icon used on
// the locked screen. Plain data, so a test can check that every feature has all of it in both languages.
import { tk, type MessageKey } from "@/lib/i18n";
import type { EnterpriseFeature } from "@/lib/types";

export interface LockedFeatureInfo {
  icon: string;
  name: MessageKey;
  text: MessageKey;
  benefits: [MessageKey, MessageKey, MessageKey];
}

export const LOCKED_FEATURES: Record<EnterpriseFeature, LockedFeatureInfo> = {
  departments: {
    icon: "users",
    name: tk("dash.lockDepartmentsName"),
    text: tk("dash.lockDepartmentsText"),
    benefits: [tk("dash.lockDepartments1"), tk("dash.lockDepartments2"), tk("dash.lockDepartments3")],
  },
  directory: {
    icon: "globe",
    name: tk("dash.lockDirectoryName"),
    text: tk("dash.lockDirectoryText"),
    benefits: [tk("dash.lockDirectory1"), tk("dash.lockDirectory2"), tk("dash.lockDirectory3")],
  },
  field_rules: {
    icon: "lock",
    name: tk("dash.lockFieldRulesName"),
    text: tk("dash.lockFieldRulesText"),
    benefits: [tk("dash.lockFieldRules1"), tk("dash.lockFieldRules2"), tk("dash.lockFieldRules3")],
  },
  activity_log: {
    icon: "clock",
    name: tk("dash.lockActivityName"),
    text: tk("dash.lockActivityText"),
    benefits: [tk("dash.lockActivity1"), tk("dash.lockActivity2"), tk("dash.lockActivity3")],
  },
  custom_domain: {
    icon: "link",
    name: tk("dash.lockDomainName"),
    text: tk("dash.lockDomainText"),
    benefits: [tk("dash.lockDomain1"), tk("dash.lockDomain2"), tk("dash.lockDomain3")],
  },
  sign_in_rules: {
    icon: "shield",
    name: tk("dash.lockSignInName"),
    text: tk("dash.lockSignInText"),
    benefits: [tk("dash.lockSignIn1"), tk("dash.lockSignIn2"), tk("dash.lockSignIn3")],
  },
  integrations: {
    icon: "settings",
    name: tk("dash.lockIntegrationsName"),
    text: tk("dash.lockIntegrationsText"),
    benefits: [tk("dash.lockIntegrations1"), tk("dash.lockIntegrations2"), tk("dash.lockIntegrations3")],
  },
};
