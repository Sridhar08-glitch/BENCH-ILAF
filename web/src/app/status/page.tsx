import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { API_SERVER_URL } from "@/lib/config";
import { getI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("landing.statusTitle") };
}

/** Asks the public health address; any failure, slow answer or bad body counts as "slow". Raw errors are never shown. */
async function isWorking(): Promise<boolean> {
  try {
    const res = await fetch(`${API_SERVER_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!res.ok) return false;
    const body = (await res.json()) as { status?: string };
    return body.status === "ok";
  } catch {
    return false;
  }
}

export default async function StatusPage() {
  const { t } = await getI18n();
  const ok = await isWorking();
  return (
    <AuthShell title={t("landing.statusTitle")} lead={t("landing.statusLead")} footer={<><Link href="/contact">{t("landing.statusHelp")}</Link> · <Link href="/security">{t("landing.footSecurity")}</Link></>}>
      <div role="status" aria-live="polite">
        <h2>{ok ? t("landing.statusOk") : t("landing.statusSlow")}</h2>
        <p>{ok ? t("landing.statusOkText") : t("landing.statusSlowText")}</p>
      </div>
    </AuthShell>
  );
}
