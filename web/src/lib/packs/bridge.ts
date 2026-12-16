// The bridge between a card page and a company design (a sandboxed iframe). Pure functions only: the data the design is
// given (built from the card's real buttons, with the same links the normal card page uses) and the checks of what the
// design may ask back. The design never gets tokens, cookies or any link the card does not have.
import { MEETING_FORM_HREF } from "@/lib/card/meeting";
import { hrefFor, isSafeHref } from "@/lib/card/href";
import { KIND_LABELS } from "@/lib/card/label-keys";
import type { TFunction } from "@/lib/i18n";
import { dirOf, type Locale } from "@/lib/i18n/config";
import type { PackColors } from "@/lib/types";

export const MAX_CONTACTS = 10;
export const BRIDGE_VERSION = 1;

/** The ids of the two actions that are not a contact. */
export const CTA_ID = "cta";
export const SAVE_ID = "save";

export type ContactKind =
  | "call" | "whatsapp" | "email" | "website" | "maps" | "linkedin" | "instagram" | "x" | "facebook" | "youtube" | "tiktok" | "telegram" | "other";

export interface BenchContact {
  id: string;
  kind: ContactKind;
  label: string;
  value: string;
  href: string;
}

export interface BenchCardData {
  v: 1;
  locale: "en" | "ar";
  dir: "ltr" | "rtl";
  name: string;
  nameAr: string;
  title: string;
  company: string;
  photoUrl: string;
  logoUrl: string;
  colors: PackColors;
  contacts: BenchContact[];
  primaryCta: { label: string; href: string } | null;
  save: { label: string; href: string };
  brand: PackColors;
}

/** What the card gives the bridge (the owner's draft in the editor, the public payload on the card page). */
export interface BenchSource {
  name: string;
  nameAr?: string;
  title: string;
  company: string;
  photoUrl: string | null;
  items: { id?: string; kind: string; value: string; label?: string; on?: boolean }[];
}

export interface BenchLinks {
  /** The address of this site (https://host), to make web paths absolute. */
  origin: string;
  /** The contact file of the card. */
  vcardUrl: string;
  saveLabel: string;
  /** The default words of a button without a label of its own, in the card's language. */
  labelOf: (kind: string) => string;
  logoUrl: string | null;
  colors: PackColors;
}

/** What the page remembers about each action, to count it and to check the design asks for a real one. */
export interface BenchAction {
  href: string;
  /** The button kind as the card knows it ("Mobile"), counted as the click; "save" for the contact file. */
  kind: string;
}
export type BenchActions = Record<string, BenchAction>;

const KIND_MAP: Record<string, ContactKind> = {
  Mobile: "call", Landline: "call", WhatsApp: "whatsapp", WhatsAppChannel: "whatsapp", Email: "email", Website: "website",
  Location: "maps", AppleMaps: "maps", LinkedIn: "linkedin", Instagram: "instagram", X: "x", Facebook: "facebook",
  YouTube: "youtube", TikTok: "tiktok", Telegram: "telegram",
};

/** The design's kind of a card button (anything it has no icon for is "other"). */
export function contactKind(kind: string): ContactKind {
  return KIND_MAP[kind] ?? "other";
}

/** The default words of a button kind, in the card's language. */
export function defaultLabel(kind: string, t: TFunction): string {
  const key = KIND_LABELS[kind];
  return key ? t(key) : kind;
}

const HEX = /^#[0-9a-f]{3,8}$/i;
const safeColour = (v: unknown, fallback: string): string => (typeof v === "string" && HEX.test(v.trim()) ? v.trim() : fallback);

/** The colours, each a plain hex value (the design puts them into CSS, so nothing else gets through). */
export function cleanColors(c: Partial<PackColors> | null | undefined): PackColors {
  return {
    primary: safeColour(c?.primary, "#1f2937"),
    secondary: safeColour(c?.secondary, "#f3f4f6"),
    accent: safeColour(c?.accent, "#c8102e"),
    ink: safeColour(c?.ink, "#111827"),
  };
}

/** An absolute web address, or "" (only http and https, or a path of this site). */
export function absoluteUrl(url: string | null | undefined, origin: string): string {
  const v = (url ?? "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith("/") && !v.startsWith("//")) return `${origin.replace(/\/+$/, "")}${v}`;
  return "";
}

const allowed = (href: string | null): href is string => !!href && (isSafeHref(href) || href === MEETING_FORM_HREF);

/** The design's data and the list of real actions behind it. */
export function buildBench(card: BenchSource, locale: Locale, links: BenchLinks): { data: BenchCardData; actions: BenchActions } {
  const contacts: BenchContact[] = [];
  const actions: BenchActions = {};
  type Main = { label: string; href: string; kind: string };
  let cta = null as Main | null;
  let site = null as Main | null;
  card.items.forEach((it, index) => {
    if (it.on === false) return;
    const value = String(it.value ?? "").trim();
    const href = hrefFor(String(it.kind), value);
    if (!value || !allowed(href)) return;
    const label = (it.label ?? "").trim() || links.labelOf(String(it.kind));
    // The first booking button, else the first website, is the main button.
    if (!cta && (it.kind === "Meeting" || it.kind === "Calendly")) cta = { label, href, kind: String(it.kind) };
    if (!site && it.kind === "Website") site = { label, href, kind: String(it.kind) };
    if (contacts.length >= MAX_CONTACTS) return;
    const id = `c${index}`;
    contacts.push({ id, kind: contactKind(String(it.kind)), label, value, href });
    actions[id] = { href, kind: String(it.kind) };
  });
  const main = cta ?? site;
  if (main) actions[CTA_ID] = { href: main.href, kind: main.kind };
  const save = absoluteUrl(links.vcardUrl, links.origin);
  if (save) actions[SAVE_ID] = { href: save, kind: "save" };
  const colors = cleanColors(links.colors);
  const data: BenchCardData = {
    v: BRIDGE_VERSION,
    locale,
    dir: dirOf(locale),
    name: card.name ?? "",
    nameAr: card.nameAr ?? "",
    title: card.title ?? "",
    company: card.company ?? "",
    photoUrl: absoluteUrl(card.photoUrl, links.origin),
    logoUrl: absoluteUrl(links.logoUrl, links.origin),
    colors,
    contacts,
    primaryCta: main ? { label: main.label, href: main.href } : null,
    save: { label: links.saveLabel, href: save },
    brand: colors,
  };
  return { data, actions };
}

/** Just the data (for a design that only shows). */
export function buildCardData(card: BenchSource, locale: Locale, links: BenchLinks): BenchCardData {
  return buildBench(card, locale, links).data;
}

// ---------------------------------------------------------------- what the design may say back

export type ChildMessage = { type: "ready" } | { type: "open"; id: string } | { type: "save" } | { type: "size"; height: number } | { type: "escape" };

/** The tallest frame a design may ask for. */
export const MAX_PACK_HEIGHT = 1600;

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** A message from the design, or null when it is not one of the five the design may send. */
export function parseChildMessage(raw: unknown): ChildMessage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  if (m.type === "bench:ready") return { type: "ready" };
  if (m.type === "bench:save") return { type: "save" };
  if (m.type === "bench:escape") return { type: "escape" };
  if (m.type === "bench:size" && typeof m.height === "number" && Number.isFinite(m.height) && m.height > 0) return { type: "size", height: Math.min(MAX_PACK_HEIGHT, Math.round(m.height)) };
  if (m.type === "bench:open" && typeof m.id === "string" && ID.test(m.id)) return { type: "open", id: m.id };
  return null;
}

/** The action a message asks for, only when the page itself gave it to the design. The design cannot name a link of its own. */
export function resolveAction(actions: BenchActions, msg: ChildMessage): BenchAction | null {
  if (msg.type === "ready" || msg.type === "size" || msg.type === "escape") return null;
  const id = msg.type === "save" ? SAVE_ID : msg.id;
  if (!Object.prototype.hasOwnProperty.call(actions, id)) return null;
  const a = actions[id];
  return allowed(a.href) || (id === SAVE_ID && /^https?:/i.test(a.href)) ? a : null;
}

// ---------------------------------------------------------------- which design file may be framed

const PACK_URL = /^\/company-packs\/[a-z0-9-]{1,60}\/[a-z0-9_-]{1,60}\.html$/;

/** True for a design file of this site (/company-packs/<slug>/<key>.html): nothing else is ever put in the frame. */
export function isPackUrl(url: unknown): url is string {
  return typeof url === "string" && PACK_URL.test(url);
}

/** The iframe's sandbox: scripts and links may work, but the page is an opaque origin (no same-origin: no cookies or storage). */
export const PACK_SANDBOX = "allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-top-navigation-by-user-activation";

/** What the card page does with the pack of a card: draw the design, or the normal card. */
export function packToDraw(pack: { url: string; logo_url?: string } | null | undefined): "pack" | "normal" {
  return pack && isPackUrl(pack.url) ? "pack" : "normal";
}
