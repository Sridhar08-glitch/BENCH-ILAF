// The words of the loading and error screens, in every language of the app. They live here (and not in the usual catalogues) on purpose:
// these screens must work where no translator is set up yet, such as the root error page, the 404 page and the page that replaces the whole app.
import { LOCALES, type Locale } from "@/lib/i18n/config";

export interface BenchTexts {
  loading: string;
  errTitle: string;
  errBody: string;
  offlineTitle: string;
  offlineBody: string;
  /** The little matching game on the "cannot reach the service" screen. */
  playLabel: string;
  playHint: string;
  movesWord: string;
  timeWord: string;
  bestWord: string;
  easyLabel: string;
  fullLabel: string;
  newGame: string;
  playAgain: string;
  /** "{n}", "{moves}" and "{secs}" are replaced by the numbers. */
  winText: string;
  /** "{n}" is the card's number. */
  cardBack: string;
  cardFace: string;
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
    offlineTitle: "We cannot reach the service",
    offlineBody: "BENCH could not connect to the server. Check your connection and try again in a moment.",
    playLabel: "Play while you wait",
    playHint: "Flip two cards and find the pairs",
    movesWord: "Moves",
    timeWord: "Time",
    bestWord: "Best",
    easyLabel: "Easy · 6 pairs",
    fullLabel: "Full · 8 pairs",
    newGame: "New game",
    playAgain: "Play again",
    winText: "All {n} designs matched in {moves} moves and {secs} seconds.",
    cardBack: "Card {n}, face down",
    cardFace: "Bench card design",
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
    offlineTitle: "تعذّر الوصول إلى الخدمة",
    offlineBody: "تعذّر على BENCH الاتصال بالخادم. تحقق من اتصالك وحاول مرة أخرى بعد قليل.",
    playLabel: "العب أثناء الانتظار",
    playHint: "اقلب بطاقتين وابحث عن الأزواج",
    movesWord: "الحركات",
    timeWord: "الوقت",
    bestWord: "الأفضل",
    easyLabel: "سهل · 6 أزواج",
    fullLabel: "كامل · 8 أزواج",
    newGame: "لعبة جديدة",
    playAgain: "العب مجددًا",
    winText: "تمت مطابقة جميع التصاميم ({n}) في {moves} حركة و{secs} ثانية.",
    cardBack: "البطاقة {n}، الوجه لأسفل",
    cardFace: "تصميم بطاقة Bench",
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
