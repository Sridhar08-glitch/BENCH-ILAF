import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/AuthForms";
import { DemoCarryNote } from "@/components/auth/DemoCarryNote";
import { RegisterPreview } from "@/components/auth/RegisterPreview";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("auth.registerTitleMeta") };
}

export default async function RegisterPage() {
  const { t } = await getI18n();
  return (
    <AuthShell variant="wizard" title={t("auth.registerTitle")} lead={t("auth.registerLead")} aside={<RegisterPreview />} footer={<><Link href="/demo">{t("demo.seeFirst")}</Link> &middot; <Link href="/pricing">{t("landing.pricing")}</Link> &middot; <Link href="/">{t("landing.backHome")}</Link></>}>
      <DemoCarryNote />
      <RegisterForm />
    </AuthShell>
  );
}
