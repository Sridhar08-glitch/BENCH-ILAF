// The help assistant: the parts that need no screen. The history of one conversation and how it is kept short, the message that
// carries it to a person, how staff read that message back, and which greeting and first questions suit a person.
import { tk, type MessageKey } from "@/lib/i18n";
import type { PlanKind } from "@/lib/plan";
import type { BotAnswer } from "./types";
import { MAX_CHAT_BODY } from "./validation";

/** The first line of a chat that was handed over by the assistant. Staff screens look for exactly this line. */
export const HANDOFF_MARKER = "Came from the assistant";
export const MAX_HISTORY = 40;
export const HANDOFF_LINES = 12;
export const MAX_ASK = 400;
const LINE_MAX = 220;

export type BotMsg =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "bot"; answer: BotAnswer; vote?: "up" | "down" }
  | { id: string; kind: "sys"; text: string; tone?: "ok" | "bad" };

/** Keep the newest messages only. */
export function trimHistory<T>(list: T[], max = MAX_HISTORY): T[] {
  return list.length > max ? list.slice(list.length - max) : list;
}

/** How many answers in a row (counting back from the newest) found nothing. System lines do not break the row. */
export function unmatchedStreak(history: BotMsg[]): number {
  let n = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const m = history[i];
    if (m.kind !== "bot") continue;
    if (m.answer.matched && !m.answer.handoff) break;
    n += 1;
  }
  return n;
}

/** The person should be offered a human prominently: the server said so, or two answers in a row found nothing. */
export function needsHuman(history: BotMsg[]): boolean {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const m = history[i];
    if (m.kind === "bot") {
      if (m.answer.handoff) return true;
      break;
    }
  }
  return unmatchedStreak(history) >= 2;
}

/** Messages that came from sessionStorage are checked before they are trusted. */
export function parseStored(raw: string | null): BotMsg[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: BotMsg[] = [];
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const m = item as Record<string, unknown>;
      if (typeof m.id !== "string") continue;
      if (m.kind === "user" && typeof m.text === "string") out.push({ id: m.id, kind: "user", text: m.text });
      else if (m.kind === "sys" && typeof m.text === "string") out.push({ id: m.id, kind: "sys", text: m.text, tone: m.tone === "bad" ? "bad" : m.tone === "ok" ? "ok" : undefined });
      else if (m.kind === "bot" && m.answer && typeof m.answer === "object" && typeof (m.answer as BotAnswer).answer === "string") {
        out.push({ id: m.id, kind: "bot", answer: m.answer as BotAnswer, vote: m.vote === "up" || m.vote === "down" ? m.vote : undefined });
      }
    }
    return trimHistory(out);
  } catch {
    return [];
  }
}

export interface HandoffLine { who: "customer" | "assistant"; text: string }

function squash(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, Math.max(1, max - 1)).trimEnd()}…` : flat;
}

/** The conversation as short lines: what the person asked and the title with the first words of each answer. System lines are left out. */
export function transcriptLines(history: BotMsg[]): HandoffLine[] {
  const out: HandoffLine[] = [];
  for (const m of history) {
    if (m.kind === "user") out.push({ who: "customer", text: squash(m.text, LINE_MAX) });
    else if (m.kind === "bot") {
      const head = m.answer.title ? `${m.answer.title}: ` : "";
      out.push({ who: "assistant", text: squash(`${head}${m.answer.answer}`, 160) });
    }
  }
  return out;
}

const WHO: Record<HandoffLine["who"], string> = { customer: "Customer", assistant: "Assistant" };

/**
 * The first message of the live chat: the marker line, then the last lines of the assistant conversation. It never exceeds `max`:
 * lines are dropped from the start, and the person's newest question is always kept (shortened if it must be).
 */
export function buildHandoffMessage(history: BotMsg[], max = MAX_CHAT_BODY): string {
  const lines = transcriptLines(history).slice(-HANDOFF_LINES).map((l) => `${WHO[l.who]}: ${l.text}`);
  const head = HANDOFF_MARKER;
  if (lines.length === 0) return head;
  const lastAsk = (() => {
    for (let i = lines.length - 1; i >= 0; i -= 1) if (lines[i].startsWith(`${WHO.customer}: `)) return i;
    return lines.length - 1;
  })();
  // the newest question is reserved first, then older lines are added newest first until the room is used
  const out = new Map<number, string>();
  let room = max - head.length;
  const ask = lines[lastAsk];
  const askText = ask.length + 1 <= room ? ask : squash(ask, Math.max(0, room - 1));
  if (askText) {
    out.set(lastAsk, askText);
    room -= askText.length + 1;
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (i === lastAsk) continue;
    if (lines[i].length + 1 > room) {
      if (i < lastAsk) break; // older lines: stop at the first one that does not fit
      continue; // answers after the question: skip one that is too long
    }
    out.set(i, lines[i]);
    room -= lines[i].length + 1;
  }
  const kept = [...out.entries()].sort((x, y) => x[0] - y[0]).map(([, v]) => v);
  return [head, ...kept].join("\n").slice(0, max);
}

export interface Handoff { lines: HandoffLine[]; rest: string }

/**
 * Staff side: reads a first message written by `buildHandoffMessage`. Returns null for any other message.
 * The marker may be the first of the first three lines (an e-mail copy can put a name in front of it).
 */
export function parseHandoff(body: string | null | undefined): Handoff | null {
  if (!body) return null;
  const rows = body.replace(/\r/g, "").split("\n");
  const at = rows.slice(0, 3).findIndex((r) => new RegExp(`^(?:[^:\\n]{1,40}:\\s*)?${HANDOFF_MARKER}\\s*$`, "i").test(r.trim()));
  if (at < 0) return null;
  const lines: HandoffLine[] = [];
  const rest: string[] = [];
  for (const row of rows.slice(at + 1)) {
    const m = /^(Customer|Assistant):\s?(.*)$/.exec(row);
    if (m) lines.push({ who: m[1] === "Customer" ? "customer" : "assistant", text: m[2] });
    else if (row.trim()) rest.push(row);
  }
  return { lines, rest: rest.join("\n") };
}

// ---------------------------------------------------------------- greeting and first questions
/** `visitor` is somebody who is not signed in. */
export type BotAudience = PlanKind | "visitor";

export const GREETING_KEYS: Record<BotAudience, MessageKey> = {
  visitor: tk("support.bot.greet.visitor"),
  personal: tk("support.bot.greet.personal"),
  employee: tk("support.bot.greet.employee"),
  company: tk("support.bot.greet.company"),
  enterprise: tk("support.bot.greet.enterprise"),
};

export const CHIP_KEYS = {
  what: tk("support.bot.chip.what"), pricing: tk("support.bot.chip.pricing"), start: tk("support.bot.chip.start"), signin: tk("support.bot.chip.signin"),
  design: tk("support.bot.chip.design"), qr: tk("support.bot.chip.qr"), plan: tk("support.bot.chip.plan"), report: tk("support.bot.chip.report"),
  editCard: tk("support.bot.chip.editCard"), shareCard: tk("support.bot.chip.shareCard"), reset: tk("support.bot.chip.reset"),
  addMember: tk("support.bot.chip.addMember"), brand: tk("support.bot.chip.brand"), rules: tk("support.bot.chip.rules"),
  activity: tk("support.bot.chip.activity"), domain: tk("support.bot.chip.domain"), tour: tk("support.bot.chip.tour"),
} as const;
export type ChipId = keyof typeof CHIP_KEYS;

const CHIPS: Record<BotAudience, [ChipId, ChipId, ChipId, ChipId]> = {
  visitor: ["what", "pricing", "start", "signin"],
  personal: ["design", "qr", "plan", "report"],
  employee: ["editCard", "shareCard", "qr", "reset"],
  company: ["addMember", "plan", "brand", "report"],
  enterprise: ["addMember", "rules", "activity", "domain"],
};

/** The four first questions that suit this person. */
export function quickStarts(who: BotAudience): ChipId[] {
  // A signed-in person also gets "Take the tour" as a fifth chip (it starts their role tour, it is not a question).
  return who === "visitor" ? [...CHIPS[who]] : [...CHIPS[who], "tour"];
}

export interface AssistantProfile {
  /** Who is asking. Without it the person is treated as a visitor. */
  kind?: BotAudience;
  name?: string;
  email?: string;
  /** Owner or admin of a company: may switch the company report. */
  canCompanyReport?: boolean;
}
export const audienceOf = (p?: AssistantProfile): BotAudience => p?.kind ?? "visitor";
/** A first name for the greeting, or "" when there is none. */
export function firstName(p?: AssistantProfile): string {
  const n = (p?.name ?? "").trim().split(/\s+/)[0] ?? "";
  return n.length > 40 ? n.slice(0, 40) : n;
}

// ---------------------------------------------------------------- hand a conversation to the request form
const DRAFT = "support:bot-draft";
export interface BotDraft { subject: string; body: string }
export function saveBotDraft(d: BotDraft): void {
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify(d));
  } catch {
    /* the form simply opens empty */
  }
}
/** Read the draft once; it is removed so a later visit to the form starts empty. */
export function takeBotDraft(): BotDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT);
    if (!raw) return null;
    sessionStorage.removeItem(DRAFT);
    const d = JSON.parse(raw) as Partial<BotDraft>;
    return typeof d.body === "string" ? { subject: typeof d.subject === "string" ? d.subject : "", body: d.body } : null;
  } catch {
    return null;
  }
}
/** The conversation as plain text for a request: everything said so far, one line each. */
export function draftBody(history: BotMsg[], max = 9000): string {
  const text = transcriptLines(history).map((l) => `${WHO[l.who]}: ${l.text}`).join("\n");
  return text.length > max ? text.slice(text.length - max) : text;
}
