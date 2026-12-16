// The words of the loading and error screens, in every language of the app. They live here (and not in the usual catalogues) on purpose:
// these screens must work where no translator is set up yet, such as the root error page, the 404 page and the page that replaces the whole app.
import { LOCALES, type Locale } from "@/lib/i18n/config";

export interface BenchTexts {
  loading: string;
  errTitle: string;
  errBody: string;
  missingTitle: string;
  missingBody: string;
  retry: string;
  home: string;
  support: string;
  /** The word before the reference code, written without the colon. */
  refWord: string;
}

export const BENCH_TEXTS: Record<Locale, BenchTexts> = {
  en: {
    loading: "Loading",
    errTitle: "Something went wrong",
    errBody: "Please try again. If it keeps happening, tell our support team.",
    missingTitle: "Page not found",
    missingBody: "This page does not exist, or it has moved.",
    retry: "Try again",
    home: "Go to home",
    support: "Contact support",
    refWord: "Reference",
  },
  ar: {
    loading: "جارٍ التحميل",
    errTitle: "حدث خطأ ما",
    errBody: "يرجى المحاولة مرة أخرى. وإذا استمرت المشكلة، فأبلغ فريق الدعم لدينا.",
    missingTitle: "الصفحة غير موجودة",
    missingBody: "هذه الصفحة غير موجودة أو تم نقلها.",
    retry: "حاول مرة أخرى",
    home: "العودة إلى الرئيسية",
    support: "تواصل مع الدعم",
    refWord: "المرجع",
  },
};

/** The texts for a language code such as "ar", "ar-QA" or "en-US"; English when it is not supported. */
export function benchTexts(lang?: string | null): BenchTexts {
  const code = (lang ?? "").toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(code) ? BENCH_TEXTS[code as Locale] : BENCH_TEXTS.en;
}

export const isRtlLang = (lang?: string | null) => (lang ?? "").toLowerCase().startsWith("ar");
