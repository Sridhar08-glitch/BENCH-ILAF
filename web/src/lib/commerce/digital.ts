// Digital products, free downloads and memberships: the kinds, the file and duration checks the owner's form makes before the server
// does, the cart rules (a cart of only digital goods needs no address), the days left of a membership and a safe way to turn the
// links in a members-only post into links. The server checks everything again; nothing here decides what is allowed.
import { tk, type MessageKey } from "@/lib/i18n";

export type ProductKind = "physical" | "digital" | "free_download" | "membership";
export const PRODUCT_KINDS: readonly ProductKind[] = ["physical", "digital", "free_download", "membership"];

export const KIND_NAME: Record<ProductKind, MessageKey> = {
  physical: tk("commerce.dgKindPhysical"),
  digital: tk("commerce.dgKindDigital"),
  free_download: tk("commerce.dgKindFree"),
  membership: tk("commerce.dgKindMembership"),
};

/** An older API answer has no kind: the product is physical. */
export const kindOf = (p: { kind?: ProductKind | null } | null | undefined): ProductKind => (p?.kind && PRODUCT_KINDS.includes(p.kind) ? p.kind : "physical");
export const isFileKind = (k: ProductKind) => k === "digital" || k === "free_download";
export const isDigitalKind = (k: ProductKind) => k !== "physical";

// ---------------------------------------------------------------- the file
export const FILE_EXTENSIONS = ["pdf", "zip", "epub", "mp3", "mp4", "png", "jpg", "jpeg", "docx", "xlsx", "pptx", "txt"] as const;
export const FILE_ACCEPT = FILE_EXTENSIONS.map((e) => `.${e}`).join(",");
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type FileProblem = "empty" | "big" | "type";

/** The reason a file cannot be used (the server checks the content too), or null. */
export function fileProblem(file: { name: string; size: number }): FileProblem | null {
  if (file.size <= 0) return "empty";
  if (file.size > MAX_FILE_BYTES) return "big";
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  return (FILE_EXTENSIONS as readonly string[]).includes(ext) ? null : "type";
}

export const FILE_PROBLEM_KEY: Record<FileProblem, MessageKey> = {
  empty: tk("commerce.dgFileEmpty"),
  big: tk("commerce.dgFileBig"),
  type: tk("commerce.dgFileType"),
};

/** 1536 -> "1.5 KB". Plain digits; the screen shows them next to the file name. */
export function fileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}

// ---------------------------------------------------------------- membership length
export const DURATION_PRESETS = [30, 90, 365] as const;

/** Days typed by the owner: a whole number from 1 to 3650, else null. */
export function cleanDuration(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d{1,4}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 3650 ? n : null;
}

/** Whole days from `now` until `endsAt` (rounded up); 0 once it has passed or the date is unreadable. */
export function daysLeft(endsAt: string | null | undefined, now: number = Date.now()): number {
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (!Number.isFinite(end) || end <= now) return 0;
  return Math.ceil((end - now) / 86_400_000);
}

// ---------------------------------------------------------------- the cart
export interface KindLine { kind?: ProductKind }

/** Nothing in the basket needs delivery: no address, no delivery fee. An empty basket is not digital-only. */
export const cartIsDigitalOnly = (lines: readonly KindLine[]): boolean => lines.length > 0 && lines.every((l) => isDigitalKind(kindOf(l)));
/** A free download and a membership are sent by e-mail, so the e-mail address is needed. */
export const cartNeedsEmail = (lines: readonly KindLine[]): boolean => lines.some((l) => { const k = kindOf(l); return k === "free_download" || k === "membership"; });
export const cartHasPaidDigital = (lines: readonly KindLine[]): boolean => lines.some((l) => { const k = kindOf(l); return k === "digital" || k === "membership"; });

// ---------------------------------------------------------------- a download right
export type GrantState = "ready" | "expired" | "used_up" | "revoked";
export const GRANT_STATE_NAME: Record<GrantState, MessageKey> = {
  ready: tk("commerce.dgStateReady"),
  expired: tk("commerce.dgStateExpired"),
  used_up: tk("commerce.dgStateUsedUp"),
  revoked: tk("commerce.dgStateRevoked"),
};

export type MemberStatus = "active" | "expired" | "revoked";
export const MEMBER_STATUS_NAME: Record<MemberStatus, MessageKey> = {
  active: tk("commerce.mbStatusActive"),
  expired: tk("commerce.mbStatusExpired"),
  revoked: tk("commerce.mbStatusRevoked"),
};

// ---------------------------------------------------------------- members-only text
export type TextPart = { text: string; href?: string };

/** Cut a plain text into pieces; an http or https address becomes a piece with an href. Nothing else is ever a link or markup. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const re = /https?:\/\/[^\s<>"']+/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    let url = m[0];
    const trail = /[.,;:!?)\]]+$/.exec(url);
    if (trail) url = url.slice(0, url.length - trail[0].length);
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ text: url, href: url });
    last = at + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
/** The key the members page keeps a token under in sessionStorage. */
export const memberKey = (code: string) => `bench:member:${code}`;
export const looksLikeToken = (raw: unknown): raw is string => typeof raw === "string" && TOKEN.test(raw);
