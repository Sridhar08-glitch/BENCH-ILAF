// The Events calls. The owner's calls go through this app's /api/proxy; the visitor's calls go straight to the public API
// (no cookies) like the contact form. The public page is fetched on the server (fetchPublicEvent).
import { ApiError, errorFromResponse } from "@/lib/api";
import { API_PUBLIC_URL, API_SERVER_URL } from "@/lib/config";
import { call } from "@/lib/designs/api";
import { runtimeT } from "@/lib/i18n";
import { publicCardCacheInit } from "@/lib/public-api";
import type { CheckInAnswer, DirectoryAnswer, EventReport, EventInput, FollowUpInput, EventsAnswer, LivePoll, LiveQuestion, LiveState, OwnerEvent, OwnerLive, OwnerPoll, OwnerQuestion, PollInput, PublicAgenda, PublicEvent, QuestionStatus, RegisterInput, Registration, Session, SessionInput } from "./types";

const W = (ws: string) => `workspaces/${ws}/events`;

export const eventsApi = {
  list: (ws: string, when: "all" | "upcoming" | "past" = "all") => call<EventsAnswer>(W(ws), { query: { when } }),
  get: (ws: string, id: string) => call<OwnerEvent>(`${W(ws)}/${id}`),
  create: (ws: string, body: EventInput) => call<OwnerEvent>(W(ws), { method: "POST", body }),
  update: (ws: string, id: string, body: Partial<EventInput>) => call<OwnerEvent>(`${W(ws)}/${id}`, { method: "PATCH", body }),
  remove: (ws: string, id: string) => call<void>(`${W(ws)}/${id}`, { method: "DELETE" }),
  registrations: (ws: string, id: string) => call<{ event: OwnerEvent; results: Registration[] }>(`${W(ws)}/${id}/registrations`),
  checkIn: (ws: string, id: string, code: string) => call<CheckInAnswer>(`${W(ws)}/${id}/check-in`, { method: "POST", body: { code } }),
  undoCheckIn: (ws: string, id: string, code: string) => call<CheckInAnswer>(`${W(ws)}/${id}/check-in`, { method: "PATCH", body: { code } }),
  followUp: (ws: string, id: string, body: FollowUpInput) => call<{ queued: number; event: OwnerEvent }>(`${W(ws)}/${id}/follow-up`, { method: "POST", body }),
  report: (ws: string, id: string) => call<EventReport>(`${W(ws)}/${id}/report`),
  sessions: (ws: string, id: string) => call<{ results: Session[]; limit: number }>(`${W(ws)}/${id}/sessions`),
  addSession: (ws: string, id: string, body: SessionInput) => call<Session>(`${W(ws)}/${id}/sessions`, { method: "POST", body }),
  updateSession: (ws: string, id: string, sid: string, body: Partial<SessionInput>) => call<Session>(`${W(ws)}/${id}/sessions/${sid}`, { method: "PATCH", body }),
  removeSession: (ws: string, id: string, sid: string) => call<void>(`${W(ws)}/${id}/sessions/${sid}`, { method: "DELETE" }),
  live: (ws: string, id: string) => call<OwnerLive>(`${W(ws)}/${id}/live`),
  addPoll: (ws: string, id: string, body: PollInput) => call<OwnerPoll>(`${W(ws)}/${id}/polls`, { method: "POST", body }),
  updatePoll: (ws: string, id: string, pid: string, body: Partial<PollInput>) => call<OwnerPoll>(`${W(ws)}/${id}/polls/${pid}`, { method: "PATCH", body }),
  removePoll: (ws: string, id: string, pid: string) => call<void>(`${W(ws)}/${id}/polls/${pid}`, { method: "DELETE" }),
  setQuestion: (ws: string, id: string, qid: string, status: QuestionStatus) => call<OwnerQuestion>(`${W(ws)}/${id}/questions/${qid}`, { method: "PATCH", body: { status } }),
  removeQuestion: (ws: string, id: string, qid: string) => call<void>(`${W(ws)}/${id}/questions/${qid}`, { method: "DELETE" }),
  /** Downloads the CSV of the sign-ups through the browser. */
  downloadCsv: (ws: string, id: string) => download(`/api/proxy/${W(ws)}/${id}/registrations/export`, "event-signups.csv"),
  /** Downloads the organiser pack (sign-ups, check-in and the team's leads) as one CSV. */
  downloadPack: (ws: string, id: string) => download(`/api/proxy/${W(ws)}/${id}/report/export`, "event-pack.csv"),
};

async function download(url: string, fallbackName: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  if (!res.ok) {
    let json: Parameters<typeof errorFromResponse>[1] = null;
    try { json = (await res.json()) as typeof json; } catch { /* not JSON */ }
    throw errorFromResponse(res, json);
  }
  const blob = await res.blob();
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get("content-disposition") ?? "")?.[1];
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name ? decodeURIComponent(name) : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** One public event for the server-rendered page; null when it is private, unknown or over (404). */
export async function fetchPublicEvent(id: string): Promise<PublicEvent | null> {
  const res = await fetch(`${API_SERVER_URL}/public/events/${encodeURIComponent(id)}`, publicCardCacheInit());
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Event request failed with ${res.status}`);
  return (await res.json()) as PublicEvent;
}

export interface Registered {
  id: string;
  registered: boolean;
  event_id: string;
  /** True when the same e-mail had signed up before (the API answers 200 instead of 201). */
  already: boolean;
  /** The code for the door; only sent for a new sign-up. */
  checkin_code: string;
}

/** Sign up for an event from the visitor's browser. */
export async function registerForEvent(id: string, body: RegisterInput): Promise<Registered> {
  let res: Response;
  try {
    res = await fetch(`${API_PUBLIC_URL}/public/events/${encodeURIComponent(id)}/register`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit",
    });
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  let json: unknown = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw errorFromResponse(res, json as Parameters<typeof errorFromResponse>[1]);
  const ok = (json ?? {}) as { id?: string; registered?: boolean; event_id?: string; checkin_code?: string };
  return { id: ok.id ?? "", registered: ok.registered !== false, event_id: ok.event_id ?? id, already: res.status === 200, checkin_code: ok.checkin_code ?? "" };
}

/** True when the API said the event is full (400 on the field "event"). */
export function isFullError(e: unknown): boolean {
  return e instanceof ApiError && e.status === 400 && Array.isArray(e.fields.event) && e.fields.event.length > 0;
}

/** The next public events of a card for the public page (server side, same cache rules as the card). Never throws: a failure is no events. */
export async function fetchUpcomingEvents(key: string, max = 3): Promise<PublicEvent[]> {
  try {
    const res = await fetch(`${API_SERVER_URL}/public/cards/${encodeURIComponent(key)}/upcoming-events`, publicCardCacheInit());
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: PublicEvent[] };
    return Array.isArray(json.results) ? json.results.slice(0, max) : [];
  } catch {
    return [];
  }
}

/** The attendee directory of an event, for someone who holds a check-in code (POST so the code is never in an address). */
export async function fetchDirectory(id: string, code: string): Promise<DirectoryAnswer> {
  let res: Response;
  try {
    res = await fetch(`${API_PUBLIC_URL}/public/events/${encodeURIComponent(id)}/people`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), credentials: "omit",
    });
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  let json: unknown = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw errorFromResponse(res, json as Parameters<typeof errorFromResponse>[1]);
  return json as DirectoryAnswer;
}

/** The agenda of a public event for the server-rendered page. Never throws: a failure is an empty agenda. */
export async function fetchPublicAgenda(id: string): Promise<PublicAgenda | null> {
  try {
    const res = await fetch(`${API_SERVER_URL}/public/events/${encodeURIComponent(id)}/agenda`, publicCardCacheInit());
    if (!res.ok) return null;
    return (await res.json()) as PublicAgenda;
  } catch {
    return null;
  }
}

/** The address of the calendar file (.ics) of an event with its sessions. */
export function calendarUrl(id: string): string {
  return `${API_PUBLIC_URL}/public/events/${encodeURIComponent(id)}/calendar.ics`;
}

// ---------------------------------------------------------------- live page (attendees; the check-in code is sent in the body, never in an address)
async function livePost<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_PUBLIC_URL}/public/events/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit", cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "network_error", runtimeT("err.offline"));
  }
  let json: unknown = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw errorFromResponse(res, json as Parameters<typeof errorFromResponse>[1]);
  return json as T;
}

export const liveApi = {
  state: (id: string, code: string) => livePost<LiveState>(`${encodeURIComponent(id)}/live`, { code }),
  vote: (id: string, code: string, poll: string, option: number) => livePost<LivePoll>(`${encodeURIComponent(id)}/live/polls/${poll}/vote`, { code, option }),
  ask: (id: string, code: string, text: string, website_url: string, opened_at: number) =>
    livePost<LiveQuestion>(`${encodeURIComponent(id)}/live/questions`, { code, text, website_url, opened_at }),
  upvote: (id: string, code: string, question: string) => livePost<LiveQuestion>(`${encodeURIComponent(id)}/live/questions/${question}/upvote`, { code }),
};
