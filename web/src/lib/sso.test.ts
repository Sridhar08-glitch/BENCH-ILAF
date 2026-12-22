import { describe, expect, it } from "vitest";
import { sortPeople, callbackKind, domainChoices, enforceNeedsWarning, looksLikeEmail, newBinding, parseCallback, ssoRedirectUri, toggleDomain } from "./sso";

describe("sso helpers", () => {
  it("builds the redirect address without a double slash", () => {
    expect(ssoRedirectUri("https://app.example.com/")).toBe("https://app.example.com/auth/sso/callback");
    expect(ssoRedirectUri("http://localhost:3100")).toBe("http://localhost:3100/auth/sso/callback");
  });

  it("checks e-mail shape loosely", () => {
    expect(looksLikeEmail(" a@b.co ")).toBe(true);
    for (const bad of ["", "a@b", "a b@c.de", "@b.co"]) expect(looksLikeEmail(bad)).toBe(false);
  });

  it("makes a long random binding", () => {
    const a = newBinding();
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(newBinding()).not.toBe(a);
    expect(newBinding(() => new Uint8Array(24))).toBe("0".repeat(48));
  });

  it("reads the callback address", () => {
    expect(parseCallback("?code=abc&state=xyz")).toEqual({ code: "abc", state: "xyz", error: "" });
    expect(parseCallback("error=access_denied&state=x").error).toBe("access_denied");
    expect(callbackKind(parseCallback("?code=abc&state=xyz"))).toBe("finish");
    expect(callbackKind(parseCallback("?error=access_denied"))).toBe("denied");
    expect(callbackKind(parseCallback("?error=server_error"))).toBe("broken");
    expect(callbackKind(parseCallback("?code=abc"))).toBe("broken");
    expect(callbackKind(parseCallback(""))).toBe("broken");
    // an error wins over a code
    expect(callbackKind(parseCallback("?code=a&state=b&error=access_denied"))).toBe("denied");
  });

  it("lists verified domains and keeps an old choice visible", () => {
    expect(domainChoices(["a.com", "b.com"], ["b.com", "old.com"])).toEqual([
      { domain: "a.com", verified: true },
      { domain: "b.com", verified: true },
      { domain: "old.com", verified: false },
    ]);
    expect(toggleDomain(["a.com"], "b.com")).toEqual(["a.com", "b.com"]);
    expect(toggleDomain(["a.com", "b.com"], "a.com")).toEqual(["b.com"]);
  });

  it("lists linked people first", () => {
    const p = (email: string, linked: boolean) => ({ user_id: email, email, full_name: "", linked, first_seen_at: null, last_seen_at: null });
    expect(sortPeople([p("b@x.co", false), p("z@x.co", true), p("a@x.co", false), p("c@x.co", true)]).map((x) => x.email)).toEqual(["c@x.co", "z@x.co", "a@x.co", "b@x.co"]);
  });

  it("warns only when enforcing is newly switched on", () => {
    expect(enforceNeedsWarning(true, false)).toBe(true);
    expect(enforceNeedsWarning(true, true)).toBe(false);
    expect(enforceNeedsWarning(false, false)).toBe(false);
  });
});
