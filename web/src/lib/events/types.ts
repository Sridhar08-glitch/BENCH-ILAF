// The shapes of the Events API (owner side and public side). See API_CONTRACT.md, "Events, partnership proposals and suggested connections".
export interface OwnerEvent {
  id: string;
  workspace_id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  /** IANA zone the event's times are shown in (default "Asia/Qatar"). */
  timezone: string;
  location: string;
  city: string;
  country: string;
  capacity: number | null;
  spots_left: number | null;
  public: boolean;
  registration_count: number;
  upcoming: boolean;
  created_at: string;
  checked_in_count: number;
  follow_up_sent_at: string | null;
  follow_up_count: number;
  directory_enabled: boolean;
  reminders_enabled: boolean;
  session_count: number;
}

export interface EventsAnswer {
  results: OwnerEvent[];
  limit: number | null;
}

export interface EventInput {
  title: string;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  description: string;
  location: string;
  city: string;
  country: string;
  public: boolean;
  capacity: number | null;
  directory_enabled: boolean;
  reminders_enabled: boolean;
}

export interface Registration {
  id: string;
  event_id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  note: string;
  consented: boolean;
  consented_at: string | null;
  lead_id: string | null;
  created_at: string;
  checkin_code: string;
  checked_in_at: string | null;
  directory_opt_in: boolean;
}

export interface CheckInAnswer {
  registration: Registration;
  already_checked_in?: boolean;
  checked_in_count: number;
}

export interface FollowUpInput {
  subject: string;
  message: string;
  only_checked_in: boolean;
}

export interface PublicEvent {
  id: string;
  workspace_id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  /** IANA zone the event's times are shown in (default "Asia/Qatar"). */
  timezone: string;
  location: string;
  city: string;
  country: string;
  capacity: number | null;
  spots_left: number | null;
  upcoming: boolean;
  host: string;
  directory_enabled: boolean;
}

export interface RegisterInput {
  name: string;
  email: string;
  phone?: string;
  company?: string;
  note?: string;
  consent: boolean;
  card?: string;
  directory_opt_in?: boolean;
  website_url: string;
  opened_at: number;
}

export interface ReportTotals {
  registered: number;
  checked_in: number;
  no_shows: number;
  capacity: number | null;
  capacity_left: number | null;
  leads: number;
  directory_opt_ins: number;
}

export interface ReportNoShow {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  checkin_code: string;
  registered_at: string;
}

/** The organiser numbers of one event (GET .../report). */
export interface EventReport {
  event: OwnerEvent;
  totals: ReportTotals;
  per_day: { date: string; count: number }[];
  by_company: { company: string; registered: number; checked_in: number }[];
  no_shows: ReportNoShow[];
}

/** The public attendee directory: name and company only. */
export interface DirectoryAnswer {
  event: { id: string; title: string };
  count: number;
  results: { name: string; company: string }[];
}

// ---------------------------------------------------------------- agenda
export interface Session {
  id: string;
  event_id: string;
  title: string;
  description: string;
  speaker: string;
  room: string;
  starts_at: string;
  ends_at: string;
  sort_order: number;
}

export interface SessionInput {
  title: string;
  description: string;
  speaker: string;
  room: string;
  starts_at: string;
  ends_at: string;
  sort_order: number;
}

export interface PublicAgenda {
  timezone: string;
  results: Session[];
}

// ---------------------------------------------------------------- live polls and questions
export type PollStatus = "draft" | "open" | "closed";
export type QuestionStatus = "visible" | "hidden" | "answered";

/** A poll as the owner sees it: always with the results. */
export interface OwnerPoll {
  id: string;
  question: string;
  options: string[];
  status: PollStatus;
  counts: number[];
  total: number;
  created_at: string;
}

export interface OwnerQuestion {
  id: string;
  text: string;
  status: QuestionStatus;
  upvotes: number;
  asker: string;
  created_at: string;
}

export interface OwnerLive {
  event: { id: string; title: string; starts_at: string; ends_at: string | null; timezone: string };
  live: boolean;
  registered: number;
  polls: OwnerPoll[];
  questions: OwnerQuestion[];
  limits: { polls: number };
}

export interface PollInput {
  question: string;
  options: string[];
  status?: PollStatus;
}

/** A poll as an attendee sees it: results only after voting (or when closed). */
export interface LivePoll {
  id: string;
  question: string;
  options: string[];
  status: PollStatus;
  counts?: number[];
  total?: number;
  my_vote: number | null;
}

export interface LiveQuestion {
  id: string;
  text: string;
  status: QuestionStatus;
  upvotes: number;
  created_at: string;
  mine: boolean;
  voted: boolean;
}

export interface LiveState {
  event: { id: string; title: string };
  polls: LivePoll[];
  questions: LiveQuestion[];
  limits: { questions_per_person: number };
}
