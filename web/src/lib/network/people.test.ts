import { describe, expect, it } from "vitest";
import { adjustCounters, dayDistance, dayKey, groupByDay, lastTheirs, nearBottom } from "./thread";
import { findConnection, flattenPages, networkHref, patchConnected, samePerson, stateAfterConnect } from "./people";
import type { Connection, DiscoverPage, DiscoverPerson, Message } from "./types";

const dp = (id: string, over: Partial<DiscoverPerson> = {}): DiscoverPerson => ({
  card_id: id, slug: id, public_url: `https://x.test/c/${id}`, name: `P ${id}`, title: "", company: "Co", photo_url: null, headline: "", industry: "other", city: "", country: "",
  tags: [], trending_rank: null, connected: "none", listed_at: "2026-01-01T00:00:00Z", ...over,
});
const page = (...p: DiscoverPerson[]): DiscoverPage => ({ results: p, total: p.length, page: 1, page_size: 24, has_more: false });

describe("matching a person of Discover to a connection", () => {
  it("uses the card address when both have one, else name and company", () => {
    expect(samePerson({ slug: "ana", name: "A", company: "x" }, { slug: "ANA", name: "B", company: "y" })).toBe(true);
    expect(samePerson({ slug: "ana", name: "A", company: "x" }, { slug: "bob", name: "A", company: "x" })).toBe(false);
    expect(samePerson({ slug: null, name: "Ana ", company: "X" }, { slug: "ana", name: "ana", company: "x" })).toBe(true);
  });
  it("finds the connection of a person", () => {
    const list = [{ id: "1", person: { slug: "bob", name: "Bob", company: "", user_id: "u", title: "", photo_url: null } }, { id: "2", person: { slug: "ana", name: "Ana", company: "", user_id: "v", title: "", photo_url: null } }] as unknown as Connection[];
    expect(findConnection(list, dp("ana"))?.id).toBe("2");
    expect(findConnection(list, dp("zed"))).toBeUndefined();
  });
});

describe("the list of Discover", () => {
  it("changes the state of one person in every page", () => {
    const data = { pages: [page(dp("a"), dp("b")), page(dp("c"))] };
    const out = patchConnected(data, "c", "pending_out");
    expect(out?.pages[1].results[0].connected).toBe("pending_out");
    expect(out?.pages[0].results[0].connected).toBe("none");
    expect(patchConnected(undefined, "c", "none")).toBeUndefined();
  });
  it("lists everyone once when a page shifted", () => {
    expect(flattenPages([page(dp("a"), dp("b")), page(dp("b"), dp("c"))]).map((p) => p.card_id)).toEqual(["a", "b", "c"]);
  });
  it("says what a Connect answer means and where Message and Respond lead", () => {
    expect(stateAfterConnect("pending")).toBe("pending_out");
    expect(stateAfterConnect("accepted")).toBe("connected");
    expect(networkHref("pending_in")).toBe("/app/network?tab=requests");
    expect(networkHref("connected")).toBe("/app/network?tab=messages");
  });
});

const m = (id: number, at: string, mine = false, deleted = false): Message => ({ id, mine, body: "x", created_at: at, read: false, deleted });

describe("the chat log", () => {
  it("groups messages by calendar day", () => {
    const a = new Date(2026, 2, 1, 23, 50).toISOString();
    const b = new Date(2026, 2, 2, 0, 10).toISOString();
    const c = new Date(2026, 2, 2, 9, 0).toISOString();
    const g = groupByDay([m(1, a), m(2, b), m(3, c)]);
    expect(g.map((x) => x.items.length)).toEqual([1, 2]);
    expect(dayKey(a)).toBe("2026-03-01");
  });
  it("tells today, yesterday and older days apart", () => {
    const now = new Date(2026, 5, 10, 12, 0);
    expect(dayDistance(new Date(2026, 5, 10, 0, 5), now)).toBe(0);
    expect(dayDistance(new Date(2026, 5, 9, 23, 59), now)).toBe(1);
    expect(dayDistance(new Date(2026, 5, 1, 8, 0), now)).toBe(9);
    expect(dayDistance(new Date(2026, 5, 11, 8, 0), now)).toBe(0);
  });
  it("finds the newest message of the other person that is not removed", () => {
    expect(lastTheirs([m(1, "2026-01-01T10:00:00Z"), m(2, "2026-01-01T10:01:00Z", true), m(3, "2026-01-01T10:02:00Z", false, true)])?.id).toBe(1);
    expect(lastTheirs([])).toBeUndefined();
  });
  it("knows when the reader is near the bottom", () => {
    expect(nearBottom({ scrollHeight: 1000, scrollTop: 450, clientHeight: 500 })).toBe(true);
    expect(nearBottom({ scrollHeight: 1000, scrollTop: 100, clientHeight: 500 })).toBe(false);
  });
  it("keeps the counters from going below zero", () => {
    expect(adjustCounters({ unread_total: 1, pending_requests: 0 }, { unread: -3, pending: -1 })).toEqual({ unread_total: 0, pending_requests: 0 });
  });
});
