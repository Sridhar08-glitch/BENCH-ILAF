import type { Metadata } from "next";
import { I18nBoundary } from "@/lib/i18n/Boundary";

// The page a buyer opens from the download e-mail: no sign-in, never listed by search engines, and the address (it holds the secret
// link) is not passed on to other sites.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function DownloadLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err", "apiError", "card", "commerce"]}>{children}</I18nBoundary>;
}
