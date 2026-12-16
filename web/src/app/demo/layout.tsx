import { I18nBoundary } from "@/lib/i18n/Boundary";

// The public "Try a demo card" page: open to signed-out visitors, in the visitor's language.
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err", "apiError", "auth", "demo", "card", "cardx"]}>{children}</I18nBoundary>;
}
