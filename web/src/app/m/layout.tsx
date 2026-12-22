import type { Metadata } from "next";
import { I18nBoundary } from "@/lib/i18n/Boundary";

// The members area of a card: no sign-in (the access link is the key), never listed by search engines, and the address is not passed on.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function MembersLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err", "apiError", "card", "commerce"]}>{children}</I18nBoundary>;
}
