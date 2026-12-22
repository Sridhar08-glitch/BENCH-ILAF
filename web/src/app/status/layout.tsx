import { I18nBoundary } from "@/lib/i18n/Boundary";

// The public status page: open to signed-out visitors, in the visitor's language (the language picker in the page frame needs the texts).
export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err"]}>{children}</I18nBoundary>;
}
