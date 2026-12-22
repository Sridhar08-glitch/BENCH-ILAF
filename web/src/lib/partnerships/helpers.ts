// Pure helpers of partnership proposals and suggestions: which words to show and which buttons a proposal has.
import { tk, type MessageKey } from "@/lib/i18n";
import type { Proposal, ProposalKind, ProposalStatus, SuggestionReason } from "./types";

export const STATUS_KEY: Record<ProposalStatus, MessageKey> = {
  pending: tk("network.ptStPending"),
  accepted: tk("network.ptStAccepted"),
  declined: tk("network.ptStDeclined"),
  withdrawn: tk("network.ptStWithdrawn"),
};

export const KIND_KEY: Record<ProposalKind, MessageKey> = {
  partnership: tk("network.ptKPartnership"),
  referral: tk("network.ptKReferral"),
  supplier: tk("network.ptKSupplier"),
  distribution: tk("network.ptKDistribution"),
};

const REASON_KEY: Record<SuggestionReason, MessageKey> = {
  same_industry: tk("network.sgIndustry"),
  same_city: tk("network.sgCity"),
  same_country: tk("network.sgCountry"),
  trending: tk("network.sgTrending"),
};

/** The order the chips are shown in: the strongest reason first. */
const REASON_ORDER: SuggestionReason[] = ["same_industry", "same_city", "same_country", "trending"];

/** The short chip texts of a suggestion, strongest first. Reasons this app does not know are left out; each one shows once. */
export function reasonKeys(reasons: readonly string[] | null | undefined): MessageKey[] {
  const have = new Set(reasons ?? []);
  return REASON_ORDER.filter((r) => have.has(r)).map((r) => REASON_KEY[r]);
}

/** What a person can do with a proposal: the recipient answers a waiting one, the sender takes it back. */
export function proposalActions(p: Pick<Proposal, "direction" | "status">): ("accept" | "decline" | "withdraw")[] {
  if (p.status !== "pending") return [];
  return p.direction === "received" ? ["accept", "decline"] : ["withdraw"];
}

/** Waiting proposals first, then the others, each newest first. */
export function orderProposals(list: Proposal[]): Proposal[] {
  const time = (p: Proposal) => new Date(p.created_at).getTime();
  return [...list].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || time(b) - time(a));
}

export type PartnershipNoticeEvent = "proposal_received" | "proposal_accepted";

export interface InboxNotice {
  id: string | number;
  kind: string;
  data?: Record<string, unknown> | null;
  created_at: string;
  read: boolean;
}

/** The unread in-app notices about partnerships, newest first, with the text key of each. Other kinds and unknown events are left out. */
export function partnershipNotices(results: readonly InboxNotice[] | null | undefined): { id: string | number; created_at: string; key: MessageKey }[] {
  const out: { id: string | number; created_at: string; key: MessageKey }[] = [];
  for (const n of results ?? []) {
    if (n.kind !== "partnership" || n.read) continue;
    const event = n.data?.event;
    if (event === "proposal_received") out.push({ id: n.id, created_at: n.created_at, key: tk("network.ptBellReceived") });
    else if (event === "proposal_accepted") out.push({ id: n.id, created_at: n.created_at, key: tk("network.ptBellAccepted") });
  }
  return out.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}
