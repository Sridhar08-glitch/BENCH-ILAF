import { describe, expect, it } from "vitest";
import {
  CHIP_KEYS, GREETING_KEYS, HANDOFF_MARKER, MAX_HISTORY, buildHandoffMessage, draftBody, needsHuman, parseHandoff, parseStored, quickStarts, transcriptLines,
  trimHistory, unmatchedStreak, type BotMsg,
} from "./bot";
import type { BotAnswer } from "./types";
import { MAX_CHAT_BODY } from "./validation";

const answer = (o: Partial<BotAnswer> = {}): BotAnswer => ({
  id: 1, topic: "t", matched: true, title: "Add a team member", answer: "Open Team and press Invite.\n\nThey get an e-mail.", steps: [], links: [], locked: null, actions: [], quick_replies: [], handoff: false, ...o,
});
const user = (text: string, i = 0): BotMsg => ({ id: `u${i}`, kind: "user", text });
const bot = (o: Partial<BotAnswer> = {}, i = 0): BotMsg => ({ id: `b${i}`, kind: "bot", answer: answer(o) });

describe("history", () => {
  it("keeps only the newest messages", () => {
    const list = Array.from({ length: MAX_HISTORY + 10 }, (_, i) => user(`q${i}`, i));
    const out = trimHistory(list);
    expect(out).toHaveLength(MAX_HISTORY);
    expect((out[out.length - 1] as { text: string }).text).toBe(`q${MAX_HISTORY + 9}`);
    expect(trimHistory([1, 2, 3], 5)).toEqual([1, 2, 3]);
  });
  it("reads stored history safely", () => {
    expect(parseStored(null)).toEqual([]);
    expect(parseStored("not json")).toEqual([]);
    expect(parseStored('{"a":1}')).toEqual([]);
    const ok = parseStored(JSON.stringify([user("hi"), bot(), { id: "x", kind: "sys", text: "done", tone: "ok" }, { id: "y", kind: "bot" }, 5]));
    expect(ok.map((m) => m.kind)).toEqual(["user", "bot", "sys"]);
  });
});

describe("when to offer a person", () => {
  it("counts answers that found nothing in a row", () => {
    expect(unmatchedStreak([user("a"), bot({ matched: false })])).toBe(1);
    expect(unmatchedStreak([bot({ matched: false }), user("b"), bot({ matched: false })])).toBe(2);
    expect(unmatchedStreak([bot({ matched: false }), bot()])).toBe(0);
  });
  it("offers a person after two misses or when the server asks", () => {
    expect(needsHuman([user("a"), bot({ matched: false })])).toBe(false);
    expect(needsHuman([bot({ matched: false }), user("b"), bot({ matched: false })])).toBe(true);
    expect(needsHuman([user("a"), bot({ handoff: true })])).toBe(true);
    expect(needsHuman([bot({ handoff: true }), user("a"), bot()])).toBe(false);
  });
});

describe("handing over to a person", () => {
  it("starts with the marker line and lists who said what", () => {
    const msg = buildHandoffMessage([user("How do I add someone?"), bot(), user("It does not work")]);
    const rows = msg.split("\n");
    expect(rows[0]).toBe(HANDOFF_MARKER);
    expect(rows[1]).toBe("Customer: How do I add someone?");
    expect(rows[2].startsWith("Assistant: Add a team member: Open Team")).toBe(true);
    expect(rows[3]).toBe("Customer: It does not work");
  });
  it("uses only the last 12 lines", () => {
    const h: BotMsg[] = Array.from({ length: 20 }, (_, i) => user(`question ${i}`, i));
    const rows = buildHandoffMessage(h).split("\n");
    expect(rows).toHaveLength(13);
    expect(rows[1]).toBe("Customer: question 8");
  });
  it("never goes over the server limit and keeps the newest question", () => {
    const long = "x".repeat(200);
    const h: BotMsg[] = [];
    for (let i = 0; i < 20; i += 1) h.push(user(`${long} ${i}`, i), bot({ answer: long.repeat(5) }, i));
    h.push(user("My newest question"));
    for (const max of [2000, 600, 120, 60]) {
      const msg = buildHandoffMessage(h, max);
      expect(msg.length).toBeLessThanOrEqual(max);
      expect(msg.startsWith(HANDOFF_MARKER)).toBe(true);
      expect(msg).toContain("My newest question");
    }
    expect(buildHandoffMessage(h).length).toBeLessThanOrEqual(MAX_CHAT_BODY);
  });
  it("shortens a newest question that is too long for the room", () => {
    const msg = buildHandoffMessage([user("y".repeat(300))], 80);
    expect(msg.length).toBeLessThanOrEqual(80);
    expect(msg.split("\n")[1].startsWith("Customer: yyy")).toBe(true);
  });
  it("sends just the marker when nothing was said", () => {
    expect(buildHandoffMessage([])).toBe(HANDOFF_MARKER);
    expect(buildHandoffMessage([{ id: "s", kind: "sys", text: "x" }])).toBe(HANDOFF_MARKER);
  });
  it("leaves system lines out of the transcript", () => {
    expect(transcriptLines([user("a"), { id: "s", kind: "sys", text: "x" }])).toEqual([{ who: "customer", text: "a" }]);
    expect(draftBody([user("a"), bot()])).toContain("Customer: a");
  });
});

describe("parseHandoff (staff side)", () => {
  it("reads back what buildHandoffMessage wrote", () => {
    const h = [user("How do I add someone?"), bot(), user("It does not work")];
    const p = parseHandoff(buildHandoffMessage(h));
    expect(p?.lines.map((l) => l.who)).toEqual(["customer", "assistant", "customer"]);
    expect(p?.lines[2].text).toBe("It does not work");
    expect(p?.rest).toBe("");
  });
  it("returns null for any other message", () => {
    expect(parseHandoff("Hello, I need help")).toBeNull();
    expect(parseHandoff("")).toBeNull();
    expect(parseHandoff(undefined)).toBeNull();
    expect(parseHandoff("I said: Came from the assistant yesterday")).toBeNull();
  });
  it("accepts a name in front of the marker and keeps other text as the rest", () => {
    const p = parseHandoff(`Sara: ${HANDOFF_MARKER}\nCustomer: hi\nplease call me`);
    expect(p?.lines).toEqual([{ who: "customer", text: "hi" }]);
    expect(p?.rest).toBe("please call me");
  });
});

describe("greeting and first questions", () => {
  it("every kind of person gets a greeting and four different questions (signed-in people also get the tour chip)", () => {
    for (const kind of ["visitor", "personal", "employee", "company", "enterprise"] as const) {
      expect(GREETING_KEYS[kind]).toMatch(/^support\.bot\.greet\./);
      const chips = quickStarts(kind);
      expect(chips).toHaveLength(kind === "visitor" ? 4 : 5);
      expect(new Set(chips).size).toBe(chips.length);
      expect(chips.includes("tour")).toBe(kind !== "visitor");
      for (const c of chips) expect(CHIP_KEYS[c]).toBeTruthy();
    }
  });
  it("suits the role", () => {
    expect(quickStarts("company")).toContain("addMember");
    expect(quickStarts("company")).toContain("plan");
    expect(quickStarts("employee")).toContain("editCard");
    expect(quickStarts("employee")).toContain("shareCard");
    expect(quickStarts("personal")).toContain("design");
    expect(quickStarts("personal")).toContain("qr");
    expect(quickStarts("employee")).not.toContain("plan");
  });
});
