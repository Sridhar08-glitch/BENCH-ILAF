// The shapes of partnership proposals and suggested connections. See API_CONTRACT.md, "Events, partnership proposals and suggested connections".
import type { DiscoverPerson } from "@/lib/network/types";

export const PROPOSAL_KINDS = ["partnership", "referral", "supplier", "distribution"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export type ProposalStatus = "pending" | "accepted" | "declined" | "withdrawn";
export type ProposalBox = "received" | "sent";

export interface ProposalPerson {
  user_id: string;
  card_id: string | null;
  slug: string | null;
  public_url: string | null;
  name: string;
  title: string;
  company: string;
  photo_url: string | null;
}

export interface Proposal {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  title: string;
  message: string;
  direction: "sent" | "received";
  other: ProposalPerson;
  created_at: string;
  responded_at: string | null;
}

export interface ProposalInput {
  to_user_id: string;
  title: string;
  message?: string;
  kind: ProposalKind;
}

export type SuggestionReason = "same_industry" | "same_city" | "same_country" | "trending";

export interface Suggestion extends DiscoverPerson {
  score: number;
  reasons: SuggestionReason[];
}
