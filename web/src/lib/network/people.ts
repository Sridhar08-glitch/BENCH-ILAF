// Pure helpers that tie a person of Discover to the connections and conversations of the same person.
import type { Connection, ConnectedState, Conversation, DiscoverPage, DiscoverPerson, Person } from "./types";

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** Is this connection's person the one shown in Discover? The card address (slug) decides; name and company are the fallback. */
export function samePerson(p: Pick<Person, "slug" | "name" | "company">, d: Pick<DiscoverPerson, "slug" | "name" | "company">): boolean {
  if (p.slug && d.slug) return norm(p.slug) === norm(d.slug);
  return norm(p.name) === norm(d.name) && norm(p.company) === norm(d.company);
}

export function findConnection(list: Connection[], d: DiscoverPerson): Connection | undefined {
  return list.find((c) => samePerson(c.person, d));
}

export function findConversation(list: Conversation[], d: Pick<DiscoverPerson, "slug" | "name" | "company">): Conversation | undefined {
  return list.find((c) => samePerson(c.person, d));
}

/** The pages of a Discover list with one card's connection state changed (after Connect, Cancel or Accept). */
export function patchConnected<T extends { pages: DiscoverPage[] }>(data: T | undefined, cardId: string, state: ConnectedState): T | undefined {
  if (!data) return data;
  return { ...data, pages: data.pages.map((pg) => ({ ...pg, results: pg.results.map((r) => (r.card_id === cardId ? { ...r, connected: state } : r)) })) };
}

/** Everyone of all loaded pages in one list (a person is never repeated if a page shifted while it loaded). */
export function flattenPages(pages: DiscoverPage[] | undefined): DiscoverPerson[] {
  const seen = new Set<string>();
  const out: DiscoverPerson[] = [];
  for (const pg of pages ?? []) for (const r of pg.results) if (!seen.has(r.card_id)) { seen.add(r.card_id); out.push(r); }
  return out;
}

/** The state after a Connect answer: 200 means the other side had already asked, so it is accepted at once. */
export function stateAfterConnect(status: string): ConnectedState {
  return status === "accepted" ? "connected" : "pending_out";
}

/** Where "Message" and "Respond" lead from a person card. */
export function networkHref(state: ConnectedState): string {
  return state === "pending_in" ? "/app/network?tab=requests" : "/app/network?tab=messages";
}
