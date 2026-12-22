import type { Metadata } from "next";
import { MembersView } from "./MembersView";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("commerce.mpPageTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

// The shell is served by the server; the posts are fetched in the browser with the member's token, so nothing about the members
// or their posts is ever part of the page a visitor without a token receives.
export default async function MembersPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <MembersView code={decodeURIComponent(code)} />;
}
