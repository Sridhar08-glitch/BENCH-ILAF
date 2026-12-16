// The live part of Network: a long-poll loop and the pure helpers that apply what it brings to the screens' data.
// The loop (runEventLoop) knows nothing of React; hooks.ts wires it to the query cache. Pure helpers are unit-tested.
import type { Conversation, Counters, EventsAnswer, Message, NetworkEvent, Thread } from "./types";

export const WAIT_SECONDS = 20;
export const BACKOFF_MAX_MS = 30_000;
/** A typing notice is short-lived: it fades this long after the last one. */
export const TYPING_TTL_MS = 6000;
/** The loop remembers this many event ids to drop an event that arrives twice (a retry, a second tab). */
const SEEN_MAX = 500;

export const NETWORK_KEYS = {
  all: ["network"] as const,
  counters: ["network", "counters"] as const,
  conversations: ["network", "conversations"] as const,
  thread: (id: string) => ["network", "thread", id] as const,
  connections: (status: string) => ["network", "connections", status] as const,
  discover: ["network", "discover"] as const,
};

/** 1, 2, 4, ... seconds after errors in a row, never more than 30 seconds. No failures: no wait. */
export function backoffMs(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(BACKOFF_MAX_MS, 1000 * 2 ** (failures - 1));
}

/** The cursor to ask with next: it never goes backwards, whatever order answers arrive in. */
export function nextCursor(current: number, answer: Pick<EventsAnswer, "cursor" | "events">): number {
  let max = Math.max(current, Number.isFinite(answer.cursor) ? answer.cursor : 0);
  for (const e of answer.events) if (e.id > max) max = e.id;
  return max;
}

/** The events not seen before, in order of id. `seen` is updated (and kept small). */
export function freshEvents(events: NetworkEvent[], seen: Set<number>): NetworkEvent[] {
  const out: NetworkEvent[] = [];
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  while (seen.size > SEEN_MAX) {
    const first = seen.values().next().value;
    if (first === undefined) break;
    seen.delete(first);
  }
  return out;
}

const time = (m: Message) => {
  const t = Date.parse(m.created_at);
  return Number.isFinite(t) ? t : 0;
};

/** Add messages to a thread (oldest first). A message already there is replaced by the newer copy (read ticks, removal). */
export function mergeMessages(items: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return items;
  const map = new Map<string, Message>();
  items.forEach((m) => map.set(String(m.id), m));
  let changed = false;
  for (const m of incoming) {
    const old = map.get(String(m.id));
    if (!old || old.read !== m.read || old.deleted !== m.deleted || old.body !== m.body) changed = true;
    map.set(String(m.id), m);
  }
  if (!changed) return items;
  return [...map.values()].map((m, i) => ({ m, i })).sort((a, b) => time(a.m) - time(b.m) || a.i - b.i).map((x) => x.m);
}

/** A page from the server comes newest first; older pages go in front of the thread. */
export function addPage(thread: Thread | undefined, page: { results: Message[]; has_more: boolean }, older: boolean): Thread {
  const items = mergeMessages(thread?.items ?? [], page.results);
  return { items, hasMore: older || !thread ? page.has_more : thread.hasMore };
}

/** The other person read my messages (up to a message when the event says which): tick them. */
export function markMineRead(items: Message[], upto?: number | string): Message[] {
  const limit = upto === undefined ? Infinity : Number(upto);
  let changed = false;
  const out = items.map((m) => {
    if (!m.mine || m.read) return m;
    if (Number.isFinite(limit) && Number.isFinite(Number(m.id)) && Number(m.id) > limit) return m;
    changed = true;
    return { ...m, read: true };
  });
  return changed ? out : items;
}

const preview = (body: string) => (body.length > 120 ? `${body.slice(0, 117)}...` : body);

/**
 * The conversation list after a new message: the row moves to the top with the new last message; a message from the other
 * person adds one unread unless that conversation is the one on screen. Returns null when the conversation is not in the list
 * (the caller then reloads the list).
 */
export function bumpConversation(list: Conversation[], conversationId: string, m: Message, openId: string | null): Conversation[] | null {
  const row = list.find((c) => c.id === conversationId);
  if (!row) return null;
  const next: Conversation = {
    ...row,
    last_message: { body_preview: m.deleted ? "" : preview(m.body), created_at: m.created_at, mine: m.mine },
    last_message_at: m.created_at,
    unread_count: m.mine || openId === conversationId ? row.unread_count : row.unread_count + 1,
  };
  return [next, ...list.filter((c) => c.id !== conversationId)];
}

/** Open a conversation: its unread dot goes away at once. */
export function clearUnread(list: Conversation[], conversationId: string): Conversation[] {
  return list.some((c) => c.id === conversationId && c.unread_count > 0) ? list.map((c) => (c.id === conversationId ? { ...c, unread_count: 0 } : c)) : list;
}

export function toCounters(a: Pick<EventsAnswer, "unread_total" | "pending_requests">): Counters {
  return { unread_total: Math.max(0, a.unread_total | 0), pending_requests: Math.max(0, a.pending_requests | 0) };
}

/** The number the sidebar shows: unread messages plus requests waiting for an answer. */
export function badgeCount(c: Counters | undefined): number {
  return c ? c.unread_total + c.pending_requests : 0;
}

// ---------------------------------------------------------------- typing notices (kept outside React: they fade by themselves)
type Listener = () => void;
const typing = new Map<string, number>();
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());
export const typingStore = {
  note(conversationId: string, now = Date.now()) {
    typing.set(conversationId, now + TYPING_TTL_MS);
    emit();
    setTimeout(emit, TYPING_TTL_MS + 50);
  },
  clear(conversationId: string) {
    if (typing.delete(conversationId)) emit();
  },
  is(conversationId: string | null, now = Date.now()): boolean {
    if (!conversationId) return false;
    const until = typing.get(conversationId);
    return !!until && until > now;
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

// ---------------------------------------------------------------- the loop
export interface LoopDeps {
  /** One long-poll. Resolves undefined for a 204. Throws an error with a `status` when the server refused. */
  poll: (cursor: number, wait: number, signal: AbortSignal) => Promise<EventsAnswer | undefined>;
  /** Called with the answer. `initial` is the first one after the loop started: its events are not replayed, the screens reload instead. */
  onAnswer: (answer: EventsAnswer, events: NetworkEvent[], initial: boolean) => void;
  visible: () => boolean;
  /** Resolves when the tab becomes visible again (or at once when it is). */
  whenVisible: (signal: AbortSignal) => Promise<void>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** The tab came back after being hidden. */
  onResume?: () => void;
  onStop?: (why: "signed-out" | "unavailable" | "aborted") => void;
}

/** Runs until aborted or until the server says 401 / 404. Never runs two polls at once: it awaits each. */
export async function runEventLoop(deps: LoopDeps, signal: AbortSignal): Promise<void> {
  let cursor: number | null = null;
  let failures = 0;
  const seen = new Set<number>();
  let wasHidden = false;
  while (!signal.aborted) {
    if (!deps.visible()) {
      wasHidden = true;
      await deps.whenVisible(signal);
      continue;
    }
    // Coming back to a tab that was hidden: the screens take a fresh look at their data.
    if (wasHidden) {
      wasHidden = false;
      deps.onResume?.();
    }
    try {
      const initial = cursor === null;
      const answer = await deps.poll(cursor ?? 0, initial ? 0 : WAIT_SECONDS, signal);
      if (signal.aborted) break;
      if (answer === undefined) {
        // A newer long-poll (another tab) replaced this one: wait a little, then take part again.
        await deps.sleep(2000 + Math.floor(Math.random() * 1500), signal);
        continue;
      }
      failures = 0;
      const events = initial ? [] : freshEvents(answer.events, seen);
      if (initial) answer.events.forEach((e) => seen.add(e.id));
      cursor = nextCursor(cursor ?? 0, answer);
      deps.onAnswer(answer, events, initial);
    } catch (e) {
      if (signal.aborted) break;
      const status = (e as { status?: number } | null)?.status;
      if (status === 401) return deps.onStop?.("signed-out");
      if (status === 404) return deps.onStop?.("unavailable");
      failures += 1;
      await deps.sleep(backoffMs(failures), signal);
    }
  }
  deps.onStop?.("aborted");
}
