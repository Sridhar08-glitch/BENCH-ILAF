import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./alive.css";
import { APP_FULL_NAME, APP_NAME, COMPANY_NAME, WEB_URL } from "@/lib/config";
import { dirOf } from "@/lib/i18n/config";
import { getI18n, getRequestLanguage } from "@/lib/i18n/server";

// Fonts are bundled from @fontsource (no request to Google at build or run time).
// The app's own typeface (the BENCH brand font). No metric-adjusted fallback face: it would claim Arabic letters before the Arabic font gets them.
const poppins = localFont({ src: [{ path: "../../node_modules/@fontsource/poppins/files/poppins-latin-400-normal.woff2", weight: "400", style: "normal" }, { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-500-normal.woff2", weight: "500", style: "normal" }, { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-600-normal.woff2", weight: "600", style: "normal" }, { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-700-normal.woff2", weight: "700", style: "normal" }, { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-800-normal.woff2", weight: "800", style: "normal" }, { path: "../../node_modules/@fontsource/poppins/files/poppins-latin-900-normal.woff2", weight: "900", style: "normal" }], variable: "--font-poppins", display: "swap", adjustFontFallback: false });
// Fonts used by the card faces (they are the customers' own card styling, not the app chrome).
const jakarta = localFont({ src: [{ path: "../../node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-500-normal.woff2", weight: "500", style: "normal" }, { path: "../../node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-600-normal.woff2", weight: "600", style: "normal" }, { path: "../../node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-700-normal.woff2", weight: "700", style: "normal" }, { path: "../../node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff2", weight: "800", style: "normal" }], variable: "--font-jakarta", display: "swap" });
const playfair = localFont({ src: [{ path: "../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-600-normal.woff2", weight: "600", style: "normal" }, { path: "../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2", weight: "700", style: "normal" }, { path: "../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-600-italic.woff2", weight: "600", style: "italic" }, { path: "../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-700-italic.woff2", weight: "700", style: "italic" }], variable: "--font-playfair", display: "swap" });
const dmserif = localFont({ src: [{ path: "../../node_modules/@fontsource/dm-serif-display/files/dm-serif-display-latin-400-normal.woff2", weight: "400", style: "normal" }], variable: "--font-dmserif", display: "swap" });
const bebas = localFont({ src: [{ path: "../../node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2", weight: "400", style: "normal" }], variable: "--font-bebas", display: "swap" });
const jbmono = localFont({ src: [{ path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2", weight: "400", style: "normal" }, { path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2", weight: "700", style: "normal" }], variable: "--font-jbmono", display: "swap" });
const syne = localFont({ src: [{ path: "../../node_modules/@fontsource/syne/files/syne-latin-600-normal.woff2", weight: "600", style: "normal" }, { path: "../../node_modules/@fontsource/syne/files/syne-latin-700-normal.woff2", weight: "700", style: "normal" }, { path: "../../node_modules/@fontsource/syne/files/syne-latin-800-normal.woff2", weight: "800", style: "normal" }], variable: "--font-syne", display: "swap" });
// Arabic glyphs for the app and for Arabic text on cards: the Latin fonts have none, so each text run falls through to this one.
const plexArabic = localFont({ src: [{ path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2", weight: "400", style: "normal" }, { path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2", weight: "500", style: "normal" }, { path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2", weight: "600", style: "normal" }, { path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2", weight: "700", style: "normal" }], variable: "--font-plex-ar", display: "swap", adjustFontFallback: false, fallback: ["Segoe UI", "Tahoma", "Arial", "sans-serif"] });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
  metadataBase: new URL(WEB_URL),
  title: { default: `${APP_NAME} by ${COMPANY_NAME}`, template: `%s | ${APP_NAME}` },
  description: `${APP_FULL_NAME}. ${t("common.tagline")} ${t("common.metaDescription")}`,
  icons: {
    icon: [{ url: "/brand/favicon.svg", type: "image/svg+xml" }, { url: "/brand/favicon.png", type: "image/png" }],
    apple: "/brand/apple-touch-icon.png",
  },
  applicationName: APP_NAME,
  // Opened from the iPhone home screen the app has its own title and no browser bars.
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FFFFFF" };

// The page's language and direction come from the visitor's setting (cookie, then browser), so every page is
// drawn per request. A card page can still set its own language inside its own subtree.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale } = await getRequestLanguage();
  return (
    // suppressHydrationWarning: the signed-in app's inline theme script (app/app/layout.tsx) sets html[data-bd] before React hydrates, so the
    // attribute is expected to differ from the server HTML. It only silences this one element's own attributes, not its children.
    <html lang={locale} dir={dirOf(locale)} suppressHydrationWarning className={`${poppins.variable} ${jakarta.variable} ${playfair.variable} ${dmserif.variable} ${bebas.variable} ${jbmono.variable} ${syne.variable} ${plexArabic.variable}`}>
      <body>{children}</body>
    </html>
  );
}
