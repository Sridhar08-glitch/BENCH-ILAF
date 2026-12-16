import { describe, expect, it } from "vitest";
import { readingMinutes, tocOf, withoutNumber } from "./LegalPage";
import type { Block } from "@/lib/legal/markdown";

const t = (text: string) => ({ kind: "text" as const, text });
const doc: Block[] = [
  { kind: "h1", inline: [t("Terms")] },
  { kind: "h2", inline: [t("Using Bench")] },
  { kind: "p", inline: [t("one two three")] },
  { kind: "h3", inline: [t("A note")] },
  { kind: "h2", inline: [t("Your account")] },
  { kind: "ul", items: [[t("a b")], [t("c")]] },
];

describe("legal page helpers", () => {
  it("lists only the h2 sections, numbered in order", () => {
    expect(tocOf(doc)).toEqual([{ id: "s1", label: "Using Bench" }, { id: "s2", label: "Your account" }]);
  });
  it("drops the number the text already carries, in Latin and Arabic digits", () => {
    expect(withoutNumber("1. The service")).toBe("The service");
    expect(withoutNumber("12) Law and disputes")).toBe("Law and disputes");
    expect(withoutNumber("١. الخدمة")).toBe("الخدمة");
    expect(withoutNumber("Using Bench")).toBe("Using Bench");
  });
  it("has no contents for a document without sections", () => {
    expect(tocOf([{ kind: "p", inline: [t("hi")] }])).toEqual([]);
  });
  it("reads at least one minute, and about 200 words a minute", () => {
    expect(readingMinutes(doc)).toBe(1);
    const long: Block[] = [{ kind: "p", inline: [t(Array.from({ length: 650 }, () => "word").join(" "))] }];
    expect(readingMinutes(long)).toBe(3);
  });
});
