import { describe, expect, it } from "vitest";
import { passwordStrength } from "./password-strength";

describe("passwordStrength", () => {
  it("is empty for nothing typed", () => {
    expect(passwordStrength("")).toEqual({ score: 0, level: "empty" });
  });
  it("is weak under the 8 character minimum", () => {
    expect(passwordStrength("abc123")).toEqual({ score: 1, level: "weak" });
  });
  it("is fair at the minimum length with one kind of character", () => {
    expect(passwordStrength("abcdefgh")).toEqual({ score: 2, level: "fair" });
  });
  it("is good with 8 characters and two kinds", () => {
    expect(passwordStrength("abcdef12")).toEqual({ score: 3, level: "good" });
  });
  it("is strong with 12 characters and three kinds", () => {
    expect(passwordStrength("Abcdefgh1234")).toEqual({ score: 4, level: "strong" });
    expect(passwordStrength("correct-horse-battery")).toEqual({ score: 4, level: "strong" });
  });
  it("never goes past 4", () => {
    expect(passwordStrength("Aa1!Aa1!Aa1!Aa1!Aa1!").score).toBe(4);
  });
});
