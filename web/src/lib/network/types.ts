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

/** One card of the "Trending now" row on the dashboard home. */
export interface TrendingHomeItem {
  rank: number;
  card_id: string;
  slug: string;
  public_url: string;
  name: string;
  title: string;
  company: string;
  photo_url: string | null;
  city: string;
  industry: string;
  verified: boolean;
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
/** One message of a report, as the server kept it at the time of the report. */
export interface StaffReportMessage { id: number | string; sender_id: string; sender_name: string; body: string; deleted: boolean; created_at: string; reported?: boolean }
export interface StaffPerson { id: string; name: string; email?: string }
export interface StaffReport {
  id: number | string;
  kind: "message" | "profile";
  reason: ReportReason;
  note: string;
  status: "open" | "dismissed" | "actioned";
  created_at: string;
  reporter: StaffPerson | null;
  target: StaffPerson | null;
  target_banned: boolean;
  card: { id: string; name: string; slug: string } | null;
  messages: StaffReportMessage[];
  handled_by: StaffPerson | null;
  handled_at: string | null;
  handled_action: string | null;
  handled_note: string | null;
}
export interface StaffListing {
  card_id: string;
  slug: string;
  name: string;
  title: string;
  company: string;
  owner: StaffPerson | null;
  owner_banned: boolean;
  listed: boolean;
  state: "ok" | "hidden";
  industry: string;
  city: string;
  country: string;
  headline: string;
  tags: string[];
  listed_at: string | null;
  hidden_note: string | null;
  hidden_at: string | null;
}
/** The numbers of the staff Network page, as the server sends them (grouped counts, not flat numbers). */
export interface StaffStats {
  listings: { listed: number; hidden: number };
  connections: { accepted: number; pending: number; new_week: number };
  messages_week: number;
  open_reports: number;
  banned_users: number;
  blocks: number;
  events_kept: number;
}

/** The answer to "ask in your own words": what was understood, and the people who fit with the reasons (industry, city, country, keyword). */
export interface AskAnswer {
  parsed: { industry: string; country: string; city: string; keywords: string[] };
  results: (DiscoverPerson & { score: number; reasons: ("industry" | "city" | "country" | "keyword")[]; matched: string[] })[];
}
