import { describe, expect, it } from "vitest";
import { showPersonBadge, verifyOutcome } from "./verified";

describe("showPersonBadge", () => {
  it("shows for a verified personal card", () => expect(showPersonBadge({ owner_verified: true, brand: null })).toBe(true));
  it("hides when not verified or missing", () => {
    expect(showPersonBadge({ owner_verified: false })).toBe(false);
    expect(showPersonBadge({})).toBe(false);
  });
  it("never shows on a company card", () => expect(showPersonBadge({ owner_verified: true, brand: { company_name: "Acme" } })).toBe(false));
});

describe("verifyOutcome", () => {
  it("needs a token", () => expect(verifyOutcome("  ", false)).toBe("missing"));
  it("maps the answer", () => {
    expect(verifyOutcome("abc", false)).toBe("verified");
    expect(verifyOutcome("abc", true)).toBe("invalid");
  });
});
