import { describe, expect, it } from "vitest";
import { addDomains, enableProblem, normaliseDomain, readyCount, sampleBench, statusWord } from "./packs";

const colors = { primary: "#111111", secondary: "#eeeeee", accent: "#cc0000", ink: "#000000" };
const design = (ready: boolean, enabled: boolean) => ({ key: "k", name: "K", name_ar: "", description: "", description_ar: "", mechanic: "", url: "/company-packs/a/k.html", ready, enabled });

describe("domains", () => {
  it("reduces what was typed to a plain domain", () => {
    expect(normaliseDomain(" @Pearlbank.COM ")).toBe("pearlbank.com");
    expect(normaliseDomain("https://www.pearlbank.com/about?x=1")).toBe("pearlbank.com");
    expect(normaliseDomain("mail.pearl-bank.com.qa")).toBe("mail.pearl-bank.com.qa");
  });
  it("refuses what is not a domain", () => {
    for (const bad of ["", "pearlbank", "a b.com", "-x.com", "x..com", "javascript:alert(1)", "x@y.com"]) expect(normaliseDomain(bad), bad).toBeNull();
  });
  it("adds several at once, without duplicates, and reports the bad ones", () => {
    expect(addDomains(["a.com"], "a.com, b.com nope c.org")).toEqual({ list: ["a.com", "b.com", "c.org"], bad: ["nope"] });
  });
});

describe("status", () => {
  it("counts designs that are ready and on", () => {
    expect(readyCount({ designs: [design(true, true), design(true, false), design(false, true)] })).toBe(1);
  });
  it("names the two states", () => {
    expect(statusWord({ enabled: true })).toBe("Approved & on");
    expect(statusWord({ enabled: false })).toBe("Off");
  });
  it("asks for an approval note and a ready design before turning on", () => {
    expect(enableProblem({ approval_note: "", designs: [design(true, true)] }, "  ")).toMatch(/approved/);
    expect(enableProblem({ approval_note: "", designs: [design(false, true)] }, "Signed")).toMatch(/ready/);
    expect(enableProblem({ approval_note: "", designs: [design(true, true)] }, "Signed")).toBe("");
  });
});

describe("sample preview card", () => {
  it("has 2, 6 or 10 contacts in English or Arabic", () => {
    for (const n of [2, 6, 10]) expect(sampleBench({ colors, logo_url: "/company-packs/a/logo.svg" }, n, "en", "https://x.test").data.contacts).toHaveLength(n);
    const ar = sampleBench({ colors, logo_url: "/company-packs/a/logo.svg" }, 6, "ar", "https://x.test").data;
    expect(ar).toMatchObject({ locale: "ar", dir: "rtl" });
    expect(ar.logoUrl).toBe("https://x.test/company-packs/a/logo.svg");
  });
});
