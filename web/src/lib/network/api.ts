// The Network API calls. Every call goes through this app's /api/proxy (see lib/designs/api.ts `call`).
import { errorFromResponse } from "@/lib/api";
import { call } from "@/lib/designs/api";
import { discoverParams } from "./filters";
import type {
  AskAnswer, BlockedPerson, TrendingHomeItem, Connection, ConnectionStatus, Conversation, DiscoverPage, DiscoverQuery, EventsAnswer, Listing, Message, MessagePage, NetworkSettings, ReportBody,
} from "./types";

export const PAGE_SIZE = 24;

/** The long-poll: undefined means 204 (a newer long-poll took over). Failures throw an ApiError. */
async function pollEvents(cursor: number, wait: number, signal?: AbortSignal): Promise<EventsAnswer | undefined> {
  const res = await fetch(`/api/proxy/network/events?cursor=${cursor}&wait=${wait}`, { credentials: "same-origin", signal, cache: "no-store" });
  if (res.status === 204) return undefined;
  if (!res.ok) {
    let json: Parameters<typeof errorFromResponse>[1] = null;
    try { json = (await res.json()) as typeof json; } catch { /* not JSON */ }
    throw errorFromResponse(res, json);
  }
  return (await res.json()) as EventsAnswer;
}

export const netApi = {
  /** The few best trending cards for the dashboard home (every signed-in person, no plan feature needed). */
  trendingHome: () => call<{ results: TrendingHomeItem[]; period: string }>("network/trending-home"),
  discover: (q: DiscoverQuery, page: number) => call<DiscoverPage>("discover", { query: discoverParams(q, page, PAGE_SIZE) }),
  listing: (cardId: string) => call<Listing>(`cards/${cardId}/listing`),
  saveListing: (cardId: string, b: Listing) => call<Listing>(`cards/${cardId}/listing`, { method: "PUT", body: b }),
  setCompanyDiscover: (ws: string, on: boolean) => call<{ network_discover: boolean }>(`workspaces/${ws}`, { method: "PATCH", body: { network_discover: on } }),

  /** Ask for a contact in plain words: what we understood, and the listed people who fit. */
  ask: (q: string) => call<AskAnswer>("network/ask", { query: { q } }),
  /** A short first message to a listed person (nothing is sent). */
  introDraft: (card_id: string) => call<{ text: string }>("network/intro-draft", { method: "POST", body: { card_id } }),
  connect: (card_id: string, message?: string) => call<{ id: string; status: string }>("network/connections", { method: "POST", body: message ? { card_id, message } : { card_id } }),
  connections: (status: ConnectionStatus) => call<{ results: Connection[] }>("network/connections", { query: { status } }),
  accept: (id: string) => call<unknown>(`network/connections/${id}/accept`, { method: "POST" }),
  decline: (id: string) => call<unknown>(`network/connections/${id}/decline`, { method: "POST" }),
  cancel: (id: string) => call<unknown>(`network/connections/${id}/cancel`, { method: "POST" }),
  remove: (id: string) => call<unknown>(`network/connections/${id}`, { method: "DELETE" }),

  block: (user_id: string) => call<unknown>("network/blocks", { method: "POST", body: { user_id } }),
  unblock: (user_id: string) => call<unknown>(`network/blocks/${user_id}`, { method: "DELETE" }),
  blocks: () => call<{ results: BlockedPerson[] }>("network/blocks"),
  report: (b: ReportBody) => call<unknown>("network/reports", { method: "POST", body: b }),
  settings: () => call<NetworkSettings>("network/settings"),
  saveSettings: (b: Partial<NetworkSettings>) => call<NetworkSettings>("network/settings", { method: "PATCH", body: b }),

  conversations: () => call<{ results: Conversation[] }>("network/conversations"),
  messages: (id: string, before?: number | string) => call<MessagePage>(`network/conversations/${id}/messages`, { query: { before: before === undefined ? undefined : String(before), limit: "30" } }),
  send: (id: string, body: string) => call<Message>(`network/conversations/${id}/messages`, { method: "POST", body: { body } }),
  read: (id: string, upto_message_id: number | string) => call<unknown>(`network/conversations/${id}/read`, { method: "POST", body: { upto_message_id } }),
  typing: (id: string) => call<unknown>(`network/conversations/${id}/typing`, { method: "POST" }),
  deleteMessage: (id: number | string) => call<unknown>(`network/messages/${id}`, { method: "DELETE" }),

  events: pollEvents,
};
