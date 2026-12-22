import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { VerifyEmailLink } from "@/components/auth/AccountLinks";
import { I18nBoundary } from "@/lib/i18n/Boundary";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("auth.verifyEmailTitle"), robots: { index: false } };
}

// Reached from the verification e-mail: /verify-email?token=...
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const { t } = await getI18n();
  return (
    <I18nBoundary areas={["common", "err", "apiError", "auth"]}>
      <AuthShell title={t("auth.verifyEmailTitle")}>
        <VerifyEmailLink token={Array.isArray(token) ? (token[0] ?? "") : (token ?? "")} />
      </AuthShell>
    </I18nBoundary>
  );
}
