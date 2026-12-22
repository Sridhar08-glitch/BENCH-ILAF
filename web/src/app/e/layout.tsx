import type { Metadata } from "next";
import { I18nBoundary } from "@/lib/i18n/Boundary";

// The page of a public event: no sign-in. Its sign-up form uses the same words as the card's contact form.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function EventLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err", "apiError", "card", "network"]}>{children}</I18nBoundary>;
}
