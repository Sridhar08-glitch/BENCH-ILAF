import { describe, expect, it, vi } from "vitest";
import {
  addPage, backoffMs, badgeCount, bumpConversation, clearUnread, freshEvents, markMineRead, mergeMessages, nextCursor, runEventLoop, toCounters, typingStore, type LoopDeps,
} from "./events";
import type { Conversation, EventsAnswer, Message, NetworkEvent } from "./types";

const msg = (id: number, over: Partial<Message> = {}): Message => ({ id, mine: false, body: `m${id}`, created_at: new Date(2026, 0, 1, 10, id).toISOString(), read: false, deleted: false, ...over });
const ev = (id: number, type: NetworkEvent["type"] = "message"): NetworkEvent => ({ id, type });
const answer = (cursor: number, events: NetworkEvent[] = [], unread = 0, pending = 0): EventsAnswer => ({ cursor, events, unread_total: unread, pending_requests: pending });

describe("backoff", () => {
  it("is 1, 2, 4 ... seconds and never more than 30", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map(backoffMs)).toEqual([0, 1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });
});

describe("cursor and duplicates", () => {
  it("never goes backwards", () => {
    expect(nextCursor(10, answer(7))).toBe(10);
    expect(nextCursor(10, answer(12))).toBe(12);
    expect(nextCursor(0, answer(0, [ev(5), ev(9)]))).toBe(9);
  });
  it("drops events seen before and puts the rest in order", () => {
    const seen = new Set<number>();
    expect(freshEvents([ev(3), ev(1), ev(2)], seen).map((e) => e.id)).toEqual([1, 2, 3]);
    expect(freshEvents([ev(2), ev(4)], seen).map((e) => e.id)).toEqual([4]);
  });
  it("keeps the memory of seen ids small", () => {
    const seen = new Set<number>();
    freshEvents(Array.from({ length: 700 }, (_, i) => ev(i + 1)), seen);
    expect(seen.size).toBeLessThanOrEqual(500);
    expect(seen.has(700)).toBe(true);
  });
});

describe("merging messages", () => {
  it("adds new messages in time order without repeating one", () => {
    const out = mergeMessages([msg(1), msg(3)], [msg(2), msg(3)]);
    expect(out.map((m) => m.id)).toEqual([1, 2, 3]);
  });
  it("returns the same list when nothing changed", () => {
    const list = [msg(1), msg(2)];
    expect(mergeMessages(list, [msg(2)])).toBe(list);
  });
  it("takes the newer copy of a message (removed, read)", () => {
    const out = mergeMessages([msg(1, { mine: true })], [msg(1, { mine: true, read: true })]);
    expect(out[0].read).toBe(true);
    expect(mergeMessages([msg(1)], [msg(1, { deleted: true, body: "" })])[0].deleted).toBe(true);
  });
  it("puts an older page in front and keeps whether more exist", () => {
    const first = addPage(undefined, { results: [msg(5), msg(4)], has_more: true }, false);
    expect(first.items.map((m) => m.id)).toEqual([4, 5]);
    const second = addPage(first, { results: [msg(3), msg(2)], has_more: false }, true);
    expect(second.items.map((m) => m.id)).toEqual([2, 3, 4, 5]);
    expect(second.hasMore).toBe(false);
  });
  it("ticks my messages when the other person read them", () => {
    const out = markMineRead([msg(1, { mine: true }), msg(2), msg(3, { mine: true })], 2);
    expect(out[0].read).toBe(true);
    expect(out[2].read).toBe(false);
    expect(markMineRead([msg(1)], undefined)).toHaveLength(1);
  });
});

const conv = (id: string, unread = 0): Conversation => ({
  id, connection_id: `c-${id}`, person: { user_id: "u", name: "A", title: "", company: "", photo_url: null, slug: null }, last_message: null, unread_count: unread, last_message_at: null,
});

describe("the conversation list", () => {
  it("moves the row to the top and counts an unread message from the other person", () => {
    const out = bumpConversation([conv("a"), conv("b", 1)], "b", msg(9), null);
    expect(out?.map((c) => c.id)).toEqual(["b", "a"]);
    expect(out?.[0].unread_count).toBe(2);
    expect(out?.[0].last_message?.body_preview).toBe("m9");
  });
  it("adds no unread for my own message or for the chat on screen", () => {
    expect(bumpConversation([conv("a")], "a", msg(1, { mine: true }), null)?.[0].unread_count).toBe(0);
    expect(bumpConversation([conv("a")], "a", msg(1), "a")?.[0].unread_count).toBe(0);
  });
  it("answers null for a conversation it does not know (the list is then reloaded)", () => {
    expect(bumpConversation([conv("a")], "zzz", msg(1), null)).toBeNull();
  });
  it("clears the unread dot of a chat that was opened", () => {
    expect(clearUnread([conv("a", 3)], "a")[0].unread_count).toBe(0);
    const same = [conv("a", 0)];
    expect(clearUnread(same, "a")).toBe(same);
  });
});

describe("counters", () => {
  it("never shows a negative number and adds both to the badge", () => {
    expect(toCounters({ unread_total: -2, pending_requests: 3 })).toEqual({ unread_total: 0, pending_requests: 3 });
    expect(badgeCount({ unread_total: 2, pending_requests: 1 })).toBe(3);
    expect(badgeCount(undefined)).toBe(0);
  });
});

describe("typing notices fade by themselves", () => {
  it("is on for a few seconds and then off", () => {
    const now = 1_000_000;
    typingStore.note("c1", now);
    expect(typingStore.is("c1", now + 1000)).toBe(true);
    expect(typingStore.is("c1", now + 10_000)).toBe(false);
    typingStore.clear("c1");
    expect(typingStore.is("c1", now + 1000)).toBe(false);
  });
});

function harness(script: (call: number, cursor: number, wait: number) => Promise<EventsAnswer | undefined>, visible = () => true) {
  const calls: { cursor: number; wait: number }[] = [];
  const got: { events: number[]; initial: boolean }[] = [];
  const sleeps: number[] = [];
  const ctrl = new AbortController();
  const stops: string[] = [];
  const deps: LoopDeps = {
    poll: async (cursor, wait) => { calls.push({ cursor, wait }); return script(calls.length, cursor, wait); },
    onAnswer: (_a, events, initial) => { got.push({ events: events.map((e) => e.id), initial }); },
    visible,
    whenVisible: async () => undefined,
    sleep: async (ms) => { sleeps.push(ms); },
    onStop: (why) => { stops.push(why); },
  };
  return { deps, calls, got, sleeps, ctrl, stops };
}

describe("the loop", () => {
  it("starts with a quick look (wait 0) that replays nothing, then waits 20 seconds with the new cursor", async () => {
    const h = harness(async (n) => {
      if (n === 1) return answer(7, [ev(6), ev(7)], 2, 1);
      if (n === 2) return answer(9, [ev(8), ev(9)]);
      h.ctrl.abort();
      return answer(9);
    });
    await runEventLoop(h.deps, h.ctrl.signal);
    expect(h.calls[0]).toEqual({ cursor: 0, wait: 0 });
    expect(h.calls[1]).toEqual({ cursor: 7, wait: 20 });
    expect(h.got[0]).toEqual({ events: [], initial: true });
    expect(h.got[1]).toEqual({ events: [8, 9], initial: false });
  });
  it("backs off after errors and starts again", async () => {
    const h = harness(async (n) => {
      if (n <= 3) throw Object.assign(new Error("x"), { status: 500 });
      h.ctrl.abort();
      return answer(1);
    });
    await runEventLoop(h.deps, h.ctrl.signal);
    expect(h.sleeps).toEqual([1000, 2000, 4000]);
  });
  it("stops for good on 401 and on 404", async () => {
    for (const status of [401, 404]) {
      const h = harness(async () => { throw Object.assign(new Error("x"), { status }); });
      await runEventLoop(h.deps, h.ctrl.signal);
      expect(h.calls).toHaveLength(1);
      expect(h.stops).toEqual([status === 401 ? "signed-out" : "unavailable"]);
    }
  });
  it("waits a little and carries on when a newer long-poll took over (204)", async () => {
    const h = harness(async (n) => {
      if (n === 1) return answer(3);
      if (n === 2) return undefined;
      h.ctrl.abort();
      return answer(3);
    });
    await runEventLoop(h.deps, h.ctrl.signal);
    expect(h.sleeps).toHaveLength(1);
    expect(h.sleeps[0]).toBeGreaterThanOrEqual(2000);
    expect(h.calls[2].cursor).toBe(3);
  });
  it("does not poll while the tab is hidden and says so when it comes back", async () => {
    let hidden = true;
    const resume = vi.fn();
    const h = harness(async () => { h.ctrl.abort(); return answer(1); }, () => !hidden);
    h.deps.whenVisible = async () => { hidden = false; };
    h.deps.onResume = resume;
    await runEventLoop(h.deps, h.ctrl.signal);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(h.calls).toHaveLength(1);
  });
  it("never runs two polls at once", async () => {
    let running = 0;
    let max = 0;
    const h = harness(async (n) => {
      running++;
      max = Math.max(max, running);
      await Promise.resolve();
      running--;
      if (n >= 4) h.ctrl.abort();
      return answer(n);
    });
    await runEventLoop(h.deps, h.ctrl.signal);
    expect(max).toBe(1);
  });
});
