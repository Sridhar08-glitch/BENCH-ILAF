import { describe, expect, it } from "vitest";
import { codeState, discountBody, emptyDiscountForm, typedCode } from "./discount-form";

const form = (patch: Partial<typeof emptyDiscountForm>) => ({ ...emptyDiscountForm, code: "SAVE10", value: "10", ...patch });

describe("typedCode", () => {
  it("keeps upper case letters and digits, at most 20", () => {
    expect(typedCode("save-10 now!")).toBe("SAVE10NOW");
    expect(typedCode("a".repeat(30))).toHaveLength(20);
  });
});

describe("discountBody", () => {
  it("builds a percent code with defaults", () => {
    expect(discountBody(form({}))).toEqual({
      ok: true, body: { code: "SAVE10", kind: "percent", value: "10", min_order: "0", expires_on: null, max_uses: null },
    });
  });
  it("builds a fixed code with every option", () => {
    const r = discountBody(form({ kind: "fixed", value: "5,5", min_order: "20", expires_on: "2027-01-31", max_uses: "50" }));
    expect(r).toEqual({ ok: true, body: { code: "SAVE10", kind: "fixed", value: "5.5", min_order: "20", expires_on: "2027-01-31", max_uses: 50 } });
  });
  it("names the first wrong field", () => {
    expect(discountBody(form({ code: "ab" }))).toEqual({ ok: false, field: "code" });
    expect(discountBody(form({ value: "" }))).toEqual({ ok: false, field: "value" });
    expect(discountBody(form({ value: "0" }))).toEqual({ ok: false, field: "value" });
    expect(discountBody(form({ value: "91" }))).toEqual({ ok: false, field: "value" });
    expect(discountBody(form({ value: "0.5" }))).toEqual({ ok: false, field: "value" });
    expect(discountBody(form({ kind: "fixed", value: "500" })).ok).toBe(true);
    expect(discountBody(form({ min_order: "-1" }))).toEqual({ ok: false, field: "min_order" });
    expect(discountBody(form({ expires_on: "soon" }))).toEqual({ ok: false, field: "expires_on" });
    expect(discountBody(form({ max_uses: "0" }))).toEqual({ ok: false, field: "max_uses" });
    expect(discountBody(form({ max_uses: "1.5" }))).toEqual({ ok: false, field: "max_uses" });
  });
});

describe("codeState", () => {
  const base = { on: true, expires_on: null, max_uses: null, used: 3 };
  it("tells why a code does not work", () => {
    expect(codeState(base, "2027-01-01")).toBe("on");
    expect(codeState({ ...base, on: false }, "2027-01-01")).toBe("off");
    expect(codeState({ ...base, expires_on: "2026-12-31" }, "2027-01-01")).toBe("expired");
    expect(codeState({ ...base, expires_on: "2027-01-01" }, "2027-01-01")).toBe("on");
    expect(codeState({ ...base, max_uses: 3 }, "2027-01-01")).toBe("used_up");
  });
});
