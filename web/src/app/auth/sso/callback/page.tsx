import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { SsoCallback } from "@/components/auth/SsoCallback";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("auth.ssoCallbackTitle"), robots: { index: false, follow: false } };
}

export default async function SsoCallbackPage() {
  const { t } = await getI18n();
  return (
    <AuthShell title={t("auth.ssoCallbackTitle")} lead={t("auth.ssoCallbackLead")}>
      <Suspense>
        <SsoCallback />
      </Suspense>
    </AuthShell>
  );
}
