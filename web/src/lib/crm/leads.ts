// Pure logic for the contacts screen: status names, filters, the timeline sentences.
import type { MessageKey, TFunction } from "../i18n";
import { tk } from "../i18n";
import type { LeadStatus } from "../types";
import { isolate, isolateLtr } from "./bidi";
import type { LeadActivity, LeadQuery } from "./types";

export const STATUSES: { k: LeadStatus; t: MessageKey; c: string }[] = [
  { k: "new", t: tk("contacts.statusNew"), c: "accent" },
  { k: "contacted", t: tk("contacts.statusContacted"), c: "" },
  { k: "qualified", t: tk("contacts.statusQualified"), c: "ok" },
  { k: "won", t: tk("contacts.statusWon"), c: "ok" },
  { k: "lost", t: tk("contacts.statusLost"), c: "bad" },
];

export const SOURCES: { k: string; t: MessageKey }[] = [
  { k: "exchange", t: tk("contacts.sourceExchange") },
  { k: "meeting_request", t: tk("contacts.sourceMeeting") },
  { k: "scanned_card", t: tk("contacts.sourceScanned") },
  { k: "event", t: tk("contacts.sourceEvent") },
  { k: "bench_profile", t: tk("contacts.sourceProfile") },
];

export const FOLLOW_UPS: { k: NonNullable<LeadFilters["follow_up"]>; t: MessageKey }[] = [
  { k: "overdue", t: tk("contacts.fuOverdue") },
  { k: "today", t: tk("contacts.fuToday") },
  { k: "pending", t: tk("contacts.fuPending") },
  { k: "none", t: tk("contacts.fuNone") },
];

export function statusName(k: string, t: TFunction): string {
  const s = STATUSES.find((x) => x.k === k);
  return s ? t(s.t) : k;
}

export type Tab = "all" | "mine" | "unassigned";

export interface LeadFilters {
  q: string;
  status: string;
  source: string;
  assignee: string;
  card: string;
  from: string;
  to: string;
  category: string;
  follow_up: "" | "pending" | "overdue" | "today" | "none";
}

export const NO_FILTERS: LeadFilters = { q: "", status: "", source: "", assignee: "", card: "", from: "", to: "", category: "", follow_up: "" };

/** How many filters (not counting the search box and the tab) are set. */
export function filterCount(f: LeadFilters): number {
  return (Object.keys(f) as (keyof LeadFilters)[]).filter((k) => k !== "q" && f[k] !== "").length;
}

/** The query for the list. The tab wins over the assignee filter. */
export function leadQuery(f: LeadFilters, tab: Tab, page: number, size: number): LeadQuery {
  const assignee = tab === "mine" ? "me" : tab === "unassigned" ? "none" : f.assignee || undefined;
  return {
    q: f.q.trim() || undefined, status: f.status || undefined, source: f.source || undefined, assignee,
    card_id: f.card || undefined, from: f.from || undefined, to: f.to || undefined,
    category: f.category || undefined, follow_up: f.follow_up || undefined, limit: size, offset: page * size,
  };
}

/** `from` must not be after `to`. Returns the message, or null. */
export function rangeProblem(f: Pick<LeadFilters, "from" | "to">, t: TFunction): string | null {
  return f.from && f.to && f.from > f.to ? t("contacts.rangeProblem") : null;
}

/** One plain sentence for a line of the timeline. */
export function describeActivity(a: LeadActivity, t: TFunction): string {
  const who = isolate(a.actor ?? t("contacts.someone"));
  const d = a.details as Record<string, string | number | null | undefined>;
  const name = (v: string | number | null | undefined) => isolate(String(v ?? ""));
  switch (a.kind) {
    case "created":
      return t("contacts.actCreated");
    case "assigned":
      if (!d.to) return t("contacts.actTookOff", { who, previous: d.previous ? name(d.previous) : t("contacts.itsOwner") });
      return d.previous
        ? t("contacts.actMoved", { who, previous: name(d.previous), to: name(d.to) })
        : t("contacts.actAssigned", { who, to: name(d.to) });
    case "status_changed":
      return t("contacts.actStatus", { who, from: statusName(String(d.old), t), to: statusName(String(d.new), t) });
    case "note_added":
      return t("contacts.actNote", { who });
    case "emailed":
      if (d.reason === "assigned") return t("contacts.actEmailedTo", { to: isolateLtr(String(d.to ?? "")) });
      return d.recipients ? t("contacts.actHolderN", { n: Number(d.recipients) }) : t("contacts.actHolder");
    case "follow_up_set":
      return d.at ? t("contacts.actFollowUp", { who, date: isolate(String(d.at).slice(0, 10)) }) : t("contacts.actFollowUpCleared", { who });
    case "details_changed":
      return t("contacts.actDetails", { who });
    default:
      return a.kind;
  }
}

/** A WhatsApp chat link for a phone number, or null when the number is too short to be one. Digits only, country code included (a leading + or 00 is dropped). */
export function whatsappUrl(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

/** "2026-12-27" from a stored date-time, for a date input; empty when there is none. */
export function dateInputValue(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "";
}

/** Where a follow-up date stands: overdue (earlier than today), today, or later. Compared by day in UTC, the way the server sets a bare date (09:00 UTC). */
export function followUpState(iso: string | null | undefined, now: Date = new Date()): "none" | "overdue" | "today" | "later" {
  if (!iso) return "none";
  const day = iso.slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  return day < today ? "overdue" : day === today ? "today" : "later";
}

/** The sentence after a bulk run, for the toast. */
export function bulkSummary(r: { ok: number; failed: number }, t: TFunction): string {
  if (r.failed === 0) return t("contacts.bulkAllOk", { n: r.ok });
  return t("contacts.bulkSome", { ok: r.ok, failed: r.failed });
}

export type NextActionKind = "whatsapp" | "setFollowUp" | "followToday" | "markWon" | "open";

export interface NextAction {
  kind: NextActionKind;
  label: MessageKey;
  /** The WhatsApp chat to open, when the step is a message. */
  href?: string;
}

/**
 * The one thing to do next with a contact, for the button on its row: reply on WhatsApp to a new contact with a phone number; set a
 * follow-up date when there is none; follow up when the date is today or has passed; mark a qualified contact as won. A won or lost
 * contact, or one with nothing due, just opens.
 */
export function nextAction(lead: { status: LeadStatus; phone?: string | null; follow_up_at?: string | null }, now: Date = new Date()): NextAction {
  if (lead.status === "won" || lead.status === "lost") return { kind: "open", label: tk("contacts.nextOpen") };
  const wa = lead.phone ? whatsappUrl(lead.phone) : null;
  if (lead.status === "new" && wa) return { kind: "whatsapp", label: tk("contacts.nextWhatsapp"), href: wa };
  if (!lead.follow_up_at) return { kind: "setFollowUp", label: tk("contacts.nextSetFollowUp") };
  const state = followUpState(lead.follow_up_at, now);
  if (state === "today" || state === "overdue") return { kind: "followToday", label: tk("contacts.nextFollowToday"), href: wa ?? undefined };
  if (lead.status === "qualified") return { kind: "markWon", label: tk("contacts.nextMarkWon") };
  return { kind: "open", label: tk("contacts.nextOpen") };
}
