import { describe, expect, it } from "vitest";
import { REPORT_REASONS, openedAtNow, openedAtOf, seeOther, textFields } from "./public-form";

describe("public form helpers", () => {
  it("keeps only text fields, trimmed and capped", () => {
    const f = new FormData();
    f.set("a", "  hello ");
    f.set("b", "x".repeat(2000));
    f.set("file", new Blob(["x"]), "x.txt");
    const out = textFields(f, ["a", "b", "file", "missing"]);
    expect(out.a).toBe("hello");
    expect(out.b).toHaveLength(1000);
    expect("file" in out).toBe(false);
    expect("missing" in out).toBe(false);
  });
  it("turns the hidden opened_at field into the number the API wants, 0 when it is missing or broken", () => {
    expect(openedAtOf("1800000000000")).toBe(1800000000000);
    expect(openedAtOf(undefined)).toBe(0);
    expect(openedAtOf("soon")).toBe(0);
    expect(openedAtOf("-5")).toBe(0);
    expect(openedAtNow()).toBeGreaterThan(1_700_000_000_000);
  });
  it("lists the five report reasons the API accepts", () => {
    expect([...REPORT_REASONS]).toEqual(["spam", "fake", "offensive", "impersonation", "other"]);
  });
  it("redirects with 303 to a relative address", () => {
    const r = seeOther("/c/abc/report?sent=1");
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/c/abc/report?sent=1");
  });
});
