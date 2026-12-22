import { describe, expect, it } from "vitest";
import { codeFormatOk, enqueue, isRetryable, knownFrom, offlineAnswer, parseQueue, without } from "./offline";

describe("kiosk offline queue", () => {
  it("knows the code shape", () => {
    expect(codeFormatOk("ABCD2345")).toBe(true);
    expect(codeFormatOk("ABCD234")).toBe(false);
    expect(codeFormatOk("ABCD0O1I")).toBe(false);
  });

  it("retries only when the server could not be reached", () => {
    expect(isRetryable({ status: 0 })).toBe(true);
    expect(isRetryable({ status: 503 })).toBe(true);
    expect(isRetryable({ status: 404 })).toBe(false);
    expect(isRetryable(new Error("x"))).toBe(false);
    expect(isRetryable(null)).toBe(false);
  });

  it("queues a code once and removes the sent ones", () => {
    let q = enqueue([], "ABCD2345", 1);
    q = enqueue(q, "ABCD2345", 2);
    q = enqueue(q, "WXYZ6789", 3);
    expect(q.map((w) => w.code)).toEqual(["ABCD2345", "WXYZ6789"]);
    expect(without(q, ["ABCD2345"]).map((w) => w.code)).toEqual(["WXYZ6789"]);
  });

  it("reads broken storage as an empty queue and drops bad entries", () => {
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue("{nope")).toEqual([]);
    expect(parseQueue('{"a":1}')).toEqual([]);
    expect(parseQueue('[{"code":"ABCD2345","at":5},{"code":"bad"},{"code":"ABCD2345","at":6}]')).toEqual([{ code: "ABCD2345", at: 5 }]);
  });

  it("says Welcome only for a valid code found in the cached list", () => {
    const known = knownFrom([{ checkin_code: "ABCD2345", name: "Vera" }, { checkin_code: "", name: "No code" }]);
    expect(offlineAnswer("ABCD2345", known)).toEqual({ kind: "welcome", name: "Vera" });
    expect(offlineAnswer("WXYZ6789", known)).toEqual({ kind: "saved" });
    expect(offlineAnswer("ABCD2345", null)).toEqual({ kind: "saved" });
    expect(offlineAnswer("short", { short: "X" })).toEqual({ kind: "saved" });
  });
});
