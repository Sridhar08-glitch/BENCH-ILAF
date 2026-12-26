import { I18nBoundary } from "@/lib/i18n/Boundary";

// The public developer guide: open to signed-out visitors (the language picker in the top bar needs the common texts).
export default function DevelopersLayout({ children }: { children: React.ReactNode }) {
  return <I18nBoundary areas={["common", "err"]}>{children}</I18nBoundary>;
}
