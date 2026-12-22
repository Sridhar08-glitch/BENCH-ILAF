// The shapes of the Network feature (Discover, Connect, Chat), as the API contract spells them.
export const INDUSTRIES = [
  "technology", "finance", "healthcare", "real-estate", "retail", "hospitality", "media", "education", "construction", "logistics",
  "energy", "legal", "consulting", "marketing", "government", "nonprofit", "manufacturing", "creative", "sports", "other",
] as const;
export type Industry = (typeof INDUSTRIES)[number];

export type ConnectedState = "none" | "pending_out" | "pending_in" | "connected";
export type DiscoverTab = "trending" | "new" | "all";
export type DiscoverPeriod = "week" | "month";

/** `is_you` is true on your own listed card: you see how you appear to others, and there is no Connect for yourself. */
export interface DiscoverPerson {
  card_id: string;
  slug: string | null;
  public_url: string;
  name: string;
  title: string;
  company: string;
  photo_url: string | null;
  headline: string;
  industry: string;
  city: string;
  country: string;
  tags: string[];
  /** The person proved their e-mail address and chose to show the badge. */
  verified?: boolean;
  trending_rank: number | null;
  connected: ConnectedState;
  listed_at: string;
  is_you?: boolean;
}

export interface DiscoverPage {
  results: DiscoverPerson[];
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
}

export interface DiscoverQuery {
  tab: DiscoverTab;
  period: DiscoverPeriod;
  industry: string;
  city: string;
  country: string;
  q: string;
}

export interface Listing {
  listed: boolean;
  industry: string;
  city: string;
  country: string;
  headline: string;
  tags: string[];
}

export type LockReason = "not_published" | "suspended" | "company_disabled" | "banned";

export interface Person {
  user_id: string;
  name: string;
  title: string;
  company: string;
  photo_url: string | null;
  slug: string | null;
}

export type ConnectionStatus = "accepted" | "pending_in" | "pending_out";
export interface Connection {
  id: string;
  status: string;
  message: string;
  created_at: string;
  responded_at: string | null;
  person: Person;
}

export interface Message {
  id: number | string;
  mine: boolean;
  body: string;
  created_at: string;
  read: boolean;
  deleted: boolean;
}

export interface Conversation {
  id: string;
  connection_id: string;
  person: Person;
  last_message: { body_preview: string; created_at: string; mine: boolean } | null;
  unread_count: number;
  last_message_at: string | null;
}

export interface MessagePage {
  results: Message[];
  has_more: boolean;
}

/** What the screen keeps for one conversation: oldest first, and whether older ones exist. */
export interface Thread {
  items: Message[];
  hasMore: boolean;
}

export type EventType = "message" | "request" | "request_accepted" | "request_declined" | "read" | "typing";
export interface NetworkEvent {
  id: number;
  type: EventType;
  conversation_id?: string;
  connection_id?: string;
  message?: Message;
  person?: Person;
}
export interface EventsAnswer {
  cursor: number;
  events: NetworkEvent[];
  unread_total: number;
  pending_requests: number;
}

export interface Counters { unread_total: number; pending_requests: number }

export interface NetworkSettings {
  network_messages: "connections";
  network_requests: "everyone" | "nobody";
}

export type ReportReason = "spam" | "harassment" | "fake" | "inappropriate" | "other";
export interface ReportBody {
  kind: "message" | "profile";
  message_id?: number | string;
  user_id: string;
  reason: ReportReason;
  note?: string;
}

export interface BlockedPerson { user_id: string; name: string; photo_url: string | null; blocked_at?: string }

// ---------------------------------------------------------------- staff
export interface StaffReportMessage { id: number | string; body: string; from_reported?: boolean; sender?: string; created_at: string }
export interface StaffReport {
  id: string;
  kind: "message" | "profile";
  reason: ReportReason;
  note: string;
  status: "open" | "dismissed" | "actioned";
  created_at: string;
  reporter: { id: string; name: string; email?: string };
  reported: { id: string; name: string; email?: string; banned?: boolean };
  message: StaffReportMessage | null;
  context: StaffReportMessage[];
}
export interface StaffListing {
  card_id: string;
  name: string;
  title: string;
  company: string;
  owner_email: string;
  state: "ok" | "hidden";
  industry: string;
  city: string;
  country: string;
  listed_at: string;
}
export interface StaffStats { listed: number; trending_eligible: number; connections: number; messages_7d: number; open_reports: number; banned: number }

/** The answer to "ask in your own words": what was understood, and the people who fit with the reasons (industry, city, country, keyword). */
export interface AskAnswer {
  parsed: { industry: string; country: string; city: string; keywords: string[] };
  results: (DiscoverPerson & { score: number; reasons: ("industry" | "city" | "country" | "keyword")[]; matched: string[] })[];
}
