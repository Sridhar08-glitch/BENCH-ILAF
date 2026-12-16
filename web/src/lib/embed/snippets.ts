// "Share my card" embed widget: the options, the addresses of the public embed endpoints and the three snippets the owner copies
// (iframe, plain e-mail HTML, script tag). Pure functions: no React, no network. The sizes are the same table as
// backend/public/views_embed.py (DIMENSIONS); embed.test.ts and the backend tests each pin it.

export type EmbedKind = "save" | "qr" | "mini" | "link";
export type EmbedSize = "s" | "m" | "l";
export type EmbedTheme = "light" | "dark" | "auto";
export type EmbedShape = "round" | "square";
export type EmbedLang = "en" | "ar";

export const EMBED_KINDS: readonly EmbedKind[] = ["save", "qr", "mini", "link"];
export const EMBED_SIZES: readonly EmbedSize[] = ["s", "m", "l"];
export const EMBED_VERSION = "1";
export const DEFAULT_ACCENT = "#FF6B35";

/** Width and height in pixels of each badge. */
export const DIMENSIONS: Record<EmbedKind, Record<EmbedSize, readonly [number, number]>> = {
  save: { s: [160, 36], m: [200, 44], l: [260, 56] },
  qr: { s: [140, 180], m: [180, 230], l: [240, 300] },
  mini: { s: [260, 84], m: [320, 104], l: [400, 128] },
  link: { s: [180, 36], m: [230, 44], l: [290, 56] },
};

/** The card buttons a "link" badge may point at (web addresses only). */
export const LINK_KINDS = ["WhatsApp", "Meeting", "Calendly", "LinkedIn", "Website", "Telegram", "Instagram", "Facebook", "X", "TikTok", "YouTube"] as const;

export interface EmbedOptions {
  kind: EmbedKind;
  size: EmbedSize;
  /** "#RRGGBB" */
  accent: string;
  theme: EmbedTheme;
  shape: EmbedShape;
  /** Text on the button; empty uses the default text of the language. */
  label: string;
  /** The language of the badge's own words (it can differ from the language of the app). */
  lang: EmbedLang;
  /** For the "link" kind: the kind of the card button to point at. */
  item: string;
}

export const DEFAULT_OPTIONS: EmbedOptions = { kind: "save", size: "m", accent: DEFAULT_ACCENT, theme: "auto", shape: "round", label: "", lang: "en", item: "" };

export interface EmbedCardInfo {
  /** The card's public code (also accepted: its slug). */
  code: string;
  name: string;
  title: string;
  photoUrl: string | null;
  /** The card's public address (its own domain when it has one). */
  publicUrl: string;
}

/** The words of the badge in each language: the same texts the server uses when no label is typed. */
export const TEXTS: Record<EmbedLang, { save: string; qr: string; mini: string; open: string; link: Record<string, string> }> = {
  en: {
    save: "Save my contact", qr: "Scan to save my card", mini: "View my card", open: "Open link",
    link: { WhatsApp: "Chat on WhatsApp", Meeting: "Book a meeting", Calendly: "Book a meeting", LinkedIn: "Connect on LinkedIn", Website: "Visit my website", Telegram: "Chat on Telegram", Instagram: "Follow on Instagram" },
  },
  ar: {
    save: "احفظ جهة اتصالي", qr: "امسح الرمز لحفظ بطاقتي", mini: "عرض بطاقتي", open: "فتح الرابط",
    link: { WhatsApp: "تواصل عبر واتساب", Meeting: "احجز موعدًا", Calendly: "احجز موعدًا", LinkedIn: "تواصل عبر لينكدإن", Website: "زر موقعي", Telegram: "تواصل عبر تيليغرام", Instagram: "تابعني على إنستغرام" },
  },
};

/** "#RRGGBB" from what a colour input gives, or the default. */
export function cleanAccent(value: string | null | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((value ?? "").trim());
  return m ? `#${m[1].toUpperCase()}` : DEFAULT_ACCENT;
}

/** Text for a label: no angle brackets or control characters, one space between words, at most 40 characters. */
export function cleanLabel(value: string): string {
  return value.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** Black or white text, whichever reads better on the colour (the same rule as the server). */
export function inkOn(hex: string): "#111111" | "#ffffff" {
  const h = cleanAccent(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#ffffff";
}

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The text shown on the button for these options. */
export function labelFor(o: EmbedOptions): string {
  const own = cleanLabel(o.label);
  if (own) return own;
  const t = TEXTS[o.lang];
  if (o.kind === "link") return t.link[o.item] ?? t.open;
  return t[o.kind];
}

/** Cleaned options: every value is one of the allowed ones. */
export function normaliseOptions(o: Partial<EmbedOptions>): EmbedOptions {
  const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
  return {
    kind: pick(o.kind, EMBED_KINDS, "save"), size: pick(o.size, EMBED_SIZES, "m"), accent: cleanAccent(o.accent), theme: pick(o.theme, ["light", "dark", "auto"] as const, "auto"),
    shape: pick(o.shape, ["round", "square"] as const, "round"), label: cleanLabel(o.label ?? ""), lang: pick(o.lang, ["en", "ar"] as const, "en"),
    item: typeof o.item === "string" && (LINK_KINDS as readonly string[]).includes(o.item) ? o.item : "",
  };
}

const root = (apiBase: string) => apiBase.replace(/\/+$/, "");
const enc = encodeURIComponent;

/** The address of the badge page an iframe loads. Only options that differ from the defaults are put in. */
export function badgeUrl(apiBase: string, code: string, o: EmbedOptions): string {
  const q = [`kind=${o.kind}`, `size=${o.size}`, `accent=${o.accent.slice(1)}`];
  if (o.theme !== "auto") q.push(`theme=${o.theme}`);
  if (o.shape !== "round") q.push(`shape=${o.shape}`);
  if (cleanLabel(o.label)) q.push(`label=${enc(cleanLabel(o.label))}`);
  if (o.lang !== "en") q.push(`lang=${o.lang}`);
  if (o.kind === "link" && o.item) q.push(`item=${enc(o.item)}`);
  return `${root(apiBase)}/public/embed/${enc(code)}/badge?${q.join("&")}`;
}

/** The QR picture of the card address (it counts visits as the source "embed"). */
export function qrImageUrl(apiBase: string, code: string, format: "png" | "svg" = "png", size = 300): string {
  return `${root(apiBase)}/public/embed/${enc(code)}/qr.${format}?size=${size}`;
}

/** The "Save my contact" link: counts a save as the source "embed", then gives the contact file. */
export const saveUrl = (apiBase: string, code: string): string => `${root(apiBase)}/public/embed/${enc(code)}/vcard`;

/** The address of the card page with the embed source. */
export function cardLink(publicUrl: string): string {
  return `${publicUrl}${publicUrl.includes("?") ? "&" : "?"}s=embed`;
}

export const scriptUrl = (apiBase: string): string => `${root(apiBase)}/public/embed.js?v=${EMBED_VERSION}`;

/** (a) The iframe snippet: a sandboxed frame that loads the small public badge page. */
export function iframeSnippet(apiBase: string, card: EmbedCardInfo, o: EmbedOptions): string {
  const [w, h] = DIMENSIONS[o.kind][o.size];
  const title = o.lang === "ar" ? "بطاقة" : "Card";
  return `<iframe src="${esc(badgeUrl(apiBase, card.code, o))}" width="${w}" height="${h}" title="${esc(title + " - " + card.name)}" style="border:0;max-width:100%" sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy" scrolling="no" referrerpolicy="no-referrer"></iframe>`;
}

/** (b) The plain HTML for e-mail clients: links, a table and pictures with inline styles only; no script, no frame. */
export function emailSnippet(apiBase: string, card: EmbedCardInfo, o: EmbedOptions, linkHref = ""): string {
  const [w, h] = DIMENSIONS[o.kind][o.size];
  const dir = o.lang === "ar" ? ' dir="rtl"' : "";
  const font = o.lang === "ar" ? "Tahoma,Arial,sans-serif" : "Arial,Helvetica,sans-serif";
  const radius = o.shape === "round" ? "999px" : "6px";
  const button = (href: string, text: string) =>
    `<a href="${esc(href)}" style="display:inline-block;padding:${Math.round(h / 4)}px ${Math.round(h / 2)}px;background:${o.accent};color:${inkOn(o.accent)};border-radius:${radius};font:bold ${Math.round(h / 3)}px/1.2 ${font};text-decoration:none" target="_blank">${esc(text)}</a>`;
  const label = labelFor(o);
  if (o.kind === "qr") {
    const side = Math.round(w * 0.8);
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${dir}><tr><td align="center" style="font-family:${font};font-size:13px;color:#111111"><a href="${esc(cardLink(card.publicUrl))}" target="_blank"><img src="${esc(qrImageUrl(apiBase, card.code, "png", side * 2))}" width="${side}" height="${side}" alt="${esc(card.name)}" style="display:block;border:0"></a><div style="padding-top:6px"><b>${esc(card.name)}</b><br>${esc(label)}</div></td></tr></table>`;
  }
  if (o.kind === "mini") {
    const img = Math.round(h * 0.7);
    const photo = card.photoUrl ? `<td valign="middle" style="padding-${o.lang === "ar" ? "left" : "right"}:12px"><img src="${esc(card.photoUrl)}" width="${img}" height="${img}" alt="" style="display:block;border:0;border-radius:50%"></td>` : "";
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${dir}><tr>${photo}<td valign="middle" style="font-family:${font};color:#111111"><b style="font-size:15px">${esc(card.name)}</b><br><span style="font-size:12px;color:#5B6270">${esc(card.title)}</span><br><span style="display:inline-block;padding-top:6px">${button(cardLink(card.publicUrl), label)}</span></td></tr></table>`;
  }
  if (o.kind === "link") return `<span${dir}>${button(linkHref || cardLink(card.publicUrl), label)}</span>`;
  return `<span${dir}>${button(saveUrl(apiBase, card.code), label)}</span>`;
}

/** (c) The script tag: a tiny file that puts the badge where the tag is. It loads nothing else. */
export function scriptSnippet(apiBase: string, card: EmbedCardInfo, o: EmbedOptions): string {
  const attrs = [`data-card="${esc(card.code)}"`, `data-kind="${o.kind}"`, `data-size="${o.size}"`, `data-accent="${o.accent.slice(1)}"`];
  if (o.theme !== "auto") attrs.push(`data-theme="${o.theme}"`);
  if (o.shape !== "round") attrs.push(`data-shape="${o.shape}"`);
  if (cleanLabel(o.label)) attrs.push(`data-label="${esc(cleanLabel(o.label))}"`);
  if (o.lang !== "en") attrs.push(`data-lang="${o.lang}"`);
  if (o.kind === "link" && o.item) attrs.push(`data-item="${esc(o.item)}"`);
  return `<script async src="${esc(scriptUrl(apiBase))}" ${attrs.join(" ")}></script>`;
}

/** The card buttons a "link" badge can use: on, with a value, one of the allowed kinds (first of each kind), in the card's order. */
export function linkChoices(items: readonly { kind: string; value: string; on?: boolean }[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    if (it.on === false || !it.value.trim() || !(LINK_KINDS as readonly string[]).includes(it.kind) || out.includes(it.kind)) continue;
    out.push(it.kind);
  }
  return out;
}
