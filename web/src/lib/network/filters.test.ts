import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY, canSend, charCount, cleanTags, connectAction, discoverParams, queryToSearch, searchToQuery, trendingRank } from "./filters";

describe("discover filters and the address", () => {
  it("leaves empty filters out of the request and keeps the period for Trending only", () => {
    const p = discoverParams({ ...DEFAULT_QUERY, industry: "finance", city: " Doha ", q: "  ana " }, 2, 24);
    expect(p).toEqual({ tab: "trending", period: "week", industry: "finance", city: "Doha", country: undefined, q: "ana", page: "2", page_size: "24" });
    expect(discoverParams({ ...DEFAULT_QUERY, tab: "new" }, 1, 12).period).toBeUndefined();
  });
  it("never asks for more than 24 a page or a page below 1", () => {
    const p = discoverParams(DEFAULT_QUERY, 0, 100);
    expect(p.page).toBe("1");
    expect(p.page_size).toBe("24");
  });
  it("writes only what differs from the defaults and reads it back", () => {
    expect(queryToSearch(DEFAULT_QUERY)).toBe("");
    const q = { tab: "all" as const, period: "week" as const, industry: "legal", city: "Doha", country: "QA", q: "lawyer" };
    expect(searchToQuery(queryToSearch(q))).toEqual(q);
    expect(queryToSearch({ ...DEFAULT_QUERY, period: "month" })).toBe("period=month");
  });
  it("falls back to the defaults for anything unknown in the address", () => {
    expect(searchToQuery("tab=weird&period=year&industry=pirates&country=Qatar")).toEqual(DEFAULT_QUERY);
    expect(searchToQuery("country=qa").country).toBe("QA");
  });
});

describe("the button of a person card", () => {
  it("follows the state of the connection", () => {
    expect(connectAction("none")).toBe("connect");
    expect(connectAction("pending_out")).toBe("cancel");
    expect(connectAction("pending_in")).toBe("respond");
    expect(connectAction("connected")).toBe("message");
  });
  it("shows a rank only for the top 10", () => {
    expect(trendingRank(1)).toBe(1);
    expect(trendingRank(10)).toBe(10);
    expect(trendingRank(11)).toBeNull();
    expect(trendingRank(null)).toBeNull();
  });
});

describe("message length", () => {
  it("shows the counter only near the limit and flags too long", () => {
    expect(charCount("hello").show).toBe(false);
    const near = charCount("a".repeat(1850));
    expect(near.show).toBe(true);
    expect(near.left).toBe(150);
    expect(charCount("a".repeat(2001)).over).toBe(true);
  });
  it("counts a letter outside the basic plane once", () => {
    expect(charCount("😀😀").used).toBe(2);
  });
  it("sends only text with something in it that is not too long", () => {
    expect(canSend("   ")).toBe(false);
    expect(canSend("hi")).toBe(true);
    expect(canSend("a".repeat(2001))).toBe(false);
  });
  it("a short note counts against 300", () => {
    expect(charCount("a".repeat(290), 300).show).toBe(true);
    expect(charCount("a".repeat(10), 300).show).toBe(false);
  });
});

describe("tags", () => {
  it("trims, drops hashes and repeats, and keeps five of at most 24 characters", () => {
    expect(cleanTags([" #design ", "Design", "", "x".repeat(40), "a", "b", "c", "d"])).toEqual(["design", "x".repeat(24), "a", "b", "c"]);
  });
});
