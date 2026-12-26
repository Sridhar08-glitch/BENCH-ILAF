// The last line of a card page: "Powered by" and the iLAF logo, linking to the company's technology page. Plain markup (no script),
// drawn in place of the engine's text-only footer. The logo follows the page colour: the light version on a dark page, the ink one otherwise.
import { COMPANY_LOGO, COMPANY_LOGO_WHITE, COMPANY_NAME, COMPANY_TECH_URL } from "@/lib/config";

const FOOT = /<div class="foot">[\s\S]*?<\/div>/;

/** True for a dark hex colour (#rgb or #rrggbb); anything else counts as light. */
export function isDarkHex(hex: string | undefined): boolean {
  if (!hex) return false;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The footer markup: the text ("Powered by") and the company logo as a link. */
export function poweredByHtml(text: string, dark: boolean): string {
  const logo = dark ? COMPANY_LOGO_WHITE : COMPANY_LOGO;
  // wide enough for the lettering in the logo to be read on a phone
  const w = 110;
  const h = Math.round((w * logo.height) / logo.width);
  return (
    `<div class="foot" style="opacity:1"><a href="${COMPANY_TECH_URL}" target="_blank" rel="noopener noreferrer" ` +
    `style="display:inline-flex;align-items:center;gap:6px;color:inherit;text-decoration:none;opacity:.6">` +
    `<span>${esc(text)}</span><img src="${logo.src}" alt="${esc(COMPANY_NAME)}" width="${w}" height="${h}" style="display:block;width:${w}px;height:${h}px" loading="lazy" decoding="async"></a></div>`
  );
}

/** Puts the Powered-by line in place of the engine's footer; pages without a footer are returned as they are. */
export function withPoweredBy(html: string, text: string, pageBg: string | undefined): string {
  if (!FOOT.test(html)) return html;
  return html.replace(FOOT, poweredByHtml(text, isDarkHex(pageBg)));
}
