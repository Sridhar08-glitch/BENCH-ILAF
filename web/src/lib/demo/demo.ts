// The public "Try a demo card" page: the curated looks, the card a visitor builds in the browser, and the request they may send.
// Pure helpers (no React, no network) so every rule can be tested. Nothing typed here is sent anywhere except the request form
// at the last step; the card itself stays in the browser.
import { tk, type MessageKey } from "@/lib/i18n";
import { belowOfTop, defaultDesign, normalizeDesign } from "@/lib/library";
import { derivePalette, normHex, okHex } from "@/lib/library/company/colour";
import type { CardPageData } from "@/lib/library/types";
import { COMPANY_SIZES } from "@/lib/staff-admin/sizes";
import { isCountryCode } from "@/lib/countries";

/** The Brand page styles the demo may use (the same range the API answers: backend/public/views_demo.py). */
export const DEMO_TOP_MIN = 338;
export const DEMO_TOP_MAX = 447;
export const isDemoTop = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= DEMO_TOP_MIN && n <= DEMO_TOP_MAX;

export type DemoJob = "food" | "beauty" | "fitness" | "property" | "health" | "law" | "consulting" | "coaching" | "tech" | "photo" | "shop" | "events";

export interface DemoLook { top: number; job: DemoJob }

/** About a dozen looks, one for each kind of job or business, each a Brand page style that has its own sample content. */
export const DEMO_LOOKS: readonly DemoLook[] = [
  { top: 349, job: "food" },
  { top: 364, job: "beauty" },
  { top: 371, job: "fitness" },
  { top: 382, job: "property" },
  { top: 404, job: "health" },
  { top: 406, job: "law" },
  { top: 408, job: "consulting" },
  { top: 410, job: "coaching" },
  { top: 416, job: "tech" },
  { top: 417, job: "photo" },
  { top: 360, job: "shop" },
  { top: 437, job: "events" },
];

export const DEMO_TOPS: readonly number[] = DEMO_LOOKS.map((l) => l.top);

export const JOB_LABEL: Record<DemoJob, MessageKey> = {
  food: tk("demo.jobFood"), beauty: tk("demo.jobBeauty"), fitness: tk("demo.jobFitness"), property: tk("demo.jobProperty"),
  health: tk("demo.jobHealth"), law: tk("demo.jobLaw"), consulting: tk("demo.jobConsulting"), coaching: tk("demo.jobCoaching"),
  tech: tk("demo.jobTech"), photo: tk("demo.jobPhoto"), shop: tk("demo.jobShop"), events: tk("demo.jobEvents"),
};

/** The colours offered next to "the look's own colours". */
export const ACCENT_CHOICES = ["#FF6B35", "#3B82F6", "#10B981", "#8B5CF6", "#E11D48", "#111827"] as const;

// ---------------------------------------------------------------- the sample content of a look (GET public/demo-kits)
export interface DemoKit {
  top: number;
  name: string;
  title: string;
  company: string;
  address: string;
  bio: string;
  cover_url: string | null;
  photo_url: string | null;
  links: { kind: string; value: string; label?: string }[];
}

/** What the visitor types into the card. An empty field shows the look's sample text instead. */
export interface DemoTyped { name: string; title: string; company: string; contact: string }
export const EMPTY_TYPED: DemoTyped = { name: "", title: "", company: "", contact: "" };

export const FIELD_MAX = { name: 60, title: 80, company: 80, contact: 60 } as const;

/** Text for the card: no angle brackets or control characters, one space between words, cut to `max`. */
export function cleanLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

/** What a typed contact is: an e-mail address, a phone number, or nothing usable. */
export function contactItem(raw: string): { kind: "Email" | "Mobile"; value: string } | null {
  const v = cleanLine(raw, FIELD_MAX.contact);
  if (!v) return null;
  if (EMAIL.test(v)) return { kind: "Email", value: v };
  const digits = v.replace(/\D/g, "");
  if (/^[+()\d\s.-]+$/.test(v) && digits.length >= 6 && digits.length <= 15) return { kind: "Mobile", value: v };
  return null;
}

/** The look's own words as typed text (used by "Load the sample content"). */
export function sampleOf(kit: DemoKit): DemoTyped {
  const first = kit.links.find((l) => l.kind === "Mobile" || l.kind === "Email");
  return { name: kit.name, title: kit.title, company: kit.company, contact: first?.value ?? "" };
}

/** True when nothing has been typed yet. */
export const isBlank = (t: DemoTyped) => !t.name.trim() && !t.title.trim() && !t.company.trim() && !t.contact.trim();

/** The five card colours made from one accent, or null for the look's own colours. */
export function accentPalette(accent: string | null) {
  if (!accent || !okHex(accent)) return null;
  const hex = normHex(accent);
  return derivePalette(hex, hex, "brand").pal;
}

/** "#RRGGBB" for an accent a visitor picked, or null. */
export function cleanAccent(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toUpperCase() : null;
}

/** The card page of a look with what the visitor typed (an empty field falls back to the look's sample text). */
export function demoCardData(kit: DemoKit, typed: DemoTyped, opts: { accent?: string | null; locale?: "en" | "ar"; publicUrl?: string } = {}): CardPageData {
  const name = cleanLine(typed.name, FIELD_MAX.name) || kit.name;
  const title = cleanLine(typed.title, FIELD_MAX.title) || kit.title;
  const company = cleanLine(typed.company, FIELD_MAX.company) || kit.company;
  const mine = contactItem(typed.contact);
  const base = kit.links.map((l) => ({ kind: l.kind, value: l.value, label: l.label ?? "", on: true }));
  const firstOfKind = mine ? base.findIndex((x) => x.kind === mine.kind) : -1;
  // The visitor's own phone or e-mail goes first and takes the place of the sample one of the same kind.
  const items = mine ? [{ kind: mine.kind, value: mine.value, label: "", on: true }, ...base.filter((_, i) => i !== firstOfKind)] : base;
  const palette = accentPalette(opts.accent ?? null);
  const design = normalizeDesign({ ...defaultDesign(), top: kit.top, below: belowOfTop(kit.top), intro: 0, colour: palette ? 4 : 0, foot: true });
  return {
    name, title, company, address: kit.address, bio: kit.bio,
    photoUrl: kit.photo_url, coverUrl: kit.cover_url,
    items, saveContact: true, design,
    brand: palette ? { companyName: company, logoUrl: null, palette } : null,
    publicUrl: opts.publicUrl ?? "https://example.com/demo", locale: opts.locale ?? "en",
  };
}

// ---------------------------------------------------------------- the request to the sales team (POST /demo/send)
export interface DemoForm { name: string; email: string; company: string; size: string; country: string; message: string; consent: boolean }
export const EMPTY_FORM: DemoForm = { name: "", email: "", company: "", size: "", country: "", message: "", consent: false };

export type DemoFormField = "name" | "email" | "company" | "size" | "country" | "consent";

/** The fields that are wrong, by name (empty when the form can be sent). The server checks the same rules again. */
export function formProblems(f: DemoForm): DemoFormField[] {
  const out: DemoFormField[] = [];
  if (!cleanLine(f.name, 120)) out.push("name");
  if (!EMAIL.test(cleanLine(f.email, 254))) out.push("email");
  if (!cleanLine(f.company, 120)) out.push("company");
  if (f.size && !(COMPANY_SIZES as readonly string[]).includes(f.size)) out.push("size");
  if (!isCountryCode(f.country)) out.push("country");
  if (!f.consent) out.push("consent");
  return out;
}

/** The JSON the page sends: the form, the chosen look and colour. The card the visitor typed is never part of it. */
export function requestBody(f: DemoForm, look: { top: number | null; accent: string | null }, language: string): Record<string, unknown> {
  return {
    name: cleanLine(f.name, 120), email: cleanLine(f.email, 254), company: cleanLine(f.company, 120), size: f.size, country: f.country.trim().toUpperCase(),
    message: cleanLine(f.message, 1000), top: look.top && isDemoTop(look.top) ? look.top : null, accent: look.accent ?? "", consent: f.consent === true, language,
  };
}

// ---------------------------------------------------------------- "Create this card for free"
export const CARRY_KEY = "bench.demo.carry";
const CARRY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface DemoCarry { top: number; name: string; accent: string | null; at: number }

/** What goes with the visitor to the sign-up page: the look and the name only (never a phone number or e-mail address). */
export function carryOf(top: number, typed: DemoTyped, accent: string | null, now = Date.now()): DemoCarry {
  return { top, name: cleanLine(typed.name, FIELD_MAX.name), accent: cleanAccent(accent), at: now };
}

/** The sign-up address for a chosen look. */
export const registerHref = (top: number | null): string => (top && isDemoTop(top) ? `/register?demo=${top}` : "/register");

/** Reads what the demo page left in the browser (nothing when it is missing, old or broken). */
export function readCarry(raw: string | null | undefined, now = Date.now()): DemoCarry | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<DemoCarry>;
    if (!isDemoTop(v.top) || typeof v.at !== "number" || now - v.at > CARRY_MAX_AGE_MS || v.at > now + 60_000) return null;
    return { top: v.top, name: cleanLine(v.name, FIELD_MAX.name), accent: cleanAccent(v.accent), at: v.at };
  } catch {
    return null;
  }
}

export function saveCarry(c: DemoCarry): void {
  try { sessionStorage.setItem(CARRY_KEY, JSON.stringify(c)); } catch { /* a private window: the address still carries the look */ }
}

export function loadCarry(): DemoCarry | null {
  try { return readCarry(sessionStorage.getItem(CARRY_KEY)); } catch { return null; }
}
