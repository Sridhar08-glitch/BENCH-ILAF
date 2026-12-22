import { describe, expect, it } from "vitest";
import {
  FILE_ACCEPT, MAX_FILE_BYTES, cartHasPaidDigital, cartIsDigitalOnly, cartNeedsEmail, cleanDuration, daysLeft, fileProblem, fileSize, isFileKind,
  kindOf, linkify, looksLikeToken,
} from "./digital";

describe("kinds", () => {
  it("an answer without a kind is a physical product", () => {
    expect(kindOf({})).toBe("physical");
    expect(kindOf(null)).toBe("physical");
    expect(kindOf({ kind: "robot" as never })).toBe("physical");
    expect(kindOf({ kind: "membership" })).toBe("membership");
    expect(isFileKind("digital")).toBe(true);
    expect(isFileKind("free_download")).toBe(true);
    expect(isFileKind("membership")).toBe(false);
  });
});

describe("file checks", () => {
  it("accepts the listed types and refuses the rest, empty and big files", () => {
    expect(fileProblem({ name: "Guide.PDF", size: 100 })).toBeNull();
    expect(fileProblem({ name: "a.zip", size: MAX_FILE_BYTES })).toBeNull();
    expect(fileProblem({ name: "a.zip", size: MAX_FILE_BYTES + 1 })).toBe("big");
    expect(fileProblem({ name: "a.pdf", size: 0 })).toBe("empty");
    for (const name of ["run.exe", "a.sh", "page.html", "pic.svg", "a.js", "noext", "a.pdf.exe"]) expect(fileProblem({ name, size: 5 })).toBe("type");
    expect(FILE_ACCEPT).toContain(".docx");
    expect(FILE_ACCEPT).not.toContain("svg");
  });
  it("shows sizes", () => {
    expect(fileSize(0)).toBe("0 B");
    expect(fileSize(900)).toBe("900 B");
    expect(fileSize(1536)).toBe("1.5 KB");
    expect(fileSize(5 * 1024 * 1024)).toBe("5 MB");
  });
});

describe("membership days", () => {
  it("takes whole days from 1 to 3650", () => {
    expect(cleanDuration("30")).toBe(30);
    expect(cleanDuration(" 3650 ")).toBe(3650);
    for (const bad of ["", "0", "3651", "1.5", "-5", "abc", "12345"]) expect(cleanDuration(bad)).toBeNull();
  });
  it("counts days left, rounded up, never below zero", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(daysLeft("2026-01-31T00:00:00Z", now)).toBe(30);
    expect(daysLeft("2026-01-01T06:00:00Z", now)).toBe(1);
    expect(daysLeft("2025-12-31T00:00:00Z", now)).toBe(0);
    expect(daysLeft(null, now)).toBe(0);
    expect(daysLeft("nonsense", now)).toBe(0);
  });
});

describe("cart rules", () => {
  it("a basket of only digital goods needs no address", () => {
    expect(cartIsDigitalOnly([])).toBe(false);
    expect(cartIsDigitalOnly([{ kind: "digital" }, { kind: "membership" }])).toBe(true);
    expect(cartIsDigitalOnly([{ kind: "digital" }, {}])).toBe(false);
  });
  it("free downloads and memberships need an e-mail", () => {
    expect(cartNeedsEmail([{ kind: "free_download" }])).toBe(true);
    expect(cartNeedsEmail([{ kind: "membership" }])).toBe(true);
    expect(cartNeedsEmail([{ kind: "digital" }, {}])).toBe(false);
    expect(cartHasPaidDigital([{ kind: "digital" }])).toBe(true);
    expect(cartHasPaidDigital([{ kind: "free_download" }])).toBe(false);
  });
});

describe("linkify", () => {
  it("turns only http and https addresses into links", () => {
    expect(linkify("Hi https://example.com/a?b=1, bye")).toEqual([{ text: "Hi " }, { text: "https://example.com/a?b=1", href: "https://example.com/a?b=1" }, { text: ", bye" }]);
    expect(linkify("javascript:alert(1) and <b>x</b>")).toEqual([{ text: "javascript:alert(1) and <b>x</b>" }]);
    expect(linkify("")).toEqual([]);
    expect(linkify("(see http://a.test/x).")[1]).toEqual({ text: "http://a.test/x", href: "http://a.test/x" });
  });
});

describe("tokens", () => {
  it("only long url-safe text is a token", () => {
    expect(looksLikeToken("a".repeat(43))).toBe(true);
    expect(looksLikeToken("short")).toBe(false);
    expect(looksLikeToken("a".repeat(30) + "<script>")).toBe(false);
    expect(looksLikeToken(null)).toBe(false);
  });
});
