import { BenchError } from "@/components/brand/BenchError";
import { getRequestLanguage } from "@/lib/i18n/server";

export default async function NotFound() {
  const { locale } = await getRequestLanguage();
  return <BenchError kind="notFound" variant="screen" lang={locale} />;
}
