"use client";

// Network data hooks (react-query) and the live loop that keeps them fresh. One loop per tab at most; across tabs one tab leads.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useFlags } from "@/lib/flags";
import { netApi } from "./api";
import {
  NETWORK_KEYS, addPage, bumpConversation, markMineRead, mergeMessages, runEventLoop, toCounters, typingStore, type LoopDeps,
} from "./events";
import type { ConnectionStatus, Conversation, Counters, DiscoverQuery, EventsAnswer, Thread, NetworkEvent } from "./types";

const EMPTY_COUNTERS: Counters = { unread_total: 0, pending_requests: 0 };

/** The conversation on screen (its new messages arrive already read). Set by the chat pane. */
let openConversationId: string | null = null;
export const setOpenConversation = (id: string | null) => { openConversationId = id; };

/** True when the product team switched Network on for this workspace. Everything of the feature hides while it is off. */
export function useNetworkOn(workspaceId?: string): boolean {
  return useFlags(workspaceId).network === true;
}

export function useCounters(): Counters {
  return useQuery({ queryKey: NETWORK_KEYS.counters, queryFn: () => EMPTY_COUNTERS, enabled: false, staleTime: Infinity, gcTime: Infinity }).data ?? EMPTY_COUNTERS;
}

export const useDiscover = (q: DiscoverQuery, enabled = true) =>
  useInfiniteQuery({
    queryKey: [...NETWORK_KEYS.discover, q],
    queryFn: ({ pageParam }) => netApi.discover(q, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    enabled,
    staleTime: 30_000,
  });

export const useConnections = (status: ConnectionStatus, enabled = true) =>
  useQuery({ queryKey: NETWORK_KEYS.connections(status), queryFn: () => netApi.connections(status), enabled, staleTime: 15_000 });

export const useConversations = (enabled = true) =>
  useQuery({ queryKey: NETWORK_KEYS.conversations, queryFn: () => netApi.conversations(), enabled, staleTime: 15_000 });

/** The messages of one conversation, oldest first. The newest page is loaded here; older pages are added by `loadOlder`. */
export const useThread = (id: string | null) =>
  useQuery({
    queryKey: NETWORK_KEYS.thread(id ?? ""),
    queryFn: async (): Promise<Thread> => {
      const page = await netApi.messages(id as string);
      return addPage(undefined, page, false);
    },
    enabled: !!id,
    staleTime: 15_000,
  });

/** The trending row of the home page. Off (and silent) while the switch is off: a 404 is simply an empty row. */
export const useTrendingHome = (enabled = true) =>
  useQuery({ queryKey: ["network", "trending-home"], queryFn: () => netApi.trendingHome(), enabled, staleTime: 120_000, retry: false, refetchOnWindowFocus: false });

export const useBlocks = () => useQuery({ queryKey: ["network", "blocks"], queryFn: () => netApi.blocks() });
export const useNetworkSettings = () => useQuery({ queryKey: ["network", "settings"], queryFn: () => netApi.settings() });
export const useListing = (cardId: string, enabled = true) =>
  useQuery({ queryKey: ["network", "listing", cardId], queryFn: () => netApi.listing(cardId), enabled: enabled && !!cardId, retry: false });

/** Is the other person typing in this conversation right now? */
export function useTyping(conversationId: string | null): boolean {
  return useSyncExternalStore(
    typingStore.subscribe,
    () => typingStore.is(conversationId),
    () => false,
  );
}

/** Older messages for a thread: appended in front, and the cache says whether more exist. */
export async function loadOlder(qc: QueryClient, id: string): Promise<void> {
  const cur = qc.getQueryData<Thread>(NETWORK_KEYS.thread(id));
  const first = cur?.items[0];
  if (!cur || !first || !cur.hasMore) return;
  const page = await netApi.messages(id, first.id);
  qc.setQueryData<Thread>(NETWORK_KEYS.thread(id), (t) => addPage(t, page, true));
}

// ---------------------------------------------------------------- applying events to the data on screen
function applyEvent(qc: QueryClient, ev: NetworkEvent) {
  const convId = ev.conversation_id;
  switch (ev.type) {
    case "message": {
      if (!convId || !ev.message) return;
      const m = ev.message;
      typingStore.clear(convId);
      qc.setQueryData<Thread>(NETWORK_KEYS.thread(convId), (t) => (t ? { ...t, items: mergeMessages(t.items, [m]) } : t));
      const list = qc.getQueryData<{ results: Conversation[] }>(NETWORK_KEYS.conversations);
      const next = list ? bumpConversation(list.results, convId, m, openConversationId) : null;
      if (next) qc.setQueryData(NETWORK_KEYS.conversations, { results: next });
      else void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
      return;
    }
    case "read":
      if (convId) qc.setQueryData<Thread>(NETWORK_KEYS.thread(convId), (t) => (t ? { ...t, items: markMineRead(t.items, ev.message?.id) } : t));
      return;
    case "typing":
      if (convId) typingStore.note(convId);
      return;
    case "request":
      void qc.invalidateQueries({ queryKey: ["network", "connections"] });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.discover });
      return;
    case "request_accepted":
      void qc.invalidateQueries({ queryKey: ["network", "connections"] });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.conversations });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.discover });
      return;
    case "request_declined":
      void qc.invalidateQueries({ queryKey: ["network", "connections"] });
      void qc.invalidateQueries({ queryKey: NETWORK_KEYS.discover });
      return;
  }
}

export function applyAnswer(qc: QueryClient, answer: EventsAnswer, events: NetworkEvent[], initial: boolean, reload: boolean) {
  qc.setQueryData(NETWORK_KEYS.counters, toCounters(answer));
  if (initial) {
    // A fresh start (or another tab took over): what the screens hold may be stale, so they reload. Not on the very first start.
    if (reload) void qc.invalidateQueries({ queryKey: NETWORK_KEYS.all, predicate: (q) => q.queryKey[1] !== "counters" });
    return;
  }
  for (const ev of events) applyEvent(qc, ev);
}

// ---------------------------------------------------------------- the loop in the browser
const LOCK_NAME = "bench-network-events";
const CHANNEL = "bench-network";

const visibleNow = () => typeof document === "undefined" || document.visibilityState !== "hidden";
const whenVisible = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (visibleNow() || signal.aborted) return resolve();
    const done = () => {
      document.removeEventListener("visibilitychange", check);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const check = () => visibleNow() && done();
    document.addEventListener("visibilitychange", check);
    signal.addEventListener("abort", done);
  });
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });

/**
 * Keeps Network live while `enabled` (the flag is on and the person is signed in). One long-poll at a time: among several
 * tabs, one holds a lock and polls (and tells the others through a BroadcastChannel); a hidden tab lets the lock go.
 */
export function useNetworkEvents(enabled: boolean) {
  const qc = useQueryClient();
  const started = useRef(false);
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const ctrl = new AbortController();
    const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    let stopped = false;
    bc?.addEventListener("message", (e: MessageEvent) => {
      const d = e.data as { answer?: EventsAnswer; events?: NetworkEvent[]; initial?: boolean } | null;
      if (d?.answer && Array.isArray(d.events)) applyAnswer(qc, d.answer, d.events, !!d.initial, true);
    });
    const deps = (): LoopDeps => ({
      poll: (cursor, wait, signal) => netApi.events(cursor, wait, signal),
      onAnswer: (answer, events, initial) => {
        applyAnswer(qc, answer, events, initial, started.current);
        started.current = true;
        try { bc?.postMessage({ answer, events, initial }); } catch { /* the other tabs will catch up on their own */ }
      },
      visible: visibleNow,
      whenVisible,
      sleep,
      onResume: () => void qc.invalidateQueries({ queryKey: NETWORK_KEYS.all, predicate: (q) => q.queryKey[1] !== "counters" }),
      onStop: (why) => { if (why !== "aborted") stopped = true; },
    });

    async function cycle() {
      while (!ctrl.signal.aborted && !stopped) {
        await whenVisible(ctrl.signal);
        if (ctrl.signal.aborted) return;
        const inner = new AbortController();
        const stop = () => inner.abort();
        const onHide = () => { if (!visibleNow()) stop(); };
        document.addEventListener("visibilitychange", onHide);
        ctrl.signal.addEventListener("abort", stop);
        try {
          const run = () => runEventLoop(deps(), inner.signal);
          if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request(LOCK_NAME, { signal: inner.signal }, run);
          else await run();
        } catch {
          /* waiting for the lock was cancelled (the tab was hidden or the screen closed) */
        } finally {
          document.removeEventListener("visibilitychange", onHide);
          ctrl.signal.removeEventListener("abort", stop);
        }
      }
    }
    void cycle();
    return () => {
      ctrl.abort();
      bc?.close();
    };
  }, [enabled, qc]);
}
