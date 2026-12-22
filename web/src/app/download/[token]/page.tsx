import type { Metadata } from "next";
import { DownloadView } from "./DownloadView";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("commerce.dlPageTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function DownloadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <DownloadView token={decodeURIComponent(token)} />;
}
