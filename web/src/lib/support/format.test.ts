import { describe, expect, it } from "vitest";
import { SLA_TONE, activeDeadline, formatDuration, timeToDue } from "./format";

describe("durations and deadlines", () => {
  it("writes durations short", () => {
    expect(formatDuration(null)).toBe("-");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(35 * 60)).toBe("35m");
    expect(formatDuration(2 * 3600 + 5 * 60)).toBe("2h 05m");
    expect(formatDuration(3 * 86400 + 4 * 3600)).toBe("3d 4h");
  });
  it("counts the time left or overdue", () => {
    const now = Date.parse("2026-11-22T10:00:00Z");
    expect(timeToDue("2026-11-22T11:20:00Z", now)).toEqual({ text: "1h 20m", late: false });
    expect(timeToDue("2026-11-22T09:25:00Z", now)).toEqual({ text: "35m", late: true });
    expect(timeToDue(null, now)).toBeNull();
  });
  it("measures against the first reply until it is sent, then the resolution", () => {
    const t = { first_response_at: null, first_due_at: "a", resolve_due_at: "b" };
    expect(activeDeadline(t)).toBe("a");
    expect(activeDeadline({ ...t, first_response_at: "x" })).toBe("b");
  });
  it("colours the states", () => {
    expect(SLA_TONE).toEqual({ ok: "ok", at_risk: "warn", breached: "bad", paused: "plain", done: "plain" });
  });
});

import { slaClock, slaSteps } from "./format";

describe("slaClock", () => {
  const now = Date.parse("2026-11-22T10:00:00Z");
  const base = { sla: "ok" as const, first_response_at: null, first_due_at: "2026-11-22T14:00:00Z", resolve_due_at: "2026-11-23T10:00:00Z", created_at: "2026-11-22T08:00:00Z" };

  it("counts the first reply until it is sent, then the resolution", () => {
    expect(slaClock(base, now)).toMatchObject({ state: "ok", tone: "ok", target: "first", late: false, text: "4h 00m" });
    const replied = slaClock({ ...base, first_response_at: "2026-11-22T09:00:00Z" }, now);
    expect(replied).toMatchObject({ target: "resolve", text: "1d 0h" });
  });
  it("moves on by itself: at risk inside two hours, breached when late", () => {
    expect(slaClock({ ...base, first_due_at: "2026-11-22T11:30:00Z" }, now).state).toBe("at_risk");
    const late = slaClock({ ...base, first_due_at: "2026-11-22T09:15:00Z" }, now);
    expect(late).toMatchObject({ state: "breached", tone: "bad", late: true, text: "45m" });
    expect(late.remainingMs).toBe(-45 * 60 * 1000);
  });
  it("shows no running timer when paused, done or without a deadline", () => {
    expect(slaClock({ ...base, sla: "paused" }, now)).toMatchObject({ state: "paused", target: null, text: "", remainingMs: null });
    expect(slaClock({ ...base, sla: "done" }, now)).toMatchObject({ state: "done", target: null });
    expect(slaClock({ ...base, first_due_at: null }, now)).toMatchObject({ target: null, remainingMs: null });
  });
});

describe("slaSteps", () => {
  const now = Date.parse("2026-11-22T10:00:00Z");
  const t = { sla: "ok" as const, first_response_at: null, first_due_at: "2026-11-22T12:00:00Z", resolve_due_at: "2026-11-23T08:00:00Z", created_at: "2026-11-22T08:00:00Z" };
  it("measures how much of each deadline has passed", () => {
    const [first, resolve] = slaSteps(t, now);
    expect(first).toMatchObject({ key: "first", done: false, late: false, text: "2h 00m" });
    expect(first.progress).toBeCloseTo(0.5);
    expect(resolve.progress).toBeCloseTo(2 / 24);
  });
  it("marks the first step done once a reply is sent and flags a late one", () => {
    const [first] = slaSteps({ ...t, first_response_at: "2026-11-22T09:00:00Z" }, now);
    expect(first).toMatchObject({ done: true, progress: 1, late: false, text: "" });
    const [late] = slaSteps({ ...t, first_due_at: "2026-11-22T09:00:00Z" }, now);
    expect(late).toMatchObject({ late: true, progress: 1, text: "1h 00m" });
  });
  it("handles a request with no deadlines", () => {
    const [a, b] = slaSteps({ ...t, first_due_at: null, resolve_due_at: null, created_at: undefined }, now);
    expect(a.progress).toBeNull();
    expect(b.text).toBe("");
  });
});
